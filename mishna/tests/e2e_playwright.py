# e2e_playwright.py — בדיקה מקצה לקצה של "משנה בעל פה" ב-Chromium headless (Playwright).
# מה נבדק:
#   1. הקלטה נכונה: המנוע במכשיר מתמלל (engine=browser), נשמר עותק לרב בלי Gemini (store_only).
#   2. הקלטה חתוכה (סוף המשנה חסר): המילים החסרות מסומנות, והציון נמוך.
#   3. המודל לא נטען (404): נפילה אוטומטית לשרת (engine=server).
#   4. מצב הדגמה: בלי בקשות לרשת חוץ, מסך הרב נפתח, מפת חום, הגשה ישנה נפתחת בלי שגיאה.
#   5. מידות: 390 / 820 / 1280 px בלי גלישה אופקית, ובלי שגיאות קונסול.
# הקלטה מזויפת: --use-file-for-fake-audio-capture מנגן קובץ WAV כמו מיקרופון.
# מודל: מתיקיית המודל המקומית ב-H (נשלח לדפדפן דרך route, בלי רשת חיצונית).
# הרצה: python mishna/tests/e2e_playwright.py [--only student,demo,layout]
import json, os, sys, threading, time, socket, functools, http.server, socketserver, argparse

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODEL_DIR = 'H:/mishna-baalpe/work/asr/model-repo'
AUDIO_OK = 'H:/mishna-baalpe/work/e2e/padded_ok_48k.wav'      # שתיקה של 3.5 שנ׳ + mishna_01.wav
AUDIO_CUT = 'H:/mishna-baalpe/work/e2e/padded_cut_48k.wav'    # שתיקה + הקלטה חתוכה (סוף המשנה חסר)
SHOTS = 'H:/mishna-baalpe/work/ui-shots'
MODEL_HOST = 'https://6787012-max.github.io/mtasr-model-he/'
TICKET = 'c' * 64
SERVER_TEXT = 'ערבי פסחים סמוך למנחה'

results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('ok   ' if ok else 'FAIL ') + name + '  [' + str(detail)[:160] + ']', flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_static():
    port = None
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    handler = functools.partial(Quiet, directory=ROOT)
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


class Backend:
    """RPC מדומה של Supabase. רושם את הבקשות כדי לבדוק אותן."""
    def __init__(self):
        self.finish = []
        self.evaluate = []
        self.appeals = []
        self.model_missing = False

    def handle(self, route, request):
        url = request.url
        if url.startswith(MODEL_HOST):
            return self.model(route, url)
        if '/rest/v1/rpc/mt_get_task' in url:
            return ok_json(route, {'id': 't1', 'title': 'משנה פסחים י, משנה א', 'source': 'בדיקה', 'allowStudy': True,
                                   'attemptsMax': 3, 'attemptsDone': 0, 'targetWpm': 100,
                                   'body': None})
        if '/rest/v1/rpc/mt_start_attempt' in url:
            return ok_json(route, {'ticket': TICKET, 'attemptId': 'a1', 'expiresAt': '2099-01-01T00:00:00Z',
                                   'title': 'משנה פסחים י, משנה א', 'source': 'בדיקה', 'body': BODY,
                                   'allowStudy': True, 'attemptsMax': 3, 'attemptsDone': 0, 'targetWpm': 100})
        if '/rest/v1/rpc/mt_finish_attempt' in url:
            self.finish.append(json.loads(request.post_data or '{}'))
            return ok_json(route, {'ok': True})
        if '/functions/v1/mishna-eval' in url:
            body = json.loads(request.post_data or '{}')
            self.evaluate.append(body)
            if body.get('store_only'):
                return ok_json(route, {'transcript': '', 'audioStored': True, 'foreign_script': False, 'storeOnly': True})
            return ok_json(route, {'transcript': SERVER_TEXT, 'audioStored': True, 'foreign_script': False})
        if '/rest/v1/rpc/mt_add_appeal' in url:
            self.appeals.append(json.loads(request.post_data or '{}'))
            return ok_json(route, {'ok': True})
        # כל השאר של Supabase: ריק (לא משפיע על הבדיקה)
        if '/rest/v1/' in url or '/auth/v1/' in url:
            return ok_json(route, [])
        return route.continue_()

    def model(self, route, url):
        if self.model_missing:
            return route.fulfill(status=404, body='missing', headers={'Access-Control-Allow-Origin': '*'})
        name = url[len(MODEL_HOST):].split('?')[0]
        path = os.path.join(MODEL_DIR, name)
        if not os.path.isfile(path):
            return route.fulfill(status=404, body='nope', headers={'Access-Control-Allow-Origin': '*'})
        ctype = 'application/json' if name.endswith('.json') else ('text/plain' if name.endswith('.txt') else 'application/octet-stream')
        with open(path, 'rb') as f:
            data = f.read()
        return route.fulfill(status=200, body=data, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': ctype})


def ok_json(route, obj):
    return route.fulfill(status=200, body=json.dumps(obj), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})


