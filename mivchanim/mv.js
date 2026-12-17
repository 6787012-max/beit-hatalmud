// mv.js — "בודק מבחנים": מסך הרב והצוות. ממשק, שמירה ב-Supabase (ex_*), וקריאות ל-Gemini דרך ai-proxy.
// הלוגיקה הטהורה (פירוק JSON, ציונים, הנחיות, CSV) נמצאת ב-mv-core.js.
// כללים: ה-AI לא מייצר תשובות נכונות (את אלה כותב הרב). כל ציון של המודל נשמר כהצעה בלבד,
// ציון הרב גובר ונרשם ביומן. שמות תלמידים לא נכתבים ללוג ולא לקבצים בריפו.
(function () {
  'use strict';

  var MV = window.MV;
  var MODEL = 'gemini-2.5-flash';
  var MAX_PAGES_PER_UPLOAD = 200;
  var app = null;
  var view = null;
  var st = {
    me: null,          // {id}
    exams: [],         // רשימת מבחנים (בלי תמונות)
    exam: null,        // מבחן נבחר לבדיקה/סיכום
    subs: [],          // הגשות של המבחן הנבחר (בלי תמונות)
    tab: 'exams',
    review: null,      // הגשה פתוחה לבדיקה
    reviewPages: [],   // תמונות ההגשה הפתוחה
    orig: null,        // מצב מקורי של השדות שהרב יכול לשנות (ליומן)
    exForm: null,      // טיוטת מבחן בעריכה
    failed: {},        // הגשות שנכשלו בבדיקה האחרונה (מציגים "בדוק שוב")
    stopRun: false     // עצירה ידנית של התור
  };

  // ---------- עזר ----------
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function say(el, text, kind) { if (el) { el.textContent = text || ''; el.className = 'mv-msg' + (kind ? ' ' + kind : ''); } }
  function friendly(e) {
    var m = String((e && e.message) || e || '');
    if (/permission denied|row-level|42501|401|403/i.test(m)) return 'אין הרשאה לפעולה הזאת. בדוק שאתה מחובר כאיש צוות פעיל.';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'אין תקשורת עם השרת (בדוק חיבור או סינון רשת).';
    return m || 'שגיאה לא ידועה';
  }
  function fmt(n) { return n === null || n === undefined || n === '' ? '—' : String(n); }
  function fmtDate(iso) { try { return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return iso || ''; } }
  function tagStatus(s) { return '<span class="tag ' + esc(s) + '">' + esc(MV.STATUS_HE[s] || s) + '</span>'; }
  function tagVerdict(v) { return '<span class="tag ' + esc(v) + '">' + esc(MV.VERDICT_HE[v] || v) + '</span>'; }
  function isDemo() { return !window.sb; }

  // ---------- חיבור ----------
  async function db(p) {
    var r = await p;
    if (r.error) throw new Error(friendly(r.error));
    return r.data;
  }

  // ---------- AI ----------
  // קריאה אחת ל-Gemini דרך הפרוקסי. מחזיר טקסט. חריגה מהמכסה או נחיתה בגבול האסימונים לא מנסים שוב.
  async function callGemini(parts, opts, model) {
    opts = opts || {};
    model = model || MODEL;
    var body = {
      contents: [{ role: 'user', parts: parts }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 8192,
        responseMimeType: 'application/json'
      }
    };
    // gemini-2.5 מוציא חשיבה מתוך maxOutputTokens (CLAUDE.md). לקריאה לא צריך חשיבה.
    // מודל בלי חשיבה (2.0) דוחה את thinkingConfig, לכן לא שולחים לו.
    if (MV.supportsThinking(model)) body.generationConfig.thinkingConfig = { thinkingBudget: opts.thinking || 0 };
    var res = await window.cv3call(model, body);
    var d = await res.json().catch(function () { return null; });
    if (!res.ok || !d) {
      var msg = (d && d.error && d.error.message) || ('שגיאה ' + res.status);
      var err = new Error(msg);
      err.status = res.status;
      err.quota = res.status === 429 && MV.isQuotaMessage(msg);
      throw err;
    }
    var c = (d.candidates || [])[0] || {};
    if (c.finishReason === 'MAX_TOKENS') throw new Error('התשובה נחתכה (מגבלת אורך). נסה להעלות פחות עמודים בכל פעם.');
    // מדלגים על חלקי חשיבה (thought) ועל חלקים בלי טקסט (למשל thoughtSignature)
    var text = ((c.content || {}).parts || []).filter(function (p) { return p && !p.thought && typeof p.text === 'string'; })
      .map(function (p) { return p.text; }).join('\n').trim();
    if (!text) throw new Error('לא התקבלה תשובה מהמודל');
    return text;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // קריאה עם אימות מבנה. עומס בשרת (429/500/502/503): המתנה 2, 5, 10 שניות על המודל הראשי,
  // ואם עדיין עמוס עוברים למודלי הגיבוי (MV.FALLBACK_MODELS), לכל אחד המתנה קצרה אחת.
  // תשובה לא תקינה: ניסיון חוזר אחד. מכסה יומית של הפרוקסי: עוצרים מיד.
  // opts.meta (אופציונלי) מקבל {model, fallback} של המודל שענה בפועל.
  async function callJson(parts, validate, opts) {
    opts = opts || {};
    var models = [MODEL].concat(MV.FALLBACK_MODELS || []);
    var lastErr = null, sawOverload = false;
    for (var mi = 0; mi < models.length; mi++) {
      var model = models[mi];
      var delays = mi === 0 ? MV.RETRY_DELAYS_MS : [2000];
      var waits = 0, parseRetry = 0;
      if (mi > 0 && opts.onWait) opts.onWait('השרת עמוס, עובר למודל גיבוי (' + model + ')');
      for (;;) {
        var text = null;
        try {
          text = await callGemini(parts, opts, model);
          var out = MV.parseJsonLoose(text, validate);
          if (opts.meta) { opts.meta.model = model; opts.meta.fallback = mi > 0; }
          if (mi > 0) console.warn('[mv] נבדק במודל גיבוי: ' + model);
          return out;
        } catch (e) {
          lastErr = e;
          if (e.quota || /נחתכה/.test(String(e.message))) { mi = models.length; break; }
          if (e.status) {
            if (MV.isRetryableStatus(e.status)) {
              sawOverload = true;
              if (waits < delays.length) {
                var ms = delays[waits++];
                if (opts.onWait) opts.onWait('השרת עמוס, מנסה שוב (בעוד ' + (ms / 1000) + ' שניות)');
                await sleep(ms);
                continue;
              }
              break; // עוברים למודל הבא
            }
            // שגיאה שאינה עומס: במודל הראשי (400/401/403) אין טעם בגיבוי. במודל גיבוי, או כשהמודל הוסר (404), עוברים הלאה
            if (mi > 0 || e.status === 404) break;
            mi = models.length;
            break;
          }
          if (text !== null) {
            // תשובה שלא עברה אימות: שומרים את תחילתה לאבחון (בלי שמות תלמידים בקבצים, רק בקונסולה)
            console.warn('[mv] תשובת ' + model + ' לא עברה אימות (' + e.message + '). 500 תווים ראשונים: ' + String(text).slice(0, 500));
          }
          if (parseRetry < 2) { parseRetry++; continue; }
          break;
        }
      }
    }
    if (lastErr.quota) { var q = new Error('הגענו למכסה היומית של ה-AI (לכל האתר). נסה מחר.'); q.quota = true; throw q; }
    if (sawOverload) {
      throw new Error('השרת עמוס כרגע, ולא הצלחנו אחרי כמה ניסיונות (כולל מודלי גיבוי). ההגשה נשארה ממתינה. לחץ "בדוק שוב" בעוד כמה דקות.');
    }
    throw new Error('המודל לא החזיר תשובה תקינה (' + lastErr.message + '). נסה שוב.');
  }

  // ---------- המרת קבצים לתמונות ----------
  function canvasToB64(source, w, h, maxSide) {
    var k = Math.min(1, maxSide / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    var x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }

  async function imagePages(file, maxSide) {
    var bmp = await createImageBitmap(file);
    return [canvasToB64(bmp, bmp.width, bmp.height, maxSide)];
  }

  async function pdfPages(file, maxSide) {
    var lib = window.pdfjsLib;
    if (!lib) throw new Error('ספריית ה-PDF לא נטענה (vendor/pdf.min.js).');
    lib.GlobalWorkerOptions.workerSrc = '../vendor/pdf.worker.min.js';
    var buf = await file.arrayBuffer();
    var pdf = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
    var out = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var page = await pdf.getPage(i);
      var vp0 = page.getViewport({ scale: 1 });
      var vp = page.getViewport({ scale: maxSide / Math.max(vp0.width, vp0.height) });
      var c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      var x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: x, viewport: vp }).promise;
      out.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      if (out.length > MAX_PAGES_PER_UPLOAD) throw new Error('יותר מדי עמודים בקובץ אחד');
    }
    return out;
  }

  async function fileToPages(file, maxSide) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return pdfPages(file, maxSide);
    if (/^image\//.test(file.type)) return imagePages(file, maxSide);
    throw new Error('סוג קובץ לא נתמך: ' + file.name + ' (נתמכים תמונות ו-PDF)');
  }

  // ---------- כניסה ----------
  async function boot() {
    app = $('#app');
    if (isDemo()) {
      $('#modeBanner').hidden = false;
      app.innerHTML = '<div class="mv-panel mv-err">אין חיבור לשרת. פתח את האתר הראשי והתחבר, ואז חזור לכאן באותה לשונית.</div>';
      return;
    }
    if (window.CV3_LOAD_ERROR) {
      app.innerHTML = '<div class="mv-panel mv-err">' + esc(window.CV3_LOAD_ERROR) + '</div>';
      return;
    }
    try {
      var s = await window.sb.auth.getSession();
      var session = s && s.data && s.data.session;
      if (!session) { loginNeeded(); return; }
      st.me = { id: session.user.id };
      var prof = await db(window.sb.from('profiles').select('role,active').eq('id', st.me.id).single());
      if (!prof || !prof.active) {
        app.innerHTML = '<div class="mv-panel mv-err">אין לחשבון הזה הרשאת צוות פעילה.</div>';
        return;
      }
    } catch (e) {
      app.innerHTML = '<div class="mv-panel mv-err">' + esc(friendly(e)) + '</div>';
      return;
    }
    shell();
    showTab('exams');
  }

  function loginNeeded() {
    app.innerHTML = '<div class="mv-panel mv-center"><h2>צריך להתחבר</h2>' +
      '<p>בודק המבחנים פתוח רק לאנשי צוות מחוברים. התחבר באתר הראשי, ואז פתח את הכלי מתוכו באותה לשונית.</p>' +
      '<a class="mv-btn primary" href="../index.html"><i class="bi bi-box-arrow-in-left"></i> לאתר הראשי להתחברות</a></div>';
  }

  function shell() {
    app.innerHTML =
      '<nav class="mv-tabs" role="tablist">' +
      '<button class="mv-tab" role="tab" data-tab="exams">מבחנים</button>' +
      '<button class="mv-tab" role="tab" data-tab="check">העלאה ובדיקה</button>' +
      '<button class="mv-tab" role="tab" data-tab="review">בדיקת הרב</button>' +
      '<button class="mv-tab" role="tab" data-tab="summary">סיכומים</button>' +
      '</nav><div id="view"></div>';
    view = $('#view');
    app.querySelectorAll('.mv-tab').forEach(function (b) {
      b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
    });
  }

  function showTab(tab) {
    st.tab = tab;
    app.querySelectorAll('.mv-tab').forEach(function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === tab ? 'true' : 'false');
    });
    if (tab === 'exams') return renderExams();
    if (tab === 'check') return renderCheck();
    if (tab === 'review') return renderReviewTab();
    if (tab === 'summary') return renderSummary();
  }

  // ---------- טעינה ----------
  async function loadExams() {
    st.exams = await db(window.sb.from('ex_exams')
      .select('id,title,subject,grade,questions,active,created_at')
      .order('created_at', { ascending: false }));
    return st.exams;
  }

  async function loadSubs(examId) {
    st.subs = await db(window.sb.from('ex_submissions')
      .select('id,exam_id,student_name,class_name,status,grades,read_json,total,created_at,updated_at')
      .eq('exam_id', examId)
      .order('class_name', { ascending: true })
      .order('student_name', { ascending: true }));
    return st.subs;
  }

  function examQuestions(exam) { return MV.normalizeQuestions(exam && exam.questions); }

  function examSelect(id, selectedId) {
    var opts = st.exams.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === selectedId ? ' selected' : '') + '>' + esc(e.title) + (e.grade ? ' (' + esc(e.grade) + ')' : '') + '</option>';
    }).join('');
    return '<select id="' + id + '">' + (opts || '<option value="">אין מבחנים עדיין</option>') + '</select>';
  }

  // ---------- מבחנים ----------
  async function renderExams() {
    view.innerHTML = '<div class="mv-panel"><div class="mv-row"><h2 style="flex:1;margin:0">המבחנים</h2>' +
      '<button class="mv-btn primary" id="newExam"><i class="bi bi-plus-lg"></i> מבחן חדש</button></div>' +
      '<div id="exList" class="mv-table-wrap"><div class="mv-msg">טוען…</div></div><div id="exMsg" class="mv-msg"></div></div>' +
      '<div id="exForm"></div>';
    $('#newExam').addEventListener('click', function () { openExamForm(null); });
    try {
      await loadExams();
      drawExamList();
    } catch (e) { say($('#exMsg'), friendly(e), 'bad'); }
  }

  function drawExamList() {
    var el = $('#exList');
    if (!st.exams.length) { el.innerHTML = '<div class="mv-msg">עדיין אין מבחנים. לחץ "מבחן חדש" כדי להתחיל.</div>'; return; }
    var rows = st.exams.map(function (e) {
      var qs = examQuestions(e);
      var max = qs.reduce(function (a, q) { return a + (q.max || 0); }, 0);
      return '<tr><td>' + esc(e.title) + '</td><td>' + esc(e.subject || '') + '</td><td>' + esc(e.grade || '') + '</td>' +
        '<td class="num">' + qs.length + '</td><td class="num">' + max + '</td><td>' + fmtDate(e.created_at) + '</td>' +
        '<td><button class="mv-btn small" data-act="edit" data-id="' + esc(e.id) + '">עריכה</button> ' +
        '<button class="mv-btn small" data-act="check" data-id="' + esc(e.id) + '">בדיקה</button> ' +
        '<button class="mv-btn small" data-act="sum" data-id="' + esc(e.id) + '">סיכום</button> ' +
        '<button class="mv-btn small danger" data-act="del" data-id="' + esc(e.id) + '">מחיקה</button></td></tr>';
    }).join('');
    el.innerHTML = '<table class="mv-table"><thead><tr><th>שם המבחן</th><th>מקצוע</th><th>כיתה</th><th>שאלות</th><th>ניקוד</th><th>נוצר</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
    el.querySelectorAll('button[data-act]').forEach(function (b) {
      b.addEventListener('click', function () { examAction(b.getAttribute('data-act'), b.getAttribute('data-id')); });
    });
  }

  async function examAction(act, id) {
    var exam = st.exams.filter(function (e) { return e.id === id; })[0];
    if (!exam) return;
    if (act === 'edit') return openExamForm(exam);
    if (act === 'check') { st.exam = exam; return showTab('check'); }
    if (act === 'sum') { st.exam = exam; return showTab('summary'); }
    if (act === 'del') {
      if (!window.confirm('למחוק את המבחן "' + exam.title + '" ואת כל ההגשות והדפים שלו? לא ניתן לשחזר.')) return;
      try {
        await db(window.sb.from('ex_exams').delete().eq('id', id).select('id'));
        if (st.exam && st.exam.id === id) st.exam = null;
        say($('#exMsg'), 'המבחן נמחק.', 'ok');
        await loadExams(); drawExamList();
      } catch (e) { say($('#exMsg'), friendly(e), 'bad'); }
    }
  }

  // טופס מבחן: שאלות עם תשובה ועיקרון שהרב כותב. ה-AI יכול רק להציע נוסח שאלות מהטופס הריק.
  async function openExamForm(exam) {
    var box = $('#exForm');
    var draft;
    if (exam) {
      draft = { id: exam.id, title: exam.title, subject: exam.subject || '', grade: exam.grade || '', questions: examQuestions(exam), formImage: undefined, formChanged: false };
      try {
        var full = await db(window.sb.from('ex_exams').select('form_image').eq('id', exam.id).single());
        draft.formImage = full && full.form_image ? full.form_image : null;
      } catch (_) { draft.formImage = null; }
    } else {
      draft = { id: null, title: '', subject: '', grade: '', questions: [{ n: 1, text: '', answer: '', principle: '', max: 0, notes: '' }], formImage: null, formChanged: false };
    }
    st.exForm = draft;
    box.innerHTML = '<div class="mv-panel" id="exFormPanel"><h2>' + (exam ? 'עריכת מבחן' : 'מבחן חדש') + '</h2>' +
      '<div class="mv-row">' +
      '<label class="mv-field">שם המבחן<input type="text" id="fTitle" value="' + esc(draft.title) + '" maxlength="200" style="min-width:260px"></label>' +
      '<label class="mv-field">מקצוע או סוגיה<input type="text" id="fSubject" value="' + esc(draft.subject) + '" maxlength="120"></label>' +
      '<label class="mv-field">כיתה<input type="text" id="fGrade" value="' + esc(draft.grade) + '" maxlength="60"></label>' +
      '</div>' +
      '<div class="mv-row"><label class="mv-field">טופס ריק (אופציונלי, תמונה או PDF)<input type="file" id="fForm" accept="image/*,application/pdf"></label>' +
      '<button class="mv-btn" id="fSuggest"><i class="bi bi-magic"></i> הצע נוסח שאלות מהטופס (AI)</button>' +
      '<span class="mv-msg" id="fFormMsg">' + (draft.formImage ? 'יש טופס ריק שמור' : 'אין טופס ריק') + '</span></div>' +
      '<h3>שאלות, תשובה נכונה ועיקרון</h3>' +
      '<p class="mv-msg">התשובה והעיקרון נכתבים על ידך בלבד. המודל לא מייצר תשובות.</p>' +
      '<div class="mv-qhead"><span>מס׳</span><span>נוסח השאלה</span><span>התשובה הנכונה</span><span>העיקרון שחייב להופיע</span><span>ניקוד</span><span></span></div>' +
      '<div id="qRows"></div>' +
      '<div class="mv-row"><button class="mv-btn" id="addQ"><i class="bi bi-plus-lg"></i> שאלה נוספת</button></div>' +
      '<div class="mv-row"><button class="mv-btn primary" id="saveExam"><i class="bi bi-check2"></i> שמור מבחן</button>' +
      '<button class="mv-btn" id="cancelExam">ביטול</button></div><div id="fMsg" class="mv-msg"></div></div>';
    drawQRows();
    $('#addQ').addEventListener('click', function () {
      syncQDraft();
      draft.questions.push({ n: draft.questions.length + 1, text: '', answer: '', principle: '', max: 0, notes: '' });
      drawQRows();
    });
    $('#fForm').addEventListener('change', function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f) return;
      say($('#fFormMsg'), 'מעבד את הטופס…');
      fileToPages(f, 1400).then(function (pages) {
        draft.formImage = pages[0];
        draft.formChanged = true;
        say($('#fFormMsg'), 'הטופס נטען (עמוד ראשון).', 'ok');
      }).catch(function (e) { say($('#fFormMsg'), friendly(e), 'bad'); });
    });
    $('#fSuggest').addEventListener('click', suggestQuestions);
    $('#saveExam').addEventListener('click', saveExam);
    $('#cancelExam').addEventListener('click', function () { box.innerHTML = ''; });
  }

  function drawQRows() {
    var d = st.exForm;
    $('#qRows').innerHTML = d.questions.map(function (q, i) {
      return '<div class="mv-qrow" data-i="' + i + '">' +
        '<div class="n">' + (i + 1) + '</div>' +
        '<textarea data-f="text" placeholder="נוסח השאלה">' + esc(q.text) + '</textarea>' +
        '<textarea data-f="answer" placeholder="התשובה הנכונה, כפי שהרב כותב">' + esc(q.answer) + '</textarea>' +
        '<textarea data-f="principle" placeholder="מה חייב להופיע בתשובה">' + esc(q.principle) + '</textarea>' +
        '<input type="number" min="0" step="0.5" data-f="max" value="' + esc(q.max || '') + '">' +
        '<button class="mv-btn small danger rm" title="הסר שאלה" aria-label="הסר שאלה">×</button></div>';
    }).join('');
    $('#qRows').querySelectorAll('.mv-qrow').forEach(function (row) {
      row.querySelector('.rm').addEventListener('click', function () {
        syncQDraft();
        var i = Number(row.getAttribute('data-i'));
        if (d.questions.length <= 1) return;
        d.questions.splice(i, 1);
        drawQRows();
      });
    });
  }

  // מעתיק את מה שהוקלד בטופס אל הטיוטה לפני כל פעולה
  function syncQDraft() {
    var d = st.exForm;
    $('#qRows').querySelectorAll('.mv-qrow').forEach(function (row, i) {
      var q = d.questions[i];
      if (!q) return;
      row.querySelectorAll('[data-f]').forEach(function (el) {
        var f = el.getAttribute('data-f');
        q[f] = f === 'max' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
      });
    });
    d.title = $('#fTitle') ? $('#fTitle').value.trim() : d.title;
    d.subject = $('#fSubject') ? $('#fSubject').value.trim() : d.subject;
    d.grade = $('#fGrade') ? $('#fGrade').value.trim() : d.grade;
  }

  async function suggestQuestions() {
    syncQDraft();
    var d = st.exForm;
    if (!d.formImage) { say($('#fMsg'), 'קודם העלה תמונה או PDF של הטופס הריק.', 'bad'); return; }
    var btn = $('#fSuggest');
    btn.disabled = true;
    say($('#fMsg'), 'ה-AI קורא את הטופס…');
    try {
      var prompt = 'בתמונה טופס מבחן ריק. החזר JSON בלבד בצורה: {"questions":[{"n":1,"text":"נוסח השאלה כפי שמופיע בטופס","max":0}]}. ' +
        'max = הניקוד המופיע ליד השאלה, ואם אין, 0. אל תכתוב תשובות. אל תמציא שאלות שלא מופיעות בטופס.';
      var list = await callJson([{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: d.formImage } }],
        function (o) {
          if (!o || !Array.isArray(o.questions)) throw new Error('חסר המערך questions');
          return o.questions.map(function (q, i) {
            return { n: i + 1, text: String(q.text || '').trim(), answer: '', principle: '', max: MV.clampScore(q.max, 1000) || 0, notes: '' };
          }).filter(function (q) { return q.text; });
        });
      if (!list.length) { say($('#fMsg'), 'לא זוהו שאלות בטופס. הוסף ידנית.', 'bad'); return; }
      // השאלות המוצעות מחליפות את הריקות בלבד; שאלות שהרב כבר כתב נשמרות
      var hasContent = d.questions.some(function (q) { return q.text || q.answer; });
      if (hasContent && !window.confirm('להוסיף את השאלות שזוהו לטיוטה הקיימת? (השאלות הקיימות נשארות)')) return;
      d.questions = hasContent ? d.questions.concat(list.map(function (q, i) { return Object.assign({}, q, { n: d.questions.length + i + 1 }); })) : list;
      drawQRows();
      say($('#fMsg'), 'הוצעו ' + list.length + ' שאלות. בדוק כל אחת, והוסף תשובה ועיקרון לכל אחת.', 'ok');
    } catch (e) {
      say($('#fMsg'), friendly(e), 'bad');
    } finally { btn.disabled = false; }
  }

  async function saveExam() {
    syncQDraft();
    var d = st.exForm;
    var msg = $('#fMsg');
    if (!d.title) { say(msg, 'חסר שם למבחן.', 'bad'); return; }
    var qs = d.questions.filter(function (q) { return q.text || q.answer; });
    if (!qs.length) { say(msg, 'הוסף לפחות שאלה אחת.', 'bad'); return; }
    for (var i = 0; i < qs.length; i++) {
      if (!qs[i].text) { say(msg, 'שאלה ' + (i + 1) + ' בלי נוסח.', 'bad'); return; }
      if (!qs[i].answer) { say(msg, 'שאלה ' + (i + 1) + ' בלי תשובה נכונה. התשובה נכתבת על ידך.', 'bad'); return; }
      if (!(Number(qs[i].max) > 0)) { say(msg, 'שאלה ' + (i + 1) + ' בלי ניקוד.', 'bad'); return; }
    }
    var payload = {
      title: d.title, subject: d.subject || null, grade: d.grade || null,
      questions: qs.map(function (q, i) { return { n: i + 1, text: q.text, answer: q.answer, principle: q.principle || '', max: Number(q.max), notes: q.notes || '' }; })
    };
    if (d.formChanged) payload.form_image = d.formImage;
    say(msg, 'שומר…');
    try {
      if (d.id) {
        await db(window.sb.from('ex_exams').update(payload).eq('id', d.id).select('id').single());
      } else {
        await db(window.sb.from('ex_exams').insert(payload).select('id').single());
      }
      say(msg, 'המבחן נשמר.', 'ok');
      await loadExams();
      drawExamList();
      $('#exForm').innerHTML = '';
    } catch (e) { say(msg, friendly(e), 'bad'); }
  }

  // ---------- העלאה ובדיקה ----------
  async function renderCheck() {
    view.innerHTML = '<div class="mv-panel"><h2>העלאה ובדיקה</h2>' +
      '<div class="mv-row"><label class="mv-field">מבחן' + examSelect('chExam', st.exam && st.exam.id).replace('<select', '<select style="min-width:240px"') + '</label></div>' +
      '<div id="chBody"><div class="mv-msg">טוען…</div></div></div>';
    try { await loadExams(); } catch (e) { say($('#chBody'), friendly(e), 'bad'); return; }
    $('#chExam').addEventListener('change', function (ev) { st.exam = st.exams.filter(function (e) { return e.id === ev.target.value; })[0] || null; drawCheckBody(); });
    if (!st.exam && st.exams.length) st.exam = st.exams[0];
    if (st.exam) $('#chExam').value = st.exam.id;
    drawCheckBody();
  }

  async function drawCheckBody() {
    var body = $('#chBody');
    if (!st.exam) { body.innerHTML = '<div class="mv-msg">צור קודם מבחן בלשונית "מבחנים".</div>'; return; }
    var qs = examQuestions(st.exam);
    body.innerHTML =
      '<div class="mv-row">' +
      '<label class="mv-field">קבצים (תמונות מהטלפון או PDF)<input type="file" id="upFiles" accept="image/*,application/pdf" multiple></label>' +
      '<label class="mv-field">איך מחלקים<select id="upMode"><option value="one">כל העמודים של תלמיד אחד</option><option value="class">קובץ כיתה: מספר עמודים לתלמיד</option></select></label>' +
      '<label class="mv-field">שם התלמיד (למצב תלמיד אחד)<input type="text" id="upName" maxlength="120" placeholder="אפשר להשאיר ריק, ה-AI ינסה לקרוא"></label>' +
      '<label class="mv-field">כיתה (לסינון בסיכום)<input type="text" id="upClass" maxlength="60"></label>' +
      '<label class="mv-field">עמודים לתלמיד<input type="number" id="upPer" min="1" max="50" value="2" style="width:90px" disabled></label>' +
      '</div>' +
      '<div class="mv-row"><button class="mv-btn primary" id="upGo"><i class="bi bi-upload"></i> צור הגשות</button>' +
      '<span class="mv-msg">מבחן: ' + esc(st.exam.title) + ' · ' + qs.length + ' שאלות</span></div>' +
      '<div id="upMsg" class="mv-msg"></div>' +
      '<div class="mv-row" style="margin-top:14px"><button class="mv-btn ok" id="runAll"><i class="bi bi-cpu"></i> קרא ובדוק את כל הממתינים (בתור)</button>' +
      '<button class="mv-btn danger" id="stopRun" hidden>עצור את התור</button></div><div id="needInfo" class="mv-msg"></div>' +
      '<div class="mv-progress" id="prog" hidden><div></div></div>' +
      '<div id="subList" class="mv-table-wrap"><div class="mv-msg">טוען הגשות…</div></div>';
    $('#upMode').addEventListener('change', function (ev) {
      $('#upPer').disabled = ev.target.value !== 'class';
      $('#upName').disabled = ev.target.value !== 'one';
    });
    $('#upGo').addEventListener('click', createSubmissions);
    $('#runAll').addEventListener('click', runAllPending);
    $('#stopRun').addEventListener('click', function () { st.stopRun = true; });
    await refreshSubList();
  }

  async function refreshSubList() {
    var el = $('#subList');
    try {
      await loadSubs(st.exam.id);
    } catch (e) { if (el) say(el, friendly(e), 'bad'); return; }
    updateNeedInfo();
    if (!el) return;
    if (!st.subs.length) { el.innerHTML = '<div class="mv-msg">אין הגשות למבחן הזה עדיין.</div>'; return; }
    var rows = st.subs.map(function (s) {
      var t = MV.submissionTotal(s, examQuestions(st.exam));
      return '<tr><td>' + esc(s.student_name) + '</td><td>' + esc(s.class_name || '') + '</td><td>' + tagStatus(s.status) + '</td>' +
        '<td class="num">' + (s.status === 'pending' ? '—' : t.got + ' / ' + t.max) + '</td>' +
        '<td><button class="mv-btn small" data-act="one" data-id="' + esc(s.id) + '">' + (st.failed[s.id] ? 'בדוק שוב' : 'קרא ובדוק') + '</button> ' +
        '<button class="mv-btn small" data-act="open" data-id="' + esc(s.id) + '">פתח לבדיקה</button> ' +
        '<button class="mv-btn small danger" data-act="del" data-id="' + esc(s.id) + '">מחיקה</button></td></tr>';
    }).join('');
    el.innerHTML = '<table class="mv-table"><thead><tr><th>תלמיד</th><th>כיתה</th><th>סטטוס</th><th>ציון</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
    el.querySelectorAll('button[data-act]').forEach(function (b) {
      b.addEventListener('click', function () { subAction(b.getAttribute('data-act'), b.getAttribute('data-id')); });
    });
  }

  async function subAction(act, id) {
    var s = st.subs.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    if (act === 'open') { st.review = s; return showTab('review'); }
    if (act === 'one') {
      if (s.status === 'approved' && !window.confirm('ההגשה כבר אושרה על ידך. קריאה ובדיקה מחדש ידרסו את הציונים שאושרו. להמשיך?')) return;
      try {
        await readAndGrade(s, function (m) { say($('#upMsg'), m); });
        delete st.failed[s.id];
        say($('#upMsg'), 'נבדק: ' + s.student_name + (s._fallback ? ' (נבדק במודל גיבוי)' : ''), 'ok');
      } catch (e) {
        st.failed[s.id] = true;
        say($('#upMsg'), friendly(e), 'bad');
      }
      refreshSubList();
    }
    if (act === 'del') {
      if (!window.confirm('למחוק את ההגשה של "' + s.student_name + '" כולל הדפים? לא ניתן לשחזר.')) return;
      try { await db(window.sb.from('ex_submissions').delete().eq('id', id).select('id')); say($('#upMsg'), 'ההגשה נמחקה.', 'ok'); }
      catch (e) { say($('#upMsg'), friendly(e), 'bad'); }
      refreshSubList();
    }
  }

  async function createSubmissions() {
    var files = Array.from($('#upFiles').files || []);
    var msg = $('#upMsg');
    if (!files.length) { say(msg, 'בחר קבצים קודם.', 'bad'); return; }
    var mode = $('#upMode').value;
    var per = Math.max(1, Math.min(50, Number($('#upPer').value) || 1));
    var name = ($('#upName').value || '').trim();
    var cls = ($('#upClass').value || '').trim() || null;
    say(msg, 'מכין את העמודים (מקטין תמונות)…');
    var pages = [];
    try {
      for (var f = 0; f < files.length; f++) {
        var got = await fileToPages(files[f], 1600);
        pages = pages.concat(got);
        if (pages.length > MAX_PAGES_PER_UPLOAD) throw new Error('יותר מדי עמודים בהעלאה אחת');
      }
    } catch (e) { say(msg, friendly(e), 'bad'); return; }
    var groups = mode === 'one' ? [pages.map(function (_, i) { return i + 1; })] : MV.splitPages(pages.length, per);
    var created = 0;
    try {
      for (var g = 0; g < groups.length; g++) {
        say(msg, 'שומר הגשה ' + (g + 1) + ' מתוך ' + groups.length + '…');
        var sname = mode === 'one' && name ? name : 'ללא שם ' + (g + 1);
        var sub = await db(window.sb.from('ex_submissions').insert({
          exam_id: st.exam.id, student_name: sname, class_name: cls, status: 'pending', grades: []
        }).select('id,student_name').single());
        var rows = groups[g].map(function (pIdx, i) {
          return { submission_id: sub.id, page_no: i + 1, mime: 'image/jpeg', data: pages[pIdx - 1] };
        });
        await db(window.sb.from('ex_pages').insert(rows).select('id'));
        created++;
      }
      say(msg, 'נוצרו ' + created + ' הגשות. לחץ "קרא ובדוק" כדי שה-AI יקרא ויבדוק.', 'ok');
      await refreshSubList();
    } catch (e) { say(msg, 'נוצרו ' + created + ' הגשות לפני שגיאה: ' + friendly(e), 'bad'); await refreshSubList(); }
  }

  function updateNeedInfo() {
    var el = $('#needInfo');
    if (!el) return;
    var p = st.subs.filter(function (x) { return x.status === 'pending'; }).length;
    el.textContent = p
      ? p + ' הגשות ממתינות: ייכנסו ' + (p * MV.CALLS_PER_SUBMISSION) + ' קריאות ל-AI (המכסה היומית לכל האתר: ' + MV.DAILY_CAP_ALL_SITE + ').'
      : 'אין הגשות ממתינות.';
  }

  // תור אחד-אחד עם פס התקדמות. עוצר במכסה היומית או בלחיצה על "עצור". הגשה שנכשלה נשארת ממתינה עם התמונות.
  async function runAllPending() {
    var list = st.subs.filter(function (s) { return s.status === 'pending'; });
    var msg = $('#upMsg');
    if (!list.length) { say(msg, 'אין הגשות ממתינות.', 'ok'); return; }
    var need = list.length * MV.CALLS_PER_SUBMISSION;
    if (!window.confirm(list.length + ' הגשות ייבדקו בתור, אחת-אחת. ייכנסו ' + need + ' קריאות ל-AI (המכסה היומית לכל האתר: ' + MV.DAILY_CAP_ALL_SITE + '). להמשיך?')) return;
    var prog = $('#prog');
    prog.hidden = false;
    $('#stopRun').hidden = false;
    st.stopRun = false;
    var done = 0, failed = 0, stopped = '', viaFallback = 0;
    for (var i = 0; i < list.length; i++) {
      if (st.stopRun) { stopped = 'הופסק לבקשתך. כמות ההגשות שנשארו ממתינות: ' + (list.length - i) + '.'; break; }
      var label = 'הגשה ' + (i + 1) + ' מתוך ' + list.length;
      say(msg, 'בודק ' + label + '…');
      try {
        await readAndGrade(list[i], function (m) { say(msg, label + ': ' + m); });
        delete st.failed[list[i].id];
        done++;
        if (list[i]._fallback) viaFallback++;
      } catch (e) {
        failed++;
        st.failed[list[i].id] = true;
        if (e.quota) { stopped = 'הגענו למכסה היומית של ה-AI. כמות ההגשות שנשארו ממתינות: ' + (list.length - i) + ', אפשר להמשיך מחר.'; break; }
      }
      prog.firstElementChild.style.width = Math.round(((i + 1) / list.length) * 100) + '%';
    }
    prog.hidden = true;
    $('#stopRun').hidden = true;
    st.stopRun = false;
    var text = 'נבדקו ' + done + ' הגשות' +
      (viaFallback ? ' (' + (viaFallback === 1 ? 'אחת' : viaFallback) + ' נבדקו במודל גיבוי בגלל עומס)' : '') +
      (failed ? '. ' + (failed === 1 ? 'הגשה אחת נכשלה' : failed + ' הגשות נכשלו') + ' ונשארו ממתינות עם כפתור "בדוק שוב" (התמונות שמורות)' : '') +
      (stopped ? '. ' + stopped : '.');
    say(msg, text, failed || stopped ? 'bad' : 'ok');
    refreshSubList();
  }

  // שלב 1: קריאה מהתמונות. שלב 2: בדיקה לפי הטקסט שנקרא ותשובת הרב.
  async function readAndGrade(sub, onWait) {
    var exam = st.exam && st.exam.id === sub.exam_id ? st.exam : st.exams.filter(function (e) { return e.id === sub.exam_id; })[0];
    if (!exam) throw new Error('המבחן לא נמצא');
    var qs = examQuestions(exam);
    var pages = await db(window.sb.from('ex_pages').select('page_no,mime,data').eq('submission_id', sub.id).order('page_no'));
    if (!pages || !pages.length) throw new Error('אין עמודים בהגשה');
    var imgParts = pages.map(function (p) { return { inlineData: { mimeType: p.mime || 'image/jpeg', data: p.data } }; });
    var readMeta = {}, gradeMeta = {};
    var read = await callJson([{ text: MV.buildReadPrompt(qs) }].concat(imgParts), function (o) { return MV.validateRead(o, qs); }, { thinking: 0, onWait: onWait, meta: readMeta });
    var grades = await gradeFromRead(exam, sub, read.answers, onWait, gradeMeta);
    // שם המודל נשמר בתוך read_json (עמודת JSON קיימת), כדי שיהיה אפשר לדעת מי בדק
    read.models = { read: readMeta.model || MODEL, grade: gradeMeta.model || MODEL };
    var patch = { read_json: read, grades: grades, status: 'auto' };
    var placeholder = /^ללא שם/.test(sub.student_name || '');
    if (placeholder && read.student_name) patch.student_name = read.student_name;
    var t = MV.submissionTotal({ grades: grades }, qs);
    patch.total = t.got;
    await db(window.sb.from('ex_submissions').update(patch).eq('id', sub.id).select('id').single());
    Object.assign(sub, patch);
    sub._fallback = (readMeta.fallback || gradeMeta.fallback) ? (gradeMeta.model || readMeta.model) : '';
    return grades;
  }

  async function gradeFromRead(exam, sub, answers, onWait, meta) {
    var qs = examQuestions(exam);
    var fresh = await callJson([{ text: MV.buildGradePrompt(qs, answers) }],
      function (o) { return MV.validateGrade(o, qs); }, { thinking: 1024, onWait: onWait, meta: meta });
    // שומרים את ציון הרב והערתו אם כבר היו (בבדיקה חוזרת הציון של הרב לא נמחק)
    var prev = {};
    (sub.grades || []).forEach(function (g) { prev[g.q] = g; });
    return fresh.map(function (g) {
      var p = prev[g.q] || {};
      return Object.assign({}, g, {
        teacher_score: p.teacher_score === undefined ? null : p.teacher_score,
        teacher_note: p.teacher_note || ''
      });
    });
  }

  // ---------- בדיקת הרב ----------
  async function renderReviewTab() {
    view.innerHTML = '<div class="mv-panel"><h2>בדיקת הרב</h2>' +
      '<div class="mv-row"><label class="mv-field">מבחן' + examSelect('rvExam', st.exam && st.exam.id).replace('<select', '<select style="min-width:240px"') + '</label></div>' +
      '<div id="rvList" class="mv-table-wrap"></div><div id="rvMsg" class="mv-msg"></div></div><div id="rvDetail"></div>';
    try { await loadExams(); } catch (e) { say($('#rvMsg'), friendly(e), 'bad'); return; }
    if (!st.exam && st.exams.length) st.exam = st.exams[0];
    if (st.exam) $('#rvExam').value = st.exam.id;
    $('#rvExam').addEventListener('change', function (ev) {
      st.exam = st.exams.filter(function (e) { return e.id === ev.target.value; })[0] || null;
      st.review = null;
      drawReviewList();
    });
    drawReviewList();
    if (st.review) openReview(st.review);
  }

  async function drawReviewList() {
    var el = $('#rvList');
    $('#rvDetail').innerHTML = '';
    if (!st.exam) { el.innerHTML = '<div class="mv-msg">אין מבחנים.</div>'; return; }
    try { await loadSubs(st.exam.id); } catch (e) { say($('#rvMsg'), friendly(e), 'bad'); return; }
    if (!st.subs.length) { el.innerHTML = '<div class="mv-msg">אין הגשות למבחן הזה.</div>'; return; }
    var qs = examQuestions(st.exam);
    el.innerHTML = '<table class="mv-table"><thead><tr><th>תלמיד</th><th>כיתה</th><th>סטטוס</th><th>ציון</th><th></th></tr></thead><tbody>' +
      st.subs.map(function (s) {
        var t = MV.submissionTotal(s, qs);
        var warn = (s.grades || []).some(function (g) { return g.check && g.teacher_score === null; }) ? ' <span class="tag check">יש לבדוק</span>' : '';
        return '<tr><td>' + esc(s.student_name) + '</td><td>' + esc(s.class_name || '') + '</td><td>' + tagStatus(s.status) + warn + '</td>' +
          '<td class="num">' + (s.status === 'pending' ? '—' : t.got + ' / ' + t.max) + '</td>' +
          '<td><button class="mv-btn small" data-id="' + esc(s.id) + '">פתח</button></td></tr>';
      }).join('') + '</tbody></table>';
    el.querySelectorAll('button[data-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var s = st.subs.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
        if (s) openReview(s);
      });
    });
  }

  async function openReview(sub) {
    st.review = sub;
    var det = $('#rvDetail');
    if (!det) return;
    var exam = st.exams.filter(function (e) { return e.id === sub.exam_id; })[0] || st.exam;
    var qs = examQuestions(exam);
    det.innerHTML = '<div class="mv-panel"><div class="mv-row"><h2 style="flex:1;margin:0">' + esc(sub.student_name) + (sub.class_name ? ' · ' + esc(sub.class_name) : '') + '</h2>' +
      tagStatus(sub.status) + '</div><div id="rvBody" class="mv-review"><div class="mv-msg">טוען עמודים…</div></div></div>';
    try {
      st.reviewPages = await db(window.sb.from('ex_pages').select('page_no,data').eq('submission_id', sub.id).order('page_no'));
    } catch (e) { say($('#rvBody'), friendly(e), 'bad'); return; }
    var pagesHtml = st.reviewPages.length
      ? st.reviewPages.map(function (p) { return '<img alt="עמוד ' + p.page_no + '" src="data:image/jpeg;base64,' + p.data + '">'; }).join('')
      : '<div class="mv-msg">אין עמודים</div>';
    var reads = (sub.read_json && sub.read_json.answers) || [];
    var grades = sub.grades || [];
    st.orig = {};
    var qhtml = qs.map(function (q) {
      var r = reads.filter(function (a) { return a.q === q.n; })[0] || { text: '', confidence: 0, unclear: [] };
      var g = grades.filter(function (x) { return x.q === q.n; })[0] || {};
      st.orig[q.n] = { text: r.text || '', teacher_score: g.teacher_score === undefined ? null : g.teacher_score, teacher_note: g.teacher_note || '' };
      var lowConf = (r.confidence || 0) < 0.7;
      var ai = g.score === null || g.score === undefined ? '—' : g.score;
      return '<div class="mv-q' + (g.check ? ' is-check' : '') + '" data-q="' + q.n + '">' +
        '<div class="mv-row" style="margin-bottom:4px"><strong>שאלה ' + q.n + '</strong> <span class="sub">(מקסימום ' + q.max + ')</span> ' +
        (g.verdict ? tagVerdict(g.verdict) : '') + ' <span class="sub">הצעת המודל: ' + ai + '</span></div>' +
        '<div class="qtext">' + esc(q.text) + '</div>' +
        '<label class="mv-field">מה התלמיד כתב' + (lowConf ? ' <span class="mv-unclear">(קריאה לא ודאית, בדוק מול התמונה)</span>' : '') +
        '<textarea data-k="text">' + esc(r.text) + '</textarea></label>' +
        (r.unclear && r.unclear.length ? '<div class="mv-unclear">מילים לא ברורות: ' + esc(r.unclear.join(', ')) + '</div>' : '') +
        (g.reason ? '<div class="reason">' + esc(g.reason) + '</div>' : '') +
        (g.missing ? '<div class="sub">חסר: ' + esc(g.missing) + '</div>' : '') +
        (g.good ? '<div class="sub">טוב: ' + esc(g.good) + '</div>' : '') +
        '<div class="grade-row"><label class="mv-field">ציון הרב<input class="score" type="number" min="0" max="' + q.max + '" step="0.5" data-k="score" value="' + esc(g.teacher_score === null || g.teacher_score === undefined ? '' : g.teacher_score) + '" placeholder="' + esc(ai) + '"></label>' +
        '<label class="mv-field" style="flex:1;min-width:200px">הערה לתלמיד<textarea data-k="note">' + esc(g.teacher_note || '') + '</textarea></label></div>' +
        '</div>';
    }).join('');
    $('#rvBody').innerHTML = '<div class="mv-pages">' + pagesHtml + '</div>' +
      '<div><div id="rvQs">' + qhtml + '</div>' +
      '<div class="mv-row"><button class="mv-btn" id="rvSave">שמור טיוטה</button>' +
      '<button class="mv-btn ok" id="rvApprove"><i class="bi bi-check2-circle"></i> שמור ואשר</button>' +
      '<button class="mv-btn" id="rvRegrade"><i class="bi bi-arrow-repeat"></i> בדוק שוב (AI, לפי הטקסט בדף)</button>' +
      '<button class="mv-btn danger" id="rvReread"><i class="bi bi-camera"></i> קרא מחדש מהתמונות</button></div>' +
      '<div id="rvMsg2" class="mv-msg"></div></div></div>';
    $('#rvSave').addEventListener('click', function () { saveReview(false, false); });
    $('#rvApprove').addEventListener('click', function () { saveReview(true, false); });
    $('#rvRegrade').addEventListener('click', function () { saveReview(false, true); });
    $('#rvReread').addEventListener('click', rereadFromImages);
  }

  // קורא את הערכים מהמסך. ציון הרב חייב להיות מספר בתחום השאלה.
  function collectReview(exam) {
    var qs = examQuestions(exam);
    var out = { reads: [], grades: [] };
    var box = $('#rvQs');
    qs.forEach(function (q) {
      var el = box.querySelector('.mv-q[data-q="' + q.n + '"]');
      if (!el) return;
      var text = el.querySelector('[data-k="text"]').value.trim();
      var sc = el.querySelector('[data-k="score"]').value;
      var note = el.querySelector('[data-k="note"]').value.trim();
      var score = null;
      if (sc !== '') {
        score = Number(sc);
        if (!isFinite(score) || score < 0 || score > q.max) throw new Error('ציון לשאלה ' + q.n + ' חייב להיות בין 0 ל-' + q.max);
        score = Math.round(score * 2) / 2;
      }
      out.reads.push({ q: q.n, text: text, confidence: 1, unclear: [] });
      out.grades.push({ q: q.n, teacher_score: score, teacher_note: note });
    });
    return out;
  }

  // approve = שמור ואשר. regrade = המודל בודק מחדש את הטקסט שעל המסך (הציונים של הרב נשמרים).
  async function saveReview(approve, regrade) {
    var msg = $('#rvMsg2');
    var sub = st.review;
    var exam = st.exams.filter(function (e) { return e.id === sub.exam_id; })[0] || st.exam;
    var c;
    try { c = collectReview(exam); } catch (e) { say(msg, friendly(e), 'bad'); return; }
    var qs = examQuestions(exam);
    var logs = [];
    // יומן: כל שינוי של הרב נרשם עם הערך הישן והחדש
    c.reads.forEach(function (r) {
      var o = st.orig[r.q] || {};
      if ((o.text || '') !== r.text) logs.push({ submission_id: sub.id, q: r.q, field: 'read_text', old_value: o.text || '', new_value: r.text });
    });
    c.grades.forEach(function (g) {
      var o = st.orig[g.q] || {};
      var oldS = o.teacher_score === null || o.teacher_score === undefined ? '' : String(o.teacher_score);
      var newS = g.teacher_score === null ? '' : String(g.teacher_score);
      if (oldS !== newS) logs.push({ submission_id: sub.id, q: g.q, field: 'teacher_score', old_value: oldS, new_value: newS });
      if ((o.teacher_note || '') !== g.teacher_note) logs.push({ submission_id: sub.id, q: g.q, field: 'teacher_note', old_value: o.teacher_note || '', new_value: g.teacher_note });
    });
    var readAnswers = (sub.read_json && sub.read_json.answers) || [];
    var newAnswers = qs.map(function (q) {
      var r = readAnswers.filter(function (a) { return a.q === q.n; })[0] || { confidence: 0, unclear: [] };
      var nr = c.reads.filter(function (x) { return x.q === q.n; })[0];
      return { q: q.n, text: nr ? nr.text : (r.text || ''), confidence: r.confidence || 0, unclear: r.unclear || [] };
    });
    var newGrades = (sub.grades || []).map(function (g) {
      var nr = c.grades.filter(function (x) { return x.q === g.q; })[0];
      return nr ? Object.assign({}, g, { teacher_score: nr.teacher_score, teacher_note: nr.teacher_note }) : g;
    });
    if (approve && (sub.grades || []).length === 0) { say(msg, 'אין עדיין בדיקה להגשה. הרץ "קרא ובדוק" קודם.', 'bad'); return; }
    if (regrade) {
      say(msg, 'המודל בודק מחדש…');
      try {
        var fresh = await gradeFromRead(exam, sub, newAnswers);
        newGrades = fresh.map(function (g) {
          var nr = c.grades.filter(function (x) { return x.q === g.q; })[0];
          return nr ? Object.assign({}, g, { teacher_score: nr.teacher_score, teacher_note: nr.teacher_note }) : g;
        });
      } catch (e) { say(msg, friendly(e), 'bad'); return; }
    }
    var newStatus = approve ? 'approved' : ((regrade || sub.status === 'pending') ? 'auto' : sub.status);
    if (approve) {
      var missing = qs.filter(function (q) {
        var g = newGrades.filter(function (x) { return x.q === q.n; })[0];
        return !g || MV.finalScore(g) === null;
      });
      if (missing.length && !window.confirm('יש ' + missing.length + ' שאלות בלי ציון סופי. לאשר בכל זאת?')) return;
    }
    var readJson = Object.assign({}, sub.read_json || {}, { answers: newAnswers });
    var t = MV.submissionTotal({ grades: newGrades }, qs);
    say(msg, 'שומר…');
    try {
      await db(window.sb.from('ex_submissions').update({ read_json: readJson, grades: newGrades, status: newStatus, total: t.got }).eq('id', sub.id).select('id').single());
      if (logs.length) await db(window.sb.from('ex_grade_log').insert(logs).select('id'));
      Object.assign(sub, { read_json: readJson, grades: newGrades, status: newStatus, total: t.got });
      say(msg, (approve ? 'אושר' : 'נשמר') + '. נרשמו ' + logs.length + ' שינויים ביומן.', 'ok');
      await refreshReviewDetailStatus();
    } catch (e) { say(msg, friendly(e), 'bad'); }
  }

  async function refreshReviewDetailStatus() {
    if (st.review) await openReview(st.review);
  }

  async function rereadFromImages() {
    var sub = st.review;
    if (sub.status === 'approved' && !window.confirm('ההגשה אושרה. קריאה מחדש תדרוס את הטקסט והציונים של המודל (ציוני הרב יישמרו). להמשיך?')) return;
    var msg = $('#rvMsg2');
    say(msg, 'קורא מחדש מהתמונות…');
    try {
      await readAndGrade(sub, function (m) { say(msg, m); });
      await openReview(sub);
      say($('#rvMsg2'), 'נקרא ונבדק מחדש.' + (sub._fallback ? ' (נבדק במודל גיבוי)' : ''), 'ok');
    } catch (e) { say(msg, friendly(e), 'bad'); }
  }

  // ---------- סיכומים ----------
  async function renderSummary() {
    view.innerHTML = '<div class="mv-panel"><h2>סיכומים</h2>' +
      '<div class="mv-row"><label class="mv-field">מבחן' + examSelect('smExam', st.exam && st.exam.id).replace('<select', '<select style="min-width:240px"') + '</label>' +
      '<label class="mv-field">כיתה<select id="smCls"><option value="">כל הכיתות</option></select></label></div>' +
      '<div id="smBody"><div class="mv-msg">טוען…</div></div></div>';
    try { await loadExams(); } catch (e) { say($('#smBody'), friendly(e), 'bad'); return; }
    if (!st.exam && st.exams.length) st.exam = st.exams[0];
    if (st.exam) $('#smExam').value = st.exam.id;
    $('#smExam').addEventListener('change', function (ev) {
      st.exam = st.exams.filter(function (e) { return e.id === ev.target.value; })[0] || null;
      drawSummary();
    });
    $('#smCls').addEventListener('change', drawSummary);
    drawSummary();
  }

  async function drawSummary() {
    var body = $('#smBody');
    if (!st.exam) { body.innerHTML = '<div class="mv-msg">אין מבחנים.</div>'; return; }
    try { await loadSubs(st.exam.id); } catch (e) { say(body, friendly(e), 'bad'); return; }
    var classes = Array.from(new Set(st.subs.map(function (s) { return s.class_name || ''; }))).filter(function (c) { return c; });
    var sel = $('#smCls');
    var cur = sel.value;
    sel.innerHTML = '<option value="">כל הכיתות</option>' + classes.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    sel.value = classes.indexOf(cur) >= 0 ? cur : '';
    var subs = st.subs.filter(function (s) { return !sel.value || s.class_name === sel.value; });
    var qs = examQuestions(st.exam);
    if (!subs.length) { body.innerHTML = '<div class="mv-msg">אין הגשות להצגה.</div>'; return; }
    var sum = MV.summarize(subs, qs);
    var head = '<tr><th>תלמיד</th><th>כיתה</th><th>סטטוס</th>' + qs.map(function (q) { return '<th>שאלה ' + q.n + ' (' + q.max + ')</th>'; }).join('') + '<th>סה"כ</th></tr>';
    var rows = sum.rows.map(function (r) {
      return '<tr><td>' + esc(r.student) + '</td><td>' + esc(r.cls) + '</td><td>' + tagStatus(r.status) + '</td>' +
        r.cells.map(function (v) { return '<td class="num">' + fmt(v) + '</td>'; }).join('') +
        '<td class="num">' + r.total.got + ' / ' + r.total.max + (r.total.complete ? '' : ' <span class="tag check">חסר</span>') + '</td></tr>';
    }).join('');
    var avgRow = '<tr><th colspan="3">ממוצע לשאלה</th>' + sum.perQ.map(function (p) {
      return '<th class="num">' + (p.avg === null ? '—' : p.avg.toFixed(1)) + '<div style="font-weight:400;font-size:12px">' + p.count + ' ציונים</div></th>';
    }).join('') + '<th></th></tr>';
    var students = sum.rows.map(function (r) { return '<option value="' + esc(r.id) + '">' + esc(r.student) + '</option>'; }).join('');
    body.innerHTML = '<div class="mv-table-wrap"><table class="mv-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody><tfoot>' + avgRow + '</tfoot></table></div>' +
      '<div class="mv-row" style="margin-top:12px">' +
      '<button class="mv-btn" id="smCsv"><i class="bi bi-filetype-csv"></i> הורד CSV (נפתח באקסל)</button>' +
      '<label class="mv-field">משוב לתלמיד<select id="smFbSel">' + students + '</select></label>' +
      '<button class="mv-btn" id="smFb"><i class="bi bi-printer"></i> הדפס משוב</button></div>' +
      '<div id="smMsg" class="mv-msg"></div>';
    $('#smCsv').addEventListener('click', function () { downloadCsv(subs, qs, sum); });
    $('#smFb').addEventListener('click', function () { printFeedback(subs, qs, $('#smFbSel').value); });
  }

  function downloadCsv(subs, qs, sum) {
    var header = ['שם', 'כיתה', 'סטטוס'].concat(qs.map(function (q) { return 'שאלה ' + q.n + ' (מתוך ' + q.max + ')'; })).concat(['סה"כ', 'מתוך']);
    var lines = sum.rows.map(function (r) {
      return [r.student, r.cls, MV.STATUS_HE[r.status] || r.status].concat(r.cells.map(function (v) { return v === null ? '' : v; }))
        .concat([r.total.got, r.total.max]);
    });
    var csv = MV.toCsv(header, lines);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ציונים-' + String(st.exam.title).replace(/[\\/:*?"<>|]+/g, '_') + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // משוב מודפס: רק למבחן שאושר על ידי הרב. בלי מונחים של המודל.
  function printFeedback(subs, qs, subId) {
    var s = subs.filter(function (x) { return x.id === subId; })[0];
    var msg = $('#smMsg');
    if (!s) { say(msg, 'בחר תלמיד.', 'bad'); return; }
    if (s.status !== 'approved') { say(msg, 'המשוב מודפס רק אחרי שהרב אישר את הבדיקה.', 'bad'); return; }
    var grades = s.grades || [];
    var t = MV.submissionTotal(s, qs);
    var items = qs.map(function (q) {
      var g = grades.filter(function (x) { return x.q === q.n; })[0] || {};
      var score = MV.finalScore(g);
      var comment = g.teacher_note || '';
      return '<div class="fb-q"><strong>שאלה ' + q.n + '</strong> — ' + fmt(score) + ' מתוך ' + q.max +
        (comment ? '<div>' + esc(comment) + '</div>' : '') + '</div>';
    }).join('');
    $('#printArea').innerHTML = '<div class="fb-sheet"><h2>משוב על מבחן: ' + esc(st.exam.title) + '</h2>' +
      '<p>תלמיד: ' + esc(s.student_name) + (s.class_name ? ' · כיתה: ' + esc(s.class_name) : '') + '</p>' +
      items + '<p><strong>סה"כ: ' + t.got + ' מתוך ' + t.max + '</strong></p></div>';
    document.body.classList.add('printing-feedback');
    var done = function () { document.body.classList.remove('printing-feedback'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  }

  // ---------- התחלה ----------
  document.addEventListener('DOMContentLoaded', boot);
})();
