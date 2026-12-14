// gm-store.js — שכבת הנתונים של "מפת הסוגיה".
// שני מצבים: מקומי (localStorage; מצב הדגמה או ?demo=1) ו-Supabase (RPC לתלמיד, טבלאות לצוות).
// הקריאה היחידה לרשת היא ל-Supabase של האתר. כשנכשלת — שגיאה מסוג 'network' והמסך מציג הודעה בעברית.
(function () {
  'use strict';
  var GM = window.GM = window.GM || {};
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (_) {} }
  };
  GM.LS = LS;

  GM.isLocal = function () {
    var c = window.CV3 || {};
    return !!c.DEMO || /[?&]demo=1(&|$)/.test(location.search);
  };

  function mkErr(kind, msg) { var e = new Error(msg || kind); e.kind = kind; return e; }
  // מסווג שגיאת supabase: רשת (אין חיבור/חסימה) או שגיאת שרת עם הודעת gm_*
  function classify(error) {
    var m = String((error && (error.message || error)) || '');
    var m2 = m.match(/gm_[a-z_]+/);
    if (m2) return mkErr(m2[0], m);
    if (!error.code && !error.hint && /fetch|network|load failed|failed to|timeout|aborted/i.test(m)) return mkErr('network', m);
    if (error.status === 0 || error.status >= 500 || /^5\d\d$/.test(String(error.code || ''))) return mkErr('server', m);
    return mkErr('server', m);
  }
  GM.ERR_TEXT = {
    network: 'אין חיבור. העבודה נשמרה במחשב, נסה לשלוח שוב.',
    server: 'משהו השתבש בשרת. העבודה נשמרה במחשב, נסה שוב עוד רגע.',
    gm_not_found: 'לא נמצאה משימה פעילה עם הקוד הזה.',
    gm_rate_limited: 'נשלחו יותר מדי הגשות היום עם השם הזה. נסה מחר או פנה לרב.',
    gm_busy: 'המערכת עמוסה כרגע. נסה שוב בעוד כמה דקות.',
    gm_bad_input: 'חסר או שגוי אחד מהפרטים (שם, כיתה או הגשה).'
  };

  async function rpc(name, args) {
    if (!window.sb) throw mkErr('network', 'no client');
    var r;
    try { r = await window.sb.rpc(name, args); } catch (e) { throw classify(e); }
    if (r.error) throw classify(r.error);
    return r.data;
  }

  // ---------- מצב מקומי ----------
  var K_SUG = 'gm_local_sugyot', K_ATT = 'gm_local_attempts';
  function localSugyot() {
    var list = LS.get(K_SUG, null);
    if (!list) {
      list = window.GM_DEMO_SUGYA ? [JSON.parse(JSON.stringify(window.GM_DEMO_SUGYA))] : [];
      LS.set(K_SUG, list);
    }
    return list;
  }
  function uid() { return 'loc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---------- API של התלמיד (ציבורי, בלי חשבון) ----------
  GM.api = {
    async getTask(code) {
      code = String(code || '').trim();
      if (!/^[0-9]{6}$/.test(code)) throw mkErr('gm_not_found');
      if (GM.isLocal()) {
        var s = localSugyot().filter(function (x) { return x.task_code === code && x.active !== false; })[0];
        if (!s) throw mkErr('gm_not_found');
        return s;
      }
      var d = await rpc('gm_get_task', { p_code: code });
      if (!d) throw mkErr('gm_not_found');
      return d;
    },
    async submit(p) {
      if (GM.isLocal()) {
        var s = localSugyot().filter(function (x) { return x.task_code === p.code; })[0];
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

  // ---------- API של הרב (חיבור Supabase של האתר הראשי, או מקומי) ----------
  var FIELDS = 'id,title,source,body,mode,show_hints,check_each_step,instructions,answer,task_code,active,created_by,created_at,updated_at';
  GM.tapi = {
    async me() {
      if (GM.isLocal()) return { id: 'local', role: 'מקומי', isAdmin: true, local: true };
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
      if (GM.isLocal()) {
        var att = LS.get(K_ATT, []);
        return localSugyot().map(function (s) {
          return Object.assign({}, s, { attempts: att.filter(function (a) { return a.sugya_id === s.id; }).length });
        });
      }
      var r = await window.sb.from('gm_sugyot').select(FIELDS).order('created_at', { ascending: false });
      if (r.error) throw classify(r.error);
      var cnt = {};
      var a = await window.sb.from('gm_attempts').select('sugya_id').limit(20000);
      if (!a.error) (a.data || []).forEach(function (x) { cnt[x.sugya_id] = (cnt[x.sugya_id] || 0) + 1; });
      return (r.data || []).map(function (s) { return Object.assign({}, s, { attempts: cnt[s.id] || 0 }); });
    },
    // שמירה: יוצר או מעדכן. טיוטה (active=false) נשמרת בלי קוד ובלי פתרון שלם.
    // קוד משימה (6 ספרות, ייחודי) נוצר רק כשמפעילים סוגיה, ורק פתרון שלם מאפשר הפעלה (גם ה-DB אוכף).
    async save(s, meId) {
      var row = { title: s.title, source: s.source || null, body: s.body, mode: s.mode, show_hints: !!s.show_hints,
        check_each_step: !!s.check_each_step, instructions: s.instructions || null, answer: s.answer || {}, active: s.active === true };
      var needCode = row.active && !s.task_code;
      if (GM.isLocal()) {
        var list = localSugyot(), now = new Date().toISOString(), i;
        function newCode() { var c, t = 0; do { c = GM.randomCode(); t++; } while (list.some(function (x) { return x.task_code === c; }) && t < 50); return c; }
        if (s.id) {
          i = list.findIndex(function (x) { return x.id === s.id; });
          if (i < 0) throw mkErr('gm_not_found');
          list[i] = Object.assign({}, list[i], row, { updated_at: now });
          if (needCode) list[i].task_code = newCode();
        } else {
          list.unshift(Object.assign({ id: uid(), task_code: needCode ? newCode() : null, created_by: 'local', created_at: now, updated_at: now }, row));
          i = 0;
        }
        if (!LS.set(K_SUG, list)) throw mkErr('server', 'storage');
        return list[i];
      }
      var q = function (r) { return s.id ? window.sb.from('gm_sugyot').update(Object.assign({ updated_at: new Date().toISOString() }, r)).eq('id', s.id).select(FIELDS).single()
                                        : window.sb.from('gm_sugyot').insert(r).select(FIELDS).single(); };
      if (!needCode) { var r1 = await q(row); if (r1.error) throw classify(r1.error); return r1.data; }
      for (var t = 0; t < 8; t++) {
        var r2 = await q(Object.assign({}, row, { task_code: GM.randomCode() }));
        if (!r2.error) return r2.data;
        if (r2.error.code !== '23505') throw classify(r2.error);   // רק התנגשות קוד ייחודי נוסה שוב
      }
      throw mkErr('server', 'לא הצלחתי ליצור קוד ייחודי');
    },
    // הפעלה/השבתה. בהפעלה של סוגיה בלי קוד נוצר קוד.
    async setActive(id, on, hasCode) {
      if (GM.isLocal()) {
        var list = localSugyot(), x = list.filter(function (q) { return q.id === id; })[0];
        if (x) {
          x.active = !!on;
          if (on && !x.task_code) { var c; do { c = GM.randomCode(); } while (list.some(function (y) { return y.task_code === c; })); x.task_code = c; }
          LS.set(K_SUG, list);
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
        var r2 = await window.sb.from('gm_sugyot').update({ active: true, task_code: GM.randomCode(), updated_at: now }).eq('id', id);
        if (!r2.error) return;
        if (r2.error.code !== '23505') throw classify(r2.error);
      }
      throw mkErr('server', 'לא הצלחתי ליצור קוד ייחודי');
    },
    async remove(id) {
      if (GM.isLocal()) {
        LS.set(K_SUG, localSugyot().filter(function (q) { return q.id !== id; }));
        LS.set(K_ATT, LS.get(K_ATT, []).filter(function (a) { return a.sugya_id !== id; }));
        return;
      }
      var r = await window.sb.from('gm_sugyot').delete().eq('id', id).select('id');
      if (r.error) throw classify(r.error);
      if (!r.data || !r.data.length) throw mkErr('forbidden', 'מחיקה מותרת רק ליוצר הסוגיה או למנהל');
    },
    async attempts(sugyaId) {
      if (GM.isLocal()) return LS.get(K_ATT, []).filter(function (a) { return a.sugya_id === sugyaId; });
      var r = await window.sb.from('gm_attempts').select('id,sugya_id,student_name,class_name,score,stars,tries,seconds,work,created_at')
        .eq('sugya_id', sugyaId).order('created_at', { ascending: false }).limit(5000);
      if (r.error) throw classify(r.error);
      return r.data || [];
    }
  };

  // ---------- תור הגשות שלא נשלחו (נשמר במחשב עד שליחה מוצלחת) ----------
  var K_PEND = 'gm_pending';
  GM.pending = {
    list: function () { return LS.get(K_PEND, []); },
    add: function (p) { var l = LS.get(K_PEND, []).filter(function (x) { return !(x.code === p.code && x.name === p.name); }); l.push(p); return LS.set(K_PEND, l); },
    remove: function (p) { LS.set(K_PEND, LS.get(K_PEND, []).filter(function (x) { return !(x.code === p.code && x.name === p.name); })); },
    find: function (code, name) { return LS.get(K_PEND, []).filter(function (x) { return x.code === code && x.name === name; })[0] || null; }
  };
})();
