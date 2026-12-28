/** Compare orthographic coverage without a browser, a render context or screenshots. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bounds } from './glb_io.mjs';

const SIZE = 192;

/** Evaluate the local rig exporters' synchronized LINEAR tracks at keys and midpoints. */
function sampledSkin({ doc, accessor }) {
  const { Matrix4, Vector3, Quaternion } = createRequire(new URL('../../web/package.json', import.meta.url))('three');
  const skin = doc.skins[0], ibm = accessor(skin.inverseBindMatrices);
  const inverse = skin.joints.map((_, i) => new Matrix4().fromArray(ibm, i * 16));
  const world = doc.nodes.map(() => new Matrix4());
  const parent = new Int32Array(world.length).fill(-1);
  doc.nodes.forEach((node, i) => node.children?.forEach(child => { parent[child] = i; }));
  const tr = new Vector3(), q = new Quaternion(), sc = new Vector3(), tmp = new Matrix4();
  const nextQ = new Quaternion(), nextV = new Vector3();
  const poses = [];
  for (const clip of doc.animations) {
    const channels = doc.nodes.map(() => ({}));
    const times = accessor(clip.samplers[0].input);
    for (const ch of clip.channels) {
      const s = clip.samplers[ch.sampler], keys = accessor(s.input);
      assert((s.interpolation ?? 'LINEAR') === 'LINEAR' && keys.length === times.length &&
        keys.every((t, i) => t === times[i]), 'Expected synchronous rig keys');
      channels[ch.target.node][ch.target.path] = accessor(s.output);
    }
    for (let half = 0; half <= (times.length - 1) * 2; half++) {
      const k = half >> 1;
      for (let i = 0; i < world.length; ++i) {
        const node = doc.nodes[i], { translation, rotation, scale } = channels[i];
        if (translation) tr.fromArray(translation, k * 3);
        else tr.fromArray(node.translation ?? [0, 0, 0]);
        if (rotation) q.fromArray(rotation, k * 4);
        else q.fromArray(node.rotation ?? [0, 0, 0, 1]);
        if (scale) sc.fromArray(scale, k * 3);
        else sc.fromArray(node.scale ?? [1, 1, 1]);
        if (half & 1) {
          if (translation) tr.lerp(nextV.fromArray(translation, k * 3 + 3), .5);
          if (rotation) q.slerp(nextQ.fromArray(rotation, k * 4 + 4), .5);
          if (scale) sc.lerp(nextV.fromArray(scale, k * 3 + 3), .5);
        }
        world[i].compose(tr, q, sc);
        if (parent[i] >= 0) world[i].premultiply(world[parent[i]]);
      }
      const pose = new Float64Array(skin.joints.length * 12);
      skin.joints.forEach((id, j) => {
        const m = tmp.multiplyMatrices(world[id], inverse[j]).elements;
        for (let k = 0; k < 12; k++) pose[j * 12 + k] = m[(k % 4) * 4 + Math.floor(k / 4)];
      });
      poses.push(pose);
    }
  }
  return poses;
}

/**
 * A silhouette alone cannot detect a folded wing membrane. For each new
 * triangle, compare the deformed normal with the bind normal transported by
 * the centroid's skinning matrix. Cache validated faces across retries.
 */
