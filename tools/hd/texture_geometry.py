"""CPU rasterization helpers for a cleaned, static, single-material GLB."""
import io
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

cv2.ocl.setUseOpenCL(False)
cv2.setNumThreads(1)


def load_clean(path):
    data = path.read_bytes()
    magic, version, total, count, chunk = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, chunk) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Expected GLB 2.0")
    doc = json.loads(data[20:20 + count])
    size, label = struct.unpack_from("<I4s", data, count + 20)
    binary = memoryview(data)[count + 28:]
    if label != b"BIN\0" or len(binary) != size or len(doc["buffers"]) != 1:
        raise ValueError("Expected a single embedded binary buffer")
    [mesh] = doc["meshes"]
    [prim] = mesh["primitives"]
    if prim.get("mode", 4) != 4 or doc.get("skins") or doc.get("animations"):
        raise ValueError("Paint must run before rigging")
    attrs = prim["attributes"]

    def view(index):
        v = doc["bufferViews"][index]
        start = v.get("byteOffset", 0)
        return binary[start:start + v["byteLength"]], v.get("byteStride")

    def array(index, width):
        a = doc["accessors"][index]
        buf, stride = view(a["bufferView"])
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]])
        result = np.ndarray((a["count"], width), dtype=dtype, buffer=buf, offset=a.get("byteOffset", 0),
                            strides=(stride or dtype.itemsize * width, dtype.itemsize))
        if a.get("normalized"):
            result = result.astype(np.float32) / np.iinfo(dtype).max
        if not np.isfinite(result).all():
            raise ValueError("Non-finite vertex attribute")
        return result

    pos = array(attrs["POSITION"], 3)
    normals = array(attrs["NORMAL"], 3)
    uv = None if "TEXCOORD_0" not in attrs else array(attrs["TEXCOORD_0"], 2)
    tri = array(prim["indices"], 1).reshape(-1, 3)
    if not len(tri) or tri.max() >= len(pos) or len(pos) != len(normals):
        raise ValueError("Invalid clean mesh")
    source = None
    if "material" in prim:
        pbr = doc["materials"][prim["material"]].get("pbrMetallicRoughness", {})
        if "baseColorTexture" in pbr:
            texture = doc["textures"][pbr["baseColorTexture"]["index"]]
            image = doc["images"][texture.get("extensions", {}).get("EXT_texture_webp", texture)["source"]]
            payload, _ = view(image["bufferView"])
            with Image.open(io.BytesIO(payload)) as im:
                # libjpeg's DCT-scaled decode avoids allocating an 8K RGB frame.
                im.draft("RGB", (2048, 2048))
                source = np.asarray(im.convert("RGBA"))
    return pos, normals, uv, tri, source


def unwrap(pos, normal, tri, work):
    script = Path(__file__).with_name("unwrap_uv.py")
    blender = os.getenv("BLENDER_BIN") or shutil.which("blender")
    if not blender and os.name == "nt":
        installs = Path(os.environ["ProgramFiles"]) / "Blender Foundation"
        blender = max(installs.glob("Blender */blender.exe"), default=None)
    command = ([blender, "--background", "--factory-startup", "-noaudio", "--python-exit-code", "1", "--python"]
               if blender else [sys.executable, "-B"])
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        src, dest = Path(tmp) / "mesh.npz", Path(tmp) / "uv.npy"
        np.savez(src, vertices=pos, faces=tri)
        subprocess.run([*command, str(script), "--", str(src), str(dest)], check=True)
        uv = np.load(dest, allow_pickle=False)
    # Split only at atlas seams. The new indices still reference the original position/normal pair.
    keys = np.column_stack((tri.ravel(), uv))
    _, unique, remap = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    original = tri.ravel()[unique]
    return pos[original], normal[original], uv[unique], remap.reshape(-1, 3)


