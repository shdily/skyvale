#!/usr/bin/env python3
"""
Skyvale Procedural Runtime Texture Generator (MIT, Original)
------------------------------------------------------------
Deterministically generates two Godot 4.8 runtime PNG textures from scratch:
  1. godot/assets/textures/canopy_strokes.png (576x576 RGBA, 4x4 painterly leaf-dab atlas)
  2. godot/ui/chart_relief.png (960x610 RGBA, painted archipelago topographic relief map)
"""
from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


def bake_canopy_strokes() -> None:
    size = 576
    cell = size // 4
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(20261225)
    for gy in range(4):
        for gx in range(4):
            cx = gx * cell + cell * 0.5
            cy = gy * cell + cell * 0.5
            dab_count = 14 + gy * 10
            spread = cell * (0.24 + 0.04 * gy)
            for _ in range(dab_count):
                ang = rng.uniform(0, 2 * math.pi)
                rad = rng.uniform(0, spread)
                px = cx + math.cos(ang) * rad
                py = cy + math.sin(ang) * rad
                rx = rng.uniform(7, 15 - gy * 1.2)
                ry = rx * rng.uniform(0.55, 0.9)
                shade = np.clip(0.58 + (cy - py) / (cell * 0.9) * 0.35 + rng.uniform(-0.12, 0.12), 0.18, 0.98)
                r = int(np.clip(78 + shade * 125, 0, 255))
                g = int(np.clip(105 + shade * 128, 0, 255))
                b = int(np.clip(24 + shade * 38, 0, 255))
                draw.ellipse((px - rx, py - ry, px + rx, py + ry), fill=(r, g, b, 245))
    out = ROOT / "godot/assets/textures/canopy_strokes.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, optimize=True)
    print(f"Baked {out} ({out.stat().st_size} bytes)")


def bake_chart_relief() -> None:
    w, h = 960, 610
    xs = np.linspace(-1.4, 1.4, w)[None, :]
    ys = np.linspace(-1.0, 1.0, h)[:, None]
    # Smooth deterministic multi-octave archipelago elevation
    elev = (
        0.55 * np.exp(-((xs + 0.45) ** 2 * 1.4 + (ys + 0.15) ** 2 * 2.0))
        + 0.62 * np.exp(-((xs - 0.35) ** 2 * 1.2 + (ys - 0.18) ** 2 * 1.8))
        + 0.48 * np.exp(-((xs - 0.85) ** 2 * 2.2 + (ys + 0.35) ** 2 * 2.4))
        + 0.14 * np.sin(xs * 4.2 + 0.6) * np.cos(ys * 3.8 - 0.4)
        + 0.06 * np.sin(xs * 11.0 - ys * 9.0)
        + 0.03 * np.cos(xs * 21.0 + ys * 17.0)
    )
    # Hillshade directional lighting
    gy, gx = np.gradient(elev)
    shade = np.clip(0.78 + gx * 12.0 - gy * 10.0, 0.45, 1.18)
    rgb = np.zeros((h, w, 4), dtype=np.uint8)
    # Sea, shoals, meadow, highlands, ridge peaks
    sea = elev < 0.22
    shoal = (elev >= 0.22) & (elev < 0.30)
    meadow = (elev >= 0.30) & (elev < 0.52)
    highland = (elev >= 0.52) & (elev < 0.72)
    peak = elev >= 0.72
    palette = [
        (sea, (78, 128, 152)),
        (shoal, (112, 166, 174)),
        (meadow, (132, 176, 118)),
        (highland, (186, 178, 134)),
        (peak, (226, 224, 214)),
    ]
    for mask, (cr, cg, cb) in palette:
        rgb[mask, 0] = np.clip(cr * shade[mask], 0, 255).astype(np.uint8)
        rgb[mask, 1] = np.clip(cg * shade[mask], 0, 255).astype(np.uint8)
        rgb[mask, 2] = np.clip(cb * shade[mask], 0, 255).astype(np.uint8)
    # Subtle contour lines
    contour = (np.abs((elev * 18.0) - np.round(elev * 18.0)) < 0.045) & (~sea)
    rgb[contour, :3] = (rgb[contour, :3].astype(np.float32) * 0.84).astype(np.uint8)
    rgb[..., 3] = 255
    out = ROOT / "godot/ui/chart_relief.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb, mode="RGBA").save(out, optimize=True)
    print(f"Baked {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    bake_canopy_strokes()
    bake_chart_relief()
