"""
Rigged Stylized Anime Villager / Ranger Scholar NPC (`npc_villager.glb`):
  - Sleek 6-head anime RPG proportions (~1.66m tall, grounded Z=0, facing Blender +Y / Godot -Z)
  - Wide-brimmed pointed storybook scholar/botanist hat with gold buckle & leaf crest
  - Sculpted anime face with hand-painted gentle emerald eyes, rosy blush & warm smile
  - Flowing hooded teal-forest traveler cloak & cream tunic with leather satchel & scroll
  - 12-bone armature + smooth looping `Idle` breathing/look-around NLA animation
  - Replaces ALL primitive blue-cone placeholder NPCs (`苔灯` etc.) in Bellwind Town & 10 interiors!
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
    export_glb,
)
from .painterly_textures import (
    make_painterly_gradient_tex,
    make_anime_hair_tex,
    make_anime_skin_tex,
    make_anime_eye_tex,
)


def build_npc_villager():
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("NpcVillager")

    tex_skin = make_anime_skin_tex("Tex_NpcSkin", "#FFE5CF", "#EEB7A2", "#FF94A8")
    tex_hair = make_anime_hair_tex("Tex_NpcHair", "#3E261A", "#7A4C32", "#C98D5E", seed=701)
    tex_eye = make_anime_eye_tex("Tex_NpcEye", "#144F38", "#36BA7A", "#B2FFD0", "#FFFFFF", "#2B1E18")
    tex_cloak = make_painterly_gradient_tex(
        "Tex_NpcCloak", "#1A525E", "#2C858C", "#5BB8B0",
        brush_strength=0.10, fold_freq=7, fold_strength=0.09,
        stripe_hex="#F2C863", stripe_v=(0.0, 0.08), seed=702
    )
    tex_tunic = make_painterly_gradient_tex("Tex_NpcTunic", "#D9CCB0", "#F7F0DF", "#FFFDF7", brush_strength=0.07, seed=703)
    tex_hat = make_painterly_gradient_tex(
        "Tex_NpcHat", "#21465C", "#336B82", "#599AB0",
        brush_strength=0.10, stripe_hex="#EBB84D", stripe_v=(0.14, 0.24), seed=704
    )
    tex_leather = make_painterly_gradient_tex("Tex_NpcLeather", "#3D2216", "#6E4229", "#945E3E", brush_strength=0.10, seed=705)

    m_skin = ml.get("Npc_Skin", image=tex_skin, roughness=0.56)
    m_hair = ml.get("Npc_Hair", image=tex_hair, roughness=0.42, coat=0.15)
    m_eye = ml.get("Npc_Eye", image=tex_eye, roughness=0.10, emission_image=tex_eye, emission_strength=0.18)
    m_cloak = ml.get("Npc_Cloak", image=tex_cloak, roughness=0.74)
    m_tunic = ml.get("Npc_Tunic", image=tex_tunic, roughness=0.76)
    m_hat = ml.get("Npc_Hat", image=tex_hat, roughness=0.72)
    m_leather = ml.get("Npc_Leather", image=tex_leather, roughness=0.60)
    m_gold = ml.get("Npc_Gold", "#F5C24C", roughness=0.25, metallic=0.86)
    m_leaf = ml.get("Npc_LeafGem", "#6EF094", roughness=0.18, emission_hex="#5CE888", emission_strength=1.4)

    # --- Sculpted 6-head Anime Head (center ~1.43m, crown ~1.58m) ---
    hc = Vector((0.0, 0.01, 1.43))

    def head_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.z < 0.0:
            x *= 1.0 - 0.30 * ((-n.z) ** 1.35)
            y *= 1.0 - 0.14 * ((-n.z) ** 1.5)
        if n.y > 0.70 and abs(n.x) < 0.14 and -0.34 < n.z < 0.04:
            y += 0.012 * (1.0 - (abs(n.x) / 0.14) ** 2) * math.sin(((n.z + 0.34) / 0.38) * math.pi)
        return Vector((x, y, z))

    part.add_sphere(hc, scale=(0.132, 0.128, 0.142), mat=m_skin, weights={"Head": 1.0}, u_segs=20, v_rings=14, deform_fn=head_deform)
    for s in (-1, 1):
        part.add_painted_anime_eye(hc + Vector((s * 0.049, 0.116, -0.002)), side=s, scale=0.040, eye_mat=m_eye, brow_mat=m_hair, weights={"Head": 1.0}, yaw_deg=15.0, happy=True)
    # Warm gentle smile
    part.add_curved_strand([hc + Vector((-0.022, 0.114, -0.062)), hc + Vector((0.0, 0.120, -0.068)), hc + Vector((0.022, 0.114, -0.062))], [0.004, 0.006, 0.004], [0.003, 0.004, 0.003], m_leather, weights={"Head": 1.0}, camber=0.0, profile_segs=4)

    # Soft chestnut bob hair framing cheeks + back curls
    part.add_sphere(hc + Vector((0.0, -0.012, 0.020)), scale=(0.146, 0.144, 0.142), mat=m_hair, weights={"Head": 1.0}, u_segs=18, v_rings=12)
    for s in (-1, 1):
        part.add_curved_strand([hc + Vector((s * 0.105, 0.025, 0.095)), hc + Vector((s * 0.130, 0.038, -0.015)), hc + Vector((s * 0.095, 0.035, -0.115))], [0.030, 0.032, 0.009], [0.018, 0.016, 0.006], m_hair, weights={"Head": 1.0}, camber=0.25, profile_segs=5)
    for xb in (-0.065, -0.022, 0.022, 0.065):
        part.add_curved_strand([hc + Vector((xb * 0.6, 0.055, 0.125)), hc + Vector((xb, 0.125, 0.075)), hc + Vector((xb * 1.1, 0.122, 0.035))], [0.026, 0.028, 0.007], [0.014, 0.011, 0.004], m_hair, weights={"Head": 1.0}, camber=0.25, profile_segs=5)

    # Iconic Wide-Brimmed Pointed Storybook Ranger/Scholar Hat with Emerald Leaf Badge!
    hat_rings = [
        {"pos": (0.0, -0.005, 1.505), "rx": 0.300, "ry": 0.290, "rot": (-0.12, 0.0, 0.0), "scallop": 0.04, "scallop_freq": 6},
        {"pos": (0.0, -0.010, 1.530), "rx": 0.295, "ry": 0.285, "rot": (-0.12, 0.0, 0.0), "scallop": 0.04, "scallop_freq": 6},
        {"pos": (0.0, -0.015, 1.545), "rx": 0.155, "ry": 0.155, "rot": (-0.10, 0.0, 0.0)},
        {"pos": (0.0, -0.030, 1.660), "rx": 0.115, "ry": 0.115, "rot": (-0.18, 0.0, 0.0)},
        {"pos": (0.0, -0.085, 1.785), "rx": 0.058, "ry": 0.058, "rot": (-0.42, 0.0, 0.0)},
        {"pos": (0.0, -0.175, 1.845), "rx": 0.014, "ry": 0.014, "rot": (-0.75, 0.0, 0.0), "cap_offset": 0.03},
    ]
    part.add_loft(hat_rings, m_hat, weights={"Head": 1.0}, segments=18)
    part.add_sphere((0.085, 0.135, 1.575), scale=(0.036, 0.020, 0.048), mat=m_leaf, weights={"Head": 1.0}, u_segs=8, v_rings=6)

    # --- Slender Neck, Cream Inner Tunic & Layered Ranger-Scholar Mantle Cloak ---
    part.add_loft([{"pos": (0.0, 0.0, 1.24), "rx": 0.050, "ry": 0.048}, {"pos": (0.0, 0.006, 1.33), "rx": 0.042, "ry": 0.042}], m_skin, weights={"Chest": 0.5, "Head": 0.5}, segments=10)
    # Long flowing cream tunic coat (Z=0.46..1.24)
    part.add_loft(
        [
            {"pos": (0.0, 0.0, 0.46), "rx": 0.245, "ry": 0.215, "scallop": 0.03, "scallop_freq": 8},
            {"pos": (0.0, 0.0, 0.72), "rx": 0.180, "ry": 0.155},
            {"pos": (0.0, 0.0, 0.94), "rx": 0.122, "ry": 0.104},
            {"pos": (0.0, 0.008, 1.10), "rx": 0.145, "ry": 0.112},
            {"pos": (0.0, 0.0, 1.23), "rx": 0.135, "ry": 0.095},
        ],
        m_tunic, weights=lambda co: smooth_blend_z(co.z, 0.85, 1.05, "Pelvis", "Chest"), segments=18,
    )
    # Draped emerald-teal scholar shoulder mantle/poncho + back cloak
    part.add_loft(
        [
            {"pos": (0.0, -0.01, 0.96), "rx": 0.240, "ry": 0.195, "scallop": 0.05, "scallop_freq": 6},
            {"pos": (0.0, -0.005, 1.12), "rx": 0.195, "ry": 0.150},
            {"pos": (0.0, 0.0, 1.235), "rx": 0.110, "ry": 0.092},
        ],
        m_cloak, weights={"Chest": 1.0}, segments=18,
    )
    # Flowing back cloak sheet
    cgrid = []
    for r in range(6):
        v = r / 5.0
        z = 1.20 - v * 0.82
        hw = 0.15 + v * 0.18
        yb = -0.10 - v * 0.14
        cgrid.append([Vector((((c / 7.0) * 2.0 - 1.0) * hw, yb - (1.0 - (((c / 7.0) * 2.0 - 1.0) ** 2)) * 0.04, z)) for c in range(8)])
    part.add_thick_sheet(cgrid, thickness=0.016, mat=m_cloak, weights=lambda co: smooth_blend_z(co.z, 0.80, 1.12, "Cloak", "Chest"))

    # Leather belt, gold brooch clasp, scholar satchel + rolled scroll on hip
    part.add_loft([{"pos": (0.0, 0.0, 0.91), "rx": 0.132, "ry": 0.112}, {"pos": (0.0, 0.0, 0.97), "rx": 0.128, "ry": 0.108}], m_leather, weights={"Pelvis": 0.5, "Chest": 0.5}, segments=14)
    part.add_sphere((0.0, 0.115, 1.20), scale=(0.032, 0.016, 0.032), mat=m_gold, weights={"Chest": 1.0}, u_segs=8, v_rings=6)
    part.add_box((0.185, -0.02, 0.82), (0.075, 0.145, 0.140), mat=m_leather, weights={"Pelvis": 1.0}, bevel=0.015, smooth=True)
    part.add_loft([{"pos": (0.19, -0.02, 0.91), "rx": 0.026, "ry": 0.026, "rot": (1.57, 0.0, 0.0)}, {"pos": (0.19, 0.12, 0.91), "rx": 0.026, "ry": 0.026, "rot": (1.57, 0.0, 0.0)}], m_tunic, weights={"Pelvis": 1.0}, segments=8)

    # --- Arms & Hands ---
    for s, sfx in ((-1, "L"), (1, "R")):
        ab = f"Arm_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.155, 0.0, 1.18), "rx": 0.052, "ry": 0.052, "rot": (0.0, -s * 0.35, 0.0)},
                {"pos": (s * 0.215, 0.01, 1.00), "rx": 0.044, "ry": 0.044, "rot": (0.0, -s * 0.18, 0.0)},
                {"pos": (s * 0.240, 0.035, 0.84), "rx": 0.046, "ry": 0.046, "rot": (0.0, -s * 0.10, 0.0)},
            ],
            m_tunic, weights={ab: 1.0}, segments=10,
        )
        part.add_sphere((s * 0.245, 0.042, 0.80), scale=(0.032, 0.036, 0.042), mat=m_skin, weights={ab: 1.0}, u_segs=8, v_rings=6)

    # --- Slender Legs & Tall Leather Boots Grounded at Z=0 ---
    for s, sfx in ((-1, "L"), (1, "R")):
        lb = f"Leg_{sfx}"
        part.add_loft(
            [
                {"pos": (s * 0.095, 0.0, 0.72), "rx": 0.062, "ry": 0.064},
                {"pos": (s * 0.095, 0.005, 0.42), "rx": 0.048, "ry": 0.050},
                {"pos": (s * 0.095, 0.008, 0.12), "rx": 0.044, "ry": 0.048},
                {"pos": (s * 0.095, 0.032, 0.00), "rx": 0.052, "ry": 0.096, "front_scale": 1.25},
            ],
            m_leather, weights={lb: 1.0}, segments=12,
        )

    mesh_obj = part.to_object()
    bones = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.30), None),
        ("Pelvis", (0.0, 0.0, 0.82), (0.0, 0.0, 0.98), "Root"),
        ("Chest", (0.0, 0.0, 0.98), (0.0, 0.0, 1.25), "Pelvis"),
        ("Head", (0.0, 0.0, 1.28), (0.0, 0.0, 1.62), "Chest"),
        ("Cloak", (0.0, -0.10, 1.18), (0.0, -0.24, 0.45), "Chest"),
        ("Arm_L", (-0.16, 0.0, 1.18), (-0.25, 0.04, 0.80), "Chest"),
        ("Arm_R", (0.16, 0.0, 1.18), (0.25, 0.04, 0.80), "Chest"),
        ("Leg_L", (-0.095, 0.0, 0.72), (-0.095, 0.0, 0.02), "Pelvis"),
        ("Leg_R", (0.095, 0.0, 0.72), (0.095, 0.0, 0.02), "Pelvis"),
    ]
    arm = build_armature("NpcVillagerRig", bones)
    bind_mesh_to_armature(mesh_obj, arm)

    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        return {
            "Pelvis": {"loc": (0.0, 0.0, 0.012 * s)},
            "Chest": {"rot": (-0.025 * s, 0.0, 0.025 * c)},
            "Head": {"rot": (0.045 * s, 0.07 * math.sin(a * 0.5), 0.04 * c)},
            "Cloak": {"rot": (0.06 + 0.05 * math.sin(a - 0.5), 0.0, 0.0)},
            "Arm_L": {"rot": (0.05 * s, 0.0, -0.05 - 0.02 * s)},
            "Arm_R": {"rot": (-0.05 * s, 0.0, 0.05 + 0.02 * s)},
        }

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    return export_glb("npc_villager.glb", animated=True)
