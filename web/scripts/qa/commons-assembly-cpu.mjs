// From web: node --single-threaded scripts/qa/commons-assembly-cpu.mjs
// No renderer or server. Compare both entry points with the original synchronous
// settlement meshes, contact surfaces and prop order, then cancel midway.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
      return next(id, context);
    }
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) {
      return { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(new URL(url), 'utf8') };
    }
    if (!url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const { AdventureCommons } = await import('@/world/render/AdventureCommons');
const { CampPaving } = await import('@/world/render/CampPaving');
const { sampleContinentHeight } = await import('@/world/render/macroTerrain');
const { ADVENTURE_CAMPS } = await import('@/world/render/adventureLocations');
const { CAMP_HOMES, LANDING } = await import('@/world/render/lodgeSites');
const { furnishLodge } = await import('@/world/render/lodgeRoom');

// Ignore generated UUIDs. Hash typed buffers in draw order, including attributes
// used only by the custom wood, paving, room and garden shaders.
function signature(camp, overrides) {
  const sha = createHash('sha256'), lane = createHash('sha256'), ids = new Map();
  const emit = value => sha.update(JSON.stringify(value));
  let count = 0, vertices = 0, triangles = 0;
  camp.group.updateMatrixWorld(true);
  camp.group.traverse(node => {
    emit([node.name, node.type, node.children.length, node.matrixWorld.toArray(), node.userData.dynamicMatrix]);
    if (!node.isMesh) return;
    const g = overrides?.get(node.geometry) ?? node.geometry, m = node.material;
    if (!ids.has(m)) ids.set(m, ids.size);
    emit([node.castShadow, node.receiveShadow, ids.get(m), m.type, m.vertexColors, m.side, m.transparent,
      m.color?.getHexString(), g.boundingSphere?.center.toArray(), g.boundingSphere?.radius]);
    for (const [name, a] of Object.entries({ ...g.attributes, index: g.index })) {
      if (!a) continue;
      emit([name, a.array.constructor.name, a.itemSize, a.normalized, a.count]);
      sha.update(new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength));
    }
    count++;
    vertices += g.attributes.position.count;
    triangles += (g.index?.count ?? g.attributes.position.count) / 3;
  });
  emit([camp.obstacles, camp.paving]);
  let samples = 0;
  for (const { x, z } of Object.values(ADVENTURE_CAMPS)) {
    for (let i = -10; i <= 10; ++i) for (let j = -64; j <= 64; ++j) {
      const height = camp.lane.heightAt(x + i * .25, z + j * .25, 0);
      lane.update(new Uint8Array(Float64Array.of(height).buffer));
      ++samples;
    }
  }
  return { count, vertices, triangles, materials: ids.size, obstacles: camp.obstacles.length,
    paving: camp.paving.length, samples, hash: sha.digest('hex'), lane: lane.digest('hex') };
}

// Observe local resources after module initialization. Module-wide shared
// templates already exist and must remain usable after a cancelled build.
function cancellation(stop, failAt = 0) {
  const geometries = new Set(), materials = new Set(), released = new Set();
  const gp = THREE.BufferGeometry.prototype, mp = THREE.Material.prototype;
  const { setAttribute, dispose: freeGeometry } = gp;
  const { setValues, dispose: freeMaterial } = mp;
  const freed = obj => {
    assert.ok(!released.has(obj), 'resource disposed twice');
    released.add(obj);
  };
  gp.setAttribute = function (...args) {
    geometries.add(this);
    return setAttribute.apply(this, args);
  };
  mp.setValues = function (...args) {
    materials.add(this);
    return setValues.apply(this, args);
  };
  gp.dispose = function () { freed(this); freeGeometry.call(this); };
  mp.dispose = function () { freed(this); freeMaterial.call(this); };
  let samples = 0;
  const ground = (x, z) => {
    if (++samples === failAt) throw new Error('interrupted terrain sample');
    return sampleContinentHeight(x, z);
  };
  try {
    const steps = AdventureCommons.assemble(ground);
    if (failAt) {
      assert.throws(() => { while (!steps.next().done) {} }, /interrupted terrain sample/);
    } else {
      for (let i = 0; i < stop; ++i) assert.ok(!steps.next().done);
      assert.deepEqual(steps.return(), { value: undefined, done: true });
    }
    assert.ok(steps.next().done);
    assert.ok(steps.return().done);
    for (const resource of [...geometries, ...materials]) {
      assert.ok(released.has(resource), 'leaked ' + resource.type + ' at step ' + stop);
    }
    if (stop) assert.ok(materials.size > 0);
    return { step: stop, failAt, geometries: geometries.size, materials: materials.size, releases: released.size };
  } finally {
    gp.setAttribute = setAttribute;
    gp.dispose = freeGeometry;
    mp.setValues = setValues;
    mp.dispose = freeMaterial;
  }
}

