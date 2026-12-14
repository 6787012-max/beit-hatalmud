// sd-teacher.js — מסך הרב של "סדורה משנתו": רשימת משימות, עורך סימון, הפעלה עם קוד, ניסיונות.
// הסימון עצמו משתמש באותן פונקציות (SD.toggleSugya / toggleTopic / toggleRed) שהתלמיד משתמש בהן.
(function () {
  'use strict';
  var SD = window.SD, esc = SD.esc, LS = SD.LS;
  var app = document.getElementById('app');
  var HEB = 'אבגדהוזחטיכלמנסעפצקרשת';
  var me = null, filter = 'all', E = null, listCache = [];

  // מצב לילה/יום
  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();
  if (SD.isLocal()) document.getElementById('modeBanner').hidden = false;

  function fmtDate(iso) { try { return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return iso || ''; } }
  function studentUrl(code) {
    var base = location.href.replace(/[?#].*$/, '').replace(/teacher\.html$/, 'index.html');
    return base + '?code=' + code + (SD.isLocal() ? '&demo=1' : '');
  }
  function say(el, t, kind) { SD.say(el, t, kind); }

  // ---------- כניסה ----------
  async function boot() {
    try { me = await SD.tapi.me(); }
    catch (e) {
      if (e.kind === 'nologin') {
        app.innerHTML = '<div class="sd-panel sd-center"><h2>צריך להתחבר</h2>' +
          '<p>מסך הרב פתוח רק לאנשי צוות מחוברים. התחבר באתר הראשי, ואז פתח את "סדורה משנתו" מתוכו באותה לשונית.</p>' +
          '<a class="sd-btn sd-btn-primary" href="../index.html"><i class="bi bi-box-arrow-in-left"></i> לאתר הראשי להתחברות</a></div>';
      } else {
        app.innerHTML = '<div class="sd-panel sd-err sd-center">' + esc(SD.errText(e)) + '<div style="margin-top:10px"><button class="sd-btn" id="rt">נסה שוב</button></div></div>';
        document.getElementById('rt').addEventListener('click', boot);
      }
      return;
    }
    if (!me.local && !me.role) {
      app.innerHTML = '<div class="sd-panel sd-err sd-center">אין לחשבון הזה הרשאת צוות פעילה.</div>';
      return;
    }
    showList();
  }

  // ---------- רשימה ----------
  async function showList(note) {
    E = null;
    app.innerHTML = '<div class="sd-panel sd-t-wrap">' +
      '<div class="sd-t-head"><h2>המשימות</h2><select id="flt" aria-label="סינון"><option value="all">כולן</option><option value="mine">שלי</option></select>' +
      '<button class="sd-btn sd-btn-primary" id="newS"><i class="bi bi-plus-lg"></i> משימה חדשה</button></div>' +
      '<div id="stat" class="sd-msg" role="status">' + esc(note || 'טוען…') + '</div><div id="lst" class="sd-t-list"></div></div>';
    document.getElementById('flt').value = filter;
    document.getElementById('flt').addEventListener('change', function () { filter = this.value; showList(); });
    document.getElementById('newS').addEventListener('click', function () { showEdit(null); });
    var list;
    try { list = await SD.tapi.list(); } catch (e) { say(document.getElementById('stat'), SD.errText(e), 'err'); return; }
    listCache = list;
    say(document.getElementById('stat'), note || '');
    if (filter === 'mine') list = list.filter(function (s) { return s.created_by === me.id; });
    if (!list.length) { document.getElementById('lst').innerHTML = '<div class="sd-empty">אין עדיין משימות. לחצו "משימה חדשה".</div>'; return; }
    document.getElementById('lst').innerHTML = list.map(function (s) {
      var practice = !!(s.answer && s.answer.opts && (s.answer.opts.practice === true || s.answer.opts.practice === 'true'));
      var n = s.answer && s.answer.sugyot ? s.answer.sugyot.length : 0;
      var complete = practice || n > 0;
      var st = !complete ? '<span class="sd-pill">טיוטה</span>' : (s.active ? '<span class="sd-pill sd-on">פעילה</span>' : '<span class="sd-pill sd-off">כבויה</span>');
      return '<div class="sd-t-item" data-id="' + esc(s.id) + '"><div class="sd-grow"><h3>' + esc(s.title) + '</h3>' +
        '<div class="sd-meta">' + (s.source ? '<span>' + esc(s.source) + '</span>' : '') +
        '<span class="sd-code" title="קוד משימה">' + esc(s.task_code || '—') + '</span>' + st +
        (practice ? '<span class="sd-pill">תרגול חופשי</span>' : '') +
        '<span>סוגיות: ' + n + '</span><span>הגשות: ' + (s.attempts || 0) + '</span></div></div>' +
        '<div class="sd-t-btns">' +
        '<button class="sd-btn sd-btn-sm" data-a="edit"><i class="bi bi-pencil"></i> עריכה</button>' +
        '<button class="sd-btn sd-btn-sm" data-a="res"><i class="bi bi-clipboard-check"></i> ניסיונות</button>' +
        (complete ? '<button class="sd-btn sd-btn-sm" data-a="toggle">' + (s.active ? '<i class="bi bi-pause-circle"></i> כיבוי' : '<i class="bi bi-play-circle"></i> הפעלה') + '</button>' : '') +
        (s.created_by === me.id || me.isAdmin || me.local ? '<button class="sd-btn sd-btn-sm sd-btn-warn" data-a="del"><i class="bi bi-trash"></i> מחיקה</button>' : '') +
        '</div></div>';
    }).join('');
    document.getElementById('lst').addEventListener('click', onListClick);
  }

  async function onListClick(e) {
    var b = e.target.closest('[data-a]'); if (!b) return;
    var item = b.closest('[data-id]'), id = item.getAttribute('data-id');
    var s = listCache.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    var a = b.getAttribute('data-a');
    if (a === 'edit') return showEdit(s);
    if (a === 'res') return showAttempts(s);
    if (a === 'toggle') {
      b.disabled = true;
      try { await SD.tapi.setActive(id, !s.active, !!s.task_code); showList(s.active ? 'הכבייה נשמרה.' : 'המשימה הופעלה.'); }
      catch (err) { showList(SD.errText(err)); }
      return;
    }
    if (a === 'del') {
      if (!window.confirm('למחוק את המשימה "' + s.title + '" וכל ההגשות שלה? אי אפשר לשחזר.')) return;
      try { await SD.tapi.remove(id); showList('המשימה נמחקה.'); }
      catch (err) { showList(SD.errText(err)); }
    }
  }

  // ---------- עורך ----------
  function blankE(s) {
    var a = s && s.answer ? s.answer : {};
    var st = a.steps || {};
    var practice = !!(a.opts && (a.opts.practice === true || a.opts.practice === 'true'));
    return {
      id: s ? s.id : null, task_code: s ? s.task_code : null, active: !!(s && s.active),
      title: s ? s.title : '', source: s ? (s.source || '') : '', instructions: s ? (s.instructions || '') : '',
      heading: a.heading || '', level2: a.level2 === 'קטע' ? 'קטע' : 'נושא',
      steps: { topics: st.topics !== false, speakers: st.speakers === true },
      practice: practice, tol: a.opts && a.opts.tolerance != null ? Number(a.opts.tolerance) : 2,
      credit: !!(a.opts && a.opts.credit === 'wikisource'),
      body: s ? s.body : '', words: SD.tokenize(s ? s.body : ''),
      amudim: SD.sortedAmudim(a.amudim),
      sugyot: (a.sugyot || []).map(function (x) { return { w: x.w, name: x.name || '', topics: (x.topics || []).map(function (t) { return { w: t.w, desc: t.desc || '' }; }) }; }),
      speakers: (a.speakers || []).map(function (r) { return [r[0], r[1]]; }),
      mode: 'amud', pendingW: null, origBody: s ? s.body : ''
    };
  }

  function showEdit(s) {
    E = blankE(s);
    SD.normalize(E);
    app.innerHTML = '<div class="sd-t-edit">' +
      '<div class="sd-t-bar"><button class="sd-btn sd-btn-sm" id="back"><i class="bi bi-arrow-right"></i> לרשימה</button>' +
      '<strong id="eTitle"></strong><span id="eCode"></span><span class="sd-grow"></span><span id="eMsg" class="sd-msg" role="status"></span></div>' +
      '<details class="sd-t-set" open><summary>הגדרות המשימה והגמרא</summary><div class="sd-t-set-in">' +
      '<div class="sd-row"><div class="sd-field"><label class="sd-lbl" for="fTitle">כותרת</label><input id="fTitle" maxlength="200" type="text"></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="fSource">מקור (לתלמיד)</label><input id="fSource" maxlength="200" type="text"></div></div>' +
      '<div class="sd-row"><div class="sd-field"><label class="sd-lbl" for="fHead">כותרת הטבלה</label><input id="fHead" maxlength="200" type="text"></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="fL2">השם לרמה השנייה</label><select id="fL2"><option value="נושא">נושא</option><option value="קטע">קטע</option></select></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="fTol">סטייה מותרת (מילים)</label><input id="fTol" type="number" min="0" max="5" step="1"></div></div>' +
      '<div class="sd-row sd-checks"><label><input type="checkbox" id="fTop"> שלב נושאים</label><label><input type="checkbox" id="fSpk"> שלב מי אומר</label>' +
      '<label><input type="checkbox" id="fPr"> תרגול חופשי (בלי ציון)</label><label><input type="checkbox" id="fCr"> נוסח מוויקיטקסט (מציג קרדיט)</label></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="fIns">הוראות לתלמיד (לא חובה)</label><textarea id="fIns" maxlength="1000" rows="2"></textarea></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="fBody">הגמרא (מודבקת כאן)</label><textarea id="fBody" rows="4" maxlength="20000"></textarea>' +
      '<div><button class="sd-btn sd-btn-sm" id="fSplit"><i class="bi bi-scissors"></i> פיצול למילים</button> <span id="fSplitInfo" class="sd-hint"></span></div></div>' +
      '</div></details>' +
      '<div class="sd-t-modes" role="group" aria-label="מצב סימון">' +
      '<button class="sd-btn sd-seg" data-mode="amud">עמוד</button><button class="sd-btn sd-seg" data-mode="sugya">סוגיא</button>' +
      '<button class="sd-btn sd-seg" data-mode="topic">נושא</button><button class="sd-btn sd-seg" data-mode="red" id="segRed">מי אומר</button>' +
      '<button class="sd-btn sd-btn-sm" id="clearMarks"><i class="bi bi-eraser"></i> נקה סימונים</button></div>' +
      '<div class="sd-t-cols"><section class="sd-text" id="tText" aria-label="הגמרא"></section><aside class="sd-side" id="tSide"></aside></div>' +
      '<div class="sd-foot"><div class="sd-acts" id="tActs"></div></div>' +
      '</div>';
    fillForm();
    bindEdit();
    renderEdit();
  }

  function fillForm() {
    var q = function (id) { return document.getElementById(id); };
    q('fTitle').value = E.title; q('fSource').value = E.source; q('fHead').value = E.heading;
    q('fL2').value = E.level2; q('fTol').value = E.tol; q('fTop').checked = E.steps.topics; q('fSpk').checked = E.steps.speakers;
    q('fPr').checked = E.practice; q('fCr').checked = E.credit; q('fIns').value = E.instructions; q('fBody').value = E.body;
    q('fSplitInfo').textContent = E.words.length ? 'יש ' + E.words.length + ' מילים' : '';
    q('eTitle').textContent = E.id ? 'עריכה: ' + E.title : 'משימה חדשה';
    q('eCode').innerHTML = E.task_code ? '<span class="sd-code">' + esc(E.task_code) + '</span>' : '';
    q('segRed').hidden = !E.steps.speakers;
  }

  function bindEdit() {
    var q = function (id) { return document.getElementById(id); };
    q('back').addEventListener('click', function () { showList(); });
    q('fTitle').addEventListener('input', function () { E.title = this.value; });
    q('fSource').addEventListener('input', function () { E.source = this.value; });
    q('fHead').addEventListener('input', function () { E.heading = this.value; });
    q('fIns').addEventListener('input', function () { E.instructions = this.value; });
    q('fL2').addEventListener('change', function () { E.level2 = this.value; renderEdit(); });
    q('fTol').addEventListener('input', function () { E.tol = Math.max(0, Math.min(5, Math.round(Number(this.value) || 0))); });
    q('fTop').addEventListener('change', function () { E.steps.topics = this.checked; renderEdit(); });
    q('fSpk').addEventListener('change', function () { E.steps.speakers = this.checked; if (!this.checked && E.mode === 'red') E.mode = 'amud'; fillForm(); renderEdit(); });
    q('fPr').addEventListener('change', function () { E.practice = this.checked; });
    q('fCr').addEventListener('change', function () { E.credit = this.checked; });
    q('fSplit').addEventListener('click', splitBody);
    bindModes();
    q('clearMarks').addEventListener('click', function () {
      if (!E.sugyot.length && !E.speakers.length && !E.amudim.length) return;
      if (!window.confirm('למחוק את כל הסימונים (עמודים, סוגיות, נושאים ואומרים)?')) return;
      E.amudim = []; E.sugyot = []; E.speakers = []; E.pendingW = null; renderEdit();
    });
    q('tText').addEventListener('click', onEditTextClick);
    q('tSide').addEventListener('click', onEditSideClick);
    q('tSide').addEventListener('input', onEditSideInput);
    q('tActs').addEventListener('click', onEditAct);
  }
  function bindModes() {
    document.querySelectorAll('.sd-seg').forEach(function (b) {
      b.addEventListener('click', function () { E.mode = b.getAttribute('data-mode'); E.pendingW = null; renderEdit(); });
    });
    renderModes();
  }
  function renderModes() {
    document.querySelectorAll('.sd-seg').forEach(function (b) {
      var on = b.getAttribute('data-mode') === E.mode;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('sd-seg-on', on);
    });
  }

  function splitBody() {
    var ta = document.getElementById('fBody'), text = ta.value;
    var words = SD.tokenize(text);
    if (!words.length) { say(document.getElementById('eMsg'), 'הדביקו קודם את הגמרא.', 'err'); return; }
    if (text.length > 20000) { say(document.getElementById('eMsg'), 'הטקסט ארוך מדי (מעל 20,000 תווים).', 'err'); return; }
    var hasMarks = E.amudim.length || E.sugyot.length || E.speakers.length;
    if (E.words.length && SD.cleanBody(text) !== SD.cleanBody(E.body) && hasMarks) {
      if (!window.confirm('שינוי הטקסט ימחק את כל הסימונים שעשיתם. להמשיך?')) return;
    }
    E.body = text; E.words = words; E.amudim = []; E.sugyot = []; E.speakers = []; E.pendingW = null;
    document.getElementById('fSplitInfo').textContent = 'יש ' + words.length + ' מילים';
    say(document.getElementById('eMsg'), 'הטקסט פוצל. עכשיו מסמנים.', 'ok');
    renderEdit();
  }

  function nextAmud() {
    var last = E.amudim[E.amudim.length - 1];
    if (!last) return { daf: 'ב', amud: 'א' };
    if (last.amud === 'א') return { daf: last.daf, amud: 'ב' };
    var i = HEB.indexOf(last.daf);
    return { daf: i >= 0 && i + 1 < HEB.length ? HEB.charAt(i + 1) : '', amud: 'א' };
  }

  function onEditTextClick(e) {
    var el = e.target.closest('[data-i]'); if (!el) return;
    var i = Number(el.getAttribute('data-i'));
    if (E.mode === 'amud') { E.pendingW = i; renderEdit(); return; }
    if (E.mode === 'sugya') { E.sugyot = SD.toggleSugya(E, i).sugyot; renderEdit(); return; }
    if (E.mode === 'topic') {
      var r = SD.toggleTopic(E, i);
      if (!r.changed) { say(document.getElementById('eMsg'), r.why === 'before' ? 'נושא מסמנים בתוך סוגיא. קודם סמנו תחילת סוגיא.' : 'זו כבר תחילת סוגיא.', 'info'); return; }
      E.sugyot = r.data.sugyot; renderEdit(); return;
    }
    if (E.mode === 'red') { SD.toggleRed(E, i); renderEdit(); }
  }

  function onEditSideClick(e) {
    var t = e.target;
    var sv = t.closest('[data-save-amud]');
    if (sv) {
      var daf = document.getElementById('pDaf').value.trim(), amud = document.getElementById('pAmud').value;
      if (!daf || daf.length > 4) { say(document.getElementById('eMsg'), 'כתבו את האות של הדף (למשל ב).', 'err'); return; }
      var w = E.pendingW;
      E.amudim = E.amudim.filter(function (a) { return a.w !== w; }).concat([{ w: w, daf: daf, amud: amud }]);
      E.amudim = SD.sortedAmudim(E.amudim);
      E.pendingW = null;
      renderEdit();
      return;
    }
    if (t.closest('[data-cancel-amud]')) { E.pendingW = null; renderEdit(); return; }
    var da = t.closest('[data-del-amud]');
    if (da) { var w2 = Number(da.getAttribute('data-del-amud')); E.amudim = E.amudim.filter(function (a) { return a.w !== w2; }); renderEdit(); return; }
    var ds = t.closest('[data-del-sug]');
    if (ds) { var k = Number(ds.getAttribute('data-del-sug')), s = E.sugyot[k]; if (s) { E.sugyot = SD.toggleSugya(E, s.w).sugyot; renderEdit(); } return; }
    var dt = t.closest('[data-del-top]');
    if (dt) { var tw = Number(dt.getAttribute('data-del-top')); var rr = SD.toggleTopic(E, tw); if (rr.changed) { E.sugyot = rr.data.sugyot; renderEdit(); } return; }
    var dr = t.closest('[data-del-run]');
    if (dr) { var idx = Number(dr.getAttribute('data-del-run')), run = E.speakers[idx]; if (run) { var set = SD.setOf(E.speakers); for (var i = run[0]; i <= run[1]; i++) delete set[i]; E.speakers = SD.runsFrom(set); renderEdit(); } return; }
    var go = t.closest('[data-goto]');
    if (go) { var el = document.querySelector('#tText [data-i="' + go.getAttribute('data-goto') + '"]'); if (el) el.scrollIntoView({ block: 'center' }); }
  }
  function onEditSideInput(e) {
    var t = e.target;
    if (t.hasAttribute('data-sug')) { var s = E.sugyot[Number(t.getAttribute('data-sug'))]; if (s) s.name = t.value.slice(0, 200); }
    else if (t.hasAttribute('data-top')) {
      var p = t.getAttribute('data-top').split(':'), sg = E.sugyot[Number(p[0])];
      if (sg && sg.topics[Number(p[1])]) sg.topics[Number(p[1])].desc = t.value.slice(0, 300);
    }
  }

  function renderEdit() {
    renderModes();
    var txt = document.getElementById('tText'), words = E.words;
    if (!words.length) {
      txt.innerHTML = '<p class="sd-hint">עדיין אין גמרא. הדביקו אותה בתיבה "הגמרא" ולחצו "פיצול למילים".</p>';
    } else {
      var v = SD.viewOf(E, { topics: true, speakers: E.steps.speakers });
      var extra = { pre: E.sugyot.length > 0 };
      if (E.mode === 'amud' && E.pendingW !== null) extra.focus = E.pendingW;
      txt.innerHTML = SD.textHTML(words, E.amudim, v, extra);
    }
    var side = [];
    if (E.mode === 'amud' && E.pendingW !== null) {
      var nx = nextAmud();
      var have = E.amudim.filter(function (a) { return a.w === E.pendingW; })[0];
      side.push('<div class="sd-block"><div class="sd-bh">עמוד שמתחיל במילה ' + (E.pendingW + 1) + '</div>' +
        '<div class="sd-row"><div class="sd-field"><label class="sd-lbl" for="pDaf">דף</label><input id="pDaf" type="text" maxlength="4" value="' + esc(have ? have.daf : nx.daf) + '"></div>' +
        '<div class="sd-field"><label class="sd-lbl" for="pAmud">עמוד</label><select id="pAmud"><option value="א"' + ((have ? have.amud : nx.amud) === 'א' ? ' selected' : '') + '>א</option><option value="ב"' + ((have ? have.amud : nx.amud) === 'ב' ? ' selected' : '') + '>ב</option></select></div></div>' +
        '<div class="sd-acts-in"><button class="sd-btn sd-btn-primary sd-btn-sm" data-save-amud="1">שמור עמוד</button> <button class="sd-btn sd-btn-sm" data-cancel-amud="1">ביטול</button></div></div>');
    }
    side.push('<h3 class="sd-sh">עמודים</h3>');
    if (!E.amudim.length) side.push('<p class="sd-hint">בחרו מצב "עמוד" ולחצו על המילה שבה מתחיל עמוד.</p>');
    E.amudim.forEach(function (a) {
      side.push('<div class="sd-item"><button class="sd-letter sd-l-sug" data-goto="' + a.w + '">' + esc(a.daf) + '</button><span class="sd-grow">' + esc(SD.amudLabel(a)) + '</span>' +
        '<button class="sd-btn sd-btn-sm" data-del-amud="' + a.w + '" aria-label="מחק עמוד"><i class="bi bi-x-lg"></i></button></div>');
    });
    side.push('<h3 class="sd-sh">סוגיות (' + E.sugyot.length + ')</h3>');
    if (!E.sugyot.length) side.push('<p class="sd-hint">בחרו מצב "סוגיא" ולחצו על המילה שבה מתחילה סוגיא.</p>');
    E.sugyot.forEach(function (s, k) {
      side.push('<div class="sd-block"><div class="sd-item"><button class="sd-letter sd-l-sug" data-goto="' + s.w + '">' + SD.letter(k + 1) + '</button>' +
        '<label class="sd-grow"><span class="sd-lbl">שם הסוגיא</span><input type="text" maxlength="200" data-sug="' + k + '" value="' + esc(s.name) + '"></label>' +
        '<button class="sd-btn sd-btn-sm" data-del-sug="' + k + '" aria-label="מחק סוגיא"><i class="bi bi-x-lg"></i></button></div>');
      if (E.steps.topics) {
        s.topics.forEach(function (t, j) {
          side.push('<div class="sd-item sd-sub"><button class="sd-letter sd-l-top" data-goto="' + t.w + '">' + SD.letter(j + 1) + '</button>' +
            '<label class="sd-grow"><span class="sd-lbl">פירוט הנושא' + (j === 0 ? ' (תחילת הסוגיא)' : '') + '</span><input type="text" maxlength="300" data-top="' + k + ':' + j + '" value="' + esc(t.desc) + '"></label>' +
            (j === 0 ? '<span class="sd-ph"></span>' : '<button class="sd-btn sd-btn-sm" data-del-top="' + t.w + '" aria-label="מחק נושא"><i class="bi bi-x-lg"></i></button>') + '</div>');
        });
      }
      side.push('</div>');
    });
    if (E.steps.speakers) {
      side.push('<h3 class="sd-sh">אומרים (' + E.speakers.length + ')</h3>');
      E.speakers.forEach(function (r, k) {
        var txt2 = words.slice(r[0], r[1] + 1).join(' ');
        side.push('<div class="sd-item"><button class="sd-letter sd-l-red" data-goto="' + r[0] + '">' + (k + 1) + '</button><span class="sd-grow sd-runtxt">' + esc(txt2.length > 80 ? txt2.slice(0, 80) + '…' : txt2) + '</span>' +
          '<button class="sd-btn sd-btn-sm" data-del-run="' + k + '" aria-label="מחק טווח"><i class="bi bi-x-lg"></i></button></div>');
      });
    }
    document.getElementById('tSide').innerHTML = side.join('');
    renderActs();
  }

  function renderActs() {
    var st = E.active ? '<span class="sd-pill sd-on">פעילה, השינויים מופיעים לתלמידים מיד</span>' : '';
    document.getElementById('tActs').innerHTML = st +
      '<button class="sd-btn" data-act="draft"><i class="bi bi-floppy"></i> שמור טיוטה</button>' +
      '<button class="sd-btn sd-btn-primary" data-act="activate"><i class="bi bi-play-circle"></i> שמור והפעל</button>';
  }

  // בניית התשובה לשמירה, מאמתת את הגבולות שה-DB דורש
  function buildAnswer() {
    var sugs = E.sugyot.slice().sort(SD.byW);
    var ans = {
      mode: 'sdura', level2: E.level2, heading: E.heading.trim() || undefined,
      steps: { sugyot: true, topics: E.steps.topics, speakers: E.steps.speakers },
      amudim: SD.sortedAmudim(E.amudim).map(function (a) { return { w: a.w, daf: a.daf, amud: a.amud }; }),
      sugyot: sugs.map(function (s) { return { w: s.w, name: s.name, topics: s.topics.map(function (t) { return { w: t.w, desc: t.desc }; }) }; }),
      speakers: E.speakers.map(function (r) { return [r[0], r[1]]; }),
      opts: { practice: E.practice, tolerance: E.tol }
    };
    if (E.credit) ans.opts.credit = 'wikisource';
    if (!ans.heading) delete ans.heading;
    return ans;
  }

  async function onEditAct(e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act'), msg = document.getElementById('eMsg');
    var title = E.title.trim();
    if (!title) { say(msg, 'כתבו כותרת למשימה.', 'err'); return; }
    if (!E.words.length) { say(msg, 'הדביקו את הגמרא ופצלו למילים.', 'err'); return; }
    if (E.instructions.length > 1000) { say(msg, 'ההוראות ארוכות מדי (עד 1000 תווים).', 'err'); return; }
    if (E.body.length > 20000) { say(msg, 'הטקסט ארוך מדי (מעל 20,000 תווים).', 'err'); return; }
    var activate = act === 'activate';
    var ans = buildAnswer();
    if (activate && !E.practice && !ans.sugyot.length) { say(msg, 'כדי להפעיל צריך לפחות סוגיא אחת בפתרון (או תרגול חופשי).', 'err'); return; }
    if (activate && !E.practice && E.steps.speakers && !ans.speakers.length) {
      if (!window.confirm('שלב "מי אומר" פעיל אבל לא סימנתם אומרים. התלמידים לא יבדקו את השלב הזה. להמשיך?')) return;
    }
    if (JSON.stringify(ans).length > 120000) { say(msg, 'הפתרון גדול מדי.', 'err'); return; }
    var row = { id: E.id, title: title, source: E.source.trim() || null, body: E.body, instructions: E.instructions.trim() || null, answer: ans,
      active: activate ? true : (E.active && !!E.task_code), task_code: E.task_code };
    if (activate && E.practice === false && !ans.sugyot.length) row.active = false;
    say(msg, 'שומר…', 'info');
    var btns = document.querySelectorAll('#tActs button'); btns.forEach(function (x) { x.disabled = true; });
    try {
      var saved = await SD.tapi.save(row, me.id);
      E.id = saved.id; E.task_code = saved.task_code || E.task_code; E.active = !!saved.active;
      E.origBody = E.body;
      if (activate && saved.active && saved.task_code) {
        say(msg, 'נשמר והופעל.', 'ok');
        renderEdit();
        document.getElementById('eCode').innerHTML = '<span class="sd-code sd-code-big">' + esc(saved.task_code) + '</span>';
        var link = studentUrl(saved.task_code);
        var box = document.createElement('div');
        box.className = 'sd-note';
        box.innerHTML = 'קוד המשימה לתלמידים: <b class="sd-code">' + esc(saved.task_code) + '</b><br>קישור ישיר: <span dir="ltr">' + esc(link) + '</span>';
        document.getElementById('tSide').prepend(box);
      } else {
        say(msg, activate ? 'נשמר (לא הופעל).' : 'הטיוטה נשמרה.', 'ok');
        renderEdit();
      }
    } catch (err) {
      say(msg, SD.errText(err), 'err');
      btns.forEach(function (x) { x.disabled = false; });
    }
  }

  // ---------- ניסיונות ----------
  async function showAttempts(s) {
    var words = SD.tokenize(s.body);
    app.innerHTML = '<div class="sd-panel sd-t-wrap"><div class="sd-t-head"><button class="sd-btn sd-btn-sm" id="back"><i class="bi bi-arrow-right"></i> לרשימה</button>' +
      '<h2 class="sd-grow">ניסיונות: ' + esc(s.title) + '</h2><span class="sd-code">' + esc(s.task_code || '') + '</span></div>' +
      '<div id="stat" class="sd-msg" role="status">טוען…</div><div id="aList"></div><div id="aView" hidden></div></div>';
    document.getElementById('back').addEventListener('click', function () { showList(); });
    var list;
    try { list = await SD.tapi.attempts(s.id); } catch (err) { say(document.getElementById('stat'), SD.errText(err), 'err'); return; }
    say(document.getElementById('stat'), list.length ? '' : 'עדיין אין הגשות.');
    if (!list.length) return;
    var rows = list.map(function (a, i) {
      var practice = a.score == null;
      var shown = a.work && a.work.shown ? Object.keys(a.work.shown).filter(function (k) { return a.work.shown[k]; }).length > 0 : false;
      return '<tr><td>' + esc(a.student_name) + '</td><td>' + esc(a.class_name || '') + '</td><td>' + esc(fmtDate(a.created_at)) + '</td>' +
        '<td>' + (practice ? 'תרגול' : esc(a.score)) + '</td><td>' + esc(a.tries) + '</td><td>' + esc(Math.round(a.seconds / 60)) + ' דק׳</td>' +
        '<td>' + (shown ? 'כן' : '') + '</td><td><button class="sd-btn sd-btn-sm" data-idx="' + i + '"><i class="bi bi-table"></i> פתיחת הטבלה</button></td></tr>';
    }).join('');
    document.getElementById('aList').innerHTML = '<table class="sd-t-tbl"><thead><tr><th>שם</th><th>שיעור</th><th>תאריך</th><th>ציון</th><th>בדיקות</th><th>זמן</th><th>הציג תשובות</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
    document.getElementById('aList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-idx]'); if (!b) return;
      showAttemptTable(s, words, list[Number(b.getAttribute('data-idx'))]);
    });
  }

  function showAttemptTable(s, words, a) {
    var view = document.getElementById('aView');
    document.getElementById('aList').hidden = true;
    view.hidden = false;
    var ans = s.answer || {};
    var work = a.work || {};
    var data = { sugyot: work.sugyot || [], speakers: work.speakers || [] };
    view.innerHTML = '<div class="sd-t-head sd-noprint"><button class="sd-btn sd-btn-sm" id="aBack"><i class="bi bi-arrow-right"></i> לרשימת התלמידים</button>' +
      '<button class="sd-btn" id="aPrint"><i class="bi bi-printer"></i> הדפס</button></div>' +
      '<div class="sd-print-head">סדורה משנתו · ' + esc(s.title) + '<br>שם: ' + esc(a.student_name) + (a.class_name ? ' · שיעור: ' + esc(a.class_name) : '') +
      ' · תאריך: ' + esc(fmtDate(a.created_at)) + (a.score != null ? ' · ציון: ' + esc(a.score) : ' · תרגול') + '</div>' +
      SD.tableHTML(words, ans, data);
    document.getElementById('aBack').addEventListener('click', function () { view.hidden = true; document.getElementById('aList').hidden = false; });
    document.getElementById('aPrint').addEventListener('click', function () { window.print(); });
  }

  boot();
})();
