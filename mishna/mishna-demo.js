// mishna-demo.js — מצב הדגמה: mishna/?demo=1 (תלמיד) ו-mishna/teacher.html?demo=1 (רב).
// נתוני דוגמה בלבד, שמות בדויים ("תלמיד א" וכו'). בלי קריאה לרשת, בלי Supabase, בלי מיקרופון ובלי מודל.
// לצילומי מסך, לסרטון ולבדיקות. נטען לפני תלמיד ורב, ומחליף את window.MTS כשהדגמה פעילה.
(function () {
  'use strict';
  var DEMO = /[?&]demo=1(&|$)/.test(location.search);
  window.MT_DEMO = DEMO;
  if (!DEMO) return;

  // נוסח: משנה פסחים פרק י משנה א (מתוך mishna/texts/pesachim-10.js, נוסח פלא)
  var BODY = 'ערבי פסחים סמוך למנחה לא יאכל אדם עד שתחשך. ואפילו עני שבישראל לא יאכל עד שיסב. ' +
    'ולא יפחתו לו מארבעה כוסות של יין, ואפלו מן התמחוי.';
  var TITLE = 'משנה פסחים, פרק י, משנה א';
  var MT = window.MT;

  // מספר פסאודו-אקראי קבוע (כדי שהדוגמה תהיה זהה בכל פעם)
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // מילים כמו שהמנוע מחזיר: [{w, start, end, conf}], עם שינויים לפי seed
  // mode: 'good' (כמעט מושלם), 'mixed' (כמה טעויות ולא ברורות), 'weak' (הרבה טעויות)
  function makeWords(seed, mode) {
    var tk = MT.tokens(BODY);
    var r = rng(seed);
    var rate = mode === 'good' ? 0.03 : (mode === 'weak' ? 0.3 : 0.12);
    var out = [], at = 0.2;
    tk.forEach(function (t, i) {
      var x = r();
      var gap = i === 10 ? 1.4 : (0.12 + r() * 0.1);     // היסוס לפני המילה ה-11 (לדוגמה)
      at += gap;
      var w = t.raw, conf = 0.9 + r() * 0.09;
      if (x < rate * 0.4) { at += 0; return; }             // חסרה
      if (x < rate) { w = w + 'ש'; conf = 0.92; }        // טעות ודאית
      else if (x < rate * 1.5) { w = 'הא'; conf = 0.25; } // לא ברור
      out.push({ w: w, start: Math.round(at * 100) / 100, end: Math.round((at + 0.38) * 100) / 100, conf: Math.round(conf * 100) / 100 });
      at += 0.4;
    });
    return out;
  }

  function fakeAnalysis(seed) {
    var r = rng(seed + 99);
    var series = [];
    for (var i = 0; i < 80; i++) {
      series.push({ t: Math.round(i * 0.5 * 10) / 10, db: Math.round(-28 - r() * 14), f0: r() > 0.25 ? Math.round(140 + r() * 60) : 0 });
    }
    var wpm = 90 + Math.round(r() * 30);
    return {
      empty: false, durationSec: 40, speechSec: 32, speechRatio: 0.8, wpmNet: wpm, wpmTotal: Math.round(wpm * 0.8),
      paceRatio: Math.round((wpm / 100) * 100) / 100, targetWpm: 100,
      pauses: [{ atSec: 9.2, sec: 1.4, approxWord: 10 }], longPauseCount: 1,
      volume: { medianDb: -22, p10Db: -30, p90Db: -15, stdDb: 4, peakDb: -6, tooQuiet: false, tooLoud: false, unstable: false },
      tone: { medianHz: 180, rangeSemitones: 5, monotone: false },
      series: series
    };
  }

  function buildResult(words, seed, title) {
    var res = MT.diffTexts(BODY, '', { words: words });
    var an = fakeAnalysis(seed);
    var sc = MT.scoreAttempt(res.stats.textScore, an);
    var timing = MT.wordTiming(words);
    var compact = words.map(function (w) { return [w.w, w.start, w.end, w.conf]; });
    return {
      overall: sc.overall, paceScore: sc.paceScore, volumeScore: sc.volumeScore,
      textScore: res.stats.textScore, stats: res.stats, display: res.display,
      skips: res.skips, repeats: res.repeats, analysis: an,
      transcript: words.map(function (w) { return w.w; }).join(' '), durationSec: 40, targetWpm: 100,
      title: title || TITLE, transcriptWarning: '',
      engine: 'browser', computeMs: 2300, waitMs: 1100, fallback: null, audioStored: true,
      words: compact,
      timing: { totalSec: timing.totalSec, speakingSec: timing.speakingSec, pauseSec: timing.pauseSec, wpmNet: timing.wpmNet, hesitations: timing.hesitations },
      hesitationCount: timing.hesitations.length,
      appeals: [], approvals: []
    };
  }

  window.MT_DEMO_DATA = {
    body: BODY,
    title: TITLE,
    makeResult: function () { return buildResult(makeWords(7, 'mixed'), 7); },
    makePractice: function (text) {
      var words = makeWords(11, 'good');
      return MT.diffTexts(text || BODY, '', { words: words });
    }
  };

  // ---------- חוזה ה-MTS, בלי רשת ----------
  var TEST = {
    id: 'demo-test', title: TITLE, source: 'דוגמה למכינה', body: BODY, task_code: '123456', active: true,
    settings: { allowStudy: true, attemptsMax: 3, targetWpm: 100 }, created_at: '2026-12-15T10:00:00Z',
    updated_at: '2026-12-15T10:00:00Z', created_by: 'demo'
  };
  var NAMES = ['תלמיד א', 'תלמיד ב', 'תלמיד ג', 'תלמיד ד', 'תלמיד ה', 'תלמיד ו', 'תלמיד ז', 'תלמיד ח', 'תלמיד ט'];
  var CLASSES = ['כיתה א', 'כיתה ב', 'כיתה ג'];
  var ATTEMPTS = [];
  var FULL = {};
  NAMES.forEach(function (name, si) {
    var n = 1 + (si % 3);
    var mode = si % 4 === 0 ? 'good' : (si % 4 === 1 ? 'weak' : 'mixed');
    for (var k = 0; k < n; k++) {
      var seed = 100 + si * 10 + k;
      var m = k === 0 ? mode : (mode === 'weak' ? 'mixed' : 'good');
      var res = buildResult(makeWords(seed, m), seed);
      var id = 'demo-att-' + si + '-' + k;
      var started = new Date(Date.UTC(2026, 11, 14 + k, 9 + si % 5, si * 3)).toISOString();
      var row = {
        id: id, test_id: TEST.id, student_name: name, class_name: CLASSES[si % 3], status: 'done',
        started_at: started, focus_lost: (si * k) % 3,
        score: res.overall, wordAcc: res.stats.wordAccuracy, letterAcc: res.stats.letterAccuracy,
        pace: res.analysis.wpmNet, hes: res.hesitationCount, engine: 'browser', unsure: res.stats.unsureWords
      };
      ATTEMPTS.push(row);
      FULL[id] = Object.assign({}, row, { result: res });
    }
  });
  // הגשה ישנה, בלי words ובלי זמנים: חייבת להיפתח בלי שגיאה
  var OLD_ID = 'demo-att-old';
  var oldRes = MT.diffTexts(BODY, 'ערבי פסחים סמוך למנחה לא יאכל אדם עד שתחשך ואפילו עני שבישראל לא יאכל עד שיסב');
  oldRes.overall = MT.scoreAttempt(oldRes.stats.textScore, null).overall;
  oldRes.transcript = 'ערבי פסחים סמוך למנחה';
  oldRes.durationSec = 30; oldRes.targetWpm = 100; oldRes.title = TITLE; oldRes.analysis = { empty: true };
  ATTEMPTS.push({ id: OLD_ID, test_id: TEST.id, student_name: 'תלמיד י', class_name: '', status: 'done',
    started_at: '2026-12-10T08:00:00Z', focus_lost: 0, score: oldRes.overall, wordAcc: oldRes.stats.wordAccuracy,
    letterAcc: oldRes.stats.letterAccuracy, pace: null, hes: null, engine: null, unsure: null });
  FULL[OLD_ID] = Object.assign({}, ATTEMPTS[ATTEMPTS.length - 1], { result: oldRes });

  function ok(v) { return Promise.resolve(v); }
  var demoStore = {
    PAGE: 200,
    errText: function (e) { return (e && e.message) || 'שגיאה בהדגמה'; },
    me: function () { return ok({ id: 'demo', role: 'מנהל', isAdmin: true }); },
    listTests: function () { return ok([TEST]); },
    listAttemptsPage: function (testId, from) {
      return ok(ATTEMPTS.filter(function (a) { return a.test_id === testId; }).slice(from, from + 200));
    },
    getAttempt: function (id) { return ok(FULL[id] || null); },
    listDisplays: function (testId, from, size) {
      var rows = ATTEMPTS.filter(function (a) { return a.test_id === testId && a.status === 'done'; }).slice(from, from + size);
      return ok(rows.map(function (a) { return { id: a.id, display: FULL[a.id].result.display }; }));
    },
    getAudio: function () { return ok(null); },
    getTask: function (code, name) {
      return ok({ id: TEST.id, title: TITLE, source: TEST.source, allowStudy: true, attemptsMax: 3, attemptsDone: 0, targetWpm: 100, body: BODY });
    },
    startAttempt: function () {
      return ok({ ticket: 'demo', attemptId: 'demo', body: BODY, targetWpm: 100, title: TITLE, attemptsMax: 3, attemptsDone: 0, allowStudy: true });
    },
    finish: function () { return ok({}); },
    addAppeal: function () { return ok({}); },
    setApprovals: function () { return ok({}); },
    evaluate: function () { return Promise.reject(new Error('הדגמה: אין תמלול')); },
    saveTest: function (row) { return ok(Object.assign({}, TEST, row)); },
    deleteTest: function () { return ok(null); },
    deleteAttempt: function () { return ok(null); },
    newCode: function () { return ok('654321'); },
    codeTaken: function () { return ok(false); }
  };
  window.MTS = demoStore;
  // מסמנים להדגמה את אזור ההודעה בעמוד, כדי שברור שזה לא מבחן אמיתי
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.querySelector('.mt-bar h1');
    if (bar) bar.insertAdjacentHTML('beforeend', ' <span class="mt-demo-tag">הדגמה</span>');
  });
})();
