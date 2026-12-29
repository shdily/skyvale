#!/usr/bin/env node
/** CPU-only. All destructive test cases use scratch copies, never the installed pack. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';
import { build as bundle } from 'esbuild';
import { build } from 'vite';
import { productionPack } from './regression/production-pack.mjs';

const web = fileURLToPath(new URL('../../', import.meta.url));
const { values: args } = parseArgs({ options: {
  pack: { type: 'string' }, dist: { type: 'string' }, mapping: { type: 'string' },
  'require-pack': { type: 'boolean' }, 'cpu-only': { type: 'boolean' },
} });
if (args['cpu-only'] && (args.pack || args.dist || args.mapping || args['require-pack'])) {
  throw new Error('--cpu-only uses scratch assets exclusively');
}
const installed = args['cpu-only'] ? undefined : productionPack(web, args.pack);
const mapping = resolve(web, args.mapping || 'private-assets/work/mapping.json');
const cache = join(web, '.cache');
mkdirSync(cache, { recursive: true });
const root = mkdtempSync(join(cache, 'hd-gate-'));
const fixture = join(root, 'private-assets/hd-pack');
const apiFile = join(root, 'plugin.mjs');
const art = join(web, 'src/world/nodes/art');
const entry = join(root, 'entry.js');
const envKeys = ['SKYVALE_ASSET_PACK_DIR', 'VITE_HD_ASSET_BASE_URL', 'VITE_ASSET_TIER', 'STRICT_ALL_ORGANIC_HD'];
const originalEnv = { ...process.env };
for (const key of envKeys) delete process.env[key];

const write = (file, bytes) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
};
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const align = (bytes, fill = 0) => Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);
const ints = (...array) => Buffer.from(Uint32Array.from(array).buffer);

/** A real triangle with a skin, identity inverse bind matrices, UVs, embedded PNG and named clips. */
function makeGlb(model, lod, mutate = () => {}) {
  const chunks = [], bufferViews = [], accessors = [];
  const view = bytes => {
    const byteOffset = chunks.reduce((n, b) => n + b.length, 0);
    chunks.push(align(bytes));
    return bufferViews.push({ buffer: 0, byteLength: bytes.length, byteOffset }) - 1;
  };
  const attr = (type, count, data, componentType = 5126) => accessors.push({
    bufferView: view(Buffer.from(data.buffer)), componentType, type, count,
  }) - 1;
  const f = values => Float32Array.from(values);
  const attributes = {
    POSITION: attr('VEC3', 3, f([0, 0, 0, lod ? .7 : 1, 0, 0, 0, 1, 0])),
    TEXCOORD_0: attr('VEC2', 3, f([0, 0, 1, 0, 0, 1])),
    JOINTS_0: attr('VEC4', 3, new Uint8Array(12), 5121),
    WEIGHTS_0: attr('VEC4', 3, f([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])),
  };
  const names = [...model.bones, ...model.sockets];
  const nodes = names.map(name => ({ name }));
  nodes[0].children = names.slice(1).map((_, i) => i + 1);
  nodes.push({ mesh: 0, skin: 0 });
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inverseBindMatrices = attr('MAT4', model.bones.length, f(model.bones.flatMap(() => identity)));
  const input = attr('SCALAR', 2, f([0, 1]));
  const output = attr('VEC3', 2, f([0, 0, 0, 0, .1, 0]));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const image = { mimeType: 'image/png', bufferView: view(png) };
  const binary = Buffer.concat(chunks);
  const slot = { index: 0 };
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, nodes.length - 1] }], nodes,
    buffers: [{ byteLength: binary.length }], bufferViews, accessors,
    meshes: [{ primitives: [{ material: 0, attributes }] }],
    skins: [{ joints: model.bones.map((_, i) => i), inverseBindMatrices }],
    animations: model.clips.map(name => ({
      name, channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }], samplers: [{ input, output }],
    })),
    materials: [{ pbrMetallicRoughness: { baseColorTexture: slot, metallicRoughnessTexture: slot },
      normalTexture: slot, occlusionTexture: slot }],
    textures: [{ source: 0 }], images: [image],
  };
  mutate(doc, binary);
  const header = align(Buffer.from(JSON.stringify(doc)), 32);
  return Buffer.concat([ints(0x46546c67, 2, 28 + header.length + binary.length, header.length, 0x4e4f534a),
    header, ints(binary.length, 0x004e4942), binary]);
}

