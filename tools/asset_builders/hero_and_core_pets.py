"""
Phase 2 Hand-Painted Hero, Core 3 Companions, Slime & Boss Rockbear Builders.
All meshes use procedural painterly UV textures embedded in each GLB, grounded at Z=0
(Godot Y=0), facing Blender +Y (Godot -Z), with smooth looping NLA skeletal animations.
"""

import math
from mathutils import Vector
from .mesh_core import (
    clear_scene,
    MaterialLib,
    MeshPart,
    build_armature,
    bind_mesh_to_armature,
    create_nla_action,
    smooth_blend_z,
    smooth_blend_y,
    export_glb,
)
from .painterly_textures import (
    make_painterly_gradient_tex,
    make_anime_hair_tex,
    make_anime_skin_tex,
    make_anime_eye_tex,
    make_feather_tex,
)


# =============================================================================
# 1. hero_adventurer.glb (~1.66m sleek 6-head anime RPG explorer, <=7k tris)
# =============================================================================


def build_hero_adventurer():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("HeroAdventurer")

    # Rich Skyvale & quay-water-1080p inspired hand-painted palette
    tex_skin = make_anime_skin_tex("Tex_HeroSkin", "#FFE5CF", "#F0B9A4", "#FF8EA5")
    tex_hair = make_anime_hair_tex("Tex_HeroHair", "#4A261B", "#8C4C32", "#E39B68", seed=21)
    tex_eye = make_anime_eye_tex("Tex_HeroEye", "#104A7A", "#25B8EB", "#96F7FF", "#FFFFFF", "#221829")
    tex_tunic = make_painterly_gradient_tex(
        "Tex_HeroTunic", "#0F4D54", "#1C7D7A", "#38B5A3",
        brush_strength=0.09, fold_freq=8, fold_strength=0.09,
        stripe_hex="#F7CA5E", stripe_v=(0.0, 0.08), seed=31
    )
    tex_cream = make_painterly_gradient_tex(
        "Tex_HeroCream", "#E4D7BE", "#F8F2E4", "#FFFDF7", brush_strength=0.06, seed=32
    )
    tex_cape = make_painterly_gradient_tex(
        "Tex_HeroCape", "#7A1426", "#C9243C", "#EB4B5C",
        brush_strength=0.10, fold_freq=7, fold_strength=0.11,
        stripe_hex="#F7CA56", stripe_v=(0.0, 0.10), seed=33
    )
    tex_leather = make_painterly_gradient_tex(
        "Tex_HeroLeather", "#381E13", "#6B3E26", "#945B3A", brush_strength=0.10, seed=34
    )
    tex_pants = make_painterly_gradient_tex(
        "Tex_HeroPants", "#1A2233", "#2A364E", "#425375", brush_strength=0.08, seed=35
    )

    m_skin = ml.get("Hero_Skin", image=tex_skin, roughness=0.54, specular=0.25)
    m_hair = ml.get("Hero_Hair", image=tex_hair, roughness=0.38, specular=0.48, coat=0.20)
    m_eye = ml.get("Hero_Eye", image=tex_eye, roughness=0.10, specular=0.60, emission_image=tex_eye, emission_strength=0.18)
    m_ribbon = ml.get("Hero_Ribbon", "#E84B5F", roughness=0.50)
    m_tunic = ml.get("Hero_Tunic", image=tex_tunic, roughness=0.72, specular=0.22)
    m_cream = ml.get("Hero_Cream", image=tex_cream, roughness=0.74, specular=0.20)
    m_cape = ml.get("Hero_Cape", image=tex_cape, roughness=0.74, specular=0.18)
    m_gold = ml.get("Hero_Gold", "#F5C24C", roughness=0.24, metallic=0.88, specular=0.65)
    m_leather = ml.get("Hero_Leather", image=tex_leather, roughness=0.58, specular=0.30)
    m_pants = ml.get("Hero_Pants", image=tex_pants, roughness=0.76, specular=0.18)
    m_mouth = ml.get("Hero_Mouth", "#D96B6B", roughness=0.52)
    m_gem = ml.get("Hero_ClaspGem", "#45E3FF", roughness=0.14, emission_hex="#45E3FF", emission_strength=1.5)

    # --- Sleek 6-Head Anime Head (center ~1.46m, crown ~1.64m) ---
    head_c = Vector((0.0, 0.01, 1.46))

    def head_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < 0.0:
            jaw = 1.0 - 0.34 * ((-n.z) ** 1.30)
            x *= jaw
            y *= 1.0 - 0.16 * ((-n.z) ** 1.45)
        if n.z < -0.55 and n.y > 0.2:
            y += 0.009 * (-n.z - 0.55) * n.y
        if n.z > 0.15 and n.y < 0.0:
            y -= 0.012 * n.z * (-n.y)
        if n.y > 0.45 and -0.18 < n.z < 0.28:
            ex = abs(n.x) - 0.36
            ez = n.z - 0.02
            d2 = ex * ex * 7.0 + ez * ez * 11.0
            if d2 < 1.0:
                y -= 0.009 * ((1.0 - d2) ** 2)
        if n.y > 0.72 and abs(n.x) < 0.14 and -0.34 < n.z < 0.02:
            nx_f = 1.0 - (abs(n.x) / 0.14) ** 2
            nz_f = math.sin(((n.z + 0.34) / 0.36) * math.pi)
            y += 0.013 * nx_f * nz_f
        return Vector((x, y, z))

    part.add_sphere(
        head_c, scale=(0.122, 0.118, 0.132), mat=m_skin, weights={"Head": 1.0},
        u_segs=22, v_rings=16, deform_fn=head_deform,
    )

    for s in (-1, 1):
        part.add_sphere(
            head_c + Vector((s * 0.118, -0.005, -0.008)),
            scale=(0.020, 0.026, 0.036), mat=m_skin, weights={"Head": 1.0},
            u_segs=8, v_rings=6, rot=(0.08, s * 0.22, -s * 0.18),
        )
        part.add_painted_anime_eye(
            head_c + Vector((s * 0.045, 0.108, -0.002)),
            side=s, scale=0.037, eye_mat=m_eye, brow_mat=m_hair,
            weights={"Head": 1.0}, yaw_deg=15.0, pitch_deg=-2.0, happy=True,
        )

    smile_pts = [
        head_c + Vector((-0.020, 0.106, -0.056)),
        head_c + Vector((0.0, 0.112, -0.062)),
        head_c + Vector((0.020, 0.106, -0.056)),
    ]
    part.add_curved_strand(smile_pts, [0.003, 0.005, 0.003], [0.002, 0.003, 0.002], m_mouth, weights={"Head": 1.0}, camber=0.0, profile_segs=4)

    # --- Lush Layered Chestnut Hair + Sweeping Bangs + Long Flowing High Ponytail ---
    def hair_cap_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.y > 0.25 and n.z < 0.30:
            y *= 0.72
        if n.z > 0.25:
            z += 0.015 * n.z
        if n.y < -0.1:
            y -= 0.014 * (-n.y)
        return Vector((x, y, z))

    part.add_sphere(
        head_c + Vector((0.0, -0.008, 0.022)),
        scale=(0.138, 0.136, 0.138), mat=m_hair, weights={"Head": 1.0},
        u_segs=20, v_rings=14, deform_fn=hair_cap_deform,
    )

    bang_specs = [
        (-0.088, -0.106, 1.482, 0.108, 0.026),
        (-0.060, -0.078, 1.494, 0.122, 0.029),
        (-0.030, -0.046, 1.498, 0.130, 0.030),
        (0.000, -0.014, 1.496, 0.132, 0.030),
        (0.030, 0.048, 1.498, 0.130, 0.030),
        (0.058, 0.078, 1.494, 0.122, 0.029),
        (0.086, 0.104, 1.482, 0.108, 0.026),
    ]
    for xb, xt, zt, yl, w in bang_specs:
        pts = [
            head_c + Vector((xb * 0.48, 0.042, 0.134)),
            head_c + Vector((xb * 0.88, yl * 0.88, 0.110)),
            head_c + Vector(((xb + xt) * 0.5, yl, (1.545 + zt) * 0.5 - head_c.z)),
            Vector((xt, yl - 0.004, zt)),
        ]
        part.add_curved_strand(pts, [w * 0.90, w * 1.05, w * 0.70, 0.005], [0.015, 0.013, 0.009, 0.003], m_hair, weights={"Head": 1.0}, camber=0.32, profile_segs=6)

    for s in (-1, 1):
        side_pts = [
            head_c + Vector((s * 0.098, 0.022, 0.105)),
            head_c + Vector((s * 0.124, 0.036, 0.022)),
            head_c + Vector((s * 0.112, 0.040, -0.064)),
            head_c + Vector((s * 0.088, 0.038, -0.130)),
        ]
        part.add_curved_strand(side_pts, [0.028, 0.028, 0.020, 0.006], [0.017, 0.015, 0.011, 0.004], m_hair, weights={"Head": 1.0}, camber=0.3, profile_segs=6)
        nape_pts = [head_c + Vector((s * 0.072, -0.102, 0.050)), head_c + Vector((s * 0.094, -0.132, -0.048)), head_c + Vector((s * 0.082, -0.124, -0.120))]
        part.add_curved_strand(nape_pts, [0.036, 0.032, 0.010], [0.018, 0.015, 0.005], m_hair, weights={"Head": 1.0}, camber=0.25, profile_segs=5)

    # Gold clasp ring, crimson ribbon tails & lush 5-strand flowing high ponytail cascading gracefully to mid-back!
    pony_root = head_c + Vector((0.0, -0.130, 0.075))
    part.add_torus(pony_root + Vector((0.0, -0.006, 0.0)), 0.036, 0.011, (1.28, 0.0, 0.0), m_gold, weights={"Head": 0.65, "Ponytail": 0.35}, major_segs=12, minor_segs=5)
    part.add_sphere(pony_root, scale=(0.036, 0.030, 0.032), mat=m_ribbon, weights={"Head": 0.65, "Ponytail": 0.35}, u_segs=10, v_rings=8)
    for s in (-1, 1):
        rpts = [pony_root + Vector((s * 0.022, -0.014, 0.0)), pony_root + Vector((s * 0.074, -0.062, -0.062)), pony_root + Vector((s * 0.098, -0.096, -0.165))]
        part.add_curved_strand(rpts, [0.016, 0.021, 0.012], [0.004, 0.003, 0.002], m_ribbon, weights=lambda co: smooth_blend_z(co.z, 1.36, 1.54, "Ponytail", "Head"), camber=0.12, profile_segs=5)
    for ox, w, dz, dy in (
        (0.0, 0.056, -0.50, -0.25),
        (-0.038, 0.038, -0.44, -0.21),
        (0.038, 0.038, -0.44, -0.21),
        (-0.066, 0.026, -0.34, -0.17),
        (0.066, 0.026, -0.34, -0.17),
    ):
        ppts = [
            pony_root + Vector((ox * 0.3, -0.01, 0.006)),
            pony_root + Vector((ox * 0.85, dy * 0.48, 0.020)),
            pony_root + Vector((ox * 1.18, dy * 0.88, dz * 0.42)),
            pony_root + Vector((ox * 0.92, dy * 1.06, dz * 0.78)),
            pony_root + Vector((ox * 0.42, dy * 0.94, dz)),
        ]
        part.add_curved_strand(ppts, [w * 0.65, w * 1.12, w * 1.00, w * 0.64, 0.008], [w * 0.52, w * 0.82, w * 0.70, w * 0.42, 0.006], m_hair, weights=lambda co: smooth_blend_z(co.z, 1.32, 1.54, "Ponytail", "Head"), camber=0.35, profile_segs=7)

    # --- Slender Neck, Crimson Shoulder Capelet Mantle & Tailored Emerald Explorer Coat ---
    part.add_loft(
        [{"pos": (0.0, 0.0, 1.26), "rx": 0.048, "ry": 0.046}, {"pos": (0.0, 0.005, 1.31), "rx": 0.040, "ry": 0.040}, {"pos": (0.0, 0.008, 1.36), "rx": 0.042, "ry": 0.042}],
        m_skin, weights=lambda co: smooth_blend_z(co.z, 1.27, 1.35, "Neck", "Head"), segments=12,
    )
    # High cream collar peeking over crimson mantle
    part.add_loft([{"pos": (0.0, 0.0, 1.245), "rx": 0.095, "ry": 0.078}, {"pos": (0.0, 0.005, 1.295), "rx": 0.056, "ry": 0.052}], m_cream, weights={"Chest": 0.8, "Neck": 0.2}, segments=14)

    # Sleek tailored emerald-teal explorer coat (slender ribcage, crisp waist at 0.98m, flowing coat-tails down to 0.64m!)
    tunic_rings = [
        {"pos": (0.0, 0.0, 0.64), "rx": 0.195, "ry": 0.160, "scallop": 0.045, "scallop_freq": 8},
        {"pos": (0.0, 0.0, 0.78), "rx": 0.155, "ry": 0.128, "scallop": 0.02, "scallop_freq": 8},
        {"pos": (0.0, 0.0, 0.96), "rx": 0.104, "ry": 0.086},
        {"pos": (0.0, 0.006, 1.09), "rx": 0.122, "ry": 0.098, "front_scale": 1.12},
        {"pos": (0.0, 0.005, 1.20), "rx": 0.144, "ry": 0.104, "front_scale": 1.08},
        {"pos": (0.0, 0.0, 1.265), "rx": 0.126, "ry": 0.088},
    ]

    def torso_weights(co):
        if co.z < 0.94:
            return smooth_blend_z(co.z, 0.82, 0.94, "Pelvis", "Spine")
        elif co.z < 1.12:
            return smooth_blend_z(co.z, 0.96, 1.12, "Spine", "Chest")
        return {"Chest": 1.0}

    part.add_loft(tunic_rings, m_tunic, weights=torso_weights, segments=20)

    # Signature Royal Crimson Shoulder Capelet & Seamless Beveled Gold-Trimmed Shoulder Pauldrons!
    part.add_loft(
        [
            {"pos": (0.0, -0.004, 1.155), "rx": 0.198, "ry": 0.146, "scallop": 0.025, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 1.225), "rx": 0.178, "ry": 0.126},
            {"pos": (0.0, 0.002, 1.272), "rx": 0.098, "ry": 0.082},
        ],
        m_cape, weights={"Chest": 1.0}, segments=20,
    )
    # Sleek gold-trimmed shoulder pauldrons & twin gilded shoulder clasps bridging mantle -> sleeves cleanly!
    for s, sfx in ((-1, "L"), (1, "R")):
        arm_b = f"Arm_{sfx}"
        part.add_sphere(
            (s * 0.158, 0.0, 1.215), scale=(0.068, 0.066, 0.056),
            rot=(0.0, -s * 0.28, 0.0), mat=m_cape, weights={"Chest": 0.65, arm_b: 0.35}, u_segs=12, v_rings=8,
        )
        part.add_torus(
            (s * 0.168, 0.0, 1.178), 0.058, 0.011, (0.0, -s * 0.35, 0.0),
            m_gold, weights={"Chest": 0.55, arm_b: 0.45}, major_segs=12, minor_segs=5,
        )
        # Front gilded cape-clasp medallion & shoulder gold cord
        part.add_sphere((s * 0.082, 0.106, 1.232), scale=(0.022, 0.014, 0.022), mat=m_gold, weights={"Chest": 1.0}, u_segs=8, v_rings=6)
    part.add_curved_strand(
        [Vector((-0.078, 0.110, 1.226)), Vector((0.0, 0.116, 1.198)), Vector((0.078, 0.110, 1.226))],
        [0.008, 0.009, 0.008], [0.007, 0.008, 0.007], m_gold, weights={"Chest": 1.0}, camber=0.0, profile_segs=4,
    )

    # Belt, glowing compass buckle, leather hip satchel
    part.add_loft([{"pos": (0.0, 0.0, 0.935), "rx": 0.118, "ry": 0.098, "super_p": 2.3}, {"pos": (0.0, 0.0, 0.988), "rx": 0.114, "ry": 0.094, "super_p": 2.3}], m_leather, weights={"Pelvis": 0.5, "Spine": 0.5}, segments=16)
    part.add_box((0.0, 0.098, 0.962), size=(0.056, 0.020, 0.048), mat=m_gold, weights={"Pelvis": 0.5, "Spine": 0.5}, bevel=0.004, smooth=True)
    part.add_sphere((0.0, 0.108, 0.962), scale=(0.014, 0.008, 0.014), mat=m_gem, weights={"Pelvis": 0.5, "Spine": 0.5}, u_segs=8, v_rings=6)
    part.add_box((0.150, -0.020, 0.875), size=(0.058, 0.105, 0.098), mat=m_leather, weights={"Pelvis": 1.0}, rot=(0.05, 0.12, -0.10), bevel=0.010, smooth=True)
    part.add_box((0.178, -0.020, 0.885), size=(0.014, 0.032, 0.022), mat=m_gold, weights={"Pelvis": 1.0}, rot=(0.05, 0.12, -0.10), bevel=0.003, smooth=True)

    # --- Long Flowing Royal Crimson Cape with Soft Multi-Pleated Drapery & Gold Embroidered Hem ---
    cape_rows, cape_cols = 9, 12
    cape_grid = []
    for r in range(cape_rows):
        v = r / float(cape_rows - 1)
        z = 1.245 - v * 0.935
        half_w = 0.152 + (v ** 0.92) * 0.205
        # Smoothly drapes over the crimson mantle without any stiff intersection bar!
        y_back = -0.118 - v * 0.175 - (v * v) * 0.060
        row = []
        for c in range(cape_cols):
            u = (c / float(cape_cols - 1)) * 2.0 - 1.0
            wrap = (1.0 - u * u) * (-0.036 - v * 0.044)
            # Graceful deep natural cloth pleats intensifying softly toward the swinging lower hem
            fold = (math.cos(u * math.pi * 3.0) * 0.022 + math.cos(u * math.pi * 1.5) * 0.012) * (v ** 1.15)
            z_hem = z - (1.0 - abs(u)) * 0.028 * (v * v)
            row.append(Vector((u * half_w, y_back + wrap + fold, z_hem)))
        cape_grid.append(row)
    part.add_thick_sheet(cape_grid, thickness=0.014, mat=m_cape, weights=lambda co: smooth_blend_z(co.z, 0.84, 1.22, "Cape", "Chest"))
    # Sleek upper gold cape yoke trim tucked smoothly across the back shoulders (follows exact cape curvature!)
    yoke_pts = [cape_grid[1][c] + Vector((0.0, -0.008, 0.005)) for c in range(1, cape_cols - 1)]
    part.add_curved_strand(yoke_pts, [0.009] * len(yoke_pts), [0.008] * len(yoke_pts), m_gold, weights={"Chest": 1.0}, camber=0.0, profile_segs=4)

    # --- Slender Anime Arms, Tapered Sleeves & Hands ---
    for s, sfx in ((-1, "L"), (1, "R")):
        arm_b, fore_b = f"Arm_{sfx}", f"Forearm_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.145, 0.0, 1.215), "rx": 0.050, "ry": 0.048, "rot": (0.0, -s * 0.42, 0.0)},
                {"pos": (s * 0.192, 0.0, 1.125), "rx": 0.046, "ry": 0.045, "rot": (0.0, -s * 0.28, 0.0)},
                {"pos": (s * 0.228, 0.008, 0.995), "rx": 0.038, "ry": 0.038, "rot": (0.0, -s * 0.18, 0.0)},
                {"pos": (s * 0.252, 0.022, 0.860), "rx": 0.034, "ry": 0.034, "rot": (0.0, -s * 0.12, 0.0)},
            ],
            m_tunic, weights=lambda co, ab=arm_b, fb=fore_b: smooth_blend_z(co.z, 0.96, 1.06, fb, ab), segments=12,
        )
        part.add_loft(
            [{"pos": (s * 0.250, 0.020, 0.870), "rx": 0.040, "ry": 0.040, "rot": (0.0, -s * 0.12, 0.0)}, {"pos": (s * 0.260, 0.028, 0.825), "rx": 0.042, "ry": 0.042, "rot": (0.0, -s * 0.10, 0.0)}],
            m_gold, weights={fore_b: 1.0}, segments=10,
        )
        part.add_sphere((s * 0.266, 0.035, 0.790), scale=(0.028, 0.032, 0.040), mat=m_skin, weights={fore_b: 1.0}, u_segs=8, v_rings=6)

    # --- Graceful Long 6-Head Legs & Sleek Tall Riding Boots Grounded at Z=0 ---
    for s, sfx in ((-1, "L"), (1, "R")):
        th_b, sh_b = f"Thigh_{sfx}", f"Shin_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.088, 0.0, 0.86), "rx": 0.064, "ry": 0.066},
                {"pos": (s * 0.088, 0.004, 0.65), "rx": 0.054, "ry": 0.056},
                {"pos": (s * 0.088, 0.006, 0.46), "rx": 0.044, "ry": 0.046},
                {"pos": (s * 0.088, 0.0, 0.34), "rx": 0.042, "ry": 0.044},
            ],
            m_pants, weights=lambda co, tb=th_b, sb=sh_b: smooth_blend_z(co.z, 0.42, 0.52, sb, tb), segments=14,
        )
        # Tall cuffed explorer riding boots (knee cuff at 0.38m -> sleek foot at Z=0.0!)
        part.add_loft(
            [{"pos": (s * 0.088, 0.0, 0.39), "rx": 0.056, "ry": 0.058}, {"pos": (s * 0.088, 0.0, 0.33), "rx": 0.052, "ry": 0.054}],
            m_gold, weights={sh_b: 1.0}, segments=12,
        )
        part.add_loft(
            [
                {"pos": (s * 0.088, 0.0, 0.34), "rx": 0.048, "ry": 0.050},
                {"pos": (s * 0.088, 0.006, 0.14), "rx": 0.044, "ry": 0.048},
                {"pos": (s * 0.088, 0.028, 0.025), "rx": 0.048, "ry": 0.086, "front_scale": 1.35},
            ],
            m_leather, weights={sh_b: 1.0}, segments=14,
        )
        part.add_sphere((s * 0.088, 0.072, 0.038), scale=(0.046, 0.064, 0.038), mat=m_leather, weights={sh_b: 1.0}, u_segs=10, v_rings=8)
        part.add_loft(
            [{"pos": (s * 0.088, 0.032, 0.000), "rx": 0.052, "ry": 0.098, "front_scale": 1.15}, {"pos": (s * 0.088, 0.032, 0.022), "rx": 0.050, "ry": 0.096, "front_scale": 1.15}],
            m_leather, weights={sh_b: 1.0}, segments=12,
        )

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.30), None),
        ("Pelvis", (0.0, 0.0, 0.86), (0.0, 0.0, 0.98), "Root"),
        ("Spine", (0.0, 0.0, 0.98), (0.0, 0.0, 1.12), "Pelvis"),
        ("Chest", (0.0, 0.0, 1.12), (0.0, 0.0, 1.27), "Spine"),
        ("Neck", (0.0, 0.0, 1.27), (0.0, 0.0, 1.35), "Chest"),
        ("Head", (0.0, 0.0, 1.35), (0.0, 0.0, 1.63), "Neck"),
        ("Ponytail", (0.0, -0.130, 1.53), (0.0, -0.32, 1.12), "Head"),
        ("Cape", (0.0, -0.10, 1.22), (0.0, -0.26, 0.42), "Chest"),
        ("Arm_L", (-0.145, 0.0, 1.21), (-0.22, 0.01, 1.00), "Chest"),
        ("Forearm_L", (-0.22, 0.01, 1.00), (-0.265, 0.035, 0.78), "Arm_L"),
        ("Arm_R", (0.145, 0.0, 1.21), (0.22, 0.01, 1.00), "Chest"),
        ("Forearm_R", (0.22, 0.01, 1.00), (0.265, 0.035, 0.78), "Arm_R"),
        ("Thigh_L", (-0.088, 0.0, 0.85), (-0.088, 0.0, 0.46), "Pelvis"),
        ("Shin_L", (-0.088, 0.0, 0.46), (-0.088, 0.0, 0.04), "Thigh_L"),
        ("Thigh_R", (0.088, 0.0, 0.85), (0.088, 0.0, 0.46), "Pelvis"),
        ("Shin_R", (0.088, 0.0, 0.46), (0.088, 0.0, 0.04), "Thigh_R"),
    ]
    arm = build_armature("HeroRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        br = math.sin(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.012 * br)},
            "Chest": {"rot": (-0.03 * br, 0.0, 0.02 * math.cos(a))},
            "Head": {"rot": (0.04 * br, 0.03 * math.sin(a), 0.02 * math.cos(a))},
            "Ponytail": {"rot": (0.09 * math.sin(a - 0.6), 0.0, 0.05 * math.cos(a))},
            "Cape": {"rot": (0.08 + 0.06 * math.sin(a - 0.5), 0.0, 0.0)},
            "Arm_L": {"rot": (0.05 * br, 0.0, -0.05 - 0.03 * br)},
            "Arm_R": {"rot": (-0.05 * br, 0.0, 0.05 + 0.03 * br)},
            "Forearm_L": {"rot": (0.14, 0.0, 0.0)},
            "Forearm_R": {"rot": (0.14, 0.0, 0.0)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, abs(s) * 0.035 - 0.015), "rot": (-0.05, 0.0, 0.06 * s)},
            "Spine": {"rot": (-0.04, 0.0, -0.05 * s)},
            "Chest": {"rot": (-0.03, 0.0, -0.08 * s)},
            "Head": {"rot": (0.06 + 0.03 * c, 0.0, 0.04 * s)},
            "Ponytail": {"rot": (0.18 + 0.12 * c, 0.0, -0.10 * s)},
            "Cape": {"rot": (0.24 + 0.10 * abs(s), 0.0, -0.06 * s)},
            "Thigh_L": {"rot": (0.48 * s, 0.0, 0.0)},
            "Shin_L": {"rot": (-max(0.0, -c) * 0.58 - 0.08, 0.0, 0.0)},
            "Thigh_R": {"rot": (-0.48 * s, 0.0, 0.0)},
            "Shin_R": {"rot": (-max(0.0, c) * 0.58 - 0.08, 0.0, 0.0)},
            "Arm_L": {"rot": (-0.44 * s, 0.0, -0.08)},
            "Forearm_L": {"rot": (0.28 + 0.18 * max(0.0, -s), 0.0, 0.0)},
            "Arm_R": {"rot": (0.44 * s, 0.0, 0.08)},
            "Forearm_R": {"rot": (0.28 + 0.18 * max(0.0, s), 0.0, 0.0)},
        }

    def pose_run(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, abs(s) * 0.065 - 0.035), "rot": (-0.18, 0.0, 0.10 * s)},
            "Spine": {"rot": (-0.10, 0.0, -0.08 * s)},
            "Chest": {"rot": (-0.06, 0.0, -0.12 * s)},
            "Head": {"rot": (0.24 + 0.05 * c, 0.0, 0.05 * s)},
            "Ponytail": {"rot": (0.42 + 0.18 * c, 0.0, -0.16 * s)},
            "Cape": {"rot": (0.55 + 0.15 * abs(s), 0.0, -0.10 * s)},
            "Thigh_L": {"rot": (0.85 * s + 0.10, 0.0, 0.0)},
            "Shin_L": {"rot": (-max(0.0, -c) * 1.05 - 0.18, 0.0, 0.0)},
            "Thigh_R": {"rot": (-0.85 * s + 0.10, 0.0, 0.0)},
            "Shin_R": {"rot": (-max(0.0, c) * 1.05 - 0.18, 0.0, 0.0)},
            "Arm_L": {"rot": (-0.82 * s, 0.0, -0.14)},
            "Forearm_L": {"rot": (0.78 + 0.25 * max(0.0, -s), 0.0, 0.0)},
            "Arm_R": {"rot": (0.82 * s, 0.0, 0.14)},
            "Forearm_R": {"rot": (0.78 + 0.25 * max(0.0, s), 0.0, 0.0)},
        }

    def pose_jump(t):
        lift = math.sin(t * math.pi)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.18 * lift - 0.03), "rot": (-0.12 * lift, 0.0, 0.0)},
            "Chest": {"rot": (0.08 * lift, 0.0, 0.0)},
            "Head": {"rot": (-0.08 * lift, 0.0, 0.0)},
            "Ponytail": {"rot": (0.45 * lift + 0.1, 0.0, 0.0)},
            "Cape": {"rot": (0.65 * lift + 0.12, 0.0, 0.0)},
            "Thigh_L": {"rot": (0.68 * lift, 0.0, 0.05)},
            "Shin_L": {"rot": (-0.85 * lift, 0.0, 0.0)},
            "Thigh_R": {"rot": (0.32 * lift - 0.15, 0.0, -0.05)},
            "Shin_R": {"rot": (-0.55 * lift, 0.0, 0.0)},
            "Arm_L": {"rot": (0.65 * lift, 0.0, -0.45 * lift - 0.10)},
            "Forearm_L": {"rot": (0.45 * lift + 0.2, 0.0, 0.0)},
            "Arm_R": {"rot": (0.65 * lift, 0.0, 0.45 * lift + 0.10)},
            "Forearm_R": {"rot": (0.45 * lift + 0.2, 0.0, 0.0)},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s = math.sin(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.14 + 0.045 * s), "rot": (-0.42 + 0.05 * s, 0.0, 0.0)},
            "Spine": {"rot": (0.10, 0.0, 0.0)},
            "Chest": {"rot": (0.15, 0.0, 0.0)},
            "Head": {"rot": (0.28 + 0.04 * math.cos(a), 0.0, 0.0)},
            "Ponytail": {"rot": (0.58 + 0.16 * math.sin(a - 0.5), 0.0, 0.06 * s)},
            "Cape": {"rot": (0.85 + 0.18 * math.sin(a - 0.4), 0.0, 0.0)},
            "Thigh_L": {"rot": (-0.25 + 0.10 * s, 0.0, 0.06)},
            "Shin_L": {"rot": (-0.38 - 0.10 * s, 0.0, 0.0)},
            "Thigh_R": {"rot": (-0.35 - 0.10 * s, 0.0, -0.06)},
            "Shin_R": {"rot": (-0.28 + 0.10 * s, 0.0, 0.0)},
            "Arm_L": {"rot": (0.25, 0.0, -0.78 - 0.10 * s)},
            "Forearm_L": {"rot": (0.22, 0.0, 0.0)},
            "Arm_R": {"rot": (0.25, 0.0, 0.78 + 0.10 * s)},
            "Forearm_R": {"rot": (0.22, 0.0, 0.0)},
        }

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Run", 17, pose_run, step=2)
    create_nla_action(arm, "Jump", 25, pose_jump, step=3)
    create_nla_action(arm, "Fly", 33, pose_fly, step=4)
    return export_glb("hero_adventurer.glb", animated=True)


