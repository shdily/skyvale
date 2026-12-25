"""
Phase 5B AAA Boss Sculptor: boss_tidal_griffin.glb — 「曜冠狮鹫」(ENTROPY-ECHO)
Guardian of the 4th Sanctuary「潮汐圣殿」(tide-echo-ruins, sanctuaries.json).

Quality Benchmark: Skyvale + Three.js SanctuaryGuardians.ts (`griffin()`) & PetPlumage.ts.
Specs:
  - Origin: (0, 0, 0) grounded at Blender Z=0 (Godot Y=0), facing Blender +Y (Godot -Z)
  - Stature: ~2.32m tall at solar crest apex, ~3.75m dense multi-layered crimson-gold wingspan
  - Budget: <= 5,500 tris, 21 skeletal bones (16+ required), embedded hand-painted UV textures
  - Smooth Looped NLA Animations: Idle, Fly, Attack, Roar (verified X-mirror wing symmetry!)

Usage (standalone):
  blender --background --python tools/asset_builders/boss_tidal_griffin.py
"""

import bpy
import math
import os
import sys
from mathutils import Vector

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
_TOOLS_DIR = os.path.dirname(_THIS_DIR)
if _TOOLS_DIR not in sys.path:
    sys.path.insert(0, _TOOLS_DIR)

