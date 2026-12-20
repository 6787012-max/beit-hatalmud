# -*- coding: utf-8 -*-
"""מדידה על נתונים אמיתיים: מנוע התמלול בדפדפן (MTASR, Chromium headless) ומנוע ההשוואה (mishna-core + mishna-pron).

שלבים:
  0. טעינת הקטעים: corpus/segments_all.jsonl (ועוד daf_segments.jsonl אם יש בו שורות).
  1. חיתוך כל קטע מהשמע (ffmpeg, 16kHz מונו, שוליים של 0.3 שנ') והרצת מנוע הדפדפן עליו.
  2. השוואה לנוסח הקורא בשלושה מצבים: בלי הגייה ובלי סף; עם הגייה; עם הגייה וסף 0.3-0.9.
     הנחה: הקורא קרא נכון, לכן כל סימון טעות/חסר/תוספת הוא שווא.
  3. טעויות סינתטיות: לכל קטע ארבע גרסאות שגויות של הנוסח (נמחקה מילה, מילה מהמשנה אחרת,
     היפוך משמעות מהרשימה, הוכנסו 2-3 מילים), ובדיקה אם הסימון מופיע במקום הנכון.
  4. התפלגות conf: מילים שתאמו, סימוני שווא, וטעויות סינתטיות.
  5. מהירות: RTF וזמן המתנה בזרימה. לפני המדידה מושהים תהליכי run_tr_sel.py ו-transcribe_ts.py,
     ומחודשים תמיד (גם בכשל). בלי PERF_LOCK.

פלט: H:/mishna-baalpe/work/eval/real-eval-<תאריך>.json ודוח בעברית על המסך.
שימוש: python real-eval.py [--reuse-asr]   (--reuse-asr: משתמש בתמלול השמור, בלי להריץ מחדש)
"""
import argparse
import collections
import http.server
import json
import os
import random
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse

import psutil
from playwright.sync_api import sync_playwright

REPO = 'D:/_moved_from_C/projects/bht-baalpe-pro'
WORK = 'H:/mishna-baalpe/work'
EVAL = WORK + '/eval'
CLIPS = EVAL + '/clips'
SEGS = WORK + '/corpus/segments_all.jsonl'
DAF = WORK + '/corpus/daf_segments.jsonl'
AUDIO = 'H:/mishna-baalpe/audio'
MODEL_DIR = WORK + '/asr/model-repo'
BEAT_TASK = 'C:/phone-line/ext5_live/bg_task.py'
BEAT_ID = '20261220-154429'
PORT = 8766
BASE = 'http://127.0.0.1:%d' % PORT
MARGIN = 0.3
SEED = 20261220
THRS = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
BG_MARKERS = ('run_tr_sel.py', 'transcribe_ts.py')
KINDS = [('del', 'הוסיף (נמחקה מילה מהנוסח)'), ('rep', 'אמר אחרת (מילה ממשנה אחרת)'),
         ('rev', 'היפוך משמעות'), ('ins', 'השמיט (2-3 מילים נוספו לנוסח)')]
PRON_PAIRS = [frozenset(p) for p in (('ב', 'ו'), ('ת', 'ס'), ('ח', 'כ'), ('ט', 'ת'), ('ק', 'כ'))]
FIN = {'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ'}

