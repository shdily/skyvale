"""
Core Blender 5.3 MeshPart sculpting engine, Textured MaterialLib, Armature/NLA builder,
and glTF 2.0 (.glb) exporter for Qinglan Chronicles Phase 2.

Coordinate Convention (Blender -> glTF/Godot with export_yup=True):
  - Blender +Y (Front) -> Godot -Z (Native Godot Forward)
  - Blender +X (Right) -> Godot +X (Native Godot Right)
  - Blender +Z (Up)    -> Godot +Y (Native Godot Up)
  - Grounded Origin    -> (0, 0, 0) at feet/base (Y = 0 in Godot)
"""

import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector, Matrix, Euler

OUTPUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "godot", "assets", "models")
)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


class MaterialLib:
    """Creates Principled BSDF materials with embedded hand-painted Image Textures."""

    def __init__(self):
        self._cache = {}

    def get(
        self,
        name,
        color_hex="#FFFFFF",
        roughness=0.68,
        metallic=0.0,
        specular=0.32,
        emission_hex=None,
        emission_strength=0.0,
        coat=0.0,
        alpha=1.0,
        image=None,
        emission_image=None,
        double_sided=False,
        alpha_cutoff=None,
    ):
        if name in self._cache:
            return self._cache[name]
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")

        tex = None
        if image is not None:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = image
            tex.interpolation = "Linear"
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = hex_rgba(color_hex, alpha)

        if alpha_cutoff is not None and tex is not None:
            # Exports native glTF 2.0 alphaMode="MASK" + alphaCutoff in Blender 5.3!
            mnode = nt.nodes.new("ShaderNodeMath")
            mnode.operation = "GREATER_THAN"
            mnode.inputs[1].default_value = float(alpha_cutoff)
            nt.links.new(tex.outputs["Alpha"], mnode.inputs[0])
            nt.links.new(mnode.outputs["Value"], bsdf.inputs["Alpha"])
            double_sided = True

        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = specular
        if "Coat Weight" in bsdf.inputs and coat > 0.0:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.14

        if emission_image is not None and emission_strength > 0.0:
            etex = nt.nodes.new("ShaderNodeTexImage")
            etex.image = emission_image
            nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif emission_hex and emission_strength > 0.0:
            bsdf.inputs["Emission Color"].default_value = hex_rgba(emission_hex, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength

        if alpha < 0.999:
            bsdf.inputs["Alpha"].default_value = alpha
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"

        mat.use_backface_culling = not double_sided
        self._cache[name] = mat
        return mat


def _remap_uv(u, v, uv_rect):
    if uv_rect is None:
        return (u, v)
    u0, v0, u1, v1 = uv_rect
    return (u0 + (u1 - u0) * max(0.0, min(1.0, u)), v0 + (v1 - v0) * max(0.0, min(1.0, v)))


class MeshPart:
    """Collects geometry with per-face material indices, UV atlas rects, and per-vertex bone weights."""

    def __init__(self, name="Mesh"):
        self.name = name
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")
        self.materials = []
        self._mat_index = {}
        self._vert_weights = []
        self.w_layer = self.bm.verts.layers.int.new("w_idx")

    def mat_idx(self, mat):
        key = mat.name
        if key not in self._mat_index:
            self._mat_index[key] = len(self.materials)
            self.materials.append(mat)
        return self._mat_index[key]

    def _register_verts(self, verts, weights):
        for v in verts:
            w = weights(v.co) if callable(weights) else (dict(weights) if weights else {})
            idx = len(self._vert_weights)
            self._vert_weights.append(w)
            v[self.w_layer] = idx

    def _set_faces_mat(self, faces, mat, smooth=True):
        m_idx = self.mat_idx(mat)
        for f in faces:
            f.material_index = m_idx
            f.smooth = smooth

    def add_loft(
        self,
        rings,
        mat,
        weights=None,
        segments=14,
        cap_start=True,
        cap_end=True,
        smooth=True,
        uv_rect=None,
    ):
        ring_verts = []
        all_verts = []
        n_rings = len(rings)

        for r in rings:
            pos = Vector(r["pos"])
            rx = r.get("rx", 0.1)
            ry = r.get("ry", rx)
            rot = Euler(r.get("rot", (0.0, 0.0, 0.0)), "XYZ").to_matrix()
            sp = r.get("super_p", 2.0)
            f_sc = r.get("front_scale", 1.0)
            b_sc = r.get("back_scale", 1.0)
            scallop = r.get("scallop", 0.0)
            scallop_freq = r.get("scallop_freq", 6)

            verts = []
            for si in range(segments):
                ang = (2.0 * math.pi * si) / segments
                ca, sa = math.cos(ang), math.sin(ang)
                if sp != 2.0:
                    exp = 2.0 / sp
                    cx = math.copysign(abs(ca) ** exp, ca)
                    cy = math.copysign(abs(sa) ** exp, sa)
                else:
                    cx, cy = ca, sa
                rad_mod = 1.0 + scallop * math.sin(ang * scallop_freq)
                lx = cx * rx * rad_mod
                ly = cy * ry * rad_mod * (f_sc if cy >= 0 else b_sc)
                v = self.bm.verts.new(pos + rot @ Vector((lx, ly, 0.0)))
                verts.append(v)
                all_verts.append(v)
            ring_verts.append(verts)

        faces = []
        for ri in range(n_rings - 1):
            v0 = ring_verts[ri]
            v1 = ring_verts[ri + 1]
            v_lo = ri / max(1, n_rings - 1)
            v_hi = (ri + 1) / max(1, n_rings - 1)
            for si in range(segments):
                sn = (si + 1) % segments
                try:
                    f = self.bm.faces.new((v0[si], v0[sn], v1[sn], v1[si]))
                    u0 = si / segments
                    u1 = (si + 1) / segments
                    uvs = [
                        _remap_uv(u0, v_lo, uv_rect),
                        _remap_uv(u1, v_lo, uv_rect),
                        _remap_uv(u1, v_hi, uv_rect),
                        _remap_uv(u0, v_hi, uv_rect),
                    ]
                    for lp, uv in zip(f.loops, uvs):
                        lp[self.uv_layer].uv = uv
                    faces.append(f)
                except ValueError:
                    pass

        if cap_start and len(ring_verts[0]) >= 3:
            c0 = Vector(rings[0]["pos"])
            rot0 = Euler(rings[0].get("rot", (0.0, 0.0, 0.0)), "XYZ").to_matrix()
            cap_off = rings[0].get("cap_offset", 0.0)
            cv = self.bm.verts.new(c0 + rot0 @ Vector((0.0, 0.0, -cap_off)))
            all_verts.append(cv)
            v0 = ring_verts[0]
            for si in range(segments):
                sn = (si + 1) % segments
                try:
                    f = self.bm.faces.new((cv, v0[sn], v0[si]))
                    for lp in f.loops:
                        lp[self.uv_layer].uv = _remap_uv(0.5, 0.02, uv_rect)
                    faces.append(f)
                except ValueError:
                    pass

        if cap_end and len(ring_verts[-1]) >= 3:
            c1 = Vector(rings[-1]["pos"])
            rot1 = Euler(rings[-1].get("rot", (0.0, 0.0, 0.0)), "XYZ").to_matrix()
            cap_off = rings[-1].get("cap_offset", 0.0)
            cv = self.bm.verts.new(c1 + rot1 @ Vector((0.0, 0.0, cap_off)))
            all_verts.append(cv)
            v1 = ring_verts[-1]
            for si in range(segments):
                sn = (si + 1) % segments
                try:
                    f = self.bm.faces.new((cv, v1[si], v1[sn]))
                    for lp in f.loops:
                        lp[self.uv_layer].uv = _remap_uv(0.5, 0.98, uv_rect)
                    faces.append(f)
                except ValueError:
                    pass

        self._register_verts(all_verts, weights)
        self._set_faces_mat(faces, mat, smooth=smooth)
        return all_verts, faces

    def add_sphere(
        self,
        center,
        scale=(0.1, 0.1, 0.1),
        mat=None,
        weights=None,
        u_segs=16,
        v_rings=12,
        rot=(0.0, 0.0, 0.0),
        deform_fn=None,
        smooth=True,
        uv_rect=None,
    ):
        c = Vector(center)
        sx, sy, sz = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
        rot_m = Euler(rot, "XYZ").to_matrix()
        verts_grid = []
        all_verts = []

        def _make_pt(nx, ny, nz):
            p = Vector((nx * sx, ny * sy, nz * sz))
            if deform_fn is not None:
                p = deform_fn(p, Vector((nx, ny, nz)))
            v = self.bm.verts.new(c + rot_m @ p)
            all_verts.append(v)
            return v

        top_v = _make_pt(0.0, 0.0, 1.0)
        for ri in range(1, v_rings):
            phi = math.pi * ri / v_rings
            sp, cp = math.sin(phi), math.cos(phi)
            row = []
            for si in range(u_segs):
                th = 2.0 * math.pi * si / u_segs
                row.append(_make_pt(sp * math.cos(th), sp * math.sin(th), cp))
            verts_grid.append(row)
        bot_v = _make_pt(0.0, 0.0, -1.0)

        faces = []
        first_row = verts_grid[0]
        for si in range(u_segs):
            sn = (si + 1) % u_segs
            f = self.bm.faces.new((top_v, first_row[si], first_row[sn]))
            for lp in f.loops:
                lp[self.uv_layer].uv = _remap_uv(si / u_segs, 1.0, uv_rect)
            faces.append(f)

        for ri in range(len(verts_grid) - 1):
            r0 = verts_grid[ri]
            r1 = verts_grid[ri + 1]
            v_hi = 1.0 - (ri + 1) / v_rings
            v_lo = 1.0 - (ri + 2) / v_rings
            for si in range(u_segs):
                sn = (si + 1) % u_segs
                f = self.bm.faces.new((r0[si], r1[si], r1[sn], r0[sn]))
                u0 = si / u_segs
                u1 = (si + 1) / u_segs
                uvs = [
                    _remap_uv(u0, v_hi, uv_rect),
                    _remap_uv(u0, v_lo, uv_rect),
                    _remap_uv(u1, v_lo, uv_rect),
                    _remap_uv(u1, v_hi, uv_rect),
                ]
                for lp, uv in zip(f.loops, uvs):
                    lp[self.uv_layer].uv = uv
                faces.append(f)

        last_row = verts_grid[-1]
        for si in range(u_segs):
            sn = (si + 1) % u_segs
            f = self.bm.faces.new((bot_v, last_row[sn], last_row[si]))
            for lp in f.loops:
                lp[self.uv_layer].uv = _remap_uv(si / u_segs, 0.0, uv_rect)
            faces.append(f)

        self._register_verts(all_verts, weights)
        self._set_faces_mat(faces, mat, smooth=smooth)
        return all_verts, faces

    def add_icosphere(
        self,
        center,
        scale=(1.0, 1.0, 1.0),
        subdivisions=2,
        mat=None,
        weights=None,
        rot=(0.0, 0.0, 0.0),
        deform_fn=None,
        smooth=True,
        uv_rect=None,
    ):
        ret = bmesh.ops.create_icosphere(self.bm, subdivisions=subdivisions, radius=1.0)
        verts = ret["verts"]
        c = Vector(center)
        sx, sy, sz = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
        rot_m = Euler(rot, "XYZ").to_matrix()

        vert_set = set(verts)
        for v in verts:
            n = v.co.copy()
            p = Vector((n.x * sx, n.y * sy, n.z * sz))
            if deform_fn is not None:
                p = deform_fn(p, n)
            v.co = c + rot_m @ p

        faces = [f for f in self.bm.faces if all(v in vert_set for v in f.verts)]
        for f in faces:
            for lp in f.loops:
                co = lp.vert.co - c
                u = (math.atan2(co.y, co.x) / (2.0 * math.pi)) + 0.5
                vv = (co.z / max(0.001, sz)) * 0.5 + 0.5
                lp[self.uv_layer].uv = _remap_uv(u, max(0.0, min(1.0, vv)), uv_rect)

        self._register_verts(verts, weights)
        self._set_faces_mat(faces, mat, smooth=smooth)
        return verts, faces

    def add_box(
        self,
        center,
        size=(1.0, 1.0, 1.0),
        mat=None,
        weights=None,
        rot=(0.0, 0.0, 0.0),
        bevel=0.0,
        smooth=False,
        uv_rect=None,
        uv_scale=0.35,
    ):
        sx, sy, sz = size
        c_vec = Vector(center)
        rot_m = Euler(rot, "XYZ").to_matrix()
        mat_xform = Matrix.Translation(c_vec) @ rot_m.to_4x4() @ Matrix.Diagonal((sx, sy, sz, 1.0))
        ret = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mat_xform)
        verts = ret["verts"]
        vert_set = set(verts)
        faces = [f for f in self.bm.faces if all(v in vert_set for v in f.verts)]

        if bevel > 0.0:
            edges = list({e for f in faces for e in f.edges})
            bev = bmesh.ops.bevel(
                self.bm,
                geom=edges,
                offset=bevel,
                segments=1,
                affect="EDGES",
                clamp_overlap=True,
            )
            new_verts = set(bev["verts"]) | vert_set
            verts = [v for v in new_verts if v.is_valid]
            vert_set = set(verts)
            faces = [f for f in self.bm.faces if f.is_valid and all(v in vert_set for v in f.verts)]

        inv_rot = rot_m.transposed()
        for f in faces:
            ln = inv_rot @ f.normal
            for lp in f.loops:
                lco = inv_rot @ (lp.vert.co - c_vec)
                if abs(ln.z) > 0.7:
                    u = (lco.x / max(0.01, sx)) + 0.5
                    vv = (lco.y / max(0.01, sy)) + 0.5
                elif abs(ln.x) > 0.7:
                    u = (lco.y / max(0.01, sy)) + 0.5
                    vv = (lco.z / max(0.01, sz)) + 0.5
                else:
                    u = (lco.x / max(0.01, sx)) + 0.5
                    vv = (lco.z / max(0.01, sz)) + 0.5
                if uv_rect is not None:
                    lp[self.uv_layer].uv = _remap_uv(u, vv, uv_rect)
                else:
                    lp[self.uv_layer].uv = (u * uv_scale * max(sx, sy), vv * uv_scale * max(sy, sz))

        self._register_verts(verts, weights)
        self._set_faces_mat(faces, mat, smooth=smooth)
        return verts, faces

    def add_curved_strand(
        self,
        points,
        widths,
        thicknesses,
        mat,
        weights=None,
        camber=0.25,
        profile_segs=6,
        smooth=True,
        uv_rect=None,
    ):
        n = len(points)
        pts = [Vector(p) for p in points]
        ring_verts = []
        all_verts = []
        up_ref = Vector((0.0, 0.0, 1.0))
        prev_side = None

        for i in range(n):
            if i == 0:
                tang = (pts[1] - pts[0]).normalized()
            elif i == n - 1:
                tang = (pts[-1] - pts[-2]).normalized()
            else:
                tang = (pts[i + 1] - pts[i - 1]).normalized()
            ref = Vector((0.0, 1.0, 0.0)) if abs(tang.dot(up_ref)) > 0.94 else up_ref
            side = tang.cross(ref).normalized()
            if prev_side is not None and side.dot(prev_side) < 0:
                side = -side
            prev_side = side
            normal = side.cross(tang).normalized()

            w = widths[i]
            t = thicknesses[i]
            ring = []
            for si in range(profile_segs):
                ang = (2.0 * math.pi * si) / profile_segs
                ca, sa = math.cos(ang), math.sin(ang)
                arch = camber * (1.0 - ca * ca) * t
                v = self.bm.verts.new(pts[i] + side * (ca * w) + normal * (sa * t + arch))
                ring.append(v)
                all_verts.append(v)
            ring_verts.append(ring)

        faces = []
        for i in range(n - 1):
            r0, r1 = ring_verts[i], ring_verts[i + 1]
            v0_uv = i / max(1, n - 1)
            v1_uv = (i + 1) / max(1, n - 1)
            for si in range(profile_segs):
                sn = (si + 1) % profile_segs
                try:
                    f = self.bm.faces.new((r0[si], r0[sn], r1[sn], r1[si]))
                    u0, u1 = si / profile_segs, (si + 1) / profile_segs
                    uvs = [
                        _remap_uv(u0, v0_uv, uv_rect),
                        _remap_uv(u1, v0_uv, uv_rect),
                        _remap_uv(u1, v1_uv, uv_rect),
                        _remap_uv(u0, v1_uv, uv_rect),
                    ]
                    for lp, uv in zip(f.loops, uvs):
                        lp[self.uv_layer].uv = uv
                    faces.append(f)
                except ValueError:
                    pass

        tip_dir = (pts[-1] - pts[-2]).normalized()
        tip_v = self.bm.verts.new(pts[-1] + tip_dir * max(0.008, widths[-1] * 0.75))
        all_verts.append(tip_v)
        last_r = ring_verts[-1]
        for si in range(profile_segs):
            sn = (si + 1) % profile_segs
            try:
                f = self.bm.faces.new((last_r[si], last_r[sn], tip_v))
                for lp in f.loops:
                    lp[self.uv_layer].uv = _remap_uv(0.5, 1.0, uv_rect)
                faces.append(f)
            except ValueError:
                pass

        base_v = self.bm.verts.new(pts[0])
        all_verts.append(base_v)
        first_r = ring_verts[0]
        for si in range(profile_segs):
            sn = (si + 1) % profile_segs
            try:
                f = self.bm.faces.new((base_v, first_r[sn], first_r[si]))
                for lp in f.loops:
                    lp[self.uv_layer].uv = _remap_uv(0.5, 0.0, uv_rect)
                faces.append(f)
            except ValueError:
                pass

        self._register_verts(all_verts, weights)
        self._set_faces_mat(faces, mat, smooth=smooth)
        return all_verts, faces

    def add_thick_sheet(
        self,
        grid_pts,
        thickness,
        mat,
        weights=None,
        trim_last_row_mat=None,
        smooth=True,
        uv_rect=None,
        trim_uv_rect=None,
    ):
        rows = len(grid_pts)
        cols = len(grid_pts[0])
        front_grid, back_grid, all_verts = [], [], []

        for r in range(rows):
            f_row, b_row = [], []
            for c in range(cols):
                p = Vector(grid_pts[r][c])
                r_prev, r_next = max(0, r - 1), min(rows - 1, r + 1)
                c_prev, c_next = max(0, c - 1), min(cols - 1, c + 1)
                dr = Vector(grid_pts[r_next][c]) - Vector(grid_pts[r_prev][c])
                dc = Vector(grid_pts[r][c_next]) - Vector(grid_pts[r][c_prev])
                n = dc.cross(dr)
                n = Vector((0.0, 1.0, 0.0)) if n.length < 1e-6 else n.normalized()
                vf = self.bm.verts.new(p + n * (thickness * 0.5))
                vb = self.bm.verts.new(p - n * (thickness * 0.5))
                f_row.append(vf)
                b_row.append(vb)
                all_verts.extend([vf, vb])
            front_grid.append(f_row)
            back_grid.append(b_row)

        main_faces, trim_faces = [], []
        for r in range(rows - 1):
            is_trim = (trim_last_row_mat is not None or trim_uv_rect is not None) and (r == rows - 2)
            rect = trim_uv_rect if (is_trim and trim_uv_rect is not None) else uv_rect
            target_list = trim_faces if (is_trim and trim_last_row_mat is not None) else main_faces
            v0 = 1.0 - r / max(1, rows - 1)
            v1 = 1.0 - (r + 1) / max(1, rows - 1)
            for c in range(cols - 1):
                u0 = c / max(1, cols - 1)
                u1 = (c + 1) / max(1, cols - 1)
                try:
                    ff = self.bm.faces.new(
                        (front_grid[r][c], front_grid[r][c + 1], front_grid[r + 1][c + 1], front_grid[r + 1][c])
                    )
                    bf = self.bm.faces.new(
                        (back_grid[r][c + 1], back_grid[r][c], back_grid[r + 1][c], back_grid[r + 1][c + 1])
                    )
                    for face in (ff, bf):
                        uvs = [
                            _remap_uv(u0, v0, rect),
                            _remap_uv(u1, v0, rect),
                            _remap_uv(u1, v1, rect),
                            _remap_uv(u0, v1, rect),
                        ]
                        for lp, uv in zip(face.loops, uvs):
                            lp[self.uv_layer].uv = uv
                        target_list.append(face)
                except ValueError:
                    pass

        # Perimeter stitch
        for c in range(cols - 1):
            try:
                f = self.bm.faces.new((front_grid[0][c + 1], front_grid[0][c], back_grid[0][c], back_grid[0][c + 1]))
                for lp in f.loops:
                    lp[self.uv_layer].uv = _remap_uv(0.5, 0.95, uv_rect)
                main_faces.append(f)
            except ValueError:
                pass
            try:
                bot_target = trim_faces if trim_last_row_mat else main_faces
                f = self.bm.faces.new((front_grid[-1][c], front_grid[-1][c + 1], back_grid[-1][c + 1], back_grid[-1][c]))
                for lp in f.loops:
                    lp[self.uv_layer].uv = _remap_uv(0.5, 0.05, trim_uv_rect or uv_rect)
                bot_target.append(f)
            except ValueError:
                pass
        for r in range(rows - 1):
            is_trim = (trim_last_row_mat is not None) and (r == rows - 2)
            t_list = trim_faces if is_trim else main_faces
            for quad in (
                (front_grid[r][0], front_grid[r + 1][0], back_grid[r + 1][0], back_grid[r][0]),
                (front_grid[r + 1][-1], front_grid[r][-1], back_grid[r][-1], back_grid[r + 1][-1]),
            ):
                try:
                    f = self.bm.faces.new(quad)
                    for lp in f.loops:
                        lp[self.uv_layer].uv = _remap_uv(0.5, 0.5, trim_uv_rect if is_trim else uv_rect)
                    t_list.append(f)
                except ValueError:
                    pass

        self._register_verts(all_verts, weights)
        self._set_faces_mat(main_faces, mat, smooth=smooth)
        if trim_last_row_mat and trim_faces:
            self._set_faces_mat(trim_faces, trim_last_row_mat, smooth=smooth)
        return all_verts, main_faces + trim_faces

    def add_crystal(self, base_pos, direction, length, radius, mat, weights=None, sides=6, uv_rect=None):
        d = Vector(direction).normalized()
        up_ref = Vector((0.0, 0.0, 1.0)) if abs(d.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_ax = d.cross(up_ref).normalized()
        y_ax = d.cross(x_ax).normalized()
        base = Vector(base_pos)

        ring0, ring1, ring2, all_verts = [], [], [], []
        for i in range(sides):
            ang = 2.0 * math.pi * i / sides
            radial = x_ax * math.cos(ang) + y_ax * math.sin(ang)
            v0 = self.bm.verts.new(base + radial * (radius * 0.85))
            v1 = self.bm.verts.new(base + d * (length * 0.68) + radial * radius)
            v2 = self.bm.verts.new(base + d * (length * 0.82) + radial * (radius * 0.70))
            ring0.append(v0)
            ring1.append(v1)
            ring2.append(v2)
            all_verts.extend([v0, v1, v2])

        tip = self.bm.verts.new(base + d * length)
        bot = self.bm.verts.new(base)
        all_verts.extend([tip, bot])

        faces = []
        for i in range(sides):
            ni = (i + 1) % sides
            u0, u1 = i / sides, (i + 1) / sides
            f0 = self.bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
            for lp, uv in zip(f0.loops, [_remap_uv(u0, 0.0, uv_rect), _remap_uv(u1, 0.0, uv_rect), _remap_uv(u1, 0.68, uv_rect), _remap_uv(u0, 0.68, uv_rect)]):
                lp[self.uv_layer].uv = uv
            f1 = self.bm.faces.new((ring1[i], ring1[ni], ring2[ni], ring2[i]))
            for lp, uv in zip(f1.loops, [_remap_uv(u0, 0.68, uv_rect), _remap_uv(u1, 0.68, uv_rect), _remap_uv(u1, 0.84, uv_rect), _remap_uv(u0, 0.84, uv_rect)]):
                lp[self.uv_layer].uv = uv
            f2 = self.bm.faces.new((ring2[i], ring2[ni], tip))
            for lp, uv in zip(f2.loops, [_remap_uv(u0, 0.84, uv_rect), _remap_uv(u1, 0.84, uv_rect), _remap_uv(0.5, 1.0, uv_rect)]):
                lp[self.uv_layer].uv = uv
            f3 = self.bm.faces.new((bot, ring0[ni], ring0[i]))
            for lp in f3.loops:
                lp[self.uv_layer].uv = _remap_uv(0.5, 0.0, uv_rect)
            faces.extend([f0, f1, f2, f3])

        self._register_verts(all_verts, weights)
        self._set_faces_mat(faces, mat, smooth=False)
        return all_verts, faces

    def add_leaf_card(self, center, size_w, size_h, normal_dir, roll=0.0, mat=None, weights=None, cup=0.14):
        """
        Adds a gently cupped 4-triangle (or 2-triangle) botanical alpha-cutout leaf cluster card
        oriented along normal_dir with random roll, for authentic painterly storybook airy foliage!
        """
        c = Vector(center)
        n = Vector(normal_dir)
        n = Vector((0.0, 0.0, 1.0)) if n.length < 1e-5 else n.normalized()
        ref = Vector((1.0, 0.0, 0.0)) if abs(n.z) > 0.92 else Vector((0.0, 0.0, 1.0))
        u_ax = ref.cross(n).normalized()
        v_ax = n.cross(u_ax).normalized()
        cr, sr = math.cos(roll), math.sin(roll)
        rx = u_ax * cr + v_ax * sr
        ry = -u_ax * sr + v_ax * cr
        hw, hh = size_w * 0.5, size_h * 0.5
        # Slightly cupped 2-triangle quad (2 tris per lush leaf cluster!)
        v0 = self.bm.verts.new(c - rx * hw - ry * hh - n * (cup * hw))
        v1 = self.bm.verts.new(c + rx * hw - ry * hh + n * (cup * hw * 0.4))
        v2 = self.bm.verts.new(c + rx * hw + ry * hh - n * (cup * hw))
        v3 = self.bm.verts.new(c - rx * hw + ry * hh + n * (cup * hw * 0.4))
        f = self.bm.faces.new((v0, v1, v2, v3))
        for lp, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
            lp[self.uv_layer].uv = uv
        self._register_verts([v0, v1, v2, v3], weights)
        self._set_faces_mat([f], mat, smooth=True)
        return [v0, v1, v2, v3], [f]

    def add_torus(self, center, radius, tube_r, rot_euler, mat, weights=None, major_segs=28, minor_segs=8, uv_rect=None):
        rm = Euler(rot_euler, "XYZ").to_matrix()
        c = Vector(center)
        rings_v, all_v = [], []
        for i in range(major_segs):
            th = 2.0 * math.pi * i / major_segs
            ct, st = math.cos(th), math.sin(th)
            rc = Vector((ct * radius, st * radius, 0.0))
            rad = Vector((ct, st, 0.0))
            up = Vector((0.0, 0.0, 1.0))
            ring = []
            for j in range(minor_segs):
                ph = 2.0 * math.pi * j / minor_segs
                pt = rc + rad * (math.cos(ph) * tube_r) + up * (math.sin(ph) * tube_r)
                v = self.bm.verts.new(c + rm @ pt)
                ring.append(v)
                all_v.append(v)
            rings_v.append(ring)
        faces = []
        for i in range(major_segs):
            ni = (i + 1) % major_segs
            for j in range(minor_segs):
                nj = (j + 1) % minor_segs
                f = self.bm.faces.new((rings_v[i][j], rings_v[ni][j], rings_v[ni][nj], rings_v[i][nj]))
                for lp in f.loops:
                    lp[self.uv_layer].uv = _remap_uv(i / major_segs, j / minor_segs, uv_rect)
                faces.append(f)
        self._register_verts(all_v, weights)
        self._set_faces_mat(faces, mat, smooth=True)
        return all_v, faces

    def add_painted_anime_eye(
        self,
        center,
        side,
        scale,
        eye_mat,
        brow_mat=None,
        weights=None,
        yaw_deg=16.0,
        pitch_deg=0.0,
        angry=0.0,
        happy=False,
        aspect_h=1.12,
    ):
        """
        Adds a butter-smooth radial-oval curved hand-painted anime eye plate (~64 tris)
        with crisp painted iris gradient, catchlights, and upper eyelash, plus a delicate 3D brow.
        side: +1 Right (+X), -1 Left (-X).
        """
        c = Vector(center)
        yaw = math.radians(-side * yaw_deg)
        pitch = math.radians(pitch_deg)
        rot_m = Euler((pitch, 0.0, yaw), "XYZ").to_matrix()

        # True radial-polar oval dome (center + 2 concentric smooth rings x 16 segs = 48 tris, zero square corners!)
        segs = 16
        center_v = self.bm.verts.new(c + rot_m @ Vector((0.0, scale * 0.24, 0.0)))
        all_v = [center_v]
        rings_v = []
        rings_uv = []
        for rad in (0.55, 1.0):
            rv = []
            ruv = []
            for si in range(segs):
                ang = (2.0 * math.pi * si) / segs
                nx = math.cos(ang) * rad
                ny = math.sin(ang) * rad
                lx = nx * scale * 0.94
                lz = ny * scale * aspect_h
                ly = (1.0 - 0.85 * rad * rad) * scale * 0.24
                v = self.bm.verts.new(c + rot_m @ Vector((lx, ly, lz)))
                rv.append(v)
                all_v.append(v)
                # Map [-1, 1] -> [0.06, 0.94] inside eye texture for crisp iris + lash framing
                ruv.append((0.5 + nx * 0.44, 0.5 + ny * 0.44))
            rings_v.append(rv)
            rings_uv.append(ruv)

        faces = []
        # Inner triangle fan
        r0, uv0 = rings_v[0], rings_uv[0]
        for si in range(segs):
            sn = (si + 1) % segs
            f = self.bm.faces.new((center_v, r0[si], r0[sn]))
            for lp, uv in zip(f.loops, [(0.5, 0.5), uv0[si], uv0[sn]]):
                lp[self.uv_layer].uv = uv
            faces.append(f)
        # Outer quad ring
        r1, uv1 = rings_v[1], rings_uv[1]
        for si in range(segs):
            sn = (si + 1) % segs
            f = self.bm.faces.new((r0[si], r1[si], r1[sn], r0[sn]))
            for lp, uv in zip(f.loops, [uv0[si], uv1[si], uv1[sn], uv0[sn]]):
                lp[self.uv_layer].uv = uv
            faces.append(f)

        self._register_verts(all_v, weights)
        self._set_faces_mat(faces, eye_mat, smooth=True)

        # Expressive delicate sculpted eyebrow above eye
        if brow_mat is not None:
            brow_pts, brow_w, brow_t = [], [], []
            for i in range(5):
                u = i / 4.0
                x = (-0.72 + 1.44 * u) * side * scale
                z_base = (1.36 + math.sin(u * math.pi) * 0.16) * scale
                if angry > 0.0:
                    z_base += (u - 0.5) * angry * 0.65 * scale
                elif happy:
                    z_base += 0.08 * scale
                y = (0.16 - abs(u - 0.5) * 0.20) * scale
                brow_pts.append(c + rot_m @ Vector((x, y, z_base)))
                brow_w.append(scale * (0.08 + 0.05 * math.sin(u * math.pi)))
                brow_t.append(scale * 0.05)
            self.add_curved_strand(brow_pts, brow_w, brow_t, brow_mat, weights=weights, camber=0.1, profile_segs=4)

    def to_object(self, radial_normal_center=None, radial_blend=0.78):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        for mat in self.materials:
            mesh.materials.append(mat)

        self.bm.verts.ensure_lookup_table()
        v_weights = []
        for v in self.bm.verts:
            idx = v[self.w_layer]
            v_weights.append(self._vert_weights[idx] if 0 <= idx < len(self._vert_weights) else {})

        self.bm.to_mesh(mesh)
        self.bm.free()

        if radial_normal_center is not None:
            mesh.shade_smooth()
            c = Vector(radial_normal_center)
            accum = [Vector((0.0, 0.0, 0.0)) for _ in mesh.vertices]
            for poly in mesh.polygons:
                pn = Vector(poly.normal)
                for vi in poly.vertices:
                    accum[vi] += pn
            custom_norms = []
            for vi, v in enumerate(mesh.vertices):
                rad = v.co - c
                rad = Vector((0.0, 0.0, 1.0)) if rad.length < 1e-5 else rad.normalized()
                loc = accum[vi].normalized() if accum[vi].length > 1e-5 else rad
                blended = (rad * radial_blend + loc * (1.0 - radial_blend)).normalized()
                custom_norms.append(tuple(blended))
            mesh.normals_split_custom_set_from_vertices(custom_norms)

        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)

        vg_map = {}
        for vi, w_dict in enumerate(v_weights):
            if not w_dict:
                continue
            tot = sum(w_dict.values())
            if tot <= 1e-6:
                continue
            for bname, wval in w_dict.items():
                if wval <= 1e-4:
                    continue
                if bname not in vg_map:
                    vg_map[bname] = obj.vertex_groups.new(name=bname)
                vg_map[bname].add([vi], wval / tot, "REPLACE")

        return obj