BODY = ('ערבי פסחים סמוך למנחה לא יאכל אדם עד שתחשך. ואפילו עני שבישראל לא יאכל עד שיסב. '
        'ולא יפחתו לו מארבעה כוסות של יין, ואפלו מן התמחוי.')


def run_student(p, port, audio, label, model_missing=False, wait_s=None):
    backend = Backend(); backend.model_missing = model_missing
    browser = p.chromium.launch(headless=True, args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--use-file-for-fake-audio-capture=' + audio, '--autoplay-policy=no-user-gesture-required'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, permissions=['microphone'])
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    ctx.route('**/*', backend.handle)
    url = 'http://127.0.0.1:%d/mishna/index.html?code=123456' % port
    page.goto(url)
    page.fill('#code', '123456')
    page.fill('#nm', 'תלמיד בדיקה')
    page.click('#go')
    page.wait_for_selector('#start', timeout=20000)
    # מחכים לטעינת המנוע (או לנפילה), ואז מתחילים
    t0 = time.time()
    while time.time() - t0 < 300:
        txt = page.inner_text('#engBanner') if page.query_selector('#engBanner') else ''
        if 'מוכן' in txt or 'לא נטען' in txt or 'לא תומך' in txt or 'אין מספיק' in txt:
            break
        page.wait_for_timeout(1000)
    banner = page.inner_text('#engBanner') if page.query_selector('#engBanner') else ''
    page.click('#start')
    page.wait_for_selector('#stop', timeout=30000)
    # מקליטים עד סוף ההקלטה המזויפת (קובץ קצר שמתנגן פעם אחת), ואז "סיימתי"
    dur = wait_s if wait_s else 15
    page.wait_for_timeout(int(dur * 1000))
    page.click('#stop')
    page.wait_for_selector('text=תוצאה:', timeout=120000)
    res = {'banner': banner, 'errors': errors, 'backend': backend, 'page': page, 'browser': browser}
    return res


def student_tests(p, port):
    # 1. הקלטה נכונה
    r = run_student(p, port, AUDIO_OK, 'correct', wait_s=15.5)
    b = r['backend']
    check('מנוע במכשיר נטען ומוכן לפני ההקלטה', 'מוכן' in r['banner'], r['banner'])
    check('סיום נשלח עם engine=browser', b.finish and b.finish[-1].get('p_result', {}).get('engine') == 'browser',
          b.finish[-1].get('p_result', {}).get('engine') if b.finish else 'no finish')
    check('שמירה לרב בלי תמלול בשרת (store_only)', any(e.get('store_only') for e in b.evaluate), b.evaluate[:1])
    res = b.finish[-1].get('p_result', {}) if b.finish else {}
    st = res.get('stats', {})
    # הבדיקה מוודאת שהצינור עובד (לא דיוק מוחלט): ההשמעה בדפדפן לא יציבה, ולכן הסף נמוך
    check('תמלול במכשיר מזהה חלק גדול מהמשנה', st.get('spokenWords', 0) >= 20 and st.get('correctWords', 0) >= 12, st)
    check('זמני מילים נשמרו (ציר זמן)', isinstance(res.get('words'), list) and len(res.get('words') or []) >= 10, len(res.get('words') or []))
    check('ציון סביר על הקלטה נכונה (המודל טועה בכמה מילים)', res.get('textScore', 0) >= 50, res.get('textScore'))
    check('אין שגיאות קונסול בהקלטה נכונה', not r['errors'], r['errors'][:3])
    page = r['page']
    shot(page, 'student_result_ok_390')
    r['browser'].close()

    # 2. הקלטה חתוכה: סוף המשנה חסר
    r2 = run_student(p, port, AUDIO_CUT, 'cut', wait_s=13.5)
    b2 = r2['backend']
    res2 = b2.finish[-1].get('p_result', {}) if b2.finish else {}
    check('חסרות מילים מסומנות כחסרות (missing)', res2.get('stats', {}).get('missingWords', 0) >= 1, res2.get('stats'))
    check('הציון יורד כשחסרות מילים', res2.get('textScore', 100) < 100, res2.get('textScore'))
    check('המילים שבסוף מסומנות כ"חסר" (miss) ולא כ"לא ברור"', any(d.get('k') == 'miss' for d in res2.get('display', [])) and not any(d.get('k') == 'unsure' and d.get('text', '').startswith('התמ') for d in res2.get('display', [])), [d.get('k') for d in res2.get('display', [])][-4:])
    r2['browser'].close()

    # 3. המודל לא נטען: נפילה לשרת
    r3 = run_student(p, port, AUDIO_OK, 'fallback', model_missing=True, wait_s=15.5)
    b3 = r3['backend']
    res3 = b3.finish[-1].get('p_result', {}) if b3.finish else {}
    check('נפילה לשרת כשהמודל לא נטען: engine=server', res3.get('engine') == 'server', res3.get('engine'))
    check('סיבת הנפילה נשמרה', bool(res3.get('fallback')), res3.get('fallback'))
    check('בשרת: בלי store_only (תמלול בשרת)', any(not e.get('store_only') for e in b3.evaluate), b3.evaluate[:1])
    check('בנפילה לשרת נשמר תמלול השרת', res3.get('transcript') == SERVER_TEXT, res3.get('transcript'))
    r3['browser'].close()


def demo_tests(p, port):
    browser = p.chromium.launch(headless=True, args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    page = ctx.new_page()
    errors, net = [], []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    def on_req(req):
        if not req.url.startswith('http://127.0.0.1'):
            net.append(req.url)
    page.on('request', on_req)
    page.goto('http://127.0.0.1:%d/mishna/index.html?demo=1' % port)
    page.wait_for_selector('#go', timeout=20000)
    page.click('#go')
    page.wait_for_selector('#start', timeout=20000)
    check('הדגמה: לא נשלחה שום בקשה לרשת חיצונית (תלמיד)', not net, net[:3])
    page.click('#start')
    page.wait_for_selector('text=תוצאה:', timeout=20000)
    check('הדגמה: מוצגת תוצאה לדוגמה', page.query_selector('text=תוצאה:') is not None)
    check('הדגמה: ציר זמן קיים', page.query_selector('.mt-tl') is not None)
    check('הדגמה: אין שגיאות קונסול (תלמיד)', not errors, errors[:3])
    shot(page, 'student_demo_390')
    browser.close()

    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={'width': 820, 'height': 1180})
    page = ctx.new_page()
    errors, net = [], []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda req: net.append(req.url) if not req.url.startswith('http://127.0.0.1') else None)
    page.goto('http://127.0.0.1:%d/mishna/teacher.html?demo=1' % port)
    page.wait_for_selector('.mt-card-item', timeout=20000)
    page.click('.mt-card-item')
    page.wait_for_selector('text=לוח המבחן', timeout=20000)
    check('הדגמה רב: לוח המבחן נטען', True)
    page.click('#heat')
    page.wait_for_selector('.mt-heat', timeout=20000)
    check('הדגמה רב: מפת חום מוצגת', page.query_selector('.mt-heat') is not None)
    page.click('[data-g="0"]')
    page.wait_for_selector('text=התקדמות', timeout=10000)
    check('הדגמה רב: פירוט תלמיד נפתח', True)
    page.click('[data-att="demo-att-0-0"]')
    page.wait_for_selector('.mt-overlay .mt-tl', timeout=10000)
    check('הדגמה רב: הגשה נפתחת עם ציר זמן', True)
    page.click('#close')
    # הגשה ישנה (בלי words ובלי זמנים) חייבת להיפתח בלי שגיאה
    page.click('text=תלמיד י')
    page.wait_for_selector('[data-att="demo-att-old"]', timeout=10000)
    page.click('[data-att="demo-att-old"]')
    page.wait_for_selector('.mt-overlay .mt-res-text', timeout=10000)
    page.click('#close')
    check('הדגמה רב: הגשה ישנה (בלי זמנים) נפתחת בלי שגיאה', True)
    check('הדגמה רב: אין בקשות לרשת חיצונית', not net, net[:3])
    check('הדגמה רב: אין שגיאות קונסול', not errors, errors[:3])
    shot(page, 'teacher_demo_820')
    browser.close()


