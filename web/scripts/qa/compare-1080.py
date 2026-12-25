# 同机位同尺度的前后对照：上下拼接两块原生像素裁切（不缩放、不锐化）。
# 用法：python scripts/qa/compare-1080.py <前.png> <后.png> <输出.png> x y w h
import sys
from PIL import Image, ImageDraw

a, b, out = sys.argv[1], sys.argv[2], sys.argv[3]
x, y, w, h = (int(v) for v in sys.argv[4:8])
ia = Image.open(a).convert('RGB').crop((x, y, x + w, y + h))
ib = Image.open(b).convert('RGB').crop((x, y, x + w, y + h))
sheet = Image.new('RGB', (w, h * 2 + 4), (20, 20, 24))
sheet.paste(ia, (0, 0)); sheet.paste(ib, (0, h + 4))
d = ImageDraw.Draw(sheet)
d.rectangle([0, 0, 70, 15], fill=(0, 0, 0)); d.text((4, 2), 'BEFORE', fill=(255, 220, 120))
d.rectangle([0, h + 4, 60, h + 19], fill=(0, 0, 0)); d.text((4, h + 6), 'AFTER', fill=(120, 255, 180))
sheet.save(out)
print(out, sheet.size)
