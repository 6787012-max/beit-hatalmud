// auth.js — חלק 2: אימות (Supabase Auth) + הרשאות.
// אמת: OTP/Magic-Link במייל דרך Supabase (צד-שרת). במצב DEMO — כניסת צפייה לבחירת תפקיד.
// ההגנה האמיתית על הנתונים היא ה-RLS בצד-שרת; כאן זו רק חוויית משתמש.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const DEMO = !window.sb;
  const A = { currentUser: null };

  function buildLoginPage() {
    if ($('#page-login')) return;
    const sec = document.createElement('section');
    sec.className = 'page';
    sec.id = 'page-login';
    sec.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<div class="login-logo"><img src="img/logo.png" alt="לוגו המכינה" class="login-logo-img"></div>' +
        '<h2>כניסה למערכת</h2>' +
        '<p class="login-sub">מערכת מעקב — מכינה בית התלמוד</p>' +
        '<div id="loginAuto" class="login-msg" role="status"></div>' +
        // autocomplete=off + readonly עד מגע + ניקוי מושהה: מצמצמים מילוי אוטומטי של מנהל הסיסמאות במחשב משותף.
        '<label class="lbl" for="loginTz">' + (DEMO ? 'שם משתמש' : 'מספר טלפון') + '</label>' +
        '<input type="text" id="loginTz" name="bht_id" class="inp" placeholder="' + (DEMO ? 'השם המלא שלך' : 'מספר הטלפון שלך') + '" autocomplete="off" autocapitalize="off" spellcheck="false" readonly' + (DEMO ? '' : ' inputmode="tel"') + '>' +
        '<label class="lbl" for="loginPw">סיסמה</label>' +
        '<input type="password" id="loginPw" name="bht_secret" class="inp" placeholder="סיסמה (בפעם הראשונה — מספר הטלפון)" autocomplete="off" readonly>' +
        (DEMO ? '' :
          '<label class="login-personal" for="loginPersonal"><input type="checkbox" id="loginPersonal"> <span>זה המכשיר האישי שלי, להשאיר אותי מחובר</span></label>' +
          '<p class="login-hint login-personal-hint">אל תסמנו במחשב של חדר הרמי"ם או בכל מחשב משותף.</p>') +
        '<button class="btn-primary" id="loginBtn"><i class="bi bi-box-arrow-in-left"></i> כניסה</button>' +
        '<div id="loginMsg" class="login-msg"></div>' +
        (DEMO
          ? '<div class="demo-note" style="margin-top:14px"><i class="bi bi-info-circle"></i> הדגמה — כניסה בשם + טלפון כסיסמה. מנהל: <b>עמנואל רקובסקי</b> / <b>0548451402</b></div>'
          : '<p class="login-hint">כניסה במספר הטלפון; בפעם הראשונה הסיסמה היא אותו מספר. אין גישה? פנה למנהל.</p>') +
      '</div></div>';
    $('#pages').appendChild(sec);
    $('#loginBtn').addEventListener('click', doLogin);
    $('#loginPw').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
    $('#loginTz').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
    const pc = $('#loginPersonal');
    if (pc) pc.checked = !!(window.SessionStore && window.SessionStore.isPersonal());
    setupLoginFields();
    if (window.SessionStore && window.SessionStore.autoReason) {
      $('#loginAuto').textContent = 'החיבור נותק אוטומטית כי האתר נסגר. נא להיכנס מחדש.';
    }
  }

  // ── שדות כניסה נקיים במחשב משותף ──────────────────────────────────────
  // אתר לא יכול לחסום מנהל סיסמאות של הדפדפן; מצמצמים: readonly עד שהמשתמש נוגע בשדה,
  // וניקוי מושהה של מה שהדפדפן מילא לפני שהמשתמש הקליד משהו. הקלדה של המשתמש לעולם לא נמחקת.
  let userTyped = false;
  function loginFields() { return [$('#loginTz'), $('#loginPw')].filter(Boolean); }
  function clearLoginFields() {
    userTyped = false;
    loginFields().forEach(f => { f.value = ''; f.readOnly = true; });
    const pc = $('#loginPersonal');
    if (pc) pc.checked = !!(window.SessionStore && window.SessionStore.isPersonal());
  }
  function scrubAutofill() {
    if (userTyped) return;
    loginFields().forEach(f => { if (f.value) f.value = ''; });
  }
  function setupLoginFields() {
    loginFields().forEach(f => {
      const unlock = () => { f.readOnly = false; };
      f.addEventListener('pointerdown', unlock);
      f.addEventListener('touchstart', unlock, { passive: true });
      f.addEventListener('focus', () => { unlock(); scrubAutofill(); });
      // סימן שהמשתמש עצמו מקליד/מדביק (ולא מילוי אוטומטי): מרגע זה לא מנקים.
      ['keydown', 'beforeinput', 'paste', 'compositionstart'].forEach(ev =>
        f.addEventListener(ev, () => { userTyped = true; }));
    });
    [0, 150, 500, 1200, 2500].forEach(ms => setTimeout(scrubAutofill, ms));
  }
  // חזרה מ-bfcache: הדף משוחזר כמו שהיה, כולל מה שנכתב בשדות.
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    if (!DEMO && A.currentUser && window.SessionStore && !window.SessionStore.hasSession()) { window.UI.setGuard(null); location.reload(); return; }
    if (!A.currentUser) clearLoginFields();
  });

  async function doLogin() {
    const id = ($('#loginTz').value || '').trim();
    const pw = $('#loginPw').value || '';
    const msg = $('#loginMsg');
    if (!id || !pw) { msg.textContent = DEMO ? 'נא להזין שם וסיסמה.' : 'נא להזין מספר טלפון וסיסמה.'; return; }
    msg.textContent = 'מתחבר…';
    if (DEMO) {
      const users = await window.store.list('users');
      // כניסה לפי שם (וגם ת״ז/טלפון כגיבוי); סיסמה ראשונית = טלפון
      const u = users.find(x => (x.name === id || x.tz === id || x.phone === id) && x.password === pw && x.active !== false);
      if (!u) { msg.textContent = 'שם או סיסמה שגויים.'; return; }
      msg.textContent = '';
      clearLoginFields();
      await setUser({ id: u.id, name: u.name, role: u.role, tz: u.tz, perms: u.perms });
    } else {
      // Supabase: המזהה ממופה למייל סינתטי; הסיסמה מאומתת בצד-שרת (hashed).
      // כניסה לפי **מספר טלפון** (או מייל מלא). כניסה-לפי-שם בוטלה בכוונה:
      // ה-RPC email_by_name היה פתוח לאנונימי והחזיר את כתובת הכניסה (= הטלפון)
      // לפי שם איש צוות — ומאחר שסיסמת ברירת המחדל היא הטלפון, זו היתה
      // השתלטות על חשבון בשתי בקשות. אל תחזיר את ההרשאה ל-anon.
      let email, usedName = false;
      if (id.includes('@')) email = id;
      else if (/^[0-9()+\-\s]+$/.test(id)) email = id.replace(/[^0-9]/g, '') + '@bht.co.il';
      else { usedName = true; email = id + '@bht.co.il'; }
      // מסמנים "מכשיר אישי" לפני הכניסה, כדי שהחיבור ייכתב לאחסון הנכון.
      const SSt = window.SessionStore;
      const prevPersonal = SSt ? SSt.isPersonal() : false;
      const pcb = $('#loginPersonal');
      if (SSt) SSt.setPersonal(!!(pcb && pcb.checked));
      const { error } = await window.sb.auth.signInWithPassword({ email, password: pw });
      if (error) {
        if (SSt) SSt.setPersonal(prevPersonal);
        msg.textContent = usedName
          ? 'כניסה עם שם אינה נתמכת — נא להזין את מספר הטלפון שלך.'
          : 'מספר טלפון או סיסמה שגויים.';
        return;
      }
      msg.textContent = '';   // onAuthStateChange יטען את הפרופיל
      clearLoginFields();     // לא משאירים טלפון וסיסמה בשדות אחרי כניסה
    }
  }

  // יכולות לפי תפקיד (בקשת עמנואל): מסכים מותרים + מצב (מלא/צפייה-בלבד/הזנה-בלבד).
  function roleCaps(role) {
    // prints — כל איש צוות רואה שם רק את היתרה שלו (RLS), ולכן הוא אצל כולם.
    const money = ['pettycash', 'exporter', 'trips', 'ads', 'prints'];
    // מלמד: כל מעקב הלמידה — מעקב, נוכחות, מבחנים, מעקב קריאה ודרכון.
    // **בלי תל"א**: זו תכנית חינוכית אישית שנכתבת ע"י המחנך והצוות הרב-מקצועי.
    const entry = ['behavior', 'followup', 'attendance', 'tests', 'readassess', 'writetrack', 'passport', 'shacharit', 'weekly', 'prints', 'studentcontacts'];
    const nonMoney = ['behavior', 'followup', 'attendance', 'tests', 'readassess', 'writetrack', 'weekly', 'tla', 'passport', 'shacharit', 'students', 'studentcontacts', 'medical', 'incidents', 'forms', 'calendar', 'trips', 'reports', 'exporter', 'ads', 'prints'];
    switch (role) {
      case 'מנהל':  return { perms: null, mode: 'full', scoped: false };          // הכל + שינויים + כספים
      case 'מפקח':  return { perms: null, mode: 'readonly', scoped: false };       // הכל, ללא שינויים
      case 'מזכירה': return { perms: money, mode: 'full', scoped: false };          // כספים בלבד
      case 'מחנך':  return { perms: nonMoney, mode: 'full', scoped: true };        // הכל חוץ מכספים/ניהול, כיתתו בלבד
      // מלמד: **צפייה + הזנה** במסכי מעקב הלמידה שלו.
      // עד 30/08/2026 הוא היה 'writeonly', כלומר ה-CSS הסתיר ממנו כל רשימה —
      // גם את הרישומים שהוא עצמו הזין. בפועל אנשי צוות כמו אריה לייב קליין
      // נכנסו וראו מסך ריק, וגם כשהמנהל שייך להם שיעורים במסך ההגדרות זה לא
      // שינה כלום; רק המנהל ראה משהו. `writeonly` נשאר קיים כ-override ידני
      // במסך ההגדרות למי שבאמת רוצים לחסום ממנו צפייה.
      // scopeOptional: אם המנהל שייך למלמד שיעורים — הוא מוגבל אליהם; אם לא
      // שויכו לו שיעורים כלל, הוא רואה את כל התלמידים (כמו שה-RLS ממילא
      // מתיר לו). בלי זה חמשת המלמדים שאין להם שורת שיוץ היו מתאפסים לריק.
      case 'מלמד':  return { perms: entry, mode: 'full', scoped: true, scopeOptional: true };
      default:      return { perms: null, mode: 'full', scoped: false };            // legacy מורה
    }
  }
  window.roleCaps = roleCaps;

  async function setUser(u) {
    A.currentUser = u; window.currentUser = u;
    const caps = roleCaps(u.role);
    // הרשאות מסך: אם המנהל הגדיר perms פרטניות למשתמש — הן גוברות; אחרת ברירת-מחדל לפי התפקיד
    A.perms = (u.perms && u.perms.length) ? u.perms : caps.perms;
    // מי שמורשה למעקב ההתנהגות בהרשאות פרטניות (למשל מלמד עם perms מפורשים) מקבל גם פרטי תלמידים
    if (A.perms && A.perms.includes('behavior') && !A.perms.includes('studentcontacts')) A.perms = A.perms.concat(['studentcontacts']);
    // רמת גישה: אם המנהל הגדיר למשתמש override (full/readonly/writeonly) — גובר על ברירת-המחדל של התפקיד
    A.mode = (u.access_mode && ['full', 'readonly', 'writeonly'].includes(u.access_mode)) ? u.access_mode : caps.mode;
    A.scope = null;                    // null = הכל; מערך = כיתות מורשות
    if (caps.scoped && window.store) {
      try { const acc = await window.store.list('user_class_access', { eq: { user_id: u.id } }); A.scope = acc.map(x => x.class_id); } catch (_) { A.scope = []; }
      // מחנך בלי שיוץ = לא רואה אף אחד (וכך גם ה-RLS). מלמד בלי שיוץ = רואה
      // את כולם — הוא מזין לכל המכינה, ורשימה ריקה היתה מרוקנת לו את המסך.
      if (caps.scopeOptional && !A.scope.length) A.scope = null;
    }
    // אכיפת מצב צפייה/הזנה דרך class על ה-body (CSS מסתיר כפתורי פעולה / רשימות)
    document.body.classList.remove('mode-readonly', 'mode-writeonly');
    if (A.mode === 'readonly') document.body.classList.add('mode-readonly');
    else if (A.mode === 'writeonly') document.body.classList.add('mode-writeonly');
    renderUserInfo();
    filterByPermissions();
    // קישור ישיר למסך מסוים: index.html#lobby. אם המשתמש לא מורשה — showPage
    // עצמו יחזיר אותו לבית עם הודעה, ולכן אין צורך בבדיקה כפולה כאן.
    let want = 'home';
    try {
      const h = window.__wantPage || String(location.hash || '').replace('#', '');
      if (h && (window.MODULES || []).some(m => m.id === h)) want = h;
      window.__wantPage = '';           // חד-פעמי: לא לחזור לשם בכל רענון פרופיל
    } catch (_) {}
    // מי שההרשאה היחידה שלו היא דפי הגמרא: נכנס ישר אליהם, בלי מסך הבית
    if (want === 'home' && A.currentUser && A.currentUser.role !== 'מנהל' && A.perms && A.perms.length === 1 && A.perms[0] === 'wkv') want = 'wkv';
    // 'writetrack_home': נכנס ישר למעקב הכתיבה (ומשם אפשר לחזור לתפריט)
    if (want === 'home' && A.currentUser && A.currentUser.role !== 'מנהל' && A.perms && A.perms.includes('writetrack_home') && A.perms.includes('writetrack')) want = 'writetrack';
    if (window.showPage) window.showPage(want);
    // אחרי שהמסך נטען — בודקים אם הוא עדיין בסיסמת ברירת המחדל
    setTimeout(checkPasswordPolicy, 900);
  }

  function renderUserInfo() {
    const box = $('#userInfo');
    if (!box) return;
    if (A.currentUser) {
      box.innerHTML = '<span class="ui-name"><i class="bi bi-person-circle"></i> ' +
        (A.currentUser.name || '') + ' · ' + (A.currentUser.role || '') + '</span>' +
        '<button class="icon-btn" id="pwBtn" title="שינוי סיסמה" aria-label="שינוי סיסמה"><i class="bi bi-key"></i></button>' +
        '<button class="icon-btn" id="helpBtn" title="עזרה והדרכה" aria-label="עזרה"><i class="bi bi-question-lg"></i></button>' +
        '<button class="logout-btn" id="logoutBtn" type="button" title="יציאה מהמערכת" aria-label="יציאה"><i class="bi bi-box-arrow-right" aria-hidden="true"></i><span>יציאה</span></button>';
      const pb = $('#pwBtn'); if (pb) pb.addEventListener('click', changeOwnPassword);
      const hb = $('#helpBtn'); if (hb) hb.addEventListener('click', () => { if (window.cv3Help) { const a = document.querySelector('.page.active'); const id = a ? (a.id || '').replace('page-', '') : ''; window.cv3Help(id && id !== 'home' ? id : null); } });
      const lb = $('#logoutBtn'); if (lb) lb.addEventListener('click', logout);
      box.hidden = false;
    } else { box.innerHTML = ''; box.hidden = true; }
  }

  // שינוי סיסמה עצמי — זמין לכל משתמש מחובר (מנהל/מורה/צוות).
  // opts.force — הפעלה מתוך כפיית החלפת סיסמת ברירת המחדל: כותרת מסבירה,
  // ואם עבר הדדליין גם מודאל חוסם שאי אפשר לסגור.
  function changeOwnPassword(opts) {
    opts = opts || {};
    const u = A.currentUser; if (!u) return;
    // הסיסמה הראשונית היא הטלפון, ולכן היא פסולה כסיסמה חדשה — אחרת
    // "החלפתי" היתה יכולה להיות החלפה לאותו דבר בדיוק.
    const myId = String(u.tz || u.phone || (u.email || '').split('@')[0] || '').replace(/\D/g, '');
    const intro = opts.force
      ? '<div class="demo-note" style="margin:0 0 12px"><i class="bi bi-shield-exclamation"></i> ' +
        (opts.overdue
          ? '<b>חובה להחליף סיסמה כדי להמשיך.</b> הסיסמה שלך היא עדיין ברירת המחדל — מספר הטלפון — ' +
            'ומי שמכיר את המספר יכול להיכנס בשמך.'
          : '<b>הסיסמה שלך היא עדיין מספר הטלפון.</b> מי שמכיר את המספר יכול להיכנס בשמך. ' +
            'נא להחליף אותה' + (opts.daysLeft != null ? ' — נותרו ' + opts.daysLeft + ' ימים' : '') + '.') +
        '</div>'
      : '';
    window.UI.modal({
      title: opts.force ? 'החלפת סיסמה נדרשת' : 'שינוי הסיסמה שלי',
      saveLabel: 'עדכן סיסמה', saveAlways: true,
      noClose: !!opts.blocking,
      cancelLabel: opts.force ? 'אחר כך' : 'ביטול',
      bodyHTML: intro + '<div class="form-grid">' +
        '<label class="fld fld-wide"><span>סיסמה חדשה *</span><input class="inp mb0" id="cp_new" type="password" autocomplete="new-password"></label>' +
        '<label class="fld fld-wide"><span>אימות סיסמה *</span><input class="inp mb0" id="cp_conf" type="password" autocomplete="new-password"></label>' +
        '<div class="fld fld-wide"><span class="login-hint" style="margin:0">6 תווים לפחות, ולא מספר הטלפון. שימו לב: מנהל המערכת יכול לצפות בסיסמה — אל תשתמשו בסיסמה שיש לכם במקום אחר.</span></div>' +
        '</div>',
      onClose: opts.onClose,
      onSave: async (mel) => {
        const p1 = mel.querySelector('#cp_new').value, p2 = mel.querySelector('#cp_conf').value;
        if (!p1 || p1.length < 6) { window.UI.toast('סיסמה קצרה מדי (6 תווים לפחות)', 'err'); return false; }
        if (p1 !== p2) { window.UI.toast('הסיסמאות אינן תואמות', 'err'); return false; }
        if (myId && p1.replace(/\D/g, '') === myId) { window.UI.toast('אי אפשר לבחור את מספר הטלפון כסיסמה', 'err'); return false; }
        if (DEMO) { await window.store.update('users', u.id, { password: p1 }); }
        else if (window.sb) {
          const { error } = await window.sb.auth.updateUser({ password: p1 });
          if (error) { window.UI.toast('שגיאה: ' + error.message, 'err'); return false; }
          // מסמנים במסד שהמשתמש החליף בעצמו — זה מה שמכבה את ההתראה לתמיד.
          // הסיסמה כבר הוחלפה בפועל בשלב הקודם, אז לא חוזרים על השדה — אבל
          // אם הסימון עצמו נכשל בשקט, ההתראה תחזור לו בכניסה הבאה למרות
          // שהוא כבר עשה את מה שנדרש. לכן: עד 3 ניסיונות, ואם באמת נכשל —
          // מתריעים על כך במפורש במקום "הצליח" מטעה.
          let marked = false;
          for (let i = 0; i < 3 && !marked; i++) {
            // עותק לעיני המנהל (staff_passwords). נרשם רק אם תואם ל-hash האמיתי; כישלון לא חוסם.
            try { await window.sb.rpc('pw_record_own', { p_password: p1 }); } catch (_) {}
            try { const r = await window.sb.rpc('pw_mark_changed'); marked = r.data === true; }
            catch (_) { marked = false; }
            if (!marked && i < 2) await new Promise(res => setTimeout(res, 400));
          }
          if (!marked) {
            window.UI.toast('הסיסמה הוחלפה, אבל הסימון במערכת נכשל — ההתראה עלולה לחזור. נא לפנות למנהל.', 'err');
            A.pwOk = true;                          // לא לנעול את הסשן הנוכחי בגלל תקלת סימון
            if (opts.onDone) { try { opts.onDone(); } catch (_) {} }
            return true;
          }
        }
        A.pwOk = true;
        window.UI.toast('הסיסמה עודכנה בהצלחה');
        if (opts.onDone) { try { opts.onDone(); } catch (_) {} }
        return true;
      },
    });
  }

  // ── כפיית החלפת סיסמת ברירת המחדל ──────────────────────────────────────
  // סיסמת הכניסה הראשונית של כל איש צוות היא מספר הטלפון שלו, והמספרים
  // ידועים במוסד. עד היום זו היתה פרצה פתוחה ומתועדת ב-SECURITY.md.
  // שבוע ראשון: התראה שאפשר לדחות ("אחר כך"). אחריו: מודאל חוסם.
  // השבוע נספר מרגע ההתראה הראשונה (השרת קובע), ולא מרגע יצירת המשתמש —
  // כל הצוות קיים כבר חודש, וספירה מהיצירה היתה נועלת את כולם מיד.
  async function checkPasswordPolicy() {
    if (DEMO || !window.sb || !A.currentUser || A.pwOk) return;
    let st = null;
    try {
      const { data, error } = await window.sb.rpc('pw_status');
      if (error) return;                       // לא חוסמים כניסה בגלל תקלה בבדיקה
      st = Array.isArray(data) ? data[0] : data;
    } catch (_) { return; }
    if (!st || !st.needs_change) { A.pwOk = true; return; }
    // round ולא ceil: ברגע ההתראה הראשונה ההפרש הוא 7.0000x ימים, ו-ceil
    // היה מציג "נותרו 8 ימים" על חלון של שבוע. max(1) כדי שלא יוצג 0 ביום האחרון.
    const left = st.deadline
      ? Math.max(1, Math.round((new Date(st.deadline) - Date.now()) / 86400000))
      : null;
    const show = () => changeOwnPassword({
      force: true, overdue: !!st.overdue, blocking: !!st.overdue,
      daysLeft: (left != null && left > 0) ? left : null,
      // אחרי הדדליין אין דרך לצאת: סגירה כלשהי פותחת מחדש
      onClose: () => { if (st.overdue && !A.pwOk) setTimeout(show, 150); },
    });
    show();
  }

  function filterByPermissions() {
    const u = A.currentUser; if (!u) return;
    const isAdmin = u.role === 'מנהל';
    // כפתור "מפת הסוגיה" בכותרת: למנהל בלבד (בקשת יוסף 14/12/2026)
    const gmLink = document.getElementById('gemaraLink');
    if (gmLink) gmLink.hidden = !isAdmin;
    // הדגמה "והראנו בבנינו": רק משתמשים מורשים (רשימה מפורשת ב-vehareinu-demo.js)
    const vhLink = document.getElementById('demoLink');
    if (vhLink) vhLink.hidden = !(window.vhDemo && window.vhDemo.allowed(u));
    // כפתורי "משנה בעל פה" ו"בודק מבחנים": באותו כלל בדיוק כמו מפת הסוגיה (מנהל בלבד)
    const mishnaLink = document.getElementById('mishnaLink');
    if (mishnaLink) mishnaLink.hidden = !isAdmin;
    const mivLink = document.getElementById('mivchanimLink');
    if (mivLink) mivLink.hidden = !isAdmin;
    // כפתור "דפי עבודה לגמרא" (וקשרתם וכתבתם) באותו מקום ובאותו כלל: למנהל בלבד
    const wkLink = document.getElementById('wkvLink');
    if (wkLink) wkLink.hidden = !(isAdmin || (A.perms && A.perms.includes('wkv')));
    (window.MODULES || []).forEach(m => {
      let allowed;
      if (isAdmin) allowed = true;
      else if (m.adminOnly) allowed = false;
      else if (m.permOnly) allowed = !!(A.perms && A.perms.includes(m.id));   // רק הרשאה פרטנית פותחת
      else if (A.perms) allowed = A.perms.includes(m.id);   // הרשאות גרנולריות שהמנהל הגדיר
      else allowed = true;                                   // ברירת מחדל — כל המסכים הלא-ניהוליים
      const tile = document.querySelector('.tile[data-id="' + m.id + '"]');
      if (tile) tile.style.display = allowed ? '' : 'none';
      if (!allowed) { const p = document.getElementById('page-' + m.id); if (p) p.classList.remove('active'); }
    });
  }

  // יציאה: מנתקת רק את המכשיר הזה (scope local). גם אם הרשת נפלה, החיבור המקומי נמחק תמיד,
  // הסימון "מכשיר אישי" מתבטל, ובמצב חי הדף נטען מחדש כדי שנתוני המשתמש הקודם לא יישארו בזיכרון.
  // יציאה ביוזמת המשתמש שואלת אם יש פרטים שלא נשמרו (UI.askLeave). ניתוק כפוי לא שואל.
  let loggingOut = false;
  async function logout() {
    if (loggingOut) return;
    if (window.UI.unsaved()) { if (!await window.UI.askLeave() || loggingOut) return; }
    window.UI.setGuard(null);
    loggingOut = true;
    const btn = $('#logoutBtn'); if (btn) btn.disabled = true;
    if (!DEMO && window.sb) {
      try {
        await Promise.race([
          window.sb.auth.signOut({ scope: 'local' }),
          new Promise(r => setTimeout(r, 3500))
        ]);
      } catch (_) {}
      try { await Promise.race([window.sb.auth.stopAutoRefresh(), new Promise(r => setTimeout(r, 500))]); } catch (_) {}
    }
    if (window.SessionStore) window.SessionStore.clearAll();
    A.currentUser = null; window.currentUser = null; A.pwOk = false;
    document.body.classList.remove('mode-readonly', 'mode-writeonly');
    renderUserInfo();
    clearLoginFields();
    if (DEMO) { loggingOut = false; if (window.showPage) window.showPage('login'); return; }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
    location.reload();
  }

  async function loadProfile(user) {
    let role = 'צוות', name = user.email, perms = null, access_mode = null, tz = null;
    try {
      const { data } = await window.sb.from('profiles').select('*').eq('id', user.id).single();
      if (data) { role = data.role || 'צוות'; name = data.name || user.email; perms = data.perms || null; access_mode = data.access_mode || null; tz = data.tz || null; }
    } catch (_) {}
    // tz (=הטלפון) נחוץ כדי לפסול אותו כסיסמה חדשה. בלעדיו הבדיקה נשענה על
    // פיצול המייל הסינתטי, וזה נכון רק כל עוד מוסכמת המייל לא משתנה.
    setUser({ id: user.id, email: user.email, name, role, perms, access_mode, tz });
  }

  async function init() {
    buildLoginPage();
    renderUserInfo();
    if (DEMO) { if (window.showPage) window.showPage('login'); return; }
    try {
      const { data: { session } } = await window.sb.auth.getSession();
      if (session && session.user) await loadProfile(session.user);
      else if (window.showPage) window.showPage('login');
      window.sb.auth.onAuthStateChange(async (_e, s) => {
        const SSt = window.SessionStore;
        if (s && s.user) {
          // אירוע שהגיע מלשונית אחרת: המשתמש שלה אינו המשתמש של הלשונית הזאת.
          if (SSt && SSt.sessionUserId() !== s.user.id) return;
          // אל תטען מחדש ואל תחזור לבית אם זה אותו משתמש (רענון טוקן/מעבר טאב מפעילים את האירוע הזה) — רק אם התחלף
          if (!A.currentUser || A.currentUser.id !== s.user.id) await loadProfile(s.user);
        } else if (A.currentUser) {
          if (loggingOut) return;   // logout() מנקה ומרענן בעצמו
          if (_e === 'SIGNED_OUT' && SSt) { SSt.clearAuth(); window.UI.setGuard(null); location.reload(); return; }
          A.currentUser = null; window.currentUser = null; renderUserInfo(); clearLoginFields(); if (window.showPage) window.showPage('login');
        }
      });
    } catch (_) { if (window.showPage) window.showPage('login'); }
  }

  window.Auth = {
    init: init, logout: logout, changePassword: changeOwnPassword, get currentUser() { return A.currentUser; }, scopeClasses: function () { return A.scope; },
    get mode() { return A.mode || 'full'; }, isReadonly: function () { return A.mode === 'readonly'; },
    // האם מותר לערוך/למחוק **רשומה מסוימת**. מלמד רואה מעכשיו את כל הרישומים
    // של התלמידים שלו, אבל הוא לא הבעלים שלהם — הוא יכול לתקן רק מה שהוא
    // עצמו רשם. מנהל/מחנך/מזכירה — הכל, כמו קודם. (נאכף גם ב-RLS בשרת;
    // כאן זה רק כדי לא להציג כפתור שייכשל.)
    canEditRow: function (row) {
      const u = A.currentUser; if (!u) return false;
      if (A.mode === 'readonly') return false;
      if (u.role !== 'מלמד') return true;
      return !row || row.created_by == null || String(row.created_by) === String(u.id);
    },
    hasPermission: function (m) { const u = A.currentUser; if (!u) return false; return u.role === 'מנהל' || (m.permOnly ? !!(A.perms && A.perms.includes(m.id)) : !m.adminOnly); },
    canAccess: function (id) {
      const u = A.currentUser; if (!u) return false;
      if (u.role === 'מנהל') return true;
      // כדורים: מנהל, או מי שסומן במפורש (perms ∋ 'meds'). לא לפי ברירת המחדל של התפקיד.
      if (id === 'meds') return Array.isArray(u.perms) && u.perms.includes('meds');
      const m = (window.MODULES || []).find(x => x.id === id);
      if (m && m.adminOnly) return false;
      if (m && m.permOnly) return !!(A.perms && A.perms.includes(id));
      if (A.perms) return A.perms.includes(id);
      return true;
    },
  };
})();
