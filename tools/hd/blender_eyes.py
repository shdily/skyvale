"""Bake tangent coordinates on isolated corneas without rebinding the rig.

Run the export step in ocular_pack.mjs first. Only a private directory is
accepted. Landmarks are in the decoded, metre-scale glTF mesh's bind space.
Blender's BVH checks the real aperture against the rest of the face at both
detail levels. The optional .blend library is local and has no linked images.
"""
from contextlib import ExitStack
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def vector(v):
    return Vector((v[0], -v[2], v[1]))


UP = Vector((0, 0, 1))
FRONT = Vector((0, -1, 0))
NAME = re.compile(r"(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)[a-z0-9_-]+", re.ASCII | re.I)


def regular_file(path, optional=False):
    """Reject dangling links, junctions and aliases to other assets."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        if optional:
            return None
        raise
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError(f"Expected a local, unlinked file: {path.name}")
    if not optional and not info.st_size:
        raise ValueError(f"Empty input or staged file: {path.name}")
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def read_json(path):
    regular_file(path)
    return json.loads(path.read_text(encoding="utf8"))


def tier_pairs(entries):
    if not isinstance(entries, list) or not entries:
        raise ValueError("Expected nonempty landmarks")
    pairs = {}
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("Invalid landmark entry")
        name, lod = entry.get("entityId"), entry.get("lod")
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise ValueError("Invalid local model ID")
        if type(lod) is not int or lod not in (0, 1):
            raise ValueError("Expected detail level 0 or 1")
        pair = pairs.setdefault(name, [None, None])
        if pair[lod] is not None:
            raise ValueError("Duplicate detail level")
        pair[lod] = entry
    if len({name.lower() for name in pairs}) != len(pairs):
        raise ValueError("Model IDs would collide on a case-insensitive filesystem")
    if any(None in pair for pair in pairs.values()):
        raise ValueError("Missing paired detail level")
    return [pairs[name] for name in sorted(pairs)]


def finite_number(x):
    # Blender stores vertex components as float32. JSON booleans are not numbers.
    return type(x) in (float, int) and -3.4028234663852886e38 <= x <= 3.4028234663852886e38


def eye_owners(eyes, count):
    if not isinstance(eyes, list) or len(eyes) != 2:
        raise ValueError("Expected two eyes per level")
    owners = {}
    for i, eye in enumerate(eyes):
        if not isinstance(eye, dict):
            raise ValueError("Expected eye landmarks")
        for field in ("center", "normal"):
            v = eye.get(field)
            if not isinstance(v, list) or len(v) != 3 or not all(map(finite_number, v)):
                raise ValueError(f"Expected a finite eye {field}")
        if not finite_number(eye.get("radius")) or eye["radius"] <= 0:
            raise ValueError("Each eye radius must be positive and finite")
        normal = vector(eye["normal"])
        if not 0 < normal.length < math.inf or not normal.dot(FRONT) > 0:
            raise ValueError("Each eye must face the camera at both levels")
        verts = eye.get("indices")
        if not isinstance(verts, list) or len(verts) < 3:
            raise ValueError("Expected a cornea island")
        for k in verts:
            if type(k) is not int or not 0 <= k < count or k in owners:
                raise ValueError("Invalid or repeated cornea vertex")
            owners[k] = i
    if not eyes[0]["center"][0] < eyes[1]["center"][0]:
        raise ValueError("Expected left and right eyes in order")
    return owners


def prepare_shapes(work, entry, collection, cleanup):
    key = entry["entityId"] + "." + str(entry["lod"])
    mesh = read_json(work / (key + ".mesh.json"))
    if not isinstance(mesh, dict) or not isinstance(mesh.get("stamp"), str) or not mesh["stamp"]:
        raise ValueError("Expected a stamped export")
    if "eyes" not in entry or entry["eyes"] != mesh.get("eyes"):
        raise ValueError("Run export again after changing the landmarks")
    coords = mesh["positions"]
    if not isinstance(coords, list) or not coords or len(coords) % 3 or not all(map(finite_number, coords)):
        raise ValueError("Expected finite XYZ positions")
    # Python considers true equal to 1. Check both JSON sources independently.
    eye_owners(entry["eyes"], len(coords)//3)
    owner = eye_owners(mesh["eyes"], len(coords)//3)
    points = [vector(coords[i:i+3]) for i in range(0, len(coords), 3)]
    indices = mesh["indices"]
    if not isinstance(indices, list) or not indices or len(indices) % 3:
        raise ValueError("Expected complete triangles")
    # Some two-sided distant surfaces contain the reverse of a triangle.
    # An ordered Blender face soup needs one copy for occlusion queries.
    # This does not edit the game's index buffer or renumber any vertices.
    unique = {}
    for i in range(0, len(indices), 3):
        tri = indices[i:i+3]
        if any(type(k) is not int or not 0 <= k < len(points) for k in tri) or len(set(tri)) != 3:
            raise ValueError("Invalid triangle indices")
        if len({owner.get(k) for k in tri}) != 1:
            raise ValueError("Mixed skin and cornea triangle")
        unique.setdefault(tuple(sorted(tri)), tri)
    if set(owner).difference(indices):
        raise ValueError("Unused cornea vertex")
    tris = list(unique.values())
    body = bpy.data.meshes.new(key)
    cleanup.callback(bpy.data.meshes.remove, body)
    obj = bpy.data.objects.new(key, body)
    cleanup.callback(bpy.data.objects.remove, obj, do_unlink=True)
    collection.objects.link(obj)
    body.from_pydata(points, [], tris)
    if body.validate():
        raise ValueError("Source mesh would need a topology repair")
    body.update()
    # A UV coordinate on an existing eye vertex deforms with every contributing
    # bone, including neck and jaw. No proxy sphere attached to a single socket.
    layer = body.uv_layers.new(name="Cornea", do_init=False)
    tree = BVHTree.FromPolygons(points, tris, all_triangles=True)
    return dict(key=key, obj=obj, body=body, layer=layer, tree=tree, points=points,
                owners=owner, tris=tris, eyes=mesh["eyes"], stamp=mesh["stamp"])


def surface(shape, i, guess, angle=0.0):
    direction = Vector((math.sin(angle), -math.cos(angle), 0))
    # Start beyond the face, or hidden geometry could count as an open eye.
    length = max(shape["obj"].dimensions.length, 1.)
    hit, _, face, _ = shape["tree"].ray_cast(guess + direction*length, -direction, 2*length)
    if face is not None and shape["owners"].get(shape["tris"][face][0]) == i:
        return hit


def paint(shapes):
    # Find a single optical axis inside the shared opening. Switching levels must
    # not make the pupils change size or look in two different directions.
    rows = [[], []]
    checks = [[], []]
    for i, sign in enumerate((-1, 1)):
        landmarks = [s["eyes"][i] for s in shapes]
        approximate = [vector(e["center"]) for e in landmarks]
        base_radius = min(e["radius"] for e in landmarks)
        samples = [approximate[0].lerp(approximate[1], k/10) for k in range(11)]
        # Prefer the close model if clearances are equal. Test a full circle
        # so a narrow socket corner cannot cut through the moving pupil.
        def clearance(c):
            if any(surface(s, i, c) is None for s in shapes):
                return 0.
            radius = 0.
            for k in range(5, 23):
                r = base_radius*k/20
                for j in range(32):
                    a = j*math.tau/32
                    probe = c + Vector((math.cos(a)*r, 0., math.sin(a)*r))
                    if any(surface(s, i, probe) is None for s in shapes):
                        return radius
                radius = r
            return radius
        safe, _, target = max((clearance(c), -k, c) for k, c in enumerate(samples))
        if safe < base_radius * .48 or round(safe*1000, 4) <= 0:
            raise ValueError("Incompatible eyelids across levels")
        outward = vector(landmarks[0]["normal"]).lerp(vector(landmarks[1]["normal"]), .25)
        if not outward.dot(FRONT) > 0:
            raise ValueError("Eyes must face the camera in the rest pose")
        forward = outward.normalized().lerp(FRONT, .16).normalized()
        right = UP.cross(forward).normalized()
        up = forward.cross(right).normalized()
        # Account for horizontal foreshortening in a forward-facing portrait.
        width = safe * min(1.72, 1.15 / max(.65, forward.dot(FRONT)))
        height = safe * 1.28
        for lod, shape in enumerate(shapes):
            center = surface(shape, i, target)
            verts = landmarks[lod]["indices"]
            obj = shape["obj"]
            group = obj.vertex_groups.new(name="Cornea." + ("L" if sign < 0 else "R"))
            group.add(verts, 1., group.bl_rna.functions['add'].parameters['type'].default)
            radius = max((shape["points"][k] - center).length for k in verts)*.5
            if not 0 < radius < math.inf:
                raise ValueError("Degenerate cornea radius")
            for k in verts:
                delta = shape["points"][k] - center
                x, y = delta.dot(right)/width, delta.dot(up)/height
                front = 1. + delta.dot(forward)/radius
                rows[lod].append([k, x, y, front, sign])
            visible = [a for a in (-60, -45, -30, -15, 0, 15, 30, 45, 60)
                       if surface(shape, i, center, math.radians(a)) is not None]
            if 0 not in visible or 30*sign not in visible:
                raise ValueError("Cornea hidden at a required viewing angle")
            checks[lod].append(dict(apertureMm=round(safe*1000, 4), angles=visible))
    # Two equally sized pupils even if the far level simplifies one eyelid
    # more aggressively. Both pupils fit into the smaller opening.
    for shape, values, metrics in zip(shapes, rows, checks):
        common = min(check["apertureMm"] for check in metrics)
        for row in values:
            scale = metrics[int(row[4] > 0)]["apertureMm"] / common
            row[1] *= scale
            row[2] *= scale
            if not (abs(row[1]) <= 8 and abs(row[2]) <= 8 and abs(row[3]) <= 1.5):
                raise ValueError("Cornea outside the pack's quantization range")
        layer = shape["layer"]
        mapping = {k: (.5 + .0625*u, .5 + .0625*v) for k, u, v, _, _ in values}
        for loop in shape["body"].loops:
            if loop.vertex_index in mapping:
                layer.data[loop.index].uv = mapping[loop.vertex_index]
        shape["result"] = dict(stamp=shape["stamp"], coordinates=values, checks=metrics)


def publish(stage, outputs):
    """Replace only generated JSON. Roll back earlier files if a later one fails."""
    backups = {}
    for dest, previous in outputs.items():
        regular_file(stage / dest.name)
        if previous is not None:
            if regular_file(dest) != previous:
                raise ValueError(f"Output changed during bake: {dest.name}")
            backups[dest] = stage / (dest.name + ".bak")
            shutil.copy2(dest, backups[dest])
    with ExitStack() as rollback:
        for dest, previous in outputs.items():
            src = stage / dest.name
            if regular_file(dest, optional=True) != previous:
                raise ValueError(f"Output changed during bake: {dest.name}")
            if previous is None:
                # Neither operation can overwrite a file created after preflight.
                if os.name == "nt":
                    os.rename(src, dest)
                else:
                    os.link(src, dest)
                rollback.callback(dest.unlink)
            else:
                os.replace(src, dest)
                rollback.callback(os.replace, backups[dest], dest)
        rollback.pop_all()


def bake(directory):
    root = Path(__file__).resolve().parents[2] / "web" / "private-assets" / "work"
    work = Path(directory).absolute()
    if (work.parent != root or not NAME.fullmatch(work.name)
            or work.resolve(strict=True) != work or not work.is_dir()):
        raise ValueError("Expected a private work folder")
    pairs = tier_pairs(read_json(work / "landmarks.json"))
    outputs = {}
    for pair in pairs:
        for entry in pair:
            path = work / f"{entry['entityId']}.{entry['lod']}.eyes.json"
            outputs[path] = regular_file(path, optional=True)
            if outputs[path] is not None:
                old = read_json(path)
                if (not isinstance(old, dict) or not isinstance(old.get("stamp"), str)
                        or not isinstance(old.get("coordinates"), list) or not isinstance(old.get("checks"), list)):
                    raise ValueError(f"Refusing to replace an unrelated file: {path.name}")
    library = work / "cornea-review.blend"
    if regular_file(library, optional=True) is None:
        outputs[library] = None

    checks = []
    with tempfile.TemporaryDirectory(dir=work, prefix=".cornea-") as directory:
        stage = Path(directory)
        with ExitStack() as cleanup:
            collection = bpy.data.collections.new("Cornea review")
            cleanup.callback(bpy.data.collections.remove, collection)
            for pair in pairs:
                shapes = [prepare_shapes(work, entry, collection, cleanup) for entry in pair]
                paint(shapes)
                for shape in shapes:
                    result = shape["result"]
                    path = stage / (shape["key"] + ".eyes.json")
                    path.write_text(json.dumps(result, allow_nan=False), encoding="utf8")
                    checks.append((len(result["coordinates"]), result["checks"]))
            if library in outputs:
                bpy.data.libraries.write(str(stage / library.name), {collection}, fake_user=True, compress=True)
        publish(stage, outputs)
    print("Verified tiers", len(checks), checks)


if __name__ == "__main__":
    bake(sys.argv[sys.argv.index("--") + 1])
