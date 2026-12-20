// פונקציות עזר בדף הבדיקה, נקראות מ-run_browser_tests.py דרך page.evaluate.
(function () {
  'use strict';

  // קורא WAV (PCM 16 או 32 סיביות float), ומחזיר מונו Float32 בטווח -1..1
  function parseWav(buf) {
    var dv = new DataView(buf);
    var off = 12;
    var fmt = null;
    var data = null;
    while (off + 8 <= buf.byteLength) {
      var id = String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
      var size = dv.getUint32(off + 4, true);
      if (id === 'fmt ') {
        fmt = {
          format: dv.getUint16(off + 8, true),
          channels: dv.getUint16(off + 10, true),
          sampleRate: dv.getUint32(off + 12, true),
          bits: dv.getUint16(off + 22, true),
        };
      } else if (id === 'data') {
        data = { start: off + 8, size: size };
        break;
      }
      off += 8 + size + (size & 1);
    }
    if (!fmt || !data) throw new Error('WAV לא תקין');
    var bytesPer = fmt.bits / 8;
    var n = Math.floor(data.size / (bytesPer * fmt.channels));
    var out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var acc = 0;
      for (var c = 0; c < fmt.channels; c++) {
        var p = data.start + (i * fmt.channels + c) * bytesPer;
        if (fmt.bits === 16) acc += dv.getInt16(p, true) / 32768;
        else if (fmt.bits === 32 && fmt.format === 3) acc += dv.getFloat32(p, true);
        else throw new Error('פורמט WAV לא נתמך');
      }
      out[i] = acc / fmt.channels;
    }
    return { samples: out, sampleRate: fmt.sampleRate };
  }

  async function fetchWav(name) {
    var resp = await fetch('/audio/' + name);
    if (!resp.ok) throw new Error('לא נמצא קובץ שמע ' + name);
    return parseWav(await resp.arrayBuffer());
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  window.T = {
    ready: function () {
      return typeof window.MTASR !== 'undefined' && MTASR.supported();
    },

    /** טעינת המודל. מחזיר זמן טעינה ומספר אירועי התקדמות. */
    load: async function () {
      var t0 = performance.now();
      var events = 0;
      var first = null;
      await MTASR.load(function (p) {
        events++;
        if (!first) first = performance.now() - t0;
      });
      return { loadMs: performance.now() - t0, progressEvents: events, firstProgressMs: first };
    },

    /** תמלול קובץ שלם בקריאה אחת. */
    transcribe: async function (name) {
      var w = await fetchWav(name);
      var t0 = performance.now();
      var r = await MTASR.transcribe(w.samples, w.sampleRate);
      return {
        name: name,
        text: r.text,
        words: r.words,
        audioSec: r.audioSec,
        computeMs: r.computeMs,
        wallMs: performance.now() - t0,
        heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      };
    },

    /**
     * תמלול זורם: מזינים chunks כמו הקלטה חיה. paced=true: בזמן אמת (sleep).
     * latencyMs = מרגע finish() עד התוצאה (הזמן שהמשתמש מחכה אחרי שסיים לדבר).
     */
    stream: async function (name, chunkMs, paced) {
      var w = await fetchWav(name);
      var s = MTASR.createStream(w.sampleRate);
      var step = Math.round(w.sampleRate * chunkMs / 1000);
      var pending = [];
      for (var i = 0; i < w.samples.length; i += step) {
        var piece = w.samples.subarray(i, Math.min(w.samples.length, i + step));
        pending.push(s.accept(piece, w.sampleRate));
        if (paced) {
          await sleep(chunkMs);
        }
      }
      await Promise.all(pending);
      var tFinish = performance.now();
      var r = await s.finish();
      return {
        name: name,
        text: r.text,
        audioSec: r.audioSec,
        computeMs: r.computeMs,
        latencyMs: performance.now() - tFinish,
      };
    },

    /** פירוק נוסח לטוקנים (לבדיקה מול sentencepiece). */
    tokenize: function (text) {
      return MTASR.tokenize(text);
    },

    /** תמלול עם נוסח צפוי. keep=true שומר את פלטי ה-encoder ל-rescore. */
    transcribeExpected: async function (name, expected, params, keep) {
      var w = await fetchWav(name);
      var s = MTASR.createStream({ sampleRate: w.sampleRate });
      await s.accept(w.samples, w.sampleRate);
      var r = await s.finish({ expected: expected, params: params || null, keep: !!keep });
      return { free: { text: r.text, words: r.words, computeMs: r.computeMs, audioSec: r.audioSec }, biased: r.biased, stream: null };
    },

    /** תמלול ללא בדיקת נתונים: מחזיר רק טקסט, לבדיקת קצב דגימה שונה (למשל 48kHz). */
    transcribeSamples: async function (name) {
      return T.transcribe(name);
    },
  };
})();
