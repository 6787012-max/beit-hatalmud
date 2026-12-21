// supabase/functions/mishna-eval/index.ts — תמלול הקלטה של מבחן "משנה בעל פה".
//
// למה פונקציה נפרדת: הפונקציה `ai` דורשת משתמש מחובר (JWT). התלמיד במבחן אינו מחובר
// (בלי חשבון), לכן כאן האימות הוא הכרטיס החד-פעמי של הניסיון (ticket) שנוצר ב-mt_start_attempt.
// הפונקציה בודקת שהכרטיס תקף, שהניסיון עדיין "started", ושלא חרגנו ממגבלות גודל ועומס.
//
// מה היא עושה: (1) שומרת עותק דחוס להשמעה למורה (8kHz, 8-bit, עד כ-2 דקות) ב-mt_audio, לפני כל תמלול;
// (2) שולחת את ההקלטה (WAV בלבד, בלי הטקסט הצפוי של המשנה) לשירות התמלול העצמאי בשרת
// (zipformer עברי על sherpa-onnx, נגיש דרך מנהרת cloudflared) ומחזירה תמליל + מילים עם זמנים וביטחון.
// שום שירות בינה מלאכותית חיצוני לא מעורב: ההקלטה לא יוצאת מהמסד ומהשרת של המערכת.
// השוואת הטקסט לא נעשית כאן: היא נעשית בקוד בדפדפן (mishna-core.js).
//
// פעולות לשירות (הטוקן בכותרת x-mishna-asr-token, אותו ערך כמו בשרת):
//   {action:"asr_register", url}  המפקח של המנהרה רושם כתובת חדשה (רק https://*.trycloudflare.com) בטבלה mt_asr_endpoint.
//   {action:"asr_health"}         בדיקת חיות: מחזיר {ok, ms} בלבד (בלי כתובת).
//   {action:"practice", code, audio}  תרגול חופשי: תמלול בלבד, בלי כרטיס ובלי ניסיון. דורש קוד של מבחן פעיל שמותר בו לימוד.
//                                 לא שומרת הקלטה, תמליל או ניסיון בשום מקום (גם לא ביומן).
//
// סודות: MISHNA_ASR_TOKEN (Supabase secret). הפונקציה משתמשת ב-SUPABASE_SERVICE_ROLE_KEY שמוזרק אוטומטית.
// שום מפתח לא נכתב כאן ולא נשלח ללקוח.

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const MAX_SECONDS = 130;                 // תקרה לאורך הקלטה (המסך עוצר ב-120 שנ׳)
const MAX_B64 = 6_000_000;              // תקרה לגוף הבקשה (base64 של WAV 16kHz עד ~2 דקות)
const ASR_TIMEOUT_MS = 34_000;           // זמן מקסימלי לקריאה אחת לשירות התמלול (כולל המתנה בתור שלו, עד 25 שנ׳)
const TOTAL_BUDGET_MS = 40_000;          // תקציב כולל לתמלול (הלקוח מוותר אחרי 45 שניות לפחות)
const RATE_MAX = 12;                     // בקשות לכל כרטיס בחלון
const PRACTICE_IP_MAX = 40;              // תרגולים לכל כתובת בחלון (בזיכרון המופע)
const PRACTICE_CODE_MAX = 400;           // תרגולים לכל קוד מבחן בחלון (בזיכרון המופע)
const EP_TABLE = 'mt_asr_endpoint';      // בגרסת הבדיקה (staging) מוחלף לטבלה נפרדת, כדי שהחי לא ישתנה
const RATE_WINDOW_MS = 10 * 60_000;
const ENDPOINT_TTL_MS = 15_000;
const HEALTH_ID = 'mishna-asr';
const ENDPOINT_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (code: string, status = 400, message = '', extra: Record<string, unknown> = {}) =>
  json({ error: { code, message }, ...extra }, status);
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

