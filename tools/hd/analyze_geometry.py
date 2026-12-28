"""CPU-only GLB intake and orthographic sampling for the offline asset audit."""

import hashlib
import json
import struct
from pathlib import Path

import cv2
import numpy as np
import trimesh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

cv2.ocl.setUseOpenCL(False)
cv2.setNumThreads(1)

# Increase REL when changing the cached arrays or sampling strategy.
REL = 1
VIEWS = 16
SIZE = 192


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def glb_header(path):
    with path.open("rb") as stream:
        magic, version, size, length, label = struct.unpack("<4sIII4s", stream.read(20))
        if (magic, version, label) != (b"glTF", 2, b"JSON") or size != path.stat().st_size:
            raise ValueError(f"Invalid GLB header: {path}")
        doc = json.loads(stream.read(length))
    if any("uri" in item for group in ("buffers", "images") for item in doc.get(group, ())):
        raise ValueError("Expected self-contained GLB files")
    return doc


def load_mesh(path):
    # Keep source UV seams and normal splits, even if the topology audit welds them.
    scene = trimesh.load_scene(path, process=False)
    if len(scene.graph.nodes_geometry) != 1:
        raise ValueError(f"Expected a single static mesh per input GLB: {path}")
    transform, name = scene.graph[scene.graph.nodes_geometry[0]]
    mesh = scene.geometry[name]
    mesh.apply_transform(transform)
    return mesh


def topology(vertices, faces, normals):
    """Index exact positions, then count directed edges independent of UV islands."""
    points, indices = np.unique(vertices, axis=0, return_inverse=True)
    tri = indices.ravel()[faces]
    a, b, c = points[tri].transpose(1, 0, 2)
    area_normals = np.cross(b - a, c - a)
    bad = np.linalg.norm(area_normals, axis=1) < 1e-14
    edges = tri[~bad][:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    u, v = edges.T
    codes = np.minimum(u, v) * np.int64(len(points)) + np.maximum(u, v)
    _, inverse, counts = np.unique(codes, return_inverse=True, return_counts=True)
    imbalance = np.bincount(inverse.ravel(), np.where(u > v, 1, -1))
    graph = coo_matrix((np.ones(u.shape, np.uint8), (u, v)), shape=(len(points),) * 2)
    components, _ = connected_components(graph, directed=False)
    return {
        "vertices": len(vertices), "weldedVertices": len(points), "triangles": len(tri),
        "components": int(components), "degenerate": int(bad.sum()),
        "duplicateFaces": len(tri) - len(np.unique(np.sort(tri, axis=1), axis=0)),
        "openEdges": int((counts == 1).sum()), "nonManifoldEdges": int((counts > 2).sum()),
        "windingConflicts": int(((counts == 2) & (imbalance != 0)).sum()),
        "flippedNormals": int(((normals[faces].mean(axis=1) * area_normals).sum(axis=1) < 0).sum()),
        "badNormals": int((np.abs(np.linalg.norm(normals, axis=1) - 1) > .01).sum()),
        "signedVolume": round(float((area_normals * a).sum() / 6), 10),
    }


def texture_sample(mesh):
    """Sample area-weighted albedo on the actual UV islands, ignoring atlas padding."""
    visual = mesh.visual
    image = getattr(getattr(visual, "material", None), "baseColorTexture", None)
    uv = getattr(visual, "uv", None)
    if image is None or uv is None:
        return np.full((1, 1, 3), 180, np.uint8), np.zeros((len(mesh.vertices), 2)), {
            "missing": True, "needsPaint": True, "hasUV": uv is not None,
        }
    uv = np.asarray(uv, np.float64)
    if not np.isfinite(uv).all():
        raise ValueError("Non-finite texture coordinates")
    width, height = image.size
    image.draft("RGB", (1024, 1024))
    tex = np.asarray(image.convert("RGB"))
    pixel_uv = (uv * [1, -1] + [0, 1]) * [tex.shape[1] - 1, tex.shape[0] - 1]
    tri = uv[mesh.faces]
    ab, ac = tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    uv_area = abs(ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0]) * .5
    points = pixel_uv[mesh.faces].mean(axis=1).round().astype(int)
    rgb = tex[points[:, 1] % len(tex), points[:, 0] % tex.shape[1]]
    hsv = cv2.cvtColor(rgb[None], cv2.COLOR_RGB2HSV)[0].astype(float)
    weights = mesh.area_faces / mesh.area
    mean = (hsv * weights[:, None]).sum(axis=0)
    variance = ((hsv - mean) ** 2 * weights[:, None]).sum(axis=0)
    sat, std = mean[1] / 255, np.sqrt(variance[2]) / 255
    white = weights[(hsv[:, 1] < 14) & (hsv[:, 2] >= 236)].sum()
    return tex, pixel_uv, {
        "missing": False, "width": width, "height": height, "hasUV": True,
        "collapsedUV": int((uv_area < 1e-12).sum()), "uvArea": float(uv_area.sum()),
        "uvOutOfRange": int(((uv < 0) | (uv > 1)).any(axis=1).sum()),
        "meanSaturation": round(float(sat), 5), "valueStd": round(float(std), 5),
        "whiteCoverage": round(float(white), 5),
        "needsPaint": bool(sat < .055 or std < .045 or white > .7),
    }


