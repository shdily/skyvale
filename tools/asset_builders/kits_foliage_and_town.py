"""
Phase 2 Upgraded Foliage, Town Architecture, Harbor Props & Knowledge Pedestal Kits (7 GLBs).
Uses shared hand-painted trim sheets & painterly foliage/bark atlases to keep draw calls
at only 2-3 surfaces per asset for @world-expansion's MultiMesh batching!
"""

import math
from mathutils import Vector, Euler
from .mesh_core import clear_scene, MaterialLib, MeshPart, export_glb
from .painterly_textures import (
    make_foliage_tex,
    make_leaf_card_alpha_tex,
    make_bark_tex,
    make_town_trim_sheet,
    TOWN_TRIM_UV,
    make_boat_trim_sheet,
    BOAT_TRIM_UV,
    make_castle_trim_sheet,
    CASTLE_TRIM_UV,
    make_pier_wood_tex,
    PIER_UV,
)


def _populate_leaf_cluster(part, center, radius_xyz, count, card_size, mat, seed=1, tilt_up=0.35):
    """
    Scatters layered intersecting botanical leaf-cluster alpha cards around a bough crown
    using Fibonacci-sphere + golden-angle offsets so the canopy looks lush & airy from EVERY angle!
    """
    cx, cy, cz = center
    rx, ry, rz = radius_xyz
    phi_g = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        u = (i + 0.5) / float(count)
        z_n = 1.0 - 2.0 * u
        r_xy = math.sqrt(max(0.0, 1.0 - z_n * z_n))
        th = phi_g * i + seed * 1.73
        nx = math.cos(th) * r_xy
        ny = math.sin(th) * r_xy
        nz = z_n
        # Slight radial depth jitter so cards interleave organically (no spherical shell seam!)
        jitter = 0.62 + 0.44 * (((i * 37 + seed * 13) % 17) / 16.0)
        pos = Vector((cx + nx * rx * jitter, cy + ny * ry * jitter, cz + nz * rz * jitter))
        # Tilt card normals slightly upward + varied roll so sunlight catches painterly clusters
        norm = Vector((nx, ny, nz + tilt_up)).normalized()
        roll = ((i * 29 + seed * 11) % 31) * 0.205
        sc = card_size * (0.82 + 0.36 * (((i * 19 + seed * 7) % 11) / 10.0))
        part.add_leaf_card(pos, sc, sc, norm, roll=roll, mat=mat, cup=0.16)
        # Add an intersecting cross-card on every 3rd position so there are ZERO thin edge-on views!
        if i % 3 == 0:
            cross_n = Vector((-ny, nx, 0.35)).normalized()
            part.add_leaf_card(pos, sc * 0.92, sc * 0.92, cross_n, roll=roll + 1.1, mat=mat, cup=0.12)


# =============================================================================
# 1. kit_tree_broadleaf.glb (~6.2m tall, 2 mats, painterly alpha-leaf cluster cards!)
# =============================================================================


def build_kit_tree_broadleaf():
    clear_scene()
    ml = MaterialLib()
    trunk_part = MeshPart("BroadleafTrunk")
    canopy_part = MeshPart("BroadleafCanopy")

    tex_bark = make_bark_tex("Tex_OakBark", "#4A2F1F", "#7E5438", "#4D8E4A", seed=301)
    tex_leaf = make_leaf_card_alpha_tex(
        "Tex_BroadleafCards",
        sunlit_hex="#C5EC59",
        mid_hex="#4EB354",
        deep_hex="#1E6942",
        accent_hex="#F7DF68",
        style="broadleaf",
        seed=302,
        size=512,
    )

    m_bark = ml.get("Tree_Bark", image=tex_bark, roughness=0.90, specular=0.12)
    m_leaf = ml.get("Tree_CanopyCards", image=tex_leaf, roughness=0.84, specular=0.10, alpha_cutoff=0.45)

    trunk_rings = [
        {"pos": (0.0, 0.0, 0.00), "rx": 0.56, "ry": 0.52, "scallop": 0.14, "scallop_freq": 5},
        {"pos": (0.03, 0.02, 0.55), "rx": 0.36, "ry": 0.35, "scallop": 0.06, "scallop_freq": 5},
        {"pos": (0.08, -0.04, 1.35), "rx": 0.28, "ry": 0.27},
        {"pos": (0.04, -0.08, 2.25), "rx": 0.24, "ry": 0.23},
        {"pos": (-0.02, -0.04, 3.15), "rx": 0.20, "ry": 0.19},
        {"pos": (-0.04, 0.02, 3.85), "rx": 0.14, "ry": 0.14},
    ]
    trunk_part.add_loft(trunk_rings, m_bark, segments=10)

    for ri in range(5):
        ang = (2.0 * math.pi * ri / 5.0) + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        trunk_part.add_curved_strand(
            [Vector((ca * 0.22, sa * 0.22, 0.58)), Vector((ca * 0.58, sa * 0.58, 0.22)), Vector((ca * 0.96, sa * 0.96, 0.04))],
            [0.16, 0.13, 0.04], [0.14, 0.10, 0.04], m_bark, camber=0.1, profile_segs=5,
        )

    boughs = [
        ((0.02, -0.05, 2.65), (0.95, 0.50, 3.70), (1.68, 0.86, 4.35)),
        ((0.00, -0.05, 2.75), (-0.92, 0.55, 3.75), (-1.62, 0.92, 4.40)),
        ((-0.02, -0.04, 2.90), (0.52, -0.98, 3.90), (0.96, -1.65, 4.45)),
        ((-0.02, -0.04, 3.00), (-0.68, -0.88, 4.00), (-1.28, -1.48, 4.55)),
        ((-0.03, 0.00, 3.25), (0.12, 0.20, 4.35), (0.05, 0.12, 5.10)),
    ]
    for p0, p1, p2 in boughs:
        trunk_part.add_curved_strand([Vector(p0), Vector(p1), Vector(p2)], [0.15, 0.10, 0.04], [0.14, 0.09, 0.04], m_bark, camber=0.05, profile_segs=5)

    # Lush denser painterly canopy built from larger overlapping sunlit emerald/gold leaf cards (<= 1,050 tris!)
    sub_crowns = [
        ((0.05, 0.10, 5.25), (1.50, 1.45, 1.08), 36, 1.88, 11),
        ((1.65, 0.82, 4.40), (1.40, 1.30, 0.98), 28, 1.76, 23),
        ((-1.60, 0.88, 4.45), (1.42, 1.32, 1.00), 28, 1.76, 37),
        ((0.95, -1.55, 4.45), (1.38, 1.36, 0.98), 28, 1.76, 49),
        ((-1.25, -1.42, 4.52), (1.36, 1.32, 0.98), 28, 1.76, 61),
        ((0.10, 1.48, 4.35), (1.30, 1.20, 0.92), 24, 1.70, 73),
        ((1.70, -0.45, 4.15), (1.22, 1.22, 0.90), 22, 1.66, 89),
        ((-1.68, -0.35, 4.18), (1.22, 1.22, 0.90), 22, 1.66, 97),
    ]
    for c_pos, c_rad, cnt, c_sz, sd in sub_crowns:
        _populate_leaf_cluster(canopy_part, c_pos, c_rad, cnt, c_sz, m_leaf, seed=sd, tilt_up=0.45)

    trunk_part.to_object()
    # Transferred spherical smooth normals from canopy heart -> luminous painterly painterly shading!
    canopy_part.to_object(radial_normal_center=(0.0, 0.0, 4.10), radial_blend=0.88)
    return export_glb("kit_tree_broadleaf.glb", animated=False)


