/** CPU audit called by hd_ktx.py. Uses the exact Three.js transcoder shipped by this checkout. */
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGlb, sha256, MESHOPT, WEBP } from './hd/glb_io.mjs';
import { assertHdManifest } from '../web/src/world/nodes/hdContract.ts';
import { assertHdGlb } from '../web/src/world/nodes/hdValidation.ts';

const checkout = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { MeshoptDecoder } = require('../web/node_modules/meshoptimizer');
await MeshoptDecoder.ready;
if (process.argv[2] === '--probe') {
  await probe(realpathSync(process.argv[3]));
  process.exitCode = 0;
} else await audit();

async function loadBasis(temp) {
  const lib = join(checkout, 'web/node_modules/three/examples/jsm/libs/basis/basis_transcoder');
  const cjs = join(temp, 'basis_transcoder.cjs');
  copyFileSync(lib + '.js', cjs);
  const basis = await require(cjs)({ wasmBinary: readFileSync(lib + '.wasm') });
  basis.initializeBasis();
  return basis;
}

async function probe(temp) {
  assert.equal(dirname(temp), join(checkout, '.cache/hd-ktx'));
  const basis = await loadBasis(temp);
  const glb = parseGlb(readFileSync(join(temp, 'source.glb')), MeshoptDecoder);
  const original = readFileSync(join(temp, 'source.rgb'));
  const file = new basis.KTX2File(new Uint8Array(readFileSync(join(temp, 'probe.ktx2'))));
  try {
    const size = file.getWidth(), rgba = new Uint8Array(size * size * 4);
    assert(file.isValid() && file.isETC1S() && file.startTranscoding());
    assert(file.transcodeImage(rgba, 0, 0, 0, 13, 0, -1, -1));
    const mask = uvMask(glb, size);
    const bad = [];
    const metrics = quality(original, rgba, mask, 'albedo', bad);
    writeFileSync(join(temp, 'probe.json'), JSON.stringify({ ...metrics, bad }));
  } finally {
    file.close();
    file.delete();
  }
}

// Rasterize texel centres in UV space without rendering the scene.
function uvMask(glb, size) {
  const prim = glb.doc.meshes[0].primitives[0];
  const uv = glb.accessor(prim.attributes.TEXCOORD_0), faces = glb.accessor(prim.indices);
  const mask = new Uint8Array(size * size);
  const x = new Float64Array(3), y = new Float64Array(3);
  for (let t = 0; t < faces.length; t += 3) {
    for (let j = 0; j < 3; j++) {
      x[j] = uv[2 * faces[t + j]] * size - .5;
      y[j] = uv[2 * faces[t + j] + 1] * size - .5;
    }
    const lo = Math.max(0, Math.ceil(Math.min(y[0], y[1], y[2])));
    const hi = Math.min(size - 1, Math.floor(Math.max(y[0], y[1], y[2])));
    for (let row = lo; row <= hi; row++) {
      let left = size, right = -1;
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3;
        if ((y[j] > row) === (y[k] > row)) continue;
        const col = x[j] + (row - y[j]) * (x[k] - x[j]) / (y[k] - y[j]);
        left = Math.min(left, col);
        right = Math.max(right, col);
      }
      const a = Math.max(0, Math.ceil(left)), b = Math.min(size - 1, Math.floor(right));
      if (a <= b) mask.fill(1, row * size + a, row * size + b + 1);
    }
  }
  return mask;
}

function round(x) { return Number(x.toFixed(5)); }
// Non-overlapping 8x8 luminance windows. Ignore empty atlas padding and very
// thin slivers, where one or two covered samples would dominate a window.
function lumaSsim(src, pixels, mask, size) {
  const c1 = (.01 * 255) ** 2, c2 = (.03 * 255) ** 2;
  let sum = 0, windows = 0;
  for (let y = 0; y < size; y += 8) for (let x = 0; x < size; x += 8) {
    let n = 0, a = 0, b = 0, aa = 0, ab = 0, bb = 0;
    for (let j = 0; j < 8; j++) for (let i = (y+j)*size+x, end = i+8; i < end; i++) {
      if (!mask[i]) continue;
      const u = .2126*src[i*3] + .7152*src[i*3+1] + .0722*src[i*3+2];
      const v = .2126*pixels[i*4] + .7152*pixels[i*4+1] + .0722*pixels[i*4+2];
      n++; a += u; b += v; aa += u*u; ab += u*v; bb += v*v;
    }
    if (n < 8) continue;
    a /= n;
    b /= n;
    const contrast = (2*(ab/n - a*b) + c2) / (aa/n - a*a + bb/n - b*b + c2);
    sum += (2*a*b + c1) / (a*a + b*b + c1) * contrast;
    windows++;
  }
  assert(windows > 0);
  return round(sum / windows);
}

