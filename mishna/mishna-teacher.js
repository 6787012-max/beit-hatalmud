// mishna-teacher.js — מסך הרב: יצירת מבחנים (עם ספרייה מובנית או הדבקה), הגדרות, קוד מבחן,
// תוצאות לפי תלמיד עם גרף התקדמות, פתיחת הגשה מלאה (צבעים, משוב, גרף, השמעת ההקלטה).
// גישה רק לאנשי צוות מחוברים (RLS בשרת). הקוד בכתובת הוא הקוד שהתלמיד מזין.
(function () {
  'use strict';
  var MTS = window.MTS, MTV = window.MTV;
  var esc = MTV.esc;
  var app = document.getElementById('app');
  var me = null;
  var currentAudioUrl = null;

  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();

  function $(s, r) { return (r || document).querySelector(s); }
  function say(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'mt-msg' + (kind === 'ok' ? ' mt-msg-ok' : kind === 'err' ? ' mt-msg-err' : '');
  }
  function fmtDate(iso) {
    try { return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }); }
    catch (_) { return iso || ''; }
  }
  function errText(e) {
    if (e && e.kind === 'network') return 'אין חיבור לשרת. נסה שוב עוד רגע.';
    return MTS.errText(e);
  }
  function studentUrl(code) {
    return location.href.replace(/mishna\/teacher\.html.*$/, 'mishna/index.html') + '?code=' + code;
  }

  // ---------- כניסה ----------
  async function boot() {
    try { me = await MTS.me(); }
    catch (e) {
      if (e && e.kind === 'nologin') {
        app.innerHTML = '<section class="mt-panel" style="max-width:560px;margin:24px auto;text-align:center"><h2>צריך להתחבר</h2>' +
          '<p>מסך הרב פתוח רק לאנשי צוות מחוברים. התחבר באתר הראשי, ואז פתח את "משנה בעל פה" מתוכו באותה לשונית.</p>' +
          '<a class="mt-btn mt-btn-primary" href="../index.html">לאתר הראשי להתחברות</a></section>';
      } else {
        app.innerHTML = '<section class="mt-panel mt-err" style="max-width:560px;margin:24px auto">' + esc(errText(e)) +
          '<div class="mt-btn-row"><button class="mt-btn" id="rt" type="button">נסה שוב</button></div></section>';
        $('#rt').addEventListener('click', boot);
      }
      return;
    }
    if (!me.role) {
      app.innerHTML = '<section class="mt-panel mt-err" style="max-width:560px;margin:24px auto">לחשבון הזה אין הרשאת צוות פעילה.</section>';
      return;
    }
    showList();
  }

  // ---------- רשימת מבחנים ----------
  function showList(msg) {
    app.innerHTML = '<section class="mt-panel"><div class="mt-btn-row" style="margin-top:0">' +
      '<button class="mt-btn mt-btn-primary" id="newTest" type="button"><i class="bi bi-plus-lg"></i> מבחן חדש</button></div>' +
      '<p id="msg" class="mt-msg"></p></section><section id="list"><p class="mt-muted">טוען...</p></section>';
    $('#newTest').addEventListener('click', function () { showEdit(null); });
    if (msg) say($('#msg'), msg, 'ok');
    MTS.listTests().then(function (rows) {
      var box = $('#list');
      if (!rows.length) { box.innerHTML = '<section class="mt-panel"><p class="mt-muted">עדיין אין מבחנים. צור מבחן חדש.</p></section>'; return; }
      box.innerHTML = '<div class="mt-card-list">' + rows.map(function (t) {
        return '<button type="button" class="mt-card-item" data-id="' + esc(t.id) + '">' +
          '<span><b>' + esc(t.title) + '</b><br><span class="mt-muted">' + esc(t.source || '') + ' · קוד ' + esc(t.task_code || '—') + '</span></span>' +
          '<span class="mt-badge ' + (t.active ? 'mt-badge-on' : 'mt-badge-off') + '">' + (t.active ? 'פעיל' : 'טיוטה') + '</span></button>';
      }).join('') + '</div>';
      Array.prototype.forEach.call(box.querySelectorAll('[data-id]'), function (b) {
        b.addEventListener('click', function () { showTest(b.getAttribute('data-id')); });
      });
    }).catch(function (e) { say($('#msg'), errText(e), 'err'); });
  }

  // ---------- יצירה ועריכה ----------
  function libraryOptions() {
    var list = window.MT_TEXTS || [];
    var opts = '<option value="">— בחר מהספרייה (לא חובה) —</option>';
    list.forEach(function (lib, i) {
      opts += '<option value="' + i + '">' + esc(lib.title) + ' (' + lib.mishnayot.length + ' משניות)</option>';
    });
    return opts;
  }

  function showEdit(t) {
    var isNew = !t;
    var s = (t && t.settings) || {};
    app.innerHTML =
      '<section class="mt-panel"><h2>' + (isNew ? 'מבחן חדש' : 'עריכת מבחן') + '</h2>' +
      '<div class="mt-field"><label for="title">שם המבחן</label><input id="title" class="mt-input" maxlength="200" value="' + esc(t ? t.title : '') + '" placeholder="למשל: משנה פסחים י, משניות א-ד"></div>' +
      '<div class="mt-field"><label for="source">מקור (לא חובה)</label><input id="source" class="mt-input" maxlength="200" value="' + esc(t ? t.source || '' : '') + '"></div>' +
      '<div class="mt-row2">' +
        '<div class="mt-field"><label for="lib">ספרייה מובנית</label><select id="lib" class="mt-select">' + libraryOptions() + '</select></div>' +
        '<div class="mt-field"><label for="ver">נוסח</label><select id="ver" class="mt-select"><option value="nikud">עם ניקוד</option><option value="plain">בלי ניקוד</option></select></div>' +
      '</div>' +
      '<div class="mt-field"><label for="body">הטקסט של המשנה (אפשר להדביק כאן)</label><textarea id="body" class="mt-textarea" maxlength="20000">' + esc(t ? t.body : '') + '</textarea></div>' +
      '<div class="mt-row2">' +
        '<div class="mt-field"><label for="max">מספר ניסיונות לתלמיד</label><input id="max" type="number" min="1" max="50" class="mt-input" value="' + (s.attemptsMax || 3) + '"></div>' +
        '<div class="mt-field"><label for="wpm">מהירות יעד (מילים בדקה)</label><input id="wpm" type="number" min="40" max="200" class="mt-input" value="' + (s.targetWpm || 100) + '"></div>' +
      '</div>' +
      '<label class="mt-check"><input id="study" type="checkbox" ' + (s.allowStudy === false ? '' : 'checked') + '> לאפשר לתלמיד ללמוד את המשנה לפני המבחן</label>' +
      '<label class="mt-check"><input id="active" type="checkbox" ' + (t && t.active ? 'checked' : '') + '> פעיל (התלמידים יכולים להיכנס עם הקוד)</label>' +
      '<div class="mt-btn-row"><button id="save" class="mt-btn mt-btn-primary" type="button">שמור</button>' +
        '<button id="cancel" class="mt-btn" type="button">ביטול</button></div>' +
      '<p id="msg" class="mt-msg" role="alert"></p></section>';

    $('#lib').addEventListener('change', function () {
      var i = $('#lib').value;
      if (i === '') return;
      var lib = window.MT_TEXTS[Number(i)];
      var ver = $('#ver').value;
      $('#body').value = lib.mishnayot.map(function (m) { return m[ver] || m.plain; }).join('\n');
      if (!$('#title').value) $('#title').value = lib.title;
    });
    $('#cancel').addEventListener('click', function () { t ? showTest(t.id) : showList(); });
    $('#save').addEventListener('click', function () { save(t); });
  }

  async function save(t) {
    var msg = $('#msg');
    var title = $('#title').value.trim();
    var body = $('#body').value.replace(/\s+$/, '');
    var max = parseInt($('#max').value, 10);
    var wpm = parseInt($('#wpm').value, 10);
    if (!title) return say(msg, 'כתוב שם למבחן.', 'err');
    if (!body) return say(msg, 'הדבק את הטקסט של המשנה או בחר מהספרייה.', 'err');
    if (body.length > 20000) return say(msg, 'הטקסט ארוך מדי (עד 20,000 תווים).', 'err');
    if (!(max >= 1 && max <= 50)) return say(msg, 'מספר הניסיונות צריך להיות בין 1 ל-50.', 'err');
    if (!(wpm >= 40 && wpm <= 200)) return say(msg, 'מהירות היעד צריכה להיות בין 40 ל-200.', 'err');
    var row = {
      title: title,
      source: $('#source').value.trim() || null,
      body: body,
      settings: { allowStudy: $('#study').checked, attemptsMax: max, targetWpm: wpm },
      active: $('#active').checked
    };
    say(msg, 'שומר...');
    try {
      if (t) {
        row.id = t.id;
        // הקוד נשאר אותו קוד. בלי קוד לא מפעילים.
        if (row.active && !t.task_code) row.task_code = await MTS.newCode();
      } else {
        row.task_code = await MTS.newCode();
        row.created_by = me.id;
      }
      var saved = await MTS.saveTest(row);
      showTest(saved.id, 'המבחן נשמר.');
    } catch (e) { say(msg, errText(e), 'err'); }
  }

  // ---------- מבחן יחיד: קוד, תלמידים, תוצאות ----------
  function groupByStudent(atts) {
    var by = {};
    atts.forEach(function (a) {
      var k = a.student_name.toLowerCase();
      (by[k] = by[k] || { name: a.student_name, cls: a.class_name || '', items: [] }).items.push(a);
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) {
      return x.name.localeCompare(y.name, 'he');
    });
  }
  function doneOf(list) {
    return list.filter(function (a) { return a.status === 'done' && a.result; });
  }

  async function showTest(id, note) {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">טוען...</p></section>';
    var tests, atts;
    try {
      tests = await MTS.listTests();
      atts = await MTS.listAttempts(id);
    } catch (e) {
      app.innerHTML = '<section class="mt-panel mt-err">' + esc(errText(e)) + '</section>';
      return;
    }
    var t = tests.filter(function (x) { return x.id === id; })[0];
    if (!t) { return showList('המבחן לא נמצא.'); }
    var s = t.settings || {};
    var link = studentUrl(t.task_code || '');
    var groups = groupByStudent(atts);
    var rows = groups.map(function (g, gi) {
      var d = doneOf(g.items);
      var best = d.length ? Math.max.apply(null, d.map(function (a) { return a.result.overall; })) : null;
      var last = d.length ? d[d.length - 1].result.overall : null;
      return '<tr data-g="' + gi + '" style="cursor:pointer"><td><b>' + esc(g.name) + '</b></td><td>' + esc(g.cls) + '</td>' +
        '<td>' + d.length + ' מתוך ' + (s.attemptsMax || '?') + '</td><td>' + (best != null ? best : '—') + '</td><td>' + (last != null ? last : '—') + '</td>' +
        '<td>' + esc(fmtDate(g.items[g.items.length - 1].started_at)) + '</td></tr>';
    }).join('');

    app.innerHTML =
      '<section class="mt-panel">' +
        '<div class="mt-btn-row" style="margin-top:0"><button class="mt-btn" id="back" type="button"><i class="bi bi-arrow-right"></i> חזרה לרשימה</button>' +
          '<button class="mt-btn" id="edit" type="button">עריכה</button>' +
          '<button class="mt-btn mt-btn-danger" id="del" type="button">מחיקת המבחן</button></div>' +
        '<h2 style="margin-top:12px">' + esc(t.title) + ' <span class="mt-badge ' + (t.active ? 'mt-badge-on' : 'mt-badge-off') + '">' + (t.active ? 'פעיל' : 'טיוטה') + '</span></h2>' +
        '<p class="mt-muted">' + esc(t.source || '') + ' · ניסיונות לתלמיד: ' + (s.attemptsMax || '?') + ' · מהירות יעד: ' + (s.targetWpm || '?') + ' מילים בדקה · לימוד לפני המבחן: ' + (s.allowStudy === false ? 'לא' : 'כן') + '</p>' +
        '<div class="mt-field"><label>קוד למבחן (התלמידים מזינים אותו)</label>' +
          '<div class="mt-btn-row" style="margin-top:0"><b style="font-size:28px;letter-spacing:3px">' + esc(t.task_code || '—') + '</b>' +
          (t.task_code ? '<button class="mt-btn" id="copy" type="button"><i class="bi bi-clipboard"></i> העתק קישור</button>' : '') + '</div>' +
          (t.task_code ? '<p class="mt-foot" style="word-break:break-all">' + esc(link) + '</p>' : '') +
        '</div>' +
        '<p id="msg" class="mt-msg" role="alert"></p>' +
      '</section>' +
      '<section class="mt-panel"><h2>תלמידים ותוצאות</h2>' +
        (groups.length
          ? '<div style="overflow-x:auto"><table class="mt-table"><thead><tr><th>שם</th><th>כיתה</th><th>ניסיונות</th><th>הכי טוב</th><th>אחרון</th><th>תאריך</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<p class="mt-muted">עדיין אין הגשות במבחן הזה.</p>') +
      '</section>' +
      '<section id="detail"></section>';

    if (note) say($('#msg'), note, 'ok');
    $('#back').addEventListener('click', function () { showList(); });
    $('#edit').addEventListener('click', function () { showEdit(t); });
    $('#del').addEventListener('click', function () {
      if (!window.confirm('למחוק את המבחן "' + t.title + '" וכל ההגשות שלו לצמיתות? אי אפשר לשחזר.')) return;
      MTS.deleteTest(t.id).then(function () { showList('המבחן נמחק.'); })
        .catch(function (e) { say($('#msg'), errText(e), 'err'); });
    });
    var copy = $('#copy');
    if (copy) copy.addEventListener('click', function () {
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject())
        .then(function () { say($('#msg'), 'הקישור הועתק.', 'ok'); })
        .catch(function () { say($('#msg'), 'לא הצלחנו להעתיק. העתק ידנית מהשורה למטה.', 'err'); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-g]'), function (tr) {
      tr.addEventListener('click', function () { showStudent(groups[Number(tr.getAttribute('data-g'))], s); });
    });
  }

  function showStudent(g, s) {
    var d = doneOf(g.items);
    var scores = d.map(function (a) { return a.result.overall; });
    var list = g.items.slice().reverse().map(function (a) {
      var ok = a.status === 'done' && a.result;
      return '<tr><td>' + esc(fmtDate(a.started_at)) + '</td><td>' +
        (ok ? '<b>' + a.result.overall + '</b>' : '<span class="mt-muted">לא הושלם</span>') + '</td><td>' +
        (ok ? a.result.stats.wordAccuracy + '% / ' + a.result.stats.letterAccuracy + '%' : '—') + '</td><td>' +
        (a.focus_lost || 0) + '</td><td>' +
        (ok ? '<button class="mt-btn" data-att="' + esc(a.id) + '" type="button">פתח</button>' : '') + '</td></tr>';
    }).join('');
    $('#detail').innerHTML = '<section class="mt-panel"><h2>' + esc(g.name) + (g.cls ? ' · ' + esc(g.cls) : '') + '</h2>' +
      (scores.length ? '<p class="mt-muted">התקדמות הציון הכללי לאורך הניסיונות:</p>' + MTV.progressSvg(scores) : '<p class="mt-muted">אין עדיין ניסיון שהושלם.</p>') +
      '<div style="overflow-x:auto;margin-top:12px"><table class="mt-table"><thead><tr><th>תאריך</th><th>ציון</th><th>דיוק מילים / אותיות</th><th>יציאות מהלשונית</th><th></th></tr></thead><tbody>' + list + '</tbody></table></div></section>';
    Array.prototype.forEach.call(document.querySelectorAll('[data-att]'), function (b) {
      b.addEventListener('click', function () {
        var a = g.items.filter(function (x) { return x.id === b.getAttribute('data-att'); })[0];
        showAttempt(a, g.name);
      });
    });
    $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- הגשה בודדת (חלון) ----------
  function showAttempt(a, name) {
    var r = a.result;
    var an = r.analysis || {};
    var st = r.stats;
    var kpis = [
      ['ציון כללי', r.overall], ['דיוק מילים', st.wordAccuracy + '%'], ['דיוק אותיות', st.letterAccuracy + '%'],
      ['קצב (מילים בדקה)', an.wpmNet != null ? an.wpmNet + ' (יעד ' + r.targetWpm + ')' : '—'],
      ['עוצמה ממוצעת', an.volume && an.volume.medianDb != null ? an.volume.medianDb + ' dB' : '—'],
      ['הפסקות ארוכות', an.longPauseCount != null ? String(an.longPauseCount) : '—'],
      ['יציאות מהלשונית', String(a.focus_lost || 0)]
    ];
    var ov = document.createElement('div');
    ov.className = 'mt-overlay';
    ov.innerHTML = '<section class="mt-panel" role="dialog" aria-label="פרטי הגשה">' +
      '<div class="mt-btn-row" style="margin-top:0"><button class="mt-btn" id="close" type="button">סגור</button>' +
      (me && me.isAdmin ? '<button class="mt-btn mt-btn-danger" id="delAtt" type="button">מחק הגשה</button>' : '') + '</div>' +
      '<h2 style="margin-top:12px">' + esc(name) + ' · ' + esc(fmtDate(a.started_at)) + '</h2>' +
      '<div class="mt-kpis">' + kpis.map(function (k) {
        return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b></div>';
      }).join('') + '</div>' +
      '<h3>משוב</h3><ul class="mt-list">' + MTV.feedbackLines(r, an).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
      '<h3>הנוסח, בצבעים</h3>' + MTV.legendHtml() + '<div class="mt-res-text">' + MTV.renderText(r.display) + '</div>' +
      '<h3>האודיו</h3><div id="aud"><p class="mt-muted">טוען הקלטה...</p></div>' +
      '<h3>עוצמה וגובה צליל</h3>' + MTV.graphSvg(an.series) +
      '<details style="margin-top:12px"><summary>התמלול המלא (AI)</summary><p style="white-space:pre-wrap">' + esc(r.transcript || '') + '</p></details>' +
      '<p class="mt-foot">הציון מתייחס לדיוק המילים והאותיות (80%) ולקצב ועוצמה (20%). הגייה, ניקוד וגוון אינם נכנסים לציון. התמלול הוא של AI ועלול לטעות; לכן ההקלטה כאן.</p>' +
      '<p id="msg" class="mt-msg" role="alert"></p></section>';
    document.body.appendChild(ov);
    function close() {
      if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
      ov.remove();
    }
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    $('#close', ov).addEventListener('click', close);
    var del = $('#delAtt', ov);
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('למחוק את ההגשה הזאת, כולל ההקלטה, לצמיתות?')) return;
      MTS.deleteAttempt(a.id).then(function () { close(); showTest(a.test_id, 'ההגשה נמחקה.'); })
        .catch(function (e) { say($('#msg', ov), errText(e), 'err'); });
    });
    MTS.getAudio(a.id).then(function (blob) {
      var box = $('#aud', ov);
      if (!blob) { box.innerHTML = '<p class="mt-muted">אין הקלטה שמורה להגשה הזאת.</p>'; return; }
      currentAudioUrl = URL.createObjectURL(blob);
      box.innerHTML = '<audio controls preload="metadata" src="' + currentAudioUrl + '"></audio>';
    }).catch(function (e) { $('#aud', ov).innerHTML = '<p class="mt-msg mt-msg-err">' + esc(errText(e)) + '</p>'; });
  }

  boot();
})();
