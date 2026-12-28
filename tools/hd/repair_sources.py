"""Normalize and repair the private staging meshes. Never write to source files.

Run after analyze_sources.py, using the same --root. Independent staged output
is verified and atomically promoted to clean/<entityId>.glb. No GPU, network
access or Blender scene is required.
"""

import argparse
import math
import os
import re
from pathlib import Path

for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[variable] = "1"

import numpy as np

from analyze_geometry import VIEWS, digest, load_mesh, sample_view, scan, texture_sample, topology
from analyze_sources import private_dir, read, save
from repair_glb import albedo, encode
from repair_topology import repair


def validate(original_views, asset, path, source_texture, original_area):
    mesh = load_mesh(path)
    if not (np.isfinite(mesh.vertices).all() and np.isfinite(mesh.vertex_normals).all()):
        raise ValueError("Non-finite positions or normals")
    after = topology(mesh.vertices, mesh.faces, mesh.vertex_normals)
    problems = [key for key in ("nonManifoldEdges", "windingConflicts", "flippedNormals",
                                "badNormals", "degenerate", "duplicateFaces") if after[key]]
    if problems:
        raise ValueError(f"Mesh topology rejected for {asset['entityId']}: {problems}")
    foot_error = abs(float(mesh.bounds[0, 1]))
    height_error = abs(float(mesh.extents[1]) - asset["heightM"])
    if foot_error >= .001 or height_error >= .001:
        raise ValueError("Contact or height error beyond tolerance")
    if source_texture != albedo(path):
        raise ValueError("The source albedo changed")
    tex, pixel_uv, quality = texture_sample(mesh)
    if quality["missing"] or not quality["hasUV"]:
        raise ValueError("UV or albedo was lost")
    angle = asset["viewIndices"][0]
    if abs(math.remainder(angle * 2 * math.pi / VIEWS - asset["yawRad"], math.tau)) > 1e-8:
        raise ValueError("Mapping angle and selected reference do not agree")
    ious, errors = [], []
    for i in (0, VIEWS//4, VIEWS//2, 3*VIEWS//4):
        src = original_views[(angle+i) % VIEWS]
        dst = sample_view(mesh.vertices, mesh.faces, pixel_uv, tex, i * math.tau / VIEWS)
        common = (src[:, :, 3] > 0) & (dst[:, :, 3] > 0)
        either = (src[:, :, 3] > 0) | (dst[:, :, 3] > 0)
        ious.append(float(common.sum() / either.sum()))
        errors.append(float(np.abs(src[common, :3].astype(float) - dst[common, :3]).mean() / 255))
    area_delta = float(mesh.area / original_area - 1)
    if min(ious) < .985 or max(errors) > .015 or abs(area_delta) > .02:
        raise ValueError(f"Excessive change to {asset['entityId']}: {ious} {errors} {area_delta}")
    return {
        "after": after, "texture": quality, "albedoIdentical": True, "bounds": mesh.bounds.tolist(),
        "footErrorM": foot_error, "heightErrorM": height_error, "relativeAreaChange": area_delta,
        "silhouetteIoU": ious, "meanAbsoluteColorError": errors,
    }


def process(root, work, asset):
    key = asset["entityId"]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}", key):
        raise ValueError("Unsafe output name")
    src = (root / asset["source"]).resolve(strict=True)
    if not src.is_relative_to((root / "model").resolve()):
        raise ValueError("Input path outside private model tree")
    before, original_views = scan(src, work / "analysis")
    if before["sha256"] != asset["sha256"]:
        raise ValueError("Source changed since the mapping run")
    mesh = load_mesh(src)
    c, s = math.cos(asset["yawRad"]), math.sin(asset["yawRad"])
    rotation = np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])
    rotation[np.abs(rotation) < 1e-14] = 0
    if not np.allclose(asset["forwardVector"] @ rotation, [0., 0., 1.], atol=1e-8):
        raise ValueError("Input axis calibration failed")
    vertices = (mesh.vertices - asset["origin"]) @ rotation * asset["scale"]
    normals = mesh.vertex_normals @ rotation
    if mesh.visual.uv is None:
        raise ValueError("No UV set. Re-project the untextured model before this step.")
    pos, tri, nrm, uv, details = repair(vertices, np.asarray(mesh.faces), normals, mesh.visual.uv)
    initial = albedo(src)
    glb = encode(key, pos, tri, nrm, uv, initial)
    out = work / "clean" / f"{key}.glb"
    staged = work / "analysis" / f"{key}.part.glb"
    if staged.is_symlink() or out.is_symlink():
        raise ValueError("Unexpected redirected staging file")
    try:
        staged.write_bytes(glb)
        checks = validate(original_views, asset, staged, initial, mesh.area * asset["scale"]**2)
        sha = digest(staged)
        if not out.is_file() or digest(out) != sha:
            staged.replace(out)
    finally:
        staged.unlink(missing_ok=True)
    return {"entityId": key, "sourceSha256": asset["sha256"], "sha256": sha, "bytes": len(glb),
            "path": out.relative_to(root).as_posix(), "before": before["topology"],
            "operations": details, **checks}


def main(root):
    work = private_dir(root)
    for name in ("analysis", "clean"):
        folder = work / name
        if folder.resolve() != folder:
            raise ValueError("Unexpected staging folder redirect")
        folder.mkdir(exist_ok=True)
    mapping = read(work / "mapping.json")
    models = mapping["models"]
    if mapping["version"] != 1 or not models or len({x["entityId"] for x in models}) != len(models):
        raise ValueError("Invalid mapping")
    results = []
    for asset in models:
        report = process(root, work, asset)
        results.append(report)
        print(report["entityId"], report["after"]["triangles"],
              "min IoU", round(min(report["silhouetteIoU"]), 6),
              "max RGB MAE", round(max(report["meanAbsoluteColorError"]), 6), flush=True)
    summary = {stage: {key: sum(r[stage][key] for r in results)
                       for key in ("triangles", "vertices", "openEdges", "nonManifoldEdges",
                                   "windingConflicts", "degenerate", "duplicateFaces", "flippedNormals")}
               for stage in ("before", "after")}
    summary["maxFootErrorM"] = max(r["footErrorM"] for r in results)
    summary["maxHeightErrorM"] = max(r["heightErrorM"] for r in results)
    summary["minSilhouetteIoU"] = min(min(r["silhouetteIoU"]) for r in results)
    summary["maxMeanAbsoluteColorError"] = max(max(r["meanAbsoluteColorError"]) for r in results)
    summary["cappedLoops"] = sum(r["operations"]["cappedLoops"] for r in results)
    summary["preservedLoops"] = sum(r["operations"]["preservedLoops"] for r in results)
    save(work / "repair.json", {"version": 1, "models": results, "summary": summary})
    print(summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    main(parser.parse_args().root.resolve())
