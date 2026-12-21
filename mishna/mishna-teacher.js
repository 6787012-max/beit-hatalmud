// mishna-teacher.js — מסך הרב: יצירת מבחנים (עם ספרייה מובנית או הדבקה), הגדרות, קוד מבחן,
// לוח מבחן (ממוצע, חציון, טבלת תלמידים ממוינת, מפת חום על הנוסח, ייצוא CSV והדפסה),
// תלמיד יחיד (התקדמות, טעויות חוזרות, השוואה בין ניסיונות), והגשה בודדת (ציר זמן עם השמעה, ערעורים, אישור מילה).
// גישה רק לאנשי צוות מחוברים (RLS בשרת). הקוד בכתובת הוא הקוד שהתלמיד מזין.
(function () {
  'use strict';
  var MTS = window.MTS, MTV = window.MTV, MT = window.MT;
  var esc = MTV.esc;
  var app = document.getElementById('app');
  var me = null;
  var currentAudioUrl = null;
  var DEMO = !!window.MT_DEMO;
  var PAGE = 200;           // שורות לעמוד ברשימה הקלה
  var HEAT_PAGE = 40;       // הגשות לעמוד כשטוענים את הנוסח המלא למפת החום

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
    return location.href.replace(/mishna\/teacher\.html.*$/, 'mishna/index.html').replace(/\?.*$/, '') + '?code=' + code;
  }
  function num(v) { return v == null || !isFinite(Number(v)) ? null : Number(v); }
  function avg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function median(a) {
    if (!a.length) return null;
    var b = a.slice().sort(function (x, y) { return x - y; });
    var m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  }
  function round1(v) { return v == null ? '—' : (Math.round(v * 10) / 10); }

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
    app.innerHTML = '<section class="mt-panel mt-noprint"><div class="mt-btn-row" style="margin-top:0">' +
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

  // ---------- נתונים למבחן ----------
  // נתוני הגשות קלים (בלי התוצאה המלאה), בעמודים. כשצריך נוסח מלא — פותחים הגשה אחת בכל פעם.
  async function loadAllLight(testId, cb) {
    var all = [], from = 0;
    for (;;) {
      var page = await MTS.listAttemptsPage(testId, from);
      all = all.concat(page);
      if (cb) cb(all.length);
      if (page.length < PAGE) break;
      from += PAGE;
    }
    return all;
  }

  function groupByStudent(atts) {
    var by = {};
    atts.forEach(function (a) {
      var k = String(a.student_name || '').toLowerCase();
      (by[k] = by[k] || { name: a.student_name, cls: a.class_name || '', items: [] }).items.push(a);
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }
  function doneOf(list) {
    return list.filter(function (a) { return a.status === 'done' && num(a.score) != null; });
  }
  function summaryOf(g) {
    var d = doneOf(g.items);
    var scores = d.map(function (a) { return Number(a.score); });
    var hes = d.map(function (a) { return num(a.hes); }).filter(function (x) { return x != null; });
    return {
      n: d.length,
      best: scores.length ? Math.max.apply(null, scores) : null,
      last: scores.length ? scores[scores.length - 1] : null,
      avg: avg(scores),
      hes: avg(hes),
      engine: d.length ? d[d.length - 1].engine || '' : ''
    };
  }

  // ---------- לוח מבחן ----------
  var sortMode = 'name';

  async function showTest(id, note) {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">טוען...</p></section>';
    var tests, atts;
    try {
      tests = await MTS.listTests();
      atts = await loadAllLight(id);
    } catch (e) {
      app.innerHTML = '<section class="mt-panel mt-err">' + esc(errText(e)) + '</section>';
      return;
    }
    var t = tests.filter(function (x) { return x.id === id; })[0];
    if (!t) { return showList('המבחן לא נמצא.'); }
    renderTest(t, atts, note);
  }

  function renderTest(t, atts, note) {
    var s = t.settings || {};
    var link = studentUrl(t.task_code || '');
    var groups = groupByStudent(atts);
    var allDone = doneOf(atts).map(function (a) { return Number(a.score); });
    var kpi = [
      ['תלמידים', String(groups.length)],
      ['הגשות שהושלמו', String(allDone.length)],
      ['ממוצע', round1(avg(allDone))],
      ['חציון', round1(median(allDone))],
      ['המבחן', t.active ? 'פעיל' : 'טיוטה']
    ];
    app.innerHTML =
      '<section class="mt-panel mt-noprint">' +
        '<div class="mt-btn-row" style="margin-top:0"><button class="mt-btn" id="back" type="button"><i class="bi bi-arrow-right"></i> חזרה לרשימה</button>' +
          '<button class="mt-btn" id="edit" type="button">עריכה</button>' +
          '<button class="mt-btn" id="printBtn" type="button"><i class="bi bi-printer"></i> הדפסה</button>' +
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

      '<section class="mt-panel">' +
        '<h2>לוח המבחן</h2>' +
        '<div class="mt-kpis">' + kpi.map(function (k) {
          return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(String(k[1])) + '</b></div>';
        }).join('') + '</div>' +
        '<div class="mt-btn-row mt-noprint">' +
          '<button class="mt-btn" id="csv" type="button"><i class="bi bi-filetype-csv"></i> ייצוא CSV</button>' +
          '<button class="mt-btn" id="heat" type="button">מפת חום על הנוסח</button>' +
          '<label class="mt-inline">מיון: <select id="sort" class="mt-select" style="width:auto">' +
            '<option value="name">שם</option><option value="best">הכי טוב (מהגבוה)</option><option value="last">אחרון (מהנמוך)</option></select></label>' +
        '</div>' +
        '<div id="heatBox"></div>' +
      '</section>' +

      '<section class="mt-panel"><h2>תלמידים ותוצאות</h2>' +
        (groups.length
          ? '<div style="overflow-x:auto"><table class="mt-table" id="stuTable"><thead><tr><th>שם</th><th>כיתה</th><th>ניסיונות</th><th>הכי טוב</th><th>אחרון</th><th>ממוצע</th><th>עצירות ארוכות (ממוצע)</th><th>תאריך אחרון</th></tr></thead><tbody id="stuBody"></tbody></table></div>'
          : '<p class="mt-muted">עדיין אין הגשות במבחן הזה.</p>') +
      '</section>' +
      '<section id="detail"></section>';

    if (note) say($('#msg'), note, 'ok');
    $('#back').addEventListener('click', function () { showList(); });
    $('#edit').addEventListener('click', function () { showEdit(t); });
    $('#printBtn').addEventListener('click', function () { window.print(); });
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
    $('#sort').value = sortMode;
    $('#sort').addEventListener('change', function () { sortMode = $('#sort').value; drawStudents(); });
    $('#csv').addEventListener('click', function () { exportCsv(t, groups); });
    $('#heat').addEventListener('click', function () { loadHeat(t, groups); });

    function drawStudents() {
      var rows = groups.map(function (g, gi) { return { g: g, gi: gi, s: summaryOf(g) }; });
      rows.sort(function (a, b) {
        if (sortMode === 'best') return (b.s.best == null) - (a.s.best == null) || (b.s.best || 0) - (a.s.best || 0);
        if (sortMode === 'last') return (a.s.last == null) - (b.s.last == null) || (a.s.last || 0) - (b.s.last || 0);
        return String(a.g.name).localeCompare(String(b.g.name), 'he');
      });
      $('#stuBody').innerHTML = rows.map(function (r) {
        var lastAt = r.g.items.length ? r.g.items[r.g.items.length - 1].started_at : null;
        return '<tr data-g="' + r.gi + '" style="cursor:pointer"><td><b>' + esc(r.g.name) + '</b></td><td>' + esc(r.g.cls) + '</td>' +
          '<td>' + r.s.n + ' מתוך ' + (s.attemptsMax || '?') + '</td><td>' + round1(r.s.best) + '</td><td>' + round1(r.s.last) + '</td>' +
          '<td>' + round1(r.s.avg) + '</td><td>' + round1(r.s.hes) + '</td><td>' + esc(lastAt ? fmtDate(lastAt) : '—') + '</td></tr>';
      }).join('');
      Array.prototype.forEach.call(document.querySelectorAll('[data-g]'), function (tr) {
        tr.addEventListener('click', function () { showStudent(groups[Number(tr.getAttribute('data-g'))], s); });
      });
    }
    if (groups.length) drawStudents();
    window.__mtTest = t;
  }

  // מפת חום: טוענים את הנוסח המלא של ההגשות שהושלמו (בעמודים קטנים), וסופרים טעויות לפי מילה
  async function loadHeat(t, groups) {
    var box = $('#heatBox');
    box.innerHTML = '<p class="mt-muted" id="heatMsg">טוען את הנוסח של ההגשות...</p>';
    var counts = [], n = 0, from = 0, exp = MT.tokens(t.body || '');
    try {
      for (;;) {
        var rows = await MTS.listDisplays(t.id, from, HEAT_PAGE);
        rows.forEach(function (r) {
          if (!Array.isArray(r.display)) return;      // הגשה ישנה בלי נוסח: מדלגים בלי שגיאה
          n += 1;
          r.display.forEach(function (d) {
            if ((d.k === 'wrong' || d.k === 'miss' || d.k === 'unsure') && d.ei != null) counts[d.ei] = (counts[d.ei] || 0) + 1;
          });
        });
        if (rows.length < HEAT_PAGE) break;
        from += HEAT_PAGE;
        $('#heatMsg').textContent = 'טוען... ' + n + ' הגשות עד כה';
      }
    } catch (e) { box.innerHTML = '<p class="mt-msg mt-msg-err">' + esc(errText(e)) + '</p>'; return; }
    var hardest = exp.map(function (tok, i) { return { i: i, raw: tok.raw, c: counts[i] || 0 }; })
      .filter(function (x) { return x.c > 0; }).sort(function (a, b) { return b.c - a.c; }).slice(0, 8);
    box.innerHTML = '<p class="mt-muted">מבוסס על ' + n + ' הגשות שהושלמו. ככל שהמילה אדומה יותר, יותר תלמידים טעו בה.</p>' +
      MTV.heatHtml(t.body, counts, n) +
      '<h3>המילים שהכי הרבה טועים בהן</h3>' +
      (hardest.length
        ? '<ol class="mt-list">' + hardest.map(function (x) {
            return '<li><b>' + esc(x.raw) + '</b> · ' + x.c + ' טעויות (' + Math.round(100 * x.c / Math.max(1, n)) + '% מההגשות)</li>';
          }).join('') + '</ol>'
        : '<p class="mt-muted">לא נמצאו טעויות.</p>');
  }

  // ייצוא CSV של טבלת התלמידים (עם BOM כדי שאקסל יקרא עברית)
  function exportCsv(t, groups) {
    var head = ['שם', 'כיתה', 'הגשות שהושלמו', 'הכי טוב', 'אחרון', 'ממוצע', 'עצירות ארוכות בממוצע'];
    var lines = [head.map(csvCell).join(',')];
    groups.forEach(function (g) {
      var s2 = summaryOf(g);
      lines.push([g.name, g.cls, s2.n, round1(s2.best), round1(s2.last), round1(s2.avg), round1(s2.hes)].map(csvCell).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mishna-' + String(t.title).replace(/[\\/:*?"<>|]/g, '_') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // ---------- תלמיד יחיד: התקדמות, טעויות חוזרות, השוואה ----------
  async function showStudent(g, s) {
    var d = doneOf(g.items);
    var scores = d.map(function (a) { return Number(a.score); });
    var list = g.items.slice().reverse().map(function (a) {
      var ok = a.status === 'done' && num(a.score) != null;
      return '<tr><td>' + esc(fmtDate(a.started_at)) + '</td><td>' +
        (ok ? '<b>' + a.score + '</b>' : '<span class="mt-muted">לא הושלם</span>') + '</td><td>' +
        (ok ? round1(a.wordAcc) + '% / ' + round1(a.letterAcc) + '%' : '—') + '</td><td>' +
        (ok ? round1(a.pace) : '—') + '</td><td>' +
        (ok ? (a.hes == null ? '—' : a.hes) : '—') + '</td><td>' +
        (ok ? esc(a.engine === 'browser' ? 'במכשיר' : (a.engine === 'server' ? 'בשרת' : '—')) : '—') + '</td><td>' +
        (a.focus_lost || 0) + '</td><td>' +
        (ok ? '<button class="mt-btn" data-att="' + esc(a.id) + '" type="button">פתח</button>' : '') + '</td></tr>';
    }).join('');
    var first = scores.length ? scores[0] : null, lastS = scores.length ? scores[scores.length - 1] : null;
    var change = scores.length > 1 ? (lastS - first) : null;
    $('#detail').innerHTML = '<section class="mt-panel"><h2>' + esc(g.name) + (g.cls ? ' · ' + esc(g.cls) : '') + '</h2>' +
      (scores.length
        ? '<p class="mt-muted">התקדמות הציון הכללי לאורך הניסיונות:</p>' + MTV.progressSvg(scores) +
          '<p>' + (change == null ? 'יש ניסיון אחד בלבד, אין השוואה.' :
            (change > 0 ? 'שיפור של ' + change + ' נקודות מהניסיון הראשון.' : change < 0 ? 'ירידה של ' + (-change) + ' נקודות מהניסיון הראשון.' : 'הציון לא השתנה מהניסיון הראשון.')) + '</p>'
        : '<p class="mt-muted">אין עדיין ניסיון שהושלם.</p>') +
      '<div style="overflow-x:auto;margin-top:12px"><table class="mt-table"><thead><tr><th>תאריך</th><th>ציון</th><th>דיוק מילים / אותיות</th><th>קצב (מילים בדקה)</th><th>עצירות ארוכות</th><th>תמלול</th><th>יציאות מהלשונית</th><th></th></tr></thead><tbody>' + list + '</tbody></table></div>' +
      '<div id="errs"></div></section>';
    Array.prototype.forEach.call(document.querySelectorAll('[data-att]'), function (b) {
      b.addEventListener('click', function () {
        showAttempt(b.getAttribute('data-att'), g.name);
      });
    });
    $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    // טעויות חוזרות: נטענות מההגשות המלאות של התלמיד (מעט הגשות לתלמיד)
    if (d.length) {
      try {
        var full = await Promise.all(d.map(function (a) { return MTS.getAttempt(a.id); }));
        var tally = {};
        full.forEach(function (a) {
          var disp = a && a.result && Array.isArray(a.result.display) ? a.result.display : [];
          disp.forEach(function (x) {
            if (x.k === 'miss' || x.k === 'wrong') tally[x.text] = (tally[x.text] || 0) + 1;
          });
        });
        var top = Object.keys(tally).map(function (k) { return { w: k, c: tally[k] }; })
          .sort(function (a, b) { return b.c - a.c; }).slice(0, 8);
        var errBox = $('#errs');
        if (errBox) errBox.innerHTML = '<h3>טעויות שחוזרות</h3>' + (top.length && top[0].c > 1
          ? '<p class="mt-muted">מילים שטעה בהן יותר מפעם אחת:</p><ul class="mt-list">' +
            top.filter(function (x) { return x.c > 1; }).map(function (x) {
              return '<li><b>' + esc(x.w) + '</b> · ' + x.c + ' פעמים</li>';
            }).join('') + '</ul>'
          : '<p class="mt-muted">לא נמצאו מילים שחוזרות בטעות.</p>');
      } catch (e) {
        var eb = $('#errs'); if (eb) eb.innerHTML = '<p class="mt-msg mt-msg-err">' + esc(errText(e)) + '</p>';
      }
    }
  }

  // ---------- הגשה בודדת (חלון): ציר זמן, השמעה, ערעורים ואישור מילה ----------
  async function showAttempt(id, name) {
    var ov = document.createElement('div');
    ov.className = 'mt-overlay';
    ov.innerHTML = '<section class="mt-panel" role="dialog" aria-label="פרטי הגשה"><p class="mt-muted">טוען...</p></section>';
    document.body.appendChild(ov);
    function close() {
      if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
      ov.remove();
    }
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    var a;
    try { a = await MTS.getAttempt(id); }
    catch (e) { ov.querySelector('section').innerHTML = '<p class="mt-msg mt-msg-err">' + esc(errText(e)) + '</p><button class="mt-btn" id="close" type="button">סגור</button>'; $('#close', ov).addEventListener('click', close); return; }
    if (!a || !a.result) { ov.querySelector('section').innerHTML = '<p class="mt-muted">ההגשה לא נמצאה.</p><button class="mt-btn" id="close" type="button">סגור</button>'; $('#close', ov).addEventListener('click', close); return; }
    var r0 = a.result;
    // אישורים קודמים של הרב מחושבים מחדש על התוצאה (הציון מתעדכן)
    var approvals = Array.isArray(r0.approvals) ? r0.approvals.slice() : [];
    var r = approvals.length ? MT.applyOverrides(r0, { approved: approvals }) : r0;
    var an = r.analysis || {};
    var st = r.stats || {};
    var appeals = Array.isArray(r.appeals) ? r.appeals : [];
    var test = window.__mtTest;
    var pace = r.pace || (r.words && window.MTP ? window.MTP.analyzePace(r.words, (test && test.body) || '', { targetWpm: r.targetWpm, recordSec: r.durationSec }) : null);

    function render() {
      var kpis = [
        ['ציון כללי', r.overall], ['דיוק מילים', st.wordAccuracy + '%'], ['דיוק אותיות', st.letterAccuracy + '%'],
        ['מילים נכונות', (st.correctWords || 0) + ' מתוך ' + (st.expectedWords || 0)],
        ['עוצמה ממוצעת', an.volume && an.volume.medianDb != null ? '\u200E' + an.volume.medianDb + ' dB' : '—'],
        ['לא ברור', String(st.unsureWords || 0)],
        ['יציאות מהלשונית', String(a.focus_lost || 0)]
      ];
      var flagged = (r.display || []).filter(function (d) { return d.k === 'wrong' || d.k === 'miss' || d.k === 'unsure'; });
      var appealHtml = appeals.length
        ? '<h3>ערעורי התלמיד</h3><ul class="mt-list">' + appeals.map(function (ap) {
            var item = (r.display || []).filter(function (d) { return d.i === ap.i; })[0];
            return '<li>' + esc(item ? item.text : '') + ' · ' + esc(ap.at ? fmtDate(ap.at) : '') +
              (approvals.indexOf(ap.i) >= 0 ? ' · אושר' : ' <button class="mt-btn mt-btn-sm" data-approve="' + ap.i + '" type="button">אשר כנכון</button>') + '</li>';
          }).join('') + '</ul>'
        : '';
      var ap2 = flagged.length
        ? '<h3>מילים לאישור</h3><p class="mt-muted">לחיצה על מילה מסמנת אותה כנכונה (לאחר שמיעה). הציון יחושב מחדש.</p>' +
          '<div class="mt-btn-row" style="margin-top:0">' + flagged.map(function (d) {
            var on = approvals.indexOf(d.i) >= 0;
            return '<button type="button" class="mt-btn mt-btn-sm ' + (on ? 'mt-btn-primary' : '') + '" data-tog="' + d.i + '">' +
              esc(d.text) + (d.got ? ' (נשמע: ' + esc(d.got) + ')' : ' (לא נאמרה)') + (on ? ' ✓' : '') + '</button>';
          }).join('') + '</div>' +
          '<div class="mt-btn-row"><button class="mt-btn mt-btn-primary" id="saveAppr" type="button">שמור אישורים</button></div>' +
          '<p id="apMsg" class="mt-msg" role="status"></p>'
        : '';
      ov.querySelector('section').innerHTML =
        '<div class="mt-btn-row" style="margin-top:0"><button class="mt-btn" id="close" type="button">סגור</button>' +
        (me && me.isAdmin ? '<button class="mt-btn mt-btn-danger" id="delAtt" type="button">מחק הגשה</button>' : '') + '</div>' +
        '<h2 style="margin-top:12px">' + esc(name) + ' · ' + esc(fmtDate(a.started_at)) + '</h2>' +
        '<p class="mt-muted">תמלול: ' + (r.engine === 'browser' ? 'במכשיר התלמיד' : (r.engine === 'server' ? 'בשרת התמלול' : 'לא ידוע')) +
          (r.fallback ? ' · נפל לשרת' : '') + (r.computeMs != null ? ' · זמן חישוב במכשיר: ' + Math.round(r.computeMs / 100) / 10 + ' שנ׳' : '') +
          (r.waitMs != null ? ' · המתנה אחרי "סיימתי": ' + Math.round(r.waitMs / 100) / 10 + ' שנ׳' : '') + '</p>' +
        '<div class="mt-kpis">' + kpis.map(function (k) {
          return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(String(k[1])) + '</b></div>';
        }).join('') + '</div>' +
        MTV.paceTeacherHtml(pace) +
        '<h3>משוב</h3><ul class="mt-list">' + MTV.feedbackLines(r, an, pace).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
        '<h3>הנוסח, בצבעים</h3>' + MTV.legendHtml() + '<div class="mt-res-text">' + MTV.renderText(r.display) + '</div>' +
        ap2 + appealHtml +
        '<h3>ציר זמן והאודיו</h3>' +

        '<div id="aud"><p class="mt-muted">טוען הקלטה...</p></div>' +
        MTV.timelineHtml(r.words, pace ? window.MTP.timelinePauses(pace, false) : r.timing) +
        '<h3>עוצמה וגובה צליל</h3>' + MTV.graphSvg(an.series) +
        '<details style="margin-top:12px"><summary>התמלול המלא</summary><p style="white-space:pre-wrap">' + esc(r.transcript || '') + '</p></details>' +
        '<p class="mt-foot">הציון מתייחס לדיוק המילים והאותיות (80%) ולקצב ועוצמה (20%). הגייה, ניקוד וגוון אינם נכנסים לציון. הגייה אשכנזית וספרדית מתקבלות. התמלול הוא של שרת התמלול של המערכת או של מנוע המכשיר, ועלול לטעות; לכן ההקלטה כאן.</p>' +
        '<p id="msg" class="mt-msg" role="alert"></p>';

      $('#close', ov).addEventListener('click', close);
      var del = $('#delAtt', ov);
      if (del) del.addEventListener('click', function () {
        if (!window.confirm('למחוק את ההגשה הזאת, כולל ההקלטה, לצמיתות?')) return;
        MTS.deleteAttempt(a.id).then(function () { close(); showTest(a.test_id, 'ההגשה נמחקה.'); })
          .catch(function (e) { say($('#msg', ov), errText(e), 'err'); });
      });
      Array.prototype.forEach.call(ov.querySelectorAll('[data-tog]'), function (b) {
        b.addEventListener('click', function () {
          var i = Number(b.getAttribute('data-tog'));
          var p = approvals.indexOf(i);
          if (p >= 0) approvals.splice(p, 1); else approvals.push(i);
          r = approvals.length ? MT.applyOverrides(r0, { approved: approvals }) : r0;
          st = r.stats;
          render();
        });
      });
      Array.prototype.forEach.call(ov.querySelectorAll('[data-approve]'), function (b) {
        b.addEventListener('click', function () {
          var i = Number(b.getAttribute('data-approve'));
          if (approvals.indexOf(i) < 0) approvals.push(i);
          r = MT.applyOverrides(r0, { approved: approvals });
          st = r.stats;
          render();
        });
      });
      var save = $('#saveAppr', ov);
      if (save) save.addEventListener('click', function () {
        if (DEMO) return say($('#apMsg', ov), 'נשמר (הדגמה). בשרת האישור ישמר אחרי עדכון המסד.', 'ok');
        var patch = { overall: r.overall, textScore: r.textScore, paceScore: r.paceScore, volumeScore: r.volumeScore, stats: r.stats, display: r.display };
        MTS.setApprovals(a.id, approvals, patch).then(function () {
          say($('#apMsg', ov), 'האישורים נשמרו. הציון עודכן.', 'ok');
        }).catch(function (e) {
          say($('#apMsg', ov), errText(e) + ' האישור מוצג במסך הזה בלבד, ולא נשמר.', 'err');
        });
      });
      Array.prototype.forEach.call(ov.querySelectorAll('[data-t]'), function (b) {
        b.addEventListener('click', function () {
          var au = $('#tAudio', ov);
          if (!au || !au.src) return;
          au.currentTime = Number(b.getAttribute('data-t')) || 0;
          au.play().catch(function () {});
        });
      });
    }
    render();

    // השמעת ההקלטה (אם נשמרה)
    try {
      var blob = await MTS.getAudio(a.id);
      var box = $('#aud', ov);
      if (!box) return;
      if (!blob) { box.innerHTML = '<p class="mt-muted">אין הקלטה שמורה להגשה הזאת.</p>'; return; }
      currentAudioUrl = URL.createObjectURL(blob);
      box.innerHTML = '<audio id="tAudio" controls preload="metadata" src="' + currentAudioUrl + '"></audio>';
    } catch (e) {
      var b2 = $('#aud', ov);
      if (b2) b2.innerHTML = '<p class="mt-msg mt-msg-err">' + esc(errText(e)) + '</p>';
    }
    return test;
  }

  boot();
})();
