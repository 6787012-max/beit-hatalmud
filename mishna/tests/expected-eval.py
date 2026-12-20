# -*- coding: utf-8 -*-
"""מדידת אימות מול נוסח צפוי (מרחיב את real-eval.py): סורק בונוס להטיה (bCont, bStart) וסף ביטחון.

לכל תצורה:
  - קטעים אמיתיים: הנוסח הצפוי = הנוסח הנכון. מודדים סימון שווא (ודאי ולא ברור).
  - טעויות סינתטיות (נמחקה/הוחלפה/היפוך/נוספו מילים): הנוסח הצפוי = הגרסה השגויה. מודדים תפיסה
    (ודאית, ודאית+לא ברור) לכל סוג בנפרד.
  - מהירות: שניות עיבוד לדקת דיבור של ההטיה (rescore), על פלטי encoder שמורים.
הטיה חייבת לא לבלוע טעויות: גרסה שגויה נתפסת אם יש בה סימון בחלון הטעות.

שימוש: python expected-eval.py   (רץ ארוך: לרוץ ברקע עם לוג)
פלט: H:/mishna-baalpe/work/eval/expected-eval-<תאריך>.json
"""
import importlib.util
import json
import os
import sys
import time
import collections

from playwright.sync_api import sync_playwright

REPO = 'D:/_moved_from_C/projects/bht-baalpe-pro'
spec = importlib.util.spec_from_file_location('rev', REPO + '/mishna/tests/real-eval.py')
rev = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rev)

EVAL = rev.EVAL
GRID = [(bc, bs) for bc in (1.0, 2.0, 3.0) for bs in (0.0, 0.5)]
THRS = [0.4, 0.5, 0.6, 0.7, 0.8]
KINDS = ['del', 'rep', 'rev', 'ins']


def score_real(outs):
    """outs: תוצאת EV.diff לכל קטע אמיתי (הנוסח הצפוי = הנכון). מחזיר שיעורי שווא לפי סוג.
    false_wrong_pct = ההגדרה של real-eval.py (רק 'wrong'), כדי להשוות למדידה הקודמת.
    false_def_pct = כל סימון ודאי על מילה נכונה (wrong+miss+extra)."""
    cnt = collections.Counter()
    ref_n = 0
    for x in outs:
        for d in x['disp']:
            if d['ei'] is not None:
                ref_n += 1
            cnt[d['k']] += 1
    fdef = cnt['wrong'] + cnt['miss'] + cnt['extra']
    return {'ref_n': ref_n, 'false_wrong_pct': rev.pc(cnt['wrong'], ref_n),
            'false_miss_pct': rev.pc(cnt['miss'], ref_n), 'false_extra_pct': rev.pc(cnt['extra'], ref_n),
            'false_def_pct': rev.pc(fdef, ref_n), 'false_unsure_pct': rev.pc(cnt['unsure'], ref_n)}


def score_synth(outs, variants):
    per = {k: collections.Counter() for k in KINDS}
    for x, v in zip(outs, variants):
        dfn, uns = rev.detect(x['disp'], v['lo'], v['hi'])
        c = per[v['kind']]
        c['n'] += 1
        if dfn:
            c['def'] += 1
        elif uns:
            c['uns'] += 1
    res = {}
    for k in KINDS:
        c = per[k]
        res[k] = {'n': c['n'], 'def_pct': rev.pc(c['def'], c['n']),
                  'def_or_uns_pct': rev.pc(c['def'] + c['uns'], c['n'])}
    tot = collections.Counter()
    for k in KINDS:
        tot['n'] += per[k]['n']
        tot['def'] += per[k]['def']
        tot['uns'] += per[k]['uns']
    res['all'] = {'n': tot['n'], 'def_pct': rev.pc(tot['def'], tot['n']),
                  'def_or_uns_pct': rev.pc(tot['def'] + tot['uns'], tot['n'])}
    return res


