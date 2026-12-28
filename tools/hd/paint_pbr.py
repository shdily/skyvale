"""Bake uncompressed interchange materials and verify the two embedded WebP tiers on CPU."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re

import cv2
import numpy as np
from PIL import Image

from texture_geometry import (
    ambient_access, load_clean, nearest, project_references, raster, save_painted, unwrap,
)

RES = 1024
TEX = ("albedo", "orm", "normal")


def srgb(value):
    value = value.clip(0, 1)
    return np.where(value < .0031308, value * 12.92, 1.055 * value ** (1 / 2.4) - .055)


def linear(value):
    return np.where(value < .04045, value / 12.92, ((value + .055) / 1.055) ** 2.4)


def pixels(value):
    return np.rint(value.clip(0, 1) * 255).astype(np.uint8)


def resize(values, dim):
    return cv2.resize(values, (dim, dim), interpolation=cv2.INTER_AREA)


def blur(x, sigma):
    return cv2.GaussianBlur(x, (0, 0), sigma)


def stats(rgb, covered):
    if not np.any(covered):
        return dict(meanSaturation=0, valueStd=0, whiteCoverage=1, blank=True)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    s, v = hsv[:, :, 1][covered], hsv[:, :, 2][covered]
    saturation = float(s.mean() / 255)
    spread = float(v.std() / 255)
    white = float(((s < 14) & (v >= 236)).mean())
    return dict(meanSaturation=round(saturation, 6), valueStd=round(spread, 6),
                whiteCoverage=round(white, 6), blank=saturation < .055 or spread < .045 or white > .7)


def materials(color, ao, nearest_inside):
    # Albedo is sRGB. Relief, roughness, AO, tangent vectors and all downsampling use linear values.
    rgb = linear(color.astype(np.float32) / 255)
    luma = rgb @ np.array([.2126, .7152, .0722], np.float32)
    diffuse = np.sqrt(luma)
    feature = blur(diffuse, .85) - blur(diffuse, 3.2)
    # Avoid ridges around painted outlines or island borders. Only small soft changes in relief.
    relief = .08 * np.tanh(feature * 8)
    dx = cv2.Sobel(relief, cv2.CV_32F, 1, 0, scale=.34)
    dy = cv2.Sobel(relief, cv2.CV_32F, 0, 1, scale=.34)
    normal = np.dstack((-dx, -dy, np.ones_like(dx)))
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    cavity = blur(ao, .7) - np.maximum(-feature, 0) * .18
    warm = (rgb[:, :, 0] - rgb[:, :, 2]).clip(0, 1)
    accent = blur(np.maximum(diffuse - .42, 0) * warm, 1.4)
    roughness = .82 - .15 * blur(diffuse, 1.7) - .13 * accent - .05 * feature
    orm = np.dstack((cavity.clip(.72, 1), roughness.clip(.55, .88), accent * .4))
    return dict(albedo=color, orm=pixels(orm)[nearest_inside], normal=pixels(.5 + .5 * normal)[nearest_inside])


def half_size(material):
    diffuse = material["albedo"].astype(np.float32) / 255
    normal = resize(material["normal"].astype(np.float32) / 127.5 - 1, RES // 2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    return dict(albedo=pixels(srgb(resize(linear(diffuse), RES // 2))),
                orm=resize(material["orm"], RES // 2), normal=pixels(.5 + .5 * normal))


def encode(directory, material, covered, dim):
    report = dict(size=dim, files={})
    for name in TEX:
        source = material[name]
        blob = io.BytesIO()
        Image.fromarray(source).save(blob, "WEBP", quality=92 if name == "albedo" else 90, method=5)
        payload = blob.getvalue()
        with Image.open(io.BytesIO(payload)) as im:
            if im.format != "WEBP" or im.size != (dim, dim):
                raise ValueError("Invalid encoded texture")
            result = np.asarray(im.convert("RGB"))
        error = result[covered].astype(np.float32) - source[covered]
        mse = np.mean(error * error)
        record = dict(bytes=len(payload), sha256=hashlib.sha256(payload).hexdigest(),
                      psnrDb=round(float(10 * np.log10(65025 / max(1e-8, mse))), 2))
        if name == "albedo":
            report.update(stats(result, covered))
            # A nearly black border outside a photographed island causes black mip seams.
            rim = cv2.dilate(covered.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool) & ~covered
            report["blackRimFraction"] = round(float((result[rim].max(axis=1) < 4).mean()), 7) if rim.any() else 0
            if report["blank"] or report["blackRimFraction"] > .005:
                raise ValueError(f"Invalid compressed albedo: {report}")
        elif name == "orm":
            for label, plane in zip(("occlusion", "roughness", "metallic"), result[covered].T):
                record[label] = [round(float(plane.mean() / 255), 5), round(float(plane.std() / 255), 5)]
            if min(record["occlusion"][1], record["roughness"][1]) < .002:
                raise ValueError("Blank AO or roughness")
        else:
            tangent = result[covered].astype(np.float32) / 127.5 - 1
            record.update(maxLengthError=round(float(abs(np.linalg.norm(tangent, axis=1) - 1).max()), 5),
                          xyStd=round(float(tangent[:, :2].std()), 5))
            if record["maxLengthError"] > .15 or record["xyStd"] < .002 or tangent[:, 2].min() < .80:
                raise ValueError(f"Invalid tangent normals: {record}")
        dest = directory / f"{name}.{dim}.webp"
        temp = dest.with_suffix(".part")
        temp.write_bytes(payload)
        temp.replace(dest)
        report["files"][name] = record
    return report


def paint(root, work, model):
    key = model["entityId"]
    if not re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}", key):
        raise ValueError("Invalid entity id")
    clean = work / "clean" / f"{key}.glb"
    painted = work / "painted" / clean.name
    out = work / "textures" / key
    out.mkdir(exist_ok=True, parents=True)
    painted.parent.mkdir(exist_ok=True, parents=True)
    pos, normals, uv, tri, source = load_clean(clean)
    unwrap_needed = uv is None or len(uv) != len(pos) or uv.min() < -.0001 or uv.max() > 1.0001
    if not unwrap_needed:
        a, b, c = uv[tri].transpose(1, 2, 0)
        area = np.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * .5
        unwrap_needed = bool(area.sum() < .02 or (area < 1e-12).mean() > .02)
    if unwrap_needed:
        pos, normals, uv, tri = unwrap(pos, normals, tri, work)
        source = None
    access = ambient_access(pos, normals)
    ao = np.zeros((RES, RES), np.float32)
    for y, x, ids, bary in raster(uv, tri, RES):
        ao[y, x] = np.sum(access[tri[ids]] * bary, axis=1)
    mask = ao > 0
    nearest_inside = nearest(mask)
    if source is not None:
        rgb = linear(source[:, :, :3].astype(np.float32) / 255)
        alpha = source[:, :, 3].astype(np.float32) / 255
        coverage = resize(alpha, RES)
        image = pixels(srgb(resize(rgb * alpha[:, :, None], RES) / np.maximum(coverage[:, :, None], .0001)))
        missing = mask & (coverage < .5)
        # Broad, completely uniform neutral swatches indicate an unpainted atlas island.
        gray = (np.ptp(image, axis=2) < 4) & (image[:, :, 0] > 65)
        value = image[:, :, 0]
        kernel = np.ones((5, 5), np.uint8)
        flat = gray & (cv2.morphologyEx(value, cv2.MORPH_GRADIENT, kernel) < 3) & mask
        if flat.sum() > mask.sum() * .05:
            missing |= flat
    else:
        image = np.zeros((RES, RES, 3), np.uint8)
        missing = mask.copy()
    original = stats(image, mask & ~missing)
    if original["blank"]:
        missing = mask.copy()
    if np.any(missing):
        folder = (root / model["referenceDir"]).resolve()
        if not folder.is_relative_to(root):
            raise ValueError("Reference directory must be inside the project")
        replacement = project_references(folder, model.get("viewIndices", [0, 4, 2]), pos, normals, uv, tri, RES)
        image[missing] = replacement[missing].clip(0, 255).astype(np.uint8)
    # Extrude every chart into all spare texels, including the final mip's footprint.
    maps = materials(image[nearest_inside], ao[nearest_inside], nearest_inside)
    lod0 = encode(out, maps, mask, RES)
    lod1 = encode(out, half_size(maps), resize(mask.astype(np.float32), RES // 2) > .25, RES // 2)
    save_painted(painted, pos, normals, uv, tri, maps)
    summary = dict(entityId=key, unwrapped=unwrap_needed, source=original,
                   uvCoverage=round(float(mask.mean()), 6), projectedPixels=int(missing.sum()),
                   cleanHash=hashlib.sha256(clean.read_bytes()).hexdigest(),
                   paintedHash=hashlib.sha256(painted.read_bytes()).hexdigest(),
                   albedoColorSpace="sRGB", ormColorSpace="linear", normalColorSpace="linear",
                   lod0=lod0, lod1=lod1)
    (out / "audit.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"{key}: {int(mask.sum())} UV texels, {missing.sum()} projected, "
          f"{sum(rec['bytes'] for tier in (lod0, lod1) for rec in tier['files'].values())} WebP bytes", flush=True)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--entity")
    args = parser.parse_args()
    mapping = json.loads((args.work / "mapping.json").read_text(encoding="utf-8-sig"))
    selected = [m for m in mapping["models"] if not args.entity or args.entity == m["entityId"]]
    if not selected:
        raise SystemExit("No matching model")
    reports = [paint(args.root.resolve(), args.work.resolve(), model) for model in selected]
    if not args.entity:
        (args.work / "texture-audit.json").write_text(json.dumps(reports, indent=2), encoding="utf-8")
