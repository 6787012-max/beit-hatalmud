// demo-local.js — סוגיית בדיקה מקומית למצב הדגמה (בלי Supabase).
// ⚠️ זה לא טקסט גמרא ולא ניתוח של סוגיה: משפטים ניטרליים על סדר יום בבית מדרש,
// עם פתרון לדוגמה, רק כדי לבדוק שהמנגנון עובד. קוד המשימה: 123456.
(function () {
  'use strict';
  // [טקסט היחידה, סוג, רמה, ביאור]
  var UNITS = [
    ['בבית המדרש מתחילים את היום בשעה שבע בבוקר.', 'open', 0, 'ביאור לבדיקה: כך נפתח סדר היום.'],
    ['למה מתחילים כל כך מוקדם?', 'question', 1, 'ביאור לבדיקה: שואלים מה הסיבה.'],
    ['כדי שיהיה זמן להתכונן לפני השיעור.', 'answer', 2, 'ביאור לבדיקה: זמן ההכנה הוא הסיבה.'],
    ['אבל הרי בחורף עדיין חשוך בשעה הזאת.', 'difficulty', 1, ''],
    ['אלא בחורף מדליקים אור ולומדים באותה שעה.', 'answer', 2, 'ביאור לבדיקה: האור פותר את הקושי.'],
    ['שהרי הלוח התלוי בכניסה מורה כך.', 'proof', 3, ''],
    ['נמצא שסדר היום קבוע כל השנה.', 'conclusion', 0, 'ביאור לבדיקה: הלוח אחד לכל השנה.']
  ];
  var words = [], cuts = [], types = {}, levels = {}, notes = {};
  UNITS.forEach(function (u) {
    var start = words.length;
    if (start > 0) cuts.push(start);
    types[start] = u[1]; levels[start] = u[2];
    if (u[3]) notes[start] = u[3];
    words = words.concat(u[0].split(' '));
  });
  window.GM_DEMO_SUGYA = {
    id: 'demo-1',
    title: 'טקסט לבדיקת התוכנה בלבד',
    source: 'בדיקה — לא מקור',
    body: words.join(' '),
    mode: 'simple',
    show_hints: true,
    check_each_step: true,
    instructions: 'זהו טקסט לבדיקת התוכנה בלבד. חלקו אותו ליחידות, סמנו סוג לכל יחידה וחברו ביניהן.',
    answer: { cuts: cuts, types: types, levels: levels, notes: notes, opts: { explain: true, explainEarly: false } },
    task_code: '123456',
    active: true,
    created_by: 'local',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z'
  };
})();
