// From web/ run node --single-threaded --experimental-transform-types scripts/qa/paving-joints.mjs
// Exercise both real ground grids, the final camp batches and market fragment math on CPU.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (ctx.parentURL?.startsWith(src.href) && (id.startsWith('.') || id.startsWith('file:'))) {
      const path = new URL(id, ctx.parentURL);
      if (!/\.\w+$/.test(path.pathname)) return { shortCircuit: true, url: path.href + '.ts' };
    }
    return next(id, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith('.json') && url.startsWith(src.href)) return {
      format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(new URL(url), 'utf8'),
    };
    return next(url, ctx);
  },
});
globalThis.window = new EventTarget();
globalThis.document = { createElementNS: () => new EventTarget(), createElement: () => ({
  getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
}) };
const load = name => import(new URL('world/render/' + name + '.ts', src));
const { CampPaving } = await load('CampPaving');
const { AdventureCommons } = await load('AdventureCommons');
const { continentAxes, sampleContinentHeight } = await load('macroTerrain');
const { gridSampler } = await load('terrainSampler');
const { marketPaint } = await load('marketCraft');
const { marketPaving } = await load('painterly/marketPaving');

function groundGrid(compact) {
  const { xs, zs } = continentAxes(compact), memo = new Map();
  const x = i => xs[i % xs.length], z = i => zs[Math.floor(i / xs.length)];
  return gridSampler(xs.length - 1, zs.length - 1, {
    getX: i => Math.fround(x(i)), getZ: i => Math.fround(z(i)),
    getY(i) {
      if (!memo.has(i)) memo.set(i, Math.fround(sampleContinentHeight(x(i), z(i))));
      return memo.get(i);
    },
  }, sampleContinentHeight);
}
const point = (p, i) => new THREE.Vector3().fromBufferAttribute(p, i);
const face = (p, i) => THREE.Triangle.getNormal(point(p, i), point(p, i+1), point(p, i+2), new THREE.Vector3());
function camps(compact) {
  const ground = groundGrid(compact);
  const raw = [], lay = CampPaving.prototype.lay;
  CampPaving.prototype.lay = function (slab, top) {
    assert.deepEqual(top, [84, 87, 90, 93]);
    raw.push(slab.clone());
    lay.call(this, slab, top);
  };
  let town;
  try { town = new AdventureCommons(ground, compact); }
  finally { CampPaving.prototype.lay = lay; }
  try {
    const walks = town.group.getObjectsByProperty('name', 'camp-walkway');
    assert.equal(walks.length, 3);
    assert.equal(raw.length, 153);
    const patterns = new Set();
    let slabs = 0, changed = 0, contacts = 0, error = 0, peak = 0, minCos = 1, minRoll = 180, maxRoll = 0;
    for (const walk of walks) {
      const { position: p, normal: n, color: c, uv } = walk.geometry.attributes;
      assert.equal(walk.geometry.index, null);
      assert.equal(p.count, 4 * 24 * 6 + 51 * 96);
      assert.equal(walk.castShadow, !compact);
      assert.equal(walk.receiveShadow, !compact);
      assert.equal(walk.material.map, null);
      for (let start = 576; start < p.count; start += 96) {
        const old = raw[slabs++].attributes;
        const corners = new Map(), distances = new Map();
        for (let i = 0; i < 96; i++) {
          const j = start + i, v = point(p, j), was = point(old.position, i);
          const key = was.toArray().join(',');
          if (corners.has(key)) assert(v.equals(corners.get(key)), 'open edge between adjacent panels');
          corners.set(key, v);
          assert.equal(uv.getX(j), old.uv.getX(i));
          assert.equal(uv.getY(j), old.uv.getY(i));
          assert(Math.abs(point(n, j).length() - 1) < 1e-6);
          if (i < 12 || i >= 84) {
            assert(v.equals(was) && point(n, j).equals(point(old.normal, i)));
            assert(point(c, j).equals(point(old.color, i)));
          }
          if (!v.equals(was)) {
            const d = v.distanceTo(was);
            distances.set(key, Math.round(d * 1e6));
            peak = Math.max(peak, d);
            changed++;
          }
          if (i % 3) continue;
          const geometric = face(p, j);
          assert(geometric.dot(face(old.position, i)) > .88, 'folded corner');
          for (let k = j; k < j+3; k++) minCos = Math.min(minCos, geometric.dot(point(n, k)));
          if (i >= 84) {
            const mid = v.clone().add(point(p, j+1)).add(point(p, j+2)).multiplyScalar(1/3);
            const y = town.lane.heightAt(mid.x, mid.z, ground(mid.x, mid.z));
            error = Math.max(error, Math.abs(y - mid.y));
            contacts++;
          }
        }
        assert.equal(corners.size, 18);
        assert.equal(distances.size, 6);
        patterns.add([...distances.values()].join(','));
        for (let j = 0; j < 6; j++) {
          const wall = start + 12 + j*6, bevel = start + 48 + j*6;
          assert(point(n, wall+5).equals(point(n, bevel)));
          assert(point(n, wall+2).equals(point(n, bevel+1)));
          for (const end of [1,3]) {
            const roll = point(n, bevel+end).angleTo(point(n, bevel+(end === 1 ? 2 : 5))) * 180 / Math.PI;
            minRoll = Math.min(minRoll, roll);
            maxRoll = Math.max(maxRoll, roll);
          }
          assert(c.getX(bevel) < c.getX(bevel+5), 'joint brighter than worn edge');
          assert(c.getZ(wall) / c.getX(wall) > c.getZ(bevel+5) / c.getX(bevel+5), 'warm seam bottom');
        }
      }
    }
    assert.equal(patterns.size, slabs);
    assert.equal(changed, slabs * 6 * 6);
    assert.equal(contacts, slabs * 4);
    assert(peak > .016 && peak < .026 && error < .00001, JSON.stringify({ peak, error }));
    assert(minCos > .5 && minRoll > 25 && maxRoll < 68 && maxRoll - minRoll > 10,
      JSON.stringify({ minCos, minRoll, maxRoll }));
    return { compact, slabs, patterns: patterns.size, contacts, error, peak, minCos, minRoll, maxRoll };
  } finally {
    raw.forEach(g => g.dispose());
    town.dispose();
  }
}

