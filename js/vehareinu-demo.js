// הדגמה "והראנו בבנינו": כפתור למשתמשים מורשים (לפי מספר משתמש), ופתיחה במסך מלא בתוך המערכת.
// ההדגמה לא בריפו (האתר ציבורי). היא בדלי פרטי של Supabase Storage בשם vehareinu-demo.
// הקוד מושך את ה-HTML כטקסט עם הכניסה של המשתמש המחובר, מזריק לו שני משתנים
// (window.KB_NAV0 ו-window.KB_FILES עם קישורים חתומים), ומציג אותו ב-iframe עם srcdoc
// ו-sandbox בלי allow-same-origin: אין לו גישה לאחסון, למסד או לחלון האב.
(function () {
  'use strict';
  var BUCKET = 'vehareinu-demo';
  var MAIN = 'vehareinu.html';
  var TTL = 7200;                                       // שעתיים; מחדשים בכל פתיחה
  // מספרי משתמש (profiles.id) של המורשים: הרב וינברג (צבי וינברג) ומנהל המכינה (יוסף).
  var ALLOW_IDS = ['32f84274-a2e7-4929-b9f2-cd9c9258b2cc', 'efb7ba7d-3f92-4c36-957a-e3b18ad6882a'];
  var OVERLAY_ID = 'vhDemoOverlay';
  var TITLE = 'והראנו בבנינו - הדגמה';
  var storageOverride = null;                           // לבדיקות בלבד

  var FILE_KEYS = ['video.mp4'];
  for (var i = 1; i <= 36; i++) FILE_KEYS.push('booklet/p' + (i < 10 ? '0' + i : String(i)) + '.jpg');

  function allowList() { return Array.isArray(window.VH_DEMO_ALLOW) ? window.VH_DEMO_ALLOW : ALLOW_IDS; }
  function allowed(u) { return !!(u && u.id != null && allowList().indexOf(u.id) !== -1); }
  function storage() { return storageOverride || (window.sb && window.sb.storage.from(BUCKET)); }

  // חתימה אחת לכל הקבצים, לשעתיים
  function signAll() {
    var st = storage();
    if (!st) return Promise.reject(new Error('no-storage'));
    var paths = [MAIN].concat(FILE_KEYS.map(function (k) { return 'files/' + k; }));
    return st.createSignedUrls(paths, TTL).then(function (r) {
      if (r.error || !r.data) throw new Error('sign-failed');
      var map = {}, mainUrl = null;
      r.data.forEach(function (row) {
        if (!row || !row.signedUrl) return;
        if (row.path === MAIN) mainUrl = row.signedUrl;
        else map[row.path.replace(/^files\//, '')] = row.signedUrl;
      });
      if (!mainUrl) throw new Error('main-missing');
      return { mainUrl: mainUrl, files: map };
    });
  }

  // מזריקים אחרי <head> סקריפט עם שני המשתנים. JSON בטוח לתוך סקריפט: < > & ותווי הפסקה מוחלפים ב-escape
  function injectScript(html, files) {
    var json = JSON.stringify(files).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    var s = '<script>window.KB_NAV0=true;window.KB_FILES=' + json + ';</script>';
    if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, function (m) { return m + s; });
    return s + html;
  }

  function msg(wrap, text) {
    var box = wrap.querySelector('.vh-demo-msg');
    if (box) { box.textContent = text; box.hidden = false; }
  }
  function close() {
    var el = document.getElementById(OVERLAY_ID);
    if (el) el.parentNode.removeChild(el);
    document.removeEventListener('keydown', onKey);
  }
  function onKey(ev) { if (ev.key === 'Escape') close(); }

  function open(ev) {
    if (ev) ev.preventDefault();
    if (document.getElementById(OVERLAY_ID)) return;
    var wrap = document.createElement('div');
    wrap.id = OVERLAY_ID;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', TITLE);
    wrap.style.cssText = 'position:fixed;inset:0;z-index:300;background:#14323B;display:flex;flex-direction:column';

    var bar = document.createElement('div');
    bar.className = 'vh-demo-bar';
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 14px;background:#0d2329;color:#fff;font-size:15px';
    var note = document.createElement('strong');
    note.textContent = 'הדגמה, נתונים לדוגמה בלבד';
    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'vh-demo-back';
    back.textContent = 'חזרה למערכת';
    back.style.cssText = 'font:inherit;padding:6px 14px;border-radius:8px;border:1px solid #fff;background:transparent;color:#fff;cursor:pointer';
    back.addEventListener('click', close);
    bar.appendChild(note);
    bar.appendChild(back);

    var box = document.createElement('div');
    box.className = 'vh-demo-msg';
    box.hidden = true;
    box.style.cssText = 'padding:24px;color:#fff;font-size:17px';

    wrap.appendChild(bar);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    document.addEventListener('keydown', onKey);
    back.focus();

    signAll().then(function (got) {
      return fetch(got.mainUrl, { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('http-' + res.status);
        return res.text().then(function (html) { return injectScript(html, got.files); });
      });
    }).then(function (doc) {
      if (!document.getElementById(OVERLAY_ID)) return;     // נסגר בינתיים
      var frame = document.createElement('iframe');
      frame.title = TITLE;
      frame.setAttribute('sandbox', 'allow-scripts allow-modals');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.style.cssText = 'flex:1;width:100%;border:0;background:#fff';
      frame.srcdoc = doc;
      wrap.appendChild(frame);
    }).catch(function () {
      msg(wrap, 'לא ניתן לפתוח את ההדגמה. הקישור פג תוקף או שאין הרשאה. נסו לפתוח שוב.');
    });
  }

  function init() {
    var link = document.getElementById('demoLink');
    if (link) link.addEventListener('click', open);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.vhDemo = {
    allowed: allowed,
    open: open,
    close: close,
    _setStorageForTest: function (st) { storageOverride = st; }
  };
})();
