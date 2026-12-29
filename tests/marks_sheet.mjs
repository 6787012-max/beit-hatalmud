// בדיקות "דף סימון V" במסך יצוא והדפסה. נתונים בדויים, בלי רשת ובלי שרת.
// הרצה: node tests/marks_sheet.mjs
// משתנים: PLAYWRIGHT_CORE (נתיב לחבילה), MARKS_ROOT (שורש קוד אחר), MARKS_OUT (תיקייה לצילום ול-PDF)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const ROOT = process.env.MARKS_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.MARKS_OUT || '';
const ORIGIN = 'http://marks.test';
const LONG = 'אייזנשטיין אברהם יצחק מנחם מנדל';   // 5 מילים
const CLASSES = ['שיעור א - הרב בדוי', 'שיעור ב - הרב דמיוני', 'שיעור ג1 - הרב לדוגמה', 'שיעור ג2 - הרב ניסיון']
  .map((name, i) => ({ id: i + 1, name }));
const FAM = ['כהן', 'לוי', 'פרידמן', 'וייס', 'שפירא', 'גולד', 'ברגר', 'רוזן'];
const students = n => Array.from({ length: n }, (_, i) => ({
  id: 1000 + i, class_id: 1 + (i % 4), family: i ? FAM[i % 8] : 'אייזנשטיין',
  name: i ? FAM[i % 8] + ' ' + ['משה', 'דוד', 'יעקב', 'שלמה'][i % 4] + ' ' + i : LONG,
}));

