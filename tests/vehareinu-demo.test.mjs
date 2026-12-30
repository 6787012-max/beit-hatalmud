// בדיקות לכפתור "והראנו בבנינו (הדגמה)": מוצג רק למשתמשים מורשים (לפי מספר משתמש), ההדגמה נטענת במסך מלא.
// שום סיסמה אמיתית לא נכתבת כאן ולא נקראת מנתוני הדמו: המשתמשים נוצרים בזמן הבדיקה בתוך מצב הדמו בלבד.
// שרת מדומה: tests/fixtures/vehareinu-stub.html במקום ההדגמה האמיתית, ו-Storage מדומה. בלי Supabase ובלי רשת חיצונית.
// הרצה: node --test tests/vehareinu-demo.test.mjs
// משתנים: PLAYWRIGHT_CORE (נתיב ל-playwright-core/index.js), DEMO_PORT (ברירת מחדל 8093)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'C:/projects/beit-hatalmud/node_modules/playwright-core/index.js');
const PORT = process.env.DEMO_PORT || '8093';
const BASE = `http://127.0.0.1:${PORT}/`;
const FIXTURE = BASE + 'tests/fixtures/vehareinu-stub.html';
const TITLE = 'והראנו בבנינו - הדגמה';
const TEST_PW = 'pw-test-only-1';                    // סיסמה בדויה לחשבון בדיקה שנוצר בזמן הריצה

// בכניסה ראשונה app.js מרענן את הדף כשה-service worker תופס שליטה, וזה סוגר את ההדגמה באמצע הבדיקה.
// מנטרלים אותו כאן בלבד; הסינון שלו עצמו נבדק בנפרד.
const NO_SW = { serviceWorkers: 'block' };
let server, browser;

async function newPage(ctx) {
  await ctx.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  // רישום אחרון גובר: מכריח מצב הדמו (בלי Supabase), כך שהכניסה נעשית מול מצב הדמו המקומי בלבד
  await ctx.route('**/js/config.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: "window.CV3={INSTANCE:'beit-hatalmud',INSTANCE_NAME:'בדיקה',SUPABASE_URL:'',SUPABASE_ANON_KEY:''};window.CV3.DEMO=true;"
  }));
  return ctx.newPage();
}
// יוצר משתמש בדיקה בתוך מצב הדמו המקומי ומחזיר את המספר שלו
async function addUser(page, name, role) {
  await page.evaluate(async ({ name, role, pw }) => {
    await window.store.add('users', { name, phone: '0000000000', password: pw, role, active: true });
  }, { name, role, pw: TEST_PW });
  return page.evaluate(async (name) => {
    const list = await window.store.list('users');
    return list.find(x => x.name === name).id;
  }, name);
}
async function login(page, name) {
  await page.locator('#loginTz').evaluate(el => el.removeAttribute('readonly'));
  await page.locator('#loginPw').evaluate(el => el.removeAttribute('readonly'));
  await page.fill('#loginTz', name);
  await page.fill('#loginPw', TEST_PW);
  await page.click('#loginBtn');
  await page.waitForFunction(() => !!(window.Auth && window.Auth.currentUser), null, { timeout: 15000 });
}
// Storage מדומה: קישורים חתומים שמצביעים לקובץ הבדוי, או דחייה (כמו מדיניות שחוסמת)
async function fakeStorage(page, mode) {
  await page.evaluate(({ url, mode }) => {
    window.vhDemo._setStorageForTest({
      createSignedUrls: async (paths) => (mode === 'denied'
        ? { data: null, error: { message: 'denied' } }
        : { data: paths.map(p => ({ path: p, signedUrl: url, error: null })), error: null })
    });
  }, { url: FIXTURE, mode });
}

test.before(async () => {
  // שרת קבצים קטן בתוך הבדיקה: http.server של פייתון השמיט לפעמים קובץ, והבדיקה נכשלה סתם
  const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, BASE).pathname);
    const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
    });
  });
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(Number(PORT), '127.0.0.1', ok); });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
});
test.after(async () => {
  if (browser) await browser.close();
  if (server) { server.closeAllConnections(); server.close(); }
});

test('לפני כניסה הכפתור מוסתר', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  await page.goto(BASE);
  assert.equal(await page.locator('#demoLink').count(), 1);
  assert.equal(await page.locator('#demoLink').isHidden(), true);
  await ctx.close();
});

