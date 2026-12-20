# -*- coding: utf-8 -*-
"""בודק שפירוק הנוסח לטוקנים בדפדפן (BPE מ-model.json) זהה לפירוק sentencepiece בפייתון.
שימוש: python tokenize_check.py
"""
import glob
import re
import sys

import sentencepiece as spm
from playwright.sync_api import sync_playwright

sys.path.insert(0, __file__.rsplit('\\', 1)[0] if '\\' in __file__ else '.')
import run_browser_tests as rbt  # noqa: E402

SP = spm.SentencePieceProcessor(model_file='D:/models/zipformer-he/bpe.model')
NIKUD = re.compile('[\u0591-\u05C7]')


def normalize_words(text):
    text = NIKUD.sub('', text)
    words = []
    for raw in text.split():
        w = re.sub(r'[^\u05D0-\u05EAa-zA-Z0-9]', '', raw)
        if w:
            words.append(w)
    return ' '.join(words)


def samples_from_sources():
    out = []
    for path in sorted(glob.glob('C:/projects/mishna-yomit/sources/*/mishnah_plain.txt'))[:6]:
        with open(path, encoding='utf-8') as f:
            for line in f:
                line = re.sub(r'^\s*\d+\.\s*', '', line.strip())
                if len(line) > 20:
                    out.append(line)
                if len(out) >= 40:
                    return out
    return out


def main():
    rbt.start_server()
    texts = samples_from_sources()
    texts += ['ערבי פסחים סמוך למנחה', 'הכותב שתי אותיות', 'נשבעין', 'בית שמאי אומרים']
    bad = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_context().new_page()
        page.goto('http://127.0.0.1:%d/mishna/asr/tests/test.html' % rbt.PORT)
        page.wait_for_function('window.T && T.ready()', timeout=60000)
        page.evaluate('T.load()')
        for t in texts:
            norm = normalize_words(t)
            want = SP.encode(norm, out_type=int)
            got = page.evaluate('t => T.tokenize(t)', norm)
            if want != got:
                bad += 1
                if bad <= 3:
                    print('אי-התאמה:', norm[:60], '\n  sp:', want[:20], '\n  js:', got[:20])
        browser.close()
    print('נוסחים שנבדקו: %d, זהים: %d, שונים: %d' % (len(texts), len(texts) - bad, bad))
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
