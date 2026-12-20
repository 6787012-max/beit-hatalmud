# -*- coding: utf-8 -*-
"""בונה את תיקיית ריפו המודל (לא מעלה דבר לשום מקום):
  - מעתיק את קבצי sherpa-onnx int8 (encoder/decoder/joiner) ואת tokens.txt מ-D:/models/zipformer-he
  - כותב model.json: קבועי ה-chunking, שמות וצורות מצבי ה-encoder (מ-onnxruntime), ורשימת גדלי קבצים לאימות
  - כותב README.md עם ייחוס ו-LICENSE (CC-BY-4.0)

שימוש: python make_model_repo.py <תיקיית_פלט>
"""
import json
import os
import shutil
import sys

import numpy as np
import onnxruntime as ort

SRC = 'D:/models/zipformer-he'
SRC_SHERPA = SRC + '/sherpa-onnx'
FILES = {
    'encoder': 'encoder.int8.onnx',
    'decoder': 'decoder.int8.onnx',
    'joiner': 'joiner.int8.onnx',
    'tokens': 'tokens.txt',
}
DTYPE = {'tensor(float)': 'float32', 'tensor(int64)': 'int64'}


def piece_scores():
    import sentencepiece as spm
    sp = spm.SentencePieceProcessor(model_file=SRC + '/bpe.model')
    sym = {}
    with open(SRC + '/tokens.txt', encoding='utf-8') as f:
        for line in f:
            s_, i_ = line.rstrip('\n').rsplit(' ', 1)
            sym[int(i_)] = s_
    out = []
    for i in range(len(sym)):
        if i < 3:
            out.append(None)
            continue
        assert sym[i] == sp.id_to_piece(i), 'מזהה לא תואם: %d' % i
        out.append(float(sp.get_score(i)))
    return out


def build_meta(out_dir):
    so = ort.SessionOptions()
    so.intra_op_num_threads = 1
    enc = ort.InferenceSession(SRC_SHERPA + '/' + FILES['encoder'], so, providers=['CPUExecutionProvider'])
    ins = enc.get_inputs()
    outs = enc.get_outputs()
    assert ins[0].name == 'x' and outs[0].name == 'encoder_out'
    assert all(outs[i].name == 'new_' + ins[i].name for i in range(1, len(ins))), 'שמות המצבים לא תואמים'

    states = []
    for i in ins[1:]:
        shape = [d if isinstance(d, int) and d > 0 else 1 for d in i.shape]
        states.append({'name': i.name, 'dtype': DTYPE[i.type], 'shape': shape})

    x_shape = [d if isinstance(d, int) else 1 for d in ins[0].shape]
    chunk_size = x_shape[1]
    # בדיקה: פלט ה-encoder לכל chunk, כדי לגזור את גורם ההקטנה
    feed = {ins[0].name: np.zeros([1, chunk_size, 80], np.float32)}
    for i, s in zip(ins[1:], states):
        feed[i.name] = np.zeros(s['shape'], np.int64 if s['dtype'] == 'int64' else np.float32)
    frames_out = enc.run(None, feed)[0].shape[1]

    meta = {
        'format': 'mtasr-model-v1',
        'source_model': 'ivrit-ai/zipformer2-66m-streaming-he (sherpa-onnx int8 export)',
        'sample_rate': 16000,
        'feature_dim': 80,
        'frame_shift_ms': 10,
        'chunk_size': chunk_size,
        'chunk_shift': 128,
        'encoder_frames_per_chunk': frames_out,
        'subsampling': int(round(128 / frames_out)),
        'context_size': 2,
        'blank_id': 0,
        'unk_id': 2,
        'vocab_size': 1493,
        'encoder_input': 'x',
        'encoder_output': 'encoder_out',
        'encoder_states': states,
        'decoder_input': 'y',
        'decoder_output': 'decoder_out',
        'joiner_inputs': ['encoder_out', 'decoder_out'],
        'joiner_output': 'logit',
        'files': {k: v for k, v in FILES.items()},
        'sizes': {k: os.path.getsize(os.path.join(SRC_SHERPA, v)) if k != 'tokens' else os.path.getsize(os.path.join(SRC, v))
                  for k, v in FILES.items()},
        'license': 'CC-BY-4.0',
        # ציוני הפיסות של sentencepiece (מודל unigram: log-prob) לפי מזהה הטוקן (null למזהים 0-2).
        # מאפשר פירוק נוסח לטוקנים ב-JS בדיוק כמו sentencepiece (Viterbi)
        'piece_scores': piece_scores(),
    }
    with open(os.path.join(out_dir, 'model.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    return meta


def main(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for k, v in FILES.items():
        src = os.path.join(SRC if k == 'tokens' else SRC_SHERPA, v)
        shutil.copyfile(src, os.path.join(out_dir, v))
    meta = build_meta(out_dir)
    print('model.json ok: states', len(meta['encoder_states']), 'frames/chunk', meta['encoder_frames_per_chunk'],
          'subsampling', meta['subsampling'])
    for k, v in FILES.items():
        size = os.path.getsize(os.path.join(out_dir, v))
        print(v, size, 'OK<95MB' if size < 95 * 1024 * 1024 else 'TOO BIG')


if __name__ == '__main__':
    main(sys.argv[1])
