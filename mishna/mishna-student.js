// mishna-student.js — מסך התלמיד (ציבורי, בלי חשבון): קוד מבחן + שם → לימוד (אם הותר) →
// התחלת מבחן (הטקסט יוצא מהמסך ומה-DOM) → ספירה לאחור → הקלטה עם מד עוצמה בלי טקסט → "סיימתי" →
// תמלול, השוואה וניתוח קול → תוצאה צבעונית.
(function () {
  'use strict';
  var MT = window.MT, MTS = window.MTS, MTA = window.MTA, MTV = window.MTV;
  var app = document.getElementById('app');

  // מצב לילה/יום (אותו מפתח כמו באתר הראשי)
  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qs(name) {
    var m = location.search.match(new RegExp('[?&]' + name + '=([^&]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function fmtMs(sec) {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  function $(s) { return document.querySelector(s); }

  // מצב המבחן הנוכחי. הטקסט של המשנה נשמר כאן בזיכרון בלבד, לא ב-DOM בזמן ההקלטה.
  var st = {
    code: '', name: '', cls: '', task: null,
    ticket: null, body: '', targetWpm: 100, attemptsLeft: 0,
    stream: null, rec: null, recording: false, focus: 0, lastFocus: 0,
    frames: null, wav: null, durationSec: 0, timer: null, levels: [], fsOn: false
  };

  // ---------- מסכים ----------
  function renderEnter(msg) {
    st.code = st.code || qs('code');
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>כניסה למבחן</h2>' +
      '<p class="mt-muted">הכנס את קוד המבחן שקיבלת מהרב, ואת השם שלך. אין צורך בחשבון.</p>' +
      '<div class="mt-field"><label for="code">קוד מבחן (6 ספרות)</label>' +
      '<input id="code" class="mt-input" inputmode="numeric" autocomplete="off" maxlength="6" value="' + esc(st.code) + '"></div>' +
      '<div class="mt-field"><label for="nm">שם</label>' +
      '<input id="nm" class="mt-input" maxlength="80" autocomplete="name" value="' + esc(st.name) + '"></div>' +
      '<div class="mt-field"><label for="cl">כיתה (לא חובה)</label>' +
      '<input id="cl" class="mt-input" maxlength="40" value="' + esc(st.cls) + '"></div>' +
      '<button id="go" class="mt-btn mt-btn-primary mt-btn-big" type="button">המשך</button>' +
      '<p id="msg" class="mt-msg mt-msg-err" role="alert">' + esc(msg || '') + '</p>' +
      '</section>';
    $('#go').addEventListener('click', function () {
      var code = $('#code').value.trim();
      var name = $('#nm').value.trim();
      if (!/^[0-9]{6}$/.test(code)) return say('הקוד צריך להיות 6 ספרות.');
      if (!name) return say('כתוב את השם שלך.');
      st.code = code; st.name = name; st.cls = $('#cl').value.trim();
      loadTask();
    });
    function say(t) { $('#msg').textContent = t; }
  }

  function loadTask() {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">טוען...</p></section>';
    MTS.getTask(st.code, st.name).then(function (t) {
      if (!t) return renderEnter('לא נמצא מבחן פעיל עם הקוד הזה.');
      st.task = t;
      renderTask();
    }).catch(function (e) { renderEnter(MTS.errText(e)); });
  }

  function renderTask() {
    var t = st.task;
    st.attemptsLeft = Math.max(0, (t.attemptsMax || 0) - (t.attemptsDone || 0));
    var study = '';
    if (t.allowStudy && t.body) {
      study = '<h2>לימוד לפני המבחן</h2><div class="mt-text">' + esc(t.body) + '</div>' +
        '<p class="mt-muted">כשתהיה מוכן, לחץ "התחל מבחן". המשנה תיעלם מהמסך.</p>';
    }
    var blocked = st.attemptsLeft <= 0;
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>' + esc(t.title) + '</h2>' +
      (t.source ? '<p class="mt-muted">' + esc(t.source) + '</p>' : '') +
      '<p>ניסיונות שנותרו: <b>' + st.attemptsLeft + '</b> מתוך ' + (t.attemptsMax || 0) + '</p>' +
      study +
      (blocked
        ? '<p class="mt-msg mt-msg-err">מיצית את כל הניסיונות במבחן הזה.</p>'
        : '<p class="mt-muted">כשתתחיל: הטקסט ייעלם, תאושר גישה למיקרופון, ואחרי ספירה לאחור ההקלטה תתחיל. אפשר לסיים בלחיצה על "סיימתי" (עד 2 דקות).</p>' +
          '<div class="mt-btn-row"><button id="start" class="mt-btn mt-btn-primary mt-btn-big" type="button">התחל מבחן</button></div>') +
      '<div class="mt-btn-row"><button id="back" class="mt-btn" type="button">חזרה לכניסה</button></div>' +
      '<p id="msg" class="mt-msg mt-msg-err" role="alert"></p>' +
      '</section>';
    if (!blocked) $('#start').addEventListener('click', startAttempt);
    $('#back').addEventListener('click', function () { renderEnter(''); });
  }

  // ---------- התחלה ----------
  function startAttempt() {
    requestFullscreen();                       // בתוך הלחיצה (דרישת הדפדפן)
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מכין את המבחן...</p></section>';
    MTS.startAttempt(st.code, st.name, st.cls).then(function (a) {
      st.ticket = a.ticket;
      st.body = a.body || '';
      st.targetWpm = a.targetWpm || 100;
      // הטקסט יוצא מה-DOM ומהאובייקט של המשימה. נשאר רק בזיכרון של השיחה הזאת.
      st.task.body = null;
      app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מבקש גישה למיקרופון...</p></section>';
      return MTA.openMic();
    }).then(function (stream) {
      st.stream = stream;
      countdown(3);
    }).catch(function (e) {
      if (e && e.kind === 'mt_attempts_over' || e && e.kind === 'mt_rate_limited' || e && e.kind === 'mt_busy' || e && e.kind === 'mt_not_found') {
        return showError(MTS.errText(e), true);
      }
      var m = e && e.kind;
      if (m === 'mic_denied') return showError('צריך לאשר גישה למיקרופון בדפדפן, ואז לנסות שוב.', false);
      if (m === 'mic_missing' || m === 'no_mic_api') return showError('לא נמצא מיקרופון שאפשר להשתמש בו במכשיר הזה.', false);
      showError(MTS.errText(e), false);
    });
  }

  function showError(text, final) {
    var btn = final
      ? '<div class="mt-btn-row"><button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>'
      : '<div class="mt-btn-row"><button id="retry" class="mt-btn mt-btn-primary" type="button">נסה שוב</button>' +
        '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>';
    app.innerHTML = '<section class="mt-panel mt-err"><p class="mt-msg mt-msg-err">' + esc(text) + '</p>' + btn + '</section>';
    var r = $('#retry'); if (r) r.addEventListener('click', loadTask);
    $('#home').addEventListener('click', function () { renderEnter(''); });
  }

  function countdown(n) {
    var shown = n;
    app.innerHTML = '<section class="mt-panel"><p class="mt-hint">ההקלטה מתחילה...</p><div class="mt-count" id="cnt">' + shown + '</div></section>';
    var iv = setInterval(function () {
      shown -= 1;
      if (shown <= 0) { clearInterval(iv); return beginRecording(); }
      var c = $('#cnt'); if (c) c.textContent = shown;
    }, 1000);
  }

  // ---------- הקלטה ----------
  function beginRecording() {
    st.recording = true; st.focus = 0; st.levels = [];
    app.innerHTML =
      '<section class="mt-panel mt-rec-head">' +
      '<div class="mt-timer" id="timer"><span class="mt-dot"></span>0:00</div>' +
      '<canvas id="meter" class="mt-meter" aria-label="מד עוצמת קול"></canvas>' +
      '<p class="mt-hint">אמור את המשנה בקול, בלי לעצור. כשתסיים, לחץ "סיימתי".</p>' +
      '<p class="mt-hint" style="font-size:14px">(הקלטה מוגבלת ל-' + Math.round(MTA.MAX_SEC / 60) + ' דקות)</p>' +
      '<div class="mt-btn-row" style="justify-content:center"><button id="stop" class="mt-btn mt-btn-danger mt-btn-big" type="button">סיימתי</button></div>' +
      '</section>';
    $('#stop').addEventListener('click', function () { stopAndProcess(); });

    st.rec = new MTA.Recorder(st.stream, onLevel);
    st.rec.onAutoStop = function () { stopAndProcess(); };
    try { st.rec.start(); }
    catch (e) { st.recording = false; return showError('לא ניתן להקליט בדפדפן הזה. נסה דפדפן אחר.', false); }

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFsChange);
    st.timer = setInterval(function () {
      var el = $('#timer');
      if (el && st.rec) el.innerHTML = '<span class="mt-dot"></span>' + fmtMs(st.rec.elapsed());
    }, 200);
  }

  function onLevel(db) {
    st.levels.push(db);
    if (st.levels.length > 160) st.levels.shift();
    var cv = $('#meter');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var n = st.levels.length, bw = Math.max(2, w / 160);
    var css = getComputedStyle(document.body);
    var color = css.getPropertyValue('--primary').trim() || '#0a4256';
    ctx.fillStyle = color;
    for (var i = 0; i < n; i++) {
      var v = Math.max(0, Math.min(1, (st.levels[i] + 70) / 70));   // -70..0 dB → 0..1
      var bh = Math.max(2, v * (h - 8));
      ctx.fillRect(w - (n - i) * bw, (h - bh) / 2, bw * 0.7, bh);
    }
  }

  function onVis() { if (document.hidden) countFocus(); }
  function onBlur() { countFocus(); }
  function onFsChange() { if (st.recording && st.fsOn && !document.fullscreenElement) countFocus(); }
  function countFocus() {
    if (!st.recording) return;
    var now = Date.now();
    if (now - st.lastFocus < 800) return;      // אירוע אחד בלי ספירה כפולה
    st.lastFocus = now;
    st.focus += 1;
  }
  function requestFullscreen() {
    var el = document.documentElement;
    try {
      if (el.requestFullscreen) el.requestFullscreen().then(function () { st.fsOn = true; }).catch(function () {});
    } catch (_) {}
  }
  function leaveFullscreen() {
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {}); } catch (_) {}
    st.fsOn = false;
  }

  function stopAndProcess() {
    if (!st.recording || !st.rec) return;
    st.recording = false;
    clearInterval(st.timer);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('fullscreenchange', onFsChange);
    leaveFullscreen();
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מעבד את ההקלטה. זה יכול לקחת כמה שניות...</p></section>';
    var rec = st.rec;
    rec.stop().then(function (out) {
      st.frames = out.frames;
      st.wav = out.wav;
      st.durationSec = out.durationSec;
      rec.dispose(); st.rec = null; st.stream = null;
      return processAudio();
    }).catch(function () {
      try { rec.dispose(); } catch (_) {}
      st.rec = null; st.stream = null;
      showError('לא הצלחנו לעבד את ההקלטה. נסה שוב.', false);
    });
  }

  // ---------- תמלול, השוואה וציון ----------
  function processAudio() {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מתמלל ומשווה לנוסח...</p></section>';
    var b64 = MTA.toBase64(st.wav);
    return MTS.evaluate(st.ticket, b64).then(function (ev) {
      var transcript = String(ev.transcript || '');
      var res = MT.diffTexts(st.body, transcript);
      var an = MT.analyzeRecording(st.frames, { wordCount: res.stats.spokenWords, targetWpm: st.targetWpm });
      var sc = MT.scoreAttempt(res.stats.textScore, an);
      var result = {
        overall: sc.overall, paceScore: sc.paceScore, volumeScore: sc.volumeScore,
        textScore: res.stats.textScore, stats: res.stats, display: res.display,
        skips: res.skips, repeats: res.repeats, analysis: an,
        transcript: transcript, durationSec: st.durationSec, targetWpm: st.targetWpm,
        title: st.task.title,
        transcriptWarning: ev.foreign_script ? 'ייתכן שהתמלול לא מדויק, כדאי לנסות שוב.' : ''
      };
      if (JSON.stringify(result).length > 75000) { delete result.analysis.series; }
      st.result = result;
      return MTS.finish(st.ticket, result, st.focus);
    }).then(function () {
      showResult(st.result);
    }).catch(function (e) {
      if (e && (e.kind === 'mt_ticket_invalid')) {
        return showError(MTS.errText(e), true);
      }
      // כשל זמני (תמלול/רשת): ההקלטה נשמרת בזיכרון ואפשר לשלוח שוב
      app.innerHTML = '<section class="mt-panel mt-err"><p class="mt-msg mt-msg-err">' + esc(MTS.errText(e)) +
        '</p><p class="mt-muted">ההקלטה עדיין שמורה במכשיר. לא צריך להקליט שוב.</p>' +
        '<div class="mt-btn-row"><button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה לעבד שוב</button></div></section>';
      $('#again').addEventListener('click', processAudio);
    });
  }

  // פונקציות התצוגה המשותפות לתלמיד ולמורה נמצאות ב-mishna-view.js
  var feedbackLines = MTV.feedbackLines, renderText = MTV.renderText, graphSvg = MTV.graphSvg;

  function showResult(r) {
    var s = r.stats, an = r.analysis || {};
    var left = st.attemptsLeft - 1;
    var kpis = [
      ['דיוק מילים', s.wordAccuracy + '%'],
      ['דיוק אותיות', s.letterAccuracy + '%'],
      ['קצב (מילים בדקה)', an.wpmNet != null ? an.wpmNet + ' (יעד ' + r.targetWpm + ')' : '—'],
      ['עוצמה ממוצעת', an.volume && an.volume.medianDb != null ? an.volume.medianDb + ' dB' : '—'],
      ['הפסקות ארוכות', an.longPauseCount != null ? String(an.longPauseCount) : '—']
    ];
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>תוצאה: ' + esc(r.title) + '</h2>' +
      '<div class="mt-score">' +
        '<div class="mt-circle">' + r.overall + '<small>ציון כללי</small></div>' +
        '<div class="mt-kpis">' + kpis.map(function (k) {
          return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b></div>';
        }).join('') + '</div>' +
      '</div>' +
      '</section>' +
      '<section class="mt-panel"><h2>מה שמעתי</h2><ul class="mt-list">' +
        feedbackLines(r, an).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') +
      '</ul></section>' +
      '<section class="mt-panel"><h2>הנוסח, בצבעים</h2>' +
        MTV.legendHtml() +
        '<div class="mt-res-text">' + renderText(r.display) + '</div></section>' +
      '<section class="mt-panel"><h2>עוצמה וגובה צליל</h2>' + graphSvg(an.series) + '</section>' +
      '<section class="mt-panel">' +
        '<div class="mt-btn-row">' +
        (left > 0
          ? '<button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה שוב (נשארו ' + left + ')</button>'
          : '<p class="mt-msg">סיימת את כל הניסיונות במבחן הזה.</p>') +
        '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>' +
        '<p class="mt-foot">הציון מתייחס לדיוק המילים והאותיות (80%) ולקצב ועוצמה (20%). ' +
        'הגייה, ניקוד וגוון אינם נכנסים לציון. התמלול נעשה בעזרת AI ועלול לטעות בכמה מילים, ולכן הרב רואה גם את ההקלטה.</p>' +
      '</section>';
    var a = $('#again');
    if (a) a.addEventListener('click', function () {
      st.wav = null; st.frames = null; st.result = null;
      MTS.getTask(st.code, st.name).then(function (t) {
        if (!t) return renderEnter('המבחן כבר לא פעיל.');
        st.task = t; renderTask();
      }).catch(function (e) { renderEnter(MTS.errText(e)); });
    });
    $('#home').addEventListener('click', function () { renderEnter(''); });
  }

  // ---------- התחלה ----------
  // פותחים ישר עם הקוד מהכתובת אם יש, ואחרת מסך כניסה.
  renderEnter('');
  window.addEventListener('beforeunload', function (e) {
    if (st.recording) { e.preventDefault(); e.returnValue = ''; }
  });
})();
