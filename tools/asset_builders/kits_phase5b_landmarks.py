"""
Phase 5B AAA Architectural & Biome Landmark Kits for 《晴岚物语》 (6 brand-new GLBs):
  1. kit_lighthouse.glb   (<=1,600 tris, Y=0, ~16.2m H)  - Bellwind Harbor Coastal Stone Lighthouse
  2. kit_stone_bridge.glb (<=1,200 tris, Y=0, 16m x 4.6m along Godot Z) - Silverleaf Mirror-Spring Stone Arch Bridge
  3. kit_sea_arch.glb     (<=1,100 tris, Y=0, ~11.8m W x 10.4m H) - Dusk-Tide Crimson Sea-Arch Ruin
  4. kit_cloud_bridge.glb (<=950 tris,   Y=0, 14m span along Godot Z) - Windward Sky-City Cloud Bridge & Windvane Arch
  5. kit_tidal_pillar.glb (<=900 tris,   Y=0, exact 11.0m H) - Tidal Temple Crown Pillar
  6. kit_lora_ring.glb    (<=850 tris,   centered at Y=0) - Tidal Temple LoRA Low-Rank Astrolabe Gyro-Ring

Coordinate Convention (Blender -> glTF 2.0 export_yup=True -> Godot 4.8):
  - Blender +X -> Godot +X (Right)
  - Blender +Z -> Godot +Y (Up)
  - Blender +Y -> Godot -Z (Forward; thus spans along Blender Y map to Godot Z!)

Standalone Usage:
  blender --background --python tools/asset_builders/kits_phase5b_landmarks.py -- \\
      --out-dir tools/_staging_kits \\
      --sheet path/to/phase5b_landmarks_sheet.png
"""

import bpy
import bmesh
import math
import os
import sys
import json
import struct
import numpy as np
from mathutils import Vector, Euler, Matrix

# Support both package import (`from asset_builders.kits_phase5b_landmarks import ...`)
# and direct `--python .../kits_phase5b_landmarks.py` invocation in Blender 5.3.
_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
_TOOLS_DIR = os.path.abspath(os.path.join(_THIS_DIR, ".."))
if _TOOLS_DIR not in sys.path:
    sys.path.insert(0, _TOOLS_DIR)

from asset_builders import mesh_core
from asset_builders.mesh_core import clear_scene, MaterialLib, MeshPart
from asset_builders.painterly_textures import (
    hex_rgb,
    _hash2d,
    value_noise_2d,
    fbm_2d,
    painterly_brush_field,
    array_to_blender_image,
    _make_rgba,
    _fill_tile_stone,
    _fill_tile_wood,
    _fill_tile_stucco,
    make_painterly_gradient_tex,
    make_multistop_gradient_tex,
    make_warm_oak_tex,
)


# =============================================================================
# Phase 5B Bespoke Hand-Painted Procedural Painterly Textures (Packed in GLB)
# =============================================================================


def make_lighthouse_tower_tex(name="Tex_LighthouseTower", size=512):
    """
    Cream-sandstone coastal ashlar masonry wrapped by a seamless diagonal
    crimson-terracotta spiral band (tileable along U=0..1 around the octagonal tower!).
    """
    base = _fill_tile_stone(size, size, "#EFE5CE", "#9A8B74", "#5F8C63", rows=14, cols=8, seed=1501)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Subtle height warm-sun brightening toward gallery top + coastal salt weathering near foot
    sun_grad = (0.90 + 0.14 * v)[:, :, None]
    rgb = base * sun_grad

    # Continuous spiral terracotta stripe: wraps cleanly 2.0 turns across U seam (integer coeff 1.0 on U!)
    phase = (u * 1.0 + v * 2.0) % 1.0
    band_dist = np.abs(phase - 0.50)
    band_mask = np.clip((0.175 - band_dist) / 0.012, 0.0, 1.0)[:, :, None]
    border_mask = (np.clip((0.195 - band_dist) / 0.008, 0.0, 1.0) - band_mask[:, :, 0])
    border_mask = np.clip(border_mask, 0.0, 1.0)[:, :, None]

    # Hand-painted crimson-terracotta glaze letting masonry value subtly breathe underneath
    brush = painterly_brush_field(size, size, 12, 10, seed=1502)[:, :, None]
    c_terra = hex_rgb("#C9412E")[None, None, :] * (0.92 + 0.14 * brush)
    c_trim = hex_rgb("#E8B95B")[None, None, :]
    luma = (0.30 * base[:, :, 0] + 0.59 * base[:, :, 1] + 0.11 * base[:, :, 2])[:, :, None]
    painted_terra = np.clip(c_terra * (0.52 + 0.68 * luma), 0.0, 1.0)

    # Keep bottom 8% and top 8% pure cream-sandstone so bands frame cleanly between mouldings
    v_window = (np.clip((v - 0.06) / 0.03, 0.0, 1.0) * np.clip((0.94 - v) / 0.03, 0.0, 1.0))[:, :, None]
    bm = band_mask * v_window
    em = border_mask * v_window
    rgb = rgb * (1.0 - bm) + painted_terra * bm
    rgb = rgb * (1.0 - em * 0.85) + c_trim * (em * 0.85)

    # Subtle coastal spray / moss patina at very base
    moss_n = fbm_2d(size, size, 6, 8, octaves=3, seed=1503)
    salt_m = (np.clip((0.18 - v) / 0.16, 0.0, 1.0) * np.clip((moss_n - 0.42) / 0.25, 0.0, 1.0))[:, :, None] * 0.35
    rgb = rgb * (1.0 - salt_m) + hex_rgb("#687C6A")[None, None, :] * salt_m

    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_coastal_stone_tex(name="Tex_CoastalStone", stone_hex="#DDD2BC", mortar_hex="#7E7364", moss_hex="#5A8B5E", rows=8, cols=6, seed=1505, size=512):
    """Dressed sunlit sandstone ashlar masonry with lower mossy coastal patina."""
    rgb = _fill_tile_stone(size, size, stone_hex, mortar_hex, moss_hex, rows=rows, cols=cols, seed=seed)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    mn = fbm_2d(size, size, 6, 6, octaves=3, seed=seed + 31)
    moss_foot = (np.clip((0.36 - v) / 0.32, 0.0, 1.0) * np.clip((mn - 0.38) / 0.24, 0.0, 1.0))[:, :, None] * 0.58
    rgb = rgb * (1.0 - moss_foot) + hex_rgb(moss_hex)[None, None, :] * moss_foot
    rgb *= (0.90 + 0.14 * v)[:, :, None]
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_bridge_cobble_tex(name="Tex_BridgeCobble", size=512):
    """Hand-painted wet Silverleaf cobblestone road deck with mossy curb shoulders."""
    rgb = _fill_tile_stone(size, size, "#9AA3AE", "#4D5563", "#4F8F5B", rows=14, cols=8, seed=1521)
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]

    # Subtle rain-wet darker sheen down central foot-worn lane + sunlit pale edges
    center_wear = np.exp(-(((u - 0.5) / 0.26) ** 2))
    puddle_n = fbm_2d(size, size, 5, 10, octaves=3, seed=1522)
    wet_mask = (center_wear * np.clip((puddle_n - 0.36) / 0.28, 0.0, 1.0))[:, :, None]
    rgb = rgb * (1.0 - wet_mask * 0.20) + hex_rgb("#799AB2")[None, None, :] * (wet_mask * 0.14)

    # Mossy borders hugging parapets along u < 0.12 and u > 0.88
    edge_d = np.minimum(u, 1.0 - u)
    moss_edge = (np.clip((0.13 - edge_d) / 0.10, 0.0, 1.0) * np.clip((puddle_n - 0.32) / 0.28, 0.0, 1.0))[:, :, None] * 0.65
    rgb = rgb * (1.0 - moss_edge) + hex_rgb("#4E8E5A")[None, None, :] * moss_edge

    # Subtle warm lantern light pool modulation near ends & center
    glow_v = np.exp(-(((v - 0.5) / 0.14) ** 2)) * 0.08
    rgb = np.clip(rgb + hex_rgb("#FFD996")[None, None, :] * glow_v[:, :, None], 0.0, 1.0)
    return array_to_blender_image(name, _make_rgba(rgb))


def make_sea_arch_redstone_tex(name="Tex_SeaArchRedstone", size=512):
    """Weathered coastal crimson red-sandstone ashlar with desert strata & plum twilight crevices."""
    base = _fill_tile_stone(size, size, "#BF5942", "#592826", "#7A6A4E", rows=8, cols=5, seed=1531)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Sedimentary wind-carved horizontal red-ochre strata bands
    warp = (fbm_2d(size, size, 4, 6, octaves=3, seed=1532) - 0.5) * 0.12
    strata = 0.5 + 0.5 * np.sin((v * 11.0 + warp * 5.0) * np.pi * 2.0)
    c_ochre = hex_rgb("#DF8D5B")[None, None, :]
    c_plum = hex_rgb("#6E3038")[None, None, :]
    rgb = base * 0.72 + (c_plum * (1.0 - strata[:, :, None]) + c_ochre * strata[:, :, None]) * 0.34

    # Coastal salt-bleached erosion streaks near base + sunlit terracotta crests near top
    salt_n = fbm_2d(size, size, 7, 10, octaves=3, seed=1533)
    salt_m = (np.clip((0.24 - v) / 0.22, 0.0, 1.0) * np.clip((salt_n - 0.45) / 0.22, 0.0, 1.0))[:, :, None] * 0.42
    rgb = rgb * (1.0 - salt_m) + hex_rgb("#D8C2A8")[None, None, :] * salt_m
    rgb *= (0.88 + 0.18 * v)[:, :, None]
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_tidal_wave_frieze_tex(name="Tex_TidalWaveFrieze", size=512):
    """Hand-painted carved red-sandstone & gilded bronze rolling tidal-wave relief frieze."""
    h, w = size // 2, size
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    c_deep = hex_rgb("#5A2426")
    c_mid = hex_rgb("#B8553E")
    c_hi = hex_rgb("#EBB782")
    c_gold = hex_rgb("#E6B34C")

    brush = painterly_brush_field(h, w, 8, 16, seed=1537)[:, :, None]
    rgb = np.ones((h, w, 3), dtype=np.float32) * c_mid[None, None, :]

    # Repeating Greek/coastal Vitruvian rolling tidal wave scroll pattern along U (6 crests)
    phase = u * 6.0 * 2.0 * np.pi
    wave_y = 0.50 + 0.20 * np.sin(phase) + 0.07 * np.sin(phase * 2.0 + 0.8)
    crest_dist = np.abs(v - wave_y)
    # Recessed dark shadow channel beneath the carved wave lip, sunlit highlight above
    ridge = np.clip((0.11 - crest_dist) / 0.04, 0.0, 1.0)
    upper_lit = np.clip((v - wave_y + 0.03) / 0.08, 0.0, 1.0) * ridge
    under_shad = np.clip((wave_y - v + 0.02) / 0.09, 0.0, 1.0) * np.clip((0.18 - crest_dist) / 0.08, 0.0, 1.0)

    # Secondary tide spiral curl discs tucked in each wave trough
    cell_u = (u * 6.0) % 1.0
    r_curl = np.sqrt(((cell_u - 0.52) * 1.45) ** 2 + ((v - 0.52) * 2.2) ** 2)
    curl_ring = np.exp(-(((r_curl - 0.22) / 0.055) ** 2))

    rgb = rgb * (1.0 - under_shad[:, :, None] * 0.65) + c_deep[None, None, :] * (under_shad[:, :, None] * 0.65)
    rgb = rgb * (1.0 - upper_lit[:, :, None] * 0.72) + c_hi[None, None, :] * (upper_lit[:, :, None] * 0.72)
    rgb = rgb * (1.0 - curl_ring[:, :, None] * 0.55) + c_gold[None, None, :] * (curl_ring[:, :, None] * 0.55)

    # Crisp bronze fillet trim bands framing top and bottom of the frieze
    border = ((v < 0.12) | (v > 0.88)).astype(np.float32)[:, :, None]
    inner_groove = (((v >= 0.12) & (v < 0.16)) | ((v > 0.84) & (v <= 0.88))).astype(np.float32)[:, :, None]
    rgb = rgb * (1.0 - inner_groove * 0.75) + c_deep[None, None, :] * (inner_groove * 0.75)
    rgb = rgb * (1.0 - border) + c_gold[None, None, :] * border

    rgb = np.clip(rgb * (1.0 + brush * 0.08), 0.0, 1.0)
    return array_to_blender_image(name, _make_rgba(rgb))