async function sha256Bytes(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
async function sha256Hex(s: string): Promise<string> {
  return [...(await sha256Bytes(s))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// השוואה בזמן קבוע: משווים גיבובים באורך קבוע, בלי יציאה מוקדמת.
async function tokenOk(given: string): Promise<boolean> {
  const want = Deno.env.get('MISHNA_ASR_TOKEN') || '';
  if (want.length < 32 || !given) return false;
  const a = await sha256Bytes(given), b = await sha256Bytes(want);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += u8[i].toString(16).padStart(2, '0');
  return s;
}

// קורא WAV PCM 16-bit מונו ומחזיר את הדגימות ואת קצב הדגימה. מחזיר null אם הפורמט לא מתאים.
function readWav16Mono(u8: Uint8Array): { samples: Int16Array; rate: number } | null {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const str = (o: number, n: number) => String.fromCharCode(...u8.subarray(o, o + n));
  if (u8.length < 44 || str(0, 4) !== 'RIFF' || str(8, 4) !== 'WAVE') return null;
  let p = 12, rate = 0, channels = 0, bits = 0, fmt = 0, dataOff = -1, dataLen = 0;
  while (p + 8 <= u8.length) {
    const id = str(p, 4), len = dv.getUint32(p + 4, true);
    if (id === 'fmt ') {
      fmt = dv.getUint16(p + 8, true);
      channels = dv.getUint16(p + 10, true);
      rate = dv.getUint32(p + 12, true);
      bits = dv.getUint16(p + 22, true);
    } else if (id === 'data') {
      dataOff = p + 8; dataLen = Math.min(len, u8.length - dataOff);
      break;
    }
    p += 8 + len + (len & 1);
  }
  if (dataOff < 0 || fmt !== 1 || channels !== 1 || bits !== 16 || rate < 8000 || rate > 48000) return null;
  const n = dataLen >> 1;
  const samples = new Int16Array(n);
  for (let i = 0; i < n; i++) samples[i] = dv.getInt16(dataOff + 2 * i, true);
  return { samples, rate };
}

// WAV להשמעה: 8kHz, 8-bit (ממוצע זוגות דגימות כדי לא ליצור רעש), דחוס לכ-1MB לכל 2 דקות.
function makePlaybackWav(samples: Int16Array, rate: number): Uint8Array {
  const step = Math.max(1, Math.round(rate / 8000));
  const outRate = Math.round(rate / step);
  const n = Math.floor(samples.length / step);
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < step; k++) s += samples[i * step + k];
    const v = Math.round(s / step);                   // int16
    data[i] = ((v >> 8) + 128) & 0xff;                // 8-bit unsigned
  }
  const buf = new ArrayBuffer(44 + n);
  const dv = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, outRate, true); dv.setUint32(28, outRate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
  w(36, 'data'); dv.setUint32(40, n, true);
  new Uint8Array(buf, 44).set(data);
  return new Uint8Array(buf);
}

// WAV 16kHz מונו של שקט (לבדיקת חיות בלבד).
function silenceWav(seconds: number): Uint8Array {
  const n = Math.round(16000 * seconds);
  const buf = new ArrayBuffer(44 + 2 * n);
  const dv = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + 2 * n, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, 2 * n, true);
  return new Uint8Array(buf);
}

async function sbGet(path: string) {
  const r = await fetch(SB_URL + '/rest/v1/' + path, {
    headers: { apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE },
  });
  if (!r.ok) throw new Error('db get ' + r.status);
  return r.json();
}

// ---- כתובת שירות התמלול (נשמרת בטבלה mt_asr_endpoint, שורה אחת) ----
let epCache: { url: string; at: number } | null = null;

async function getEndpoint(force = false): Promise<string | null> {
  if (!force && epCache && Date.now() - epCache.at < ENDPOINT_TTL_MS) return epCache.url;
  try {
    const rows = await sbGet(EP_TABLE + '?id=eq.1&select=url');
    const u = rows?.[0]?.url;
    if (typeof u === 'string' && ENDPOINT_RE.test(u)) { epCache = { url: u, at: Date.now() }; return u; }
  } catch (e) { console.warn('mishna-eval: endpoint read failed', String((e as Error).message || e)); }
  epCache = null;
  return null;
}

// ---- קריאה לשירות התמלול ----
type AsrWord = { w: string; start: number; end: number; conf: number };
type AsrResult = { text: string; words: AsrWord[]; computeMs: number; queueMs: number; queueAhead: number };

class AsrBadInput extends Error {}
class AsrUnavailable extends Error {}
class AsrBusy extends Error {}           // השירות עמוס: התור שלו מלא או שההמתנה בו ארכה מדי

