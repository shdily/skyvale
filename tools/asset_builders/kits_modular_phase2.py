"""
Phase 2 New Modular Architectural, Interior & Sanctuary Kits (5 new GLBs):
  - kit_castle_arch.glb        (grand limestone storybook castle archway with banners & sconces)
  - kit_castle_tower.glb       (14.5m conical-spire storybook castle turret with corbels & dormer)
  - kit_interior_furniture.glb (4 named interior meshes: Bookshelf, ScholarDesk, StoneHearth, TapestryRug)
  - kit_crystal_cluster.glb    (bioluminescent turquoise Dawn Cavern crystal cluster on cavern rock)
  - kit_sanctuary_gate.glb     (ancient rune-stone sanctuary portal ring with golden astrolabe & crystal)
"""

import math
from mathutils import Vector, Euler
from .mesh_core import clear_scene, MaterialLib, MeshPart, export_glb
from .painterly_textures import (
    make_castle_trim_sheet,
    CASTLE_TRIM_UV,
    make_interior_trim_sheet,
    INTERIOR_TRIM_UV,
    make_painterly_gradient_tex,
    make_pier_wood_tex,
    PIER_UV,
)


# =============================================================================
# 1. kit_castle_arch.glb (~7.6m W x 7.2m H storybook castle archway, 2 mats)
# =============================================================================


