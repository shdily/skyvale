"""Offline smoke tests for the topology solver and optional full staging audit.

Run without arguments on generic geometry. Add --root <project> to verify the
private mappings, review thumbnails and all clean files against source hashes.
"""

import argparse
import math
import re
from pathlib import Path

import numpy as np

from analyze_geometry import digest, load_mesh, topology
from analyze_sources import Catalog, input_files, read
from repair_glb import albedo
from repair_topology import edge_groups, fan_partition, paired_sides, repair


def require(condition, reason):
    if not condition:
        raise AssertionError(reason)


def manifold(points, faces):
    positions, index = np.unique(points, axis=0, return_inverse=True)
    tri = index.ravel()[faces]
    a, _, order, starts, counts = edge_groups(tri)
    require(counts.max() <= 2, "More than two faces sharing a welded edge")
    paired = starts[counts == 2]
    require(np.all(a[order[paired]] != a[order[paired + 1]]), "Inconsistent winding")
    fan_ids, _ = fan_partition(positions, tri, *paired_sides(positions, tri))
    require(len(fan_ids) == len(positions), "Disconnected fans at a welded vertex")


def synthetic():
    # Open sheet with a tiny internal hole. Keep the outside contour.
    outer = np.array([[-1, 0, 0], [1, 0, 0], [1, 2, 0], [-1, 2, 0]], float)
    inner = (outer - [0, 1, 0]) * .01 + [0, 1, 0]
    points = np.vstack([outer, inner])
    faces = np.array([(0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5),
                      (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)])
    faces[2] = faces[2, ::-1]
    faces = np.vstack([faces, (0, 1, 5), (0, 1, 0)])
    normals = np.tile([0., 0., 1.], (len(points), 1))
    uv = (points[:, :2] + [1., 0.]) / 2
    p, f, n, _, actions = repair(points, faces, normals, uv)
    manifold(p, f)
    audit = topology(p, f, n)
    require(audit["openEdges"] == 4 and actions["cappedLoops"] == 1, "Unexpected loop treatment")
    require(not audit["flippedNormals"] and actions["removedFaces"] == 2, "Invalid face treatment")
    # Two unrelated triangles touch an already manifold edge and corner.
    points = np.vstack([outer, [.6, .1, .5], [-.1, .5, .7], [-.7, .6, .5]])
    faces = np.array([(0, 1, 2), (0, 2, 3), (0, 2, 4), (0, 5, 6)])
    normals = np.tile([0., 0., 1.], (len(points), 1))
    uv = (points[:, :2] + [1., 0.]) / 2
    p, f, _, _, actions = repair(points, faces, normals, uv)
    manifold(p, f)
    require(len(f) == len(faces) and actions["splitFans"] > 0, "Lost a pinched face")
    print("PASS synthetic topology")


def audit(root):
    work = root / "web/private-assets/work"
    report = read(work / "mapping.json")
    repairs = read(work / "repair.json")
    catalog = Catalog(root)
    records = {item["entityId"]: item for item in repairs["models"]}
    originals = input_files(root / "model/模型")
    require(set(originals) == {root / m["source"] for m in report["models"]}, "Incomplete sources")
    require(len(records) == len(originals) == len(report["models"]), "Duplicate source or target")
    html = (work / "index.html").read_text(encoding="utf-8")
    preview = re.findall('src="([^"]+)"', html)
    require(len(preview) == len(set(preview)) == 6 * len(records), "Unexpected review image count")
    require(all((work / p).is_file() for p in preview), "Missing review thumbnail")
    for entry in report["models"]:
        key = entry["entityId"]
        src, out = root / entry["source"], work / "clean" / f"{key}.glb"
        record = records[key]
        require(catalog.identify({"model_id": entry["referenceId"]})["entityId"] == key,
                f"Changed game ID for {key}")
        require(digest(src) == entry["sha256"] == record["sourceSha256"], f"Source mismatch: {key}")
        require(digest(out) == record["sha256"], f"Output mismatch: {key}")
        require(albedo(src) == albedo(out), f"Albedo mismatch: {key}")
        mesh = load_mesh(out)
        manifold(mesh.vertices, mesh.faces)
        measured = topology(mesh.vertices, mesh.faces, mesh.vertex_normals)
        require(measured == record["after"], f"Audit mismatch: {key}")
        require(abs(mesh.bounds[0, 1]) < .001 and abs(mesh.extents[1] - entry["heightM"]) < .001,
                f"Wrong ground contact or scale: {key}")
        require(np.isfinite(mesh.visual.uv).all() and not record["texture"]["collapsedUV"],
                f"Invalid UVs: {key}")
        x, y, z = entry["forwardVector"]
        yaw = entry["yawRad"]
        require(abs(y) < 1e-8 and abs(-x * math.sin(yaw) + z * math.cos(yaw) - 1) < 1e-8,
                f"Invalid front axis: {key}")
    print(f"PASS {len(records)} source hashes, embedded textures, topology, units and {len(preview)} previews")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path)
    args = parser.parse_args()
    synthetic()
    if args.root:
        audit(args.root.resolve())
