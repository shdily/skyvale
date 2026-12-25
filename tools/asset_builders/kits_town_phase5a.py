"""
Phase 5A AAA Town Plaza & Castle Interior Props (4 brand-new GLBs):
  - kit_fountain.glb     (<=1,400 tris, Y=0): Bellwind Town 3-tier carved warm-sandstone octagonal fountain
                         with sculpted relief pedestal, twin scalloped petal bowls & cyan-gold wave wind-chime finial!
  - kit_market_stall.glb (<=900 tris, Y=0): Warm honey-oak timber market stall with scalloped striped canvas awning,
                         carved knee braces, woven fruit baskets, glazed ceramics & gold-tied star-chart scrolls!
  - kit_town_bench.glb   (<=360 tris, Y=0): Curved-back beveled honey-oak park bench with forged dark-iron scrolled armrests!
  - kit_wall_sconce.glb  (<=420 tris, origin at wall-mount backplate center): Forged antique-bronze scrolled wall sconce
                         with pierced fire bowl, ember bed & crossed Mat_Sconce_flame cards (UV.y=0..1 for painterly_flame)!
"""

import math
from mathutils import Vector
from .mesh_core import clear_scene, MaterialLib, MeshPart, export_glb
from .painterly_textures import (
    make_castle_trim_sheet,
    CASTLE_TRIM_UV,
    make_painterly_gradient_tex,
    make_flame_card_alpha_tex,
    make_awning_stripe_tex,
    make_warm_oak_tex,
)


def _add_flame_card(part, cx, cy, z_base, height, width, angle_z, mat, rows=3, curve_amp=0.018):
    """Adds a gently arched subdivided vertical flame card with Godot UV.y = 0 (base) -> 1 (tip)."""
    ca, sa = math.cos(angle_z), math.sin(angle_z)
    rx = Vector((ca, sa, 0.0))
    n = Vector((-sa, ca, 0.0))
    ring_v = []
    all_v = []
    for r in range(rows + 1):
        t = r / float(rows)
        z = z_base + t * height
        hw = width * 0.5 * (1.0 - 0.20 * (t * t))
        bow = math.sin(t * math.pi) * curve_amp
        vl = part.bm.verts.new(Vector((cx, cy, z)) - rx * hw + n * bow)
        vr = part.bm.verts.new(Vector((cx, cy, z)) + rx * hw + n * bow)
        ring_v.append((vl, vr))
        all_v.extend([vl, vr])
    faces = []
    for r in range(rows):
        # glTF flips Blender V -> Godot UV.y = 1.0 - v_blender; v_blender=1->0 gives Godot UV.y=0->1!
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


# =============================================================================
# 1. kit_fountain.glb (<=1,400 tris, Y=0, radius ~2.35m, height ~3.20m)
# =============================================================================