// Before and after extending the exposed footings. The comparison below
// reconstructs the old buffers from the live draws, including bounds.
const originals = [
  '432f8b70c35b6599378960c56dd3b59908249204cc199e502339c7abee374fda',
  '02654372566664dd9035808ce206315ce73d0129309581b373ee88814ff56458',
];
const beforeRims = [
  '75b6ae65caa4b9e2064629730e51ace160bb9abc8a0f79c8a9d73df77a889672',
  '7fc6747a5ab582547ec131a8a4527d2d4879d5a11664fc2b700d6d76cb353d7d',
];
const beforeWindows = [
  'fd6f01792324dcfa2008c6ccb41245d24fcacee4e00cb59314e25078cf81c9ad',
  '677f2b2e5bfb44684e365d80f8b677430ded0e032e9b25f4f7b2b18674f842cd',
];
const current = [
  '66f34f70a8c4ed5065708322cdd5c97afe33f14bee58660ab712ddb6a71fdf50',
  '2ac5523033e1d6ad738833e2a83a44db9989245ab5da7e5520bab97d1989e925',
];
const walkways = '36e3b94f695a39f2d68273d9672ba73de54ebc6d3d35972510d76fc3b7616b09';

// Select the standard window on the same nursery, at its original site.
// The shared source of the three boxes is still used by the other lodges.
function plainWindows(compact) {
  const index = CAMP_HOMES.findIndex(home => home.id === 'sector-start-nest');
  assert.ok(index >= 0);
  const site = CAMP_HOMES[index];
  CAMP_HOMES[index] = { ...site, id: 'plain-window-reference' };
  try { return new AdventureCommons(sampleContinentHeight, compact); }
  finally { CAMP_HOMES[index] = site; }
}

// Restore only the two side rings between the four sole and four table
// triangles. Every original UV, cap and measured foot height stays live.
function untreatedCamp(compact) {
  const lay = CampPaving.prototype.lay;
  let count = 0;
  CampPaving.prototype.lay = function (slab, top) {
    const sides = ['position', 'normal', 'color'].map(key => slab.attributes[key].array.subarray(12*3, 84*3));
    const original = sides.map(a => a.slice());
    lay.call(this, slab, top);
    sides.forEach((a, i) => a.set(original[i]));
    count++;
  };
  try {
    const camp = plainWindows(compact);
    assert.equal(count, 3 * 51);
    return camp;
  } finally { CampPaving.prototype.lay = lay; }
}

// Only the core height changes. All dressed courses, UVs along the long
// axis, pigments, normals, plan and index data retain their original bytes.
const cube = new THREE.BoxGeometry();
const f32 = Math.fround;
function restoreCore(g, start, site, bottom, bed) {
  const { position, room, grain } = g.attributes;
  const unit = cube.attributes.position;
  assert.ok(site.d > site.half && -bed < site.d * 2, 'unexpected core grain axis');
  for (let j = 0; j < unit.count; j++) {
    const i = start + j;
    const x = unit.getX(j) * (site.half * 2 + .34);
    for (const depth of [bed, bottom]) {
      const y = (depth - .24) / 2;
      const py = unit.getY(j) * (-depth - .24);
      const local = y + py, texture = x + py + .48 * Math.sin(y * 3);
      if (depth === bed) {
        assert.ok(room.getY(i) === f32(local) && position.getY(i) === f32(site.floor + local) &&
          grain.getY(i) === f32(texture), 'unexpected core profile');
      } else {
        room.setY(i, local);
        position.setY(i, site.floor + local);
        grain.setY(i, texture);
      }
    }
  }
}

