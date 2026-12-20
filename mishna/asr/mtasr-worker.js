// Worker של מנוע התמלול: מודל zipformer2 זורם (ivrit-ai, sherpa-onnx int8) על onnxruntime-web (WASM).
// פענוח חופשי: זהה ל-sherpa-onnx (chunk של 141 פריימים שמתקדם ב-128, greedy search, context של 2 טוקנים).
// אימות מול נוסח צפוי: שומרים את פלטי ה-encoder, ואז modified beam search עם הטיה (בונוס לטוקנים
// שממשיכים את הנוסח הצפוי בסדר, כמו ContextGraph של sherpa). כל הפעולות רצות בתור אחד (סדרתי).
import * as ort from './vendor/ort.wasm.min.mjs';
import { StreamingFbank, SAMPLE_RATE, NUM_MEL } from './fbank.js';
import { StreamResampler } from './resampler.js';

ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
ort.env.wasm.numThreads = 1; // GitHub Pages לא שולח COOP/COEP, אז בלי thread-ים
ort.env.wasm.proxy = false;

const CACHE_NAME = 'mtasr-model-v1';
const SECONDS_PER_ENCODER_FRAME = 0.04; // 10ms * 4 (subsampling)
const TAIL_SILENCE_SEC = 0.8; // כמו C:/phone-line/zip_transcribe.py
const UNK_ID = 2;
const BLANK_ID = 0;
const VOCAB = 1493;
// ברירות מחדל להטיה (נקבעות לפי המדידה ב-real-eval.py). בונוסים בנקודות לוגריתם טבעי.
// נבחר במדידה על 47 קטעים אמיתיים ו-169 טעויות סינתטיות (expected-eval.py): שווא ודאי 9.9% מול 11.5% בלי הטיה,
// ותפיסה ודאית זהה לבלי הטיה. bCont=2 הוריד שווא ל-9.5% אבל הוריד תפיסה של מחיקות (def+uns) מתחת ל-97%.
const DEFAULT_BIAS = { beam: 4, bCont: 1.0, bStart: 0.5 };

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
      const r = await finishStream(sid, msg.expected, msg.params);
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
      const r = await finishStream(msg.sid, msg.expected, msg.params);
      if (!msg.keep) streams.delete(msg.sid);
      return r;
    }
    case 'stream.rescore': {
      // הרצה חוזרת של ההטיה על פלטי ה-encoder השמורים (בלי להריץ את המודל שוב)
      const st = getStream(msg.sid);
      return { biased: await biasedResult(st, msg.expected, msg.params) };
    }
    case 'tokenize':
      requireModel();
      return { ids: expectedToTokens(msg.text) };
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

