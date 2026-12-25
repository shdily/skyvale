"""
Phase 2 Secret Sanctuary Legendary Companion Species (4 new rigged & animated GLBs):
  - pet_cavern_spark.glb (晶响灵/晶簇灵 - Dawn Cavern turquoise crystal sprite, Idle/Walk/Attack)
  - pet_foam_fin.glb     (瀑影鳐/沫鳍飞鳐 - Waterfall Grotto sky-manta ray, Idle/Walk/Attack/Fly)
  - pet_prism_moth.glb   (镜纱蛾/幻镜灵蝶 - Mirror Illusion stained-glass spirit moth, Idle/Walk/Attack/Fly)
  - pet_astral_echo.glb  (星穹残响/星屑和声灵 - Tide Echo Ruins celestial astrolabe spirit, Idle/Walk/Attack/Fly)
"""

import bpy
import math
import numpy as np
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
    make_multistop_gradient_tex,
    make_anime_eye_tex,
    make_feather_tex,
    array_to_blender_image,
    hex_rgb,
    painterly_brush_field,
)


# =============================================================================
# 1. pet_cavern_spark.glb (晶响灵/晶簇灵 — Dawn Cavern bioluminescent crystal sprite)
# =============================================================================


def build_pet_cavern_spark():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetCavernSpark")

    tex_crys = make_painterly_gradient_tex("Tex_SparkCrys", "#0D7D8C", "#3FE8DE", "#D9FFFF", brush_strength=0.09, seed=211)
    tex_slate = make_painterly_gradient_tex("Tex_SparkSlate", "#2D3B4E", "#4F6580", "#8CA5C2", brush_strength=0.11, seed=212)
    tex_eye = make_anime_eye_tex("Tex_SparkEye", "#0A5266", "#3CF5E8", "#FFFFFF", "#FFFFFF", "#123240")

    m_crys = ml.get("Spark_Crystal", image=tex_crys, roughness=0.14, specular=0.80, emission_image=tex_crys, emission_strength=0.95)
    m_slate = ml.get("Spark_Slate", image=tex_slate, roughness=0.68)
    m_gold = ml.get("Spark_Gold", "#F5CF62", roughness=0.22, metallic=0.88)
    m_eye = ml.get("Spark_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.35)

    # Faceted glowing crystal diamond torso hovering just above Z=0.06
    part.add_crystal((0.0, 0.0, 0.38), (0.0, 0.0, 1.0), 0.34, 0.22, m_crys, weights={"Body": 1.0}, sides=6)
    part.add_crystal((0.0, 0.0, 0.38), (0.0, 0.0, -1.0), 0.32, 0.22, m_slate, weights={"Body": 1.0}, sides=6)
    # Central smooth face core nested on front facet
    part.add_sphere((0.0, 0.06, 0.44), scale=(0.18, 0.16, 0.16), mat=m_crys, weights={"Body": 1.0}, u_segs=16, v_rings=12)
    for s in (-1, 1):
        part.add_painted_anime_eye(Vector((s * 0.072, 0.214, 0.45)), side=s, scale=0.046, eye_mat=m_eye, brow_mat=m_gold, weights={"Body": 1.0}, yaw_deg=18.0, happy=True)

    # Orbiting gold crystal crown halo
    part.add_torus((0.0, 0.0, 0.78), 0.14, 0.018, (0.20, 0.12, 0.0), m_gold, weights={"Halo": 1.0}, major_segs=22, minor_segs=6)
    part.add_crystal((0.0, 0.0, 0.74), (0.0, 0.0, 1.0), 0.18, 0.052, m_crys, weights={"Halo": 1.0}, sides=6)

    # Twin levitating shoulder crystal clusters (Left & Right)
    for s, sfx in ((-1, "L"), (1, "R")):
        sb = f"Shard_{sfx}"
        part.add_crystal((s * 0.32, -0.02, 0.42), (s * 0.35, 0.05, 0.94), 0.34, 0.075, m_crys, weights={sb: 1.0}, sides=6)
        part.add_crystal((s * 0.32, -0.02, 0.42), (s * 0.15, -0.08, -0.98), 0.20, 0.058, m_slate, weights={sb: 1.0}, sides=6)
        part.add_crystal((s * 0.44, -0.06, 0.50), (s * 0.65, -0.10, 0.75), 0.22, 0.050, m_crys, weights={sb: 1.0}, sides=6)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.10), None),
        ("Body", (0.0, 0.0, 0.38), (0.0, 0.0, 0.72), "Root"),
        ("Halo", (0.0, 0.0, 0.74), (0.0, 0.0, 0.92), "Body"),
        ("Shard_L", (-0.32, -0.02, 0.42), (-0.42, -0.04, 0.74), "Body"),
        ("Shard_R", (0.32, -0.02, 0.42), (0.42, -0.04, 0.74), "Body"),
    ]
    arm = build_armature("PetCavernSparkRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.055 * s), "rot": (0.05 * c, 0.0, 0.06 * s)}, "Halo": {"rot": (0.0, 0.0, a)}, "Shard_L": {"loc": (0.0, 0.0, 0.04 * c), "rot": (0.12 * s, 0.0, 0.10 * c)}, "Shard_R": {"loc": (0.0, 0.0, -0.04 * c), "rot": (-0.12 * s, 0.0, -0.10 * c)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.06 * abs(s)), "rot": (-0.18, 0.10 * s, 0.0)}, "Halo": {"rot": (0.0, 0.0, a)}, "Shard_L": {"rot": (-0.28, 0.0, 0.25 * c)}, "Shard_R": {"rot": (-0.28, 0.0, -0.25 * c)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.28 * k, 0.12 * k), "rot": (-0.22 * k, 0.0, 0.0)}, "Halo": {"rot": (0.0, 0.0, t * 4.0 * math.pi)}, "Shard_L": {"loc": (0.0, 0.22 * k, 0.0), "rot": (-0.85 * k, 0.0, 0.0)}, "Shard_R": {"loc": (0.0, 0.22 * k, 0.0), "rot": (-0.85 * k, 0.0, 0.0)}}

    create_nla_action(arm, "Idle", 41, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_cavern_spark.glb", animated=True)


# =============================================================================
# 2. pet_foam_fin.glb (铃潮飞鳐 — Phase 4 1:1 parity with grotto-bank-1080p.png / ray())
#    <= 2,800 tris, rigged Idle / Walk / Fly / Attack
# =============================================================================


def build_pet_foam_fin():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetFoamFin")

    # Authentic SanctuaryGuardians.ts ray() palette: navy, blue, cyan, light, pearl, coral, gold, ink
    tex_navy = make_painterly_gradient_tex("Tex_RayNavy", "#122B52", "#193A68", "#2875A9", brush_strength=0.09, spots_hex="#63E6FF", spots_freq=6, seed=221)
    tex_cyan = make_painterly_gradient_tex("Tex_RayCyan", "#207DA8", "#30B7D3", "#A5FFEF", brush_strength=0.08, seed=222)
    tex_pearl = make_painterly_gradient_tex("Tex_RayPearl", "#EAE3CE", "#FFFCF0", "#FFFFFF", brush_strength=0.05, seed=223)
    tex_eye = make_anime_eye_tex("Tex_RayEye", "#1B4666", "#387089", "#A5FFEF", "#FFFFFF", "#201933")

    m_navy = ml.get("Ray_Navy", image=tex_navy, roughness=0.28, specular=0.58, coat=0.35)
    m_cyan = ml.get("Ray_Cyan", image=tex_cyan, roughness=0.24, specular=0.62, emission_image=tex_cyan, emission_strength=0.22)
    m_pearl = ml.get("Ray_Pearl", image=tex_pearl, roughness=0.40)
    m_coral = ml.get("Ray_Coral", "#FA805B", roughness=0.42)
    m_gold = ml.get("Ray_Gold", "#F1AD48", roughness=0.24, metallic=0.84)
    m_ink = ml.get("Ray_Ink", "#201933", roughness=0.28)
    m_crystal = ml.get("Ray_Crystal", "#5FF5FF", roughness=0.10, emission_hex="#63F7FF", emission_strength=2.35)
    m_eye = ml.get("Ray_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.28)

    # 1. Plump, smiling sky-manta central torso floating gracefully at Z=0.52 (ground clearance Z >= 0.10)
    part.add_sphere((0.0, 0.04, 0.54), scale=(0.36, 0.42, 0.18), mat=m_navy, weights={"Body": 1.0}, u_segs=18, v_rings=10)
    # Warm pearl cream underbelly & smiling lower face cushion
    part.add_sphere((0.0, 0.08, 0.44), scale=(0.31, 0.37, 0.12), mat=m_pearl, weights={"Body": 1.0}, u_segs=16, v_rings=8)
    # Cyan dorsal stripe dome & sleek swept dorsal crest fin
    part.add_curved_strand(
        [Vector((0.0, 0.10, 0.70)), Vector((0.0, -0.06, 0.86)), Vector((0.0, -0.26, 0.80))],
        [0.055, 0.080, 0.012], [0.024, 0.018, 0.006], m_cyan, weights={"Body": 1.0}, camber=0.18, profile_segs=5,
    )
    # Cute rounded pearl forehead jewel & golden tiara trim
    part.add_crystal((0.0, 0.34, 0.65), (0.0, 0.55, 0.84), 0.095, 0.036, m_crystal, weights={"Body": 1.0}, sides=4)
    part.add_sphere((0.0, 0.35, 0.64), scale=(0.044, 0.024, 0.044), mat=m_gold, weights={"Body": 1.0}, u_segs=8, v_rings=6)

    # 2. Adorable smiling face: big expressive eyes, coral cheek blushes, warm smile arc!
    smile_pts = [
        Vector((-0.11, 0.405, 0.485)),
        Vector((-0.05, 0.435, 0.462)),
        Vector((0.00, 0.445, 0.456)),
        Vector((0.05, 0.435, 0.462)),
        Vector((0.11, 0.405, 0.485)),
    ]
    part.add_curved_strand(smile_pts, [0.012, 0.014, 0.015, 0.014, 0.012], [0.009, 0.010, 0.010, 0.010, 0.009], m_ink, weights={"Body": 1.0}, camber=0.0, profile_segs=4)

    for s, sfx in ((-1, "L"), (1, "R")):
        # Sparkling expressive anime eyes positioned cleanly proud of the manta brow dome + coral cheek blushes!
        part.add_painted_anime_eye(Vector((s * 0.138, 0.422, 0.548)), side=s, scale=0.058, eye_mat=m_eye, brow_mat=m_gold, weights={"Body": 1.0}, yaw_deg=20.0, pitch_deg=-10.0, happy=True)
        part.add_sphere((s * 0.215, 0.352, 0.488), scale=(0.052, 0.028, 0.030), rot=(0.0, 0.0, -s * 0.42), mat=m_coral, weights={"Body": 1.0}, u_segs=8, v_rings=6)

        # Forward curled cephalic horn/scoop fins (classic manta ray silhouette!)
        part.add_curved_strand(
            [Vector((s * 0.20, 0.32, 0.53)), Vector((s * 0.28, 0.50, 0.58)), Vector((s * 0.22, 0.64, 0.61)), Vector((s * 0.15, 0.69, 0.59))],
            [0.052, 0.058, 0.034, 0.010], [0.024, 0.020, 0.012, 0.006], m_navy, weights={"Body": 1.0}, camber=0.22, profile_segs=5,
        )
        part.add_sphere((s * 0.16, 0.68, 0.59), scale=(0.020, 0.026, 0.020), mat=m_gold, weights={"Body": 1.0}, u_segs=6, v_rings=5)

        # 3. Broad sweeping upward-arched diamond wings (wingspan ~2.10m matching grotto-bank-1080p.png!)
        wb = f"Wing_{sfx}"
        w_rows, w_cols = 5, 6
        grid = []
        for r in range(w_rows):
            v = r / float(w_rows - 1)  # 0 front leading edge -> 1 rear trailing edge
            row = []
            for c in range(w_cols):
                u = c / float(w_cols - 1)  # 0 shoulder -> 1 wingtip
                x = s * (0.26 + u * 0.78)
                front_y = 0.32 - u * 0.36
                back_y = -0.34 + u * 0.22
                y = front_y * (1.0 - v) + back_y * v
                # Graceful arched wing camber lifting toward the wingtip
                arch_z = 0.54 + math.sin(u * math.pi * 0.78) * 0.18 + (u * u) * 0.08 - 0.05 * (v - 0.5)
                row.append(Vector((x, y, arch_z)))
            grid.append(row)
        part.add_thick_sheet(grid, thickness=0.046, mat=m_navy, weights=lambda co, wbn=wb: smooth_blend_y(abs(co.x), 0.26, 0.42, "Body", wbn))

        # Gleaming golden leading-edge wing trim + coral accent rim along entire swept front!
        lead_pts = [grid[0][c] + Vector((0.0, 0.022, 0.012)) for c in range(w_cols)]
        part.add_curved_strand(lead_pts, [0.030, 0.034, 0.032, 0.028, 0.022, 0.010], [0.024, 0.026, 0.024, 0.020, 0.016, 0.008], m_gold, weights=lambda co, wbn=wb: smooth_blend_y(abs(co.x), 0.26, 0.42, "Body", wbn), camber=0.1, profile_segs=4)
        # Coral tip trim near outer leading wingtip
        part.add_curved_strand(lead_pts[3:], [0.018, 0.024, 0.010], [0.016, 0.018, 0.008], m_coral, weights={wb: 1.0}, camber=0.0, profile_segs=4)

        # 3 Graceful trailing cyan-pearl feather-fin plumes fanning behind each wing!
        for pi, cu in enumerate((0.28, 0.56, 0.82)):
            px = s * (0.28 + cu * 0.72)
            py = -0.32 + cu * 0.18
            pz = 0.52 + math.sin(cu * math.pi * 0.78) * 0.16
            plen = 0.34 - pi * 0.04
            ppts = [
                Vector((px, py + 0.02, pz)),
                Vector((px + s * 0.06, py - plen * 0.55, pz - 0.03)),
                Vector((px + s * 0.10, py - plen, pz + 0.02)),
            ]
            part.add_curved_strand(ppts, [0.046, 0.056, 0.010], [0.014, 0.010, 0.005], m_cyan if pi != 1 else m_pearl, weights={wb: 1.0}, camber=0.22, profile_segs=4)

    # 4. Iconic Hanging Golden Chest-Pendulum & Glowing Cyan Octahedron Crystal (visible in grotto-bank-1080p!)
    part.add_torus((0.0, 0.24, 0.36), 0.055, 0.014, (0.35, 0.0, 0.0), m_gold, weights={"Pendant": 1.0}, major_segs=10, minor_segs=4)
    part.add_curved_strand([Vector((0.0, 0.25, 0.35)), Vector((0.0, 0.26, 0.22))], [0.016, 0.014], [0.016, 0.014], m_gold, weights={"Pendant": 1.0}, camber=0.0, profile_segs=4)
    part.add_torus((0.0, 0.26, 0.18), 0.064, 0.015, (math.pi * 0.5, 0.0, 0.0), m_gold, weights={"Pendant": 1.0}, major_segs=12, minor_segs=4)
    part.add_crystal((0.0, 0.26, 0.18), (0.0, 0.0, 1.0), 0.088, 0.052, m_crystal, weights={"Pendant": 1.0}, sides=4)
    part.add_crystal((0.0, 0.26, 0.18), (0.0, 0.0, -1.0), 0.105, 0.052, m_crystal, weights={"Pendant": 1.0}, sides=4)

    # 5. Sweeping Whip Rudder Tail + Cyan-Gold Diamond Fin Tip
    part.add_curved_strand(
        [Vector((0.0, -0.34, 0.50)), Vector((0.0, -0.68, 0.45)), Vector((0.0, -1.04, 0.52))],
        [0.058, 0.030, 0.010], [0.038, 0.020, 0.008], m_navy, weights={"Tail": 1.0}, camber=0.0, profile_segs=5,
    )
    part.add_crystal((0.0, -1.04, 0.52), (0.0, -1.0, 0.08), 0.20, 0.062, m_cyan, weights={"Tail": 1.0}, sides=4)
    part.add_sphere((0.0, -1.02, 0.52), scale=(0.036, 0.036, 0.036), mat=m_gold, weights={"Tail": 1.0}, u_segs=8, v_rings=6)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.20), None),
        ("Body", (0.0, 0.0, 0.52), (0.0, 0.36, 0.52), "Root"),
        ("Wing_L", (-0.28, 0.0, 0.54), (-1.02, -0.06, 0.68), "Body"),
        ("Wing_R", (0.28, 0.0, 0.54), (1.02, -0.06, 0.68), "Body"),
        ("Tail", (0.0, -0.34, 0.50), (0.0, -1.16, 0.52), "Body"),
        ("Pendant", (0.0, 0.25, 0.36), (0.0, 0.26, 0.08), "Body"),
    ]
    arm = build_armature("PetFoamFinRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.06 * s), "rot": (0.05 * c, 0.0, 0.0)},
            "Wing_L": {"rot": (0.0, 0.0, 0.26 * s)},
            "Wing_R": {"rot": (0.0, 0.0, -0.26 * s)},
            "Tail": {"rot": (0.14 * c, 0.16 * s, 0.0)},
            "Pendant": {"rot": (0.12 * c, 0.0, 0.10 * s)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.08 * c), "rot": (-0.08 + 0.06 * s, 0.0, 0.07 * s)},
            "Wing_L": {"rot": (0.14 * c, 0.0, 0.44 * s)},
            "Wing_R": {"rot": (0.14 * c, 0.0, -0.44 * s)},
            "Tail": {"rot": (0.18 * s, 0.22 * c, 0.0)},
            "Pendant": {"rot": (0.20 + 0.12 * s, 0.0, 0.08 * c)},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.22 + 0.08 * c), "rot": (-0.12 + 0.06 * s, 0.0, 0.0)},
            "Wing_L": {"rot": (0.20 * c, 0.0, 0.62 * s)},
            "Wing_R": {"rot": (0.20 * c, 0.0, -0.62 * s)},
            "Tail": {"rot": (-0.08 + 0.18 * s, 0.0, 0.0)},
            "Pendant": {"rot": (0.28 + 0.10 * c, 0.0, 0.0)},
        }

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {
            "Body": {"loc": (0.0, 0.32 * k, 0.14 * k), "rot": (-0.26 * k, 0.0, 0.0)},
            "Wing_L": {"rot": (0.32 * k, 0.0, -0.56 * k)},
            "Wing_R": {"rot": (0.32 * k, 0.0, 0.56 * k)},
            "Pendant": {"rot": (0.45 * k, 0.0, 0.0)},
        }

    create_nla_action(arm, "Idle", 45, pose_idle, step=4)
    create_nla_action(arm, "Walk", 29, pose_walk, step=3)
    create_nla_action(arm, "Fly", 25, pose_fly, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_foam_fin.glb", animated=True)


# =============================================================================
# 3. pet_prism_moth.glb (月镜灵狐 — Phase 4 1:1 parity with mirror-bank-1080p.png / fox())
#    <= 3,500 tris, graceful seated lunar spirit fox with 3 curved multi-tone fan tails!
#    Keeps exact filename & Idle/Walk/Fly/Attack clips for SanctuaryManager.gd & CompanionFollower.gd!
# =============================================================================


def build_pet_prism_moth():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetLunarSpiritFox")

    # Authentic SanctuaryGuardians.ts fox() palette: plum, wine, violet, pink, mist, pearl, gold, cyan iris!
    tex_plum = make_painterly_gradient_tex("Tex_LunarPlum", "#26183D", "#3A2958", "#654094", brush_strength=0.09, seed=231)
    tex_violet = make_painterly_gradient_tex("Tex_LunarViolet", "#59308A", "#9765CC", "#D4AEFA", brush_strength=0.08, seed=232)
    tex_mist = make_painterly_gradient_tex("Tex_LunarMist", "#DEC2F7", "#EFD9FF", "#FFFCF0", brush_strength=0.06, seed=233)
    tex_tail = make_multistop_gradient_tex("Tex_LunarTail", ["#3A2958", "#512969", "#9765CC", "#EB98C7", "#EFD9FF", "#FFFCF0"], brush_strength=0.08, seed=234)
    tex_eye = make_anime_eye_tex("Tex_LunarFoxEye", "#1B6B73", "#57D8D9", "#CCFFFF", "#FFFFFF", "#26183D")

    m_plum = ml.get("Fox_Plum", image=tex_plum, roughness=0.58, specular=0.28)
    m_violet = ml.get("Fox_Violet", image=tex_violet, roughness=0.52, specular=0.32)
    m_mist = ml.get("Fox_Mist", image=tex_mist, roughness=0.58, emission_image=tex_mist, emission_strength=0.14)
    m_tail = ml.get("Fox_Tail", image=tex_tail, roughness=0.45, emission_image=tex_tail, emission_strength=0.26)
    m_pink = ml.get("Fox_Pink", "#EB98C7", roughness=0.52)
    m_gold = ml.get("Fox_Gold", "#F1AD48", roughness=0.22, metallic=0.88)
    m_nose = ml.get("Fox_Nose", "#201933", roughness=0.20, specular=0.70)
    m_cyan = ml.get("Fox_CyanGem", "#57D8D9", roughness=0.10, emission_hex="#5EEBFF", emission_strength=2.4)
    m_eye = ml.get("Fox_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.38)

    # 1. Regal Seated Lunar Fox Torso (grounded cleanly at Z=0.0, rising gracefully to chest Z=0.68)
    torso_rings = [
        {"pos": (0.0, -0.10, 0.03), "rx": 0.21, "ry": 0.20},
        {"pos": (0.0, -0.09, 0.16), "rx": 0.23, "ry": 0.22},
        {"pos": (0.0, -0.04, 0.34), "rx": 0.18, "ry": 0.18},
        {"pos": (0.0, 0.02, 0.52), "rx": 0.165, "ry": 0.16},
        {"pos": (0.0, 0.04, 0.65), "rx": 0.115, "ry": 0.115},
        {"pos": (0.0, 0.04, 0.74), "rx": 0.095, "ry": 0.095},
    ]

    def torso_w(co):
        if co.z < 0.32:
            return smooth_blend_z(co.z, 0.20, 0.34, "Pelvis", "Chest")
        if co.z > 0.62:
            return smooth_blend_z(co.z, 0.62, 0.74, "Chest", "Head")
        return {"Chest": 1.0}

    part.add_loft(torso_rings, m_plum, weights=torso_w, segments=14)

    # Plush mist-to-pearl chest fur ruff cascading down chest + gold brooch & glowing cyan heart crystal!
    part.add_sphere((0.0, 0.13, 0.50), scale=(0.155, 0.125, 0.175), mat=m_mist, weights={"Chest": 1.0}, u_segs=12, v_rings=8)
    for ang in (-0.65, -0.32, 0.0, 0.32, 0.65):
        rx = math.sin(ang) * 0.14
        ry = 0.15 + math.cos(ang) * 0.07
        part.add_curved_strand(
            [Vector((rx * 0.75, ry - 0.01, 0.63)), Vector((rx * 1.15, ry + 0.04, 0.52)), Vector((rx * 0.95, ry + 0.03, 0.39))],
            [0.042, 0.050, 0.010], [0.024, 0.022, 0.006], m_mist, weights={"Chest": 0.8, "Head": 0.2}, camber=0.22, profile_segs=4,
        )
    # Golden chest collar brooch + glowing cyan crystal heart (iconic in mirror-bank-1080p!)
    part.add_torus((0.0, 0.22, 0.54), 0.052, 0.014, (math.pi * 0.5, 0.0, 0.0), m_gold, weights={"Chest": 1.0}, major_segs=10, minor_segs=4)
    part.add_crystal((0.0, 0.23, 0.54), (0.0, 0.15, 0.98), 0.075, 0.040, m_cyan, weights={"Chest": 1.0}, sides=4)
    part.add_crystal((0.0, 0.23, 0.54), (0.0, 0.15, -0.98), 0.090, 0.040, m_cyan, weights={"Chest": 1.0}, sides=4)

    # 2. Refined Violet Anime Lunar Fox Head (Z=0.84)
    hc = Vector((0.0, 0.05, 0.84))
    part.add_sphere(hc, scale=(0.175, 0.165, 0.155), mat=m_violet, weights={"Head": 1.0}, u_segs=16, v_rings=10)
    # Tapered mist-pearl fox muzzle + cute dark plum nose
    part.add_loft(
        [
            {"pos": hc + Vector((0.0, 0.11, -0.036)), "rx": 0.084, "ry": 0.064, "rot": (1.57, 0.0, 0.0)},
            {"pos": hc + Vector((0.0, 0.18, -0.044)), "rx": 0.058, "ry": 0.044, "rot": (1.57, 0.0, 0.0)},
            {"pos": hc + Vector((0.0, 0.235, -0.042)), "rx": 0.034, "ry": 0.026, "rot": (1.57, 0.0, 0.0)},
        ],
        m_mist, weights={"Head": 1.0}, segments=10,
    )
    part.add_sphere(hc + Vector((0.0, 0.246, -0.030)), scale=(0.022, 0.016, 0.015), mat=m_nose, weights={"Head": 1.0}, u_segs=8, v_rings=6)

    # Forehead golden diamond shard + cyan glint
    part.add_crystal(hc + Vector((0.0, 0.155, 0.068)), (0.0, 0.35, 0.94), 0.095, 0.032, m_gold, weights={"Head": 1.0}, sides=4)
    part.add_crystal(hc + Vector((0.0, 0.164, 0.062)), (0.0, 0.35, -0.94), 0.048, 0.024, m_cyan, weights={"Head": 1.0}, sides=4)

    for s, sfx in ((-1, "L"), (1, "R")):
        # Luminous glowing cyan anime eyes + rose-pink blush + fluffy mist cheek plumes
        part.add_painted_anime_eye(hc + Vector((s * 0.082, 0.148, 0.016)), side=s, scale=0.050, eye_mat=m_eye, brow_mat=m_gold, weights={"Head": 1.0}, yaw_deg=24.0, happy=True)
        part.add_sphere(hc + Vector((s * 0.125, 0.118, -0.030)), scale=(0.034, 0.020, 0.020), mat=m_pink, weights={"Head": 1.0}, u_segs=6, v_rings=5)
        part.add_curved_strand(
            [hc + Vector((s * 0.135, 0.02, -0.045)), hc + Vector((s * 0.225, 0.00, -0.060)), hc + Vector((s * 0.265, -0.03, -0.030))],
            [0.040, 0.036, 0.008], [0.024, 0.018, 0.005], m_mist, weights={"Head": 1.0}, camber=0.18, profile_segs=4,
        )

        # Tall graceful pointed plum/violet fox ears lined with pink-mist inner ear plumes!
        eb = f"Ear_{sfx}"
        epts = [
            hc + Vector((s * 0.095, -0.01, 0.115)),
            hc + Vector((s * 0.175, -0.03, 0.265)),
            hc + Vector((s * 0.245, -0.05, 0.415)),
            hc + Vector((s * 0.275, -0.06, 0.505)),
        ]
        part.add_curved_strand(epts, [0.068, 0.064, 0.036, 0.008], [0.034, 0.026, 0.016, 0.005], m_plum, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.94, 1.04, "Head", ebn), camber=0.28, profile_segs=6)
        ipts = [
            hc + Vector((s * 0.100, 0.018, 0.145)),
            hc + Vector((s * 0.175, -0.002, 0.275)),
            hc + Vector((s * 0.228, -0.024, 0.390)),
        ]
        part.add_curved_strand(ipts, [0.038, 0.034, 0.010], [0.014, 0.010, 0.005], m_pink, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.94, 1.04, "Head", ebn), camber=0.10, profile_segs=4)

        # Neat poised seated front legs with golden ankle cuffs & delicate mist-pearl paws (grounded Z=0!)
        pb = f"Paw_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.110, 0.135, 0.44), "rx": 0.056, "ry": 0.058},
                {"pos": (s * 0.105, 0.155, 0.24), "rx": 0.044, "ry": 0.046},
                {"pos": (s * 0.102, 0.170, 0.08), "rx": 0.038, "ry": 0.042},
                {"pos": (s * 0.102, 0.185, 0.02), "rx": 0.044, "ry": 0.056},
            ],
            m_plum, weights=lambda co, pbn=pb: smooth_blend_z(co.z, 0.30, 0.42, pbn, "Chest"), segments=10,
        )
        # Golden ankle cuff + pearl paw grounded at Z=0.0
        part.add_torus((s * 0.102, 0.170, 0.088), 0.045, 0.013, (0.0, 0.0, 0.0), m_gold, weights={pb: 1.0}, major_segs=10, minor_segs=4)
        part.add_sphere((s * 0.102, 0.205, 0.034), scale=(0.048, 0.068, 0.034), mat=m_mist, weights={pb: 1.0}, u_segs=8, v_rings=6)

        # Tucked seated hind haunch & paw resting smoothly on the ground Z=0.0
        part.add_sphere((s * 0.185, -0.09, 0.16), scale=(0.115, 0.165, 0.155), mat=m_plum, weights={"Pelvis": 1.0}, u_segs=10, v_rings=8)
        part.add_sphere((s * 0.205, 0.065, 0.036), scale=(0.056, 0.082, 0.036), mat=m_mist, weights={"Pelvis": 1.0}, u_segs=8, v_rings=6)

    # 3. Iconic THREE Sweeping Curved Multi-Tone Lunar Spirit Fan Tails (Plum -> Violet -> Pink -> Mist -> Pearl!)
    tail_specs = [
        ("Tail_C", 0.0,  0.00, 1.38, 0.165),
        ("Tail_L", -1.0, 0.56, 1.24, 0.145),
        ("Tail_R", 1.0,  0.56, 1.24, 0.145),
    ]
    for tb, side_s, spread_x, tip_z, rad in tail_specs:
        sx = side_s * spread_x
        t_rings = [
            {"pos": (sx * 0.12, -0.22, 0.14), "rx": rad * 0.42, "ry": rad * 0.42, "rot": (1.15, 0.0, side_s * 0.25)},
            {"pos": (sx * 0.48, -0.44, 0.34), "rx": rad * 0.85, "ry": rad * 0.82, "rot": (0.85, 0.0, side_s * 0.32)},
            {"pos": (sx * 0.88, -0.60, 0.68), "rx": rad * 1.12, "ry": rad * 1.04, "rot": (0.35, -side_s * 0.18, side_s * 0.20)},
            {"pos": (sx * 1.02, -0.58, tip_z * 0.78), "rx": rad * 0.96, "ry": rad * 0.90, "rot": (-0.20, -side_s * 0.28, 0.0)},
            {"pos": (sx * 0.82, -0.46, tip_z * 0.95), "rx": rad * 0.50, "ry": rad * 0.48, "rot": (-0.75, -side_s * 0.20, 0.0)},
            {"pos": (sx * 0.64, -0.36, tip_z), "rx": rad * 0.16, "ry": rad * 0.16, "rot": (-1.05, 0.0, 0.0)},
        ]
        part.add_loft(t_rings, m_tail, weights={tb: 1.0}, segments=10)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.18), None),
        ("Pelvis", (0.0, -0.06, 0.18), (0.0, -0.02, 0.38), "Root"),
        ("Chest", (0.0, -0.02, 0.38), (0.0, 0.04, 0.68), "Pelvis"),
        ("Head", (0.0, 0.04, 0.72), (0.0, 0.06, 0.96), "Chest"),
        ("Ear_L", (-0.10, 0.04, 0.96), (-0.26, -0.01, 1.32), "Head"),
        ("Ear_R", (0.10, 0.04, 0.96), (0.26, -0.01, 1.32), "Head"),
        ("Paw_L", (-0.10, 0.15, 0.38), (-0.10, 0.19, 0.04), "Chest"),
        ("Paw_R", (0.10, 0.15, 0.38), (0.10, 0.19, 0.04), "Chest"),
        ("Tail_C", (0.0, -0.22, 0.16), (0.0, -0.56, 1.15), "Pelvis"),
        ("Tail_L", (-0.08, -0.22, 0.16), (-0.52, -0.54, 1.06), "Pelvis"),
        ("Tail_R", (0.08, -0.22, 0.16), (0.52, -0.54, 1.06), "Pelvis"),
    ]
    arm = build_armature("PetPrismMothRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Chest": {"rot": (0.04 * s, 0.0, 0.0)},
            "Head": {"rot": (0.05 * s, 0.06 * c, 0.04 * s)},
            "Ear_L": {"rot": (0.07 * s, 0.0, -0.06 * c)},
            "Ear_R": {"rot": (0.07 * s, 0.0, 0.06 * c)},
            "Tail_C": {"rot": (0.10 * s, 0.14 * c, 0.0)},
            "Tail_L": {"rot": (0.08 * c, 0.12 * s, -0.10 * s)},
            "Tail_R": {"rot": (0.08 * c, -0.12 * s, 0.10 * s)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.06 * abs(s)), "rot": (-0.12, 0.0, 0.06 * s)},
            "Chest": {"rot": (0.06 * c, 0.0, -0.05 * s)},
            "Head": {"rot": (0.10, 0.0, 0.0)},
            "Paw_L": {"rot": (0.36 * s, 0.0, 0.0)},
            "Paw_R": {"rot": (-0.36 * s, 0.0, 0.0)},
            "Tail_C": {"rot": (-0.16 + 0.14 * s, 0.16 * c, 0.0)},
            "Tail_L": {"rot": (-0.14, 0.12 * s, -0.16 * c)},
            "Tail_R": {"rot": (-0.14, -0.12 * s, 0.16 * c)},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.24 + 0.07 * s), "rot": (-0.16, 0.0, 0.0)},
            "Head": {"rot": (0.14 + 0.04 * c, 0.0, 0.0)},
            "Paw_L": {"rot": (-0.28 + 0.08 * s, 0.0, 0.0)},
            "Paw_R": {"rot": (-0.28 - 0.08 * s, 0.0, 0.0)},
            "Tail_C": {"rot": (-0.22 + 0.16 * c, 0.0, 0.0)},
            "Tail_L": {"rot": (-0.18 + 0.12 * s, 0.0, -0.22 * c)},
            "Tail_R": {"rot": (-0.18 + 0.12 * s, 0.0, 0.22 * c)},
        }

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {
            "Pelvis": {"loc": (0.0, 0.26 * k, 0.14 * k), "rot": (-0.22 * k, 0.0, 0.0)},
            "Head": {"rot": (0.18 * k, 0.0, 0.0)},
            "Paw_L": {"rot": (0.65 * k, 0.0, 0.0)},
            "Paw_R": {"rot": (0.65 * k, 0.0, 0.0)},
            "Tail_C": {"rot": (0.35 * k, 0.0, 0.0)},
            "Tail_L": {"rot": (0.25 * k, 0.0, -0.45 * k)},
            "Tail_R": {"rot": (0.25 * k, 0.0, 0.45 * k)},
        }

    create_nla_action(arm, "Idle", 45, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Fly", 25, pose_fly, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_prism_moth.glb", animated=True)


