// yeshivish-eval.js: כלי מדידה להשוואת הגייה ישיבתית. node בלבד, בלי דפדפן, תוצאה תוך דקה. לא נכנס ל-CI.
//   node mishna/tests/yeshivish-eval.js --segments <jsonl> --code <תיקיית mishna> --out <json> [--per-type 400] [--seed 1234] [--details]
// מריץ את diffTexts האמיתי (mishna-core.js שבתיקיית --code) על ref ועל words של כל קטע.
//   --code מאפשר להשוות קוד ישן לחדש: ייצוא של HEAD לתיקייה: git show HEAD:mishna/mishna-core.js (וכן pron, pron-data).
// מה נמדד:
//   (א) לכל קורא: מילים, אחוז מילים שנקראו נכון (ההנחה) וסומנו טעות ודאית (wrong+miss), בנפרד "לא ברור" (unsure), ובנפרד extra.
//       ההנחה "הקורא קרא נכון כל מילה בקטע" אינה מושלמת (היישור עצמו קבע את הקטעים, והמנוע טועה). לא מתוקנת ידנית.
//   (ב) טעויות מוכנסות, זרע קבוע, לפחות --per-type (ברירת מחדל 400) לכל סוג: דילוג, הוספה, החלפה רחוקה, החלפה קרובה
//       (מילה אמיתית אחרת מלקסיקון המשניות במרחק 1 עד 2 אותיות), היפוך משמעות. הוספת הטעות נעשית על הקריאה האמיתית.
//       "נתפסה" רק אם הסימון הוא על המילה הנכונה (ei) ולא היה שם סימון גם בלי הטעות. מדווחים "ודאי" וגם "ודאי או לא ברור".
// ההכנסות נקבעות רק לפי הקטעים, הלקסיקון והזרע: זהות לקוד ישן ולחדש. המיפוי למילה בקריאה נעשה ביישור עצמאי של הכלי
// (שקילות צלילית), לא ביישור של הקוד הנבדק. מקומות שאי אפשר למפות בביטחון לא משמשים להכנסה (נספרים כ-unmapped).
'use strict';
const fs = require('fs');
const path = require('path');

// ---------- ארגומנטים ----------
const argv = process.argv.slice(2);
function arg(name, dflt) { const i = argv.indexOf('--' + name); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt; }
const flag = (name) => argv.indexOf('--' + name) >= 0;
const SEGMENTS = arg('segments');
const CODE = arg('code', path.join(__dirname, '..'));
const OUT = arg('out');
const PER_TYPE = parseInt(arg('per-type', '400'), 10);
const SEED = parseInt(arg('seed', '1234'), 10);
const DETAILS = flag('details');
const DUMP = arg('dump-flags');   // כתיבת כל התוצאה לכל קטע (לאימות אקוסטי בפייתון). רק לקבוצת הבנייה
const TEXT_DIRS = (arg('texts', 'H:/mishna-baalpe/texts,D:/_moved_from_C/projects/mishna-yomit/sources')).split(',');
const CONF_THR = arg('conf') != null ? parseFloat(arg('conf')) : undefined;   // ברירת מחדל: הסף של הקוד
if (!SEGMENTS || !OUT) { console.error('שימוש: node yeshivish-eval.js --segments <jsonl> --code <תיקיית mishna> --out <json>'); process.exit(2); }

const MT = require(path.resolve(CODE, 'mishna-core.js'));