def save_painted(path, pos, normals, uv, tri, textures):
    """Uncompressed interchange GLB. Standard PNG roles work in Blender and trimesh."""
    binary = bytearray()
    views, accessors, images = [], [], []

    def append(data, **info):
        views.append(dict(buffer=0, byteOffset=len(binary), byteLength=len(data), **info))
        binary.extend(data)
        binary.extend(b"\0" * (-len(binary) % 4))
        return len(views) - 1

    for index, (values, kind) in enumerate(zip((pos, normals, uv, tri.ravel()), ("VEC3", "VEC3", "VEC2", "SCALAR"))):
        fmt, dtype = (5126, "<f4") if index != 3 else ((5123, "<u2") if len(pos) < 65536 else (5125, "<u4"))
        acc = dict(count=len(values), componentType=fmt, type=kind,
                   bufferView=append(values.astype(dtype, copy=False).tobytes(), target=34963 if index == 3 else 34962))
        if index == 0:
            acc.update(min=pos.min(axis=0).tolist(), max=pos.max(axis=0).tolist())
        accessors.append(acc)
    for name, pixels in textures.items():
        payload = io.BytesIO()
        Image.fromarray(pixels).save(payload, "PNG", compress_level=2)
        images.append(dict(name=name, mimeType="image/png", bufferView=append(payload.getvalue())))
    mat = dict(name="painted", pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),
               metallicRoughnessTexture=dict(index=1), metallicFactor=.55, roughnessFactor=1),
               occlusionTexture=dict(index=1, strength=.68), normalTexture=dict(index=2, scale=.55))
    prim = dict(indices=3, material=0, attributes=dict(POSITION=0, NORMAL=1, TEXCOORD_0=2))
    doc = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=[0])],
               nodes=[dict(mesh=0, name="surface")], meshes=[dict(primitives=[prim])],
               materials=[mat], images=images, textures=[dict(source=i, sampler=0) for i in range(3)],
               samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
               accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(binary))])
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    temp = path.with_suffix(".part")
    with temp.open("wb") as f:
        f.write(struct.pack("<4sIII4s", b"glTF", 2, len(binary) + len(header) + 28, len(header), b"JSON"))
        f.write(header)
        f.write(struct.pack("<I4s", len(binary), b"BIN\0"))
        f.write(binary)
    temp.replace(path)


def raster(uv, tri, size):
    """Emit face ids and barycentric coordinates at covered texel centers in bounded batches."""
    coords = uv[tri].astype(np.float32) * size - .5
    lo = np.ceil(coords.min(axis=1)).astype(np.int32).clip(0, size)
    hi = np.floor(coords.max(axis=1)).astype(np.int32).clip(-1, size - 1)
    ext = np.maximum(hi - lo + 1, 0)
    work = np.cumsum(ext[:, 0] * ext[:, 1])
    offset = 0
    while offset < len(tri):
        end = np.searchsorted(work, work[offset] + 262144, side="right")
        blocks = ext[offset:end]
        ids = np.repeat(np.arange(offset, end, dtype=np.int32), blocks[:, 0] * blocks[:, 1])
        offset = end
        if not len(ids):
            continue
        local = np.arange(work[end - 1] - len(ids), work[end - 1]) - work[ids] + ext[ids, 0] * ext[ids, 1]
        x = (lo[ids, 0] + local % ext[ids, 0]).astype(np.int32)
        y = (lo[ids, 1] + local // ext[ids, 0]).astype(np.int32)
        p0, p1, p2 = coords[ids].transpose(1, 2, 0)
        dx, dy = x.astype(np.float32) - p0[0], y.astype(np.float32) - p0[1]
        u, v = p1 - p0, p2 - p0
        det = u[0] * v[1] - v[0] * u[1]
        with np.errstate(divide="ignore", invalid="ignore"):
            b, c = (dx * v[1] - dy * v[0]) / det, (dy * u[0] - dx * u[1]) / det
            a = 1 - b - c
            keep = (a >= 0) & (b >= 0) & (c >= 0)
        yield y[keep], x[keep], ids[keep], np.column_stack((a[keep], b[keep], c[keep]))


def ambient_access(pos, normals):
    # Average duplicate UV vertices before estimating nearby horizon occlusion, so seams
    # see the same neighborhood. Nearby opposing surfaces occlude more than flat cloth.
    points, remap = np.unique(pos, axis=0, return_inverse=True)
    remap = remap.ravel()
    n = np.zeros_like(points)
    np.add.at(n, remap, normals)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-8)
    radius = max(np.ptp(points, axis=0).max() * .085, 1e-6)
    tree = cKDTree(points)
    ambient = np.empty(len(points), np.float32)
    for start in range(0, len(points), 2048):
        sel = slice(start, start + 2048)
        distances, ids = tree.query(points[sel], k=min(48, len(points)))
        neighbors = ids[:, 1:]
        vectors = points[neighbors] - points[sel, None]
        facing = np.einsum("ijk,ik->ij", vectors, n[sel]) / np.maximum(distances[:, 1:], 1e-8)
        obscurance = np.clip(facing - .04, 0, 1) * np.exp(-distances[:, 1:] / radius)
        ambient[sel] = 1 - .28 * np.sqrt(np.mean(obscurance ** 2, axis=1))
    return ambient[remap]


