// mishna-pace.js — מהירות הקריאה ב"משנה בעל פה": זמן כולל, מילים בדקה, ועצירות ארוכות ומקומן.
// פונקציות טהורות (בלי דפדפן ובלי רשת). רצות בדפדפן (window.MTP) וב-node (module.exports), ונבדקות ב-node.
// קלט: מילים מהמנוע [{w,start,end,conf}] או בפורמט השמור [w,start,end,conf], ונוסח המשנה (עם פיסוק).
//
// הספים (שניות של שקט בין סוף מילה לתחילת הבאה), ולמה:
//  - בקריאה אמיתית של מגידי שיעור (47 קטעים, 649 מעברים בין מילים): חציון 0.16, 95% מתחת ל-0.52, 98% מתחת ל-0.76, המקסימום 1.12.
//    בנוסף, זמני המילים מהמנוע מדויקים רק בערך (פער של כמה עשיות שנייה). לכן עד שנייה אחת הוא קצב קריאה רגיל ולא מוצג בכלל.
//  - באמצע משפט: מוצג מעל 1.0 שנ׳, "ארוכה" מעל 2.0.
//  - אחרי פסיק או נקודותיים בנוסח (סוף חלק במשפט): נשימה טבעית, לכן מוצג מעל 1.5, "ארוכה" מעל 3.0.
//  - אחרי נקודה או סימן סוף משפט בנוסח: מוצג מעל 2.5, "ארוכה" מעל 4.0. נשימה בסוף משפט לא נענשת.
//  - לתלמיד מוצגות רק עצירות "ארוכות" (עד שלוש). לרב מוצגות כל העצירות שמעל סף ההצגה.
(function (root) {
  'use strict';
  var P = {};

  var CORE = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { CORE = require('./mishna-core.js'); } catch (e) { CORE = null; }
  }
  function core() {
    if (CORE) return CORE;
    if (typeof window !== 'undefined' && window.MT && window.MT.align) return window.MT;
    return null;
  }

  var TH = {
    mid:      { show: 1.0, long: 2.0 },
    clause:   { show: 1.5, long: 3.0 },
    sentence: { show: 2.5, long: 4.0 }
  };
  var KIND_TEXT = { mid: 'באמצע משפט', clause: 'אחרי פסיק או נקודותיים', sentence: 'בסוף משפט' };
  var BAND = 0.15;            // סטייה מותרת מהיעד לפני שאומרים "איטי" או "מהיר" (כמו ב-scoreAttempt)
  var MAX_STUDENT_PAUSES = 3;

  function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }

  // מילים בכל אחד משני הפורמטים → [{w,start,end,conf}] תקינות בלבד
  function normWords(words) {
    var out = [];
    (words || []).forEach(function (x, idx) {
      if (!x) return;
      var o = Array.isArray(x) ? { w: x[0], start: x[1], end: x[2], conf: x[3] } : x;
      var s = Number(o.start), e = Number(o.end);
      if (!isFinite(s) || !isFinite(e) || String(o.w == null ? '' : o.w).trim() === '') return;
      out.push({ w: String(o.w).trim(), start: s, end: Math.max(s, e), conf: o.conf, idx: idx });
    });
    return out;
  }

  // נוסח → [{raw, n, punct}] באותו סדר ובאותם אינדקסים כמו MT.tokens. punct = 'sentence' | 'clause' | ''
  function textTokens(body) {
    var C = core(), out = [];
    var pre = C && C.prepText ? C.prepText : function (s) { return String(s == null ? '' : s); };
    var nw = C && C.normWord ? C.normWord : function (s) { return String(s).replace(/[^א-ת0-9a-zA-Z]/g, ''); };
    pre(body).split(/\s+/).forEach(function (r) {
      if (!r) return;
      var n = nw(r);
      if (!n) return;
      var m = r.match(/[.,;:!?׃]+$/);
      var p = '';
      if (m) p = /[.!?׃]/.test(m[0]) && !/^[,;:]+$/.test(m[0]) ? 'sentence' : 'clause';
      out.push({ raw: r.replace(/[.,;:!?׃]+$/g, ''), n: n, punct: p });
    });
    return out;
  }

  // כל מילה שנאמרה → אינדקס המילה בנוסח (או -1). רק לצורך מיקום העצירה, לא לציון.
  function mapSpokenToText(spoken, exp) {
    var C = core();
    var map = spoken.map(function () { return -1; });
    if (!C || !C.align || !exp.length || !spoken.length) return map;
    var gn = spoken.map(function (s) { return C.normWord(C.prepText(s.w)); });
    var al = C.align(
      exp.map(function (t, k) { return k; }), spoken.map(function (t, k) { return k; }),
      function (x, y) { return !!gn[y] && (C.spellingEq(exp[x].n, gn[y]) || C.isSimilar(exp[x].n, gn[y])); },
      function () { return 2; });
    al.ops.forEach(function (o) { if (o.t === 'eq' || o.t === 'sub') map[o.gi] = o.ei; });
    return map;
  }

  // opts: { targetWpm (100), recordSec, thresholds }
  function analyzePace(words, bodyText, opts) {
    opts = opts || {};
    var th = opts.thresholds || TH;
    var target = opts.targetWpm || 100;
    var ws = normWords(words);
    if (ws.length < 2) return { empty: true, reason: ws.length ? 'one_word' : 'no_words', thresholds: th };
    var exp = textTokens(bodyText);
    var map = mapSpokenToText(ws, exp);
    var first = ws[0].start, last = ws[ws.length - 1].end;
    var span = Math.max(0.1, last - first);
    var pauses = [], pauseSum = 0, lastMapped = -1;
    var lastMapUpTo = [];
    for (var k = 0; k < ws.length; k++) { if (map[k] >= 0) lastMapped = map[k]; lastMapUpTo[k] = lastMapped; }
    for (var i = 1; i < ws.length; i++) {
      var gap = ws[i].start - ws[i - 1].end;
      if (!(gap > 0)) continue;
      var ei = lastMapUpTo[i - 1];
      var kind = ei >= 0 && exp[ei] && exp[ei].punct ? exp[ei].punct : 'mid';
      var t = th[kind];
      if (gap <= t.show) continue;
      pauseSum += gap;
      pauses.push({
        atSec: r1(ws[i - 1].end - first), sec: r1(gap), kind: kind, long: gap > t.long,
        afterWord: ei >= 0 && exp[ei] ? exp[ei].raw : null, afterSpoken: ws[i - 1].w,
        afterIndex: ei >= 0 ? ei : null, beforeIndex: ws[i].idx, showAbove: t.show, longAbove: t.long
      });
    }
    var net = Math.max(0.1, span - pauseSum);
    var wpm = Math.round(ws.length / (span / 60));
    var wpmNet = Math.round(ws.length / (net / 60));
    var ratio = wpmNet / target;
    var status = ratio < 1 - BAND ? 'slow' : (ratio > 1 + BAND ? 'fast' : 'ok');
    var longN = pauses.filter(function (p) { return p.long; }).length;
    return {
      empty: false, wordCount: ws.length,
      firstSec: r1(first), lastSec: r1(last), totalSec: r1(span),
      recordSec: opts.recordSec != null ? r1(opts.recordSec) : null,
      pauseSec: r1(pauseSum), wpm: wpm, wpmNet: wpmNet, targetWpm: target, ratio: Math.round(ratio * 100) / 100, status: status,
      pauses: pauses.slice(0, 60), shownCount: pauses.length, longCount: longN,
      thresholds: th
    };
  }

  var STATUS_TEXT = { ok: 'קצב מתאים', slow: 'איטי מהיעד', fast: 'מהיר מהיעד' };

  function where(p) {
    if (p.afterWord) return 'אחרי המילה "' + p.afterWord + '"';
    return 'בערך בשנייה ' + p.atSec;
  }

  // שורה או שתיים פשוטות לתלמיד
  function studentLines(p) {
    if (!p || p.empty) return [];
    var out = [];
    // המספר שמוצג הוא זה שהסטטוס מחושב ממנו: בלי העצירות המוצגות (כך "מהיר" או "איטי" תואמים את המספר)
    out.push('קראת ב-' + Math.round(p.totalSec) + ' שניות, כ-' + p.wpmNet + ' מילים בדקה, יעד ' + p.targetWpm + ' (' + STATUS_TEXT[p.status] + ').');
    var lg = p.pauses.filter(function (x) { return x.long; });
    if (!lg.length) {
      out.push('לא היו עצירות ארוכות.');
    } else {
      var first = lg.slice(0, MAX_STUDENT_PAUSES).map(function (x) { return where(x) + ' (' + x.sec + ' שנ׳)'; });
      out.push((lg.length === 1 ? 'הייתה עצירה ארוכה אחת: ' : 'היו ' + lg.length + ' עצירות ארוכות: ') + first.join(', ') + '.');
    }
    return out;
  }

  // לציר הזמן: העצירות בפורמט {beforeWord, sec} (אינדקס המילה שאחרי העצירה, באותו מערך שנתקבל)
  function timelinePauses(p, onlyLong) {
    return { hesitations: (p && !p.empty ? p.pauses : []).filter(function (x) { return !onlyLong || x.long; }).map(function (x) { return { beforeWord: x.beforeIndex, sec: x.sec }; }) };
  }

  P.timelinePauses = timelinePauses;
  P.TH = TH;
  P.KIND_TEXT = KIND_TEXT;
  P.STATUS_TEXT = STATUS_TEXT;
  P.analyzePace = analyzePace;
  P.studentLines = studentLines;
  P.where = where;
  P.textTokens = textTokens;
  P.mapSpokenToText = mapSpokenToText;

  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else root.MTP = P;
})(typeof window !== 'undefined' ? window : globalThis);
