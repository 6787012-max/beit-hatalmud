// writing-core.js — מעקב כתיבה: הפונקציות הטהורות של התוכנית, היומן, ההכתבה, ההערכה והמאגר.
// אין כאן DOM ואין store, כדי שאפשר לבדוק הכול ב-tests/writing-track.test.js.
(function () {
  'use strict';
  const T = () => window.cv3WriteTrack;
  const newId = p => (p || 'g') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // רשומות "הוספה בלבד": החדשה ביותר לפי זמן יצירה ואז מזהה
  const byCreated = (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || b.id - a.id;

  // ── תוכנית אישית ──
  const PRIORITY = { 1: 'גבוהה', 2: 'בינונית', 3: 'רגילה' };
  const latestPlan = plans => (plans || []).slice().sort(byCreated)[0] || null;
  function cleanGoals(goals) {
    return (goals || []).map(g => ({
      id: g.id || newId(), text: String(g.text || '').trim(),
      priority: [1, 2, 3].indexOf(Number(g.priority)) > -1 ? Number(g.priority) : 2,
      metric_id: g.metric_id ? Number(g.metric_id) : null,
      status: g.status === 'achieved' ? 'achieved' : 'open',
    })).filter(g => g.text);
  }
  // מדדים שסומנו bad או mid בדיווח האחרון ועדיין אין להם מטרה. rows מהחדש לישן.
  function suggestGoals(ms, rows, goals) {
    const last = (rows || []).find(r => r.vals && ms.some(m => T().shown(m, r.vals[m.id]).length));
    if (!last) return [];
    const taken = new Set((goals || []).map(g => String(g.metric_id)));
    return ms.map(m => {
      const tone = T().toneOf(m, last.vals[m.id]);
      if ((tone !== 'bad' && tone !== 'mid') || taken.has(String(m.id))) return null;
      return { metric_id: m.id, priority: tone === 'bad' ? 1 : 2, tone,
        text: 'שיפור: ' + m.name + ' (' + T().shown(m, last.vals[m.id]).map(o => o.t).join('/') + ')' };
    }).filter(Boolean).sort((a, b) => a.priority - b.priority);
  }

  // ── יומן פעילות ──
  const TASK_STATUS = { open: 'פתוחה', done: 'בוצעה', partial: 'בוצעה חלקית', not_done: 'לא בוצעה' };
  const liveRows = rows => (rows || []).filter(r => !r.deleted_at);
  const byDue = (a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')) ||
    String(a.due_time || '99').localeCompare(String(b.due_time || '99')) || a.id - b.id;
  // "פתוח היום": פתוחות שמועדן היום או שעבר (באיחור)
  const openToday = (tasks, today) => liveRows(tasks).filter(t => t.status === 'open' && t.due_date && t.due_date <= today)
    .sort(byDue).map(t => Object.assign({}, t, { late: t.due_date < today }));
  function taskCounts(tasks) {
    const c = { open: 0, done: 0, partial: 0, not_done: 0 };
    liveRows(tasks).forEach(t => { if (c[t.status] != null) c[t.status]++; });
    return c;
  }
  const canManage = (row, user) => !!(user && (user.role === 'מנהל' || String(row.created_by) === String(user.id)));

  // ── הכתבה: סטופר על חותמות זמן (לא ספירת interval), כדי לשרוד רענון ──
  // duration = זמן השעון מההתחלה לסוף. excluded = השהיות בגלל הפרעה חיצונית.
  // עצירה של התלמיד נרשמת ב-stops והזמן שלה נספר.
  const KINDS = ['הכתבה', 'העתקה'];
  const swStart = now => ({ start: now, end: null, stops: [], stopAt: null, stopAtMs: 0, pauseAt: null, excluded: 0 });
  function closeStop(s, now) {
    if (s.stopAt != null) { s.stops.push({ at_ms: s.stopAtMs, len_ms: Math.max(0, now - s.stopAt) }); s.stopAt = null; }
  }
  function closePause(s, now) {
    if (s.pauseAt != null) { s.excluded += Math.max(0, now - s.pauseAt); s.pauseAt = null; }
  }
  // action: stop (התלמיד עצר/המשיך), pause (השהיה/חידוש), end
  function swAct(state, action, now) {
    if (!state || state.end != null) return state;
    const s = Object.assign({}, state, { stops: state.stops.slice() });
    if (action === 'stop') {
      if (s.pauseAt != null) return s;
      if (s.stopAt != null) closeStop(s, now);
      else { s.stopAt = now; s.stopAtMs = Math.max(0, now - s.start - s.excluded); }
    } else if (action === 'pause') {
      if (s.pauseAt != null) closePause(s, now);
      else { closeStop(s, now); s.pauseAt = now; }
    } else if (action === 'end') { closeStop(s, now); closePause(s, now); s.end = now; }
    return s;
  }
  function swRead(s, now) {
    if (!s) return { duration_ms: 0, excluded_ms: 0, net_ms: 0, stops: [] };
    const duration = Math.max(0, (s.end != null ? s.end : now) - s.start);
    const excluded = s.excluded + (s.pauseAt != null ? Math.max(0, now - s.pauseAt) : 0);
    return { duration_ms: duration, excluded_ms: excluded, net_ms: Math.max(0, duration - excluded), stops: s.stops };
  }
  const isNum = v => v !== null && v !== undefined && v !== '' && isFinite(Number(v));
  const round1 = x => Math.round(x * 10) / 10;
  function wpm(words, durationMs, excludedMs) {
    const net = Number(durationMs || 0) - Number(excludedMs || 0);
    return isNum(words) && net > 0 ? round1(Number(words) / (net / 60000)) : null;
  }
  const pctOf = (words, textWords) => isNum(words) && Number(textWords) > 0 ? Math.round(Number(words) / Number(textWords) * 100) : null;
  const wordCount = body => String(body || '').split(/\s+/).filter(w => /[\u0590-\u05FFA-Za-z0-9]/.test(w)).length;
  function median(xs) {
    const a = xs.filter(isNum).map(Number).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = a.length >> 1;
    return round1(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2);
  }
  const byDate = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id;
  const MIN_COMPARE = 3;
  // חציון הבדיקה האחרונה של כל תלמיד אחר מאותו שיעור, באותו טקסט ובאותו סוג
  function compareClass(all, cur, classmateIds) {
    const mates = new Set(classmateIds.map(String)); mates.delete(String(cur.student_id));
    const last = new Map();
    liveRows(all).filter(d => mates.has(String(d.student_id)) && String(d.text_id) === String(cur.text_id) && d.kind === cur.kind &&
      wpm(d.words_written, d.duration_ms, d.excluded_ms) !== null).sort(byDate)
      .forEach(d => { if (!last.has(String(d.student_id))) last.set(String(d.student_id), d); });
    const rows = Array.from(last.values());
    const ok = rows.length >= MIN_COMPARE;
    return { n: rows.length, ok,
      wpm: ok ? median(rows.map(d => wpm(d.words_written, d.duration_ms, d.excluded_ms))) : null,
      pct: ok ? median(rows.map(d => pctOf(d.words_written, d.text_words))) : null };
  }
  // הבדיקות של התלמיד עצמו שקדמו לזו (אותו סוג), מהחדשה לישנה
  const previousOwn = (all, cur) => liveRows(all).filter(d => String(d.student_id) === String(cur.student_id) && d.kind === cur.kind && byDate(d, cur) > 0).sort(byDate);
  const fmtMs = ms => { const s = Math.floor(Math.max(0, ms) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  // ── מדד והערכה ──
  // לכל מדד: המיפוי הראשון מול האחרון. rows מהחדש לישן.
  function firstLast(ms, rows) {
    return ms.map(m => {
      const w = (rows || []).filter(r => r.vals && T().shown(m, r.vals[m.id]).length);
      if (!w.length) return null;
      const a = w[w.length - 1], b = w[0];
      const item = r => ({ date: r.date, text: T().shown(m, r.vals[m.id]).map(o => o.t).join(' / '), tone: T().toneOf(m, r.vals[m.id]) });
      return { id: m.id, name: m.name, first: item(a), last: item(b), count: w.length, trend: w.length > 1 ? T().trendOf(m, [b, a]) : null };
    }).filter(Boolean);
  }
  // נקודות מהירות לפי סדר הזמן, לכל סוג בנפרד
  const speedSeries = dicts => KINDS.map(kind => ({ kind, points: liveRows(dicts).filter(d => d.kind === kind).sort(byDate).reverse()
    .map(d => ({ date: d.date, wpm: wpm(d.words_written, d.duration_ms, d.excluded_ms) })).filter(p => p.wpm !== null) })).filter(s => s.points.length);
  // ארבעת השלבים. הערכה = יש מיפוי מתאריך מאוחר מהתוכנית הראשונה, או מטרה שהושגה.
  function stages(data) {
    const plans = (data.plans || []).slice().sort(byCreated);
    const goals = ((plans[0] || {}).goals) || [];
    const mapped = (data.rows || []).filter(r => r.vals && Object.keys(r.vals).some(k => /^\d+$/.test(k)));
    const firstPlan = plans.length ? String(plans[plans.length - 1].created_at || '').slice(0, 10) : '';
    return {
      map: mapped.length > 0,
      plan: goals.length > 0,
      act: liveRows(data.tasks).some(t => t.status === 'done' || t.status === 'partial'),
      eval: goals.some(g => g.status === 'achieved') || (!!firstPlan && mapped.some(r => r.date > firstPlan)),
    };
  }
  // לדף המודפס: משימות פרטיות לא מפורטות, רק ספירה כללית למי שרשאי לראות אותן
  function printableTasks(tasks, user) {
    const live = liveRows(tasks);
    const open = live.filter(t => !t.is_private).sort(byDue);
    return { list: open, counts: taskCounts(open), privateCount: live.filter(t => t.is_private && canManage(t, user)).length };
  }

  // ── מאגר פעילויות, תחרויות וחידות ──
  const CATEGORIES = ['גרפותרפיה', 'כתיבה טיפולית', 'תרגול טכני', 'סדר המחברת', 'תחרות', 'חידה'];
  const THERAPY = 'כתיבה טיפולית';
  const NOTEBOOK = 'סדר המחברת';
  const CONTEST_KINDS = ['תחרות', 'חידה'];
  const byCategory = acts => CATEGORIES.map(c => ({ category: c, list: (acts || []).filter(a => a.category === c && a.active !== false)
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.id - b.id) })).filter(g => g.list.length);
  // בחירה מהמאגר: כתיבה טיפולית מסומנת פרטית כברירת מחדל
  const fromActivity = a => ({ title: a.title, content: a.instructions || '', activity_id: a.id, is_private: a.category === THERAPY });
  function notebookCounts(tasks, acts) {
    const ids = new Set((acts || []).filter(a => a.category === NOTEBOOK).map(a => String(a.id)));
    const mine = liveRows(tasks).filter(t => ids.has(String(t.activity_id)));
    return { total: mine.length, done: mine.filter(t => t.status === 'done').length };
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // תוכן המסך: רק כותרת, סוג ותוכן. התשובה נכנסת רק כש-withAnswer.
  function showHtml(c, withAnswer) {
    return '<div class="wts-in"><div class="wts-kind">' + esc(c.kind) + '</div><h1>' + esc(c.title) + '</h1><div class="wts-body">' + esc(c.body) + '</div>' +
      (withAnswer && c.answer ? '<div class="wts-ans"><b>התשובה:</b> ' + esc(c.answer) + '</div>' : '') + '</div>' +
      '<div class="wts-bar">' + (!withAnswer && c.answer ? '<button type="button" data-show-answer>הצגת התשובה</button>' : '') +
      '<button type="button" data-show-close>סגירה</button></div>';
  }

  window.cv3WriteCore = { CATEGORIES, THERAPY, NOTEBOOK, CONTEST_KINDS, byCategory, fromActivity, notebookCounts, showHtml, firstLast, speedSeries, stages, printableTasks, KINDS, swStart, swAct, swRead, wpm, pctOf, wordCount, median, byDate, compareClass, previousOwn, fmtMs, MIN_COMPARE, newId, byCreated, PRIORITY, latestPlan, cleanGoals, suggestGoals,
    TASK_STATUS, liveRows, byDue, openToday, taskCounts, canManage };
})();
