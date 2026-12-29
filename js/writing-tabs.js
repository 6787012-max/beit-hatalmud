// writing-tabs.js — מעקב כתיבה: הלשוניות שמעבר למיפוי. נטען יחד עם writing-track.js (ראו app.js).
// כל לשונית: render(el, ctx). ctx = { student, students, classes, metrics, rows, canWrite, state, mapRows }.
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const C = () => window.cv3WriteCore;
  const toast = (m, t) => window.UI.toast(m, t);
  const me = () => (window.currentUser && window.currentUser.id) || null;
  const isAdmin = () => !!(window.currentUser && window.currentUser.role === 'מנהל');
  const val = (el, sel) => { const x = el.querySelector(sel); return x ? String(x.value || '').trim() : ''; };
  const day = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  const who = id => (window.Author ? window.Author.cell(id) : '');

  // שמירה עם בדיקה שהמסד באמת כתב (עדכון שנחסם ב-RLS חוזר בלי שגיאה ובלי שורות)
  async function write(table, row, id) {
    let r;
    try { r = id == null ? await window.store.add(table, row) : await window.store.update(table, id, row); }
    catch (e) { r = { ok: false, error: e && e.message || String(e) }; }
    if (r && r.ok && id != null && !window.store.DEMO && !(r.data && r.data.length)) r = { ok: false, error: 'אין הרשאה לשנות רישום זה' };
    if (!r || !r.ok) { toast('השמירה נכשלה: ' + ((r && r.error) || 'שגיאה לא ידועה'), 'err'); return null; }
    return (r.data && r.data[0]) || Object.assign({ id }, row);
  }

  function injectCss() {
    if (document.getElementById('wt-tabs-css')) return;
    const st = document.createElement('style'); st.id = 'wt-tabs-css';
    st.textContent = [
      '.wp{padding:4px 0 14px;min-width:0}',
      '.wp h4{font-size:.95rem;margin:14px 0 6px;color:var(--primary-dark)}',
      '.wp .inp{margin:0;max-width:100%}',
      '.wp textarea.inp{width:100%;resize:vertical}',
      '.wp-card{border:1px solid var(--line);border-radius:10px;background:var(--bg);padding:10px;margin-bottom:8px;overflow-wrap:anywhere}',
      '.wp-line{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:7px}',
      '.wp-line:last-child{margin-bottom:0}',
      '.wp-line .grow{flex:1 1 180px;min-width:0}',
      '.wp-muted{color:var(--muted);font-size:.82rem}',
      '.wp .btn-primary{width:auto}',
    ].join('\n');
    document.head.appendChild(st);
  }

  // ── תוכנית אישית ──
  const metricName = (ctx, id) => (ctx.metrics.find(m => String(m.id) === String(id)) || {}).name || '';
  const prioOpts = cur => [1, 2, 3].map(p => '<option value="' + p + '"' + (Number(cur) === p ? ' selected' : '') + '>עדיפות ' + C().PRIORITY[p] + '</option>').join('');
  const metricOpts = (ctx, cur) => '<option value="">בלי מדד</option>' +
    ctx.metrics.map(m => '<option value="' + m.id + '"' + (String(cur) === String(m.id) ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('');
  const goalLine = (ctx, g) => '<li>' + esc(g.text) + ' <span class="wp-muted">· עדיפות ' + C().PRIORITY[g.priority] +
    (g.metric_id && metricName(ctx, g.metric_id) ? ' · ' + esc(metricName(ctx, g.metric_id)) : '') + (g.status === 'achieved' ? ' · הושגה' : '') + '</span></li>';
  const planView = (ctx, p) => ((p.goals || []).length ? '<ul style="margin:4px 18px">' + p.goals.map(g => goalLine(ctx, g)).join('') + '</ul>' : '<div class="wp-muted">אין מטרות</div>') +
    (p.ideas ? '<div style="white-space:pre-wrap"><b>רעיונות:</b> ' + esc(p.ideas) + '</div>' : '') +
    (p.note ? '<div style="white-space:pre-wrap"><b>הערה:</b> ' + esc(p.note) + '</div>' : '') +
    (p.review_date ? '<div><b>בדיקה חוזרת:</b> ' + day(p.review_date) + '</div>' : '');

  async function plan(el, ctx) {
    const sid = ctx.student.id;
    const plans = (await window.store.byStudent('writing_plans', sid)).slice().sort(C().byCreated);
    const cur = plans[0] || null;
    const drafts = ctx.state.plan || (ctx.state.plan = {});
    const d = drafts[sid] || (drafts[sid] = {
      goals: JSON.parse(JSON.stringify((cur && cur.goals) || [])),
      ideas: (cur && cur.ideas) || '', note: (cur && cur.note) || '', review_date: (cur && cur.review_date) || '',
    });

    function draw() {
      const sug = C().suggestGoals(ctx.metrics, ctx.rows, d.goals);
      const goals = d.goals.map((g, i) => '<div class="wp-card" data-i="' + i + '"><div class="wp-line"><input class="inp grow" data-f="text" placeholder="המטרה" value="' + esc(g.text) + '"></div>' +
        '<div class="wp-line"><select class="inp" data-f="priority">' + prioOpts(g.priority) + '</select><select class="inp" data-f="metric_id">' + metricOpts(ctx, g.metric_id) + '</select>' +
        '<label><input type="checkbox" data-f="status"' + (g.status === 'achieved' ? ' checked' : '') + '> הושגה</label>' +
        '<button type="button" class="btn-ghost xs" data-grm="' + i + '"><i class="bi bi-x-lg"></i> הסרה</button></div></div>').join('');
      const edit = !ctx.canWrite ? (cur ? '<div class="wp-card">' + planView(ctx, cur) + '</div>' : '<div class="wp-muted">עדיין אין תוכנית אישית</div>') :
        '<h4>מטרות</h4>' + (goals || '<div class="wp-muted">אין עדיין מטרות</div>') +
        '<div class="wp-line"><button type="button" class="btn-ghost sm" data-gadd><i class="bi bi-plus-lg"></i> מטרה חדשה</button></div>' +
        (sug.length ? '<h4>הצעות מהמיפוי האחרון</h4><div class="wp-line">' + sug.map((s, i) => '<button type="button" class="btn-ghost sm" data-gsug="' + i + '"><i class="bi bi-plus-lg"></i> ' + esc(s.text) + '</button>').join('') + '</div>' : '') +
        '<h4>רעיונות ודרכי פעולה</h4><textarea class="inp" rows="3" data-p="ideas">' + esc(d.ideas) + '</textarea>' +
        '<h4>הערה</h4><textarea class="inp" rows="2" data-p="note">' + esc(d.note) + '</textarea>' +
        '<div class="wp-line" style="margin-top:10px"><label>תאריך לבדיקה חוזרת: <input type="date" class="inp" data-p="review_date" value="' + esc(d.review_date) + '"></label></div>' +
        '<div class="wp-line"><button type="button" class="btn-primary sm" data-psave><i class="bi bi-check2-circle"></i> שמירת התוכנית</button></div>';
      const old = plans.slice(ctx.canWrite ? 0 : 1);
      el.innerHTML = '<div class="wp">' +
        (cur ? '<div class="wp-muted">נשמרה לאחרונה: ' + day(cur.created_at) + ' · ' + who(cur.created_by) + '</div>' : '') + edit +
        (old.length ? '<h4>גרסאות קודמות ושמורות</h4>' + old.map(p => '<details class="wp-card"><summary>' + day(p.created_at) + ' · ' + who(p.created_by) + ' · ' + (p.goals || []).length + ' מטרות</summary>' + planView(ctx, p) + '</details>').join('') : '') + '</div>';
    }

    const sync = e => {
      const t = e.target;
      if (t.dataset.p) d[t.dataset.p] = t.value;
      const box = t.closest('[data-i]');
      if (box && t.dataset.f) d.goals[box.dataset.i][t.dataset.f] = t.dataset.f === 'status' ? (t.checked ? 'achieved' : 'open') : t.value;
    };
    el.oninput = sync; el.onchange = sync;
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b || !ctx.canWrite) return;
      if (b.hasAttribute('data-gadd')) { d.goals.push({ id: C().newId(), text: '', priority: 2, metric_id: null, status: 'open' }); draw(); }
      else if (b.dataset.grm != null) { d.goals.splice(Number(b.dataset.grm), 1); draw(); }
      else if (b.dataset.gsug != null) {
        const s = C().suggestGoals(ctx.metrics, ctx.rows, d.goals)[Number(b.dataset.gsug)]; if (!s) return;
        d.goals.push({ id: C().newId(), text: s.text, priority: s.priority, metric_id: s.metric_id, status: 'open' }); draw();
      } else if (b.hasAttribute('data-psave')) {
        const goals = C().cleanGoals(d.goals);
        if (!goals.length && !d.ideas.trim() && !d.note.trim()) { toast('התוכנית ריקה', 'err'); return; }
        b.disabled = true;
        const saved = await write('writing_plans', { student_id: Number(sid), goals, ideas: d.ideas.trim() || null, note: d.note.trim() || null, review_date: d.review_date || null });
        b.disabled = false;
        if (!saved) return;
        delete drafts[sid]; toast('התוכנית נשמרה'); await plan(el, ctx);
        if (ctx.changed) ctx.changed();
      }
    };
    draw();
  }

  // ── יומן פעילות ──
  const todayStr = () => { const d = new Date(); const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const STATUS_TONE = { open: '', done: 'good', partial: 'mid', not_done: 'bad' };

  function taskCard(ctx, t, extra, reportOnly) {
    const manage = !reportOnly && ctx.canWrite && C().canManage(t, window.currentUser);
    const btns = ['done', 'partial', 'not_done'].map(k => '<button type="button" class="wt-o ' + STATUS_TONE[k] + (t.status === k ? ' on' : '') + '" data-st="' + k + '" aria-pressed="' + (t.status === k) + '">' + C().TASK_STATUS[k] + '</button>').join('');
    return '<div class="wp-card" data-task="' + t.id + '">' + (extra || '') +
      '<div class="wp-line"><b class="grow">' + esc(t.title) + '</b>' + (t.is_private ? '<span class="wt-chip"><i class="bi bi-lock"></i> פרטית</span>' : '') +
      '<span class="wt-chip ' + STATUS_TONE[t.status] + '">' + C().TASK_STATUS[t.status] + '</span></div>' +
      '<div class="wp-muted">' + day(t.due_date) + (t.due_time ? ' · ' + esc(String(t.due_time).slice(0, 5)) : '') + ' · ' + who(t.created_by) + '</div>' +
      (t.content ? '<div style="white-space:pre-wrap">' + esc(t.content) + '</div>' : '') +
      (t.reported_at ? '<div class="wp-muted">דווח ' + day(t.reported_at) + ' · ' + who(t.reported_by) + (t.report_note ? ' · ' + esc(t.report_note) : '') + '</div>' : '') +
      (ctx.canWrite ? '<div class="wp-line" style="margin-top:7px"><input class="inp grow" data-rnote placeholder="הערה לדיווח (רשות)" value="' + esc(t.report_note || '') + '">' +
        (t.is_private ? '<span class="wp-muted">לא להעתיק לכאן את מה שהתלמיד כתב, רק אם בוצע</span>' : '') + '</div><div class="wp-line">' + btns + '</div>' : '') +
      (manage ? '<div class="wp-line"><button type="button" class="btn-ghost xs" data-tedit><i class="bi bi-pencil"></i> עריכה</button><button type="button" class="btn-ghost xs" data-tdel style="color:var(--danger)"><i class="bi bi-trash"></i> מחיקה</button></div>' : '') +
      '</div>';
  }

  // דיווח ביצוע בלחיצה אחת. לחיצה על המצב שכבר מסומן מחזירה ל"פתוחה".
  async function report(btn, task) {
    const card = btn.closest('[data-task]');
    const status = task.status === btn.dataset.st ? 'open' : btn.dataset.st;
    const patch = { status, report_note: status === 'open' ? null : (val(card, '[data-rnote]') || null),
      reported_at: status === 'open' ? null : new Date().toISOString(), reported_by: status === 'open' ? null : me() };
    card.querySelectorAll('[data-st]').forEach(b => { b.disabled = true; });
    const ok = await write('writing_tasks', patch, task.id);
    card.querySelectorAll('[data-st]').forEach(b => { b.disabled = false; });
    if (ok) toast('הדיווח נשמר');
    return !!ok;
  }
  async function softDelete(table, id) {
    if (!await window.UI.confirm('להעביר לסל? הרשומה לא תוצג יותר.')) return false;
    return !!await write(table, { deleted_at: new Date().toISOString() }, id);
  }

  async function tasks(el, ctx) {
    const sid = ctx.student.id;
    const [rows, plans] = await Promise.all([window.store.byStudent('writing_tasks', sid), window.store.byStudent('writing_plans', sid)]);
    const list = C().liveRows(rows).slice().sort(C().byDue);
    const goals = ((C().latestPlan(plans) || {}).goals) || [];
    const goalText = id => (goals.find(g => g.id === id) || {}).text || '';
    let editId = null;
    const goalOpts = cur => '<option value="">בלי מטרה</option>' + goals.map(g => '<option value="' + esc(g.id) + '"' + (g.id === cur ? ' selected' : '') + '>' + esc(g.text) + '</option>').join('');
    const card = t => taskCard(ctx, t, goalText(t.goal_id) ? '<div class="wp-muted"><i class="bi bi-bullseye"></i> ' + esc(goalText(t.goal_id)) + '</div>' : '');

    function form(t) {
      t = t || {};
      return '<div class="wp-card" data-tform><div class="wp-line"><b>' + (t.id ? 'עריכת משימה' : 'משימה חדשה') + '</b></div>' +
        '<div class="wp-line"><label>תאריך <input type="date" class="inp" data-f="due_date" value="' + esc(t.due_date || todayStr()) + '"></label>' +
        '<label>שעה (רשות) <input type="time" class="inp" data-f="due_time" value="' + esc(String(t.due_time || '').slice(0, 5)) + '"></label></div>' +
        '<div class="wp-line"><input class="inp grow" data-f="title" placeholder="כותרת המשימה" value="' + esc(t.title || '') + '"></div>' +
        '<div class="wp-line"><textarea class="inp" rows="2" data-f="content" placeholder="מה לעשות">' + esc(t.content || '') + '</textarea></div>' +
        '<div class="wp-line"><select class="inp grow" data-f="goal_id">' + goalOpts(t.goal_id) + '</select></div>' +
        '<div class="wp-line"><button type="button" class="btn-primary sm" data-tsave><i class="bi bi-check2-circle"></i> שמירת המשימה</button>' +
        (t.id ? '<button type="button" class="btn-ghost sm" data-tcancel>ביטול</button>' : '') + '</div></div>';
    }
    function draw(edit) {
      editId = edit ? edit.id : null;
      const open = list.filter(t => t.status === 'open'), done = list.filter(t => t.status !== 'open').reverse();
      el.innerHTML = '<div class="wp">' + (ctx.canWrite ? form(edit) : '') +
        '<h4>פתוחות (' + open.length + ')</h4>' + (open.map(card).join('') || '<div class="wp-muted">אין משימות פתוחות</div>') +
        (done.length ? '<h4>דווחו (' + done.length + ')</h4>' + done.map(card).join('') : '') + '</div>';
    }
    const again = async () => { await tasks(el, ctx); if (ctx.changed) ctx.changed(); };
    el.oninput = el.onchange = null;
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b || !ctx.canWrite) return;
      const box = b.closest('[data-task]');
      const t = box && list.find(x => String(x.id) === box.dataset.task);
      if (b.hasAttribute('data-tsave')) {
        const f = k => val(el, '[data-tform] [data-f="' + k + '"]');
        if (!f('title') || !f('due_date')) { toast('חובה כותרת ותאריך', 'err'); return; }
        const row = { due_date: f('due_date'), due_time: f('due_time') || null, title: f('title'), content: f('content') || null, goal_id: f('goal_id') || null };
        b.disabled = true;
        const ok = await write('writing_tasks', editId == null ? Object.assign({ student_id: Number(sid), status: 'open', is_private: false }, row) : row, editId);
        b.disabled = false;
        if (ok) { toast('המשימה נשמרה'); await again(); }
      } else if (b.hasAttribute('data-tcancel')) draw();
      else if (!t) return;
      else if (b.dataset.st) { if (await report(b, t)) await again(); }
      else if (b.hasAttribute('data-tedit')) { draw(t); el.scrollIntoView({ block: 'start' }); }
      else if (b.hasAttribute('data-tdel')) { if (await softDelete('writing_tasks', t.id)) await again(); }
    };
    draw();
  }

  // ── "פתוח היום": כל התלמידים, כולל באיחור ──
  async function today(el, ctx) {
    injectCss();
    const byId = new Map(ctx.students.map(s => [String(s.id), s]));
    const list = C().openToday(await window.store.list('writing_tasks'), todayStr()).filter(t => byId.has(String(t.student_id)));
    const cls = s => (ctx.classes.find(c => String(c.id) === String(s.class_id)) || {}).name || '';
    el.innerHTML = '<div class="wp"><div class="wp-muted">' + list.length + ' משימות פתוחות להיום, ' + list.filter(t => t.late).length + ' מהן באיחור</div>' +
      (list.map(t => {
        const s = byId.get(String(t.student_id));
        return taskCard(ctx, t,
          '<div class="wp-line"><button type="button" class="btn-ghost sm" data-go="' + s.id + '"><i class="bi bi-person"></i> ' + esc(window.UI.fullName(s)) + '</button><span class="wp-muted">' + esc(cls(s)) + '</span>' +
          (t.late ? '<span class="wt-chip bad">באיחור</span>' : '') + '</div>', true);
      }).join('') || '<div class="wt-empty"><i class="bi bi-check2-all"></i>אין משימות פתוחות להיום</div>') + '</div>';
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.go) { ctx.openStudent(b.dataset.go); return; }
      const box = b.closest('[data-task]');
      const t = box && list.find(x => String(x.id) === box.dataset.task);
      if (t && b.dataset.st && ctx.canWrite && await report(b, t)) await today(el, ctx);
    };
  }

  const TABS = [{ k: 'map', t: 'מיפוי', i: 'bi-clipboard-check' }, { k: 'plan', t: 'תוכנית אישית', i: 'bi-bullseye' }, { k: 'tasks', t: 'יומן פעילות', i: 'bi-journal-check' }];
  const RENDER = { plan, tasks };
  async function render(tab, el, ctx) {
    injectCss();
    el.innerHTML = '<div class="wp wp-muted">טוען…</div>';
    try { await RENDER[tab](el, ctx); }
    catch (e) { el.innerHTML = '<div class="wt-empty"><i class="bi bi-exclamation-triangle"></i>טעינת הלשונית נכשלה: ' + esc(e && e.message || e) + '</div>'; console.error(e); }
  }

  window.cv3WriteTabs = { TABS, render, today };
})();