# =============================================================================
# 2. pet_foundation.glb (小岚兽 — Phase 4 1:1 parity with quay-water-1080p.png / FoundationCompanion.ts)
#    Deep obsidian-navy #123B58 & luminous mint #60DFCD fur, warm ivory #FFF1CE ruff,
#    golden collar + medallion + twin forked gold antlers, luminous cyan-mint veined feathered wings!
# =============================================================================


def build_pet_foundation():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetFoundation")

    # Authentic FoundationCompanion.ts palette: obsidian #123B58, mint #60DFCD, ivory #FFF1CE, gold #FFCA60, wing #6FD9DB/#51BFC6
    tex_coat = make_painterly_gradient_tex("Tex_LanCoat", "#0B2438", "#123B58", "#2B7496", brush_strength=0.10, spots_hex="#60DFCD", spots_freq=6, seed=41)
    tex_mint = make_painterly_gradient_tex("Tex_LanMint", "#2CA5AC", "#60DFCD", "#D6FFF8", brush_strength=0.08, seed=43)
    tex_cream = make_painterly_gradient_tex("Tex_LanCream", "#EADBB5", "#FFF1CE", "#FFFAF0", brush_strength=0.06, seed=42)
    tex_wing = make_feather_tex("Tex_LanWing", "#3A9EB0", "#6FD9DB", "#EBFFFF")
    tex_eye = make_anime_eye_tex("Tex_LanEye", "#0A3F59", "#48E4D8", "#E0FFFF", "#FFFFFF", "#0F223B")

    m_coat = ml.get("Lan_Coat", image=tex_coat, roughness=0.56, specular=0.28)
    m_mint = ml.get("Lan_Mint", image=tex_mint, roughness=0.44, emission_image=tex_mint, emission_strength=0.22)
    m_cream = ml.get("Lan_Cream", image=tex_cream, roughness=0.64, specular=0.20)
    m_wing = ml.get("Lan_Wing", image=tex_wing, roughness=0.36, emission_image=tex_wing, emission_strength=0.36)
    m_eye = ml.get("Lan_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.32)
    m_ear_in = ml.get("Lan_EarPink", "#F5A8B2", roughness=0.62)
    m_cheek = ml.get("Lan_Cheek", "#ED896D", roughness=0.56)
    m_nose = ml.get("Lan_Nose", "#141D2E", roughness=0.20, specular=0.72)
    m_gem = ml.get("Lan_Gem", "#52F7E8", roughness=0.10, emission_hex="#60FFF2", emission_strength=2.3)
    m_gold = ml.get("Lan_Gold", "#FFCA60", roughness=0.22, metallic=0.88)

    body_rings = [
        {"pos": (0.0, -0.34, 0.36), "rx": 0.125, "ry": 0.115, "rot": (1.42, 0.0, 0.0)},
        {"pos": (0.0, -0.22, 0.37), "rx": 0.168, "ry": 0.155, "rot": (1.52, 0.0, 0.0)},
        {"pos": (0.0, -0.06, 0.35), "rx": 0.152, "ry": 0.145, "rot": (1.57, 0.0, 0.0)},
        {"pos": (0.0, 0.10, 0.38), "rx": 0.168, "ry": 0.162, "rot": (1.46, 0.0, 0.0)},
        {"pos": (0.0, 0.22, 0.44), "rx": 0.142, "ry": 0.148, "rot": (1.12, 0.0, 0.0)},
        {"pos": (0.0, 0.27, 0.54), "rx": 0.100, "ry": 0.108, "rot": (0.55, 0.0, 0.0)},
        {"pos": (0.0, 0.28, 0.62), "rx": 0.088, "ry": 0.092, "rot": (0.15, 0.0, 0.0)},
    ]

    def body_weights(co):
        if co.y < -0.10:
            return smooth_blend_y(co.y, -0.20, -0.08, "Pelvis", "Chest")
        if co.z > 0.50:
            return smooth_blend_z(co.z, 0.50, 0.61, "Chest", "Head")
        return {"Chest": 1.0}

    part.add_loft(body_rings, m_coat, weights=body_weights, segments=14)
    # Warm sunlit ivory belly & plush chest mane ruff
    part.add_sphere((0.0, 0.08, 0.30), scale=(0.138, 0.225, 0.115), mat=m_cream, weights=body_weights, u_segs=12, v_rings=8)
    for ang in (-0.82, -0.42, 0.0, 0.42, 0.82):
        rx = math.sin(ang) * 0.138
        ry = 0.258 + math.cos(ang) * 0.078
        pts = [Vector((rx * 0.7, ry - 0.02, 0.56)), Vector((rx * 1.16, ry + 0.038, 0.49)), Vector((rx * 1.02, ry + 0.048, 0.39))]
        part.add_curved_strand(pts, [0.044, 0.052, 0.012], [0.030, 0.028, 0.008], m_cream, weights={"Chest": 0.7, "Head": 0.3}, camber=0.28, profile_segs=5)

    # Ornate golden collar ring + sun medallion + glowing cyan gem (quay-water-1080p.png / FoundationCompanion.ts!)
    part.add_torus((0.0, 0.265, 0.535), 0.112, 0.018, (0.58, 0.0, 0.0), m_gold, weights={"Chest": 0.8, "Head": 0.2}, major_segs=14, minor_segs=5)
    part.add_sphere((0.0, 0.332, 0.458), scale=(0.050, 0.022, 0.050), mat=m_gold, weights={"Chest": 1.0}, u_segs=10, v_rings=6)
    part.add_crystal((0.0, 0.348, 0.458), (0.0, 0.2, 0.98), 0.038, 0.022, m_gem, weights={"Chest": 1.0}, sides=4)
    part.add_crystal((0.0, 0.348, 0.458), (0.0, 0.2, -0.98), 0.044, 0.022, m_gem, weights={"Chest": 1.0}, sides=4)

    hc = Vector((0.0, 0.31, 0.68))

    def fox_head_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < 0.05:
            x *= 1.0 + 0.18 * (1.0 - abs(n.z))
        if n.y > 0.4 and 0.15 < n.z < 0.50:
            y += 0.012 * n.y
        return Vector((x, y, z))

    part.add_sphere(hc, scale=(0.165, 0.155, 0.148), mat=m_coat, weights={"Head": 1.0}, u_segs=16, v_rings=12, deform_fn=fox_head_deform)
    # Mint crown crest plume sweeping gracefully back from forehead
    part.add_curved_strand(
        [hc + Vector((0.0, 0.08, 0.125)), hc + Vector((0.0, 0.01, 0.225)), hc + Vector((0.0, -0.09, 0.245))],
        [0.044, 0.052, 0.010], [0.026, 0.022, 0.006], m_mint, weights={"Head": 1.0}, camber=0.22, profile_segs=5,
    )

    for s in (-1, 1):
        # Mint & ivory layered cheek plumes + coral-peach cheek blush + expressive cyan anime eyes
        cpts = [hc + Vector((s * 0.125, 0.02, -0.045)), hc + Vector((s * 0.205, 0.01, -0.055)), hc + Vector((s * 0.242, -0.02, -0.030))]
        part.add_curved_strand(cpts, [0.036, 0.034, 0.008], [0.024, 0.018, 0.006], m_mint, weights={"Head": 1.0}, camber=0.2, profile_segs=5)
        part.add_sphere(hc + Vector((s * 0.118, 0.115, -0.026)), scale=(0.030, 0.018, 0.018), mat=m_cheek, weights={"Head": 1.0}, u_segs=6, v_rings=5)
        part.add_painted_anime_eye(hc + Vector((s * 0.078, 0.142, 0.018)), side=s, scale=0.048, eye_mat=m_eye, brow_mat=m_mint, weights={"Head": 1.0}, yaw_deg=24.0, happy=True)

        # Signature Twin Forked Golden Antlers/Horns sweeping back from crown (FoundationCompanion.ts!)
        ant_main = [
            hc + Vector((s * 0.055, 0.030, 0.130)),
            hc + Vector((s * 0.105, -0.015, 0.235)),
            hc + Vector((s * 0.155, -0.075, 0.345)),
        ]
        part.add_curved_strand(ant_main, [0.022, 0.016, 0.006], [0.022, 0.016, 0.006], m_gold, weights={"Head": 1.0}, camber=0.0, profile_segs=5)
        ant_fork = [
            hc + Vector((s * 0.098, -0.010, 0.225)),
            hc + Vector((s * 0.088, 0.035, 0.295)),
            hc + Vector((s * 0.096, 0.048, 0.345)),
        ]
        part.add_curved_strand(ant_fork, [0.014, 0.011, 0.005], [0.014, 0.011, 0.005], m_gold, weights={"Head": 1.0}, camber=0.0, profile_segs=4)

    part.add_loft(
        [
            {"pos": hc + Vector((0.0, 0.11, -0.038)), "rx": 0.088, "ry": 0.068, "rot": (1.57, 0.0, 0.0)},
            {"pos": hc + Vector((0.0, 0.18, -0.044)), "rx": 0.064, "ry": 0.048, "rot": (1.57, 0.0, 0.0)},
            {"pos": hc + Vector((0.0, 0.225, -0.042)), "rx": 0.042, "ry": 0.032, "rot": (1.57, 0.0, 0.0)},
        ],
        m_cream, weights={"Head": 1.0}, segments=12,
    )
    part.add_sphere(hc + Vector((0.0, 0.236, -0.026)), scale=(0.024, 0.018, 0.016), mat=m_nose, weights={"Head": 1.0}, u_segs=8, v_rings=6)
    part.add_crystal(hc + Vector((0.0, 0.132, 0.065)), (0.0, 0.72, 0.68), 0.068, 0.024, m_gem, weights={"Head": 1.0}, sides=4)
    part.add_sphere(hc + Vector((0.0, 0.134, 0.066)), scale=(0.030, 0.016, 0.034), mat=m_gold, weights={"Head": 1.0}, u_segs=8, v_rings=6)

    for s in (-1, 1):
        eb = f"Ear_{'L' if s < 0 else 'R'}"
        epts = [hc + Vector((s * 0.095, -0.015, 0.095)), hc + Vector((s * 0.175, -0.035, 0.195)), hc + Vector((s * 0.235, -0.055, 0.275)), hc + Vector((s * 0.265, -0.065, 0.315))]
        part.add_curved_strand(epts, [0.056, 0.052, 0.030, 0.008], [0.028, 0.022, 0.014, 0.005], m_coat, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.77, 0.86, "Head", ebn), camber=0.25, profile_segs=6)
        ipts = [hc + Vector((s * 0.102, 0.008, 0.115)), hc + Vector((s * 0.175, -0.012, 0.198)), hc + Vector((s * 0.220, -0.030, 0.260))]
        part.add_curved_strand(ipts, [0.030, 0.028, 0.010], [0.012, 0.010, 0.005], m_ear_in, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.77, 0.86, "Head", ebn), camber=0.1, profile_segs=4)

    for lname, lx, ly, pbone in (("Leg_FL", -0.115, 0.155, "Chest"), ("Leg_FR", 0.115, 0.155, "Chest"), ("Leg_BL", -0.118, -0.235, "Pelvis"), ("Leg_BR", 0.118, -0.235, "Pelvis")):
        is_back = ly < 0
        part.add_loft(
            [
                {"pos": (lx, ly - (0.02 if is_back else 0.0), 0.34), "rx": 0.062, "ry": 0.068},
                {"pos": (lx, ly - (0.04 if is_back else -0.01), 0.21), "rx": 0.046, "ry": 0.050},
                {"pos": (lx, ly + 0.005, 0.09), "rx": 0.039, "ry": 0.042},
                {"pos": (lx, ly + 0.022, 0.025), "rx": 0.044, "ry": 0.055},
            ],
            m_coat, weights=lambda co, ln=lname, pb=pbone: smooth_blend_z(co.z, 0.27, 0.35, ln, pb), segments=10,
        )
        part.add_sphere((lx, ly + 0.032, 0.032), scale=(0.048, 0.062, 0.032), mat=m_cream, weights={lname: 1.0}, u_segs=8, v_rings=6)
        part.add_torus((lx, ly + 0.010, 0.088), 0.043, 0.011, (0.0, 0.0, 0.0), m_gold, weights={lname: 1.0}, major_segs=8, minor_segs=4)

    # Graceful Luminous Cyan-Mint Veined Feathered Wings with Gold Shoulder Clasp & Alternating Covert Feathers!
    for s, sfx in ((-1, "L"), (1, "R")):
        wb = f"Wing_{sfx}"
        # Gold wing shoulder brooch clasp
        part.add_sphere((s * 0.135, 0.10, 0.50), scale=(0.036, 0.042, 0.036), mat=m_gold, weights={wb: 1.0}, u_segs=8, v_rings=6)
        # Sleek swept obsidian-to-mint leading wing arm
        arm_pts = [Vector((s * 0.12, 0.09, 0.50)), Vector((s * 0.30, 0.05, 0.63)), Vector((s * 0.50, -0.02, 0.72)), Vector((s * 0.68, -0.09, 0.75))]
        part.add_curved_strand(arm_pts, [0.054, 0.050, 0.040, 0.016], [0.028, 0.024, 0.018, 0.008], m_mint, weights={wb: 1.0}, camber=0.22, profile_segs=5)
        # 5 Primary luminous cyan-mint veined feathers fanning gracefully back
        for fi in range(5):
            u = fi / 4.0
            root_x, root_y, root_z = s * (0.17 + u * 0.38), 0.06 - u * 0.12, 0.50 + u * 0.20
            span = 0.30 + u * 0.26
            tip_x = root_x + s * span * (0.58 + 0.42 * u)
            tip_y = root_y - 0.24 - (1.0 - u) * 0.12
            tip_z = root_z + 0.10 * u - 0.11 * (1.0 - u)
            fpts = [Vector((root_x, root_y, root_z)), Vector(((root_x + tip_x) * 0.5, (root_y + tip_y) * 0.5 + 0.01, (root_z + tip_z) * 0.5 + 0.035)), Vector((tip_x, tip_y, tip_z))]
            part.add_curved_strand(fpts, [0.074, 0.096, 0.020], [0.016, 0.012, 0.005], m_wing, weights={wb: 1.0}, camber=0.35, profile_segs=4)
        # 3 Alternating warm-ivory upper covert feathers layered neatly over wing root
        for ci in range(3):
            u = ci / 2.0
            cx, cy, cz = s * (0.18 + u * 0.22), 0.06 - u * 0.06, 0.53 + u * 0.11
            tx, ty, tz = cx + s * (0.18 + u * 0.08), cy - 0.15, cz - 0.02
            part.add_curved_strand([Vector((cx, cy, cz)), Vector(((cx + tx) * 0.5, (cy + ty) * 0.5, (cz + tz) * 0.5 + 0.02)), Vector((tx, ty, tz))], [0.048, 0.056, 0.012], [0.012, 0.010, 0.004], m_cream, weights={wb: 1.0}, camber=0.25, profile_segs=4)

    # Curving obsidian-navy tail blooming into a radiant mint-cyan & ivory tail plume!
    tail_rings = [
        {"pos": (0.0, -0.34, 0.39), "rx": 0.065, "ry": 0.065, "rot": (1.15, 0.0, 0.0)},
        {"pos": (0.0, -0.48, 0.45), "rx": 0.115, "ry": 0.112, "rot": (0.85, 0.0, 0.0)},
        {"pos": (0.0, -0.59, 0.58), "rx": 0.140, "ry": 0.132, "rot": (0.35, 0.0, 0.0)},
        {"pos": (0.0, -0.61, 0.72), "rx": 0.112, "ry": 0.105, "rot": (-0.25, 0.0, 0.0)},
        {"pos": (0.0, -0.54, 0.83), "rx": 0.055, "ry": 0.055, "rot": (-0.85, 0.0, 0.0)},
    ]

    def tail_weights(co):
        if co.z < 0.52:
            return smooth_blend_y(co.y, -0.50, -0.34, "Tail_1", "Pelvis")
        return smooth_blend_z(co.z, 0.52, 0.70, "Tail_1", "Tail_2")

    part.add_loft(tail_rings, m_coat, weights=tail_weights, segments=12)
    part.add_sphere((0.0, -0.54, 0.82), scale=(0.088, 0.102, 0.088), mat=m_mint, weights={"Tail_2": 1.0}, u_segs=10, v_rings=8)
    part.add_curved_strand([Vector((0.0, -0.52, 0.84)), Vector((0.0, -0.44, 0.94)), Vector((0.0, -0.36, 0.96))], [0.058, 0.068, 0.012], [0.044, 0.042, 0.008], m_cream, weights={"Tail_2": 1.0}, camber=0.18, profile_segs=5)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.25), None),
        ("Pelvis", (0.0, -0.18, 0.36), (0.0, 0.04, 0.37), "Root"),
        ("Chest", (0.0, 0.04, 0.37), (0.0, 0.24, 0.48), "Pelvis"),
        ("Head", (0.0, 0.27, 0.58), (0.0, 0.34, 0.78), "Chest"),
        ("Ear_L", (-0.09, 0.30, 0.78), (-0.21, 0.25, 1.02), "Head"),
        ("Ear_R", (0.09, 0.30, 0.78), (0.21, 0.25, 1.02), "Head"),
        ("Wing_L", (-0.11, 0.10, 0.49), (-0.52, -0.04, 0.65), "Chest"),
        ("Wing_R", (0.11, 0.10, 0.49), (0.52, -0.04, 0.65), "Chest"),
        ("Tail_1", (0.0, -0.34, 0.39), (0.0, -0.58, 0.58), "Pelvis"),
        ("Tail_2", (0.0, -0.58, 0.58), (0.0, -0.52, 0.84), "Tail_1"),
        ("Leg_FL", (-0.115, 0.155, 0.34), (-0.115, 0.17, 0.03), "Chest"),
        ("Leg_FR", (0.115, 0.155, 0.34), (0.115, 0.17, 0.03), "Chest"),
        ("Leg_BL", (-0.118, -0.235, 0.34), (-0.118, -0.22, 0.03), "Pelvis"),
        ("Leg_BR", (0.118, -0.235, 0.34), (0.118, -0.22, 0.03), "Pelvis"),
    ]
    arm = build_armature("PetFoundationRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.015 * s)},
            "Head": {"rot": (0.06 * s, 0.04 * c, 0.05 * math.sin(a * 0.5))},
            "Ear_L": {"rot": (0.08 * s, 0.0, -0.08 * c)},
            "Ear_R": {"rot": (0.08 * s, 0.0, 0.08 * c)},
            "Wing_L": {"rot": (0.0, 0.0, 0.12 * s)},
            "Wing_R": {"rot": (0.0, 0.0, -0.12 * s)},
            "Tail_1": {"rot": (0.06 * s, 0.22 * c, 0.0)},
            "Tail_2": {"rot": (0.10 * c, 0.25 * math.sin(a - 0.6), 0.0)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.025 * abs(s)), "rot": (0.05 * c, 0.0, 0.06 * s)},
            "Chest": {"rot": (-0.04 * c, 0.0, -0.06 * s)},
            "Head": {"rot": (0.08 * s, 0.0, 0.0)},
            "Wing_L": {"rot": (0.0, 0.0, 0.15 + 0.14 * s)},
            "Wing_R": {"rot": (0.0, 0.0, -0.15 - 0.14 * s)},
            "Tail_1": {"rot": (0.10 * c, 0.28 * s, 0.0)},
            "Tail_2": {"rot": (0.12 * s, 0.30 * c, 0.0)},
            "Leg_FL": {"rot": (0.52 * s, 0.0, 0.0)},
            "Leg_BR": {"rot": (0.52 * s, 0.0, 0.0)},
            "Leg_FR": {"rot": (-0.52 * s, 0.0, 0.0)},
            "Leg_BL": {"rot": (-0.52 * s, 0.0, 0.0)},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.22 + 0.08 * c), "rot": (-0.12 + 0.08 * s, 0.0, 0.0)},
            "Chest": {"rot": (0.06 * s, 0.0, 0.0)},
            "Head": {"rot": (0.16 - 0.05 * s, 0.0, 0.0)},
            "Ear_L": {"rot": (0.28, 0.0, 0.0)},
            "Ear_R": {"rot": (0.28, 0.0, 0.0)},
            "Wing_L": {"rot": (0.22 * c, 0.0, 0.72 * s)},
            "Wing_R": {"rot": (0.22 * c, 0.0, -0.72 * s)},
            "Tail_1": {"rot": (-0.30 + 0.12 * s, 0.0, 0.0)},
            "Tail_2": {"rot": (-0.18 + 0.15 * c, 0.0, 0.0)},
            "Leg_FL": {"rot": (-0.55, 0.0, 0.0)},
            "Leg_FR": {"rot": (-0.55, 0.0, 0.0)},
            "Leg_BL": {"rot": (-0.75, 0.0, 0.0)},
            "Leg_BR": {"rot": (-0.75, 0.0, 0.0)},
        }

    def pose_attack(t):
        if t < 0.30:
            k = t / 0.30
            return {
                "Pelvis": {"loc": (0.0, -0.10 * k, -0.06 * k), "rot": (0.16 * k, 0.0, 0.0)},
                "Head": {"rot": (-0.18 * k, 0.0, 0.0)},
                "Wing_L": {"rot": (0.0, 0.0, 0.55 * k)},
                "Wing_R": {"rot": (0.0, 0.0, -0.55 * k)},
                "Tail_1": {"rot": (0.25 * k, 0.0, 0.0)},
            }
        elif t < 0.65:
            k = math.sin(((t - 0.30) / 0.35) * math.pi)
            return {
                "Pelvis": {"loc": (0.0, 0.24 * k, 0.16 * k), "rot": (-0.28 * k, 0.0, 0.0)},
                "Head": {"rot": (0.22 * k, 0.0, 0.0)},
                "Wing_L": {"rot": (0.35 * k, 0.0, -0.65 * k)},
                "Wing_R": {"rot": (0.35 * k, 0.0, 0.65 * k)},
                "Leg_FL": {"rot": (0.75 * k, 0.0, 0.0)},
                "Leg_FR": {"rot": (0.75 * k, 0.0, 0.0)},
                "Tail_1": {"rot": (-0.35 * k, 0.0, 0.0)},
            }
        k = 1.0 - (t - 0.65) / 0.35
        return {
            "Pelvis": {"loc": (0.0, 0.04 * k, 0.02 * k), "rot": (-0.05 * k, 0.0, 0.0)},
            "Wing_L": {"rot": (0.0, 0.0, -0.15 * k)},
            "Wing_R": {"rot": (0.0, 0.0, 0.15 * k)},
        }

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Fly", 25, pose_fly, step=3)
    create_nla_action(arm, "Attack", 29, pose_attack, step=2)
    return export_glb("pet_foundation.glb", animated=True)