// Count events within four texels of a UV boundary independently from
// interior loss. Connected components distinguish single pixels from patches.
function darkStats(dark, mask) {
  const size = Math.sqrt(mask.length);
  const remaining = new Set(dark);
  let nearRim = 0, worstPatch = 0;
  for (const idx of dark) {
    const x = idx % size, y = Math.floor(idx / size);
    let edge = false;
    for (let j = -4; j <= 4 && !edge; j++) for (let i = -4; i <= 4; i++) {
      if (i*i + j*j > 16) continue;
      if (x+i < 0 || x+i >= size || y+j < 0 || y+j >= size || !mask[idx+j*size+i]) {
        edge = true;
        break;
      }
    }
    if (edge) nearRim++;
    if (!remaining.delete(idx)) continue;
    const connected = [idx];
    for (const at of connected) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = at % size + i, p = at + j * size + i;
      if (xx >= 0 && xx < size && remaining.delete(p)) connected.push(p);
    }
    worstPatch = Math.max(worstPatch, connected.length);
  }
  return { droppedToBlack: dark.length, droppedNearRim: nearRim, worstPatch };
}

function quality(src, pixels, mask, role, dark = []) {
  const normal = role === 'normal';
  assert.equal(src.length, mask.length * 3);
  const histogram = new Uint32Array(1801);
  let n = 0, sse = 0, angular = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const r = src[i*3], g = src[i*3+1], b = src[i*3+2];
    const x = pixels[i*4], y = pixels[i*4+1], z = pixels[i*4+2];
    sse += (x-r)**2 + (y-g)**2 + (z-b)**2;
    if (normal) {
      const u = r - 127.5, v = g - 127.5, w = b - 127.5;
      const a = x - 127.5, c = y - 127.5, d = z - 127.5;
      const dot = (u*a + v*c + w*d) / Math.sqrt((u*u + v*v + w*w) * (a*a + c*c + d*d));
      const degrees = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
      histogram[Math.ceil(degrees*10)]++;
      angular += degrees;
    } else if (role === 'albedo' && Math.max(r,g,b) > 30 && Math.max(x,y,z) < 4) dark.push(i);
    n++;
  }
  assert(n > 0);
  const result = { texels: n, psnrDb: round(10 * Math.log10(255**2 * 3 * n / Math.max(1, sse))) };
  if (normal) {
    let i = 0, sum = 0;
    while ((sum += histogram[i]) < n * .95) i++;
    result.meanAngleDeg = round(angular/n);
    result.p95AngleDeg = i / 10;
  } else if (role === 'albedo') {
    Object.assign(result, darkStats(dark, mask));
    result.lumaSsim8 = lumaSsim(src, pixels, mask, Math.sqrt(mask.length));
  }
  return result;
}

