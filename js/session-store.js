// session-store.js — איחסון חיבור Supabase למחשבים משותפים (חדר הרמי"ם).
// נטען לפני supabase.js. ברירת המחדל: החיבור נשמר ב-sessionStorage, כלומר נעלם
// כשסוגרים את הלשונית/החלון/הדפדפן/האפליקציה, ושורד רענון ומעבר בין דפי האתר
// באותה לשונית. רק מכשיר שסומן "אישי" (העדפה ב-localStorage) שומר בקביעות.
//
// לא משתמשים ב-beforeunload/pagehide כדי לנתק: הם נורים גם ברענון ולא אמינים בנייד.
//
// הגנה מפני שחזור לשונית (כרום "המשך מהמקום שבו הפסקתי" / "פתח מחדש לשונית שנסגרה"
// משחזרים sessionStorage): בזמן שהדף פתוח נשמר זמן-פעילות אחרון (פעימה כל 20 שנ').
// טעינה שבה הפער גדול מ-GAP_MS מנתקת (חוץ מדף שהדפדפן זרק מהזיכרון וטוען מחדש).
// שינה של המחשב או לשונית רקע מואטת לא מנתקות דף שנשאר פתוח: הבדיקה נעשית רק בטעינה.
(function () {
  'use strict';
  var C = window.CV3 || {};
  var REF = '';
  try { REF = new URL(C.SUPABASE_URL).hostname.split('.')[0]; } catch (_) {}
  // מפתחות החיבור של Supabase לפרויקט הזה בלבד (sb-<ref>-auth-token ושאר הסיומות).
  var AUTH_PREFIX = REF ? 'sb-' + REF + '-auth-token' : '';
  var PREF = 'cv3_personal_device';
  var ACT = 'cv3_last_active';
  var OUT = 'cv3_logout_at';   // זמן היציאה האחרונה בדפדפן הזה: מנתק גם את שאר הלשוניות
  var GAP_MS = 120000, BEAT_MS = 20000;
  var mem = {};            // גיבוי בזיכרון כשהאחסון חסום או זורק שגיאה (החיבור יחזיק עד רענון)
  var autoReason = '';

  function ls() { try { return window.localStorage; } catch (_) { return null; } }
  function ss() { try { return window.sessionStorage; } catch (_) { return null; } }

  function isPersonal() { try { return ls().getItem(PREF) === '1'; } catch (_) { return false; } }
  function setPersonal(on) {
    try { if (on) ls().setItem(PREF, '1'); else ls().removeItem(PREF); } catch (_) {}
  }

  function authKeys(store) {
    var out = [];
    if (!store || !AUTH_PREFIX) return out;
    try {
      for (var i = 0; i < store.length; i++) {
        var k = store.key(i);
        if (k && k.indexOf(AUTH_PREFIX) === 0) out.push(k);
      }
    } catch (_) {}
    return out;
  }
  function removeAuthKeys(store) {
    authKeys(store).forEach(function (k) { try { store.removeItem(k); } catch (_) {} });
  }

  // המתאם ש-Supabase משתמש בו (auth.storage).
  var adapter = {
    getItem: function (k) {
      try { var s = isPersonal() ? ls() : ss(); var v = s.getItem(k); if (v !== null) return v; } catch (_) {}
      return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
    },
    setItem: function (k, v) {
      var p = isPersonal();
      try {
        (p ? ls() : ss()).setItem(k, v);
        delete mem[k];
        try { (p ? ss() : ls()).removeItem(k); } catch (_) {}
        return;
      } catch (_) {}
      mem[k] = v;
    },
    removeItem: function (k) {
      delete mem[k];
      try { ls().removeItem(k); } catch (_) {}
      try { ss().removeItem(k); } catch (_) {}
    }
  };

  function hasSession() {
    var s = isPersonal() ? ls() : ss();
    return authKeys(s).length > 0 || Object.keys(mem).some(function (k) { return k.indexOf(AUTH_PREFIX) === 0; });
  }

  // מזהה המשתמש של החיבור ששמור בלשונית הזאת. לכל לשונית חיבור משלה, אבל Supabase משדר
  // כניסה ויציאה בין לשוניות (BroadcastChannel), ולכן auth.js משווה לפני שהוא מציג משתמש.
  function sessionUserId() {
    try { return JSON.parse(adapter.getItem(AUTH_PREFIX)).user.id || ''; } catch (_) { return ''; }
  }
  // מוחק רק את החיבור של הלשונית הזאת (וגם את הקבוע), בלי לגעת בהעדפות.
  function clearAuth() {
    mem = {};
    removeAuthKeys(ls());
    removeAuthKeys(ss());
  }

  // ביטול החיבור בצד השרת (המכשיר הזה בלבד), בלי לחכות. נכשל בשקט.
  function revokeRemote() {
    try {
      var raw = ss().getItem(AUTH_PREFIX);
      var tok = raw && JSON.parse(raw).access_token;
      if (tok && C.SUPABASE_URL && window.fetch) {
        fetch(C.SUPABASE_URL + '/auth/v1/logout?scope=local', {
          method: 'POST', keepalive: true,
          headers: { apikey: C.SUPABASE_ANON_KEY || '', Authorization: 'Bearer ' + tok }
        }).catch(function () {});
      }
    } catch (_) {}
  }

  // מוחק את כל מפתחות החיבור בשני האחסונים ואת הסימון "מכשיר אישי".
  function clearAll() {
    mem = {};
    removeAuthKeys(ls());
    removeAuthKeys(ss());
    try { ss().removeItem(ACT); } catch (_) {}
    setPersonal(false);
    // כתיבה ל-localStorage מפעילה אירוע storage בשאר הלשוניות, גם כשאין רשת.
    try { ls().setItem(OUT, String(Date.now())); } catch (_) {}
  }

  // יצאו בלשונית אחרת אחרי שהלשונית הזאת הייתה פעילה לאחרונה (למשל לשונית שנסגרה ושוחזרה).
  function loggedOutElsewhere() {
    try {
      var t = Number(ss().getItem(ACT)) || 0, o = Number(ls().getItem(OUT)) || 0;
      return !!(t && o > t && authKeys(ss()).length);
    } catch (_) { return false; }
  }

  function gapExpired() {
    if (loggedOutElsewhere()) return true;
    if (isPersonal()) return false;
    var s = ss(); if (!s) return false;
    if (!authKeys(s).length) return false;
    if (document.wasDiscarded) return false;          // לשונית שנזרקה מהזיכרון וחזרה: אותה לשונית
    var t = 0; try { t = Number(s.getItem(ACT)) || 0; } catch (_) {}
    if (!t) return false;
    return (Date.now() - t) > GAP_MS;
  }

  // בודק ומנתק אם צריך. מחזיר true אם נותק עכשיו.
  function enforce() {
    if (!gapExpired()) return false;
    revokeRemote();
    removeAuthKeys(ss());
    autoReason = 'gap';
    return true;
  }

  function beat() {
    if (isPersonal()) return;
    try { ss().setItem(ACT, String(Date.now())); } catch (_) {}
  }

  // 1) חיבור ישן שנשמר בקביעות ב-localStorage במכשיר שלא סומן אישי: נמחק.
  //    נוגע רק במפתחות החיבור של הפרויקט הזה, לא בהעדפות או בטיוטות.
  if (!isPersonal()) removeAuthKeys(ls());
  // 2) שחזור לשונית אחרי פער: מנתק לפני שהלקוח נוצר.
  enforce();
  beat();
  setInterval(beat, BEAT_MS);
  document.addEventListener('visibilitychange', function () { beat(); });
  window.addEventListener('pagehide', beat);
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && enforce()) { if (window.UI) window.UI.setGuard(null); location.reload(); return; }   // bfcache אחרי פער
    beat();
  });

  // יציאה בלשונית אחת מנתקת את כל הלשוניות של האתר באותו דפדפן. בלי זה לשונית שנייה
  // הייתה מציגה מסך כניסה בזמן שהחיבור עוד שמור בה, ורענון היה מחזיר את המשתמש הקודם.
  window.addEventListener('storage', function (e) {
    if (e.key !== OUT || !e.newValue) return;
    var had = hasSession() || !!window.currentUser;
    clearAuth();
    if (had) { if (window.UI) window.UI.setGuard(null); location.reload(); }
  });

  window.SessionStore = {
    adapter: adapter,
    isPersonal: isPersonal,
    setPersonal: setPersonal,
    hasSession: hasSession,
    sessionUserId: sessionUserId,
    clearAuth: clearAuth,
    clearAll: clearAll,
    get autoReason() { return autoReason; }
  };
})();
