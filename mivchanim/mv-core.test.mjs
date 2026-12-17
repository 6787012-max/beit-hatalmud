// בדיקות ל-mv-core.js. להרצה: node mivchanim/mv-core.test.mjs
// נתוני דמה בלבד (ללא שמות תלמידים אמיתיים).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MV = require('./mv-core.js');

const Q = MV.normalizeQuestions([
  { n: 1, text: 'מהו עיקרון א?', answer: 'תשובה א', principle: 'עיקרון א', max: 4 },
  { n: 2, text: 'מהו עיקרון ב?', answer: 'תשובה ב', principle: 'עיקרון ב', max: 6 },
  { n: 3, text: 'מהו עיקרון ג?', answer: 'תשובה ג', principle: 'עיקרון ג', max: 2 },
]);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

test('parseJsonLoose מחלץ JSON מתוך גדר markdown ומלל', () => {
  const o = MV.parseJsonLoose('הנה התשובה:\n```json\n{"a":1,"b":[2]}\n```\nתודה');
  assert.deepEqual(o, { a: 1, b: [2] });
});

test('parseJsonLoose: JSON ואחריו מלל עם סוגריים', () => {
  const o = MV.parseJsonLoose('{"a":1}\nהערה: {לא JSON} תודה');
  assert.deepEqual(o, { a: 1 });
});

test('parseJsonLoose: שני אובייקטים ברצף, לוקח את הראשון', () => {
  assert.deepEqual(MV.parseJsonLoose('{"a":1}{"b":2}'), { a: 1 });
  assert.deepEqual(MV.parseJsonLoose('{"a":1}\n{"b":2}'), { a: 1 });
});

test('parseJsonLoose: עם validate לוקח את הראשון שעובר אימות', () => {
  const v = (o) => { if (!o.questions) throw new Error('no'); return o; };
  assert.deepEqual(MV.parseJsonLoose('{"x":1}\n{"questions":[1]}', v), { questions: [1] });
  assert.throws(() => MV.parseJsonLoose('{"x":1}', v));
});

test('parseJsonLoose: גדרות ```json', () => {
  assert.deepEqual(MV.parseJsonLoose('```json\n{"a":"b"}\n```'), { a: 'b' });
});

test('parseJsonLoose: מחרוזת עם } ו-escape בתוכה', () => {
  const o = MV.parseJsonLoose('{"t":"שלום } ו-{ \\"ציטוט\\" \\\\","n":2} אחרי');
  assert.equal(o.n, 2);
  assert.equal(o.t, 'שלום } ו-{ "ציטוט" \\');
});

test('parseJsonLoose: כמה parts מחוברים בשורה חדשה', () => {
  const parts = [{ text: '{"a":1}' }, { text: '{"b":2}' }];
  const text = parts.map((p) => p.text).join('\n');
  assert.deepEqual(MV.parseJsonLoose(text), { a: 1 });
});

test('parseJsonLoose: אובייקט שבור ואחריו תקין', () => {
  assert.deepEqual(MV.parseJsonLoose('{"a":}\n{"b":2}'), { b: 2 });
});

test('parseJsonLoose זורק שגיאה בלי JSON', () => {
  assert.throws(() => MV.parseJsonLoose('אין פה כלום'));
});

test('clampScore מגביל לטווח ומעגל לחצי נקודה', () => {
  assert.equal(MV.clampScore(9, 4), 4);
  assert.equal(MV.clampScore(-3, 4), 0);
  assert.equal(MV.clampScore(2.7, 4), 2.5);
  assert.equal(MV.clampScore('3', 4), 3);
  assert.equal(MV.clampScore('abc', 4), null);
});

test('validateRead ממלא שאלה חסרה ב-confidence 0', () => {
  const r = MV.validateRead({ student_name: 'תלמיד דמה', answers: [{ q: 1, text: 'שלום', confidence: 0.95, unclear: [] }] }, Q);
  assert.equal(r.student_name, 'תלמיד דמה');
  assert.equal(r.answers.length, 3);
  assert.equal(r.answers[0].text, 'שלום');
  assert.equal(r.answers[1].text, '');
  assert.equal(r.answers[1].confidence, 0);
});

test('validateRead מחזיר שגיאה כשאין מערך answers', () => {
  assert.throws(() => MV.validateRead({ student_name: 'x' }, Q));
});

