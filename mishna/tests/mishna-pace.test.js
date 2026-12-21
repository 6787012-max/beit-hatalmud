// בדיקת חישוב המהירות (mishna-pace.js): רצה ב-node בלי דפדפן.
//   node mishna/tests/mishna-pace.test.js
'use strict';
const assert = require('assert');
const P = require('../mishna-pace.js');

let n = 0;
function ok(name, fn) { fn(); n++; console.log('ok -', name); }

const BODY = 'ערבי פסחים סמוך למנחה לא יאכל אדם עד שתחשך. ואפילו עני שבישראל לא יאכל עד שיסב. ולא יפחתו לו מארבעה כוסות של יין, ואפילו מן התמחוי.';
const WORDS = BODY.replace(/[.,]/g, '').split(' ');

// קריאה בקצב קבוע: כל מילה 0.4 שנ׳, רווח gap[i] לפני המילה i (ברירת מחדל 0.1)
function mk(gaps) {
  let t = 0.5;
  return WORDS.map((w, i) => {
    t += (gaps && gaps[i] != null ? gaps[i] : 0.1);
    const o = { w, start: +t.toFixed(2), end: +(t + 0.4).toFixed(2), conf: 0.9 };
    t += 0.4;
    return o;
  });
}

ok('בלי מילים: empty', () => {
  assert.strictEqual(P.analyzePace([], BODY).empty, true);
  assert.strictEqual(P.analyzePace([{ w: 'א', start: 0, end: 1 }], BODY).empty, true);
});

ok('קריאה רציפה: בלי עצירות, זמן כולל ומילים בדקה', () => {
  const r = P.analyzePace(mk(), BODY, { targetWpm: 100 });
  assert.strictEqual(r.empty, false);
  assert.strictEqual(r.shownCount, 0);
  assert.strictEqual(r.longCount, 0);
  assert.strictEqual(r.wordCount, WORDS.length);
  // כל מילה 0.4 + 0.1 רווח, מהמילה הראשונה ועד סוף האחרונה: 0.5 לכל מילה פחות 0.1
  const want = WORDS.length * 0.5 - 0.1;
  assert.ok(Math.abs(r.totalSec - want) < 0.15, r.totalSec + ' ' + want);
  assert.ok(Math.abs(r.wpm - WORDS.length / (want / 60)) < 2, String(r.wpm));
  assert.strictEqual(r.wpm, r.wpmNet);
});

ok('עצירה רגילה עד שנייה לא מוצגת', () => {
  const g = []; g[5] = 1.0; g[9] = 0.95;
  const r = P.analyzePace(mk(g), BODY);
  assert.strictEqual(r.shownCount, 0);
});

ok('עצירה באמצע משפט: מוצגת מעל שנייה, ארוכה מעל שתיים. המקום לפי נוסח', () => {
  const g = []; g[3] = 1.4;   // לפני "למנחה"... המילה שלפניה: "סמוך" (אינדקס 2)
  g[7] = 2.4;                 // לפני "עד"? אינדקס 7 = "עד"... המילה שלפניה "אדם" (6)
  const r = P.analyzePace(mk(g), BODY);
  assert.strictEqual(r.shownCount, 2);
  assert.strictEqual(r.pauses[0].long, false);
  assert.strictEqual(r.pauses[0].afterWord, WORDS[2]);
  assert.strictEqual(r.pauses[0].kind, 'mid');
  assert.strictEqual(r.pauses[1].long, true);
  assert.strictEqual(r.pauses[1].afterWord, WORDS[6]);
  assert.strictEqual(r.longCount, 1);
});

ok('סוף משפט: נשימה לא נענשת (2.0 לא מוצגת, 3.0 מוצגת אבל לא ארוכה, 4.5 ארוכה)', () => {
  // "שתחשך." הוא אינדקס 8; העצירה לפני המילה 9
  [[2.0, false, false], [3.0, true, false], [4.5, true, true]].forEach(([gap, shown, long]) => {
    const g = []; g[9] = gap;
    const r = P.analyzePace(mk(g), BODY);
    assert.strictEqual(r.shownCount, shown ? 1 : 0, 'gap ' + gap);
    if (shown) {
      assert.strictEqual(r.pauses[0].kind, 'sentence');
      assert.strictEqual(r.pauses[0].long, long);
      assert.strictEqual(r.pauses[0].afterWord, 'שתחשך');
    }
  });
});

