"""
Phase 3 Sanctuary Core Architectural Kits (3 brand-new GLBs for sanctuary landmarks):
  - kit_brazier.glb     (<=600 tris, ~1.55m tall: carved sandstone pedestal + bronze drop-ring bowl + swirling layered flame tongues; material name includes 'flame')
  - kit_gothic_arch.glb (<=1,100 tris, ~7.5m tall, ~5.2m clear span: fluted stone columns + pointed Gothic lancet arch + inlaid cyan/gold trim)
  - kit_sun_gate.glb    (<=1,200 tris, ~6.5m tall, ~4.6m clear span: sandstone guardian arch + iconic 9-ray golden/turquoise sunburst fan crest)
"""

import math
from mathutils import Vector
from .mesh_core import clear_scene, MaterialLib, MeshPart, export_glb
from .painterly_textures import (
    make_castle_trim_sheet,
    CASTLE_TRIM_UV,
    make_painterly_gradient_tex,
    make_flame_card_alpha_tex,
)


# =============================================================================
# 1. kit_brazier.glb (<=600 tris, ~1.72m tall, grounded Y=0)
#    Phase 4 1:1 parity with cavern-bridge-1080p.png:
#      - Carved sandstone square plinth with front/back diamond-in-circle rune relief!
#      - Shallower wide fluted antique-bronze bowl + lugged side drop-ring handles + glowing ember bed!
#      - 4 ultra-graceful crossed subdivided flame-ribbon cards (Mat_Brazier_flame, zero chunky tubes!)
#        mapped with exact UV (u=0..1, v=0..1 bottom->top) for painterly_flame.gdshader / brazierFire!
# =============================================================================


def _add_crossed_flame_card(part, z_base, height, width, angle_z, mat, rows=4, curve_amp=0.03):
    """Adds a gently arched subdivided vertical flame card with exact UV (u=0..1, v=0..1 bottom->top)."""
    ca, sa = math.cos(angle_z), math.sin(angle_z)
    rx = Vector((ca, sa, 0.0))
    n = Vector((-sa, ca, 0.0))
    ring_v = []
    all_v = []
    for r in range(rows + 1):
        v = r / float(rows)
        z = z_base + v * height
        hw = width * 0.5 * (1.0 - 0.18 * (v * v))
        bow = math.sin(v * math.pi) * curve_amp
        vl = part.bm.verts.new(Vector((0.0, 0.0, z)) - rx * hw + n * bow)
        vr = part.bm.verts.new(Vector((0.0, 0.0, z)) + rx * hw + n * bow)
        ring_v.append((vl, vr))
        all_v.extend([vl, vr])
    faces = []
    for r in range(rows):
        # glTF flips Blender V -> Godot UV.y = 1.0 - v_blender.
        # Setting v_blender = 1.0 at bottom -> 0.0 at top gives Godot UV.y = 0.0 (base) -> 1.0 (tip)
        # matching painterly_flame.gdshader's default flip_uv_y=false!
        v0 = 1.0 - (r / float(rows))
        v1 = 1.0 - ((r + 1) / float(rows))
        a0, b0 = ring_v[r]
        a1, b1 = ring_v[r + 1]
        f = part.bm.faces.new((a0, b0, b1, a1))
        for lp, uv in zip(f.loops, [(0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1)]):
            lp[part.uv_layer].uv = uv
        faces.append(f)
    part._register_verts(all_v, None)
    part._set_faces_mat(faces, mat, smooth=True)