def build_kit_castle_arch():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("CastleArch")

    tex = make_castle_trim_sheet("Tex_CastleArchTrim", size=512)
    m_trim = ml.get("Mat_CastleTrim", image=tex, roughness=0.76, specular=0.22)
    m_glow = ml.get("Mat_CastleLanternGlow", "#FFD066", roughness=0.14, emission_hex="#FFB838", emission_strength=2.8)
    U = CASTLE_TRIM_UV

    # Left & Right heavy stepped stone piers (opening clear width = 4.2m, clear height = 5.0m!)
    for s in (-1, 1):
        px = s * 2.95
        part.add_box((px, 0.0, 0.45), (1.85, 2.20, 0.90), mat=m_trim, bevel=0.06, uv_rect=U["dark_stone"])
        part.add_box((px, 0.0, 2.75), (1.55, 1.90, 3.70), mat=m_trim, bevel=0.04, uv_rect=U["limestone"])
        part.add_box((px, 0.0, 4.78), (1.80, 2.15, 0.38), mat=m_trim, bevel=0.04, uv_rect=U["arch_trim"])
        # Heraldic crimson banners draped cleanly on front (+Y) & back (-Y) faces!
        for sy in (-1.02, 1.02):
            part.add_box((px, sy, 3.05), (0.86, 0.08, 2.35), mat=m_trim, uv_rect=U["banner_crimson"])
            part.add_box((px, sy, 4.26), (1.02, 0.12, 0.10), mat=m_trim, uv_rect=U["gold_crest"])
        # Glowing wall sconce lantern on inner front edge
        part.add_box((s * 2.12, 0.96, 3.30), (0.30, 0.30, 0.42), mat=m_glow, bevel=0.03)
        part.add_box((s * 2.12, 0.96, 3.56), (0.38, 0.38, 0.12), mat=m_trim, uv_rect=U["iron_dark"])

    # Semicircular segmented stone voussoir arch spanning X = -2.2..+2.2, Z = 4.6..6.7
    arch_r = 2.50
    arch_cz = 4.55
    n_vous = 11
    for i in range(n_vous):
        ang = math.pi * (i + 0.5) / n_vous  # 0..pi
        vx = math.cos(ang) * arch_r
        vz = arch_cz + math.sin(ang) * arch_r
        is_key = (i == n_vous // 2)
        h_seg = 1.02 if is_key else 0.78
        w_seg = 0.86 if is_key else 0.76
        d_seg = 2.15 if is_key else 1.95
        part.add_box(
            (vx, 0.0, vz), (w_seg, d_seg, h_seg), mat=m_trim,
            rot=(0.0, math.pi * 0.5 - ang, 0.0), bevel=0.04,
            uv_rect=U["gold_crest"] if is_key else U["arch_trim"],
        )

    # Top crenellated stone lintel & battlement parapet spanning across arch (~7.3m tall)
    part.add_box((0.0, 0.0, 6.72), (7.50, 2.05, 0.65), mat=m_trim, bevel=0.04, uv_rect=U["limestone"])
    for mx in (-3.1, -1.85, -0.62, 0.62, 1.85, 3.1):
        part.add_box((mx, 0.86, 7.34), (0.76, 0.34, 0.64), mat=m_trim, bevel=0.03, uv_rect=U["arch_trim"])
        part.add_box((mx, -0.86, 7.34), (0.76, 0.34, 0.64), mat=m_trim, bevel=0.03, uv_rect=U["arch_trim"])

    part.to_object()
    return export_glb("kit_castle_arch.glb", animated=False)


# =============================================================================
# 2. kit_castle_tower.glb (~14.5m tall conical-spire storybook turret, 2 mats)
# =============================================================================


def build_kit_castle_tower():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("CastleTower")

    tex = make_castle_trim_sheet("Tex_CastleTowerTrim", size=512)
    m_trim = ml.get("Mat_CastleTrim", image=tex, roughness=0.76, specular=0.22)
    m_glow = ml.get("Mat_TowerWindowGlow", "#FFD375", roughness=0.14, emission_hex="#FFB840", emission_strength=2.5)
    U = CASTLE_TRIM_UV

    # Stepped battered stone foundation base (Z=0..1.6)
    part.add_loft(
        [{"pos": (0.0, 0.0, 0.00), "rx": 3.05, "ry": 3.05}, {"pos": (0.0, 0.0, 1.40), "rx": 2.65, "ry": 2.65}, {"pos": (0.0, 0.0, 1.65), "rx": 2.55, "ry": 2.55}],
        m_trim, segments=16, smooth=True, uv_rect=U["dark_stone"],
    )
    # Tall limestone cylindrical tower shaft (Z=1.6..8.4)
    part.add_loft(
        [{"pos": (0.0, 0.0, 1.60), "rx": 2.48, "ry": 2.48}, {"pos": (0.0, 0.0, 5.20), "rx": 2.38, "ry": 2.38}, {"pos": (0.0, 0.0, 8.30), "rx": 2.44, "ry": 2.44}],
        m_trim, segments=16, smooth=True, uv_rect=U["limestone"],
    )
    # Projecting corbelled machicolation stone crown & parapet deck (Z=8.2..9.6)
    part.add_loft(
        [{"pos": (0.0, 0.0, 8.15), "rx": 2.44, "ry": 2.44}, {"pos": (0.0, 0.0, 8.75), "rx": 2.86, "ry": 2.86}, {"pos": (0.0, 0.0, 9.55), "rx": 2.86, "ry": 2.86}],
        m_trim, segments=16, smooth=True, uv_rect=U["arch_trim"],
    )
    # 12 decorative stone corbel brackets & merlons around tower crown
    for i in range(12):
        ang = 2.0 * math.pi * i / 12.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * 2.58, sa * 2.58, 8.20), (0.36, 0.36, 0.72), mat=m_trim, rot=(0.0, 0.0, ang), bevel=0.03, uv_rect=U["dark_stone"])
        part.add_box((ca * 2.70, sa * 2.70, 9.90), (0.42, 0.72, 0.74), mat=m_trim, rot=(0.0, 0.0, ang), bevel=0.03, uv_rect=U["limestone"])

    # Tall fairytale conical cobalt-blue shingled spire roof rising cleanly inside battlements (Z=9.4..14.6m!)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 9.45), "rx": 2.48, "ry": 2.48},
            {"pos": (0.0, 0.0, 10.25), "rx": 2.82, "ry": 2.82},
            {"pos": (0.0, 0.0, 11.60), "rx": 1.95, "ry": 1.95},
            {"pos": (0.0, 0.0, 13.10), "rx": 1.05, "ry": 1.05},
            {"pos": (0.0, 0.0, 14.40), "rx": 0.14, "ry": 0.14, "cap_offset": 0.18},
        ],
        m_trim, segments=16, smooth=True, uv_rect=U["roof_slate"],
    )
    # Golden spire finial & fluttering crimson pennant banner at top (~15.2m)
    part.add_loft([{"pos": (0.0, 0.0, 14.25), "rx": 0.07, "ry": 0.07}, {"pos": (0.0, 0.0, 15.35), "rx": 0.04, "ry": 0.04}], m_trim, segments=8, uv_rect=U["gold_crest"])
    part.add_sphere((0.0, 0.0, 14.55), scale=(0.22, 0.22, 0.22), mat=m_trim, u_segs=10, v_rings=8, uv_rect=U["gold_crest"])
    pen_grid = []
    for r in range(3):
        v = r / 2.0
        row = []
        for c in range(6):
            u = c / 5.0
            row.append(Vector((math.sin(u * math.pi * 2.0) * 0.12 * u, -u * 1.45, 15.05 - (v - 0.5) * (0.45 * (1.0 - 0.78 * u)))))
        pen_grid.append(row)
    part.add_thick_sheet(pen_grid, thickness=0.04, mat=m_trim, uv_rect=U["banner_crimson"])

    # Glowing arched turret windows on 4 cardinal faces (2 levels)
    for wz in (4.2, 6.7):
        for i in range(4):
            ang = i * math.pi * 0.5
            ca, sa = math.cos(ang), math.sin(ang)
            wx, wy = ca * 2.38, sa * 2.38
            part.add_box((wx, wy, wz), (0.28, 0.86, 1.38), mat=m_trim, rot=(0.0, 0.0, ang), bevel=0.03, uv_rect=U["arch_trim"])
            part.add_box((ca * 2.44, sa * 2.44, wz), (0.22, 0.62, 1.12), mat=m_glow, rot=(0.0, 0.0, ang))

    part.to_object()
    return export_glb("kit_castle_tower.glb", animated=False)


