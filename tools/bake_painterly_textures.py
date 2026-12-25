#!/usr/bin/env python3
"""
Bake seamless 512x512 painterly stylized textures for Qinglan Chronicles (Godot 4.8 Mobile).
Target aesthetic: Skyvale bright, warm, luminous painterly fantasy RPG at 60 FPS.

Generates 10 PNGs into godot/assets/textures/baked/:
  1. brush_voronoi.png       (RGB: R=facet cell shade, G=edge bevel/seam, B=gouache brush grain)
  2. cobble_handpainted.png  (RGB: seamless large hand-beveled sunlit rectangular flagstones + sandy earth joints)
  3. ashlar_masonry.png      (RGB: seamless calm warm cream-sandstone running-bond ashlar blocks for castles/walls)
  4. earth_path.png          (RGB: seamless warm golden-ochre sandy packed-earth town ground)
  5. wood_painterly.png      (RGB: seamless rich hand-beveled warm oak/walnut pier & architectural timber planks)
  6. grass_blade.png         (RGBA: tapered painterly grass tuft mask & root-to-tip gradient)
  7. leaf_cluster.png        (RGBA: fluffy scalloped painterly leaf-cluster canopy silhouette)
  8. water_normal.png        (RGB: tileable smooth stylized wave tangent-space normal map)
  9. water_caustics.png      (RGB: tileable delicate luminous aqua-gold optical caustic ripples)
  10. cloud_noise.png        (RGB: tileable layered Perlin-Worley soft cloud density map)
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False

try:
    from PIL import Image
    HAS_PIL = True
except ImportError:
    HAS_PIL = False


SIZE = 512
OUT_DIR = Path(__file__).resolve().parents[1] / "godot" / "assets" / "textures" / "baked"


# ---------------------------------------------------------------------------
# PNG Writer (Pillow primary, pure-Python zlib/struct fallback)
# ---------------------------------------------------------------------------

def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def save_png_pure_python(path: Path, width: int, height: int, channels: int, raw_bytes: bytes) -> None:
    """Pure-Python RGBA/RGB PNG writer using only zlib & struct."""
    color_type = 6 if channels == 4 else 2
    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    stride = width * channels
    scanlines = bytearray()
    for y in range(height):
        scanlines.append(0)
        start = y * stride
        scanlines.extend(raw_bytes[start:start + stride])
    compressed = zlib.compress(bytes(scanlines), level=6)
    png_data = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    path.write_bytes(png_data)


def save_array_png(path: Path, arr: "np.ndarray") -> None:
    """Save uint8 HxWx3 or HxWx4 numpy array as PNG."""
    arr_u8 = np.ascontiguousarray(np.clip(arr, 0, 255).astype(np.uint8))
    h, w, c = arr_u8.shape
    if HAS_PIL:
        mode = "RGBA" if c == 4 else "RGB"
        Image.fromarray(arr_u8, mode=mode).save(path, format="PNG", optimize=True)
    else:
        save_png_pure_python(path, w, h, c, arr_u8.tobytes())


# ---------------------------------------------------------------------------
# Tileable Procedural Math Primitives (Vectorized NumPy)
# ---------------------------------------------------------------------------

def _hash2(ix: "np.ndarray", iy: "np.ndarray", seed: int) -> "np.ndarray":
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFFFF).astype(np.float32) / float(0x1000000)


def periodic_value_noise(u: "np.ndarray", v: "np.ndarray", period_x: int, period_y: int, seed: int) -> "np.ndarray":
    """Seamlessly tileable 2D value noise with quintic interpolation."""
    x = u * period_x
    y = v * period_y
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    fx = (x - ix).astype(np.float32)
    fy = (y - iy).astype(np.float32)

    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)
    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)

    ix0 = ix % period_x
    iy0 = iy % period_y
    ix1 = (ix0 + 1) % period_x
    iy1 = (iy0 + 1) % period_y

    v00 = _hash2(ix0, iy0, seed)
    v10 = _hash2(ix1, iy0, seed)
    v01 = _hash2(ix0, iy1, seed)
    v11 = _hash2(ix1, iy1, seed)

    nx0 = v00 + (v10 - v00) * sx
    nx1 = v01 + (v11 - v01) * sx
    return nx0 + (nx1 - nx0) * sy


def periodic_fbm(
    u: "np.ndarray",
    v: "np.ndarray",
    base_px: int,
    base_py: int,
    octaves: int,
    seed: int,
    gain: float = 0.5,
) -> "np.ndarray":
    total = np.zeros_like(u, dtype=np.float32)
    amp = 1.0
    norm = 0.0
    px, py = base_px, base_py
    for o in range(octaves):
        total += amp * periodic_value_noise(u, v, px, py, seed + o * 97)
        norm += amp
        amp *= gain
        px *= 2
        py *= 2
    return total / max(norm, 1e-6)


def periodic_voronoi_rich(
    u: "np.ndarray",
    v: "np.ndarray",
    cells_x: int,
    cells_y: int,
    jitter: float,
    seed: int,
    stagger_rows: float = 0.0,
) -> tuple["np.ndarray", "np.ndarray", "np.ndarray", "np.ndarray", "np.ndarray"]:
    """
    Seamlessly tileable 2D Worley/Voronoi on a periodic grid.
    Returns: (f1_dist, edge_dist_f2_minus_f1, cell_shade, rel_dx, rel_dy)
    where (rel_dx, rel_dy) is vector from winning cell center to pixel (useful for painterly bevel shading).
    """
    gx = u * cells_x
    gy = v * cells_y
    ix = np.floor(gx).astype(np.int64)
    iy = np.floor(gy).astype(np.int64)

    rng = np.random.default_rng(seed)
    pts_x = 0.5 + (rng.random((cells_y, cells_x), dtype=np.float32) - 0.5) * jitter
    pts_y = 0.5 + (rng.random((cells_y, cells_x), dtype=np.float32) - 0.5) * jitter
    if stagger_rows > 0.0:
        # Stagger odd rows cleanly in grid space without wrapping points on top of neighbors
        # Use well-separated jitter in [0.22, 0.78] so stones are plump, organic, never pinched!
        pts_x = 0.5 + (rng.random((cells_y, cells_x), dtype=np.float32) - 0.5) * min(jitter, 0.46)
        pts_y = 0.5 + (rng.random((cells_y, cells_x), dtype=np.float32) - 0.5) * min(jitter, 0.46)
    shades = rng.random((cells_y, cells_x), dtype=np.float32)
    hues = rng.random((cells_y, cells_x), dtype=np.float32)

    f1 = np.full(u.shape, 1e9, dtype=np.float32)
    f2 = np.full(u.shape, 1e9, dtype=np.float32)
    best_shade = np.zeros(u.shape, dtype=np.float32)
    best_hue = np.zeros(u.shape, dtype=np.float32)
    best_dx = np.zeros(u.shape, dtype=np.float32)
    best_dy = np.zeros(u.shape, dtype=np.float32)

    for dy in (-1, 0, 1):
        ny = (iy + dy) % cells_y
        row_off = (ny % 2).astype(np.float32) * stagger_rows
        for dx in (-2, -1, 0, 1, 2) if stagger_rows > 0.0 else (-1, 0, 1):
            nx = (ix + dx) % cells_x
            fx = (ix + dx).astype(np.float32) + pts_x[ny, nx] + row_off
            fy = (iy + dy).astype(np.float32) + pts_y[ny, nx]
            ddx = gx - fx
            ddy = gy - fy
            dist = np.hypot(ddx, ddy).astype(np.float32)

            mask1 = dist < f1
            f2 = np.where(mask1, f1, np.minimum(f2, dist))
            f1 = np.where(mask1, dist, f1)
            best_shade = np.where(mask1, shades[ny, nx], best_shade)
            best_hue = np.where(mask1, hues[ny, nx], best_hue)
            best_dx = np.where(mask1, ddx, best_dx)
            best_dy = np.where(mask1, ddy, best_dy)

    edge = np.clip(f2 - f1, 0.0, 1.0)
    return f1, edge, best_shade, best_hue, best_dx, best_dy


def periodic_voronoi(
    u: "np.ndarray",
    v: "np.ndarray",
    cells_x: int,
    cells_y: int,
    jitter: float,
    seed: int,
) -> tuple["np.ndarray", "np.ndarray", "np.ndarray"]:
    f1, edge, shade, _, _, _ = periodic_voronoi_rich(u, v, cells_x, cells_y, jitter, seed)
    return f1, edge, shade


def smoothstep(e0: float | "np.ndarray", e1: float | "np.ndarray", x: "np.ndarray") -> "np.ndarray":
    t = np.clip((x - e0) / np.maximum(e1 - e0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 1. brush_voronoi.png (RGB) — Upgraded painterly gouache & sculptural facets
# ---------------------------------------------------------------------------

def bake_brush_voronoi() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    # Organic gouache domain warp so rock/masonry planes look hand-chiseled, never sterile math
    warp_x = (periodic_fbm(u, v, 5, 5, 3, seed=101) - 0.5) * 0.036
    warp_y = (periodic_fbm(u, v, 5, 5, 3, seed=202) - 0.5) * 0.036
    uw = (u + warp_x) % 1.0
    vw = (v + warp_y) % 1.0

    # Primary sculptural facets (7x7 bold painter planes) + secondary micro-chisel (14x14)
    f1, edge, cell_shade, _, rel_dx, rel_dy = periodic_voronoi_rich(uw, vw, 7, 7, jitter=0.78, seed=42)
    _, edge_fine, shade_fine = periodic_voronoi(uw, vw, 14, 14, jitter=0.76, seed=84)

    # Directional painted brushstroke texture (strictly seamless diagonal + cross-hatch)
    u_d = (u + v) % 1.0
    v_d = (u - v) % 1.0
    stroke_broad = periodic_fbm(u_d, v_d, 5, 22, 3, seed=303, gain=0.54)
    stroke_cross = periodic_fbm(v_d, u_d, 6, 18, 2, seed=355, gain=0.50)
    stroke_bristle = periodic_fbm(u_d, v_d, 10, 44, 2, seed=404, gain=0.48)
    brush_grain = np.clip(0.56 * stroke_broad + 0.22 * stroke_cross + 0.22 * stroke_bristle, 0.0, 1.0)

    # R channel: clean painterly facet tonal value with subtle dome & top-left gouache lift
    plane_tilt = np.clip(0.5 - (rel_dx * 0.35 + rel_dy * 0.45), 0.0, 1.0)
    r_val = 0.16 + 0.68 * cell_shade
    r_val = r_val * (0.90 + 0.18 * shade_fine) + (plane_tilt - 0.5) * 0.12
    r_val = np.clip(r_val + (1.0 - smoothstep(0.0, 0.58, f1)) * 0.06, 0.0, 1.0)

    # G channel: crisp distance-to-facet-edge for dark outlines & sun/shadow bevels
    edge_wobble = edge + (brush_grain - 0.5) * 0.035
    edge_combined = np.minimum(np.clip(edge_wobble, 0.0, 1.0) * 1.60, 0.58 + edge_fine * 0.92)
    g_val = np.clip(np.power(np.clip(edge_combined, 0.0, 1.0), 0.82), 0.0, 1.0)

    # B channel: rich directional gouache brushstroke grain
    b_val = brush_grain

    img = np.stack([r_val, g_val, b_val], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 2. cobble_handpainted.png (RGB) — Organic varied-size hand-beveled sunlit flagstones
#    (Matches wechat-ground.png: irregular varied widths/lengths, hand-chiseled bevels,
#     embedded in warm golden-ochre sandy earth — ZERO uniform rectangular grid!)
# ---------------------------------------------------------------------------

def bake_cobble_handpainted() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    # Organic hand-chiseled stone contour wobble (multi-scale, strictly periodic)
    wx = (periodic_fbm(u, v, 5, 5, 3, seed=2101) - 0.5) * 0.026 + (periodic_fbm(u, v, 12, 12, 2, seed=2111) - 0.5) * 0.008
    wy = (periodic_fbm(u, v, 5, 5, 3, seed=2102) - 0.5) * 0.026 + (periodic_fbm(u, v, 12, 12, 2, seed=2112) - 0.5) * 0.008
    uw = (u + wx) % 1.0
    vw = (v + wy) % 1.0

    # Organic varied-height courses (4 non-uniform rows) & varied-width stone slabs per row
    # Cumulative row boundaries in [0, 1] -> uneven storybook stone rows!
    row_edges = np.array([0.0, 0.28, 0.51, 0.77, 1.0], dtype=np.float32)
    row_id = np.zeros_like(vw, dtype=np.int64)
    row_local = np.zeros_like(vw, dtype=np.float32)
    for r in range(4):
        m = (vw >= row_edges[r]) & (vw < row_edges[r + 1])
        row_id = np.where(m, r, row_id)
        row_local = np.where(m, (vw - row_edges[r]) / (row_edges[r + 1] - row_edges[r]), row_local)

    # Non-uniform slab widths per row (different stone counts & proportions per row -> zero grid feel!)
    row_col_specs = [
        np.array([0.0, 0.36, 0.64, 1.0], dtype=np.float32),       # Row 0: 3 varied slabs
        np.array([0.0, 0.22, 0.54, 0.78, 1.0], dtype=np.float32), # Row 1: 4 varied slabs
        np.array([0.0, 0.42, 0.74, 1.0], dtype=np.float32),       # Row 2: 3 broad + narrow
        np.array([0.0, 0.27, 0.59, 0.85, 1.0], dtype=np.float32), # Row 3: 4 organic slabs
    ]
    row_shifts = np.array([0.04, 0.19, 0.37, 0.61], dtype=np.float32)

    col_id = np.zeros_like(uw, dtype=np.int64)
    col_local = np.zeros_like(uw, dtype=np.float32)
    slab_w_norm = np.ones_like(uw, dtype=np.float32)
    for r in range(4):
        rmask = (row_id == r)
        u_r = (uw + row_shifts[r]) % 1.0
        edges = row_col_specs[r]
        for c in range(len(edges) - 1):
            cm = rmask & (u_r >= edges[c]) & (u_r < edges[c + 1])
            w_c = float(edges[c + 1] - edges[c])
            col_id = np.where(cm, c, col_id)
            col_local = np.where(cm, (u_r - edges[c]) / w_c, col_local)
            slab_w_norm = np.where(cm, w_c * 3.5, slab_w_norm)

    # Organic hand-beveled rounded-stone SDF (normalized across varied slab sizes for consistent sandy joints!)
    dx_in = np.minimum(col_local, 1.0 - col_local) * slab_w_norm
    dy_in = np.minimum(row_local, 1.0 - row_local)
    # Soft corner bevel rounding
    cx = np.maximum(0.14 - dx_in, 0.0)
    cy = np.maximum(0.14 - dy_in, 0.0)
    corner_cut = np.hypot(cx, cy) - 0.075
    edge_in = np.minimum(dx_in, dy_in) - np.maximum(corner_cut, 0.0) * 0.72

    # Warm sandy earth joints with organic variable thickness (like wechat-ground.png!)
    sand_creep = (periodic_fbm(u, v, 7, 7, 3, seed=2199) - 0.5) * 0.025
    slab_sdf = edge_in + sand_creep
    joint_mask = 1.0 - smoothstep(0.026, 0.068, slab_sdf)
    bevel_mask = smoothstep(0.036, 0.145, slab_sdf)

    s_shade = _hash2(col_id + 3, row_id + 5, seed=2201)
    s_hue = _hash2(col_id + 17, row_id + 11, seed=2207)
    brush = periodic_fbm(u, v, 7, 7, 3, seed=2301, gain=0.52)
    macro = periodic_fbm(u, v, 3, 3, 3, seed=2309, gain=0.50)

    # Sunlit warm ivory / pale travertine / honey limestone flagstones (wechat-ground.png palette)
    c_ivory = np.array([0.93, 0.88, 0.77], dtype=np.float32)
    c_sand = np.array([0.89, 0.82, 0.69], dtype=np.float32)
    c_buff = np.array([0.84, 0.78, 0.70], dtype=np.float32)

    w1 = smoothstep(0.20, 0.72, s_hue)
    w2 = smoothstep(0.68, 0.96, s_hue)
    stone = c_ivory[None, None, :] * (1.0 - w1[:, :, None]) + c_sand[None, None, :] * w1[:, :, None]
    stone = stone * (1.0 - w2[:, :, None] * 0.55) + c_buff[None, None, :] * (w2[:, :, None] * 0.55)
    stone *= (0.93 + 0.13 * s_shade)[:, :, None] * (0.94 + 0.12 * brush)[:, :, None] * (0.95 + 0.10 * macro)[:, :, None]

    # Hand-chiseled sunlit top-left bevel catchlight & warm lower-right shadow bevel
    top_bevel = (1.0 - smoothstep(0.04, 0.16, row_local)) + (1.0 - smoothstep(0.03, 0.14, col_local)) * 0.7
    bot_bevel = smoothstep(0.84, 0.96, row_local) + smoothstep(0.86, 0.96, col_local) * 0.7
    stone = stone + np.clip(top_bevel, 0.0, 1.0)[:, :, None] * (1.0 - joint_mask[:, :, None]) * np.array([0.060, 0.052, 0.034], dtype=np.float32)
    stone = stone * (1.0 - np.clip(bot_bevel, 0.0, 1.0)[:, :, None] * 0.15)
    stone = stone * (0.90 + 0.10 * bevel_mask[:, :, None])

    # Warm sunlit ochre-sand packed cleanly into joints (matches earth_path.png seamlessly!)
    earth_joint = np.array([0.70, 0.56, 0.38], dtype=np.float32)[None, None, :] * (0.90 + 0.20 * brush[:, :, None])
    col = stone * (1.0 - joint_mask[:, :, None]) + earth_joint * joint_mask[:, :, None]
    return np.clip(col, 0.0, 1.0) * 255.0


# ---------------------------------------------------------------------------
# 3. ashlar_masonry.png (RGB) — Calm large sandstone ashlar blocks for castles,
#    pillars, arches & walls (matches background citadel in wechat-ground.png!)
# ---------------------------------------------------------------------------

def bake_ashlar_masonry() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    # Very subtle hand-painted stone edge irregularity
    wx = (periodic_fbm(u, v, 8, 6, 2, seed=2601) - 0.5) * 0.009
    wy = (periodic_fbm(u, v, 8, 6, 2, seed=2602) - 0.5) * 0.009
    uw = (u + wx) % 1.0
    vw = (v + wy) % 1.0

    # 6 horizontal ashlar courses x 3 broad dressed stone blocks per row
    n_rows = 6
    n_cols = 3
    row_f = vw * n_rows
    row_id = np.floor(row_f).astype(np.int64) % n_rows
    row_local = row_f - np.floor(row_f)

    # Classic running-bond stagger (every odd row offset by half a block)
    row_off = (row_id % 2).astype(np.float32) * 0.50 + ((row_id // 2) % 3).astype(np.float32) * 0.08
    u_row = (uw + row_off) % 1.0
    col_f = u_row * n_cols
    col_id = np.floor(col_f).astype(np.int64) % n_cols
    col_local = col_f - np.floor(col_f)

    # Crisp thin mortar lines (subtle warm-grey mortar, zero thick dark outlines!)
    h_seam = np.clip((1.0 - smoothstep(0.012, 0.045, row_local)) + smoothstep(0.955, 0.988, row_local), 0.0, 1.0)
    v_seam = np.clip((1.0 - smoothstep(0.008, 0.028, col_local)) + smoothstep(0.972, 0.992, col_local), 0.0, 1.0)
    mortar = np.clip(np.maximum(h_seam, v_seam), 0.0, 1.0)

    b_shade = _hash2(col_id, row_id, seed=2701)
    b_hue = _hash2(col_id + 19, row_id + 11, seed=2707)
    brush = periodic_fbm(u, v, 6, 12, 3, seed=2713, gain=0.52)
    weather = periodic_fbm(u, v, 3, 3, 3, seed=2719, gain=0.50)

    # Regal calm cream-limestone & warm pale sandstone palette (sRGB)
    c_cream = np.array([0.87, 0.84, 0.78], dtype=np.float32)
    c_sand = np.array([0.83, 0.78, 0.70], dtype=np.float32)
    c_slate = np.array([0.77, 0.78, 0.81], dtype=np.float32)

    w_s = smoothstep(0.22, 0.65, b_hue)
    w_sl = smoothstep(0.72, 0.96, b_hue)
    stone = c_cream[None, None, :] * (1.0 - w_s[:, :, None]) + c_sand[None, None, :] * w_s[:, :, None]
    stone = stone * (1.0 - w_sl[:, :, None] * 0.45) + c_slate[None, None, :] * (w_sl[:, :, None] * 0.45)

    # Subtle per-block tonal shift + soft stone gouache brush texture
    stone *= (0.93 + 0.12 * b_shade)[:, :, None] * (0.95 + 0.10 * brush)[:, :, None] * (0.95 + 0.10 * weather)[:, :, None]

    # Delicate architectural top-edge catchlight & underside micro-bevel per ashlar course
    top_hi = (1.0 - smoothstep(0.03, 0.14, row_local)) * smoothstep(0.015, 0.045, row_local)
    bot_sh = smoothstep(0.86, 0.96, row_local)
    stone = stone + top_hi[:, :, None] * np.array([0.048, 0.044, 0.036], dtype=np.float32)
    stone = stone * (1.0 - bot_sh[:, :, None] * 0.10)

    # Soft warm-grey mortar (only ~16% darker than stone for calm storybook harmony!)
    mortar_col = np.array([0.67, 0.64, 0.59], dtype=np.float32)[None, None, :] * (0.94 + 0.12 * brush[:, :, None])
    col = stone * (1.0 - mortar[:, :, None] * 0.85) + mortar_col * (mortar[:, :, None] * 0.85)
    return np.clip(col, 0.0, 1.0) * 255.0


# ---------------------------------------------------------------------------
# 4. earth_path.png (RGB) — Warm sunlit golden-ochre sandy town ground
#    (Matches the clean warm sunlit earth surrounding flagstones in wechat-ground.png!)
# ---------------------------------------------------------------------------

def bake_earth_path() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    wx = (periodic_fbm(u, v, 4, 4, 3, seed=3101) - 0.5) * 0.08
    wy = (periodic_fbm(u, v, 4, 4, 3, seed=3102) - 0.5) * 0.08
    uw = (u + wx) % 1.0
    vw = (v + wy) % 1.0

    macro = periodic_fbm(uw, vw, 4, 4, 4, seed=3201, gain=0.54)
    mid_dabs = periodic_fbm((u + wy * 0.6) % 1.0, (v - wx * 0.6) % 1.0, 8, 8, 3, seed=3209, gain=0.50)
    fine_grain = periodic_fbm(u, v, 16, 16, 3, seed=3217, gain=0.46)

    # Clean warm golden-ochre / sunlit apricot-sand palette (sRGB, zero muddiness!)
    c_light = np.array([0.86, 0.72, 0.50], dtype=np.float32)
    c_mid = np.array([0.78, 0.62, 0.41], dtype=np.float32)
    c_warm = np.array([0.69, 0.52, 0.34], dtype=np.float32)

    m1 = smoothstep(0.24, 0.76, macro)
    m2 = smoothstep(0.30, 0.78, mid_dabs)
    earth = c_warm[None, None, :] * (1.0 - m1[:, :, None]) + c_mid[None, None, :] * m1[:, :, None]
    earth = earth * (1.0 - m2[:, :, None] * 0.52) + c_light[None, None, :] * (m2[:, :, None] * 0.52)
    earth *= (0.94 + 0.12 * fine_grain)[:, :, None]

    return np.clip(earth, 0.0, 1.0) * 255.0


# ---------------------------------------------------------------------------
# 4. wood_painterly.png (RGB) — Warm hand-painted stylized timber planks
# ---------------------------------------------------------------------------

def bake_wood_painterly() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    # 6 horizontal plank rows with staggered vertical end-joints
    n_rows = 6
    row_f = v * n_rows
    row_id = np.floor(row_f).astype(np.int64) % n_rows
    row_local = row_f - np.floor(row_f)

    # Hand-drawn slight wave on horizontal plank edges
    seam_wobble = (periodic_fbm(u, v, 8, 6, 2, seed=4101) - 0.5) * 0.032
    rl_w = np.clip(row_local + seam_wobble, 0.0, 1.0)
    horiz_seam = (1.0 - smoothstep(0.015, 0.055, rl_w)) + smoothstep(0.945, 0.985, rl_w)
    horiz_seam = np.clip(horiz_seam, 0.0, 1.0)

    # Staggered vertical plank butt-joints (2 planks per row)
    rng = np.random.default_rng(4201)
    row_offsets = rng.uniform(0.0, 1.0, size=n_rows).astype(np.float32)
    u_shifted = (u + row_offsets[row_id]) % 1.0
    col_f = u_shifted * 2.0
    col_id = np.floor(col_f).astype(np.int64) % 2
    col_local = col_f - np.floor(col_f)
    vert_seam = np.clip((1.0 - smoothstep(0.008, 0.026, col_local)) + smoothstep(0.974, 0.992, col_local), 0.0, 1.0)

    plank_seam = np.clip(np.maximum(horiz_seam, vert_seam), 0.0, 1.0)

    # Per-plank warm honey-cedar tonal variation
    plank_hash = _hash2(col_id, row_id, seed=4301)
    plank_warm = _hash2(col_id + 17, row_id + 9, seed=4307)

    # Elongated painterly wood grain rings & brush streaks
    grain_warp = (periodic_fbm(u, v, 3, 12, 3, seed=4401) - 0.5) * 0.14
    v_grain = (v + grain_warp) % 1.0
    grain_broad = periodic_fbm(u, v_grain, 4, 28, 3, seed=4409, gain=0.52)
    grain_ring = 0.5 + 0.5 * np.sin((v * 24.0 + grain_broad * 6.5 + plank_hash * 5.0) * math.tau * 0.25)
    grain_fine = periodic_fbm(u, v, 6, 48, 2, seed=4417, gain=0.48)

    # Rich warm honey-oak / golden-cedar / readable chestnut palette (sRGB — stays clearly readable in sunset shadow!)
    c_honey = np.array([0.86, 0.67, 0.45], dtype=np.float32)
    c_cedar = np.array([0.75, 0.54, 0.36], dtype=np.float32)
    c_chestnut = np.array([0.62, 0.43, 0.29], dtype=np.float32)

    wood = c_cedar[None, None, :] * (1.0 - plank_warm[:, :, None]) + c_honey[None, None, :] * plank_warm[:, :, None]
    wood = wood * (1.0 - (1.0 - grain_ring[:, :, None]) * 0.24) + c_chestnut[None, None, :] * ((1.0 - grain_ring[:, :, None]) * 0.24)
    wood *= (0.89 + 0.18 * plank_hash)[:, :, None] * (0.92 + 0.16 * grain_fine)[:, :, None]

    # Top edge sunlit bevel highlight on each plank + soft bevel shadow at bottom
    top_hi = (1.0 - smoothstep(0.04, 0.16, rl_w)) * smoothstep(0.02, 0.06, rl_w)
    bot_ao = smoothstep(0.84, 0.96, rl_w)
    wood = wood * (1.0 - bot_ao[:, :, None] * 0.15) + top_hi[:, :, None] * np.array([0.11, 0.08, 0.04], dtype=np.float32)

    # Warm umber plank grooves (distinct yet never crushed black in twilight!)
    groove_col = np.array([0.38, 0.26, 0.19], dtype=np.float32)[None, None, :]
    col = wood * (1.0 - plank_seam[:, :, None]) + groove_col * plank_seam[:, :, None]
    return np.clip(col, 0.0, 1.0) * 255.0


# ---------------------------------------------------------------------------
# 5. grass_blade.png (RGBA)
# ---------------------------------------------------------------------------

def bake_grass_blade() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)
    y = 1.0 - v

    # Painterly tuft of 5 gracefully curved, overlapping tapered blades
    blades = [
        (0.23, -0.15, 0.088, 0.79, -0.05, 0.91),
        (0.38, -0.07, 0.098, 0.92,  0.02, 0.98),
        (0.50,  0.03, 0.108, 0.97,  0.06, 1.05),
        (0.63,  0.09, 0.098, 0.89, -0.02, 0.97),
        (0.77,  0.16, 0.085, 0.75, -0.06, 0.89),
    ]

    alpha = np.zeros((SIZE, SIZE), dtype=np.float32)
    col_r = np.zeros((SIZE, SIZE), dtype=np.float32)
    col_g = np.zeros((SIZE, SIZE), dtype=np.float32)
    col_b = np.zeros((SIZE, SIZE), dtype=np.float32)

    brush = periodic_fbm(u, v, 16, 4, 3, seed=511)

    for cx, bend, w0, h_max, h_shift, b_mul in blades:
        t = np.clip(y / h_max, 0.0, 1.2)
        center_x = cx + bend * (t * t)
        t_c = np.clip(t, 0.0, 1.0)
        half_w = w0 * np.power(1.0 - t_c, 0.74) * (0.94 + 0.15 * np.sin(t_c * math.pi))

        dx = np.abs(u - center_x)
        blade_mask = (1.0 - smoothstep(half_w - 0.010, half_w + 0.010, dx)) * (1.0 - smoothstep(0.95, 1.0, t))
        blade_mask *= smoothstep(0.0, 0.015, y)

        # Rich Qinglan meadow root-to-tip gradient:
        # Cool emerald-teal base -> vibrant sunlit lime-meadow mid -> warm sun-kissed golden tip
        root_col = np.array([0.15, 0.46, 0.30], dtype=np.float32)
        mid_col = np.array([0.42, 0.76, 0.25], dtype=np.float32)
        tip_col = np.array([0.84, 0.90, 0.36], dtype=np.float32)

        t_clamped = np.clip(t, 0.0, 1.0)
        m1 = smoothstep(0.0, 0.52, t_clamped)
        m2 = smoothstep(0.45, 1.0, t_clamped)

        rib = 1.0 + 0.11 * (1.0 - smoothstep(0.0, np.maximum(half_w, 0.005), dx))
        grain = 0.93 + 0.14 * brush

        br = ((root_col[0] * (1.0 - m1) + mid_col[0] * m1) * (1.0 - m2) + tip_col[0] * m2 + h_shift * 0.4) * b_mul * rib * grain
        bg = ((root_col[1] * (1.0 - m1) + mid_col[1] * m1) * (1.0 - m2) + tip_col[1] * m2) * b_mul * rib * grain
        bb = ((root_col[2] * (1.0 - m1) + mid_col[2] * m1) * (1.0 - m2) + tip_col[2] * m2 - h_shift * 0.2) * b_mul * rib * grain

        w_blend = blade_mask * (1.0 - alpha * 0.15)
        new_a = np.maximum(alpha, blade_mask)
        take = blade_mask > alpha * 0.85
        col_r = np.where(take, br, col_r * (1.0 - w_blend * 0.4) + br * (w_blend * 0.4))
        col_g = np.where(take, bg, col_g * (1.0 - w_blend * 0.4) + bg * (w_blend * 0.4))
        col_b = np.where(take, bb, col_b * (1.0 - w_blend * 0.4) + bb * (w_blend * 0.4))
        alpha = new_a

    # Dilate RGB color into transparent exterior so mipmaps NEVER bleed black fringes
    fallback_r = np.clip(0.35 + 0.38 * y, 0.0, 1.0)
    fallback_g = np.clip(0.62 + 0.24 * y, 0.0, 1.0)
    fallback_b = np.clip(0.26 + 0.08 * y, 0.0, 1.0)
    vis = smoothstep(0.02, 0.15, alpha)
    col_r = col_r * vis + fallback_r * (1.0 - vis)
    col_g = col_g * vis + fallback_g * (1.0 - vis)
    col_b = col_b * vis + fallback_b * (1.0 - vis)

    img = np.stack([col_r, col_g, col_b, alpha], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 6. leaf_cluster.png (RGBA) — Upgraded two-tier scalloped gouache foliage card
# ---------------------------------------------------------------------------

def bake_leaf_cluster() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)
    px = (u - 0.5) * 2.0
    py = (0.5 - v) * 2.0

    rng = np.random.default_rng(777)
    dab_noise = periodic_fbm(u, v, 10, 10, 3, seed=709)

    alpha = np.zeros((SIZE, SIZE), dtype=np.float32)
    lit_r = np.zeros((SIZE, SIZE), dtype=np.float32)
    var_g = np.zeros((SIZE, SIZE), dtype=np.float32)
    ao_b = np.zeros((SIZE, SIZE), dtype=np.float32)

    leaves: list[tuple[float, float, float, float, float, float, float]] = []

    # Outer scalloped sunlit rim (16 lush dabs)
    for i in range(16):
        ang = (i / 16.0) * math.tau + float(rng.uniform(-0.13, 0.13))
        rad = float(rng.uniform(0.43, 0.58))
        cx = math.cos(ang) * rad
        cy = math.sin(ang) * rad
        rx = float(rng.uniform(0.18, 0.25))
        ry = rx * float(rng.uniform(0.72, 0.92))
        rot = ang + float(rng.uniform(-0.35, 0.35))
        depth_ao = 0.44 + 0.42 * max(0.0, cy * 0.5 + 0.5)
        shade_var = float(rng.uniform(0.32, 0.88))
        leaves.append((cx, cy, rx, ry, rot, depth_ao, shade_var))

    # Mid fluffy body (12 dabs)
    for i in range(12):
        ang = (i / 12.0) * math.tau + 0.26 + float(rng.uniform(-0.18, 0.18))
        rad = float(rng.uniform(0.18, 0.35))
        cx = math.cos(ang) * rad
        cy = math.sin(ang) * rad + 0.05
        rx = float(rng.uniform(0.20, 0.28))
        ry = rx * float(rng.uniform(0.78, 0.95))
        rot = ang + float(rng.uniform(-0.4, 0.4))
        depth_ao = 0.65 + 0.30 * (cy * 0.5 + 0.5)
        shade_var = float(rng.uniform(0.46, 0.94))
        leaves.append((cx, cy, rx, ry, rot, depth_ao, shade_var))

    # Front sunlit crown puff (8 dabs, upper bias for painterly storybook canopy highlight)
    for i in range(8):
        ang = (i / 8.0) * math.tau + float(rng.uniform(-0.2, 0.2))
        rad = float(rng.uniform(0.0, 0.20))
        cx = math.cos(ang) * rad + 0.04
        cy = math.sin(ang) * rad + 0.12
        rx = float(rng.uniform(0.18, 0.26))
        ry = rx * float(rng.uniform(0.80, 0.96))
        rot = ang
        depth_ao = 0.86 + 0.14 * (cy * 0.5 + 0.5)
        shade_var = float(rng.uniform(0.68, 1.0))
        leaves.append((cx, cy, rx, ry, rot, depth_ao, shade_var))

    for cx, cy, rx, ry, rot, depth_ao, shade_var in leaves:
        dx = px - cx
        dy = py - cy
        ca, sa = math.cos(rot), math.sin(rot)
        lx = (dx * ca + dy * sa) / rx
        ly = (-dx * sa + dy * ca) / ry

        taper = 1.0 + 0.24 * np.clip(lx, -1.0, 1.0)
        dist = np.hypot(lx, ly * taper) + (dab_noise - 0.5) * 0.14
        leaf_a = 1.0 - smoothstep(0.84, 1.02, dist)

        dome_lit = np.clip(0.56 + 0.38 * (py * 0.65 + px * 0.22) + 0.22 * (1.0 - dist), 0.15, 1.0)
        dome_lit = dome_lit * (0.88 + 0.24 * dab_noise)

        mask = leaf_a > 0.02
        blend = leaf_a
        lit_r = np.where(mask, lit_r * (1.0 - blend) + dome_lit * blend, lit_r)
        var_g = np.where(mask, var_g * (1.0 - blend) + shade_var * blend, var_g)
        ao_b = np.where(mask, ao_b * (1.0 - blend) + depth_ao * blend, ao_b)
        alpha = np.clip(alpha + leaf_a * (1.0 - alpha), 0.0, 1.0)

    border_fade = (
        smoothstep(0.0, 0.04, u) * smoothstep(0.0, 0.04, 1.0 - u)
        * smoothstep(0.0, 0.04, v) * smoothstep(0.0, 0.04, 1.0 - v)
    )
    alpha *= border_fade

    vis = smoothstep(0.05, 0.25, alpha)
    lit_r = lit_r * vis + 0.74 * (1.0 - vis)
    var_g = var_g * vis + 0.65 * (1.0 - vis)
    ao_b = ao_b * vis + 0.72 * (1.0 - vis)

    img = np.stack([lit_r, var_g, ao_b, alpha], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 7. water_normal.png (RGB) — Smooth artistic painterly wave normals
# ---------------------------------------------------------------------------

def bake_water_normal() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    h = np.zeros((SIZE, SIZE), dtype=np.float32)

    # Silky broad painterly swells + elongated horizontal water bands for anime reflections
    waves = [
        (1, 2, 0.34, 0.4),
        (-2, 3, 0.24, 1.7),
        (2, -3, 0.19, 2.9),
        (3, 5, 0.13, 0.9),
        (-3, 6, 0.10, 4.1),
        (5, -4, 0.06, 2.2),
        (-4, -7, 0.045, 5.0),
    ]
    for kx, ky, amp, phase in waves:
        arg = math.tau * (kx * u + ky * v) + phase
        h += amp * (np.sin(arg) + 0.15 * np.cos(2.0 * arg))

    # Soft painterly watercolor wash (anisotropic slightly along u for serene harbor ripples)
    h += 0.36 * periodic_fbm(u, v, 5, 7, 3, seed=901, gain=0.44)
    h += 0.12 * periodic_fbm(u, v, 10, 14, 2, seed=907, gain=0.42)

    dh_du = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * (SIZE * 0.5)
    dh_dv = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * (SIZE * 0.5)

    # Balanced stylized wave normal strength for painterly shimmering reflections
    strength = 0.040
    nx = -dh_du * strength
    ny = -dh_dv * strength
    nz = np.ones_like(nx, dtype=np.float32)

    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    img = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 8. water_caustics.png (RGB) — Delicate silk-like aqua-gold optical caustics
# ---------------------------------------------------------------------------

def bake_water_caustics() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    # Gentle fluid domain warp for graceful dancing light filaments
    wx = (periodic_fbm(u, v, 4, 4, 3, seed=1101) - 0.5) * 0.075
    wy = (periodic_fbm(u, v, 4, 4, 3, seed=1102) - 0.5) * 0.075
    uw = (u + wx) % 1.0
    vw = (v + wy) % 1.0

    # Two overlapping soft Voronoi layers (finer delicate lace, less heavy spiderweb!)
    _, edge1, _ = periodic_voronoi(uw, vw, 6, 6, jitter=0.90, seed=1201)
    uw2 = (uw + 0.37) % 1.0
    vw2 = (vw + 0.61) % 1.0
    _, edge2, _ = periodic_voronoi(uw2, vw2, 9, 9, jitter=0.88, seed=1202)

    # Delicate luminous filaments with gentle falloff + sparkly intersections
    web1 = np.exp(-edge1 * 12.5)
    web2 = np.exp(-edge2 * 14.0)
    mod = 0.55 + 0.45 * periodic_fbm(u, v, 5, 5, 2, seed=1233)

    core = np.clip((web1 * 0.62 + web2 * 0.42 + (web1 * web2) * 1.10) * mod, 0.0, 1.0)
    soft_halo = np.clip((np.exp(-edge1 * 4.5) * 0.28 + np.exp(-edge2 * 5.2) * 0.18) * mod, 0.0, 1.0)

    # R = warm sparkle core, G = turquoise lace density, B = soft aqua halo
    r = np.clip(soft_halo * 0.30 + np.power(core, 1.55) * 0.88, 0.0, 1.0)
    g = np.clip(soft_halo * 0.78 + np.power(core, 1.15) * 0.92, 0.0, 1.0)
    b = np.clip(soft_halo * 0.92 + np.power(core, 1.20) * 0.86, 0.0, 1.0)

    img = np.stack([r, g, b], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 9. cloud_noise.png (RGB)
# ---------------------------------------------------------------------------

def bake_cloud_noise() -> "np.ndarray":
    lin = (np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE
    u, v = np.meshgrid(lin, lin)

    swirl_x = (periodic_fbm(u, v, 3, 3, 2, seed=1501) - 0.5) * 0.08
    swirl_y = (periodic_fbm(u, v, 3, 3, 2, seed=1502) - 0.5) * 0.08
    us = (u + swirl_x) % 1.0
    vs = (v + swirl_y) % 1.0

    perlin_macro = periodic_fbm(us, vs, 4, 4, 4, seed=1510, gain=0.52)
    f1_macro, _, _ = periodic_voronoi(us, vs, 5, 5, jitter=0.85, seed=1511)
    worley_puff = 1.0 - np.clip(f1_macro * 1.15, 0.0, 1.0)
    r_cloud = np.clip(perlin_macro * 0.65 + worley_puff * 0.42 - 0.05, 0.0, 1.0)

    f1_med, _, _ = periodic_voronoi(us, vs, 10, 10, jitter=0.85, seed=1521)
    fbm_med = periodic_fbm(us, vs, 8, 8, 3, seed=1522, gain=0.5)
    g_detail = np.clip(0.55 * (1.0 - np.clip(f1_med * 1.2, 0.0, 1.0)) + 0.50 * fbm_med, 0.0, 1.0)

    b_wisp = periodic_fbm(us, vs, 12, 24, 4, seed=1533, gain=0.52)
    b_wisp = np.clip(smoothstep(0.18, 0.85, b_wisp), 0.0, 1.0)

    img = np.stack([r_cloud, g_detail, b_wisp], axis=-1) * 255.0
    return img


# ---------------------------------------------------------------------------
# 10. cumulus_atlas.png (1536x288 RGBA) — 1:1 port of painterly/cumulus.ts
#     R = optical thickness, G/B = packed 2D relief normal, A = underside occlusion
# ---------------------------------------------------------------------------

def bake_cumulus_atlas() -> "np.ndarray":
    width, height = 1536, 288
    depth = np.zeros((height, width), dtype=np.float32)

    # Deterministic LCG matching makeSeededRandom(79233)
    state = [79233]
    def rand() -> float:
        state[0] = (1664525 * state[0] + 1013904223) & 0xFFFFFFFF
        return state[0] / 4294967296.0

    banks = [
        (0.013, 0.29, 0.055, 0.27), (0.148, 0.46, 0.066, 0.37),
        (0.326, 0.30, 0.037, 0.17), (0.439, 0.55, 0.056, 0.30),
        (0.575, 0.29, 0.047, 0.21), (0.714, 0.40, 0.067, 0.39),
        (0.866, 0.34, 0.052, 0.29),
    ]

    floor_val = [0.0]

    def puff(x: float, y: float, w: float, h: float, density: float) -> None:
        left = int(math.floor((x - w) * width))
        right = int(math.ceil((x + w) * width))
        bottom = max(0, int(math.floor((y - h) * height)))
        top = min(height - 1, int(math.ceil((y + h) * height)))
        if bottom > top or left > right:
            return
        rows = np.arange(bottom, top + 1, dtype=np.float32)
        cols = np.arange(left, right + 1, dtype=np.float32)
        t_foot = np.clip(((rows / height) - (floor_val[0] - 0.027)) / 0.055, 0.0, 1.0)
        foot = t_foot * t_foot * (3.0 - 2.0 * t_foot)
        py = (rows / height - y) / h
        yy = py * py
        px = (cols / width - x) / w
        r = yy[:, None] + (px * px)[None, :]
        mask = r < 1.0
        crest = np.where(mask, np.power(np.maximum(0.0, 1.0 - r), 0.67) * density * foot[:, None], 0.0)
        col_idx = (cols.astype(np.int64) % width)
        prev = depth[bottom:top + 1, :][:, col_idx]
        merge = np.maximum(0.0, 0.12 - np.abs(prev - crest))
        updated = np.where(mask, np.maximum(prev, crest) + merge * merge * 1.6, prev)
        depth[bottom:top + 1, col_idx] = updated

    for x, y, w, h in banks:
        floor_val[0] = y - h * 0.46
        puff(x, y - h * 0.23, w, h * 0.46, 0.57)
        for _ in range(20):
            u_r = (rand() - 0.5) * 1.65
            side = 1.0 - abs(u_r) * 0.68
            rise = (rand() - 0.38) * side
            r_scale = 0.14 + rand() * 0.24
            puff(x + u_r * w, y + rise * h, w * r_scale, h * (0.22 + rand() * 0.38) * side, 0.52 + rand() * 0.44)
        peak = x + (rand() - 0.5) * w * 0.52
        puff(peak, y + h * 0.44, w * 0.29, h * 0.42, 0.88)
        puff(peak + w * 0.20, y + h * 0.22, w * 0.21, h * 0.40, 0.80)
        puff(peak - w * 0.18, y + h * 0.26, w * 0.19, h * 0.38, 0.78)
        for _ in range(16):
            side = rand() * 2.0 - 1.0
            crown = 1.0 - abs(side) * 0.70
            dx = peak + side * w * 0.86
            dy = y + h * (0.24 + crown * (0.28 + rand() * 0.34))
            lobe_w = w * (0.045 + rand() * 0.072)
            lobe_h = h * (0.075 + rand() * 0.093)
            sx = int(round(dx * width)) % width
            for _step in range(3):
                sy = min(height - 1, max(0, int(round((dy - lobe_h * 0.58) * height))))
                if depth[sy, sx] >= 0.22:
                    break
                dy -= h * 0.058
            puff(dx, dy, lobe_w, lobe_h, 0.54 + rand() * 0.34)

    # Pack RGBA: R=optical thickness, G/B=2D relief normal, A=overhead occlusion (vertical flip for OpenGL/Godot UV.y=0 bottom match!)
    rows_i = np.arange(height, dtype=np.int64)
    cols_i = np.arange(width, dtype=np.int64)
    down = np.clip(rows_i - 4, 0, height - 1)
    up = np.clip(rows_i + 4, 0, height - 1)
    lo = np.clip(rows_i - 3, 0, height - 1)
    hi = np.clip(rows_i + 3, 0, height - 1)
    near = np.clip(rows_i + 14, 0, height - 1)
    far = np.clip(rows_i + 26, 0, height - 1)

    flecks = np.sin(cols_i[None, :] / float(width) * math.pi * 78.0 + rows_i[:, None] * 0.265) * np.cos(cols_i[None, :] / float(width) * math.pi * 152.0 - rows_i[:, None] * 0.23)
    lobes = np.roll(depth, 4, axis=1) + np.roll(depth, -4, axis=1) + depth[lo, :] + depth[hi, :]
    edge = depth + (depth - lobes * 0.25) * 0.20
    r_ch = np.where(depth > 0.0, np.clip(edge + edge * (1.0 - edge) * flecks * 0.09, 0.0, 1.0), 0.0)
    g_ch = np.clip((np.roll(depth, 5, axis=1) - np.roll(depth, -5, axis=1)) * 1.05 + 0.5, 0.0, 1.0)
    b_ch = np.clip((depth[down, :] - depth[up, :]) * 0.76 + 0.5, 0.0, 1.0)
    overhead = (np.roll(depth[near, :], 9, axis=1) + np.roll(depth[near, :], -9, axis=1)) * 0.36 + depth[far, :] * 0.28
    a_ch = np.clip(overhead * 1.32, 0.0, 1.0)

    # Note: In Godot Texture2D, UV.y=0 is top of PNG, whereas Three.js DataTexture row=0 is UV.y=0 (bottom).
    # Flip vertically so Godot shader sampling uv.y = h (0 at horizon -> 1 near zenith) reads row=0 at bottom identically!
    img = np.stack([r_ch, g_ch, b_ch, a_ch], axis=-1)[::-1, :, :] * 255.0
    return img


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

def main() -> None:
    if not HAS_NUMPY:
        raise RuntimeError("NumPy is required to bake 512x512 procedural textures swiftly.")

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    tasks = [
        ("brush_voronoi.png", bake_brush_voronoi),
        ("cobble_handpainted.png", bake_cobble_handpainted),
        ("ashlar_masonry.png", bake_ashlar_masonry),
        ("earth_path.png", bake_earth_path),
        ("wood_painterly.png", bake_wood_painterly),
        ("grass_blade.png", bake_grass_blade),
        ("leaf_cluster.png", bake_leaf_cluster),
        ("water_normal.png", bake_water_normal),
        ("water_caustics.png", bake_water_caustics),
        ("cloud_noise.png", bake_cloud_noise),
        ("cumulus_atlas.png", bake_cumulus_atlas),
    ]

    for filename, fn in tasks:
        arr = fn()
        out_path = OUT_DIR / filename
        save_array_png(out_path, arr)
        size_kb = out_path.stat().st_size / 1024.0
        h, w, c = arr.shape
        print(f"[OK] Baked {out_path} ({w}x{h}x{c}, {size_kb:.1f} KB)")

    print(f"\nAll {len(tasks)} painterly textures baked successfully into {OUT_DIR}")


if __name__ == "__main__":
    main()
