// בדיקת מסך בדפדפן חסר-חלון: node --test tests/writing-screen.test.js
// המאגר הוא מאגר הדמו שבזיכרון (js/store.js בלי Supabase). שום בקשה לא יוצאת לרשת.
// דורש playwright-core (משתנה סביבה PLAYWRIGHT_CORE) ודפדפן Edge; בלעדיהם הבדיקה מדולגת.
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

const SCRIPTS = ['ui', 'store', 'writing-core', 'writing-tabs', 'writing-contests', 'writing-track'];
const HTML = '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<link rel="stylesheet" href="css/main.css">' +
  // בלי אנימציות, והודעות קופצות לא חוסמות לחיצות: הנהג לא מחכה להן
  '<style>*{transition:none!important;animation:none!important;scroll-behavior:auto!important}.toast-host{pointer-events:none}</style></head><body><div id="root"></div>' + SCRIPTS.map(s => '<script src="js/' + s + '.js"></script>').join('') + '</body></html>';

const METRICS = ['קשקושים ושרבוטים', 'ניקיון הדפים'].map((name, i) => ({ id: i + 1, name, kind: 'single', sort_order: i, active: true,
  options: [{ k: 'good', t: 'טוב', tone: 'good' }, { k: 'mid', t: 'בינוני', tone: 'mid' }, { k: 'bad', t: 'חלש', tone: 'bad' }] }));

async function boot(page) {
  await page.evaluate(async metrics => {
    window.currentUser = { id: 'u1', role: 'מלמד', perms: [] };
    window.Auth = { isReadonly: () => !!window.__readonly };
    window.__prints = []; window.__scanReads = []; window.__revoked = []; window.__fullscreen = 0;
    // מסך מלא אמיתי איטי בדפדפן חסר-חלון: רושמים שנקרא, ולא מבצעים
    Element.prototype.requestFullscreen = () => { window.__fullscreen++; return Promise.resolve(); };
    window.print = () => { window.__prints.push(document.getElementById('wtPrintArea').textContent); window.dispatchEvent(new Event('afterprint')); };
    // רישום כל קריאה של טבלת הסריקות: אף רשימה לא אמורה לטעון את התוכן
    ['list', 'byStudent'].forEach(f => { const orig = window.store[f]; window.store[f] = (t, a) => { if (t === 'writing_scans') window.__scanReads.push(a || null); return orig(t, a); }; });
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = u => { window.__revoked.push(u); revoke(u); };
    const mem = window.store._mem;
    mem.writing = [];
    mem.writing_metrics = metrics;
    mem.writing_activities = [{ id: 1, title: 'מכתב להורים', category: 'כתיבה טיפולית', instructions: 'לכתוב בחופשיות', active: true },
      { id: 2, title: 'דפים ישרים', category: 'סדר המחברת', instructions: 'לשמור', active: true }];
    await window.cv3WriteTrack.render(document.getElementById('root'));
  }, METRICS);
}

