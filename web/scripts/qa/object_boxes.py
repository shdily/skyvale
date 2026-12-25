"""程序化对象定位：在 8K 原生帧上按亮度/饱和度阈值找连通域，输出 8K 坐标包围盒。

仅用于确定微块坐标，不产出任何评审结论。分析在 1/8 降采样掩码上做，结果换算回 8K 原图坐标。
"""
import argparse
import json
from collections import deque

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
NATIVE = (7680, 4320)
DS = 8


def load_small(path):
    im = Image.open(path).convert("RGB")
    if im.size != NATIVE:
        raise SystemExit(f"{path}: {im.size}")
    small = im.resize((NATIVE[0] // DS, NATIVE[1] // DS), Image.BOX)
    im.close()
    return np.asarray(small, dtype=np.float32) / 255.0


def label(mask):
    h, w = mask.shape
    lab = np.zeros((h, w), dtype=np.int32)
    cur = 0
    boxes = []
    for y0 in range(h):
        row = mask[y0]
        for x0 in np.flatnonzero(row & (lab[y0] == 0)):
            if lab[y0, x0]:
                continue
            cur += 1
            q = deque([(y0, int(x0))])
            lab[y0, x0] = cur
            minx = maxx = int(x0)
            miny = maxy = y0
            area = 0
            while q:
                y, x = q.popleft()
                area += 1
                if x < minx:
                    minx = x
                if x > maxx:
                    maxx = x
                if y < miny:
                    miny = y
                if y > maxy:
                    maxy = y
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = cur
                        q.append((ny, nx))
            boxes.append((area, minx, miny, maxx, maxy))
    return boxes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--frame", required=True)
    ap.add_argument("--mode", choices=["dark", "bright", "sat"], default="dark")
    ap.add_argument("--thresh", type=float, default=0.30)
    ap.add_argument("--ymin", type=int, default=0)
    ap.add_argument("--ymax", type=int, default=NATIVE[1])
    ap.add_argument("--xmin", type=int, default=0)
    ap.add_argument("--xmax", type=int, default=NATIVE[0])
    ap.add_argument("--min-area", type=int, default=150, help="1/8 掩码像素数")
    ap.add_argument("--top", type=int, default=25)
    args = ap.parse_args()

    rgb = load_small(args.frame)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    sat = np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0.0)

    if args.mode == "dark":
        mask = lum < args.thresh
    elif args.mode == "bright":
        mask = lum > args.thresh
    else:
        mask = sat > args.thresh

    y0, y1 = args.ymin // DS, args.ymax // DS
    x0, x1 = args.xmin // DS, args.xmax // DS
    sub = np.zeros_like(mask)
    sub[y0:y1, x0:x1] = mask[y0:y1, x0:x1]

    boxes = [b for b in label(sub) if b[0] >= args.min_area]
    boxes.sort(key=lambda b: -b[0])
    out = []
    for area, bx0, by0, bx1, by1 in boxes[: args.top]:
        out.append(
            {
                "x0": bx0 * DS,
                "y0": by0 * DS,
                "x1": (bx1 + 1) * DS,
                "y1": (by1 + 1) * DS,
                "w": (bx1 + 1 - bx0) * DS,
                "h": (by1 + 1 - by0) * DS,
                "area8k": area * DS * DS,
            }
        )
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
