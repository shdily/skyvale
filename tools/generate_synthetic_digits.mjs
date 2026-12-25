#!/usr/bin/env node
/**
 * Skyvale Synthetic Handwritten-Digit Generator (CC0-1.0 / MIT, Original)
 * -----------------------------------------------------------------------
 * Procedurally renders 1,500 training + 300 test balanced 28x28 grayscale
 * handwritten-style digits (0-9) using antialiased multi-stroke polylines
 * with deterministic per-sample shear, rotation, scale, jitter, and thickness.
 *
 * Outputs identical JSON datasets to:
 *   - web/public/datasets/mnist-lite.json
 *   - godot/data/mnist_lite.json
 * And updates the `mnist` parity checksums in godot/data/train_parity_vectors.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Canonical vector stroke templates in normalized [-1, 1] coordinates for digits 0-9.
const TEMPLATES = {
  0: [[[-0.52, -0.78], [0.0, -0.92], [0.52, -0.74], [0.68, 0.0], [0.50, 0.78], [0.0, 0.92], [-0.52, 0.74], [-0.66, 0.0], [-0.52, -0.78]]],
  1: [[[-0.25, -0.60], [0.08, -0.90], [0.08, 0.88]], [[-0.32, 0.88], [0.42, 0.88]]],
  2: [[[-0.55, -0.55], [-0.20, -0.88], [0.32, -0.86], [0.58, -0.48], [0.46, -0.05], [-0.55, 0.86], [0.62, 0.86]]],
  3: [[[-0.52, -0.72], [0.0, -0.90], [0.48, -0.66], [0.45, -0.22], [-0.08, -0.04], [0.52, 0.22], [0.50, 0.68], [0.0, 0.90], [-0.54, 0.72]]],
  4: [[[0.34, 0.90], [0.34, -0.88], [-0.58, 0.28], [0.64, 0.28]]],
  5: [[[0.52, -0.86], [-0.46, -0.86], [-0.52, -0.10], [0.12, -0.16], [0.56, 0.14], [0.50, 0.68], [0.0, 0.90], [-0.52, 0.72]]],
  6: [[[0.44, -0.82], [-0.10, -0.86], [-0.52, -0.28], [-0.56, 0.42], [-0.12, 0.90], [0.46, 0.76], [0.56, 0.24], [0.14, -0.06], [-0.46, 0.10]]],
  7: [[[-0.58, -0.84], [0.60, -0.84], [0.10, 0.02], [-0.18, 0.90]]],
  8: [[[0.0, -0.04], [-0.46, -0.34], [-0.44, -0.74], [0.0, -0.90], [0.44, -0.74], [0.46, -0.34], [0.0, -0.04], [-0.54, 0.30], [-0.50, 0.74], [0.0, 0.90], [0.50, 0.74], [0.54, 0.30], [0.0, -0.04]]],
  9: [[[0.48, -0.18], [0.0, 0.04], [-0.48, -0.18], [-0.50, -0.64], [-0.04, -0.90], [0.48, -0.68], [0.52, -0.12], [0.24, 0.56], [-0.22, 0.90]]],
};

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function renderDigit(digit, rng) {
  const angle = (rng() * 2 - 1) * 0.24;
  const shear = (rng() * 2 - 1) * 0.20;
  const scaleX = 7.4 + (rng() * 2 - 1) * 1.1;
  const scaleY = 8.4 + (rng() * 2 - 1) * 1.1;
  const shiftX = 13.5 + (rng() * 2 - 1) * 1.8;
  const shiftY = 13.5 + (rng() * 2 - 1) * 1.8;
  const radius = 1.25 + rng() * 0.55;
  const cos = Math.cos(angle), sin = Math.sin(angle);

  const strokes = TEMPLATES[digit].map((pts) =>
    pts.map(([x, y]) => {
      const jx = x + (rng() * 2 - 1) * 0.08;
      const jy = y + (rng() * 2 - 1) * 0.08;
      const sx = jx + shear * jy;
      const rx = sx * cos - jy * sin;
      const ry = sx * sin + jy * cos;
      return [shiftX + rx * scaleX, shiftY + ry * scaleY];
    }),
  );

  const out = new Uint8Array(784);
  for (let py = 0; py < 28; py++) {
    for (let px = 0; px < 28; px++) {
      let minD = 99;
      for (const s of strokes) {
        for (let k = 0; k < s.length - 1; k++) {
          const d = distToSeg(px + 0.5, py + 0.5, s[k][0], s[k][1], s[k + 1][0], s[k + 1][1]);
          if (d < minD) minD = d;
        }
      }
      const core = Math.max(0, Math.min(1, (radius + 0.85 - minD) / 1.45));
      const smooth = core * core * (3 - 2 * core);
      const grain = smooth > 0.05 ? (rng() * 2 - 1) * 14 : 0;
      out[py * 28 + px] = Math.max(0, Math.min(255, Math.round(smooth * 245 + grain)));
    }
  }
  return out;
}

function buildSplit(perClass, seed) {
  const rng = makeRng(seed);
  const items = [];
  for (let d = 0; d < 10; d++) {
    for (let k = 0; k < perClass; k++) {
      items.push({ label: d, pixels: renderDigit(d, rng) });
    }
  }
  // Deterministic Fisher-Yates shuffle
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  const count = items.length;
  const labels = items.map((x) => x.label);
  const pixels = new Uint8Array(count * 784);
  items.forEach((x, idx) => pixels.set(x.pixels, idx * 784));
  return { count, labels, pixels };
}

function pxChecksum(pixels) {
  let s = 0;
  for (let i = 0; i < pixels.length; i++) {
    s = (s + pixels[i] * ((i % 251) + 1)) % 4294967296;
  }
  return s;
}

function filterDigits(split, allowed) {
  const set = new Set(allowed);
  const labels = split.labels.filter((l) => set.has(l));
  const pixels = new Uint8Array(labels.length * 784);
  let target = 0;
  for (let i = 0; i < split.count; i++) {
    if (!set.has(split.labels[i])) continue;
    pixels.set(split.pixels.subarray(i * 784, (i + 1) * 784), target * 784);
    target++;
  }
  return { count: labels.length, labels, pixels };
}

function samplePerDigit(split, countPerDigit) {
  const seen = new Array(10).fill(0);
  const picked = [];
  for (let i = 0; i < split.count; i++) {
    const d = split.labels[i];
    if (seen[d] >= countPerDigit) continue;
    seen[d]++;
    picked.push(i);
  }
  const labels = picked.map((i) => split.labels[i]);
  const pixels = new Uint8Array(picked.length * 784);
  picked.forEach((src, dst) => pixels.set(split.pixels.subarray(src * 784, (src + 1) * 784), dst * 784));
  return { count: picked.length, labels, pixels };
}

function augmentDigits(source, angle, noise, target) {
  const pixels = source.pixels.slice();
  let seed = 42;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let image = 0; image < source.count; image += 1) {
    if (target && !target.includes(source.labels[image])) continue;
    if (random() >= 0.5) continue;
    const radians = (random() * 2 - 1) * angle * Math.PI / 180;
    const sin = Math.sin(radians);
    const cos = Math.cos(radians);
    const offset = image * 784;
    for (let y = 0; y < 28; y += 1) {
      for (let x = 0; x < 28; x += 1) {
        const sx = Math.round(13.5 + (x - 13.5) * cos - (y - 13.5) * sin);
        const sy = Math.round(13.5 + (x - 13.5) * sin + (y - 13.5) * cos);
        const value = sx < 0 || sx > 27 || sy < 0 || sy > 27 ? 0 : source.pixels[offset + sy * 28 + sx];
        pixels[offset + y * 28 + x] = Math.max(0, Math.min(255, value + (random() * 2 - 1) * noise));
      }
    }
  }
  return { ...source, pixels };
}

const train = buildSplit(150, 20261225);
const test = buildSplit(30, 20261226);

const payload = {
  size: 28,
  license: 'CC0-1.0 / MIT (procedurally synthesized by tools/generate_synthetic_digits.mjs)',
  train: { count: train.count, labels: train.labels, pixels: Buffer.from(train.pixels).toString('base64') },
  test: { count: test.count, labels: test.labels, pixels: Buffer.from(test.pixels).toString('base64') },
};

const jsonStr = JSON.stringify(payload);
for (const rel of ['web/public/datasets/mnist-lite.json', 'godot/data/mnist_lite.json']) {
  const out = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, jsonStr, 'utf8');
  console.log('Wrote synthetic digits dataset:', rel, (jsonStr.length / 1048576).toFixed(2), 'MB');
}

// Update godot/data/train_parity_vectors.json checksums to match the new synthetic digits
const pvPath = path.join(ROOT, 'godot/data/train_parity_vectors.json');
if (fs.existsSync(pvPath)) {
  const pv = JSON.parse(fs.readFileSync(pvPath, 'utf8'));
  const m = pv.mnist;
  const fa = filterDigits(train, [0, 1, 2, 3, 4]);
  const fb = filterDigits(test, [5, 6, 7, 8, 9]);
  const fall = filterDigits(train, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const augReal = augmentDigits(train, 18.0, 24.0);
  const augTest = augmentDigits(test, 18.0, 24.0);
  const s6 = samplePerDigit(train, 6);
  m.filteredA = { count: fa.count, labels: fa.labels, checksum: pxChecksum(fa.pixels) };
  m.filteredB = { count: fb.count, labels: fb.labels, checksum: pxChecksum(fb.pixels) };
  m.filteredAll = { count: fall.count, checksum: pxChecksum(fall.pixels) };
  m.augReal = { checksum: pxChecksum(augReal.pixels), first: Array.from(augReal.pixels.subarray(0, 200)) };
  m.augTest = { checksum: pxChecksum(augTest.pixels) };
  m.sampled6 = { count: s6.count, labels: s6.labels, checksum: pxChecksum(s6.pixels) };
  const transferTarget = augmentDigits(s6, 18.0, 24.0);
  const transferCheck = pxChecksum(transferTarget.pixels);
  if (Array.isArray(m.transfer)) {
    for (const t of m.transfer) t.trainChecksum = transferCheck;
  }
  fs.writeFileSync(pvPath, JSON.stringify(pv, null, 2) + '\n', 'utf8');
  console.log('Updated train_parity_vectors.json for synthetic digits dataset.');
}