# =============================================================================
# 4. pet_astral_echo.glb (星响灵 / 星穹残响 — Phase 5B Tidal Temple Legendary Companion!)
#    <= 4,500 tris, 13 bones, lush layered starlight cape-wings, crystal astrolabe halo,
#    sweet expressive anime eyes, smooth symmetric Idle / Walk / Fly / Attack loops!
# =============================================================================


def _make_starlight_cloak_tex(name="Tex_AstralCloak", size=256):
    """Silky velvet cosmos-indigo -> royal amethyst -> luminous lavender cloak with fine twinkling stars & gold filigree hem!"""
    c0 = hex_rgb("#1E1154")
    c1 = hex_rgb("#5D38BA")
    c2 = hex_rgb("#D8B8FF")
    c_gold = hex_rgb("#F7C850")
    c_star = hex_rgb("#FFF8CC")

    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    t_lo = np.clip(v * 1.85, 0.0, 1.0)[:, :, None]
    t_hi = np.clip((v - 0.54) / 0.46, 0.0, 1.0)[:, :, None]
    rgb = np.where(
        v[:, :, None] < 0.54,
        c0[None, None, :] * (1.0 - t_lo) + c1[None, None, :] * t_lo,
        c1[None, None, :] * (1.0 - t_hi) + c2[None, None, :] * t_hi,
    )
    # Soft vertical silk cape pleats & subtle gouache brush grain
    folds = np.sin(u * 2.0 * np.pi * 6.0) * (1.0 - 0.45 * v) * 0.075
    brush = painterly_brush_field(size, size, 10, 8, seed=247) * 0.065
    rgb = np.clip(rgb * (1.0 + folds[:, :, None] + brush[:, :, None]), 0.0, 1.0)

    # Fine delicate twinkling star pinpricks (crisp tiny sparkles, ZERO big blotchy spots!)
    rng = np.random.default_rng(248)
    for _ in range(36):
        su = rng.uniform(0.03, 0.97)
        sv = rng.uniform(0.18, 0.90)
        sr = rng.uniform(0.008, 0.016)
        du = np.minimum(np.abs(u - su), 1.0 - np.abs(u - su))
        dv = np.abs(v - sv)
        # Tiny 4-point diamond star glint
        d = (du + dv) / sr
        sm = np.clip(1.0 - d, 0.0, 1.0) ** 1.6
        rgb = np.clip(rgb + c_star[None, None, :] * sm[:, :, None] * 0.85, 0.0, 1.0)

    # Ornate scalloped golden filigree hem border along V in [0.0, 0.11] + delicate upper gold thread at V ~ 0.15
    wave = 0.018 * np.sin(u * 2.0 * np.pi * 12.0)
    hem_m = np.clip(((0.105 + wave) - v) / 0.012, 0.0, 1.0)[:, :, None]
    trim_line = np.exp(-(((v - (0.145 + wave * 0.6)) / 0.009) ** 2))[:, :, None] * 0.85
    gmask = np.clip(hem_m + trim_line, 0.0, 1.0)
    rgb = rgb * (1.0 - gmask) + c_gold[None, None, :] * gmask

    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    return array_to_blender_image(name, rgba)