function market() {
  const paint = marketPaint();
  for (const batching of [false, true]) {
    const s = { ...THREE.ShaderLib.lambert, uniforms: {}, batching };
    paint.onBeforeCompile(s, {});
    assert(s.fragmentShader.includes(marketPaving) && s.fragmentShader.includes('marketPavedGround(c,plaza'));
    assert.equal(paint.map, null);
  }
  paint.dispose();
  assert.doesNotMatch(marketPaving, /uniform|texture\w*\(|sampler|dFd[xy]\(/);
  assert.equal(marketPaving.match(/aNoise\(/g)?.length, 1);
  assert.equal(marketPaving.match(/bedGrain\(/g)?.length, 4); // definition and three samples
  assert(marketPaving.includes('joint=min(joint,marketMitre(abs(axis.x),lane,border,outer))'));
  assert(marketPaving.includes('color=mix(color*(1.+detail*relief),fill,detail*sand)'));
  // Run the scalar production expressions, checking both sides of the
  // change of paving direction and the measured margins of all six rails.
  const [,args,body] = marketPaving.match(/float marketMitre\(([^)]*)\)\s*\{([^}]*)\}/);
  const mitre = new Function('min','max','abs','return (' + args.replaceAll('float ', '') + ')=>{' +
    body.replaceAll('float ', 'const ') + '}')(Math.min, Math.max, Math.abs);
  const [,profile] = marketPaving.match(/if\(joint<\.11 && zoom<\.13\)\s*\{([^}]*)vec3 fill=/);
  const relief = new Function('max','smoothstep','return (joint,zoom,wash,key)=>{' +
    profile.replaceAll('float ', 'const ') + 'return [sand*detail,relief*detail]}')(
      Math.max, (a,b,x) => THREE.MathUtils.smoothstep(x,a,b));
  const distance = (x,z) => {
    const lane = Math.min(Math.abs(x), Math.abs(z));
    return mitre(Math.max(Math.abs(x), Math.abs(z)), lane,
      Math.min(Math.abs(lane-1.12),Math.abs(lane-3.36)),Math.abs(lane-4.46));
  };
  assert(distance(2.4, 2.4) > .11, 'diagonal bisects wind rose');
  let mitres = 0, rails = 0;
  for (const signX of [-1,1]) for (const signZ of [-1,1]) for (let i = -55; i <= 55; i++) {
    const offset = i / 1000, d = offset / Math.SQRT2;
    for (const x of [2.95,3.8,4.46]) {
      assert(Math.abs(distance(signX*(x+d),signZ*(x-d)) - Math.abs(offset)) < 1e-6);
      mitres++;
    }
    for (const edge of [1.12,3.36,4.46]) for (const side of [-1,1]) {
      const z = edge + side * .123 / (edge === 4.46 ? .53 : .99) + offset;
      assert(Math.abs(distance(signX*7,signZ*z) - Math.abs(offset)) < 1e-6);
      rails++;
    }
  }
  for (const wash of [0,.5,1]) for (const light of [0,1]) {
    const [center, recess] = relief(0,.005,wash,light);
    assert.equal(center, 1);
    assert(recess < -.24 && relief(.033,.005,wash,light)[1] > .04);
    assert(relief(.064,.005,wash,light).every(v => v === 0));
    assert(relief(0,.13,wash,light).every(v => v === 0));
  }
  return { mitres, rails };
}
console.log(JSON.stringify({ market: market(), camps: [camps(false), camps(true)] }));
