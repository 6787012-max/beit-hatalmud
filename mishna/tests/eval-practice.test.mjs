// בדיקת {action:"practice"} ושמירה+תמלול במקביל ב-supabase/functions/mishna-eval/index.ts, בלי Deno:
// מחליפים Deno.env / Deno.serve ואת fetch, ומריצים את ה-handler עם בקשות אמיתיות.
// הרצה: node mishna/tests/eval-practice.test.mjs
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fnFile = path.join(here, '..', '..', 'supabase', 'functions', 'mishna-eval', 'index.ts');

const ENV = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'svc-test', MISHNA_ASR_TOKEN: 'test-only-'.repeat(5) };
let handler = null;
globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (fn) => { handler = fn; } };

const calls = [];
const VALID_TICKET = 'a'.repeat(64);
let testRows = [{ settings: { allowStudy: true } }];
let asrMode = 'ok';          // ok | busy | down
let asrDelay = 0, saveDelay = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url, init) => {
  const u = String(url), method = (init && init.method) || 'GET';
  calls.push({ url: u, method, body: init && init.body && typeof init.body === 'string' ? init.body : null });
  if (u.includes('/rest/v1/mt_attempts')) {
    return new Response(JSON.stringify([{ id: 'att-1', status: 'started', expires_at: new Date(Date.now() + 3600e3).toISOString(), test_id: 't-1' }]), { status: 200 });
  }
  if (u.includes('/rest/v1/mt_tests')) return new Response(JSON.stringify(testRows), { status: 200 });
  if (u.includes('/rest/v1/mt_asr_endpoint')) return new Response(JSON.stringify([{ url: 'https://unit-test.trycloudflare.com' }]), { status: 200 });
  if (u.includes('/rest/v1/mt_audio')) { await sleep(saveDelay); return new Response('', { status: 201 }); }
  if (u.endsWith('/asr')) {
    await sleep(asrDelay);
    if (asrMode === 'busy') return new Response('{"error":"busy"}', { status: 429 });
    if (asrMode === 'down') return new Response('', { status: 500 });
    return new Response(JSON.stringify({ text: 'בימי רבי', words: [{ w: 'בימי', start: 0, end: 0.4, conf: 0.9 }, { w: 'רבי', start: 0.5, end: 0.8, conf: 0.9 }], computeMs: 5, queueMs: 120, queueAhead: 2 }), { status: 200 });
  }
  return new Response('not mocked: ' + u, { status: 500 });
};

function wavB64(seconds = 1, rate = 16000) {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(3000 * Math.sin(i / 10)), 44 + i * 2);
  return buf.toString('base64');
}

let ipN = 0;
async function post(body, ip, noIp) {
  const headers = { 'Content-Type': 'application/json' };
  if (!noIp) headers['x-forwarded-for'] = ip || ('10.0.0.' + (++ipN));
  const req = new Request('https://example.test/functions/v1/mishna-eval', { method: 'POST', headers, body: JSON.stringify(body) });
  const r = await handler(req);
  return { status: r.status, data: await r.json() };
}

const tests = [];
const t = (name, fn) => tests.push({ name, fn });

t('תרגול: קוד תקף ומותר לימוד → 200 עם מילים, בלי כרטיס', async () => {
  calls.length = 0;
  const r = await post({ action: 'practice', code: '272600', audio: wavB64() });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.practice, true);
  assert.strictEqual(r.data.transcript, 'בימי רבי');
  assert.strictEqual(r.data.words.length, 2);
});

t('תרגול לא שומר כלום: אין כתיבה למסד, אין mt_audio, אין mt_attempts', async () => {
  calls.length = 0;
  const r = await post({ action: 'practice', code: '272600', audio: wavB64() });
  assert.strictEqual(r.status, 200);
  assert.ok(!('audioStored' in r.data), 'לא אמור להחזיר audioStored');
  assert.ok(!calls.some((c) => c.url.includes('/rest/v1/mt_audio')), 'אסור לשמור אודיו');
  assert.ok(!calls.some((c) => c.url.includes('/rest/v1/mt_attempts')), 'אסור לגעת בניסיונות');
  const writes = calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/asr'));
  assert.strictEqual(writes.length, 0, 'אסור לכתוב למסד: ' + JSON.stringify(writes.map((w) => w.url)));
  assert.ok(calls.some((c) => c.url.endsWith('/asr')), 'אמור לתמלל');
});

t('תרגול: הטקסט הצפוי לא נשלח לשירות התמלול (הגוף הוא ההקלטה בלבד)', async () => {
  calls.length = 0;
  await post({ action: 'practice', code: '272600', audio: wavB64() });
  const asr = calls.find((c) => c.url.endsWith('/asr'));
  assert.ok(asr, 'לא נקרא');
  assert.ok(!/ערבי|פסחים/.test(String(asr.body || '')));
});

t('תרגול: מבחן שאסור בו לימוד → 403 בלי תמלול', async () => {
  calls.length = 0;
  testRows = [{ settings: { allowStudy: false } }];
  try {
    const r = await post({ action: 'practice', code: '272600', audio: wavB64() });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.data.error.code, 'mt_practice_denied');
    assert.ok(!calls.some((c) => c.url.endsWith('/asr')));
  } finally { testRows = [{ settings: { allowStudy: true } }]; }
});

t('תרגול: allowStudy חסר (ברירת מחדל מותר) → 200', async () => {
  testRows = [{ settings: {} }];
  try { assert.strictEqual((await post({ action: 'practice', code: '272600', audio: wavB64() })).status, 200); }
  finally { testRows = [{ settings: { allowStudy: true } }]; }
});