/** Use Node's native TS loader for isolated CPU tests, without invoking a bundler or starting a server. */
async function cpuApi() {
  const { registerHooks } = await import('node:module');
  const sourceRoot = new URL('../../src/', import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts')) {
        const target = new URL(specifier + '.ts', context.parentURL);
        if (existsSync(target)) return { url: target.href, shortCircuit: true };
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url.startsWith(sourceRoot) && url.endsWith('.json') && !context.importAttributes.type) {
        const data = readFileSync(new URL(url), 'utf8');
        return { format: 'module', shortCircuit: true,
          source: 'const data=' + data + '; export default data; export const palettes=data.palettes;' };
      }
      return next(url, context);
    },
  });
  try {
    return Object.assign({}, ...await Promise.all([
      import('../assetOverlayPlugin.ts'), import('../coarseAssets.ts'), import('../meshpackPlugin.ts'),
      import('../hdPack.ts'), import('../../src/world/nodes/hdContract.ts'),
      import('../../src/world/nodes/art/meshColumns.ts'),
    ]));
  } finally {
    hooks.deregister();
  }
}

async function loadApi() {
  if (args['cpu-only']) return cpuApi();
  await bundle({
    absWorkingDir: web, platform: 'node', format: 'esm', bundle: true, packages: 'external', outfile: apiFile,
    stdin: { loader: 'ts', resolveDir: web, contents: [
      "export * from './scripts/assetOverlayPlugin'", "export * from './scripts/coarseAssets'",
      "export * from './scripts/hdPack'", "export * from './src/world/nodes/hdContract'",
      "export * from './scripts/meshpackPlugin'", "export * from './src/world/nodes/art/meshColumns'",
    ].join('\n') },
  });
  return import(pathToFileURL(apiFile).href);
}

