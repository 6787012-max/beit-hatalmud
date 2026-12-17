// בדיקות יחידה ל-mishna-core.js. הרצה: node mishna/tests/mishna-core.test.js
'use strict';
var assert = require('assert');
var path = require('path');
var MT = require(path.join(__dirname, '..', 'mishna-core.js'));

var passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}
function words(s) { return MT.tokens(s).map(function (x) { return x.n; }); }

// ---------- נרמול ----------
t('ניקוד וטעמים מוסרים', function () {
  assert.deepStrictEqual(words('בִּימֵי רַבִּי נִשְׁנֵית'), ['בימי', 'רבי', 'נשנית']);
});
t('ר׳ נפתח כ"רבי"', function () {
  assert.deepStrictEqual(words("ר׳ יהודה אומר"), ['רבי', 'יהודה', 'אומר']);
  assert.deepStrictEqual(words("ר' יהודה"), ['רבי', 'יהודה']);
});
t('מקף עברי הופך למרווח', function () {
  assert.deepStrictEqual(words('בית־שמאי'), ['בית', 'שמאי']);
});
t('אותיות סופיות מאוחדות', function () {
  assert.strictEqual(MT.normWord('שלום'), MT.normWord('שלומ'));
});
t('סימני תמלול בסוגריים מוסרים', function () {
  assert.deepStrictEqual(words('עד [?] שתחשך'), ['עד', 'שתחשכ']);
});

// ---------- השוואת טקסט ----------
var ORIG = 'א ב ג ד ה ו ז ח';

t('הקראה מושלמת: ציון 100 ואפס שגיאות', function () {
  var r = MT.diffTexts(ORIG, ORIG);
  assert.strictEqual(r.stats.textScore, 100);
  assert.strictEqual(r.stats.missingWords + r.stats.wrongWords + r.stats.extraWords, 0);
  assert.ok(r.display.every(function (d) { return d.k === 'ok'; }));
});
t('דילוג על 3 מילים: מזוהה כדילוג עם המילים', function () {
  var r = MT.diffTexts(ORIG, 'א ב ו ז ח');
  assert.strictEqual(r.stats.missingWords, 3);
  assert.strictEqual(r.skips.length, 1);
  assert.strictEqual(r.skips[0].words, 'ג ד ה');
});
t('דילוג על מילתיים: לא נחשב דילוג, אבל מסומן כחסר', function () {
  var r = MT.diffTexts(ORIG, 'א ב ה ו ז ח');
  assert.strictEqual(r.stats.missingWords, 2);
  assert.strictEqual(r.skips.length, 0);
});
t('מילה נוספת מסומנת כנוספה', function () {
  var r = MT.diffTexts('בימי רבי נשנית', 'בימי רבי ואז נשנית');
  assert.strictEqual(r.stats.extraWords, 1);
  assert.ok(r.display.some(function (d) { return d.k === 'extra' && d.text === 'ואז'; }));
});
t('מילה שהוחלפה ודומה: מזוהה עם השוואת אותיות', function () {
  var r = MT.diffTexts('בימי רבי נשנית', 'בימים רבי נשנית');
  assert.strictEqual(r.stats.wrongWords, 1);
  var w = r.display.filter(function (d) { return d.k === 'wrong'; })[0];
  assert.strictEqual(w.got, 'בימים');
  assert.strictEqual(w.similar, true);
  assert.ok(w.letters && w.letters.some(function (o) { return o.t === 'ins'; }), 'צריך להראות אות נוספת');
});
t('מילה שהוחלפה לגמרי: לא דומה, בלי פירוק לאותיות', function () {
  var r = MT.diffTexts('בימי רבי נשנית', 'בימי רבי תורה');
  var w = r.display.filter(function (d) { return d.k === 'wrong'; })[0];
  assert.ok(w);
  assert.strictEqual(w.similar, false);
  assert.strictEqual(w.letters, null);
});
t('חזרה על מילה מזוהה', function () {
  var r = MT.diffTexts('בימי רבי נשנית', 'בימי בימי רבי נשנית');
  assert.strictEqual(r.repeats.length, 1);
  assert.strictEqual(r.repeats[0].word, 'בימי');
});
t('חזרה על שתי מילים מזוהה', function () {
  var r = MT.diffTexts('א ב ג ד ה', 'א ב א ב ג ד ה');
  assert.strictEqual(r.repeats.length, 1);
  assert.strictEqual(r.repeats[0].word, 'א ב');
});
t('ציון דיוק באותיות נמוך מציון מילים כשהמילה הוחלפה בחלקיות', function () {
  var r = MT.diffTexts('שתחשך עד', 'שתחש עד');
  assert.ok(r.stats.letterAccuracy > 80 && r.stats.letterAccuracy < 100, 'letterAccuracy=' + r.stats.letterAccuracy);
});
t('תמלול ריק: הכול חסר, בלי קריסה', function () {
  var r = MT.diffTexts(ORIG, '');
  assert.strictEqual(r.stats.missingWords, 8);
  assert.strictEqual(r.stats.textScore, 0);
});

