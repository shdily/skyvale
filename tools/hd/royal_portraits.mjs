/**
 * Bake an artist-reviewed portrait into an independent local pack.
 *   node tools/hd/royal_portraits.mjs --pack <source> --study <local json> --check
 *   node tools/hd/royal_portraits.mjs --pack <source> --study <local json> --output <new name>
 *
 * Keep the study private. Each record names the near/far input SHA-256s,
 * a field of reviewed near-tier vertex IDs, and a chart measured on that
 * surface. Coordinates are in the bind frame. The origin is the mid-eye
 * projection onto the plane through the nose tip. Right/up are orthonormal.
 * Vertical distances below eye level, lip half-width and corner rise are in
 * interocular units. Both tiers use one analytic displacement and chart.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { copyFileSync, constants, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bounds, parseGlb, MESHOPT, sha256 } from './glb_io.mjs';
import { preservesFaces } from './audit_lod.mjs';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const require = createRequire(join(web, 'package.json'));
const { MeshoptEncoder, MeshoptDecoder } = require('meshoptimizer');
const { Matrix3, Vector3, Matrix4 } = require('three');
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const clamp = v => Math.max(0, Math.min(v, 1));
function smooth(a, b, value) {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const bell = (v, radius) => Math.exp(-((v / radius) ** 2));
const triple = (values, index) => new Vector3().fromArray(values, 3 * index);
const key = p => p.toArray().join(',');
const align = n => Math.ceil(n / 4) * 4;

// Cubic interpolation avoids a crease in the transported normals at a landmark.
function latitude(nose, mouth, chin) {
  const t = [0, nose, mouth, chin], p = [0, .32, .61, .94];
  const slope = (i, j) => (p[j] - p[i]) / (t[j] - t[i]);
  const m = [slope(0, 1), slope(0, 2), slope(1, 3), slope(2, 3)];
  return y => {
    if (y <= 0) return -y * m[0];
    if (y >= chin) return -p[3] - (y - chin) * m[3];
    const i = y < nose ? 0 : y < mouth ? 1 : 2;
    const h = t[i + 1] - t[i], u = (y - t[i]) / h;
    return -p[i] - (p[i + 1] - p[i]) * u * u * (3 - 2 * u)
      - h * u * (1 - u) * ((1 - u) * m[i] - u * m[i + 1]);
  };
}

function portrait(chart) {
  const { origin, right, up, span, nose, mouth, chin, width, rise, taper, expression } = chart;
  for (const vec of [origin, right, up])
    assert(Array.isArray(vec) && vec.length === 3 && vec.every(Number.isFinite), 'Invalid portrait basis');
  assert([span, nose, mouth, chin, width, rise, taper, expression].every(Number.isFinite)
    && span > 0 && nose > .12 && mouth > nose + .12 && chin > mouth + .12 && chin < 2
    && width > .1 && width < .35 && Math.abs(rise) < .12
    && clamp(taper) === taper && clamp(expression) === expression, 'Invalid portrait measurements');
  const center = new Vector3(...origin), u = new Vector3(...right), v = new Vector3(...up);
  assert(Math.abs(u.length() - 1) + Math.abs(v.length() - 1) + Math.abs(u.dot(v)) < 1e-5);
  const f = u.clone().cross(v);
  const project = pos => {
    const d = pos.clone().sub(center).divideScalar(span);
    return new Vector3(u.dot(d), v.dot(d), f.dot(d));
  };
  const restore = d => new Vector3().addScaledVector(u, d.x)
    .addScaledVector(v, d.y).addScaledVector(f, d.z);
  const height = latitude(nose, mouth, chin);

  const protectedPoints = [];
  function protect(world) {
    const p = project(world);
    p.x = Math.abs(p.x);
    if (!protectedPoints.some(q => q.distanceTo(p) < .0005)) protectedPoints.push(p);
  }
  function sculpt(p) {
    const x = p.x, a = Math.abs(x), y = height(-p.y);
    // The back of the jaw, ear roots, neck, fringe and temples stay anchored.
    const lower = smooth(-.13, -.37, y);
    const outer = smooth(.80 + .11 * lower, .65 + .03 * lower, a);
    let fade = outer * smooth(.18, .045, y) * smooth(-1.13, -.93, y)
      * smooth(-.653, -.459, p.z);
    for (const q of protectedPoints) fade *= smooth(.003, .15, Math.hypot(a - q.x, p.y - q.y, p.z - q.z));
    if (!fade) return new Vector3();
    const jaw = bell(y + .665, .296) * taper;
    const cheek = bell(y + .356, .19);
    const chinTip = bell(y + .88, .168) * bell(x, .36) * taper;
    const noseTip = bell(y + .32, .092);
    const bridge = bell(y + .17, .16) * bell(x, .103);
    const orbit = bell(a - .49, .245) * bell(y, .185);
    const lip = bell(y + .602, .112) * bell(a - width, .116) * expression;
    const mouthLine = bell(y + .608, .087) * bell(x, .18) * expression;
    // Work in eye spans, independent of the character's absolute height.
    const dx = -x * (.096 * jaw + .032 * cheek * taper + .102 * noseTip * bell(x, .146))
      + Math.sign(x) * .009 * lip;
    const dy = -.038 * chinTip + .023 * lip - .004 * mouthLine
      + .008 * cheek * bell(a - .48, .23) + .006 * orbit * Math.tanh((a - .50) / .16);
    const dz = .021 * chinTip + .012 * bridge - .032 * noseTip * bell(x, .085)
      + .009 * noseTip * bell(a - .135, .071) - .012 * orbit
      + cheek * (.020 * bell(a - .39, .21) - .014 * bell(a - .68, .154))
      + .013 * mouthLine - .009 * lip;
    return new Vector3(dx, dy, dz).multiplyScalar(fade);
  }
  // Transform each original split normal with the inverse transpose of the
  // displacement gradient. This preserves authored smoothing and hard edges.
  function transport(p, normal) {
    const h = 1e-4;
    const columns = [u, v, f].map((_, i) => {
      const d = new Vector3().setComponent(i, h);
      const col = sculpt(p.clone().add(d)).sub(sculpt(p.clone().sub(d))).multiplyScalar(.5 / h);
      return col.setComponent(i, col.getComponent(i) + 1);
    });
    const jac = new Matrix3().fromArray(columns.flatMap(c => c.toArray()));
    assert(jac.determinant() > .35, 'Singular portrait deformation');
    const n = new Vector3(u.dot(normal), v.dot(normal), f.dot(normal));
    return restore(n.applyMatrix3(jac.invert().transpose())).normalize();
  }
  function field(p) {
    const a = Math.abs(p.x), y = height(-p.y);
    const lip = bell(y + .61, .147) * smooth(.43, .24, a);
    const x = p.x * (1 + (.2 / width - 1) * lip);
    const line = height(mouth - rise) + .61;
    // A sparse lower face can have a single triangle across the mouth.
    // Linear latitude below the tip then places the cosmetic lip centre
    // correctly even when no geometric smile was authored.
    const lower = -.32 + .29 * (p.y + nose) / (mouth - nose);
    const latitudeY = y >= -.32 ? y : y * expression + lower * (1 - expression);
    const py = latitudeY + lip * (.048 - line) * smooth(0, width, a);
    const skin = smooth(1, .8, a) * smooth(-1.075, -.92, y) * smooth(.48, .26, y)
      * smooth(-.88, -.59, p.z);
    const eyes = skin * smooth(.065, .232, a) * smooth(.937, .735, a)
      * smooth(-.37, -.178, y) * smooth(.42, .24, y);
    // Signed normalized SHORT VEC4. GLSL uses 2 * xy for the chart,
    // z for the face and w for a soft eye region inside that face.
    return [x * .5, py * .5, skin, eyes].map(n => Math.round(Math.max(-1, Math.min(1, n)) * 32767));
  }
  return { span, project, restore, sculpt, transport, field, protect };
}

function readTier(input) {
  const glb = parseGlb(input, MeshoptDecoder), { doc, accessor } = glb;
  assert(doc.skins?.length === 1 && doc.meshes?.length === 1 && doc.meshes[0].primitives.length === 1
    && doc.buffers.length === 2 && doc.buffers[1].extensions?.[MESHOPT]?.fallback === true);
  const part = doc.meshes[0].primitives[0], attrs = part.attributes;
  assert(!part.targets && !('_SV_FACE' in attrs) && !('TANGENT' in attrs) && (part.mode ?? 4) === 4,
    'Expected an unmodified portrait with indexed triangles');
  const pos = accessor(attrs.POSITION), normals = accessor(attrs.NORMAL), count = pos.length / 3;
  const indices = accessor(part.indices);
  assert(normals.length === pos.length && indices.length % 3 === 0 && indices.every(n => n < count));
  const bones = doc.skins[0].joints.map(j => doc.nodes[j].name);
  const weights = accessor(attrs.WEIGHTS_0), joints = accessor(attrs.JOINTS_0);
  assert(weights.length === count * 4 && joints.length === weights.length && !('WEIGHTS_1' in attrs));
  const points = new Map();
  for (let i = 0; i < count; i++) {
    const p = triple(pos, i), id = key(p);
    if (!points.has(id)) points.set(id, { p, ids: [] });
    points.get(id).ids.push(i);
  }
  return { glb, input, pos, normals, count, points, attrs, indices, weights, joints, bones };
}

// LOD simplification retains bind points, but its position codec can choose a
// finer grid. Match against the near tier within the packer's error budget.
function correspondence(near, far, field) {
  const distance = .000035, bins = new Map();
  const bucket = p => p.toArray().map(x => Math.floor(x / distance));
  const marked = new Set();
  for (const i of field) {
    assert(Number.isInteger(i) && i >= 0 && i < near.count, 'Unknown artist mark');
    marked.add(near.points.get(key(triple(near.pos, i))));
  }
  assert(marked.size > 0);
  for (const pt of near.points.values()) {
    const k = bucket(pt.p).join(',');
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(pt);
  }
  const pairs = new Map();
  for (const q of far.points.values()) {
    let best = near.points.get(key(q.p));
    if (!best) {
      const [a, b, c] = bucket(q.p);
      let d = distance;
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) {
        for (let k = c - 1; k <= c + 1; k++) for (const pt of bins.get([i, j, k].join(',')) ?? []) {
          const r = pt.p.distanceTo(q.p);
          if (r < d) { best = pt; d = r; }
        }
      }
    }
    assert(best, 'Tier contains a point outside the matching tolerance');
    if (marked.has(best)) pairs.set(q, best);
  }
  assert(pairs.size, 'No corresponding far-tier portrait');
  return { marked, pairs };
}

function rawStream(tier, semantic, filter, stride, componentType) {
  const { doc } = tier.glb, attr = doc.accessors[tier.attrs[semantic]];
  const view = doc.bufferViews[attr.bufferView], ext = view.extensions?.[MESHOPT];
  assert(attr.type === 'VEC3' && attr.count === tier.count && attr.componentType === componentType
    && !(attr.byteOffset ?? 0) && view.buffer === 1 && ext?.mode === 'ATTRIBUTES'
    && ext.buffer === 0 && ext.filter === filter && ext.count === tier.count && ext.byteStride === stride
    && view.byteLength === tier.count * stride, 'Unexpected portrait stream');
  assert(!doc.accessors.some(a => a !== attr && a.bufferView === attr.bufferView), 'Shared stream');
  const bin = tier.input.subarray(28 + tier.input.readUInt32LE(12));
  const offset = ext.byteOffset ?? 0;
  const raw = Buffer.alloc(view.byteLength);
  MeshoptDecoder.decodeGltfBuffer(raw, tier.count, stride,
    bin.subarray(offset, offset + ext.byteLength), 'ATTRIBUTES', 'NONE');
  return raw;
}

function encodePosition(x) {
  // Signed mantissa with one exponent byte per coordinate. Round only
  // edited points. Keep other EXPONENTIAL words exactly as received.
  let e = Math.max(-110, Math.floor(Math.log2(Math.abs(x) || 1)) - 22);
  let m = Math.round(x * 2 ** -e);
  if (m >= 8388608) { m >>= 1; e++; }
  return (e << 24) | (m & 0xffffff);
}

function assemble(tier, vertices, normals, field) {
  const doc = structuredClone(tier.glb.doc);
  const attrs = doc.meshes[0].primitives[0].attributes;
  const count = tier.count, offset = align(doc.buffers[1].byteLength);
  doc.buffers[1].byteLength = offset + field.byteLength;
  const id = doc.bufferViews.push({
    buffer: 1, target: 34962, byteOffset: offset, byteLength: field.byteLength, byteStride: 8,
    extensions: { [MESHOPT]: { buffer: 0, mode: 'ATTRIBUTES', count, byteStride: 8 } },
  }) - 1;
  attrs._SV_FACE = doc.accessors.push({
    type: 'VEC4', componentType: 5122, normalized: true, count, bufferView: id,
  }) - 1;
  const streams = new Map([
    [doc.accessors[attrs.POSITION].bufferView, vertices],
    [doc.accessors[attrs.NORMAL].bufferView, normals],
    [id, new Uint8Array(field.buffer)],
  ]);
  const parts = [], bin = tier.input.subarray(28 + tier.input.readUInt32LE(12));
  let size = 0;
  for (const [index, view] of doc.bufferViews.entries()) {
    const range = view.extensions?.[MESHOPT] ?? view;
    assert(range.buffer === 0);
    const start = range.byteOffset ?? 0;
    const bytes = streams.has(index)
      ? MeshoptEncoder.encodeGltfBuffer(streams.get(index), count, range.byteStride, 'ATTRIBUTES')
      : bin.subarray(start, start + range.byteLength);
    assert(bytes.length && (streams.has(index) || bytes.length === range.byteLength));
    range.byteOffset = size;
    range.byteLength = bytes.length;
    parts.push(bytes, Buffer.alloc(align(bytes.length) - bytes.length));
    size += align(bytes.length);
  }
  doc.buffers[0].byteLength = size;
  const json = Buffer.from(JSON.stringify(doc)), header = Buffer.alloc(28 + align(json.length), 32);
  tier.input.copy(header, 0, 0, 20);
  header.writeUInt32LE(header.length + size, 8);
  header.writeUInt32LE(header.length - 28, 12);
  json.copy(header, 20);
  header.writeUInt32LE(size, header.length - 8);
  header.writeUInt32LE(0x004e4942, header.length - 4);
  return Buffer.concat([header, ...parts]);
}

// All vertices on the reviewed patch move rigidly with the head except
// for two child lids with a synchronized Y scale. Their common parent
// cancels in a comparison of the old and new poses. A triangle normal is
// then linear in the scale, so the minimum dot product over the complete
// blink interval is attained at an endpoint or one quadratic stationary point.
function checkMotion(tier, next, edited) {
  const { glb, bones, weights, joints, pos, indices } = tier;
  const { doc, accessor } = glb, skin = doc.skins[0];
  const head = bones.indexOf('head'), lids = ['eyelid_l','eyelid_r'].map(n => bones.indexOf(n));
  assert(head >= 0 && lids.every(id => id >= 0));
  const inverse = accessor(skin.inverseBindMatrices);
  for (const bone of [head, ...lids]) {
    const bind = new Matrix4().fromArray(inverse, bone * 16);
    assert(bind.setPosition(0,0,0).equals(new Matrix4()), 'Expected a translation-only bind');
    const node = doc.nodes[skin.joints[bone]];
    assert(!node.matrix && !node.rotation && !node.scale, 'Non-translational rest joint');
  }
  const pivot = lids.map(i => new Matrix4().fromArray(inverse, 16 * i).invert().elements[13]);
  const nodes = lids.map(i => skin.joints[i]);
  assert(Math.abs(pivot[0] - pivot[1]) < 1e-6 && nodes.every(i => doc.nodes[skin.joints[head]].children.includes(i)));
  let minScale = 1;
  for (const clip of doc.animations) {
    const tracks = clip.channels.filter(c => nodes.includes(c.target.node));
    if (!tracks.length) continue;
    assert(tracks.length === 2 && tracks.every(c => c.target.path === 'scale'));
    const [left, right] = tracks.map(c => clip.samplers[c.sampler]);
    assert([left, right].every(s => (s.interpolation ?? 'LINEAR') === 'LINEAR'));
    assert.deepEqual(accessor(left.input), accessor(right.input));
    const values = accessor(left.output);
    assert.deepEqual(values, accessor(right.output));
    for (let k = 0; k < values.length; k += 3) {
      assert(values[k] === 1 && values[k + 2] === 1 && values[k + 1] > 0 && values[k + 1] <= 1);
      minScale = Math.min(minScale, values[k + 1]);
    }
  }
  function blink(points, vertex) {
    const p = triple(points, vertex);
    let amount = 0;
    for (let i = 4 * vertex; i < 4 * vertex + 4; i++) {
      if (!weights[i] || joints[i] === head) continue;
      assert(lids.includes(joints[i]), 'Motion support extends beyond the head');
      amount += weights[i];
    }
    p.y += (minScale - 1) * amount * (p.y - pivot[0]);
    return p;
  }
  const normal = ([a,b,c]) => b.sub(a).cross(c.sub(a));
  const bad = new Set();
  let tested = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const ids = Array.from(indices.subarray(i, i + 3));
    if (!ids.some(j => edited[j])) continue;
    tested++;
    const [a,b] = [pos, next].map(points => normal(ids.map(j => triple(points, j))));
    const [u,v] = [pos, next].map(points => normal(ids.map(j => blink(points, j))));
    const da = u.clone().sub(a), db = v.clone().sub(b);
    const d = da.dot(db);
    const t = d > 0 ? clamp(-(da.dot(b) + db.dot(a)) / (2 * d)) : 0;
    const old = a.clone().addScaledVector(da,t), fresh = b.clone().addScaledVector(db,t);
    if ([ [a,b], [u,v], [old,fresh] ].some(([x,y]) =>
      x.dot(y) <= .25 * Math.sqrt(x.lengthSq() * y.lengthSq())
      || y.lengthSq() < x.lengthSq() * .08 || y.lengthSq() > x.lengthSq() * 12)) {
      for (const j of ids) bad.add(j);
    }
  }
  return { tested, bad };
}

function bake(tier, patch, art) {
  const { count, glb, attrs, normals, pos, indices } = tier;
  const field = new Int16Array(count * 4), edited = new Uint8Array(count);
  const positions = rawStream(tier, 'POSITION', 'EXPONENTIAL', 12, 5126);
  const oct = rawStream(tier, 'NORMAL', 'OCTAHEDRAL', 4, 5120);
  const normal4 = new Float32Array(count * 4);
  for (const pt of patch) {
    const local = art.project(pt.p);
    assert(Math.abs(local.x) < 1.3 && Math.abs(local.y) < 2 && Math.abs(local.z) < 1.25,
      'Mark outside the portrait volume');
    const channel = art.field(local);
    const delta = art.restore(art.sculpt(local)).multiplyScalar(art.span);
    for (const i of pt.ids) {
      field.set(channel, i * 4);
      if (delta.lengthSq() < 1e-14) continue;
      edited[i] = 1;
      const target = pt.p.clone().add(delta);
      for (let k = 0; k < 3; ++k)
        positions.writeInt32LE(encodePosition(target.getComponent(k)), i * 12 + 4 * k);
      art.transport(local, triple(normals, i)).toArray(normal4, i * 4);
    }
  }
  // Extend only XY onto the first unpainted ring. Interpolating toward
  // zero XY there would repeat the centre of the face along the hairline.
  const border = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.subarray(i, i + 3);
    if (!tri.some(j => field[4*j+2])) continue;
    for (const j of tri) if (!field[4*j+2]) border.add(tier.points.get(key(triple(pos, j))));
  }
  for (const pt of border) {
    const xy = art.field(art.project(pt.p)).slice(0, 2);
    for (const i of pt.ids) field.set(xy, i * 4);
  }
  const changed = edited.reduce((sum,n) => sum + n, 0);
  assert(changed > 0 && changed < count / 4);
  const encoded = MeshoptEncoder.encodeFilterOct(normal4, count, 4, 8);
  for (let i = 0; i < count; i++) if (edited[i]) oct.set(encoded.subarray(i * 4, i * 4 + 4), i * 4);
  const output = assemble(tier, positions, oct, field);
  const check = parseGlb(output, MeshoptDecoder), after = check.accessor(attrs.POSITION);
  const normal = check.accessor(attrs.NORMAL);
  for (const [id] of glb.doc.bufferViews.entries()) {
    if (id === glb.doc.accessors[attrs.POSITION].bufferView || id === glb.doc.accessors[attrs.NORMAL].bufferView) continue;
    assert(glb.view(id).equals(check.view(id)), 'Unrelated buffer changed');
  }
  const faceId = check.doc.meshes[0].primitives[0].attributes._SV_FACE;
  assert(check.view(check.doc.accessors[faceId].bufferView).equals(Buffer.from(field.buffer)));
  for (const property of ['nodes', 'skins', 'animations', 'materials', 'images', 'textures'])
    assert.deepEqual(glb.doc[property], check.doc[property]);
  assert.deepEqual(bounds(pos), bounds(after), 'Overall bounds changed');
  const occupied = new Set();
  for (const pt of tier.points.values()) {
    const ref = key(triple(after, pt.ids[0]));
    assert(!occupied.has(ref), 'Two distinct vertices merged');
    occupied.add(ref);
    for (const i of pt.ids) {
      assert.equal(ref, key(triple(after, i)), 'Split UV seam');
      if (!edited[i]) {
        for (let k = i * 3; k < i * 3 + 3; k++)
          assert(pos[k] === after[k] && normals[k] === normal[k], 'Unedited surface changed');
      } else {
        assert(Math.abs(triple(normal, i).length() - 1) < .02);
        assert(triple(after, i).distanceTo(pt.p) < art.span * .13, 'Excess displacement');
      }
    }
  }
  const motion = checkMotion(tier, after, edited);
  if (motion.bad.size) return { unsafe: [...motion.bad].map(i => triple(pos, i)) };
  assert(preservesFaces(pos, after, indices), 'Reversed or collapsed triangle');
  return { output, after, field, changed, tested: motion.tested };
}

function refine(near, far, study) {
  const art = portrait(study.chart);
  const { marked, pairs } = correspondence(near, far, study.field);
  // Guard both levels together. Freeze a small, mirrored neighbourhood
  // around a sensitive fold and repeat the full encoding and motion audit.
  let a, b;
  for (let attempt = 0; attempt < 6; ++attempt) {
    a = bake(near, marked, art);
    b = bake(far, pairs.keys(), art);
    if (!a.unsafe && !b.unsafe) break;
    for (const point of [...a.unsafe ?? [], ...b.unsafe ?? []]) art.protect(point);
  }
  assert(!a.unsafe && !b.unsafe, 'Motion-safe portrait could not be established');
  let maxGap = 0;
  for (const [p, q] of pairs) {
    const i = p.ids[0], j = q.ids[0];
    const gap = triple(b.after, i).distanceTo(triple(a.after, j));
    maxGap = Math.max(maxGap, gap);
    assert(gap < .00006, 'Portrait diverged between tiers');
    for (let k = 0; k < 4; k++)
      assert(Math.abs(a.field[4*j+k] - b.field[4*i+k]) < 256, 'Face field mismatch between tiers');
  }
  console.log('Edited vertices', a.changed, b.changed, 'motion triangles', a.tested + b.tested,
    'max shared gap (micrometres)', Math.ceil(maxGap * 1e6));
  return [a.output, b.output];
}

const { values } = parseArgs({ options: {
  pack: { type: 'string' }, output: { type: 'string' }, study: { type: 'string' }, check: { type: 'boolean' },
}});
assert(!!values.check !== !!values.output && values.study && /^[\w-]+$/.test(values.pack ?? ''),
  'Provide source, study and either --check or --output');
const root = realpathSync(join(web, 'private-assets'));
const stat = path => lstatSync(path, { throwIfNoEntry: false });
function child(parent, url, existing = false) {
  assert(typeof url === 'string' && url && !isAbsolute(url) && !url.includes(':'));
  const result = resolve(parent, url), rel = relative(parent, result);
  assert(rel && !isAbsolute(rel) && !rel.startsWith('..'), 'Path outside pack');
  if (existing) {
    assert(relative(result, realpathSync(result)) === '' && stat(result).isFile(), 'Expected a local regular file');
  }
  return result;
}
const source = child(root, values.pack);
assert(stat(source)?.isDirectory() && relative(source, realpathSync(source)) === '');
const manifestName = 'pack-manifest.json', entities = 'required-entities.json';
const manifestBytes = readFileSync(child(source, manifestName, true));
const manifest = JSON.parse(manifestBytes);
const required = readFileSync(child(source, entities, true));
const jobs = JSON.parse(readFileSync(values.study,'utf8'));
assert(Array.isArray(jobs) && jobs.length > 0);
const records = new Map(jobs.map(j => [j.near, j]));
assert(records.size === jobs.length);
const taken = new Set(), ready = [];
for (const model of manifest.models) {
  const levels = [model.lod0, model.lod1], files = levels.map(level => {
    const file = child(source, level.url, true), data = readFileSync(file);
    assert(data.length === level.bytes && sha256(data) === level.sha256, 'Source integrity check failed');
    assert(!taken.has(file), 'Repeated source file');
    taken.add(file);
    return { file, data, hash: level.sha256, level };
  });
  const job = records.get(model.lod0.sha256);
  if (job) {
    assert(model.rig === 'humanoid' && model.kind === 'traveller' && job.far === model.lod1.sha256,
      'Mismatched character study');
    const output = refine(readTier(files[0].data), readTier(files[1].data), job);
    for (const [i, file] of files.entries()) {
      file.revised = output[i];
      file.level.bytes = output[i].length;
      file.level.sha256 = sha256(output[i]);
    }
    records.delete(job.near);
  }
  for (const { data, ...entry } of files) ready.push(entry);
}
assert(!records.size, 'Study has no matching pair');

function publish() {
  assert(/^[\w-]+$/.test(values.output));
  const out = child(root, values.output);
  assert(!stat(out), 'Choose a new private destination');
  const stage = mkdtempSync(join(root,'.portraits-'));
  try {
    for (const { file, level, hash, revised } of ready) {
      assert(sha256(readFileSync(file)) === hash, 'Source changed during review');
      const target = child(stage, level.url);
      mkdirSync(dirname(target), { recursive: true });
      if (revised) writeFileSync(target, revised, { flag: 'wx' });
      else copyFileSync(file, target, constants.COPYFILE_EXCL);
      assert(sha256(readFileSync(target)) === level.sha256);
    }
    assert(manifestBytes.equals(readFileSync(child(source, manifestName, true))));
    assert(required.equals(readFileSync(child(source, entities, true))));
    writeFileSync(join(stage, entities), required, { flag: 'wx' });
    writeFileSync(join(stage, manifestName), JSON.stringify(manifest) + '\n', { flag: 'wx' });
    assert(!stat(out));
    try { renameSync(stage, out); }
    catch (error) {
      // A Windows watcher can hold a child directory open. Reserve the
      // destination exclusively and expose the manifest only after all data.
      if (process.platform !== 'win32' || !['EPERM','EACCES','EBUSY'].includes(error.code)) throw error;
      const moved = [], names = readdirSync(stage).filter(n => n !== manifestName);
      mkdirSync(out);
      try {
        for (const name of [...names, manifestName]) {
          assert(!stat(child(out, name)));
          renameSync(child(stage, name), child(out, name));
          moved.push(name);
        }
      } catch (failure) {
        for (const name of moved.reverse()) renameSync(child(out, name), child(stage, name));
        rmdirSync(out);
        throw failure;
      }
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
if (!values.check) publish();
console.log(values.check ? 'Checked' : 'Published', jobs.length, 'portrait pairs. Total levels', ready.length);
