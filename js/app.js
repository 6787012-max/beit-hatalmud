// app.js — שלד + ראוטר (חלק 1). בונה את אריחי הבית ואת עמודי ממלאי-המקום,
// מנווט ביניהם, ומראה את מצב המערכת. אין נתונים אמיתיים בשלב זה.
(function () {
  'use strict';

  // רשימת המודולים — כל אחד יקבל אריח + עמוד. part = באיזה חלק בנייה נבנה בפועל.
  const G1 = 'מעקב ולמידה', G2 = 'תלמיד וקהילה', G3 = 'ניהול ודוחות';
  const MODULES = [
    // ★ משימות ופרויקטים — מודגש, מסונכרן עם לוח השנה
    { id: 'tasks',         label: 'משימות ופרויקטים', icon: 'bi-kanban',          group: G1, color: '#6c3fc0', feature: true },
    // מסך מעקב אחד מרכז את הכל — הקטגוריה בוחרת את סוג הרישום (משמעת/כתיבה-קריאה/מוגנות/שיחות...)
    { id: 'behavior',      label: 'מעקב',             icon: 'bi-clipboard-check', group: G1, color: '#c0392b' },
    // ריכוז כל הדיווחים שסומנו "במעקב" בכל הכיתות — לשונית נפרדת כדי שלא
    // יאבדו בתוך רשימת כל הדיווחים (בקשת יוסף, 03/09/2026).
    { id: 'followup',      label: 'לוח המעקב',        icon: 'bi-flag-fill',       group: G1, color: '#a4161a' },
    { id: 'attendance',    label: 'נוכחות',           icon: 'bi-calendar-check',  group: G1, color: '#1f8a5b' },
    { id: 'tests',         label: 'מבחנים',           icon: 'bi-card-checklist',  group: G1, color: '#d68910' },
    { id: 'readassess',    label: 'מעקב קריאה',       icon: 'bi-book-half',       group: G1, color: '#7d3c98' },
    // מעקב כתיבה — סוג כתיבה, לחץ, אחיזה, צורת אותיות וכו' (בקשת הרב יודלוב, 26/11/2026).
    // js/writing-track.js נטען לפי דרישה (ראו בסוף הקובץ), בלי שורת script ב-index.html.
    { id: 'writetrack',    label: 'מעקב כתיבה',       icon: 'bi-pencil-square',   group: G1, color: '#0e7490' },
    // סיכום שבועי — כל ר"מ מדווח מה נלמד והוסבר בכל תחום, וההנהלה רואה ריכוז
    // שבועי של כולם במסך אחד (בקשת צבי וינברג, 30/08/2026).
    { id: 'weekly',        label: 'סיכום שבועי',      icon: 'bi-calendar-week',   group: G1, color: '#1d6fa5' },
    { id: 'tla',           label: 'תל"א',             icon: 'bi-journal-bookmark', group: G1, color: '#8a5a2b' },
    { id: 'passport',      label: 'דרכון',            icon: 'bi-passport',        group: G1, color: '#b7791f' },
    // הגעה לתפילת שחרית: תלמיד מול פרשה, סיכום שבועי וסימנים יומיים (22/12/2026, בקשת יוסף).
    { id: 'shacharit',     label: 'הגעה לתפילת שחרית', icon: 'bi-sunrise',         group: G1, color: '#d97706' },
    { id: 'students',      label: 'תלמידים',          icon: 'bi-people-fill',     group: G2, color: '#2b7c98' },
    // פרטי תלמידים: שם התלמיד ושמות/טלפונים/מיילים של האב והאם, קריאה בלבד (js/student-contacts.js).
    // מוצג למי שמורשה למעקב ההתנהגות (ראו auth.js).
    { id: 'studentcontacts', label: 'פרטי תלמידים',   icon: 'bi-person-lines-fill', group: G2, color: '#2b7c98' },
    { id: 'medical',       label: 'רפואי',            icon: 'bi-capsule',         group: G2, color: '#d35400' },
    // כדורים — לשונית נפרדת לרב קליין (ומנהל). הגישה נבדקת ב-Auth.canAccess ובשרת (can_manage_meds).
    { id: 'meds',          label: 'כדורים',           icon: 'bi-capsule-pill',    group: G2, color: '#c0392b' },
    // אירועים חריגים (תאונות, פציעות, אירועים רפואיים, אלימות) — קבצים לאירוע עצמו (2026-11-12)
    { id: 'incidents',     label: 'אירועים חריגים',   icon: 'bi-exclamation-octagon', group: G2, color: '#b91c1c' },
    { id: 'books',         label: 'הזמנת ספרים',      icon: 'bi-journals',        group: G2, color: '#8a6d3b' },
    { id: 'forms',         label: 'טפסים וחתימות',    icon: 'bi-file-earmark-check', group: G2, color: '#c0398a' },
    { id: 'calendar',      label: 'לוח שנה',          icon: 'bi-calendar3',       group: G2, color: '#117a65' },
    // טיולים — ישות בפני עצמה, כי הפלט העיקרי הוא דף הדפסה שחותך students +
    // medications + form_responses יחד. לא שייך לשום מסך קיים.
    { id: 'trips',         label: 'טיולים',           icon: 'bi-signpost-split',  group: G2, color: '#0e7490' },
    { id: 'reports',       label: 'דשבורד ודוחות',    icon: 'bi-graph-up-arrow',  group: G3, color: '#34495e' },
    // עורך מודעות והדפסות — עד 15/09/2026 היה עמוד HTML נפרד (ads-editor.html),
    // מקושר מאייקון בודד בכותרת. הועבר להיות מסך רגיל כמו כל השאר (בקשת יוסף).
    { id: 'ads',           label: 'עורך מודעות',      icon: 'bi-easel2',          group: G3, color: '#a87830' },
    // מסך "קופה כללית" (income/expenses) הוסר 25/08/2026 — תוכנו הועבר לקופה
    // הקטנה של בית התלמוד (migration_cashbox_to_petty.sql). הטבלאות נשארו במסד.
    // קופה קטנה — כמה קופות בתוכו (בית התלמוד · משמרת חיים).
    // "משמרת חיים" היא גוף אחר לגמרי; אין שום סיכום שחוצה קופות.
    { id: 'pettycash',     label: 'קופה קטנה',        icon: 'bi-receipt-cutoff',  group: G3, color: '#b45309' },
    // הדפסות — יתרת כסף להדפסה לכל איש צוות. היה גיליון "נתוני הדפסות" + טופס גוגל
    // נפרדים, עבר לכאן 18/10/2026 (בקשת יוסף). איש צוות רגיל רואה רק את שלו.
    { id: 'prints',        label: 'הדפסות',           icon: 'bi-printer-fill',    group: G3, color: '#4338ca' },
    { id: 'yemot',         label: 'קו ימות המשיח',     icon: 'bi-telephone-inbound', group: G3, color: '#0e7490', adminOnly: true },
    { id: 'voicereports',  label: 'דיווחים קוליים',    icon: 'bi-mic-fill',        group: G3, color: '#8e44ad', adminOnly: true },
    // דיוור להורים: מזכירה/מנהל בלבד (adminOnly). מייל + קול + צינתוק בערוץ אחד.
    { id: 'messaging',     label: 'שליחת דיוור',       icon: 'bi-envelope-paper',  group: G3, color: '#059669', adminOnly: true },
    // אסיפת הורים: רישום הורים לתורים של רבע שעה (09/11/2026).
    { id: 'asifa',         label: 'אסיפת הורים',       icon: 'bi-people',          group: G3, color: '#a87830', adminOnly: true },
    // הטענת כרטיס נטען "טייצר" — היה גיליון Sheets נפרד, עבר לגמרי לכאן (09/09/2026).
    { id: 'taitzer',       label: 'כרטיסי טייצר',      icon: 'bi-credit-card-fill', group: G3, color: '#0891b2', adminOnly: true },
    { id: 'exporter',      label: 'יצוא והדפסה',      icon: 'bi-printer',         group: G3, color: '#475569' },
    { id: 'lobby',         label: 'מסך הלובי',        icon: 'bi-tv',              group: G3, color: '#b45309', adminOnly: true },
    // דפי עבודה לסוגיות גמרא ("וקשרתם וכתבתם"): פתוח לתלמיד וסגור עם תשובות. מנהל, או מי ש-perms שלו כולל 'wkv' (permOnly: אין ברירת מחדל לתפקיד). (wkv/wkv.js)
    { id: 'wkv',           label: 'דפי עבודה לגמרא',  icon: 'bi-journal-text',    group: G3, color: '#6b4f2a', permOnly: true },
    { id: 'settings',      label: 'הגדרות והרשאות',   icon: 'bi-gear',            group: G3, color: '#7f8c8d', adminOnly: true },
  ];
  window.MODULES = MODULES;

  const $ = (s, r = document) => r.querySelector(s);

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.startsWith('on') && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    for (const c of kids) if (c != null) e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }

  function buildTiles() {
    const grid = $('#tileGrid');
    grid.innerHTML = '';
    const groups = [];
    MODULES.forEach(m => { let g = groups.find(x => x.name === m.group); if (!g) { g = { name: m.group, items: [] }; groups.push(g); } g.items.push(m); });
    groups.forEach(g => {
      const sec = el('div', { class: 'tile-group' }, el('h3', { class: 'group-title' }, g.name));
      const row = el('div', { class: 'tile-grid-inner' });
      g.items.forEach(m => {
        const tile = el('a', { class: 'tile' + (m.feature ? ' tile-feature' : ''), href: '#' + m.id, 'data-id': m.id, style: '--tc:' + m.color },
          el('span', { class: 'ic', html: '<i class="bi ' + m.icon + '"></i>' }),
          el('span', { class: 't' }, m.label),
          el('span', { class: 'tile-arrow', html: '<i class="bi bi-arrow-left-short"></i>' })
        );
        tile.addEventListener('click', (e) => { e.preventDefault(); showPage(m.id); });
        row.appendChild(tile);
      });
      sec.appendChild(row);
      grid.appendChild(sec);
    });
  }

  function buildPages() {
    const host = $('#pages');
    MODULES.forEach(m => {
      // מצב טעינה ניטרלי בלבד. בעבר היה כאן כרטיס "השלד מוכן — ייבנה בחלק",
      // וכשהרנדרר האסינכרוני של המסך טען את הנתונים הוא דרס אותו — כך שבכניסה
      // ראשונה הבזיק לרגע טקסט "מוכן/ייבנה". עכשיו רואים רק סיבוב טעינה קצר.
      const page = el('section', { class: 'page', id: 'page-' + m.id },
        el('div', { class: 'page-loading' },
          el('span', { class: 'spin', html: '<i class="bi bi-arrow-repeat"></i>' }),
          el('div', {}, 'טוען…')
        )
      );
      host.appendChild(page);
    });
  }

  // תצוגת בית: מורים (מלמד/מחנך) מקבלים בית פשוט ויפה; שאר התפקידים — רשת אריחים.
  function updateHomeMode() {
    const u = window.currentUser, th = $('#teacherHome'), tg = $('#tileGrid'), hero = document.querySelector('.home-hero');
    if (!th || !tg) return;
    const isTeacher = u && (u.role === 'מלמד' || u.role === 'מחנך');
    const hr = $('#homeReports'); if (hr) hr.innerHTML = '';
    // חלונית "מעקב דחוף" יושבת בתוך home-grid, יחד עם homeReports — שייכת
    // לבית של המנהל/משרד. אצל מורה היא מוצגת בתוך teacherHome עצמו (renderTeacherHome).
    const hg = document.querySelector('.home-grid');
    // כרטיס "יתרת ההדפסות שלי" — לכל משתמש שמקושר לאיש צוות, בשני סוגי הבית (prints.js).
    if (window.cv3Prints) window.cv3Prints.homeCard($('#homePrints'));
    // כרטיס "אסיפת הורים" — לכל איש צוות מחובר, כשיש אסיפה קרובה (asifa-staff.js).
    if (window.cv3AsifaStaff) window.cv3AsifaStaff.homeCard($('#homeAsifa'));
    if (isTeacher && window.renderTeacherHome) {
      tg.style.display = 'none'; th.style.display = '';
      if (hg) hg.style.display = 'none';
      if (hero) { hero.querySelector('h1').textContent = 'שלום ' + (u.name || ''); hero.querySelector('p').textContent = 'רישום מהיר לתלמידים — פשוט ומהיר.'; }
      window.renderTeacherHome(th);
    } else {
      tg.style.display = ''; th.style.display = 'none'; th.innerHTML = '';
      if (hg) hg.style.display = '';
      if (hero) { hero.querySelector('h1').textContent = 'ברוכים הבאים'; hero.querySelector('p').textContent = 'מערכת מעקב — בחרו תחום כדי להתחיל.'; }
      renderHomeReports();
      // מזכירה/כל מי שאין לו הרשאה למסך "מעקב דחוף" לא מקבל גם את החלונית —
      // היא כוללת כפתורי כתיבה (טופל/תגובה), לא רק תצוגה.
      const canFollowup = !window.Auth || !window.Auth.canAccess || window.Auth.canAccess('followup');
      const fw = $('#homeFollowupWidget');
      if (fw) fw.style.display = canFollowup ? '' : 'none';
      if (hg) hg.style.gridTemplateColumns = canFollowup ? '' : '1fr';
      if (canFollowup && window.cv3Behavior) window.cv3Behavior.renderFollowupWidget(fw, { onChange: renderHomeReports });
    }
  }
  window.updateHomeMode = updateHomeMode;

  // דיווחים אחרונים + באנר "דיווח חדש" בדף הבית (בקשת עמנואל 20/07).
  const _esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function hebDate(iso) {
    if (!iso) return '';
    try { return window.UI.hebDate(iso, { year: false }); } catch (_) { return ''; }
  }
  function relDay(iso) {
    try { return window.UI.relativeDay(iso); } catch (_) { return ''; }
  }
  async function renderHomeReports() {
    const box = $('#homeReports'); if (!box || !window.store) return;
    // הודעת "חדש" לצוות (29/11/2026, בקשת יוסף): עד 14/12/2026, רק למי שיש לו גישה לטאב, ניתנת לסגירה (נשמר במכשיר).
    let whatsNew = '';
    try {
      const wnOk = Date.now() < Date.UTC(2026, 11, 14) && !localStorage.getItem('wn_studentcontacts_1129') &&
        window.Auth && window.Auth.canAccess && window.Auth.canAccess('studentcontacts');
      if (wnOk) whatsNew = '<div class="qr-card" id="wnStudentContacts"><div class="hrb-head">' +
        '<h3 style="margin:0"><i class="bi bi-person-lines-fill"></i> חדש: טאב פרטי תלמידים</h3>' +
        '<button class="btn-ghost sm" id="wnClose" title="סגירה"><i class="bi bi-x-lg"></i></button></div>' +
        '<div style="margin:6px 0">שמות, טלפונים ומיילים של האבא ושל האמא, לכל התלמידים, לצפייה בלבד.</div>' +
        '<a href="#studentcontacts" class="btn-primary sm" id="wnOpen">לפתיחת הטאב ←</a></div>';
    } catch (_) {}
    box.innerHTML = whatsNew +
      // סיכום AI על המוסד — לפי ההרשאות של המשתמש (הנתונים נאספים בשמו, דרך RLS)
      '<div class="qr-card"><div class="hrb-head"><h3 style="margin:0">' +
        '<i class="bi bi-stars"></i> תמונת מצב — ניתוח AI</h3></div>' +
        '<div id="homeAiSum"></div></div>' +
      '<div class="qr-card home-report-banner"><div class="hrb-head">' +
      '<h3 style="margin:0"><i class="bi bi-clipboard-check"></i> דיווחים אחרונים</h3>' +
      '<button class="btn-primary sm" id="homeNewReport"><i class="bi bi-plus-lg"></i> דיווח חדש</button></div>' +
      '<div id="homeReportList"><div class="empty-state" style="padding:12px">טוען…</div></div>' +
      '<div style="text-align:center;margin-top:8px"><a href="#behavior" class="btn-ghost sm" id="homeAllReports">כל הדיווחים ←</a></div></div>';
    if (window.cv3AI) setTimeout(() => window.cv3AI.renderOrg($('#homeAiSum')), 80);
    const nb = $('#homeNewReport'); if (nb) nb.addEventListener('click', () => showPage('behavior'));
    const al = $('#homeAllReports'); if (al) al.addEventListener('click', (e) => { e.preventDefault(); showPage('behavior'); });
    const wnc = $('#wnClose'); if (wnc) wnc.addEventListener('click', () => {
      try { localStorage.setItem('wn_studentcontacts_1129', '1'); } catch (_) {}
      const w = $('#wnStudentContacts'); if (w) w.remove();
    });
    const wno = $('#wnOpen'); if (wno) wno.addEventListener('click', (e) => { e.preventDefault(); showPage('studentcontacts'); });
    const t0 = Date.now();
    try {
      if (window.Author) await window.Author.load();
      const [studs, cats, evs, allCmts] = await Promise.all([
        (window.cv3Students ? window.cv3Students.getStudents() : Promise.resolve([])),
        window.store.list('categories'), window.store.list('behavior_events'), window.store.list('behavior_comments')
      ]);
      let rows = evs.slice().reverse();
      const ids = window.cv3Students ? await window.cv3Students.accessibleIds() : null;
      if (ids) rows = rows.filter(e => ids.includes(e.student_id));
      rows = rows.slice(0, 6);
      const cmtCounts = window.cv3Behavior ? window.cv3Behavior.commentCounts(allCmts) : {};
      const nameOf = id => { const s = studs.find(x => x.id == id); return s ? s.name : '—'; };
      if (window.cv3Behavior) await window.cv3Behavior.types();
      const catOf = id => { const c = cats.find(x => x.id == id); return c ? c.name : ''; };
      const sevc = x => x === 'גבוהה' ? 'hi' : x === 'נמוכה' ? 'lo' : 'mid';
      // דגל צבוע לפי חומרה (לא שדה חדש) — אותה מוסכמה כמו js/behavior.js
      const flagColor = x => x === 'גבוהה' ? 'var(--danger)' : x === 'נמוכה' ? 'var(--ok)' : 'var(--accent)';
      const list = $('#homeReportList');
      // ההערה מקוצרת לשתי שורות (`.hr-note` ב-CSS) ונפתחת בלחיצה. דיווח ארוך
      // מתח קודם את כל דף הבית ודחק את כל השאר מחוץ למסך.
      list.innerHTML = rows.length ? rows.map(e => {
        const cn = cmtCounts[e.id] || 0;
        return '<div class="tl-item hr-item" data-ev="' + e.id + '"><span class="sev-dot ' + sevc(e.severity) + '"></span>' +
        '<div class="tl-main">' +
          '<div class="hr-head"><strong>' + _esc(nameOf(e.student_id)) + '</strong>' +
            ((window.cv3Behavior && window.cv3Behavior.typeName(e)) || catOf(e.category_id) ? ' · ' + _esc((window.cv3Behavior && window.cv3Behavior.typeName(e)) || catOf(e.category_id)) : '') +
            (e.followup ? ' <span class="chip warn" style="color:' + flagColor(e.severity) + '"><i class="bi bi-flag-fill"></i> במעקב</span>' : '') + '</div>' +
          (e.note ? '<div class="tl-note hr-note" data-note>' + _esc(e.note) + '</div>' : '') +
        '</div>' +
        '<div class="tl-meta">' + _esc(hebDate(e.event_date) || e.event_date || '') + (e.event_time ? ' · ' + _esc(e.event_time) : '') +
          (relDay(e.event_date) ? ' · ' + _esc(relDay(e.event_date)) : '') + '</div>' +
        '<div class="hr-act">' +
          '<button class="mini" data-card="' + e.student_id + '" title="כרטיס התלמיד"><i class="bi bi-person-vcard"></i></button>' +
          '<button class="mini" data-follow="' + e.id + '" title="' + (e.followup ? 'הסרה מהמעקב' : 'סימון למעקב') + '"' + (e.followup ? ' style="color:' + flagColor(e.severity) + '"' : '') + '><i class="bi ' + (e.followup ? 'bi-flag-fill' : 'bi-flag') + '"></i></button>' +
          '<button class="mini" data-cmt="' + e.id + '" title="עדכוני מעקב"' + (cn ? ' style="width:auto;padding:0 8px"' : '') + '><i class="bi bi-chat-left-text"></i>' + (cn ? ' ' + cn : '') + '</button>' +
          '<button class="mini" data-edit="' + e.id + '" title="עריכת הדיווח"><i class="bi bi-pencil"></i></button>' +
        '</div></div>';
      }).join('')
        : '<div class="empty-state" style="padding:12px"><i class="bi bi-clipboard-check"></i><div>' +
          (((window.cv3ReadFail || {}).behavior_events_enc || 0) >= t0 ? 'לא נטען, נסו לרענן' : 'אין דיווחים עדיין — הקש "דיווח חדש"') + '</div></div>';

      // הרחבה/כיווץ של ההערה. מסמנים רק הערות שבאמת נחתכות, כדי שלא יופיע
      // "הצג עוד" על דיווח בן שורה אחת.
      list.querySelectorAll('[data-note]').forEach(nt => {
        if (nt.scrollHeight > nt.clientHeight + 2) nt.classList.add('hr-clamped');
      });
      list.querySelectorAll('.hr-item').forEach(it => it.addEventListener('click', ev => {
        if (ev.target.closest('button')) return;          // כפתורי הפעולה לא מרחיבים
        const nt = it.querySelector('[data-note]');
        if (nt && nt.classList.contains('hr-clamped')) nt.classList.toggle('open');
      }));
      list.querySelectorAll('[data-card]').forEach(b => b.addEventListener('click', () => {
        if (window.cv3Students && window.cv3Students.openCard) window.cv3Students.openCard(b.dataset.card);
      }));
      // "דיווחים אחרונים" והחלונית "מעקב דחוף" חיים זה ליד זה על אותו דף —
      // שינוי באחד חייב לרענן גם את השני, אחרת אותו דיווח נראה סותר בין השניים.
      const refreshFollowupWidget = () => {
        const fw = $('#homeFollowupWidget');
        if (fw && fw.style.display !== 'none' && window.cv3Behavior) window.cv3Behavior.renderFollowupWidget(fw, { onChange: renderHomeReports });
      };
      list.querySelectorAll('[data-follow]').forEach(b => b.addEventListener('click', async () => {
        const e = rows.find(x => String(x.id) === b.dataset.follow);
        if (!e || !window.cv3Behavior) return;
        const r = await window.cv3Behavior.toggleFollowup(e);
        if (!r || r.ok === false) { window.UI.toast('העדכון נכשל', 'err'); return; }
        renderHomeReports(); refreshFollowupWidget();
      }));
      list.querySelectorAll('[data-cmt]').forEach(b => b.addEventListener('click', () => {
        const e = rows.find(x => String(x.id) === b.dataset.cmt);
        if (!e || !window.cv3Behavior) return;
        window.cv3Behavior.comments(e, { title: nameOf(e.student_id), onChange: () => { renderHomeReports(); refreshFollowupWidget(); } });
      }));
      list.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const e = rows.find(x => String(x.id) === b.dataset.edit);
        if (e && window.cv3Behavior) window.cv3Behavior.open(e, { onSaved: renderHomeReports });
      }));
    } catch (e) { console.warn('homeReports', e); const l = $('#homeReportList'); if (l) l.innerHTML = '<div class="empty-state" style="padding:12px">לא נטען, נסו לרענן</div>'; }
  }
  window.renderHomeReports = renderHomeReports;

  function showPage(id) {
    if (id && (window.MODULES || []).some(m => m.id === id) && window.Auth && window.Auth.currentUser && !window.Auth.canAccess(id)) {
      if (window.UI) window.UI.toast('אין לך הרשאה למסך זה', 'err');
      id = 'home';
    }
    if (window.UI && id !== 'login' && window.UI.unsaved()) {
      // הכתובת אולי כבר השתנתה (כפתור אחורה). עד לתשובה היא חוזרת למסך שמוצג.
      const cur = document.querySelector('.page.active');
      if (cur) try { history.replaceState({}, '', '#' + cur.id.replace('page-', '')); } catch (_) {}
      window.UI.askLeave().then(ok => { if (ok) { window.UI.setGuard(null); showPage(id); } });
      return;
    }
    if (window.UI) window.UI.setGuard(null);
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById('page-' + id) || $('#page-home');
    target.classList.add('active');
    if (target.id === 'page-home') updateHomeMode();
    if (window.PAGE_RENDERERS && window.PAGE_RENDERERS[id]) {
      // מציגים מצב טעינה ניטרלי לפני שהרנדרר האסינכרוני מסיים, כך שלא מבליח
      // תוכן ישן ולא כרטיס שלד. הרנדרר דורס את זה כשהנתונים מוכנים.
      target.innerHTML = '<div class="page-loading"><span class="spin"><i class="bi bi-arrow-repeat"></i></span><div>טוען…</div></div>';
      try { window.PAGE_RENDERERS[id](target); } catch (e) { console.warn('renderer error', id, e); }
    }
    // 'login' לא נכתב לכתובת: הוא מסך מצב ולא יעד, ורענון (למשל אחרי עדכון
    // service worker) היה הופך אותו ליעד המבוקש ומאבד את הקישור הישיר המקורי.
    // 'login' לא נוגע בכתובת בכלל: הוא מסך מצב ולא יעד. כשהוא ניקה את ה-hash,
    // רענון (למשל אחרי עדכון service worker) איבד את הקישור הישיר שהמשתמש פתח.
    if (id !== 'login') {
      try {
        if (id && id !== 'home') history.replaceState({}, '', '#' + id);
        else history.replaceState({}, '', location.pathname);
      } catch (_) {}
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  window.showPage = showPage;

  // ניווט בכתובת (כפתור אחורה של הדפדפן, או הדבקת קישור לטאב פתוח)
  window.addEventListener('hashchange', () => {
    const id = String(location.hash || '').replace('#', '') || 'home';
    const cur = document.querySelector('.page.active');
    if (cur && cur.id === 'page-' + id) return;
    if (id === 'home' || (window.MODULES || []).some(m => m.id === id)) showPage(id);
  });

  function wireDark() {
    const btn = $('#darkBtn');
    const saved = (() => { try { return localStorage.getItem('cv3_dark'); } catch (_) { return null; } })();
    if (saved === '1') document.body.classList.add('dark');
    btn.addEventListener('click', () => {
      const on = document.body.classList.toggle('dark');
      try { localStorage.setItem('cv3_dark', on ? '1' : '0'); } catch (_) {}
    });
  }

  function setStatus() {
    const wrap = $('#statusDot'), txt = $('#statusTxt');
    const c = window.CV3 || {};
    if (c.INSTANCE_NAME) $('#instanceName').textContent = c.INSTANCE_NAME;
    if (!window.db || window.db.DEMO) {
      wrap.classList.remove('ok'); wrap.classList.add('down');
      txt.textContent = 'מצב הדגמה';   // אין חיבור Supabase — תקין לשלד/בדיקה
    } else {
      wrap.classList.add('ok'); wrap.classList.remove('down');
      txt.textContent = 'מחובר';
    }
  }

  // שעון חי בכותרת — יום בשבוע + תאריך עברי + שעה עם שניות, מתעדכן כל שנייה
  // (בקשת יוסף 08/09/2026). ה-Intl העברי כבר יש ב-window.UI.hebDate — לא
  // לשכפל אותו; ראה ההערה ב-js/ui.js למה לא לקרוא ל-Intl(he-u-ca-hebrew) ישירות.
  const CLOCK_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  function startClock() {
    const dayEl = $('#clockDay'), dateEl = $('#clockDate'); if (!dayEl || !dateEl) return;
    const handHour = $('#handHour'), handMin = $('#handMin'), handSec = $('#handSec');
    const tick = () => {
      const now = new Date();
      dayEl.textContent = 'יום ' + CLOCK_DAYS[now.getDay()];
      dateEl.textContent = (window.UI && window.UI.hebDate) ? window.UI.hebDate(now) : '';
      if (handSec) {
        const s = now.getSeconds(), m = now.getMinutes(), h = now.getHours() % 12;
        handSec.style.transform = 'rotate(' + (s * 6) + 'deg)';
        handMin.style.transform = 'rotate(' + (m * 6 + s * 0.1) + 'deg)';
        handHour.style.transform = 'rotate(' + (h * 30 + m * 0.5) + 'deg)';
      }
    };
    tick();
    setInterval(tick, 1000);
  }

  // מסך עצירה כשמוסד חי לא הצליח לטעון את שכבת הנתונים. חוסם כניסה בכוונה:
  // בלי זה המערכת מציגה תלמידי דוגמה ושומרת לזיכרון בלבד, והמשתמש מגלה
  // שהנתונים נעלמו רק אחרי שרענן — כלומר אחרי שכבר איבד אותם.
  function showLoadError(reason) {
    document.body.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
      '<div class="login-logo" style="background:linear-gradient(135deg,#8e2d20,#c0392b)"><i class="bi bi-wifi-off"></i></div>' +
      '<h2>אין חיבור לשרת הנתונים</h2>' +
      '<p class="login-sub">' + String(reason || '') + '</p>' +
      '<p class="login-hint" style="text-align:right">המערכת נעצרה בכוונה ולא נכנסה למצב הדגמה, כדי שלא יוזנו ' +
      'נתונים שייעלמו. בדוק את החיבור לאינטרנט ורענן. אם זה חוזר — פנה ליוסף.</p>' +
      '<button class="btn-primary" style="margin-top:16px" onclick="location.reload()">רענון</button>' +
      '</div></div>';
  }

  // המסך שהתבקש בכתובת נתפס כאן, לפני שמסך הכניסה או showPage('home') מנקים
  // את ה-hash — אחרת קישור ישיר כמו index.html#lobby תמיד נחת בבית.
  window.__wantPage = String(location.hash || '').replace('#', '');

  // מעקב כתיבה: הסקריפט נטען בפעם הראשונה שנכנסים למסך. אם index.html כבר
  // טוען אותו ישירות (שורת script), הרנדרר האמיתי כבר רשום וה-stub לא נוצר.
  window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  if (!window.PAGE_RENDERERS.writetrack) {
    window.PAGE_RENDERERS.writetrack = function (target) {
      const load = src => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src; s.onload = resolve;
        s.onerror = () => reject(new Error('טעינת מסך מעקב הכתיבה נכשלה. בדוק חיבור ורענן.'));
        document.head.appendChild(s);
      });
      // הקבצים הנלווים קודם: writing-track.js מחליף את הרנדרר הזה ברגע שהוא נטען
      return Promise.all(['js/writing-core.js', 'js/writing-tabs.js', 'js/writing-contests.js'].map(load)).then(() => load('js/writing-track.js'))
        .then(() => window.cv3WriteTrack.render(target))
        .catch(e => { target.innerHTML = '<div class="empty-state"><i class="bi bi-exclamation-triangle"></i><div>' + String(e && e.message || e) + '</div></div>'; });
    };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const cfg = window.CV3 || {};
    if (!cfg.DEMO && (window.CV3_LOAD_ERROR || !window.sb)) {
      showLoadError(window.CV3_LOAD_ERROR || 'שכבת הנתונים לא אותחלה');
      return;
    }
    buildTiles();
    buildPages();
    wireDark();
    setStatus();
    startClock();
    if (window.Auth) window.Auth.init();   // מציג כניסה או בית לפי מצב האימות
    if ('serviceWorker' in navigator) {
      // רישום + ריפוי-עצמי: בודק עדכון בכל טעינה, ומרענן פעם אחת כשה-SW החדש תופס שליטה
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        if (window.UI && window.UI.unsaved()) return;   // באמצע מילוי: הגרסה החדשה תיטען בכניסה הבאה
        reloaded = true; location.reload();
      });
      navigator.serviceWorker.register('sw.js')
        .then(reg => { try { reg.update(); } catch (_) {} })
        .catch(() => {});
    }
  });
})();
