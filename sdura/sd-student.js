// sd-student.js — מסך התלמיד של "סדורה משנתו" (ציבורי, בלי חשבון).
// קוד משימה + שם + שיעור → שלבי סימון → בדוק / הצג את התשובות → טבלה → הדפסה → שליחה לרב.
(function () {
  'use strict';
  var SD = window.SD, esc = SD.esc, LS = SD.LS;
  var app = document.getElementById('app');
  var S = null;           // מצב העבודה הפעילה (null = מסך כניסה)
  var entry = null;       // מסך כניסה
  var K_LAST = 'sd_last_entry';

  // מצב לילה/יום (אותו מפתח כמו באתר הראשי ובמפת הסוגיה)
  (function () {
    try { if (localStorage.getItem('cv3_dark') === '1') document.body.classList.add('dark'); } catch (_) {}
    document.getElementById('darkBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  })();

  function qs(name) { var m = location.search.match(new RegExp('[?&]' + name + '=([^&]*)')); return m ? decodeURIComponent(m[1]) : ''; }

  // ---------- מסך כניסה ----------
  function pendingBox() {
    var l = SD.pending.list();
    if (!l.length) return '';
    return '<div class="sd-note" style="margin-top:14px"><b>יש עבודה שנשמרה במחשב ועוד לא נשלחה לרב</b> (' + l.length + ')' +
      '<div style="margin-top:8px"><button type="button" class="sd-btn" id="sendPending"><i class="bi bi-send"></i> נסה לשלוח עכשיו</button> <span id="pendMsg" role="status"></span></div></div>';
  }
  function wirePending() {
    var b = document.getElementById('sendPending'); if (!b) return;
    b.addEventListener('click', async function () {
      var m = document.getElementById('pendMsg'); m.textContent = 'שולח…'; b.disabled = true;
      var fail = 0;
      var list = SD.pending.list();
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        try { await SD.api.submit(p); SD.pending.remove(p); }
        catch (e) { fail++; m.textContent = SD.errText(e); if (e && e.kind && e.kind.indexOf('gm_') === 0) SD.pending.remove(p); }
      }
      b.disabled = false;
      if (!fail) { m.textContent = 'נשלח!'; setTimeout(showEntry, 700); }
    });
  }

  function showEntry(msg) {
    S = null;
    var last = LS.get(K_LAST, {}) || {};
    var code = qs('code') || last.code || '';
    var demo = SD.isLocal();
    app.innerHTML = '<div class="sd-panel sd-entry">' +
      '<h2 style="margin-top:0">בואו נתחיל</h2>' +
      (demo ? '<div class="sd-note" style="margin-bottom:12px">מצב הדגמה מקומי. קוד לבדיקה: 440200</div>' : '') +
      '<form id="entry" novalidate>' +
      '<div class="sd-field"><label class="sd-lbl" for="code">קוד משימה (6 ספרות)</label><input type="text" id="code" inputmode="numeric" maxlength="6" autocomplete="off" value="' + esc(code) + '" class="sd-code"></div>' +
      '<div class="sd-row"><div class="sd-field"><label class="sd-lbl" for="fn">שם פרטי</label><input type="text" id="fn" maxlength="40" autocomplete="off" value="' + esc(last.fn || '') + '"></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="ln">שם משפחה</label><input type="text" id="ln" maxlength="40" autocomplete="off" value="' + esc(last.ln || '') + '"></div></div>' +
      '<div class="sd-field"><label class="sd-lbl" for="cl">שיעור</label><input type="text" id="cl" maxlength="40" autocomplete="off" value="' + esc(last.cl || '') + '"></div>' +
      '<div class="sd-err" id="entryErr" role="alert">' + (msg ? esc(msg) : '') + '</div>' +
      '<button type="submit" class="sd-btn sd-btn-primary sd-btn-big" id="go"><i class="bi bi-play-fill"></i> התחל</button></form>' +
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
    var task;
    try { task = await SD.api.getTask(code); }
    catch (e) {
      btn.disabled = false;
      err.innerHTML = esc(SD.errText(e)) + (e.kind === 'network' ? ' <button type="button" class="sd-btn sd-btn-sm" id="retry">נסה שוב</button>' : '');
      var r = document.getElementById('retry'); if (r) r.addEventListener('click', start);
      return;
    }
    if (!task.answer || task.answer.mode !== 'sdura') {
      btn.disabled = false;
      err.innerHTML = 'הקוד הזה שייך למפת הסוגיה, לא לסדורה משנתו. ' +
        '<a href="../gemara/index.html?code=' + esc(code) + (SD.isLocal() ? '&amp;demo=1' : '') + '">לפתיחה במפת הסוגיה</a>';
      return;
    }
    LS.set(K_LAST, { code: code, fn: fn, ln: ln, cl: cl });
    openWork(task, { code: code, name: (fn + ' ' + ln).slice(0, 80), cl: cl.slice(0, 40) });
  }

  // ---------- עבודה ----------
  function sanitize(data, n) {
    var out = { sugyot: [], speakers: [] };
    (data.sugyot || []).forEach(function (s) {
      if (typeof s.w !== 'number' || s.w < 0 || s.w >= n) return;
      out.sugyot.push({ w: s.w, name: String(s.name || '').slice(0, 200), topics: (s.topics || []).filter(function (t) { return typeof t.w === 'number' && t.w >= 0 && t.w < n; }).map(function (t) { return { w: t.w, desc: String(t.desc || '').slice(0, 300) }; }) });
    });
    (data.speakers || []).forEach(function (r) { if (r[0] >= 0 && r[1] < n && r[0] <= r[1]) out.speakers.push([r[0], r[1]]); });
    return SD.normalize(out);
  }

  function openWork(task, who) {
    var answer = task.answer, cfg = SD.cfg(answer), words = SD.tokenize(task.body);
    var key = 'sd_work_' + who.code + '_' + who.name.toLowerCase().replace(/\s+/g, '_');
    S = {
      task: task, answer: answer, cfg: cfg, words: words, who: who, key: key,
      data: { sugyot: [], speakers: [] }, scores: {}, shown: {}, checks: 0, startedAt: Date.now(),
      step: 'sugyot', undo: [], fb: {}, focus: -1, sent: false
    };
    var saved = LS.get(key, null);
    if (saved && saved.v === 1) {
      S.data = sanitize(saved.data || {}, words.length);
      S.scores = saved.scores || {};
      S.shown = saved.shown || {};
      S.checks = saved.checks || 0;
      S.startedAt = saved.startedAt || S.startedAt;
      if (SD.stepKeys(answer).indexOf(saved.step) >= 0) S.step = saved.step;
    }
    app.innerHTML = '<div class="sd-work">' +
      '<div class="sd-top"><div class="sd-ttl"><h2 id="sdTitle"></h2><div class="sd-meta" id="sdMeta"></div></div>' +
      '<ol class="sd-steps" id="sdSteps" aria-label="שלבים"></ol>' +
      '<button type="button" class="sd-btn sd-btn-sm" id="sdBack"><i class="bi bi-box-arrow-in-left"></i> משימה אחרת</button></div>' +
      '<div class="sd-main" id="sdMain">' +
        '<div class="sd-cols" id="sdCols"><section class="sd-text" id="sdText" aria-label="נוסח הגמרא"></section><aside class="sd-side" id="sdSide"></aside></div>' +
        '<section class="sd-tablewrap" id="sdTable" hidden></section>' +
      '</div>' +
      '<div class="sd-foot"><div id="sdMsg" class="sd-msg" role="status" aria-live="polite"></div><div class="sd-acts" id="sdActs"></div></div>' +
      '</div>';
    document.getElementById('sdTitle').textContent = task.title || '';
    document.getElementById('sdMeta').innerHTML = (task.source ? '<span>' + esc(task.source) + '</span>' : '') +
      '<span>' + esc(who.name) + (who.cl ? ' · ' + esc(who.cl) : '') + '</span>';
    document.getElementById('sdBack').addEventListener('click', function () { showEntry(); });
    document.getElementById('sdSteps').addEventListener('click', function (e) {
      var b = e.target.closest('[data-step]'); if (!b) return;
      goStep(b.getAttribute('data-step'));
    });
    document.getElementById('sdText').addEventListener('click', onTextClick);
    document.getElementById('sdSide').addEventListener('click', onSideClick);
    document.getElementById('sdSide').addEventListener('input', onSideInput);
    document.getElementById('sdActs').addEventListener('click', onActClick);
    document.getElementById('sdTable').addEventListener('click', onActClick);
    renderAll();
  }

  function save() {
    if (!S) return;
    LS.set(S.key, { v: 1, code: S.who.code, data: S.data, scores: S.scores, shown: S.shown, checks: S.checks, startedAt: S.startedAt, step: S.step });
  }

  function goStep(k) {
    if (!S || SD.stepKeys(S.answer).indexOf(k) < 0) return;
    S.step = k; S.focus = -1;
    say('');
    renderAll();
  }
  function say(t, kind) { SD.say(document.getElementById('sdMsg'), t, kind); }

  // ---------- סימון ----------
  function pushUndo(snapshot) {
    S.undo.push(snapshot || JSON.stringify(S.data));
    if (S.undo.length > 200) S.undo.shift();
  }
  function changed() {    // שינוי סימון: מנקים משוב ישן ומאפשרים שליחה מחדש
    S.fb = {};
    S.sent = false;
    S.focus = -1;
  }
  function undo() {
    if (!S || !S.undo.length) { say('אין מה לבטל.', 'info'); return; }
    S.data = JSON.parse(S.undo.pop());
    changed();
    say('בוטלה הפעולה האחרונה.', 'info');
    renderAll();
  }

  function onTextClick(e) {
    var el = e.target.closest('[data-i]'); if (!el || !S) return;
    var i = Number(el.getAttribute('data-i'));
    markAt(i);
  }
  function markAt(i) {
    if (!S || S.step === 'table') return;
    var snap = JSON.stringify(S.data);
    if (S.step === 'sugyot') {
      pushUndo(snap);
      S.data = SD.toggleSugya(S.data, i);
      changed();
    } else if (S.step === 'topics') {
      var r = SD.toggleTopic(S.data, i);
      if (!r.changed) {
        say(r.why === 'before' ? 'נושא מסמנים רק בתוך סוגיא. קודם סמנו תחילת סוגיא.' : 'זו כבר תחילת סוגיא.', 'info');
        return;
      }
      pushUndo(snap);
      S.data = r.data;
      changed();
    } else if (S.step === 'speakers') {
      pushUndo(snap);
      S.data = SD.toggleRed(S.data, i);
      changed();
    }
    save();
    renderAll();
  }

  // רשימת הסימונים של השלב הנוכחי (לפי סדר המילים), לניווט Tab
  function marksOfStep() {
    if (!S) return [];
    if (S.step === 'sugyot') return S.data.sugyot.map(function (s) { return s.w; });
    if (S.step === 'topics') {
      var out = [];
      S.data.sugyot.forEach(function (s) { s.topics.forEach(function (t) { out.push(t.w); }); });
      return out.sort(SD.num);
    }
    if (S.step === 'speakers') return (S.data.speakers || []).map(function (r) { return r[0]; });
    return [];
  }

  // ---------- בדיקה, הצגת תשובות ----------
  function check() {
    if (!S || S.step === 'table') return;
    var step = S.step;
    if (!SD.hasSolution(S.answer, step)) { say('בשלב הזה אין מה לבדוק.', 'info'); return; }
    var res = SD.evaluate(S.data, S.answer, step);
    S.checks++;
    if (!S.shown[step]) S.scores[step] = res.score;
    S.fb[step] = { res: res, revealed: !!S.shown[step] };
    var t = SD.msg(res);
    // אחרי הצגת התשובות מוצג הציון שננעל בהצגה, לא ציון חדש
    var shownScore = S.shown[step] ? S.scores[step] : res.score;
    if (!S.cfg.practice) t += ' · ציון השלב: ' + shownScore;
    say(t, res.bad || res.miss ? 'info' : 'ok');
    save();
    renderAll();
  }
  function reveal() {
    if (!S || S.step === 'table') return;
    var step = S.step;
    if (!S.fb[step]) { say('קודם בדקו את השלב, ואחר כך אפשר להציג את התשובות.', 'info'); return; }
    if (S.shown[step]) return;
    var res = SD.evaluate(S.data, S.answer, step);
    S.shown[step] = true;
    S.scores[step] = res.score;           // הציון ננעל ברגע ההצגה
    S.fb[step] = { res: res, revealed: true };
    say('הפתרון מוצג. בירוק מה שסימנתם נכון. בכתום מה שפספסתם או מיותר.' + (S.cfg.practice ? '' : ' הציון ננעל: ' + res.score + '.'), 'info');
    save();
    renderAll();
  }

  // ---------- צד: רשימות ותיבות טקסט ----------
  function sideHTML() {
    var d = S.data, L2 = S.cfg.level2, h = [];
    // אחרי הצגת התשובות: לכל פריט של התלמיד מוצג הנוסח של הצוות (לפי ההתאמה של הבדיקה)
    var fb = S.fb[S.step], rv = fb && fb.revealed ? fb.res : null;
    var refMap = rv && S.step !== 'speakers' ? SD.referenceMap(S.answer, S.step) : {};
    function refLine(txt) { return '<div class="sd-ref">' + txt + '</div>'; }
    function teamText(mine) {
      if (!rv) return '';
      if (rv.map[mine] === undefined) return refLine('<span class="sd-ref-no">לא נמצא בפתרון</span>');
      var t = refMap[rv.map[mine]];
      return refLine('בצוות: ' + (t ? esc(t) : '<span class="sd-ref-no">(בלי פירוט)</span>'));
    }
    if (S.step === 'sugyot') {
      h.push('<h3 class="sd-sh">סוגיות שסימנתם: ' + d.sugyot.length + '</h3>');
      if (!d.sugyot.length) h.push('<p class="sd-hint">לחצו על המילה שבה מתחילה סוגיא. בצד יופיע שם לכל סוגיא.</p>');
      d.sugyot.forEach(function (s, k) {
        h.push('<div class="sd-item"><button type="button" class="sd-letter sd-l-sug" data-goto="' + s.w + '" title="לקפוץ למקום בטקסט">' + SD.letter(k + 1) + '</button>' +
          '<label class="sd-grow"><span class="sd-lbl">שם הסוגיא (לא חובה)</span><input type="text" maxlength="200" data-sug="' + k + '" value="' + esc(s.name) + '"></label>' +
          '<button type="button" class="sd-btn sd-btn-sm" data-rm-sug="' + k + '" aria-label="הסר סוגיא"><i class="bi bi-x-lg"></i></button></div>');
        if (rv) h.push(rv.map[s.w] === undefined ? refLine('<span class="sd-ref-no">לא נמצאה בפתרון</span>') : refLine('בצוות: ' + (refMap[rv.map[s.w]] ? esc(refMap[rv.map[s.w]]) : '<span class="sd-ref-no">(בלי שם)</span>')));
      });
    } else if (S.step === 'topics') {
      h.push('<h3 class="sd-sh">' + (L2 === 'קטע' ? 'קטעים' : 'נושאים') + ' בכל סוגיא</h3>');
      if (!d.sugyot.length) h.push('<p class="sd-hint">קודם סמנו סוגיות בשלב הראשון.</p>');
      d.sugyot.forEach(function (s, k) {
        h.push('<div class="sd-block"><div class="sd-bh">סוגיא ' + SD.letter(k + 1) + "'" + (s.name ? ' – ' + esc(s.name) : '') + '</div>');
        s.topics.forEach(function (t, j) {
          h.push('<div class="sd-item"><button type="button" class="sd-letter sd-l-top" data-goto="' + t.w + '" title="לקפוץ למקום בטקסט">' + SD.letter(j + 1) + '</button>' +
            '<label class="sd-grow"><span class="sd-lbl">פירוט קצר' + (j === 0 ? ' (תחילת הסוגיא)' : '') + '</span><input type="text" maxlength="300" data-top="' + k + ':' + j + '" value="' + esc(t.desc) + '"></label>' +
            (j === 0 ? '<span class="sd-ph"></span>' : '<button type="button" class="sd-btn sd-btn-sm" data-rm-top="' + t.w + '" aria-label="הסר נושא"><i class="bi bi-x-lg"></i></button>') + '</div>');
          if (rv && j > 0) h.push(teamText(t.w));
        });
        h.push('</div>');
      });
    } else if (S.step === 'speakers') {
      var runs = d.speakers || [];
      h.push('<h3 class="sd-sh">מי אומר: ' + runs.length + ' טווחים</h3>');
      h.push('<p class="sd-hint">סמנו בצבע אדום את מי שאומר. מילים צמודות הן אומר אחד.</p>');
      runs.forEach(function (r, k) {
        var txt = S.words.slice(r[0], r[1] + 1).join(' ');
        h.push('<div class="sd-item"><button type="button" class="sd-letter sd-l-red" data-goto="' + r[0] + '" title="לקפוץ למקום בטקסט">' + (k + 1) + '</button>' +
          '<span class="sd-grow sd-runtxt">' + esc(txt.length > 90 ? txt.slice(0, 90) + '…' : txt) + '</span>' +
          '<button type="button" class="sd-btn sd-btn-sm" data-rm-run="' + k + '" aria-label="הסר טווח"><i class="bi bi-x-lg"></i></button></div>');
        if (rv) {
          var g = rv.map[k], solRuns = SD.solutionOf(S.answer).runs;   // הבדיקה עובדת על הטווחים הממוינים
          h.push(refLine(g === undefined ? '<span class="sd-ref-no">לא נמצא בפתרון</span>' : 'בצוות: ' + esc(S.words.slice(solRuns[g][0], solRuns[g][1] + 1).join(' '))));
        }
      });
    }
    // מה שפספסתם: פריטים מהפתרון שלא סימנתם, עם הנוסח של הצוות
    if (rv && rv.missRef && rv.missRef.length) {
      h.push('<div class="sd-block sd-missed"><div class="sd-bh">מה שפספסתם</div>' + rv.missRef.map(function (w) {
        return refLine('<b>' + esc(S.words.slice(w, w + 3).join(' ')) + '</b>' + (refMap[w] ? ' — ' + esc(refMap[w]) : ''));
      }).join('') + '</div>');
    }
    if (rv && rv.missRanges && rv.missRanges.length) {
      h.push('<div class="sd-block sd-missed"><div class="sd-bh">אומרים שפספסתם</div>' + rv.missRanges.map(function (g) {
        return refLine('<b>' + esc(S.words.slice(g[0], g[0] + 3).join(' ')) + '</b>' + ' — ' + esc(S.words.slice(g[0], g[1] + 1).join(' ')));
      }).join('') + '</div>');
    }
    return h.join('');
  }

  function onSideClick(e) {
    if (!S) return;
    var g = e.target.closest('[data-goto]');
    if (g) { var el = document.querySelector('#sdText [data-i="' + g.getAttribute('data-goto') + '"]'); if (el) el.scrollIntoView({ block: 'center' }); return; }
    var rs = e.target.closest('[data-rm-sug]');
    if (rs) {
      var k = Number(rs.getAttribute('data-rm-sug')), s = S.data.sugyot[k];
      if (s) { pushUndo(); S.data = SD.toggleSugya(S.data, s.w); changed(); save(); renderAll(); }
      return;
    }
    var rt = e.target.closest('[data-rm-top]');
    if (rt) {
      var w = Number(rt.getAttribute('data-rm-top')), snap = JSON.stringify(S.data), res = SD.toggleTopic(S.data, w);
      if (res.changed) { pushUndo(snap); S.data = res.data; changed(); save(); renderAll(); }
      return;
    }
    var rr = e.target.closest('[data-rm-run]');
    if (rr) {
      var idx = Number(rr.getAttribute('data-rm-run')), run = (S.data.speakers || [])[idx];
      if (run) {
        pushUndo();
        var set = SD.setOf(S.data.speakers);
        for (var i = run[0]; i <= run[1]; i++) delete set[i];
        S.data.speakers = SD.runsFrom(set);
        changed(); save(); renderAll();
      }
    }
  }
  // שינוי שם/פירוט: שומרים בלי לבנות מחדש את הרשימה (כדי לא לאבד את הסמן)
  function onSideInput(e) {
    if (!S) return;
    var t = e.target;
    if (t.hasAttribute('data-sug')) {
      var s = S.data.sugyot[Number(t.getAttribute('data-sug'))];
      if (s) { s.name = t.value.slice(0, 200); save(); }
    } else if (t.hasAttribute('data-top')) {
      var p = t.getAttribute('data-top').split(':');
      var sg = S.data.sugyot[Number(p[0])];
      if (sg && sg.topics[Number(p[1])]) { sg.topics[Number(p[1])].desc = t.value.slice(0, 300); save(); }
    }
  }

  // ---------- הגשה ----------
  async function submit() {
    if (!S || S.sent) return;
    var parts = SD.overall(S.answer, S.data, S.shown, S.scores);
    var score = null, stars = null;
    if (!S.cfg.practice) {
      var sum = 0;
      stars = {};
      parts.forEach(function (p) { sum += p.score; stars[p.step] = SD.starsFor(p.score); });
      score = parts.length ? Math.round(sum / parts.length) : 0;
    }
    var work = { mode: 'sdura', sugyot: S.data.sugyot, speakers: S.data.speakers || [], scores: {}, shown: S.shown, checks: S.checks };
    parts.forEach(function (p) { work.scores[p.step] = p.score; });
    var p = {
      code: S.who.code, name: S.who.name, className: S.who.cl, score: score, stars: stars,
      tries: Math.max(1, S.checks), seconds: Math.min(86400, Math.max(0, Math.floor((Date.now() - S.startedAt) / 1000))), work: work
    };
    var btn = document.getElementById('sdSend');
    if (btn) btn.disabled = true;
    SD.pending.add(p);
    try {
      await SD.api.submit(p);
      SD.pending.remove(p);
      S.sent = true;
      say('ההגשה נשלחה לרב. כל הכבוד!', 'ok');
    } catch (err) {
      if (err && err.kind && err.kind.indexOf('gm_') === 0) SD.pending.remove(p);
      say(err && err.kind === 'network' ? SD.ERR_TEXT.network : SD.errText(err), 'info');
      if (btn) btn.disabled = false;
    }
    if (btn && S && S.sent) btn.disabled = true;
  }

  // ---------- הדפסה ----------
  function printTable() {
    window.print();
  }

  // ---------- כפתורי פעולה ----------
  function onActClick(e) {
    var b = e.target.closest('[data-act]'); if (!b || !S) return;
    var a = b.getAttribute('data-act');
    if (a === 'check') check();
    else if (a === 'reveal') reveal();
    else if (a === 'undo') undo();
    else if (a === 'next') { var keys = SD.stepKeys(S.answer), i = keys.indexOf(S.step); if (i >= 0 && i < keys.length - 1) goStep(keys[i + 1]); }
    else if (a === 'table') goStep('table');
    else if (a === 'back') goStep(SD.stepKeys(S.answer).slice(0, -1).slice(-1)[0] || 'sugyot');
    else if (a === 'print') printTable();
    else if (a === 'submit') submit();
  }

  function actsHTML() {
    if (S.step === 'table') {
      return '<button type="button" class="sd-btn" data-act="back"><i class="bi bi-arrow-right"></i> חזרה לשלבים</button>' +
        '<button type="button" class="sd-btn" data-act="print"><i class="bi bi-printer"></i> הדפס</button>' +
        '<button type="button" class="sd-btn sd-btn-primary" id="sdSend" data-act="submit"><i class="bi bi-send"></i> שלח לרב</button>';
    }
    var keys = SD.stepKeys(S.answer), i = keys.indexOf(S.step);
    var hasSol = SD.hasSolution(S.answer, S.step), revealed = !!S.shown[S.step];
    var h = '<button type="button" class="sd-btn sd-btn-primary" data-act="check"' + (hasSol ? '' : ' disabled') + '><i class="bi bi-check2-circle"></i> בדוק <kbd>Enter</kbd></button>';
    h += '<button type="button" class="sd-btn" data-act="reveal"' + (revealed || !S.fb[S.step] ? ' disabled' : '') + '><i class="bi bi-eye"></i> הצג את התשובות</button>';
    h += '<button type="button" class="sd-btn" data-act="undo"><i class="bi bi-arrow-counterclockwise"></i> בטל <kbd>Backspace</kbd></button>';
    if (i >= 0 && i < keys.length - 1) h += '<button type="button" class="sd-btn" data-act="next">השלב הבא <i class="bi bi-arrow-left"></i></button>';
    h += '<button type="button" class="sd-btn" data-act="table"><i class="bi bi-table"></i> לטבלה</button>';
    return h;
  }

  // ---------- רינדור ----------
  function renderSteps() {
    var keys = SD.stepKeys(S.answer), cur = keys.indexOf(S.step);
    document.getElementById('sdSteps').innerHTML = keys.map(function (k, i) {
      var cls = 'sd-step' + (k === S.step ? ' cur' : '') + (i < cur ? ' done' : '');
      var num = k === 'table' ? '' : (i + 1) + ' ';
      return '<li><button type="button" class="' + cls + '" data-step="' + k + '"' + (k === S.step ? ' aria-current="step"' : '') + '>' + num + esc(SD.stepTitle(k, S.answer)) + '</button></li>';
    }).join('');
  }

  function renderAll() {
    if (!S) return;
    renderSteps();
    var table = S.step === 'table';
    document.getElementById('sdCols').hidden = table;
    document.getElementById('sdTable').hidden = !table;
    if (table) {
      document.getElementById('sdTable').innerHTML =
        '<div class="sd-print-head">סדורה משנתו · ' + esc(S.task.title || '') + '<br>שם: ' + esc(S.who.name) + (S.who.cl ? ' · שיעור: ' + esc(S.who.cl) : '') + ' · תאריך: ' + esc(new Date().toLocaleDateString('he-IL')) + '</div>' +
        '<div class="sd-tbl-tools">' + (S.cfg.credit ? '<span class="sd-credit">נוסח הגמרא: ויקיטקסט</span>' : '') + '</div>' +
        SD.tableHTML(S.words, S.answer, S.data);
    } else {
      renderMarking();
    }
    document.getElementById('sdActs').innerHTML = actsHTML();
    if (table) { /* כפתור השליחה נבנה מחדש; שומרים על חסימה אם כבר נשלח */
      var sb = document.getElementById('sdSend'); if (sb && S.sent) sb.disabled = true;
    }
    save();
  }

  function renderMarking() {
    var v = SD.viewOf(S.data, S.cfg);
    var fb = S.fb[S.step], extra = { pre: S.data.sugyot.length > 0, focus: -1 };
    if (fb && fb.res) {
      extra.ok = fb.res.okW; extra.bad = fb.res.badW;
      if (fb.revealed) extra.miss = fb.res.missW;
    }
    var marks = marksOfStep();
    if (S.focus >= 0 && S.focus < marks.length) extra.focus = marks[S.focus];
    var text = document.getElementById('sdText');
    text.innerHTML = SD.textHTML(S.words, S.answer.amudim, v, extra) +
      (S.cfg.credit ? '<div class="sd-credit">נוסח הגמרא: ויקיטקסט</div>' : '');
    var side = document.getElementById('sdSide');
    side.innerHTML = sideHTML();
    if (extra.focus >= 0) {
      var f = text.querySelector('.sd-focus');
      if (f) f.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---------- מקלדת: Enter = בדוק, Backspace = בטל, Tab = בין הסימונים ----------
  document.addEventListener('keydown', function (e) {
    if (!S) return;
    var t = e.target, tag = (t && t.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (t && t.isContentEditable)) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter') {
      if (tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault(); check();
    } else if (e.key === 'Backspace') {
      e.preventDefault(); undo();
    } else if (e.key === 'Tab') {
      if (tag === 'BUTTON' || tag === 'A' || S.step === 'table') return;
      var marks = marksOfStep();
      if (!marks.length) return;
      e.preventDefault();
      var n = marks.length;
      if (S.focus < 0) S.focus = e.shiftKey ? n - 1 : 0;
      else S.focus = (S.focus + (e.shiftKey ? -1 : 1) + n) % n;
      say('סימון ' + (S.focus + 1) + ' מתוך ' + n + '.', 'info');
      renderMarking();
    }
  });

  // התחלה
  showEntry();
  // קישור ישיר ?code=XXXXXX ממלא את הקוד ומחכה לשם
})();