def _make_celestial_anime_eye_tex(name="Tex_AstralEye", size=256):
    """Sweet, big-iris Skyvale starlight anime eye (fills eye plate warmly, zero startled sclera!)."""
    y = np.linspace(-1.0, 1.0, size, dtype=np.float32)[:, None]
    x = np.linspace(-1.0, 1.0, size, dtype=np.float32)[None, :]

    c_scl = hex_rgb("#FFFDF8")
    c_scl_sh = hex_rgb("#DDD5F2")
    c_top = hex_rgb("#3B1569")
    c_mid = hex_rgb("#E89024")
    c_bot = hex_rgb("#FFF28C")
    c_lash = hex_rgb("#211047")
    c_pupil = hex_rgb("#1C0B38")

    # Softly shaded sclera
    lid_sh = np.clip((y - 0.15) / 0.65, 0.0, 1.0)[:, :, None]
    rgb = c_scl[None, None, :] * (1.0 - lid_sh * 0.55) + c_scl_sh[None, None, :] * (lid_sh * 0.55)

    # Large charming anime iris filling ~80% of eye plate!
    ir = np.sqrt((x / 0.78) ** 2 + ((y + 0.04) / 0.84) ** 2)
    iris_mask = np.clip((1.0 - ir) / 0.06, 0.0, 1.0)
    iris_rim = np.clip((ir - 0.82) / 0.14, 0.0, 1.0)

    iy = np.clip((y + 0.80) / 1.56, 0.0, 1.0)[:, :, None]
    iris_col = np.where(
        iy < 0.48,
        c_bot[None, None, :] * (1.0 - iy / 0.48) + c_mid[None, None, :] * (iy / 0.48),
        c_mid[None, None, :] * (1.0 - (iy - 0.48) / 0.52) + c_top[None, None, :] * ((iy - 0.48) / 0.52),
    )
    iris_col = iris_col * (1.0 - iris_rim[:, :, None] * 0.65) + c_lash[None, None, :] * (iris_rim[:, :, None] * 0.65)
    cresc = np.exp(-(((x / 0.46) ** 2) + (((y + 0.46) / 0.20) ** 2))) * iris_mask
    iris_col = np.clip(iris_col + c_bot[None, None, :] * cresc[:, :, None] * 0.60, 0.0, 1.0)
    rgb = rgb * (1.0 - iris_mask[:, :, None]) + iris_col * iris_mask[:, :, None]

    # Deep glossy oval pupil
    pr = np.sqrt((x / 0.34) ** 2 + ((y - 0.02) / 0.40) ** 2)
    p_mask = np.clip((1.0 - pr) / 0.10, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - p_mask) + c_pupil[None, None, :] * p_mask

    # Thick sweet curved dark-violet upper eyelash arch
    lash_curve = 0.50 + 0.28 * (1.0 - (x * 0.90) ** 2)
    lash_m = np.clip((y - lash_curve) / 0.07, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - lash_m) + c_lash[None, None, :] * lash_m

    # Dual bright pure-white anime starlight catchlights!
    c1 = np.exp(-((((x - 0.30) / 0.19) ** 2) + (((y - 0.30) / 0.19) ** 2)))
    c2 = np.exp(-((((x + 0.28) / 0.11) ** 2) + (((y + 0.30) / 0.11) ** 2)))
    spark = np.clip((c1 > 0.36).astype(np.float32) * 0.98 + (c2 > 0.40).astype(np.float32) * 0.92, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - spark) + np.ones((1, 1, 3), dtype=np.float32) * spark

    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    return array_to_blender_image(name, rgba)


