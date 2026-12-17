// teacher.js — מסך הרב: רשימת סוגיות, יצירה ועריכה (כולל בניית פתרון), תצוגה מקדימה, תוצאות וייצוא CSV.
(function () {
  'use strict';
  var GM = window.GM, esc = GM.esc, T = GM.TYPES;
  var app = document.getElementById('app');
  var me = null, editor = null, cur = null, builtFor = null, filter = 'all', libCredit = false;

  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();

  function errText(e) {
    var k = e && e.kind;
    if (k === 'network') return 'אין חיבור לשרת. נסה שוב עוד רגע.';
    if (k === 'forbidden') return e.message;
    return GM.ERR_TEXT[k] || ('שגיאה: ' + (e && e.message ? e.message : 'לא ידועה'));
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function say(el, text, kind) { if (el) { el.textContent = text || ''; el.className = 'gm-msg' + (kind ? ' gm-msg-' + kind : ''); } }
  function fmtDate(iso) { try { return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return iso || ''; } }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return false; });
    return Promise.resolve(false);
  }
  // ---------- צורת הדף לעומת העורך הישן ----------
  function isPageMode(mode) { return mode === 'page'; }
  // טקסט: בצורת הדף שומרים שורות (כל שורה בנפרד, § = כותרת דף); בשאר המצבים הרווחים מתנקים כרגיל
  function bodyOf(raw, mode) {
    if (!isPageMode(mode)) return GM.cleanBody(raw);
    return String(raw == null ? '' : raw).replace(/\r/g, '').split('\n').map(function (l) { return GM.cleanBody(l); }).filter(Boolean).join('\n');
  }
  function wordsOf(body, mode) { return isPageMode(mode) ? GM.pageWords(body) : GM.tokenize(body); }
  function completeOf(answer, body, mode) { return isPageMode(mode) ? GM.pageIsComplete(answer, body) : GM.isComplete(answer, body); }
  // עורך לפי המצב: הדף החדש או העורך הישן
  function mkEditor(root, sug, role, work, extra) {
    var o = Object.assign({ sugya: sug, role: role, work: work }, extra || {});
    return isPageMode(sug.mode) ? new GM.Page(root, o) : new GM.Editor(root, o);
  }
  // הטקסט מהספרייה: בצורת הדף כל שורה בשורה משלה, ומפרידים דף בכותרת §
  function libText(segs, t) {
    if (!t.lineMode) return GM.cleanBody(segs.map(function (x) { return x.text; }).join(' '));
    var out = [], last = null;
    segs.forEach(function (x) {
      if (!last || last.pi !== x.pi) out.push('§' + GM.pageLabel(x.daf, x.amud));
      out.push(x.text); last = x;
    });
    return out.join('\n');
  }
  // תצוגת תוצאות של צורת הדף: עבודת התלמיד מול הפתרון של הרב
  function drawPage(s, w, cmp) {
    var hasP = !!(s.answer && Array.isArray(s.answer.moves) && s.answer.moves.length) && !GM.isPractice(s.answer);
    cmp.innerHTML = hasP ? '<div class="gm-cols"><div class="gm-cmp-col"><h3>העבודה של התלמיד</h3><div id="pgA"></div></div><div class="gm-cmp-col"><h3>הפתרון של הרב</h3><div id="pgB"></div></div></div>'
      : '<div class="gm-cmp-col"><h3>העבודה של התלמיד (קריאה בלבד)</h3><div id="pgA"></div></div>';
    new GM.Page(cmp.querySelector('#pgA'), { sugya: s, role: 'compare', work: w });
    if (hasP) new GM.Page(cmp.querySelector('#pgB'), { sugya: s, role: 'view' });
  }

  function studentUrl(code) { return location.href.replace(/teacher\.html.*$/, 'index.html') .replace(/[?#].*$/, '') + '?code=' + code + (GM.isLocal() ? '&demo=1' : ''); }

  // ---------- כניסה ----------
  async function boot() {
    if (GM.isLocal()) $('#modeBanner').hidden = false;
    try { me = await GM.tapi.me(); }
    catch (e) {
      if (e.kind === 'nologin') {
        app.innerHTML = '<div class="gm-panel" style="max-width:560px;margin:24px auto;text-align:center"><h2>צריך להתחבר</h2>' +
          '<p>מסך הרב פתוח רק לאנשי צוות מחוברים. התחבר באתר הראשי, ואז פתח את "מפת הסוגיה" מתוכו באותה לשונית.</p>' +
          '<a class="gm-btn gm-btn-primary" href="../index.html"><i class="bi bi-box-arrow-in-left"></i> לאתר הראשי להתחברות</a></div>';
      } else {
        app.innerHTML = '<div class="gm-panel gm-err" style="max-width:560px;margin:24px auto">' + esc(errText(e)) + '<div style="margin-top:10px"><button class="gm-btn" id="rt">נסה שוב</button></div></div>';
        $('#rt').addEventListener('click', boot);
      }
      return;
    }
    if (!me.local && !me.role) {
      app.innerHTML = '<div class="gm-panel gm-err" style="max-width:560px;margin:24px auto">אין לחשבון הזה הרשאת צוות פעילה.</div>';
      return;
    }
    showList();
  }

  // ---------- רשימה ----------
  async function showList(note) {
    destroyEditor();
    app.innerHTML = '<div class="gm-panel">' + '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px"><h2 style="margin:0;flex:1">הסוגיות</h2>' +
      '<select id="flt" aria-label="סינון" style="width:auto"><option value="all">כולם</option><option value="mine">שלי</option></select>' +
      '<button class="gm-btn gm-btn-primary" id="newS"><i class="bi bi-plus-lg"></i> סוגיה חדשה</button></div>' +
      '<div id="stat" class="gm-msg" role="status">' + esc(note || 'טוען…') + '</div><div id="lst" class="gm-list"></div></div>';
    $('#flt').value = filter;
    $('#flt').addEventListener('change', function () { filter = this.value; showList(); });
    $('#newS').addEventListener('click', function () { showEdit(null); });
    var list;
    try { list = await GM.tapi.list(); } catch (e) { say($('#stat'), errText(e), 'err'); return; }
    say($('#stat'), note || '');
    if (filter === 'mine') list = list.filter(function (s) { return s.created_by === me.id; });
    if (!list.length) { $('#lst').innerHTML = '<div class="gm-empty">אין עדיין סוגיות. לחצו "סוגיה חדשה".</div>'; return; }
    $('#lst').innerHTML = list.map(function (s) {
      var canDel = s.created_by === me.id || me.isAdmin, practice = GM.isPractice(s.answer), complete = practice || completeOf(s.answer, s.body, s.mode);
      return '<div class="gm-item" data-id="' + esc(s.id) + '"><div><h3>' + esc(s.title) + '</h3><div class="gm-meta">' +
        (s.source ? '<span>' + esc(s.source) + '</span>' : '') + '<span>מצב: ' + (s.mode === 'page' ? 'צורת הדף' : s.mode === 'full' ? 'מלא' : 'פשוט') + '</span>' +
        '<span class="gm-code" title="קוד משימה">' + esc(s.task_code || '—') + '</span>' +
        (practice ? '<span class="gm-pill">תרגול חופשי</span>' : '') + (complete ? '<span class="gm-pill ' + (s.active ? 'on' : 'off') + '">' + (s.active ? 'פעילה' : 'כבויה') + '</span>' : '<span class="gm-pill">טיוטה</span>') + '<span>הגשות: ' + (s.attempts || 0) + '</span></div></div>' +
        '<div class="gm-item-btns"><button class="gm-btn gm-btn-sm" data-a="edit"><i class="bi bi-pencil"></i> עריכה</button>' +
        '<button class="gm-btn gm-btn-sm" data-a="res"><i class="bi bi-clipboard-check"></i> תוצאות</button>' +
        (s.task_code ? '<button class="gm-btn gm-btn-sm" data-a="copy"><i class="bi bi-clipboard"></i> העתק קוד</button><button class="gm-btn gm-btn-sm" data-a="link"><i class="bi bi-send"></i> העתק קישור</button>' : '') +
        (complete ? '<button class="gm-btn gm-btn-sm" data-a="tog">' + (s.active ? 'השבת' : 'הפעל') + '</button>' : '') +
        (canDel ? '<button class="gm-btn gm-btn-sm gm-btn-warn" data-a="del"><i class="bi bi-trash"></i> מחיקה</button>' : '') + '</div></div>';
    }).join('');
    var byId = {}; list.forEach(function (s) { byId[s.id] = s; });
    $('#lst').addEventListener('click', async function (e) {
      var b = e.target.closest('button[data-a]'); if (!b) return;
      var s = byId[b.closest('.gm-item').getAttribute('data-id')], a = b.getAttribute('data-a');
      if (a === 'edit') showEdit(s);
      else if (a === 'res') showResults(s);
      else if (a === 'copy') { say($('#stat'), (await copyText(s.task_code)) ? 'הקוד ' + s.task_code + ' הועתק.' : 'לא הצלחתי להעתיק. הקוד: ' + s.task_code, 'ok'); }
      else if (a === 'link') { var u = studentUrl(s.task_code); say($('#stat'), (await copyText(u)) ? 'הקישור לתלמיד הועתק.' : 'הקישור: ' + u, 'ok'); }
      else if (a === 'tog') { try { await GM.tapi.setActive(s.id, !s.active, !!s.task_code); showList(s.active ? 'הסוגיה הושבתה.' : 'הסוגיה הופעלה.'); } catch (er) { say($('#stat'), errText(er), 'err'); } }
      else if (a === 'del') {
        var ok = await GM.modal({ title: 'למחוק את הסוגיה?', html: '<p>הסוגיה "' + esc(s.title) + '" וכל ההגשות שלה יימחקו, ואי אפשר לשחזר.</p>', buttons: [{ t: 'כן, מחק', v: true, primary: true }, { t: 'ביטול', v: false }] });
        if (!ok) return;
        try { await GM.tapi.remove(s.id); showList('נמחקה.'); } catch (er) { say($('#stat'), errText(er), 'err'); }
      }
    });
  }

  function destroyEditor() { if (editor) { editor.destroy(); editor = null; } builtFor = null; }

  // ---------- עריכה ----------
  function showEdit(s) {
    destroyEditor();
    libCredit = !!(s && s.answer && s.answer.opts && s.answer.opts.credit);
    scanCodes = (s && s.answer && Array.isArray(s.answer.scan)) ? s.answer.scan.slice() : null;
    cur = s ? Object.assign({}, s) : { id: null, title: '', source: '', body: '', mode: GM.DEFAULT_MODE, show_hints: true, check_each_step: true, instructions: '', answer: null, active: false, task_code: null };
    app.innerHTML = '<div class="gm-panel"><div style="display:flex;gap:10px;align-items:center;margin-bottom:12px"><button class="gm-btn gm-btn-sm" id="bk"><i class="bi bi-chevron-right"></i> חזרה לרשימה</button><h2 style="margin:0;flex:1">' + (s ? 'עריכת סוגיה' : 'סוגיה חדשה') + '</h2><span id="codeBox"></span></div>' +
      '<div class="gm-row"><div class="gm-field"><label class="gm-lbl" for="f_title">כותרת</label><input type="text" id="f_title" maxlength="200" value="' + esc(cur.title) + '"></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="f_source">מקור (מסכת ודף)</label><input type="text" id="f_source" maxlength="200" value="' + esc(cur.source || '') + '"></div></div>' +
      '<details class="gm-field" id="libBox" style="border:1px dashed var(--line);border-radius:10px;padding:8px 12px"><summary style="cursor:pointer;font-weight:700;min-height:32px">בחר מהספרייה</summary>' +
      '<div class="gm-row" style="margin-top:8px"><div class="gm-field"><label class="gm-lbl" for="lib_c">פרק</label><select id="lib_c"></select></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="lib_from">מעמוד</label><select id="lib_from"></select></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="lib_to">עד עמוד</label><select id="lib_to"></select></div></div>' +
      '<p class="gm-hintline">לחצו על קטע ההתחלה ואז על קטע הסיום (אפשר לחצות עמודים). אחר כך "הכנס לתיבה", ואפשר לערוך את הטקסט.</p>' +
      '<div id="lib_segs" class="gm-segs" role="group" aria-label="קטעי הטקסט"></div>' +
      '<div class="gm-foot-btns" style="margin-top:8px"><button type="button" class="gm-btn gm-btn-primary" id="lib_ins" disabled><i class="bi bi-plus-lg"></i> הכנס לתיבה</button><span id="lib_info" class="gm-lbl" style="align-self:center"></span></div>' +
      '<div id="sf_msg" class="gm-msg" role="status"></div></details>' +
      '<div class="gm-field"><label class="gm-lbl" for="f_body">טקסט הסוגיה (הדבקה או עריכה; רווחים כפולים יוסרו, ניקוד ופיסוק נשמרים)</label><textarea id="f_body" rows="7" maxlength="20000" style="font-size:1.15rem">' + esc(cur.body) + '</textarea></div>' +
      '<div class="gm-row"><div class="gm-field"><label class="gm-lbl" for="f_mode">מצב</label><select id="f_mode"><option value="page">' + GM.MODES.page.label + '</option><option value="simple">' + GM.MODES.simple.label + '</option><option value="full">' + GM.MODES.full.label + '</option></select></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="f_instr">הוראה קצרה לתלמיד</label><input type="text" id="f_instr" maxlength="1000" value="' + esc(cur.instructions || '') + '"></div></div>' +
      '<div class="gm-opts"><label><input type="checkbox" id="f_hints"' + (cur.show_hints ? ' checked' : '') + '> הצג רמזים (מילות מפתח מסומנות בקו)</label>' +
      '<label><input type="checkbox" id="f_each"' + (cur.check_each_step ? ' checked' : '') + '> בדיקה אחרי כל שלב (אחרת רק בסוף)</label>' +
      '<label><input type="checkbox" id="f_reveal"' + (cur.answer && cur.answer.opts && cur.answer.opts.reveal === false ? '' : ' checked') + '> אפשר לתלמידים לצפות בתשובות (הכפתור "הצג את התשובות" מופיע אחרי הבדיקה הראשונה, והצפייה לא מורידה ציון)</label>' +
      '<label><input type="checkbox" id="f_practice"' + (GM.isPractice(cur.answer) ? ' checked' : '') + '> תרגול חופשי (בלי פתרון ובלי ציון — התלמיד עושה והרב רואה את העבודה)</label>' +
      '<label><input type="checkbox" id="f_active"' + (cur.active ? ' checked' : '') + '> הסוגיה פעילה (התלמידים יכולים לפתוח אותה בקוד)</label><small id="activeHint" class="gm-lbl"></small></div>' +
      '<h3 class="gm-section-title">בניית הפתרון</h3><p class="gm-hintline" id="buildHint"></p>' +
      '<div style="margin-bottom:10px"><button class="gm-btn" id="build"><i class="bi bi-play-fill"></i> <span id="buildT">התחל לבנות פתרון</span></button></div><div id="edRoot"></div>' +
      '<div class="gm-foot-btns" style="margin-top:14px"><button class="gm-btn gm-btn-primary gm-btn-big" id="save"><i class="bi bi-check-lg"></i> שמור</button>' +
      '<button class="gm-btn" id="prev"><i class="bi bi-eye"></i> תצוגה מקדימה כמו תלמיד</button></div>' +
      '<div id="saveMsg" class="gm-msg" role="status"></div></div>';
    $('#f_mode').value = cur.mode;
    $('#f_mode').addEventListener('change', refreshBuildHint);
    refreshBuildHint();
    $('#bk').addEventListener('click', function () { showList(); });
    $('#build').addEventListener('click', build);
    $('#save').addEventListener('click', save);
    $('#prev').addEventListener('click', preview);
    $('#f_body').addEventListener('input', refreshActive);
    $('#f_practice').addEventListener('change', refreshActive);
    initLibrary();
    renderCode();
    if (cur.id && hasSolution(cur.answer)) build(true);
    refreshActive();   // סוגיה קיימת: העורך נפתח עם הפתרון השמור
  }

  // הסבר "בניית הפתרון" לפי המצב: בצורת הדף העבודה שונה מהמצבים הישנים
  function refreshBuildHint() {
    var h = $('#buildHint'), m = $('#f_mode'); if (!h || !m) return;
    h.textContent = isPageMode(m.value)
      ? 'לחיצה על מילה מסמנת התחלה של נושא, שלב או מהלך. בוחרים סוג מהלך, וכותבים כותרות לנושא ולשלב. הפתרון הזה הוא מה שהתלמידים נבדקים מולו.'
      : 'עובדים כמו התלמיד: חילוק, אפיון וקישור. בשלב 4 אפשר לכתוב ביאורים. הפתרון הזה הוא מה שהתלמידים נבדקים מולו.';
  }

  function renderCode() {
    var box = $('#codeBox'); if (!box) return;
    if (!cur.task_code) { box.innerHTML = '<small class="gm-lbl">קוד משימה ייווצר כשמפעילים את הסוגיה</small>'; return; }
    box.innerHTML = 'קוד משימה: <span class="gm-code">' + esc(cur.task_code) + '</span> <button class="gm-btn gm-btn-sm" id="cpc"><i class="bi bi-clipboard"></i> העתק</button>';
    $('#cpc').addEventListener('click', async function () { say($('#saveMsg'), (await copyText(cur.task_code)) ? 'הקוד הועתק.' : 'לא הצלחתי להעתיק. הקוד: ' + cur.task_code, 'ok'); });
  }

  function formVals() {
    return { title: $('#f_title').value.trim(), source: $('#f_source').value.trim(), body: bodyOf($('#f_body').value, $('#f_mode').value), mode: $('#f_mode').value,
      instructions: $('#f_instr').value.trim(), show_hints: $('#f_hints').checked, check_each_step: $('#f_each').checked, active: $('#f_active').checked, practice: $('#f_practice').checked, reveal: $('#f_reveal') ? $('#f_reveal').checked : true };
  }

  // ---------- ספרייה מובנית (מקומית, בלי רשת) ----------
  var lib = { texts: [], t: null, flat: [], s: -1, e: -1, phase: 0, lastAuto: '' };
  // צורת הדף מסריקה: קודי העמודים שבתיבה (לפי הסדר), או null לטקסט רגיל
  var scanCodes = null;
  async function initLibrary() {
    var msg = $('#sf_msg');
    try { await window.GM_TEXTS_READY; } catch (_) {}
    lib.texts = window.GM_TEXTS || [];
    if (!lib.texts.length) { say(msg, 'הספרייה ריקה.', 'err'); return; }
    $('#lib_c').innerHTML = lib.texts.map(function (x, i) { return '<option value="' + i + '">' + esc(x.tractate + ' ' + x.chapter) + '</option>'; }).join('');
    $('#lib_c').addEventListener('change', fillPages);
    $('#lib_from').addEventListener('change', function () { if (+$('#lib_to').value < +this.value) $('#lib_to').value = this.value; renderSegs(); });
    $('#lib_to').addEventListener('change', function () { if (+this.value < +$('#lib_from').value) $('#lib_from').value = this.value; renderSegs(); });
    $('#lib_segs').addEventListener('click', function (e) {
      var b = e.target.closest('.gm-seg'); if (!b) return;
      var i = +b.getAttribute('data-i');
      if (lib.phase === 0) { lib.s = lib.e = i; lib.phase = 1; }
      else { if (i >= lib.s) lib.e = i; else { lib.e = lib.s; lib.s = i; } lib.phase = 0; }
      markSegs();
    });
    $('#lib_ins').addEventListener('click', insertFromLibrary);
    fillPages();
  }
  function fillPages() {
    lib.t = lib.texts[+$('#lib_c').value];
    var o = lib.t.pages.map(function (p, i) { return '<option value="' + i + '">' + esc(GM.pageLabel(p.daf, p.amud)) + '</option>'; }).join('');
    $('#lib_from').innerHTML = o; $('#lib_to').innerHTML = o;
    renderSegs();
  }
  function renderSegs() {
    var a = +$('#lib_from').value, b = +$('#lib_to').value;
    lib.flat = []; lib.s = lib.e = -1; lib.phase = 0;
    for (var pi = a; pi <= b; pi++) {
      var pg = lib.t.pages[pi];
      pg.segments.forEach(function (tx, si) { lib.flat.push({ pi: pi, daf: pg.daf, amud: pg.amud, si: si, text: tx, code: pg.code || null }); });
    }
    $('#lib_segs').innerHTML = lib.flat.map(function (x, i) {
      var w = x.text.split(' '), ex = w.slice(0, 16).join(' ') + (w.length > 16 ? '…' : '');
      return '<button type="button" class="gm-seg" data-i="' + i + '" title="' + esc(x.text) + '"><span class="gm-segn">' + esc(GM.pageLabel(x.daf, x.amud)) + ' · ' + (x.si + 1) + '</span>' + esc(ex) + '</button>';
    }).join('');
    markSegs();
  }
  function markSegs() {
    document.querySelectorAll('#lib_segs .gm-seg').forEach(function (b, i) { b.classList.toggle('in', lib.s >= 0 && i >= lib.s && i <= lib.e); });
    var n = lib.s < 0 ? 0 : lib.e - lib.s + 1, words = 0;
    for (var i = lib.s; lib.s >= 0 && i <= lib.e; i++) words += lib.flat[i].text.split(' ').length;
    $('#lib_ins').disabled = n === 0;
    $('#lib_info').textContent = n ? 'נבחרו ' + n + ' קטעים (' + words + ' מילים)' : (lib.phase === 1 ? '' : 'עוד לא נבחר קטע');
  }
  async function insertFromLibrary() {
    var msg = $('#sf_msg');
    if (lib.s < 0) return;
    if (GM.cleanBody($('#f_body').value)) {
      var ok = await GM.modal({ title: 'להחליף את הטקסט?', html: '<p>בתיבת הטקסט כבר יש טקסט. הטקסט שנבחר יחליף אותו.</p>', buttons: [{ t: 'כן, החלף', v: true, primary: true }, { t: 'ביטול', v: false }] });
      if (!ok) return;
    }
    var segs = lib.flat.slice(lib.s, lib.e + 1);
    if (lib.t.scan) {
      // סריקה: בוחרים עמודים שלמים. מהעמוד של הקטע הראשון עד סוף העמוד של הקטע האחרון
      var pFrom = lib.flat[lib.s].pi, pTo = lib.flat[lib.e].pi;
      segs = lib.flat.filter(function (x) { return x.pi >= pFrom && x.pi <= pTo; });
    }
    var first = segs[0], last = segs[segs.length - 1];
    scanCodes = null;
    if (lib.t.scan) {
      scanCodes = [];
      segs.forEach(function (x) { if (x.code && scanCodes.indexOf(x.code) < 0) scanCodes.push(x.code); });
      $('#f_mode').value = 'page';
      refreshBuildHint();
    }
    $('#f_body').value = libText(segs, lib.t);
    var src = lib.t.tractate + ' ' + GM.pageLabel(first.daf, first.amud) + (first.pi === last.pi ? '' : ' - ' + GM.pageLabel(last.daf, last.amud));
    var sEl = $('#f_source');
    if (!sEl.value.trim() || sEl.value === lib.lastAuto) sEl.value = src;
    lib.lastAuto = src;
    if (!$('#f_title').value.trim()) $('#f_title').value = src;
    libCredit = !lib.t.scan;   // בצורת סריקה אין נוסח מהספרייה, ולכן אין שורת קרדיט
    refreshActive();
    say(msg, 'הטקסט הוכנס לתיבה. אפשר לערוך אותו, ואז לבנות פתרון.', 'ok');
  }

  // האם אפשר להפעיל: רק עם פתרון שלם שמתאים לטקסט שבתיבה. עד אז הסוגיה היא טיוטה.
  function currentAnswer() { return editor ? editor.getWork() : (cur && cur.answer) || null; }
  function refreshActive() {
    var cb = $('#f_active'); if (!cb) return;
    var mode = $('#f_mode').value;
    var body = bodyOf($('#f_body').value, mode);
    var practice = $('#f_practice') && $('#f_practice').checked;
    var ok = practice ? wordsOf(body, mode).length >= 2 : (completeOf(currentAnswer(), body, mode) && (editor ? builtFor.body === body : cur.body === body));
    cb.disabled = !ok; if (!ok) cb.checked = false;
    var h = $('#activeHint'); if (h) h.textContent = ok ? '' : (practice ? 'לתרגול חופשי צריך טקסט של שתי מילים לפחות.' : 'אפשר להפעיל רק כשיש פתרון שלם (לפחות שתי יחידות ולכל יחידה סוג). עד אז הסוגיה נשמרת כטיוטה, לא פעילה.');
  }
  function hasSolution(a) { return !!(a && ((a.types && Object.keys(a.types).length) || (a.cuts && a.cuts.length) || (a.notes && Object.keys(a.notes).length) || (a.moves && a.moves.length) || (a.nushaot && a.nushaot.length))); }

  // ---------- עורך הפתרון ----------
  function sugyaFromForm() {
    var v = formVals();
    return { title: v.title || 'ללא כותרת', body: v.body, mode: v.mode, show_hints: v.show_hints, check_each_step: v.check_each_step, instructions: v.instructions, source: v.source, credit: libCredit, scan: scanCodes ? scanCodes.slice() : null };
  }
  async function build(silent) {
    var v = formVals();
    var words = wordsOf(v.body, v.mode);
    var msg = $('#saveMsg');
    if (words.length < 2) { say(msg, 'כתבו או טענו קודם את טקסט הסוגיה.', 'err'); return; }
    var work = null;
    if (editor) {
      var changedText = builtFor && builtFor.body !== v.body;
      if (changedText) {
        var ok = await GM.modal({ title: 'הטקסט השתנה', html: '<p>הפתרון שנבנה התאים לטקסט הקודם. בניה מחדש תמחק אותו.</p>', buttons: [{ t: 'בנה מחדש', v: true, primary: true }, { t: 'ביטול', v: false }] });
        if (!ok) return;
      } else work = editor.getWork();
    } else if (cur.answer) work = cur.answer;
    // החלפת מצב: משאירים רק סוגים שקיימים במצב החדש
    if (work && builtFor && builtFor.mode !== v.mode || (work && !builtFor)) {
      var ids = GM.MODES[v.mode].ids;
      work = JSON.parse(JSON.stringify(work));
      Object.keys(work.types || {}).forEach(function (k) { if (ids.indexOf(work.types[k]) < 0) delete work.types[k]; });
    }
    if (editor) editor.destroy();
    var sug = sugyaFromForm();
    editor = mkEditor($('#edRoot'), sug, 'author', work, { onChange: refreshActive });
    builtFor = { body: v.body, mode: v.mode };
    $('#buildT').textContent = 'בנה מחדש לפי הטקסט והמצב';
    refreshActive();
    if (silent !== true) say(msg, '');
  }

  async function save() {
    var v = formVals(), msg = $('#saveMsg'), n = wordsOf(v.body, v.mode).length;
    $('#f_body').value = v.body;
    if (!v.title) { say(msg, 'חסרה כותרת.', 'err'); $('#f_title').focus(); return; }
    if (!v.body) { say(msg, 'חסר טקסט לסוגיה.', 'err'); return; }
    var answer;
    if (editor) {
      if (builtFor.body !== v.body) { say(msg, 'הטקסט שונה אחרי שהפתרון נבנה. לחצו "בנה מחדש" ובנו את הפתרון.', 'err'); return; }
      if (builtFor.mode !== v.mode) { say(msg, 'המצב שונה. לחצו "בנה מחדש" כדי שהפתרון יתאים למצב החדש.', 'err'); return; }
      answer = editor.getWork();
    } else if (hasSolution(cur.answer)) {
      if (cur.body === v.body && cur.mode === v.mode) answer = isPageMode(v.mode) ? GM.pageClean(cur.answer, n) : GM.normWork(cur.answer, n);
      else {
        var ok = await GM.modal({ title: 'הפתרון לא מתאים', html: '<p>הטקסט או המצב שונו, והפתרון השמור התאים לגרסה הקודמת. לשמור כטיוטה בלי הפתרון?</p>', buttons: [{ t: 'שמור כטיוטה', v: true, primary: true }, { t: 'ביטול', v: false }] });
        if (!ok) return;
        answer = {};
      }
    } else answer = {};
    if (!hasSolution(answer)) answer = {};
    // צורת הדף מסריקה: קודי העמודים נשמרים בתשובה (בשאר הסוגיות לא)
    if (scanCodes) answer.scan = scanCodes.slice(); else if (answer.scan) delete answer.scan;
    if (libCredit) answer.opts = Object.assign({ explain: true, explainEarly: false }, answer.opts || {}, { credit: 'wd' });
    var practice = v.practice;
    if (practice) answer.opts = Object.assign({ explain: true, explainEarly: false }, answer.opts || {}, { practice: true });
    else if (answer.opts) delete answer.opts.practice;
    if (hasSolution(answer) && !practice) answer.opts = Object.assign({}, answer.opts || {}, { reveal: v.reveal !== false });
    var complete = practice || completeOf(answer, v.body, v.mode);
    if (v.active && !complete) { say(msg, 'אי אפשר להפעיל בלי פתרון שלם (לכל יחידה סוג). בטלו את ההפעלה כדי לשמור כטיוטה.', 'err'); return; }
    say(msg, 'שומר…'); $('#save').disabled = true;
    try {
      var saved = await GM.tapi.save(Object.assign({}, v, { id: cur.id, answer: answer, task_code: cur.task_code, active: v.active && complete }), me.id);
      cur = Object.assign({}, saved); cur.answer = saved.answer || answer;
      renderCode(); refreshActive();
      say(msg, complete ? (practice && cur.active ? 'נשמר כתרגול חופשי והסוגיה פעילה. קוד המשימה: ' + cur.task_code : cur.active ? 'נשמר והסוגיה פעילה. קוד המשימה: ' + cur.task_code : 'נשמר. הסוגיה כבויה.') : 'נשמרה כטיוטה: עוד אין פתרון שלם, ולכן היא לא פעילה.', 'ok');
    } catch (e) { say(msg, errText(e) + ' (אם הבעיה נמשכת, העתק את הטקסט למקום בטוח.)', 'err'); }
    $('#save').disabled = false;
  }

  async function preview() {
    var v = formVals(), msg = $('#saveMsg');
    if (!editor && !v.practice) { say(msg, 'בנו קודם את הפתרון.', 'err'); return; }
    if (editor && (builtFor.body !== v.body || builtFor.mode !== v.mode)) { say(msg, 'הטקסט או המצב שונו. בנו מחדש את הפתרון לפני התצוגה.', 'err'); return; }
    var pans = editor ? editor.getWork() : {};
    if (v.practice) pans = Object.assign({}, pans, { opts: Object.assign({ explain: true, explainEarly: false }, pans.opts || {}, { practice: true }) });
    var sug = Object.assign(sugyaFromForm(), { answer: pans });
    var ov = document.createElement('div');
    ov.className = 'gm-overlay-full';
    ov.innerHTML = '<div class="gm-overlay-bar"><span>תצוגה מקדימה — כך התלמיד רואה (שום דבר לא נשמר)</span><button class="gm-btn" id="pvx"><i class="bi bi-x-lg"></i> סגור</button></div><div class="gm-wrap" id="pvRoot"></div>';
    document.body.appendChild(ov);
    var ed = mkEditor($('#pvRoot', ov), sug, 'student', undefined, { onSubmit: async function () { return { ok: true, msg: '(תצוגה מקדימה — לא נשלח)' }; } });
    $('#pvx', ov).addEventListener('click', function () { ed.destroy(); ov.remove(); });
  }

  // ---------- תוצאות ----------
  function staticView(sugya, work, answer) {
    var words = GM.tokenize(sugya.body), n = words.length, us = GM.units(words, work), bad = {};
    if (answer) { var r = GM.check(answer, work, n); ['split', 'type', 'link'].forEach(function (k) { r[k].bad.forEach(function (i) { bad[i] = 1; }); }); }
    return '<div class="gm-sheet gm-sheet-ro" style="--gm-ts:.85">' + GM.stairsHtml(us, { flags: bad }) + '</div><div class="gm-chart-wrap" style="margin-top:10px">' + GM.buildChart(us).replace(/ width="[\d.]+" height="[\d.]+"/, ' style="width:100%;max-width:560px;height:auto"') + '</div>';
  }
  function scoreTxt(a) { return a.score == null ? 'תרגול' : a.score + '%'; }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;     // הגנה מהזרקת נוסחאות
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function exportCsv(sugya, rows) {
    var head = ['שם', 'כיתה', 'ציון', 'כוכבי חילוק', 'כוכבי אפיון', 'כוכבי קישור', 'ניסיונות', 'שניות', 'תאריך'];
    var lines = [head.map(csvCell).join(',')];
    rows.forEach(function (a) {
      var st = a.stars || {};
      lines.push([a.student_name, a.class_name, a.score == null ? 'תרגול' : a.score, st.split, st.type, st.link, a.tries, a.seconds, fmtDate(a.created_at)].map(csvCell).join(','));
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'תוצאות-' + (sugya.task_code || 'סוגיה') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  async function showResults(s) {
    destroyEditor();
    app.innerHTML = '<div class="gm-panel"><div style="display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap"><button class="gm-btn gm-btn-sm" id="bk"><i class="bi bi-chevron-right"></i> חזרה לרשימה</button><h2 style="margin:0;flex:1">תוצאות: ' + esc(s.title) + '</h2><button class="gm-btn" id="csv"><i class="bi bi-download"></i> ייצוא CSV</button></div>' +
      '<div id="rmsg" class="gm-msg" role="status">טוען…</div><div class="gm-table-wrap" id="tbl"></div><div id="detail"></div></div>';
    $('#bk').addEventListener('click', function () { showList(); });
    var rows;
    try { rows = await GM.tapi.attempts(s.id); } catch (e) { say($('#rmsg'), errText(e), 'err'); return; }
    say($('#rmsg'), rows.length ? '' : 'עוד אין הגשות לסוגיה הזאת.');
    $('#csv').addEventListener('click', function () { exportCsv(s, rows); });
    if (!rows.length) return;
    // קיבוץ לפי תלמיד: הניסיון הטוב והאחרון
    var groups = {}, order = [];
    rows.forEach(function (a) {
      var k = (a.student_name + '|' + (a.class_name || '')).toLowerCase();
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(a);
    });
    var trs = order.map(function (k, gi) {
      var g = groups[k], last = g.reduce(function (x, y) { return new Date(y.created_at) > new Date(x.created_at) ? y : x; });
      var best = g.reduce(function (x, y) { return (y.score == null ? -1 : y.score) > (x.score == null ? -1 : x.score) ? y : x; });
      var st = best.stars || {};
      return '<tr data-g="' + gi + '" tabindex="0"><td>' + esc(best.student_name) + '</td><td>' + esc(best.class_name || '') + '</td><td><b>' + scoreTxt(best) + '</b></td><td>' + scoreTxt(last) + '</td>' +
        '<td>' + (best.score == null ? '—' : 'חילוק ' + (st.split || 0) + ' · אפיון ' + (st.type || 0) + ' · קישור ' + (st.link || 0)) + '</td><td>' + (best.tries || 0) + ' (' + g.length + ' הגשות)</td><td>' + fmtDate(last.created_at) + '</td></tr>';
    }).join('');
    $('#tbl').innerHTML = '<table class="gm-table"><thead><tr><th>שם</th><th>כיתה</th><th>ציון הטוב</th><th>ציון אחרון</th><th>כוכבים (בטוב)</th><th>ניסיונות</th><th>תאריך אחרון</th></tr></thead><tbody>' + trs + '</tbody></table>';
    function openGroup(gi) {
      var g = groups[order[gi]].slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
      var best = g.reduce(function (x, y) { return (y.score == null ? -1 : y.score) > (x.score == null ? -1 : x.score) ? y : x; });
      $('#detail').innerHTML = '<h3 class="gm-section-title">' + esc(best.student_name) + '</h3><div class="gm-field"><label class="gm-lbl" for="attSel">הגשה</label><select id="attSel">' +
        g.map(function (a, i) { return '<option value="' + i + '"' + (a === best ? ' selected' : '') + '>' + fmtDate(a.created_at) + ' — ' + scoreTxt(a) + (a === best ? ' (הטוב ביותר)' : '') + (i === 0 ? ' (האחרון)' : '') + '</option>'; }).join('') + '</select></div><div id="cmp"></div>';
      function draw() {
        var a = g[+$('#attSel').value], w = a.work || {};
        if (GM.isPageSugya(s)) { drawPage(s, w, $('#cmp')); return; }
        var hasSol = s.answer && s.answer.types && Object.keys(s.answer.types).length && !GM.isPractice(s.answer);
        if (!hasSol) { $('#cmp').innerHTML = '<div class="gm-cmp-col"><h3>העבודה של התלמיד (קריאה בלבד)</h3>' + staticView(s, w, null) + '</div>'; return; }
        $('#cmp').innerHTML = '<div class="gm-cols"><div class="gm-cmp-col"><h3>העבודה של התלמיד (קריאה בלבד)</h3>' + staticView(s, w, s.answer) + '</div><div class="gm-cmp-col"><h3>הפתרון של הרב</h3>' + staticView(s, s.answer, null) + '</div></div>';
      }
      $('#attSel').addEventListener('change', draw); draw();
      $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    $('#tbl').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-g]'); if (tr) openGroup(+tr.getAttribute('data-g')); });
    $('#tbl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var tr = e.target.closest('tr[data-g]'); if (tr) openGroup(+tr.getAttribute('data-g')); } });
  }

  boot();
})();