def layout_tests(p, port):
    for w, h in [(390, 844), (820, 1180), (1280, 800)]:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={'width': w, 'height': h})
        page = ctx.new_page()
        errors = []
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        for path, label in [('/mishna/index.html?demo=1', 'student'), ('/mishna/teacher.html?demo=1', 'teacher')]:
            page.goto('http://127.0.0.1:%d%s' % (port, path))
            page.wait_for_timeout(800)
            if label == 'student':
                page.click('#go'); page.wait_for_selector('#start', timeout=20000); page.click('#start')
                page.wait_for_selector('text=תוצאה:', timeout=20000)
            else:
                page.wait_for_selector('.mt-card-item', timeout=20000)
                page.click('.mt-card-item')
                page.wait_for_selector('text=לוח המבחן', timeout=20000)
            over = page.evaluate('() => document.documentElement.scrollWidth - document.documentElement.clientWidth')
            check('בלי גלישה אופקית: %s %dpx' % (label, w), over <= 1, 'overflow=%s' % over)
            shot(page, 'layout_%s_%d' % (label, w))
        check('בלי שגיאות קונסול במידה %d' % w, not errors, errors[:3])
        browser.close()


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=False)


BODY_GLOBAL = BODY

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='student,demo,layout')
    a = ap.parse_args()
    srv, port = start_static()
    with sync_playwright() as p:
        if 'student' in a.only: student_tests(p, port)
        if 'demo' in a.only: demo_tests(p, port)
        if 'layout' in a.only: layout_tests(p, port)
    srv.shutdown()
    failed = [r for r in results if not r[1]]
    print('---')
    print('עברו: %d מתוך %d' % (len(results) - len(failed), len(results)))
    sys.exit(1 if failed else 0)