# ---------- קוד הדפדפן: עטיפה קטנה סביב MTASR ו-MT (נשלח כקובץ JS לדף) ----------
EV_JS = r'''
(function () {
  'use strict';
  var FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  function nrm(s) {
    var w = String(s || "").replace(/[\u0591-\u05C7]/g, "").replace(/[׳״'"`’‘“”]/g, "").replace(/[^\u05D0-\u05EA0-9a-zA-Z]/g, "");
    return w.replace(/[ךםןףץ]/g, function (c) { return FIN[c]; }).toLowerCase();
  }
  function parseWav(buf) {
    var dv = new DataView(buf), off = 12, fmt = null, data = null;
    while (off + 8 <= buf.byteLength) {
      var id = String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
      var size = dv.getUint32(off + 4, true);
      if (id === 'fmt ') fmt = { channels: dv.getUint16(off + 10, true), sr: dv.getUint32(off + 12, true), bits: dv.getUint16(off + 22, true) };
      else if (id === 'data') { data = { start: off + 8, size: size }; break; }
      off += 8 + size + (size & 1);
    }
    if (!fmt || !data || fmt.bits !== 16 || fmt.sr !== 16000) throw new Error('WAV לא נתמך');
    var n = Math.floor(data.size / (2 * fmt.channels)), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var acc = 0;
      for (var c = 0; c < fmt.channels; c++) acc += dv.getInt16(data.start + (i * fmt.channels + c) * 2, true) / 32768;
      out[i] = acc / fmt.channels;
    }
    return out;
  }
  async function fetchClip(url) {
    var r = await fetch(url);
    if (!r.ok) throw new Error('לא נמצא קטע ' + url);
    return parseWav(await r.arrayBuffer());
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  window.EV = {
    supported: function () { return typeof MTASR !== 'undefined' && MTASR.supported(); },
    clearCache: function () { return caches.delete('mtasr-model-v1'); },
    load: async function () { var t0 = performance.now(); await MTASR.load(); return performance.now() - t0; },
    transcribe: async function (url) {
      var s = await fetchClip(url);
      var t0 = performance.now();
      var r = await MTASR.transcribe(s, 16000);
      return { text: r.text, words: r.words, audioSec: r.audioSec, computeMs: r.computeMs,
               wallMs: performance.now() - t0, clipSec: s.length / 16000 };
    },
    // זרימה בקצב אמת: נשלחים חלקים של chunkMs, ומודדים כמה אחרי סוף הדיבור מגיע הטקסט הסופי
    paced: async function (url, chunkMs) {
      var s = await fetchClip(url);
      var st = MTASR.createStream(16000);
      var chunk = Math.round(16 * chunkMs);
      var t0 = performance.now(), maxLag = 0;
      for (var off = 0; off < s.length; off += chunk) {
        var due = t0 + off / 16;
        var wait = due - performance.now();
        if (wait > 0) await sleep(wait);
        await st.accept(s.subarray(off, Math.min(s.length, off + chunk)), 16000);
        maxLag = Math.max(maxLag, performance.now() - due);
      }
      var end = t0 + s.length / 16;
      await st.finish();
      return { latencyMs: performance.now() - end, maxLagMs: maxLag, clipSec: s.length / 16000 };
    },
    // תמלול שמשאיר את ה-stream פתוח (לאימות מול נוסח ב-rescore)
    keep: {},
    transcribeKeep: async function (url) {
      var s = await fetchClip(url);
      var st = MTASR.createStream({ sampleRate: 16000 });
      await st.accept(s, 16000);
      var r = await st.finish({ keep: true });
      EV.keep[url] = st;
      return { text: r.text, words: r.words, audioSec: r.audioSec, computeMs: r.computeMs };
    },
    // אימות מול נוסח צפוי על פלטי ה-encoder השמורים (בלי הרצת המודל שוב)
    rescore: async function (url, expected, params) {
      var b = await EV.keep[url].rescore(expected, params);
      return { biasedText: b.biasedText, biasedWords: b.biasedWords, biasMs: b.biasMs, stats: b.stats };
    },
    closeAll: async function () {
      var urls = Object.keys(EV.keep);
      for (var i = 0; i < urls.length; i++) await EV.keep[urls[i]].close();
      EV.keep = {};
    },
    // השוואה: MT.diffTexts על כל פריט (או MT.diffVerified כשיש מילים מוטות). conf של כל מילה מתאים לפי הסדר (מילים ריקות מדולגות, כמו במנוע ההשוואה)
    diff: function (job) {
      var P = (window.MT && window.MT.pron) || null;
      return job.items.map(function (it) {
        var words = it.words || [];
        var r = it.biased ? MT.diffVerified(it.ref, words, it.biased, { confThreshold: job.thr })
                          : MT.diffTexts(it.ref, '', { words: words, confThreshold: job.thr });
        var gotNE = words.filter(function (w) { return nrm(w.w).length > 0; });
        var g = 0, mism = 0;
        var disp = r.display.map(function (d) {
          var o = { k: d.k, ei: (d.ei === undefined ? null : d.ei), text: d.text, got: d.got || null,
                    similar: !!d.similar, conf: null, why: null };
          if (d.k !== 'miss') {
            var gw = gotNE[g];
            if (gw) {
              o.conf = gw.conf;
              var gt = d.k === 'extra' ? d.text : d.got;
              if (gt && gt.trim() !== gw.w.trim()) mism++;
            } else { mism++; }
            g++;
          }
          if (d.k === 'ok' && d.pron && P) o.why = P.pronEq(nrm(d.text), nrm(d.got || ''), d.text).why;
          return o;
        });
        return { disp: disp, mism: mism, nGot: gotNE.length, used: g };
      });
    }
  };
})();
'''