// ---------- אודיו סינתטי ----------
function sine(freq, sr, sec, amp) {
  var n = Math.round(sr * sec), out = new Float32Array(n);
  for (var i = 0; i < n; i++) out[i] = amp * Math.sin(2 * Math.PI * freq * i / sr);
  return out;
}
function silence(sr, sec) { return new Float32Array(Math.round(sr * sec)); }

t('YIN: גל סינוס 220 הרץ מזוהה בדיוק טוב', function () {
  var sr = 16000, x = sine(220, sr, 0.2, 0.3).subarray(0, 2048);
  var f = MT.yinPitch(x, sr, 75, 400);
  assert.ok(Math.abs(f - 220) < 3, 'f0=' + f);
});
t('YIN: קול בתדר נמוך (120 הרץ) מזוהה', function () {
  var sr = 16000, x = sine(120, sr, 0.3, 0.3).subarray(0, 2048);
  var f = MT.yinPitch(x, sr, 75, 400);
  assert.ok(Math.abs(f - 120) < 3, 'f0=' + f);
});
t('YIN: שקט לא נותן גובה צליל', function () {
  assert.strictEqual(MT.yinPitch(silence(16000, 0.2).subarray(0, 2048), 16000, 75, 400), 0);
});
t('frameDb: סינוס 0.1 שווה בערך ל-17 dB מתחת ל-0 (RMS 0.0707)', function () {
  var f = MT.frameDb(sine(200, 16000, 0.1, 0.1));
  assert.ok(Math.abs(f.db - (20 * Math.log10(0.1 / Math.SQRT2))) < 0.5, 'db=' + f.db);
  assert.ok(Math.abs(f.peak - (-20)) < 0.2, 'peak=' + f.peak);
});
function mkFrames(parts) {
  // parts: [{sec, db, f0, peak}]
  var out = [], t0 = 0, hop = 0.05;
  parts.forEach(function (p) {
    var n = Math.round(p.sec / hop);
    for (var i = 0; i < n; i++) out.push({ t: t0 + i * hop, db: p.db, peak: p.peak != null ? p.peak : p.db + 6, f0: p.f0 || 0 });
    t0 += n * hop;
  });
  return out;
}
t('ניתוח הקלטה: דיבור 3 שנ׳ + שקט 2 שנ׳ + דיבור 2 שנ׳', function () {
  var fr = mkFrames([{ sec: 3, db: -20, f0: 200 }, { sec: 2, db: -80 }, { sec: 2, db: -20, f0: 200 }]);
  var a = MT.analyzeRecording(fr, { wordCount: 20, targetWpm: 100 });
  assert.strictEqual(a.pauses.length, 1, 'pauses=' + JSON.stringify(a.pauses));
  assert.ok(Math.abs(a.pauses[0].sec - 2) < 0.1, 'pause sec=' + a.pauses[0].sec);
  assert.ok(Math.abs(a.speechSec - 5) < 0.1, 'speech=' + a.speechSec);
  assert.ok(Math.abs(a.volume.medianDb - (-20)) < 0.1);
  assert.strictEqual(a.wpmNet, 240); // 20 מילים ב-5 שניות
  assert.strictEqual(a.tone.monotone, true);
});
t('הפסקה קצרה (0.5 שנ׳) לא נספרת כהפסקה ארוכה', function () {
  var fr = mkFrames([{ sec: 2, db: -20, f0: 200 }, { sec: 0.5, db: -80 }, { sec: 2, db: -20, f0: 200 }]);
  assert.strictEqual(MT.analyzeRecording(fr, { wordCount: 8 }).pauses.length, 0);
});
t('עוצמה נמוכה וחיתוך מזוהים', function () {
  var quiet = MT.analyzeRecording(mkFrames([{ sec: 3, db: -40, f0: 150 }]), { wordCount: 5 });
  assert.strictEqual(quiet.volume.tooQuiet, true);
  var clip = MT.analyzeRecording(mkFrames([{ sec: 3, db: -10, peak: 0, f0: 150 }]), { wordCount: 5 });
  assert.strictEqual(clip.volume.tooLoud, true);
});
t('גובה צליל משתנה לא מסומן כחד-גוני', function () {
  var fr = [];
  for (var i = 0; i < 100; i++) fr.push({ t: i * 0.05, db: -20, peak: -14, f0: i % 2 ? 150 : 300 });
  var a = MT.analyzeRecording(fr, { wordCount: 10 });
  assert.strictEqual(a.tone.monotone, false);
});
t('ציון: קצב ועוצמה בטווח נותנים ציון מלא לפי הטקסט', function () {
  var a = MT.analyzeRecording(mkFrames([{ sec: 6, db: -20, f0: 200 }]), { wordCount: 10, targetWpm: 100 });
  var s = MT.scoreAttempt(100, a);
  assert.strictEqual(s.overall, 100);
});
t('ציון: בלי מילים שזוהו הקצב הוא 0 ולא 100', function () {
  var s = MT.scoreAttempt(0, MT.analyzeRecording(mkFrames([{ sec: 3, db: -20, f0: 200 }]), { wordCount: 0 }));
  assert.strictEqual(s.paceScore, 0);
});
t('ציון: קצב איטי מאוד מוריד ציון', function () {
  var a = MT.analyzeRecording(mkFrames([{ sec: 60, db: -20, f0: 200 }]), { wordCount: 30, targetWpm: 100 });
  var s = MT.scoreAttempt(100, a);
  assert.ok(s.paceScore < 60, 'pace=' + s.paceScore);
  assert.ok(s.overall < 100);
});