// ---------- נרמול ----------
const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
function norm(raw) {
  return String(raw).normalize('NFC').replace(/־/g, ' ').replace(/[\u0591-\u05C7]/g, '').replace(/[׳״'"`’‘“”]/g, '')
    .replace(/[^\u05D0-\u05EA]/g, '').replace(/[ךםןףץ]/g, (c) => FIN[c]);
}
function skel(s) { return s.replace(/[וי]/g, ''); }
// קיפול צלילי לצורך מיפוי בלבד (לא קשור לכללי הקוד הנבדק)
const FOLD = {}; ['שסתטצ:S', 'אעה:A', 'חכק:K', 'וב:V', 'מנ:M'].forEach((g) => { const [ls, k] = g.split(':'); for (const c of ls) FOLD[c] = k; });
function fold(s) { return s.split('').map((c) => FOLD[c] || c).join(''); }
function lev(a, b) {
  const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
  let prev = new Array(m + 1); for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[m];
}

// ---------- מחולל אקראי עם זרע ----------
let S = SEED >>> 0;
function rnd() { S = (Math.imul(S, 1664525) + 1013904223) >>> 0; return S / 4294967296; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- לקסיקון ----------
function walkFiles(dir, out, depth) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 3 && !/^(raw|cal)/.test(e.name)) walkFiles(p, out, depth + 1); } else out.push(p);
  }
}
function flatten(x, acc) { if (typeof x === 'string') acc.push(x); else if (Array.isArray(x)) x.forEach((y) => flatten(y, acc)); return acc; }
function buildLexicon() {
  const words = new Map();
  const add = (t) => String(t).replace(/<[^>]*>/g, ' ').split(/\s+/).forEach((w) => { const n = norm(w); if (n.length >= 2) words.set(n, (words.get(n) || 0) + 1); });
  for (const d of TEXT_DIRS) {
    const files = []; walkFiles(d, files, 0);
    for (const f of files) {
      try {
        if (/mishnah_plain\.txt$/.test(f)) add(fs.readFileSync(f, 'utf8').replace(/^\s*\d+\.\s*/gm, ''));
        else if (/^[A-Za-z_]+_\d+\.json$/.test(path.basename(f))) flatten(JSON.parse(fs.readFileSync(f, 'utf8')).he, []).forEach(add);
      } catch (e) { /* קובץ שלא נקרא: מדלגים */ }
    }
  }
  return words;
}
const LEX = buildLexicon();
const LEX_LIST = [...LEX.keys()].sort();   // סדר יציב לפי אלפבית, בלי תלות בסדר הקבצים
const NEAR_CACHE = new Map();
function nearWords(e) {
  if (NEAR_CACHE.has(e)) return NEAR_CACHE.get(e);
  const out = [];
  for (const w of LEX_LIST) {
    if (w === e || Math.abs(w.length - e.length) > 2) continue;
    const d = lev(e, w);
    if (d >= 1 && d <= 2 && skel(w) !== skel(e)) out.push(w);   // לא כתיב מלא/חסר: זה לא טעות
  }
  NEAR_CACHE.set(e, out);
  return out;
}
function farWord(e) {
  for (let k = 0; k < 50; k++) { const w = pick(LEX_LIST); if (w.length >= 3 && lev(e, w) >= 3 && Math.abs(skel(w).length - skel(e).length) >= 0) return w; }
  return 'שלוש';
}

// זוגות היפוך משמעות שהכלי קובע בעצמו (לא נלקחים מקוד הנבדק): שני הכיוונים
const REV_PAIRS = [
  ['חייב', 'פטור'], ['חייבים', 'פטורים'], ['חייבת', 'פטורה'], ['טמא', 'טהור'], ['טמאה', 'טהורה'], ['טמאים', 'טהורים'], ['אסור', 'מותר'], ['אסורה', 'מותרת'],
  ['כשר', 'פסול'], ['כשרה', 'פסולה'], ['יש', 'אין'], ['מטמא', 'מטהר'], ['הוא', 'היא'], ['זכר', 'נקבה'], ['לפנים', 'לאחר'], ['עולה', 'יורד'],
  ['לא', 'כן'], ['מוסיף', 'גורע'], ['קודם', 'אחר'], ['גדול', 'קטן'], ['גדולה', 'קטנה'], ['רבה', 'מעטה'], ['מחייב', 'פוטר'], ['מתיר', 'אוסר'],
  ['בית שמאי', 'בית הלל'], ['עד', 'מן'], ['על', 'תחת'], ['בין', 'עד'], ['מקדימין', 'מאחרין'], ['לעולם', 'לעולם לא'], ['יאכל', 'לא יאכל'],
  ['יצא', 'לא יצא'], ['נאסר', 'הותר'], ['עשר', 'שתים'], ['אחד', 'שנים'], ['שנים', 'שלשה'], ['ראשון', 'שני'], ['שני', 'שלישי'], ['חמישי', 'שישי'],
  ['יום', 'לילה'], ['שבת', 'חול'], ['בשבת', 'בחול'], ['רבי מאיר', 'רבי יהודה'], ['טהרה', 'טומאה'], ['כל', 'אין']
].filter((p) => !/\s/.test(p[0]) && !/\s/.test(p[1])).map((p) => [norm(p[0]), norm(p[1])]).filter((p) => p[0] && p[1] && p[0] !== p[1]);
const REV = {};
REV_PAIRS.forEach(([a, b]) => { (REV[a] = REV[a] || []).push(b); (REV[b] = REV[b] || []).push(a); });
// הערה: זוגות עם רווח (בית שמאי) לא ישמשו, כי מילה אחת בלבד מוחלפת. סינון:
Object.keys(REV).forEach((k) => { REV[k] = REV[k].filter((x) => !/\s/.test(x)); if (!REV[k].length || /\s/.test(k)) delete REV[k]; });

