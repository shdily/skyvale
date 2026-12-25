"""8K 微块工具：定位图（带 8K 坐标网格）与严格 1:1 微块裁切。

纪律（shift-template-v5 第二节）：
- 裁切必须从 7680x4320 原生帧直接取，块内像素不得做任何处理（不缩放/不锐化/不调对比）。
- 单块边长 512~768，原图 1:1。
- 拼图只在块外加标签。
- 定位图仅用于确定坐标，属于融合图，不作为画质对比依据。

用法：
  python scripts/qa/microblocks.py locate --out DIR --frame name=path [name=path ...]
  python scripts/qa/microblocks.py crop   --registry registry.json --out DIR
"""
import argparse
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

Image.MAX_IMAGE_PIXELS = None
NATIVE = (7680, 4320)
MIN_SIZE, MAX_SIZE = 512, 768


def load_font(size):
    for candidate in (
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if os.path.isfile(candidate):
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def assert_native(path):
    with Image.open(path) as im:
        if im.size != NATIVE:
            raise SystemExit(f"{path}: 不是 {NATIVE[0]}x{NATIVE[1]} 原生帧，实际 {im.size}")
        return im.mode


# ---------------------------------------------------------------- locate


def cmd_locate(args):
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    panels = []
    for spec in args.frame:
        name, _, path = spec.partition("=")
        assert_native(path)
        im = Image.open(path).convert("RGB")
        pw, ph = args.panel, int(args.panel * NATIVE[1] / NATIVE[0])
        small = im.resize((pw, ph), Image.LANCZOS)
        im.close()
        d = ImageDraw.Draw(small)
        scale = pw / NATIVE[0]
        font = load_font(15)
        for gx in range(0, NATIVE[0] + 1, args.grid):
            x = int(gx * scale)
            d.line([(x, 0), (x, ph)], fill=(255, 255, 0), width=1)
            d.text((x + 3, 2), str(gx), fill=(255, 255, 0), font=font)
        for gy in range(0, NATIVE[1] + 1, args.grid):
            y = int(gy * scale)
            d.line([(0, y), (pw, y)], fill=(0, 255, 255), width=1)
            d.text((3, y + 2), str(gy), fill=(0, 255, 255), font=font)
        band = 26
        canvas = Image.new("RGB", (pw, ph + band), (16, 16, 16))
        canvas.paste(small, (0, band))
        ImageDraw.Draw(canvas).text((6, 4), f"{name}  {path}", fill=(255, 255, 255), font=font)
        panels.append(canvas)

    cols = args.cols
    rows = (len(panels) + cols - 1) // cols
    cw = max(p.width for p in panels)
    ch = max(p.height for p in panels)
    pad = 8
    sheet = Image.new("RGB", (cols * cw + (cols + 1) * pad, rows * ch + (rows + 1) * pad), (0, 0, 0))
    for i, p in enumerate(panels):
        x = pad + (i % cols) * (cw + pad)
        y = pad + (i // cols) * (ch + pad)
        sheet.paste(p, (x, y))
    target = out / "locator.png"
    sheet.save(target)
    print(json.dumps({"locator": str(target), "size": sheet.size, "panels": len(panels)}, ensure_ascii=False))


# ---------------------------------------------------------------- crop


def crop_block(path, x, y, size):
    """严格 1:1 裁切：只做 crop，不做任何重采样或像素处理。"""
    im = Image.open(path)
    if im.size != NATIVE:
        raise SystemExit(f"{path}: 不是原生帧 {im.size}")
    if not (MIN_SIZE <= size <= MAX_SIZE):
        raise SystemExit(f"size={size} 超出 {MIN_SIZE}~{MAX_SIZE}")
    if x < 0 or y < 0 or x + size > NATIVE[0] or y + size > NATIVE[1]:
        raise SystemExit(f"({x},{y},{size}) 越界")
    block = im.crop((x, y, x + size, y + size))
    im.close()
    return block


def label_block(block, text, sub):
    band = 46
    canvas = Image.new("RGB", (block.width, block.height + band), (16, 16, 16))
    canvas.paste(block, (0, band))
    d = ImageDraw.Draw(canvas)
    d.text((6, 3), text, fill=(255, 255, 255), font=load_font(17))
    d.text((6, 25), sub, fill=(180, 220, 255), font=load_font(14))
    return canvas


def cmd_crop(args):
    reg = json.loads(Path(args.registry).read_text(encoding="utf-8"))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    blocks = reg["blocks"]
    results = []
    for bid, spec in blocks.items():
        size = int(spec.get("size", 768))
        x, y = int(spec["x"]), int(spec["y"])
        frame = spec["frame"]
        source = spec["source"]
        assert_native(frame)
        block = crop_block(frame, x, y, size)
        tag = f"{bid}__x{x}-{x + size}__y{y}-{y + size}__{source}"
        raw = out / f"{tag}.png"
        block.save(raw)  # 原始 1:1 块，块内零处理
        results.append(
            {
                "id": bid,
                "target": spec.get("target", ""),
                "source": source,
                "frame": frame,
                "x0": x,
                "y0": y,
                "x1": x + size,
                "y1": y + size,
                "size": size,
                "file": str(raw),
            }
        )

    # 索引拼图：块外加标签，块内原样
    per_sheet = int(reg.get("per_sheet", 3))
    cols = int(reg.get("cols", 3))
    sheets = []
    for i in range(0, len(results), per_sheet):
        chunk = results[i : i + per_sheet]
        tiles = []
        for r in chunk:
            block = Image.open(r["file"])
            tiles.append(
                label_block(
                    block,
                    f"{r['id']} · {r['target']} · {r['source']}",
                    f"x{r['x0']}-{r['x1']} y{r['y0']}-{r['y1']} · 1:1 · {r['size']}px",
                )
            )
        rows = (len(tiles) + cols - 1) // cols
        cw = max(t.width for t in tiles)
        ch = max(t.height for t in tiles)
        pad = 10
        sheet = Image.new("RGB", (cols * cw + (cols + 1) * pad, rows * ch + (rows + 1) * pad), (0, 0, 0))
        for j, t in enumerate(tiles):
            sheet.paste(t, (pad + (j % cols) * (cw + pad), pad + (j // cols) * (ch + pad)))
        name = f"index-{i // per_sheet + 1:02d}.png"
        sheet.save(out / name)
        sheets.append(str(out / name))

    manifest = {"blocks": results, "index_sheets": sheets}
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"blocks": len(results), "index": sheets}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    loc = sub.add_parser("locate")
    loc.add_argument("--out", required=True)
    loc.add_argument("--frame", action="append", required=True, help="name=path")
    loc.add_argument("--panel", type=int, default=1180)
    loc.add_argument("--grid", type=int, default=500)
    loc.add_argument("--cols", type=int, default=2)
    loc.set_defaults(fn=cmd_locate)
    cr = sub.add_parser("crop")
    cr.add_argument("--registry", required=True)
    cr.add_argument("--out", required=True)
    cr.set_defaults(fn=cmd_crop)
    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