test('משתמש מורשה רואה את הכפתור; משתמש אחר לא, וכתובת ישירה במערכת לא פותחת', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  await page.goto(BASE);
  const allowedId = await addUser(page, 'בדיקה מורשה', 'מחנך');
  const otherId = await addUser(page, 'בדיקה לא מורשה', 'מחנך');
  await page.evaluate(id => { window.VH_DEMO_ALLOW = [id]; }, allowedId);
  await login(page, 'בדיקה מורשה');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#demoLink').isVisible(), true);
  await page.evaluate(() => window.Auth.logout && window.Auth.logout());
  await page.waitForTimeout(500);
  await login(page, 'בדיקה לא מורשה').catch(() => {});
  await page.waitForTimeout(300);
  assert.notEqual(otherId, allowedId);
  assert.equal(await page.locator('#demoLink').isHidden(), true);
  await page.goto(BASE + '#vehareinu-demo');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#vhDemoOverlay').count(), 0);
  await ctx.close();
});

test('מורשה: לחיצה פותחת את ההדגמה במסך מלא עם sandbox ופס קבוע; משתנים מוזרקים; קוד 4821 נכנס; חזרה סוגרת', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  await page.goto(BASE);
  const id = await addUser(page, 'בדיקה מורשה', 'מחנך');
  await page.evaluate(v => { window.VH_DEMO_ALLOW = [v]; }, id);
  await login(page, 'בדיקה מורשה');
  await fakeStorage(page, 'ok');
  await page.click('#demoLink');
  await page.locator('#vhDemoOverlay iframe').waitFor({ timeout: 15000 });
  assert.ok((await page.locator('#vhDemoOverlay').innerText()).includes('הדגמה, נתונים לדוגמה בלבד'));
  const frame = page.locator('#vhDemoOverlay iframe');
  const sandbox = await frame.getAttribute('sandbox');
  assert.ok(sandbox.includes('allow-scripts'));
  assert.equal(sandbox.includes('allow-same-origin'), false, 'אסור allow-same-origin');
  const fh = page.frameLocator('#vhDemoOverlay iframe');
  await fh.locator('body').waitFor({ timeout: 10000 });
  const fr = page.frames().find(f => f !== page.mainFrame());
  const inj = await fr.evaluate(() => ({ nav0: window.KB_NAV0 === true, hasBooklet36: !!(window.KB_FILES && window.KB_FILES['booklet/p36.jpg']), hasVideo: !!(window.KB_FILES && window.KB_FILES['video.mp4']) }));
  assert.deepEqual(inj, { nav0: true, hasBooklet36: true, hasVideo: true });
  await fh.locator('#code').fill('4821');
  await fh.locator('#enter').click();
  await fh.locator('#app').waitFor({ timeout: 10000 });
  await page.click('#vhDemoOverlay .vh-demo-back');
  assert.equal(await page.locator('#vhDemoOverlay').count(), 0);
  await ctx.close();
});

test('ההדגמה לא ניגשת לאחסון או לחלון האב, ואין בקשות רשת חיצוניות', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  const external = [];
  page.on('request', r => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('blob:') && !u.startsWith('data:') && u !== 'about:srcdoc') external.push(u); });
  await page.goto(BASE);
  const id = await addUser(page, 'בדיקה מורשה', 'מחנך');
  await page.evaluate(v => { window.VH_DEMO_ALLOW = [v]; }, id);
  await login(page, 'בדיקה מורשה');
  await fakeStorage(page, 'ok');
  await page.click('#demoLink');
  await page.locator('#vhDemoOverlay iframe').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  const fr = page.frames().find(f => f !== page.mainFrame());
  assert.ok(fr, 'ההדגמה חייבת להיות פריים');
  const access = await fr.evaluate(() => {
    const out = {};
    try { void window.parent.document.title; out.parent = 'open'; } catch (e) { out.parent = 'blocked'; }
    try { void window.localStorage; out.storage = 'open'; } catch (e) { out.storage = 'blocked'; }
    return out;
  });
  assert.equal(access.parent, 'blocked');
  assert.equal(access.storage, 'blocked');
  assert.deepEqual(external, [], 'אסור בקשות רשת חיצוניות');
  await ctx.close();
});

test('הרשאה נדחתה או קישור פג: מוצגת הודעה ברורה ואין מסגרת', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  await page.goto(BASE);
  const id = await addUser(page, 'בדיקה מורשה', 'מחנך');
  await page.evaluate(v => { window.VH_DEMO_ALLOW = [v]; }, id);
  await login(page, 'בדיקה מורשה');
  await fakeStorage(page, 'denied');
  await page.click('#demoLink');
  await page.locator('#vhDemoOverlay .vh-demo-msg').waitFor({ timeout: 10000 });
  assert.ok((await page.locator('#vhDemoOverlay .vh-demo-msg').innerText()).includes('לא ניתן לפתוח את ההדגמה'));
  assert.equal(await page.locator('#vhDemoOverlay iframe').count(), 0);
  await ctx.close();
});