// Two sloping stone tops and two side returns use the same 16 vertices
// and 24 indices as the four previously buried support undersides.
function checkToe(g, site, start, bottom) {
  const { room, position, grain, normal, ink, plan } = g.attributes;
  const { porch: p, foot, floor, apron, stairRun } = site;
  const lo = foot - .032, hi = foot + 1.25;
  const point = (x, z, low = false) => [x, low ? bottom : floor -
    (z - site.d - LANDING) / stairRun * (floor - apron) - floor, z];
  const vertices = [
    point(-p,lo), point(-p,hi), point(0,hi), point(0,lo),
    point(0,lo), point(0,hi), point(p,hi), point(p,lo),
    point(-p,lo), point(-p,lo,true), point(-p,hi,true), point(-p,hi),
    point(p,hi), point(p,hi,true), point(p,lo,true), point(p,lo),
  ];
  const up = new THREE.Vector3(0, 1, (floor - apron) / stairRun).normalize();
  const stone = new THREE.Color('#dac7ab'), dark = new THREE.Color('#8c7266');
  const check = (a, i, ...expected) => {
    assert.ok(expected.every((v, j) => a.array[i * a.itemSize + j] === f32(v)), 'unexpected stair toe');
  };
  vertices.forEach(([x,y,z], j) => {
    const i = start + j, top = j < 8, color = top ? stone : dark;
    const [wx, wz] = site.at(x,z);
    check(room, i, x,y,z);
    check(position, i, wx, floor+y, wz);
    check(normal, i, top ? 0 : j < 12 ? -1 : 1, top ? up.y : 0, top ? up.z : 0);
    check(grain, i, x+z, y+.31*z);
    check(plan, i, site.half, site.d, site.yaw);
    check(ink, i, color.r, color.g, color.b, top ? 5 : 6);
  });
}

function restoreSteps(g, base, site, bottom) {
  assert.equal(site.steps, 3);
  assert.equal(site.runout, 1.25);
  const reference = furnishLodge({ ...site, runout: 0 });
  try {
    // Locate the first support by its top-right corner, independently of
    // the number of dressed stone courses preceding it in the room.
    const room = reference.attributes.room;
    let start = 0;
    while (start < room.count && !(room.getX(start) === f32(site.porch - .05) &&
      room.getY(start) === f32(-.07) && room.getZ(start) > site.d)) ++start;
    assert.ok(start < room.count, 'missing landing support');
    const first = base + start;
    const toe = first + 4 * 68;
    checkToe(g, site, toe, bottom);
    // Each old row was one 24-vertex support and two 24-vertex treads.
    // Only the four vertices at offsets 12..15 may be absent from it.
    for (const [key, attr] of Object.entries(g.attributes)) {
      const source = reference.attributes[key], n = attr.itemSize;
      const span = (a, i, count) => a.array.subarray(n*i, n*(i+count));
      for (let j = 0; j < 4; ++j) {
        const old = start + 72*j, now = first + 68*j;
        assert.deepEqual(span(attr, now, 12), span(source, old, 12), 'altered support');
        assert.deepEqual(span(attr, now+12, 56), span(source, old+16, 56), 'altered step');
      }
      attr.array.set(span(source, start, 4*72), n*first);
    }
    const index = g.index.array;
    const offset = index.findIndex(v => v >= first);
    const oldOffset = reference.index.array.findIndex(v => v >= start);
    assert.ok(offset >= 0 && oldOffset >= 0);
    const box = [0,2,1,2,3,1], panel = [0,1,2,0,2,3];
    for (let j = 0; j < 4*108; ++j) {
      const v = first + 4*Math.floor(j/6);
      assert.equal(index[offset+j], v + (v < toe ? box : panel)[j%6], 'altered step topology');
      index[offset+j] = base + reference.index.getX(oldOffset+j);
    }
    return { toe, first };
  } finally { reference.dispose(); }
}

function beforeFootings(camp) {
  const overrides = new Map(), anchors = [];
  let cores = 0;
  try {
    camp.group.traverse(node => {
      const live = node.geometry;
      if (!live?.attributes.room) return;
      const homes = CAMP_HOMES.filter(site => node.parent.name === 'camp-' + site.sector);
      if (!homes.length) return;
      const g = live.clone();
      overrides.set(live, g);
      g.computeBoundingSphere();
      assert.ok(g.boundingSphere.equals(live.boundingSphere), 'stale room bounds');
      for (const site of homes) {
        const { low, floor, apron, half, d } = site;
        const plan = g.attributes.plan;
        let start = 0;
        while (start < plan.count && (plan.getX(start) !== f32(half) || plan.getY(start) !== f32(d))) ++start;
        assert.ok(start < plan.count, 'missing room');
        const bottom = Math.min(-1.06, low-floor-.52, apron-floor-.90);
        const bed = Math.min(bottom, low-floor-.90);
        if (f32(bed) !== f32(bottom)) {
          restoreCore(g, start, site, bottom, bed);
          cores++;
        }
        if (site.runout) {
          assert.ok(site.use === 'routes' && site.sector !== 'sector-start');
          anchors.push({ live, start, ...restoreSteps(g, start, site, bottom) });
        }
      }
      g.computeBoundingSphere();
    });
    assert.equal(overrides.size, 3);
    assert.equal(cores, 5);
    assert.equal(anchors.length, 2);
    return { prior: signature(camp, overrides), anchors };
  } finally {
    for (const g of overrides.values()) g.dispose();
  }
}