def build_kit_brazier():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("SanctuaryBrazier")

    tex_stone = make_painterly_gradient_tex("Tex_BrazierStone", "#6B5E52", "#A8937E", "#D9C3A8", brush_strength=0.11, seed=801)
    tex_bronze = make_painterly_gradient_tex("Tex_BrazierBronze", "#3F2616", "#8A562C", "#D69A52", brush_strength=0.10, seed=802)
    tex_ember = make_painterly_gradient_tex("Tex_BrazierEmber", "#3A160B", "#B83A0E", "#FFAE33", brush_strength=0.14, seed=804)
    tex_flame = make_flame_card_alpha_tex("Tex_BrazierFlameCard", size=256)

    m_stone = ml.get("Mat_BrazierStone", image=tex_stone, roughness=0.78, specular=0.20)
    m_bronze = ml.get("Mat_BrazierBronze", image=tex_bronze, roughness=0.34, metallic=0.74, specular=0.58)
    m_ember = ml.get("Mat_BrazierEmber", image=tex_ember, roughness=0.65, emission_image=tex_ember, emission_strength=1.4)
    # Material name explicitly contains 'flame' so SanctuaryCavern/SanctuaryManager seamlessly bind painterly_flame.gdshader!
    m_flame = ml.get(
        "Mat_Brazier_flame",
        image=tex_flame,
        roughness=0.18,
        emission_image=tex_flame,
        emission_strength=2.4,
        alpha_cutoff=0.20,
        double_sided=True,
    )

    # 1. Stepped carved warm-sandstone square pedestal grounded cleanly at Z=0..0.96m
    part.add_box((0.0, 0.0, 0.10), (0.88, 0.88, 0.20), mat=m_stone)
    part.add_box((0.0, 0.0, 0.50), (0.68, 0.68, 0.64), mat=m_stone)
    part.add_box((0.0, 0.0, 0.88), (0.86, 0.86, 0.14), mat=m_stone)
    # Front & Back carved diamond-in-frame geometric relief emblem (matching cavern-bridge-1080p.png!)
    for sy in (-1, 1):
        part.add_box((0.0, sy * 0.348, 0.50), (0.34, 0.025, 0.34), mat=m_stone, rot=(0.0, math.pi * 0.25, 0.0))
        part.add_box((0.0, sy * 0.358, 0.50), (0.18, 0.025, 0.18), mat=m_bronze, rot=(0.0, math.pi * 0.25, 0.0))

    # 2. Shallower, wide fluted antique-bronze bowl (Z=0.95..1.25m, wide 0.51m flared lip) + ember bed!
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.94), "rx": 0.24, "ry": 0.24},
            {"pos": (0.0, 0.0, 1.00), "rx": 0.31, "ry": 0.31},
            {"pos": (0.0, 0.0, 1.11), "rx": 0.45, "ry": 0.45, "scallop": 0.028, "scallop_freq": 12},
            {"pos": (0.0, 0.0, 1.21), "rx": 0.51, "ry": 0.51},
            {"pos": (0.0, 0.0, 1.24), "rx": 0.48, "ry": 0.48},
            {"pos": (0.0, 0.0, 1.16), "rx": 0.38, "ry": 0.38},
        ],
        m_bronze, segments=12, smooth=True,
    )
    # Glowing dark-amber charcoal ember bed nested inside the wide bronze bowl
    part.add_sphere((0.0, 0.0, 1.15), scale=(0.35, 0.35, 0.09), mat=m_ember, u_segs=8, v_rings=4)

    # Twin forged antique-bronze lug mounts + drop-ring side handles (X = +-0.50m)
    for s in (-1, 1):
        part.add_box((s * 0.47, 0.0, 1.14), (0.08, 0.10, 0.07), mat=m_bronze)
        part.add_torus((s * 0.51, 0.0, 1.06), 0.102, 0.022, (0.0, math.pi * 0.5, 0.0), m_bronze, major_segs=10, minor_segs=5)

    # 3. Four delicate crossed arched flame-ribbon cards (only 32 tris total! Zero hard solid flame cones!)
    for idx, ang_deg in enumerate((0.0, 45.0, 90.0, 135.0)):
        h_card = 0.62 if (idx % 2 == 0) else 0.52
        w_card = 0.56 if (idx % 2 == 0) else 0.48
        _add_crossed_flame_card(part, 1.15, h_card, w_card, math.radians(ang_deg), m_flame, rows=4, curve_amp=0.028 if idx % 2 == 0 else -0.024)

    part.to_object()
    return export_glb("kit_brazier.glb", animated=False)


# =============================================================================
# 2. kit_gothic_arch.glb (<=1,100 tris, ~7.5m tall, ~5.2m clear span, Y=0)
#    Matches cavern-bridge-1080p.png & mirror-bank-1080p.png pointed stone arch!
# =============================================================================


