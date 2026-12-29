// writing-contests.js — מעקב כתיבה: "תחרויות וחידות" ותצוגה למסך בית המדרש.
// משתמש בעזרים של writing-tabs.js (cv3WriteTabs.util), ונטען יחד איתו (ראו app.js).
(function () {
  'use strict';
  const C = () => window.cv3WriteCore;
  const U = () => window.cv3WriteTabs.util;

  // ── תצוגה מלאה: בלי שמות תלמידים, והתשובה נכנסת לדף רק אחרי לחיצה נפרדת ──
  function show(contest) {
    close();
    const el = document.createElement('div'); el.id = 'wtShow'; el.setAttribute('role', 'dialog');
    document.body.appendChild(el); document.body.classList.add('wt-showing');
    const draw = withAnswer => { el.innerHTML = C().showHtml(contest, withAnswer); };
    el.onclick = e => {
      if (e.target.closest('[data-show-close]')) close();
      else if (e.target.closest('[data-show-answer]')) draw(true);
    };
    document.addEventListener('keydown', onKey);
    draw(false);
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }
  const onKey = e => { if (e.key === 'Escape') close(); };
  function close() {
    const el = document.getElementById('wtShow'); if (!el) return;
    if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {});
    el.remove(); document.body.classList.remove('wt-showing');
    document.removeEventListener('keydown', onKey);
  }

  async function render(el, ctx) {
    const { esc, val, day, write, toast, todayStr, injectCss } = U();
    injectCss();
    const [contests, entries] = await Promise.all([window.store.list('writing_contests'), window.store.list('writing_contest_entries')]);
    contests.sort(C().byCreated);
    const byId = new Map(ctx.students.map(s => [String(s.id), s]));
    const canEdit = c => ctx.canWrite && (C().canManage(c, window.currentUser) || window.cv3WriteTrack.canEditMetrics(window.currentUser));
    const students = ctx.students.slice().sort((a, b) => window.UI.fullName(a).localeCompare(window.UI.fullName(b), 'he'));
    let edit = null;

    function form() {
      const c = edit || {};
      return '<div class="wp-card" data-cform><div class="wp-line"><b>' + (c.id ? 'עריכה' : 'תחרות או חידה חדשה') + '</b></div>' +
        '<div class="wp-line"><input class="inp grow" data-f="title" placeholder="כותרת" value="' + esc(c.title || '') + '">' +
        '<select class="inp" data-f="kind">' + C().CONTEST_KINDS.map(k => '<option' + (c.kind === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></div>' +
        '<div class="wp-line"><textarea class="inp" rows="3" data-f="body" placeholder="החידה או תנאי התחרות">' + esc(c.body || '') + '</textarea></div>' +
        '<div class="wp-line"><textarea class="inp" rows="2" data-f="answer" placeholder="התשובה (רשות, לא מוצגת על המסך בלי לחיצה)">' + esc(c.answer || '') + '</textarea></div>' +
        '<div class="wp-line"><label>מתאריך <input type="date" class="inp" data-f="starts_on" value="' + esc(c.starts_on || todayStr()) + '"></label>' +
        '<label>עד תאריך <input type="date" class="inp" data-f="ends_on" value="' + esc(c.ends_on || '') + '"></label>' +
        '<label><input type="checkbox" data-f="active"' + (c.active === false ? '' : ' checked') + '> פעילה</label></div>' +
        '<div class="wp-line"><button type="button" class="btn-primary sm" data-csave>שמירה</button>' + (c.id ? '<button type="button" class="btn-ghost sm" data-ccancel>ביטול</button>' : '') + '</div></div>';
    }
    function card(c) {
      const list = entries.filter(x => String(x.contest_id) === String(c.id) && byId.has(String(x.student_id)));
      const rows = list.map(x => '<div class="wp-line" data-entry="' + x.id + '"><span class="grow">' + (x.is_winner ? '<i class="bi bi-trophy-fill" title="זוכה"></i> ' : '') +
        esc(window.UI.fullName(byId.get(String(x.student_id)))) + (x.score != null && x.score !== '' ? ' · ניקוד ' + esc(x.score) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</span>' +
        (ctx.canWrite && C().canManage(x, window.currentUser) ? '<button type="button" class="btn-ghost xs" data-erm>הסרה</button>' : '') + '</div>').join('');
      const reg = !ctx.canWrite ? '' : '<div class="wp-line" data-reg><select class="inp grow" data-r="student_id"><option value="">בחר תלמיד…</option>' +
        students.map(s => '<option value="' + s.id + '">' + esc(window.UI.fullName(s)) + '</option>').join('') + '</select>' +
        '<input type="number" class="inp wp-num" data-r="score" placeholder="ניקוד"><input class="inp grow" data-r="note" placeholder="הערה">' +
        '<label><input type="checkbox" data-r="is_winner"> זוכה</label><button type="button" class="btn-ghost sm" data-esave>רישום</button></div>';
      return '<div class="wp-card" data-contest="' + c.id + '"><div class="wp-line"><b class="grow">' + esc(c.title) + '</b><span class="wt-chip">' + esc(c.kind) + '</span>' +
        (c.active === false ? '<span class="wt-chip">לא פעילה</span>' : '') + '</div>' +
        '<div class="wp-muted">' + day(c.starts_on) + (c.ends_on ? ' עד ' + day(c.ends_on) : '') + '</div><div style="white-space:pre-wrap">' + esc(c.body || '') + '</div>' +
        '<div class="wp-line" style="margin-top:7px"><button type="button" class="btn-ghost sm" data-cshow><i class="bi bi-display"></i> הצגה על המסך</button>' +
        (canEdit(c) ? '<button type="button" class="btn-ghost xs" data-cedit><i class="bi bi-pencil"></i> עריכה</button>' : '') + '</div>' +
        '<details' + (list.length ? ' open' : '') + '><summary>משתתפים (' + list.length + ')</summary>' + rows + reg + '</details></div>';
    }
    function draw() {
      el.innerHTML = '<div class="wp">' + (ctx.canWrite ? form() : '') + (contests.map(card).join('') || '<div class="wp-muted">עדיין אין תחרויות או חידות</div>') + '</div>';
    }
    const again = () => render(el, ctx);
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const box = b.closest('[data-contest]');
      const c = box && contests.find(x => String(x.id) === box.dataset.contest);
      if (b.hasAttribute('data-cshow')) { show(c); return; }
      if (!ctx.canWrite) return;
      if (b.hasAttribute('data-cedit')) { edit = c; draw(); el.scrollIntoView({ block: 'start' }); }
      else if (b.hasAttribute('data-ccancel')) { edit = null; draw(); }
      else if (b.hasAttribute('data-csave')) {
        const f = k => val(el, '[data-cform] [data-f="' + k + '"]');
        if (!f('title') || !f('body')) { toast('חובה כותרת ותוכן', 'err'); return; }
        const row = { title: f('title'), kind: f('kind'), body: f('body'), answer: f('answer') || null, starts_on: f('starts_on') || null,
          ends_on: f('ends_on') || null, active: el.querySelector('[data-cform] [data-f="active"]').checked };
        if (row.starts_on && row.ends_on && row.ends_on < row.starts_on) { toast('תאריך הסיום לפני תאריך ההתחלה', 'err'); return; }
        b.disabled = true;
        const ok = await write('writing_contests', row, edit ? edit.id : null);
        b.disabled = false;
        if (ok) { toast('נשמר'); await again(); }
      } else if (b.hasAttribute('data-esave')) {
        const f = k => box.querySelector('[data-r="' + k + '"]');
        const sid = Number(f('student_id').value);
        if (!sid) { toast('בחר תלמיד', 'err'); return; }
        const old = entries.find(x => String(x.contest_id) === String(c.id) && Number(x.student_id) === sid);
        const row = { score: f('score').value === '' ? null : Number(f('score').value), note: f('note').value.trim() || null, is_winner: f('is_winner').checked };
        b.disabled = true;
        // רישום חוזר של אותו תלמיד מעדכן את הרישום הקיים (ייחודי לפי תחרות ותלמיד)
        const ok = await write('writing_contest_entries', old ? row : Object.assign({ contest_id: c.id, student_id: sid }, row), old ? old.id : null);
        b.disabled = false;
        if (ok) { toast('הרישום נשמר'); await again(); }
      } else if (b.hasAttribute('data-erm')) {
        if (!await window.UI.confirm('להסיר את הרישום?')) return;
        const r = await window.store.remove('writing_contest_entries', Number(b.closest('[data-entry]').dataset.entry));
        if (!r || !r.ok) toast('ההסרה נכשלה: ' + ((r && r.error) || ''), 'err');
        await again();
      }
    };
    draw();
  }

  window.cv3WriteContests = { render, show, close };
})();