// ---------- שקילות כתיב מלא/חסר ----------
function eqPair(a, b) { return MT.spellingEq(MT.normWord(a), MT.normWord(b)); }
t('כתיב מלא: ו באמצע לא נחשבת שגיאה (הטומאה / הטמאה)', function () {
  assert.ok(eqPair('הַטֻּמְאָה', 'הטומאה'));
  assert.ok(eqPair('טֻמְאָתוֹ', 'טומאתו'));
});
t('כתיב מלא: י כפולה (יישרף / ישרף) ו-י באמצע (קודשי / קדשי)', function () {
  assert.ok(eqPair('יִשָּׂרֵף', 'יישרף'));
  assert.ok(eqPair('יִשָּׂרֵף', 'ישרף'));
  assert.ok(eqPair('קָדְשֵׁי', 'קודשי'));
  assert.ok(eqPair('קָדָשִׁים', 'קודשים'));
});
t('שגיאה אמיתית נשארת שגיאה: שאי מול שמאי (השלד שונה)', function () {
  assert.ok(!eqPair('שַׁמַּאי', 'שאי'));
});
t('שגיאה אמיתית נשארת שגיאה: בימים מול בימי (סיומת שונה)', function () {
  assert.ok(!eqPair('בימי', 'בימים'));
});
t('סיומת שונה נשארת שגויה: ביתי מול בית (השלד זהה אבל האות האחרונה שונה)', function () {
  assert.ok(!eqPair('ביתי', 'בית'));
});
t('זוגות עבר/הווה נשארים שגויים: אומר מול אמר (השלד זהה, מוגדר במפורש)', function () {
  assert.ok(!eqPair('אומר', 'אמר'));
  assert.ok(!eqPair('אומרים', 'אמרים'));
  assert.ok(!eqPair('נותן', 'נתן'));
});
t('מילים שונות לגמרי לא נחשבות שוות', function () {
  assert.ok(!eqPair('הכל', 'הבית'));
  assert.ok(!eqPair('בחוץ', 'בירושלים'));
});
t('מילה באורך 1 לא נסלחת (שלד ריק)', function () {
  assert.ok(!eqPair('ו', 'וו'));
});
t('השוואה מלאה: כתיב מלא לא נספר כשגיאה, שגיאה אמיתית כן', function () {
  var r = MT.diffTexts('בית שמאי אומרים הכל יישרף בפנים', 'בית שאי אומרים הכל ישרף בפנים');
  assert.strictEqual(r.stats.wrongWords, 1);
  assert.strictEqual(r.display.filter(function (d) { return d.k === 'wrong'; })[0].got, 'שאי');
});