test('validateGrade מגביל ציון, מזהה verdict לא חוקי כ"לבדיקה"', () => {
  const g = MV.validateGrade({
    grades: [
      { q: 1, verdict: 'correct', score: 10, reason: 'ok' },
      { q: 2, verdict: 'partial', score: 3, reason: 'חלקי', missing: 'חסר' },
      { q: 3, verdict: 'שגוי-מאוד', score: 1, reason: 'x' },
    ],
  }, Q);
  assert.equal(g[0].score, 4);
  assert.equal(g[0].verdict, 'correct');
  assert.equal(g[0].check, false);
  assert.equal(g[1].score, 3);
  assert.equal(g[1].missing, 'חסר');
  assert.equal(g[2].verdict, 'check');
  assert.equal(g[2].check, true);
});

test('validateGrade ממלא שאלה שחסרה כ"לבדיקת הרב" וציון null', () => {
  const g = MV.validateGrade({ grades: [{ q: 1, verdict: 'wrong', score: 0 }] }, Q);
  assert.equal(g.length, 3);
  assert.equal(g[1].verdict, 'check');
  assert.equal(g[1].score, null);
});

test('finalScore: ציון הרב גובר על ציון המודל', () => {
  assert.equal(MV.finalScore({ score: 2, teacher_score: 4 }), 4);
  assert.equal(MV.finalScore({ score: 2, teacher_score: null }), 2);
  assert.equal(MV.finalScore({ score: null, teacher_score: null }), null);
  assert.equal(MV.finalScore(null), null);
});

test('submissionTotal סוכם ומסמן לא שלם כשחסר ציון', () => {
  const s = { grades: [{ q: 1, score: 4 }, { q: 2, score: 3, teacher_score: 5 }, { q: 3, score: null }] };
  const t = MV.submissionTotal(s, Q);
  assert.equal(t.got, 9);
  assert.equal(t.max, 12);
  assert.equal(t.complete, false);
});

test('summarize מחשב ממוצע לשאלה על ציונים קיימים בלבד', () => {
  const subs = [
    { id: 'a', student_name: 'דמה א', status: 'approved', grades: [{ q: 1, score: 4 }, { q: 2, score: 6 }, { q: 3, score: 2 }] },
    { id: 'b', student_name: 'דמה ב', status: 'auto', grades: [{ q: 1, score: 2 }, { q: 2, score: null, teacher_score: 2 }, { q: 3, score: null }] },
  ];
  const s = MV.summarize(subs, Q);
  assert.equal(s.perQ[0].avg, 3);
  assert.equal(s.perQ[1].avg, 4);
  assert.equal(s.perQ[1].count, 2);
  assert.equal(s.perQ[2].count, 1);
  assert.equal(s.rows[1].total.complete, false);
});