from asset_builders.mesh_core import (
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
from asset_builders.painterly_textures import (
    make_painterly_gradient_tex,
    make_multistop_gradient_tex,
    make_anime_eye_tex,
    make_feather_tex,
)


def _smooth_blend_x_abs(x_abs, x0, x1, b0, b1):
    if x_abs <= x0:
        return {b0: 1.0}
    if x_abs >= x1:
        return {b1: 1.0}
    t = (x_abs - x0) / max(1e-5, x1 - x0)
    t = t * t * (3.0 - 2.0 * t)
    return {b0: 1.0 - t, b1: t}


def _wing_weight(co, side_sfx):
    """Smooth 3-segment wing skinning across Wing_Upper -> Wing_Mid -> Wing_Tip."""
    ax = abs(co.x)
    u_b = f"Wing_Upper_{side_sfx}"
    m_b = f"Wing_Mid_{side_sfx}"
    t_b = f"Wing_Tip_{side_sfx}"
    if ax < 0.36:
        return _smooth_blend_x_abs(ax, 0.24, 0.36, "Chest", u_b)
    if ax < 0.92:
        return _smooth_blend_x_abs(ax, 0.68, 0.92, u_b, m_b)
    return _smooth_blend_x_abs(ax, 1.24, 1.54, m_b, t_b)


def _add_feather_blade(
    part,
    p0,
    p1,
    p2,
    w_root,
    w_mid,
    thickness,
    face_normal,
    mat,
    weights=None,
    profile_segs=6,
    camber=0.22,
):
    """
    Sculpts a lush, plump, broad stylized teardrop feather blade with explicit face orientation!
    Unlike auto-framed strands (which can twist edge-on), `face_normal` guarantees every feather
    presents its full broad painterly plumage face cleanly from front, 3/4, and back views.
    Uses only 4 rings x 6 segs (~54 tris) for dense, zero-gap AAA layered wings!
    """
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    fn = Vector(face_normal).normalized()

    # Sample 4 smooth quadratic Bezier stations along the feather spine (t = 0.0, 0.35, 0.72, 0.96)
    ts = (0.0, 0.35, 0.72, 0.95)
    widths = (w_root, w_mid, w_mid * 0.76, w_mid * 0.24)
    thicks = (thickness * 0.90, thickness, thickness * 0.72, thickness * 0.30)

    ring_verts = []
    all_verts = []
    for idx, t in enumerate(ts):
        mt = 1.0 - t
        pos = p0 * (mt * mt) + p1 * (2.0 * mt * t) + p2 * (t * t)
        tang = (p1 - p0) * (2.0 * mt) + (p2 - p1) * (2.0 * t)
        if tang.length < 1e-5:
            tang = Vector((1.0, 0.0, 0.0))
        else:
            tang.normalize()
        # Broad width axis strictly perpendicular to feather spine AND face_normal!
        side = tang.cross(fn)
        if side.length < 1e-5:
            side = tang.cross(Vector((0.0, 0.0, 1.0)))
        side.normalize()
        norm = side.cross(tang).normalized()
        if norm.dot(fn) < 0.0:
            norm = -norm
            side = -side

        w = widths[idx]
        th = thicks[idx]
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
    n_rings = len(ring_verts)
    for ri in range(n_rings - 1):
        r0, r1 = ring_verts[ri], ring_verts[ri + 1]
        v0_uv = ts[ri]
        v1_uv = ts[ri + 1]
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

    # Sleek pointed feather tip cap
    tip_v = part.bm.verts.new(p2)
    all_verts.append(tip_v)
    last_r = ring_verts[-1]
    for si in range(profile_segs):
        sn = (si + 1) % profile_segs
        try:
            f = part.bm.faces.new((last_r[si], last_r[sn], tip_v))
            for lp in f.loops:
                lp[part.uv_layer].uv = (0.5, 1.0)
            faces.append(f)
        except ValueError:
            pass

    # Clean root cap
    base_v = part.bm.verts.new(p0)
    all_verts.append(base_v)
    first_r = ring_verts[0]
    for si in range(profile_segs):
        sn = (si + 1) % profile_segs
        try:
            f = part.bm.faces.new((base_v, first_r[sn], first_r[si]))
            for lp in f.loops:
                lp[part.uv_layer].uv = (0.5, 0.0)
            faces.append(f)
        except ValueError:
            pass

    part._register_verts(all_verts, weights)
    part._set_faces_mat(faces, mat, smooth=True)
    return all_verts, faces


def _align_armature_wing_rolls(arm_obj):
    """Explicitly align Left/Right wing bones with world +Z so local rotations are 100% X-mirror symmetric."""
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    for bname in ("Wing_Upper_L", "Wing_Mid_L", "Wing_Tip_L", "Wing_Upper_R", "Wing_Mid_R", "Wing_Tip_R"):
        eb = arm_obj.data.edit_bones.get(bname)
        if eb is not None:
            eb.align_roll(Vector((0.0, 0.0, 1.0)))
    bpy.ops.object.mode_set(mode="OBJECT")


def build_boss_tidal_griffin(out_filename="boss_tidal_griffin.glb"):
    clear_scene()
    ml = MaterialLib()
    part = MeshPart("BossTidalGriffin")

    # -------------------------------------------------------------------------
    # Hand-Painted Gouache Textures (SanctuaryGuardians.ts griffin() + Tidal Gold)
    # -------------------------------------------------------------------------
    tex_lion = make_painterly_gradient_tex(
        "Tex_GrifLion", "#612A24", "#A44C30", "#E38B44",
        brush_strength=0.10, warm_shift=0.04, seed=501,
    )
    tex_ivory = make_painterly_gradient_tex(
        "Tex_GrifIvory", "#E0BA78", "#FFF0C2", "#FFFCF2",
        brush_strength=0.07, warm_shift=0.02, seed=502,
    )
    tex_mane = make_multistop_gradient_tex(
        "Tex_GrifMane", ["#BA5C2C", "#EB983B", "#FFCB66", "#FFF2C4", "#FFFCF2"],
        brush_strength=0.08, seed=503,
    )
    tex_beak = make_multistop_gradient_tex(
        "Tex_GrifBeak", ["#FFE285", "#F2AC42", "#C46328", "#352445"],
        brush_strength=0.05, seed=504,
    )
    tex_wing_prim = make_feather_tex("Tex_GrifWingPrim", "#281C3D", "#473268", "#8A56A6")
    tex_wing_mid = make_feather_tex("Tex_GrifWingMid", "#962420", "#E0582E", "#FFC352")
    tex_wing_cov = make_feather_tex("Tex_GrifWingCov", "#D17428", "#F9BE4C", "#FFF6C8")
    tex_crest = make_multistop_gradient_tex(
        "Tex_GrifCrest", ["#C93822", "#F2852E", "#FFD256", "#FFF8C6"],
        brush_strength=0.07, seed=505,
    )
    tex_eye = make_anime_eye_tex(
        "Tex_GrifEye",
        iris_top_hex="#752006",
        iris_mid_hex="#FF9E2B",
        iris_bot_hex="#FFF494",
        sclera_hex="#FFF8E6",
        lash_hex="#201833",
    )

    m_lion = ml.get("Grif_LionFur", image=tex_lion, roughness=0.58, specular=0.26)
    m_cedar = ml.get("Grif_Cedar", "#7A342E", roughness=0.62, specular=0.24)
    m_ivory = ml.get("Grif_IvoryPlume", image=tex_ivory, roughness=0.50, specular=0.30)
    m_mane = ml.get("Grif_GoldMane", image=tex_mane, roughness=0.44, specular=0.36)
    m_wing_prim = ml.get("Grif_WingPrimary", image=tex_wing_prim, roughness=0.40, specular=0.42)
    m_wing_mid = ml.get("Grif_WingCrimson", image=tex_wing_mid, roughness=0.36, specular=0.45)
    m_wing_cov = ml.get("Grif_WingGold", image=tex_wing_cov, roughness=0.32, specular=0.50)
    m_crest = ml.get("Grif_SunCrest", image=tex_crest, roughness=0.26, specular=0.58)
    m_beak = ml.get("Grif_Beak", image=tex_beak, roughness=0.26, specular=0.60, coat=0.22)
    m_gold = ml.get("Grif_GoldArmor", "#F5BE4B", roughness=0.22, metallic=0.86, specular=0.68)
    m_bronze = ml.get("Grif_Bronze", "#B85E30", roughness=0.34, metallic=0.65, specular=0.52)
    m_basalt = ml.get("Grif_BasaltMask", "#2C1F3E", roughness=0.36, specular=0.42)
    m_sand = ml.get("Grif_SandPaw", "#FFCB67", roughness=0.52, specular=0.28)
    m_eye = ml.get("Grif_Eye", image=tex_eye, roughness=0.08, specular=0.65)
    m_core = ml.get(
        "Grif_SolarCore", "#FFE36E", roughness=0.10, specular=0.85,
        emission_hex="#FFBD38", emission_strength=2.2,
    )
    m_ruby = ml.get(
        "Grif_CrownGem", "#FF783E", roughness=0.12, specular=0.85,
        emission_hex="#FF8C3B", emission_strength=1.9,
    )

    # -------------------------------------------------------------------------
    # 1. Athletic Griffin Torso: Sleek Cedar-Amber Lion Loins -> Proud Feathered Eagle Chest
    # -------------------------------------------------------------------------
    torso_rings = [
        {"pos": (0.0, -0.72, 0.56), "rx": 0.25, "ry": 0.24, "rot": (1.30, 0.0, 0.0)},
        {"pos": (0.0, -0.48, 0.62), "rx": 0.36, "ry": 0.33, "rot": (1.35, 0.0, 0.0)},
        {"pos": (0.0, -0.18, 0.70), "rx": 0.31, "ry": 0.30, "rot": (1.22, 0.0, 0.0)},
        {"pos": (0.0, 0.06, 0.90),  "rx": 0.42, "ry": 0.39, "rot": (0.90, 0.0, 0.0), "front_scale": 1.14},
        {"pos": (0.0, 0.20, 1.16),  "rx": 0.44, "ry": 0.39, "rot": (0.55, 0.0, 0.0), "front_scale": 1.10},
        {"pos": (0.0, 0.24, 1.38),  "rx": 0.28, "ry": 0.27, "rot": (0.24, 0.0, 0.0)},
    ]

    def torso_w(co):
        if co.y < -0.22:
            return smooth_blend_y(co.y, -0.34, -0.16, "Pelvis", "Spine")
        if co.z < 1.02:
            return smooth_blend_z(co.z, 0.80, 1.02, "Spine", "Chest")
        if co.z > 1.30:
            return smooth_blend_z(co.z, 1.30, 1.44, "Chest", "Neck")
        return {"Chest": 1.0}

    part.add_loft(torso_rings, m_lion, weights=torso_w, segments=12)

    # Broad warm-ivory feathered eagle chest & regal neck blending seamlessly into head
    part.add_sphere(
        (0.0, 0.32, 1.14), scale=(0.42, 0.35, 0.38),
        mat=m_ivory, weights={"Chest": 1.0}, u_segs=12, v_rings=8,
    )
    part.add_loft(
        [
            {"pos": (0.0, 0.22, 1.30), "rx": 0.29, "ry": 0.28, "rot": (0.22, 0.0, 0.0)},
            {"pos": (0.0, 0.28, 1.48), "rx": 0.24, "ry": 0.24, "rot": (0.12, 0.0, 0.0)},
            {"pos": (0.0, 0.32, 1.64), "rx": 0.21, "ry": 0.21, "rot": (0.04, 0.0, 0.0)},
        ],
        m_ivory, weights=lambda co: smooth_blend_z(co.z, 1.46, 1.62, "Neck", "Head"), segments=10,
    )

    # Soft Layered Ivory & Amber-Gold Chest/Neck Ruff Plumes (broad sculpted overlapping blades!)
    for idx, ang in enumerate((-1.05, -0.68, -0.34, 0.0, 0.34, 0.68, 1.05)):
        sx, cy = math.sin(ang), math.cos(ang)
        p0 = Vector((sx * 0.24, 0.24 + cy * 0.22, 1.44))
        p1 = Vector((sx * 0.36, 0.28 + cy * 0.34, 1.20))
        p2 = Vector((sx * 0.30, 0.24 + cy * 0.32, 0.96 - (0.04 if idx == 3 else 0.0)))
        fn = Vector((sx * 0.75, cy * 0.95, 0.15))
        _add_feather_blade(
            part, p0, p1, p2,
            w_root=0.078, w_mid=0.095, thickness=0.032,
            face_normal=fn, mat=m_ivory if (idx % 2 == 0) else m_mane,
            weights=lambda co: smooth_blend_z(co.z, 1.28, 1.46, "Chest", "Neck"),
            profile_segs=4, camber=0.22,
        )

    # Sleek Fitted Golden Neck-Base Collar Trim + Sculpted Solar Astrolabe Brooch & Glowing Core Crystal
    part.add_torus((0.0, 0.27, 1.32), 0.28, 0.024, (0.42, 0.0, 0.0), m_gold, weights={"Chest": 1.0}, major_segs=14, minor_segs=4)
    # Recessed sculpted octagonal solar frame + radiant golden crystal heart
    part.add_torus((0.0, 0.62, 1.08), 0.132, 0.024, (math.pi * 0.5 - 0.18, 0.0, 0.0), m_gold, weights={"Chest": 1.0}, major_segs=12, minor_segs=4)
    part.add_crystal((0.0, 0.62, 1.08), (0.0, 0.25, 0.96), 0.155, 0.082, m_core, weights={"Chest": 1.0}, sides=6)
    part.add_crystal((0.0, 0.62, 1.08), (0.0, 0.25, -0.96), 0.175, 0.082, m_core, weights={"Chest": 1.0}, sides=6)

    # -------------------------------------------------------------------------
    # 2. Noble Sculpted Eagle Head, Proud Hooked Beak, Fierce Amber Eyes & Sun-Diadem Crest!
    # -------------------------------------------------------------------------
    hc = Vector((0.0, 0.38, 1.73))

    def eagle_head_deform(p, n):
        x, y, z = p.x, p.y, p.z
        if n.y > 0.20:
            x *= 1.0 - 0.16 * n.y
        if n.z > 0.30 and n.y > 0.0:
            z += 0.025 * n.z
        return Vector((x, y, z))

    part.add_sphere(
        hc, scale=(0.275, 0.285, 0.250), mat=m_ivory,
        weights={"Head": 1.0}, u_segs=14, v_rings=9, deform_fn=eagle_head_deform,
    )

    # Proud Curved Hooked Eagle Beak (sleek arched golden maxilla curving down to sharp dark hook!)
    beak_upper = [
        hc + Vector((0.0, 0.16, 0.065)),
        hc + Vector((0.0, 0.35, 0.060)),
        hc + Vector((0.0, 0.49, 0.005)),
        hc + Vector((0.0, 0.54, -0.115)),
    ]
    part.add_curved_strand(
        beak_upper, [0.120, 0.088, 0.052, 0.010], [0.092, 0.078, 0.048, 0.009],
        m_beak, weights={"Head": 1.0}, camber=0.28, profile_segs=5,
    )
    # Articulated Lower Mandible (opens wide in Roar & Attack!)
    beak_lower = [
        hc + Vector((0.0, 0.18, -0.062)),
        hc + Vector((0.0, 0.34, -0.082)),
        hc + Vector((0.0, 0.44, -0.074)),
    ]
    part.add_curved_strand(
        beak_lower, [0.084, 0.058, 0.014], [0.046, 0.034, 0.010],
        m_bronze, weights={"Jaw": 1.0}, camber=-0.10, profile_segs=4,
    )

    for s in (-1, 1):
        # Sleek tucked basalt falcon eye-stripe (subtle dark eyeliner wing, zero bulging sides!)
        part.add_sphere(
            hc + Vector((s * 0.146, 0.172, 0.032)), scale=(0.074, 0.056, 0.068),
            rot=(0.0, 0.0, -s * 0.58), mat=m_basalt, weights={"Head": 1.0}, u_segs=6, v_rings=5,
        )
        # Fierce Luminous Painted Amber Raptor Eyes (bold, expressive, clearly proud of skull!)
        part.add_painted_anime_eye(
            hc + Vector((s * 0.142, 0.236, 0.034)), side=s, scale=0.078,
            eye_mat=m_eye, brow_mat=m_gold, weights={"Head": 1.0},
            yaw_deg=26.0, pitch_deg=-3.0, angry=0.42, aspect_h=1.06,
        )
        # Sleek Swept Golden Brow Crest framing the eyes into noble ear-plumes
        _add_feather_blade(
            part,
            hc + Vector((s * 0.09, 0.23, 0.11)),
            hc + Vector((s * 0.24, 0.09, 0.19)),
            hc + Vector((s * 0.36, -0.14, 0.26)),
            w_root=0.032, w_mid=0.048, thickness=0.020,
            face_normal=Vector((s * 0.45, 0.35, 0.82)),
            mat=m_gold, weights={"Head": 1.0}, profile_segs=4, camber=0.18,
        )
        # Soft Swept-Back Layered Cheek/Mane Feathers hugging the face (ZERO spiky horizontal whiskers!)
        for ci in range(2):
            z0 = 0.02 - ci * 0.09
            _add_feather_blade(
                part,
                hc + Vector((s * 0.20, 0.08, z0)),
                hc + Vector((s * (0.31 + ci * 0.02), -0.08, z0 - 0.03)),
                hc + Vector((s * (0.28 + ci * 0.02), -0.26, z0 - 0.08)),
                w_root=0.056, w_mid=0.074, thickness=0.024,
                face_normal=Vector((s * 0.92, 0.28, 0.22)),
                mat=m_ivory if ci == 0 else m_mane,
                weights={"Head": 1.0}, profile_segs=4, camber=0.20,
            )

    # Radiant Royal 3-Bladed Golden Sun-Diadem Crest + Forehead Crown Jewel
    part.add_torus(hc + Vector((0.0, 0.05, 0.16)), 0.21, 0.024, (0.28, 0.0, 0.0), m_gold, weights={"Head": 1.0}, major_segs=12, minor_segs=4)
    part.add_crystal(hc + Vector((0.0, 0.25, 0.15)), (0.0, 0.30, 0.95), 0.18, 0.054, m_ruby, weights={"Head": 0.5, "Crest": 0.5}, sides=4)
    part.add_crystal(hc + Vector((0.0, 0.25, 0.15)), (0.0, 0.30, -0.95), 0.06, 0.054, m_gold, weights={"Head": 0.5, "Crest": 0.5}, sides=4)

    # 3 Bold Architectural Solar Diadem Blades (central crimson-gold sun-flame + twin flanking gold sun-blades!)
    for side_f, height, width, cmat in (
        (0.0,  0.52, 0.105, m_crest),
        (-1.0, 0.40, 0.088, m_gold),
        (1.0,  0.40, 0.088, m_gold),
    ):
        sx = side_f * 0.13
        p0 = hc + Vector((sx * 0.60, 0.09 - abs(side_f) * 0.03, 0.17))
        p1 = hc + Vector((sx * 1.40, -0.05 - abs(side_f) * 0.04, 0.17 + height * 0.55))
        p2 = hc + Vector((sx * 1.72, -0.22 - abs(side_f) * 0.05, 0.17 + height))
        _add_feather_blade(
            part, p0, p1, p2,
            w_root=width * 0.72, w_mid=width, thickness=0.028,
            face_normal=Vector((sx * 0.4, 0.92, 0.28)),
            mat=cmat, weights=lambda co: smooth_blend_z(co.z, 1.88, 2.06, "Head", "Crest"),
            profile_segs=4, camber=0.22,
        )

    # -------------------------------------------------------------------------
    # 3. MONUMENTAL LUSH 3-TIER LAYERED CRIMSON-GOLD & BASALT FEATHERED WINGS!
    #    Dense overlapping sculpted airfoil feather blades — ZERO gaps, ~3.75m heroic span!
    # -------------------------------------------------------------------------
    for s, sfx in ((-1, "L"), (1, "R")):
        w_fn = lambda co, sfx_l=sfx: _wing_weight(co, sfx_l)

        # Sculpted Cedar & Gold Wing Shoulder Pauldron Armor + Glowing Wing Shard
        part.add_sphere(
            (s * 0.42, 0.10, 1.28), scale=(0.24, 0.27, 0.21),
            rot=(0.15, -s * 0.35, 0.0), mat=m_cedar, weights={f"Wing_Upper_{sfx}": 1.0}, u_segs=8, v_rings=6,
        )
        part.add_sphere(
            (s * 0.52, 0.16, 1.36), scale=(0.21, 0.21, 0.13),
            rot=(0.10, -s * 0.45, -s * 0.15), mat=m_gold, weights={f"Wing_Upper_{sfx}": 1.0}, u_segs=8, v_rings=5,
        )
        part.add_crystal(
            (s * 0.55, 0.25, 1.39), (s * 0.45, 0.65, 0.60), 0.16, 0.052,
            m_core, weights={f"Wing_Upper_{sfx}": 1.0}, sides=4,
        )

        # Sturdy Arched Golden-Bronze Leading Wing Arm nested smoothly into upper coverts
        arm_pts = [
            Vector((s * 0.36, 0.10, 1.26)),
            Vector((s * 0.80, 0.04, 1.54)),
            Vector((s * 1.26, -0.06, 1.66)),
            Vector((s * 1.60, -0.16, 1.64)),
        ]
        part.add_curved_strand(
            arm_pts, [0.105, 0.088, 0.056, 0.016], [0.062, 0.048, 0.032, 0.010],
            m_gold, weights=w_fn, camber=0.18, profile_segs=4,
        )

        def sample_arm(u_t):
            x = s * (0.38 + u_t * 1.24)
            y = 0.09 - (u_t ** 1.30) * 0.24
            z = 1.28 + math.sin(u_t * math.pi * 0.72) * 0.39 + u_t * 0.05
            return Vector((x, y, z))

        # Face normal pointing forward-up so EVERY feather shows its full lush width from Front, 3/4, AND Back!
        wing_face_n = Vector((s * 0.08, 0.90, 0.42))

        # TIER 1 (Deep Back Primaries — 7 WIDE overlapping twilight-basalt flight feathers!)
        for fi in range(7):
            u = fi / 6.0
            root = sample_arm(0.08 + u * 0.88) + Vector((0.0, -0.07, -0.03))
            flen = 0.78 + math.sin(u * math.pi * 0.85) * 0.34 + u * 0.16
            out_x = s * (0.04 + (u ** 1.15) * 0.70) * flen
            back_y = -(0.36 - u * 0.12) * flen
            drop_z = (-0.84 + (u ** 1.10) * 1.14) * flen
            tip = root + Vector((out_x, back_y, drop_z))
            mid = root.lerp(tip, 0.50) + Vector((s * 0.04, -0.04, 0.05))
            _add_feather_blade(
                part, root, mid, tip,
                w_root=0.155, w_mid=0.205, thickness=0.034,
                face_normal=wing_face_n, mat=m_wing_prim, weights=w_fn,
                profile_segs=4, camber=0.22,
            )

        # TIER 2 (Middle Crimson-Vermilion-Gold Feathers — 6 WIDE overlapping vivid plumes!)
        for fi in range(6):
            u = fi / 5.0
            root = sample_arm(0.06 + u * 0.80) + Vector((0.0, -0.01, 0.0))
            flen = 0.60 + math.sin(u * math.pi * 0.85) * 0.24 + u * 0.12
            out_x = s * (0.04 + (u ** 1.12) * 0.62) * flen
            back_y = -(0.30 - u * 0.10) * flen
            drop_z = (-0.76 + (u ** 1.08) * 1.00) * flen
            tip = root + Vector((out_x, back_y, drop_z))
            mid = root.lerp(tip, 0.50) + Vector((s * 0.03, 0.02, 0.05))
            _add_feather_blade(
                part, root, mid, tip,
                w_root=0.150, w_mid=0.195, thickness=0.032,
                face_normal=wing_face_n, mat=m_wing_mid, weights=w_fn,
                profile_segs=4, camber=0.24,
            )

        # TIER 3 (Upper Sun-Gold Coverts — 5 plump gleaming golden-sand upper coverts!)
        for fi in range(5):
            u = fi / 4.0
            root = sample_arm(0.04 + u * 0.68) + Vector((0.0, 0.04, 0.02))
            flen = 0.40 + u * 0.18
            out_x = s * (0.05 + u * 0.52) * flen
            back_y = -(0.26 - u * 0.08) * flen
            drop_z = (-0.64 + u * 0.78) * flen
            tip = root + Vector((out_x, back_y, drop_z))
            mid = root.lerp(tip, 0.50) + Vector((s * 0.02, 0.04, 0.04))
            _add_feather_blade(
                part, root, mid, tip,
                w_root=0.135, w_mid=0.172, thickness=0.028,
                face_normal=wing_face_n, mat=m_wing_cov, weights=w_fn,
                profile_segs=4, camber=0.22,
            )

    # -------------------------------------------------------------------------
    # 4. Athletic Bronze-Taloned Forelimbs & Muscular Cedar Lion Haunches (Grounded Z=0!)
    # -------------------------------------------------------------------------
    for s, sfx in ((-1, "L"), (1, "R")):
        fl_b = f"Leg_F{sfx}"
        bl_b = f"Leg_B{sfx}"

        # Feathered upper shoulder smoothly tapering into athletic angled raptor forearm
        part.add_sphere((s * 0.30, 0.24, 0.88), scale=(0.165, 0.185, 0.185), mat=m_ivory, weights={"Chest": 0.65, fl_b: 0.35}, u_segs=8, v_rings=6)
        part.add_loft(
            [
                {"pos": (s * 0.29, 0.24, 0.86), "rx": 0.145, "ry": 0.155, "rot": (0.28, 0.0, 0.0)},
                {"pos": (s * 0.30, 0.32, 0.54), "rx": 0.112, "ry": 0.118, "rot": (-0.12, 0.0, 0.0)},
                {"pos": (s * 0.31, 0.40, 0.23), "rx": 0.088, "ry": 0.095, "rot": (0.14, 0.0, 0.0)},
                {"pos": (s * 0.31, 0.44, 0.05), "rx": 0.100, "ry": 0.120},
            ],
            m_bronze, weights=lambda co, bn=fl_b: smooth_blend_z(co.z, 0.66, 0.86, bn, "Chest"),
            segments=10,
        )
        # Ornate Golden Ankle Bracer Cuff + Grounded Sand Paw + 3 Curved Basalt Raptor Talons (Z=0.0!)
        part.add_torus((s * 0.31, 0.40, 0.23), 0.100, 0.025, (0.12, 0.0, 0.0), m_gold, weights={fl_b: 1.0}, major_segs=10, minor_segs=4)
        part.add_sphere((s * 0.31, 0.47, 0.066), scale=(0.132, 0.158, 0.066), mat=m_sand, weights={fl_b: 1.0}, u_segs=8, v_rings=6)
        for ti in (-1, 0, 1):
            tx = s * 0.31 + ti * 0.076
            ang_x = ti * 0.030
            part.add_sphere((tx, 0.58, 0.050), scale=(0.042, 0.078, 0.050), mat=m_sand, weights={fl_b: 1.0}, u_segs=6, v_rings=4)
            part.add_curved_strand(
                [Vector((tx, 0.63, 0.062)), Vector((tx + ang_x, 0.72, 0.046)), Vector((tx + ang_x * 1.3, 0.76, 0.008))],
                [0.024, 0.018, 0.005], [0.030, 0.020, 0.005], m_basalt, weights={fl_b: 1.0}, camber=0.1, profile_segs=4,
            )

        # Sculpted Muscular Lion Hind Haunch + Hock + Grounded Paw (Z=0.0!)
        part.add_sphere((s * 0.34, -0.48, 0.58), scale=(0.20, 0.28, 0.26), rot=(-0.22, 0.0, 0.0), mat=m_lion, weights={"Pelvis": 0.6, bl_b: 0.4}, u_segs=10, v_rings=6)
        part.add_loft(
            [
                {"pos": (s * 0.36, -0.54, 0.50), "rx": 0.140, "ry": 0.160, "rot": (-0.34, 0.0, 0.0)},
                {"pos": (s * 0.37, -0.64, 0.26), "rx": 0.098, "ry": 0.112, "rot": (0.30, 0.0, 0.0)},
                {"pos": (s * 0.37, -0.47, 0.06), "rx": 0.105, "ry": 0.130},
            ],
            m_cedar, weights=lambda co, bn=bl_b: smooth_blend_z(co.z, 0.40, 0.58, bn, "Pelvis"),
            segments=10,
        )
        part.add_torus((s * 0.37, -0.53, 0.17), 0.094, 0.022, (0.24, 0.0, 0.0), m_gold, weights={bl_b: 1.0}, major_segs=10, minor_segs=4)
        part.add_sphere((s * 0.37, -0.39, 0.066), scale=(0.125, 0.158, 0.066), mat=m_sand, weights={bl_b: 1.0}, u_segs=8, v_rings=6)
        for ti in (-1, 0, 1):
            tx = s * 0.37 + ti * 0.064
            part.add_curved_strand(
                [Vector((tx, -0.27, 0.054)), Vector((tx, -0.18, 0.012))],
                [0.020, 0.005], [0.024, 0.005], m_basalt, weights={bl_b: 1.0}, camber=0.08, profile_segs=4,
            )

    # -------------------------------------------------------------------------
    # 5. Sweeping S-Curved Tufted Lion Tail (3 articulated bones + lush teardrop solar flame tuft!)
    # -------------------------------------------------------------------------
    tail_rings = [
        {"pos": (0.0, -0.70, 0.56), "rx": 0.084, "ry": 0.080, "rot": (1.45, 0.0, 0.0)},
        {"pos": (0.0, -0.96, 0.50), "rx": 0.062, "ry": 0.060, "rot": (1.48, 0.0, 0.0)},
        {"pos": (0.0, -1.24, 0.58), "rx": 0.052, "ry": 0.052, "rot": (1.10, 0.0, 0.0)},
        {"pos": (0.0, -1.46, 0.78), "rx": 0.048, "ry": 0.048, "rot": (0.68, 0.0, 0.0)},
        {"pos": (0.0, -1.60, 1.02), "rx": 0.052, "ry": 0.052, "rot": (0.38, 0.0, 0.0)},
    ]

    def tail_w(co):
        if co.y > -0.98:
            return smooth_blend_y(co.y, -0.98, -0.70, "Tail_1", "Pelvis")
        if co.y > -1.36:
            return smooth_blend_y(co.y, -1.36, -1.06, "Tail_2", "Tail_1")
        return smooth_blend_y(co.y, -1.56, -1.34, "Tail_3", "Tail_2")

    part.add_loft(tail_rings, m_lion, weights=tail_w, segments=8)
    part.add_torus((0.0, -1.58, 1.00), 0.062, 0.018, (0.42, 0.0, 0.0), m_gold, weights={"Tail_3": 1.0}, major_segs=10, minor_segs=4)
    # Lush sweeping flame-gold & crimson teardrop lion tail tuft
    for ti, (ox, oy, oz, cmat) in enumerate((
        (0.0,  -0.30, 0.36, m_crest),
        (-0.10, -0.22, 0.30, m_wing_mid),
        (0.10, -0.22, 0.30, m_wing_mid),
        (0.0,  -0.10, 0.32, m_mane),
    )):
        _add_feather_blade(
            part,
            Vector((0.0, -1.58, 1.00)),
            Vector((ox * 0.75, -1.64 + oy * 0.55, 1.02 + oz * 0.58)),
            Vector((ox * 1.15, -1.62 + oy, 1.04 + oz)),
            w_root=0.065, w_mid=0.095, thickness=0.042,
            face_normal=Vector((ox * 2.0, -0.6, 0.8)),
            mat=cmat, weights={"Tail_3": 1.0}, profile_segs=4, camber=0.22,
        )

    mesh_obj = part.to_object()

    # -------------------------------------------------------------------------
    # 6. 21-Bone Hierarchical Skeletal Rig (Explicitly Roll-Aligned for Perfect L/R Symmetry!)
    # -------------------------------------------------------------------------
    bones = [
        ("Root",         (0.0, 0.0, 0.0),      (0.0, 0.0, 0.30),      None),
        ("Pelvis",       (0.0, -0.36, 0.62),   (0.0, -0.10, 0.76),    "Root"),
        ("Spine",        (0.0, -0.10, 0.76),   (0.0, 0.14, 1.04),     "Pelvis"),
        ("Chest",        (0.0, 0.14, 1.04),    (0.0, 0.24, 1.38),     "Spine"),
        ("Neck",         (0.0, 0.24, 1.38),    (0.0, 0.34, 1.60),     "Chest"),
        ("Head",         (0.0, 0.34, 1.60),    (0.0, 0.56, 1.82),     "Neck"),
        ("Jaw",          (0.0, 0.58, 1.66),    (0.0, 0.85, 1.62),     "Head"),
        ("Crest",        (0.0, 0.42, 1.90),    (0.0, 0.20, 2.32),     "Head"),
        ("Wing_Upper_L", (-0.36, 0.12, 1.26),  (-0.80, 0.08, 1.54),   "Chest"),
        ("Wing_Mid_L",   (-0.80, 0.08, 1.54),  (-1.26, -0.02, 1.68),  "Wing_Upper_L"),
        ("Wing_Tip_L",   (-1.26, -0.02, 1.68), (-1.68, -0.14, 1.66),  "Wing_Mid_L"),
        ("Wing_Upper_R", (0.36, 0.12, 1.26),   (0.80, 0.08, 1.54),    "Chest"),
        ("Wing_Mid_R",   (0.80, 0.08, 1.54),   (1.26, -0.02, 1.68),   "Wing_Upper_R"),
        ("Wing_Tip_R",   (1.26, -0.02, 1.68),  (1.68, -0.14, 1.66),   "Wing_Mid_R"),
        ("Leg_FL",       (-0.30, 0.26, 0.86),  (-0.31, 0.46, 0.05),   "Chest"),
        ("Leg_FR",       (0.30, 0.26, 0.86),   (0.31, 0.46, 0.05),    "Chest"),
        ("Leg_BL",       (-0.35, -0.48, 0.58), (-0.37, -0.42, 0.05),  "Pelvis"),
        ("Leg_BR",       (0.35, -0.48, 0.58),  (0.37, -0.42, 0.05),   "Pelvis"),
        ("Tail_1",       (0.0, -0.70, 0.56),   (0.0, -1.24, 0.58),    "Pelvis"),
        ("Tail_2",       (0.0, -1.24, 0.58),   (0.0, -1.48, 0.80),    "Tail_1"),
        ("Tail_3",       (0.0, -1.48, 0.80),   (0.0, -1.72, 1.24),    "Tail_2"),
    ]
    arm = build_armature("BossTidalGriffinRig", bones)
    _align_armature_wing_rolls(arm)
    bind_mesh_to_armature(mesh_obj, arm)

    # Helper for guaranteed X-mirror symmetric wing rotations:
    # With align_roll(+Z):
    #   Wing_L: local_Y ≈ -X, local_Z ≈ +Z, local_X ≈ +Y (forward) -> +flap_up raises L, +sweep_fwd swings L forward!
    #   Wing_R: local_Y ≈ +X, local_Z ≈ +Z, local_X ≈ -Y (back)    -> +flap_up raises R, -sweep_fwd swings R forward!
    def wing_pair(flap_up, twist, sweep_fwd):
        return (flap_up, twist, sweep_fwd), (flap_up, -twist, -sweep_fwd)

    # -------------------------------------------------------------------------
    # 7. Smooth Looped NLA Animations: Idle, Fly, Attack, Roar
    # -------------------------------------------------------------------------
    def pose_idle(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        s_lag = math.sin(a - 0.65)
        wu_l, wu_r = wing_pair(0.07 * s, 0.0, -0.14 - 0.04 * c)
        wm_l, wm_r = wing_pair(0.09 * s_lag, 0.0, -0.06)
        wt_l, wt_r = wing_pair(0.11 * s_lag, 0.0, -0.05)
        return {
            "Pelvis":       {"loc": (0.0, 0.0, 0.020 * s)},
            "Spine":        {"rot": (0.032 * s, 0.0, 0.0)},
            "Chest":        {"rot": (-0.040 * s, 0.0, 0.022 * c)},
            "Neck":         {"rot": (0.035 * c, 0.0, 0.035 * s)},
            "Head":         {"rot": (0.045 * s, 0.045 * c, 0.055 * s)},
            "Jaw":          {"rot": (0.04 + 0.04 * max(0.0, s), 0.0, 0.0)},
            "Crest":        {"rot": (-0.05 * c, 0.0, 0.0)},
            "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
            "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
            "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
            "Leg_FL":       {"rot": (0.02 * s, 0.0, 0.0)},
            "Leg_FR":       {"rot": (0.02 * s, 0.0, 0.0)},
            "Tail_1":       {"rot": (0.06 * s, 0.0, 0.16 * c)},
            "Tail_2":       {"rot": (0.08 * c, 0.0, 0.20 * s_lag)},
            "Tail_3":       {"rot": (0.10 * s_lag, 0.0, 0.24 * math.cos(a - 1.1))},
        }

    def pose_fly(t):
        a = t * 2.0 * math.pi
        s, c = math.sin(a), math.cos(a)
        s1 = math.sin(a - 0.55)
        s2 = math.sin(a - 1.10)
        wu_l, wu_r = wing_pair(0.56 * s, 0.10 * c, 0.14 * c)
        wm_l, wm_r = wing_pair(0.42 * s1, 0.0, 0.10 * s1)
        wt_l, wt_r = wing_pair(0.32 * s2, 0.0, 0.08 * s2)
        return {
            "Pelvis":       {"loc": (0.0, 0.0, 0.44 + 0.14 * c), "rot": (-0.16 + 0.06 * s, 0.0, 0.0)},
            "Spine":        {"rot": (0.06 * s, 0.0, 0.0)},
            "Chest":        {"rot": (0.08 + 0.05 * s, 0.0, 0.0)},
            "Neck":         {"rot": (0.14 - 0.05 * s, 0.0, 0.0)},
            "Head":         {"rot": (0.12 - 0.04 * c, 0.0, 0.0)},
            "Crest":        {"rot": (-0.10 + 0.06 * s, 0.0, 0.0)},
            "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
            "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
            "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
            "Leg_FL":       {"rot": (-0.42 + 0.08 * c, 0.0, 0.0)},
            "Leg_FR":       {"rot": (-0.42 + 0.08 * c, 0.0, 0.0)},
            "Leg_BL":       {"rot": (-0.62 + 0.08 * s, 0.0, 0.0)},
            "Leg_BR":       {"rot": (-0.62 + 0.08 * s, 0.0, 0.0)},
            "Tail_1":       {"rot": (-0.28 + 0.12 * s, 0.0, 0.0)},
            "Tail_2":       {"rot": (-0.18 + 0.14 * s1, 0.0, 0.0)},
            "Tail_3":       {"rot": (-0.10 + 0.16 * s2, 0.0, 0.0)},
        }

    def pose_attack(t):
        if t < 0.34:
            k = math.sin((t / 0.34) * math.pi * 0.5)
            wu_l, wu_r = wing_pair(0.46 * k, 0.0, -0.36 * k)
            wm_l, wm_r = wing_pair(0.22 * k, 0.0, -0.18 * k)
            wt_l, wt_r = wing_pair(0.16 * k, 0.0, -0.12 * k)
            return {
                "Pelvis":       {"loc": (0.0, -0.18 * k, 0.18 * k), "rot": (0.20 * k, 0.0, 0.0)},
                "Chest":        {"rot": (0.16 * k, 0.0, 0.0)},
                "Neck":         {"rot": (0.14 * k, 0.0, 0.0)},
                "Head":         {"rot": (-0.10 * k, 0.0, 0.0)},
                "Jaw":          {"rot": (0.38 * k, 0.0, 0.0)},
                "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
                "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
                "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
                "Leg_FL":       {"rot": (0.56 * k, 0.0, 0.0)},
                "Leg_FR":       {"rot": (0.56 * k, 0.0, 0.0)},
                "Tail_1":       {"rot": (0.28 * k, 0.0, 0.0)},
            }
        elif t < 0.64:
            u = (t - 0.34) / 0.30
            e = u * u * (3.0 - 2.0 * u)
            wu_l, wu_r = wing_pair(0.46 * (1 - e) - 0.36 * e, 0.0, -0.36 * (1 - e) + 0.48 * e)
            wm_l, wm_r = wing_pair(0.22 * (1 - e) - 0.24 * e, 0.0, -0.18 * (1 - e) + 0.24 * e)
            wt_l, wt_r = wing_pair(0.16 * (1 - e) - 0.16 * e, 0.0, -0.12 * (1 - e) + 0.18 * e)
            return {
                "Pelvis":       {"loc": (0.0, -0.18 * (1 - e) + 0.42 * e, 0.18 * (1 - e) + 0.06 * e), "rot": (0.20 * (1 - e) - 0.26 * e, 0.0, 0.0)},
                "Chest":        {"rot": (0.16 * (1 - e) - 0.22 * e, 0.0, 0.0)},
                "Neck":         {"rot": (0.14 * (1 - e) - 0.16 * e, 0.0, 0.0)},
                "Head":         {"rot": (-0.10 * (1 - e) + 0.24 * e, 0.0, 0.0)},
                "Jaw":          {"rot": (0.38 * (1 - e) + 0.50 * e, 0.0, 0.0)},
                "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
                "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
                "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
                "Leg_FL":       {"rot": (0.56 * (1 - e) + 0.82 * e, 0.0, 0.0)},
                "Leg_FR":       {"rot": (0.56 * (1 - e) + 0.82 * e, 0.0, 0.0)},
                "Tail_1":       {"rot": (0.28 * (1 - e) - 0.34 * e, 0.0, 0.0)},
            }
        k = math.cos(((t - 0.64) / 0.36) * math.pi * 0.5)
        wu_l, wu_r = wing_pair(-0.36 * k, 0.0, 0.48 * k)
        wm_l, wm_r = wing_pair(-0.24 * k, 0.0, 0.24 * k)
        wt_l, wt_r = wing_pair(-0.16 * k, 0.0, 0.18 * k)
        return {
            "Pelvis":       {"loc": (0.0, 0.42 * k, 0.06 * k), "rot": (-0.26 * k, 0.0, 0.0)},
            "Chest":        {"rot": (-0.22 * k, 0.0, 0.0)},
            "Neck":         {"rot": (-0.16 * k, 0.0, 0.0)},
            "Head":         {"rot": (0.24 * k, 0.0, 0.0)},
            "Jaw":          {"rot": (0.50 * k, 0.0, 0.0)},
            "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
            "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
            "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
            "Leg_FL":       {"rot": (0.82 * k, 0.0, 0.0)},
            "Leg_FR":       {"rot": (0.82 * k, 0.0, 0.0)},
            "Tail_1":       {"rot": (-0.34 * k, 0.0, 0.0)},
        }

    def pose_roar(t):
        if t < 0.24:
            k = math.sin((t / 0.24) * math.pi * 0.5)
            wu_l, wu_r = wing_pair(-0.22 * k, 0.0, 0.18 * k)
            return {
                "Pelvis":       {"loc": (0.0, -0.06 * k, -0.08 * k), "rot": (-0.10 * k, 0.0, 0.0)},
                "Chest":        {"rot": (-0.12 * k, 0.0, 0.0)},
                "Head":         {"rot": (-0.14 * k, 0.0, 0.0)},
                "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
            }
        elif t < 0.72:
            u = (t - 0.24) / 0.48
            env = math.sin(u * math.pi) ** 0.65
            vib = math.sin(u * math.pi * 6.0) * 0.045 * env
            wu_l, wu_r = wing_pair(0.42 * env + vib, 0.0, -0.26 * env)
            wm_l, wm_r = wing_pair(0.18 * env, 0.0, -0.14 * env)
            wt_l, wt_r = wing_pair(0.12 * env, 0.0, -0.10 * env)
            return {
                "Pelvis":       {"loc": (0.0, -0.06 * (1 - env), 0.14 * env - 0.08 * (1 - env)), "rot": (0.24 * env, 0.0, 0.0)},
                "Spine":        {"rot": (0.12 * env, 0.0, 0.0)},
                "Chest":        {"rot": (0.20 * env + vib, 0.0, 0.0)},
                "Neck":         {"rot": (0.22 * env, 0.0, 0.0)},
                "Head":         {"rot": (0.24 * env + vib, 0.0, 0.06 * math.sin(u * math.pi * 2.0) * env)},
                "Jaw":          {"rot": (0.64 * env + abs(vib), 0.0, 0.0)},
                "Crest":        {"rot": (-0.16 * env, 0.0, 0.0)},
                "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
                "Wing_Mid_L":   {"rot": wm_l}, "Wing_Mid_R":   {"rot": wm_r},
                "Wing_Tip_L":   {"rot": wt_l}, "Wing_Tip_R":   {"rot": wt_r},
                "Leg_FL":       {"rot": (0.34 * env, 0.0, 0.0)},
                "Leg_FR":       {"rot": (0.34 * env, 0.0, 0.0)},
                "Tail_1":       {"rot": (0.22 * env, 0.0, 0.22 * math.sin(u * math.pi * 3.0) * env)},
                "Tail_2":       {"rot": (0.18 * env, 0.0, -0.22 * math.sin(u * math.pi * 3.0) * env)},
                "Tail_3":       {"rot": (0.20 * env, 0.0, 0.28 * math.sin(u * math.pi * 3.0) * env)},
            }
        k = math.cos(((t - 0.72) / 0.28) * math.pi * 0.5)
        wu_l, wu_r = wing_pair(0.08 * k, 0.0, -0.06 * k)
        return {
            "Chest":        {"rot": (0.04 * k, 0.0, 0.0)},
            "Jaw":          {"rot": (0.08 * k, 0.0, 0.0)},
            "Wing_Upper_L": {"rot": wu_l}, "Wing_Upper_R": {"rot": wu_r},
        }

    create_nla_action(arm, "Idle", 49, pose_idle, step=4)
    create_nla_action(arm, "Fly", 29, pose_fly, step=3)
    create_nla_action(arm, "Attack", 33, pose_attack, step=2)
    create_nla_action(arm, "Roar", 41, pose_roar, step=2)
    return export_glb(out_filename, animated=True)


if __name__ == "__main__":
    info = build_boss_tidal_griffin()
    print(
        f"[OK] {info['file']} | {info['tris']} tris | {info['mats']} mats | "
        f"{info['textures']} tex | {info['bones']} bones | {info['size_kb']} KB | "
        f"anims={info['animations']}"
    )
