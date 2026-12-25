"""
Phase 2 Overworld & Habitat Companion Species (6 new rigged & animated GLBs):
  - pet_kite.glb     (山岚翎 - wind falcon/griffin, Idle/Walk/Attack/Fly)
  - pet_mirror.glb   (银叶铃 - silver-leaf forest bell spirit, Idle/Walk/Attack)
  - pet_tide.glb     (暮潮鳞 - twilight sea dragon/serpent, Idle/Walk/Attack)
  - pet_seedbell.glb (芽铃兽/籽铃兽 - sprout bell creature, Idle/Walk/Attack)
  - pet_shale.glb    (砾潮龟/磐岸龟 - coastal shale-jade tortoise, Idle/Walk/Attack)
  - pet_swift.glb    (折羽雀/掠空雨燕 - lavender wind swift bird, Idle/Walk/Attack/Fly)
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
    make_anime_eye_tex,
    make_feather_tex,
)


# =============================================================================
# 1. pet_kite.glb (山岚翎 — noble sky-azure & silver wind falcon, ~0.95m tall)
# =============================================================================


def build_pet_kite():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetKite")

    tex_plume = make_painterly_gradient_tex("Tex_KiteBody", "#3B70A8", "#88BCE0", "#EEF8FF", brush_strength=0.10, spots_hex="#D9F0FF", spots_freq=6, seed=111)
    tex_wing = make_feather_tex("Tex_KiteWing", "#2B5B94", "#7BBCE6", "#F0FAFF")
    tex_eye = make_anime_eye_tex("Tex_KiteEye", "#0E4A6B", "#3CE0FF", "#C2FFFF", "#FFFFFF", "#182D47")

    m_body = ml.get("Kite_Plume", image=tex_plume, roughness=0.58)
    m_wing = ml.get("Kite_Wing", image=tex_wing, roughness=0.52, emission_image=tex_wing, emission_strength=0.14)
    m_chest = ml.get("Kite_ChestCream", "#F7FAFF", roughness=0.66)
    m_beak = ml.get("Kite_GoldBeak", "#F2B643", roughness=0.30, metallic=0.35)
    m_eye = ml.get("Kite_Eye", image=tex_eye, roughness=0.10, emission_image=tex_eye, emission_strength=0.25)
    m_gem = ml.get("Kite_Gem", "#7CF4FF", roughness=0.12, emission_hex="#68F0FF", emission_strength=1.8)

    # Streamlined falcon torso angled gracefully forward (+Y)
    part.add_loft(
        [
            {"pos": (0.0, -0.32, 0.34), "rx": 0.11, "ry": 0.10, "rot": (1.10, 0.0, 0.0)},
            {"pos": (0.0, -0.14, 0.42), "rx": 0.17, "ry": 0.16, "rot": (1.18, 0.0, 0.0)},
            {"pos": (0.0, 0.06, 0.50), "rx": 0.19, "ry": 0.18, "rot": (1.05, 0.0, 0.0)},
            {"pos": (0.0, 0.18, 0.62), "rx": 0.14, "ry": 0.14, "rot": (0.60, 0.0, 0.0)},
            {"pos": (0.0, 0.21, 0.72), "rx": 0.10, "ry": 0.10, "rot": (0.18, 0.0, 0.0)},
        ],
        m_body, weights=lambda co: smooth_blend_z(co.z, 0.58, 0.70, "Body", "Head"), segments=16,
    )
    part.add_sphere((0.0, 0.11, 0.48), scale=(0.15, 0.14, 0.18), mat=m_chest, weights={"Body": 1.0}, u_segs=14, v_rings=10)
    part.add_crystal((0.0, 0.22, 0.53), (0.0, 0.85, 0.45), 0.08, 0.032, m_gem, weights={"Body": 1.0}, sides=6)

    # Noble falcon head, hooked gold beak, sweeping wind-crest plumes
    hc = Vector((0.0, 0.23, 0.79))
    part.add_sphere(hc, scale=(0.135, 0.148, 0.130), mat=m_body, weights={"Head": 1.0}, u_segs=16, v_rings=12)
    # Hooked beak
    part.add_curved_strand(
        [hc + Vector((0.0, 0.12, 0.01)), hc + Vector((0.0, 0.22, -0.01)), hc + Vector((0.0, 0.26, -0.06))],
        [0.044, 0.030, 0.006], [0.038, 0.024, 0.005], m_beak, weights={"Head": 1.0}, camber=0.15, profile_segs=6,
    )
    # Sweeping crown plumes
    for ox, dz, l in ((0.0, 0.06, 0.30), (-0.055, 0.03, 0.25), (0.055, 0.03, 0.25)):
        part.add_curved_strand(
            [hc + Vector((ox, 0.03, 0.10)), hc + Vector((ox * 1.4, -0.10, 0.14 + dz)), hc + Vector((ox * 1.8, -0.24 - l * 0.3, 0.10 + dz))],
            [0.028, 0.034, 0.008], [0.012, 0.010, 0.004], m_wing, weights={"Head": 1.0}, camber=0.25, profile_segs=5,
        )
    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.072, 0.120, 0.018)), side=s, scale=0.042, eye_mat=m_eye, brow_mat=m_wing, weights={"Head": 1.0}, yaw_deg=30.0)

    # Broad majestic layered falcon wings (wingspan ~1.7m!)
    for s, sfx in ((-1, "L"), (1, "R")):
        wb = f"Wing_{sfx}"
        part.add_curved_strand(
            [Vector((s * 0.14, 0.06, 0.56)), Vector((s * 0.38, 0.04, 0.68)), Vector((s * 0.66, -0.02, 0.75)), Vector((s * 0.88, -0.08, 0.76))],
            [0.065, 0.060, 0.046, 0.018], [0.036, 0.030, 0.022, 0.010], m_body, weights={wb: 1.0}, camber=0.2, profile_segs=6,
        )
        for fi in range(7):
            u = fi / 6.0
            rx, ry, rz = s * (0.18 + u * 0.52), 0.05 - u * 0.10, 0.55 + u * 0.18
            span = 0.28 + u * 0.30
            tx, ty, tz = rx + s * span * (0.55 + 0.45 * u), ry - 0.28 - (1.0 - u) * 0.14, rz + 0.06 * u - 0.12 * (1.0 - u)
            part.add_curved_strand(
                [Vector((rx, ry, rz)), Vector(((rx + tx) * 0.5, (ry + ty) * 0.5 + 0.01, (rz + tz) * 0.5 + 0.03)), Vector((tx, ty, tz))],
                [0.072, 0.092, 0.020], [0.016, 0.012, 0.004], m_wing, weights={wb: 1.0}, camber=0.35, profile_segs=5,
            )

    # Fanned streaming wind tail feathers
    for ti in range(-2, 3):
        ang = ti * 0.22
        part.add_curved_strand(
            [Vector((ti * 0.025, -0.32, 0.34)), Vector((math.sin(ang) * 0.18, -0.56, 0.30)), Vector((math.sin(ang) * 0.28, -0.82, 0.26))],
            [0.045, 0.064, 0.014], [0.014, 0.010, 0.004], m_wing, weights={"Tail": 1.0}, camber=0.25, profile_segs=5,
        )

    # Sturdy perched golden talons grounded cleanly at Z=0
    for s, sfx in ((-1, "L"), (1, "R")):
        lb = f"Leg_{sfx}"
        part.add_loft(
            [{"pos": (s * 0.10, -0.02, 0.34), "rx": 0.055, "ry": 0.062}, {"pos": (s * 0.10, -0.04, 0.18), "rx": 0.032, "ry": 0.034}, {"pos": (s * 0.10, 0.0, 0.03), "rx": 0.026, "ry": 0.028}],
            m_beak, weights=lambda co, lbn=lb: smooth_blend_z(co.z, 0.24, 0.34, lbn, "Body"), segments=10,
        )
        for dx, dy in ((-0.04, 0.09), (0.0, 0.11), (0.04, 0.09), (0.0, -0.07)):
            part.add_curved_strand([Vector((s * 0.10, 0.0, 0.03)), Vector((s * 0.10 + dx, dy, 0.01))], [0.018, 0.006], [0.014, 0.005], m_beak, weights={lb: 1.0}, camber=0.0, profile_segs=4)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.20), None),
        ("Body", (0.0, -0.10, 0.42), (0.0, 0.16, 0.58), "Root"),
        ("Head", (0.0, 0.18, 0.64), (0.0, 0.25, 0.88), "Body"),
        ("Wing_L", (-0.14, 0.06, 0.56), (-0.82, -0.06, 0.74), "Body"),
        ("Wing_R", (0.14, 0.06, 0.56), (0.82, -0.06, 0.74), "Body"),
        ("Tail", (0.0, -0.32, 0.34), (0.0, -0.82, 0.26), "Body"),
        ("Leg_L", (-0.10, -0.02, 0.32), (-0.10, 0.0, 0.02), "Body"),
        ("Leg_R", (0.10, -0.02, 0.32), (0.10, 0.0, 0.02), "Body"),
    ]
    arm = build_armature("PetKiteRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.02 * s)}, "Head": {"rot": (0.06 * s, 0.08 * c, 0.0)}, "Wing_L": {"rot": (0.0, 0.0, -0.18 + 0.10 * s)}, "Wing_R": {"rot": (0.0, 0.0, 0.18 - 0.10 * s)}, "Tail": {"rot": (0.08 * c, 0.0, 0.0)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.03 * abs(s)), "rot": (-0.08, 0.0, 0.08 * s)}, "Wing_L": {"rot": (0.0, 0.0, 0.15 * s)}, "Wing_R": {"rot": (0.0, 0.0, -0.15 * s)}, "Leg_L": {"rot": (0.48 * s, 0.0, 0.0)}, "Leg_R": {"rot": (-0.48 * s, 0.0, 0.0)}}

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Body": {"loc": (0.0, 0.0, 0.28 + 0.09 * c), "rot": (-0.18 + 0.06 * s, 0.0, 0.0)},
            "Head": {"rot": (0.18, 0.0, 0.0)},
            "Wing_L": {"rot": (0.20 * c, 0.0, 0.78 * s)},
            "Wing_R": {"rot": (0.20 * c, 0.0, -0.78 * s)},
            "Tail": {"rot": (-0.16 + 0.10 * s, 0.0, 0.0)},
            "Leg_L": {"rot": (-0.75, 0.0, 0.0)},
            "Leg_R": {"rot": (-0.75, 0.0, 0.0)},
        }

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.30 * k, 0.22 * k), "rot": (-0.36 * k, 0.0, 0.0)}, "Wing_L": {"rot": (0.40 * k, 0.0, -0.75 * k)}, "Wing_R": {"rot": (0.40 * k, 0.0, 0.75 * k)}, "Tail": {"rot": (0.30 * k, 0.0, 0.0)}}

    create_nla_action(arm, "Idle", 45, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Fly", 25, pose_fly, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_kite.glb", animated=True)


# =============================================================================
# 2. pet_mirror.glb (银叶铃 — luminous silver-leaf forest bell spirit, ~0.85m)
# =============================================================================


def build_pet_mirror():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetMirror")

    tex_bell = make_painterly_gradient_tex("Tex_MirrorBell", "#5B9E5C", "#ADDE8A", "#F0FFE3", brush_strength=0.10, stripe_hex="#F7E28B", stripe_v=(0.0, 0.10), seed=121)
    tex_silver = make_painterly_gradient_tex("Tex_MirrorLeaf", "#84B59F", "#D9F2E6", "#FFFFFF", brush_strength=0.08, seed=122)
    tex_eye = make_anime_eye_tex("Tex_MirrorEye", "#1B5E38", "#6CE07F", "#E6FF9E", "#FFFFFF", "#1E4229")

    m_bell = ml.get("Mirror_Bell", image=tex_bell, roughness=0.45, specular=0.45)
    m_silver = ml.get("Mirror_Silver", image=tex_silver, roughness=0.32, metallic=0.35, emission_image=tex_silver, emission_strength=0.20)
    m_core = ml.get("Mirror_Glow", "#C8FF8A", roughness=0.12, emission_hex="#B5FF78", emission_strength=2.1)
    m_gold = ml.get("Mirror_Gold", "#F5CF62", roughness=0.24, metallic=0.86)
    m_eye = ml.get("Mirror_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.25)

    # Graceful fluted blossom-bell cloak floating above Z=0.06
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.08), "rx": 0.28, "ry": 0.28, "scallop": 0.10, "scallop_freq": 6},
            {"pos": (0.0, 0.0, 0.26), "rx": 0.22, "ry": 0.22, "scallop": 0.05, "scallop_freq": 6},
            {"pos": (0.0, 0.0, 0.44), "rx": 0.16, "ry": 0.16},
            {"pos": (0.0, 0.0, 0.56), "rx": 0.19, "ry": 0.19},
            {"pos": (0.0, 0.0, 0.72), "rx": 0.15, "ry": 0.15},
            {"pos": (0.0, 0.0, 0.80), "rx": 0.05, "ry": 0.05, "cap_offset": 0.04},
        ],
        m_bell, weights=lambda co: smooth_blend_z(co.z, 0.30, 0.46, "Skirt", "Body"), segments=18,
    )
    # Luminous glowing dewdrop clapper suspended under bell
    part.add_sphere((0.0, 0.0, 0.12), scale=(0.075, 0.075, 0.090), mat=m_core, weights={"Skirt": 1.0}, u_segs=12, v_rings=8)
    # Golden chime ring crown at apex
    part.add_torus((0.0, 0.0, 0.84), 0.065, 0.016, (math.pi * 0.5, 0.0, 0.0), m_gold, weights={"Body": 1.0}, major_segs=18, minor_segs=6)

    # Expressive face on upper bell dome
    for s in (-1, 1):
        part.add_painted_anime_eye(Vector((s * 0.072, 0.172, 0.58)), side=s, scale=0.044, eye_mat=m_eye, brow_mat=m_gold, weights={"Body": 1.0}, yaw_deg=20.0, happy=True)

    # Twin sweeping silver-leaf wings + orbiting leaf ribbons
    for s, sfx in ((-1, "L"), (1, "R")):
        wb = f"Leaf_{sfx}"
        for li, dz in enumerate((0.08, -0.06)):
            pts = [
                Vector((s * 0.15, -0.04, 0.55 + dz)),
                Vector((s * 0.38, -0.08, 0.66 + dz * 1.4)),
                Vector((s * 0.58, -0.14, 0.60 + dz * 1.6)),
            ]
            part.add_curved_strand(pts, [0.048, 0.092, 0.014], [0.016, 0.012, 0.004], m_silver, weights={wb: 1.0}, camber=0.35, profile_segs=6)
        # Cute little floating silver-leaf hands
        part.add_sphere((s * 0.20, 0.10, 0.44), scale=(0.048, 0.060, 0.040), mat=m_silver, weights={"Body": 1.0}, u_segs=10, v_rings=8)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12), None),
        ("Body", (0.0, 0.0, 0.44), (0.0, 0.0, 0.84), "Root"),
        ("Skirt", (0.0, 0.0, 0.44), (0.0, 0.0, 0.08), "Body"),
        ("Leaf_L", (-0.15, -0.04, 0.56), (-0.56, -0.14, 0.62), "Body"),
        ("Leaf_R", (0.15, -0.04, 0.56), (0.56, -0.14, 0.62), "Body"),
    ]
    arm = build_armature("PetMirrorRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.05 * s), "rot": (0.06 * c, 0.08 * s, 0.0)}, "Skirt": {"rot": (0.10 * s, 0.12 * c, 0.0)}, "Leaf_L": {"rot": (0.0, 0.0, 0.25 * s)}, "Leaf_R": {"rot": (0.0, 0.0, -0.25 * s)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.06 * abs(s)), "rot": (-0.18, 0.14 * s, 0.0)}, "Skirt": {"rot": (0.22, -0.18 * s, 0.0)}, "Leaf_L": {"rot": (0.20 * c, 0.0, 0.40 * s)}, "Leaf_R": {"rot": (0.20 * c, 0.0, -0.40 * s)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.26 * k, 0.14 * k), "rot": (-0.28 * k, 0.0, 0.45 * math.sin(t * 4.0 * math.pi) * k)}, "Skirt": {"rot": (0.35 * k, 0.0, 0.0)}, "Leaf_L": {"rot": (0.0, 0.0, -0.65 * k)}, "Leaf_R": {"rot": (0.0, 0.0, 0.65 * k)}}

    create_nla_action(arm, "Idle", 41, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_mirror.glb", animated=True)


# =============================================================================
# 3. pet_tide.glb (暮潮鳞 — twilight violet-indigo sea dragon/serpent, ~0.95m)
# =============================================================================


def build_pet_tide():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetTide")

    tex_scale = make_painterly_gradient_tex("Tex_TideScale", "#43317A", "#9B7BE3", "#E8D4FF", brush_strength=0.11, spots_hex="#6AE8FF", spots_freq=8, seed=131)
    tex_fin = make_painterly_gradient_tex("Tex_TideFin", "#6D46B8", "#D094FA", "#FFF0FF", brush_strength=0.08, seed=132)
    tex_eye = make_anime_eye_tex("Tex_TideEye", "#2E1566", "#B36BFF", "#FFE69E", "#FFFFFF", "#211042")

    m_scale = ml.get("Tide_Scale", image=tex_scale, roughness=0.35, specular=0.55, coat=0.35)
    m_belly = ml.get("Tide_Belly", "#F3EBFF", roughness=0.52)
    m_fin = ml.get("Tide_Fin", image=tex_fin, roughness=0.28, emission_image=tex_fin, emission_strength=0.35)
    m_pearl = ml.get("Tide_Pearl", "#9EF7FF", roughness=0.08, emission_hex="#7CEEFF", emission_strength=2.2)
    m_eye = ml.get("Tide_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.25)

    # Sinuous S-curved sea serpent body resting cleanly on Z=0 and rising gracefully to Z=0.82
    spine_rings = [
        {"pos": (0.0, -0.58, 0.14), "rx": 0.045, "ry": 0.045, "rot": (1.57, 0.0, 0.0)},
        {"pos": (0.0, -0.38, 0.11), "rx": 0.095, "ry": 0.085, "rot": (1.57, 0.0, 0.0)},
        {"pos": (0.0, -0.18, 0.12), "rx": 0.145, "ry": 0.120, "rot": (1.52, 0.0, 0.0)},
        {"pos": (0.0, 0.04, 0.17), "rx": 0.165, "ry": 0.140, "rot": (1.30, 0.0, 0.0)},
        {"pos": (0.0, 0.18, 0.34), "rx": 0.148, "ry": 0.135, "rot": (0.85, 0.0, 0.0)},
        {"pos": (0.0, 0.16, 0.56), "rx": 0.115, "ry": 0.110, "rot": (0.20, 0.0, 0.0)},
        {"pos": (0.0, 0.18, 0.72), "rx": 0.095, "ry": 0.095, "rot": (0.05, 0.0, 0.0)},
    ]

    def tide_weights(co):
        if co.y < -0.15:
            return smooth_blend_y(co.y, -0.30, -0.12, "Tail", "Body")
        if co.z > 0.45:
            return smooth_blend_z(co.z, 0.45, 0.65, "Body", "Head")
        return {"Body": 1.0}

    part.add_loft(spine_rings, m_scale, weights=tide_weights, segments=16)
    # Pale pearlescent belly plates along chest
    part.add_sphere((0.0, 0.23, 0.36), scale=(0.105, 0.095, 0.20), mat=m_belly, weights={"Body": 1.0}, u_segs=12, v_rings=10)

    # Noble dragon-serpent head, whiskers, twilight pearl & ear fins
    hc = Vector((0.0, 0.23, 0.80))
    part.add_sphere(hc, scale=(0.145, 0.165, 0.130), mat=m_scale, weights={"Head": 1.0}, u_segs=16, v_rings=12)
    part.add_loft(
        [{"pos": hc + Vector((0.0, 0.12, -0.02)), "rx": 0.088, "ry": 0.068, "rot": (1.57, 0.0, 0.0)}, {"pos": hc + Vector((0.0, 0.24, -0.03)), "rx": 0.052, "ry": 0.042, "rot": (1.57, 0.0, 0.0)}],
        m_scale, weights={"Head": 1.0}, segments=12,
    )
    part.add_sphere(hc + Vector((0.0, 0.12, 0.095)), scale=(0.042, 0.042, 0.042), mat=m_pearl, weights={"Head": 1.0}, u_segs=10, v_rings=8)

    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.082, 0.135, 0.020)), side=s, scale=0.044, eye_mat=m_eye, brow_mat=m_fin, weights={"Head": 1.0}, yaw_deg=26.0)
        # Flowing ear-fins
        part.add_curved_strand(
            [hc + Vector((s * 0.10, -0.01, 0.05)), hc + Vector((s * 0.24, -0.10, 0.14)), hc + Vector((s * 0.34, -0.22, 0.18))],
            [0.036, 0.060, 0.010], [0.012, 0.009, 0.004], m_fin, weights={"Head": 1.0}, camber=0.3, profile_segs=5,
        )
        # Delicate dragon whiskers
        part.add_curved_strand(
            [hc + Vector((s * 0.05, 0.21, -0.03)), hc + Vector((s * 0.18, 0.24, -0.07)), hc + Vector((s * 0.26, 0.16, -0.14))],
            [0.010, 0.008, 0.003], [0.010, 0.008, 0.003], m_fin, weights={"Head": 1.0}, camber=0.0, profile_segs=4,
        )

    # Dorsal fin ridge & grand forked translucent tail fan
    for dy, dz, l in ((0.06, 0.56, 0.18), (0.04, 0.36, 0.20), (-0.12, 0.22, 0.18), (-0.34, 0.18, 0.16)):
        part.add_curved_strand([Vector((0.0, dy, dz)), Vector((0.0, dy - l * 0.7, dz + l * 0.6))], [0.024, 0.010], [0.045, 0.008], m_fin, weights=tide_weights, camber=0.1, profile_segs=5)
    for s in (-1, 1):
        part.add_curved_strand(
            [Vector((0.0, -0.56, 0.14)), Vector((s * 0.14, -0.74, 0.22)), Vector((s * 0.28, -0.88, 0.32))],
            [0.048, 0.088, 0.016], [0.014, 0.010, 0.004], m_fin, weights={"Tail": 1.0}, camber=0.25, profile_segs=5,
        )

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.15), None),
        ("Body", (0.0, 0.0, 0.14), (0.0, 0.16, 0.56), "Root"),
        ("Head", (0.0, 0.16, 0.62), (0.0, 0.26, 0.88), "Body"),
        ("Tail", (0.0, -0.18, 0.12), (0.0, -0.84, 0.24), "Body"),
    ]
    arm = build_armature("PetTideRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.02 * s), "rot": (0.05 * s, 0.08 * c, 0.0)}, "Head": {"rot": (-0.06 * s, -0.06 * c, 0.0)}, "Tail": {"rot": (0.06 * c, 0.28 * s, 0.0)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.03 * abs(s)), "rot": (-0.08, 0.22 * s, 0.08 * c)}, "Head": {"rot": (0.08, -0.18 * s, 0.0)}, "Tail": {"rot": (0.0, -0.45 * s, 0.0)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.24 * k, 0.10 * k), "rot": (-0.30 * k, 0.0, 0.0)}, "Head": {"rot": (0.28 * k, 0.0, 0.0)}, "Tail": {"rot": (0.20 * k, 0.50 * math.sin(t * 3.0 * math.pi) * k, 0.0)}}

    create_nla_action(arm, "Idle", 45, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_tide.glb", animated=True)


# =============================================================================
# 4. pet_seedbell.glb (芽铃兽/籽铃兽 — golden-sprout bell creature, ~0.78m)
# =============================================================================


def build_pet_seedbell():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetSeedbell")

    tex_body = make_painterly_gradient_tex("Tex_SeedBody", "#B88435", "#F0C362", "#FFF2B2", brush_strength=0.10, seed=141)
    tex_cap = make_painterly_gradient_tex("Tex_SeedCap", "#3D7D3B", "#6EC454", "#B8EB75", brush_strength=0.11, spots_hex="#FFE27A", spots_freq=6, seed=142)
    tex_eye = make_anime_eye_tex("Tex_SeedEye", "#4A3010", "#D67A1E", "#FFE066", "#FFFFFF", "#2E2012")

    m_body = ml.get("Seed_Body", image=tex_body, roughness=0.62)
    m_cap = ml.get("Seed_Cap", image=tex_cap, roughness=0.66)
    m_bell = ml.get("Seed_GoldBell", "#FFD64D", roughness=0.22, metallic=0.80, emission_hex="#FFC933", emission_strength=0.75)
    m_eye = ml.get("Seed_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.20)
    m_blush = ml.get("Seed_Blush", "#FF9A8B", roughness=0.65)

    # Plump golden acorn-seed body
    bc = Vector((0.0, 0.0, 0.34))
    part.add_sphere(bc, scale=(0.24, 0.24, 0.23), mat=m_body, weights={"Body": 1.0}, u_segs=20, v_rings=14)
    # Oversized leafy scalloped beret/bell cap on top
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.48), "rx": 0.30, "ry": 0.30, "scallop": 0.10, "scallop_freq": 6},
            {"pos": (0.0, 0.0, 0.58), "rx": 0.24, "ry": 0.24},
            {"pos": (0.0, 0.0, 0.65), "rx": 0.09, "ry": 0.09, "cap_offset": 0.03},
        ],
        m_cap, weights={"Body": 1.0}, segments=18,
    )
    # Springy arched sprout stem with dangling glowing golden bell!
    part.add_curved_strand([Vector((0.0, 0.0, 0.65)), Vector((0.0, 0.08, 0.78)), Vector((0.0, 0.20, 0.74))], [0.022, 0.016, 0.010], [0.022, 0.016, 0.010], m_cap, weights={"Sprout": 1.0}, camber=0.0, profile_segs=6)
    part.add_sphere((0.0, 0.22, 0.68), scale=(0.055, 0.055, 0.062), mat=m_bell, weights={"Sprout": 1.0}, u_segs=12, v_rings=8)
    for s in (-1, 1):
        part.add_curved_strand([Vector((0.0, 0.02, 0.72)), Vector((s * 0.12, 0.0, 0.78)), Vector((s * 0.20, -0.04, 0.73))], [0.030, 0.048, 0.010], [0.010, 0.008, 0.003], m_cap, weights={"Sprout": 1.0}, camber=0.25, profile_segs=5)
        part.add_painted_anime_eye(bc + Vector((s * 0.090, 0.228, 0.035)), side=s, scale=0.048, eye_mat=m_eye, brow_mat=m_cap, weights={"Body": 1.0}, yaw_deg=20.0, happy=True)
        part.add_sphere(bc + Vector((s * 0.135, 0.200, -0.025)), scale=(0.032, 0.012, 0.018), mat=m_blush, weights={"Body": 1.0}, u_segs=8, v_rings=6)

    # Cute stubby hopping feet grounded at Z=0 + little leaf tail
    for s, sfx in ((-1, "L"), (1, "R")):
        lb = f"Leg_{sfx}"
        part.add_loft(
            [{"pos": (s * 0.12, 0.02, 0.16), "rx": 0.072, "ry": 0.078}, {"pos": (s * 0.12, 0.05, 0.00), "rx": 0.078, "ry": 0.105, "front_scale": 1.25}],
            m_body, weights={lb: 1.0}, segments=12,
        )
        part.add_sphere((s * 0.24, 0.04, 0.34), scale=(0.058, 0.068, 0.045), mat=m_body, weights={"Body": 1.0}, u_segs=10, v_rings=8)
    part.add_curved_strand([Vector((0.0, -0.22, 0.26)), Vector((0.0, -0.36, 0.32)), Vector((0.0, -0.44, 0.36))], [0.035, 0.055, 0.012], [0.014, 0.010, 0.004], m_cap, weights={"Body": 1.0}, camber=0.25, profile_segs=5)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12), None),
        ("Body", (0.0, 0.0, 0.16), (0.0, 0.0, 0.64), "Root"),
        ("Sprout", (0.0, 0.0, 0.64), (0.0, 0.20, 0.78), "Body"),
        ("Leg_L", (-0.12, 0.02, 0.16), (-0.12, 0.04, 0.01), "Root"),
        ("Leg_R", (0.12, 0.02, 0.16), (0.12, 0.04, 0.01), "Root"),
    ]
    arm = build_armature("PetSeedbellRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.02 * s), "rot": (0.05 * c, 0.06 * s, 0.0)}, "Sprout": {"rot": (0.18 * s, 0.16 * c, 0.0)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.06 * abs(s)), "rot": (-0.10, 0.10 * s, 0.0)}, "Sprout": {"rot": (0.28 * c, -0.22 * s, 0.0)}, "Leg_L": {"rot": (0.55 * s, 0.0, 0.0)}, "Leg_R": {"rot": (-0.55 * s, 0.0, 0.0)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.24 * k, 0.16 * k), "rot": (-0.30 * k, 0.0, 0.0)}, "Sprout": {"rot": (0.55 * k, 0.0, 0.0)}}

    create_nla_action(arm, "Idle", 41, pose_idle, step=4)
    create_nla_action(arm, "Walk", 25, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_seedbell.glb", animated=True)


# =============================================================================
# 5. pet_shale.glb (砾潮龟/磐岸龟 — coastal jade-shale rock tortoise, ~0.82m)
# =============================================================================


def build_pet_shale():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetShale")

    tex_skin = make_painterly_gradient_tex("Tex_ShaleSkin", "#4B7F75", "#76BFA9", "#B8E8D8", brush_strength=0.10, seed=151)
    tex_rock = make_painterly_gradient_tex("Tex_ShaleShell", "#364A54", "#5B7882", "#90B5B8", brush_strength=0.15, spots_hex="#68F2D6", spots_freq=6, seed=152)
    tex_eye = make_anime_eye_tex("Tex_ShaleEye", "#114A47", "#3CE8C5", "#B8FFF0", "#FFFFFF", "#213338")

    m_skin = ml.get("Shale_Skin", image=tex_skin, roughness=0.72)
    m_rock = ml.get("Shale_Rock", image=tex_rock, roughness=0.82)
    m_jade = ml.get("Shale_Jade", "#47E8CC", roughness=0.14, emission_hex="#3CF2D6", emission_strength=1.5)
    m_eye = ml.get("Shale_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.25)

    # Tiered layered coastal shale armor shell
    part.add_icosphere((0.0, -0.02, 0.30), scale=(0.38, 0.46, 0.30), subdivisions=2, mat=m_rock, weights={"Body": 1.0}, smooth=False)
    part.add_loft(
        [{"pos": (0.0, -0.02, 0.18), "rx": 0.40, "ry": 0.48}, {"pos": (0.0, -0.02, 0.28), "rx": 0.42, "ry": 0.50}],
        m_rock, weights={"Body": 1.0}, segments=8, smooth=False,
    )
    # 5 faceted jade-crystal coastal ridges sprouting along shell spine
    for pos, d, l, r in (
        ((0.0, 0.08, 0.56), (0.0, 0.15, 0.98), 0.24, 0.068),
        ((0.0, -0.10, 0.54), (0.0, -0.20, 0.98), 0.22, 0.062),
        ((-0.20, -0.02, 0.48), (-0.42, 0.0, 0.90), 0.18, 0.052),
        ((0.20, -0.02, 0.48), (0.42, 0.0, 0.90), 0.18, 0.052),
    ):
        part.add_crystal(pos, d, l, r, m_jade, weights={"Body": 1.0}, sides=6)

    # Armored stout tortoise head
    hc = Vector((0.0, 0.52, 0.33))
    part.add_sphere(hc, scale=(0.155, 0.165, 0.130), mat=m_skin, weights={"Head": 1.0}, u_segs=16, v_rings=12)
    part.add_box(hc + Vector((0.0, 0.02, 0.10)), size=(0.24, 0.22, 0.07), mat=m_rock, weights={"Head": 1.0}, bevel=0.02, smooth=False)
    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.080, 0.145, 0.015)), side=s, scale=0.042, eye_mat=m_eye, brow_mat=m_rock, weights={"Head": 1.0}, yaw_deg=26.0)

    for lname, lx, ly in (("Leg_FL", -0.26, 0.22), ("Leg_FR", 0.26, 0.22), ("Leg_BL", -0.26, -0.26), ("Leg_BR", 0.26, -0.26)):
        part.add_loft(
            [{"pos": (lx, ly, 0.22), "rx": 0.10, "ry": 0.10}, {"pos": (lx, ly, 0.00), "rx": 0.11, "ry": 0.12}],
            m_skin, weights={lname: 1.0}, segments=10,
        )
        part.add_box((lx, ly + 0.05, 0.06), (0.14, 0.10, 0.10), mat=m_rock, weights={lname: 1.0}, bevel=0.02)
    part.add_crystal((0.0, -0.44, 0.22), (0.0, -0.96, -0.20), 0.22, 0.055, m_rock, weights={"Body": 1.0}, sides=5)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.15), None),
        ("Body", (0.0, -0.02, 0.26), (0.0, -0.02, 0.56), "Root"),
        ("Head", (0.0, 0.38, 0.30), (0.0, 0.62, 0.34), "Body"),
        ("Leg_FL", (-0.26, 0.22, 0.22), (-0.26, 0.22, 0.02), "Body"),
        ("Leg_FR", (0.26, 0.22, 0.22), (0.26, 0.22, 0.02), "Body"),
        ("Leg_BL", (-0.26, -0.26, 0.22), (-0.26, -0.26, 0.02), "Body"),
        ("Leg_BR", (0.26, -0.26, 0.22), (0.26, -0.26, 0.02), "Body"),
    ]
    arm = build_armature("PetShaleRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        s = math.sin(t * 2.0 * math.pi)
        return {"Body": {"loc": (0.0, 0.0, 0.012 * s)}, "Head": {"rot": (0.05 * s, 0.04 * math.cos(t * 2.0 * math.pi), 0.0)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s = math.sin(a)
        return {"Body": {"loc": (0.0, 0.0, 0.018 * abs(s)), "rot": (0.0, 0.06 * s, 0.0)}, "Leg_FL": {"rot": (0.36 * s, 0.0, 0.0)}, "Leg_BR": {"rot": (0.36 * s, 0.0, 0.0)}, "Leg_FR": {"rot": (-0.36 * s, 0.0, 0.0)}, "Leg_BL": {"rot": (-0.36 * s, 0.0, 0.0)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.26 * k, 0.06 * k), "rot": (-0.18 * k, 0.0, 0.0)}, "Head": {"loc": (0.0, -0.08 * k, 0.0)}}

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Walk", 29, pose_walk, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_shale.glb", animated=True)


# =============================================================================
# 6. pet_swift.glb (折羽雀/掠空雨燕 — sleek lavender-rose wind swift, ~0.76m)
# =============================================================================


def build_pet_swift():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("PetSwift")

    tex_body = make_painterly_gradient_tex("Tex_SwiftBody", "#845DA3", "#D4AEE0", "#FFF0FC", brush_strength=0.09, seed=161)
    tex_wing = make_feather_tex("Tex_SwiftWing", "#6F4B94", "#D09EE0", "#FFF5CC")
    tex_eye = make_anime_eye_tex("Tex_SwiftEye", "#4A1D6B", "#FF92D0", "#FFF0AA", "#FFFFFF", "#2B143D")

    m_body = ml.get("Swift_Body", image=tex_body, roughness=0.52)
    m_wing = ml.get("Swift_Wing", image=tex_wing, roughness=0.46, emission_image=tex_wing, emission_strength=0.16)
    m_gold = ml.get("Swift_Beak", "#F7C552", roughness=0.28)
    m_eye = ml.get("Swift_Eye", image=tex_eye, roughness=0.08, emission_image=tex_eye, emission_strength=0.25)

    # Aerodynamic swallow teardrop body
    part.add_loft(
        [
            {"pos": (0.0, -0.28, 0.28), "rx": 0.075, "ry": 0.070, "rot": (1.28, 0.0, 0.0)},
            {"pos": (0.0, -0.08, 0.34), "rx": 0.145, "ry": 0.135, "rot": (1.30, 0.0, 0.0)},
            {"pos": (0.0, 0.12, 0.42), "rx": 0.150, "ry": 0.145, "rot": (1.10, 0.0, 0.0)},
            {"pos": (0.0, 0.22, 0.54), "rx": 0.115, "ry": 0.115, "rot": (0.45, 0.0, 0.0)},
        ],
        m_body, weights={"Body": 1.0}, segments=16,
    )
    hc = Vector((0.0, 0.25, 0.60))
    part.add_sphere(hc, scale=(0.125, 0.135, 0.115), mat=m_body, weights={"Head": 1.0}, u_segs=16, v_rings=12)
    part.add_crystal(hc + Vector((0.0, 0.12, -0.01)), (0.0, 0.98, -0.15), 0.10, 0.032, m_gold, weights={"Head": 1.0}, sides=5)
    # Sleek folded crest plume
    part.add_curved_strand([hc + Vector((0.0, 0.04, 0.10)), hc + Vector((0.0, -0.10, 0.16)), hc + Vector((0.0, -0.26, 0.12))], [0.030, 0.038, 0.008], [0.014, 0.010, 0.004], m_wing, weights={"Head": 1.0}, camber=0.2, profile_segs=5)
    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.072, 0.108, 0.015)), side=s, scale=0.042, eye_mat=m_eye, brow_mat=m_gold, weights={"Head": 1.0}, yaw_deg=28.0, happy=True)

    # Swept-back scythe-shaped swift wings
    for s, sfx in ((-1, "L"), (1, "R")):
        wb = f"Wing_{sfx}"
        part.add_curved_strand(
            [Vector((s * 0.12, 0.08, 0.44)), Vector((s * 0.42, 0.02, 0.56)), Vector((s * 0.78, -0.18, 0.62))],
            [0.055, 0.052, 0.014], [0.022, 0.018, 0.006], m_body, weights={wb: 1.0}, camber=0.2, profile_segs=5,
        )
        for fi in range(5):
            u = fi / 4.0
            rx, ry, rz = s * (0.16 + u * 0.44), 0.06 - u * 0.16, 0.44 + u * 0.14
            tx, ty, tz = rx + s * (0.20 + u * 0.24), ry - 0.30 - (1.0 - u) * 0.10, rz + 0.04 * u - 0.08 * (1.0 - u)
            part.add_curved_strand([Vector((rx, ry, rz)), Vector(((rx + tx) * 0.5, (ry + ty) * 0.5, (rz + tz) * 0.5 + 0.02)), Vector((tx, ty, tz))], [0.064, 0.078, 0.016], [0.014, 0.010, 0.004], m_wing, weights={wb: 1.0}, camber=0.3, profile_segs=5)

    # Iconic forked swallowtail streamers
    for s in (-1, 1):
        part.add_curved_strand([Vector((s * 0.03, -0.26, 0.28)), Vector((s * 0.12, -0.52, 0.26)), Vector((s * 0.22, -0.78, 0.28))], [0.036, 0.044, 0.008], [0.012, 0.009, 0.004], m_wing, weights={"Tail": 1.0}, camber=0.2, profile_segs=5)

    # Nimble feet grounded at Z=0
    for s, sfx in ((-1, "L"), (1, "R")):
        lb = f"Leg_{sfx}"
        part.add_loft([{"pos": (s * 0.07, 0.0, 0.22), "rx": 0.026, "ry": 0.026}, {"pos": (s * 0.07, 0.02, 0.00), "rx": 0.038, "ry": 0.055}], m_gold, weights={lb: 1.0}, segments=8)

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.15), None),
        ("Body", (0.0, -0.05, 0.34), (0.0, 0.18, 0.48), "Root"),
        ("Head", (0.0, 0.20, 0.52), (0.0, 0.28, 0.68), "Body"),
        ("Wing_L", (-0.12, 0.08, 0.44), (-0.75, -0.18, 0.60), "Body"),
        ("Wing_R", (0.12, 0.08, 0.44), (0.75, -0.18, 0.60), "Body"),
        ("Tail", (0.0, -0.26, 0.28), (0.0, -0.76, 0.28), "Body"),
        ("Leg_L", (-0.07, 0.0, 0.22), (-0.07, 0.02, 0.01), "Body"),
        ("Leg_R", (0.07, 0.0, 0.22), (0.07, 0.02, 0.01), "Body"),
    ]
    arm = build_armature("PetSwiftRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.018 * s)}, "Head": {"rot": (0.06 * c, 0.09 * s, 0.0)}, "Wing_L": {"rot": (0.0, 0.0, -0.22 + 0.08 * s)}, "Wing_R": {"rot": (0.0, 0.0, 0.22 - 0.08 * s)}}

    def pose_walk(t):
        a = t * 2.0 * math.pi
        s = math.sin(a)
        return {"Body": {"loc": (0.0, 0.0, 0.04 * abs(s)), "rot": (-0.10, 0.0, 0.08 * s)}, "Leg_L": {"rot": (0.45 * s, 0.0, 0.0)}, "Leg_R": {"rot": (-0.45 * s, 0.0, 0.0)}}

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {"Body": {"loc": (0.0, 0.0, 0.26 + 0.08 * c), "rot": (-0.22 + 0.05 * s, 0.0, 0.0)}, "Wing_L": {"rot": (0.25 * c, 0.0, 0.85 * s)}, "Wing_R": {"rot": (0.25 * c, 0.0, -0.85 * s)}, "Tail": {"rot": (-0.15, 0.0, 0.0)}}

    def pose_attack(t):
        k = math.sin(t * math.pi)
        return {"Body": {"loc": (0.0, 0.34 * k, 0.20 * k), "rot": (-0.42 * k, 0.0, 0.0)}, "Wing_L": {"rot": (0.45 * k, 0.0, -0.70 * k)}, "Wing_R": {"rot": (0.45 * k, 0.0, 0.70 * k)}}

    create_nla_action(arm, "Idle", 41, pose_idle, step=4)
    create_nla_action(arm, "Walk", 21, pose_walk, step=3)
    create_nla_action(arm, "Fly", 21, pose_fly, step=3)
    create_nla_action(arm, "Attack", 25, pose_attack, step=2)
    return export_glb("pet_swift.glb", animated=True)
