// Node 24, CPU only. From web: node --single-threaded scripts/qa/terrain-geometry.mjs [continent-height.bin]
// Exercise the actual worker message handler in this thread. structuredClone
// transfers ownership in both directions without requiring a browser or GPU.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const graph = new Set();
registerHooks({
  resolve(name, ctx, next) {
    if (name.startsWith('@/') || (name.startsWith('.') && ctx.parentURL?.startsWith(src.href))) {
      const base = name.startsWith('@/') ? new URL(name.slice(2), src) : new URL(name, ctx.parentURL);
      for (const ending of ['.ts', '/index.ts']) {
        const url = base.href + ending;
        if (existsSync(new URL(url))) return { shortCircuit: true, url };
      }
    }
    return next(name, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url, ctx);
    graph.add(url.slice(src.href.length));
    const raw = readFileSync(new URL(url), 'utf8')
      .replaceAll('import.meta.env.BASE_URL', '"./"')
      .replaceAll('import.meta.env.DEV', 'false')
      .replaceAll('import.meta.env.PROD', 'true');
    return { shortCircuit: true, format: 'module', source: stripTypeScriptTypes(raw, { mode: 'transform' }) };
  },
});
const load = name => import(new URL('world/render/' + name + '.ts', src));
globalThis.self = {};
await load('terrainGeometry.worker');
const workerModules = graph.size;
for (const path of graph) {
  assert.doesNotMatch(path, /macroTerrain|worldContent|world\/rpg|world\/nodes|waterSurface|scene3d|terrainAtlas/);
}
const atlas = await load('terrainAtlas');
const { packTerrain } = await load('terrainPacket');
const { computeLook } = await load('look');
const {
  MacroContinentTerrain, continentAxes, primeTerrainGeometry: prime, cancelTerrainGeometry: cancel,
} = await load('macroTerrain');
const look = computeLook('light', 'start', 'clear');
const axes = [false, true].map(continentAxes);
const counts = axes.map(({xs, zs}) => xs.length * zs.length);
const { axisLookup } = await load('terrainSampler');
// Move one representable double to either side, including negative knots
// and zero. A fixed epsilon can miss the very edge under test.
const value = new Float64Array(1), bits = new BigUint64Array(value.buffer);
function adjacent(x, direction) {
  if (x === 0) return direction * Number.MIN_VALUE;
  value[0] = x;
  bits[0] += BigInt(x < 0 ? -direction : direction);
  return value[0];
}
let axisChecks = 0;
function checkAxis(knots, step = 1) {
  const n = knots.length - 1;
  const {axis, first, end, cell} = axisLookup(n, i => knots[i]);
  assert.equal(first, knots[0]);
  assert.equal(end, knots[n]);
  assert.deepEqual(axis, Float64Array.from(knots));
  function probe(x) {
    // Independent upper-bound search. An exact interior knot belongs
    // to the next cell, but the right endpoint stays in the final cell.
    if (x < first || x > end) return;
    let lo = 0, hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (knots[mid] <= x) lo = mid; else hi = mid;
    }
    const actual = cell(x);
    if (actual !== lo) assert.equal(actual, lo, 'axis of ' + n + ' cells at ' + x);
    axisChecks++;
  }
  function around(x) {
    probe(adjacent(x, -1));
    probe(x);
    probe(adjacent(x, 1));
  }
  for (let i = 0; i <= n; i++) {
    if (i % step && i < n - 8) continue;
    around(knots[i]);
    if (i < n) probe((knots[i] + knots[i + 1]) * .5);
  }
  // Uniform world-space probes also cover boundaries between lookup bins.
  if (step === 1) for (let i = 1; i < 8*n; i++) around(first + (end - first) * i / (8*n));
}
checkAxis([-1, -.5, 0, .5, 1]); // Exact bin edges, including zero.
checkAxis([-625, -1, -1e-21, 0, 1e-21, 1, 1 + Number.EPSILON, 1 + 2*Number.EPSILON, 1055]);
for (const n of [65535, 65536, 65537]) {
  // Sample the wide axis sparsely but always exercise its final indices.
  checkAxis(Float64Array.from({length:n + 1}, (_, i) => i / 1000 - 30), 127);
}
const { GROVE_BYTES, MARGIN_SAMPLES } = atlas;
function syntheticPacket() {
  // The asset is optional. Exercise the production packet reader and leave
  // samples near the deck and all along the off-grid borders for runtime repair.
  const offset = 8 + 512 * 512 * 4;
  const n = counts[0] + counts[1] + MARGIN_SAMPLES;
  const bytes = new Uint8Array(offset + 4*n + GROVE_BYTES);
  new Uint32Array(bytes.buffer, 0, 2).set(counts);
  const values = new Float32Array(bytes.buffer, offset, n);
  let k = 0;
  for (const {xs, zs} of axes) {
    for (const z of zs) for (const x of xs) {
      const boundary = x === xs[0] || z === zs[0] || (x < -75 && x > -134 && Math.abs(z-10) < 4);
      values[k] = boundary || k % 79 === 0 ? NaN : Math.sin(x*.01) + Math.cos(z*.03);
      k++;
    }
  }
  return packTerrain(bytes, GROVE_BYTES);
}

