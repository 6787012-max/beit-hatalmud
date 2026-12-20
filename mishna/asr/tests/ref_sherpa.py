# -*- coding: utf-8 -*-
"""מנוע ייחוס: sherpa-onnx ב-Python על אותו מודל (zipformer2 streaming, int8), בדיוק כמו C:/phone-line/zip_transcribe.py.

לכל קובץ WAV בתיקייה: טקסט, טוקנים, זמני טוקנים (שניות), ומשך.
שימוש:
  python ref_sherpa.py <תיקיית_שמע> <קובץ_פלט.json>
"""
import glob
import json
import os
import sys
import time
import wave

import numpy as np
import sherpa_onnx

MODEL_DIR = 'D:/models/zipformer-he'


def make_recognizer():
    d = MODEL_DIR + '/sherpa-onnx/'
    return sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=MODEL_DIR + '/tokens.txt', encoder=d + 'encoder.int8.onnx', decoder=d + 'decoder.int8.onnx',
        joiner=d + 'joiner.int8.onnx', num_threads=1, sample_rate=16000, feature_dim=80,
        decoding_method='greedy_search', model_type='zipformer2')


def read_wav(path):
    with wave.open(path, 'rb') as w:
        assert w.getnchannels() == 1 and w.getframerate() == 16000 and w.getsampwidth() == 2, path
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def transcribe(rec, samples):
    st = rec.create_stream()
    st.accept_waveform(16000, samples)
    st.accept_waveform(16000, np.zeros(int(16000 * 0.8), np.float32))  # זנב שקט כמו בקוד המקומי
    st.input_finished()
    while rec.is_ready(st):
        rec.decode_stream(st)
    res = rec.get_result_all(st)
    return res


def main(audio_dir, out_path):
    rec = make_recognizer()
    out = {}
    for wav in sorted(glob.glob(os.path.join(audio_dir, '*.wav'))):
        samples = read_wav(wav)
        t0 = time.time()
        res = transcribe(rec, samples)
        dt = time.time() - t0
        name = os.path.basename(wav)
        out[name] = {
            'text': res.text.strip(),
            'tokens': list(res.tokens),
            'timestamps': [float(x) for x in res.timestamps],
            'audio_sec': len(samples) / 16000.0,
            'compute_ms': dt * 1000.0,
        }
        print(name, round(len(samples) / 16000.0, 1), 's', round(dt * 1000), 'ms', res.text.strip()[:60])
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
