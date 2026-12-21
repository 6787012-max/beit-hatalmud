# e2e_client_scenarios.py — תרחישי צד לקוח של "משנה בעל פה", מול תשובות שרת מדומות (Playwright route), בהגשה מקומית.
# לא פונה לאתר החי ולא למסד: כל בקשת Supabase נענית מקומית.
# תרחישים: ok_server, retry_502, disconnect, hang, mic, silence, reload, empty, engine_loading, no_words
# הרצה: python mishna/tests/e2e_client_scenarios.py --only retry_502,disconnect   (אפשר להריץ כמה תהליכים במקביל)
import json, os, sys, time, argparse
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
import e2e_playwright as E

AUDIO_OK = E.AUDIO_OK
AUDIO_SILENT = 'H:/mishna-baalpe/work/e2e/silence_48k.wav'
BODY = E.BODY
WORDS = [{'w': w, 'start': round(0.4 * i, 2), 'end': round(0.4 * i + 0.3, 2), 'conf': 0.9} for i, w in enumerate(BODY.split())]
OK_EVAL = {'transcript': BODY, 'words': WORDS, 'audioStored': True, 'foreign_script': False, 'model': 'zipformer', 'computeMs': 900}


class B(E.Backend):
    """שרת מדומה עם התנהגות תמלול מתוכנתת: handler(n, body) → ('ok', obj) | ('status', code, obj) | 'abort' | 'hang'."""
    def __init__(self, handler=None, hold_model=False):
        super().__init__()
        self.handler = handler or (lambda n, b: ('ok', OK_EVAL))
        self.eval_calls = 0
        self.starts = 0
        self.hold_model = hold_model
        self.model_missing = True
        self.practice = []                      # בקשות {action:'practice'}
        self.practice_calls = 0
        self.practice_handler = lambda n, body: ('ok', dict(OK_EVAL, practice=True))

    def handle(self, route, request):
        url = request.url
        if self.hold_model and url.startswith(E.MODEL_HOST):
            return  # נתקע בכוונה: המנוע נשאר "נטען"
        if '/rest/v1/rpc/mt_start_attempt' in url:
            self.starts += 1
        if '/functions/v1/mishna-eval' in url:
            body = json.loads(request.post_data or '{}')
            if body.get('action') == 'practice':
                self.practice.append(body)
                self.practice_calls += 1
                r = self.practice_handler(self.practice_calls, body)
                if r == 'hang':
                    return
                if r[0] == 'ok':
                    return E.ok_json(route, r[1])
                return route.fulfill(status=r[1], body=json.dumps(r[2]), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
            self.evaluate.append(body)
            if body.get('store_only'):
                return E.ok_json(route, {'transcript': '', 'audioStored': True, 'storeOnly': True})
            self.eval_calls += 1
            r = self.handler(self.eval_calls, body)
            if r == 'abort':
                return route.abort('failed')
            if r == 'hang':
                return
            if r[0] == 'ok':
                return E.ok_json(route, r[1])
            return route.fulfill(status=r[1], body=json.dumps(r[2]), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        return super().handle(route, request)


def launch(p, backend, audio=AUDIO_OK, mic_init=None, touch=False):
    browser = p.chromium.launch(headless=True, args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--use-file-for-fake-audio-capture=' + audio, '--autoplay-policy=no-user-gesture-required'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, permissions=['microphone'],
                              has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1)
    if mic_init:
        ctx.add_init_script(mic_init)
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    ctx.route('**/*', backend.handle)
    return browser, page, errors


def enter(page, port):
    page.goto('http://127.0.0.1:%d/mishna/index.html?code=123456' % port)
    page.fill('#code', '123456')
    page.fill('#nm', 'תלמיד בדיקה')
    page.click('#go')
    page.wait_for_selector('#start', timeout=20000)


def record(page, seconds=8):
    page.click('#start')
    page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(int(seconds * 1000))
    page.click('#stop')


def idb_has(page):
    return page.evaluate("""() => new Promise(res => {
      const q = indexedDB.open('mishna-pending', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('rec');
      q.onsuccess = () => { const r = q.result.transaction('rec').objectStore('rec').get('cur');
        r.onsuccess = () => { q.result.close(); res(!!r.result); }; r.onerror = () => res(null); };
      q.onerror = () => res(null); })""")


def last_finish(b):
    return (b.finish[-1].get('p_result') or {}) if b.finish else {}


def sc_ok_server(p, port):
    b = B()
    br, page, errors = launch(p, b)
    enter(page, port)
    priv = page.inner_text('#app')
    check('נוסח פרטיות חדש, בלי Gemini ובלי AI', 'שרת התמלול של המערכת' in priv and 'לא עוברת לשירות בינה מלאכותית חיצוני' in priv and 'AI' not in priv and 'Gemini' not in priv, '')
    check('ברירת מחדל של timeout בתמלול: 40 שניות', page.evaluate('() => MTS.EVAL_TIMEOUT_MS') == 40000)
    record(page)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    r = last_finish(b)
    check('שרת תקין: engine=server, words הועברו לתוצאה', r.get('engine') == 'server' and isinstance(r.get('words'), list) and len(r['words']) == len(WORDS), (r.get('engine'), len(r.get('words') or [])))
    check('שרת תקין: ציר הזמן והתזמון חושבו מ-words', bool(r.get('timing')) and r.get('hesitationCount') is not None, r.get('timing') and r['timing'].get('totalSec'))
    check('שרת תקין: הנוסח נבדק מול words (ציון טקסט גבוה)', r.get('textScore', 0) >= 90, r.get('textScore'))
    check('שרת תקין: בקשה אחת, הטקסט הצפוי לא נשלח', len(b.evaluate) == 1 and set(b.evaluate[0].keys()) == {'ticket', 'audio'}, list(b.evaluate[0].keys()))
    check('שרת תקין: המיקרופון נפתח לפני mt_start_attempt והתהליך הושלם', b.starts == 1, b.starts)
    txt = page.inner_text('#app')
    check('שרת תקין: בלי אזכור AI בתוצאה', 'AI' not in txt and 'Gemini' not in txt, '')
    check('שרת תקין: אין שגיאות קונסול', not errors, errors[:3])
    br.close()


def sc_retry_502(p, port):
    def h(n, body):
        if n <= 2:
            return ('status', 502, {'error': {'code': 'mt_ai_failed', 'message': 'x'}, 'audioStored': True})
        return ('ok', OK_EVAL)
    b = B(h)
    br, page, errors = launch(p, b)
    enter(page, port)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(8000); page.click('#stop')
    seen = set()
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            t = page.inner_text('#app')
        except Exception:
            t = ''
        for k in (2, 3):
            if 'ניסיון %d מתוך 4' % k in t:
                seen.add(k)
        if 'תוצאה:' in t:
            break
        page.wait_for_timeout(300)
    check('502 פעמיים ואז תקין: מסך חי "ניסיון 2 מתוך 4" ו"ניסיון 3 מתוך 4"', seen == {2, 3}, seen)
    check('502 פעמיים ואז תקין: נוצרה תוצאה ונשמרה', last_finish(b).get('engine') == 'server', len(b.finish))
    check('502 פעמיים ואז תקין: 3 בקשות תמלול, שמירה אחת', b.eval_calls == 3 and len(b.finish) == 1, (b.eval_calls, len(b.finish)))
    check('502 פעמיים ואז תקין: אין שגיאות קונסול', not errors, errors[:3])
    br.close()


def sc_disconnect(p, port):
    state = {'mode': 'abort'}
    b = B(lambda n, body: 'abort' if state['mode'] == 'abort' else ('ok', OK_EVAL))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('#again', timeout=90000)
    check('ניתוק: אחרי 4 ניסיונות מוצג כפתור "נסה לעבד שוב"', b.eval_calls == 4, b.eval_calls)
    check('ניתוק: הודעה שההקלטה שמורה', 'עדיין שמורה' in page.inner_text('#app'))
    check('ניתוק: ההקלטה שמורה ב-IndexedDB', idb_has(page) is True)
    state['mode'] = 'ok'
    page.click('#again')
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    check('ניתוק: אחרי חזרת הרשת "נסה לעבד שוב" מצליח', last_finish(b).get('engine') == 'server', b.eval_calls)
    page.wait_for_timeout(500)
    check('ניתוק: ההקלטה נמחקה מ-IndexedDB אחרי הצלחה', idb_has(page) is False)
    br.close()


def sc_hang(p, port):
    state = {'mode': 'hang'}
    b = B(lambda n, body: 'hang' if state['mode'] == 'hang' else ('ok', OK_EVAL))
    br, page, errors = launch(p, b)
    enter(page, port)
    # רק כדי לקצר את הבדיקה (ברירת המחדל 40 שניות נבדקת ב-ok_server). transcribe מעביר timeoutMs משלו (45 שנ׳ ומעלה), לכן עוטפים את evaluate.
    page.evaluate('() => { MTS.EVAL_TIMEOUT_MS = 3000; const f = MTS.evaluate; MTS.evaluate = (t, a, o) => f(t, a, Object.assign({}, o, { timeoutMs: 3000 })); }')
    record(page, 8)
    page.wait_for_selector('#again', timeout=120000)
    check('תקיעה: timeout בכל ניסיון, 4 בקשות, ואז כפתור', b.eval_calls == 4, b.eval_calls)
    check('תקיעה: מוצגת הודעה (לא נשאר תקוע)', 'לא ענה בזמן' in page.inner_text('#app'), page.inner_text('#app')[:80])
    state['mode'] = 'ok'
    page.click('#again')
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    check('תקיעה: אחרי שהשרת חוזר, הצלחה', len(b.finish) == 1)
    br.close()


MIC_INIT = """(() => {
  window.__mic = 'denied';
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = function (c) {
    const m = window.__mic;
    const err = n => Promise.reject(new DOMException('x', n));
    if (m === 'denied') return err('NotAllowedError');
    if (m === 'missing') return err('NotFoundError');
    if (m === 'busy') return err('NotReadableError');
    if (m === 'hang') return new Promise(() => {});
    return real(c);
  };
})();"""


def sc_mic(p, port):
    for mode, expect in [('denied', 'חסומה'), ('missing', 'לא נמצא מיקרופון'), ('busy', 'תפוס בתוכנה אחרת'), ('hang', 'ממתינים לאישור')]:
        b = B()
        br, page, errors = launch(p, b, mic_init=MIC_INIT)
        enter(page, port)
        page.evaluate("m => { window.__mic = m; }", mode)
        t0 = time.time()
        page.click('#start')
        page.wait_for_selector('#micRetry', timeout=20000)
        dt = time.time() - t0
        txt = page.inner_text('#app')
        check('מיקרופון %s: הודעה ברורה' % mode, expect in txt, txt[:70])
        if mode == 'hang':
            check('מיקרופון hang: ההסבר מופיע אחרי כ-8 שניות', 7 <= dt <= 12, round(dt, 1))
            check('מיקרופון hang: ההסבר כולל מנעול/מיקרופון ליד הכתובת', 'ליד כתובת האתר' in txt)
        check('מיקרופון %s: לא נפתח ניסיון (mt_start_attempt לא נקרא)' % mode, b.starts == 0, b.starts)
        page.evaluate("() => { window.__mic = 'ok'; }")
        page.click('#micRetry')
        page.wait_for_selector('#stop', timeout=30000)
        check('מיקרופון %s: אחרי אישור וניסיון חוזר ממשיכים, ניסיון אחד בלבד' % mode, b.starts == 1, b.starts)
        br.close()


def sc_silence(p, port):
    b = B()
    br, page, errors = launch(p, b, audio=AUDIO_SILENT)
    enter(page, port)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(5500)
    vis = page.evaluate("() => { const e = document.getElementById('noVoice'); return !!e && e.style.display !== 'none'; }")
    check('שקט: רמז "לא נשמע קול" מופיע אחרי 4 שניות', vis is True)
    page.click('#stop')
    page.wait_for_selector('#retake', timeout=30000)
    check('שקט: "המיקרופון לא קלט קול" ולא נשלח כלום', 'המיקרופון לא קלט קול' in page.inner_text('#app') and not b.evaluate and not b.finish, (len(b.evaluate), len(b.finish)))
    page.click('#retake')
    page.wait_for_selector('#stop', timeout=30000)
    check('שקט: "הקלט שוב" מקליט על אותו כרטיס (ניסיון אחד)', b.starts == 1, b.starts)
    br.close()


def sc_cut(p, port):
    b = B()
    br, page, errors = launch(p, b)
    enter(page, port)
    page.evaluate("() => { const f = MTA.Recorder.prototype.elapsed; MTA.Recorder.prototype.elapsed = function () { return f.call(this) + 12; }; }")
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(3000); page.click('#stop')
    page.wait_for_selector('#retake', timeout=30000)
    check('הקלטה קטועה: הודעה ברורה ולא נשלח כלום', 'חלק מההקלטה חסר' in page.inner_text('#app') and not b.evaluate and not b.finish, (len(b.evaluate), len(b.finish)))
    page.click('#useAnyway'); page.wait_for_selector('.mt-score', timeout=30000)
    check('הקלטה קטועה: "המשך בכל זאת" מעבד ושומר, ניסיון אחד', b.starts == 1 and len(b.finish) == 1, (b.starts, len(b.finish)))
    br.close()


def sc_decode(p, port):
    b = B()
    br, page, errors = launch(p, b)
    enter(page, port)
    page.evaluate("() => { const f = MTA.Recorder.prototype.decode; let n = 0; MTA.Recorder.prototype.decode = function () { return n++ ? f.call(this) : Promise.reject(new Error('x')); }; }")
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(3000); page.click('#stop')
    page.wait_for_selector('#redecode', timeout=30000)
    check('פענוח נכשל: ההקלטה נשמרת, ומוצע לעבד שוב', 'ההקלטה עדיין שמורה' in page.inner_text('#app') and not b.finish)
    page.click('#redecode'); page.wait_for_selector('.mt-score', timeout=30000)
    check('פענוח נכשל: העיבוד החוזר הצליח בלי להקליט שוב, ניסיון אחד', b.starts == 1 and len(b.finish) == 1, (b.starts, len(b.finish)))
    br.close()


def sc_lost_reply(p, port):
    b = B()
    br, page, errors = launch(p, b)
    enter(page, port)
    page.evaluate('''() => { let n = 0; MTS.finish = function () { n++; window.__fin = n;
      const e = new Error('x'); e.kind = n === 1 ? 'network' : 'mt_ticket_invalid'; return Promise.reject(e); }; }''')
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(3000); page.click('#stop')
    page.wait_for_selector('.mt-score', timeout=30000)
    check('תשובת השמירה אבדה: התוצאה מוצגת ולא "הניסיון פג"', page.evaluate('window.__fin') == 2, page.evaluate('window.__fin'))
    br.close()


def sc_empty(p, port):
    b = B(lambda n, body: ('ok', {'transcript': '', 'words': [], 'audioStored': True, 'foreign_script': False, 'model': 'zipformer', 'computeMs': 100}))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('#retake', timeout=60000)
    check('תמליל ריק: "המיקרופון לא קלט קול" + "הקלט שוב", בלי שמירת תוצאה', 'לא קלט קול' in page.inner_text('#app') and not b.finish and b.eval_calls == 1, (b.eval_calls, len(b.finish)))
    br.close()


def sc_reload(p, port):
    state = {'mode': 'abort'}
    b = B(lambda n, body: 'abort' if state['mode'] == 'abort' else ('ok', OK_EVAL))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('#again', timeout=90000)
    check('רענון: ההקלטה נשמרה לפני הרענון', idb_has(page) is True)
    state['mode'] = 'ok'
    page.goto('http://127.0.0.1:%d/mishna/index.html' % port)
    page.wait_for_selector('#pendGo', timeout=15000)
    check('רענון: בכניסה מוצע "יש הקלטה שלא עובדה"', 'יש הקלטה שלא עובדה' in page.inner_text('#app'))
    page.click('#pendGo')
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    r = last_finish(b)
    check('רענון: ההמשך שומר תוצאה עם אותו כרטיס, ויש words', b.finish and b.finish[-1].get('p_ticket') == E.TICKET and len(r.get('words') or []) == len(WORDS), (len(b.finish), len(r.get('words') or [])))
    page.wait_for_timeout(500)
    check('רענון: נמחקה אחרי הצלחה', idb_has(page) is False)
    page.goto('http://127.0.0.1:%d/mishna/index.html' % port)
    page.wait_for_selector('#go', timeout=15000); page.wait_for_timeout(800)
    check('רענון: אין הצעה חוזרת', page.query_selector('#pendGo') is None)
    # תפוגה: רשומה ישנה מ-24 שעות לא מוצעת
    page.evaluate("""() => new Promise(res => { const q = indexedDB.open('mishna-pending', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('rec');
      q.onsuccess = () => { const tx = q.result.transaction('rec', 'readwrite');
        tx.objectStore('rec').put({ticket: 'x'.repeat(64), wav: new Uint8Array(10), savedAt: Date.now() - 25 * 3600e3}, 'cur');
        tx.oncomplete = () => { q.result.close(); res(1); }; }; })""")
    page.goto('http://127.0.0.1:%d/mishna/index.html' % port)
    page.wait_for_selector('#go', timeout=15000); page.wait_for_timeout(1200)
    check('רענון: הקלטה בת יותר מ-24 שעות לא מוצעת ונמחקת', page.query_selector('#pendGo') is None and idb_has(page) is False)
    br.close()


def sc_engine_loading(p, port):
    b = B(hold_model=True)
    br, page, errors = launch(p, b)
    enter(page, port)
    page.wait_for_timeout(1500)
    banner = page.inner_text('#engBanner')
    t0 = time.time()
    page.click('#start')
    page.wait_for_selector('#stop', timeout=30000)
    txt_wait = 'מכינים את מנוע התמלול' in page.inner_text('body')
    check('מנוע עוד נטען: ממשיכים מיד, בלי מסך המתנה', 'נטען' in banner and not txt_wait and page.query_selector('#useServer') is None, banner[:40])
    page.wait_for_timeout(8000); page.click('#stop')
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    r = last_finish(b)
    check('מנוע עוד נטען: התמלול בשרת (fallback=not_ready)', r.get('engine') == 'server' and r.get('fallback') == 'not_ready', (r.get('engine'), r.get('fallback')))
    br.close()


def sc_no_words(p, port):
    b = B(lambda n, body: ('ok', {'transcript': BODY, 'audioStored': True, 'foreign_script': False}))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    r = last_finish(b)
    check('words חסר: התוצאה נבנית מהטקסט, בלי שגיאה', r.get('engine') == 'server' and r.get('words') is None and r.get('textScore', 0) >= 90, (r.get('words'), r.get('textScore')))
    check('words חסר: אין שגיאות קונסול', not errors, errors[:3])
    br.close()

# ---------- סבב 4: מהירות, תרגול דרך השרת, תור, טלפון ----------
UI_DIR = 'H:/mishna-baalpe/work/r4/ui'


def words_with_pause(after_idx, gap):
    """מילים רגילות (0.4 שנ׳ למילה, רווח 0.1), ועצירה של gap שניות אחרי המילה after_idx."""
    out, t = [], 0.4
    for i, w in enumerate(BODY.split()):
        w2 = w.strip('.,')
        out.append({'w': w2, 'start': round(t, 2), 'end': round(t + 0.35, 2), 'conf': 0.9})
        t += 0.45 + (gap if i == after_idx else 0)
    return out


def sc_pace(p, port):
    ws = words_with_pause(5, 3.2)
    ev = dict(OK_EVAL, words=ws)
    b = B(lambda n, body: ('ok', ev))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    txt = page.inner_text('#app')
    r = last_finish(b)
    pc = r.get('pace') or {}
    check('מהירות: נשמר pace בתוצאה (זמן כולל, מילים בדקה, עצירות)', bool(pc) and pc.get('wpm') and pc.get('totalSec') and pc.get('longCount') == 1, {k: pc.get(k) for k in ('wpm', 'totalSec', 'longCount')})
    check('מהירות: העצירה נמצאה אחרי המילה הנכונה מהנוסח (המילה השישית)', (pc.get('pauses') or [{}])[0].get('afterWord') == BODY.split()[5].strip('.,'), (pc.get('pauses') or [{}])[0].get('afterWord'))
    i_h = txt.find('מתוך'); i_p = txt.find('מהירות')
    check('תוצאה: "X מתוך Y מילים נאמרו נכון" מופיע לפני בלוק המהירות', 0 <= i_h < i_p, (i_h, i_p))
    check('תוצאה: המהירות בשורה או שתיים (זמן וקצב, ועצירה ארוכה)', 'מילים בדקה' in txt and 'עצירה ארוכה אחת' in txt and 'אחרי המילה "' + BODY.split()[5].strip('.,') + '"' in txt, '')
    n_pace = page.evaluate("() => document.querySelectorAll('.mt-pace li').length")
    check('תוצאה: בלוק המהירות לתלמיד הוא 2 שורות', n_pace == 2, n_pace)
    check('תוצאה: הציר מסמן את העצירה הארוכה', page.evaluate("() => document.querySelectorAll('.mt-tl-pause').length") == 1)
    check('תוצאה: בלי הסימון הישן של "אחרי מילה N" בתוך המשוב', 'בערך אחרי מילה' not in txt)
    check('מהירות: אין שגיאות קונסול', not errors, errors[:3])
    br.close()


def sc_pace_none(p, port):
    ev = dict(OK_EVAL, words=words_with_pause(5, 0.9))   # עצירה של 0.9 שנ׳: רגילה, לא מוצגת
    b = B(lambda n, body: ('ok', ev))
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    txt = page.inner_text('#app')
    pc = last_finish(b).get('pace') or {}
    check('עצירה של 0.9 שנ׳ לא מוצגת בכלל', pc.get('shownCount') == 0 and 'לא היו עצירות ארוכות' in txt, pc.get('shownCount'))
    br.close()


def sc_practice_server(p, port):
    b = B()
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    starts0, fin0, ev0 = b.starts, len(b.finish), len(b.evaluate)
    page.click('#freePr')
    page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(7000)
    page.click('#stop')
    page.wait_for_selector('text=התרגול לא נשמר', timeout=60000)
    txt = page.inner_text('#app')
    check('תרגול בשרת: בקשה אחת {action:practice, code, audio} בלי כרטיס', len(b.practice) == 1 and set(b.practice[0].keys()) == {'action', 'code', 'audio'} and b.practice[0]['code'] == '123456', [list(x.keys()) for x in b.practice])
    check('תרגול בשרת: לא נפתח ניסיון חדש ולא נשמרה תוצאה', b.starts == starts0 and len(b.finish) == fin0, (b.starts, len(b.finish)))
    check('תרגול בשרת: לא נשלחה בקשת תמלול של מבחן ולא store_only', len(b.evaluate) == ev0, (ev0, len(b.evaluate)))
    check('תרגול בשרת: מוצג "X מתוך Y מילים נאמרו נכון"', 'מתוך' in txt and 'נאמרו נכון' in txt, txt[:80])
    check('תרגול בשרת: נוסח הפרטיות/הסבר "לא נשמר ולא נספר"', 'לא נשמר במערכת' in txt)
    check('תרגול בשרת: ההקלטה לא נשמרה ב-IndexedDB', idb_has(page) is False)
    check('תרגול בשרת: אין שגיאות קונסול', not errors, errors[:3])
    page.click('#again')
    page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(5000); page.click('#stop')
    page.wait_for_selector('text=התרגול לא נשמר', timeout=60000)
    check('תרגול בשרת: "תרגול נוסף" עובד, בקשה שנייה', len(b.practice) == 2 and b.starts == starts0, (len(b.practice), b.starts))
    br.close()


def sc_practice_busy(p, port):
    def h(n, body):
        if n <= 2:
            return ('status', 503, {'error': {'code': 'mt_asr_busy', 'message': 'x'}, 'retryAfterSec': 5})
        return ('ok', dict(OK_EVAL, practice=True))
    b = B()
    b.practice_handler = h
    br, page, errors = launch(p, b)
    enter(page, port)
    record(page, 8)
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    page.click('#freePr')
    page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(6000); page.click('#stop')
    seen = ''
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            t = page.inner_text('#app')
        except Exception:
            t = ''
        if 'הרבה תלמידים מסיימים עכשיו' in t and not seen:
            seen = t
        if 'התרגול לא נשמר' in t:
            break
        page.wait_for_timeout(250)
    check('תרגול עמוס: מוצגת הודעה ברורה על עומס ועל ניסיון חוזר', 'הרבה תלמידים מסיימים עכשיו' in seen and 'מנסים שוב, ניסיון' in seen, seen[:120])
    check('תרגול עמוס: לא כתוב "ההקלטה שמורה" (בתרגול לא נשמר כלום)', 'ההקלטה שמורה' not in seen)
    check('תרגול עמוס: אחרי שתי דחיות, הצלחה בניסיון השלישי', b.practice_calls == 3, b.practice_calls)
    br.close()


def sc_queue_hint(p, port):
    b = B(lambda n, body: 'hang')
    br, page, errors = launch(p, b)
    enter(page, port)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(6000); page.click('#stop')
    page.wait_for_selector('#busyClock', timeout=30000)
    page.wait_for_timeout(1500)
    early = page.inner_text('#busyQueue')
    page.wait_for_timeout(7000)
    late = page.inner_text('#busyQueue')
    check('המתנה בתור: בהתחלה אין הודעת תור', early.strip() == '', early)
    check('המתנה בתור: אחרי 6 שניות מופיעה הודעה ברורה ("ממתינה בתור, אין צורך לעשות כלום")', 'ממתינה בתור' in late and 'אין צורך לעשות כלום' in late, late)
    br.close()


def sc_queue_busy_eval(p, port):
    def h(n, body):
        if n <= 1:
            return ('status', 503, {'error': {'code': 'mt_asr_busy', 'message': 'x'}, 'audioStored': True, 'retryAfterSec': 5})
        return ('ok', OK_EVAL)
    b = B(h)
    br, page, errors = launch(p, b)
    enter(page, port)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(6000); page.click('#stop')
    seen = ''
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            t = page.inner_text('#app')
        except Exception:
            t = ''
        if 'הרבה תלמידים מסיימים עכשיו' in t and not seen:
            seen = t
        if 'תוצאה:' in t:
            break
        page.wait_for_timeout(250)
    check('מבחן עמוס: הודעה "ההקלטה שמורה" וגם על העומס, ואז הצלחה', 'ההקלטה שמורה' in seen and 'הרבה תלמידים מסיימים עכשיו' in seen and len(b.finish) == 1, seen[:120])
    br.close()


def overflow(page):
    return page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")


def small_buttons(page):
    return page.evaluate("""() => Array.from(document.querySelectorAll('button:not([disabled])')).filter(b => b.offsetParent !== null && !b.classList.contains('mt-tl-w') && !b.classList.contains('mt-btn-sm'))
      .map(b => { const r = b.getBoundingClientRect(); return {t: (b.textContent || '').trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height)}; })
      .filter(x => x.h < 44 || x.w < 44)""")


def sc_ui_phone(p, port):
    os.makedirs(UI_DIR, exist_ok=True)
    ws = words_with_pause(5, 3.2)
    b = B(lambda n, body: ('ok', dict(OK_EVAL, words=ws)))
    br, page, errors = launch(p, b, touch=True)
    enter(page, port)
    o = overflow(page)
    check('טלפון 390x844: מסך הכניסה בלי גלילה לרוחב', o['sw'] <= o['cw'], o)
    page.screenshot(path=UI_DIR + '/01-enter.png', full_page=True)
    sb = small_buttons(page)
    check('טלפון: כפתורי הכניסה גדולים (לפחות 44 פיקסלים)', not sb, sb)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000)
    page.wait_for_timeout(2000)
    o = overflow(page)
    check('טלפון: מסך ההקלטה בלי גלילה לרוחב, כפתור "סיימתי" גדול ונראה', o['sw'] <= o['cw'] and not small_buttons(page), (o, small_buttons(page)))
    st = page.evaluate("() => { const r = document.getElementById('stop').getBoundingClientRect(); return {top: r.top, bottom: r.bottom, vh: innerHeight}; }")
    check('טלפון: כפתור "סיימתי" בתוך המסך בלי גלילה', 0 <= st['top'] and st['bottom'] <= st['vh'], st)
    page.screenshot(path=UI_DIR + '/02-recording.png')
    page.wait_for_timeout(5000); page.click('#stop')
    page.wait_for_selector('text=תוצאה:', timeout=60000)
    o = overflow(page)
    check('טלפון: מסך התוצאה בלי גלילה לרוחב', o['sw'] <= o['cw'], o)
    page.screenshot(path=UI_DIR + '/03-result.png', full_page=True)
    page.evaluate('window.scrollTo(0,0)')
    page.screenshot(path=UI_DIR + '/03-result-top.png')
    hl = page.evaluate("""() => { const h = document.querySelector('.mt-headline'); const r = h.getBoundingClientRect();
      const b = h.querySelector('b'); return {top: Math.round(r.top), bottom: Math.round(r.bottom), fs: parseFloat(getComputedStyle(b).fontSize), vh: innerHeight}; }""")
    check('טלפון: "X מתוך Y" גדול (מעל 28px) ונראה בלי גלילה', hl['fs'] >= 28 and hl['bottom'] < hl['vh'], hl)
    fs = page.evaluate("() => Array.from(document.querySelectorAll('.mt-pace li, .mt-list li, .mt-res-text')).map(e => parseFloat(getComputedStyle(e).fontSize))")
    check('טלפון: הטקסט קריא (גופן 15px ומעלה)', fs and min(fs) >= 15, min(fs) if fs else None)
    sb = small_buttons(page)
    check('טלפון: כפתורי התוצאה גדולים (44px ומעלה)', not sb, sb)
    page.click('#freePr')
    page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(5000); page.click('#stop')
    page.wait_for_selector('text=התרגול לא נשמר', timeout=60000)
    o = overflow(page)
    check('טלפון: מסך התרגול בלי גלילה לרוחב וכפתורים גדולים', o['sw'] <= o['cw'] and not small_buttons(page), (o, small_buttons(page)))
    page.screenshot(path=UI_DIR + '/04-practice.png', full_page=True)
    check('טלפון: אין שגיאות קונסול', not errors, errors[:3])
    br.close()
    # המתנה בתור
    b2 = B(lambda n, body: 'hang')
    br, page, errors = launch(p, b2, touch=True)
    enter(page, port)
    page.click('#start'); page.wait_for_selector('#stop', timeout=30000); page.wait_for_timeout(5000); page.click('#stop')
    page.wait_for_selector('#busyClock', timeout=30000); page.wait_for_timeout(8000)
    o = overflow(page)
    check('טלפון: מסך המתנה בתור בלי גלילה לרוחב והודעה גלויה', o['sw'] <= o['cw'] and 'ממתינה בתור' in page.inner_text('#busyQueue'), o)
    page.screenshot(path=UI_DIR + '/05-queue.png')
    br.close()

def sc_teacher_pace(p, port):
    """מסך הרב (הדגמה) בגודל טלפון: בלוק המהירות המלא, בלי גלישה לרוחב, צילום מסך."""
    os.makedirs(UI_DIR, exist_ok=True)
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://127.0.0.1:%d/mishna/teacher.html?demo=1' % port)
    page.wait_for_selector('.mt-card-item', timeout=20000)
    page.click('.mt-card-item')
    page.wait_for_selector('text=לוח המבחן', timeout=20000)
    page.click('[data-g="0"]')
    page.wait_for_selector('text=התקדמות', timeout=10000)
    page.click('[data-att="demo-att-0-0"]')
    page.wait_for_selector('.mt-overlay .mt-tl', timeout=10000)
    txt = page.inner_text('.mt-overlay')
    check('הרב: בלוק מהירות מפורט (זמן קריאה, מילים בדקה ברוטו ונטו, יעד)', 'זמן קריאה' in txt and 'מילים בדקה (כולל עצירות)' in txt and 'בלי העצירות שמוצגות' in txt, '')
    check('הרב: הספים והנימוק מוצגים', 'ספים (שניות שקט בין מילים)' in txt and 'עד שנייה היא קצב קריאה רגיל' in txt)
    check('הרב: "מילים נכונות X מתוך Y"', 'מילים נכונות' in txt and 'מתוך' in txt)
    o = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, ow: Math.max(...Array.from(document.querySelectorAll('.mt-overlay *')).map(e => e.getBoundingClientRect().right))})")
    check('הרב בטלפון: בלי גלישה לרוחב של הדף', o['sw'] <= o['cw'], o)
    page.screenshot(path=UI_DIR + '/06-teacher-attempt.png')
    check('הרב: אין שגיאות קונסול', not errors, errors[:3])
    browser.close()


