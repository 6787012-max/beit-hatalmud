// pron-rules2.test.js: בדיקות כללי ההגייה הישיבתית (סבב 4): מרחק פונטי משוקלל, הגנות, והחיבור ל-diffTexts. node בלבד.
//   node mishna/tests/pron-rules2.test.js
'use strict';
const assert = require('assert');
const P = require('../mishna-pron.js');
const M = require('../mishna-core.js');

let n = 0;
function ok(name, fn) { fn(); n++; console.log('ok -', name); }
const eq = (e, g, raw, ctx) => P.pronEq(e, g, raw, ctx || { expSet: {} });

ok('ת רפה כ-ס, ובתוך מילה ארוכה', () => {
  assert.strictEqual(eq('שבת', 'שבס', 'שַׁבָּת').eq, true);
  assert.strictEqual(eq('ברכת', 'ברכס', 'בִּרְכַּת').eq, true);
  assert.ok(/ת רפה/.test(eq('שבת', 'שבס', 'שַׁבָּת').why));
});
ok('ת רפה כ-ש/ז (תמלול) מתקבל עם סיבה בעברית; ת דגושה לא', () => {
  const r = eq('שבת', 'שבש', 'שַׁבָּת');
  assert.strictEqual(r.eq, true);
  assert.ok(/ש/.test(r.why));
  assert.strictEqual(eq('תורה', 'סורה', 'תּוֹרָה').eq, false);
});
ok('ב רפה כ-ו, ב דגושה לא', () => {
  assert.strictEqual(eq('בית', 'וית', 'בֵית').eq, true);
  assert.strictEqual(eq('בבא', 'ובא', 'בַּבָּא').eq, false);
});
ok('ח/כ, ק/כ, ט/ת: אותו צליל', () => {
  assert.strictEqual(eq('אכל', 'אחל', 'אָכַל').eq, true);          // כ רפה כ-ח
  assert.strictEqual(eq('כוס', 'קוס', 'כּוֹס').eq, true);           // כ דגושה כ-ק
  assert.strictEqual(eq('ומטבילין', 'ומתבילין', 'וּמַטְבִּילִין').eq, true);   // ט כ-ת
  assert.strictEqual(eq('חמת', 'כמס', 'חֵמָת').eq, true);          // ח/כ יחד עם ת רפה כ-ס: כמה כללים ודאיים בבת אחת
});
ok('ים/ין בסוף, גם יחד עם כלל אחר', () => {
  assert.strictEqual(eq('מקדימים', 'מקדימין', 'מַקְדִּימִים').eq, true);
  assert.strictEqual(eq('נשבעין', 'נשבעים', 'נִשְׁבָּעִין').eq, true);
  assert.strictEqual(eq('נתפקחים', 'נתפכחין', 'נִתְפַּקְּחִים').eq, true);
});
ok('ע/א/ה שקטות: אות אחת, לא אחרת', () => {
  assert.strictEqual(eq('שאבדו', 'שעבדו', 'שֶׁאָבְדוּ').eq, true);
  assert.strictEqual(eq('מצה', 'מצא', 'מַצָּה').eq, true);   // יקר (0.5) אבל לבד מותר
});
ok('כתיב מלא/חסר ותנועה שנכתבה כאות', () => {
  assert.strictEqual(eq('טמאה', 'טומאה', 'טֻמְאָה').eq, true);
  assert.strictEqual(eq('נגע', 'נוגה', 'נָגַע').eq, true);       // קמץ כ-o וע כ-ה
});
ok('הגנה: היפוך משמעות וזוגות אסורים לא מתקבלים', () => {
  assert.strictEqual(eq('הוא', 'היא', 'הוּא').eq, false);
  assert.strictEqual(eq('אסור', 'מותר', 'אָסוּר').eq, false);
  assert.strictEqual(eq('אמר', 'אומר', 'אָמַר').eq, false);
  assert.strictEqual(eq('אחד', 'אחת', 'אֶחָד').eq, false);
});
ok('הגנה: תוספת ה בסוף משנה דקדוק (אסור/אסורה), ומילה קצרה (2 אותיות) לא נשפטת בכללים', () => {
  assert.strictEqual(eq('אסור', 'אסורה', 'אָסוּר').eq, false);
  assert.strictEqual(eq('אב', 'או', 'אָב').eq, false);
});
ok('הגנה: מילה אמיתית אחרת מהלקסיקון לא מתקבלת כשההסבר אינו ודאי; כתיב מלא/חסר של אותה מילה כן', () => {
  assert.strictEqual(P.isLexWord('עלה'), true);
  assert.strictEqual(eq('עולה', 'עלה', 'עוֹלָה').eq, false);       // עולה ≠ עלה (חתימת תנועות שונה)
  assert.strictEqual(eq('טמאה', 'טומאה', 'טֻמְאָה').eq, true);     // אותה מילה, כתיב מלא
});
ok('הגנה: מילה אחרת שמופיעה בנוסח עצמו לא מתקבלת, אלא אם כלל ודאי מסביר את כל ההבדל (ctx.expSet)', () => {
  // א/ע הן הסבר של תמלול ולא הגייה ודאית: אם "שעבדו" מופיעה בנוסח במקום אחר, לא מקבלים אותה במקום "שאבדו"
  assert.strictEqual(eq('שאבדו', 'שעבדו', 'שֶׁאָבְדוּ', { expSet: { 'שאבדו': true, 'שעבדו': true } }).eq, false);
  assert.strictEqual(eq('שאבדו', 'שעבדו', 'שֶׁאָבְדוּ', { expSet: { 'שאבדו': true } }).eq, true);
  // ת רפה כ-ס הוא כלל ודאי: מתקבל גם אם המילה שנאמרה מופיעה בנוסח
  assert.strictEqual(eq('ברכת', 'ברכס', 'בִּרְכַּת', { expSet: { 'ברכת': true, 'ברכס': true } }).eq, true);
});
ok('גבולות: יותר מדי שינויים, או עלות גבוהה, נדחים', () => {
  assert.strictEqual(eq('שלשת', 'פלפס', 'שְׁלֹשֶׁת').eq, false);
  assert.strictEqual(eq('כתבתם', 'חסבסס', 'כְּתַבְתֶּם').eq, false);
});
ok('בלי נוסח מנוקד אין כללים; נוסח בלי ניקוד כלל גם לא', () => {
  assert.strictEqual(eq('שבת', 'שבס', undefined).eq, false);
  assert.strictEqual(eq('שבת', 'שבס', 'שבת').eq, false);
});
ok('diffTexts: מילה שהתקבלה בהגייה מקבלת why בעברית, והיפוך הוא/היא מסומן', () => {
  const r = M.diffTexts('בֵּית שַׁבָּת', '', { words: [{ w: 'בית', conf: 0.9 }, { w: 'שבס', conf: 0.9 }] });
  assert.strictEqual(r.display[1].k, 'ok');
  assert.ok(r.display[1].pron && /ת רפה/.test(r.display[1].why), JSON.stringify(r.display[1]));
  const r2 = M.diffTexts('הוּא אוֹמֵר', '', { words: [{ w: 'היא', conf: 0.9 }, { w: 'אומר', conf: 0.9 }] });
  assert.strictEqual(r2.display[0].k, 'wrong');
  assert.strictEqual(r2.display[1].k, 'ok');
});
ok('diffTexts: אותה מילה בכתיב חסר ירוקה, מילה אחרת (עולה/עלה) אדומה', () => {
  const a = M.diffTexts('עוֹלָה', '', { words: [{ w: 'עלה', conf: 0.9 }] });
  assert.strictEqual(a.display[0].k, 'wrong');
  const b = M.diffTexts('טֻמְאָה', '', { words: [{ w: 'טומאה', conf: 0.9 }] });
  assert.strictEqual(b.display[0].k, 'ok');
});
ok('diffTexts: gotTokens רק כשמבקשים (debugTokens), ו-gi בפריטי התצוגה', () => {
  const r = M.diffTexts('שַׁבָּת', '', { words: [{ w: 'שבת', start: 0, end: 1, conf: 0.9 }], debugTokens: true });
  assert.strictEqual(r.gotTokens.length, 1);
  assert.strictEqual(r.display[0].gi, 0);
  assert.strictEqual(M.diffTexts('שַׁבָּת', '', { words: [{ w: 'שבת' }] }).gotTokens, undefined);
});
ok('ביצועים: משנה ארוכה (150 מילים) נבדקת תוך שנייה', () => {
  const ref = new Array(150).fill('אוֹמְרִים שַׁבָּת וּמַקְדִּימִים').join(' ').split(' ').slice(0, 150).join(' ');
  const words = ref.replace(/[\u0591-\u05C7]/g, '').split(' ').map((w, i) => ({ w: i % 7 === 0 ? w.replace('ת', 'ס') : w, conf: 0.9 }));
  const t0 = Date.now();
  M.diffTexts(ref, '', { words });
  assert.ok(Date.now() - t0 < 1500, 'לקח ' + (Date.now() - t0) + ' מילישניות');
});
ok('פורמט הנתונים: הלקסיקון נטען ואינו ריק', () => {
  const D = require('../mishna-pron-data.js');
  assert.ok(D.lexicon.split(' ').length > 3000);
  assert.ok(Array.isArray(D.equiv));
});

console.log('pron-rules2: all ' + n + ' passed');
