// mishna-pron.js — נקודת החיבור להגייה במבחן "משנה בעל פה". שמרני בכוונה:
//   pronEq(expectedNorm, gotNorm, expectedRaw) → {eq, why}: האם שתי מילים נחשבות שוות בגלל הגייה מקובלת.
//      סדר הבדיקה: (1) היפוך משמעות מהרשימה האסורה = לא שווה לעולם. (2) טבלת זוגות (mishna-pron-data.js).
//      (3) כללי הגייה (למטה), שמופעלים על הנוסח המנוקד (expectedRaw) כדי לדעת איזו אות היא רפה או דגושה.
//      בלי נוסח מנוקד לא מפעילים כללים, רק את הטבלה.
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

  // ---------- היפוך משמעות: לעולם לא נבלע ----------
  // זוגות מנורמלים שההגייה לא יכולה להחליף ביניהם. הרשימה נשארת שמרנית: לכל זוג כזה משמעות אחרת במשנה.
  var DENY = {};
  [
    ['חייב', 'פטור'], ['טמא', 'טהור'], ['אסור', 'מותר'], ['אומר', 'אמר'], ['נתן', 'נותן'],
    ['שתי', 'שני'], ['שתים', 'שנים'], ['שלוש', 'שש'], ['זכר', 'נקבה'], ['היא', 'הוא'],
    ['יש', 'אין'], ['כשר', 'פסול'], ['טהור', 'טמאה'], ['מטמא', 'מטהר'], ['מטהר', 'מטמא'],
    ['לפנים', 'לאחר'], ['קודם', 'אחר'], ['עולה', 'יורד'], ['רבי', 'חכמים'], ['שמא', 'שמה'],
    ['אם', 'אף'], ['לא', 'כן'], ['מן', 'עד'], ['נפל', 'נפלה'], ['חייבים', 'פטורים'],
    ['מותרת', 'אסורה'], ['מתנה', 'נתינה']
  ].forEach(function (p) {
    DENY[p[0] + '|' + p[1]] = true;
    DENY[p[1] + '|' + p[0]] = true;
  });

  // ---------- כללי הגייה: מה נבדק ומה הסיבה ----------
  // כל כלל מחזיר נוסח חלופי אחד (או יותר) לנוסח המנוקד, וההשוואה היא שוויון מלא מול מה שנאמר.
  // פירוט הסיבה נשמר בשדה why (בעברית), כדי שהמורה יראה למה מילה נחשבה נכונה.
  var FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  var RULE_WHY = {
    TAV: 'הגייה אשכנזית: ת רפה (בלי דגש) נאמרת כ-ס',
    BET: 'הגייה אשכנזית: ב רפה נאמרת כ-ו (v)',
    CHET: 'אותו צליל: ח וכ רפה (ח/כ)',
    TET: 'אותו צליל: ט וּת דגושה (ט/ת)',
    KOF: 'אותו צליל: ק וכ דגושה (ק/כ)',
    YIM: 'לשון משנה: סיומת ים/ין (אומרים/אומרין)'
  };

  // אותיות לפי סדר הופעה בנוסח המנוקד: {ch (סופית מאוחדת), dagesh, rafe}
  function letterInfo(raw) {
    var out = [];
    var s = String(raw == null ? '' : raw).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c >= '\u05D0' && c <= '\u05EA') {
        var info = { ch: FINALS[c] || c, dagesh: false };
        var j = i + 1;
        while (j < s.length && s.charCodeAt(j) >= 0x0591 && s.charCodeAt(j) <= 0x05C7) {
          if (s.charCodeAt(j) === 0x05BC) info.dagesh = true;
          j++;
        }
        out.push(info);
      }
    }
    return out;
  }

  // מחזיר רשימת {form, why} לנוסח מנוקד: כל כלל בנפרד, וגם כל הכללים יחד.
  function ruleVariants(expNorm, expRaw) {
    var L = letterInfo(expRaw);
    var out = [];
    if (!expNorm || L.length !== expNorm.length) return out;   // אם הספירה לא תואמת, לא מפעילים כללים
    var chars = expNorm.split('');
    var rules = [
      { key: 'TAV', hit: function (x) { return x.ch === 'ת' && !x.dagesh; }, to: 'ס' },
      { key: 'BET', hit: function (x) { return x.ch === 'ב' && !x.dagesh; }, to: 'ו' },
      { key: 'CHET', hit: function (x) { return x.ch === 'ח'; }, to: 'כ' },
      { key: 'CHET', hit: function (x) { return x.ch === 'כ' && !x.dagesh; }, to: 'ח' },
      { key: 'TET', hit: function (x) { return x.ch === 'ט'; }, to: 'ת' },
      { key: 'TET', hit: function (x) { return x.ch === 'ת' && x.dagesh; }, to: 'ט' },
      { key: 'KOF', hit: function (x) { return x.ch === 'ק'; }, to: 'כ' },
      { key: 'KOF', hit: function (x) { return x.ch === 'כ' && x.dagesh; }, to: 'ק' }
    ];
    var all = chars.slice();
    var any = [];
    rules.forEach(function (r) {
      var v = chars.slice(), hits = 0;
      for (var k = 0; k < L.length; k++) {
        if (r.hit(L[k])) { v[k] = r.to; hits++; all[k] = r.to; }
      }
      if (hits) { out.push({ form: v.join(''), why: RULE_WHY[r.key] }); any.push(r.key); }
    });
    if (any.length > 1) out.push({ form: all.join(''), why: any.map(function (k) { return RULE_WHY[k]; }).join('; ') });
    // ים/ין בסוף מילה (לשון משנה)
    if (expNorm.length >= 4) {
      // expNorm כבר מנורמל (ם→מ, ן→נ), ולכן הסיומות נבדקות בצורה המנורמלת: ימ /ינ
      var end = expNorm.slice(-2);
      if (end === 'ימ') out.push({ form: expNorm.slice(0, -2) + 'ינ', why: RULE_WHY.YIM });
      if (end === 'ינ') out.push({ form: expNorm.slice(0, -2) + 'ימ', why: RULE_WHY.YIM });
    }
    return out;
  }

  // נרמול אותיות סופיות (ך ם ן ף ץ → כ מ נ פ צ), כדי שההשוואה לא תלויה במי שקרא לפונקציה
  function finNorm(s) {
    return String(s || '').replace(/[ךםןףץ]/g, function (c) { return { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' }[c]; });
  }

  function pronEq(exp, got, expRaw) {
    exp = finNorm(exp);
    got = finNorm(got);
    if (exp === got) return { eq: true, why: 'זהה' };
    if (!exp || !got) return { eq: false, why: '' };
    if (DENY[exp + '|' + got]) return { eq: false, why: '' };
    if (EQUIV[exp + '|' + got]) return { eq: true, why: 'הגייה מקובלת (טבלה)' };
    if (expRaw) {
      var vs = ruleVariants(exp, expRaw);
      for (var i = 0; i < vs.length; i++) {
        if (vs[i].form === got) return { eq: true, why: vs[i].why };
      }
    }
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

  var P = { pronEq: pronEq, mergeSplit: mergeSplit, ruleVariants: ruleVariants, letterInfo: letterInfo,
            RULE_WHY: RULE_WHY, DENY: DENY };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else { root.MT = root.MT || {}; root.MT.pron = P; }
})(typeof window !== 'undefined' ? window : globalThis);
