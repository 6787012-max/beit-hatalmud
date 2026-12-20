// Worker של מנוע התמלול: מודל zipformer2 זורם (ivrit-ai, sherpa-onnx int8) על onnxruntime-web (WASM).
// לוגיקת הפענוח זהה ל-sherpa-onnx: chunk של 141 פריימים שמתקדם ב-128, greedy search, context של 2 טוקנים.
// כל הפעולות רצות בתור אחד (סדרתי), כדי שלא ייכנסו שתי פעולות לאותו stream בו-זמנית.
import * as ort from './vendor/ort.wasm.min.mjs';
import { StreamingFbank, SAMPLE_RATE, NUM_MEL } from './fbank.js';
import { StreamResampler } from './resampler.js';

ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
ort.env.wasm.numThreads = 1; // GitHub Pages לא שולח COOP/COEP, אז בלי thread-ים
ort.env.wasm.proxy = false;

const CACHE_NAME = 'mtasr-model-v1';
const SECONDS_PER_ENCODER_FRAME = 0.04; // 10ms * 4 (subsampling)
const TAIL_SILENCE_SEC = 0.8; // כמו C:/phone-line/zip_transcribe.py

let M = null; // המודל הטעון
const streams = new Map();
let queue = Promise.resolve();

self.onmessage = (e) => {
  const msg = e.data;
  queue = queue.then(() => handle(msg)).catch(() => {});
};

async function handle(msg) {
  const reqId = msg.reqId;
  try {
    const result = await dispatch(msg);
    self.postMessage(Object.assign({ reqId, ok: true }, result || {}));
  } catch (err) {
    self.postMessage({ reqId, error: String((err && err.message) || err) });
  }
}

async function dispatch(msg) {
  switch (msg.type) {
    case 'load':
      return loadModel(msg.reqId, msg.modelBase);
    case 'transcribe': {
      const sid = 's' + Math.random().toString(36).slice(2);
      createStream(sid, msg.sr);
      await acceptSamples(sid, msg.samples, msg.sr);
      const r = await finishStream(sid);
      streams.delete(sid);
      return r;
    }
    case 'stream.create':
      requireModel();
      createStream(msg.sid, msg.sr);
      return {};
    case 'stream.accept':
      await acceptSamples(msg.sid, msg.samples, msg.sr);
      return {};
    case 'stream.finish': {
      const r = await finishStream(msg.sid);
      streams.delete(msg.sid);
      return r;
    }
    case 'stream.partial':
      return currentResult(getStream(msg.sid));
    case 'stream.close':
      streams.delete(msg.sid);
      return {};
    default:
      throw new Error('פעולה לא מוכרת: ' + msg.type);
  }
}

function requireModel() {
  if (!M) throw new Error('המודל עוד לא נטען. קראו ל-MTASR.load() קודם');
}

function getStream(sid) {
  const st = streams.get(sid);
  if (!st) throw new Error('stream לא קיים: ' + sid);
  return st;
}

// ---------- טעינת מודל (עם מטמון Cache Storage: הורדה פעם אחת) ----------

async function getBytes(reqId, base, name, index, count) {
  const url = base + name;
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) return await hit.arrayBuffer();
  } catch (e) {
    cache = null; // אין Cache Storage: ממשיכים בלי מטמון
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('הורדת ' + name + ' נכשלה (' + resp.status + ')');
  const total = Number(resp.headers.get('content-length')) || 0;
  const reader = resp.body.getReader();
  const parts = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    self.postMessage({ type: 'progress', reqId, file: name, loaded, total, index, count });
  }
  const blob = new Blob(parts);
  if (cache) {
    try {
      await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } }));
    } catch (e) {
      // מכסת האחסון מלאה: עובדים בלי מטמון
    }
  }
  return await blob.arrayBuffer();
}