def _add_broad_plume(part, p0, p1, p2, w_root, w_mid, thickness, face_normal, mat, weights=None, profile_segs=6, camber=0.22):
    """Sculpts a lush broad airfoil starlight feather-plume facing explicitly along face_normal."""
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    fn = Vector(face_normal).normalized()
    ts = (0.0, 0.36, 0.72, 0.95)
    widths = (w_root, w_mid, w_mid * 0.75, w_mid * 0.22)
    thicks = (thickness * 0.9, thickness, thickness * 0.72, thickness * 0.30)

    ring_verts, all_verts = [], []
    for idx, t in enumerate(ts):
        mt = 1.0 - t
        pos = p0 * (mt * mt) + p1 * (2.0 * mt * t) + p2 * (t * t)
        tang = (p1 - p0) * (2.0 * mt) + (p2 - p1) * (2.0 * t)
        tang = Vector((1.0, 0.0, 0.0)) if tang.length < 1e-5 else tang.normalized()
        side = tang.cross(fn)
        if side.length < 1e-5:
            side = tang.cross(Vector((0.0, 0.0, 1.0)))
        side.normalize()
        norm = side.cross(tang).normalized()
        if norm.dot(fn) < 0.0:
            norm = -norm
            side = -side

        w, th = widths[idx], thicks[idx]
        ring = []
        for si in range(profile_segs):
            ang = (2.0 * math.pi * si) / profile_segs
            ca, sa = math.cos(ang), math.sin(ang)
            arch = camber * (1.0 - ca * ca) * th
            v = part.bm.verts.new(pos + side * (ca * w) + norm * (sa * th + arch))
            ring.append(v)
            all_verts.append(v)
        ring_verts.append(ring)

    faces = []
    for ri in range(len(ring_verts) - 1):
        r0, r1 = ring_verts[ri], ring_verts[ri + 1]
        v0_uv, v1_uv = ts[ri], ts[ri + 1]
        for si in range(profile_segs):
            sn = (si + 1) % profile_segs
            try:
                f = part.bm.faces.new((r0[si], r0[sn], r1[sn], r1[si]))
                u0, u1 = si / profile_segs, (si + 1) / profile_segs
                for lp, uv in zip(f.loops, [(u0, v0_uv), (u1, v0_uv), (u1, v1_uv), (u0, v1_uv)]):
                    lp[part.uv_layer].uv = uv
                faces.append(f)
            except ValueError:
                pass

    tip_v = part.bm.verts.new(p2)
    base_v = part.bm.verts.new(p0)
    all_verts.extend([tip_v, base_v])
    for si in range(profile_segs):
        sn = (si + 1) % profile_segs
        try:
            f = part.bm.faces.new((ring_verts[-1][si], ring_verts[-1][sn], tip_v))
            for lp in f.loops:
                lp[part.uv_layer].uv = (0.5, 1.0)
            faces.append(f)
        except ValueError:
            pass
        try:
            f = part.bm.faces.new((base_v, ring_verts[0][sn], ring_verts[0][si]))
            for lp in f.loops:
                lp[part.uv_layer].uv = (0.5, 0.0)
            faces.append(f)
        except ValueError:
            pass

    part._register_verts(all_verts, weights)
    part._set_faces_mat(faces, mat, smooth=True)
    return all_verts, faces


