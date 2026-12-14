// student-contacts.js — מסך "פרטי תלמידים" (קריאה בלבד).
// טבלה אחת: שם התלמיד, ושם/טלפון/מייל של האב והאם. מוצג רק למי שמורשה למעקב
// ההתנהגות (ההרשאה נבדקת ב-js/auth.js). הנתונים נקראים מטבלת students בזמן
// הטעינה בלבד: לא נשמרים ב-localStorage ולא נכתבים לשום מקום.
// שדות ההורים: העמודות הישירות של students קודמות; אם ריקות — נופלים ל-reg
// (אותה מוסכמה כמו ב-js/students.js ו-js/asifa.js).
(function () {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const trim = v => String(v == null ? '' : v).trim();
  const pick = (...vals) => { for (const v of vals) { const t = trim(v); if (t) return t; } return ''; };
  const telHref = p => 'tel:' + p.replace(/[^\d+]/g, '');

  const STYLE_ID = 'sc-style';
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.sc-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:10px 0}' +
      '.sc-tools input[type=search]{flex:1;min-width:220px;padding:8px 10px;border:1px solid #ccd;border-radius:8px}' +
      '.sc-wrap{overflow-x:auto;background:#fff;border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.08)}' +
      '.sc-table{width:100%;border-collapse:collapse;font-size:14px}' +
      '.sc-table th,.sc-table td{padding:8px 10px;border-bottom:1px solid #eef;text-align:right;vertical-align:top}' +
      '.sc-table th{background:#f4f7fb;position:sticky;top:0;white-space:nowrap}' +
      '.sc-table th.sc-sort{cursor:pointer;user-select:none}' +
      '.sc-table td.sc-grp{border-right:2px solid #dde;background:#fbfcfe}' +
      '.sc-ltr{direction:ltr;unicode-bidi:embed;display:inline-block}' +
      '.sc-muted{color:#889;font-size:12px}' +
      '.sc-empty{padding:18px;text-align:center;color:#667}' +
      '.sc-err{padding:14px;color:#a4161a;background:#fdecec;border-radius:8px}';
    document.head.appendChild(st);
  }

  // מיפוי שורה אחת מתוך students (+ reg). לא מחזיר שום דבר שלא מוצג בטבלה.
  function rowOf(s, classNames) {
    const reg = s.reg || {};
    const name = (window.UI && window.UI.fullName) ? window.UI.fullName(s) : trim(s.name);
    return {
      id: s.id,
      name: name,
      cls: classNames[s.class_id] || '',
      fName: pick(s.parent_name, reg['שם האב']),
      fPhone: pick(s.parent_phone, reg['נייד אב']),
      fMail: pick(reg['אימייל אב']),
      mName: pick(s.mother_name, reg['שם האם']),
      mPhone: pick(s.mother_phone, reg['נייד אם']),
      mMail: pick(s.mother_email, reg['אימייל אם']),
    };
  }

  function cellPhone(p) {
    return p ? '<a class="sc-ltr" href="' + esc(telHref(p)) + '">' + esc(p) + '</a>' : '<span class="sc-muted">—</span>';
  }
  function cellMail(m) {
    return m ? '<a class="sc-ltr" href="mailto:' + esc(m) + '">' + esc(m) + '</a>' : '<span class="sc-muted">—</span>';
  }
  function cellText(t) {
    return t ? esc(t) : '<span class="sc-muted">—</span>';
  }

  async function render(page) {
    ensureStyle();
    page.innerHTML =
      '<div class="page-head"><button class="back" onclick="showPage(\'home\')">→ חזרה לתפריט</button><h2><i class="bi bi-person-lines-fill"></i> פרטי תלמידים</h2></div>' +
      '<p class="sc-muted">קריאה בלבד · לשימוש צוות המכינה בלבד · אין להעביר פרטים אלה לגורמים חיצוניים.</p>' +
      '<div class="sc-tools">' +
      '<input type="search" id="scSearch" placeholder="חיפוש לפי שם תלמיד, שם הורה או מספר טלפון" autocomplete="off">' +
      '<span class="sc-muted" id="scCount"></span></div>' +
      '<div class="sc-wrap" id="scWrap"><div class="page-loading"><div>טוען…</div></div></div>';

    // store.list לא זורק שגיאה (מחזיר [] ומדווח), ולכן קוראים ישירות ובודקים ok:
    // כשל קריאה לא ייראה כרשימה ריקה.
    async function load(table) {
      if (!window.sb) return window.store.list(table);      // מצב הדגמה בלי חיבור לשרת
      const res = await window.db.list(table);
      if (!res || !res.ok) throw new Error('קריאה נכשלה: ' + table);
      return res.data || [];
    }

    let rows = [];
    try {
      const [students, classes] = await Promise.all([load('students'), load('classes')]);
      const classNames = {};
      (classes || []).forEach(c => { classNames[c.id] = trim(c.name); });
      rows = (students || [])
        .filter(s => !s.status || s.status === 'פעיל')
        .map(s => rowOf(s, classNames));
    } catch (e) {
      // שגיאה אמיתית מוצגת כשגיאה, לא כרשימה ריקה
      page.querySelector('#scWrap').innerHTML = '<div class="sc-err">לא הצלחנו לטעון את הרשימה. נסה לרענן את הדף.</div>';
      page.querySelector('#scCount').textContent = '';
      return;
    }

    let sortDir = 1;
    const search = page.querySelector('#scSearch');
    const wrap = page.querySelector('#scWrap');
    const count = page.querySelector('#scCount');

    function draw() {
      const q = trim(search.value).toLowerCase();
      let list = rows;
      if (q) {
        list = rows.filter(r => [r.name, r.cls, r.fName, r.fPhone, r.fMail, r.mName, r.mPhone, r.mMail]
          .join(' ').toLowerCase().includes(q));
      }
      list = list.slice().sort((a, b) => a.name.localeCompare(b.name, 'he') * sortDir);
      count.textContent = list.length + ' מתוך ' + rows.length + ' תלמידים';
      if (!rows.length) { wrap.innerHTML = '<div class="sc-empty">אין תלמידים פעילים להצגה.</div>'; return; }
      if (!list.length) { wrap.innerHTML = '<div class="sc-empty">לא נמצאו תוצאות לחיפוש.</div>'; return; }
      const head = '<thead><tr>' +
        '<th class="sc-sort" data-sort="1">תלמיד ' + (sortDir > 0 ? '▲' : '▼') + '</th>' +
        '<th>שיעור</th>' +
        '<th>שם האב</th><th>טלפון אב</th><th>מייל אב</th>' +
        '<th>שם האם</th><th>טלפון אם</th><th>מייל אם</th>' +
        '</tr></thead>';
      const body = '<tbody>' + list.map(r =>
        '<tr>' +
        '<td><b>' + esc(r.name) + '</b></td>' +
        '<td>' + cellText(r.cls) + '</td>' +
        '<td class="sc-grp">' + cellText(r.fName) + '</td>' +
        '<td>' + cellPhone(r.fPhone) + '</td>' +
        '<td>' + cellMail(r.fMail) + '</td>' +
        '<td class="sc-grp">' + cellText(r.mName) + '</td>' +
        '<td>' + cellPhone(r.mPhone) + '</td>' +
        '<td>' + cellMail(r.mMail) + '</td>' +
        '</tr>').join('') + '</tbody>';
      wrap.innerHTML = '<table class="sc-table">' + head + body + '</table>';
      const th = wrap.querySelector('th.sc-sort');
      if (th) th.addEventListener('click', () => { sortDir = -sortDir; draw(); });
    }

    search.addEventListener('input', draw);
    draw();
  }

  window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  window.PAGE_RENDERERS.studentcontacts = render;
})();
