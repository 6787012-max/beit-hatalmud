// meds.js — לשונית "כדורים" (2026-11-22, בקשת יוסף לרב קליין).
//
// טבלה של כל התלמידים עם הכדורים שלהם, סטטוס (לוקח / לא לוקח / לבדוק),
// עריכה, הוספה, הפסקה ומחיקה, וציר זמן "היה ← עכשיו" לכל תלמיד.
// הגישה: מנהל, או מי שיש לו 'meds' ב-perms (ראה can_manage_meds במסד).
// הכתיבה עוברת דרך RPC `med_save` — השינוי והערת העדכון נשמרים יחד ביומן.
(function () {
  'use strict';
  const imgSrc = u => (window.cv3MedsImg && window.cv3MedsImg[u]) || u;   // תמונה מוטמעת (נטפרי חוסם קבצי תמונה)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nm = s => (window.UI && window.UI.fullName) ? window.UI.fullName(s) : (s && s.name) || '';
  const today = () => new Date().toISOString().slice(0, 10);
  const STALE_DAYS = 31;
  const STATUSES = ['לוקח', 'לא לוקח', 'לבדוק', 'אמור לקחת ועדיין לא'];
  const STATUS_CLS = { 'לוקח': 'mds-ok', 'לא לוקח': 'mds-off', 'לבדוק': 'mds-warn', 'אמור לקחת ועדיין לא': 'mds-pend' };
  // תצוגה מקוצרת בתוך ה-select בלבד (הערך השמור הוא המחרוזת המלאה)
  const STATUS_SHORT = { 'אמור לקחת ועדיין לא': 'אמור לקחת' };
  const stLabel = x => STATUS_SHORT[x] || x;
  const stOptions = cur => STATUSES.map(x => '<option value="' + esc(x) + '"' + (x === cur ? ' selected' : '') + ' title="' + esc(x) + '">' + esc(stLabel(x)) + '</option>').join('');
  const normName = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();

  // ───────── קטלוג תרופות ורשימות בחירה (migration_meds_catalog_friday_review) ─────────
  const ADD_VAL = '__add__';                          // האפשרות "➕ הוספה..." בכל select
  const DEFAULT_OPTS = {
    take_time: ['בוקר בבית', 'לפני שחרית', 'אחרי שחרית'],
    take_how: ['אצל הרב סורוצקין', 'עצמאי במכינה', 'עצמאי בבית', 'בבית בנוכחות אחד ההורים'],
  };
  let CAT = [];                                       // [{name_he, name_en, hours}] מהמסד
  let OPTS = { take_time: [], take_how: [] };         // ערכי הרשימות מהמסד
  const catByName = n => CAT.find(c => c.name_he === n);
  const catHours = n => { const c = catByName(n); return c && c.hours ? c.hours : null; };
  // "שם בעברית (English)" כשיש שם לועזי; השם השמור ב-medications.name נשאר עברי בלבד
  const nameLabel = n => { const c = catByName(n); return c && c.name_en ? n + ' (' + c.name_en + ')' : n; };

  async function loadCatalogOpts() {
    if (!live()) {
      CAT = []; OPTS = { take_time: DEFAULT_OPTS.take_time.slice(), take_how: DEFAULT_OPTS.take_how.slice() };
      return;
    }
    const [c, o] = await Promise.all([
      window.sb.from('med_catalog').select('name_he,name_en,hours').order('name_he'),
      window.sb.from('med_options').select('kind,value,sort').order('sort'),
    ]);
    if (c.error) throw new Error('טעינת קטלוג התרופות נכשלה: ' + c.error.message);
    if (o.error) throw new Error('טעינת רשימות הבחירה נכשלה: ' + o.error.message);
    CAT = c.data || [];
    OPTS = { take_time: [], take_how: [] };
    (o.data || []).forEach(x => { if (OPTS[x.kind]) OPTS[x.kind].push(x.value); });
  }

  // select עם "➕ הוספה..." בסוף. ערך שמור שאינו ברשימה נשאר נבחר (לא נעלם)
  function optSelect(kind, cur, attrs, values, labelOf) {
    const v = cur == null ? '' : String(cur);
    const vals = values.slice();
    if (v && !vals.includes(v)) vals.unshift(v);
    const opts = [''].concat(vals).map(x => '<option value="' + esc(x) + '"' + (x === v ? ' selected' : '') + '>' +
      esc(x ? (labelOf ? labelOf(x) : x) : '') + '</option>');
    opts.push('<option value="' + ADD_VAL + '">➕ הוספה...</option>');
    return '<select class="inp mb0 mds-osel" data-optkind="' + kind + '" data-prev="' + esc(v) + '" ' + (attrs || '') + '>' + opts.join('') + '</select>';
  }

  async function addOption(kind, value) {
    const dup = e => /duplicate|unique|23505/i.test(String(e.message || e.code || ''));
    if (kind === 'name') {
      if (live()) {
        const r = await window.sb.from('med_catalog').insert({ name_he: value, aliases: [], source: 'ידני', is_custom: true });
        if (r.error && !dup(r.error)) throw new Error(r.error.message);
      }
      if (!catByName(value)) CAT.push({ name_he: value, name_en: null, hours: null });
      return;
    }
    if (live()) {
      const r = await window.sb.from('med_options').insert({ kind: kind, value: value, sort: 900, is_custom: true });
      if (r.error && !dup(r.error)) throw new Error(r.error.message);
    }
    if (!OPTS[kind].includes(value)) OPTS[kind].push(value);
  }

  // "➕ הוספה...": שדה קטן ליד ה-select. בשמירה הערך נשמר לרשימה ונבחר
  function inlineAdd(sel) {
    if (sel.parentElement.querySelector('.mds-addbox')) return;
    const kind = sel.dataset.optkind;
    sel.value = sel.dataset.prev || '';
    const box = document.createElement('span');
    box.className = 'mds-addbox';
    box.innerHTML = '<input class="inp mb0" placeholder="ערך חדש"><button type="button" class="btn-primary sm">שמירה</button><button type="button" class="btn-ghost sm">ביטול</button>';
    sel.insertAdjacentElement('afterend', box);
    const inp = box.querySelector('input');
    const close = () => box.remove();
    box.querySelectorAll('button')[1].addEventListener('click', close);
    const ok = async () => {
      const v = inp.value.trim();
      if (!v) { close(); return; }
      try {
        await addOption(kind, v);
        const o = document.createElement('option');
        o.value = v; o.textContent = kind === 'name' ? nameLabel(v) : v;
        sel.insertBefore(o, sel.querySelector('option[value="' + ADD_VAL + '"]'));
        sel.value = v;
        close();
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); }
    };
    box.querySelector('button').addEventListener('click', ok);
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    inp.focus();
  }

  // שדות של רשומת תרופה (אותם שדות כמו בלשונית הרפואי)
  const medFields = () => (window.cv3Medical && window.cv3Medical.FIELDS && window.cv3Medical.FIELDS['תרופה']) || [];
  const LABEL = { name: 'שם התרופה', purpose: 'מטרת הנטילה', dose: 'מינון', hours: 'שעות השפעה', take_time: 'זמן נטילה',
    take_how: 'אופן נטילה', side_during: 'תופעות בזמן ההשפעה', side_after: 'תופעות אחרי ההשפעה',
    second: 'כדור נוסף בצהריים', dose2: 'מינון הכדור השני', hours2: 'שעות השפעה — שני', notes: 'הערות ההורים',
    active: 'פעיל', updated_on: 'עודכן בתאריך' };
  const DIFF_KEYS = Object.keys(LABEL);

  // ───────── נתונים ─────────
  const live = () => !window.store.DEMO && !!window.sb;

  async function loadAll() {
    const [studs, classes, meds] = await Promise.all([
      window.cv3Students ? window.cv3Students.getStudents() : window.store.list('students'),
      window.store.list('classes'),
      window.store.list('medications'),
    ]);
    let statuses = [];
    if (live()) {
      const r = await window.sb.from('student_med_status').select('*');
      if (r.error) throw new Error(r.error.message);
      statuses = r.data || [];
    } else {
      statuses = (await window.store.list('student_med_status')) || [];
    }
    return {
      studs: studs || [], classes: classes || [],
      meds: (meds || []).filter(m => (m.category || 'תרופה') === 'תרופה'),
      statuses,
    };
  }

  async function loadHistory(sid) {
    if (!live()) return [];
    const r = await window.sb.from('medication_history').select('*').eq('student_id', sid)
      .order('changed_at', { ascending: false }).limit(300);
    if (r.error) throw new Error(r.error.message);
    return r.data || [];
  }

  // כתיבה: בשרת דרך RPC; בדמו (בלי שרת) על הזיכרון המקומי בלבד
  async function save(op, sid, id, data, note) {
    if (!live()) return demoSave(op, sid, id, data);
    const r = await window.sb.rpc('med_save', { p_op: op, p_student: sid, p_id: id, p_data: data, p_note: note || null });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }

  async function demoSave(op, sid, id, data) {
    const S = window.store;
    if (op === 'insert') return (await S.add('medications', Object.assign({}, data, { student_id: sid, kind: 'תרופה', category: 'תרופה', source: 'ידני' }))).data[0].id;
    if (op === 'update') { await S.update('medications', id, data); return id; }
    if (op === 'delete') { await S.remove('medications', id); return id; }
    if (op === 'status') {
      const cur = ((await S.list('student_med_status')) || []).find(x => x.student_id == sid);
      const row = { student_id: sid, status: data.status, note: data.note || null, updated_at: new Date().toISOString() };
      if (cur) await S.update('student_med_status', cur.id, row); else await S.add('student_med_status', row);
      return null;
    }
    return null;
  }

  // ───────── עזרים לתצוגה ─────────
  const fmtDate = s => (s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '—');
  const fmtTs = s => { try { return new Date(s).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return String(s || ''); } };
  const shown = (k, v) => {
    if (v === true) return 'כן';
    if (v === false) return 'לא';
    if (v == null || v === '') return '—';
    if (k === 'updated_on') return fmtDate(v);
    return String(v);
  };
  const daysSince = s => { if (!s) return null; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return Math.floor((Date.now() - d) / 86400000); };

  function statusOf(sid, statuses, meds) {
    const row = statuses.find(x => x.student_id == sid);
    if (row) return row;
    const active = meds.some(m => m.student_id == sid && m.active);
    return { status: active ? 'לוקח' : 'לא לוקח', note: null };
  }

  function describe(h) {
    const o = h.old_data || {}, n = h.new_data || {};
    if (h.kind === 'הערה') return esc(h.note || '');
    if (h.kind === 'סטטוס') {
      let s = o.status ? 'סטטוס: ' + esc(o.status) + ' ← ' + esc(n.status) : 'סטטוס: ' + esc(n.status);
      if ((o.note || '') !== (n.note || '')) s += '<br>הערת סטטוס: היה ' + esc(o.note || '—') + ' ← עכשיו ' + esc(n.note || '—');
      return s;
    }
    if (h.action === 'insert') return 'נוסף כדור: <b>' + esc(n.name) + '</b>';
    if (h.action === 'delete') return 'נמחק כדור: <b>' + esc(o.name) + '</b>';
    const lines = DIFF_KEYS.filter(k => String(o[k] == null ? '' : o[k]) !== String(n[k] == null ? '' : n[k]))
      .map(k => esc(LABEL[k]) + ': היה ' + esc(shown(k, o[k])) + ' ← עכשיו ' + esc(shown(k, n[k])));
    return lines.length ? lines.join('<br>') : 'עדכון';
  }

  // ───────── עמודות ─────────
  // fixed = לא ניתן להסתיר. def = ברירת מחדל (ברירת מחדל: מוצג). w = משקל רוחב.
  const COLS = [
    { k: 'name', t: 'תלמיד', sort: 'family', w: 13, fixed: true },
    { k: 'status', t: 'סטטוס', sort: 'status', w: 10 },
    { k: 'med', t: 'תרופה', sort: 'med', w: 14, fixed: true },
    { k: 'dose', t: 'מינון', sort: 'dose', w: 8 },
    { k: 'take_time', t: 'זמן נטילה', sort: 'take', w: 9 },
    { k: 'take_how', t: 'אופן נטילה', w: 10 },   // ליד זמן הנטילה, מוצג כברירת מחדל (יוסף 26/11)
    { k: 'friday', t: 'יום שישי', w: 6 },        // "אותו כדור" / "כדור אחר" (דצמבר 2026)
    { k: 'hours', t: 'שעות השפעה', sort: 'hours', w: 8 },
    { k: 'updated', t: 'עודכן', sort: 'updated', w: 8 },
    { k: 'notes', t: 'הערות', w: 16, fixed: true },
    { k: 'noon', t: 'כדור בצהריים', w: 9, def: false },
    { k: 'side', t: 'תופעות לוואי', w: 12, def: false },
    { k: 'purpose', t: 'מטרה', w: 10, def: false },
  ];
  const SEL_W = 3;
  const PREF_KEY = 'cv3.mdsCols';

  // בעיות ברישום: לכל כדור (mid) או ברמת התלמיד (mid = null)
  function issuesOf(r) {
    const out = [];
    const act = r.meds.filter(m => m.active);
    const cnt = {};
    act.forEach(m => { const k = normName(m.name); cnt[k] = (cnt[k] || 0) + 1; });
    act.forEach(m => {
      if (cnt[normName(m.name)] > 1) out.push({ mid: m.id, text: 'כדור פעיל רשום פעמיים לאותו תלמיד' });
      if (!String(m.dose || '').trim()) out.push({ mid: m.id, text: 'כדור פעיל בלי מינון' });
      if (!String(m.take_time || '').trim()) out.push({ mid: m.id, text: 'כדור פעיל בלי זמן נטילה' });
    });
    if (r.st.status === 'לוקח' && !act.length) out.push({ mid: null, text: 'סטטוס "לוקח" בלי אף כדור פעיל' });
    if (r.st.status === 'לא לוקח' && act.length) out.push({ mid: null, text: 'סטטוס "לא לוקח" עם כדור פעיל' });
    if (r.st.status === 'אמור לקחת ועדיין לא' && !r.meds.length) out.push({ mid: null, text: 'חסר שם הכדור שאמור לקחת' });
    return out;
  }

  // לא עודכן מעל חודש: העדכון האחרון של התלמיד ישן מ-31 יום (או שאין עדכון בכלל)
  function isStale(r) {
    if (!r.meds.length) return false;
    const ds = r.meds.map(m => daysSince(m.updated_on)).filter(x => x != null);
    if (!ds.length) return true;
    return Math.min.apply(null, ds) > STALE_DAYS;
  }

  function makeOverlay(title) {
    const ov = document.createElement('div'); ov.className = 'mds-ov';
    ov.innerHTML = '<div class="mds-card" role="dialog" aria-modal="true"><div class="mds-head"><h3></h3>' +
      '<button class="modal-x" aria-label="סגור"><i class="bi bi-x-lg"></i></button></div><div class="mds-body"></div></div>';
    ov.querySelector('h3').textContent = title;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
    // Esc סוגר רק את החלון העליון, לא את כל החלונות הפתוחים
    const onKey = e => { if (e.key !== 'Escape') return; const all = document.querySelectorAll('.mds-ov'); if (all[all.length - 1] === ov) { e.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    ov.querySelector('.modal-x').addEventListener('click', close);
    return { ov, body: ov.querySelector('.mds-body'), close };
  }

  // הסבר על תרופה מתוך window.cv3MedsInfo (אם יש התאמה לשם)
  function openInfo(medName) {
    const list = Array.isArray(window.cv3MedsInfo) ? window.cv3MedsInfo : [];
    const n = normName(medName);
    const it = list.find(x => (x.match || []).some(mm => n.includes(normName(mm))));
    const { body, close } = makeOverlay(it ? it.title : medName);
    const sec = (h, inner) => '<div class="mds-sec"><h4>' + esc(h) + '</h4>' + inner + '</div>';
    const p = v => '<p style="margin:0">' + esc(v || '—') + '</p>';
    const ul = arr => (arr && arr.length) ? '<ul style="margin:0;padding-right:20px">' + arr.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : p('');
    const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
    let html = '<div class="mds-banner">מידע כללי מעלון התרופה הרשמי. לא תחליף להוראות הרופא.</div>';
    const imgs = it && Array.isArray(it.images) ? it.images : [];
    if (imgs.length) {
      html += sec('תמונות', '<p style="margin:0 0 8px;font-size:13px">' + esc(IMG_NOTE) + '</p><div class="mds-imgs">' +
        imgs.map((x, i) => '<button type="button" class="mds-imgb" data-lb="' + i + '"><img src="' + esc(imgSrc(x.u)) + '" alt="' + esc(x.t) + '" loading="lazy"><span>' + esc(x.t) + '</span></button>').join('') +
        '</div>');
    }
    if (it) {
      if (it.brands && it.brands.length) html += '<p style="margin:0 0 10px"><b>שמות מסחריים:</b> ' + it.brands.map(x => esc(x)).join(', ') + '</p>';
      html += sec('מה זה', p(it.what)) + sec('למה נותנים', p(it.why)) + sec('איך זה פועל', p(it.how)) +
        sec('משך השפעה', p(it.duration)) +
        (Array.isArray(it.doses) && it.doses.length
          ? sec('מינונים (לפי העלון)', '<ul style="margin:0;padding-right:20px">' + it.doses.map((x, i) =>
              '<li>' + (i === 0 ? '<b>' + esc(x) + '</b>' : esc(x)) + '</li>').join('') + '</ul>')
          : '') +
        sec('תופעות לוואי נפוצות', ul(it.side)) + sec('מתי לפנות לרופא', ul(it.warn)) +
        sec('מקורות', (it.sources || []).map(s => '<a href="' + esc(safeUrl(s.u)) + '" target="_blank" rel="noopener">' + esc(s.t) + '</a>').join('<br>') || p(''));
      html += '<p style="font-size:12px;color:#64748b">נבדק לאחרונה: ' + esc(it.checked || '—') + '</p>';
    } else {
      html += '<p>אין עדיין הסבר לתרופה הזאת.</p>' +
        '<p><a href="https://israeldrugs.health.gov.il/#!/byDrug" target="_blank" rel="noopener">חיפוש במאגר התרופות של משרד הבריאות</a></p>';
    }
    body.innerHTML = html;
    body.querySelectorAll('[data-lb]').forEach(b => b.addEventListener('click', () => openLightbox(imgs, Number(b.dataset.lb))));
    return close;
  }

  // תמונות תרופה (כדור וקופסה) מתוך cv3MedsInfo[].images. לזיהוי בלבד.
  const IMG_NOTE = 'לזיהוי בלבד. תמיד לבדוק את השם והמינון על האריזה.';
  const okUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
  function medImgs(medName) {
    const list = Array.isArray(window.cv3MedsInfo) ? window.cv3MedsInfo : [];
    const n = normName(medName);
    const it = list.find(x => (x.match || []).some(mm => n.includes(normName(mm))));
    return it && Array.isArray(it.images) ? it.images : [];
  }
  // תמונת הכדור שמוצגת ממוזערת בטבלה: לפי מינון השורה, אחרת הראשונה של המותג, אחרת הראשונה של הרשומה
  function thumbFor(m) {
    const n = normName(m.name);
    const pills = medImgs(m.name).filter(x => x.kind === 'pill');
    if (!pills.length) return null;
    const ofBrand = pills.filter(x => x.brand && n.includes(normName(x.brand)));
    const dose = String(m.dose || '');
    const byDose = ofBrand.find(x => new RegExp('(^|[^0-9])' + String(x.strength) + '([^0-9]|$)').test(dose));
    return byDose || ofBrand[0] || pills[0];
  }
  function thumbBtn(m) {
    const t = thumbFor(m);
    return t ? '<button type="button" class="mds-thumb" data-thumb="' + m.id + '" title="הגדלת התמונה"><img src="' + esc(imgSrc(t.u)) + '" alt="' + esc(t.t) + '" loading="lazy"></button>' : '';
  }
  // הגדלה: חלון כהה עם התמונה, התווית, דפדוף בין תמונות התרופה וסגירה (Esc, רקע או X)
  function openLightbox(list, start) {
    if (!list || !list.length) return;
    let i = Math.max(0, Math.min(start || 0, list.length - 1));
    const lb = document.createElement('div');
    lb.className = 'mds-lb';
    lb.innerHTML = '<div class="mds-lb-in" role="dialog" aria-modal="true" aria-label="תמונה מוגדלת">' +
      '<button type="button" class="mds-lb-x" aria-label="סגירה">×</button>' +
      '<div class="mds-lb-note">' + esc(IMG_NOTE) + '</div>' +
      '<img class="mds-lb-img" alt="">' +
      '<div class="mds-lb-cap"></div>' +
      '<div class="mds-lb-nav"><button type="button" class="mds-lb-prev">התמונה הקודמת</button><span class="mds-lb-cnt"></span><button type="button" class="mds-lb-next">התמונה הבאה</button></div>' +
      '</div>';
    document.body.appendChild(lb);
    const img = lb.querySelector('.mds-lb-img');
    const cap = lb.querySelector('.mds-lb-cap');
    const cnt = lb.querySelector('.mds-lb-cnt');
    const prevB = lb.querySelector('.mds-lb-prev');
    const nextB = lb.querySelector('.mds-lb-next');
    const show = () => {
      const x = list[i];
      img.src = imgSrc(x.u);
      img.alt = x.t;
      cap.innerHTML = '<b>' + esc(x.t) + '</b><br>' + (x.kind === 'pill' ? 'כדור' : 'קופסה') + ' · ' +
        (x.il === false ? '<span class="mds-lb-warn">אריזה אמריקאית — בארץ עשויה להיראות אחרת</span>' : 'אריזה ישראלית') +
        '<br>מקור: <a href="' + esc(okUrl(x.srcUrl)) + '" target="_blank" rel="noopener">' + esc(x.src || '') + '</a>';
      cnt.textContent = (i + 1) + ' / ' + list.length;
      prevB.hidden = nextB.hidden = list.length < 2;
      cnt.hidden = list.length < 2;
    };
    const go = d => { i = (i + d + list.length) % list.length; show(); };
    const close = () => { lb.remove(); window.removeEventListener('keydown', onKey, true); };
    const onKey = e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(1);
      else if (e.key === 'ArrowRight') go(-1);
      else return;
      e.stopPropagation(); e.preventDefault();
    };
    // בשלב capture על window: לא מפעיל גם את סגירת חלון ההסבר שמתחתיו
    window.addEventListener('keydown', onKey, true);
    lb.querySelector('.mds-lb-x').addEventListener('click', close);
    prevB.addEventListener('click', () => go(-1));
    nextB.addEventListener('click', () => go(1));
    lb.addEventListener('click', e => { if (e.target === lb) close(); });
    show();
  }

  // פענוח הדבקה מאקסל: שם תלמיד, תרופה, מינון, זמן נטילה, הערות (מופרדים בטאב)
  function parsePaste(text, D) {
    const seen = {};
    return String(text || '').split(/\r?\n/).filter(l => l.trim()).map(line => {
      const c = line.split('\t').map(x => x.trim());
      const sname = (c[0] || '').replace(/\s+/g, ' ');
      const mname = c[1] || '', dose = c[2] || '', take = c[3] || '', notes = c[4] || '';
      const hits = D.studs.filter(s => nm(s).replace(/\s+/g, ' ').trim() === sname);
      const sid = hits.length === 1 ? hits[0].id : null;
      const x = { sname, mname, dose, take, notes, sid, existing: null, ok: false, reason: '' };
      if (!sid) { x.reason = hits.length > 1 ? 'שם כפול' : 'לא זוהה'; return x; }
      if (!mname) { x.reason = 'חסר שם תרופה'; return x; }
      const key = sid + '|' + normName(mname);
      if (seen[key]) { x.reason = 'שורה כפולה בהדבקה'; return x; }
      seen[key] = true;
      const same = D.meds.filter(m => m.student_id == sid && normName(m.name) === normName(mname));
      x.existing = same.find(m => m.active) || same[0] || null;
      x.ok = true;
      return x;
    });
  }

  // ───────── טבלה ─────────
  const CSS = `
  .mds-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
  .mds-chip{border:1px solid var(--line,#d1d5db);background:var(--card,#fff);border-radius:999px;padding:6px 14px;cursor:pointer;font:inherit;color:inherit}
  .mds-chip.on{background:var(--primary,#003048);color:#fff;border-color:var(--primary,#003048)}
  .mds-tbl{width:100%;border-collapse:collapse;font-size:14px;table-layout:fixed;min-width:0 !important}
  .mds-tbl thead{position:sticky;top:var(--appbar-h,64px);z-index:5;box-shadow:0 2px 0 var(--line,#d1d5db)}
  .mds-tbl th{background:var(--card,#fff);text-align:right;padding:6px 5px;border-bottom:2px solid var(--line,#d1d5db);white-space:normal;font-size:13px;overflow:hidden}
  .mds-tbl td{padding:6px 5px;border-bottom:1px solid var(--line,#e5e7eb);vertical-align:middle;overflow:hidden;height:38px}
  .mds-tbl tr.mds-first td{border-top:2px solid var(--line,#cbd5e1)}
  .mds-sortable{cursor:pointer;user-select:none}
  .mds-sortable:hover{background:#f1f5f9}
  .mds-arr{color:#334155;font-size:11px;margin-inline-start:2px}
  .mds-selc{text-align:center}
  .mds-selc input{margin:0;cursor:pointer}
  .mds-stu{cursor:pointer;color:var(--primary,#003048);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:inline-block;max-width:100%;vertical-align:middle}
  .mds-stu:hover{text-decoration:underline}
  .mds-chip-s{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;white-space:nowrap}
  .mds-ok{background:#dcfce7;color:#166534} .mds-off{background:#e5e7eb;color:#374151} .mds-warn{background:#fef3c7;color:#92400e} .mds-pend{background:#dbeafe;color:#1e40af}
  .mds-stop{text-decoration:line-through;color:#94a3b8}
  .mds-stale{background:#fff5f5}
  #main:has(#page-meds.active){max-width:none;padding-left:16px;padding-right:16px}
  .mds-wrap{overflow:visible !important;width:100%}
  .mds-1{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mds-nwrap{display:flex;align-items:center;gap:4px;min-width:0}
  .mds-nwrap .mds-1{flex:1;min-width:0}
  .mds-more{flex:none;border:0;background:#e0f2fe;color:#075985;border-radius:6px;padding:1px 6px;font:inherit;font-size:12px;cursor:pointer}
  .mds-thumb{flex:none;border:0;background:none;padding:0;margin-left:6px;vertical-align:middle;cursor:zoom-in;line-height:0}
  .mds-thumb img{height:24px;width:auto;max-width:40px;border-radius:50%;object-fit:cover;border:1px solid var(--line,#d1d5db);background:#fff}
  .mds-imgs{display:flex;flex-wrap:wrap;gap:10px}
  .mds-imgb{border:1px solid var(--line,#d1d5db);background:var(--card,#fff);border-radius:10px;padding:6px;width:150px;cursor:zoom-in;font:inherit;color:inherit;text-align:center}
  .mds-imgb img{width:100%;height:90px;object-fit:contain;display:block;background:#fff}
  .mds-imgb span{display:block;font-size:12px;margin-top:4px;line-height:1.3}
  .mds-lb{position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:270;display:flex;align-items:center;justify-content:center;padding:12px;overflow:auto}
  .mds-lb-in{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px;color:#fff;text-align:center;font-size:14px;max-width:100%;padding-top:10px}
  .mds-lb-img{max-width:90vw;max-height:72vh;object-fit:contain;background:#fff;border-radius:8px}
  .mds-lb-x{position:absolute;top:0;left:0;border:0;background:#fff;color:#111;width:36px;height:36px;border-radius:50%;font-size:22px;line-height:1;cursor:pointer}
  .mds-lb-note{background:#fef3c7;color:#78350f;padding:4px 12px;border-radius:8px;font-size:13px}
  .mds-lb-cap{line-height:1.6}
  .mds-lb-cap a{color:#bae6fd}
  .mds-lb-warn{background:#b45309;color:#fff;padding:1px 8px;border-radius:6px}
  .mds-lb-nav{display:flex;gap:12px;align-items:center}
  .mds-lb-nav button{border:1px solid #94a3b8;background:transparent;color:#fff;border-radius:999px;padding:6px 16px;font:inherit;cursor:pointer}
  td.mds-open .mds-1{white-space:pre-line}
  .mds-tbl td.mds-editing{position:relative;overflow:visible}
  .mds-ta{position:absolute;top:3px;right:2px;z-index:40;resize:none;overflow:auto;white-space:pre-wrap;word-break:break-word;
    font:inherit;line-height:1.5;padding:4px 6px;min-height:30px;box-shadow:0 6px 18px rgba(0,0,0,.18);background:var(--card,#fff)}
  td.mds-open .mds-nwrap{align-items:flex-start}
  .mds-ed{cursor:text} .mds-ed:hover{background:#f1f5f9;outline:1px dashed #94a3b8;outline-offset:-2px}
  .mds-in{width:100%;padding:4px 6px;font:inherit}
  .mds-ssel{border:0;border-radius:999px;padding:3px 8px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;max-width:100%}
  .mds-add{flex:none;border:1px solid var(--line,#cbd5e1);background:transparent;border-radius:6px;width:22px;height:22px;line-height:18px;padding:0;cursor:pointer;color:var(--primary,#003048)}
  .mds-same{color:#cbd5e1}
  .mds-warnm{color:#b45309;font-weight:700;cursor:help}
  .mds-empty{color:#94a3b8}
  .mds-hint{font-size:12px;color:#64748b;margin:4px 2px 6px}
  .mds-sortbar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;background:#f8fafc;border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:8px 10px;margin:6px 0;font-size:14px}
  .mds-sortbar label{display:flex;gap:6px;align-items:center;white-space:nowrap}
  .mds-sortbar select{width:auto;max-width:100%}
  .mds-sb-lbl{font-weight:600;color:#334155}
  .mds-group td{background:#eef2f7;font-weight:600;cursor:pointer;border-top:2px solid var(--line,#cbd5e1);white-space:normal}
  .mds-gc{font-weight:400;color:#64748b;font-size:12px}
  .mds-gt{color:#475569;display:inline-block;width:14px}
  .mds-menu-wrap{position:relative}
  .mds-menu{position:absolute;top:calc(100% + 4px);right:0;background:var(--card,#fff);border:1px solid var(--line,#d1d5db);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);padding:8px 10px;z-index:250;min-width:200px;display:flex;flex-direction:column;gap:6px}
  .mds-menu[hidden]{display:none}
  .mds-mi{display:flex;gap:6px;align-items:center;font-size:14px;cursor:pointer}
  .mds-bulk{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#e0f2fe;border-radius:10px;padding:8px 12px;margin:6px 0;font-size:14px}
  .mds-bulk[hidden]{display:none}
  .mds-bulk label{display:flex;gap:6px;align-items:center}
  .mds-undo{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#1e293b;color:#fff;border-radius:999px;padding:10px 16px;display:flex;gap:14px;align-items:center;z-index:300;box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:14px}
  .mds-undo-b{background:transparent;border:1px solid #93c5fd;color:#bfdbfe;border-radius:999px;padding:3px 12px;cursor:pointer;font:inherit}
  .mds-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:260;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px}
  .mds-card{background:var(--card,#fff);color:inherit;border-radius:14px;width:min(760px,100%);box-shadow:0 20px 50px rgba(0,0,0,.3)}
  .mds-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--line,#e5e7eb)}
  .mds-head h3{margin:0;font-size:18px}
  .mds-body{padding:16px 18px}
  .mds-ov .mds-rvtbl thead,.mds-ov .mds-rvhist thead{position:static}
  .mds-tbl.mds-rvtbl td{vertical-align:top;overflow-wrap:anywhere}
  .mds-rvtbl .mds-rvta{display:block;box-sizing:border-box;width:100%;min-width:0;max-width:100%;max-height:none;overflow:hidden;resize:none;line-height:1.55}
  .mds-rvtbl .mds-rvmeta{white-space:normal}
  .mds-rvtbl .btn-ghost{width:100%;padding-inline:4px;white-space:normal}
  .mds-rvhist td{white-space:pre-line;overflow-wrap:anywhere;vertical-align:top}
  @media screen and (max-width:900px){
    .mds-rvtbl,.mds-rvtbl tbody,.mds-rvtbl tr,.mds-rvtbl td{display:block;width:100%}
    .mds-rvtbl thead,.mds-rvtbl colgroup{display:none}
    .mds-tbl.mds-rvtbl td{height:auto;border-bottom:0;padding:3px 2px}
    .mds-rvtbl tr{border-bottom:2px solid var(--line,#cbd5e1);padding:8px 0}
    .mds-rvtbl .btn-ghost{width:auto}
  }
  .mds-banner{background:#fef9c3;border-radius:8px;padding:8px 10px;font-size:13px;margin-bottom:12px}
  .mds-sec{margin:0 0 18px;padding-bottom:14px;border-bottom:1px dashed var(--line,#e5e7eb)}
  .mds-sec h4{margin:0 0 8px;font-size:15px;color:var(--primary,#003048)}
  .mds-med{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:10px 12px;margin-bottom:8px;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap}
  .mds-med small{color:#475569;display:block;line-height:1.6}
  .mds-hist{max-height:320px;overflow:auto;border:1px solid var(--line,#e5e7eb);border-radius:10px}
  .mds-hist div{padding:8px 10px;border-bottom:1px solid var(--line,#f1f5f9);font-size:13px;line-height:1.6}
  .mds-hist div:last-child{border-bottom:0}
  .mds-hist time{color:#64748b;font-size:12px}
  .mds-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .mds-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
  .mds-form label{display:flex;flex-direction:column;gap:4px;font-size:13px}
  .mds-form .wide{grid-column:1/-1}
  @media (max-width:560px){ .mds-card{width:100%} .mds-form{grid-template-columns:1fr} }`;

  // תוספות סגנון: רשימות בחירה, שדה "הוספה", יום שישי, פגישות מעקב והדפסה
  const CSS_EXTRA = `
.mds-osel{max-width:100%}
.mds-addbox{display:inline-flex;gap:4px;align-items:center;margin-inline-start:4px;vertical-align:middle}
.mds-addbox input{width:150px}
.mds-fri{text-align:center}
.mds-fri input{width:16px;height:16px;cursor:pointer}
.mds-rvbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.mds-rvtbl textarea.mds-rvta{width:100%;min-width:0;resize:none;font-family:inherit;line-height:1.5}
.mds-rvst{font-size:12px;color:#64748b;display:block}
.mds-rvmeta{font-size:12px;color:#64748b;white-space:nowrap}
.mds-rvmeds{font-size:13px;min-width:160px}
.mds-rep-box{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;margin:0 2px 12px;background:#f8fafc}
.mds-rep-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.mds-rep-badge{background:#b91c1c;color:#fff;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:bold}
.mds-rep-none,.mds-rep-empty{font-size:12px;color:#64748b}
.mds-rep-item{border-top:1px solid #e2e8f0;padding:8px 2px}
.mds-rep-item.unread{background:#fff7ed;border-right:3px solid #b91c1c;padding-right:8px}
.mds-rep-item.out{background:#f1f5f9;border-right:3px solid #134F5C;padding-right:8px}
.mds-rep-meta{font-size:12px;color:#475569;line-height:1.6}
.mds-rep-subj{font-size:12px;color:#64748b;margin:2px 0}
.mds-rep-txt{white-space:pre-wrap;line-height:1.6;font-size:14px}
.mds-rep-test{background:#e0f2fe;color:#0369a1;border-radius:4px;padding:0 6px;font-size:11px}
.mds-rep-acts{margin-top:6px;display:flex;gap:6px;flex-wrap:wrap}
.mds-rep-compose{margin-top:6px}
.mds-rep-more summary{cursor:pointer;color:#134F5C;font-size:13px}
@media print{
  body.mds-print-rv *{visibility:hidden!important}
  body.mds-print-rv #mdsRvPrint,body.mds-print-rv #mdsRvPrint *{visibility:visible!important}
  body.mds-print-rv .mds-ov{position:static!important;background:none!important;box-shadow:none!important}
  body.mds-print-rv .mds-card{box-shadow:none!important;border:0!important;max-width:none!important}
  body.mds-print-rv #mdsRvPrint{position:absolute;left:0;top:0;width:100%}
  body.mds-print-rv .mds-rvtbl textarea{border:0;overflow:visible}
  @page{size:A4 landscape;margin:10mm}
}`;
  function style() {
    if (document.getElementById('mdsStyle')) return;
    const s = document.createElement('style'); s.id = 'mdsStyle'; s.textContent = CSS + CSS_EXTRA; document.head.appendChild(s);
  }

  // ───────── מיון וקיבוץ ─────────
  const STATUS_ORDER = ['לוקח', 'אמור לקחת ועדיין לא', 'לבדוק', 'לא לוקח'];
  const TAKE_ORDER = ['בוקר (עד 11:00)', 'צהריים (11:00-14:00)', 'אחה"צ ואילך', 'לא ידוע'];
  // lvl: 's' = ברמת התלמיד, 'm' = ברמת הכדור (לתלמיד — לפי הכדור המוביל)
  const SORT_KEYS = {
    first: { t: 'שם פרטי', lvl: 's', def: 1 },
    family: { t: 'שם משפחה', lvl: 's', def: 1 },
    class: { t: 'שיעור', lvl: 's', def: 1 },
    status: { t: 'סטטוס', lvl: 's', def: 1 },
    med: { t: 'תרופה', lvl: 'm', def: 1 },
    take: { t: 'זמן נטילה', lvl: 'm', def: 1 },
    dose: { t: 'מינון', lvl: 'm', def: 1 },
    hours: { t: 'שעות השפעה', lvl: 'm', def: 1 },
    updated: { t: 'עודכן לאחרונה', lvl: 'm', def: -1 },
    stale: { t: 'הכי פחות מעודכן', lvl: 's', def: -1 },
    issues: { t: 'מספר בעיות ברישום', lvl: 's', def: -1 },
    count: { t: 'מספר כדורים לתלמיד', lvl: 's', def: -1 },
  };
  const SORT_DEFAULT = { s1: 'class', s2: 'family', dir: 1, grp: '' };
  const GROUP_OPTS = [['', 'ללא'], ['class', 'שיעור'], ['status', 'סטטוס'], ['med', 'תרופה'], ['take', 'זמן נטילה']];
  const sortOpts = withNone => (withNone ? '<option value="">ללא</option>' : '') +
    Object.keys(SORT_KEYS).map(k => '<option value="' + k + '">' + esc(SORT_KEYS[k].t) + '</option>').join('');

  // זמן נטילה: "08:00", "8:30", "7", "בוקר", "צהריים", "אחה\"צ", "ערב". לא מזוהה = null
  function parseTime(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return null;
    const mm = /(\d{1,2})[:.](\d{2})/.exec(t);
    let h, min = 0;
    if (mm) { h = +mm[1]; min = +mm[2]; }
    else {
      const bare = /(\d{1,2})/.exec(t);
      if (bare) h = +bare[1];
      else if (/בוקר/.test(t)) return 7 * 60 + 30;
      else if (/ערב/.test(t)) return 19 * 60;
      else if (/אחה|אחר הצהריים|אחרי הצהריים/.test(t)) return 15 * 60;
      else if (/צהריים|צהרים/.test(t)) return 12 * 60 + 30;
      else return null;
    }
    if (!mm && h < 12 && /ערב|אחה|אחר הצהריים|אחרי הצהריים/.test(t)) h += 12;
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }
  function bucketOf(t) {
    const mins = parseTime(t);
    if (mins == null) return 'לא ידוע';
    if (mins < 11 * 60) return TAKE_ORDER[0];
    if (mins < 14 * 60) return TAKE_ORDER[1];
    return TAKE_ORDER[2];
  }
  // המספר הראשון בטקסט ("10 מ\"ג" = 10, "5+5" = 5). אין = null
  function firstNum(s) {
    const x = /\d+(?:[.,]\d+)?/.exec(String(s == null ? '' : s));
    return x ? parseFloat(x[0].replace(',', '.')) : null;
  }
  // השוואה: ריק תמיד בסוף (בכל כיוון). מספרים מספרית, טקסט בעברית
  function cmpV(a, b, dir) {
    const ea = a == null || a === '', eb = b == null || b === '';
    if (ea || eb) return ea === eb ? 0 : (ea ? 1 : -1);
    if (typeof a === 'number' && typeof b === 'number') return dir * (a - b);
    return dir * String(a).localeCompare(String(b), 'he', { numeric: true });
  }
  function lastDays(r) {
    const ds = r.meds.map(m => daysSince(m.updated_on)).filter(x => x != null);
    return ds.length ? Math.min.apply(null, ds) : null;
  }
  // ערך ברמת התלמיד
  function sv(k, r, iss) {
    switch (k) {
      case 'first': return r.s.name || '';
      case 'family': return r.s.family || '';
      case 'class': return r.cls || '';
      case 'status': { const i = STATUS_ORDER.indexOf(r.st.status); return i < 0 ? 99 : i; }
      case 'stale': { const d = lastDays(r); return d == null ? 99999 : d; }
      case 'issues': return iss[r.s.id].length;
      case 'count': return r.meds.length;
      default: return null;
    }
  }
  // ערך ברמת הכדור
  function mv(k, m) {
    switch (k) {
      case 'med': return m.name || '';
      case 'take': return parseTime(m.take_time);
      case 'dose': return firstNum(m.dose);
      case 'hours': return firstNum(m.hours);
      case 'updated': return m.updated_on || null;
      default: return null;
    }
  }
  // ערך של תלמיד לפי כדור מוביל: הכדור הפעיל הראשון לפי השדה (או מתוך כל הכדורים אם אין פעילים)
  function leadVal(k, r, dir) {
    const act = r.meds.filter(m => m.active);
    const pool = act.length ? act : r.meds;
    let bv = null, first = true;
    pool.forEach(m => { const v = mv(k, m); if (first || cmpV(v, bv, dir) < 0) { bv = v; first = false; } });
    return bv;
  }
  function orderStudents(list, iss, S) {
    const val = (k, r, dir) => (SORT_KEYS[k].lvl === 's' ? sv(k, r, iss) : leadVal(k, r, dir));
    const rows = list.map((r, i) => ({ r, i, a: val(S.s1, r, S.dir), b: S.s2 ? val(S.s2, r, 1) : null }));
    rows.sort((x, y) => cmpV(x.a, y.a, S.dir) || cmpV(x.b, y.b, 1) || (x.i - y.i));
    return rows.map(x => x.r);
  }
  // כדורים של תלמיד: לפי המיון אם הוא ברמת הכדור, אחרת פעילים קודם
  function orderMeds(meds, S) {
    const k1 = SORT_KEYS[S.s1].lvl === 'm' ? S.s1 : null;
    const k2 = S.s2 && SORT_KEYS[S.s2] && SORT_KEYS[S.s2].lvl === 'm' ? S.s2 : null;
    return meds.slice().sort((a, b) => {
      if (k1) { const c = cmpV(mv(k1, a), mv(k1, b), S.dir); if (c) return c; }
      if (k2) { const c = cmpV(mv(k2, a), mv(k2, b), 1); if (c) return c; }
      return (b.active - a.active) || (a.id - b.id);
    });
  }
  function orderGroups(groups, S) {
    if (S.grp === 'take') return groups.slice().sort((a, b) => TAKE_ORDER.indexOf(a.key) - TAKE_ORDER.indexOf(b.key));
    if (S.grp === 'status') return groups.slice().sort((a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key));
    return groups.slice().sort((a, b) => ((a.key === '~none') - (b.key === '~none')) ||
      (S.dir * String(a.label).localeCompare(String(b.label), 'he', { numeric: true })));
  }

  // ───────── תגובות מהורים למייל הכדורים (migration_meds_replies) ─────────
  // הנתונים מההורים הם לא מהימנים: כל טקסט עובר esc, ובלי innerHTML לטקסט שלהם.
  const REP_PREVIEW = 300;
  const REP_SELECT = '*,med_parent_mail_log(subject,is_test,recipients,gmail_thread_ids)';
  async function repPost(payload) {
    const gasUrl = window.CV3 && window.CV3.GAS_URL;
    if (!gasUrl) throw new Error('כתובת השרת לא הוגדרה');
    const sess = await window.sb.auth.getSession();
    const jwt = sess && sess.data && sess.data.session && sess.data.session.access_token;
    if (!jwt) throw new Error('החיבור פג. התחבר מחדש.');
    const r = await fetch(gasUrl, {
      method: 'POST',
      // text/plain כדי להימנע מ-CORS preflight (Apps Script חוסם OPTIONS)
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ token: jwt }, payload)),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  }
  // "אבא" / "אמא" / "כתובת אחרת", לפי כתובת השולח מול רשומת התלמיד
  function repRoleOf(row, stud) {
    const reg = (stud && stud.reg) || {};
    const f = String(reg['אימייל אב'] || '').trim().toLowerCase();
    const m = String((stud && stud.mother_email) || reg['אימייל אם'] || '').trim().toLowerCase();
    const e = String(row.from_email || '').toLowerCase();
    if (e && e === f) return 'אבא';
    if (e && e === m) return 'אמא';
    return 'כתובת אחרת';
  }
  // מייל משותף (שרשור אחד לשני ההורים): המענה יוצא גם להורה השני בעותק. אותו כלל נאכף בשרת.
  function repCcOf(row) {
    const lg = row.med_parent_mail_log || {};
    const rec = lg.recipients || [];
    if (rec.length < 2 || (lg.gmail_thread_ids || []).length !== 1) return [];
    const e = String(row.from_email || '').toLowerCase();
    return rec.filter(a => String(a).toLowerCase() !== e);
  }
  function repTextHtml(text) {
    const t = String(text || '');
    if (!t) return '<i style="color:#94a3b8">(ללא טקסט)</i>';
    if (t.length <= REP_PREVIEW) return '<div class="mds-rep-txt">' + esc(t) + '</div>';
    return '<div class="mds-rep-txt">' + esc(t.slice(0, REP_PREVIEW)) + '…</div>' +
      '<details class="mds-rep-more"><summary>המשך</summary><div class="mds-rep-txt">' + esc(t.slice(REP_PREVIEW)) + '</div></details>';
  }
  // השרשור המלא: המייל המקורי, התגובות מההורים והמענים מהלשונית, לפי זמן
  async function openThreadModal(logId) {
    const ov = makeOverlay('השרשור המלא');
    ov.body.innerHTML = '<div class="mds-rep-empty">טוען…</div>';
    try {
      const [o, reps, outs] = await Promise.all([
        window.sb.from('med_parent_mail_log').select('*').eq('id', logId).maybeSingle(),
        window.sb.from('med_parent_replies').select('*').eq('log_id', logId),
        window.sb.from('med_parent_mail_log').select('*').eq('reply_to_log_id', logId),
      ]);
      if (o.error) throw new Error(o.error.message);
      if (reps.error) throw new Error(reps.error.message);
      if (outs.error) throw new Error(outs.error.message);
      const items = [];
      if (o.data) items.push({ t: o.data.created_at, who: 'מהמכינה', line: o.data.is_test ? 'כתובת בדיקה' : 'נשלח אל: ' + (o.data.recipients || []).join(', '),
        subj: o.data.subject, body: o.data.body, cls: 'out' });
      (reps.data || []).forEach(x => items.push({ t: x.received_at, who: 'מההורה', line: (x.from_name ? x.from_name + ' ' : '') + x.from_email,
        subj: '', body: x.body_text, cls: 'in' }));
      (outs.data || []).forEach(x => items.push({ t: x.created_at, who: 'מענה מהמכינה', line: 'נשלח אל: ' + (x.recipients || []).join(', '),
        subj: x.subject, body: x.body, cls: 'out' }));
      items.sort((a, b) => new Date(a.t) - new Date(b.t));
      ov.body.innerHTML = items.length ? items.map(it => '<div class="mds-rep-item ' + it.cls + '"><div class="mds-rep-meta"><b>' + esc(it.who) + '</b> · ' +
        esc(fmtTs(it.t)) + '<br><span dir="ltr">' + esc(it.line) + '</span></div>' + (it.subj ? '<div class="mds-rep-subj"><b>' + esc(it.subj) + '</b></div>' : '') +
        repTextHtml(it.body) + '</div>').join('') : '<div class="mds-rep-empty">אין תגובות</div>';
    } catch (e) { ov.body.innerHTML = '<div class="mds-rep-empty">השרשור לא נטען: ' + esc(e.message) + '</div>'; }
  }
  // מענה מהלשונית: הכתובת נקבעת בשרת (רק באותו שרשור). כאן רק הטקסט ומזהה התגובה.
  async function sendRepReply(row, text) {
    if (!text) { window.UI.toast('כתבו טקסט למענה', 'err'); return false; }
    const ok = await window.UI.confirm(esc('לשלוח את המענה?\nיצא אל: ' + [row.from_email].concat(repCcOf(row)).join(', ') + '\n\n' + text.slice(0, 300)));
    if (!ok) return false;
    const j = await repPost({ action: 'medsReply', log_id: row.log_id, reply_id: row.id, body: text });
    window.UI.toast('המענה נשלח אל ' + (j.to || row.from_email));
    return true;
  }

  async function render(page) {
    style();
    page.innerHTML = '<div class="page-head"><button class="back" onclick="showPage(\'home\')">→ חזרה לתפריט</button>' +
      '<h2>כדורים</h2><div class="head-actions"><button class="btn-ghost sm" id="mdsMails"><i class="bi bi-envelope"></i> מיילים להורים</button><button class="btn-ghost sm" id="mdsRev"><i class="bi bi-journal-text"></i> פגישות מעקב</button><button class="btn-ghost sm" id="mdsImport"><i class="bi bi-clipboard"></i> הדבקה מאקסל</button>' +
      '<button class="btn-ghost sm" id="mdsXls"><i class="bi bi-download"></i> ייצוא לאקסל</button></div></div>' +
      '<div class="demo-note" style="margin:0 2px 10px"><i class="bi bi-shield-lock"></i> מידע רפואי — גישה למנהל ולמי שמורשה לנהל כדורים. כל שינוי נרשם ביומן.</div>' +
      '<div id="mdsReplies"></div>' +
      '<div class="mds-filters" id="mdsChips"></div>' +
      '<div class="mds-sortbar" id="mdsSortBar"><span class="mds-sb-lbl">סדר ותצוגה:</span>' +
      '<label>מיין לפי <select class="inp mb0" id="mdsS1">' + sortOpts(false) + '</select></label>' +
      '<button class="btn-ghost sm" id="mdsDir" type="button" title="כיוון המיון">↑</button>' +
      '<label>ואחר כך לפי <select class="inp mb0" id="mdsS2">' + sortOpts(true) + '</select></label>' +
      '<label>קבץ לפי <select class="inp mb0" id="mdsG">' + GROUP_OPTS.map(o => '<option value="' + o[0] + '">' + esc(o[1]) + '</option>').join('') + '</select></label>' +
      '<button class="btn-ghost sm" id="mdsReset" type="button">איפוס</button></div>' +
      '<div class="mds-filters"><select class="inp mb0" id="mdsCls"><option value="">כל השיעורים</option></select>' +
      '<input type="search" class="inp mb0" id="mdsQ" placeholder="חיפוש תלמיד / תרופה…">' +
      '<div class="mds-menu-wrap"><button class="btn-ghost sm" id="mdsColsBtn"><i class="bi bi-layout-three-columns"></i> עמודות</button>' +
      '<div class="mds-menu" id="mdsColsMenu" hidden></div></div></div>' +
      '<div class="count-line" id="mdsCount"></div>' +
      '<div class="mds-bulk" id="mdsBulk" hidden></div>' +
      '<div class="mds-hint"><i class="bi bi-pencil"></i> לוחצים על תא כדי לערוך. Tab ו-Shift+Tab עוברים לתא הבא והקודם, החצים למעלה ולמטה עוברים לשורה, וכולם שומרים. Enter שומר, Esc מבטל. לחיצה על כותרת עמודה ממיינת.</div>' +
      '<div class="table-wrap mds-wrap"><table class="mds-tbl"><thead id="mdsHead"></thead><tbody id="mdsBody"></tbody></table></div>' +
      '<datalist id="mdsNames"></datalist>';
    // גובה הפס העליון (appbar) כדי שכותרת הטבלה תיצמד מתחתיו
    try {
      const syncBarH = () => { const b = document.querySelector('.appbar'); if (b) document.documentElement.style.setProperty('--appbar-h', b.offsetHeight + 'px'); };
      syncBarH();
      if (!window.__mdsBarHook) { window.__mdsBarHook = 1; window.addEventListener('resize', syncBarH); }
    } catch (e) {}

    let D = null, filter = 'הכל', cls = '', q = '', probOnly = false, hideStopped = false;
    // מיון וקיבוץ: נשמרים ב-localStorage (try/catch)
    let S = Object.assign({}, SORT_DEFAULT);
    try {
      const x = JSON.parse(localStorage.getItem('cv3.mdsSort') || 'null');
      if (x && SORT_KEYS[x.s1]) {
        S.s1 = x.s1; S.s2 = x.s2 && SORT_KEYS[x.s2] ? x.s2 : '';
        S.dir = x.dir === -1 ? -1 : 1;
        S.grp = GROUP_OPTS.some(o => o[0] === x.grp) ? x.grp : '';
      }
    } catch (_) { S = Object.assign({}, SORT_DEFAULT); }
    const collapsed = new Set();
    const saveSort = () => { try { localStorage.setItem('cv3.mdsSort', JSON.stringify({ s1: S.s1, s2: S.s2, dir: S.dir, grp: S.grp })); } catch (_) { /* בלי שמירה — הכל עדיין עובד */ } };
    const syncBar = () => {
      if (!$('#mdsS1')) return;
      $('#mdsS1').value = S.s1; $('#mdsS2').value = S.s2; $('#mdsG').value = S.grp;
      const d = $('#mdsDir'); d.textContent = S.dir === 1 ? '↑' : '↓';
      d.title = S.dir === 1 ? 'סדר עולה (לחצו להפוך)' : 'סדר יורד (לחצו להפוך)';
    };
    const flags = { stale: false, week: false };
    const openNotes = new Set();
    const selected = new Set();
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (_) { prefs = {}; }
    const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (_) { /* בלי שמירה — הכל עדיין עובד */ } };
    const isOn = c => (prefs[c.k] !== undefined ? !!prefs[c.k] : c.def !== false);
    const visibleCols = () => COLS.filter(c => c.fixed || isOn(c));
    const $ = sel => page.querySelector(sel);

    async function reload() {
      try { D = await loadAll(); }
      catch (e) { window.UI.toast('טעינת הכדורים נכשלה: ' + e.message, 'err'); return; }
      try { await loadCatalogOpts(); }
      catch (e) { window.UI.toast(e.message || 'טעינת הקטלוג נכשלה', 'err'); }
      const sel = $('#mdsCls');
      if (!sel.dataset.ready) {
        sel.innerHTML = '<option value="">כל השיעורים</option>' + D.classes.map(c => '<option value="' + c.id + '">' + esc(c.name) + '</option>').join('');
        sel.dataset.ready = '1';
      }
      fillNames();
      draw();
    }

    // ───────── תיבת "תגובות מהורים" בראש הלשונית ─────────
    let repList = null, repErr = '', repShowAll = false;
    let repOpen = true;
    try { repOpen = localStorage.getItem('cv3.mdsRepOpen') !== '0'; } catch (_) { repOpen = true; }
    function repItemHtml(x) {
      const st = D.studs.find(s => s.id == x.student_id);
      const lg = x.med_parent_mail_log || {};
      return '<div class="mds-rep-item' + (x.is_read ? '' : ' unread') + '" data-rep-id="' + x.id + '">' +
        '<div class="mds-rep-meta"><b>' + esc(sName(x.student_id)) + '</b> · ' + esc(repRoleOf(x, st)) + ' · <span dir="ltr">' + esc(x.from_email) + '</span> · ' +
        esc(fmtTs(x.received_at)) + (lg.is_test ? ' <span class="mds-rep-test">בדיקה</span>' : '') +
        (x.is_read ? '' : ' <span class="mds-rep-badge">חדש</span>') + '</div>' +
        '<div class="mds-rep-subj">על: ' + esc(lg.subject || '') + '</div>' +
        repTextHtml(x.body_text) +
        '<div class="mds-rep-acts">' + (x.is_read ? '' : '<button class="btn-ghost sm" data-rep="read">סמן כנקרא</button>') +
          '<button class="btn-ghost sm" data-rep="reply">השב</button>' +
          '<button class="btn-ghost sm" data-rep="thread">השרשור המלא</button></div>' +
        '<div class="mds-rep-compose" hidden><textarea class="inp mb0" rows="3" style="width:100%"></textarea>' +
          '<div class="mds-row" style="margin-top:6px"><button class="btn-primary sm" data-rep="send">שליחת המענה</button>' +
          '<button class="btn-ghost sm" data-rep="cancel">ביטול</button></div></div>' +
        '</div>';
    }
    function drawRepliesBox() {
      const box = $('#mdsReplies'); if (!box || !D) return;
      if (!repList) { box.innerHTML = '<div class="mds-rep-box"><div class="mds-rep-empty">התגובות לא נטענו: ' + esc(repErr) + '</div></div>'; return; }
      const unread = repList.filter(x => !x.is_read).length;
      const head = '<div class="mds-rep-head"><button class="btn-ghost sm" data-rep="tog">' + (repOpen ? '▾' : '▸') + ' תגובות מהורים</button> ' +
        (unread ? '<span class="mds-rep-badge">' + unread + ' לא נקראו</span>' : '<span class="mds-rep-none">אין תגובות חדשות</span>') +
        ' <button class="btn-ghost sm" data-rep="refresh"><i class="bi bi-arrow-clockwise"></i> רענון</button></div>';
      let inner = '';
      if (repOpen && repList.length) {
        const shown = repShowAll ? repList : repList.slice(0, 30);
        inner = shown.map(repItemHtml).join('') +
          (!repShowAll && repList.length > 30 ? '<button class="btn-ghost sm" data-rep="more">הצג את כל ' + repList.length + '</button>' : '');
      }
      box.innerHTML = '<div class="mds-rep-box">' + head + inner + '</div>';
    }
    async function loadRepliesBox() {
      const box = $('#mdsReplies'); if (!box) return;
      if (!live()) { box.innerHTML = ''; return; }
      try {
        const r = await window.sb.from('med_parent_replies').select(REP_SELECT)
          .order('received_at', { ascending: false }).limit(200);
        if (r.error) throw new Error(r.error.message);
        repList = r.data || [];
      } catch (e) { repList = null; repErr = e.message || ''; }
      drawRepliesBox();
    }
    async function refreshReplies() {
      try {
        const j = await repPost({ action: 'medsSyncReplies' });
        if (j.added) window.UI.toast('נמצאו ' + j.added + ' תגובות חדשות');
        if (j.errors && j.errors.length) window.UI.toast(j.errors.join(' · '), 'err');
      } catch (e) { window.UI.toast('רענון מההורים נכשל: ' + e.message, 'err'); }
      await loadRepliesBox();
    }
    async function markRepRead(x) {
      try {
        const r = await window.sb.rpc('med_reply_mark_read', { p_id: x.id });
        if (r.error) throw new Error(r.error.message);
        x.is_read = true; drawRepliesBox();
      } catch (e) { window.UI.toast('הסימון נכשל: ' + e.message, 'err'); }
    }
    function bindRepliesBox() {
      const box = $('#mdsReplies'); if (!box || box.dataset.bound) return; box.dataset.bound = '1';
      box.addEventListener('click', async e => {
        const btn = e.target.closest('[data-rep]'); if (!btn) return;
        const kind = btn.dataset.rep;
        if (kind === 'tog') { repOpen = !repOpen; try { localStorage.setItem('cv3.mdsRepOpen', repOpen ? '1' : '0'); } catch (_) {} drawRepliesBox(); return; }
        if (kind === 'refresh') { await refreshReplies(); return; }
        if (kind === 'more') { repShowAll = true; drawRepliesBox(); return; }
        const item = btn.closest('[data-rep-id]'); if (!item) return;
        const x = (repList || []).find(r => String(r.id) === item.dataset.repId); if (!x) return;
        await repItemAct(kind, btn, item, x, refreshReplies);
      });
    }
    // הכפתורים שעל תגובה של הורה: משותף לתיבה שבראש הלשונית ולפאנל המיילים
    async function repItemAct(kind, btn, item, x, afterSend) {
      const comp = item.querySelector('.mds-rep-compose');
      if (kind === 'read') { await markRepRead(x); return; }
      if (kind === 'reply') { comp.hidden = !comp.hidden; if (!comp.hidden) comp.querySelector('textarea').focus(); return; }
      if (kind === 'cancel') { comp.hidden = true; return; }
      if (kind === 'thread') { openThreadModal(x.log_id); return; }
      if (kind === 'send') {
        const ta = comp.querySelector('textarea'); const text = ta.value.trim();
        btn.disabled = true;
        try { if (await sendRepReply(x, text)) { ta.value = ''; await afterSend(); } }
        catch (err) { window.UI.toast(err.message || 'המענה נכשל', 'err'); }
        finally { btn.disabled = false; }
      }
    }

    // ───────── פאנל "מיילים להורים": כל מה שנשלח וכל מה שהתקבל, מכל התלמידים ─────────
    const MAIL_MAX = 500;
    const MAIL_ST = { sent: 'נשלח', partial: 'נשלח חלקית', failed: 'השליחה נכשלה', sending: 'לא הושלם' };
    async function openMailPanel() {
      const { ov, body } = makeOverlay('מיילים להורים');
      ov.querySelector('.mds-card').style.width = 'min(920px,100%)';
      if (!live()) { body.innerHTML = '<div class="mds-rep-empty">במצב הדגמה אין יומן מיילים.</div>'; return; }
      let outs = [], ins = [], view = 'all', find = '', tests = false, err = '', loaded = false;
      body.innerHTML = '<div class="mds-filters" id="mpChips"></div>' +
        '<div class="mds-filters"><input type="search" class="inp mb0" id="mpQ" placeholder="חיפוש תלמיד, כתובת או טקסט…">' +
        '<label style="display:inline-flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" id="mpTests"> להציג גם מיילי בדיקה</label>' +
        '<button class="btn-ghost sm" id="mpRefresh"><i class="bi bi-arrow-clockwise"></i> רענון</button></div>' +
        '<div class="count-line" id="mpCount"></div><div id="mpList"><div class="mds-rep-empty">טוען…</div></div>';
      const $p = s => body.querySelector(s);
      const isTestIn = x => !!(x.med_parent_mail_log || {}).is_test;
      function outHtml(x) {
        const n = (x.recipients || []).length;
        return '<div class="mds-rep-item out"><div class="mds-rep-meta"><b>' + (x.reply_to_log_id ? 'מענה שנשלח' : 'נשלח') + '</b> · <b>' + esc(sName(x.student_id) || 'תלמיד שאינו ברשימה') + '</b> · ' +
          esc(fmtTs(x.created_at)) + (x.is_test ? ' <span class="mds-rep-test">בדיקה</span>' : '') +
          (x.urgent ? ' · <b style="color:#b91c1c">דחוף</b>' : '') +
          (x.status === 'sent' ? '' : ' · <b style="color:#b91c1c">' + esc(MAIL_ST[x.status] || x.status || '') + '</b>') +
          '<br>אל: <span dir="ltr">' + esc((x.recipients || []).join(', ')) + '</span>' +
          (n > 1 && (x.gmail_thread_ids || []).length === 1 ? ' (מייל אחד משותף)' : '') + '</div>' +
          '<div class="mds-rep-subj"><b>' + esc(x.subject) + '</b></div>' + repTextHtml(x.body) +
          '<div class="mds-rep-acts"><button class="btn-ghost sm" data-mp-thread="' + (x.reply_to_log_id || x.id) + '">השרשור המלא</button></div></div>';
      }
      function drawPanel() {
        if (!body.isConnected || !loaded) return;
        if (err) { $p('#mpList').innerHTML = '<div class="mds-rep-empty">המיילים לא נטענו: ' + esc(err) + '</div>'; return; }
        const o = outs.filter(x => tests || !x.is_test), i = ins.filter(x => tests || !isTestIn(x));
        const unread = i.filter(x => !x.is_read);
        $p('#mpChips').innerHTML = [['all', 'הכול', o.length + i.length], ['out', 'נשלחו', o.length], ['in', 'התקבלו', i.length], ['new', 'לא נקראו', unread.length]]
          .map(c => '<button class="mds-chip' + (view === c[0] ? ' on' : '') + '" data-mp-view="' + c[0] + '">' + c[1] + ' (' + c[2] + ')</button>').join('');
        let items = [];
        if (view === 'all' || view === 'out') items = items.concat(o.map(x => ({ t: x.created_at, x, out: true })));
        if (view !== 'out') items = items.concat((view === 'new' ? unread : i).map(x => ({ t: x.received_at, x, out: false })));
        if (find) items = items.filter(it => [sName(it.x.student_id), it.x.subject, it.x.body, it.x.body_text, it.x.from_email, it.x.from_name,
          (it.x.recipients || []).join(' '), (it.x.med_parent_mail_log || {}).subject].join(' ').toLowerCase().includes(find));
        items.sort((a, b) => new Date(b.t) - new Date(a.t));
        $p('#mpCount').textContent = 'מוצגים ' + items.length + ' מיילים, מהחדש לישן' +
          (outs.length >= MAIL_MAX || ins.length >= MAIL_MAX ? ' (נטענו רק ' + MAIL_MAX + ' האחרונים מכל סוג)' : '');
        $p('#mpList').innerHTML = items.length ? items.map(it => it.out ? outHtml(it.x) : repItemHtml(it.x)).join('')
          : '<div class="mds-rep-empty">אין מיילים להצגה</div>';
      }
      async function loadPanel() {
        try {
          const [a, b] = await Promise.all([
            window.sb.from('med_parent_mail_log').select('*').order('created_at', { ascending: false }).limit(MAIL_MAX),
            window.sb.from('med_parent_replies').select(REP_SELECT).order('received_at', { ascending: false }).limit(MAIL_MAX),
          ]);
          if (a.error) throw new Error(a.error.message);
          if (b.error) throw new Error(b.error.message);
          outs = a.data || []; ins = b.data || []; err = '';
        } catch (e) { err = e.message || 'שגיאה'; }
        loaded = true; drawPanel();
      }
      const refreshPanel = async () => { await refreshReplies(); await loadPanel(); };
      $p('#mpQ').addEventListener('input', e => { find = (e.target.value || '').trim().toLowerCase(); drawPanel(); });
      $p('#mpTests').addEventListener('change', e => { tests = e.target.checked; drawPanel(); });
      body.addEventListener('click', async e => {
        const v = e.target.closest('[data-mp-view]'); if (v) { view = v.dataset.mpView; drawPanel(); return; }
        const th = e.target.closest('[data-mp-thread]'); if (th) { openThreadModal(Number(th.dataset.mpThread)); return; }
        const rf = e.target.closest('#mpRefresh');
        if (rf) { rf.disabled = true; try { await refreshPanel(); } finally { rf.disabled = false; } return; }
        const btn = e.target.closest('[data-rep]'); if (!btn) return;
        const item = btn.closest('[data-rep-id]'); if (!item) return;
        const x = ins.find(r => String(r.id) === item.dataset.repId); if (!x) return;
        await repItemAct(btn.dataset.rep, btn, item, x, refreshPanel);
        if (btn.dataset.rep === 'read') {
          const y = (repList || []).find(r => r.id === x.id); if (y && x.is_read) { y.is_read = true; drawRepliesBox(); }
          drawPanel();
        }
      });
      await loadPanel();
    }

    // רשימת שמות תרופות להשלמה: ייחודיים, לפי שכיחות
    function fillNames() {
      const cnt = {}, disp = {};
      D.meds.forEach(m => {
        const n = String(m.name || '').trim(); if (!n) return;
        const k = normName(n); cnt[k] = (cnt[k] || 0) + 1; if (!disp[k]) disp[k] = n;
      });
      const names = Object.keys(cnt).sort((a, b) => (cnt[b] - cnt[a]) || disp[a].localeCompare(disp[b], 'he'));
      $('#mdsNames').innerHTML = names.map(k => '<option value="' + esc(disp[k]) + '"></option>').join('');
    }

    function rowsFor() {
      const byId = {}; D.classes.forEach(c => byId[c.id] = c.name);
      const cn = s => byId[s.class_id] || 'ללא שיעור';
      const studs = D.studs.slice().sort((a, b) =>
        String(cn(a)).localeCompare(String(cn(b)), 'he') ||
        String(a.family || '').localeCompare(String(b.family || ''), 'he') ||
        String(a.name || '').localeCompare(String(b.name || ''), 'he'));
      return studs.map(s => {
        const st = statusOf(s.id, D.statuses, D.meds);
        const meds = D.meds.filter(m => m.student_id == s.id).sort((a, b) => (b.active - a.active) || (a.id - b.id));
        return { s, cls: cn(s), st, meds };
      });
    }

    function sName(sid) { const s = D.studs.find(x => x.id == sid); return s ? nm(s) : ''; }

    // ───────── ציור ─────────
    function draw() {
      const all = rowsFor();
      const iss = {};
      all.forEach(r => { iss[r.s.id] = issuesOf(r); });
      const counts = { 'הכל': all.length };
      STATUSES.forEach(x => counts[x] = all.filter(r => r.st.status === x).length);
      const probCount = all.filter(r => iss[r.s.id].length).length;
      $('#mdsChips').innerHTML =
        ['הכל'].concat(STATUSES).map(x => '<button class="mds-chip' + (filter === x ? ' on' : '') + '" data-f="' + esc(x) + '">' + esc(x) + ' (' + counts[x] + ')</button>').join('') +
        '<button class="mds-chip' + (flags.stale ? ' on' : '') + '" data-flag="stale">לא עודכן מעל חודש</button>' +
        '<button class="mds-chip' + (flags.week ? ' on' : '') + '" data-flag="week">שונה השבוע</button>' +
        '<button class="mds-chip' + (probOnly ? ' on' : '') + '" data-prob="1">בעיות ברישום (' + probCount + ')</button>' +
        '<button class="mds-chip' + (hideStopped ? ' on' : '') + '" data-hide="1">הסתר כדורים שהופסקו</button>';

      const list = all.filter(r => {
        if (filter !== 'הכל' && r.st.status !== filter) return false;
        if (cls && String(r.s.class_id) !== cls) return false;
        if (q && ![nm(r.s), r.meds.map(m => m.name).join(' ')].join(' ').includes(q)) return false;
        if (flags.stale && !isStale(r)) return false;
        if (flags.week && !r.meds.some(m => { const d = daysSince(m.updated_on); return d != null && d <= 7; })) return false;
        if (probOnly && !iss[r.s.id].length) return false;
        return true;
      });
      $('#mdsCount').textContent = 'מוצגים ' + list.length + ' מתוך ' + all.length + ' תלמידים';

      const vis = visibleCols();
      const has = k => vis.some(c => c.k === k);
      const total = SEL_W + vis.reduce((a, c) => a + c.w, 0);
      const pct = w => (Math.round(w / total * 1000) / 10) + '%';
      $('#mdsHead').innerHTML = '<tr><th class="mds-selc" style="width:' + pct(SEL_W) + '"></th>' + vis.map(c => {
        const arrow = c.sort && c.sort === S.s1 ? (S.dir === 1 ? ' <span class="mds-arr">▲</span>' : ' <span class="mds-arr">▼</span>') : '';
        return '<th' + (c.sort ? ' class="mds-sortable" data-sort="' + c.sort + '"' : '') + ' style="width:' + pct(c.w) + '">' + esc(c.t) + arrow + '</th>';
      }).join('') + '</tr>';

      // סדר התלמידים לפי מיון ראשי ומשני; ואז שורה לכל כדור (או שורה ריקה לתלמיד בלי כדורים)
      const ordered = orderStudents(list, iss, S);
      const lines = [];
      ordered.forEach(r => {
        const meds = orderMeds(hideStopped ? r.meds.filter(m => m.active) : r.meds, S);
        if (!r.meds.length) lines.push({ r, m: null });
        else if (!meds.length) lines.push({ r, m: null, hidden: true });
        else meds.forEach(m => lines.push({ r, m }));
      });
      // קיבוץ: כל כדור הולך לקבוצה שלו (תלמיד עם שתי תרופות מופיע בשתי הקבוצות)
      const gOf = ln => {
        if (S.grp === 'class') return { key: ln.r.cls, label: ln.r.cls };
        if (S.grp === 'status') return { key: ln.r.st.status, label: ln.r.st.status };
        if (S.grp === 'med') return ln.m ? { key: normName(ln.m.name), label: ln.m.name } : { key: '~none', label: 'ללא כדור פעיל' };
        if (S.grp === 'take') { const b = ln.m ? bucketOf(ln.m.take_time) : 'לא ידוע'; return { key: b, label: b }; }
        return { key: '', label: '' };
      };
      const gmap = new Map();
      lines.forEach(ln => {
        const g = gOf(ln);
        if (!gmap.has(g.key)) gmap.set(g.key, { key: g.key, label: g.label, lines: [] });
        gmap.get(g.key).lines.push(ln);
      });
      const groups = orderGroups(Array.from(gmap.values()), S);

      function rowHtml(ln, occ) {
        const { r, m } = ln;
        const sid = r.s.id;
        const sIss = iss[sid].filter(x => x.mid == null);
        const mIss = m ? iss[sid].filter(x => x.mid === m.id) : [];
        const selCell = '<td class="mds-selc">' + (occ ? '<input type="checkbox" data-sel="' + sid + '"' + (selected.has(sid) ? ' checked' : '') + '>' : '') + '</td>';
        const nameCell = '<td><div class="mds-nwrap"><div class="mds-1"><span class="mds-stu" data-open="' + sid + '" title="' + esc(r.cls) + '">' + esc(nm(r.s)) + '</span>' +
          (occ && sIss.length ? ' <span class="mds-warnm" title="' + esc(sIss.map(x => x.text).join('\n')) + '">⚠</span>' : '') + '</div>' +
          (occ ? '<button class="mds-add" data-add="' + sid + '" title="הוספת כדור">+</button>' : '') + '</div></td>';
        const stSel = '<select class="mds-ssel ' + (STATUS_CLS[r.st.status] || '') + '" data-st="' + sid + '" title="' + esc(r.st.note || '') + '">' +
          stOptions(r.st.status) + '</select>';
        const stCell = '<td>' + (occ ? stSel : '<span class="mds-same">〃</span>') + '</td>';
        const trCls = (occ ? 'mds-first' : '');

        if (!m) {
          const msg = r.meds.length ? 'כל הכדורים מוסתרים (הופסקו)' : 'אין רישום כדור. לחיצה על + מוסיפה';
          const medIdx = vis.findIndex(c => c.k === 'med');
          return '<tr class="' + trCls + '">' + selCell + nameCell + (has('status') ? stCell : '') +
            '<td colspan="' + (vis.length - medIdx) + '" class="mds-empty">' + msg + '</td></tr>';
        }

        const ed = (k, text) => '<td class="mds-ed" data-ed="' + k + '" data-id="' + m.id + '" title="' + esc(text || '') + '"><div class="mds-1">' + esc(text || '—') + '</div></td>';
        const extra = [];
        if (!has('take_how') && m.take_how) extra.push('אופן: ' + m.take_how);
        if (!has('noon') && m.second) extra.push('כדור בצהריים: ' + [m.dose2, m.hours2].filter(Boolean).join(' '));
        if (!has('side') && (m.side_during || m.side_after)) extra.push('תופעות: ' + [m.side_during, m.side_after].filter(Boolean).join(' / '));
        if (!has('purpose') && m.purpose) extra.push('מטרה: ' + m.purpose);
        const noteText = [m.notes].concat(extra).filter(Boolean).join(' · ');
        const notesCell = '<td class="mds-ed mds-notes' + (openNotes.has(m.id) ? ' mds-open' : '') + '" data-ed="notes" data-id="' + m.id + '" title="' + esc(noteText) + '"><div class="mds-nwrap"><div class="mds-1">' + esc(noteText || '—') + '</div>' +
          (noteText.length > 25 ? '<button class="mds-more" data-more="' + m.id + '">' + (openNotes.has(m.id) ? 'סגור' : 'המשך') + '</button>' : '') + '</div></td>';
        const stale = daysSince(m.updated_on);
        const staleCls = (m.active && (stale == null || stale > STALE_DAYS)) ? ' mds-stale' : '';

        const cells = vis.map(c => {
          switch (c.k) {
            case 'name': return nameCell;
            case 'status': return stCell;
            case 'med': return '<td class="mds-ed" data-ed="name" data-id="' + m.id + '" title="' + esc(m.purpose || '') + '"><div class="mds-nwrap">' + thumbBtn(m) + '<div class="mds-1">' + esc(nameLabel(m.name)) +
              (m.friday_only ? ' <span class="mds-chip-s">שישי</span>' : '') +
              (m.active ? '' : ' <span class="mds-chip-s mds-off">הופסק</span>') +
              (mIss.length ? ' <span class="mds-warnm" title="' + esc(mIss.map(x => x.text).join('\n')) + '">⚠</span>' : '') +
              '</div><button class="mds-more" data-info="' + m.id + '" title="הסבר על התרופה">ⓘ</button></div></td>';
            case 'dose': return ed('dose', m.dose);
            case 'take_time': return ed('take_time', m.take_time);
            case 'hours': return ed('hours', m.hours);
            case 'updated': return '<td><div class="mds-1">' + (m.updated_on ? esc(fmtDate(m.updated_on).slice(0, 6) + String(m.updated_on).slice(2, 4)) : '—') + '</div></td>';
            case 'notes': return notesCell;
            case 'take_how': return ed('take_how', m.take_how);
            case 'friday': return '<td class="mds-fri"><input type="checkbox" data-fri="' + m.id + '"' + (m.friday ? ' checked' : '') +
              (m.friday_only ? ' disabled title="כדור של יום שישי בלבד"' : ' title="נותנים גם בשישי"') + '></td>';
            case 'noon': return '<td><div class="mds-1">' + (m.second ? esc((m.dose2 || '—') + ' · ' + (m.hours2 || '—')) : '—') + '</div></td>';
            case 'side': return '<td><div class="mds-1">' + esc([m.side_during, m.side_after].filter(Boolean).join(' / ') || '—') + '</div></td>';
            case 'purpose': return '<td><div class="mds-1">' + esc(m.purpose || '—') + '</div></td>';
            default: return '<td></td>';
          }
        }).join('');
        return '<tr class="' + trCls + staleCls + (m.active ? '' : ' mds-stop') + '">' + selCell + cells + '</tr>';
      }

      let body = '';
      groups.forEach(g => {
        if (S.grp) {
          const shut = collapsed.has(S.grp + '|' + g.key);
          const nStud = new Set(g.lines.map(l => l.r.s.id)).size;
          const nMeds = g.lines.filter(l => l.m).length;
          body += '<tr class="mds-group" data-grp="' + esc(g.key) + '"><td colspan="' + (vis.length + 1) + '"><span class="mds-gt">' + (shut ? '▸' : '▾') + '</span> <b>' + esc(g.label) + '</b> <span class="mds-gc">· ' + nStud + (nStud === 1 ? ' תלמיד' : ' תלמידים') + ' · ' + nMeds + (nMeds === 1 ? ' כדור' : ' כדורים') + '</span></td></tr>';
          if (shut) return;
        }
        const seen = {};
        g.lines.forEach(ln => {
          const sid = ln.r.s.id;
          const occ = !seen[sid]; seen[sid] = true;
          body += rowHtml(ln, occ);
        });
      });
      $('#mdsBody').innerHTML = body || '<tr><td colspan="' + (vis.length + 1) + '" style="text-align:center;color:#94a3b8;padding:20px">אין תלמידים מתאימים</td></tr>';

      $('#mdsColsMenu').innerHTML = COLS.filter(c => !c.fixed).map(c =>
        '<label class="mds-mi"><input type="checkbox" data-col="' + c.k + '"' + (isOn(c) ? ' checked' : '') + '> ' + esc(c.t) + '</label>').join('');
      updateBulk();
      syncBar();
    }

    function updateBulk() {
      const bar = $('#mdsBulk');
      if (!selected.size) { bar.hidden = true; bar.innerHTML = ''; return; }
      bar.hidden = false;
      bar.innerHTML = '<span>נבחרו <b>' + selected.size + '</b> תלמידים</span>' +
        '<label>שנה סטטוס ל-<select class="inp mb0" data-bulk="1"><option value="">בחרו…</option>' +
        stOptions('') + '</select></label>' +
        '<button class="btn-ghost sm" data-bulkclear="1">נקה בחירה</button>';
    }

    // ───────── ביטול (6 שניות) ─────────
    let undoTimer = null;
    function pushUndo(msg, undo) {
      const old = document.getElementById('mdsUndo'); if (old) old.remove();
      const bar = document.createElement('div'); bar.id = 'mdsUndo'; bar.className = 'mds-undo';
      bar.innerHTML = '<span>' + esc(msg) + '</span><button type="button" class="mds-undo-b">בטל</button>';
      document.body.appendChild(bar);
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => bar.remove(), 6000);
      bar.querySelector('button').addEventListener('click', async () => {
        clearTimeout(undoTimer); bar.remove();
        try { await undo(); window.UI.toast('בוטל'); await reload(); }
        catch (e) { window.UI.toast(e.message || 'הביטול נכשל', 'err'); }
      });
    }

    function applyMed(id, row) { const m = D.meds.find(x => x.id == id); if (m) Object.assign(m, row); }
    function applyStatus(sid, status, note) {
      const row = D.statuses.find(x => x.student_id == sid);
      if (row) { row.status = status; row.note = note || null; }
      else D.statuses.push({ student_id: sid, status, note: note || null });
    }

    // ───────── עריכה ישר בטבלה ─────────
    const fullRow = m => ({ name: m.name, purpose: m.purpose, dose: m.dose, hours: m.hours, take_time: m.take_time, take_how: m.take_how,
      side_during: m.side_during, side_after: m.side_after, second: !!m.second, dose2: m.dose2, hours2: m.hours2, notes: m.notes,
      active: !!m.active, updated_on: m.updated_on, category: 'תרופה', friday: m.friday || null, friday_only: !!m.friday_only });

    // היעד של Tab / חצים, מחושב לפני השמירה (לפי ה-DOM הנוכחי)
    function navTarget(td, dir) {
      let t = null;
      if (dir === 'next' || dir === 'prev') {
        const tds = Array.from(page.querySelectorAll('#mdsBody td.mds-ed'));
        const i = tds.indexOf(td);
        t = tds[i + (dir === 'next' ? 1 : -1)] || null;
      } else {
        const k = td.dataset.ed;
        const rows = Array.from(page.querySelectorAll('#mdsBody tr'));
        const step = dir === 'down' ? 1 : -1;
        for (let j = rows.indexOf(td.closest('tr')) + step; j >= 0 && j < rows.length; j += step) {
          const c = rows[j].querySelector('td[data-ed="' + k + '"]');
          if (c) { t = c; break; }
        }
      }
      return t ? { id: t.dataset.id, k: t.dataset.ed } : null;
    }
    function focusTarget(t) {
      if (!t) return;
      const td = page.querySelector('#mdsBody td[data-ed="' + t.k + '"][data-id="' + t.id + '"]');
      if (td) startEdit(td);
    }

    // עריכת הערות: חלון עם תיבת טקסט גדולה. הטקסט הקיים נשאר, הסמן בסוף,
    // ואפשר ללחוץ בכל מקום בטקסט ולשנות שם. "הוספת הערה" מוסיפה שורה חדשה עם תאריך.
    function editNotes(m) {
      const { body, close } = makeOverlay('הערות — ' + sName(m.student_id) + ' · ' + (m.name || ''));
      const oldV = m.notes == null ? '' : String(m.notes);
      const extra = [m.take_how && 'אופן: ' + m.take_how, m.second && ('כדור בצהריים: ' + (m.dose2 || '') + ' ' + (m.hours2 || '')).trim(),
        (m.side_during || m.side_after) && 'תופעות: ' + [m.side_during, m.side_after].filter(Boolean).join(' / ')].filter(Boolean);
      body.innerHTML =
        '<textarea class="inp mb0" id="mdsNotesTa" rows="8" style="width:100%;font-family:inherit;line-height:1.6;resize:vertical"></textarea>' +
        '<p class="mds-hint">אפשר ללחוץ בכל מקום בטקסט ולשנות. Ctrl+Enter שומר, Esc סוגר בלי לשמור.</p>' +
        (extra.length ? '<div class="mds-hint" style="background:#f8fafc;border-radius:8px;padding:6px 8px">' + extra.map(esc).join('<br>') +
          '<br><i>(את אלה משנים בחלון התלמיד)</i></div>' : '') +
        '<div class="mds-row" style="margin-top:12px"><button class="btn-primary sm" id="mdsNSave">שמירה</button>' +
        '<button class="btn-ghost sm" id="mdsNAdd"><i class="bi bi-plus-lg"></i> הוספת הערה</button>' +
        '<button class="btn-ghost sm" id="mdsNCancel">ביטול</button></div>';
      const ta = body.querySelector('#mdsNotesTa');
      ta.value = oldV;
      const toEnd = () => { ta.focus(); const n = ta.value.length; ta.setSelectionRange(n, n); ta.scrollTop = ta.scrollHeight; };
      setTimeout(toEnd, 30);
      body.querySelector('#mdsNAdd').addEventListener('click', () => {
        // חותמת: תאריך עברי + לועזי, למשל "ה' כסלו תשפ"ז · 26/11/2026: "
        const d = new Date();
        let heb = '';
        try { heb = (window.UI && window.UI.hebDate) ? window.UI.hebDate(d) : ''; } catch (_) {}
        if (!heb) { try { heb = d.toLocaleDateString('he-IL-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (_) {} }
        const greg = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
        const stamp = (heb ? heb + ' · ' : '') + greg + ': ';
        ta.value = ta.value.replace(/\s+$/, '') + (ta.value.trim() ? '\n' : '') + stamp;
        toEnd();
      });
      const doSave = async () => {
        const v = ta.value.replace(/\s+$/, '');
        if (v === oldV.replace(/\s+$/, '')) { close(); return; }
        const before = fullRow(m);
        const row = fullRow(m); row.notes = v || null; row.updated_on = today();
        try {
          await save('update', m.student_id, m.id, row, null);
          applyMed(m.id, row);
          pushUndo('עודכנו הערות ב' + sName(m.student_id), async () => { await save('update', m.student_id, m.id, before, null); });
          close(); draw();
        } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); }
      };
      body.querySelector('#mdsNSave').addEventListener('click', doSave);
      body.querySelector('#mdsNCancel').addEventListener('click', close);
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSave(); } });
    }

    function startEdit(td) {
      if (td.querySelector('input, textarea, select')) return;   // בלי select כאן, הלחיצה שפותחת את הרשימה בנתה אותה מחדש וסגרה אותה
      const m = D.meds.find(x => x.id == td.dataset.id); if (!m) return;
      if (td.dataset.ed === 'notes') return editNotes(m);
      const k = td.dataset.ed, oldV = m[k] == null ? '' : String(m[k]);
      // שם תרופה: שורת קלט עם השלמה. שאר השדות: תיבה שגדלה לפי הטקסט ומראה את כל התוכן מיד,
      // גם כשהוא ארוך מהתא (נפתחת מעל התא, רחבה יותר, בלי לשנות את גובה השורה).
      let inp;
      if (k === 'name' || k === 'take_time' || k === 'take_how') {
        td.innerHTML = k === 'name' ? optSelect('name', oldV, '', CAT.map(c => c.name_he), nameLabel) : optSelect(k, oldV, '', OPTS[k], null);
        inp = td.querySelector('select');
      } else {
        td.classList.add('mds-editing');
        td.innerHTML = '<textarea class="inp mb0 mds-ta" rows="1"></textarea>';
        inp = td.querySelector('textarea');
        inp.value = oldV;
        const r = td.getBoundingClientRect();
        const need = oldV.length * 8 + 24 > r.width;            // הטקסט לא נכנס ברוחב התא
        const W = need ? Math.min(420, Math.max(r.width, 260)) : r.width - 4;
        inp.style.width = W + 'px';
        // נפתח לכיוון שיש בו מקום: אם אין מקום שמאלה, נצמד לצד השמאלי של התא
        if (r.right - W < 8) { inp.style.left = '2px'; inp.style.right = 'auto'; }
        const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight + 2, 320) + 'px'; };
        inp.addEventListener('input', grow); grow();
      }
      // בלי לסמן הכול: הסמן בסוף, ואפשר ללחוץ באמצע הטקסט ולשנות שם
      inp.focus(); if (inp.setSelectionRange) { const L = inp.value.length; inp.setSelectionRange(L, L); }
      // הרשימה נפתחת מיד בלחיצה הראשונה (דפדפן בלי תמיכה: לחיצה נוספת פותחת)
      if (inp.tagName === 'SELECT' && inp.showPicker) { try { inp.showPicker(); } catch (_) { /* אין הרשאת פתיחה אוטומטית */ } }
      // ברשימת בחירה החצים בוחרים ערך, ולא עוברים שורה
      const oneLine = () => inp.tagName === 'INPUT' || (inp.tagName !== 'SELECT' && !inp.value.includes('\n') && inp.scrollHeight <= 40);
      let done = false;
      const finish = async (ok, dir) => {
        if (done) return; done = true;
        const target = dir ? navTarget(td, dir) : null;
        const v = inp.value.trim();
        if (!ok || v === oldV.trim()) { draw(); focusTarget(target); return; }
        if (k === 'name' && !v) { window.UI.toast('חובה שם תרופה', 'err'); draw(); return; }
        const before = fullRow(m);
        const row = fullRow(m); row[k] = v || null; row.updated_on = today();
        if (k === 'name' && catHours(v)) row.hours = catHours(v);     // שעות השפעה מהקטלוג
        try {
          await save('update', m.student_id, m.id, row, null);
          applyMed(m.id, row);
          pushUndo('עודכן ' + LABEL[k] + ' ב' + sName(m.student_id), async () => { await save('update', m.student_id, m.id, before, null); });
          draw();
          focusTarget(target);
        } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); draw(); }
      };
      if (inp.tagName === 'SELECT') {
        inp.addEventListener('change', () => { if (inp.value === ADD_VAL) inlineAdd(inp); else finish(true); });
      }
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }   // Shift+Enter = שורה חדשה
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        else if (e.key === 'Tab') { e.preventDefault(); finish(true, e.shiftKey ? 'prev' : 'next'); }
        else if (e.key === 'ArrowDown' && oneLine()) { e.preventDefault(); finish(true, 'down'); }
        else if (e.key === 'ArrowUp' && oneLine()) { e.preventDefault(); finish(true, 'up'); }
      });
      inp.addEventListener('blur', () => { if (!td.querySelector('.mds-addbox')) finish(true); });
    }

    // יום שישי: סימון שואל "אותו כדור" או "כדור אחר". ביטול הסימון מבטל את היום שישי לכדור
    async function onFriday(id, box) {
      const m = D.meds.find(x => x.id == id); if (!m) return;
      if (!box.checked) {
        const before = fullRow(m); const row = fullRow(m); row.friday = null;
        try {
          await save('update', m.student_id, m.id, row, null);
          applyMed(m.id, row);
          pushUndo('בוטל יום שישי ל' + sName(m.student_id), async () => { await save('update', m.student_id, m.id, before, null); });
          draw();
        } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); draw(); }
        return;
      }
      const { body, close } = makeOverlay('יום שישי — ' + sName(m.student_id) + ' · ' + nameLabel(m.name));
      body.innerHTML = '<p class="mds-hint">בשישי נותנים אותו כדור כמו בשאר השבוע, או כדור אחר?</p>' +
        '<div class="mds-row" style="margin-top:12px"><button class="btn-primary sm" data-fa="same">אותו כדור</button>' +
        '<button class="btn-primary sm" data-fa="other">כדור אחר</button>' +
        '<button class="btn-ghost sm" data-fa="cancel">ביטול</button></div>';
      body.addEventListener('click', async e => {
        const b = e.target.closest('[data-fa]'); if (!b) return;
        if (b.dataset.fa === 'cancel') { close(); draw(); return; }
        const row = fullRow(m);
        if (b.dataset.fa === 'same') {
          row.friday = 'same';
          try {
            await save('update', m.student_id, m.id, row, null);
            applyMed(m.id, row); close(); draw();
          } catch (err) { window.UI.toast(err.message || 'השמירה נכשלה', 'err'); }
          return;
        }
        // כדור אחר: נפתח טופס כדור חדש לאותו תלמיד, עם כל השדות, שמסומן ליום שישי בלבד.
        // הכדור המקורי יסומן "כדור אחר" רק כשהכדור החדש נשמר.
        close();
        openStudent(m.student_id, true, Object.assign(fullRow(m), { friday_only: true, __otherOf: m.id }));
      });
    }

    async function applyBulk(status) {
      const olds = Array.from(selected).map(sid => { const o = statusOf(sid, D.statuses, D.meds); return { sid, status: o.status, note: o.note || '' }; });
      let n = 0;
      try {
        for (const o of olds) { await save('status', o.sid, null, { status, note: o.note }, null); applyStatus(o.sid, status, o.note); n++; }
      } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); }
      selected.clear();
      draw();
      if (n) {
        const done = olds.slice(0, n);
        pushUndo('סטטוס ' + n + ' תלמידים שונה ל-' + status, async () => {
          for (const o of done) await save('status', o.sid, null, { status: o.status, note: o.note }, null);
        });
      }
    }

    // ───────── הדבקה מאקסל ─────────
    function openImport() {
      const { body, close } = makeOverlay('הדבקה מאקסל');
      body.innerHTML = '<p class="mds-hint">מדביקים שורות מאקסל בסדר: שם תלמיד, תרופה, מינון, זמן נטילה, הערות (העמודות מופרדות בטאב). לפני האישור רואים מה יתווסף.</p>' +
        '<textarea class="inp mb0" id="mdsPaste" rows="8" style="width:100%;font-family:inherit" placeholder="שם תלמיד ⇥ תרופה ⇥ מינון ⇥ זמן נטילה ⇥ הערות"></textarea>' +
        '<div id="mdsPrev" style="margin-top:10px"></div>' +
        '<div class="mds-row" style="margin-top:12px"><button class="btn-primary sm" id="mdsDoImp" disabled>אישור והוספה</button>' +
        '<button class="btn-ghost sm" id="mdsCancelImp">ביטול</button></div>';
      const ta = body.querySelector('#mdsPaste');
      const prev = body.querySelector('#mdsPrev');
      const btn = body.querySelector('#mdsDoImp');
      const paint = () => {
        const parsed = parsePaste(ta.value, D);
        const ok = parsed.filter(x => x.ok).length;
        prev.innerHTML = parsed.length ? '<table class="mds-tbl" style="font-size:13px"><thead><tr><th>תלמיד</th><th>תרופה</th><th>מינון</th><th>זמן נטילה</th><th>הערות</th><th>פעולה</th></tr></thead><tbody>' +
          parsed.map(x => '<tr><td>' + (x.sid ? esc(x.sname) : '<span style="color:#b91c1c">לא זוהה</span>') + (!x.sid ? '' : '') + '</td>' +
            '<td>' + esc(x.mname || '—') + '</td><td>' + esc(x.dose || '—') + '</td><td>' + esc(x.take || '—') + '</td><td>' + esc(x.notes || '—') + '</td>' +
            '<td title="' + esc(x.reason) + '">' + (x.ok ? (x.existing ? 'יעודכן' : 'חדש') : '<span style="color:#b91c1c">ידולג' + (x.reason ? ' (' + esc(x.reason) + ')' : '') + '</span>') + '</td></tr>').join('') +
          '</tbody></table>' : '';
        btn.disabled = ok === 0;
        btn.textContent = 'אישור והוספה (' + ok + ')';
      };
      ta.addEventListener('input', paint);
      body.querySelector('#mdsCancelImp').addEventListener('click', close);
      btn.addEventListener('click', async () => {
        const all = parsePaste(ta.value, D);
        const todo = all.filter(x => x.ok);
        btn.disabled = true;
        let added = 0, updated = 0;
        try {
          for (const x of todo) {
            const ex = x.existing ? D.meds.find(m => m.id === x.existing.id) : null;
            if (ex) {
              const full = fullRow(ex);
              if (x.dose) full.dose = x.dose;
              if (x.take) full.take_time = x.take;
              if (x.notes) full.notes = x.notes;
              full.updated_on = today();
              await save('update', x.sid, ex.id, full, null);
              applyMed(ex.id, full); updated++;
            } else {
              await save('insert', x.sid, null, { name: x.mname, dose: x.dose || null, take_time: x.take || null, notes: x.notes || null,
                active: true, updated_on: today(), category: 'תרופה' }, null);
              added++;
            }
          }
        } catch (e) { window.UI.toast('שגיאה באמצע הייבוא: ' + (e.message || ''), 'err'); }
        close();
        window.UI.toast('נוספו ' + added + ', עודכנו ' + updated + ', דולגו ' + (all.length - todo.length));
        await reload();
      });
    }

    // ───────── ייצוא לאקסל (HTML טבלה שאקסל פותח בעברית, מימין לשמאל) ─────────
    function exportXls() {
      if (!D) return;
      const head = ['תלמיד', 'שיעור', 'סטטוס', 'הערת סטטוס', 'תרופה', 'מטרה', 'מינון', 'זמן נטילה', 'אופן נטילה', 'שעות השפעה', 'כדור בצהריים', 'תופעות', 'הערות הורים', 'עודכן', 'פעיל'];
      const rows = [];
      rowsFor().forEach(r => {
        if (!r.meds.length) rows.push([nm(r.s), r.cls, r.st.status, r.st.note, '', '', '', '', '', '', '', '', '', '', '']);
        r.meds.forEach(m => rows.push([nm(r.s), r.cls, r.st.status, r.st.note, m.name, m.purpose, m.dose, m.take_time, m.take_how,
          m.hours, m.second ? [m.dose2, m.hours2].filter(Boolean).join(' ') : '', [m.side_during, m.side_after].filter(Boolean).join(' / '),
          m.notes, m.updated_on ? fmtDate(m.updated_on) : '', m.active ? 'כן' : 'לא']));
      });
      const html = '﻿<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40" dir="rtl">' +
        '<head><meta charset="utf-8"></head><body><table border="1" dir="rtl"><tr>' +
        head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr>' +
        rows.map(r => '<tr>' + r.map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') +
        '</table></body></html>';
      const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'כדורים.xls'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    }

    // ───────── חלונית תלמיד ─────────
    async function openStudent(sid, addNew, pre) {
      const s = D.studs.find(x => x.id == sid);
      if (!s) return;
      const { body, close } = makeOverlay(nm(s) + ' — ' + ((D.classes.find(c => c.id == s.class_id) || {}).name || ''));

      let hist = [];
      try { hist = await loadHistory(sid); } catch (e) { window.UI.toast('היסטוריה לא נטענה: ' + e.message, 'err'); }

      async function openStudentRefresh() {
        const fresh = D.studs.find(x => x.id == sid); if (!fresh) return close();
        try { hist = await loadHistory(sid); } catch (_) {}
        viewMode();
      }
      const refresh = async () => { await reload(); await openStudentRefresh(); };

      function noteVal() { const el = body.querySelector('#mdsUpdNote'); return el ? el.value.trim() : ''; }

      function viewMode() {
        const st = statusOf(sid, D.statuses, D.meds);
        const meds = D.meds.filter(m => m.student_id == sid).sort((a, b) => (b.active - a.active) || (a.id - b.id));
        body.innerHTML =
          '<div class="mds-row" style="justify-content:flex-start;margin-bottom:8px"><button class="btn-ghost sm" data-act="parentmail"><i class="bi bi-envelope"></i> עדכון להורים במייל</button></div>' +
          '<div class="mds-sec"><h4>סטטוס</h4><div class="mds-row">' +
            '<select class="inp mb0" id="mdsStatus">' + stOptions(st.status) + '</select>' +
            '<input class="inp mb0" id="mdsStNote" placeholder="הערת סטטוס" value="' + esc(st.note || '') + '" style="flex:1;min-width:180px">' +
            '<button class="btn-primary sm" data-act="status">שמור סטטוס</button></div></div>' +
          '<div class="mds-sec"><h4>כדורים</h4>' +
            (meds.length ? meds.map(m => '<div class="mds-med"><div>' +
              '<b class="' + (m.active ? '' : 'mds-stop') + '">' + esc(m.name) + '</b>' + (m.active ? '' : ' <span class="mds-chip-s mds-off">הופסק</span>') +
              '<small>' + ['מינון: ' + shown('dose', m.dose), 'שעות: ' + shown('hours', m.hours), 'זמן: ' + shown('take_time', m.take_time),
                'אופן: ' + shown('take_how', m.take_how)].map(esc).join(' · ') + '</small>' +
              (m.second ? '<small>כדור נוסף: ' + esc(shown('dose2', m.dose2)) + ' · ' + esc(shown('hours2', m.hours2)) + '</small>' : '') +
              (m.side_during || m.side_after ? '<small>תופעות: ' + esc([m.side_during, m.side_after].filter(Boolean).join(' / ')) + '</small>' : '') +
              (m.notes ? '<small>הערות: ' + esc(m.notes) + '</small>' : '') +
              '</div><div class="mds-row">' +
                '<button class="btn-ghost sm" data-act="edit" data-id="' + m.id + '">עריכה</button>' +
                '<button class="btn-ghost sm" data-act="toggle" data-id="' + m.id + '">' + (m.active ? 'סמן כהופסק' : 'חזר לקחת') + '</button>' +
                '<button class="btn-ghost sm" data-act="del" data-id="' + m.id + '">מחיקה</button>' +
              '</div></div>').join('') : '<div style="color:#94a3b8">אין רישום כדור לתלמיד</div>') +
            '<button class="btn-primary sm" data-act="add" style="margin-top:6px"><i class="bi bi-plus-lg"></i> הוספת כדור</button></div>' +
          '<div class="mds-sec"><h4>הערת עדכון חופשית</h4>' +
            '<p style="font-size:12px;color:#64748b;margin:0 0 6px">הנוסח נשמר ביומן עם כל שינוי שתעשה כאן (גם בשמירת סטטוס).</p>' +
            '<div class="mds-row"><input class="inp mb0" id="mdsUpdNote" placeholder="למשל: הורה עדכן שהתחיל מינון חדש" style="flex:1;min-width:200px">' +
            '<button class="btn-ghost sm" data-act="note">שמור הערה בלבד</button></div></div>' +
          '<div class="mds-sec"><h4>היסטוריית שינויים</h4>' +
            (hist.length ? '<div class="mds-hist">' + hist.map(h =>
              '<div><time>' + esc(fmtTs(h.changed_at)) + '</time> · <b>' + esc(h.changed_by_name || 'מערכת') + '</b> · ' +
              esc(h.kind === 'הערה' ? 'הערה' : h.kind === 'סטטוס' ? 'סטטוס' : (h.action === 'insert' ? 'הוספה' : h.action === 'delete' ? 'מחיקה' : 'עדכון כדור')) +
              '<br>' + describe(h) + (h.note && h.kind !== 'הערה' ? '<br><i>הערת עדכון: ' + esc(h.note) + '</i>' : '') + '</div>').join('') + '</div>'
              : '<div style="color:#94a3b8">אין שינויים עדיין</div>') + '</div>';
      }

      // rec = כדור קיים לעריכה. pre = ערכים מוכנים לכדור חדש (למשל "כדור אחר" ליום שישי)
      function formMode(rec, pre) {
        const f = medFields();
        const src = rec || pre || null;
        const one = x => {
          const v = src && src[x.k] != null ? src[x.k] : '';
          let input;
          if (x.k === 'name') input = optSelect('name', v, 'data-m="name"', CAT.map(c => c.name_he), nameLabel);
          else if (x.k === 'take_time' || x.k === 'take_how') input = optSelect(x.k, v, 'data-m="' + x.k + '"', OPTS[x.k], null);
          else if (x.type === 'bool') input = '<select class="inp mb0" data-m="' + x.k + '"><option value="">לא</option><option value="1"' + (v === true ? ' selected' : '') + '>כן</option></select>';
          else if (x.opts) input = '<select class="inp mb0" data-m="' + x.k + '"><option value=""></option>' + x.opts.map(o => '<option' + (String(v) === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
          else input = '<input class="inp mb0" data-m="' + x.k + '"' + (x.type === 'date' ? ' type="date"' : '') + ' value="' + esc(x.type === 'date' ? String(v).slice(0, 10) : v) + '">';
          return '<label class="' + (x.wide ? 'wide' : '') + '"><span>' + esc(x.t) + (x.req ? ' *' : '') + '</span>' + input + '</label>';
        };
        const title = rec ? 'עריכת כדור' : (pre && pre.friday_only ? 'כדור ליום שישי בלבד' : 'כדור חדש');
        body.innerHTML = '<div class="mds-sec"><h4>' + title + '</h4><div class="mds-form">' + f.map(one).join('') + '</div></div>' +
          '<div class="mds-row"><button class="btn-primary sm" data-act="savemed">שמירה</button>' +
          '<button class="btn-ghost sm" data-act="back">ביטול</button></div>';
        body.querySelector('[data-act="savemed"]').dataset.id = rec ? rec.id : '';
        body.dataset.friOnly = (!rec && pre && pre.friday_only) ? '1' : '';
        body.dataset.otherOf = (!rec && pre && pre.__otherOf) ? String(pre.__otherOf) : '';
        if (!body.dataset.optHook) {
          body.dataset.optHook = '1';
          body.addEventListener('change', e => {
            const s = e.target;
            if (!s.matches || !s.matches('select[data-optkind]')) return;
            if (s.value === ADD_VAL) { inlineAdd(s); return; }
            s.dataset.prev = s.value;
            if (s.dataset.optkind === 'name') {
              const h = catHours(s.value); const hi = body.querySelector('[data-m="hours"]');
              if (h && hi) hi.value = h;                               // שעות השפעה מהקטלוג (ניתן לעריכה)
            }
          });
        }
      }

      function readForm() {
        const row = {};
        medFields().forEach(x => {
          const el = body.querySelector('[data-m="' + x.k + '"]'); if (!el) return;
          const v = (el.value || '').trim();
          row[x.k] = x.type === 'bool' ? v === '1' : (v || null);
        });
        return row;
      }

      // ───── מייל להורים (12/2026) ─────
      // הכתובות כאן להצגה בלבד: השרת קובע את הנמענים בעצמו מרשומת התלמיד.
      const PM_TPL = {
        run:     { t: 'הכדורים עומדים להיגמר', subj: n => 'עדכון לגבי הכדורים של ' + n,
                   body: f => {
                     const nmz = f.chosen ? 'הכדורים של ' + f.meds : 'הכדורים';
                     let mid;
                     if (f.left && f.days) mid = 'רצינו לעדכן שנשארו ' + f.left + ' כדורים' + (f.chosen ? ' של ' + f.meds : '') + ', שזה מספיק לעוד ' + f.days + ' ימים.';
                     else if (f.left) mid = 'רצינו לעדכן שנשארו ' + f.left + ' כדורים' + (f.chosen ? ' של ' + f.meds : '') + '.';
                     else if (f.days) mid = 'רצינו לעדכן ש' + nmz + ' מספיקים לעוד ' + f.days + ' ימים.';
                     else mid = 'רצינו לעדכן ש' + nmz + ' עומדים להיגמר.';
                     return 'שלום וברכה,\n\n' + mid + '\nנבקש לדאוג לחידוש בזמן.';
                   } },
        missing: { t: 'חסרים כדורים', subj: n => 'עדכון לגבי הכדורים של ' + n,
                   body: f => 'שלום וברכה,\n\nאנו מעדכנים שחסר לתלמיד ' + f.name + ' ' + f.meds + '.\nנבקש לדאוג להשלמה בהקדם.' },
        change:  { t: 'שינוי בנטילה', subj: n => 'עדכון לגבי הכדורים של ' + n,
                   body: f => 'שלום וברכה,\n\nרצינו לעדכן על שינוי בנטילת ' + f.meds + (f.change ? ': ' + f.change : '') + '.' },
        other:   { t: 'אחר', subj: n => 'עדכון מהמכינה לגבי ' + n,
                   body: () => 'שלום וברכה,\n\n' },
      };
      let pmTouched = false;   // המשתמש ערך את גוף המייל ידנית: לא דורסים אותו
      function studNow() { return D.studs.find(x => x.id == sid) || s; }
      function parentAddrs() {
        const st = studNow(), reg = st.reg || {};
        return { father: String(reg['אימייל אב'] || '').trim(),
                 mother: String(st.mother_email || reg['אימייל אם'] || '').trim() };
      }
      function pmSelectedMeds() {
        return Array.from(body.querySelectorAll('[data-pm-med]:checked'))
          .map(el => D.meds.find(m => m.id == el.dataset.pmMed)).filter(Boolean).map(m => m.name);
      }
      function pmFill(force) {
        const tplEl = body.querySelector('#pmTpl'); if (!tplEl) return;
        const T = PM_TPL[tplEl.value]; const name = nm(studNow());
        const chosen = pmSelectedMeds();
        const f = { name, chosen: chosen.length > 0, meds: chosen.length ? chosen.join(', ') : 'הכדורים',
          left: body.querySelector('#pmLeft').value.trim(), days: body.querySelector('#pmDays').value.trim(),
          change: body.querySelector('#pmChange').value.trim() };
        if (force || !pmTouched) {
          body.querySelector('#pmSubj').value = T.subj(name);
          body.querySelector('#pmBody').value = T.body(f);
        }
      }
      // הנמענים שנבחרו בטופס (רק אבא/אמא שיש להם כתובת)
      function pmSelectedTo() {
        return Array.from(body.querySelectorAll('[data-pm-to]:checked')).map(el => el.dataset.pmTo);
      }
      function pmSetTo(val) {
        const a = parentAddrs();
        body.querySelectorAll('[data-pm-to]').forEach(el => {
          const has = !!a[el.dataset.pmTo];
          el.disabled = !has;
          el.checked = has && (val === 'both' || val === el.dataset.pmTo);
        });
      }
      async function pmLoadPref() {
        if (!live()) { pmSetTo('both'); return; }
        try {
          const r = await window.sb.from('med_mail_prefs').select('send_to').eq('student_id', sid).maybeSingle();
          pmSetTo(r.data ? r.data.send_to : 'both');
        } catch (e) { pmSetTo('both'); }
      }
      async function pmLoadTestAddr() {
        const inp = body.querySelector('#pmTestEmail'); if (!inp || !live()) return;
        try {
          const r = await window.sb.from('med_mail_settings').select('test_email,signature_name,signature_phone').eq('id', 1).maybeSingle();
          if (r.data) {
            inp.value = r.data.test_email || '';
            body.querySelector('#pmSigName').value = r.data.signature_name || '';
            body.querySelector('#pmSigPhone').value = r.data.signature_phone || '';
          }
        } catch (e) { /* נשאר ריק */ }
      }
      function parentMailMode() {
        const a = parentAddrs();
        const active = D.meds.filter(m => m.student_id == sid && m.active);
        pmTouched = false;
        const addrLine = (key, label) => '<label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-pm-to="' + key + '"> ' + label + ' ' +
          (a[key] ? '<b dir="ltr">' + esc(a[key]) + '</b>' : '<span style="color:#94a3b8">אין כתובת</span>') + '</label>';
        body.innerHTML =
          '<div class="mds-sec"><h4>עדכון להורים במייל</h4>' +
          '<p style="font-size:12px;color:#64748b;margin:0 0 8px">המייל יוצא מחשבון המכינה, ונשמר עותק בתיבת המכינה. הכתובות נקבעות מרשומת התלמיד. כשבוחרים את שני ההורים יוצא מייל אחד משותף, ושניהם רואים זה את כתובתו של זה.</p>' +
          '<div style="margin-bottom:8px"><span style="font-size:12px;color:#64748b">למי לשלוח:</span><div class="mds-row">' +
            addrLine('father', 'אבא') + addrLine('mother', 'אמא') + '</div>' +
            '<div class="mds-row" style="margin-top:6px"><button class="btn-ghost sm" data-act="pm-savepref">לשמור כברירת מחדל לתלמיד הזה</button></div>' +
          '</div>' +
          '<div class="mds-form">' +
            '<label class="wide"><span>תבנית</span><select class="inp mb0" id="pmTpl">' +
              Object.keys(PM_TPL).map(k => '<option value="' + k + '">' + esc(PM_TPL[k].t) + '</option>').join('') + '</select></label>' +
            '<label><span>כמה כדורים נשארו</span><input class="inp mb0" id="pmLeft" type="number" min="0" max="999"></label>' +
            '<label><span>לכמה ימים</span><input class="inp mb0" id="pmDays" type="number" min="0" max="365"></label>' +
            '<label class="wide"><span>מה השתנה (לתבנית "שינוי בנטילה")</span><input class="inp mb0" id="pmChange"></label>' +
          '</div>' +
          '<div class="mds-row" style="margin-top:6px"><label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="pmUrgent"> <b>דחוף</b> (תווית באדום וקידומת "דחוף" בנושא)</label></div>' +
          '<div style="margin-top:8px"><span style="font-size:12px;color:#64748b">על איזה כדור מדובר:</span><div class="mds-row">' +
            (active.length ? active.map(m => '<label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-pm-med="' + m.id + '"> ' +
              esc(m.name) + (m.dose ? ' (' + esc(m.dose) + ')' : '') + '</label>').join('')
              : '<span style="color:#94a3b8">אין כדורים פעילים</span>') +
          '</div></div></div>' +
          '<div class="mds-sec"><h4>נוסח המייל</h4>' +
            '<label class="wide" style="display:block"><span>נושא</span><input class="inp mb0" id="pmSubj" style="width:100%"></label>' +
            '<div style="margin-top:6px"><button class="btn-ghost sm" data-act="pm-refill">עדכון הנוסח לפי השדות</button></div>' +
            '<label class="wide" style="display:block;margin-top:6px"><span>גוף</span><textarea class="inp mb0" id="pmBody" rows="8" style="width:100%"></textarea></label>' +
          '</div>' +
          '<div class="mds-sec"><h4>כתובת לשליחת בדיקה וחתימה</h4>' +
            '<div class="mds-form">' +
              '<label><span>כתובת לשליחת בדיקה</span><input class="inp mb0" id="pmTestEmail" dir="ltr" placeholder="name@example.com"></label>' +
              '<label><span>שם בחתימה</span><input class="inp mb0" id="pmSigName"></label>' +
              '<label><span>טלפון בחתימה</span><input class="inp mb0" id="pmSigPhone" dir="ltr"></label>' +
            '</div>' +
            '<div class="mds-row" style="margin-top:6px"><button class="btn-ghost sm" data-act="pm-savetest">שמירת כתובת הבדיקה והחתימה</button></div>' +
            '<div style="font-size:12px;color:#64748b;margin-top:4px">מייל הבדיקה יוצא רק לכתובת הזאת. החתימה מופיעה במיילים. נשמרת היסטוריית שינויים בכתובת הבדיקה.</div>' +
          '</div>' +
          '<div class="mds-row"><button class="btn-ghost sm" data-act="pm-test">שליחת בדיקה אליי</button>' +
            '<button class="btn-primary sm" data-act="pm-send"' + ((a.father || a.mother) ? '' : ' disabled') + '>שליחה להורים</button>' +
            '<button class="btn-ghost sm" data-act="back">חזרה לתלמיד</button></div>' +
          '<div id="pmStatus" style="margin-top:8px;font-size:13px"></div>' +
          '<div class="mds-sec"><h4>מיילים שנשלחו לתלמיד</h4><div id="pmHist" style="color:#94a3b8">טוען…</div></div>';
        pmFill(true);
        pmLoadPref();
        pmLoadTestAddr();
        pmLoadHist();
      }
      async function pmLoadHist() {
        const el = body.querySelector('#pmHist'); if (!el) return;
        if (!live()) { el.textContent = 'במצב הדגמה אין יומן מיילים.'; return; }
        try {
          const r = await window.sb.from('med_parent_mail_log').select('*').eq('student_id', sid).is('reply_to_log_id', null)
            .order('created_at', { ascending: false }).limit(50);
          if (r.error) throw new Error(r.error.message);
          const rows = r.data || [];
          // התגובות מההורים מופיעות מתחת לכל מייל (מענים מהלשונית — בשרשור המלא)
          let reps = [];
          if (rows.length) {
            const rr = await window.sb.from('med_parent_replies').select('*').in('log_id', rows.map(x => x.id))
              .order('received_at', { ascending: true });
            if (rr.error) throw new Error(rr.error.message);
            reps = rr.data || [];
          }
          const st = studNow();
          el.innerHTML = rows.length ? rows.map(x => '<div style="padding:6px 0;border-bottom:1px solid #eee"><time>' + esc(fmtTs(x.created_at)) + '</time> · ' +
            (x.is_test ? '<b>בדיקה</b>' : '<b>להורים</b>') + (x.urgent ? ' · <b style="color:#b91c1c">דחוף</b>' : '') + ' · ' + esc(x.subject) +
            '<br><small>סטטוס: ' + esc(x.status || '') + ' · נשלח: ' + x.sent_count + ' · נכשל: ' + x.failed_count +
            (x.remaining_count != null ? ' · כדורים: ' + x.remaining_count : '') + (x.remaining_days != null ? ' · ימים: ' + x.remaining_days : '') +
            (x.is_test ? '' : ' · אל: ' + esc((x.recipients || []).join(', '))) + '</small>' +
            reps.filter(y => y.log_id === x.id).map(y => '<div class="mds-rep-item in"><div class="mds-rep-meta"><b>תגובה מ' + esc(repRoleOf(y, st)) + '</b> · ' +
              esc(fmtTs(y.received_at)) + (y.is_read ? '' : ' <span class="mds-rep-badge">חדש</span>') + ' · <span dir="ltr">' + esc(y.from_email) + '</span></div>' +
              repTextHtml(y.body_text) + '</div>').join('') +
            '<div class="mds-rep-acts"><button class="btn-ghost sm" data-thread="' + x.id + '">השרשור המלא</button></div></div>').join('')
            : '<span style="color:#94a3b8">עדיין לא נשלח מייל לתלמיד זה</span>';
          el.onclick = e => { const b = e.target.closest('[data-thread]'); if (b) openThreadModal(Number(b.dataset.thread)); };
        } catch (e) { el.textContent = 'היומן לא נטען: ' + e.message; }
      }
      async function pmSavePref() {
        const to = pmSelectedTo();
        if (!to.length) { window.UI.toast('בחרו אבא, אמא או שניהם', 'err'); return; }
        const send_to = to.length === 2 ? 'both' : to[0];
        if (!live()) { window.UI.toast('במצב הדגמה אין שמירה'); return; }
        try {
          const r = await window.sb.from('med_mail_prefs').upsert({ student_id: Number(sid), send_to }, { onConflict: 'student_id' });
          if (r.error) throw new Error(r.error.message);
          window.UI.toast('ברירת המחדל לתלמיד נשמרה');
        } catch (e) { window.UI.toast('השמירה נכשלה: ' + e.message, 'err'); }
      }
      async function pmSaveTest() {
        const inp = body.querySelector('#pmTestEmail'); const v = (inp.value || '').trim();
        const sigName = body.querySelector('#pmSigName').value.trim();
        const sigPhone = body.querySelector('#pmSigPhone').value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { window.UI.toast('כתובת לא תקינה', 'err'); return; }
        if (sigName.length > 80 || sigPhone.length > 30) { window.UI.toast('השם או הטלפון ארוכים מדי', 'err'); return; }
        if (!live()) { window.UI.toast('במצב הדגמה אין שמירה'); return; }
        try {
          const r = await window.sb.from('med_mail_settings').update({ test_email: v, signature_name: sigName, signature_phone: sigPhone }).eq('id', 1).select();
          if (r.error) throw new Error(r.error.message);
          if (!r.data || !r.data.length) throw new Error('לא נשמר (אין הרשאה)');
          window.UI.toast('כתובת הבדיקה נשמרה');
        } catch (e) { window.UI.toast('השמירה נכשלה: ' + e.message, 'err'); }
      }
      async function pmAction(kind) {
        const status = body.querySelector('#pmStatus');
        const subject = body.querySelector('#pmSubj').value.trim();
        const text = body.querySelector('#pmBody').value.trim();
        const test = kind === 'pm-test';
        const a = parentAddrs();
        const to = pmSelectedTo();
        if (!subject || !text) { window.UI.toast('צריך נושא וגוף למייל', 'err'); return; }
        if (!test) {
          if (!to.length) { window.UI.toast('בחרו לפחות נמען אחד (אבא ו/או אמא)', 'err'); return; }
          const addrs = to.map(k => a[k]).join(', ');
          const ok = await window.UI.confirm(esc('לשלוח את המייל להורים?\n' + (to.length > 1 ? 'מייל אחד משותף אל: ' : 'יישלח אל: ') + addrs + '\nנושא: ' + subject));
          if (!ok) return;
        }
        const gasUrl = window.CV3 && window.CV3.GAS_URL;
        if (!gasUrl) { window.UI.toast('כתובת השרת לא הוגדרה', 'err'); return; }
        const btns = Array.from(body.querySelectorAll('[data-act^="pm-"]'));
        btns.forEach(b => { b.disabled = true; });
        try {
          const sess = await window.sb.auth.getSession();
          const jwt = sess && sess.data && sess.data.session && sess.data.session.access_token;
          if (!jwt) throw new Error('החיבור פג. התחבר מחדש.');
          const r = await fetch(gasUrl, {
            method: 'POST',
            // text/plain כדי להימנע מ-CORS preflight (Apps Script חוסם OPTIONS)
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'sendMedsMail', token: jwt, sid: Number(sid), subject: subject, body: text, test: test,
              to: to, urgent: body.querySelector('#pmUrgent').checked,
              remaining_count: body.querySelector('#pmLeft').value.trim(), remaining_days: body.querySelector('#pmDays').value.trim(),
              med_ids: Array.from(body.querySelectorAll('[data-pm-med]:checked')).map(el => Number(el.dataset.pmMed)) })
          });
          const j = await r.json();
          if (j.error) throw new Error(j.error);
          const msg = (test ? 'הבדיקה נשלחה. ' : '') + (j.joint && !j.failed ? 'נשלח מייל אחד לשני ההורים' : 'נשלחו: ' + j.sent + ', נכשלו: ' + j.failed) +
            (j.status_saved === false ? ' (סטטוס היומן לא עודכן)' : '') + ((j.errors && j.errors.length) ? ' · ' + j.errors.join(' · ') : '');
          if (status) status.textContent = msg;
          window.UI.toast(msg, j.failed || j.status_saved === false ? 'err' : undefined);
          await pmLoadHist();
        } catch (e) {
          window.UI.toast(e.message || 'השליחה נכשלה', 'err');
        } finally {
          btns.forEach(b => { b.disabled = false; });
          const sendBtn = body.querySelector('[data-act="pm-send"]');
          if (sendBtn && !(a.father || a.mother)) sendBtn.disabled = true;
        }
      }
      body.addEventListener('input', e => {
        if (e.target.id === 'pmBody') { pmTouched = true; return; }
        if (body.querySelector('#pmTpl') && e.target.closest('.mds-form')) pmFill(false);
      });
      body.addEventListener('change', e => {
        if (!body.querySelector('#pmTpl')) return;
        if (e.target.id === 'pmTpl') { pmTouched = false; pmFill(true); }
        else if (e.target.matches('[data-pm-med]')) pmFill(false);
      });

      async function act(kind, id) {
        try {
          if (kind === 'status') {
            const status = body.querySelector('#mdsStatus').value;
            const sn = body.querySelector('#mdsStNote').value.trim();
            await save('status', sid, null, { status, note: sn }, noteVal());
          } else if (kind === 'note') {
            const n = noteVal();
            if (!n) { window.UI.toast('כתבו הערה קודם', 'err'); return; }
            await save('note', sid, null, null, n);
          } else if (kind === 'toggle') {
            const m = D.meds.find(x => x.id == id);
            const data = { name: m.name, purpose: m.purpose, dose: m.dose, hours: m.hours, take_time: m.take_time, take_how: m.take_how,
              side_during: m.side_during, side_after: m.side_after, second: !!m.second, dose2: m.dose2, hours2: m.hours2, notes: m.notes,
              active: !m.active, updated_on: today(), category: 'תרופה' };
            await save('update', sid, id, data, noteVal());
          } else if (kind === 'del') {
            if (!await window.UI.confirm('למחוק את הכדור? הרישום יימחק ויישאר רק ביומן.')) return;
            await save('delete', sid, id, null, noteVal());
          }
          window.UI.toast('נשמר');
          await refresh();
        } catch (e) { window.UI.toast(e.message || 'השמירה נכשלה', 'err'); }
      }

      body.addEventListener('click', async e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const kind = b.dataset.act;
        if (kind === 'add') return formMode(null);
        if (kind === 'edit') return formMode(D.meds.find(x => x.id == b.dataset.id));
        if (kind === 'back') return viewMode();
        if (kind === 'parentmail') return parentMailMode();
        if (kind === 'pm-refill') { pmTouched = false; pmFill(true); return; }
        if (kind === 'pm-savepref') return pmSavePref();
        if (kind === 'pm-savetest') return pmSaveTest();
        if (kind.indexOf('pm-') === 0) return pmAction(kind);
        if (kind === 'savemed') {
          const row = readForm();
          if (!row.name) { window.UI.toast('חובה שם תרופה', 'err'); return; }
          const id = b.dataset.id ? Number(b.dataset.id) : null;
          const old = id ? D.meds.find(x => x.id == id) : null;
          // עודכן בתאריך: אם שינו משהו ולא נקבע תאריך ידנית — היום
          if (!row.updated_on || (old && String(old.updated_on || '').slice(0, 10) === row.updated_on)) row.updated_on = today();
          row.category = 'תרופה';
          if (!id && body.dataset.friOnly === '1') { row.friday_only = true; row.friday = 'other'; }
          try {
            await save(id ? 'update' : 'insert', sid, id, row, noteVal());
            // "כדור אחר": הכדור המקורי מסומן "כדור אחר" רק אחרי ששמרנו את הכדור של יום שישי
            const otherOf = (!id && body.dataset.otherOf) ? D.meds.find(x => x.id == body.dataset.otherOf) : null;
            if (otherOf) await save('update', sid, otherOf.id, Object.assign(fullRow(otherOf), { friday: 'other' }), null);
            window.UI.toast(id ? 'עודכן' : 'נוסף');
            await refresh();
          } catch (err) { window.UI.toast(err.message || 'השמירה נכשלה', 'err'); }
          return;
        }
        act(kind, b.dataset.id);
      });

      if (addNew) formMode(null, pre); else viewMode();
    }

    // ───────── פגישות מעקב (הרב וינברג והרב קליין, פעם בחודש) ─────────
    // מקום אחד לכתוב הערה לכל תלמיד + הערה כללית. שמירה אוטומטית אחרי הפסקת הקלדה.
    async function openReview() {
      if (!live()) { window.UI.toast('פגישות המעקב זמינות רק במחובר לשרת', 'err'); return; }
      let notes = [], gen = null;
      try {
        const [a, b] = await Promise.all([
          window.sb.from('med_review_notes').select('*'),
          window.sb.from('med_review_general').select('*').eq('id', 1).maybeSingle(),
        ]);
        if (a.error) throw new Error(a.error.message);
        if (b.error) throw new Error(b.error.message);
        notes = a.data || []; gen = b.data || null;
      } catch (e) { window.UI.toast('טעינת פגישות המעקב נכשלה: ' + e.message, 'err'); return; }

      const { ov, body, close } = makeOverlay('פגישות מעקב');
      ov.querySelector('.mds-card').style.width = 'min(1300px, 96vw)';
      body.innerHTML =
        '<div class="mds-rvbar"><button class="btn-ghost sm" data-rv="print"><i class="bi bi-printer"></i> הדפסה</button>' +
        '<label><input type="checkbox" data-rv="only"> רק עם הערות</label></div>' +
        '<div class="mds-sec"><h4>הערות כלליות</h4>' +
        '<textarea class="inp mb0" id="mdsRvGen" rows="3" style="width:100%;font-family:inherit"></textarea>' +
        '<div class="mds-row"><button class="btn-primary sm" data-rv="gensave">שמירה</button>' +
        '<button class="btn-ghost sm" data-rv="genhist">היסטוריה</button><span class="mds-rvmeta" id="mdsRvGenMeta"></span></div></div>' +
        '<div id="mdsRvPrint"><table class="mds-tbl mds-rvtbl"><colgroup><col style="width:7%"><col style="width:11%"><col style="width:15%"><col style="width:41%"><col style="width:10%"><col style="width:8%"><col style="width:8%"></colgroup><thead><tr><th>שיעור</th><th>תלמיד</th><th>מצב הכדורים הנוכחי</th>' +
        '<th>הערות</th><th>עודכן</th><th></th><th></th></tr></thead><tbody id="mdsRvBody"></tbody></table></div>';

      const byId = {}; D.classes.forEach(c => byId[c.id] = c.name);
      const CLS_ORDER = ['א', 'ב', 'ג 1', 'ג 2'];
      const rank = s => { const i = CLS_ORDER.indexOf(String(byId[s.class_id] || '').trim()); return i < 0 ? 99 : i; };
      const notesBy = {}; notes.forEach(n => { notesBy[n.student_id] = n; });
      const studs = D.studs.filter(s => s.status === 'פעיל').slice().sort((a, b) =>
        rank(a) - rank(b) || String(byId[a.class_id] || '').localeCompare(String(byId[b.class_id] || ''), 'he') ||
        String(a.family || '').localeCompare(String(b.family || ''), 'he') || String(a.name || '').localeCompare(String(b.name || ''), 'he'));

      const medSum = sid => {
        const st = statusOf(sid, D.statuses, D.meds);
        const ms = D.meds.filter(m => m.student_id == sid && m.active).map(m => nameLabel(m.name)).join(', ');
        return esc(st.status) + (ms ? ' · ' + esc(ms) : ' · אין כדור פעיל');
      };
      const rowHtml = s => {
        const n = notesBy[s.id] || {};
        return '<tr data-rvrow="' + s.id + '"><td>' + esc(byId[s.class_id] || '') + '</td><td>' + esc(nm(s)) + '</td>' +
          '<td class="mds-rvmeds">' + medSum(s.id) + '</td>' +
          '<td><textarea class="inp mb0 mds-rvta" data-rvnote="' + s.id + '" rows="1">' + esc(n.note || '') + '</textarea>' +
          '<span class="mds-rvst" data-rvsaved="' + s.id + '"></span></td>' +
          '<td class="mds-rvmeta">' + (n.updated_at ? esc((n.updated_by_name || '') + ' · ' + fmtTs(n.updated_at)) : '—') + '</td>' +
          '<td><button class="btn-ghost sm" data-rvhist="' + s.id + '">היסטוריה</button></td>' +
          '<td><button class="btn-ghost sm" data-rvmail="' + s.id + '">מייל להורים</button></td></tr>';
      };
      const paint = () => {
        const only = body.querySelector('[data-rv="only"]').checked;
        const list = studs.filter(s => !only || (notesBy[s.id] && notesBy[s.id].note));
        body.querySelector('#mdsRvBody').innerHTML = list.length ? list.map(rowHtml).join('') :
          '<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:16px">אין תלמידים מתאימים</td></tr>';
        fitAll();
      };
      // כל ההערה גלויה: הגובה לפי הטקסט, בלי תקרה
      const fit = t => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 4) + 'px'; };
      const fitAll = () => body.querySelectorAll('textarea[data-rvnote], #mdsRvGen').forEach(fit);
      const gen0 = body.querySelector('#mdsRvGen');
      gen0.value = gen && gen.note ? gen.note : '';
      gen0.addEventListener('input', () => fit(gen0));
      paint(); requestAnimationFrame(() => { if (body.isConnected) fitAll(); });   // שוב אחרי שפס הגלילה הופיע
      const onRs = () => { if (!body.isConnected) { window.removeEventListener('resize', onRs); return; } fitAll(); };
      window.addEventListener('resize', onRs);
      if (gen && gen.updated_at) body.querySelector('#mdsRvGenMeta').textContent = (gen.updated_by_name || '') + ' · ' + fmtTs(gen.updated_at);

      const setSt = (sid, t) => { const el = body.querySelector('[data-rvsaved="' + sid + '"]'); if (el) el.textContent = t; };
      const timers = {};
      async function saveNote(sid, text) {
        setSt(sid, 'שומר…');
        const v = text.trim() || null;
        const r = await window.sb.from('med_review_notes').upsert({ student_id: sid, note: v }, { onConflict: 'student_id' }).select().maybeSingle();
        if (r.error) { setSt(sid, 'השמירה נכשלה'); window.UI.toast(r.error.message, 'err'); return; }
        notesBy[sid] = r.data || { student_id: sid, note: v };
        const meta = body.querySelector('tr[data-rvrow="' + sid + '"] .mds-rvmeta');
        if (meta && r.data && r.data.updated_at) meta.textContent = (r.data.updated_by_name || '') + ' · ' + fmtTs(r.data.updated_at);
        setSt(sid, 'נשמר ✓');
      }
      body.addEventListener('input', e => {
        const ta = e.target.closest && e.target.closest('textarea[data-rvnote]');
        if (ta) {
          const sid = Number(ta.dataset.rvnote);
          clearTimeout(timers[sid]);
          timers[sid] = setTimeout(() => saveNote(sid, ta.value), 800);
          setSt(sid, 'ממתין לשמירה…');
          fit(ta);
        }
      });
      body.addEventListener('change', e => { if (e.target.matches('[data-rv="only"]')) paint(); });

      async function showHist(title, q) {
        const r = await q;
        if (r.error) { window.UI.toast(r.error.message, 'err'); return; }
        const rows = r.data || [];
        const h = makeOverlay(title);
        h.body.innerHTML = rows.length ? '<table class="mds-tbl mds-rvhist"><colgroup><col style="width:20%"><col style="width:18%"><col></colgroup><thead><tr><th>מתי</th><th>מי</th><th>ההערה לפני השינוי</th></tr></thead><tbody>' +
          rows.map(x => '<tr><td>' + esc(fmtTs(x.changed_at)) + '</td><td>' + esc(x.changed_by_name || '') + '</td><td>' + esc(x.note || '—') + '</td></tr>').join('') +
          '</tbody></table>' : '<p class="mds-hint">אין היסטוריה</p>';
      }

      body.addEventListener('click', async e => {
        const b = e.target.closest('[data-rv],[data-rvhist],[data-rvmail]'); if (!b) return;
        if (b.dataset.rvhist) return showHist('היסטוריית הערה — ' + sName(Number(b.dataset.rvhist)),
          window.sb.from('med_review_notes_history').select('*').eq('student_id', Number(b.dataset.rvhist)).order('changed_at', { ascending: false }));
        if (b.dataset.rvmail) {
          openStudent(Number(b.dataset.rvmail));
          setTimeout(() => {
            const ovs = document.querySelectorAll('.mds-ov');
            const pm = ovs.length ? ovs[ovs.length - 1].querySelector('[data-act="parentmail"]') : null;
            if (pm) pm.click();
          }, 60);
          return;
        }
        const k = b.dataset.rv;
        if (k === 'print') {
          document.body.classList.add('mds-print-rv');
          window.print();
          setTimeout(() => document.body.classList.remove('mds-print-rv'), 500);
        } else if (k === 'gensave') {
          const v = gen0.value.trim() || null;
          const r = await window.sb.from('med_review_general').update({ note: v }).eq('id', 1).select().maybeSingle();
          if (r.error) { window.UI.toast(r.error.message, 'err'); return; }
          if (r.data && r.data.updated_at) body.querySelector('#mdsRvGenMeta').textContent = (r.data.updated_by_name || '') + ' · ' + fmtTs(r.data.updated_at);
          window.UI.toast('ההערה הכללית נשמרה');
        } else if (k === 'genhist') {
          showHist('היסטוריית הערות כלליות', window.sb.from('med_review_general_history').select('*').order('changed_at', { ascending: false }));
        }
      });
    }
    $('#mdsRev').addEventListener('click', openReview);
    $('#mdsMails').addEventListener('click', () => { if (D) openMailPanel(); });

    // ───────── אירועים ─────────
    page.addEventListener('change', async e => {
      const t = e.target;
      if (t.id === 'mdsS1') { S.s1 = t.value; S.dir = SORT_KEYS[t.value].def; saveSort(); draw(); return; }
      if (t.id === 'mdsS2') { S.s2 = t.value; saveSort(); draw(); return; }
      if (t.id === 'mdsG') { S.grp = t.value; saveSort(); draw(); return; }
      if (t.matches('input[data-col]')) { prefs[t.dataset.col] = t.checked; savePrefs(); draw(); return; }
      if (t.matches('input[data-sel]')) { const sid = Number(t.dataset.sel); if (t.checked) selected.add(sid); else selected.delete(sid); updateBulk(); return; }
      if (t.matches('select[data-bulk]')) { if (t.value) await applyBulk(t.value); return; }
      if (t.matches('input[data-fri]')) { await onFriday(Number(t.dataset.fri), t); return; }
      const sel = t.closest('[data-st]'); if (!sel) return;
      const sid = Number(sel.dataset.st);
      const old = statusOf(sid, D.statuses, D.meds);
      const oldRow = { status: old.status, note: old.note || '' };
      const newStatus = sel.value;
      try {
        await save('status', sid, null, { status: newStatus, note: oldRow.note }, null);
        applyStatus(sid, newStatus, oldRow.note);
        pushUndo('הסטטוס של ' + sName(sid) + ' שונה ל-' + newStatus, async () => { await save('status', sid, null, oldRow, null); });
        draw();
      } catch (err) { window.UI.toast(err.message || 'השמירה נכשלה', 'err'); draw(); }
    });

    page.addEventListener('click', e => {
      const t = e.target;
      const chip = t.closest('[data-f]');
      if (chip) { filter = chip.dataset.f; draw(); return; }
      const flag = t.closest('[data-flag]');
      if (flag) { flags[flag.dataset.flag] = !flags[flag.dataset.flag]; draw(); return; }
      if (t.closest('[data-prob]')) { probOnly = !probOnly; draw(); return; }
      if (t.closest('[data-hide]')) { hideStopped = !hideStopped; draw(); return; }
      if (t.closest('#mdsColsBtn')) { const mn = $('#mdsColsMenu'); mn.hidden = !mn.hidden; return; }
      if (t.closest('[data-bulkclear]')) { selected.clear(); draw(); return; }
      const grpRow = t.closest('tr.mds-group');
      if (grpRow) { const ck = S.grp + '|' + grpRow.dataset.grp; collapsed.has(ck) ? collapsed.delete(ck) : collapsed.add(ck); draw(); return; }
      if (t.closest('#mdsDir')) { S.dir = -S.dir; saveSort(); draw(); return; }
      if (t.closest('#mdsReset')) { S = Object.assign({}, SORT_DEFAULT); collapsed.clear(); saveSort(); draw(); return; }
      // כותרת עמודה מעדכנת את "מיין לפי" (סנכרון דו-כיווני)
      const th = t.closest('th[data-sort]');
      if (th) { const k = th.dataset.sort; if (S.s1 === k) S.dir = -S.dir; else { if (S.s2 === k) S.s2 = ''; S.s1 = k; S.dir = SORT_KEYS[k].def; } saveSort(); draw(); return; }
      const more = t.closest('[data-more]');
      if (more) { const id = Number(more.dataset.more); openNotes.has(id) ? openNotes.delete(id) : openNotes.add(id); draw(); return; }
      const add = t.closest('[data-add]');
      if (add) { openStudent(Number(add.dataset.add), true); return; }
      const thumb = t.closest('[data-thumb]');
      if (thumb) {
        const m = D.meds.find(x => x.id == thumb.dataset.thumb);
        if (m) { const imgs = medImgs(m.name); openLightbox(imgs, Math.max(0, imgs.indexOf(thumbFor(m)))); }
        return;
      }
      const info = t.closest('[data-info]');
      if (info) { const m = D.meds.find(x => x.id == info.dataset.info); if (m) openInfo(m.name); return; }
      const open = t.closest('[data-open]');
      if (open) { openStudent(Number(open.dataset.open)); return; }
      const cell = t.closest('.mds-ed');
      if (cell && !t.closest('input, textarea, select')) startEdit(cell);
    });
    $('#mdsCls').addEventListener('change', e => { cls = e.target.value; draw(); });
    $('#mdsQ').addEventListener('input', e => { q = (e.target.value || '').trim(); draw(); });
    $('#mdsXls').addEventListener('click', () => exportXls());
    $('#mdsImport').addEventListener('click', () => { if (D) openImport(); });

    bindRepliesBox();
    loadRepliesBox();
    await reload();
    drawRepliesBox();   // אם התגובות נטענו לפני שהתלמידים נטענו
    const want = window.__medsOpenSid; window.__medsOpenSid = null;
    if (want && D.studs.some(x => x.id == want)) openStudent(want);
  }

  // נתונים לכרטיס התלמיד: סטטוס נוכחי והיסטוריה. לא זורק שגיאה — בכשל מחזיר ריק.
  async function statusList() {
    if (live()) {
      const r = await window.sb.from('student_med_status').select('*');
      if (r.error) throw new Error(r.error.message);
      return r.data || [];
    }
    return (await window.store.list('student_med_status')) || [];
  }
  async function cardData(sid) {
    let status = null, hist = [];
    try { status = (await statusList()).find(x => x.student_id == sid) || null; } catch (_) { status = null; }
    try { hist = await loadHistory(sid); } catch (_) { hist = []; }
    return { status, hist };
  }

  // מבקש לפתוח כרטיס תלמיד בדף הכדורים: הדף נפתח ואז חלון התלמיד (ראה render בסוף)
  function openStudentById(sid) {
    window.__medsOpenSid = Number(sid);
    if (window.showPage) window.showPage('meds');
  }

  window.cv3Meds = { loadAll, describe, cardData, openStudentById };
  const R = window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  R.meds = render;
})();