// ---------- קריאת קטעים ----------
function loadSegments(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((s, i) => {
    let words = s.words;
    if (!Array.isArray(words)) words = String(s.hyp_raw || '').split(/\s+/).filter(Boolean).map((w) => ({ w: w }));
    return { reader: String(s.reader || 'unknown'), file: String(s.file || ''), id: (s.reader || '') + '#' + i, ref: String(s.ref || ''), words: words.map((x) => ({ w: x.w, start: x.start, end: x.end, conf: x.conf })) };
  });
}

// ---------- הרצת diff ----------
function diffOf(ref, words) {
  const opts = { words: words, debugTokens: !!DUMP };
  if (CONF_THR != null) opts.confThreshold = CONF_THR;
  return MT.diffTexts(ref, '', opts);
}
const refToks = (ref) => ref.normalize('NFC').replace(/־/g, ' ').split(/\s+/).map((r) => ({ raw: r, n: norm(r) })).filter((t) => t.n);

// ---------- יישור עצמאי של הכלי: מילת נוסח → מילה בקריאה ----------
function mapSlots(expN, gotN) {
  const n = expN.length, m = gotN.length, INF = 1e9;
  const cost = (i, j) => { const a = fold(expN[i]), b = fold(gotN[j]); return Math.min(1, lev(a, b) / Math.max(2, a.length)) * 1.6; };
  const d = []; for (let i = 0; i <= n; i++) { d.push(new Array(m + 1).fill(INF)); }
  d[0][0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (i < n && j < m) d[i + 1][j + 1] = Math.min(d[i + 1][j + 1], d[i][j] + cost(i, j));
    if (i < n) d[i + 1][j] = Math.min(d[i + 1][j], d[i][j] + 1);
    if (j < m) d[i][j + 1] = Math.min(d[i][j + 1], d[i][j] + 1);
  }
  const map = new Array(n).fill(-1);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(d[i][j] - (d[i - 1][j - 1] + cost(i - 1, j - 1))) < 1e-9) { map[i - 1] = j - 1; i--; j--; }
    else if (i > 0 && Math.abs(d[i][j] - (d[i - 1][j] + 1)) < 1e-9) i--;
    else j--;
  }
  // רק התאמות בטוחות: מרחק מקופל לכל היותר 1, ולא במילה קצרה מדי
  return map.map((g, k) => (g >= 0 && expN[k].length >= 3 && lev(fold(expN[k]), fold(gotN[g])) <= 1 && gotN[g].length >= 2 ? g : -1));
}

// ---------- מדידה ----------
function kindsByEi(res) { const m = {}; res.display.forEach((d) => { if (d.ei != null && d.k !== 'ok') m[d.ei] = d.k; else if (d.ei != null) m[d.ei] = 'ok'; }); return m; }
const countKind = (res, k) => res.display.filter((d) => d.k === k).length;

const TYPES = ['skip', 'add', 'sub_far', 'sub_near', 'reverse'];
// סוג נוסף, מדווח בנפרד ולא בממוצע הראשי: מילה אמיתית שהיא וריאנט צלילי של הצפויה (ת/ס/ש/ט, א/ע/ה, ח/כ/ק, ב/ו). זו הסכנה של כללי ההגייה.
const EXTRA_TYPES = ['sub_sound'];
const ALL_TYPES = TYPES.concat(EXTRA_TYPES);
const SOUND_CACHE = new Map();
function soundWords(e) {
  if (SOUND_CACHE.has(e)) return SOUND_CACHE.get(e);
  const fe = fold(e), out = [];
  for (const w of LEX_LIST) if (w !== e && w.length === e.length && fold(w) === fe && skel(w) !== skel(e)) out.push(w);
  SOUND_CACHE.set(e, out);
  return out;
}

