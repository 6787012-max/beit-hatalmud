// mishna-pron.js: נקודת החיבור להגייה במבחן "משנה בעל פה" (גרסה 2, סבב 4: הגייה ישיבתית).
//   pronEq(expectedNorm, gotNorm, expectedRaw, ctx) → {eq, why}: האם מה שנאמר הוא הגייה מקובלת של המילה הצפויה.
//     expectedRaw = הנוסח המנוקד של המילה (בלעדיו אין כללים, רק זהות וטבלה). ctx = {expSet} (אופציונלי): מילות הנוסח כולו.
//   איך זה עובד: יישור אותיות במרחק פונטי משוקלל בין הנוסח המנוקד למה שנשמע. כל שינוי אות יש לו עלות וסיבה (why בעברית).
//   החלפות "ודאיות" (ת רפה כ-ס, ב רפה כ-ו, ח/כ, ט/ת, ק/כ, ים/ין) זולות. שינויים של תמלול (ע/א/ה, ו/י מלא/חסר, תנועות שנשמעות כאות)
//   יקרים יותר. מותר סך עלות קטן וגם מספר שינויים קטן, לא הכול או כלום ולא רשימת זוגות.
//   הגנה (בסדר עדיפות): (1) זוגות היפוך משמעות אסורים (DENY). (2) אם מה שנאמר הוא מילה אמיתית אחרת מהלקסיקון,
//   או מילה אחרת שמופיעה במקום אחר בנוסח (ctx.expSet): לא מתקבל, אלא אם כל ההבדל מוסבר בכללים ודאיים בלבד.
//   (3) אותה מילה בכתיב מלא/חסר מתקבלת רק אם חתימת התנועות שלה זהה (טומאה/טמאה כן, עולה/עלה לא).
//   mergeSplit(expTokens, gotTokens): חיבור ופיצול מילים לפי הנוסח, כמו קודם.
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
  var LEX = null;   // קבוצת מילות המשנה (נבנית בפעם הראשונה שצריך)
  function lex() {
    if (LEX) return LEX;
    LEX = {};
    var s = (DATA && DATA.lexicon) || '';
    if (s) s.split(' ').forEach(function (w) { if (w) LEX[w] = true; });
    return LEX;
  }
  var SIGS = (DATA && DATA.sigs) || {};

  var FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  function finNorm(s) {
    return String(s || '').replace(/[ךםןףץ]/g, function (c) { return FINALS[c]; });
  }

  // ---------- היפוך משמעות: לעולם לא נבלע ----------
  var DENY = {};
  [
    ['חייב', 'פטור'], ['טמא', 'טהור'], ['אסור', 'מותר'], ['אומר', 'אמר'], ['נתן', 'נותן'],
    ['שתי', 'שני'], ['שתים', 'שנים'], ['שלוש', 'שש'], ['זכר', 'נקבה'], ['היא', 'הוא'],
    ['יש', 'אין'], ['כשר', 'פסול'], ['טהור', 'טמאה'], ['מטמא', 'מטהר'], ['מטהר', 'מטמא'],
    ['לפנים', 'לאחר'], ['קודם', 'אחר'], ['עולה', 'יורד'], ['רבי', 'חכמים'], ['שמא', 'שמה'],
    ['אם', 'אף'], ['לא', 'כן'], ['מן', 'עד'], ['נפל', 'נפלה'], ['חייבים', 'פטורים'],
    ['מותרת', 'אסורה'], ['מתנה', 'נתינה'],
    // סבב 4: זוגות שההגייה לא יכולה להחליף ביניהם (משמעות הפוכה או מספר/מין אחר)
    ['חייבת', 'פטורה'], ['טמאה', 'טהורה'], ['כשרה', 'פסולה'], ['מותר', 'אסור'], ['מחייב', 'פוטר'], ['מתיר', 'אוסר'],
    ['אחד', 'אחת'], ['שנים', 'שתים'], ['שלשה', 'שלש'], ['ארבעה', 'ארבע'], ['חמשה', 'חמש'], ['ששה', 'שש'], ['שבעה', 'שבע'], ['תשעה', 'תשע'], ['עשרה', 'עשר'],
    ['בית', 'בת'], ['ראשון', 'ראשונה'], ['הן', 'הם'], ['יהיה', 'היה'], ['יהיו', 'היו'], ['לאו', 'לו']
  ].forEach(function (p) {
    var a = finNorm(p[0]), b = finNorm(p[1]);
    DENY[a + '|' + b] = true;
    DENY[b + '|' + a] = true;
  });

  // ---------- סיבות (בעברית) ----------
  var RULE_WHY = {
    TAV: 'הגייה אשכנזית: ת רפה (בלי דגש) נאמרת כ-ס',
    TAV_SH: 'הגייה אשכנזית: ת רפה (בלי דגש) נשמעת כ-ס, ובתמלול יצאה ש',
    TAV_Z: 'הגייה אשכנזית: ת רפה (בלי דגש) נשמעת כ-ס, ובתמלול יצאה ז',
    BET: 'הגייה אשכנזית: ב רפה נאמרת כ-ו (v)',
    CHET: 'אותו צליל: ח וכ רפה (ח/כ)',
    TET: 'אותו צליל: ט וּת דגושה (ט/ת)',
    KOF: 'אותו צליל: ק וכ דגושה (ק/כ)',
    SIN: 'אותו צליל: שׂ (שין שמאלית) וס',
    YIM: 'לשון משנה: סיומת ים/ין (אומרים/אומרין)',
    AYIN: 'ע, א או ה שקטות: נבלעות או מתחלפות בתמלול',
    MATER: 'כתיב מלא/חסר: ו או י שאינן עיצור',
    KAMATZ: 'הגייה אשכנזית: קמץ נשמע כ-o, ובתמלול נכתב ו',
    HOLAM: 'הגייה ליטאית: חולם נשמע כ-oy, ובתמלול נכתב י',
    TZERE: 'הגייה אשכנזית: צירי נשמע כ-ey, ובתמלול נכתב י'
  };
  // כללים שמוסברים כולם בהגייה ודאית (לא בטעות תמלול): רק הם מתקבלים גם כשמה שנאמר הוא מילה אמיתית אחרת
  var CERTAIN = { TAV: 1, BET: 1, CHET: 1, TET: 1, KOF: 1, SIN: 1, YIM: 1 };

  // ---------- פירוק הנוסח המנוקד לאותיות ----------
  var VOWELS = { '\u05B4': 'i', '\u05B5': 'e', '\u05B6': 'E', '\u05B7': 'a', '\u05B8': 'A', '\u05B9': 'o', '\u05BA': 'o', '\u05BB': 'u',
                 '\u05B1': 'E', '\u05B2': 'a', '\u05B3': 'A' };
  // מחזיר מערך {ch (סופית מאוחדת), dagesh, v (תנועה או ''), shva, sin, mater}
  function letterInfo(raw) {
    var out = [];
    var s = String(raw == null ? '' : raw).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c >= '\u05D0' && c <= '\u05EA') {
        var info = { ch: FINALS[c] || c, dagesh: false, v: '', shva: false, sin: false, shin: false, mater: false };
        var j = i + 1;
        while (j < s.length && s.charCodeAt(j) >= 0x0591 && s.charCodeAt(j) <= 0x05C7) {
          var cc = s.charAt(j);
          if (cc === '\u05BC') info.dagesh = true;
          else if (cc === '\u05C2') info.sin = true;
          else if (cc === '\u05C1') info.shin = true;
          else if (cc === '\u05B0') info.shva = true;
          else if (VOWELS[cc]) info.v = VOWELS[cc];
          j++;
        }
        out.push(info);
      }
    }
    // סיומת ים/ין: האות האחרונה מ/נ אחרי י (בנוסח המנוקד), במילה של 4 אותיות ומעלה
    if (out.length >= 4) {
      var lastL = out[out.length - 1], pre = out[out.length - 2];
      if ((lastL.ch === 'מ' || lastL.ch === 'נ') && pre.ch === 'י') lastL.yimEnd = true;
    }
    // אמות קריאה: ו עם חולם או שורוק, י אחרי תנועה, א/ה שקטות
    for (var k = 0; k < out.length; k++) {
      var L = out[k], prev = k > 0 ? out[k - 1] : null;
      var anyV = !!(L.v || L.shva);
      if (L.ch === 'ו' && k > 0 && (L.v === 'o' || (L.dagesh && !L.v && !L.shva))) L.mater = true;
      else if (L.ch === 'י' && !anyV && !L.dagesh && prev && /^[ieEaA]$/.test(prev.v)) L.mater = true;
      else if (L.ch === 'א' && !anyV && prev && prev.v) L.mater = true;
      else if (L.ch === 'ה' && !anyV && !L.dagesh && k === out.length - 1) L.mater = true;
    }
    return out;
  }
  function hasNikud(raw) { return /[\u05B0-\u05BB]/.test(String(raw || '')); }
  // חתימת תנועות של מילה מנוקדת: רצף התנועות (בלי שווא ובלי אמות קריאה), לאבחון כתיב מלא/חסר של אותה מילה
  function vowelSignature(raw) {
    var L = letterInfo(raw), sig = '';
    for (var k = 0; k < L.length; k++) {
      if (L[k].v) sig += L[k].v;
      else if (L[k].ch === 'ו' && L[k].dagesh && !L[k].shva) sig += 'u';
    }
    return sig;
  }

  // ---------- עלויות ----------
  var T_MAX = 0.6;   // סך עלות מרבי
  var N_MAX = 3;     // מספר שינויים מרבי במילה
  var BIG = 99;
  // החלפת אות צפויה E באות שנשמעה g
  function subOp(E, g) {
    var ch = E.ch;
    if (ch === g) return { c: 0, k: '' };
    switch (ch) {
      case 'ת':
        if (!E.dagesh) {
          if (g === 'ס') return { c: 0.1, k: 'TAV' };
          if (g === 'ש') return { c: 0.3, k: 'TAV_SH' };
          if (g === 'ז') return { c: 0.4, k: 'TAV_Z' };
        } else if (g === 'ט') return { c: 0.1, k: 'TET' };
        break;
      case 'ט': if (g === 'ת') return { c: 0.1, k: 'TET' }; break;
      case 'ב': if (!E.dagesh && g === 'ו') return { c: 0.1, k: 'BET' }; break;
      case 'ח': if (g === 'כ') return { c: 0.1, k: 'CHET' }; break;
      case 'כ':
        if (!E.dagesh && g === 'ח') return { c: 0.1, k: 'CHET' };
        if (E.dagesh && g === 'ק') return { c: 0.1, k: 'KOF' };
        break;
      case 'ק': if (g === 'כ') return { c: 0.1, k: 'KOF' }; break;
      case 'ע': if (g === 'א') return { c: 0.15, k: 'AYIN' }; if (g === 'ה') return { c: 0.3, k: 'AYIN' }; break;
      case 'א': if (g === 'ע') return { c: 0.15, k: 'AYIN' }; break;
      case 'ה': if (g === 'א') return { c: 0.5, k: 'AYIN' }; break;   // מצה/מצא: יקר, מותר רק לבד
      case 'מ': if (E.yimEnd && g === 'נ') return { c: 0.1, k: 'YIM' }; break;
      case 'נ': if (E.yimEnd && g === 'מ') return { c: 0.1, k: 'YIM' }; break;
      case 'ש': if (E.sin && g === 'ס') return { c: 0.1, k: 'SIN' }; break;
    }
    return null;
  }
  function delOp(E) {
    if (E.mater && (E.ch === 'ו' || E.ch === 'י')) return { c: 0.1, k: 'MATER' };
    if (E.ch === 'א' || E.ch === 'ע') return E.v ? { c: 0.5, k: 'AYIN' } : { c: 0.2, k: 'AYIN' };
    if (E.ch === 'ה' && E.mater) return { c: 0.2, k: 'AYIN' };
    return null;
  }
  // אות שנוספה בתמלול אחרי האות הצפויה prev
  function insOp(prev, g) {
    var pv = prev ? prev.v : '';
    if (!prev) return null;   // תוספת בתחילת מילה היא ו' החיבור, אחרת תחילית (ה/ל/ב): מילה אחרת, לא הגייה
    if (g === 'ו') {
      if (pv === 'o' || pv === 'u') return { c: 0.1, k: 'MATER' };
      if (pv === 'A') return { c: 0.25, k: 'KAMATZ' };
      return { c: 0.4, k: 'MATER' };
    }
    if (g === 'י') {
      if (pv === 'i' || pv === 'e' || pv === 'E') return { c: 0.1, k: 'MATER' };
      if (pv === 'o') return { c: 0.25, k: 'HOLAM' };
      if (pv === 'e') return { c: 0.1, k: 'TZERE' };
      return { c: 0.4, k: 'MATER' };
    }
    if (g === 'א' || g === 'ע') return { c: 0.35, k: 'AYIN' };   // ה לא: תוספת ה בסוף/בתחילת מילה משנה דקדוק (אסור/אסורה, זו/הזו)
    return null;
  }

  // יישור אותיות. מחזיר {cost, keys:[...], n} או null
  function phoneticAlign(L, gotStr) {
    var n = L.length, m = gotStr.length, i, j;
    var D = [], B = [];
    for (i = 0; i <= n; i++) { D.push(new Array(m + 1)); B.push(new Array(m + 1)); for (j = 0; j <= m; j++) D[i][j] = BIG; }
    D[0][0] = 0;
    for (i = 0; i <= n; i++) {
      for (j = 0; j <= m; j++) {
        var cur = D[i][j];
        if (cur >= BIG) continue;
        if (i < n && j < m) {
          var so = subOp(L[i], gotStr.charAt(j));
          if (so && cur + so.c < D[i + 1][j + 1]) { D[i + 1][j + 1] = cur + so.c; B[i + 1][j + 1] = { t: so.k ? 'sub' : 'eq', k: so.k, c: so.c }; }
        }
        if (i < n) {
          var dop = delOp(L[i]);
          if (dop && cur + dop.c < D[i + 1][j]) { D[i + 1][j] = cur + dop.c; B[i + 1][j] = { t: 'del', k: dop.k, c: dop.c }; }
        }
        if (j < m) {
          var iop = insOp(i > 0 ? L[i - 1] : null, gotStr.charAt(j));
          if (iop && cur + iop.c < D[i][j + 1]) { D[i][j + 1] = cur + iop.c; B[i][j + 1] = { t: 'ins', k: iop.k, c: iop.c }; }
        }
      }
    }
    if (D[n][m] >= BIG) return null;
    var keys = [], ops = 0, a = n, b = m, soft = 0;
    while (a > 0 || b > 0) {
      var bk = B[a][b];
      if (!bk) return null;
      if (bk.t !== 'eq') { ops++; if (keys.indexOf(bk.k) < 0) { keys.push(bk.k); if (!CERTAIN[bk.k]) soft++; } }
      if (bk.t === 'eq' || bk.t === 'sub') { a--; b--; } else if (bk.t === 'del') a--; else b--;
    }
    if (soft > 2) return null;   // לכל היותר שני סוגי שינוי שהם טעות תמלול ולא הגייה ודאית
    return { cost: D[n][m], keys: keys, ops: ops };
  }

  var CACHE = {};
  function phonetic(exp, got, raw) {
    var key = exp + '|' + got + '|' + raw;
    if (CACHE[key] !== undefined) return CACHE[key];
    var res = null;
    var L = letterInfo(raw);
    if (L.length === exp.length && hasNikud(raw) && Math.abs(exp.length - got.length) <= 2 && exp.length >= 3 && got.length >= 2) {
      var al = phoneticAlign(L, got);
      if (al && al.cost <= T_MAX + 1e-9 && al.ops <= N_MAX && al.ops >= 1) res = al;
    }
    CACHE[key] = res;
    return res;
  }

  function whyOf(keys) { return keys.map(function (k) { return RULE_WHY[k]; }).join('; '); }
  function allCertain(keys) { for (var i = 0; i < keys.length; i++) if (!CERTAIN[keys[i]]) return false; return true; }

  // האם מה שנאמר הוא מילה אמיתית אחרת (בלקסיקון או במקום אחר בנוסח)?
  function isOtherRealWord(exp, got, ctx) {
    if (ctx && ctx.expSet && ctx.expSet[got]) return true;
    if (lex()[got]) return true;
    return false;
  }
  // אותה מילה בכתיב מלא/חסר: חתימת התנועות זהה
  function sameWordSig(expRaw, got) {
    var sg = SIGS[got];
    if (!sg) return null;                     // אין נוסח מנוקד לצורה שנאמרה: לא ידוע
    var se = vowelSignature(expRaw);
    return sg.split(',').indexOf(se) >= 0;
  }

  // האם שתי מילים בכתיב מלא/חסר (שלד זהה) הן בעצם מילים שונות? (עולה/עלה, הוא/היא)
  // חוסמים: זוג אסור; או הבדל של ו/י שהן אמות קריאה בלבד (אותו צליל בכתיב אחר) כשחתימת התנועות של מה שנאמר שונה (עולה/עלה),
  // או כשחתימה לא ידועה והמילה שנאמרה מופיעה כמילה אחרת בנוסח. הבדלים אחרים (ו' החיבור בתחילת מילה) נשארים כמו קודם.
  function spellingBlocked(exp, got, expRaw, ctx) {
    exp = finNorm(exp); got = finNorm(got);
    if (DENY[exp + '|' + got]) return true;
    if (!expRaw || !hasNikud(expRaw)) return false;
    var r = phonetic(exp, got, expRaw);
    var materOnly = r && r.keys.length === 1 && r.keys[0] === 'MATER';
    if (!materOnly) return false;
    var sg = sameWordSig(expRaw, got);
    if (sg === true) return false;
    if (sg === false) return true;
    return !!(ctx && ctx.expSet && ctx.expSet[got]);
  }

  function pronEq(exp, got, expRaw, ctx) {
    exp = finNorm(exp);
    got = finNorm(got);
    if (exp === got) return { eq: true, why: 'זהה' };
    if (!exp || !got) return { eq: false, why: '' };
    if (DENY[exp + '|' + got]) return { eq: false, why: '' };
    if (EQUIV[exp + '|' + got]) return { eq: true, why: 'הגייה מקובלת (טבלה)' };
    if (!expRaw) return { eq: false, why: '' };
    var r = phonetic(exp, got, expRaw);
    if (!r) return { eq: false, why: '' };
    if (isOtherRealWord(exp, got, ctx) && !allCertain(r.keys)) {
      // מילה אמיתית אחרת: מתקבלת רק אם זו אותה מילה בכתיב מלא/חסר (חתימת תנועות זהה) וכל שינוי הוא כתיב בלבד
      var onlyMater = r.keys.length === 1 && r.keys[0] === 'MATER';
      if (!(onlyMater && sameWordSig(expRaw, got) === true)) return { eq: false, why: '' };
    }
    return { eq: true, why: whyOf(r.keys) };
  }

  // תאימות לאחור: רשימת צורות חלופיות לכל כלל בנפרד (לבדיקות ותצוגה). הצורות מחושבות מאותם כללים.
  function ruleVariants(expNorm, expRaw) {
    var L = letterInfo(expRaw);
    var out = [];
    if (!expNorm || L.length !== expNorm.length) return out;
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
    var all = chars.slice(), any = [];
    rules.forEach(function (r) {
      var v = chars.slice(), hits = 0;
      for (var k = 0; k < L.length; k++) if (r.hit(L[k])) { v[k] = r.to; hits++; all[k] = r.to; }
      if (hits) { out.push({ form: v.join(''), why: RULE_WHY[r.key] }); any.push(r.key); }
    });
    if (any.length > 1) out.push({ form: all.join(''), why: any.map(function (k) { return RULE_WHY[k]; }).join('; ') });
    if (expNorm.length >= 4) {
      var end = expNorm.slice(-2);
      if (end === 'ימ') out.push({ form: expNorm.slice(0, -2) + 'ינ', why: RULE_WHY.YIM });
      if (end === 'ינ') out.push({ form: expNorm.slice(0, -2) + 'ימ', why: RULE_WHY.YIM });
    }
    return out;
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

  var P = { pronEq: pronEq, spellingBlocked: spellingBlocked, mergeSplit: mergeSplit, ruleVariants: ruleVariants, letterInfo: letterInfo, vowelSignature: vowelSignature,
            RULE_WHY: RULE_WHY, DENY: DENY, CERTAIN: CERTAIN, isLexWord: function (w) { return !!lex()[finNorm(w)]; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else { root.MT = root.MT || {}; root.MT.pron = P; }
})(typeof window !== 'undefined' ? window : globalThis);