def make_cloud_ivory_tex(name="Tex_CloudBridgeIvory", size=512):
    """
    Windward Sky-City pale ivory carved stone flagstones with inlaid brass wind-feather
    centerline chevrons & jade-sky accent diamonds (inspired by WindCity.ts).
    """
    rgb = _fill_tile_stone(size, size, "#F3EBDA", "#C7BCA6", "#B7D0D8", rows=10, cols=4, seed=1541)
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]

    # Delicate brass outer runner rails + sky-blue strip along edges of the walkway
    c_brass = hex_rgb("#E8B64E")[None, None, :]
    c_jade = hex_rgb("#2FA4B0")[None, None, :]
    c_sky = hex_rgb("#2E6CA8")[None, None, :]

    edge_d = np.minimum(u, 1.0 - u)
    sky_band = ((edge_d > 0.06) & (edge_d < 0.14)).astype(np.float32)[:, :, None]
    brass_rail = ((np.abs(edge_d - 0.06) < 0.014) | (np.abs(edge_d - 0.14) < 0.014)).astype(np.float32)[:, :, None]
    rgb = rgb * (1.0 - sky_band * 0.85) + c_sky * (sky_band * 0.85)
    rgb = rgb * (1.0 - brass_rail * 0.92) + c_brass * (brass_rail * 0.92)

    # Repeating central gilded chevron wind-feathers along walkway V
    vc = (v * 5.0) % 1.0
    du = np.abs(u - 0.5)
    chev = (np.abs(vc - 0.35 - du * 1.15) < 0.045) & (du < 0.24)
    chev_jade = (np.abs(vc - 0.52 - du * 1.15) < 0.036) & (du < 0.20)
    rgb = np.where(chev[:, :, None], c_brass * 0.92 + rgb * 0.08, rgb)
    rgb = np.where(chev_jade[:, :, None], c_jade * 0.88 + rgb * 0.12, rgb)
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_sky_glaze_tile_tex(name="Tex_SkyGlazeTile", size=256):
    """Luminous sky-blue & cobalt glazed ceramic side trim tiles with brushed brass seam filigree."""
    c_main = hex_rgb("#3586D4")
    c_hi = hex_rgb("#7CE0FF")
    c_deep = hex_rgb("#1C4882")
    c_gold = hex_rgb("#F2C45A")

    rows, cols = 6, 4
    y = np.linspace(0.0, rows, size, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0.0, cols, size, endpoint=False, dtype=np.float32)[None, :]
    ri = np.floor(y).astype(np.int32)
    ci = np.floor(x + (ri % 2) * 0.5).astype(np.int32)
    fy = y - ri
    fx = (x + (ri % 2) * 0.5) - ci
    tvar = _hash2d(ci % cols, ri % rows, 1545)[:, :, None]

    rgb = c_main[None, None, :] * (0.86 + 0.26 * tvar)
    # Ceramic glaze top-left highlight & bottom-right deep shadow
    gloss = np.clip(1.0 - np.abs(fy - 0.78) / 0.22, 0.0, 1.0)[:, :, None] * 0.42
    depth = np.clip(1.0 - fy / 0.26, 0.0, 1.0)[:, :, None] * 0.34
    rgb = rgb * (1.0 - depth) + c_deep[None, None, :] * depth + c_hi[None, None, :] * gloss

    seam_y = np.clip(1.0 - np.minimum(fy, 1.0 - fy) / 0.08, 0.0, 1.0)
    seam_x = np.clip(1.0 - np.minimum(fx, 1.0 - fx) / 0.08, 0.0, 1.0)
    seam = np.maximum(seam_y, seam_x)[:, :, None]
    rgb = rgb * (1.0 - seam * 0.78) + c_gold[None, None, :] * (seam * 0.78)
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_twilight_sandstone_tex(name="Tex_TidalTwilightStone", size=512):
    """Tidal Temple fluted twilight-sandstone: warm muted sand-rose & indigo-slate shadow crevices."""
    base = _fill_tile_stone(size, size, "#BEA99B", "#524D63", "#7E748C", rows=10, cols=6, seed=1551)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Subtle vertical architectural fluting shading & warm sunset-gold upper grazing light
    flute_ao = 0.90 + 0.12 * np.cos(u * 8.0 * 2.0 * np.pi)
    c_twilight = hex_rgb("#685D7D")[None, None, :]
    c_sunset = hex_rgb("#E5C49E")[None, None, :]
    grad = np.clip(v, 0.0, 1.0)[:, :, None]
    rgb = base * flute_ao[:, :, None] * 0.76 + (c_twilight * (1.0 - grad) + c_sunset * grad) * 0.30

    # Faint antique-gold mineral dust band near top capital collar
    collar_band = np.exp(-(((v - 0.88) / 0.03) ** 2))[:, :, None] * 0.45
    rgb = rgb * (1.0 - collar_band) + hex_rgb("#E5B655")[None, None, :] * collar_band
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


def make_astrolabe_bronze_tex(name="Tex_LoraAstrolabe", size=512):
    """
    Brushed antique bronze astrolabe band texture with crisp engraved geometric
    degree ticks, double hairline tracks & golden LoRA rank graduation markings!
    """
    h, w = size // 2, size
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    c_dark = hex_rgb("#462B16")
    c_mid = hex_rgb("#A67536")
    c_gold = hex_rgb("#F7CE6E")
    c_patina = hex_rgb("#2C3B44")

    # Brushed directional bronze sheen along U
    brush = fbm_2d(h, w, 16, 4, octaves=3, seed=1561) - 0.5
    v_bevel = np.sin(v * np.pi)
    rgb = (c_dark[None, None, :] * (1.0 - v_bevel[:, :, None]) + c_mid[None, None, :] * v_bevel[:, :, None])
    rgb = rgb * (1.0 + brush[:, :, None] * 0.24)

    # Twin recessed geometric engraved guide rails
    rail = ((np.abs(v - 0.22) < 0.025) | (np.abs(v - 0.78) < 0.025)).astype(np.float32)[:, :, None]
    rgb = rgb * (1.0 - rail * 0.70) + c_patina[None, None, :] * (rail * 0.70)

    # Fine engraved geometric degree tick marks along U (48 minor ticks, 12 major ticks!)
    minor_p = (u * 48.0) % 1.0
    major_p = (u * 12.0) % 1.0
    minor_tick = (np.minimum(minor_p, 1.0 - minor_p) < 0.08) & (v > 0.24) & (v < 0.44)
    major_tick = (np.minimum(major_p, 1.0 - major_p) < 0.065) & (v > 0.24) & (v < 0.76)

    # Engraved diamond astrolabe nodes centered between major ticks
    cell_u = ((u * 12.0 + 0.5) % 1.0) - 0.5
    diam = (np.abs(cell_u) * 2.4 + np.abs(v - 0.54) * 2.8) < 0.34
    diam_rim = (np.abs(cell_u) * 2.4 + np.abs(v - 0.54) * 2.8) < 0.44

    rgb = np.where(minor_tick[:, :, None], c_dark[None, None, :] * 0.65, rgb)
    rgb = np.where(major_tick[:, :, None], c_gold[None, None, :], rgb)
    rgb = np.where(diam_rim[:, :, None], c_dark[None, None, :] * 0.55, rgb)
    rgb = np.where(diam[:, :, None], c_gold[None, None, :], rgb)

    # Bright beveled gold specular edge lines at V=0.05 & V=0.95
    edge_hi = ((v < 0.07) | (v > 0.93)).astype(np.float32)[:, :, None]
    rgb = rgb * (1.0 - edge_hi * 0.65) + c_gold[None, None, :] * (edge_hi * 0.65)
    return array_to_blender_image(name, _make_rgba(np.clip(rgb, 0.0, 1.0)))


# =============================================================================
# Reusable Low-Poly Architectural Geometry Helpers (Manifold, Outward Normals)
# =============================================================================


def _add_beveled_ring(part, center, radius, profile_pts, mat, major_segs=24, rot=(0.0, 0.0, 0.0), smooth=False, uv_u_repeat=2.0):
    """
    Sweeps a closed 2D profile [(dr, dz), ...] around a circle of `radius` in local XY plane.
    Produces crisp beveled flat-top rings with clean continuous UVs (ideal for astrolabes & crowns!).
    """
    c = Vector(center)
    rm = Euler(rot, "XYZ").to_matrix()
    m_pts = len(profile_pts)
    rings_v = []
    all_v = []
    for i in range(major_segs):
        th = (2.0 * math.pi * i) / float(major_segs)
        ct, st = math.cos(th), math.sin(th)
        rad = Vector((ct, st, 0.0))
        up = Vector((0.0, 0.0, 1.0))
        ring = []
        for dr, dz in profile_pts:
            pt = rad * (radius + dr) + up * dz
            v = part.bm.verts.new(c + rm @ pt)
            ring.append(v)
            all_v.append(v)
        rings_v.append(ring)

    faces = []
    for i in range(major_segs):
        ni = (i + 1) % major_segs
        u0 = (i / float(major_segs)) * uv_u_repeat
        u1 = ((i + 1) / float(major_segs)) * uv_u_repeat
        for j in range(m_pts):
            nj = (j + 1) % m_pts
            v0 = j / float(m_pts)
            v1 = (j + 1) / float(m_pts)
            try:
                f = part.bm.faces.new((rings_v[i][j], rings_v[ni][j], rings_v[ni][nj], rings_v[i][nj]))
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[part.uv_layer].uv = uv
                faces.append(f)
            except ValueError:
                pass
    part._register_verts(all_v, None)
    part._set_faces_mat(faces, mat, smooth=smooth)
    return all_v, faces


