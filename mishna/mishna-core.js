// mishna-core.js — פונקציות טהורות (בלי דפדפן, בלי רשת) למבחן "משנה בעל פה".
// מה יש כאן: נרמול עברית, יישור מילה-במילה (Levenshtein), השוואת אותיות במילה שהוחלפה,
// זיהוי דילוג וחזרה, ציון, תזמון מילים (היסוסים, זמן דיבור), תיקון ידני של הרב, וניתוח קול (עוצמה, שקט, גובה צליל לפי YIN, קצב).
// הכול רץ גם בדפדפן (window.MT) וגם ב-node (module.exports) — לבדיקות יחידה.
// הגייה: אם mishna-pron.js נטען (בדפדפן: window.MT.pron; ב-node: require), ההשוואה משתמשת בו. בלעדיו — בדיוק כמו קודם.
(function (root) {
  'use strict';
  var M = {};

  // ---------- נקודת חיבור להגייה (אופציונלי) ----------
  var PRON_NODE = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { PRON_NODE = require('./mishna-pron.js'); } catch (e) { PRON_NODE = null; }
  }
  function pron() {
    if (PRON_NODE) return PRON_NODE;
    if (typeof window !== 'undefined' && window.MT && window.MT.pron) return window.MT.pron;
    return null;
  }

  // סף ביטחון: מילה שגויה שהמנוע בטוח בה פחות מזה מסומנת "לא ברור, כדאי להקשיב" ולא נספרת כטעות ודאית.
  // הערך הוא הערכה ראשונית (ממוצע הסתברות הטוקנים במילה, בין 0 ל-1). ניתן לשנות לכל קריאה דרך opts.confThreshold.
  var UNSURE_CONF = 0.6;

  // ---------- נרמול עברית ----------
  // מסירים ניקוד וטעמים (U+0591-U+05C7), מחליפים מקף עברי במרווח, מטפלים ב"ר'" כ"רבי",
  // מסירים גרשיים ופיסוק, ומאחדים אותיות סופיות עם האותיות הרגילות (הבדל כתיב בלבד).
  var FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

  function prepText(s) {
    return String(s == null ? '' : s)
      .normalize('NFC')
      .replace(/־/g, ' ')                  // מקף עברי (maqaf) → רווח
      .replace(/\[[^\]]*\]/g, ' ')              // סימוני תמלול כמו [?] מוסרים
      .replace(/ר[׳'`’]/g, 'רבי');              // ר׳ → רבי
  }

  function normWord(raw) {
    var w = String(raw).replace(/[֑-ׇ]/g, '');     // ניקוד וטעמים
    w = w.replace(/[׳״'"`’‘“”]/g, '');                       // גרשיים
    w = w.replace(/[^א-ת0-9a-zA-Z]/g, '');         // פיסוק וסימנים
    w = w.replace(/[ךםןףץ]/g, function (c) { return FINALS[c]; });
    return w.toLowerCase();
  }

  // מחזיר מערך {raw, n}: raw = המילה כפי שנכתבה, n = מנורמלת. מדלגים על רשומות ריקות.
  function tokens(text) {
    var out = [];
    prepText(text).split(/\s+/).forEach(function (r) {
      if (!r) return;
      var n = normWord(r);
      if (n) out.push({ raw: r.replace(/[.,;:!?׃]+$/g, ''), n: n });
    });
    return out;
  }

  // מילים מהמנוע בדפדפן ({w, start, end, conf}) → אותו מבנה של tokens, עם הזמנים והביטחון
  function tokensFromWords(words) {
    var out = [];
    (words || []).forEach(function (x) {
      var raw = String((x && x.w) || '').trim();
      var n = normWord(prepText(raw));
      if (!n) return;
      out.push({ raw: raw.replace(/[.,;:!?׃]+$/g, ''), n: n, conf: x.conf, start: x.start, end: x.end });
    });
    return out;
  }

  // ---------- מרחק עריכה ויישור ----------
  // Levenshtein עם עקבה. מחזיר {dist, ops}. ops: 'eq' | 'sub' | 'del' | 'ins' (del = חסר בהקלטה).
  // subCost(x, y): עלות החלפה של שתי מילים שונות. מילה דומה = 1, לא דומה = 2 (כמו מחיקה+הוספה),
  // כך שרצף מילים חסרות לא "מוזז" למילים שאחריו בהחלפות שגויות.
  function align(a, b, eq, subCost) {
    eq = eq || function (x, y) { return x === y; };
    subCost = subCost || function () { return 1; };
    function cost(x, y) { return eq(x, y) ? 0 : subCost(x, y); }
    var n = a.length, m = b.length, i, j;
    var d = [], k;
    for (i = 0; i <= n; i++) { d.push(new Array(m + 1)); d[i][0] = i; }
    for (j = 0; j <= m; j++) d[0][j] = j;
    for (i = 1; i <= n; i++) {
      for (j = 1; j <= m; j++) {
        d[i][j] = Math.min(d[i - 1][j - 1] + cost(a[i - 1], b[j - 1]), d[i - 1][j] + 1, d[i][j - 1] + 1);
      }
    }
    var ops = [];
    i = n; j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + cost(a[i - 1], b[j - 1])) {
        ops.push({ t: eq(a[i - 1], b[j - 1]) ? 'eq' : 'sub', ei: i - 1, gi: j - 1 });
        i--; j--;
      } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
        ops.push({ t: 'del', ei: i - 1, gi: null }); i--;
      } else {
        ops.push({ t: 'ins', ei: null, gi: j - 1 }); j--;
      }
    }
    ops.reverse();
    return { dist: d[n][m], ops: ops };
  }

  // ---------- שקילות כתיב (כתיב מלא/חסר) ----------
  // ו' ו-י' משמשות לעיתים כאמות קריאה, ולכן "הטומאה" ו"הטמאה", או "יישרף" ו"ישרף", הן אותה מילה.
  // הכלל: האות האחרונה זהה, וגם השלד של שאר המילה (בלי ו ובלי י) זהה. כך כל ו/י באמצע (או יי/וו כפולים)
  // נסלחים. סיומת שונה (ביתי מול בית) לא נסלחת, כי האות האחרונה שונה.
  // לא מבליעים שגיאה אמיתית: זוגות עבר/הווה שהשלד שלהם זהה (אמר/אומר) מוגדרים כשונים במפורש.
  var SPELL_DENY = {};
  [['אמר', 'אומר'], ['אמרים', 'אומרים'], ['נתן', 'נותן'], ['שמע', 'שומע'], ['עשה', 'עושה'],
   ['ישב', 'יושב'], ['ידע', 'יודע'], ['הלך', 'הולך'], ['קרא', 'קורא'], ['שלח', 'שולח']]
    .forEach(function (p) { SPELL_DENY[[normWord(p[0]), normWord(p[1])].sort().join('|')] = true; });  // אחרי נרמול, כמו המילים עצמן

  function skel(s) { return s.replace(/[וי]/g, ''); }

  function spellingEq(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length < 2 || b.length < 2) return false;
    if (a.slice(-1) !== b.slice(-1)) return false;
    var sa = skel(a.slice(0, -1)), sb = skel(b.slice(0, -1));
    if (!sa || sa !== sb) return false;
    return !SPELL_DENY[[a, b].sort().join('|')];
  }

  // שוויון מלא לצורך היישור: כתיב, או הגייה מקובלת מהטבלה (אם יש נקודת חיבור)
  function wordEq(a, b) {
    if (spellingEq(a, b)) return true;
    var P = pron();
    return !!(P && P.pronEq && P.pronEq(a, b).eq);
  }
  // שוויון בין שני טוקנים: כמו wordEq, אבל כללי ההגייה מקבלים גם את הנוסח המנוקד של המילה הצפויה (raw)
  function wordEqTok(e, g, ctx) {
    var P = pron();
    if (spellingEq(e.n, g.n)) {
      // כתיב מלא/חסר מתקבל רק אם זו אותה מילה: לא זוג אסור (הוא/היא), לא מילה אחרת בנוסח, ולא מילה אחרת לפי חתימת התנועות
      return !(P && P.spellingBlocked && e.n !== g.n && P.spellingBlocked(e.n, g.n, e.raw, ctx));
    }
    return !!(P && P.pronEq && P.pronEq(e.n, g.n, e.raw, ctx).eq);
  }

  // מרחק אותיות בין שתי מילים (לצורך "דומה")
  function isSimilar(expected, got) {
    var d = letterDiff(expected, got).dist;
    return d <= Math.max(1, Math.floor(expected.length / 3));
  }
  function subCost(x, y) { return isSimilar(x, y) ? 1 : 2; }

  // השוואה ברמת אות: מחזיר {dist, ops} עם ops מסוג eq/sub/del/ins על האותיות.
  function letterDiff(a, b) {
    var ca = a.split(''), cb = b.split('');
    var r = align(ca, cb);
    return { dist: r.dist, ops: r.ops.map(function (o) {
      return { t: o.t, c: o.ei != null ? ca[o.ei] : cb[o.gi] };
    }) };
  }

  // ---------- השוואה מלאה: טקסט מקורי מול תמלול ----------
  // diffTexts(expectedText, transcriptText, opts)
  //   opts.words: מילים מהמנוע בדפדפן [{w,start,end,conf}] (אם יש, הן מחליפות את טקסט התמלול ומאפשרות "לא ברור")
  //   opts.confThreshold: סף ביטחון ל"לא ברור" (ברירת מחדל UNSURE_CONF)
  // מחזיר:
  //  display: רשימה לפי הסדר: {i, ei, k:'ok'|'miss'|'wrong'|'extra'|'unsure', text, got?, letters?, pron?, lc, el}
  //  stats: ספירות ואחוזים; skips: דילוגות של 3 מילים ומעלה; repeats: חזרות
  function diffTexts(expectedText, transcriptText, opts) {
    opts = opts || {};
    var exp = tokens(expectedText);
    var got = Array.isArray(opts.words) ? tokensFromWords(opts.words) : tokens(transcriptText);
    return diffTokens(exp, got, opts);
  }

  function diffTokens(exp, got0, opts) {
    var thr = opts.confThreshold != null ? opts.confThreshold : UNSURE_CONF;
    var spokenN = got0.length;
    // מילים שחוברו או פוצלו (לדוגמה "קו שני" מול "קושני") מיושרות לפני היישור
    var P = pron();
    var got = (P && P.mergeSplit) ? P.mergeSplit(exp, got0) : got0;
    // היישור עובד על אינדקסים, כדי שכללי ההגייה יקבלו גם את הנוסח המנוקד (raw) של המילה המקורית
    var ctx = { expSet: {} };
    exp.forEach(function (t) { ctx.expSet[t.n] = true; });
    var al = align(exp.map(function (t, k) { return k; }), got.map(function (t, k) { return k; }),
      function (x, y) { return wordEqTok(exp[x], got[y], ctx); },
      function (x, y) { return subCost(exp[x].n, got[y].n); });
    var ops = al.ops;

    var display = [], eqN = 0, subN = 0, delN = 0, insN = 0, unsureN = 0, pronN = 0;
    var letterTotal = 0, letterCorrect = 0;
    exp.forEach(function (t) { letterTotal += t.n.length; });

    function push(item) { item.i = display.length; display.push(item); }

    ops.forEach(function (o) {
      if (o.t === 'eq') {
        var e0 = exp[o.ei], g0 = got[o.gi];
        eqN++; letterCorrect += e0.n.length;
        var viaPron = !!g0.merged || (e0.n !== g0.n && !spellingEq(e0.n, g0.n));
        if (viaPron) pronN++;
        var whyPron;
        if (viaPron && !g0.merged && P && P.pronEq) whyPron = P.pronEq(e0.n, g0.n, e0.raw, ctx).why || undefined;
        push({ k: 'ok', ei: o.ei, gi: o.gi, text: e0.raw, pron: viaPron || undefined, got: viaPron ? g0.raw : undefined, why: whyPron,
               lc: e0.n.length, el: e0.n.length, conf: g0.conf != null ? g0.conf : undefined });
      } else if (o.t === 'sub') {
        var e = exp[o.ei].n, g = got[o.gi];
        var ld = letterDiff(e, g.n);
        var lcSub = Math.max(0, e.length - ld.dist);   // האותיות הנכונות במילה = אורך פחות מספר הפעולות
        var similar = isSimilar(e, g.n);
        var uncertain = g.conf != null && g.conf < thr;
        if (uncertain) {
          // לא ודאי: לא מורידה ציון מלא, ונספרת בנפרד
          unsureN++; letterCorrect += e.length;
          push({ k: 'unsure', ei: o.ei, gi: o.gi, text: exp[o.ei].raw, got: g.raw, similar: similar,
                 letters: similar ? ld.ops : null, conf: Math.round(g.conf * 100) / 100, lc: e.length, el: e.length });
        } else {
          subN++; letterCorrect += lcSub;
          push({ k: 'wrong', ei: o.ei, gi: o.gi, text: exp[o.ei].raw, got: g.raw, similar: similar,
                 letters: similar ? ld.ops : null, lc: lcSub, el: e.length });
        }
      } else if (o.t === 'del') {
        delN++;
        push({ k: 'miss', ei: o.ei, text: exp[o.ei].raw, lc: 0, el: exp[o.ei].n.length });
      } else if (o.t === 'ins') {
        insN++;
        push({ k: 'extra', ei: null, gi: o.gi, text: got[o.gi].raw, lc: 0, el: 0 });
      }
    });

    // דילוגים: רצף של 3 מילים חסרות ומעלה (מילים חסרות שברצף בתוך היישור)
    var skips = [], repeats = [], run = [];
    function flushRun() {
      if (run.length >= 3) skips.push({ fromWord: run[0].idx + 1, words: run.map(function (r) { return r.raw; }).join(' ') });
      run = [];
    }
    ops.forEach(function (o) {
      if (o.t === 'del') run.push({ idx: o.ei, raw: exp[o.ei].raw });
      else flushRun();
    });
    flushRun();

    // חזרות: רצף מילים שנאמרו (ins) וזהה למילים שנאמרו מיד לפניו (עד 5 מילים).
    // למשל "בימי בימי רבי" → "בימי" נאמר פעמיים.
    // סורקים ישירות את רצף התמלול (לא את היישור, שיכול למקם את הכפילות במקום אחר).
    // חזרה = ביטוי באורך kk שמופיע פעמיים ברצף, ואותו זוג רצף לא מופיע כך בטקסט המקורי.
    var gotN = got.map(function (t) { return t.n; });
    var expN = exp.map(function (t) { return t.n; });
    function hasDouble(arr, p, kk) {
      for (var i = 0; i + 2 * kk <= arr.length; i++) {
        var ok = true;
        for (var q = 0; q < kk; q++) if (arr[i + q] !== p[q] || arr[i + kk + q] !== p[q]) { ok = false; break; }
        if (ok) return true;
      }
      return false;
    }
    for (var p = 0; p < gotN.length; p++) {
      var found = false;
      for (var kk = Math.min(5, Math.floor((gotN.length - p) / 2)); kk >= 1 && !found; kk--) {
        var same = true;
        for (var q2 = 0; q2 < kk; q2++) if (gotN[p + q2] !== gotN[p + kk + q2]) { same = false; break; }
        if (!same) continue;
        var phrase = gotN.slice(p, p + kk);
        if (!hasDouble(expN, phrase, kk)) {
          repeats.push({ word: got.slice(p, p + kk).map(function (t) { return t.raw; }).join(' ') });
          p += 2 * kk - 1;   // מדלגים על הכפילות שכבר דווחה
          found = true;
        }
      }
    }

    var wordErrors = delN + subN + insN;          // "לא ברור" לא נספר כשגיאה
    var wordAcc = Math.max(0, 1 - wordErrors / Math.max(1, exp.length));
    var letterAcc = letterTotal ? Math.min(1, letterCorrect / letterTotal) : 0;
    var textScore = Math.round(100 * (0.7 * wordAcc + 0.3 * letterAcc));

    var out = {
      display: display,
      skips: skips,
      repeats: repeats,
      stats: {
        expectedWords: exp.length, spokenWords: spokenN,
        correctWords: eqN, wrongWords: subN, missingWords: delN, extraWords: insN,
        unsureWords: unsureN, pronWords: pronN,
        expectedLetters: letterTotal, correctLetters: letterCorrect,
        wordAccuracy: Math.round(wordAcc * 1000) / 10,
        letterAccuracy: Math.round(letterAcc * 1000) / 10,
        textScore: textScore
      }
    };
    // לדיבוג ולאימות אקוסטי בלבד: המילים שנאמרו אחרי חיבור/פיצול, עם זמנים (gi בכל פריט מצביע לכאן)
    if (opts.debugTokens) out.gotTokens = got.map(function (t) { return { raw: t.raw, n: t.n, start: t.start, end: t.end, conf: t.conf }; });
    return out;
  }

  // ---------- אימות מול הנוסח הצפוי ----------
  // diffVerified(expectedText, freeWords, biasedWords, opts)
  //   freeWords: התמלול החופשי (greedy). biasedWords: התמלול המוטה לנוסח (ראו MTASR, finish({expected})).
  //   מילה שהחופשי סימן (wrong / miss / unsure) נספרת כנכונה, אם המוטה מקבלת אותה ברמת ביטחון גולמי ≥ הסף.
  //   why="אומת מול הקול". התמלול החופשי והמוטה נשמרים (freeDisplay / biasedDisplay / biasedText) לרב.
  //   בלי biasedWords: זהה ל-diffTexts.
  function diffVerified(expectedText, freeWords, biasedWords, opts) {
    opts = opts || {};
    var free = diffTexts(expectedText, '', Object.assign({}, opts, { words: freeWords || [] }));
    if (!biasedWords) return free;
    var bias = diffTexts(expectedText, '', Object.assign({}, opts, { words: biasedWords }));
    var thrV = opts.confThreshold != null ? opts.confThreshold : UNSURE_CONF;
    var byEi = {};
    bias.display.forEach(function (d) { if (d.ei != null) byEi[d.ei] = d; });
    var freeDisplay = free.display.map(function (d) { return Object.assign({}, d); });
    var verified = 0;
    free.display.forEach(function (d) {
      if (d.ei == null || (d.k !== 'wrong' && d.k !== 'miss' && d.k !== 'unsure')) return;
      var b = byEi[d.ei];
      if (!b || b.k !== 'ok') return;
      // גם מילה שההטיה "הכריעה" בה חייבת להיות מעל הסף הגולמי: הטיה לבדה לא מספיקה
      if (b.conf != null && b.conf < thrV) return;
      d.freeK = d.k;
      d.k = 'ok';
      d.verified = true;
      d.why = 'אומת מול הקול';
      d.biasedGot = b.got || b.text;
      d.lc = d.el;
      verified++;
    });
    free.freeDisplay = freeDisplay;
    free.biasedDisplay = bias.display;
    free.biasedText = biasedWords.map(function (w) { return w.w; }).join(' ');
    free.verified = verified;
    // ספירות וציון מחושבים מחדש לפי התצוגה המאומתת (אותה נוסחה כמו ב-diffTokens)
    var c = { ok: 0, wrong: 0, miss: 0, extra: 0, unsure: 0, lc: 0 };
    free.display.forEach(function (d) {
      c[d.k] = (c[d.k] || 0) + 1;
      c.lc += d.lc || 0;
    });
    var expectedWords = free.stats.expectedWords;
    var wordAcc = Math.max(0, 1 - (c.wrong + c.miss + c.extra) / Math.max(1, expectedWords));
    var letterTotal = free.stats.expectedLetters;
    var letterAcc = letterTotal ? Math.min(1, c.lc / letterTotal) : 0;
    free.stats = Object.assign({}, free.stats, {
      correctWords: c.ok, wrongWords: c.wrong, missingWords: c.miss, extraWords: c.extra, unsureWords: c.unsure,
      correctLetters: c.lc, verifiedWords: verified,
      wordAccuracy: Math.round(wordAcc * 1000) / 10, letterAccuracy: Math.round(letterAcc * 1000) / 10,
      textScore: Math.round(100 * (0.7 * wordAcc + 0.3 * letterAcc))
    });
    return free;
  }

  // החלת אישורים של הרב על תוצאה קיימת: מילים שאושרו נחשבות נכונות, והציון מחושב מחדש.
  // res: תוצאה שנשמרה (display, stats, analysis). ov: {approved: [i, ...]} (לפי display[].i).
  // אם יש ov.approved ריק, מחזירים את אותה תוצאה. הערעורים של התלמיד לא נכללים כאן (לא משנים ציון).
  function applyOverrides(res, ov) {
    ov = ov || {};
    var approved = {};
    (ov.approved || []).forEach(function (i) { approved[i] = true; });
    var display = (res.display || []).map(function (d) {
      if (approved[d.i] && (d.k === 'wrong' || d.k === 'unsure' || d.k === 'miss')) {
        // מילה שאושרה נספרת במלואה: כל האותיות שלה נכונות
        return Object.assign({}, d, { k: 'ok', approved: true, got: d.got, lc: d.el != null ? d.el : d.lc });
      }
      return d;
    });
    var base = res.stats || {};
    var c = { ok: 0, wrong: 0, miss: 0, extra: 0, unsure: 0, lc: 0 };
    display.forEach(function (d) {
      if (d.k === 'ok') c.ok++;
      else if (d.k === 'wrong') c.wrong++;
      else if (d.k === 'miss') c.miss++;
      else if (d.k === 'extra') c.extra++;
      else if (d.k === 'unsure') c.unsure++;
      c.lc += d.lc || 0;
    });
    var expectedWords = base.expectedWords || 0;
    var expectedLetters = base.expectedLetters || 0;
    var wordAcc = Math.max(0, 1 - (c.miss + c.wrong + c.extra) / Math.max(1, expectedWords));
    var letterAcc = expectedLetters ? Math.min(1, c.lc / expectedLetters) : 0;
    var textScore = Math.round(100 * (0.7 * wordAcc + 0.3 * letterAcc));
    var stats = Object.assign({}, base, {
      correctWords: c.ok, wrongWords: c.wrong, missingWords: c.miss, extraWords: c.extra, unsureWords: c.unsure,
      correctLetters: c.lc,
      wordAccuracy: Math.round(wordAcc * 1000) / 10,
      letterAccuracy: Math.round(letterAcc * 1000) / 10,
      textScore: textScore
    });
    var sc = scoreAttempt(textScore, res.analysis);
    return Object.assign({}, res, {
      display: display, stats: stats, textScore: textScore,
      overall: sc.overall, paceScore: sc.paceScore, volumeScore: sc.volumeScore,
      approvals: (ov.approved || []).slice()
    });
  }

  // ---------- תזמון מילים (מהמנוע בדפדפן) ----------
  // words: [{w, start, end, conf}] בשניות מתחילת ההקלטה.
  // מחזיר: זמן כולל (מהמילה הראשונה עד האחרונה), זמן דיבור (כולל הפסקות קצרות), הפסקות/היסוסים
  // (רווח של hesitationSec ומעלה בין מילה למילה), וקצב נטו.
  function wordTiming(words, opts) {
    opts = opts || {};
    var hes = opts.hesitationSec || 0.6;
    var ws = (words || []).filter(function (w) { return w && isFinite(w.start) && isFinite(w.end); });
    if (ws.length < 2) return { empty: true, hesitations: [], totalSec: 0, speakingSec: 0, wpmNet: null };
    var first = ws[0].start, last = ws[ws.length - 1].end;
    var total = Math.max(0, last - first);
    var hesitations = [], gapSum = 0;
    for (var i = 1; i < ws.length; i++) {
      var gap = ws[i].start - ws[i - 1].end;
      if (gap >= hes) {
        gapSum += gap;
        hesitations.push({ beforeWord: i, word: ws[i].w, atSec: r1(ws[i].start - first), sec: r1(gap) });
      }
    }
    var speaking = Math.max(0, total - gapSum);
    return {
      empty: false,
      totalSec: r1(total),
      speakingSec: r1(speaking),
      pauseSec: r1(gapSum),
      wpmNet: speaking > 0 ? Math.round(ws.length / (speaking / 60)) : null,
      hesitations: hesitations
    };
  }

  // ---------- ניתוח קול (מסגרות של עוצמה וגובה צליל) ----------
  // מסגרת: {t: שניות, db: עוצמת RMS ב-dBFS, peak: שיא ב-dBFS, f0: הרץ (0 = לא מנוגן)}
  function frameDb(samples) {
    var s = 0, p = 0, i;
    for (i = 0; i < samples.length; i++) {
      var v = samples[i];
      s += v * v;
      var a = Math.abs(v); if (a > p) p = a;
    }
    var rms = Math.sqrt(s / Math.max(1, samples.length));
    return {
      db: rms > 0 ? Math.max(-120, 20 * Math.log10(rms)) : -120,
      peak: p > 0 ? Math.max(-120, 20 * Math.log10(p)) : -120
    };
  }

  // YIN: זיהוי גובה צליל. מחזיר הרץ, או 0 אם אין צליל מנוגן ברור.
  function yinPitch(x, sr, fmin, fmax, thr) {
    thr = thr || 0.15;
    fmin = fmin || 75; fmax = fmax || 400;
    var N = x.length;
    var tauMin = Math.max(2, Math.floor(sr / fmax));
    var tauMax = Math.min(Math.floor(sr / fmin), Math.floor(N / 2));
    if (tauMax - tauMin < 3) return 0;
    var W = N - tauMax;
    var d = new Float64Array(tauMax + 1);
    var tau, j;
    for (tau = 1; tau <= tauMax; tau++) {
      var s = 0;
      for (j = 0; j < W; j++) { var df = x[j] - x[j + tau]; s += df * df; }
      d[tau] = s;
    }
    // הפרש מנורמל (CMND)
    var cm = new Float64Array(tauMax + 1);
    cm[0] = 1;
    var run = 0;
    for (tau = 1; tau <= tauMax; tau++) {
      run += d[tau];
      cm[tau] = run > 0 ? d[tau] * tau / run : 1;
    }
    // המקומי הראשון מתחת לסף
    var best = -1;
    for (tau = tauMin; tau < tauMax; tau++) {
      if (cm[tau] < thr && cm[tau] <= cm[tau + 1]) { best = tau; break; }
    }
    if (best < 0) {
      // אין מתחת לסף: לוקחים את המינימום, רק אם הוא סביר
      var mn = Infinity;
      for (tau = tauMin; tau < tauMax; tau++) if (cm[tau] < mn) { mn = cm[tau]; best = tau; }
      if (mn > 0.5) return 0;
    }
    // אינטרפולציה פרבולית לדיוק
    var t0 = best;
    if (best > tauMin && best < tauMax) {
      var s0 = cm[best - 1], s1 = cm[best], s2 = cm[best + 1];
      var den = 2 * (2 * s1 - s2 - s0);
      if (den !== 0) t0 = best + (s2 - s0) / den;
    }
    return t0 > 0 ? sr / t0 : 0;
  }

  function median(arr) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function pct(arr, p) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
  }
  function mean(arr) { return arr.length ? arr.reduce(function (s, v) { return s + v; }, 0) / arr.length : null; }
  function stdev(arr) {
    if (arr.length < 2) return null;
    var m = mean(arr);
    return Math.sqrt(arr.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / arr.length);
  }
  function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }

  // ניתוח הקלטה שלמה.
  // opts: { silenceDb (ברירת מחדל -42), wordCount, targetWpm (ברירת מחדל 100), longPauseSec (1.2) }
  function analyzeRecording(frames, opts) {
    opts = opts || {};
    var silenceDb = opts.silenceDb != null ? opts.silenceDb : -42;
    var longPause = opts.longPauseSec || 1.2;
    var wordCount = opts.wordCount || 0;
    var targetWpm = opts.targetWpm || 100;
    if (!frames || frames.length < 2) {
      return { empty: true, durationSec: 0, speechSec: 0 };
    }
    var hop = (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1) || 0.05;
    var dur = frames[frames.length - 1].t + hop - frames[0].t;

    var speechIdx = [];
    frames.forEach(function (f, i) { if (f.db > silenceDb) speechIdx.push(i); });
    var speechSec = speechIdx.length * hop;
    var first = speechIdx.length ? speechIdx[0] : null;
    var last = speechIdx.length ? speechIdx[speechIdx.length - 1] : null;

    // הפסקות: רצפי שקט בתוך אזור הדיבור
    var pauses = [];
    if (first != null) {
      var runStart = null;
      for (var i = first; i <= last; i++) {
        var quiet = frames[i].db <= silenceDb;
        if (quiet && runStart == null) runStart = i;
        if (!quiet && runStart != null) {
          pushPause(runStart, i);
          runStart = null;
        }
      }
      if (runStart != null) pushPause(runStart, last + 1);
    }
    function pushPause(a, b) {
      var sec = (b - a) * hop;
      if (sec < longPause) return;
      var startT = frames[a].t - frames[0].t;
      var spanSec = (last - first + 1) * hop;
      var at = spanSec > 0 ? Math.round(wordCount * (startT - first * hop) / spanSec) : 0;
      pauses.push({ atSec: r1(startT), sec: r1(sec), approxWord: Math.max(0, at) });
    }

    // עוצמה בזמן דיבור
    var dbs = speechIdx.map(function (i) { return frames[i].db; });
    var peakDb = Math.max.apply(null, frames.map(function (f) { return f.peak != null ? f.peak : f.db; }));
    var volume = {
      medianDb: r1(median(dbs)),
      p10Db: r1(pct(dbs, 0.1)),
      p90Db: r1(pct(dbs, 0.9)),
      stdDb: r1(stdev(dbs)),
      peakDb: r1(peakDb),
      tooQuiet: dbs.length > 0 && median(dbs) < -33,
      tooLoud: peakDb >= -1,          // שיא שמגיע לתקרה: חיתוך
      unstable: stdev(dbs) != null && stdev(dbs) > 7
    };

    // גובה צליל: רק מסגרות מנוגנות (f0>0) בזמן דיבור
    var f0s = speechIdx.map(function (i) { return frames[i].f0 || 0; }).filter(function (v) { return v > 0; });
    var med = median(f0s);
    var st = f0s.map(function (f) { return 12 * Math.log2(f / med); });
    var tone = {
      medianHz: r1(med),
      rangeSemitones: st.length > 4 ? r1(pct(st, 0.9) - pct(st, 0.1)) : null,
      monotone: st.length > 4 && (pct(st, 0.9) - pct(st, 0.1)) < 2.5
    };

    var wpmNet = speechSec > 0 && wordCount ? wordCount / (speechSec / 60) : null;
    var wpmTotal = dur > 0 && wordCount ? wordCount / (dur / 60) : null;
    var paceRatio = wpmNet ? wpmNet / targetWpm : null;

    // סדרות לגרף (עד ~240 נקודות)
    var stepN = Math.max(1, Math.ceil(frames.length / 240));
    var series = [];
    for (var s = 0; s < frames.length; s += stepN) {
      series.push({ t: r1(frames[s].t - frames[0].t), db: r1(Math.max(-80, frames[s].db)), f0: Math.round(frames[s].f0 || 0) });
    }

    return {
      empty: false,
      durationSec: r1(dur), speechSec: r1(speechSec),
      speechRatio: dur > 0 ? Math.round(100 * speechSec / dur) / 100 : 0,
      wpmNet: wpmNet ? Math.round(wpmNet) : null,
      wpmTotal: wpmTotal ? Math.round(wpmTotal) : null,
      paceRatio: paceRatio != null ? Math.round(paceRatio * 100) / 100 : null,
      targetWpm: targetWpm,
      pauses: pauses,
      longPauseCount: pauses.length,
      volume: volume,
      tone: tone,
      series: series
    };
  }

  // ציון ההגשה. הציון הכללי: 80% דיוק הטקסט, 10% קצב, 10% עוצמה.
  // גובה הצליל וההפסקות מוצגים למורה אבל לא נכללים בציון.
  function scoreAttempt(textScore, analysis) {
    // בלי מילים שזוהו (אין קצב) הקצב נכשל: 0, ולא 100
    var pace = 0;
    if (analysis && analysis.paceRatio != null) {
      var dev = Math.abs(1 - analysis.paceRatio);
      pace = Math.max(0, Math.round(100 - Math.max(0, dev - 0.15) * 200));
    }
    var vol = 100;
    if (analysis && analysis.volume && analysis.volume.medianDb != null) {
      var m = analysis.volume.medianDb;
      var off = m < -30 ? -30 - m : (m > -12 ? m + 12 : 0);
      vol = Math.max(0, Math.round(100 - off * 3));
      if (analysis.volume.tooLoud) vol = Math.max(0, vol - 30);
    }
    var overall = Math.round(0.8 * textScore + 0.1 * pace + 0.1 * vol);
    return { overall: overall, paceScore: pace, volumeScore: vol };
  }

  M.prepText = prepText;
  M.normWord = normWord;
  M.tokens = tokens;
  M.tokensFromWords = tokensFromWords;
  M.align = align;
  M.spellingEq = spellingEq;
  M.isSimilar = isSimilar;
  M.letterDiff = letterDiff;
  M.diffTexts = diffTexts;
  M.diffVerified = diffVerified;
  M.applyOverrides = applyOverrides;
  M.wordTiming = wordTiming;
  M.UNSURE_CONF = UNSURE_CONF;
  M.frameDb = frameDb;
  M.yinPitch = yinPitch;
  M.analyzeRecording = analyzeRecording;
  M.scoreAttempt = scoreAttempt;

  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  else root.MT = Object.assign(root.MT || {}, M);
})(typeof window !== 'undefined' ? window : globalThis);
