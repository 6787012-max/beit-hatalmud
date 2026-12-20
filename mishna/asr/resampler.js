// המרת קצב דגימה לתוך 16kHz, בזרימה (למשל 48kHz של מיקרופון). sinc חלון הנינג, עם סינון נמוך-מעבר בעת הורדת קצב.
// כששומעים 16kHz, אין המרה כלל.

export class StreamResampler {
  constructor(fromRate, toRate = 16000) {
    this.ratio = fromRate / toRate; // כמה דגימות קלט לכל דגימת פלט
    this.W = Math.ceil(16 * Math.max(1, this.ratio)); // חצי אורך הגרעין, בדגימות קלט
    this.fc = 0.5 * Math.min(1, 1 / this.ratio) * 0.95; // תדר חיתוך (מחזורים לדגימת קלט)
    this.buf = new Float32Array(1 << 14);
    this.bufStart = 0;
    this.total = 0; // דגימות קלט שהתקבלו
    this.nextOut = 0; // אינדקס הפלט הבא
  }

  _push(x) {
    const local = this.total - this.bufStart;
    const need = local + x.length;
    if (need > this.buf.length) {
      const nb = new Float32Array(Math.max(need * 2, 1 << 14));
      nb.set(this.buf.subarray(0, local));
      this.buf = nb;
    }
    this.buf.set(x, local);
    this.total += x.length;
  }

  _at(idx) {
    if (idx < 0 || idx >= this.total) return 0;
    return this.buf[idx - this.bufStart];
  }

  _kernel(d) {
    // d = t - k (בדגימות קלט)
    if (Math.abs(d) >= this.W) return 0;
    const x = 2 * this.fc * d;
    const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const win = 0.5 + 0.5 * Math.cos((Math.PI * d) / this.W);
    return 2 * this.fc * sinc * win;
  }

  _produce(flush) {
    const outs = [];
    for (;;) {
      const t = this.nextOut * this.ratio;
      const center = Math.floor(t);
      if (!flush && center + this.W >= this.total) break;
      if (flush && center >= this.total) break;
      let acc = 0;
      for (let k = center - this.W + 1; k <= center + this.W; k++) {
        const v = this._at(k);
        if (v !== 0) acc += v * this._kernel(t - k);
      }
      outs.push(acc);
      this.nextOut++;
    }
    // שחרור דגימות שכבר לא נחוצות
    if (this.nextOut > 0) {
      const keep = Math.floor(this.nextOut * this.ratio) - this.W + 1;
      const cut = keep - this.bufStart;
      const local = this.total - this.bufStart;
      if (cut > 0 && cut <= local) {
        this.buf.copyWithin(0, cut, local);
        this.bufStart += cut;
      }
    }
    return Float32Array.from(outs);
  }

  /** מחזיר את פלט 16kHz שהתאפשר עד עכשיו. */
  process(x) {
    this._push(x);
    return this._produce(false);
  }

  /** שולף את הזנב שנשאר (עם אפסים אחרי הסוף). */
  flush() {
    return this._produce(true);
  }
}