# =============================================================================
# 3. kit_interior_furniture.glb (4 named modular pieces for 10 interiors, 2 mats)
# =============================================================================


def build_kit_interior_furniture():
    clear_scene()
    ml = MaterialLib()

    tex = make_interior_trim_sheet("Tex_InteriorTrim", size=512)
    m_trim = ml.get("Mat_InteriorTrim", image=tex, roughness=0.72, specular=0.24)
    m_glow = ml.get("Mat_InteriorWarmGlow", "#FFBA49", roughness=0.16, emission_hex="#FF9E2C", emission_strength=3.0)
    U = INTERIOR_TRIM_UV

    # Piece 1: Tall Storybook Bookshelf (placed at X=-2.2, Y=-1.6, grounded Z=0)
    shelf = MeshPart("Bookshelf")
    bx, by = -2.2, -1.6
    shelf.add_box((bx, by, 1.25), (1.80, 0.52, 2.50), mat=m_trim, bevel=0.03, uv_rect=U["walnut"])
    shelf.add_box((bx, by + 0.04, 2.56), (1.96, 0.62, 0.14), mat=m_trim, bevel=0.03, uv_rect=U["walnut"])
    shelf.add_box((bx, by + 0.04, 0.08), (1.92, 0.58, 0.16), mat=m_trim, bevel=0.02, uv_rect=U["walnut"])
    # 4 recessed shelves packed with colorful hand-painted storybook tomes!
    for sz in (0.48, 1.02, 1.56, 2.10):
        shelf.add_box((bx, by + 0.06, sz - 0.22), (1.66, 0.44, 0.07), mat=m_trim, uv_rect=U["oak_light"])
        shelf.add_box((bx, by + 0.10, sz), (1.56, 0.36, 0.38), mat=m_trim, bevel=0.015, uv_rect=U["books"])
    shelf.to_object()

    # Piece 2: Scholar's Writing Desk + Parchment + Brass Reading Lamp + Stool (at X=+2.0, Y=-1.2)
    desk = MeshPart("ScholarDesk")
    dx, dy = 2.0, -1.2
    desk.add_box((dx, dy, 0.80), (1.85, 0.96, 0.10), mat=m_trim, bevel=0.025, uv_rect=U["oak_light"])
    for lx in (-0.78, 0.78):
        for ly in (-0.36, 0.36):
            desk.add_box((dx + lx, dy + ly, 0.38), (0.12, 0.12, 0.76), mat=m_trim, bevel=0.015, uv_rect=U["walnut"])
    # Side drawer cabinet
    desk.add_box((dx + 0.52, dy, 0.46), (0.58, 0.78, 0.60), mat=m_trim, bevel=0.02, uv_rect=U["walnut"])
    for dz in (0.34, 0.58):
        desk.add_sphere((dx + 0.52, dy + 0.40, dz), scale=(0.04, 0.03, 0.04), mat=m_trim, u_segs=6, v_rings=4, uv_rect=U["brass"])
    # Open parchment scroll & book + glowing brass scholar lamp on desktop!
    desk.add_box((dx - 0.18, dy + 0.05, 0.865), (0.62, 0.44, 0.03), mat=m_trim, rot=(0.0, 0.0, 0.12), uv_rect=U["parchment"])
    desk.add_loft([{"pos": (dx - 0.65, dy - 0.22, 0.85), "rx": 0.12, "ry": 0.12}, {"pos": (dx - 0.65, dy - 0.22, 1.18), "rx": 0.04, "ry": 0.04}], m_trim, segments=10, uv_rect=U["brass"])
    desk.add_sphere((dx - 0.65, dy - 0.22, 1.24), scale=(0.13, 0.13, 0.13), mat=m_glow, u_segs=10, v_rings=8)
    # Cozy cushioned desk stool
    desk.add_loft([{"pos": (dx - 0.10, dy + 0.88, 0.00), "rx": 0.26, "ry": 0.26}, {"pos": (dx - 0.10, dy + 0.88, 0.46), "rx": 0.22, "ry": 0.22}], m_trim, segments=10, uv_rect=U["walnut"])
    desk.add_sphere((dx - 0.10, dy + 0.88, 0.50), scale=(0.25, 0.25, 0.08), mat=m_trim, u_segs=12, v_rings=6, uv_rect=U["cushion"])
    desk.to_object()

    # Piece 3: Warm Cozy Stone Hearth Fireplace with Glowing Embers & Mantel (at X=0.0, Y=-2.0)
    hearth = MeshPart("StoneHearth")
    hx, hy = 0.0, -2.0
    hearth.add_box((hx, hy + 0.20, 0.08), (2.40, 1.40, 0.16), mat=m_trim, bevel=0.03, uv_rect=U["hearth_stone"])
    for sx in (-0.82, 0.82):
        hearth.add_box((hx + sx, hy, 0.86), (0.64, 0.96, 1.45), mat=m_trim, bevel=0.04, uv_rect=U["hearth_stone"])
    hearth.add_box((hx, hy - 0.34, 1.10), (1.40, 0.30, 1.95), mat=m_trim, uv_rect=U["hearth_stone"])
    hearth.add_box((hx, hy, 2.02), (2.10, 1.02, 0.92), mat=m_trim, bevel=0.04, uv_rect=U["hearth_stone"])
    hearth.add_box((hx, hy + 0.08, 1.62), (2.48, 1.18, 0.16), mat=m_trim, bevel=0.03, uv_rect=U["walnut"])
    # Glowing hearth firewood & warm ember core!
    for ex, ey, er in ((-0.20, 0.08, 0.22), (0.18, 0.06, 0.20), (0.0, 0.02, 0.28)):
        hearth.add_icosphere((hx + ex, hy + ey, 0.30), scale=(er, er * 0.8, er * 1.25), subdivisions=1, mat=m_glow, smooth=True)
    hearth.to_object()

    # Piece 4: Woven Storybook Tapestry Rug grounded flat at Z=0.02 (at X=0.0, Y=+0.7)
    rug = MeshPart("TapestryRug")
    rug.add_box((0.0, 0.70, 0.015), (3.40, 2.40, 0.03), mat=m_trim, bevel=0.01, uv_rect=U["rug"])
    rug.to_object()

    return export_glb("kit_interior_furniture.glb", animated=False)


