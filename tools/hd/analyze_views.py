"""Measure source views and isolated reference crops without a GPU or a browser."""

from pathlib import Path

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from analyze_geometry import VIEWS, digest

REF_REL = 1


def isolate(path):
    bgr = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError(f"Cannot decode reference {path}")
    rgb = cv2.cvtColor(cv2.resize(bgr, (448, 448), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    border = np.concatenate([rgb[:3].reshape(-1, 3), rgb[-3:].reshape(-1, 3),
                             rgb[:, :3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3)])
    diff = rgb.astype(np.float32) - np.median(border, axis=0)
    # A white studio floor has smooth luminance variation. Reject its diffuse shadow.
    mask = ((np.ptp(diff, axis=2) > 14) | (abs(diff.mean(axis=2)) > 28)).astype(np.uint8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
    _, labels, sizes, _ = cv2.connectedComponentsWithStats(mask)
    valid = sizes[:, 4] > mask.size * .0005
    valid[0] = False
    return np.dstack((rgb, valid[labels].astype(np.uint8) * 255))


def reference_views(folder: Path, cache: Path):
    paths = [next(folder.glob(f"{i:02}_*.png")) for i in (1, 2, 3)]
    key = "".join(digest(path)[:20] for path in paths)
    cached = cache / f"ref-{key}.{REF_REL}.npz"
    if not cached.exists():
        views = np.stack([isolate(path) for path in paths])
        cache.mkdir(parents=True, exist_ok=True)
        with cached.with_suffix(".part").open("wb") as output:
            np.savez_compressed(output, views=views)
        cached.with_suffix(".part").replace(cached)
    with np.load(cached, allow_pickle=False) as data:
        return data["views"]


def descriptor(view):
    y, x = np.nonzero(view[:, :, 3])
    if not len(x):
        raise ValueError("Empty foreground")
    crop = view[y.min():y.max()+1, x.min():x.max()+1]
    aspect = np.log(crop.shape[1] / crop.shape[0])
    rgb = np.ascontiguousarray(crop[:, :, :3])
    mask = crop[:, :, 3].astype(np.float32) / 255
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    h, s, v = hsv[mask > .5].astype(np.float32).T
    # Circular hue histogram. Low-chroma pixels contribute to the neutral value bins.
    hue = np.floor(h / 7.5).astype(np.int32) % 24
    chroma = np.minimum(s / 60, 1) * np.minimum(v / 70, 1)
    bins = np.bincount(hue, chroma, minlength=24)
    bins = .5 * bins + .25 * (np.roll(bins, -1) + np.roll(bins, 1))
    gray = np.bincount((v / 32).astype(int), 1 - chroma, minlength=8)
    hist = np.sqrt(np.r_[bins, gray] / len(s))
    # Compare soft silhouettes separately from local colour. Premultiply before resizing.
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    lab = (lab - [128, 128, 128]) / [150, 75, 75]
    fields = np.dstack((mask, mask[:, :, None] * lab)).astype(np.float32)
    scaled = cv2.resize(fields, (22, 22), interpolation=cv2.INTER_AREA)
    scaled = cv2.GaussianBlur(scaled, (5, 5), .75)
    return aspect, hist, scaled


def compare(sources, targets):
    """Return angular distances and corresponding side/three-quarter view choices."""
    def arrays(items):
        return [np.stack(x) for x in zip(*(descriptor(v) for v in items))]

    orig_aspect, orig_hist, orig_grid = arrays(v for views in sources for v in views)
    ref_aspect, ref_hist, ref_grid = arrays(v for views in targets for v in views)
    n, m = len(sources), len(targets)
    aspect = abs(orig_aspect[:, None] - ref_aspect)
    hue = np.sqrt(np.clip(1 - orig_hist @ ref_hist.T, 0, 1))
    parts = np.empty((n * VIEWS, m * 3, 4), np.float32)
    parts[:, :, 0] = np.minimum(aspect, 1)
    parts[:, :, 1] = hue
    for i, grid in enumerate(orig_grid):
        a, b = grid[:, :, 0], ref_grid[:, :, :, 0]
        overlap = np.minimum(a, b)
        total = np.maximum(a, b).sum(axis=(1, 2))
        parts[i, :, 2] = 1 - overlap.sum(axis=(1, 2)) / total
        delta = grid[:, :, 1:] * b[:, :, :, None] - ref_grid[:, :, :, 1:] * a[:, :, None]
        parts[i, :, 3] = np.linalg.norm(delta, axis=-1).sum(axis=(1, 2)) / np.maximum(
            (a * b).sum(axis=(1, 2)), 1)
    parts = parts.reshape(n, VIEWS, m, 3, 4).transpose(0, 2, 1, 3, 4)
    costs = parts @ np.array([.14, .30, .27, .29])
    out = costs[:, :, :, 0] * .56
    oriented = [np.broadcast_to(np.arange(VIEWS), out.shape)]
    for slot, offset, weight in [(1, VIEWS // 4, .26), (2, VIEWS // 8, .18)]:
        options = [(sign * offset + delta, .014 * abs(delta))
                   for sign in (-1, 1) for delta in (0, -1, 1)]
        scores = np.stack([np.roll(costs[:, :, :, slot], -d, axis=2) + penalty
                           for d, penalty in options], axis=-1)
        out += scores.min(axis=-1) * weight
        oriented.append((oriented[0] + np.array([d for d, _ in options])[scores.argmin(axis=-1)]) % VIEWS)
    return out, parts, np.stack(oriented, axis=-1)


def landmarks(view):
    """Upper contour and largest dark islands, stable under an albedo palette swap."""
    ys, xs = np.nonzero(view[:, :, 3])
    image = view[ys.min():ys.max()+1, xs.min():xs.max()+1]
    mask = image[:, :, 3] > 0
    height, width = mask.shape
    dark = mask & (image[:, :, :3].max(axis=2) < 116)
    _, _, stats, centers = cv2.connectedComponentsWithStats(dark.astype(np.uint8))
    ids = np.argsort(stats[1:, 4])[::-1][:2] + 1
    result = []
    for band in np.array_split(mask, 14)[:8]:
        x = np.nonzero(band)[1]
        result.extend([x.min() / width, x.max() / width, band.mean()] if len(x) else [0] * 3)
    eyes = np.zeros((2, 3))
    for row, k in enumerate(ids):
        eyes[row] = (*list(centers[k] / [width, height]), stats[k, 4] / mask.size)
    return np.array(result), eyes


def structural_cost(front, side, target):
    def compare_front(view):
        profile, eyes = landmarks(view)
        eyes = eyes[eyes[:, 0].argsort()]
        return profile, np.r_[eyes[1, 0] - eyes[0, 0], eyes[:, 1].mean(),
                              np.sqrt(eyes[:, 2].sum())]

    profile_a, pair_a = compare_front(front)
    profile_b, pair_b = compare_front(target[0])
    side_a, spot_a = landmarks(side)
    side_b, spot_b = landmarks(target[1])
    return (.38 * abs(profile_a - profile_b).mean() + .30 * abs(pair_a - pair_b).mean()
            + .20 * abs(side_a - side_b).mean() + .12 * abs(spot_a[0, :2] - spot_b[0, :2]).mean())


def assign(sources, targets, eligible):
    scores, parts, views = compare(sources, targets)
    best = np.where(eligible, scores.min(axis=2), np.inf)
    rows, cols = linear_sum_assignment(best)
    if len(rows) != len(sources):
        raise ValueError("There are more source files than compatible reference IDs")
    trusted = [i for i, j in zip(rows, cols) if best[i, j] < .215 and
               np.min(np.delete(best[i], j)) - best[i, j] > .065]
    votes = [scores[i, cols[i]].argmin() for i in trusted]
    consensus = int(np.bincount(votes).argmax()) if votes else 0
    same_axis = len(votes) >= 4 and votes.count(consensus) / len(votes) >= .9
    occupied = set(cols)
    results = []
    for i, j in zip(rows, cols):
        structural = []
        angle = scores[i, j].argmin()
        if i not in trusted and same_axis:
            # A generated mesh may use a different palette. Test unclaimed silhouettes
            # against the common camera frame without silently upgrading confidence.
            structural = sorted((float(structural_cost(
                sources[i][consensus], sources[i][(consensus - VIEWS // 4) % VIEWS], target)), k)
                for k, target in enumerate(targets) if eligible[i, k] and (k == j or k not in occupied))
            if (len(structural) > 1 and structural[0][0] < .07 and
                    structural[0][0] < .65 * structural[1][0]):
                occupied.remove(j)
                j = structural[0][1]
                occupied.add(j)
                angle = consensus
        ranked = np.argsort(best[i])
        competitor = next((k for k in ranked if k != j and np.isfinite(best[i, k])), None)
        chosen = views[i, j, angle]
        detail = parts[i, j, chosen, np.arange(3)]
        cost = scores[i, j, angle]
        margin = best[i, competitor] - cost if competitor is not None else 0.0
        reverse = scores[i, j, (angle + VIEWS // 2) % VIEWS] - cost
        results.append({
            "target": int(j), "views": chosen.tolist(),
            "cost": float(cost), "margin": float(margin), "reverseMargin": float(reverse),
            "terms": detail.tolist(), "angularCosts": scores[i, j].tolist(),
            "alternatives": [(int(k), float(best[i, k])) for k in ranked[:4] if np.isfinite(best[i, k])],
            "confidence": "high" if i in trusted else "low",
            "structuralAlternatives": [(int(k), value) for value, k in structural[:4]],
        })
    return results