def build_kit_fountain():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("BellwindFountain")

    tex_stone = make_castle_trim_sheet("Tex_FountainStone", size=512)
    tex_warm = make_painterly_gradient_tex("Tex_FountainCarved", "#8F7C68", "#C8B398", "#EFE0C8", brush_strength=0.10, seed=911)
    tex_water = make_painterly_gradient_tex("Tex_FountainWater", "#187B94", "#3CC6D6", "#B8F8FF", brush_strength=0.09, seed=912)

    m_stone = ml.get("Mat_FountainStone", image=tex_stone, roughness=0.72, specular=0.22)
    m_carved = ml.get("Mat_FountainCarved", image=tex_warm, roughness=0.66, specular=0.24)
    m_water = ml.get("Mat_FountainWater", image=tex_water, roughness=0.12, specular=0.75, emission_image=tex_water, emission_strength=0.18)
    m_gold = ml.get("Mat_FountainGold", "#F2BE4E", roughness=0.24, metallic=0.86)
    m_cyan = ml.get("Mat_FountainCyan", "#3CEEFF", roughness=0.12, emission_hex="#45F2FF", emission_strength=2.1)
    U = CASTLE_TRIM_UV

    # 1. Octagonal carved warm-sandstone outer basin parapet grounded cleanly at Z=0..0.64m (outer R=2.36m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.00), "rx": 2.42, "ry": 2.42},
            {"pos": (0.0, 0.0, 0.14), "rx": 2.34, "ry": 2.34},
            {"pos": (0.0, 0.0, 0.52), "rx": 2.26, "ry": 2.26},
            {"pos": (0.0, 0.0, 0.64), "rx": 2.38, "ry": 2.38},
            {"pos": (0.0, 0.0, 0.64), "rx": 1.98, "ry": 1.98},
            {"pos": (0.0, 0.0, 0.36), "rx": 1.94, "ry": 1.94},
        ],
        m_stone, segments=8, smooth=False, cap_start=True, cap_end=True, uv_rect=U["limestone"],
    )
    # 8 Carved octagonal corner pilasters & bronze rosettes around the outer basin rim
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_box((ca * 2.28, sa * 2.28, 0.33), (0.34, 0.34, 0.66), mat=m_stone, rot=(0.0, 0.0, ang), uv_rect=U["arch_trim"])
        # Relief medallion centered on each basin wall panel
        ang_mid = ang + math.pi / 8.0
        part.add_box((math.cos(ang_mid) * 2.15, math.sin(ang_mid) * 2.15, 0.34), (0.14, 0.36, 0.24), mat=m_gold, rot=(0.0, 0.0, ang_mid))

    # Shimmering recessed lower basin water surface at Z=0.46m (ready for @world-expansion dynamic water overlay!)
    part.add_loft(
        [{"pos": (0.0, 0.0, 0.45), "rx": 1.96, "ry": 1.96}, {"pos": (0.0, 0.0, 0.48), "rx": 1.92, "ry": 1.92}],
        m_water, segments=8, smooth=True, cap_start=False, cap_end=True,
    )

    # 2. Sculpted relief central pedestal column rising from pool floor to upper bowl (Z=0.35..2.22m)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.32), "rx": 0.68, "ry": 0.68},
            {"pos": (0.0, 0.0, 0.56), "rx": 0.56, "ry": 0.56},
            {"pos": (0.0, 0.0, 0.85), "rx": 0.38, "ry": 0.38, "scallop": 0.04, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 1.24), "rx": 0.32, "ry": 0.32},
            {"pos": (0.0, 0.0, 1.62), "rx": 0.30, "ry": 0.30, "scallop": 0.04, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 2.08), "rx": 0.22, "ry": 0.22},
        ],
        m_carved, segments=10, smooth=True,
    )
    # Gilded decorative collar rings around pedestal waist & neck
    part.add_torus((0.0, 0.0, 0.90), 0.39, 0.036, (0.0, 0.0, 0.0), m_gold, major_segs=12, minor_segs=4)
    part.add_torus((0.0, 0.0, 1.68), 0.31, 0.032, (0.0, 0.0, 0.0), m_gold, major_segs=12, minor_segs=4)

    # 3. Tier 1: Wide Scalloped Petal Cascading Stone Bowl (Z=1.22..1.52m, R=1.18m) + shimmering pool disc
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 1.20), "rx": 0.34, "ry": 0.34},
            {"pos": (0.0, 0.0, 1.32), "rx": 0.84, "ry": 0.84, "scallop": 0.055, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 1.48), "rx": 1.18, "ry": 1.18, "scallop": 0.055, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 1.52), "rx": 1.12, "ry": 1.12, "scallop": 0.050, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 1.38), "rx": 0.94, "ry": 0.94},
        ],
        m_carved, segments=16, smooth=True, cap_start=False, cap_end=True,
    )
    part.add_loft(
        [{"pos": (0.0, 0.0, 1.44), "rx": 1.00, "ry": 1.00}, {"pos": (0.0, 0.0, 1.46), "rx": 0.98, "ry": 0.98}],
        m_water, segments=12, smooth=True, cap_start=False, cap_end=True,
    )

    # 4. Tier 2: Graceful Upper Petal Stone Bowl (Z=2.04..2.30m, R=0.68m) + shimmering pool disc
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 2.02), "rx": 0.22, "ry": 0.22},
            {"pos": (0.0, 0.0, 2.14), "rx": 0.52, "ry": 0.52, "scallop": 0.055, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 2.27), "rx": 0.68, "ry": 0.68, "scallop": 0.055, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 2.29), "rx": 0.62, "ry": 0.62},
            {"pos": (0.0, 0.0, 2.18), "rx": 0.48, "ry": 0.48},
        ],
        m_carved, segments=14, smooth=True, cap_start=False, cap_end=True,
    )
    part.add_loft(
        [{"pos": (0.0, 0.0, 2.23), "rx": 0.54, "ry": 0.54}, {"pos": (0.0, 0.0, 2.25), "rx": 0.52, "ry": 0.52}],
        m_water, segments=10, smooth=True, cap_start=False, cap_end=True,
    )

    # 5. Crown Cyan-Gold Sea-Wave & Wind-Chime Finial (Z=2.24..3.22m)!
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 2.22), "rx": 0.16, "ry": 0.16},
            {"pos": (0.0, 0.0, 2.55), "rx": 0.09, "ry": 0.09},
            {"pos": (0.0, 0.0, 2.86), "rx": 0.05, "ry": 0.05},
        ],
        m_gold, segments=8, smooth=True,
    )
    # Twin opposing sculpted gilded sea-wave scroll arcs framing the central glowing cyan wind-chime crystal
    for s in (-1, 1):
        wpts = [
            Vector((s * 0.12, 0.0, 2.32)),
            Vector((s * 0.36, 0.0, 2.58)),
            Vector((s * 0.28, 0.0, 2.88)),
            Vector((s * 0.10, 0.0, 2.94)),
        ]
        part.add_curved_strand(wpts, [0.036, 0.044, 0.032, 0.012], [0.024, 0.026, 0.018, 0.008], m_gold, camber=0.15, profile_segs=4)
        # Hanging golden wind-chime bell beneath each wave scroll tip
        part.add_crystal((s * 0.32, 0.0, 2.46), (0.0, 0.0, -1.0), 0.15, 0.055, m_gold, sides=6)
    # Radiant turquoise sea-crystal diamond spire crowning the fountain at Z=3.20m!
    part.add_crystal((0.0, 0.0, 2.92), (0.0, 0.0, 1.0), 0.32, 0.11, m_cyan, sides=4)
    part.add_crystal((0.0, 0.0, 2.92), (0.0, 0.0, -1.0), 0.16, 0.11, m_cyan, sides=4)

    part.to_object()
    return export_glb("kit_fountain.glb", animated=False)


