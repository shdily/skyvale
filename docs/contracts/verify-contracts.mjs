// CPU only. Bundle the real TS in memory so the test writes nothing to the game or the pack.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// --root selects a merged code checkout while reviewing a documentation snapshot.
const { values } = parseArgs({ options: { root: { type: 'string' } } });
const web = values.root ? pathToFileURL(resolve(values.root, 'web') + sep) : new URL('../../web/', import.meta.url);
const text = (name, base = import.meta.url) => readFileSync(new URL(name, base), 'utf8').replace(/^\uFEFF/, '');
const owners = [...text('ownership.md').matchAll(/^\| ([A-F]\d+[a-z]?) \|/gm)].map(match => match[1]);
assert.equal(owners.length, 30);
assert.equal(new Set(owners).size, owners.length);
assert.deepEqual([...owners].sort(), [
  'A2', 'A3', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7',
  'C1', 'C2', 'C3', 'C4', 'C5a', 'C5b', 'C6', 'D1', 'D2', 'D3', 'D4',
  'E1', 'E1g', 'E2', 'E3', 'E4', 'E5', 'E6', 'F1', 'F2', 'F3',
]);
const schema = JSON.parse(text('public/pack-manifest.schema.json', web));
const { buildSync } = createRequire(new URL('package.json', web))('esbuild');
const bundle = buildSync({
  absWorkingDir: fileURLToPath(web),
  define: { 'import.meta.env': JSON.stringify({ MODE: 'production', DEV: false }) },
  stdin: {
    contents: [
      "export { Color, DirectionalLight, Vector2, Vector3, Vector4 } from 'three'",
      "export { useSettings } from './src/app/settings'",
      "export { RUIN_IDS, readRuinProgress } from './src/app/progress'",
      "export { computeAdventureFlow } from './src/world/rpg/knowledgeFlow'",
      "export { ADVENTURE_GATES } from './src/world/render/adventureLocations'",
      "export { REQUIRED_NAME, PACK_PATH } from './scripts/hdPack'",
      "export { filterCoarseMesh } from './scripts/coarseAssets'",
      "export * from './src/world/nodes/hdContract'",
      "export * from './src/world/render/painterly/worldUniforms'",
      "export { painterlyAir, EVENING } from './src/world/render/painterly/air'",
      "export { WeatherSystem } from './src/world/render/WeatherSystem'",
      "export { computeLook, WEATHER_PRESETS } from './src/world/render/look'",
      "export { SHARED_AAA_WEATHER, syncAaaMaterialWeather } from './src/world/render/aaaMaterials'",
    ].join('\n'),
    resolveDir: fileURLToPath(web), loader: 'ts',
  },
  platform: 'node', bundle: true, format: 'esm', write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
// DOM-backed route behavior is covered by the adventure-entry fixtures.
const guide = text('modes.md');
const settings = api.useSettings.getState();
assert.equal(settings.gameMode, 'adventure');
assert.equal(api.useSettings.persist.getOptions().name, 'mtlab.settings');
const storageSource = text('src/app/appSave.ts', web);
for (const key of ['echo-isles', 'echo-isles-playtest', 'mtlab.game.v1', 'mtlab.progress.v1',
  'mtlab.world.checkpoint.v1', 'mtlab.world.quests.v1', 'mtlab.world.weather']) {
  assert.ok(storageSource.includes("'" + key + "'") && guide.includes('\x60' + key + '\x60'), key);
}

// Only real boolean receipts can light a ruin. Explicit empty progress wins over legacy flags.
assert.equal(new Set(api.RUIN_IDS).size, 21);
const previous = { quizSolved: { '1.1': true, '1.2': 'false' }, knowledge: { data: true } };
assert.deepEqual(api.readRuinProgress(previous).litRuins, { '1.1': true, '1.4': true });
assert.deepEqual(api.readRuinProgress({ ...previous, litRuins: {} }).litRuins, {});
assert.equal(api.readRuinProgress({ discovered: { '2.1': true } }).legacyGateAccess, 1);
assert.equal(api.readRuinProgress({ discovered: { '3.1': true } }).legacyGateAccess, 2);
assert.equal(api.readRuinProgress({ litRuins: {}, legacyGateAccess: 3 }).legacyGateAccess, 0);

assert.deepEqual(api.ADVENTURE_GATES.map(gate => gate.required), [3, 4]);
for (const [index, entries] of [['dawn-cavern'], ['mirror-illusion', 'waterfall-grotto']].entries()) {
  const required = api.ADVENTURE_GATES[index].required;
  const ids = api.RUIN_IDS.filter(id => id.startsWith((index + 1) + '.'));
  const opens = (count, legacyGateAccess, cleared) => {
    const marks = Object.fromEntries(ids.slice(0, count).map(id => [id, true]));
    const sanctuaries = cleared ? { [cleared]: { cleared: true } } : {};
    const flow = api.computeAdventureFlow(marks, { sanctuaries, legacyGateAccess });
    return index === 0 ? flow.gate1Unlocked : flow.gate2Unlocked;
  };
  assert.equal(opens(required, index), false);
  assert.equal(opens(required, index + 1), true);
  assert.equal(opens(required - 1, 2), false);
  for (const entry of entries) {
    assert.equal(opens(required, 0, entry), true);
    assert.equal(opens(required - 1, 0, entry), false);
  }
}
assert.equal(api.HD_MANIFEST_NAME, 'pack-manifest.json');
assert.equal(api.REQUIRED_NAME, 'required-entities.json');
assert.equal(api.PACK_PATH, 'hd-pack/');
const packDoc = text('hd-pack.md');
for (const name of [api.HD_MANIFEST_NAME, api.REQUIRED_NAME, 'SKYVALE_ASSET_PACK_DIR',
  'VITE_HD_ASSET_BASE_URL', 'VITE_ASSET_TIER', 'STRICT_ALL_ORGANIC_HD']) assert.ok(packDoc.includes(name), name);
assert.equal(schema.properties.version.const, api.HD_MANIFEST_VERSION);
assert.deepEqual(schema.$defs.model.properties.rig.enum, api.HD_RIGS);
assert.deepEqual(schema.$defs.model.properties.kind.enum, api.HD_KINDS);
for (const item of [schema, schema.$defs.model, schema.$defs.file]) {
  assert.equal(item.additionalProperties, false);
  assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort());
}
// Synthetic covered and uncovered assets exercise the real public coarse-mesh filter.
const fake = { rig: { specimen_a: {}, specimen_b: {} }, specimen_a: {}, specimen_b: {} };
const kept = api.filterCoarseMesh('familiars', fake, null, new Set(['specimen_a']));
assert.deepEqual(Object.keys(kept.rig), ['specimen_b']);
assert.equal(kept.specimen_b, fake.specimen_b);
assert.ok(!Object.hasOwn(kept, 'specimen_a'));
assert.deepEqual(api.filterCoarseMesh('familiars', fake, null, new Set(Object.keys(fake.rig))), {});
const { worldUniforms, painterlyAir, setWorldWind, sampleWorldWind, setGroundMotion } = api;
const u = worldUniforms(), air = painterlyAir(), sample = new api.Vector3();
const shader = { uniforms: {} };
air.share(shader);
assert.equal(worldUniforms(), u);
assert.equal(u.uWetnessAmount, api.SHARED_AAA_WEATHER.uWetnessAmount);
assert.equal(u.uFoot.value, air.field.foot);
assert.equal(u.uTrail.value, air.field.trail);
assert.equal(u.uStrokes.value, air.field.rings);
assert.equal(u.uStrokes.value.length, 6);
assert.ok(Math.abs(Math.hypot(u.uWind.value.x, u.uWind.value.y) - 1) < 1e-12);
const refs = Object.keys(u).map(k => [k, u[k], u[k].value]);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b);
for (const name of ['uCloudDrift', 'uValleyMist', 'uGroundOrigin']) assert.ok(u[name].value.isVector2);
for (const name of ['uWind', 'uStormArc', 'uGroundMotion']) assert.ok(u[name].value.isVector4);
for (const decl of ['vec2 uCloudDrift', 'vec2 uValleyMist', 'float uSquall', 'vec4 uStormArc']) {
  assert.ok(api.EVENING.includes('uniform ' + decl + ';'));
}
for (const decl of ['vec2 uGroundOrigin', 'vec4 uGroundMotion']) {
  assert.ok(api.GROUND_MOTION_GLSL.includes('uniform ' + decl + ';'));
}
const mistWeights = { sunset: .13, rain: .19, snow: .15, storm: .35 };
for (const { id } of api.WEATHER_PRESETS) {
  const look = api.computeLook('light', 'start', id);
  api.syncAaaMaterialWeather(look);
  assert.equal(u.uWetnessAmount.value, look.wetnessAmount);
  assert.equal(u.uFrost.value, look.frostAmount);
  assert.ok(Math.abs(u.uSun.value.length() - 1) < 1e-12);
  assert.equal(u.uSquall.value, Number(id === 'storm'));
  assert.equal(u.uValleyMist.value.y, 0);
  if (id === 'clear') assert.ok(u.uValleyMist.value.x >= .1 && u.uValleyMist.value.x <= .34);
  else near(u.uValleyMist.value.x, mistWeights[id]);
  for (const key of ['uSunCol', 'uSkyCol', 'uHaze', 'uHazeSun', 'uG1', 'uG2', 'uG3', 'uG4']) {
    assert.ok(u[key].value.toArray().every(c => Number.isFinite(c) && c >= 0));
  }
}
const sky = api.computeLook('light', 'start', 'clear');
const mistCases = [
  // up component of the sun, moonlight, amount per weather layer, valley density
  [1, 0, 0, .10], [0, 0, 0, .34], [1, 1, 0, .064], [1, 0, .25, .205],
];
for (const [up, moonlight, layer, density] of mistCases) {
  sky.sunDir.set(1 - up, up, 0);
  sky.cloudLayers.setScalar(layer);
  air.applyLook({ ...sky, moonlight, stars: .2 });
  near(u.uValleyMist.value.x, density);
  assert.equal(u.uValleyMist.value.y, moonlight);
  assert.equal(u.uNight.value, .2);
  assert.equal(u.uSquall.value, layer);
}
// Use one synthetic strike and only the draw handles touched by the real weather update.
const camera = new api.Vector3(), channel = new api.Vector3(-9, 23, 59);
const layerMat = () => ({ uniforms: { uOpacity: {} } });
const weather = Object.assign(Object.create(api.WeatherSystem.prototype), {
  clock: 0, strikeSerial: 0, field: u, travel: new api.Vector2(), layers: new api.Vector4(), moonlight: 0,
  rainMesh: {}, rainbowMesh: {}, snowFinePoints: {}, snowExtras: [], mistGroup: {}, lowCapacity: true,
  clearMist: new api.Color(), mistTarget: new api.Color(), westernSun: 1,
  mistMat: { uniforms: { uColor: { value: new api.Color() }, uOpacity: { value: 0 } } },
  rainMat: { uniforms: { uTime: {}, uCamPos: { value: new api.Vector3() }, uOpacity: {} } },
  lightningDirection: new api.Vector3(), lightningSource: new api.Vector3(), lanternSprites: [],
  lightningBolts: [{ group: {}, origin: channel, x: channel.x, z: channel.z, channel,
    coreMat: layerMat(), haloMat: layerMat() }],
});
api.syncAaaMaterialWeather(api.computeLook('light', 'start', 'storm'));
const cloud = u.uCloudDrift.value;
let maxCloudError = 0, maxRainError = 0;
air.tick(0);
assert.deepEqual(cloud.toArray(), [0, 0]);
const flashes = [];
const windBeforeTick = new api.Vector4();
for (const reduced of [false, true]) {
  weather.setWeather('storm', true);
  weather.setReduceMotion(reduced);
  const pulse = [];
  const dt = .01;
  for (let i = 0; i < 100; ++i) {
    const cx = cloud.x, cz = cloud.y, rx = weather.travel.x, rz = weather.travel.y;
    const flash = weather.update(dt, camera);
    air.setDischarge(weather.lightningSource, flash);
    assert.ok(weather.lightningSource.equals(channel));
    near(weather.lightningDirection.length(), 1);
    assert.equal(weather.lightningBolts[0].group.visible, flash > .04);
    pulse.push(u.uStormArc.value.w);
    assert.equal(pulse[i], flash);
    const wind = windBeforeTick.copy(u.uWind.value);
    assert.ok(wind.z >= 1.62 && wind.z <= 1.98);
    assert.ok(Math.abs(wind.w - .5) <= (reduced ? .08 : .5));
    air.tick(Number(reduced) + (i + 1) * dt);
    assert.ok(u.uWind.value.equals(wind), 'air.tick overwrote WeatherSystem wind');
    sampleWorldWind(sample);
    const d = 9.4 * dt * (reduced ? .15 : 1);
    maxRainError = Math.max(maxRainError, Math.hypot(weather.travel.x - rx - sample.x * d, weather.travel.y - rz - sample.z * d));
    maxCloudError = Math.max(maxCloudError, Math.hypot(cloud.x - cx - sample.x * 1.7 * dt, cloud.y - cz - sample.z * 1.7 * dt));
  }
  // The first bolt starts at 55 ms, already on the flat, clamped maximum.
  const peaks = pulse.filter((v, i) => v > (pulse[i - 1] ?? 0) && v >= pulse[i + 1]).length;
  assert.equal(peaks, reduced ? 1 : 2);
  const peak = Math.max(...pulse);
  assert.ok(reduced ? peak > .119 && peak <= .12 : peak === 1);
  flashes.push({ reduced, peaks, peak });
}
assert.equal(weather.strikeSerial, 2);
assert.ok(maxRainError < 1e-12);
// A change of direction at the same instant must not relocate the bank.
const held = cloud.clone();
setWorldWind(-4, 3, 2, 1);
air.tick(2);
air.tick(NaN);
air.tick(Infinity);
assert.equal(u.uNow.value, 2);
assert.ok(cloud.equals(held));
air.tick(10);
near(cloud.x - held.x, -.68);
near(cloud.y - held.y, .51);
held.copy(cloud);
air.tick(0);
assert.ok(cloud.equals(held));
const steps = 10000;
let maxError = 0;
for (let i = 0; i < steps; i++) {
  const t = (i + 1) / 60, strength = 1 + 0.9 * Math.sin(t);
  setWorldWind(5 * Math.sin(t), 5 * Math.cos(t), strength, i % 3);
  air.tick(t);
  assert.equal(sampleWorldWind(sample), sample);
  const wind = u.uWind.value;
  assert.equal(sample.x, wind.x * wind.z);
  assert.equal(sample.z, wind.y * wind.z);
  assert.equal(wind.w, Math.min(1, i % 3));
  maxError = Math.max(maxError, Math.abs(sample.length() - strength));
  held.x += Math.sin(t) * strength * 1.7 / 60;
  held.y += Math.cos(t) * strength * 1.7 / 60;
  maxCloudError = Math.max(maxCloudError, held.distanceTo(cloud));
  setGroundMotion(sample.x, sample.z, 0.2, 0.45, i, -i);
  assert.deepEqual(u.uGroundOrigin.value.toArray(), [i, -i]);
  assert.deepEqual(u.uGroundMotion.value.toArray(), [sample.x, .2, sample.z, .45]);
}
assert.ok(maxError < 1e-12);
assert.ok(maxCloudError < 1e-10);
setWorldWind(NaN, 1, 1);
assert.equal(sampleWorldWind(sample).length(), 0);
setWorldWind(1, 0, 99, Infinity);
assert.deepEqual(u.uWind.value.toArray(), [1, 0, 2, 0]);
setWorldWind(0, 0, 1);
assert.deepEqual(u.uWind.value.toArray(), [1, 0, 0, 0]);
setWorldWind(-3, 4, 1.5, -1);
assert.deepEqual(u.uWind.value.toArray(), [-.6, .8, 1.5, 0]);
setWorldWind(1e-9, 0, 1, 1);
assert.deepEqual(u.uWind.value.toArray(), [-.6, .8, 0, 0]);
setWorldWind(1, 0, Infinity);
assert.equal(sampleWorldWind(sample).length(), 0);
air.field.step(sample.set(2, 3, 4), 3, 0.15, 1 / 60, false);
setGroundMotion(1, -2, -0.1, 1.5);
assert.deepEqual(u.uGroundOrigin.value.toArray(), [2, 4]);
assert.deepEqual(u.uGroundMotion.value.toArray(), [1, 0, -2, 1]);
air.field.clear();
setGroundMotion(2, 1, 2, 1);
assert.equal(u.uGroundMotion.value.w, 0);
setGroundMotion(2, 1, 2, 0.4, 27, 5);
assert.deepEqual(u.uGroundOrigin.value.toArray(), [27, 5]);
assert.deepEqual(u.uGroundMotion.value.toArray(), [2, 2, 1, .4]);
setGroundMotion(0, 0, 0, 0);
assert.deepEqual(u.uGroundMotion.value.toArray(), [0, 0, 0, 0]);
const badMotion = [
  [NaN, 1, 2, 1, 27, 5], [2, Infinity, 2, 1, 27, 5], [2, 1, NaN, 1, 27, 5],
  [2, 1, 2, -1, 27, 5], [2, 1, 2, Infinity, 27, 5], [2, 1, 2, 1, 27],
  [2, 1, 2, 1, undefined, 5], [2, 1, 2, 1, NaN, 5], [2, 1, 2, 1, 27, Infinity],
];
for (const args of badMotion) {
  setGroundMotion(2, 1, 2, .4, 7, -5);
  setGroundMotion(...args);
  assert.deepEqual(u.uGroundMotion.value.toArray(), [0, 0, 0, 0]);
  assert.deepEqual(u.uGroundOrigin.value.toArray(), [7, -5]);
}
air.setDischarge(sample, -1);
assert.equal(u.uStormArc.value.w, 0);
air.setDischarge(sample, 2);
assert.equal(u.uStormArc.value.w, 1);
air.setDischarge(sample.set(-8, 25, 16), 0.8);
assert.deepEqual(u.uStormArc.value.toArray(), [-8, 25, 16, 0.8]);
held.copy(cloud);
const rainHeld = weather.travel.clone();
air.setInterior(new api.DirectionalLight());
assert.equal(weather.update(.1, camera), 0);
assert.equal(weather.lightningBolts[0].group.visible, false);
air.tick(steps / 60 + .1);
assert.ok(weather.travel.equals(rainHeld));
assert.ok(cloud.equals(held));
const snow = api.computeLook('light', 'start', 'snow');
api.syncAaaMaterialWeather(snow);
assert.deepEqual(u.uValleyMist.value.toArray(), [0, 0]);
assert.equal(u.uSquall.value, 0);
assert.equal(u.uHighland.value, 0);
air.setDischarge(sample, 1);
setWorldWind(1, 2, 1);
setGroundMotion(2, 1, 2, 1, 27, 5);
assert.equal(u.uGroundMotion.value.w + u.uStormArc.value.w + u.uFrost.value + sampleWorldWind(sample).length(), 0);
air.setInterior(null);
assert.equal(u.uHighland.value, 1);
assert.equal(u.uFrost.value, snow.frostAmount);
assert.ok(u.uFrost.value > 0);
assert.equal(u.uStormArc.value.w, 0);
assert.deepEqual(u.uValleyMist.value.toArray(), [.15, 0]);
assert.ok(Math.abs(sampleWorldWind(sample).length() - 1) < 1e-12);
for (const [key, wrapper, value] of refs) {
  assert.equal(u[key], wrapper);
  assert.equal(shader.uniforms[key], wrapper);
  if (typeof value === 'object') assert.equal(u[key].value, value);
}