async function run() {
  const api = await loadApi();
  checkExactEntityIds(api);
  const { HD_MANIFEST_NAME: manifestName, REQUIRED_NAME: requiredName } = api;
  const schema = json(join(web, 'public/pack-manifest.schema.json'));
  const modelSpec = schema.$defs.model.properties;
  assert.deepEqual(modelSpec.kind.enum, api.HD_KINDS);
  assert.deepEqual(modelSpec.rig.enum, api.HD_RIGS);
  assert.equal(schema.properties.version.const, api.HD_MANIFEST_VERSION);
  const url = new RegExp(schema.$defs.file.properties.url.pattern);
  for (const name of ['英雄 1/lod0.glb', 'a.glb', '/a.glb', '../a.glb', 'a//a.glb', 'a%20b.glb', 'a/../a.glb']) {
    assert.equal(url.test(name), api.isHdAssetUrl(name), name);
  }
  function install(models, mutate) {
    for (const model of models) {
      for (const [index, lod] of ['lod0', 'lod1'].entries()) {
        const data = makeGlb(model, index, mutate);
        const url = model.entityId + '/测试 ' + lod + '.glb';
        model[lod] = { url, bytes: data.length, sha256: api.sha256(data) };
        write(join(fixture, url), data);
      }
    }
    write(join(fixture, manifestName), JSON.stringify({ version: 1, models }));
    write(join(fixture, requiredName), JSON.stringify({ version: 1, entityIds: models.map(m => m.entityId) }));
  }
  const sample = (entityId, kind, rig) => ({ entityId, kind, rig, heightM: 1, ...structuredClone(api.HD_RIG_REQUIREMENTS[rig]) });
  const models = [sample('rowan', 'traveller', 'humanoid'), sample('echo', 'pet', 'winged'),
    sample('foundation', 'pet', 'quadruped'), sample('boss-nan-hydra', 'boss', 'serpentine')];
  models.at(-1).clips.push(...api.HD_BOSS_CLIPS);
  install(models);
  await checkAssemblies(api, models);
  const imports = ['travellers.mesh.json?style=rowan', 'travellers.mesh.json?style=clover',
    'familiars.mesh.json', 'boss.mesh.json', 'pets.mesh.json'];
  await checkCompression(api, models, imports);
  if (args['cpu-only']) {
    const missing = join(fixture, models[0].lod1.url);
    unlinkSync(missing);
    await assert.rejects(api.readHdPack(fixture, true, false), /ENOENT/);
    install(models, doc => { delete doc.materials[0].normalTexture; });
    await assert.rejects(api.readHdPack(fixture, true, false), /texture slot/);
    install(models, (doc, bin) => bin.writeUInt32BE(0, doc.bufferViews[doc.images[0].bufferView].byteOffset + 16));
    await assert.rejects(api.readHdPack(fixture, true, false), /texture dimensions/);
    console.log('[hd-only] CPU PASS missing=1 badTextures=2 builds=0');
    return;
  }
  const fromRoot = path => JSON.stringify(relative(root, path).replaceAll('\\', '/'));
  write(entry, imports.map((name, i) => 'import m' + i + ' from ' + fromRoot(join(art, name)) + ';').join('\n') +
    '\nimport { ASSET_TIER } from ' + fromRoot(join(web, 'src/world/nodes/assetRegistry.ts')) +
    ';\nconsole.log(ASSET_TIER,m0,m1,m2,m3,m4);');
  const trialDist = join(root, 'dist');
  const buildTrial = (mode, writeOutput = false, compress = false) => build({
    mode, root, cacheDir: join(root, 'cache'), configFile: false, logLevel: 'silent',
    plugins: [api.assetOverlayPlugin(), ...(compress ? [api.meshpackPlugin()] : [])],
    build: { write: writeOutput, outDir: trialDist, minify: false, rollupOptions: { input: entry } },
  });
  const code = result => result.output.filter(o => o.type === 'chunk').map(o => o.code).join('\n');
  const files = result => result.output.filter(o => o.fileName.startsWith('hd-pack/')).map(o => o.fileName);
  const samples = [
    ['travellers', 'rowan_head'], ['familiars', 'echoWing'], ['boss', 'hydraHead'], ['pets', 'cubBody'],
    ['travellers', 'clover_head'], ['familiars', 'shaleTail'], ['boss', 'titanHead'], ['boss', 'heart'],
  ].map(([file, key]) => json(join(art, file + '.mesh.json'))[key].data);
  for (const mode of ['production', 'playtest', 'overlay', 'production-hd']) {
    const output = await buildTrial(mode, true);
    const source = code(output);
    const privateFiles = files(output);
    assert.equal(privateFiles.length, mode === 'overlay' || mode === 'production-hd' ? 9 : 0);
    assert(!privateFiles.some(path => path.includes(requiredName)));
    for (const [i, bytes] of samples.entries()) assert.equal(source.includes(bytes), i >= 4 || mode !== 'production-hd');
    assert(!source.includes(json(join(art, 'travellers.mesh.json')).reef_head.data));
  }
  const trialPack = await api.readHdPack(fixture, true, false);
  checkDist(api, trialPack, trialDist);
  await buildTrial('production-hd', true, true);
  assert(checkDist(api, trialPack, trialDist).frames > 0, 'Missing compressed coarse fixture');
  process.env.VITE_ASSET_TIER = 'hd-only';
  assert(!code(await buildTrial('production')).includes(samples[0]));
  delete process.env.VITE_ASSET_TIER;
  process.env.VITE_HD_ASSET_BASE_URL = 'https://example.invalid/hd';
  const remote = await buildTrial('overlay');
  assert.equal(files(remote).length, 0);
  assert(code(remote).includes('overlay'));
  assert.equal(files(await buildTrial('playtest')).length, 0);
  delete process.env.VITE_HD_ASSET_BASE_URL;
  process.env.SKYVALE_ASSET_PACK_DIR = fixture;
  assert.equal(files(await buildTrial('production')).length, 9);
  assert.equal(files(await buildTrial('oss')).length, 0);
  delete process.env.SKYVALE_ASSET_PACK_DIR;
  process.env.STRICT_ALL_ORGANIC_HD = '1';
  await assert.rejects(buildTrial('production-hd'), /Uncovered organic IDs.*sky-whale/);
  delete process.env.STRICT_ALL_ORGANIC_HD;

  const checkMissing = (directory, url) => {
    const source = join(directory, url);
    const removed = source + '.withdrawn';
    // Only the temporary copy is mutated. The installed pack stays readable
    // throughout a full regression run.
    const probe = join(root, 'negative.mjs');
    write(probe, [
      "import { build } from 'vite';", "import { assetOverlayPlugin } from './plugin.mjs';",
      "await build({mode:'production-hd',configFile:false,logLevel:'silent',plugins:[assetOverlayPlugin()],",
      "build:{write:false,rollupOptions:{input:'entry.js'}}});",
    ].join('\n'));
    renameSync(source, removed);
    let proc;
    try {
      assert(!existsSync(source), 'Scratch file still exists after removal');
      proc = spawnSync(process.execPath, ['--single-threaded',probe], {
        cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, SKYVALE_ASSET_PACK_DIR: directory },
      });
    } finally {
      renameSync(removed, source);
    }
    assert.equal(proc.status, 1, 'Missing asset must stop the production build with exit 1');
    assert.ok(proc.stderr.includes('ENOENT'), 'Build failed for a reason other than missing file');
    assert(proc.stderr.includes(basename(url)), 'Build did not identify the withdrawn file');
  };
  checkMissing(fixture, models[0].lod1.url);
  const manifestFile = join(fixture, manifestName);
  const manifest = readFileSync(manifestFile);
  const changeManifest = async (mutate, expected) => {
    const doc = json(manifestFile);
    mutate(doc);
    write(manifestFile, JSON.stringify(doc));
    await assert.rejects(buildTrial('production-hd'), expected);
    write(manifestFile, manifest);
  };
  await changeManifest(doc => doc.models.pop(), /required-entities/);
  await changeManifest(doc => doc.models[0].lod0.bytes++, /size mismatch/);
  await changeManifest(doc => doc.models[0].lod1.sha256 = '0'.repeat(64), /SHA-256 mismatch/);
  await changeManifest(doc => doc.models[0].lod0.url = '../bad.glb', /manifest/);
  await changeManifest(doc => doc.models[1].entityId = 'rowan', /manifest/);
  const requiredFile = join(fixture, requiredName);
  const required = readFileSync(requiredFile);
  unlinkSync(requiredFile);
  await assert.rejects(buildTrial('production-hd'), /required-entities/);
  assert.equal(files(await buildTrial('overlay')).length, 9);
  write(requiredFile, required);
  const tests = [
    [doc => delete doc.materials[0].normalTexture, /texture slot/],
    [doc => delete doc.materials[0].occlusionTexture, /texture slot/],
    [doc => delete doc.materials[0].pbrMetallicRoughness.baseColorTexture, /texture slot/],
    [doc => delete doc.materials[0].pbrMetallicRoughness.metallicRoughnessTexture, /texture slot/],
    [doc => doc.images[0].uri = 'missing.png', /external URI/],
    [doc => doc.images[0].bufferView = 1234, /bufferView/],
    [(doc, bin) => bin.writeUInt32BE(0, doc.bufferViews[doc.images[0].bufferView].byteOffset + 16), /texture dimensions/],
    [doc => doc.nodes[doc.skins[0].joints.length].name = 'missing', /socket/],
    [doc => doc.nodes[0].name = 'missing', /bone root/],
    [doc => doc.nodes[1].scale = [1, 0, 1], /scale/],
    [(doc, bin) => bin.writeUInt8(255, doc.bufferViews[2].byteOffset), /skin influence/],
    [(doc, bin) => bin.writeFloatLE(0, doc.bufferViews[3].byteOffset), /skin weight sum/],
    [doc => doc.animations.pop(), /clip/],
    [(doc, bin) => bin.fill(0, doc.bufferViews[4].byteOffset, doc.bufferViews[4].byteOffset + 64), /singular matrix/],
  ];
  for (const [mutate, expected] of tests) {
    install(models, mutate);
    await assert.rejects(buildTrial('production-hd'), expected);
  }
  install(models);
  const leaked = join(root, 'public/copy.dat');
  write(leaked, readFileSync(join(fixture, models[0].lod0.url)));
  await assert.rejects(buildTrial('production'), /Private asset in public/);
  const texture = Buffer.from('synthetic private texture QA, excluded even when renamed');
  write(join(fixture, 'private.webp'), texture);
  write(leaked, texture);
  await assert.rejects(buildTrial('production'), /Private asset in public/);
  write(leaked, 'data:image/webp;base64,' + texture.toString('base64'));
  await assert.rejects(buildTrial('production'), /Private asset in public/);
  write(leaked, manifest);
  await assert.rejects(buildTrial('production'), /Private asset in public/);
  unlinkSync(leaked);
  const coarseCopy = join(root, 'public/renamed.mesh.json');
  write(coarseCopy, JSON.stringify({ data: samples[0] }));
  await assert.rejects(buildTrial('production-hd', true), /Unfiltered coarse mesh/);
  unlinkSync(coarseCopy);
  await testRuntime(api, manifest);

  const source = args.mapping || (args['require-pack'] && existsSync(mapping)) ? json(mapping).models : undefined;
  if (source) {
    const mapped = new Set(source.map(item => item.entityId));
    assert.equal(mapped.size, source.length);
    assert(source.every(item => api.isHdEntityId(item.entityId) && item.gameId === item.entityId &&
      api.HD_KINDS.includes(item.kind) && api.HD_RIGS.includes(item.rig)));
    const gaps = api.organicGaps(mapped);
    const removed = excludedPayloads(api, mapped);
    const bytes = [...removed].reduce((sum, data) => sum + data.length, 0);
    console.log('[hd-only] mapped=' + mapped.size + ' excludedPayloads=' + removed.size +
      ' excludedChars=' + bytes + ' gaps=' + JSON.stringify(gaps));
  }
  if (existsSync(join(installed, manifestName)) || args['require-pack'] || args.pack || args.dist) {
    const real = await api.readHdPack(installed, true, false);
    if (args['require-pack']) assert(real.covered.size >= 27, 'Expected at least 27 production entities');
    if (source) {
      const actual = new Map(json(join(installed, manifestName)).models.map(item => [item.entityId, item]));
      for (const { entityId, kind, rig } of source) {
        assert.equal(actual.get(entityId)?.kind, kind, entityId);
        assert.equal(actual.get(entityId)?.rig, rig, entityId);
      }
    }
    const copy = join(root, 'installed-copy');
    for (const [path, bytes] of real.files) write(join(copy, path.slice(api.PACK_PATH.length)), bytes);
    write(join(copy, requiredName), readFileSync(join(installed, requiredName)));
    // Exercise every LOD in the real pack. A generic failure on the first
    // entity cannot satisfy the file-specific error check for a later one.
    const models = json(join(copy, manifestName)).models;
    const paths = new Set(models.flatMap(({lod0, lod1}) => [lod0.url, lod1.url]));
    for (const file of paths) checkMissing(copy, file);
    console.log('[hd-only] withdrawnFiles=' + paths.size + ' expectedFailures=' + paths.size +
      ' lodEntries=' + (models.length * 2));
    if (args.dist) checkDist(api, real, resolve(web, args.dist));
    console.log('[hd-only] realModels=' + real.covered.size + ' gaps=' + JSON.stringify(real.gaps));
  } else console.log('[hd-only] installed pack not present, production coverage not tested');
  console.log('[hd-only] PASS modes=4 samples=8 fixtureNegativeBuilds=' + (tests.length + 13) + ' missingFileExit=1');
}

