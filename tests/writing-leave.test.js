// אזהרה על יציאה בלי שמירה ממעקב הכתיבה: node --test tests/writing-leave.test.js
// טוען את index.html האמיתי במצב הדגמה (config.js ריק), בלי רשת.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let chromium = null;
for (const p of [process.env.PLAYWRIGHT_CORE, 'playwright-core', path.join(os.homedir(), 'maale-amos-site/node_modules/playwright-core')]) {
  if (chromium || !p) continue;
  try { chromium = require(p).chromium; } catch (_) {}
}
const skip = !chromium || !fs.existsSync(EDGE) ? 'אין playwright-core או Edge' : false;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

test('מעקב כתיבה: אזהרה לפני יציאה בלי שמירה', { skip, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    const dialogs = [], pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('dialog', d => { dialogs.push(d.type()); d.dismiss().catch(() => {}); });
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname !== '127.0.0.1') return route.abort();
      if (u.pathname === '/js/config.js') return route.fulfill({ contentType: TYPES['.js'], body: 'window.CV3={DEMO:true};' });
      const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, contentType: 'text/plain', body: '' });
      return route.fulfill({ contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    await page.goto('http://127.0.0.1/', { waitUntil: 'load' });
    await page.addStyleTag({ content: '*{transition:none!important;animation:none!important;scroll-behavior:auto!important}.toast-host{pointer-events:none}' });
    await page.evaluate(() => {
      const u = { id: 'u1', role: 'מנהל', perms: null, name: 'בדיקה' };
      window.Auth.currentUser = u; window.currentUser = u;
      window.store._mem.writing = [];
      window.store._mem.writing_metrics = [1, 2].map(id => ({ id, name: 'מדד ' + id, kind: 'single', sort_order: id, active: true,
        options: [{ k: 'good', t: 'טוב', tone: 'good' }, { k: 'bad', t: 'חלש', tone: 'bad' }] }));
      window.store._mem.writing_activities = [{ id: 1, title: 'פעילות', category: 'סדר המחברת', instructions: 'לשמור', active: true }];
      window.showPage('writetrack');
    });
    await page.waitForSelector('#wtClass option:nth-child(2)', { state: 'attached' });
    const all = await page.$eval('#wtClass option:nth-child(2)', o => o.value);
    await page.selectOption('#wtClass', all);
    const ids = await page.$$eval('.wt-st', x => x.slice(0, 2).map(b => b.dataset.sid));
    const name = () => page.textContent('.wt-ph h3');
    const active = () => page.$eval('.page.active', p => p.id);
    const asked = async () => { await page.waitForSelector('.modal-card:has-text("לא נשמרו")'); };
    const answer = async a => { await page.click('.modal-card [data-act="' + a + '"]'); await page.waitForSelector('.modal-card', { state: 'detached' }); };
    const quiet = async () => assert.strictEqual(await page.$('.modal-card'), null, 'אזהרה מיותרת');
    const good = '.wt-o[data-mid="1"][data-k="good"]';
    const reload = async () => { const n = dialogs.length; await page.reload({ timeout: 1500 }).catch(() => {}); return dialogs.length - n; };

    // בלי שינוי: אין אזהרה, וגם לא אחרי שינוי שבוטל
    await page.click('.wt-st[data-sid="' + ids[0] + '"]');
    const first = await name();
    await page.click(good); await page.click(good);
    await page.click('.wt-st[data-sid="' + ids[1] + '"]');
    await quiet();
    assert.notStrictEqual(await name(), first);

    // מיפוי: מעבר תלמיד. ביטול משאיר הכול, אישור עובר
    await page.click('.wt-st[data-sid="' + ids[0] + '"]');
    await page.click(good);
    await page.fill('#wtNote', 'הערה חשובה');
    await page.click('.wt-st[data-sid="' + ids[1] + '"]');
    await asked(); await answer('cancel');
    assert.strictEqual(await name(), first);
    assert.strictEqual(await page.inputValue('#wtNote'), 'הערה חשובה');
    assert.strictEqual(await page.getAttribute(good, 'aria-pressed'), 'true');

    // מעבר לשונית לא מוחק את המיפוי ולכן לא שואל, אבל יציאה משם כן
    await page.click('.wt-tab[data-tab="plan"]');
    await quiet();
    await page.waitForSelector('[data-gadd]');
    // סגירה או רענון של הדפדפן
    assert.strictEqual(await reload(), 1);
    assert.strictEqual(dialogs[0], 'beforeunload');
    // כפתור חזרה לתפריט
    await page.click('.wt .back');
    await asked(); await answer('cancel');
    assert.strictEqual(await active(), 'page-writetrack');
    // כתובת אחרת: ביטול מחזיר גם את הכתובת
    await page.evaluate(() => { location.hash = '#students'; });
    await asked(); await answer('cancel');
    assert.strictEqual(await active(), 'page-writetrack');
    assert.strictEqual(await page.evaluate(() => location.hash), '#writetrack');
    // החלפת כיתה: ביטול מחזיר את הבחירה
    await page.selectOption('#wtClass', { index: 2 });
    await asked(); await answer('cancel');
    assert.strictEqual(await page.inputValue('#wtClass'), all);
    // יציאה מהמערכת
    await page.evaluate(() => { window.Auth.logout && window.Auth.logout(); });
    if (await page.evaluate(() => !!window.Auth.logout)) { await asked(); await answer('cancel'); assert.strictEqual(await page.evaluate(() => !!window.currentUser), true); }

    // אחרי שמירה אין אזהרה
    await page.click('.wt-tab[data-tab="map"]');
    assert.strictEqual(await page.inputValue('#wtNote'), 'הערה חשובה');
    await page.click('#wtSaveStay');
    await page.waitForFunction(() => window.store._mem.writing.length === 1);
    await page.waitForSelector('.wt-hist');
    await page.click('.wt-st[data-sid="' + ids[1] + '"]');
    await quiet();

    // משימה חצי כתובה: מעבר לשונית שואל, גם כשהמילוי בא מהמאגר
    await page.click('.wt-tab[data-tab="tasks"]');
    await page.click('[data-lpick]'); await page.click('[data-use="1"]');
    await page.click('.wt-tab[data-tab="eval"]');
    await asked(); await answer('cancel');
    assert.strictEqual(await page.inputValue('[data-tform] [data-f="title"]'), 'פעילות');
    await page.click('.wt-tab[data-tab="eval"]');
    await asked(); await answer('save');
    await page.waitForSelector('.wt-tab.on[data-tab="eval"]');

    // תוכנית אישית נשמרת בין תלמידים, אבל לא ביציאה מהמסך
    await page.click('.wt-tab[data-tab="plan"]');
    await page.fill('[data-p="ideas"]', 'רעיון');
    await page.click('.wt-st[data-sid="' + ids[0] + '"]');
    await quiet();
    await page.click('.wt .back');
    await asked(); await answer('cancel');
    await page.click('.wt-st[data-sid="' + ids[1] + '"]');
    await page.waitForFunction(() => (document.querySelector('[data-p="ideas"]') || {}).value === 'רעיון');

    // אישור היציאה עובד, ואחריו אין שאלות נוספות
    await page.click('.wt .back');
    await asked(); await answer('save');
    assert.strictEqual(await active(), 'page-home');
    await quiet();
    assert.strictEqual(await page.evaluate(() => window.UI.unsaved()), false);

    // ניתוק כפוי (המשתמש כבר לא מחובר) לא נעצר על אזהרה
    await page.evaluate(() => window.showPage('writetrack'));
    await page.waitForSelector('.wt-st');
    await page.click('.wt-st[data-sid="' + ids[0] + '"]');
    await page.click('.wt-o[data-mid="2"][data-k="bad"]');
    assert.strictEqual(await page.evaluate(() => window.UI.unsaved()), true);
    await page.evaluate(() => { window.currentUser = null; });
    assert.strictEqual(await page.evaluate(() => window.UI.unsaved()), false);
    assert.deepStrictEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
});