def main():
    t_start = time.strftime('%Y%m%d-%H%M%S')
    segs = rev.read_jsonl(rev.SEGS) + rev.read_jsonl(rev.DAF)
    clips = rev.cut_clips(segs)
    avail = [c for c in clips if c]
    print('קטעים עם שמע: %d' % len(avail), flush=True)
    rev.start_server()
    rev.beat('מדידת אימות מול נוסח: מתחילים', force=True)
    paused = rev.pause_background()
    report = {'when': t_start, 'grid': GRID, 'thrs': THRS, 'clips': len(avail)}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            try:
                pg, errs = rev.open_page(browser, '/__expected.html')
                pg.wait_for_function('EV.supported()', timeout=60000)
                pg.evaluate('EV.load()')
                deny_keys = pg.evaluate('Object.keys(window.MT.pron.DENY)')

                free = []
                for i, c in enumerate(avail):
                    free.append(pg.evaluate('u => EV.transcribeKeep(u)', rev.BASE + c['url']))
                    if i % 10 == 0:
                        rev.beat('תמלול חופשי: %d מתוך %d קטעים' % (i + 1, len(avail)))
                asr = {'clips': avail}  # כמו ב-real-eval: make_variants צריך גם file
                variants, na = rev.make_variants(asr, segs, deny_keys)
                report['variants'] = len(variants)
                report['na'] = na
                real_items = [{'ref': c['ref'], 'words': free[i]['words']} for i, c in enumerate(avail)]
                synth_items = [{'ref': v['alt'], 'words': free[v['clip']]['words']} for v in variants]
                audio_sec = sum(f['audioSec'] for f in free)
                print('גרסאות סינתטיות: %d (לא רלוונטי: %s)' % (len(variants), na), flush=True)

                def diff_all(items, thr):
                    return pg.evaluate('j => EV.diff(j)', {'thr': thr, 'items': items})

                # בסיס: בלי הטיה (התצורה הקיימת, עם כללי הגייה)
                base = {}
                for thr in THRS:
                    base[str(thr)] = {'real': score_real(diff_all(real_items, thr)),
                                      'synth': score_synth(diff_all(synth_items, thr), variants)}
                report['baseline'] = base
                rev.beat('בסיס נמדד, מתחילים סריקת הטיה')
                print('בסיס (בלי הטיה) סף 0.6: שווא ודאי (wrong) %.1f%%, כל סימון ודאי %.1f%%, תפיסה ודאית כולל %.1f%%' % (
                    base['0.6']['real']['false_wrong_pct'], base['0.6']['real']['false_def_pct'],
                    base['0.6']['synth']['all']['def_pct']), flush=True)

                configs = {}
                for (bc, bs) in GRID:
                    params = {'bCont': bc, 'bStart': bs}
                    key = 'bCont=%.1f,bStart=%.1f' % (bc, bs)
                    real_b, synth_b = [], []
                    ms = 0.0
                    for i, c in enumerate(avail):
                        r = pg.evaluate('([u, e, p]) => EV.rescore(u, e, p)', [rev.BASE + c['url'], c['ref'], params])
                        real_b.append(r['biasedWords'])
                        ms += r['biasMs']
                    for v in variants:
                        url = rev.BASE + avail[v['clip']]['url']
                        r = pg.evaluate('([u, e, p]) => EV.rescore(u, e, p)', [url, v['alt'], params])
                        synth_b.append(r['biasedWords'])
                        ms += r['biasMs']
                    sec_per_min = (ms / 1000.0) / audio_sec * 60.0 if audio_sec else None
                    per_thr = {}
                    for thr in THRS:
                        ri = [dict(it, biased=b) for it, b in zip(real_items, real_b)]
                        si = [dict(it, biased=b) for it, b in zip(synth_items, synth_b)]
                        per_thr[str(thr)] = {'real': score_real(diff_all(ri, thr)),
                                             'synth': score_synth(diff_all(si, thr), variants)}
                    configs[key] = {'bCont': bc, 'bStart': bs, 'bias_sec_per_min_of_speech': round(sec_per_min, 3),
                                    'thr': per_thr}
                    rev.beat('הטיה %s נמדדה' % key)
                    print('%s: שווא ודאי (wrong) סף 0.6: %.1f%%, כל סימון ודאי %.1f%%, תפיסה ודאית %.1f%%, לא ברור+ודאית %.1f%%, שניות/דקה %.2f' % (
                        key, per_thr['0.6']['real']['false_wrong_pct'], per_thr['0.6']['real']['false_def_pct'],
                        per_thr['0.6']['synth']['all']['def_pct'],
                        per_thr['0.6']['synth']['all']['def_or_uns_pct'], sec_per_min), flush=True)
                report['configs'] = configs
                pg.evaluate('EV.closeAll()')
            finally:
                browser.close()
    finally:
        rev.resume_background(paused)
    path = EVAL + '/expected-eval-%s.json' % t_start
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1, default=str)
    print('נשמר:', path, flush=True)
    rev.beat('סריקת הטיה הסתיימה, הדוח נשמר', force=True)


