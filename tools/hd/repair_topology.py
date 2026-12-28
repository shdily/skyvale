"""Manifold separation and conservative gap repair, retaining texture charts.

The connectivity graph is built on welded positions, independently from the
per-corner UV and normal streams. Operation order and all tie breaks are fixed.
"""

from itertools import combinations

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-20)


def cross_normals(points, tri):
    a, b, c = points[tri].transpose(1, 0, 2)
    return np.cross(b - a, c - a)


def edge_groups(tri):
    a, b = tri.ravel(), tri[:, (1, 2, 0)].ravel()
    ids = np.minimum(a, b).astype(np.int64) * (int(tri.max()) + 1) + np.maximum(a, b)
    order = ids.argsort(kind="stable")
    first = np.flatnonzero(np.r_[True, np.diff(ids[order]) != 0])
    return a, b, order, first, np.diff(np.r_[first, len(ids)])


def graph_labels(rows, cols, n):
    graph = coo_matrix((np.ones(len(rows), np.uint8), (rows, cols)), shape=(n, n))
    return connected_components(graph, directed=False)[1]


def principal_pair(ids, a, b, normals, area):
    """Keep the two best-aligned faces sharing a crowded edge on the same sheet."""
    def merit(pair):
        i, j = pair
        aligned = float(normals[i // 3] @ normals[j // 3])
        opposite = a[i] == b[j]
        return (2.2 * opposite + aligned, min(area[i // 3], area[j // 3]))
    return max(combinations(ids, 2), key=merit)


def paired_sides(points, tri):
    a, b, order, starts, counts = edge_groups(tri)
    paired = starts[counts == 2]
    left, right = order[paired], order[paired + 1]
    extra = []
    raw = cross_normals(points, tri)
    directions, areas = unit(raw), np.linalg.norm(raw, axis=1)
    for start, count in zip(starts[counts > 2], counts[counts > 2]):
        group = order[start:start+count].tolist()
        while len(group) >= 2:
            i, j = principal_pair(group, a, b, directions, areas)
            extra.append([i, j])
            group.remove(i)
            group.remove(j)
    if extra:
        i, j = np.array(extra).T
        left, right = np.r_[left, i], np.r_[right, j]
    return left, right, a[left] == a[right]


def fan_partition(points, tri, left, right, same):
    """Split edge and vertex pinches between independent face fans."""
    next_l = left - left % 3 + (left + 1) % 3
    next_r = right - right % 3 + (right + 1) % 3
    fans = graph_labels(np.r_[left, next_l],
                        np.r_[np.where(same, right, next_r), np.where(same, next_r, right)],
                        tri.size)
    _, starts = np.unique(fans, return_index=True)
    originals = tri.ravel()[starts]
    if not np.array_equal(originals[fans], tri.ravel()):
        raise ValueError("Inconsistent fan partition")
    return originals, fans.reshape(-1, 3)


def orient(points, tri, corner_normals):
    """Orient directly adjacent faces by parity, then use original normals per shell."""
    a, _, order, starts, counts = edge_groups(tri)
    paired = starts[counts == 2]
    left, right = order[paired], order[paired + 1]
    same = a[left] == a[right]
    i, j = left // 3, right // 3
    # Only traverse patches joined by inconsistent edges. The common case is
    # solved in a compiled sparse connected-components pass.
    patch = graph_labels(i[~same], j[~same], len(tri))
    signs = np.zeros(int(patch.max()) + 1, np.int8)
    linked = {}
    for x, y in zip(patch[i[same]], patch[j[same]]):
        linked.setdefault(int(x), set()).add(int(y))
        linked.setdefault(int(y), set()).add(int(x))
    for seed in linked:
        if signs[seed]:
            continue
        signs[seed] = 1
        stack = [seed]
        while stack:
            x = stack.pop()
            for y in linked[x]:
                if not signs[y]:
                    signs[y] = -signs[x]
                    stack.append(y)
    signs[signs == 0] = 1
    local = signs[patch]
    comp = graph_labels(i, j, len(tri))
    raw = cross_normals(points, tri)
    agree = (raw * corner_normals.mean(axis=1)).sum(axis=1) * local
    votes = np.bincount(comp, agree)
    flip = (local * np.where(votes[comp] < 0, -1, 1)) < 0
    return flip


def split_pinches(points, tri, corners, normals, stats):
    """Resolve accidental contacts without connecting unrelated UV seams."""
    source = points.copy()
    labels = np.arange(len(points))
    split_faces = 0
    for iteration in range(5):
        a, b, order, starts, counts = edge_groups(tri)
        doubles = starts[counts == 2]
        bad_winding = doubles[a[order[doubles]] == a[order[doubles + 1]]]
        crowded = counts > 2
        if iteration and not crowded.any() and not len(bad_winding):
            break
        left, right, same = paired_sides(points, tri)
        if iteration:
            # A pinched or non-orientable loop may reconnect both ends of a
            # split through its neighbours. Cut only the disputed triangle.
            detach = set((order[bad_winding + 1] // 3).tolist())
            raw = cross_normals(points, tri)
            directions, area = unit(raw), np.linalg.norm(raw, axis=1)
            for start, count in zip(starts[crowded], counts[crowded]):
                ids = order[start:start+count]
                keep = principal_pair(ids, a, b, directions, area)
                detach.update(int(k // 3) for k in ids if k not in keep)
            attach = np.ones(len(tri), bool)
            attach[list(detach)] = False
            retain = attach[left // 3] & attach[right // 3]
            left, right, same = left[retain], right[retain], same[retain]
            split_faces += len(detach)
        indices, tri = fan_partition(points, tri, left, right, same)
        labels, points = labels[indices], points[indices]
        flip = orient(points, tri, normals[corners])
        stats["reorientedFaces"] += int(flip.sum())
        tri[flip] = tri[flip, ::-1]
        corners[flip] = corners[flip, ::-1]
    else:
        raise ValueError("Could not isolate a non-orientable sheet")
    # Coincident charts in the same fan still share one geometric point. At
    # true sheet contacts, displace only the smaller fan toward its centroid.
    magnitude = 0.
    duplicates = np.flatnonzero(np.bincount(labels) > 1)
    if len(duplicates):
        incident = np.bincount(tri.ravel())
        centers = np.repeat(points[tri].mean(axis=1), 3, axis=0)
        mean = np.column_stack([np.bincount(tri.ravel(), weights=x) for x in centers.T])
        mean /= incident[:, None]
        direction = unit(mean - points)
        epsilon = min(np.ptp(points[:, 1]) * .000012, .00005)
        ordered = labels.argsort(kind="stable")
        starts = np.r_[0, np.cumsum(np.bincount(labels))]
        for key in duplicates:
            group = ordered[starts[key]:starts[key+1]]
            group = group[np.argsort(-incident[group], kind="stable")]
            for rank, k in enumerate(group[1:], 1):
                offset = direction[k] * epsilon * (.65 + .35 * rank / len(group))
                if not np.linalg.norm(offset):
                    offset[0] = epsilon * rank / len(group)
                points[k] += offset
        magnitude = float(np.linalg.norm(points - source[labels], axis=1).max())
    stats["splitFans"] = int(len(points) - len(np.unique(labels)))
    stats["isolatedFaces"] = int(split_faces)
    stats["maxSeparationM"] = magnitude
    return points, tri, corners


def patch_loops(points, tri, uv, normals, stats):
    """Cap small star-shaped holes, preserving open hems, eyelids and feather cards."""
    a, b, order, starts, counts = edge_groups(tri)
    boundary = order[starts[counts == 1]]
    if not len(boundary):
        return points, tri, uv, normals
    step = {int(a[edge]): int(edge) for edge in boundary}
    used = set()
    inserts, new_uv, new_norm, new_points = [], [], [], []
    height = float(np.ptp(points[:, 1]))
    face_raw = cross_normals(points, tri)
    face_norm = unit(face_raw)
    stats["preCapBoundaries"] = int(len(boundary))
    for edge in boundary:
        first = int(a[edge])
        if first in used:
            continue
        ring, current = [], first
        while current in step and current not in used:
            used.add(current)
            k = step[current]
            ring.append(k)
            current = int(b[k])
        if current != first or not (3 <= len(ring) <= 32):
            stats["preservedLoops"] += 1
            continue
        ring = np.asarray(ring, int)
        left, right = a[ring], b[ring]
        rim = points[left]
        center = rim.mean(axis=0)
        extent = float(np.linalg.norm(np.ptp(rim, axis=0))) / height
        side = np.cross(points[left] - points[right], center - points[right])
        lengths = np.linalg.norm(side, axis=1)
        axis = unit(side.sum(axis=0))
        alignment = (unit(side) * face_norm[ring // 3]).sum(axis=1)
        # The outer edge of an open sheet points away from any attempted cap.
        # Reject ribbon slivers, broad apertures, twisted contours and cutouts.
        if (extent > .043 or lengths.min() < height**2 * 1e-9 or
                lengths.sum() > height**2 * .0011 or (unit(side) @ axis).min() < .21 or
                alignment.mean() < .14 or np.mean(alignment < -.35) > .25):
            stats["preservedLoops"] += 1
            continue
        center_id = len(points) + len(new_points)
        new_points.append(center)
        rows = np.column_stack((right, left, np.full(len(ring), center_id)))
        inserts.append(rows)
        f, start = ring // 3, ring % 3
        # Borrow an inward texel strip from the adjacent UV triangle. No
        # samples from black atlas padding, even when the loop crosses a seam.
        uv_a, uv_b = uv[f, start], uv[f, (start + 1) % 3]
        uv_in = uv[f, (start + 2) % 3]
        sample = .425 * (uv_a + uv_b) + .15 * uv_in
        new_uv.append(np.stack([uv_b, uv_a, sample], axis=1))
        new_norm.append(np.stack([normals[f, (start+1) % 3], normals[f, start],
                                  np.tile(axis, (len(ring), 1))], axis=1))
        stats["cappedLoops"] += 1
        stats["addedFaces"] += len(rows)
    if not inserts:
        return points, tri, uv, normals
    return (np.vstack([points, new_points]), np.vstack([tri, *inserts]),
            np.vstack([uv, *new_uv]), np.vstack([normals, *new_norm]))


def repair(vertices, faces, normals, uv):
    stats = dict(reorientedFaces=0, cappedLoops=0, addedFaces=0, preservedLoops=0, preCapBoundaries=0)
    points, index = np.unique(vertices, axis=0, return_inverse=True)
    tri = index.ravel()[faces]
    raw = cross_normals(points, tri)
    valid = np.linalg.norm(raw, axis=1) > np.ptp(points[:, 1])**2 * 1e-13
    _, distinct = np.unique(np.sort(tri, axis=1), axis=0, return_index=True)
    keep = np.zeros(len(tri), bool)
    keep[distinct] = True
    keep &= valid
    stats["removedFaces"] = int((~keep).sum())
    points, tri, corners = split_pinches(points, tri[keep], faces[keep], normals, stats)
    points, tri, texcoords, shading = patch_loops(points, tri, uv[corners], normals[corners], stats)
    # Establish the final contact plane after separation. Quantize only once.
    height = np.ptp(vertices[:, 1])
    points[:, 1] -= points[:, 1].min()
    points *= height / points[:, 1].max()
    points = points.astype("<f4").astype(float)
    face = unit(cross_normals(points, tri))
    shade = unit(shading)
    restore = np.einsum("fij,fj->fi", shade, face) < .01
    stats["correctedCorners"] = int(restore.sum())
    smooth = np.column_stack([np.bincount(tri.ravel(), weights=np.repeat(x, 3))
                              for x in face.T])
    smooth = unit(smooth)
    candidate = smooth[tri[restore]]
    local = np.repeat(face, restore.sum(axis=1), axis=0)
    invalid = (candidate * local).sum(axis=1) < .08
    candidate[invalid] = local[invalid]
    shade[restore] = candidate
    # Interleave identical corners only, retaining artwork seams and split normals.
    packed = np.column_stack([points[tri.ravel()], shade.reshape(-1, 3),
                              texcoords.reshape(-1, 2)]).astype("<f4")
    packed, indices = np.unique(packed, axis=0, return_inverse=True)
    return packed[:, :3], indices.reshape(-1, 3), packed[:, 3:6], packed[:, 6:8], stats