# =============================================================================
# Armature, Smooth Looping NLA Actions & glTF Exporter
# =============================================================================


def build_armature(name, bone_specs):
    arm_data = bpy.data.armatures.new(name)
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    created = {}
    for bname, head, tail, parent in bone_specs:
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        if parent and parent in created:
            eb.parent = created[parent]
        created[bname] = eb

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def bind_mesh_to_armature(mesh_obj, arm_obj):
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mesh_obj.parent = arm_obj


def create_nla_action(arm_obj, clip_name, duration_frames, pose_fn, step=3):
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    act = bpy.data.actions.new(name=clip_name)
    arm_obj.animation_data.action = act

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    frames = list(range(1, duration_frames + 1, step))
    if frames[-1] != duration_frames:
        frames.append(duration_frames)

    for f in frames:
        t = (f - 1) / float(max(1, duration_frames - 1))
        bone_targets = pose_fn(t)
        for bname, vals in bone_targets.items():
            pb = arm_obj.pose.bones.get(bname)
            if pb is None:
                continue
            if "rot" in vals:
                pb.rotation_euler = vals["rot"]
                pb.keyframe_insert(data_path="rotation_euler", frame=f)
            if "loc" in vals:
                pb.location = vals["loc"]
                pb.keyframe_insert(data_path="location", frame=f)
            if "scale" in vals:
                pb.scale = vals["scale"]
                pb.keyframe_insert(data_path="scale", frame=f)

    if getattr(act, "layers", None) and getattr(act, "slots", None):
        for layer in act.layers:
            for strip in layer.strips:
                for slot in act.slots:
                    cb = strip.channelbag(slot)
                    if cb:
                        for fc in cb.fcurves:
                            for kp in fc.keyframe_points:
                                kp.interpolation = "BEZIER"
                                kp.handle_left_type = "AUTO_CLAMPED"
                                kp.handle_right_type = "AUTO_CLAMPED"

    trk = arm_obj.animation_data.nla_tracks.new()
    trk.name = clip_name
    strip = trk.strips.new(clip_name, 1, act)
    strip.frame_start = 1
    strip.frame_end = duration_frames
    arm_obj.animation_data.action = None

    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def smooth_blend_z(z, z0, z1, b0, b1):
    if z <= z0:
        return {b0: 1.0}
    if z >= z1:
        return {b1: 1.0}
    t = (z - z0) / max(1e-5, z1 - z0)
    t = t * t * (3.0 - 2.0 * t)
    return {b0: 1.0 - t, b1: t}


