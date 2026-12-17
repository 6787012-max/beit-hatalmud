// mishna-view.js — פונקציות תצוגה משותפות לתלמיד ולמורה: טקסט צבוע, משוב בעברית, גרף עוצמה וגובה צליל.
// כך התלמיד והרב רואים בדיוק אותו דבר. מחזיר HTML מוכן (מוגן ב-esc).
(function () {
  'use strict';
  var MT = window.MT;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // משוב בעברית מתוך השוואת הטקסט והניתוח
  function feedbackLines(res, an) {
    var s = res.stats, out = [];
    if (res.transcriptWarning) out.push(res.transcriptWarning);
    if (s.missingWords) out.push('חסרו ' + s.missingWords + ' מילים.');
    res.skips.forEach(function (k) { out.push('דילגת על קטע: "' + k.words + '".'); });
    if (res.repeats && res.repeats.length) out.push('חזרת על: ' + res.repeats.slice(0, 5).map(function (r) { return '"' + r.word + '"'; }).join(', ') + '.');
    if (s.wrongWords) out.push(s.wrongWords + ' מילים נאמרו אחרת מהנוסח.');
    if (s.extraWords) out.push('הוספת ' + s.extraWords + ' מילים שלא בנוסח.');
    if (an && !an.empty) {
      if (an.longPauseCount) {
        out.push(an.longPauseCount + ' הפסקות ארוכות (מעל שנייה וחצי). ' +
          an.pauses.slice(0, 4).map(function (p) { return 'בערך אחרי מילה ' + p.approxWord; }).join(', ') + '.');
      }
      if (an.paceRatio != null) {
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

  // טקסט צבוע: ירוק נכון, אדום חסר (או אות שגויה), כתום שגוי עם מה שנאמר, כחול נוסף
  function renderText(display) {
    return (display || []).map(function (d) {
      if (d.k === 'ok') return '<span class="mt-ok">' + esc(d.text) + '</span>';
      if (d.k === 'miss') return '<span class="mt-miss">' + esc(d.text) + '</span>';
      if (d.k === 'extra') return '<span class="mt-extra" title="נוסף">' + esc(d.text) + '</span>';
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
      '<span class="mt-wrong">כתום: נאמר אחרת</span><span class="mt-extra">כחול: נוסף</span></div>';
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

  window.MTV = { esc: esc, feedbackLines: feedbackLines, renderText: renderText, legendHtml: legendHtml, graphSvg: graphSvg, progressSvg: progressSvg };
})();