def nearest(mask):
    if not np.any(mask):
        raise ValueError("Empty texture mask")
    return tuple(distance_transform_edt(~mask, return_distances=False, return_indices=True))


def project_references(folder, view_indices, pos, normals, uv, tri, size):
    """Blend front/profile/oblique references, masking the studio background and backfaces."""
    points, colors, weights = [], [], []
    for i, turn in enumerate(view_indices, start=1):
        filename = next(folder.glob(f"{i:02}_*.png"))
        with Image.open(filename) as im:
            rgba = np.asarray(im.convert("RGBA"))
        rgb = rgba[:, :, :3]
        borders = np.concatenate((rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]))
        diff = rgb.astype(np.float32) - np.median(borders, axis=0)
        foreground = (rgba[:, :, 3] > 96) & ((np.ptp(diff, axis=2) > 14) | (abs(diff.mean(axis=2)) > 28))
        foreground = cv2.morphologyEx(foreground.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        _, regions, stats, _ = cv2.connectedComponentsWithStats(foreground)
        mask = (regions != 0) & (stats[:, 4][regions] > foreground.size * .0005)
        y, x = np.nonzero(mask)
        if not len(x):
            raise ValueError("No foreground in reference")
        image = rgb[nearest(mask)]
        angle = (turn - view_indices[0]) * np.pi / 8
        c, s = np.cos(angle), np.sin(angle)
        plane = np.column_stack((c * pos[:, 0] + s * pos[:, 2], -pos[:, 1]))
        unit = (plane - plane.min(axis=0)) / np.maximum(1e-8, np.ptp(plane, axis=0))
        pixel = np.rint(unit * [np.ptp(x), np.ptp(y)] + [x.min(), y.min()]).astype(int)
        facing = c * normals[:, 2] - s * normals[:, 0]
        points.append(pixel)
        colors.append(image)
        weights.append(.005 + np.maximum(facing, 0) ** 3 + .03 * abs(facing))
    result = np.zeros((size, size, 3), np.float32)
    for y, x, ids, bary in raster(uv, tri, size):
        indices = tri[ids]
        blend = np.zeros((len(y), 3), np.float32)
        total = np.zeros(len(y), np.float32)
        for pixel, image, weight in zip(points, colors, weights):
            coords = np.einsum("ij,ijk->ik", bary, pixel[indices]).astype(int)
            influence = np.sum(weight[indices] * bary, axis=1)
            blend += image[coords[:, 1], coords[:, 0]] * influence[:, None]
            total += influence
        result[y, x] = blend / total[:, None]
    return result
