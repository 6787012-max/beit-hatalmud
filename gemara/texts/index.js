// index.js — רשימת ספריות הטקסט המובנות. כדי להוסיף פרק: להוסיף קובץ כמו bm-hamafkid.js לתיקייה הזאת
// (שדוחף אובייקט ל-window.GM_TEXTS) ולרשום את שמו כאן. הכול מקומי, בלי קריאה לרשת.
(function () {
  'use strict';
  window.GM_TEXTS = window.GM_TEXTS || [];
  var FILES = ['bm-hamafkid.js', 'bk-17-18.js', 'bm-hamafkid-scan.js'];
  var base = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/[^/]*$/, '') : 'texts/';
  function load(f) {
    return new Promise(function (res) {
      var s = document.createElement('script');
      s.src = base + f; s.onload = function () { res(true); }; s.onerror = function () { res(false); };
      document.head.appendChild(s);
    });
  }
  // הבטחה שנפתרת כשכל הקבצים נטענו (או נכשלו)
  window.GM_TEXTS_READY = Promise.all(FILES.map(load));
})();