# =============================================================================
# 2. kit_market_stall.glb (<=900 tris, Y=0, 2.70m W x 1.50m D x 2.55m H)
# =============================================================================


def build_kit_market_stall():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("TownMarketStall")

    tex_oak = make_warm_oak_tex("Tex_StallOak", "#6E4425", "#AD7442", "#DFB278", seed=921)
    tex_awning = make_awning_stripe_tex("Tex_StallAwning", "#2367AD", "#FBF3DF", stripes=8, seed=922)
    tex_basket = make_painterly_gradient_tex("Tex_StallBasket", "#8C5D2B", "#C8924C", "#EED08E", brush_strength=0.13, seed=923)
    tex_ceramic = make_painterly_gradient_tex("Tex_StallCeramic", "#1B7A8C", "#39B5C2", "#B5F2F5", brush_strength=0.09, seed=924)

    m_oak = ml.get("Mat_StallOak", image=tex_oak, roughness=0.66, specular=0.22)
    m_awning = ml.get("Mat_StallAwning", image=tex_awning, roughness=0.78, double_sided=True)
    m_basket = ml.get("Mat_StallBasket", image=tex_basket, roughness=0.80)
    m_ceramic = ml.get("Mat_StallCeramic", image=tex_ceramic, roughness=0.24, specular=0.65)
    m_terra = ml.get("Mat_StallTerra", "#C96643", roughness=0.58)
    m_apple = ml.get("Mat_StallApple", "#D93838", roughness=0.34, specular=0.50)
    m_orange = ml.get("Mat_StallOrange", "#F29D2E", roughness=0.38)
    m_scroll = ml.get("Mat_StallScroll", "#F5E7C6", roughness=0.74)
    m_gold = ml.get("Mat_StallGold", "#F0BE4C", roughness=0.28, metallic=0.82)

    # 1. Warm Honey-Oak Timber Frame (4 corner posts grounded at Z=0, front H=2.42m, back H=2.12m)
    for sx in (-1, 1):
        px = sx * 1.28
        part.add_box((px, 0.58, 1.21), (0.12, 0.12, 2.42), mat=m_oak)   # Front tall post
        part.add_box((px, -0.58, 1.06), (0.12, 0.12, 2.12), mat=m_oak)  # Rear slightly shorter post
        # Side eaves rafters & carved diagonal knee braces
        part.add_box((px, 0.0, 2.25), (0.10, 1.44, 0.10), mat=m_oak, rot=(-0.22, 0.0, 0.0))
        part.add_box((px - sx * 0.22, 0.58, 2.16), (0.42, 0.08, 0.09), mat=m_oak, rot=(0.0, sx * 0.72, 0.0))
    # Front & rear top purlins
    part.add_box((0.0, 0.62, 2.40), (2.76, 0.10, 0.11), mat=m_oak)
    part.add_box((0.0, -0.62, 2.10), (2.76, 0.10, 0.11), mat=m_oak)

    # 2. Sturdy Warm Honey-Oak Sales Counter (Z=0..0.92m) + recessed front paneled facade + lower storage shelf
    part.add_box((0.0, 0.0, 0.90), (2.68, 1.28, 0.08), mat=m_oak)       # Countertop overhanging slab
    part.add_box((0.0, 0.0, 0.44), (2.48, 1.06, 0.84), mat=m_oak)       # Warm oak cabinet body
    part.add_box((0.0, 0.54, 0.46), (2.20, 0.06, 0.62), mat=m_basket)   # Recessed bright woven wood front panel!
    # Decorative vertical trim slats across front counter panel
    for tx in (-0.72, 0.0, 0.72):
        part.add_box((tx, 0.56, 0.46), (0.09, 0.07, 0.68), mat=m_oak)

    # 3. Sloped Striped Canvas Awning Canopy with Wavy Scalloped Front Valance!
    rows, cols = 4, 9
    roof_grid = []
    for r in range(rows):
        v = r / float(rows - 1)  # 0 rear -> 1 front eaves
        y = -0.78 + v * 1.66
        z = 2.14 + v * 0.34 - math.sin(v * math.pi) * 0.05  # subtle natural canvas sag!
        row = []
        for c in range(cols):
            u = c / float(cols - 1)
            x = -1.46 + u * 2.92
            row.append(Vector((x, y, z)))
        roof_grid.append(row)
    part.add_thick_sheet(roof_grid, thickness=0.025, mat=m_awning)

    # Wavy scalloped front valance hanging gracefully along front edge (Y=0.88, Z=2.48..2.22m)
    val_grid = []
    for r in range(2):
        v = r  # 0 top -> 1 bottom scalloped hem
        row = []
        for c in range(cols):
            u = c / float(cols - 1)
            x = -1.46 + u * 2.92
            wave = -0.07 * abs(math.sin(u * math.pi * 4.0)) if r == 1 else 0.0
            z = 2.47 - r * 0.22 + wave
            row.append(Vector((x, 0.87 + r * 0.02, z)))
        val_grid.append(row)
    part.add_thick_sheet(val_grid, thickness=0.018, mat=m_awning)

    # 4. Hand-Painted Countertop Wares: Fruit Baskets, Glazed Ceramic Vases & Star-Chart Scrolls!
    # Left & center-left woven fruit baskets
    for bx, by, fmat in ((-0.82, 0.14, m_apple), (-0.30, 0.18, m_orange)):
        part.add_loft(
            [
                {"pos": (bx, by, 0.94), "rx": 0.18, "ry": 0.18},
                {"pos": (bx, by, 1.06), "rx": 0.23, "ry": 0.23},
                {"pos": (bx, by, 1.08), "rx": 0.21, "ry": 0.21},
            ],
            m_basket, segments=8, smooth=True,
        )
        for ox, oy, oz in ((-0.08, 0.04, 1.09), (0.08, 0.03, 1.09), (0.0, -0.06, 1.10), (0.01, 0.02, 1.16)):
            part.add_sphere((bx + ox, by + oy, oz), scale=(0.068, 0.068, 0.064), mat=fmat, u_segs=6, v_rings=3)

    # Center-right glazed turquoise & terracotta ceramic amphorae/vases
    for vx, vy, sc, vmat in ((0.32, -0.05, 1.0, m_ceramic), (0.62, 0.14, 0.78, m_terra)):
        part.add_loft(
            [
                {"pos": (vx, vy, 0.94), "rx": 0.08 * sc, "ry": 0.08 * sc},
                {"pos": (vx, vy, 1.10 * sc + 0.94 * (1 - sc)), "rx": 0.15 * sc, "ry": 0.15 * sc},
                {"pos": (vx, vy, 1.26 * sc + 0.94 * (1 - sc)), "rx": 0.06 * sc, "ry": 0.06 * sc},
                {"pos": (vx, vy, 1.34 * sc + 0.94 * (1 - sc)), "rx": 0.09 * sc, "ry": 0.09 * sc},
            ],
            vmat, segments=8, smooth=True,
        )

    # Right counter: bundled star-chart parchment scrolls tied with golden ribbons!
    for si, (sx, sy, sz, rot_z) in enumerate(((0.98, 0.14, 0.98, 0.18), (1.02, 0.00, 0.98, -0.12), (1.00, 0.07, 1.05, 0.05))):
        part.add_box((sx, sy, sz), (0.34, 0.065, 0.065), mat=m_scroll, rot=(0.0, 0.0, rot_z))
        part.add_box((sx, sy, sz), (0.045, 0.074, 0.074), mat=m_gold, rot=(0.0, 0.0, rot_z))

    part.to_object()
    return export_glb("kit_market_stall.glb", animated=False)