async function loadModel(reqId, modelBase) {
  const base = modelBase.endsWith('/') ? modelBase : modelBase + '/';
  const meta = JSON.parse(new TextDecoder().decode(await getBytes(reqId, base, 'model.json', 0, 4)));
  if (meta.format !== 'mtasr-model-v1') throw new Error('פורמט מודל לא נתמך: ' + meta.format);
  const tokensBytes = await getBytes(reqId, base, meta.files.tokens, 1, 4);
  const encBytes = await getBytes(reqId, base, meta.files.encoder, 2, 4);
  const decBytes = await getBytes(reqId, base, meta.files.decoder, 3, 4);
  const joiBytes = await getBytes(reqId, base, meta.files.joiner, 4, 4);
  for (const [key, bytes] of [['encoder', encBytes], ['decoder', decBytes], ['joiner', joiBytes], ['tokens', tokensBytes]]) {
    if (meta.sizes[key] !== bytes.byteLength) throw new Error('גודל הקובץ ' + key + ' לא תקין');
  }

  const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const enc = await ort.InferenceSession.create(new Uint8Array(encBytes), opts);
  const dec = await ort.InferenceSession.create(new Uint8Array(decBytes), opts);
  const joi = await ort.InferenceSession.create(new Uint8Array(joiBytes), opts);

  // ודא ששמות הקלט של ה-encoder תואמים למטא-דאטה
  const expectedIn = [meta.encoder_input].concat(meta.encoder_states.map((s) => s.name));
  if (enc.inputNames.length !== expectedIn.length || enc.inputNames.some((n, i) => n !== expectedIn[i])) {
    throw new Error('שמות הקלט של ה-encoder לא תואמים ל-model.json');
  }

  const symbols = [];
  for (const line of new TextDecoder().decode(tokensBytes).split('\n')) {
    const cut = line.lastIndexOf(' ');
    if (cut <= 0) continue;
    symbols[Number(line.slice(cut + 1))] = line.slice(0, cut);
  }
  M = { meta, enc, dec, joi, symbols };
  return { vocab: symbols.length, chunk: meta.chunk_size };
}

function initStates() {
  return M.meta.encoder_states.map((s) => {
    const size = s.shape.reduce((a, b) => a * b, 1);
    if (s.dtype === 'int64') return new ort.Tensor('int64', new BigInt64Array(size), s.shape);
    return new ort.Tensor('float32', new Float32Array(size), s.shape);
  });
}

// ---------- פענוח ----------

function createStream(sid, sr) {
  requireModel();
  const rate = sr || SAMPLE_RATE;
  streams.set(sid, {
    sr: rate,
    fb: new StreamingFbank(),
    rs: rate === SAMPLE_RATE ? null : new StreamResampler(rate, SAMPLE_RATE),
    states: initStates(),
    processed: 0, // פריימים שכבר הוזנו ל-encoder (גלובלי)
    frameOffset: 0, // מספר פריימי encoder שכבר עברו (לחישוב זמנים)
    tokens: [],
    times: [],
    probs: [],
    ctx: [-1, 0], // שני הטוקנים האחרונים לקלט הדקודר, כמו ב-sherpa
    decOut: null,
    inputSamples: 0,
    computeMs: 0,
  });
}

async function acceptSamples(sid, samples, sr) {
  const st = getStream(sid);
  const t0 = performance.now();
  const rate = sr || st.sr;
  if (rate !== st.sr) {
    // שינוי קצב דגימה באמצע: מאתחלים את המרת הקצב (נדיר; בדרך כלל הקצב קבוע לכל ההקלטה)
    st.sr = rate;
    st.rs = rate === SAMPLE_RATE ? null : new StreamResampler(rate, SAMPLE_RATE);
  }
  st.inputSamples += samples.length;
  const pcm = st.rs ? st.rs.process(samples) : samples;
  st.fb.accept(pcm);
  await decodeReady(st);
  st.computeMs += performance.now() - t0;
}

async function finishStream(sid) {
  const st = getStream(sid);
  const t0 = performance.now();
  if (st.rs) st.fb.accept(st.rs.flush());
  st.fb.accept(new Float32Array(Math.round(TAIL_SILENCE_SEC * SAMPLE_RATE)));
  st.fb.finish();
  await decodeReady(st);
  st.computeMs += performance.now() - t0;
  return currentResult(st);
}