# =============================================================================
# 2. kit_tree_pine.glb (~8.2m tall, 2 mats, feathery radiating pine-needle cards!)
# =============================================================================


def build_kit_tree_pine():
    clear_scene()
    ml = MaterialLib()
    trunk_part = MeshPart("PineTrunk")
    foliage_part = MeshPart("PineFoliage")

    tex_bark = make_bark_tex("Tex_PineBark", "#3E261C", "#664331", "#3B6E4C", seed=311)
    tex_pine = make_leaf_card_alpha_tex(
        "Tex_PineCards",
        sunlit_hex="#68CE7F",
        mid_hex="#2B875B",
        deep_hex="#15473E",
        accent_hex="#9CE88A",
        style="pine",
        seed=312,
        size=512,
    )

    m_bark = ml.get("Pine_Bark", image=tex_bark, roughness=0.90)
    m_pine = ml.get("Pine_CanopyCards", image=tex_pine, roughness=0.85, alpha_cutoff=0.42)

    trunk_part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.0), "rx": 0.42, "ry": 0.42, "scallop": 0.10, "scallop_freq": 5},
            {"pos": (0.0, 0.0, 1.4), "rx": 0.28, "ry": 0.28},
            {"pos": (0.02, -0.02, 4.4), "rx": 0.16, "ry": 0.16},
            {"pos": (0.0, 0.0, 7.6), "rx": 0.05, "ry": 0.05},
        ],
        m_bark, segments=9,
    )

    # 7 airy tiered whorls of drooping feathery pine-needle bough cards ascending to ~8.3m!
    tiers = [
        (1.95, 2.35, 16, 1.85, 0.0),
        (2.85, 2.08, 15, 1.72, 0.35),
        (3.75, 1.78, 14, 1.58, 0.70),
        (4.65, 1.48, 12, 1.44, 1.05),
        (5.55, 1.18, 11, 1.30, 1.40),
        (6.45, 0.85, 9, 1.12, 1.75),
        (7.35, 0.48, 7, 0.95, 2.10),
    ]
    for ti, (zt, rad, n_boughs, c_sz, phase) in enumerate(tiers):
        for bi in range(n_boughs):
            ang = phase + (2.0 * math.pi * bi / n_boughs) + (((bi * 7 + ti * 3) % 5) - 2) * 0.06
            ca, sa = math.cos(ang), math.sin(ang)
            # Outer drooping pine bough card
            r_mid = rad * 0.62
            p_out = Vector((ca * r_mid, sa * r_mid, zt - 0.18))
            n_out = Vector((ca * 0.55, sa * 0.55, 0.84)).normalized()
            foliage_part.add_leaf_card(p_out, c_sz, c_sz * 0.90, n_out, roll=ang, mat=m_pine, cup=0.20)
            # Crossed vertical volume card so pine tier reads full from side & below
            if bi % 2 == 0:
                p_in = Vector((ca * rad * 0.36, sa * rad * 0.36, zt + 0.16))
                n_in = Vector((-sa * 0.65, ca * 0.65, 0.75)).normalized()
                foliage_part.add_leaf_card(p_in, c_sz * 0.88, c_sz * 0.85, n_in, roll=ang + 0.8, mat=m_pine, cup=0.14)
    # Crisp feathery conifer leader tip at top (Z=8.2m)
    _populate_leaf_cluster(foliage_part, (0.0, 0.0, 7.95), (0.38, 0.38, 0.48), 10, 0.88, m_pine, seed=319, tilt_up=0.7)

    trunk_part.to_object()
    foliage_part.to_object(radial_normal_center=(0.0, 0.0, 3.60), radial_blend=0.75)
    return export_glb("kit_tree_pine.glb", animated=False)


# =============================================================================
# 3. kit_tree_cherry.glb (~5.6m tall, 2 mats, airy weeping sakura blossom cards!)
# =============================================================================


