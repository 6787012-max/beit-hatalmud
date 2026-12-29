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

  window.cv3WriteCore = { newId, byCreated, PRIORITY, latestPlan, cleanGoals, suggestGoals };
})();
