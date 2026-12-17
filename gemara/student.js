// student.js — מסך התלמיד (ציבורי, בלי חשבון): קוד משימה + שם → עבודה → שליחה.
(function () {
  'use strict';
  var GM = window.GM, esc = GM.esc;
  var app = document.getElementById('app');
  var editor = null;

  // מצב לילה/יום (אותו מפתח כמו באתר הראשי)
  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();

  function qs(name) { var m = location.search.match(new RegExp('[?&]' + name + '=([^&]*)')); return m ? decodeURIComponent(m[1]) : ''; }
  function errText(e) {
    var k = e && e.kind;
    if (k === 'network') return 'אין חיבור. בדוק את החיבור ונסה שוב.';
    return GM.ERR_TEXT[k] || GM.ERR_TEXT.server;
  }
  function pendingBox() {
    var l = GM.pending.list();
    if (!l.length) return '';
    return '<div class="gm-note-box" style="margin-top:14px"><b>יש עבודה שנשמרה במחשב ועוד לא נשלחה לרב</b> (' + l.length + ')' +
      '<div style="margin-top:8px"><button type="button" class="gm-btn gm-btn-sm" id="sendPending"><i class="bi bi-send"></i> נסה לשלוח עכשיו</button> <span id="pendMsg" role="status"></span></div></div>';
  }
  function wirePending() {
    var b = document.getElementById('sendPending'); if (!b) return;
    b.addEventListener('click', async function () {
      var m = document.getElementById('pendMsg'); m.textContent = 'שולח…'; b.disabled = true;
      var fail = 0;
      for (var p of GM.pending.list()) {
        try { await GM.api.submit(p); GM.pending.remove(p); } catch (e) { fail++; m.textContent = errText(e); }
      }
      b.disabled = false;
      if (!fail) { m.textContent = 'נשלח!'; setTimeout(showEntry, 700); }
    });
  }

  // ---------- מסך כניסה ----------
  function showEntry(msg) {
    if (editor) { editor.destroy(); editor = null; }
    var last = GM.LS.get('gm_last_entry', {}) || {};
    var code = qs('code') || last.code || '';
    app.innerHTML = '<div class="gm-panel" style="max-width:560px;margin:24px auto">' +
      '<h2 style="margin-top:0">בואו נתחיל</h2>' +
      (GM.isLocal() ? '<div class="gm-note-box" style="margin-bottom:12px">מצב הדגמה מקומי — קוד לבדיקה: 123456</div>' : '') +
      '<form id="entry" novalidate>' +
      '<div class="gm-field"><label class="gm-lbl" for="code">קוד משימה (6 ספרות)</label><input type="text" id="code" inputmode="numeric" maxlength="6" autocomplete="off" value="' + esc(code) + '" style="font-size:1.5rem;letter-spacing:.3em;text-align:center;direction:ltr"></div>' +
      '<div class="gm-row"><div class="gm-field"><label class="gm-lbl" for="fn">שם פרטי</label><input type="text" id="fn" maxlength="40" autocomplete="off" value="' + esc(last.fn || '') + '"></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="ln">שם משפחה</label><input type="text" id="ln" maxlength="40" autocomplete="off" value="' + esc(last.ln || '') + '"></div></div>' +
      '<div class="gm-field"><label class="gm-lbl" for="cl">כיתה</label><input type="text" id="cl" maxlength="40" autocomplete="off" value="' + esc(last.cl || '') + '"></div>' +
      '<div class="gm-err" id="entryErr" role="alert">' + (msg ? esc(msg) : '') + '</div>' +
      '<button type="submit" class="gm-btn gm-btn-primary gm-btn-big" id="go"><i class="bi bi-play-fill"></i> התחל</button></form>' +
      pendingBox() + '</div>';
    wirePending();
    document.getElementById('entry').addEventListener('submit', function (e) { e.preventDefault(); start(); });
  }

  async function start() {
    var code = document.getElementById('code').value.trim(), fn = document.getElementById('fn').value.trim(),
      ln = document.getElementById('ln').value.trim(), cl = document.getElementById('cl').value.trim();
    var err = document.getElementById('entryErr');
    if (!/^[0-9]{6}$/.test(code)) { err.textContent = 'קוד המשימה הוא 6 ספרות.'; document.getElementById('code').focus(); return; }
    if (!fn || !ln) { err.textContent = 'צריך לכתוב שם פרטי ושם משפחה.'; return; }
    err.textContent = 'טוען…';
    var btn = document.getElementById('go'); btn.disabled = true;
    var sugya;
    try { sugya = await GM.api.getTask(code); }
    catch (e) {
      btn.disabled = false;
      err.innerHTML = esc(errText(e)) + (e.kind === 'network' ? ' <button type="button" class="gm-btn gm-btn-sm" id="retry">נסה שוב</button>' : '');
      var r = document.getElementById('retry'); if (r) r.addEventListener('click', start);
      return;
    }
    GM.LS.set('gm_last_entry', { code: code, fn: fn, ln: ln, cl: cl });
    run(sugya, { code: code, name: (fn + ' ' + ln).slice(0, 80), cl: cl.slice(0, 40) });
  }

  // ---------- מסך העבודה ----------
  function run(sugya, who) {
    var key = 'gm_work_' + who.code + '_' + who.name.toLowerCase().replace(/\s+/g, '_');
    app.innerHTML = '<div class="gm-panel gm-headcard" style="margin-bottom:12px">' +
      '<div class="gm-headtxt" style="flex:1;min-width:200px"><h2 style="margin:0">' + esc(sugya.title) + '</h2><div class="gm-meta">' + (sugya.source ? '<span>' + esc(sugya.source) + '</span>' : '') + '<span>' + esc(who.name) + (who.cl ? ' · ' + esc(who.cl) : '') + '</span></div></div>' +
      '<button type="button" class="gm-btn gm-btn-sm" id="back"><i class="bi bi-box-arrow-in-left"></i> משימה אחרת</button></div>' +
      '<div id="edRoot"></div>' + '<div id="pendHolder">' + pendingBox() + '</div>';
    wirePending();
    document.getElementById('back').addEventListener('click', function () { showEntry(); });
    var opts = {
      sugya: sugya, role: 'student', storageKey: key,
      onSubmit: async function (res) {
        var p = { code: who.code, name: who.name, className: who.cl, score: res.score, stars: res.stars, tries: res.tries, seconds: res.seconds, work: res.work, ts: Date.now() };
        GM.pending.add(p);            // נשמר במחשב עד שליחה מוצלחת
        try { await GM.api.submit(p); GM.pending.remove(p); return { ok: true, msg: 'ההגשה נשלחה לרב. כל הכבוד!' }; }
        catch (e) {
          var t = e && e.kind === 'network' ? GM.ERR_TEXT.network : errText(e);
          if (e && e.kind && e.kind.indexOf('gm_') === 0) GM.pending.remove(p);   // שגיאה סופית, אין טעם לנסות שוב
          return { ok: false, msg: t };
        }
      }
    };
    // צורת הדף (mode = page) או העורך הישן לסוגיות הקיימות
    editor = GM.isPageSugya(sugya) ? new GM.Page(document.getElementById('edRoot'), opts) : new GM.Editor(document.getElementById('edRoot'), opts);
  }

  showEntry();
  // קישור ישיר ?code=XXXXXX — ממלא את הקוד ומחכה לשם
})();
