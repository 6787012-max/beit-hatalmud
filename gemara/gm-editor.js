// gm-editor.js — העורך המשותף של "מפת הסוגיה" (תלמיד ורב): חילוק → אפיון → קישור → בדיקה, בתצוגת "דף גמרא".
// role: 'student' (עם בדיקה מול הפתרון, או תרגול חופשי בלי בדיקה) | 'author' (הרב בונה פתרון; שלב 4 = ביאורים).
// שימוש: var ed = new GM.Editor(rootEl, { sugya, role, work, storageKey, onSubmit, onChange })
(function () {
  'use strict';
  var GM = window.GM, T = GM.TYPES, C = GM.CONFIG, esc = GM.esc;

  // פס הקיצורים שמתחת לדף, לכל שלב (בשפה פשוטה, לתלמיד). נשאר במקום עד שמסתירים אותו.
  var KEYS = {
    1: 'רווח = חיתוך · ← → = בין מילים · Enter = בדוק או המשך',
    2: '1-9 ו-0 = סוג · Tab = הקטע הבא · Enter = בדוק או המשך',
    3: '0-5 = רמה · Tab = הקטע הבא · Enter = בדוק או המשך'
  };

  // בדיקה אם הפוקוס בשדה הקלדה (אז קיצורים לא נלכדים)
  function isTyping(t) { return !!(t && t.matches && t.matches('textarea,input,select')); }

  // ---------- תרשים: התאמה לרוחב, זום והזזה ----------
  // מתאים לרוחב המכל, אבל לא פחות מ-60% מהגודל המקורי (מתחתיו גוללים). z = כפל נוסף מגודל התרשים שבחר התלמיד.
  // במחשב: מתאימים גם לרוחב וגם לגובה (כל הצמתים נכנסים בלי חיתוך). בנייד: מינימום 60% כמו קודם.
  GM.fitChart = function (wrap, z) {
    var svg = wrap.querySelector('svg.gm-chart'); if (!svg) return;
    var W = +svg.getAttribute('data-w') || 1, H = +svg.getAttribute('data-h') || 1;
    var cw = Math.max(0, wrap.clientWidth - 12);
    var desk = !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches);
    var fh = desk ? Math.max(0, wrap.clientHeight - 12) / H : Infinity;
    var fit = Math.max(desk ? 0.05 : 0.6, Math.min(1, cw / W, fh));
    var w = Math.round(W * fit * (z || 1));
    svg.style.display = 'block';
    svg.style.width = w + 'px';
    svg.style.height = 'auto';
    svg.style.marginLeft = w < cw ? Math.round((cw - w) / 2) + 'px' : '0';
  };
  // קנה המידה שההתאמה נותנת (בלי זום של המשתמש), כדי להחליט אם העץ קריא או שעוברים לרשימה
  GM.fitScale = function (wrap) {
    var svg = wrap.querySelector('svg.gm-chart'); if (!svg) return 1;
    var W = +svg.getAttribute('data-w') || 1, H = +svg.getAttribute('data-h') || 1;
    var cw = Math.max(0, wrap.clientWidth - 12);
    var desk = !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches);
    var fh = desk ? Math.max(0, wrap.clientHeight - 12) / H : Infinity;
    return Math.min(1, cw / W, fh);
  };
  // רשימה מדורגת (במקום העץ כשהוא קטן מדי): כל יחידה שורה משלה, מוזזת לפי הרמה, עם קווי חיבור מההורים
  GM.listTreeHtml = function (units, o) {
    o = o || {};
    var anc = [], rows = '';
    units.forEach(function (u, i) {
      var t = u.type ? T[u.type] : null, L = u.level, g = '';
      for (var l = 0; l < L; l++) {
        var last = l === L - 1;
        g += '<i class="gm-lt-g' + (last ? ' gm-lt-elbow' : '') + '" style="--g:' + (anc[l] || 'var(--muted)') + '"></i>';
      }
      anc[L] = t ? t.color : 'var(--muted)'; anc.length = L + 1;
      var sel = o.sel != null && o.sel >= u.start && o.sel < u.end;
      var full = u.words.map(GM.stripNikud).join(' ');
      rows += '<div class="gm-lt-row" data-u="' + i + '"><div class="gm-lt-guides" aria-hidden="true">' + g + '</div>' +
        '<button type="button" class="gm-lt' + (t ? ' typed' : ' gm-lt-empty') + (sel ? ' gm-sel' : '') + '" data-u="' + i + '" data-act="node" data-s="' + u.start + '"' +
        (t ? ' style="--c:' + t.color + '"' : '') + ' title="' + esc((t ? t.name + ': ' : '') + full) + '" aria-label="יחידה ' + (i + 1) + (t ? ', ' + esc(t.name) : ', עוד לא סומנה') + ', רמה ' + L + '. לחיצה מציגה אותה בטקסט">' +
        '<i class="gm-lt-n" aria-hidden="true">' + (i + 1) + '</i><span class="gm-lt-type">' + esc(t ? t.name : 'לא סומן') + '</span>' +
        '<span class="gm-lt-txt">' + esc(full) + '</span></button></div>';
    });
    return '<div class="gm-lt-list">' + rows + '</div>';
  };
  // זום סביב נקודה (ax, ay במסך המכל), כדי שהתוכן שמתחת לאצבע או לעכבר יישאר במקומו. מחזיר את הזום המותר.
  GM.setChartZoom = function (wrap, z, ax, ay) {
    z = Math.max(0.5, Math.min(3, z));
    var svg = wrap.querySelector('svg.gm-chart'); if (!svg) return z;
    var oldW = svg.getBoundingClientRect().width || 1;
    GM.fitChart(wrap, z);
    var r = (svg.getBoundingClientRect().width || 1) / oldW;
    if (ax == null) { ax = wrap.clientWidth / 2; ay = wrap.clientHeight / 2; }
    wrap.scrollLeft = (wrap.scrollLeft + ax) * r - ax;
    wrap.scrollTop = (wrap.scrollTop + ay) * r - ay;
    return z;
  };
  // הזזה בגרירה (עכבר, עט או אצבע), צביטה בשתי אצבעות, ו-Ctrl+גלגלת לזום. לחיצה אחרי גרירה לא נחשבת.
  GM.bindPan = function (wrap, getZ, setZ) {
    var pts = {}, moved = false, pinch = null;
    function count() { return Object.keys(pts).length; }
    function dist() { var ks = Object.keys(pts); if (ks.length < 2) return 0; var a = pts[ks[0]], b = pts[ks[1]]; return Math.hypot(a.x - b.x, a.y - b.y); }
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
      moved = false; wrap._moved = false;
      if (count() === 2 && setZ) { pinch = { d: dist() || 1, z: getZ() }; moved = true; wrap._moved = true; }
    });
    wrap.addEventListener('pointermove', function (e) {
      var p = pts[e.pointerId]; if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (!moved) {
        if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 6) return;
        moved = true; wrap._moved = true;
        try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
      }
      if (count() >= 2 && pinch) {
        var ks = Object.keys(pts), a = pts[ks[0]], b = pts[ks[1]], rect = wrap.getBoundingClientRect();
        setZ(pinch.z * dist() / pinch.d, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
        return;
      }
      if (count() === 1) { wrap.scrollLeft -= dx; wrap.scrollTop -= dy; }
    });
    function up(e) { delete pts[e.pointerId]; if (count() < 2) pinch = null; }
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    // אחרי גרירה לא מפעילים צומת בטעות
    wrap.addEventListener('click', function (e) { if (wrap._moved) { wrap._moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
    if (setZ) wrap.addEventListener('wheel', function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      var rect = wrap.getBoundingClientRect();
      setZ(getZ() * Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
  };
  // שינוי רמה: הצמתים זזים ממיקומם הקודם למקום החדש ב-200ms (בלי קפיצה)
  GM.animateNodes = function (wrap, old) {
    wrap.querySelectorAll('.gm-node').forEach(function (g) {
      var o = old[g.getAttribute('data-s')]; if (!o) return;
      var m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(g.style.transform || ''); if (!m) return;
      var nx = +m[1], ny = +m[2];
      if (Math.abs(nx - o[0]) < 0.5 && Math.abs(ny - o[1]) < 0.5) return;
      g.style.transition = 'none';
      g.style.transform = 'translate(' + o[0] + 'px,' + o[1] + 'px)';
      void g.getBoundingClientRect();
      g.style.transition = '';
      g.style.transform = 'translate(' + nx + 'px,' + ny + 'px)';
    });
  };

  // ---------- חלון קטן (עזרה / אישור / ביאור) ----------
  GM.modal = function (o) {
    return new Promise(function (resolve) {
      var prev = document.activeElement;
      var ov = document.createElement('div');
      ov.className = 'gm-modal-ov';
      var btns = (o.buttons || [{ t: 'סגור', v: true, primary: true }]).map(function (b, i) {
        return '<button type="button" class="gm-btn' + (b.primary ? ' gm-btn-primary' : '') + '" data-i="' + i + '">' + esc(b.t) + '</button>';
      }).join('');
      ov.innerHTML = '<div class="gm-modal ' + (o.cls || '') + '" role="dialog" aria-modal="true" aria-label="' + esc(o.title || '') + '" dir="rtl">' +
        '<h3>' + esc(o.title || '') + '</h3><div class="gm-modal-body">' + (o.html || '') + '</div><div class="gm-modal-btns">' + btns + '</div></div>';
      document.body.appendChild(ov);
      function done(v) { document.removeEventListener('keydown', onKey, true); if (ov.parentNode) ov.parentNode.removeChild(ov); if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch (_) {} resolve(v); }
      function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); done(null); } }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-i]');
        if (b) done((o.buttons || [{ v: true }])[+b.getAttribute('data-i')].v);
        else if (e.target === ov) done(null);
      });
      var f = ov.querySelector('.gm-btn-primary') || ov.querySelector('button'); if (f) f.focus();
    });
  };

  // ---------- רכיבי תצוגה משותפים (גם למסך תוצאות של הרב) ----------
  // תווית סוג קטנה בתחילת יחידה: צורה + שם, כמו אינדקס עילי
  GM.tagHtml = function (t) {
    return '<span class="gm-tag" style="--c:' + t.color + '">' + GM.typeIcon(t.id) + '<b>' + esc(t.name) + '</b></span>';
  };
  // כותרת הדף: מסכת · דף ועמוד (מתוך source), ופרק אם קיים
  GM.pageHeadHtml = function (sugya) {
    var src = String((sugya && sugya.source) || '').trim() || String((sugya && sugya.title) || '').trim();
    var m = src.match(/^(.+?)\s+([א-ת]{1,4}\s+ע["״][אב](?:\s*[-–]\s*[א-ת]{1,4}\s+ע["״][אב])?)\s*$/);
    var parts = m ? [m[1], sugya.chapter || '', m[2]] : [src, sugya && sugya.chapter || ''];
    parts = parts.filter(Boolean);
    return '<header class="gm-sheet-head">' + parts.map(function (x, i) { return i === 0 ? '<b>' + esc(x) + '</b>' : esc(x); }).join(' · ') + '</header>';
  };
  // מדרגות: כל יחידה בשורה משלה, מוזחת לפי רמה, עם קו אנכי בצבע הסוג של כל אב. o = {sel, flags, controls}
  GM.stairsHtml = function (units, o) {
    o = o || {};
    var flags = o.flags || {}, anc = [], rows = '';
    units.forEach(function (u, i) {
      var t = u.type ? T[u.type] : null, L = u.level, g = '';
      for (var l = 0; l < L; l++) g += '<i style="--g:' + (anc[l] || 'var(--muted)') + '"></i>';
      anc[L] = t ? t.color : 'var(--muted)'; anc.length = L + 1;
      var sel = o.sel != null && o.sel >= u.start && o.sel < u.end;
      var cls = 'gm-u' + (t ? ' typed' : (i % 2 ? ' gm-u-b' : ' gm-u-a')) + (flags[u.i] ? ' gm-bad' : '') + (sel ? ' gm-sel' : '');
      var at = ' data-start="' + u.start + '"';
      if (o.controls) at += ' data-act="sel" data-s="' + u.start + '" role="button" tabindex="' + (sel ? 0 : -1) + '" aria-label="יחידה ' + (i + 1) + (t ? ', ' + esc(t.name) : ', עוד לא סומנה') + ', רמה ' + L + '"';
      var ctl = '';
      if (o.controls) {
        var canOut = i > 0 && L > 0, canIn = i > 0 && L < units[i - 1].level + 1;
        ctl = '<span class="gm-r3ctl">' +
          '<button type="button" class="gm-lvl" data-act="lvl" data-d="-1" data-s="' + u.start + '"' + (canOut ? '' : ' disabled') + ' aria-label="הזז החוצה, רמה ' + (L - 1) + ' (יחידה ' + (i + 1) + ')" title="החוצה"><i class="bi bi-chevron-right"></i></button>' +
          '<button type="button" class="gm-lvl" data-act="lvl" data-d="1" data-s="' + u.start + '"' + (canIn ? '' : ' disabled') + ' aria-label="הזז פנימה, רמה ' + (L + 1) + ' (יחידה ' + (i + 1) + ')" title="פנימה"><i class="bi bi-chevron-left"></i></button>' +
          '<span class="gm-grip" title="גרירה ימינה ושמאלה" aria-hidden="true"><i class="bi bi-arrow-left-right"></i></span></span>';
      }
      rows += '<div class="gm-row3' + (sel ? ' gm-sel' : '') + '" data-u="' + u.i + '" data-start="' + u.start + '"><span class="gm-guides" aria-hidden="true">' + g + '</span>' +
        '<div class="gm-r3main"><div class="gm-r3txt"><span class="' + cls + '"' + at + (t ? ' style="--c:' + t.color + '"' : '') + ' data-u="' + u.i + '"><i class="gm-un" aria-hidden="true">' + (u.i + 1) + '</i>' + (t ? GM.tagHtml(t) : '') + esc(u.text) + '</span></div>' + ctl + '</div></div>';
    });
    return '<div class="gm-stairs" style="--ind:' + C.levelIndentPx + '">' + rows + '</div>';
  };

  function Editor(root, opt) {
    this.root = root; this.o = opt || {};
    var s = this.sugya = this.o.sugya;
    this.role = this.o.role || 'student';
    this.words = GM.tokenize(s.body); this.n = this.words.length;
    this.mode = s.mode === 'full' ? 'full' : 'simple';
    this.typeIds = GM.MODES[this.mode].ids;
    this.answer = (this.role === 'student' && s.answer) ? GM.normWork(s.answer, this.n) : null;
    this.practice = this.role === 'student' && GM.isPractice(s.answer);   // תרגול חופשי: בלי בדיקה ובלי ציון
    this.hintMask = s.show_hints ? GM.hintMask(this.words, GM.HINTS) : null;
    this.eachStep = this.role === 'student' && s.check_each_step !== false && !this.practice;
    this.st = { work: GM.normWork(this.o.work || GM.emptyWork(), this.n), step: 1, maxStep: 1, tries: 0, secs: 0, res: {}, passed: {}, revealed: {},
      checked: false, sel: 0, hist: [], tab: 'text', msg: null, flags: {}, celebrated: false };
    var zs = GM.LS.get('gm_zoom', null) || {};
    // t = גודל כתב (מדרגות הזום), c = גודל התרשים (כפל, בין 0.5 ל-3; ברירת מחדל 1 = התאמה למסך)
    this.zoom = { t: GM.ZOOM.indexOf(zs.t) >= 0 ? zs.t : 1, c: (typeof zs.c === 'number' && zs.c >= 0.5 && zs.c <= 3) ? zs.c : 1 };
    this.hideTxt = !!GM.LS.get('gm_hide_chart_txt', false);
    this.forceList = !!GM.LS.get('gm_tree_list', false);
    this.listMode = false;
    this.hasNik = GM.hasNikud(this.words);
    this.nikud = GM.LS.get('gm_nikud', true) !== false;   // ברירת מחדל: עם ניקוד
    this.vw = this.words;
    this.menuOpen = false; this.kbWord = 0;
    GM.lastEditor = this;
    this.loadSaved();
    var self = this;
    this._h = { click: function (e) { self.onClick(e); }, key: function (e) { self.onKey(e); }, input: function (e) { self.onInput(e); }, down: function (e) { self.onDown(e); },
      over: function (e) { self.onOver(e, true); }, out: function (e) { self.onOver(e, false); } };
    root.addEventListener('click', this._h.click);
    // מקלדת: מאזינים למסמך כולו, כי אחרי רינדור הפוקוס עלול לחזור לגוף הדף (onKey בודק שהאירוע שייך לעורך)
    document.addEventListener('keydown', this._h.key);
    root.addEventListener('input', this._h.input);
    root.addEventListener('pointerdown', this._h.down);
    root.addEventListener('mouseover', this._h.over);
    root.addEventListener('mouseout', this._h.out);
    // שינוי גודל החלון: מתאימים מחדש את התרשים לרוחב העמודה
    this._h.resize = function () { clearTimeout(self._rzT); self._rzT = setTimeout(function () { if (self.root.querySelector('.gm-side .gm-chart-wrap')) self.render(); }, 120); };
    window.addEventListener('resize', this._h.resize);
    // ספירת זמן עבודה (רק כשהלשונית גלויה ועדיין לא הסתיימה הבדיקה)
    this._timer = setInterval(function () {
      var st = self.st;
      if (document.hidden || self.role !== 'student') return;
      if (st.step === 4 && (self.eachStep || st.checked)) return;
      st.secs++; if (st.secs % 5 === 0) self.save();
    }, 1000);
    this.render();
  }
  GM.Editor = Editor;
  GM.ZOOM = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.8];
  var P = Editor.prototype;

  P.destroy = function () {
    clearInterval(this._timer);
    this.root.removeEventListener('click', this._h.click);
    document.removeEventListener('keydown', this._h.key);
    this.root.removeEventListener('input', this._h.input);
    this.root.removeEventListener('pointerdown', this._h.down);
    this.root.removeEventListener('mouseover', this._h.over);
    this.root.removeEventListener('mouseout', this._h.out);
    window.removeEventListener('resize', this._h.resize);
    this.root.innerHTML = '';
  };

  // ---------- שמירה אוטומטית ----------
  P.save = function () {
    if (!this.o.storageKey) return;
    var s = this.st;
    GM.LS.set(this.o.storageKey, { v: 1, n: this.n, work: s.work, step: s.step, maxStep: s.maxStep, tries: s.tries, secs: s.secs, res: s.res,
      passed: s.passed, revealed: s.revealed, checked: s.checked, sel: s.sel, ts: Date.now() });
  };
  P.loadSaved = function () {
    if (!this.o.storageKey) return;
    var d = GM.LS.get(this.o.storageKey, null);
    if (!d || d.v !== 1 || d.n !== this.n) return;
    var s = this.st;
    s.work = GM.normWork(d.work, this.n); s.step = d.step || 1; s.maxStep = d.maxStep || s.step; s.tries = d.tries || 0; s.secs = d.secs || 0;
    s.res = d.res || {}; s.passed = d.passed || {}; s.revealed = d.revealed || {}; s.checked = !!d.checked; s.sel = d.sel || 0;
    this.resumed = true;
  };
  P.clearSaved = function () { if (this.o.storageKey) GM.LS.del(this.o.storageKey); };

  P.getWork = function () { return GM.normWork(this.st.work, this.n); };
  P.units = function () { return GM.units(this.vw, this.st.work); };   // vw = מילים להצגה (עם/בלי ניקוד; אותו מספר מילים)

  // ---------- שינוי עבודה (עם היסטוריה לביטול) ----------
  P.mutate = function (fn, focusSel) {
    var s = this.st;
    s.hist.push(JSON.stringify(s.work)); if (s.hist.length > 100) s.hist.shift();
    s.work = GM.normWork(fn(s.work), this.n);
    s.flags = {}; s.msg = null; s.checked = false; s.celebrated = false;
    if (s.step <= 3) { s.passed[s.step] = false; delete s.res[s.step]; }
    this.focusSel = focusSel || null;
    this.save(); this.render(); this.emit();
  };
  P.emit = function () { if (this.o.onChange) try { this.o.onChange(this.getWork()); } catch (_) {} };
  P.undo = function () {
    var s = this.st; if (!s.hist.length) return;
    s.work = GM.normWork(JSON.parse(s.hist.pop()), this.n);
    s.flags = {}; s.msg = null; s.checked = false;
    this.save(); this.render(); this.emit();
  };

  // ---------- בדיקה ----------
  P.partOf = function (r, step) { return step === 1 ? r.split : step === 2 ? r.type : r.link; };
  P.buildResult = function () {
    var r = GM.check(this.answer, this.st.work, this.n);
    // צפייה בתשובות לא מורידה ציון: היא נרשמת ב-work.revealed ומופיעה כהערה בציון
    var scores = { split: r.split.score, type: r.type.score, link: r.link.score };
    return { raw: r, scores: scores,
      stars: { split: GM.starsFor(scores.split), type: GM.starsFor(scores.type), link: GM.starsFor(scores.link) },
      total: Math.round((scores.split + scores.type + scores.link) / 3) };
  };
  var STEP_NAME = { 1: 'החילוק', 2: 'הסימון', 3: 'החיבור' };
  P.stepMsg = function (step, part) {
    var sc = part.score, nm = STEP_NAME[step];
    if (sc === 100) return { k: 'ok', t: 'מצוין! ' + nm + ' מדויק.' };
    var first = part.bad && part.bad.length ? part.bad[0] + 1 : 0;
    var where = first ? ' בדוק שוב את היחידה ה' + GM.ordinalF(first) + '.' : '';
    if (sc >= C.passScore) return { k: 'warn', t: 'כמעט!' + where + ' אפשר להמשיך, או לתקן ולבדוק שוב.' };
    return { k: 'err', t: 'עוד לא. הסתכל על היחידות שמנצנצות ונסה שוב.' + where };
  };
  P.doCheck = function () {
    var s = this.st, step = s.step;
    if (!this.answer) { s.msg = { k: 'err', t: 'לסוגיה הזאת עוד אין פתרון, אז אי אפשר לבדוק.' }; return this.render(); }
    s.tries++;
    var r = GM.check(this.answer, s.work, this.n), part = this.partOf(r, step);
    s.res[step] = { score: part.score };
    s.passed[step] = part.score >= C.passScore;
    s.flags = {}; part.bad.forEach(function (i) { s.flags[i] = 1; });
    s.msg = this.stepMsg(step, part);
    this.save(); this.render();
  };
  P.doFinalCheck = function () {
    var s = this.st; s.tries++; s.checked = true; s.celebrated = false; this.save(); this.render();
  };
  // צפייה בתשובות: מוצגת השוואה (שלי / נכון). נרשמת ב-revealed, ולא חוסמת את ההמשך
  P.canShowAns = function () {
    var a = this.answer;
    return this.role === 'student' && !!a && !this.practice && this.st.tries > 0 && !(a.opts && a.opts.reveal === false);
  };
  P.openCmp = function (step) {
    var s = this.st;
    s.revealed[step] = true;
    if (step < 4) s.passed[step] = true;
    s.cmp = { step: step, view: 'mine' };
    s.msg = null;
    this.save(); this.render(); this.emit();
  };

  // ---------- ניווט ----------
  P.last = 4;
  P.canGo = function (target) {
    var s = this.st;
    if (target < 1 || target > this.last) return false;
    if (this.role === 'author') return true;
    if (this.practice) return target <= s.maxStep;
    if (!this.eachStep) return true;
    return target <= s.maxStep;
  };
  P.go = function (target) {
    var s = this.st;
    if (!this.canGo(target)) return;
    s.step = target; s.flags = {}; s.msg = null; s.tab = 'text'; s.cmp = null;
    this.save(); this.render();
  };
  // תרגול חופשי: אין בדיקה מול פתרון, אבל מבקשים עבודה מינימלית כדי שהרב יקבל מפה
  P.practiceBlock = function (step) {
    var us = this.units();
    if (step === 1 && us.length < 2) return 'חלקו את הטקסט לפחות לשתי יחידות כדי להמשיך.';
    if (step === 2 && us.some(function (u) { return !u.type; })) return 'עוד יש יחידות בלי סוג. סמנו סוג לכל יחידה.';
    return '';
  };
  P.next = function () {
    var s = this.st;
    if (this.eachStep && !s.passed[s.step] && s.step < 4) return;
    if (this.practice) { var why = this.practiceBlock(s.step); if (why) { s.msg = { k: 'warn', t: why }; return this.render(); } }
    if (s.step >= this.last) return;
    s.step++; if (s.step > s.maxStep) s.maxStep = s.step;
    s.flags = {}; s.msg = null; s.tab = 'text'; s.celebrated = false;
    if (s.step === 2) s.sel = this.firstUntyped();
    if (s.step === 3) s.sel = this.units()[0].start;   // שלב 3 מתחיל ביחידה הראשונה
    // הפוקוס עובר לשלב החדש, כדי שאפשר יהיה להמשיך במקלדת
    this.focusSel = s.step === 1 ? '.gm-w[data-w="' + (this.kbWord || 0) + '"]' : '[data-act="sel"][data-s="' + s.sel + '"]';
    this.save(); this.render();
  };
  P.firstUntyped = function () {
    var u = this.units(), f = u.filter(function (x) { return !x.type; })[0];
    return (f || u[0]).start;
  };
  P.restart = async function () {
    var ok = await GM.modal({ title: 'להתחיל מחדש?', html: '<p>כל העבודה שעשית תימחק ותתחיל מההתחלה.</p>',
      buttons: [{ t: 'כן, התחל מחדש', v: true, primary: true }, { t: 'לא', v: false }] });
    if (!ok) return;
    this.st = { work: GM.emptyWork(), step: 1, maxStep: 1, tries: 0, secs: 0, res: {}, passed: {}, revealed: {}, checked: false, sel: 0, hist: [], tab: 'text', msg: null, flags: {}, celebrated: false };
    this.clearSaved(); this.render(); this.emit();
  };

  // ---------- ביאור ----------
  P.notesSource = function () { return this.role === 'author' ? this.st.work : (this.answer || {}); };
  P.hasNotes = function () { var a = this.answer; return !!(a && a.notes && Object.keys(a.notes).length && !(a.opts && a.opts.explain === false)); };
  P.explainAvailable = function () {
    if (!this.hasNotes()) return false;
    var a = this.answer, s = this.st;
    if (a.opts && a.opts.explainEarly) return true;
    if (this.practice) return s.step === 4;
    return this.eachStep ? !!s.passed[1] : (s.step === 4 && s.checked);
  };
  // "גמרא מבוארת": מילות המקור בגופן הדף ובמודגש, ואחריהן הביאור בכתב קטן ואפור-חום, על דף
  P.explainHtml = function (work) {
    var us = GM.units(this.vw, work);
    return '<div class="gm-ex">' + us.map(function (u) {
      return '<p><span class="gm-ex-src">' + esc(u.text) + '</span>' + (u.note ? ' <span class="gm-ex-note">' + esc(u.note) + '</span>' : '') + '</p>';
    }).join('') + '</div>';
  };
  P.showExplain = function (work) {
    GM.modal({ title: 'ביאור', cls: 'gm-modal-sheet', html: this.explainHtml(work || this.answer), buttons: [{ t: 'סגור', v: true, primary: true }] });
  };

  // ---------- אירועים ----------
  P.setMenu = function (on) {
    this.menuOpen = on;
    var m = this.root.querySelector('.gm-menu'), b = this.root.querySelector('[data-act="menu"]');
    if (m) m.classList.toggle('open', on);
    if (b) b.setAttribute('aria-expanded', String(on));
  };
  P.chooseType = function (t) {
    var s = this.st, self = this, cur = this.units().filter(function (u) { return u.start === s.sel; })[0];
    if (!cur || this.typeIds.indexOf(t) < 0) return;
    var tid = cur.type === t ? null : t;
    this.mutate(function (w) { return GM.setType(w, cur.start, tid, self.n); }, '.gm-chip[data-t="' + t + '"]');
    if (tid) { // מתקדם ליחידה הבאה שאין לה סוג
      var us = this.units(), nxt = us.slice(cur.i + 1).filter(function (u) { return !u.type; })[0] || us[cur.i + 1];
      if (nxt) { s.sel = nxt.start; this.focusSel = '.gm-u[data-start="' + nxt.start + '"]'; this.save(); this.render(); }
    }
  };
  P.moveSel = function (d, keepFocus) {
    var s = this.st, us = this.units(), cur = us.filter(function (u) { return s.sel >= u.start && s.sel < u.end; })[0];
    var j = Math.max(0, Math.min(us.length - 1, (cur ? cur.i : 0) + d));
    s.sel = us[j].start; if (keepFocus) this.focusSel = '.gm-u[data-start="' + s.sel + '"]';
    this.save(); this.render();
  };
  // לחיצה על צומת (או על יחידה בתרשים הגדול): בוחרים את היחידה, וגוללים אליה בטקסט
  P.gotoNode = function (start) {
    var s = this.st;
    s.sel = start;
    if (window.matchMedia && window.matchMedia('(max-width: 899px)').matches) s.tab = 'text';
    this.save(); this.render();
    var tu = this.root.querySelector('.gm-u[data-start="' + start + '"]');
    if (tu) { try { tu.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} tu.classList.add('gm-flash'); setTimeout(function () { tu.classList.remove('gm-flash'); }, 1500); }
  };
  // מיקומי הצמתים לפני רינדור (לאנימציה של שינוי רמה בשלב 3)
  P.nodePositions = function () {
    var out = {};
    this.root.querySelectorAll('.gm-node').forEach(function (g) {
      var m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(g.style.transform || '');
      if (m) out[g.getAttribute('data-s')] = [+m[1], +m[2]];
    });
    return out;
  };
  // גוללים בתוך התרשים כדי שהצומת הנבחר יופיע (בלי לגלול את הדף)
  P.revealSel = function (wrap) {
    var g = wrap.querySelector('.gm-node.gm-sel, .gm-lt.gm-sel'); if (!g) return;
    var wr = wrap.getBoundingClientRect(), gr = g.getBoundingClientRect();
    if (gr.left < wr.left || gr.right > wr.right) wrap.scrollLeft += (gr.left + gr.width / 2) - (wr.left + wr.width / 2);
    if (gr.top < wr.top || gr.bottom > wr.bottom) wrap.scrollTop += (gr.top + gr.height / 2) - (wr.top + wr.height / 2);
  };
  // חלון תרשים בגודל מסך: זום, הזזה, סגירה (גם Esc). לחיצה על צומת סוגרת וגוללת לקטע בטקסט
  P.openBig = function () {
    var self = this, s = this.st, units = this.units(), z = this.zoom.c;
    var ov = document.createElement('div');
    ov.className = 'gm-big-ov';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'תרשים הסוגיה בגודל מסך');
    ov.innerHTML = '<div class="gm-big-bar"><b><i class="bi bi-diagram-3"></i> תרשים הסוגיה</b><span class="gm-side-tools">' +
      '<button type="button" class="gm-tool-sm" data-b="-1" aria-label="הקטן" title="הקטן">−</button>' +
      '<button type="button" class="gm-tool-sm" data-b="fit" aria-label="התאם למסך" title="התאם למסך"><i class="bi bi-arrows-angle-contract"></i></button>' +
      '<button type="button" class="gm-tool-sm" data-b="1" aria-label="הגדל" title="הגדל">+</button>' +
      '<button type="button" class="gm-btn gm-big-close" data-b="close"><i class="bi bi-x-lg"></i> סגור</button></span></div>' +
      '<div class="gm-chart-wrap gm-big-wrap">' + GM.buildChart(units, { sel: s.sel }) + '</div>' +
      '<p class="gm-big-hint">לחצו על יחידה כדי לראות אותה בטקסט. גררו כדי להזיז. Ctrl וגלגלת, או צביטה, לזום.</p>';
    document.body.appendChild(ov);
    var wrap = ov.querySelector('.gm-big-wrap');
    function close() { document.removeEventListener('keydown', onKey, true); if (ov.parentNode) ov.parentNode.removeChild(ov); }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('[data-b]');
      if (b) {
        var v = b.getAttribute('data-b');
        if (v === 'close') return close();
        if (v === 'fit') z = GM.setChartZoom(wrap, 1);
        else z = GM.setChartZoom(wrap, z * (+v > 0 ? 1.25 : 0.8));
        return;
      }
      var g = e.target.closest('.gm-node');
      if (g) { close(); self.gotoNode(+g.getAttribute('data-s')); }
    });
    GM.bindPan(wrap, function () { return z; }, function (nz, ax, ay) { z = GM.setChartZoom(wrap, nz, ax, ay); });
    GM.fitChart(wrap, z);
    this.revealSel(wrap);
    var first = ov.querySelector('[data-b="close"]'); if (first) first.focus();
  };
  // Enter = "המשך" (אם מותר), אחרת "בדוק". לא "שלח לרב" - זה רק בלחיצה מכוונת
  P.primaryAction = function () {
    var q = ['[data-act="next"]:not([aria-disabled="true"])', '[data-act="final"]', '[data-act="check"]'];
    for (var i = 0; i < q.length; i++) { var b = this.root.querySelector(q[i]); if (b) { b.click(); return true; } }
    return false;
  };
  P.onClick = function (e) {
    if (this.menuOpen && !e.target.closest('.gm-menuwrap')) this.setMenu(false);
    var el = e.target.closest('[data-act]'); if (!el || !this.root.contains(el)) return;
    var a = el.getAttribute('data-act'), s = this.st, self = this;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    var k = el.getAttribute('data-k'), st0 = el.getAttribute('data-s');
    switch (a) {
      case 'menu': this.setMenu(!this.menuOpen); break;
      case 'cut': this.kbWord = +k; this.mutate(function (w) { return GM.toggleCut(w, +k, self.n); }, '.gm-w[data-w="' + k + '"]'); break;
      case 'sel': s.sel = +st0; this.save(); this.focusSel = '[data-act="sel"][data-s="' + st0 + '"]'; this.render(); break;
      case 'type': this.chooseType(el.getAttribute('data-t')); break;
      case 'typehelp': this.typeHelp(); break;
      case 'lvl': {
        var d = +el.getAttribute('data-d'), u = this.units().filter(function (x) { return x.start === +st0; })[0];
        if (u) { s.sel = u.start; this.mutate(function (w) { return GM.setLevel(w, u.start, u.level + d, self.n); }, '.gm-lvl[data-s="' + st0 + '"][data-d="' + d + '"]'); }
        break;
      }
      case 'node': this.gotoNode(+st0); break;
      case 'big': this.openBig(); break;
      case 'zfit': this.zoom.c = 1; GM.LS.set('gm_zoom', this.zoom); this.focusSel = '[data-act="zfit"]'; this.render(); break;
      case 'keyshide': GM.LS.set('gm_keys_hide', !GM.LS.get('gm_keys_hide', false)); this.focusSel = '[data-act="keyshide"]'; this.render(); break;
      case 'prev': this.go(s.step - 1); break;
      case 'next': this.next(); break;
      case 'goto': this.go(+el.getAttribute('data-n')); break;
      case 'check': this.doCheck(); break;
      case 'final': this.doFinalCheck(); break;
      case 'cmp': this.openCmp(s.step); break;
      case 'cmpview': if (s.cmp) { s.cmp.view = el.getAttribute('data-v'); this.focusSel = '[data-act="cmpview"][data-v="' + s.cmp.view + '"]'; this.render(); } break;
      case 'cmpclose': s.cmp = null; this.render(); break;
      case 'undo': this.undo(); break;
      case 'restart': this.setMenu(false); this.restart(); break;
      case 'help': {
        var ex = (this.role !== 'author' && GM.STEP_EX[s.step]) ? '<p class="gm-ex-hint"><b>לדוגמה:</b> ' + esc(GM.STEP_EX[s.step]) + '</p>' : '';
        GM.modal({ title: 'עזרה לשלב ' + s.step, html: '<p>' + esc(this.stepHelpText(s.step)) + '</p>' + ex + '<p class="gm-keyhelp">' + esc(KEYS[s.step] || '') + '</p>' });
        break;
      }
      case 'explain': this.showExplain(this.role === 'author' ? s.work : null); break;
      case 'tab': s.tab = el.getAttribute('data-t'); this.render(); break;
      case 'retry': s.step = 1; s.checked = false; s.flags = {}; s.msg = null; s.celebrated = false; this.save(); this.render(); break;
      case 'submit': this.submit(); break;
      case 'zt': {
        var i = GM.ZOOM.indexOf(this.zoom.t) + (+el.getAttribute('data-d'));
        if (i >= 0 && i < GM.ZOOM.length) { this.zoom.t = GM.ZOOM[i]; GM.LS.set('gm_zoom', this.zoom); this.focusSel = '[data-act="zt"][data-d="' + el.getAttribute('data-d') + '"]'; this.render(); }
        break;
      }
      case 'zc': {
        // גודל התרשים: כל לחיצה כ-25%, בין 50% ל-300%
        var dz = +el.getAttribute('data-d');
        this.zoom.c = Math.max(0.5, Math.min(3, this.zoom.c * (dz > 0 ? 1.25 : 0.8)));
        GM.LS.set('gm_zoom', this.zoom); this.focusSel = '[data-act="zc"][data-d="' + dz + '"]'; this.render();
        break;
      }
      case 'treelist': this.forceList = !this.forceList; GM.LS.set('gm_tree_list', this.forceList); this.focusSel = '[data-act="treelist"]'; this.render(); break;
      case 'hidetxt': this.hideTxt = !this.hideTxt; GM.LS.set('gm_hide_chart_txt', this.hideTxt); this.focusSel = '[data-act="hidetxt"]'; this.render(); break;
      case 'print': this.setMenu(false); GM.printHtml(this.printHtml()); break;
      case 'nikud': this.nikud = !this.nikud; GM.LS.set('gm_nikud', this.nikud); this.focusSel = '[data-act="nikud"]'; this.render(); break;
      case 'dark': {
        var on = document.body.classList.toggle('dark');
        try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
        this.focusSel = '[data-act="dark"]'; this.render(); break;
      }
    }
  };
  P.stepHelpText = function (n) {
    if (this.role === 'author' && n === 4) return 'כאן אפשר לכתוב ביאור קצר מתחת לכל יחידה (לא חובה). התלמיד יראה אותו בכפתור "ביאור": מילות המקור בבולט והביאור אחריהן.';
    return GM.STEP_HELP[n];
  };
  P.typeHelp = function () {
    var html = '<ul class="gm-help-list">' + this.typeIds.map(function (id) {
      var t = T[id];
      return '<li style="--c:' + t.color + '"><span class="gm-tag" style="--c:' + t.color + '">' + GM.typeIcon(id) + '<b>' + esc(t.name) + '</b></span> ' + esc(t.help.replace(/^[^—]*—\s*/, '')) + '</li>';
    }).join('') + '</ul>';
    GM.modal({ title: 'מה זה כל סוג?', html: html });
  };
  P.onOver = function (e, on) {
    var hl = this.root.querySelectorAll('.gm-hl');
    for (var i = 0; i < hl.length; i++) hl[i].classList.remove('gm-hl');
    if (!on) return;
    var el = e.target.closest && e.target.closest('[data-u]');
    if (!el || !this.root.contains(el)) return;
    var all = this.root.querySelectorAll('[data-u="' + el.getAttribute('data-u') + '"]');
    for (var j = 0; j < all.length; j++) if (all[j].classList.contains('gm-u') || all[j].classList.contains('gm-node')) all[j].classList.add('gm-hl');
  };
  // מקלדת מלאה בלי עכבר. שלב 1: חצים בין מילים, רווח/Enter = חיתוך. שלב 2: ספרות = סוג, Tab = יחידה הבאה.
  // שלב 3: ספרות 0-5 או ← → = רמה. בכל השלבים: Enter = המשך/בדוק, Backspace או Ctrl+Z = ביטול.
  P.onKey = function (e) {
    var t = e.target, s = this.st, k = e.key;
    // רק כשהפוקוס בתוך העורך, או על גוף הדף (אחרי רינדור). חלונות וכפתורים מחוץ לעורך לא נלכדים
    if (t !== document.body && !(t && this.root.contains(t))) return;
    if (isTyping(t)) return;
    // ביטול
    if ((k === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && String(k).toLowerCase() === 'z')) {
      e.preventDefault(); this.undo(); return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'Escape' && this.menuOpen) { this.setMenu(false); var mb = this.root.querySelector('[data-act="menu"]'); if (mb) mb.focus(); return; }
    // רווח על אלמנט לחיץ (מילה, יחידה, צומת) = לחיצה: חיתוך או בחירה
    if (k === ' ' && t.matches && t.matches('[role="button"]:not(button)')) { e.preventDefault(); t.click(); return; }
    if (t.closest && t.closest('.gm-menuwrap')) return;
    // Enter בכל השלבים = בדוק או המשך (אחיד לילד). על כפתור אמיתי Enter לוחץ את הכפתור עצמו
    if (k === 'Enter' && !(t.matches && t.matches('button,a,input,select,textarea,[role="tab"]'))) {
      if (this.primaryAction()) e.preventDefault();
      return;
    }
    // Tab בשלבים 2-3: עוברים בין היחידות (Shift+Tab = הקודמת)
    if (k === 'Tab' && (s.step === 2 || s.step === 3) && this.units().length) {
      e.preventDefault(); this.moveSel(e.shiftKey ? -1 : 1, true); return;
    }
    if (s.step === 1 && t.matches && t.matches('.gm-w')) {
      var all = Array.prototype.slice.call(this.root.querySelectorAll('.gm-w')), i = all.indexOf(t), j = -1;
      if (k === 'ArrowLeft' || k === 'ArrowDown') j = i + 1; else if (k === 'ArrowRight' || k === 'ArrowUp') j = i - 1;
      if (j >= 0 && j < all.length) { e.preventDefault(); all[i].tabIndex = -1; all[j].tabIndex = 0; this.kbWord = j; all[j].focus(); }
      return;
    }
    if (s.step === 2 && this.role !== 'x') {
      if (/^[0-9]$/.test(k)) {
        var idx = k === '0' ? 9 : +k - 1;
        if (this.typeIds[idx]) { e.preventDefault(); this.chooseType(this.typeIds[idx]); }
      } else if (k === 'ArrowLeft' || k === 'ArrowDown') { e.preventDefault(); this.moveSel(1, true); }
      else if (k === 'ArrowRight' || k === 'ArrowUp') { e.preventDefault(); this.moveSel(-1, true); }
      return;
    }
    if (s.step === 3) {
      var self = this;
      if (/^[0-5]$/.test(k)) {
        // רמה ישירה: הספרה היא הרמה. הנבחר נשאר נבחר (מנרמל לפי היחידה שלפניו)
        e.preventDefault();
        var lv = +k, uu = this.units().filter(function (x) { return s.sel >= x.start && s.sel < x.end; })[0];
        if (uu) this.mutate(function (w) { return GM.setLevel(w, uu.start, lv, self.n); }, '.gm-u[data-start="' + uu.start + '"]');
      } else if (k === 'ArrowDown') { e.preventDefault(); this.moveSel(1, true); }
      else if (k === 'ArrowUp') { e.preventDefault(); this.moveSel(-1, true); }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
        var d = k === 'ArrowLeft' ? 1 : -1, u = this.units().filter(function (x) { return s.sel >= x.start && s.sel < x.end; })[0];
        if (u) this.mutate(function (w) { return GM.setLevel(w, u.start, u.level + d, self.n); }, '.gm-u[data-start="' + u.start + '"]');
      }
    }
  };
  P.onInput = function (e) {
    var ta = e.target;
    if (ta.matches && ta.matches('textarea[data-note]')) {
      var start = +ta.getAttribute('data-note');
      this.st.work = GM.setNote(this.st.work, start, ta.value, this.n);
      var cnt = ta.parentNode.querySelector('.gm-cnt'); if (cnt) cnt.textContent = ta.value.length + '/' + C.maxNote;
      this.save(); this.emit();
    } else if (ta.matches && ta.matches('input[data-opt]')) {
      var w = JSON.parse(JSON.stringify(this.st.work)); w.opts = w.opts || { explain: true, explainEarly: false };
      w.opts[ta.getAttribute('data-opt')] = ta.checked;
      this.st.work = GM.normWork(w, this.n); this.save(); this.emit();
    }
  };
  // גרירה אופקית של שורה בשלב החיבור (בידית הגרירה)
  P.onDown = function (e) {
    var g = e.target.closest('.gm-grip'); if (!g || this.st.step !== 3) return;
    var row = g.closest('.gm-row3'), start = +row.getAttribute('data-start'), x0 = e.clientX, self = this;
    var u = this.units().filter(function (x) { return x.start === start; })[0]; if (!u) return;
    e.preventDefault();
    try { g.setPointerCapture(e.pointerId); } catch (_) {}
    function mv(ev) { row.style.transform = 'translateX(' + (ev.clientX - x0) + 'px)'; row.classList.add('gm-drag'); }
    function up(ev) {
      g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
      var delta = Math.round((x0 - ev.clientX) / C.levelIndentPx);   // שמאלה = עמוק יותר (RTL)
      row.style.transform = ''; row.classList.remove('gm-drag');
      if (delta) self.mutate(function (w) { return GM.setLevel(w, start, Math.max(0, u.level + delta), self.n); });
    }
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  };

  // ---------- הדפסה כטבלה: תרשים למעלה, ומתחתיו טבלה (מספר, טקסט, סוג, רמה, ביאור) ----------
  P.printHtml = function () {
    var work = this.st.work, units = GM.units(this.vw, work);
    // ביאורים: בפתרון של הרב תמיד; אצל תלמיד רק אם הביאור כבר זמין לו
    var notes = {};
    if (this.role === 'author') units.forEach(function (u) { if (u.note) notes[u.start] = u.note; });
    else if (this.explainAvailable()) { var an = this.answer.notes || {}; units.forEach(function (u) { if (an[u.start]) notes[u.start] = an[u.start]; }); }
    var hasNotes = Object.keys(notes).length > 0;
    var rows = units.map(function (u) {
      var t = u.type ? T[u.type] : null;
      return '<tr><td>' + (u.i + 1) + '</td><td class="txt">' + esc(u.text) + '</td><td>' + (t ? esc(t.name) : '—') + '</td><td>' + u.level + '</td>' + (hasNotes ? '<td>' + esc(notes[u.start] || '') + '</td>' : '') + '</tr>';
    }).join('');
    var css = 'body{font-family:Heebo,Arial,sans-serif;direction:rtl;margin:18px;color:#111}h1{font-size:1.2rem;margin:0 0 4px}h2{font-size:.95rem;color:#555;margin:0 0 12px;font-weight:400}' +
      '.chart{text-align:center;margin-bottom:16px}.chart svg{max-width:100%;height:auto}.gm-edge{fill:none;stroke:#7a8c99;stroke-width:2}.gm-edge-on{stroke:#333;stroke-width:3}' +
      '.gm-node{--c:#888}.gm-node-shape{fill:#fff;stroke:var(--c);stroke-width:2.2}.gm-node-in{fill:none;stroke:var(--c);stroke-width:1.2}' +
      '.gm-node-empty .gm-node-shape{stroke:#777;stroke-dasharray:5 4}.gm-node text{font-family:inherit}.gm-node-type{font-size:13px;font-weight:800;fill:var(--c)}.gm-node-txt{font-size:15px;font-weight:700;fill:#111}.gm-node-txt.gm-small{font-size:13px}' +
      '.gm-node-bg{fill:#fff;stroke:var(--c)}.gm-node-num{font-size:10px;font-weight:800;fill:#111}' +
      '.gm-node-empty text{fill:#111}table{width:100%;border-collapse:collapse;font-size:.95rem}th,td{border:1px solid #888;padding:5px 8px;text-align:right;vertical-align:top}th{background:#eee}td.txt{font-family:"FrankRuehl","Frank Ruehl CLM","David",serif;font-size:1.25rem}tr{page-break-inside:avoid}';
    var chart = GM.buildChart(units);
    return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>' + esc(this.sugya.title || 'מפת הסוגיה') + '</title><style>' + css + '</style></head><body>' +
      '<h1>' + esc(this.sugya.title || 'מפת הסוגיה') + '</h1><h2>' + esc(this.sugya.source || '') + '</h2><div class="chart">' + chart + '</div>' +
      '<table><thead><tr><th>מס\'</th><th>טקסט היחידה</th><th>סוג</th><th>רמה</th>' + (hasNotes ? '<th>ביאור</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table>' + (this.hasCredit() ? '<p style="font-size:.8rem;color:#555;margin-top:10px">' + esc(GM.CREDIT) + '</p>' : '') + '</body></html>';
  };

  // ---------- שליחה ----------
  P.getResultForSubmit = function () {
    var w = { cuts: this.st.work.cuts, types: this.st.work.types, levels: this.st.work.levels, revealed: this.st.revealed };
    if (this.practice) {
      w.practice = true;
      return { score: null, stars: null, tries: Math.max(1, this.st.tries), seconds: Math.min(86400, this.st.secs), work: w };
    }
    var R = this.buildResult();
    return { score: R.total, stars: R.stars, tries: Math.max(1, this.st.tries), seconds: Math.min(86400, this.st.secs), work: w };
  };
  P.submit = async function () {
    if (!this.o.onSubmit || this._sending) return;
    this._sending = true; this.st.msg = { k: 'info', t: 'שולח…' }; this.render();
    var r;
    try { r = await this.o.onSubmit(this.getResultForSubmit()); } catch (e) { r = { ok: false, msg: GM.ERR_TEXT.server }; }
    this._sending = false;
    this.st.msg = r && r.ok ? { k: 'ok', t: r.msg || 'ההגשה נשלחה לרב. כל הכבוד!' } : { k: 'err', t: (r && r.msg) || GM.ERR_TEXT.network };
    this.st.sentOk = !!(r && r.ok);
    this.render();
  };

  // ---------- תצוגה ----------
  // טקסט היחידה לשלב 2 (בלי כפתורים): מילים רגילות, ורמזים מסומנים בקו מנוקד
  P.plainWords = function (u) {
    var self = this, out = [];
    for (var i = u.start; i < u.end; i++) {
      out.push(self.hintMask && self.hintMask[i] ? '<span class="gm-hint">' + esc(self.vw[i]) + '</span>' : esc(self.vw[i]));
    }
    return out.join(' ');
  };
  // טקסט רציף כמו בדף: שלב 1 (חילוק עם סימני חיתוך) ושלב 2 (אפיון עם הדגשה ותווית)
  P.flowHtml = function (units, step) {
    var s = this.st, self = this, out = '';
    units.forEach(function (u) {
      var t = u.type ? T[u.type] : null, sel = step === 2 && s.sel >= u.start && s.sel < u.end;
      var cls = 'gm-u ' + (u.i % 2 ? 'gm-u-b' : 'gm-u-a');
      if (step === 2 && t) cls += ' typed';
      if (s.flags[u.i]) cls += ' gm-bad';
      if (sel) cls += ' gm-sel';
      var at = ' data-u="' + u.i + '" data-start="' + u.start + '"' + (step === 2 && t ? ' style="--c:' + t.color + '"' : '');
      if (step === 2) at += ' data-act="sel" data-s="' + u.start + '" role="button" tabindex="' + (sel ? 0 : -1) + '" aria-label="יחידה ' + (u.i + 1) + (t ? ', ' + esc(t.name) : ', עוד לא סומנה') + '"';
      if (step === 1) {
        if (u.i === 0) out += '<span class="gm-cutmark gm-first" aria-hidden="true"><i class="gm-cn">1</i></span>';
        else out += '<span class="gm-cutmark" data-act="cut" data-k="' + u.start + '" role="button" tabindex="-1" aria-label="הסר חיתוך לפני יחידה ' + (u.i + 1) + '" title="הסר חיתוך"><i class="gm-cn">' + (u.i + 1) + '</i></span> ';
      }
      var inner = '';
      if (step === 1) {
        for (var i = u.start; i < u.end; i++) {
          var hint = self.hintMask && self.hintMask[i];
          inner += '<span class="gm-w' + (hint ? ' gm-hint' : '') + '" role="button" tabindex="' + (i === self.kbWord ? 0 : -1) + '" data-w="' + i + '"' +
            (i === 0 ? ' aria-disabled="true" aria-label="' + esc(self.vw[i]) + '"' : ' data-act="cut" data-k="' + i + '" aria-label="' + esc(self.vw[i]) + ' — חיתוך לפני המילה"') + '>' + esc(self.vw[i]) + '</span>';
          if (i + 1 < u.end) inner += '<span class="gm-gap" data-act="cut" data-k="' + (i + 1) + '" title="חתוך כאן" aria-hidden="true"></span> ';
        }
      } else {
        inner = '<i class="gm-un" aria-hidden="true">' + (u.i + 1) + '</i>' + (t ? GM.tagHtml(t) : '') + self.plainWords(u);
      }
      out += '<span class="' + cls + '"' + at + '>' + inner + '</span>' + (step === 1 ? '' : ' ');
    });
    return '<p class="gm-flow">' + out + '</p>';
  };

  P.hTop = function () {
    var s = this.st, self = this, names = ['חלק', 'סמן', 'חבר', this.role === 'author' ? 'ביאור' : (this.practice ? 'סיכום' : 'בדוק')];
    var pills = names.map(function (nm, i) {
      var n = i + 1, cls = 'gm-step' + (s.step === n ? ' cur' : '') + (n < s.step || (s.passed[n] && n < 4) ? ' done' : '') + (self.canGo(n) ? '' : ' lock');
      return '<li class="' + (n < s.step ? 'done' : s.step === n ? 'cur' : '') + '"><button type="button" class="' + cls + '" data-act="goto" data-n="' + n + '"' + (self.canGo(n) ? '' : ' disabled') + (s.step === n ? ' aria-current="step"' : '') + '><span class="gm-stepn">' + (cls.indexOf('done') >= 0 ? '<i class="bi bi-check-lg"></i>' : n) + '</span><span>' + nm + '</span></button></li>';
    }).join('');
    var Z = GM.ZOOM;
    function zoomRow(lbl, act, val, lo, hi) {
      return '<div class="gm-mrow"><span>' + lbl + '</span><span class="gm-zoom" role="group" aria-label="' + lbl + '"><button type="button" data-act="' + act + '" data-d="-1" aria-label="הקטן" title="הקטן"' + (val <= lo ? ' disabled' : '') + '>−</button><span class="gm-zl">' + Math.round(val * 100) + '%</span><button type="button" data-act="' + act + '" data-d="1" aria-label="הגדל" title="הגדל"' + (val >= hi ? ' disabled' : '') + '>+</button></span></div>';
    }
    function toggle(lbl, act, on) {
      return '<button type="button" class="gm-mitem" role="menuitemcheckbox" aria-checked="' + on + '" data-act="' + act + '"><span class="gm-sw' + (on ? ' on' : '') + '"></span><span>' + lbl + '</span></button>';
    }
    var dark = document.body.classList.contains('dark');
    var menu = '<div class="gm-menu' + (this.menuOpen ? ' open' : '') + '" role="menu" aria-label="תצוגה">' +
      zoomRow('גודל כתב', 'zt', this.zoom.t, Z[0], Z[Z.length - 1]) +
      (this.hasNik ? toggle('ניקוד', 'nikud', this.nikud) : '') +
      toggle('מצב לילה', 'dark', dark) +
      '<div class="gm-msep"></div>' +
      toggle('הסתר טקסט בתרשים', 'hidetxt', this.hideTxt) +
      toggle('רשימה במקום עץ', 'treelist', !!this.forceList) +
      zoomRow('גודל התרשים', 'zc', this.zoom.c, 0.5, 3) +
      '<div class="gm-msep"></div>' +
      '<button type="button" class="gm-mitem" role="menuitem" data-act="print"><i class="bi bi-printer"></i><span>הדפס כטבלה</span></button>' +
      '<button type="button" class="gm-mitem danger" role="menuitem" data-act="restart"><i class="bi bi-arrow-repeat"></i><span>התחל מחדש</span></button></div>';
    var tools = '<button type="button" class="gm-tool" data-act="undo" aria-label="בטל פעולה" title="בטל פעולה"' + (s.hist.length ? '' : ' disabled') + '><i class="bi bi-arrow-counterclockwise"></i></button>' +
      ((this.role === 'student' && this.explainAvailable()) ? '<button type="button" class="gm-tool" data-act="explain" aria-label="הצג ביאור" title="ביאור"><i class="bi bi-lightbulb"></i></button>' : '') +
      '<button type="button" class="gm-tool" data-act="help" aria-label="הסבר קצר על השלב" title="הסבר על השלב"><i class="bi bi-question-circle"></i></button>' +
      '<span class="gm-menuwrap"><button type="button" class="gm-tool" data-act="menu" aria-haspopup="true" aria-expanded="' + this.menuOpen + '" aria-label="תצוגה" title="תצוגה"><i class="bi bi-sliders"></i></button>' + menu + '</span>';
    return '<div class="gm-top"><ol class="gm-steps" aria-label="שלבי העבודה">' + pills + '</ol><div class="gm-tools">' + tools + '</div></div>';
  };

  // עץ (SVG) או רשימה מדורגת, לפי ההחלטה האחרונה של התצוגה
  P.treeHtml = function (units, o) {
    return this.listMode || this.forceList ? GM.listTreeHtml(units, o) : GM.buildChart(units, o);
  };
  P.hSheet = function (inner) {
    return '<div class="gm-sheet">' + GM.pageHeadHtml(this.sugya) + inner + '</div>';
  };

  P.hMain = function (units) {
    var s = this.st, step = s.step;
    if (!units.length) return '<div class="gm-empty">אין טקסט בסוגיה.</div>';
    if (s.cmp && this.role !== 'author') return this.hCmp();
    var info = {
      1: 'לחצו על מילה, או על הרווח שלפניה, כדי לחתוך את הטקסט ליחידות.',
      2: 'בחרו יחידה, ואז לחצו על הסוג שלה למטה (או הקישו את המספר שלו).',
      3: 'הזיזו יחידה ימינה או שמאלה: יחידה שעונה על מה שלפניה נכנסת פנימה (או הקישו 0-5).'
    }[step] || '';
    if (this.role === 'author' && step === 4) return this.hNotes(units);
    if (step === 4) return this.hStep4(units);
    var instr = this.sugya.instructions && step === 1 ? '<div class="gm-instr"><i class="bi bi-info-circle"></i> ' + esc(this.sugya.instructions) + '</div>' : '';
    var hint = '<p class="gm-hintline">' + info + (this.hintMask && step === 1 ? ' <span class="gm-hint">מילים עם קו</span> הן רמזים.' : '') + '</p>';
    var body = step === 3 ? GM.stairsHtml(units, { sel: s.sel, flags: s.flags, controls: true }) : this.flowHtml(units, step);
    return instr + hint + this.hSheet(body);
  };

  // השוואה: מה שהתלמיד עשה מול הפתרון של הרב. תואם = ירוק, שונה = כתום.
  // מתג "שלי / נכון" מחליף את צד התצוגה. שלב 4 = כל השלבים יחד: טבלה ושני העצים
  P.hCmp = function () {
    var s = this.st, c = s.cmp, step = c.step, n = this.n, vw = this.vw;
    var W = GM.normWork(s.work, n), A = GM.normWork(this.answer, n);
    var mine = GM.units(vw, W), correct = GM.units(vw, A);
    function best(u, list) {
      var b = null, bo = 0;
      list.forEach(function (x) { var o = Math.min(u.end, x.end) - Math.max(u.start, x.start); if (o > bo) { bo = o; b = x; } });
      return b;
    }
    var legend = '<p class="gm-cmp-legend"><span class="gm-cmp-sw ok"></span> מתאים <span class="gm-cmp-sw bad"></span> שונה</p>';
    var head = '<div class="gm-cmp-head"><button type="button" class="gm-btn" data-act="cmpclose"><i class="bi bi-chevron-right"></i> חזרה לעבודה</button>' +
      (step < 4 ? '<div class="gm-cmp-switch" role="group" aria-label="איזו תשובה להציג">' +
        '<button type="button" class="' + (c.view === 'mine' ? 'on' : '') + '" data-act="cmpview" data-v="mine" aria-pressed="' + (c.view === 'mine') + '">שלי</button>' +
        '<button type="button" class="' + (c.view === 'correct' ? 'on' : '') + '" data-act="cmpview" data-v="correct" aria-pressed="' + (c.view === 'correct') + '">נכון</button></div>' : '') + '</div>';
    var title = { 1: 'החלוקה', 2: 'הסימון', 3: 'החיבור', 4: 'כל התוצאות' }[step];
    var body = '';
    if (step === 1) {
      var show = c.view === 'mine' ? W.cuts : A.cuts, other = c.view === 'mine' ? A.cuts : W.cuts;
      body = '<p class="gm-flow gm-cmp-flow">' + vw.map(function (w, i) {
        var mk = '';
        if (i > 0 && show.indexOf(i) >= 0) mk = '<span class="gm-cmp-cut ' + (other.indexOf(i) >= 0 ? 'ok' : 'bad') + '" aria-hidden="true"></span>';
        return mk + esc(w);
      }).join(' ') + '</p>';
    } else if (step === 2 || step === 3) {
      var list = c.view === 'mine' ? mine : correct, oth = c.view === 'mine' ? correct : mine;
      body = '<div class="gm-cmp-rows">' + list.map(function (u) {
        var ob = best(u, oth);
        if (step === 2) {
          var ot = ob && ob.type, ok = !!u.type && u.type === ot;
          var tg = u.type ? GM.tagHtml(T[u.type]) : '<span class="gm-cmp-none">לא סומן</span>';
          var note = ok ? '' : '<span class="gm-cmp-diff">' + (c.view === 'mine' ? 'הנכון: ' : 'שלך: ') + (ot ? esc(T[ot].name) : 'לא סומן') + '</span>';
          return '<div class="gm-cmp-row ' + (ok ? 'ok' : 'bad') + '">' + tg + '<span class="gm-cmp-txt">' + esc(u.text) + '</span>' + note + '</div>';
        }
        var olv = ob ? ob.level : -1, lok = !!ob && olv === u.level;
        var lnote = lok ? '' : '<span class="gm-cmp-diff">' + (c.view === 'mine' ? 'הנכון: רמה ' : 'שלך: רמה ') + (olv >= 0 ? olv : '-') + '</span>';
        return '<div class="gm-cmp-row ' + (lok ? 'ok' : 'bad') + '" style="margin-inline-start:' + (u.level * 18) + 'px"><span class="gm-cmp-lvl">רמה ' + u.level + '</span><span class="gm-cmp-txt">' + esc(u.text) + '</span>' + lnote + '</div>';
      }).join('') + '</div>';
      if (step === 3) body += '<div class="gm-cmp-tree">' + this.treeHtml(c.view === 'mine' ? mine : correct, {}) + '</div>';
    } else {
      var rows = correct.map(function (u) {
        var m = best(u, mine), mt = m && m.type ? T[m.type].name : 'לא סומן', ct = T[u.type].name;
        var tok = !!(m && m.type && m.type === u.type), lok = !!m && m.level === u.level;
        return '<tr><td>' + (u.i + 1) + '</td><td class="gm-cmp-txt">' + esc(u.text) + '</td>' +
          '<td class="' + (tok ? 'ok' : 'bad') + '">' + esc(mt) + '</td><td>' + esc(ct) + '</td>' +
          '<td class="' + (lok ? 'ok' : 'bad') + '">' + (m ? m.level : '-') + '</td><td>' + u.level + '</td></tr>';
      }).join('');
      var R = this.buildResult();
      body = '<p class="gm-cmp-total">הציון שלך: <b>' + R.total + '%</b>' + (Object.keys(s.revealed).some(function (k) { return s.revealed[k]; }) ? ' · צפית בתשובות (הציון לא הוגבל)' : '') + '</p>' +
        '<div class="gm-cmp-tablewrap"><table class="gm-cmp-table"><thead><tr><th>#</th><th>הטקסט</th><th>סוג שלי</th><th>סוג נכון</th><th>רמה שלי</th><th>רמה נכונה</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<div class="gm-cmp-trees"><figure><figcaption>העץ שלך</figcaption>' + this.treeHtml(mine, {}) + '</figure>' +
        '<figure><figcaption>העץ הנכון</figcaption>' + this.treeHtml(correct, {}) + '</figure></div>';
    }
    return '<section class="gm-cmp" aria-label="השוואה לפתרון">' + head + '<h3 class="gm-cmp-title">' + title + ' — ' + (step === 4 ? 'כל השלבים' : (c.view === 'mine' ? 'מה שעשית' : 'הפתרון של הרב')) + '</h3>' +
      (step < 4 ? legend : '') + this.hSheet(body) + '</section>';
  };

  // שלב 4 של הרב: ביאור מתחת לכל יחידה, בתצוגת הדף
  P.hNotes = function (units) {
    var o = (this.st.work.opts) || { explain: true, explainEarly: false };
    var rows = units.map(function (u) {
      var t = u.type ? T[u.type] : null;
      return '<div class="gm-note-row"><div class="gm-note-src"><span class="gm-u' + (t ? ' typed' : '') + '"' + (t ? ' style="--c:' + t.color + '"' : '') + '>' + (t ? GM.tagHtml(t) : '') + esc(u.text) + '</span></div>' +
        '<textarea data-note="' + u.start + '" maxlength="' + C.maxNote + '" rows="2" placeholder="ביאור (לא חובה)" aria-label="ביאור ליחידה ' + (u.i + 1) + '">' + esc(u.note) + '</textarea>' +
        '<small class="gm-cnt">' + u.note.length + '/' + C.maxNote + '</small></div>';
    }).join('');
    return '<p class="gm-hintline">כתבו בעצמכם ביאור קצר ליחידות שתרצו. יחידה בלי ביאור תוצג בלי הסבר.</p>' +
      '<div class="gm-opts"><label><input type="checkbox" data-opt="explain"' + (o.explain !== false ? ' checked' : '') + '> הצג לתלמיד כפתור "ביאור"</label>' +
      '<label><input type="checkbox" data-opt="explainEarly"' + (o.explainEarly ? ' checked' : '') + '> הביאור זמין מההתחלה (אחרת רק אחרי שהתלמיד השלים את החילוק)</label>' +
      '<button type="button" class="gm-btn" data-act="explain"><i class="bi bi-eye"></i> תצוגת ביאור</button></div>' + this.hSheet('<div class="gm-notes">' + rows + '</div>');
  };

  P.hStep4 = function (units) {
    var s = this.st, self = this;
    if (this.practice) {
      return '<div class="gm-win"><h3>סיימתם את המפה</h3><p>תרגול חופשי — הרב יראה את העבודה שלך. אפשר לשלוח לרב, או לחזור ולתקן.</p></div>' +
        this.hSheet(GM.stairsHtml(units, { sel: -1 }));
    }
    if (!this.answer) return '<div class="gm-empty">לסוגיה הזאת עוד אין פתרון, אז אי אפשר לבדוק.</div>';
    if (!this.eachStep && !s.checked) {
      return '<div class="gm-final-ask"><h3>מוכנים?</h3><p>לחצו על "בדוק אותי" כדי להשוות לפתרון של הרב.</p>' +
        '<button type="button" class="gm-btn gm-btn-primary gm-btn-big" data-act="final"><i class="bi bi-check-lg"></i> בדוק אותי</button></div>' +
        this.hSheet(GM.stairsHtml(units, {}));
    }
    var R = this.buildResult(), bad = {};
    ['split', 'type', 'link'].forEach(function (k) { R.raw[k].bad.forEach(function (i) { bad[i] = 1; }); });
    s.flags = bad;
    var rows = [[1, 'חילוק', 'split'], [2, 'אפיון', 'type'], [3, 'קישור', 'link']].map(function (r) {
      var part = R.raw[r[2]], m = self.stepMsg(r[0], { score: R.scores[r[2]], bad: part.bad });
      var stars = '';
      for (var i = 1; i <= 3; i++) stars += GM.starSvg(i <= R.stars[r[2]]);
      return '<div class="gm-res-row"><div class="gm-res-name">' + r[1] + '</div><div class="gm-res-stars" aria-label="' + R.stars[r[2]] + ' כוכבים מתוך 3">' + stars + '</div>' +
        '<div class="gm-res-pct">' + R.scores[r[2]] + '%</div><div class="gm-res-msg">' + esc(s.revealed[r[0]] ? 'צפית בתשובות בשלב הזה.' : m.t) + '</div></div>';
    }).join('');
    var head = R.total === 100
      ? '<div class="gm-win"><h3>100%! כל הכבוד!</h3><p>הכול נכון. מפת הסוגיה שלך מושלמת.</p></div>'
      : '<div class="gm-total"><div class="gm-total-n">' + R.total + '%</div><div>' + (R.total >= 85 ? 'כמעט מושלם! תקנו את היחידות המסומנות בקו אדום.' : R.total >= 60 ? 'התקדמות יפה! עוד קצת ותגיעו.' : 'התחלה טובה. נסו שוב — אפשר לתקן ולבדוק.') + '</div></div>';
    var actions = '<div class="gm-res-actions"><button type="button" class="gm-btn" data-act="retry"><i class="bi bi-arrow-repeat"></i> נסה שוב</button>' +
      (!this.eachStep ? '<button type="button" class="gm-btn" data-act="final"><i class="bi bi-check-lg"></i> בדוק שוב</button>' : '') +
      (this.canShowAns() ? '<button type="button" class="gm-btn gm-btn-show" data-act="cmp"><i class="bi bi-eye"></i> ראה את כל התוצאות</button>' : '') +
      (this.o.onSubmit ? '<button type="button" class="gm-btn gm-btn-primary" data-act="submit"' + (this._sending ? ' disabled' : '') + '><i class="bi bi-send"></i> שלח לרב</button>' : '') + '</div>';
    var rvd = [1, 2, 3].filter(function (k) { return s.revealed[k]; });
    var rvNote = rvd.length ? '<p class="gm-res-note"><i class="bi bi-eye"></i> צפה בתשובות' + (rvd.length < 3 ? ' (שלב ' + rvd.map(function (k) { return ['חלק', 'סמן', 'חבר'][k - 1]; }).join(', ') + ')' : '') + '. הצפייה לא מורידה ציון.</p>' : '';
    if (R.total === 100 && !s.celebrated) { s.celebrated = true; setTimeout(function () { GM.confetti(document.body); }, 60); }
    return head + rvNote + '<div class="gm-res">' + rows + '</div>' + actions + this.hSheet(GM.stairsHtml(units, { flags: bad }));
  };

  // פס תחתון דביק אחד: הודעה (עדינה), פלטת סוגים בשלב 2, והכפתורים
  P.hFoot = function () {
    var s = this.st, step = s.step, self = this;
    var msg = s.msg ? '<div class="gm-msg gm-msg-' + s.msg.k + '" role="status">' + esc(s.msg.t) + '</div>' : '<div class="gm-msg" role="status"></div>';
    var pal = '';
    if (step === 2 && s.sel != null && !s.cmp) {
      var cur = this.units().filter(function (u) { return s.sel >= u.start && s.sel < u.end; })[0];
      pal = '<div class="gm-chips" role="group" aria-label="בחירת סוג ליחידה הנבחרת">' + this.typeIds.map(function (id, i) {
        var ty = T[id], on = cur && cur.type === id;
        return '<button type="button" class="gm-chip' + (on ? ' on' : '') + '" style="--c:' + ty.color + ';--tc:' + ty.ink + '" data-act="type" data-t="' + id + '" aria-pressed="' + !!on + '" title="' + esc(ty.help) + '">' + GM.typeIcon(id) + '<span>' + esc(ty.name) + '</span><kbd aria-hidden="true">' + (i === 9 ? 0 : i + 1) + '</kbd></button>';
      }).join('') + '<button type="button" class="gm-chip gm-chip-help" data-act="typehelp" aria-label="מה זה כל סוג?" title="מה זה כל סוג?"><i class="bi bi-question-circle"></i></button></div>';
    }
    var prev = step > 1 ? '<button type="button" class="gm-btn gm-fprev" data-act="prev"><i class="bi bi-chevron-right"></i> הקודם</button>' : '<span class="gm-fprev"></span>';
    var mid = '';
    if (this.eachStep && step < 4) {
      mid += '<button type="button" class="gm-btn gm-btn-primary gm-btn-big" data-act="check"><i class="bi bi-check-lg"></i> בדוק את השלב</button>';
    }
    if (step < 4 && this.canShowAns()) mid += '<button type="button" class="gm-btn gm-btn-show" data-act="cmp"><i class="bi bi-eye"></i> הצג את התשובות</button>';
    if (this.practice && step === 4 && this.o.onSubmit) mid += '<button type="button" class="gm-btn gm-btn-primary gm-btn-big" data-act="submit"' + (this._sending ? ' disabled' : '') + '><i class="bi bi-send"></i> שלח לרב</button>';
    var next = '<span class="gm-fnext"></span>';
    if (step < this.last) {
      var dis = this.eachStep && !s.passed[step];
      next = '<button type="button" class="gm-btn gm-fnext' + (dis ? '' : (mid ? '' : ' gm-btn-primary gm-btn-big')) + '" data-act="next"' + (dis ? ' aria-disabled="true" title="צריך לעבור את הבדיקה כדי להמשיך"' : '') + '>' + (this.practice ? 'המשך' : 'הבא') + ' <i class="bi bi-chevron-left"></i></button>';
    }
    return '<div class="gm-foot">' + msg + pal + '<div class="gm-foot-btns">' + prev + '<span class="gm-foot-mid">' + mid + '</span>' + next + '</div>' + this.hKeys() + '</div>';
  };

  // גודל התרשים: מתאים לרוחב העמודה (עד פי 1.25 מהמקור), אבל לא קטן מפי 0.7 (כדי שיישאר קריא; אחרת גוללים), ומתרחב עם הזום
  // כותרת הפאנל הצדדי. בשלב 3 ומעלה: כפתורי זום (−, התאם, +) ותרשים גדול
  P.hSideHead = function (chart) {
    var tools = chart ? '<span class="gm-side-tools">' +
      '<button type="button" class="gm-tool-sm" data-act="zc" data-d="-1" aria-label="הקטן תרשים" title="הקטן">−</button>' +
      '<button type="button" class="gm-tool-sm" data-act="zfit" aria-label="התאם לרוחב המסך" title="התאם למסך"><i class="bi bi-arrows-angle-contract"></i></button>' +
      '<button type="button" class="gm-tool-sm" data-act="zc" data-d="1" aria-label="הגדל תרשים" title="הגדל">+</button>' +
      '<button type="button" class="gm-tool-sm gm-big-btn" data-act="big" aria-label="תרשים גדול, במסך מלא" title="תרשים גדול"><i class="bi bi-arrows-fullscreen"></i> גדול</button></span>' : '';
    return '<div class="gm-side-head"><h3><i class="bi bi-diagram-3"></i> ' + (chart ? 'תרשים הסוגיה' : 'היחידות') + '</h3>' + tools + '</div>';
  };
  // פס הקיצורים מתחת לדף (לא במכשירי מגע בלי מקלדת)
  P.hKeys = function () {
    var txt = KEYS[this.st.step];
    if (!txt || (window.matchMedia && window.matchMedia('(hover: none)').matches)) return '';
    if (GM.LS.get('gm_keys_hide', false)) return '<div class="gm-keys-min"><button type="button" class="gm-keys-btn" data-act="keyshide">הצג קיצורי מקלדת</button></div>';
    return '<div class="gm-keys" role="note"><span>' + esc(txt) + '</span><button type="button" class="gm-keys-btn" data-act="keyshide">הסתר</button></div>';
  };

  P.hasCredit = function () {
    var s = this.sugya, w = this.st.work;
    return !!(s.credit || (s.answer && s.answer.opts && s.answer.opts.credit) || (w.opts && w.opts.credit));
  };
  P.render = function () {
    this.vw = this.nikud ? this.words : this.words.map(GM.stripNikud);
    var s = this.st, units = this.units();
    // יחידה נבחרת חייבת להתקיים
    if (!units.some(function (u) { return s.sel >= u.start && s.sel < u.end; })) s.sel = this.firstUntyped();
    var cw = this.root.querySelector('.gm-chart-wrap'), keep = cw ? { l: cw.scrollLeft, t: cw.scrollTop } : null;
    var oldPos = this.nodePositions();
    // אחרי רינדור הפוקוס נמחק. מחזירים אותו ליחידה או למילה שהיו בפוקוס (אם לא נקבע אחר)
    var ae = document.activeElement, restore = null;
    if (ae && this.root.contains(ae) && !this.focusSel) {
      if (ae.hasAttribute('data-w')) restore = '.gm-w[data-w="' + ae.getAttribute('data-w') + '"]';
      else if (ae.hasAttribute('data-start')) restore = '.gm-u[data-start="' + ae.getAttribute('data-start') + '"]';
      else restore = s.step === 1 ? '.gm-w[data-w="' + this.kbWord + '"]' : '[data-act="sel"][data-s="' + s.sel + '"]';
    }
    if (restore) this.focusSel = restore;
    var tabs = '<div class="gm-tabs" role="tablist"><button type="button" role="tab" class="' + (s.tab === 'text' ? 'on' : '') + '" data-act="tab" data-t="text" aria-selected="' + (s.tab === 'text') + '">טקסט</button>' +
      '<button type="button" role="tab" class="' + (s.tab === 'chart' ? 'on' : '') + '" data-act="tab" data-t="chart" aria-selected="' + (s.tab === 'chart') + '">תרשים</button></div>';
    var prevScroll = window.pageYOffset;
    // שלבים 1-2: כרטיסים (בלי תרשים, כי אין עוד חיבור). שלב 3 ומעלה: התרשים
    var chart = s.step >= 3, cmpOn = !!s.cmp && this.role !== 'author';
    var side = chart
      ? this.hSideHead(true) + '<div class="gm-chart-wrap' + (this.hideTxt ? ' gm-hide-txt' : '') + '">' + GM.buildChart(units, { sel: s.sel }) + '</div>'
      : this.hSideHead(false) + '<div class="gm-cards-wrap">' + GM.cardsHtml(units, { step: s.step, sel: s.sel }) + '</div>';
    this.root.innerHTML = '<div class="gm-app" data-tab="' + s.tab + '" data-step="' + s.step + '" data-role="' + this.role + '" style="--gm-ts:' + this.zoom.t + '">' + this.hTop() +
      (this.practice ? '<div class="gm-practice-note" role="note">תרגול חופשי — הרב יראה את העבודה שלך</div>' : '') + tabs +
      '<div class="gm-body' + (cmpOn ? ' gm-body-cmp' : '') + (chart && !cmpOn ? ' gm-body-tree' : '') + '"><section class="gm-main" aria-label="הטקסט">' + this.hMain(units) + '</section>' +
      (cmpOn ? '' : '<aside class="gm-side" aria-label="' + (chart ? 'תרשים הסוגיה' : 'היחידות') + '">' + side + '</aside>') + '</div>' +
      this.hFoot() + (this.hasCredit() ? '<div class="gm-credit">' + esc(GM.CREDIT) + '</div>' : '') + '</div>';
    var nw = this.root.querySelector('.gm-side .gm-chart-wrap');
    // החלטה: העץ יוצא קטן מדי לקריאה (גופן צומת מתחת ל-11px) או שהמשתמש בחר רשימה -> רשימה מדורגת
    this.listMode = false;
    if (nw && nw.querySelector('svg.gm-chart') && (this.forceList || GM.fitScale(nw) * 15 < 11)) {
      this.listMode = true;
      nw.innerHTML = GM.listTreeHtml(units, { sel: s.sel });
      nw.classList.add('gm-chart-wrap-list');
      this.root.querySelector('.gm-side').classList.add('gm-is-list');
      nw = null;
    }
    if (nw && nw.querySelector('svg.gm-chart')) {
      var self = this;
      GM.fitChart(nw, this.zoom.c);
      GM.bindPan(nw, function () { return self.zoom.c; }, function (nz, ax, ay) {
        self.zoom.c = GM.setChartZoom(nw, nz, ax, ay); GM.LS.set('gm_zoom', self.zoom);
      });
    }
    if (keep) { var nc = this.root.querySelector('.gm-chart-wrap'); if (nc) { nc.scrollLeft = keep.l; nc.scrollTop = keep.t; } }
    if (nw && nw.querySelector('svg.gm-chart')) {
      this.revealSel(nw);
      GM.animateNodes(nw, oldPos);
    } else if (chart && !cmpOn) {
      var lw = this.root.querySelector('.gm-side .gm-chart-wrap-list'); if (lw) this.revealSel(lw);
    }
    if (this.focusSel) {
      var f = this.root.querySelector(this.focusSel);
      if (f) try { f.focus({ preventScroll: true }); } catch (_) {}
      this.focusSel = null;
    }
    if (Math.abs(window.pageYOffset - prevScroll) > 2) window.scrollTo(0, prevScroll);
  };
})();