def build_pet_astral_echo():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetAstralEcho")

    # Rich Tidal Temple golden-violet celestial palette (#fbbf24 gold + #a78bfa lavender + #1e1154 velvet cosmos)
    tex_cloak = _make_starlight_cloak_tex("Tex_AstralCloak", size=256)
    tex_head = make_painterly_gradient_tex(
        "Tex_AstralHead", "#E8D5FA", "#F9F2FF", "#FFFDFA",
        brush_strength=0.05, warm_shift=0.02, seed=242,
    )
    tex_wing_gold = make_feather_tex("Tex_AstralWingGold", "#C4751E", "#FFD358", "#FFF9D8")
    tex_wing_cosmos = make_feather_tex("Tex_AstralWingCosmos", "#23125E", "#7B4EDB", "#EDD8FF")
    tex_ribbon = make_multistop_gradient_tex(
        "Tex_AstralRibbon", ["#251566", "#794ED6", "#DFB8FF", "#FFE58F", "#FFFBE2"],
        brush_strength=0.06, seed=243,
    )
    tex_eye = _make_celestial_anime_eye_tex("Tex_AstralEye", size=256)

    m_cloak = ml.get("Astral_Cloak", image=tex_cloak, roughness=0.44, specular=0.38)
    m_head = ml.get("Astral_Head", image=tex_head, roughness=0.46, specular=0.28)
    m_wing_gold = ml.get("Astral_WingGold", image=tex_wing_gold, roughness=0.30, specular=0.52)
    m_wing_cosmos = ml.get("Astral_WingCosmos", image=tex_wing_cosmos, roughness=0.36, specular=0.46)
    m_ribbon = ml.get("Astral_Ribbon", image=tex_ribbon, roughness=0.38, specular=0.42)
    m_gold = ml.get("Astral_Gold", "#FFCF54", roughness=0.20, metallic=0.88, specular=0.72)
    m_star = ml.get("Astral_Star", "#FFF5A8", roughness=0.10, emission_hex="#FFE259", emission_strength=2.3)
    m_amethyst = ml.get("Astral_Amethyst", "#CFA1FF", roughness=0.12, emission_hex="#B97AFF", emission_strength=1.7)
    m_blush = ml.get("Astral_Blush", "#F598C2", roughness=0.55)
    m_ink = ml.get("Astral_Ink", "#3D1F6E", roughness=0.30)
    m_eye = ml.get("Astral_Eye", image=tex_eye, roughness=0.08, specular=0.65)

    # 1. Flowing Starlight Cloak-Robe & Tiered Celestial Skirt (hovering cleanly above Z=0.09)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.09), "rx": 0.27, "ry": 0.25, "scallop": 0.13, "scallop_freq": 6},
            {"pos": (0.0, 0.0, 0.24), "rx": 0.20, "ry": 0.19, "scallop": 0.06, "scallop_freq": 6},
            {"pos": (0.0, 0.0, 0.42), "rx": 0.150, "ry": 0.145},
            {"pos": (0.0, 0.0, 0.56), "rx": 0.138, "ry": 0.132},
            {"pos": (0.0, 0.0, 0.65), "rx": 0.092, "ry": 0.092},
        ],
        m_cloak, weights=lambda co: smooth_blend_z(co.z, 0.26, 0.44, "Skirt", "Body"), segments=16,
    )
    # Upper scalloped twilight-gold mantle capelet over shoulders
    part.add_loft(
        [
            {"pos": (0.0, -0.01, 0.48), "rx": 0.210, "ry": 0.190, "scallop": 0.09, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 0.59), "rx": 0.160, "ry": 0.146},
            {"pos": (0.0, 0.0, 0.65), "rx": 0.102, "ry": 0.098},
        ],
        m_ribbon, weights={"Body": 1.0}, segments=16,
    )
    # Ornate Golden Astrolabe Collar + Glowing Faceted Chest Star-Heart Gem
    part.add_torus((0.0, 0.01, 0.62), 0.122, 0.017, (0.14, 0.0, 0.0), m_gold, weights={"Body": 1.0}, major_segs=14, minor_segs=5)
    part.add_torus((0.0, 0.155, 0.54), 0.048, 0.012, (math.pi * 0.5, 0.0, 0.0), m_gold, weights={"Body": 1.0}, major_segs=12, minor_segs=4)
    part.add_crystal((0.0, 0.168, 0.54), (0.0, 0.18, 0.98), 0.068, 0.034, m_star, weights={"Body": 1.0}, sides=4)
    part.add_crystal((0.0, 0.168, 0.54), (0.0, 0.18, -0.98), 0.078, 0.034, m_star, weights={"Body": 1.0}, sides=4)

    # Twin Trailing Celestial Starlight Sash Ribbons streaming gracefully behind skirt
    for s in (-1, 1):
        _add_broad_plume(
            part,
            Vector((s * 0.08, -0.14, 0.44)),
            Vector((s * 0.18, -0.44, 0.28)),
            Vector((s * 0.12, -0.74, 0.24)),
            w_root=0.045, w_mid=0.068, thickness=0.014,
            face_normal=Vector((s * 0.25, -0.35, 0.90)),
            mat=m_ribbon,
            weights=lambda co: smooth_blend_y(co.y, -0.42, -0.18, "Ribbon_Tail", "Skirt"),
            profile_segs=5, camber=0.18,
        )
        part.add_crystal((s * 0.12, -0.74, 0.24), (0.0, -0.96, 0.24), 0.068, 0.020, m_star, weights={"Ribbon_Tail": 1.0}, sides=4)

    # 2. Adorable Expressive Celestial Spirit Head, Swept Star-Veil Bangs, Crescent Ears & Delicate Star Crown!
    hc = Vector((0.0, 0.02, 0.77))
    part.add_sphere(hc, scale=(0.162, 0.152, 0.146), mat=m_head, weights={"Head": 1.0}, u_segs=16, v_rings=10)
    # Soft cosmic twilight hood-cap framing top & back of head
    part.add_sphere(hc + Vector((0.0, -0.026, 0.022)), scale=(0.172, 0.160, 0.156), mat=m_cloak, weights={"Head": 1.0}, u_segs=16, v_rings=10)

    # Charming swept twilight-lavender hair/veil bangs framing the brow cleanly (like a fairy/spirit princess!)
    for ox, tx, tz, w in ((-0.095, -0.125, 0.01, 0.036), (-0.045, -0.068, 0.042, 0.040), (0.0, 0.0, 0.056, 0.042), (0.045, 0.068, 0.042, 0.040), (0.095, 0.125, 0.01, 0.036)):
        _add_broad_plume(
            part,
            hc + Vector((ox * 0.55, 0.04, 0.145)),
            hc + Vector((ox * 0.92, 0.148, 0.092)),
            hc + Vector((tx, 0.152 - abs(tx) * 0.20, tz)),
            w_root=w * 0.80, w_mid=w, thickness=0.014,
            face_normal=Vector((tx * 2.0, 0.95, 0.25)),
            mat=m_cloak, weights={"Head": 1.0}, profile_segs=4, camber=0.18,
        )

    # Cute dainty smile arc tucked warmly under rosy cheeks
    smile_pts = [
        hc + Vector((-0.022, 0.148, -0.044)),
        hc + Vector((0.0, 0.154, -0.052)),
        hc + Vector((0.022, 0.148, -0.044)),
    ]
    part.add_curved_strand(smile_pts, [0.005, 0.007, 0.005], [0.004, 0.005, 0.004], m_ink, weights={"Head": 1.0}, camber=0.0, profile_segs=4)

    # Delicate Golden Crescent Tiara + Compact 0.65x Warm-Gold Diamond Star Gem nestled cleanly on bangs!
    diadem_pts = [
        hc + Vector((-0.100, 0.095, 0.132)),
        hc + Vector((-0.052, 0.134, 0.108)),
        hc + Vector((0.0, 0.150, 0.100)),
        hc + Vector((0.052, 0.134, 0.108)),
        hc + Vector((0.100, 0.095, 0.132)),
    ]
    part.add_curved_strand(diadem_pts, [0.006, 0.011, 0.015, 0.011, 0.006], [0.006, 0.009, 0.011, 0.009, 0.006], m_gold, weights={"Head": 1.0}, camber=0.0, profile_segs=4)
    # Compact dainty forehead diamond-star jewel (distinct warm gold, clearly separated from outer halo spire!)
    star_c = hc + Vector((0.0, 0.146, 0.122))
    part.add_crystal(star_c, (0.0, 0.20, 0.98), 0.052, 0.018, m_gold, weights={"Head": 1.0}, sides=4)
    part.add_crystal(star_c, (0.0, 0.20, -0.98), 0.036, 0.018, m_gold, weights={"Head": 1.0}, sides=4)
    part.add_crystal(star_c, (-1.0, 0.12, 0.0), 0.038, 0.012, m_gold, weights={"Head": 1.0}, sides=4)
    part.add_crystal(star_c, (1.0, 0.12, 0.0), 0.038, 0.012, m_gold, weights={"Head": 1.0}, sides=4)
    part.add_sphere(star_c + Vector((0.0, 0.012, 0.0)), scale=(0.016, 0.012, 0.018), mat=m_star, weights={"Head": 1.0}, u_segs=6, v_rings=4)

    for s, sfx in ((-1, "L"), (1, "R")):
        # Big sweet expressive celestial anime eyes + soft rosy cheek blushes!
        part.add_painted_anime_eye(
            hc + Vector((s * 0.066, 0.144, 0.002)), side=s, scale=0.048,
            eye_mat=m_eye, brow_mat=m_gold, weights={"Head": 1.0}, yaw_deg=16.0, happy=True, aspect_h=1.14,
        )
        part.add_sphere(hc + Vector((s * 0.104, 0.122, -0.036)), scale=(0.028, 0.012, 0.016), mat=m_blush, weights={"Head": 1.0}, u_segs=6, v_rings=4)

        # Cheerful little spirit sleeves/paws clasped neatly at waist
        part.add_sphere((s * 0.135, 0.108, 0.44), scale=(0.040, 0.052, 0.038), rot=(0.25, 0.0, -s * 0.35), mat=m_head, weights={"Body": 1.0}, u_segs=8, v_rings=6)
        part.add_torus((s * 0.130, 0.098, 0.46), 0.036, 0.009, (0.35, 0.0, -s * 0.35), m_gold, weights={"Body": 1.0}, major_segs=8, minor_segs=4)

        # Lush Swept Celestial Star-Veil Ear-Plumes curving gracefully up & back (broad sculpted blades!)
        eb = f"Ear_{sfx}"
        _add_broad_plume(
            part,
            hc + Vector((s * 0.095, -0.01, 0.095)),
            hc + Vector((s * 0.220, -0.08, 0.235)),
            hc + Vector((s * 0.335, -0.22, 0.315)),
            w_root=0.054, w_mid=0.074, thickness=0.022,
            face_normal=Vector((s * 0.35, 0.88, 0.32)),
            mat=m_cloak, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.86, 0.96, "Head", ebn),
            profile_segs=5, camber=0.22,
        )
        _add_broad_plume(
            part,
            hc + Vector((s * 0.102, 0.012, 0.105)),
            hc + Vector((s * 0.208, -0.052, 0.218)),
            hc + Vector((s * 0.288, -0.155, 0.278)),
            w_root=0.028, w_mid=0.042, thickness=0.010,
            face_normal=Vector((s * 0.35, 0.90, 0.28)),
            mat=m_wing_gold, weights=lambda co, ebn=eb: smooth_blend_z(co.z, 0.86, 0.96, "Head", ebn),
            profile_segs=4, camber=0.14,
        )

        # 3. LUSH LUMINOUS LAYERED STARLIGHT CAPE-WINGS!
        #    Broad overlapping golden-starlight upper plumes + deep cosmic-lavender lower cape-feathers (ZERO gaps!)
        wb = f"Wing_{sfx}"
        wtb = f"Wing_Tip_{sfx}"

        def wing_w(co, wbn=wb, wtbn=wtb):
            ax = abs(co.x)
            if ax < 0.22:
                return smooth_blend_y(ax, 0.14, 0.22, "Body", wbn)
            return smooth_blend_y(ax, 0.42, 0.60, wbn, wtbn)

        # Golden Filigree Wing Shoulder Clasp & Arched Leading Rim tucked cleanly inside upper feathers
        part.add_sphere((s * 0.16, -0.05, 0.58), scale=(0.036, 0.038, 0.036), mat=m_gold, weights={wb: 1.0}, u_segs=8, v_rings=5)
        arm_pts = [
            Vector((s * 0.16, -0.06, 0.58)),
            Vector((s * 0.40, -0.10, 0.70)),
            Vector((s * 0.64, -0.16, 0.75)),
            Vector((s * 0.80, -0.22, 0.73)),
        ]
        part.add_curved_strand(arm_pts, [0.028, 0.024, 0.016, 0.006], [0.016, 0.012, 0.009, 0.004], m_gold, weights=wing_w, camber=0.16, profile_segs=4)

        wing_fn = Vector((s * 0.10, 0.92, 0.36))

        # Lower Tier: 5 Broad Overlapping Cosmic-Indigo -> Amethyst Starlight Cape-Wing Plumes!
        for fi in range(5):
            u = fi / 4.0
            root = Vector((s * (0.16 + u * 0.54), -0.08 - u * 0.12, 0.54 + math.sin(u * math.pi * 0.75) * 0.18))
            flen = 0.42 + math.sin(u * math.pi * 0.85) * 0.18 + u * 0.10
            tip = root + Vector((s * (0.12 + u * 0.62) * flen, -(0.28 - u * 0.08) * flen, (-0.72 + u * 0.96) * flen))
            mid = root.lerp(tip, 0.50) + Vector((s * 0.02, -0.02, 0.03))
            _add_broad_plume(
                part, root, mid, tip,
                w_root=0.092, w_mid=0.128, thickness=0.018,
                face_normal=wing_fn, mat=m_wing_cosmos, weights=wing_w,
                profile_segs=4, camber=0.22,
            )

        # Upper Tier: 4 Radiant Starlight-Gold Layered Cape-Feathers nestled gracefully over the cosmic plumes!
        for fi in range(4):
            u = fi / 3.0
            root = Vector((s * (0.18 + u * 0.48), -0.05 - u * 0.09, 0.58 + math.sin(u * math.pi * 0.75) * 0.18))
            flen = 0.32 + u * 0.18
            tip = root + Vector((s * (0.16 + u * 0.64) * flen, -(0.22 - u * 0.06) * flen, (-0.54 + u * 0.82) * flen))
            mid = root.lerp(tip, 0.50) + Vector((s * 0.02, 0.02, 0.03))
            _add_broad_plume(
                part, root, mid, tip,
                w_root=0.078, w_mid=0.108, thickness=0.016,
                face_normal=wing_fn, mat=m_wing_gold, weights=wing_w,
                profile_segs=4, camber=0.24,
            )

    # 4. Multi-Ring Crystal Astrolabe Halo (BOTH rings seated strictly behind the back — 100% unobstructed front silhouette!)
    halo_c = Vector((0.0, -0.18, 0.68))
    halo_r = 0.46
    part.add_torus(halo_c, halo_r, 0.017, (math.pi * 0.49, 0.0, 0.0), m_gold, weights={"Halo_Outer": 1.0}, major_segs=26, minor_segs=6)
    part.add_torus(halo_c, halo_r - 0.044, 0.009, (math.pi * 0.49, 0.0, 0.0), m_amethyst, weights={"Halo_Outer": 1.0}, major_segs=22, minor_segs=5)
    for ti in range(8):
        ang = ti * math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        px = ca * halo_r
        py = halo_c.y - sa * 0.015
        pz = halo_c.z + sa * halo_r
        if ti % 2 == 0:
            # Crisp slender cardinal starlight crystal nodes
            part.add_crystal((px, py, pz), (ca, 0.0, sa), 0.078, 0.019, m_star, weights={"Halo_Outer": 1.0}, sides=4)
            part.add_crystal((px, py, pz), (-ca, 0.0, -sa), 0.040, 0.019, m_gold, weights={"Halo_Outer": 1.0}, sides=4)
        else:
            part.add_sphere((px, py, pz), scale=(0.021, 0.021, 0.021), mat=m_amethyst, weights={"Halo_Outer": 1.0}, u_segs=6, v_rings=4)

    # Inner Counter-Rotating Concentric Astrolabe Ring seated cleanly behind shoulders (shallow 8 deg tilt, zero front clipping!)
    gyro_c = Vector((0.0, -0.23, 0.68))
    gyro_r = 0.32
    part.add_torus(gyro_c, gyro_r, 0.012, (math.pi * 0.46, 0.10, 0.0), m_gold, weights={"Halo_Inner": 1.0}, major_segs=22, minor_segs=5)
    for ti in range(4):
        ang = ti * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        px = ca * gyro_r
        py = gyro_c.y - sa * 0.04 - ca * 0.03
        pz = gyro_c.z + sa * gyro_r
        part.add_sphere((px, py, pz), scale=(0.024, 0.024, 0.024), mat=m_star, weights={"Halo_Inner": 1.0}, u_segs=6, v_rings=5)

    mesh_obj = part.to_object()

    # 5. 13-Bone Rig with Explicit Roll Alignment for Perfect L/R Wing Symmetry!
    bones = [
        ("Root",        (0.0, 0.0, 0.0),       (0.0, 0.0, 0.12),       None),
        ("Body",        (0.0, 0.0, 0.44),      (0.0, 0.0, 0.66),       "Root"),
        ("Skirt",       (0.0, 0.0, 0.42),      (0.0, 0.0, 0.10),       "Body"),
        ("Ribbon_Tail", (0.0, -0.18, 0.36),    (0.0, -0.74, 0.24),     "Skirt"),
        ("Head",        (0.0, 0.0, 0.66),      (0.0, 0.02, 0.94),      "Body"),
        ("Ear_L",       (-0.10, 0.01, 0.87),   (-0.33, -0.20, 1.08),   "Head"),
        ("Ear_R",       (0.10, 0.01, 0.87),    (0.33, -0.20, 1.08),    "Head"),
        ("Wing_L",      (-0.16, -0.04, 0.58),  (-0.52, -0.11, 0.75),   "Body"),
        ("Wing_Tip_L",  (-0.52, -0.11, 0.75),  (-0.88, -0.22, 0.76),   "Wing_L"),
        ("Wing_R",      (0.16, -0.04, 0.58),   (0.52, -0.11, 0.75),    "Body"),
        ("Wing_Tip_R",  (0.52, -0.11, 0.75),   (0.88, -0.22, 0.76),    "Wing_R"),
        ("Halo_Outer",  (0.0, -0.18, 0.68),    (0.0, -0.48, 0.69),     "Body"),
        ("Halo_Inner",  (0.0, -0.23, 0.68),    (0.0, -0.51, 0.71),     "Body"),
    ]
    arm = build_armature("PetAstralEchoRig", bones)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for bname in ("Wing_L", "Wing_Tip_L", "Wing_R", "Wing_Tip_R"):
        eb = arm.data.edit_bones.get(bname)
        if eb is not None:
            eb.align_roll(Vector((0.0, 0.0, 1.0)))
    bpy.ops.object.mode_set(mode="OBJECT")
    bind_mesh_to_armature(mesh_obj, arm)

    def wpair(flap_up, twist, sweep_fwd):
        return (flap_up, twist, sweep_fwd), (flap_up, -twist, -sweep_fwd)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        s_lag = math.sin(a - 0.65)
        wl, wr = wpair(0.18 * s, 0.0, -0.08 - 0.05 * c)
        wtl, wtr = wpair(0.18 * s_lag, 0.0, -0.04)
        return {
            "Body":        {"loc": (0.0, 0.0, 0.055 * s), "rot": (0.04 * c, 0.0, 0.0)},
            "Skirt":       {"rot": (0.06 * s_lag, 0.0, 0.04 * c)},
            "Ribbon_Tail": {"rot": (0.12 * s_lag, 0.14 * c, 0.0)},
            "Head":        {"rot": (0.05 * s, 0.05 * c, 0.04 * s)},
            "Ear_L":       {"rot": (0.06 * s_lag, 0.0, -0.05 * c)},
            "Ear_R":       {"rot": (0.06 * s_lag, 0.0, 0.05 * c)},
            "Wing_L":      {"rot": wl}, "Wing_R":     {"rot": wr},
            "Wing_Tip_L":  {"rot": wtl}, "Wing_Tip_R": {"rot": wtr},
            # In-plane counter-rotating sacred astrolabe rings behind shoulders (zero front clipping!)
            "Halo_Outer":  {"rot": (0.0, a, 0.0)},
            "Halo_Inner":  {"rot": (0.06 * s, -a, 0.05 * c)},
        }

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        s_lag = math.sin(a - 0.6)
        wl, wr = wpair(0.32 * s, 0.0, -0.14)
        wtl, wtr = wpair(0.28 * s_lag, 0.0, -0.06)
        return {
            "Body":        {"loc": (0.0, 0.0, 0.07 * abs(s)), "rot": (-0.18, 0.0, 0.06 * s)},
            "Skirt":       {"rot": (0.20 + 0.08 * c, 0.0, -0.06 * s)},
            "Ribbon_Tail": {"rot": (0.24 + 0.14 * s_lag, 0.18 * c, 0.0)},
            "Head":        {"rot": (0.14 + 0.04 * c, 0.0, 0.0)},
            "Ear_L":       {"rot": (0.14, 0.0, -0.08 * s)},
            "Ear_R":       {"rot": (0.14, 0.0, 0.08 * s)},
            "Wing_L":      {"rot": wl}, "Wing_R":     {"rot": wr},
            "Wing_Tip_L":  {"rot": wtl}, "Wing_Tip_R": {"rot": wtr},
            "Halo_Outer":  {"rot": (0.08, a, 0.0)},
            "Halo_Inner":  {"rot": (0.08, -a, 0.0)},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        s_lag = math.sin(a - 0.65)
        wl, wr = wpair(0.50 * s, 0.08 * c, -0.12 + 0.14 * c)
        wtl, wtr = wpair(0.38 * s_lag, 0.0, -0.06 + 0.08 * s_lag)
        return {
            "Body":        {"loc": (0.0, 0.0, 0.22 + 0.09 * c), "rot": (-0.20 + 0.05 * s, 0.0, 0.0)},
            "Skirt":       {"rot": (0.24 + 0.10 * s_lag, 0.0, 0.0)},
            "Ribbon_Tail": {"rot": (0.30 + 0.18 * s_lag, 0.0, 0.0)},
            "Head":        {"rot": (0.16 - 0.04 * s, 0.0, 0.0)},
            "Ear_L":       {"rot": (0.18, 0.0, -0.08 * s)},
            "Ear_R":       {"rot": (0.18, 0.0, 0.08 * s)},
            "Wing_L":      {"rot": wl}, "Wing_R":     {"rot": wr},
            "Wing_Tip_L":  {"rot": wtl}, "Wing_Tip_R": {"rot": wtr},
            "Halo_Outer":  {"rot": (0.10, a, 0.0)},
            "Halo_Inner":  {"rot": (0.10, -a, 0.0)},
        }

    def pose_attack(t):
        k = math.sin(t * math.pi)
        wl, wr = wpair(0.26 * k, 0.0, 0.52 * k)
        wtl, wtr = wpair(0.22 * k, 0.0, 0.26 * k)
        return {
            "Body":        {"loc": (0.0, 0.30 * k, 0.18 * k), "rot": (-0.24 * k, 0.0, 0.0)},
            "Skirt":       {"rot": (0.30 * k, 0.0, 0.0)},
            "Ribbon_Tail": {"rot": (0.42 * k, 0.0, 0.0)},
            "Head":        {"rot": (0.16 * k, 0.0, 0.0)},
            "Wing_L":      {"rot": wl}, "Wing_R":     {"rot": wr},
            "Wing_Tip_L":  {"rot": wtl}, "Wing_Tip_R": {"rot": wtr},
            "Halo_Outer":  {"rot": (0.0, t * 2.0 * math.pi, 0.0), "scale": (1.0 + 0.20 * k, 1.0 + 0.20 * k, 1.0 + 0.20 * k)},
            "Halo_Inner":  {"rot": (0.0, -t * 4.0 * math.pi, 0.0), "scale": (1.0 + 0.24 * k, 1.0 + 0.24 * k, 1.0 + 0.24 * k)},
        }

    create_nla_action(arm, "Idle", 45, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Fly", 25, pose_fly, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_astral_echo.glb", animated=True)