export function motionGuard(glb, attr, pos, source) {
  const poses = sampledSkin(glb);
  const count = pos.length / 3, joints = glb.accessor(attr.JOINTS_0), weights = glb.accessor(attr.WEIGHTS_0);
  const matrices = new Float64Array(count * 12), points = new Float64Array(pos.length);
  const tested = new Set();
  const key = (a, b, c) => (a * count + b) * count + c;
  for (let i = 0; i < source.length; i += 3) tested.add(key(source[i], source[i + 1], source[i + 2]));
  return (faces, locks) => {
    const ids = [], normals = [], vertices = new Set(), normal = [0, 0, 0];
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i], b = faces[i + 1], c = faces[i + 2];
      if (tested.has(key(a, b, c))) continue;
      faceNormal(pos, faces, i, normal);
      normals.push(...normal);
      ids.push(a, b, c);
      vertices.add(a);
      vertices.add(b);
      vertices.add(c);
    }
    const used = Uint32Array.from(vertices);
    const risk = new Uint8Array(ids.length / 3);
    for (const pose of poses) {
      for (const id of used) {
        const start = id * 12, v = id * 3;
        for (let k = 0; k < 12; k++) matrices[start + k] = 0;
        for (let k = id * 4; k < id * 4 + 4; k++) {
          const w = weights[k], m = joints[k] * 12;
          if (!w) continue;
          for (let j = 0; j < 12; ++j) matrices[start + j] += pose[m + j] * w;
        }
        for (let j = 0; j < 3; j++) {
          const k = start + j * 4;
          points[v + j] = matrices[k] * pos[v] + matrices[k + 1] * pos[v + 1] +
            matrices[k + 2] * pos[v + 2] + matrices[k + 3];
        }
      }
      for (let i = 0; i < ids.length; i += 3) {
        if (risk[i / 3]) continue;
        faceNormal(points, ids, i, normal);
        let dot = 0;
        for (let row = 0; row < 3; row++) {
          const a = ids[i] * 12 + row * 4, b = ids[i + 1] * 12 + row * 4, c = ids[i + 2] * 12 + row * 4;
          for (let k = 0; k < 3; k++)
            dot += normal[row] * normals[i + k] * (matrices[a + k] + matrices[b + k] + matrices[c + k]);
        }
        if (dot <= 0) risk[i / 3] = 1;
      }
    }
    let folds = 0;
    for (let i = 0; i < ids.length; i += 3) {
      if (!risk[i / 3]) tested.add(key(ids[i], ids[i + 1], ids[i + 2]));
      else {
        folds++;
        for (let k = i; k < i + 3; ++k) locks[ids[k]] ||= 1;
      }
    }
    return folds;
  };
}

function faceNormal(p, ix, i, n) {
  const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  n[0] = uy * vz - uz * vy;
  n[1] = uz * vx - ux * vz;
  n[2] = ux * vy - uy * vx;
  return n[0] ** 2 + n[1] ** 2 + n[2] ** 2;
}

/** Drop zero-area faces introduced by a collapse, without disturbing UV seams. */
export function pruneCollapsed(pos, ix) {
  let out = 0;
  const n = [0, 0, 0];
  for (let i = 0; i < ix.length; i += 3) {
    if (faceNormal(pos, ix, i, n) <= 1e-28) continue;
    ix[out++] = ix[i];
    ix[out++] = ix[i + 1];
    ix[out++] = ix[i + 2];
  }
  return ix.subarray(0, out);
}

/** Ensure position encoding cannot collapse a thin face or turn it inside out. */
export function preservesFaces(before, after, indices) {
  const a = [0, 0, 0], b = [0, 0, 0];
  for (let i = 0; i < indices.length; i += 3) {
    faceNormal(before, indices, i, a);
    if (faceNormal(after, indices, i, b) <= 1e-28 || a[0] * b[0] + a[1] * b[1] + a[2] * b[2] <= 0)
      return false;
  }
  return true;
}

