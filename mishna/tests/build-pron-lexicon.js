// build-pron-lexicon.js: בונה את mishna-pron-data.js מנוסחי המשנה בלבד (לא מהקלטות ולא מקטעי מבחן).
//   node mishna/tests/build-pron-lexicon.js [--texts dir1,dir2] [--out mishna/mishna-pron-data.js]
// הלקסיקון משמש כהגנה: מה שנאמר ושהוא מילה אמיתית אחרת מהמשנה לא מתקבל כהגייה (אלא אם כלל ודאי מסביר אותו כולו).
// לכל מילה נשמרת גם "חתימת תנועות" (כשיש נוסח מנוקד), כדי להבדיל כתיב מלא/חסר של אותה מילה (טומאה/טמאה) ממילה אחרת (עולה/עלה).
'use strict';
const fs = require('fs');
const path = require('path');
function arg(n, d) { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; }
const DIRS = arg('texts', 'H:/mishna-baalpe/texts,D:/_moved_from_C/projects/mishna-yomit/sources').split(',');
const OUT = arg('out', path.join(__dirname, '..', 'mishna-pron-data.js'));
const PRON = require('../mishna-pron.js');

const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
function norm(raw) {
  return String(raw).normalize('NFC').replace(/־/g, ' ').replace(/[\u0591-\u05C7]/g, '').replace(/[׳״'"`’‘“”]/g, '')
    .replace(/[^\u05D0-\u05EA]/g, '').replace(/[ךםןףץ]/g, (c) => FIN[c]);
}
function walk(dir, out, depth) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 3 && !/^(raw|cal)/.test(e.name)) walk(p, out, depth + 1); } else out.push(p);
  }
}
function flatten(x, acc) { if (typeof x === 'string') acc.push(x); else if (Array.isArray(x)) x.forEach((y) => flatten(y, acc)); return acc; }

const words = new Map();   // norm → Set(signatures)
function addWord(n, sig) { if (n.length < 2) return; if (!words.has(n)) words.set(n, new Set()); if (sig) words.get(n).add(sig); }
function addText(t, nikud) {
  String(t).replace(/<[^>]*>/g, ' ').split(/\s+/).forEach((w) => {
    const n = norm(w); if (!n) return;
    addWord(n, nikud ? PRON.vowelSignature(w) : '');
  });
}
for (const d of DIRS) {
  const files = []; walk(d, files, 0);
  for (const f of files) {
    try {
      const b = path.basename(f);
      if (/mishnah_plain\.txt$/.test(b)) addText(fs.readFileSync(f, 'utf8').replace(/^\s*\d+\.\s*/gm, ''), false);
      else if (/mishnah_nikud\.txt$/.test(b)) addText(fs.readFileSync(f, 'utf8').replace(/^\s*\d+\.\s*/gm, ''), true);
      else if (/^[A-Za-z_]+_\d+\.json$/.test(b)) flatten(JSON.parse(fs.readFileSync(f, 'utf8')).he, []).forEach((t) => addText(t, true));
    } catch (e) { /* מדלגים */ }
  }
}
const list = [...words.keys()].sort();
// חתימות רק לקבוצות שבהן אותו שלד (בלי ו/י) מכסה יותר ממילה אחת בחתימות שונות (עולה/עלה): רק שם צריך להכריע. חוסך גודל.
const groups = new Map();
list.forEach((w) => { const k = w.replace(/[וי]/g, ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); });
const sigs = {};
groups.forEach((ws) => {
  if (ws.length < 2) return;
  const all = new Set(); ws.forEach((w) => words.get(w).forEach((x) => { if (x) all.add(x); }));
  if (all.size < 2) return;
  ws.forEach((w) => { const s = [...words.get(w)].filter(Boolean).sort(); if (s.length) sigs[w] = s.join(','); });
});

const body = '// mishna-pron-data.js: נתוני ההגייה למבחן "משנה בעל פה". נוצר אוטומטית ע"י tests/build-pron-lexicon.js מנוסחי המשנה בלבד.\n'
  + '// equiv: זוגות מילים מנורמלות שמוגדרים ידנית כהגייה מקובלת (ריק בכוונה: כללים לפי אות, לא רשימת זוגות).\n'
  + '// lexicon: כל מילות המשנה שבנוסחים (מנורמלות). sigs: חתימת תנועות לכל מילה שיש לה נוסח מנוקד (לאבחון כתיב מלא/חסר מול מילה אחרת).\n'
  + '(function (root) {\n  \'use strict\';\n  var DATA = {\n    equiv: [],\n    lexicon: ' + JSON.stringify(list.join(' ')) + ',\n    sigs: ' + JSON.stringify(sigs) + '\n  };\n'
  + '  if (typeof module !== \'undefined\' && module.exports) module.exports = DATA;\n  else root.MT_PRON_DATA = DATA;\n})(typeof window !== \'undefined\' ? window : globalThis);\n';
fs.writeFileSync(OUT, body, 'utf8');
console.log('lexicon words=' + list.length + ' with signatures=' + Object.keys(sigs).length + ' bytes=' + Buffer.byteLength(body));