def build_kit_tree_cherry():
    clear_scene()
    ml = MaterialLib()
    trunk_part = MeshPart("CherryTrunk")
    blossom_part = MeshPart("CherryBlossoms")

    tex_bark = make_bark_tex("Tex_CherryBark", "#2B1C21", "#4F363C", "#5E7D54", seed=321)
    tex_sakura = make_leaf_card_alpha_tex(
        "Tex_SakuraCards",
        sunlit_hex="#FFF4F8",
        mid_hex="#FFA8CD",
        deep_hex="#DC6296",
        accent_hex="#FFE08A",
        style="cherry",
        seed=322,
        size=512,
    )

    m_bark = ml.get("Cherry_Bark", image=tex_bark, roughness=0.88)
    m_sakura = ml.get("Cherry_BlossomCards", image=tex_sakura, roughness=0.80, alpha_cutoff=0.42)

    trunk_part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.00), "rx": 0.48, "ry": 0.46, "scallop": 0.12, "scallop_freq": 5},
            {"pos": (0.14, 0.06, 0.65), "rx": 0.31, "ry": 0.30},
            {"pos": (0.34, 0.10, 1.55), "rx": 0.24, "ry": 0.23, "rot": (0.0, 0.18, 0.0)},
            {"pos": (0.38, 0.04, 2.40), "rx": 0.20, "ry": 0.19, "rot": (0.0, 0.05, 0.0)},
            {"pos": (0.18, -0.02, 3.25), "rx": 0.15, "ry": 0.15, "rot": (0.0, -0.15, 0.0)},
        ],
        m_bark, segments=10,
    )
    for ri in range(4):
        ang = (2.0 * math.pi * ri / 4.0) + 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        trunk_part.add_curved_strand([Vector((ca * 0.20, sa * 0.20, 0.45)), Vector((ca * 0.52, sa * 0.52, 0.18)), Vector((ca * 0.85, sa * 0.85, 0.03))], [0.14, 0.10, 0.04], [0.12, 0.08, 0.03], m_bark, camber=0.1, profile_segs=5)
    for p0, p1, p2 in (
        ((0.32, 0.05, 2.45), (1.15, 0.55, 3.30), (1.95, 0.88, 3.35)),
        ((0.26, 0.02, 2.65), (-0.75, 0.72, 3.55), (-1.62, 1.15, 3.60)),
        ((0.22, 0.00, 2.80), (0.65, -0.95, 3.65), (1.38, -1.52, 3.55)),
        ((0.18, -0.02, 2.95), (-0.88, -0.75, 3.80), (-1.58, -1.20, 3.70)),
    ):
        trunk_part.add_curved_strand([Vector(p0), Vector(p1), Vector(p2)], [0.14, 0.09, 0.04], [0.13, 0.08, 0.04], m_bark, camber=0.05, profile_segs=5)

    # Lush weeping sakura blossom canopy + hanging curtain tassels (matching mirror-bank-1080p.png, <= 1,050 tris!)
    sakura_crowns = [
        ((0.10, 0.00, 4.78), (1.50, 1.46, 0.92), 34, 1.76, 13),
        ((1.92, 0.86, 3.65), (1.38, 1.28, 1.05), 26, 1.68, 29),
        ((-1.60, 1.12, 3.78), (1.38, 1.30, 1.05), 26, 1.68, 41),
        ((1.35, -1.52, 3.70), (1.34, 1.30, 1.02), 26, 1.68, 53),
        ((-1.52, -1.22, 3.84), (1.32, 1.28, 1.02), 26, 1.68, 67),
        ((0.15, 1.56, 3.92), (1.28, 1.18, 0.96), 22, 1.64, 79),
        ((0.05, -0.95, 4.35), (1.22, 1.22, 0.88), 20, 1.60, 83),
    ]
    for c_pos, c_rad, cnt, c_sz, sd in sakura_crowns:
        _populate_leaf_cluster(blossom_part, c_pos, c_rad, cnt, c_sz, m_sakura, seed=sd, tilt_up=0.25)
    # Iconic vertical hanging weeping sakura blossom curtains draping down around umbrella perimeter!
    for wi in range(18):
        ang = (2.0 * math.pi * wi / 18.0) + 0.12
        ca, sa = math.cos(ang), math.sin(ang)
        r_drape = 1.95 + (wi % 3) * 0.28
        z_drape = 2.75 + (wi % 2) * 0.35
        pos = Vector((0.10 + ca * r_drape, sa * r_drape, z_drape))
        # Outward-facing vertical weeping drape + crossed card
        blossom_part.add_leaf_card(pos, 1.15, 1.75, Vector((ca, sa, 0.12)), roll=0.0, mat=m_sakura, cup=0.14)
        if wi % 2 == 0:
            blossom_part.add_leaf_card(pos, 1.05, 1.65, Vector((-sa, ca, 0.10)), roll=0.0, mat=m_sakura, cup=0.10)

    trunk_part.to_object()
    blossom_part.to_object(radial_normal_center=(0.10, 0.00, 3.55), radial_blend=0.88)
    return export_glb("kit_tree_cherry.glb", animated=False)


# =============================================================================
# 4. kit_town_house.glb (2 materials total! Trim sheet + glowing amber windows)
# =============================================================================


