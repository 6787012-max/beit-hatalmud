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
      '#wtShow{position:fixed;inset:0;z-index:100000;background:#fff;color:#111;direction:rtl;display:flex;flex-direction:column;padding:4vh 4vw;overflow:auto;text-align:center}',
      '#wtShow .wts-in{margin:auto;max-width:100%;overflow-wrap:anywhere}#wtShow h1{font-size:clamp(2rem,6vw,5rem);margin:.2em 0}',
      '#wtShow .wts-kind{font-size:clamp(1.1rem,2.5vw,2rem);color:#2b7c98;font-weight:700}',
      '#wtShow .wts-body{font-size:clamp(1.5rem,4vw,3.4rem);line-height:1.5;white-space:pre-wrap}',
      '#wtShow .wts-ans{font-size:clamp(1.5rem,4vw,3.4rem);margin-top:1em;border-top:3px solid #2b7c98;padding-top:.5em;white-space:pre-wrap}',
      '#wtShow .wts-bar{display:flex;gap:12px;justify-content:center;margin-top:3vh}',
      '#wtShow button{font-family:inherit;font-size:1.2rem;padding:10px 24px;border-radius:10px;border:2px solid #2b7c98;background:#fff;color:#2b7c98;cursor:pointer}',
      '@media print{body.wt-showing>*:not(#wtShow){display:none !important}#wtShow{position:static}#wtShow .wts-bar{display:none}}',
      '.wt-stages{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px}',
      '.wp-stage{flex:1 1 130px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--muted);font-family:inherit;font-size:.8rem;font-weight:700;padding:6px 8px;cursor:pointer}',
      '.wp-stage.done{border-color:var(--g,#1f8a5b);color:var(--g,#1f8a5b)}',
      '.wp-svg{width:100%;max-width:520px;height:auto;display:block}',
      '.wp-time{font-size:2.4rem;font-weight:800;font-variant-numeric:tabular-nums;direction:ltr;text-align:center}',
      '.wp .wp-num{width:90px}.wp input[type=file]{max-width:100%}',
      '#wtPrintArea{display:none}',
      '@media print{body.printing-wt>*:not(#wtPrintArea){display:none !important}body.printing-wt #wtPrintArea{display:block !important}@page{size:A4;margin:16mm}}',
      '#wtPrintArea .wtp{direction:rtl;color:#000;font-size:13pt}',
      '#wtPrintArea h1{font-size:18pt;margin:0 0 8px;text-align:center}#wtPrintArea h3{font-size:13pt;margin:12px 0 4px}',
      '#wtPrintArea .wtp-meta{display:flex;justify-content:space-between;margin-bottom:14px}',
      '#wtPrintArea .wtp-text{white-space:pre-wrap;font-size:16pt;line-height:2}',
      '#wtPrintArea .wtp-line{border-bottom:1px solid #777;height:11mm}',
      '#wtPrintArea table{width:100%;border-collapse:collapse}#wtPrintArea td,#wtPrintArea th{border:1px solid #444;padding:3px 6px;text-align:right}',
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
    const fresh = !drafts[sid];
    const d = drafts[sid] || (drafts[sid] = {
      goals: JSON.parse(JSON.stringify((cur && cur.goals) || [])),
      ideas: (cur && cur.ideas) || '', note: (cur && cur.note) || '', review_date: (cur && cur.review_date) || '',
    });
    if (fresh) (ctx.state.planBase || (ctx.state.planBase = {}))[sid] = JSON.stringify(d);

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
        (t.is_private || (ctx.therapy && ctx.therapy.has(String(t.activity_id))) ? '<span class="wp-muted">לא להעתיק לכאן את מה שהתלמיד כתב, רק אם בוצע</span>' : '') + '</div><div class="wp-line">' + btns + '</div>' : '') +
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
  const therapyIds = acts => new Set(acts.filter(a => a.category === C().THERAPY).map(a => String(a.id)));
  // ניהול המאגר: הוספה לכל איש צוות; עריכה וכיבוי ליוצר, למנהל ולמי שעורך מדדים
  const canAct = a => C().canManage(a, window.currentUser) || window.cv3WriteTrack.canEditMetrics(window.currentUser);
  function libraryAdmin(acts, edit) {
    const a = edit || {};
    return '<details class="wp-card" data-lib' + (edit ? ' open' : '') + '><summary>ניהול מאגר הפעילויות (' + acts.length + ')</summary>' +
      C().CATEGORIES.map(cat => acts.filter(x => x.category === cat).map(x => '<div class="wp-line" data-act="' + x.id + '"><span class="grow">' + esc(x.title) + ' <span class="wp-muted">· ' + esc(cat) + (x.active === false ? ' · כבויה' : '') + '</span></span>' +
        (canAct(x) ? '<button type="button" class="btn-ghost xs" data-aedit>עריכה</button><button type="button" class="btn-ghost xs" data-aact>' + (x.active === false ? 'הפעלה' : 'כיבוי') + '</button>' : '') + '</div>').join('')).join('') +
      '<div class="wp-line" style="margin-top:8px"><input class="inp grow" data-a="title" placeholder="שם הפעילות" value="' + esc(a.title || '') + '">' +
      '<select class="inp" data-a="category">' + C().CATEGORIES.map(c => '<option' + (a.category === c ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></div>' +
      '<div class="wp-line"><textarea class="inp" rows="2" data-a="instructions" placeholder="הוראות קצרות">' + esc(a.instructions || '') + '</textarea></div>' +
      '<div class="wp-line"><button type="button" class="btn-ghost sm" data-asave>' + (a.id ? 'שמירת השינוי' : 'הוספה למאגר') + '</button></div></details>';
  }
  const libraryPick = acts => '<div data-pick hidden>' + (C().byCategory(acts).map(g => '<div class="wp-muted">' + esc(g.category) + '</div><div class="wp-line">' +
    g.list.map(a => '<button type="button" class="btn-ghost sm" data-use="' + a.id + '">' + esc(a.title) + '</button>').join('') + '</div>').join('') || '<div class="wp-muted">המאגר ריק</div>') + '</div>';

  async function softDelete(table, id) {
    if (!await window.UI.confirm('להעביר לסל? הרשומה לא תוצג יותר.')) return false;
    return !!await write(table, { deleted_at: new Date().toISOString() }, id);
  }

  async function tasks(el, ctx) {
    const sid = ctx.student.id;
    const [rows, plans, acts] = await Promise.all([window.store.byStudent('writing_tasks', sid), window.store.byStudent('writing_plans', sid), window.store.list('writing_activities')]);
    ctx = Object.assign({}, ctx, { therapy: therapyIds(acts) });
    const list = C().liveRows(rows).slice().sort(C().byDue);
    const goals = ((C().latestPlan(plans) || {}).goals) || [];
    const goalText = id => (goals.find(g => g.id === id) || {}).text || '';
    let editId = null, activityId = null, editAct = null;
    const goalOpts = cur => '<option value="">בלי מטרה</option>' + goals.map(g => '<option value="' + esc(g.id) + '"' + (g.id === cur ? ' selected' : '') + '>' + esc(g.text) + '</option>').join('');
    const card = t => taskCard(ctx, t, goalText(t.goal_id) ? '<div class="wp-muted"><i class="bi bi-bullseye"></i> ' + esc(goalText(t.goal_id)) + '</div>' : '');

    function form(t) {
      t = t || {};
      return '<div class="wp-card" data-tform><div class="wp-line"><b>' + (t.id ? 'עריכת משימה' : 'משימה חדשה') + '</b></div>' +
        '<div class="wp-line"><label>תאריך <input type="date" class="inp" data-f="due_date" value="' + esc(t.due_date || todayStr()) + '"></label>' +
        '<label>שעה (רשות) <input type="time" class="inp" data-f="due_time" value="' + esc(String(t.due_time || '').slice(0, 5)) + '"></label></div>' +
        '<div class="wp-line"><button type="button" class="btn-ghost sm" data-lpick><i class="bi bi-collection"></i> בחירה מהמאגר</button></div>' + libraryPick(acts) +
        '<div class="wp-line"><input class="inp grow" data-f="title" placeholder="כותרת המשימה" value="' + esc(t.title || '') + '"></div>' +
        '<div class="wp-line"><textarea class="inp" rows="2" data-f="content" placeholder="מה לעשות">' + esc(t.content || '') + '</textarea></div>' +
        '<div class="wp-line"><select class="inp grow" data-f="goal_id">' + goalOpts(t.goal_id) + '</select></div>' +
        '<div class="wp-line"><label><input type="checkbox" data-f="is_private"' + (t.is_private ? ' checked' : '') + '> משימה פרטית: נראית רק למי שיצר אותה ולמנהל</label></div>' +
        '<div class="wp-line"><button type="button" class="btn-primary sm" data-tsave><i class="bi bi-check2-circle"></i> שמירת המשימה</button>' +
        (t.id ? '<button type="button" class="btn-ghost sm" data-tcancel>ביטול</button>' : '') + '</div></div>';
    }
    function draw(edit) {
      editId = edit ? edit.id : null;
      activityId = edit ? edit.activity_id || null : null;
      const open = list.filter(t => t.status === 'open'), done = list.filter(t => t.status !== 'open').reverse();
      el.innerHTML = '<div class="wp">' + (ctx.canWrite ? form(edit) + libraryAdmin(acts, editAct) : '') +
        '<h4>פתוחות (' + open.length + ')</h4>' + (open.map(card).join('') || '<div class="wp-muted">אין משימות פתוחות</div>') +
        (done.length ? '<h4>דווחו (' + done.length + ')</h4>' + done.map(card).join('') : '') + '</div>';
    }
    const again = async () => { await tasks(el, ctx); if (ctx.changed) ctx.changed(); };
    el.oninput = el.onchange = null;
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b || !ctx.canWrite) return;
      const box = b.closest('[data-task]');
      const t = box && list.find(x => String(x.id) === box.dataset.task);
      const actBox = b.closest('[data-act]');
      const act = actBox && acts.find(x => String(x.id) === actBox.dataset.act);
      if (b.hasAttribute('data-lpick')) { const p = el.querySelector('[data-pick]'); p.hidden = !p.hidden; }
      else if (b.dataset.use) {
        const a = acts.find(x => String(x.id) === b.dataset.use);
        const v = C().fromActivity(a), f = k => el.querySelector('[data-tform] [data-f="' + k + '"]');
        f('title').value = v.title; f('content').value = v.content; f('is_private').checked = v.is_private;
        activityId = v.activity_id; el.querySelector('[data-pick]').hidden = true;
      } else if (b.hasAttribute('data-asave')) {
        const f = k => val(el, '[data-a="' + k + '"]');
        if (!f('title')) { toast('חובה שם לפעילות', 'err'); return; }
        const row = { title: f('title'), category: f('category'), instructions: f('instructions') || null };
        b.disabled = true;
        const ok = await write('writing_activities', editAct ? row : Object.assign({ active: true, sort_order: 100 }, row), editAct ? editAct.id : null);
        b.disabled = false;
        if (ok) { toast('המאגר עודכן'); await again(); }
      } else if (b.hasAttribute('data-aedit')) { editAct = act; draw(); el.querySelector('[data-lib]').scrollIntoView({ block: 'nearest' }); }
      else if (b.hasAttribute('data-aact')) { if (await write('writing_activities', { active: act.active === false }, act.id)) await again(); }
      else if (b.hasAttribute('data-tsave')) {
        const f = k => val(el, '[data-tform] [data-f="' + k + '"]');
        if (!f('title') || !f('due_date')) { toast('חובה כותרת ותאריך', 'err'); return; }
        const row = { due_date: f('due_date'), due_time: f('due_time') || null, title: f('title'), content: f('content') || null, goal_id: f('goal_id') || null,
          activity_id: activityId, is_private: el.querySelector('[data-tform] [data-f="is_private"]').checked };
        b.disabled = true;
        const ok = await write('writing_tasks', editId == null ? Object.assign({ student_id: Number(sid), status: 'open' }, row) : row, editId);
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
    const [all, acts] = await Promise.all([window.store.list('writing_tasks'), window.store.list('writing_activities')]);
    ctx = Object.assign({}, ctx, { therapy: therapyIds(acts) });
    const list = C().openToday(all, todayStr()).filter(t => byId.has(String(t.student_id)));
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

  // ── הדפסה: בתוך הדף עצמו (לא חלון חדש) ──
  function print(html) {
    let host = document.getElementById('wtPrintArea');
    if (!host) { host = document.createElement('div'); host.id = 'wtPrintArea'; document.body.appendChild(host); }
    host.innerHTML = '<div class="wtp">' + html + '</div>';
    const done = () => { document.body.classList.remove('printing-wt'); host.innerHTML = ''; };
    window.addEventListener('afterprint', done, { once: true });
    document.body.classList.add('printing-wt');
    window.print();
  }
  const sheetHead = (title, name, date) => '<h1>' + esc(title) + '</h1><div class="wtp-meta"><span>שם: ' + (name ? esc(name) : '______________') + '</span><span>תאריך: ' + (date ? esc(date) : '______________') + '</span></div>';

  // ── קבצים סרוקים: base64 בטבלה writing_scans, כמו ב-incidents.js ──
  // לא Storage: נטפרי חוסם קישורים חתומים, וחוסם או מחליף הורדה בינארית.
  // הנתיב {student_id}/inline-… נשמר בשורת ההכתבה כהפניה בלבד. התוכן נטען רק בלחיצה, שורה אחת.
  const MAX_SCAN = 10 * 1048576;
  const SCAN_MIME = /^(image\/(?!svg)[\w.+-]+|application\/pdf)$/;
  const scanError = f => !SCAN_MIME.test(f.type) ? 'מותר לצרף רק תמונה או PDF' : f.size > MAX_SCAN ? 'הקובץ גדול מ-10MB' : '';
  const fileToBase64 = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const x = String(r.result || ''); resolve(x.slice(x.indexOf(',') + 1)); };
    r.onerror = () => reject(new Error('קריאת הקובץ נכשלה'));
    r.readAsDataURL(file);
  });
  async function removeScans(paths) {
    for (const path of paths) {
      const r = await window.store.removeBy('writing_scans', { path });
      if (!r || !r.ok) console.warn('[writing] מחיקת סריקה נכשלה:', r && r.error);
    }
  }
  async function uploadScan(sid, f) {
    const ext = (/\.[A-Za-z0-9]{1,5}$/.exec(f.name) || [''])[0].toLowerCase();
    const path = sid + '/inline-' + C().newId('f') + ext;
    const r = await window.store.add('writing_scans', { path, student_id: Number(sid), mime: f.type, data_b64: await fileToBase64(f) });
    if (!r || !r.ok) throw new Error('שמירת הקובץ נכשלה: ' + ((r && r.error) || 'שגיאה לא ידועה'));
    return path;
  }
  // תצוגה בחלון שבתוך המערכת (בלי window.open), עם כתובת מקומית שמשוחררת בסגירה
  async function showScan(path, title) {
    const rows = await window.store.list('writing_scans', { select: 'path,mime,data_b64', eq: { path } });
    const f = rows[0];
    if (!f || !f.data_b64 || !SCAN_MIME.test(f.mime || '')) { toast('אי אפשר להציג את הקובץ', 'err'); return; }
    const bin = atob(f.data_b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
    const name = title + (/\.[A-Za-z0-9]{1,5}$/.exec(path) || [''])[0];
    const m = window.UI.modal({
      title: esc(title), cancelLabel: 'סגור', onClose: () => URL.revokeObjectURL(url),
      bodyHTML: (f.mime === 'application/pdf' ? '<iframe src="' + url + '" title="' + esc(title) + '" style="width:100%;height:65vh;border:0"></iframe>'
        : '<img src="' + url + '" alt="' + esc(title) + '" style="max-width:100%">') +
        '<div style="margin-top:8px"><a class="btn-ghost sm" href="' + url + '" download="' + esc(name) + '"><i class="bi bi-download"></i> הורדה</a></div>',
    });
    m.el.classList.add('modal-wide');
  }
  // מעלה ואז שומר שורה. אם ההעלאה או השמירה נכשלו, הקבצים שהועלו נמחקים.
  async function saveWithScans(sid, files, row, id) {
    const paths = [];
    try {
      for (const [col, f] of files) { const p = await uploadScan(sid, f); paths.push(p); row[col] = p; }
    } catch (e) { await removeScans(paths); toast(e.message || String(e), 'err'); return null; }
    const saved = await write('writing_dictations', row, id);
    if (!saved) await removeScans(paths);
    return saved;
  }
  const SCANS = { scan_path: 'הדף שכתב', marked_scan_path: 'הדף אחרי סימון' };

  // ── הכתבה ──
  const lsKey = sid => 'wt_sw_' + (me() || 'x') + '_' + sid;
  const lsLoad = sid => { try { return JSON.parse(localStorage.getItem(lsKey(sid))) || {}; } catch (_) { return {}; } };
  const lsSave = (sid, d) => { try { localStorage.setItem(lsKey(sid), JSON.stringify(d)); } catch (_) {} };

  async function dict(el, ctx) {
    const sid = ctx.student.id;
    const [all, texts] = await Promise.all([window.store.list('writing_dictations'), window.store.list('writing_texts')]);
    const textOf = id => texts.find(t => String(t.id) === String(id)) || null;
    const mine = C().liveRows(all).filter(d => String(d.student_id) === String(sid)).sort(C().byDate);
    const mates = ctx.students.filter(s => String(s.class_id) === String(ctx.student.class_id)).map(s => s.id);
    const canText = t => ctx.canWrite && (C().canManage(t, window.currentUser) || window.cv3WriteTrack.canEditMetrics(window.currentUser));
    const d = lsLoad(sid);
    if (!d.date) d.date = todayStr();
    if (!d.kind) d.kind = C().KINDS[0];
    let editText = null;

    function swHtml() {
      const s = d.sw, r = C().swRead(s, Date.now()), running = !!s && s.end == null;
      return '<div class="wp-time" data-time>' + C().fmtMs(r.net_ms) + '</div><div class="wp-muted">' +
        (!s ? 'המדידה לא התחילה' : s.end != null ? 'המדידה הסתיימה' : s.pauseAt != null ? 'המדידה מושהית' : s.stopAt != null ? 'התלמיד עצר (הזמן נספר)' : 'מודד') +
        (s ? ' · עצירות של התלמיד: ' + (r.stops.length + (s.stopAt != null ? 1 : 0)) + ' · זמן שלא נספר: ' + C().fmtMs(r.excluded_ms) : '') + '</div><div class="wp-line">' +
        (!s ? '<button type="button" class="btn-primary sm" data-sw="start"><i class="bi bi-play-fill"></i> התחל</button>' : '') +
        (running ? '<button type="button" class="btn-ghost sm" data-sw="stop"' + (s.pauseAt != null ? ' disabled' : '') + '>' + (s.stopAt != null ? 'התלמיד המשיך' : 'התלמיד עצר') + '</button>' +
          '<button type="button" class="btn-ghost sm" data-sw="pause">' + (s.pauseAt != null ? 'חידוש המדידה' : 'השהיית המדידה') + '</button>' +
          '<button type="button" class="btn-primary sm" data-sw="end"><i class="bi bi-stop-fill"></i> סיים</button>' : '') +
        (s ? '<button type="button" class="btn-ghost xs" data-sw="reset">איפוס</button>' : '') + '</div>';
    }
    const active = () => texts.filter(t => t.active !== false);
    function formHtml() {
      return '<div class="wp-card" data-dform><div class="wp-line"><select class="inp grow" data-k="textId"><option value="">בחר טקסט…</option>' +
        active().map(t => '<option value="' + t.id + '"' + (String(d.textId) === String(t.id) ? ' selected' : '') + '>' + esc(t.title) + ' (' + (t.word_count || 0) + ' מילים)</option>').join('') + '</select>' +
        '<select class="inp" data-k="kind">' + C().KINDS.map(k => '<option' + (d.kind === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>' +
        '<input type="date" class="inp" data-k="date" value="' + esc(d.date) + '"></div>' +
        '<div class="wp-line"><button type="button" class="btn-ghost sm" data-print="blank"><i class="bi bi-printer"></i> דף ריק</button><button type="button" class="btn-ghost sm" data-print="text"><i class="bi bi-printer"></i> דף עם הטקסט</button></div>' +
        '<div data-swbox>' + swHtml() + '</div>' +
        '<div class="wp-line"><label><input type="checkbox" data-k="manual"' + (d.manual ? ' checked' : '') + '> הזנת זמן ידנית</label>' +
        '<label>דקות <input type="number" min="0" class="inp wp-num" data-k="min" value="' + esc(d.min || '') + '"></label><label>שניות <input type="number" min="0" class="inp wp-num" data-k="sec" value="' + esc(d.sec || '') + '"></label></div>' +
        '<div class="wp-line"><label>מילים שנכתבו <input type="number" min="0" class="inp wp-num" data-k="words" value="' + esc(d.words == null ? '' : d.words) + '"></label></div>' +
        '<div class="wp-line"><textarea class="inp" rows="2" data-k="note" placeholder="הערה (רשות)">' + esc(d.note || '') + '</textarea></div>' +
        Object.keys(SCANS).map(c => '<div class="wp-line"><label>' + SCANS[c] + ' (תמונה או PDF, עד 10MB) <input type="file" data-file="' + c + '" accept="image/*,application/pdf"></label></div>').join('') +
        '<div class="wp-line"><button type="button" class="btn-primary sm" data-dsave><i class="bi bi-check2-circle"></i> שמירת הבדיקה</button></div></div>';
    }
    function cardHtml(r) {
      const speed = C().wpm(r.words_written, r.duration_ms, r.excluded_ms), pct = C().pctOf(r.words_written, r.text_words);
      const cmp = C().compareClass(all, r, mates), prev = C().previousOwn(all, r);
      const prevSpeed = prev.length ? C().wpm(prev[0].words_written, prev[0].duration_ms, prev[0].excluded_ms) : null;
      const manage = ctx.canWrite && C().canManage(r, window.currentUser);
      return '<div class="wp-card" data-dict="' + r.id + '"><div class="wp-line"><b class="grow">' + esc((textOf(r.text_id) || {}).title || 'טקסט') + ' · ' + esc(r.kind) + '</b><span class="wp-muted">' + day(r.date) + ' · ' + who(r.created_by) + '</span></div>' +
        '<div><b>' + (speed === null ? '—' : speed) + '</b> מילים בדקה · ' + (pct === null ? '—' : pct + '%') + ' מהטקסט · זמן ' + C().fmtMs(r.duration_ms - r.excluded_ms) + ' · ' + (r.stops || []).length + ' עצירות</div>' +
        '<div class="wp-muted">' + (cmp.ok ? 'חציון השיעור: ' + cmp.wpm + ' מילים בדקה, ' + (cmp.pct === null ? '—' : cmp.pct + '%') + ' (' + cmp.n + ' תלמידים)' : 'אין מספיק נתונים להשוואה (' + cmp.n + ' תלמידים)') + '</div>' +
        '<div class="wp-muted">' + (prevSpeed === null || speed === null ? 'אין בדיקה קודמת להשוואה' : 'בבדיקה הקודמת (' + day(prev[0].date) + '): ' + prevSpeed + ' מילים בדקה') + '</div>' +
        (r.note ? '<div>' + esc(r.note) + '</div>' : '') + '<div class="wp-line">' +
        Object.keys(SCANS).map(c => r[c] ? '<button type="button" class="btn-ghost xs" data-view="' + c + '"><i class="bi bi-file-earmark-image"></i> ' + SCANS[c] + '</button>'
          : manage ? '<label class="wp-muted">הוספת ' + SCANS[c] + ' <input type="file" data-later="' + c + '" accept="image/*,application/pdf"></label>' : '').join('') +
        (manage ? '<button type="button" class="btn-ghost xs" data-ddel style="color:var(--danger)"><i class="bi bi-trash"></i> מחיקה</button>' : '') + '</div></div>';
    }
    function textsHtml() {
      const t = editText || {};
      const list = texts.map(x => '<div class="wp-line" data-text="' + x.id + '"><span class="grow">' + esc(x.title) + ' <span class="wp-muted">(' + (x.word_count || 0) + ' מילים' + (x.active === false ? ', כבוי' : '') + ')</span></span>' +
        (canText(x) ? '<button type="button" class="btn-ghost xs" data-xedit>עריכה</button><button type="button" class="btn-ghost xs" data-xact>' + (x.active === false ? 'הפעלה' : 'כיבוי') + '</button>' : '') + '</div>').join('');
      return '<details class="wp-card"' + (editText || !active().length ? ' open' : '') + '><summary>טקסטים להכתבה ולהעתקה (' + texts.length + ')</summary>' + list +
        (ctx.canWrite ? '<div class="wp-line" style="margin-top:8px"><input class="inp grow" data-x="title" placeholder="כותרת הטקסט" value="' + esc(t.title || '') + '"></div>' +
          '<div class="wp-line"><textarea class="inp" rows="4" data-x="body" placeholder="הטקסט">' + esc(t.body || '') + '</textarea></div>' +
          '<div class="wp-line"><button type="button" class="btn-ghost sm" data-xsave>' + (t.id ? 'שמירת השינוי' : 'הוספת טקסט') + '</button></div>' : '') + '</details>';
    }
    function draw() {
      el.innerHTML = '<div class="wp">' + (ctx.canWrite ? formHtml() + textsHtml() : '') +
        '<h4>בדיקות קודמות (' + mine.length + ')</h4>' + (mine.map(cardHtml).join('') || '<div class="wp-muted">עדיין אין בדיקות</div>') + '</div>';
    }
    const again = async () => { await dict(el, ctx); if (ctx.changed) ctx.changed(); };
    const swDraw = () => { const b = el.querySelector('[data-swbox]'); if (b) b.innerHTML = swHtml(); };

    clearInterval(ctx.state.timer);
    ctx.state.timer = setInterval(() => {
      if (!el.isConnected) { clearInterval(ctx.state.timer); return; }
      const t = el.querySelector('[data-time]'); if (t && d.sw && d.sw.end == null) t.textContent = C().fmtMs(C().swRead(d.sw, Date.now()).net_ms);
    }, 500);

    el.oninput = e => {
      const k = e.target.dataset.k; if (!k) return;
      d[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; lsSave(sid, d);
    };
    el.onchange = async e => {
      const col = e.target.dataset.later;
      if (!col) return el.oninput(e);
      const f = e.target.files[0]; if (!f || !ctx.canWrite) return;
      if (scanError(f)) { toast(scanError(f), 'err'); return; }
      const id = Number(e.target.closest('[data-dict]').dataset.dict);
      if (await saveWithScans(sid, [[col, f]], {}, id)) { toast('הקובץ נשמר'); await again(); }
    };
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const card = b.closest('[data-dict]');
      const row = card && mine.find(x => String(x.id) === card.dataset.dict);
      if (b.dataset.view) {
        b.disabled = true;
        try { await showScan(row[b.dataset.view], SCANS[b.dataset.view]); }
        catch (err) { toast('אי אפשר לפתוח את הקובץ: ' + (err && err.message || err), 'err'); }
        b.disabled = false;
        return;
      }
      if (!ctx.canWrite) return;
      if (b.dataset.sw) {
        const act = b.dataset.sw;
        if (act === 'start') d.sw = C().swStart(Date.now());
        else if (act === 'reset') { if (!await window.UI.confirm('לאפס את המדידה?')) return; delete d.sw; }
        else d.sw = C().swAct(d.sw, act, Date.now());
        lsSave(sid, d); swDraw();
      } else if (b.dataset.print) {
        const t = textOf(d.textId);
        if (b.dataset.print === 'text' && !t) { toast('בחר טקסט קודם', 'err'); return; }
        print(sheetHead(t ? t.title : d.kind, window.UI.fullName(ctx.student), day(d.date)) +
          (b.dataset.print === 'text' ? '<div class="wtp-text">' + esc(t.body) + '</div>' : '<div class="wtp-line"></div>'.repeat(20)));
      } else if (b.hasAttribute('data-dsave')) {
        const t = textOf(d.textId);
        if (!t) { toast('בחר טקסט', 'err'); return; }
        if (d.sw && d.sw.end == null && !d.manual) { toast('המדידה עדיין רצה. לחץ "סיים"', 'err'); return; }
        const time = d.manual ? { duration_ms: Math.round((Number(d.min || 0) * 60 + Number(d.sec || 0)) * 1000), excluded_ms: 0, stops: [] } : C().swRead(d.sw, Date.now());
        if (!(time.duration_ms - time.excluded_ms > 0)) { toast('אין זמן מדידה', 'err'); return; }
        const words = Number(d.words);
        if (d.words == null || d.words === '' || !Number.isInteger(words) || words < 0) { toast('נא להזין כמה מילים נכתבו', 'err'); return; }
        const files = Object.keys(SCANS).map(c => [c, ((el.querySelector('[data-file="' + c + '"]') || {}).files || [])[0]]).filter(x => x[1]);
        const bad = files.map(x => scanError(x[1])).find(Boolean);
        if (bad) { toast(bad, 'err'); return; }
        b.disabled = true;
        const saved = await saveWithScans(sid, files, { student_id: Number(sid), text_id: t.id, date: d.date || todayStr(), kind: d.kind,
          duration_ms: time.duration_ms, excluded_ms: time.excluded_ms, stops: time.stops, text_words: t.word_count || C().wordCount(t.body),
          words_written: words, note: String(d.note || '').trim() || null });
        b.disabled = false;
        if (saved) { lsSave(sid, { textId: d.textId, kind: d.kind }); toast('הבדיקה נשמרה'); await again(); }
      } else if (b.hasAttribute('data-ddel')) { if (await softDelete('writing_dictations', row.id)) await again(); }
      else if (b.hasAttribute('data-xsave')) {
        const title = val(el, '[data-x="title"]'), body = val(el, '[data-x="body"]');
        if (!title || !body) { toast('חובה כותרת וטקסט', 'err'); return; }
        const r = { title, body, word_count: C().wordCount(body) };
        const ok = await write('writing_texts', editText ? r : Object.assign({ active: true }, r), editText ? editText.id : undefined);
        if (ok) { d.textId = String(ok.id); lsSave(sid, d); toast('הטקסט נשמר'); await again(); }
      } else if (b.hasAttribute('data-xedit') || b.hasAttribute('data-xact')) {
        const x = texts.find(y => String(y.id) === b.closest('[data-text]').dataset.text);
        if (b.hasAttribute('data-xedit')) { editText = x; draw(); }
        else if (await write('writing_texts', { active: x.active === false }, x.id)) await again();
      }
    };
    draw();
  }

  // ── ארבעת השלבים בראש התלמיד ──
  const STAGES = [['map', 'מיפוי', 'map'], ['plan', 'תוכנית אישית', 'plan'], ['act', 'התערבות ופעילות', 'tasks'], ['eval', 'מדד והערכה', 'eval']];
  async function stageBar(el, ctx) {
    injectCss();
    const sid = ctx.student.id;
    const [plans, tasksRows] = await Promise.all([window.store.byStudent('writing_plans', sid), window.store.byStudent('writing_tasks', sid)]);
    const s = C().stages({ rows: ctx.rows, plans, tasks: tasksRows });
    el.innerHTML = STAGES.map((x, i) => '<button type="button" class="wp-stage' + (s[x[0]] ? ' done' : '') + '" data-tab="' + x[2] + '" data-stage="' + x[0] + '" aria-label="' + x[1] + (s[x[0]] ? ': נעשה' : ': עוד לא') + '">' +
      '<i class="bi ' + (s[x[0]] ? 'bi-check-circle-fill' : 'bi-circle') + '"></i> ' + (i + 1) + '. ' + x[1] + '</button>').join('');
  }

  // ── מדד והערכה ──
  const TREND = { up: 'השתפר', same: 'יציב', down: 'ירד', chg: 'השתנה' };
  function speedSvg(series) {
    const max = Math.max(1, ...series.flatMap(s => s.points.map(p => p.wpm)));
    const colors = { 'הכתבה': '#2b7c98', 'העתקה': '#d68910' };
    return series.map(s => {
      const n = s.points.length, x = i => n === 1 ? 160 : 20 + i * (280 / (n - 1)), y = v => 110 - (v / max) * 90;
      return '<div class="wp-card"><b>' + s.kind + '</b> <span class="wp-muted">מילים בדקה</span><svg class="wp-svg" viewBox="0 0 320 125" role="img" aria-label="מגמת מהירות: ' + s.kind + '" direction="ltr">' +
        '<line x1="10" y1="110" x2="310" y2="110" stroke="#999"/>' +
        (n > 1 ? '<polyline fill="none" stroke="' + colors[s.kind] + '" stroke-width="2.5" points="' + s.points.map((p, i) => x(i) + ',' + y(p.wpm)).join(' ') + '"/>' : '') +
        s.points.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(p.wpm) + '" r="4" fill="' + colors[s.kind] + '"><title>' + day(p.date) + ': ' + p.wpm + '</title></circle>' +
          '<text x="' + x(i) + '" y="' + (y(p.wpm) - 8) + '" font-size="10" text-anchor="middle" fill="currentColor">' + p.wpm + '</text>').join('') +
        '</svg><div class="wp-muted">מ-' + day(s.points[0].date) + ' עד ' + day(s.points[n - 1].date) + ' · ' + n + ' בדיקות</div></div>';
    }).join('');
  }
  const flTable = items => '<div class="wt-tw"><table><thead><tr><th>מדד</th><th>מיפוי ראשון</th><th>מיפוי אחרון</th><th>שינוי</th></tr></thead><tbody>' +
    items.map(i => '<tr data-metric="' + i.id + '"><td>' + esc(i.name) + '</td><td class="' + (i.first.tone || '') + '">' + esc(i.first.text) + ' <span class="wp-muted">' + day(i.first.date) + '</span></td>' +
      '<td class="' + (i.last.tone || '') + '">' + esc(i.last.text) + ' <span class="wp-muted">' + day(i.last.date) + '</span></td><td>' + (i.trend ? TREND[i.trend] : 'מיפוי אחד') + '</td></tr>').join('') + '</tbody></table></div>';
  const countsText = c => Object.keys(C().TASK_STATUS).map(k => C().TASK_STATUS[k] + ': ' + c[k]).join(' · ');

  async function evaluate(el, ctx) {
    const sid = ctx.student.id;
    const [plans, rows, all, acts] = await Promise.all([window.store.byStudent('writing_plans', sid), window.store.byStudent('writing_tasks', sid), window.store.byStudent('writing_dictations', sid), window.store.list('writing_activities')]);
    const notebook = list => { const n = C().notebookCounts(list, acts); return n.total ? 'משימות סדר המחברת: בוצעו ' + n.done + ' מתוך ' + n.total : 'אין משימות סדר המחברת'; };
    const items = C().firstLast(ctx.metrics, ctx.rows);
    const series = C().speedSeries(all);
    const goals = ((C().latestPlan(plans) || {}).goals) || [];
    const achieved = goals.filter(g => g.status === 'achieved');
    const table = items.length ? flTable(items) : '<div class="wp-muted">עדיין אין מיפוי</div>';
    const goalsHtml = '<div>' + achieved.length + ' מתוך ' + goals.length + ' מטרות הושגו</div>' + (achieved.length ? '<ul style="margin:4px 18px">' + achieved.map(g => goalLine(ctx, g)).join('') + '</ul>' : '');
    el.innerHTML = '<div class="wp"><div class="wp-line"><button type="button" class="btn-ghost sm" data-summary><i class="bi bi-printer"></i> דף מסכם להדפסה</button></div>' +
      '<h4>מיפוי ראשון מול אחרון</h4>' + table +
      '<h4>מהירות כתיבה לאורך זמן</h4>' + (series.length ? speedSvg(series) : '<div class="wp-muted">עדיין אין בדיקות מהירות</div>') +
      '<h4>משימות לפי מצב</h4><div data-counts>' + countsText(C().taskCounts(rows)) + '</div><div data-notebook>' + notebook(rows) + '</div>' +
      '<h4>מטרות שהושגו</h4>' + goalsHtml + '</div>';
    el.oninput = el.onchange = null;
    el.onclick = e => {
      if (!e.target.closest('[data-summary]')) return;
      const t = C().printableTasks(rows, window.currentUser);
      print(sheetHead('סיכום מעקב כתיבה', window.UI.fullName(ctx.student), day(todayStr())) +
        '<h3>מיפוי ראשון מול אחרון</h3>' + table +
        '<h3>מהירות כתיבה</h3>' + (series.length ? series.map(s => '<div><b>' + s.kind + ':</b> ' + s.points.map(p => day(p.date) + ' – ' + p.wpm).join(' · ') + ' (מילים בדקה)</div>').join('') : '<div>אין בדיקות</div>') +
        '<h3>משימות</h3><div>' + countsText(t.counts) + '</div><div>' + notebook(t.list) + '</div>' +
        (t.list.length ? '<ul>' + t.list.map(x => '<li>' + day(x.due_date) + ' · ' + esc(x.title) + ' · ' + C().TASK_STATUS[x.status] + '</li>').join('') + '</ul>' : '') +
        (t.privateCount ? '<div>משימות פרטיות: ' + t.privateCount + ' (לא מפורטות)</div>' : '') +
        '<h3>מטרות</h3>' + (goals.length ? '<ul>' + goals.map(g => goalLine(ctx, g)).join('') + '</ul>' : '<div>לא נקבעו מטרות</div>'));
    };
  }

  // ── מה עוד לא נשמר ──
  // תוכנית אישית: הטיוטה נשארת בזיכרון בין תלמידים ולשוניות, ואובדת רק ביציאה מהמסך.
  const planDirty = state => Object.keys(state.plan || {}).some(sid => JSON.stringify(state.plan[sid]) !== state.planBase[sid]);
  // שאר הטפסים קיימים רק בדף: משווים כל שדה לערך שאיתו צויר. לא נספרים שדות התוכנית, ושדות ההכתבה
  // ([data-k], נשמרים במחשב תוך כדי הקלדה) וקובץ שנשמר מיד עם הבחירה ([data-later]).
  const fieldsDirty = el => !!el && [...el.querySelectorAll('input,textarea,select')].some(f => {
    if (f.matches('[data-k],[data-p],[data-i] [data-f],[data-later]')) return false;
    if (f.type === 'checkbox') return f.checked !== f.defaultChecked;
    if (f.tagName === 'SELECT') return f.selectedIndex !== Math.max(0, [...f.options].findIndex(o => o.defaultSelected));
    return f.type === 'file' ? !!f.files.length : f.value !== f.defaultValue;
  });

  const TABS = [{ k: 'map', t: 'מיפוי', i: 'bi-clipboard-check' }, { k: 'plan', t: 'תוכנית אישית', i: 'bi-bullseye' }, { k: 'tasks', t: 'יומן פעילות', i: 'bi-journal-check' }, { k: 'dict', t: 'הכתבה', i: 'bi-stopwatch' }, { k: 'eval', t: 'מדד והערכה', i: 'bi-graph-up' }];
  const RENDER = { plan, tasks, dict, eval: evaluate };
  async function render(tab, el, ctx) {
    injectCss();
    el.innerHTML = '<div class="wp wp-muted">טוען…</div>';
    try { await RENDER[tab](el, ctx); }
    catch (e) { el.innerHTML = '<div class="wt-empty"><i class="bi bi-exclamation-triangle"></i>טעינת הלשונית נכשלה: ' + esc(e && e.message || e) + '</div>'; console.error(e); }
  }

  window.cv3WriteTabs = { TABS, planDirty, fieldsDirty, render, today, stageBar, util: { esc, val, day, write, toast, todayStr, injectCss } };
})();