const nextTask = () => new Promise(done => setImmediate(done));
let latest;
class Port {
  static mode = 'ok';
  stopped = false;
  constructor(url, options) {
    assert.ok(url.href.endsWith('/terrainGeometry.worker.ts'));
    assert.equal(options.type, 'module');
    if (Port.mode === 'constructor') throw Error('Worker unavailable');
    latest = this;
  }
  postMessage(source, transfer) {
    if (Port.mode === 'send') throw Error('Transfer rejected');
    assert.deepEqual(Object.keys(source).sort(), ['decks','heights','terraces','xs','zs']);
    assert.equal(transfer.length, 1);
    assert.equal(source.heights.buffer.byteLength, source.heights.byteLength);
    this.input = structuredClone(source, { transfer });
    assert.equal(source.heights.byteLength, 0);
  }
  terminate() { this.stopped = true; }
  compute() {
    assert.equal(this.stopped, false);
    let result;
    self.postMessage = (buffers, { transfer }) => {
      assert.equal(transfer.length, 6);
      result = structuredClone(buffers, { transfer });
      for (const v of Object.values(buffers)) assert.equal(v.byteLength, 0);
    };
    self.onmessage({ data: this.input });
    assert.ok(result);
    this.onmessage({ data: result });
    assert.ok(this.stopped);
    return result;
  }
}
await prime(false); // No Worker in Node.
globalThis.Worker = Port;
await prime(false); // No atlas.
assert.equal(latest, undefined);
const packet = process.argv[2] ? readFileSync(process.argv[2]) : syntheticPacket();
let respond;
globalThis.fetch = () => new Promise(resolve => { respond = resolve; });
atlas.primeTerrainAtlas('memory');
const cancelled = prime(false);
assert.equal(prime(false), cancelled);
cancel();
await cancelled; // Must resolve even while the atlas is waiting.
const waiting = prime(true);
respond(new Response(packet));
await atlas.settleTerrainAtlas();
await nextTask();
assert.equal(atlas.terrainProgress(), 26);
assert.equal(latest.input.heights.length, counts[1]);
const previous = latest;
const superseded = prime(false);
await waiting;
assert.ok(previous.stopped);
await nextTask();
assert.notEqual(latest, previous);
assert.equal(latest.input.heights.length, counts[0]);
previous.onmessageerror();
assert.ok(!latest.stopped);
cancel();
await superseded;

for (const mode of ['constructor', 'send']) {
  Port.mode = mode;
  await prime(false);
  assert.ok(latest.stopped);
}
Port.mode = 'ok';
for (const mode of ['error', 'messageerror', 'timeout']) {
  let expire;
  const original = globalThis.setTimeout;
  if (mode === 'timeout') globalThis.setTimeout = callback => { expire = callback; };
  try {
    const pending = prime(false);
    await nextTask();
    if (mode === 'error') latest.onerror({preventDefault() {}});
    if (mode === 'messageerror') latest.onmessageerror();
    if (mode === 'timeout') expire();
    await pending;
    assert.ok(latest.stopped);
  } finally {
    globalThis.setTimeout = original;
  }
}