async function testRuntime(api, manifest) {
  const entryPoints = [join(web, 'src/world/nodes/assetRegistry.ts')];
  const compile = async define => {
    const result = await bundle({ entryPoints, bundle: true, write: false, platform: 'node',
      format: 'esm', packages: 'external', define });
    return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
  };
  const oss = await compile({});
  await oss.initAssetRegistry();
  assert.equal(oss.ASSET_TIER, 'oss');
  assert.equal(oss.getHdModels().length, 0);
  const original = globalThis.fetch;
  globalThis.document = { baseURI: 'https://skyvale.invalid/sub/game/' };
  let broken = false;
  const requests = [];
  globalThis.fetch = async url => {
    const path = decodeURIComponent(new URL(url).pathname);
    requests.push(path);
    assert(path.startsWith('/sub/game/hd-pack/'));
    const bytes = readFileSync(join(fixture, path.slice('/sub/game/hd-pack/'.length)));
    if (broken) bytes[bytes.length - 1] ^= 1;
    return new Response(bytes);
  };
  try {
    const define = {
      __SKYVALE_ASSET_TIER__: '"overlay"', __SKYVALE_HD_MANIFEST__: '"./hd-pack/pack-manifest.json"',
      __SKYVALE_HD_DIGEST__: JSON.stringify(api.sha256(manifest)),
    };
    const overlay = await compile(define);
    assert.throws(() => overlay.getHdModel('rowan'), /initAssetRegistry/);
    await Promise.all([overlay.initAssetRegistry(), overlay.initAssetRegistry()]);
    assert.equal(requests.length, 1);
    assert.equal(overlay.getHdModel('shale'), undefined);
    const rowan = overlay.getHdModel('rowan');
    assert.equal((await overlay.fetchHdModel(rowan, 'lod0')).byteLength, rowan.lod0.bytes);
    broken = true;
    await assert.rejects(overlay.fetchHdModel(rowan, 'lod1'), /SHA-256 mismatch/);
    const production = await compile({ ...define, __SKYVALE_ASSET_TIER__: '"hd-only"' });
    await assert.rejects(production.initAssetRegistry(), /SHA-256 mismatch/);
    assert.throws(() => production.getHdModel('rowan'), /initAssetRegistry/);
  } finally {
    globalThis.fetch = original;
    delete globalThis.document;
  }
}

