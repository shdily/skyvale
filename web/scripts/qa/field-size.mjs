#!/usr/bin/env node
// Run with node --single-threaded scripts/qa/field-size.mjs.
// Measure the actual meshes and projected pick targets without a renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from 'three';
import ts from 'typescript';

const world = fileURLToPath(new URL('../../src/world/', import.meta.url));
const require = createRequire(import.meta.url);
const modules = new Map();
let fixture;
function load(folder, id) {
  if (id === '../../app/playtest') return { playtest: false };
  if (id === 'three') return T;
  if (id.endsWith('/painterly/figure')) return { figurePaint: () => new T.MeshBasicMaterial() };
  if (id.endsWith('/assetRegistry')) return { getHdModel: () => fixture };
  if (id.endsWith('/hdActors')) return { acquireHd: (_, parent) => {
    const root = new T.Group();
    parent.add(root);
    const body = new T.Mesh(new T.BoxGeometry(1, fixture.heightM, 1));
    body.position.y = fixture.heightM / 2;
    root.add(body);
    return { root, setGroundSampler() {}, update() {}, release() { body.geometry.dispose(); body.material.dispose(); } };
  }};
  const path = resolve(folder, id);
  if (path.endsWith('.json')) return require(path);
  if (modules.has(path)) return modules.get(path);
  const source = readFileSync(path + '.ts', 'utf8');
  const exported = {};
  modules.set(path, exported);
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } });
  new Function('exports', 'require', outputText)(exported, name => load(dirname(path), name));
  return exported;
}

const { createRoamingModel } = load(world, 'render/roamingModel');
const { RoamingPets, ROAMING_SPOTS } = load(world, 'render/RoamingPets');
const { EXPANDED_SPECIES: species } = load(world, 'rpg/petStats');
const { TIME_SLOTS, availableIn, speciesSlot, rollFieldEncounter, requiresWater } = load(world, 'rpg/wildEncounter');
const { seedFromString } = load(world, 'rpg/petIV');
const { WATER_LEVEL } = load(world, 'render/waterLevel');
const { gorgePoolSurface } = load(world, 'graph/riverGorges');
const { Matrix4, PerspectiveCamera, Vector3 } = T;
const point = new Vector3(), matrix = new Matrix4();
const stats = { species: species.length, sites: ROAMING_SPOTS.length, models: 0, poses: 0, steps: 0,
  picks: 0, fieldSpecies: [], visitors: 0, shorePicks: 0, shinyPicks: 0, shadows: 0,
  fixtureModels: 0, maxError: 0, maxSoleGap: 0, maxCrownError: 0, maxCenterError: 0 };
const aerial = new Set(['bird','bug','sprout','wisp','jelly']);
function extent(mesh) {
  mesh.updateMatrixWorld(true);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    const y = mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).y;
    min = Math.min(min, y);
    max = Math.max(max, y);
  }
  assert(Number.isFinite(min + max) && max > min);
  return { min, max, height: max - min };
}
function close(actual, expected, label, tolerance = 2e-5) {
  assert(Math.abs(actual - expected) <= tolerance, label + ' expected ' + expected + ', measured ' + actual);
}

// A chart entry is an address. Replay the game's first draw at every address,
// then search for seeds that actually roll any species missing from that run.
// Tracking changes the odds only. No replacement of the live encounter or mesh.
const level = 50;
const skies = ['clear', 'rain', 'storm', 'sunset', 'snow'];
const ground = () => 200;
const coast = ROAMING_SPOTS.find(p => {
  const x = p.x - 1.75 * Math.sin(p.facing), z = p.z - 1.75 * Math.cos(p.facing);
  return [[0,0],[-.48,0],[.48,0],[0,-.48],[0,.48]].every(([u,v]) => gorgePoolSurface(x+u,z+v) == null);
});
assert(coast, 'a lowland bank is required for swimming encounters');
const bank = (x,z) => WATER_LEVEL + (
  (x - coast.x) * Math.sin(coast.facing) + (z - coast.z) * Math.cos(coast.facing) < -.8 ? -1 : .25
);
function sighting(spot, trackedSpecies) {
  const slot = speciesSlot(trackedSpecies ?? spot.speciesId);
  const time = TIME_SLOTS.find(t => skies.some(s => availableIn(slot, t, s)));
  const weather = skies.find(s => availableIn(slot, time, s));
  assert(time && weather, spot.id);
  const shore = !!trackedSpecies && requiresWater(trackedSpecies);
  const options = { playerLevel: level, timeSlot: time, weather, biome: spot.biome, shore, trackedSpecies };
  for (let journey = trackedSpecies ? 1 : 2718; journey <= 16384; journey++) {
    const seed = seedFromString(journey + '|' + spot.id);
    const hit = rollFieldEncounter(spot.regionId, seed, options);
    assert(hit, spot.id);
    if (!trackedSpecies || hit.speciesId === trackedSpecies) {
      return { spot, journey, time, weather, shore, trackedSpecies, hit };
    }
  }
  assert.fail('could not roll ' + trackedSpecies);
}
const cases = ROAMING_SPOTS.map(spot => sighting(spot));
for (const [i, def] of species.entries()) {
  if (cases.some(c => c.hit.speciesId === def.id)) continue;
  const spot = requiresWater(def.id) ? coast :
    ROAMING_SPOTS.find(p => p.speciesId === def.id) ?? ROAMING_SPOTS[i % ROAMING_SPOTS.length];
  cases.push(sighting(spot, def.id));
}

