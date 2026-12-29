// בדיקות למעקב הכתיבה: הרצה עם node --test tests/writing-track.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const window = { UI: { fullName: s => s.name } };
  const ctx = { window, localStorage: { getItem: () => null, setItem: () => {} }, document: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'writing-track.js'), 'utf8'), ctx);
  return window.cv3WriteTrack;
}
const M = [
  { id: 1, name: 'א', options: [{ k: 'g', t: 'טוב', tone: 'good' }, { k: 'm', t: 'בינוני', tone: 'mid' }, { k: 'b', t: 'חלש', tone: 'bad' }] },
  { id: 2, name: 'ב', options: [{ k: 'g', t: 'טוב', tone: 'good' }, { k: 'b', t: 'חלש', tone: 'bad' }] },
  { id: 3, name: 'תיאורי', options: [{ k: 'x', t: 'איקס' }] },
];
const plain = v => JSON.parse(JSON.stringify(v));

test('ציון: ממוצע המדדים עם גוון בלבד', () => {
  const T = load();
  assert.strictEqual(T.scoreOf(M, { 1: 'm', 2: 'g', 3: 'x' }), 75);
  assert.strictEqual(T.scoreOf(M, { 3: 'x' }), null);
});

test('סידור לפי שיעורים ואז לפי שם', () => {
  const T = load();
  const classes = [{ id: 3, name: 'שיעור ב' }, { id: 2, name: 'שיעור א' }];
  const kids = [{ id: 10, class_id: 3, name: 'אבג' }, { id: 11, class_id: 2, name: 'תשר' }, { id: 12, class_id: 2, name: 'בגד' }, { id: 13, class_id: 99, name: 'אאא' }];
  assert.deepStrictEqual(plain(T.orderKids(classes, kids).map(k => k.id)), [12, 11, 10]);
});

test('מפת התקדמות: טווח תאריכים, שינוי בציון וימים מאז הבדיקה', () => {
  const T = load();
  const rows = [
    { id: 3, date: '2026-12-20', vals: { 1: 'g', 2: 'g', task: 'לתרגל שורה' } },
    { id: 2, date: '2026-12-10', vals: { 1: 'b', 2: 'b' } },
    { id: 1, date: '2026-11-01', vals: { 1: 'g' } },
  ];
  const p = T.progressOf(M, rows, '2026-12-01', '2026-12-31', '2026-12-27');
  assert.strictEqual(p.count, 2);
  assert.strictEqual(p.first, 0);
  assert.strictEqual(p.last, 100);
  assert.strictEqual(p.delta, 100);
  assert.strictEqual(p.days, 7);
  assert.strictEqual(p.task, 'לתרגל שורה');
  assert.strictEqual(T.progressOf(M, [], '', '', '2026-12-27').count, 0);
});

test('עריכת מדדים: מנהל, או מי שקיבל הרשאת writetrack_metrics', () => {
  const T = load();
  assert.strictEqual(T.canEditMetrics({ role: 'מנהל' }), true);
  assert.strictEqual(T.canEditMetrics({ role: 'מלמד', perms: ['writetrack', 'writetrack_metrics'] }), true);
  assert.strictEqual(T.canEditMetrics({ role: 'מלמד', perms: ['writetrack'] }), false);
  assert.strictEqual(T.canEditMetrics({ role: 'מלמד', perms: null }), false);
  assert.strictEqual(T.canEditMetrics(null), false);
});

test('כניסה ישירה לתצוגה הכללית: רק מי שקיבל writetrack_home', () => {
  const T = load();
  assert.strictEqual(T.startsGlobal({ role: 'מלמד', perms: ['writetrack', 'writetrack_home'] }), true);
  assert.strictEqual(T.startsGlobal({ role: 'מלמד', perms: ['writetrack'] }), false);
  assert.strictEqual(T.startsGlobal({ role: 'מנהל', perms: null }), false);
  assert.strictEqual(T.startsGlobal(null), false);
});

test('שני דיווחים באותו יום: ממוינים לפי תאריך ואז מזהה, והעדכון פונה לאחרון', () => {
  const T = load();
  const rows = [
    { id: 5, date: '2026-12-29', created_by: 'u1', vals: { 1: 'b' } },
    { id: 3, date: '2026-12-28', created_by: 'u1', vals: { 1: 'g' } },
    { id: 9, date: '2026-12-29', created_by: 'u1', vals: { 1: 'g' } },
  ].sort(T.byNewest);
  assert.deepStrictEqual(plain(rows.map(r => r.id)), [9, 5, 3]);
  assert.strictEqual(T.pickEditRow(rows, 'u1', '2026-12-29', false).id, 9);
  assert.strictEqual(T.pickEditRow(rows, 'u1', '2026-12-29', true), null);
  assert.strictEqual(T.pickEditRow(rows, 'u2', '2026-12-29', false), null);
  assert.strictEqual(T.trendOf(M[0], rows), 'up');
});