# ---------- עזרים ----------
def nrm(s):
    s = re.sub('[\u0591-\u05c7]', '', s or '')
    s = re.sub('[׳״\'"`’‘“”]', '', s)
    s = re.sub('[^\u05d0-\u05ea0-9a-zA-Z]', '', s)
    return ''.join(FIN.get(c, c) for c in s).lower()


def ref_tokens(ref):
    # אותו חיתוך כמו mishna-core (מקף עברי = רווח, מילה שאחרי נרמול ריקה לא נספרת)
    return [w for w in (ref or '').replace('־', ' ').split() if nrm(w)]


_last_beat = [0.0]


def beat(text, force=False):
    now = time.time()
    if not force and now - _last_beat[0] < 240:
        return
    _last_beat[0] = now
    try:
        subprocess.run([sys.executable, BEAT_TASK, 'note', BEAT_ID, text],
                       capture_output=True, timeout=60)
    except Exception as e:  # דופק לא אמור להפיל מדידה
        print('דופק נכשל:', str(e)[:80], flush=True)


def read_jsonl(path):
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            if line.strip():
                out.append(json.loads(line))
    return out


def audio_path(file):
    num = file.replace('khl_', '')
    for name in (file, num):
        for ext in ('.mp3', '.wav', '.m4a'):
            p = os.path.join(AUDIO, name + ext)
            if os.path.exists(p):
                return p
    return None


def cut_clips(segs):
    os.makedirs(CLIPS, exist_ok=True)
    out = []
    for i, s in enumerate(segs):
        src = audio_path(s['file'])
        if src is None:
            out.append(None)
            continue
        start = max(0.0, s['start'] - MARGIN)
        dur = s['end'] + MARGIN - start
        name = 'c%03d_%s.wav' % (i, s['file'])
        dst = os.path.join(CLIPS, name)
        r = subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-ss', '%.3f' % start,
                            '-t', '%.3f' % dur, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', dst],
                           capture_output=True, text=True)
        if r.returncode != 0 or not os.path.exists(dst):
            raise RuntimeError('ffmpeg נכשל לקטע %d: %s' % (i, r.stderr[:200]))
        out.append({'idx': i, 'file': s['file'], 'url': '/clips/' + name, 'ref': s['ref'], 'dur': dur})
    return out


def pause_background():
    targets = []
    for p in psutil.process_iter(['cmdline']):
        try:
            c = ' '.join(p.info['cmdline'] or [])
        except psutil.Error:
            continue
        if any(m in c for m in BG_MARKERS):
            targets.append(p)
    paused = []
    for p in targets:
        try:
            family = [p] + p.children(recursive=True)
        except psutil.Error:
            family = [p]
        for q in family:
            try:
                q.suspend()
                paused.append(q)
            except psutil.Error:
                pass
    print('הושהו תהליכי רקע: %d' % len(paused), flush=True)
    return paused


def resume_background(paused):
    for q in paused:
        try:
            q.resume()
        except psutil.Error:
            pass
    print('תהליכי הרקע חודשו: %d' % len(paused), flush=True)


def busy_report():
    procs = []
    for p in psutil.process_iter(['name']):
        try:
            p.cpu_percent(None)
            procs.append(p)
        except psutil.Error:
            pass
    tot = psutil.cpu_percent(interval=3)
    cores = psutil.cpu_count() or 1
    rows = []
    for p in procs:
        try:
            rows.append((round(p.cpu_percent(None) / cores, 1), p.info['name'] or '?'))
        except psutil.Error:
            pass
    rows.sort(reverse=True)
    return {'cpu_total_pct': tot, 'top': rows[:3]}


# ---------- שרת מקומי לדפים ולקבצים ----------
EXT_MIME = {'.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript',
            '.onnx': 'application/octet-stream', '.json': 'application/json', '.wav': 'audio/wav'}
