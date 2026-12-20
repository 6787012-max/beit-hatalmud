# -*- coding: utf-8 -*-
"""בדיקות מנוע MTASR בדפדפן (Chromium headless בלבד, בלי חלונות):
  1. התאמה: תמלול הדפדפן מול sherpa-onnx ב-Python (ref_sherpa.json). מדד: WER בין שני המנועים.
  2. טעינה: טעינה קרה (הורדה + אתחול) וטעינה חמה (ממטמון).
  3. מהירות: RTF, זמן המתנה מסיום הדיבור, שיא זיכרון. וסימולציה של מכשיר חלש (CPU x4).

שימוש:
  python run_browser_tests.py            # התאמה + טעינה
  python run_browser_tests.py --perf     # + מהירות (יוצר PERF_LOCK, ממתין דקה, מוחק)

קבצים גדולים וזמניים: H:/mishna-baalpe/work/asr. ה-PERF_LOCK נמחק תמיד בסוף.
"""
import argparse
import glob
import http.server
import json
import os
import re
import sys
import threading
import time
import urllib.parse

import psutil
from playwright.sync_api import sync_playwright

REPO = 'D:/_moved_from_C/projects/bht-baalpe-pro'
WORK = 'H:/mishna-baalpe/work/asr'
MODEL_DIR = WORK + '/model-repo'
AUDIO_DIR = WORK + '/audio'
REF_JSON = WORK + '/ref_sherpa.json'
RESULTS_DIR = WORK + '/results'
PERF_LOCK = 'H:/mishna-baalpe/work/PERF_LOCK'
PORT = 8765
MOUNTS = [('/model/', MODEL_DIR), ('/audio/', AUDIO_DIR)]


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map, **{
        '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript',
        '.onnx': 'application/octet-stream', '.json': 'application/json', '.wav': 'audio/wav',
    })

    def translate_path(self, path):
        p = urllib.parse.unquote(path.split('?')[0].split('#')[0])
        for prefix, root in MOUNTS:
            if p.startswith(prefix):
                return os.path.join(root, p[len(prefix):].lstrip('/'))
        return os.path.join(REPO, p.lstrip('/'))

    def log_message(self, fmt, *args):
        pass


def start_server():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def normalize(text):
    text = re.sub(r'[^\w\s]', ' ', text or '')
    return [w for w in text.split() if w]


