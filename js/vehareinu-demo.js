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
  var STALL_MS = 60000;                                 // כמה זמן בלי שום התקדמות עד שמוותרים על ניסיון
  var RETRY_MS = 1500;
  var PAINT_MS = 45000;                                 // כמה מחכים שההדגמה תצויר אחרי שהגיעה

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

  // מוריד את ההדגמה ומדווח התקדמות. נעצר רק אם לא הגיע כלום במשך STALL_MS
  function download(url, onProgress) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = null, stalled = false;
    function tick() {
      clearTimeout(timer);
      timer = setTimeout(function () { stalled = true; if (ctl) ctl.abort(); }, window.VH_DEMO_STALL_MS || STALL_MS);
    }
    tick();
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined }).then(function (res) {
      if (!res.ok) throw new Error('http-' + res.status);
      var total = Number(res.headers.get('content-length')) || 0, got = 0;
      if (!res.body || !res.body.getReader) return res.text();
      var reader = res.body.getReader(), dec = new TextDecoder('utf-8'), parts = [];
      return (function next() {
        return reader.read().then(function (r) {
          if (r.done) { parts.push(dec.decode()); return parts.join(''); }
          tick();
          got += r.value.length;
          parts.push(dec.decode(r.value, { stream: true }));
          onProgress(got, total);
          return next();
        });
      })();
    }).then(function (html) {
      if (!/<\/html>\s*(<!--|<script|$)/i.test(html)) throw new Error('partial');
      return html;
    }).then(function (html) { clearTimeout(timer); return html; }, function (e) {
      clearTimeout(timer);
      throw stalled ? new Error('stalled') : e;
    });
  }
  // קוד קצר של הסיבה, כדי שאפשר יהיה לדעת מה קרה גם מצילום מסך
  function reason(e) {
    var m = String((e && e.message) || '');
    return /^(http-\d+|stalled|partial|blank|sign-failed|main-missing|no-storage)$/.test(m) ? m : 'network';
  }
  function explain(code) {
    if (code === 'http-418') return 'סינון האינטרנט ברשת הזאת לא פתח את הקובץ.';
    if (code === 'blank') return 'ההדגמה הגיעה, אבל הדפדפן לא הציג אותה.';
    if (code === 'stalled') return 'החיבור לאינטרנט איטי מדי או נקטע.';
    if (code === 'network' || code === 'partial') return 'ההורדה נקטעה באמצע.';
    if (/^(sign-failed|main-missing|no-storage|http-40[013])$/.test(code)) return 'אין הרשאה, או שהכניסה למערכת פגה. כדאי לצאת, להיכנס ולנסות שוב.';
    return 'השרת לא ענה כמו שצריך.';
  }

  // מזריקים אחרי <head> סקריפט עם שני המשתנים. JSON בטוח לתוך סקריפט: < > & ותווי הפסקה מוחלפים ב-escape
  function injectScript(html, files) {
    var json = JSON.stringify(files).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    // ההדגמה מודיעה כשיש על המסך תוכן אמיתי; עד אז חיווי הטעינה נשאר, כדי שלא ייראה מסך לבן
    var ready = "addEventListener('load',function(){var t=setInterval(function(){" +
      "if(document.body&&document.body.innerText.trim()){clearInterval(t);parent.postMessage('vh-demo-ready','*');}},100);});";
    var s = '<script>window.KB_NAV0=true;window.KB_FILES=' + json + ';' + ready + '</script>';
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

    var load = document.createElement('div');
    load.className = 'vh-demo-load';
    load.setAttribute('role', 'status');
    load.style.cssText = 'flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#FFF3DC;font-size:22px;text-align:center;padding:24px';
    var loadText = document.createElement('div');
    loadText.className = 'vh-demo-load-text';
    var track = document.createElement('div');
    track.style.cssText = 'width:min(420px,80vw);height:12px;border-radius:6px;background:#0d2329;overflow:hidden';
    var fill = document.createElement('div');
    fill.style.cssText = 'height:100%;width:3%;background:#FFB52E;transition:width .2s';
    track.appendChild(fill);
    var loadNote = document.createElement('div');
    loadNote.style.cssText = 'font-size:16px;opacity:.85';
    loadNote.textContent = 'ברשת איטית זה יכול לקחת עד דקה. לא צריך לרענן.';
    load.appendChild(loadText);
    load.appendChild(track);
    load.appendChild(loadNote);
    wrap.appendChild(load);

    function alive() { return document.getElementById(OVERLAY_ID) === wrap; }
    function progress(got, total) {
      if (total && got <= total) {
        var pct = Math.min(99, Math.floor(got * 100 / total));
        loadText.textContent = 'ההדגמה נטענת: ' + pct + '%';
        fill.style.width = Math.max(3, pct) + '%';
      } else {
        loadText.textContent = 'ההדגמה נטענת: ' + (got / 1048576).toFixed(1) + ' מגה';
      }
    }
    function painted(frame) {
      return new Promise(function (ok, bad) {
        var timer = setTimeout(function () { done(); bad(new Error('blank')); }, window.VH_DEMO_PAINT_MS || PAINT_MS);
        function done() { clearTimeout(timer); window.removeEventListener('message', on); }
        function on(ev) {
          if (ev.source !== frame.contentWindow || ev.data !== 'vh-demo-ready') return;
          done(); ok();
        }
        window.addEventListener('message', on);
      });
    }
    function attempt() {
      return signAll().then(function (got) {
        return download(got.mainUrl, progress).then(function (html) { return injectScript(html, got.files); });
      });
    }
    function start() {
      box.hidden = true;
      load.style.display = 'flex';
      fill.style.width = '3%';
      loadText.textContent = 'ההדגמה נטענת...';
      attempt().catch(function (e) {
        var c = reason(e);
        // סינון או הרשאה לא ישתנו בניסיון שני; תקלת רשת כן
        if (!alive() || /^(http-4\d\d|sign-failed|main-missing|no-storage)$/.test(c)) throw e;
        loadText.textContent = 'החיבור נקטע, מנסים שוב...';
        return new Promise(function (ok) { setTimeout(ok, RETRY_MS); }).then(attempt);
      }).then(function (doc) {
        if (!alive()) return;                               // נסגר בינתיים
        loadText.textContent = 'ההדגמה נפתחת...';
        fill.style.width = '100%';
        var frame = document.createElement('iframe');
        frame.title = TITLE;
        frame.setAttribute('sandbox', 'allow-scripts allow-modals');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.style.cssText = 'flex:1;width:100%;border:0;background:#14323B;visibility:hidden;position:absolute;inset:0;height:100%';
        frame.srcdoc = doc;
        wrap.appendChild(frame);
        return painted(frame).then(function () {
          load.style.display = 'none';
          frame.style.cssText = 'flex:1;width:100%;border:0;background:#14323B';
        }, function (e) { frame.remove(); throw e; });
      }).catch(function (e) {
        if (!alive()) return;
        var c = reason(e);
        load.style.display = 'none';
        msg(wrap, 'לא ניתן לפתוח את ההדגמה. ' + explain(c) + ' (קוד: ' + c + ')');
        var again = document.createElement('button');
        again.type = 'button';
        again.className = 'vh-demo-again';
        again.textContent = 'לנסות שוב';
        again.style.cssText = 'display:block;margin-top:18px;font:inherit;padding:10px 22px;border-radius:8px;border:0;background:#FFB52E;color:#14323B;cursor:pointer';
        again.addEventListener('click', start);
        box.appendChild(again);
      });
    }
    start();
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