def _add_octa_rune(part, center, rx, ry, rz, mat, rot=(0.0, 0.0, 0.0)):
    """Adds an ultra-clean 8-triangle faceted diamond/octahedron rune crystal."""
    c = Vector(center)
    rm = Euler(rot, "XYZ").to_matrix()
    local_pts = [
        Vector((0.0, 0.0, rz)),     # 0 top
        Vector((rx, 0.0, 0.0)),     # 1 +X
        Vector((0.0, ry, 0.0)),     # 2 +Y
        Vector((-rx, 0.0, 0.0)),    # 3 -X
        Vector((0.0, -ry, 0.0)),    # 4 -Y
        Vector((0.0, 0.0, -rz)),    # 5 bot
    ]
    vs = [part.bm.verts.new(c + rm @ p) for p in local_pts]
    tris = [
        (0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1),
        (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4),
    ]
    faces = []
    for ti, (a, b, d) in enumerate(tris):
        f = part.bm.faces.new((vs[a], vs[b], vs[d]))
        v_top = 0.96 if a == 0 else 0.04
        for lp, uv in zip(f.loops, [(0.5, v_top), ((ti % 4) * 0.25, 0.5), (((ti % 4) + 1) * 0.25, 0.5)]):
            lp[part.uv_layer].uv = uv
        faces.append(f)
    part._register_verts(vs, None)
    part._set_faces_mat(faces, mat, smooth=False)
    return vs, faces


def _add_extruded_strip_wall(part, y_samples, x_left, x_right, z_bot_fn, z_top_fn, mat_top, mat_side, mat_bot=None, u_tile_y=0.28):
    """
    Creates a watertight, continuous curved architectural slab/parapet/bridge-body
    along Blender Y (`y_samples`) with exact top/bottom/side UVs and zero cracks.
    """
    if mat_bot is None:
        mat_bot = mat_side
    n = len(y_samples)
    # 4 corner vert rails: bl (x_left, z_bot), br (x_right, z_bot), tr (x_right, z_top), tl (x_left, z_top)
    rails = []
    all_v = []
    for y in y_samples:
        zb = z_bot_fn(y)
        zt = z_top_fn(y)
        bl = part.bm.verts.new(Vector((x_left, y, zb)))
        br = part.bm.verts.new(Vector((x_right, y, zb)))
        tr = part.bm.verts.new(Vector((x_right, y, zt)))
        tl = part.bm.verts.new(Vector((x_left, y, zt)))
        rails.append((bl, br, tr, tl))
        all_v.extend([bl, br, tr, tl])

    y_min, y_max = y_samples[0], y_samples[-1]
    span = max(0.01, y_max - y_min)
    top_faces, side_faces, bot_faces = [], [], []

    for i in range(n - 1):
        bl0, br0, tr0, tl0 = rails[i]
        bl1, br1, tr1, tl1 = rails[i + 1]
        v0 = (y_samples[i] - y_min) / span
        v1 = (y_samples[i + 1] - y_min) / span
        u0_s = (y_samples[i] - y_min) * u_tile_y
        u1_s = (y_samples[i + 1] - y_min) * u_tile_y

        # Top face (+Z)
        ft = part.bm.faces.new((tl0, tr0, tr1, tl1))
        for lp, uv in zip(ft.loops, [(0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1)]):
            lp[part.uv_layer].uv = uv
        top_faces.append(ft)

        # Bottom face (-Z)
        fb = part.bm.faces.new((bl1, br1, br0, bl0))
        for lp, uv in zip(fb.loops, [(0.0, v1), (1.0, v1), (1.0, v0), (0.0, v0)]):
            lp[part.uv_layer].uv = uv
        bot_faces.append(fb)

        # Right side (+X)
        fr = part.bm.faces.new((br0, br1, tr1, tr0))
        for lp, uv in zip(fr.loops, [(u0_s, 0.0), (u1_s, 0.0), (u1_s, 1.0), (u0_s, 1.0)]):
            lp[part.uv_layer].uv = uv
        side_faces.append(fr)

        # Left side (-X)
        fl = part.bm.faces.new((bl1, bl0, tl0, tl1))
        for lp, uv in zip(fl.loops, [(u1_s, 0.0), (u0_s, 0.0), (u0_s, 1.0), (u1_s, 1.0)]):
            lp[part.uv_layer].uv = uv
        side_faces.append(fl)

    # Front & Back watertight end caps
    bl0, br0, tr0, tl0 = rails[0]
    f_start = part.bm.faces.new((bl0, br0, tr0, tl0))
    for lp, uv in zip(f_start.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        lp[part.uv_layer].uv = uv
    side_faces.append(f_start)

    bln, brn, trn, tln = rails[-1]
    f_end = part.bm.faces.new((brn, bln, tln, trn))
    for lp, uv in zip(f_end.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        lp[part.uv_layer].uv = uv
    side_faces.append(f_end)

    part._register_verts(all_v, None)
    part._set_faces_mat(top_faces, mat_top, smooth=False)
    part._set_faces_mat(side_faces, mat_side, smooth=False)
    part._set_faces_mat(bot_faces, mat_bot, smooth=False)


def _export_kit(filename, max_tris, required_mats=(), out_dir=None):
    """Exports GLB, inspects Godot Y-up bounds, and asserts strict budgets & required materials."""
    orig_dir = mesh_core.OUTPUT_DIR
    if out_dir is not None:
        mesh_core.OUTPUT_DIR = os.path.abspath(out_dir)
    try:
        # Compute exact bounds in Godot Y-up space before export: (bx, bz, -by)
        gmin = [1e9, 1e9, 1e9]
        gmax = [-1e9, -1e9, -1e9]
        mat_names = set()
        zero_area_faces = 0
        for obj in bpy.context.scene.objects:
            if obj.type != "MESH":
                continue
            mw = obj.matrix_world
            for v in obj.data.vertices:
                p = mw @ v.co
                gx, gy, gz = p.x, p.z, -p.y
                gmin[0] = min(gmin[0], gx)
                gmin[1] = min(gmin[1], gy)
                gmin[2] = min(gmin[2], gz)
                gmax[0] = max(gmax[0], gx)
                gmax[1] = max(gmax[1], gy)
                gmax[2] = max(gmax[2], gz)
            for poly in obj.data.polygons:
                if poly.area < 1e-7:
                    zero_area_faces += 1
            for m in obj.data.materials:
                if m:
                    mat_names.add(m.name)

        info = mesh_core.export_glb(filename, animated=False)
        info["max_tris"] = max_tris
        info["mat_names"] = sorted(mat_names)
        info["zero_area_faces"] = zero_area_faces
        info["godot_bounds"] = {
            "min": [round(x, 3) for x in gmin],
            "max": [round(x, 3) for x in gmax],
            "size": [round(gmax[i] - gmin[i], 3) for i in range(3)],
        }

        if info["tris"] > max_tris:
            raise RuntimeError(f"{filename} exceeded triangle budget: {info['tris']} > {max_tris}")
        missing = [rm for rm in required_mats if rm not in mat_names]
        if missing:
            raise RuntimeError(f"{filename} missing required material(s): {missing} (found: {sorted(mat_names)})")
        if zero_area_faces > 0:
            raise RuntimeError(f"{filename} has {zero_area_faces} degenerate zero-area faces!")
        return info
    finally:
        mesh_core.OUTPUT_DIR = orig_dir


# =============================================================================
# 1. kit_lighthouse.glb (<=1,600 tris, Y=0, ~16.2m H)
#    Bellwind Harbor Coastal Stone Lighthouse
# =============================================================================


def build_kit_lighthouse(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("BellwindLighthouse")

    tex_tower = make_lighthouse_tower_tex("Tex_LighthouseTower", size=512)
    tex_stone = make_coastal_stone_tex("Tex_LighthouseStone", "#DDD2BC", "#7D7263", "#56855D", rows=8, cols=6, seed=1505)
    tex_oak = make_warm_oak_tex("Tex_LighthouseOak", "#59351C", "#915B33", "#C78E59", seed=1506)
    tex_iron = make_painterly_gradient_tex("Tex_LighthouseIron", "#1B212A", "#323C4A", "#56667A", brush_strength=0.08, seed=1507)
    tex_brass = make_painterly_gradient_tex("Tex_LighthouseBrass", "#8E5E1D", "#D9A43E", "#FFE28A", brush_strength=0.09, seed=1508)
    tex_glow = make_multistop_gradient_tex("Tex_LighthouseBeacon", ["#FF8F1F", "#FFCE54", "#FFF8CC", "#FFD56B"], brush_strength=0.07, seed=1509)

    m_tower = ml.get("Mat_LighthouseTower", image=tex_tower, roughness=0.72, specular=0.22)
    m_stone = ml.get("Mat_LighthouseStone", image=tex_stone, roughness=0.76, specular=0.20)
    m_oak = ml.get("Mat_LighthouseOak", image=tex_oak, roughness=0.66, specular=0.24)
    m_iron = ml.get("Mat_LighthouseIron", image=tex_iron, roughness=0.38, metallic=0.82, specular=0.55)
    m_brass = ml.get("Mat_LighthouseBrass", image=tex_brass, roughness=0.24, metallic=0.88, specular=0.68)
    m_glass = ml.get("Mat_LighthouseGlass", "#C9F0FF", roughness=0.08, metallic=0.08, specular=0.85, alpha=0.34, double_sided=False)
    m_glow = ml.get("Mat_Lighthouse_glow", image=tex_glow, roughness=0.10, emission_image=tex_glow, emission_strength=3.2)

    # 1. Grounded Stepped Octagonal Coastal Sandstone Plinth (Z=0.0..2.20m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.00), "rx": 3.35, "ry": 3.35},
            {"pos": (0.0, 0.0, 0.48), "rx": 3.30, "ry": 3.30},
            {"pos": (0.0, 0.0, 0.65), "rx": 3.05, "ry": 3.05},
            {"pos": (0.0, 0.0, 1.95), "rx": 2.80, "ry": 2.80},
            {"pos": (0.0, 0.0, 2.20), "rx": 2.94, "ry": 2.94},
            {"pos": (0.0, 0.0, 2.32), "rx": 2.66, "ry": 2.66},
        ],
        m_stone, segments=8, smooth=False, cap_start=True, cap_end=False,
    )

    # 2. Chamfered Octagonal Cream-Sandstone Tower Shaft with Seamless Crimson-Terracotta Spiral Band (Z=2.25..10.95m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 2.25), "rx": 2.64, "ry": 2.64},
            {"pos": (0.0, 0.0, 5.10), "rx": 2.38, "ry": 2.38},
            {"pos": (0.0, 0.0, 8.05), "rx": 2.14, "ry": 2.14},
            {"pos": (0.0, 0.0, 10.95), "rx": 1.94, "ry": 1.94},
        ],
        m_tower, segments=8, smooth=False, cap_start=False, cap_end=False,
    )

    # 8 Tapered Coastal Stone Corner Buttresses hugging ONLY the grounded battered plinth (Z=0.0..2.15m)
    # plus crisp horizontal sandstone string-course belt mouldings at mid & upper shaft (clean silhouette!)
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box(
            (ca * 3.04, sa * 3.04, 1.10), (0.42, 0.34, 2.08),
            mat=m_stone, rot=(0.0, -0.14, ang),
        )
    for rz, rad_b in ((6.35, 2.38), (9.45, 2.12)):
        part.add_loft(
            [
                {"pos": (0.0, 0.0, rz), "rx": rad_b, "ry": rad_b},
                {"pos": (0.0, 0.0, rz + 0.22), "rx": rad_b + 0.12, "ry": rad_b + 0.12},
                {"pos": (0.0, 0.0, rz + 0.36), "rx": rad_b - 0.05, "ry": rad_b - 0.05},
            ],
            m_stone, segments=8, smooth=False, cap_start=False, cap_end=False,
        )

    # 3. Arched Timber Entry Porch & Door on Front Face (+Y in Blender = -Z front in Godot, Z=0.0..2.75m)
    door_y = 2.74
    part.add_box((0.0, door_y + 0.34, 0.14), (2.10, 0.96, 0.28), mat=m_stone)   # Lower entry step (Z=0.00..0.28)
    part.add_box((0.0, door_y + 0.16, 0.36), (1.76, 0.64, 0.24), mat=m_stone)   # Upper threshold step
    # Stone archway jambs + pitched pediment gable
    for sx in (-1, 1):
        part.add_box((sx * 0.72, door_y, 1.48), (0.34, 0.62, 2.08), mat=m_stone)
    # 5 arched stone voussoirs crowning doorway
    for vi in range(5):
        ang = math.pi * (vi + 0.5) / 5.0
        vx = math.cos(ang) * 0.64
        vz = 2.18 + math.sin(ang) * 0.62
        part.add_box((vx, door_y + 0.03, vz), (0.36, 0.64, 0.28), mat=m_stone, rot=(0.0, math.pi * 0.5 - ang, 0.0))
    # Recessed honey-oak timber door leaf + wrought-iron strap hinges + brass handle
    part.add_box((0.0, door_y - 0.04, 1.44), (1.14, 0.18, 1.96), mat=m_oak)
    part.add_box((0.0, door_y + 0.02, 2.40), (0.96, 0.16, 0.36), mat=m_oak)
    for hz in (0.95, 1.85):
        part.add_box((0.0, door_y + 0.07, hz), (1.06, 0.05, 0.09), mat=m_iron)
    part.add_box((0.36, door_y + 0.10, 1.38), (0.12, 0.08, 0.16), mat=m_brass)

    # 3 Staggered Spiral-Staircase Recessed Amber Windows climbing the tower shaft
    for wi, (wz, wang_deg, rad_at_z) in enumerate(((4.45, 90.0, 2.40), (7.35, 180.0, 2.18), (9.55, 0.0, 2.02))):
        ang = math.radians(wang_deg)
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * (rad_at_z - 0.02), sa * (rad_at_z - 0.02), wz), (0.28, 0.66, 1.08), mat=m_stone, rot=(0.0, 0.0, ang))
        part.add_box((ca * (rad_at_z + 0.04), sa * (rad_at_z + 0.04), wz - 0.56), (0.36, 0.78, 0.16), mat=m_stone, rot=(0.0, 0.0, ang))
        part.add_box((ca * (rad_at_z + 0.05), sa * (rad_at_z + 0.05), wz), (0.16, 0.40, 0.80), mat=m_glow, rot=(0.0, 0.0, ang))
        part.add_box((ca * (rad_at_z + 0.10), sa * (rad_at_z + 0.10), wz), (0.06, 0.42, 0.06), mat=m_iron, rot=(0.0, 0.0, ang))

    # 4. Corbelled Octagonal Stone Crown & Wrought-Iron Gallery Balcony (Z=10.85..12.42m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 10.80), "rx": 1.96, "ry": 1.96},
            {"pos": (0.0, 0.0, 11.24), "rx": 2.66, "ry": 2.66},
            {"pos": (0.0, 0.0, 11.54), "rx": 2.74, "ry": 2.74},
            {"pos": (0.0, 0.0, 11.54), "rx": 1.66, "ry": 1.66},
        ],
        m_stone, segments=8, smooth=False, cap_start=False, cap_end=True,
    )
    # 8 Carved Stone Corbel Brackets + 8 Wrought-Iron Gallery Stanchions & Pickets
    r_rail = 2.52
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * 2.18, sa * 2.18, 10.92), (0.58, 0.30, 0.56), mat=m_stone, rot=(0.0, 0.30, ang))
        # Corner wrought-iron balustrade stanchion post
        part.add_box((ca * r_rail, sa * r_rail, 12.02), (0.08, 0.08, 0.98), mat=m_iron, rot=(0.0, 0.0, ang))
        # Mid-span wrought-iron picket post
        ang_mid = ang + math.pi / 8.0
        part.add_box((math.cos(ang_mid) * (r_rail * 0.924), math.sin(ang_mid) * (r_rail * 0.924), 12.00), (0.055, 0.055, 0.92), mat=m_iron, rot=(0.0, 0.0, ang_mid))

    # Top & middle octagonal wrought-iron gallery handrails (beveled oct rings)
    rail_prof = [(-0.045, -0.045), (0.045, -0.045), (0.045, 0.045), (-0.045, 0.045)]
    _add_beveled_ring(part, (0.0, 0.0, 12.46), r_rail, rail_prof, m_iron, major_segs=8, smooth=False)
    _add_beveled_ring(part, (0.0, 0.0, 11.98), r_rail, [(-0.032, -0.032), (0.032, -0.032), (0.032, 0.032), (-0.032, 0.032)], m_iron, major_segs=8, smooth=False)

    # 5. Octagonal Glass Lantern Room + Glowing Amber Fresnel Beacon Lens Core (Z=11.54..13.95m)
    # Lower iron/stone lantern service drum
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 11.52), "rx": 1.66, "ry": 1.66},
            {"pos": (0.0, 0.0, 12.18), "rx": 1.66, "ry": 1.66},
            {"pos": (0.0, 0.0, 12.24), "rx": 1.72, "ry": 1.72},
        ],
        m_iron, segments=8, smooth=False, cap_start=False, cap_end=True,
    )
    # 8 Slender Wrought-Iron Corner Mullions + Top Brass Cornice Ring
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * 1.56, sa * 1.56, 13.06), (0.09, 0.09, 1.68), mat=m_iron, rot=(0.0, 0.0, ang))
    # Translucent octagonal lantern room glazing sleeve
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 12.24), "rx": 1.52, "ry": 1.52},
            {"pos": (0.0, 0.0, 13.86), "rx": 1.52, "ry": 1.52},
        ],
        m_glass, segments=8, smooth=False, cap_start=False, cap_end=False,
    )
    # Sculpted Multi-Tiered Glowing Amber Fresnel Beacon Lens Core (`Mat_Lighthouse_glow`)!
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 12.24), "rx": 0.62, "ry": 0.62},
            {"pos": (0.0, 0.0, 12.48), "rx": 0.88, "ry": 0.88},
            {"pos": (0.0, 0.0, 13.06), "rx": 1.02, "ry": 1.02},
            {"pos": (0.0, 0.0, 13.56), "rx": 0.82, "ry": 0.82},
            {"pos": (0.0, 0.0, 13.78), "rx": 0.48, "ry": 0.48},
        ],
        m_glow, segments=8, smooth=True, cap_start=True, cap_end=True,
    )
    # Brass Fresnel equatorial mounting ring framing the glowing beacon core
    _add_beveled_ring(part, (0.0, 0.0, 13.06), 1.06, [(-0.04, -0.05), (0.04, -0.05), (0.04, 0.05), (-0.04, 0.05)], m_brass, major_segs=8, smooth=False)

    # 6. Gilded Brass Ogee Cupola Dome & Lightning Spire Finial (Z=13.84..16.20m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 13.82), "rx": 1.82, "ry": 1.82},
            {"pos": (0.0, 0.0, 13.98), "rx": 1.86, "ry": 1.86},
            {"pos": (0.0, 0.0, 14.28), "rx": 1.56, "ry": 1.56},
            {"pos": (0.0, 0.0, 14.74), "rx": 0.96, "ry": 0.96},
            {"pos": (0.0, 0.0, 15.12), "rx": 0.34, "ry": 0.34},
            {"pos": (0.0, 0.0, 15.26), "rx": 0.16, "ry": 0.16},
        ],
        m_brass, segments=8, smooth=True, cap_start=True, cap_end=True,
    )
    # Gilded Vent Orb + Tapered Spire Finial reaching Z=16.20m
    part.add_sphere((0.0, 0.0, 15.38), scale=(0.24, 0.24, 0.24), mat=m_brass, u_segs=8, v_rings=4)
    part.add_crystal((0.0, 0.0, 15.54), (0.0, 0.0, 1.0), 0.66, 0.09, m_brass, sides=4)
    # Brass cardinal wind-cross near spire base
    part.add_box((0.0, 0.0, 15.72), (0.82, 0.05, 0.05), mat=m_brass)
    part.add_box((0.0, 0.0, 15.72), (0.05, 0.82, 0.05), mat=m_brass)

    part.to_object()
    return _export_kit("kit_lighthouse.glb", max_tris=1600, required_mats=("Mat_Lighthouse_glow",), out_dir=out_dir)