# =============================================================================
# 3. pet_echo.glb (循声团 — coral-aqua resonant water wisp)
# =============================================================================


def build_pet_echo():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetEcho")

    tex_body = make_painterly_gradient_tex("Tex_EchoBody", "#1578B8", "#35BCEE", "#B5F7FF", brush_strength=0.09, spots_hex="#E0FFFF", spots_freq=6, seed=51)
    tex_coral = make_painterly_gradient_tex("Tex_EchoCoral", "#E05A47", "#FF8F6B", "#FFD59E", brush_strength=0.08, seed=52)
    tex_eye = make_anime_eye_tex("Tex_EchoEye", "#0E4870", "#FFA833", "#FFF09E", "#FFFFFF", "#133C59")

    m_water = ml.get("Echo_Body", image=tex_body, roughness=0.20, specular=0.62, coat=0.55)
    m_belly = ml.get("Echo_Belly", "#CCF9FF", roughness=0.25, emission_hex="#7AEFFF", emission_strength=0.45)
    m_coral = ml.get("Echo_Coral", image=tex_coral, roughness=0.40, emission_image=tex_coral, emission_strength=0.22)
    m_crest = ml.get("Echo_Crest", "#6BFFFF", roughness=0.10, emission_hex="#5CEEFF", emission_strength=2.2)
    m_eye = ml.get("Echo_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.25)
    m_mouth = ml.get("Echo_Mouth", "#D95F6A", roughness=0.45)

    bc = Vector((0.0, 0.02, 0.30))

    def echo_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < 0.0:
            w = 1.0 + 0.16 * (-n.z)
            x *= w
            y *= w
        else:
            t = 1.0 - 0.18 * (n.z ** 1.4)
            x *= t
            y *= t
        return Vector((x, y, z))

    part.add_sphere(bc, scale=(0.245, 0.255, 0.235), mat=m_water, weights={"Body": 1.0}, u_segs=22, v_rings=16, deform_fn=echo_deform)
    part.add_sphere(bc + Vector((0.0, 0.115, -0.045)), scale=(0.175, 0.160, 0.155), mat=m_belly, weights={"Body": 1.0}, u_segs=16, v_rings=12)
    part.add_loft(
        [
            {"pos": (0.0, 0.04, 0.51), "rx": 0.055, "ry": 0.062},
            {"pos": (0.0, 0.02, 0.58), "rx": 0.052, "ry": 0.058},
            {"pos": (0.0, -0.02, 0.65), "rx": 0.022, "ry": 0.024, "cap_offset": 0.025},
        ],
        m_crest, weights={"Body": 0.4, "Crest": 0.6}, segments=14,
    )

    for s, sfx in ((-1, "L"), (1, "R")):
        fb = f"Fin_{sfx}"
        for fi, dz in enumerate((0.04, -0.02, -0.075)):
            pts = [bc + Vector((s * 0.22, 0.04, dz)), bc + Vector((s * 0.35, -0.01, dz + 0.025 - fi * 0.02)), bc + Vector((s * 0.42, -0.07, dz + 0.015 - fi * 0.03))]
            part.add_curved_strand(pts, [0.036, 0.040, 0.008], [0.014, 0.010, 0.004], m_coral, weights={fb: 1.0}, camber=0.25, profile_segs=6)
        part.add_painted_anime_eye(bc + Vector((s * 0.095, 0.238, 0.045)), side=s, scale=0.054, eye_mat=m_eye, brow_mat=m_coral, weights={"Body": 1.0}, yaw_deg=20.0, happy=True)

    spts = [bc + Vector((-0.045, 0.242, -0.042)), bc + Vector((0.0, 0.255, -0.058)), bc + Vector((0.045, 0.242, -0.042))]
    part.add_curved_strand(spts, [0.007, 0.010, 0.007], [0.005, 0.006, 0.005], m_mouth, weights={"Body": 1.0}, camber=0.0, profile_segs=5)

    part.add_loft(
        [
            {"pos": (0.0, -0.19, 0.24), "rx": 0.115, "ry": 0.095, "rot": (1.42, 0.0, 0.0)},
            {"pos": (0.0, -0.34, 0.21), "rx": 0.072, "ry": 0.062, "rot": (1.50, 0.0, 0.0)},
            {"pos": (0.0, -0.45, 0.22), "rx": 0.046, "ry": 0.038, "rot": (1.45, 0.0, 0.0)},
        ],
        m_water, weights=lambda co: smooth_blend_y(co.y, -0.36, -0.18, "Tail", "Body"), segments=14,
    )
    for s in (-1, 1):
        fluke_pts = [Vector((0.0, -0.43, 0.22)), Vector((s * 0.09, -0.54, 0.26)), Vector((s * 0.19, -0.63, 0.31))]
        part.add_curved_strand(fluke_pts, [0.050, 0.075, 0.014], [0.015, 0.012, 0.005], m_coral, weights={"Tail": 1.0}, camber=0.2, profile_segs=6)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.15), None),
        ("Body", (0.0, 0.02, 0.28), (0.0, 0.02, 0.52), "Root"),
        ("Crest", (0.0, 0.02, 0.52), (0.0, -0.02, 0.67), "Body"),
        ("Fin_L", (-0.22, 0.03, 0.30), (-0.42, -0.06, 0.30), "Body"),
        ("Fin_R", (0.22, 0.03, 0.30), (0.42, -0.06, 0.30), "Body"),
        ("Tail", (0.0, -0.24, 0.24), (0.0, -0.62, 0.28), "Body"),
    ]
    arm = build_armature("PetEchoRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.045 * s), "rot": (0.05 * c, 0.04 * s, 0.0)},
            "Crest": {"rot": (0.14 * s, 0.0, 0.0)},
            "Fin_L": {"rot": (0.0, 0.0, 0.22 * s)},
            "Fin_R": {"rot": (0.0, 0.0, -0.22 * s)},
            "Tail": {"rot": (0.08 * c, 0.28 * s, 0.0)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.055 * abs(s)), "rot": (-0.12 + 0.08 * c, 0.0, 0.14 * s)},
            "Crest": {"rot": (0.22 * c, 0.0, -0.15 * s)},
            "Fin_L": {"rot": (0.25 * s, 0.0, 0.35 * c)},
            "Fin_R": {"rot": (-0.25 * s, 0.0, -0.35 * c)},
            "Tail": {"rot": (0.12 * c, 0.48 * s, 0.0)},
        }

    def pose_attack(t):
        a = t * math.pi
        if t < 0.35:
            k = t / 0.35
            return {
                "Body": {"loc": (0.0, -0.12 * k, 0.06 * k), "scale": (1.12 * k + (1 - k), 0.88 * k + (1 - k), 0.92 * k + (1 - k))},
                "Fin_L": {"rot": (0.0, 0.0, 0.45 * k)},
                "Fin_R": {"rot": (0.0, 0.0, -0.45 * k)},
            }
        k = math.sin(((t - 0.35) / 0.65) * math.pi)
        return {
            "Body": {"loc": (0.0, 0.32 * k, 0.10 * k), "rot": (-0.25 * k, 0.0, 0.0), "scale": (0.90 * k + (1 - k), 1.18 * k + (1 - k), 0.94 * k + (1 - k))},
            "Tail": {"rot": (0.0, 0.65 * math.sin(a * 3.0) * k, 0.0)},
            "Fin_L": {"rot": (-0.55 * k, 0.0, -0.35 * k)},
            "Fin_R": {"rot": (-0.55 * k, 0.0, 0.35 * k)},
        }

    create_nla_action(arm, "Idle", 41, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_echo.glb", animated=True)


# =============================================================================
# 4. pet_moss.glb (苔甲 — mossy-shell blossom tortoise guardian)
# =============================================================================


def build_pet_moss():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetMoss")

    tex_skin = make_painterly_gradient_tex("Tex_MossSkin", "#6FA868", "#9BD18C", "#D1F0B8", brush_strength=0.09, seed=61)
    tex_shell = make_painterly_gradient_tex("Tex_MossShell", "#1F5742", "#348A62", "#69C265", brush_strength=0.14, spots_hex="#92E075", spots_freq=6, seed=62)
    tex_eye = make_anime_eye_tex("Tex_MossEye", "#4A2E14", "#D98A32", "#FFE07D", "#FFFFFF", "#2B3B28")

    m_skin = ml.get("Moss_Skin", image=tex_skin, roughness=0.66, specular=0.22)
    m_shell = ml.get("Moss_Shell", image=tex_shell, roughness=0.76, specular=0.20)
    m_belly = ml.get("Moss_Belly", "#EBE2C8", roughness=0.74)
    m_rim = ml.get("Moss_Rim", "#5D7064", roughness=0.80)
    m_flower = ml.get("Moss_Flower", "#FFD84D", roughness=0.32, emission_hex="#FFD240", emission_strength=1.5)
    m_eye = ml.get("Moss_Eye", image=tex_eye, roughness=0.10, emission_image=tex_eye, emission_strength=0.20)

    def shell_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < 0.0:
            z *= 0.25
        else:
            z *= 1.0 + 0.08 * (1.0 - n.x * n.x)
        return Vector((x, y, z))

    part.add_icosphere((0.0, -0.02, 0.28), scale=(0.35, 0.42, 0.34), subdivisions=2, mat=m_shell, weights={"Body": 1.0}, deform_fn=shell_deform, smooth=False)
    part.add_loft(
        [{"pos": (0.0, -0.02, 0.20), "rx": 0.34, "ry": 0.41}, {"pos": (0.0, -0.02, 0.26), "rx": 0.37, "ry": 0.44}, {"pos": (0.0, -0.02, 0.31), "rx": 0.35, "ry": 0.42}],
        m_rim, weights={"Body": 1.0}, segments=16, smooth=True,
    )
    part.add_sphere((0.0, -0.02, 0.21), scale=(0.31, 0.38, 0.09), mat=m_belly, weights={"Body": 1.0}, u_segs=14, v_rings=8)

    for pos, sc, subd in (
        ((0.0, -0.02, 0.56), (0.20, 0.22, 0.09), 2),
        ((-0.14, 0.08, 0.50), (0.14, 0.14, 0.075), 1),
        ((0.15, -0.08, 0.50), (0.15, 0.15, 0.075), 1),
        ((-0.10, -0.18, 0.49), (0.13, 0.14, 0.070), 1),
        ((0.12, 0.14, 0.48), (0.12, 0.13, 0.065), 1),
    ):
        part.add_icosphere(pos, scale=sc, subdivisions=subd, mat=m_shell, weights={"Body": 1.0}, smooth=True)

    part.add_curved_strand([Vector((0.0, -0.02, 0.60)), Vector((0.015, 0.0, 0.68)), Vector((0.0, 0.02, 0.74))], [0.016, 0.014, 0.010], [0.016, 0.014, 0.010], m_skin, weights={"Sprout": 1.0}, camber=0.0, profile_segs=6)
    for s in (-1, 1):
        part.add_curved_strand([Vector((0.01, 0.0, 0.67)), Vector((s * 0.07, 0.02, 0.70)), Vector((s * 0.12, 0.03, 0.68))], [0.022, 0.030, 0.008], [0.008, 0.006, 0.003], m_shell, weights={"Sprout": 1.0}, camber=0.2, profile_segs=5)
    for pi in range(5):
        ang = 2.0 * math.pi * pi / 5.0
        part.add_sphere((math.cos(ang) * 0.045, 0.02 + math.sin(ang) * 0.045, 0.755), scale=(0.030, 0.030, 0.018), mat=m_flower, weights={"Sprout": 1.0}, u_segs=8, v_rings=6)
    part.add_sphere((0.0, 0.02, 0.765), scale=(0.026, 0.026, 0.024), mat=m_flower, weights={"Sprout": 1.0}, u_segs=8, v_rings=6)

    part.add_loft(
        [{"pos": (0.0, 0.30, 0.25), "rx": 0.095, "ry": 0.090, "rot": (1.35, 0.0, 0.0)}, {"pos": (0.0, 0.42, 0.30), "rx": 0.088, "ry": 0.085, "rot": (1.15, 0.0, 0.0)}],
        m_skin, weights=lambda co: smooth_blend_y(co.y, 0.30, 0.40, "Body", "Head"), segments=14,
    )
    hc = Vector((0.0, 0.49, 0.34))
    part.add_sphere(hc, scale=(0.140, 0.150, 0.125), mat=m_skin, weights={"Head": 1.0}, u_segs=18, v_rings=14)
    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.072, 0.135, 0.022)), side=s, scale=0.042, eye_mat=m_eye, brow_mat=m_rim, weights={"Head": 1.0}, yaw_deg=26.0, happy=True)
    part.add_curved_strand([hc + Vector((-0.048, 0.132, -0.036)), hc + Vector((0.0, 0.150, -0.048)), hc + Vector((0.048, 0.132, -0.036))], [0.006, 0.008, 0.006], [0.004, 0.005, 0.004], m_rim, weights={"Head": 1.0}, camber=0.0, profile_segs=5)

    for lname, lx, ly in (("Leg_FL", -0.24, 0.20), ("Leg_FR", 0.24, 0.20), ("Leg_BL", -0.24, -0.24), ("Leg_BR", 0.24, -0.24)):
        part.add_loft(
            [{"pos": (lx, ly, 0.23), "rx": 0.088, "ry": 0.088}, {"pos": (lx, ly + 0.01, 0.11), "rx": 0.082, "ry": 0.084}, {"pos": (lx, ly + 0.015, 0.00), "rx": 0.092, "ry": 0.096}],
            m_skin, weights=lambda co, ln=lname: smooth_blend_z(co.z, 0.18, 0.24, ln, "Body"), segments=12,
        )
        for cx in (-0.040, 0.0, 0.040):
            part.add_sphere((lx + cx, ly + 0.092, 0.028), scale=(0.022, 0.030, 0.026), mat=m_belly, weights={lname: 1.0}, u_segs=6, v_rings=4)

    part.add_loft(
        [{"pos": (0.0, -0.39, 0.22), "rx": 0.055, "ry": 0.052, "rot": (1.50, 0.0, 0.0)}, {"pos": (0.0, -0.49, 0.19), "rx": 0.032, "ry": 0.030, "rot": (1.50, 0.0, 0.0)}, {"pos": (0.0, -0.55, 0.18), "rx": 0.010, "ry": 0.010, "rot": (1.50, 0.0, 0.0)}],
        m_skin, weights={"Tail": 1.0}, segments=10,
    )

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.15), None),
        ("Body", (0.0, -0.02, 0.26), (0.0, -0.02, 0.56), "Root"),
        ("Sprout", (0.0, -0.02, 0.60), (0.0, 0.02, 0.78), "Body"),
        ("Head", (0.0, 0.36, 0.29), (0.0, 0.56, 0.37), "Body"),
        ("Tail", (0.0, -0.39, 0.22), (0.0, -0.56, 0.18), "Body"),
        ("Leg_FL", (-0.24, 0.20, 0.22), (-0.24, 0.20, 0.02), "Body"),
        ("Leg_FR", (0.24, 0.20, 0.22), (0.24, 0.20, 0.02), "Body"),
        ("Leg_BL", (-0.24, -0.24, 0.22), (-0.24, -0.24, 0.02), "Body"),
        ("Leg_BR", (0.24, -0.24, 0.22), (0.24, -0.24, 0.02), "Body"),
    ]
    arm = build_armature("PetMossRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.012 * s)}, "Sprout": {"rot": (0.09 * s, 0.08 * c, 0.0)}, "Head": {"rot": (0.06 * s, 0.05 * c, 0.0)}, "Tail": {"rot": (0.0, 0.18 * s, 0.0)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.018 * abs(s)), "rot": (0.0, 0.07 * s, 0.05 * c)},
            "Sprout": {"rot": (0.14 * c, -0.14 * s, 0.0)},
            "Head": {"rot": (0.06 * c, -0.06 * s, 0.0)},
            "Tail": {"rot": (0.0, 0.25 * s, 0.0)},
            "Leg_FL": {"rot": (0.38 * s, 0.0, 0.0)},
            "Leg_BR": {"rot": (0.38 * s, 0.0, 0.0)},
            "Leg_FR": {"rot": (-0.38 * s, 0.0, 0.0)},
            "Leg_BL": {"rot": (-0.38 * s, 0.0, 0.0)},
        }

    def pose_attack(t):
        if t < 0.35:
            k = t / 0.35
            return {"Body": {"loc": (0.0, -0.08 * k, -0.04 * k), "rot": (0.14 * k, 0.0, 0.0)}, "Head": {"loc": (0.0, -0.06 * k, 0.0)}, "Sprout": {"rot": (-0.20 * k, 0.0, 0.0)}}
        k = math.sin(((t - 0.35) / 0.65) * math.pi)
        return {"Body": {"loc": (0.0, 0.26 * k, 0.06 * k), "rot": (-0.18 * k, 0.0, 0.0)}, "Head": {"rot": (-0.12 * k, 0.0, 0.0)}, "Sprout": {"rot": (0.32 * k, 0.0, 0.0)}, "Leg_FL": {"rot": (-0.40 * k, 0.0, 0.0)}, "Leg_FR": {"rot": (-0.40 * k, 0.0, 0.0)}}

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Walk", 29, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_moss.glb", animated=True)


