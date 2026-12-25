# 把一组 1920x1080 截图拼成融合图，用于全局初筛。
# 用法：python scripts/qa/contact-sheet-1080.py <目录> <输出.png> [列数] [单格宽] [起始序号] [张数]
import sys, os
from PIL import Image, ImageDraw

src, out = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 2
cw = int(sys.argv[4]) if len(sys.argv) > 4 else 640
start = int(sys.argv[5]) if len(sys.argv) > 5 else 0
count = int(sys.argv[6]) if len(sys.argv) > 6 else 4
files = sorted(f for f in os.listdir(src) if f.endswith('-1080p.png'))[start:start + count]
ch = round(cw * 9 / 16)
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cw, rows * ch), (12, 12, 14))
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    im = Image.open(os.path.join(src, f)).convert('RGB').resize((cw, ch), Image.LANCZOS)
    x, y = (i % cols) * cw, (i // cols) * ch
    sheet.paste(im, (x, y))
    d.rectangle([x, y, x + cw - 1, y + 15], fill=(0, 0, 0))
    d.text((x + 4, y + 2), f.replace('-1080p.png', ''), fill=(255, 220, 120))
sheet.save(out)
print(out, sheet.size, len(files))