# =============================================================================
# 2. kit_stone_bridge.glb (<=1,200 tris, Y=0, 16m span x 4.6m wide along Godot Z)
#    Silverleaf Mirror-Spring Stone Arch Bridge
# =============================================================================


def build_kit_stone_bridge(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("SilverleafStoneBridge")

    tex_stone = make_coastal_stone_tex("Tex_BridgeStone", "#B8B2A4", "#5F636B", "#4B8B59", rows=8, cols=6, seed=1520)
    tex_deck = make_bridge_cobble_tex("Tex_BridgeCobble", size=512)
    tex_trim = make_painterly_gradient_tex("Tex_BridgeTrim", "#8E8779", "#C9C0AE", "#ECE4D2", brush_strength=0.10, seed=1523)
    tex_bronze = make_painterly_gradient_tex("Tex_BridgeBronze", "#2A211A", "#5A4530", "#9E7A4A", brush_strength=0.09, seed=1524)
    tex_lantern = make_multistop_gradient_tex("Tex_BridgeLantern", ["#FF8822", "#FFC64B", "#FFF6C8"], brush_strength=0.06, seed=1525)

    m_stone = ml.get("Mat_BridgeStone", image=tex_stone, roughness=0.68, specular=0.30)
    m_deck = ml.get("Mat_BridgeDeck", image=tex_deck, roughness=0.46, specular=0.48)
    m_trim = ml.get("Mat_BridgeTrim", image=tex_trim, roughness=0.64, specular=0.28)
    m_bronze = ml.get("Mat_BridgeBronze", image=tex_bronze, roughness=0.36, metallic=0.80)
    m_lantern = ml.get("Mat_Bridge_lantern", image=tex_lantern, roughness=0.12, emission_image=tex_lantern, emission_strength=2.9)

    # Span along Blender Y in [-8.0, +8.0] (16.0m along Godot Z), Width X in [-2.30, +2.30] (4.60m)
    # Approach roadway meets Y=0 (Blender Z=0.0) cleanly at ends, arches parabolically to Z=+1.64m at center!
    def deck_z(y):
        t = min(1.0, abs(y) / 8.0)
        return 0.02 + 1.62 * (1.0 - t * t)

    def arch_bot_z(y):
        # Clear 11.2m arched water passage (Y in [-5.6, +5.6]); solid stone abutments drop cleanly to Z=-1.20m
        ay = abs(y)
        if ay <= 5.60:
            u = ay / 5.60
            return -0.32 + 1.54 * (1.0 - u * u)  # springs at -0.32m, crown intrados at +1.22m
        return -1.20

    # 1. Continuous Watertight Parabolic Stone Arch Body, Mossy Spandrels & Wet Cobble Deck
    # Duplicate boundary at +-5.60 for crisp vertical abutment step
    y_body = [-8.00, -5.62, -5.58, -4.20, -2.80, -1.40, 0.00, 1.40, 2.80, 4.20, 5.58, 5.62, 8.00]
    _add_extruded_strip_wall(part, y_body, -2.26, 2.26, arch_bot_z, deck_z, m_deck, m_stone, m_stone, u_tile_y=0.22)

    # 2. Carved Stone Parapet Walls & Chamfered Stone Coping Rails along Both Sides (X = +-2.08m)
    y_para = [-8.00, -5.40, -2.70, 0.00, 2.70, 5.40, 8.00]
    for sx in (-1, 1):
        cx = sx * 2.08
        # Main mossy stone parapet wall (Z = deck - 0.06 .. deck + 0.78m)
        _add_extruded_strip_wall(
            part, y_para, cx - 0.18, cx + 0.18,
            lambda y: deck_z(y) - 0.08,
            lambda y: deck_z(y) + 0.76,
            m_trim, m_stone, m_stone, u_tile_y=0.28,
        )
        # Projecting chamfered pale-sandstone coping cap stone (Z = deck + 0.74 .. deck + 0.88m)
        _add_extruded_strip_wall(
            part, y_para, cx - 0.22, cx + 0.22,
            lambda y: deck_z(y) + 0.74,
            lambda y: deck_z(y) + 0.88,
            m_trim, m_trim, m_trim, u_tile_y=0.25,
        )

    # 3. Sculpted Projecting Beveled Stone Voussoirs along BOTH Arch Faces (9 per side + bold Keystone!)
    n_vous = 9
    for i in range(n_vous):
        u = -0.92 + 1.84 * (i / float(n_vous - 1))  # -0.92 .. +0.92 along arch
        vy = u * 5.60
        vz = -0.32 + 1.54 * (1.0 - u * u) + 0.18
        # Exact parabolic slope dz/dy = -2 * 1.54 * u / 5.60
        slope = (-2.0 * 1.54 * u) / 5.60
        pitch_x = math.atan(slope)
        is_key = (i == n_vous // 2)
        h_v = 0.56 if is_key else 0.44
        l_v = 0.84 if is_key else 1.12
        w_v = 0.22 if is_key else 0.16
        for sx in (-1, 1):
            part.add_box(
                (sx * 2.30, vy, vz), (w_v, l_v, h_v),
                mat=m_trim, rot=(pitch_x, 0.0, 0.0),
            )
            if is_key:
                # Subtle bronze river-crest keystone stud on center arch face
                part.add_box((sx * 2.42, 0.0, vz + 0.02), (0.06, 0.26, 0.26), mat=m_bronze, rot=(math.pi * 0.25, 0.0, 0.0))

    # 4. Six Carved Stone Parapet Piers with Recessed Glowing Lanterns (`Mat_Bridge_lantern`)
    #    Positioned at both bridge entrances (Y = +-7.60m) and the graceful central crown (Y = 0.0m)!
    for py in (-7.60, 0.00, 7.60):
        base_z = deck_z(py)
        for sx in (-1, 1):
            px = sx * 2.08
            # Carved stone pedestal pillar rising above parapet (Z = base .. base + 1.12m)
            part.add_box((px, py, base_z + 0.54), (0.52, 0.52, 1.16), mat=m_stone)
            part.add_box((px, py, base_z + 1.16), (0.60, 0.60, 0.14), mat=m_trim)
            # Recessed glowing amber lantern chamber (`Mat_Bridge_lantern`) framed by 4 symmetrical bronze corner piers
            lz = base_z + 1.44
            part.add_box((px, py, lz), (0.30, 0.30, 0.42), mat=m_lantern)
            for dx in (-0.175, 0.175):
                for dy in (-0.175, 0.175):
                    part.add_box((px + dx, py + dy, lz), (0.055, 0.055, 0.46), mat=m_bronze)
            # Tiered carved hipped stone lantern cap roof
            part.add_loft(
                [
                    {"pos": (px, py, base_z + 1.66), "rx": 0.44, "ry": 0.44, "rot": (0.0, 0.0, math.pi * 0.25)},
                    {"pos": (px, py, base_z + 1.96), "rx": 0.05, "ry": 0.05, "rot": (0.0, 0.0, math.pi * 0.25)},
                ],
                m_trim, segments=4, smooth=False, cap_start=True, cap_end=True,
            )

    part.to_object()
    return _export_kit("kit_stone_bridge.glb", max_tris=1200, required_mats=("Mat_Bridge_lantern",), out_dir=out_dir)


# =============================================================================
# 3. kit_sea_arch.glb (<=1,100 tris, Y=0, ~11.8m W x 10.4m H)
#    Dusk-Tide Crimson Sea-Arch Ruin
# =============================================================================


def build_kit_sea_arch(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("DuskTideSeaArch")

    tex_red = make_sea_arch_redstone_tex("Tex_SeaArchRedstone", size=512)
    tex_frieze = make_tidal_wave_frieze_tex("Tex_SeaArchFrieze", size=512)
    tex_bronze = make_painterly_gradient_tex("Tex_SeaArchBronze", "#523218", "#AD7836", "#F2C462", brush_strength=0.10, seed=1535)
    tex_glyph = make_multistop_gradient_tex("Tex_SeaArchGlyph", ["#E07A28", "#FFC24E", "#FFF0B0"], brush_strength=0.08, seed=1536)

    m_red = ml.get("Mat_SeaArchStone", image=tex_red, roughness=0.78, specular=0.20)
    m_frieze = ml.get("Mat_SeaArchFrieze", image=tex_frieze, roughness=0.72, specular=0.24)
    m_bronze = ml.get("Mat_SeaArchBronze", image=tex_bronze, roughness=0.28, metallic=0.86, specular=0.64)
    m_glyph = ml.get("Mat_SeaArch_glyph", image=tex_glyph, roughness=0.16, emission_image=tex_glyph, emission_strength=1.65)

    # 1. Twin Monumental Weathered Stepped Red-Sandstone Piers (X = +-4.15m -> clear arch opening ~6.0m W!)
    spring_z = 4.35
    for s in (-1, 1):
        px = s * 4.15
        # 3-Tier Stepped Battered Sandstone Plinth Base (Z = 0.00 .. 1.35m)
        part.add_box((px, 0.0, 0.24), (3.45, 3.20, 0.48), mat=m_red)
        part.add_box((px, 0.0, 0.68), (2.92, 2.74, 0.44), mat=m_red)
        part.add_box((px, 0.0, 1.12), (2.48, 2.38, 0.46), mat=m_red)
        # Main Pier Shaft (Z = 1.35 .. 4.35m)
        part.add_box((px, 0.0, 2.85), (2.15, 2.15, 3.00), mat=m_red)
        # Carved Tidal-Wave Frieze Capital Band wrapping top of pier (Z = 4.15 .. 4.65m)
        part.add_box((px, 0.0, 4.40), (2.46, 2.46, 0.52), mat=m_frieze)
        part.add_box((px, 0.0, 4.76), (2.68, 2.66, 0.24), mat=m_red)
        # Upper Spandrel Buttress Blocks framing arch haunches (asymmetric ruined top!)
        sp_h = 3.85 if s < 0 else 3.45
        part.add_box((px + s * 0.16, 0.0, 4.85 + sp_h * 0.5), (1.92, 2.04, sp_h), mat=m_red)

        # Gilded Bronze Tide-Glyph Vertical Inlay Panels on Front (+Y) and Back (-Y) of each pier!
        for sy in (-1, 1):
            part.add_box((px, sy * 1.10, 2.78), (0.58, 0.08, 2.35), mat=m_bronze)
            part.add_box((px, sy * 1.14, 2.78), (0.20, 0.06, 2.05), mat=m_glyph)
            part.add_box((px, sy * 1.14, 2.78), (0.48, 0.07, 0.12), mat=m_bronze)

    # 2. Flanking Intact & Broken Fluted Columns (inspired by tideMasonry.ts!)
    #    Inner intact fluted engaged columns at X = +-2.92m supporting arch springers
    for s in (-1, 1):
        cx = s * 2.92
        part.add_loft(
            [
                {"pos": (cx, 0.0, 0.48), "rx": 0.52, "ry": 0.52, "scallop": 0.06, "scallop_freq": 8},
                {"pos": (cx, 0.0, 4.22), "rx": 0.44, "ry": 0.44, "scallop": 0.06, "scallop_freq": 8},
            ],
            m_red, segments=10, smooth=True, cap_start=False, cap_end=False,
        )
        part.add_loft(
            [{"pos": (cx, 0.0, 0.52), "rx": 0.58, "ry": 0.58}, {"pos": (cx, 0.0, 0.72), "rx": 0.54, "ry": 0.54}],
            m_bronze, segments=8, smooth=False, cap_start=False, cap_end=True,
        )
        part.add_loft(
            [{"pos": (cx, 0.0, 4.02), "rx": 0.48, "ry": 0.48}, {"pos": (cx, 0.0, 4.24), "rx": 0.56, "ry": 0.56}],
            m_bronze, segments=8, smooth=False, cap_start=True, cap_end=False,
        )

    #    Outer Broken Weathered Fluted Columns at X = +-5.65m (distinct flanking silhouette + grounded fallen drum!)
    for s, bh, tilt in ((-1, 4.15, 0.24), (1, 5.55, -0.28)):
        bx = s * 5.65
        part.add_box((bx, 0.0, 0.22), (1.18, 1.18, 0.44), mat=m_red)
        part.add_loft(
            [
                {"pos": (bx, 0.0, 0.44), "rx": 0.48, "ry": 0.48, "scallop": 0.06, "scallop_freq": 8},
                {"pos": (bx, 0.0, bh - 0.55), "rx": 0.43, "ry": 0.43, "scallop": 0.06, "scallop_freq": 8},
                {"pos": (bx, 0.0, bh), "rx": 0.38, "ry": 0.40, "rot": (0.14, tilt, 0.0), "scallop": 0.08, "scallop_freq": 5},
            ],
            m_red, segments=8, smooth=True, cap_start=False, cap_end=True,
        )
        part.add_loft(
            [{"pos": (bx, 0.0, 0.52), "rx": 0.52, "ry": 0.52}, {"pos": (bx, 0.0, 0.68), "rx": 0.50, "ry": 0.50}],
            m_bronze, segments=8, smooth=False, cap_start=False, cap_end=True,
        )
    # Fallen weathered fluted column drum resting grounded at Z=0 on front-left side (+Y)
    part.add_loft(
        [
            {"pos": (-6.20, 0.85, 0.36), "rx": 0.36, "ry": 0.36, "rot": (0.0, math.pi * 0.5, 0.42)},
            {"pos": (-5.28, 1.28, 0.36), "rx": 0.34, "ry": 0.34, "rot": (0.0, math.pi * 0.5, 0.42)},
        ],
        m_red, segments=8, smooth=False, cap_start=True, cap_end=True,
    )

    # 3. Monumental Semicircular Red-Sandstone Voussoir Sea-Arch (R = 3.55m, apex Z = 8.45m!)
    arch_r = 3.55
    n_vous = 9
    for i in range(n_vous):
        ang = math.pi * (i + 0.5) / float(n_vous)
        vx = math.cos(ang) * arch_r
        vz = spring_z + math.sin(ang) * arch_r
        is_key = (i == n_vous // 2)
        part.add_box(
            (vx, 0.0, vz),
            (1.36 if is_key else 1.24, 2.38 if is_key else 2.10, 1.18 if is_key else 0.90),
            mat=m_red, rot=(0.0, math.pi * 0.5 - ang, 0.0),
        )
    # Continuous smooth curved gilded-bronze inner arch soffit inlay arc (zero uneven box gaps!)
    inlay_pts = [
        Vector((math.cos(math.pi * k / 10.0) * (arch_r - 0.52), 0.0, spring_z + math.sin(math.pi * k / 10.0) * (arch_r - 0.52)))
        for k in range(11)
    ]
    part.add_curved_strand(inlay_pts, [0.10] * 11, [0.76] * 11, m_bronze, camber=0.0, profile_segs=4)

    # 4. Weathered Stepped Entablature Crown + Carved Tidal-Wave Frieze + Gilded Keystone Emblem (Z = 8.4..10.4m)
    # Main sculpted tidal-wave frieze architrave spanning across the top
    part.add_box((0.0, 0.0, 8.76), (9.80, 2.28, 0.92), mat=m_frieze)
    # Stepped ruined cornice ledges (intentionally broken right corner for dramatic ancient sea-ruin silhouette!)
    part.add_box((-0.65, 0.0, 9.48), (8.90, 2.52, 0.52), mat=m_red)
    part.add_box((-1.55, 0.0, 10.02), (5.20, 2.08, 0.62), mat=m_red)
    part.add_box((2.95, 0.0, 9.88), (2.40, 1.88, 0.42), mat=m_red)
    # Gilded Bronze Circular Tide-Crest Medallion mounted on both sides of the central keystone!
    for sy in (-1, 1):
        part.add_loft(
            [
                {"pos": (0.0, sy * 1.16, 8.05), "rx": 0.62, "ry": 0.62, "rot": (math.pi * 0.5, 0.0, 0.0)},
                {"pos": (0.0, sy * 1.28, 8.05), "rx": 0.52, "ry": 0.52, "rot": (math.pi * 0.5, 0.0, 0.0)},
            ],
            m_bronze, segments=8, smooth=False, cap_start=True, cap_end=True,
        )
        part.add_box((0.0, sy * 1.30, 8.05), (0.38, 0.06, 0.38), mat=m_glyph, rot=(0.0, math.pi * 0.25, 0.0))

    part.to_object()
    return _export_kit("kit_sea_arch.glb", max_tris=1100, out_dir=out_dir)


# =============================================================================
# 4. kit_cloud_bridge.glb (<=950 tris, Y=0, 14m span along Godot Z)
#    Windward Sky-City Cloud Bridge & Windvane Arch
#    Includes separate child mesh `WeathervaneFinial` pivoted at Godot (0, 4.18, 0)
#    so it can spin smoothly in wind!
# =============================================================================


def build_kit_cloud_bridge(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("CloudBridgeMain")
    vane = MeshPart("WeathervaneFinial")

    tex_ivory = make_cloud_ivory_tex("Tex_CloudBridgeIvory", size=512)
    tex_glaze = make_sky_glaze_tile_tex("Tex_SkyGlazeTile", size=256)
    tex_bronze = make_painterly_gradient_tex("Tex_CloudBronze", "#7A4E1A", "#CA9338", "#FFE284", brush_strength=0.08, seed=1544)
    tex_chime = make_multistop_gradient_tex("Tex_CloudChime", ["#1BA8C8", "#5AEBFF", "#FFF8D8"], brush_strength=0.06, seed=1545)

    m_ivory = ml.get("Mat_CloudIvory", image=tex_ivory, roughness=0.58, specular=0.30)
    m_glaze = ml.get("Mat_CloudGlaze", image=tex_glaze, roughness=0.20, specular=0.68, coat=0.55)
    m_bronze = ml.get("Mat_CloudBronze", image=tex_bronze, roughness=0.24, metallic=0.88, specular=0.70)
    m_chime = ml.get("Mat_Cloud_chime", image=tex_chime, roughness=0.10, emission_image=tex_chime, emission_strength=2.3)

    # 14.0m span along Blender Y in [-7.0, +7.0] (Godot Z in [-7.0, +7.0]), outer width 3.80m
    # Walkable deck starts flush at Z=0.0 at ends (Y = +-7.0) with graceful +0.24m sky camber at center!
    def deck_z(y):
        t = min(1.0, abs(y) / 7.0)
        return 0.24 * (1.0 - t * t)

    def rib_bot_z(y):
        t = min(1.0, abs(y) / 7.0)
        # Sculpted underside compression arch dipping to -0.78m at ends & rising to -0.22m at midspan
        return -0.22 - 0.56 * (t * t)

    # 1. Pale Ivory Carved Stone Walkway Slab (X in [-1.56, +1.56])
    y_deck = [-7.0, -3.50, 0.0, 3.50, 7.0]
    _add_extruded_strip_wall(
        part, y_deck, -1.56, 1.56,
        lambda y: deck_z(y) - 0.28,
        deck_z,
        m_ivory, m_ivory, m_ivory, u_tile_y=0.20,
    )

    # 2. Sky-Blue Glazed Ceramic Tile Side Trim Curbs + Sculpted Under-Deck Compression Arch Ribs
    for sx in (-1, 1):
        # Unified sky-blue glazed tile side trim girder with sweeping parabolic compression arch underside!
        _add_extruded_strip_wall(
            part, y_deck, sx * 1.56 if sx > 0 else -1.90, 1.90 if sx > 0 else -1.56,
            rib_bot_z,
            lambda y: deck_z(y) + 0.12,
            m_glaze, m_glaze, m_bronze, u_tile_y=0.35,
        )
        # Slender gilded bronze top side guardrail (open airy sky-city view!)
        rail_pts = [Vector((sx * 1.74, y, deck_z(y) + 0.88)) for y in (-6.65, 0.0, 6.65)]
        part.add_curved_strand(rail_pts, [0.038, 0.038, 0.038], [0.038, 0.038, 0.038], m_bronze, camber=0.0, profile_segs=4)

    # 3. Eight Slender Ivory & Sky-Blue Balustrade Posts (Y = -6.65, -2.6, +2.6, +6.65)
    for py in (-6.65, -2.60, 2.60, 6.65):
        bz = deck_z(py)
        is_end = abs(py) > 5.0
        for sx in (-1, 1):
            px = sx * 1.74
            part.add_box((px, py, bz + 0.56), (0.28, 0.28, 1.06), mat=m_ivory)
            if is_end:
                part.add_box((px, py, bz + 1.16), (0.34, 0.34, 0.16), mat=m_glaze)
                _add_octa_rune(part, (px, py, bz + 1.46), 0.12, 0.12, 0.22, m_chime)
            else:
                part.add_box((px, py, bz + 1.12), (0.34, 0.34, 0.10), mat=m_bronze)

    # 4. Three Slender Bronze Wind-Chime Sky Arches (Central Hero Arch at Y=0, Flanking Portal Arches at Y=+-4.55m)
    arch_specs = [
        (0.00, 4.02, 0.070, (-0.82, 0.0, 0.82)),   # Central soaring windvane arch
        (-4.55, 3.25, 0.052, (-0.68, 0.68)),       # South entry wind-chime arch
        (4.55, 3.25, 0.052, (-0.68, 0.68)),        # North entry wind-chime arch
    ]
    for ay, peak_h, tube_w, chime_xs in arch_specs:
        bz = deck_z(ay)
        arch_pts = []
        n_seg = 9
        for k in range(n_seg):
            ang = math.pi * (k / float(n_seg - 1))  # 0 (+X) -> pi (-X)
            ax = math.cos(ang) * 1.74
            az = bz + 0.95 + math.sin(ang) * (peak_h - 0.95) + (0.22 if abs(ay) < 0.1 else 0.12) * (math.sin(ang) ** 3)
            arch_pts.append(Vector((ax, ay, az)))
        part.add_curved_strand(arch_pts, [tube_w] * n_seg, [tube_w * 1.15] * n_seg, m_bronze, camber=0.0, profile_segs=4)

        # Hanging gilded wind-chime rods & glowing cyan chime crystals suspended under each arch!
        for cx in chime_xs:
            ang = math.acos(max(-0.98, min(0.98, cx / 1.74)))
            top_z = bz + 0.95 + math.sin(ang) * (peak_h - 0.95) + (0.22 if abs(ay) < 0.1 else 0.12) * (math.sin(ang) ** 3)
            drop_len = 0.44 if abs(cx) < 0.1 else 0.34
            part.add_box((cx, ay, top_z - drop_len * 0.5), (0.030, 0.030, drop_len), mat=m_bronze)
            _add_octa_rune(part, (cx, ay, top_z - drop_len - 0.11), 0.070, 0.070, 0.15, m_chime)

    # Central bronze finial pedestal socket atop central arch apex (Z = 4.46m)
    vane_z = deck_z(0.0) + 4.24
    part.add_loft(
        [
            {"pos": (0.0, 0.0, vane_z - 0.24), "rx": 0.22, "ry": 0.22},
            {"pos": (0.0, 0.0, vane_z), "rx": 0.12, "ry": 0.12},
        ],
        m_bronze, segments=6, smooth=False, cap_start=True, cap_end=True,
    )

    # 5. Spinning Brass Weathervane Finial (separate object pivoted at (0, 0, vane_z)!)
    #    Built in local coords around (0,0,0), then placed at (0, 0, vane_z) so Godot rotation.y spins cleanly!
    vane.add_loft(
        [
            {"pos": (0.0, 0.0, 0.00), "rx": 0.06, "ry": 0.06},
            {"pos": (0.0, 0.0, 1.18), "rx": 0.03, "ry": 0.03},
        ],
        m_bronze, segments=4, smooth=False,
    )
    # Ornate brass compass ring + cardinal crossbars
    _add_beveled_ring(
        vane, (0.0, 0.0, 0.42), 0.34,
        [(-0.03, -0.03), (0.03, -0.03), (0.03, 0.03), (-0.03, 0.03)],
        m_bronze, major_segs=8, rot=(math.pi * 0.5, 0.0, 0.0), smooth=False,
    )
    vane.add_box((0.0, 0.0, 0.42), (1.16, 0.04, 0.04), mat=m_bronze)
    vane.add_box((0.0, 0.0, 0.42), (0.04, 1.16, 0.04), mat=m_bronze)
    # Sweeping brass weathervane arrow shaft + faceted arrowhead + split swallowtail glazed pennant fin
    vane.add_box((0.0, 0.0, 0.84), (1.56, 0.045, 0.06), mat=m_bronze, rot=(0.0, 0.0, 0.35))
    _add_octa_rune(vane, (0.86 * math.cos(0.35), 0.86 * math.sin(0.35), 0.84), 0.24, 0.08, 0.14, m_bronze, rot=(0.0, 0.0, 0.35))
    for pz in (0.95, 0.73):
        vane.add_box((-0.66 * math.cos(0.35), -0.66 * math.sin(0.35), pz), (0.58, 0.03, 0.16), mat=m_glaze, rot=(0.0, 0.24 if pz > 0.84 else -0.24, 0.35))
    # Glowing turquoise sky-compass gem crowning the weathervane spindle!
    _add_octa_rune(vane, (0.0, 0.0, 1.32), 0.12, 0.12, 0.22, m_chime)

    part.to_object()
    vane_obj = vane.to_object()
    vane_obj.location = (0.0, 0.0, vane_z)

    return _export_kit("kit_cloud_bridge.glb", max_tris=950, out_dir=out_dir)


# =============================================================================
# 5. kit_tidal_pillar.glb (<=900 tris, Y=0, exact 11.0m height)
#    Tidal Temple (`tide-echo-ruins`) Crown Pillar
# =============================================================================


def build_kit_tidal_pillar(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("TidalCrownPillar")

    tex_stone = make_twilight_sandstone_tex("Tex_TidalTwilightStone", size=512)
    tex_bronze = make_painterly_gradient_tex("Tex_TidalBronze", "#5E3918", "#B88134", "#FFE07E", brush_strength=0.10, seed=1552)
    tex_crystal = make_multistop_gradient_tex(
        "Tex_TidalCrystal",
        ["#5A2BC4", "#A95CFF", "#FF9A3E", "#FFF5BD"],
        brush_strength=0.07, seed=1553,
    )

    m_stone = ml.get("Mat_TidalStone", image=tex_stone, roughness=0.72, specular=0.24)
    m_bronze = ml.get("Mat_TidalBronze", image=tex_bronze, roughness=0.24, metallic=0.88, specular=0.68)
    m_crystal = ml.get("Mat_Tidal_crystal", image=tex_crystal, roughness=0.10, specular=0.85, emission_image=tex_crystal, emission_strength=2.65)

    # 1. Stepped Octagonal Twilight-Sandstone Base (Z = 0.00 .. 1.62m) + Gilded Bronze Collar
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.00), "rx": 1.48, "ry": 1.48},
            {"pos": (0.0, 0.0, 0.46), "rx": 1.44, "ry": 1.44},
            {"pos": (0.0, 0.0, 0.56), "rx": 1.22, "ry": 1.22},
            {"pos": (0.0, 0.0, 1.06), "rx": 1.16, "ry": 1.16},
            {"pos": (0.0, 0.0, 1.18), "rx": 0.98, "ry": 0.98},
            {"pos": (0.0, 0.0, 1.50), "rx": 0.94, "ry": 0.94},
        ],
        m_stone, segments=8, smooth=False, cap_start=True, cap_end=False,
    )
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 1.48), "rx": 1.02, "ry": 1.02},
            {"pos": (0.0, 0.0, 1.68), "rx": 0.98, "ry": 0.98},
        ],
        m_bronze, segments=8, smooth=False, cap_start=False, cap_end=True,
    )

    # 2. Fluted Twilight-Sandstone Column Shaft (Z = 1.64 .. 7.82m, 8 bold architectural flutes!)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 1.64), "rx": 0.88, "ry": 0.88, "scallop": 0.070, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 4.75), "rx": 0.80, "ry": 0.80, "scallop": 0.070, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 7.82), "rx": 0.72, "ry": 0.72, "scallop": 0.070, "scallop_freq": 8},
        ],
        m_stone, segments=16, smooth=True, cap_start=False, cap_end=False,
    )
    # Mid-shaft antique bronze collar band + 4 cardinal glowing rune strips recessed along shaft
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 4.58), "rx": 0.87, "ry": 0.87},
            {"pos": (0.0, 0.0, 4.86), "rx": 0.87, "ry": 0.87},
        ],
        m_bronze, segments=8, smooth=False, cap_start=True, cap_end=True,
    )
    for ci in range(4):
        ang = ci * (math.pi * 0.5)
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * 0.79, sa * 0.79, 3.15), (0.10, 0.14, 2.25), mat=m_crystal, rot=(0.0, 0.0, ang))
        part.add_box((ca * 0.75, sa * 0.75, 6.28), (0.10, 0.14, 2.25), mat=m_crystal, rot=(0.0, 0.0, ang))

    # 3. Carved Gold-Bronze Tide-Crown Capital (Z = 7.78 .. 10.15m)
    # Flared octagonal twilight-sandstone echinus & projecting cornice abacus
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 7.76), "rx": 0.76, "ry": 0.76},
            {"pos": (0.0, 0.0, 8.28), "rx": 1.14, "ry": 1.14},
            {"pos": (0.0, 0.0, 8.66), "rx": 1.24, "ry": 1.24},
            {"pos": (0.0, 0.0, 8.84), "rx": 1.06, "ry": 1.06},
        ],
        m_stone, segments=8, smooth=False, cap_start=True, cap_end=True,
    )
    # Brushed gold-bronze capital neck & crown chalice collar
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 7.66), "rx": 0.86, "ry": 0.86},
            {"pos": (0.0, 0.0, 7.90), "rx": 0.90, "ry": 0.90},
        ],
        m_bronze, segments=8, smooth=False, cap_start=True, cap_end=True,
    )
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 8.78), "rx": 1.10, "ry": 1.10},
            {"pos": (0.0, 0.0, 9.16), "rx": 0.72, "ry": 0.72},
        ],
        m_bronze, segments=8, smooth=False, cap_start=True, cap_end=True,
    )
    # 4 Sweeping Carved Gold-Bronze Tide-Crown Prongs cradling the glowing resonance crystal!
    for ci in range(4):
        ang = ci * (math.pi * 0.5) + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        prong_pts = [
            Vector((ca * 0.84, sa * 0.84, 8.82)),
            Vector((ca * 1.12, sa * 1.12, 9.38)),
            Vector((ca * 0.94, sa * 0.94, 9.94)),
            Vector((ca * 0.58, sa * 0.58, 10.22)),
        ]
        part.add_curved_strand(prong_pts, [0.16, 0.14, 0.10, 0.04], [0.10, 0.09, 0.07, 0.03], m_bronze, camber=0.18, profile_segs=4)

    # Beveled gilded halo collar framing the base of the floating crystal
    _add_beveled_ring(
        part, (0.0, 0.0, 9.52), 0.76,
        [(-0.06, -0.05), (0.06, -0.05), (0.08, 0.0), (0.06, 0.05), (-0.06, 0.05)],
        m_bronze, major_segs=12, smooth=False,
    )

    # 4. Glowing Amber-Violet Resonance Crystal (`Mat_Tidal_crystal`, exact apex at Z = 11.00m!)
    #    Double-terminated faceted hexagonal crystal spire floating smoothly inside the gold tide-crown
    part.add_crystal((0.0, 0.0, 9.76), (0.0, 0.0, 1.0), 1.24, 0.38, m_crystal, sides=6)   # Upper spire -> exact Z=11.00m!
    part.add_crystal((0.0, 0.0, 9.76), (0.0, 0.0, -1.0), 0.58, 0.38, m_crystal, sides=6)  # Lower point -> Z=9.18m!
    # 2 tiny orbiting resonant diamond shards tucked inside crown arms
    for sx in (-1, 1):
        _add_octa_rune(part, (sx * 0.56, 0.0, 10.05), 0.10, 0.10, 0.24, m_crystal, rot=(0.0, sx * 0.25, 0.0))

    part.to_object()
    return _export_kit("kit_tidal_pillar.glb", max_tris=900, required_mats=("Mat_Tidal_crystal",), out_dir=out_dir)