# =============================================================================
# 4. kit_crystal_cluster.glb (Bioluminescent Dawn Cavern crystals, 2 mats)
# =============================================================================


def build_kit_crystal_cluster():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("CrystalCluster")

    tex_rock = make_painterly_gradient_tex("Tex_CavernRock", "#232B3A", "#3E4D66", "#5E7C8A", brush_strength=0.14, spots_hex="#46A68C", spots_freq=6, seed=411)
    tex_crys = make_painterly_gradient_tex("Tex_CavernCrystal", "#0A6E8A", "#2FE8DE", "#E0FFFF", brush_strength=0.08, seed=412)

    m_rock = ml.get("Mat_CavernRock", image=tex_rock, roughness=0.86, specular=0.18)
    m_crys = ml.get("Mat_BiolumCrystal", image=tex_crys, roughness=0.10, specular=0.85, emission_image=tex_crys, emission_strength=2.2)

    # Faceted grounded cavern rock cluster base (Z=0..0.95)
    part.add_icosphere((0.0, 0.0, 0.40), scale=(1.35, 1.22, 0.56), subdivisions=2, mat=m_rock, smooth=False)
    part.add_icosphere((-0.82, 0.45, 0.28), scale=(0.68, 0.62, 0.38), subdivisions=1, mat=m_rock, smooth=False)
    part.add_icosphere((0.78, -0.48, 0.26), scale=(0.72, 0.64, 0.36), subdivisions=1, mat=m_rock, smooth=False)

    # 9 dramatic faceted bioluminescent turquoise crystal spires reaching ~3.4m!
    spires = [
        ((0.00, 0.00, 0.45), (0.04, 0.06, 0.99), 2.95, 0.42),
        ((-0.42, 0.25, 0.42), (-0.32, 0.22, 0.92), 2.25, 0.32),
        ((0.46, -0.22, 0.40), (0.36, -0.18, 0.91), 2.10, 0.30),
        ((0.22, 0.48, 0.38), (0.18, 0.44, 0.88), 1.85, 0.28),
        ((-0.38, -0.44, 0.38), (-0.34, -0.38, 0.86), 1.78, 0.26),
        ((0.84, 0.24, 0.32), (0.62, 0.20, 0.76), 1.38, 0.22),
        ((-0.86, -0.10, 0.30), (-0.64, -0.08, 0.76), 1.32, 0.21),
        ((0.08, -0.78, 0.28), (0.08, -0.60, 0.80), 1.24, 0.20),
        ((-0.58, 0.68, 0.28), (-0.48, 0.56, 0.68), 1.15, 0.19),
    ]
    for bpos, bdir, blen, brad in spires:
        part.add_crystal(bpos, bdir, blen, brad, m_crys, sides=6)

    part.to_object()
    return export_glb("kit_crystal_cluster.glb", animated=False)


