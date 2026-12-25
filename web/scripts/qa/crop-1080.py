# 从 1920x1080 截图按原生像素裁切一块（不缩放、不锐化），用于逐项判断对象。
# 用法：python scripts/qa/crop-1080.py <输入.png> <输出.png> x y w h [放大倍数]
import sys
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
x, y, w, h = (int(v) for v in sys.argv[3:7])
k = float(sys.argv[7]) if len(sys.argv) > 7 else 1.0
im = Image.open(src).convert('RGB').crop((x, y, x + w, y + h))
if k != 1.0:
    im = im.resize((round(w * k), round(h * k)), Image.NEAREST if k >= 2 else Image.LANCZOS)
im.save(out)
print(out, im.size)