# =============================================================================
# 3. kit_town_bench.glb (<=360 tris, Y=0, 1.85m W x 0.64m D x 0.90m H)
# =============================================================================


def build_kit_town_bench():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("TownParkBench")

    tex_oak = make_warm_oak_tex("Tex_BenchOak", "#6B4224", "#AD7442", "#E0B47B", seed=931)
    tex_iron = make_painterly_gradient_tex("Tex_BenchIron", "#1E242E", "#374252", "#5D6D82", brush_strength=0.09, seed=932)

    m_oak = ml.get("Mat_BenchOak", image=tex_oak, roughness=0.62, specular=0.26)
    m_iron = ml.get("Mat_BenchIron", image=tex_iron, roughness=0.38, metallic=0.80, specular=0.55)

    # 1. Contoured Honey-Oak Seat Slats (3 planks, Z=0.44m) + Angled Curved Backrest Slats (2 planks, Z=0.66..0.86m)
    for sy, sz, rx in ((0.18, 0.445, 0.06), (0.02, 0.435, 0.0), (-0.14, 0.445, -0.06)):
        part.add_box((0.0, sy, sz), (1.84, 0.135, 0.038), mat=m_oak, rot=(rx, 0.0, 0.0))
    for by, bz, rx in ((-0.25, 0.66, -0.22), (-0.30, 0.84, -0.26)):
        part.add_box((0.0, by, bz), (1.84, 0.038, 0.145), mat=m_oak, rot=(rx, 0.0, 0.0))
    # Under-seat warm oak stretcher bar
    part.add_box((0.0, 0.0, 0.36), (1.58, 0.06, 0.06), mat=m_oak)

    # 2. Forged Dark-Iron Side Frames: Grounded Legs + Scrolled S-Curve Armrests & Back Supports (X = +-0.76m)
    for s in (-1, 1):
        lx = s * 0.76
        # Front & rear forged legs grounded cleanly at Z=0
        part.add_box((lx, 0.21, 0.21), (0.055, 0.055, 0.42), mat=m_iron, rot=(-0.08, 0.0, 0.0))
        part.add_box((lx, -0.22, 0.21), (0.055, 0.055, 0.42), mat=m_iron, rot=(0.08, 0.0, 0.0))
        # Seat cradle bar + backrest upright
        part.add_box((lx, 0.0, 0.405), (0.055, 0.50, 0.045), mat=m_iron)
        part.add_box((lx, -0.27, 0.67), (0.050, 0.048, 0.50), mat=m_iron, rot=(-0.22, 0.0, 0.0))
        # Graceful scrolled wrought-iron armrest sweep curving from back upright down to front leg
        arm_pts = [
            Vector((lx, -0.26, 0.66)),
            Vector((lx, -0.02, 0.64)),
            Vector((lx, 0.22, 0.61)),
            Vector((lx, 0.25, 0.52)),
            Vector((lx, 0.21, 0.42)),
        ]
        part.add_curved_strand(arm_pts, [0.024, 0.026, 0.026, 0.022, 0.022], [0.018, 0.020, 0.020, 0.016, 0.016], m_iron, camber=0.0, profile_segs=4)
        # Decorative wrought-iron scroll ring tucked under the armrest
        part.add_torus((lx, 0.02, 0.52), 0.085, 0.016, (0.0, math.pi * 0.5, 0.0), m_iron, major_segs=7, minor_segs=4)

    part.to_object()
    return export_glb("kit_town_bench.glb", animated=False)