def build_kit_gothic_arch():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("GothicArch")

    tex_stone = make_castle_trim_sheet("Tex_GothicStone", size=512)
    m_stone = ml.get("Mat_GothicStone", image=tex_stone, roughness=0.74, specular=0.22)
    m_gold = ml.get("Mat_GothicGold", "#F5C656", roughness=0.24, metallic=0.86)
    m_glow = ml.get("Mat_GothicCyanGlow", "#3CF0FF", roughness=0.12, emission_hex="#35E8FF", emission_strength=2.1)
    U = CASTLE_TRIM_UV

    # Twin fluted stone columns at X = +-3.05m -> clear inner opening width = 5.20m!
    col_x = 3.05
    spring_z = 3.85
    for s in (-1, 1):
        px = s * col_x
        # Stepped pedestal base (Z=0..0.75m)
        part.add_box((px, 0.0, 0.18), (1.18, 1.18, 0.36), mat=m_stone, uv_rect=U["dark_stone"])
        part.add_box((px, 0.0, 0.56), (0.98, 0.98, 0.42), mat=m_stone, uv_rect=U["limestone"])
        # Fluted vertical column shaft (Z=0.74..3.58m)
        part.add_loft(
            [
                {"pos": (px, 0.0, 0.74), "rx": 0.44, "ry": 0.44, "scallop": 0.04, "scallop_freq": 8},
                {"pos": (px, 0.0, 3.58), "rx": 0.42, "ry": 0.42, "scallop": 0.04, "scallop_freq": 8},
            ],
            m_stone, segments=10, smooth=True, uv_rect=U["arch_trim"],
        )
        # Carved stepped capital (Z=3.55..3.92m) + gold collar
        part.add_box((px, 0.0, 3.74), (1.06, 1.06, 0.32), mat=m_stone, uv_rect=U["limestone"])
        part.add_box((px, 0.0, 3.56), (0.94, 0.94, 0.10), mat=m_gold)
        # Hanging glowing turquoise crystal pendant under inner capital edge (cavern-bridge-1080p.png!)
        part.add_crystal((s * 2.48, 0.0, 3.30), (0.0, 0.0, -1.0), 0.34, 0.11, m_glow, sides=4)
        part.add_crystal((s * 2.48, 0.0, 3.30), (0.0, 0.0, 1.0), 0.22, 0.11, m_glow, sides=4)

    # Graceful Pointed Gothic Lancet Arch rising from Z=3.85m to sharp lancet apex Z=7.48m!
    # Built with crisp solid radial stone voussoir blocks + inlaid gold & glowing cyan continuous arc ribs!
    n_blocks = 8
    for s in (-1, 1):
        ox = -s * 0.65
        R = col_x + 0.65  # 3.70m -> apex z = 3.85 + sqrt(3.7^2 - 0.65^2) = 7.49m!
        ang_start = 0.0 if s > 0 else math.pi
        ang_apex = math.acos(0.65 / R) if s > 0 else (math.pi - math.acos(0.65 / R))

        # Solid radial stone arch blocks (thick 0.76m wide x 0.84m deep x 0.68m tall!)
        for i in range(n_blocks):
            u = (i + 0.5) / float(n_blocks)
            ang = ang_start * (1.0 - u) + ang_apex * u
            vx = ox + math.cos(ang) * R
            vz = spring_z + math.sin(ang) * R
            part.add_box(
                (vx, 0.0, vz), (0.94, 0.84, 0.74), mat=m_stone,
                rot=(0.0, math.pi * 0.5 - ang, 0.0),
                uv_rect=U["limestone"] if i % 2 == 0 else U["arch_trim"],
            )

        # Continuous outer gilded gold moulding & inner glowing turquoise-cyan soffit trim!
        gold_pts, glow_pts = [], []
        for i in range(n_blocks + 1):
            u = i / float(n_blocks)
            ang = ang_start * (1.0 - u) + ang_apex * u
            ca, sa = math.cos(ang), math.sin(ang)
            gold_pts.append(Vector((ox + ca * (R + 0.40), 0.0, spring_z + sa * (R + 0.40))))
            glow_pts.append(Vector((ox + ca * (R - 0.39), 0.0, spring_z + sa * (R - 0.39))))
        part.add_curved_strand(gold_pts, [0.075] * len(gold_pts), [0.44] * len(gold_pts), m_gold, camber=0.0, profile_segs=4)
        part.add_curved_strand(glow_pts, [0.060] * len(glow_pts), [0.30] * len(glow_pts), m_glow, camber=0.0, profile_segs=4)

    # Crown Gothic gilded keystone finial at lancet apex (Z=7.55m)
    part.add_box((0.0, 0.0, 7.42), (0.58, 0.92, 0.68), mat=m_gold)
    part.add_crystal((0.0, 0.0, 7.62), (0.0, 0.0, 1.0), 0.48, 0.18, m_gold, sides=4)

    part.to_object()
    return export_glb("kit_gothic_arch.glb", animated=False)


# =============================================================================
# 3. kit_sun_gate.glb (<=1,200 tris, ~6.6m tall, ~4.6m clear span, Y=0)
#    Phase 4 1:1 parity with grotto-bank-1080p.png:
#      - Carved sandstone pilasters with stepped plinths, vertical recessed ribs & beveled capitals!
#      - Double-stepped semicircular stone arch ring + recessed gilded trim arcs!
#      - Carved golden solar halo ring + inner cyan inlay + 9 razor-sharp faceted alternating gold/turquoise diamond blades!
# =============================================================================