for (const compact of [false, true]) {
  const measured = new Map(), references = new Map();
  for (const def of species) {
    const model = createRoamingModel(def.id, compact);
    const { mesh } = model;
    const rest = extent(mesh);
    close(rest.height, def.height, def.id);
    close(model.heightM, def.height, def.id);
    close(rest.max, model.crest, def.id);
    close((rest.min + rest.max) / 2, model.centerY, def.id);
    stats.maxError = Math.max(stats.maxError, Math.abs(rest.height - def.height));
    measured.set(def.id, rest.height);
    stats.models++;
    const shiny = createRoamingModel(def.id, compact, undefined, true);
    assert.notEqual(shiny.mesh.geometry.attributes.color.array, mesh.geometry.attributes.color.array);
    assert.equal(shiny.mesh.geometry.attributes.position.array, mesh.geometry.attributes.position.array);
    close(extent(shiny.mesh).height, def.height, def.id);
    const scale = mesh.scale.x;
    assert(model.shadow * scale > 0 && Number.isFinite(model.shadow));
    references.set(def.id, { def, scale, radius: Math.max(.065, model.shadow * scale),
      vertices: mesh.geometry.attributes.position.array, colors: mesh.geometry.attributes.color.array });
    for (const t of [0, .31, 1.13, 1.8, 2.6, 4.3]) {
      model.pose(t, t < 1.8 ? .15 : 1);
      const posed = extent(mesh);
      close(mesh.scale.y, scale, 'pose cannot rescale ' + def.id);
      assert.equal(mesh.scale.x, mesh.scale.z);
      stats.poses++;
      stats.maxCrownError = Math.max(stats.maxCrownError, Math.abs(posed.max - model.crest));
      stats.maxCenterError = Math.max(stats.maxCenterError, Math.abs((posed.min + posed.max) / 2 - model.centerY));
      if (aerial.has(def.shape)) assert(posed.min > 0, 'flight clearance ' + def.id);
      else if (!model.aquatic) stats.maxSoleGap = Math.max(stats.maxSoleGap, Math.abs(posed.min));
    }
    close(extent(shiny.mesh).height, def.height, 'independent instance ' + def.id);
    shiny.dispose();
    model.dispose();
  }
  for (const def of species) if (def.evolvesTo) {
    assert(measured.get(def.evolvesTo) > measured.get(def.id), 'growth ' + def.id);
    stats.steps++;
  }

  // A fresh field isolates the first draw from neighbouring sightings. Approach
  // quietly so even tall species hold their mark at normal capture distance.
  const picked = new Set();
  const camera = new PerspectiveCamera(54, compact ? .65 : 1.6, .05, 64);
  const feet = new Vector3(), look = new Vector3();
  for (const { spot, journey, time, weather, shore, trackedSpecies, hit } of cases) {
    const terrain = shore ? bank : ground;
    const pets = new RoamingPets(terrain, compact, journey);
    pets.setSneaking(true);
    const dx = Math.sin(spot.facing), dz = Math.cos(spot.facing);
    feet.set(spot.x + 3 * dx, terrain(spot.x, spot.z), spot.z + 3 * dz);
    pets.update(0, feet, true, time, weather, level, trackedSpecies);
    const mesh = pets.group.getObjectByName(spot.id);
    assert(mesh?.visible, spot.id);
    assert(pets.setLock(spot.id));
    const current = pets.nearby(feet);
    assert(current && current !== spot, spot.id);
    assert.deepEqual(current, { ...spot, speciesId: hit.speciesId });
    assert.equal(mesh.userData.speciesId, current.speciesId);
    const { def, scale, radius, vertices, colors } = references.get(current.speciesId);
    assert(mesh.geometry.attributes.position.array === vertices, 'field geometry ' + def.id);
    assert.equal(mesh.geometry.attributes.color.array !== colors, !!hit.shiny, 'field palette ' + def.id);
    if (hit.shiny) stats.shinyPicks++;
    if (spot.speciesId !== def.id) stats.visitors++;
    if (shore) stats.shorePicks++;
    const bounds = mesh.geometry.boundingBox;
    for (const axis of ['x','y','z']) close(mesh.scale[axis], scale, 'field scale ' + def.id);
    close((bounds.max.y - bounds.min.y) * mesh.scale.y, def.height, 'field rest height ' + def.id);
    assert.equal(shore, requiresWater(def.id));
    close(mesh.position.x, spot.x - (shore ? 1.75 * dx : 0), 'field x ' + def.id);
    close(mesh.position.z, spot.z - (shore ? 1.75 * dz : 0), 'field z ' + def.id);
    close(mesh.position.y, shore ? WATER_LEVEL : ground(), 'field y ' + def.id);
    const shade = pets.group.getObjectByName('伙伴足影');
    let matched = 0;
    for (let i = 0; i < shade.count; i++) {
      shade.getMatrixAt(i, matrix);
      assert(matrix.elements[0] >= .0649 && matrix.elements[0] === matrix.elements[10]);
      if (matrix.elements[12] === Math.fround(mesh.position.x) &&
          matrix.elements[14] === Math.fround(mesh.position.z)) {
        close(matrix.elements[0], radius, 'field shadow radius ' + def.id);
        close(matrix.elements[13], mesh.position.y + .024, 'field shadow level ' + def.id);
        matched++;
      }
      stats.shadows++;
    }
    assert.equal(matched, 1, 'one shadow ' + def.id);
    const { min, max } = extent(mesh);
    if (aerial.has(def.shape)) assert(min > mesh.position.y, 'field flight clearance ' + def.id);
    else if (!shore) close(min, mesh.position.y, 'field contact ' + def.id);
    look.copy(mesh.position);
    look.y = (min + max) * .5;
    camera.position.set(look.x, look.y + 1.3, look.z + 4.8);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    const seen = pets.observe(feet, camera);
    assert.equal(seen?.spot, current, spot.id);
    const individual = seen.individual;
    assert.deepEqual(individual, hit, spot.id);
    assert.equal(pets.encounterFor(spot, level), null, 'static address ' + spot.id);
    assert.equal(pets.encounterFor({ ...current }, level), null, 'copied target ' + spot.id);
    assert.equal(pets.encounterFor(current, level), individual, spot.id);
    assert(seen.head.y > seen.body.y, 'label above reticle ' + spot.id);
    close(point.copy(seen.body).unproject(camera).distanceTo(look), 0, 'reticle ' + spot.id);
    look.y = max;
    close(point.copy(seen.head).unproject(camera).distanceTo(look), 0, 'crown ' + spot.id);
    assert.equal(pets.nearby(feet.clone().addScalar(20)), undefined);
    // Changing preferences while close must not replace an already visible roll.
    pets.update(.016, feet, true, time === 'day' ? 'night' : 'day',
      weather === 'rain' ? 'clear' : 'rain', level, trackedSpecies ? undefined : def.id);
    assert(pets.group.getObjectByName(spot.id) === mesh, 'stable mesh ' + def.id);
    assert.equal(pets.nearby(feet), current);
    assert.equal(pets.observe(feet, camera)?.individual, individual);
    assert.equal(pets.encounterFor(current, level), individual);
    assert.deepEqual(individual, hit);
    pets.retire(spot.id);
    assert.equal(pets.lockedId, undefined);
    assert.equal(pets.encounterFor(current, level), null, 'retired ' + def.id);
    pets.dispose();
    picked.add(def.id);
    stats.picks++;
  }
  assert.deepEqual(picked, new Set(species.map(s => s.id)));
  stats.fieldSpecies.push(picked.size);
}