test('csvCell מוסיף מרכאות ומנטרל הזרקת נוסחאות', () => {
  assert.equal(MV.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(MV.csvCell('a,b'), '"a,b"');
  assert.equal(MV.csvCell('He said "x"'), '"He said ""x"""');
  assert.equal(MV.csvCell(null), '');
});

test('toCsv מתחיל ב-BOM ומשתמש ב-CRLF', () => {
  const out = MV.toCsv(['שם', 'ציון'], [['דמה', 5]]);
  assert.equal(out.charCodeAt(0), 0xfeff);
  assert.equal(out, '﻿שם,ציון\r\nדמה,5\r\n');
});

test('splitPages מחלק עמודים לתלמידים', () => {
  assert.deepEqual(MV.splitPages(7, 3), [[1, 2, 3], [4, 5, 6], [7]]);
  assert.deepEqual(MV.splitPages(2, 1), [[1], [2]]);
  assert.deepEqual(MV.splitPages(0, 3), []);
});

test('buildGradePrompt כולל תשובת הרב והעיקרון וטקסט התלמיד', () => {
  const p = MV.buildGradePrompt(Q, [{ q: 1, text: 'טקסט דמה', confidence: 0.9 }]);
  assert.ok(p.includes('תשובת הרב: תשובה א'));
  assert.ok(p.includes('העיקרון שחייב להופיע: עיקרון א'));
  assert.ok(p.includes('מה התלמיד כתב: טקסט דמה'));
  assert.ok(p.includes('(לא נכתבה תשובה)'));
});

test('buildReadPrompt לא מכיל תשובות הרב (הקריאה לא רואה את התשובה הנכונה)', () => {
  const p = MV.buildReadPrompt(Q);
  assert.ok(!p.includes('תשובה א'));
  assert.ok(p.includes('שאלה 2: מהו עיקרון ב?'));
});

test('ניסיון חוזר: המתנה מדורגת 2, 5, 10 שניות', () => {
  assert.deepEqual(MV.RETRY_DELAYS_MS, [2000, 5000, 10000]);
});

test('ניסיון חוזר רק על 429/500/502/503', () => {
  [429, 500, 502, 503].forEach((s) => assert.equal(MV.isRetryableStatus(s), true));
  [400, 401, 403, 404].forEach((s) => assert.equal(MV.isRetryableStatus(s), false));
});

test('מכסה יומית מזוהה לפי הודעת הפרוקסי ולא כעומס', () => {
  assert.equal(MV.isQuotaMessage('מכסת ה-AI היומית (200) נוצלה'), true);
  assert.equal(MV.isQuotaMessage('The model is overloaded'), false);
});

test('כל הגשה דורשת שתי קריאות ל-AI', () => {
  assert.equal(MV.CALLS_PER_SUBMISSION, 2);
  assert.equal(MV.DAILY_CAP_ALL_SITE, 200);
});

test('אימות סלחני: מערך עליון כ-grades', () => {
  const txt = '[{"q":1,"verdict":"correct","score":2},{"q":2,"verdict":"wrong","score":0}]';
  const g = MV.parseJsonLoose(txt, (o) => MV.validateGrade(o, Q));
  assert.equal(g[0].verdict, 'correct');
  assert.equal(g[1].verdict, 'wrong');
});

test('אימות סלחני: מערך עליון בתוך גדרות ומלל', () => {
  const txt = 'הנה התוצאה:\n```json\n[{"q":1,"verdict":"partial","score":1}]\n```';
  const g = MV.parseJsonLoose(txt, (o) => MV.validateGrade(o, Q));
  assert.equal(g[0].verdict, 'partial');
});

test('אימות סלחני: מפתחות חלופיים results/items/evaluations', () => {
  ['results', 'items', 'evaluations', 'scores'].forEach((k) => {
    const o = {}; o[k] = [{ q: 1, verdict: 'correct', score: 2 }];
    assert.equal(MV.validateGrade(o, Q)[0].verdict, 'correct');
  });
  ['results', 'items', 'responses'].forEach((k) => {
    const o = {}; o[k] = [{ q: 1, text: 'א', confidence: 0.8 }];
    assert.equal(MV.validateRead(o, Q).answers[0].text, 'א');
  });
});

test('אימות סלחני: מערך answers עליון, עטיפה ב-data, ומפתח n במקום q', () => {
  assert.equal(MV.validateRead([{ q: 1, text: 'ב', confidence: 1 }], Q).answers[0].text, 'ב');
  assert.equal(MV.validateGrade({ data: { grades: [{ q: 1, verdict: 'wrong', score: 0 }] } }, Q)[0].verdict, 'wrong');
  assert.equal(MV.validateGrade({ rows: [{ n: 1, verdict: 'wrong', score: 0 }] }, Q)[0].verdict, 'wrong');
});

test('אימות סלחני: עדיין נכשל על תשובה בלי שום מערך פריטים', () => {
  assert.throws(() => MV.validateGrade({ foo: 'bar' }, Q), /grades/);
  assert.throws(() => MV.parseJsonLoose('{"x":1}', (o) => MV.validateRead(o, Q)), /answers/);
});

test('מודלי גיבוי: רשימה, ותמיכה בחשיבה רק מ-2.5', () => {
  assert.deepEqual(MV.FALLBACK_MODELS, ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite']);
  assert.equal(MV.supportsThinking('gemini-2.5-flash'), true);
  assert.equal(MV.supportsThinking('gemini-2.5-flash-lite'), true);
  assert.equal(MV.supportsThinking('gemini-3.1-flash-lite'), true);
  assert.equal(MV.supportsThinking('gemini-2.0-flash'), false);
});

console.log('הכול עבר: ' + passed + ' בדיקות');