def build_kit_sun_gate():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("SunGuardianGate")

    tex_stone = make_castle_trim_sheet("Tex_SunGateStone", size=512)
    m_stone = ml.get("Mat_SunGateStone", image=tex_stone, roughness=0.74, specular=0.22)
    m_gold = ml.get("Mat_SunGateGold", "#F5C249", roughness=0.22, metallic=0.88)
    m_cyan = ml.get("Mat_SunGateCyan", "#38EFFF", roughness=0.12, emission_hex="#33E8FF", emission_strength=2.3)
    U = CASTLE_TRIM_UV

    # Twin carved sandstone pilasters at X = +-2.72m -> clear inner span = 4.64m!
    col_x = 2.72
    spring_z = 3.55
    for s in (-1, 1):
        px = s * col_x
        # Stepped double plinth base
        part.add_box((px, 0.0, 0.16), (1.22, 1.22, 0.32), mat=m_stone, uv_rect=U["dark_stone"])
        part.add_box((px, 0.0, 0.44), (1.02, 1.02, 0.26), mat=m_stone, uv_rect=U["arch_trim"])
        # Carved pilaster shaft + subtle recessed front/back rib panel
        part.add_box((px, 0.0, 1.94), (0.80, 0.80, 2.76), mat=m_stone, uv_rect=U["limestone"])
        part.add_box((px, 0.0, 1.94), (0.44, 0.86, 2.40), mat=m_stone, uv_rect=U["arch_trim"])
        # Gilded neck collar + stepped carved capital
        part.add_box((px, 0.0, 3.30), (0.94, 0.94, 0.10), mat=m_gold)
        part.add_box((px, 0.0, 3.49), (1.08, 1.08, 0.28), mat=m_stone, uv_rect=U["limestone"])

    # Semicircular carved sandstone arch spanning X = -2.72..+2.72m, rising to Z = 6.58m!
    arch_r = col_x
    n_vous = 9
    for i in range(n_vous):
        ang = math.pi * (i + 0.5) / n_vous
        vx = math.cos(ang) * arch_r
        vz = spring_z + math.sin(ang) * arch_r
        # Main carved sandstone voussoir + recessed stepped inner molding
        part.add_box(
            (vx, 0.0, vz), (0.98, 0.80, 0.58), mat=m_stone,
            rot=(0.0, math.pi * 0.5 - ang, 0.0),
            uv_rect=U["limestone"] if i % 2 == 0 else U["arch_trim"],
        )
        part.add_box(
            (math.cos(ang) * (arch_r - 0.30), 0.0, spring_z + math.sin(ang) * (arch_r - 0.30)),
            (0.90, 0.54, 0.14), mat=m_stone,
            rot=(0.0, math.pi * 0.5 - ang, 0.0),
            uv_rect=U["dark_stone"],
        )
    # Continuous outer & inner gilded arch moulding arcs
    for r_rim, tr in ((arch_r + 0.32, 0.070), (arch_r - 0.38, 0.055)):
        pts = []
        for i in range(9):
            ang = math.pi * (i / 8.0)
            pts.append(Vector((math.cos(ang) * r_rim, 0.0, spring_z + math.sin(ang) * r_rim)))
        part.add_curved_strand(pts, [tr] * len(pts), [tr * 2.2] * len(pts), m_gold, camber=0.0, profile_segs=4)

    # Signature Sunburst Guardian Crown Fan nested in upper arch (grotto-bank-1080p.png!)
    sun_cz = 3.86
    # Double-stepped carved golden solar halo ring + inner glowing turquoise inlay ring
    part.add_torus((0.0, 0.0, sun_cz), 0.72, 0.11, (math.pi * 0.5, 0.0, 0.0), m_gold, major_segs=14, minor_segs=5)
    part.add_torus((0.0, 0.0, sun_cz), 0.58, 0.05, (math.pi * 0.5, 0.0, 0.0), m_cyan, major_segs=12, minor_segs=4)
    # 9 Razor-sharp faceted alternating turquoise-cyan & golden 4-sided diamond blades fanning upward!
    n_rays = 9
    for ri in range(n_rays):
        frac = (ri / float(n_rays - 1)) * 2.0 - 1.0  # -1..+1
        ang = frac * math.radians(78.0)
        dx = math.sin(ang)
        dz = math.cos(ang)
        is_cyan = (ri % 2 == 0)
        r_len = 1.62 - abs(frac) * 0.30 if is_cyan else 1.24 - abs(frac) * 0.22
        r_rad = 0.175 if is_cyan else 0.125
        # Faceted double-pyramid diamond blade emerging cleanly from the golden solar ring
        mid_pt = Vector((dx * (0.76 + r_len * 0.22), 0.0, sun_cz + dz * (0.76 + r_len * 0.22)))
        mat_ray = m_cyan if is_cyan else m_gold
        part.add_crystal(mid_pt, (dx, 0.0, dz), r_len * 0.78, r_rad, mat_ray, sides=4)
        part.add_crystal(mid_pt, (-dx, 0.0, -dz), r_len * 0.24, r_rad, mat_ray, sides=4)

    part.to_object()
    return export_glb("kit_sun_gate.glb", animated=False)