function main() {
  const segs = loadSegments(SEGMENTS);
  const readers = {};
  const R = (r) => (readers[r] = readers[r] || { segments: 0, words: 0, wrong: 0, miss: 0, unsure: 0, extra: 0, ok: 0, pron_ok: 0, why: {}, flagged: [] });

  // (א) מדידה על הקריאה האמיתית
  const prep = [];
  const dumpRows = [];
  for (const s of segs) {
    const exp = refToks(s.ref);
    const gotN = s.words.map((w) => norm(w.w)).filter(Boolean);
    const res = diffOf(s.ref, s.words);
    if (DUMP) dumpRows.push({ id: s.id, reader: s.reader, file: s.file, ref: s.ref, refTokens: exp.map((t) => t.raw), got: res.gotTokens, display: res.display.map((d) => ({ k: d.k, ei: d.ei, gi: d.gi, text: d.text, got: d.got, pron: d.pron, why: d.why, conf: d.conf })) });
    const r = R(s.reader);
    r.segments++; r.words += exp.length;
    for (const d of res.display) {
      if (d.k === 'wrong') { r.wrong++; if (DETAILS) r.flagged.push({ k: 'wrong', file: s.file, ref: d.text, got: d.got }); }
      else if (d.k === 'miss') { r.miss++; if (DETAILS) r.flagged.push({ k: 'miss', file: s.file, ref: d.text }); }
      else if (d.k === 'unsure') { r.unsure++; if (DETAILS) r.flagged.push({ k: 'unsure', file: s.file, ref: d.text, got: d.got, conf: d.conf }); }
      else if (d.k === 'extra') { r.extra++; if (DETAILS) r.flagged.push({ k: 'extra', file: s.file, got: d.text }); }
      else if (d.k === 'ok') { r.ok++; if (d.pron) { r.pron_ok++; const w = d.why || '(ללא סיבה)'; r.why[w] = (r.why[w] || 0) + 1; } }
    }
    const kinds = kindsByEi(res);
    const slotMap = mapSlots(exp.map((t) => t.n), s.words.map((w) => norm(w.w)));
    prep.push({ s, exp, base: res, kinds, extraTexts: res.display.filter((d) => d.k === 'extra').map((d) => d.text), slotMap });
  }

  // (ב) טעויות מוכנסות
  const sites = [];   // כל מקום אפשרי להכנסה
  prep.forEach((p, pi) => {
    p.slotMap.forEach((g, ei) => { if (g >= 0 && p.s.words[g] && norm(p.s.words[g].w)) sites.push({ pi, ei, g }); });
  });
  const totalSlots = prep.reduce((a, p) => a + p.exp.length, 0);
  const trials = [];
  const counts = {}; ALL_TYPES.forEach((t) => (counts[t] = 0));
  const distinct = {}; ALL_TYPES.forEach((t) => (distinct[t] = new Set()));
  const stuck = {};
  function addTrial(type, site, word) { trials.push({ type, site, word }); counts[type]++; distinct[type].add(site.pi + ':' + site.ei + ':' + (word || '')); }
  // סיבובים עד שכל סוג מגיע ליעד (או שאין עוד מקומות מתאימים)
  for (const type of ALL_TYPES) {
    let guard = 0;
    while (counts[type] < PER_TYPE && guard++ < 200) {
      const order = shuffle(sites.slice());
      let progressed = false;
      for (const site of order) {
        if (counts[type] >= PER_TYPE) break;
        const p = prep[site.pi]; const e = p.exp[site.ei].n;
        if (type === 'skip') addTrial(type, site, '');
        else if (type === 'add') { const w = pick(LEX_LIST); if (w !== e && w !== (p.exp[site.ei + 1] || {}).n) addTrial(type, site, w); else continue; }
        else if (type === 'sub_far') addTrial(type, site, farWord(e));
        else if (type === 'sub_near') { const c = nearWords(e); if (!c.length) continue; addTrial(type, site, pick(c)); }
        else if (type === 'sub_sound') { const c = soundWords(e); if (!c.length) continue; addTrial(type, site, pick(c)); }
        else if (type === 'reverse') { const c = REV[e]; if (!c) continue; addTrial(type, site, pick(c)); }
        progressed = true;
      }
      if (!progressed) break;
    }
    if (counts[type] < PER_TYPE) stuck[type] = counts[type];
  }

  const inj = {};
  ALL_TYPES.forEach((t) => (inj[t] = { trials: 0, distinct_sites: distinct[t].size, certain: 0, certain_or_unsure: 0, prior_flagged: 0, not_caught_reason: {} }));
  const nearInfo = { trials: 0, certain: 0, certain_or_unsure: 0, explained_by_sound: 0, explained_by_sound_missed: 0 };
  const missedExamples = [];
  for (const t of trials) {
    const p = prep[t.site.pi]; const s = p.s; const ei = t.site.ei; const g = t.site.g;
    let words = s.words.map((w) => ({ w: w.w, start: w.start, end: w.end, conf: w.conf }));
    const origConf = words[g].conf;
    let insertedRaw = null;
    if (t.type === 'skip') words.splice(g, 1);
    else if (t.type === 'add') { words.splice(g + 1, 0, { w: t.word, conf: origConf }); insertedRaw = t.word; }
    else words[g] = { w: t.word, start: words[g].start, end: words[g].end, conf: origConf };
    const res = diffOf(s.ref, words);
    const k = kindsByEi(res)[ei];
    const base = p.kinds[ei];
    const I = inj[t.type]; I.trials++;
    let cert = false, unsure = false;
    if (t.type === 'add') {
      const before = p.extraTexts.filter((x) => norm(x) === norm(insertedRaw)).length;
      const after = res.display.filter((d) => d.k === 'extra' && norm(d.text) === norm(insertedRaw)).length;
      cert = after > before; unsure = false;
    } else if (t.type === 'skip') {
      const priorCertS = base === 'wrong' || base === 'miss';
      cert = (k === 'miss' || k === 'wrong') && !priorCertS;
      unsure = k === 'unsure' && !priorCertS && base !== 'unsure';
    } else {
      const priorCert = base === 'wrong' || base === 'miss';
      const priorAny = priorCert || base === 'unsure';
      cert = (k === 'wrong' || k === 'miss') && !priorCert;
      unsure = k === 'unsure' && !priorAny;
      if (priorAny) I.prior_flagged++;
    }
    if (!(cert || unsure)) {
      const why = (base === 'wrong' || base === 'miss') ? 'כבר מסומן בלי הטעות' : (k === undefined ? 'אין סימון על המילה (יישור אחר)' : (k === 'ok' ? 'המילה התקבלה כנכונה' : 'סימון אחר: ' + k));
      I.not_caught_reason[why] = (I.not_caught_reason[why] || 0) + 1;
    }
    if (cert) I.certain++;
    if (cert || unsure) I.certain_or_unsure++;
    if (t.type === 'sub_near') {
      nearInfo.trials++; if (cert) nearInfo.certain++; if (cert || unsure) nearInfo.certain_or_unsure++;
      // האם המילה שהוכנסה היא הגייה צלילית אפשרית של המילה הצפויה (ת/ס/ש/ט, ח/כ/ק...)? נתון בלבד, לא משנה את הספירה
      if (fold(t.word) === fold(p.exp[ei].n)) { nearInfo.explained_by_sound++; if (!(cert || unsure)) nearInfo.explained_by_sound_missed++; }
    }
    if (DETAILS && !(cert || unsure) && missedExamples.length < 400) missedExamples.push({ type: t.type, ref: p.exp[ei].raw, said: t.word || null, file: s.file });
  }
  ALL_TYPES.forEach((t) => {
    const I = inj[t];
    const pf = (I.not_caught_reason['כבר מסומן בלי הטעות'] || 0);
    I.trials_without_prior_flag = I.trials - pf;
    I.certain_pct_without_prior_flag = I.trials - pf ? +(100 * I.certain / (I.trials - pf)).toFixed(1) : null;   // נתון נלווה: תפיסה בלי להעניש על סימוני שווא שהיו שם קודם
    I.certain_pct = I.trials ? +(100 * I.certain / I.trials).toFixed(1) : null;
    I.certain_or_unsure_pct = I.trials ? +(100 * I.certain_or_unsure / I.trials).toFixed(1) : null;
  });
  const sum = (f) => TYPES.reduce((a, t) => a + f(inj[t]), 0);
  const overall = { trials: sum((x) => x.trials), certain: sum((x) => x.certain), certain_or_unsure: sum((x) => x.certain_or_unsure) };
  overall.certain_pct = +(100 * overall.certain / Math.max(1, overall.trials)).toFixed(1);
  overall.certain_or_unsure_pct = +(100 * overall.certain_or_unsure / Math.max(1, overall.trials)).toFixed(1);
  // ממוצע לפי סוג (כל סוג במשקל שווה), כדי שהסוגים לא יוטו לפי מספר החזרות
  const avgCert = TYPES.reduce((a, t) => a + (inj[t].certain_pct || 0), 0) / TYPES.length;
  const avgAny = TYPES.reduce((a, t) => a + (inj[t].certain_or_unsure_pct || 0), 0) / TYPES.length;
  overall.mean_by_type_certain_pct = +avgCert.toFixed(1);
  overall.mean_by_type_certain_or_unsure_pct = +avgAny.toFixed(1);

  // (א) סיכום לפי קורא ובסך הכול
  const readerOut = {}; let tot = { segments: 0, words: 0, wrong: 0, miss: 0, unsure: 0, extra: 0, pron_ok: 0 };
  Object.keys(readers).sort().forEach((k) => {
    const r = readers[k];
    readerOut[k] = {
      segments: r.segments, words: r.words, wrong: r.wrong, miss: r.miss, unsure: r.unsure, extra: r.extra, pron_ok: r.pron_ok,
      false_certain_pct: +(100 * (r.wrong + r.miss) / Math.max(1, r.words)).toFixed(2),
      unsure_pct: +(100 * r.unsure / Math.max(1, r.words)).toFixed(2),
      extra_pct: +(100 * r.extra / Math.max(1, r.words)).toFixed(2),
      accepted_by_pronunciation_why: r.why
    };
    if (DETAILS) readerOut[k].flagged = r.flagged;
    Object.keys(tot).forEach((x) => { if (x in r) tot[x] += r[x]; });
  });
  tot.false_certain_pct = +(100 * (tot.wrong + tot.miss) / Math.max(1, tot.words)).toFixed(2);
  tot.unsure_pct = +(100 * tot.unsure / Math.max(1, tot.words)).toFixed(2);
  tot.extra_pct = +(100 * tot.extra / Math.max(1, tot.words)).toFixed(2);

  const out = {
    code: path.resolve(CODE), segments: path.resolve(SEGMENTS), seed: SEED, per_type_target: PER_TYPE,
    lexicon_words: LEX_LIST.length, mappable_sites: sites.length, total_ref_words: totalSlots, unmapped_ref_words: totalSlots - sites.length,
    types_below_target: stuck,
    note: 'ההנחה שהקורא קרא נכון כל מילה בקטע אינה מושלמת ולא תוקנה ידנית. ב"הכנסה", conf של המילה המוכנסת = conf של המילה שהוחלפה.',
    readers: readerOut, all_readers: tot, injected: inj, injected_overall: overall, sub_near_detail: nearInfo
  };
  if (DETAILS) out.missed_examples = missedExamples;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');
  if (DUMP) fs.writeFileSync(DUMP, dumpRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // סיכום לטרמינל (בלי תוכן מילים)
  console.log('code=' + out.code);
  console.log('lexicon=' + out.lexicon_words + ' sites=' + out.mappable_sites + '/' + out.total_ref_words);
  Object.keys(readerOut).forEach((k) => { const r = readerOut[k]; console.log(k + ': words=' + r.words + ' false_certain=' + r.false_certain_pct + '% (wrong ' + r.wrong + ' miss ' + r.miss + ') unsure=' + r.unsure_pct + '% extra=' + r.extra + ' (' + r.extra_pct + '%)'); });
  console.log('ALL: words=' + tot.words + ' false_certain=' + tot.false_certain_pct + '% unsure=' + tot.unsure_pct + '% extra=' + tot.extra_pct + '%');
  ALL_TYPES.forEach((t) => { const I = inj[t]; console.log('  not-caught ' + t + ': ' + JSON.stringify(I.not_caught_reason)); });
  ALL_TYPES.forEach((t) => { const I = inj[t]; console.log('inject ' + t + ': n=' + I.trials + ' (sites ' + I.distinct_sites + ') certain=' + I.certain_pct + '% certain_or_unsure=' + I.certain_or_unsure_pct + '%'); });
  console.log('inject MEAN by type: certain=' + overall.mean_by_type_certain_pct + '% certain_or_unsure=' + overall.mean_by_type_certain_or_unsure_pct + '%  | pooled: ' + overall.certain_pct + '% / ' + overall.certain_or_unsure_pct + '%');
  console.log('sub_near explained-by-sound: ' + nearInfo.explained_by_sound + ' of ' + nearInfo.trials + ', missed ' + nearInfo.explained_by_sound_missed);
  if (Object.keys(stuck).length) console.log('below target: ' + JSON.stringify(stuck));
}

main();
