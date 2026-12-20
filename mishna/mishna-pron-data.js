// mishna-pron-data.js — טבלת כללי ההגייה למבחן "משנה בעל פה". נתון נפרד מהלוגיקה (mishna-pron.js).
// הטבלה ריקה בכוונה: היא תמולא מנתונים אמיתיים (הקלטות שנבדקו ידנית), ולא מהשערות.
// פורמט: equiv = זוגות מילים מנורמלות (בלי ניקוד, עם אותיות רגילות במקום סופיות, באותיות קטנות),
// שנחשבות כ"הגייה מקובלת" זו של זו (למשל הגייה אשכנזית/ספרדית). סדר הזוג לא משנה.
// split/join: לא נדרש כאן. חיבור ופיצול מילים מטופלים בקוד (mergeSplit) לפי השוואה לנוסח.
(function (root) {
  'use strict';
  var DATA = {
    equiv: [
      // ["...", "..."],
    ]
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.MT_PRON_DATA = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