def wer(ref_words, hyp_words):
    # מרחק עריכה ברמת מילה
    n, m = len(ref_words), len(hyp_words)
    if n == 0:
        return 0.0 if m == 0 else 1.0
    prev = list(range(m + 1))
    for i in range(1, n + 1):
        cur = [i] + [0] * m
        for j in range(1, m + 1):
            cost = 0 if ref_words[i - 1] == hyp_words[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        prev = cur
    return prev[m] / n


def sherpa_word_starts(ref_entry):
    # sherpa מחזיר טוקנים וזמניהם בשניות; טוקן שמתחיל ברווח = תחילת מילה
    starts = []
    for tok, t in zip(ref_entry['tokens'], ref_entry['timestamps']):
        if tok.startswith(' ') or not starts:
            starts.append(t)
    return starts


def timing_diff(browser_words, ref_entry):
    # הפרש זמני התחלה בין מילים שנספרו זהה (כשמספר המילים זהה)
    ref_starts = sherpa_word_starts(ref_entry)
    if len(ref_starts) != len(browser_words):
        return None
    diffs = [abs(b['start'] - r) for b, r in zip(browser_words, ref_starts)]
    return {'mean_s': round(sum(diffs) / len(diffs), 3), 'max_s': round(max(diffs), 3)}


def run_accuracy(page, ref, suffix=''):
    rows = []
    for name in sorted(ref.keys()):
        r = page.evaluate('n => T.transcribe(n)', name.replace('.wav', suffix + '.wav'))
        ref_text = ref[name]['text']
        w = wer(normalize(ref_text), normalize(r['text']))
        rows.append({
            'file': name,
            'audio_sec': round(r['audioSec'], 2),
            'wer_vs_sherpa': round(w * 100, 2),
            'errors': round(w * len(normalize(ref_text))),
            'word_start_diff': timing_diff(r['words'], ref[name]),
            'exact_text': normalize(ref_text) == normalize(r['text']),
            'browser_text': r['text'],
            'sherpa_text': ref_text,
            'compute_ms': round(r['computeMs'], 1),
            'wall_ms': round(r['wallMs'], 1),
            'words_browser': len(r['words']),
            'words_sherpa': len(normalize(ref_text)),
        })
    return rows


def summarize_wer(rows):
    ref_total = sum(len(normalize(r['sherpa_text'])) for r in rows)
    err_total = sum(r['errors'] for r in rows)
    return (err_total / ref_total * 100) if ref_total else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--perf', action='store_true')
    ap.add_argument('--perf-only', action='store_true', help='רק מהירות (בלי בדיקת התאמה)')
    ap.add_argument('--k48', action='store_true', help='גם בדיקה בקלט 48kHz (קבצי *_48k.wav)')
    args = ap.parse_args()
    os.makedirs(RESULTS_DIR, exist_ok=True)
    if not args.perf and not args.perf_only:
        return run_all(args)
    # PERF_LOCK: מודיעים לסוכן אחר שנמדדת מהירות, וממתינים דקה שיעצור את ה-CPU שלו
    args.perf = True
    with open(PERF_LOCK, 'w', encoding='utf-8') as f:
        f.write('perf measurement by mtasr tests ' + time.strftime('%H:%M:%S') + '\n')
    try:
        time.sleep(60)
        return run_all(args)
    finally:
        try:
            os.remove(PERF_LOCK)
        except FileNotFoundError:
            pass


def run_all(args):
    with open(REF_JSON, encoding='utf-8') as f:
        ref = json.load(f)
    start_server()
    url = 'http://127.0.0.1:%d/mishna/asr/tests/test.html' % PORT
    out = {'when': time.strftime('%Y-%m-%d %H:%M:%S')}

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context()
        page = ctx.new_page()
        page.on('pageerror', lambda e: print('PAGE ERROR:', e, file=sys.stderr))
        page.goto(url)
        page.wait_for_function('window.T && T.ready()', timeout=60000)

        page.evaluate("caches.delete('mtasr-model-v1')")
        cold = page.evaluate('T.load()')
        page.reload()
        page.wait_for_function('window.T && T.ready()', timeout=60000)
        warm = page.evaluate('T.load()')
        out['load'] = {'cold': cold, 'warm': warm}
        print('טעינה קרה: %.0f ms, חמה: %.0f ms' % (cold['loadMs'], warm['loadMs']))

        if not args.perf_only:
            rows = run_accuracy(page, ref)
            out['accuracy'] = rows
            out['wer_total_pct'] = round(summarize_wer(rows), 2)
            out['exact_count'] = sum(1 for r in rows if r['exact_text'])
            for r in rows:
                print('%s  %5.1fs  WER %5.2f%%  %s  הפרש זמני מילים: %s' % (
                    r['file'], r['audio_sec'], r['wer_vs_sherpa'], 'זהה' if r['exact_text'] else 'שונה',
                    r['word_start_diff']))
            print('WER כולל: %.2f%%, זהה לחלוטין: %d/%d' % (out['wer_total_pct'], out['exact_count'], len(rows)))

            if args.k48:
                # קלט בקצב 48kHz (כמו מיקרופון): מאמתים את ה-resampler מול אותו ייחוס של 16kHz
                rows48 = run_accuracy(page, ref, suffix='_48k')
                out['accuracy_48k'] = rows48
                out['wer_48k_total_pct'] = round(summarize_wer(rows48), 2)
                print('48kHz: WER כולל %.2f%% מול sherpa ב-16kHz' % out['wer_48k_total_pct'])

        if args.perf:
            out['perf'] = run_perf(ctx, page, ref)

        ctx.close()
        browser.close()

    path = RESULTS_DIR + '/run-' + time.strftime('%Y%m%d-%H%M%S') + '.json'
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print('נשמר:', path)


def run_perf(ctx, page, ref):
    # הנעילה כבר קיימת (נוצרת ב-main). כאן רק מודדים.
    res = {}
    if True:
        names = sorted(ref.keys())
        # ריצה מלאה: RTF ושיא זיכרון (גם של תהליכי הדפדפן)
        peak = {'rss_mb': 0.0}
        stop = threading.Event()

        def sample():
            while not stop.is_set():
                total = 0
                for p in psutil.Process().children(recursive=True):
                    try:
                        if 'chrom' in p.name().lower():
                            total += p.memory_info().rss
                    except (psutil.Error, OSError):
                        pass
                peak['rss_mb'] = max(peak['rss_mb'], total / 1048576)
                time.sleep(0.5)

        th = threading.Thread(target=sample, daemon=True)
        th.start()
        full = [page.evaluate('n => T.transcribe(n)', n) for n in names]
        stop.set()
        th.join(timeout=2)
        audio = sum(r['audioSec'] for r in full)
        comp = sum(r['computeMs'] for r in full) / 1000
        wall = sum(r['wallMs'] for r in full) / 1000
        res['full'] = {'audio_sec': round(audio, 1), 'compute_sec': round(comp, 2),
                       'rtf_compute': round(comp / audio, 4), 'rtf_wall': round(wall / audio, 4),
                       'peak_chrome_rss_mb': round(peak['rss_mb'], 0),
                       'js_heap_mb_last': round(full[-1]['heapMB'] or 0, 1)}
        print('RTF (חישוב): %.3f, RTF (זמן קיר): %.3f, שיא RSS כרום: %.0f MB'
              % (comp / audio, wall / audio, peak['rss_mb']))

        # זרימה בזמן אמת: 4 קבצים בקצב אמת (100ms לחלק), מודדים זמן המתנה מסיום הדיבור
        lat = []
        for n in names[:4]:
            lat.append(page.evaluate('n => T.stream(n, 100, true)', n))
        res['stream_paced'] = {'files': [{'file': r['name'], 'latency_ms': round(r['latencyMs'], 1)} for r in lat],
                               'latency_avg_ms': round(sum(r['latencyMs'] for r in lat) / len(lat), 1),
                               'latency_max_ms': round(max(r['latencyMs'] for r in lat), 1)}
        print('זמן המתנה אחרי סיום הדיבור (ממוצע): %.0f ms' % res['stream_paced']['latency_avg_ms'])

        # מכשיר חלש: האטה של CPU פי 4 (CDP Emulation)
        cdp = ctx.new_cdp_session(page)
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        slow = [page.evaluate('n => T.transcribe(n)', n) for n in names[:3]]
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})
        s_audio = sum(r['audioSec'] for r in slow)
        s_comp = sum(r['computeMs'] for r in slow) / 1000
        res['throttled_x4'] = {'audio_sec': round(s_audio, 1), 'rtf_compute': round(s_comp / s_audio, 4)}
        print('RTF במכשיר חלש (x4): %.3f' % (s_comp / s_audio))
    return res


if __name__ == '__main__':
    main()
