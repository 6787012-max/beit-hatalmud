// supabase/functions/mishna-eval/index.ts — תמלול הקלטה של מבחן "משנה בעל פה".
//
// למה פונקציה נפרדת: הפונקציה `ai` דורשת משתמש מחובר (JWT). התלמיד במבחן אינו מחובר
// (בלי חשבון), לכן כאן האימות הוא הכרטיס החד-פעמי של הניסיון (ticket) שנוצר ב-mt_start_attempt.
// הפונקציה בודקת שהכרטיס תקף, שהניסיון עדיין "started", ושלא חרגנו ממגבלות גודל ושימוש.
//
// מה היא עושה: (1) מתמללת מילה במילה עם Gemini, בלי לתקן לפי הנוסח הידוע;
// (2) שומרת עותק דחוס להשמעה למורה (8kHz, 8-bit, עד כ-2 דקות) ב-mt_audio.
// השוואת הטקסט לא נעשית כאן: היא נעשית בקוד בדפדפן (mishna-core.js), לא על ידי ה-AI.
//
// סודות: GEMINI_KEY (Supabase secret, כמו בפונקציה ai). השירות עצמו משתמש ב-SUPABASE_SERVICE_ROLE_KEY
// שמוזרק אוטומטית לפונקציות. שום מפתח לא נכתב כאן ולא נשלח ללקוח.

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const MODEL = 'gemini-2.5-flash';
// מודלי גיבוי כשהראשי עמוס (503/429). משותף לבודק המבחנים באתר (mv-core.js).
const MODELS = [MODEL, 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite'];
let usedModel = MODEL;
const MAX_SECONDS = 130;                 // תקרה לאורך הקלטה (המסך עוצר ב-120 שנ׳)
const MAX_B64 = 6_000_000;              // תקרה לגוף הבקשה (base64 של WAV 16kHz עד ~2 דקות)
const DAILY_CAP = 200;                  // אותה מכסה כמו פונקציית ai (מונה משותף)
const MONTHLY_CAP = 3000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (code: string, status = 400, message = '') => json({ error: { code, message } }, status);

const PROMPT =
  'תמלל את ההקלטה הזו בעברית, מילה במילה, בדיוק כפי שנאמרה. ' +
  'אל תתקן, אל תשלים, ואל תשנה לפי נוסח ידוע. כלול חזרות, היסוסים ומילים חלקיות כפי שהן. ' +
  'אם מילה לא ברורה, כתוב [?] במקומה. בלי ניקוד, בלי כותרות, בלי הערות. ' +
  'החזר רק את הטקסט המתומלל.';

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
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

async function sbGet(path: string) {
  const r = await fetch(SB_URL + '/rest/v1/' + path, {
    headers: { apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE },
  });
  if (!r.ok) throw new Error('db get ' + r.status);
  return r.json();
}

// מכסה משותפת עם פונקציית ai. בכשל בספירה עצמה לא חוסמים (כמו שם).
async function checkUsageCap(): Promise<{ ok: boolean; reason?: string }> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const r = await fetch(SB_URL + '/rest/v1/rpc/ai_usage_bump', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE },
      body: JSON.stringify({ p_day: today }),
    });
    if (!r.ok) return { ok: true };
    const rows = await r.json();
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) return { ok: true };
    if (row.day_calls > DAILY_CAP) return { ok: false, reason: 'מכסת ה-AI היומית נוצלה. נסו שוב מחר' };
    if (row.month_calls > MONTHLY_CAP) return { ok: false, reason: 'מכסת ה-AI החודשית נוצלה. פנו למנהל המערכת' };
    return { ok: true };
  } catch { return { ok: true }; }
}

// מודל השפה לפעמים חוזר על משפט שלם שכבר נאמר (לולאה), במיוחד אחרי שקט. משפט עם 3 מילים ומעלה שכבר הופיע: מוסרים את החזרה.
// חזרות של מילים בודדות או של משפט קצר נשארות (תלמיד שחוזר על עצמו נשאר בתמלול).
function dropRepeatedSentences(t: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of t.split(/(?<=[.!?:;])\s+/)) {
    const key = part.replace(/[^\u05D0-\u05EA\s]/g, '').replace(/\s+/g, ' ').trim();
    if (key && key.split(' ').length >= 3) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(part);
  }
  return out.join(' ');
}

