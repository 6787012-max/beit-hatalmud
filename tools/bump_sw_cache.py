# מעלה באחד את מספר המטמון של sw.js, לפי המספר שיש באותו רגע בקובץ (לא מספר קבוע).
# שימוש: python tools/bump_sw_cache.py <נתיב לשורש הריפו>
# לא דוחף ולא מריץ כלום מעבר לעריכת sw.js.
import re
import sys
import os

root = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = os.path.join(root, 'sw.js')
with open(path, encoding='utf-8') as f:
    src = f.read()
m = re.search(r"const CACHE = 'cv3-v(\d+)';", src)
if not m:
    raise SystemExit('לא נמצא const CACHE = cv3-vNNN ב-sw.js')
n = int(m.group(1))
new = src.replace(m.group(0), "const CACHE = 'cv3-v%d';" % (n + 1), 1)
with open(path, 'w', encoding='utf-8', newline='') as f:
    f.write(new)
print('cv3-v%d -> cv3-v%d' % (n, n + 1))