export function contactLocks({ doc, accessor }, attr, positions) {
  const joints = accessor(attr.JOINTS_0), weights = accessor(attr.WEIGHTS_0);
  const foot = doc.skins[0].joints.map(i => /^(paw_|ankle_)/.test(doc.nodes[i].name));
  const minimum = new Float32Array(foot.length).fill(Infinity);
  const primary = new Uint16Array(positions.length / 3);
  const mask = new Uint8Array(primary.length);
  const { min, max } = bounds(positions);
  const margin = Math.max(.001, (max[1] - min[1]) * .001);
  for (let i = 0; i < primary.length; i++) {
    let k = i * 4;
    for (let j = k + 1; j < i * 4 + 4; j++) if (weights[j] > weights[k]) k = j;
    const joint = primary[i] = joints[k];
    if (foot[joint]) minimum[joint] = Math.min(minimum[joint], positions[i * 3 + 1]);
  }
  for (let i = 0; i < primary.length; i++) {
    const joint = primary[i];
    if (foot[joint] && positions[i * 3 + 1] <= minimum[joint] + margin) mask[i] = 1;
  }
  // The local rig exporters use translation-only bind nodes. Lock the saddle
  // vertex and its full triangle fan even on a very smooth mount's back.
  for (const [id, anchor] of doc.nodes.entries()) {
    if (!/^socket_(saddle$|wake$|mouth|wing_tip_|fin_tip_|tentacle_tip_)/.test(anchor.name)) continue;
    let socket = id;
    const center = [0, 0, 0], seen = new Set();
    while (socket >= 0) {
      assert(!seen.has(socket), 'Circular socket hierarchy');
      seen.add(socket);
      const node = doc.nodes[socket];
      for (let j = 0; j < 3; j++) center[j] += node.translation?.[j] ?? 0;
      socket = doc.nodes.findIndex(n => n.children?.includes(socket));
    }
    let nearest = Infinity;
    for (let i = 0; i < mask.length; i++) {
      const d = Math.hypot(positions[3 * i] - center[0], positions[3 * i + 1] - center[1],
        positions[3 * i + 2] - center[2]);
      if (d < .000001) mask[i] = 2;
      nearest = Math.min(nearest, d);
    }
    assert(nearest < .000001, anchor.name + ' is detached from the bind surface');
  }
  return mask;
}

// Project the bind pose into a common, aspect-preserving coordinate system.
// A binary coverage test is independent of face order and the material's alpha.
function projected(pos, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const coords = new Float32Array(pos.length / 3 * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    coords[j] = pos[i] * cos + pos[i + 2] * sin;
    coords[j + 1] = pos[i + 1];
  }
  return coords;
}

function mask(points, indices, min, scale) {
  const covered = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < points.length; ++i) points[i] = 1 + (points[i] - min[i & 1]) * scale;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 2, b = indices[i + 1] * 2, c = indices[i + 2] * 2;
    const ax = points[a], ay = points[a + 1];
    const bx = points[b], by = points[b + 1];
    const cx = points[c], cy = points[c + 1];
    const firstX = Math.ceil(Math.min(ax, bx, cx)), lastX = Math.floor(Math.max(ax, bx, cx));
    const firstY = Math.ceil(Math.min(ay, by, cy)), lastY = Math.floor(Math.max(ay, by, cy));
    const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
    const det = ux * vy - uy * vx;
    if (Math.abs(det) < 1e-12) continue;
    for (let y = firstY; y <= lastY; ++y) {
      for (let x = firstX; x <= lastX; ++x) {
        const u = ((x - ax) * vy - (y - ay) * vx) / det;
        const v = ((y - ay) * ux - (x - ax) * uy) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) covered[y * SIZE + x] = 1;
      }
    }
  }
  return covered;
}

export function silhouetteIoU(pos, faces, reduced) {
  const scores = [];
  for (let i = 0; i < 4; ++i) {
    const plane = projected(pos, i * Math.PI / 4);
    const { min, max } = bounds(plane, 2);
    const scale = (SIZE - 3) / Math.max(max[0] - min[0], max[1] - min[1]);
    const near = mask(plane.slice(), faces, min, scale), far = mask(plane, reduced, min, scale);
    let union = 0, overlap = 0;
    for (let j = 0; j < near.length; ++j) {
      overlap += near[j] & far[j];
      union += near[j] | far[j];
    }
    assert(union > 0, 'Empty projected silhouette');
    scores.push(Number((overlap / union).toFixed(7)));
  }
  return scores;
}