ok('אחרי פסיק: סף ביניים (1.4 לא מוצגת, 2.0 מוצגת, 3.5 ארוכה)', () => {
  // "יין," הוא אינדקס 22; העצירה לפני "ואפילו" (23)
  [[1.4, 0, false], [2.0, 1, false], [3.5, 1, true]].forEach(([gap, cnt, long]) => {
    const g = []; g[23] = gap;
    const r = P.analyzePace(mk(g), BODY);
    assert.strictEqual(r.shownCount, cnt, 'gap ' + gap);
    if (cnt) { assert.strictEqual(r.pauses[0].kind, 'clause'); assert.strictEqual(r.pauses[0].long, long); }
  });
});

ok('מהירות נטו לא כוללת עצירות מוצגות, וברוטו כן', () => {
  const g = []; g[5] = 5;
  const r = P.analyzePace(mk(g), BODY);
  assert.ok(r.wpmNet > r.wpm, r.wpmNet + ' ' + r.wpm);
  assert.ok(Math.abs(r.pauseSec - 5) < 0.2);
});

ok('סטטוס מול יעד: איטי, מתאים, מהיר', () => {
  const r = P.analyzePace(mk(), BODY, { targetWpm: 200 });
  assert.strictEqual(r.status, 'slow');
  const r2 = P.analyzePace(mk(), BODY, { targetWpm: 30 });
  assert.strictEqual(r2.status, 'fast');
  const r3 = P.analyzePace(mk(), BODY, { targetWpm: r.wpmNet });
  assert.strictEqual(r3.status, 'ok');
});

ok('מילה לא בנוסח לא מזיזה את מקום העצירה: נשארת אחרי המילה האחרונה שתאמה', () => {
  const w = mk(); w.splice(4, 0, { w: 'בלבלתי', start: w[3].end + 0.05, end: w[3].end + 0.3, conf: 0.5 });
  // עצירה של 3 שניות אחרי המילה הלא-מוכרת
  for (let i = 5; i < w.length; i++) { w[i].start += 3; w[i].end += 3; }
  const r = P.analyzePace(w, BODY);
  assert.strictEqual(r.shownCount, 1);
  assert.strictEqual(r.pauses[0].afterWord, WORDS[3]);
});

ok('פורמט שמור [w,start,end,conf] ופורמט אובייקט נותנים אותו דבר', () => {
  const o = mk([0, 0, 0, 2.5]);
  const c = o.map(x => [x.w, x.start, x.end, x.conf]);
  assert.deepStrictEqual(P.analyzePace(c, BODY), P.analyzePace(o, BODY));
});

ok('מילים עם זמנים לא תקינים או ריקות מדולגות', () => {
  const o = mk();
  o.push({ w: '', start: 99, end: 100 }, { w: 'x', start: NaN, end: 1 }, null);
  assert.strictEqual(P.analyzePace(o, BODY).wordCount, WORDS.length);
});

ok('שורות לתלמיד: שתיים לכל היותר, מילה מהנוסח, בלי עצירה רגילה', () => {
  const g = []; g[5] = 1.3; g[12] = 2.7;
  const lines = P.studentLines(P.analyzePace(mk(g), BODY));
  assert.strictEqual(lines.length, 2);
  assert.ok(/מילים בדקה/.test(lines[0]) && /יעד 100/.test(lines[0]), lines[0]);
  assert.ok(/אחרי המילה "/.test(lines[1]) && /2\.7/.test(lines[1]) && !/1\.3/.test(lines[1]), lines[1]);
  const none = P.studentLines(P.analyzePace(mk(), BODY));
  assert.strictEqual(none[1], 'לא היו עצירות ארוכות.');
  assert.deepStrictEqual(P.studentLines({ empty: true }), []);
});

ok('בלי נוסח: עדיין מחשב, והמקום לפי שנייה', () => {
  const g = []; g[5] = 3;
  const r = P.analyzePace(mk(g), '');
  assert.strictEqual(r.shownCount, 1);
  assert.strictEqual(r.pauses[0].afterWord, null);
  assert.ok(/בערך בשנייה/.test(P.where(r.pauses[0])));
});

console.log('\n' + n + ' בדיקות עברו');
