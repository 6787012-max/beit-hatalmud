// pron-eval.js — מדידת כללי ההגייה על קטעים שיושרו מהקלטות (H: בלבד). לא בדיקת יחידה, ולא נכנס ל-CI.
//   node mishna/tests/pron-eval.js            → כותב H:/mishna-baalpe/work/corpus/eval.json ומדפיס סיכום
// הקלטים: daf_segments.jsonl (מ-align_daf.py): כל קטע = נוסח מנוקד (rw) + מילים שנאמרו עם ביטחון (hw).
// מדדים:
//   מדד הברה (אוטומטי, לפי היישור): שיעור המילים עם ת רפה (ת בלי דגש) שנאמרו כ-ס, מתוך כל המילים עם ת רפה שנשמעו.
//   (א) מילים שנקראו בהגייה תקינה ובכל זאת מסומנות: נמדד על זוגות שהבדל ביניהם הוא רק בין אותיות קרובות צליל
//       (ת/ס/ש/ט, א/ע/ה, ח/כ/ק, ב/ו/י, ים/ין או כתיב מלא/חסר). לפני = הגייה כמו מקודם (בלי כללים), אחרי = עם הכללים.
//   (ב) זיהוי טעויות סינתטיות: לכל קטע של קוראי הבחינה מזריקים טעויות (מחיקה, החלפה במילה אחרת, היפוך משמעות,
//       הוספה) לקריאה, ומודדים כמה נתפסות. לפני/אחרי כמו ב-(א). אין הזרקה לנוסח עצמו.
//   (ג) סף "לא ברור": לפי conf של המנוע. מודדים כמה מסימוני השווא שנשארו נופלים מתחת לכל סף, וכמה טעויות סינתטיות
//       נבלעות (נופלות ל"לא ברור"). המלצה: הסף הגבוה ביותר שבו נבלעות עד 10% מהטעויות.
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = process.env.PRON_EVAL_BASE || 'H:/mishna-baalpe/work/corpus';
const OUT = BASE + '/eval.json';
const MT = require(path.join(__dirname, '..', 'mishna-core.js'));
const PRON = require(path.join(__dirname, '..', 'mishna-pron.js'));
const ORIG_PRON_EQ = PRON.pronEq;
// "לפני": הגייה בלי כללים ובלי טבלה, רק שוויון מדויק (כמו הקוד לפני השינוי)
function pronOff(exp, got) { return { eq: exp === got, why: '' }; }

const SEG = BASE + '/daf_segments.jsonl';
const SEED_STATE = { s: 12345 };
function rnd() { SEED_STATE.s = (SEED_STATE.s * 1103515245 + 12345) & 0x7fffffff; return SEED_STATE.s / 0x7fffffff; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }

