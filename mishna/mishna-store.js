// mishna-store.js — שכבת הנתונים של "משנה בעל פה". הקריאות לרשת הן:
// (1) RPC ציבוריים לתלמיד (mt_get_task / mt_start_attempt / mt_finish_attempt) דרך Supabase,
// (2) פונקציית התמלול mishna-eval (בלי JWT: האימות הוא הכרטיס של הניסיון). store_only = שמירת הקלטה בלי תמלול,
// (3) לצוות בלבד: טבלאות mt_* דרך RLS (רק מחובר עם תפקיד צוות). שליפה קלה לרשימה: בלי התוצאה המלאה.
(function () {
  'use strict';
  var C = window.CV3 || {};

  function mkErr(kind, msg) { var e = new Error(msg || kind); e.kind = kind; return e; }

  // מיפוי הודעות gm_/mt_ מהמסד לעברית
  var TEXT = {
    mt_not_found: 'לא נמצא מבחן פעיל עם הקוד הזה.',
    mt_bad_input: 'חסר או שגוי אחד מהפרטים (שם, כיתה או קוד).',
    mt_attempts_over: 'מיצית את כל הניסיונות במבחן הזה.',
    mt_rate_limited: 'נשלחו יותר מדי ניסיונות היום עם השם הזה. נסה מאוחר יותר או פנה לרב.',
    mt_busy: 'המערכת עמוסה כרגע. נסה שוב בעוד כמה דקות.',
    mt_ticket_invalid: 'הניסיון פג או כבר נשמר. התחל מבחן חדש.',
    mt_ai_failed: 'שירות התמלול לא זמין כרגע. ההקלטה שמורה, ואפשר לנסות שוב בלי להקליט מחדש.',
    mt_too_short: 'ההקלטה קצרה מדי. נסה לקרוא את כל המשנה.',
    mt_asr_busy: 'הרבה תלמידים מסיימים עכשיו, ושירות התמלול עמוס. נסה שוב בעוד רגע.',
    mt_practice_denied: 'תרגול חופשי לא מותר במבחן הזה.',
    db_update_pending: 'האפשרות הזו עדיין לא פעילה בשרת. נסה שוב אחרי עדכון השרת.'
  };

  function classify(e) {
    var m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    var code = e && e.code;
    if (code === 'PGRST202' || /Could not find the function|function .* does not exist/i.test(m)) return mkErr('db_update_pending', TEXT.db_update_pending);
    var k = m.match(/mt_[a-z_]+/);
    if (k) return mkErr(k[0], TEXT[k[0]] || m);
    if (e && e.name === 'AbortError') return mkErr('timeout', m);
    if (/fetch|network|load failed|failed to|timeout|aborted/i.test(m)) return mkErr('network', m);
    return mkErr('server', m);
  }
  var ERR = {
    network: 'אין חיבור. בדוק את החיבור ונסה שוב.',
    server: 'משהו השתבש בשרת. נסה שוב עוד רגע.',
    timeout: 'השרת לא ענה בזמן. נסה שוב.'
  };

  function sb() {
    if (!window.sb) throw mkErr('network', 'no client');
    return window.sb;
  }
  async function rpc(name, args) {
    var r;
    try { r = await sb().rpc(name, args); } catch (e) { throw classify(e); }
    if (r.error) throw classify(r.error);
    return r.data;
  }
  async function table(q) {
    var r;
    try { r = await q; } catch (e) { throw classify(e); }
    if (r.error) throw classify(r.error);
    return r.data;
  }

  // ---------- תלמיד ----------
  var S = {};
  S.getTask = function (code, name) { return rpc('mt_get_task', { p_code: code, p_name: name || '' }); };
  S.startAttempt = function (code, name, cls) {
    return rpc('mt_start_attempt', { p_code: code, p_name: name, p_class: cls || '' });
  };
  S.finish = function (ticket, result, focus) {
    return rpc('mt_finish_attempt', { p_ticket: ticket, p_result: result, p_focus: focus | 0 });
  };
  // ערעור תלמיד ("אמרתי נכון"). נשמר כערעור בלבד, לא משנה ציון. דורש עדכון מסד (ראו mishna/PENDING-DB-appeals.sql).
  S.addAppeal = function (ticket, index, note) {
    return rpc('mt_add_appeal', { p_ticket: ticket, p_index: index | 0, p_note: String(note || '').slice(0, 200) });
  };
  // תמלול: POST ל-Edge Function. מחזיר {transcript, words, audioStored, ...} או זורק שגיאה עם kind מהשרת.
  // opts.storeOnly: שמירת ההקלטה בלבד (התמלול נעשה במכשיר).
  // opts.timeoutMs: ברירת מחדל S.EVAL_TIMEOUT_MS. אחרי הזמן הזה הבקשה נקטעת (kind = timeout).
  S.EVAL_TIMEOUT_MS = 40000;
  // שם הפונקציה בשרת. ברירת מחדל mishna-eval. לבדיקות בלבד: ‎?fn=staging‎ מפנה ל-mishna-eval-staging (רשימה לבנה, שום שם אחר לא מתקבל).
  S.FN = (function () {
    try { return /[?&]fn=staging(&|$)/.test(location.search) ? 'mishna-eval-staging' : 'mishna-eval'; } catch (e) { return 'mishna-eval'; }
  })();
  S.evaluate = async function (ticket, wavB64, opts) {
    if (!C.SUPABASE_URL) throw mkErr('network', 'no url');
    var body = { ticket: ticket, audio: wavB64 };
    if (opts && opts.storeOnly) body.store_only = true;
    var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ac ? setTimeout(function () { ac.abort(); }, (opts && opts.timeoutMs) || S.EVAL_TIMEOUT_MS) : null;
    var r, data = null;
    try {
      r = await fetch(C.SUPABASE_URL + '/functions/v1/' + S.FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: C.SUPABASE_ANON_KEY || '', Authorization: 'Bearer ' + (C.SUPABASE_ANON_KEY || '') },
        body: JSON.stringify(body),
        signal: ac ? ac.signal : undefined
      });
      try { data = await r.json(); } catch (e2) { if (e2 && e2.name === 'AbortError') throw e2; }
    } catch (e) { throw classify(e); }
    finally { if (tm) clearTimeout(tm); }
    if (!r.ok) {
      var code = data && data.error && data.error.code;
      throw classify({ message: code && TEXT[code] ? code : (data && data.error && data.error.message) || ('HTTP ' + r.status) });
    }
    return data;
  };
  // תרגול חופשי דרך השרת (כשמנוע המכשיר לא מוכן): תמלול בלבד. השרת לא שומר הקלטה, תמליל או ניסיון.
  // מחזיר {transcript, words, ...}. אותו טיפול בשגיאות כמו evaluate.
  S.practice = async function (code, wavB64, opts) {
    if (!C.SUPABASE_URL) throw mkErr('network', 'no url');
    var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ac ? setTimeout(function () { ac.abort(); }, (opts && opts.timeoutMs) || S.EVAL_TIMEOUT_MS) : null;
    var r, data = null;
    try {
      r = await fetch(C.SUPABASE_URL + '/functions/v1/' + S.FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: C.SUPABASE_ANON_KEY || '', Authorization: 'Bearer ' + (C.SUPABASE_ANON_KEY || '') },
        body: JSON.stringify({ action: 'practice', code: String(code || ''), audio: wavB64 }),
        signal: ac ? ac.signal : undefined
      });
      try { data = await r.json(); } catch (e2) { if (e2 && e2.name === 'AbortError') throw e2; }
    } catch (e) { throw classify(e); }
    finally { if (tm) clearTimeout(tm); }
    if (!r.ok) {
      var code2 = data && data.error && data.error.code;
      throw classify({ message: code2 && TEXT[code2] ? code2 : (data && data.error && data.error.message) || ('HTTP ' + r.status) });
    }
    return data;
  };
  S.errText = function (e) {
    if (e && e.kind && TEXT[e.kind]) return TEXT[e.kind];
    return ERR[e && e.kind] || ERR.server;
  };

  // ---------- הקלטה שלא עובדה (IndexedDB) ----------
  // נשמרת מרגע "סיימתי" ועד שמירת התוצאה. אחרי רענון או סגירה מציעים להמשיך. נמחקת אחרי הצלחה, כשהכרטיס פג, או אחרי 24 שעות.
  // כל כשל של IndexedDB נבלע: לא עוצר שום דבר, רק אין שחזור.
  var PD = { TTL_MS: 24 * 3600 * 1000 };
  var IDB_NAME = 'mishna-pending', IDB_STORE = 'rec', IDB_KEY = 'cur';
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var done = false;
      var tm = setTimeout(function () { if (!done) { done = true; reject(new Error('idb timeout')); } }, 3000);
      try {
        var q = indexedDB.open(IDB_NAME, 1);
        q.onupgradeneeded = function () { q.result.createObjectStore(IDB_STORE); };
        q.onsuccess = function () { if (done) { try { q.result.close(); } catch (_) {} return; } done = true; clearTimeout(tm); resolve(q.result); };
        q.onerror = function () { if (!done) { done = true; clearTimeout(tm); reject(q.error || new Error('idb')); } };
        q.onblocked = q.onerror;
      } catch (e) { done = true; clearTimeout(tm); reject(e); }
    });
  }
  function idbDo(mode, fn) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve) {
        var out = null;
        try {
          var tx = db.transaction(IDB_STORE, mode);
          var rq = fn(tx.objectStore(IDB_STORE));
          if (rq) rq.onsuccess = function () { out = rq.result; };
          tx.oncomplete = function () { db.close(); resolve(out); };
          tx.onerror = tx.onabort = function () { try { db.close(); } catch (_) {} resolve(null); };
        } catch (_) { try { db.close(); } catch (__) {} resolve(null); }
      });
    }).catch(function () { return null; });
  }
  PD.save = function (rec) {
    rec.savedAt = Date.now();
    return idbDo('readwrite', function (os) { return os.put(rec, IDB_KEY); });
  };
  PD.clear = function () { return idbDo('readwrite', function (os) { return os.delete(IDB_KEY); }); };
  PD.load = function () {
    return idbDo('readonly', function (os) { return os.get(IDB_KEY); }).then(function (rec) {
      if (!rec || !rec.ticket || !rec.wav) return null;
      var exp = rec.expiresAt ? Date.parse(rec.expiresAt) : 0;
      if (Date.now() - (rec.savedAt || 0) > PD.TTL_MS || (exp && exp < Date.now())) { PD.clear(); return null; }
      return rec;
    });
  };
  S.pending = PD;

  // ---------- צוות (מחובר, RLS) ----------
  var TEST_FIELDS = 'id,title,source,body,task_code,settings,active,created_by,created_at,updated_at';
  S.me = async function () {
    var s = await sb().auth.getSession();
    var sess = s && s.data && s.data.session;
    if (!sess || !sess.user) throw mkErr('nologin');
    var p = await sb().from('profiles').select('role,active').eq('id', sess.user.id).single();
    var role = p.data && p.data.active !== false ? (p.data.role || '') : '';
    return { id: sess.user.id, role: role, isAdmin: role === 'מנהל' };
  };
  S.listTests = function () {
    return table(sb().from('mt_tests').select(TEST_FIELDS).order('created_at', { ascending: false }));
  };
  // רשימת הגשות קלה: רק השדות והמדדים (בלי result המלא). עמודים של PAGE שורות.
  var LIGHT = 'id,test_id,student_name,class_name,status,started_at,focus_lost,' +
    'score:result->overall,wordAcc:result->stats->wordAccuracy,letterAcc:result->stats->letterAccuracy,' +
    'pace:result->analysis->wpmNet,hes:result->hesitationCount,engine:result->engine,unsure:result->stats->unsureWords,' +
    'pace2:result->pace->wpmNet,lp:result->pace->longCount';
  S.PAGE = 200;
  S.listAttemptsPage = function (testId, from) {
    return table(sb().from('mt_attempts').select(LIGHT).eq('test_id', testId)
      .order('started_at', { ascending: true }).range(from, from + S.PAGE - 1)).then(function (rows) {
      // הגשות חדשות: קצב ועצירות ארוכות לפי mishna-pace.js. ישנות: נשארות כפי שנשמרו
      return (rows || []).map(function (r) {
        if (r.pace2 != null) r.pace = r.pace2;
        if (r.lp != null) r.hes = r.lp;
        return r;
      });
    });
  };
  // הגשה מלאה (לפתיחה בודדת בלבד)
  S.getAttempt = async function (id) {
    var d = await table(sb().from('mt_attempts').select('id,test_id,student_name,class_name,status,started_at,focus_lost,result').eq('id', id).limit(1));
    return d[0] || null;
  };
  // דפי הצגה (display) של הגשות שהושלמו: לחישוב מפת החום. בעמודים קטנים.
  S.listDisplays = function (testId, from, size) {
    return table(sb().from('mt_attempts').select('id,display:result->display').eq('test_id', testId).eq('status', 'done')
      .order('started_at', { ascending: true }).range(from, from + size - 1));
  };
  // אישור רב של מילה שגויה (או לא ברורה): משנה את הציון. דורש עדכון מסד (ראו mishna/PENDING-DB-appeals.sql).
  // patch: הציון והתצוגה המחושבים מחדש אצל הלקוח (overall, textScore, stats, display, ...), כדי שרשימת התלמידים תתעדכן.
  S.setApprovals = function (attemptId, approved, patch) {
    return rpc('mt_set_approvals', { p_attempt: attemptId, p_approved: approved, p_patch: patch || {} });
  };
  S.saveTest = function (row) {
    if (row.id) return table(sb().from('mt_tests').update(row).eq('id', row.id).select(TEST_FIELDS).single());
    return table(sb().from('mt_tests').insert(row).select(TEST_FIELDS).single());
  };
  S.deleteTest = function (id) { return table(sb().from('mt_tests').delete().eq('id', id)); };
  S.codeTaken = async function (code) {
    var d = await table(sb().from('mt_tests').select('id').eq('task_code', code).limit(1));
    return d.length > 0;
  };
  S.newCode = async function () {
    for (var i = 0; i < 8; i++) {
      var c = String(100000 + Math.floor(Math.random() * 900000));
      if (!(await S.codeTaken(c))) return c;
    }
    throw mkErr('server', 'לא נמצא קוד פנוי');
  };
  // השמעה: bytea מגיע כ-hex עם קידומת \x
  S.getAudio = async function (attemptId) {
    var d = await table(sb().from('mt_audio').select('data,mime').eq('attempt_id', attemptId).limit(1));
    if (!d.length) return null;
    var hex = String(d[0].data || '').replace(/^\\x/, '');
    var u8 = new Uint8Array(hex.length / 2);
    for (var i = 0; i < u8.length; i++) u8[i] = parseInt(hex.substr(i * 2, 2), 16);
    return new Blob([u8], { type: d[0].mime || 'audio/wav' });
  };
  S.deleteAttempt = function (id) { return table(sb().from('mt_attempts').delete().eq('id', id)); };

  window.MTS = S;
})();
