// mishna-audio.js — הקלטה בדפדפן: מיקרופון, מד עוצמה חי, מסגרות קול (עוצמה וגובה צליל),
// והמרה ל-WAV 16kHz מונו (הפורמט שהפונקציה mishna-eval מקבלת). בלי שרת, בלי ספריות חיצוניות.
// ⚠️ לא מפעילים AGC ולא דיכוי רעש של הדפדפן: הם משנים את העוצמה שאנחנו מודדים.
(function () {
  'use strict';
  var MT = window.MT;
  var MAX_SEC = 120;

  function openMic() {
    var nav = navigator.mediaDevices;
    if (!nav || !nav.getUserMedia) return Promise.reject(mkErr('no_mic_api'));
    return nav.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } })
      .catch(function (e) {
        var name = e && e.name;
        // חסום (הרשאה) / אין מיקרופון / תפוס בתוכנה אחרת / אחר
        if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') throw mkErr('mic_denied');
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') throw mkErr('mic_missing');
        if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') throw mkErr('mic_busy');
        throw mkErr('mic_failed');
      });
  }
  function mkErr(kind) { var e = new Error(kind); e.kind = kind; return e; }

  function pickMime() {
    var cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < cands.length; i++) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(cands[i])) return cands[i];
    }
    return '';
  }

  // Recorder: מתחיל הקלטה + ניתוח חי. onLevel(db, elapsedSec) נקרא בכל מסגרת.
  function Recorder(stream, onLevel) {
    this.stream = stream;
    this.onLevel = onLevel || function () {};
    this.frames = [];
    this.chunks = [];
    this.startedAt = 0;
    this.timer = null;
    this.onSamples = null;   // function(Float32Array, rate): זרם דגימות למנוע (אופציונלי)
  }

  Recorder.prototype.start = function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.MediaRecorder) throw mkErr('no_recorder');
    this.ctx = new AC();
    this.sr = this.ctx.sampleRate;
    var src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;               // ~42 מ"ש ב-48kHz: מספיק לגובה צליל של 75 הרץ ומעלה
    src.connect(this.analyser);                 // לא מחברים ליציאה: לא שומעים את עצמנו
    // זרם דגימות למנוע התמלול בדפדפן (אופציונלי). מחוברים ליציאה דרך הגבר 0, כדי שהדפדפן יפעיל את העיבוד, בלי קול.
    if (this.onSamples && this.ctx.createScriptProcessor) {
      var self0 = this;
      this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
      this.proc.onaudioprocess = function (e) {
        try { self0.onSamples(new Float32Array(e.inputBuffer.getChannelData(0)), self0.sr); } catch (_) {}
      };
      src.connect(this.proc);
      var mute = this.ctx.createGain();
      mute.gain.value = 0;
      this.proc.connect(mute);
      mute.connect(this.ctx.destination);
    }
    this.buf = new Float32Array(this.analyser.fftSize);
    var mime = pickMime();
    this.mime = mime;
    this.rec = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream);
    var self = this;
    this.rec.ondataavailable = function (e) { if (e.data && e.data.size) self.chunks.push(e.data); };
    this.rec.start(250);
    this.startedAt = performance.now();
    this.timer = setInterval(function () { self._tick(); }, 50);
  };

  Recorder.prototype._tick = function () {
    if (!this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    var t = (performance.now() - this.startedAt) / 1000;
    var fr = MT.frameDb(this.buf);
    var f0 = fr.db > -50 ? MT.yinPitch(this.buf, this.sr, 75, 400) : 0;
    this.frames.push({ t: t, db: fr.db, peak: fr.peak, f0: f0 });
    this.onLevel(fr.db, t);
    if (t >= MAX_SEC) this.onAutoStop && this.onAutoStop();
  };

  Recorder.prototype.elapsed = function () { return (performance.now() - this.startedAt) / 1000; };

  // עוצר ומחזיר {frames, wav (Uint8Array, 16k מונו), durationSec}
  Recorder.prototype.stop = function () {
    var self = this;
    clearInterval(this.timer);
    this._tick();
    return new Promise(function (resolve, reject) {
      self.rec.onstop = function () {
        var type = self.mime || (self.chunks[0] && self.chunks[0].type) || 'audio/webm';
        var blob = new Blob(self.chunks, { type: type });
        blob.arrayBuffer().then(function (ab) { return decodeTo16k(ab, self.ctx); })
          .then(function (pcm16k) {
            resolve({ frames: self.frames, wav: encodeWav16(pcm16k, 16000), durationSec: pcm16k.length / 16000 });
          })
          .catch(function () { reject(mkErr('decode_failed')); });
      };
      if (self.rec.state !== 'inactive') self.rec.stop(); else self.rec.onstop();
    });
  };

  Recorder.prototype.dispose = function () {
    clearInterval(this.timer);
    try { this.proc && this.proc.disconnect(); this.proc && (this.proc.onaudioprocess = null); } catch (_) {}
    try { this.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
    try { this.ctx && this.ctx.close(); } catch (_) {}
  };

  // פענוח הקלטה (webm/mp4) ומעבר ל-16kHz מונו באמצעות OfflineAudioContext
  function decodeTo16k(arrayBuffer, ctx) {
    var AC = window.AudioContext || window.webkitAudioContext;
    var dec = ctx && ctx.decodeAudioData ? ctx : new AC();
    return dec.decodeAudioData(arrayBuffer).then(function (buf) {
      var len = Math.max(1, Math.ceil(buf.duration * 16000));
      var off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, len, 16000);
      var s = off.createBufferSource();
      s.buffer = buf;
      s.connect(off.destination);
      s.start(0);
      return off.startRendering();
    }).then(function (rendered) {
      return rendered.getChannelData(0);
    });
  }

  // WAV 16-bit PCM מונו
  function encodeWav16(f32, rate) {
    var n = f32.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    function w(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var v = Math.max(-1, Math.min(1, f32[i]));
      dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }

  // base64 בחלקים (בלי לחרוג ממגבלת הזיכרון של String.fromCharCode)
  function toBase64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }

  window.MTA = { openMic: openMic, Recorder: Recorder, encodeWav16: encodeWav16, toBase64: toBase64, MAX_SEC: MAX_SEC };
})();
