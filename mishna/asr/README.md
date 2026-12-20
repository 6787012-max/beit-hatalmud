# MTASR: תמלול עברי בדפדפן

מנוע תמלול עברי שרץ כולו בדפדפן (בלי שרת, בלי חשבון, בלי שליחת אודיו החוצה). המודל: `ivrit-ai/zipformer2-66m-streaming-he` בייצוא sherpa-onnx int8, על onnxruntime-web (WASM).

## שימוש

```html
<script src="mishna/asr/config.js"></script>   <!-- כתובת המודל: MTASR_CONFIG.MODEL_BASE -->
<script src="mishna/asr/mtasr.js"></script>
<script>
  if (MTASR.supported()) {
    await MTASR.load(function (p) { /* p: {file, loaded, total, index, count} */ });
    var s = MTASR.createStream();               // מתחילים הקלטה
    s.accept(float32Samples, 48000);            // בזמן ההקלטה, כמה פעמים שרוצים (קצב הדגימה של המיקרופון)
    var res = await s.finish();                 // {text, words:[{w,start,end,conf}], audioSec, computeMs}
    // תמלול בקריאה אחת:
    var res2 = await MTASR.transcribe(float32Samples16k, 16000);
  }
</script>
```

- `MTASR.supported()`: האם יש Worker ו-WebAssembly.
- `MTASR.load(onProgress)`: מוריד את המודל פעם אחת ושומר ב-Cache Storage. קריאה חוזרת מחזירה מיד.
- `MTASR.createStream()`: מחזיר `{accept(samples, rate), finish(), partial(), close()}`. התוצאה של `finish()` כוללת גם `text` וגם מילים.
- זמני מילה (`start`, `end`) בשניות מתחילת ההקלטה, לפי פריימי ה-encoder (40ms). `conf` הוא ממוצע ההסתברות של הטוקנים במילה.
- קצב דגימה שאינו 16kHz מומר אוטומטית (sinc חלון הנינג).
- בסוף ההקלטה מתווספות 0.8 שניות של שקט, כמו ב-`C:/phone-line/zip_transcribe.py`, כדי שהמילה האחרונה לא תיחתך.

## קבצים

| קובץ | תפקיד |
|---|---|
| `config.js` | כתובת בסיס המודל (`MODEL_BASE`). נקודת ההגדרה היחידה |
| `mtasr.js` | ה-API הראשי (`window.MTASR`), מדבר עם ה-worker |
| `mtasr-worker.js` | טעינת המודל, פענוח זורם (chunk של 141 פריימים שמתקדם ב-128), greedy search |
| `fbank.js` | fbank בזרימה, תואם kaldi-native-fbank (80 מל, 16kHz) |
| `resampler.js` | המרת קצב דגימה לתוך 16kHz |
| `vendor/` | onnxruntime-web 1.31.1 (MIT): `ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` |
| `tests/` | בדיקות (ראו למטה) |

## כתובת המודל

המודל אמור להיות בריפו ציבורי נפרד, `https://6787012-max.github.io/mtasr-model-he/` (עדיין לא נוצר). את התיקייה להעלות: מתוך `H:/mishna-baalpe/work/asr/model-repo`. הכתובת נקבעת ב-`config.js`.

## בדיקות

כל הבדיקות רצות ב-Chromium headless דרך Playwright, ולא פותחות חלונות.

- `tests/make_audio.py`: יוצר קבצי שמע ב-edge-tts (he-IL) מטקסט של משניות.
- `tests/ref_sherpa.py`: מנוע הייחוס ב-Python (sherpa-onnx), על אותו מודל.
- `tests/check_fbank.mjs` + `tests/ref_fbank.py`: בדיקת ה-fbank מול kaldi-native-fbank.
- `tests/make_model_repo.py`: בונה את תיקיית המודל ו-`model.json`.
- `tests/run_browser_tests.py`: התאמה מול sherpa (WER), טעינה קרה וחמה, מהירות, מכשיר חלש (CPU x4). `--perf` יוצר `PERF_LOCK` וממתין דקה (מאותת לסוכן אחר שיעצור את ה-CPU שלו).

## מגבלות

- נבדק רק ב-Chromium. Firefox, Safari ו-iOS לא נבדקו.
- ה-WASM רץ בתהליך אחד (`numThreads=1`), כי GitHub Pages לא שולח COOP/COEP.
- Cache Storage דורש הקשר מאובטח (https או localhost). בלעדיו המודל יורד בכל טעינה.