// A reusable model with a different intrinsic height must be fitted once,
// without changing flight clearance or applying the scale again to the shadow.
for (const rig of ['quadruped','winged']) for (const factor of [.5, 2]) {
  const def = species.find(s => s.shape === (rig === 'winged' ? 'bird' : 'fox'));
  fixture = { rig, heightM: def.height * factor, clips: [] };
  const model = createRoamingModel(def.id);
  model.pose(1.8, .2);
  const box = new T.Box3().setFromObject(model.mesh);
  close(box.max.y - box.min.y, def.height, 'instance height');
  close(box.max.y, model.crest, 'instance crown');
  close((box.min.y + box.max.y) / 2, model.centerY, 'instance centre');
  close(model.mesh.scale.x * model.shadow, def.height * (rig === 'winged' ? .6 : .86), 'shadow');
  model.dispose();
  stats.fixtureModels++;
}
assert.equal(stats.species, 87);
assert.equal(stats.steps, 2 * species.filter(s => s.evolvesTo).length);
assert.equal(stats.picks, 2 * cases.length);
assert(stats.visitors > 0);
assert.equal(stats.shorePicks, 2 * species.filter(s => requiresWater(s.id)).length);
assert(stats.shadows >= stats.picks);
assert(stats.maxSoleGap < 2e-5, 'contact ' + stats.maxSoleGap);
assert(stats.maxCrownError < 2e-5, 'crown ' + stats.maxCrownError);
assert(stats.maxCenterError < 2e-5, 'centre ' + stats.maxCenterError);
console.log('Field dimensions', stats);
