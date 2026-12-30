// From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/pink-rules.mjs
// Synthetic dates and save records only. No clock, browser storage or renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as THREE from 'three';

function load(name, imports = {}) {
  const fileName = name + '.ts';
  const source = readFileSync(new URL('../../src/world/festival/' + fileName, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, id => {
    assert(Object.hasOwn(imports, id), 'Unexpected dependency ' + id);
    return imports[id];
  });
  return exports;
}

const rules = load('pinkRules');
const { readDates, openAt, progressKey, restoreProgress, hasSeal, stampCount, goalFor, nearestSite,
  sites, shops, bouquets, wishes, trail, DRUM, DANCE, PRINCE, FOUNTAIN, GATE,
  CANAL, POST, CAROUSEL, MOON, PALACE, HALL_GATE, BALL, THRONE, WEST, EAST } = rules;
const travel = load('pinkTravel', { './pinkRules': rules });
const { pinkTravel } = travel;
const gardens = [CANAL, POST, CAROUSEL, MOON];
const interior = [HALL_GATE, BALL, THRONE, WEST, EAST];
const outside = sites.slice(0, HALL_GATE);
const report = { rejectedWindows: 0, saves: 0, masks: 0, goals: 0, volleys: 0, radii: 0, reachable: 0 };

const schedule = { enabled: true, startsAt: '2030-12-31T19:30:00+08:00',
  midnight: '2031-01-01T00:00+08:00', endsAt: '2031-01-01T03:30:00.015+08:00' };
const dates = readDates(schedule);
assert.deepEqual(dates, { start: Date.UTC(2030, 11, 31, 11, 30), peak: Date.UTC(2030, 11, 31, 16),
  end: Date.UTC(2030, 11, 31, 19, 30, 0, 15) });
assert.deepEqual(readDates({ enabled: true, startsAt: '2030-12-31T11:30Z',
  midnight: '2030-12-31T10:30:00-05:30', endsAt: '2030-12-31T19:30:00.015Z' }), dates);
for (const [now, expected] of [[dates.start - 1, false], [dates.start, true], [dates.peak - 1, true],
  [dates.peak, true], [dates.peak + 1, true], [dates.end - 1, true], [dates.end, false],
  [dates.end + 1, false], [NaN, false]]) assert.equal(openAt(dates, now), expected);
assert.equal(openAt(null, dates.peak), false);

function rejectWindow(input) {
  assert.equal(readDates(input), null, JSON.stringify(input));
  report.rejectedWindows++;
}
for (const bad of [null, '', [], {}, false, 42]) rejectWindow(bad);
for (const enabled of [undefined, 'true', 1, false]) rejectWindow({ ...schedule, enabled });
for (const key of ['startsAt', 'midnight', 'endsAt']) {
  for (const invalid of [undefined, null, dates.peak, {}, '2031-01-01', '2031-01-01T00:00',
    '2031-01-01T00:00:60Z', '2031-01-01T00:00+08', '2031-01-01T00:00+00:60']) {
    rejectWindow({ ...schedule, [key]: invalid });
  }
}
for (const change of [{ startsAt: schedule.midnight }, { endsAt: schedule.midnight },
  { startsAt: schedule.endsAt }, { midnight: schedule.endsAt }, { midnight: '2031-01-01T00:00-03:00' }]) {
  rejectWindow({ ...schedule, ...change });
}
// Invalid calendar days can be silently rolled forward by Date.parse.
// Surround each candidate with a valid interval so ordering cannot hide it.
const feb = year => ({ enabled: true, startsAt: year + '-02-26T12:00Z',
  midnight: year + '-02-29T00:00+08:00', endsAt: year + '-03-04T00:00Z' });
assert.equal(readDates(feb(2028)).peak, Date.UTC(2028, 1, 28, 16));
for (const year of [2027, 2100]) rejectWindow(feb(year));
for (const day of ['2028-02-30', '2028-02-31']) rejectWindow({ ...feb(2028), midnight: day + 'T00:00Z' });
rejectWindow({ ...feb(2028), midnight: '2028-02-28T24:00Z' });

const empty = { clues: 0, flower: -1, wish: -1, stamps: 0, cheered: false, blessed: false, crowned: false, lit: 0 };
const complete = { clues: 3, flower: 2, wish: 1, stamps: 255, cheered: true, blessed: true, crowned: true, lit: 15 };
function restore(record) {
  const p = restoreProgress(JSON.stringify(record));
  assert.deepEqual(restoreProgress(JSON.stringify(p)), p, 'Reload changed normalized progress');
  report.saves++;
  return p;
}
const seasons = [dates.peak, Date.UTC(2031, 11, 31, 16)];
const keys = seasons.flatMap(peak => [progressKey(false, peak), progressKey(true, peak)]);
assert.equal(new Set(keys).size, 4);
const storage = new Map([[keys[0], JSON.stringify(complete)], [keys[1], '{"clues":2}']]);
const read = (preview, peak) => restoreProgress(storage.get(progressKey(preview, peak)) ?? null);
assert.deepEqual(read(false, dates.peak), complete);
assert.deepEqual(read(true, dates.peak), { ...empty, clues: 2 });
for (const preview of [true, false]) assert.deepEqual(read(preview, seasons[1]), empty);
read(false, dates.peak).stamps = 0;
assert.deepEqual(read(false, dates.peak), complete);

assert.equal(trail.length, 3);
assert.equal(new Set(trail.map(p => p.name)).size, 3);
for (const [i, clue] of trail.entries()) {
  assert(clue.hint && Number.isFinite(clue.x + clue.z));
  assert.doesNotMatch(clue.name + clue.hint, /城堡|王子|传送门|加冕/);
  for (const b of trail.slice(i + 1)) assert(Math.hypot(clue.x - b.x, clue.z - b.z) > 9.6);
}
for (const raw of [null, '', '{', 'null', 'false', '[]', '{"clues":3,', '{"__proto__":{"clues":3}}']) {
  assert.deepEqual(restoreProgress(raw), empty);
}
for (const clues of [undefined, null, '3', true, [], -1, 0, 1.5, 4, 256]) {
  assert.deepEqual(restore({ ...complete, clues }), empty);
}
for (const clues of [1, 2]) assert.deepEqual(restore({ ...complete, clues }), { ...empty, clues });
assert.deepEqual(restore({ clues: 3 }), { ...empty, clues: 3 });
assert.deepEqual(restore(complete), complete);
const danced = { ...complete, river: 1, letter: 2, danced: true };
assert.deepEqual(restore(danced), danced);
assert.equal(restore({ ...danced, stamps: 3, blessed: false, lit: 0 }).danced, true);
for (const invalid of [null, false, 0, 1, 'true', [], {}]) {
  assert.deepEqual(restore({ ...complete, danced: invalid }), complete);
}
for (const change of [{ clues: 2 }, { flower: -1 }, { wish: 3 }, { stamps: 3, cheered: false }, { stamps: 1 }, { crowned: false }]) {
  assert.deepEqual(restore({ ...danced, ...change }), restore({ ...danced, ...change, danced: undefined }));
}
assert.equal(restore({ ...danced, cheered: false }).crowned, true);
assert.equal(restore({ ...danced, cheered: false }).danced, true);
// Garden choices are optional, including for old saves with all stamps.
// They are independent, survive a reload and never count as a city seal.
for (const clues of [0, 1, 2]) {
  assert.deepEqual(restore({ ...complete, clues, river: 0, letter: 2 }), { ...empty, clues });
}
for (const base of [{ ...empty, clues: 3 }, complete]) {
  for (const river of [undefined, 0, 1, 2]) for (const letter of [undefined, 0, 1, 2]) {
    const record = { ...base };
    if (river !== undefined) record.river = river;
    if (letter !== undefined) record.letter = letter;
    const p = restore(record);
    assert.deepEqual(p, record);
    assert.equal(hasSeal(p), hasSeal(base));
    assert.equal(goalFor(p), goalFor(base));
  }
  for (const bad of [null, -1, 3, 255, 1.5, '0', '2', true, false, [1], {}]) {
    assert.deepEqual(restore({ ...base, river: bad, letter: 2 }), { ...base, letter: 2 });
    assert.deepEqual(restore({ ...base, river: 0, letter: bad }), { ...base, river: 0 });
  }
}
storage.set(keys[1], JSON.stringify({ ...complete, river: 2, letter: 0 }));
assert.deepEqual(read(true, dates.peak), { ...complete, river: 2, letter: 0 });
assert.deepEqual(read(false, dates.peak), complete);
assert.deepEqual(read(true, seasons[1]), empty);
assert.equal(shops.length, 8);
assert.deepEqual(sites.slice(0, shops.length), shops);
assert.deepEqual([DRUM, DANCE, PRINCE, FOUNTAIN, GATE], [8, 9, 10, 11, 12]);
assert.deepEqual(gardens, [13, 14, 15, 16]);
assert.equal(PALACE, 17);
assert.deepEqual(interior, [18, 19, 20, 21, 22]);
assert.equal(sites.length, 23);
assert.equal(outside.length, 18);
assert.equal(bouquets.length, 3);
assert.equal(wishes.length, 3);
for (const flower of bouquets.keys()) for (const wish of wishes.keys()) {
  const record = { ...complete, flower, wish };
  assert.deepEqual(restore(record), record);
}
for (const invalid of [undefined, -1, 256, '255', 3.5, true, null]) {
  assert.deepEqual(restore({ ...complete, stamps: invalid }), { ...empty, clues: 3, cheered: true });
}
for (const [key, bit] of [['flower', 1], ['wish', 2]]) {
  for (const invalid of [null, '0', 3, -1, .5, true, undefined]) {
    const p = restore({ ...complete, [key]: invalid });
    assert.deepEqual(p, { ...complete, [key]: -1, stamps: 255 ^ bit, crowned: false, lit: 0 });
    assert(!hasSeal(p));
  }
}
for (const bad of [1, 'true', {}, null, []]) {
  assert.deepEqual(restore({ ...complete, blessed: bad }), { ...complete, blessed: false });
  assert.deepEqual(restore({ ...complete, crowned: bad }), { ...complete, crowned: false, lit: 0 });
  assert.deepEqual(restore({ ...complete, cheered: bad }), { ...complete, cheered: false });
  assert.deepEqual(restore({ ...complete, stamps: 3, blessed: false, cheered: bad }),
    { ...complete, stamps: 3, blessed: false, cheered: false, crowned: false, lit: 0 });
}
for (const lit of [undefined, '15', -1, 1.2, 4096, 65535, true]) assert.equal(restore({ ...complete, lit }).lit, 0);
for (let lit = 0; lit < 4096; lit++) {
  assert.equal(restore({ ...complete, lit }).lit, lit);
  assert.equal(restore({ ...complete, lit, crowned: false }).lit, 0);
}
// Reload every intermediate four-colour combination, including a repeated
// colour. These are save fixtures, independent of the visual show itself.
function volley(p, remaining) {
  if (!remaining.length) {
    assert.equal(p.lit, 15);
    report.volleys++;
    return;
  }
  assert.notEqual(p.lit, 15);
  for (const bit of remaining) {
    const next = restore({ ...p, lit: p.lit | bit });
    assert.deepEqual(restore({ ...next, lit: next.lit | bit }), next);
    volley(next, remaining.filter(other => other !== bit));
  }
}
volley({ ...complete, lit: 0 }, [1, 2, 4, 8]);
assert.equal(report.volleys, 24);

// Save after each goal and ask the production rules what comes next.
// Every normalized starting state must terminate without a repeated prompt.
function followGoals(p) {
  const seen = new Set();
  for (let i = goalFor(p); i !== -1; i = goalFor(p)) {
    assert(!seen.has(i), 'Repeated goal ' + i);
    seen.add(i);
    const next = { ...p };
    if (i === DRUM) next.cheered = true;
    else if (i === PRINCE) next.crowned = true;
    else if (i === FOUNTAIN) next.blessed = true;
    else {
      assert(shops[i] && !(p.stamps & (1 << i)));
      next.stamps |= 1 << i;
      if (i === 0) next.flower = 0;
      if (i === 1) next.wish = 0;
    }
    p = restore(next);
  }
  assert(p.crowned && p.blessed && hasSeal(p) && p.stamps === 255);
}

// All eight stall stamps and independent early, late or forged claims.
// A player may cheer or visit the fountain before obtaining the full seal.
const goals = new Set();
for (let stamps = 0; stamps <= 255; stamps++) {
  const visited = shops.map((_, i) => (stamps & (1 << i)) !== 0);
  assert.equal(stampCount(stamps), visited.filter(Boolean).length);
  report.masks++;
  for (const cheered of [false, true]) for (const crowned of [false, true]) for (const blessed of [false, true]) {
    const p = restore({ ...complete, stamps, cheered, crowned, blessed });
    const seal = visited[0] && visited[1] && (cheered || stamps === 255);
    assert.equal(p.stamps, stamps);
    assert.equal(p.flower, visited[0] ? complete.flower : -1);
    assert.equal(p.wish, visited[1] ? complete.wish : -1);
    assert.equal(hasSeal(p), seal);
    assert.equal(p.crowned, seal && crowned);
    assert.equal(p.lit, seal && crowned ? 15 : 0);
    assert.equal(p.blessed, visited[5] && blessed);
    const todo = [[visited[0], 0], [visited[1], 1], [seal, DRUM],
      [crowned, PRINCE], [visited[5], 5], [blessed, FOUNTAIN]];
    const next = todo.find(([done]) => !done)?.[1] ?? visited.indexOf(false);
    assert.equal(goalFor(Object.freeze(p)), next);
    followGoals(p);
    if (next >= 0) goals.add(next);
    report.goals++;
  }
}
assert.deepEqual([...goals].sort((a,b) => a - b), [...shops.keys(), DRUM, PRINCE, FOUNTAIN]);

const radius = i => i === FOUNTAIN ? 6.4 : i === PRINCE ? 5.8 : i === GATE ? 3.6 :
  i === PALACE ? 2.8 : i === BALL ? 6.5 : i === THRONE ? 5.4 : 4.4;
function expectedAt(x, z, hall) {
  const within = [];
  for (const [i, site] of sites.entries()) {
    if ((i >= HALL_GATE) !== hall) continue;
    const d = Math.hypot(site.x - x, site.z - z);
    if (d <= radius(i) + 1e-11) within.push({ i, d });
  }
  return within.sort((a, b) => a.d - b.d)[0]?.i ?? -1;
}
for (const [i, { x, z }] of sites.entries()) {
  const hall = i >= HALL_GATE;
  assert.equal(nearestSite(x, z, hall), i);
  assert.equal(nearestSite(x, z), nearestSite(x, z, false));
  assert.notEqual(nearestSite(x, z, !hall), i);
  for (let k = 0; k < 32; k++) for (const offset of [-1e-6, 0, 1e-6]) {
    const a = k * Math.PI / 16, r = radius(i) + offset;
    const u = x + r * Math.cos(a), v = z + r * Math.sin(a);
    for (const indoor of [false, true]) {
      assert.equal(nearestSite(u, v, indoor), expectedAt(u, v, indoor),
        'Radius ' + i + ' direction ' + k + ' offset ' + offset + ' indoor=' + indoor);
      report.radii++;
    }
  }
}
for (const invalid of [NaN, Infinity, -Infinity]) {
  assert.equal(nearestSite(0, invalid), -1);
  assert.equal(nearestSite(invalid, 0), -1);
  assert.equal(nearestSite(0, invalid, true), -1);
  assert.equal(nearestSite(invalid, 0, true), -1);
}
// Outdoor vs expanded interior (58.8m x 90m) site separation.
assert.equal(nearestSite(0, 0), FOUNTAIN);
assert.equal(nearestSite(0, 0, true), THRONE);
assert.equal(nearestSite(0, 3.6, true), THRONE);
assert.equal(nearestSite(0, -25, true), BALL);
assert.equal(nearestSite(0, 41.5, true), HALL_GATE);
assert.equal(nearestSite(-21.2, -38.5, true), WEST);
assert.equal(nearestSite(21.2, -38.5, true), EAST);
assert.equal(nearestSite(0, -20), PRINCE);
assert.equal(nearestSite(.7, -21.94), PRINCE);
assert.equal(nearestSite(.7, -21.96), PALACE);

// Flood-fill the expanded interior palace (58.8m x 90m) from entrance (0, 36.5)
// to prove the central throne steps, north dance floor, and both elevated balconies are reachable.
const { pinkHallTravel } = load('pinkHallTravel', {});
{
  const hb = pinkHallTravel.bounds, hex = pinkHallTravel.exclusions, hp = 0.5, hc = 0.45 + hp / 2;
  const hw = 1 + Math.floor((hb.maxX - hb.minX) / hp);
  const hr = 1 + Math.floor((hb.maxZ - hb.minZ) / hp);
  const hWalk = (x, z) => {
    if (x < hb.minX + hc || x > hb.maxX - hc || z < hb.minZ + hc || z > hb.maxZ - hc) return false;
    const h = pinkHallTravel.heightAt(x, z);
    if (!Number.isFinite(h)) return false;
    for (const o of hex) {
      if (o.top !== undefined && h >= o.top) continue;
      const dx = Math.abs(x - o.x), dz = Math.abs(z - o.z);
      if (o.footing ? dx <= o.footing.halfX + hc && dz <= o.footing.halfZ + hc
        : dx * dx + dz * dz <= (o.radius + hc) ** 2) return false;
    }
    return true;
  };
  const hSeen = new Uint8Array(hw * hr), hQ = new Uint32Array(hSeen.length);
  const hIdx = (x, z) => Math.round((z - hb.minZ) / hp) * hw + Math.round((x - hb.minX) / hp);
  assert(hWalk(0, 36.5), 'Palace entrance spawn must be walkable');
  let hHead = 0, hTail = 0;
  hQ[hTail++] = hIdx(0, 36.5);
  hSeen[hQ[0]] = 1;
  const hHits = new Map(interior.map(id => [id, 0]));
  let daisReached = 0;
  while (hHead < hTail) {
    const id = hQ[hHead++];
    const x = hb.minX + (id % hw) * hp, z = hb.minZ + Math.floor(id / hw) * hp;
    const curY = pinkHallTravel.heightAt(x, z);
    if (Math.abs(x) <= 3.5 && z >= 0.4 && z <= 1.5 && curY >= 0.9) daisReached++;
    const hit = nearestSite(x, z, true);
    if (hit >= HALL_GATE) hHits.set(hit, (hHits.get(hit) || 0) + 1);
    for (const [dx, dz] of [[-hp, 0], [hp, 0], [0, -hp], [0, hp]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < hb.minX || nx > hb.maxX || nz < hb.minZ || nz > hb.maxZ) continue;
      const nid = hIdx(nx, nz);
      if (hSeen[nid]) continue;
      if (Math.abs(pinkHallTravel.heightAt(nx, nz) - curY) > 0.65) continue;
      if (!hWalk(nx, nz)) continue;
      hSeen[nid] = 1;
      hQ[hTail++] = nid;
    }
  }
  for (const id of interior) {
    assert((hHits.get(id) || 0) >= 4, 'Unreachable palace interior site ' + sites[id].name);
  }
  assert(daisReached >= 4, 'Central throne dais front platform must be walkable');
  report.hallSamples = hTail;
}
// All eight flower stalls are spread across the full castle grounds
// (forecourt, side gardens, inner plaza, and palace corners) rather than clustered.
for (let i = 0; i < shops.length; i++) {
  for (let j = i + 1; j < shops.length; j++) {
    assert(Math.hypot(shops[i].x - shops[j].x, shops[i].z - shops[j].z) >= 28,
      'Stalls too close: ' + shops[i].name + ' & ' + shops[j].name);
  }
}

// Flood the real festival floor from the entrance. Expanding each obstacle
// by the walker's .45 m radius plus half a grid edge also covers the sweep
// between consecutive samples. A prompt's centre may itself be solid.
const { bounds, exclusions, heightAt, isWalkable } = pinkTravel;
const pitch = .5, clear = .45 + pitch / 2;
function walkable(x, z) {
  if (x < bounds.minX + clear || x > bounds.maxX - clear ||
      z < bounds.minZ + clear || z > bounds.maxZ - clear ||
      !Number.isFinite(heightAt(x, z)) || (isWalkable && !isWalkable(x, z))) return false;
  for (const o of exclusions) {
    const dx = Math.abs(x - o.x), dz = Math.abs(z - o.z);
    if (o.footing ? dx <= o.footing.halfX + clear && dz <= o.footing.halfZ + clear
      : dx * dx + dz * dz <= (o.radius + clear) ** 2) return false;
  }
  return true;
}
const width = 1 + Math.floor((bounds.maxX - bounds.minX) / pitch);
const rows = 1 + Math.floor((bounds.maxZ - bounds.minZ) / pitch);
const seen = new Uint8Array(width * rows), queue = new Uint32Array(seen.length);
const arrival = { x: 0, z: 86 };
const { x: entryX, z: entryZ } = arrival;
assert(walkable(entryX, entryZ));
let head = 0, tail = 0;
const index = (x, z) => Math.round((z - bounds.minZ) / pitch) * width + Math.round((x - bounds.minX) / pitch);
queue[tail++] = index(entryX, entryZ);
seen[queue[0]] = 1;
const hits = Array(outside.length).fill(0), offsets = [-width, -1, 1, width];
while (head < tail) {
  const id = queue[head++];
  const x = bounds.minX + (id % width) * pitch, z = bounds.minZ + Math.floor(id / width) * pitch;
  const i = nearestSite(x, z);
  assert(i < HALL_GATE);
  if (i !== -1 && Math.hypot(x - sites[i].x, z - sites[i].z) < radius(i) - .5) hits[i]++;
  for (const step of offsets) {
    const next = id + step;
    if (seen[next]) continue;
    seen[next] = 1;
    const u = x + (Math.abs(step) === 1 ? step * pitch : 0);
    const v = z + (Math.abs(step) === width ? step / width * pitch : 0);
    if (walkable(u, v)) queue[tail++] = next;
  }
}
for (const i of new Set([...goals, DANCE, GATE, ...gardens, PALACE])) {
  assert(hits[i] >= 4, 'Unreachable prompt ' + sites[i].name);
  report.reachable++;
}
assert.equal(report.reachable, outside.length);
assert(!walkable(sites[FOUNTAIN].x, sites[FOUNTAIN].z));

// Walk towards the live model, not a parallel implementation of its routes.
// The stage edges have rounded corners for a traveller with a .45 m radius.
function fits(x, z) {
  if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return false;
  for (const o of exclusions) {
    const dx = Math.abs(x - o.x), dz = Math.abs(z - o.z);
    if (o.footing) {
      const u = Math.max(0, dx - o.footing.halfX), v = Math.max(0, dz - o.footing.halfZ);
      if (u * u + v * v < .45 ** 2 - 1e-9) return false;
    } else if (dx * dx + dz * dz < (o.radius + .45) ** 2 - 1e-9) return false;
  }
  return true;
}
// Count traversals rather than asserting device-specific timing. Opening
// and idle frames may probe the next arc, never re-scan an entire route.
let probes = 0;
const observed = exclusions.slice();
observed[Symbol.iterator] = function () {
  probes++;
  return Array.prototype[Symbol.iterator].call(this);
};
const { PinkGuide } = load('pinkGuide', {
  three: THREE, './pinkRules': rules, './pinkTravel': { pinkTravel: { ...pinkTravel, exclusions: observed } },
});
const guide = new PinkGuide(), feet = new THREE.Vector3();
feet.set(arrival.x, 0, arrival.z);
guide.update(0, feet, -1, false);
assert(!guide.group.visible);
guide.update(0, feet, 0, false);
assert(guide.group.visible);
assert(probes < exclusions.length, 'Opening walk eagerly built every detour');
for (const id of interior) {
  guide.update(1 / 60, feet, id, false);
  assert(!guide.group.visible, 'Indoor point must not activate the outdoor butterfly');
}
feet.set(sites[DRUM].x, 0, sites[DRUM].z);
guide.update(0, feet, PRINCE, false);
probes = 0;
for (let i = 0; i < 120; i++) guide.update(1 / 60, feet, PRINCE, false);
assert(guide.group.visible);
assert(probes <= 120 * 4, 'Idle guide is recomputing detours');
delete observed[Symbol.iterator];
// Both points are outside the prince's footing. Although the door is
// already within 2.8 m, the handover must wait for the right prompt.
for (const z of [-21.94, -21.96]) {
  assert(fits(.7, z));
  guide.update(1 / 30, feet.set(.7, 0, z), PALACE, false);
  assert.equal(guide.group.visible, nearestSite(.7, z) !== PALACE);
}
let routes = 0, frames = 0;
function follow(start, id, reduced, speed) {
  const target = sites[id], label = (start.name ?? 'approach') + ' → ' + target.name;
  const dt = 1 / 30;
  feet.set(start.x, 0, start.z);
  guide.update(0, feet, -1, reduced);
  assert(!guide.group.visible);
  for (let frame = 0; frame < 1200; frame++) {
    guide.update(dt, feet, id, reduced);
    frames++;
    const distance = Math.hypot(target.x - feet.x, target.z - feet.z);
    const focused = nearestSite(feet.x, feet.z) === id;
    const doorway = id === PALACE || id === PRINCE;
    if (distance < 4.3 && (!doorway || focused)) assert(!guide.group.visible, label);
    if (focused) {
      routes++;
      return;
    }
    // The exit uses the existing marker for the last .7 m after the
    // standard 4.3 m handover. All other prompts must be in focus already.
    const end = id === GATE && distance < 4.3;
    assert(guide.group.visible || end, 'Guide vanished ' + label);
    const point = end ? target : guide.group.position;
    const dx = point.x - feet.x, dz = point.z - feet.z, length = Math.hypot(dx, dz);
    assert(length >= 2.5 && length <= 5, 'Invalid lead ' + label);
    for (let i = 1; i <= 5; i++) {
      assert(fits(feet.x + dx * i / 5, feet.z + dz * i / 5), 'Obstructed ' + label);
    }
    feet.x += speed * dt * dx / length;
    feet.z += speed * dt * dz / length;
  }
  assert.fail('Guide did not arrive ' + label);
}
const starts = [arrival, { x: 0, z: 5 }, { x: -29, z: -20 },
  ...outside.filter((_, i) => i !== FOUNTAIN)];
for (const id of outside.keys()) for (const reduced of [true, false]) {
  for (const start of starts) if (start !== sites[id]) follow(start, id, reduced, 5);
}
assert.equal(routes, (starts.length * outside.length - (outside.length - 1)) * 2);
guide.dispose();
assert.equal(guide.group.children.length, 0);
Object.assign(report, { routes, frames, interior: interior.length });
console.log(JSON.stringify({ pass: true, ...report, floorSamples: tail, minStandingSamples: Math.min(...hits) }));