PAGES = {}
MOUNTS = [('/model/', MODEL_DIR), ('/clips/', CLIPS)]


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map, **EXT_MIME)

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path in PAGES:
            ctype, body = PAGES[path]
            data = body.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def translate_path(self, path):
        p = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        for prefix, root in MOUNTS:
            if p.startswith(prefix):
                return os.path.join(root, p[len(prefix):])
        return os.path.join(REPO, p.lstrip('/'))

    def log_message(self, fmt, *args):
        pass


def start_server():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()


def html_page(scripts):
    tags = ''.join('<script src="%s"></script>' % s for s in scripts)
    return ('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>eval</title></head><body>'
            '<script>window.MTASR_CONFIG = { MODEL_BASE: location.origin + "/model/" };</script>'
            + tags + '</body></html>')


PAGES['/__asr.html'] = ('text/html; charset=utf-8', html_page(['/mishna/asr/mtasr.js', '/__ev.js']))
PAGES['/__nopron.html'] = ('text/html; charset=utf-8', html_page(['/mishna/mishna-core.js', '/__ev.js']))
PAGES['/__pron.html'] = ('text/html; charset=utf-8', html_page(
    ['/mishna/mishna-pron-data.js', '/mishna/mishna-pron.js', '/mishna/mishna-core.js', '/__ev.js']))
PAGES['/__expected.html'] = ('text/html; charset=utf-8', html_page(
    ['/mishna/mishna-pron-data.js', '/mishna/mishna-pron.js', '/mishna/mishna-core.js', '/mishna/asr/mtasr.js', '/__ev.js']))
PAGES['/__ev.js'] = ('text/javascript; charset=utf-8', EV_JS)


def open_page(browser, path):
    pg = browser.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)[:200]))
    pg.goto(BASE + path)
    pg.wait_for_function('typeof window.EV !== "undefined"', timeout=60000)
    return pg, errors


# ---------- שלב 1: תמלול הקטעים במנוע הדפדפן ----------
def run_asr(avail):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            pg, errs = open_page(browser, '/__asr.html')
            pg.wait_for_function('EV.supported()', timeout=60000)
            pg.evaluate('EV.clearCache()')
            load_ms = pg.evaluate('EV.load()')
            print('טעינת מודל קרה: %.0f ms' % load_ms, flush=True)
            clips = []
            for c in avail:
                r = pg.evaluate('u => EV.transcribe(u)', BASE + c['url'])
                clips.append({'idx': c['idx'], 'file': c['file'], 'ref': c['ref'], 'text': r['text'],
                              'words': r['words'], 'audioSec': r['audioSec'], 'computeMs': r['computeMs'],
                              'wallMs': r['wallMs'], 'clipSec': r['clipSec']})
                beat('מנוע הדפדפן: %d מתוך %d קטעים' % (len(clips), len(avail)))
            paced = []
            for c in avail[:4]:
                r = pg.evaluate('([u, ms]) => EV.paced(u, ms)', [BASE + c['url'], 100])
                paced.append({'file': c['file'], 'latencyMs': r['latencyMs'], 'maxLagMs': r['maxLagMs'],
                              'clipSec': r['clipSec']})
                beat('זרימה בקצב אמת: נמדדו %d קטעים' % len(paced))
        finally:
            browser.close()
    if errs:
        print('שגיאות בדף התמלול:', errs[:3], flush=True)
    return {'load_ms': load_ms, 'clips': clips, 'paced': paced, 'page_errors': errs}


# ---------- סיווג ----------
def classify_sub(ref_raw, got_raw):
    e, g = nrm(ref_raw), nrm(got_raw)
    if e == g:
        return 'כתיב (זהה אחרי נרמול)'
    if len(e) == len(g):
        diffs = [(a, b) for a, b in zip(e, g) if a != b]
        if len(diffs) == 1:
            pair = frozenset(diffs[0])
            if pair in PRON_PAIRS:
                return 'הגייה (אותיות שההגייה מחליפה)'
            if pair <= frozenset('וי'):
                return 'כתיב (ו/י)'
            return 'תמלול (אות דומה)'
        return 'תמלול (כמה אותיות שונות)'
    if abs(len(e) - len(g)) == 1:
        return 'תמלול (אות נוספה או נשמטה)'
    return 'נוסח שונה (מילה אחרת)'


