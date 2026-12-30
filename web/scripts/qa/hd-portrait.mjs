#!/usr/bin/env node
// node --single-threaded scripts/qa/hd-portrait.mjs [--pack <dir>] [--require-portraits]
// CPU only. Use the real Level, pose mixer, material bridge and GLTFLoader.
// Neither the renderer nor texture decoders are needed to verify the lid clocks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  web: { type: 'string' }, pack: { type: 'string' }, 'require-portraits': { type: 'boolean' },
}});
const web = resolve(values.web ?? fileURLToPath(new URL('../../', import.meta.url)));
const src = pathToFileURL(resolve(web, 'src') + '/').href;
const pack = values.pack
  ? resolve(existsSync(values.pack) ? '.' : web, values.pack)
  : (await import('./regression/production-pack.mjs')).productionPack(web);
const fixtures = {
  'app/settings.ts': 'export const useSettings={};',
  'world/nodes/hdAssets.ts': 'export const hdStep=(_,run)=>Promise.resolve().then(run); export class HdAssets{} export class HdContext{}',
  'scene3d/manager/FrameStream.ts': 'export function streamFor(){ throw Error("Unexpected graphics job") }',
  'world/render/painterly/air.ts': 'export const AIR="", AIR_FRAGMENT="", LOCAL_LAMPS="";',
  'world/render/painterly/worldUniforms.ts': 'export const worldUniforms=()=>({});',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id === 'three' || id.startsWith('three/')) return next(id, { ...ctx, parentURL: src + 'main.ts' });
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id, ctx);
    return { url: id.endsWith('.ts') ? id : id + '.ts', format: 'module', shortCircuit: true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src)) return next(url, ctx);
    const source = fixtures[url.slice(src.length)] ??
      stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const T = await import('three');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
const { HdInstance } = await import(src + 'world/nodes/hdPool.ts');
hooks.deregister();

const stats = { portraits: 0, legacy: 0, samples: 0, blended: 0, releases: 0, maxError: 0 };
const names = ['eyelid_l', 'eyelid_r'];
const skin = scene => scene.getObjectByProperty('isSkinnedMesh', true);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function clipStamp(levels) {
  const hash = createHash('sha256');
  for (const level of levels) for (const clip of level.animations) {
    hash.update(clip.name).update(String(clip.duration));
    for (const track of clip.tracks) hash.update(track.name).update(track.times).update(track.values);
  }
  return hash.digest('hex');
}
function close(actual, expected) {
  const error = Math.abs(actual - expected);
  assert(error < 2e-5, 'Blink signal departed from the authored curve');
  stats.maxError = Math.max(stats.maxError, error);
}

// Exercise both channels even when the installed rigs blink in unison.
// The same synthetic pair without a chart must retain normal bone animation.
function fixture(mapped, duration) {
  const scene = new T.Group(), head = new T.Bone();
  head.name = 'head';
  const lids = names.map(name => Object.assign(new T.Bone(), { name }));
  head.add(...lids);
  const geometry = new T.BoxGeometry(), count = geometry.attributes.position.count;
  const joints = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { joints[4*i] = 1 + i % 2; weights[4*i] = 1; }
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  if (mapped) geometry.setAttribute('_sv_face', new T.Int16BufferAttribute(new Int16Array(count * 4), 4, true));
  const mesh = new T.SkinnedMesh(geometry, new T.MeshStandardMaterial());
  scene.add(head, mesh);
  mesh.bind(new T.Skeleton([head, ...lids]));
  const idle = new T.AnimationClip('idle', duration, names.map((name, i) =>
    new T.VectorKeyframeTrack(name + '.scale', [0, duration/2, duration],
      [1,1,1, 1,i ? .545 : .09,1, 1,1,1])));
  return { scene, animations: [idle, new T.AnimationClip('walk', duration, [])] };
}

function clock(asset) {
  const clip = asset.animations.find(c => c.name === 'idle');
  const tracks = names.map(name => clip?.tracks.find(t => t.name === name + '.scale'));
  assert(tracks.every(t => t?.getValueSize() === 3), 'Missing paired scale tracks');
  const first = tracks[0];
  let peak = 0;
  for (let i = 1; i < first.times.length; i++)
    if (first.values[3*i+1] < first.values[3*peak+1]) peak = i;
  assert(peak > 0 && first.values[3*peak+1] < .95, 'No animated blink');
  const curves = tracks.map(t => t.createInterpolant());
  return {
    shut: first.times[peak] / clip.duration,
    closing: (first.times[peak-1] + first.times[peak]) / (2 * clip.duration),
    read: phase => curves.map(curve => 1 - curve.evaluate(phase * clip.duration)[1]),
  };
}

