// mishna-student.js — מסך התלמיד (ציבורי, בלי חשבון): קוד מבחן + שם → לימוד (אם הותר) →
// התחלת מבחן (הטקסט יוצא מהמסך ומה-DOM) → ספירה לאחור → הקלטה עם מד עוצמה בלי טקסט → "סיימתי" →
// תמלול (במכשיר אם המנוע מוכן, אחרת בשרת התמלול של המערכת), השוואה וניתוח קול → תוצאה: ציר זמן, ערעור, תרגול מקומי.
// המיקרופון נפתח לפני שנוצר ניסיון (בעיית מיקרופון לא שורפת ניסיון). ההקלטה נשמרת מקומית עד שמירת התוצאה.
// מנוע התמלול במכשיר (MTASR) נטען ברקע כבר במסך הכניסה. ההקלטה מוזרמת אליו תוך כדי.
(function () {
  'use strict';
  var MT = window.MT, MTS = window.MTS, MTA = window.MTA, MTV = window.MTV;
  var ASR = window.MTASR || null;
  var DEMO = !!window.MT_DEMO;          // מצב הדגמה: בלי רשת, בלי מיקרופון, נתוני דוגמה
  var LAG_MS = 20000;                   // מעל 20 שניות אחרי סיום ההקלטה בלי תוצאה מהמנוע → נופלים לשרת
  var app = document.getElementById('app');
  var MIC_WAIT_MS = 8000;               // בלי אישור מיקרופון אחרי 8 שניות → מסך הסבר + ניסיון חוזר
  var STOP_TIMEOUT_MS = 30000;          // עצירת הקלטה + פענוח
  var RPC_TIMEOUT_MS = 30000;           // קריאות רגילות לשרת (כניסה, פתיחת ניסיון, שמירת תוצאה)
  var RETRY_DELAYS = [2000, 5000, 10000]; // ניסיונות חוזרים אוטומטיים אחרי כשל זמני בתמלול או בשמירה
  var SILENT_DB = -66, SILENT_MIN_FRAMES = 3;  // פחות מ-3 מסגרות (150 מ"ש) מעל -66dB = המיקרופון לא קלט קול. נמוך בכוונה: מיקרופון חלש עדיין נשלח, והשרת מחליט
  var CUT_SEC = 3;                      // הקלטה שקצרה מהשעון ביותר מ-3 שניות (ומ-20%) = נקטעה
  var HINT_DB = -55;                    // הרמז בזמן ההקלטה בלבד (לא חוסם)
  var NOVOICE_HINT_SEC = 4;             // בזמן הקלטה: 4 שניות בלי קול → רמז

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
    result: null, pendingResult: null, wavUrl: null,
    engineRes: null, expiresAt: '', busyT0: 0, lastVoiceT: 0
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
      '<p class="mt-muted">ברגע שיהיה מוכן, ההמשך יתחיל לבד.' + (allowServer ? ' אפשר גם להמשיך עכשיו עם תמלול בשרת (לוקח מעט יותר זמן אחרי "סיימתי").' : '') + '</p>' +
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
    'בתמלול בשרת ההקלטה נשלחת לשרת התמלול של המערכת, לא נשמרת שם ולא עוברת לשירות בינה מלאכותית חיצוני. ' +
    'בשני המקרים נשמר עותק של ההקלטה לרב, כדי שיוכל להקשיב. שם התלמיד נשלח רק לשרת המבחנים. ' +
    'תרגול חופשי הוא יוצא דופן: אם מנוע המכשיר לא מוכן, ההקלטה נשלחת לשרת התמלול רק כדי לקבל תמלול, ובשום מקום לא נשמרים הקלטה, תמליל או ניסיון.</p>';

  function renderEnter(msg) {
    st.code = st.code || qs('code');
    if (DEMO && !st.code) { st.code = '123456'; st.name = st.name || 'תלמיד א'; }
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>כניסה למבחן</h2>' +
      '<p class="mt-muted">הכנס את קוד המבחן שקיבלת מהרב, ואת השם שלך. אין צורך בחשבון.</p>' +
      '<div id="pendingBox"></div>' +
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
    offerPending();
  }

  // ---------- הקלטה שלא עובדה (נשמרה ב-IndexedDB): מציעים להמשיך ----------
  function offerPending() {
    if (DEMO || !MTS.pending) return;
    MTS.pending.load().then(function (rec) {
      var box = $('#pendingBox');
      if (!rec || !box) return;
      box.innerHTML = '<div class="mt-eng mt-eng-warn"><b>יש הקלטה שלא עובדה' + (rec.name ? ' של ' + esc(rec.name) : '') + (rec.title ? ' (' + esc(rec.title) + ')' : '') + '.</b>' +
        '<p class="mt-hint">ההקלטה נשמרה במכשיר. אפשר להמשיך לעבד אותה בלי להקליט מחדש.</p>' +
        '<div class="mt-btn-row"><button id="pendGo" class="mt-btn mt-btn-primary" type="button">המשך</button>' +
        '<button id="pendDel" class="mt-btn" type="button">מחק את ההקלטה</button></div></div>';
      $('#pendGo').addEventListener('click', function () { resumePending(rec); });
      $('#pendDel').addEventListener('click', function () { MTS.pending.clear(); box.innerHTML = ''; });
    });
  }
  function resumePending(rec) {
    st.code = rec.code || ''; st.name = rec.name || ''; st.cls = rec.cls || '';
    st.ticket = rec.ticket; st.body = rec.body || ''; st.targetWpm = rec.targetWpm || 100;
    st.attemptsLeft = rec.attemptsLeft || 1; st.focus = rec.focus | 0;
    st.wav = rec.wav; st.frames = rec.frames || []; st.durationSec = rec.durationSec || 0;
    st.task = { title: rec.title || '', allowStudy: false };
    st.practiceText = null; st.result = null; st.pendingResult = null; st.expiresAt = rec.expiresAt || '';
    st.engineRes = rec.engineRes || null;
    processAudio(st.engineRes ? Promise.resolve({ ok: true, res: st.engineRes }) : null, performance.now());
  }
  function savePending() {
    if (DEMO || !MTS.pending || st.practiceText != null || !st.ticket || !st.wav) return;
    MTS.pending.save({
      ticket: st.ticket, code: st.code, name: st.name, cls: st.cls, title: st.task && st.task.title || '',
      body: st.body, targetWpm: st.targetWpm, attemptsLeft: st.attemptsLeft, focus: st.focus,
      wav: st.wav, frames: st.frames, durationSec: st.durationSec, expiresAt: st.expiresAt, engineRes: st.engineRes
    });
  }

  function loadTask() {
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted">טוען...</p></section>';
    withTimeout(MTS.getTask(st.code, st.name), RPC_TIMEOUT_MS, 'timeout').then(function (t) {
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
  // סדר חדש: קודם המיקרופון, ורק אחר כך נפתח ניסיון (mt_start_attempt). בעיית מיקרופון לא שורפת ניסיון.
  // מנוע התמלול במכשיר לא מעכב: אם הוא עוד נטען, ממשיכים מיד והתמלול ייעשה בשרת.
  function startAttempt() {
    requestFullscreen();                       // בתוך הלחיצה (דרישת הדפדפן)
    if (DEMO) return demoAttempt();
    getMic(function (stream) {
      st.stream = stream;
      app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מכין את המבחן...</p></section>';
      withTimeout(MTS.startAttempt(st.code, st.name, st.cls), RPC_TIMEOUT_MS, 'timeout').then(function (a) {
        st.ticket = a.ticket;
        st.expiresAt = a.expiresAt || '';
        st.body = a.body || '';
        st.targetWpm = a.targetWpm || 100;
        // הטקסט יוצא מה-DOM ומהאובייקט של המשימה. נשאר רק בזיכרון של השיחה הזאת.
        st.task.body = null;
        countdown(3);
      }).catch(function (e) {
        releaseStream();
        if (e && (e.kind === 'mt_attempts_over' || e.kind === 'mt_rate_limited' || e.kind === 'mt_busy' || e.kind === 'mt_not_found')) {
          return showError(MTS.errText(e), true);
        }
        showError(MTS.errText(e), false);
      });
    });
  }

  function releaseStream() {
    try { if (st.stream) st.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
    st.stream = null;
  }

  // ---------- פתיחת מיקרופון, עם הסברים ----------
  // onStream(stream) נקרא כשהמיקרופון נפתח (גם אם זה אחרי מסך ההסבר, כשהמשתמש אישר). "נסה שוב" פותח בקשה חדשה.
  var MIC_TEXT = {
    mic_denied: ['הגישה למיקרופון חסומה', 'לחץ על סמל המנעול או המיקרופון ליד כתובת האתר (בשורת הכתובת למעלה), בחר "אפשר" למיקרופון, ואז לחץ "נסה שוב". אם זה לא עוזר, בדוק גם בהגדרות המכשיר שהדפדפן מורשה להשתמש במיקרופון.'],
    mic_missing: ['לא נמצא מיקרופון', 'המכשיר לא מצא מיקרופון. אם יש מיקרופון חיצוני או אוזניות, חבר אותם ובדוק שהם מופיעים, ואז לחץ "נסה שוב".'],
    no_mic_api: ['הדפדפן לא מאפשר מיקרופון בדף הזה', 'פתח את הקישור בדפדפן רגיל (כרום, ספארי או אדג׳) ולא מתוך אפליקציה אחרת, ואז נסה שוב.'],
    mic_busy: ['המיקרופון תפוס בתוכנה אחרת', 'ייתכן שאפליקציה אחרת, שיחה או לשונית אחרת משתמשת במיקרופון עכשיו. סגור אותן ולחץ "נסה שוב".'],
    mic_failed: ['לא הצלחנו לפתוח את המיקרופון', 'נסה שוב. אם זה חוזר, רענן את הדף או נסה דפדפן אחר.'],
    wait: ['ממתינים לאישור המיקרופון', 'הדפדפן עדיין לא קיבל אישור. אם מופיעה בקשה, לחץ "אפשר". אם לא, לחץ על סמל המנעול או המיקרופון ליד כתובת האתר (בשורת הכתובת למעלה), אפשר את המיקרופון, ואז לחץ "נסה שוב".']
  };
  function getMic(onStream) {
    var ms = { done: false, tm: null };
    function attempt() {
      app.innerHTML = '<section class="mt-panel"><p class="mt-muted">מבקש גישה למיקרופון...</p>' +
        '<p class="mt-hint">אם מופיעה בקשה בדפדפן, לחץ "אפשר".</p></section>';
      clearTimeout(ms.tm);
      ms.tm = setTimeout(function () { if (!ms.done) help('wait'); }, MIC_WAIT_MS);
      MTA.openMic().then(function (stream) {
        clearTimeout(ms.tm);
        if (ms.done) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {} return; }
        ms.done = true;
        onStream(stream);
      }, function (e) {
        if (ms.done) return;
        clearTimeout(ms.tm);
        help((e && MIC_TEXT[e.kind]) ? e.kind : 'mic_failed');
      });
    }
    function help(kind) {
      var t = MIC_TEXT[kind];
      app.innerHTML = '<section class="mt-panel mt-err"><h2>' + esc(t[0]) + '</h2><p>' + esc(t[1]) + '</p>' +
        '<p class="mt-muted">עדיין לא נפתח ניסיון, ולא נספר ניסיון.</p>' +
        '<div class="mt-btn-row"><button id="micRetry" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה שוב</button>' +
        '<button id="micBack" class="mt-btn" type="button">חזרה</button></div></section>';
      $('#micRetry').addEventListener('click', attempt);
      $('#micBack').addEventListener('click', function () {
        ms.done = true; clearTimeout(ms.tm);
        if (st.task) renderTask(); else renderEnter('');
      });
    }
    attempt();
  }

  // הקלטה חוזרת על אותו כרטיס (שקט, תמליל ריק, כשל בעצירה): בלי ניסיון חדש
  function retake() { getMic(function (stream) { st.stream = stream; countdown(3); }); }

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
    st.recording = true; st.focus = 0; st.levels = []; st.lastVoiceT = 0; st.engineRes = null; st.wav = null; st.frames = null;
    var practice = st.practiceText != null;
    app.innerHTML =
      '<section class="mt-panel mt-rec-head">' +
      (practice ? '<p class="mt-muted">' + esc(st.practiceLabel) + ' · לא נשמר ולא נספר בניסיונות</p>' : '') +
      '<div class="mt-timer" id="timer"><span class="mt-dot"></span>0:00</div>' +
      '<canvas id="meter" class="mt-meter" aria-label="מד עוצמת קול"></canvas>' +
      '<p class="mt-hint">אמור את המשנה בקול, בלי לעצור. כשתסיים, לחץ "סיימתי".</p>' +
      '<p class="mt-hint" id="noVoice" style="display:none;color:#b45309">לא נשמע קול. בדוק שהמיקרופון לא מכוסה, וקרא קרוב אליו בקול.</p>' +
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
    catch (e) { st.recording = false; releaseStream(); return showError('לא ניתן להקליט בדפדפן הזה. נסה דפדפן אחר.', false); }

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFsChange);
    st.timer = setInterval(function () {
      var el = $('#timer');
      if (el && st.rec) el.innerHTML = '<span class="mt-dot"></span>' + fmtMs(st.rec.elapsed());
    }, 200);
  }

  function onLevel(db, t) {
    if (db > HINT_DB) st.lastVoiceT = t;
    var nv = $('#noVoice');
    if (nv) nv.style.display = (t - st.lastVoiceT >= NOVOICE_HINT_SEC) ? '' : 'none';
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

  // מחזיר הבטחה שנדחית אחרי ms (עם kind; ברירת מחדל engine_lag)
  function withTimeout(p, ms, kind) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var tm = setTimeout(function () {
        if (!done) { done = true; reject(mkErr(kind || 'engine_lag')); }
      }, ms);
      p.then(function (v) { if (!done) { done = true; clearTimeout(tm); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(tm); reject(e); } });
    });
  }

  // מסך עיבוד חי: הודעה + שעון שניות (השעון ממשיך בין ניסיונות; keepClock=true)
  var busyIv = null;
  // queueHint: אחרי QUEUE_HINT_SEC שניות של המתנה לשרת, מוסיפים הסבר ברור (כנראה תור כי הרבה תלמידים מסיימים יחד)
  var QUEUE_HINT_SEC = 6;
  function busy(text, keepClock, queueHint) {
    if (!keepClock || !st.busyT0) st.busyT0 = Date.now();
    st.busyQueueHint = !!queueHint;
    app.innerHTML = '<section class="mt-panel"><p class="mt-muted" id="busyMsg">' + esc(text) + '</p>' +
      '<p class="mt-hint" id="busyClock"></p><p class="mt-hint" id="busyQueue" role="status"></p></section>';
    clearInterval(busyIv);
    tickBusy();
    busyIv = setInterval(tickBusy, 500);
  }
  function tickBusy() {
    var c = $('#busyClock');
    if (!c) { clearInterval(busyIv); return; }
    var secs = Math.floor((Date.now() - st.busyT0) / 1000);
    c.textContent = 'עברו ' + secs + ' שניות';
    var q = $('#busyQueue');
    if (q) q.textContent = st.busyQueueHint && secs >= QUEUE_HINT_SEC
      ? 'הרבה תלמידים מסיימים באותו זמן, והבקשה שלך ממתינה בתור. אין צורך לעשות כלום, זה ממשיך לבד.' : '';
  }

  // ניסיונות חוזרים אוטומטיים (2, 5, 10 שניות) רק על כשל זמני: network, server, mt_ai_failed, timeout.
  // fn() מחזיר הבטחה. label = מה עושים ("מתמלל..."). בין הניסיונות מראים מסך חי עם מספר הניסיון.
  var RETRYABLE = { network: 1, server: 1, mt_ai_failed: 1, timeout: 1, mt_asr_busy: 1 };
  // opts.practice: בתרגול לא נשמרה שום הקלטה, ולכן לא כותבים "ההקלטה שמורה".
  function retrying(fn, label, opts) {
    var total = RETRY_DELAYS.length + 1;
    var practice = !!(opts && opts.practice), qh = !!(opts && opts.queue);
    function msg(n, e) {
      var lead = practice ? '' : 'ההקלטה שמורה. ';
      if (e && e.kind === 'mt_asr_busy') lead = 'הרבה תלמידים מסיימים עכשיו, ושירות התמלול עמוס. ' + (practice ? '' : 'ההקלטה שמורה. ');
      return lead + 'מנסים שוב, ניסיון ' + n + ' מתוך ' + total;
    }
    function go(n) {
      busy(n === 1 ? label : msg(n, null), n > 1, qh);
      return fn().catch(function (e) {
        if (!(e && RETRYABLE[e.kind]) || n >= total) throw e;
        busy(msg(n + 1, e), true, qh);
        return new Promise(function (r) { setTimeout(r, RETRY_DELAYS[n - 1]); }).then(function () { return go(n + 1); });
      });
    }
    return go(1);
  }

  // אין קול בהקלטה: פחות מ-SILENT_MIN_FRAMES מסגרות מעל הסף
  function isSilent(frames) {
    var n = 0;
    (frames || []).forEach(function (f) { if (f.db > SILENT_DB) n++; });
    return n < SILENT_MIN_FRAMES;
  }
  function showRetake(title, text) {
    app.innerHTML = '<section class="mt-panel mt-err"><h2>' + esc(title) + '</h2><p class="mt-msg mt-msg-err">' + esc(text) + '</p>' +
      '<p class="mt-muted">לא נשלח כלום, ולא נספר ניסיון נוסף. אפשר להקליט שוב.</p>' +
      '<div class="mt-btn-row"><button id="retake" class="mt-btn mt-btn-primary mt-btn-big" type="button">הקלט שוב</button>' +
      '<button id="home" class="mt-btn" type="button">חזרה לכניסה</button></div></section>';
    $('#retake').addEventListener('click', retake);
    $('#home').addEventListener('click', function () { releaseStream(); renderEnter(''); });
  }
  function showCut(gotSec, wallSec, fin, stopAt) {
    showRetake('חלק מההקלטה חסר', 'נקלטו רק ' + Math.round(gotSec) + ' שניות מתוך ' + Math.round(wallSec) + '. בדרך כלל זה קורה כשהמכשיר עמוס. סגור תוכנות אחרות והקלט שוב.');
    var row = $('#retake').parentNode, b = document.createElement('button');
    b.id = 'useAnyway'; b.type = 'button'; b.className = 'mt-btn'; b.textContent = 'המשך בכל זאת';
    row.insertBefore(b, $('#home'));
    b.addEventListener('click', function () { savePending(); processAudio(fin, stopAt); });
  }
  function showSilent() {
    showRetake('המיקרופון לא קלט קול', 'לא נשמע קול בהקלטה. בדוק שהמיקרופון לא מכוסה ולא מושתק, וקרא את המשנה בקול קרוב אליו.');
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
    var wallSec = rec.elapsed();
    // מפסיקים להזרים למנוע, ומבקשים ממנו את התוצאה (עם תקרה של 20 שניות)
    rec.onSamples = null;
    var asr = st.asr; st.asr = null;
    var fin = asr ? withTimeout(asr.finish(), LAG_MS).then(function (res) {
      if (res && res.words && res.words.length && String(res.text || '').trim()) {
        st.engineRes = res; savePending();      // התוצאה של המנוע נשמרת גם היא, כדי שרענון לא יאבד אותה
      }
      return { ok: true, res: res };
    }, function (err) {
      return { ok: false, err: err };
    }) : null;
    busy('מעבד את ההקלטה. זה יכול לקחת כמה שניות...');
    finishRecording(rec, rec.stop(), wallSec, fin, stopAt);
  }

  // פענוח + המשך. נכשל או התעכב: ההקלטה נשארת בזיכרון, ואפשר לעבד שוב או להקליט מחדש.
  function finishRecording(rec, job, wallSec, fin, stopAt) {
    withTimeout(job, STOP_TIMEOUT_MS + wallSec * 500, 'stop_timeout').then(function (out) {
      st.frames = out.frames;
      st.wav = out.wav;
      st.durationSec = out.durationSec;
      rec.dispose(); st.rec = null; st.stream = null;
      if (isSilent(out.frames)) return showSilent();
      // ההקלטה קצרה בהרבה מהזמן שעבר בפועל (מחשב עמוס, מיקרופון שהתנתק): לא נותנים ציון על מילים שלא הוקלטו
      if (st.practiceText == null && wallSec - out.durationSec > Math.max(CUT_SEC, wallSec * 0.2)) return showCut(out.durationSec, wallSec, fin, stopAt);
      savePending();
      if (st.practiceText != null) return processPractice(fin, stopAt);
      return processAudio(fin, stopAt);
    }).catch(function () {
      try { rec.dispose(); } catch (_) {}
      st.rec = null; st.stream = null;
      if (!rec.blob) return showRetake('לא הצלחנו לעבד את ההקלטה', 'ההקלטה לא נסגרה כמו שצריך. נסה להקליט שוב.');
      showRetake('עיבוד ההקלטה מתעכב', 'ההקלטה עדיין שמורה. כנראה המכשיר עמוס. סגור תוכנות אחרות ולחץ "נסה לעבד שוב".');
      var b = document.createElement('button');
      b.id = 'redecode'; b.type = 'button'; b.className = 'mt-btn mt-btn-primary mt-btn-big'; b.textContent = 'נסה לעבד שוב';
      $('#retake').className = 'mt-btn';
      $('#retake').parentNode.insertBefore(b, $('#retake'));
      b.addEventListener('click', function () {
        busy('מעבד את ההקלטה...');
        finishRecording(rec, rec.decode(), wallSec, fin, performance.now());
      });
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
        busy('שומר את ההקלטה לרב...');
        return MTS.evaluate(st.ticket, MTA.toBase64(st.wav), { storeOnly: true, timeoutMs: 20000 }).then(function (ev) {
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
      var b64w = MTA.toBase64(st.wav);
      return retrying(function () { return MTS.evaluate(st.ticket, b64w, { timeoutMs: 45000 + Math.round((st.durationSec || 0) * 600) }); }, 'מתמלל ומשווה לנוסח...', { queue: true }).then(function (ev) {
        // words מהשרת (אותו מבנה כמו מהמנוע במכשיר). אם חסר: משווים לפי הטקסט בלבד.
        var sw = Array.isArray(ev.words) && ev.words.length ? ev.words : null;
        var text = String(ev.transcript || '').trim();
        if (!sw && !text) throw mkErr('empty_transcript');
        return { text: text, words: sw, engine: 'server', computeMs: ev.computeMs != null ? ev.computeMs : null,
          waitMs: Math.round(performance.now() - stopAt),
          audioStored: !!ev.audioStored, warn: ev.foreign_script ? 'ייתכן שהתמלול לא מדויק, כדאי לנסות שוב.' : '', fallback: reason };
      });
    });
  }

  // ---------- תמלול, השוואה וציון ----------
  function processAudio(fin, stopAt) {
    busy('מתמלל ומשווה לנוסח...');
    return transcribe(fin, null, stopAt).then(function (tr) {
      var res = MT.diffTexts(st.body, tr.text, { words: tr.words || undefined });
      var an = MT.analyzeRecording(st.frames, { wordCount: res.stats.spokenWords, targetWpm: st.targetWpm });
      var sc = MT.scoreAttempt(res.stats.textScore, an);
      var timing = tr.words ? MT.wordTiming(tr.words) : null;
      var pace = tr.words && window.MTP ? window.MTP.analyzePace(tr.words, st.body, { targetWpm: st.targetWpm, recordSec: st.durationSec }) : null;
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
        pace: pace && !pace.empty ? pace : null,
        appeals: [], approvals: []
      };
      if (JSON.stringify(result).length > 75000) { delete result.analysis.series; }
      st.result = result;
      st.pendingResult = result;
      return saveResult();
    }).catch(processFailed);
  }

  // שמירת התוצאה אצל הרב (עם ניסיונות חוזרים). אחרי הצלחה: מוחקים את ההקלטה המקומית ומציגים תוצאה.
  function saveResult() {
    var lostReply = false;
    return retrying(function () {
      return withTimeout(MTS.finish(st.ticket, st.pendingResult, st.focus), MTS.EVAL_TIMEOUT_MS, 'timeout').catch(function (e) {
        // שמירה קודמת של אותה תוצאה הגיעה לשרת ורק התשובה אבדה: הכרטיס כבר נסגר, והתוצאה שמורה. מציגים אותה.
        var expired = st.expiresAt && Date.parse(st.expiresAt) < Date.now();
        if (e && e.kind === 'mt_ticket_invalid' && lostReply && !expired) return null;
        if (e && (e.kind === 'timeout' || e.kind === 'network')) lostReply = true;
        throw e;
      });
    }, 'שומר את התוצאה...').then(function () {
      st.pendingResult = null;
      if (MTS.pending) MTS.pending.clear();
      showResult(st.result);
    }).catch(processFailed);
  }

  // כשל אחרי כל הניסיונות האוטומטיים: הודעה + כפתור. ההקלטה נשארת שמורה.
  function processFailed(e) {
    var k = e && e.kind;
    if (k === 'mt_ticket_invalid') {
      if (MTS.pending) MTS.pending.clear();
      return showError(MTS.errText(e), true);
    }
    if (k === 'empty_transcript') {
      return showRetake('המיקרופון לא קלט קול', 'לא זוהה דיבור בהקלטה. בדוק שהמיקרופון לא מכוסה ולא מושתק, וקרא את המשנה בקול קרוב אליו.');
    }
    if (k === 'mt_too_short') return showRetake('ההקלטה קצרה מדי', MTS.errText(e));
    app.innerHTML = '<section class="mt-panel mt-err"><p class="mt-msg mt-msg-err">' + esc(MTS.errText(e)) +
      '</p><p class="mt-muted">ההקלטה עדיין שמורה במכשיר. לא צריך להקליט שוב.</p>' +
      '<div class="mt-btn-row"><button id="again" class="mt-btn mt-btn-primary mt-btn-big" type="button">נסה לעבד שוב</button></div></section>';
    $('#again').addEventListener('click', function () {
      // התוצאה כבר מוכנה, רק השמירה נכשלה: שומרים שוב בלי לתמלל
      if (st.pendingResult) return saveResult();
      processAudio(st.engineRes ? Promise.resolve({ ok: true, res: st.engineRes }) : null, performance.now());
    });
  }

  // ---------- תרגול מקומי (בלי שמירה, בלי ניסיון, רק עם המנוע במכשיר) ----------
  function beginPractice(text, label) {
    if (DEMO) return showPractice(window.MT_DEMO_DATA.makePractice(text), label);
    if (!text) return showError('אין טקסט לתרגול.', true);
    st.practiceText = text; st.practiceLabel = label;
    // מנוע המכשיר מוכן: מתרגלים במכשיר (כמו קודם). לא מוכן (נטען, נכשל או לא נתמך): לא מחכים, מתרגלים דרך השרת.
    // תרגול דרך השרת לא שומר הקלטה, תמליל או ניסיון (mishna-eval, action=practice).
    st.forceServer = eng.state !== 'ready';
    requestFullscreen();
    getMic(function (stream) { st.stream = stream; countdown(3); });
  }

  // תרגול דרך השרת: אין תוצאה מהמנוע במכשיר, שולחים את ההקלטה לתמלול בלבד
  function practiceViaServer() {
    if (!st.wav) return showError('ההקלטה לא נשמרה בזיכרון. נסה שוב.', false);
    var b64 = MTA.toBase64(st.wav);
    return retrying(function () {
      return MTS.practice(st.code, b64, { timeoutMs: 45000 + Math.round((st.durationSec || 0) * 600) });
    }, 'בודק את התרגול...', { practice: true, queue: true }).then(function (ev) {
      var sw = Array.isArray(ev.words) && ev.words.length ? ev.words : null;
      if (!sw) return showError('לא זיהינו מילים בהקלטה. נסה שוב, וקרא בקול ברור.', false);
      var res = MT.diffTexts(st.practiceText, '', { words: sw });
      var prPace = window.MTP ? window.MTP.analyzePace(sw, st.practiceText, { targetWpm: st.targetWpm }) : null;
      st.wav = null; st.frames = null;   // תרגול: לא שומרים אצלנו דבר מעבר לתצוגה
      showPractice(res, st.practiceLabel, prPace && !prPace.empty ? prPace : null);
    }).catch(function (e) {
      if (e && e.kind === 'mt_practice_denied') return showError(MTS.errText(e), true);
      if (e && e.kind === 'mt_not_found') return showError('התרגול לא זמין: המבחן כבר לא פעיל.', true);
      showError(MTS.errText(e), false);
    });
  }

  function processPractice(fin, stopAt) {
    return (fin || Promise.resolve(null)).then(function (eg) {
      var good = eg && eg.ok && eg.res && eg.res.words && eg.res.words.length;
      if (!good) {
        // אין תוצאה ממנוע המכשיר (לא היה מוכן, או נכשל): תרגול דרך השרת
        if (!eg || !eg.ok) return practiceViaServer();
        return showError('לא זיהינו מילים בהקלטה. נסה שוב, וקרא בקול ברור.', false);
      }
      app.innerHTML = '<section class="mt-panel"><p class="mt-muted">בודק את התרגול...</p></section>';
      var res = MT.diffTexts(st.practiceText, '', { words: eg.res.words });
      var prPace = window.MTP ? window.MTP.analyzePace(eg.res.words, st.practiceText, { targetWpm: st.targetWpm }) : null;
      showPractice(res, st.practiceLabel, prPace && !prPace.empty ? prPace : null);
    });
  }

  function showPractice(res, label, pace) {
    var s = res.stats;
    app.innerHTML =
      '<section class="mt-panel"><h2>' + esc(label || 'תרגול') + '</h2>' +
      '<p class="mt-muted">התרגול לא נשמר במערכת ולא נספר בניסיונות.</p>' +
      MTV.wordsHeadlineHtml(s) +
      (pace ? MTV.paceStudentHtml(pace) : '') +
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
    var pace = r.pace || (r.words && window.MTP ? window.MTP.analyzePace(r.words, st.body, { targetWpm: r.targetWpm, recordSec: r.durationSec }) : null);
    var kpis = [
      ['דיוק אותיות', s.letterAccuracy + '%'],
      ['עוצמה ממוצעת', an.volume && an.volume.medianDb != null ? '\u200E' + an.volume.medianDb + ' dB' : '—'],
      ['לא ברור', String(s.unsureWords || 0)]
    ];
    var flagged = r.display.filter(function (d) { return d.k === 'wrong' || d.k === 'miss' || d.k === 'unsure'; });
    var engineLine = r.engine === 'browser'
      ? 'תומלל במכשיר שלך (ההקלטה לא נשלחה לתמלול בשרת).'
      : 'תומלל בשרת התמלול של המערכת.' + (r.fallback && FALLBACK_TEXT[r.fallback] ? ' למה בשרת: ' + FALLBACK_TEXT[r.fallback] + '.' : '');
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
        (pace ? '<p class="mt-muted">עצירות ארוכות מסומנות בציר (' + pace.longCount + ').</p>' : '') +
        '<audio id="stuAudio" controls preload="metadata"></audio>' +
        MTV.timelineHtml(r.words, pace ? window.MTP.timelinePauses(pace, true) : r.timing) + '</section>';
    }
    var hasFlags = flagged.length > 0;
    var fragBtn = hasFlags
      ? '<button id="practice" class="mt-btn" type="button">תרגל רק את הקטע שטעיתי בו</button>' : '';
    var freeBtn = st.task && st.task.allowStudy && st.body
      ? '<button id="freePr" class="mt-btn" type="button">מצב תרגול חופשי</button>' : '';
    app.innerHTML =
      '<section class="mt-panel">' +
      '<h2>תוצאה: ' + esc(r.title) + '</h2>' +
      MTV.wordsHeadlineHtml(s) +
      '<div class="mt-score">' +
        '<div class="mt-circle">' + r.overall + '<small>ציון כללי</small></div>' +
        '<div class="mt-kpis">' + kpis.map(function (k) {
          return '<div class="mt-kpi"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b></div>';
        }).join('') + '</div>' +
      '</div>' +
      MTV.paceStudentHtml(pace) +
      '<p class="mt-muted">' + esc(engineLine) + '</p>' +
      '</section>' +
      '<section class="mt-panel"><h2>מה שמעתי</h2><ul class="mt-list">' +
        MTV.feedbackLines(r, an, pace).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') +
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
