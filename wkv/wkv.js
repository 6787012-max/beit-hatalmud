// wkv.js — מודול "וקשרתם וכתבתם": דפי עבודה לסוגיות גמרא (פתוח לתלמיד + סגור עם תשובות).
// נרשם ל-PAGE_RENDERERS.wkv. המסך מאחורי הכניסה של האתר (MODULES, adminOnly).
// שמירה בענן: טבלת wkv_sheets (RLS: רק הבעלים). בלי window.sb (מצב הדגמה) השמירה ב-localStorage.
(function () {
  'use strict';

  const LETTERS = ['', 'ד', 'ק', 'ש', 'ר', 'ת', 'ם'];
  const LEGEND = [['ד', 'דחיה'], ['ק', 'קושיא'], ['ש', 'שאלה'], ['ר', 'ראיה'], ['ת', 'תירוץ / תשובה'], ['ם', 'ימרא']];
  const SUM_FONT_FAMILY = '"Guttman Yad","Guttman Yad-Brush","Ktav Yad CLM","Segoe Script","Comic Sans MS",cursive';
  const SUM_PX = 9.5 * 96 / 72;
  const LOCAL_KEY = 'wkv-local-sheets-v1';
  const AUTOSAVE_MS = 2000;
  // תיקיית הטקסטים לפי מיקום הקובץ הזה עצמו (לא לפי הדף שפתוח)
  const TEXTS_BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '') + 'texts/' ;
  const TEXT_FILES = ['bk-1.js'];

  let S = null;            // הסוגיה הנוכחית
  let MODE = 'closed';     // closed = סגור (עם תשובות, עריכה) | open = פתוח (לתלמיד)
  let CUR = null;          // { id|null, title } הרשומה השמורה הנוכחית
  let ROOT = null;         // האלמנט של הדף (#page-wkv)
  let view = 'list';       // list | editor
  let saveTimer = null;
  let saving = false, pendingSave = false;
  let dirty = false;        // יש שינוי שעוד לא נשמר
  let changeSeq = 0;        // מונה שינויים, כדי לדעת אם שמירה שהסתיימה כבר ישנה
  let ACT = { si: -1, li: -1 };   // המקום שבו נמצא הסמן: שלב ושורה (לכפתורי הסרגל העליון)
  let NAVLIST = [];         // רשימת הסוגיות השמורות לחלונית הצד
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  const $ = (s, r) => (r || ROOT || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const clean = s => String(s).replace(/\s+/g, ' ').trim();

  function heNum(n) {
    const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
    if (n === 15) return 'טו';
    if (n === 16) return 'טז';
    return tens[Math.floor(n / 10)] + ones[n % 10];
  }

  function toast(msg, ms) {
    const t = document.createElement('div'); t.className = 'wk-toast'; t.textContent = msg;
    document.querySelectorAll('.wk-toast').forEach(x => x.remove());
    ROOT && ROOT.appendChild(t) ; t.style.display = 'block';
    setTimeout(() => t.remove(), ms || 2600);
  }

  function newSugyaData() {
    return {
      book: 'וקשרתם וכתבתם', chapter: "פרק א'", number: '', title: 'כותרת הסוגיה', range: '',
      mishna: [],
      stages: [{ title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }]
    };
  }
  function newStage() { return { title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }; }
  function newSum(st) { return { name: st.sums.length ? 'סיכום קצר' : 'סיכום', html: '<div><b>כותרת קבועה - </b>תשובה</div>' }; }
  function normalize(d) {
    d.book = d.book || 'וקשרתם וכתבתם';
    d.mishna = d.mishna || []; d.stages = d.stages || [];
    if (!d.stages.length) d.stages = [{ title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }];
    d.stages.forEach(s => { s.lines = s.lines || []; s.sums = s.sums || []; if (!s.lines.length) s.lines.push({ t: '', k: '' }); });
    d.stages.forEach(s => s.sums.forEach(sm => { sm.html = sanitizeSum(String(sm.html || '')); }));
    return d;
  }
  function recordTitle(d) {
    return clean((d.chapter || '') + ' ' + (d.number ? 'נושא ' + d.number + "'" : '') + ' ' + (d.title || '')) || 'סוגיה ללא שם';
  }

  /* ---------- שכבת שמירה: ענן (wkv_sheets) או localStorage במצב הדגמה ---------- */
  function localAll() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (e) { return []; } }
  function localPut(arr) { localStorage.setItem(LOCAL_KEY, JSON.stringify(arr)); }
  const isLocal = () => !window.db || window.db.DEMO;

  // המשתמש המחובר (הבעלים של הדפים). מנהל רואה בענן גם דפים של אחרים, אבל הרשימה מציגה רק את שלו.
  async function ownerId() {
    try { const s = await window.sb.auth.getSession(); return s && s.data && s.data.session ? s.data.session.user.id : null; } catch (e) { return null; }
  }
  const Store = {
    async list() {
      if (isLocal()) return { ok: true, data: localAll().map(r => ({ id: r.id, title: r.title, updated_at: r.updated_at })).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')) };
      const uid = await ownerId();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const r = await window.db.list('wkv_sheets', { select: 'id,title,updated_at', eq: { owner: uid }, order: 'updated_at', asc: false });
      return r;
    },
    async get(id) {
      if (isLocal()) { const r = localAll().find(x => x.id === id); return r ? { ok: true, data: r.data } : { ok: false, error: 'לא נמצא' }; }
      const r = await window.db.list('wkv_sheets', { select: 'id,title,data', eq: { id } });
      if (!r.ok) return r;
      return r.data && r.data[0] ? { ok: true, data: r.data[0].data } : { ok: false, error: 'לא נמצא' };
    },
    async create(title, data) {
      const now = new Date().toISOString();
      if (isLocal()) { const id = 'loc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7); const arr = localAll(); arr.push({ id, title, data, updated_at: now }); localPut(arr); return { ok: true, id }; }
      const r = await window.db.insert('wkv_sheets', { title, data, updated_at: now });
      if (!r.ok) return r;
      return { ok: true, id: r.data && r.data[0] && r.data[0].id };
    },
    async update(id, title, data) {
      const now = new Date().toISOString();
      if (isLocal()) { const arr = localAll(); const x = arr.find(y => y.id === id); if (x) { x.title = title; x.data = data; x.updated_at = now; localPut(arr); } return { ok: true }; }
      const r = await window.db.update('wkv_sheets', id, { title, data, updated_at: now });
      // בלי שגיאה אבל בלי שורה שעודכנה = לא נשמר (למשל הרשאה שנלקחה, או דף של מישהו אחר)
      if (r.ok && (!r.data || r.data.length === 0)) return { ok: false, error: 'לא עודכנה אף שורה' };
      return r;
    },
    async remove(id) {
      if (isLocal()) { localPut(localAll().filter(x => x.id !== id)); return { ok: true }; }
      return window.db.remove('wkv_sheets', id);
    }
  };

  function setStatus(txt) { const s = $('#wkStatus'); if (s) s.textContent = txt; }

  function scheduleSave() {
    if (!CUR) return;
    dirty = true; changeSeq++;
    setStatus('ממתין לשמירה...');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, AUTOSAVE_MS);
  }
  const NOSAVE_MSG = 'לא נשמר באתר, השינויים שמורים במחשב הזה. נסו שוב בעוד רגע';
  const BACKUP_KEY = 'wkv-backup-v1';
  // גיבוי במחשב של השינוי שלא נשמר לאתר. בלי זה ההודעה "השינויים שמורים במחשב הזה" לא הייתה נכונה.
  function keepBackup(title, data) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ title, data, at: Date.now() })); } catch (e) { }
  }
  async function doSave() {
    if (!S) return;
    if (saving) { pendingSave = true; return; }
    saving = true; setStatus('שומר...');
    const seq = changeSeq;
    // לוכדים את הסוגיה, את המזהה ואת העותק של המידע לפני ה-await: שמירה שמתחילה לא כותבת לסוגיה אחרת שנפתחה בינתיים
    const cur = CUR, snap = JSON.parse(JSON.stringify(S));
    try {
      const title = recordTitle(snap);
      let r;
      if (!cur.id) {
        r = await Store.create(title, snap);
        if (r.ok) cur.id = r.id;
      } else {
        r = await Store.update(cur.id, title, snap);
      }
      const navChanged = !cur.id || cur.title !== title || !NAVLIST.some(x => x.id === cur.id);
      cur.title = title;
      if (r.ok) {
        try { const b = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); if (b && b.title === title) localStorage.removeItem(BACKUP_KEY); } catch (e) { }
        if (navChanged && view === 'editor') fillNav();
        if (CUR === cur && seq === changeSeq) dirty = false;
        setStatus((isLocal() ? 'נשמר במחשב הזה בלבד ' : 'נשמר ') + new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }));
      } else {
        keepBackup(title, snap);
        setStatus(NOSAVE_MSG);
        console.warn('[wkv] save', r.error);
      }
    } catch (e) { keepBackup(recordTitle(snap), snap); setStatus(NOSAVE_MSG); console.warn('[wkv] save', e); }
    saving = false;
    if (pendingSave) { pendingSave = false; scheduleSave(); }
  }

  /* ---------- ביטול וחזרה (עד 50 צעדים) ---------- */
  // פעולת מבנה (הוספה, מחיקה, הזזה, אות, הכנסת גמרא) נשמרת לפני ביצועה. שינוי טקסט נשמר אחרי שנייה בלי הקלדה.
  const UNDO_MAX = 50;
  let UNDO = [], REDO = [];
  let TXT_BASE = null, txtTimer = null;
  let lastStructural = false;   // האם הפעולה האחרונה מבנית: אז הביטול שלנו, לא של הדפדפן (שהתאפס עם הרינדור)
  function pushUndo(json) { UNDO.push(json); if (UNDO.length > UNDO_MAX) UNDO.shift(); }
  function endTextBurst() {
    clearTimeout(txtTimer); txtTimer = null;
    if (TXT_BASE !== null && S && JSON.stringify(S) !== TXT_BASE) { pushUndo(TXT_BASE); REDO = []; }
    TXT_BASE = null;
  }
  function beforeStructural() {
    endTextBurst();
    if (S) {
      const j = JSON.stringify(S);
      if (UNDO[UNDO.length - 1] !== j) pushUndo(j);   // לא רושמים צעד ריק (למשל הזזה של שלב שכבר למעלה)
      REDO = [];
    }
    lastStructural = true;
  }
  // נקרא לפני ששינוי טקסט נכנס ל-S: לוכדים את המצב לפני ההקלדה
  function noteTextChange() {
    if (TXT_BASE === null && S) TXT_BASE = JSON.stringify(S);
    lastStructural = false;
    clearTimeout(txtTimer); txtTimer = setTimeout(endTextBurst, 1000);
  }
  function applySnapshot(json) {
    S = normalize(JSON.parse(json));
    render(); fillNavStages(); scheduleSave();
    lastStructural = true;
  }
  function undo() {
    if (MODE === 'open' || !S) { toast('עוברים ללשונית "סגור" כדי לבטל.'); return; }
    endTextBurst();
    if (!UNDO.length) { toast('אין עוד פעולות לבטל.', 2200); return; }
    REDO.push(JSON.stringify(S));
    applySnapshot(UNDO.pop());
  }
  function redo() {
    if (MODE === 'open' || !S) { toast('עוברים ללשונית "סגור" כדי לחזור.'); return; }
    endTextBurst();
    if (!REDO.length) { toast('אין מה להחזיר.', 2200); return; }
    pushUndo(JSON.stringify(S));
    applySnapshot(REDO.pop());
  }
  document.addEventListener('keydown', e => {
    if (view !== 'editor' || !ROOT || MODE === 'open' || !(e.ctrlKey || e.metaKey)) return;
    const t = e.target;
    if (t && t.closest && t.closest('.wk-modal, input, textarea, select')) return;   // בחלונות ובשדות הטופס: הדפדפן
    const k = (e.key || '').toLowerCase();
    const inText = !!(t && t.closest && t.closest('#wkSheet [contenteditable="true"]'));
    if (inText && !lastStructural) return;   // הקלדה רגילה: מבטלים את ההקלדה בדפדפן
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  /* ---------- ניקוי HTML של סיכום: רק <div> ו-<b> ---------- */
  function sanitizeSum(html) {
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const paras = []; let cur = '';
    const flush = () => { if (cur.replace(/<[^>]*>/g, '').trim() !== '' || cur.includes('<b>')) paras.push(cur); cur = ''; };
    const walk = (node, inB) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { cur += esc(n.nodeValue.replace(/ /g, ' ')); }
        else if (n.nodeType === 1) {
          const tag = n.tagName.toLowerCase();
          const bold = tag === 'b' || tag === 'strong' || /font-weight:\s*(bold|[6-9]00)/i.test(n.getAttribute('style') || '');
          if (tag === 'br') { flush(); continue; }
          if (tag === 'div' || tag === 'p') { flush(); walk(n, inB); flush(); continue; }
          if (bold && !inB) { cur += '<b>'; walk(n, true); cur += '</b>'; }
          else walk(n, inB);
        }
      }
    };
    walk(tpl.content, false); flush();
    return paras.map(p => '<div>' + p.replace(/<b><\/b>/g, '') + '</div>').join('');
  }

  /* ---------- מדידת רוחב טקסט (לקו התשובה בפתוח) ---------- */
  let _cv = null;
  function measure(text, bold) {
    _cv = _cv || document.createElement('canvas').getContext('2d');
    _cv.font = (bold ? 'bold ' : '') + SUM_PX + 'px ' + SUM_FONT_FAMILY;
    return _cv.measureText(text).width;
  }
  // בודק אם גופן מותקן: אם רוחב הטקסט זהה לגופן הגיבוי, הגופן לא מותקן.
  function fontInstalled(name) {
    const cv = document.createElement('canvas').getContext('2d');
    const sample = 'שלום עולם הסוגיה 0123456789';
    cv.font = '40px monospace'; const base = cv.measureText(sample).width;
    cv.font = '40px "' + name + '", monospace'; return cv.measureText(sample).width !== base;
  }
  const PUNCT = /^(\s*[-–—:]?\s*)([\s\S]*?)(\s*[.,;:!?]*\s*)$/;
  /* פתוח: הדף נבנה בדיוק כמו ב"סגור" (כולל טקסט התשובה), מודדים כל קטע שורה של כל תשובה (Range.getClientRects)
     ומחליפים אותו ב-span ריק ברוחב שנמדד עם קו תחתון. אחרי ההחלפה טקסט התשובה כבר לא קיים בדף.
     הפיסוק שלפני ואחרי התשובה (מקף, פסיק, נקודה) נשאר כטקסט במקומו, כמו ב"סגור". */
  function blankTextNode(node, whole) {
    const t = node.nodeValue;
    let pre = '', core = t, post = '';
    if (!whole) { const m = PUNCT.exec(t); pre = m[1]; core = m[2]; post = m[3]; }
    else { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); pre = m[1]; core = m[2]; post = m[3]; }
    if (!core.trim()) return;
    const par = node.parentNode;
    node.nodeValue = pre;
    const cn = document.createTextNode(core), pn = document.createTextNode(post);
    par.insertBefore(cn, node.nextSibling); par.insertBefore(pn, cn.nextSibling);
    const rg = document.createRange(); rg.selectNodeContents(cn);
    const rects = Array.from(rg.getClientRects()).filter(r => r.width > 0.5).sort((x, y) => x.top - y.top || x.left - y.left);
    const lines = [];
    rects.forEach(r => {
      const L = lines[lines.length - 1];
      if (L && Math.abs(r.top - L.top) < r.height / 2) { L.left = Math.min(L.left, r.left); L.right = Math.max(L.right, r.right); }
      else lines.push({ top: r.top, left: r.left, right: r.right });
    });
    const frag = document.createDocumentFragment();
    // ה-span הוא inline בגודל גופן 0 עם ריפוד ברוחב שנמדד, ובתוכו רווח קשיח (U+00A0) שמחבר אותו לפיסוק הצמוד,
    // כמו שהמילה והפיסוק צמודים ב"סגור" (inline-block היה מאפשר שבירת שורה לפני הפיסוק).
    lines.forEach((L, i) => {
      if (i) frag.appendChild(document.createElement('br'));
      const sp = document.createElement('span'); sp.className = 'bw'; sp.textContent = '\u00a0';
      sp.style.paddingRight = (L.right - L.left).toFixed(2) + 'px';
      frag.appendChild(sp);
    });
    par.replaceChild(frag, cn);
  }
  function blankAnswers(root) {
    const targets = [];
    root.querySelectorAll('.sumtext').forEach(tx => {
      const tw = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
      let n; while ((n = tw.nextNode())) if (!n.parentElement.closest('b')) targets.push([n, false]);
    });
    root.querySelectorAll('h2.sh .otitle').forEach(el => { if (el.firstChild && el.firstChild.nodeType === 3) targets.push([el.firstChild, true]); });
    targets.forEach(([n, w]) => blankTextNode(n, w));
  }
  function fitOpenSums(root) { blankAnswers(root); }

  /* ---------- בניית הדף ---------- */
  function headHtml(cls) {
    return `<div class="${cls}"><div class="w">וקשרתם</div><div class="c"><b>${esc(S.chapter)}</b><br>נושא ${esc(S.number)}' – ${esc(S.title)}</div><div class="w">וכתבתם</div></div>`;
  }
  function footHtml(cls) {
    const first = [['ד', 'חיה'], ['ק', 'ושיא'], ['ש', 'אלה'], ['ר', 'איה'], ['ת', 'ירוץ / תשובה'], ['ם', 'ימרא']];
    return `<div class="${cls}"><div class="l1">${first.map(([a, b]) => `<b>${a}</b>${b}`).join(' ')}</div><div class="l2">כל שישנו בקשירה וישנו בכתיבה – זו תכלית ההבנה והידיעה!</div></div>`;
  }
  function sheetHtml(open, editable) {
    const ce = editable ? ' contenteditable="true"' : '';
    const showCtl = editable && !open;
    let h = `<div class="sheet-mark">פתוח – לתלמיד</div>`;
    h += '<table class="ptable"><thead><tr><td>' + headHtml('phead') + '</td></tr></thead><tfoot><tr><td>' + footHtml('pfoot') + '</td></tr></tfoot><tbody><tr><td>';
    // בלי משנה: בעורך מקום מקווקו לכתיבה (בדפי ההדפסה והוורד התיבה לא מופיעה בכלל)
    if (S.mishna.length) h += `<div class="mishna"><div class="mh">מתני׳</div><div class="mt" data-f="mishna"${ce}>${S.mishna.map(l => '<div>' + esc(l) + '</div>').join('')}</div></div>`;
    else if (editable) h += `<div class="mishna mishna-empty"><div class="mh">מתני׳</div><div class="mt" data-f="mishna" contenteditable="true" data-ph="לחצו כאן להוספת משנה (לא חובה)"></div></div>`;
    h += `<h1 class="topic">נושא <span data-f="number"${ce}>${esc(S.number)}</span>' – <span data-f="title"${ce}>${esc(S.title)}</span></h1>`;
    h += `<div class="range" data-f="range"${ce}>${esc(S.range)}</div>`;
    h += '<div class="cols">';
    S.stages.forEach((st, si) => {
      h += `<section class="stage" data-si="${si}">`;
      if (showCtl) h += `<div class="ctl"><button data-act="addline" title="שורה חדשה בסוף השלב">+ שורה</button><button data-act="addsum" title="הוסף תיבת סיכום">+ סיכום</button><button data-act="addstage" title="שלב חדש אחרי זה">+ שלב</button><button data-act="up" title="הזז שלב למעלה">↑</button><button data-act="down" title="הזז שלב למטה">↓</button><button data-act="delstage" title="מחק שלב">✕</button></div>`;
      h += `<h2 class="sh"><span class="lbl">${heNum(si + 1)}]</span>` +
        (open ? `<span class="otitle">${esc(st.title)}</span>` : `<span data-f="stitle"${ce}>${esc(st.title)}</span>`) + '</h2>';
      st.lines.forEach((ln, li) => {
        const k = open ? '' : ln.k;
        const sug = !open && ln.g && ln.k ? ' sug' : '';
        h += `<div class="line" data-li="${li}"><span class="sq${sug}" data-act="sq" title="${ln.g ? 'הצעה: לחיצה מאשרת או משנה' : 'לחיצה מחליפה אות'}">${esc(k)}</span><span class="lt" data-f="line"${ce}>${esc(ln.t)}</span>` +
          (showCtl ? '<span class="lctl"><button data-act="delline" title="מחק שורה">✕</button></span>' : '') + '</div>';
      });
      st.sums.forEach((sm, xi) => {
        h += `<div class="sumbox" data-xi="${xi}"><span class="sn">${esc(sm.name)}:</span><div class="sumtext" data-f="sum"${ce}>${sm.html}</div>` +
          (showCtl ? '<span class="lctl" style="left:-26px;top:0"><button data-act="delsum" title="מחק תיבת סיכום">✕</button></span>' : '') + '</div>';
      });
      h += '</section>';
    });
    h += '</div></td></tr></tbody></table>';
    return h;
  }

  function render() {
    const host = $('#wkSheet'), wrap = $('#wkRoot');
    if (!host || !wrap) return;
    const open = MODE === 'open';
    wrap.classList.toggle('mode-open', open);
    wrap.classList.toggle('mode-closed', !open);
    host.innerHTML = sheetHtml(open, !open);
    ROOT.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === MODE));
    ROOT.querySelectorAll('[data-edit]').forEach(b => b.classList.toggle('dis', open));
    if (open) fitOpenSums(host);
    fillNavStages();
    const dn = $('#wkDocName'); if (dn && S) dn.textContent = recordTitle(S);
  }

  /* ---------- עריכה ---------- */
  function ctxOf(el) {
    const st = el.closest('.stage'), ln = el.closest('.line'), sb = el.closest('.sumbox');
    return { si: st ? +st.dataset.si : -1, li: ln ? +ln.dataset.li : -1, xi: sb ? +sb.dataset.xi : -1 };
  }
  function onInput(e) {
    const el = e.target.closest('[data-f]'); if (!el) return;
    noteTextChange();
    const f = el.dataset.f, c = ctxOf(el);
    if (f === 'number') S.number = clean(el.textContent);
    else if (f === 'title') S.title = clean(el.textContent);
    else if (f === 'range') S.range = clean(el.textContent);
    else if (f === 'mishna') S.mishna = el.innerText.split('\n').map(x => x.trim()).filter(Boolean);
    else if (f === 'stitle') S.stages[c.si].title = clean(el.textContent);
    else if (f === 'line') { const ln = S.stages[c.si].lines[c.li]; ln.t = clean(el.textContent); }
    else if (f === 'sum') S.stages[c.si].sums[c.xi].html = sanitizeSum(el.innerHTML);
    scheduleSave();
  }
  function focusLine(si, li) {
    const el = ROOT.querySelector(`.stage[data-si="${si}"] .line[data-li="${li}"] .lt`);
    if (el) { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  }
  function onKeyDown(e) {
    if (MODE === 'open') return;
    const el = e.target.closest('[data-f="line"]');
    if (el) {
      const c = ctxOf(el);
      if (e.key === 'Enter') {
        e.preventDefault(); beforeStructural();
        S.stages[c.si].lines.splice(c.li + 1, 0, { t: '', k: '' });
        render(); focusLine(c.si, c.li + 1); scheduleSave();
      } else if (e.key === 'Backspace' && el.textContent === '' && S.stages[c.si].lines.length > 1) {
        e.preventDefault(); beforeStructural();
        S.stages[c.si].lines.splice(c.li, 1);
        render(); focusLine(c.si, Math.max(0, c.li - 1)); scheduleSave();
      }
    }
    if (e.target.closest('[data-f="stitle"],[data-f="number"],[data-f="title"],[data-f="range"]') && e.key === 'Enter') e.preventDefault();
  }
  function onPaste(e) {
    if (MODE === 'open') return;
    const el = e.target.closest('[contenteditable]'); if (!el) return;
    e.preventDefault();
    const txt = (e.clipboardData || window.clipboardData).getData('text/plain');
    const single = el.closest('[data-f="line"],[data-f="stitle"],[data-f="number"],[data-f="title"],[data-f="range"]');
    document.execCommand('insertText', false, single ? txt.replace(/\s*\n\s*/g, ' ') : txt);
  }
  function onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || MODE === 'open') return;
    const act = b.dataset.act; const c = ctxOf(b);
    const st = S.stages[c.si];
    if (act !== 'delstage') beforeStructural();   // מחיקת שלב נרשמת רק אחרי אישור
    if (act === 'sq') {
      const ln = st.lines[c.li];
      if (ln.g) { delete ln.g; b.classList.remove('sug'); scheduleSave(); return; }   // לחיצה ראשונה מאשרת את ההצעה
      ln.k = LETTERS[(LETTERS.indexOf(ln.k) + 1) % LETTERS.length];
      b.textContent = ln.k; scheduleSave(); return;
    }
    if (act === 'delline') { if (st.lines.length > 1) st.lines.splice(c.li, 1); else st.lines[0] = { t: '', k: '' }; }
    else if (act === 'addline') { st.lines.push({ t: '', k: '' }); render(); focusLine(c.si, st.lines.length - 1); scheduleSave(); return; }
    else if (act === 'addsum') st.sums.push(newSum(st));
    else if (act === 'delsum') st.sums.splice(c.xi, 1);
    else if (act === 'addstage') S.stages.splice(c.si + 1, 0, newStage());
    else if (act === 'delstage') { if (S.stages.length > 1 && confirm('למחוק את כל השלב?')) { beforeStructural(); S.stages.splice(c.si, 1); } else return; }
    else if (act === 'up' && c.si > 0) { [S.stages[c.si - 1], S.stages[c.si]] = [S.stages[c.si], S.stages[c.si - 1]]; }
    else if (act === 'down' && c.si < S.stages.length - 1) { [S.stages[c.si + 1], S.stages[c.si]] = [S.stages[c.si], S.stages[c.si + 1]]; }
    render(); scheduleSave();
  }

  /* ---------- הצעת אותיות (להתחלה בלבד; הרב מחליט) ---------- */
  function guessLetter(t) {
    t = t.trim();
    if (/[?]["'״׳]*$/.test(t)) return 'ש';
    if (/^(ד?תנו רבנן|דתניא|תניא|תא שמע|והתנן|דתנן|תנן)/.test(t)) return 'ר';
    return '';
  }
  function suggestLetters() {
    beforeStructural();
    let n = 0;
    S.stages.forEach(st => st.lines.forEach(ln => {
      if (ln.k) return;
      const g = guessLetter(ln.t);
      if (g) { ln.k = g; ln.g = true; n++; }
    }));
    render(); scheduleSave();
    toast('הוצעו אותיות ל-' + n + ' ריבועים (מסגרת מקווקות). הרב צריך לעבור ולאשר בלחיצה על כל ריבוע.', 5000);
  }

  /* ---------- הכנס גמרא ---------- */
  function loadTextFiles() {
    if (window.__wkvTextsLoading) return window.__wkvTextsLoading;
    window.WKV_TEXTS = window.WKV_TEXTS || [];
    window.__wkvTextsLoading = Promise.all(TEXT_FILES.map(f => new Promise((res) => {
      const s = document.createElement('script'); s.src = TEXTS_BASE + f; s.onload = res; s.onerror = res; document.head.appendChild(s);
    })));
    return window.__wkvTextsLoading;
  }
  function splitLines(text) {
    // שורה = משפט שמסתיים בסימן שאלה, נקודה, נקודתיים או נקודה-פסיק. קו מפריד (–) לא מפצל.
    return text.split(/(?<=[?.:;]["'״׳)»]*)\s+/).map(clean).filter(Boolean);
  }
  // ניקוי קטע מהספרייה: בלי "גמ׳" / "מתני׳" בתחילתו, וגרשיים כמו בקבצי הרב (" ו-')
  function cleanGemara(t) {
    return clean(t.replace(/^(?:גמ|מתני)[׳'"״]\s*/, '').replace(/״/g, '"').replace(/׳/g, "'"));
  }
  function openInsertDialog() {
    const bg = document.createElement('div'); bg.className = 'wk-modal-bg wkv-root';
    const stagesOpts = S.stages.map((st, i) => `<option value="${i}"${i === S.stages.length - 1 ? ' selected' : ''}>${heNum(i + 1)}] ${esc(st.title)}</option>`).join('');
    bg.innerHTML = `<div class="wk-modal">
      <h3>הכנס גמרא</h3>
      <div style="font-size:.86rem;color:#5f6f7e">בוחרים טקסט מספריית הגמרא שבאתר. השורות נחתכות לפי סימני פיסוק, והאותיות מוצעות בלבד.</div>
      <label>מסכת ופרק</label><select id="wkBook"><option value="">טוען...</option></select>
      <label>מאיפה (מילים מתחילת הקטע)</label><input id="wkFrom" placeholder="למשל: השור">
      <label>עד איפה (מילים מסוף הקטע)</label><input id="wkTo" placeholder="למשל: כהרי הבור">
      <label>שלב שאליו מוסיפים את השורות</label><select id="wkStage">${stagesOpts}</select>
      <label>סימון מילה בתוך הקטע שנבחר</label><input id="wkSearch" placeholder="מילה שתסומן בתצוגה המקדימה (לא מחפש בפרק)">
      <div class="wk-prev" id="wkPrev">בחרו פרק כדי לראות את הטקסט.</div>
      <div class="wk-actions"><button class="wk-ok" id="wkOk">הוסף לשלב</button><button id="wkCancel">ביטול</button></div>
    </div>`;
    document.body.appendChild(bg);
    const close = () => bg.remove();
    bg.querySelector('#wkCancel').onclick = close;
    bg.addEventListener('click', e => { if (e.target === bg) close(); });

    let rec = null, segs = [];
    const sel = bg.querySelector('#wkBook');
    loadTextFiles().then(() => {
      const list = (window.WKV_TEXTS || []).filter(t => t && t.pages);
      sel.innerHTML = list.length ? list.map((t, i) => `<option value="${i}">${esc(t.tractate)} ${esc(t.chapter)}</option>`).join('') : '<option value="">אין ספריות טקסט</option>';
      if (list.length) { rec = list[0]; sel.value = '0'; update(); }
    });
    sel.onchange = () => { rec = (window.WKV_TEXTS || [])[+sel.value] || null; update(); };

    // כל הקטעים של הפרק, בסדר דפים
    function allSegs() {
      if (!rec) return [];
      const out = [];
      rec.pages.slice().sort((a, b) => a.daf - b.daf || (a.amud < b.amud ? -1 : 1)).forEach(p => {
        const label = p.daf + (p.amud === 'a' ? 'א' : 'ב');
        p.segments.forEach(s => out.push({ text: s, daf: label, dafNum: p.daf, amud: p.amud }));
      });
      return out;
    }
    function findIdx(list, q, from) {
      q = clean(q); if (!q) return from;
      for (let i = from; i < list.length; i++) if (list[i].text.indexOf(q) !== -1) return i;
      return -1;
    }
    function update() {
      const all = allSegs();
      const from = clean(bg.querySelector('#wkFrom').value), to = clean(bg.querySelector('#wkTo').value);
      const q = clean(bg.querySelector('#wkSearch').value);
      let a = from ? findIdx(all, from, 0) : 0;
      let b = -1;
      if (a >= 0 && to) { b = findIdx(all, to, a); }
      else if (a >= 0) b = Math.min(all.length - 1, a + 9);
      if (a < 0) { segs = []; bg.querySelector('#wkPrev').innerHTML = '<p>לא נמצא "' + esc(from) + '" בפרק.</p>'; return; }
      // "עד איפה" שלא נמצא: לא מכניסים קטע אחד בשקט, אלא מודיעים
      if (to && b < 0) { segs = []; bg.querySelector('#wkPrev').innerHTML = '<p>לא נמצא "' + esc(to) + '" אחרי "' + esc(from) + '" בפרק.</p>'; return; }
      if (b < 0) b = a;
      segs = all.slice(a, b + 1);
      const prev = segs.map(s => '<p>' + (q && s.text.indexOf(q) !== -1 ? esc(s.text).split(esc(q)).join('<mark>' + esc(q) + '</mark>') : esc(s.text)) + '</p>');
      bg.querySelector('#wkPrev').innerHTML = segs.length ? `<div style="font-size:.8rem;color:#5f6f7e">${segs.length} קטעים · ${esc(segs[0].daf)} עד ${esc(segs[segs.length - 1].daf)}</div>` + prev.join('') : '<p>אין קטעים לטווח הזה.</p>';
    }
    ['#wkFrom', '#wkTo', '#wkSearch'].forEach(s => bg.querySelector(s).addEventListener('input', update));

    bg.querySelector('#wkOk').onclick = () => {
      if (!segs.length) { toast('אין טקסט לטווח שנבחר.'); return; }
      beforeStructural();
      const st = S.stages[+bg.querySelector('#wkStage').value] || S.stages[S.stages.length - 1];
      // שלב ריק (שורה ריקה אחת) מתמלא; אחרת השורות מצטרפות לסוף השלב
      if (st.lines.length === 1 && !st.lines[0].t && !st.lines[0].k) st.lines.length = 0;
      let added = 0;
      segs.forEach(sg => splitLines(sg.text).forEach(raw => {
        const t = cleanGemara(raw);
        if (!t) return;
        const g = guessLetter(t);
        st.lines.push({ t, k: g, g: g ? true : undefined });
        added++;
      }));
      // שדה "מאיפה עד איפה" ריק: ממלאים לפי הדפים שנבחרו
      if (!clean(S.range) && segs.length) {
        const a = segs[0], b = segs[segs.length - 1];
        S.range = `מדף ${heNum(a.dafNum)} ${a.amud === 'a' ? 'ע"א' : 'ע"ב'} עד דף ${heNum(b.dafNum)} ${b.amud === 'a' ? 'ע"א' : 'ע"ב'}`;
      }
      // הסרת שדה g ריק כדי לא לשמור אותו
      st.lines.forEach(l => { if (!l.g) delete l.g; });
      close(); render(); scheduleSave();
      toast('נוספו ' + added + ' שורות לשלב. ההצעות לריבועים מסומנות במסגרת מקווקות.', 4500);
    };
  }

  /* ---------- קובץ עבודה (JSON) ---------- */
  function download(name, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function fileBase() { return `${S.book} - נושא ${S.number || 'ללא מספר'}`; }
  function saveJson() {
    download(fileBase() + ' - גיבוי.json', new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
    toast('נשמר גיבוי למחשב. אפשר לפתוח אותו שוב בכפתור "פתיחת גיבוי".');
  }
  function loadJsonFile(file, cb) {
    const r = new FileReader();
    r.onload = () => { try { cb(normalize(JSON.parse(r.result))); } catch (e) { alert('הקובץ לא תקין'); } };
    r.readAsText(file);
  }

  /* ---------- הדפסה: מעתיקים את הדף ל-#wkv-print-host ישירות תחת body ---------- */
  function printMode(mode) {
    let host = document.getElementById('wkv-print-host');
    if (host) host.remove();
    host = document.createElement('div'); host.id = 'wkv-print-host'; host.className = 'wkv-root mode-' + mode;
    host.innerHTML = '<div class="wk-wrap" style="padding:0;display:block"><div class="sheet" style="width:auto;min-height:0;padding:0;box-shadow:none">' + sheetHtml(mode === 'open', false) + '</div></div>';
    host.querySelectorAll('.sq.sug').forEach(el => { el.textContent = ''; el.classList.remove('sug'); });
    document.body.appendChild(host);
    if (mode === 'open') {
      // מדידה ברוחב הדפסה אמיתי (A4 פחות שוליים), ואז מחזירים להסתרה
      host.style.cssText = 'display:block;position:absolute;left:-9999px;top:0;width:188mm';
      fitOpenSums(host);
      host.style.cssText = '';
    }
    document.body.classList.add('wkv-printing');
    try { window.print(); } finally {
      document.body.classList.remove('wkv-printing');
      host.remove();
    }
  }

  /* ---------- ייצוא וורד (docx) בלי ספרייה חיצונית ---------- */
  const _crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = _crcT[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipStore(files) {
    const enc = new TextEncoder(); const now = new Date();
    const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    const dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + data.length;
    }
    let csize = 0; central.forEach(c => csize += c.length);
    const eo = new DataView(new ArrayBuffer(22));
    eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, files.length, true); eo.setUint16(10, files.length, true); eo.setUint32(12, csize, true); eo.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(eo.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  const X = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const BODY_FONT = 'David', SUM_FONT = 'Guttman Yad', HEAD_FONT = 'Guttman Mantova';
  function rPr(o) {
    const f = o.font || BODY_FONT;
    let x = `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:hint="cs"/>`;
    if (o.b) x += '<w:b/><w:bCs/>';
    if (o.sz) x += `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>`;
    if (o.u) x += '<w:u w:val="single"/>';
    if (o.bdr) x += '<w:bdr w:val="single" w:sz="8" w:space="0" w:color="000000"/>';
    x += '<w:rtl/>';
    return `<w:rPr>${x}</w:rPr>`;
  }
  const R = (t, o = {}) => `<w:r>${rPr(o)}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  function P(runs, o = {}) {
    let x = '';
    if (o.keepNext) x += '<w:keepNext/>';
    if (o.keepLines) x += '<w:keepLines/>';
    if (o.bdr) {
      const sz = o.bdrSz || 8, sp = o.bdrSp == null ? 2 : o.bdrSp;
      x += '<w:pBdr>' + ['top', 'left', 'bottom', 'right'].map(s => `<w:${s} w:val="${o.bdr}" w:sz="${sz}" w:space="${sp}" w:color="000000"/>`).join('') + '</w:pBdr>';
    }
    x += '<w:bidi/>';
    x += `<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}"${o.line ? ` w:line="${o.line}" w:lineRule="auto"` : ''}/>`;
    if (o.ind) x += `<w:ind w:left="${o.ind[0]}" w:right="${o.ind[1]}"${o.hang ? ` w:hanging="${o.hang}"` : ''}/>`;
    x += `<w:jc w:val="${o.jc || 'both'}"/>`;
    if (o.outline != null) x += `<w:outlineLvl w:val="${o.outline}"/>`;
    if (o.sect) x += o.sect;
    return `<w:p><w:pPr>${x}</w:pPr>${runs}</w:p>`;
  }
  function nbspBlank(n, o) { return R(' '.repeat(n), Object.assign({ u: true }, o)); }
  function sumRuns(html, open) {
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const base = { font: SUM_FONT, sz: 19 };
    const nb = measure('\u00a0', false) || 3;
    const out = [];
    for (const p of tpl.content.children) {
      let s = '';
      for (const n of p.childNodes) {
        if (n.nodeType === 1 && n.tagName === 'B') { s += R(n.textContent, Object.assign({ b: true }, base)); continue; }
        const t = n.textContent;
        if (!open || !t.trim()) { s += R(t, base); continue; }
        const m = PUNCT.exec(t);
        if (m[1]) s += R(m[1], base);
        m[2].split(/(\s+)/).forEach(w => {
          if (!w) return;
          if (/^\s+$/.test(w)) s += R(' ', Object.assign({ u: true }, base));
          else s += R('\u00a0'.repeat(Math.max(1, Math.round(measure(w, false) / nb))), Object.assign({ u: true }, base));
        });
        if (m[3]) s += R(m[3], base);
      }
      out.push(s);
    }
    return out;
  }
  /* סיכום פתוח בוורד: טבלה של עמודה אחת ברוחב העמודה. כל שורה בטבלה = קו כתיבה לכל רוחב התא (גבול תחתון של השורה).
     מספר השורות לכל פסקה מוערך לפי רוחב הטקסט המלא (גם התשובה) בעמודה, כדי שהגובה יהיה קרוב ל"סגור". */
  let _cvB = null;
  function measureBody(text, px) {
    _cvB = _cvB || document.createElement('canvas').getContext('2d');
    _cvB.font = px + 'px David,"David CLM","David Libre",serif';
    return _cvB.measureText(text).width;
  }
  // כותרת שלב פתוחה: קו תחתון על רווחים קשיחים באורך הכותרת (נמדד באותו גופן וגודל), באותה פריסה כמו ב"סגור"
  function openHeadRuns(lbl, title) {
    const px = 13 * 96 / 72, nb = measureBody('\u00a0', px) || 4;
    let runs = R(lbl + ' ', { sz: 26 });
    String(title).split(/\s+/).filter(Boolean).forEach((w, i) => {
      if (i) runs += R(' ', { sz: 26, u: true });
      runs += R('\u00a0'.repeat(Math.max(1, Math.round(measureBody(w, px) / nb))), { sz: 26, u: true });
    });
    return runs;
  }
  function sqRun(k) { return R(k ? ' ' + k + ' ' : '    ', { b: true, sz: 24, bdr: true }); }
  const SECT_COMMON = (cols, type) =>
    // סדר לפי הסכמה של OOXML: הפניות לכותרות קודם, אחר כך type, ואז pgSz (סדר שגוי גורם לוורד להתלונן על תוכן לא קריא)
    `<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/>${type ? `<w:type w:val="${type}"/>` : ''}` +
    `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1250" w:right="700" w:bottom="1750" w:left="700" w:header="450" w:footer="350" w:gutter="0"/>` +
    `${cols}<w:bidi/><w:rtlGutter/></w:sectPr>`;
  function buildDocument(open) {
    const parts = [];
    const mb = { bdr: 'single', bdrSz: 8, bdrSp: 3, ind: [500, 500] };
    if (S.mishna.length) {   // בלי משנה: התיבה לא מופיעה בוורד
      parts.push(P(R('מתני׳', { u: true, sz: 24 }), Object.assign({ jc: 'center', keepNext: true }, mb)));
      S.mishna.forEach(l => parts.push(P(R(l, { sz: 24 }), Object.assign({ keepLines: true }, mb))));
    }
    parts.push(P(R(`נושא ${S.number}' – ${S.title}`, { font: HEAD_FONT, sz: 32 }), { jc: 'center', before: 280, after: 40, keepNext: true, outline: 0 }));
    parts.push(P(R(S.range, { sz: 22 }), { jc: 'center', after: 120, sect: SECT_COMMON('<w:cols w:space="708"/>', null) }));
    S.stages.forEach((st, si) => {
      const lbl = heNum(si + 1) + ']';
      const hRuns = open ? openHeadRuns(lbl, st.title) : R(lbl + ' ' + st.title, { sz: 26 });
      parts.push(P(hRuns, { jc: 'center', keepNext: true, bdr: 'single', bdrSz: 12, bdrSp: 2, before: 120, after: 80, ind: [60, 60], outline: 1 }));
      st.lines.forEach(ln => parts.push(P(sqRun(open || ln.g ? '' : ln.k) + R(' ') + R(ln.t, { sz: 24 }), { keepLines: true, after: 60, ind: [400, 0], hang: 400 })));
      st.sums.forEach(sm => {
        const paras = sumRuns(sm.html, open);
        const bx = { bdr: 'dashed', bdrSz: 8, bdrSp: 3, jc: 'start', ind: [90, 90], line: 276, keepLines: true };
        parts.push(P(R(sm.name + ':', { font: SUM_FONT, b: true, sz: 19 }), Object.assign({ keepNext: true, before: 40 }, bx)));
        paras.forEach((rs, i) => parts.push(P(rs, Object.assign({ keepNext: i < paras.length - 1 }, bx))));
        parts.push(P('', { after: 120, line: 120 }));
      });
    });
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const final = SECT_COMMON('<w:cols w:num="2" w:space="500"/>', 'continuous');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${parts.join('')}${final}</w:body></w:document>`;
  }
  function buildHeader() {
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    // tcBorders לפי הסכמה: top, left, bottom, right
    const cell = (w, inner, bottom) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="${bottom ? 'single' : 'nil'}" w:sz="6" w:space="0" w:color="000000"/><w:right w:val="nil"/></w:tcBorders><w:vAlign w:val="bottom"/></w:tcPr>${inner}</w:tc>`;
    const c = P(R(S.chapter, { b: true, sz: 18 }), { jc: 'center' }) + P(R(`נושא ${S.number}' – ${S.title}`, { sz: 16 }), { jc: 'center' });
    const tbl = `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="10500" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="5700"/><w:gridCol w:w="2400"/></w:tblGrid><w:tr>` +
      cell(2400, P(R('וקשרתם', { font: HEAD_FONT, sz: 40 }), { jc: 'start' }), true) + cell(5700, c, true) +
      cell(2400, P(R('וכתבתם', { font: HEAD_FONT, sz: 40 }), { jc: 'end' }), true) + '</w:tr></w:tbl>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${ns}>${tbl}${P('', { line: 120 })}</w:hdr>`;
  }
  function buildFooter() {
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const first = [['ד', 'חיה'], ['ק', 'ושיא'], ['ש', 'אלה'], ['ר', 'איה'], ['ת', 'ירוץ / תשובה'], ['ם', 'ימרא']];
    const l1 = first.map(([a, b], i) => R(a, { b: true, sz: 30 }) + R(b + (i < first.length - 1 ? '  ' : ''), { sz: 24 })).join('');
    const box = { bdr: 'single', bdrSz: 10, bdrSp: 3, jc: 'center', ind: [400, 400] };
    const num = `<w:p><w:pPr><w:bidi/><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r>${rPr({ sz: 20 })}<w:t>1</w:t></w:r></w:fldSimple></w:p>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${ns}>${P(l1, Object.assign({ keepNext: true }, box))}${P(R('כל שישנו בקשירה וישנו בכתיבה – זו תכלית ההבנה והידיעה!', { sz: 18 }), box)}${num}</w:ftr>`;
  }
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="David" w:hAnsi="David" w:cs="David"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="he-IL" w:eastAsia="he-IL" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:bidi/><w:jc w:val="both"/></w:pPr></w:style></w:styles>`;
  const SETTINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
  const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`;
  const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const DOCRELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`;
  function buildDocx(open) {
    return zipStore([
      { name: '[Content_Types].xml', data: CT }, { name: '_rels/.rels', data: RELS },
      { name: 'word/document.xml', data: buildDocument(open) }, { name: 'word/_rels/document.xml.rels', data: DOCRELS },
      { name: 'word/styles.xml', data: STYLES }, { name: 'word/settings.xml', data: SETTINGS },
      { name: 'word/header1.xml', data: buildHeader() }, { name: 'word/footer1.xml', data: buildFooter() },
    ]);
  }
  async function exportBoth() {
    download(fileBase() + ' - פתוח.docx', buildDocx(true));
    // דפדפנים חוסמים לפעמים הורדה שנייה צמודה; מרווח ארוך יותר מקטין את הסיכוי. אם נחסם — הדפדפן מציג בקשה "לאפשר הורדות מרובות".
    await new Promise(r => setTimeout(r, 1200));
    download(fileBase() + ' - סגור.docx', buildDocx(false));
    toast('הופקו שני קבצי וורד: פתוח וסגור.');
  }

  /* ---------- ייבוא מוורד (קובץ הרב עם התשובות) ---------- */
  const WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  async function readZipEntry(buf, wanted) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('לא קובץ zip');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      if (name === wanted) {
        const lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true);
        const data = u8.subarray(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize);
        if (method === 0) return new TextDecoder().decode(data);
        const ds = new DecompressionStream('deflate-raw');
        const w = ds.writable.getWriter(); w.write(data); w.close();
        return await new Response(ds.readable).text();
      }
      p += 46 + nl + el + cl;
    }
    return null;
  }
  const wel = (node, tag) => Array.from(node.getElementsByTagNameNS(WNS, tag));
  const pText = p => wel(p, 't').map(t => t.textContent).join('');
  function pStyleId(p) { const s = wel(p, 'pStyle')[0]; return s ? s.getAttributeNS(WNS, 'val') : null; }
  function hasNum(p) { return wel(p, 'numPr').length > 0; }
  function runSegs(p) {
    const segs = [];
    for (const r of wel(p, 'r')) {
      const t = wel(r, 't').map(x => x.textContent).join('');
      if (!t) continue;
      const rpr = r.getElementsByTagNameNS(WNS, 'rPr')[0];
      let b = false;
      if (rpr) { const be = rpr.getElementsByTagNameNS(WNS, 'b')[0]; if (be) { const v = be.getAttributeNS(WNS, 'val'); b = !(v === '0' || v === 'false'); } }
      if (segs.length && segs[segs.length - 1][1] === b) segs[segs.length - 1][0] += t; else segs.push([t, b]);
    }
    return segs;
  }
  function summaryHtml(p) {
    let out = '';
    for (const [text, bold] of runSegs(p)) {
      if (bold) { out += '<b>' + esc(text) + '</b>'; continue; }
      const m = PUNCT.exec(text);
      if (!m[2].trim()) { out += '<b>' + esc(text) + '</b>'; continue; }
      if (m[1]) out += '<b>' + esc(m[1]) + '</b>';
      out += esc(m[2]);
      if (m[3]) out += '<b>' + esc(m[3]) + '</b>';
    }
    return out.replace(/<\/b><b>/g, '');
  }
  async function parseWordBook(buf) {
    const docXml = await readZipEntry(buf, 'word/document.xml');
    const stXml = await readZipEntry(buf, 'word/styles.xml');
    if (!docXml) throw new Error('אין document.xml');
    const dp = new DOMParser();
    const doc = dp.parseFromString(docXml, 'application/xml');
    const h = { 1: new Set(['Heading1', '1']), 2: new Set(['Heading2', '2']) };
    if (stXml) {
      const sd = dp.parseFromString(stXml, 'application/xml');
      for (const s of wel(sd, 'style')) {
        const nm = wel(s, 'name')[0]; if (!nm) continue;
        const v = (nm.getAttributeNS(WNS, 'val') || '').toLowerCase();
        if (v === 'heading 1') h[1].add(s.getAttributeNS(WNS, 'styleId'));
        if (v === 'heading 2') h[2].add(s.getAttributeNS(WNS, 'styleId'));
      }
    }
    const body = doc.getElementsByTagNameNS(WNS, 'body')[0];
    const els = Array.from(body.children);
    const isP = e => e.localName === 'p', isT = e => e.localName === 'tbl';
    const h1 = [];
    // כותרת סוגיה: סגנון "כותרת 1", או פסקה רגילה שמתחילה ב"נושא X –" (בקובץ של הרב יש כמה כאלה בלי סגנון). לא שורות תוכן העניינים.
    const topicRe = /^נושא\s+[^\s]{1,4}?['׳"״]?\s*[–-]\s*\S/;
    els.forEach((e, i) => {
      if (!isP(e)) return;
      const t = clean(pText(e)); if (!t) return;
      const sid = pStyleId(e) || '';
      if (h[1].has(sid) || (!/toc/i.test(sid) && topicRe.test(t) && !/\d+\s*$/.test(t))) h1.push(i);
    });
    if (!h1.length) throw new Error('לא נמצאו כותרות סוגיה (כותרת 1) בקובץ');
    return { els, h1, h, isP, isT };
  }
  function extractSugya(B, idx) {
    const { els, h1, h, isP, isT } = B;
    const start = h1[idx], end = idx + 1 < h1.length ? h1[idx + 1] : els.length;
    // טבלת מתני׳: השורה הראשונה בה היא "מתני׳", ומתחתיה המשנה
    const mishnaOf = e => { const ps = wel(e, 'p').map(p => clean(pText(p))); return ps.length && ps[0].startsWith('מתני') ? ps.slice(1).filter(Boolean) : null; };
    let mishna = [];
    for (let i = start - 1; i > Math.max(start - 8, 0); i--) {
      if (isT(els[i])) { const m = mishnaOf(els[i]); if (m) { mishna = m; break; } }
    }
    const full = clean(pText(els[start]));
    const m = /^נושא\s+([^\s]+?)['׳]?\s*[–-]\s*(.*)$/.exec(full);
    const number = m ? m[1] : '', title = m ? m[2] : full;
    // מתני׳ יכולה להופיע גם אחרי הכותרת (בקובץ "עם תשובות" של הרב): לפני שורת הטווח או אחריה, ולפני השלבים.
    // מדלגים על שורות ריקות ועל טבלת מתני׳, ועוצרים בשורת טווח או בתוכן.
    let j = start + 1, range = '';
    const skipBlank = () => {
      while (j < end) {
        const e = els[j];
        if (isT(e)) { const m = mishnaOf(e); if (!m) break; if (!mishna.length) mishna = m; j++; continue; }
        if (!clean(pText(e))) { j++; continue; }   // שורה ריקה, או סימון ריק בין הפסקאות (למשל bookmarkEnd)
        break;
      }
    };
    skipBlank();
    if (j < end && isP(els[j]) && !h[2].has(pStyleId(els[j]))) { range = clean(pText(els[j])); j++; }
    skipBlank();
    const stages = []; let cur = null;
    // סוגיה שהכותרת שלה בלי סגנון: גם כותרות השלבים ("א] ...") והשורות שבה הן לפעמים פסקאות רגילות בלי מספור
    const loose = !h[1].has(pStyleId(els[start]) || '');
    for (let i = j; i < end; i++) {
      const e = els[i];
      if (isP(e)) {
        const txt = clean(pText(e));
        const looseHead = loose && !hasNum(e) && /^[א-ת]{1,3}\]\s*\S/.test(txt);
        if (h[2].has(pStyleId(e)) || looseHead) {
          if (!txt) continue;
          const mm = /^([^\]\s]+)\]\s*(.*)$/.exec(txt);
          cur = { title: mm ? mm[2] : txt, lines: [], sums: [] }; stages.push(cur);
        } else if (cur && (hasNum(e) || loose) && txt) { const k = guessLetter(txt); cur.lines.push(k ? { t: txt, k, g: true } : { t: txt, k: '' }); }
      } else if (isT(e) && cur) {
        const ps = wel(e, 'p'); const first = ps.length ? clean(pText(ps[0])) : '';
        if (!first.startsWith('סיכום')) continue;
        const paras = ps.slice(1).filter(p => clean(pText(p))).map(p => '<div>' + summaryHtml(p) + '</div>');
        cur.sums.push({ name: first.replace(/[:\s]+$/, '') || 'סיכום', html: paras.join('') });
      }
    }
    let chapterFromFile = '';
    for (let i = start - 1; i >= 0 && !chapterFromFile; i--) {
      if (isP(els[i])) { const t = clean(pText(els[i])); if (/^פרק\s+\S/.test(t) && t.length <= 30) chapterFromFile = t; }
    }
    return normalize({ book: 'וקשרתם וכתבתם', chapter: chapterFromFile || (S && S.chapter ? S.chapter : "פרק א'"), number, title, range, mishna, stages });
  }
  function pickDialog(B) {
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
      const titles = B.h1.map(i => clean(pText(B.els[i])));
      d.innerHTML = `<div class="wk-modal"><h3>איזו סוגיה לטעון?</h3><p style="margin:0 0 12px;color:#5f6f7e;font-size:.9rem">נמצאו ${titles.length} סוגיות בקובץ</p>
        ${titles.map((t, i) => `<button data-i="${i}" style="display:block;width:100%;text-align:right;margin:4px 0;padding:9px 12px;border:1px solid #e4e9ef;background:#f8fafc;border-radius:10px;font:600 .95rem var(--ui);cursor:pointer">${esc(t)}</button>`).join('')}
        <button data-i="-1" style="margin-top:10px;padding:7px 16px;border:0;background:#e4e9ef;border-radius:10px;cursor:pointer">ביטול</button></div>`;
      d.onclick = e => { const b = e.target.closest('[data-i]'); if (b || e.target === d) { d.remove(); res(b ? +b.dataset.i : -1); } };
      document.body.appendChild(d);
    });
  }

  /* ---------- מצבי מסך ---------- */
  function setMode(m) { MODE = m; render(); }

  function showEditor(data, rec) {
    // הטיימר של הסוגיה הקודמת מתבטל: הוא לא ימשיך לכתוב את התוכן החדש לרשומה הלא נכונה
    clearTimeout(saveTimer); saveTimer = null;
    clearTimeout(txtTimer); txtTimer = null; TXT_BASE = null;
    UNDO = []; REDO = []; lastStructural = false;
    S = normalize(data); CUR = rec; MODE = 'closed'; view = 'editor'; ACT = { si: -1, li: -1 };
    ROOT.innerHTML = editorShell();
    render();
    fontNote();
    setStatus(CUR.id ? 'נטען' : 'טרם נשמר');
    bindEditor();
    fillNav();
  }

  /* ---------- חלונית הניווט (רשימת הסוגיות בצד, כמו בוורד) ---------- */
  async function fillNav() {
    const box = $('#wkNavList'); if (!box) return;
    const r = await Store.list();
    if (!ROOT || !ROOT.contains(box) || view !== 'editor') return;
    NAVLIST = r.ok ? r.data : [];
    let h = NAVLIST.map(x => `<button class="nv-item${CUR && CUR.id === x.id ? ' on' : ''}" data-id="${esc(x.id)}" title="${esc(x.title)}">${esc(x.title)}</button>`).join('');
    if (CUR && !CUR.id) h = `<button class="nv-item on" disabled>${esc(recordTitle(S))} (טרם נשמרה)</button>` + h;
    box.innerHTML = h || '<div class="nv-empty">אין עדיין סוגיות שמורות.</div>';
    box.querySelectorAll('[data-id]').forEach(b => b.onclick = () => openFromNav(b.dataset.id));
  }
  function fillNavStages() {
    const box = $('#wkNavStages'); if (!box || !S) return;
    box.innerHTML = S.stages.map((st, i) => `<button class="nv-item nv-stage" data-si="${i}"><span class="nv-n">${heNum(i + 1)}]</span> ${esc(st.title)}</button>`).join('');
    box.querySelectorAll('[data-si]').forEach(b => b.onclick = () => {
      const el = ROOT.querySelector(`.stage[data-si="${b.dataset.si}"]`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }
  // שומר מה שמחכה לשמירה לפני מעבר לסוגיה אחרת. מחזיר false אם המשתמש בחר להישאר.
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!S || !dirty) return true;
    while (saving) await new Promise(r => setTimeout(r, 80));
    await doSave();
    while (saving) await new Promise(r => setTimeout(r, 80));
    clearTimeout(saveTimer); saveTimer = null; pendingSave = false;
    if (dirty) return confirm('השמירה לא הצליחה. לעבור בכל זאת ולוותר על השינוי האחרון?');
    return true;
  }
  async function openFromNav(id) {
    if (CUR && CUR.id === id) return;
    if (!(await flush())) return;
    const g = await Store.get(id);
    if (!g.ok) { alert('לא הצלחתי לפתוח: ' + g.error); return; }
    dirty = false;
    const row = NAVLIST.find(x => x.id === id);
    showEditor(g.data, { id, title: row ? row.title : '' });
  }
  async function newFromNav() {
    if (!(await flush())) return;
    dirty = false;
    showEditor(newSugyaData(), { id: null, title: '' });
  }

  /* ---------- כפתורי הסרגל העליון (בסגנון וורד) ---------- */
  const ICONS = {
    addline: '<path d="M3 6h18M3 11h9M3 16h9"/><path d="M18 12v8M14 16h8"/>',
    addstage: '<rect x="3" y="4" width="18" height="6" rx="1"/><path d="M3 15h10M3 19h10M18 14v6M15 17h6"/>',
    addsum: '<rect x="3" y="4" width="18" height="12" rx="1" stroke-dasharray="3 2"/><path d="M7 9h10M7 12h6M17 18v4M15 20h4"/>',
    insert: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v13"/>',
    suggest: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    closed: '<path d="M5 3h10l4 4v14H5z"/><path d="M8 13l3 3 5-6"/>',
    open: '<path d="M5 3h10l4 4v14H5z"/><path d="M8 10h8M8 14h8M8 18h8" stroke-dasharray="1 0"/>',
    word: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6.5 8.5l2 7 2.5-6 2.5 6 2-7"/>',
    pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><text x="12" y="17" font-size="6" text-anchor="middle" stroke="none" fill="currentColor" font-family="Arial" font-weight="700">PDF</text>',
    imp: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',
    savej: '<path d="M5 3h12l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    openj: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    bold: '<path d="M7 4h6a3.5 3.5 0 010 7H7zM7 11h7a3.5 3.5 0 010 7H7z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>'
  };
  const ic = n => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  const rb = (id, icon, label, title, extra) => `<button class="rb${extra && extra.cls ? ' ' + extra.cls : ''}" id="${id}" title="${esc(title)}"${extra && extra.attr ? ' ' + extra.attr : ''}><span class="ri">${icon}</span><span class="rl">${label}</span></button>`;
  const rbFile = (id, icon, label, title, accept) => `<label class="rb" title="${esc(title)}"><span class="ri">${icon}</span><span class="rl">${label}</span><input id="${id}" type="file" accept="${accept}" hidden></label>`;
  const LETTER_NAMES = { 'ד': 'דחיה', 'ק': 'קושיא', 'ש': 'שאלה', 'ר': 'ראיה', 'ת': 'תירוץ', 'ם': 'ימרא' };

  const curSi = () => (ACT.si >= 0 && ACT.si < S.stages.length) ? ACT.si : S.stages.length - 1;
  function ribbonAdd(act) {
    if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לערוך.'); return; }
    beforeStructural();
    const si = curSi(), st = S.stages[si];
    if (act === 'addline') { st.lines.push({ t: '', k: '' }); render(); focusLine(si, st.lines.length - 1); scheduleSave(); return; }
    if (act === 'addsum') st.sums.push(newSum(st));
    else if (act === 'addstage') { S.stages.splice(si + 1, 0, newStage()); ACT.si = si + 1; }
    render(); scheduleSave();
    const el = ROOT.querySelector(`.stage[data-si="${act === 'addstage' ? si + 1 : si}"]`);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function setLetter(k) {
    if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לערוך.'); return; }
    const st = S.stages[ACT.si], ln = st && st.lines[ACT.li];
    if (!ln) { toast('לחצו בתוך שורת גמרא, ואז בחרו אות.'); return; }
    beforeStructural();
    ln.k = k; delete ln.g;
    const sq = ROOT.querySelector(`.stage[data-si="${ACT.si}"] .line[data-li="${ACT.li}"] .sq`);
    if (sq) { sq.textContent = k; sq.classList.remove('sug'); }
    scheduleSave();
  }
  function doBold() {
    if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לערוך.'); return; }
    const sel = getSelection(), n = sel && sel.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (!el || !el.closest('.sumtext')) { toast('סמנו טקסט בתוך תיבת סיכום כדי להדגיש אותו. מודגש = קבוע, רגיל = תשובה.', 4200); return; }
    document.execCommand('bold');
  }
  // מעקב אחרי מיקום הסמן: לאיזה שלב ולאיזו שורה פועלים כפתורי הסרגל. נרשם פעם אחת.
  document.addEventListener('selectionchange', () => {
    if (view !== 'editor' || !ROOT) return;
    const s = getSelection(), n = s && s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
    const sheet = $('#wkSheet'); if (!el || !sheet || !sheet.contains(el)) return;
    const st = el.closest('.stage');
    if (st) { ACT.si = +st.dataset.si; const ln = el.closest('.line'); ACT.li = ln ? +ln.dataset.li : -1; }
    const bb = $('#wkBold');
    if (bb) { let on = false; try { on = !!el.closest('.sumtext') && document.queryCommandState('bold'); } catch (e) { } bb.classList.toggle('on', on); }
  });

  function editorShell() {
    const letters = ['ד', 'ק', 'ש', 'ר', 'ת', 'ם'].map(k => `<button class="rb rb-k" data-edit data-k="${k}" title="מחליף את האות של השורה שבה עומד הסמן: ${LETTER_NAMES[k]}"><span class="ri"><b>${k}</b></span><span class="rl">${LETTER_NAMES[k]}</span></button>`).join('');
    const introOk = (() => { try { return localStorage.getItem('wkv-intro-ok') === '1'; } catch (e) { return false; } })();
    return `<div class="wkv-root mode-closed wk-ed" id="wkRoot">
      <div class="wk-top">
        <header class="wk-title"><span class="wk-tt">וקשרתם וכתבתם</span><span class="wk-doc" id="wkDocName"></span><span class="wk-status" id="wkStatus"></span><span class="wk-sp"></span><button class="wk-tbtn" id="wkHelp" title="הסבר קצר על העבודה בתוכנה">עזרה</button><a class="wk-tbtn" href="#home" data-home title="חזרה לאתר הראשי">האתר הראשי</a></header>
        <div class="wk-ribbon" role="toolbar">
          <div class="rg">${rb('wkUndo', ic('undo'), 'ביטול', 'מבטל את הפעולה האחרונה (קיצור: Ctrl+Z)')}${rb('wkRedo', ic('redo'), 'חזרה', 'מחזיר פעולה שבוטלה (קיצור: Ctrl+Y)')}</div>
          <div class="rg">${rb('wkBold', ic('bold'), 'מודגש', 'מדגיש את הטקסט המסומן בתיבת סיכום. מודגש = קבוע, נשאר גם בדף הפתוח (קיצור: Ctrl+B)', { attr: 'data-edit' })}</div>
          <div class="rg">${letters}</div>
          <div class="rg">${rb('wkAddLine', ic('addline'), 'שורה חדשה', 'מוסיף שורה חדשה בסוף השלב שבו אתם עומדים (קיצור: Enter בסוף שורה)', { attr: 'data-edit' })}${rb('wkAddStage', ic('addstage'), 'שלב חדש', 'מוסיף שלב חדש אחרי השלב שבו אתם עומדים', { attr: 'data-edit' })}${rb('wkAddSum', ic('addsum'), 'תיבת סיכום', 'מוסיף תיבת סיכום לשלב שבו אתם עומדים', { attr: 'data-edit' })}${rb('wkInsert', ic('insert'), 'הכנס גמרא', 'מוסיף שורות מספריית הגמרא שבאתר', { attr: 'data-edit' })}${rb('wkSuggest', ic('suggest'), 'הצעת אותיות', 'מציע אותיות בריבועים לפי הניסוח. הרב מאשר בלחיצה על כל ריבוע', { attr: 'data-edit' })}</div>
          <div class="rg">${rb('wkModeClosed', ic('closed'), 'סגור (עם תשובות)', 'הדף עם התשובות. כאן עורכים.', { attr: 'data-mode="closed"' })}${rb('wkModeOpen', ic('open'), 'פתוח (לתלמיד)', 'הדף לתלמיד: כותרות ריקות, קווים במקום תשובות', { attr: 'data-mode="open"' })}</div>
          <div class="rg">${rb('wkBoth', ic('word'), 'הורדת וורד', 'מפיק שני קבצי וורד: פתוח וסגור', { cls: 'rb-big' })}${rb('wkPrintClosed', ic('pdf'), 'PDF סגור', 'הדפסה או שמירה כ-PDF של הדף עם התשובות')}${rb('wkPrintOpen', ic('pdf'), 'PDF פתוח', 'הדפסה או שמירה כ-PDF של הדף לתלמיד')}</div>
          <div class="rg">${rbFile('wkImport', ic('imp'), 'ייבוא מוורד', 'טוען סוגיה מתוך קובץ הוורד (הקובץ עם התשובות)', '.docx')}${rb('wkSaveJson', ic('savej'), 'גיבוי למחשב', 'שומר את הסוגיה כגיבוי במחשב הזה')}${rbFile('wkLoadJson', ic('openj'), 'פתיחת גיבוי', 'פותח גיבוי שנשמר בעבר במחשב', '.json')}${rb('wkBack', ic('list'), 'לרשימה', 'חזרה למסך רשימת הסוגיות')}</div>
        </div>
      </div>
      <div class="wk-intro" id="wkIntro" style="${introOk ? 'display:none' : ''}">
        <div class="wk-intro-l"><b>איך עובדים כאן?</b>
          <div>1. <b>לפתוח נושא:</b> לוחצים על שם הנושא ברשימה שבצד ימין.</div>
          <div>2. <b>לכתוב:</b> לוחצים על הטקסט בדף וכותבים. לוחצים על הריבוע הקטן כדי להחליף אות. הכול נשמר לבד.</div>
          <div>3. <b>להוריד וורד:</b> לוחצים על "הורדת וורד" למעלה. יורדים שני קבצים: סגור ופתוח.</div>
          <details><summary>עוד הסברים</summary><div class="wk-more">עורכים בלשונית <b>סגור</b>. <b>בסיכום:</b> טקסט <b>מודגש</b> = קבוע, נשאר גם בפתוח. טקסט <b>רגיל (צבוע בצהוב)</b> = תשובה, בפתוח הוא הופך לקו. ריבוע במסגרת מקווקות = הצעה שעוד לא אושרה. <b>Enter</b> בשורת גמרא פותח שורה חדשה.</div></details>
        </div>
        <button class="wk-ok2" id="wkIntroOk">הבנתי</button>
      </div>
      <div class="wk-note" id="wkFontNote" style="display:none"></div>
      <div class="wk-body">
        <aside class="wk-nav" aria-label="חלונית ניווט">
          <div class="nv-h">הסוגיות שלי</div>
          <button class="nv-new" id="wkNavNew" title="פותח דף חדש וריק">+ סוגיה חדשה</button>
          <div class="nv-list" id="wkNavList"><div class="nv-empty">טוען...</div></div>
          <div class="nv-h">השלבים בסוגיה</div>
          <div class="nv-list" id="wkNavStages"></div>
        </aside>
        <div class="wk-wrap"><div id="wkSheet" class="sheet"></div></div>
      </div>
    </div>`;
  }

  function fontNote() {
    const n = $('#wkFontNote'); if (!n) return;
    const have = fontInstalled('David') || fontInstalled('Guttman Yad') || fontInstalled('Guttman Mantova');
    if (!have) { n.style.display = ''; n.textContent = 'הדף מוצג בגופן אחר. הקובץ לוורד יתקבל נכון במחשב שבו מותקנים הגופנים.'; }
  }

  function bindEditor() {
    const sheet = $('#wkSheet');
    sheet.addEventListener('input', onInput);
    sheet.addEventListener('keydown', onKeyDown);
    sheet.addEventListener('paste', onPaste);
    sheet.addEventListener('click', onClick);
    ROOT.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    // לחיצה על כפתור בסרגל לא לוקחת את הסמן מהטקסט
    ROOT.querySelectorAll('.wk-ribbon button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
    $('#wkBold').onclick = doBold;
    $('#wkUndo').onclick = undo;
    $('#wkRedo').onclick = redo;
    $('#wkAddLine').onclick = () => ribbonAdd('addline');
    $('#wkAddStage').onclick = () => ribbonAdd('addstage');
    $('#wkAddSum').onclick = () => ribbonAdd('addsum');
    ROOT.querySelectorAll('[data-k]').forEach(b => b.onclick = () => setLetter(b.dataset.k));
    $('#wkNavNew').onclick = newFromNav;
    $('#wkIntroOk').onclick = () => { try { localStorage.setItem('wkv-intro-ok', '1'); } catch (e) { } $('#wkIntro').style.display = 'none'; };
    $('#wkHelp').onclick = () => { const i = $('#wkIntro'); i.style.display = i.style.display === 'none' ? '' : 'none'; };
    $('#wkBoth').onclick = exportBoth;
    $('#wkPrintOpen').onclick = () => printMode('open');
    $('#wkPrintClosed').onclick = () => printMode('closed');
    $('#wkInsert').onclick = openInsertDialog;
    $('#wkSuggest').onclick = suggestLetters;
    $('#wkSaveJson').onclick = saveJson;
    $('#wkLoadJson').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openJsonFile(f); };
    $('#wkImport').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importWord(f); };
    $('#wkBack').onclick = async () => { if (!(await flush())) return; showList(); };
  }

  /* ---------- פתיחה, ייבוא ומניעת כפילות ---------- */
  function canonJson(v) {
    if (Array.isArray(v)) return '[' + v.map(canonJson).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonJson(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  const copyOf = v => JSON.parse(JSON.stringify(v));
  // דף שמור עם אותו שם ואותו תוכן. מחזיר את המזהה שלו, או null
  async function findSame(d) {
    const title = recordTitle(d);
    const r = await Store.list();
    if (!r.ok) return null;
    const want = canonJson(copyOf(normalize(copyOf(d))));
    for (const x of r.data.filter(y => y.title === title)) {
      const g = await Store.get(x.id);
      if (g.ok && canonJson(copyOf(normalize(copyOf(g.data)))) === want) return x.id;
    }
    return null;
  }
  function askTwo(msg, okTxt, altTxt) {
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
      d.innerHTML = `<div class="wk-modal"><h3>${esc(msg)}</h3><div class="wk-actions" style="margin-top:14px"><button class="wk-ok" data-v="1">${esc(okTxt)}</button><button data-v="0">${esc(altTxt)}</button></div></div>`;
      d.onclick = e => { const b = e.target.closest('[data-v]'); if (b) { d.remove(); res(b.dataset.v === '1'); } };
      document.body.appendChild(d);
    });
  }
  // פתיחה או ייבוא: אם כבר יש דף זהה, שואלים אם לפתוח אותו או ליצור עותק (כדי לא ליצור כפילות בשקט)
  async function resolveOpen(d) {
    const id = await findSame(d);
    if (!id) return { copy: true };
    const useExisting = await askTwo('יש כבר סוגיה בשם הזה. לפתוח אותה או ליצור עותק?', 'לפתוח אותה', 'ליצור עותק');
    return useExisting ? { id } : { copy: true };
  }
  async function openRecord(id) {
    const g = await Store.get(id);
    if (!g.ok) { alert('לא הצלחתי לפתוח: ' + g.error); return; }
    showEditor(g.data, { id, title: recordTitle(g.data) });
  }
  async function openJsonFile(f) {
    if (!(await flush())) return;
    loadJsonFile(f, async d => {
      const res = await resolveOpen(d);
      if (res.id) { await openRecord(res.id); return; }
      showEditor(d, { id: null, title: '' }); scheduleSave();
      toast('נפתח הגיבוי כסוגיה חדשה בחשבון שלך.');
    });
  }
  async function importWord(f) {
    try {
      if (!(await flush())) return;
      toast('קורא את קובץ הוורד...', 8000);
      const B = await parseWordBook(await f.arrayBuffer());
      const i = B.h1.length === 1 ? 0 : await pickDialog(B);
      if (i < 0) return;
      const d = extractSugya(B, i);
      const res = await resolveOpen(d);
      if (res.id) { await openRecord(res.id); return; }
      showEditor(d, { id: null, title: '' }); scheduleSave();
      toast(`נטענה סוגיה ${d.number}: ${d.stages.length} שלבים. ההצעות לריבועים מסומנות במסגרת מקווקות.`, 5000);
    } catch (err) { alert('לא הצלחתי לטעון את הקובץ: ' + err.message); }
  }

  /* ---------- רשימת הדפים השמורים ---------- */
  async function showList() {
    view = 'list'; S = null; CUR = null;
    ROOT.innerHTML = `<div class="wkv-root"><header class="wk-gmbar"><h1><i class="bi bi-journal-text"></i> וקשרתם וכתבתם — דפי עבודה</h1><a class="wk-gmbtn" href="#home" data-home title="חזרה לאתר הראשי">האתר הראשי</a></header><div class="wk-list">
      <div class="wk-bar" style="position:static;border-radius:14px;margin-bottom:12px">
        <h2 style="margin:0;flex:1;font-size:1.25rem">רשימת הדפים שלי</h2>
        <button class="wk-big" id="wkNew">סוגיה חדשה</button>
        <label class="wk-btn">פתיחת גיבוי<input id="wkLoadList" type="file" accept=".json" hidden></label>
        <label class="wk-btn">ייבוא מוורד<input id="wkImportList" type="file" accept=".docx" hidden></label>
      </div>
      <div class="wk-card" id="wkCards"><div class="wk-empty">טוען...</div></div>
    </div></div>`;
    $('#wkNew').onclick = () => {
      showEditor(newSugyaData(), { id: null, title: '' });
    };
    $('#wkLoadList').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openJsonFile(f); };
    $('#wkImportList').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFromList(f); };
    const r = await Store.list();
    const box = $('#wkCards');
    if (!r.ok) { box.innerHTML = '<div class="wk-empty">לא הצלחתי לטעון את הרשימה: ' + esc(r.error) + '</div>'; return; }
    if (!r.data.length) { box.innerHTML = '<div class="wk-empty">אין עדיין דפים שמורים. לחצו "סוגיה חדשה" או "ייבוא מוורד".</div>'; return; }
    box.innerHTML = r.data.map(x => `<div class="wk-row" data-id="${esc(x.id)}">
        <span class="wk-t">${esc(x.title)}</span>
        <span class="wk-d">${x.updated_at ? esc(new Date(x.updated_at).toLocaleDateString('he-IL')) : ''}</span>
        <button data-a="open">פתח</button><button data-a="dup">שכפול</button><button data-a="del" class="wk-danger">מחק</button></div>`).join('');
    box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => rowAction(b.dataset.a, b.closest('.wk-row').dataset.id, r.data));
  }

  async function rowAction(a, id, list) {
    const row = list.find(x => x.id === id);
    if (a === 'open') {
      const g = await Store.get(id);
      if (!g.ok) { alert('לא הצלחתי לפתוח: ' + g.error); return; }
      showEditor(g.data, { id, title: row.title });
    } else if (a === 'dup') {
      const g = await Store.get(id); if (!g.ok) { alert('לא הצלחתי לשכפל: ' + g.error); return; }
      const c = await Store.create(row.title + ' (העתק)', g.data);
      if (!c.ok) { alert('השכפול נכשל: ' + c.error); return; }
      toast('נוצר עותק.'); showList();
    } else if (a === 'del') {
      if (!confirm('למחוק את "' + row.title + '" לצמיתות? אי אפשר לשחזר.')) return;
      const d = await Store.remove(id);
      if (!d.ok) { alert('המחיקה נכשלה: ' + d.error); return; }
      toast('נמחק.'); showList();
    }
  }

  async function importFromList(f) {
    try {
      toast('קורא את קובץ הוורד...', 8000);
      const B = await parseWordBook(await f.arrayBuffer());
      const i = B.h1.length === 1 ? 0 : await pickDialog(B);
      if (i < 0) return;
      const d = extractSugya(B, i);
      const res = await resolveOpen(d);
      if (res.id) { await openRecord(res.id); return; }
      const c = await Store.create(recordTitle(d), d);
      if (!c.ok) { showEditor(d, { id: null, title: '' }); scheduleSave(); toast('הסוגיה נטענה, אבל לא נשמרה באתר. אפשר להמשיך לעבוד, ננסה לשמור שוב בשינוי הבא.', 7000); return; }
      const g = await Store.get(c.id);
      showEditor(g.ok ? g.data : d, { id: c.id, title: recordTitle(d) });
    } catch (err) { alert('לא הצלחתי לטעון את הקובץ: ' + err.message); }
  }

  /* ---------- כניסה ---------- */
  function mount(target) {
    ROOT = target;
    // ניקוי טיימר/חלון פתוח מהכניסה הקודמת
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; if (S && CUR && dirty) doSave(); }
    document.querySelectorAll('.wk-modal-bg').forEach(x => x.remove());
    // בהמשך: אם הדף נסגר עם שינוי שלא נשמר, נשמור לפני מעבר (ראו wkBack)
    if (!window.__wkvStyled) {
      window.__wkvStyled = true;
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'wkv/wkv.css';
      document.head.appendChild(l);
    }
    showList().then(autoOpenFirst);
  }
  // הנושא הראשון (האחרון שנערך) נפתח אוטומטית, כדי שהרב לא יצטרך לחפש
  async function autoOpenFirst() {
    try {
      if (view !== 'list' || !ROOT) return;
      const r = await Store.list();
      if (!r.ok || !r.data.length || view !== 'list') return;
      const g = await Store.get(r.data[0].id);
      if (g.ok && view === 'list') showEditor(g.data, { id: r.data[0].id, title: r.data[0].title });
    } catch (e) { console.warn('[wkv] autoOpen', e); }
  }

  window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  window.PAGE_RENDERERS.wkv = mount;
})();