function cleanWords(v: unknown): AsrWord[] {
  if (!Array.isArray(v)) return [];
  const out: AsrWord[] = [];
  for (const x of v.slice(0, 6000)) {
    const w = (x as AsrWord)?.w;
    if (typeof w !== 'string' || !w) continue;
    const num = (n: unknown) => (typeof n === 'number' && isFinite(n) ? n : 0);
    out.push({ w: w.slice(0, 80), start: num((x as AsrWord).start), end: num((x as AsrWord).end), conf: num((x as AsrWord).conf) });
  }
  return out;
}

async function callAsr(url: string, wav: Uint8Array, timeoutMs: number): Promise<AsrResult> {
  const r = await fetch(url + '/asr', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (Deno.env.get('MISHNA_ASR_TOKEN') || ''), 'Content-Type': 'audio/wav' },
    body: wav,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (r.status === 400 || r.status === 413) { await r.body?.cancel(); throw new AsrBadInput('asr ' + r.status); }
  if (r.status === 429 || r.status === 503) { await r.body?.cancel(); throw new AsrBusy('asr ' + r.status); }
  if (!r.ok) { await r.body?.cancel(); throw new Error('asr ' + r.status); }
  const d = await r.json();
  if (typeof d?.text !== 'string') throw new Error('asr bad body');
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);
  return { text: d.text.slice(0, 20000), words: cleanWords(d.words), computeMs: num(d.computeMs), queueMs: num(d.queueMs), queueAhead: num(d.queueAhead) };
}

// עד שתי קריאות: אחרי כשל קוראים את הכתובת מחדש (ייתכן שהמנהרה הוחלפה) ומנסים פעם נוספת, בתוך תקציב זמן כולל.
async function transcribe(wav: Uint8Array): Promise<AsrResult> {
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let last = 'unknown';
  let busy = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 3000) break;
    const url = await getEndpoint(attempt > 0);
    if (!url) {
      last = 'no endpoint';
    } else {
      try {
        return await callAsr(url, wav, Math.min(ASR_TIMEOUT_MS, remaining));
      } catch (e) {
        if (e instanceof AsrBadInput) throw e;
        if (e instanceof AsrBusy) busy = true;
        last = String((e as Error).name === 'TimeoutError' ? 'timeout' : (e as Error).message || e).slice(0, 80);
      }
    }
    if (attempt === 0) await sleep(busy ? 2500 : 1200);
  }
  console.warn('mishna-eval: asr unavailable: ' + last);
  if (busy) throw new AsrBusy(last);
  throw new AsrUnavailable(last);
}

// ---- הגבלת עומס לכל כרטיס (בזיכרון של המופע: הגנה סבירה מפני לולאות, לא מכסה קשיחה) ----
const rate = new Map<string, { n: number; t0: number }>();
function rateOk(key: string, max = RATE_MAX): boolean {
  const now = Date.now();
  if (rate.size > 500) for (const [k, v] of rate) if (now - v.t0 > RATE_WINDOW_MS) rate.delete(k);
  const e = rate.get(key);
  if (!e || now - e.t0 > RATE_WINDOW_MS) { rate.set(key, { n: 1, t0: now }); return true; }
  e.n++;
  return e.n <= max;
}

// ---- פעולות לשירות ----
async function handleRegister(req: Request, payload: { url?: string }): Promise<Response> {
  if (!(await tokenOk(req.headers.get('x-mishna-asr-token') || ''))) return fail('unauthorized', 401, 'לא מורשה');
  const url = String(payload.url || '');
  if (!ENDPOINT_RE.test(url)) return fail('bad_url', 400, 'כתובת לא תקינה');
  // בודקים שהכתובת באמת עונה כשירות התמלול לפני שמחליפים: כתובת מתה לא נרשמת
  try {
    const r = await fetch(url + '/health', { signal: AbortSignal.timeout(8000) });
    const t = (await r.text()).trim();
    if (!r.ok || t !== HEALTH_ID) return fail('not_ready', 503, 'הכתובת לא עונה');
  } catch { return fail('not_ready', 503, 'הכתובת לא עונה'); }
  const r = await fetch(SB_URL + '/rest/v1/' + EP_TABLE + '?on_conflict=id', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE,
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify([{ id: 1, url, updated_at: new Date().toISOString() }]),
  });
  if (!r.ok) { await r.body?.cancel(); return fail('server', 500, 'שמירה נכשלה'); }
  epCache = { url, at: Date.now() };
  return json({ ok: true });
}