// ---------- נרמול (כמו mishna-core) ----------
const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
function normWord(raw) {
  return String(raw).replace(/[\u0591-\u05C7]/g, '').replace(/[׳״'"`’‘“”]/g, '')
    .replace(/[^\u05D0-\u05EA]/g, '').replace(/[ךםןףץ]/g, (c) => FIN[c]);
}
// ---------- קבוצות צליל קרובות (ת/ס/ש/ט, א/ע/ה, ח/כ/ק, ב/ו/י, מ/ם...) ----------
const CLS = {};
['שסתט', 'אעה', 'חכק', 'ובי', 'מם', 'נן', 'פף', 'צץ'].forEach((g) => { for (const c of g) CLS[c] = g[0]; });
function sameSound(a, b) {
  // שתי מילים מנורמלות באותו אורך, ובכל מקום האותיות שוות או באותה קבוצה
  if (a === b) return true;
  if (a.length !== b.length || a.length < 2) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (CLS[a[i]] && CLS[a[i]] === CLS[b[i]]) continue;
    return false;
  }
  return true;
}
// ים/ין
function yimYin(a, b) {
  return a.length === b.length && a.length >= 4 && a.slice(0, -2) === b.slice(0, -2)
    && ((a.slice(-2) === 'ים' && b.slice(-2) === 'ין') || (a.slice(-2) === 'ין' && b.slice(-2) === 'ים'));
}
// כתיב מלא/חסר: מחיקת ו/י מכל מילה נותנת שלד זהה
function spelling(a, b) {
  const sk = (s) => s.replace(/[וי]/g, '');
  return a !== b && sk(a) === sk(b) && a.slice(-1) === b.slice(-1);
}
function proxyCorrect(a, b) { return sameSound(a, b) || yimYin(a, b) || spelling(a, b); }

// ---------- קריאת קטעים ----------
function loadSegments() {
  return fs.readFileSync(SEG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

// ---------- מדד הברה: ת רפה כ-ס ----------
function hasRafeTav(raw) {
  const s = String(raw).normalize('NFC');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === 'ת') {
      let j = i + 1, dag = false;
      while (j < s.length && s.charCodeAt(j) >= 0x0591 && s.charCodeAt(j) <= 0x05C7) { if (s.charCodeAt(j) === 0x05BC) dag = true; j++; }
      if (!dag) return true;
    }
  }
  return false;
}
function tavToSamekh(raw) {
  // כל ת רפה במילה → ס (הצורה המצופה לפי הגייה אשכנזית), מנורמל
  const s = String(raw).normalize('NFC');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === 'ת') {
      let j = i + 1, dag = false;
      while (j < s.length && s.charCodeAt(j) >= 0x0591 && s.charCodeAt(j) <= 0x05C7) { if (s.charCodeAt(j) === 0x05BC) dag = true; j++; }
      out += dag ? 'ת' : 'ס';
    } else {
      out += c;
    }
  }
  return normWord(out);
}

// מדד הברה: על זוגות שהיישור מצא (daf_pairs.jsonl): כל זוג שהנוסח שלו מכיל ת רפה
function indexFor(segs, pairs) {
  const by = {};
  for (const s of segs) {
    const r = (by[s.reader] = by[s.reader] || { ashk: 0, non: 0, words: 0 });
    r.words += s.hw.length;
  }
  for (const p of pairs) {
    const r = (by[p.reader] = by[p.reader] || { ashk: 0, non: 0, words: 0 });
    if (!hasRafeTav(p.ref)) continue;
    const exp = normWord(p.ref), got = normWord(p.hyp);
    if (got === tavToSamekh(p.ref) && got !== exp) r.ashk++;
    else if (got === exp) r.non++;
  }
  return by;
}

// ---------- מדידה: לפני/אחרי ----------
function runDiff(expWords, hw, confThr) {
  const exp = expWords.join(' ');
  return MT.diffTexts(exp, '', { words: hw, confThreshold: confThr });
}
function flagKinds(res) { return res.display.filter((d) => d.k === 'wrong' || d.k === 'miss' || d.k === 'extra'); }

// (א): מכנה = כל מילה שנקראה נכון לפי ה-proxy (זהה, או הבדל רק בין אותיות קרובות/כתיב/ים-ין).
// מונה = מתוכן, המילים שמסומנות כטעות. לפני ואחרי הכללים.
function measureA(segs, readers) {
  const out = { before: { total: 0, flagged: 0 }, after: { total: 0, flagged: 0 } };
  for (const mode of ['before', 'after']) {
    PRON.pronEq = mode === 'before' ? pronOff : ORIG_PRON_EQ;
    for (const s of segs) {
      if (!readers.has(s.reader)) continue;
      const res = runDiff(s.rw, s.hw, 0);   // בלי "לא ברור": כל טעות נספרת
      for (const d of res.display) {
        if (d.k === 'ok') {
          out[mode].total++;
        } else if (d.k === 'wrong' && d.got) {
          const e = normWord(d.text), g = normWord(d.got);
          if (proxyCorrect(e, g)) { out[mode].total++; out[mode].flagged++; }
        }
      }
    }
  }
  PRON.pronEq = ORIG_PRON_EQ;
  out.before.pct = out.before.total ? +(100 * out.before.flagged / out.before.total).toFixed(2) : null;
  out.after.pct = out.after.total ? +(100 * out.after.flagged / out.after.total).toFixed(2) : null;
  return out;
}