test('הערות למדד: נשמרות ב-vals.notes, ריקות מושמטות, הערות של מדד כבוי לא נמחקות', () => {
  const T = load();
  const v = T.buildVals(M, { 1: 'g' }, { 1: '  יפה ', 2: '   ', 3: 'בלי ערך' }, { 77: 'ישנה', 1: 'תוחלף' });
  assert.deepStrictEqual(plain(v), { 1: 'g', notes: { 1: 'יפה', 3: 'בלי ערך', 77: 'ישנה' } });
  assert.deepStrictEqual(plain(T.buildVals(M, { 1: 'g' }, {}, {})), { 1: 'g' });
  assert.strictEqual(T.scoreOf(M, v), 100);
});

test('הערה קודמת מוצגת כהקשר ולא מהדיווח שמעדכנים', () => {
  const T = load();
  const cur = { id: 2, date: '2026-12-29', vals: { notes: { 1: 'חדשה' } } };
  const rows = [cur, { id: 1, date: '2026-12-01', vals: { notes: { 1: 'ישנה' } } }];
  assert.deepStrictEqual(plain(T.prevNote(rows, 1, cur)), { text: 'ישנה', date: '2026-12-01' });
  assert.strictEqual(T.prevNote(rows, 2, null), null);
});

function loadCore() {
  const window = { UI: { fullName: s => s.name } };
  const ctx = { window, localStorage: { getItem: () => null, setItem: () => {} }, document: {} };
  vm.createContext(ctx);
  ['writing-track.js', 'writing-core.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx));
  return window.cv3WriteCore;
}

test('תוכנית אישית: הצעת מטרות מהדיווח האחרון בלבד, בלי כפילות, bad קודם', () => {
  const C = loadCore();
  const rows = [{ id: 2, date: '2026-12-29', vals: { 1: 'm', 2: 'b', 3: 'x' } }, { id: 1, date: '2026-12-01', vals: { 1: 'b' } }];
  assert.deepStrictEqual(plain(C.suggestGoals(M, rows, []).map(s => [s.metric_id, s.priority])), [[2, 1], [1, 2]]);
  assert.deepStrictEqual(plain(C.suggestGoals(M, rows, [{ metric_id: 2 }]).map(s => s.metric_id)), [1]);
  assert.deepStrictEqual(plain(C.suggestGoals(M, [], [])), []);
});

test('תוכנית אישית: מזהה מטרה נשמר, מטרות ריקות מושמטות, הגרסה האחרונה היא הנוכחית', () => {
  const C = loadCore();
  const g = C.cleanGoals([{ id: 'g1', text: ' א ', priority: '9', metric_id: '2', status: 'x' }, { id: 'g2', text: '  ' }]);
  assert.deepStrictEqual(plain(g), [{ id: 'g1', text: 'א', priority: 2, metric_id: 2, status: 'open' }]);
  assert.strictEqual(C.latestPlan([{ id: 1, created_at: '2026-12-01' }, { id: 2, created_at: '2026-12-20' }]).id, 2);
  assert.strictEqual(C.latestPlan([{ id: 7 }, { id: 8 }]).id, 8);
  assert.strictEqual(C.latestPlan([]), null);
});

test('פתוח היום: רק פתוחות שמועדן הגיע, כולל באיחור, בלי מחוקות, ממוין', () => {
  const C = loadCore();
  const list = C.openToday([
    { id: 1, status: 'open', due_date: '2026-12-29', due_time: null },
    { id: 2, status: 'open', due_date: '2026-12-29', due_time: '08:00' },
    { id: 3, status: 'open', due_date: '2026-12-20' },
    { id: 4, status: 'done', due_date: '2026-12-20' },
    { id: 5, status: 'open', due_date: '2026-12-30' },
    { id: 6, status: 'open', due_date: '2026-12-29', deleted_at: '2026-12-29T10:00:00Z' },
  ], '2026-12-29');
  assert.deepStrictEqual(plain(list.map(t => [t.id, t.late])), [[3, true], [2, false], [1, false]]);
  assert.deepStrictEqual(plain(C.taskCounts([{ status: 'done' }, { status: 'open' }, { status: 'done', deleted_at: 'x' }])), { open: 1, done: 1, partial: 0, not_done: 0 });
  assert.strictEqual(C.canManage({ created_by: 'u1' }, { id: 'u2', role: 'מלמד' }), false);
  assert.strictEqual(C.canManage({ created_by: 'u1' }, { id: 'u1', role: 'מלמד' }), true);
  assert.strictEqual(C.canManage({ created_by: 'u1' }, { id: 'u2', role: 'מנהל' }), true);
});

test('סטופר: עצירת תלמיד נספרת, השהיה לא נספרת, מבוסס חותמות זמן ושורד שמירה כ-JSON', () => {
  const C = loadCore();
  let s = C.swStart(1000);
  s = C.swAct(s, 'stop', 11000);
  s = C.swAct(s, 'stop', 16000);
  s = C.swAct(s, 'pause', 21000);
  s = JSON.parse(JSON.stringify(s));
  assert.strictEqual(C.swAct(s, 'stop', 25000).stopAt, null);
  assert.strictEqual(C.swRead(s, 51000).excluded_ms, 30000);
  s = C.swAct(s, 'pause', 51000);
  s = C.swAct(s, 'stop', 56000);
  s = C.swAct(s, 'end', 61000);
  const r = C.swRead(s, 999999);
  assert.deepStrictEqual(plain([r.duration_ms, r.excluded_ms, r.net_ms]), [60000, 30000, 30000]);
  assert.deepStrictEqual(plain(r.stops), [{ at_ms: 10000, len_ms: 5000 }, { at_ms: 25000, len_ms: 5000 }]);
  let p = C.swAct(C.swAct(C.swStart(0), 'stop', 1000), 'pause', 3000);
  assert.deepStrictEqual(plain(p.stops), [{ at_ms: 1000, len_ms: 2000 }]);
});

test('מהירות ואחוז: בלי חלוקה באפס', () => {
  const C = loadCore();
  assert.strictEqual(C.wpm(30, 90000, 30000), 30);
  assert.strictEqual(C.wpm(30, 30000, 30000), null);
  assert.strictEqual(C.wpm('', 60000, 0), null);
  assert.strictEqual(C.wpm(0, 60000, 0), 0);
  assert.strictEqual(C.pctOf(25, 50), 50);
  assert.strictEqual(C.pctOf(25, 0), null);
  assert.strictEqual(C.wordCount('שלום  וברכה,\nלכולם - כן.'), 4);
});

test('חציון והשוואה לשיעור: הבדיקה האחרונה של כל תלמיד אחר, ובפחות מ-3 אין השוואה', () => {
  const C = loadCore();
  assert.strictEqual(C.median([5, 1, 9]), 5);
  assert.strictEqual(C.median([4, 2]), 3);
  assert.strictEqual(C.median([]), null);
  const d = (id, student_id, words, extra) => Object.assign({ id, student_id, text_id: 1, kind: 'הכתבה', date: '2026-12-0' + id, duration_ms: 60000, excluded_ms: 0, words_written: words, text_words: 100 }, extra);
  const cur = d(9, 1, 50);
  const all = [cur, d(1, 2, 90), d(2, 2, 10), d(3, 3, 20), d(4, 4, 30, { text_id: 2 }), d(5, 5, 30, { kind: 'העתקה' }), d(6, 6, 70, { deleted_at: 'x' }), d(7, 7, 80)];
  let c = C.compareClass(all, cur, [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(plain([c.n, c.ok, c.wpm]), [2, false, null]);
  c = C.compareClass(all, cur, [1, 2, 3, 7]);
  assert.deepStrictEqual(plain([c.n, c.ok, c.wpm, c.pct]), [3, true, 20, 20]);
  assert.deepStrictEqual(plain(C.previousOwn([cur, d(8, 1, 40), d(3, 1, 30, { kind: 'העתקה' })], cur).map(x => x.id)), [8]);
});

test('מדד והערכה: ראשון מול אחרון כולל מדדים חדשים, וסדרת מהירות לפי זמן', () => {
  const C = loadCore();
  const ms = M.concat([{ id: 40, name: 'קשקושים ושרבוטים', options: M[0].options }]);
  const rows = [{ id: 2, date: '2026-12-29', vals: { 1: 'g', 40: 'g' } }, { id: 1, date: '2026-12-01', vals: { 1: 'b', 40: 'b', 2: 'g' } }];
  assert.deepStrictEqual(plain(C.firstLast(ms, rows).map(i => [i.id, i.first.tone, i.last.tone, i.trend])), [[1, 'bad', 'good', 'up'], [2, 'good', 'good', null], [40, 'bad', 'good', 'up']]);
  const d = (id, date, words, extra) => Object.assign({ id, date, kind: 'הכתבה', duration_ms: 60000, excluded_ms: 0, words_written: words }, extra);
  const s = C.speedSeries([d(2, '2026-12-20', 30), d(1, '2026-12-01', 20), d(3, '2026-12-21', 99, { deleted_at: 'x' }), d(4, '2026-12-22', 5, { duration_ms: 0 })]);
  assert.deepStrictEqual(plain(s), [{ kind: 'הכתבה', points: [{ date: '2026-12-01', wpm: 20 }, { date: '2026-12-20', wpm: 30 }] }]);
});

test('שלבים: מחושבים ממיפוי, תוכנית, ביצוע משימה ומיפוי חוזר', () => {
  const C = loadCore();
  assert.deepStrictEqual(plain(C.stages({ rows: [], plans: [], tasks: [] })), { map: false, plan: false, act: false, eval: false });
  const plans = [{ id: 1, created_at: '2026-12-10T08:00:00Z', goals: [{ id: 'g', status: 'open' }] }];
  const rows = [{ id: 1, date: '2026-12-01', vals: { 1: 'b' } }];
  assert.deepStrictEqual(plain(C.stages({ rows, plans, tasks: [{ status: 'open' }] })), { map: true, plan: true, act: false, eval: false });
  assert.deepStrictEqual(plain(C.stages({ rows: [{ id: 2, date: '2026-12-20', vals: { 1: 'g' } }].concat(rows), plans, tasks: [{ status: 'done' }] })), { map: true, plan: true, act: true, eval: true });
});

test('דף מסכם: משימות פרטיות לא מפורטות, וספירתן רק למי שרשאי', () => {
  const C = loadCore();
  const tasks = [{ id: 1, status: 'done', title: 'גלוי', created_by: 'u1' }, { id: 2, status: 'open', title: 'סודי', is_private: true, created_by: 'u1' }];
  const own = C.printableTasks(tasks, { id: 'u1' });
  assert.deepStrictEqual(plain([own.list.map(t => t.title), own.privateCount, own.counts.open]), [['גלוי'], 1, 0]);
  assert.strictEqual(C.printableTasks(tasks, { id: 'u2', role: 'מלמד' }).privateCount, 0);
});

test('תצוגה על המסך: בלי התשובה ובלי שמות, והתשובה רק אחרי בחירה נפרדת', () => {
  const C = loadCore();
  const c = { kind: 'חידה', title: 'חידה <1>', body: 'מה הדבר?', answer: 'תשובה-סודית', student: 'תלמיד לדוגמה', entries: ['תלמיד לדוגמה'] };
  const hidden = C.showHtml(c, false);
  assert.ok(hidden.includes('מה הדבר?') && hidden.includes('חידה &lt;1&gt;') && hidden.includes('data-show-answer'));
  assert.ok(!hidden.includes('תשובה-סודית') && !hidden.includes('תלמיד לדוגמה'));
  assert.ok(C.showHtml(c, true).includes('תשובה-סודית'));
  assert.ok(!C.showHtml(c, true).includes('תלמיד לדוגמה'));
});

test('מאגר: כתיבה טיפולית פרטית כברירת מחדל, וספירת משימות סדר המחברת', () => {
  const C = loadCore();
  const acts = [{ id: 1, title: 'מכתב', category: 'כתיבה טיפולית', instructions: 'א' }, { id: 2, title: 'דפים', category: 'סדר המחברת' }, { id: 3, title: 'כבוי', category: 'סדר המחברת', active: false }];
  assert.deepStrictEqual(plain(C.fromActivity(acts[0])), { title: 'מכתב', content: 'א', activity_id: 1, is_private: true });
  assert.strictEqual(C.fromActivity(acts[1]).is_private, false);
  assert.deepStrictEqual(plain(C.byCategory(acts).map(g => [g.category, g.list.map(a => a.id)])), [['כתיבה טיפולית', [1]], ['סדר המחברת', [2]]]);
  assert.deepStrictEqual(plain(C.notebookCounts([{ activity_id: 2, status: 'done' }, { activity_id: 3, status: 'open' }, { activity_id: 1, status: 'done' }], acts)), { total: 2, done: 1 });
});
