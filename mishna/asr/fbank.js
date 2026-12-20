// fbank בזרימה, תואם kaldi-native-fbank (שבו sherpa-onnx משתמש):
// 16kHz, 80 מל, חלון 25ms (povey), צעד 10ms, preemph 0.97, הסרת DC, FFT 512, לוג עם רצפה של epsilon.
// snip_edges=false: מסגור במרכז עם שיקוף בקצוות. מספר הפריימים הסופי: floor((N + 80) / 160).
// נבדק מול ref_fbank.py (ראו tests/).

export const SAMPLE_RATE = 16000;
export const NUM_MEL = 80;
export const FRAME_SHIFT = 160; // דגימות (10ms)
const FRAME_LEN = 400; // דגימות (25ms)
const NFFT = 512;
const NFREQ = NFFT / 2; // בלי ה-Nyquist, כמו kaldi
const LOW_FREQ = 20;
const HIGH_FREQ = SAMPLE_RATE / 2 - 400; // high_freq=-400 ב-sherpa
const PREEMPH = 0.97;
const EPS = 1.1920928955078125e-7; // FLT_EPSILON
const HALF_PAD = (FRAME_LEN - FRAME_SHIFT) / 2; // 120

function melScale(f) {
  return 1127 * Math.log(1 + f / 700);
}

const WINDOW = new Float64Array(FRAME_LEN);
for (let n = 0; n < FRAME_LEN; n++) {
  WINDOW[n] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (FRAME_LEN - 1)), 0.85);
}

// מסנני מל: לכל תדר FFT (k) רשימת (מספר מסנן מל, משקל)
const FILT_M = [];
const FILT_W = [];
(function buildMel() {
  const melLow = melScale(LOW_FREQ);
  const melHigh = melScale(HIGH_FREQ);
  const delta = (melHigh - melLow) / (NUM_MEL + 1);
  for (let k = 0; k < NFREQ; k++) {
    FILT_M.push([]);
    FILT_W.push([]);
  }
  for (let m = 0; m < NUM_MEL; m++) {
    const left = melLow + m * delta;
    const center = left + delta;
    const right = center + delta;
    for (let k = 0; k < NFREQ; k++) {
      const fm = melScale((SAMPLE_RATE / NFFT) * k);
      if (fm > left && fm < right) {
        const w = fm <= center ? (fm - left) / (center - left) : (right - fm) / (right - center);
        if (w > 0) {
          FILT_M[k].push(m);
          FILT_W[k].push(w);
        }
      }
    }
  }
})();

// FFT מסדר 512 (radix-2, בסיבוב במקום)
const COS = new Float64Array(NFFT / 2);
const SIN = new Float64Array(NFFT / 2);
for (let i = 0; i < NFFT / 2; i++) {
  COS[i] = Math.cos((2 * Math.PI * i) / NFFT);
  SIN[i] = Math.sin((2 * Math.PI * i) / NFFT);
}
const REV = new Uint16Array(NFFT);
(function buildRev() {
  const bits = Math.log2(NFFT);
  for (let i = 0; i < NFFT; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    REV[i] = r;
  }
})();