// ---------- (ב): הזרקת טעויות סינתטיות לקריאה ----------
const DENY_PAIRS = [];
Object.keys(PRON.DENY).forEach((k) => { const [a, b] = k.split('|'); DENY_PAIRS.push([a, b]); });
function reversalOf(word) {
  const n = normWord(word);
  for (const [a, b] of DENY_PAIRS) if (a === n) return b;
  return null;
}
function injectSegment(seg, nWant) {
  // מחזיר {reading: [{w, conf}], inj: [{type, ei}]} שבו הקריאה = נוסח עם טעויות
  const exp = seg.rw.slice();
  const reading = [];
  const inj = [];
  const sub = new Map();
  // מיקומי הזרקה
  const idxs = [];
  for (let i = 0; i < exp.length; i++) idxs.push(i);
  const chosen = new Set();
  let guard = 0;
  while (chosen.size < Math.min(nWant, exp.length) && guard++ < 200) chosen.add(pick(idxs));
  for (let i = 0; i < exp.length; i++) {
    if (!chosen.has(i)) { reading.push({ w: exp[i], conf: 0.9 }); continue; }
    const t = rnd();
    if (t < 0.25) {
      inj.push({ type: 'miss', ei: i });            // מחיקה
    } else if (t < 0.5) {
      const r = reversalOf(exp[i]);
      if (r) { reading.push({ w: r, conf: 0.9 }); inj.push({ type: 'reverse', ei: i }); }
      else { const other = pick(exp); if (normWord(other) !== normWord(exp[i])) { reading.push({ w: other, conf: 0.9 }); inj.push({ type: 'wrong', ei: i }); } else reading.push({ w: exp[i], conf: 0.9 }); }
    } else if (t < 0.85) {
      const other = pick(exp);
      if (normWord(other) !== normWord(exp[i])) { reading.push({ w: other, conf: 0.9 }); inj.push({ type: 'wrong', ei: i }); }
      else reading.push({ w: exp[i], conf: 0.9 });
    } else {
      reading.push({ w: exp[i], conf: 0.9 });
      reading.push({ w: pick(exp), conf: 0.9 });
      inj.push({ type: 'extra', ei: i });
    }
  }
  return { reading, inj };
}
function detect(seg, inj, reading) {
  const res = MT.diffTexts(seg.rw.join(' '), '', { words: reading, confThreshold: 0 });
  // סימון לפי מיקום: wrong/miss עם ei, extra בכל מקום בקטע
  const flagged = new Map();
  for (const d of res.display) {
    if (d.k === 'wrong' || d.k === 'miss') flagged.set(d.ei, d.k);
  }
  const hasExtra = res.display.some((d) => d.k === 'extra');
  let caught = 0;
  for (const x of inj) {
    if (x.type === 'extra') { if (hasExtra) caught++; continue; }
    if (x.type === 'miss' && flagged.get(x.ei) === 'miss') caught++;
    if ((x.type === 'wrong' || x.type === 'reverse') && flagged.get(x.ei) === 'wrong') caught++;
  }
  return { caught, total: inj.length, types: inj.reduce((m, x) => { m[x.type] = (m[x.type] || 0) + 1; return m; }, {}) };
}
function measureB(segs, testReaders, target) {
  const per = { before: { caught: 0, total: 0, types: {} }, after: { caught: 0, total: 0, types: {} } };
  let made = 0;
  const testSegs = segs.filter((s) => testReaders.has(s.reader) && s.rw.length >= 8);
  // מזריקים בכמה סבבים עד שמגיעים ליעד
  const cache = [];
  for (let round = 0; round < 50 && made < target; round++) {
    for (const s of testSegs) {
      if (made >= target) break;
      const { reading, inj } = injectSegment(s, 2);
      if (!inj.length) continue;
      cache.push({ s, reading, inj });
      made += inj.length;
    }
  }
  for (const mode of ['before', 'after']) {
    PRON.pronEq = mode === 'before' ? pronOff : ORIG_PRON_EQ;
    for (const c of cache) {
      const r = detect(c.s, c.inj, c.reading);
      per[mode].caught += r.caught;
      per[mode].total += r.total;
      for (const k of Object.keys(r.types)) per[mode].types[k] = (per[mode].types[k] || 0) + r.types[k];
    }
  }
  PRON.pronEq = ORIG_PRON_EQ;
  per.before.pct = +(100 * per.before.caught / Math.max(1, per.before.total)).toFixed(1);
  per.after.pct = +(100 * per.after.caught / Math.max(1, per.after.total)).toFixed(1);
  per.injected_target = target;
  return per;
}