def build_kit_town_house():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("TownHouse")

    tex_trim = make_town_trim_sheet("Tex_TownTrim", size=512)
    m_trim = ml.get("Mat_TownTrim", image=tex_trim, roughness=0.78, specular=0.22)
    m_glow = ml.get("Mat_AmberWindow", "#FFD275", roughness=0.16, emission_hex="#FFB845", emission_strength=2.4)

    U = TOWN_TRIM_UV

    # 1. Grounded dressed-stone plinth + deep -1.85m hillside/coastal masonry skirt (ZERO slope floating!)
    part.add_box((0.0, -0.15, 0.35), (7.65, 6.45, 0.70), mat=m_trim, bevel=0.05, uv_rect=U["stone"])
    part.add_box((0.0, -0.15, -0.92), (7.80, 6.60, 1.88), mat=m_trim, bevel=0.04, uv_rect=U["stone"])
    # Porch stone sub-foundation skirt descending to -1.85m as well!
    part.add_box((0.0, 3.62, -0.92), (3.72, 1.72, 1.88), mat=m_trim, bevel=0.03, uv_rect=U["stone"])
    # 2. Warm painted cream stucco main walls
    part.add_box((0.0, -0.15, 2.35), (7.20, 6.00, 3.30), mat=m_trim, uv_rect=U["stucco"])

    # 3. Half-timber exterior framing beams + diagonal storybook corner braces!
    for sx in (-3.62, 0.0, 3.62):
        for sy in (-3.16, 2.86):
            part.add_box((sx, sy, 2.35), (0.24, 0.24, 3.36), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
    for sx in (-3.62, 3.62):
        part.add_box((sx, -0.15, 2.35), (0.24, 0.24, 3.36), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
    for zb in (0.76, 2.40, 3.96):
        part.add_box((0.0, 2.86, zb), (7.48, 0.22, 0.22), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
        part.add_box((0.0, -3.16, zb), (7.48, 0.22, 0.22), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
        part.add_box((-3.62, -0.15, zb), (0.22, 6.26, 0.22), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
        part.add_box((3.62, -0.15, zb), (0.22, 6.26, 0.22), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
    # Diagonal timber knee braces under upper belt course (authentic European/Skyvale cottage!)
    for sx in (-3.15, 3.15):
        s_dir = 1.0 if sx > 0 else -1.0
        part.add_box((sx, 2.86, 3.45), (0.16, 0.18, 1.15), mat=m_trim, rot=(0.0, s_dir * 0.68, 0.0), uv_rect=U["timber"])
        part.add_box((sx, -3.16, 3.45), (0.16, 0.18, 1.15), mat=m_trim, rot=(0.0, s_dir * 0.68, 0.0), uv_rect=U["timber"])

    # 4. Triangular cream gable walls mapped into stucco UV cell
    u0, v0, u1, v1 = U["stucco"]
    for sy in (-3.05, 2.75):
        vf = [
            part.bm.verts.new(Vector((-3.6, sy + 0.10, 4.00))),
            part.bm.verts.new(Vector((3.6, sy + 0.10, 4.00))),
            part.bm.verts.new(Vector((0.0, sy + 0.10, 6.85))),
        ]
        vb = [
            part.bm.verts.new(Vector((-3.6, sy - 0.10, 4.00))),
            part.bm.verts.new(Vector((3.6, sy - 0.10, 4.00))),
            part.bm.verts.new(Vector((0.0, sy - 0.10, 6.85))),
        ]
        gfaces = [
            part.bm.faces.new((vf[0], vf[1], vf[2])),
            part.bm.faces.new((vb[2], vb[1], vb[0])),
            part.bm.faces.new((vf[0], vf[2], vb[2], vb[0])),
            part.bm.faces.new((vf[1], vb[1], vb[2], vf[2])),
            part.bm.faces.new((vf[0], vb[0], vb[1], vf[1])),
        ]
        for f in gfaces:
            for lp in f.loops:
                tu = (lp.vert.co.x + 3.6) / 7.2
                tv = (lp.vert.co.z - 4.0) / 2.85
                lp[part.uv_layer].uv = (u0 + (u1 - u0) * max(0.0, min(1.0, tu)), v0 + (v1 - v0) * max(0.0, min(1.0, tv)))
        part._register_verts(vf + vb, None)
        part._set_faces_mat(gfaces, m_trim, smooth=False)

    # 5. Pitched Cobalt-Blue Hand-Painted Shingled Roof + Terracotta Ridge & Layered Tile Trim
    slope_ang = math.atan2(2.85, 3.60)
    roof_len = math.hypot(3.60, 2.85) + 0.98
    for s in (-1, 1):
        part.add_box((s * 2.15, -0.15, 5.38), (roof_len, 7.28, 0.28), mat=m_trim, rot=(0.0, s * slope_ang, 0.0), bevel=0.04, uv_rect=U["roof_blue"])
        # Layered roof shingle step courses for tactile silhouette!
        for ti in range(4):
            u = (ti + 0.5) / 4.0
            rx = s * (0.55 + u * 3.35)
            rz = 6.72 - u * 2.65
            part.add_box((rx, -0.15, rz), (0.82, 7.34, 0.09), mat=m_trim, rot=(0.0, s * slope_ang, 0.0), bevel=0.02, uv_rect=U["roof_blue"])
        for sy in (-3.68, 3.38):
            part.add_box((s * 2.15, sy, 5.26), (roof_len + 0.16, 0.18, 0.26), mat=m_trim, rot=(0.0, s * slope_ang, 0.0), bevel=0.02, uv_rect=U["timber"])
    # Carved timber roof brackets under eaves
    for sy in (-2.6, -0.15, 2.3):
        for s in (-1, 1):
            part.add_box((s * 3.85, sy, 3.72), (0.55, 0.18, 0.28), mat=m_trim, rot=(0.0, s * 0.5, 0.0), uv_rect=U["timber"])
    part.add_box((0.0, -0.15, 6.96), (0.58, 7.52, 0.34), mat=m_trim, bevel=0.06, uv_rect=U["roof_terra"])
    # Stone chimney + terracotta crown
    part.add_box((2.15, -1.65, 5.75), (1.05, 1.05, 3.10), mat=m_trim, bevel=0.06, uv_rect=U["stone"])
    part.add_box((2.15, -1.65, 7.36), (1.30, 1.30, 0.24), mat=m_trim, bevel=0.04, uv_rect=U["roof_terra"])

    # 6. Cozy Wooden Front Porch (+Y -> Godot -Z) with Steps, Posts, Awning & Hanging Porch Lantern!
    part.add_box((0.0, 3.55, 0.32), (3.65, 1.58, 0.64), mat=m_trim, bevel=0.03, uv_rect=U["porch_wood"])
    part.add_box((0.0, 4.48, 0.20), (1.88, 0.42, 0.40), mat=m_trim, bevel=0.02, uv_rect=U["porch_wood"])
    part.add_box((0.0, 4.86, 0.10), (1.88, 0.40, 0.20), mat=m_trim, bevel=0.02, uv_rect=U["porch_wood"])
    for sx in (-1.62, 1.62):
        part.add_box((sx, 4.18, 1.85), (0.20, 0.20, 2.55), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
        part.add_box((sx * 0.72, 4.18, 1.25), (0.95, 0.10, 0.10), mat=m_trim, uv_rect=U["timber"])
    part.add_box((0.0, 3.65, 3.30), (4.00, 1.98, 0.18), mat=m_trim, rot=(0.24, 0.0, 0.0), bevel=0.03, uv_rect=U["roof_terra"])
    # Hanging brass porch lantern glowing warmly over entrance!
    part.add_box((0.0, 4.15, 2.86), (0.24, 0.24, 0.32), mat=m_glow, bevel=0.03)
    part.add_box((0.0, 4.15, 3.06), (0.30, 0.30, 0.10), mat=m_trim, uv_rect=U["timber"])

    # 7. Front Timber Door + Brass Handle
    part.add_box((0.0, 2.90, 1.78), (1.24, 0.16, 2.20), mat=m_trim, bevel=0.03, uv_rect=U["timber"])
    part.add_box((0.0, 2.92, 2.86), (1.42, 0.22, 0.18), mat=m_trim, bevel=0.02, uv_rect=U["timber"])
    part.add_sphere((0.42, 3.01, 1.68), scale=(0.06, 0.06, 0.06), mat=m_trim, u_segs=8, v_rings=6, uv_rect=U["brass_door"])

    # 8. Warm Glowing Amber Mullioned Windows + Painted Flower Boxes
    def add_window(pos, rot_z=0.0, w=1.08, h=1.22, has_flowers=True):
        c = Vector(pos)
        rm = Euler((0.0, 0.0, rot_z), "XYZ").to_matrix()
        part.add_box(c, (w + 0.22, 0.20, h + 0.22), mat=m_trim, rot=(0.0, 0.0, rot_z), bevel=0.02, uv_rect=U["timber"])
        part.add_box(c + rm @ Vector((0.0, 0.03, 0.0)), (w, 0.14, h), mat=m_glow, rot=(0.0, 0.0, rot_z))
        part.add_box(c + rm @ Vector((0.0, 0.09, 0.0)), (0.08, 0.08, h), mat=m_trim, rot=(0.0, 0.0, rot_z), uv_rect=U["timber"])
        part.add_box(c + rm @ Vector((0.0, 0.09, 0.0)), (w, 0.08, 0.08), mat=m_trim, rot=(0.0, 0.0, rot_z), uv_rect=U["timber"])
        if has_flowers:
            sill = c + rm @ Vector((0.0, 0.18, -h * 0.5 - 0.14))
            part.add_box(sill, (w + 0.26, 0.28, 0.22), mat=m_trim, rot=(0.0, 0.0, rot_z), bevel=0.02, uv_rect=U["porch_wood"])
            for fx in (-0.30, 0.0, 0.30):
                fp = sill + rm @ Vector((fx, 0.02, 0.16))
                part.add_icosphere(fp, scale=(0.17, 0.15, 0.13), subdivisions=1, mat=m_trim, smooth=True, uv_rect=U["flower_leaf"])

    add_window((-2.25, 2.90, 2.05), 0.0, has_flowers=True)
    add_window((2.25, 2.90, 2.05), 0.0, has_flowers=True)
    add_window((0.0, 2.90, 5.15), 0.0, w=0.95, h=1.05, has_flowers=False)
    add_window((-3.64, -1.45, 2.05), math.pi * 0.5, has_flowers=True)
    add_window((-3.64, 1.05, 2.05), math.pi * 0.5, has_flowers=True)
    add_window((3.64, -1.45, 2.05), -math.pi * 0.5, has_flowers=True)
    add_window((3.64, 1.05, 2.05), -math.pi * 0.5, has_flowers=True)
    add_window((0.0, -3.20, 5.15), math.pi, w=0.95, h=1.05, has_flowers=False)

    part.to_object()
    return export_glb("kit_town_house.glb", animated=False)


# =============================================================================
# 5. kit_harbor_lamp.glb (2 mats: heavy carved oak post + warm glowing hanging lantern!)
# =============================================================================


def build_kit_harbor_lamp():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("HarborLamp")

    tex_trim = make_town_trim_sheet("Tex_LampTrim", size=256)
    m_trim = ml.get("Mat_LampTrim", image=tex_trim, roughness=0.74)
    m_glass = ml.get("Mat_LampAmberGlow", "#FFD466", roughness=0.14, emission_hex="#FFB830", emission_strength=3.4)
    U = TOWN_TRIM_UV

    # Heavy grounded stone collar plinth (Z=0..0.38)
    part.add_box((0.0, 0.0, 0.19), (0.48, 0.48, 0.38), mat=m_trim, bevel=0.05, uv_rect=U["stone"])
    # Thick carved square warm-oak timber post matching quay-water-1080p.png (Z=0.34..3.52)
    part.add_box((0.0, 0.0, 1.92), (0.28, 0.28, 3.16), mat=m_trim, bevel=0.03, uv_rect=U["porch_wood"])
    part.add_box((0.0, 0.0, 3.55), (0.36, 0.36, 0.14), mat=m_trim, bevel=0.03, uv_rect=U["timber"])
    # Projecting heavy square timber cross-arm extending forward (+Y -> Godot -Z)
    part.add_box((0.0, 0.48, 3.24), (0.18, 1.12, 0.18), mat=m_trim, bevel=0.025, uv_rect=U["porch_wood"])
    # Sturdy diagonal wooden knee brace under cross-arm
    part.add_box((0.0, 0.34, 2.84), (0.14, 0.72, 0.14), mat=m_trim, rot=(0.76, 0.0, 0.0), bevel=0.02, uv_rect=U["timber"])
    # Brass collar bands around post
    for zb in (0.48, 2.48):
        part.add_box((0.0, 0.0, zb), (0.31, 0.31, 0.10), mat=m_trim, bevel=0.015, uv_rect=U["brass_door"])

    # Oversized warm golden hexagonal hanging lantern (centered at Y=0.88, Z=2.34..3.12!)
    ly = 0.88
    # Hanging chain link
    part.add_box((0.0, ly, 3.10), (0.06, 0.06, 0.18), mat=m_trim, uv_rect=U["timber"])
    # Peaked bronze/timber lantern roof hood
    part.add_loft(
        [{"pos": (0.0, ly, 2.86), "rx": 0.32, "ry": 0.32}, {"pos": (0.0, ly, 3.00), "rx": 0.18, "ry": 0.18}, {"pos": (0.0, ly, 3.08), "rx": 0.04, "ry": 0.04}],
        m_trim, segments=6, smooth=False, uv_rect=U["timber"],
    )
    # Warm glowing golden hexagonal lantern glass body
    part.add_loft(
        [{"pos": (0.0, ly, 2.38), "rx": 0.19, "ry": 0.19}, {"pos": (0.0, ly, 2.86), "rx": 0.24, "ry": 0.24}],
        m_glass, segments=6, smooth=False,
    )
    # 6 lantern corner ribs
    for ci in range(6):
        ang = 2.0 * math.pi * ci / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        part.add_curved_strand(
            [Vector((ca * 0.20, ly + sa * 0.20, 2.36)), Vector((ca * 0.25, ly + sa * 0.25, 2.86))],
            [0.020, 0.020], [0.020, 0.020], m_trim, camber=0.0, profile_segs=4, uv_rect=U["timber"],
        )
    # Tapered bottom bronze finial
    part.add_loft(
        [{"pos": (0.0, ly, 2.38), "rx": 0.23, "ry": 0.23}, {"pos": (0.0, ly, 2.24), "rx": 0.12, "ry": 0.12}, {"pos": (0.0, ly, 2.12), "rx": 0.02, "ry": 0.02}],
        m_trim, segments=6, smooth=False, uv_rect=U["timber"],
    )

    part.to_object()
    return export_glb("kit_harbor_lamp.glb", animated=False)


# =============================================================================
# 6. kit_sailboat.glb (<=3,500 tris, 2 mats! Hero Twin-Masted Storybook Ship!)
#    Matches quay-ship-1080p.png: teal & oak hull, balustrade rails, glowing
#    mullioned aft cabin windows, twin masts + shroud ladders, twin trimmed sails!
# =============================================================================


def build_kit_sailboat():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("HarborSailboat")

    tex_boat = make_boat_trim_sheet("Tex_BoatTrim", size=512)
    m_boat = ml.get("Mat_BoatTrim", image=tex_boat, roughness=0.70, specular=0.24)
    m_glow = ml.get("Mat_BoatCabinGlow", "#FFD46E", roughness=0.14, emission_hex="#FFC042", emission_strength=2.8)
    U = BOAT_TRIM_UV

    # 1. Sculpted Planked Oak Lower Hull (Length ~12.5m, waterline base Z=0.0)
    hull_rings = [
        {"pos": (0.0, -5.6, 1.38), "rx": 1.36, "ry": 0.90, "rot": (1.57, 0.0, 0.0), "super_p": 2.6},
        {"pos": (0.0, -3.8, 1.22), "rx": 1.78, "ry": 1.08, "rot": (1.57, 0.0, 0.0), "super_p": 2.4},
        {"pos": (0.0, -1.0, 1.15), "rx": 2.02, "ry": 1.16, "rot": (1.57, 0.0, 0.0), "super_p": 2.3},
        {"pos": (0.0, 1.8, 1.22), "rx": 1.72, "ry": 1.06, "rot": (1.57, 0.0, 0.0), "super_p": 2.2},
        {"pos": (0.0, 4.2, 1.44), "rx": 0.96, "ry": 0.94, "rot": (1.42, 0.0, 0.0), "super_p": 2.0},
        {"pos": (0.0, 5.8, 1.78), "rx": 0.22, "ry": 0.66, "rot": (1.18, 0.0, 0.0), "super_p": 2.0},
    ]
    part.add_loft(hull_rings, m_boat, segments=14, uv_rect=U["hull_wood"])

    # Signature Teal-Azure Upper Sheer Strake Band wrapping both sides of hull (quay-ship-1080p.png!)
    sheer_rings = [
        {"pos": (0.0, -5.55, 2.02), "rx": 1.40, "ry": 0.36, "rot": (1.57, 0.0, 0.0), "super_p": 2.8},
        {"pos": (0.0, -3.75, 1.96), "rx": 1.82, "ry": 0.36, "rot": (1.57, 0.0, 0.0), "super_p": 2.5},
        {"pos": (0.0, -1.00, 1.92), "rx": 2.06, "ry": 0.36, "rot": (1.57, 0.0, 0.0), "super_p": 2.4},
        {"pos": (0.0, 1.80, 1.98), "rx": 1.76, "ry": 0.36, "rot": (1.57, 0.0, 0.0), "super_p": 2.3},
        {"pos": (0.0, 4.15, 2.15), "rx": 1.00, "ry": 0.34, "rot": (1.46, 0.0, 0.0), "super_p": 2.1},
        {"pos": (0.0, 5.75, 2.35), "rx": 0.24, "ry": 0.28, "rot": (1.28, 0.0, 0.0), "super_p": 2.0},
    ]
    part.add_loft(sheer_rings, m_boat, segments=14, uv_rect=U["hull_teal"])

    # Dark keel & stern rudder touching Z=0.0
    part.add_box((0.0, -0.2, 0.30), (0.30, 9.8, 0.60), mat=m_boat, bevel=0.03, uv_rect=U["keel_dark"])
    part.add_box((0.0, -5.85, 0.72), (0.18, 1.05, 1.34), mat=m_boat, bevel=0.02, uv_rect=U["keel_dark"])

    # Planked Main Deck
    part.add_loft(
        [
            {"pos": (0.0, -5.4, 2.22), "rx": 1.34, "ry": 0.14, "rot": (1.57, 0.0, 0.0)},
            {"pos": (0.0, -1.0, 2.16), "rx": 1.98, "ry": 0.14, "rot": (1.57, 0.0, 0.0)},
            {"pos": (0.0, 3.6, 2.24), "rx": 1.02, "ry": 0.14, "rot": (1.57, 0.0, 0.0)},
            {"pos": (0.0, 5.5, 2.40), "rx": 0.20, "ry": 0.12, "rot": (1.57, 0.0, 0.0)},
        ],
        m_boat, segments=12, uv_rect=U["deck_wood"],
    )

    # Carved Wooden Balustrade Deck Railings + Gold Sheer Stripe (quay-ship-1080p.png!)
    rail_y_pts = [(-5.4, 1.36, 2.66), (-3.5, 1.78, 2.58), (-1.0, 2.00, 2.56), (1.8, 1.72, 2.60), (4.0, 0.98, 2.74), (5.5, 0.22, 2.90)]
    for s in (-1, 1):
        rpts = [Vector((s * rx, ry, rz)) for (ry, rx, rz) in rail_y_pts]
        part.add_curved_strand(rpts, [0.09] * len(rpts), [0.11] * len(rpts), m_boat, camber=0.0, profile_segs=4, uv_rect=U["keel_dark"])
        spts = [p + Vector((s * 0.06, 0.0, -0.42)) for p in rpts]
        part.add_curved_strand(spts, [0.05] * len(spts), [0.06] * len(spts), m_boat, camber=0.0, profile_segs=4, uv_rect=U["gold_trim"])
        # Vertical railing stanchion posts along both gunwales
        for ry, rx, rz in rail_y_pts[:-1]:
            part.add_box((s * rx, ry, rz - 0.22), (0.10, 0.10, 0.44), mat=m_boat, uv_rect=U["keel_dark"])

    # 2. Aft Captain's Cabin with Warm Glowing Mullioned Lattice Windows & Quarterdeck Lantern!
    part.add_box((0.0, -3.75, 2.98), (2.48, 3.15, 1.38), mat=m_boat, bevel=0.05, uv_rect=U["hull_wood"])
    part.add_box((0.0, -3.75, 3.72), (2.72, 3.38, 0.16), mat=m_boat, bevel=0.03, uv_rect=U["deck_wood"])
    # Cabin roof safety railing posts + rail
    for s in (-1, 1):
        part.add_box((s * 1.24, -3.75, 4.12), (0.09, 3.15, 0.09), mat=m_boat, uv_rect=U["keel_dark"])
        for py in (-5.1, -3.75, -2.4):
            part.add_box((s * 1.24, py, 3.94), (0.09, 0.09, 0.36), mat=m_boat, uv_rect=U["keel_dark"])
        # Warm glowing multi-pane lattice cabin windows on port & starboard sides (quay-ship-1080p.png!)
        part.add_box((s * 1.26, -3.75, 3.04), (0.08, 2.15, 0.56), mat=m_glow)
        for wy in (-4.45, -3.98, -3.52, -3.05):
            part.add_box((s * 1.30, wy, 3.04), (0.06, 0.07, 0.60), mat=m_boat, uv_rect=U["keel_dark"])
        part.add_box((s * 1.30, -3.75, 3.04), (0.06, 2.22, 0.07), mat=m_boat, uv_rect=U["keel_dark"])
    # Front cabin door + warm transom window + quarterdeck brass lantern
    part.add_box((0.0, -2.16, 2.86), (0.86, 0.10, 1.15), mat=m_boat, uv_rect=U["keel_dark"])
    part.add_box((0.0, -2.15, 3.38), (0.76, 0.08, 0.22), mat=m_glow)
    part.add_box((0.92, -2.35, 4.15), (0.24, 0.24, 0.34), mat=m_glow, bevel=0.02)
    part.add_box((0.92, -2.35, 4.38), (0.30, 0.30, 0.08), mat=m_boat, uv_rect=U["keel_dark"])

    # 3. Twin Tall Timber Masts (Main Mast forward + Aft Mizzen Mast) + Yardarms + Bowsprit!
    # Main Mast (Y = +1.35, height to Z = 10.6m)
    part.add_loft([{"pos": (0.0, 1.35, 2.10), "rx": 0.24, "ry": 0.24}, {"pos": (0.0, 1.35, 6.40), "rx": 0.18, "ry": 0.18}, {"pos": (0.0, 1.35, 10.60), "rx": 0.10, "ry": 0.10}], m_boat, segments=8, uv_rect=U["keel_dark"])
    part.add_box((0.0, 1.62, 8.85), (5.00, 0.16, 0.16), mat=m_boat, uv_rect=U["keel_dark"])
    part.add_box((0.0, 1.62, 4.65), (5.50, 0.18, 0.18), mat=m_boat, uv_rect=U["keel_dark"])
    # Aft Mizzen Mast (Y = -2.95, height to Z = 8.4m)
    part.add_loft([{"pos": (0.0, -2.95, 3.65), "rx": 0.18, "ry": 0.18}, {"pos": (0.0, -2.95, 8.40), "rx": 0.09, "ry": 0.09}], m_boat, segments=8, uv_rect=U["keel_dark"])
    part.add_box((0.0, -2.72, 7.25), (3.80, 0.14, 0.14), mat=m_boat, uv_rect=U["keel_dark"])
    part.add_box((0.0, -2.72, 4.45), (4.10, 0.15, 0.15), mat=m_boat, uv_rect=U["keel_dark"])
    # Bowsprit spar
    part.add_curved_strand([Vector((0.0, 4.8, 2.40)), Vector((0.0, 6.5, 3.05)), Vector((0.0, 7.8, 3.55))], [0.14, 0.10, 0.05], [0.14, 0.10, 0.05], m_boat, camber=0.0, profile_segs=6, uv_rect=U["keel_dark"])

    # Angled Shroud Rope Ladders (Ratlines) climbing both sides of Main Mast (quay-ship-1080p.png!)
    for s in (-1, 1):
        for dy in (-0.32, 0.32):
            part.add_curved_strand([Vector((s * 1.82, 1.35 + dy, 2.55)), Vector((s * 0.18, 1.35 + dy * 0.35, 8.90))], [0.032, 0.028], [0.032, 0.028], m_boat, camber=0.0, profile_segs=4, uv_rect=U["rope_brass"])
        # Horizontal rope ladder rungs
        for ri in range(1, 7):
            u = ri / 7.0
            rx = s * (1.82 * (1.0 - u) + 0.18 * u)
            rz = 2.55 * (1.0 - u) + 8.90 * u
            span_y = 0.64 * (1.0 - u * 0.65)
            part.add_box((rx, 1.35, rz), (0.04, span_y, 0.04), mat=m_boat, uv_rect=U["rope_brass"])
        # Stay ropes linking mast tops
        part.add_curved_strand([Vector((0.0, 1.35, 10.2)), Vector((0.0, -2.95, 8.1))], [0.03, 0.03], [0.03, 0.03], m_boat, camber=0.0, profile_segs=4, uv_rect=U["rope_brass"])
    part.add_curved_strand([Vector((0.0, 1.35, 10.2)), Vector((0.0, 7.6, 3.50))], [0.03, 0.03], [0.03, 0.03], m_boat, camber=0.0, profile_segs=4, uv_rect=U["rope_brass"])

    # 4. Twin Billowing Trimmed Cream Square Sails!
    # Main Sail (with bold rising sun & turquoise waves emblem + teal/gold border!)
    def _add_square_sail(y_base, z_top, z_bot, w_top, w_bot, billow, uv_r):
        rows, cols = 6, 7
        grid = []
        for r in range(rows):
            v = r / float(rows - 1)
            z = z_top * (1.0 - v) + z_bot * v
            hw = (w_top * (1.0 - v) + w_bot * v) * 0.5
            bv = math.sin(v * math.pi)
            row = []
            for c in range(cols):
                u = (c / float(cols - 1)) * 2.0 - 1.0
                row.append(Vector((u * hw, y_base + bv * math.cos(u * math.pi * 0.5) * billow, z)))
            grid.append(row)
        part.add_thick_sheet(grid, thickness=0.055, mat=m_boat, uv_rect=uv_r)

    _add_square_sail(1.66, 8.82, 4.68, 4.65, 5.15, 1.25, U["sail_emblem"])
    _add_square_sail(-2.68, 7.22, 4.48, 3.55, 3.85, 0.92, U["sail_plain"])

    # Fluttering masthead teal/gold pennant at top of main mast
    pen_grid = []
    for r in range(3):
        v = r / 2.0
        pen_grid.append([Vector((math.sin((c / 5.0) * math.pi * 2.0) * 0.14 * (c / 5.0), 1.35 - (c / 5.0) * 2.1, 10.45 - (v - 0.5) * (0.50 * (1.0 - 0.80 * (c / 5.0))))) for c in range(6)])
    part.add_thick_sheet(pen_grid, thickness=0.03, mat=m_boat, uv_rect=U["hull_teal"])

    part.to_object()
    return export_glb("kit_sailboat.glb", animated=False)


# =============================================================================
# 7. kit_knowledge_pedestal.glb (3 materials: carved masonry + gold + cyan prism)
# =============================================================================


def build_kit_knowledge_pedestal():
    clear_scene()
    ml = MaterialLib()
    base_part = MeshPart("PedestalDais")
    ring_part = MeshPart("AstrolabeRings")
    prism_part = MeshPart("PrismCore")

    tex_stone = make_castle_trim_sheet("Tex_PedStone", size=512)
    m_stone = ml.get("Mat_PedStone", image=tex_stone, roughness=0.72, specular=0.25)
    m_gold = ml.get("Mat_PedGold", "#F5BE49", roughness=0.22, metallic=0.90, specular=0.70)
    m_cyan = ml.get("Mat_PedCyan", "#3BF5FF", roughness=0.08, specular=0.85, emission_hex="#35F2FF", emission_strength=3.0)
    U = CASTLE_TRIM_UV

    base_part.add_loft([{"pos": (0.0, 0.0, 0.00), "rx": 1.48, "ry": 1.48}, {"pos": (0.0, 0.0, 0.22), "rx": 1.42, "ry": 1.42}], m_stone, segments=8, smooth=False, uv_rect=U["dark_stone"])
    base_part.add_loft([{"pos": (0.0, 0.0, 0.22), "rx": 1.24, "ry": 1.24}, {"pos": (0.0, 0.0, 0.44), "rx": 1.18, "ry": 1.18}], m_stone, segments=8, smooth=False, uv_rect=U["limestone"])
    base_part.add_loft([{"pos": (0.0, 0.0, 0.43), "rx": 1.05, "ry": 1.05}, {"pos": (0.0, 0.0, 0.47), "rx": 1.02, "ry": 1.02}], m_cyan, segments=16)
    base_part.add_loft(
        [{"pos": (0.0, 0.0, 0.44), "rx": 0.62, "ry": 0.62}, {"pos": (0.0, 0.0, 0.68), "rx": 0.44, "ry": 0.44}, {"pos": (0.0, 0.0, 1.32), "rx": 0.36, "ry": 0.36}, {"pos": (0.0, 0.0, 1.54), "rx": 0.54, "ry": 0.54}, {"pos": (0.0, 0.0, 1.66), "rx": 0.48, "ry": 0.48}],
        m_stone, segments=8, smooth=False, uv_rect=U["arch_trim"],
    )
    base_part.add_loft([{"pos": (0.0, 0.0, 1.56), "rx": 0.56, "ry": 0.56}, {"pos": (0.0, 0.0, 1.68), "rx": 0.56, "ry": 0.56}], m_gold, segments=8, smooth=False)
    for pi in range(4):
        ang = (math.pi * 0.5 * pi) + math.pi * 0.25
        px, py = math.cos(ang) * 0.96, math.sin(ang) * 0.96
        base_part.add_loft([{"pos": (px, py, 0.44), "rx": 0.14, "ry": 0.14}, {"pos": (px, py, 1.18), "rx": 0.10, "ry": 0.10}, {"pos": (px, py, 1.28), "rx": 0.14, "ry": 0.14}], m_stone, segments=6, smooth=False, uv_rect=U["dark_stone"])
        base_part.add_sphere((px, py, 1.36), scale=(0.085, 0.085, 0.085), mat=m_gold, u_segs=8, v_rings=6)

    cz = 2.52
    ring_part.add_torus((0.0, 0.0, cz), 0.78, 0.042, (0.58, 0.25, 0.0), m_gold, major_segs=30, minor_segs=8)
    ring_part.add_torus((0.0, 0.0, cz), 0.60, 0.036, (-0.72, 0.52, 0.40), m_gold, major_segs=28, minor_segs=8)
    rm_out = Euler((0.58, 0.25, 0.0), "XYZ").to_matrix()
    for si in range(4):
        ang = math.pi * 0.5 * si
        ring_part.add_sphere(Vector((0.0, 0.0, cz)) + rm_out @ Vector((math.cos(ang) * 0.78, math.sin(ang) * 0.78, 0.0)), scale=(0.08, 0.08, 0.08), mat=m_gold, u_segs=8, v_rings=6)

    prism_part.add_crystal((0.0, 0.0, cz), (0.0, 0.0, 1.0), 0.46, 0.24, m_cyan, sides=6)
    prism_part.add_crystal((0.0, 0.0, cz), (0.0, 0.0, -1.0), 0.46, 0.24, m_cyan, sides=6)

    base_part.to_object()
    ring_part.to_object()
    prism_part.to_object()
    return export_glb("kit_knowledge_pedestal.glb", animated=False)
