"""Offline layout for final-review.mjs. --check uses geometry only, with no image I/O."""
import hashlib
import json
import math
import os
import re
import sys
from pathlib import Path

TILE = (1440, 810)
GAP = 16
CAPTION = 86


def require(value, message):
    if not value:
        raise ValueError(message)


def layout(n, repair=False):
    require(1 <= n <= 18 and (repair or n == 9), "Unexpected review size")
    columns = math.ceil(math.sqrt(n)) if repair else 3
    rows = math.ceil(n / columns)
    size = [columns * (TILE[0] + GAP) + GAP, rows * (TILE[1] + CAPTION + GAP) + GAP]
    return columns, rows, size


def placement(index, columns, dimensions, crop):
    width, height = dimensions
    x, y, w, h = crop
    require(x >= 0 and y >= 0 and w > 0 and h > 0 and x+w <= 1 and y+h <= 1, "Invalid crop")
    rect = [round(x*width), round(y*height), round((x+w)*width), round((y+h)*height)]
    cw, ch = rect[2]-rect[0], rect[3]-rect[1]
    require(cw > 0 and ch > 0, "Empty crop")
    scale = min(TILE[0]/cw, TILE[1]/ch)
    sw, sh = round(cw*scale), round(ch*scale)
    left = GAP + (index % columns) * (TILE[0]+GAP)
    top = GAP + (index // columns) * (TILE[1]+CAPTION+GAP)
    # Use containment for touch. Do not stretch or cut landscape controls.
    box = [left+(TILE[0]-sw)//2, top+(TILE[1]-sh)//2, sw, sh]
    return rect, box, (left, top+TILE[1])


def check():
    cols, rows, size = layout(9)
    require((cols, rows, size) == (3, 3, [4384, 2752]), "3x3 geometry")
    for n in range(1, 19):
        cols, rows, size = layout(n, True)
        require(cols*rows >= n, "Lost a repair pose")
        for i in range(n):
            rect, box, origin = placement(i, cols, [2796, 1290], [0, 0, 1, 1])
            require(rect == [0, 0, 2796, 1290], "Touch crop")
            require(abs(box[2]/box[3] - 2796/1290) < .003, "Distorted aspect ratio")
            require(box[0]+box[2] < size[0] and origin[1]+CAPTION < size[1], "Caption overflow")
    rect, _, _ = placement(0, 3, [1920, 1080], [.25, .25, .5, .5])
    require(rect == [480, 270, 1440, 810], "Native crop")
    print("PASS 3x3 layout, 1-18 repair poses, native crops and landscape containment")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def font(size):
    from PIL import ImageFont
    for face in ("DejaVuSans.ttf", "arial.ttf", "LiberationSans-Regular.ttf"):
        try:
            return ImageFont.truetype(face, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def compose(directory, name, poses, singles):
    from PIL import Image, ImageDraw
    cols, rows, size = layout(len(poses), name == "repair")
    path = directory / (name + ".png")
    receipt = path.with_suffix(".json")
    # An interrupted job can reuse a verified sheet, never generate a third
    # initial view or duplicate the one repair sheet.
    if path.exists():
        record = json.loads(receipt.read_text(encoding="utf-8"))
        require(record["sha256"] == digest(path), "Sheet changed")
        require([c["id"] for c in record["cells"]] == [s["id"] for s in poses], "Camera list changed")
        return record
    sheet = Image.new("RGB", tuple(size), "#101820")
    draw = ImageDraw.Draw(sheet)
    large, small = font(30), font(22)
    cells = []
    for i, pose in enumerate(poses):
        key = pose["id"]
        frame = singles[key]
        require(frame["file"] == "singles/" + key + ".png", "Unexpected frame path")
        source = directory / frame["file"]
        require(digest(source) == frame["sha256"] and not frame["errors"], "Unverified frame " + key)
        rect, box, (left, top) = placement(i, cols, frame["dimensions"], pose["crop"])
        with Image.open(source) as original:
            require(list(original.size) == frame["dimensions"], "Frame dimensions changed")
            rgb = original.crop(rect).convert("RGB")
            sheet.paste(rgb.resize(tuple(box[2:]), Image.Resampling.LANCZOS), tuple(box[:2]))
        v = frame["observed"]
        heading = f"{key}    {pose['title']}     /     {v['clock']}   {v['weather']}"
        eye = ", ".join(f"{coord:.1f}" for coord in v["eye"])
        action = pose["action"]
        if action == "partner":
            cue = v["partner"]
            require(cue["action"] == pose["gesture"] and cue["id"] == pose["partnerId"]
                    and cue["source"] == "partnerPhase" and v["models"]["hero"]
                    and v["models"]["companion"] == pose["partnerId"]
                    and cue["travellerVisible"] and cue["companionVisible"]
                    and pose["contact"][0] <= cue["phase"] <= pose["contact"][1],
                    "Missing partner contact evidence")
            action = f"{cue['id']} {cue['action']} {cue['phase']:.0%} ({cue['source']})"
        details = (f"eye ({eye})    FOV {v['fov']:.1f} deg    {v['speed']:.1f} m/s    "
                   f"{action}    crop {rect[0]}, {rect[1]}, {rect[2]}, {rect[3]}")
        for line, face, offset, color in [(heading, large, 5, "#f4e6c6"), (details, small, 48, "#c1d3de")]:
            require(draw.textlength(line, font=face) <= TILE[0]-16, "Caption overflow " + key)
            draw.text((left+8, top+offset), line, fill=color, font=face)
        cells.append({"id": key, "source": frame["file"], "cropLTRB": rect, "tileXYWH": box,
                      "row": i//cols+1, "column": i%cols+1, "caption": [heading, details]})
    tmp = path.with_suffix(".pending")
    sheet.save(tmp, format="PNG", compress_level=3)
    result = {"file": path.name, "sha256": digest(tmp), "dimensions": size,
              "columns": cols, "rows": rows, "cells": cells}
    receipt.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)
    return result


def main():
    if sys.argv[1:] == ["--check"]:
        check()
        return
    require(len(sys.argv) == 2, "Expected a review directory or --check")
    directory = Path(sys.argv[1])
    m = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    require(m["schema"] == 1 and m["stage"] == "captured", "Expected a completed capture")
    poses = m["poses"]
    singles = {s["id"]: s for s in m["singles"]}
    require(len(poses) == len(m["singles"]) == len(singles), "Missing or duplicate poses")
    all_ids = [s["id"] for s in poses]
    require(sorted(singles) == sorted(all_ids) and all(re.fullmatch("[WD]0[1-9]", s) for s in all_ids),
            "Unexpected pose IDs")
    if m["round"] == "repair":
        batches = [("repair", poses)]
    else:
        require(m["round"] == "initial" and len(poses) == 18, "Initial set requires all 18 poses")
        batches = [(group, [s for s in poses if s["group"] == group]) for group in ("world", "detail")]
    print(json.dumps([compose(directory, group, items, singles) for group, items in batches]))


if __name__ == "__main__":
    main()
