// sw.js — Service Worker (PWA + offline).
// network-first לנכסי האפליקציה: תיקון/עדכון שנפרס מגיע למשתמש מיד.
// ה-cache משמש רק כגיבוי כשאין רשת. (cache-first עם CACHE קבוע גרם לכך
// שמשתמש שטען את האתר פעם אחת המשיך לקבל את הגרסה הישנה לנצח.)
const CACHE = 'cv3-v181';
const ASSETS = ['./', 'index.html', 'css/main.css', 'css/ads-editor.css', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png',
  'js/config.js', 'js/phone-utils.js', 'js/session-store.js', 'js/supabase.js', 'js/api.js', 'js/store.js', 'js/ui.js', 'js/sortui.js', 'js/auth.js',
  'js/author.js', 'js/students.js', 'js/student-contacts.js', 'js/picker.js', 'js/behavior.js', 'js/tla.js', 'js/tla-autofill.js', 'js/letter.js', 'js/form-templates.js', 'css/letter.css', 'js/passport.js', 'js/shacharit.js', 'js/medical.js', 'js/meds-info.js', 'js/meds.js', 'js/books.js', 'js/reading-assess.js', 'js/writing-track.js', 'js/writing-core.js', 'js/writing-tabs.js', 'js/writing-contests.js', 'js/certificate.js', 'js/tracking.js', 'js/dashboard.js',
  'js/admin.js', 'js/pettycash.js', 'js/lobby.js', 'js/forms.js', 'js/teacher.js', 'js/tasks.js',
  'js/calendar.js', 'js/trips.js', 'js/staffcard.js', 'js/guide-data.js', 'js/help.js', 'js/yemot.js', 'js/yemot-line.js', 'js/voicereports.js', 'js/messaging.js', 'js/asifa.js', 'js/asifa-staff.js', 'js/app.js',
  'js/student-docs.js', 'js/incidents.js', 'js/staff.js', 'vendor/html2canvas.min.js', 'vendor/jspdf.umd.min.js', 'js/pdf.js', 'js/exporter.js', 'js/ads-editor.js', 'vendor/xlsx-write-lite.js', 'js/taitzer.js', 'js/prints.js', 'vendor/xlsx-lite.js', 'js/labels.js', 'js/ai-insights.js', 'js/ai-help.js',
  'vendor/supabase.js', 'vendor/chart.umd.min.js',
  'vendor/heebo.css', 'vendor/bootstrap-icons.css',
  'js/call.js', 'js/ai-proxy.js', 'js/salary.js', 'js/team.js', 'js/quickdial.js', 'js/weekly.js', 'js/edu-sources.js', 'apple-touch-icon.png',
  // וקשרתם וכתבתם: המודול, הסגנון, הטקסטים והגופנים (כדי שיעבוד גם בלי רשת)
  'wkv/wkv.js', 'wkv/wkv.css', 'wkv/texts/shas.js', 'wkv/texts/bk-1.js', 'wkv/texts/bk-2.js', 'wkv/texts/bk-3.js', 'wkv/texts/bk-4.js', 'wkv/texts/bk-5.js',
  'wkv/texts/bk-6.js', 'wkv/texts/bk-7.js', 'wkv/texts/bk-8.js', 'wkv/texts/bk-9.js', 'wkv/texts/bk-10.js',
  'wkv/fonts/david-libre-bold.woff2', 'wkv/fonts/david-libre-regular.woff2', 'wkv/fonts/frank-ruhl-libre.woff2', 'wkv/fonts/ktav-yad-bold.woff2', 'wkv/fonts/ktav-yad-regular.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});
// מנקה גרסאות cache ישנות ותופס שליטה על הלשוניות הפתוחות
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;   // לא לשמור בקשות ל-Supabase/CDN
  if (u.pathname.indexOf('/demo/') !== -1 || u.search.indexOf('token=') !== -1) return;   // הדגמה וקישורים חתומים: לא נשמרים
  e.respondWith(
    // cache:'no-cache' — תמיד מאמת מול השרת (304 אם לא השתנה), כדי שעדכון ייתפס מיד
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        // מרעננים את ה-cache ברקע כדי שמצב אופליין יישאר עדכני
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      // נפילה ל-cache. ⚠️ נפילת ה-shell (index.html) היא **רק לניווט**: קודם
      // היא חלה על כל בקשה, ולכן תקלת רשת רגעית על קובץ JS החזירה HTML,
      // והדפדפן זרק "Unexpected token '<'" על כל סקריפט — האפליקציה נשברה
      // לגמרי עד רענון, בלי שום רמז מה קרה.
      .catch(() => caches.match(e.request).then(r =>
        r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