# =============================================================================
# 6. kit_lora_ring.glb (<=850 tris, CENTERED AT Y=0 for clean rotation!)
#    Tidal Temple LoRA Low-Rank Astrolabe Gyro-Ring
# =============================================================================


def build_kit_lora_ring(out_dir=None):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("LoraAstrolabeRing")

    tex_astro = make_astrolabe_bronze_tex("Tex_LoraAstrolabe", size=512)
    tex_gold = make_painterly_gradient_tex("Tex_LoraGold", "#9A6820", "#DFAA42", "#FFF0A0", brush_strength=0.07, seed=1562)
    tex_glow = make_multistop_gradient_tex(
        "Tex_LoraGlow",
        ["#8C4BFF", "#CF8CFF", "#FFB845", "#FFF5BD"],
        brush_strength=0.06, seed=1563,
    )

    m_bronze = ml.get("Mat_LoraBronze", image=tex_astro, roughness=0.26, metallic=0.88, specular=0.68)
    m_gold = ml.get("Mat_LoraGold", image=tex_gold, roughness=0.20, metallic=0.92, specular=0.75)
    m_glow = ml.get("Mat_Lora_glow", image=tex_glow, roughness=0.10, specular=0.85, emission_image=tex_glow, emission_strength=2.9)

    # Centered cleanly at (0, 0, 0)! Clear inner bore radius ~1.84m (3.68m diameter) to orbit the frozen core!
    # 1. Outer Beveled Antique-Bronze Astrolabe Ring (R = 2.55m, 6-sided chamfered flat-top graduation band!)
    outer_prof = [
        (-0.18, -0.10),
        (0.18, -0.10),
        (0.24, 0.00),
        (0.18, 0.10),
        (-0.18, 0.10),
        (-0.24, 0.00),
    ]
    _add_beveled_ring(part, (0.0, 0.0, 0.0), 2.55, outer_prof, m_bronze, major_segs=22, smooth=False, uv_u_repeat=3.0)

    # 2. Inner Concentric Beveled Gyro-Ring (R = 2.02m, slightly canted 7 deg for sculptural 3D astrolabe depth!)
    inner_prof = [
        (-0.11, -0.07),
        (0.11, -0.07),
        (0.15, 0.00),
        (0.11, 0.07),
        (-0.11, 0.07),
        (-0.15, 0.00),
    ]
    _add_beveled_ring(part, (0.0, 0.0, 0.0), 2.02, inner_prof, m_bronze, major_segs=18, rot=(math.radians(14.0), 0.0, 0.0), smooth=False, uv_u_repeat=2.0)

    # 3. Delicate Continuous Glowing Amber-Lavender Low-Rank Energy Conduit Ring inlaid at R = 2.28m!
    glow_prof = [(-0.032, -0.028), (0.032, -0.028), (0.032, 0.028), (-0.032, 0.028)]
    _add_beveled_ring(part, (0.0, 0.0, 0.0), 2.28, glow_prof, m_glow, major_segs=16, smooth=True, uv_u_repeat=1.0)

    # 4. Eight Sculpted Gilded Radial Astrolabe Pointer Struts & Gimbal Tabs bridging Inner & Outer Rings
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        is_cardinal = (i % 2 == 0)
        # Radial connecting bridge strut
        part.add_box(
            (ca * 2.28, sa * 2.28, 0.0),
            (0.46, 0.12 if is_cardinal else 0.08, 0.11 if is_cardinal else 0.08),
            mat=m_gold, rot=(0.0, 0.0, ang),
        )
        if is_cardinal:
            # Cardinal outer spear-pointer crown bracket extending cleanly beyond R=2.55m
            part.add_box(
                (ca * 2.86, sa * 2.86, 0.0), (0.28, 0.18, 0.14),
                mat=m_gold, rot=(0.0, 0.0, ang),
            )
            # Floating golden-amber cardinal diamond rune node (`Mat_Lora_glow`)!
            _add_octa_rune(part, (ca * 3.16, sa * 3.16, 0.0), 0.14, 0.14, 0.24, m_glow, rot=(0.0, 0.0, ang))
        else:
            # Intercardinal hovering lavender-amber rune prism slightly offset vertically for gyro dynamics!
            z_off = 0.26 if (i % 4 == 1) else -0.26
            _add_octa_rune(part, (ca * 2.55, sa * 2.55, z_off), 0.12, 0.12, 0.19, m_glow, rot=(0.0, 0.0, ang))

    part.to_object()
    return _export_kit("kit_lora_ring.glb", max_tris=850, required_mats=("Mat_Lora_glow",), out_dir=out_dir)