# =============================================================================
# 5. kit_sanctuary_gate.glb (~6.2m W x 6.6m H ancient rune portal gate, 3 mats)
# =============================================================================


def build_kit_sanctuary_gate():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("SanctuaryGate")

    tex_stone = make_castle_trim_sheet("Tex_GateStone", size=512)
    m_stone = ml.get("Mat_GateStone", image=tex_stone, roughness=0.76, specular=0.22)
    m_gold = ml.get("Mat_GateGold", "#F5C451", roughness=0.22, metallic=0.90)
    m_cyan = ml.get("Mat_GatePortalGlow", "#3CF5FF", roughness=0.08, emission_hex="#35F0FF", emission_strength=2.8)
    U = CASTLE_TRIM_UV

    # Stepped circular threshold dais grounded cleanly at Z=0
    part.add_loft([{"pos": (0.0, 0.0, 0.00), "rx": 3.50, "ry": 1.65}, {"pos": (0.0, 0.0, 0.26), "rx": 3.30, "ry": 1.48}], m_stone, segments=12, smooth=False, uv_rect=U["dark_stone"])
    # Twin carved rune monolith side pillars
    for s in (-1, 1):
        part.add_box((s * 2.55, 0.0, 1.85), (0.96, 1.10, 3.30), mat=m_stone, bevel=0.06, uv_rect=U["limestone"])
        part.add_box((s * 2.55, 0.0, 3.60), (1.16, 1.28, 0.30), mat=m_stone, bevel=0.04, uv_rect=U["arch_trim"])
        # Vertical glowing cyan rune inlay strip on front & back of each monolith
        for sy in (-0.56, 0.56):
            part.add_box((s * 2.55, sy, 1.90), (0.18, 0.06, 2.40), mat=m_cyan)

    # Grand circular carved stone portal ring centered at Z=3.35m (radius 2.55m -> peak ~6.3m!)
    ring_cz = 3.35
    n_stones = 16
    for i in range(n_stones):
        ang = -0.18 * math.pi + (1.36 * math.pi) * (i / float(n_stones - 1))
        sx = math.cos(ang) * 2.55
        sz = ring_cz + math.sin(ang) * 2.55
        if sz < 0.4:
            continue
        part.add_box((sx, 0.0, sz), (0.72, 1.05, 0.62), mat=m_stone, rot=(0.0, math.pi * 0.5 - ang, 0.0), bevel=0.04, uv_rect=U["limestone"] if i % 2 == 0 else U["dark_stone"])

    # Inner glowing cyan portal energy ring + floating interlocking golden astrolabe arcs!
    part.add_torus((0.0, 0.0, ring_cz), 2.18, 0.08, (math.pi * 0.5, 0.0, 0.0), m_cyan, major_segs=32, minor_segs=8)
    part.add_torus((0.0, 0.0, ring_cz), 2.92, 0.075, (math.pi * 0.5, 0.0, 0.0), m_gold, major_segs=32, minor_segs=8)
    # Floating celestial crystal keystone at crown (~6.65m!)
    part.add_crystal((0.0, 0.0, 6.18), (0.0, 0.0, 1.0), 0.58, 0.24, m_cyan, sides=6)
    part.add_crystal((0.0, 0.0, 6.18), (0.0, 0.0, -1.0), 0.42, 0.22, m_cyan, sides=6)
    part.add_torus((0.0, 0.0, 6.18), 0.42, 0.04, (0.55, 0.25, 0.0), m_gold, major_segs=20, minor_segs=6)

    part.to_object()
    return export_glb("kit_sanctuary_gate.glb", animated=False)