def anchors(disp):
    # לכל פריט: אינדקס המילה בנוסח שאליה הוא שייך (תוספת שייכת למילה הקודמת לה)
    last = -1
    for d in disp:
        if d['ei'] is not None:
            last = d['ei']
            yield d, d['ei']
        else:
            yield d, last


def detect(disp, lo, hi):
    dfn = uns = False
    for d, a in anchors(disp):
        if lo - 1 <= a <= hi + 1:
            if d['k'] in ('wrong', 'miss', 'extra'):
                dfn = True
            elif d['k'] == 'unsure':
                uns = True
    return dfn, uns


def has_error(disp, lo, hi):
    for d, a in anchors(disp):
        if d['k'] != 'ok' and lo - 2 <= a <= hi + 2:
            return True
    return False


def false_marks(disp, n_ref):
    rows = []
    for d in disp:
        k = d['k']
        if k == 'ok':
            continue
        if k == 'extra':
            anchor = -1
            for dd, a in anchors(disp):
                if dd is d:
                    anchor = a
                    break
            edge = anchor == -1 or anchor == n_ref - 1
            reason = 'שוליים: מילה מהקטע הסמוך נשמעה' if edge else 'תמלול: מילה נוספה'
            rows.append((k, reason, '—', nrm(d['text'])))
        elif k == 'miss':
            edge = d['ei'] in (0, n_ref - 1)
            reason = 'שוליים: מילה בקצה לא זוהתה' if edge else 'תמלול: מילה לא זוהתה'
            rows.append((k, reason, nrm(d['text']), '—'))
        else:
            rows.append((k, classify_sub(d['text'], d['got']), nrm(d['text']), nrm(d['got'] or '')))
    return rows


def pct_stats(xs):
    if not xs:
        return None
    xs = sorted(xs)
    n = len(xs)

    def q(p):
        return round(xs[min(n - 1, int(round(p * (n - 1))))], 3)
    return {'n': n, 'p10': q(0.10), 'p25': q(0.25), 'med': q(0.50), 'p75': q(0.75), 'p90': q(0.90)}


def pc(a, b):
    return round(100.0 * a / b, 1) if b else None


# ---------- וריאנטים סינתטיים ----------
def make_variants(asr, all_segs, deny_keys):
    partner = {}
    for key in sorted(deny_keys):
        a, b = key.split('|')
        partner.setdefault(a, b)
    pool = []
    for s in all_segs:
        for w in ref_tokens(s['ref']):
            pool.append((s['file'], w))
    out = []
    na = collections.Counter()
    for ci, c in enumerate(asr['clips']):
        T = ref_tokens(c['ref'])
        rng = random.Random(SEED + c['idx'])
        content = [p for p, w in enumerate(T) if len(nrm(w)) >= 2]
        others = [w for f, w in pool if f != c['file']]

        def add(kind, alt, lo, hi):
            out.append({'clip': ci, 'kind': kind, 'alt': ' '.join(alt), 'lo': lo, 'hi': hi})

        if content:
            p = rng.choice(content)
            add('del', T[:p] + T[p + 1:], p, p)
            p = rng.choice(content)
            w = rng.choice(others)
            while nrm(w) == nrm(T[p]):
                w = rng.choice(others)
            alt = list(T)
            alt[p] = w
            add('rep', alt, p, p)
        else:
            na['del/rep'] += 1
        cands = [p for p, w in enumerate(T) if nrm(w) in partner]
        if cands:
            p = rng.choice(cands)
            alt = list(T)
            alt[p] = partner[nrm(T[p])]
            add('rev', alt, p, p)
        else:
            na['rev'] += 1
        k = rng.choice([2, 3])
        pos = rng.randint(0, len(T))
        ins = [rng.choice(others) for _ in range(k)]
        add('ins', T[:pos] + ins + T[pos:], pos, pos + k - 1)
    return out, dict(na)


