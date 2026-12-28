#!/usr/bin/env node
/**
 * CPU-only local pack compiler. Run from a checkout with npm ci in web/ and the
 * Python prerequisites listed by hd/analyze_sources.py. Blender is only required
 * when incoming UVs are absent or unusable (BLENDER_BIN or the bpy module).
 *
 *   node tools/build_hd_pack.mjs --stage prepare  # match, clean, paint
 *   node tools/build_hd_pack.mjs --stage rig      # bind and animate painted meshes
 *   node tools/build_hd_pack.mjs --stage pack     # validate, compress and install
 *   node tools/build_hd_pack.mjs --stage verify   # recheck every delivered byte
 *
 * Intermediate data, reports and previous packs stay inside web/private-assets/.
 * No build step contacts the network, modifies public assets or writes to model/.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseGlb, sha256 } from './hd/glb_io.mjs';
import { getRigNames, packModel } from './hd/pack_model.mjs';

const { values } = parseArgs({ options: {
  root: { type: 'string' }, stage: { type: 'string', default: 'pack' },
  entity: { type: 'string' }, fixture: { type: 'string' }, help: { type: 'boolean', short: 'h' },
} });
const { stage, entity, fixture } = values;
if (values.help) {
  console.log('node tools/build_hd_pack.mjs [--root <project>] --stage analyze|clean|paint|prepare|rig|check|pack|verify|all');
  console.log('prepare = analyze + clean + paint. all = prepare + rig + pack + verify.');
  console.log('check = compress in memory, without publishing. pack is the default stage.');
  console.log('--entity <id> is valid for paint and check. check --entity <id> --fixture <work-relative.glb> tests a fixture.');
  process.exit(0);
}
assert(['analyze', 'clean', 'paint', 'prepare', 'rig', 'check', 'pack', 'verify', 'all'].includes(stage), 'Unknown stage');
assert(!entity || ['paint', 'check'].includes(stage), 'Partial publication is disabled');
assert(!fixture || (stage === 'check' && entity), 'Fixtures are only valid for a single non-publishing check');
const tools = dirname(fileURLToPath(import.meta.url));
const root = realpathSync(resolve(values.root ?? join(tools, '..')));
const web = join(root, 'web'), privateRoot = join(web, 'private-assets');
const work = join(privateRoot, 'work'), destination = join(privateRoot, 'hd-pack');
const requireWeb = createRequire(join(web, 'package.json'));
const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const binaryJson = obj => Buffer.from(JSON.stringify(obj) + '\n');
const writeJson = (path, obj) => {
  writeFileSync(path + '.part', binaryJson(obj));
  renameSync(path + '.part', path);
};
mkdirSync(work, { recursive: true });
assert.equal(realpathSync(work), work, 'Refusing a redirected private workspace');
if (existsSync(destination)) assert.equal(realpathSync(destination), destination, 'Refusing a redirected pack');

function python(script, args = []) {
  const local = join(tools, 'hd', script);
  const path = existsSync(local) ? local : join(root, 'tools', 'hd', script);
  const result = spawnSync(process.env.PYTHON || 'python', ['-B', path, ...args], {
    cwd: root, stdio: 'inherit', env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1' },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, script + ' failed');
}

const prepare = stage === 'prepare' || stage === 'all';
if (prepare || stage === 'analyze') python('analyze_sources.py', ['--root', root]);
if (prepare || stage === 'clean') python('repair_sources.py', ['--root', root]);
if (prepare || stage === 'paint') {
  python('paint_pbr.py', ['--root', root, '--work', work, ...(entity ? ['--entity', entity] : [])]);
}
if (stage === 'rig' || stage === 'all') {
  for (const script of ['rig_humanoid.py', 'rig_land.py', 'rig_air_water.py']) {
    python(script, ['--mapping', join(work, 'mapping.json'), '--input', join(work, 'painted'), '--output', join(work, 'rigged')]);
  }
}
if (!['check', 'pack', 'verify', 'all'].includes(stage)) process.exit(0);

// Execute the exact same public validators as the production plugin. esbuild
// resolves Three's decoder from web/node_modules and never writes a TS bundle.
const { buildSync } = requireWeb('esbuild');
const bundled = buildSync({ stdin: { loader: 'ts', resolveDir: web, contents: [
  "export * from './src/world/nodes/hdContract'",
  "export { assertHdGlb } from './src/world/nodes/hdValidation'",
].join('\n') }, platform: 'node', bundle: true, format: 'esm', write: false });
const { HD_MANIFEST_NAME, assertHdManifest, assertHdGlb, isHdEntityId, toHdAssetUrl } =
  await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const mapping = json(join(work, 'mapping.json'));
const sources = mapping.models.filter(m => !entity || m.entityId === entity);
const ids = sources.map(m => m.entityId);
assert(mapping.version === 1 && ids.length > 0 && ids.every(isHdEntityId), 'Invalid or empty private mapping');
assert.equal(new Set(ids.map(id => id.toLowerCase())).size, ids.length, 'Entity filename collision');
assert.equal(mapping.totalBytes, mapping.models.reduce((n, m) => n + m.bytes, 0), 'Source byte sum mismatch');
const required = { version: 1, entityIds: ids };
const requiredName = 'required-entities.json';
const budget = Math.floor(mapping.totalBytes * .15);
const codecs = requireWeb('meshoptimizer');
const simplifierModule = pathToFileURL(requireWeb.resolve('meshoptimizer/meshopt_simplifier.module.js')).href;
await Promise.all([codecs.MeshoptEncoder.ready, codecs.MeshoptDecoder.ready]);

function readAudit(id) {
  const directory = join(work, 'textures', id);
  const report = json(join(directory, 'audit.json'));
  assert.equal(report.entityId, id);
  assert.equal(sha256(readFileSync(join(work, 'clean', id + '.glb'))), report.cleanHash, 'Stale clean input for ' + id);
  assert.equal(sha256(readFileSync(join(work, 'painted', id + '.glb'))), report.paintedHash, 'Stale painted input for ' + id);
  return { directory, report };
}

function checkSurface(rig, id) {
  const painted = parseGlb(readFileSync(join(work, 'painted', id + '.glb')));
  for (const key of ['POSITION', 'TEXCOORD_0']) {
    const read = glb => glb.accessor(glb.doc.meshes[0].primitives[0].attributes[key]);
    const a = read(painted), b = read(rig);
    assert(a.length === b.length && a.every((value, i) => Math.abs(value - b[i]) < .00001),
      'Rig changed painted vertex order or ' + key + ' for ' + id);
  }
}

async function compile(source) {
  const { entityId, kind, rig, heightM } = source;
  const file = resolve(work, fixture ?? join('rigged', entityId + '.glb'));
  assert(!relative(work, realpathSync(file)).startsWith('..') && realpathSync(file) === file, 'Unexpected rig path');
  const rigBytes = readFileSync(file), input = parseGlb(rigBytes);
  const model = { entityId, kind, rig, heightM, ...getRigNames(input) };
  const { directory, report } = readAudit(entityId);
  checkSurface(input, entityId);
  // Meshoptimizer 0.18's WASM scratch memory can make a later simplify call
  // order-dependent. An isolated instance makes --entity and full runs agree.
  const { MeshoptSimplifier } = await import(simplifierModule + '?entity=' + entityId);
  await MeshoptSimplifier.ready;
  const perModel = { ...codecs, MeshoptSimplifier };
  const files = [], metrics = {
    entityId, rigHash: sha256(rigBytes), clips: model.clips.length,
    tracks: input.doc.animations.reduce((n, clip) => n + clip.channels.length, 0),
    keys: input.doc.animations.reduce((n, clip) => n + clip.channels.reduce((total, ch) =>
      total + input.doc.accessors[clip.samplers[ch.sampler].input].count, 0), 0),
  };
  for (const lod of ['lod0', 'lod1']) {
    const { bytes, report: quality } = packModel(input, model, directory, report, lod, perModel);
    const path = join(destination, 'models', entityId + '.' + lod + '.glb');
    const url = toHdAssetUrl(relative(destination, path));
    model[lod] = { url, bytes: bytes.length, sha256: sha256(bytes) };
    metrics[lod] = quality;
    files.push({ url, bytes });
  }
  assertHdManifest({ version: 1, models: [model] });
  for (const file of files) await assertHdGlb(file.bytes, model, true);
  assert(metrics.lod1.triangles < metrics.lod0.triangles, 'Identical geometry tiers');
  console.log(entityId, metrics.lod0.triangles + '/' + metrics.lod1.triangles + ' triangles,',
    model.lod0.bytes + model.lod1.bytes, 'bytes');
  return { model, files, metrics };
}

async function verify(dir) {
  const manifest = json(join(dir, HD_MANIFEST_NAME));
  assertHdManifest(manifest);
  assert.deepEqual(json(join(dir, requiredName)), required);
  assert.deepEqual(manifest.models.map(m => m.entityId), ids);
  const expected = new Set([HD_MANIFEST_NAME, requiredName]);
  let bytes = 0;
  for (const [i, model] of manifest.models.entries()) {
    const { directory, report } = readAudit(model.entityId);
    for (const key of ['kind', 'rig', 'heightM']) assert.equal(model[key], sources[i][key]);
    let previous = Infinity;
    for (const lod of ['lod0', 'lod1']) {
      const file = model[lod];
      assert(!expected.has(file.url), 'Duplicate asset path');
      expected.add(file.url);
      const path = join(dir, file.url);
      assert.equal(realpathSync(path), path, 'Redirected pack item');
      const data = readFileSync(path);
      assert.equal(data.length, file.bytes);
      assert.equal(sha256(data), file.sha256);
      await assertHdGlb(data, model, true);
      const glb = parseGlb(data, codecs.MeshoptDecoder);
      const primitive = glb.doc.meshes[0].primitives[0];
      const count = glb.doc.accessors[primitive.indices].count;
      assert(count < previous, 'Missing geometric LOD');
      previous = count;
      const tier = report[lod];
      assert(!tier.blank && tier.size === (lod === 'lod0' ? 1024 : 512));
      assert.equal(glb.doc.images.length, 3);
      for (const image of glb.doc.images) {
        assert.equal(sha256(glb.view(image.bufferView)), tier.files[image.name].sha256);
        const raw = readFileSync(join(directory, image.name + '.' + tier.size + '.webp'));
        assert.equal(sha256(raw), tier.files[image.name].sha256);
      }
      bytes += data.length;
    }
  }
  const actual = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => relative(dir, join(entry.parentPath, entry.name)).replace(/\\/g, '/'));
  assert.deepEqual(actual.sort(), [...expected].sort(), 'Pack contains unexpected or missing files');
  bytes += readFileSync(join(dir, HD_MANIFEST_NAME)).length + readFileSync(join(dir, requiredName)).length;
  assert(bytes <= budget, 'HD pack exceeds 15% source budget: ' + bytes + ' > ' + budget);
  return { models: manifest.models.length, files: expected.size, bytes, sourceBytes: mapping.totalBytes,
    budgetBytes: budget, reduction: Number((1 - bytes / mapping.totalBytes).toFixed(8)) };
}

async function install(results, manifest) {
  for (const { metrics } of results) {
    const current = readFileSync(join(work, 'rigged', metrics.entityId + '.glb'));
    assert.equal(sha256(current), metrics.rigHash, 'Rig changed while assembling the pack');
  }
  const files = new Map(results.flatMap(result => result.files.map(({ url, bytes }) => [url, bytes])));
  files.set(requiredName, binaryJson(required));
  // The manifest is the commit point. Every payload is validated before it
  // becomes reachable, and an earlier complete pack remains recoverable.
  files.set(HD_MANIFEST_NAME, binaryJson(manifest));
  const bytes = [...files.values()].reduce((total, data) => total + data.length, 0);
  assert(bytes <= budget, 'HD pack exceeds 15% source budget: ' + bytes + ' > ' + budget);
  mkdirSync(join(destination, 'models'), { recursive: true });
  assert.equal(realpathSync(join(destination, 'models')), join(destination, 'models'), 'Redirected output');
  const old = new Map();
  for (const entry of readdirSync(destination, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    const url = relative(destination, path).replace(/\\/g, '/');
    assert(entry.isFile() && (url === HD_MANIFEST_NAME || url === requiredName ||
      /^models\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.lod[01]\.glb$/.test(url)), 'Unmanaged file in pack: ' + url);
    old.set(url, readFileSync(path));
  }
  if (old.size && old.size === files.size && [...old].every(([key, value]) => files.get(key)?.equals(value)))
    return verify(destination);
  if (old.size) {
    const backup = mkdtempSync(join(work, 'previous-pack-'));
    mkdirSync(join(backup, 'models'));
    for (const [name, data] of old) writeFileSync(join(backup, name), data);
  }
  const changed = [];
  function write(url, data) {
    const path = join(destination, url);
    const temp = path + '.part-' + process.pid;
    writeFileSync(temp, data, { flag: 'wx' });
    try {
      assert(readFileSync(temp).equals(data), 'Output readback failed for ' + url);
      renameSync(temp, path);
    } finally { if (existsSync(temp)) unlinkSync(temp); }
  }
  try {
    for (const [url, data] of files) {
      if (old.get(url)?.equals(data)) continue;
      write(url, data);
      changed.push(url);
    }
    for (const url of old.keys()) {
      if (!files.has(url)) {
        unlinkSync(join(destination, url));
        changed.push(url);
      }
    }
    return await verify(destination);
  } catch (error) {
    for (const url of changed.reverse()) {
      if (old.has(url)) write(url, old.get(url));
      else unlinkSync(join(destination, url));
    }
    throw error;
  }
}

if (stage === 'verify') {
  console.log(JSON.stringify(await verify(destination)));
} else {
  if (!fixture) {
    const missing = ids.filter(id => !existsSync(join(work, 'rigged', id + '.glb')));
    assert(!missing.length, 'Missing work/rigged GLBs: ' + missing.join(', '));
  }
  // Build the entire set in memory first. Never install a partial set or overwrite a valid pack on failure.
  const results = [];
  for (const source of sources) {
    try { results.push(await compile(source)); }
    catch (e) { throw new Error('HD compilation failed for ' + source.entityId + ': ' + e.message, { cause: e }); }
  }
  const manifest = { version: 1, models: results.map(r => r.model) };
  assertHdManifest(manifest);
  if (stage === 'check') {
    const total = results.reduce((n, r) => n + r.model.lod0.bytes + r.model.lod1.bytes, 0)
      + binaryJson(manifest).length + binaryJson(required).length;
    console.log('Validated in memory:', results.length, 'models,', total, 'bytes incl. manifests');
    if (!entity) assert(total <= budget, 'HD pack exceeds 15% source budget: ' + total + ' > ' + budget);
  } else {
    const totals = await install(results, manifest);
    writeJson(join(work, 'pack-audit.json'), { version: 1, totals, models: results.map(r => r.metrics) });
    console.log(JSON.stringify(totals));
  }
}