t('תרגול: אין מבחן פעיל עם הקוד → 404 בלי תמלול', async () => {
  calls.length = 0;
  testRows = [];
  try {
    const r = await post({ action: 'practice', code: '999999', audio: wavB64() });
    assert.strictEqual(r.status, 404);
    assert.strictEqual(r.data.error.code, 'mt_not_found');
    assert.ok(!calls.some((c) => c.url.endsWith('/asr')));
  } finally { testRows = [{ settings: { allowStudy: true } }]; }
});

t('תרגול: קוד לא תקין → 404 בלי פנייה למסד', async () => {
  calls.length = 0;
  for (const code of ['', 'abc', '12345', '1234567', "272600' or 1=1"]) {
    const r = await post({ action: 'practice', code, audio: wavB64() });
    assert.strictEqual(r.status, 404, 'code=' + code);
  }
  assert.strictEqual(calls.length, 0);
});

t('תרגול: אותן מגבלות גודל כמו במבחן (ארוכה, קצרה, לא WAV)', async () => {
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: wavB64(140) })).data.error.code, 'mt_bad_input');
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: wavB64(0.2) })).data.error.code, 'mt_too_short');
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: Buffer.from('not a wav at all, just text').toString('base64') })).data.error.code, 'mt_bad_input');
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: '' })).data.error.code, 'mt_bad_input');
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: 'A'.repeat(6_000_001) })).data.error.code, 'mt_bad_input');
});

t('תרגול: הגבלת קצב לכל כתובת (40) → 429 mt_rate', async () => {
  const ip = '203.0.113.7';
  let last;
  for (let i = 0; i < 41; i++) last = await post({ action: 'practice', code: '272600', audio: wavB64() }, ip);
  assert.strictEqual(last.status, 429);
  assert.strictEqual(last.data.error.code, 'mt_rate');
  // כתובת אחרת לא מושפעת
  assert.strictEqual((await post({ action: 'practice', code: '272600', audio: wavB64() }, '203.0.113.8')).status, 200);
});

t('תרגול בלי כותרת כתובת: לא מגבילים לפי כתובת (לא דלי משותף), אבל כן לפי קוד המבחן (400)', async () => {
  for (let i = 0; i < 60; i++) {
    const r = await post({ action: 'practice', code: '555555', audio: wavB64() }, null, true);
    assert.strictEqual(r.status, 200, 'בקשה ' + i);
  }
  let last;
  for (let i = 0; i < 345; i++) last = await post({ action: 'practice', code: '555555', audio: wavB64() }, null, true);
  assert.strictEqual(last.status, 429, 'אחרי 400 לקוד');
});

t('שירות התמלול עמוס (429): 503 mt_asr_busy עם retryAfterSec, ובמבחן ההקלטה נשמרה', async () => {
  asrMode = 'busy';
  try {
    const p = await post({ action: 'practice', code: '272600', audio: wavB64() });
    assert.strictEqual(p.status, 503);
    assert.strictEqual(p.data.error.code, 'mt_asr_busy');
    assert.ok(p.data.retryAfterSec > 0);
    const m = await post({ ticket: VALID_TICKET, audio: wavB64() });
    assert.strictEqual(m.status, 503);
    assert.strictEqual(m.data.error.code, 'mt_asr_busy');
    assert.strictEqual(m.data.audioStored, true);
  } finally { asrMode = 'ok'; }
});

t('שירות התמלול נפל: תרגול → 502 mt_ai_failed', async () => {
  asrMode = 'down';
  try {
    const r = await post({ action: 'practice', code: '272600', audio: wavB64() });
    assert.strictEqual(r.status, 502);
    assert.strictEqual(r.data.error.code, 'mt_ai_failed');
  } finally { asrMode = 'ok'; }
});

t('מבחן: שמירת ההקלטה ותמלול רצים במקביל (לא סכום הזמנים), והתשובה כוללת queueMs', async () => {
  asrDelay = 700; saveDelay = 700;
  try {
    const t0 = Date.now();
    const r = await post({ ticket: VALID_TICKET, audio: wavB64() });
    const dt = Date.now() - t0;
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.audioStored, true);
    assert.strictEqual(r.data.queueMs, 120);
    assert.ok(dt < 1300, 'אמור להיות כ-700 ולא 1400: ' + dt);
  } finally { asrDelay = 0; saveDelay = 0; }
});

t('מבחן: ההקלטה נשמרת גם כשהשמירה איטית מהתמלול, והתמלול לא מחכה לה לפני שהחל', async () => {
  calls.length = 0;
  saveDelay = 300;
  try {
    const r = await post({ ticket: VALID_TICKET, audio: wavB64() });
    assert.strictEqual(r.status, 200);
    const iAudio = calls.findIndex((c) => c.url.includes('/rest/v1/mt_audio'));
    const iAsr = calls.findIndex((c) => c.url.endsWith('/asr'));
    assert.ok(iAudio >= 0 && iAsr >= 0 && iAudio < iAsr, 'השמירה מתחילה ראשונה, התמלול מיד אחריה');
  } finally { saveDelay = 0; }
});

await import(pathToFileURL(fnFile).href);
assert.ok(handler, 'Deno.serve לא נקרא');

let failed = 0;
for (const { name, fn } of tests) {
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' נכשלו' : 'הכול עבר (' + tests.length + ' בדיקות)');
process.exitCode = failed ? 1 : 0;
