// בדיקות יחידה: מילים מהמנוע (ביטחון "לא ברור"), הגייה (חיבור/פיצול), אישורי רב, ותזמון מילים.
// הרצה: node mishna/tests/mishna-asr-core.test.js
'use strict';
var assert = require('assert');
var path = require('path');
var MT = require(path.join(__dirname, '..', 'mishna-core.js'));
var PRON = require(path.join(__dirname, '..', 'mishna-pron.js'));

var passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}
// מילים כמו שהמנוע מחזיר: w, start, end, conf
function W(list) {
  var at = 0;
  return list.map(function (x) {
    var out = { w: x[0], start: at, end: at + 0.4, conf: x[1] == null ? 0.95 : x[1] };
    at += 0.5;
    return out;
  });
}
var ORIG = 'א ב ג ד ה ו ז ח';

t('מילים מהמנוע: הכול נכון ובביטחון גבוה, ציון מלא', function () {
  var words = W(['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח'].map(function (x) { return [x]; }));
  var r = MT.diffTexts(ORIG, '', { words: words });
  assert.strictEqual(r.stats.textScore, 100);
  assert.strictEqual(r.stats.unsureWords, 0);
});

t('מילה שגויה בביטחון נמוך: "לא ברור", לא נספרת כטעות ולא מורידה ציון', function () {
  var words = W([['א'], ['ב'], ['ג'], ['ד'], ['ה'], ['ו'], ['זז', 0.2], ['ח']]);
  var r = MT.diffTexts(ORIG, '', { words: words });
  assert.strictEqual(r.stats.wrongWords, 0);
  assert.strictEqual(r.stats.unsureWords, 1);
  assert.strictEqual(r.stats.textScore, 100);
  var u = r.display.filter(function (d) { return d.k === 'unsure'; });
  assert.strictEqual(u.length, 1);
  assert.strictEqual(u[0].text, 'ז');
});

t('אותה מילה שגויה בביטחון גבוה: טעות ודאית שמורידה ציון', function () {
  var words = W([['א'], ['ב'], ['ג'], ['ד'], ['ה'], ['ו'], ['זז', 0.95], ['ח']]);
  var r = MT.diffTexts(ORIG, '', { words: words });
  assert.strictEqual(r.stats.wrongWords, 1);
  assert.ok(r.stats.textScore < 100);
});

t('סף הביטחון ניתן להגדרה', function () {
  var words = W([['א'], ['ב'], ['ג'], ['ד'], ['ה'], ['ו'], ['זז', 0.7], ['ח']]);
  var lo = MT.diffTexts(ORIG, '', { words: words, confThreshold: 0.5 });
  var hi = MT.diffTexts(ORIG, '', { words: words, confThreshold: 0.9 });
  assert.strictEqual(lo.stats.wrongWords, 1);
  assert.strictEqual(hi.stats.unsureWords, 1);
});

t('טקסט תמלול (בלי מילים) עובד כמו קודם', function () {
  var r = MT.diffTexts(ORIG, 'א ב ג ד ה ו ז ח');
  assert.strictEqual(r.stats.textScore, 100);
});

t('הגייה: חיבור מילים ("קו שני" מול "קושני") נחשב נכון בלי לשנות את הציון', function () {
  var r = MT.diffTexts('קושני', 'קו שני');
  assert.strictEqual(r.stats.wrongWords, 0);
  assert.strictEqual(r.stats.missingWords, 0);
  assert.strictEqual(r.display.length, 1);
  assert.strictEqual(r.display[0].k, 'ok');
  assert.strictEqual(r.display[0].pron, true);
});

t('הגייה: פיצול מילה ("קושני" מול "קו שני") נחשב נכון', function () {
  var r = MT.diffTexts('קו שני', 'קושני');
  assert.strictEqual(r.stats.wrongWords, 0);
  assert.strictEqual(r.stats.missingWords, 0);
  assert.ok(r.display.every(function (d) { return d.k === 'ok'; }));
});

t('מילה שלא בנוסח לא מחוברת סתם למילה אחרת', function () {
  var m = PRON.mergeSplit(MT.tokens('בית ספר'), MT.tokens('בית ספרר'));
  assert.deepStrictEqual(m.map(function (x) { return x.n; }), ['בית', 'ספרר']);
});

t('pronEq: זהה נחשב שווה, מילים שונות לא (הטבלה ריקה כרגע)', function () {
  assert.strictEqual(PRON.pronEq('בית', 'בית').eq, true);
  assert.strictEqual(PRON.pronEq('בית', 'שלום').eq, false);
  assert.strictEqual(PRON.pronEq('', 'בית').eq, false);
});

t('applyOverrides: אישור רב מעלה את הציון, ולא מורידו', function () {
  var words = W([['א'], ['ב'], ['ג'], ['ד'], ['ה'], ['ו'], ['זז', 0.95], ['ח']]);
  var base = MT.diffTexts(ORIG, '', { words: words });
  var before = base.stats.textScore;
  var wrongIdx = base.display.filter(function (d) { return d.k === 'wrong'; })[0].i;
  var res = Object.assign({}, base, { analysis: null });
  res.overall = MT.scoreAttempt(before, null).overall;
  var fixed = MT.applyOverrides(res, { approved: [wrongIdx] });
  assert.strictEqual(fixed.stats.wrongWords, 0);
  assert.strictEqual(fixed.stats.textScore, 100);
  assert.ok(fixed.overall >= res.overall);
  assert.deepStrictEqual(fixed.approvals, [wrongIdx]);
  // בלי אישור: אותה תוצאה
  var same = MT.applyOverrides(res, {});
  assert.strictEqual(same.stats.textScore, before);
});

t('applyOverrides: מילה שנאמרה ולא זוהתה (חסרה) אפשר לאשר', function () {
  var base = MT.diffTexts('א ב ג', 'א ג');
  var miss = base.display.filter(function (d) { return d.k === 'miss'; })[0];
  var fixed = MT.applyOverrides(Object.assign({}, base, { analysis: null, overall: 0 }), { approved: [miss.i] });
  assert.strictEqual(fixed.stats.missingWords, 0);
  assert.strictEqual(fixed.stats.textScore, 100);
});

t('wordTiming: היסוס נמדד לפי הרווח בין מילים, וזמן דיבור קטן מהזמן הכולל', function () {
  var words = [
    { w: 'א', start: 0.0, end: 0.4, conf: 0.9 },
    { w: 'ב', start: 0.5, end: 0.9, conf: 0.9 },
    { w: 'ג', start: 2.4, end: 2.8, conf: 0.9 }   // רווח של 1.5 שניות לפני "ג"
  ];
  var tm = MT.wordTiming(words);
  assert.strictEqual(tm.hesitations.length, 1);
  assert.strictEqual(tm.hesitations[0].beforeWord, 2);
  assert.strictEqual(tm.hesitations[0].word, 'ג');
  assert.ok(tm.speakingSec < tm.totalSec);
  assert.ok(tm.wpmNet > 0);
});

t('wordTiming: פחות משתי מילים מחזיר ריק בלי לקרוס', function () {
  var tm = MT.wordTiming([{ w: 'א', start: 0, end: 0.4 }]);
  assert.strictEqual(tm.empty, true);
  assert.deepStrictEqual(tm.hesitations, []);
});

console.log(passed + ' בדיקות עברו');
