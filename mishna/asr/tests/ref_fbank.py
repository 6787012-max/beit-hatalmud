# -*- coding: utf-8 -*-
"""פיצ'רי fbank ייחוס מ-kaldi-native-fbank (אותה ספרייה שבה sherpa-onnx משתמש), לאימות ה-JS.

שימוש: python ref_fbank.py <קובץ_wav> <קובץ_פלט.json> [--chunk-ms 100]
  --chunk-ms: האם להזין את האודיו בחלקים (מדמה הקלטה חיה). תוצאה זהה לטווח הפריימים.
"""
import json
import sys
import wave

import kaldi_native_fbank as knf
import numpy as np


def make_opts():
    opts = knf.FbankOptions()
    opts.frame_opts.samp_freq = 16000
    opts.frame_opts.dither = 0.0
    opts.frame_opts.snip_edges = False
    opts.mel_opts.num_bins = 80
    opts.mel_opts.low_freq = 20.0
    opts.mel_opts.high_freq = -400.0
    opts.use_energy = False
    return opts


def read_wav(path):
    with wave.open(path, 'rb') as w:
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def main(wav_path, out_path, chunk_ms):
    x = read_wav(wav_path)
    fb = knf.OnlineFbank(make_opts())
    step = int(16000 * chunk_ms / 1000)
    for i in range(0, len(x), step):
        fb.accept_waveform(16000, x[i:i + step])
    fb.input_finished()
    n = fb.num_frames_ready
    frames = np.stack([np.array(fb.get_frame(i), dtype=np.float32) for i in range(n)])
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump({'num_samples': int(len(x)), 'num_frames': int(n), 'feat_dim': int(frames.shape[1]),
                   'frames': frames.round(6).tolist()}, f)
    print('frames', n, 'dim', frames.shape[1], 'first', frames[0, :4].round(3), 'last', frames[-1, :4].round(3))


if __name__ == '__main__':
    chunk = 100.0
    if '--chunk-ms' in sys.argv:
        chunk = float(sys.argv[sys.argv.index('--chunk-ms') + 1])
    main(sys.argv[1], sys.argv[2], chunk)
