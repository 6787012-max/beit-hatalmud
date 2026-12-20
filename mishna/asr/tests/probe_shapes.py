# -*- coding: utf-8 -*-
"""בודק צורות קלט/פלט של מודל ה-zipformer2 (int8) עם onnxruntime, כדי לאמת את המימוש ב-JS.
שימוש: python probe_shapes.py
"""
import numpy as np
import onnxruntime as ort

D = 'D:/models/zipformer-he/sherpa-onnx/'
so = ort.SessionOptions()
so.intra_op_num_threads = 1
enc = ort.InferenceSession(D + 'encoder.int8.onnx', so, providers=['CPUExecutionProvider'])
dec = ort.InferenceSession(D + 'decoder.int8.onnx', so, providers=['CPUExecutionProvider'])
joi = ort.InferenceSession(D + 'joiner.int8.onnx', so, providers=['CPUExecutionProvider'])

print('enc inputs (first 3 + last 3):')
ins = enc.get_inputs()
for i in ins[:3] + ins[-3:]:
    print('  ', i.name, i.shape, i.type)
outs = enc.get_outputs()
print('enc outputs first 3 + last 3:')
for o in outs[:3] + outs[-3:]:
    print('  ', o.name, o.shape, o.type)
print('names match (out[i+1] == "new_" + in[i+1])?',
      all(outs[i].name == 'new_' + ins[i].name for i in range(1, len(ins))))
print('dec in:', [(i.name, i.shape, i.type) for i in dec.get_inputs()], 'out:', [(o.name, o.shape) for o in dec.get_outputs()])
print('joi in:', [(i.name, i.shape) for i in joi.get_inputs()], 'out:', [(o.name, o.shape) for o in joi.get_outputs()])

states = []
for i in ins[1:]:
    shape = [d if isinstance(d, int) else 1 for d in i.shape]
    states.append(np.zeros(shape, dtype=np.int64 if i.type == 'tensor(int64)' else np.float32))
x = np.random.RandomState(0).randn(1, 141, 80).astype(np.float32) * 0.1
feed = {ins[0].name: x}
for i, s in zip(ins[1:], states):
    feed[i.name] = s
res = enc.run(None, feed)
print('encoder_out shape:', res[0].shape)
print('num states out:', len(res) - 1)

for y in ([-1, 0], [0, 0]):
    try:
        d = dec.run(None, {dec.get_inputs()[0].name: np.array([y], dtype=np.int64)})[0]
        print('decoder ok with y=', y, 'shape', d.shape)
    except Exception as e:
        print('decoder FAILED with y=', y, str(e)[:160])