# =============================================================================
# 6. kit_pier_segment.glb (4.2m W x 6.0m L heavy handcrafted oak harbor pier!)
#    Deck walkable top sits cleanly at Z=0.0 (Godot Y=0.0); pilings extend to Z=-4.2m.
# =============================================================================


def build_kit_pier_segment():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PierSegment")

    tex_wood = make_pier_wood_tex("Tex_PierWood", size=512)
    m_wood = ml.get("Mat_PierTimber", image=tex_wood, roughness=0.78, specular=0.20)
    U = PIER_UV

    # 1. 12 individual heavy beveled oak horizontal deck planks (top surface at Z = 0.0!)
    n_planks = 12
    seg_len = 6.0
    plank_pitch = seg_len / n_planks
    for pi in range(n_planks):
        py = -seg_len * 0.5 + (pi + 0.5) * plank_pitch
        # Subtle organic hand-hewn height & width variance (+/- 8mm)
        dz = ((pi * 7 % 5) - 2) * 0.004
        part.add_box((0.0, py, -0.09 + dz), (4.20, plank_pitch * 0.90, 0.18), mat=m_wood, bevel=0.022, uv_rect=U["deck"])

    # 2. Heavy longitudinal side stringer fascia beams & under-deck joists
    for sx in (-2.02, 2.02):
        part.add_box((sx, 0.0, -0.22), (0.28, seg_len + 0.04, 0.36), mat=m_wood, bevel=0.025, uv_rect=U["beam"])
        part.add_box((sx, 0.0, 0.07), (0.22, seg_len, 0.14), mat=m_wood, bevel=0.02, uv_rect=U["beam"])
    for sx in (-1.05, 0.0, 1.05):
        part.add_box((sx, 0.0, -0.26), (0.20, seg_len, 0.24), mat=m_wood, uv_rect=U["beam"])

    # 3. Heavy notched transverse crossbeams + 4 sturdy round timber pilings down to Z=-4.2m + rope bollards!
    for py in (-2.25, 2.25):
        part.add_box((0.0, py, -0.52), (4.70, 0.36, 0.34), mat=m_wood, bevel=0.03, uv_rect=U["beam"])
        for sx in (-1.92, 1.92):
            # Sturdy timber piling descending deep into harbor water
            part.add_loft(
                [
                    {"pos": (sx, py, -4.20), "rx": 0.24, "ry": 0.24},
                    {"pos": (sx, py, -0.60), "rx": 0.22, "ry": 0.22},
                    {"pos": (sx, py, 0.88), "rx": 0.21, "ry": 0.21},
                    {"pos": (sx, py, 0.94), "rx": 0.17, "ry": 0.17},
                ],
                m_wood, segments=12, smooth=True, uv_rect=U["beam"],
            )
            # Chunky hemp rope collar & mooring turns around top of bollard (matches quay-water-1080p.png!)
            for rz in (0.64, 0.72):
                part.add_torus((sx, py, rz), 0.225, 0.042, (0.0, 0.0, 0.0), m_wood, major_segs=16, minor_segs=6, uv_rect=U["rope"])
            # Forged iron cap ring
            part.add_loft(
                [{"pos": (sx, py, 0.82), "rx": 0.225, "ry": 0.225}, {"pos": (sx, py, 0.88), "rx": 0.225, "ry": 0.225}],
                m_wood, segments=12, uv_rect=U["iron"],
            )

    part.to_object()
    return export_glb("kit_pier_segment.glb", animated=False)