async function handleHealth(req: Request): Promise<Response> {
  if (!(await tokenOk(req.headers.get('x-mishna-asr-token') || ''))) return fail('unauthorized', 401, 'לא מורשה');
  const t0 = Date.now();
  const url = await getEndpoint(true);
  if (!url) return json({ ok: false, ms: Date.now() - t0 });
  try {
    const h = await fetch(url + '/health', { signal: AbortSignal.timeout(8000) });
    const ht = (await h.text()).trim();
    if (!h.ok || ht !== HEALTH_ID) return json({ ok: false, ms: Date.now() - t0 });
    await callAsr(url, silenceWav(1), 12_000);      // מוודא גם טוקן ומודל חיים
    return json({ ok: true, ms: Date.now() - t0 });
  } catch { return json({ ok: false, ms: Date.now() - t0 }); }
}

// עותק להשמעה לרב: נשמר במקביל לתמלול. כשל בתמלול לא מאבד את ההקלטה, וכשל בשמירה לא עוצר את התמלול.
async function saveAudio(attemptId: string, wav: { samples: Int16Array; rate: number }): Promise<boolean> {
  try {
    const play = makePlaybackWav(wav.samples, wav.rate);
    const r = await fetch(SB_URL + '/rest/v1/mt_audio?on_conflict=attempt_id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{ attempt_id: attemptId, mime: 'audio/wav', data: '\\x' + bytesToHex(play) }]),
    });
    if (!r.ok) await r.body?.cancel();
    return r.ok;
  } catch { return false; }
}

// בדיקת הקלטה (משותפת למבחן ולתרגול): WAV 16kHz מונו, לא ארוכה מדי ולא קצרה מדי. מחזיר תשובת שגיאה או את ההקלטה.
function checkAudio(audio: string): Response | { bytes: Uint8Array; wav: { samples: Int16Array; rate: number } } {
  if (!audio || audio.length > MAX_B64) return fail('mt_bad_input', 400, 'ההקלטה חסרה או גדולה מדי');
  let bytes: Uint8Array;
  try { bytes = b64ToBytes(audio); } catch { return fail('mt_bad_input', 400, 'קידוד ההקלטה לא תקין'); }
  const wav = readWav16Mono(bytes);
  if (!wav) return fail('mt_bad_input', 400, 'פורמט ההקלטה לא נתמך');
  if (wav.samples.length / wav.rate > MAX_SECONDS) return fail('mt_bad_input', 400, 'ההקלטה ארוכה מדי');
  if (wav.samples.length < wav.rate * 0.5) return fail('mt_too_short', 400, 'ההקלטה קצרה מדי');
  return { bytes, wav };
}

function asrFailResponse(e: unknown, extra: Record<string, unknown>): Response {
  if (e instanceof AsrBadInput) return fail('mt_bad_input', 400, 'ההקלטה לא התקבלה לעיבוד', extra);
  if (e instanceof AsrBusy) return fail('mt_asr_busy', 503, 'הרבה תלמידים מסיימים עכשיו. ממתינים בתור', { ...extra, retryAfterSec: 5 });
  return fail('mt_ai_failed', 502, 'התמלול נכשל. נסה שוב עוד רגע', extra);
}

