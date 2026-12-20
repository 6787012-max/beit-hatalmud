// MTASR: תמלול עברי בדפדפן (בלי שרת, בלי חשבון, בלי שליחת אודיו החוצה).
// שימוש:
//   if (MTASR.supported()) await MTASR.load(function (p) { ... });    // הורדה פעם אחת ושמירה במטמון
//   var s = MTASR.createStream();  s.accept(float32Samples, 48000);  // בזמן ההקלטה (אפשר כמה פעמים)
//   var res = await s.finish();   // {text, words:[{w,start,end,conf}], audioSec, computeMs}
//   var res2 = await MTASR.transcribe(float32Samples16k, 16000);     // תמלול בקריאה אחת
(function () {
  'use strict';

  var CFG = window.MTASR_CONFIG || {};
  var MODEL_BASE = CFG.MODEL_BASE || 'https://6787012-max.github.io/mtasr-model-he/';
  var WORKER_URL = new URL('mtasr-worker.js', document.currentScript ? document.currentScript.src : location.href).href;

  var worker = null;
  var seq = 0;
  var pending = {};
  var loadPromise = null;
  var loaded = false;

  function getWorker() {
    if (!worker) {
      worker = new Worker(WORKER_URL, { type: 'module' });
      worker.onmessage = onMessage;
      worker.onerror = function (e) {
        var msg = 'שגיאה בתהליך התמלול: ' + (e && e.message ? e.message : 'לא ידוע');
        Object.keys(pending).forEach(function (id) {
          pending[id].reject(new Error(msg));
          delete pending[id];
        });
      };
    }
    return worker;
  }

  function onMessage(e) {
    var m = e.data;
    var p = pending[m.reqId];
    if (!p) return;
    if (m.type === 'progress') {
      if (p.onProgress) p.onProgress(m);
      return;
    }
    delete pending[m.reqId];
    if (m.error) p.reject(new Error(m.error));
    else p.resolve(m);
  }

  function call(type, payload, transfer, onProgress) {
    var id = ++seq;
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject, onProgress: onProgress };
      var msg = Object.assign({ type: type, reqId: id }, payload);
      getWorker().postMessage(msg, transfer || []);
    });
  }

  function requireLoaded() {
    if (!loaded) return Promise.reject(new Error('המודל עוד לא נטען. קראו ל-MTASR.load() קודם'));
    return Promise.resolve();
  }

  var streamSeq = 0;

  // createStream(16000) נשאר תואם לאחור. createStream({sampleRate, expected}) מוסיף נוסח צפוי לאימות.
  function createStream(opts) {
    var o = typeof opts === 'number' ? { sampleRate: opts } : (opts || {});
    var sr = o.sampleRate || 16000;
    var expectedDefault = o.expected != null ? o.expected : null;
    var sid = 'st' + (++streamSeq) + '_' + Date.now().toString(36);
    var ready = requireLoaded().then(function () {
      return call('stream.create', { sid: sid, sr: sr });
    });
    ready.catch(function () {});
    return {
      /** מוסיף דגימות Float32 (בטווח -1..1). אפשר לקרוא כמה פעמים בזמן ההקלטה. */
      accept: function (samples, rate) {
        var copy = new Float32Array(samples);
        return ready.then(function () {
          return call('stream.accept', { sid: sid, sr: rate || sr, samples: copy }, [copy.buffer]);
        });
      },
      /**
       * סוף הקלטה: מחזיר את התמלול החופשי {text, words, audioSec, computeMs}.
       * אם יש נוסח צפוי (opts.expected או createStream({expected})): מוסיף biased = {biasedText, biasedWords, ...}.
       * opts.keep=true: שומר את פלטי ה-encoder לקריאות rescore נוספות (ואז צריך close()).
       */
      finish: function (opts) {
        var fo = opts || {};
        var expected = fo.expected != null ? fo.expected : expectedDefault;
        return ready.then(function () {
          return call('stream.finish', { sid: sid, expected: expected, params: fo.params || null, keep: !!fo.keep });
        });
      },
      /** הרצה חוזרת של האימות מול נוסח אחר, על פלטי ה-encoder השמורים (דורש finish עם keep). */
      rescore: function (expected, params) {
        return ready.then(function () {
          return call('stream.rescore', { sid: sid, expected: expected, params: params || null }).then(function (r) {
            return r.biased;
          });
        });
      },
      /** טקסט עד עכשיו (בלי לסיים). */
      partial: function () {
        return ready.then(function () {
          return call('stream.partial', { sid: sid });
        });
      },
      /** משחרר את ה-stream. */
      close: function () {
        return ready.then(function () {
          return call('stream.close', { sid: sid });
        });
      },
    };
  }

  window.MTASR = {
    /** האם הדפדפן יכול להריץ את המנוע (Worker ו-WebAssembly). */
    supported: function () {
      return typeof Worker !== 'undefined' && typeof WebAssembly === 'object' && typeof Promise !== 'undefined';
    },
    /** כתובת בסיס המודל (נקבעת ב-config.js). */
    modelBase: MODEL_BASE,
    /**
     * טוען את המודל. onProgress({file, loaded, total, index, count}) לדיווח הורדה.
     * בקריאה חוזרת מחזיר מיד. ההורדה נשמרת במטמון הדפדפן.
     */
    load: function (onProgress) {
      if (!loadPromise) {
        loadPromise = call('load', { modelBase: MODEL_BASE }, [], onProgress).then(function (r) {
          loaded = true;
          return r;
        }, function (err) {
          loadPromise = null;
          throw err;
        });
      }
      return loadPromise;
    },
    createStream: createStream,
    /** פירוק נוסח לטוקנים של המודל (לבדיקה). */
    tokenize: function (text) {
      return requireLoaded().then(function () {
        return call('tokenize', { text: text }).then(function (r) { return r.ids; });
      });
    },
    /** תמלול של מערך דגימות שלם בקריאה אחת. */
    transcribe: function (samples, sampleRate, opts) {
      var s = createStream({ sampleRate: sampleRate || 16000 });
      return s.accept(samples, sampleRate || 16000).then(function () {
        return s.finish(opts || {});
      });
    },
  };
})();