/** NPCs, enemies and sanctuary guardians all query the registry using def.id. */
function checkExactEntityIds(api) {
  const catalog = name => json(join(web, 'src/world/rpg', name + '.json'));
  const actors = [...catalog('residents'), ...catalog('adversaries')];
  const sanctuaries = catalog('sanctuaryContent');
  const aliases = new Set([...actors.map(item => item.archetype), ...sanctuaries.map(site => site.id)]);
  const ids = [...actors.map(item => item.id), ...sanctuaries.map(site => site.eliteEnemy.id)];
  const baseline = api.organicGaps(new Set());
  assert.deepEqual(api.organicGaps(aliases), baseline.filter(id => !aliases.has(id)),
    'Archetypes and sanctuary IDs cannot stand in for actor IDs');
  for (const id of ids) {
    assert(baseline.includes(id), 'Missing catalog ID ' + id);
    assert.deepEqual(api.organicGaps(new Set([id])), baseline.filter(item => item !== id),
      'An exact ID must only remove its own gap: ' + id);
  }
  const mesh = json(join(art, 'boss.mesh.json'));
  const keep = covered => api.filterCoarseMesh('boss', mesh, null, covered);
  assert.deepEqual(Object.keys(keep(aliases)), Object.keys(mesh), 'An archetype removed coarse boss geometry');
  const parts = [['boss-nan-hydra', 'hydraHead'], ['boss-blind-titan', 'titanHead'], ['boss-entropy-overlord', 'owlHead']];
  for (const [id] of parts) {
    const kept = keep(new Set([...aliases, id]));
    assert(kept.heart, 'Shared boss heart removed early');
    for (const [owner, key] of parts) assert.equal(Object.hasOwn(kept, key), id !== owner, id + '/' + key);
  }
  assert.deepEqual(keep(new Set(actors.filter(actor => actor.isBoss).map(actor => actor.id))), {});
  assert.equal(api.coarseExclusions(aliases).modules.size, 0);
  for (const [id, key] of parts) {
    const plan = api.coarseExclusions(new Set([id]));
    assert(plan.markers.has(key));
    assert.equal(plan.modules.size, 1);
  }
  const all = api.coarseExclusions(new Set([...ids, 'foundation', 'sky-whale']));
  assert.equal(all.modules.size, 7);
  assert(all.modules.has('coarseBossRig'));
  console.log('[hd-only] actorIds=' + ids.length + ' rejectedAliases=' + aliases.size + ' bossVariants=' + parts.length);
}