const bytes = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
function cpu(fn) {
  const start = process.cpuUsage();
  const value = fn();
  const elapsed = process.cpuUsage(start);
  return [value, Math.round((elapsed.user + elapsed.system) / 1000)];
}
const report = [];
for (const compact of [false, true]) {
  const n = counts[Number(compact)];
  const atlasView = atlas.terrainHeights(compact, n);
  const copy = Buffer.from(bytes(atlasView));
  const mount = () => new MacroContinentTerrain(look, false, compact);
  // A bad response or early constructor must fall back to the original grid.
  const invalid = prime(compact);
  await nextTask();
  if (!compact) latest.onmessage({data: { xyz: new Float32Array(0) }});
  const [sync, syncCpuMs] = cpu(mount);
  await invalid;
  assert.ok(latest.stopped);
  const stale = latest;
  const pending = prime(compact);
  assert.equal(pending, prime(compact));
  await nextTask();
  const current = latest;
  assert.notEqual(current, stale);
  stale.onmessage({data: null});
  assert.equal(current.stopped, false);
  assert.equal(current.input.heights.length, n);
  const sentinels = current.input.heights.filter(Number.isNaN).length;
  assert.ok(sentinels > 0);
  const [result, workerCpuMs] = cpu(() => current.compute());
  await pending;
  stale.onmessage({data: { ...result, coast: new Uint8Array(n) }});
  await prime(compact);
  assert.equal(latest, current);
  assert.ok(bytes(atlasView).equals(copy), 'atlas was modified or detached');
  const [prepared, mountCpuMs] = cpu(mount);
  const a = sync.group.children[0].geometry, b = prepared.group.children[0].geometry;
  assert.equal(b.isPlaneGeometry ?? b.type, a.isPlaneGeometry ?? a.type);
  assert.deepEqual(a.parameters, b.parameters);
  assert.equal(prepared.group.children.length, sync.group.children.length);
  const bindings = {position:'xyz', normal:'normals', uv:'uv', aCoast:'coast', aGorgeWetness:'wetness'};
  for (const [key, name] of Object.entries(bindings)) {
    const av = a.getAttribute(key), bv = b.getAttribute(key);
    assert.equal(bv.array, result[name], key + ' was recomputed or copied');
    assert.equal(av.itemSize, bv.itemSize);
    assert.equal(av.normalized, bv.normalized);
    assert.ok(bytes(av.array).equals(bytes(bv.array)), key + ' changed');
  }
  assert.ok(bytes(a.index.array).equals(bytes(b.index.array)), 'sector indices changed');
  assert.ok(result.xyz.every(Number.isFinite));
  assert.ok(result.normals.every(Number.isFinite));
  // Sample the actual displaced Float32 mesh axes in both quality modes.
  const {widthSegments: cols, heightSegments: rows} = b.parameters;
  checkAxis(Float64Array.from({length:cols + 1}, (_, i) => result.xyz[3*i]));
  checkAxis(Float64Array.from({length:rows + 1}, (_, j) => result.xyz[3*j*(cols + 1) + 2]));
  report.push({compact, vertices:n, sentinels, syncCpuMs, workerCpuMs, mountCpuMs,
    transferredBytes:Object.values(result).reduce((total, a) => total + a.byteLength, 0)});
  sync.dispose();
  prepared.dispose();
  const next = prime(compact);
  await nextTask();
  assert.notEqual(latest, current, 'transferred buffers must be consumed once');
  cancel();
  await next;
}

// The ridge job shares the worker module, but has independent lifetime and
// output. A superseded job must not supply a grid to a later world.
const ridge = await load('sunlitEscarpment');
class RidgePort extends Port {
  postMessage(payload) {
    assert.ok(payload.ridge && payload.terraces.length > 0);
    this.input = structuredClone(payload);
  }
}
globalThis.Worker = RidgePort;
ridge.primeEscarpment();
const late = latest;
ridge.primeEscarpment();
assert.equal(latest,late);
ridge.cancelEscarpment();
assert.ok(late.stopped);
ridge.primeEscarpment();
const live = latest;
assert.notEqual(live,late);
late.onmessage({data:undefined});
assert.equal(live.stopped,false);
let grid;
self.postMessage = (buffers,{transfer}) => {
  assert.equal(transfer.length,4);
  grid = structuredClone(buffers,{transfer});
  assert.ok(Object.values(buffers).every(b => b.byteLength === 0));
};
const [,ridgeWorkerMs] = cpu(() => self.onmessage({data:live.input}));
live.onmessage({data:grid});
assert.ok(live.stopped);
const [ready,ridgeMountMs] = cpu(() => ridge.assembleSunlitEscarpment().next());
assert.ok(ready.done);
const built = ready.value;
assert.equal(built.mesh.geometry.attributes.position.array, grid.positions);
assert.equal(built.mesh.geometry.attributes.ridgePocket.array, grid.shelter);
assert.equal(built.mesh.geometry.attributes.normal.array, grid.normals);
assert.equal(built.mesh.geometry.index.array, grid.indices);
assert.equal(grid.positions.length, 321*73*3);
assert.equal(grid.indices.length, 320*72*6);
ridge.primeEscarpment();
latest.onmessage({data:{...grid,indices:new Uint16Array()}});
assert.ok(latest.stopped);
const fallback = ridge.assembleSunlitEscarpment();
let step = fallback.next(), slices = 0;
while (!step.done) { slices++; step = fallback.next(); }
assert.ok(slices >= 72);
const copy = step.value.mesh.geometry;
copy.computeVertexNormals(); // Independent Three.js normal reconstruction.
for (const k of ['position','ridgePocket','normal']) {
  assert.ok(bytes(copy.attributes[k].array).equals(bytes(built.mesh.geometry.attributes[k].array)),k);
}
assert.ok(bytes(copy.index.array).equals(bytes(grid.indices)));
assert.ok(grid.positions.every(Number.isFinite) && grid.shelter.every(Number.isFinite));
built.dispose();
step.value.dispose();
ridge.primeEscarpment();
const partial = ridge.assembleSunlitEscarpment();
assert.equal(partial.next().done,false);
assert.ok(latest.stopped);
partial.return();
assert.ok(partial.next().done);
const ridgeReport = {vertices:grid.positions.length/3, faces:grid.indices.length/3, slices, ridgeWorkerMs, ridgeMountMs};
console.log(JSON.stringify({status:'pass', workerModules, axisChecks, atlas:process.argv[2] ? 'production' : 'synthetic', report, ridgeReport}));