# =============================================================================
# 5. enemy_slime.glb (杂音团子 — bouncy purple-coral noise slime)
# =============================================================================


def build_enemy_slime():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("EnemySlime")

    tex_body = make_painterly_gradient_tex("Tex_SlimeBody", "#4C1D95", "#7C3AED", "#C084FC", brush_strength=0.11, spots_hex="#FF5D73", spots_freq=6, seed=71)
    tex_eye = make_anime_eye_tex("Tex_SlimeEye", "#7F1D1D", "#FF8C00", "#FFE566", "#FFF8E1", "#2A0B3B")

    m_body = ml.get("Slime_Body", image=tex_body, roughness=0.22, specular=0.65, coat=0.55)
    m_belly = ml.get("Slime_Core", "#FF5D73", roughness=0.26, emission_hex="#FF5D73", emission_strength=0.70)
    m_crest = ml.get("Slime_Crest", "#FF477E", roughness=0.28, emission_hex="#FF477E", emission_strength=1.0)
    m_wisp = ml.get("Slime_Wisp", "#FFA94D", roughness=0.16, emission_hex="#FFA94D", emission_strength=1.9)
    m_eye = ml.get("Slime_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.45)
    m_fang = ml.get("Slime_Fang", "#FFF8F0", roughness=0.25)
    m_mouth = ml.get("Slime_Mouth", "#2A0F2E", roughness=0.50)

    def slime_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < -0.15:
            skirt = 1.0 + 0.34 * ((-n.z - 0.15) ** 1.1)
            x *= skirt
            y *= skirt
            z = max(-0.275, z * 0.85)
        ang = math.atan2(n.y, n.x)
        if n.z < 0.1:
            wave = 1.0 + 0.06 * math.sin(ang * 5.0) * (1.0 - max(0.0, n.z))
            x *= wave
            y *= wave
        return Vector((x, y, z))

    part.add_sphere((0.0, 0.0, 0.275), scale=(0.34, 0.33, 0.31), mat=m_body, weights=lambda co: smooth_blend_z(co.z, 0.05, 0.28, "Root", "Body"), u_segs=22, v_rings=16, deform_fn=slime_deform)
    part.add_sphere((0.0, 0.17, 0.19), scale=(0.20, 0.16, 0.15), mat=m_belly, weights={"Body": 1.0}, u_segs=14, v_rings=10)

    for bpos, bdir, blen, brad in (
        ((0.0, 0.08, 0.54), (0.0, 0.28, 0.96), 0.19, 0.052),
        ((0.0, -0.05, 0.55), (0.0, -0.15, 0.98), 0.24, 0.060),
        ((0.0, -0.18, 0.49), (0.0, -0.45, 0.88), 0.20, 0.052),
        ((0.0, -0.28, 0.38), (0.0, -0.68, 0.72), 0.16, 0.044),
        ((-0.14, -0.06, 0.50), (-0.45, -0.10, 0.88), 0.16, 0.040),
        ((0.14, -0.06, 0.50), (0.45, -0.10, 0.88), 0.16, 0.040),
    ):
        part.add_crystal(bpos, bdir, blen, brad, m_crest, weights={"Body": 1.0}, sides=5)

    for s in (-1, 1):
        part.add_painted_anime_eye(Vector((s * 0.125, 0.308, 0.34)), side=s, scale=0.058, eye_mat=m_eye, brow_mat=m_crest, weights={"Body": 1.0}, yaw_deg=22.0, angry=0.95)
        part.add_crystal((s * 0.058, 0.334, 0.242), (0.0, 0.20, -1.0), 0.042, 0.017, m_fang, weights={"Body": 1.0}, sides=4)

    part.add_sphere((0.0, 0.312, 0.215), scale=(0.115, 0.036, 0.048), mat=m_mouth, weights={"Body": 1.0}, u_segs=14, v_rings=8)

    for s, sfx in ((-1, "L"), (1, "R")):
        ab = f"Ant_{sfx}"
        apts = [Vector((s * 0.12, 0.10, 0.53)), Vector((s * 0.22, 0.14, 0.68)), Vector((s * 0.28, 0.08, 0.80)), Vector((s * 0.25, 0.02, 0.88))]
        part.add_curved_strand(apts, [0.022, 0.018, 0.014, 0.010], [0.022, 0.018, 0.014, 0.010], m_crest, weights=lambda co, abn=ab: smooth_blend_z(co.z, 0.54, 0.66, "Body", abn), camber=0.0, profile_segs=6)
        part.add_sphere((s * 0.25, 0.02, 0.89), scale=(0.045, 0.045, 0.045), mat=m_wisp, weights={ab: 1.0}, u_segs=10, v_rings=8)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.14), None),
        ("Body", (0.0, 0.0, 0.14), (0.0, 0.0, 0.56), "Root"),
        ("Ant_L", (-0.12, 0.10, 0.53), (-0.25, 0.02, 0.90), "Body"),
        ("Ant_R", (0.12, 0.10, 0.53), (0.25, 0.02, 0.90), "Body"),
    ]
    arm = build_armature("EnemySlimeRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        sq = 1.0 + 0.11 * s
        wd = 1.0 / math.sqrt(sq)
        return {"Body": {"loc": (0.0, 0.0, max(0.0, 0.06 * s)), "scale": (wd, wd, sq), "rot": (0.06 * c, 0.08 * s, 0.0)}, "Ant_L": {"rot": (0.22 * c, 0.0, 0.18 * s)}, "Ant_R": {"rot": (-0.22 * c, 0.0, -0.18 * s)}}

    def pose_attack(t):
        if t < 0.30:
            k = t / 0.30
            return {"Body": {"loc": (0.0, -0.06 * k, -0.04 * k), "scale": (1.24 * k + (1 - k), 1.24 * k + (1 - k), 0.72 * k + (1 - k))}, "Ant_L": {"rot": (-0.35 * k, 0.0, 0.35 * k)}, "Ant_R": {"rot": (-0.35 * k, 0.0, -0.35 * k)}}
        elif t < 0.68:
            k = math.sin(((t - 0.30) / 0.38) * math.pi)
            return {"Body": {"loc": (0.0, 0.34 * k, 0.28 * k), "rot": (-0.38 * k, 0.0, 0.0), "scale": (0.86 * k + (1 - k), 1.15 * k + (1 - k), 1.26 * k + (1 - k))}, "Ant_L": {"rot": (0.65 * k, 0.0, -0.25 * k)}, "Ant_R": {"rot": (0.65 * k, 0.0, 0.25 * k)}}
        k = math.sin(((t - 0.68) / 0.32) * math.pi)
        return {"Body": {"scale": (1.18 * k + (1 - k), 1.18 * k + (1 - k), 0.80 * k + (1 - k))}}

    create_nla_action(arm, "Idle", 33, pose_idle, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("enemy_slime.glb", animated=True)


# =============================================================================
# 6. boss_rockbear.glb (晶背岩熊 — imposing crystal-backed guardian bear)
# =============================================================================


def build_boss_rockbear():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("BossRockbear")

    tex_rock = make_painterly_gradient_tex("Tex_BearRock", "#333A4A", "#5B677D", "#8997B0", brush_strength=0.14, spots_hex="#4C9670", spots_freq=6, seed=81)
    tex_crys = make_painterly_gradient_tex("Tex_BearCrys", "#0D7D94", "#28E0D4", "#B5FFF9", brush_strength=0.08, seed=82)
    tex_eye = make_anime_eye_tex("Tex_BearEye", "#0A5A6E", "#2EF2FF", "#C4FFFF", "#152536", "#232A36")

    m_rock = ml.get("Bear_Rock", image=tex_rock, roughness=0.82, specular=0.22)
    m_rock_dk = ml.get("Bear_Slate", "#3A4252", roughness=0.85)
    m_belly = ml.get("Bear_Belly", "#8E99AB", roughness=0.78)
    m_crys = ml.get("Bear_Crystal", image=tex_crys, roughness=0.12, specular=0.80, emission_image=tex_crys, emission_strength=1.8)
    m_eye = ml.get("Bear_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=1.4)
    m_nose = ml.get("Bear_Nose", "#1E222B", roughness=0.35)
    m_mouth = ml.get("Bear_Mouth", "#401826", roughness=0.50)
    m_fang = ml.get("Bear_Fang", "#F5F2E8", roughness=0.30)
    m_claw = ml.get("Bear_Claw", "#D6CFC0", roughness=0.45)

    torso_rings = [
        {"pos": (0.0, -0.15, 0.52), "rx": 0.44, "ry": 0.40, "super_p": 2.4},
        {"pos": (0.0, -0.10, 0.82), "rx": 0.58, "ry": 0.50, "super_p": 2.3},
        {"pos": (0.0, -0.02, 1.18), "rx": 0.68, "ry": 0.58, "super_p": 2.2, "front_scale": 1.12},
        {"pos": (0.0, 0.06, 1.56), "rx": 0.78, "ry": 0.64, "super_p": 2.3, "front_scale": 1.08},
        {"pos": (0.0, 0.08, 1.88), "rx": 0.56, "ry": 0.48, "super_p": 2.2},
    ]

    def bear_torso_weights(co):
        return smooth_blend_z(co.z, 0.80, 1.10, "Pelvis", "Chest") if co.z < 1.05 else {"Chest": 1.0}

    part.add_loft(torso_rings, m_rock, weights=bear_torso_weights, segments=18)
    part.add_sphere((0.0, 0.34, 1.12), scale=(0.45, 0.36, 0.56), mat=m_belly, weights=bear_torso_weights, u_segs=14, v_rings=10)
    for s in (-1, 1):
        part.add_icosphere((s * 0.64, 0.02, 1.62), scale=(0.36, 0.38, 0.32), subdivisions=2, mat=m_rock_dk, weights={"Chest": 1.0}, smooth=False)

    hc = Vector((0.0, 0.52, 1.82))
    part.add_sphere(hc, scale=(0.42, 0.39, 0.35), mat=m_rock, weights={"Head": 1.0}, u_segs=18, v_rings=14)
    part.add_box(hc + Vector((0.0, 0.29, 0.14)), size=(0.62, 0.24, 0.14), mat=m_rock_dk, weights={"Head": 1.0}, rot=(0.14, 0.0, 0.0), bevel=0.04, smooth=False)
    for s in (-1, 1):
        part.add_sphere(hc + Vector((s * 0.32, -0.02, 0.28)), scale=(0.13, 0.09, 0.13), mat=m_rock_dk, weights={"Head": 1.0}, u_segs=10, v_rings=8)
        part.add_painted_anime_eye(hc + Vector((s * 0.175, 0.366, 0.042)), side=s, scale=0.078, eye_mat=m_eye, brow_mat=m_rock_dk, weights={"Head": 1.0}, yaw_deg=18.0, angry=0.85)
        part.add_crystal(hc + Vector((s * 0.11, 0.42, -0.13)), (0.0, 0.15, -1.0), 0.095, 0.034, m_fang, weights={"Head": 1.0}, sides=4)
        part.add_crystal(hc + Vector((s * 0.095, 0.40, -0.18)), (0.0, 0.15, 1.0), 0.075, 0.028, m_fang, weights={"Jaw": 1.0}, sides=4)

    part.add_loft(
        [{"pos": hc + Vector((0.0, 0.26, -0.03)), "rx": 0.24, "ry": 0.17, "rot": (1.57, 0.0, 0.0)}, {"pos": hc + Vector((0.0, 0.48, -0.05)), "rx": 0.19, "ry": 0.13, "rot": (1.57, 0.0, 0.0)}],
        m_belly, weights={"Head": 1.0}, segments=14,
    )
    part.add_sphere(hc + Vector((0.0, 0.51, 0.01)), scale=(0.095, 0.065, 0.060), mat=m_nose, weights={"Head": 1.0}, u_segs=10, v_rings=8)
    part.add_loft(
        [{"pos": hc + Vector((0.0, 0.18, -0.17)), "rx": 0.22, "ry": 0.12, "rot": (1.42, 0.0, 0.0)}, {"pos": hc + Vector((0.0, 0.44, -0.22)), "rx": 0.17, "ry": 0.09, "rot": (1.42, 0.0, 0.0)}],
        m_rock_dk, weights={"Jaw": 1.0}, segments=14,
    )
    part.add_sphere(hc + Vector((0.0, 0.30, -0.16)), scale=(0.15, 0.14, 0.05), mat=m_mouth, weights={"Jaw": 1.0}, u_segs=10, v_rings=6)

    for bpos, bdir, blen, brad in (
        ((0.0, -0.24, 1.78), (0.0, -0.22, 0.97), 0.54, 0.128),
        ((0.0, -0.45, 1.48), (0.0, -0.50, 0.86), 0.48, 0.115),
        ((0.0, -0.55, 1.15), (0.0, -0.72, 0.68), 0.40, 0.095),
        ((-0.52, -0.10, 1.78), (-0.52, -0.20, 0.83), 0.54, 0.120),
        ((-0.68, -0.16, 1.66), (-0.78, -0.22, 0.58), 0.42, 0.095),
        ((-0.36, -0.34, 1.62), (-0.42, -0.52, 0.74), 0.44, 0.100),
        ((0.52, -0.10, 1.78), (0.52, -0.20, 0.83), 0.54, 0.120),
        ((0.68, -0.16, 1.66), (0.78, -0.22, 0.58), 0.42, 0.095),
        ((0.36, -0.34, 1.62), (0.42, -0.52, 0.74), 0.44, 0.100),
    ):
        part.add_crystal(bpos, bdir, blen, brad, m_crys, weights={"Chest": 1.0}, sides=6)

    for s, sfx in ((-1, "L"), (1, "R")):
        ab, fb, lb = f"Arm_{sfx}", f"Forearm_{sfx}", f"Leg_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.76, 0.08, 1.50), "rx": 0.25, "ry": 0.26, "rot": (0.0, -s * 0.22, 0.0)},
                {"pos": (s * 0.86, 0.16, 1.06), "rx": 0.24, "ry": 0.25, "rot": (0.0, -s * 0.12, 0.0)},
                {"pos": (s * 0.88, 0.28, 0.62), "rx": 0.26, "ry": 0.28, "rot": (0.15, 0.0, 0.0)},
                {"pos": (s * 0.84, 0.38, 0.32), "rx": 0.24, "ry": 0.26, "rot": (0.20, 0.0, 0.0)},
            ],
            m_rock, weights=lambda co, abn=ab, fbn=fb: smooth_blend_z(co.z, 0.96, 1.18, fbn, abn), segments=14,
        )
        part.add_icosphere((s * 0.86, 0.30, 0.64), scale=(0.28, 0.28, 0.16), subdivisions=1, mat=m_rock_dk, weights={fb: 1.0}, smooth=False)
        part.add_sphere((s * 0.84, 0.42, 0.28), scale=(0.25, 0.27, 0.18), mat=m_rock_dk, weights={fb: 1.0}, u_segs=12, v_rings=8)
        for cx in (-0.11, 0.0, 0.11):
            part.add_crystal((s * 0.84 + cx, 0.60, 0.24), (0.0, 0.92, -0.38), 0.18, 0.045, m_claw, weights={fb: 1.0}, sides=5)

        part.add_loft(
            [{"pos": (s * 0.38, -0.14, 0.68), "rx": 0.26, "ry": 0.28}, {"pos": (s * 0.40, -0.12, 0.34), "rx": 0.23, "ry": 0.25}, {"pos": (s * 0.40, -0.05, 0.00), "rx": 0.26, "ry": 0.34, "front_scale": 1.25}],
            m_rock_dk, weights=lambda co, lbn=lb: smooth_blend_z(co.z, 0.48, 0.66, lbn, "Pelvis"), segments=14,
        )
        for cx in (-0.11, 0.0, 0.11):
            part.add_crystal((s * 0.40 + cx, 0.26, 0.07), (0.0, 0.98, -0.18), 0.15, 0.042, m_claw, weights={lb: 1.0}, sides=5)

    part.add_icosphere((0.0, -0.54, 0.68), scale=(0.14, 0.16, 0.14), subdivisions=1, mat=m_rock_dk, weights={"Pelvis": 1.0}, smooth=False)
    mesh_obj = part.to_object()

    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.40), None),
        ("Pelvis", (0.0, -0.12, 0.65), (0.0, -0.05, 1.05), "Root"),
        ("Chest", (0.0, -0.05, 1.05), (0.0, 0.08, 1.72), "Pelvis"),
        ("Head", (0.0, 0.30, 1.75), (0.0, 0.68, 1.92), "Chest"),
        ("Jaw", (0.0, 0.56, 1.66), (0.0, 0.94, 1.60), "Head"),
        ("Arm_L", (-0.72, 0.08, 1.50), (-0.86, 0.18, 1.02), "Chest"),
        ("Forearm_L", (-0.86, 0.18, 1.02), (-0.84, 0.42, 0.28), "Arm_L"),
        ("Arm_R", (0.72, 0.08, 1.50), (0.86, 0.18, 1.02), "Chest"),
        ("Forearm_R", (0.86, 0.18, 1.02), (0.84, 0.42, 0.28), "Arm_R"),
        ("Leg_L", (-0.39, -0.14, 0.65), (-0.39, -0.08, 0.05), "Pelvis"),
        ("Leg_R", (0.39, -0.14, 0.65), (0.39, -0.08, 0.05), "Pelvis"),
    ]
    arm = build_armature("BossRockbearRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.035 * s)},
            "Chest": {"rot": (-0.05 * s, 0.0, 0.04 * c)},
            "Head": {"rot": (0.06 * s, 0.05 * c, 0.0)},
            "Jaw": {"rot": (0.14 + 0.10 * max(0.0, s), 0.0, 0.0)},
            "Arm_L": {"rot": (0.08 * s, 0.0, -0.06 - 0.04 * s)},
            "Arm_R": {"rot": (0.08 * s, 0.0, 0.06 + 0.04 * s)},
        }

    def pose_attack(t):
        if t < 0.42:
            k = t / 0.42
            return {
                "Pelvis": {"loc": (0.0, -0.12 * k, 0.10 * k), "rot": (0.20 * k, 0.0, 0.0)},
                "Chest": {"rot": (0.22 * k, 0.0, 0.0)},
                "Head": {"rot": (0.28 * k, 0.0, 0.0)},
                "Jaw": {"rot": (0.68 * k, 0.0, 0.0)},
                "Arm_L": {"rot": (1.35 * k, 0.0, -0.45 * k)},
                "Forearm_L": {"rot": (0.45 * k, 0.0, 0.0)},
                "Arm_R": {"rot": (1.35 * k, 0.0, 0.45 * k)},
                "Forearm_R": {"rot": (0.45 * k, 0.0, 0.0)},
            }
        elif t < 0.68:
            e = ((t - 0.42) / 0.26) ** 2
            return {
                "Pelvis": {"loc": (0.0, 0.22 * e - 0.12 * (1 - e), -0.16 * e + 0.10 * (1 - e)), "rot": (-0.32 * e + 0.20 * (1 - e), 0.0, 0.0)},
                "Chest": {"rot": (-0.30 * e + 0.22 * (1 - e), 0.0, 0.0)},
                "Head": {"rot": (-0.20 * e + 0.28 * (1 - e), 0.0, 0.0)},
                "Jaw": {"rot": (0.75 * (1 - e) + 0.25 * e, 0.0, 0.0)},
                "Arm_L": {"rot": (0.30 * e + 1.35 * (1 - e), 0.0, -0.10 * e - 0.45 * (1 - e))},
                "Forearm_L": {"rot": (0.20 * e + 0.45 * (1 - e), 0.0, 0.0)},
                "Arm_R": {"rot": (0.30 * e + 1.35 * (1 - e), 0.0, 0.10 * e + 0.45 * (1 - e))},
                "Forearm_R": {"rot": (0.20 * e + 0.45 * (1 - e), 0.0, 0.0)},
            }
        k = 1.0 - (t - 0.68) / 0.32
        return {"Pelvis": {"loc": (0.0, 0.22 * k, -0.16 * k), "rot": (-0.32 * k, 0.0, 0.0)}, "Chest": {"rot": (-0.30 * k, 0.0, 0.0)}, "Head": {"rot": (-0.20 * k, 0.0, 0.0)}, "Jaw": {"rot": (0.25 * k, 0.0, 0.0)}, "Arm_L": {"rot": (0.30 * k, 0.0, -0.10 * k)}, "Arm_R": {"rot": (0.30 * k, 0.0, 0.10 * k)}}

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Attack", 37, pose_attack, step=2)
    return export_glb("boss_rockbear.glb", animated=True)