async function openAs(ctx, route) {
  const page = await newPage(ctx);
  await page.route('**/vehareinu-stub.html*', route);
  await page.goto(BASE);
  const id = await addUser(page, 'בדיקה מורשה', 'מחנך');
  await page.evaluate(v => { window.VH_DEMO_ALLOW = [v]; }, id);
  await login(page, 'בדיקה מורשה');
  await fakeStorage(page, 'ok');
  await page.click('#demoLink');
  return page;
}
const STUB = fs.readFileSync(path.join(here, 'fixtures', 'vehareinu-stub.html'), 'utf8');
const okStub = r => r.fulfill({ contentType: 'text/html', body: STUB });

test('רשת איטית: בזמן ההורדה מוצג חיווי טעינה, ולא מסך ריק', async () => {
  const ctx = await browser.newContext(NO_SW);
  let free; const gate = new Promise(r => { free = r; });
  const page = await openAs(ctx, async r => { await gate; await okStub(r); });
  await page.locator('.vh-demo-load').waitFor({ timeout: 5000 });
  assert.ok((await page.locator('.vh-demo-load').innerText()).includes('ההדגמה נטענת'));
  free();
  await page.frameLocator('#vhDemoOverlay iframe').locator('#code').waitFor({ timeout: 10000 });
  await page.locator('.vh-demo-load').waitFor({ state: 'hidden', timeout: 2000 });
  assert.equal(await page.locator('#vhDemoOverlay iframe').isVisible(), true, 'ההדגמה גלויה');
  await ctx.close();
});

test('ההורדה נקטעה פעם אחת: מנסים שוב לבד וההדגמה נפתחת', async () => {
  const ctx = await browser.newContext(NO_SW);
  let n = 0;
  const page = await openAs(ctx, r => (++n === 1 ? r.abort() : okStub(r)));
  await page.frameLocator('#vhDemoOverlay iframe').locator('#code').waitFor({ timeout: 10000 });
  assert.equal(n, 2);
  await ctx.close();
});

test('הקובץ הגיע אבל לא צויר כלום: הודעה עם קוד, ולא מסך לבן', async () => {
  const ctx = await browser.newContext(NO_SW);
  await ctx.addInitScript(() => { window.VH_DEMO_PAINT_MS = 1500; });
  const page = await openAs(ctx, r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body><script>throw new Error("x")</script></body></html>' }));
  const box = page.locator('#vhDemoOverlay .vh-demo-msg');
  await box.waitFor({ timeout: 10000 });
  assert.ok((await box.innerText()).includes('(קוד: blank)'));
  assert.equal(await page.locator('#vhDemoOverlay iframe').count(), 0);
  await ctx.close();
});

test('נחסם בסינון (418): הודעה עם הסיבה והקוד, וכפתור לנסות שוב שעובד', async () => {
  const ctx = await browser.newContext(NO_SW);
  let blocked = true;
  const page = await openAs(ctx, r => (blocked ? r.fulfill({ status: 418, body: 'x' }) : okStub(r)));
  const box = page.locator('#vhDemoOverlay .vh-demo-msg');
  await box.waitFor({ timeout: 10000 });
  const txt = await box.innerText();
  assert.ok(txt.includes('סינון האינטרנט') && txt.includes('http-418'), txt);
  assert.equal(await page.locator('#vhDemoOverlay iframe').count(), 0);
  blocked = false;
  await page.click('.vh-demo-again');
  await page.frameLocator('#vhDemoOverlay iframe').locator('#code').waitFor({ timeout: 10000 });
  assert.equal(await box.isVisible(), false);
  await ctx.close();
});

test('מנהל אחר, שאינו ברשימה, לא רואה את הכפתור', async () => {
  const ctx = await browser.newContext(NO_SW);
  const page = await newPage(ctx);
  await page.goto(BASE);
  const otherAdmin = await addUser(page, 'בדיקה מנהל אחר', 'מנהל');
  const listed = ['32f84274-a2e7-4929-b9f2-cd9c9258b2cc', 'efb7ba7d-3f92-4c36-957a-e3b18ad6882a'];
  assert.equal(listed.includes(String(otherAdmin)), false, 'המנהל הבדוי לא ברשימה');
  await login(page, 'בדיקה מנהל אחר');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#demoLink').isHidden(), true);
  assert.equal(await page.evaluate(() => window.vhDemo.allowed(window.Auth.currentUser)), false);
  await ctx.close();
});

test('שירות העבודה לא שומר קבצי הדגמה או קישורים חתומים (בדיקת קוד)', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("u.origin !== location.origin"), 'הסינון לפי מקור קיים');
  assert.ok(sw.includes("'/demo/'") && sw.includes("'token='"), 'חסימה מפורשת של נתיבי הדגמה וקישורים עם token');
});
