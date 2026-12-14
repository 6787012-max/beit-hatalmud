// sd.js — "סדורה משנתו": ליבה משותפת לתלמיד ולרב.
// הסימון, הבדיקה, הציון, הטקסט והטבלה נמצאים כאן, כדי שהתלמיד והרב יחשבו בדיוק אותו דבר.
// מבנה הנתונים (answer ו-work) מתואר ב-supabase/migration_sdura.sql.
// אין כאן שום משאב חיצוני. הנתונים נשמרים ב-Supabase (גם דרך RPC לתלמיד) או ב-localStorage במצב דמו.
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var TOL_DEFAULT = 2;
  var LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';

  SD.STAR_THRESHOLDS = [50, 75, 95];

  // ---------- עזרים ----------
  SD.letter = function (n) { return n >= 1 && n <= LETTERS.length ? LETTERS.charAt(n - 1) : String(n); };
  SD.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  // אותו ניקוי כמו GM.cleanBody במפת הסוגיה (מועתק, לא מיובא: אינדקסי המילים בפתרונות תלויים בו)
  var BIDI = /[‎‏‪-‮ ]/g;
  SD.cleanBody = function (t) { return String(t == null ? '' : t).replace(BIDI, ' ').replace(/\s+/g, ' ').trim(); };
  SD.tokenize = function (body) { var c = SD.cleanBody(body); return c ? c.split(' ') : []; };
  SD.byW = function (a, b) { return a.w - b.w; };
  SD.num = function (a, b) { return a - b; };
  SD.starsFor = function (score) { var t = SD.STAR_THRESHOLDS; return score >= t[2] ? 3 : score >= t[1] ? 2 : score >= t[0] ? 1 : 0; };
  SD.randomCode = function () { return String(100000 + Math.floor(Math.random() * 900000)); };
  SD.amudLabel = function (a) { return a.daf + ' ע"' + a.amud; };
  SD.sortedAmudim = function (list) { return (list || []).slice().sort(SD.byW); };
  // העמוד שמכיל את המילה w: האחרון שמתחיל לפני w (או במקומו)
  SD.locate = function (amudim, w) {
    var r = null;
    SD.sortedAmudim(amudim).forEach(function (a) { if (a.w <= w) r = a; });
    return r;
  };

  // ---------- הגדרות משימה (נורמליזציה לתלמיד ולרב) ----------
  SD.cfg = function (answer) {
    answer = answer || {};
    var st = answer.steps || {}, op = answer.opts || {};
    return {
      level2: answer.level2 === 'קטע' ? 'קטע' : 'נושא',
      heading: answer.heading || '',
      topics: st.topics !== false,
      speakers: st.speakers === true,
      tol: op.tolerance != null && !isNaN(Number(op.tolerance)) ? Math.max(0, Math.min(5, Math.round(Number(op.tolerance)))) : TOL_DEFAULT,
      practice: op.practice === true || op.practice === 'true',
      credit: op.credit === 'wikisource'
    };
  };
  // השלבים שמוצגים לתלמיד, לפי ההגדרות
  SD.stepKeys = function (answer) {
    var c = SD.cfg(answer), keys = ['sugyot'];
    if (c.topics) keys.push('topics');
    if (c.speakers) keys.push('speakers');
    keys.push('table');
    return keys;
  };
  SD.stepTitle = function (key, answer) {
    var c = SD.cfg(answer);
    if (key === 'sugyot') return 'סוגיות';
    if (key === 'topics') return c.level2 === 'קטע' ? 'קטעים' : 'נושאים';
    if (key === 'speakers') return 'מי אומר';
    return 'הטבלה';
  };

  // ---------- פתרון ומצב התלמיד, כמספרי מילים ----------
  // פתרון: סוגיות = תחילות; נושאים = כל נושא שאינו תחילת הסוגיא (הוא נושא א האוטומטי, לא נבדק); אומרים = טווחים.
  SD.solutionOf = function (answer) {
    var sugs = (answer.sugyot || []).slice().sort(SD.byW), sol = { sug: [], top: [], runs: [] };
    sugs.forEach(function (s) {
      sol.sug.push(s.w);
      (s.topics || []).forEach(function (t) { if (t.w !== s.w) sol.top.push(t.w); });
    });
    sol.top.sort(SD.num);
    sol.runs = (answer.speakers || []).map(function (r) { return [r[0], r[1]]; }).sort(function (a, b) { return a[0] - b[0]; });
    return sol;
  };
  SD.studentPoints = function (data) {
    var sug = [], top = [];
    (data.sugyot || []).slice().sort(SD.byW).forEach(function (s) {
      sug.push(s.w);
      (s.topics || []).forEach(function (t) { if (t.w !== s.w) top.push(t.w); });
    });
    top.sort(SD.num);
    return { sug: sug, top: top };
  };
  SD.hasSolution = function (answer, step) {
    var sol = SD.solutionOf(answer);
    if (step === 'sugyot') return sol.sug.length > 0;
    if (step === 'topics') return sol.top.length > 0;
    if (step === 'speakers') return sol.runs.length > 0;
    return false;
  };

  // ---------- קבוצות של מילים <-> טווחים ----------
  SD.setOf = function (runs) {
    var s = {};
    (runs || []).forEach(function (r) { for (var i = r[0]; i <= r[1]; i++) s[i] = 1; });
    return s;
  };
  SD.runsFrom = function (set) {
    var idx = Object.keys(set).map(Number).sort(SD.num), runs = [];
    idx.forEach(function (i) {
      var last = runs[runs.length - 1];
      if (last && last[1] === i - 1) last[1] = i; else runs.push([i, i]);
    });
    return runs;
  };

  // ---------- נורמליזציה ושינויים (נקראים גם מהרב וגם מהתלמיד) ----------
  // data = { sugyot:[{w,name,topics:[{w,desc}]}], speakers:[[from,to]] }
  // כל נושא שייך לסוגיא שמתחילה לפניו (עד הסוגיא הבאה). תמיד יש נושא א' בתחילת כל סוגיא.
  SD.normalize = function (data) {
    var raw = (data.sugyot || []).slice().sort(SD.byW), sugs = [], seenW = {};
    raw.forEach(function (s) { if (!seenW[s.w]) { seenW[s.w] = 1; sugs.push(s); } });
    var pool = [];
    sugs.forEach(function (s) { (s.topics || []).forEach(function (t) { pool.push({ w: t.w, desc: t.desc || '' }); }); });
    pool.sort(SD.byW);
    var out = [];
    sugs.forEach(function (s, k) {
      var end = k + 1 < sugs.length ? sugs[k + 1].w : Infinity, ts = [], has = {};
      pool.forEach(function (t) {
        if (t.w >= s.w && t.w < end && !has[t.w]) { has[t.w] = 1; ts.push({ w: t.w, desc: t.desc }); }
      });
      if (!has[s.w]) ts.unshift({ w: s.w, desc: '' });
      out.push({ w: s.w, name: s.name || '', topics: ts });
    });
    data.sugyot = out;
    data.speakers = (data.speakers || []).slice().sort(function (a, b) { return a[0] - b[0]; });
    return data;
  };
  SD.toggleSugya = function (data, i) {
    var exists = (data.sugyot || []).some(function (s) { return s.w === i; });
    if (exists) data.sugyot = data.sugyot.filter(function (s) { return s.w !== i; });
    else data.sugyot = (data.sugyot || []).concat([{ w: i, name: '', topics: [{ w: i, desc: '' }] }]);
    return SD.normalize(data);
  };
  // מחזיר את הנתונים בלי שינוי אם המילה אינה בתוך סוגיא, או אם היא תחילת סוגיא
  SD.toggleTopic = function (data, i) {
    SD.normalize(data);
    var sugs = data.sugyot;
    if (!sugs.length || i < sugs[0].w) return { data: data, changed: false, why: 'before' };
    if (sugs.some(function (s) { return s.w === i; })) return { data: data, changed: false, why: 'start' };
    var k = 0;
    sugs.forEach(function (s, j) { if (s.w <= i) k = j; });
    var s = sugs[k];
    if (s.topics.some(function (t) { return t.w === i; })) s.topics = s.topics.filter(function (t) { return t.w !== i; });
    else s.topics = s.topics.concat([{ w: i, desc: '' }]);
    return { data: SD.normalize(data), changed: true };
  };
  SD.toggleRed = function (data, i) {
    var set = SD.setOf(data.speakers || []);
    if (set[i]) delete set[i]; else set[i] = 1;
    data.speakers = SD.runsFrom(set);
    return data;
  };

  // ---------- תצוגה: המפה של הטקסט והתוויות ----------
  // מחזיר { sug:{w:אות}, top:{w:אות}, red:{i:1}, firstSug }
  SD.viewOf = function (data, cfg) {
    var v = { sug: {}, top: {}, red: {}, firstSug: null };
    var sugs = (data.sugyot || []).slice().sort(SD.byW);
    sugs.forEach(function (s, k) {
      v.sug[s.w] = SD.letter(k + 1);
      if (v.firstSug === null) v.firstSug = s.w;
      if (cfg.topics) (s.topics || []).forEach(function (t, j) { if (t.w !== s.w) v.top[t.w] = SD.letter(j + 1); });
    });
    if (cfg.speakers) (data.speakers || []).forEach(function (r) { for (var i = r[0]; i <= r[1]; i++) v.red[i] = 1; });
    return v;
  };

  // ---------- טקסט: HTML של המילים ----------
  // extra = { ok:{}, bad:{}, miss:{}, focus:-1, pre:true|false }
  SD.textHTML = function (words, amudim, view, extra) {
    extra = extra || {};
    var at = {}, out = [];
    SD.sortedAmudim(amudim).forEach(function (a) { at[a.w] = a; });
    for (var i = 0; i < words.length; i++) {
      if (at[i] && at[i].daf) out.push('<span class="sd-amud" aria-hidden="true">' + SD.esc(SD.amudLabel(at[i])) + '</span>');
      var cls = ['sd-w'], tag = '';
      if (view.sug[i]) { cls.push('sd-sug'); tag = view.sug[i]; }
      else if (view.top[i]) { cls.push('sd-tp'); tag = view.top[i]; }
      if (view.red[i]) cls.push('sd-red');
      if (extra.pre && view.firstSug !== null && i < view.firstSug) cls.push('sd-pre');
      if (extra.ok && extra.ok[i]) cls.push('sd-ok');
      if (extra.bad && extra.bad[i]) cls.push('sd-bad');
      if (extra.miss && extra.miss[i]) cls.push('sd-miss');
      if (extra.focus === i) cls.push('sd-focus');
      out.push('<span class="' + cls.join(' ') + '" data-i="' + i + '"' + (tag ? ' data-tag="' + SD.esc(tag) + '"' : '') + '>' + SD.esc(words[i]) + '</span> ');
    }
    return out.join('');
  };

  // ---------- בדיקה וציון ----------
  // התאמת נקודות (סוגיות/נושאים): חד-חד-ערכית, סטייה עד tol מילים, הקרוב ביותר קודם.
  function matchPoints(mine, ref, tol) {
    var pairs = [];
    mine.forEach(function (a, i) {
      ref.forEach(function (b, j) { var d = Math.abs(a - b); if (d <= tol) pairs.push([d, i, j]); });
    });
    pairs.sort(function (x, y) { return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    var um = {}, ur = {}, n = 0, match = [];
    pairs.forEach(function (p) { if (!um[p[1]] && !ur[p[2]]) { um[p[1]] = 1; ur[p[2]] = 1; n++; match.push([p[1], p[2]]); } });
    return { n: n, um: um, ur: ur, match: match };
  }
  function pointScore(mine, ref, tol) {
    var m = matchPoints(mine, ref, tol), S = mine.length, R = ref.length;
    var r = { S: S, R: R, ok: m.n, bad: S - m.n, miss: R - m.n, okW: {}, badW: {}, missW: {}, map: {}, missRef: [] };
    mine.forEach(function (w, i) { if (m.um[i]) r.okW[w] = 1; else r.badW[w] = 1; });
    ref.forEach(function (w, j) { if (!m.ur[j]) { r.missW[w] = 1; r.missRef.push(w); } });
    // map: מילה של התלמיד -> מילה בפתרון שהותאמה לה (לשם הצגת הנוסח של הצוות)
    m.match.forEach(function (p) { r.map[mine[p[0]]] = ref[p[1]]; });
    r.score = S + R ? Math.round(200 * m.n / (S + R)) : 0;
    return r;
  }
  // אומרים: טווח של תלמיד מתאים לטווח בפתרון אם הם חופפים (זוג אחד לאחד, החפיפה הגדולה קודם).
  function runScore(runs, ranges) {
    var pairs = [];
    runs.forEach(function (r, i) {
      ranges.forEach(function (g, j) {
        var a = Math.max(r[0], g[0]), b = Math.min(r[1], g[1]);
        if (b >= a) pairs.push([b - a + 1, i, j]);
      });
    });
    pairs.sort(function (x, y) { return y[0] - x[0] || x[1] - y[1] || x[2] - y[2]; });
    var ui = {}, ur = {}, match = {}, n = 0;
    pairs.forEach(function (p) { if (!ui[p[1]] && !ur[p[2]]) { ui[p[1]] = 1; ur[p[2]] = 1; match[p[1]] = p[2]; n++; } });
    var S = runs.length, R = ranges.length;
    var r = { S: S, R: R, ok: n, bad: S - n, miss: R - n, okW: {}, badW: {}, missW: {}, map: match, missRanges: [] };
    ranges.forEach(function (g, j) { if (!ur[j]) r.missRanges.push(g); });
    runs.forEach(function (run, i) {
      var g = match[i];
      for (var w = run[0]; w <= run[1]; w++) {
        if (g !== undefined && w >= ranges[g][0] && w <= ranges[g][1]) r.okW[w] = 1; else r.badW[w] = 1;
      }
    });
    ranges.forEach(function (g, j) { if (!ur[j]) for (var w = g[0]; w <= g[1]; w++) r.missW[w] = 1; });
    r.score = S + R ? Math.round(200 * n / (S + R)) : 0;
    return r;
  }
  // step: 'sugyot' | 'topics' | 'speakers'
  SD.evaluate = function (data, answer, step) {
    var c = SD.cfg(answer), sol = SD.solutionOf(answer), mine = SD.studentPoints(data);
    if (step === 'sugyot') return pointScore(mine.sug, sol.sug, c.tol);
    if (step === 'topics') return pointScore(mine.top, sol.top, c.tol);
    return runScore(data.speakers || [], sol.runs);
  };
  // נוסח הצוות לפי מיקום המילה: שם הסוגיא (סוגיות) או פירוט הנושא (נושאים). לתצוגה אחרי הצגת התשובות.
  SD.referenceMap = function (answer, step) {
    var out = {};
    (answer.sugyot || []).forEach(function (s) {
      if (step === 'sugyot') out[s.w] = s.name || '';
      if (step === 'topics') (s.topics || []).forEach(function (t) { if (t.w !== s.w) out[t.w] = t.desc || ''; });
    });
    return out;
  };
  SD.msg = function (r) {
    var p = [r.ok + ' ' + (r.ok === 1 ? 'נכון' : 'נכונים')];
    if (r.miss) p.push(r.miss + ' ' + (r.miss === 1 ? 'חסר' : 'חסרים'));
    if (r.bad) p.push(r.bad + ' ' + (r.bad === 1 ? 'מיותר' : 'מיותרים'));
    return p.join(', ');
  };
  // ציון כללי: ממוצע השלבים הפעילים שיש להם פתרון. שלב שנחשף (shown) נשאר עם הציון שננעל בחשיפה.
  SD.overall = function (answer, data, shown, locked) {
    var parts = [];
    SD.stepKeys(answer).forEach(function (k) {
      if (k === 'table' || !SD.hasSolution(answer, k)) return;
      var sc = shown && shown[k] && locked && locked[k] != null ? locked[k] : SD.evaluate(data, answer, k).score;
      parts.push({ step: k, score: sc });
    });
    return parts;
  };

  // ---------- טבלה "סדורה משנתו" (בפורמט של המפתח) ----------
  SD.tableHTML = function (words, answer, data) {
    var c = SD.cfg(answer), am = SD.sortedAmudim(answer.amudim);
    var sugs = (data.sugyot || []).slice().sort(SD.byW), runs = data.speakers || [];
    function pos(w, prev) {
      var a = SD.locate(am, w), key = a ? a.daf + '|' + a.amud : '';
      var same = key === prev;
      return { daf: same || !a ? '' : a.daf, amud: same || !a ? '' : a.amud, key: key };
    }
    function startOf(w) { return SD.esc(words.slice(w, w + 3).join(' ')); }
    var h = [];
    if (c.heading) h.push('<h2 class="sd-tbl-h">' + SD.esc(c.heading) + '</h2>');
    h.push('<table class="sd-tbl-main"><thead><tr><th>סוגיא</th><th>דף</th><th>עמוד</th><th>נושא הסוגיא</th><th>התחלה</th></tr></thead><tbody>');
    var prev = '';
    sugs.forEach(function (s, k) {
      var p = pos(s.w, prev); prev = p.key;
      h.push('<tr><td class="sd-l">' + SD.letter(k + 1) + '</td><td>' + SD.esc(p.daf) + '</td><td>' + SD.esc(p.amud) + '</td><td>' + SD.esc(s.name || '') + '</td><td class="sd-start">' + startOf(s.w) + '</td></tr>');
    });
    h.push('</tbody></table>');
    if (c.topics) {
      sugs.forEach(function (s, k) {
        var end = k + 1 < sugs.length ? sugs[k + 1].w : words.length;
        h.push('<h3 class="sd-tbl-s">סוגיא ' + SD.letter(k + 1) + "'" + (s.name ? ' – ' + SD.esc(s.name) : '') + '</h3>');
        h.push('<table class="sd-tbl-sub"><thead><tr><th>דף</th><th>עמוד</th><th>' + SD.esc(c.level2) + '</th><th>פירוט</th><th>התחלה</th>' + (c.speakers ? '<th>מי אומר</th>' : '') + '</tr></thead><tbody>');
        var tp = '', ts = s.topics || [];
        ts.forEach(function (t, j) {
          var nextW = j + 1 < ts.length ? ts[j + 1].w : end;
          var p = pos(t.w, tp); tp = p.key;
          var who = '';
          if (c.speakers) {
            who = runs.filter(function (r) { return r[0] >= t.w && r[0] < nextW; })
              .map(function (r) { return SD.esc(words.slice(r[0], r[1] + 1).join(' ')); }).join(' · ');
          }
          h.push('<tr><td>' + SD.esc(p.daf) + '</td><td>' + SD.esc(p.amud) + '</td><td class="sd-l">' + SD.letter(j + 1) + '</td><td>' + SD.esc(t.desc || '') + '</td><td class="sd-start">' + startOf(t.w) + '</td>' + (c.speakers ? '<td>' + who + '</td>' : '') + '</tr>');
        });
        h.push('</tbody></table>');
      });
    }
    return '<div class="sd-tbl-wrap">' + h.join('') + '</div>';
  };

  // ---------- חלון הודעה קטן ----------
  SD.say = function (el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = (el.className.replace(/\s*sd-msg-\w+/g, '') + (kind ? ' sd-msg-' + kind : '')).trim();
  };

  // ---------- גישה לנתונים: מקומי (דמו) או Supabase ----------
  SD.isLocal = function () {
    var c = window.CV3 || {};
    return !!c.DEMO || /[?&]demo=1(&|$)/.test(location.search);
  };
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (_) {} }
  };
  SD.LS = LS;
  function mkErr(kind, msg) { var e = new Error(msg || kind); e.kind = kind; return e; }
  function classify(error) {
    var m = String((error && (error.message || error)) || '');
    var m2 = m.match(/gm_[a-z_]+/);
    if (m2) return mkErr(m2[0], m);
    if (!error.code && !error.hint && /fetch|network|load failed|failed to|timeout|aborted/i.test(m)) return mkErr('network', m);
    return mkErr('server', m);
  }
  SD.ERR_TEXT = {
    network: 'אין חיבור. העבודה נשמרה במחשב, נסה לשלוח שוב.',
    server: 'משהו השתבש בשרת. העבודה נשמרה במחשב, נסה שוב עוד רגע.',
    gm_not_found: 'לא נמצאה משימה פעילה עם הקוד הזה.',
    gm_rate_limited: 'נשלחו יותר מדי הגשות היום עם השם הזה. נסה מחר או פנה לרב.',
    gm_busy: 'המערכת עמוסה כרגע. נסה שוב בעוד כמה דקות.',
    gm_bad_input: 'חסר או שגוי אחד מהפרטים (שם, כיתה או הגשה).'
  };
  SD.errText = function (e) {
    if (e && e.kind === 'network') return 'אין חיבור. בדוק את החיבור ונסה שוב.';
    return SD.ERR_TEXT[e && e.kind] || SD.ERR_TEXT.server;
  };
  async function rpc(name, args) {
    if (!window.sb) throw mkErr('network', 'no client');
    var r;
    try { r = await window.sb.rpc(name, args); } catch (e) { throw classify(e); }
    if (r.error) throw classify(r.error);
    return r.data;
  }

  var K_TASKS = 'sd_local_tasks', K_ATT = 'sd_local_attempts';
  function localTasks() {
    var l = LS.get(K_TASKS, null);
    if (!l) {
      l = window.SD_DEMO_TASK ? [JSON.parse(JSON.stringify(window.SD_DEMO_TASK))] : [];
      LS.set(K_TASKS, l);
    }
    return l;
  }
  function uid() { return 'loc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---- תלמיד (ציבורי, בלי חשבון) ----
  SD.api = {
    async getTask(code) {
      code = String(code || '').trim();
      if (!/^[0-9]{6}$/.test(code)) throw mkErr('gm_not_found');
      if (SD.isLocal()) {
        var s = localTasks().filter(function (x) { return x.task_code === code && x.active !== false; })[0];
        if (!s) throw mkErr('gm_not_found');
        return JSON.parse(JSON.stringify(s));
      }
      var d = await rpc('gm_get_task', { p_code: code });
      if (!d) throw mkErr('gm_not_found');
      return d;
    },
    async submit(p) {
      if (SD.isLocal()) {
        var s = localTasks().filter(function (x) { return x.task_code === p.code; })[0];
        if (!s) throw mkErr('gm_not_found');
        var all = LS.get(K_ATT, []);
        all.push({ id: uid(), sugya_id: s.id, student_name: p.name, class_name: p.className || '', score: p.score, stars: p.stars, tries: p.tries, seconds: p.seconds, work: p.work, created_at: new Date().toISOString() });
        if (!LS.set(K_ATT, all)) throw mkErr('server', 'storage');
        return { ok: true };
      }
      return await rpc('gm_submit_attempt', {
        p_code: p.code, p_name: p.name, p_class: p.className || '', p_score: p.score, p_stars: p.stars,
        p_tries: p.tries, p_seconds: p.seconds, p_work: p.work
      });
    }
  };

  // ---- רב (מחובר). רק משימות של סדורה משנתו (answer.mode = 'sdura') ----
  var FIELDS = 'id,title,source,body,mode,show_hints,check_each_step,instructions,answer,task_code,active,created_by,created_at,updated_at';
  SD.tapi = {
    async me() {
      if (SD.isLocal()) return { id: 'local', role: 'מקומי', isAdmin: true, local: true };
      if (!window.sb) throw mkErr('network', 'no client');
      var s;
      try { s = await window.sb.auth.getSession(); } catch (e) { throw classify(e); }
      var sess = s && s.data && s.data.session;
      if (!sess || !sess.user) throw mkErr('nologin');
      var role = '';
      try {
        var p = await window.sb.from('profiles').select('role,active').eq('id', sess.user.id).single();
        if (p.data && p.data.active !== false) role = p.data.role || '';
      } catch (_) {}
      return { id: sess.user.id, role: role, isAdmin: role === 'מנהל', local: false };
    },
    async list() {
      if (SD.isLocal()) {
        var att = LS.get(K_ATT, []);
        return localTasks().map(function (s) {
          return Object.assign({}, s, { attempts: att.filter(function (a) { return a.sugya_id === s.id; }).length });
        });
      }
      var r = await window.sb.from('gm_sugyot').select(FIELDS).eq('answer->>mode', 'sdura').order('created_at', { ascending: false });
      if (r.error) throw classify(r.error);
      var cnt = {};
      var a = await window.sb.from('gm_attempts').select('sugya_id').limit(20000);
      if (!a.error) (a.data || []).forEach(function (x) { cnt[x.sugya_id] = (cnt[x.sugya_id] || 0) + 1; });
      return (r.data || []).map(function (s) { return Object.assign({}, s, { attempts: cnt[s.id] || 0 }); });
    },
    // שמירה: יוצר או מעדכן. קוד משימה נוצר רק בהפעלה (ייחודי, עד 8 ניסיונות).
    async save(s, meId) {
      var row = {
        title: s.title, source: s.source || null, body: s.body, mode: 'simple',
        show_hints: false, check_each_step: false, instructions: s.instructions || null,
        answer: s.answer || {}, active: s.active === true
      };
      var needCode = row.active && !s.task_code;
      if (SD.isLocal()) {
        var list = localTasks(), now = new Date().toISOString(), i;
        var newCode = function () { var c, t = 0; do { c = SD.randomCode(); t++; } while (list.some(function (x) { return x.task_code === c; }) && t < 50); return c; };
        if (s.id) {
          i = list.findIndex(function (x) { return x.id === s.id; });
          if (i < 0) throw mkErr('gm_not_found');
          list[i] = Object.assign({}, list[i], row, { updated_at: now });
          if (needCode) list[i].task_code = newCode();
        } else {
          list.unshift(Object.assign({ id: uid(), task_code: needCode ? newCode() : null, created_by: meId || 'local', created_at: now, updated_at: now }, row));
          i = 0;
        }
        if (!LS.set(K_TASKS, list)) throw mkErr('server', 'storage');
        return JSON.parse(JSON.stringify(list[i]));
      }
      var q = function (r) {
        return s.id
          ? window.sb.from('gm_sugyot').update(Object.assign({ updated_at: new Date().toISOString() }, r)).eq('id', s.id).select(FIELDS).single()
          : window.sb.from('gm_sugyot').insert(r).select(FIELDS).single();
      };
      if (!needCode) { var r1 = await q(row); if (r1.error) throw classify(r1.error); return r1.data; }
      for (var t = 0; t < 8; t++) {
        var r2 = await q(Object.assign({}, row, { task_code: SD.randomCode() }));
        if (!r2.error) return r2.data;
        if (r2.error.code !== '23505') throw classify(r2.error);
      }
      throw mkErr('server', 'לא הצלחתי ליצור קוד ייחודי');
    },
    async setActive(id, on, hasCode) {
      if (SD.isLocal()) {
        var list = localTasks(), x = list.filter(function (q) { return q.id === id; })[0];
        if (x) {
          x.active = !!on;
          if (on && !x.task_code) { var c; do { c = SD.randomCode(); } while (list.some(function (y) { return y.task_code === c; })); x.task_code = c; }
          LS.set(K_TASKS, list);
        }
        return;
      }
      var now = new Date().toISOString();
      if (!on || hasCode) {
        var r = await window.sb.from('gm_sugyot').update({ active: !!on, updated_at: now }).eq('id', id);
        if (r.error) throw classify(r.error);
        return;
      }
      for (var t = 0; t < 8; t++) {
        var r2 = await window.sb.from('gm_sugyot').update({ active: true, task_code: SD.randomCode(), updated_at: now }).eq('id', id);
        if (!r2.error) return;
        if (r2.error.code !== '23505') throw classify(r2.error);
      }
      throw mkErr('server', 'לא הצלחתי ליצור קוד ייחודי');
    },
    async remove(id) {
      if (SD.isLocal()) {
        LS.set(K_TASKS, localTasks().filter(function (q) { return q.id !== id; }));
        LS.set(K_ATT, LS.get(K_ATT, []).filter(function (a) { return a.sugya_id !== id; }));
        return;
      }
      var r = await window.sb.from('gm_sugyot').delete().eq('id', id).select('id');
      if (r.error) throw classify(r.error);
      if (!r.data || !r.data.length) throw mkErr('forbidden', 'מחיקה מותרת רק ליוצר המשימה או למנהל');
    },
    async attempts(id) {
      if (SD.isLocal()) return LS.get(K_ATT, []).filter(function (a) { return a.sugya_id === id; });
      var r = await window.sb.from('gm_attempts').select('id,sugya_id,student_name,class_name,score,stars,tries,seconds,work,created_at')
        .eq('sugya_id', id).order('created_at', { ascending: false }).limit(5000);
      if (r.error) throw classify(r.error);
      return r.data || [];
    }
  };

  // ---- תור הגשות שלא נשלחו (נשמר במחשב עד שליחה מוצלחת) ----
  var K_PEND = 'sd_pending';
  SD.pending = {
    list: function () { return LS.get(K_PEND, []); },
    add: function (p) { var l = LS.get(K_PEND, []).filter(function (x) { return !(x.code === p.code && x.name === p.name); }); l.push(p); return LS.set(K_PEND, l); },
    remove: function (p) { LS.set(K_PEND, LS.get(K_PEND, []).filter(function (x) { return !(x.code === p.code && x.name === p.name); })); }
  };
  SD.LS = LS;
  SD.TOL_DEFAULT = TOL_DEFAULT;
})();