const { assertHdManifest, isHdAssetUrl, toHdAssetUrl, resolveHdAssetUrl } = api;
const files = ['车站 模型\\lod0.glb', '车站 模型\\lod1.glb'].map((path, i) => ({
  url: toHdAssetUrl(path), bytes: 8000 / (i + 1), sha256: String(i).repeat(64),
}));
const resolved = resolveHdAssetUrl(files[0].url, 'https://example.invalid/game/v2/pack/pack-manifest.json');
assert.equal(decodeURI(resolved), 'https://example.invalid/game/v2/pack/车站 模型/lod0.glb');
const invalidPaths = ['../a.glb', 'a/./b.glb', 'a//b.glb', '/a.glb', 'https://example.invalid/a.glb',
  'Z:\\a.glb', '%2e%2e/a.glb', 'dir\\a.glb', 'dir?/a.glb', 'dir#/a.glb', 'NUL.glb', 'a.png'];
for (const path of invalidPaths) assert.ok(!isHdAssetUrl(path));
const models = api.HD_RIGS.map((rig, i) => ({
  entityId: 'specimen_' + i, kind: 'pet', rig, heightM: 1.4, lod0: files[0], lod1: files[1],
  ...structuredClone(api.HD_RIG_REQUIREMENTS[rig]),
}));
const good = { version: 1, models };
assertHdManifest(good);
const first = models[0];
assert.deepEqual(Object.keys(first).sort(), [...schema.$defs.model.required].sort());
assert.deepEqual(Object.keys(first.lod0).sort(), [...schema.$defs.file.required].sort());
for (const model of models) {
  for (const key of ['bones', 'sockets', 'clips']) {
    assert.throws(() => assertHdManifest({ ...good, models: [{ ...model, [key]: model[key].slice(1) }] }),
      /Invalid HD pack manifest/);
  }
}
assertHdManifest({ version: 1, models: [{ ...first, kind: 'boss', clips: [...first.clips, ...api.HD_BOSS_CLIPS] }] });
const invalidModels = [
  { entityId: 'display name' }, { kind: 'unknown' }, { rig: 'unknown' }, { heightM: 0 },
  { lod1: undefined }, { lod1: first.lod0 }, { lod0: { ...first.lod0, bytes: -2 } },
  { lod0: { ...first.lod0, sha256: '0' } }, { lod0: { ...first.lod0, url: '../bad.glb' } },
  { lod1: { ...first.lod1, url: first.lod0.url } },
  { lod1: { ...first.lod1, sha256: first.lod0.sha256 } },
  { lod0: { ...first.lod0, bytes: 0.5 } }, { heightM: Infinity },
  { sockets: [...first.sockets, 'anchor'] }, { bones: [...first.bones, first.sockets[0]] },
  { bones: first.bones.slice(1) }, { sockets: [] }, { clips: [...first.clips, 'idle'] }, { kind: 'boss' },
  { source: 'unexpected' },
];
const rejects = [{ version: 2, models }, { version: 1, models: [] }, { version: 1, models: [first, first] },
  ...invalidModels.map(patch => ({ version: 1, models: [{ ...first, ...patch }] }))];
for (const bad of rejects) assert.throws(() => assertHdManifest(bad), /Invalid HD pack manifest/);
console.log(JSON.stringify({ status: 'PASS', owners: owners.length, mode: api.useSettings.getState().gameMode,
  ruins: api.RUIN_IDS.length, gates: api.ADVENTURE_GATES.length,
  windWriter: api.WeatherSystem.name, maxCloudError, maxRainError, flashes,
  mistCases: mistCases.length + api.WEATHER_PRESETS.length, invalidMotion: badMotion.length,
  steps, maxWindError: maxError, uniformRefs: refs.length, weatherPresets: api.WEATHER_PRESETS.length,
  rigs: models.length, invalidPaths: invalidPaths.length, invalidManifests: rejects.length + 3 * models.length }));