function fftInPlace(re, im) {
  for (let i = 0; i < NFFT; i++) {
    const j = REV[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1;
    const step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) {
      for (let j = 0; j < half; j++) {
        const c = COS[j * step];
        const s = SIN[j * step];
        const a = i + j;
        const b = a + half;
        const tr = c * re[b] + s * im[b];
        const ti = c * im[b] - s * re[b];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/**
 * מחשב fbank בזרימה. accept() מקבל דגימות (בטווח -1..1, 16kHz), ומחזיר פריימים שכבר אפשר לחשב.
 * finish() מסמן סוף קלט ומשלים את הפריימים האחרונים (עם שיקוף בקצה, כמו kaldi).
 */
export class StreamingFbank {
  constructor() {
    this.buf = new Float32Array(1 << 16); // דגימות, החל מאינדקס גלובלי bufStart
    this.bufStart = 0;
    this.total = 0; // מספר הדגימות שהתקבלו
    this.finished = false;
    this.nextFrame = 0; // הפריים הבא לחישוב
    this.feats = []; // פריימים מחושבים (Float32Array של 80)
    this.featBase = 0; // אינדקס גלובלי של feats[0]
    this._re = new Float64Array(NFFT);
    this._im = new Float64Array(NFFT);
    this._power = new Float64Array(NFREQ);
  }

  accept(samples) {
    if (this.finished) throw new Error('fbank: אי אפשר להוסיף דגימות אחרי finish');
    const local = this.total - this.bufStart;
    const need = local + samples.length;
    if (need > this.buf.length) {
      const nb = new Float32Array(Math.max(need * 2, 1 << 16));
      nb.set(this.buf.subarray(0, local));
      this.buf = nb;
    }
    this.buf.set(samples, local);
    this.total += samples.length;
    this._emit();
  }

  finish() {
    this.finished = true;
    this._emit();
  }

  /** מספר הפריימים שזמינים (גלובלי). */
  numFrames() {
    return this.featBase + this.feats.length;
  }

  /** מחזיר n פריימים החל מ-start (גלובלי) כמערך שטוח Float32Array של n*80. */
  getFrames(start, n) {
    const out = new Float32Array(n * NUM_MEL);
    for (let i = 0; i < n; i++) {
      out.set(this.feats[start - this.featBase + i], i * NUM_MEL);
    }
    return out;
  }

  /** משחרר פריימים שלא יידרשו עוד (לפני start). */
  trimFrames(start) {
    const cut = Math.min(start - this.featBase, this.feats.length);
    if (cut > 0) {
      this.feats.splice(0, cut);
      this.featBase += cut;
    }
  }

  _get(idx) {
    if (idx < 0) idx = -idx - 1; // שיקוף בתחילה
    else if (idx >= this.total) idx = 2 * this.total - idx - 1; // שיקוף בסוף (רק אחרי finish)
    return this.buf[idx - this.bufStart];
  }

  _emit() {
    const limit = this.finished ? Math.floor((this.total + FRAME_SHIFT / 2) / FRAME_SHIFT) : Infinity;
    while (this.nextFrame < limit) {
      // פריים בטוח כשכל הדגימות שלו כבר הגיעו (בלי שיקוף בסוף)
      if (!this.finished && this.nextFrame * FRAME_SHIFT - HALF_PAD + FRAME_LEN > this.total) break;
      this._computeFrame(this.nextFrame);
      this.nextFrame++;
    }
    // שחרור דגימות שכבר לא נחוצות לפריים הבא
    const keepFrom = this.nextFrame * FRAME_SHIFT - HALF_PAD;
    const cut = keepFrom - this.bufStart;
    const local = this.total - this.bufStart;
    if (cut > 0 && cut <= local) {
      this.buf.copyWithin(0, cut, local);
      this.bufStart += cut;
    }
  }

  _computeFrame(i) {
    const re = this._re;
    const im = this._im;
    const start = i * FRAME_SHIFT - HALF_PAD;
    let mean = 0;
    for (let k = 0; k < FRAME_LEN; k++) {
      const v = this._get(start + k);
      re[k] = v;
      mean += v;
    }
    mean /= FRAME_LEN;
    for (let k = 0; k < FRAME_LEN; k++) re[k] -= mean; // הסרת DC
    for (let k = FRAME_LEN - 1; k > 0; k--) re[k] -= PREEMPH * re[k - 1]; // preemph
    re[0] -= PREEMPH * re[0];
    for (let k = 0; k < FRAME_LEN; k++) {
      re[k] *= WINDOW[k];
      im[k] = 0;
    }
    for (let k = FRAME_LEN; k < NFFT; k++) {
      re[k] = 0;
      im[k] = 0;
    }
    fftInPlace(re, im);
    const power = this._power;
    for (let k = 0; k < NFREQ; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    const out = new Float32Array(NUM_MEL);
    const energy = new Float64Array(NUM_MEL);
    for (let k = 0; k < NFREQ; k++) {
      const ms = FILT_M[k];
      const ws = FILT_W[k];
      for (let j = 0; j < ms.length; j++) energy[ms[j]] += ws[j] * power[k];
    }
    for (let m = 0; m < NUM_MEL; m++) out[m] = Math.log(Math.max(energy[m], EPS));
    this.feats.push(out);
  }
}
