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

  const TABS = [{ k: 'map', t: 'מיפוי', i: 'bi-clipboard-check' }, { k: 'plan', t: 'תוכנית אישית', i: 'bi-bullseye' }];
  const RENDER = { plan };
  async function render(tab, el, ctx) {
    injectCss();
    el.innerHTML = '<div class="wp wp-muted">טוען…</div>';
    try { await RENDER[tab](el, ctx); }
    catch (e) { el.innerHTML = '<div class="wt-empty"><i class="bi bi-exclamation-triangle"></i>טעינת הלשונית נכשלה: ' + esc(e && e.message || e) + '</div>'; console.error(e); }
  }

  window.cv3WriteTabs = { TABS, render };
})();