def sample_view(vertices, faces, pixel_uv, tex, yaw, size=SIZE):
    """Barycentric z-buffer in NumPy. Camera faces -Z after a right-handed Y rotation."""
    c, s = np.cos(yaw), np.sin(yaw)
    xyz = vertices @ np.array([[c, 0, -s], [0, -1, 0], [s, 0, c]])
    xy = xyz[:, :2]
    extent = np.ptp(xy, axis=0)
    xy[:] = (xy - xy.min(axis=0)) * ((size - 3) / extent.max()) + 1
    tri = xyz[faces]
    lo = np.ceil(tri[:, :, :2].min(axis=1)).astype(int)
    hi = np.floor(tri[:, :, :2].max(axis=1)).astype(int)
    dx, dy = (hi - lo + 1).T
    lengths = dx * dy
    indices = np.repeat(np.arange(len(faces)), lengths)
    offsets = np.arange(len(indices)) - np.repeat(np.cumsum(lengths) - lengths, lengths)
    x = lo[indices, 0] + offsets % dx[indices]
    y = lo[indices, 1] + offsets // dx[indices]
    a, b, d = tri.transpose(1, 2, 0)
    ab, ad = b - a, d - a
    delta = ab[0] * ad[1] - ad[0] * ab[1]
    px, py = x - a[0, indices], y - a[1, indices]
    with np.errstate(divide="ignore", invalid="ignore"):
        u = (px * ad[1, indices] - py * ad[0, indices]) / delta[indices]
        v = (py * ab[0, indices] - px * ab[1, indices]) / delta[indices]
        inside = (u >= 0) & (v >= 0) & (u + v <= 1)
    u, v, indices = u[inside], v[inside], indices[inside]
    px_index = y[inside] * size + x[inside]
    z = a[2, indices] + u * ab[2, indices] + v * ad[2, indices]
    zbuffer = np.full(size * size, -np.inf)
    np.maximum.at(zbuffer, px_index, z)
    front = z == zbuffer[px_index]
    corners = pixel_uv[faces[indices[front]]]
    w = np.column_stack((1 - u[front] - v[front], u[front], v[front]))
    tx, ty = np.rint((corners * w[:, :, None]).sum(axis=1)).astype(int).T
    rgba = np.zeros((size * size, 4), np.uint8)
    rgba[px_index[front], :3] = tex[ty % len(tex), tx % tex.shape[1]]
    rgba[px_index[front], 3] = 255
    return rgba.reshape(size, size, 4)


def scan(path: Path, cache: Path):
    sha = digest(path)
    saved = cache / f"{sha}.{REL}.npz"
    if saved.is_file():
        with np.load(saved, allow_pickle=False) as npz:
            return json.loads(npz["metadata"].item()), npz["views"]
    doc, mesh = glb_header(path), load_mesh(path)
    vertices, faces = np.asarray(mesh.vertices), np.asarray(mesh.faces)
    if not np.isfinite(vertices).all() or not np.isfinite(mesh.vertex_normals).all():
        raise ValueError(f"Non-finite mesh data: {path}")
    bounds = mesh.bounds
    foot = vertices[vertices[:, 1] <= bounds[0, 1] + mesh.extents[1] * .025]
    origin = (foot.min(axis=0) + foot.max(axis=0)) * .5
    origin[1] = bounds[0, 1]
    tex, pixel_uv, texture = texture_sample(mesh)
    texture["images"] = [image["mimeType"] for image in doc.get("images", ())]
    metadata = {
        "sha256": sha, "bytes": path.stat().st_size, "bounds": bounds.tolist(),
        "dimensions": mesh.extents.tolist(), "origin": origin.tolist(),
        "footPoints": len(foot), "footSize": np.ptp(foot, axis=0).tolist(),
        "texture": texture, "skinCount": len(doc.get("skins", ())),
        "animationCount": len(doc.get("animations", ())),
        "topology": topology(vertices, faces, mesh.vertex_normals),
    }
    views = np.stack([sample_view(vertices, faces, pixel_uv, tex, angle)
                      for angle in np.arange(VIEWS) * 2 * np.pi / VIEWS])
    cache.mkdir(parents=True, exist_ok=True)
    with saved.with_suffix(".part").open("wb") as output:
        np.savez_compressed(output, metadata=json.dumps(metadata), views=views)
    saved.with_suffix(".part").replace(saved)
    return metadata, views
