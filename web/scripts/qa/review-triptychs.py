"""Join unmodified same-camera frames with a separately rendered reference."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

before, after, refs = map(Path, sys.argv[1:4])
output = after / "comparison"
output.mkdir(exist_ok=True)
reports = [json.loads((p / "report.json").read_text(encoding="utf-8")) for p in (before, after)]
try:
    font = ImageFont.truetype("arial.ttf", 28)
except OSError:
    font = ImageFont.load_default()
for key, reference in [
    ("showcase-harbor-sunset", "keep"),
    ("sanctuary-ruins-citadel", "abbey"),
    ("sanctuary-illusion-ocean", "pond"),
]:
    a, b = [report[key] for report in reports]
    assert a["shot"] == b["shot"] and a["freezeMotion"] == b["freezeMotion"], key
    frames = [before / a["file"], after / b["file"], refs / (reference + ".png")]
    headings = [before.name + "  /  " + key, after.name + "  /  " + key,
                "Small Magic v2.2.1  /  " + reference + "  /  separate scene"]
    sheet = Image.new("RGB", (1920 * 3, 1080 + 56), "#121a23")
    draw = ImageDraw.Draw(sheet)
    for i, frame in enumerate(frames):
        with Image.open(frame) as img:
            assert img.size == (1920, 1080)
            sheet.paste(img.convert("RGB"), (1920 * i, 56))
        draw.text((1920 * i + 22, 9), headings[i], font=font, fill="#f3e8c4")
    sheet.save(output / (key + ".png"), compress_level=2)
    sheet.resize((1650, 325), Image.Resampling.LANCZOS).save(output / (key + "-preview.png"))
    print(key, "matched", a["shot"])