test('מעקב כתיבה: כל הלשוניות, שמירה בכל אחת, תצוגה למסך, הדפסה, צפייה בלבד ונייד', { skip, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true,
    args: ['--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname !== '127.0.0.1') return route.abort();
      if (u.pathname === '/t.html') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (!fs.existsSync(f)) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
      const type = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[path.extname(f)] || 'application/octet-stream';
      return route.fulfill({ contentType: type, body: fs.readFileSync(f) });
    });
    await page.goto('http://127.0.0.1/t.html');
    await boot(page);

    const mem = t => page.evaluate(t => JSON.parse(JSON.stringify(window.store._mem[t] || [])), t);
    const until = (t, n) => page.waitForFunction(([t, n]) => (window.store._mem[t] || []).length >= n, [t, n]);
    const tab = async k => { await page.click('.wt-tab[data-tab="' + k + '"]'); };
    // שום רכיב לא חורג מרוחב המסך (ב-RTL scrollWidth לא תופס גלישה שמאלה)
    const overflow = () => page.evaluate(() => [...document.querySelectorAll('#root *')].filter(e => {
      if (e.closest('.wt-tw,.wt-tabs')) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1);
    }).map(e => e.tagName + '.' + e.className).slice(0, 5));

    await page.selectOption('#wtClass', '1');
    await page.click('.wt-st[data-sid="1"]');

    // ── מיפוי: ערך, הערה, שמירה, ודיווח חדש באותו יום ──
    await page.click('.wt-o[data-mid="1"][data-k="bad"]');
    assert.strictEqual(await page.isVisible('.wt-noteline[data-nid="1"]'), false);
    await page.click('[data-nbtn="1"]');
    await page.fill('.wt-noteline[data-nid="1"]', 'הערה <b>לבדיקה</b>');
    await page.click('#wtSaveStay');
    await until('writing', 1);
    assert.strictEqual((await mem('writing'))[0].vals.notes['1'], 'הערה <b>לבדיקה</b>');
    assert.strictEqual(await page.inputValue('.wt-noteline[data-nid="1"]'), 'הערה <b>לבדיקה</b>');
    await page.click('#wtNew');
    assert.strictEqual(await page.inputValue('.wt-noteline[data-nid="1"]'), '');
    assert.match(await page.textContent('.wt-prevnote'), /לבדיקה/);
    await page.click('.wt-o[data-mid="1"][data-k="mid"]');
    await page.click('#wtSaveStay');
    await until('writing', 2);
    assert.match(await page.textContent('.wt-hist'), /הערה <b>לבדיקה<\/b>/);
    await page.waitForSelector('[data-stage="map"].done');

    // ── תוכנית אישית: הצעה מהמיפוי ושתי גרסאות ──
    await tab('plan');
    await page.click('[data-gsug="0"]');
    await page.fill('[data-p="ideas"]', 'תרגול קצר');
    await page.click('[data-psave]');
    await until('writing_plans', 1);
    await page.waitForSelector('[data-p="ideas"]');
    await page.click('[data-psave]');
    await until('writing_plans', 2);
    const plans = await mem('writing_plans');
    assert.strictEqual(plans[0].goals[0].id, plans[1].goals[0].id);
    await page.waitForSelector('[data-stage="plan"].done');

    // ── יומן: משימה פרטית מהמאגר, משימה רגילה, ודיווח ──
    await tab('tasks');
    await page.click('[data-lpick]');
    await page.click('[data-use="1"]');
    assert.strictEqual(await page.isChecked('[data-f="is_private"]'), true);
    await page.click('[data-tsave]');
    await until('writing_tasks', 1);
    await page.waitForSelector('[data-task="1"]');
    assert.match(await page.textContent('[data-task="1"]'), /לא להעתיק לכאן את מה שהתלמיד כתב/);
    await page.click('[data-lpick]');
    await page.click('[data-use="2"]');
    assert.strictEqual(await page.isChecked('[data-f="is_private"]'), false);
    await page.click('[data-tsave]');
    await until('writing_tasks', 2);
    await page.fill('[data-task="2"] [data-rnote]', 'יפה');
    await page.click('[data-task="2"] [data-st="done"]');
    await page.waitForFunction(() => window.store._mem.writing_tasks[1].status === 'done');
    assert.strictEqual((await mem('writing_tasks'))[1].report_note, 'יפה');
    assert.strictEqual((await mem('writing_tasks'))[0].is_private, true);
    await page.waitForSelector('[data-stage="act"].done');

    await page.click('#wtToday');
    await page.waitForSelector('#wtTodayBody [data-task="1"]');
    assert.strictEqual(await page.$('#wtTodayBody [data-task="2"]'), null);
    assert.strictEqual(await page.$('#wtTodayBody [data-tdel]'), null);
    await page.click('#wtTodayBody [data-go="1"]');

    // ── הכתבה: טקסט, סטופר, שמירה עם סריקה, ומחיקת קובץ כשהשמירה נכשלת ──
    // תוכן עם כל 256 ערכי הבייט, כדי לתפוס כל שינוי בדרך
    const bytes = head => Buffer.concat([Buffer.from(head), Buffer.from(Array.from({ length: 1024 }, (_, i) => i % 256))]);
    const PDF = bytes('%PDF-1.4'), PNG = bytes('PNG');
    // פתיחת הסריקה בחלון שבמערכת, והשוואת מה שמוצג ומה שיורד לקובץ שהועלה
    const viewScan = async (col, tag, expected, path) => {
      const before = await page.evaluate(() => window.__scanReads.length);
      await page.click('[data-dict="1"] [data-view="' + col + '"]');
      await page.waitForSelector('.modal-card ' + tag + '[src^="blob:"]');
      const got = await page.evaluate(async tag => {
        const src = document.querySelector('.modal-card ' + tag).getAttribute('src');
        const a = document.querySelector('.modal-card a[download]');
        return { src, href: a.getAttribute('href'), bytes: Array.from(new Uint8Array(await (await fetch(src)).arrayBuffer())), reads: window.__scanReads };
      }, tag);
      assert.strictEqual(got.href, got.src);
      assert.ok(Buffer.from(got.bytes).equals(expected), 'התוכן שנצפה שונה מהקובץ שהועלה: ' + col);
      assert.strictEqual(got.reads.length, before + 1);
      assert.strictEqual(got.reads[before].eq.path, path);
      await page.click('.modal-card [data-act="cancel"]');
      assert.ok((await page.evaluate(() => window.__revoked)).includes(got.src), 'כתובת הקובץ לא שוחררה');
    };
    await tab('dict');
    await page.fill('[data-x="title"]', 'טקסט בדיקה');
    await page.fill('[data-x="body"]', 'אחד שתים שלוש ארבע');
    await page.click('[data-xsave]');
    await until('writing_texts', 1);
    await page.waitForFunction(() => { const s = document.querySelector('[data-k="textId"]'); return s && s.value === '1'; });
    await page.click('[data-sw="start"]');
    await page.click('[data-sw="stop"]');
    await page.click('[data-sw="stop"]');
    await page.click('[data-sw="pause"]');
    await tab('plan');
    await tab('dict');
    await page.waitForFunction(() => /המדידה מושהית/.test(document.querySelector('[data-swbox]').textContent));
    await page.click('[data-sw="pause"]');
    await page.waitForTimeout(150);
    await page.click('[data-sw="end"]');
    await page.fill('[data-k="words"]', '3');
    await page.setInputFiles('[data-file="scan_path"]', { name: 'דף.pdf', mimeType: 'application/pdf', buffer: PDF });
    await page.click('[data-dsave]');
    await until('writing_dictations', 1);
    let d = (await mem('writing_dictations'))[0];
    assert.ok(d.duration_ms > d.excluded_ms && d.stops.length === 1 && d.text_words === 4);
    assert.match(d.scan_path, /^1\/inline-[A-Za-z0-9]+\.pdf$/);
    let scans = await mem('writing_scans');
    assert.strictEqual(scans.length, 1);
    assert.deepStrictEqual([scans[0].path, scans[0].student_id, scans[0].mime, scans[0].created_by], [d.scan_path, 1, 'application/pdf', 'u1']);
    assert.strictEqual(scans[0].data_b64, PDF.toString('base64'));
    await page.waitForSelector('[data-dict="1"]');
    assert.match(await page.textContent('[data-dict="1"]'), /אין מספיק נתונים להשוואה/);
    assert.deepStrictEqual(await page.evaluate(() => window.__scanReads), []);
    await viewScan('scan_path', 'iframe', PDF, d.scan_path);
    // SVG לא מתקבל בהעלאה
    await page.setInputFiles('[data-later="marked_scan_path"]', { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    await page.waitForFunction(() => /רק תמונה או PDF/.test(document.getElementById('toastHost').textContent));
    assert.strictEqual((await mem('writing_scans')).length, 1);
    // הדף אחרי סימון מצורף אחר כך, ונצפה כתמונה
    await page.setInputFiles('[data-later="marked_scan_path"]', { name: 'm.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('[data-dict="1"] [data-view="marked_scan_path"]');
    d = (await mem('writing_dictations'))[0];
    await viewScan('marked_scan_path', 'img', PNG, d.marked_scan_path);
    // רשומת SVG שהגיעה למסד בדרך אחרת לא מוצגת
    await page.evaluate(() => { window.store._mem.writing_scans[1].mime = 'image/svg+xml'; });
    await page.click('[data-dict="1"] [data-view="marked_scan_path"]');
    await page.waitForFunction(() => /אי אפשר להציג/.test(document.getElementById('toastHost').textContent));
    assert.strictEqual(await page.$('.modal-card'), null);
    await page.click('[data-print="text"]');
    await page.click('[data-print="blank"]');
    await page.evaluate(() => { window.__add = window.store.add; window.store.add = async (t, r) => t === 'writing_dictations' ? { ok: false, error: 'בדיקה' } : window.__add(t, r); });
    await page.check('[data-k="manual"]');
    await page.fill('[data-k="min"]', '1');
    await page.fill('[data-k="words"]', '4');
    await page.setInputFiles('[data-file="marked_scan_path"]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.click('[data-dsave]');
    await page.waitForFunction(() => /השמירה נכשלה/.test(document.getElementById('toastHost').textContent));
    await page.waitForFunction(() => window.store._mem.writing_scans.length === 2);
    assert.strictEqual((await mem('writing_dictations')).length, 1);
    await page.evaluate(() => { window.store.add = window.__add; });

    // ── מדד והערכה + דף מסכם ──
    await tab('eval');
    await page.waitForSelector('.modal-card:has-text("לא נשמרו")');   // קובץ שנבחר והשמירה שלו נכשלה
    await page.click('.modal-card [data-act="save"]');
    await page.waitForSelector('[data-metric="1"]');
    assert.strictEqual(await page.$$eval('.wp-svg', x => x.length), 1);
    assert.match(await page.textContent('[data-notebook]'), /בוצעו 1 מתוך 1/);
    await page.click('[data-summary]');
    const summary = await page.evaluate(() => window.__prints[window.__prints.length - 1]);
    assert.match(summary, /דפים ישרים/);
    assert.match(summary, /משימות פרטיות: 1/);
    assert.ok(!summary.includes('מכתב להורים') && !summary.includes('לכתוב בחופשיות'));

    // ── תחרויות וחידות + תצוגה על המסך ──
    await page.click('#wtContests');
    await page.fill('[data-cform] [data-f="title"]', 'חידת השבוע');
    await page.selectOption('[data-cform] [data-f="kind"]', 'חידה');
    await page.fill('[data-cform] [data-f="body"]', 'גוף החידה');
    await page.fill('[data-cform] [data-f="answer"]', 'תשובה-סודית');
    await page.click('[data-csave]');
    await until('writing_contests', 1);
    await page.click('[data-contest="1"] summary');
    await page.selectOption('[data-r="student_id"]', '1');
    await page.fill('[data-r="score"]', '10');
    await page.click('[data-esave]');
    await until('writing_contest_entries', 1);
    await page.waitForSelector('[data-entry="1"]');
    await page.click('[data-cshow]');
    assert.strictEqual(await page.evaluate(() => window.__fullscreen), 1);
    const screen = () => page.evaluate(() => document.getElementById('wtShow').innerHTML);
    let shown = await screen();
    assert.ok(shown.includes('גוף החידה') && !shown.includes('תשובה-סודית') && !shown.includes('תלמיד לדוגמה'));
    await page.click('[data-show-answer]');
    shown = await screen();
    assert.ok(shown.includes('תשובה-סודית') && !shown.includes('תלמיד לדוגמה'));
    await page.click('[data-show-close]');
    assert.strictEqual(await page.$('#wtShow'), null);

    // ── נייד ──
    await page.setViewportSize({ width: 375, height: 800 });
    assert.deepStrictEqual(await overflow(), [], 'גלישה: תחרויות');
    await page.click('#wtToForm');
    await page.click('.wt-st[data-sid="1"]');
    for (const k of ['map', 'plan', 'tasks', 'dict', 'eval']) {
      await tab(k);
      await page.waitForFunction(() => !/טוען…/.test((document.getElementById('wtTabBody') || {}).textContent || ''));
      assert.deepStrictEqual(await overflow(), [], 'גלישה בלשונית ' + k);
    }

    // ── צפייה בלבד: אין שום כפתור כתיבה ──
    await page.evaluate(() => { window.__readonly = true; return window.cv3WriteTrack.render(document.getElementById('root')); });
    await page.selectOption('#wtClass', '1');
    await page.click('.wt-st[data-sid="1"]');
    for (const k of ['map', 'plan', 'tasks', 'dict', 'eval']) {
      await tab(k);
      await page.waitForFunction(() => !/טוען…/.test((document.getElementById('wtTabBody') || {}).textContent || ''));
      const n = await page.$$eval('#wtSave,#wtSaveStay,#wtNew,#wtClear,[data-psave],[data-tsave],[data-st],[data-dsave],[data-sw],[data-xsave],[data-asave],[data-tdel],[data-ddel]', x => x.length);
      assert.strictEqual(n, 0, 'כפתורי כתיבה בצפייה בלבד: ' + k);
    }
    assert.deepStrictEqual(errors, []);
  } finally {
    await browser.close();
  }
});