// ---- תרגול חופשי: תמלול בלבד. שום דבר לא נשמר (לא הקלטה, לא תמליל, לא ניסיון) ----
async function handlePractice(req: Request, payload: { code?: string; audio?: string }): Promise<Response> {
  const code = String(payload.code || '');
  if (!/^[0-9]{6}$/.test(code)) return fail('mt_not_found', 404, 'לא נמצא מבחן פעיל עם הקוד הזה');
  // הגבלה לפי כתובת (בזיכרון המופע בלבד). בלי כותרת כתובת: לא מגבילים לפי כתובת (שלא כל המשתמשים יתחלקו בדלי אחד), רק לפי קוד המבחן.
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if ((ip && !rateOk('p:' + (await sha256Hex(ip)), PRACTICE_IP_MAX)) || !rateOk('c:' + code, PRACTICE_CODE_MAX)) {
    return fail('mt_rate', 429, 'יותר מדי בקשות. נסו שוב בעוד כמה דקות');
  }
  // רק מבחן פעיל שמותר בו לימוד (אותו כלל כמו mt_get_task: allowStudy, ברירת מחדל מותר)
  let t: Array<{ settings: { allowStudy?: unknown } | null }>;
  try { t = await sbGet('mt_tests?task_code=eq.' + code + '&active=eq.true&select=settings'); }
  catch { return fail('server', 500, 'שגיאה בשרת'); }
  if (!t.length) return fail('mt_not_found', 404, 'לא נמצא מבחן פעיל עם הקוד הזה');
  const allow = t[0].settings && t[0].settings.allowStudy !== undefined ? (t[0].settings.allowStudy === true || t[0].settings.allowStudy === 'true') : true;
  if (!allow) return fail('mt_practice_denied', 403, 'תרגול חופשי לא מותר במבחן הזה');
  const chk = checkAudio(String(payload.audio || ''));
  if (chk instanceof Response) return chk;
  try {
    const res = await transcribe(chk.bytes);
    const foreign_script = /[\p{Script=Arabic}\p{Script=Latin}\p{Script=Cyrillic}]/u.test(res.text);
    return json({ transcript: res.text, words: res.words, foreign_script, model: 'zipformer', computeMs: res.computeMs, queueMs: res.queueMs, practice: true });
  } catch (e) { return asrFailResponse(e, {}); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method', 405, 'POST בלבד');

  let payload: { ticket?: string; audio?: string; store_only?: boolean; action?: string; url?: string; code?: string };
  try { payload = await req.json(); } catch { return fail('bad_json', 400, 'גוף בקשה לא תקין'); }

  if (payload.action !== undefined) {
    if (payload.action === 'asr_register') return handleRegister(req, payload);
    if (payload.action === 'asr_health') return handleHealth(req);
    if (payload.action === 'practice') return handlePractice(req, payload);
    return fail('bad_action', 400, 'פעולה לא מוכרת');
  }

  const ticket = String(payload.ticket || '');
  const audio = String(payload.audio || '');
  // store_only: הלקוח תמלל במכשיר (מנוע הדפדפן), ורוצה רק לשמור עותק להשמעה לרב.
  // אותו אימות כרטיס ואותן מגבלות, אבל בלי פנייה לשירות התמלול.
  const storeOnly = payload.store_only === true;
  if (!/^[0-9a-f]{64}$/.test(ticket)) return fail('mt_ticket_invalid', 401, 'הכרטיס לא תקין');
  if (!audio || audio.length > MAX_B64) return fail('mt_bad_input', 400, 'ההקלטה חסרה או גדולה מדי');

  // 1. הכרטיס תקף והניסיון עדיין פתוח
  const hash = await sha256Hex(ticket);
  let att: Array<{ id: string; status: string; expires_at: string; test_id: string }>;
  try {
    att = await sbGet('mt_attempts?ticket_hash=eq.' + hash + '&select=id,status,expires_at,test_id');
  } catch { return fail('server', 500, 'שגיאה בשרת'); }
  if (!att.length || att[0].status !== 'started' || new Date(att[0].expires_at).getTime() <= Date.now()) {
    return fail('mt_ticket_invalid', 401, 'הכרטיס לא תקף או שהניסיון הסתיים');
  }
  if (!rateOk(hash)) return fail('mt_rate', 429, 'יותר מדי בקשות. נסו שוב בעוד כמה דקות');

  // 2. ההקלטה: WAV 16kHz מונו, לא ארוכה מדי
  const chk = checkAudio(audio);
  if (chk instanceof Response) return chk;

  // 3. שמירת העותק לרב ותמלול רצים במקביל (קודם הם רצו בזה אחר זה). כשל באחד לא עוצר את השני.
  const savePromise = saveAudio(att[0].id, chk.wav);
  if (storeOnly) {
    const audioStored = await savePromise;
    return json({ transcript: '', words: [], audioStored, foreign_script: false, storeOnly: true });
  }
  // נשלחת ההקלטה בלבד: שום טקסט צפוי של המשנה לא יוצא מכאן.
  const asrPromise = transcribe(chk.bytes).then((r) => ({ r }), (e) => ({ e }));
  const [audioStored, out] = await Promise.all([savePromise, asrPromise]);
  if ('e' in out) return asrFailResponse(out.e, { audioStored });
  const res = out.r;

  // תמלול שמכיל אותיות שאינן עבריות (למשל ערבית או לטינית) כנראה לא מדויק: מסמנים כדי שהתלמיד והמורה יראו אזהרה
  const foreign_script = /[\p{Script=Arabic}\p{Script=Latin}\p{Script=Cyrillic}]/u.test(res.text);

  return json({
    transcript: res.text, words: res.words, audioStored, foreign_script, model: 'zipformer', computeMs: res.computeMs, queueMs: res.queueMs,
  });
});
