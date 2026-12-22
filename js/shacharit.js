// shacharit.js — "הגעה לתפילת שחרית": מעקב שבועי לפי פרשה (2026-12-22, בקשת יוסף).
//
// מחליף את דפי הסימון שהרבנים מילאו ביד: טבלה של תלמיד מול ימי השבוע, ולמטה סיכום
// שבועי שנכתב בכתב יד. כאן:
//   • טבלה: תלמיד מול פרשה — בכל תא הסיכום השבועי, ובסוף סה"כ ואחוז.
//   • לחיצה על תא פותחת את הסימנים היומיים של אותו שבוע.
//   • summary_written (הסיכום בכתב) הוא הערך הקובע. count_ok = ספירת ה-✓ מהסימנים,
//     נשמרת רק להשוואה: תא שבו השניים שונים מסומן בצהוב עם "הספירה: X".
//   • אחוז = סה"כ חלקי סכום המקסימום של השבועות שיש לתלמיד בהם שורה.
//
// נתונים: shacharit_weeks (שבועות) + shacharit_marks (שורה לתלמיד לשבוע). ראה
// supabase/migration_shacharit.sql. ההרשאות נאכפות ב-RLS; כאן רק UX.
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nm = s => (window.UI && window.UI.fullName) ? window.UI.fullName(s) : (s && s.name) || '';
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];
  // הצעות לסימון יומי. הרשימה פתוחה: מותר גם ערך חופשי (כמו בדפים המקוריים).
  const SUGGEST = ['✓', 'ק', 'ק+', 'ה', 'ה+', 'ש', 'ז', 'סולק', 'חולה', 'לא ברור'];

  const countOk = marks => (marks || []).filter(m => String(m).trim() === '✓').length;
  const pct = (sum, max) => max > 0 ? Math.round(sum / max * 100) : null;

  function canWriteRole() {
    const u = window.currentUser;
    if (!u) return false;
    if (document.body.classList.contains('mode-readonly')) return false;
    return u.role === 'מנהל' || u.role === 'מחנך' || u.role === 'מלמד';
  }

  async function render(page) {
    const [students, classes, weeksRaw, marksRaw] = await Promise.all([
      window.cv3Students ? window.cv3Students.getStudents() : window.store.list('students'),
      window.store.list('classes'),
      window.store.list('shacharit_weeks'),
      window.store.list('shacharit_marks'),
    ]);
    let weeks = (weeksRaw || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const byKey = {};                                   // student_id|week_id → שורה
    (marksRaw || []).forEach(r => { byKey[r.student_id + '|' + r.week_id] = r; });
    const clsName = s => { const c = classes.find(x => x.id == s.class_id); return c ? c.name : 'ללא שיעור'; };
    const clsOrder = new Map();
    classes.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'he')).forEach((c, i) => clsOrder.set(c.name, i));

    page.innerHTML =
      '<div class="page-head"><button class="back" onclick="showPage(\'home\')">→ חזרה לתפריט</button>' +
      '<h2>הגעה לתפילת שחרית</h2>' +
      '<div class="head-actions">' +
        (canWriteRole() ? '<button class="btn-primary sm" id="shcAdd"><i class="bi bi-plus-lg"></i> הוספת שבוע</button>' : '') +
      '</div></div>' +
      '<div class="toolbar entry-ui">' +
        '<select class="inp mb0" id="shcCls"><option value="">כל השיעורים</option>' +
          classes.filter(c => students.some(s => s.class_id == c.id))
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'))
            .map(c => '<option value="' + c.id + '">' + esc(c.name) + '</option>').join('') + '</select>' +
      '</div>' +
      '<div class="count-line" id="shcSum"></div>' +
      '<div id="shcWrap" class="table-wrap entry-ui"></div>';
    style();

    const rowsOf = s => weeks.map(w => byKey[s.id + '|' + w.id]).filter(Boolean);
    // סכומים לתלמיד: רק שבועות שיש בהם שורה עם סיכום בכתב
    const totals = s => {
      let sum = 0, max = 0;
      weeks.forEach(w => {
        const r = byKey[s.id + '|' + w.id];
        if (r && r.summary_written != null) { sum += r.summary_written; max += w.max_days; }
      });
      return { sum, max, pct: pct(sum, max) };
    };
    const pctChip = p => p == null ? '<span style="color:var(--muted)">—</span>'
      : '<span class="chip ' + (p >= 85 ? 'ok' : 'off') + '">' + p + '%</span>';

    function draw() {
      const cid = page.querySelector('#shcCls').value;
      const list = students.filter(s => !cid || String(s.class_id) === cid)
        .sort((a, b) => (clsOrder.get(clsName(a)) - clsOrder.get(clsName(b))) ||
          String(a.family || '').localeCompare(String(b.family || ''), 'he') ||
          String(a.name || '').localeCompare(String(b.name || ''), 'he'));
      const colSpan = 3 + weeks.length;
      let body = '', n = 0, lastCls = null;
      const clsGroups = {};
      list.forEach(s => { (clsGroups[clsName(s)] = clsGroups[clsName(s)] || []).push(s); });
      list.forEach(s => {
        const cn = clsName(s);
        if (!cid && cn !== lastCls) {
          const g = clsGroups[cn];
          let gs = 0, gm = 0;
          g.forEach(x => { const t = totals(x); gs += t.sum; gm += t.max; });
          body += '<tr class="shc-grp"><td colspan="' + colSpan + '"><strong>' + esc(cn) + '</strong>' +
            ' <span class="tl-note">· ' + g.length + ' תלמידים' + (gm ? ' · ממוצע הכיתה ' + pct(gs, gm) + '%' : '') + '</span></td></tr>';
          lastCls = cn;
        }
        n++;
        const t = totals(s);
        body += '<tr><td class="idx">' + n + '</td><td class="shc-name">' + esc(nm(s)) + '</td>' +
          weeks.map(w => {
            const r = byKey[s.id + '|' + w.id];
            if (!r) return '<td class="shc-c shc-empty" data-s="' + s.id + '" data-w="' + w.id + '">·</td>';
            const diff = r.summary_written != null && r.count_ok != null && r.summary_written !== r.count_ok;
            return '<td class="shc-c' + (diff ? ' shc-diff' : '') + '" data-s="' + s.id + '" data-w="' + w.id + '"' +
              (diff ? ' title="הספירה: ' + r.count_ok + '"' : '') + '>' +
              (r.summary_written == null ? '—' : r.summary_written) +
              (diff ? '<span class="shc-hint">הספירה: ' + r.count_ok + '</span>' : '') + '</td>';
          }).join('') +
          '<td class="shc-tot">' + (t.max ? t.sum : '—') + '</td><td class="shc-pct">' + pctChip(t.pct) + '</td></tr>';
      });
      page.querySelector('#shcWrap').innerHTML = weeks.length
        ? '<table class="tbl shc-tbl"><thead><tr><th style="width:40px">#</th><th class="shc-name">תלמיד</th>' +
          weeks.map(w => '<th class="shc-c">' + esc(w.parasha) +
            '<div class="tl-note" style="font-size:.7rem;font-weight:400">' + esc(w.dates || '') + ' · מתוך ' + w.max_days + '</div></th>').join('') +
          '<th class="shc-tot">סה״כ</th><th class="shc-pct">אחוז</th></tr></thead><tbody>' + body + '</tbody></table>'
        : '<div class="empty-state" style="padding:24px"><i class="bi bi-sunrise"></i><div>עדיין אין שבועות. אפשר להוסיף שבוע חדש.</div></div>';
      page.querySelector('#shcSum').textContent = weeks.length + ' שבועות · ' + list.length + ' תלמידים' +
        ' · לחיצה על מספר פותחת את הסימנים היומיים';
      page.querySelectorAll('td.shc-c[data-s]').forEach(td => td.addEventListener('click', () =>
        openCell(students.find(x => String(x.id) === td.dataset.s), weeks.find(x => String(x.id) === td.dataset.w))));
    }

    // ── חלון הסימנים היומיים של תא ─────────────────────────────────────────
    function openCell(s, w) {
      if (!s || !w) return;
      const cur = byKey[s.id + '|' + w.id];
      const days = (Array.isArray(w.days) && w.days.length) ? w.days : DAYS;
      const marks = days.map((_, i) => (cur && cur.marks && cur.marks[i] != null) ? cur.marks[i] : '');
      const edit = canWriteRole();
      const dl = '<datalist id="shcSug">' + SUGGEST.map(x => '<option value="' + esc(x) + '">').join('') + '</datalist>';
      const grid = days.map((d, i) =>
        '<label class="shc-day"><span>' + esc(d) + '</span>' +
        (edit ? '<input class="inp mb0 shc-mk" list="shcSug" data-i="' + i + '" value="' + esc(marks[i]) + '" maxlength="30">'
              : '<b>' + (esc(marks[i]) || '—') + '</b>') + '</label>').join('');
      const sumVal = cur && cur.summary_written != null ? cur.summary_written : '';
      const body = '<div class="tl-note" style="margin-bottom:8px">' + esc(w.parasha) + (w.dates ? ' · ' + esc(w.dates) : '') + ' · מתוך ' + w.max_days + '</div>' +
        (edit ? dl : '') + '<div class="shc-days">' + grid + '</div>' +
        '<div class="shc-sumrow"><label>סיכום שבועי בכתב ' +
          (edit ? '<input class="inp mb0" type="number" min="0" max="7" id="shcSumIn" style="width:80px;text-align:center" value="' + esc(sumVal) + '">'
                : '<b>' + (sumVal === '' ? '—' : sumVal) + '</b>') + '</label>' +
          '<span class="tl-note" id="shcCnt">הספירה מהסימנים: ' + countOk(marks) + '</span></div>' +
        (edit ? '<div class="tl-note" style="margin-top:6px">הסיכום בכתב הוא הערך שנספר. הספירה מוצגת להשוואה בלבד.</div>' : '');
      const m = window.UI.modal({
        title: esc(nm(s)), bodyHTML: body,
        onSave: edit ? async card => {
          const mk = days.map((_, i) => (card.querySelector('.shc-mk[data-i="' + i + '"]').value || '').trim());
          const raw = card.querySelector('#shcSumIn').value.trim();
          const summary = raw === '' ? null : Number(raw);
          if (summary != null && (!isFinite(summary) || summary < 0 || summary > 7 || summary % 1)) {
            window.UI.toast('הסיכום חייב להיות מספר שלם בין 0 ל-7', 'err'); return false;
          }
          const row = { marks: mk, summary_written: summary, count_ok: countOk(mk) };
          const r = cur ? await window.store.update('shacharit_marks', cur.id, row)
                        : await window.store.add('shacharit_marks', Object.assign({ week_id: w.id, student_id: s.id }, row));
          const saved = cur ? (r && r.data && r.data[0]) : (r && r.data && r.data[0]);
          // בלי שורה חוזרת מהשרת ה-RLS חסם בשקט (מצב שבו אין הרשאה): לא מציגים הצלחה.
          if (!r || r.ok === false || !saved) { window.UI.toast('השמירה נכשלה או שאין הרשאה', 'err'); return false; }
          byKey[s.id + '|' + w.id] = saved;
          window.UI.toast('נשמר');
          draw();
        } : null,
      });
      if (edit) {
        const upd = () => {
          const mk = [...m.el.querySelectorAll('.shc-mk')].map(i => i.value);
          m.el.querySelector('#shcCnt').textContent = 'הספירה מהסימנים: ' + countOk(mk);
        };
        m.el.querySelectorAll('.shc-mk').forEach(i => i.addEventListener('input', upd));
        // שורה חדשה: מציעים את הספירה כסיכום, אבל אפשר לשנות (הסיכום בכתב הוא הקובע)
        if (!cur) m.el.querySelectorAll('.shc-mk').forEach(i => i.addEventListener('change', () => {
          const inp = m.el.querySelector('#shcSumIn');
          if (inp && !inp.dataset.touched) inp.value = countOk([...m.el.querySelectorAll('.shc-mk')].map(x => x.value));
        }));
        const si = m.el.querySelector('#shcSumIn'); if (si) si.addEventListener('input', () => { si.dataset.touched = '1'; });
      }
    }

    // ── הוספת שבוע ─────────────────────────────────────────────────────────
    const addBtn = page.querySelector('#shcAdd');
    if (addBtn) addBtn.addEventListener('click', () => {
      window.UI.modal({
        title: 'הוספת שבוע',
        bodyHTML: '<div class="shc-form"><label>פרשה<input class="inp" id="shcNewP" placeholder="למשל: שמות"></label>' +
          '<label>תאריכים<input class="inp" id="shcNewD" placeholder="למשל: ג-ח טבת"></label>' +
          '<label>מקסימום ימים בשבוע זה<input class="inp" id="shcNewM" type="number" min="1" max="6" value="6"></label></div>',
        saveLabel: 'הוספה',
        onSave: async card => {
          const parasha = card.querySelector('#shcNewP').value.trim();
          const max = Number(card.querySelector('#shcNewM').value);
          if (!parasha) { window.UI.toast('צריך לכתוב שם פרשה', 'err'); return false; }
          if (!(max >= 1 && max <= 6)) { window.UI.toast('המקסימום חייב להיות בין 1 ל-6', 'err'); return false; }
          const next = weeks.reduce((a, w) => Math.max(a, w.sort_order), 0) + 1;
          const r = await window.store.add('shacharit_weeks', {
            sort_order: next, parasha, dates: card.querySelector('#shcNewD').value.trim(), days: DAYS, max_days: max });
          if (!r || r.ok === false || !(r.data && r.data[0])) { window.UI.toast('ההוספה נכשלה: ' + ((r && r.error) || 'אין הרשאה'), 'err'); return false; }
          weeks.push(r.data[0]);
          window.UI.toast('השבוע נוסף. לחיצה על תא בעמודה שלו מאפשרת להזין סימנים');
          draw();
        },
      });
    });
    // מזכירים: בשבוע חדש אין עדיין שורות, ולכן כל תא מציג "·" וניתן ללחיצה
    page.querySelector('#shcCls').addEventListener('change', draw);
    draw();
  }

  function style() {
    if (document.getElementById('shcStyle')) return;
    const s = document.createElement('style'); s.id = 'shcStyle';
    s.textContent =
      '.shc-tbl th.shc-c,.shc-tbl td.shc-c{text-align:center;min-width:72px}' +
      '.shc-tbl td.shc-c{cursor:pointer;font-weight:600}' +
      '.shc-tbl td.shc-c:hover{background:color-mix(in srgb,var(--accent) 12%,transparent)}' +
      '.shc-tbl td.shc-empty{color:var(--muted);font-weight:400}' +
      '.shc-tbl td.shc-diff{background:#fff6d6}' +
      'body.dark .shc-tbl td.shc-diff{background:#4a4220}' +
      '.shc-hint{display:block;font-size:.62rem;font-weight:400;color:var(--muted);line-height:1.1}' +
      '.shc-tbl td.shc-name{white-space:nowrap;position:sticky;right:0;background:var(--card);z-index:1}' +
      '.shc-tbl th.shc-name{position:sticky;right:0;z-index:2}' +
      '.shc-tbl .shc-tot,.shc-tbl .shc-pct{text-align:center;font-weight:700;white-space:nowrap}' +
      '.shc-tbl tr.shc-grp td{background:var(--bg);padding:7px 14px}' +
      '.shc-days{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}' +
      '.shc-day{display:flex;flex-direction:column;gap:3px;font-size:.8rem}' +
      '.shc-sumrow{display:flex;align-items:center;gap:14px;margin-top:12px;flex-wrap:wrap}' +
      '.shc-form{display:grid;gap:10px}.shc-form label{display:flex;flex-direction:column;gap:3px;font-size:.85rem}' +
      '@media (max-width:600px){.shc-tbl th,.shc-tbl td{padding:8px 8px}.shc-tbl th.shc-c,.shc-tbl td.shc-c{min-width:60px}}';
    document.head.appendChild(s);
  }

  const R = window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  R.shacharit = render;
})();