const HTML = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<link rel="stylesheet" href="vendor/heebo.css"><link rel="stylesheet" href="css/main.css"></head><body>
<header></header><main id="main"><div id="pages">
<section class="page active" id="page-exporter"></section>
<section class="page" id="page-other"><div class="qr-card"><input id="otherInp"><select id="otherSel"><option>א</option></select></div>
<button class="btn-primary" id="otherBtn">שמור</button></section>
</div></main></body></html>`;

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff' };

async function open(browser, count = 32) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    if (u.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
    const file = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: (TYPES[path.extname(file)] || 'application/octet-stream'), body: fs.readFileSync(file) });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(2000);
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.addInitScript(data => {
    window.__data = data;
    window.currentUser = { id: 'u7', role: 'מפקח' };
    window.CV3 = { INSTANCE_NAME: 'מוסד לדוגמה' };
    window.store = { list: async t => (window.__data[t] || []).map(x => Object.assign({}, x)) };
    window.print = () => { window.__printed = (window.__printed || 0) + 1; };
    // טיימר הגיבוי של 8 שניות שייך להדפסה אמיתית; בבדיקה הוא היה מבטל את מצב ההדפסה של לחיצה מאוחרת יותר
    const later = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...a) => ms === 8000 ? 0 : later(fn, ms, ...a);
  }, { classes: CLASSES, students: students(count) });
  await load(page);
  // תחת עומס פעולה תקינה יכולה לקחת כמה שניות. בקוד בלי המקור החדש אין טעם להמתין כך.
  if (await page.locator('#exSrc option[value="marks"]').count()) page.setDefaultTimeout(10000);
  return page;
}

async function load(page) {
  await page.goto(ORIGIN + '/');
  for (const f of ['js/ui.js', 'vendor/html2canvas.min.js', 'vendor/jspdf.umd.min.js', 'js/pdf.js', 'js/exporter.js']) {
    await page.addScriptTag({ url: ORIGIN + '/' + f });
  }
  await render(page);
}
async function render(page) {
  await page.evaluate(() => window.PAGE_RENDERERS.exporter(document.getElementById('page-exporter')));
  await page.waitForSelector('#exSheetWrap .ex-table');
}
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
});
async function pick(page, sel, value) { await page.selectOption(sel, value); await settle(page); }
async function marksSource(page) { await pick(page, '#exSrc', 'marks'); await page.waitForSelector('td.ex-mk'); await settle(page); }
async function setCols(page, n) {
  await page.fill('#exMcols', String(n));
  await page.waitForFunction(x => document.querySelector('.ex-table tbody tr').querySelectorAll('td.ex-mk').length === x, n);
  await settle(page);
}

// שם ושיעור בשורה אחת ובלי חיתוך, והטבלה בתוך הגיליון
async function layout(page, label) {
  const r = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.ex-sheet').forEach(sh => {
      const t = sh.querySelector('.ex-table'), cs = getComputedStyle(sh), box = sh.getBoundingClientRect();
      const tb = t.getBoundingClientRect();
      if (tb.left < box.left + parseFloat(cs.paddingLeft) - 1 || tb.right > box.right - parseFloat(cs.paddingRight) + 1) {
        bad.push('הטבלה חורגת: ' + Math.round(tb.width) + ' מתוך ' + Math.round(box.width));
      }
      t.querySelectorAll('[data-txt="name"], [data-txt="cls"]').forEach(c => {
        const rg = document.createRange(); rg.selectNodeContents(c);
        const tops = new Set([...rg.getClientRects()].map(x => Math.round(x.top / 4)));
        if (tops.size > 1) bad.push('נשבר: ' + c.textContent);
        if (c.scrollWidth > c.clientWidth) bad.push('נחתך: ' + c.textContent + ' ' + c.scrollWidth + '>' + c.clientWidth);
        if (rg.getBoundingClientRect().width > c.clientWidth) bad.push('גולש מהתא: ' + c.textContent);
      });
    });
    const mk = [...document.querySelector('.ex-table tbody tr').querySelectorAll('td.ex-mk')].map(c => c.getBoundingClientRect().width);
    return { bad: bad.slice(0, 4), names: document.querySelectorAll('[data-txt="name"]').length,
      spread: Math.max(...mk) - Math.min(...mk), min: Math.min(...mk) };
  });
  assert.deepEqual(r.bad, [], label);
  assert.ok(r.names > 1, label + ': אין תאי שם');
  assert.ok(r.spread <= 1.5, label + ': עמודות הסימון לא שוות (' + r.spread + ')');
  return r;
}

const pdfPages = buf => (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
function assertA4Portrait(buf) {
  const m = buf.toString('latin1').match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/);
  assert.ok(m && Math.abs(+m[1] - 595) < 3 && Math.abs(+m[2] - 842) < 3, 'לא A4 לאורך: ' + (m && m[0]));
}
async function printPdf(page) {
  await page.click('#exPrint');
  assert.ok(await page.evaluate(() => document.body.classList.contains('printing-sheet')), 'אין printing-sheet');
  const buf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  return buf;
}

const results = [];
async function check(group, name, fn) {
  try { await fn(); results.push({ group, name, ok: true }); }
  catch (e) { results.push({ group, name, ok: false, why: String(e.message || e).split('\n')[0].slice(0, 220) }); }
}

const GROUPS = {
  async layout(browser) {
    const page = await open(browser);
    await check('פריסה', 'מקור דף סימון V: A4 לאורך, מיון כיתה, 20 עמודות כברירת מחדל', async () => {
      await page.selectOption('#exOrient', 'landscape');
      await page.selectOption('#exPaper', 'a3');
      await marksSource(page);
      const r = await page.evaluate(() => ({
        v: ['#exPaper', '#exOrient', '#exSort', '#exMcols'].map(s => document.querySelector(s).value),
        head: [...document.querySelector('.ex-table thead tr').cells].map(c => c.textContent),
        nameLocked: document.querySelectorAll('#exCols input')[1].disabled,
        cls: [...new Set([...document.querySelectorAll('td[data-txt="cls"]')].map(c => c.textContent))],
        editable: [...new Set([...document.querySelectorAll('td.ex-mk')].map(c => c.isContentEditable))],
      }));
      assert.deepEqual(r.v, ['a4', 'portrait', 'cls', '20']);
      assert.deepEqual(r.head, ['#', 'שם התלמיד', 'שיעור', ...Array.from({ length: 20 }, (_, i) => String(i + 1))]);
      assert.equal(r.nameLocked, true);
      assert.deepEqual(r.cls, ['שיעור א', 'שיעור ב', 'שיעור ג1', 'שיעור ג2']);
      assert.deepEqual(r.editable, [false]);
    });
    await check('פריסה', '20 עמודות: שורה אחת, בלי חריגה, בלי המלצה', async () => {
      const r = await layout(page, '20');
      assert.ok(r.min >= 15.1, 'ריבוע צר: ' + r.min);
      assert.equal((await page.textContent('#exHint')).trim(), '');
    });
    await check('פריסה', '12 ו-30 עמודות; ב-30 מופיעה המלצה', async () => {
      await setCols(page, 12); await layout(page, '12');
      assert.equal((await page.textContent('#exHint')).trim(), '');
      await setCols(page, 30); await layout(page, '30');
      assert.match(await page.textContent('#exHint'), /לרוחב או לבחור פחות עמודות/);
    });
    await check('פריסה', '40 עמודות וגופן 24: השם לא נדחס והטבלה לא חורגת', async () => {
      await setCols(page, 40); await layout(page, '40');
      await page.fill('#exFont', '24'); await settle(page); await layout(page, '40 גופן 24');
      await page.fill('#exFont', '13'); await setCols(page, 20);
    });
    await check('פריסה', 'התאם לרוחב, לעמודים, דחוס לעמוד אחד, A3 ולרוחב', async () => {
      await pick(page, '#exFit', 'width'); await layout(page, 'רוחב');
      await pick(page, '#exFit', 'page'); await layout(page, 'עמוד');
      await page.click('#exSqueeze'); await settle(page); await layout(page, 'דחוס');
      await pick(page, '#exFit', '');
      await pick(page, '#exOrient', 'landscape'); await layout(page, 'לרוחב');
      await pick(page, '#exPaper', 'a3'); await layout(page, 'A3');
      await pick(page, '#exPaper', 'a4'); await pick(page, '#exOrient', 'portrait');
    });
    await check('פריסה', 'עמוד נפרד לכל שיעור, וביטול # ושיעור', async () => {
      await page.check('#exSplit'); await settle(page);
      assert.equal(await page.locator('.ex-sheet').count(), 4);
      await layout(page, 'פיצול');
      await page.uncheck('#exSplit');
      await page.uncheck('#exCols input[data-col="0"]');
      await page.uncheck('#exCols input[data-col="2"]'); await settle(page);
      const head = await page.evaluate(() => [...document.querySelector('.ex-table thead tr').cells].map(c => c.textContent));
      assert.equal(head[0], 'שם התלמיד');
      assert.equal(head.length, 21);
      await layout(page, 'בלי # ושיעור');
    });
    await check('פריסה', 'אין שגיאות בדף', async () => { assert.deepEqual(page.errors, []); });
  },

  async marks(browser) {
    const page = await open(browser);
    const cell = (sid, col) => 'td.ex-mk[data-sid="' + sid + '"][data-col="' + col + '"]';
    const on = async (sid, col) => (await page.textContent(cell(sid, col))) === '✓';
    await check('סימון', 'לחיצה מסמנת ולחיצה נוספת מוחקת', async () => {
      await marksSource(page);
      await page.click(cell(1000, 3)); assert.equal(await on(1000, 3), true);
      await page.click(cell(1000, 3)); assert.equal(await on(1000, 3), false);
    });
    await check('סימון', 'מקלדת: רווח ואנטר', async () => {
      await page.focus(cell(1001, 2));
      await page.keyboard.press('Space'); assert.equal(await on(1001, 2), true);
      await page.keyboard.press('Enter'); assert.equal(await on(1001, 2), false);
      await page.keyboard.press('Enter'); assert.equal(await on(1001, 2), true);
    });
    await check('סימון', 'עריכת תאים קיימת ממשיכה לעבוד, וכותרת עמודה נשמרת', async () => {
      await page.click('th.ex-mkh[data-col="4"]');
      await page.keyboard.press('End'); await page.keyboard.type('ש');
      assert.equal(await page.textContent('th.ex-mkh[data-col="4"]'), '4ש');
      await page.click('td[data-txt="name"] >> nth=0');
      await page.keyboard.press('End'); await page.keyboard.type(' נ');
      assert.match(await page.textContent('td[data-txt="name"] >> nth=0'), / נ/);
    });
    await check('סימון', 'נשמר אחרי טעינה מחדש, לפי מזהה ועמודה בלבד', async () => {
      await page.click(cell(1002, 18));
      await load(page); await marksSource(page);
      assert.equal(await on(1001, 2), true); assert.equal(await on(1002, 18), true);
      assert.equal(await page.textContent('th.ex-mkh[data-col="4"]'), '4ש');
      const raw = await page.evaluate(() => localStorage.getItem('cv3-marks:u7'));
      assert.deepEqual(JSON.parse(raw), { n: 20, marks: { 1001: [2], 1002: [18] }, heads: { 4: '4ש' } });
    });
    await check('סימון', 'הקטנת מספר העמודות והגדלה מחזירה סימונים', async () => {
      await setCols(page, 12); assert.equal(await page.locator(cell(1002, 18)).count(), 0);
      await setCols(page, 20); assert.equal(await on(1002, 18), true);
    });
    await check('סימון', 'כניסה שנייה למסך: לחיצה אחת מסמנת פעם אחת', async () => {
      await render(page); await marksSource(page);
      await page.click(cell(1003, 1)); assert.equal(await on(1003, 1), true);
    });
    await check('סימון', 'סינון שיעורים', async () => {
      await page.uncheck('#exCls input[value="1"]'); await settle(page);
      assert.equal(await page.locator('.ex-table tbody tr').count(), 24);
      await page.uncheck('#exCls input[value="2"]'); await page.uncheck('#exCls input[value="3"]'); await settle(page);
      assert.equal(await page.locator('.ex-table tbody tr').count(), 8);
      assert.equal(await on(1003, 1), true);
      for (const v of ['1', '2', '3']) await page.check('#exCls input[value="' + v + '"]');
      await settle(page);
    });
    await check('סימון', 'יצוא לאקסל כולל כותרות וסימונים', async () => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exCsv')]);
      const csv = fs.readFileSync(await dl.path(), 'utf8');
      assert.match(csv, /"שם התלמיד","שיעור","1"/);
      assert.equal((csv.match(/✓/g) || []).length, 3);
    });
    await check('סימון', 'נקה סימונים: ביטול שומר, אישור מוחק', async () => {
      await page.click('#exMclear'); await page.click('.modal-ov [data-act="cancel"]');
      assert.equal(await on(1001, 2), true);
      await page.click('#exMclear'); await page.click('.modal-ov [data-act="save"]');
      await page.waitForFunction(() => ![...document.querySelectorAll('td.ex-mk')].some(c => c.textContent === '✓'));
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('cv3-marks:u7')).marks), {});
    });
    await check('סימון', 'אחסון חסום: הדף ממשיך לעבוד', async () => {
      await page.addInitScript(() => { Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error('חסום'); }; });
      await load(page); await marksSource(page);
      await page.click(cell(1000, 1)); assert.equal(await on(1000, 1), true);
      assert.deepEqual(page.errors, []);
    });
  },

  async print(browser) {
    const page = await open(browser, 30);
    await check('הדפסה', '30 תלמידים ו-20 עמודות: עמוד A4 לאורך אחד', async () => {
      await marksSource(page);
      for (const s of ['1000', '1004', '1008']) await page.click('td.ex-mk[data-sid="' + s + '"][data-col="1"]');
      await page.click('td.ex-mk[data-sid="1004"][data-col="5"]');
      await page.evaluate(() => { document.activeElement.blur(); document.querySelectorAll('.ex-cell-sel').forEach(e => e.classList.remove('ex-cell-sel')); });
      assert.equal(await page.locator('.ex-table tbody tr').count(), 30);
      if (OUT) await page.locator('.ex-sheet').screenshot({ path: path.join(OUT, 'marks-20.png') });
      const buf = await printPdf(page);
      if (OUT) fs.writeFileSync(path.join(OUT, 'marks-20.pdf'), buf);
      assert.equal(pdfPages(buf), 1);
      assertA4Portrait(buf);
    });
    await check('הדפסה', 'במצב הדפסה: שורה אחת ובלי חריגה', async () => {
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 703, height: 1000 });   // 186 מ"מ, רוחב ההדפסה
      await page.evaluate(() => document.body.classList.add('printing-sheet'));
      await layout(page, 'הדפסה');
      await page.evaluate(() => document.body.classList.remove('printing-sheet'));
      await page.emulateMedia({ media: null });   // 'screen' היה כופה מראה מסך גם על ה-PDF
      await page.setViewportSize({ width: 1200, height: 900 });
    });
    await check('הדפסה', 'הורדת PDF: עמוד אחד', async () => {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#exPdf')]);
      assert.equal(pdfPages(fs.readFileSync(await dl.path())), 1);
    });
    await check('הדפסה', 'דחוס לעמוד אחד, ועמוד נפרד לכל שיעור', async () => {
      await page.click('#exSqueeze'); await settle(page);
      assert.equal(pdfPages(await printPdf(page)), 1);
      await page.selectOption('#exFit', ''); await page.check('#exSplit'); await settle(page);
      assert.equal(pdfPages(await printPdf(page)), 4);
    });
  },

  async others(browser) {
    const page = await open(browser);
    await check('מקורות קיימים', 'רשימת תלמידים כרגיל', async () => {
      const head = await page.evaluate(() => [...document.querySelector('.ex-table thead tr').cells].map(c => c.textContent));
      assert.deepEqual(head, ['#', 'שם התלמיד', 'כיתה', 'טלפון אב', 'טלפון אם']);
      assert.equal(await page.locator('.ex-table tbody tr').count(), 32);
      assert.equal(await page.locator('#exCols input').count(), 18);
      for (const k of [4, 5, 6]) await page.check('#exCols input[data-col="' + k + '"]');
      await settle(page);
      assert.match(await page.textContent('#exHint'), /דף לרוחב/);
      assert.equal(await page.locator('.ex-mk, .ex-marks').count(), 0);
    });
    await check('מקורות קיימים', 'טבלה ריקה כרגיל', async () => {
      await pick(page, '#exSrc', 'blank');
      await page.waitForFunction(() => document.querySelector('.ex-table th').textContent === 'שם התלמיד' &&
        document.querySelectorAll('.ex-table thead th').length === 3);
      assert.equal(await page.locator('.ex-table tbody tr').count(), 32);
      assert.equal(await page.locator('.ex-mk, .ex-marks').count(), 0);
      assert.equal(await page.isVisible('#exBlankBar'), true);
      const m = page.locator('#exMarksBar');
      if (await m.count()) assert.equal(await m.isVisible(), false);
      assert.deepEqual(page.errors, []);
    });
  },

  async readonly(browser) {
    const page = await open(browser);
    await page.evaluate(() => document.body.classList.add('mode-readonly'));
    await check('צפייה בלבד', 'כפתור הדפסה גלוי ועובד', async () => {
      assert.equal(await page.isVisible('#exPrint'), true);
      await page.click('#exPrint');
      assert.equal(await page.evaluate(() => window.__printed), 1);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    });
    await check('צפייה בלבד', 'שדות המסך פעילים: מקור, מספר עמודות, סימון, ניקוי', async () => {
      await page.click('#exSrc', { timeout: 6000 });
      await page.keyboard.press('Escape');
      await marksSource(page);
      await page.click('#exMcols', { timeout: 6000 });
      await page.keyboard.press('Control+A'); await page.keyboard.type('12');
      await page.waitForFunction(() => document.querySelector('.ex-table tbody tr').querySelectorAll('td.ex-mk').length === 12);
      await page.click('td.ex-mk >> nth=0');
      assert.equal(await page.textContent('td.ex-mk >> nth=0'), '✓');
      await page.click('#exMclear'); await page.click('.modal-ov [data-act="save"]', { timeout: 6000 });
      await page.waitForFunction(() => document.querySelector('td.ex-mk').textContent === '');
    });
    await check('צפייה בלבד', 'מסך אחר נשאר חסום', async () => {
      const r = await page.evaluate(() => {
        document.getElementById('page-exporter').classList.remove('active');
        document.getElementById('page-other').classList.add('active');
        return [getComputedStyle(document.getElementById('otherInp')).pointerEvents,
          getComputedStyle(document.getElementById('otherSel')).pointerEvents,
          getComputedStyle(document.getElementById('otherBtn')).display];
      });
      assert.deepEqual(r, ['none', 'none', 'none']);
    });
  },
};

if (OUT) fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await Promise.all(Object.entries(GROUPS).map(([name, fn]) =>
    fn(browser).catch(e => results.push({ group: name, name: 'הקבוצה קרסה', ok: false, why: String(e.message).split('\n')[0] }))));
} finally {
  await browser.close();
}
for (const r of results.sort((a, b) => a.group.localeCompare(b.group, 'he'))) {
  console.log((r.ok ? 'עבר   ' : 'נכשל  ') + r.group + ' | ' + r.name + (r.ok ? '' : ' | ' + r.why));
}
const failed = results.filter(r => !r.ok).length;
console.log(`סה"כ ${results.length} בדיקות: ${results.length - failed} עברו, ${failed} נכשלו (${Math.round((Date.now() - t0) / 1000)} שניות)`);
process.exit(failed ? 1 : 0);