SCEN = {'teacher_pace': sc_teacher_pace, 'pace': sc_pace, 'pace_none': sc_pace_none, 'practice_server': sc_practice_server, 'practice_busy': sc_practice_busy, 'queue_hint': sc_queue_hint, 'queue_busy_eval': sc_queue_busy_eval, 'ui_phone': sc_ui_phone, 'lost_reply': sc_lost_reply, 'decode': sc_decode, 'cut': sc_cut, 'ok_server': sc_ok_server, 'retry_502': sc_retry_502, 'disconnect': sc_disconnect, 'hang': sc_hang, 'mic': sc_mic,
        'silence': sc_silence, 'reload': sc_reload, 'empty': sc_empty, 'engine_loading': sc_engine_loading, 'no_words': sc_no_words}


def check(name, ok, detail=''):
    E.check(name, ok, detail)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default=','.join(SCEN))
    a = ap.parse_args()
    srv, port = E.start_static()
    with sync_playwright() as p:
        for name in a.only.split(','):
            try:
                SCEN[name](p, port)
            except Exception as ex:
                check('תרחיש %s קרס' % name, False, repr(ex)[:300])
    srv.shutdown()
    failed = [r for r in E.results if not r[1]]
    print('---')
    print('עברו: %d מתוך %d' % (len(E.results) - len(failed), len(E.results)))
    sys.exit(1 if failed else 0)
