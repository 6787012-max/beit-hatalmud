// mv-core.js — לוגיקה טהורה של "בודק מבחנים" (בלי DOM ובלי רשת), כדי שאפשר לבדוק אותה ב-node.
// אחראי על: פירוק והכשרת JSON שמחזיר המודל, אימות מבנה, בניית הנחיות, ציונים, סיכומים ו-CSV.
// ההחלטה "נכון/חלקי/שגוי" נעשית במודל; הקוד הזה רק מוודא שהתשובה שלו שמישה, ומגביל ציונים לטווח.
(function (root) {
  'use strict';

  var VERDICTS = ['correct', 'partial', 'wrong', 'check'];
  var VERDICT_HE = { correct: 'נכון', partial: 'חלקי', wrong: 'לא נכון', check: 'לבדיקת הרב' };
  var STATUS_HE = { pending: 'ממתין', auto: 'נבדק אוטומטית', approved: 'אושר על ידי הרב' };

  // ---------- JSON מהמודל ----------
  // המודל לפעמים עוטף ב-```json, מוסיף מלל, או מחזיר כמה אובייקטים ברצף.
  // סורקים ספירת סוגריים שמתחשבת במחרוזות ובתווי escape, ומחזירים כל אובייקט שלם שמתפענח.
  function extractJsonObjects(text) {
    var t = String(text || '').replace(/```(?:json)?/gi, '');
    var out = [], i = 0;
    while (i < t.length) {
      var a = t.indexOf('{', i);
      if (a < 0) break;
      var depth = 0, inStr = false, esc = false, end = -1;
      for (var k = a; k < t.length; k++) {
        var ch = t[k];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = k; break; } }
      }
      if (end < 0) break;
      try { out.push(JSON.parse(t.slice(a, end + 1))); i = end + 1; }
      catch (e) { i = a + 1; }
    }
    return out;
  }

  // validate (אופציונלי): מחזיר את התוצאה של הראשון שעובר אימות. בלי validate: האובייקט הראשון התקין.
  function parseJsonLoose(text, validate) {
    var cands = [];
    var clean = String(text || '').replace(/```(?:json)?/gi, '').trim();
    // כל התשובה כ-JSON אחד (כולל מערך עליון)
    try { var whole = JSON.parse(clean); if (whole && typeof whole === 'object') cands.push(whole); } catch (e) { /* ממשיכים */ }
    extractJsonObjects(text).forEach(function (o) { if (cands.indexOf(o) < 0) cands.push(o); });
    // מערך עליון שעטוף במלל
    var a = clean.indexOf('['), b = clean.lastIndexOf(']');
    if (a >= 0 && b > a) { try { var arr = JSON.parse(clean.slice(a, b + 1)); if (Array.isArray(arr)) cands.push(arr); } catch (e2) { /* לא מערך תקין */ } }
    if (!cands.length) throw new Error('לא נמצא JSON בתשובה');
    if (typeof validate !== 'function') return cands[0];
    var lastErr = null;
    for (var j = 0; j < cands.length; j++) {
      try { return validate(cands[j]); } catch (e3) { lastErr = e3; }
    }
    throw lastErr;
  }

  // מוצא את מערך הפריטים בתשובה: מערך עליון, מפתח צפוי, מפתח חלופי נפוץ, עטיפה ב-data/result,
  // או כל מערך אובייקטים שיש בהם q. מחזיר null אם אין.
  function pickItems(obj, keys) {
    if (Array.isArray(obj)) return obj;
    if (!obj || typeof obj !== 'object') return null;
    for (var i = 0; i < keys.length; i++) if (Array.isArray(obj[keys[i]])) return obj[keys[i]];
    var wrappers = ['data', 'result', 'output', 'response'];
    for (var w = 0; w < wrappers.length; w++) {
      var inner = obj[wrappers[w]];
      if (inner && typeof inner === 'object') { var r = pickItems(inner, keys); if (r) return r; }
    }
    var ks = Object.keys(obj);
    for (var k = 0; k < ks.length; k++) {
      var v = obj[ks[k]];
      if (Array.isArray(v) && v.length && v.every(function (x) { return x && typeof x === 'object' && itemQ(x) !== null; })) return v;
    }
    // אובייקט בודד של פריט
    if (itemQ(obj) !== null) return [obj];
    return null;
  }
  function itemQ(x) {
    if (!x || typeof x !== 'object') return null;
    var v = x.q !== undefined ? x.q : (x.n !== undefined ? x.n : (x.question !== undefined ? x.question : x.number));
    return toNum(v);
  }

  function toNum(x) {
    if (x === null || x === undefined || x === '') return null;
    var n = Number(x);
    return isFinite(n) ? n : null;
  }

  // ציון לטווח [0, max], בשלבים של חצי נקודה
  function clampScore(x, max) {
    var n = toNum(x);
    if (n === null) return null;
    var m = toNum(max);
    if (m === null || m < 0) m = 0;
    n = Math.round(n * 2) / 2;
    return Math.min(Math.max(n, 0), m);
  }

  // ---------- שאלות ----------
  function normalizeQuestions(qs) {
    if (!Array.isArray(qs)) return [];
    return qs.map(function (q, i) {
      return {
        n: toNum(q.n) || (i + 1),
        text: String(q.text || '').trim(),
        answer: String(q.answer || '').trim(),
        principle: String(q.principle || '').trim(),
        max: toNum(q.max) === null ? 0 : toNum(q.max),
        notes: String(q.notes || '').trim()
      };
    }).filter(function (q) { return q.text; });
  }

  // ---------- אימות תשובת הקריאה ----------
  // מחזיר {student_name, answers:[{q,text,confidence,unclear}]} בלי תיקונים לטקסט.
  // שאלה שחסרה בתשובה מקבלת text='' ו-confidence=0, כדי שהרב יראה אותה.
  function validateRead(obj, questions) {
    if (!obj || typeof obj !== 'object') throw new Error('תשובת קריאה לא תקינה');
    var items = pickItems(obj, ['answers', 'results', 'items', 'responses', 'reads']);
    if (!items) throw new Error('חסר המערך answers');
    var byQ = {};
    items.forEach(function (a) {
      var q = itemQ(a);
      if (q !== null) byQ[q] = a;
    });
    var answers = questions.map(function (qq) {
      var a = byQ[qq.n] || {};
      var conf = toNum(a.confidence);
      if (conf === null) conf = byQ[qq.n] ? 0.5 : 0;
      conf = Math.min(Math.max(conf, 0), 1);
      return {
        q: qq.n,
        text: String(a.text || '').trim(),
        confidence: Math.round(conf * 100) / 100,
        unclear: Array.isArray(a.unclear) ? a.unclear.map(String).slice(0, 20) : []
      };
    });
    return {
      student_name: String((!Array.isArray(obj) && obj.student_name) || '').trim().slice(0, 120),
      answers: answers
    };
  }

  // ---------- אימות תשובת הבדיקה ----------
  // מחזיר מערך ציונים לכל שאלה. שאלה בלי בדיקה תקינה -> verdict 'check' וציון null.
  function validateGrade(obj, questions) {
    if (!obj || typeof obj !== 'object') throw new Error('תשובת בדיקה לא תקינה');
    var items = pickItems(obj, ['grades', 'results', 'items', 'evaluations', 'scores']);
    if (!items) throw new Error('חסר המערך grades');
    var byQ = {};
    items.forEach(function (g) {
      var q = itemQ(g);
      if (q !== null) byQ[q] = g;
    });
    return questions.map(function (qq) {
      var g = byQ[qq.n];
      if (!g) {
        return { q: qq.n, verdict: 'check', score: null, reason: 'לא התקבלה בדיקה לשאלה זו', missing: '', good: '', check: true };
      }
      var verdict = VERDICTS.indexOf(g.verdict) >= 0 ? g.verdict : 'check';
      var score = clampScore(g.score, qq.max);
      if (verdict === 'check') {
        // בדיקה לא ודאית: הציון המוצע נשמר לתיעוד, אבל לא נחשב בלי אישור הרב
        return { q: qq.n, verdict: 'check', score: score, reason: String(g.reason || ''), missing: String(g.missing || ''), good: String(g.good || ''), check: true };
      }
      if (score === null) verdict = 'check';
      return {
        q: qq.n, verdict: verdict, score: score,
        reason: String(g.reason || '').trim(),
        missing: String(g.missing || '').trim(),
        good: String(g.good || '').trim(),
        check: verdict === 'check'
      };
    });
  }

  // ---------- הנחיות ----------
  var READ_RULES =
    'אתה קורא כתב יד של תלמידים במבחן. תפקידך רק לקרוא, לא לתקן ולא לבדוק.\n' +
    '- העתק את מה שכתוב מילה במילה, כולל שגיאות כתיב ודקדוק. אל תתקן, אל תשלים ואל תשפר.\n' +
    '- אם מילה לא ברורה, שים אותה ברשימת unclear, ושים confidence נמוך (0 עד 1).\n' +
    '- אם לשאלה אין תשובה כתובה, החזר text ריק ו-confidence 0.\n' +
    '- אם רשום שם התלמיד בראש הדף, החזר אותו ב-student_name. אחרת החזר מחרוזת ריקה.\n' +
    '- החזר JSON בלבד, בלי הסברים ובלי markdown, בצורה הזאת:\n' +
    '{"student_name":"","answers":[{"q":1,"text":"","confidence":0.9,"unclear":[]}]}';

  function buildReadPrompt(questions) {
    var list = questions.map(function (q) { return 'שאלה ' + q.n + ': ' + q.text; }).join('\n');
    return READ_RULES + '\n\nהשאלות במבחן (מספרי השאלות חייבים להתאים לדף):\n' + list;
  }

  var GRADE_RULES =
    'אתה עוזר לרב לבדוק מבחן. הרב כתב את התשובה הנכונה ואת העיקרון שחייב להופיע.\n' +
    '- שפוט רק לפי תשובת הרב והעיקרון שכתב. אל תביא מקורות, שיטות או דעות משלך.\n' +
    '- שפוט לפי ההיגיון והעיקרון, לא לפי ניסוח זהה. תשובה נכונה בניסוח אחר היא נכונה.\n' +
    '- נכון = העיקרון מופיע והתשובה מדויקת. חלקי = חלק מהעיקרון מופיע או שחסר רכיב. לא נכון = העיקרון לא מופיע או סותר.\n' +
    '- אם הטקסט לא ברור, או שאינך בטוח בשיפוט, החזר verdict "check" ו-reason שמסביר למה.\n' +
    '- ציון score בין 0 לבין max של השאלה, בשלבים של חצי נקודה.\n' +
    '- reason: נימוק קצר בעברית פשוטה, עד שתי שורות. missing: מה חסר. good: מה טוב בתשובה.\n' +
    '- החזר JSON בלבד, בלי markdown, בצורה הזאת:\n' +
    '{"grades":[{"q":1,"verdict":"correct|partial|wrong|check","score":0,"reason":"","missing":"","good":""}]}';

  function buildGradePrompt(questions, readAnswers) {
    var byQ = {};
    (readAnswers || []).forEach(function (a) { byQ[a.q] = a; });
    var blocks = questions.map(function (q) {
      var r = byQ[q.n] || { text: '', confidence: 0 };
      var studentText = r.text ? r.text : '(לא נכתבה תשובה)';
      return 'שאלה ' + q.n + ' (מקסימום ' + q.max + ' נקודות)\n' +
        'השאלה: ' + q.text + '\n' +
        'תשובת הרב: ' + (q.answer || '(לא הוזנה)') + '\n' +
        'העיקרון שחייב להופיע: ' + (q.principle || '(לא הוזן)') + '\n' +
        (q.notes ? 'הערות הרב לבודק: ' + q.notes + '\n' : '') +
        'מה התלמיד כתב: ' + studentText + '\n' +
        'ביטחון בקריאה: ' + r.confidence;
    });
    return GRADE_RULES + '\n\nנתונים:\n\n' + blocks.join('\n\n');
  }

  // ---------- ציונים סופיים וסיכומים ----------
  // הציון הסופי: מה שהרב הזין גובר; בלעדיו ציון המודל.
  function finalScore(grade) {
    if (!grade) return null;
    if (grade.teacher_score !== null && grade.teacher_score !== undefined && grade.teacher_score !== '') {
      return toNum(grade.teacher_score);
    }
    return toNum(grade.score);
  }

  function submissionTotal(sub, questions) {
    var grades = Array.isArray(sub.grades) ? sub.grades : [];
    var byQ = {};
    grades.forEach(function (g) { byQ[g.q] = g; });
    var got = 0, max = 0, complete = true;
    questions.forEach(function (q) {
      max += toNum(q.max) || 0;
      var s = finalScore(byQ[q.n]);
      if (s === null) complete = false; else got += s;
    });
    return { got: got, max: max, complete: complete };
  }

  // סיכום לכיתה: שורה לכל תלמיד, וממוצע לכל שאלה (רק על ציונים שקיימים)
  function summarize(subs, questions) {
    var perQ = questions.map(function (q) {
      var vals = [];
      subs.forEach(function (s) {
        var g = (s.grades || []).filter(function (x) { return x.q === q.n; })[0];
        var v = finalScore(g);
        if (v !== null) vals.push(v);
      });
      var avg = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
      return { q: q.n, max: q.max, avg: avg, count: vals.length };
    });
    var rows = subs.map(function (s) {
      var cells = questions.map(function (q) {
        var g = (s.grades || []).filter(function (x) { return x.q === q.n; })[0];
        return finalScore(g);
      });
      return { id: s.id, student: s.student_name, cls: s.class_name || '', status: s.status, cells: cells, total: submissionTotal(s, questions) };
    });
    return { perQ: perQ, rows: rows };
  }

  // ---------- CSV שנפתח נכון באקסל בעברית ----------
  // BOM בהתחלה (בלעדיו אקסל קורא עברית כג'יבריש), פסיק כמפריד, ומרכאות לפי התקן.
  // הגנה מ-CSV injection: תא שמתחיל ב-= + - @ מקבל גרש לפנים.
  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(header, lines) {
    var out = [header.map(csvCell).join(',')];
    lines.forEach(function (l) { out.push(l.map(csvCell).join(',')); });
    return '﻿' + out.join('\r\n') + '\r\n';
  }

  // ---------- חלוקת קובץ כיתה לתלמידים לפי מספר עמודים ----------
  // perStudent=3 על 7 עמודים -> [[1,2,3],[4,5,6],[7]]
  function splitPages(pageCount, perStudent) {
    var n = Math.max(1, toNum(perStudent) || 1);
    var groups = [];
    for (var i = 0; i < pageCount; i += n) {
      var g = [];
      for (var j = i; j < Math.min(i + n, pageCount); j++) g.push(j + 1);
      groups.push(g);
    }
    return groups;
  }

  // ---------- ניסיון חוזר וכמות קריאות ----------
  // המתנה מדורגת על עומס בשרת (429/500/502/503): 2 שניות, 5 שניות, 10 שניות.
  var RETRY_DELAYS_MS = [2000, 5000, 10000];
  var RETRY_STATUS = [429, 500, 502, 503];
  // מודלי גיבוי כשהמודל הראשי עמוס. הפרוקסי מתיר כל gemini-*. (gemini-2.0-flash כבר לא קיים ב-API: מחזיר 404.)
  var FALLBACK_MODELS = ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite'];
  // חשיבה (thinkingConfig) נתמכת רק במשפחת 2.5 ומעלה; ב-2.0 הבקשה נדחית
  function supportsThinking(model) { return /^gemini-(2\.5|[3-9])/.test(String(model || '')); }
  function isRetryableStatus(s) { return RETRY_STATUS.indexOf(Number(s)) >= 0; }
  // מכסה יומית של הפרוקסי מחזירה 429 עם "מכסת". זה לא עומס, ולכן לא מנסים שוב אלא עוצרים.
  function isQuotaMessage(m) { return /מכסת/.test(String(m || '')); }
  // כל הגשה דורשת שתי קריאות ל-AI: קריאה (תמונה) ובדיקה (טקסט)
  var CALLS_PER_SUBMISSION = 2;
  var DAILY_CAP_ALL_SITE = 200;

  var api = {
    VERDICTS: VERDICTS, VERDICT_HE: VERDICT_HE, STATUS_HE: STATUS_HE,
    parseJsonLoose: parseJsonLoose, extractJsonObjects: extractJsonObjects, clampScore: clampScore, normalizeQuestions: normalizeQuestions,
    validateRead: validateRead, validateGrade: validateGrade,
    buildReadPrompt: buildReadPrompt, buildGradePrompt: buildGradePrompt,
    finalScore: finalScore, submissionTotal: submissionTotal, summarize: summarize,
    csvCell: csvCell, toCsv: toCsv, splitPages: splitPages,
    RETRY_DELAYS_MS: RETRY_DELAYS_MS, FALLBACK_MODELS: FALLBACK_MODELS, supportsThinking: supportsThinking, pickItems: pickItems, isRetryableStatus: isRetryableStatus, isQuotaMessage: isQuotaMessage,
    CALLS_PER_SUBMISSION: CALLS_PER_SUBMISSION, DAILY_CAP_ALL_SITE: DAILY_CAP_ALL_SITE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MV = api;
})(typeof window !== 'undefined' ? window : globalThis);
