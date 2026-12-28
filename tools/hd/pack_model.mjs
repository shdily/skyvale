/** Preserve bind space and all animation channels while compacting the two HD tiers. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bounds, MESHOPT, WEBP, parseGlb, sha256, widths, writer } from './glb_io.mjs';
import { contactLocks, motionGuard, preservesFaces, pruneCollapsed, silhouetteIoU } from './audit_lod.mjs';

const VERTEX = 34962, ELEMENT = 34963;
const SURFACE = ['albedo', 'orm', 'normal'];

export function getRigNames({ doc }) {
  assert.equal(doc.skins?.length, 1, 'Expected one skin');
  assert.equal(doc.meshes.length, 1, 'Expected one mesh');
  assert.equal(doc.meshes[0].primitives.length, 1, 'Expected one primitive');
  assert(doc.nodes.some(n => n.mesh === 0 && n.skin === 0), 'Unbound skin');
  const bones = doc.skins[0].joints.map(i => doc.nodes[i].name).filter(name => !name?.startsWith('socket_'));
  const sockets = doc.nodes.map(n => n.name).filter(name => name?.startsWith('socket_'));
  const clips = doc.animations?.map(a => a.name);
  assert(clips?.length, 'No animations');
  return { bones, sockets, clips };
}

function simplifyLod(indices, positions, simplifier, locks) {
  // Preserve both extremities exactly. Lock the contour left by the removed triangles
  // while simplifying the middle, then restore the full-resolution caps unchanged.
  const { min, max } = bounds(positions);
  const margin = Math.max(.001, .001 * (max[1] - min[1]));
  const keep = [], middle = [];
  for (let i = 0; i < indices.length; i += 3) {
    const face = indices.subarray(i, i + 3);
    const protect = face.some(j => {
      const y = positions[j * 3 + 1];
      return locks[j] || y <= min[1] + margin || y >= max[1] - margin;
    });
    (protect ? keep : middle).push(...face);
  }
  const target = Math.max(3, Math.floor(indices.length * .34 / 3) * 3 - keep.length);
  // Give the simplifier only the active vertices, then map back to the source
  // indices shared with the locked caps and the animation attributes.
  const local = new Int32Array(positions.length / 3).fill(-1), source = [];
  const editable = Uint32Array.from(middle, index => {
    if (local[index] < 0) local[index] = source.push(index) - 1;
    return local[index];
  });
  const active = new Float32Array(source.length * 3);
  source.forEach((index, i) => active.set(positions.subarray(index * 3, index * 3 + 3), i * 3));
  for (const tolerance of [.006, .003, .0015, .00075]) {
    const [reduced, error] = simplifier.simplify(editable, active, 3,
      Math.min(target, middle.length), tolerance, ['LockBorder']);
    const result = new Uint32Array(keep.length + reduced.length);
    result.set(keep);
    for (let i = 0; i < reduced.length; ++i) result[keep.length + i] = source[reduced[i]];
    assert(result.length < indices.length, 'LOD1 did not simplify');
    const valid = pruneCollapsed(positions, result);
    const iou = silhouetteIoU(positions, indices, valid);
    if (Math.min(...iou) >= .985) return [valid, error, iou, (result.length - valid.length) / 3];
  }
  throw new Error('LOD1 changed the projected silhouette excessively');
}

function groupSeams(order, remap, positions, count) {
  // UV islands split vertices. Keep every UV and normal, but store copies of
  // one position next to each other so skinning and position deltas compress.
  // Preserve the triangle order produced by the vertex cache optimizer.
  const inverse = new Uint32Array(count);
  for (let i = 0; i < remap.length; ++i) if (remap[i] < count) inverse[remap[i]] = i;
  const groups = new Map();
  for (const i of inverse) {
    const key = positions.subarray(i * 3, i * 3 + 3).join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  const rewrite = new Uint32Array(count);
  let index = 0;
  for (const group of groups.values()) {
    for (const i of group) {
      rewrite[remap[i]] = index;
      remap[i] = index++;
    }
  }
  for (let i = 0; i < order.length; ++i) order[i] = rewrite[order[i]];
}

// EXT_meshopt_compression EXPONENTIAL words contain a signed 24-bit mantissa
// and signed 8-bit exponent. Use a shared metre grid across the entire mesh,
// reserving native per-coordinate precision for attachment and seam points.
function positionWords(positions, bits) {
  const words = new Int32Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    const x = positions[i];
    let power = Math.max(bits === 24 ? -110 : -bits, Math.floor(Math.log2(Math.abs(x) || 1)) - 22);
    let mantissa = Math.round(x * 2 ** -power);
    if (mantissa >= 8388608) {
      mantissa >>= 1;
      power++;
    }
    words[i] = (power << 24) | (mantissa & 0xffffff);
  }
  return words;
}

function encodePositions(positions, order, anchors, minBits = 16) {
  // A fixed number of bits would penalize small models. Measure true decoded
  // errors in metres and reject any loss of a nondegenerate triangle.
  for (let bits = minBits; bits <= 24; bits++) {
    const words = positionWords(positions, bits);
    const encoded = new Uint8Array(words.buffer);
    const unpack = word => ((word << 8) >> 8) * 2 ** (word >> 24);
    const values = Float32Array.from(words, unpack);
    if (!values.every((v, i) => Math.abs(v - positions[i]) < .00001)) continue;
    // Keep true seams coincident but never merge nearby parts with unrelated
    // skin weights. Upgrade only these vertices and rigid attachment points.
    const precise = new Set(anchors), occupied = new Map();
    for (let j = 0; j < positions.length; j += 3) {
      const key = values.subarray(j, j + 3).join(',');
      const k = occupied.get(key);
      if (k !== undefined && (positions[k] !== positions[j] || positions[k + 1] !== positions[j + 1] ||
          positions[k + 2] !== positions[j + 2])) {
        precise.add(j);
        precise.add(k);
      }
      occupied.set(key, j);
    }
    if (precise.size) {
      const high = positionWords(positions, 24);
      const same = (j, k) => positions[j] === positions[k] && positions[j + 1] === positions[k + 1] &&
        positions[j + 2] === positions[k + 2];
      for (const j of precise) {
        let start = j, end = j;
        while (start >= 3 && same(j, start - 3)) start -= 3;
        while (end + 3 < positions.length && same(j, end + 3)) end += 3;
        for (let k = start; k < end + 3; ++k) values[k] = unpack(words[k] = high[k]);
      }
    }
    if (anchors.some(j => Math.hypot(values[j] - positions[j], values[j + 1] - positions[j + 1],
      values[j + 2] - positions[j + 2]) >= .000001)) break;
    if (preservesFaces(positions, values, order)) return { values, bits, encoded, filter: 'EXPONENTIAL' };
  }
  return { values: positions, bits: 32 };
}

function packWeights(weights) {
  const output = new Uint16Array(weights.length);
  for (let i = 0; i < weights.length; i += 4) {
    let total = 0, largest = i;
    for (let j = i; j < i + 4; ++j) {
      assert(weights[j] >= 0 && weights[j] <= 1.00001, 'Invalid skin weights');
      if (weights[j] > weights[largest]) largest = j;
      total += weights[j];
    }
    assert(Math.abs(total - 1) < .001, 'Non-normalized skin weights');
    let residue = 65535;
    for (let j = i; j < i + 4; j++) {
      output[j] = Math.round(weights[j] * 65535 / total);
      residue -= output[j];
    }
    output[largest] += residue;
  }
  return output;
}

function geometry(glb, out, encoder, simplifier, far) {
  const { doc, accessor } = glb;
  const primitive = doc.meshes[0].primitives[0];
  const attr = primitive.attributes;
  const pos = accessor(attr.POSITION);
  const originalCount = pos.length / 3;
  assert.equal(primitive.mode ?? 4, 4);
  assert(pos instanceof Float32Array);
  assert(!('JOINTS_1' in attr), 'Export up to four weights per vertex');
  const indices = Uint32Array.from(accessor(primitive.indices));
  assert(indices.length % 3 === 0 && indices.every(i => i < originalCount));
  const locks = contactLocks(glb, attr, pos);
  const contactCount = locks.reduce((n, v) => n + Number(v > 0), 0);
  const guard = far && doc.nodes.some(n => /^socket_(wake$|wing_tip_)/.test(n.name))
    ? motionGuard(glb, attr, pos, indices) : null;
  let simplification = far ? simplifyLod(indices, pos, simplifier, locks) : [indices, 0];
  let retries = 0;
  while (guard && guard(simplification[0], locks)) {
    assert(++retries < 24, 'Unable to preserve pose orientation in LOD1');
    simplification = simplifyLod(indices, pos, simplifier, locks);
  }
  const [order, error, silhouette, pruned = 0] = simplification;
  const [remap, count] = encoder.reorderMesh(order, true, true);
  assert(locks.every((v, j) => !v || remap[j] < count), 'LOD removed a foot or saddle contact');
  groupSeams(order, remap, pos, count);
  function mapped(id, width) {
    const data = accessor(id);
    assert.equal(data.length, originalCount * width);
    const packed = new data.constructor(count * width);
    for (let j = 0; j < remap.length; ++j) {
      if (remap[j] >= count) continue;
      for (let k = 0; k < width; ++k) packed[remap[j] * width + k] = data[j * width + k];
    }
    return packed;
  }
  const normal = mapped(attr.NORMAL, 3), normal4 = new Float32Array(count * 4);
  const uv = mapped(attr.TEXCOORD_0, 2);
  const joints = mapped(attr.JOINTS_0, 4);
  const positions = mapped(attr.POSITION, 3);
  const weights = packWeights(mapped(attr.WEIGHTS_0, 4));
  assert(uv.every(v => v >= -.00001 && v <= 1.00001), 'UV outside painted atlas');
  assert(joints.every(v => v >= 0 && v < doc.skins[0].joints.length), 'Invalid skin joint');
  for (let i = 0; i < count; ++i) {
    const k = i * 3;
    assert(Math.abs(Math.hypot(normal[k], normal[k + 1], normal[k + 2]) - 1) < .02, 'Non-unit normal');
    normal4.set(normal.subarray(k, k + 3), i * 4);
  }
  const oct = encoder.encodeFilterOct(normal4, count, 4, 8);
  // Keep float metre coordinates. A shared exponent per vertex substantially
  // improves delta coding without scaling the mesh or its inverse bind matrices.
  const anchors = [];
  for (let i = 0; i < locks.length; i++) if (locks[i] === 2) anchors.push(remap[i] * 3);
  let precision = encodePositions(positions, order, anchors);
  if (doc.nodes.some(n => /^socket_(wake$|wing_tip_)/.test(n.name))) {
    // A thin triangle can retain its rest normal yet fold during a wing beat
    // after rounding. Retest the exact encoded samples in final vertex order.
    const normalized = Float32Array.from(weights, w => w / 65535);
    const remapped = { doc, accessor: i => i === attr.JOINTS_0 ? joints :
      i === attr.WEIGHTS_0 ? normalized : accessor(i) };
    while (motionGuard(remapped, attr, precision.values, [])(order, new Uint8Array(count))) {
      assert(precision.bits < 32, 'Unrecoverable folded triangle in animated surface');
      precision = encodePositions(positions, order, anchors, precision.bits + 2);
    }
  }
  const { values, bits, encoded, filter } = precision;
  const vertex = { target: VERTEX };
  const attributes = {
    POSITION: out.add(values, 'VEC3', { ...vertex, range: true, filter, encoded }),
    NORMAL: out.add(new Int8Array(oct.buffer, oct.byteOffset, oct.byteLength), 'VEC3',
      { ...vertex, normalized: true, size: 4, filter: 'OCTAHEDRAL' }),
    TEXCOORD_0: out.add(Uint16Array.from(uv, n => Math.min(65535, Math.max(0, Math.round(n * 65535)))),
      'VEC2', { ...vertex, normalized: true }),
    JOINTS_0: out.add(doc.skins[0].joints.length <= 256 ? Uint8Array.from(joints) : Uint16Array.from(joints), 'VEC4', vertex),
    WEIGHTS_0: out.add(weights, 'VEC4', { ...vertex, normalized: true }),
  };
  if ('TANGENT' in attr) attributes.TANGENT = out.add(mapped(attr.TANGENT, 4), 'VEC4', vertex);
  const targets = primitive.targets?.map(target => Object.fromEntries(Object.entries(target).map(([name, index]) => {
    assert(['POSITION', 'NORMAL', 'TANGENT'].includes(name));
    return [name, out.add(mapped(index, 3), 'VEC3', { ...vertex, range: name === 'POSITION' })];
  })));
  const packedIndices = count < 65536 ? Uint16Array.from(order) : order;
  const result = { attributes, material: 0, targets, indices: out.add(packedIndices, 'SCALAR', { target: ELEMENT }) };
  return { result, counts: { vertices: count, triangles: order.length / 3, lodError: error, silhouetteIoU: silhouette,
      positionBits: bits, lockedContacts: contactCount, motionLocks: locks.reduce((sum, n) => sum + Number(n > 0), 0)
        - contactCount, pruned, retries },
    original: { positions, decoded: values, uv, joints, normal, weights, order } };
}

function animations({ doc, accessor }, out) {
  const morphCount = doc.meshes[0].primitives[0].targets?.length ?? 0;
  return doc.animations.map(({ name, channels, samplers }) => {
    const used = new Set();
    const compressed = [];
    const tracks = channels.map(({ target, sampler }) => {
      const { path, node } = target;
      const key = node + ':' + path;
      const type = { rotation: 'VEC4', translation: 'VEC3', scale: 'VEC3', weights: 'SCALAR' }[path];
      assert(doc.nodes[node] && type && !used.has(key), 'Bad or duplicate track in ' + name);
      used.add(key);
      const { input, output, interpolation = 'LINEAR' } = samplers[sampler];
      const time = accessor(input), values = accessor(output);
      assert(['LINEAR', 'STEP', 'CUBICSPLINE'].includes(interpolation));
      assert(time[0] >= 0 && time.every((t, i) => i === 0 || t > time[i - 1]), 'Invalid clip times');
      const cubic = interpolation === 'CUBICSPLINE';
      const stride = widths[type] * (path === 'weights' ? morphCount : 1);
      assert(stride > 0 && values.length === time.length * stride * (cubic ? 3 : 1), 'Invalid clip length');
      if (path === 'rotation') {
        for (let i = cubic ? 4 : 0; i < values.length; i += cubic ? 12 : 4)
          assert(Math.abs(Math.hypot(...values.subarray(i, i + 4)) - 1) < .001, 'Invalid quaternion');
      }
      if (path === 'scale') {
        for (let i = cubic ? 3 : 0; i < values.length; i += cubic ? 9 : 3)
          assert(values.subarray(i, i + 3).every(n => Math.abs(n) > 1e-6), 'Collapsed animation scale');
      }
      const inputId = out.add(Float32Array.from(time), 'SCALAR', { curve: true, range: true });
      const outputId = out.add(Float32Array.from(values), type, { curve: true });
      const track = { input: inputId, output: outputId };
      if (interpolation !== 'LINEAR') track.interpolation = interpolation;
      return { sampler: compressed.push(track) - 1, target: { node, path } };
    });
    assert(tracks.length, 'Empty clip ' + name);
    return { name, channels: tracks, samplers: compressed };
  });
}

function textures(doc, out, directory, tier) {
  assert(!tier.blank && tier.meanSaturation >= .055 && tier.valueStd >= .045, 'Blank texture');
  doc.images = SURFACE.map(name => {
    const data = readFileSync(join(directory, name + '.' + tier.size + '.webp'));
    const expected = tier.files[name];
    assert.equal(sha256(data), expected.sha256, 'Stale or corrupt texture ' + name);
    return { name, bufferView: out.raw(data), mimeType: 'image/webp' };
  });
  doc.textures = doc.images.map((_, source) => ({ sampler: 0, extensions: { [WEBP]: { source } } }));
  doc.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }];
  doc.materials = [{
    name: 'painted', doubleSided: true, normalTexture: { index: 2, scale: .55 },
    occlusionTexture: { index: 1, strength: .68 },
    pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 },
      roughnessFactor: 1, metallicFactor: .55 },
  }];
}

function auditMesh(glb, reference, heightM) {
  const { doc, accessor } = glb;
  const primitive = doc.meshes[0].primitives[0], attr = primitive.attributes;
  const pos = accessor(attr.POSITION), normal = accessor(attr.NORMAL);
  const uv = accessor(attr.TEXCOORD_0), joints = accessor(attr.JOINTS_0), weights = accessor(attr.WEIGHTS_0);
  const { min, max } = bounds(pos);
  assert(Math.abs(min[1]) < .001 && Math.abs(max[1] - min[1] - heightM) < .001, 'Contact/height mismatch');
  assert.equal(pos.length, reference.positions.length);
  assert(pos.every((v, i) => v === reference.decoded[i]), 'Decoder changed the validated motion surface');
  let maxPositionErrorM = 0, maxDistanceM = 0;
  for (let i = 0; i < pos.length; ++i)
    maxPositionErrorM = Math.max(maxPositionErrorM, Math.abs(pos[i] - reference.positions[i]));
  assert(maxPositionErrorM < .00001, 'Coordinate changed by more than 10 micrometres');
  assert(preservesFaces(reference.positions, pos, reference.order), 'Collapsed or reversed face in compressed output');
  assert.deepEqual(doc.accessors[attr.POSITION].min, min);
  assert.deepEqual(doc.accessors[attr.POSITION].max, max);
  assert(joints.every((v, i) => v === reference.joints[i]), 'Joint changed in codec');
  assert(weights.every((v, i) => Math.round(v * 65535) === reference.weights[i]), 'Weight changed in codec');
  const ix = accessor(primitive.indices);
  assert.equal(ix.length, reference.order.length);
  for (let i = 0; i < ix.length; i += 3) {
    // A triangle codec may rotate a face, but may never reverse its winding.
    const k = reference.order.subarray(i, i + 3).indexOf(ix[i]);
    assert(k !== -1 && ix[i + 1] === reference.order[i + (k + 1) % 3] &&
      ix[i + 2] === reference.order[i + (k + 2) % 3], 'Triangle changed in codec');
  }
  let maxWeightError = 0, maxUvError = 0, maxNormalError = 0;
  const seen = new Map();
  for (let i = 0; i < pos.length / 3; ++i) {
    const k = i * 4, t = i * 3;
    maxDistanceM = Math.max(maxDistanceM, Math.hypot(pos[t] - reference.positions[t],
      pos[t + 1] - reference.positions[t + 1], pos[t + 2] - reference.positions[t + 2]));
    const key = pos.subarray(t, t + 3).join(',');
    const previous = seen.get(key);
    if (previous !== undefined)
      assert(reference.positions[t] === reference.positions[previous] &&
        reference.positions[t + 1] === reference.positions[previous + 1] &&
        reference.positions[t + 2] === reference.positions[previous + 2], 'Two distinct positions merged');
    seen.set(key, t);
    maxWeightError = Math.max(maxWeightError, Math.abs(weights[k] + weights[k + 1] + weights[k + 2] + weights[k + 3] - 1));
    for (let j = i * 2; j < i * 2 + 2; j++) maxUvError = Math.max(maxUvError, Math.abs(uv[j] - reference.uv[j]));
    maxNormalError = Math.max(maxNormalError, Math.hypot(normal[t] - reference.normal[t],
      normal[t + 1] - reference.normal[t + 1], normal[t + 2] - reference.normal[t + 2]));
  }
  assert(maxWeightError < 1e-6 && maxUvError < .00002 && maxNormalError < .05, 'Loss outside codec tolerance');
  contactLocks(glb, attr, pos);
  return { footErrorM: Math.abs(min[1]), heightErrorM: Math.abs(max[1] - min[1] - heightM),
    maxPositionErrorM, maxDistanceM, maxWeightError, maxUvError, maxNormalError };
}

export function packModel(input, model, textureDir, audit, lod, codecs) {
  const { MeshoptEncoder: encoder, MeshoptSimplifier: simplifier, MeshoptDecoder: decoder } = codecs;
  const source = input.doc;
  const extensions = [MESHOPT, WEBP, 'KHR_mesh_quantization'];
  const doc = {
    asset: { version: '2.0' }, scene: source.scene ?? 0, scenes: source.scenes, nodes: source.nodes,
    extensionsUsed: extensions, extensionsRequired: extensions,
  };
  const out = writer(encoder, doc);
  const { result, counts, original } = geometry(input, out, encoder, simplifier, lod === 'lod1');
  const srcMesh = source.meshes[0];
  doc.meshes = [{ name: 'surface', primitives: [result], weights: srcMesh.weights, extras: srcMesh.extras }];
  doc.skins = source.skins.map(({ joints, skeleton, inverseBindMatrices }) => {
    const matrices = input.accessor(inverseBindMatrices);
    assert.equal(matrices.length, joints.length * 16);
    return { joints, skeleton, inverseBindMatrices: out.add(matrices, 'MAT4', { compress: false }) };
  });
  doc.animations = animations(input, out);
  textures(doc, out, textureDir, audit[lod]);
  const bytes = out.finish();
  const glb = parseGlb(bytes, decoder);
  const quality = auditMesh(glb, original, model.heightM);
  for (const [i, clip] of glb.doc.animations.entries()) {
    for (const [k, channel] of clip.channels.entries()) {
      const before = source.animations[i];
      const prior = before.samplers[before.channels[k].sampler];
      const next = clip.samplers[channel.sampler];
      for (const id of ['input', 'output']) {
        const a = input.accessor(prior[id]), b = glb.accessor(next[id]);
        assert(a.length === b.length && a.every((n, j) => n === b[j]), 'Animation roundtrip error: ' + clip.name);
      }
    }
  }
  return { bytes, report: { ...counts, ...quality, bytes: bytes.length } };
}
