// From web: node --single-threaded --v8-pool-size=1 scripts/qa/south-shallows.mjs
// No renderer. Compare the water fragment's bilinear RG16 lookup at mean tide
// to the actual displaced land triangles, including a shore-level camera.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(name, ctx, next) {
    if (name.startsWith('@/') || (name.startsWith('.') && ctx.parentURL?.startsWith(src.href))) {
      const base = name.startsWith('@/') ? new URL(name.slice(2), src) : new URL(name, ctx.parentURL);
      for (const suffix of ['.ts', '/index.ts']) {
        const url = base.href + suffix;
        if (existsSync(new URL(url))) return { shortCircuit: true, url };
      }
    }
    return next(name, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const module = source => ({ shortCircuit: true, format: 'module', source });
    if (url.endsWith('?url')) return module('export default ' + JSON.stringify(url));
    if (url.endsWith('.json')) return module('export default ' + readFileSync(new URL(url), 'utf8'));
    if (!url.endsWith('.ts')) return next(url, ctx);
    const code = readFileSync(new URL(url), 'utf8').replaceAll('import.meta.env', '({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code, { mode: 'transform' }));
  },
});
const load = name => import(new URL('world/' + name + '.ts', src));
const { MacroContinentTerrain, WATER_LEVEL } = await load('render/macroTerrain');
const { computeLook } = await load('render/look');
const { renderedGround } = await load('render/renderedGround');
const { bayDepth } = await load('render/stormSea');
const { TERRAIN_CX } = await load('render/terrainAtlas');
const { FAR_SITES } = await load('graph/outerRanges');
const sites = FAR_SITES.filter(site => site.z > 500);
assert.equal(sites.length, 4);

// bayDepth already models the texture hardware's half-texel shift. Replay
// only the added UV correction, reading its parameters from the live shader.
function depthSampler(material) {
  const { fragmentShader: shader, uniforms } = material;
  const texture = uniforms.uDataTex.value;
  const range = shader.match(/float riverHeight\(vec2 rg\)\s*\{\s*return mix\(([-\d.]+),([-\d.]+),/);
  assert.ok(range);
  const before = bayDepth(texture, Number(range[1]), Number(range[2]));
  const sample = shader.match(/vec4 riverSample\(vec2 p\)\s*\{([^}]+)\}/)[1].replaceAll(/\s/g, '');
  const remap = sample.match(/uv\+=\(0\.5-uv\)\*\(smoothstep\(([\d.]+),([\d.]+),p\.y\)\/([\d.]+)\);returntexture2D\(uDataTex,clamp\(uv,/);
  const [, start, end, size] = remap?.map(Number) ?? [0, 410, 490, Infinity];
  assert.ok(start >= 410 && end > start && end <= 520, 'leave inner rivers unchanged');
  const after = (x, z) => {
    const t = MathUtils.smoothstep(z, start, end) / size;
    return before(x + (TERRAIN_CX - x) * t, z - z * t);
  };
  for (const [x, z] of [[-107, 10], [-190, -34], [228, 410]]) assert.equal(after(x, z), before(x, z));
  return { before, after, aligned: texture.image.width === size && texture.image.height === size };
}

function sampleSet(ground, depth) {
  let count = 0, oldCuts = 0, cuts = 0, deepCuts = 0;
  return {
    check(x, z) {
      const d = WATER_LEVEL - ground(x, z);
      if (!(d > 0 && d <= 1)) return;
      count++;
      if (depth.before(x, z) <= 0) oldCuts++;
      if (depth.after(x, z) <= 0) {
        cuts++;
        if (d > .25) deepCuts++;
      }
    },
    report: () => ({ count, oldCuts, cuts, deepCuts }),
  };
}

for (const compact of [false, true]) {
  const scene = new MacroContinentTerrain(computeLook('light', 'start', 'clear'), true, compact);
  try {
    const ground = renderedGround(scene.group);
    const depth = depthSampler(scene.group.getObjectByName('continent-water').material);
    const grid = sampleSet(ground, depth), view = sampleSet(ground, depth);
    for (const site of sites) {
      for (let x = site.x - 65; x <= site.x + 65; x += .5) {
        for (let z = site.z - 56; z <= site.z + 72; z += .5) grid.check(x, z);
      }
    }

    // Look down the sandbar southwest of Silk Pagoda. Ignore rays occluded
    // by the near bank before they can reach the mean water plane.
    const camera = new PerspectiveCamera(49, compact ? 844/390 : 16/9, .5, 1500);
    camera.position.set(-102.39, ground(-102.39, 623.78) + 2.8, 623.78);
    camera.lookAt(-95.5, WATER_LEVEL, 625);
    camera.updateMatrixWorld();
    const eye = camera.position, point = new Vector3(), probe = new Vector3();
    for (let row = -63; row <= 63; row++) {
      for (let col = -112; col <= 112; col++) {
        point.set(col/112, row/63, .1).unproject(camera).sub(eye).normalize();
        if (point.y > -.12) continue;
        point.multiplyScalar((WATER_LEVEL - eye.y) / point.y).add(eye);
        let visible = true;
        for (let t = .1; t < 1; t += .08) {
          probe.lerpVectors(eye, point, t);
          if (probe.y < ground(probe.x, probe.z)) { visible = false; break; }
        }
        if (visible) view.check(point.x, point.z);
      }
    }
    const coast = grid.report(), pagoda = view.report();
    console.log({ compact, coast, pagoda });
    assert.ok(coast.count > 8000 && pagoda.count > 1400, 'insufficient exposed shoals');
    assert.ok(pagoda.oldCuts > .85 * pagoda.count, 'control view must reproduce the dry strip');
    assert.ok(pagoda.cuts <= .005 * pagoda.count && !pagoda.deepCuts, 'visible dry strip off Silk Pagoda');
    assert.ok(coast.cuts < .04 * coast.count && coast.cuts < .3 * coast.oldCuts, 'southern shore loss');
    assert.ok(coast.deepCuts < .002 * coast.count, 'discarded water deeper than 25 cm');
    assert.ok(depth.aligned, 'both lookup axes must address texel centres');
  } finally {
    scene.dispose();
  }
}
