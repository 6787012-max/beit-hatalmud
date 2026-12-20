// mishna-student.js — מסך התלמיד (ציבורי, בלי חשבון): קוד מבחן + שם → לימוד (אם הותר) →
// התחלת מבחן (הטקסט יוצא מהמסך ומה-DOM) → ספירה לאחור → הקלטה עם מד עוצמה בלי טקסט → "סיימתי" →
// תמלול (במכשיר אם המנוע מוכן, אחרת בשרת), השוואה וניתוח קול → תוצאה: ציר זמן, ערעור, תרגול מקומי.
// מנוע התמלול במכשיר (MTASR) נטען ברקע כבר במסך הכניסה. ההקלטה מוזרמת אליו תוך כדי.
(function () {
  'use strict';
  var MT = window.MT, MTS = window.MTS, MTA = window.MTA, MTV = window.MTV;
  var ASR = window.MTASR || null;
  var DEMO = !!window.MT_DEMO;          // מצב הדגמה: בלי רשת, בלי מיקרופון, נתוני דוגמה
  var LAG_MS = 20000;                   // מעל 20 שניות אחרי סיום ההקלטה בלי תוצאה מהמנוע → נופלים לשרת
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
  function r2(v) { return v == null || !isFinite(v) ? null : Math.round(v * 100) / 100; }
  function mkErr(kind) { var e = new Error(kind); e.kind = kind; return e; }

  // מצב המבחן הנוכחי. הטקסט של המשנה נשמר כאן בזיכרון בלבד, לא ב-DOM בזמן ההקלטה.
  var st = {
    code: '', name: '', cls: '', task: null,
    ticket: null, body: '', targetWpm: 100, attemptsLeft: 0,
    stream: null, rec: null, recording: false, focus: 0, lastFocus: 0,
    frames: null, wav: null, durationSec: 0, timer: null, levels: [], fsOn: false,
    asr: null, forceServer: false, practiceText: null, practiceLabel: '',
    result: null, pendingResult: null, wavUrl: null
  };

  // ---------- מנוע התמלול במכשיר ----------
  // מצבים: idle | loading | ready | failed | unsupported
  var eng = { state: 'idle', pct: 0, reason: '', waiters: [], onTick: null };

  function engineStart() {
    if (DEMO) return;
    if (!ASR || !ASR.supported || !ASR.supported()) { eng.state = 'unsupported'; refreshBanner(); return; }
    if (eng.state === 'loading' || eng.state === 'ready') return;
    eng.state = 'loading';
    eng.t0 = Date.now();
    refreshBanner();
    ASR.load(function (p) {
      var frac = p && p.total ? p.loaded / p.total : 0;
      eng.pct = Math.round(100 * (((p && p.index) || 0) + frac) / Math.max(1, (p && p.count) || 1));
      refreshBanner();
      if (eng.onTick) eng.onTick();
    }).then(function () {
      eng.state = 'ready'; eng.pct = 100;
      finishWaiters();
    }, function (e) {
      var msg = String((e && e.message) || e || '');
      eng.reason = /memory|allocation|RangeError|out of/i.test(msg) ? 'memory' : 'load';
      eng.state = 'failed';
      finishWaiters();
    });
  }
  // זמן משוער שנותר להורדת המנוע, לפי מה שכבר ירד. בלי מידע מספיק: הודעה כללית.
  function etaText() {
    if (eng.state !== 'loading') return '';
    if (!eng.t0 || eng.pct < 3) return 'מחשב זמן משוער...';
    var elapsed = (Date.now() - eng.t0) / 1000;
    var left = Math.max(0, elapsed * (100 - eng.pct) / eng.pct);
    if (left < 60) return 'זמן משוער שנותר: פחות מדקה';
    return 'זמן משוער שנותר: כ-' + Math.ceil(left / 60) + ' דקות';
  }
  function finishWaiters() {
    var w = eng.waiters; eng.waiters = []; eng.onTick = null;
    refreshBanner();
    w.forEach(function (fn) { fn(); });
  }
  // מחכה לטעינה לפני הקלטה, או מציע להמשיך עם תמלול בשרת (רק אם allowServer)
  function ensureEngine(next, allowServer) {
    if (eng.state !== 'loading') return next();
    if (eng.state === 'idle') engineStart();
    if (eng.state !== 'loading') return next();
    eng.waiters.push(next);
    app.innerHTML = '<section class="mt-panel">' +
      '<h2>מכינים את מנוע התמלול במכשיר</h2>' +
      '<p class="mt-muted">ההורדה חד פעמית, כ-72 מגה. אחרי זה המנוע נשמר במכשיר ונטען מיד.</p>' +
      '<div class="mt-bar-track"><div class="mt-bar-fill" id="waitBar" style="width:' + eng.pct + '%"></div></div>' +
      '<p class="mt-hint" id="waitPct">' + eng.pct + '%</p>' +
      '<p class="mt-hint" id="waitEta">' + etaText() + '</p>' +
      '<p class="mt-muted">ברגע שיהיה מוכן, ההמשך יתחיל לבד. אפשר גם להמשיך עכשיו עם תמלול בשרת (לוקח מעט יותר זמן אחרי "סיימתי").</p>' +
      (allowServer
        ? '<div class="mt-btn-row"><button id="useServer" class="mt-btn" type="button">המשך עם תמלול בשרת</button></div>'
        : '') + '</section>';
    eng.onTick = function () {
      var b = $('#waitBar'), p = $('#waitPct'), e = $('#waitEta');
      if (b) b.style.width = eng.pct + '%';
      if (p) p.textContent = eng.pct + '%';
      if (e) e.textContent = etaText();
    };
    var us = $('#useServer');
    if (us) us.addEventListener('click', function () {
      eng.waiters = eng.waiters.filter(function (f) { return f !== next; });
      eng.onTick = null;
      st.forceServer = true;
      next();
    });
  }

  function engineBannerHtml() {
    if (DEMO) return '';
    if (eng.state === 'loading') {
      return '<div class="mt-eng mt-eng-load"><b>מנוע תמלול במכשיר נטען: ' + eng.pct + '%</b>' +
        '<div class="mt-bar-track"><div class="mt-bar-fill" style="width:' + eng.pct + '%"></div></div>' +
        '<small>הורדה חד פעמית, כ-72 מגה. נשמרת במכשיר לפעם הבאה.</small></div>';
    }
    if (eng.state === 'ready') return '<div class="mt-eng mt-eng-ok">מנוע התמלול במכשיר מוכן. ההקלטה תתומלל במכשיר מיד אחרי "סיימתי".</div>';
    if (eng.state === 'unsupported') return '<div class="mt-eng mt-eng-warn">הדפדפן הזה לא תומך במנוע התמלול במכשיר. התמלול ייעשה בשרת.</div>';
    if (eng.state === 'failed') {
      return '<div class="mt-eng mt-eng-warn">' + (eng.reason === 'memory'
        ? 'אין מספיק זיכרון במכשיר בשביל מנוע התמלול. התמלול ייעשה בשרת.'
        : 'מנוע התמלול במכשיר לא נטען. התמלול ייעשה בשרת.') + '</div>';
    }
    return '';
  }
  function refreshBanner() {
    var b = $('#engBanner');
    if (b) b.innerHTML = engineBannerHtml();
  }

  // ---------- מסכים ----------
  var PRIVACY = '<p class="mt-foot"><b>פרטיות:</b> אם מנוע התמלול במכשיר פעיל, ההקלטה מתומללת במכשיר שלך ולא נשלחת לתמלול בשרת. ' +
    'בתמלול בשרת ההקלטה נשלחת לשרת לתמלול. בשני המקרים נשמר עותק של ההקלטה לרב, כדי שיוכל להקשיב. שם התלמיד נשלח רק לשרת המבחנים.</p>';

  function renderEnter(msg) {
    st.code = st.code || qs('code');
    if (DEMO && !st.code) { st.code = '123456'; st.name = st.name || 'תלמיד א'; }
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>כניסה למבחן</h2>' +
      '<p class="mt-muted">הכנס את קוד המבחן שקיבלת מהרב, ואת השם שלך. אין צורך בחשבון.</p>' +
      '<div id="engBanner">' + engineBannerHtml() + '</div>' +
      '<div class="mt-field"><label for="code">קוד מבחן (6 ספרות)</label>' +
      '<input id="code" class="mt-input" inputmode="numeric" autocomplete="off" maxlength="6" value="' + esc(st.code) + '"></div>' +
      '<div class="mt-field"><label for="nm">שם</label>' +
      '<input id="nm" class="mt-input" maxlength="80" autocomplete="name" value="' + esc(st.name) + '"></div>' +
      '<div class="mt-field"><label for="cl">כיתה (לא חובה)</label>' +
      '<input id="cl" class="mt-input" maxlength="40" value="' + esc(st.cls) + '"></div>' +
      '<button id="go" class="mt-btn mt-btn-primary mt-btn-big" type="button">המשך</button>' +
      '<p id="msg" class="mt-msg mt-msg-err" role="alert">' + esc(msg || '') + '</p>' +
      PRIVACY +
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
        '<p class="mt-muted">כשתהיה מוכן, לחץ "התחל מבחן". המשנה תיעלם מהמסך.</p>' +
        '<div class="mt-btn-row"><button id="free" class="mt-btn" type="button">תרגול חופשי (בלי שמירה ובלי לספור ניסיון)</button></div>';
    }
    var blocked = st.attemptsLeft <= 0;
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>' + esc(t.title) + '</h2>' +
      (t.source ? '<p class="mt-muted">' + esc(t.source) + '</p>' : '') +
      '<div id="engBanner">' + engineBannerHtml() + '</div>' +
      '<p>ניסיונות שנותרו: <b>' + st.attemptsLeft + '</b> מתוך ' + (t.attemptsMax || 0) + '</p>' +
      study +
      (blocked
        ? '<p class="mt-msg mt-msg-err">מיצית את כל הניסיונות במבחן הזה.</p>'
        : '<p class="mt-muted">כשתתחיל: הטקסט ייעלם, תאושר גישה למיקרופון, ואחרי ספירה לאחור ההקלטה תתחיל. אפשר לסיים בלחיצה על "סיימתי" (עד 2 דקות).</p>' +
          '<div class="mt-btn-row"><button id="start" class="mt-btn mt-btn-primary mt-btn-big" type="button">התחל מבחן</button></div>') +
      '<div class="mt-btn-row"><button id="back" class="mt-btn" type="button">חזרה לכניסה</button></div>' +
      '<p id="msg" class="mt-msg mt-msg-err" role="alert"></p>' +
      PRIVACY +
      '</section>';
    if (!blocked) $('#start').addEventListener('click', function () { startAttempt(); });
    var free = $('#free');
    if (free) free.addEventListener('click', function () { beginPractice(t.body, 'תרגול חופשי'); });
    $('#back').addEventListener('click', function () { renderEnter(''); });
  }

  // ---------- התחלה ----------
  function startAttempt() {
    requestFullscreen();                       // בתוך הלחיצה (דרישת הדפדפן)
    ensureEngine(function () {
      app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מכין את המבחן...</p></section>';
      if (DEMO) return demoAttempt();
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
        if (e && (e.kind === 'mt_attempts_over' || e.kind === 'mt_rate_limited' || e.kind === 'mt_busy' || e.kind === 'mt_not_found')) {
          return showError(MTS.errText(e), true);
        }
        var m = e && e.kind;
        if (m === 'mic_denied') return showError('צריך לאשר גישה למיקרופון בדפדפן, ואז לנסות שוב.', false);
        if (m === 'mic_missing' || m === 'no_mic_api') return showError('לא נמצא מיקרופון שאפשר להשתמש בו במכשיר הזה.', false);
        showError(MTS.errText(e), false);
      });
    }, true);
  }

  // הדגמה: מציגים תוצאה לדוגמה, בלי מיקרופון ובלי רשת
  function demoAttempt() {
    var D = window.MT_DEMO_DATA;
    st.body = D.body;
    st.targetWpm = 100;
    st.wav = null; st.frames = null;
    st.task = st.task || { title: D.title };
    st.result = D.makeResult();
    showResult(st.result);
  }

  function showError(text, final) {
    var btn = final
      ? '<div class="mt-btn-row"><button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>'
      : '<div class="mt-btn-row"><button id="retry" class="mt-btn mt-btn-primary" type="button">נסה שוב</button>' +
        '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>';
    app.innerHTML = '<section class="mt-panel mt-err"><p class="mt-msg mt-msg-err">' + esc(text) + '</p>' + btn + '</section>';
    var r = $('#retry'); if (r) r.addEventListener('click', function () {
      if (st.practiceText != null) return beginPractice(st.practiceText, st.practiceLabel);
      loadTask();
    });
    $('#home').addEventListener('click', function () { renderEnter(''); });
  }

  function openAndCount(onFail) {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מבקש גישה למיקרופון...</p></section>';
    return MTA.openMic().then(function (stream) {
      st.stream = stream;
      countdown(3);
    }).catch(function (e) {
      var m = e && e.kind;
      if (m === 'mic_denied') return onFail('צריך לאשר גישה למיקרופון בדפדפן, ואז לנסות שוב.');
      onFail('לא נמצא מיקרופון שאפשר להשתמש בו במכשיר הזה.');
    });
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
    var practice = st.practiceText != null;
    app.innerHTML =
      '<section class="mt-panel mt-rec-head">' +
      (practice ? '<p class="mt-muted">' + esc(st.practiceLabel) + ' · לא נשמר ולא נספר בניסיונות</p>' : '') +
      '<div class="mt-timer" id="timer"><span class="mt-dot"></span>0:00</div>' +
      '<canvas id="meter" class="mt-meter" aria-label="מד עוצמת קול"></canvas>' +
      '<p class="mt-hint">אמור את המשנה בקול, בלי לעצור. כשתסיים, לחץ "סיימתי".</p>' +
      '<p class="mt-hint" style="font-size:14px">(הקלטה מוגבלת ל-' + Math.round(MTA.MAX_SEC / 60) + ' דקות)</p>' +
      '<div class="mt-btn-row" style="justify-content:center"><button id="stop" class="mt-btn mt-btn-danger mt-btn-big" type="button">סיימתי</button></div>' +
      '</section>';
    $('#stop').addEventListener('click', function () { stopAndProcess(); });

    st.rec = new MTA.Recorder(st.stream, onLevel);
    st.rec.onAutoStop = function () { stopAndProcess(); };
    // מנוע התמלול במכשיר: מקבל את הדגימות תוך כדי ההקלטה, כדי שהתוצאה תהיה מוכנה כמעט מיד אחרי "סיימתי"
    st.asr = null;
    if (eng.state === 'ready' && !st.forceServer && ASR) {
      st.asr = ASR.createStream(16000);
      st.rec.onSamples = function (samples, rate) {
        if (st.asr) st.asr.accept(samples, rate).catch(function () {});
      };
    }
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

  // מחזיר הבטחה שנדחית אחרי ms (עם kind = engine_lag)
  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var tm = setTimeout(function () {
        if (!done) { done = true; reject(mkErr('engine_lag')); }
      }, ms);
      p.then(function (v) { if (!done) { done = true; clearTimeout(tm); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(tm); reject(e); } });
    });
  }

  function stopAndProcess() {
    if (!st.recording || !st.rec) return;
    st.recording = false;
    clearInterval(st.timer);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('fullscreenchange', onFsChange);
    leaveFullscreen();
    var stopAt = performance.now();
    var rec = st.rec;
    // מפסיקים להזרים למנוע, ומבקשים ממנו את התוצאה (עם תקרה של 20 שניות)
    rec.onSamples = null;
    var asr = st.asr; st.asr = null;
    var fin = asr ? withTimeout(asr.finish(), LAG_MS).then(function (res) {
      return { ok: true, res: res };
    }, function (err) {
      return { ok: false, err: err };
    }) : null;
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מעבד את ההקלטה. זה יכול לקחת כמה שניות...</p></section>';
    rec.stop().then(function (out) {
      st.frames = out.frames;
      st.wav = out.wav;
      st.durationSec = out.durationSec;
      rec.dispose(); st.rec = null; st.stream = null;
      if (st.practiceText != null) return processPractice(fin, stopAt);
      return processAudio(fin, stopAt);
    }).catch(function () {
      try { rec.dispose(); } catch (_) {}
      st.rec = null; st.stream = null;
      showError('לא הצלחנו לעבד את ההקלטה. נסה שוב.', false);
    });
  }

  // ---------- תמלול: במכשיר (אם הצליח), אחרת בשרת ----------
  var FALLBACK_TEXT = {
    not_ready: 'מנוע התמלול במכשיר לא היה מוכן',
    unsupported: 'הדפדפן לא תומך במנוע התמלול',
    user: 'בחרת תמלול בשרת',
    lag: 'המנוע במכשיר פיגר מעל 20 שניות',
    empty: 'המנוע במכשיר לא זיהה מילים',
    engine_error: 'שגיאה במנוע התמלול במכשיר'
  };
  function compactWords(words) {
    return words.map(function (w) { return [String(w.w || ''), r2(w.start), r2(w.end), r2(w.conf)]; });
  }

  function transcribe(fin, b64, stopAt) {
    return (fin || Promise.resolve(null)).then(function (eg) {
      var good = eg && eg.ok && eg.res && eg.res.words && eg.res.words.length && String(eg.res.text || '').trim();
      if (good) {
        var words = eg.res.words, text = String(eg.res.text);
        return MTS.evaluate(st.ticket, MTA.toBase64(st.wav), { storeOnly: true }).then(function (ev) {
          return { text: text, words: words, engine: 'browser', computeMs: eg.res.computeMs, waitMs: Math.round(performance.now() - stopAt),
            audioStored: !!ev.audioStored, warn: '', fallback: null };
        }, function (e) {
          if (e && e.kind === 'mt_ticket_invalid') throw e;
          // השמירה לרב נכשלה: לא עוצרים את התוצאה, רק מסמנים
          return { text: text, words: words, engine: 'browser', computeMs: eg.res.computeMs, waitMs: Math.round(performance.now() - stopAt),
            audioStored: false, warn: 'ההקלטה לא נשמרה לרב (אין חיבור לשרת). התוצאה שמורה.', fallback: null };
        });
      }
      var reason = 'not_ready';
      if (st.forceServer) reason = 'user';
      else if (eng.state === 'unsupported') reason = 'unsupported';
      else if (eg && eg.err && eg.err.kind === 'engine_lag') reason = 'lag';
      else if (eg && eg.ok) reason = 'empty';
      else if (eg && eg.err) reason = 'engine_error';
      return MTS.evaluate(st.ticket, MTA.toBase64(st.wav)).then(function (ev) {
        return { text: String(ev.transcript || ''), words: null, engine: 'server', computeMs: null, waitMs: Math.round(performance.now() - stopAt),
          audioStored: !!ev.audioStored, warn: ev.foreign_script ? 'ייתכן שהתמלול לא מדויק, כדאי לנסות שוב.' : '', fallback: reason };
      });
    });
  }

  // ---------- תמלול, השוואה וציון ----------
  function processAudio(fin, stopAt) {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מתמלל ומשווה לנוסח...</p></section>';
    return transcribe(fin, null, stopAt).then(function (tr) {
      var res = MT.diffTexts(st.body, tr.text, { words: tr.words || undefined });
      var an = MT.analyzeRecording(st.frames, { wordCount: res.stats.spokenWords, targetWpm: st.targetWpm });
      var sc = MT.scoreAttempt(res.stats.textScore, an);
      var timing = tr.words ? MT.wordTiming(tr.words) : null;
      var result = {
        overall: sc.overall, paceScore: sc.paceScore, volumeScore: sc.volumeScore,
        textScore: res.stats.textScore, stats: res.stats, display: res.display,
        skips: res.skips, repeats: res.repeats, analysis: an,
        transcript: tr.text, durationSec: st.durationSec, targetWpm: st.targetWpm,
        title: st.task.title,
        transcriptWarning: tr.warn || '',
        engine: tr.engine, computeMs: tr.computeMs, waitMs: tr.waitMs, fallback: tr.fallback,
        audioStored: tr.audioStored,
        words: tr.words ? compactWords(tr.words) : null,
        timing: timing && !timing.empty ? {
          totalSec: timing.totalSec, speakingSec: timing.speakingSec, pauseSec: timing.pauseSec,
          wpmNet: timing.wpmNet, hesitations: timing.hesitations.slice(0, 60)
        } : null,
        hesitationCount: timing ? timing.hesitations.length : null,
        appeals: [], approvals: []
      };
      if (JSON.stringify(result).length > 75000) { delete result.analysis.series; }
      st.result = result;
      st.pendingResult = result;
      return MTS.finish(st.ticket, result, st.focus);
    }).then(function () {
      st.pendingResult = null;
      showResult(st.result);
    }).catch(function (e) {
      if (e && (e.kind === 'mt_ticket_invalid')) {
        return showError(MTS.errText(e), true);
      }
      // כשל זמני (תמלול/רשת): ההקלטה נשמרת בזיכרון ואפשר לנסות שוב
      app.innerHTML = '<section class="mt-panel mt-err"><p class="mt-msg mt-msg-err">' + esc(MTS.errText(e)) +
        '</p><p class="mt-muted">ההקלטה עדיין שמורה במכשיר. לא צריך להקליט שוב.</p>' +
        '<div class="mt-btn-row"><button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה לעבד שוב</button></div></section>';
      $('#again').addEventListener('click', function () {
        if (st.pendingResult) {
          // התוצאה כבר מוכנה, רק השמירה נכשלה: שומרים שוב בלי לתמלל
          return MTS.finish(st.ticket, st.pendingResult, st.focus).then(function () {
            st.pendingResult = null; showResult(st.result);
          }).catch(function (e2) { showError(MTS.errText(e2), e2 && e2.kind === 'mt_ticket_invalid'); });
        }
        processAudio(null, performance.now());
      });
    });
  }

  // ---------- תרגול מקומי (בלי שמירה, בלי ניסיון, רק עם המנוע במכשיר) ----------
  function beginPractice(text, label) {
    if (DEMO) return showPractice(window.MT_DEMO_DATA.makePractice(text), label);
    if (!text) return showError('אין טקסט לתרגול.', true);
    st.practiceText = text; st.practiceLabel = label;
    if (eng.state !== 'ready' && eng.state !== 'loading') {
      return showError('תרגול דורש את מנוע התמלול במכשיר, והוא לא זמין בדפדפן הזה. התרגול לא זמין כרגע.', true);
    }
    ensureEngine(function () {
      if (eng.state !== 'ready') return showError('מנוע התמלול במכשיר לא נטען, ולכן אי אפשר לתרגל עכשיו. נסה שוב בעוד רגע.', false);
      st.forceServer = false;
      requestFullscreen();
      openAndCount(function (msg) { showError(msg, false); });
    }, false);
  }

  function processPractice(fin, stopAt) {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">בודק את התרגול...</p></section>';
    return (fin || Promise.resolve(null)).then(function (eg) {
      if (!(eg && eg.ok && eg.res && eg.res.words && eg.res.words.length)) {
        return showError('לא זיהינו מילים בהקלטה. נסה שוב, וקרא בקול ברור.', false);
      }
      var res = MT.diffTexts(st.practiceText, '', { words: eg.res.words });
      showPractice(res, st.practiceLabel);
    });
  }

  function showPractice(res, label) {
    var s = res.stats;
    app.innerHTML =
      '<section class="mt-panel"><h2>' + esc(label || 'תרגול') + '</h2>' +
      '<p class="mt-muted">התרגול לא נשמר במערכת ולא נספר בניסיונות.</p>' +
      '<div class="mt-kpis"><div class="mt-kpi"><span>דיוק מילים</span><b>' + s.wordAccuracy + '%</b></div>' +
      '<div class="mt-kpi"><span>לא ברור</span><b>' + (s.unsureWords || 0) + '</b></div></div>' +
      '<h3>הנוסח, בצבעים</h3>' + MTV.legendHtml() +
      '<div class="mt-res-text">' + MTV.renderText(res.display) + '</div>' +
      '<div class="mt-btn-row"><button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">תרגול נוסף</button>' +
      (st.result ? '<button id="back" class="mt-btn" type="button">חזרה לתוצאה</button>' : '') +
      '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div></section>';
    $('#again').addEventListener('click', function () { beginPractice(st.practiceText, st.practiceLabel); });
    var b = $('#back'); if (b) b.addEventListener('click', function () { showResult(st.result); });
    $('#home').addEventListener('click', function () { renderEnter(''); });
  }

  // ---------- תוצאה ----------
  // מילים לבדיקה: מה שטעית בו או לא ברור. לכל אחת אפשר לערער ("אמרתי נכון")
  function fragmentFor(res) {
    var tk = MT.tokens(st.body || '');
    var keep = {};
    res.display.forEach(function (d) {
      if ((d.k === 'wrong' || d.k === 'miss' || d.k === 'unsure') && d.ei != null) {
        for (var j = Math.max(0, d.ei - 3); j <= Math.min(tk.length - 1, d.ei + 3); j++) keep[j] = true;
      }
    });
    var idx = Object.keys(keep).map(Number).sort(function (a, b) { return a - b; });
    var groups = [], cur = null;
    idx.forEach(function (k) {
      if (cur && k === cur[cur.length - 1] + 1) cur.push(k); else { cur = [k]; groups.push(cur); }
    });
    return groups.map(function (g) { return g.map(function (k) { return tk[k].raw; }).join(' '); }).join(' … ');
  }

  function showResult(r) {
    var s = r.stats, an = r.analysis || {};
    var left = st.attemptsLeft - 1;
    var kpis = [
      ['דיוק מילים', s.wordAccuracy + '%'],
      ['דיוק אותיות', s.letterAccuracy + '%'],
      ['קצב (מילים בדקה)', an.wpmNet != null ? an.wpmNet + ' (יעד ' + r.targetWpm + ')' : '—'],
      ['עוצמה ממוצעת', an.volume && an.volume.medianDb != null ? an.volume.medianDb + ' dB' : '—'],
      ['הפסקות ארוכות', an.longPauseCount != null ? String(an.longPauseCount) : '—'],
      ['לא ברור', String(s.unsureWords || 0)]
    ];
    var flagged = r.display.filter(function (d) { return d.k === 'wrong' || d.k === 'miss' || d.k === 'unsure'; });
    var engineLine = r.engine === 'browser'
      ? 'תומלל במכשיר שלך (ההקלטה לא נשלחה לתמלול בשרת).'
      : 'תומלל בשרת (AI).' + (r.fallback && FALLBACK_TEXT[r.fallback] ? ' למה בשרת: ' + FALLBACK_TEXT[r.fallback] + '.' : '');
    var flagHtml = flagged.length
      ? '<h3>מילים לבדיקה</h3><p class="mt-muted">אם אמרת נכון והמערכת טעתה, לחץ "אמרתי נכון". הציון לא משתנה, והרב יראה את הערעור.</p>' +
        '<ul class="mt-list mt-flags">' + flagged.map(function (d) {
          var said = d.k === 'miss' ? 'לא נאמרה' : (d.got ? 'נשמעה: ' + d.got : '');
          return '<li><b>' + esc(d.text) + '</b> ' + esc(said) + (d.k === 'unsure' ? ' (לא ברור, כדאי להקשיב)' : '') +
            ' <button class="mt-btn mt-btn-sm" type="button" data-appeal="' + d.i + '">אמרתי נכון</button></li>';
        }).join('') + '</ul><p id="appMsg" class="mt-msg" role="status"></p>'
      : '';
    var timeline = '';
    if (r.words && r.words.length) {
      timeline = '<section class="mt-panel"><h2>ציר זמן</h2>' +
        '<p class="mt-muted">לחיצה על מילה משמיעה את ההקלטה מאותו רגע.</p>' +
        (r.timing ? '<p class="mt-muted">זמן כולל: ' + r.timing.totalSec + ' שנ׳, זמן דיבור: ' + r.timing.speakingSec +
          ' שנ׳, הפסקות/היסוסים: ' + (r.hesitationCount || 0) + '.</p>' : '') +
        '<audio id="stuAudio" controls preload="metadata"></audio>' +
        MTV.timelineHtml(r.words, r.timing) + '</section>';
    }
    var hasFlags = flagged.length > 0;
    var fragBtn = hasFlags
      ? '<button id="practice" class="mt-btn" type="button">תרגל רק את הקטע שטעיתי בו</button>' : '';
    var freeBtn = st.task && st.task.allowStudy && st.body
      ? '<button id="freePr" class="mt-btn" type="button">מצב תרגול חופשי</button>' : '';
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>תוצאה: ' + esc(r.title) + '</h2>' +
      '<div class="mt-score">' +
        '<div class="mt-circle">' + r.overall + '<small>ציון כללי</small></div>' +
        '<div class="mt-kpis">' + kpis.map(function (k) {
          return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b></div>';
        }).join('') + '</div>' +
      '</div>' +
      '<p class="mt-muted">' + esc(engineLine) + '</p>' +
      '</section>' +
      '<section class="mt-panel"><h2>מה שמעתי</h2><ul class="mt-list">' +
        MTV.feedbackLines(r, an).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') +
      '</ul></section>' +
      '<section class="mt-panel"><h2>הנוסח, בצבעים</h2>' +
        MTV.legendHtml() +
        '<div class="mt-res-text">' + MTV.renderText(r.display) + '</div>' + flagHtml + '</section>' +
      timeline +
      '<section class="mt-panel"><h2>עוצמה וגובה צליל</h2>' + MTV.graphSvg(an.series) + '</section>' +
      '<section class="mt-panel">' +
        '<div class="mt-btn-row">' + fragBtn + freeBtn + '</div>' +
        '<div class="mt-btn-row">' +
        (left > 0
          ? '<button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה שוב (נשארו ' + left + ')</button>'
          : '<p class="mt-msg">סיימת את כל הניסיונות במבחן הזה.</p>') +
        '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div>' +
        '<p class="mt-foot">הציון מתייחס לדיוק המילים והאותיות (80%) ולקצב ועוצמה (20%). ' +
        'הגייה, ניקוד וגוון אינם נכנסים לציון. הגייה אשכנזית וספרדית מתקבלות. ' +
        'מילה שלא ברורה למערכת לא נספרת כטעות. התמלול עלול לטעות בכמה מילים, ולכן הרב רואה גם את ההקלטה.</p>' +
      '</section>';

    // נגן ההקלטה המקומית (אותו קובץ שנשלח לרב), לציר הזמן
    if (st.wav && timeline) {
      if (st.wavUrl) URL.revokeObjectURL(st.wavUrl);
      st.wavUrl = URL.createObjectURL(new Blob([st.wav], { type: 'audio/wav' }));
      var au = $('#stuAudio');
      if (au) au.src = st.wavUrl;
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (b) {
      b.addEventListener('click', function () {
        var au2 = $('#stuAudio');
        if (!au2 || !au2.src) return;
        au2.currentTime = Number(b.getAttribute('data-t')) || 0;
        au2.play().catch(function () {});
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-appeal]'), function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.getAttribute('data-appeal'));
        if (DEMO) { $('#appMsg').textContent = 'נשלח לרב כערעור (הדגמה). הציון לא השתנה.'; return; }
        MTS.addAppeal(st.ticket, idx, '').then(function () {
          b.disabled = true; b.textContent = 'נשלח לרב';
          $('#appMsg').className = 'mt-msg mt-msg-ok';
          $('#appMsg').textContent = 'הערעור נשלח לרב. הציון לא השתנה.';
        }).catch(function (e) {
          $('#appMsg').className = 'mt-msg mt-msg-err';
          $('#appMsg').textContent = MTS.errText(e);
        });
      });
    });
    var pr = $('#practice');
    if (pr) pr.addEventListener('click', function () { beginPractice(fragmentFor(r), 'תרגול הקטע שטעית בו'); });
    var fp = $('#freePr');
    if (fp) fp.addEventListener('click', function () { beginPractice(st.body, 'תרגול חופשי'); });
    var a = $('#again');
    if (a) a.addEventListener('click', function () {
      st.wav = null; st.frames = null; st.result = null; st.practiceText = null;
      if (DEMO) return renderEnter('');
      MTS.getTask(st.code, st.name).then(function (t) {
        if (!t) return renderEnter('המבחן כבר לא פעיל.');
        st.task = t; renderTask();
      }).catch(function (e) { renderEnter(MTS.errText(e)); });
    });
    $('#home').addEventListener('click', function () { renderEnter(''); });
  }

  // ---------- התחלה ----------
  // פותחים עם מסך כניסה, ומתחילים להוריד את מנוע התמלול ברקע (אם לא הדגמה)
  renderEnter('');
  engineStart();
  window.addEventListener('beforeunload', function (e) {
    if (st.recording) { e.preventDefault(); e.returnValue = ''; }
  });
})();
