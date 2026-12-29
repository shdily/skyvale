// CPU-only. Run from web with node --single-threaded scripts/qa/settlement-residents.mjs.
// Use production district transfer data and real Three skeletons. The recording
// upload callback measures allocations, not GPU time or pixel output.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(context.parentURL?.startsWith(src.href) && id.startsWith('.'))) return next(id, context);
    const file = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (existsSync(new URL(file.href + '.ts'))) file.pathname += '.ts';
    return { url: file.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    const source = url.endsWith('.json') ? 'export default ' + text :
      stripTypeScriptTypes(text, { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});

const { FrameStream, STREAM_BUDGET_MS } = await import('@/scene3d/manager/FrameStream');
const { Settlements } = await import('@/world/render/Settlements');
const { buildDistrictPacket } = await import('@/world/render/districtPacket');
const { citizenFeet, merchants, courtiers } = await import('@/world/render/citizens');
const { StreetCrowd } = await import('@/world/render/streetCrowd');
const { prepareResidents } = await import('@/world/nodes/art/residentMesh');
const total = merchants.length + courtiers.length;
assert.deepEqual([merchants.length, courtiers.length, STREAM_BUDGET_MS], [38, 24, 1.2]);

const clock = globalThis.performance;
const callbacks = new Map();
let serial = 0;
globalThis.requestAnimationFrame = fn => { callbacks.set(++serial, fn); return serial; };
globalThis.cancelAnimationFrame = token => callbacks.delete(token);
const measure = cb => {
  const start = clock.now();
  cb();
  return +(clock.now() - start).toFixed(3);
};
const describe = values => {
  const sorted = values.slice().sort((a, b) => a-b);
  return { median: sorted[Math.floor(sorted.length*.5)], p95: sorted[Math.floor(sorted.length*.95)],
    max: sorted.at(-1), overBudget: sorted.filter(v => v > STREAM_BUDGET_MS).length };
};

async function exercise(low) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true,
    value: { deviceMemory: low ? 4 : 8, hardwareConcurrency: 8 } });
  await prepareResidents();
  const requests = [];
  globalThis.Worker = class {
    postMessage({kind, compact, packed}) {
      requests.push(() => {
        const { packet, transfer } = buildDistrictPacket(kind, compact, packed);
        this.onmessage({ data: structuredClone(packet, { transfer }) });
      });
    }
    terminate() {}
  };
  const stream = new FrameStream();
  const live = new Set(), initialized = new Set();
  let current = new Set(), uploads = 0, peak = 0, frameUploads = 0, peakBytes = 0;
  const renderer = {
    initTexture(texture) {
      assert.ok(texture.isDataTexture);
      assert.equal(texture.image.data.byteLength, 1024);
      assert.ok(!current.has(texture), 'duplicate upload to the same GL context');
      current.add(texture);
      if (!initialized.has(texture)) {
        initialized.add(texture);
        live.add(texture);
        texture.addEventListener('dispose', () => assert.ok(live.delete(texture), 'double dispose'));
      }
      assert.ok(live.has(texture));
      peakBytes = Math.max(peakBytes, live.size * texture.image.data.byteLength);
      frameUploads++;
      uploads++;
    },
  };
  const towns = new Settlements(low, undefined, stream, undefined, undefined, t => renderer.initTexture(t));
  assert.equal(towns.retainScenery, !low);
  stream.begin();
  for (const reply of requests) reply();
  delete globalThis.Worker;
  // Clock a reproducible scheduler workload separately from real wall-clock measurements.
  let simulated = 0;
  const approach = [];
  globalThis.performance = { now: () => (simulated += .06) };
  const tick = () => {
    const requests = [...callbacks.values()];
    callbacks.clear();
    frameUploads = 0;
    const start = simulated;
    for (const fn of requests) fn(start);
    const budget = simulated-start;
    // At most one clock quantization interval at each edge of the measured slice.
    assert.ok(budget <= STREAM_BUDGET_MS + .12 + 1e-6, 'shared stream budget ' + budget);
    peak = Math.max(peak, frameUploads);
    assert.ok(frameUploads <= 2);
  };
  function drain() {
    let count = 0;
    while (callbacks.size) { tick(); assert.ok(++count < 2000); }
  }
  drain();
  assert.equal(stream.preparing, false);
  assert.equal(uploads, total);
  assert.equal(towns.group.children.length, 0);
  assert.equal(peakBytes, 63488);
  const rigs = towns.regions.flatMap(r => [...r.rigs]);
  assert.equal(rigs.length, total);
  const birds = towns.regions.flatMap(r => r.standby.familiars.filter(Boolean));
  assert.equal(birds.length, 8);
  assert.equal(new Set(birds.map(b => b.geometry)).size, 1);
  assert.equal(new Set(birds.map(b => b.material)).size, 1);
  assert.equal(new Set(birds.map(b => b.morphTargetInfluences)).size, birds.length);
  let birdDisposals = 0;
  birds[0].geometry.addEventListener('dispose', () => birdDisposals++);
  birds[0].material.addEventListener('dispose', () => birdDisposals++);
  // Interrupt a restore, then supersede the unfinished queue on the next context.
  current = new Set();
  towns.restoreResidentTextures();
  assert.ok(stream.preparing);
  tick();
  stream.setContextLost(true);
  const stopped = uploads;
  tick();
  assert.equal(stopped, uploads);
  current = new Set();
  stream.setContextLost(false);
  towns.restoreResidentTextures();
  drain();
  assert.equal(uploads - stopped, total);
  assert.equal(stream.preparing, false);
  globalThis.performance = clock;
  const results = [];
  for (const region of towns.regions) {
    const { site, crowd } = region;
    const first = region.standby;
    const expected = site.id === 'bell-market' ? merchants : courtiers;
    const walkers = crowd.people.filter(a => a.person.errand);
    const feet = new Vector3();
    const update = (distance, dt = .016) => {
      feet.set(site.x + site.halfX + distance, site.y, site.z);
      towns.update(feet, dt, false);
    };
    const count = () => assert.equal(region.people.group.children.length,
      expected.length + expected.filter(p => p.errand?.familiar).length);
    assert.equal(crowd.time, 0);
    assert.deepEqual(crowd, new StreetCrowd(expected), 'offstage poses must not advance the simulation');
    assert.ok(walkers.every(a => citizenFeet(a.person) === a.person));
    assert.ok(first.ready);
    update(66);
    assert.equal(region.people, null);
    const firstMs = measure(() => update(65.99));
    assert.equal(region.people, first);
    count();
    assert.ok(walkers.every(a => citizenFeet(a.person) === a));
    const returns = [], active = [];
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < 12; i++) active.push(measure(() => update(0)));
      const previous = region.people;
      const time = crowd.time;
      const snapshot = structuredClone(crowd.people);
      update(116, 0);
      assert.equal(previous, region.people);
      update(116.01);
      assert.equal(region.people, null);
      assert.equal(previous.group.parent, null);
      assert.ok(walkers.every(a => citizenFeet(a.person) === a.person));
      if (low) {
        assert.equal(region.standby, null);
        assert.ok(previous.people.every(m => !m.skeleton.boneTexture));
        if (pass === 0) {
          update(115);
          tick();
          const partial = region.standby;
          assert.ok(partial.people.length > 0 && partial.people.length <= 2);
          update(117);
          drain();
          assert.equal(region.standby, null);
          assert.ok(partial.people.every(m => !m.skeleton.boneTexture));
        }
      } else assert.equal(previous, region.standby);
      const before = uploads;
      const start = initialized.size;
      for (let i = 0; i < 40; ++i) {
        update(115.95 - 1.24 * i, .05);
        const n = region.standby?.people.length ?? 0;
        const working = callbacks.size > 0;
        const dt = measure(tick);
        if (low && working) approach.push(dt);
        assert.equal(region.people, null);
        assert.ok((region.standby?.people.length ?? 0) - n <= 2);
      }
      assert.equal(region.standby.ready, true);
      assert.equal(initialized.size - start, low ? expected.length : 0);
      assert.equal(uploads - before, low ? expected.length : 0);
      assert.equal(crowd.time, time);
      assert.deepEqual(crowd.people, snapshot);
      returns.push(measure(() => update(65.99)));
      count();
      assert.equal(region.people.crowd, crowd);
      assert.equal(region.people === previous, !low);
      assert.ok(region.people.people.every((m,i) => m === previous.people[i]));
      assert.equal(crowd.time, time + .016);
      for (const [i, actor] of crowd.people.entries()) {
        const prev = snapshot[i];
        assert.equal(actor.person.id, prev.person.id);
        assert.ok(actor.stride >= prev.stride);
        assert.ok(Math.hypot(actor.x - prev.x, actor.z - prev.z) <= .016 * 3.45 + 1e-8);
      }
      assert.ok(walkers.every(a => citizenFeet(a.person) === a));
      for (const model of region.people.people) {
        const p = crowd.people.find(a => a.person.id === model.userData.citizenId);
        assert.equal(model.visible, (p.x-feet.x)**2 + (p.z-feet.z)**2 < (low ? 70 : 106)**2);
      }
    }
    results.push({ id: site.id, firstMs, returnMs: describe(returns), activeMs: describe(active) });
  }
  // A warp finishes the very same incomplete crowd. Disposal also cancels a queued restore.
  if (low) {
    const r = towns.regions[1], { x, halfX, y, z } = r.site;
    const update = d => towns.update(new Vector3(x+halfX+d, y, z), .016, false);
    update(120);
    update(112);
    tick();
    const firstRig = r.standby.people[0];
    update(0);
    assert.equal(r.people.people[0], firstRig);
    assert.equal(r.people.people.length, courtiers.length);
  }
  current = new Set();
  towns.restoreResidentTextures();
  tick();
  towns.dispose();
  stream.dispose();
  assert.equal(callbacks.size, 0);
  assert.equal(live.size, 0);
  assert.equal(birdDisposals, 2);
  assert.ok(rigs.every(m => !m.parent && !m.skeleton.boneTexture));
  assert.ok(towns.regions.every(r => !r.rigs.length && !r.people && !r.standby && !r.crowd));
  assert.equal(towns.pendingRigs.size, 0);
  assert.ok(peakBytes <= 63488);
  console.log({ low, uploads, peakPerFrame: peak, peakBytes, released: initialized.size });
  if (low) console.log('resident preparation', approach.length, describe(approach));
  for (const result of results) console.log(result);
}

await exercise(false);
await exercise(true);
console.log('PASS resident staging, approach, warp, progression, restore and cleanup');
