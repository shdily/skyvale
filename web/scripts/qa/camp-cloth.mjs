// CPU only. Run from web with node --single-threaded scripts/qa/camp-cloth.mjs.
// Optional argument points to a live web tree for checking a staged cloth module.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as THREE from 'three';

const local = new URL('../../src/', import.meta.url);
const src = process.argv[2] ? pathToFileURL(resolve(process.argv[2], 'src') + '/') : local;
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
    const path = url.endsWith('/painterly/campCloth.ts') ? new URL('world/render/painterly/campCloth.ts', local) : new URL(url);
    const source = stripTypeScriptTypes(readFileSync(path, 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const { AdventureCommons } = await import('@/world/render/AdventureCommons');
const { sampleContinentHeight } = await import('@/world/render/macroTerrain');
const { ADVENTURE_CAMPS } = await import('@/world/render/adventureLocations');
const { CAMP_HOMES } = await import('@/world/render/lodgeSites');
const { CLOTH_WIND } = await import('@/world/render/painterly/meadowPlacement');

const keys = ['sector-start', 'sector-arch', 'sector-deep'];
const uses = ['companions', 'forge', 'routes'];
const programs = new Set();
let maxAlong = 0, maxAcross = 0, maxAnchor = 0, samples = 0;
function checkWind(x, z, u, v) {
  const drop = 1 - v;
  for (const [dx, dz, speed, motion] of [[1, 0, 0, 1], [.8, .6, 2, 0], [-.8, .6, 2, 1], [0, -1, .5, 1]]) {
    for (let t = 0; t < 32; t++) {
      const field = (x * .055 - dx * t * .36) * .8660254 + (z * .055 - dz * t * .36) * .5;
      const phase = -7.55 * field - 4.3 * drop;
      const wave = Math.sin(phase), ripple = Math.sin(phase * 2.17 + u * 5.7);
      const strength = drop * speed * motion;
      const along = drop * (.14 + .092 * wave + .013 * ripple) * strength;
      const across = (.067 + .034 * wave + .013 * ripple) * Math.sin(11 * u + wave) * strength;
      const mx = dx * along - dz * across, mz = dz * along + dx * across;
      assert.ok(mx * dx + mz * dz >= 0);
      if (!strength) maxAnchor = Math.max(maxAnchor, Math.hypot(mx, mz));
      maxAlong = Math.max(maxAlong, along);
      maxAcross = Math.max(maxAcross, Math.abs(across));
      samples++;
    }
  }
}

function checkBatch(item, district, compact) {
  const sector = keys[district], site = ADVENTURE_CAMPS[sector];
  const m = item.material, g = item.geometry;
  const homes = CAMP_HOMES.filter(h => h.sector === sector);
  assert.equal(m.color.getHexString(), site.cloth.slice(1));
  assert.equal(item.castShadow, !compact);
  assert.equal(item.receiveShadow, !compact);
  assert.equal(m.side, THREE.DoubleSide);
  assert.ok(!m.transparent && !m.map);
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
  m.onBeforeCompile(shader, {});
  const { vertexShader: vs, fragmentShader: fs, uniforms } = shader;
  assert.ok(vs.includes(CLOTH_WIND));
  assert.ok(vs.includes('drop*uWind.z*uHighland') && vs.includes('clothOffset(bend'));
  assert.ok(fs.includes('campEmblem(mark') && fs.includes('campEmblem(p,'));
  assert.ok(fs.includes('wovenLine') && fs.includes('3.+2.*house'));
  assert.ok(fs.includes('sunReach()') && fs.includes('stormLight(vWorld,face)'));
  assert.ok(fs.includes('vec2 uvCloth='));
  assert.doesNotMatch(fs.slice(fs.indexOf('vec2 uvCloth=')), /discard|texture\w*\(|gl_FragDepth/);
  programs.add(vs + fs);
  const loom = uniforms.uCampLoom.value;
  assert.deepEqual([loom.x, loom.y], [site.x, district]);
  const { position: p, normal: n, uv } = g.attributes;
  assert.equal(g.index, null);
  assert.equal(p.count / 3, 450);
  const flags = [0, 0], anchors = new Set(), cloth = uses.map(() => [0, 0, 0]);
  for (let i = 0; i < p.count; i += 3) {
    const roles = new Set();
    for (let j = i; j < i + 3; j++) {
      const x = p.getX(j), z = p.getZ(j), lx = x - loom.x;
      const u = uv.getX(j), v = uv.getY(j);
      if (u > 1.5) {
        const side = Number(lx > 0);
        flags[side]++;
        roles.add('flag' + side);
        if (v === 1) anchors.add(x);
        checkWind(x, z, u, v);
      } else {
        const house = lx < loom.z ? 2 : lx > 0 ? 1 : 0;
        const role = Math.abs(n.getZ(j)) > .9999 ? 1 : n.getY(j) > .94 && n.getY(j) < .999 ? 0 : 2;
        const home = homes.find(h => Math.abs(x - h.x) <= 1.841);
        assert.equal(home?.use, uses[house]);
        roles.add(3 * house + role);
        cloth[house][role]++;
      }
    }
    assert.equal(roles.size, 1, 'an interpolated fabric role changes inside one triangle');
  }
  assert.deepEqual(flags, [576, 576]);
  assert.equal(anchors.size, 26);
  assert.deepEqual(cloth, uses.map(() => [6, 12, 48]));
}

for (const compact of [false, true]) {
  const world = new AdventureCommons(sampleContinentHeight, compact);
  try {
    const batches = [0, 0, 0];
    world.group.traverse(item => {
      if (item.material?.customProgramCacheKey?.() !== 'camp-cloth') return;
      const district = keys.findIndex(id => item.parent.name === 'camp-' + id);
      assert.ok(district >= 0);
      batches[district]++;
      checkBatch(item, district, compact);
    });
    assert.deepEqual(batches, [1, 1, 1]);
  } finally {
    world.dispose();
  }
}
assert.equal(programs.size, 1);
assert.equal(samples, 2 * keys.length * 1152 * 4 * 32);
assert.equal(maxAnchor, 0);
assert.ok(maxAlong > .44 && maxAlong <= .49 && maxAcross > .18 && maxAcross <= .228);
console.log({ tiers: 2, batchesPerCamp: 1, trianglesPerCamp: 450, awnings: 9, flags: 6,
  programs: programs.size, samples, maxAlong, maxAcross, maxAnchor });