# =============================================================================
# 4. kit_wall_sconce.glb (<=420 tris, origin at wall-mount backplate center!)
#    Projects outward along Blender +Y (Godot -Z). Material 'Mat_Sconce_flame'
#    has exact UV.y=0 (base) -> 1 (tip) for painterly_flame.gdshader!
# =============================================================================


def build_kit_wall_sconce():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("CastleWallSconce")

    tex_bronze = make_painterly_gradient_tex("Tex_SconceBronze", "#382214", "#825229", "#D49B50", brush_strength=0.10, seed=941)
    tex_ember = make_painterly_gradient_tex("Tex_SconceEmber", "#3A160B", "#BD3E10", "#FFB336", brush_strength=0.14, seed=942)
    tex_flame = make_flame_card_alpha_tex("Tex_SconceFlameCard", size=256)

    m_bronze = ml.get("Mat_SconceBronze", image=tex_bronze, roughness=0.34, metallic=0.78, specular=0.60)
    m_gold = ml.get("Mat_SconceGold", "#F0BE52", roughness=0.24, metallic=0.88)
    m_ember = ml.get("Mat_SconceEmber", image=tex_ember, roughness=0.60, emission_image=tex_ember, emission_strength=1.5)
    m_flame = ml.get(
        "Mat_Sconce_flame",
        image=tex_flame,
        roughness=0.18,
        emission_image=tex_flame,
        emission_strength=2.5,
        alpha_cutoff=0.20,
        double_sided=True,
    )

    # 1. Ornate Forged Antique-Bronze Diamond-Crested Wall Backplate centered at (0, 0, 0)
    part.add_box((0.0, 0.018, 0.0), (0.18, 0.036, 0.44), mat=m_bronze)
    part.add_box((0.0, 0.032, 0.0), (0.16, 0.024, 0.16), mat=m_gold, rot=(0.0, math.pi * 0.25, 0.0))
    # Top & bottom pointed crest finials on backplate
    part.add_crystal((0.0, 0.018, 0.22), (0.0, 0.0, 1.0), 0.12, 0.055, m_bronze, sides=4)
    part.add_crystal((0.0, 0.018, -0.22), (0.0, 0.0, -1.0), 0.12, 0.055, m_bronze, sides=4)

    # 2. Graceful S-Scroll Forged Bronze Bracket Arm extending outward along +Y to Y=0.34m!
    arm_pts = [
        Vector((0.0, 0.03, -0.14)),
        Vector((0.0, 0.16, -0.10)),
        Vector((0.0, 0.28, -0.02)),
        Vector((0.0, 0.34, 0.09)),
    ]
    part.add_curved_strand(arm_pts, [0.028, 0.026, 0.024, 0.022], [0.022, 0.020, 0.018, 0.018], m_bronze, camber=0.0, profile_segs=4)
    # Upper delicate wrought scroll curl bracing the fire dish
    curl_pts = [
        Vector((0.0, 0.03, 0.08)),
        Vector((0.0, 0.15, 0.09)),
        Vector((0.0, 0.24, 0.04)),
        Vector((0.0, 0.30, 0.07)),
    ]
    part.add_curved_strand(curl_pts, [0.018, 0.016, 0.015, 0.015], [0.016, 0.014, 0.013, 0.013], m_gold, camber=0.0, profile_segs=4)

    # 3. Fluted Shallow Bronze Fire Dish (Y=0.34, Z=0.08..0.22) + Drop Finial + Glowing Ember Bed
    part.add_loft(
        [
            {"pos": (0.0, 0.34, 0.08), "rx": 0.07, "ry": 0.07},
            {"pos": (0.0, 0.34, 0.13), "rx": 0.15, "ry": 0.15, "scallop": 0.04, "scallop_freq": 8},
            {"pos": (0.0, 0.34, 0.19), "rx": 0.19, "ry": 0.19},
            {"pos": (0.0, 0.34, 0.16), "rx": 0.14, "ry": 0.14},
        ],
        m_bronze, segments=10, smooth=True,
    )
    part.add_crystal((0.0, 0.34, 0.08), (0.0, 0.0, -1.0), 0.10, 0.040, m_gold, sides=4)
    part.add_sphere((0.0, 0.34, 0.165), scale=(0.125, 0.125, 0.042), mat=m_ember, u_segs=8, v_rings=4)

    # 4. Three Crossed Subdivided Flame-Ribbon Cards (Mat_Sconce_flame, exact UV.y=0..1 for painterly_flame!)
    for idx, ang_deg in enumerate((0.0, 60.0, 120.0)):
        _add_flame_card(part, 0.0, 0.34, 0.16, 0.36 if idx == 0 else 0.31, 0.28 if idx == 0 else 0.24, math.radians(ang_deg), m_flame, rows=3, curve_amp=0.015 if idx % 2 == 0 else -0.014)

    part.to_object()
    return export_glb("kit_wall_sconce.glb", animated=False)