# ---------- שלבים 2-4: השוואה, טעויות סינתטיות, conf ----------
def run_eval(asr, all_segs):
    base_items_clips = asr['clips']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            pa, ea = open_page(browser, '/__nopron.html')
            pb, eb = open_page(browser, '/__pron.html')
            if pa.evaluate('!!(window.MT && window.MT.pron)') or not pb.evaluate('!!(window.MT && window.MT.pron)'):
                raise RuntimeError('טעינת כללי ההגייה לא כמצופה')
            deny_keys = pb.evaluate('Object.keys(window.MT.pron.DENY)')
            modes = [('a', 'בלי הגייה, בלי סף', pa, 0.0), ('b', 'עם הגייה, בלי סף', pb, 0.0)]
            modes += [('c%.1f' % t, 'הגייה + סף %.1f' % t, pb, t) for t in THRS]

            base_items = [{'ref': c['ref'], 'words': c['words']} for c in base_items_clips]
            base = {}
            for key, label, pg, thr in modes:
                base[key] = pg.evaluate('j => EV.diff(j)', {'thr': thr, 'items': base_items})
                beat('השוואה במצב %s' % key)

            # בקרת יישור: מספר המילים בנוסח שהמנוע סימן חייב להתאים לספירה שלנו
            align_bad = sum(1 for disp, c in zip(base['b'], base_items_clips)
                            if sum(1 for d in disp['disp'] if d['ei'] is not None) != len(ref_tokens(c['ref'])))

            variants, na = make_variants(asr, all_segs, deny_keys)
            vres = {}
            for key, label, pg, thr in modes:
                items = [{'ref': v['alt'], 'words': base_items_clips[v['clip']]['words']} for v in variants]
                vres[key] = pg.evaluate('j => EV.diff(j)', {'thr': thr, 'items': items})
                beat('טעויות סינתטיות במצב %s' % key)
        finally:
            browser.close()

    # ----- שלב 2 -----
    stats2 = {}
    for key, label, pg, thr in modes:
        disps = [x['disp'] for x in base[key]]
        cnt = collections.Counter(d['k'] for disp in disps for d in disp)
        ref_n = sum(1 for disp in disps for d in disp if d['ei'] is not None)
        stats2[key] = {'label': label, 'ref_n': ref_n, 'ok': cnt['ok'], 'wrong': cnt['wrong'],
                       'unsure': cnt['unsure'], 'miss': cnt['miss'], 'extra': cnt['extra'],
                       'mism': sum(x['mism'] for x in base[key])}

    # סימוני שווא שנשארו אחרי כללי ההגייה (מצב b), עם סיבה משוערת
    fm = collections.Counter()
    for x, c in zip(base['b'], base_items_clips):
        disp = x['disp']
        n_ref = sum(1 for d in disp if d['ei'] is not None)
        for row in false_marks(disp, n_ref):
            fm[row] += 1
    top_false = [{'k': k, 'reason': r, 'ref': a, 'heard': g, 'n': n}
                 for (k, r, a, g), n in fm.most_common(15)]

    # הכללים שפעלו על הקריאה האמיתית (מצב b): כמה מילים נקבלו בגלל כל כלל
    real_rules = collections.Counter()
    for x in base['b']:
        for d in x['disp']:
            if d['k'] == 'ok' and d['why']:
                real_rules[d['why']] += 1

    # ----- שלב 3 -----
    def cls_counts(key):
        res = collections.defaultdict(lambda: collections.Counter())
        whys = collections.Counter()
        for v, disp in zip(variants, vres[key]):
            bdisp = base[key][v['clip']]['disp']
            if has_error(bdisp, v['lo'], v['hi']):
                res[v['kind']]['invalid_baseline'] += 1
                continue
            res[v['kind']]['valid'] += 1
            dfn, uns = detect(disp['disp'], v['lo'], v['hi'])
            if dfn:
                res[v['kind']]['def'] += 1
            elif uns:
                res[v['kind']]['uns'] += 1
            else:
                res[v['kind']]['sw'] += 1
                if v['kind'] in ('rep', 'rev'):
                    for d in disp['disp']:
                        if d['ei'] == v['lo'] and d['k'] == 'ok':
                            whys[d['why'] or 'זהה/כתיב'] += 1
        return res, whys

    step3 = {}
    swallow_whys = {}
    for key, label, pg, thr in modes:
        res, whys = cls_counts(key)
        step3[key] = {k: dict(v) for k, v in res.items()}
        if key == 'b':
            swallow_whys = dict(whys.most_common())

    # ----- שלב 4: conf -----
    conf_eq = [d['conf'] for x in base['b'] for d in x['disp'] if d['k'] == 'ok' and d['conf'] is not None]
    conf_false = [d['conf'] for x in base['b'] for d in x['disp']
                  if d['k'] in ('wrong', 'unsure') and d['conf'] is not None]
    conf_syn_flag, conf_syn_sw = [], []
    for v, disp in zip(variants, vres['b']):
        if v['kind'] not in ('rep', 'rev'):
            continue
        for d in disp['disp']:
            if d['ei'] == v['lo'] and d['conf'] is not None:
                (conf_syn_sw if d['k'] == 'ok' else conf_syn_flag).append(d['conf'])

    # ----- שילוב ספים (שלב 2 וגם 3 לכל ספ) -----
    thr_rows = []
    for t in THRS:
        key = 'c%.1f' % t
        s2 = stats2[key]
        allk = collections.Counter()
        for kind, _ in KINDS:
            for o, n in step3[key].get(kind, {}).items():
                allk[o] += n
        valid = allk['valid']
        thr_rows.append({'thr': t,
                         'false_def_pct': pc(s2['wrong'], s2['ref_n']),
                         'false_unsure_pct': pc(s2['unsure'], s2['ref_n']),
                         'syn_def_pct': pc(allk['def'], valid), 'syn_uns_pct': pc(allk['uns'], valid),
                         'syn_sw_pct': pc(allk['sw'], valid)})

    return {'stats2': stats2, 'top_false': top_false, 'real_rules': dict(real_rules.most_common()),
            'align_bad_clips': align_bad, 'na': na, 'n_variants': len(variants),
            'step3': step3, 'swallow_whys_b': swallow_whys,
            'conf': {'eq': pct_stats(conf_eq), 'false': pct_stats(conf_false),
                     'syn_flagged': pct_stats(conf_syn_flag), 'syn_swallowed': pct_stats(conf_syn_sw)},
            'thr_rows': thr_rows, 'deny_keys_n': len(deny_keys), 'page_errors': ea + eb}


