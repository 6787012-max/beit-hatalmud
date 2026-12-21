// בדיקת מצב store_only ב-supabase/functions/mishna-eval/index.ts, בלי Deno (אין Deno במחשב):
// מחליפים את Deno.env / Deno.serve ואת fetch, ומריצים את ה-handler עם בקשות אמיתיות.
// הרצה: node mishna/tests/eval-store-only.test.mjs
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fnFile = path.join(here, '..', '..', 'supabase', 'functions', 'mishna-eval', 'index.ts');

const ENV = {
  SUPABASE_URL: 'https://example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'svc-test',
  MISHNA_ASR_TOKEN: 'test-only',
};
let handler = null;
globalThis.Deno = {
  env: { get: (k) => ENV[k] },
  serve: (fn) => { handler = fn; },
};

// תגובות מדומות לכל קריאת רשת. calls מתעד מה נקרא.
const calls = [];
const VALID_TICKET = 'a'.repeat(64);
let attemptStatus = 'started';
let asrDown = false;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  calls.push({ url: u, method: (init && init.method) || 'GET' });
  if (u.includes('/rest/v1/mt_attempts')) {
    return new Response(JSON.stringify([{ id: 'att-1', status: attemptStatus, expires_at: new Date(Date.now() + 3600e3).toISOString(), test_id: 't-1' }]), { status: 200 });
  }
  if (u.includes('/rest/v1/mt_asr_endpoint')) return new Response(JSON.stringify([{ url: 'https://unit-test.trycloudflare.com' }]), { status: 200 });
  if (u.includes('/rest/v1/mt_audio')) return new Response('', { status: 201 });
  if (u.endsWith('/asr')) {
    if (asrDown) return new Response('', { status: 500 });   // 503 מהשירות = עמוס (mt_asr_busy), נבדק ב-eval-practice
    return new Response(JSON.stringify({ text: 'בימי רבי', words: [{ w: 'בימי', start: 0, end: 0.4, conf: 0.9 }, { w: 'רבי', start: 0.5, end: 0.8, conf: 0.9 }], computeMs: 5 }), { status: 200 });
  }
  return new Response('not mocked: ' + u, { status: 500 });
};

// WAV PCM 16-bit מונו, 16kHz, שנייה אחת של צליל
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

async function post(body) {
  const req = new Request('https://example.test/functions/v1/mishna-eval', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const r = await handler(req);
  return { status: r.status, data: await r.json() };
}

const tests = [];
const t = (name, fn) => tests.push({ name, fn });

t('store_only: שומר עותק להשמעה, בלי Gemini ובלי לספור במכסה', async () => {
  calls.length = 0;
  const r = await post({ ticket: VALID_TICKET, audio: wavB64(), store_only: true });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.storeOnly, true);
  assert.strictEqual(r.data.transcript, '');
  assert.strictEqual(r.data.audioStored, true);
  assert.ok(!calls.some((c) => c.url.includes('generativelanguage')), 'לא אמור לפנות ל-Gemini');
  assert.ok(!calls.some((c) => c.url.includes('ai_usage_bump')), 'לא אמור לספור במכסה');
  assert.ok(calls.some((c) => c.url.includes('/rest/v1/mt_audio')), 'אמור לשמור אודיו');
});

t('תמלול: דרך השירות שלנו בלבד, ההקלטה נשמרת קודם, ובלי שום פנייה ל-Gemini', async () => {
  calls.length = 0;
  const r = await post({ ticket: VALID_TICKET, audio: wavB64() });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.transcript, 'בימי רבי');
  assert.strictEqual(r.data.words.length, 2);
  const iAudio = calls.findIndex((c) => c.url.includes('/rest/v1/mt_audio'));
  const iAsr = calls.findIndex((c) => c.url.endsWith('/asr'));
  assert.ok(iAudio >= 0 && iAsr > iAudio, 'ההקלטה אמורה להישמר לפני התמלול');
  assert.ok(!calls.some((c) => c.url.includes('googleapis')), 'לא אמור לפנות ל-Gemini');
});

t('שירות התמלול נפל: 502 mt_ai_failed, וההקלטה נשמרה', async () => {
  asrDown = true;
  try {
    const r = await post({ ticket: VALID_TICKET, audio: wavB64() });
    assert.strictEqual(r.status, 502);
    assert.strictEqual(r.data.error.code, 'mt_ai_failed');
    assert.ok(JSON.stringify(r.data).includes('"audioStored":true'));
  } finally { asrDown = false; }
});

t('store_only עם כרטיס לא תקין: 401, בלי לשמור', async () => {
  calls.length = 0;
  const r = await post({ ticket: 'b'.repeat(10), audio: wavB64(), store_only: true });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(calls.length, 0);
});

t('store_only כשהניסיון כבר נגמר: 401', async () => {
  attemptStatus = 'done';
  try {
    const r = await post({ ticket: VALID_TICKET, audio: wavB64(), store_only: true });
    assert.strictEqual(r.status, 401);
  } finally { attemptStatus = 'started'; }
});

t('store_only עם הקלטה ארוכה מדי: 400 (אותה מגבלה)', async () => {
  const r = await post({ ticket: VALID_TICKET, audio: wavB64(140), store_only: true });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.data.error.code, 'mt_bad_input');
});

t('store_only עם הקלטה קצרה מדי: 400', async () => {
  const r = await post({ ticket: VALID_TICKET, audio: wavB64(0.2), store_only: true });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.data.error.code, 'mt_too_short');
});

// טעינה: הקובץ מריץ Deno.serve בזמן הטעינה
await import(pathToFileURL(fnFile).href);
assert.ok(handler, 'Deno.serve לא נקרא');

let failed = 0;
for (const { name, fn } of tests) {
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' נכשלו' : 'הכול עבר (' + tests.length + ' בדיקות)');
process.exitCode = failed ? 1 : 0;