/** Exercise the same plugin hooks in isolation. No renderer, bundler or real pack is needed. */
async function checkAssemblies(api, models) {
  const publicDir = join(root, 'test-public');
  const previews = ['rowan', 'clover', 'reef', 'dusk', 'alder'].map(id => 'art/travellers/' + id + '.webp');
  for (const file of [...previews, 'other.txt']) write(join(publicDir, file), 'fixture ' + file);
  const covered = new Set(models.map(m => m.entityId));
  const expected = ['coarseBossHydra', 'coarseFoundation', 'coarseStarterPortrait'];
  const retained = ['coarseBossRig', 'coarseBossTitan', 'coarseBossOwl', 'coarseSkyWhale'];
  for (const mode of ['production', 'playtest', 'overlay', 'production-hd']) {
    const plugin = api.assetOverlayPlugin();
    const config = await plugin.config({ root }, { mode, command: 'build' });
    const hd = mode === 'production-hd';
    assert.equal(config.build?.copyPublicDir === false, hd);
    plugin.configResolved({ ...config, command: 'build', root, publicDir });
    const output = {};
    plugin.buildStart.call({ addWatchFile() {}, emitFile(file) { output[file.fileName] = file; } });
    assert.equal(previews.filter(file => Object.hasOwn(output, file)).length, hd ? 4 : 0);
    if (hd) {
      assert(!Object.hasOwn(output, previews[0]));
      assert.equal(output['other.txt'].source.toString(), 'fixture other.txt');
    }
    for (const name of [...expected, ...retained]) {
      const id = await plugin.resolveId('./' + name);
      if (!hd || !expected.includes(name)) {
        assert.equal(id, undefined, mode + '/' + name);
        continue;
      }
      assert(id?.startsWith('\0skyvale:stripped:'));
      const source = plugin.load(id);
      const stub = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
      assert.throws(() => stub[api.coarseExclusions(covered).modules.get(name)](), /Missing required HD actor/);
      output[name + '.js'] = { type: 'chunk', code: source, modules: { [id]: {} } };
    }
    plugin.generateBundle({}, output);
    if (!hd) continue;
    const inject = entry => plugin.generateBundle({}, { 'injected.js': entry });
    assert.throws(() => inject({ type: 'chunk', modules: { '/nodes/coarseBossHydra.ts': {} }, code: '' }), /assembly module/);
    assert.throws(() => inject({ type: 'chunk', modules: {}, code: 'function build(){return "starter-head"}' }), /assembly remains/);
    assert.throws(() => inject({ type: 'asset', source: readFileSync(join(publicDir, previews[0])) }), /traveller preview/);
    inject({ type: 'chunk', modules: { '/nodes/coarseBossTitan.ts': {} }, code: 'titanHead' });
  }
  console.log('[hd-only] removedAssemblies=3 retainedAssemblies=4 previewCopies=4 rejectedLeaks=3');
}