def smooth_blend_y(y, y0, y1, b0, b1):
    if y <= y0:
        return {b0: 1.0}
    if y >= y1:
        return {b1: 1.0}
    t = (y - y0) / max(1e-5, y1 - y0)
    t = t * t * (3.0 - 2.0 * t)
    return {b0: 1.0 - t, b1: t}


def export_glb(filename, animated=True):
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    out_path = os.path.join(OUTPUT_DIR, filename)
    bpy.context.scene.render.fps = 24

    tri_count = 0
    mat_names = set()
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            obj.data.calc_loop_triangles()
            tri_count += len(obj.data.loop_triangles)
            for m in obj.data.materials:
                if m:
                    mat_names.add(m.name)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=animated,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_skins=animated,
        export_def_bones=animated,
        export_optimize_animation_size=True,
    )

    size_kb = os.path.getsize(out_path) / 1024.0
    anim_names = []
    img_count = 0
    bone_count = 0
    with open(out_path, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
        anim_names = [a.get("name", "") for a in gltf.get("animations", [])]
        img_count = len(gltf.get("images", []))
        if gltf.get("skins"):
            bone_count = len(gltf["skins"][0].get("joints", []))

    return {
        "file": filename,
        "path": out_path,
        "tris": tri_count,
        "mats": len(mat_names),
        "textures": img_count,
        "bones": bone_count,
        "size_kb": round(size_kb, 1),
        "animations": anim_names,
    }
