// wkv.js — מודול "וקשרתם וכתבתם": דפי עבודה לסוגיות גמרא (פתוח לתלמיד + סגור עם תשובות).
// נרשם ל-PAGE_RENDERERS.wkv. המסך מאחורי הכניסה של האתר (MODULES, adminOnly).
// שמירה בענן: טבלת wkv_sheets (RLS: רק הבעלים). בלי window.sb (מצב הדגמה) השמירה ב-localStorage.
(function () {
  'use strict';

  // האות של מימרא היא מ פתוחה (לא ם סופית). נתונים ישנים עם ם מומרים בטעינה (normalize).
  const LETTERS = ['', 'ד', 'ק', 'ש', 'ר', 'ת', 'מ'];
  const SUM_FONT_FAMILY = '"Guttman Yad","Guttman Yad-Brush","Ktav Yad CLM","Segoe Script","Comic Sans MS",cursive';
  const SUM_PT = 9;                      // סיכום: Guttman Yad 9 (לפי הרב)
  const SUM_PX = SUM_PT * 96 / 72;
  const SHORT_FONT_FAMILY = '"Times New Roman","Liberation Serif",serif';
  const HANG_TW = 397;                   // אות מחוץ לשורות: 7 מ"מ
  const SHORT_PT = 12;                   // סיכום קצר: Times New Roman 12
  const SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const DEF_PT = { line: 12, head: 13, stitle: 12, topic: 13, range: 11, mishna: 12, hw: 16 };
  const MISHNA_MM = 111;                 // רוחב טבלת המשנה בקובץ של הרב: 6293 טוויפ = 111 מ"מ
  const ALIGNS = ['r', 'c', 'l', 'j'];
  const LOCAL_KEY = 'wkv-local-sheets-v1';
  const AUTOSAVE_MS = 2000;
  // תיקיית הטקסטים לפי מיקום הקובץ הזה עצמו (לא לפי הדף שפתוח)
  const TEXTS_BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '') + 'texts/' ;
  // כל פרקי בבא קמא. כל קובץ נטען רק כשבוחרים את הפרק (לא בכניסה).
  const BK_CHAPTERS = [
    [1, 'ארבעה אבות נזיקין'], [2, 'כיצד הרגל'], [3, 'המניח'], [4, 'שור שנגח ארבעה וחמשה'], [5, 'שור שנגח את הפרה'],
    [6, 'הכונס'], [7, 'מרובה'], [8, 'החובל'], [9, 'הגוזל עצים'], [10, 'הגוזל ומאכיל']
  ];
  // מסכתות התלמוד הבבלי לפי הסדר, אותם שמות כמו ב-texts/shas.js. כותרת בלי שם מסכת היא בבא קמא.
  const BK_NAME = 'בבא קמא';
  const MASECHTOT = ['ברכות', 'שבת', 'עירובין', 'פסחים', 'ראש השנה', 'יומא', 'סוכה', 'ביצה', 'תענית', 'מגילה', 'מועד קטן', 'חגיגה',
    'יבמות', 'כתובות', 'נדרים', 'נזיר', 'סוטה', 'גיטין', 'קידושין', BK_NAME, 'בבא מציעא', 'בבא בתרא', 'סנהדרין', 'מכות', 'שבועות',
    'עבודה זרה', 'הוריות', 'זבחים', 'מנחות', 'חולין', 'בכורות', 'ערכין', 'תמורה', 'כריתות', 'מעילה', 'תמיד', 'נדה'];
  const MAS_RE = new RegExp('^(' + MASECHTOT.join('|') + ')\\s+(?=פרק)');
  const MAX_CH = 24;

  let S = null;            // הסוגיה הנוכחית
  let MODE = 'closed';     // closed = סגור (עם תשובות, עריכה) | open = פתוח (לתלמיד)
  let CUR = null;          // { id|null, title } הרשומה השמורה הנוכחית
  let ROOT = null;         // האלמנט של הדף (#page-wkv)
  let view = 'list';       // list | editor
  let saveTimer = null;
  let saving = false, pendingSave = false;
  let dirty = false;        // יש שינוי שעוד לא נשמר
  let OPEN_SEQ = 0;         // מונה פתיחות: טעינה של דף שכבר לא רלוונטית (נבחר דף אחר, חזרו לרשימה) נזרקת
  let SHORT_ASK = false;    // שאלת "סיכום קצר נוסף" פתוחה
  let changeSeq = 0;        // מונה שינויים, כדי לדעת אם שמירה שהסתיימה כבר ישנה
  let ACT = { si: -1, li: -1 };   // המקום שבו נמצא הסמן: שלב ושורה (לכפתורי הסרגל העליון)
  let NAVLIST = [];         // רשימת הסוגיות השמורות לחלונית הצד
  window.addEventListener('beforeunload', e => { exitSave(); if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  // יציאה מהדף (רענון, סגירה): שינוי שעוד לא נשמר נכתב מיד ליומן היציאה, ומשוחזר בפתיחה הבאה
  window.addEventListener('pagehide', () => { exitSave(); });

  const $ = (s, r) => (r || ROOT || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const clean = s => String(s).replace(/\s+/g, ' ').trim();
  // שדה של שורה אחת: רווח בסוף נשמר (בא מ-Enter), כדי שהמילה הבאה לא תידבק אחרי שמירה וטעינה מחדש
  // בנתונים הרווח נשמר כרווח רגיל. בתצוגה (ראו edgeSpaceToNbsp) הוא הופך ל-nbsp, כי רווח רגיל בסוף שדה עריכה נכווץ והמילה שתבוא אחריו דורסת אותו
  const keepEdge = s => { const c = clean(s); return c && /\s$/.test(String(s)) ? c + ' ' : c; };

  function heNum(n) {
    const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
    const h = Math.floor(n / 100), r = n % 100, hs = ['', 'ק', 'ר', 'ש', 'ת'][h] || '';
    if (r === 15) return hs + 'טו';
    if (r === 16) return hs + 'טז';
    return hs + tens[Math.floor(r / 10)] + ones[r % 10];
  }

  function toast(msg, ms) {
    const t = document.createElement('div'); t.className = 'wk-toast'; t.textContent = msg;
    document.querySelectorAll('.wk-toast').forEach(x => x.remove());
    (PV ? PV.bg : ROOT).appendChild(t); t.style.display = 'block';
    setTimeout(() => t.remove(), ms || 2600);
  }

  // מספר נושא: אות אחת עם גרש בסוף (א'), שתי אותיות ויותר עם גרשיים לפני האחרונה (י"ח) ובלי גרש בסוף.
  function numCore(n) { return String(n == null ? '' : n).replace(/[\s'׳"״]/g, ''); }
  function numStore(n) {
    const c = numCore(n); if (!c) return '';
    return c.length === 1 ? c : c.slice(0, -1) + '"' + c.slice(-1);
  }
  function topicNum(n) { const c = numCore(n); return !c ? '' : (c.length === 1 ? c + "'" : numStore(c)); }
  function gem(s) {
    const v = { 'א': 1, 'ב': 2, 'ג': 3, 'ד': 4, 'ה': 5, 'ו': 6, 'ז': 7, 'ח': 8, 'ט': 9, 'י': 10, 'כ': 20, 'ל': 30, 'מ': 40, 'נ': 50, 'ס': 60, 'ע': 70, 'פ': 80, 'צ': 90, 'ק': 100, 'ר': 200, 'ש': 300, 'ת': 400, 'ך': 20, 'ם': 40, 'ן': 50, 'ף': 80, 'ץ': 90 };
    let t = 0; for (const ch of numCore(s)) t += v[ch] || 0; return t;
  }
  function newSugyaData(chapter, number, title) {
    return {
      book: 'וקשרתם וכתבתם', chapter: chapter || "פרק א'", number: numStore(number || ''), title: title || 'כותרת הסוגיה', range: '',
      hasMishna: false, mishna: [], top: [], mid: [], pre: [],
      stages: [{ title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }]
    };
  }
  function newStage() { return { title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }; }
  // סיכום רגיל (גופן יד, מקווקו, ברוחב העמודה) או סיכום קצר (Times New Roman, מסגרת רציפה, תיבה מרובעת בסוף הדף)
  function newSum(st, kind) {
    if (kind === 'short') return { kind: 'short', name: 'סיכום קצר', html: '<div><b>כותרת קבועה - </b>תשובה</div>' };
    return { kind: 'sum', name: 'סיכום', html: '<div><b>כותרת קבועה - </b>תשובה</div>' };
  }
  const isShort = sm => sm.kind === 'short';
  function fixK(k) { return k === 'ם' ? 'מ' : k; }
  function normalize(d) {
    d.book = d.book || 'וקשרתם וכתבתם';
    d.mishna = d.mishna || []; d.stages = d.stages || [];
    if (d.hasMishna === undefined) d.hasMishna = d.mishna.length > 0;   // נתונים ישנים: יש משנה רק אם יש בה טקסט
    d.top = d.top || []; d.mid = d.mid || []; d.pre = d.pre || [];
    // ערכים ריקים (null) בדף פגום: מסוננים כדי שהדף ייפתח. אין בהם טקסט
    ['mishna', 'top', 'mid', 'pre', 'stages'].forEach(k => { d[k] = d[k].filter(x => x != null); });
    d.stages.forEach(s => {
      const ls = s.lines || [];
      (s.sums || []).forEach(sm => { if (sm && typeof sm.at === 'number') sm.at -= ls.slice(0, sm.at).filter(x => x == null).length; });
      s.lines = ls.filter(x => x != null); s.sums = (s.sums || []).filter(x => x != null);
    });
    if (d.number) d.number = numStore(d.number);
    if (d.lh && LINE_SPACES.indexOf(d.lh) < 0) delete d.lh;
    if (!d.stages.length) d.stages = [{ title: 'כותרת השלב', lines: [{ t: '', k: '' }], sums: [] }];
    const fixLine = l => { if (l.k) l.k = fixK(l.k); if (l.h) { const s = String(l.h); l.h = sanitizeInline(s); if (!l.h) delete l.h; } };
    d.top.forEach(fixLine); d.mid.forEach(fixLine); d.pre.forEach(fixLine);
    d.stages.forEach(s => {
      s.lines = s.lines || []; s.sums = s.sums || [];
      if (!s.lines.length) s.lines.push({ t: '', k: '' });
      s.lines.forEach(fixLine);
      s.sums.forEach(sm => {
        sm.html = sanitizeSum(String(sm.html || ''));
        if (!sm.kind) sm.kind = /^סיכום\s+קצר/.test(sm.name || '') ? 'short' : 'sum';
        if (sm.kind === 'short') { const nm = String(sm.name || '').trim(); sm.name = /^סיכום\s+קצר/.test(nm) ? nm : 'סיכום קצר'; }
        if (sm.hang !== true || sm.kind !== 'short') delete sm.hang;   // hang: האות או המספר מחוץ לשורות
        if (sm.list && !(!sm.tbl && (sm.list === 'bul' || (sm.list === 'num' && sm.kind !== 'short')))) delete sm.list;   // תבליטים או מספור
        if (sm.num !== 'dec' || sm.kind !== 'short') delete sm.num;   // num='dec': סיכום קצר ממוספר 1. 2. 3. (בלי: אותיות א. ב. ג. כמו תמיד)   // שם עם המשך ("סיכום קצר – ...") נשמר כמו שהוא
        if (sm.tbl) {
          const t = sm.tbl;
          if (!t || !Array.isArray(t.grid) || !Array.isArray(t.rows) || !t.rows.length) delete sm.tbl;
          else t.rows.forEach(rw => (rw.cells || []).forEach(c => { if (!c.vc) c.html = sanitizeSum(String(c.html || '')); }));
        }
      });
    });
    return d;
  }
  function recordTitle(d) {
    return clean((d.chapter || '') + ' ' + (d.number ? 'נושא ' + topicNum(d.number) : '') + ' ' + (d.title || '')) || 'סוגיה ללא שם';
  }
  // הכותרת של הדף כמו שנשמרה פעם: עם גרש אחרי כל מספר (לזיהוי כותרות שעוד לא נערכו, לתיקון חד-פעמי)
  function oldRecordTitle(d) {
    return clean((d.chapter || '') + ' ' + (d.number ? 'נושא ' + d.number + "'" : '') + ' ' + (d.title || '')) || 'סוגיה ללא שם';
  }
  window.__wkvTitles = { MASECHTOT, recordTitle, oldRecordTitle, topicNum, numStore, gem, parseTitle, sortSheets, splitNumberInput, resolveNumberInput, applyTitleToData };

  /* ---------- שכבת שמירה: ענן (wkv_sheets) או localStorage במצב הדגמה ---------- */
  function localAll() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (e) { return []; } }
  function localPut(arr) { localStorage.setItem(LOCAL_KEY, JSON.stringify(arr)); }
  const isLocal = () => !window.db || window.db.DEMO;

  // המשתמש המחובר (הבעלים של הדפים). מנהל רואה בענן גם דפים של אחרים, אבל הרשימה מציגה רק את שלו.
  const OWNER_KEY = 'wkv-last-owner';
  let OFFLINE_ID = false;   // המזהה הנוכחי הגיע מהזיכרון, כי אין רשת ואין חיבור פעיל
  async function sessionOwner() {
    try {
      const s = await window.sb.auth.getSession();
      if (s && s.data && s.data.session) return { id: s.data.session.user.id };
      return { id: null, err: String(s && s.error && s.error.message || '') };
    } catch (e) { return { id: null, err: String(e && e.message || e) }; }
  }
  // המזהה האחרון תקף רק אם מאז לא יצאו מהחשבון בכוונה (session-store.js רושם cv3_logout_at), ורק לאותו משתמש
  function lastOwner() {
    try {
      const o = JSON.parse(localStorage.getItem(OWNER_KEY) || 'null');
      if (!o || !o.id || (Number(localStorage.getItem('cv3_logout_at')) || 0) >= o.at) return null;
      if (window.currentUser && window.currentUser.id && window.currentUser.id !== o.id) return null;
      return o.id;
    } catch (e) { return null; }
  }
  async function ownerId() {
    const s = await sessionOwner();
    OFFLINE_ID = false;
    if (s.id) {
      try { localStorage.setItem(OWNER_KEY, JSON.stringify({ id: s.id, at: Date.now() })); } catch (e) { }
      return s.id;
    }
    if (navigator.onLine !== false && !NET_RE.test(s.err || '')) return null;   // יש רשת: צריך להתחבר באמת
    const id = lastOwner();
    OFFLINE_ID = !!id;
    return id;
  }
  /* ---------- מצב לא מקוון: עותק במחשב (IndexedDB), תור שינויים, וסנכרון כשהרשת חוזרת ----------
     כל כתיבה נשמרת קודם במחשב, ורק אחר כך נשלחת לאתר. שינוי שלא הגיע לאתר נשאר בתור (גם אחרי סגירת הדפדפן).
     עדכון נשלח עם תנאי: רק אם הדף באתר עדיין באותה גרסה (updated_at). אם לא, השינוי נשמר כדף נוסף ולא דורס. */
  let NET_MS = 8000;                       // בקשה שלא חוזרת אחרי זמן כזה נחשבת "אין רשת"
  const NET_RE = /fetch|network|timeout|load failed|aborted|offline|failed to/i;
  let IDB_P = null, NET_OK = true, NOTICE = '', OWNER = null, flushing = false, SYNC_IV = null;
  const uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  function idbOpen() {
    if (IDB_P) return IDB_P;
    IDB_P = new Promise((res, rej) => {
      const r = indexedDB.open('wkv-offline', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'qid', autoIncrement: true });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { IDB_P = null; rej(r.error); };
    });
    return IDB_P;
  }
  async function idbRun(store, mode, fn) {
    const db = await idbOpen();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, mode);
      const rq = fn(tx.objectStore(store));
      let out;
      if (rq) rq.onsuccess = () => { out = rq.result; };
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  }
  const pageKey = (owner, id) => owner + '|' + id;
  const pagesOf = async owner => (await recovered(), await idbRun('pages', 'readonly', st => st.getAll()) || []).filter(p => p.owner === owner);
  const pageGet = async (owner, id) => (await recovered(), await idbRun('pages', 'readonly', st => st.get(pageKey(owner, id)))) || null;
  const pagePut = rec => idbRun('pages', 'readwrite', st => st.put(rec));
  const pageDel = (owner, id) => idbRun('pages', 'readwrite', st => st.delete(pageKey(owner, id)));
  const queueOf = async owner => ((await recovered(), await idbRun('queue', 'readonly', st => st.getAll())) || []).filter(q => q.owner === owner).sort((a, b) => a.qid - b.qid);
  // עסקה אחת על התור והעותקים: fn(queue, pages) קורא וכותב בלי שמישהו נכנס באמצע
  async function idbBoth(fn) {
    const db = await idbOpen();
    return new Promise((res, rej) => {
      const tx = db.transaction(['queue', 'pages'], 'readwrite');
      let out;
      fn(tx.objectStore('queue'), tx.objectStore('pages'), v => { out = v; });
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  }
  const got = (rq, fn) => { rq.onsuccess = () => fn(rq.result); };

  // תוכן שהגיע עם מילים שהוחלפו באותיות x בדרך (סינון האינטרנט): שתי מילים סמוכות של x בלבד, שאחת מהן באורך 3 ומעלה
  const MASK_INSERT_MSG = 'חלק מהמילים בקטע הזה הוחלפו באותיות x בדרך למחשב, כנראה בגלל סינון האינטרנט, ולכן הוא לא הוכנס. אפשר לבחור קטע אחר, או להקליד אותו.';
  const MASKED_MSG = 'הדף לא הגיע שלם למחשב, ולכן לא נפתח. הטקסט שלך שמור באתר. חלק מהמילים הוחלפו בדרך באותיות x, כנראה בגלל סינון האינטרנט.';
  function isMasked(data) {
    const re = /(?<![A-Za-z])([xX]+)((?:[\s\p{P}]|<[^>]*>)+)([xX]+)(?![A-Za-z])/gu;
    const inStr = s => { re.lastIndex = 0; let m; while ((m = re.exec(s))) { if (m[1].length >= 3 || m[3].length >= 3) return true; } return false; };
    const walk = v => typeof v === 'string' ? inStr(v) : (v && typeof v === 'object') ? Object.values(v).some(walk) : false;
    return walk(data);
  }
  // בטקסט הגמרא שבקבצים אין אף אות לטינית x, ולכן כל x בקטע כזה הוא טקסט שנפגם בדרך.
  // הכלל הזה רק לטקסט מהקבצים. לטקסט שהוקלד ולדפים שמורים נשאר isMasked
  const isMaskedGemara = t => /x/i.test(String(t));
  // בקשה לשרת עם מהלך זמן מוגבל. מחזיר { ok, data } או { ok:false, net, code, msg }. net=true: אין רשת (לא שגיאה של הנתונים)
  async function remote(fn, ms) {
    let t = null;
    try {
      const r = await Promise.race([Promise.resolve(fn()), new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms || NET_MS); })]);
      clearTimeout(t);
      if (r && r.error) { const m = String(r.error.message || ''); return { ok: false, code: r.error.code || '', msg: m, net: !r.error.code && NET_RE.test(m) }; }
      return { ok: true, data: (r && r.data) || [] };
    } catch (e) { clearTimeout(t); return { ok: false, msg: String(e && e.message || e), net: true }; }
  }
  const T = () => window.sb.from('wkv_sheets');
  const RS = {
    list: owner => remote(() => T().select('id,title,updated_at').eq('owner', owner).order('updated_at', { ascending: false })),
    // שרת שהחזיר תוכן עם מילים מוחלפות: לא מתייחסים אליו כגרסה תקינה
    get: (id, ms) => remote(() => T().select('id,title,data,updated_at').eq('id', id), ms).then(r => (r.ok && r.data[0] && isMasked(r.data[0].data)) ? { ok: false, net: false, masked: true, msg: 'masked' } : r),
    light: id => remote(() => T().select('id,updated_at').eq('id', id)),
    insert: (id, title, data, now) => remote(() => T().insert({ id, title, data, updated_at: now }).select('id,updated_at')),
    updateIf: (id, title, data, now, base) => remote(() => T().update({ title, data, updated_at: now }).eq('id', id).eq('updated_at', base).select('id,updated_at')),
    remove: id => remote(() => T().delete().eq('id', id))
  };
  const setBase = (owner, id, base) => idbBoth((q, pages) => got(pages.get(pageKey(owner, id)), p => { if (p) { p.base = base; pages.put(p); } }));

  // התור: שינוי חדש של דף שכבר ממתין מעדכן את הפריט הקיים (לא מוסיף שני עדכונים סותרים).
  // rev עולה בכל עדכון, כדי שבקשה שכבר נמצאת בדרך לא תמחק מהתור את מה שנוסף אחריה.
  // נקרא רק מתוך idbBoth.
  function mergeQueue(queue, pages, owner, kind, pg) {
    const now = new Date().toISOString();
    got(queue.getAll(), all => {
      const mine = all.filter(x => x.owner === owner && x.id === pg.id);
      if (kind === 'delete') {
        mine.forEach(x => queue.delete(x.qid));
        // דף שמעולם לא נשלח לאתר: אין מה למחוק שם. אם כבר נשלח (אולי הגיע), המחיקה נשלחת
        if (mine.some(x => x.kind === 'create' && !x.sent)) return;
        queue.add({ owner, kind: 'delete', id: pg.id, title: '', data: null, base: pg.base || null, at: now, after: pg.after });
        return;
      }
      const cur = mine.find(x => x.kind === 'create' || x.kind === 'update');
      if (cur) {
        cur.title = pg.title; cur.data = pg.data; cur.at = now; cur.rev = (cur.rev || 0) + 1;
        if (pg.after) cur.after = [...new Set((cur.after || []).concat(pg.after))];
        queue.put(cur); return;
      }
      // הגרסה הבסיסית נקראת מהעותק עכשיו, ולא ממה שנקרא לפני כן
      got(pages.get(pageKey(owner, pg.id)), p => queue.add({ owner, kind, id: pg.id, title: pg.title, data: pg.data, base: (p && p.base) || pg.base || null, updated_at: pg.updated_at || now, at: now, rev: 0, after: pg.after }));
    });
  }
  const enqueue = (owner, kind, pg) => idbBoth((q, p) => mergeQueue(q, p, owner, kind, pg));

  // "גרסה" של דף = התוכן שלו. ככה פתיחה או סנכרון של אותו תוכן לא נחשבים שינוי
  const verOf = d => canonJson(copyOf(d));
  // לשוניות אחרות של הדפדפן: מודיעים שדף השתנה, כדי שפעולות מבנה לא ירוצו שם על גרסה ישנה
  const BUS = window.BroadcastChannel ? new BroadcastChannel('wkv-pages') : null;
  const told = id => { try { if (BUS) BUS.postMessage(id); } catch (e) { } };
  async function changedElsewhere() {
    const cur = CUR;
    if (!cur || !cur.id || cur.ver === undefined) return false;
    let data = null;
    if (isLocal()) { const x = localAll().find(y => y.id === cur.id); data = x && x.data; }
    else { const p = OWNER && await pageGet(OWNER, cur.id); data = p && p.data; }
    return !data || verOf(data) !== cur.ver;
  }
  if (BUS) BUS.onmessage = async e => {
    const cur = CUR;
    if (!cur || cur.id !== e.data) return;
    const changed = await changedElsewhere();
    if (CUR === cur) cur.stale = changed;
  };
  const STALE_MSG = 'הדף נערך בלשונית אחרת. פותחים אותו מחדש ואז ממשיכים.';
  // id0 = הדף שהיה פתוח לפני השמירה. אם העורך עבר לדף אחר, מה שהוקלד נשמר בו
  function staleMsg(id0) {
    if (!id0 || !CUR || CUR.id === id0) return STALE_MSG;
    const t = String(CUR.title || '');
    return ([COPY_MARK, MASK_MARK].some(m => t.endsWith(m)) ? 'הדף נערך בלשונית אחרת.' : 'הדף נמחק בינתיים.')
      + ' מה שהוקלד כאן נשמר כדף נוסף בשם "' + t + '", והוא זה שפתוח עכשיו. הפעולה לא בוצעה.';
  }
  function staleStop() {
    if (!CUR || !CUR.stale) return false;
    toast(STALE_MSG, 9000);
    if (dirty) saveNow();   // מה שהוקלד כאן נשמר כדף נוסף
    return true;
  }
  const putDownloaded = (uid, id, row, seen) => idbBoth((queue, pages, ret) => got(queue.getAll(), all => got(pages.get(pageKey(uid, id)), now => {
    if (now && (all.some(x => x.owner === uid && x.id === id) || !seen || now.local_at !== seen.local_at)) { ret(now.data); return; }
    pages.put({ key: pageKey(uid, id), owner: uid, id, title: row.title, data: row.data, base: row.updated_at, local_at: row.updated_at });
    ret(row.data);
  })));
  const COPY_MARK = ' (עותק ממצב לא מקוון)';
  const MASK_MARK = ' (עותק, חלק מהמילים הוחלפו ב-x)';
  // הדף באתר שונה ממה שהתחלנו ממנו: הגרסה של האתר נשארת, והשינוי נשמר כדף נוסף
  async function saveAsCopy(it, srv) {
    const now = new Date().toISOString(), copyId = uuid(), copyTitle = it.title + COPY_MARK;
    const c = await RS.insert(copyId, copyTitle, it.data, now);
    if (!c.ok) return c.net ? 'net' : 'fail';
    it.moved = { id: copyId, title: copyTitle, base: c.data[0] ? c.data[0].updated_at : now, srv, at: now };
    return 'done';
  }
  // שינוי עם מילים מוחלפות בדרך לשרת: לא דורס את הדף באתר. נשמר כדף נוסף עם סימון, והעותק המקומי של המקור נמחק (הוא מכיל את המילים המוחלפות)
  async function saveMaskedCopy(owner, it) {
    const now = new Date().toISOString(), copyId = uuid(), copyTitle = it.title + MASK_MARK;
    const c = await RS.insert(copyId, copyTitle, it.data, now);
    if (!c.ok) return c.net ? 'net' : 'fail';
    it.moved = { id: copyId, title: copyTitle, base: c.data[0] ? c.data[0].updated_at : now, srv: null, at: now, masked: true };
    return 'done';   // המקור המקומי נמחק בתוך העסקה של finalize, כדי ששמירה שנכנסת בינתיים לא תקבל "לא נטען"
  }

  // כל שליחה נרשמת בפריט לפני שהיא יוצאת (stamps). כך יודעים שהגרסה באתר היא שלנו, גם אם האישור שלה לא הגיע אלינו
  const sameTime = (a, b) => new Date(a).getTime() === new Date(b).getTime();
  const isOurs = (it, at) => (it.stamps || []).some(t => sameTime(t, at));
  const stampOf = it => (it.stamps && it.stamps[it.stamps.length - 1]) || new Date().toISOString();

  // מבצע פריט אחד מהתור: 'done' | 'net' (אין רשת, נשארים בתור) | 'fail' (שגיאה אחרת, נשארים בתור)
  async function applyOp(owner, it) {
    if (it.kind === 'create') {
      let r = await RS.insert(it.id, it.title, it.data, it.updated_at);
      if (!r.ok && r.code === '23505') {   // כבר נוצר בניסיון קודם שנקטע
          const g = await RS.get(it.id);
          if (g.masked) {   // השרת החזיר תוכן מוחלף: משתמשים באותו updated_at בלבד, בלי לקרוא את התוכן
            const lt = await RS.light(it.id);
            if (!lt.ok) return lt.net ? 'net' : 'fail';
            if (!lt.data[0] || !(sameTime(lt.data[0].updated_at, it.updated_at) || isOurs(it, lt.data[0].updated_at))) return saveAsCopy(it, null);
            r = await RS.updateIf(it.id, it.title, it.data, stampOf(it), lt.data[0].updated_at);
            if (!r.ok) return r.net ? 'net' : 'fail';
            if (!r.data.length) return 'net';
            it.newBase = r.data[0].updated_at;
            return 'done';
          }
          if (!g.ok) return g.net ? 'net' : 'fail';
        const srv = g.data[0];
        // מאז הניסיון שנקטע אולי ערכו כאן: מה שבתור חדש יותר ממה שהגיע לאתר
        if (srv && (srv.title !== it.title || canonJson(srv.data) !== canonJson(it.data))) {
          if (!sameTime(srv.updated_at, it.updated_at) && !isOurs(it, srv.updated_at)) return saveAsCopy(it, srv);
          r = await RS.updateIf(it.id, it.title, it.data, stampOf(it), srv.updated_at);
          if (r.ok && !r.data.length) return 'net';   // השתנה ברגע זה: ננסה שוב בסבב הבא
        } else r = { ok: true, data: g.data };
      }
      if (!r.ok) return r.net ? 'net' : 'fail';
      it.newBase = r.data[0] ? r.data[0].updated_at : it.updated_at;
      return 'done';
    }
    if (it.kind === 'update') {
      const now = stampOf(it);
      // תוכן עם מילים מוחלפות לא דורס את הדף באתר. העותק שנוצר כך (עם הסימון) מתעדכן רגיל
      if (isMasked(it.data) && !String(it.title || '').endsWith(MASK_MARK)) return saveMaskedCopy(owner, it);
      let r = await RS.updateIf(it.id, it.title, it.data, now, it.base);
      if (!r.ok) return r.net ? 'net' : 'fail';
      if (r.data.length) { it.newBase = r.data[0].updated_at; return 'done'; }
      // לא עודכנה שורה: שליחה קודמת שלנו הגיעה והאישור אבד, או שהדף נמחק באתר, או שמישהו שינה אותו
      const lt = await RS.light(it.id);
      if (!lt.ok) return lt.net ? 'net' : 'fail';
      if (lt.data[0] && isOurs(it, lt.data[0].updated_at)) {
        r = await RS.updateIf(it.id, it.title, it.data, now, lt.data[0].updated_at);
        if (!r.ok) return r.net ? 'net' : 'fail';
        if (!r.data.length) return 'net';   // השתנה ברגע זה: ננסה שוב בסבב הבא
        it.newBase = r.data[0].updated_at;
        return 'done';
      }
      const g = await RS.get(it.id);
      if (g.masked) return saveAsCopy(it, null);   // השורה בשרת קיימת ושונה: התנגשות רגילה, בלי למחוק כלום לפני שהעותק נשמר
      if (!g.ok) return g.net ? 'net' : 'fail';
      if (!g.data.length) {   // נמחק באתר: יוצרים אותו מחדש עם השינוי
        const c = await RS.insert(it.id, it.title, it.data, now);
        if (!c.ok) return c.net ? 'net' : 'fail';
        it.newBase = c.data[0] ? c.data[0].updated_at : now;
        NOTICE = 'הדף נמחק באתר בינתיים. יצרנו אותו מחדש עם השינוי שלכם.';
        return 'done';
      }
      return saveAsCopy(it, g.data[0]);
    }
    if (it.kind === 'delete') {
      const r = await RS.remove(it.id);
      return r.ok ? 'done' : (r.net ? 'net' : 'fail');
    }
    return 'done';
  }
  // אחרי שבקשה הצליחה: קוראים שוב את הפריט. אם נוסף שינוי בזמן שהבקשה הייתה בדרך, הוא נשאר בתור כעדכון
  async function finalize(owner, it) {
    const m = it.moved;
    let latest = it;
    await idbBoth((queue, pages) => got(queue.get(it.qid), cur => {
      latest = cur || it;
      if (m) {
        const srv = m.srv, title = (cur && cur.rev !== it.rev) ? cur.title + COPY_MARK : m.title;
        pages.put({ key: pageKey(owner, m.id), owner, id: m.id, title, data: latest.data, base: m.base, local_at: m.at });
        if (cur && srv) pages.put({ key: pageKey(owner, it.id), owner, id: it.id, title: srv.title, data: srv.data, base: srv.updated_at, local_at: srv.updated_at });
        else if (cur) pages.delete(pageKey(owner, it.id));   // שינוי מוחלף נשמר כעותק: המקור המקומי נמחק (הוא מכיל את המילים המוחלפות)
      } else if (it.newBase) got(pages.get(pageKey(owner, it.id)), p => { if (p) { p.base = it.newBase; pages.put(p); } });
      if (!cur) return;   // נמחק מהתור בזמן השליחה (הדף נמחק)
      if ((cur.rev || 0) === (it.rev || 0)) { queue.delete(it.qid); return; }
      cur.kind = 'update'; cur.base = m ? m.base : it.newBase;
      if (m) { cur.id = m.id; cur.title = cur.title + (m.masked ? MASK_MARK : COPY_MARK); }
      queue.put(cur);
    }));
    if (!m) return;
    const title = latest === it || latest.rev === it.rev ? m.title : latest.title + (m.masked ? MASK_MARK : COPY_MARK);
    // הדף הפתוח בעורך מכיל את השינוי שלנו, ולכן מעכשיו הוא העותק (אחרת השמירה הבאה הייתה דורסת את האתר)
    if (CUR && CUR.id === it.id) { CUR.id = m.id; CUR.title = title; }
    NOTICE = m.masked ? 'חלק מהמילים בשינוי שלכם הוחלפו באותיות x בדרך לאתר. השינוי נשמר כדף נוסף בשם "' + m.title + '", והדף המקורי באתר לא השתנה.' : 'הדף השתנה באתר בזמן שעבדתם במצב לא מקוון. השינוי שלכם נשמר כדף נוסף בשם "' + m.title + '", והגרסה מהאתר נשארה כמו שהיא.';
  }
  async function flushOnce() {
    const owner = (await sessionOwner()).id; if (!owner) return;   // שולחים רק עם חיבור אמיתי
    const failed = new Set();   // דפים שהאתר דחה בסבב הזה: מדלגים עליהם, בלי לשנות את סדר הפעולות של אותו דף
    for (;;) {
      const q = await queueOf(owner);
      const held = new Set(failed);
      const it = q.find(x => {
        if (held.has(x.id)) return false;
        // עדכון מחכה ליצירה של הדף האחר. מחיקה מחכה גם לעדכון שלו (שם נמצא מה שהיה בדף הנמחק)
        if (!(x.after || []).some(a => q.some(y => y.id === a && (y.kind === 'create' || (x.kind === 'delete' && y.kind === 'update'))))) return true;
        held.add(x.id); return false;
      });
      if (!it) break;
      // מסמנים שהפריט יוצא לדרך, וקוראים את המצב העדכני שלו
      const live = await idbBoth((queue, pages, ret) => got(queue.get(it.qid), c => { if (!c) return; c.sent = true;
        // חותמת אחת לכל תוכן: ניסיון חוזר של אותו תוכן שומר על החותמת שלו
        if (!c.stamps || c.stampRev !== (c.rev || 0)) { c.stamps = (c.stamps || []).concat(new Date().toISOString()).slice(-500); c.stampRev = c.rev || 0; }
        queue.put(c); ret(c); }));
      if (!live) continue;
      const res = await applyOp(owner, live);
      if (res === 'done') { NET_OK = true; await finalize(owner, live); continue; }
      if (res === 'net') { NET_OK = false; break; }
      // האתר דחה (לא תקלת רשת): מסמנים, כדי שמי שיצר את הדף יידע
      await idbBoth(queue => got(queue.get(live.qid), c => { if (c) { c.rejected = true; queue.put(c); } }));
      NET_OK = true;   // השרת ענה (דחה), אז הרשת עובדת. בלי זה שורת הרשת תציג "אין רשת" גם אחרי שהחיבור חזר
      failed.add(live.id);
    }
  }
  // סנכרון אחד בכל זמן, גם בין לשוניות פתוחות (נעילה של הדפדפן). לשונית שמסנכרנת כבר: השנייה מחכה לתור
  async function runFlush() {
    if (flushing) return;
    flushing = true;
    try { await flushOnce(); } catch (e) { NET_OK = false; console.warn('[wkv] sync', e); }
    finally { flushing = false; }
    refreshNet();
  }
  function syncNow() {
    if (isLocal()) return Promise.resolve();
    if (navigator.locks && navigator.locks.request) return navigator.locks.request('wkv-sync', { ifAvailable: true }, lock => lock ? runFlush() : null);
    return runFlush();
  }
  // לפריט מחיקה אין שם דף
  function rejectedName(no) {
    const names = [...new Set(no.map(x => x.title).filter(Boolean))];
    return names.length ? 'השינוי בדף "' + names.join('", "') + '"' : 'מחיקת הדף';
  }
  // מציג בשורת הסטטוס: אין רשת, או כמה שינויים מחכים לאתר. והודעה חד-פעמית אם היה קונפליקט
  async function refreshNet() {
    const el = document.getElementById('wkNet');
    let n = 0, no = [];
    try { if (OWNER) { const q = await queueOf(OWNER); n = q.length; no = q.filter(x => x.rejected); } } catch (e) { }
    if (el) {
      const txt = !NET_OK ? 'אין רשת. ממשיכים לעבוד, הכול נשמר במחשב הזה ויעלה לאתר כשתחזור הרשת' + (n ? ' (' + n + ' שינויים ממתינים)' : '')
        : no.length ? 'האתר לא קיבל את ' + rejectedName(no) + '. השינוי שמור במחשב הזה, עוד לא נקלט באתר, והתוכנה מנסה שוב' + (n > no.length ? ' (ממתינים עוד ' + (n - no.length) + ')' : '')
        : (n ? 'ממתין לשליחה לאתר: ' + n + ' שינויים' : '');
      el.hidden = !txt; el.textContent = txt;
    }
    if (NOTICE && ROOT) { const m = NOTICE; NOTICE = ''; toast(m, 9000); }
  }
  async function curOwner() { OWNER = await ownerId(); return OWNER; }
  function startSyncTimer() {
    if (SYNC_IV) return;
    SYNC_IV = setInterval(() => { if (!isLocal()) syncNow(); }, 20000);
    window.addEventListener('online', () => { syncNow(); });
    window.addEventListener('offline', () => { NET_OK = false; refreshNet(); });
  }
  // הורדת עותקים ברקע, אחד אחד. לא דורסים דף שיש לו שינוי בתור, או שהעותק שלו השתנה מאז שהתחלנו
  let BG = Promise.resolve();
  function download1(uid, rows, byId) {
    if (!rows.length) return;
    BG = BG.then(async () => {
      // כישלון של דף לא עוצר את השאר. עוצרים אחרי 3 כישלונות רשת ברצף או בלי רשת במחשב. סבב שני אחד על מה שנכשל
      let todo = rows, stop = false;
      for (let round = 0; round < 2 && todo.length && !stop; round++) {
        const failed = []; let netRun = 0;
        for (const x of todo) {
          if (navigator.onLine === false) { stop = true; break; }
          const g = await RS.get(x.id);
          if (!g.ok) { failed.push(x); netRun = g.net ? netRun + 1 : 0; if (netRun >= 3) { stop = true; break; } continue; }
          netRun = 0;
          const row = g.data[0], was = byId.get(x.id);
          if (!row) continue;
          await idbBoth((queue, pages) => got(queue.getAll(), all => {
            if (all.some(q => q.owner === uid && q.id === x.id)) return;
            got(pages.get(pageKey(uid, x.id)), p => {
              if (p ? (!was || p.base !== was.base || p.local_at !== was.local_at) : !!was) return;
              pages.put({ key: pageKey(uid, x.id), owner: uid, id: x.id, title: row.title, data: row.data, base: row.updated_at, local_at: row.updated_at });
            });
          }));
        }
        todo = failed;
      }
    }).catch(e => console.warn('[wkv] download', e));
  }
  // השכבה שהשאר של המודול משתמש בה. במצב הדגמה (בלי שרת) נשאר השמירה המקומית הישנה
  const Store = {
    async list() {
      if (isLocal()) return { ok: true, data: sortSheets(localAll().map(r => ({ id: r.id, title: r.title, updated_at: r.updated_at }))) };
      const uid = await curOwner();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const before = new Set((await pagesOf(uid)).map(p => p.id));   // לפני הבקשה: דף שנוצר בזמן שהיא בדרך לא יימחק
      const r = OFFLINE_ID ? { ok: false, net: true } : await RS.list(uid);
      if (!r.ok && !r.net) return { ok: false, error: r.msg || 'שגיאה' };
      const pend = await queueOf(uid), pendIds = new Set(pend.map(x => x.id)), delIds = new Set(pend.filter(x => x.kind === 'delete').map(x => x.id));
      const local = await pagesOf(uid), byId = new Map(local.map(p => [p.id, p]));
      if (r.ok) {
        NET_OK = true;
        // הרשימה מוצגת מיד. תוכן של דפים שהשתנו באתר יורד ברקע. דפים שנמחקו באתר (ואין להם שינוי בתור) מוסרים מהמחשב
        const seen = new Set(r.data.map(x => x.id));
        for (const p of local) if (before.has(p.id) && !seen.has(p.id) && !pendIds.has(p.id)) await pageDel(uid, p.id);
        download1(uid, r.data.filter(x => !pendIds.has(x.id) && !(byId.has(x.id) && byId.get(x.id).base === x.updated_at)), byId);
        const out = r.data.filter(x => !delIds.has(x.id)).map(x => (pendIds.has(x.id) && byId.get(x.id)) ? { id: x.id, title: byId.get(x.id).title, updated_at: x.updated_at } : { id: x.id, title: x.title, updated_at: x.updated_at });
        for (const p of local) if (pendIds.has(p.id) && !seen.has(p.id)) out.push({ id: p.id, title: p.title, updated_at: p.local_at || '' });
        refreshNet();
        return { ok: true, data: sortSheets(out) };
      }
      // אין רשת: מציגים מה שנשמר במחשב (הדפים שנכתבו ונטענו, כולל מה שמחכה לאתר)
      NET_OK = false; refreshNet();
      return { ok: true, offline: true, data: sortSheets(local.filter(p => !delIds.has(p.id)).map(p => ({ id: p.id, title: p.title, updated_at: p.local_at || p.base || '' }))) };
    },
    async get(id, opt) {
      opt = opt || {};
      if (isLocal()) { const r = localAll().find(x => x.id === id); return r ? { ok: true, data: r.data } : { ok: false, error: 'לא נמצא' }; }
      const uid = await curOwner();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const pend = await queueOf(uid);
      if (pend.some(x => x.id === id && x.kind === 'delete')) return { ok: false, error: 'לא נמצא' };
      const p = await pageGet(uid, id);
      if (p && pend.some(x => x.id === id)) return { ok: true, data: p.data };   // שינוי שמחכה לאתר: הגרסה המקומית היא העדכנית
      const mine = p && !isMasked(p.data) ? p : null;   // עותק במחשב בלי מילים מוחלפות
      if (p) {
        // יש עותק במחשב: בקשה אחת, ואם אין רשת פותחים את העותק
        const r = OFFLINE_ID ? { ok: false, net: true } : await RS.get(id);
        if (r.masked) return mine ? { ok: true, data: mine.data, masked: true } : { ok: false, error: MASKED_MSG, retry: true, masked: true };
        if (r.ok && r.data[0]) {
          NET_OK = true;
          const row = r.data[0];
          const data = await putDownloaded(uid, id, row, p);
          told(id); refreshNet();
          return { ok: true, data };
        }
        if (r.ok) { await pageDel(uid, id); return { ok: false, error: 'לא נמצא' }; }
        if (!r.net) return { ok: false, error: r.msg || 'שגיאה' };
        NET_OK = false; refreshNet();
        if (mine) return { ok: true, data: mine.data };
        return { ok: false, error: 'הדף שמור במחשב עם מילים שהוחלפו באותיות x, ולכן לא נפתח. נסו שוב כשהרשת תחזור', retry: true };
      }
      // אין עותק במחשב: עד כמה ניסיונות (opt.tries), עם זמן שגדל והמתנה קצרה ביניהם
      const tries = opt.tries || 3, MULT = [1, 2, 2], WAIT = [700, 2000];
      for (let i = 0; i < tries; i++) {
        if (i > 0) {
          await new Promise(res => setTimeout(res, WAIT[i - 1] || 2000));
          const o = await curOwner();
          if (!o) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
        }
        const r = OFFLINE_ID ? { ok: false, net: true } : await RS.get(id, NET_MS * MULT[Math.min(i, MULT.length - 1)]);
        if (r.masked) return { ok: false, error: MASKED_MSG, retry: true, masked: true };   // בלי ניסיונות חוזרים
        if (r.ok && r.data[0]) {
          NET_OK = true;
          const row = r.data[0];
          const data = await putDownloaded(uid, id, row, null);
          refreshNet();
          return { ok: true, data };
        }
        if (r.ok) return { ok: false, error: 'לא נמצא' };
        if (!r.net) return { ok: false, error: r.msg || 'שגיאה' };
        // בלי "אין רשת" בזמן הניסיונות: מסמנים רק אם הדפדפן עצמו מנותק. אחרת מחכים לתשובה של הבקשה הקלה
        if (navigator.onLine === false) { NET_OK = false; refreshNet(); return { ok: false, error: 'אין רשת במחשב, והדף הזה עוד לא נשמר בו', retry: true }; }
        if (i === 0 && opt.open && ROOT) toast('טוען את הדף, הרשת איטית...', 6000);
      }
      // כל הניסיונות נכשלו: בקשה קלה בלי תוכן, כדי לדעת אם האתר עונה
      const lt = await RS.light(id);
      if (lt.ok) {
        NET_OK = true; refreshNet();
        // האתר עונה, והבקשה לתוכן נחסמת בדרך: לא מציגים "אין רשת". מציינים שהאתר עונה, ולא מעקפים את החסימה
        if (lt.data[0]) return { ok: false, error: 'הדף לא הגיע למחשב. הטקסט שלך שמור באתר. האתר עונה, ולכן כנראה סינון האינטרנט חוסם את הדף הזה, והטקסט לא נמחק.', retry: true };
        return { ok: false, error: 'לא נמצא' };
      }
      if (!lt.net) return { ok: false, error: lt.msg || 'שגיאה' };
      NET_OK = false; refreshNet();
      return { ok: false, error: 'האתר לא ענה בזמן. כדאי לנסות שוב בעוד רגע', retry: true };
    },
    // ed (לא חובה): העורך. mk = הדף שנוצר ברגע זה, כדי שיומן היציאה יתייחס אליו ולא ייצור עוד אחד
    async create(title, data, ed) {
      if (isLocal()) { const id = 'loc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7); const arr = localAll(); arr.push({ id, title, data, updated_at: new Date().toISOString() }); localPut(arr); return { ok: true, id }; }
      const uid = await curOwner();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const mine = ed && !ed.id && ed.cid ? ed.cid : null, old = mine ? await pageGet(uid, mine) : null;
      if (old && exitPrev.includes(verOf(old.data))) {   // לשונית אחרת כבר יצרה אותו מהיומן: ממשיכים באותו דף
        ed.id = mine; ed.ver = verOf(old.data);
        const u = await Store.update(mine, title, data, ed);
        return u.ok ? { ok: true, id: mine, pending: u.pending } : u;
      }
      const id = mine && !old ? mine : uuid(), now = new Date().toISOString();
      if (ed) ed.mk = { id, title, ver: verOf(data) };
      await pagePut({ key: pageKey(uid, id), owner: uid, id, title, data: copyOf(data), base: null, local_at: now });
      await enqueue(uid, 'create', { id, title, data: copyOf(data), base: null, updated_at: now });
      await syncNow();
      const item = (await queueOf(uid)).find(x => x.id === id);
      return { ok: true, id, pending: !!item, rejected: !!(item && item.rejected) };
    },
    // מוחק דף שהאתר לא קיבל: מהמחשב ומהתור בלבד (באתר הוא לא קיים)
    async discard(id) {
      const uid = await curOwner();
      if (!uid) return;
      await idbBoth((queue, pages) => { got(queue.getAll(), all => all.filter(x => x.owner === uid && x.id === id).forEach(x => queue.delete(x.qid))); pages.delete(pageKey(uid, id)); });
    },
    // ed (לא חובה): העורך. ed.ver = הגרסה שהוא פתח או שמר. אם במחשב יש גרסה אחרת, לא דורסים
    async update(id, title, data, ed) {
      const next = verOf(data), known = ed && ed.ver !== undefined;
      const differs = old => known && verOf(old) !== ed.ver && verOf(old) !== next;
      if (isLocal()) {
        const arr = localAll(); const x = arr.find(y => y.id === id);
        if (known && !x) return { ok: false, missing: true, error: 'לא נמצא' };
        if (x && differs(x.data)) return { ok: false, conflict: true, error: 'הדף השתנה' };
        if (x) { x.title = title; x.data = data; x.updated_at = new Date().toISOString(); localPut(arr); if (ed) ed.ver = next; told(id); }
        return { ok: true };
      }
      const uid = await curOwner();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const now = new Date().toISOString(), snap = copyOf(data);
      // העותק והתור מתעדכנים בעסקה אחת
      const found = await idbBoth((queue, pages, ret) => got(pages.get(pageKey(uid, id)), p => {
        if (!p) return;
        if (differs(p.data)) { ret('conflict'); return; }
        p.title = title; p.data = snap; p.local_at = now;
        pages.put(p);
        if (ed) { ed.was = ed.ver; ed.ver = next; }
        mergeQueue(queue, pages, uid, 'update', { id, title, data: snap, base: p.base, updated_at: now, after: ed && ed.after });
        ret('ok');
      }));
      if (found === 'conflict') return { ok: false, conflict: true, error: 'הדף השתנה' };
      if (!found) return { ok: false, missing: true, error: 'הדף לא נטען מהאתר. צריך חיבור לאתר פעם אחת כדי לפתוח אותו' };
      if (ed) ed.was = undefined;   // העסקה הסתיימה: אם הדף יחזור לגרסה הקודמת, זה שינוי של מישהו אחר
      told(id);
      await syncNow();
      const pending = (await queueOf(uid)).some(x => x.id === id);
      return { ok: true, pending };
    },
    async remove(id, after) {
      if (isLocal()) { localPut(localAll().filter(x => x.id !== id)); return { ok: true }; }
      const uid = await curOwner();
      if (!uid) return { ok: false, error: 'צריך להתחבר שוב לאתר' };
      const p = await pageGet(uid, id);
      await pageDel(uid, id);
      await enqueue(uid, 'delete', { id, base: p ? p.base : null, after });
      told(id);
      await syncNow();
      return { ok: true };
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
  // יומן יציאה: ביציאה מהדף אי אפשר לחכות ל-IndexedDB, ולכן השינוי שעוד לא נשמר נכתב מיד ל-localStorage.
  // בפתיחה הבאה recoverExit מכניס אותו לעותק ולתור, עם אותה בדיקת גרסה של שמירה רגילה: אם הדף השתנה בינתיים, נוצר דף נוסף.
  // vers = הגרסה שהעורך שמר לאחרונה וזו שלפניה (שמירה שהתחילה ונקטעה ביציאה). cid = המזהה של הדף הנוסף, קבוע מראש, כדי ששתי לשוניות לא ייצרו שניים
  const EXIT_PRE = 'wkv-exit-v1|';
  let exitKey = null, exitCid = null, exitPrev = [], RECOVER = null;
  function exitSave() {
    if (!S || !CUR || !dirty) return;
    const cur = CUR, data = copyOf(S), mk = cur.mk;
    const title = recordTitle(S) + ([COPY_MARK, MASK_MARK].find(m => String((mk || cur).title || '').endsWith(m)) || '');
    if (isLocal()) { if (cur.id) Store.update(cur.id, title, data, cur); return; }
    if (!OWNER) return;
    if (!exitCid) { exitCid = uuid(); exitKey = EXIT_PRE + exitCid; }
    const vers = (mk ? [mk.ver] : [cur.ver, cur.was]).filter(v => v !== undefined), now = verOf(data), prev = exitPrev.filter(v => v !== now);
    exitPrev = prev.concat(now).slice(-5);
    if (!cur.id && !mk) cur.cid = exitCid;   // הדף ייווצר במזהה הזה, כדי שלא יהיו שניים
    try { localStorage.setItem(exitKey, JSON.stringify({ owner: OWNER, id: (mk || cur).id || '', cid: exitCid, title, data, vers, prev, after: cur.after })); }
    catch (e) { console.warn('[wkv] exit save', e); }
  }
  // השינוי נשמר בדרך הרגילה: היומן של הלשונית הזאת כבר לא נחוץ
  function exitClear() { if (exitKey) { try { localStorage.removeItem(exitKey); } catch (e) { } exitKey = exitCid = null; exitPrev = []; } }
  const recovered = () => RECOVER || (RECOVER = recoverExit());
  async function recoverExit() {
    let keys = [];
    try { keys = Object.keys(localStorage).filter(k => k.startsWith(EXIT_PRE)); } catch (e) { }
    for (const k of keys) {
      try {
        const x = JSON.parse(localStorage.getItem(k) || 'null');
        if (x && x.owner && x.data) {
          const now = new Date().toISOString(), next = verOf(x.data), prev = x.prev || [], own = (x.vers || []).concat(prev);
          await idbBoth((queue, pages) => got(pages.get(pageKey(x.owner, x.id)), p => {
            if (p && verOf(p.data) === next) return;                       // כבר נשמר
            if (p && own.includes(verOf(p.data))) {
              p.title = x.title; p.data = x.data; p.local_at = now; pages.put(p);
              mergeQueue(queue, pages, x.owner, p.base ? 'update' : 'create', { id: x.id, title: x.title, data: x.data, base: p.base, updated_at: now, after: x.after });
              return;
            }
            got(pages.get(pageKey(x.owner, x.cid)), c => {                 // הדף השתנה או נמחק: שומרים כדף נוסף
              if (c && verOf(c.data) === next) return;
              // הדף הנוסף כבר נוצר מיומן קודם של אותה לשונית (יציאה שבוטלה): מעדכנים אותו. אם מישהו ערך אותו מאז, נוצר עוד דף
              const same = c && prev.includes(verOf(c.data)), id = c && !same ? uuid() : x.cid;
              const title = x.title + ((p || (c && !same)) && !x.title.endsWith(COPY_MARK) ? COPY_MARK : ''), base = same ? c.base : null;
              pages.put({ ...(same ? c : {}), key: pageKey(x.owner, id), owner: x.owner, id, title, data: x.data, base, local_at: now });
              mergeQueue(queue, pages, x.owner, base ? 'update' : 'create', { id, title, data: x.data, base, updated_at: now });
            });
          }));
          if (x.id) told(x.id);
        }
        localStorage.removeItem(k);
      } catch (e) { console.warn('[wkv] exit recover', e); }              // היומן נשאר, וננסה שוב בפתיחה הבאה
    }
  }
  // שמירה שנכשלה מנסה שוב לבד, גם בלי הקלדה נוספת: אחרי 5 שניות, ואז בהפסקות של עד חצי דקה
  const RETRY_MIN = 5000, RETRY_MAX = 30000;
  let retryMs = RETRY_MIN;
  const NOSAVE_MSG = 'לא נשמר באתר, השינויים שמורים במחשב הזה. נסו שוב בעוד רגע';
  const BACKUP_KEY = 'wkv-backup-v1';
  // גיבוי במחשב של השינוי שלא נשמר לאתר. בלי זה ההודעה "השינויים שמורים במחשב הזה" לא הייתה נכונה.
  function keepBackup(title, data) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ title, data, at: Date.now() })); } catch (e) { }
  }
  // הדף השתנה בלשונית אחרת, או נמחק: מה שכתוב כאן נשמר כדף חדש, והעורך עובר אליו
  async function saveAside(cur, snap, conflict) {
    const title = recordTitle(snap) + ([COPY_MARK, MASK_MARK].find(m => String(cur.title || '').endsWith(m)) || (conflict ? COPY_MARK : ''));
    const c = await Store.create(title, snap, cur);
    if (!c.ok) return c;
    cur.id = c.id; cur.title = title; cur.ver = verOf(snap); cur.stale = false; cur.after = undefined; cur.was = undefined; cur.mk = undefined;
    toast(conflict ? 'הדף נערך בלשונית אחרת או במחשב אחר. מה שכתוב כאן נשמר כדף נוסף בשם "' + title + '", והגרסה השנייה לא שונתה.'
      : 'הדף נמחק בינתיים. יצרנו אותו מחדש כדף חדש עם הטקסט שלכם.', 15000);
    return { ok: true, pending: c.pending };
  }
  async function doSave() {
    if (!S) return;
    if (saving) { pendingSave = true; return; }
    saving = true; setStatus('שומר...');
    const seq = changeSeq;
    let saved = false;
    // לוכדים את הסוגיה, את המזהה ואת העותק של המידע לפני ה-await: שמירה שמתחילה לא כותבת לסוגיה אחרת שנפתחה בינתיים
    const cur = CUR, snap = JSON.parse(JSON.stringify(S));
    try {
      // דף שהוא עותק של התנגשות שומר על הסימון בשם, כדי שלא יהיו שני דפים עם אותו שם
      const title = recordTitle(snap) + ([COPY_MARK, MASK_MARK].find(m => String(cur.title || '').endsWith(m)) || '');
      let r;
      const sentId = cur.id;
      if (!cur.id) {
        r = await Store.create(title, snap, cur);
        if (r.ok) { cur.id = r.id; cur.ver = verOf(snap); cur.mk = undefined; }
      } else {
        r = await Store.update(cur.id, title, snap, cur);
        if (!r.ok && cur.id !== sentId) r = await Store.update(cur.id, title, snap, cur);   // הסנכרון כבר העביר את העורך לעותק
        if (!r.ok && (r.conflict || (r.missing && cur.ver !== undefined))) r = await saveAside(cur, snap, r.conflict);
      }
      const navChanged = !cur.id || cur.title !== title || !NAVLIST.some(x => x.id === cur.id);
      if (!sentId || cur.id === sentId) cur.title = title;   // בזמן השמירה אולי עברנו לעותק התנגשות
      saved = r.ok;
      if (r.ok) {
        try { const b = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); if (b && b.title === title) localStorage.removeItem(BACKUP_KEY); } catch (e) { }
        if (navChanged && view === 'editor') fillNav();
        if (seq === changeSeq) exitClear();
        if (CUR === cur && seq === changeSeq) dirty = false;
        setStatus((isLocal() ? 'נשמר במחשב הזה בלבד ' : (r.pending ? 'נשמר במחשב, ממתין לאתר ' : 'נשמר ')) + new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }));
      } else {
        keepBackup(title, snap);
        setStatus(NOSAVE_MSG);
        console.warn('[wkv] save', r.error);
      }
    } catch (e) { keepBackup(recordTitle(snap), snap); setStatus(NOSAVE_MSG); console.warn('[wkv] save', e); }
    saving = false;
    if (saved) retryMs = RETRY_MIN;
    if (pendingSave) { pendingSave = false; scheduleSave(); }
    else if (!saved && S && CUR === cur && dirty && changeSeq === seq) {
      clearTimeout(saveTimer); saveTimer = setTimeout(doSave, retryMs);
      retryMs = Math.min(retryMs * 2, RETRY_MAX);
    }
    return saved;
  }
  // שומר עכשיו, ומחזיר אם הדף נשמר (לפחות במחשב ובתור לאתר). לפני פעולה שמוחקת משהו
  async function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!S) return false;
    while (saving) await new Promise(r => setTimeout(r, 80));
    if (!dirty) return true;
    const ok = await doSave();
    clearTimeout(saveTimer); saveTimer = null; pendingSave = false;
    if (dirty) scheduleSave();
    return !!ok;
  }

  /* ---------- ביטול וחזרה (עד 50 צעדים): מחסנית אחת של התוכנה, בלי ה-undo המובנה של הדפדפן ---------- */
  // כל פעולת מבנה נשמרת לפני ביצועה. שינוי טקסט נשמר אחרי חצי שנייה בלי הקלדה, וגם בכל Enter.
  // כל צעד נשמר עם מקום הסמן, כדי שאחרי ביטול הסמן יחזור למקום סביר.
  const UNDO_MAX = 50;
  const TXT_IDLE_MS = 500;
  let UNDO = [], REDO = [];
  let TXT_BASE = null, txtTimer = null;
  const caretNow = () => ({ k: ACT.kind || '', r: ACT.r || '', si: ACT.si, li: ACT.li, xi: ACT.xi == null ? -1 : ACT.xi });
  function pushUndo(entry) { UNDO.push(entry); if (UNDO.length > UNDO_MAX) UNDO.shift(); }
  function endTextBurst() {
    clearTimeout(txtTimer); txtTimer = null;
    if (TXT_BASE !== null && S && JSON.stringify(S) !== TXT_BASE.j) { pushUndo(TXT_BASE); REDO = []; }
    TXT_BASE = null;
  }
  // BATCH: פעולה אחת שמורכבת מכמה שינויים. צעד הביטול נרשם פעם אחת, בתחילתה
  let BATCH = false;
  function oneStep(fn) {
    beforeStructural();
    const outer = BATCH; BATCH = true;
    try { fn(); } finally { BATCH = outer; }
    // פעולה שלא שינתה כלום לא משאירה צעד ריק
    if (!BATCH && UNDO.length && UNDO[UNDO.length - 1].j === JSON.stringify(S)) UNDO.pop();
  }
  function beforeStructural() {
    if (BATCH) return;
    endTextBurst();
    if (S) {
      const j = JSON.stringify(S);
      if (!UNDO.length || UNDO[UNDO.length - 1].j !== j) pushUndo({ j, c: caretNow() });   // לא רושמים צעד ריק
      REDO = [];
    }
  }
  // ההמתנה נספרת בחתיכות קצרות: במחשב איטי, זמן שהמעבד תפוס בעיבוד האות נחשב לכל היותר חתיכה אחת,
  // וכך האות הבאה מגיעה לפני שהפרץ נסגר
  const TXT_SLICES = 5;
  function textIdle(n) { txtTimer = setTimeout(() => { if (n > 1) textIdle(n - 1); else endTextBurst(); }, TXT_IDLE_MS / TXT_SLICES); }
  // נקרא לפני ששינוי טקסט נכנס ל-S: לוכדים את המצב לפני ההקלדה
  function noteTextChange() {
    if (BATCH) return;
    if (TXT_BASE === null && S) TXT_BASE = { j: JSON.stringify(S), c: caretNow() };
    clearTimeout(txtTimer); textIdle(TXT_SLICES);
  }
  function restoreCaret(c) {
    if (!c || !ROOT) return;
    let el = null;
    const reg = c.r && c.r !== 'st' ? c.r : '';
    if (c.k === 'line') {
      el = reg ? ROOT.querySelector(`.rgn[data-r="${reg}"] .line[data-li="${c.li}"] .lt`) : ROOT.querySelector(`.stage[data-si="${c.si}"] .line[data-li="${c.li}"] .lt`);
    } else if (c.k === 'stitle') el = ROOT.querySelector(`.stage[data-si="${c.si}"] [data-f="stitle"]`);
    else if (c.k === 'sum') el = ROOT.querySelector(`.stage[data-si="${c.si}"] .sumbox[data-xi="${c.xi}"] .sumtext`) || ROOT.querySelector(`.shortbox[data-si="${c.si}"][data-xi="${c.xi}"] .sumtext`);
    else if (c.k === 'mishna') el = ROOT.querySelector('.mishna .mt');
    if (!el) el = ROOT.querySelector('#wkSheet .lt');
    if (el) { try { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) { } }
  }
  function applySnapshot(entry) {
    S = normalize(JSON.parse(entry.j));
    render(); fillNavStages(); scheduleSave();
    restoreCaret(entry.c);
  }
  function undo() {
    if (!S) return;
    if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לבטל.'); return; }
    endTextBurst();
    if (!UNDO.length) { toast('אין עוד פעולות לבטל.', 2200); return; }
    const entry = UNDO.pop();
    // אחרי ביטול של חלוקת נושא אין "חזרה", כדי שלא ייעלמו שלבים
    if (entry.split) { REDO = []; applySnapshot(entry); undoSplit(entry.split); return; }
    REDO.push({ j: JSON.stringify(S), c: caretNow() });
    applySnapshot(entry);
  }
  function redo() {
    if (!S) return;
    if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לחזור.'); return; }
    endTextBurst();
    if (!REDO.length) { toast('אין מה להחזיר.', 2200); return; }
    pushUndo({ j: JSON.stringify(S), c: caretNow() });
    applySnapshot(REDO.pop());
  }
  // קיצורי מקלדת: תמיד דרך המחסנית של התוכנה (גם בתוך טקסט, גם אחרי "שורה חדשה"). בחלונות ובשדות הטופס: הדפדפן.
  // האות של הקיצור לפי המקש הפיזי (KeyZ), ורק אם אין קוד: לפי התו שנשלח
  function shortcutLetter(e) {
    const m = /^Key([A-Z])$/.exec(e.code || '');
    if (m) return m[1].toLowerCase();
    return e.key && e.key.length === 1 ? e.key.toLowerCase() : '';
  }
  // Ctrl+A: לחיצה ראשונה מסמנת את השדה (שורה, כותרת, סיכום או תא) שבו הסמן. לחיצה שנייה, כשהשדה כבר מסומן כולו,
  // מסמנת את כל השדות של הדף, מהראשון עד האחרון
  function selectAllLines() {
    const sel = getSelection(), f = sel && sel.rangeCount ? fieldOf(sel.focusNode) : null;
    if (!f) return;
    const list = fieldsAll();
    const fullField = !sel.isCollapsed && fieldOf(sel.anchorNode) === f && f.textContent.trim().length > 0 && sel.toString().trim() === f.textContent.trim();
    if (!fullField) {
      const r = document.createRange(); r.selectNodeContents(f);
      sel.removeAllRanges(); sel.addRange(r);
      return;
    }
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    const a = edgePos(first, false), b = edgePos(last, true);
    sel.setBaseAndExtent(a.node, a.off, b.node, b.off);
  }
  // כשחלון פתוח (הכנסת גמרא, שאלה, תצוגה לפני הדפסה) המקלדת לא נוגעת בדף שמאחוריו. בשדה טקסט שבחלון היא פועלת על השדה
  const WIN_CSS = '.wk-modal-bg, #wkv-print-host';
  const windowOpen = () => !!document.querySelector(WIN_CSS);
  window.addEventListener('keydown', e => {
    if (view !== 'editor' || !ROOT || !windowOpen()) return;
    const el = e.target && e.target.closest ? e.target : null;
    if (el && el.closest(WIN_CSS) && el.closest('input, textarea, select')) return;
    const mod = e.ctrlKey || e.metaKey, k = mod ? shortcutLetter(e) : '';
    const behind = !!(el && el.closest('#wkSheet'));
    const passes = e.key === 'Tab' || e.key === 'Escape' || /^F\d/.test(e.key) || k === 'c';
    if ((behind && !passes) || ['z', 'y', 'b', 's', 'u', 'i', 'a'].indexOf(k) >= 0 && k) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('keydown', e => {
    if (view !== 'editor' || !ROOT || !(e.ctrlKey || e.metaKey)) return;
    const t = e.target;
    if (t && t.closest && t.closest('.wk-modal, input, textarea, select')) return;
    // לפי המקש הפיזי (e.code), כדי שהקיצורים יעבדו גם בעברית (המקש Z נותן 'ז') ועם Caps Lock
    const k = shortcutLetter(e);
    if (k === 's') { e.preventDefault(); e.stopPropagation(); clearTimeout(saveTimer); saveTimer = null; doSave().then(ok => { if (ok) toast('נשמר.', 1400); }); return; }
    if ((k === 'f' || k === 'h') && !e.shiftKey && !e.altKey && MODE !== 'open' && !windowOpen()) { e.preventDefault(); e.stopPropagation(); openFind(k === 'h'); return; }
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); redo(); }
    else if (k === 'b') { e.preventDefault(); e.stopPropagation(); doBold(); }
    // Ctrl+A רק בשורות, כותרות, סיכומים ותאים: בשאר השדות (כותרת הפרק וכו') נשאר סימון הדפדפן הרגיל
    else if (k === 'a' && !e.shiftKey && MODE !== 'open' && fieldOf(getSelection().focusNode)) { e.preventDefault(); e.stopPropagation(); selectAllLines(); }
    else if ((k === 'u' || k === 'i') && MODE !== 'open') { e.preventDefault(); e.stopPropagation(); doFmt(k === 'u' ? 'underline' : 'italic'); }
  }, true);
  // גם ביטול מהתפריט של הדפדפן (קליק ימני) ושל מקלדות אחרות: לא נותנים לדפדפן לבצע undo משלו
  document.addEventListener('beforeinput', e => {
    if (view !== 'editor' || !ROOT || !e.target || !e.target.closest || !e.target.closest('#wkSheet')) return;
    if (windowOpen()) { e.preventDefault(); return; }
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); }
  }, true);

  /* ---------- ניקוי HTML: רק <div> (פסקה, עם יישור), <b> ו-<span> עם גודל גופן מהרשימה ---------- */
  // מנתחים לפסקאות של רצפים: [{ al, runs: [{ t, b, sz }] }]. כל הקוד (מסך, הדפסה, וורד) עובד על המבנה הזה.
  // עיצוב של רצף. השדות i, u, c (צבע אותיות) ו-hl (צבע סימון) קיימים רק כשהם דלוקים, כך שנתונים ישנים נשמרים בדיוק כמו קודם
  const hasStyle = r => !!(r.b || r.sz || r.i || r.u || r.c || r.hl);
  const sameStyle = (a, b) => a.b === b.b && a.sz === b.sz && !a.i === !b.i && !a.u === !b.u && (a.c || '') === (b.c || '') && (a.hl || '') === (b.hl || '');
  const mkRun = (t, st) => { const r = { t, b: st.b, sz: st.sz }; if (st.i) r.i = true; if (st.u) r.u = true; if (st.c) r.c = st.c; if (st.hl) r.hl = st.hl; return r; };
  // רק הצבעים שבלוח מתקבלים. כל צבע אחר (גם צבעי המסך של התוכנה, שהדפדפן עלול להעתיק לטקסט) נזרק
  const TXT_COLORS = [['#c00000', 'אדום'], ['#e36c09', 'כתום'], ['#7f6000', 'חום'], ['#00703c', 'ירוק'], ['#00808a', 'טורקיז'], ['#1f4e9c', 'כחול'], ['#7030a0', 'סגול'], ['#6f6f6f', 'אפור']];
  const MARK_COLORS = [['#ffff66', 'צהוב'], ['#9dff9d', 'ירוק'], ['#9de8ff', 'תכלת'], ['#ffb3d9', 'ורוד'], ['#ffc48a', 'כתום'], ['#d9b3ff', 'סגול'], ['#d0d0d0', 'אפור'], ['#ff9d9d', 'אדום']];
  function toHex(v) {
    v = String(v || '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(v);
    return m && (m[4] === undefined || +m[4] === 1) ? '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('') : '';
  }
  const inList = (hex, list) => list.some(x => x[0] === hex) ? hex : '';
  // העיצוב של אלמנט על גבי העיצוב שמסביבו
  function styleOf(n, st) {
    const tag = n.tagName.toLowerCase(), css = n.getAttribute('style') || '';
    const prop = re => { const m = new RegExp('(?:^|;)\\s*' + re + '\\s*:\\s*([^;]+)', 'i').exec(css); return m ? toHex(m[1]) : ''; };
    const m = /font-size:\s*([\d.]+)\s*pt/i.exec(css), v = m ? Math.round(+m[1]) : 0;
    return {
      b: st.b || tag === 'b' || tag === 'strong' || /font-weight:\s*(bold|[6-9]00)/i.test(css),
      sz: (SIZES.indexOf(v) >= 0 ? v : 0) || st.sz,
      i: st.i || tag === 'i' || tag === 'em' || /font-style:\s*italic/i.test(css),
      u: st.u || tag === 'u' || tag === 'ins' || /text-decoration(-line)?:[^;]*underline/i.test(css),
      c: inList(prop('color') || (tag === 'font' ? toHex(n.getAttribute('color')) : ''), TXT_COLORS) || st.c,
      hl: inList(prop('background(?:-color)?'), MARK_COLORS) || st.hl
    };
  }
  function mergeRuns(runs) {
    const m = [];
    runs.forEach(r => { const L = m[m.length - 1]; if (L && sameStyle(L, r)) L.t += r.t; else m.push(mkRun(r.t, r)); });
    return m.filter(r => r.t !== '');
  }
  const LINE_SPACES = ['1.15', '1.5', '2'];   // מרווח שורות, כפולה של הרגיל
  const lhAttr = () => S && LINE_SPACES.indexOf(S.lh) >= 0 ? ` data-lh="${S.lh}"` : '';
  const listAttr = sm => sm.list ? ` data-list="${sm.list}"` : '';
  function parseRuns(html) {
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const paras = []; let cur = { al: '', runs: [] };   // cont: שורה נוספת בתוך אותו סעיף (בלי מספר)
    const flush = () => { if (cur.runs.some(r => r.t.trim() !== '' || r.b)) paras.push(cur); cur = { al: '', runs: [] }; };
    const walk = (node, st) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { const t = n.nodeValue.replace(/ /g, ' '); if (t) cur.runs.push(mkRun(t, st)); }
        else if (n.nodeType === 1) {
          const tag = n.tagName.toLowerCase();
          if (tag === 'br') { flush(); continue; }
          if (tag === 'div' || tag === 'p') {
            flush();
            const al = n.getAttribute('data-al'); if (al && ALIGNS.indexOf(al) >= 0) cur.al = al;
            if (n.hasAttribute('data-cont')) cur.cont = true;
            walk(n, st); flush(); continue;
          }
          walk(n, styleOf(n, st));
        }
      }
    };
    walk(tpl.content, { b: false, sz: 0 }); flush();
    paras.forEach(p => { p.runs = mergeRuns(p.runs); });
    return paras;
  }
  function runHtml(r) {
    let x = esc(r.t);
    // גודל וצבעים באותו span, כדי שגם גרסה קודמת תמשיך לזהות את הגודל
    const css = [r.sz ? `font-size:${r.sz}pt` : '', r.c ? `color:${r.c}` : '', r.hl ? `background-color:${r.hl}` : ''].filter(Boolean).join(';');
    if (css) x = `<span style="${css}">${x}</span>`;
    if (r.u) x = `<u>${x}</u>`;
    if (r.i) x = `<i>${x}</i>`;
    if (r.b) x = `<b>${x}</b>`;
    return x;
  }
  const runsHtml = runs => runs.map(runHtml).join('');
  const parasHtml = paras => paras.map(p => '<div' + (p.al ? ` data-al="${p.al}"` : '') + (p.cont ? ' data-cont="1"' : '') + '>' + runsHtml(p.runs) + '</div>').join('');
  function sanitizeSum(html) { return parasHtml(parseRuns(html)); }
  // טקסט שורה: פסקה אחת. מחזיר '' אם אין עיצוב (אז שומרים רק טקסט רגיל)
  function inlineRuns(html) {
    const ps = parseRuns(html); const runs = [];
    ps.forEach((p, i) => { if (i) runs.push({ t: ' ', b: false, sz: 0 }); p.runs.forEach(r => runs.push(r)); });
    return runs;
  }
  function sanitizeInline(html) {
    const runs = inlineRuns(html);
    return runs.some(hasStyle) ? runsHtml(runs) : '';
  }
  // קובע טקסט (t) ועיצוב (h) של שורה מתוך ה-HTML של האלמנט
  function setLineFromHtml(ln, html) {
    const runs = inlineRuns(html);
    ln.t = clean(runs.map(r => r.t).join(''));
    const h = runs.some(hasStyle) ? runsHtml(runs) : '';
    if (h) ln.h = h; else delete ln.h;
  }
  const lineInner = ln => ln.h ? ln.h : esc(ln.t);
  const lineRuns = ln => ln.h ? inlineRuns(ln.h) : [{ t: ln.t || '', b: false, sz: 0 }];

  // בפתוח: המקף שלפני התשובה לא מוצג לתלמיד. הוא נבלע בקו: הקו מתחיל במקום המקף וממשיך עד סוף התשובה.
  // המקף יכול לעמוד בסוף הטקסט המודגש (הקבוע) או בתחילת התשובה. מעבירים אותו לתחילת התשובה (ריצה לא מודגשת).
  const DASH_END = /\s*[-–—]\s*$/;
  function moveDashes(paras) {
    paras.forEach(p => {
      const rs = p.runs;
      for (let i = 0; i < rs.length; i++) {
        if (!rs[i].b || !DASH_END.test(rs[i].t)) continue;
        let j = i + 1, between = '';
        while (j < rs.length && rs[j].t.trim() === '') { between += rs[j].t; rs[j].t = ''; j++; }
        if (j >= rs.length || rs[j].b) { rs.slice(i + 1, j).forEach((r, q) => { r.t = ' '; }); continue; }
        const m = DASH_END.exec(rs[i].t);
        rs[i].t = rs[i].t.slice(0, rs[i].t.length - m[0].length);
        rs[j].t = m[0] + between + rs[j].t;
      }
      p.runs = rs.filter(r => r.t !== '');
    });
    return paras;
  }
  const openSumParas = html => {
    const ps = parseRuns(html);
    ps.forEach(p => { p.runs.forEach(r => { if (!r.b) { delete r.i; delete r.u; delete r.c; delete r.hl; } }); p.runs = mergeRuns(p.runs); });
    return moveDashes(ps);
  };

  /* ---------- מדידת רוחב טקסט (לקו התשובה בפתוח) ---------- */
  let _cv = null;
  function measure(text, bold, px, fam) {
    _cv = _cv || document.createElement('canvas').getContext('2d');
    _cv.font = (bold ? 'bold ' : '') + (px || SUM_PX) + 'px ' + (fam || SUM_FONT_FAMILY);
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
  const IS_DASH = /[-–—]/;
  // מפצל את התחילית של התשובה: רווח שנשאר כטקסט, ומקף (עם הרווחים שאחריו) שנכנס לקו
  function splitPre(pre) {
    if (!IS_DASH.test(pre)) return { lead: pre, dash: '' };
    const lead = /^\s*/.exec(pre)[0];
    return { lead, dash: pre.slice(lead.length) };
  }
  /* פתוח: הדף נבנה בדיוק כמו ב"סגור", מודדים כל מילה של התשובה (Range) ומחליפים אותה ב-span ריק באותו רוחב.
     הרווחים שבין המילים נשארים רגילים, ולכן השורות נשברות ומתיישרות בדיוק כמו ב"סגור". הקו הוא הגבול התחתון של העטיפה.
     אחרי ההחלפה טקסט התשובה כבר לא קיים בדף. המקף שלפני התשובה נכלל בקו; פסיק ונקודה שאחריה נשארים. */
  function blankTextNode(node, whole) {
    const t = node.nodeValue;
    let pre = '', core = t, post = '';
    if (!whole) {
      const m = PUNCT.exec(t); pre = m[1]; core = m[2]; post = m[3];
      if (core.trim()) { const sp = splitPre(pre); pre = sp.lead; core = sp.dash + core; }
    } else { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); pre = m[1]; core = m[2]; post = m[3]; }
    if (!core.trim()) return null;
    const rg = document.createRange(), parts = [];
    let pos = pre.length;
    core.split(/(\s+)/).filter(Boolean).forEach(w => {
      if (/^\s+$/.test(w)) parts.push(null);
      else { rg.setStart(node, pos); rg.setEnd(node, pos + w.length); let wd = 0; Array.from(rg.getClientRects()).forEach(q => { wd += q.width; }); parts.push(wd); }
      pos += w.length;
    });
    return { node, pre, post, parts };
  }
  function blankApply(b) {
    const frag = document.createDocumentFragment(), an = document.createElement('span'); an.className = 'ans';
    if (b.pre) frag.appendChild(document.createTextNode(b.pre));
    b.parts.forEach(w => {
      if (w === null) { an.appendChild(document.createTextNode(' ')); return; }
      // span בגודל גופן 0 עם ריפוד ברוחב שנמדד, ובתוכו רווח קשיח: נצמד לפיסוק שאחריו כמו מילה
      const sp = document.createElement('span'); sp.className = 'bw'; sp.textContent = '\u00a0'; sp.style.paddingRight = w.toFixed(3) + 'px'; an.appendChild(sp);
    });
    frag.appendChild(an);
    if (b.post) frag.appendChild(document.createTextNode(b.post));
    b.node.parentNode.replaceChild(frag, b.node);
  }
  function blankAnswers(root) {
    const targets = [];
    root.querySelectorAll('.sumtext').forEach(tx => {
      const tw = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
      let n; while ((n = tw.nextNode())) if (!n.parentElement.closest('b')) targets.push([n, false]);
    });
    root.querySelectorAll('.stbl td[data-a="1"]').forEach(td => {
      const tw = document.createTreeWalker(td, NodeFilter.SHOW_TEXT); let n;
      while ((n = tw.nextNode())) targets.push([n, true]);
    });
    root.querySelectorAll('h2.sh .otitle').forEach(el => { if (el.firstChild && el.firstChild.nodeType === 3) targets.push([el.firstChild, true]); });
    targets.map(([n, w]) => blankTextNode(n, w)).filter(Boolean).forEach(blankApply);   // קודם מודדים הכול, ואז מחליפים
    // תא תשובה: העיצוב של הרב (קו תחתון, נטוי) יורד מסביב לקווי ההשלמה
    root.querySelectorAll('.stbl td[data-a="1"] :is(u, i)').forEach(el => el.replaceWith(...el.childNodes));
    root.querySelectorAll('.stbl td[data-a="1"] span[style]').forEach(el => { el.style.color = ''; el.style.backgroundColor = ''; });
  }

  /* ---------- בניית הדף ---------- */
  const alAttr = a => a ? ` data-al="${a}"` : '';
  const szAttr = (pt, def) => (pt && pt !== def) ? ` style="font-size:${pt}pt"` : '';
  // כותרת העמוד, הכול באותה שורה: וקשרתם בקצה הימני, וכתבתם בקצה השמאלי, ובאמצע פרק ונושא. כולם ניתנים לעריכה.
  function headHtml(cls, ce) {
    return `<div class="${cls}"><div class="w w1" data-f="hw1"${ce}>${esc(S.hw1 || 'וקשרתם')}</div>` +
      `<div class="c"><div data-f="chapter"${ce}>${esc(S.chapter)}</div><div>נושא <span data-f="number"${ce}>${esc(topicNum(S.number))}</span> – <span data-f="title"${ce}>${esc(S.title)}</span></div></div>` +
      `<div class="w w2" data-f="hw2"${ce}>${esc(S.hw2 || 'וכתבתם')}</div></div>`;
  }
  // תיבת המקרא: תיבה קטנה וממורכזת (10 ס"מ) כמו בכותרת התחתונה של הרב. מספר העמוד מתחתיה (בהדפסה: בשוליים התחתונים)
  function footHtml(cls) {
    const first = [['ד', 'חיה'], ['ק', 'ושיא'], ['ש', 'אלה'], ['ר', 'איה'], ['ת', 'ירוץ / תשובה'], ['מ', 'ימרא']];
    return `<div class="${cls}"><div class="l1">${first.map(([a, b]) => `<b>${a}</b>${b}`).join(' ')}</div><div class="l2">כל שישנו בקשירה וישנו בכתיבה – זו תכלית ההבנה והידיעה!</div></div>`;
  }
  const DEL_TIP = { line: 'מוחק את השורה הזאת (אפשר לבטל עם Ctrl+Z)', sum: 'מוחק את תיבת הסיכום הזאת (אפשר לבטל עם Ctrl+Z)', stage: 'מוחק את כל השלב הזה, עם השורות והסיכומים שלו (שואל לפני כן)' };
  function lineHtml(ln, li, open, ce, showCtl) {
    const ctl = showCtl ? `<span class="lctl"><button data-act="delline" title="${DEL_TIP.line}">✕</button></span>` : '';
    if (ln.hd) return `<div class="line hd" data-li="${li}"${alAttr(ln.al)}><span class="lt" data-f="line"${ce}${szAttr(ln.sz, DEF_PT.head)}>${lineInner(ln)}</span>${ctl}</div>`;
    if (ln.free) return `<div class="line free" data-li="${li}"${alAttr(ln.al)}><span class="lt" data-f="line"${ce}${szAttr(ln.sz, DEF_PT.line)}>${lineInner(ln)}</span>${ctl}</div>`;
    const k = open ? '' : ln.k;
    const sug = !open && ln.g && ln.k ? ' sug' : '';
    return `<div class="line" data-li="${li}"${alAttr(ln.al)}><span class="sq${sug}" data-act="sq" title="${ln.g ? 'הצעה: לחיצה מאשרת או משנה' : 'לחיצה מחליפה אות'}">${esc(k)}</span><span class="lt" data-f="line"${ce}${szAttr(ln.sz, DEF_PT.line)}>${lineInner(ln)}</span>${ctl}</div>`;
  }
  function regionHtml(r, arr, open, ce, showCtl) {
    if (!arr || !arr.length) return '';
    return `<div class="rgn" data-r="${r}">` + arr.map((ln, li) => lineHtml(ln, li, open, ce, showCtl)).join('') + '</div>';
  }
  function mishnaHtml(open, ce, editable) {
    if (!S.hasMishna) return (editable && !open) ? '<div class="mishna-hint"><span>אין משנה בנושא הזה. כדי להוסיף: לחצו "הוסף משנה" בסרגל.</span></div>' : '';
    const w = S.mw || MISHNA_MM, pos = S.mpos || 'c';
    const handles = editable && !open ? '<span class="mrz mrz-r" data-mrz="r" title="גוררים כדי לשנות את רוחב המשנה"></span><span class="mrz mrz-l" data-mrz="l" title="גוררים כדי לשנות את רוחב המשנה"></span>' : '';
    const body = S.mishna.map(l => '<div>' + esc(l) + '</div>').join('');
    return `<div class="mishna" data-pos="${pos}" style="width:${w}mm">${handles}<div class="mh">מתני׳</div><div class="mt" data-f="mishna" data-ph="כתבו כאן את המשנה"${alAttr(S.mal)}${ce}${szAttr(S.msz, DEF_PT.mishna)}>${body}</div></div>`;
  }
  // סיכום קצר שהוא טבלה (כמו בקובץ של הרב): tbl = { w, grid (טוויפ), rows: [{ cells: [{ span, rs, vc, fill, sz, al, u, a, html }] }] }
  // a = תא תשובה (בפתוח מוחלף בקו). vc = המשך של תא ממוזג מלמעלה.
  function tblHtml(sm, ce) {
    const t = sm.tbl, pt = n => (n / 20).toFixed(2) + 'pt';
    let h = `<table class="stbl" style="width:${pt(t.w || t.grid.reduce((a, b) => a + b, 0))}"><colgroup>${t.grid.map(g => `<col style="width:${pt(g)}">`).join('')}</colgroup><tbody>`;
    t.rows.forEach((row, ri) => {
      h += '<tr>';
      row.cells.forEach((c, ci) => {
        if (c.vc) return;
        h += `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${c.a ? ' data-a="1"' : ''} data-ri="${ri}" data-ci="${ci}" data-f="cell"${ce}` +
          ` style="${c.fill ? 'background:#' + esc(c.fill) + ';' : ''}text-align:${c.al === 'r' ? 'right' : 'center'};font-size:${+c.sz || 12}pt${c.u ? ';text-decoration:underline' : ''}">${c.html || ''}</td>`;
      });
      h += '</tr>';
    });
    return h + '</tbody></table>';
  }
  function sumHtml(sm, xi, si, open, ce, showCtl) {
    const html = open ? parasHtml(openSumParas(sm.html)) : sm.html;
    const ctl = showCtl ? `<span class="lctl" style="left:-26px;top:0"><button data-act="delsum" title="${DEL_TIP.sum}">✕</button></span>` : '';
    if (isShort(sm) && sm.tbl) return `<div class="shortbox stbox" data-si="${si}" data-xi="${xi}">${tblHtml(sm, ce)}${ctl}</div>`;
    if (isShort(sm)) return `<div class="shortbox" data-si="${si}" data-xi="${xi}"><div class="stl">${esc(sm.name)}</div><div class="sumtext short-t" data-f="sum"${ce}${sm.num === 'dec' ? ' data-num="dec"' : ''}${sm.hang ? ' data-hang="1"' : ''}${listAttr(sm)}>${html}</div>${ctl}</div>`;
    return `<div class="sumbox" data-xi="${xi}"><span class="sn">${esc(sm.name)}:</span><div class="sumtext" data-f="sum"${ce}${listAttr(sm)}>${html}</div>${ctl}</div>`;
  }
  const slotOf = (st, sm) => (sm.at == null || sm.at > st.lines.length) ? st.lines.length : sm.at;
  /* ---------- מנוע העמודים: אותם עמודי A4 במסך, בתצוגה לפני הדפסה, בהדפסה וב-PDF ----------
     המידות (בנקודות) זהות לקובץ הוורד. היחידה שלא נשברת היא שורה או פסקה אחת; תיבת סיכום ארוכה
     ממשיכה מטור לטור (עם מסגרת סגורה בכל חלק) ולא קופצת לעמוד הבא. */
  const PT = 96 / 72, BODY_H = 691.9 * PT;
  function flowHtml(open, editable) {
    const ce = editable ? ' contenteditable="true"' : '', showCtl = editable && !open;
    let full = regionHtml('top', S.top, open, ce, showCtl);
    full += mishnaHtml(open, ce, editable);
    full += regionHtml('mid', S.mid, open, ce, showCtl);
    full += `<h1 class="topic"${alAttr(S.tal)}${szAttr(S.tsz, DEF_PT.topic)}>נושא <span data-f="number"${ce}>${esc(topicNum(S.number))}</span> – <span data-f="title"${ce}>${esc(S.title)}</span></h1>`;
    full += `<div class="range" data-f="range"${ce}${alAttr(S.ral)}${szAttr(S.rsz, DEF_PT.range)}>${esc(S.range)}</div>`;
    full += regionHtml('pre', S.pre, open, ce, showCtl);
    let cols = ''; const shorts = [];
    S.stages.forEach((st, si) => {
      cols += `<section class="stage" data-si="${si}">`;
      if (showCtl) cols += `<div class="ctl"><button data-act="addline" title="מוסיף שורה חדשה בסוף השלב">+ שורה</button><button data-act="addsum" title="מוסיף תיבת סיכום לשלב">+ סיכום</button><button data-act="addstage" title="מוסיף שלב חדש אחרי השלב הזה">+ שלב</button><button data-act="up" title="מזיז את השלב למעלה">↑</button><button data-act="down" title="מזיז את השלב למטה">↓</button><button data-act="delstage" title="${DEL_TIP.stage}">✕</button></div>`;
      cols += `<h2 class="sh"${alAttr(st.tal)}${szAttr(st.tsz, DEF_PT.stitle)}><span class="lbl">${heNum(si + 1)}]</span>` +
        (open ? `<span class="otitle">${esc(st.title)}</span>` : `<span data-f="stitle"${ce}>${esc(st.title)}</span>`) + '</h2>';
      const normal = [];
      st.sums.forEach((sm, xi) => { if (isShort(sm)) shorts.push([sm, xi, si]); else normal.push([sm, xi]); });
      const slot = (n) => normal.filter(([sm]) => slotOf(st, sm) === n).map(([sm, xi]) => sumHtml(sm, xi, si, open, ce, showCtl)).join('');
      st.lines.forEach((ln, li) => { cols += slot(li) + lineHtml(ln, li, open, ce, showCtl); });
      cols += slot(st.lines.length) + '</section>';
    });
    return `<div class="fullw">${full}</div><div class="col">${cols}</div><div class="shorts">${shorts.map(([sm, xi, si]) => sumHtml(sm, xi, si, open, ce, showCtl)).join('')}</div>`;
  }
  // מחזיר { pages: [אלמנטים], sig }. sig = החלוקה לטורים, כדי לדעת אם צריך לעמד מחדש אחרי הקלדה.
  function buildPages(mode, editable) {
    const open = mode === 'open';
    const host = document.createElement('div');
    host.className = 'wkv-root wkv-measure mode-' + mode + (editable ? '' : ' wkv-out');
    host.innerHTML = '<div class="sheet pg"' + lhAttr() + '><div class="pbody">' + flowHtml(open, editable) + '</div></div>';
    document.body.appendChild(host);
    try {
      if (open) blankAnswers(host);
      const fullw = host.querySelector('.fullw'), flow = host.querySelector('.col'), shorts = host.querySelector('.shorts');
      const fullH = fullw.getBoundingClientRect().height, shortH = shorts.children.length ? shorts.getBoundingClientRect().height : 0;
      // אטומים: { el, st (שלב), box (תיבת סיכום), top, bot, keep (לא נפרד מהבא אחריו) }
      const atoms = [];
      flow.querySelectorAll('.stage').forEach(st => {
        Array.from(st.children).forEach(el => {
          if (el.matches('.ctl')) return;
          const b = el.getBoundingClientRect();
          if (el.matches('.sumbox')) {
            const ps = Array.from(el.querySelectorAll('.sumtext > div'));
            if (ps.length > 1) {
              ps.forEach((p, i) => { const q = p.getBoundingClientRect(); atoms.push({ el: p, st, box: el, i, top: i ? q.top : b.top, bot: i === ps.length - 1 ? b.bottom : q.bottom }); });
              return;
            }
          }
          atoms.push({ el, st, top: b.top, bot: b.bottom, keep: el.matches('h2.sh') });
        });
      });
      // ממלא טור מהאטום from לפי גובה. מחזיר את תחילת הטור הבא
      const fill = (from, H) => {
        let j = from;
        while (j < atoms.length && atoms[j].bot - atoms[from].top <= H + 0.5) j++;
        if (j === from) j++;                                                       // פסקה שגבוהה מהטור כולו
        if (j < atoms.length) while (j > from + 1 && atoms[j - 1].keep) j--;       // כותרת לא נשארת לבד בתחתית
        return Math.min(j, atoms.length);
      };
      const span = (a, b) => b > a ? atoms[b - 1].bot - atoms[a].top : 0;
      const pagesA = []; let at = 0, first = true, shortList = [], flowShort = false;
      for (;;) {
        const H = Math.max(60, BODY_H - (first ? fullH : 0));
        const a1 = fill(at, H), a2 = a1 < atoms.length ? fill(a1, H) : a1;
        if (a2 >= atoms.length) {
          // העמוד האחרון: שני טורים מאוזנים, בגובה הקטן ביותר שמכיל הכול
          let lo = 0, hi = H, x = a1;
          for (let q = 0; q < 22; q++) {
            const m = (lo + hi) / 2, y = fill(at, m), z = y < atoms.length ? fill(y, m) : y;
            if (z >= atoms.length && span(at, y) <= m + 1 && span(y, z) <= m + 1) { hi = m; x = y; } else lo = m;
          }
          const h = Math.max(span(at, x), span(x, atoms.length));
          const fits = shortH > 0 && h + shortH <= H + 1;
          pagesA.push({ full: first, c: [[at, x], [x, atoms.length]], shorts: fits });
          if (shortH && !fits) {
            const avail = H - h;
            if (shorts.querySelector('.stbl') || (shortH <= BODY_H + 1 && avail < 150 * PT)) pagesA.push({ c: [], shorts: true });   // טבלה לא נשברת: בעמוד משלה
            else {
              // נשאר הרבה מקום בעמוד, או שהסיכום הקצר ארוך מעמוד שלם: הוא מתחיל כאן וממשיך לעמוד הבא, פסקה אחר פסקה
              flowShort = true;
              const list = [];
              shorts.querySelectorAll('.shortbox').forEach(bx => Array.from(bx.querySelectorAll('.sumtext > div')).forEach((p, i) => { const q = p.getBoundingClientRect(); list.push({ bx, i, n: Array.from(p.parentElement.children).slice(0, i).filter(x => !x.hasAttribute('data-cont')).length, el: p, top: i ? q.top : bx.getBoundingClientRect().top, bot: q.bottom }); }));
              for (let a = 0; a < list.length;) {
                const room = (a ? BODY_H : avail) - 26 * PT;
                let b2 = a; while (b2 < list.length && list[b2].bot - list[a].top <= room) b2++;
                if (!a && b2 >= Math.min(2, list.length)) pagesA[pagesA.length - 1].sh = [a, b2];
                else { if (b2 === a || !a) { b2 = a + 1; while (b2 < list.length && list[b2].bot - list[a].top <= BODY_H - 26 * PT) b2++; } pagesA.push({ c: [], sh: [a, b2] }); }
                a = b2;
              }
              shortList = list;
            }
          }
          break;
        }
        pagesA.push({ full: first, c: [[at, a1], [a1, a2]] });
        at = a2; first = false;
      }
      const ce = editable ? ' contenteditable="true"' : '';
      const pages = pagesA.map((pg, n) => {
        const el = document.createElement('div'); el.className = 'sheet pg';
        if (lhAttr()) el.dataset.lh = S.lh;
        el.innerHTML = (n ? '' : '<div class="sheet-mark">פתוח – לתלמיד</div>') + headHtml('phead', ce) + '<div class="pbody"></div>' + footHtml('pfoot') + `<div class="pgnum">${n + 1}</div>`;
        const body = el.querySelector('.pbody');
        if (pg.full) body.appendChild(fullw);
        if (pg.c.length) {
          const cols = document.createElement('div'); cols.className = 'cols';
          pg.c.forEach(([a, b]) => {
            const col = document.createElement('div'); col.className = 'col';
            let sec = null, secOf = null, box = null, boxOf = null;
            for (let i = a; i < b; i++) {
              const A = atoms[i];
              if (A.st !== secOf) {
                sec = A.st.cloneNode(false); secOf = A.st; boxOf = null; col.appendChild(sec);
                const c = A.el.matches('h2.sh') && A.st.querySelector(':scope > .ctl'); if (c) sec.appendChild(c);
              }
              if (!A.box) { sec.appendChild(A.el); boxOf = null; continue; }
              if (A.box !== boxOf) {
                box = A.box.cloneNode(false); boxOf = A.box; sec.appendChild(box);
                const nm = A.i ? null : A.box.querySelector('.sn'); if (nm) box.appendChild(nm);
                const tx0 = A.box.querySelector('.sumtext') || A.box._tx; A.box._tx = tx0;
                const tx1 = tx0.cloneNode(false); if (A.i && tx1.dataset.list) tx1.style.counterReset = 'shc ' + A.i; box.appendChild(tx1);
                const c = A.i ? null : A.box.querySelector('.lctl'); if (c) box.appendChild(c);
              }
              box.querySelector('.sumtext').appendChild(A.el);
            }
            cols.appendChild(col);
          });
          body.appendChild(cols);
        }
        if (pg.shorts) body.appendChild(shorts);
        if (pg.sh) {
          const wr = document.createElement('div'); wr.className = 'shorts'; body.appendChild(wr); let box = null, of = null;
          for (let i = pg.sh[0]; i < pg.sh[1]; i++) {
            const A = shortList[i];
            if (A.bx !== of) {
              of = A.bx; box = of.cloneNode(false); wr.appendChild(box);
              if (!A.i) box.appendChild(of.querySelector('.stl'));
              of._tx = of._tx || of.querySelector('.sumtext');
              const tx = of._tx.cloneNode(false); tx.style.counterReset = 'shc ' + A.n; box.appendChild(tx);
              const c = A.i ? null : of.querySelector('.lctl'); if (c) box.appendChild(c);
            }
            box.querySelector('.sumtext').appendChild(A.el);
          }
        }
        return el;
      });
      return { pages, sig: JSON.stringify(pagesA), flowShort };
    } finally { host.remove(); }
  }

  let PAGESIG = '', repTimer = null;
  function render() {
    const host = $('#wkSheet'), wrap = $('#wkRoot');
    if (!host || !wrap) return;
    clearTimeout(repTimer); repTimer = null;
    const open = MODE === 'open';
    wrap.classList.toggle('mode-open', open);
    wrap.classList.toggle('mode-closed', !open);
    watchFonts();
    const bp = buildPages(MODE, !open);
    PAGESIG = bp.sig; host.replaceChildren(...bp.pages);
    if (S && ACT.kind) {
      const st = ACT.si >= 0 ? S.stages[ACT.si] : null, list = ACT.r && ACT.r !== 'st' ? S[ACT.r] : st && st.lines;
      if ((ACT.kind === 'line' && !(list && list[ACT.li])) || (ACT.kind === 'sum' && !(st && st.sums[ACT.xi])) || (ACT.kind === 'stitle' && !st)) ACT = { kind: '', r: 'st', si: -1, li: -1, xi: -1 };
    }
    ROOT.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === MODE));
    const ls = $('#wkLh'); if (ls) ls.value = (S && S.lh) || '';
    ROOT.querySelectorAll('[data-edit]').forEach(b => b.classList.toggle('dis', open));
    fillNavStages();
    const dn = $('#wkDocName'); if (dn && S) dn.textContent = recordTitle(S);
    const bn = $('#wkBannerName'); if (bn && S) bn.textContent = recordTitle(S);
    const bm = $('#wkBannerMode'); if (bm) bm.textContent = open ? 'מצב: פתוח לתלמיד (לא עורכים כאן)' : 'מצב: סגור, עם תשובות (כאן עורכים)';
    const mb = $('#wkMishnaOn'); if (mb && S) { mb.classList.toggle('dis', !!S.hasMishna); const mr = $('#wkMishnaOff'); if (mr) mr.classList.toggle('dis', !S.hasMishna); }
  }
  /* אחרי הקלדה: אם החלוקה לעמודים השתנתה, מעמדים מחדש ומחזירים את הסמן בדיוק למקומו */
  // גופן שנטען אחרי שהדף כבר עומד משנה את רוחב המילים: מודדים ומעמדים שוב
  let fontsWatched = false;
  function watchFonts() {
    if (fontsWatched || !document.fonts) return; fontsWatched = true;
    document.fonts.addEventListener('loadingdone', () => { if (S && view === 'editor') { PAGESIG = ''; if (MODE === 'open') render(); else schedulePages(); } });
  }
  function schedulePages() { clearTimeout(repTimer); repTimer = setTimeout(repaginate, 700); }
  // תיבת סיכום שנחלקה בין טורים היא סיכום אחד: כל החלקים שלה, לפי הסדר
  function sameFields(el) {
    if (el.dataset.f !== 'sum') return [el];
    const c = ctxOf(el);
    if (el.closest('.shortbox')) return Array.from(ROOT.querySelectorAll(`#wkSheet .shortbox[data-si="${c.si}"][data-xi="${c.xi}"] .sumtext`));
    return Array.from(ROOT.querySelectorAll(`#wkSheet .stage[data-si="${c.si}"] .sumbox[data-xi="${c.xi}"] .sumtext`));
  }
  const sumDivs = parts => { const all = []; parts.forEach(p => Array.from(p.children).forEach(d => all.push(d))); return all; };
  const twins = (f, c) => Array.from(ROOT.querySelectorAll(`#wkSheet [data-f="${f}"]`)).filter(x => { const q = ctxOf(x); return q.si === c.si && q.li === c.li && q.xi === c.xi && q.r === c.r; });
  function caretSave() {
    const s = getSelection(), n = s && s.rangeCount && s.anchorNode, e0 = n && (n.nodeType === 1 ? n : n.parentElement);
    const el = e0 && e0.closest('#wkSheet [data-f]'); if (!el) return null;
    if (!s.isCollapsed) return 'busy';
    const c = ctxOf(el), sum = el.dataset.f === 'sum'; let para = 0, box = el;
    if (sum) { const all = sumDivs(sameFields(el)); box = all.find(d => d.contains(n)); if (!box) return null; para = all.indexOf(box); }
    const rg = document.createRange(); rg.selectNodeContents(box); rg.setEnd(s.anchorNode, s.anchorOffset);
    return { f: el.dataset.f, c, para, off: rg.toString().length, nth: sum ? 0 : twins(el.dataset.f, c).indexOf(el) };
  }
  function caretPut(k) {
    if (!k) return;
    const same = twins(k.f, k.c); let box = same[Math.max(0, k.nth)] || same[0], ed = box; if (!box) return;
    if (k.f === 'sum') { const all = sumDivs(same); box = all[Math.min(k.para, all.length - 1)] || box; ed = box.closest('.sumtext') || box; }
    ed.focus({ preventScroll: true });
    const rg = document.createRange(), tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let left = k.off, done = false, n, last = null;
    while ((n = tw.nextNode())) { last = n; if (left <= n.nodeValue.length) { rg.setStart(n, left); done = true; break; } left -= n.nodeValue.length; }
    if (!done) { if (last) rg.setStart(last, last.nodeValue.length); else rg.setStart(box, 0); }
    rg.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
    const y = rg.getBoundingClientRect(); if (y && y.height && (y.top < 170 || y.bottom > innerHeight - 20)) ed.scrollIntoView({ block: 'center' });
  }
  function repaginate() {
    repTimer = null;
    if (!S || view !== 'editor' || MODE === 'open' || !$('#wkSheet')) return;
    const k = caretSave(); if (k === 'busy') { schedulePages(); return; }   // יש טקסט מסומן: לא נוגעים
    const b = buildPages(MODE, true);
    if (b.sig === PAGESIG) return;
    PAGESIG = b.sig; $('#wkSheet').replaceChildren(...b.pages);
    caretPut(k);
  }

  /* ---------- עריכה ---------- */
  function ctxOf(el) {
    const st = el.closest('.stage'), ln = el.closest('.line'), sb = el.closest('.sumbox, .shortbox'), rg = el.closest('.rgn');
    let si = st ? +st.dataset.si : -1;
    if (si < 0 && sb && sb.dataset.si != null) si = +sb.dataset.si;
    return { si, li: ln ? +ln.dataset.li : -1, xi: sb ? +sb.dataset.xi : -1, r: rg ? rg.dataset.r : (st ? 'st' : '') };
  }
  const lineList = (r, si) => (r && r !== 'st') ? S[r] : S.stages[si].lines;
  const FIELD_COPIES = { chapter: 1, number: 1, title: 1, hw1: 1, hw2: 1 };
  function onInput(e) {
    const el = e.target.closest('[data-f]'); if (!el) return;
    noteTextChange();
    const f = el.dataset.f, c = ctxOf(el);
    if (f === 'number') S.number = numStore(el.textContent);
    else if (f === 'title') S.title = keepEdge(el.textContent);
    else if (f === 'chapter') S.chapter = keepEdge(el.textContent);
    else if (f === 'hw1') S.hw1 = keepEdge(el.textContent);
    else if (f === 'hw2') S.hw2 = keepEdge(el.textContent);
    else if (f === 'range') S.range = keepEdge(el.textContent);
    else if (f === 'mishna') S.mishna = el.innerText.split('\n').map(x => x.trim()).filter(Boolean);
    else if (f === 'stitle') S.stages[c.si].title = keepEdge(el.textContent);
    else if (f === 'line') { const ln = lineList(c.r, c.si)[c.li]; if (ln) setLineFromHtml(ln, el.innerHTML); }
    else if (f === 'cell') { const sm = S.stages[c.si].sums[c.xi], rw = sm && sm.tbl && sm.tbl.rows[+el.dataset.ri], cl = rw && rw.cells[+el.dataset.ci]; if (cl) cl.html = sanitizeSum(el.innerHTML); }
    else if (f === 'sum') S.stages[c.si].sums[c.xi].html = sanitizeSum(sameFields(el).map(x => x.innerHTML).join(''));
    // אותו שדה מופיע גם בכותרת העמוד: מעדכנים את ההעתקים האחרים
    if (FIELD_COPIES[f]) ROOT.querySelectorAll('#wkSheet [data-f="' + f + '"]').forEach(o => {
      if (o === el) return;
      o.textContent = f === 'number' ? topicNum(S.number) : (f === 'hw1' ? S.hw1 : f === 'hw2' ? S.hw2 : f === 'chapter' ? S.chapter : S.title);
    });
    updateRecordName();
    schedulePages();
    scheduleSave();
  }
  function updateRecordName() {
    if (!S) return;
    const dn = $('#wkDocName'); if (dn) dn.textContent = recordTitle(S);
    const bn = $('#wkBannerName'); if (bn) bn.textContent = recordTitle(S);
  }
  function focusLine(si, li, r) {
    const q = (r && r !== 'st') ? `.rgn[data-r="${r}"] .line[data-li="${li}"] .lt` : `.stage[data-si="${si}"] .line[data-li="${li}"] .lt`;
    const el = ROOT.querySelector(q);
    if (el) { el.focus(); const rg = document.createRange(); rg.selectNodeContents(el); rg.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(rg); }
  }
  // מוסיף שורה (או כותרת) לרשימה במקום idx, ומזיז את מקומות הסיכומים בשלב כך שיישארו במקומם היחסי
  function resolveSlots(st) { st.sums.forEach(sm => { if (!isShort(sm)) sm.at = slotOf(st, sm); }); }
  function addLineAt(r, si, idx, ln, skipSum) {
    if (r === 'st') {
      const st = S.stages[si]; resolveSlots(st);
      st.sums.forEach(sm => { if (!isShort(sm) && sm !== skipSum && sm.at >= idx) sm.at++; });
      st.lines.splice(idx, 0, ln);
    } else S[r].splice(idx, 0, ln);
  }
  function removeLineAt(r, si, li) {
    if (r === 'st') {
      const st = S.stages[si]; resolveSlots(st);
      if (st.lines.length > 1) { st.lines.splice(li, 1); st.sums.forEach(sm => { if (!isShort(sm) && sm.at > li) sm.at--; }); }
      else st.lines[0] = { t: '', k: '' };
    } else S[r].splice(li, 1);
  }
  // ביטול/חזרה, יישור וגודל פועלים על האלמנט שבו עומד הסמן
  // Enter או Shift+Enter בשדה של שורה אחת: רווח אחד במקום הסמן, רק אם יש מילה לפניו ואין כבר רווח לידו
  // טקסט מסומן לא נמחק: הסמן מתכנס לסוף הסימון, ורק אז נכנס הרווח
  function spaceAtCaret(el) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const v = el.value; let a = el.selectionStart, b = el.selectionEnd;
      if (a == null) return;
      if (a !== b) { el.setSelectionRange(b, b); a = b; }
      const pv = v.slice(0, a).slice(-1), nx = v.slice(b, b + 1);
      if (!pv || /\s/.test(pv) || (nx && /\s/.test(nx))) return;
      el.focus(); document.execCommand('insertText', false, ' ');
      return;
    }
    const s = getSelection(); if (!s || !s.rangeCount) return;
    if (!s.getRangeAt(0).collapsed) s.collapseToEnd();
    const r = s.getRangeAt(0); if (!el.contains(r.startContainer)) return;
    const pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset);
    const post = document.createRange(); post.selectNodeContents(el); post.setStart(r.endContainer, r.endOffset);
    const pv = pre.toString().slice(-1), nx = post.toString().charAt(0);
    if (!pv || /\s/.test(pv) || (nx && /\s/.test(nx))) return;
    el.focus(); document.execCommand('insertText', false, ' ');
  }
  // כשנכנסים לשדה שורה אחת שמסתיים ברווח: הרווח האחרון מוצג כ-nbsp (לא נכווץ). הנתונים נשארים רווח רגיל
  function edgeSpaceToNbsp(e) {
    const el = e.target.closest && e.target.closest('[data-f="stitle"],[data-f="title"],[data-f="range"],[data-f="chapter"],[data-f="hw1"],[data-f="hw2"]');
    if (!el) return;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let last = null, n;
    while ((n = w.nextNode())) last = n;
    if (last && / $/.test(last.data)) last.data = last.data.slice(0, -1) + '\u00a0';
  }
  /* ---------- מעבר בין שורות, סימון על פני שורות, מחיקה וחיבור שורות (כמו בוורד) ----------
     שדה = שורה, כותרת שלב, סיכום או תא טבלה. כל שדה הוא contenteditable בפני עצמו, ולכן הדפדפן מגביל
     סימון עם עכבר לשדה שבו התחיל. לכן הסימון על פני שדות נקבע כאן בעצמו (setBaseAndExtent). */
  const FIELDS_CSS = '#wkSheet [data-f="line"],#wkSheet [data-f="stitle"],#wkSheet [data-f="sum"],#wkSheet [data-f="cell"]';
  const fieldsAll = () => Array.from(ROOT.querySelectorAll(FIELDS_CSS));
  const fieldOf = n => { const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && el.closest ? el.closest('[data-f="line"],[data-f="stitle"],[data-f="sum"],[data-f="cell"]') : null; };
  const plainOf = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };
  // מספר תווים מתחילת השדה עד הנקודה
  function offIn(el, node, off) { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node, off); return r.toString().length; }
  // HTML של החלק לפני נקודה ואחרי נקודה בתוך שדה (שומר הדגשות)
  function headOf(el, node, off) { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node, off); const d = document.createElement('div'); d.appendChild(r.cloneContents()); return d.innerHTML; }
  function tailOf(el, node, off) { const r = document.createRange(); r.selectNodeContents(el); r.setStart(node, off); const d = document.createElement('div'); d.appendChild(r.cloneContents()); return d.innerHTML; }
  // נקודה (צומת, מיקום) לפי מספר תווים בשדה
  function pointAtOff(el, off) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, left = off, last = null;
    while ((n = w.nextNode())) { last = n; if (left <= n.nodeValue.length) return { node: n, off: left }; left -= n.nodeValue.length; }
    return last ? { node: last, off: last.nodeValue.length } : { node: el, off: 0 };
  }
  function edgePos(el, atEnd) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let first = null, last = null, n;
    while ((n = w.nextNode())) { if (!first) first = n; last = n; }
    if (!first) return { node: el, off: 0 };
    return atEnd ? { node: last, off: last.nodeValue.length } : { node: first, off: 0 };
  }
  function caretRect(node, off) {
    const r = document.createRange(); try { r.setStart(node, off); r.collapse(true); } catch (e) { return null; }
    const rs = r.getClientRects(); if (rs.length) return rs[0];
    const b = r.getBoundingClientRect(); return b.height ? b : null;
  }
  const lineH = el => { const cs = getComputedStyle(el), v = parseFloat(cs.lineHeight); return v > 0 ? v : (parseFloat(cs.fontSize) || 12) * 1.4; };
  // נקודה בשדה t, לפי מיקום אופקי x ושורה חזותית y. אם הנקודה לא בשדה: בתחילתו או בסופו
  function pointIn(t, x, y, atEnd) {
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    if (r && t.contains(r.startContainer)) return { node: r.startContainer, off: r.startOffset };
    return edgePos(t, atEnd);
  }
  function setPt(np, extendFrom) {
    const sel = getSelection();
    if (extendFrom) { sel.setBaseAndExtent(extendFrom.node, extendFrom.off, np.node, np.off); return; }
    const el = fieldOf(np.node);
    if (el) el.focus({ preventScroll: true });
    const r = document.createRange(); r.setStart(np.node, np.off); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }
  // מעבר בין שדות עם מקשי חצים. Shift = הרחבת סימון. מחזיר true אם טיפלנו במקש
  function arrowNav(e) {
    const k = e.key, sel = getSelection();
    if (!sel || !sel.rangeCount) return false;
    const shift = e.shiftKey;
    let fp;
    if (!shift && !sel.isCollapsed) {
      // סימון קיים בלי Shift: החצים מבטלים אותו, ומתחילים מקצה הסימון
      const rg = sel.getRangeAt(0), toEnd = k === 'ArrowDown' || k === 'ArrowRight';
      fp = toEnd ? { node: rg.endContainer, off: rg.endOffset } : { node: rg.startContainer, off: rg.startOffset };
    } else fp = shift ? { node: sel.focusNode, off: sel.focusOffset } : { node: sel.anchorNode, off: sel.anchorOffset };
    const el = fieldOf(fp.node); if (!el) return false;
    const list = fieldsAll(), i = list.indexOf(el); if (i < 0) return false;
    const anchor = shift ? { node: sel.anchorNode, off: sel.anchorOffset } : null;
    const go = (np) => { e.preventDefault(); if (np) setPt(np, anchor); return true; };
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      const dir = k === 'ArrowUp' ? -1 : 1;
      // שורה ארוכה שנשברת על המסך: קודם נעים בתוכה, ורק מהשורה החזותית הראשונה/האחרונה עוברים הלאה
      const cr = caretRect(fp.node, fp.off) || el.getBoundingClientRect(), er = el.getBoundingClientRect(), tol = lineH(el) * 0.6;
      const inside = dir < 0 ? cr.top > er.top + tol : cr.bottom < er.bottom - tol;
      if (inside) {
        if (!shift) return false;   // בלי Shift הדפדפן מזיז בתוך השורה
        // עם Shift הדפדפן לא ממשיך לבד (הסימון מתחיל בשדה אחר), אז מזיזים בתוך השדה כאן
        const cy = (cr.top + cr.bottom) / 2 + dir * lineH(el);
        const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(cr.left, cy) : null;
        if (r && el.contains(r.startContainer)) return go({ node: r.startContainer, off: r.startOffset });
      }
      const t = list[i + dir];
      if (!t) { e.preventDefault(); return true; }
      const tr = t.getBoundingClientRect(), th = lineH(t);
      const y = dir < 0 ? tr.bottom - th / 2 : tr.top + th / 2;
      return go(pointIn(t, cr.left, y, dir < 0));
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      // בסוף שדה (שמאלה) עוברים לתחילת הבא, ובתחילה (ימינה) לסוף הקודם. הטקסט מימין לשמאל
      const off = offIn(el, fp.node, fp.off), len = el.textContent.length;
      if (k === 'ArrowLeft' && off < len) return shift ? go(pointAtOff(el, off + 1)) : false;
      if (k === 'ArrowRight' && off > 0) return shift ? go(pointAtOff(el, off - 1)) : false;
      const t = list[i + (k === 'ArrowLeft' ? 1 : -1)];
      if (!t) { e.preventDefault(); return true; }
      return go(edgePos(t, k === 'ArrowRight'));
    }
    return false;
  }
  // סימון שחוצה שדות: מחזיר את הטווח, או null אם הסימון בתוך שדה אחד (אז הדפדפן מטפל בו)
  function multiRange() {
    const sel = getSelection(); if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const rg = sel.getRangeAt(0), a = fieldOf(rg.startContainer), b = fieldOf(rg.endContainer);
    return (a && b && a !== b) ? rg : null;
  }
  function rangeText(rg) {
    const list = fieldsAll(), a = fieldOf(rg.startContainer), b = fieldOf(rg.endContainer);
    const out = [];
    for (let i = list.indexOf(a); i >= 0 && i <= list.indexOf(b); i++) {
      const f = list[i], kind = f.dataset.f;
      if (kind !== 'line' && kind !== 'sum') continue;
      const r = clipRange(f, rg);
      if (kind === 'line') { out.push(r.toString()); continue; }
      Array.from(f.children).forEach(d => {
        if (!r.intersectsNode(d)) return;
        const q = r.cloneRange(), all = document.createRange(); all.selectNodeContents(d);
        if (q.compareBoundaryPoints(Range.START_TO_START, all) < 0) q.setStart(all.startContainer, all.startOffset);
        if (q.compareBoundaryPoints(Range.END_TO_END, all) > 0) q.setEnd(all.endContainer, all.endOffset);
        if (q.toString()) out.push(q.toString());
      });
    }
    return out.join('\n');
  }
  // מיקום שורה לפי מקום בתוך הרשימה: הסמן נכנס לשורה ולמספר התווים בה
  function placeAt(r, si, li, off) {
    const f = ROOT.querySelector(r && r !== 'st' ? `.rgn[data-r="${r}"] .line[data-li="${li}"] .lt` : `.stage[data-si="${si}"] .line[data-li="${li}"] .lt`);
    if (!f) return;
    f.focus({ preventScroll: true });
    const p = pointAtOff(f, off), rg = document.createRange(); rg.setStart(p.node, p.off); rg.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
    f.scrollIntoView({ block: 'nearest' });
  }
  // מוחק שורות מרשימה (לפי אובייקטים). בשלב נשארת לפחות שורה אחת, ומקומות הסיכומים זזים כמו בהסרת שורה
  function dropLines(r, si, objs) {
    const list = lineList(r, si), st = r === 'st' ? S.stages[si] : null;
    if (st) {
      resolveSlots(st);
      // שתי תיבות סיכום שנפגשות באותו מקום מוצגות לפי סדרן ברשימה: מסדרים אותה קודם לפי הסדר שעל המסך
      const key = sm => isShort(sm) ? Infinity : sm.at;
      st.sums.sort((a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)));
    }
    objs.map(o => list.indexOf(o)).filter(i => i >= 0).sort((a, b) => b - a).forEach(i => {
      list.splice(i, 1);
      if (st) st.sums.forEach(sm => { if (!isShort(sm) && sm.at > i) sm.at--; });
    });
    if (st && !list.length) list.push({ t: '', k: '' });
  }
  // החלק המסומן בתוך שדה אחד
  function clipRange(f, rg) {
    const a = f.contains(rg.startContainer) ? { node: rg.startContainer, off: rg.startOffset } : edgePos(f, false);
    const b = f.contains(rg.endContainer) ? { node: rg.endContainer, off: rg.endOffset } : edgePos(f, true);
    const r = document.createRange(); r.setStart(a.node, a.off); r.setEnd(b.node, b.off);
    return r;
  }
  // שורות מאותו קטע רצוף: אותו אזור ושלב, ובלי תיבת סיכום ביניהן
  function runKey(r, si, li) {
    if (r !== 'st') return r;
    const st = S.stages[si];
    return 'st|' + si + '|' + st.sums.filter(sm => !isShort(sm) && slotOf(st, sm) <= li).length;
  }
  const sameKind = (a, b) => !!a.hd === !!b.hd && !!a.free === !!b.free && (a.sz || 0) === (b.sz || 0) && (a.al || '') === (b.al || '');
  // מחיקת סימון שחוצה שדות: נמחק רק מה שסומן.
  // שורה שסומנה כולה נעלמת. שארית של שורה נשארת עם האות והתכונות שלה. שתי שאריות מתחברות רק כשהן מאותו סוג
  // ובלי סיכום, כותרת שלב או אזור ביניהן. תיבת סיכום נמחקת רק כשכל התוכן שלה סומן. כותרת שלב ותא בטבלה לא נמחקים.
  // ins: אות שהוקלדה על הסימון. keep: להשאיר את מקום ההחלפה גם כשהוא ריק (לפני הדבקה). מחזיר true אם טופל
  function applyDelete(rg, ins, keep) {
    ins = ins || '';
    const typing = !!ins || !!keep, insH = ins ? esc(ins) : '';
    const list = fieldsAll(), sf = fieldOf(rg.startContainer), ef = fieldOf(rg.endContainer);
    const si = list.indexOf(sf), ei = list.indexOf(ef);
    if (si < 0 || ei < 0 || si === ei) return false;
    const from = { node: rg.startContainer, off: rg.startOffset };
    const items = list.slice(si, ei + 1).filter(f => f.dataset.f === 'line' || f.dataset.f === 'sum').map(f => {
      const r = clipRange(f, rg), c = ctxOf(f), x = { f, r, c, sel: r.toString().length, line: f.dataset.f === 'line' };
      if (x.line) {
        x.obj = lineList(c.r, c.si)[c.li];
        x.head = f.contains(rg.startContainer) ? headOf(f, rg.startContainer, rg.startOffset) : '';
        x.tail = f.contains(rg.endContainer) ? tailOf(f, rg.endContainer, rg.endOffset) : '';
        x.full = !clean(plainOf(x.head + x.tail));
        x.run = runKey(c.r, c.si, c.li);
      }
      return x;
    });
    const lines = items.filter(x => x.line), sums = items.filter(x => !x.line);
    const A = lines[0], B = lines.length > 1 ? lines[lines.length - 1] : null;
    let target = typing ? (items.find(x => x.f === sf) || A || sums[0] || null) : null;
    const merge = !!B && A.f === sf && B.f === ef && !!clean(plainOf(A.head)) && !!clean(plainOf(B.tail)) && A.run === B.run && sameKind(A.obj, B.obj);
    // הקלדה על סימון שהשורה הראשונה בו נבחרה כולה: האות נכנסת לשארית של השורה האחרונה
    if (ins && !keep && target && target === A && A.full && B && B.f === ef && clean(plainOf(B.tail)) && B.run === A.run) target = B;
    const edits = [], drops = [];
    lines.forEach(x => {
      if (merge && x === A) edits.push({ x, html: A.head + insH + B.tail });
      else if (merge && x === B) drops.push(x);
      else if (x === target) edits.push({ x, html: x.head + insH + x.tail });
      else if (x.full && !(x.f === ef && !x.sel)) drops.push(x);
      else if (x.sel) edits.push({ x, html: x.head + x.tail });
    });
    const touched = sums.filter(x => x.sel || x === target);
    if (!edits.length && !drops.length && !touched.length) return true;
    // מקום הסמן בתיבת סיכום, לפני שהתוכן משתנה
    let sumCaret = null;
    if (target && !target.line) {
      const divs = sumDivs(sameFields(target.f)), node = target.r.startContainer;
      const para = divs.findIndex(d => d.contains(node));
      sumCaret = { x: target, para: Math.max(0, para), off: (para < 0 ? 0 : offIn(divs[para], node, target.r.startOffset)) + ins.length };
    }
    beforeStructural();
    const boxes = new Map();
    touched.forEach(x => {
      const node = x.r.startContainer, off = x.r.startOffset;
      x.r.deleteContents();
      if (x === target && ins) {
        if (node.nodeType === 3) node.insertData(Math.min(off, node.length), ins);
        else x.r.insertNode(document.createTextNode(ins));
      }
      const key = x.c.si + '|' + x.c.xi;
      if (!boxes.has(key)) boxes.set(key, { x, keep: false });
      if (x === target) boxes.get(key).keep = true;
    });
    const gone = [];
    boxes.forEach(b => {
      const parts = sameFields(b.x.f), sm = S.stages[b.x.c.si].sums[b.x.c.xi];
      if (!b.keep && !clean(parts.map(p => p.textContent).join(''))) gone.push({ si: b.x.c.si, xi: b.x.c.xi });
      else sm.html = sanitizeSum(parts.map(p => p.innerHTML).join(''));
    });
    const caretSum = sumCaret && S.stages[sumCaret.x.c.si].sums[sumCaret.x.c.xi];
    gone.sort((a, b) => b.xi - a.xi).forEach(g => S.stages[g.si].sums.splice(g.xi, 1));   // לפני הסרת השורות, שמסדרת את הסיכומים
    edits.forEach(e => setLineFromHtml(e.x.obj, e.html));
    if (merge && !A.obj.k && B.obj.k) { A.obj.k = B.obj.k; if (B.obj.g) A.obj.g = true; else delete A.obj.g; }
    const groups = new Map();
    drops.forEach(x => { const key = x.c.r + '|' + x.c.si; if (!groups.has(key)) groups.set(key, { r: x.c.r, si: x.c.si, objs: [] }); groups.get(key).objs.push(x.obj); });
    groups.forEach(g => dropLines(g.r, g.si, g.objs));
    render(); scheduleSave();
    // הסמן: במקום ההחלפה, ואם אין: בשארית הראשונה, ואם גם היא אין: במקום השורה הראשונה שנמחקה
    if (sumCaret) {
      const c = sumCaret.x.c, xi = S.stages[c.si].sums.indexOf(caretSum);
      caretPut({ f: 'sum', c: { si: c.si, li: -1, xi, r: c.r }, para: sumCaret.para, off: sumCaret.off, nth: 0 });
      return true;
    }
    const headLen = x => plainOf(x.head).replace(/\s+/g, ' ').replace(/^ /, '').length;
    const alive = x => !!x && lineList(x.c.r, x.c.si).indexOf(x.obj) >= 0;
    const at = target && alive(target) ? target : (alive(A) ? A : (alive(B) ? B : null));
    if (at) placeAt(at.c.r, at.c.si, lineList(at.c.r, at.c.si).indexOf(at.obj), headLen(at) + (at === target || (merge && at === A) ? ins.length : 0));
    else if (A) placeAt(A.c.r, A.c.si, Math.max(0, Math.min(A.c.li, lineList(A.c.r, A.c.si).length - 1)), 0);
    return true;
  }
  // חיבור שתי שורות צמודות באותו שלב. מחזיר true אם טופל
  function joinLines(first, second) {
    const f = first.obj, s = second.obj;
    if (!!f.hd !== !!s.hd || !!f.free !== !!s.free || (f.sz || 0) !== (s.sz || 0) || (f.al || '') !== (s.al || '')) {
      toast('לא חיברתי: השורות מסוגים או בעיצוב שונה (כותרת, שורה חופשית, גודל או יישור). אפשר לחבר רק שורות שוות.', 7000); return true;
    }
    if (first.r === 'st') {
      const st = S.stages[first.si]; resolveSlots(st);
      if (st.sums.some(sm => !isShort(sm) && slotOf(st, sm) === second.li)) {
        toast('לא חיברתי: בין השורות יש סיכום או טבלה, ואחרי החיבור הוא היה זז.', 7000); return true;
      }
    }
    beforeStructural();
    const ft = f.t || '', st2 = s.t || '';
    const space = !!ft && !!st2 && !/\s$/.test(ft) && !/^\s/.test(st2);
    const html = lineInner(f) + (space ? ' ' : '') + lineInner(s);
    const off = ft.length + (space ? 1 : 0);
    setLineFromHtml(f, html);
    if (!f.k && s.k) { f.k = s.k; if (s.g) f.g = true; else delete f.g; }
    dropLines(second.r, second.si, [s]);
    render(); scheduleSave();
    placeAt(first.r, first.si, lineList(first.r, first.si).indexOf(f), off);
    return true;
  }
  // Backspace בתחילת שורה / Delete בסופה: חיבור לשורה הסמוכה באותו שלב
  function joinKey(e, el, rg) {
    const back = e.key === 'Backspace', off = offIn(el, rg.startContainer, rg.startOffset), len = el.textContent.length;
    if (back && !len) return false;          // שורה ריקה: ההתנהגות הקיימת (מחיקת השורה) נשארת
    if (back ? off !== 0 : off !== len) return false;
    const list = fieldsAll(), i = list.indexOf(el), nb = list[back ? i - 1 : i + 1];
    e.preventDefault();
    if (!nb || nb.dataset.f !== 'line') return true;   // בלי חיבור בין שלבים או לכותרת
    const cn = ctxOf(nb), cl = ctxOf(el);
    if (cn.r !== cl.r || cn.si !== cl.si) return true;
    const mk = (f) => { const c = ctxOf(f); return { r: c.r, si: c.si, li: c.li, obj: lineList(c.r, c.si)[c.li] }; };
    return back ? joinLines(mk(nb), mk(el)) : joinLines(mk(el), mk(nb));
  }
  // כל המקלדת של השורות. מחזיר true אם המקש טופל
  // ---------- מקשי מילה וניווט מהיר כמו בוורד: Ctrl+בית/סוף, Ctrl+חצים, Ctrl+Backspace/Delete, PageUp/PageDown ----------
  function scrollerOf(el) {
    for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight) return n;
    }
    return null;
  }
  function wordKeys(e) {
    const k = e.key, sel = getSelection();
    if (!sel || !sel.rangeCount || e.altKey || e.metaKey) return false;
    if (!e.ctrlKey && k !== 'PageUp' && k !== 'PageDown') return false;
    const shift = e.shiftKey, anchor = { node: sel.anchorNode, off: sel.anchorOffset };
    const list = fieldsAll(), fe = fieldOf(sel.focusNode);
    if (!fe || !list.length) return false;
    const ext = (np) => (shift ? setPt(np, anchor) : setPt(np));
    // Ctrl+Home / Ctrl+End: תחילת הדף וסופו
    if ((k === 'Home' || k === 'End') && e.ctrlKey) {
      e.preventDefault();
      ext(edgePos(k === 'Home' ? list[0] : list[list.length - 1], k === 'End'));
      return true;
    }
    // Ctrl+חץ שמאלה/ימינה: מילה אחר מילה, גם מעבר לתחילת או לסוף השדה (לשדה הבא/הקודם)
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && e.ctrlKey) {
      e.preventDefault();
      const fwd = k === 'ArrowLeft';   // בעברית: שמאל = קדימה בטקסט (כמו החצים הרגילים)
      const before = { node: sel.focusNode, off: sel.focusOffset };
      sel.modify(shift ? 'extend' : 'move', fwd ? 'forward' : 'backward', 'word');
      const moved = sel.focusNode !== before.node || sel.focusOffset !== before.off;
      if (moved && fieldOf(sel.focusNode) === fe) return true;
      if (fieldOf(sel.focusNode) !== fe) return true;
      const i = list.indexOf(fe), nx = list[fwd ? i + 1 : i - 1];
      if (!nx) return true;
      ext(edgePos(nx, !fwd));
      return true;
    }
    // Ctrl+Backspace / Ctrl+Delete: מוחק מילה. בתחילת שורה או בסופה: חיבור שורות כמו ב-Backspace/Delete רגילים
    if ((k === 'Backspace' || k === 'Delete') && e.ctrlKey) {
      const multi = multiRange();
      if (multi) { e.preventDefault(); applyDelete(multi, ''); return true; }
      if (!sel.isCollapsed) return false;
      const back = k === 'Backspace', rg = sel.getRangeAt(0), el = fieldOf(rg.startContainer);
      if (!el) return false;
      const len = el.textContent.length, off = offIn(el, rg.startContainer, rg.startOffset);
      if (el.dataset.f === 'line' && len && (back ? off === 0 : off === len)) return joinKey(e, el, rg);
      if (!len) return false;
      e.preventDefault();
      sel.modify('extend', back ? 'backward' : 'forward', 'word');
      if (!sel.isCollapsed) document.execCommand('delete');
      return true;
    }
    // PageUp / PageDown: גוללים מסך והסמן נשאר נראה באותו מקום יחסית למסך
    if (k === 'PageUp' || k === 'PageDown') {
      e.preventDefault();
      const sign = k === 'PageDown' ? 1 : -1;
      const sc = scrollerOf(fe), vh = sc ? sc.clientHeight : window.innerHeight;
      const step = Math.round(vh * 0.85), cr = caretRect(sel.focusNode, sel.focusOffset);
      const x = cr ? cr.left : fe.getBoundingClientRect().left;
      const y0 = cr ? cr.top : fe.getBoundingClientRect().top;
      const top = sc ? sc.getBoundingClientRect().top : 0, bottom = sc ? sc.getBoundingClientRect().bottom : window.innerHeight;
      if (sc) sc.scrollTop += sign * step; else window.scrollBy(0, sign * step);
      // אחרי הגלילה התוכן שהיה בגובה y0 + שלב נמצא עכשיו באותו גובה על המסך: הסמן נשאר באותו גובה
      const y = Math.min(bottom - 6, Math.max(top + 6, y0));
      const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
      if (r && fieldOf(r.startContainer)) ext({ node: r.startContainer, off: r.startOffset });
      return true;
    }
    return false;
  }
  function lineKeys(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return false;
    const k = e.key, sel = getSelection();
    if (!sel || !sel.rangeCount) return false;
    const multi = multiRange();
    if (multi) {
      if (k === 'Delete' || k === 'Backspace' || k === 'Enter' || (k.length === 1)) {
        e.preventDefault();
        applyDelete(multi, k.length === 1 ? k : '');
        return true;
      }
    }
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') return arrowNav(e);
    // Shift+Home/End בסימון שחוצה שדות: עד תחילת או סוף השדה שבו הסמן (הדפדפן היה מזיז את שדה ההתחלה)
    if ((k === 'Home' || k === 'End') && e.shiftKey && !sel.isCollapsed) {
      const fe = fieldOf(sel.focusNode), ae = fieldOf(sel.anchorNode);
      if (fe && ae && fe !== ae) {
        e.preventDefault();
        setPt(pointAtOff(fe, k === 'Home' ? 0 : fe.textContent.length), { node: sel.anchorNode, off: sel.anchorOffset });
        return true;
      }
    }
    if ((k === 'Backspace' || k === 'Delete') && sel.isCollapsed) {
      const rg = sel.getRangeAt(0), el = fieldOf(rg.startContainer);
      if (el && el.dataset.f === 'line') return joinKey(e, el, rg);
    }
    return false;
  }
  // עכבר: גרירה או Shift+קליק שחוצים שדות. הדפדפן מגביל סימון לשדה אחד, אז הסימון נקבע כאן
  let SEL_DRAG = null;
  function selMouseDown(e) {
    if (MODE === 'open' || e.button !== 0) return;
    const f = fieldOf(e.target); if (!f) return;
    const sel = getSelection();
    if (e.shiftKey) {
      if (!sel || !sel.rangeCount || !sel.anchorNode) return;
      const np = pointIn(f, e.clientX, e.clientY, false);
      e.preventDefault();
      sel.setBaseAndExtent(sel.anchorNode, sel.anchorOffset, np.node, np.off);
      return;
    }
    SEL_DRAG = { f, pt: pointIn(f, e.clientX, e.clientY, false) };
  }
  function selMouseMove(e) {
    if (!SEL_DRAG || !(e.buttons & 1)) return;
    const f = fieldOf(e.target);
    if (!f) return;
    const r = f.getBoundingClientRect();
    const np = pointIn(f, e.clientX, e.clientY, e.clientY > r.top + r.height / 2);
    const anchor = SEL_DRAG.pt, apply = () => { if (SEL_DRAG) getSelection().setBaseAndExtent(anchor.node, anchor.off, np.node, np.off); };
    // הדפדפן מסיים את הגרירה שלו אחרי האירוע ומצמצם את הסימון לשדה ההתחלה: מחילים שוב אחריו
    apply(); setTimeout(apply, 0);
  }
  // העתקה וגזירה של סימון שחוצה שורות: הטקסט בלי כותרות עמודים, שורה לכל שורה
  let LAST_COPY = null, RICH = null;   // RICH: העיצוב של מה שהועתק מהדף (הלוח עצמו מקבל טקסט רגיל)
  const normClip = t => String(t).replace(/\u00a0/g, ' ').replace(/\r/g, '');
  // ה-HTML של התחום כולל העוטפים שלו (מודגש, קו תחתון וכו'), אחרי ניקוי
  function richHtml(r, f) {
    const w = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n, out = '';
    while ((n = w.nextNode())) {
      if (!r.intersectsNode(n)) continue;
      let x = esc(n.nodeValue.slice(n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : n.length));
      if (!x) continue;
      for (let p = n.parentElement; p && p !== f && !/^(DIV|P)$/.test(p.tagName); p = p.parentElement) { const c = p.cloneNode(false); c.innerHTML = x; x = c.outerHTML; }
      out += x;
    }
    return runsHtml(inlineRuns(out));
  }
  function keepRich(text, parts) {
    const same = normClip(parts.map(h => inlineRuns(h).map(r => r.t).join('')).join('\n')) === normClip(text);
    RICH = same && parts.some(h => /<(b|i|u|span)\b/.test(h)) ? { text: normClip(text), parts } : null;
  }
  function keepSpaces(html) {
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const w = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT), list = []; let n;
    while ((n = w.nextNode())) list.push(n);
    if (list.length) {
      list.forEach(x => { x.nodeValue = x.nodeValue.replace(/ {2}/g, ' \u00a0'); });
      list[0].nodeValue = list[0].nodeValue.replace(/^ /, '\u00a0');
      list[list.length - 1].nodeValue = list[list.length - 1].nodeValue.replace(/ $/, '\u00a0');
    }
    return tpl.innerHTML;
  }
  const richFor = txt => RICH && RICH.text === normClip(txt) ? RICH.parts : null;
  function onCopyCut(e, cut) {
    if (MODE === 'open') return;
    const rg = multiRange();
    if (!rg) {
      // סימון בתוך שדה אחד: הדפדפן מעתיק כרגיל, ואנחנו זוכרים רק את העיצוב
      RICH = null;
      const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
      const r = s.getRangeAt(0), f = fieldOf(r.startContainer);
      if (f && f.contains(r.endContainer) && /^(line|sum|cell)$/.test(f.dataset.f)) keepRich(s.toString(), [richHtml(r, f)]);
      return;
    }
    e.preventDefault();
    const t = rangeText(rg);
    if (e.clipboardData) e.clipboardData.setData('text/plain', t);
    LAST_COPY = t;   // מה שהועתק מהדף: בהדבקה כזו כל שורה נכנסת כשורה נפרדת
    keepRich(t, lineRangesIn(rg).map(x => richHtml(x.r, x.f)));
    if (cut) applyDelete(rg);
  }
  function onKeyDown(e) {
    if (MODE === 'open') return;
    if (wordKeys(e)) return;
    if (lineKeys(e)) return;
    const sx = e.target.closest('.sumbox .sumtext, .shortbox .sumtext');
    if (sx && (e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey) {
      // מחיקה בגבול שבין שני חלקים של אותה תיבת סיכום מחברת את שתי הפסקאות
      const k = caretSave(), ps = sameFields(sx), pi = ps.indexOf(sx);
      if (k && k !== 'busy' && ps.length > 1) {
        const all = sumDivs(ps), cur = all[k.para], back = e.key === 'Backspace';
        const edge = back ? (pi > 0 && cur === sx.firstElementChild && k.off === 0) : (pi < ps.length - 1 && cur === sx.lastElementChild && k.off >= cur.textContent.length);
        if (edge) {
          e.preventDefault(); beforeStructural();
          const a = back ? k.para - 1 : k.para, off = all[a].textContent.length;
          const paras = all.map(d => d.outerHTML), A = all[a].cloneNode(true); A.innerHTML += all[a + 1].innerHTML;
          paras.splice(a, 2, A.outerHTML);
          const c = ctxOf(sx); S.stages[c.si].sums[c.xi].html = sanitizeSum(paras.join(''));
          render(); caretPut(Object.assign(k, { para: a, off })); scheduleSave(); return;
        }
      }
    }
    const el = e.target.closest('[data-f="line"]');
    if (el && !e.ctrlKey && !e.metaKey) {
      const c = ctxOf(el);
      const list = lineList(c.r, c.si), cur = list[c.li];
      if (e.key === 'Enter' && cur) {
        // כמו בוורד: Enter מפצל את השורה במקום הסמן. בתחילת שורה מלאה: שורה ריקה נוספת מעליה.
        e.preventDefault(); beforeStructural();
        const hadText = !!clean(el.textContent);
        const sel = getSelection();
        let headH = el.innerHTML, tailH = '';
        if (sel && sel.rangeCount && el.contains(sel.anchorNode)) {
          const rg = sel.getRangeAt(0);
          const tail = document.createRange(); tail.selectNodeContents(el); tail.setStart(rg.endContainer, rg.endOffset);
          const dv = document.createElement('div'); dv.appendChild(tail.cloneContents()); tailH = dv.innerHTML;
          tail.deleteContents(); headH = el.innerHTML;
        }
        const nl = { t: '', k: '' };
        if (cur.hd) nl.hd = true;
        if (cur.free) nl.free = true;
        if (cur.sz) nl.sz = cur.sz;
        if (cur.al) nl.al = cur.al;
        if (hadText && !clean(headH.replace(/<[^>]*>/g, ''))) {
          // הסמן בתחילת שורה מלאה: שורה ריקה נכנסת מעליה, והסמן נשאר בשורה המקורית
          addLineAt(c.r, c.si, c.li, nl);
          render(); focusLine(c.si, c.li + 1, c.r); scheduleSave(); return;
        }
        setLineFromHtml(cur, headH); setLineFromHtml(nl, tailH);
        addLineAt(c.r, c.si, c.li + 1, nl);
        render(); focusLine(c.si, c.li + 1, c.r); scheduleSave();
      } else if (e.key === 'Backspace' && el.textContent === '' && (c.r !== 'st' || S.stages[c.si].lines.length > 1)) {
        e.preventDefault(); beforeStructural();
        removeLineAt(c.r, c.si, c.li);
        render(); if (list.length) focusLine(c.si, Math.max(0, c.li - 1), c.r); scheduleSave();
      }
    }
    const nEl = e.target.closest && e.target.closest('[data-f="number"]');
    if (nEl && e.key === 'Enter') { e.preventDefault(); applyNumberField(nEl); nEl.blur(); return; }
    const single = e.target.closest && e.target.closest('[data-f="stitle"],[data-f="title"],[data-f="range"],[data-f="chapter"],[data-f="hw1"],[data-f="hw2"]');
    if (single && e.key === 'Enter') { e.preventDefault(); spaceAtCaret(single); }
  }
  function onPaste(e) {
    if (MODE === 'open') return;
    let el = e.target.closest('[contenteditable]'); if (!el) return;
    e.preventDefault();
    const txt = (e.clipboardData || window.clipboardData).getData('text/plain');
    // סימון שחוצה שורות: נמחק ומוחלף בהדבקה, בצעד ביטול אחד
    const multi = multiRange();
    if (!multi) { pasteInto(el, txt); return; }
    if (!txt) return;
    oneStep(() => {
      applyDelete(multi, '', true);
      const s = getSelection(); if (!s.rangeCount) return;
      if (!s.isCollapsed) s.collapseToStart();   // לא היה מה למחוק (כותרות בלבד): מדביקים בתחילת הסימון
      el = fieldOf(s.anchorNode); if (el) pasteInto(el, txt);
    });
  }
  function pasteInto(el, txt) {
    // כמה שורות: שהועתקו מהדף (אותו טקסט שהעתקנו) נכנסות כשורות נפרדות, גם בשורה רגילה.
    // ממקור חיצוני נשארת ההתנהגות הקודמת: רק בשורה חופשית נפרדות, ובשאר שורות הן מתמזגות לשורה אחת
    if (/\n/.test(txt.trim()) && el.dataset.f === 'line') {
      const c = ctxOf(el), cur = lineList(c.r, c.si)[c.li], sel = getSelection();
      const fromPage = LAST_COPY !== null && normClip(txt) === normClip(LAST_COPY);
      if (cur && sel.rangeCount && el.contains(sel.anchorNode) && (fromPage || cur.free)) { pasteLines(el, c, cur, txt, fromPage ? richFor(txt) : null); return; }
    }
    const rich = richFor(txt);
    if (rich && rich.length === 1 && /^(line|sum|cell)$/.test(el.dataset.f)) { document.execCommand('insertHTML', false, keepSpaces(rich[0])); return; }
    const single = el.closest('[data-f="line"],[data-f="stitle"],[data-f="number"],[data-f="title"],[data-f="range"],[data-f="chapter"],[data-f="hw1"],[data-f="hw2"]');
    document.execCommand('insertText', false, single ? txt.replace(/\s*\n\s*/g, ' ') : txt);
    // הדבקה בשדה המספר: מפרקים מיד ("נושא ה - ..." נכנס למספר ולשם), כי ההדבקה היא הקלט המלא
    if (el.dataset.f === 'number') setTimeout(() => applyNumberField(el), 0);
  }
  function pasteLines(el, c, cur, txt, rich) {
    const all = txt.split(/\r?\n/), parts = all.filter(x => x.trim());
    const fmt = rich && rich.length === all.length ? rich.filter((h, i) => all[i].trim()) : null;
    beforeStructural();
    const rg = getSelection().getRangeAt(0);
    rg.deleteContents();
    const tail = document.createRange(); tail.selectNodeContents(el); tail.setStart(rg.endContainer, rg.endOffset);
    const dv = document.createElement('div'); dv.appendChild(tail.extractContents());
    const tailH = dv.innerHTML;
    setLineFromHtml(cur, el.innerHTML + (fmt ? fmt[0] : esc(parts[0])));
    parts.slice(1).forEach((p, i) => {
      const nl = cur.free ? { t: '', k: '', free: true } : { t: '', k: '' };
      if (cur.sz) nl.sz = cur.sz;
      if (cur.al) nl.al = cur.al;
      setLineFromHtml(nl, (fmt ? fmt[i + 1] : esc(clean(p))) + (i === parts.length - 2 ? tailH : ''));
      addLineAt(c.r, c.si, c.li + 1 + i, nl);
    });
    render(); focusLine(c.si, c.li + parts.length - 1, c.r); scheduleSave();
  }
  function onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || MODE === 'open') return;
    const act = b.dataset.act; const c = ctxOf(b);
    if (act === 'mrz') return;
    if (act !== 'sq' && staleStop()) return;
    const st = S.stages[c.si];
    if (act !== 'delstage') beforeStructural();   // מחיקת שלב נרשמת רק אחרי אישור
    if (act === 'sq') {
      const ln = st.lines[c.li];
      if (ln.g) { delete ln.g; b.classList.remove('sug'); scheduleSave(); return; }   // לחיצה ראשונה מאשרת את ההצעה
      ln.k = LETTERS[(LETTERS.indexOf(ln.k) + 1) % LETTERS.length];
      b.textContent = ln.k; scheduleSave(); return;
    }
    if (act === 'delline') removeLineAt(c.r, c.si, c.li);
    else if (act === 'addline') { resolveSlots(st); const idx = st.lines.length; st.lines.push({ t: '', k: '' }); render(); focusLine(c.si, idx, 'st'); scheduleSave(); return; }
    else if (act === 'addsum') st.sums.push(newSum(st, 'sum'));
    else if (act === 'delsum') st.sums.splice(c.xi, 1);
    else if (act === 'addstage') S.stages.splice(c.si + 1, 0, newStage());
    else if (act === 'delstage') { if (S.stages.length > 1 && confirm('למחוק את כל השלב?')) { beforeStructural(); S.stages.splice(c.si, 1); } else return; }
    else if (act === 'up' && c.si > 0) { [S.stages[c.si - 1], S.stages[c.si]] = [S.stages[c.si], S.stages[c.si - 1]]; }
    else if (act === 'down' && c.si < S.stages.length - 1) { [S.stages[c.si + 1], S.stages[c.si]] = [S.stages[c.si], S.stages[c.si + 1]]; }
    render(); scheduleSave();
  }

  /* ---------- עבודה על המבנה: חלוקה, איחוד והזזה. כל פעולה היא צעד ביטול אחד ---------- */
  const DEF_STAGE = 'כותרת השלב';
  const noPlace = () => ({ kind: '', r: 'st', si: -1, li: -1, xi: -1 });
  // פעולות המבנה פועלות רק על המקום שבו הסמן נמצא עכשיו בדף, ולא על מקום שנזכר מלפני שינוי
  function syncAct() {
    ACT = noPlace();
    const s = getSelection(), n = s && s.rangeCount && s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement), sheet = $('#wkSheet');
    if (!el || !sheet || !sheet.contains(el)) return;
    const c = ctxOf(el), st = c.si >= 0 ? S.stages[c.si] : null;
    let kind = '';
    if (el.closest('.line')) { const list = c.r && c.r !== 'st' ? S[c.r] : st && st.lines; if (list && list[c.li]) kind = 'line'; }
    else if (el.closest('.sumbox, .shortbox')) { if (st && st.sums[c.xi]) kind = 'sum'; }
    else if (el.closest('h2.sh')) { if (st) kind = 'stitle'; }
    if (kind) ACT = { kind, r: c.r, si: c.si, li: c.li, xi: c.xi };
  }
  const hasStage = () => ACT.si >= 0 && ACT.si < S.stages.length;
  // אחרי פעולה: מציירים, שומרים, ומחזירים את הסמן למקום החדש
  function afterMove(c) {
    render(); scheduleSave();
    ACT = c;
    restoreCaret({ k: c.kind, r: c.r, si: c.si, li: c.li, xi: c.xi });
  }
  // מהשורה של הסמן והלאה נפתח שלב חדש
  function splitStage() {
    if (!needEdit()) return;
    syncAct();
    const A = ACT;
    if (!hasStage() || (A.kind !== 'line' && A.kind !== 'sum') || (A.kind === 'line' && A.r !== 'st')) { toast('לוחצים בתוך השורה שממנה יתחיל השלב החדש.'); return; }
    const si = A.si, st = S.stages[si];
    let cut = A.li;
    if (A.kind === 'sum') { const sm = st.sums[A.xi]; cut = sm && !isShort(sm) ? slotOf(st, sm) : -1; }
    if (cut <= 0 || cut >= st.lines.length) { toast('אין מה לחלק כאן: עומדים בשורה שאינה הראשונה בשלב.', 4000); return; }
    beforeStructural(); resolveSlots(st);
    const nx = { title: DEF_STAGE, lines: st.lines.splice(cut), sums: st.sums.filter(sm => !isShort(sm) && sm.at > cut) };
    st.sums = st.sums.filter(sm => nx.sums.indexOf(sm) < 0);
    nx.sums.forEach(sm => { sm.at -= cut; });
    S.stages.splice(si + 1, 0, nx);
    afterMove({ kind: 'line', r: 'st', si: si + 1, li: 0, xi: -1 });
  }
  // השלב הבא מצטרף לשלב שבו הסמן. הכותרת שלו נשמרת כשורת כותרת
  function mergeStage() {
    if (!needEdit()) return;
    syncAct();
    if (!hasStage() || ACT.si >= S.stages.length - 1) { toast('לוחצים בתוך שלב שיש אחריו עוד שלב.'); return; }
    const si = ACT.si, st = S.stages[si], nx = S.stages[si + 1];
    beforeStructural(); resolveSlots(st); resolveSlots(nx);
    if (clean(nx.title || '') && clean(nx.title) !== DEF_STAGE) {
      const hd = { t: nx.title, k: '', hd: true };
      if (nx.tsz) hd.sz = nx.tsz;
      if (nx.tal) hd.al = nx.tal;
      st.lines.push(hd);
    }
    const off = st.lines.length;
    nx.sums.forEach(sm => { if (!isShort(sm)) sm.at += off; });
    st.lines.push(...nx.lines); st.sums.push(...nx.sums);
    S.stages.splice(si + 1, 1);
    render(); scheduleSave();
  }
  function moveStage(dir) {
    if (!needEdit()) return;
    syncAct();
    if (!hasStage()) { toast('לוחצים בתוך השלב שרוצים להזיז.'); return; }
    const si = ACT.si, to = si + dir;
    if (to < 0 || to >= S.stages.length) { toast(dir < 0 ? 'זה כבר השלב הראשון.' : 'זה כבר השלב האחרון.'); return; }
    beforeStructural();
    [S.stages[si], S.stages[to]] = [S.stages[to], S.stages[si]];
    afterMove(Object.assign({}, ACT, { si: to }));
  }
  // שורה זזה יחד עם תיבות הסיכום שעומדות מיד אחריה. בקצה של שלב היא עוברת לשלב השכן
  function moveLine(dir) {
    if (!needEdit()) return;
    syncAct();
    const A = ACT;
    if (A.kind !== 'line' || A.li < 0) { toast('לוחצים בתוך השורה שרוצים להזיז.'); return; }
    const edge = () => toast(dir < 0 ? 'זו כבר השורה הראשונה.' : 'זו כבר השורה האחרונה.');
    const li = A.li, to = li + dir;
    if (A.r !== 'st') {
      const list = S[A.r];
      if (to < 0 || to >= list.length) return edge();
      beforeStructural();
      [list[li], list[to]] = [list[to], list[li]];
      return afterMove(Object.assign({}, A, { li: to }));
    }
    const st = S.stages[A.si], inside = to >= 0 && to < st.lines.length, other = inside ? null : S.stages[A.si + dir];
    if (!inside && !other) return edge();
    beforeStructural(); resolveSlots(st);
    const after = n => st.sums.filter(sm => !isShort(sm) && sm.at === n);
    if (inside) {
      const mine = after(li + 1), theirs = after(to + 1);
      // שתי שורות סמוכות מתחלפות, כל אחת עם התיבות שאחריה
      const top = Math.min(li, to), lower = dir < 0 ? mine : theirs, upper = dir < 0 ? theirs : mine;
      lower.forEach(sm => { sm.at = top + 1; });
      upper.forEach(sm => { sm.at = top + 2; });
      [st.lines[li], st.lines[to]] = [st.lines[to], st.lines[li]];
      return afterMove(Object.assign({}, A, { li: to }));
    }
    resolveSlots(other);
    const mine = after(li + 1), [line] = st.lines.splice(li, 1);
    st.sums = st.sums.filter(sm => mine.indexOf(sm) < 0);
    st.sums.forEach(sm => { if (!isShort(sm) && sm.at > li) sm.at--; });
    if (!st.lines.length) st.lines.push({ t: '', k: '' });   // שלב לא נשאר בלי שורה
    const at = dir < 0 ? other.lines.length : 0;
    if (dir > 0) other.sums.forEach(sm => { if (!isShort(sm) && sm.at > 0) sm.at++; });
    other.lines.splice(at, 0, line);
    mine.forEach(sm => { sm.at = at + 1; });
    other.sums.push(...mine);
    afterMove({ kind: 'line', r: 'st', si: A.si + dir, li: at, xi: -1 });
  }

  // מהשלב של הסמן והלאה עובר לדף חדש
  let TOPIC_BUSY = false;   // חלוקה או איחוד נושאים כבר בתהליך: לחיצה נוספת לא פותחת עוד אחד
  // שכבה על כל המסך שחוסמת עכבר, מקלדת וקיצורים. מחזירה פונקציה שמסירה אותה
  function blockUI(text) {
    const o = document.createElement('div'); o.className = 'wk-busy';
    const t = document.createElement('div'); t.textContent = text; o.appendChild(t);
    document.body.appendChild(o);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const kinds = ['keydown', 'keypress', 'keyup', 'beforeinput', 'paste', 'cut', 'drop', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart'];
    const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    kinds.forEach(k => window.addEventListener(k, stop, true));
    return () => { kinds.forEach(k => window.removeEventListener(k, stop, true)); o.remove(); };
  }
  async function splitTopic() {
    if (!needEdit()) return;
    if (TOPIC_BUSY) { toast('הפעולה הקודמת על הנושא עדיין רצה, רגע, ואז לוחצים שוב.', 4000); return; }
    if (document.querySelector('.wk-modal-bg')) { toast('סוגרים קודם את החלון הפתוח.', 4000); return; }
    syncAct();
    if (!hasStage()) { toast('לוחצים בתוך השלב שממנו יתחיל הנושא החדש.'); return; }
    const si = ACT.si, sheet = S;
    if (S.stages.length < 2) { toast('בדף הזה יש שלב אחד בלבד, ולכן אין מה להעביר לדף חדש.', 5000); return; }
    if (si === 0) { toast('כדי לחלק, לוחצים בתוך שלב מאוחר יותר. ממנו והלאה הכול יעבור לדף חדש.', 5000); return; }
    let unblock = null;
    TOPIC_BUSY = true;
    try {
      const v = await newSugyaDialog({ heading: 'העברה לדף חדש', ok: 'העבר לדף חדש', hint: 'השלבים מ-' + heNum(si + 1) + (heNum(si + 1).length === 1 ? "'" : '') + ' והלאה עוברים לדף חדש. בוחרים לו פרק, מספר ושם.' });
      if (!v || S !== sheet || view !== 'editor' || si >= S.stages.length) return;
      unblock = blockUI('מחלק את הנושא...');
      const id0 = CUR.id;
      if (!(await saveNow()) || S !== sheet) { toast('הדף לא נשמר, ולכן הוא לא חולק.', 7000); return; }
      if ((id0 && CUR.id !== id0) || await changedElsewhere()) { toast(staleMsg(id0), 9000); return; }
      const data = newSugyaData(v.chapter, v.number, v.title);
      data.stages = copyOf(S.stages.slice(si));
      if (S.hw1) data.hw1 = S.hw1;
      if (S.hw2) data.hw2 = S.hw2;
      const sent = canonJson(data.stages);
      let c, timer = null;
      try {
        c = await Promise.race([Store.create(recordTitle(data), data), new Promise(res => { timer = setTimeout(() => res({ ok: false, timeout: true }), 60000); })]);
      } catch (e) { c = { ok: false, error: String(e && e.message || e) }; }
      clearTimeout(timer);
      if (c.timeout) { toast('לא התקבלה תשובה, והדף הזה לא שונה. לפני שמנסים שוב, בודקים ברשימה אם נוצר דף חדש.', 15000); fillNav(); return; }
      if (!c.ok) { toast('הדף החדש לא נוצר, והדף הזה לא שונה. ' + (c.error || ''), 9000); return; }
      if (c.rejected) { await Store.discard(c.id); toast('האתר לא קיבל את הדף החדש, ולכן שום דבר לא השתנה.', 9000); return; }
      // מסירים רק אם זה אותו דף, והשלבים זהים בדיוק למה שנשלח
      if (S !== sheet || view !== 'editor' || await changedElsewhere() || canonJson(S.stages.slice(si)) !== sent) {
        toast('הדף החדש נוצר, אבל הדף שממנו חילקתם השתנה בינתיים, ולכן לא הוסר ממנו כלום. עכשיו שני הדפים מכילים את השלבים.', 15000); fillNav(); return;
      }
      beforeStructural();
      UNDO[UNDO.length - 1].split = { id: c.id, data: canonJson(normalize(copyOf(data))) };
      S.stages.splice(si);
      CUR.after = (CUR.after || []).concat(c.id);
      ACT = noPlace();
      render(); scheduleSave();
      await saveNow();
      fillNav();
      toast('השלבים עברו לדף חדש: ' + recordTitle(data), 15000);
      const t = ROOT.querySelector('.wk-toast');
      if (t) {
        const b = document.createElement('button'); b.id = 'wkOpenNew'; b.textContent = 'פתיחת הדף החדש';
        b.onclick = async () => { t.remove(); if (await flush()) { dirty = false; openRecord(c.id); } };
        t.appendChild(b);
      }
    } catch (e) {
      console.warn('[wkv] split topic', e);
      toast('ההעברה לדף חדש לא הושלמה. ' + String(e && e.message || e), 9000);
    } finally {
      if (unblock) unblock();
      TOPIC_BUSY = false;
    }
  }
  // ביטול של חלוקת נושא: הדף החדש נמחק רק אם לא השתנה מאז שנוצר
  async function undoSplit(sp) {
    let msg = 'השלבים חזרו לכאן. את הדף החדש לא הצלחתי לבדוק, ולכן הוא נשאר ברשימה.';
    const sheet = S;
    try {
      const id0 = CUR.id;
      if (!(await saveNow()) || S !== sheet || (id0 && CUR.id !== id0)) { toast('השלבים חזרו לכאן, אבל הדף לא נשמר במקומו, ולכן הדף החדש לא נמחק.', 9000); return; }
      const g = await Store.get(sp.id);
      const unsure = !isLocal() && !NET_OK && !(await queueOf(OWNER)).some(x => x.id === sp.id);
      if (g.ok && !g.masked && !unsure) {
        if (canonJson(normalize(copyOf(g.data))) !== sp.data) msg = 'השלבים חזרו לכאן. הדף החדש השתנה מאז שנוצר, ולכן הוא נשאר ברשימה.';
        else if ((await Store.remove(sp.id, CUR && CUR.id ? [CUR.id] : undefined)).ok) msg = 'ההעברה לדף חדש בוטלה, והדף החדש נמחק.';
      }
    } catch (e) { console.warn('[wkv] undo split', e); }
    toast(msg, 7000); fillNav();
  }
  // שלבים של נושא אחר מתווספים לסוף הדף. הנושא האחר לא נמחק
  async function mergeTopic() {
    if (!needEdit()) return;
    if (TOPIC_BUSY) { toast('הפעולה הקודמת על הנושא עדיין רצה, רגע, ואז לוחצים שוב.', 4000); return; }
    if (document.querySelector('.wk-modal-bg')) { toast('סוגרים קודם את החלון הפתוח.', 4000); return; }
    TOPIC_BUSY = true;
    try { await mergeTopicRun(); } finally { TOPIC_BUSY = false; }
  }
  async function mergeTopicRun() {
    const sheet = S, r = await Store.list();
    if (!r.ok) { toast(r.error, 5000); return; }
    const rows = r.data.filter(x => !CUR || x.id !== CUR.id);
    if (!rows.length) { toast('אין עוד נושא ברשימה.'); return; }
    const id = await new Promise(res => {
      const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
      d.innerHTML = `<div class="wk-modal"><h3>צירוף מנושא אחר</h3>
        <div style="font-size:.88rem;color:#5f6f7e">בוחרים נושא. השלבים שלו יתווספו לסוף הדף הפתוח. הנושא שבוחרים לא נמחק.</div>
        <div class="wk-pick">${rows.map(x => `<button data-merge="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div>
        <div class="wk-actions"><button data-merge="">ביטול</button></div></div>`;
      d.onclick = e => { const b = e.target.closest('[data-merge]'); if (b || e.target === d) { d.remove(); res(b ? b.dataset.merge : ''); } };
      document.body.appendChild(d);
    });
    if (!id) return;
    const g = await Store.get(id);
    if (!g.ok) { toast('לא הצלחתי לפתוח את הנושא: ' + g.error, 5000); return; }
    if (S !== sheet || view !== 'editor') { toast('הדף השתנה בינתיים, ולכן הנושא לא צורף.', 7000); return; }
    if (await changedElsewhere()) {
      const id0 = CUR.id;
      if (dirty) await saveNow();   // מה שהוקלד כאן ועוד לא נשמר
      toast(staleMsg(id0), 9000); return;
    }
    if (isMasked(g.data)) { toast('חלק מהמילים בנושא הזה הוחלפו באותיות x, ולכן הוא לא צורף.', 9000); return; }
    if (S !== sheet) return;
    const o = normalize(copyOf(g.data));
    beforeStructural();
    // הכותרת והטווח של הנושא האחר נשמרים כשורות כותרת בראש השלב הראשון שלו
    const heads = [o.title !== DEFAULT_TITLE ? o.title : '', o.range].filter(x => clean(x || '')).map(x => ({ t: x, k: '', hd: true }));
    const first = o.stages[0];
    resolveSlots(first);
    first.sums.forEach(sm => { if (!isShort(sm)) sm.at += heads.length; });
    first.lines.unshift(...heads);
    S.stages.push(...o.stages);
    ['top', 'mid', 'pre'].forEach(k => { S[k].push(...o[k]); });
    if (o.hasMishna) {
      if (!S.hasMishna) { S.hasMishna = true; S.mishna = []; ['mw', 'mpos', 'msz', 'mal'].forEach(k => { if (o[k]) S[k] = o[k]; }); }
      S.mishna.push(...o.mishna);
    }
    render(); scheduleSave();
    toast('הנושא צורף לסוף הדף. הנושא המקורי לא נמחק, ואפשר למחוק אותו מהרשימה.', 8000);
  }
  // Alt+Shift+חץ, כמו בוורד: בשורה מזיז את השורה, ובכותרת שלב או בתיבה את השלב
  document.addEventListener('keydown', e => {
    if (view !== 'editor' || !ROOT || !S || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (e.target && e.target.closest && e.target.closest('.wk-modal, input, textarea, select')) return;
    e.preventDefault(); e.stopPropagation();
    if (document.querySelector('.wk-modal-bg')) return;   // שאלה פתוחה: לא מזיזים מתחתיה
    endTextBurst();
    syncAct();
    const dir = e.key === 'ArrowUp' ? -1 : 1;
    if (ACT.kind === 'line') moveLine(dir);
    else if (ACT.kind === 'stitle' || ACT.kind === 'sum') moveStage(dir);
  }, true);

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
      if (ln.k || ln.free || ln.hd) return;
      const g = guessLetter(ln.t);
      if (g) { ln.k = g; ln.g = true; n++; }
    }));
    render(); scheduleSave();
    toast('הוצעו אותיות ל-' + n + ' ריבועים (מסגרת מקווקות). הרב צריך לעבור ולאשר בלחיצה על כל ריבוע.', 5000);
  }

  /* ---------- הכנס גמרא ---------- */
  // כל קובץ פרק נטען רק כשבוחרים את הפרק (לא בכניסה). מחזיר את רשומת הטקסט, או null אם הקובץ לא נטען.
  const _chapLoad = {};
  function loadChapter(n, mas) {
    const id = (mas || 'bk') + '-' + n;
    window.WKV_TEXTS = window.WKV_TEXTS || [];
    const have = () => window.WKV_TEXTS.find(x => x && x.id === id) || null;
    if (have()) return Promise.resolve(have());
    if (_chapLoad[id]) return _chapLoad[id];
    _chapLoad[id] = new Promise(res => {
      const s = document.createElement('script'); s.src = TEXTS_BASE + id + '.js';
      s.onload = () => res(have()); s.onerror = () => { delete _chapLoad[id]; s.remove(); res(null); };
      document.head.appendChild(s);
    });
    return _chapLoad[id];
  }
  // רשימת כל המסכתות: נטענת רק כשפותחים את "הכנס גמרא". אם לא נטענה, נשארים עם בבא קמא בלבד.
  let _shasLoad = null;
  function loadShas() {
    const fallback = [['bk', 'בבא קמא', BK_CHAPTERS]];
    if (window.WKV_SHAS) return Promise.resolve(window.WKV_SHAS);
    if (!_shasLoad) _shasLoad = new Promise(res => {
      const s = document.createElement('script'); s.src = TEXTS_BASE + 'shas.js';
      s.onload = () => res(window.WKV_SHAS || fallback); s.onerror = () => { _shasLoad = null; s.remove(); res(fallback); };
      document.head.appendChild(s);
    });
    return _shasLoad;
  }
  // לחיפוש: רק אותיות ורווחים, כדי שנקודתיים, פסיק, מקף או גרשיים לא ימנעו מציאה
  function searchNorm(t) {
    return String(t || '').replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '').replace(/[^א-ת0-9]+/g, ' ').trim();
  }
  function splitLines(text) {
    // שורה = משפט שמסתיים בסימן שאלה, נקודה, נקודתיים או נקודה-פסיק. קו מפריד (–) לא מפצל.
    return text.split(/(?<=[?.:;]["'״׳)»]*)\s+/).map(clean).filter(Boolean);
  }
  // ניקוי קטע מהספרייה: בלי "גמ׳" / "מתני׳" בתחילתו, וגרשיים כמו בקבצי הרב (" ו-')
  function cleanGemara(t) {
    return clean(t.replace(/^(?:גמ|מתני)[׳'"״]\s*/, '').replace(/״/g, '"').replace(/׳/g, "'"));
  }
  async function openInsertDialog() {
    const sheetNow = S, place = curPlace(), shas = await loadShas();
    if (S !== sheetNow || view !== 'editor' || document.querySelector('.wk-modal-bg')) return;
    const bg = document.createElement('div'); bg.className = 'wk-modal-bg wkv-root';
    const stagesOpts = S.stages.map((st, i) => `<option value="${i}"${i === S.stages.length - 1 ? ' selected' : ''}>${heNum(i + 1)}] ${esc(st.title)}</option>`).join('');
    bg.innerHTML = `<div class="wk-modal wk-ins">
      <h3>הכנס גמרא</h3>
      <div style="font-size:.86rem;color:#5f6f7e">קוראים את הגמרא כאן, מסמנים קטע בעכבר, ואז "להכניס לדף". השורות נחתכות לפי סימני פיסוק, והאותיות מוצעות בלבד.</div>
      <div class="wk-row1">
        <span><label>מסכת</label><select id="wkMas"></select></span>
        <span><label>פרק</label><select id="wkBook"></select></span>
        <span><label>שלב שאליו מוסיפים</label><select id="wkStage">${stagesOpts}<option value="new">+ שלב חדש בסוף הדף</option></select></span>
      </div>
      <div class="wk-row2">
        <span class="wk-seg-mode"><button type="button" id="wkModeChap" class="on">לפי פרק</button><button type="button" id="wkModeDaf">לפי דף</button></span>
        <span class="wk-pagenav" id="wkPageNav" hidden><button type="button" id="wkPagePrev">הדף הקודם</button><select id="wkPageSel" aria-label="בחירת דף"></select><button type="button" id="wkPageNext">הדף הבא</button></span>
      </div>
      <div class="wk-read" id="wkRead" dir="rtl"><p>טוען את הפרק...</p></div>
      <div class="wk-pickbar" id="wkPickBar">
        <span class="wk-count" id="wkPickInfo"></span>
        <button class="wk-ok" id="wkPickIns">להכניס לדף</button>
        <button type="button" id="wkPickCopy">להעתיק</button>
      </div>
      <details class="wk-more" id="wkMore"><summary>אפשרויות נוספות</summary>
        <label>מאיפה (מילים מתחילת הקטע)</label><input id="wkFrom" placeholder="למשל: השור">
        <label>עד איפה (מילים מסוף הקטע)</label><input id="wkTo" placeholder="למשל: כהרי הבור">
        <div class="wk-daf"><span><label for="wkDafFrom">או: מדף</label><select id="wkDafFrom"><option value="">לא נבחר</option></select></span><span><label for="wkDafTo">עד דף</label><select id="wkDafTo"><option value="">לא נבחר</option></select></span></div>
        <label class="wk-check"><input type="checkbox" id="wkWhole"> כל הפרק</label>
        <div class="wk-count" id="wkCount"></div>
        <label>סימון מילה בתוך הקטע שנבחר</label><input id="wkSearch" placeholder="מילה שתסומן בתצוגה המקדימה (לא מחפש בפרק)">
        <div class="wk-prev" id="wkPrev">בחרו פרק כדי לראות את הטקסט.</div>
        <div class="wk-actions"><button class="wk-ok" id="wkOk">הוסף לשלב</button></div>
      </details>
      <div class="wk-actions"><button id="wkCancel">ביטול</button></div>
    </div>`;
    bg.classList.add('wk-ins-bg');
    document.body.appendChild(bg);
    // הסמן יוצא מהדף שמאחור, כדי שהקלדה בזמן הקריאה לא תגיע אליו
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    getSelection().removeAllRanges();
    const close = () => { document.removeEventListener('selectionchange', pickChanged); document.removeEventListener('copy', onCopyRead); bg.remove(); };
    bg.querySelector('#wkCancel').onclick = close;
    // רק לחיצה שהתחילה ברקע סוגרת. גרירת סימון מתוך הגמרא שנגמרת ברקע לא סוגרת את החלון
    let downOnBg = false;
    bg.addEventListener('mousedown', e => { downOnBg = e.target === bg; });
    bg.addEventListener('click', e => { if (e.target === bg && downOnBg) close(); });

    let rec = null, segs = [], seq = 0, maskedSel = false, maskedMsg = '';
    const sel = bg.querySelector('#wkBook'), mas = bg.querySelector('#wkMas');
    const pl = bindPlace(mas, sel, shas, place.mas, place.ch);
    const loadSel = async () => {
      const my = ++seq;
      rec = null; segs = [];
      bg.querySelector('#wkCount').textContent = '';
      bg.querySelector('#wkPrev').innerHTML = '<p>טוען את הפרק...</p>';
      bg.querySelector('#wkRead').innerHTML = '<p>טוען את הפרק...</p>';
      const got = await loadChapter(+sel.value, mas.value);
      if (my !== seq) return;   // בינתיים נבחר פרק אחר
      rec = got;
      if (!rec) { bg.querySelector('#wkPrev').innerHTML = '<p>לא הצלחתי לטעון את הפרק. נסו שוב.</p>'; bg.querySelector('#wkRead').innerHTML = '<p>לא הצלחתי לטעון את הפרק. נסו שוב.</p>'; return; }
      const keys = [], opts = ['<option value="">לא נבחר</option>'];
      allSegs().forEach(sg => { const k = sg.dafNum + sg.amud; if (keys.indexOf(k) < 0) { keys.push(k); opts.push(`<option value="${k}">${esc(heNum(sg.dafNum))} ${sg.amud === 'a' ? 'ע"א' : 'ע"ב'}</option>`); } });
      bg.querySelector('#wkDafFrom').innerHTML = bg.querySelector('#wkDafTo').innerHTML = opts.join('');
      update();
      fillPageSel(); renderRead();
    };
    sel.onchange = loadSel;
    mas.onchange = () => { pl.fill(1); loadSel(); };
    loadSel();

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
      q = searchNorm(q); if (!q) return from;
      // קודם התאמה מתחילת מילה ("בעי" ולא "דבעי"), ורק אם אין – התאמה בכל מקום
      for (const pre of [' ', '']) for (let i = from; i < list.length; i++) if ((' ' + searchNorm(list[i].text)).indexOf(pre + q) !== -1) return i;
      return -1;
    }
    function update() {
      if (!rec) return;   // הפרק עוד נטען (או נכשל): ההודעה על כך נשארת, והבחירה תופעל כשיגיע
      const all = allSegs();
      const from = clean(bg.querySelector('#wkFrom').value), to = clean(bg.querySelector('#wkTo').value);
      const q = clean(bg.querySelector('#wkSearch').value);
      const whole = bg.querySelector('#wkWhole').checked;
      const dFrom = bg.querySelector('#wkDafFrom').value, dTo = bg.querySelector('#wkDafTo').value;
      ['#wkFrom', '#wkTo', '#wkDafFrom', '#wkDafTo'].forEach(s => { bg.querySelector(s).disabled = whole; });
      const count = bg.querySelector('#wkCount');
      const fail = msg => { segs = []; count.textContent = 'לא ייכנס כלום.'; bg.querySelector('#wkPrev').innerHTML = '<p>' + msg + '</p>'; };
      let a = 0, b = all.length - 1, note = '';
      if (!whole) {
        const keyOf = sg => sg.dafNum + sg.amud;
        const lo = dFrom ? all.findIndex(sg => keyOf(sg) === dFrom) : 0;
        let hi = all.length - 1;
        if (dTo) while (hi >= 0 && keyOf(all[hi]) !== dTo) hi--;
        if (lo < 0 || hi < lo) return fail('"עד דף" נמצא לפני "מדף".');
        a = from ? findIdx(all, from, lo) : lo;
        if (a < 0 || a > hi) return fail('לא נמצא "' + esc(from) + '" בפרק.');
        // "עד איפה" שלא נמצא: לא מכניסים קטע אחד בשקט, אלא מודיעים
        if (to) { b = findIdx(all, to, a); if (b < 0 || b > hi) return fail('לא נמצא "' + esc(to) + '" אחרי "' + esc(from) + '" בפרק.'); }
        else if (dTo) b = hi;
        else { b = Math.min(all.length - 1, a + 9); note = ' "עד איפה" ריק, ולכן לא ייכנס הכול. לפרק שלם מסמנים "כל הפרק".'; }
      }
      segs = all.slice(a, b + 1);
      const bad = segs.find(s => isMaskedGemara(s.text));   // קטע עם מילים מוחלפות: לא מכניסים כלום, ואומרים מאיזה דף
      maskedSel = !!bad;
      maskedMsg = bad ? MASK_INSERT_MSG + ' הקטע המוחלף בדף ' + bad.daf + '.' : '';
      count.textContent = maskedSel ? maskedMsg : 'ייכנסו ' + segs.length + ' קטעים.' + note;
      const prev = segs.map(s => '<p>' + (q && s.text.indexOf(q) !== -1 ? esc(s.text).split(esc(q)).join('<mark>' + esc(q) + '</mark>') : esc(s.text)) + '</p>');
      bg.querySelector('#wkPrev').innerHTML = segs.length ? `<div style="font-size:.8rem;color:#5f6f7e">${segs.length} קטעים · ${esc(segs[0].daf)} עד ${esc(segs[segs.length - 1].daf)}</div>` + prev.join('') : '<p>אין קטעים לטווח הזה.</p>';
    }
    ['#wkFrom', '#wkTo', '#wkSearch'].forEach(s => bg.querySelector(s).addEventListener('input', update));
    bg.querySelector('#wkWhole').onchange = update;
    bg.querySelector('#wkDafTo').onchange = update;
    bg.querySelector('#wkDafFrom').onchange = () => {
      // בחירת "מדף" בלבד: עד סוף אותו עמוד, עד שבוחרים "עד דף" אחר
      const f0 = bg.querySelector('#wkDafFrom'), t0 = bg.querySelector('#wkDafTo');
      if (f0.value && (!t0.value || t0.selectedIndex < f0.selectedIndex)) t0.value = f0.value;
      if (!f0.value) t0.value = '';
      update();
    };

    bg.querySelector('#wkOk').onclick = () => {
      if (maskedSel && segs.length) { toast(maskedMsg, 9000); return; }
      if (!segs.length) { toast(rec ? 'אין טקסט לטווח שנבחר.' : 'הפרק עדיין לא נטען.'); return; }
      insertSegs(segs);
    };
    // מסלול ההכנסה המשותף לשני המסלולים (שדות מספר מילים, וסימון בקריאה): ניקוי, חלוקה לשורות, אותיות, ביטול
    function insertSegs(list) {
      beforeStructural();
      const pickSt = bg.querySelector('#wkStage').value;
      if (pickSt === 'new') S.stages.push(newStage());
      const st = S.stages[pickSt === 'new' ? S.stages.length - 1 : +pickSt] || S.stages[S.stages.length - 1];
      // שלב ריק (שורה ריקה אחת) מתמלא; אחרת השורות מצטרפות לסוף השלב
      if (st.lines.length === 1 && !st.lines[0].t && !st.lines[0].k) st.lines.length = 0;
      let added = 0;
      list.forEach(sg => splitLines(sg.text).forEach(raw => {
        const t = cleanGemara(raw);
        if (!t) return;
        const g = guessLetter(t);
        st.lines.push({ t, k: g, g: g ? true : undefined });
        added++;
      }));
      // שדה "מאיפה עד איפה" ריק: ממלאים לפי הדפים שנבחרו
      if (!clean(S.range) && list.length) {
        const a = list[0], b = list[list.length - 1];
        S.range = `${mas.value === 'bk' ? '' : mas.options[mas.selectedIndex].text + ' '}מדף ${heNum(a.dafNum)} ${a.amud === 'a' ? 'ע"א' : 'ע"ב'} עד דף ${heNum(b.dafNum)} ${b.amud === 'a' ? 'ע"א' : 'ע"ב'}`;
      }
      // הסרת שדה g ריק כדי לא לשמור אותו
      st.lines.forEach(l => { if (!l.g) delete l.g; });
      close(); render(); scheduleSave();
      toast('נוספו ' + added + ' שורות לשלב. ההצעות לריבועים מסומנות במסגרת מקווקות.', 4500);
    }

    // ---- קריאה בגמרא: לפי פרק או לפי דף, וסימון קטע בעכבר להכנסה או להעתקה ----
    let viewMode = 'chap', pageIdx = 0, pageKeysArr = [];
    const pageKeyOf = sg => sg.dafNum + sg.amud;
    const pgHead = sg => `${heNum(sg.dafNum)} ${sg.amud === 'a' ? 'ע"א' : 'ע"ב'}`;
    function fillPageSel() {
      pageKeysArr = [];
      allSegs().forEach(sg => { if (pageKeysArr.indexOf(pageKeyOf(sg)) < 0) pageKeysArr.push(pageKeyOf(sg)); });
      pageIdx = 0;
      const all = allSegs();
      bg.querySelector('#wkPageSel').innerHTML = pageKeysArr.map((k, i) => {
        const sg = all.find(x => pageKeyOf(x) === k);
        return `<option value="${i}">${esc(pgHead(sg))}</option>`;
      }).join('');
    }
    function renderRead() {
      const box = bg.querySelector('#wkRead');
      if (!rec) return;
      const all = allSegs();
      let items = all.map((sg, i) => ({ sg, i }));
      if (viewMode === 'daf') { const k = pageKeysArr[pageIdx]; items = items.filter(x => pageKeyOf(x.sg) === k); }
      let html = '', last = '';
      items.forEach(({ sg, i }) => {
        if (pageKeyOf(sg) !== last) { html += `<h4 class="wk-pgh">${esc(pgHead(sg))}</h4>`; last = pageKeyOf(sg); }
        html += `<p class="wk-seg" data-i="${i}">${esc(sg.text)}</p>`;
      });
      box.innerHTML = html || '<p>אין טקסט.</p>';
      box.scrollTop = 0;
      pickChanged();
    }
    // הקטעים (או חלקיהם) שסומנו בקריאה. כותרות העמודים לא נכנסות
    function pickSegs() {
      const sel = window.getSelection(), box = bg.querySelector('#wkRead');
      if (!sel || !sel.rangeCount || sel.isCollapsed) return [];
      const rg = sel.getRangeAt(0);
      if (!rg.intersectsNode(box)) return [];   // גם כשהגרירה המשיכה אל מחוץ לאזור הקריאה
      const all = allSegs(), out = [];
      box.querySelectorAll('.wk-seg').forEach(p => {
        if (!rg.intersectsNode(p)) return;
        const r = document.createRange(); r.selectNodeContents(p);
        if (p.contains(rg.startContainer)) r.setStart(rg.startContainer, rg.startOffset);
        if (p.contains(rg.endContainer)) r.setEnd(rg.endContainer, rg.endOffset);
        const text = r.toString();
        if (!clean(text)) return;
        const sg = all[+p.dataset.i];
        out.push({ text, daf: sg.daf, dafNum: sg.dafNum, amud: sg.amud, masked: isMaskedGemara(sg.text) });   // הבדיקה על הקטע כולו, לא רק על החלק שסומן
      });
      return out;
    }
    function pickChanged() {
      const ps = pickSegs();
      const masked = ps.some(s => s.masked);
      if (!ps.length) { bg.querySelector('#wkPickInfo').textContent = 'מסמנים קטע בגמרא, ואז לוחצים כאן.'; bg.querySelector('#wkPickIns').disabled = false; return; }
      bg.querySelector('#wkPickInfo').textContent = masked ? MASK_INSERT_MSG
        : `${ps.length} קטעים · ${pgHead(ps[0])} עד ${pgHead(ps[ps.length - 1])}`;
      bg.querySelector('#wkPickIns').disabled = masked;
    }
    function copyPicked(ps) {
      const txt = ps.map(s => s.text).join('\n');
      LAST_COPY = txt; RICH = null;   // בהדבקה בשורה כל קטע נכנס כשורה נפרדת
      const fallback = () => { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('הועתק.', 2500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('הועתק.', 2500), fallback);
      else fallback();
    }
    bg.querySelector('#wkPickIns').onclick = () => {
      const ps = pickSegs(); if (!ps.length) { toast('קודם מסמנים בעכבר קטע בתוך הגמרא.', 3500); return; }
      if (ps.some(s => s.masked)) { toast(MASK_INSERT_MSG, 9000); return; }
      insertSegs(ps);
    };
    bg.querySelector('#wkPickCopy').onclick = () => {
      const ps = pickSegs(); if (!ps.length) { toast('קודם מסמנים בעכבר קטע בתוך הגמרא.', 3500); return; }
      if (ps.some(s => s.masked)) { toast(MASK_INSERT_MSG, 9000); return; }
      copyPicked(ps);
    };
    // Ctrl+C רגיל בקריאה: הטקסט בלי כותרות העמודים
    // (על המסמך ולא על הקריאה: כשאין שדה פעיל, אירוע ההעתקה יוצא מהגוף)
    const onCopyRead = e => {
      const ps = pickSegs();
      if (!ps.length) {
        // העתקה מהתצוגה המקדימה של "אפשרויות נוספות"
        const s = getSelection();
        if (s.rangeCount && s.getRangeAt(0).intersectsNode(bg.querySelector('#wkPrev')) && isMaskedGemara(s.toString())) { e.preventDefault(); toast(MASK_INSERT_MSG, 9000); }
        return;
      }
      e.preventDefault();
      if (ps.some(s => s.masked)) { toast(MASK_INSERT_MSG, 9000); return; }
      LAST_COPY = ps.map(s => s.text).join('\n'); RICH = null;
      if (e.clipboardData) e.clipboardData.setData('text/plain', LAST_COPY);
    };
    // לחיצה על טקסט מסומן מתחילה סימון חדש. בלי זה הדפדפן גורר את הסימון הישן, והוא זה שנכנס לדף
    bg.querySelector('#wkRead').addEventListener('mousedown', e => {
      if (e.button === 0 && !e.shiftKey && e.detail < 2 && e.target.closest('.wk-seg')) getSelection().removeAllRanges();
    });
    document.addEventListener('copy', onCopyRead);
    document.addEventListener('selectionchange', pickChanged);
    bg.querySelector('#wkModeChap').onclick = () => { viewMode = 'chap'; setModeBtns(); renderRead(); };
    bg.querySelector('#wkModeDaf').onclick = () => { viewMode = 'daf'; setModeBtns(); renderRead(); };
    function setModeBtns() {
      bg.querySelector('#wkModeChap').classList.toggle('on', viewMode === 'chap');
      bg.querySelector('#wkModeDaf').classList.toggle('on', viewMode === 'daf');
      bg.querySelector('#wkPageNav').hidden = viewMode !== 'daf';
    }
    const goPage = i => { if (i < 0 || i >= pageKeysArr.length) return; pageIdx = i; bg.querySelector('#wkPageSel').value = String(i); renderRead(); };
    bg.querySelector('#wkPagePrev').onclick = () => goPage(pageIdx - 1);
    bg.querySelector('#wkPageNext').onclick = () => goPage(pageIdx + 1);
    bg.querySelector('#wkPageSel').onchange = e => goPage(+e.target.value);
  }

  /* ---------- קובץ עבודה (JSON) ---------- */
  function download(name, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function fileBase() { return (`${S.book} - נושא ${numCore(S.number) || 'ללא מספר'}`).replace(/[\\/:*?"<>|]/g, ''); }
  function saveJson() {
    download(fileBase() + ' - גיבוי.json', new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
    toast('נשמר גיבוי למחשב. אפשר לפתוח אותו שוב בכפתור "פתיחת גיבוי".');
  }
  function loadJsonFile(file, cb) {
    const r = new FileReader();
    r.onload = () => { try { cb(normalize(JSON.parse(r.result))); } catch (e) { alert('הקובץ לא תקין'); } };
    r.readAsText(file);
  }

  /* ---------- תצוגה לפני הדפסה, הדפסה ישירה, ושמירה כקובץ PDF ---------- */
  const modeName = m => m === 'open' ? 'פתוח' : 'סגור';
  const nextPaint = () => new Promise(r => { let d = false; const f = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(() => setTimeout(f, 30)); setTimeout(f, 250); });
  // הנחיה להדפסה עם הגדרות מדפסת. דפדפן לא יכול לפתוח את חלון המדפסת של חלונות מתוך קוד, ולכן מסבירים את הקיצור של כרום.
  const PRINT_HELP_RB = 'הגדרות מדפסת (חוברת, הידוק, עותקים): במקום הכפתור לוחצים <bdi dir="ltr">Ctrl+Shift+P</bdi>';
  const PRINT_HELP_PV = '<b>להגדרות מדפסת (חוברת, הידוק, כמה עותקים):</b> לוחצים במקלדת <bdi dir="ltr"><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd></bdi> במקום על כפתור ההדפסה. ' +
    'כמה עותקים: בחלון הזה העותקים עוברים למדפסת עצמה, ובדרך כלל זה מהיר יותר. אפשר גם להוריד PDF ולהדפיס ממנו כמה עותקים.';
  let PV = null;   // { bg, mode }
  function closePreview() { if (PV) { PV.bg.remove(); PV = null; document.body.classList.remove('wkv-pv-open'); } }
  function fillPreview(mode) {
    PV.mode = mode;
    const box = PV.bg.querySelector('.pv-pages'); box.className = 'pv-pages wkv-root wkv-out mode-' + mode;
    const b = buildPages(mode, false);
    box.replaceChildren(...b.pages); box.scrollTop = 0;
    PV.bg.querySelectorAll('[data-pv-mode]').forEach(x => x.classList.toggle('on', x.dataset.pvMode === mode));
    PV.bg.querySelector('.pv-n').textContent = b.pages.length === 1 ? 'עמוד אחד' : b.pages.length + ' עמודים';
  }
  function openPreview(mode) {
    closePreview();
    const bg = document.createElement('div'); bg.id = 'wkv-print-host'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-label', 'תצוגה לפני הדפסה');
    bg.innerHTML = `<div class="pv-bar"><b>תצוגה לפני הדפסה</b><span class="pv-seg"><button data-pv-mode="closed">סגור (עם תשובות)</button><button data-pv-mode="open">פתוח (לתלמיד)</button></span><span class="pv-n"></span><span class="pv-sp"></span>` +
      `<button class="pv-main" data-pv="print">הדפסה</button><button data-pv="pdf">שמירה כ-PDF</button><button data-pv="word">הורדה לוורד</button><button data-pv="close">סגירה</button>` +
      `<div class="pv-help" id="wkPvHelp">${PRINT_HELP_PV}</div></div><div class="pv-pages"></div>`;
    document.body.appendChild(bg); document.body.classList.add('wkv-pv-open');
    PV = { bg, mode };
    bg.querySelectorAll('[data-pv-mode]').forEach(b => { b.onclick = () => fillPreview(b.dataset.pvMode); });
    bg.querySelector('[data-pv="print"]').onclick = () => printNow();
    bg.querySelector('[data-pv="pdf"]').onclick = e => exportPdf(PV.mode, e.currentTarget);
    bg.querySelector('[data-pv="word"]').onclick = () => exportWord(PV.mode === 'open');
    bg.querySelector('[data-pv="close"]').onclick = closePreview;
    fillPreview(mode);
  }
  document.addEventListener('keydown', e => { if (PV && e.key === 'Escape') closePreview(); });
  window.addEventListener('hashchange', closePreview);
  // מצב הדפסה: מחלקה על הגוף וגודל דף A4 בלי שוליים, רק בזמן ההדפסה, כדי לא להשפיע על הדפסות אחרות באתר.
  // מופעל גם כשהרב מדפיס בקיצור של המערכת (Ctrl+Shift+P או Ctrl+P) בזמן שהתצוגה פתוחה, לכן דרך האירוע beforeprint ולא רק בלחיצה על הכפתור.
  let PRINT_ST = null;
  function printOn() {
    if (PRINT_ST || !PV) return;
    PRINT_ST = document.createElement('style'); PRINT_ST.textContent = PV.page || '@page{size:A4;margin:0}'; document.head.appendChild(PRINT_ST);
    document.body.classList.add('wkv-printing');
  }
  function printOff() {
    if (!PRINT_ST) return;
    document.body.classList.remove('wkv-printing'); PRINT_ST.remove(); PRINT_ST = null;
  }
  window.addEventListener('beforeprint', printOn);
  window.addEventListener('afterprint', printOff);
  function printNow() { printOn(); window.print(); }
  // לחיצה אחת: הדף מוצג, ומיד נפתח חלון ההדפסה
  async function printMode(mode) { endTextBurst(); openPreview(mode); await nextPaint(); if (PV) printNow(); }
  // "הדפסה עם הגדרות מדפסת": מציג את הדף ואת ההנחיה (Ctrl+Shift+P), בלי לפתוח את חלון ההדפסה הרגיל
  function printSettings() {
    endTextBurst(); openPreview(MODE === 'open' ? 'open' : 'closed');
    const h = $('#wkPvHelp') || (PV && PV.bg.querySelector('.pv-help')); if (h) h.classList.add('hl');
  }

  /* קובץ PDF אמיתי, נבנה כולו בדפדפן (בלי שרת ובלי ספרייה): כל עמוד מצויר ב-400 נקודות לאינץ' באותם גופנים שבמסך,
     ומעליו שכבת טקסט שקופה, כדי שאפשר יהיה לחפש ולהעתיק בעברית תקינה. */
  const PDF_DPI = 400;
  function pageCss() {
    let css = '';
    for (const sh of document.styleSheets) {
      let rs; try { rs = sh.cssRules; } catch (e) { continue; }
      for (const q of rs) if (q.type === 1 || (q.type === 4 && !/print/.test(q.media.mediaText))) css += q.cssText + '\n';
    }
    return css;
  }
  // כשהגופנים של הרב לא מותקנים, הדף מוצג בגופן שמגיע עם האתר. בציור העמוד צריך לצרף אותו לתמונה עצמה.
  let FONT_CSS = null;
  async function embeddedFonts() {
    if (FONT_CSS !== null) return FONT_CSS;
    let css = '';
    for (const sh of document.styleSheets) {
      if (!/wkv\.css/.test(sh.href || '')) continue;
      let rs; try { rs = sh.cssRules; } catch (e) { continue; }
      for (const q of rs) {
        if (q.type !== 5) continue;
        const m = /url\(["']?([^"')]+)/.exec(q.cssText); if (!m) continue;
        try {
          const b = await (await fetch(new URL(m[1], sh.href))).blob();
          const d = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
          css += `@font-face{font-family:${q.style.getPropertyValue('font-family')};font-weight:${q.style.getPropertyValue('font-weight') || 400};src:url(${d})}\n`;
        } catch (e) { console.warn('[wkv] font', e); }
      }
    }
    return (FONT_CSS = css);
  }
  const deflate = async u8 => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  async function drawPage(el, mode, css) {
    const H0 = 1122.56, H = Math.max(H0, el.offsetHeight > H0 + 3 ? el.offsetHeight : H0), W = 793.76, VW = W * H / H0, color = !!el.querySelector('.stbl td[style*="background"], span[style*="color"]'), k = (color ? Math.min(PDF_DPI, 300) : PDF_DPI) / 96, PW = Math.round(W * k), PH = Math.round(H0 * k);   // עמוד שגבוה מ-A4 (נדיר) מוקטן כדי שלא ייחתך
    const wrap = document.createElement('div'); wrap.className = 'wkv-root wkv-out wkv-raster mode-' + mode; wrap.appendChild(el.cloneNode(true));
    const xml = new XMLSerializer().serializeToString(wrap);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}" viewBox="0 0 ${VW} ${H}"><foreignObject x="${(VW - W) / 2}" y="0" width="${W}" height="${H}"><style xmlns="http://www.w3.org/1999/xhtml">${esc(css)}</style>${xml}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('ציור העמוד נכשל')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    try { await img.decode(); } catch (e) { }
    const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH); g.drawImage(img, 0, 0, PW, PH);
    const px = g.getImageData(0, 0, PW, PH).data;
    let ink = 0, out;
    if (color) {
      // עמוד עם טבלה צבעונית: צבע מלא (כמו בקובץ של הרב)
      out = new Uint8Array(PW * PH * 3);
      for (let i = 0, o = 0; i < px.length; i += 4, o += 3) { out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2]; if (px[i + 1] < 120) ink++; }
    } else {
      const row = Math.ceil(PW / 2); out = new Uint8Array(row * PH);
      for (let y = 0, i = 0; y < PH; y++) for (let x = 0; x < PW; x++, i += 4) {
        const v = (px[i] * 77 + px[i + 1] * 151 + px[i + 2] * 28) >> 12; if (v < 8) ink++;
        out[y * row + (x >> 1)] |= x & 1 ? v : v << 4;
      }
    }
    cv.width = cv.height = 1;
    if (ink < 500) throw new Error('העמוד יצא ריק');
    return { w: PW, h: PH, rgb: color, data: await deflate(out) };
  }
  // המילים והמקום שלהן בעמוד, לשכבת הטקסט
  function pageWords(el) {
    const o = el.getBoundingClientRect(), out = [], rg = document.createRange(), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const z = 0.75 * (el.offsetHeight > 1125.6 ? 1122.56 / el.offsetHeight : 1), dx = (595.32 - 595.32 * z / 0.75) / 2;
    let n;
    while ((n = tw.nextNode())) {
      if (n.parentElement.closest('.bw, .sheet-mark')) continue;
      const re = /[^\s\u00a0]+/g; let m;
      while ((m = re.exec(n.nodeValue))) {
        rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
        const q = rg.getClientRects()[0]; if (!q || q.width < 0.3) continue;
        out.push({ t: m[0], x: dx + (q.left - o.left) * z, y: (q.top - o.top) * z, w: q.width * z, h: q.height * z });
      }
    }
    return out;
  }
  const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[' };
  async function buildPdf(mode, progress, custom, title) {
    const host = document.createElement('div'); host.className = 'wkv-root wkv-out wkv-measure mode-' + mode; document.body.appendChild(host);
    try {
      const { pages } = custom || buildPages(mode, false); host.replaceChildren(...pages);
      const css = (fontInstalled('David') && fontInstalled('Guttman Yad') ? '' : await embeddedFonts()) + pageCss();
      const codes = new Map(), enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
      const put = d => { const u = typeof d === 'string' ? enc.encode(d) : d; chunks.push(u); len += u.length; };
      const obj = (id, dict, stream) => { offs[id] = len; put(id + ' 0 obj\n'); if (stream) { put('<<' + dict + '/Length ' + stream.length + '>>\nstream\n'); put(stream); put('\nendstream'); } else put(dict); put('\nendobj\n'); };
      const code = c => { if (!codes.has(c)) codes.set(c, codes.size + 1); return Math.min(255, codes.get(c)); };
      const hx = (n, k) => n.toString(16).padStart(k, '0');
      const u16 = t => Array.from({ length: t.length }, (_, u) => hx(t.charCodeAt(u), 4)).join('');
      put('%PDF-1.5\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
      const kids = [];
      for (let i = 0; i < pages.length; i++) {
        if (progress) progress(i + 1, pages.length);
        const im = await drawPage(pages[i], mode, css), id = 10 + i * 3;
        obj(id, `/Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/${im.rgb ? 'DeviceRGB' : 'DeviceGray'}/BitsPerComponent ${im.rgb ? 8 : 4}/Filter/FlateDecode`, im.data);
        let c = 'q 595.32 0 0 841.92 0 0 cm /I Do Q\nBT 3 Tr\n';
        pageWords(pages[i]).forEach(w => {
          // בעברית התווים נכתבים לפי הסדר שבו הם נראים (משמאל לימין), וכך קוראי PDF מחזירים אותם לסדר הנכון
          let ch = Array.from(w.t);
          if (/[\u0590-\u05ff]/.test(w.t)) ch = Array.from((w.t.match(/[0-9][0-9.,:]*|[\s\S]/g) || []).reverse().join('')).map(x => MIRROR[x] || x);
          const sz = w.h * 0.8, tz = w.w / (ch.length * sz * 0.5) * 100;
          c += `/F ${sz.toFixed(2)} Tf ${tz.toFixed(1)} Tz 1 0 0 1 ${w.x.toFixed(2)} ${(841.92 - w.y - w.h * 0.78).toFixed(2)} Tm <${ch.map(x => hx(code(x), 2)).join('')}> Tj\n`;
        });
        obj(id + 1, '/Filter/FlateDecode', await deflate(enc.encode(c + 'ET')));
        obj(id + 2, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.32 841.92]/Resources<</XObject<</I ${id} 0 R>>/Font<</F 3 0 R>>>>/Contents ${id + 1} 0 R>>`);
        kids.push(id + 2 + ' 0 R');
      }
      const list = Array.from(codes.keys()).slice(0, 255), T = title || (fileBase() + ' - ' + modeName(mode));
      obj(1, '<</Type/Catalog/Pages 2 0 R/Lang(he-IL)/ViewerPreferences<</Direction/R2L>>>>');
      obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`);
      obj(3, `<</Type/Font/Subtype/Type3/FontBBox[0 0 500 800]/FontMatrix[0.001 0 0 0.001 0 0]/FirstChar 1/LastChar ${list.length}/Widths[${list.map(() => 500).join(' ')}]/Encoding<</Type/Encoding/Differences[1 ${list.map((x, i) => '/g' + (i + 1)).join(' ')}]>>/CharProcs<<${list.map((x, i) => `/g${i + 1} 4 0 R`).join(' ')}>>/Resources<<>>/ToUnicode 5 0 R>>`);
      obj(4, '', enc.encode('500 0 d0'));
      const maps = [];
      for (let i = 0; i < list.length; i += 100) { const p = list.slice(i, i + 100); maps.push(`${p.length} beginbfchar\n${p.map((x, q) => `<${hx(i + q + 1, 2)}> <${u16(x)}>`).join('\n')}\nendbfchar`); }
      obj(5, '', enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /wkv def /CMapType 2 def\n1 begincodespacerange <00> <ff> endcodespacerange\n${maps.join('\n')}\nendcmap CMapName currentdict /CMap defineresource pop end end`));
      obj(6, `<</Title<feff${u16(T)}>/Producer(wkv)>>`);
      const max = offs.length, xr = len; let x = `xref\n0 ${max}\n0000000000 65535 f \n`;
      for (let i = 1; i < max; i++) x += offs[i] == null ? '0000000000 65535 f \n' : String(offs[i]).padStart(10, '0') + ' 00000 n \n';
      put(x + `trailer\n<</Size ${max}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${xr}\n%%EOF`);
      return new Blob(chunks, { type: 'application/pdf' });
    } finally { host.remove(); }
  }
  let pdfBusy = false;
  async function exportPdf(mode, btn) {
    if (pdfBusy) { toast('הקובץ הקודם עוד בהכנה, רגע אחד.'); return; }
    pdfBusy = true; endTextBurst(); if (btn) btn.classList.add('dis');
    try {
      toast('מכין את קובץ ה-PDF...', 60000); await nextPaint();
      const b = await buildPdf(mode, (i, n) => toast(`מכין את קובץ ה-PDF: עמוד ${i} מתוך ${n}`, 60000));
      download(fileBase() + ' - ' + modeName(mode) + '.pdf', b);
      toast(`קובץ ה-PDF ה${modeName(mode)} ירד לתיקיית ההורדות.`);
    } catch (e) {
      console.warn('[wkv] pdf', e);
      toast('לא הצלחתי להכין את הקובץ. אפשר ללחוץ "הדפסה" ולבחור שם "שמירה כ-PDF".', 9000);
    } finally { pdfBusy = false; if (btn) btn.classList.remove('dis'); }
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
  const BODY_FONT = 'David', SUM_FONT = 'Guttman Yad', HEAD_FONT = 'Guttman Mantova', SHORT_FONT = 'Times New Roman';
  const PAGE_W = 11906, PAGE_M = 1440, CW = PAGE_W - 2 * PAGE_M;   // רוחב אזור הטקסט בטוויפים
  const mm2tw = mm => Math.round(mm * 1440 / 25.4);
  // יישור: ב-RTL "start" הוא הצד הימני ו-"end" הצד השמאלי
  const JC = { r: 'start', c: 'center', l: 'end', j: 'both' };
  const jcOf = (al, def) => JC[al] || JC[def];
  function rPr(o) {
    const f = o.font || BODY_FONT;
    let x = `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:hint="cs"/>`;
    if (o.b) x += '<w:b/><w:bCs/>';
    if (o.i) x += '<w:i/><w:iCs/>';
    if (o.c) x += `<w:color w:val="${o.c.slice(1).toUpperCase()}"/>`;
    if (o.cs) x += `<w:spacing w:val="${o.cs}"/>`;
    if (o.sz) x += `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>`;
    if (o.u) x += '<w:u w:val="single"/>';
    if (o.bdr) x += '<w:bdr w:val="single" w:sz="8" w:space="0" w:color="000000"/>';
    if (o.hl) x += `<w:shd w:val="clear" w:color="auto" w:fill="${o.hl.slice(1).toUpperCase()}"/>`;
    if (o.sup) x += '<w:vertAlign w:val="superscript"/>';
    x += '<w:rtl/>';
    return `<w:rPr>${x}</w:rPr>`;
  }
  const R = (t, o = {}) => `<w:r>${rPr(o)}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  function P(runs, o = {}) {
    let x = '';
    if (o.keepNext) x += '<w:keepNext/>';
    if (o.keepLines) x += '<w:keepLines/>';
    if (o.pbb) x += '<w:pageBreakBefore/>';
    if (o.bdr) {
      const sz = o.bdrSz || 8, sp = o.bdrSp == null ? 2 : o.bdrSp;
      x += '<w:pBdr>' + ['top', 'left', 'bottom', 'right'].map(s => `<w:${s} w:val="${o.bdr}" w:sz="${sz}" w:space="${sp}" w:color="000000"/>`).join('') + '</w:pBdr>';
    }
    x += '<w:bidi/>';
    x += `<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}"${o.line ? ` w:line="${o.line}" w:lineRule="${o.exact ? 'exact' : 'auto'}"` : ''}/>`;
    if (o.ind) x += `<w:ind w:left="${o.ind[0]}" w:right="${o.ind[1]}"${o.hang ? ` w:hanging="${o.hang}"` : ''}/>`;
    x += `<w:jc w:val="${o.jc || 'both'}"/>`;
    if (o.outline != null) x += `<w:outlineLvl w:val="${o.outline}"/>`;
    if (o.sect) x += o.sect;
    return `<w:p><w:pPr>${x}</w:pPr>${runs}</w:p>`;
  }
  // סיכום (רגיל או קצר) לוורד: מחזיר פסקאות { al, s } עם הריצות. בפתוח: התשובה (כולל המקף שלפניה) הופכת לקו.
  function sumParas(html, open, short) {
    const base = short ? { font: SHORT_FONT, sz: SHORT_PT * 2 } : { font: SUM_FONT, sz: SUM_PT * 2 };
    const fam = short ? SHORT_FONT_FAMILY : SUM_FONT_FAMILY, basePt = short ? SHORT_PT : SUM_PT;
    const nbw = pt => measure(' ', false, pt * 96 / 72, fam) || 3;
    const paras = open ? openSumParas(html) : parseRuns(html);
    return paras.map(p => {
      let s = '';
      p.runs.forEach(r => {
        const pt = r.sz || basePt;
        const o = Object.assign({}, base, { b: r.b, i: r.i, u: r.u, c: r.c, hl: r.hl }, r.sz ? { sz: r.sz * 2 } : {});
        if (!open || r.b || !r.t.trim()) { s += R(r.t, o); return; }
        const m = PUNCT.exec(r.t);
        if (!m[2].trim()) { s += R(r.t, o); return; }
        const sp = splitPre(m[1]);
        if (sp.lead) s += R(sp.lead, o);
        s += blankRuns(sp.dash + m[2], o, w => measure(w, false, pt * 96 / 72, fam), nbw(pt));
        if (m[3]) s += R(m[3], o);
      });
      return { al: p.al, cont: p.cont, s };
    });
  }
  /* כותרת שלב פתוחה: קו תחתון על רווחים קשיחים באורך הכותרת (נמדד באותו גופן וגודל), באותה פריסה כמו ב"סגור" */
  let _cvB = null;
  function measureBody(text, px, bold) {
    _cvB = _cvB || document.createElement('canvas').getContext('2d');
    _cvB.font = (bold ? 'bold ' : '') + px + 'px David,"David CLM","David Libre",serif';
    return _cvB.measureText(text).width;
  }
  function openHeadRuns(lbl, title, pt) {
    const px = pt * 96 / 72, nb = measureBody(' ', px, true) || 4, o = { sz: pt * 2, b: true };
    return R(lbl + ' ', o) + blankRuns(String(title).trim(), o, w => measureBody(w, px, true), nb);
  }
  // קו תשובה בוורד: כל מילה הופכת לרווחים קשיחים עם קו תחתון ברוחב המדויק שלה (הריווח בין התווים משלים את ההפרש),
  // ובין המילים רווח רגיל עם קו. כך וורד שובר את השורות באותם מקומות כמו בדף הסגור.
  function blankRuns(txt, o, width, nb) {
    return txt.split(/(\s+)/).filter(Boolean).map(w => {
      if (/^\s+$/.test(w)) return R(' \u200b', Object.assign({}, o, { u: true }));
      const px = width(w), n = Math.max(1, Math.round(px / nb));
      return R('\u00a0'.repeat(n), Object.assign({}, o, { u: true, cs: Math.round((px - n * nb) * 15 / n) }));
    }).join('');
  }
  function sqRun(k) { return R(k ? '\u00a0\u00a0' + k + '\u00a0\u00a0' : '\u00a0'.repeat(6), { b: true, sz: 24, bdr: true }); }
  let HID = 'rIdH';
  const SECT_COMMON = (cols, type) =>
    // סדר לפי הסכמה של OOXML: הפניות לכותרות קודם, אחר כך type, ואז pgSz (סדר שגוי גורם לוורד להתלונן על תוכן לא קריא)
    `<w:sectPr><w:headerReference w:type="default" r:id="${HID}"/><w:footerReference w:type="default" r:id="rIdF"/>${type ? `<w:type w:val="${type}"/>` : ''}` +
    `<w:pgSz w:w="${PAGE_W}" w:h="16838"/><w:pgMar w:top="1250" w:right="${PAGE_M}" w:bottom="1750" w:left="${PAGE_M}" w:header="450" w:footer="350" w:gutter="0"/>` +
    `${cols}<w:bidi/><w:rtlGutter/></w:sectPr>`;
  const COLS1 = '<w:cols w:space="708"/>', COLS2 = '<w:cols w:num="2" w:space="500"/>';
  function linePara(ln, open, extra) {
    const runs = lineRuns(ln);
    if (ln.hd) return P(runs.map(r => R(r.t, { b: true, i: r.i, u: r.u, c: r.c, hl: r.hl, sz: (r.sz || ln.sz || DEF_PT.head) * 2 })).join(''), Object.assign({ jc: jcOf(ln.al, 'c'), keepNext: true, before: 60, after: 60 }, extra || {}));
    const body = runs.map(r => R(r.t, { b: r.b, i: r.i, u: r.u, c: r.c, hl: r.hl, sz: (r.sz || ln.sz || DEF_PT.line) * 2 })).join('');
    if (ln.free) return P(body, Object.assign({ keepLines: true, after: 60, jc: jcOf(ln.al, 'j') }, extra || {}));
    return P(sqRun(open ? '' : fixK(ln.k)) + '<w:r><w:tab/></w:r>' + body, Object.assign({ keepLines: true, after: 60, ind: [480, 0], hang: 480, jc: jcOf(ln.al, 'j') }, extra || {}));
  }
  function mishnaParas() {
    if (!S.hasMishna) return [];   // בלי משנה: התיבה לא מופיעה בוורד
    const Wt = Math.min(CW, mm2tw(S.mw || MISHNA_MM)), pos = S.mpos || 'c', rest = CW - Wt;
    // בפסקה מימין לשמאל, left = הצד של ההתחלה (ימין)
    const start = pos === 'r' ? 0 : pos === 'l' ? rest : Math.round(rest / 2);
    const end = rest - start;
    const mb = { bdr: 'single', bdrSz: 8, bdrSp: 3, ind: [start, end], line: 240 };
    const sz = (S.msz || DEF_PT.mishna) * 2;
    const out = [P(R('מתני׳', { u: true, sz, font: SHORT_FONT }), Object.assign({ jc: 'center', keepNext: true }, mb))];
    S.mishna.forEach(l => out.push(P(R(l, { sz, font: SHORT_FONT }), Object.assign({ keepLines: true, jc: jcOf(S.mal, 'j') }, mb))));
    return out;
  }
  // טבלת סיכום קצר לוורד: אותה רשת, מיזוגים וצבעים. בפתוח תאי התשובה הופכים לקו באורך הטקסט.
  function tblXml(sm, open) {
    const t = sm.tbl, bd = n => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
    let x = `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${t.w || t.grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(bd).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${t.grid.map(g => `<w:gridCol w:w="${g}"/>`).join('')}</w:tblGrid>`;
    t.rows.forEach((row, ri) => {
      x += '<w:tr><w:trPr><w:cantSplit/></w:trPr>';
      let col = 0;
      row.cells.forEach(c => {
        const span = c.span || 1, w = t.grid.slice(col, col + span).reduce((a, b) => a + b, 0); col += span;
        let pr = `<w:tcW w:w="${w}" w:type="dxa"/>` + (span > 1 ? `<w:gridSpan w:val="${span}"/>` : '') + (c.vc ? '<w:vMerge/>' : c.rs > 1 ? '<w:vMerge w:val="restart"/>' : '') +
          (c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : '') + '<w:vAlign w:val="center"/>';
        let body = '';
        const pt = +c.sz || 12, fam = SHORT_FONT_FAMILY, nbw = measure(' ', false, pt * 96 / 72, fam) || 3;
        const paras = c.vc ? [] : parseRuns(c.html || '');
        if (!paras.length) paras.push({ al: '', runs: [] });
        paras.forEach(p => {
          let s = '';
          p.runs.forEach(r => {
            const o = { font: SHORT_FONT, sz: pt * 2, b: r.b, u: !!c.u };
            if (!(open && c.a)) { o.i = r.i; o.u = o.u || r.u; o.c = r.c; o.hl = r.hl; }
            s += (open && c.a) ? blankRuns(r.t, Object.assign({}, o, { u: true }), w => measure(w, r.b, pt * 96 / 72, fam), nbw) : R(r.t, o);
          });
          body += P(s, { jc: c.al === 'r' ? 'start' : 'center', keepNext: ri < t.rows.length - 1, keepLines: true });
        });
        x += `<w:tc><w:tcPr>${pr}</w:tcPr>${body}</w:tc>`;
      });
      x += '</w:tr>';
    });
    return x + '</w:tbl>';
  }
  function buildBody(open) {
    const parts = [];
    (S.top || []).forEach(ln => parts.push(linePara(ln, open)));
    mishnaParas().forEach(p => parts.push(p));
    (S.mid || []).forEach(ln => parts.push(linePara(ln, open)));
    parts.push(P(R(`נושא ${topicNum(S.number)} – ${S.title}`, { font: HEAD_FONT, sz: (S.tsz || DEF_PT.topic) * 2 }), { jc: jcOf(S.tal, 'c'), before: 280, after: 40, keepNext: true, outline: 0 }));
    const sect1 = { sect: SECT_COMMON(COLS1, null) };
    const pre = S.pre || [];
    parts.push(P(R(S.range, { sz: (S.rsz || DEF_PT.range) * 2 }), Object.assign({ jc: jcOf(S.ral, 'c'), after: 120 }, pre.length ? {} : sect1)));
    pre.forEach((ln, i) => parts.push(linePara(ln, open, i === pre.length - 1 ? sect1 : null)));
    const shorts = [];
    S.stages.forEach((st, si) => {
      const lbl = heNum(si + 1) + ']';
      const tsz = (st.tsz || DEF_PT.stitle);
      const hRuns = open ? openHeadRuns(lbl, st.title, tsz) : R(lbl + ' ' + st.title, { sz: tsz * 2, b: true });
      parts.push(P(hRuns, { jc: jcOf(st.tal, open ? 'r' : 'c'), keepNext: true, bdr: 'single', bdrSz: 12, bdrSp: 2, before: 120, after: 80, ind: [60, 60], outline: 1 }));
      const normal = [];
      st.sums.forEach(sm => { if (isShort(sm)) shorts.push(sm); else normal.push(sm); });
      const emitSums = n => normal.filter(sm => slotOf(st, sm) === n).forEach(sm => {
        const paras = sumParas(sm.html, open, false);
        const bx = { bdr: 'dashed', bdrSz: 8, bdrSp: 5, ind: [127, 127], line: 240, keepLines: true };
        parts.push(P(R(sm.name + ':', { font: SUM_FONT, b: true, sz: SUM_PT * 2 }), Object.assign({ keepNext: true, before: 40, jc: 'start' }, bx)));
        const lst = sm.list ? { ind: [bx.ind[0] + HANG_TW, bx.ind[1]], hang: HANG_TW } : null;
        paras.forEach((p, i) => parts.push(P((lst ? R(sm.list === 'num' ? (i + 1) + '.' : '•', { font: SUM_FONT, sz: SUM_PT * 2 }) + '<w:r><w:tab/></w:r>' : '') + p.s, Object.assign({ jc: jcOf(p.al, 'j') }, bx, lst))));
        parts.push(P('', { after: 120, line: 120 }));
      });
      st.lines.forEach((ln, li) => { emitSums(li); parts.push(linePara(ln, open)); });
      emitSums(st.lines.length);
    });
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    let final;
    if (shorts.length) {
      // סיכום קצר: אחרי שני הטורים, בטור אחד, תיבה מרובעת וממורכזת (6293 טוויפ = 11.1 ס"מ, כמו בקובץ של הרב)
      parts.push(P('', { line: 120, sect: SECT_COMMON(COLS2, 'continuous') }));
      const Wt = mm2tw(MISHNA_MM), side = Math.round((CW - Wt) / 2);
      const bx = { bdr: 'single', bdrSz: 12, bdrSp: 4, ind: [side, side], line: 240 };
      const flowShort = buildPages(open ? 'open' : 'closed', false).flowShort;   // נשבר בין עמודים רק כשגם במסך הוא נשבר
      shorts.forEach((sm, q) => {
        if (sm.tbl) { parts.push(tblXml(sm, open)); parts.push(P('', { line: 120 })); return; }
        const paras = sumParas(sm.html, open, true);
        parts.push(P(R(sm.name || 'סיכום קצר', { font: SHORT_FONT, u: true, sz: SHORT_PT * 2 }), Object.assign({ keepNext: true, jc: 'center', before: 120 }, bx)));
        const hang = sm.hang ? { ind: [bx.ind[0] + HANG_TW, bx.ind[1]], hang: HANG_TW } : null;
        let no = 0;
        paras.forEach((p, i) => {
          const o = { keepNext: !flowShort && i < paras.length - 1, keepLines: true, jc: jcOf(p.al, 'j') };
          if (p.cont) { parts.push(P(p.s, Object.assign(o, bx, { ind: [bx.ind[0] + (hang ? HANG_TW : 300), bx.ind[1]] }))); return; }
          no++;
          parts.push(P(R(sm.list === 'bul' ? (hang ? '•' : '• ') : (sm.num === 'dec' ? String(no) : heNum(no)) + (hang ? '.' : '. '), { font: SHORT_FONT, b: true, sz: SHORT_PT * 2 }) + (hang ? '<w:r><w:tab/></w:r>' : '') + p.s, Object.assign(o, bx, hang)));
        });
        if (q < shorts.length - 1) parts.push(P('', { after: 120, line: 120 }));
      });
      final = SECT_COMMON(COLS1, 'continuous');
    } else {
      // גם בלי סיכום קצר סוגרים את אזור שני הטורים, כדי שהטורים בעמוד האחרון יהיו מאוזנים כמו במסך
      parts.push(P('', { line: 20, exact: true, sect: SECT_COMMON(COLS2, 'continuous') }), P('', { line: 20, exact: true }));
      final = SECT_COMMON(COLS1, 'continuous');
    }
    return { parts, final };
  }
  const NSW = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  // מרווח שורות: מוכפל בכל הפסקאות של גוף הדף (לא בכותרות העליונה והתחתונה)
  function spacedXml(x) {
    const lh = S && LINE_SPACES.indexOf(S.lh) >= 0 ? +S.lh : 0;
    return !lh ? x : x.replace(/<w:spacing w:before="(\d+)" w:after="(\d+)"(?: w:line="(\d+)" w:lineRule="(\w+)")?\/>/g, (m, b, a, line, rule) =>
      rule === 'exact' ? m : `<w:spacing w:before="${b}" w:after="${a}" w:line="${Math.round((+line || 240) * lh)}" w:lineRule="auto"/>`);
  }
  function buildDocument(open) {
    const { parts, final } = buildBody(open);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NSW}><w:body>${spacedXml(parts.join(''))}${final}</w:body></w:document>`;
  }
  // כותרת העמוד לפי הקובץ של הרב: וקשרתם מעל טור א' (מימין), וכתבתם מעל טור ב' (משמאל), ובאמצע פרק ונושא (10, כתב עילי)
  function buildHeader() {
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const noB = '<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>';
    const cell = (w, inner) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${noB}<w:vAlign w:val="center"/></w:tcPr>${inner}</w:tc>`;
    // עמודות הצד צרות ככל שהמילים מאפשרות, כדי ששם הנושא לא יישבר. מילים ארוכות שהרב כתב: הרוחב הקודם
    const wd = Math.max((S.hw1 || 'וקשרתם').length, (S.hw2 || 'וכתבתם').length) <= 7 ? 1240 : 2000, mid = CW - 2 * wd, TW = CW;
    const sup = { sz: 20, font: HEAD_FONT };
    const c = P(R(S.chapter, sup), { jc: 'center' }) + P(R(`נושא ${topicNum(S.number)} – ${S.title}`, sup), { jc: 'center' });
    const word = (t, jc) => P(R(t, { font: HEAD_FONT, sz: 32 }), { jc });
    // בטבלה עם bidiVisual התא הראשון הוא הימני
    const tbl = `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${TW}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${wd}"/><w:gridCol w:w="${mid}"/><w:gridCol w:w="${wd}"/></w:tblGrid><w:tr>` +
      cell(wd, word(S.hw1 || 'וקשרתם', 'start')) + cell(mid, c) + cell(wd, word(S.hw2 || 'וכתבתם', 'end')) + '</w:tr></w:tbl>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${ns}>${tbl}${P('', { line: 120 })}</w:hdr>`;
  }
  // כותרת תחתונה לפי הקובץ של הרב: תיבת מקרא קטנה (10 ס"מ, ממורכזת) ומספר עמוד מתחתיה (שדה PAGE)
  function buildFooter() {
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const first = [['ד', 'חיה'], ['ק', 'ושיא'], ['ש', 'אלה'], ['ר', 'איה'], ['ת', 'ירוץ / תשובה'], ['מ', 'ימרא']];
    const l1 = first.map(([a, b], i) => R(a, { b: true, sz: 34 }) + R(b + (i < first.length - 1 ? ' ' : ''), { sz: 26 })).join('');
    const side = Math.round((CW - 5669) / 2);
    const box = { bdr: 'single', bdrSz: 6, bdrSp: 2, jc: 'center', ind: [side, side] };
    const fr = rPr({ sz: 22 });
    const num = `<w:p><w:pPr><w:bidi/><w:spacing w:before="40" w:after="0"/><w:jc w:val="center"/></w:pPr>` +
      `<w:r>${fr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${fr}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r>${fr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${fr}<w:t>1</w:t></w:r><w:r>${fr}<w:fldChar w:fldCharType="end"/></w:r></w:p>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${ns}>${P(l1, Object.assign({ keepNext: true }, box))}${P(R('כל שישנו בקשירה וישנו בכתיבה – זו תכלית ההבנה והידיעה!', { sz: 18 }), box)}${num}</w:ftr>`;
  }
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="David" w:hAnsi="David" w:cs="David"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="he-IL" w:eastAsia="he-IL" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl/><w:bidi/><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:bidi/><w:jc w:val="both"/></w:pPr></w:style></w:styles>`;
  const SETTINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="14"/></w:compat></w:settings>`;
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
  // שני כפתורים נפרדים (וורד סגור, וורד פתוח), כדי שהדפדפן לא יבקש אישור להורדות מרובות
  function exportWord(open) {
    download(fileBase() + (open ? ' - פתוח.docx' : ' - סגור.docx'), buildDocx(open));
    toast(open ? 'הופק קובץ וורד פתוח (לתלמיד).' : 'הופק קובץ וורד סגור (עם תשובות).');
  }

  /* ---------- חוברת אחת מכל הסוגיות: מפתח עניינים ומספרי עמודים רצופים (PDF ווורד, סגור ופתוח) ---------- */
  const TOC_ROWS = 30;   // שורות בעמוד מפתח אחד (כותרת פרק נספרת כשורה)
  async function loadAllSheets() {
    const r = await Store.list();
    if (!r.ok) throw new Error(r.error || 'לא הצלחתי לטעון את הרשימה');
    const seen = new Set(), pick = [], dups = [];
    r.data.forEach(x => {
      if (/\(העתק\)/.test(x.title || '')) return;   // עותקים שנוצרו בשכפול לא נכנסים לחוברת
      const p = parseTitle(x.title), key = p.ch < 900 ? p.mas + '|' + p.ch + '|' + p.no : x.id;
      if (seen.has(key)) { dups.push(x.title); return; }
      seen.add(key); pick.push(x);
    });
    const out = [], miss = [];
    let netMiss = 0;
    for (let i = 0; i < pick.length; i++) {
      // אחרי שניים שנכשלו מכישלון רשת עוצרים, כדי לא להמתין על כל הרשימה. דף עם מילים מוחלפות לא נספר לעצירה
      if (netMiss >= 2) { miss.push(...pick.slice(i).map(x => x.title || x.id)); break; }
      const g = await Store.get(pick[i].id);
      if (g.ok && g.data) out.push(normalize(JSON.parse(JSON.stringify(g.data))));
      else { miss.push(pick[i].title || pick[i].id); if (!g.masked) netMiss++; }
    }
    // דף עם מילים מוחלפות לא ייטען לעולם בלי לשנות את האתר: שואלים אם להכין את החוברת בלעדיו
    if (miss.length && (await askTwo('לא נטענו: ' + miss.join(', ') + '. להכין את החוברת בלעדיהן?', 'ביטול', 'להכין בלעדיהן'))) throw new Error('החוברת לא הוכנה.');
    if (!out.length) throw new Error('אין עדיין סוגיות שמורות');
    out.dups = dups;   // דפים נוספים באותו פרק ומספר, שלא נכללו
    return out;
  }
  // שורות המפתח, חלוקה לעמודי מפתח ומספרי העמודים. items: [{ d, np }]
  function tocLayout(items) {
    const rows = []; let lastCh = null;
    items.forEach((it, i) => {
      const d = it.d;
      if (d.chapter && d.chapter !== lastCh) { lastCh = d.chapter; rows.push({ c: d.chapter }); }
      rows.push({ t: `נושא ${topicNum(d.number)} – ${d.title}`, it, bm: 'wkvt' + (i + 1) });
    });
    const chunks = []; let cur = [];
    rows.forEach(r => {
      if (cur.length >= TOC_ROWS) { const tail = cur[cur.length - 1].c != null ? [cur.pop()] : []; chunks.push(cur); cur = tail; }
      cur.push(r);
    });
    if (cur.length) chunks.push(cur);
    let p = chunks.length + 1;
    rows.forEach(r => { if (r.it) { r.p = p; p += r.it.np; } });
    return { chunks, total: p - 1 };
  }
  function tocPageEl(rows, first) {
    const el = document.createElement('div'); el.className = 'sheet pg toc';
    el.innerHTML = `<div class="toc-t"${first ? '' : ' style="margin-top:40pt"'}>${first ? 'מפתח עניינים' : 'מפתח עניינים (המשך)'}</div>` +
      rows.map(r => r.c != null ? `<div class="toc-c">${esc(r.c)}</div>` : `<div class="toc-r"><span class="tt">${esc(r.t)}</span><span class="td"></span><span class="tn">${r.p}</span></div>`).join('');
    return el;
  }
  async function bookletPages(mode) {
    const all = await loadAllSheets(), S0 = S, items = [];
    try {
      all.forEach(d => { S = d; items.push({ d, pages: buildPages(mode, false).pages }); });
    } finally { S = S0; }
    items.forEach(it => { it.np = it.pages.length; });
    const lay = tocLayout(items), toc = lay.chunks.map((c, i) => tocPageEl(c, !i));
    let n = lay.chunks.length;
    items.forEach(it => it.pages.forEach(pg => { n++; const g = pg.querySelector('.pgnum'); if (g) g.textContent = n; }));
    return { pages: toc.concat(...items.map(it => it.pages)), count: items.length };
  }
  let bookBusy = false;
  async function exportBookletPdf(mode, btn) {
    if (bookBusy) { toast('החוברת הקודמת עוד בהכנה, רגע אחד.'); return; }
    bookBusy = true; if (btn) btn.classList.add('dis');
    try {
      toast('אוסף את כל הסוגיות לחוברת...', 600000); await nextPaint();
      const bp = await bookletPages(mode);
      const nm = 'וקשרתם וכתבתם - חוברת - ' + modeName(mode);
      const b = await buildPdf(mode, (i, n) => toast(`מכין את החוברת: עמוד ${i} מתוך ${n}`, 600000), bp, nm);
      download(nm + '.pdf', b);
      toast(`חוברת ה-PDF ה${modeName(mode)} ירדה לתיקיית ההורדות (${bp.count} סוגיות, ${bp.pages.length} עמודים).`, 9000);
    } catch (e) {
      console.warn('[wkv] booklet pdf', e);
      toast('לא הצלחתי להכין את החוברת: ' + (e && e.message ? e.message : e), 9000);
    } finally { bookBusy = false; if (btn) btn.classList.remove('dis'); }
  }
  function pageRef(bm, n) {
    const fr = rPr({ sz: 24 });
    return `<w:r>${fr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${fr}<w:instrText xml:space="preserve"> PAGEREF ${bm} \\h </w:instrText></w:r><w:r>${fr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${fr}<w:t>${n}</w:t></w:r><w:r>${fr}<w:fldChar w:fldCharType="end"/></w:r>`;
  }
  function tocTbl(rows) {
    const w2 = 1100, w1 = CW - w2, dot = '<w:bottom w:val="dotted" w:sz="4" w:space="0" w:color="888888"/>';
    const body = rows.map(r => {
      if (r.c != null) return `<w:tr><w:tc><w:tcPr><w:tcW w:w="${CW}" w:type="dxa"/><w:gridSpan w:val="2"/></w:tcPr>${P(R(r.c, { b: true, sz: 26 }), { jc: 'start', before: 160, after: 20, keepNext: true })}</w:tc></w:tr>`;
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${w1}" w:type="dxa"/><w:tcBorders>${dot}</w:tcBorders></w:tcPr>${P(R(r.t, { sz: 24 }), { jc: 'start', before: 30, after: 30, ind: [200, 0] })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="${w2}" w:type="dxa"/><w:tcBorders>${dot}</w:tcBorders></w:tcPr>${P(pageRef(r.bm, r.p), { jc: 'end', before: 30, after: 30 })}</w:tc></w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${CW}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${w1}"/><w:gridCol w:w="${w2}"/></w:tblGrid>${body}</w:tbl>`;
  }
  async function buildBookletDocx(open) {
    const mode = open ? 'open' : 'closed', all = await loadAllSheets(), S0 = S, HID0 = HID;
    try {
      const items = all.map(d => { S = d; return { d, np: buildPages(mode, false).pages.length }; });
      const lay = tocLayout(items), parts = [], hdrs = [];
      lay.chunks.forEach((c, i) => {
        parts.push(P(R(i ? 'מפתח עניינים (המשך)' : 'מפתח עניינים', { font: HEAD_FONT, sz: 40 }), { jc: 'center', before: i ? 0 : 400, after: 300, pbb: !!i }));
        parts.push(tocTbl(c));
      });
      const tocSect = `<w:sectPr><w:pgSz w:w="${PAGE_W}" w:h="16838"/><w:pgMar w:top="1250" w:right="${PAGE_M}" w:bottom="1750" w:left="${PAGE_M}" w:header="450" w:footer="350" w:gutter="0"/><w:cols w:space="708"/><w:bidi/><w:rtlGutter/></w:sectPr>`;
      parts.push(P('', { line: 20, exact: true, sect: tocSect }));
      let final = '';
      items.forEach((it, i) => {
        S = it.d; HID = 'rIdH' + (i + 1);
        hdrs.push(buildHeader());
        const b = buildBody(open);
        const ti = b.parts.findIndex(x => x.indexOf('<w:outlineLvl w:val="0"/>') > -1);
        if (ti > -1) b.parts[ti] = b.parts[ti].replace('</w:pPr>', `</w:pPr><w:bookmarkStart w:id="${i + 1}" w:name="wkvt${i + 1}"/>`).replace(/<\/w:p>$/, `<w:bookmarkEnd w:id="${i + 1}"/></w:p>`);
        b.parts.forEach(x => parts.push(spacedXml(x)));
        if (i < items.length - 1) parts.push(P('', { line: 20, exact: true, sect: b.final })); else final = b.final;
      });
      const hct = hdrs.map((_, i) => `<Override PartName="/word/header${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>`).join('');
      const hrel = hdrs.map((_, i) => `<Relationship Id="rIdH${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header${i + 1}.xml"/>`).join('');
      const files = [
        { name: '[Content_Types].xml', data: CT.replace(/<Override PartName="\/word\/header1\.xml"[^>]*\/>/, hct) }, { name: '_rels/.rels', data: RELS },
        { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NSW}><w:body>${parts.join('')}${final}</w:body></w:document>` },
        { name: 'word/_rels/document.xml.rels', data: DOCRELS.replace(/<Relationship Id="rIdH"[^>]*\/>/, hrel) },
        { name: 'word/styles.xml', data: STYLES }, { name: 'word/settings.xml', data: SETTINGS }, { name: 'word/footer1.xml', data: buildFooter() }
      ].concat(hdrs.map((h, i) => ({ name: `word/header${i + 1}.xml`, data: h })));
      return { blob: zipStore(files), count: items.length, pages: lay.total };
    } finally { S = S0; HID = HID0; }
  }
  async function exportBookletWord(open, btn) {
    if (bookBusy) { toast('החוברת הקודמת עוד בהכנה, רגע אחד.'); return; }
    bookBusy = true; if (btn) btn.classList.add('dis');
    try {
      toast('אוסף את כל הסוגיות לחוברת...', 600000); await nextPaint();
      const r = await buildBookletDocx(open);
      download('וקשרתם וכתבתם - חוברת - ' + modeName(open ? 'open' : 'closed') + '.docx', r.blob);
      toast(`חוברת הוורד ה${open ? 'פתוחה' : 'סגורה'} ירדה לתיקיית ההורדות (${r.count} סוגיות, בערך ${r.pages} עמודים).`, 9000);
    } catch (e) {
      console.warn('[wkv] booklet word', e);
      toast('לא הצלחתי להכין את החוברת: ' + (e && e.message ? e.message : e), 9000);
    } finally { bookBusy = false; if (btn) btn.classList.remove('dis'); }
  }
  /* ---------- דף סיכומים נפרד, בסדר של "סדורה משנתו" ---------- */
  const SUMS_NAMES = { sum: 'הסיכומים', short: 'הסיכומים הקצרים', all: 'כל הסיכומים' };
  function sumsOf(st, which) { return (st.sums || []).filter(sm => which === 'all' || (which === 'short') === isShort(sm)); }
  // open (לתלמידים): כמו בוורד הפתוח של הדף. כותרת השלב והתשובות הופכות לקו (openHeadRuns, sumParas, tblXml), ולכן השלבים גם לא בתוכן העניינים
  function sumsDocx(all, which, open) {
    const items = all.map(d => ({ d, stages: (d.stages || []).map((st, si) => ({ st, si, sums: sumsOf(st, which) })).filter(x => x.sums.length) })).filter(x => x.stages.length);
    if (!items.length) throw new Error('אין עדיין ' + SUMS_NAMES[which] + ' בסוגיות השמורות');
    const toc = [], body = []; let bm = 0, lastCh = null, tocCh = null;
    const mark = (p, id) => p.replace('</w:pPr>', `</w:pPr><w:bookmarkStart w:id="${id}" w:name="wkvs${id}"/>`).replace(/<\/w:p>$/, `<w:bookmarkEnd w:id="${id}"/></w:p>`);
    const entry = (text, id, lvl) => toc.push(P(R(text, { sz: lvl ? 22 : 24, b: !lvl }) + '<w:r><w:tab/></w:r>' + pageRef('wkvs' + id, ''), { jc: 'start', before: lvl ? 0 : 80, ind: [lvl ? 400 : 0, 0] }).replace('<w:bidi/>', `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${CW}"/></w:tabs><w:bidi/>`));
    items.forEach(({ d, stages }) => {
      if (d.chapter && d.chapter !== lastCh) {
        lastCh = d.chapter;
        body.push(P(R(d.chapter, { font: HEAD_FONT, sz: 36 }), { jc: 'center', before: 360, after: 120, keepNext: true, outline: 0 }));
      }
      if (d.chapter && d.chapter !== tocCh) { tocCh = d.chapter; toc.push(P(R(d.chapter, { font: HEAD_FONT, sz: 28 }), { jc: 'start', before: 200, keepNext: true })); }
      const title = `נושא ${topicNum(d.number)} – ${d.title}`;
      bm++;
      body.push(mark(P(R(title, { font: HEAD_FONT, sz: 30 }), { jc: 'center', before: 280, after: 40, keepNext: true, outline: 1 }), bm));
      entry(title, bm, 0);
      if (d.range) body.push(P(R(d.range, { sz: 22 }), { jc: 'center', after: 100, keepNext: true }));
      stages.forEach(({ st, si, sums }) => {
        // בסיכומים הקצרים בלבד אין כותרת שלב (לא מעל הסיכומים ולא בתוכן העניינים): כך ביקש הרב לינצ'נר
        if (which !== 'short') {
          const head = heNum(si + 1) + '] ' + (st.title || '');
          bm++;
          const hRuns = open ? openHeadRuns(heNum(si + 1) + ']', st.title || '', 13) : R(head, { b: true, sz: 26 });
          body.push(mark(P(hRuns, { jc: 'start', before: 160, after: 60, keepNext: true, outline: 2 }), bm));
          if (!open) entry(head, bm, 1);
        }
        sums.forEach(sm => {
          const nm = sm.name || (isShort(sm) ? 'סיכום קצר' : 'סיכום');
          body.push(P(R(nm, { b: true, sz: 24 }), { jc: 'start', before: 80, keepNext: true }));   // תמיד כותרת: בלי זה סיכום בשם ברירת מחדל נראה כאילו יש לו את הכותרת של הסיכום שלפניו
          if (sm.tbl) { body.push(tblXml(sm, !!open), P('', { line: 120 })); return; }
          let no = 0;
          const paras = open ? sumParas(sm.html, true, isShort(sm))
            : parseRuns(sm.html).map(p => ({ al: p.al, cont: p.cont, s: p.runs.map(r => R(r.t, { b: r.b, i: r.i, u: r.u, c: r.c, hl: r.hl, sz: 24 })).join('') }));
          paras.forEach(p => {
            const txt = p.s;
            if (p.cont) { body.push(P(txt, { jc: jcOf(p.al, 'j'), after: 40, ind: [HANG_TW, 0] })); return; }
            no++;
            const mk = sm.num === 'dec' || sm.list === 'num' ? no + '.' : '•';
            body.push(P(R(mk, { sz: 24 }) + '<w:r><w:tab/></w:r>' + txt, { jc: jcOf(p.al, 'j'), after: 40, ind: [HANG_TW, 0], hang: HANG_TW }));
          });
        });
      });
    });
    const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="${PAGE_W}" w:h="16838"/><w:pgMar w:top="1250" w:right="${PAGE_M}" w:bottom="1400" w:left="${PAGE_M}" w:header="450" w:footer="350" w:gutter="0"/><w:cols w:space="708"/><w:bidi/><w:rtlGutter/></w:sectPr>`;
    const headTxt = 'וקשרתם וכתבתם – ' + SUMS_NAMES[which];
    const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NSW}>${P(R(headTxt, { font: HEAD_FONT, sz: 24 }), { jc: 'center' })}</w:hdr>`;
    const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NSW}>${P('<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>', { jc: 'center' })}</w:ftr>`;
    const tocHead = P(R('תוכן העניינים', { font: HEAD_FONT, sz: 40 }), { jc: 'center', after: 200 });
    const first = P('', { pbb: true, line: 20, exact: true });
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NSW}><w:body>${tocHead}${toc.join('')}${first}${body.join('')}${sect}</w:body></w:document>`;
    const files = [
      { name: '[Content_Types].xml', data: CT }, { name: '_rels/.rels', data: RELS },
      { name: 'word/document.xml', data: doc }, { name: 'word/_rels/document.xml.rels', data: DOCRELS },
      { name: 'word/styles.xml', data: STYLES }, { name: 'word/settings.xml', data: SETTINGS.replace('<w:defaultTabStop', '<w:updateFields w:val="true"/><w:defaultTabStop') },
      { name: 'word/header1.xml', data: header }, { name: 'word/footer1.xml', data: footer }
    ];
    return { blob: zipStore(files), count: items.length, xml: doc };
  }
  // הגופנים חייבים להיות טעונים לפני שמודדים את אורך קו ההשלמה
  async function loadSumFonts() {
    if (!document.fonts) return;
    const all = [SUM_FONT_FAMILY, SHORT_FONT_FAMILY, 'David,"David CLM","David Libre",serif'];
    const jobs = [].concat(...all.map(f => ['', 'bold '].map(w => document.fonts.load(w + '12px ' + f, 'אבג').catch(() => {}))));
    await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, 4000))]);
  }
  async function exportSumsWord(sel, which, open, dups) {
    try {
      if (open) await loadSumFonts();
      const r = sumsDocx(sel, which, open);
      download('וקשרתם וכתבתם - ' + SUMS_NAMES[which] + (open ? ' - פתוח' : '') + '.docx', r.blob);
      toast(`${SUMS_NAMES[which]} ירדו לתיקיית ההורדות (${r.count} סוגיות). כשוורד שואל אם לעדכן שדות, לוחצים "כן". אם מספרי העמודים בתוכן לא נכונים: Ctrl+A ואז F9.`
        + (dups.length ? ' שימו לב, לא נכללו דפים כפולים: ' + dups.join(', ') + '.' : ''), dups.length ? 25000 : 14000);
    } catch (e) {
      console.warn('[wkv] sums', e);
      toast('לא הצלחתי להכין את הקובץ: ' + (e && e.message ? e.message : e), 9000);
    }
  }
  // הסיכומים להדפסה: אותן תיבות שבדף עצמו (sumHtml). בפתוח אותם קווי השלמה שבדף (blankAnswers)
  function sumsPrintHtml(items, which, open) {
    let h = `<div class="sumsdoc"><div class="sd-h">${esc('וקשרתם וכתבתם – ' + SUMS_NAMES[which])}</div>`, lastCh = null;
    items.forEach(d => {
      if (d.chapter && d.chapter !== lastCh) { lastCh = d.chapter; h += `<div class="sd-ch">${esc(d.chapter)}</div>`; }
      h += `<div class="sd-tp">נושא ${esc(topicNum(d.number))} – ${esc(d.title)}</div>` + (d.range ? `<div class="sd-rg">${esc(d.range)}</div>` : '');
      (d.stages || []).forEach((st, si) => {
        const sums = sumsOf(st, which);
        if (!sums.length) return;
        // בסיכומים הקצרים בלבד בלי כותרת שלב (כמו בוורד)
        if (which !== 'short') h += `<h2 class="sh"><span class="lbl">${heNum(si + 1)}]</span><span${open ? ' class="otitle"' : ''}>${esc(st.title || '')}</span></h2>`;
        sums.forEach(sm => { h += sumHtml(sm, 0, si, open, '', false); });
      });
    });
    return h + '</div>';
  }
  const SUMS_PAGE_CSS = '@page{size:A4;margin:14mm 14mm 16mm;@bottom-center{content:counter(page);font:11pt "David Libre",David,serif}}';
  async function printSums(items, which, open) {
    endTextBurst();
    await loadSumFonts();
    if (view !== 'list') return;
    closePreview();
    const bg = document.createElement('div'); bg.id = 'wkv-print-host'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-label', 'תצוגה לפני הדפסה');
    bg.innerHTML = `<div class="pv-bar"><b>תצוגה לפני הדפסה</b><span class="pv-n">${open ? 'פתוח לתלמידים' : 'סגור (עם תשובות)'}, סוגיות: ${items.length}</span><span class="pv-sp"></span>` +
      `<button class="pv-main" data-pv="print">הדפסה</button><button data-pv="close">סגירה</button>` +
      `<div class="pv-help"><b>לשמירה כקובץ PDF:</b> בחלון ההדפסה, בשורה של המדפסת, בוחרים "שמירה כ-PDF".</div></div>` +
      `<div class="pv-pages wkv-root wkv-out mode-${open ? 'open' : 'closed'}"></div>`;
    document.body.appendChild(bg); document.body.classList.add('wkv-pv-open');
    PV = { bg, mode: open ? 'open' : 'closed', page: SUMS_PAGE_CSS };
    bg.querySelector('[data-pv="print"]').onclick = () => printNow();
    bg.querySelector('[data-pv="close"]').onclick = closePreview;
    const box = bg.querySelector('.pv-pages');
    box.innerHTML = sumsPrintHtml(items, which, open);
    if (open) blankAnswers(box);   // מיד, בלי המתנה: שלא יהיה רגע שבו אפשר להדפיס את התשובות
    await nextPaint();
    if (PV && PV.bg === bg) printNow();
  }
  // חלון הבחירה: אילו סוגיות, סגור או פתוח, ואז וורד או הדפסה
  let SUMS_WIN = null;
  function closeSums() { if (SUMS_WIN) { SUMS_WIN.remove(); SUMS_WIN = null; } }
  document.addEventListener('keydown', e => { if (SUMS_WIN && e.key === 'Escape') closeSums(); });
  window.addEventListener('hashchange', closeSums);
  function sumsDialog(all, which) {
    const items = all.filter(d => (d.stages || []).some(st => sumsOf(st, which).length));
    if (!items.length) throw new Error('אין עדיין ' + SUMS_NAMES[which] + ' בסוגיות השמורות');
    closeSums();
    let lastCh = null, list = '';
    items.forEach((it, i) => {
      const ch = it.chapter || 'אחר';
      if (ch !== lastCh) { lastCh = ch; list += `<div class="wk-chh">${esc(ch)}</div>`; }
      list += `<label><input type="checkbox" data-i="${i}" checked><span>נושא ${esc(topicNum(it.number))} – ${esc(it.title)}</span></label>`;
    });
    const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
    d.innerHTML = `<div class="wk-modal wk-sums" role="dialog" aria-label="הורדה והדפסה של סיכומים"><h3>הורדה והדפסה: ${SUMS_NAMES[which]}</h3>` +
      `<div class="sd-kind"><label><input type="radio" name="wksd" value="closed" checked><span>סגור (עם התשובות)</span></label><label><input type="radio" name="wksd" value="open"><span>פתוח לתלמידים (קו להשלמה)</span></label></div>` +
      `<div class="sd-tools"><button data-a="all">סמן הכול</button><button data-a="none">נקה</button><span class="sd-n"></span></div>` +
      `<div class="sd-list">${list}</div>` +
      (all.dups && all.dups.length ? `<div class="sd-note">לא נכללו דפים כפולים: ${esc(all.dups.join(', '))}</div>` : '') +
      `<div class="wk-actions"><button class="wk-ok" data-a="word">הורדת וורד</button><button class="wk-ok" data-a="print">הדפסה</button><button data-a="close">סגירה</button></div></div>`;
    const boxes = Array.from(d.querySelectorAll('input[type=checkbox]'));
    const picked = () => boxes.filter(x => x.checked).map(x => items[+x.dataset.i]);
    const count = () => {
      const n = picked().length;
      d.querySelector('.sd-n').textContent = `נבחרו ${n} מתוך ${items.length}`;
      d.querySelectorAll('[data-a=word],[data-a=print]').forEach(b => { b.disabled = !n; });
    };
    d.onchange = count;
    d.onclick = e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'all' || a === 'none') { boxes.forEach(x => { x.checked = a === 'all'; }); count(); return; }
      const sel = picked(), open = d.querySelector('input[name=wksd]:checked').value === 'open';
      closeSums();
      if (a === 'word') exportSumsWord(sel, which, open, all.dups || []);
      else if (a === 'print') printSums(sel, which, open);
    };
    document.body.appendChild(d); SUMS_WIN = d; count();
  }
  async function exportSums(which, btn) {
    if (bookBusy) { toast('הקובץ הקודם עוד בהכנה, רגע אחד.'); return; }
    bookBusy = true; if (btn) btn.classList.add('dis');
    try {
      toast('אוסף את הסיכומים מכל הסוגיות...', 600000); await nextPaint();
      const all = await loadAllSheets();
      document.querySelectorAll('.wk-toast').forEach(x => x.remove());
      if (view === 'list') sumsDialog(all, which);
    } catch (e) {
      console.warn('[wkv] sums', e);
      toast('לא הצלחתי להכין את הקובץ: ' + (e && e.message ? e.message : e), 9000);
    } finally { bookBusy = false; if (btn) btn.classList.remove('dis'); }
  }
  // לבדיקות: מחזיר את ה-XML של הוורד
  window.__wkvDocx = { sums: sumsDocx, booklet: bookletPages, bookletDocx: buildBookletDocx, pages: buildPages, pdf: buildPdf, build: buildDocument, header: buildHeader, footer: buildFooter, docx: buildDocx, getS: () => S };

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
    const number = numStore(m ? m[1] : ''), title = m ? m[2] : full;   // גרש מיותר אחרי מספר בן כמה אותיות מתוקן כאן (numStore)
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
    return normalize({ book: 'וקשרתם וכתבתם', chapter: chapterFromFile || (S && S.chapter ? S.chapter : "פרק א'"), number, title, range, hasMishna: mishna.length > 0, mishna, stages });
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
  function setMode(m) { closeFind(); MODE = m; render(); }

  function showEditor(data, rec) {
    OPEN_SEQ++;   // טעינה שעוד ממתינה לא תחליף את העורך הזה
    // הטיימר של הסוגיה הקודמת מתבטל: הוא לא ימשיך לכתוב את התוכן החדש לרשומה הלא נכונה
    clearTimeout(saveTimer); saveTimer = null;
    clearTimeout(txtTimer); txtTimer = null; TXT_BASE = null;
    UNDO = []; REDO = [];
    if (rec && rec.id && !rec.nover) rec.ver = verOf(data);
    S = normalize(data); CUR = rec; MODE = 'closed'; view = 'editor'; ACT = { kind: "", r: "st", si: -1, li: -1, xi: -1 }; LASTRANGE = null; INS_POS = "below";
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
    // מקובצים לפי פרק: כותרת פרק קטנה, ובכל שורה רק "נושא ..." (בלי לחזור על שם הפרק)
    let h = '', lastCh = null;
    NAVLIST.forEach(x => {
      const p = parseTitle(x.title);
      const grp = p.ch < UNKNOWN_NO ? p.mas + '|' + p.ch : 'אחר';
      if (grp !== lastCh) { lastCh = grp; h += `<div class="nv-ch">${esc(p.ch < UNKNOWN_NO ? p.chapterText : 'אחר')}</div>`; }
      h += `<button class="nv-item${CUR && CUR.id === x.id ? ' on' : ''}" data-id="${esc(x.id)}" title="${esc(x.title)}">${esc(p.topicText || x.title)}</button>`;
    });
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
    let ok = true;
    // כל עוד השמירה מצליחה ובינתיים הוקלד עוד, שומרים שוב (עד כמה סבבים)
    for (let i = 0; i < 6 && dirty && ok; i++) {
      while (saving) await new Promise(r => setTimeout(r, 80));
      if (!dirty) break;
      ok = !!(await doSave());
      while (saving) await new Promise(r => setTimeout(r, 80));
      clearTimeout(saveTimer); saveTimer = null; pendingSave = false;
    }
    if (!dirty) return true;
    if (!ok && confirm('השמירה לא הצליחה. לעבור בכל זאת ולוותר על השינוי האחרון?')) return true;
    scheduleSave();   // נשארים בדף: השמירה האוטומטית ממשיכה
    if (ok) toast('עדיין מקלידים, ולכן נשארנו בדף. לוחצים שוב כשמסיימים.', 4000);
    return false;
  }
  // פתיחת דף: כישלון שאפשר לנסות שוב מציג "נסה שוב"; שאר הכישלונות כמו היום (alert). מחזיר את הדף, או null.
  // אם בזמן הטעינה עברו למסך אחר, או נבחר דף אחר (seq השתנה), התשובה נזרקת בשקט ולא נשאלת שאלה על דף שכבר לא רלוונטי
  async function getPage(id, pre, seq = OPEN_SEQ) {
    const here = () => seq === OPEN_SEQ && ROOT && ROOT.isConnected && ROOT.querySelector('.wkv-root');
    for (;;) {
      const g = await Store.get(id, { open: true });
      if (!here()) return null;
      if (g.ok) return g;
      if (!g.retry) { alert(pre + g.error); return null; }
      const again = await askTwo(pre + g.error, 'נסה שוב', 'ביטול');
      if (!again || !here()) return null;
    }
  }
  async function openFromNav(id) {
    const seq = ++OPEN_SEQ;   // פתיחה חדשה מבטלת טעינה קודמת שעוד ממתינה
    if (CUR && CUR.id === id && !CUR.stale) return;   // חזרה לדף הנוכחי מבטלת את הטעינה שמחכה
    if (!(await flush())) return;
    if (seq !== OPEN_SEQ) return;
    const g = await getPage(id, 'לא הצלחתי לפתוח: ');
    if (!g || seq !== OPEN_SEQ) return;
    if (!(await flush())) return;   // מה שהוקלד בדף הנוכחי בזמן ההמתנה נשמר לפני המעבר
    if (seq !== OPEN_SEQ) return;
    dirty = false;
    const row = NAVLIST.find(x => x.id === id);
    showEditor(g.data, { id, title: row ? row.title : '' });
  }
  async function newFromNav() {
    if (!(await flush())) return;
    const v = await newSugyaDialog();
    if (!v) return;
    if (!(await flush())) return;   // מה שהוקלד בזמן שהחלון היה פתוח
    dirty = false;
    showEditor(newSugyaData(v.chapter, v.number, v.title), { id: null, title: '' });
    scheduleSave();   // הדף החדש נשמר מיד, עם הכותרות שנבחרו
    if (v.msg) toast(v.msg, 6000);
  }
  // בחירת מסכת ופרק בשני תפריטים. מחזיר פונקציה שממלאת מחדש את הפרקים
  function bindPlace(masSel, chSel, shas, mas, ch) {
    shas = withBk(shas);
    const cur = shas.find(x => x[1] === mas) || shas.find(x => x[1] === BK_NAME) || shas[0];
    masSel.innerHTML = shas.map(([k, he]) => `<option value="${k}"${k === cur[0] ? ' selected' : ''}>${esc(he)}</option>`).join('');
    const fill = def => {
      const m = shas.find(x => x[0] === masSel.value) || shas[0];
      chSel.innerHTML = m[2].map(([n, nm]) => `<option value="${n}"${n === def ? ' selected' : ''}>פרק ${esc(topicNum(heNum(n)))} – ${esc(nm)}</option>`).join('');
    };
    fill(ch);
    return { fill, name: () => (shas.find(x => x[0] === masSel.value) || shas[0])[1] };
  }
  // "סוגיה חדשה": שואלים איזו מסכת, פרק ונושא, ואז נפתח דף חדש עם הכותרות האלה. opts: כיתובים אחרים (לחלוקת נושא)
  async function newSugyaDialog(opts) {
    opts = opts || {};
    const place = S ? curPlace() : { mas: BK_NAME, ch: 1 };
    const [r, shas] = await Promise.all([Store.list(), loadShas()]);
    const rows = r.ok ? r.data : [];
    const nextNum = (mas, ch) => { let mx = 0; rows.forEach(x => { const p = parseTitle(x.title); if (p.mas === mas && p.ch === ch && p.no < 900) mx = Math.max(mx, p.no); }); return mx + 1; };
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
      d.innerHTML = `<div class="wk-modal"><h3>${esc(opts.heading || 'סוגיה חדשה')}</h3>
        <div style="font-size:.88rem;color:#5f6f7e">${esc(opts.hint || 'בוחרים באיזו מסכת, פרק ונושא נמצאת הסוגיה. ייפתח דף חדש עם הכותרות האלה.')}</div>
        <label for="wkNsMas">איזו מסכת?</label><select id="wkNsMas"></select>
        <label for="wkNsCh">איזה פרק?</label><select id="wkNsCh"></select>
        <label for="wkNsNo">איזה נושא? (מספר באותיות, למשל י"ח)</label><input id="wkNsNo">
        <label for="wkNsTitle">שם הנושא (אפשר להשאיר ריק ולמלא בדף)</label><input id="wkNsTitle" placeholder="למשל: מהו האב ששמו מבעה">
        <div class="wk-actions"><button class="wk-ok" id="wkNsOk">${esc(opts.ok || 'פתח דף חדש')}</button><button id="wkNsCancel">ביטול</button></div></div>`;
      document.body.appendChild(d);
      const masSel = d.querySelector('#wkNsMas'), chSel = d.querySelector('#wkNsCh'), no = d.querySelector('#wkNsNo');
      const pl = bindPlace(masSel, chSel, shas, place.mas, place.ch);
      const fillNo = () => { no.value = numStore(heNum(nextNum(pl.name(), +chSel.value))); };
      fillNo(); chSel.onchange = fillNo; masSel.onchange = () => { pl.fill(1); fillNo(); };
      const done = v => { d.remove(); res(v); };
      d.querySelector('#wkNsCancel').onclick = () => done(null);
      d.addEventListener('click', e => { if (e.target === d) done(null); });
      d.querySelector('#wkNsOk').onclick = () => {
        const titleIn = clean(d.querySelector('#wkNsTitle').value);
        const rr = resolveNumberInput(no.value, titleIn);
        done({ chapter: chapterLabel(pl.name(), +chSel.value), number: rr.num === null ? '' : numStore(rr.num), title: rr.title !== null ? rr.title : titleIn, msg: rr.msg });
      };
      d.querySelector('#wkNsTitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); spaceAtCaret(e.target); } });
      no.focus();
    });
  }
  // חלון "עריכת כותרת": פרק, מספר נושא, שם הנושא והמילים בשני הצדדים. מחזיר את הערכים, או null בביטול
  function titleDialog(cur) {
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'wk-modal-bg wkv-root';
      d.innerHTML = `<div class="wk-modal"><h3>עריכת כותרת</h3>
        <div style="font-size:.88rem;color:#5f6f7e">השינוי נשמר מיד, ואפשר לבטל אותו עם Ctrl+Z.</div>
        <label for="wkTdCh">פרק</label><input id="wkTdCh" value="${esc(cur.chapter || '')}">
        <label for="wkTdNo">מספר הנושא (למשל ה' או י"ח)</label><input id="wkTdNo" value="${esc(topicNum(cur.number))}">
        <label for="wkTdTi">שם הנושא</label><input id="wkTdTi" value="${esc(cur.title === DEFAULT_TITLE ? '' : (cur.title || ''))}">
        <label for="wkTdH1">מילה בצד ימין (בדרך כלל וקשרתם)</label><input id="wkTdH1" value="${esc(cur.hw1 || 'וקשרתם')}">
        <label for="wkTdH2">מילה בצד שמאל (בדרך כלל וכתבתם)</label><input id="wkTdH2" value="${esc(cur.hw2 || 'וכתבתם')}">
        <div class="wk-actions" style="margin-top:12px"><button class="wk-ok" id="wkTdOk">שמירה</button><button id="wkTdCancel">ביטול</button></div></div>`;
      document.body.appendChild(d);
      const done = v => { d.remove(); res(v); };
      d.querySelectorAll('#wkTdCh,#wkTdTi,#wkTdH1,#wkTdH2').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); spaceAtCaret(i); } }));
      d.querySelector('#wkTdCancel').onclick = () => done(null);
      d.addEventListener('click', e => { if (e.target === d) done(null); });
      d.querySelector('#wkTdOk').onclick = () => {
        const ti = clean(d.querySelector('#wkTdTi').value);
        const rr = resolveNumberInput(d.querySelector('#wkTdNo').value, ti);
        done({
          chapter: clean(d.querySelector('#wkTdCh').value),
          number: rr.num === null ? cur.number : rr.num,
          title: rr.title !== null ? rr.title : ti,
          hw1: clean(d.querySelector('#wkTdH1').value) || 'וקשרתם',
          hw2: clean(d.querySelector('#wkTdH2').value) || 'וכתבתם',
          msg: rr.msg
        });
      };
      d.querySelector('#wkTdCh').focus();
    });
  }
  // עריכת כותרת מתוך העורך: נרשם בביטול/חזרה, ונשמר כמו כל שינוי
  async function editTitleInEditor() {
    if (!needEdit() || !S) return;
    const v = await titleDialog(S);
    if (!v) return;
    beforeStructural();
    applyTitleToData(S, v);
    render(); updateRecordName(); fillNav(); scheduleSave();
    if (v.msg) toast(v.msg, 6000);
  }

  /* ---------- פרק ונושא: פירוק כותרת הדף, ופירוק הקלט של שדה המספר ---------- */
  const UNKNOWN_NO = 999;                // "לא ידוע": מסודר בסוף, תחת "אחר"
  const ORD_CH = { 'ראשון': 1, 'שני': 2, 'שלישי': 3, 'רביעי': 4, 'חמישי': 5, 'שישי': 6, 'ששי': 6, 'שביעי': 7, 'שמיני': 8, 'תשיעי': 9, 'עשירי': 10 };
  // ערך של מספר פרק (1-24): באותיות (ב', כ"ד) או במילים (שני). 0 = לא מספר פרק
  function chapterVal(tok) {
    const c = numCore(tok);
    if (Object.prototype.hasOwnProperty.call(ORD_CH, c)) return ORD_CH[c];
    if (!/^[א-ת]{1,2}$/.test(c)) return 0;
    const v = gem(c); return v >= 1 && v <= MAX_CH ? v : 0;
  }
  // ערך של מספר נושא (1-999): ה', י"ח, קכ"ג, או אות בודדת. 0 = לא מספר נושא
  function topicVal(tok) {
    const c = numCore(tok);
    if (!/^[א-ת]{1,4}$/.test(c)) return 0;
    const v = gem(c); return v >= 1 && v <= 999 ? v : 0;
  }
  // כותרת דף: "[מסכת] פרק X ... נושא Y ..." כאשר שם הפרק יכול להופיע אחרי המספר ("פרק שני – כיצד הרגל נושא ד' ...")
  function parseTitle(title) {
    const full = clean(title || '');
    const mm = MAS_RE.exec(full);
    const mas = mm ? mm[1] : BK_NAME, skip = mm ? mm[0].length : 0, s = full.slice(skip);
    const mc = /^פרק\s+([^\s–—\-־:]+)/.exec(s);
    const ch = mc ? chapterVal(mc[1]) : 0;
    const from = mc ? mc[0].length : 0;
    const mt = /(?:^|\s)נושא\s+([^\s–—\-־:]+)/.exec(s.slice(from));
    const no = mt ? topicVal(mt[1]) : 0;
    const topicAt = mt ? skip + from + mt.index + mt[0].indexOf('נושא') : -1;
    return {
      mas, ch: ch || UNKNOWN_NO, no: no || UNKNOWN_NO,
      chapterText: topicAt >= 0 ? full.slice(0, topicAt).replace(/[\s–—\-־:]+$/, '') : full,
      topicText: topicAt >= 0 ? full.slice(topicAt) : ''
    };
  }
  const masPrefix = mas => mas === BK_NAME ? '' : mas + ' ';
  // מה שנכנס לשדה הפרק: בבבא קמא בלי שם מסכת, כמו שהיה תמיד
  const chapterLabel = (mas, ch) => masPrefix(mas) + 'פרק ' + topicNum(heNum(ch));
  // רשימת המסכתות כפי שנטענה. לפני הטעינה יש רק את בבא קמא, ולמסכת אחרת אין שם פרק (לא ממציאים)
  const shasNow = () => window.WKV_SHAS || [['bk', BK_NAME, BK_CHAPTERS]];
  // בבא קמא: שמות הפרקים נשארים כמו שהיו תמיד בתוכנה, גם אחרי שהרשימה המלאה נטענה
  const withBk = list => list.map(x => x[1] === BK_NAME ? [x[0], x[1], BK_CHAPTERS] : x);
  function chapterName(mas, ch) {
    const m = withBk(shasNow()).find(x => x[1] === mas), c = m && m[2].find(x => x[0] === ch);
    return c ? c[1] : '';
  }
  // שדה המספר: "נושא ה - צרורות" → מספר "ה" ושם "צרורות". מספר = אות/אותיות עם גרש, או אות בודדת, או מופרד במקף
  function splitNumberInput(raw) {
    const t = clean(raw || '').replace(/^נושא\s+/, '');
    if (!t) return { num: '', rest: '' };
    const m = /^([א-ת'׳"״]+)(\s*[-–—־:]\s*|\s+)([\s\S]*)$/.exec(t);
    if (m && topicVal(m[1]) && (/['׳"״]/.test(m[1]) || /[-–—־:]/.test(m[2]) || numCore(m[1]).length === 1)) {
      return { num: m[1], rest: clean(m[3]) };
    }
    if (topicVal(t)) return { num: t, rest: '' };
    return { num: '', rest: t };
  }
  const DEFAULT_TITLE = 'כותרת הסוגיה';
  const titleIsEmpty = t => !clean(t || '') || clean(t) === DEFAULT_TITLE;
  // מה נכנס לאן אחרי שהקלט של המספר נבדק. num=null: המספר לא משתנה. title=null: השם לא משתנה.
  // שם שכבר מולא לא נדרס: השם החדש נשאר בהודעה, כדי שהרב יעתיק אותו בעצמו.
  function resolveNumberInput(raw, curTitle) {
    if (!clean(raw || '')) return { num: '', title: null, msg: '' };
    const r = splitNumberInput(raw);
    const num = r.num ? r.num : null;
    if (!r.rest) return { num, title: null, msg: '' };
    if (titleIsEmpty(curTitle)) return { num, title: r.rest, msg: '' };
    return { num, title: null, msg: 'השם "' + r.rest + '" לא נכנס, כי לנושא כבר יש שם. אפשר להעתיק אותו בחלון "עריכת כותרת".' };
  }
  // מציג בכל מקום את המספר והשם שב-S (כותרת העמוד, כל העותקים)
  function syncHeadFields() {
    if (!ROOT || !S) return;
    ROOT.querySelectorAll('#wkSheet [data-f="number"]').forEach(o => { o.textContent = topicNum(S.number); });
    ROOT.querySelectorAll('#wkSheet [data-f="title"]').forEach(o => { o.textContent = S.title; });
  }
  // קלט בשדה המספר נבדק כשיוצאים מהשדה (או מודבקים, או Enter), לא באמצע ההקלדה
  function applyNumberField(el) {
    if (!S || !el || el.dataset.f !== 'number' || MODE === 'open') return;
    const r = resolveNumberInput(el.textContent, S.title);
    if (r.num === null && r.title === null) {
      if (r.msg) toast(r.msg, 6000);
      syncHeadFields();
      return;
    }
    noteTextChange();
    if (r.num !== null) S.number = numStore(r.num);
    if (r.title !== null) S.title = r.title;
    syncHeadFields(); updateRecordName(); scheduleSave();
    if (r.msg) toast(r.msg, 6000);
  }
  function onFocusOutNumber(e) { if (e.target && e.target.dataset && e.target.dataset.f === 'number') applyNumberField(e.target); }
  // מחיל ערכים מחלון "עריכת כותרת" על אובייקט סוגיה (S, או רשומה שנטענה מהשרת)
  function applyTitleToData(obj, v) {
    obj.chapter = v.chapter || obj.chapter;
    obj.number = v.number === null || v.number === undefined ? obj.number : numStore(v.number);
    obj.title = v.title;
    obj.hw1 = v.hw1; obj.hw2 = v.hw2;
  }
  // רשימה מסודרת לפי מסכת, פרק ונושא (ואחר כך לפי זמן עדכון). בלי פרק מזוהה: בסוף
  function sortSheets(arr) {
    return arr.slice().sort((a, b) => {
      const x = parseTitle(a.title), y = parseTitle(b.title), ux = x.ch === UNKNOWN_NO, uy = y.ch === UNKNOWN_NO;
      return (ux - uy) || (ux ? 0 : MASECHTOT.indexOf(x.mas) - MASECHTOT.indexOf(y.mas)) || x.ch - y.ch || x.no - y.no || (b.updated_at || '').localeCompare(a.updated_at || '');
    });
  }
  /* ---------- כפתורי הסרגל העליון (בסגנון וורד) ---------- */
  const ICONS = {
    addline: '<path d="M3 6h18M3 11h9M3 16h9"/><path d="M18 12v8M14 16h8"/>',
    heading: '<path d="M4 5v14M12 5v14M4 12h8"/><path d="M16 9h5M18.5 9v10"/>',
    addstage: '<rect x="3" y="4" width="18" height="6" rx="1"/><path d="M3 15h10M3 19h10M18 14v6M15 17h6"/>',
    addsum: '<rect x="3" y="4" width="18" height="12" rx="1" stroke-dasharray="3 2"/><path d="M7 9h10M7 12h6M17 18v4M15 20h4"/>',
    num: '<path d="M4 5.5l1.5-1V10M4 14.5h3l-3 4h3M10 7h10M10 13h10M10 19h10"/>',
    short: '<rect x="5" y="3" width="14" height="13" rx="0.5"/><path d="M8 8h8M8 11h6M17 18v4M15 20h4"/>',
    mishna: '<rect x="5" y="4" width="14" height="14" rx="0.5"/><path d="M8 8h8M8 11h8M8 14h5"/><path d="M12 20v3M10.5 21.5h3"/>',
    mishnaoff: '<rect x="5" y="4" width="14" height="14" rx="0.5"/><path d="M8 8h8M8 11h8M8 14h5"/><path d="M10 21.5h4"/>',
    mpos: '<rect x="3" y="4" width="18" height="14" rx="0.5" stroke-dasharray="2 2"/><rect x="8" y="7" width="8" height="8"/>',
    mw: '<rect x="7" y="5" width="10" height="12"/><path d="M3 11h3M21 11h-3M4.5 9.5L3 11l1.5 1.5M19.5 9.5L21 11l-1.5 1.5"/>',
    insert: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v13"/>',
    suggest: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    closed: '<path d="M5 3h10l4 4v14H5z"/><path d="M8 13l3 3 5-6"/>',
    open: '<path d="M5 3h10l4 4v14H5z"/><path d="M8 10h8M8 14h8M8 18h8" stroke-dasharray="1 0"/>',
    word: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6.5 8.5l2 7 2.5-6 2.5 6 2-7"/>',
    print: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2M7 14h10v7H7z"/>',
    pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><text x="12" y="17" font-size="6" text-anchor="middle" stroke="none" fill="currentColor" font-family="Arial" font-weight="700">PDF</text>',
    imp: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',
    savej: '<path d="M5 3h12l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    openj: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    bold: '<path d="M7 4h6a3.5 3.5 0 010 7H7zM7 11h7a3.5 3.5 0 010 7H7z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
    alr: '<path d="M3 5h18M9 10h12M3 15h18M9 20h12"/>',
    alc: '<path d="M3 5h18M6 10h12M3 15h18M6 20h12"/>',
    all: '<path d="M3 5h18M3 10h12M3 15h18M3 20h12"/>',
    alj: '<path d="M3 5h18M3 10h18M3 15h18M3 20h18"/>'
  };
  Object.assign(ICONS, {
    splitst: '<rect x="4" y="3" width="16" height="6" rx="1"/><rect x="4" y="15" width="16" height="6" rx="1"/><path d="M3 12h18" stroke-dasharray="3 2"/>',
    mergest: '<rect x="4" y="3" width="16" height="6" rx="1"/><rect x="4" y="15" width="16" height="6" rx="1"/><path d="M12 9v6M9.5 12.5L12 15l2.5-2.5"/>',
    stup: '<rect x="4" y="13" width="16" height="8" rx="1"/><path d="M12 10V3M8.5 6.5L12 3l3.5 3.5"/>',
    stdown: '<rect x="4" y="3" width="16" height="8" rx="1"/><path d="M12 14v7M8.5 17.5L12 21l3.5-3.5"/>',
    lnup: '<path d="M4 17h16M4 21h10M12 13V3M8.5 6.5L12 3l3.5 3.5"/>',
    lndown: '<path d="M4 3h16M4 7h10M12 11v10M8.5 17.5L12 21l3.5-3.5"/>',
    splittp: '<path d="M5 3h9l4 4v3M5 3v18h13v-7"/><path d="M2 12h20" stroke-dasharray="3 2"/>',
    mergetp: '<path d="M4 3h7v8H4zM13 3h7v8h-7zM8 15h8v6H8z"/><path d="M12 11v4"/>',
    free: '<path d="M4 6h16M4 12h16M4 18h9"/>'
  });
  const ic = n => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  const rb = (id, icon, label, title, extra) => `<button class="rb${extra && extra.cls ? ' ' + extra.cls : ''}" id="${id}" title="${esc(title)}"${extra && extra.attr ? ' ' + extra.attr : ''}><span class="ri">${icon}</span><span class="rl">${label}</span></button>`;
  const rbFile = (id, icon, label, title, accept) => `<label class="rb" title="${esc(title)}"><span class="ri">${icon}</span><span class="rl">${label}</span><input id="${id}" type="file" accept="${accept}" hidden></label>`;
  const LETTER_NAMES = { 'ד': 'דחיה', 'ק': 'קושיא', 'ש': 'שאלה', 'ר': 'ראיה', 'ת': 'תירוץ', 'מ': 'מימרא' };
  let INS_POS = 'below';       // היכן נכנסת שורה או כותרת חדשה ביחס לסמן: מתחת (ברירת מחדל) או מעל
  let LASTRANGE = null;         // הבחירה האחרונה בתוך הדף (נשמרת כשהפוקוס עובר לתיבת הבחירה של הגודל)

  const curSi = () => (ACT.si >= 0 && ACT.si < S.stages.length) ? ACT.si : S.stages.length - 1;
  // לפני כל פעולה שתלויה במיקום הסמן: מרעננים את המיקום מהבחירה הנוכחית בדף. כך לחיצה מיד אחרי הצבת הסמן
  // לא נעשית לפני שאירוע selectionchange טופל. אם הבחירה כבר לא בדף, נשאר המיקום השמור.
  function freshAct() {
    const s = getSelection(), n = s && s.rangeCount && s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement), sheet = $('#wkSheet');
    if (el && sheet && sheet.contains(el)) syncAct();
  }
  const needEdit = () => { if (MODE === 'open') { toast('עוברים ללשונית "סגור" כדי לערוך.'); return false; } freshAct(); return !staleStop(); };
  // המסכת והפרק של הדף הפתוח (ברירת המחדל בחלונות)
  function curPlace() { const p = parseTitle((S && S.chapter) || ''); return { mas: p.mas, ch: p.ch <= MAX_CH ? p.ch : 1 }; }

  // הוספת שלב או סיכום (לשלב שבו עומד הסמן)
  function ribbonAdd(act, kind, si0) {
    if (!needEdit()) return;
    // סיכום קצר שני: שואלים לפני שמשנים משהו (בלי רישום בביטול). "להשאיר" רק גולל לקיים. לא חוסמים
    if (act === 'addsum' && kind === 'short' && si0 === undefined && S.stages.some(s => s.sums.some(isShort))) {
      if (SHORT_ASK) return;   // לחיצה כפולה: שאלה אחת בלבד
      const S0 = S, si1 = curSi();
      SHORT_ASK = true;
      askTwo('כבר יש סיכום קצר בדף הזה. להוסיף עוד אחד?', 'להשאיר כמו שהוא', 'להוסיף עוד אחד').then(keep => {
        SHORT_ASK = false;
        if (S !== S0 || view !== 'editor' || !ROOT || !S.stages[si1]) return;   // הדף הוחלף בזמן השאלה
        if (keep) { const el = ROOT.querySelector('.shorts'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        ribbonAdd(act, kind, si1);
      });
      return;
    }
    beforeStructural();
    const si = si0 !== undefined ? si0 : curSi(), st = S.stages[si];
    if (act === 'addsum') { resolveSlots(st); st.sums.push(newSum(st, kind || 'sum')); }
    else if (act === 'addstage') { S.stages.splice(si + 1, 0, newStage()); ACT.si = si + 1; }
    render(); scheduleSave();
    const q = act === 'addstage' ? `.stage[data-si="${si + 1}"]` : (kind === 'short' ? '.shorts' : `.stage[data-si="${si}"]`);
    const el = ROOT.querySelector(q);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // סיכום קצר (לא טבלה) שבו עומד הסמן
  function curShort() {
    const A = ACT; if (A.kind !== 'sum' || A.si < 0 || A.si >= S.stages.length) return null;
    const sm = S.stages[A.si].sums[A.xi];
    return sm && isShort(sm) && !sm.tbl ? sm : null;
  }
  function toggleShortHang() {
    if (!needEdit()) return;
    const sm = curShort();
    if (!sm) { toast('עומדים עם הסמן בתוך סיכום קצר, ואז לוחצים על "אותיות בחוץ".', 4000); return; }
    beforeStructural();
    if (sm.hang) delete sm.hang; else sm.hang = true;
    render(); scheduleSave();
    const bn = $('#wkHang'); if (bn) bn.classList.toggle('on', !!sm.hang);
  }
  // מספור הסיכום הקצר: מספרים 1. 2. 3. או אותיות א. ב. ג. (ברירת המחדל). נשמר עם הדף
  const curSum = () => { const A = ACT; return A.kind === 'sum' && A.si >= 0 && A.si < S.stages.length ? S.stages[A.si].sums[A.xi] || null : null; };
  function toggleList(kind) {
    if (!needEdit()) return;
    const sm = curSum();
    if (!sm || sm.tbl) { toast('עומדים עם הסמן בתוך סיכום, ואז לוחצים.', 4000); return; }
    if (kind === 'num' && isShort(sm) && !sm.list) { toast('סיכום קצר כבר ממוספר. "מספור 1. 2. 3." (בלשונית הוספה) מחליף בין אותיות למספרים.', 4600); return; }
    beforeStructural();
    if (sm.list === kind || (kind === 'num' && isShort(sm))) delete sm.list; else sm.list = kind;
    render(); scheduleSave();
  }
  function setLineSpace(v) {
    if (!needEdit()) return;
    beforeStructural();
    if (LINE_SPACES.indexOf(v) >= 0) S.lh = v; else delete S.lh;
    render(); scheduleSave();
  }
  function toggleShortNum() {
    if (!needEdit()) return;
    const sm = curShort();
    if (!sm) { toast('עומדים עם הסמן בתוך סיכום קצר, ואז לוחצים על "מספור 1. 2. 3.".', 4000); return; }
    beforeStructural();
    if (sm.list) { delete sm.list; sm.num = 'dec'; }   // מתבליטים חוזרים למספרים
    else if (sm.num === 'dec') delete sm.num; else sm.num = 'dec';
    render(); scheduleSave();
    const bn = $('#wkNum'); if (bn) bn.classList.toggle('on', sm.num === 'dec');
  }
  /* שורה חדשה או כותרת חדשה במקום הסמן, כמו בוורד: מתחת לשורה שבה עומד הסמן (או מעליה, לפי הבחירה "מעל"),
     ואם הסמן בתיבת סיכום, במשנה, בשם הנושא או בכותרת של שלב: בהתאם למקום. */
  function insertBlock(hd, free) {
    if (!needEdit()) return;
    beforeStructural();
    const above = INS_POS === 'above';
    const nl = hd ? { t: '', k: '', hd: true } : free ? { t: '', k: '', free: true } : { t: '', k: '' };
    const A = ACT; let at;   // at = { r, si, li }
    const lastSi = S.stages.length - 1;
    const endOfStage = si => { const st = S.stages[si]; resolveSlots(st); return { r: 'st', si, li: st.lines.length }; };
    if (A.kind === 'line' && A.li >= 0 && (A.r !== 'st' || (A.si >= 0 && A.si <= lastSi))) {
      at = { r: A.r, si: A.si, li: A.li + (above ? 0 : 1) };
      addLineAt(at.r, at.si, at.li, nl);
    } else if (A.kind === 'sum' && A.si >= 0 && A.si <= lastSi) {
      const st = S.stages[A.si], sm = st.sums[A.xi];
      resolveSlots(st);
      if (!sm || isShort(sm)) { at = endOfStage(A.si); addLineAt('st', A.si, at.li, nl); }
      else {
        const a = sm.at;
        at = { r: 'st', si: A.si, li: a };
        addLineAt('st', A.si, a, nl, above ? null : sm);   // מעל התיבה: התיבה זזה אחרי השורה. מתחתיה: התיבה נשארת לפני השורה
      }
    } else if (A.kind === 'stitle' && A.si >= 0 && A.si <= lastSi) {
      if (above) {
        if (A.si === 0) { at = { r: 'pre', si: -1, li: S.pre.length }; S.pre.push(nl); }
        else { at = endOfStage(A.si - 1); addLineAt('st', A.si - 1, at.li, nl); }
      } else { at = { r: 'st', si: A.si, li: 0 }; addLineAt('st', A.si, 0, nl); }
    } else if (A.kind === 'mishna') {
      if (above) { at = { r: 'top', si: -1, li: S.top.length }; S.top.push(nl); } else { at = { r: 'mid', si: -1, li: 0 }; S.mid.unshift(nl); }
    } else if (A.kind === 'topic') {
      if (above) { at = { r: 'mid', si: -1, li: S.mid.length }; S.mid.push(nl); } else { at = { r: 'pre', si: -1, li: 0 }; S.pre.unshift(nl); }
    } else {
      at = endOfStage(lastSi); addLineAt('st', lastSi, at.li, nl);
    }
    render(); focusLine(at.si, at.li, at.r); scheduleSave();
  }
  function setLetter(k) {
    if (!needEdit()) return;
    const ln = ACT.kind === 'line' && ACT.li >= 0 ? lineList(ACT.r, ACT.si)[ACT.li] : null;
    if (!ln || ln.hd || ln.free) { toast('לחצו בתוך שורת גמרא, ואז בחרו אות.'); return; }
    beforeStructural();
    ln.k = k; delete ln.g;
    const q = ACT.r === 'st' ? `.stage[data-si="${ACT.si}"] .line[data-li="${ACT.li}"] .sq` : `.rgn[data-r="${ACT.r}"] .line[data-li="${ACT.li}"] .sq`;
    const sq = ROOT.querySelector(q);
    if (sq) { sq.textContent = k; sq.classList.remove('sug'); }
    scheduleSave();
  }
  const inSheet = () => { const sh = $('#wkSheet'); const s = getSelection(); const n = s && s.anchorNode; return !!(sh && n && sh.contains(n)); };
  // שורות שחוצות את הסימון: לכל שורה תחום של החלק שנבחר בה (התחלה או סוף השורה אם היא באמצע)
  function lineRangesIn(multi) {
    const out = [];
    fieldsAll().forEach(f => {
      if (f.dataset.f !== 'line') return;
      try { if (!multi.intersectsNode(f)) return; } catch (e) { return; }
      const a = multi.startContainer, b = multi.endContainer;
      const st = f.contains(a) ? { node: a, off: multi.startOffset } : edgePos(f, false);
      const en = f.contains(b) ? { node: b, off: multi.endOffset } : edgePos(f, true);
      const r = document.createRange(); r.setStart(st.node, st.off); r.setEnd(en.node, en.off);
      out.push({ f, r });
    });
    return out;
  }
  // בדיקה אם לטקסט יש העיצוב (מודגש, נטוי או קו תחתון) לפי מה שמוצג
  const FMT_ON = {
    bold: el => (+getComputedStyle(el).fontWeight || 400) >= 600,
    italic: el => getComputedStyle(el).fontStyle === 'italic',
    // קו תחתון לא עובר בירושה בסגנון המחושב: בודקים את כל העוטפים עד השדה
    underline: (el, f) => { for (let e = el; e; e = e.parentElement) { if (getComputedStyle(e).textDecorationLine.includes('underline')) return true; if (e === f) break; } return false; }
  };
  const FMT_HELP = {
    bold: 'סמנו טקסט בתוך שורת גמרא או תיבת סיכום כדי להדגיש אותו. בסיכום: מודגש = קבוע, רגיל = תשובה.',
    italic: 'סמנו טקסט בתוך שורת גמרא או תיבת סיכום כדי להטות אותו.',
    underline: 'סמנו טקסט בתוך שורת גמרא או תיבת סיכום כדי להוסיף לו קו תחתון.'
  };
  // כמה מהטקסט שבתחום מעוצב: all = הכל, any = משהו
  function fmtState(r, f, cmd) {
    const w = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n, all = true, any = false;
    while ((n = w.nextNode())) {
      if (!r.intersectsNode(n)) continue;
      if (!n.nodeValue.slice(n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : n.length).trim()) continue;
      if (FMT_ON[cmd](n.parentElement, f)) any = true; else all = false;
    }
    return { all, any };
  }
  // קובע עיצוב (לא הופך) על הסימון הנוכחי. פקודת הדפדפן הופכת לפי תחילת הסימון, ולכן לפעמים צריך פעמיים
  function setFmt(on, f, cmd) {
    const wrong = () => { const b = fmtState(getSelection().getRangeAt(0), f, cmd); return on ? !b.all : b.any; };
    // כותרת פנימית מודגשת מהעיצוב שלה, ותא שכולו בקו תחתון: אין מה לבטל בהם
    if (!on && cmd === 'bold' && f.closest('.line.hd') && !f.querySelector('b,strong')) return;
    if (cmd === 'underline' && /underline/.test(f.style.textDecoration)) return;
    if (!wrong()) return;
    document.execCommand(cmd);
    if (wrong()) document.execCommand(cmd);
  }
  // קו תחתון ונטוי נכתבים בעיצוב של התוכנה ולא בפקודת הדפדפן, שהורידה לפעמים עיצוב גם מרווח שכן שלא סומן
  function fmtSet(on, f, rng, cmd) {
    const key = cmd === 'underline' ? 'u' : cmd === 'italic' ? 'i' : '';
    if (!key || !/^(line|sum|cell)$/.test(f.dataset.f) || !f.contains(rng.endContainer)) { setFmt(on, f, cmd); return; }
    if (key === 'u' && /underline/.test(f.style.textDecoration)) return;
    restyle(f, rng, r => { if (on) r[key] = true; else delete r[key]; });
  }
  function doFmt(cmd) {
    if (!needEdit()) return;
    const multi = multiRange();
    if (multi) {
      const parts = lineRangesIn(multi), on = !parts.every(x => fmtState(x.r, x.f, cmd).all);
      keepMultiSel(multi, () => oneStep(() => parts.forEach(x => { selectIn(x.r); fmtSet(on, x.f, x.r, cmd); })));
      scheduleSave();
      return;
    }
    const rng = inSheet() ? getSelection().getRangeAt(0) : LASTRANGE;
    const n = rng && rng.startContainer, el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (!el || !el.closest('.lt, .sumtext, .stbl td')) { toast(FMT_HELP[cmd], 4600); return; }
    restoreSel(rng);
    const f = fieldOf(rng.startContainer), now = getSelection();
    if (f && now.rangeCount && !now.isCollapsed) {
      const on = !fmtState(now.getRangeAt(0), f, cmd).all;
      oneStep(() => fmtSet(on, f, now.getRangeAt(0).cloneRange(), cmd));
      schedulePages(); scheduleSave();
    } else document.execCommand(cmd);
  }
  const doBold = () => doFmt('bold');
  // משנה את העיצוב של התחום בתוך שדה אחד: fn מקבל את העיצוב של כל קטע מסומן ומשנה אותו. הטקסט עצמו לא משתנה
  function restyle(f, rng, fn) {
    const a = offIn(f, rng.startContainer, rng.startOffset), b = offIn(f, rng.endContainer, rng.endOffset);
    if (a >= b) return;
    const isBlock = x => x.nodeType === 1 && /^(DIV|P)$/.test(x.tagName);
    const pos = new Map(), groups = [], seen = new Set();
    const w = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n, at = 0;
    while ((n = w.nextNode())) { pos.set(n, at); at += n.length; }
    // לכל טקסט מסומן: הרצף של אחים שאינם פסקאות, שאותו כותבים מחדש
    pos.forEach((p, t) => {
      if (p >= b || p + t.length <= a) return;
      let top = t; while (top.parentNode !== f && !isBlock(top.parentNode)) top = top.parentNode;
      if (seen.has(top)) return;
      let x = top; while (x.previousSibling && !isBlock(x.previousSibling)) x = x.previousSibling;
      const g = []; for (; x && !isBlock(x); x = x.nextSibling) { g.push(x); seen.add(x); }
      groups.push(g);
    });
    groups.forEach(g => {
      let out = '', runs = [];
      const flush = () => { out += runsHtml(mergeRuns(runs)); runs = []; };
      const walk = (x, st) => {
        if (x.nodeType === 3) {
          const p = pos.get(x), len = x.length, s0 = Math.max(0, Math.min(len, a - p)), e0 = Math.max(0, Math.min(len, b - p)), t = x.nodeValue;
          if (s0) runs.push(mkRun(t.slice(0, s0), st));
          if (e0 > s0) { const q = mkRun(t.slice(s0, e0), st); fn(q, f); runs.push(q); }
          if (len > e0) runs.push(mkRun(t.slice(e0), st));
        } else if (x.nodeType === 1) {
          if (x.tagName === 'BR') { flush(); out += '<br>'; return; }
          const st2 = styleOf(x, st); x.childNodes.forEach(c => walk(c, st2));
        }
      };
      g.forEach(x => walk(x, { b: false, sz: 0 }));
      flush();
      const tpl = document.createElement('template'); tpl.innerHTML = out;
      g[0].parentNode.insertBefore(tpl.content, g[0]);
      g.forEach(x => x.remove());
    });
    const p = pointAtOff(f, a), q = pointAtOff(f, b);
    f.focus({ preventScroll: true });
    getSelection().setBaseAndExtent(p.node, p.off, q.node, q.off);
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // מחיל שינוי עיצוב על הסימון (שורה אחת, כמה שורות, סיכום או תא), בצעד ביטול אחד
  function paint(fn, help) {
    if (!needEdit()) return;
    const multi = multiRange();
    if (multi) {
      const parts = lineRangesIn(multi);
      keepMultiSel(multi, () => oneStep(() => parts.forEach(x => restyle(x.f, x.r, fn))));
      scheduleSave(); return;
    }
    const rng = inSheet() ? getSelection().getRangeAt(0) : LASTRANGE;
    const f = rng && fieldOf(rng.startContainer);
    if (!f || rng.collapsed || !/^(line|sum|cell)$/.test(f.dataset.f) || !f.contains(rng.endContainer)) { toast(help, 4600); return; }
    restoreSel(rng);
    oneStep(() => restyle(f, rng, fn));
    schedulePages(); scheduleSave();
  }
  function setColor(key, col) {
    paint(r => { if (col) r[key] = col; else delete r[key]; }, 'סמנו קודם טקסט בשורת גמרא או בתיבת סיכום, ואז בחרו צבע.');
  }
  // ניקוי עיצוב: נטוי, קו תחתון, צבעים וגודל. בסיכום ההדגשה נשארת, כי שם היא אומרת "קבוע" (נשאר בדף הפתוח)
  function clearFmt() {
    const help = 'סמנו קודם את הטקסט שרוצים לנקות ממנו את העיצוב.';
    if (!needEdit()) return;
    const multi = multiRange();
    const rng = multi || (inSheet() ? getSelection().getRangeAt(0) : LASTRANGE);
    const f = rng && fieldOf(rng.startContainer);
    if (!f || rng.collapsed) { toast(help, 4600); return; }
    // שורות שסומנו כולן: יורד גם הגודל שנקבע לשורה כולה
    const whole = (multi ? lineRangesIn(multi) : [{ f, r: rng }]).filter(x => x.f.dataset.f === 'line' && x.r.toString().length >= x.f.textContent.length).map(x => ctxOf(x.f));
    oneStep(() => {
      paint((r, fld) => { delete r.i; delete r.u; delete r.c; delete r.hl; r.sz = 0; if (fld.dataset.f !== 'sum') r.b = false; }, help);
      let changed = false;
      whole.forEach(c => { const ln = lineList(c.r, c.si)[c.li]; if (ln && ln.sz) { delete ln.sz; changed = true; } });
      if (changed) render();
    });
    scheduleSave();
  }
  const closePals = () => { if (ROOT) ROOT.querySelectorAll('.wk-pal').forEach(p => { p.hidden = true; }); };
  function openPal(id, btn) {
    const pal = $(id), was = !pal.hidden;
    closePals(); if (was) return;
    pal.hidden = false;
    const r = btn.getBoundingClientRect();
    pal.style.top = (r.bottom + 3) + 'px';
    pal.style.left = Math.max(4, Math.min(innerWidth - pal.offsetWidth - 4, r.left + r.width / 2 - pal.offsetWidth / 2)) + 'px';
  }
  document.addEventListener('mousedown', e => { if (!(e.target.closest && e.target.closest('.wk-pal, [data-pal]'))) closePals(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePals(); });

  /* ---------- חיפוש והחלפה בדף הפתוח (Ctrl+F, Ctrl+H) ----------
     מחפשים בשורות הגמרא, כותרות השלבים, הסיכומים, תאי הטבלאות, המשנה והמראה מקום. שדות הכותרת העליונה לא נכללים (יש "עריכת כותרת") */
  const FIND_CSS = ['line', 'stitle', 'sum', 'cell', 'mishna', 'range'].map(k => `#wkSheet [data-f="${k}"]`).join(',');
  let FCUR = { i: 0, o: 0 }, FSTART = FCUR;   // המקום שממנו ממשיכים (ושבו עמד הסמן): מספר השדה בדף, ומספר התו בתוכו
  const findFields = () => Array.from(ROOT.querySelectorAll(FIND_CSS));
  // הטקסט של שדה כמחרוזת אחת, עם שבירה בין פסקאות (מילה לא נמשכת מפסקה לפסקה), והמקום של כל תו
  function flatText(f) {
    let t = ''; const map = [];
    const w = document.createTreeWalker(f, NodeFilter.SHOW_ALL); let n, last = null;
    const brk = () => { if (t && t[t.length - 1] !== '\n') { t += '\n'; map.push(null); } };
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) { if (/^(BR|DIV|P)$/.test(n.tagName)) brk(); continue; }
      if (n.nodeType !== 3) continue;
      const block = n.parentElement.closest('div, p, td'); if (block !== last) { brk(); last = block; }
      for (let i = 0; i < n.length; i++) map.push([n, i]);
      t += n.nodeValue;
    }
    return { t: t.replace(/\u00a0/g, ' ').toLowerCase(), map };
  }
  function findAll(q) {
    q = String(q).replace(/\u00a0/g, ' ').toLowerCase();
    const out = [];
    if (!q) return out;
    findFields().forEach((f, i) => {
      const x = flatText(f);
      for (let o = x.t.indexOf(q); o >= 0; o = x.t.indexOf(q, o + q.length)) {
        const a = x.map[o], b = x.map[o + q.length - 1];
        if (a && b) out.push({ f, i, o, a, b });
      }
    });
    return out;
  }
  const findRange = m => { const r = document.createRange(); r.setStart(m.a[0], m.a[1]); r.setEnd(m.b[0], m.b[1] + 1); return r; };
  let FHIT = null;   // המקום שמסומן עכשיו
  function findMark(m) {
    FHIT = m ? { i: m.i, o: m.o } : null;
    if (!window.CSS || !CSS.highlights) return;
    CSS.highlights.delete('wk-find');
    if (!m) return;
    CSS.highlights.set('wk-find', new Highlight(findRange(m)));
    m.a[0].parentElement.scrollIntoView({ block: 'nearest' });
  }
  const findSay = t => { const c = $('#wkFindCount'); if (c) c.textContent = t; };
  function findGo(back) {
    const q = $('#wkFindQ').value, ms = findAll(q);
    if (!ms.length) { findMark(null); findSay(q ? 'לא נמצא' : ''); return null; }
    const after = m => m.i > FCUR.i || (m.i === FCUR.i && m.o >= FCUR.o);
    let k;
    if (back) {
      const from = FHIT || FCUR;
      k = -1; ms.forEach((m, j) => { if (m.i < from.i || (m.i === from.i && m.o < from.o)) k = j; });
      if (k < 0) k = ms.length - 1;
    } else { k = ms.findIndex(after); if (k < 0) k = 0; }
    const m = ms[k];
    FCUR = { i: m.i, o: m.o + q.length };
    findMark(m); findSay((k + 1) + ' מתוך ' + ms.length);
    return m;
  }
  // מחליף מקום אחד בתוך ה-DOM. העיצוב של תחילת המילה נשאר על הטקסט החדש
  function putText(m, repl) {
    const [an, ao] = m.a, [bn, bo] = m.b;
    const t = repl.replace(/ {2}/g, ' \u00a0');
    if (an === bn) { an.nodeValue = an.nodeValue.slice(0, ao) + t + an.nodeValue.slice(bo + 1); return; }
    const w = document.createTreeWalker(m.f, NodeFilter.SHOW_TEXT); let n, inside = false; const mid = [];
    while ((n = w.nextNode())) { if (n === bn) break; if (inside) mid.push(n); if (n === an) inside = true; }
    bn.nodeValue = bn.nodeValue.slice(bo + 1);
    mid.forEach(x => { x.nodeValue = ''; });
    an.nodeValue = an.nodeValue.slice(0, ao) + t;
  }
  function replaceList(ms) {
    const fields = [];
    oneStep(() => {
      // מהסוף להתחלה, כדי שהמקומות שלפני לא יזוזו
      for (let j = ms.length - 1; j >= 0; j--) { putText(ms[j], $('#wkFindR').value); if (fields.indexOf(ms[j].f) < 0) fields.push(ms[j].f); }
      fields.forEach(f => f.dispatchEvent(new Event('input', { bubbles: true })));
    });
    schedulePages(); scheduleSave();
  }
  function replaceOne() {
    if (!needEdit()) return;
    const q = $('#wkFindQ').value;
    const hit = () => FHIT && findAll(q).find(m => m.i === FHIT.i && m.o === FHIT.o);
    const m = hit() || findGo();
    if (!m) return;
    const len = $('#wkFindR').value.length;
    replaceList([m]);
    FCUR = { i: m.i, o: m.o + len };
    findGo();
  }
  function replaceAll() {
    if (!needEdit()) return;
    const ms = findAll($('#wkFindQ').value);
    findMark(null);
    if (!ms.length) { findSay('לא נמצא'); return; }
    replaceList(ms);
    findSay('הוחלפו ' + ms.length + ' מקומות');
  }
  function openFind(replace) {
    if (!needEdit()) return;
    const bar = $('#wkFindBar'); bar.hidden = false;
    const sel = getSelection(), rng = sel && sel.rangeCount && inSheet() ? sel.getRangeAt(0) : null;
    FCUR = { i: 0, o: 0 }; FHIT = null;
    const q = $('#wkFindQ');
    if (rng) {
      const f = findFields(), el = rng.startContainer.nodeType === 1 ? rng.startContainer : rng.startContainer.parentElement;
      const fld = el.closest(FIND_CSS), i = f.indexOf(fld);
      if (i >= 0) FCUR = { i, o: offIn(fld, rng.startContainer, rng.startOffset) };
      const picked = rng.toString(); if (picked && picked.indexOf('\n') < 0 && picked.length < 60 && !multiRange()) q.value = picked;
    }
    FSTART = FCUR;
    findSay(q.value ? findAll(q.value).length + ' מקומות' : '');
    const to = replace && q.value ? $('#wkFindR') : q; to.focus(); to.select();
  }
  function closeFind() {
    const bar = ROOT && $('#wkFindBar'); if (!bar || bar.hidden) return;
    // כמו בוורד: הסמן נשאר על המקום האחרון שנמצא
    const m = FHIT && findAll($('#wkFindQ').value).find(x => x.i === FHIT.i && x.o === FHIT.o);
    findMark(null); bar.hidden = true;
    if (m) { m.f.focus({ preventScroll: true }); const r = findRange(m), s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  }
  function bindFind() {
    const q = $('#wkFindQ'), r = $('#wkFindR');
    q.oninput = () => { findMark(null); FCUR = FSTART; findSay(q.value ? (findAll(q.value).length ? findAll(q.value).length + ' מקומות' : 'לא נמצא') : ''); };
    $('#wkFindNext').onclick = () => findGo();
    $('#wkFindPrev').onclick = () => findGo(true);
    $('#wkFindOne').onclick = replaceOne;
    $('#wkFindAll').onclick = replaceAll;
    $('#wkFindClose').onclick = closeFind;
    $('#wkFindBar').addEventListener('keydown', e => {
      const k = e.ctrlKey || e.metaKey ? shortcutLetter(e) : '';
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
      else if (e.key === 'Enter' && e.target === q) { e.preventDefault(); findGo(e.shiftKey); }
      else if (e.key === 'Enter' && e.target === r) { e.preventDefault(); replaceOne(); }
      else if (k === 'f' || k === 'h') { e.preventDefault(); e.stopPropagation(); (k === 'h' ? r : q).focus(); }
      // שמירה, ביטול וחזרה פועלים על הדף גם כשהסמן בתיבת החיפוש
      else if (k === 's') { e.preventDefault(); e.stopPropagation(); clearTimeout(saveTimer); saveTimer = null; doSave().then(ok => { if (ok) toast('נשמר.', 1400); }); }
      else if (k === 'z' || k === 'y') { e.preventDefault(); e.stopPropagation(); const back = e.target; if (k === 'y' || e.shiftKey) redo(); else undo(); back.focus(); }
    });
  }

  // כמו בוורד: אחרי עיצוב של כמה שורות הסימון נשאר, ואפשר להמשיך לפעול עליו
  function keepMultiSel(multi, fn) {
    const mark = (node, off) => { const f = fieldOf(node); return { i: fieldsAll().indexOf(f), off: offIn(f, node, off) }; };
    const a = mark(multi.startContainer, multi.startOffset), b = mark(multi.endContainer, multi.endOffset);
    fn();
    const list = fieldsAll(), fa = list[a.i], fb = list[b.i];
    if (!fa || !fb) return;
    const p = pointAtOff(fa, a.off), q = pointAtOff(fb, b.off);
    fa.focus({ preventScroll: true });
    getSelection().setBaseAndExtent(p.node, p.off, q.node, q.off);
  }
  // מסמן תחום בתוך השדה שלו (גם כשהסימון כבר בתוך הגיליון, שאז restoreSel לא עושה דבר)
  function selectIn(r) {
    const el = fieldOf(r.startContainer); if (el) el.focus({ preventScroll: true });
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function restoreSel(rng) {
    if (!rng || inSheet()) return;
    const n = rng.startContainer, el = n.nodeType === 1 ? n : n.parentElement, ed = el && el.closest('[contenteditable="true"]');
    if (ed) { ed.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(rng); }
  }

  /* ---------- יישור וגודל גופן (כמו בוורד): על הפסקה שבה הסמן, או על כל הפסקאות שבבחירה ---------- */
  const BLOCK_SEL = '.line, h2.sh, h1.topic, .range, .mishna .mt, .sumtext > div';
  function blockTargets() {
    const sh = $('#wkSheet'); if (!sh) return [];
    let rng = inSheet() ? getSelection().getRangeAt(0) : LASTRANGE;
    if (!rng || !sh.contains(rng.commonAncestorContainer)) return [];
    if (rng.collapsed || (rng.startContainer === rng.endContainer && rng.startContainer.nodeType === 3)) {
      const n = rng.startContainer, el = n.nodeType === 1 ? n : n.parentElement, hit = el && el.closest(BLOCK_SEL);
      return hit ? [hit] : [];
    }
    return Array.from(sh.querySelectorAll(BLOCK_SEL)).filter(el => { try { return rng.intersectsNode(el); } catch (e) { return false; } });
  }
  // ירידת שורה בסיכום קצר בלי מספר חדש (כמו Shift+Enter בוורד), ו-Enter רגיל משורה כזאת פותח שוב מספר
  const curPara = field => { const sel = getSelection(); if (!sel.rangeCount) return null; let n = sel.anchorNode; while (n && n.parentNode !== field) n = n.parentNode; return n && n.nodeType === 1 && n.tagName === 'DIV' ? n : null; };
  const shortField = () => { const sel = getSelection(); const n = sel.rangeCount && sel.anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && el.closest ? el.closest('#wkSheet .short-t[data-f="sum"]') : null; };
  function shortBreak(cont) {
    const f = shortField();
    if (MODE === 'open' || !f) { if (cont) toast('עומדים עם הסמן בתוך סיכום קצר, ואז לוחצים.', 3500); return false; }
    if (multiRange()) { toast('מסמנים בתוך סיכום קצר אחד, או עומדים עם הסמן.', 3500); return false; }
    beforeStructural();
    if (!getSelection().isCollapsed) document.execCommand('delete');   // כמו Enter: הסימון מוחלף בירידת השורה
    const cur = curPara(f);
    if (cont && cur) {
      // בתחילת שורה לא נוצרת שורה ריקה: השורה עצמה מאבדת את המספר ומצטרפת לסעיף שמעליה
      const r = document.createRange(); r.selectNodeContents(cur); const sel = getSelection(); r.setEnd(sel.anchorNode, sel.anchorOffset);
      if (!r.toString().replace(/[\s\u200b]/g, '')) {
        if (!cur.previousElementSibling) { toast('השורה הראשונה בסיכום תמיד ממוספרת.', 3000); return false; }
        cur.setAttribute('data-cont', '1'); syncSum(f); schedulePages(); scheduleSave(); return true;
      }
    }
    document.execCommand('insertParagraph');
    const p = curPara(f);
    if (p) { if (cont) p.setAttribute('data-cont', '1'); else p.removeAttribute('data-cont'); }
    syncSum(f); schedulePages(); scheduleSave();
    return true;
  }
  function shortEnter(e) {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || MODE === 'open') return;
    const f = shortField(); if (!f || multiRange()) return;
    const p = curPara(f);
    if (!e.shiftKey && !(p && p.hasAttribute('data-cont'))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    shortBreak(e.shiftKey);
  }

  function syncSum(el) { const tx = el.closest('.sumtext'); const c = ctxOf(tx); S.stages[c.si].sums[c.xi].html = sanitizeSum(sameFields(tx).map(x => x.innerHTML).join('')); }
  function setAlign(a) {
    if (!needEdit()) return;
    const ts = blockTargets(); if (!ts.length) { toast('לחצו בתוך פסקה, ואז בחרו יישור.'); return; }
    beforeStructural();
    ts.forEach(el => {
      const c = ctxOf(el);
      if (el.matches('.line')) { const ln = lineList(c.r, c.si)[c.li]; if (ln) { ln.al = a; el.dataset.al = a; } }
      else if (el.matches('h2.sh')) { S.stages[c.si].tal = a; el.dataset.al = a; }
      else if (el.matches('h1.topic')) { S.tal = a; el.dataset.al = a; }
      else if (el.matches('.range')) { S.ral = a; el.dataset.al = a; }
      else if (el.matches('.mt')) { S.mal = a; el.dataset.al = a; }
      else { el.dataset.al = a; syncSum(el); }
    });
    scheduleSave();
  }
  // גודל גופן: על הטקסט המסומן (בתוך שורה או תיבת סיכום), ובלי סימון: על כל השורה/הפסקה
  function applySize(n) {
    if (!needEdit()) return;
    const sh = $('#wkSheet');
    const rng = inSheet() ? getSelection().getRangeAt(0) : LASTRANGE;
    if (!rng || !sh || !sh.contains(rng.commonAncestorContainer)) { toast('לחצו בתוך הטקסט, ואז בחרו גודל.'); return; }
    const multi = multiRange();
    if (multi) {
      const parts = lineRangesIn(multi);
      keepMultiSel(multi, () => oneStep(() => parts.forEach(x => sizeIn(x.r, x.f, n))));
      scheduleSave(); return;
    }
    const a = rng.startContainer.nodeType === 1 ? rng.startContainer : rng.startContainer.parentElement;
    const cont = a && a.closest('.lt, .sumtext');
    if (!rng.collapsed && cont && cont.contains(rng.endContainer)) {
      oneStep(() => sizeIn(rng, cont, n));
      schedulePages(); scheduleSave(); return;
    }
    // בלי סימון: כל השורה או הפסקה (וגם כל הפסקאות שבבחירה)
    const ts = blockTargets(); if (!ts.length) return;
    oneStep(() => applySizeBlocks(ts, n));
    schedulePages(); scheduleSave();
  }
  // גודל על חלק של שדה אחד (התחום כבר מסומן בתוכו)
  function sizeIn(rng, cont, n) {
      // בטקסט צבוע פקודת הגודל של הדפדפן מוחקת את הצבע: משנים ישירות
      if (cont.querySelector('span[style*="color"]')) { restyle(cont, rng, r => { r.sz = n; }); schedulePages(); scheduleSave(); return; }
      selectIn(rng);
      document.execCommand('fontSize', false, '7');
      let first = null, last = null;
      cont.querySelectorAll('font[size="7"], span[style*="xxx-large"]').forEach(f => {
        const sp = document.createElement('span'); sp.style.fontSize = n + 'pt';
        while (f.firstChild) sp.appendChild(f.firstChild);
        f.parentNode.replaceChild(sp, f); first = first || sp; last = sp;
      });
      cont.querySelectorAll('span[style]').forEach(sp => { if (sp.querySelector('span[style*="font-size"]')) sp.querySelectorAll('span[style*="font-size"]').forEach(i => { i.style.fontSize = ''; if (!i.getAttribute('style')) { while (i.firstChild) i.parentNode.insertBefore(i.firstChild, i); i.remove(); } }); });
      if (first) { const r2 = document.createRange(); r2.setStartBefore(first); r2.setEndAfter(last); const s = getSelection(); s.removeAllRanges(); s.addRange(r2); }
      if (cont.matches('.sumtext')) syncSum(cont);
      else { const c = ctxOf(cont); const ln = lineList(c.r, c.si)[c.li]; if (ln) setLineFromHtml(ln, cont.innerHTML); }
      schedulePages(); scheduleSave();
  }

  // בלי סימון: כל השורה או הפסקה (וגם כל הפסקאות שבבחירה)
  function applySizeBlocks(ts, n) {
    ts.forEach(el => {
      const c = ctxOf(el);
      if (el.matches('.line')) {
        const ln = lineList(c.r, c.si)[c.li]; if (!ln) return;
        ln.sz = n;
        if (ln.h) { const rs = inlineRuns(ln.h); rs.forEach(r => { r.sz = 0; }); ln.h = rs.some(hasStyle) ? runsHtml(rs) : ''; if (!ln.h) delete ln.h; }
        const lt = el.querySelector('.lt'); if (lt) { lt.style.fontSize = n + 'pt'; lt.innerHTML = lineInner(ln); }
      } else if (el.matches('h2.sh')) { S.stages[c.si].tsz = n; el.style.fontSize = n + 'pt'; }
      else if (el.matches('h1.topic')) { S.tsz = n; el.style.fontSize = n + 'pt'; }
      else if (el.matches('.range')) { S.rsz = n; el.style.fontSize = n + 'pt'; }
      else if (el.matches('.mt')) { S.msz = n; el.style.fontSize = n + 'pt'; }
      else {
        const ps = parseRuns(el.outerHTML.replace(/^<div/, '<div'));
        if (ps.length) { ps[0].runs.forEach(r => { r.sz = n; }); el.innerHTML = runsHtml(ps[0].runs); }
        syncSum(el);
      }
    });
    schedulePages(); scheduleSave();
  }


  /* ---------- משנה: הוספה, הסרה, מיקום ורוחב ---------- */
  function mishnaOn() {
    if (!needEdit()) return;
    if (S.hasMishna) { toast('כבר יש משנה בנושא הזה.'); return; }
    beforeStructural(); S.hasMishna = true; render(); scheduleSave();
    const mt = ROOT.querySelector('.mishna .mt'); if (mt) mt.focus();
  }
  function mishnaOff() {
    if (!needEdit()) return;
    if (!S.hasMishna) { toast('אין משנה בנושא הזה.'); return; }
    beforeStructural(); S.hasMishna = false; S.mishna = []; render(); scheduleSave();
    toast('המשנה הוסרה. אפשר לבטל עם Ctrl+Z.');
  }
  function mishnaPos(p) {
    if (!needEdit()) return;
    if (!S.hasMishna) { toast('אין משנה בנושא הזה. לחצו "הוסף משנה".'); return; }
    beforeStructural(); S.mpos = p; render(); scheduleSave();
  }
  const clampW = w => Math.max(40, Math.min(185, Math.round(w)));
  function mishnaWidth(d) {
    if (!needEdit()) return;
    if (!S.hasMishna) { toast('אין משנה בנושא הזה. לחצו "הוסף משנה".'); return; }
    beforeStructural(); S.mw = clampW((S.mw || MISHNA_MM) + d); render(); scheduleSave();
  }
  function startMishnaDrag(e) {
    const h = e.target.closest('[data-mrz]'); if (!h || MODE === 'open' || !S || !S.hasMishna) return;
    e.preventDefault(); beforeStructural();
    const box = h.closest('.mishna'), x0 = e.clientX, w0 = S.mw || MISHNA_MM, side = h.dataset.mrz, pos = S.mpos || 'c';
    const mmPx = 25.4 / 96;
    const mv = ev => {
      const dx = ev.clientX - x0, out = side === 'r' ? dx : -dx;
      box.style.width = clampW(w0 + (pos === 'c' ? 2 : 1) * out * mmPx) + 'mm';
    };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); S.mw = clampW(parseFloat(box.style.width) || w0); render(); scheduleSave(); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  }

  // מעקב אחרי מיקום הסמן: לאיזה שלב ולאיזו שורה פועלים כפתורי הסרגל. נרשם פעם אחת.
  document.addEventListener('selectionchange', () => {
    if (view !== 'editor' || !ROOT || !S) return;
    const s = getSelection(), n = s && s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
    const sheet = $('#wkSheet'); if (!el || !sheet || !sheet.contains(el)) return;
    if (s.rangeCount) LASTRANGE = s.getRangeAt(0).cloneRange();
    const c = ctxOf(el);
    let kind = '';
    if (el.closest('.line')) kind = 'line'; else if (el.closest('.sumbox, .shortbox')) kind = 'sum'; else if (el.closest('h2.sh')) kind = 'stitle';
    else if (el.closest('.mishna')) kind = 'mishna'; else if (el.closest('h1.topic, .range, .phead')) kind = 'topic';
    ACT = { kind, r: c.r, si: c.si, li: c.li, xi: c.xi };
    [['#wkBold', 'bold'], ['#wkItalic', 'italic'], ['#wkUnder', 'underline']].forEach(([id, cmd]) => {
      const bb = $(id); if (!bb) return;
      let on = false; try { on = !!el.closest('.lt, .sumtext, .stbl td') && document.queryCommandState(cmd); } catch (e) { }
      bb.classList.toggle('on', on);
    });
    const nb = $('#wkNum');
    if (nb) { const sm = (kind === 'sum' && ACT.si >= 0 && S.stages[ACT.si]) ? S.stages[ACT.si].sums[ACT.xi] : null; nb.classList.toggle('on', !!(sm && isShort(sm) && sm.num === 'dec')); }
    const hb = $('#wkHang');
    if (hb) { const sm = (kind === 'sum' && ACT.si >= 0 && S.stages[ACT.si]) ? S.stages[ACT.si].sums[ACT.xi] : null; hb.classList.toggle('on', !!(sm && isShort(sm) && sm.hang)); }
    const sz = $('#wkSize');
    if (sz && document.activeElement !== sz) { const pt = Math.round(parseFloat(getComputedStyle(el).fontSize) * 72 / 96); sz.value = SIZES.indexOf(pt) >= 0 ? String(pt) : ''; }
    const ab = ROOT.querySelectorAll('[data-al-btn]');
    const blk = el.closest(BLOCK_SEL); const cur = blk ? (blk.dataset.al || (blk.matches('.line.hd, h2.sh, h1.topic, .range') ? 'c' : blk.matches('.line, .mt') ? 'j' : 'r')) : '';
    ab.forEach(b => b.classList.toggle('on', b.dataset.alBtn === cur));
  });

  // הלשונית שפתוחה בסרגל. נזכרת בין כניסות (במחשב הזה)
  const RIBBON_TABS = ['edit', 'add', 'struct', 'file'];
  function getRibbonTab() {
    try { const t = localStorage.getItem('wkv-ribbon-tab'); return RIBBON_TABS.indexOf(t) >= 0 ? t : 'edit'; } catch (e) { return 'edit'; }
  }
  function setRibbonTab(name) {
    if (!ROOT) return;
    const on = RIBBON_TABS.indexOf(name) >= 0 ? name : 'edit';
    ROOT.querySelectorAll('.wk-tab').forEach(b => { const yes = b.dataset.tab === on; b.classList.toggle('on', yes); b.setAttribute('aria-selected', yes ? 'true' : 'false'); });
    ROOT.querySelectorAll('.wk-tabpanel').forEach(p => { p.hidden = p.dataset.tab !== on; });
    try { localStorage.setItem('wkv-ribbon-tab', on); } catch (e) { }
  }

  function editorShell() {
    const letters = LETTERS.filter(Boolean).map(k => `<button class="rb rb-k" data-edit data-k="${k}" title="מחליף את האות של השורה שבה עומד הסמן: ${LETTER_NAMES[k]}"><span class="ri"><b>${k}</b></span><span class="rl">${LETTER_NAMES[k]}</span></button>`).join('');
    const sizes = SIZES.map(n => `<option value="${n}">${n}</option>`).join('');
    const introOk = (() => { try { return localStorage.getItem('wkv-intro-ok') === '1'; } catch (e) { return false; } })();
    const rs = (id, glyph, title, extra) => `<button class="rb rb-s" id="${id}" data-edit title="${esc(title)}" aria-label="${esc(title)}"${extra || ''}>${glyph}</button>`;
    const pal = (id, key, list, name) => `<div class="wk-pal" id="${id}" data-key="${key}" role="menu" aria-label="${name}" hidden>${list.map(([c, n]) => `<button class="sw" data-col="${c}" title="${name}: ${n}" aria-label="${n}" style="background:${c}"></button>`).join('')}<button class="sw-none" data-col="" title="מוריד את הצבע מהטקסט המסומן">בלי צבע</button></div>`;
    const alb = (a, icon, label, title) => rb('wkAl' + a, ic(icon), label, title, { attr: `data-edit data-al-btn="${a}"` });
    return `<div class="wkv-root mode-closed wk-ed" id="wkRoot">
      <div class="wk-top">
        <div class="wk-hrow">
        <header class="wk-title"><span class="wk-tt">וקשרתם וכתבתם</span><span class="wk-status" id="wkStatus"></span><span class="wk-net" id="wkNet" hidden></span><span class="wk-sp"></span><button class="wk-tbtn" id="wkHelp" title="הסבר קצר על העבודה בתוכנה">עזרה</button><a class="wk-tbtn" href="#home" data-home title="חזרה לאתר הראשי">האתר הראשי</a></header>
        <div class="wk-banner"><span class="wb-l">הסוגיה הפתוחה עכשיו:</span><b id="wkBannerName"></b><button class="wk-tbtn wb-edit" id="wkEditTitle" title="משנה את הפרק, מספר הנושא, השם והמילים בצדדים של הדף. שינוי המספר מזיז את הנושא ברשימה">עריכת כותרת</button><span class="wk-sp"></span><span class="wb-mode" id="wkBannerMode"></span></div>
        </div>
        <div class="wk-trow">
        <div class="wk-quick" role="toolbar" aria-label="פעולות תמידיות">
          ${rb('wkUndo', ic('undo'), 'ביטול', 'מבטל את הפעולה האחרונה (קיצור: Ctrl+Z)')}${rb('wkRedo', ic('redo'), 'חזרה', 'מחזיר פעולה שבוטלה (קיצור: Ctrl+Y)')}
          <span class="wk-qsep" aria-hidden="true"></span>
          ${rb('wkModeClosed', ic('closed'), 'סגור (עם תשובות)', 'הדף עם התשובות. כאן עורכים.', { attr: 'data-mode="closed"', cls: 'rb-mode rb-mode-c' })}${rb('wkModeOpen', ic('open'), 'פתוח (לתלמיד)', 'הדף לתלמיד: כותרות ריקות, קווים במקום תשובות', { attr: 'data-mode="open"', cls: 'rb-mode rb-mode-o' })}
          <span class="wk-sp"></span>
          ${rb('wkBack', ic('list'), 'לרשימה', 'חזרה למסך רשימת הסוגיות')}
        </div>
        <div class="wk-tabs" role="tablist" aria-label="לשוניות הסרגל">
          <button class="wk-tab" role="tab" data-tab="edit" id="wkTabEdit">עריכה</button>
          <button class="wk-tab" role="tab" data-tab="add" id="wkTabAdd">הוספה</button>
          <button class="wk-tab" role="tab" data-tab="struct" id="wkTabStruct">מבנה</button>
          <button class="wk-tab" role="tab" data-tab="file" id="wkTabFile">הדפסה וקבצים</button>
        </div>
        </div>
        <div class="wk-ribbon" role="toolbar">
        <div class="wk-tabpanel" data-tab="edit" id="wkPanelEdit" role="tabpanel">
          <div class="rg">${rb('wkBold', ic('bold'), 'מודגש', 'מדגיש את הטקסט המסומן (קיצור: Ctrl+B). בסיכום: מודגש = קבוע, נשאר גם בדף הפתוח', { attr: 'data-edit' })}<div class="rb rb-sel" title="גודל הגופן של הטקסט המסומן, או של השורה שבה עומד הסמן"><span class="ri"><select id="wkSize" data-edit><option value="">גודל</option>${sizes}</select></span><span class="rl">גודל גופן</span></div></div>
          <div class="rg">${alb('r', 'alr', 'יישור לימין', 'מיישר לימין את הפסקה שבה עומד הסמן (או את כל הפסקאות שבבחירה)')}${alb('c', 'alc', 'מרכז', 'ממרכז את הפסקה שבה עומד הסמן')}${alb('l', 'all', 'יישור לשמאל', 'מיישר לשמאל את הפסקה שבה עומד הסמן')}${alb('j', 'alj', 'יישור לשני הצדדים', 'מיישר לשני הצדדים (כמו בוורד)')}</div>
          <div class="rg">${letters}</div>
          <div class="rg">${rb('wkAddLine', ic('addline'), 'שורה חדשה', 'מוסיף שורה חדשה במקום הסמן, מתחת לשורה שבה אתם עומדים (או מעליה, לפי הבחירה משמאל). קיצור: Enter באמצע שורה מפצל אותה', { attr: 'data-edit' })}${rb('wkAddHead', ic('heading'), 'כותרת', 'מוסיף שורת כותרת מודגשת במקום הסמן: למשל מתחת לכותרת הנושא או מעל שורה', { attr: 'data-edit' })}<div class="rb rb-seg" title="היכן תיכנס שורה או כותרת חדשה ביחס לסמן"><span class="seg"><button data-ins="below" class="on">מתחת לסמן</button><button data-ins="above">מעל הסמן</button></span><span class="rl">מקום ההוספה</span></div></div>
          <div class="rg rg-fmt">${rs('wkItalic', '<i class="gl">I</i>', 'נטוי לטקסט המסומן (קיצור: Ctrl+I)')}${rs('wkUnder', '<u class="gl">U</u>', 'קו תחתון לטקסט המסומן (קיצור: Ctrl+U)')}${rs('wkColor', '<span class="gl gl-c">א</span>', 'צבע אותיות לטקסט המסומן', ' data-pal="1"')}${rs('wkMark', '<span class="gl gl-m">א</span>', 'צבע סימון (מרקר) לטקסט המסומן', ' data-pal="1"')}${rs('wkFind', '<span class="gl">🔍</span>', 'חיפוש והחלפה בדף הפתוח (Ctrl+F לחיפוש, Ctrl+H להחלפה)')}${rs('wkBul', '<span class="gl">•≡</span>', 'תבליטים בסיכום שבו עומד הסמן')}${rs('wkList', '<span class="gl">1≡</span>', 'מספור 1. 2. 3. בסיכום שבו עומד הסמן')}${rs('wkClear', '<span class="gl">א✕</span>', 'ניקוי עיצוב מהטקסט המסומן (בסיכום ההדגשה נשארת, כי היא אומרת "קבוע")')}<select id="wkLh" data-edit title="מרווח בין השורות, לכל הדף" aria-label="מרווח שורות"><option value="">מרווח 1</option>${LINE_SPACES.map(v => `<option value="${v}">מרווח ${v}</option>`).join('')}</select></div>
          ${pal('wkPalC', 'c', TXT_COLORS, 'צבע אותיות')}${pal('wkPalM', 'hl', MARK_COLORS, 'צבע סימון')}
        </div>
        <div class="wk-tabpanel" data-tab="add" id="wkPanelAdd" role="tabpanel">
          <div class="rg">${rb('wkAddStage', ic('addstage'), 'שלב חדש', 'מוסיף שלב חדש אחרי השלב שבו אתם עומדים', { attr: 'data-edit' })}${rb('wkAddSum', ic('addsum'), 'תיבת סיכום', 'מוסיף תיבת סיכום (מקווקוות, גופן יד) לשלב שבו אתם עומדים', { attr: 'data-edit' })}${rb('wkAddShort', ic('short'), 'סיכום קצר', 'מוסיף סיכום קצר: מסגרת רציפה, תיבה מרובעת בסוף הדף', { attr: 'data-edit' })}${rb('wkCont', ic('addline'), 'שורה בלי מספר', 'בסיכום קצר: יורד שורה בתוך אותו סעיף, בלי מספר חדש (גם Shift+Enter)', { attr: 'data-edit' })}${rb('wkNum', ic('num'), 'מספור 1. 2. 3.', 'סיכום קצר שבו עומד הסמן: מספרים (1. 2. 3.) במקום אותיות (א. ב. ג.). לחיצה נוספת מחזירה לאותיות', { attr: 'data-edit' })}${rb('wkHang', ic('num'), 'אותיות בחוץ', 'סיכום קצר שבו עומד הסמן: האות או המספר עומדים מחוץ לשורות, וכל הטקסט מיושר לידם', { attr: 'data-edit' })}${rb('wkInsert', ic('insert'), 'הכנס גמרא', 'מוסיף שורות מספריית הגמרא שבאתר: בוחרים פרק, ואז מאיפה עד איפה', { attr: 'data-edit' })}${rb('wkSuggest', ic('suggest'), 'הצעת אותיות', 'מציע אותיות בריבועים לפי הניסוח. הרב מאשר בלחיצה על כל ריבוע', { attr: 'data-edit' })}</div>
          <div class="rg">${rb('wkMishnaOn', ic('mishna'), 'הוסף משנה', 'מוסיף תיבת משנה בראש הדף. בלי זה אין משנה בדף, בוורד ובהדפסה', { attr: 'data-edit' })}${rb('wkMishnaOff', ic('mishnaoff'), 'הסר משנה', 'מסיר את תיבת המשנה מהדף (אפשר לבטל עם Ctrl+Z)', { attr: 'data-edit' })}${rb('wkMpR', ic('mpos'), 'משנה: ימין', 'מזיז את תיבת המשנה לימין הדף', { attr: 'data-edit' })}${rb('wkMpC', ic('mpos'), 'משנה: מרכז', 'ממרכז את תיבת המשנה', { attr: 'data-edit' })}${rb('wkMpL', ic('mpos'), 'משנה: שמאל', 'מזיז את תיבת המשנה לשמאל הדף', { attr: 'data-edit' })}${rb('wkMwMinus', ic('mw'), 'משנה: צרה', 'מצמצם את רוחב תיבת המשנה. אפשר גם לגרור את הקצה שלה', { attr: 'data-edit' })}${rb('wkMwPlus', ic('mw'), 'משנה: רחבה', 'מרחיב את רוחב תיבת המשנה. אפשר גם לגרור את הקצה שלה', { attr: 'data-edit' })}</div>
        </div>
        <div class="wk-tabpanel" data-tab="struct" id="wkPanelStruct" role="tabpanel">
          <div class="rg">${rb('wkSplitStage', ic('splitst'), 'חלוקת שלב כאן', 'מהשורה שבה עומד הסמן והלאה נפתח שלב חדש', { attr: 'data-edit' })}${rb('wkMergeStage', ic('mergest'), 'איחוד עם הבא', 'מצרף את השלב הבא לשלב שבו עומד הסמן. הכותרת שלו נשמרת כשורת כותרת', { attr: 'data-edit' })}${rb('wkStageUp', ic('stup'), 'שלב למעלה', 'מזיז את כל השלב למעלה (Alt+Shift+חץ למעלה, כשהסמן בכותרת השלב)', { attr: 'data-edit' })}${rb('wkStageDown', ic('stdown'), 'שלב למטה', 'מזיז את כל השלב למטה (Alt+Shift+חץ למטה, כשהסמן בכותרת השלב)', { attr: 'data-edit' })}</div>
          <div class="rg">${rb('wkLineUp', ic('lnup'), 'שורה למעלה', 'מזיז את השורה למעלה, גם לשלב הקודם (Alt+Shift+חץ למעלה)', { attr: 'data-edit' })}${rb('wkLineDown', ic('lndown'), 'שורה למטה', 'מזיז את השורה למטה, גם לשלב הבא (Alt+Shift+חץ למטה)', { attr: 'data-edit' })}${rb('wkAddFree', ic('free'), 'טקסט חופשי', 'מוסיף שורה בלי ריבוע אות, לכתיבה חופשית בתוך הגמרא', { attr: 'data-edit' })}</div>
          <div class="rg">${rb('wkSplitTopic', ic('splittp'), 'העברה לדף חדש', 'מהשלב שבו עומד הסמן והלאה הכול עובר לדף חדש', { attr: 'data-edit' })}${rb('wkMergeTopic', ic('mergetp'), 'צירוף מנושא אחר', 'מצרף לסוף הדף את השלבים של נושא אחר. הנושא האחר לא נמחק', { attr: 'data-edit' })}</div>
        </div>
        <div class="wk-tabpanel" data-tab="file" id="wkPanelFile" role="tabpanel">
          <div class="rg rg-mode rg-print"><div class="rg-cap">הדפסה</div><div class="rg-row">${rb('wkPrintClosed', ic('print'), 'הדפסת סגור', 'מציג את הדף עם התשובות ופותח מיד את חלון ההדפסה', { cls: 'rb-mode' })}${rb('wkPrintOpen', ic('print'), 'הדפסת פתוח', 'מציג את הדף לתלמיד ופותח מיד את חלון ההדפסה', { cls: 'rb-mode' })}${rb('wkPrintSet', ic('print'), 'הדפסה עם הגדרות מדפסת', 'מציג את הדף ואת ההנחיה: להגדרות מדפסת (חוברת, הידוק, כמה עותקים) לוחצים Ctrl+Shift+P', { cls: 'rb-mode' })}</div><div class="rg-help" id="wkPrintHelp">${PRINT_HELP_RB}</div></div>
          <div class="rg">${rb('wkWordC', ic('word'), 'וורד סגור', 'מוריד קובץ וורד של הדף הסגור (עם תשובות)', { cls: 'rb-big' })}${rb('wkWordO', ic('word'), 'וורד פתוח', 'מוריד קובץ וורד של הדף הפתוח (לתלמיד)', { cls: 'rb-big' })}${rb('wkPdfC', ic('pdf'), 'PDF סגור', 'מוריד קובץ PDF של הדף עם התשובות', { cls: 'rb-big' })}${rb('wkPdfO', ic('pdf'), 'PDF פתוח', 'מוריד קובץ PDF של הדף לתלמיד', { cls: 'rb-big' })}</div>
          <div class="rg">${rbFile('wkImport', ic('imp'), 'ייבוא מוורד', 'טוען סוגיה מתוך קובץ הוורד (הקובץ עם התשובות)', '.docx')}${rb('wkSaveJson', ic('savej'), 'גיבוי למחשב', 'שומר את הסוגיה כגיבוי במחשב הזה (קיצור לשמירה באתר: Ctrl+S)')}${rbFile('wkLoadJson', ic('openj'), 'פתיחת גיבוי', 'פותח גיבוי שנשמר בעבר במחשב', '.json')}</div>
        </div>
        </div>
      </div>
      <div class="wk-find" id="wkFindBar" role="search" aria-label="חיפוש והחלפה" hidden>
        <div class="fr"><input id="wkFindQ" type="text" placeholder="חיפוש" aria-label="מה לחפש" autocomplete="off"><button id="wkFindNext" title="למקום הבא (Enter)">הבא</button><button id="wkFindPrev" title="למקום הקודם (Shift+Enter)">הקודם</button><button id="wkFindClose" title="סוגר את החלונית (Esc)" aria-label="סגירה">✕</button></div>
        <div class="fr"><input id="wkFindR" type="text" placeholder="להחליף ב..." aria-label="מה לכתוב במקום" autocomplete="off"><button id="wkFindOne" title="מחליף את המקום המסומן ועובר לבא">החלף</button><button id="wkFindAll" title="מחליף את כל המקומות בדף. ביטול אחד (Ctrl+Z) מחזיר הכול">החלף הכול</button></div>
        <div class="fc" id="wkFindCount" aria-live="polite"></div>
      </div>
      <div class="wk-intro" id="wkIntro" style="${introOk ? 'display:none' : ''}">
        <div class="wk-intro-l"><b>איך עובדים כאן?</b>
          <div>1. <b>לפתוח נושא:</b> לוחצים על שם הנושא ברשימה שבצד ימין, או על "סוגיה חדשה".</div>
          <div>2. <b>לכתוב:</b> לוחצים על הטקסט בדף וכותבים. לוחצים על הריבוע הקטן כדי להחליף אות. הכול נשמר לבד. Ctrl+Z מבטל, Ctrl+Y מחזיר, Ctrl+S שומר.</div>
          <div>3. <b>להוריד וורד:</b> בלשונית <b>"הדפסה וקבצים"</b> לוחצים על "וורד סגור" או על "וורד פתוח". כל לחיצה מורידה קובץ אחד. כך גם "PDF סגור" ו"PDF פתוח".</div>
          <div>4. <b>להדפיס:</b> בלשונית <b>"הדפסה וקבצים"</b> לוחצים על "הדפסת סגור" או על "הדפסת פתוח". הדף מוצג, וחלון ההדפסה נפתח מיד.</div>
          <div>5. <b>לשנות כותרת:</b> לוחצים על <b>"עריכת כותרת"</b> ליד שם הסוגיה הפתוחה, או על "שינוי שם" ברשימה. שם, פרק ומספר נושא, ושתי המילים בצדדים.</div>
          <div>6. <b>לוח הכלים:</b> הכלים מחולקים ללשוניות: <b>עריכה</b> (מודגש, גודל, יישור, אותיות, שורה חדשה), <b>הוספה</b> (שלב, סיכומים, משנה, הכנסת גמרא), <b>הדפסה וקבצים</b>. "ביטול", "חזרה", סגור/פתוח ו"לרשימה" תמיד למעלה.</div>
          <details><summary>עוד הסברים</summary><div class="wk-more">עורכים בלשונית <b>סגור</b>. <b>בסיכום:</b> טקסט <b>מודגש</b> = קבוע, נשאר גם בפתוח. טקסט <b>רגיל (צבוע בצהוב)</b> = תשובה, בפתוח הוא הופך לקו. ריבוע במסגרת מקווקות = הצעה שעוד לא אושרה. <b>Enter</b> בשורת גמרא מפצל אותה במקום הסמן.</div></details>
        </div>
        <button class="wk-ok2" id="wkIntroOk">הבנתי</button>
      </div>
      <div class="wk-note" id="wkFontNote" style="display:none"></div>
      <div class="wk-body">
        <aside class="wk-nav" aria-label="חלונית ניווט">
          <div class="nv-h">הסוגיות שלי</div>
          <button class="nv-new" id="wkNavNew" title="פותח דף חדש וריק: שואל איזה פרק ואיזה נושא">+ סוגיה חדשה</button>
          <div class="nv-list" id="wkNavList"><div class="nv-empty">טוען...</div></div>
          <div class="nv-h">השלבים בסוגיה</div>
          <div class="nv-list" id="wkNavStages"></div>
        </aside>
        <div class="wk-wrap"><div id="wkSheet" class="pages"></div></div>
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
    sheet.addEventListener('focusin', edgeSpaceToNbsp);
    sheet.addEventListener('paste', onPaste);
    sheet.addEventListener('click', onClick);
    sheet.addEventListener('focusout', onFocusOutNumber);
    sheet.addEventListener('mousedown', startMishnaDrag);
    sheet.addEventListener('mousedown', selMouseDown);
    sheet.addEventListener('keydown', shortEnter, true);
    sheet.addEventListener('mousemove', selMouseMove);
    sheet.addEventListener('mouseup', () => { SEL_DRAG = null; });
    sheet.addEventListener('copy', e => onCopyCut(e, false));
    sheet.addEventListener('cut', e => onCopyCut(e, true));
    // גרירת טקסט מסומן בעכבר (גרור ושחרר) הייתה מזיזה את הטקסט לשורה אחרת בלי שהרב ביקש: חוסמים
    sheet.addEventListener('dragstart', e => { if (MODE !== 'open') e.preventDefault(); });
    sheet.addEventListener('drop', e => e.preventDefault());
    ROOT.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    // לחיצה על כפתור בסרגל לא לוקחת את הסמן מהטקסט (חוץ מתיבת הבחירה של הגודל)
    ROOT.querySelectorAll('.wk-top button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
    ROOT.querySelectorAll('.wk-tab').forEach(b => b.onclick = () => setRibbonTab(b.dataset.tab));
    setRibbonTab(getRibbonTab());
    // חלונית הניווט נצמדת מתחת לסרגל העליון בגובהו האמיתי (הסרגל משתנה לפי הלשונית ורוחב המסך)
    const topBar = ROOT.querySelector('.wk-top'), navBox = ROOT.querySelector('.wk-nav');
    const fitNav = () => { if (topBar && navBox) { navBox.style.top = topBar.offsetHeight + 'px'; navBox.style.maxHeight = 'calc(100vh - ' + topBar.offsetHeight + 'px)'; } };
    fitNav();
    if (topBar && window.ResizeObserver) new ResizeObserver(fitNav).observe(topBar);
    $('#wkEditTitle').onclick = editTitleInEditor;
    $('#wkBold').onclick = doBold;
    $('#wkItalic').onclick = () => doFmt('italic');
    $('#wkUnder').onclick = () => doFmt('underline');
    $('#wkColor').onclick = e => openPal('#wkPalC', e.currentTarget);
    $('#wkMark').onclick = e => openPal('#wkPalM', e.currentTarget);
    $('#wkFind').onclick = () => openFind(false);
    $('#wkClear').onclick = clearFmt;
    $('#wkBul').onclick = () => toggleList('bul');
    $('#wkList').onclick = () => toggleList('num');
    $('#wkLh').onchange = e => { const v = e.target.value; e.target.blur(); setLineSpace(v); };
    bindFind();
    ROOT.querySelectorAll('.wk-pal button').forEach(b => b.onclick = () => { const key = b.parentElement.dataset.key; closePals(); setColor(key, b.dataset.col); });
    $('#wkUndo').onclick = undo;
    $('#wkRedo').onclick = redo;
    $('#wkSize').onchange = e => { const v = +e.target.value; if (v) applySize(v); };
    ROOT.querySelectorAll('[data-al-btn]').forEach(b => b.onclick = () => setAlign(b.dataset.alBtn));
    $('#wkAddLine').onclick = () => insertBlock(false);
    $('#wkAddHead').onclick = () => insertBlock(true);
    ROOT.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => { INS_POS = b.dataset.ins; ROOT.querySelectorAll('[data-ins]').forEach(x => x.classList.toggle('on', x === b)); });
    $('#wkAddStage').onclick = () => ribbonAdd('addstage');
    $('#wkSplitStage').onclick = splitStage;
    $('#wkMergeStage').onclick = mergeStage;
    $('#wkStageUp').onclick = () => moveStage(-1);
    $('#wkStageDown').onclick = () => moveStage(1);
    $('#wkLineUp').onclick = () => moveLine(-1);
    $('#wkLineDown').onclick = () => moveLine(1);
    $('#wkAddFree').onclick = () => insertBlock(false, true);
    $('#wkSplitTopic').onclick = splitTopic;
    $('#wkMergeTopic').onclick = mergeTopic;
    $('#wkAddSum').onclick = () => ribbonAdd('addsum', 'sum');
    $('#wkAddShort').onclick = () => ribbonAdd('addsum', 'short');
    $('#wkNum').onclick = toggleShortNum;
    $('#wkHang').onclick = toggleShortHang;
    $('#wkCont').onclick = () => shortBreak(true);
    $('#wkMishnaOn').onclick = mishnaOn;
    $('#wkMishnaOff').onclick = mishnaOff;
    $('#wkMpR').onclick = () => mishnaPos('r');
    $('#wkMpC').onclick = () => mishnaPos('c');
    $('#wkMpL').onclick = () => mishnaPos('l');
    $('#wkMwMinus').onclick = () => mishnaWidth(-10);
    $('#wkMwPlus').onclick = () => mishnaWidth(10);
    ROOT.querySelectorAll('[data-k]').forEach(b => b.onclick = () => setLetter(b.dataset.k));
    $('#wkNavNew').onclick = newFromNav;
    $('#wkIntroOk').onclick = () => { try { localStorage.setItem('wkv-intro-ok', '1'); } catch (e) { } $('#wkIntro').style.display = 'none'; };
    $('#wkHelp').onclick = () => { const i = $('#wkIntro'); i.style.display = i.style.display === 'none' ? '' : 'none'; };
    $('#wkWordC').onclick = () => exportWord(false);
    $('#wkWordO').onclick = () => exportWord(true);
    $('#wkPdfC').onclick = e => exportPdf('closed', e.currentTarget);
    $('#wkPdfO').onclick = e => exportPdf('open', e.currentTarget);
    $('#wkPrintOpen').onclick = () => printMode('open');
    $('#wkPrintClosed').onclick = () => printMode('closed');
    $('#wkPrintSet').onclick = printSettings;
    $('#wkInsert').onclick = () => { if (needEdit()) openInsertDialog(); };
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
    const seq = ++OPEN_SEQ;
    const g = await getPage(id, 'לא הצלחתי לפתוח: ');
    if (!g || seq !== OPEN_SEQ) return;
    if (!(await flush())) return;   // מה שהוקלד בדף הנוכחי בזמן ההמתנה נשמר לפני המעבר
    if (seq !== OPEN_SEQ) return;
    dirty = false;
    showEditor(g.data, { id, title: recordTitle(g.data) });
  }
  async function openJsonFile(f) {
    if (!(await flush())) return;
    loadJsonFile(f, async d => {
      const res = await resolveOpen(d);
      if (res.id) { await openRecord(res.id); return; }
      if (!(await flush())) return;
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
      if (!(await flush())) return;
      showEditor(d, { id: null, title: '' }); scheduleSave();
      toast(`נטענה סוגיה ${d.number}: ${d.stages.length} שלבים. ההצעות לריבועים מסומנות במסגרת מקווקות.`, 5000);
    } catch (err) { alert('לא הצלחתי לטעון את הקובץ: ' + err.message); }
  }

  /* ---------- רשימת הדפים השמורים ---------- */
  async function showList() {
    OPEN_SEQ++;   // טעינה של דף שעוד ממתינה לא תחזיר את העורך אחרי החזרה לרשימה
    view = 'list'; S = null; CUR = null;
    ROOT.innerHTML = `<div class="wkv-root"><header class="wk-gmbar"><h1><i class="bi bi-journal-text"></i> וקשרתם וכתבתם</h1><span class="wk-net" id="wkNet" hidden></span><a class="wk-gmbtn" href="#home" data-home title="חזרה לאתר הראשי">האתר הראשי</a></header><div class="wk-list">
      <div class="wk-bar" style="position:static;border-radius:14px;margin-bottom:12px">
        <h2 style="margin:0;flex:1;font-size:1.6rem">הסוגיות שלי</h2>
        <button class="wk-big wk-bigger" id="wkNew">+ סוגיה חדשה</button>
        <label class="wk-btn">פתיחת גיבוי<input id="wkLoadList" type="file" accept=".json" hidden></label>
        <label class="wk-btn">ייבוא מוורד<input id="wkImportList" type="file" accept=".docx" hidden></label>
      </div>
      <div class="wk-bar" style="position:static;border-radius:14px;margin-bottom:12px">
        <b style="flex:1">חוברת אחת מכל הסוגיות, עם מפתח עניינים ומספרי עמודים רצופים</b>
        <button id="wkBkPdfC">PDF סגור</button><button id="wkBkPdfO">PDF פתוח</button><button id="wkBkWdC">וורד סגור</button><button id="wkBkWdO">וורד פתוח</button>
      </div>
      <div class="wk-bar" style="position:static;border-radius:14px;margin-bottom:12px">
        <b style="flex:1">דף סיכומים נפרד: בוחרים סוגיות, ומורידים לוורד או מדפיסים</b>
        <button id="wkSumAll">כל הסיכומים</button><button id="wkSumReg">סיכומים</button><button id="wkSumShort">סיכומים קצרים</button>
      </div>
      <div class="wk-sub">הסוגיות מסודרות לפי פרק ונושא. לוחצים על "פתח" כדי לערוך סוגיה, או על "סוגיה חדשה" כדי לפתוח דף חדש.</div>
      <div class="wk-card" id="wkCards"><div class="wk-empty">טוען...</div></div>
    </div></div>`;
    $('#wkNew').onclick = () => newFromList();
    $('#wkSumAll').onclick = e => exportSums('all', e.currentTarget);
    $('#wkSumReg').onclick = e => exportSums('sum', e.currentTarget);
    $('#wkSumShort').onclick = e => exportSums('short', e.currentTarget);
    $('#wkBkPdfC').onclick = e => exportBookletPdf('closed', e.currentTarget);
    $('#wkBkPdfO').onclick = e => exportBookletPdf('open', e.currentTarget);
    $('#wkBkWdC').onclick = e => exportBookletWord(false, e.currentTarget);
    $('#wkBkWdO').onclick = e => exportBookletWord(true, e.currentTarget);
    $('#wkLoadList').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openJsonFile(f); };
    $('#wkImportList').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFromList(f); };
    const r = await Store.list();
    const box = $('#wkCards');
    if (!r.ok) { box.innerHTML = '<div class="wk-empty">לא הצלחתי לטעון את הרשימה: ' + esc(r.error) + '</div>'; return; }
    if (!r.data.length) { box.innerHTML = '<div class="wk-empty">אין עדיין סוגיות שמורות. לחצו "סוגיה חדשה" או "ייבוא מוורד".</div>'; return; }
    if (r.data.some(x => parseTitle(x.title).mas !== BK_NAME)) await loadShas();   // שמות הפרקים של מסכתות אחרות
    if (!box.isConnected) return;
    let lastCh = null, h = '';
    r.data.forEach(x => {
      const p = parseTitle(x.title), grp = p.ch < 900 ? p.mas + '|' + p.ch : 'אחר';
      if (grp !== lastCh) { lastCh = grp; const nm = chapterName(p.mas, p.ch); h += `<div class="wk-chh">${p.ch < 900 ? esc(chapterLabel(p.mas, p.ch)) + (nm ? ' – ' + esc(nm) : '') : 'אחר'}</div>`; }
      h += `<div class="wk-row" data-id="${esc(x.id)}">
        <span class="wk-t">${esc(x.title)}</span>
        <span class="wk-d">${x.updated_at ? esc(new Date(x.updated_at).toLocaleDateString('he-IL')) : ''}</span>
        <button data-a="open">פתח</button><button data-a="rename" title="משנה את הפרק, מספר הנושא, השם והמילים בצדדים. הרשימה מסודרת לפי המספר, ולכן שינוי המספר מזיז את הנושא ברשימה">שינוי שם</button><button data-a="dup">שכפול</button><button data-a="del" class="wk-danger" title="מוחק את הסוגיה הזאת לצמיתות (שואל לפני כן)">מחק</button></div>`;
    });
    box.innerHTML = h;
    box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => rowAction(b.dataset.a, b.closest('.wk-row').dataset.id, r.data));
  }
  async function newFromList() {
    const v = await newSugyaDialog();
    if (!v) return;
    showEditor(newSugyaData(v.chapter, v.number, v.title), { id: null, title: '' });
    scheduleSave();
    if (v.msg) toast(v.msg, 6000);
  }

  async function rowAction(a, id, list) {
    const row = list.find(x => x.id === id);
    if (a === 'open') {
      const seq = ++OPEN_SEQ;
      const g = await getPage(id, 'לא הצלחתי לפתוח: ');
      if (!g || seq !== OPEN_SEQ) return;
      showEditor(g.data, { id, title: row.title });
    } else if (a === 'rename') {
      const g = await getPage(id, 'לא הצלחתי לפתוח: '); if (!g) return;
      const was = { ver: verOf(g.data) };
      const data = normalize(copyOf(g.data));
      const v = await titleDialog(data); if (!v) return;
      applyTitleToData(data, v);
      const u = await Store.update(id, recordTitle(data) + ([COPY_MARK, MASK_MARK].find(m => String(row.title || '').endsWith(m)) || ''), data, was);
      if (!u.ok) { alert(u.conflict ? 'הדף נערך בינתיים בלשונית אחרת, ולכן השם לא שונה. נסו שוב.' : 'השינוי לא נשמר: ' + u.error); return; }
      toast(v.msg || 'הכותרת עודכנה.', v.msg ? 6000 : 2600); showList();
    } else if (a === 'dup') {
      const g = await getPage(id, 'לא הצלחתי לשכפל: '); if (!g) return;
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
      showEditor(g.ok ? g.data : d, { id: c.id, title: recordTitle(d), nover: !g.ok });
    } catch (err) { alert('לא הצלחתי לטעון את הקובץ: ' + err.message); }
  }

  /* ---------- כניסה ---------- */
  function mount(target) {
    ROOT = target;
    // ניקוי טיימר/חלון פתוח מהכניסה הקודמת
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; if (S && CUR && dirty) doSave(); }
    document.querySelectorAll('.wk-modal-bg').forEach(x => x.remove());
    TOPIC_BUSY = false; SHORT_ASK = false;
    // בהמשך: אם הדף נסגר עם שינוי שלא נשמר, נשמור לפני מעבר (ראו wkBack)
    if (!window.__wkvStyled) {
      window.__wkvStyled = true;
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'wkv/wkv.css';
      document.head.appendChild(l);
    }
    // שינויים שנשארו מכניסה קודמת (בלי רשת) נשלחים לאתר, וכל 20 שניות בודקים שוב
    if (!isLocal()) { startSyncTimer(); syncNow(); }
    showList();
  }
  window.PAGE_RENDERERS = window.PAGE_RENDERERS || {};
  window.PAGE_RENDERERS.wkv = mount;
  // שכבת המצב הלא מקוון: לבדיקות בלבד (המסך לא צריך אותה מבחוץ)
  window.__wkvOffline = { isMasked, Store, idle: () => BG, flush: syncNow, flushOnce, runFlush, applyOp, RS, ownerId, queueOf, pagesOf, pageGet, idbOpen, owner: () => OWNER, netOk: () => NET_OK, notice: () => NOTICE, setNetMs: v => { NET_MS = v; } };
})();