def speed_main(params):
    """מדידת מהירות: זמן קיר לכל דקת דיבור של תמלול+finish+אימות (rescore+diff) על הקטעים האמיתיים בלבד.
    לפני המדידה בודקים עומס מעבד; תהליכי הרקע מושהים ותמיד מחודשים."""
    import psutil
    segs = rev.read_jsonl(rev.SEGS) + rev.read_jsonl(rev.DAF)
    avail = [c for c in rev.cut_clips(segs) if c]
    rev.start_server()
    cpu_before = psutil.cpu_percent(interval=5)
    print('עומס מעבד לפני המדידה: %.0f%%' % cpu_before, flush=True)
    paused = rev.pause_background()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            try:
                pg, errs = rev.open_page(browser, '/__expected.html')
                pg.wait_for_function('EV.supported()', timeout=60000)
                pg.evaluate('EV.load()')  # טעינה חמה: המודל כבר ב-Cache Storage
                pg.evaluate('EV.load()')
                t0 = time.time()
                audio_sec = 0.0
                fin_ms, bias_ms, diff_ms = 0.0, 0.0, 0.0
                for c in avail:
                    a = time.time()
                    r = pg.evaluate('u => EV.transcribeKeep(u)', rev.BASE + c['url'])
                    fin_ms += (time.time() - a) * 1000
                    audio_sec += r['audioSec']
                    b = time.time()
                    rr = pg.evaluate('([u, e, p]) => EV.rescore(u, e, p)', [rev.BASE + c['url'], c['ref'], params])
                    bias_ms += (time.time() - b) * 1000
                    d = time.time()
                    pg.evaluate('j => EV.diff(j)', {'thr': 0.6, 'items': [{'ref': c['ref'], 'words': r['words'], 'biased': rr['biasedWords']}]})
                    diff_ms += (time.time() - d) * 1000
                total_ms = (time.time() - t0) * 1000
                pg.evaluate('EV.closeAll()')
            finally:
                browser.close()
    finally:
        rev.resume_background(paused)
    cpu_after = psutil.cpu_percent(interval=1)
    per_min = lambda ms: ms / 1000.0 / audio_sec * 60.0
    res = {'clips': len(avail), 'audio_sec': round(audio_sec, 1), 'params': params,
           'cpu_before_pct': cpu_before, 'cpu_after_pct': cpu_after,
           'transcribe_finish_s_per_min': round(per_min(fin_ms), 3),
           'rescore_s_per_min': round(per_min(bias_ms), 3),
           'diff_s_per_min': round(per_min(diff_ms), 3),
           'total_s_per_min': round(per_min(total_ms), 3)}
    print(json.dumps(res, ensure_ascii=False, indent=1), flush=True)
    with open(rev.EVAL + '/expected-speed-%s.json' % time.strftime('%Y%m%d-%H%M%S'), 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    return res


if __name__ == '__main__':
    if '--speed' in sys.argv:
        speed_main({'bCont': 1.0, 'bStart': 0.5})
        sys.exit(0)
    sys.exit(main())