// onChunk (לא חובה): מקבל את אורך כל חתיכה במקום הודעת התקדמות נפרדת (משמש לחלקים במקביל).
async function getBytes(reqId, base, name, index, count, onChunk) {
  const url = base + name;
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (onChunk) onChunk(buf.byteLength);
      return buf;
    }
  } catch (e) {
    cache = null; // אין Cache Storage: ממשיכים בלי מטמון
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('הורדת ' + name + ' נכשלה (' + resp.status + ')');
  const reader = resp.body.getReader();
  const parts = [];
  let loaded = 0;
  const total = Number(resp.headers.get('content-length')) || 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    if (onChunk) onChunk(value.length);
    else self.postMessage({ type: 'progress', reqId, file: name, loaded, total, index, count });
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

// ה-encoder: אם ב-model.json יש encoderParts, מורידים את החלקים במקביל ומחברים אותם (אותם בייטים כמו הקובץ המקורי).
// אחרת: קובץ אחד כמו קודם. ההתקדמות מדווחת כסכום כל החלקים.
async function loadEncoder(reqId, base, meta, N) {
  const ep = meta.encoderParts;
  if (!ep) return getBytes(reqId, base, meta.files.encoder, 4, N);
  const names = [];
  for (let i = 0; i < ep.count; i++) names.push(ep.prefix + String(i).padStart(2, '0'));
  let done = 0;
  const onChunk = function (n) {
    done += n;
    self.postMessage({ type: 'progress', reqId, file: ep.prefix, loaded: done, total: ep.bytes, index: 4, count: N });
  };
  const chunks = await Promise.all(names.map((n) => getBytes(reqId, base, n, 4, N, onChunk)));
  const out = new Uint8Array(ep.bytes);
  let off = 0;
  for (const c of chunks) {
    out.set(new Uint8Array(c), off);
    off += c.byteLength;
  }
  if (off !== ep.bytes) throw new Error('גודל ה-encoder לא תקין');
  return out.buffer;
}

async function loadModel(reqId, modelBase) {
  const base = modelBase.endsWith('/') ? modelBase : modelBase + '/';
  // סדר ההורדה: קטנים קודם (tokens), כך שחסימה של הקובץ הזה נכשלת מיד ולא אחרי הורדת ה-encoder.
  // ה-encoder נטען בחלקים במקביל (מדידה: 7 חלקים במקביל ~3 פעמים מהר יותר מקובץ אחד).
  const N = 5; // מספר שלבי ההתקדמות: 0 model.json, 1 tokens, 2 decoder, 3 joiner, 4 encoder
  const meta = JSON.parse(new TextDecoder().decode(await getBytes(reqId, base, 'model.json', 0, N)));
  if (meta.format !== 'mtasr-model-v1') throw new Error('פורמט מודל לא נתמך: ' + meta.format);
  const tokensBytes = await getBytes(reqId, base, meta.files.tokens, 1, N);
  const decBytes = await getBytes(reqId, base, meta.files.decoder, 2, N);
  const joiBytes = await getBytes(reqId, base, meta.files.joiner, 3, N);
  const encBytes = await loadEncoder(reqId, base, meta, N);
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
  const idOf = new Map();
  symbols.forEach((s, i) => idOf.set(s, i));
  M = { meta, enc, dec, joi, symbols, idOf, pieceScores: meta.piece_scores || null };
  return { vocab: symbols.length, chunk: meta.chunk_size };
}

function initStates() {
  return M.meta.encoder_states.map((s) => {
    const size = s.shape.reduce((a, b) => a * b, 1);
    if (s.dtype === 'int64') return new ort.Tensor('int64', new BigInt64Array(size), s.shape);
    return new ort.Tensor('float32', new Float32Array(size), s.shape);
  });
}

// ---------- פירוק נוסח לטוקנים (BPE של sentencepiece, בדיוק לפי הציונים מ-model.json) ----------

// sentencepiece מסוג unigram: מחלקים את המחרוזת לפיסות שסכום ציוניהן (log-prob) מקסימלי (Viterbi).
// המחרוזת: ▁ לפני כל מילה, כמו בקידוד של sentencepiece. פיסה לא מוכרת = תו בודד עם עונש.
function spEncode(S) {
  const scores = M.pieceScores;
  const chars = Array.from(S);
  const N = chars.length;
  const MAXLEN = 24;
  let minScore = 0;
  for (const sc of scores) if (sc != null && sc < minScore) minScore = sc;
  const best = new Array(N + 1).fill(-Infinity);
  const back = new Array(N + 1).fill(null);
  best[0] = 0;
  for (let i = 0; i < N; i++) {
    if (best[i] === -Infinity) continue;
    for (let j = i + 1; j <= Math.min(N, i + MAXLEN); j++) {
      const id = M.idOf.get(chars.slice(i, j).join(''));
      if (id === undefined || scores[id] == null) continue;
      const sc = best[i] + scores[id];
      if (sc > best[j]) {
        best[j] = sc;
        back[j] = { from: i, id };
      }
    }
    const sc = best[i] + (minScore - 10);
    if (sc > best[i + 1]) {
      best[i + 1] = sc;
      back[i + 1] = { from: i, id: UNK_ID };
    }
  }
  const ids = [];
  for (let k = N; k > 0; ) {
    ids.push(back[k].id);
    k = back[k].from;
  }
  return ids.reverse();
}

/** נוסח → מערך טוקנים. מסירים ניקוד וסימני פיסוק, כל מילה מתחילה ב-▁. */
function expectedToTokens(text) {
  if (!M.pieceScores) throw new Error('המודל לא כולל ציוני פיסות (model.json ישן)');
  const clean = String(text || '').normalize('NFC').replace(/[\u0591-\u05C7]/g, '');
  const words = [];
  for (const raw of clean.split(/\s+/)) {
    const w = raw.replace(/[^\u05D0-\u05EAa-zA-Z0-9]/g, '');
    if (w) words.push(w);
  }
  if (!words.length) return [];
  return spEncode('\u2581' + words.join('\u2581'));
}

// ---------- פענוח חופשי (greedy) ----------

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
    encChunks: [], // פלטי encoder שמורים (לאימות מול נוסח): {data, T, D}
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

async function finishStream(sid, expected, params) {
  const st = getStream(sid);
  const t0 = performance.now();
  if (st.rs) st.fb.accept(st.rs.flush());
  st.fb.accept(new Float32Array(Math.round(TAIL_SILENCE_SEC * SAMPLE_RATE)));
  st.fb.finish();
  await decodeReady(st);
  st.computeMs += performance.now() - t0;
  const result = currentResult(st);
  if (expected != null) {
    result.biased = await biasedResult(st, expected, params);
  }
  return result;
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

// פלט הדקודר תלוי רק ב-context (שני טוקנים), ולכן נשמר במטמון גלובלי (נשאר בין קריאות ו-rescore)
const DEC_CACHE = new Map();
const DEC_CACHE_MAX = 4000;

async function decoderOut(ctx) {
  const key = ctx[0] + ',' + ctx[1];
  const hit = DEC_CACHE.get(key);
  if (hit) return hit;
  const y = new ort.Tensor('int64', BigInt64Array.from([BigInt(ctx[0]), BigInt(ctx[1])]), [1, 2]);
  const out = await M.dec.run({ [M.meta.decoder_input]: y });
  const data = Float32Array.from(out[M.meta.decoder_output].data);
  if (DEC_CACHE.size >= DEC_CACHE_MAX) DEC_CACHE.clear();
  DEC_CACHE.set(key, data);
  return data;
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
  st.encChunks.push({ data: Float32Array.from(data), T, D, offset: st.frameOffset });
  if (!st.decOut) st.decOut = await decoderOut(st.ctx);
  const [jIn1, jIn2] = M.meta.joiner_inputs;
  const decT = () => new ort.Tensor('float32', st.decOut, [1, 512]);
  for (let t = 0; t < T; t++) {
    const e = new ort.Tensor('float32', data.subarray(t * D, (t + 1) * D), [1, D]);
    const jo = await M.joi.run({ [jIn1]: e, [jIn2]: decT() });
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
  const words = buildWords(st.tokens, st.times, st.probs);
  return {
    text: words.map((w) => w.w).join(' '),
    words,
    audioSec: st.inputSamples / st.sr,
    computeMs: st.computeMs,
  };
}

/** טוקנים + זמנים (מסגרות encoder) + הסתברויות → מילים עם זמן התחלה/סוף וביטחון. */
function buildWords(tokens, times, probs) {
  const words = [];
  let cur = null;
  for (let i = 0; i < tokens.length; i++) {
    const sym = M.symbols[tokens[i]] || '';
    const start = times[i] * SECONDS_PER_ENCODER_FRAME;
    const end = start + SECONDS_PER_ENCODER_FRAME;
    const startsWord = sym.startsWith('\u2581'); // ▁ = תחילת מילה
    const piece = sym.replace(/\u2581/g, '');
    if (startsWord || cur === null) {
      if (cur && cur.w === '') {
        // סימן ▁ בודד: ממשיכים את המילה הנוכחית במקום לפתוח ריקה
        cur.w = piece;
        cur.end = end;
        cur.probs.push(probs[i]);
        continue;
      }
      if (cur) words.push(finishWord(cur));
      cur = { w: piece, start, end, probs: [probs[i]] };
    } else {
      cur.w += piece;
      cur.end = end;
      cur.probs.push(probs[i]);
    }
  }
  if (cur) words.push(finishWord(cur));
  return words.filter((w) => w.w !== '');
}

function finishWord(cur) {
  const conf = cur.probs.reduce((a, b) => a + b, 0) / cur.probs.length;
  return { w: cur.w, start: round3(cur.start), end: round3(cur.end), conf: round3(conf) };
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

// ---------- אימות מול נוסח צפוי: modified beam search עם הטיה ----------

/**
 * הטיה (context biasing, בסגנון ContextGraph של sherpa, בלי Aho-Corasick):
 * מעקב אחרי "מצביעים" לתוך הנוסח: מצביע p פירושו שהטוקן הבא הצפוי הוא E[p].
 * טוקן שממשיך מצביע קיים מקבל bCont. טוקן שפותח מילה בנוסח (▁) מקבל bStart.
 * הבונוס נכנס לציון החיפוש בלבד. ההסתברות שנשמרת לכל מילה היא הגולמית (בלי בונוס),
 * כדי שמילה שהאקוסטיקה לא תומכת בה לא תיראה ודאית.
 */
function biasTables(E) {
  const startPos = new Map(); // מזהה טוקן → מיקומים בנוסח שבהם הוא פותח מילה
  const contIds = new Set();
  E.forEach((id, p) => {
    contIds.add(id);
    if (M.symbols[id] && M.symbols[id].startsWith('\u2581')) {
      if (!startPos.has(id)) startPos.set(id, []);
      startPos.get(id).push(p);
    }
  });
  return { startPos, contIds };
}

// מפת בונוסים להיפותזה אחת: טוקן שממשיך מצביע → bCont, טוקן שפותח מילה בנוסח → bStart
function bonusMap(h, E, tables, params) {
  const m = new Map();
  for (const p of h.ptrs) if (p < E.length) m.set(E[p], params.bCont);
  for (const id of tables.startPos.keys()) if (!m.has(id)) m.set(id, params.bStart);
  return m;
}

function nextPtrs(h, E, tables, y) {
  const out = new Set();
  for (const p of h.ptrs) if (p < E.length && E[p] === y) out.add(p + 1);
  const starts = tables.startPos.get(y);
  if (starts) for (const s of starts) out.add(s + 1);
  return Array.from(out).slice(-16); // מגבילים את מספר המצביעים
}

async function biasedResult(st, expected, params) {
  const p = Object.assign({}, DEFAULT_BIAS, params || {});
  const E = expectedToTokens(expected);
  const t0 = performance.now();
  const best = await modifiedBeamBiased(st, E, p);
  const stats = best.stats;
  const words = buildWords(best.tokens, best.times, best.probs);
  return {
    expectedTokens: E.length,
    biasedText: words.map((w) => w.w).join(' '),
    biasedWords: words,
    biasMs: performance.now() - t0,
    stats,
    params: p,
  };
}

async function modifiedBeamBiased(st, E, p) {
  const tables = biasTables(E);
  const stats = { joint: 0, jointMs: 0, dec: 0, decMs: 0 };
  const V = M.meta.vocab_size;
  const beam = Math.max(1, p.beam | 0);
  const [jIn1, jIn2] = M.meta.joiner_inputs;
  // מצב התחלה: ctx [-1,0] כמו ב-sherpa
  const dec0 = await decoderOut([-1, 0]);
  let hyps = [{ ctx: [-1, 0], tokens: [], times: [], probs: [], score: 0, ptrs: [], dec: dec0, key: '' }];
  let frames = 0;
  for (const ch of st.encChunks) {
    for (let t = 0; t < ch.T; t++) {
      const frame = ch.data.subarray(t * ch.D, (t + 1) * ch.D);
      const gt = ch.offset + t;
      const n = hyps.length;
      const encBatch = new Float32Array(n * ch.D);
      const decBatch = new Float32Array(n * ch.D);
      for (let i = 0; i < n; i++) {
        encBatch.set(frame, i * ch.D);
        decBatch.set(hyps[i].dec, i * ch.D);
      }
      const tj = performance.now();
      const jo = await M.joi.run({
        [jIn1]: new ort.Tensor('float32', encBatch, [n, ch.D]),
        [jIn2]: new ort.Tensor('float32', decBatch, [n, ch.D]),
      });
      stats.joint++;
      stats.jointMs += performance.now() - tj;
      const logits = jo[M.meta.joiner_output].data;
      const cands = [];
      for (let hi = 0; hi < n; hi++) {
        const h = hyps[hi];
        const row = logits.subarray(hi * V, (hi + 1) * V);
        let m = -Infinity;
        for (let v = 0; v < V; v++) if (row[v] > m) m = row[v];
        let s = 0;
        for (let v = 0; v < V; v++) s += Math.exp(row[v] - m);
        const lse = m + Math.log(s);
        const lp0 = row[BLANK_ID] - lse;
        cands.push({ src: hi, y: BLANK_ID, score: h.score + lp0, raw: lp0, ptrs: h.ptrs, key: h.key });
        // K המועמדים הטובים ביותר לפי ציון (לוגריתם + בונוס); blank ו-unk לא נבחרים
        const top = [];
        const bm = bonusMap(h, E, tables, p);
        for (let v = 0; v < V; v++) {
          if (v === BLANK_ID || v === UNK_ID) continue;
          const lp = row[v] - lse;
          const sc = lp + (bm.get(v) || 0);
          if (top.length < beam) {
            top.push({ v, sc, lp });
            top.sort((a, b) => b.sc - a.sc);
          } else if (sc > top[top.length - 1].sc) {
            top[top.length - 1] = { v, sc, lp };
            top.sort((a, b) => b.sc - a.sc);
          }
        }
        for (const c of top) {
          cands.push({
            src: hi,
            y: c.v,
            score: h.score + c.sc,
            raw: c.lp,
            ptrs: nextPtrs(h, E, tables, c.v),
            key: h.key + ',' + c.v,
          });
        }
      }
      // איחוד מועמדים זהים (אותו רצף טוקנים) ושמירת ה-beam הטוב ביותר
      cands.sort((a, b) => b.score - a.score);
      const seen = new Set();
      const kept = [];
      for (const c of cands) {
        if (seen.has(c.key)) continue;
        seen.add(c.key);
        kept.push(c);
        if (kept.length >= beam) break;
      }
      // דקודר לכל היפותזה חדשה שהוסיפה טוקן (עם מטמון לפי context באותו צעד)
      const decCache = new Map();
      const next = [];
      for (const c of kept) {
        const h = hyps[c.src];
        if (c.y === BLANK_ID) {
          next.push({ ctx: h.ctx, tokens: h.tokens, times: h.times, probs: h.probs, score: c.score, ptrs: c.ptrs, dec: h.dec, key: c.key });
          continue;
        }
        const ctx = [h.ctx[1], c.y];
        const ck = ctx.join(',');
        if (!decCache.has(ck)) {
          const td = performance.now();
          const was = DEC_CACHE.has(ck);
          decCache.set(ck, await decoderOut(ctx));
          if (!was) { stats.dec++; stats.decMs += performance.now() - td; }
        }
        next.push({
          ctx,
          tokens: h.tokens.concat([c.y]),
          times: h.times.concat([gt]),
          probs: h.probs.concat([Math.exp(c.raw)]),
          score: c.score,
          ptrs: c.ptrs,
          dec: decCache.get(ck),
          key: c.key,
        });
      }
      hyps = next;
      frames++;
    }
  }
  let best = hyps[0];
  for (const h of hyps) if (h.score > best.score) best = h;
  return { tokens: best.tokens, times: best.times, probs: best.probs, frames, stats };
}
