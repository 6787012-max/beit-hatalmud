// mishna-pron.js — נקודת החיבור להגייה במבחן "משנה בעל פה". שמרני בכוונה:
//   pronEq(expectedNorm, gotNorm) → {eq, why}: האם שתי מילים מנורמלות נחשבות שוות בגלל הגייה מקובלת (מהטבלה בלבד).
//   mergeSplit(expTokens, gotTokens) → רשימת מילים מתומללת שמיושרת לנוסח: מילים שהמנוע חיבר ("קושני" ← "קו שני")
//      או פיצל ("קו שני" ← "קושני"). מילה נכנסת לחיבור/פיצול רק אם היא לא מופיעה בנוסח בעצמה.
// הטבלה עצמה ב-mishna-pron-data.js. mishna-core.js קורא לכאן רק אם הקובץ נטען.
(function (root) {
  'use strict';
  var DATA = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { DATA = require('./mishna-pron-data.js'); } catch (e) { DATA = null; }
  } else if (root.MT_PRON_DATA) {
    DATA = root.MT_PRON_DATA;
  }
  var EQUIV = {};   // "א|ב" → true (בשני הכיוונים)
  ((DATA && DATA.equiv) || []).forEach(function (p) {
    if (!p || p.length !== 2) return;
    EQUIV[p[0] + '|' + p[1]] = true;
    EQUIV[p[1] + '|' + p[0]] = true;
  });

  function pronEq(exp, got) {
    if (exp === got) return { eq: true, why: 'זהה' };
    if (!exp || !got) return { eq: false, why: '' };
    if (EQUIV[exp + '|' + got]) return { eq: true, why: 'הגייה מקובלת' };
    return { eq: false, why: '' };
  }

  function mergeSplit(expTokens, gotTokens) {
    var expSet = {};
    (expTokens || []).forEach(function (t) { expSet[t.n] = true; });
    var out = [];
    var i = 0;
    while (i < gotTokens.length) {
      var g = gotTokens[i];
      // חיבור: שתי מילים שנאמרו בנפרד, ויחד הן מילה אחת בנוסח
      if (i + 1 < gotTokens.length && !expSet[g.n] && !expSet[gotTokens[i + 1].n]) {
        var joined = g.n + gotTokens[i + 1].n;
        if (expSet[joined]) {
          out.push({ raw: g.raw + ' ' + gotTokens[i + 1].raw, n: joined, merged: true, conf: minConf(g, gotTokens[i + 1]), start: g.start, end: gotTokens[i + 1].end });
          i += 2;
          continue;
        }
      }
      // פיצול: מילה אחת שנאמרה, ויחד היא שתי מילים בנוסח
      var at = -1;
      if (!expSet[g.n]) {
        for (var j = 0; j + 1 < expTokens.length; j++) {
          if (expTokens[j].n + expTokens[j + 1].n === g.n) { at = j; break; }
        }
      }
      if (at >= 0) {
        out.push({ raw: g.raw, n: expTokens[at].n, merged: true, conf: g.conf, start: g.start, end: g.end });
        out.push({ raw: g.raw, n: expTokens[at + 1].n, merged: true, conf: g.conf, start: g.start, end: g.end });
        i++;
        continue;
      }
      out.push(g);
      i++;
    }
    return out;
  }

  function minConf(a, b) {
    if (a.conf == null || b.conf == null) return a.conf != null ? a.conf : b.conf;
    return Math.min(a.conf, b.conf);
  }

  var P = { pronEq: pronEq, mergeSplit: mergeSplit };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else { root.MT = root.MT || {}; root.MT.pron = P; }
})(typeof window !== 'undefined' ? window : globalThis);