async function exercise(model, levels, mapped, synthetic = false) {
  const sourceStamp = clipStamp(levels), clocks = levels.map(clock);
  const pair = { levels, ready: Promise.resolve() };
  const root = new T.Group(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  scene.add(root);
  const renderer = { initTexture() {}, compile() {}, properties: { get: () => ({}) } };
  const view = { renderer, scene, camera }, preference = { opening: new Set(), reduced: false };
  const markers = [];
  let released = 0;
  const context = { view, retain: () => pair, release(p) { assert(p === pair); released++; } };
  const instance = new HdInstance(context, model, root, preference);
  try {
    await instance.ready;
    const rendered = root.children.filter(node => skin(node));
    assert.equal(rendered.length, 2);
    const samples = rendered.map((scene, i) => {
      const mesh = skin(scene), material = mesh.material;
      assert(mesh.geometry === skin(levels[i].scene).geometry);
      assert(mesh.skeleton !== skin(levels[i].scene).skeleton);
      const signal = material.uniforms.uHdBlink?.value;
      assert.equal(!!signal, mapped);
      if (mapped) {
        assert(signal.isVector2 && material.vertexShader.includes('_sv_face'));
        assert(material.fragmentShader.includes('uHdBlink') && /\bcolor\s*=\s*paintPortrait\(/.test(material.fragmentShader));
      }
      const proxies = scene.children.slice(levels[i].scene.children.length);
      assert.equal(proxies.length, mapped ? 2 : 0);
      assert(proxies.every(n => !n.visible && !mesh.skeleton.bones.includes(n)));
      markers.push(...proxies);
      return { scene, signal, proxies, bones: names.map(n => mesh.skeleton.getBoneByName(n)) };
    });
    if (mapped) assert(samples[0].signal !== samples[1].signal, 'Shared LOD signal');
    const { shut, closing } = clocks[0];
    const duration = levels[0].animations.find(c => c.name === 'idle').duration;
    function step(dt, distance, phase, expected, weight = 1, clip = 'idle') {
      instance.update(dt, clip, distance, 0, undefined, phase);
      const visible = samples.filter(s => s.scene.visible);
      assert(visible.length > 0);
      if (visible.length === 2) stats.blended++;
      for (const [index, { scene, signal, proxies, bones }] of samples.entries()) {
        if (!scene.visible) continue;
        stats.samples++;
        const still = preference.reduced || view.camera.isOrthographicCamera;
        const delta = clocks[index].read(expected);
        for (const [side, bone] of bones.entries()) {
          assert(bone && bone !== levels[index].scene.getObjectByName(names[side]));
          const contraction = weight * delta[side];
          close(bone.scale.y, mapped ? 1 : 1 - contraction);
          if (mapped) {
            close(proxies[side].scale.y, 1 - contraction);
            close(signal.getComponent(side), still ? 0 : T.MathUtils.clamp(contraction / .91, 0, 1));
          }
        }
      }
      return visible.length;
    }

    // A paused frame has no explicit phase override. Hiding and reactivating
    // a tier must reproduce the other mixer's current sample and fade weight.
    const near = 1, far = 1e4;
    step(0, near, 0, 0);
    step(0, near, closing, closing);
    const dt = Math.min(.02, .5 * (shut - closing) * duration);
    step(dt, near, undefined, closing + dt / duration);
    step(0, near, shut, shut);
    if (synthetic) {
      // The synthetic lid owns this whole vertex. Only the legacy path
      // should move it. A uniform update alone cannot satisfy this check.
      const mesh = skin(rendered[0]), point = mesh.getVertexPosition(0, new T.Vector3());
      const y = mesh.geometry.attributes.position.getY(0);
      close(point.y, y * (mapped ? 1 : 1 - clocks[0].read(shut)[0]));
    }
    step(0, near, undefined, shut);
    assert.equal(step(.05, far, shut, shut), 2);
    assert.equal(step(0, far, undefined, shut), 2);
    step(.1, far, shut, shut);
    assert.equal(step(.1, far, shut, shut), 1);
    assert(samples[1].scene.visible);
    step(0, far, undefined, shut);
    // At half of the pose blend, both the old idle action and the next
    // action contribute. Resume the sleeping near tier during the blend.
    step(.0625, far, 0, shut, .5, 'walk');
    assert.equal(step(.01, near, 0, shut, 1 - T.MathUtils.smoothstep(.58, 0, 1), 'walk'), 2);
    step(.1, near, 0, shut, 0, 'walk');
    step(.1, near, 0, shut, 0, 'walk');
    assert(samples[0].scene.visible && !samples[1].scene.visible);
    step(0, near, shut, shut);
    preference.reduced = true;
    step(0, near, undefined, shut);
    preference.reduced = false;
    view.camera = new T.OrthographicCamera();
    step(0, near, undefined, shut);
    view.camera = camera;
    step(0, near, undefined, shut);
    step(0, near, 0, 0);
    // Release while the active mixer is still sampling a closed eye.
    step(0, near, shut, shut);
  } finally {
    instance.release();
    instance.release();
    await Promise.resolve();
  }
  assert(released === 1 && !root.children.length && !preference.opening.size, 'Incomplete instance cleanup');
  assert(clipStamp(levels) === sourceStamp, 'Shared clip was modified');
  for (const proxy of markers) close(proxy.scale.y, 1);
  stats.releases++;
  for (const { scene } of levels) {
    for (const name of names) close(scene.getObjectByName(name).scale.y, 1);
    const original = skin(scene);
    original.geometry.dispose();
    original.material.dispose();
    original.skeleton.dispose();
  }
}

for (const mapped of [false, true]) {
  const model = { kind: 'traveller', rig: 'humanoid', sockets: [], heightM: 1 };
  await exercise(model, [fixture(mapped, 1), fixture(mapped, 2)], mapped, true);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_portrait',
  beforeRoot() {
    for (const mesh of parser.json.meshes) for (const part of mesh.primitives) delete part.material;
  },
}));
if (values.pack || existsSync(resolve(pack, 'pack-manifest.json'))) {
  assert(existsSync(resolve(pack, 'pack-manifest.json')), 'Missing local pack manifest');
  const root = realpathSync(pack);
  function read(url) {
    const path = realpathSync(resolve(root, url)), rel = relative(root, path);
    assert(rel && !isAbsolute(rel) && !rel.startsWith('..'), 'Expected a local pack file');
    return readFileSync(path);
  }
  const { models } = JSON.parse(read('pack-manifest.json'));
  for (const model of models) {
    if (model.kind !== 'traveller' || model.rig !== 'humanoid') continue;
    const files = [model.lod0, model.lod1].map(level => {
      const bytes = read(level.url);
      assert(bytes.length === level.bytes && digest(bytes) === level.sha256, 'Pack checksum mismatch');
      const doc = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
      assert(doc.buffers.every(b => !b.uri) && (doc.images ?? []).every(i => !i.uri), 'External URI');
      const mapped = doc.meshes.some(m => m.primitives.some(p => '_SV_FACE' in p.attributes));
      return { bytes, mapped };
    });
    assert(files[0].mapped === files[1].mapped, 'Missing matching portrait tier');
    if (!files[0].mapped) { stats.legacy++; continue; }
    const levels = [];
    for (const { bytes } of files) {
      const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
      const { position, _sv_face: field } = skin(asset.scene).geometry.attributes;
      assert(field?.normalized && field.itemSize === 4 && field.count === position.count);
      assert(field.array instanceof Int16Array);
      const eyes = new Set();
      for (let i = 0; i < field.count; i++) {
        assert(field.getZ(i) >= field.getW(i) && field.getW(i) >= 0, 'Eye mask escaped face');
        if (field.getW(i) > .5) eyes.add(Math.sign(field.getX(i)));
      }
      assert(eyes.has(-1) && eyes.has(1), 'Missing paired eye region');
      levels.push(asset);
    }
    await exercise(model, levels, true);
    stats.portraits++;
  }
}
if (values['require-portraits']) assert(stats.portraits, 'No mapped portraits to exercise');
console.log('CPU portrait regression', JSON.stringify(stats));
