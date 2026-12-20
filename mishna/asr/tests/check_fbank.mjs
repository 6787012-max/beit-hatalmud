// בודק את fbank.js מול ref_fbank.py (kaldi-native-fbank). שימוש:
//   node check_fbank.mjs <wav> <ref.json> [chunkSamples]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { StreamingFbank } = await import(pathToFileURL(path.join(here, '..', 'fbank.js')).href);

const [wavPath, refPath, chunkArg] = process.argv.slice(2);
const chunk = Number(chunkArg || 1600);

function readWavPcm16(p) {
  const buf = fs.readFileSync(p);
  // מחפש את chunk "data" (תומך ב-WAV סטנדרטי)
  let off = 12;
  while (off < buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'data') {
      const n = Math.floor(size / 2);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(off + 8 + 2 * i) / 32768;
      return out;
    }
    off += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

const x = readWavPcm16(wavPath);
const ref = JSON.parse(fs.readFileSync(refPath, 'utf-8'));
const fb = new StreamingFbank();
for (let i = 0; i < x.length; i += chunk) fb.accept(x.subarray(i, Math.min(x.length, i + chunk)));
fb.finish();

const n = fb.numFrames();
console.log('samples', x.length, 'ref samples', ref.num_samples, 'frames js', n, 'frames ref', ref.num_frames);
let maxDiff = 0;
let sumDiff = 0;
let cnt = 0;
let worstFrame = -1;
const feats = fb.getFrames(0, Math.min(n, ref.num_frames));
for (let f = 0; f < Math.min(n, ref.num_frames); f++) {
  for (let m = 0; m < 80; m++) {
    const d = Math.abs(feats[f * 80 + m] - ref.frames[f][m]);
    if (d > maxDiff) {
      maxDiff = d;
      worstFrame = f;
    }
    sumDiff += d;
    cnt++;
  }
}
console.log('max abs diff', maxDiff.toExponential(3), 'at frame', worstFrame, 'mean abs diff', (sumDiff / cnt).toExponential(3));
const ok = n === ref.num_frames && maxDiff < 1e-3;
console.log(ok ? 'FBANK OK' : 'FBANK MISMATCH');
process.exitCode = ok ? 0 : 1;