async function decodeReady(st) {
  const chunk = M.meta.chunk_size;
  const shift = M.meta.chunk_shift;
  // כמו IsReady ב-sherpa: processed + chunk < פריימים זמינים
  while (st.processed + chunk < st.fb.numFrames()) {
    const x = st.fb.getFrames(st.processed, chunk);
    st.processed += shift;
    st.fb.trimFrames(st.processed);
    await runChunk(st, x, chunk);
  }
}

async function decoderOut(ctx) {
  const y = new ort.Tensor('int64', BigInt64Array.from([BigInt(ctx[0]), BigInt(ctx[1])]), [1, 2]);
  const out = await M.dec.run({ [M.meta.decoder_input]: y });
  return out[M.meta.decoder_output];
}

async function runChunk(st, x, chunk) {
  const feeds = { [M.meta.encoder_input]: new ort.Tensor('float32', x, [1, chunk, NUM_MEL]) };
  M.meta.encoder_states.forEach((s, i) => {
    feeds[s.name] = st.states[i];
  });
  const out = await M.enc.run(feeds);
  const encOut = out[M.meta.encoder_output];
  st.states = M.meta.encoder_states.map((s) => out['new_' + s.name]);

  const T = encOut.dims[1];
  const D = encOut.dims[2];
  const data = encOut.data;
  if (!st.decOut) st.decOut = await decoderOut(st.ctx);
  const [jIn1, jIn2] = M.meta.joiner_inputs;
  for (let t = 0; t < T; t++) {
    const e = new ort.Tensor('float32', data.subarray(t * D, (t + 1) * D), [1, D]);
    const jo = await M.joi.run({ [jIn1]: e, [jIn2]: st.decOut });
    const logit = jo[M.meta.joiner_output].data;
    let best = 0;
    let bestVal = -Infinity;
    for (let v = 0; v < M.meta.vocab_size; v++) {
      if (logit[v] > bestVal) {
        bestVal = logit[v];
        best = v;
      }
    }
    if (best !== M.meta.blank_id && best !== M.meta.unk_id) {
      st.tokens.push(best);
      st.times.push(t + st.frameOffset);
      st.probs.push(tokenProb(logit, best));
      st.ctx = [st.ctx[1], best];
      st.decOut = await decoderOut(st.ctx); // רק אחרי פלט שאינו blank, כמו ב-sherpa
    }
  }
  st.frameOffset += T;
}

function tokenProb(logit, y) {
  let m = -Infinity;
  for (let v = 0; v < logit.length; v++) if (logit[v] > m) m = logit[v];
  let sum = 0;
  for (let v = 0; v < logit.length; v++) sum += Math.exp(logit[v] - m);
  return Math.exp(logit[y] - m) / sum;
}

function currentResult(st) {
  const words = [];
  let cur = null;
  for (let i = 0; i < st.tokens.length; i++) {
    const sym = M.symbols[st.tokens[i]] || '';
    const start = st.times[i] * SECONDS_PER_ENCODER_FRAME;
    const end = start + SECONDS_PER_ENCODER_FRAME;
    const startsWord = sym.startsWith('\u2581'); // ▁ = תחילת מילה
    const piece = sym.replace(/\u2581/g, '');
    if (startsWord || cur === null) {
      if (cur && cur.w === '') {
        // סימן ▁ בודד: ממשיכים את המילה הנוכחית במקום לפתוח ריקה
        cur.w = piece;
        cur.end = end;
        cur.probs.push(st.probs[i]);
        continue;
      }
      if (cur) words.push(finishWord(cur));
      cur = { w: piece, start, end, probs: [st.probs[i]] };
    } else {
      cur.w += piece;
      cur.end = end;
      cur.probs.push(st.probs[i]);
    }
  }
  if (cur) words.push(finishWord(cur));
  const cleanWords = words.filter((w) => w.w !== '');
  return {
    text: cleanWords.map((w) => w.w).join(' '),
    words: cleanWords,
    audioSec: st.inputSamples / st.sr,
    computeMs: st.computeMs,
  };
}

function finishWord(cur) {
  const conf = cur.probs.reduce((a, b) => a + b, 0) / cur.probs.length;
  return { w: cur.w, start: round3(cur.start), end: round3(cur.end), conf: round3(conf) };
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}