function excludedPayloads(api, covered, atlas) {
  const payloads = new Set();
  const retained = new Set();
  for (const file of readdirSync(art).filter(f => f.endsWith('.mesh.json'))) {
    const mesh = json(join(art, file));
    const kept = api.filterCoarseMesh(basename(file, '.mesh.json'), mesh, null, covered);
    if (atlas) for (const [key, part] of Object.entries(mesh)) {
      if (!part.data) continue;
      const raw = gunzipSync(Buffer.from(part.data, 'base64'));
      const digest = api.sha256(raw);
      const candidates = atlas.get(raw.length) ?? new Map();
      atlas.set(raw.length, candidates);
      const group = candidates.get(part.count) ?? new Map();
      candidates.set(part.count, group);
      // Identical bytes may be shared by multiple still-visible actors.
      group.set(digest, Boolean(kept[key]) || group.get(digest) === true);
    }
    for (const data of api.removedCoarsePayloads(mesh, kept)) payloads.add(data);
    for (const data of api.removedCoarsePayloads(kept, {})) retained.add(data);
  }
  for (const data of retained) payloads.delete(data);
  return payloads;
}

/** mc1 holds gzip-compressed columns. A frame has no vertex count, and a JS minifier
 * may move count away from data. Try only counts from source parts of that exact
 * decoded length, then compare the restored bytes, independently of gzip settings. */
function coarseAudit(api, covered) {
  const atlas = new Map();
  const excluded = excludedPayloads(api, covered, atlas);
  const maxOutputLength = Math.max(...atlas.keys());
  const stats = { frames: 0, bytes: 0, excluded: excluded.size };
  function inspect(bytes, file) {
    for (const encoded of excluded) assert(!bytes.includes(encoded), 'Coarse payload remains: ' + file);
    if (!bytes.includes(api.MESH_COLUMNS)) return;
    const pattern = new RegExp(api.MESH_COLUMNS + '([A-Za-z0-9+/]+={0,2})', 'g');
    for (const [, encoded] of bytes.toString('latin1').matchAll(pattern)) {
      const gzip = Buffer.from(encoded, 'base64');
      assert.equal(gzip.toString('base64'), encoded, 'Invalid mc1 base64 in ' + file);
      const columns = gunzipSync(gzip, { maxOutputLength });
      let permitted;
      for (const [count, byDigest] of atlas.get(columns.length) ?? []) {
        const restored = api.restoreMeshColumns(columns, count);
        const digest = api.sha256(restored);
        if (byDigest.has(digest)) {
          permitted = byDigest.get(digest);
          break;
        }
      }
      assert(permitted !== undefined, 'Unknown mc1 geometry in ' + file);
      assert(permitted, 'Covered mc1 geometry remains in ' + file);
      stats.frames++;
      stats.bytes += columns.length;
    }
  }
  return { inspect, stats };
}

