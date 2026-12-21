// mishna-view.js — פונקציות תצוגה משותפות לתלמיד ולמורה: טקסט צבוע, משוב בעברית, גרף עוצמה וגובה צליל,
// ציר זמן אינטראקטיבי (לחיצה על מילה משמיעה מאותו רגע), ומפת חום על נוסח המשנה.
// כך התלמיד והרב רואים בדיקת אותו דבר. מחזיר HTML מוכן (מוגן ב-esc).
(function () {
  'use strict';
  var MT = window.MT;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // משוב בעברית מתוך השוואת הטקסט והניתוח
  // pace (אופציונלי): תוצאת MTP.analyzePace. כשיש, העצירות והקצב מוצגים בבלוק "מהירות" נפרד ולא כאן.
  function feedbackLines(res, an, pace) {
    var hasPace = !!(pace && !pace.empty);
    var s = res.stats, out = [];
    if (res.transcriptWarning) out.push(res.transcriptWarning);
    if (s.missingWords) out.push('חסרו ' + s.missingWords + ' מילים.');
    res.skips.forEach(function (k) { out.push('דילגת על קטע: "' + k.words + '".'); });
    if (res.repeats && res.repeats.length) out.push('חזרת על: ' + res.repeats.slice(0, 5).map(function (r) { return '"' + r.word + '"'; }).join(', ') + '.');
    if (s.wrongWords) out.push(s.wrongWords + ' מילים נאמרו אחרת מהנוסח.');
    if (s.unsureWords) out.push(s.unsureWords + ' מילים לא ברורות לזיהוי. כדאי להקשיב להן. הן לא נספרות כטעות.');
    if (s.extraWords) out.push('הוספת ' + s.extraWords + ' מילים שלא בנוסח.');
    if (s.pronWords) out.push(s.pronWords + ' מילים נאמרו בהגייה מקובלת, ולא נספרו כטעות.');
    if (an && !an.empty) {
      if (!hasPace && an.longPauseCount) {
        out.push(an.longPauseCount + ' הפסקות ארוכות (מעל שנייה וחצי). ' +
          an.pauses.slice(0, 4).map(function (p) { return 'בערך אחרי מילה ' + p.approxWord; }).join(', ') + '.');
      }
      if (!hasPace && an.paceRatio != null) {
        if (an.paceRatio < 0.85) out.push('הקצב איטי מהיעד (' + an.targetWpm + ' מילים בדקה).');
        else if (an.paceRatio > 1.15) out.push('הקצב מהיר מהיעד (' + an.targetWpm + ' מילים בדקה).');
      }
      if (an.volume && an.volume.tooQuiet) out.push('הקול נשמע חלש. נסה לדבר קצת יותר חזק.');
      if (an.volume && an.volume.tooLoud) out.push('הקול חורג לגבול (חיתוך). נסה לדבר קצת רחוק יותר מהמיקרופון.');
      if (an.volume && an.volume.unstable) out.push('העוצמה משתנה הרבה לאורך ההקלטה.');
      if (an.tone && an.tone.monotone) out.push('הקול נשמע חד-גוני. זו הערכה בלבד, ואינה נכללת בציון.');
    }
    if (!out.length) out.push('מעולה, לא נמצאו סטיות מהנוסח.');
    return out;
  }

  // כותרת התוצאה: אילו מילים נאמרו נכון (X מתוך Y). "לא ברור" מוצג בנפרד ולא נספר כטעות.
  function wordsHeadlineHtml(stats) {
    var s = stats || {}, y = s.expectedWords || 0, x = s.correctWords || 0;
    var extra = [];
    if (s.unsureWords) extra.push(s.unsureWords + ' לא ברורות');
    if (s.missingWords) extra.push(s.missingWords + ' חסרות');
    if (s.wrongWords) extra.push(s.wrongWords + ' נאמרו אחרת');
    return '<div class="mt-headline" role="status"><b>' + x + ' מתוך ' + y + '</b><span> מילים נאמרו נכון</span>' +
      (extra.length ? '<small>' + esc(extra.join(' · ')) + '</small>' : '') + '</div>';
  }

  // מהירות לתלמיד: שורה או שתיים פשוטות
  function paceStudentHtml(pace) {
    var lines = (window.MTP && pace) ? window.MTP.studentLines(pace) : [];
    if (!lines.length) return '<h3>מהירות</h3><p class="mt-muted">אין מספיק מילים כדי למדוד מהירות.</p>';
    return '<h3>מהירות</h3><ul class="mt-list mt-pace">' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
  }

  // מהירות לרב: פירוט מלא (זמנים, קצב ברוטו ונטו, כל העצירות מעל הסף, והספים)
  function paceTeacherHtml(pace) {
    if (!pace || pace.empty) return '<h3>מהירות</h3><p class="mt-muted">אין מספיק מילים כדי למדוד מהירות.</p>';
    var MTP = window.MTP, TH = MTP.TH, KT = MTP.KIND_TEXT;
    var rows = pace.pauses.map(function (p) {
      return '<tr><td>' + esc(MTP.where(p)) + '</td><td>' + p.atSec + ' שנ׳</td><td><b>' + p.sec + ' שנ׳</b>' + (p.long ? ' (ארוכה)' : '') +
        '</td><td>' + esc(KT[p.kind]) + '</td><td>מעל ' + p.showAbove + ' מוצגת, מעל ' + p.longAbove + ' ארוכה</td></tr>';
    }).join('');
    return '<h3>מהירות</h3>' +
      '<div class="mt-kpis">' +
      '<div class="mt-kpi"><span>זמן קריאה (מהמילה הראשונה עד האחרונה)</span><b>' + pace.totalSec + ' שנ׳</b></div>' +
      (pace.recordSec != null ? '<div class="mt-kpi"><span>אורך ההקלטה</span><b>' + pace.recordSec + ' שנ׳</b></div>' : '') +
      '<div class="mt-kpi"><span>מילים בדקה (כולל עצירות)</span><b>' + pace.wpm + '</b></div>' +
      '<div class="mt-kpi"><span>מילים בדקה (בלי העצירות שמוצגות)</span><b>' + pace.wpmNet + ' (יעד ' + pace.targetWpm + ')</b></div>' +
      '<div class="mt-kpi"><span>עצירות מעל הסף / ארוכות</span><b>' + pace.shownCount + ' / ' + pace.longCount + '</b></div>' +
      '</div>' +
      '<p class="mt-muted">' + esc(MTP.STATUS_TEXT[pace.status]) + '. ' + pace.wordCount + ' מילים נשמעו, סך העצירות המוצגות: ' + pace.pauseSec + ' שנ׳.</p>' +
      (rows ? '<div style="overflow-x:auto"><table class="mt-table"><thead><tr><th>מיקום</th><th>בשנייה</th><th>אורך</th><th>סוג</th><th>סף</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            : '<p class="mt-muted">לא היו עצירות מעל הסף.</p>') +
      '<p class="mt-foot">ספים (שניות שקט בין מילים): באמצע משפט ' + TH.mid.show + ' מוצגת ו-' + TH.mid.long + ' ארוכה; אחרי פסיק ' + TH.clause.show + ' ו-' + TH.clause.long +
      '; בסוף משפט ' + TH.sentence.show + ' ו-' + TH.sentence.long + '. עד שנייה היא קצב קריאה רגיל ואינה מוצגת. הזמנים מהמנוע מדויקים בערך, והמקום נקבע לפי המילה האחרונה בנוסח שתאמה למה שנאמר.</p>';
  }

  // טקסט צבוע: ירוק נכון, אדום חסר (או אות שגויה), כתום שגוי עם מה שנאמר, כחול נוסף, מקווקו לא ברור
  function renderText(display) {
    return (display || []).map(function (d) {
      if (d.k === 'ok') {
        if (d.pron) return '<span class="mt-ok mt-pron" title="הגייה מקובלת: אמרת ' + esc(d.got) + '">' + esc(d.text) + '</span>';
        return '<span class="mt-ok">' + esc(d.text) + '</span>';
      }
      if (d.k === 'miss') return '<span class="mt-miss">' + esc(d.text) + '</span>';
      if (d.k === 'extra') return '<span class="mt-extra" title="נוסף">' + esc(d.text) + '</span>';
      if (d.k === 'unsure') {
        return '<span class="mt-unsure" title="לא ברור, כדאי להקשיב">' + esc(d.text) +
          ' <small>(לא ברור)</small></span>';
      }
      var inner;
      if (d.similar && d.letters) {
        inner = d.letters.map(function (o) {
          if (o.t === 'ins') return '';
          if (o.t === 'eq') return esc(o.c);
          return '<span class="mt-miss">' + esc(o.c) + '</span>';
        }).join('');
      } else {
        inner = esc(d.text);
      }
      return '<span class="mt-wrong" title="אמרת: ' + esc(d.got) + '">' + inner +
        ' <small>(אמרת: ' + esc(d.got) + ')</small></span>';
    }).join(' ');
  }

  function legendHtml() {
    return '<div class="mt-legend"><span class="mt-ok">ירוק: נכון</span><span class="mt-miss">אדום: חסר או אות שגויה</span>' +
      '<span class="mt-wrong">כתום: נאמר אחרת</span><span class="mt-extra">כחול: נוסף</span>' +
      '<span class="mt-unsure">מקווקו: לא ברור, כדאי להקשיב (לא נספר כטעות)</span></div>';
  }

  // ציר זמן: כל מילה שנאמרה, לפי הזמן שלה. לחיצה משמיעה את ההקלטה מאותו רגע (data-t).
  // words: [w, start, end, conf] (הפורמט השמור). timing: {hesitations: [{beforeWord, sec}]}
  function timelineHtml(words, timing) {
    if (!words || !words.length) return '<p class="mt-muted">אין זמני מילים להקלטה הזו (התמלול נעשה בשרת).</p>';
    var hes = {};
    ((timing && timing.hesitations) || []).forEach(function (h) { hes[h.beforeWord] = h.sec; });
    var low = (MT && MT.UNSURE_CONF) || 0.6;
    var html = words.map(function (w, i) {
      var pause = hes[i] ? '<span class="mt-tl-pause" title="הפסקה לפני המילה">הפסקה ' + hes[i] + ' שנ׳</span>' : '';
      var cls = 'mt-tl-w' + (w[3] != null && w[3] < low ? ' mt-tl-low' : '');
      return pause + '<button type="button" class="' + cls + '" data-t="' + w[1] + '" title="השמע מכאן">' + esc(w[0]) + '</button>';
    }).join(' ');
    return '<div class="mt-tl" dir="rtl">' + html + '</div>';
  }

  // מפת חום על נוסח המשנה: כמה מההגשות טעו במילה (counts[i] = מספר הטעויות במילה i, n = מספר ההגשות)
  function heatHtml(bodyText, counts, n) {
    var toks = MT.tokens(bodyText || '');
    if (!toks.length) return '<p class="mt-muted">אין נוסח להצגה.</p>';
    return '<div class="mt-heat" dir="rtl">' + toks.map(function (t, i) {
      var c = counts[i] || 0;
      var f = n ? c / n : 0;
      var a = Math.min(0.85, f * 1.4);
      return '<span class="mt-heat-w" style="background:rgba(192,57,43,' + a.toFixed(2) + ')" title="' +
        Math.round(f * 100) + '% מההגשות">' + esc(t.raw) + '</span>';
    }).join(' ') + '</div>';
  }

  // גרף עוצמה (dB) וגובה צליל (נקודות) לאורך ההקלטה
  function graphSvg(series) {
    if (!series || series.length < 2) return '<p class="mt-muted">אין מספיק נתונים לגרף.</p>';
    var W = 600, H = 150, T = series[series.length - 1].t || 1;
    function x(t) { return (t / T) * (W - 10) + 5; }
    function yDb(db) { var v = Math.max(-80, Math.min(0, db)); return H - 6 - ((v + 80) / 80) * (H - 12); }
    var pts = series.map(function (p) { return x(p.t).toFixed(1) + ',' + yDb(p.db).toFixed(1); }).join(' ');
    var f0 = series.filter(function (p) { return p.f0 > 0; }).map(function (p) {
      var v = Math.max(75, Math.min(400, p.f0));
      var y = H - 6 - ((Math.log2(v / 75)) / Math.log2(400 / 75)) * (H - 12);
      return '<circle cx="' + x(p.t).toFixed(1) + '" cy="' + y.toFixed(1) + '" r="1.6" fill="var(--accent)" />';
    }).join('');
    return '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="גרף עוצמה וגובה צליל לאורך ההקלטה">' +
      '<polyline points="' + pts + '" fill="none" stroke="var(--primary)" stroke-width="2" />' + f0 + '</svg>' +
      '<p class="mt-foot">קו כחול: עוצמה (dB). נקודות חומות: גובה הצליל (הערכה בלבד).</p>';
  }

  // גרף קטן של הציון הכללי לאורך ניסיונות (למורה: התקדמות)
  function progressSvg(scores) {
    if (!scores.length) return '';
    var W = 600, H = 120, n = scores.length;
    function x(i) { return n === 1 ? W / 2 : 20 + (i / (n - 1)) * (W - 40); }
    function y(v) { return H - 14 - (Math.max(0, Math.min(100, v)) / 100) * (H - 28); }
    var pts = scores.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
    var dots = scores.map(function (v, i) {
      return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="4" fill="var(--primary)"/>' +
        '<text x="' + x(i).toFixed(1) + '" y="' + (y(v) - 8).toFixed(1) + '" text-anchor="middle" font-size="13" fill="var(--ink)">' + v + '</text>';
    }).join('');
    return '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="התקדמות הציון לאורך הניסיונות">' +
      (n > 1 ? '<polyline points="' + pts + '" fill="none" stroke="var(--primary)" stroke-width="2"/>' : '') + dots + '</svg>';
  }

  window.MTV = {
    esc: esc, feedbackLines: feedbackLines, wordsHeadlineHtml: wordsHeadlineHtml, paceStudentHtml: paceStudentHtml, paceTeacherHtml: paceTeacherHtml, renderText: renderText, legendHtml: legendHtml,
    graphSvg: graphSvg, progressSvg: progressSvg, timelineHtml: timelineHtml, heatHtml: heatHtml
  };
})();