# =============================================================================
# Cycles CPU Studio Contact Sheet Renderer (6 High-Res Framed Tiles -> 1920x1280)
# =============================================================================


# Tiny clean 5x7 uppercase/digit/symbol bitmap font for crisp contact sheet titles
_FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
    "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def _draw_text_top_down(img_rgb, x0, y0, text, color=(1.0, 0.96, 0.86), scale=2):
    """Draws crisp bitmap label onto top-down (H, W, 3) float32 image."""
    h, w, _ = img_rgb.shape
    cx = x0
    for ch in text.upper():
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        for ry, row_str in enumerate(glyph):
            for rx, bit in enumerate(row_str):
                if bit == "1":
                    py0 = y0 + ry * scale
                    px0 = cx + rx * scale
                    py1 = min(h, py0 + scale)
                    px1 = min(w, px0 + scale)
                    if py0 >= 0 and px0 >= 0 and py0 < h and px0 < w:
                        img_rgb[py0:py1, px0:px1] = color
        cx += 6 * scale


def _render_single_kit_tile(glb_path, tile_size=640, azim_deg=38.0, elev_deg=22.0, sky_hex="#303D56", floor_hex="#5A5550", floor_offset_z=None, tmp_png=None):
    """Imports a GLB into a clean Cycles CPU studio, auto-frames it, and returns top-down (H,W,3) float32."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # Compute world-space bounding box of imported kit
    bmin = Vector((1e9, 1e9, 1e9))
    bmax = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            bmin.x = min(bmin.x, wc.x)
            bmin.y = min(bmin.y, wc.y)
            bmin.z = min(bmin.z, wc.z)
            bmax.x = max(bmax.x, wc.x)
            bmax.y = max(bmax.y, wc.y)
            bmax.z = max(bmax.z, wc.z)

    center = (bmin + bmax) * 0.5
    ext = (bmax - bmin) * 0.5
    radius = max(0.5, ext.length)

    # Studio circular ground plinth placed neatly under min_z (or custom floor_offset_z)
    fz = floor_offset_z if floor_offset_z is not None else bmin.z - 0.01
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius * 2.8, depth=0.12, location=(center.x, center.y, fz - 0.06))
    floor_obj = bpy.context.active_object
    ml = MaterialLib()
    floor_mat = ml.get("StudioFloor", floor_hex, roughness=0.84, specular=0.18)
    floor_obj.data.materials.append(floor_mat)

    # Painterly 3-point sunlight studio rig (warm sun key + cool sky fill + subtle amber rim!)
    def _add_sun(name, energy, color, rot_deg):
        ldata = bpy.data.lights.new(name=name, type="SUN")
        ldata.energy = energy
        ldata.color = color
        ldata.angle = math.radians(4.5)
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        bpy.context.collection.objects.link(lobj)

    _add_sun("KeySun", 3.8, (1.0, 0.91, 0.78), (48.0, 10.0, 142.0))
    _add_sun("FillSky", 1.20, (0.68, 0.84, 1.0), (54.0, -16.0, -38.0))
    _add_sun("RimSun", 1.55, (1.0, 0.82, 0.56), (26.0, 0.0, 8.0))

    # Rich neutral-twilight studio sky world so both pale stone & emissive crystals read cleanly!
    world = bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        sr, sg, sb = hex_rgb(sky_hex)
        bg.inputs[0].default_value = (mesh_core.srgb_to_linear(sr), mesh_core.srgb_to_linear(sg), mesh_core.srgb_to_linear(sb), 1.0)
        bg.inputs[1].default_value = 0.85

    # Auto-framed perspective studio camera
    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 42.0
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    az = math.radians(azim_deg)
    el = math.radians(elev_deg)
    # Fit tall vertical pillars/lighthouses cleanly below the top 54px title bar with generous headroom!
    fit_r = max(radius, ext.z * 1.18)
    dist = fit_r * 2.85
    # Front face of kits is Blender +Y (Godot -Z), so place studio camera on +Y front hemisphere!
    cam_pos = center + Vector((
        dist * math.cos(el) * math.sin(az),
        dist * math.cos(el) * math.cos(az),
        dist * math.sin(el),
    ))
    look_target = center + Vector((0.0, 0.0, ext.z * 0.08))
    cam_obj.location = cam_pos
    look_dir = (look_target - cam_pos).normalized()
    cam_obj.rotation_euler = look_dir.to_track_quat("-Z", "Y").to_euler()

    # Cycles CPU (0 GPU contention while Godot QA runs on RTX 3060!) + denoiser
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 28
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4
    sc.render.resolution_x = tile_size
    sc.render.resolution_y = tile_size
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Punchy"
    except Exception:
        pass
    sc.render.filepath = tmp_png
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(tmp_png)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(tile_size, tile_size, 4)[:, :, :3]
    bpy.data.images.remove(img)
    # Blender image pixels are bottom-up; flip to top-down for compositing
    return np.flipud(px)


def render_contact_sheet(results, sheet_path):
    """Renders all 6 GLBs via Cycles CPU and composites a labeled 1920x1280 3x2 contact sheet."""
    tile_sz = 640
    cols, rows = 3, 2
    sheet = np.zeros((rows * tile_sz, cols * tile_sz, 3), dtype=np.float32)

    # Custom studio camera angles & tailored floor palettes per landmark (camera on +Y front hemisphere!)
    view_cfg = {
        "kit_lighthouse.glb":   (30.0, 12.0, "#384E6E", "#6B675E", -0.02),
        "kit_stone_bridge.glb": (52.0, 18.0, "#385266", "#316A7D", -1.25),
        "kit_sea_arch.glb":     (26.0, 13.0, "#3E334D", "#6C564A", -0.02),
        "kit_cloud_bridge.glb": (50.0, 16.0, "#3E5F8A", "#7D95B5", -1.20),
        "kit_tidal_pillar.glb": (34.0, 11.0, "#24243D", "#4D4858", -0.02),
        "kit_lora_ring.glb":    (30.0, 30.0, "#1E1F36", "#393548", -1.40),
    }

    os.makedirs(os.path.dirname(os.path.abspath(sheet_path)), exist_ok=True)
    tmp_png = os.path.join(os.path.dirname(os.path.abspath(sheet_path)), "_tmp_tile.png")

    for idx, info in enumerate(results[:6]):
        fname = info["file"]
        az, el, sky_h, flr_h, fz = view_cfg.get(fname, (36.0, 20.0, "#344258", "#585450", None))
        tile = _render_single_kit_tile(
            info["path"], tile_size=tile_sz, azim_deg=az, elev_deg=el,
            sky_hex=sky_h, floor_hex=flr_h, floor_offset_z=fz, tmp_png=tmp_png,
        )
        # Subtle dark header bar + crisp bitmap info caption
        tile[0:54, :, :] = tile[0:54, :, :] * 0.25 + np.array([0.07, 0.08, 0.12], dtype=np.float32) * 0.75
        tile[54:56, :, :] = np.array([0.85, 0.68, 0.34], dtype=np.float32)
        label1 = f"{idx + 1}. {fname.replace('.glb', '')}"
        sz = info["godot_bounds"]["size"]
        label2 = f"{info['tris']}/{info['max_tris']} TRIS | {sz[0]:.1f}X{sz[1]:.1f}X{sz[2]:.1f}M"
        _draw_text_top_down(tile, 14, 10, label1, color=(1.0, 0.94, 0.78), scale=2)
        _draw_text_top_down(tile, 14, 32, label2, color=(0.72, 0.90, 1.0), scale=2)

        # Thin border separator
        tile[:, 0:2, :] = 0.16
        tile[:, -2:, :] = 0.16
        tile[-2:, :, :] = 0.16

        r = idx // cols
        c = idx % cols
        sheet[r * tile_sz : (r + 1) * tile_sz, c * tile_sz : (c + 1) * tile_sz] = tile

    if os.path.exists(tmp_png):
        try:
            os.remove(tmp_png)
        except OSError:
            pass

    # Save final composite contact sheet via Blender image API (flip back to bottom-up for Blender pixels)
    h, w, _ = sheet.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(np.flipud(sheet), 0.0, 1.0)
    out_img = bpy.data.images.new(name="Phase5BLandmarksSheet", width=w, height=h, alpha=False, float_buffer=False)
    out_img.colorspace_settings.name = "sRGB"
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = sheet_path
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    print(f"[SHEET] Rendered 1920x1280 Cycles CPU contact sheet -> {sheet_path}")


PHASE5B_BUILDERS = [
    ("kit_lighthouse", build_kit_lighthouse),
    ("kit_stone_bridge", build_kit_stone_bridge),
    ("kit_sea_arch", build_kit_sea_arch),
    ("kit_cloud_bridge", build_kit_cloud_bridge),
    ("kit_tidal_pillar", build_kit_tidal_pillar),
    ("kit_lora_ring", build_kit_lora_ring),
]


def main():
    argv = sys.argv
    out_dir = None
    sheet_path = None
    manifest_path = None
    only_filter = None

    if "--" in argv:
        extra = argv[argv.index("--") + 1 :]
        if "--out-dir" in extra:
            out_dir = extra[extra.index("--out-dir") + 1]
        if "--sheet" in extra:
            sheet_path = extra[extra.index("--sheet") + 1]
        if "--manifest" in extra:
            manifest_path = extra[extra.index("--manifest") + 1]
        if "--only" in extra:
            only_filter = set(extra[extra.index("--only") + 1].split(","))

    target_dir = os.path.abspath(out_dir) if out_dir else mesh_core.OUTPUT_DIR
    print("=" * 98)
    print(f"Qinglan Chronicles Phase 5B Landmark Kits Builder | Blender {bpy.app.version_string}")
    print(f"Export Target: {target_dir}")
    print("=" * 98)

    results = []
    for name, fn in PHASE5B_BUILDERS:
        if only_filter and name not in only_filter:
            continue
        info = fn(out_dir=target_dir)
        results.append(info)
        gb = info["godot_bounds"]
        print(
            f"[OK] {info['file']:<22} | {info['tris']:>4}/{info['max_tris']:<4} tris | "
            f"{info['mats']} mats | {info['textures']} tex | {info['size_kb']:>6.1f} KB | "
            f"Godot Y=[{gb['min'][1]:.2f}..{gb['max'][1]:.2f}] size={gb['size']}"
        )
        print(f"     Materials: {', '.join(info['mat_names'])}")

    if manifest_path:
        os.makedirs(os.path.dirname(os.path.abspath(manifest_path)), exist_ok=True)
        with open(manifest_path, "w", encoding="utf-8") as mf:
            json.dump(results, mf, indent=2, ensure_ascii=False)

    if sheet_path and len(results) > 0:
        render_contact_sheet(results, sheet_path)

    print("=" * 98)
    print(f"Phase 5B Build Complete: {len(results)} GLB kits verified with 0 errors.")
    print("=" * 98)


if __name__ == "__main__":
    main()