// Exercise both the changed range and untouched data beyond it. Restore
// every injected fault before testing the next one or updating animation.
function rejectDrift(camp, { live, start, first, toe }, original) {
  const alter = (attr, i, test) => {
    const old = attr.getY(i);
    try { attr.setY(i, old+.025); test(); }
    finally { attr.setY(i, old); }
  };
  const reject = pattern => () => assert.throws(() => beforeFootings(camp), pattern);
  alter(live.attributes.room, start+1, reject(/unexpected core profile/));
  alter(live.attributes.room, first+22, reject(/altered step/));
  alter(live.attributes.room, toe+1, reject(/unexpected stair toe/));
  alter(live.attributes.ink, toe+16, () => assert.notEqual(beforeFootings(camp).prior.hash, original));
}

function timed(compact) {
  const it = AdventureCommons.assemble(sampleContinentHeight, compact);
  const durations = [];
  let result;
  const start = performance.now();
  do {
    const t = performance.now();
    result = it.next();
    durations.push(performance.now() - t);
  } while (!result.done);
  const totalMs = performance.now() - start;
  durations.sort((a, b) => a - b);
  const percentile = fraction => durations[Math.ceil(durations.length * fraction) - 1];
  return {
    instance: result.value,
    stats: { compact, steps: durations.length, totalMs, p99Ms: percentile(.99),
      maxMs: durations.at(-1), over1p2ms: durations.filter(t => t > 1.2).length },
  };
}

const report = [];
for (const compact of [false, true]) {
  const { instance, stats } = timed(compact);
  assert.ok(instance instanceof AdventureCommons);
  const data = signature(instance);
  const mode = Number(compact);
  assert.equal(data.hash, current[mode]);
  assert.equal(data.lane, walkways);
  const plain = plainWindows(compact);
  try { assert.deepEqual(signature(plain), { ...data, hash: beforeWindows[mode] }); }
  finally { plain.dispose(); }
  const untreated = untreatedCamp(compact);
  try {
    assert.deepEqual(signature(untreated), { ...data, hash: beforeRims[mode] });
    const { prior, anchors } = beforeFootings(untreated);
    assert.deepEqual(prior, { ...data, hash: originals[mode] });
    rejectDrift(untreated, anchors[0], originals[mode]);
    assert.deepEqual(signature(untreated), { ...data, hash: beforeRims[mode] });
  } finally { untreated.dispose(); }
  assert.deepEqual(signature(instance), data);
  const sync = new AdventureCommons(sampleContinentHeight, compact);
  assert.deepEqual(signature(sync), data);
  const all = { isSphereVisible: () => true };
  for (const model of [instance, sync]) model.update(all, compact, .5);
  assert.deepEqual(signature(instance), signature(sync));
  for (const model of [instance, sync]) {
    model.dispose();
    model.dispose();
    assert.equal(model.group.children.length, 0);
  }
  const warm = timed(compact);
  assert.deepEqual(signature(warm.instance), data);
  warm.instance.dispose();
  report.push({ ...data, cold: stats, warm: warm.stats });
}
const end = report[0].cold.steps - 1;
const stops = [0, 1, 9, 30, 180, .17 * end, .27 * end, .42 * end, .96 * end, .99 * end, end];
const checks = stops.map(stop => cancellation(Math.floor(stop)));
checks.push(cancellation(0, 14));
console.log(JSON.stringify({ status: 'PASS', report, historical: 6, rejectedChanges: 8,
  cancellations: checks.length - 1, injectedErrors: 1,
  releases: checks.reduce((sum, c) => sum + c.releases, 0) }));
