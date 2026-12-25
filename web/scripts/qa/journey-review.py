"""Make numbered contact sheets of unmodified touch-play frames and an HTML index."""
import html
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageStat

root = Path(sys.argv[1])
frames = json.loads((root / "index.json").read_text(encoding="utf8"))
w, h = 422, 195
per_sheet = 12
links = []
review = []
for start in range(0, len(frames), per_sheet):
    page = frames[start:start + per_sheet]
    sheet = Image.new("RGB", (w * 3, (h + 22) * ((len(page) + 2) // 3)), "#142331")
    pen = ImageDraw.Draw(sheet)
    for n, frame in enumerate(page):
        x, y = n % 3 * w, n // 3 * (h + 22)
        path = root / frame["file"]
        with Image.open(path) as src:
            assert src.size in {(844, 390), (390, 844), (667, 375), (1920, 1080)}, src.size
            # Sample the middle of the playfield away from the HUD. A near-flat
            # frame merits inspection, but dark caves and transitions are legal.
            width, height = src.size
            field = src.crop((width*.28, height*.39, width*.72, height*.66)).convert('L')
            stats = ImageStat.Stat(field)
            review.append(dict(file=path.name, size=src.size, x=frame['x'], z=frame['z'],
                               std=round(stats.stddev[0], 2), mean=round(stats.mean[0], 2),
                               inspect=stats.stddev[0] < 8))
            src.thumbnail((w, h), Image.Resampling.LANCZOS)
            sheet.paste(src, (x+(w-src.width)//2, y+(h-src.height)//2))
        text = f'{path.stem}    {frame["time"]:.1f}s    {frame["x"]:.1f}, {frame["z"]:.1f}    {frame.get("realm") or "world"}'
        pen.text((x+6,y+h+4), text, fill="#f2dfb6")
        label = html.escape(frame.get("label") or "")
        flag = ' · 中央画面对比低，请复看' if review[-1]['inspect'] else ''
        links.append(f'<figure id="f{path.stem}"><a href="{path.name}"><img loading="lazy" src="{path.name}" alt="{label}"></a><figcaption>{text}{flag}<br>{label}</figcaption></figure>')
    sheet.save(root / f'sheet-{start//per_sheet+1:02d}.jpg', quality=94)
(root / "index.html").write_text("""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>晴岚物语 · 主线实走</title>
<style>body{margin:3vw;background:#10202e;color:#faf2d9;font:16px system-ui}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:2rem}
figure{margin:0}img{display:block;width:100%}figcaption{padding:.6rem;background:#1c3446}
figure:target{outline:3px solid #ffda89}</style>
<h1>晴岚物语 · 主线实走</h1><p>按原顺序显示画面编号、经过秒数、世界坐标和场地。点击画面查看原图。</p><main>"""
    + "".join(links) + "</main></html>",encoding="utf8")
(root / 'visibility.json').write_text(json.dumps(review, indent=2), encoding='utf8')
print(len(frames), "frames", [r['file'] for r in review if r['inspect']])