async function transcribe(wavB64: string): Promise<string> {
  const key = Deno.env.get('GEMINI_KEY') || '';
  if (!/^(AIza[\w-]{20,}|AQ\.[\w-]{20,})$/.test(key)) throw new Error('gemini key missing');
  const body = {
    contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: 'audio/wav', data: wavB64 } }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 1024 },
  };
  // ניסיון חוזר רק על שגיאות זמניות (עומס, שגיאת שרת, רשת): המתנה 1.5 ואז 4 שניות על המודל הראשי.
  // אם עדיין עמוס, עוברים למודלי גיבוי (המתנה אחת של 1.5 שניות לכל אחד).
  // שגיאות קבועות (למשל 400 או 403) נזרקות מיד.
  const TRANSIENT = [429, 500, 502, 503];
  let r: Response | null = null;
  let lastErr: Error = new Error('gemini 503');
  outer:
  for (let mi = 0; mi < MODELS.length; mi++) {
    const WAITS = mi === 0 ? [1500, 4000] : [1500];
    for (let attempt = 0; ; attempt++) {
      let transient = false;
      try {
        r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODELS[mi] + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
        });
        if (r.ok) { usedModel = MODELS[mi]; break outer; }
        lastErr = new Error('gemini ' + r.status);
        if (!TRANSIENT.includes(r.status)) throw lastErr;
        transient = true;
      } catch (e) {
        // שגיאת רשת (לא תשובה מ-Gemini) נחשבת זמנית. סטטוס קבוע נזרק מיד
        const isGeminiStatus = String((e as Error).message || '').startsWith('gemini ');
        if (isGeminiStatus && !transient) throw e;
        lastErr = e as Error;
      }
      if (attempt >= WAITS.length) break; // מיצינו את המודל הזה: עוברים לגיבוי
      await new Promise((res) => setTimeout(res, WAITS[attempt]));
    }
  }
  if (!r || !r.ok) throw lastErr;
  const data = await (r as Response).json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || '').join('');
  if (usedModel !== MODEL) console.warn('mishna-eval: תומלל במודל גיבוי ' + usedModel);
  return text.replace(/```[a-z]*|```/g, '').trim().slice(0, 20000);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method', 405, 'POST בלבד');

  let payload: { ticket?: string; audio?: string; store_only?: boolean };
  try { payload = await req.json(); } catch { return fail('bad_json', 400, 'גוף בקשה לא תקין'); }
  const ticket = String(payload.ticket || '');
  const audio = String(payload.audio || '');
  // store_only: הלקוח תמלל במכשיר (מנוע הדפדפן), ורוצה רק לשמור עותק להשמעה לרב.
  // אותו אימות כרטיס ואותן מגבלות, אבל בלי קריאה ל-Gemini ובלי לספור במכסה.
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

  // 2. ההקלטה: WAV 16kHz מונו, לא ארוכה מדי
  let wavBytes: Uint8Array;
  try { wavBytes = b64ToBytes(audio); } catch { return fail('mt_bad_input', 400, 'קידוד ההקלטה לא תקין'); }
  const wav = readWav16Mono(wavBytes);
  if (!wav) return fail('mt_bad_input', 400, 'פורמט ההקלטה לא נתמך');
  if (wav.samples.length / wav.rate > MAX_SECONDS) return fail('mt_bad_input', 400, 'ההקלטה ארוכה מדי');
  if (wav.samples.length < wav.rate * 0.5) return fail('mt_too_short', 400, 'ההקלטה קצרה מדי');

  // 3. מכסה (לא במצב store_only: שם לא פונים ל-Gemini)
  if (!storeOnly) {
    const cap = await checkUsageCap();
    if (!cap.ok) return fail('mt_cap', 429, cap.reason || 'מכסה');
  }

  // 4. תמלול (לא במצב store_only)
  let transcript = '';
  if (!storeOnly) {
    try { transcript = dropRepeatedSentences(await transcribe(audio)); }
    catch { return fail('mt_ai_failed', 502, 'התמלול נכשל. נסה שוב עוד רגע'); }
  }

  // 5. עותק להשמעה למורה (לא חוסם את התמלול אם נכשל)
  let audioStored = false;
  try {
    const play = makePlaybackWav(wav.samples, wav.rate);
    const r = await fetch(SB_URL + '/rest/v1/mt_audio?on_conflict=attempt_id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{ attempt_id: att[0].id, mime: 'audio/wav', data: '\\x' + bytesToHex(play) }]),
    });
    audioStored = r.ok;
  } catch { audioStored = false; }

  if (storeOnly) return json({ transcript: '', audioStored, foreign_script: false, storeOnly: true });

  // תמלול שמכיל אותיות שאינן עבריות (למשל ערבית או לטינית) כנראה לא מדויק: מסמנים כדי שהתלמיד והמורה יראו אזהרה
  const foreign_script = /[\p{Script=Arabic}\p{Script=Latin}\p{Script=Cyrillic}]/u.test(transcript);

  return json({ transcript, audioStored, foreign_script, model: usedModel });
});
