# -*- coding: utf-8 -*-
"""בדיקת ההטיה מול נוסח צפוי: נוסח נכון, נוסח עם מילה מוחלפת, נוסח עם מילה מיותרת. מודד זמן.
שימוש: python bias_check.py
"""
import re
import sys
import time

from playwright.sync_api import sync_playwright

sys.path.insert(0, '.')
import run_browser_tests as rbt  # noqa: E402

AUDIO = rbt.AUDIO_DIR


def read_text(name):
    with open(AUDIO + '/' + name.replace('.wav', '.txt'), encoding='utf-8') as f:
        return f.read().strip()


def main():
    rbt.start_server()
    names = ['mishna_01.wav', 'mishna_03.wav', 'mishna_07.wav']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_context().new_page()
        page.on('pageerror', lambda e: print('PAGE ERROR:', e, file=sys.stderr))
        page.goto('http://127.0.0.1:%d/mishna/asr/tests/test.html' % rbt.PORT)
        page.wait_for_function('window.T && T.ready()', timeout=60000)
        page.evaluate('T.load()')
        for n in names:
            true_text = read_text(n)
            words = true_text.split()
            swapped = words[:]
            swapped[len(words) // 2] = 'שלום'
            extra = words[:len(words) // 2] + ['כאן'] + words[len(words) // 2:]
            for label, exp in [('נכון', true_text), ('מילה הוחלפה', ' '.join(swapped)), ('מילה נוספה', ' '.join(extra))]:
                t0 = time.time()
                r = page.evaluate('([n, e]) => T.transcribeExpected(n, e, null, false)', [n, exp])
                dt = time.time() - t0
                b = r['biased']
                marker = ''
                if label == 'מילה הוחלפה':
                    marker = 'שלום בתוצאה: %s' % ('כן' if 'שלום' in b['biasedText'].split() else 'לא')
                if label == 'מילה נוספה':
                    marker = 'כאן בתוצאה: %s' % ('כן' if 'כאן' in b['biasedText'].split() else 'לא')
                print('%s | %-12s | %s | הטיה %.0f ms לשנייה של דיבור: %.3f | %s' % (
                    n, label, marker, b['biasMs'], b['biasMs'] / 1000 / r['free']['audioSec'], b['stats']))
        browser.close()


if __name__ == '__main__':
    main()