async function audit() {
  const [root, run, temp] = process.argv.slice(2).map(p => realpathSync(p));
  assert.equal(dirname(run), join(checkout, '.cache/hd-ktx'));
  assert.equal(dirname(temp), run);
  const pack = join(run, 'candidate'), privateRoot = join(root, 'web/private-assets');
  const webp = join(privateRoot, 'hd-pack');
  assert.equal(realpathSync(pack), pack);
  const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const kt = 'KHR_texture_basisu', tiers = ['lod0', 'lod1'];
  const old = json(join(webp, 'pack-manifest.json')), manifest = json(join(pack, 'pack-manifest.json'));
  assertHdManifest(old);
  assertHdManifest(manifest);
  const source = json(join(privateRoot, 'work/mapping.json'));
  const original = new Map(old.models.map(m => [m.entityId, m]));
  const full = manifest.models.length === original.size;
  const models = manifest.models.length;
  const ids = m => m.models.map(x => x.entityId);
  assert.deepEqual(ids(old), ids(source));
  assert.deepEqual(json(join(webp, 'required-entities.json')), { version: 1, entityIds: ids(old) });
  assert.deepEqual(json(join(pack, 'required-entities.json')), { version: 1, entityIds: ids(manifest) });
  if (full) assert.deepEqual(ids(manifest), ids(old));
  const sourceBytes = source.models.reduce((n, m) => n + m.bytes, 0);
  assert.equal(sourceBytes, source.totalBytes);
  const budget = Math.floor(sourceBytes * .15);
  const files = ['pack-manifest.json', 'required-entities.json', ...manifest.models.flatMap(m => tiers.map(t => m[t].url))];
  const actual = readdirSync(pack, { recursive: true, withFileTypes: true }).filter(e => !e.isDirectory());
  assert(actual.every(e => e.isFile()));
  assert.deepEqual(actual.map(e => join(e.parentPath, e.name)).sort(), files.map(name => join(pack, name)).sort());
  const bytes = files.reduce((n, f) => n + readFileSync(join(pack, f)).length, 0);
  const originalItems = ids(manifest).map(id => original.get(id));
  const jsonSize = value => Buffer.byteLength(JSON.stringify(value) + '\n');
  const webpBytes = full ? files.reduce((n, f) => n + readFileSync(join(webp, f)).length, 0)
    : originalItems.reduce((n, m) => n + m.lod0.bytes + m.lod1.bytes, 0)
      + jsonSize({ version: 1, models: originalItems }) + jsonSize({ version: 1, entityIds: ids(manifest) });
  const basis = await loadBasis(temp);

  function asset(dir, entry) {
    const path = resolve(dir, entry.url);
    assert.equal(dirname(path), join(dir, 'models'));
    assert.equal(realpathSync(path), path);
    const data = readFileSync(path);
    assert.equal(data.length, entry.bytes);
    assert.equal(sha256(data), entry.sha256);
    return data;
  }

  // Ignore only the new physical offsets and texture extension. All logical offsets,
  // material assignments, animations, skinning, sockets and mesh bytes must match.
  function compare(a, b) {
    const restored = structuredClone(b.doc);
    assert.equal(restored.images.length, 3);
    assert.equal(restored.textures.length, 3);
    for (const key of ['extensionsRequired', 'extensionsUsed']) {
      assert(restored[key].includes(kt) && !restored[key].includes(WEBP));
      restored[key][restored[key].indexOf(kt)] = WEBP;
    }
    for (const tex of restored.textures) {
      const e = tex.extensions;
      assert.deepEqual(Object.keys(e), [kt]);
      e[WEBP] = e[kt];
      delete e[kt];
    }
    const images = new Set(restored.images.map(im => im.bufferView));
    assert.equal(images.size, 3);
    for (const img of restored.images) {
      assert.equal(img.mimeType, 'image/ktx2');
      img.mimeType = 'image/webp';
    }
    const physical = v => v.extensions?.[MESHOPT] ?? v;
    restored.buffers[0].byteLength = a.doc.buffers[0].byteLength;
    for (const [i, view] of restored.bufferViews.entries()) {
      const dest = physical(view), src = physical(a.doc.bufferViews[i]);
      dest.byteOffset = src.byteOffset;
      if (images.has(i)) dest.byteLength = src.byteLength;
      else assert(a.view(i).equals(b.view(i)), 'Non-texture content changed');
    }
    assert.deepEqual(restored, a.doc);
  }

  const formats = { ETC1: 0, BC1: 2, BC7: 7, RGBA8: 13 };
  const empty = () => Object.fromEntries(Object.keys(formats).map(key => [key, 0]));
  const gpu = empty();
  const byTier = Object.fromEntries(tiers.map(key => [key, { vertexIndexBytes: 0, mipBytes: empty() }]));
  let mipCount = 0;
  const transcodeMs = empty();
  function transcode(data, size, role, tier) {
    assert.equal(data.readUInt32LE(12), 0); // VK_FORMAT_UNDEFINED
    assert.equal(data.readUInt32LE(44), 1); // BasisLZ
    const dfd = data.readUInt32LE(48);
    assert.equal(data[dfd + 12], 163); // ETC1S
    assert.equal(data[dfd + 13], 1); // BT.709
    assert.equal(data[dfd + 14], role === 'albedo' ? 2 : 1);
    const file = new basis.KTX2File(new Uint8Array(data));
    try {
      assert(file.isValid() && file.isETC1S() && !file.getHasAlpha());
      assert.equal(file.getWidth(), size);
      assert.equal(file.getHeight(), size);
      assert.equal(file.getLevels(), 1 + Math.log2(size));
      assert.equal(file.getFaces(), 1);
      assert(file.startTranscoding());
      let top;
      for (let l = 0; l < file.getLevels(); ++l) {
        const dim = size >> l;
        for (const [fmt, id] of Object.entries(formats)) {
          const started = performance.now();
          const bytes = file.getImageTranscodedSizeInBytes(l, 0, 0, id);
          const expected = fmt === 'RGBA8' ? dim ** 2 * 4 : Math.ceil(dim / 4) ** 2 * (fmt === 'BC7' ? 16 : 8);
          assert.equal(bytes, expected);
          const output = new Uint8Array(bytes);
          assert(file.transcodeImage(output, l, 0, 0, id, 0, -1, -1));
          transcodeMs[fmt] += performance.now() - started;
          gpu[fmt] += bytes;
          byTier[tier].mipBytes[fmt] += bytes;
          if (l === 0 && fmt === 'RGBA8') top = output;
        }
        mipCount++;
      }
      return top;
    } finally {
      file.close();
      file.delete();
    }
  }

  const rows = [];
  for (const [i, candidate] of manifest.models.entries()) {
    const baseline = original.get(candidate.entityId);
    assert.deepEqual({ ...candidate, lod0: baseline.lod0, lod1: baseline.lod1 }, baseline);
    for (const tier of tiers) {
      assert.equal(candidate[tier].url, baseline[tier].url);
      const before = parseGlb(asset(webp, baseline[tier]), MeshoptDecoder);
      const buffer = asset(pack, candidate[tier]);
      await assertHdGlb(buffer, candidate, true);
      const after = parseGlb(buffer, MeshoptDecoder);
      compare(before, after);
      // Count decoded GPU bufferViews once. Excludes skeletal palettes, animation
      // state, renderer overhead, and unrelated scene resources.
      byTier[tier].vertexIndexBytes += after.doc.bufferViews.reduce((total, v) =>
        total + ([34962, 34963].includes(v.target) ? v.byteLength : 0), 0);
      const size = tier === 'lod0' ? 1024 : 512;
      const mask = uvMask(after, size);
      for (const img of after.doc.images) {
        const role = img.name;
        assert(['albedo','orm','normal'].includes(role));
        const data = after.view(img.bufferView);
        const src = readFileSync(join(temp, i + '-' + tier + '-' + role + '.rgb'));
        const values = quality(src, transcode(data, size, role, tier), mask, role);
        rows.push({ model: i, tier, role, webp: before.view(img.bufferView).length, ktx: data.length, ...values });
      }
    }
  }
  const total = (key, group = rows) => group.reduce((n, row) => n + row[key], 0);
  const qualityReport = {};
  for (const role of ['albedo', 'orm', 'normal']) {
    const group = rows.filter(row => row.role === role);
    const report = { webpBytes: total('webp', group), ktxBytes: total('ktx', group),
      minPSNR: Math.min(...group.map(r => r.psnrDb)), meanPSNR: round(total('psnrDb', group)/group.length) };
    if (role === 'normal') report.worstP95Degrees = Math.max(...group.map(row => row.p95AngleDeg));
    if (role === 'albedo') {
      report.droppedToBlack = total('droppedToBlack', group);
      report.coveredTexels = total('texels', group);
      report.droppedNearRim = total('droppedNearRim', group);
      report.worstBlackPatchTexels = Math.max(...group.map(r => r.worstPatch));
      report.minLumaSsim8 = Math.min(...group.map(r => r.lumaSsim8));
      report.meanLumaSsim8 = round(total('lumaSsim8', group) / group.length);
    }
    report.tierMinPSNR = Object.fromEntries(tiers.map(tier => [tier,
      Math.min(...group.filter(r => r.tier === tier).map(r => r.psnrDb))]));
    qualityReport[role] = report;
  }
  const geometry = byTier.lod0.vertexIndexBytes + byTier.lod1.vertexIndexBytes;
  const settings = json(join(run, 'settings.json'));
  if (settings.refined) {
    assert(full);
    assert.equal(qualityReport.albedo.droppedToBlack, 0, 'Refined albedo still contains near-black drops');
    qualityReport.albedo.refinedMaps = settings.shadowCorrections.length;
    qualityReport.albedo.compensatedTexels = total('texels', settings.shadowCorrections);
  }
  assert.equal(rows.length, models * 6);
  assert.equal(mipCount, models * 3 * (11 + 10));
  assert(geometry > 0 && rows.every(row => row.texels > 0 && Number.isFinite(row.psnrDb)));
  assert(gpu.ETC1 === gpu.BC1 && gpu.ETC1 * 2 === gpu.BC7 && gpu.BC7 < gpu.RGBA8);
  const savings = fixed => Object.fromEntries(Object.entries(gpu).map(([k, v]) =>
    [k, round(100 * (1 - (v + fixed) / (gpu.RGBA8 + fixed)))]));
  const transcodeCpuWallMs = Object.fromEntries(Object.entries(transcodeMs).map(([k,v]) => [k, Math.round(v)]));
  const summary = { models, full, glbs: models * 2, images: rows.length, mipCount, files: files.length, bytes,
    webpBytes, sourceBytes: full ? sourceBytes : null, budgetMet: full ? bytes <= budget : null,
    budgetBytes: full ? budget : null, savingPercent: full ? round((1 - bytes/sourceBytes) * 100) : null,
    gpuMipBytes: gpu, gpuSavingsPercent: savings(0), byTier, vertexIndexBytes: geometry,
    gpuTextureAndBufferSavingsPercent: savings(geometry), transcodeCpuWallMs,
    qualityAgainstWebP: qualityReport };
  writeFileSync(join(run, 'audit.json'), JSON.stringify({ summary, rows }, null, 2) + '\n');
  console.log(JSON.stringify(summary));
  if (full) assert(bytes <= budget, 'KTX2 candidate exceeds the combined dual-LOD byte budget');
}