// ---------- יישור: משפט אמצעי חסר לא מזיז את מה שאחריו ----------
t('משפט אמצעי חסר: המילים שאחריו ירוקות, בלי הזזה', function () {
  var ref = 'בית שמאי אומרים הכל יישרף בפנים ובית הלל אומרים הכל ישרף בחוץ רבי אליעזר אומר את שנטמא יישרף בחוץ';
  var got = 'בית שמאי אומרים הכל ישרף בפנים רבי אליעזר אומר את שנטמא ישרף בחוץ';
  var r = MT.diffTexts(ref, got);
  assert.strictEqual(r.stats.wrongWords, 0, 'לא צריך להיות אף מילה שגויה: ' + JSON.stringify(r.display.filter(function (d) { return d.k === 'wrong'; })));
  assert.strictEqual(r.stats.missingWords, 6);
  assert.strictEqual(r.skips.length, 1);
  var tail = r.display.slice(-7).filter(function (d) { return d.k !== 'ok'; });   // 7 המילים שאחרי הקטע
  assert.strictEqual(tail.length, 0, 'אחרי הקטע החסר הכול צריך להיות ירוק');
});
t('משפט אמצעי חסר באמצע עם כתיב מלא בשאר: הכול ירוק חוץ מהחסר', function () {
  var ref = 'א ב ג ד ה ו ז ח ט י כ ל מ נ ס ע פ צ ק';
  var got = 'א ב ג ד ה ו ז ח ט י כ ל מ נ ס ע פ צ ק'.split(' ').filter(function (w, i) { return i < 3 || i > 8; }).join(' ');
  var r = MT.diffTexts(ref, got);
  assert.strictEqual(r.stats.wrongWords, 0);
  assert.strictEqual(r.stats.missingWords, 6);
  assert.strictEqual(r.stats.extraWords, 0);
});
t('מילה מוחלפת אחת בלבד: מסומנת, והשאר ירוק, גם אחריה', function () {
  var r = MT.diffTexts('בית שמאי אומרים הכל יישרף בפנים ובית הלל', 'בית שמאי אומרים הכל יישרף בבית ובית הלל');
  assert.strictEqual(r.stats.wrongWords, 1);
  assert.strictEqual(r.stats.missingWords, 0);
  assert.strictEqual(r.stats.extraWords, 0);
});

console.log(process.exitCode ? '\nנכשל' : '\nהכול עבר (' + passed + ' בדיקות)');