async function checkCompression(api, models, imports) {
  const covered = new Set(models.map(model => model.entityId));
  const audit = coarseAudit(api, covered);
  const probe = join(root, 'encoded.js');
  const controls = ['rowan_head', 'clover_head', 'echoWing', 'hydraHead', 'cubBody'];
  let banned, allowed;
  for (const mode of ['production', 'playtest', 'overlay', 'production-hd']) {
    const overlay = api.assetOverlayPlugin();
    const config = await overlay.config({ root }, { mode, command: 'build' });
    const hd = mode === 'production-hd';
    assert.equal(JSON.parse(config.define.__SKYVALE_ASSET_TIER__), hd ? 'hd-only' : mode === 'overlay' ? 'overlay' : 'oss');
    const codec = api.meshpackPlugin();
    codec.configResolved(config);
    const chunks = [];
    for (const [i, name] of imports.entries()) {
      const path = join(art, name.split('?')[0]);
      const id = await overlay.resolveId.call({
        resolve: async () => ({ id: path }), addWatchFile() {},
      }, name, entry);
      const source = id ? overlay.load(id) : readFileSync(path, 'utf8');
      const encoded = codec.transform(source, id || path).code;
      const parts = JSON.parse(id ? encoded.slice('export default '.length, -1) : encoded);
      assert.equal(Object.hasOwn(parts, controls[i]), !hd || i === 1, mode + '/' + name);
      if (!hd && i === 0) banned = parts.rowan_head.data;
      if (hd && i === 1) allowed = parts.clover_head.data;
      chunks.push(encoded);
    }
    if (hd) {
      write(probe, chunks.join('\n'));
      audit.inspect(readFileSync(probe), 'encoded.js');
      assert(audit.stats.frames > 0 && audit.stats.bytes > 0);
    }
  }
  assert(banned.startsWith(api.MESH_COLUMNS) && allowed.startsWith(api.MESH_COLUMNS));
  const columns = frame => gunzipSync(Buffer.from(frame.slice(api.MESH_COLUMNS.length), 'base64'));
  const frame = bytes => api.MESH_COLUMNS + gzipSync(bytes, { level: 0 }).toString('base64');
  const check = data => audit.inspect(Buffer.from(JSON.stringify({ data })), 'injected.js');
  // Content must survive re-gzipping. An unknown frame cannot pass as an unclaimed actor.
  check(frame(columns(allowed)));
  assert.throws(() => check(banned), /Covered mc1/);
  const regzipped = frame(columns(banned));
  assert.notEqual(regzipped, banned);
  assert.throws(() => check(regzipped), /Covered mc1/);
  const changed = columns(allowed);
  changed[0] ^= 1;
  assert.throws(() => check(frame(changed)), /Unknown mc1/);
  assert.throws(() => check(json(join(art, 'travellers.mesh.json')).rowan_head.data), /Coarse payload/);
  console.log('[hd-only] codecModes=4 decodedFrames=' + audit.stats.frames +
    ' decodedBytes=' + audit.stats.bytes + ' rejectedPayloads=4');
}

function checkDist(api, pack, dist) {
  const audit = coarseAudit(api, pack.covered);
  const excluded = api.coarseExclusions(pack.covered);
  const previewHashes = new Set();
  for (const name of excluded.previews) {
    const source = join(web, 'public', name);
    if (existsSync(source)) previewHashes.add(api.sha256(readFileSync(source)));
    assert(!existsSync(join(dist, name)), 'Covered traveller preview: ' + name);
  }
  for (const [name, bytes] of pack.files) assert(readFileSync(join(dist, name)).equals(bytes), name);
  assert(!existsSync(join(dist, api.PACK_PATH, api.REQUIRED_NAME)));
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    assert(!file.name.endsWith('.mesh.json'), 'Unfiltered mesh: ' + file.name);
    if (file.name.endsWith('.glb')) {
      assert(pack.files.has(relative(dist, join(file.parentPath, file.name)).replaceAll('\\', '/')), file.name);
      continue;
    }
    const bytes = readFileSync(join(file.parentPath, file.name));
    for (const marker of excluded.markers) assert(!bytes.includes(marker), 'Coarse assembly remains: ' + file.name);
    assert(!previewHashes.has(api.sha256(bytes)), 'Renamed traveller preview: ' + file.name);
    audit.inspect(bytes, file.name);
  }
  console.log('[hd-only] distChecked=' + pack.files.size + ' excludedPayloads=' + audit.stats.excluded +
    ' mc1Frames=' + audit.stats.frames + ' decodedBytes=' + audit.stats.bytes +
    ' excludedModules=' + excluded.modules.size + ' excludedPreviews=' + excluded.previews.size + ' residualBytes=0');
  return audit.stats;
}

try {
  await run();
} finally {
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  if (dirname(root) === cache && basename(root).startsWith('hd-gate-')) rmSync(root, { recursive: true, force: true });
}
