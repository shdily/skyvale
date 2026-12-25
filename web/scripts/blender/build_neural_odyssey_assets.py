"""
NEURAL ODYSSEY 3D — Official Blender 5.0.1 (bpy + bmesh + NumPy + Pillow)
Photorealistic Dark Sci-Fi Fantasy PBR Asset Factory.

Eliminates ALL flat clay / cartoon / low-poly aesthetics by:
1. Synthesizing 6 seamless 512x512 multi-channel PBR texture families
   (BaseColor sRGB + 3x3 Sobel Tangent-Space NormalMap + Calibrated RoughnessMap)
   using NumPy & Pillow, packing them directly into Blender images & .glb exports!
2. Generating distortion-free box-projected UVs in bmesh on EVERY mesh so every
   surface carries crisp weathered paneling, carved stone masonry, gnarled bark,
   stratified cliff rock, scorched volcanic basalt, or dappled alpine needles.
3. Applying dihedral-angle sharp edge splitting (36°) + bevels so flat armor
   stays razor crisp while organic limbs and barrels stay smooth (zero balloon shading!).
4. Sculpting & exporting ALL 9 realistic hero & instanced .glb assets into
   `public/models/` plus saving an editable `scripts/blender/neural_odyssey_assets.blend`.

Run headless:
    python scripts/blender/build_neural_odyssey_assets.py
    python scripts/blender/package_world_surfaces.py
"""

import math
import os
import tempfile
import bpy
import bmesh
import numpy as np
from PIL import Image
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models")
TEX_CACHE_DIR = os.path.join(tempfile.gettempdir(), "neural_odyssey_pbr_tex_v2")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_CACHE_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. NumPy + Pillow Seamless Procedural PBR Texture Synthesizer
#    (BaseColor sRGB + Sobel Tangent-Space Normal + Roughness Linear)
# ---------------------------------------------------------------------------

def _tile_noise(size, freq, seed):
    """Fast seamless toroidal bilinear value noise in [0, 1]."""
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    coords = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    ix = np.floor(coords).astype(np.int32)
    fx = coords - ix
    ux = fx * fx * (3.0 - 2.0 * fx)
    ix1 = (ix + 1) % freq

    # Vectorized 2D interpolation
    ix_g, iy_g = np.meshgrid(ix, ix, indexing="xy")
    ix1_g, iy1_g = np.meshgrid(ix1, ix1, indexing="xy")
    ux_g, uy_g = np.meshgrid(ux, ux, indexing="xy")

    a = grid[iy_g, ix_g]
    b = grid[iy_g, ix1_g]
    c = grid[iy1_g, ix_g]
    d = grid[iy1_g, ix1_g]
    return (a + (b - a) * ux_g) + ((c - a) + (a - b - c + d) * ux_g) * uy_g