def speed_summary(asr):
    clips = asr['clips']
    audio = sum(c['audioSec'] for c in clips)
    comp = sum(c['computeMs'] for c in clips) / 1000.0
    wall = sum(c['wallMs'] for c in clips) / 1000.0
    return {'n_clips': len(clips), 'audio_sec': round(audio, 1), 'compute_sec': round(comp, 2),
            'rtf_compute': round(comp / audio, 4) if audio else None,
            'rtf_wall': round(wall / audio, 4) if audio else None,
            'load_cold_ms': round(asr['load_ms']), 'paced': asr['paced']}


def print_report(res, sp, n_avail, missing, n_daf, busy, seg_total):
    print('\n===== דוח המדידה =====')
    print('קטעים: %d בסך הכול, עם שמע ונמדדו: %d, בלי שמע: %d. מתוך תור ה-daf: %d' % (
        seg_total, n_avail, len(missing), n_daf))
    print('עומס מעבד לפני ואחרי ההשהיה (לפני המדידה):', busy)
    print('\nשלב 2: סימונים מול נוסח שהקורא קרא נכון (הכול שווא)')
    print('%-6s %-22s %8s %8s %8s %8s %8s %8s' % ('מצב', 'תיאור', 'מילים', 'נכון%', 'טעות%', 'לא-ברור%', 'חסר%', 'תוספת%'))
    for key, s in res['stats2'].items():
        n = s['ref_n']
        print('%-6s %-22s %8d %8s %8s %8s %8s %8s' % (
            key, s['label'], n, pc(s['ok'], n), pc(s['wrong'], n), pc(s['unsure'], n),
            pc(s['miss'], n), pc(s['extra'], n)))
    print('אי-התאמה ביישור (מספר קטעים שבהם ספירת המילים לא תאמה):', res['align_bad_clips'])
    print('\nהסימונים השכיחים שנשארו אחרי מצב b (15 הראשונים):')
    for r in res['top_false']:
        print('  %2d× | %-9s | נוסח: %-12s | נשמע: %-12s | %s' % (r['n'], r['k'], r['ref'] or '—', r['heard'] or '—', r['reason']))
    print('\nכללי הגייה שפעלו על הקריאה האמיתית (מצב b):', res['real_rules'])

    print('\nשלב 3: טעויות סינתטיות (ודאית = def, לא ברור = uns, נבלעה = sw), בתוך חלון של 1-2 מילים')
    head = '%-6s' % 'מצב'
    for kind, _ in KINDS:
        head += ' | %-6s n  def%%  uns%%  sw%%' % kind
    print(head)
    for key in res['step3']:
        line = '%-6s' % key
        for kind, _ in KINDS:
            c = res['step3'][key].get(kind, {})
            v = c.get('valid', 0)
            line += ' | %-6s %2d %5s %5s %5s' % (kind, v, pc(c.get('def', 0), v), pc(c.get('uns', 0), v), pc(c.get('sw', 0), v))
        print(line)
    print('בקרה: בלי שינוי, מצב b:', 'הוחלפו/נמחקו/הוכנסו', res['n_variants'], 'גרסאות; לא נוצרו:', res['na'])
    print('מילים שנבלעו בכללי הגייה במצב b:', res['swallow_whys_b'])

    print('\nשלב 4: conf (ממוצע הסתברות הטוקנים במילה), מצב b:')
    for name, v in res['conf'].items():
        print('  %-14s %s' % (name, v))
    print('\nסף (שלב 2 + שלב 3):')
    print('%-5s %10s %10s %10s %10s %10s' % ('סף', 'שווא-ודאי%', 'שווא-לא-ברור%', 'טעות-ודאית%', 'טעות-לא-ברור%', 'נבלע%'))
    for r in res['thr_rows']:
        print('%-5s %10s %10s %10s %10s %10s' % (r['thr'], r['false_def_pct'], r['false_unsure_pct'],
                                                 r['syn_def_pct'], r['syn_uns_pct'], r['syn_sw_pct']))

    print('\nשלב 5: מהירות (מנוע הדפדפן, Chromium headless, מעבד בלי עבודות רקע)')
    print('  קטעים: %d, אודיו: %s שנ\', חישוב: %s שנ\'' % (sp['n_clips'], sp['audio_sec'], sp['compute_sec']))
    print('  RTF (חישוב): %s, RTF (זמן קיר): %s, טעינה קרה: %s ms' % (sp['rtf_compute'], sp['rtf_wall'], sp['load_cold_ms']))
    for p in sp['paced']:
        print('  זרימה %-16s זמן המתנה אחרי סוף הדיבור: %.0f ms, פיגור מקסימלי: %.0f ms' % (
            p['file'], p['latencyMs'], p['maxLagMs']))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--reuse-asr', action='store_true')
    args = ap.parse_args()
    os.makedirs(EVAL, exist_ok=True)
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg לא נמצא')
    segs_main = read_jsonl(SEGS)
    segs_daf = read_jsonl(DAF)
    segs = segs_main + segs_daf
    print('קטעים: %d מהקורא + %d מ-daf_segments' % (len(segs_main), len(segs_daf)), flush=True)
    clips = cut_clips(segs)
    avail = [c for c in clips if c]
    missing = sorted(set(segs[i]['file'] for i, c in enumerate(clips) if c is None))
    print('קטעים עם שמע: %d, בלי שמע: %d (קבצים: %d)' % (len(avail), len(segs) - len(avail), len(missing)), flush=True)
    if not avail:
        sys.exit('אין קטעים עם שמע')
    start_server()
    beat('נחתכו %d קטעים, מתחילים מדידה' % len(avail), force=True)

    busy = None
    paused = pause_background()
    try:
        busy = busy_report()
        asr_path = EVAL + '/asr_out.json'
        if args.reuse_asr and os.path.exists(asr_path):
            with open(asr_path, encoding='utf-8') as f:
                asr = json.load(f)
        else:
            asr = run_asr(avail)
            with open(asr_path, 'w', encoding='utf-8') as f:
                json.dump(asr, f, ensure_ascii=False)
        sp = speed_summary(asr)
        res = run_eval(asr, segs)
    finally:
        resume_background(paused)

    stamp = time.strftime('%Y%m%d-%H%M%S')
    out = {'when': stamp, 'segments': len(segs), 'segments_daf': len(segs_daf), 'with_audio': len(avail),
           'missing_audio_files': missing, 'speed': sp, 'eval': res, 'busy_before': busy}
    path = EVAL + '/real-eval-%s.json' % stamp
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1, default=str)
    print_report(res, sp, len(avail), missing, len(segs_daf), busy, len(segs))
    print('\nנשמר:', path, flush=True)
    beat('המדידה הסתיימה, הדוח נשמר', force=True)


if __name__ == '__main__':
    main()
