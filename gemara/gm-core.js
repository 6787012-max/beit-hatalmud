// gm-core.js — ליבת "מפת הסוגיה": מודל העבודה, חלוקה למילים, בדיקה, תרשים זרימה.
// עבודה (work) = { cuts:[אינדקסי מילה שלפניהם חיתוך], types:{התחלת יחידה:סוג}, levels:{התחלת יחידה:רמה},
//                  notes:{התחלת יחידה:ביאור} (רק בפתרון), opts:{explain,explainEarly} (רק בפתרון) }
// יחידה מזוהה לפי אינדקס המילה הראשונה שלה.
(function () {
  'use strict';
  var GM = window.GM = window.GM || {};
  var C = GM.CONFIG;

  GM.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  // ניקוי טקסט: רווחים כפולים, שורות ותווי כיוון נסתרים. ניקוד וסימני פיסוק נשמרים.
  GM.cleanBody = function (t) {
    return String(t == null ? '' : t).replace(/[‎‏‪-‮ ]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  GM.tokenize = function (body) {
    var c = GM.cleanBody(body);
    return c ? c.split(' ') : [];
  };

  var ORD = ['ראשונה', 'שנייה', 'שלישית', 'רביעית', 'חמישית', 'שישית', 'שביעית', 'שמינית', 'תשיעית', 'עשירית'];
  GM.ordinalF = function (n) { return n >= 1 && n <= 10 ? ORD[n - 1] : 'מספר ' + n; };

  // ---------- מודל העבודה ----------
  GM.emptyWork = function () { return { cuts: [], types: {}, levels: {} }; };

  // מנרמל: חיתוכים תקינים וממוינים, מפתחות רק של התחלות יחידה, רמות חוקיות (<= קודמת+1).
  GM.normWork = function (w, n) {
    w = w || {};
    var seen = {}, cuts = [];
    (w.cuts || []).forEach(function (c) {
      c = Math.round(Number(c));
      if (c >= 1 && c <= n - 1 && !seen[c]) { seen[c] = 1; cuts.push(c); }
    });
    cuts.sort(function (a, b) { return a - b; });
    var starts = [0].concat(cuts), types = {}, levels = {}, notes = {}, prev = -1;
    starts.forEach(function (s) {
      var t = w.types && w.types[s];
      if (t && GM.TYPES[t]) types[s] = t;
      var l = Math.max(0, Math.round(Number(w.levels && w.levels[s]) || 0));
      if (prev < 0) l = 0; else if (l > prev + 1) l = prev + 1;
      levels[s] = l; prev = l;
      var nt = w.notes && w.notes[s];
      if (nt && String(nt).trim()) notes[s] = String(nt).trim().slice(0, C.maxNote);
    });
    var out = { cuts: cuts, types: types, levels: levels };
    if (Object.keys(notes).length) out.notes = notes;
    if (w.opts && typeof w.opts === 'object') {
      out.opts = { explain: w.opts.explain !== false, explainEarly: !!w.opts.explainEarly };
      if (w.opts.credit === 'wd') out.opts.credit = 'wd';   // נוסח מהספרייה המובנית: מציג שורת קרדיט
      if (w.opts.practice === true || w.opts.practice === 'true') out.opts.practice = true;
      if (w.opts.reveal === false) out.opts.reveal = false;   // הרב כיבה את "הצג את התשובות"   // תרגול חופשי: בלי בדיקה ובלי ציון
    }
    return out;
  };

  GM.units = function (words, work) {
    var n = words.length, w = GM.normWork(work, n), starts = [0].concat(w.cuts), out = [];
    starts.forEach(function (s, i) {
      var e = i + 1 < starts.length ? starts[i + 1] : n;
      var ws = words.slice(s, e);
      out.push({ i: i, start: s, end: e, words: ws, text: ws.join(' '), type: w.types[s] || null, level: w.levels[s] || 0, note: (w.notes && w.notes[s]) || '' });
    });
    return out;
  };

  function clone(w) { return JSON.parse(JSON.stringify(w || GM.emptyWork())); }

  // מחזיר עבודה חדשה עם חיתוך מוחלף לפני מילה k
  GM.toggleCut = function (work, k, n) {
    var w = GM.normWork(work, n);
    if (k < 1 || k > n - 1) return w;
    var idx = w.cuts.indexOf(k);
    if (idx >= 0) {
      w.cuts.splice(idx, 1);
      delete w.types[k]; delete w.levels[k]; if (w.notes) delete w.notes[k];
    } else {
      var s = 0; w.cuts.forEach(function (c) { if (c < k) s = c; });
      w.cuts.push(k); w.cuts.sort(function (a, b) { return a - b; });
      w.levels[k] = w.levels[s] || 0;   // היחידה החדשה יורשת רמה, לא סוג
    }
    return GM.normWork(w, n);
  };
  GM.setType = function (work, start, type, n) {
    var w = clone(work); w.types = w.types || {};
    if (type) w.types[start] = type; else delete w.types[start];
    return GM.normWork(w, n);
  };
  GM.setLevel = function (work, start, level, n) {
    var w = clone(work); w.levels = w.levels || {}; w.levels[start] = level;
    return GM.normWork(w, n);
  };
  GM.setNote = function (work, start, text, n) {
    var w = clone(work); w.notes = w.notes || {};
    if (text && String(text).trim()) w.notes[start] = String(text).slice(0, C.maxNote); else delete w.notes[start];
    return GM.normWork(w, n);
  };

  // ---------- ניקוד וטעמים ----------
  // מסיר ניקוד וטעמים בלבד (שומר מקף ־, פסק ׀, סוף פסוק ׃ ואותיות), כך שמספר ומיקום המילים לא משתנים.
  var NIKUD_STRIP = /[\u0591-\u05AF\u05B0-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;
  GM.stripNikud = function (w) {
    var r = String(w).replace(NIKUD_STRIP, '');
    return r || String(w);      // מילה שכולה סימנים נשארת כמות שהיא
  };
  GM.hasNikud = function (words) {
    for (var i = 0; i < words.length; i++) { NIKUD_STRIP.lastIndex = 0; if (NIKUD_STRIP.test(words[i])) { NIKUD_STRIP.lastIndex = 0; return true; } }
    return false;
  };

  // מספר עברי לדפים (33 = לג, 40 = מ); תווית עמוד: לג ע"ב
  GM.hebNum = function (n) {
    var ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
    if (n === 15) return 'טו'; if (n === 16) return 'טז';
    var h = ['', 'ק', 'ר', 'ש', 'ת'][Math.floor(n / 100) % 5] || '';
    return h + tens[Math.floor(n / 10) % 10] + ones[n % 10];
  };
  GM.pageLabel = function (daf, amud) { return GM.hebNum(daf) + ' ע"' + (amud === 'a' ? 'א' : 'ב'); };

  // תרגול חופשי: הרב סימן שאין פתרון לבדיקה, התלמיד עושה ושולח לרב
  GM.isPractice = function (answer) { return !!(answer && answer.opts && (answer.opts.practice === true || answer.opts.practice === 'true')); };

  // פתרון שלם: לפחות שתי יחידות ולכל יחידה סוג. רק פתרון שלם מאפשר להפעיל את הסוגיה.
  GM.isComplete = function (answer, body) {
    if (!answer || !answer.types) return false;
    var words = GM.tokenize(body);
    if (words.length < 2) return false;
    var us = GM.units(words, answer);
    return us.length >= 2 && us.every(function (u) { return !!u.type; });
  };

  // ---------- רמזי מילות מפתח ----------
  var NIKUD = /[֑-ׇ]/g;
  function normTok(t) { return String(t).replace(NIKUD, '').replace(/[^א-ת]/g, ''); }
  GM.hintMask = function (words, phrases) {
    var mask = new Array(words.length).fill(false);
    var toks = words.map(normTok);
    (phrases || []).forEach(function (p) {
      var pt = p.split(/\s+/).map(normTok).filter(Boolean);
      if (!pt.length) return;
      for (var i = 0; i + pt.length <= toks.length; i++) {
        var ok = true;
        for (var j = 0; j < pt.length; j++) if (toks[i + j] !== pt[j]) { ok = false; break; }
        if (ok) for (var k = 0; k < pt.length; k++) mask[i + k] = true;
      }
    });
    return mask;
  };

  // ---------- בדיקה מול הפתרון ----------
  GM.starsFor = function (score) {
    var t = C.starThresholds;
    return score >= t[2] ? 3 : score >= t[1] ? 2 : score >= t[0] ? 1 : 0;
  };

  function overlap(a, b) { return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)); }

  // מחזיר: split/type/link, בכל אחד score (0-100) ורשימת "bad" של אינדקסי יחידות של התלמיד.
  GM.check = function (answer, work, n) {
    var A = GM.normWork(answer, n), W = GM.normWork(work, n);
    var words = new Array(n).fill('');
    var au = GM.units(words, A), wu = GM.units(words, W);

    // 1) חילוק: התאמה חד-חד-ערכית של חיתוכים, סטייה עד tolerance
    var used = {}, matched = 0, missing = [];
    A.cuts.forEach(function (ac) {
      var best = null;
      W.cuts.forEach(function (wc) {
        if (used[wc]) return;
        var d = Math.abs(wc - ac);
        if (d <= C.tolerance && (best === null || d < Math.abs(best - ac))) best = wc;
      });
      if (best === null) missing.push(ac); else { used[best] = true; matched++; }
    });
    var extra = W.cuts.filter(function (c) { return !used[c]; });
    var den = W.cuts.length + A.cuts.length;
    var splitScore = den ? Math.round(2 * matched / den * 100) : 100;
    var splitBad = {};
    extra.forEach(function (c) { wu.forEach(function (u) { if (u.start === c) splitBad[u.i] = 1; }); });
    missing.forEach(function (c) { wu.forEach(function (u) { if (c > u.start && c < u.end) splitBad[u.i] = 1; }); });
    // חיתוך חסר בדיוק בגבול יחידה שלא קיים אצל התלמיד (למשל הוא חתך רחוק): מסמנים את היחידה שמכילה אותו
    missing.forEach(function (c) { wu.forEach(function (u) { if (c >= u.start && c < u.end) splitBad[u.i] = 1; }); });

    // 2+3) אפיון וקישור: לכל יחידה של הפתרון — יחידת התלמיד החופפת לה ביותר
    var typeOk = 0, levelOk = 0, typeBad = {}, levelBad = {};
    au.forEach(function (a) {
      var best = null, bo = -1;
      wu.forEach(function (u) { var o = overlap(a, u); if (o > bo) { bo = o; best = u; } });
      if (!best) return;
      if (best.type && best.type === a.type) typeOk++; else typeBad[best.i] = 1;
      if (best.level === a.level) levelOk++; else levelBad[best.i] = 1;
    });
    var typeScore = au.length ? Math.round(typeOk / au.length * 100) : 100;
    var linkScore = au.length ? Math.round(levelOk / au.length * 100) : 100;
    function keys(o) { return Object.keys(o).map(Number).sort(function (a, b) { return a - b; }); }
    return {
      split: { score: splitScore, extra: extra, missing: missing, bad: keys(splitBad) },
      type: { score: typeScore, bad: keys(typeBad) },
      link: { score: linkScore, bad: keys(levelBad) }
    };
  };

  // ---------- תרשים זרימה (SVG בקוד, בלי תמונות) ----------
  GM.shapePath = function (shape, x, y, w, h) {
    var R = x + w, B = y + h, cx = x + w / 2, cy = y + h / 2;
    function poly(p) { return 'M' + p.map(function (q) { return (Math.round(q[0] * 10) / 10) + ' ' + (Math.round(q[1] * 10) / 10); }).join('L') + 'Z'; }
    var d;
    switch (shape) {
      case 'pill': d = h / 2;
        return 'M' + (x + d) + ' ' + y + 'H' + (R - d) + 'A' + d + ' ' + d + ' 0 0 1 ' + (R - d) + ' ' + B + 'H' + (x + d) + 'A' + d + ' ' + d + ' 0 0 1 ' + (x + d) + ' ' + y + 'Z';
      case 'ellipse':
        return 'M' + x + ' ' + cy + 'A' + w / 2 + ' ' + h / 2 + ' 0 1 1 ' + R + ' ' + cy + 'A' + w / 2 + ' ' + h / 2 + ' 0 1 1 ' + x + ' ' + cy + 'Z';
      case 'hex': d = Math.min(14, w / 4); return poly([[x + d, y], [R - d, y], [R, cy], [R - d, B], [x + d, B], [x, cy]]);
      case 'oct': d = Math.min(12, h / 3); return poly([[x + d, y], [R - d, y], [R, y + d], [R, B - d], [R - d, B], [x + d, B], [x, B - d], [x, y + d]]);
      case 'para': d = Math.min(12, w / 5); return poly([[x + d, y], [R, y], [R - d, B], [x, B]]);
      case 'chev': d = Math.min(14, w / 4); return poly([[R, y], [x + d, y], [x, cy], [x + d, B], [R, B]]);
      case 'cut': d = Math.min(12, h / 3); return poly([[x + d, y], [R - d, y], [R, y + d], [R, B], [x, B], [x, y + d]]);
      case 'rect': return poly([[x, y], [R, y], [R, B], [x, B]]);
      default: d = Math.min(8, h / 3); // round, dbl
        return 'M' + (x + d) + ' ' + y + 'H' + (R - d) + 'Q' + R + ' ' + y + ' ' + R + ' ' + (y + d) + 'V' + (B - d) + 'Q' + R + ' ' + B + ' ' + (R - d) + ' ' + B + 'H' + (x + d) + 'Q' + x + ' ' + B + ' ' + x + ' ' + (B - d) + 'V' + (y + d) + 'Q' + x + ' ' + y + ' ' + (x + d) + ' ' + y + 'Z';
    }
  };

  // אייקון קטן (SVG) של הצורה, לצ'יפים ולכרטיסים
  GM.typeIcon = function (typeId) {
    var t = GM.TYPES[typeId]; if (!t) return '';
    var inner = t.shape === 'dbl' ? '<path d="' + GM.shapePath('round', 4, 3.5, 14, 9) + '" fill="none" stroke="currentColor" stroke-width="1"/>' : '';
    return '<svg class="gm-ico" viewBox="0 0 22 16" width="22" height="16" aria-hidden="true"><path d="' + GM.shapePath(t.shape, 1, 1, 20, 14) + '" fill="currentColor" fill-opacity=".28" stroke="currentColor" stroke-width="1.6"/>' + inner + '</svg>';
  };

  GM.starSvg = function (on) {
    return '<svg class="gm-star' + (on ? ' on' : '') + '" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2l3.1 6.9 7.5.8-5.6 5.1 1.6 7.4L12 18.3 5.4 22.2l1.6-7.4L1.4 9.7l7.5-.8z"/></svg>';
  };

  // בונה מחרוזת SVG של עץ אנכי. units = תוצאת GM.units. o.sel = התחלת היחידה הנבחרת.
  // מחברים אורתוגונליים (קו אנכי, אופקי, אנכי) עם פינות מעוגלות; כל צומת מסומן data-u ומגיב ללחיצה (data-act="node").
  // מפרק טקסט לשורות של עד max תווים, בלי לחתוך מילה. מעבר ל-maxLines: שורה אחרונה נגמרת ב-"…" במילה שלמה.
  GM.wrapLines = function (text, max, maxLines) {
    var lines = [], cur = '';
    String(text).split(' ').forEach(function (w) {
      if (!w) return;
      var cand = cur ? cur + ' ' + w : w;
      if (cand.length <= max || !cur) cur = cand; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    if (lines.length <= maxLines) return { lines: lines, cut: false };
    var kept = lines.slice(0, maxLines), tail = kept[maxLines - 1];
    while (tail.length + 1 > max && tail.indexOf(' ') >= 0) tail = tail.slice(0, tail.lastIndexOf(' '));
    kept[maxLines - 1] = tail + '…';
    return { lines: kept, cut: true };
  };

  // בונה מחרוזת SVG של עץ אנכי. units = תוצאת GM.units. o.sel = התחלת היחידה הנבחרת.
  // כל צומת מוזז בעזרת style transform (כדי לאנימציה בשלב 3). הטקסט עטוף עד 3 שורות; המלא ב-<title>.
  // קשת שבשרשרת ההורים של הנבחר מקבלת class gm-edge-on.
  GM.buildChart = function (units, o) {
    o = o || {};
    var n = units.length;
    if (!n) return '<div class="gm-chart-empty">התרשים יופיע כאן אחרי שתחלקו את הטקסט.</div>';
    var NW = 176, NH = 92, GX = 16, GY = 40, PAD = 12, MAXC = 20, MAXL = 3;
    var parent = [], kids = [], last = {};
    units.forEach(function (u, i) {
      var L = u.level;
      parent[i] = (L > 0 && last[L - 1] !== undefined) ? last[L - 1] : -1;
      last[L] = i; kids[i] = [];
    });
    units.forEach(function (u, i) { if (parent[i] >= 0) kids[parent[i]].push(i); });
    var xs = [], leaf = 0, maxD = 0;
    function place(i, d) {
      if (d > maxD) maxD = d;
      if (!kids[i].length) { xs[i] = leaf * (NW + GX) + NW / 2; leaf++; }
      else {
        kids[i].forEach(function (k) { place(k, d + 1); });
        xs[i] = (xs[kids[i][0]] + xs[kids[i][kids[i].length - 1]]) / 2;   // הורה ממורכז מעל ילדיו
      }
    }
    units.forEach(function (u, i) { if (parent[i] < 0) place(i, 0); });
    var W = leaf * (NW + GX) - GX + PAD * 2, H = (maxD + 1) * (NH + GY) - GY + PAD * 2;
    var X = function (i) { return W - PAD - xs[i]; };    // תצוגת RTL: הראשון מימין
    var Y = function (i) { return PAD + units[i].level * (NH + GY); };
    var si = -1;
    if (o.sel != null) units.forEach(function (u, i) { if (o.sel >= u.start && o.sel < u.end) si = i; });
    var onPath = {};
    for (var j = si; j >= 0; j = parent[j]) onPath[j] = 1;
    function r1(v) { return Math.round(v * 10) / 10; }
    var edges = '', nodes = '';
    units.forEach(function (u, i) {
      if (parent[i] < 0) return;
      var p = parent[i], x1 = X(p), y1 = Y(p) + NH, x2 = X(i), y2 = Y(i), m = y2 - GY / 2, d;
      if (Math.abs(x1 - x2) < 1) d = 'M' + r1(x1) + ' ' + r1(y1) + 'V' + r1(y2);
      else {
        var sg = x2 > x1 ? 1 : -1, r = Math.min(10, Math.abs(x2 - x1) / 2, GY / 4);
        d = 'M' + r1(x1) + ' ' + r1(y1) + 'V' + r1(m - r) + 'Q' + r1(x1) + ' ' + r1(m) + ' ' + r1(x1 + sg * r) + ' ' + r1(m) +
          'H' + r1(x2 - sg * r) + 'Q' + r1(x2) + ' ' + r1(m) + ' ' + r1(x2) + ' ' + r1(m + r) + 'V' + r1(y2);
      }
      edges += '<path class="gm-edge' + (onPath[i] ? ' gm-edge-on' : '') + '" d="' + d + '"/>';
    });
    units.forEach(function (u, i) {
      var t = u.type ? GM.TYPES[u.type] : null, x0 = X(i) - NW / 2, y0 = Y(i);
      var shape = t ? t.shape : 'round';
      var full = u.words.map(GM.stripNikud).join(' ');   // התרשים בלי ניקוד: גופן הממשק לא מציג אותו יפה
      var wl = GM.wrapLines(full, MAXC, MAXL);
      var small = wl.lines.some(function (l) { return l.length > MAXC; });
      var txt = wl.lines.map(function (l, k) { return '<tspan x="' + (NW / 2) + '" y="' + (46 + k * 19) + '">' + GM.esc(l) + '</tspan>'; }).join('');
      var style = ' style="' + (t ? '--c:' + t.color + ';--tc:' + t.ink + ';' : '') + 'transform:translate(' + r1(x0) + 'px,' + r1(y0) + 'px)"';
      var isSel = o.sel != null && o.sel >= u.start && o.sel < u.end;
      var cx = NW - 4, cy = 4;
      nodes += '<g class="gm-node' + (t ? '' : ' gm-node-empty') + (isSel ? ' gm-sel' : '') + '"' + style + ' data-u="' + i + '" data-act="node" data-s="' + u.start + '" role="button" tabindex="0" aria-label="יחידה ' + (i + 1) + (t ? ', ' + GM.esc(t.name) : '') + ': לחיצה מציגה אותה בטקסט">' +
        '<title>' + GM.esc((t ? t.name + ': ' : '') + full) + '</title>' +
        '<path class="gm-node-shape" d="' + GM.shapePath(shape, 0, 0, NW, NH) + '"/>' +
        (t && t.shape === 'dbl' ? '<path class="gm-node-in" d="' + GM.shapePath('round', 5, 5, NW - 10, NH - 10) + '"/>' : '') +
        '<text class="gm-node-type" x="' + (NW / 2) + '" y="24" text-anchor="middle" direction="rtl">' + GM.esc(t ? t.name : 'לא סומן') + '</text>' +
        '<text class="gm-node-txt' + (small ? ' gm-small' : '') + '" text-anchor="middle" direction="rtl">' + txt + '</text>' +
        '<circle class="gm-node-bg" cx="' + cx + '" cy="' + cy + '" r="11"/><text class="gm-node-num" x="' + cx + '" y="' + (cy + 3.5) + '" text-anchor="middle">' + (i + 1) + '</text></g>';
    });
    return '<svg class="gm-chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" data-w="' + W + '" data-h="' + H + '" role="group" aria-label="תרשים זרימה של הסוגיה">' + edges + nodes + '</svg>';
  };

  // כרטיסים (שלבים 1-2): רשת עוטפת של היחידות, כל כרטיס עם מספר וטקסט מקוצר. בשלב 2 כפתור לבחירה.
  GM.cardsHtml = function (units, o) {
    o = o || {};
    return '<div class="gm-cards" role="list" aria-label="היחידות">' + units.map(function (u, i) {
      var t = u.type ? GM.TYPES[u.type] : null;
      var full = u.words.map(GM.stripNikud).join(' ');
      var short = GM.wrapLines(full, 34, 2).lines.join(' ');
      var sel = o.sel != null && o.sel >= u.start && o.sel < u.end;
      var cls = 'gm-card' + (t ? ' typed' : '') + (sel ? ' gm-sel' : '');
      var attrs = ' title="' + GM.esc((t ? t.name + ': ' : '') + full) + '"' + (t ? ' style="--c:' + t.color + '"' : '');
      var inner = '<span class="gm-card-n">' + (i + 1) + '</span><span class="gm-card-t">' + GM.esc(short) + '</span>';
      if (o.step === 2) {
        return '<button type="button" class="' + cls + '" role="listitem" data-act="sel" data-s="' + u.start + '" aria-label="יחידה ' + (i + 1) + (t ? ', ' + GM.esc(t.name) : ', עוד לא סומנה') + '"' + attrs + '>' + inner + '</button>';
      }
      return '<div class="' + cls + '" role="listitem"' + attrs + '>' + inner + '</div>';
    }).join('') + '</div>';
  };

  // חגיגה קלה: קונפטי צבעוני מ-CSS בלבד (בלי דמויות ובלי צלילים)
  GM.confetti = function (host) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var box = document.createElement('div');
    box.className = 'gm-confetti'; box.setAttribute('aria-hidden', 'true');
    var cols = Object.keys(GM.TYPES).map(function (k) { return GM.TYPES[k].color; });
    var html = '';
    for (var i = 0; i < 70; i++) {
      html += '<i style="left:' + Math.round(Math.random() * 100) + '%;background:' + cols[i % cols.length] +
        ';animation-delay:' + (Math.random() * 0.8).toFixed(2) + 's;animation-duration:' + (2 + Math.random() * 1.8).toFixed(2) +
        's;transform:rotate(' + Math.round(Math.random() * 360) + 'deg)"></i>';
    }
    box.innerHTML = html;
    (host || document.body).appendChild(box);
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 4500);
  };

  // הדפסה מתוך iframe נסתר (בלי חלון קופץ). נסגר לבד.
  GM.printHtml = function (html) {
    var f = document.createElement('iframe');
    f.className = 'gm-print-frame'; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0;visibility:hidden';
    document.body.appendChild(f);
    var d = f.contentWindow.document; d.open(); d.write(html); d.close();
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (_) {} }, 150);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 120000);
    return f;
  };

  // קוד משימה אקראי בן 6 ספרות (לא מתחיל ב-0)
  GM.randomCode = function () {
    var a = new Uint32Array(1);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return String(100000 + (a[0] % 900000));
  };
})();