def _tile_fbm(size, base_freq=8, octaves=4, seed=42):
    out = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    freq = base_freq
    for i in range(octaves):
        out += amp * _tile_noise(size, min(freq, size // 2), seed + i * 97)
        norm += amp
        amp *= 0.5
        freq *= 2
    return out / max(norm, 1e-6)


def _height_to_normal_rgb(h, strength=2.8):
    """Seamless toroidal 3x3 Sobel heightfield -> OpenGL tangent-space normal RGB uint8."""
    tl = np.roll(np.roll(h, 1, axis=0), 1, axis=1)
    t  = np.roll(h, 1, axis=0)
    tr = np.roll(np.roll(h, 1, axis=0), -1, axis=1)
    l  = np.roll(h, 1, axis=1)
    r  = np.roll(h, -1, axis=1)
    bl = np.roll(np.roll(h, -1, axis=0), 1, axis=1)
    b  = np.roll(h, -1, axis=0)
    br = np.roll(np.roll(h, -1, axis=0), -1, axis=1)

    gx = (tl + 2.0 * l + bl) - (tr + 2.0 * r + br)
    gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br)
    nx = gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv * 0.5 + 0.5), (ny * inv * 0.5 + 0.5), (nz * inv * 0.5 + 0.5)], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def _save_tex_set(name, albedo_rgb, height_f, rough_f, normal_strength=2.8):
    p_alb = os.path.join(TEX_CACHE_DIR, f"{name}_albedo.jpg")
    p_nrm = os.path.join(TEX_CACHE_DIR, f"{name}_normal.png")
    p_rgh = os.path.join(TEX_CACHE_DIR, f"{name}_rough.jpg")

    Image.fromarray(np.clip(albedo_rgb, 0, 255).astype(np.uint8), mode="RGB").save(p_alb, quality=86)
    Image.fromarray(_height_to_normal_rgb(height_f, normal_strength), mode="RGB").save(p_nrm, optimize=True)
    r_u8 = np.clip(rough_f * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(r_u8, mode="L").save(p_rgh, quality=85)
    return {"albedo": p_alb, "normal": p_nrm, "rough": p_rgh}


TEX_SETS = {}


def generate_all_pbr_textures():
    """Synthesize all 6 seamless weathered PBR texture families once."""
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)

    # 1. Weathered Aerospace Titanium Hull (panel seams, rivets, brushed grain, soot wear)
    n_grain = _tile_fbm(S, 16, 4, 101)
    n_brush = _tile_noise(S, 8, 109) * 0.3 + _tile_fbm(S, 32, 3, 113) * 0.7
    h_ti = np.full((S, S), 0.72, dtype=np.float32) + (n_brush - 0.5) * 0.08
    # Horizontal & vertical aerospace panel trenches
    seam = np.zeros((S, S), dtype=np.float32)
    for pos in (0, 128, 256, 384):
        seam[pos:pos + 3, :] = 1.0
        seam[:, pos:pos + 3] = 1.0
    # Sub-panel cross-seams
    seam[64:66, 0:256] = 0.8
    seam[192:194, 256:512] = 0.8
    seam[320:322, 128:384] = 0.8
    h_ti -= seam * 0.45
    # Subtle per-panel tone variation
    panel_id = ((yy // 128) * 4 + (xx // 128)).astype(np.int32)
    panel_shift = (((panel_id * 37) % 11) / 11.0 - 0.5) * 18.0
    base_ti = np.stack([
        134.0 + panel_shift + (n_grain - 0.5) * 26.0 - seam * 68.0,
        146.0 + panel_shift + (n_grain - 0.5) * 26.0 - seam * 72.0,
        162.0 + panel_shift + (n_grain - 0.5) * 28.0 - seam * 76.0,
    ], axis=-1)
    r_ti = np.clip(0.32 + (n_grain - 0.5) * 0.18 + seam * 0.48, 0.18, 0.92)
    TEX_SETS["titanium"] = _save_tex_set("titanium", base_ti, h_ti, r_ti, 3.2)

    # 2. Carved Gothic-Sci-Fi Citadel Basalt/Marble Ashlar Masonry
    n_stone = _tile_fbm(S, 12, 5, 202)
    n_fine = _tile_fbm(S, 48, 3, 211)
    row_h = 32
    col_w = 64
    row_idx = (yy // row_h).astype(np.int32)
    stagger_x = (xx + (row_idx % 2) * (col_w // 2)) % S
    col_idx = (stagger_x // col_w).astype(np.int32)
    mortar_y = ((yy % row_h) < 3).astype(np.float32)
    mortar_x = ((stagger_x % col_w) < 3).astype(np.float32)
    mortar = np.clip(mortar_y + mortar_x, 0.0, 1.0)
    block_var = (((row_idx * 19 + col_idx * 43) % 13) / 13.0 - 0.5) * 22.0
    h_st = 0.72 + (n_stone - 0.5) * 0.22 + (n_fine - 0.5) * 0.10 - mortar * 0.52
    # Desaturated monumental gothic silver-slate stone (NOT bright plastic white!)
    base_st = np.stack([
        118.0 + block_var + (n_stone - 0.5) * 34.0 - mortar * 55.0,
        126.0 + block_var + (n_stone - 0.5) * 34.0 - mortar * 58.0,
        138.0 + block_var + (n_stone - 0.5) * 36.0 - mortar * 60.0,
    ], axis=-1)
    r_st = np.clip(0.68 + (n_stone - 0.5) * 0.20 + mortar * 0.22, 0.48, 0.96)
    TEX_SETS["citadel_stone"] = _save_tex_set("citadel_stone", base_st, h_st, r_st, 3.6)

    # 3. Twisted Ancient Golden-Umber Bark (deep vertical ridges + glowing sap fissures)
    # Stretch frequency vertically for bark striations
    n_bark_x = _tile_fbm(S, 24, 4, 303)
    ridge = np.abs(np.sin(xx * (math.tau * 10.0 / S) + n_bark_x * 6.5))
    h_bk = 0.25 + ridge * 0.55 + (_tile_fbm(S, 40, 3, 317) - 0.5) * 0.18
    crevice = np.clip(1.0 - ridge * 2.1, 0.0, 1.0)
    base_bk = np.stack([
        72.0 + ridge * 38.0 + crevice * 45.0,   # subtle warm amber-gold in deep cracks!
        54.0 + ridge * 26.0 + crevice * 26.0,
        36.0 + ridge * 16.0 - crevice * 8.0,
    ], axis=-1)
    r_bk = np.clip(0.84 + (0.5 - ridge) * 0.14, 0.72, 0.98)
    TEX_SETS["bark"] = _save_tex_set("bark", base_bk, h_bk, r_bk, 4.2)

    # 4. Stratified Alpine Cliff Granite (horizontal cliff strata + fractures)
    n_rk = _tile_fbm(S, 10, 5, 404)
    n_cr = _tile_fbm(S, 32, 4, 419)
    strata = np.sin(yy * (math.tau * 7.0 / S) + n_rk * 5.2) * 0.5 + 0.5
    h_rk = 0.28 + strata * 0.42 + n_cr * 0.30
    base_rk = np.stack([
        58.0 + strata * 34.0 + (n_cr - 0.5) * 26.0,
        64.0 + strata * 36.0 + (n_cr - 0.5) * 28.0,
        74.0 + strata * 40.0 + (n_cr - 0.5) * 30.0,
    ], axis=-1)
    r_rk = np.clip(0.76 + (1.0 - strata) * 0.18, 0.62, 0.96)
    TEX_SETS["cliff_rock"] = _save_tex_set("cliff_rock", base_rk, h_rk, r_rk, 4.4)

    # 5. Scorched Volcanic Obsidian & Bio-Mecha Carapace (for Bosses & Dark Armor)
    n_obs = _tile_fbm(S, 14, 5, 505)
    n_sc = _tile_fbm(S, 36, 3, 521)
    scale_pat = np.abs(np.sin(xx * (math.tau * 8.0 / S) + n_obs * 4.5) * np.cos(yy * (math.tau * 8.0 / S) - n_obs * 3.8))
    h_ob = 0.30 + scale_pat * 0.50 + n_sc * 0.20
    # Sculpted dark gunmetal-slate carapace with crisp bevel highlights (readable 360 deg at dusk/night!)
    base_ob = np.stack([
        68.0 + scale_pat * 44.0 + (n_sc - 0.5) * 22.0,
        76.0 + scale_pat * 46.0 + (n_sc - 0.5) * 22.0,
        94.0 + scale_pat * 54.0 + (n_sc - 0.5) * 24.0,
    ], axis=-1)
    r_ob = np.clip(0.28 + (1.0 - scale_pat) * 0.34 + (n_sc - 0.5) * 0.12, 0.20, 0.80)
    TEX_SETS["obsidian"] = _save_tex_set("obsidian", base_ob, h_ob, r_ob, 3.8)

    # 6. Layered Organic Alpine Foliage / Golden-Emerald Dappled Leaves
    n_lf = _tile_fbm(S, 20, 4, 606)
    n_lf2 = _tile_fbm(S, 64, 3, 617)
    h_lf = 0.25 + n_lf * 0.45 + n_lf2 * 0.30
    base_lf = np.stack([
        34.0 + n_lf * 36.0 + (n_lf2 - 0.5) * 24.0,
        66.0 + n_lf * 52.0 + (n_lf2 - 0.5) * 28.0,
        46.0 + n_lf * 30.0 + (n_lf2 - 0.5) * 18.0,
    ], axis=-1)
    r_lf = np.clip(0.74 + (1.0 - n_lf) * 0.20, 0.64, 0.96)
    TEX_SETS["pine_foliage"] = _save_tex_set("pine_foliage", base_lf, h_lf, r_lf, 3.0)

    # 7. Sunlit Golden-Olive Sacred Canopy Foliage (for Tree of Knowledge)
    base_glf = np.stack([
        136.0 + n_lf * 68.0 + (n_lf2 - 0.5) * 32.0,
        118.0 + n_lf * 58.0 + (n_lf2 - 0.5) * 26.0,
        52.0 + n_lf * 32.0 + (n_lf2 - 0.5) * 18.0,
    ], axis=-1)
    TEX_SETS["gold_foliage"] = _save_tex_set("gold_foliage", base_glf, h_lf, r_lf, 2.8)


# ---------------------------------------------------------------------------
# 2. Blender 5.0.1 Safe Geometry, UV Box-Projection & PBR Material Helpers
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def _load_packed_image(path, non_color=False):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    else:
        img.colorspace_settings.name = "sRGB"
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_textured_pbr_material(
    name,
    tex_key,
    tint_hex="#ffffff",
    metallic=0.0,
    roughness_scale=1.0,
    normal_strength=1.15,
    emissive_hex=None,
    emissive_strength=0.0,
    uv_scale=1.0,
):
    """Build a true multi-channel UV-mapped Principled BSDF material with packed images."""
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    tset = TEX_SETS[tex_key]

    # Albedo + optional tint multiply
    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = _load_packed_image(tset["albedo"], non_color=False)
    nt.links.new(mapping.outputs["Vector"], tex_alb.inputs["Vector"])

    if tint_hex.lower() != "#ffffff":
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = hex_to_rgba(tint_hex, 1.0)
        nt.links.new(tex_alb.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness map (with optional linear multiplier)
    tex_rgh = nt.nodes.new("ShaderNodeTexImage")
    tex_rgh.image = _load_packed_image(tset["rough"], non_color=True)
    nt.links.new(mapping.outputs["Vector"], tex_rgh.inputs["Vector"])
    if abs(roughness_scale - 1.0) > 0.01:
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.use_clamp = True
        mul.inputs[1].default_value = roughness_scale
        nt.links.new(tex_rgh.outputs["Color"], mul.inputs[0])
        nt.links.new(mul.outputs["Value"], bsdf.inputs["Roughness"])
    else:
        nt.links.new(tex_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    # Sobel Tangent-Space Normal Map
    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = _load_packed_image(tset["normal"], non_color=True)
    nt.links.new(mapping.outputs["Vector"], tex_nrm.inputs["Vector"])
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = normal_strength
    nt.links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = metallic

    if emissive_hex and emissive_strength > 0.0:
        rgba = hex_to_rgba(emissive_hex, 1.0)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = rgba
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = rgba
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def make_accent_material(name, base_hex, metallic=0.25, roughness=0.14, emissive_hex=None, emissive_strength=2.2):
    """Restrained glass/metal/energy material for narrow emissive slits, eyes, & sapphire canopies."""
    mat = bpy.data.materials.new(name=name)
    bsdf = None
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            bsdf = node
            break
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emissive_hex and emissive_strength > 0.0:
        rgba = hex_to_rgba(emissive_hex, 1.0)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = rgba
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emissive_strength
    return mat


def _apply_box_uv_and_sharp_edges(bm, uv_density=0.28, sharp_deg=38.0, smooth=True):
    """Project crisp distortion-free triplanar box UVs + split sharp edges > sharp_deg."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    # Box UV projection per face based on dominant face normal axis
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_density, co.y * uv_density
            elif ax >= ay and ax >= az:
                u, v = co.y * uv_density, co.z * uv_density
            else:
                u, v = co.x * uv_density, co.z * uv_density
            loop[uv_layer].uv = (u, v)

    # Split edges sharper than sharp_deg so smooth shading NEVER turns flat armor into gummy balloons!
    if smooth and sharp_deg < 179.0:
        thresh = math.radians(sharp_deg)
        sharp_edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)


def link_mesh_obj(
    name,
    bm,
    mat,
    location=(0, 0, 0),
    rotation=(0, 0, 0),
    scale=(1, 1, 1),
    smooth=True,
    sharp_deg=38.0,
    uv_density=0.28,
):
    _apply_box_uv_and_sharp_edges(bm, uv_density=uv_density, sharp_deg=sharp_deg, smooth=smooth)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.scale = scale
    if mat is not None:
        obj.data.materials.append(mat)
    if smooth and len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return obj


def make_box(name, size=(1, 1, 1), mat=None, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.04, bevel_segs=2, uv_density=0.35):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=bevel_segs, profile=0.55, affect="EDGES", clamp_overlap=True)
    return link_mesh_obj(name, bm, mat, loc, rot, uv_density=uv_density, sharp_deg=36.0)


def make_cylinder(name, r1=1.0, r2=1.0, depth=1.0, segs=24, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), cap=True, uv_density=0.25):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
    return link_mesh_obj(name, bm, mat, loc, rot, uv_density=uv_density, sharp_deg=38.0)


def make_uv_sphere(name, radius=1.0, u_segs=24, v_segs=16, mat=None, loc=(0, 0, 0), scale=(1, 1, 1), uv_density=0.3):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u_segs, v_segments=v_segs, radius=radius)
    return link_mesh_obj(name, bm, mat, loc, (0, 0, 0), scale, uv_density=uv_density, sharp_deg=65.0)


def make_torus(name, major_r=1.0, minor_r=0.12, major_segs=36, minor_segs=12, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), uv_density=0.3):
    bm = bmesh.new()
    ring_verts = []
    for i in range(major_segs):
        theta = (i / major_segs) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_segs):
            phi = (j / minor_segs) * math.tau
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_r + minor_r * cp
            ring.append(bm.verts.new((r * ct, r * st, minor_r * sp)))
        ring_verts.append(ring)
    for i in range(major_segs):
        r0, r1 = ring_verts[i], ring_verts[(i + 1) % major_segs]
        for j in range(minor_segs):
            jn = (j + 1) % minor_segs
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    return link_mesh_obj(name, bm, mat, loc, rot, uv_density=uv_density, sharp_deg=55.0)


def make_lofted_tube(name, points, radii, segs=12, mat=None, closed_ends=True, sharp_deg=45.0, uv_density=0.25, squash_x=1.0):
    bm = bmesh.new()
    rings = []
    n = len(points)
    for idx in range(n):
        p = Vector(points[idx])
        if idx == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif idx == n - 1:
            tangent = (p - Vector(points[idx - 1])).normalized()
        else:
            tangent = (Vector(points[idx + 1]) - Vector(points[idx - 1])).normalized()
        ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        binorm = tangent.cross(ref).normalized()
        norm = binorm.cross(tangent).normalized()
        rad = radii[idx]
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            offset = (norm * math.cos(a) * squash_x + binorm * math.sin(a)) * rad
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)
    for idx in range(n - 1):
        r0, r1 = rings[idx], rings[idx + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    if closed_ends and len(rings) >= 2:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return link_mesh_obj(name, bm, mat, uv_density=uv_density, sharp_deg=sharp_deg)


def make_extruded_polygon(name, pts_2d, thickness, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.025, uv_density=0.35):
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, -thickness * 0.5)) for (x, y) in pts_2d]
    face = bm.faces.new(verts)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    ext_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, 0, thickness), verts=ext_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, profile=0.55, affect="EDGES", clamp_overlap=True)
    return link_mesh_obj(name, bm, mat, loc, rot, uv_density=uv_density, sharp_deg=35.0)


def export_glb(filename, merge_by_material=True):
    if merge_by_material:
        by_mat = {}
        for obj in list(bpy.context.scene.objects):
            if obj.type != "MESH" or not obj.data.materials:
                continue
            key = obj.data.materials[0].name
            by_mat.setdefault(key, []).append(obj)
        for mat_name, objs in by_mat.items():
            if len(objs) <= 1:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            objs[0].name = f"Merged_{mat_name}"

    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
        export_tangents=True,
        export_texcoords=True,
        export_apply=True,
        export_image_format="AUTO",
    )
    kb = os.path.getsize(path) / 1024.0
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    tris = sum(len(o.data.polygons) for o in meshes)
    print(f"[BLENDER 5.0 PBR EXPORT] {filename:26s} -> {kb:6.1f} KB | {len(meshes):2d} meshes | {tris:5d} polys")
    return path


# ---------------------------------------------------------------------------
# ASSET 1: VANGUARD-IX Aerospace Stealth Interceptor (vanguard_ship.glb)
# Realistic Star Citizen / F-22 weathered titanium + 10-petal vectoring nozzles!
# ---------------------------------------------------------------------------

def build_vanguard_ship():
    clear_scene()
    hull = make_textured_pbr_material("WeatheredTitanium", "titanium", "#cbd6e2", metallic=0.80, roughness_scale=1.05, normal_strength=1.25, uv_scale=0.5)
    dark_armor = make_textured_pbr_material("StealthCarbon", "obsidian", "#8fa0b8", metallic=0.68, roughness_scale=0.95, normal_strength=1.2, uv_scale=0.6)
    bronze = make_textured_pbr_material("HeatShieldBronze", "titanium", "#c89b58", metallic=0.88, roughness_scale=0.82, normal_strength=1.0, uv_scale=0.8)
    canopy = make_accent_material("TintedSapphireCanopy", "#0a1c2e", metallic=0.25, roughness=0.05, emissive_hex="#18789e", emissive_strength=0.45)
    glow = make_accent_material("AccentGlow", "#88f0ff", metallic=0.1, roughness=0.12, emissive_hex="#38d8f0", emissive_strength=2.6)

    # 1. Low-slung faceted stealth chine fuselage (length 4.4, sleek aerodynamic profile)
    sections = [
        (-1.72, 0.62, 0.24),
        (-1.15, 0.86, 0.34),
        (-0.20, 0.94, 0.38),
        (0.75,  0.74, 0.32),
        (1.65,  0.42, 0.19),
        (2.38,  0.14, 0.08),
        (2.68,  0.03, 0.03),
    ]
    bm = bmesh.new()
    rings = []
    for (y, rx, rz) in sections:
        profile = [
            (0.0,        y,  rz * 0.98),
            (rx * 0.56,  y,  rz * 0.72),
            (rx * 1.00,  y,  rz * 0.08),
            (rx * 0.82,  y, -rz * 0.52),
            (rx * 0.38,  y, -rz * 0.82),
            (-rx * 0.38, y, -rz * 0.82),
            (-rx * 0.82, y, -rz * 0.52),
            (-rx * 1.00, y,  rz * 0.08),
            (-rx * 0.56, y,  rz * 0.72),
        ]
        rings.append([bm.verts.new(pt) for pt in profile])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(len(r0)):
            jn = (j + 1) % len(r0)
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    link_mesh_obj("StealthFuselage", bm, hull, sharp_deg=32.0, uv_density=0.45)

    # Armored ventral keel, split nose air-intakes with compressor vanes, dorsal louvered spine
    make_box("VentralKeel", (0.78, 2.65, 0.18), dark_armor, loc=(0, 0.08, -0.28), bevel=0.03)
    make_box("DorsalReactorSpine", (0.50, 2.05, 0.22), dark_armor, loc=(0, -0.45, 0.32), bevel=0.035)
    make_box("ConduitSlit", (0.08, 1.75, 0.06), glow, loc=(0, -0.45, 0.44), bevel=0.01)
    # 8 angled dorsal heat-exchanger louvers (hero detail right in front of rear chase camera!)
    for i in range(8):
        make_box(f"Louver_{i}", (0.64, 0.10, 0.04), bronze, loc=(0, 0.26 - i * 0.23, 0.40), rot=(math.radians(-18), 0, 0), bevel=0.008)

    # 2. Recessed multi-pane tinted fighter canopy + dark titanium canopy frame & internal HUD glint
    make_uv_sphere("CanopyBubble", 0.42, 18, 12, canopy, loc=(0, 0.68, 0.22), scale=(0.86, 2.15, 0.48))
    make_box("CockpitHudGlint", (0.28, 0.16, 0.10), glow, loc=(0, 1.05, 0.24), rot=(math.radians(-22), 0, 0), bevel=0.01)
    for y_rib, r_rib in [(0.16, 0.40), (0.72, 0.36), (1.20, 0.26)]:
        make_torus(f"CanopyFrame_{y_rib}", r_rib, 0.038, 20, 8, dark_armor, loc=(0, y_rib, 0.16), rot=(math.radians(82), 0, 0))

    # 3. Compound gull-swept delta wings, intakes, trailing flaps, railguns & 10-petal vectoring nozzles
    for side in (-1, 1):
        # Split stealth intake cowling + internal louver vanes
        make_box(f"IntakeCowling_{side}", (0.38, 1.62, 0.28), dark_armor, loc=(side * 0.80, 0.32, -0.02), bevel=0.03)
        make_box(f"IntakeLip_{side}", (0.34, 0.08, 0.22), bronze, loc=(side * 0.80, 1.12, -0.02), bevel=0.01)

        # Inner forward-swept strake + outer cranked interceptor delta wing
        wpts = [(side * 0.66, 0.72), (side * 1.45, 0.15), (side * 2.62, -0.82), (side * 2.38, -1.36), (side * 1.38, -1.04), (side * 0.66, -1.18)]
        if side < 0:
            wpts = list(reversed(wpts))
        make_extruded_polygon(f"MainWing_{side}", wpts, 0.095, hull, loc=(0, 0, -0.04), rot=(0, side * math.radians(-4.5), 0), bevel=0.02)

        # Dark carbon wing armor overlay & trailing flap
        make_box(f"WingArmor_{side}", (1.15, 0.56, 0.08), dark_armor, loc=(side * 1.48, -0.54, 0.02), rot=(0, side * math.radians(-4.5), side * math.radians(-24)), bevel=0.015)
        make_box(f"Aileron_{side}", (0.95, 0.22, 0.06), bronze, loc=(side * 1.75, -1.10, -0.06), rot=(0, 0, side * math.radians(-16)), bevel=0.01)

        # Wingtip stabilizer + sensor pitot needle + narrow nav strobe
        make_box(f"WingtipFin_{side}", (0.08, 0.92, 0.52), dark_armor, loc=(side * 2.48, -1.02, 0.12), rot=(0, side * math.radians(24), 0), bevel=0.015)
        make_cylinder(f"PitotProbe_{side}", 0.024, 0.008, 0.65, 8, bronze, loc=(side * 2.52, -0.35, 0.02), rot=(math.radians(90), 0, 0))
        make_box(f"NavSlit_{side}", (0.04, 0.42, 0.05), glow, loc=(side * 2.54, -1.02, 0.22), rot=(0, side * math.radians(24), 0), bevel=0.005)

        # Forward under-wing twin plasma railguns with perforated cooling shrouds
        make_box(f"RailgunPod_{side}", (0.26, 0.96, 0.20), dark_armor, loc=(side * 1.28, 0.18, -0.15), bevel=0.025)
        make_cylinder(f"RailgunBarrel_{side}", 0.058, 0.044, 1.45, 14, hull, loc=(side * 1.28, 0.95, -0.15), rot=(math.radians(90), 0, 0))
        for c_i in range(3):
            make_torus(f"RailCoil_{side}_{c_i}", 0.075, 0.016, 14, 6, bronze if c_i < 2 else glow, loc=(side * 1.28, 0.72 + c_i * 0.30, -0.15), rot=(math.radians(90), 0, 0))

        # Canted twin stealth V-tail stabilizers
        make_box(f"TailFin_{side}", (0.08, 1.12, 0.74), dark_armor, loc=(side * 0.78, -1.16, 0.42), rot=(0, side * math.radians(28), 0), bevel=0.018)
        make_box(f"TailRoot_{side}", (0.18, 1.18, 0.18), hull, loc=(side * 0.68, -1.18, 0.12), bevel=0.02)

        # HERO REAR DETAIL: 10-Petal Vectoring Exhaust Nozzles (kills cartoon smooth pipes!)
        ex, ey, ez = side * 0.54, -1.35, -0.02
        make_cylinder(f"EngineHousing_{side}", 0.36, 0.42, 1.15, 20, dark_armor, loc=(ex, ey, ez), rot=(math.radians(90), 0, 0))
        make_torus(f"EngineCollar_{side}", 0.38, 0.045, 20, 8, bronze, loc=(ex, ey - 0.42, ez), rot=(math.radians(90), 0, 0))
        # 10 overlapping angled dark titanium nozzle feather petals
        for p_i in range(10):
            ang = (p_i / 10.0) * math.tau
            px = ex + math.cos(ang) * 0.31
            pz = ez + math.sin(ang) * 0.31
            make_box(
                f"NozzlePetal_{side}_{p_i}",
                (0.14, 0.42, 0.045),
                hull if p_i % 2 == 0 else dark_armor,
                loc=(px, ey - 0.64, pz),
                rot=(math.radians(10) * math.sin(ang), math.radians(-10) * math.cos(ang), ang + math.pi * 0.5),
                bevel=0.008,
            )
        # Deep recessed subtle turbine glow core (NOT blinding fog lamp!)
        make_torus(f"TurbineStator_{side}", 0.22, 0.028, 18, 6, glow, loc=(ex, ey - 0.68, ez), rot=(math.radians(90), 0, 0))

    export_glb("vanguard_ship.glb")


# ---------------------------------------------------------------------------
# ASSET 2: Monumental Gothic-Sci-Fi Grand Citadel (grand_citadel.glb)
# Elden Ring Raya Lucaria × Sci-Fi Cathedral (textured ashlar masonry + arches!)
# ---------------------------------------------------------------------------

def build_grand_citadel():
    clear_scene()
    stone = make_textured_pbr_material("CarvedCitadelStone", "citadel_stone", "#bac7d6", metallic=0.14, roughness_scale=1.05, normal_strength=1.45, uv_scale=0.16)
    dark_steel = make_textured_pbr_material("CathedralObsidianSteel", "obsidian", "#9cb0c8", metallic=0.72, roughness_scale=0.92, normal_strength=1.25, uv_scale=0.22)
    bronze = make_textured_pbr_material("AstrolabeBronze", "titanium", "#bf9354", metallic=0.88, roughness_scale=0.78, normal_strength=1.0, uv_scale=0.35)
    window_warm = make_accent_material("CathedralAmberWindow", "#ffe2a8", metallic=0.1, roughness=0.1, emissive_hex="#f2a238", emissive_strength=2.4)
    crystal = make_accent_material("SapphireObeliskCore", "#3aa8d8", metallic=0.28, roughness=0.08, emissive_hex="#26b8e8", emissive_strength=1.75)
    glow = make_accent_material("AccentGlow", "#88ecff", metallic=0.1, roughness=0.12, emissive_hex="#34d0ec", emissive_strength=2.5)

    # 1. Fortified 3-Tier Octagonal Acropolis Plinth + Grand Approach Stairs (human scale!)
    make_cylinder("AcropolisTier1", 13.8, 12.8, 2.4, 8, dark_steel, loc=(0, 0, 1.2))
    make_cylinder("AcropolisTier2", 11.4, 10.6, 2.0, 8, stone, loc=(0, 0, 3.2))
    make_cylinder("AcropolisTier3", 9.0, 8.4, 1.6, 8, dark_steel, loc=(0, 0, 4.8))
    # Grand Ceremonial Staircase facing -Y (+Z in Three.js)
    for st in range(7):
        make_box(f"StairStep_{st}", (4.6 - st * 0.25, 1.15, 0.55), stone, loc=(0, -13.6 + st * 0.92, 0.35 + st * 0.62), bevel=0.04)
    # Perimeter crenellated bastion merlons around Tier 2
    for i in range(16):
        a = (i / 16.0) * math.tau
        make_box(f"Merlon_{i}", (0.95, 0.65, 1.35), stone, loc=(math.cos(a) * 10.5, math.sin(a) * 10.5, 4.6), rot=(0, 0, a), bevel=0.05)

    # 2. 16-Ribbed Fluted Cathedral Nave with Recessed Gothic Lancet Windows
    make_cylinder("CathedralNaveCore", 4.6, 3.9, 13.5, 16, dark_steel, loc=(0, 0, 12.0))
    for i in range(16):
        a = (i / 16.0) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        # Fluted vertical stone masonry rib pier
        make_box(f"NaveRib_{i}", (0.68, 1.15, 14.5), stone, loc=(ca * 4.55, sa * 4.55, 12.4), rot=(0, 0, a), bevel=0.05)
        # Recessed narrow glowing gothic lancet window slit between alternating ribs
        if i % 2 == 0:
            aw = a + math.tau / 32.0
            make_box(f"LancetWindow_{i}", (0.34, 0.25, 6.2), window_warm if i % 4 == 0 else glow, loc=(math.cos(aw) * 4.25, math.sin(aw) * 4.25, 11.8), rot=(0, 0, aw), bevel=0.02)

    # Cantilevered Upper Observation Gallery & Crenellated Crown
    make_cylinder("UpperGallery", 4.5, 3.6, 2.2, 12, stone, loc=(0, 0, 19.6))
    make_torus("GalleryBronzeRim", 4.45, 0.16, 32, 8, bronze, loc=(0, 0, 20.6))

    # 3. Open Metallic Filigree Spire Cage enclosing Faceted Sapphire Crystal Obelisk
    make_cylinder("CrystalObelisk", 1.75, 0.15, 14.5, 6, crystal, loc=(0, 0, 26.8))
    for i in range(6):
        a = (i / 6.0) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        make_box(
            f"SpireCageRib_{i}",
            (0.28, 0.55, 12.8),
            dark_steel,
            loc=(ca * 1.95, sa * 1.95, 25.8),
            rot=(sa * math.radians(10), -ca * math.radians(10), a),
            bevel=0.03,
        )
    make_cylinder("SpireFinialNeedle", 0.22, 0.03, 5.2, 8, bronze, loc=(0, 0, 35.4))

    # 4. Eight Chamfered Rectangular Stepped Double-Tier Flying Buttresses + Outer Spire Towers
    for i in range(8):
        a = (i / 8.0) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        # Outer stepped bastion tower
        tx, ty = ca * 8.6, sa * 8.6
        th = 11.5 if i % 2 == 0 else 8.8
        make_box(f"OuterPierBase_{i}", (2.3, 2.3, 4.2), dark_steel, loc=(tx, ty, 5.2), rot=(0, 0, a), bevel=0.08)
        make_cylinder(f"OuterTowerShaft_{i}", 1.18, 0.92, th, 8, stone, loc=(tx, ty, 5.4 + th * 0.5))
        make_cylinder(f"OuterTowerRoof_{i}", 1.12, 0.06, 4.8, 8, dark_steel, loc=(tx, ty, 5.4 + th + 2.4))
        make_torus(f"OuterTowerCollar_{i}", 1.05, 0.11, 16, 8, bronze, loc=(tx, ty, 5.4 + th - 0.2))
        make_box(f"OuterTowerSlit_{i}", (0.24, 0.24, 3.2), window_warm, loc=(ca * 9.55, sa * 9.55, 5.4 + th * 0.65), rot=(0, 0, a), bevel=0.02)

        # Chamfered rectangular double-tier flying buttress arches connecting outer pier -> central nave!
        for tier_z, tilt in [(10.8, 34), (15.6, 42)]:
            make_box(
                f"FlyingButtress_{i}_{tier_z}",
                (0.58, 4.6, 0.92),
                stone if tier_z < 12 else dark_steel,
                loc=(ca * 6.55, sa * 6.55, tier_z),
                rot=(sa * math.radians(tilt), -ca * math.radians(tilt), a + math.pi * 0.5),
                bevel=0.05,
            )

    # 5. Recessed Pointed-Arch Grand Cathedral Portal (facing -Y)
    make_box("PortalFrameL", (1.2, 1.6, 6.2), stone, loc=(-2.4, -7.2, 6.6), bevel=0.06)
    make_box("PortalFrameR", (1.2, 1.6, 6.2), stone, loc=(2.4, -7.2, 6.6), bevel=0.06)
    make_box("PortalGableL", (0.9, 1.5, 3.8), bronze, loc=(-1.3, -7.2, 10.6), rot=(0, math.radians(-38), 0), bevel=0.04)
    make_box("PortalGableR", (0.9, 1.5, 3.8), bronze, loc=(1.3, -7.2, 10.6), rot=(0, math.radians(38), 0), bevel=0.04)
    make_box("PortalGateGlow", (3.6, 0.25, 5.8), glow, loc=(0, -7.1, 6.6), bevel=0.02)

    # 6. Engraved Antique-Brass Astrolabe Crown Rings with Mounting Brackets (NOT bare neon hula hoops!)
    make_torus("AstrolabeOuter", 7.2, 0.16, 48, 10, bronze, loc=(0, 0, 23.8), rot=(math.radians(18), 0, 0))
    make_torus("AstrolabeInner", 5.4, 0.12, 42, 8, dark_steel, loc=(0, 0, 25.2), rot=(math.radians(-24), math.radians(16), 0))
    make_torus("AstrolabeEnergyThread", 6.3, 0.055, 48, 6, glow, loc=(0, 0, 24.5), rot=(math.radians(18), 0, 0))

    export_glb("grand_citadel.glb")


# ---------------------------------------------------------------------------
# ASSET 3: Monumental Gnarled Sacred Tree of Knowledge (tree_of_knowledge.glb)
# ZERO broccoli icospheres! 5-strand braided trunk + ~160 layered sculpted leaf frond canopies!
# ---------------------------------------------------------------------------

def build_tree_of_knowledge():
    clear_scene()
    bark = make_textured_pbr_material("AncientGnarledBark", "bark", "#d8be98", metallic=0.08, roughness_scale=1.05, normal_strength=1.7, uv_scale=0.35)
    stone = make_textured_pbr_material("SanctuaryPlinthStone", "citadel_stone", "#8e9eb2", metallic=0.12, roughness_scale=1.1, normal_strength=1.4, uv_scale=0.22)
    foliage_dark = make_textured_pbr_material("CanopyDeepOlive", "pine_foliage", "#7da068", metallic=0.02, roughness_scale=1.05, normal_strength=1.15, uv_scale=0.4)
    foliage_gold = make_textured_pbr_material("CanopySunlitGold", "gold_foliage", "#f0d484", metallic=0.04, roughness_scale=0.98, normal_strength=1.1, emissive_hex="#b07418", emissive_strength=0.18, uv_scale=0.38)
    spore = make_accent_material("WillowSpore", "#ffeab0", metallic=0.05, roughness=0.2, emissive_hex="#f2b242", emissive_strength=2.2)

    # Weathered stepped sanctuary stone terrace + recessed circular bench rim
    make_cylinder("TreeTerrace1", 6.2, 6.8, 0.85, 16, stone, loc=(0, 0, 0.42))
    make_cylinder("TreeTerrace2", 4.9, 5.3, 0.65, 16, stone, loc=(0, 0, 1.12))

    # 5 Intertwined braided twisted root/trunk strands spiraling organically upward!
    for s_i in range(5):
        base_a = (s_i / 5.0) * math.tau
        pts = []
        rads = []
        for k in range(10):
            u = k / 9.0
            twist = base_a + u * 2.15
            rad_off = (1.0 - u) * 3.4 * math.exp(-u * 2.2) + 0.36 * (1.0 - u * 0.45)
            z = 0.8 + u * 8.4
            pts.append((math.cos(twist) * rad_off, math.sin(twist) * rad_off, z))
            rads.append(0.56 - u * 0.24)
        make_lofted_tube(f"BraidedTrunk_{s_i}", pts, rads, segs=8, mat=bark, sharp_deg=55.0, uv_density=0.35)

    # Sweeping Primary Boughs -> Secondary Limbs -> Layered Sculpted Leaf-Frond Umbrella Canopies!
    rng = np.random.default_rng(707)

    def add_leaf_frond_cluster(bm_target, center, radius, thickness, yaw):
        """Add an organic scalloped multi-lobe leaf frond canopy layer (NOT a sphere/icosphere!)."""
        cx, cy, cz = center
        petals = 7
        c_top = bm_target.verts.new((cx, cy, cz + thickness * 0.65))
        c_bot = bm_target.verts.new((cx, cy, cz - thickness * 0.35))
        ring = []
        for p in range(petals * 2):
            ang = yaw + (p / (petals * 2)) * math.tau
            r_mod = radius * (1.0 + (0.24 if p % 2 == 0 else -0.22))
            z_mod = cz + (0.18 if p % 2 == 0 else -0.14) * radius * 0.22
            ring.append(bm_target.verts.new((cx + math.cos(ang) * r_mod, cy + math.sin(ang) * r_mod, z_mod)))
        n = len(ring)
        for p in range(n):
            pn = (p + 1) % n
            bm_target.faces.new((c_top, ring[p], ring[pn]))
            bm_target.faces.new((c_bot, ring[pn], ring[p]))

    bm_dark_leaves = bmesh.new()
    bm_gold_leaves = bmesh.new()

    num_boughs = 9
    for idx in range(num_boughs):
        ang = (idx / num_boughs) * math.tau + rng.uniform(-0.14, 0.14)
        reach = 5.2 + rng.uniform(0.0, 2.1)
        h_mid = 9.2 + rng.uniform(0.0, 1.4)
        h_tip = 11.4 + rng.uniform(-0.6, 2.2)
        ca, sa = math.cos(ang), math.sin(ang)
        bpts = [
            (ca * 0.4, sa * 0.4, 7.6),
            (ca * reach * 0.42, sa * reach * 0.42, h_mid),
            (ca * reach * 0.78, sa * reach * 0.78, (h_mid + h_tip) * 0.5 + 0.6),
            (ca * reach, sa * reach, h_tip),
        ]
        make_lofted_tube(f"Bough_{idx}", bpts, [0.42, 0.30, 0.20, 0.10], segs=7, mat=bark, sharp_deg=55.0)

        # Two forked secondary limbs per bough
        for fork in (-1, 1):
            fang = ang + fork * 0.42
            freach = reach * 0.85 + 1.2
            fpts = [
                bpts[2],
                (math.cos(fang) * freach, math.sin(fang) * freach, h_tip + rng.uniform(0.2, 1.5)),
            ]
            make_lofted_tube(f"SubLimb_{idx}_{fork}", fpts, [0.17, 0.08], segs=6, mat=bark, sharp_deg=55.0)
            tip = fpts[1]
            # Layered scalloped foliage umbrella tiers (shadowed dark olive underneath, sunlit golden-amber above!)
            for tier in range(5):
                ox = rng.uniform(-1.5, 1.5)
                oy = rng.uniform(-1.5, 1.5)
                oz = -0.5 + tier * 0.42 + rng.uniform(-0.15, 0.15)
                rad = rng.uniform(1.15, 1.95) * (1.0 - tier * 0.10)
                bm_t = bm_dark_leaves if tier < 2 else bm_gold_leaves
                add_leaf_frond_cluster(bm_t, (tip[0] + ox, tip[1] + oy, tip[2] + oz), rad, rad * 0.34, rng.uniform(0, math.tau))

        # Delicate hanging golden willow-light filaments beneath outer canopy
        sx, sy = ca * reach * 0.88, sa * reach * 0.88
        make_cylinder(f"WillowThread_{idx}", 0.025, 0.015, 2.4, 5, spore, loc=(sx, sy, h_tip - 1.5))
        make_uv_sphere(f"WillowBead_{idx}", 0.14, 8, 6, spore, loc=(sx, sy, h_tip - 2.7))

    # Central high domed umbrella foliage tiers (36 layered fronds — lush, windswept, zero blobs!)
    for k in range(36):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(0.0, 4.2)
        z = 11.8 + (4.2 - r) * 0.65 + rng.uniform(-0.5, 0.8)
        rad = rng.uniform(1.3, 2.2)
        bm_t = bm_dark_leaves if k < 14 else bm_gold_leaves
        add_leaf_frond_cluster(bm_t, (math.cos(a) * r, math.sin(a) * r, z), rad, rad * 0.32, rng.uniform(0, math.tau))

    link_mesh_obj("CanopyShadowTiers", bm_dark_leaves, foliage_dark, smooth=True, sharp_deg=55.0, uv_density=0.25)
    link_mesh_obj("CanopySunlitTiers", bm_gold_leaves, foliage_gold, smooth=True, sharp_deg=55.0, uv_density=0.25)

    export_glb("tree_of_knowledge.glb")


# ---------------------------------------------------------------------------
# ASSET 4: Avatar / Elden-Ring Stratified Floating Sky-Island Crag (floating_island_rock.glb)
# ---------------------------------------------------------------------------

def build_floating_island_rock():
    clear_scene()
    cliff = make_textured_pbr_material("StratifiedSkyGranite", "cliff_rock", "#b4c0ce", metallic=0.10, roughness_scale=1.08, normal_strength=1.65, uv_scale=0.14)
    dark_crag = make_textured_pbr_material("DeepBasaltCrag", "cliff_rock", "#768496", metallic=0.14, roughness_scale=1.12, normal_strength=1.6, uv_scale=0.18)
    meadow = make_textured_pbr_material("SkyTurfMeadow", "pine_foliage", "#9cb48a", metallic=0.03, roughness_scale=1.10, normal_strength=1.25, uv_scale=0.16)
    bark = make_textured_pbr_material("HangingRoots", "bark", "#9e8868", metallic=0.05, roughness_scale=1.1, normal_strength=1.4, uv_scale=0.4)
    crystal = make_accent_material("SkyManaCrystal", "#58d4f0", metallic=0.30, roughness=0.12, emissive_hex="#24b8dc", emissive_strength=1.9)

    # High-res subdiv=4 multi-octave ridged & sedimentary-terraced floating cliff mass!
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=14.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        ang = math.atan2(y, x)
        if z > 0.0:
            # Gently rolling terraced plateau top
            v.co.z = min(1.8, z * 0.18) + math.sin(x * 0.22) * math.cos(y * 0.24) * 0.55
            rim_mod = 1.04 + 0.11 * math.sin(ang * 5.0 + 0.4) + 0.06 * math.cos(ang * 9.0)
            v.co.x *= rim_mod
            v.co.y *= rim_mod
        else:
            t = min(1.0, abs(z) / 14.0)
            # Horizontal sedimentary cliff terraces + sharp ridged vertical basalt flutes
            strata = 1.0 - t * 0.82 + 0.09 * math.sin(t * 22.0)
            flute = 1.0 + 0.18 * (1.0 - abs(math.sin(ang * 4.5 + t * 2.8))) + 0.12 * math.cos(ang * 11.0 - t * 5.0)
            v.co.x = x * strata * flute
            v.co.y = y * strata * flute
            v.co.z = -(t ** 1.18) * 25.0 + math.sin(ang * 6.0) * 1.6 * t
    link_mesh_obj("StratifiedCragMain", bm, cliff, smooth=True, sharp_deg=34.0, uv_density=0.16)

    # Thick overhanging mossy turf rim hugging plateau top
    bm_top = bmesh.new()
    bmesh.ops.create_cone(bm_top, cap_ends=True, cap_tris=False, segments=28, radius1=14.2, radius2=13.4, depth=2.1)
    for v in bm_top.verts:
        ang = math.atan2(v.co.y, v.co.x)
        w = 1.03 + 0.11 * math.sin(ang * 5.0 + 0.4) + 0.06 * math.cos(ang * 9.0)
        v.co.x *= w
        v.co.y *= w
        if v.co.z > 0:
            v.co.z += 0.45 * math.sin(v.co.x * 0.22) * math.cos(v.co.y * 0.24)
    link_mesh_obj("OverhangingMeadowCap", bm_top, meadow, location=(0, 0, 1.55), smooth=True, sharp_deg=42.0, uv_density=0.18)

    # 6 Detached floating satellite crag boulders suspended beneath the island!
    boulders = [
        (10.5,  5.2, -9.5,  2.8),
        (-11.2, 4.4, -11.2, 3.2),
        (4.5, -11.5, -10.4, 2.6),
        (-6.2, -9.8, -13.5, 2.4),
        (1.2,  10.8, -8.8,  2.5),
        (-2.5,  2.0, -27.5, 2.2),
    ]
    for i, (bx, by, bz, br) in enumerate(boulders):
        bm_b = bmesh.new()
        bmesh.ops.create_icosphere(bm_b, subdivisions=2, radius=br)
        for v in bm_b.verts:
            v.co.z *= 1.45
            v.co.x *= 1.0 + 0.25 * math.sin(v.co.y * 1.4 + i)
        link_mesh_obj(f"SatelliteBoulder_{i}", bm_b, dark_crag, location=(bx, by, bz), smooth=True, sharp_deg=34.0, uv_density=0.22)

    # 6 Hanging gnarled sky-roots draping down from the mossy overhang
    for r_i in range(6):
        a = (r_i / 6.0) * math.tau + 0.35
        ca, sa = math.cos(a), math.sin(a)
        rpts = [(ca * 12.6, sa * 12.6, 1.1), (ca * 12.2, sa * 12.2, -3.5), (ca * 11.4, sa * 11.4, -8.2 - (r_i % 2) * 2.5)]
        make_lofted_tube(f"HangingRoot_{r_i}", rpts, [0.34, 0.20, 0.06], segs=6, mat=bark)

    # Multi-shard hexagonal crystal clusters jutting from cliff crevices (3 shards per cluster!)
    for c_i in range(4):
        a = (c_i / 4.0) * math.tau + 0.65
        cx, cy = math.cos(a) * 7.8, math.sin(a) * 7.8
        for sh in range(3):
            da = a + (sh - 1) * 0.28
            make_cylinder(
                f"CrystalShard_{c_i}_{sh}",
                0.05,
                0.55 - sh * 0.1,
                4.2 - sh * 0.8,
                6,
                crystal,
                loc=(cx + math.cos(da) * 0.8, cy + math.sin(da) * 0.8, -9.8 - c_i * 0.9),
                rot=(math.sin(da) * (0.45 + sh * 0.14), -math.cos(da) * (0.45 + sh * 0.14), 0),
            )

    export_glb("floating_island_rock.glb")


# ---------------------------------------------------------------------------
# ASSET 5 (NEW): Realistic Layered Alpine Spruce / Conifer (alpine_pine.glb)
# Replaces 7-sided cone toys! Irregular drooping serrated bough whorls (~550 polys)!
# ---------------------------------------------------------------------------

def build_alpine_pine():
    clear_scene()
    bark = make_textured_pbr_material("PineBark", "bark", "#9c8266", metallic=0.04, roughness_scale=0.98, normal_strength=1.1, uv_scale=0.5)
    needles = make_textured_pbr_material("AlpineSpruceNeedles", "pine_foliage", "#a8c2b0", metallic=0.02, roughness_scale=0.98, normal_strength=0.58, uv_scale=0.45)
    bark.use_backface_culling = needles.use_backface_culling = True
    trunk = make_cylinder("PineTrunk", 0.35, 0.06, 8.8, 7, bark, loc=(0, 0, 3.2))
    trunk.modifiers.new("Triangulate bark for tangent export", "TRIANGULATE")

    # Twenty-four closed sprays. A long leading tip and a shorter side tip
    # interrupt the silhouette; adjacent sprays overlap at different heights.
    bm_fol = bmesh.new()
    rng = np.random.default_rng(8801)
    tiers = [(1.95, 2.43, 6), (3.12, 2.14, 6), (4.32, 1.82, 5),
             (5.50, 1.42, 4), (6.66, 0.98, 3)]
    for tier, (height, radius, count) in enumerate(tiers):
        for branch in range(count):
            angle = tier * 2.40 + (branch + rng.uniform(-0.12, 0.12)) * math.tau / count
            length = radius * rng.uniform(0.88, 1.14)
            width = length * rng.uniform(0.45, 0.57)
            base = height + rng.uniform(-0.25, 0.25)
            sweep = rng.uniform(-0.18, 0.18)
            ca, sa = math.cos(angle), math.sin(angle)

            def point(along, across, rise):
                lateral = across * width + sweep * along * along
                return bm_fol.verts.new((ca * length * along - sa * lateral,
                                         sa * length * along + ca * lateral, base + rise))

            rim = [point(0.02, 0, 1.18), point(0.42, 1.00, 0.06),
                   point(0.88, 0.55, -0.39), point(0.67, 0.16, -0.02),
                   point(1.02, -0.22, -0.56), point(0.44, -0.90, -0.19)]
            ridge = point(0.42, 0.04, 0.85)
            belly = point(0.39, -0.04, -0.27)
            for i, edge in enumerate(rim):
                following = rim[(i + 1) % len(rim)]
                bm_fol.faces.new((ridge, edge, following))
                bm_fol.faces.new((belly, following, edge))

    # The leader grows out of the upper sprays and bends slightly off-axis.
    v_top = bm_fol.verts.new((0.09, -0.05, 8.65))
    top_ring = []
    for k in range(5):
        a = k * math.tau / 5
        top_ring.append(bm_fol.verts.new((math.cos(a) * 0.43, math.sin(a) * 0.43,
                                          7.43 + 0.18 * math.sin(a + 0.6))))
    v_tbot = bm_fol.verts.new((0, 0, 7.12))
    for k in range(5):
        kn = (k + 1) % 5
        bm_fol.faces.new((v_top, top_ring[k], top_ring[kn]))
        bm_fol.faces.new((v_tbot, top_ring[kn], top_ring[k]))

    link_mesh_obj("PineBoughs", bm_fol, needles, smooth=True, sharp_deg=58.0, uv_density=0.45)

    export_glb("alpine_pine.glb")


# ---------------------------------------------------------------------------
# ASSET 6: High-Tech Armored Scholar Mentor (cyber_mentor.glb)
# Destiny Warlock × Dark Sci-Fi Scholar (layered trench-cloak & angular helm!)
# ---------------------------------------------------------------------------

def build_cyber_mentor():
    clear_scene()
    coat = make_textured_pbr_material("ScholarWeaveCoat", "citadel_stone", "#8e9eb4", metallic=0.18, roughness_scale=1.08, normal_strength=1.1, uv_scale=0.6)
    armor = make_textured_pbr_material("ScholarCarbonArmor", "obsidian", "#8fa0b8", metallic=0.72, roughness_scale=0.92, normal_strength=1.2, uv_scale=0.7)
    bronze = make_textured_pbr_material("ScholarGoldTrim", "titanium", "#caa05c", metallic=0.88, roughness_scale=0.75, normal_strength=0.9, uv_scale=0.8)
    faceplate = make_accent_material("DarkChromeFaceplate", "#0e1522", metallic=0.85, roughness=0.10)
    glow = make_accent_material("AccentGlow", "#88f2ff", metallic=0.1, roughness=0.14, emissive_hex="#38d8f0", emissive_strength=2.8)

    # Armored boots/greaves revealed through split front scholar trench-coat
    for side in (-1, 1):
        make_cylinder(f"Greave_{side}", 0.22, 0.17, 1.55, 10, armor, loc=(side * 0.34, 0.08, 0.82))
        make_box(f"Boot_{side}", (0.28, 0.52, 0.22), armor, loc=(side * 0.34, 0.18, 0.12), bevel=0.04)

    # Split asymmetrical flowing trench-cloak panels (back + flanking sides)
    for idx, (ang, r_bot, w) in enumerate([(math.pi, 1.15, 1.15), (math.pi * 0.65, 1.05, 0.85), (-math.pi * 0.65, 1.05, 0.85)]):
        make_box(
            f"CloakPanel_{idx}",
            (w, 0.14, 2.25),
            coat,
            loc=(math.sin(ang) * 0.68, math.cos(ang) * 0.62, 1.42),
            rot=(math.radians(-10) * math.cos(ang), math.radians(10) * math.sin(ang), ang),
            bevel=0.03,
        )

    # Layered chest armor + braided gold lapels + recessed neural reliquary core
    make_box("ChestChassis", (1.22, 0.66, 1.25), armor, loc=(0, 0.02, 2.95), bevel=0.10)
    make_box("ChestPlate", (0.98, 0.74, 0.86), coat, loc=(0, 0.04, 3.04), bevel=0.06)
    make_box("CoreReliquary", (0.24, 0.14, 0.34), glow, loc=(0, 0.42, 3.08), bevel=0.02)
    for side in (-1, 1):
        make_box(f"LapelTrim_{side}", (0.16, 0.76, 1.48), bronze, loc=(side * 0.36, 0.06, 2.74), rot=(0, side * math.radians(10), 0), bevel=0.025)
        # Layered beveled angular shoulder pauldrons
        make_box(f"Pauldron_{side}", (0.64, 0.78, 0.42), armor, loc=(side * 0.88, 0.0, 3.42), rot=(0, side * math.radians(18), 0), bevel=0.06)
        make_box(f"PauldronTrim_{side}", (0.68, 0.16, 0.46), bronze, loc=(side * 0.90, 0.0, 3.44), rot=(0, side * math.radians(18), 0), bevel=0.02)
        apts = [(side * 0.90, 0.0, 3.22), (side * 1.08, 0.38, 2.58), (side * 0.72, 0.92, 2.48)]
        make_lofted_tube(f"Arm_{side}", apts, [0.21, 0.16, 0.13], segs=9, mat=armor)
        make_box(f"Gauntlet_{side}", (0.24, 0.34, 0.22), bronze, loc=(side * 0.72, 0.94, 2.48), bevel=0.04)

    # Angular sculpted hooded scholar helm + dark chrome faceplate + thin glowing optic slit
    make_cylinder("Neck", 0.20, 0.22, 0.35, 10, armor, loc=(0, 0, 3.68))
    make_box("HelmCrown", (0.76, 0.92, 0.88), coat, loc=(0, -0.02, 4.12), bevel=0.14)
    make_box("Faceplate", (0.58, 0.28, 0.62), faceplate, loc=(0, 0.36, 4.08), bevel=0.06)
    make_box("OpticSlit", (0.54, 0.12, 0.08), glow, loc=(0, 0.48, 4.14), bevel=0.015)
    make_torus("HighCollar", 0.74, 0.10, 20, 8, bronze, loc=(0, -0.16, 3.86), rot=(math.radians(66), 0, 0))
    # Engraved antique-brass astrolabe rings behind mentor
    make_torus("AstrolabeHaloOuter", 1.38, 0.045, 36, 8, bronze, loc=(0, -0.52, 3.88), rot=(math.radians(90), 0, 0))
    make_torus("AstrolabeHaloSlit", 1.18, 0.026, 36, 6, glow, loc=(0, -0.52, 3.88), rot=(math.radians(80), math.radians(14), 0))

    export_glb("cyber_mentor.glb")


# ---------------------------------------------------------------------------
# ASSET 7: Scorched-Obsidian 3-Headed Wyvern Hydra Boss (boss_hydra.glb)
# Kills glossy red eggplant! Lean hunched obsidian ribcage + tapered fanged skulls!
# ---------------------------------------------------------------------------

def build_boss_hydra():
    clear_scene()
    obsidian = make_textured_pbr_material("HydraScorchedObsidian", "obsidian", "#b2bcd4", metallic=0.68, roughness_scale=0.90, normal_strength=1.55, uv_scale=0.25)
    dark_iron = make_textured_pbr_material("HydraForgedIron", "cliff_rock", "#867a90", metallic=0.60, roughness_scale=0.86, normal_strength=1.45, uv_scale=0.28)
    horns = make_textured_pbr_material("HydraBoneGold", "titanium", "#d8ab6a", metallic=0.82, roughness_scale=0.76, normal_strength=1.1, uv_scale=0.5)
    magma = make_accent_material("AccentGlow", "#ff845c", metallic=0.05, roughness=0.14, emissive_hex="#ff3044", emissive_strength=3.6)

    # Lean hunched biomechanical spine + open obsidian ribcage encasing recessed furnace core!
    spine_pts = [(0, -3.2, -0.4), (0, -1.2, 0.6), (0, 0.9, 1.1), (0, 2.4, 0.8)]
    make_lofted_tube("DorsalSpine", spine_pts, [0.95, 1.25, 1.32, 0.95], segs=10, mat=obsidian)
    # Recessed fractured magma furnace tucked *inside* the dark ribcage + dorsal plasma ridge
    make_uv_sphere("RecessedFurnaceCore", 1.48, 14, 10, magma, loc=(0, 0.2, 0.15), scale=(0.92, 1.55, 0.92))
    dorsal_vein = [(0, -2.6, 0.45), (0, -0.8, 1.52), (0, 1.0, 1.95), (0, 2.2, 1.55)]
    make_lofted_tube("DorsalPlasmaVein", dorsal_vein, [0.16, 0.24, 0.26, 0.18], segs=7, mat=magma)
    # 6 pairs of curved armored rib-arches framing the furnace
    for i in range(6):
        ry = -1.6 + i * 0.72
        rr = 2.05 - abs(i - 2.5) * 0.22
        for side in (-1, 1):
            rpts = [(side * 0.4, ry, 0.95), (side * rr, ry + 0.15, 0.15), (side * rr * 0.55, ry + 0.35, -1.25)]
            make_lofted_tube(f"Rib_{i}_{side}", rpts, [0.34, 0.26, 0.16], segs=7, mat=obsidian)
        # Dorsal razor spine ridge with bronze tip
        make_cylinder(f"DorsalFin_{i}", 0.28, 0.04, 1.75, 5, horns if i % 2 == 0 else dark_iron, loc=(0, ry, 1.92), rot=(math.radians(-26), 0, 0))

    # Three S-curved scute-armored necks ending in tapered angular predatory viper-dragon skulls!
    head_specs = [(0.0, 2.2, 4.4, 5.8), (-3.8, 1.5, 2.7, 4.9), (3.8, 1.5, 2.7, 4.9)]
    for idx, (hx, y_mid, z_top, y_tip) in enumerate(head_specs):
        npts = [(hx * 0.22, 1.4, 0.9), (hx * 0.65, y_mid + 1.0, z_top * 0.68), (hx * 0.95, y_tip - 0.9, z_top), (hx, y_tip, z_top - 0.3)]
        make_lofted_tube(f"Neck_{idx}", npts, [0.82, 0.62, 0.48, 0.40], segs=9, mat=obsidian)
        # Glowing magma plasma vein riding along the top of each hydra neck
        vpts = [(p[0], p[1] - 0.12, p[2] + 0.42) for p in npts]
        make_lofted_tube(f"NeckVein_{idx}", vpts, [0.14, 0.12, 0.10, 0.08], segs=6, mat=magma)
        # Tapered predatory angular dragon skull (NOT a rectangular brick!)
        skull_pts = [(hx, y_tip - 0.3, z_top - 0.25), (hx, y_tip + 0.85, z_top - 0.25), (hx, y_tip + 2.35, z_top - 0.52)]
        make_lofted_tube(f"DragonSkull_{idx}", skull_pts, [0.68, 0.58, 0.18], segs=6, mat=obsidian, squash_x=1.25)
        jaw_pts = [(hx, y_tip - 0.1, z_top - 0.82), (hx, y_tip + 1.05, z_top - 0.98), (hx, y_tip + 2.15, z_top - 0.92)]
        make_lofted_tube(f"DragonJaw_{idx}", jaw_pts, [0.46, 0.36, 0.14], segs=6, mat=dark_iron, squash_x=1.15)
        # Recessed molten throat core + narrow glowing slit eyes + swept curved horns
        make_box(f"FurnaceMaw_{idx}", (0.52, 1.25, 0.26), magma, loc=(hx, y_tip + 0.95, z_top - 0.64), bevel=0.03)
        for es in (-1, 1):
            make_box(f"EyeSlit_{idx}_{es}", (0.16, 0.40, 0.14), magma, loc=(hx + es * 0.48, y_tip + 0.92, z_top - 0.14), rot=(0, 0, es * math.radians(-16)), bevel=0.01)
            hpts = [(hx + es * 0.45, y_tip - 0.1, z_top + 0.15), (hx + es * 0.95, y_tip - 1.1, z_top + 0.95), (hx + es * 1.25, y_tip - 2.2, z_top + 1.35)]
            make_lofted_tube(f"SweptHorn_{idx}_{es}", hpts, [0.24, 0.15, 0.04], segs=6, mat=horns)

    # Skeletal 4-Finger Wyvern Wings spanning thin notched dark membranes + bronze leading spars!
    for side in (-1, 1):
        arm_pts = [(side * 1.4, 0.2, 0.8), (side * 5.2, -0.8, 3.6), (side * 9.8, -2.4, 2.2)]
        make_lofted_tube(f"WingArm_{side}", arm_pts, [0.45, 0.32, 0.14], segs=7, mat=obsidian)
        spar_pts = [(p[0], p[1] + 0.18, p[2] + 0.22) for p in arm_pts]
        make_lofted_tube(f"WingSpar_{side}", spar_pts, [0.14, 0.11, 0.06], segs=6, mat=horns)
        finger_tips = [
            (side * 10.6, -4.2, -0.4),
            (side * 8.4,  -4.8, -1.8),
            (side * 5.6,  -4.2, -2.0),
        ]
        for f_i, ftip in enumerate(finger_tips):
            make_lofted_tube(f"WingFinger_{side}_{f_i}", [arm_pts[1], ftip], [0.20, 0.06], segs=6, mat=dark_iron)
        # Tapered notched thin wing membrane
        mpts = [(side * 1.8, -0.2), (side * 5.2, -0.9), (side * 9.6, -2.4), (side * 8.2, -4.6), (side * 5.4, -3.9), (side * 2.2, -2.4)]
        if side < 0:
            mpts = list(reversed(mpts))
        make_extruded_polygon(f"WingMembrane_{side}", mpts, 0.06, dark_iron, loc=(0, 0, 0.9), rot=(math.radians(24), side * math.radians(-18), 0), bevel=0.01)

    # Segmented armored whip tail with barbed bronze stinger
    tpts = [(0, -3.0, -0.4), (0.3, -5.8, -1.3), (-0.5, -8.8, -0.6), (0.2, -11.4, 0.9)]
    make_lofted_tube("HydraTail", tpts, [0.95, 0.65, 0.36, 0.08], segs=8, mat=obsidian)
    make_cylinder("TailStinger", 0.24, 0.03, 1.8, 6, horns, loc=(0.2, -11.6, 1.3), rot=(math.radians(-42), 0, 0))

    export_glb("boss_hydra.glb")


# ---------------------------------------------------------------------------
# ASSET 8: Volcanic Basalt "偏差巨像" Titan Colossus (boss_titan.glb)
# Directly echoing Concept Image 3's dark volcanic stone colossus!
# ---------------------------------------------------------------------------

def build_boss_titan():
    clear_scene()
    basalt = make_textured_pbr_material("VolcanicBasaltPlate", "cliff_rock", "#96a2b6", metallic=0.28, roughness_scale=0.96, normal_strength=1.7, uv_scale=0.22)
    iron = make_textured_pbr_material("TitanForgedIron", "obsidian", "#b2bcd0", metallic=0.74, roughness_scale=0.86, normal_strength=1.4, uv_scale=0.26)
    bronze = make_textured_pbr_material("TarnishedBronze", "titanium", "#d8a862", metallic=0.86, roughness_scale=0.74, normal_strength=1.15, uv_scale=0.32)
    magma = make_accent_material("AccentGlow", "#ffbe58", metallic=0.05, roughness=0.14, emissive_hex="#ff7818", emissive_strength=3.8)

    # Monolithic hunched trapezoidal obsidian-basalt upper carapace (NOT a Lego cube!)
    torso_pts = [(0, 0, -1.6), (0, 0.1, 0.8), (0, 0.35, 3.4), (0, -0.1, 4.6)]
    make_lofted_tube("TitanTorsoMass", torso_pts, [1.85, 2.75, 3.15, 2.15], segs=8, mat=basalt, squash_x=1.22)
    # Recessed magma furnace fissures on BOTH chest AND rear dorsal spine (360-deg readability!)
    make_box("ChestMagmaCore", (1.35, 0.68, 2.25), magma, loc=(0, 2.18, 1.55), bevel=0.06)
    for vi in range(3):
        make_box(f"DorsalReactorVent_{vi}", (1.65 - vi * 0.24, 0.45, 0.44), magma, loc=(0, -2.55, 0.55 + vi * 1.12), bevel=0.05)
        make_box(f"DorsalBronzeFrame_{vi}", (1.92 - vi * 0.24, 0.56, 0.18), bronze, loc=(0, -2.62, 0.85 + vi * 1.12), bevel=0.03)
    for side in (-1, 1):
        make_box(f"ChestPlate_{side}", (1.75, 1.15, 2.75), iron, loc=(side * 1.48, 2.12, 1.72), rot=(0, 0, side * math.radians(-18)), bevel=0.12)
        make_box(f"BronzeBand_{side}", (1.96, 1.28, 0.34), bronze, loc=(side * 1.45, 2.15, 2.45), rot=(0, 0, side * math.radians(-18)), bevel=0.04)

    # Huge hunched spiked basalt shoulder carapaces + glowing forge vents + heavy articulated siege arms
    for side in (-1, 1):
        make_box(f"ShoulderCarapace_{side}", (2.65, 2.95, 2.45), basalt, loc=(side * 3.85, 0.0, 3.15), rot=(0, side * math.radians(16), 0), bevel=0.22)
        make_box(f"ShoulderTrim_{side}", (2.82, 0.55, 2.60), bronze, loc=(side * 3.85, 0.0, 3.22), rot=(0, side * math.radians(16), 0), bevel=0.06)
        make_box(f"ShoulderMagmaVent_{side}", (0.45, 1.85, 0.48), magma, loc=(side * 5.05, 0.0, 3.05), rot=(0, side * math.radians(16), 0), bevel=0.04)
        for sp in range(3):
            make_cylinder(f"CragHorn_{side}_{sp}", 0.42, 0.05, 2.6 - sp * 0.3, 6, bronze if sp == 1 else iron, loc=(side * (3.8 + sp * 0.45), -0.6 + sp * 0.6, 4.95), rot=(math.radians(-14 + sp * 12), side * math.radians(24), 0))
        apts = [(side * 3.95, 0.1, 2.1), (side * 4.85, 0.95, -0.35), (side * 4.05, 2.85, -1.65)]
        make_lofted_tube(f"Arm_{side}", apts, [1.08, 0.94, 0.88], segs=8, mat=basalt)
        make_box(f"SiegeGauntlet_{side}", (1.85, 2.35, 1.85), iron, loc=(side * 3.95, 3.35, -1.85), bevel=0.16)
        make_box(f"GauntletBronzeCuff_{side}", (2.02, 0.42, 2.02), bronze, loc=(side * 3.95, 2.45, -1.85), bevel=0.05)
        make_box(f"KnuckleFissure_{side}", (1.42, 0.30, 0.38), magma, loc=(side * 3.95, 4.48, -1.85), bevel=0.03)

    # Chained iron waist & massive basalt pillar legs with bronze knee shields
    make_cylinder("WaistCore", 1.75, 2.15, 1.55, 8, iron, loc=(0, 0, -1.85))
    make_torus("WaistBelt", 2.05, 0.22, 20, 8, bronze, loc=(0, 0, -1.55))
    for side in (-1, 1):
        lpts = [(side * 1.45, 0, -2.3), (side * 1.82, 0.45, -4.5), (side * 1.92, -0.1, -6.7)]
        make_lofted_tube(f"Leg_{side}", lpts, [1.15, 0.96, 1.08], segs=8, mat=basalt)
        make_box(f"GreaveArmor_{side}", (1.55, 1.85, 2.35), iron, loc=(side * 1.92, 0.45, -5.3), bevel=0.14)
        make_box(f"KneeBronze_{side}", (1.28, 0.42, 0.95), bronze, loc=(side * 1.92, 1.32, -4.45), bevel=0.06)

    # Hollow Furnace Helm with cracked tarnished-bronze blindfold visor ("Blind Architect" lore!)
    make_box("TitanHelm", (1.75, 1.95, 2.15), basalt, loc=(0, 0.55, 4.75), bevel=0.18)
    make_box("BlindfoldVisor", (1.96, 0.48, 0.56), bronze, loc=(0, 1.42, 4.88), bevel=0.05)
    make_box("MoltenSlit", (1.52, 0.18, 0.18), magma, loc=(0, 1.64, 4.88), bevel=0.02)
    for es in (-1, 1):
        make_cylinder(f"HelmHorn_{es}", 0.38, 0.04, 3.1, 6, bronze, loc=(es * 1.38, 0.15, 6.05), rot=(math.radians(-24), es * math.radians(30), 0))

    # Brushed bronze gyro arc + luminous molten energy arc behind back!
    make_torus("TitanBronzeArc", 5.8, 0.22, 42, 8, bronze, loc=(0, -1.9, 2.6), rot=(math.radians(90), 0, 0))
    make_torus("TitanMagmaArc", 5.35, 0.09, 42, 6, magma, loc=(0, -1.9, 2.6), rot=(math.radians(90), 0, 0))

    export_glb("boss_titan.glb")


# ---------------------------------------------------------------------------
# ASSET 9: Cosmic Eldritch "过拟合幽灵" Sovereign Boss (boss_overlord.glb)
# Directly echoing Concept Image 3's dark obsidian-violet spectral entity!
# ---------------------------------------------------------------------------

def build_boss_overlord():
    clear_scene()
    void_obsidian = make_textured_pbr_material("OverlordVoidObsidian", "obsidian", "#a49ec8", metallic=0.76, roughness_scale=0.84, normal_strength=1.55, uv_scale=0.25)
    dark_bronze = make_textured_pbr_material("OverlordDarkBronze", "titanium", "#cfa468", metallic=0.88, roughness_scale=0.76, normal_strength=1.1, uv_scale=0.35)
    black_hole = make_accent_material("EventHorizonCore", "#050210", metallic=0.1, roughness=0.04)
    violet_edge = make_accent_material("AccentGlow", "#e2b8ff", metallic=0.1, roughness=0.12, emissive_hex="#a848ff", emissive_strength=3.8)

    # Pitch-black Event Horizon Singularity Core ringed by dual violet lensing halos!
    make_uv_sphere("BlackHoleCore", 1.72, 22, 16, black_hole, loc=(0, 0, 1.0))
    make_torus("LensingHaloA", 2.02, 0.12, 42, 8, violet_edge, loc=(0, 0, 1.0), rot=(math.radians(82), 0, 0))
    make_torus("LensingHaloB", 2.28, 0.075, 42, 6, violet_edge, loc=(0, 0, 1.0), rot=(math.radians(18), math.radians(65), 0))

    # Tattered floating obsidian rib-shroud with bronze accent collars framing the dark singularity
    for i in range(4):
        mat_rib = dark_bronze if i in (1, 3) else void_obsidian
        make_torus(f"ObsidianRib_{i}", 2.78 - i * 0.22, 0.22, 18, 8, mat_rib, loc=(0, -0.1, -0.5 + i * 1.15), rot=(math.radians(14), 0, 0))

    # Faceted angular wraith helm + tall gothic shattered cathedral crown
    make_cylinder("WraithHelm", 1.08, 0.56, 2.45, 6, void_obsidian, loc=(0, 0.25, 4.35))
    make_torus("WraithCrownBand", 0.96, 0.10, 18, 8, dark_bronze, loc=(0, 0.22, 4.95))
    for es in (-1, 1):
        make_box(f"WraithEyeSlit_{es}", (0.48, 0.16, 0.13), violet_edge, loc=(es * 0.34, 1.02, 4.35), rot=(0, 0, es * math.radians(-20)), bevel=0.015)
    for k in range(5):
        ang = -0.9 + k * 0.45
        make_cylinder(f"GothicCrownSpire_{k}", 0.22, 0.025, 2.9 + (1.3 if k == 2 else 0.0), 6, dark_bronze if k in (1, 2, 3) else void_obsidian, loc=(math.sin(ang) * 1.02, math.cos(ang) * 0.42 - 0.1, 5.85), rot=(math.radians(-16), math.sin(ang) * math.radians(24), 0))

    # Clawed spectral arms + 6 Tapered Gothic-Obelisk Monolith Swords (NOT plain rectangular boxes!)
    for side in (-1, 1):
        apts = [(side * 2.2, 0.0, 2.5), (side * 4.5, 1.3, 1.6), (side * 5.2, 3.3, 0.4), (side * 3.8, 4.9, -0.6)]
        make_lofted_tube(f"ClawedArm_{side}", apts, [0.74, 0.52, 0.38, 0.12], segs=8, mat=void_obsidian)
        for b in range(3):
            z_off = 3.8 - b * 1.95
            x_off = side * (5.0 + b * 1.05)
            spts = [
                (x_off, -1.8 - b * 0.4, z_off - 2.6),
                (x_off, -1.6 - b * 0.4, z_off),
                (x_off, -1.4 - b * 0.4, z_off + 2.8 - b * 0.3),
            ]
            make_lofted_tube(f"GothicSword_{side}_{b}", spts, [0.14, 0.65, 0.04], segs=4, mat=void_obsidian, squash_x=0.45)
            make_box(f"SwordEdgeSeam_{side}_{b}", (0.10, 0.15, 3.8 - b * 0.4), violet_edge, loc=(x_off, -0.98 - b * 0.4, z_off), rot=(math.radians(10), 0, 0), bevel=0.01)

    # 6 Swirling torn void-cloth ribbon tendrils below
    for t in range(6):
        a = (t / 6.0) * math.tau
        tpts = [
            (math.cos(a) * 1.35, math.sin(a) * 1.35, -1.0),
            (math.cos(a + 0.9) * 1.85, math.sin(a + 0.9) * 1.85, -3.6),
            (math.cos(a + 2.1) * 0.75, math.sin(a + 2.1) * 0.75, -6.8),
        ]
        make_lofted_tube(f"VoidTendril_{t}", tpts, [0.46, 0.28, 0.06], segs=6, mat=void_obsidian)

    # Engraved dark-bronze & obsidian Dyson astrolabe rings with luminous violet inner seam
    make_torus("EntropyDysonA", 6.9, 0.20, 48, 10, dark_bronze, loc=(0, 0, 1.0), rot=(math.radians(68), math.radians(18), 0))
    make_torus("EntropyDysonB", 5.6, 0.15, 42, 8, void_obsidian, loc=(0, 0, 1.0), rot=(math.radians(-52), math.radians(32), 0))
    make_torus("EntropySeam", 6.9, 0.075, 48, 6, violet_edge, loc=(0, 0, 1.0), rot=(math.radians(68), math.radians(18), 0))

    export_glb("boss_overlord.glb")


# ---------------------------------------------------------------------------
# Save editable showcase .blend importing all 9 PBR-textured .glb assets
# ---------------------------------------------------------------------------

def build_showcase_blend():
    clear_scene()
    assets = [
        ("vanguard_ship.glb",        (0, 0, 2.5)),
        ("cyber_mentor.glb",         (8, 0, 0)),
        ("alpine_pine.glb",          (14, 0, 0)),
        ("tree_of_knowledge.glb",    (24, 0, 0)),
        ("grand_citadel.glb",        (48, 0, 0)),
        ("floating_island_rock.glb", (80, 0, 18)),
        ("boss_hydra.glb",           (-18, 0, 5)),
        ("boss_titan.glb",           (-38, 0, 7)),
        ("boss_overlord.glb",        (-58, 0, 7)),
    ]
    for fname, loc in assets:
        path = os.path.join(OUT_DIR, fname)
        if os.path.exists(path):
            before = set(bpy.context.scene.objects)
            bpy.ops.import_scene.gltf(filepath=path)
            after = set(bpy.context.scene.objects) - before
            for obj in after:
                if obj.parent is None:
                    obj.location = Vector(obj.location) + Vector(loc)
    blend_path = os.path.join(SCRIPT_DIR, "neural_odyssey_assets.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[BLENDER SHOWCASE] Saved editable PBR showcase scene -> {blend_path}")


def main():
    print(f"[BLENDER 5.0 PBR FACTORY] Blender {bpy.app.version_string} -> generating 512px PBR textures...")
    generate_all_pbr_textures()
    build_vanguard_ship()
    build_grand_citadel()
    build_tree_of_knowledge()
    build_floating_island_rock()
    build_alpine_pine()
    build_cyber_mentor()
    build_boss_hydra()
    build_boss_titan()
    build_boss_overlord()
    build_showcase_blend()
    print("[BLENDER 5.0 PBR FACTORY] All 9 textured AAA .glb assets & showcase .blend built successfully!")


if __name__ == "__main__":
    main()