// ---------- (ג): סף "לא ברור" ----------
function measureC(segs, testReaders) {
  // סימוני שווא שנשארו (אחרי הכללים): זוגות שהבדל ביניהם בין אותיות קרובות
  const falseConf = [];
  const realConf = [];
  PRON.pronEq = ORIG_PRON_EQ;
  for (const s of segs) {
    if (!testReaders.has(s.reader)) continue;
    const res = runDiff(s.rw, s.hw, 0);
    for (const d of res.display) {
      if (d.k === 'wrong' && d.got) {
        const e = normWord(d.text), g = normWord(d.got);
        const conf = (s.hw.find((h) => h.w === d.got) || {}).conf;
        if (proxyCorrect(e, g) && conf != null) falseConf.push(conf);
      }
    }
    for (const h of s.hw) if (h.conf != null) realConf.push(h.conf);
  }
  // מסיגנלים: טעויות סינתטיות נבחרות מהתפלגות ה-conf של כל המילים שנאמרו (הנחה: מילה שגויה מתנהגת כמו מילה רגילה)
  const thrs = [];
  for (let t = 0.3; t <= 0.9001; t += 0.05) thrs.push(+t.toFixed(2));
  const rows = thrs.map((t) => ({
    thr: t,
    false_flags_below: falseConf.length ? +(100 * falseConf.filter((c) => c < t).length / falseConf.length).toFixed(1) : null,
    synthetic_bleed_pct: realConf.length ? +(100 * realConf.filter((c) => c < t).length / realConf.length).toFixed(1) : null
  }));
  // בחירה: הסף הגבוה ביותר שבו נבלעות עד 10% מהטעויות, ומתחתיו לפחות חצי מסימוני השווא נופלים
  let best = null;
  for (const r of rows) {
    if (r.synthetic_bleed_pct == null) continue;
    if (r.synthetic_bleed_pct <= 10 && r.false_flags_below >= 50) best = r.thr;
  }
  return { n_false_flags: falseConf.length, n_real_conf: realConf.length, rows, recommended: best };
}

function main() {
  const segs = loadSegments();
  const pairs = fs.readFileSync(BASE + '/daf_pairs.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const idx = indexFor(segs, pairs);
  const readerInfo = {};
  for (const [r, v] of Object.entries(idx)) {
    const ratio = v.ashk + v.non ? +(v.ashk / (v.ashk + v.non)).toFixed(3) : null;
    readerInfo[r] = { tav_rafe_pairs: v.ashk + v.non, ashk_pairs: v.ashk, israeli_pairs: v.non, ashk_index: ratio, words_heard: v.words,
      segments: segs.filter((s) => s.reader === r).length };
  }
  // קבוצת הבחינה: קוראים עם מדד הברה אשכנזי (לפחות 10 זוגות ת רפה, והמדד מעל 0.5)
  const testSet = new Set(Object.keys(readerInfo).filter((r) => readerInfo[r].tav_rafe_pairs >= 10 && readerInfo[r].ashk_index >= 0.5));
  const buildSet = new Set(Object.keys(readerInfo).filter((r) => !testSet.has(r)));
  const A = measureA(segs, testSet);
  const B = measureB(segs, testSet, 320);
  const C = measureC(segs, testSet);
  const out = { readers: readerInfo, test_readers: [...testSet], build_readers: [...buildSet],
    test_words: segs.filter((s) => testSet.has(s.reader)).reduce((a, s) => a + s.hw.length, 0),
    build_words: segs.filter((s) => buildSet.has(s.reader)).reduce((a, s) => a + s.hw.length, 0),
    A_marked_correct_pct: A, B_synthetic_detection: B, C_unsure_threshold: C };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');
  console.log(JSON.stringify({ readers: readerInfo, test: out.test_readers.length, build: out.build_readers.length,
    A, B: { before: B.before.pct, after: B.after.pct, total: B.before.total }, C: { n_false: C.n_false_flags, recommended: C.recommended } }, null, 1));
}

main();
