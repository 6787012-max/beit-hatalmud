// בדיקת כללי ההגייה (mishna-pron.js): רצה ב-node בלי דפדפן.
//   node mishna/tests/pron-rules.test.js
'use strict';
const assert = require('assert');
const P = require('../mishna-pron.js');

let n = 0;
function ok(name, fn) {
  fn();
  n++;
  console.log('ok -', name);
}

ok('ת רפה (בלי דגש) נאמרת כ-ס: שבת → שבס', () => {
  // ת בסוף "שַׁבָּת" בלי דגש = רפה
  const r = P.pronEq('שבת', 'שבס', 'שַׁבָּת');
  assert.strictEqual(r.eq, true);
  assert.ok(/ת רפה/.test(r.why), r.why);
});

ok('ת דגושה לא מתקבלת כ-ס: תורה ← סורה', () => {
  assert.strictEqual(P.pronEq('תורה', 'סורה', 'תּוֹרָה').eq, false);
});

ok('ב רפה נאמרת כ-ו: בית ← וית', () => {
  // ב בלי דגש ("בֵית")
  const r = P.pronEq('בית', 'וית', 'בֵית');
  assert.strictEqual(r.eq, true);
  assert.ok(/ב רפה/.test(r.why), r.why);
});

ok('ב דגושה לא מתקבלת כ-ו: בבא ← ובא (הדגש בבית הראשונה)', () => {
  assert.strictEqual(P.pronEq('בבא', 'ובא', 'בַּבָּא').eq, false);
});

ok('ים ↔ ין (לשון משנה): אומרים ← אומרין', () => {
  const r = P.pronEq('אומרים', 'אומרין', 'אוֹמְרִים');
  assert.strictEqual(r.eq, true);
  assert.ok(/ים\/ין/.test(r.why), r.why);
});

ok('היפוך משמעות לעולם לא נבלע', () => {
  assert.strictEqual(P.pronEq('חייב', 'פטור', 'חַיָּב').eq, false);
  assert.strictEqual(P.pronEq('טמא', 'טהור', 'טָמֵא').eq, false);
  assert.strictEqual(P.pronEq('אסור', 'מותר', 'אָסוּר').eq, false);
  assert.strictEqual(P.pronEq('אומר', 'אמר', 'אוֹמֵר').eq, false);
  assert.strictEqual(P.pronEq('נתן', 'נותן', 'נָתַן').eq, false);
});

ok('בלי נוסח מנוקד אין כללים (רק טבלה/זהה)', () => {
  assert.strictEqual(P.pronEq('שבת', 'שבס', undefined).eq, false);
  assert.strictEqual(P.pronEq('שבת', 'שבת', undefined).eq, true);
});

ok('ספירת אותיות לא תואמת: אין כללים', () => {
  assert.deepStrictEqual(P.ruleVariants('שבת', 'שב'), []);
});

ok('זהה', () => {
  assert.strictEqual(P.pronEq('כלל', 'כלל', 'כְּלָל').why, 'זהה');
});

console.log('pron-rules: all ' + n + ' passed');

ok('ים ↔ ין עם נוסח שכבר מנורמל ועם נוסח עם סופיות (נשבעין ← נשבעים)', () => {
  const a = P.pronEq('נשבעינ', 'נשבעימ', 'נִשְׁבָּעִין');
  assert.strictEqual(a.eq, true, a.why);
  const b = P.pronEq('נשבעין', 'נשבעים', 'נִשְׁבָּעִין');
  assert.strictEqual(b.eq, true, b.why);
});
