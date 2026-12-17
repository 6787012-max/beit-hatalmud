// gm-page.js — "צורת הדף" של מפת הסוגיה: הדף כמו בדף של הרב צבי וינברג.
// שלוש רמות: נושא ← שלב ← מהלך. נושא ושלב = גבול (המילה שבה הם מתחילים) וכותרת. מהלך = גבול וסוג (7 הסוגים של הרב).
// הגבולות נשמרים כאינדקסים גלובליים של מילים (כמו GM.tokenize). שורה שמתחילה ב-§ היא כותרת דף (למשל §יז ע"ב) ולא נספרת.
// מודל (גם לפתרון וגם לעבודת התלמיד):  { v:2, nushaot:[{start, title, shlavim:[{start,title}]}], moves:[{start,type}] }
// מודול משותף לתלמיד ולרב: role = 'student' | 'author' | 'view' (פתרון לצפייה) | 'compare' (עבודת תלמיד מול פתרון, לרב).
(function () {
  'use strict';
  var GM = window.GM = window.GM || {};
  var esc = GM.esc;
  var LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט', 'י', 'יא', 'יב', 'יג', 'יד', 'טו', 'טז', 'יז', 'יח', 'יט', 'כ'];
  GM.PAGE_LETTERS = LETTERS;

  // 7 הסוגים של הרב (המקרא בתחתית הדף). הצבעים מה-PDF.
  GM.PAGE_TYPES = [
    { id: 'dechiya', letter: 'ד', name: 'דחיה', color: '#d97300', help: 'דחיה — אומרים שמה שהוצע אינו מתאים, ומסבירים למה.' },
    { id: 'kushya', letter: 'ק', name: 'קושיא', color: '#bf1a26', help: 'קושיא — שואלים על מה שנאמר מתוך מקור אחר.' },
    { id: 'shelah', letter: 'ש', name: 'שאלה', color: '#1a54ad', help: 'שאלה — שואלים כדי להבין.' },
    { id: 'reayah', letter: 'ר', name: 'ראיה', color: '#8c541a', help: 'ראיה — מביאים מקור שמחזק את מה שנאמר.' },
    { id: 'tirutz', letter: 'תי', name: 'תירוץ', color: '#00738c', help: 'תירוץ — מיישבים את הקושיא, בלי לשנות את הדין.' },
    { id: 'teshuva', letter: 'ת', name: 'תשובה', color: '#147a3d', help: 'תשובה — עונים על השאלה או על הקושיא.' },
    { id: 'meimra', letter: 'מ', name: 'מימרא', color: '#6b3894', help: 'מימרא — דברי חכם או ברייתא שמובאים כמות שהם.' }
  ];
  GM.PAGE_TYPE = {};
  GM.PAGE_TYPES.forEach(function (t) { GM.PAGE_TYPE[t.id] = t; });

  // ---------- פירוק הטקסט לדפים, שורות ומילים ----------
  // מחזיר: pages = [{label, lines:[{n, start, words}]}], words (כל המילים, בלי כותרות §), n
  GM.pageParse = function (body) {
    var raw = String(body == null ? '' : body).replace(/\r/g, '').split('\n');
    var pages = [{ label: '', lines: [] }], words = [];
    raw.forEach(function (ln) {
      var t = ln.trim();
      if (!t) return;
      if (t.charAt(0) === '§') { pages.push({ label: GM.cleanBody(t.slice(1)), lines: [] }); return; }
      var toks = GM.tokenize(t);
      if (!toks.length) return;
      var pg = pages[pages.length - 1];
      pg.lines.push({ n: pg.lines.length + 1, start: words.length, words: toks });
      toks.forEach(function (w) { words.push(w); });
    });
    if (!pages[0].lines.length) pages.shift();
    return { pages: pages, words: words, n: words.length };
  };
  GM.pageWords = function (body) { return GM.pageParse(body).words; };
  // סוגיה במודל הדף? (אם mode = page, או אם בפתרון יש moves/nushaot)
  GM.isPageSugya = function (s) { return !!(s && (s.mode === 'page' || (s.answer && (s.answer.moves || s.answer.nushaot) && !s.answer.cuts))); };

  // ---------- ניקוי מודל ----------
  function idx(v, n) { return (typeof v === 'number' && v >= 0 && v < n && Math.floor(v) === v) ? v : null; }
  function cut(t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 120); }
  function byStart(a, b) { return a.start - b.start; }
  GM.pageEmpty = function () { return { v: 2, nushaot: [], moves: [] }; };
  // קודי עמודי סריקה (צורת הדף מסריקה), למשל bm-33b, לפי הסדר של העמודים בסוגיה
  function scanList(v) {
    if (!Array.isArray(v)) return null;
    var out = [];
    v.forEach(function (c) {
      c = String(c == null ? '' : c);
      if (/^bm-\d{1,3}[ab]$/.test(c) && out.indexOf(c) < 0 && out.length < 40) out.push(c);
    });
    return out.length ? out : null;
  }
  GM.scanList = scanList;
  // נתוני עמוד סריקה (words.json): נטענים פעם אחת לכל עמוד
  GM.scanCache = {};
  GM.scanPending = {};
  GM.scanLoad = function (code) {
    if (GM.scanCache[code]) return Promise.resolve(GM.scanCache[code]);
    if (GM.scanPending[code]) return GM.scanPending[code];
    GM.scanPending[code] = fetch('scan/' + code + '/words.json', { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('scan ' + r.status);
      return r.json();
    }).then(function (d) {
      GM.scanCache[code] = d; delete GM.scanPending[code]; return d;
    }, function (e) { delete GM.scanPending[code]; throw e; });
    return GM.scanPending[code];
  };
  GM.pageClean = function (w, n) {
    w = w || {};
    var out = { v: 2, nushaot: [], moves: [] }, seenN = {}, seenM = {};
    (Array.isArray(w.nushaot) ? w.nushaot : []).forEach(function (x) {
      var s = idx(x && x.start, n); if (s == null || seenN[s]) return; seenN[s] = 1;
      var sh = [], seenS = {};
      ((x && x.shlavim) || []).forEach(function (y) {
        var t = idx(y && y.start, n); if (t == null || seenS[t]) return; seenS[t] = 1;
        sh.push({ start: t, title: cut(y.title) });
      });
      sh.sort(byStart);
      out.nushaot.push({ start: s, title: cut(x.title), shlavim: sh });
    });
    out.nushaot.sort(byStart);
    (Array.isArray(w.moves) ? w.moves : []).forEach(function (m) {
      var s = idx(m && m.start, n); if (s == null || seenM[s] || !GM.PAGE_TYPE[m.type]) return; seenM[s] = 1;
      out.moves.push({ start: s, type: m.type });
    });
    out.moves.sort(byStart);
    if (w.opts && typeof w.opts === 'object') out.opts = { reveal: w.opts.reveal !== false, practice: w.opts.practice === true || w.opts.practice === 'true' };
    if (w.practice === true) out.practice = true;
    var sc = scanList(w.scan);
    if (sc) out.scan = sc;
    return out;
  };
  // פתרון שלם: לפחות מהלך אחד (כל מהלך עם סוג). נושא ושלב לא חובה.
  GM.pageIsComplete = function (answer, body) {
    if (!answer || !Array.isArray(answer.moves)) return false;
    var n = GM.pageWords(body).length;
    var s = GM.pageClean(answer, n);
    return s.moves.length >= 1;
  };

  // ---------- בדיקה ----------
  // מפתח לכל פריט: נושא 'n<start>', שלב 's<start>', מהלך 'm<start>|<type>' (סוג שגוי = פריט שגוי)
  function items(w) {
    var o = {};
    w.nushaot.forEach(function (x) { o['n' + x.start] = { kind: 'n', start: x.start }; });
    w.nushaot.forEach(function (x) { x.shlavim.forEach(function (y) { o['s' + y.start] = { kind: 's', start: y.start }; }); });
    w.moves.forEach(function (m) { o['m' + m.start + '|' + m.type] = { kind: 'm', start: m.start, type: m.type }; });
    return o;
  }
  GM.pageItems = items;
  // מחזיר: ok / bad / miss (מפתחות), ציון 0-100, וספירה לפי סוג. כותרות לא נבדקות.
  GM.pageScore = function (sol, work) {
    var S = items(sol), T = items(work), ok = {}, bad = {}, miss = {}, cnt = { n: [0, 0], s: [0, 0], m: [0, 0] }, total = 0, correct = 0;
    Object.keys(S).forEach(function (k) { total++; cnt[S[k].kind][1]++; if (T[k]) { correct++; ok[k] = 1; cnt[S[k].kind][0]++; } else miss[k] = 1; });
    Object.keys(T).forEach(function (k) { if (!S[k]) { total++; bad[k] = 1; } });
    var score = total ? Math.round(100 * correct / total) : 0;
    return { ok: ok, bad: bad, miss: miss, correct: correct, total: total, score: score, stars: GM.starsFor(score), cnt: cnt };
  };
  // הודעת סיכום בעברית
  GM.pageSummaryHtml = function (r, o) {
    o = o || {};
    var rows = [['n', 'נושאים'], ['s', 'שלבים'], ['m', 'מהלכים']].map(function (k) {
      var c = r.cnt[k[0]];
      return c[1] ? '<span class="gm-pg-sum-i">' + k[1] + ': <b>' + c[0] + '</b> מתוך ' + c[1] + '</span>' : '';
    }).join('');
    var extra = Object.keys(r.bad).length ? ' · שגויים: ' + Object.keys(r.bad).length : '';
    return '<div class="gm-pg-sum" role="status"><b>' + (o.title || 'תוצאה') + ': ' + (o.score === false ? '' : r.score + '%') + '</b> ' +
      '<span class="gm-pg-sum-rows">' + rows + '</span>' + esc(extra) +
      '<div class="gm-pg-sum-note">הכותרות של הנושאים והשלבים לא נבדקות אוטומטית. הן נשמרות לרב.</div></div>';
  };

  // ---------- תצוגה ----------
  var HINT = {
    nushe: 'לחצו על המילה שבה מתחיל נושא חדש. לחיצה שנייה על אותה מילה מבטלת.',
    shlav: 'לחצו על המילה שבה מתחיל שלב בתוך הנושא. השלב מסומן במסגרת.',
    erase: 'לחצו על מילה שמסומן בה משהו, והסימון יימחק.'
  };
  function toolHint(tool) {
    if (HINT[tool]) return HINT[tool];
    var t = GM.PAGE_TYPE[tool.slice(5)];
    return t ? 'לחצו על המילה שבה מתחיל מהלך של ' + t.name + ' (' + t.help + ') לחיצה שנייה מבטלת.' : '';
  }

  function Page(root, opt) {
    this.root = root; this.o = opt || {};
    this.sugya = this.o.sugya;
    this.role = this.o.role || 'student';
    this.readOnly = this.role === 'view' || this.role === 'compare';
    var P = this.parsed = GM.pageParse(this.sugya.body);
    this.lines = P.pages; this.words = P.words; this.n = P.n;
    var ans = this.sugya.answer || {};
    this.scanCodes = scanList(this.sugya.scan) || scanList(ans.scan);   // צורת הדף מסריקה: עמוד לכל קוד
    this.zoom = 1; this.scanErr = false; this._scanLoading = false;
    this.practice = this.role === 'student' && GM.isPractice(ans);
    var hasSol = !!(ans && (Array.isArray(ans.moves) || Array.isArray(ans.nushaot)));
    this.sol = hasSol ? GM.pageClean(ans, this.n) : null;
    if (this.role === 'view') this.work = this.sol || GM.pageEmpty();
    else if (this.role === 'author') this.work = GM.pageClean(this.o.work || this.sol || {}, this.n);
    else this.work = GM.pageClean(this.o.work || {}, this.n);
    this.tool = 'nushe'; this.showMaster = false;
    this.hist = []; this.msg = null; this.sel = null; this.checked = false;
    this.tries = 0; this.secs = 0; this.sent = false; this._sending = false;
    if (this.role === 'student') this.loadSaved();
    var self = this;
    this._h = {
      click: function (e) { self.onClick(e); },
      key: function (e) { self.onKey(e); },
      input: function (e) { self.onInput(e); }
    };
    root.addEventListener('click', this._h.click);
    root.addEventListener('keydown', this._h.key);
    root.addEventListener('input', this._h.input);
    if (this.role === 'student') this._timer = setInterval(function () { if (!self.sent && document.visibilityState !== 'hidden') { self.secs++; } }, 1000);
    this.render();
  }
  var P = Page.prototype;
  GM.Page = Page;

  P.destroy = function () {
    this._dead = true;
    clearInterval(this._timer);
    this.root.removeEventListener('click', this._h.click);
    this.root.removeEventListener('keydown', this._h.key);
    this.root.removeEventListener('input', this._h.input);
    this.root.innerHTML = '';
  };
  P.getWork = function () { return GM.pageClean(this.work, this.n); };
  P.emit = function () { if (this.o.onChange) try { this.o.onChange(this.getWork()); } catch (_) {} };

  // שמירה אוטומטית לתלמיד (כמו העורך הישן)
  P.save = function () {
    if (!this.o.storageKey || this.role !== 'student') return;
    GM.LS.set(this.o.storageKey, { v: 2, n: this.n, work: this.work, tries: this.tries, secs: this.secs, checked: this.checked, sent: this.sent, ts: Date.now() });
  };
  P.loadSaved = function () {
    if (!this.o.storageKey) return;
    var d = GM.LS.get(this.o.storageKey, null);
    if (!d || d.v !== 2 || d.n !== this.n) return;
    this.work = GM.pageClean(d.work, this.n); this.tries = d.tries || 0; this.secs = d.secs || 0;
    this.checked = !!d.checked; this.sent = !!d.sent;
    this.resumed = true;
  };

  P.mutate = function (fn) {
    this.hist.push(JSON.stringify(this.work)); if (this.hist.length > 100) this.hist.shift();
    this.work = GM.pageClean(fn(this.work), this.n);
    this.checked = false; this.msg = null;
    this.save(); this.render(); this.emit();
  };
  P.undo = function () {
    if (!this.hist.length) return;
    this.work = GM.pageClean(JSON.parse(this.hist.pop()), this.n);
    this.checked = false; this.msg = null;
    this.save(); this.render(); this.emit();
  };

  // החלת הכלי הפעיל על מילה i
  P.applyAt = function (i, fromKey) {
    var tool = this.tool, self = this, msg = null;
    this.mutate(function (w) {
      var k, j, nu;
      if (tool === 'nushe') {
        k = -1; w.nushaot.forEach(function (x, q) { if (x.start === i) k = q; });
        if (k >= 0) w.nushaot.splice(k, 1);
        else { w.nushaot.push({ start: i, title: '', shlavim: [] }); w.nushaot.sort(byStart); }
      } else if (tool === 'shlav') {
        var owner = -1;
        w.nushaot.forEach(function (x, q) { if (x.start <= i) owner = q; });
        if (owner < 0) { msg = { k: 'err', t: 'כדי לסמן שלב, סמנו קודם נושא שמתחיל לפניו.' }; return w; }
        nu = w.nushaot[owner]; j = -1;
        nu.shlavim.forEach(function (y, q) { if (y.start === i) j = q; });
        if (j >= 0) nu.shlavim.splice(j, 1); else { nu.shlavim.push({ start: i, title: '' }); nu.shlavim.sort(byStart); }
      } else if (tool === 'erase') {
        w.nushaot = w.nushaot.filter(function (x) { return x.start !== i; });
        w.nushaot.forEach(function (x) { x.shlavim = x.shlavim.filter(function (y) { return y.start !== i; }); });
        w.moves = w.moves.filter(function (m) { return m.start !== i; });
      } else if (tool.indexOf('move:') === 0) {
        var type = tool.slice(5);
        j = -1; w.moves.forEach(function (m, q) { if (m.start === i) j = q; });
        if (j >= 0 && w.moves[j].type === type) w.moves.splice(j, 1);
        else if (j >= 0) w.moves[j].type = type;
        else { w.moves.push({ start: i, type: type }); w.moves.sort(byStart); }
      }
      return w;
    });
    if (msg) { this.msg = msg; this.render(); }
    this.sel = i; this.focusI = fromKey ? i : null;
    if (this.focusI != null) this.render();
  };

  P.onClick = function (e) {
    var self = this, t = e.target;
    var tool = t.closest && t.closest('[data-tool]');
    if (tool && this.root.contains(tool)) { this.tool = tool.getAttribute('data-tool'); this.msg = null; this.render(); return; }
    var act = t.closest && t.closest('[data-act]');
    if (act && this.root.contains(act)) {
      var a = act.getAttribute('data-act');
      if (a === 'master') { this.showMaster = true; this.render(); return; }
      if (a === 'mine') { this.showMaster = false; this.render(); return; }
      if (a === 'zoom') { this.zoom = +act.getAttribute('data-z') || 1; this.render(); return; }
      if (a === 'undo') this.undo();
      else if (a === 'check') this.doCheck();
      else if (a === 'submit') this.doSubmit();
      else if (a === 'print') this.doPrint();
      return;
    }
    var w = t.closest && t.closest('.gm-w[data-i]');
    if (w && this.root.contains(w) && !this.readOnly && !this.isMaster()) { this.applyAt(+w.getAttribute('data-i'), false); return; }
  };
  P.onKey = function (e) {
    var w = e.target.closest && e.target.closest('.gm-w[data-i]');
    if (!w || this.readOnly) return;
    var i = +w.getAttribute('data-i');
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      var ni = i + (e.key === 'ArrowLeft' ? 1 : -1);
      if (ni >= 0 && ni < this.n) { e.preventDefault(); this.focusI = ni; this.focusWord(ni); }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); this.applyAt(i, true);
    }
  };
  P.focusWord = function (i) {
    var el = this.root.querySelector('.gm-w[data-i="' + i + '"]');
    if (el) try { el.focus({ preventScroll: false }); } catch (_) {}
  };
  // שדות כותרת: מעדכנים בלי לבנות מחדש (כדי לא לאבד את הפוקוס)
  P.onInput = function (e) {
    var t = e.target;
    if (!t.matches || !t.matches('input.gm-ti')) return;
    var kind = t.getAttribute('data-kind'), k = +t.getAttribute('data-k'), j = t.getAttribute('data-j');
    if (kind === 'n' && this.work.nushaot[k]) this.work.nushaot[k].title = cut(t.value);
    if (kind === 's' && this.work.nushaot[k] && this.work.nushaot[k].shlavim[+j]) this.work.nushaot[k].shlavim[+j].title = cut(t.value);
    this.checked = false;
    this.save(); this.emit();
  };

  P.doCheck = function () {
    if (this.practice) return;
    if (!this.sol) { this.msg = { k: 'err', t: 'אין פתרון לבדיקה בסוגיה הזאת עדיין.' }; this.render(); return; }
    this.checked = true; this.tries++; this.msg = null;
    this.save(); this.render();
  };
  P.doSubmit = async function () {
    if (!this.o.onSubmit || this._sending || this.sent) return;
    this._sending = true; this.msg = { k: 'info', t: 'שולח…' }; this.render();
    var r = this.sol && !this.practice ? GM.pageScore(this.sol, this.work) : null;
    var w = this.getWork();
    if (this.practice) w.practice = true;
    // כוכבים בפורמט של הטבלה הישנה: split = נושאים+שלבים, type = מהלכים (לא משתמשים ב-link)
    var stars = null;
    if (r) {
      var pb = r.cnt.n[1] + r.cnt.s[1] ? Math.round(100 * (r.cnt.n[0] + r.cnt.s[0]) / (r.cnt.n[1] + r.cnt.s[1])) : 100;
      var pm = r.cnt.m[1] ? Math.round(100 * r.cnt.m[0] / r.cnt.m[1]) : 100;
      stars = { split: GM.starsFor(pb), type: GM.starsFor(pm) };
    }
    var res = { score: r ? r.score : null, stars: stars, tries: Math.max(1, this.tries), seconds: Math.min(86400, this.secs), work: w };
    var out;
    try { out = await this.o.onSubmit(res); } catch (e) { out = { ok: false, msg: GM.ERR_TEXT.server }; }
    this._sending = false;
    if (out && out.ok) this.sent = true;
    this.msg = out && out.ok ? { k: 'ok', t: out.msg || 'ההגשה נשלחה לרב. כל הכבוד!' } : { k: 'err', t: (out && out.msg) || GM.ERR_TEXT.network };
    this.save(); this.render();
  };
  P.doPrint = function () {
    var sheet = this.root.querySelector('.gm-sheet');
    if (!sheet) return;
    var html = '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><base href="' + esc(location.href) + '">' +
      '<link rel="stylesheet" href="gm.css"><style>@page{size:A4;margin:12mm}body{background:#fff}.gm-sheet{box-shadow:none;border:0;max-width:none}</style></head><body class="gm-print">' +
      sheet.outerHTML + '</body></html>';
    GM.printHtml(html);
  };

  // ---------- רינדור ----------
  P.render = function () {
    var self = this, role = this.role, edit = !this.readOnly;
    var master = this.isMaster();
    var showRes = !master && ((role === 'student' && this.checked && this.sol) || (role === 'compare' && this.sol));
    var res = showRes ? GM.pageScore(this.sol, this.work) : null;
    var w = this.work, S = this.sol, out = '';

    if (master) out += '<div class="gm-pg-bar gm-pg-master" role="toolbar" aria-label="מפת הרב"><span class="gm-pg-master-t">מפת הרב (לקריאה בלבד)</span> <button type="button" class="gm-btn gm-btn-sm" data-act="mine"><i class="bi bi-arrow-right"></i> חזרה לעבודה שלי</button></div>';
    else if (edit) out += this.toolbarHtml();
    if (this.msg) out += '<div class="gm-pg-msg gm-msg-' + esc(this.msg.k) + '" role="status">' + esc(this.msg.t) + '</div>';
    if (res) out += GM.pageSummaryHtml(res, { title: role === 'compare' ? 'הציון של התלמיד' : 'הבדיקה', score: res.score });
    if (!this.n) out += '<div class="gm-chart-empty">אין טקסט לסוגיה הזאת.</div>';
    out += this.sheetHtml(res);
    this.root.innerHTML = out;
    if (this.focusI != null) { this.focusWord(this.focusI); this.focusI = null; }
  };

  // מפת הרב: תלמיד שסיים (בדיקה או שליחה) והרב לא כיבה את "הצג את התשובות"
  P.canReveal = function () {
    return this.role === 'student' && !!this.sol && !(this.sol.opts && this.sol.opts.reveal === false) && (this.checked || this.sent);
  };
  P.isMaster = function () { return this.showMaster && this.canReveal(); };

  P.toolbarHtml = function () {
    var self = this, tools = '';
    tools += '<button type="button" class="gm-pg-tool' + (this.tool === 'nushe' ? ' on' : '') + '" data-tool="nushe" aria-pressed="' + (this.tool === 'nushe') + '"><i class="bi bi-bookmark-fill" aria-hidden="true"></i> נושא</button>';
    tools += '<button type="button" class="gm-pg-tool' + (this.tool === 'shlav' ? ' on' : '') + '" data-tool="shlav" aria-pressed="' + (this.tool === 'shlav') + '"><i class="bi bi-bookmark" aria-hidden="true"></i> שלב</button>';
    GM.PAGE_TYPES.forEach(function (t) {
      var id = 'move:' + t.id, on = self.tool === id;
      tools += '<button type="button" class="gm-pg-tool gm-pg-mv' + (on ? ' on' : '') + '" data-tool="' + id + '" style="--c:' + t.color + '" aria-pressed="' + on + '" title="' + esc(t.help) + '"><b>' + esc(t.letter) + '</b> ' + esc(t.name) + '</button>';
    });
    tools += '<button type="button" class="gm-pg-tool' + (this.tool === 'erase' ? ' on' : '') + '" data-tool="erase" aria-pressed="' + (this.tool === 'erase') + '"><i class="bi bi-eraser" aria-hidden="true"></i> מחיקה</button>';
    var acts = '<button type="button" class="gm-btn gm-btn-sm" data-act="undo" ' + (this.hist.length ? '' : 'disabled') + '><i class="bi bi-arrow-counterclockwise"></i> ביטול</button>';
    if (this.canReveal()) acts += ' <button type="button" class="gm-btn gm-btn-sm" data-act="master"><i class="bi bi-eye"></i> הצג את מפת הרב</button>';
    if (this.role === 'student') {
      if (this.sol && !this.practice) acts += ' <button type="button" class="gm-btn gm-btn-sm" data-act="check"><i class="bi bi-check2-square"></i> בדוק אותי</button>';
      if (this.o.onSubmit && !this.sent) acts += ' <button type="button" class="gm-btn gm-btn-primary gm-btn-sm" data-act="submit"' + (this._sending ? ' disabled' : '') + '><i class="bi bi-send"></i> שלח לרב</button>';
    }
    acts += ' <button type="button" class="gm-btn gm-btn-sm" data-act="print"><i class="bi bi-printer"></i> הדפסה (A4)</button>';
    return '<div class="gm-pg-bar" role="toolbar" aria-label="כלי סימון הדף">' +
      '<div class="gm-pg-tools">' + tools + '</div>' +
      '<div class="gm-pg-acts">' + acts + '</div>' +
      '<div class="gm-pg-help" aria-live="polite">' + esc(this.role === 'student' && this.practice ? 'תרגול חופשי: בלי בדיקה ובלי ציון. ' : '') + esc(toolHint(this.tool)) + '</div></div>';
  };

  // ---------- צורת הדף מסריקה: כל עמוד הוא תמונה מהסריקה, ומעליה תיבה שקופה לכל מילה ----------
  // השורות, המילים והתיבות מ-words.json של העמוד (כתובות יחסיות 0-1). הסימון נשמר לפי אינדקס המילה בסוגיה, כמו בצורת הדף הרגילה.
  P.scanLoadAll = function () {
    var self = this, need = (this.scanCodes || []).filter(function (c) { return !GM.scanCache[c]; });
    if (!need.length || this._scanLoading || this.scanErr) return;
    this._scanLoading = true;
    Promise.all(need.map(function (c) { return GM.scanLoad(c); })).then(function () {
      self._scanLoading = false;
      if (!self._dead) self.render();
    }, function () {
      self._scanLoading = false; self.scanErr = true;
      if (!self._dead) self.render();
    });
  };

  P.scanHtml = function (res) {
    var self = this, master = this.isMaster(), role = this.role;
    var w = master ? this.sol : this.work, S = this.sol;
    var edit = !this.readOnly && role !== 'compare' && !master;
    var showGhost = !!(res && S && (S.opts ? S.opts.reveal !== false : true));
    var zoom = this.zoom || 1;
    var head = '';
    if (this.sugya.source || this.sugya.title) head = '<header class="gm-sheet-head"><b>' + esc(this.sugya.title || '') + '</b>' + (this.sugya.source ? ' <span>· ' + esc(this.sugya.source) + '</span>' : '') + '</header>';
    var bar = '<div class="gm-scan-bar" role="toolbar" aria-label="גודל התצוגה">' + [1, 1.5, 2].map(function (z) {
      return '<button type="button" class="gm-btn gm-btn-sm' + (zoom === z ? ' on' : '') + '" data-act="zoom" data-z="' + z + '" aria-pressed="' + (zoom === z) + '">' + Math.round(z * 100) + '%</button>';
    }).join('') + '<span class="gm-scan-hint">הגדילו לקריאה טובה יותר. בטלפון גוללים לצדדים.</span></div>';
    var legend = '<footer class="gm-pg-legend" aria-label="מקרא">' + GM.PAGE_TYPES.map(function (t) { return '<span class="gm-lg"><b style="--c:' + t.color + '">' + esc(t.letter) + '</b> ' + esc(t.name) + '</span>'; }).join('') + '</footer>';
    var wrapOpen = '<div class="gm-sheet gm-pg gm-scan-sheet' + (edit ? ' gm-pg-edit' : '') + '" dir="rtl" aria-label="דף הסוגיה">';
    if (this.scanErr) return wrapOpen + head + '<div class="gm-msg gm-msg-err" role="alert">הסריקה של הדף לא נטענה. רעננו את העמוד ונסו שוב.</div></div>';
    var codes = this.scanCodes || [];
    if (codes.some(function (c) { return !GM.scanCache[c]; })) {
      this.scanLoadAll();
      return wrapOpen + head + '<div class="gm-chart-empty" role="status">טוען את הדף…</div></div>';
    }
    // התאמה: כל עמוד בטקסט מול סריקה אחת (מספר שורות ומילים זהה)
    var pages = this.lines, pgs = [], off = 0, bad = null;
    if (pages.length !== codes.length) bad = 'מספר העמודים בטקסט (' + pages.length + ') לא תואם למספר הסריקות (' + codes.length + ').';
    for (var k = 0; !bad && k < codes.length; k++) {
      var d = GM.scanCache[codes[k]], nW = 0;
      pages[k].lines.forEach(function (ln) { nW += ln.words.length; });
      if (pages[k].lines.length !== d.lines.length || nW !== d.words.length) {
        bad = 'העמוד ' + (pages[k].label || (k + 1)) + ' לא תואם לסריקה (שורות ' + pages[k].lines.length + ' מול ' + d.lines.length + ', מילים ' + nW + ' מול ' + d.words.length + '). בחרו את העמוד שוב מהספרייה.';
        break;
      }
      pgs.push({ code: codes[k], label: pages[k].label, d: d, off: off, lines: pages[k].lines });
      off += nW;
    }
    if (bad) return wrapOpen + head + '<div class="gm-msg gm-msg-err" role="alert">' + esc(bad) + '</div></div>';
    // מיפויים לפי אינדקס מילה בסוגיה
    var nuAt = {}, shAt = {}, mvAt = {}, letterN = {}, ghostN = {}, ghostS = {}, ghostM = {};
    w.nushaot.forEach(function (x, k2) { nuAt[x.start] = { x: x, k: k2 }; });
    w.nushaot.forEach(function (x, k2) { x.shlavim.forEach(function (y, j) { shAt[y.start] = { y: y, k: k2, j: j, nu: x }; }); });
    w.moves.forEach(function (m) { mvAt[m.start] = m; });
    if (showGhost) {
      S.nushaot.forEach(function (x, k2) { if (res.miss['n' + x.start]) ghostN[x.start] = { x: x, k: k2 }; });
      S.nushaot.forEach(function (x) { x.shlavim.forEach(function (y, j) { if (res.miss['s' + y.start]) ghostS[y.start] = { y: y, nu: x, j: j }; }); });
      S.moves.forEach(function (m) { if (res.miss['m' + m.start + '|' + m.type]) ghostM[m.start] = m; });
    }
    function st(key) { return res ? (res.ok[key] ? ' gm-ok' : ' gm-bad') : ''; }
    w.nushaot.forEach(function (x, k2) { letterN[k2] = LETTERS[k2] || String(k2 + 1); });

    var out = '';
    pgs.forEach(function (pg) {
      var boxes = '', labels = '', pos = 0, lineLabels = {};
      // שורה: מרכז אנכי באחוזים של התמונה, וסידור של תוויות באותה שורה
      function lineY(m) { var L = pg.d.lines[m]; return (L.top + L.bottom) / 2 * 100; }
      function labelTop(m) {
        var n = lineLabels[m] || 0; lineLabels[m] = n + 1;
        return lineY(m) + n * 3.6;
      }
      pg.lines.forEach(function (ln, m) {
        ln.words.forEach(function (txt, j) {
          var g = pg.off + pos, bx = pg.d.words[pos];
          pos++;
          var cls = 'gm-w gm-sbox';
          var mk = '';
          if (shAt[g]) cls += ' gm-frame' + st('s' + g);
          if (nuAt[g] && !shAt[g]) cls += ' gm-frame-n' + st('n' + g);
          if (self.sel === g) cls += ' gm-sel';
          if (mvAt[g]) {
            var mv = mvAt[g], T2 = GM.PAGE_TYPE[mv.type];
            var mcls = res ? (res.ok['m' + g + '|' + mv.type] ? ' gm-ok' : ' gm-bad') : '';
            cls += mcls;   // הירוק והכתום גם על התיבה עצמה
            mk += '<sup class="gm-mk gm-scan-mk' + mcls + '" style="--c:' + T2.color + '" title="' + esc(T2.name) + '">' + esc(T2.letter) + '<span class="gm-sr"> ' + esc(T2.name) + '</span></sup>';
          }
          if (ghostM[g] && !mvAt[g]) {
            var gm2 = GM.PAGE_TYPE[ghostM[g].type];
            mk += '<sup class="gm-mk gm-scan-mk gm-ghost" style="--c:' + gm2.color + '" title="חסר אצלך: ' + esc(gm2.name) + '">' + esc(gm2.letter) + '<span class="gm-sr"> חסר: ' + esc(gm2.name) + '</span></sup>';
          }
          var sty = 'left:' + (bx.x0 * 100).toFixed(3) + '%;top:' + (bx.y0 * 100).toFixed(3) + '%;width:' + ((bx.x1 - bx.x0) * 100).toFixed(3) + '%;height:' + ((bx.y1 - bx.y0) * 100).toFixed(3) + '%';
          var tab = edit ? ' tabindex="' + (g === 0 ? 0 : -1) + '" role="button" aria-label="מילה ' + (g + 1) + '"' : '';
          boxes += '<span class="' + cls + '" data-i="' + g + '" style="' + sty + '"' + tab + '>' + mk + '</span>';
        });
      });
      // תוויות: נושאים בשוליים ימין, שלבים בשוליים שמאל (בטלפון: רשימה מתחת לתמונה)
      var seq = [];
      for (var g2 = pg.off; g2 < pg.off + pg.d.words.length; g2++) {
        if (nuAt[g2] || ghostN[g2] || shAt[g2] || ghostS[g2]) seq.push(g2);
      }
      var lineOfWord = {};
      var acc = 0;
      pg.lines.forEach(function (ln, m) { ln.words.forEach(function () { lineOfWord[acc++] = m; }); });
      seq.forEach(function (g3) {
        var m = lineOfWord[g3 - pg.off];
        if (nuAt[g3]) {
          var q = nuAt[g3], letter = letterN[q.k];
          var t = edit ? '<input type="text" class="gm-ti" data-kind="n" data-k="' + q.k + '" value="' + esc(q.x.title) + '" maxlength="120" placeholder="כותרת הנושא" aria-label="כותרת נושא ' + esc(letter) + '">'
            : (q.x.title ? '<span class="gm-nl-t">' + esc(q.x.title) + '</span>' : '');
          labels += '<div class="gm-scan-lab gm-scan-r gm-nl' + st('n' + g3) + '" style="top:' + labelTop(m).toFixed(3) + '%"><span class="gm-nl-h">נושא ' + esc(letter) + "'</span>" + t + '</div>';
        }
        if (ghostN[g3]) {
          var gq = ghostN[g3];
          labels += '<div class="gm-scan-lab gm-scan-r gm-nl gm-ghost" style="top:' + labelTop(m).toFixed(3) + '%"><span class="gm-nl-h">נושא ' + esc(LETTERS[gq.k] || '') + "'</span><span class=\"gm-nl-t\">חסר אצלך</span></div>";
        }
        if (shAt[g3]) {
          var sh = shAt[g3], nl = letterN[sh.k] || '', sl = LETTERS[sh.j] || String(sh.j + 1);
          var ts = edit ? '<input type="text" class="gm-ti" data-kind="s" data-k="' + sh.k + '" data-j="' + sh.j + '" value="' + esc(sh.y.title) + '" maxlength="120" placeholder="כותרת השלב" aria-label="כותרת שלב ' + esc(sl) + ' בנושא ' + esc(nl) + '">'
            : (sh.y.title ? '<span class="gm-sl-t">' + esc(sh.y.title) + '</span>' : '');
          labels += '<div class="gm-scan-lab gm-scan-l gm-sl' + st('s' + g3) + '" style="top:' + labelTop(m).toFixed(3) + '%"><b>שלב ' + esc(sl) + "'</b>" + ts + '</div>';
        }
        if (ghostS[g3]) {
          var gs = ghostS[g3];
          labels += '<div class="gm-scan-lab gm-scan-l gm-sl gm-ghost" style="top:' + labelTop(m).toFixed(3) + '%"><b>שלב ' + esc(LETTERS[gs.j] || '') + "'</b><span class=\"gm-sl-t\">חסר אצלך</span></div>";
        }
      });
      out += '<section class="gm-scan-pg" aria-label="עמוד ' + esc(pg.label || '') + '">' +
        (pg.label ? '<h3 class="gm-scan-pgh">' + esc(pg.label) + '</h3>' : '') +
        '<div class="gm-scan-wrap"><div class="gm-scan-stage" style="width:' + (zoom * 100) + '%">' +
        '<div class="gm-scan-box"><img class="gm-scan-img" src="scan/' + pg.code + '/page.png" alt="דף הסריקה ' + esc(pg.label || '') + '" width="' + pg.d.image.w + '" height="' + pg.d.image.h + '" decoding="async">' +
        '<div class="gm-scan-ov">' + boxes + '</div></div>' +
        '<div class="gm-scan-labels">' + labels + '</div>' +
        '</div></div></section>';
    });
    return wrapOpen + head + bar + '<div class="gm-pg-body gm-scan-body">' + out + '</div>' + legend + '</div>';
  };

  P.sheetHtml = function (res) {
    if (this.scanCodes) return this.scanHtml(res);
    var self = this, master = this.isMaster(), w = master ? this.sol : this.work, S = this.sol, role = this.role;
    var showGhost = !!(res && this.sol && (this.sol.opts ? this.sol.opts.reveal !== false : true));
    var edit = !this.readOnly && role !== 'compare' && !master;
    // מיפויים לפי מיקום
    var nuAt = {}, shAt = {}, mvAt = {}, lineOf = [], letterN = {}, ghostN = {}, ghostS = {}, ghostM = {};
    w.nushaot.forEach(function (x, k) { nuAt[x.start] = { x: x, k: k }; });
    w.nushaot.forEach(function (x, k) { x.shlavim.forEach(function (y, j) { shAt[y.start] = { y: y, k: k, j: j, nu: x }; }); });
    w.moves.forEach(function (m) { mvAt[m.start] = m; });
    if (showGhost) {
      S.nushaot.forEach(function (x, k) { if (res.miss['n' + x.start]) ghostN[x.start] = { x: x, k: k }; });
      S.nushaot.forEach(function (x) { x.shlavim.forEach(function (y, j) { if (res.miss['s' + y.start]) ghostS[y.start] = { y: y, nu: x, j: j }; }); });
      S.moves.forEach(function (m) { if (res.miss['m' + m.start + '|' + m.type]) ghostM[m.start] = m; });
    }
    function st(key) { return res ? (res.ok[key] ? ' gm-ok' : ' gm-bad') : ''; }
    // אותיות לשלבים: בתוך כל נושא, לפי הסדר
    w.nushaot.forEach(function (x, k) { letterN[k] = LETTERS[k] || String(k + 1); });

    var pagesHtml = '', gi = 0;
    this.lines.forEach(function (pg, pi) {
      if (pg.label) pagesHtml += '<div class="gm-pg-daf"><span>' + esc(pg.label) + '</span></div>';
      pg.lines.forEach(function (ln) {
        var rightCell = '', leftCell = '', words = '';
        var lineStart = ln.start, lineEnd = ln.start + ln.words.length;
        // נושאים שמתחילים בשורה
        for (var g = lineStart; g < lineEnd; g++) {
          if (nuAt[g]) {
            var q = nuAt[g], letter = letterN[q.k];
            var titleHtml = edit ? '<input type="text" class="gm-ti" data-kind="n" data-k="' + q.k + '" value="' + esc(q.x.title) + '" maxlength="120" placeholder="כותרת הנושא" aria-label="כותרת נושא ' + esc(letter) + '">'
              : (q.x.title ? '<span class="gm-nl-t">' + esc(q.x.title) + '</span>' : '');
            rightCell += '<div class="gm-nl' + st('n' + g) + '"><span class="gm-nl-h">נושא ' + esc(letter) + "'</span>" + titleHtml + '</div>';
          }
          if (ghostN[g]) {
            var gq = ghostN[g];
            rightCell += '<div class="gm-nl gm-ghost" title="חסר אצלך"><span class="gm-nl-h">נושא ' + esc(LETTERS[gq.k] || '') + "'</span><span class=\"gm-nl-t\">' חסר אצלך</span></div>";
          }
        }
        // שלבים שמתחילים בשורה (השלב מופיע בצד שמאל)
        for (var g2 = lineStart; g2 < lineEnd; g2++) {
          if (shAt[g2]) {
            var sh = shAt[g2], nl = letterN[sh.k] || '', sl = LETTERS[sh.j] || String(sh.j + 1);
            var shTitle = edit ? '<input type="text" class="gm-ti" data-kind="s" data-k="' + sh.k + '" data-j="' + sh.j + '" value="' + esc(sh.y.title) + '" maxlength="120" placeholder="כותרת השלב" aria-label="כותרת שלב ' + esc(sl) + ' בנושא ' + esc(nl) + '">'
              : (sh.y.title ? '<span class="gm-sl-t">' + esc(sh.y.title) + '</span>' : '');
            leftCell += '<div class="gm-sl' + st('s' + g2) + '"><b>שלב ' + esc(sl) + "'</b>" + shTitle + '</div>';
          }
          if (ghostS[g2]) {
            var gs = ghostS[g2];
            leftCell += '<div class="gm-sl gm-ghost" title="חסר אצלך"><b>שלב ' + esc(LETTERS[gs.j] || '') + "'</b><span class=\"gm-sl-t\">חסר אצלך</span></div>";
          }
        }
        // מילים
        for (var m = lineStart; m < lineEnd; m++) {
          var txt = ln.words[m - lineStart], cls = 'gm-w';
          var mk = '';
          if (shAt[m]) cls += ' gm-frame' + st('s' + m);
          if (nuAt[m] && !shAt[m]) cls += ' gm-frame-n' + st('n' + m);
          if (self.sel === m) cls += ' gm-sel';
          if (mvAt[m]) {
            var mv = mvAt[m], T2 = GM.PAGE_TYPE[mv.type];
            var mcls = res ? (res.ok['m' + m + '|' + mv.type] ? ' gm-ok' : ' gm-bad') : '';
            mk += '<sup class="gm-mk' + mcls + '" style="--c:' + T2.color + '" title="' + esc(T2.name) + '">' + esc(T2.letter) + '<span class="gm-sr"> ' + esc(T2.name) + '</span></sup>';
          }
          if (ghostM[m] && !mvAt[m]) {
            var gm2 = GM.PAGE_TYPE[ghostM[m].type];
            mk += '<sup class="gm-mk gm-ghost" style="--c:' + gm2.color + '" title="חסר אצלך: ' + esc(gm2.name) + '">' + esc(gm2.letter) + '<span class="gm-sr"> חסר: ' + esc(gm2.name) + '</span></sup>';
          }
          var tab = edit ? ' tabindex="' + (m === 0 ? 0 : -1) + '" role="button" aria-label="מילה ' + (m + 1) + ': ' + esc(txt) + '"' : '';
          words += '<span class="' + cls + '" data-i="' + m + '"' + tab + '>' + mk + esc(txt) + '</span> ';
        }
        // מספר שורה (מופיע בכל שורה, כמו בדף)
        lineOf.push(ln);
        pagesHtml += '<div class="gm-ln" data-line="' + ln.n + '"><div class="gm-ln-r">' + rightCell + '</div>' +
          '<div class="gm-ln-t' + (ln.words.length <= 3 ? ' gm-ln-short' : '') + '">' + words + '</div><div class="gm-ln-n" aria-hidden="true">' + ln.n + '</div>' +
          '<div class="gm-ln-l">' + leftCell + '</div></div>';
      });
    });
    var legend = GM.PAGE_TYPES.map(function (t) { return '<span class="gm-lg"><b style="--c:' + t.color + '">' + esc(t.letter) + '</b> ' + esc(t.name) + '</span>'; }).join('');
    var head = '';
    if (this.sugya.source || this.sugya.title) head = '<header class="gm-sheet-head"><b>' + esc(this.sugya.title || '') + '</b>' + (this.sugya.source ? ' <span>· ' + esc(this.sugya.source) + '</span>' : '') + '</header>';
    return '<div class="gm-sheet gm-pg' + (edit ? ' gm-pg-edit' : '') + '" dir="rtl" aria-label="דף הסוגיה">' + head +
      '<div class="gm-pg-body">' + pagesHtml + '</div>' +
      '<footer class="gm-pg-legend" aria-label="מקרא">' + legend + '</footer></div>';
  };

  // ---------- תצוגה לרב: מרכז תוצאות (עבודת תלמיד מול פתרון) ----------
  GM.pageCompare = function (sugya, work, root) {
    var pg = new Page(root, { sugya: sugya, role: 'compare', work: work });
    return pg;
  };
})();
