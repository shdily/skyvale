// Run from web/ with node --single-threaded --v8-pool-size=1 scripts/qa/grove-roots.mjs
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) return next(id, ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    let source = readFileSync(new URL(url), 'utf8');
    if (url.endsWith('.json')) return {format:'module', shortCircuit:true, source:'export default ' + source};
    if (url.endsWith('/macroTerrain.ts')) source += '\nexport { visualContinentHeight };';
    return {format:'module', shortCircuit:true, source:stripTypeScriptTypes(source, {mode:'transform'})};
  },
});
globalThis.window = new EventTarget();
globalThis.document = {createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const { PineAndCrystalGroves, continentAxes, visualContinentHeight, sampleContinentHeight,
  BossCombatArenas } = await import('@/world/render/macroTerrain');
const { GorgeRockRims } = await import('@/world/render/GorgeRockRims');
const { GroveDraws } = await import('@/world/render/groveTiles');
const { stationApproachView } = await import('@/world/render/stationApproach');
const { WORLD_ISLANDS } = await import('@/world/graph/worldContent');
const { SANCTUARIES } = await import('@/world/rpg/sanctuaries');
const { crowdsLodge } = await import('@/world/render/lodgeSites');
const { withHarborFloor } = await import('@/world/render/harborFloor');
const { gridSampler } = await import('@/world/render/terrainSampler');

// Same Float32 knots, triangle interpolation and pier override as renderedGround.
// Evaluate only knots used by the test instead of baking a full terrain atlas.
function surface(compact) {
  const {xs,zs} = continentAxes(compact), heights = new Map();
  const x = i => xs[i % xs.length], z = i => zs[Math.floor(i / xs.length)];
  return withHarborFloor(gridSampler(xs.length-1, zs.length-1, {
    getX: i => Math.fround(x(i)), getZ: i => Math.fround(z(i)),
    getY: i => {
      if (!heights.has(i)) heights.set(i, Math.fround(visualContinentHeight(x(i),z(i))));
      return heights.get(i);
    },
  }, sampleContinentHeight));
}

const matrix = new THREE.Matrix4(), tip = new THREE.Vector3();
const key = (mesh, i) => mesh.instanceMatrix.array.subarray(16*i,16*i+16).join(',');
const packed = (mesh, i) => mesh.instanceColor.array.subarray(3*i,3*i+3).join(',');

function checkShaders(bark, depth) {
  const compile = (material, lib) => {
    const shader = {...lib, uniforms:{...lib.uniforms}};
    material.onBeforeCompile(shader);
    const v = shader.vertexShader;
    assert.match(v,/attribute float groveRoot;/);
    assert.match(v,/uint\(instanceColor\[k \/ 3\] \* 16777216\.\)/);
    assert.match(v,/float\(\(bits >> \(8 \* \(k % 3\)\)\) & 255u\) \/ 256\./);
    assert.match(v,/transformed\.xz \*= 1\. - fit;/);
    assert.match(v,/transformed\.y \+= \(position\.y - 0\.7\) \* 0\.5 \* fit;/);
    assert.ok(v.indexOf('transformed.xz *=') < v.indexOf('#include <project_vertex>'));
    return v;
  };
  const shader = compile(bark, THREE.ShaderLib.lambert);
  assert.match(shader,/objectNormal\.y \*= \(1\. - fit\) \/ \(1\. \+ 0\.5 \* fit\);/);
  assert.ok(shader.indexOf('objectNormal.y *=') < shader.indexOf('#include <defaultnormal_vertex>'));
  assert.match(shader,/vWoodWorld = \(tree \* vec4\(transformed, 1\.\)\)/);
  compile(depth, THREE.ShaderLib.depth);
}

// Pass the actual tiles through the production packer. Look down over the
// whole terrain to include every tree, one page per species at current counts.
function checkPacking(scene, tiles, expected) {
  const draws = new GroveDraws(), eye = new THREE.OrthographicCamera(-2000,2000,2000,-2000,1,4000);
  eye.position.set(0,1500,0); eye.up.set(0,0,-1); eye.lookAt(0,0,0); eye.updateMatrixWorld();
  draws.begin();
  for (const tile of tiles) draws.collect(tile);
  draws.pack(scene,eye,undefined,true,THREE.PCFShadowMap);
  const pages = draws.stage.children;
  const counts = new Map();
  for (const tile of tiles) counts.set(tile.geometry,(counts.get(tile.geometry) ?? 0)+tile.count);
  assert.equal(pages.length,[...counts.values()].reduce((n,v)=>n+Math.ceil(v/1024),0));
  for (const mesh of pages) for (let i=0; i<mesh.count; i++) {
    const id = key(mesh,i);
    assert.equal(expected.get(id),packed(mesh,i),'root codes did not follow the instance');
    assert.ok(expected.delete(id),'duplicate packed tree');
  }
  assert.equal(expected.size,0,'missing packed trees');
  const pageCount = pages.length;
  draws.restore(scene);
  draws.dispose();
  return pageCount;
}

const arenas = new BossCombatArenas(true);
for (const compact of [true,false]) {
  const ground = surface(compact), rims = new GorgeRockRims(ground,compact);
  const barriers = [...arenas.paving,...rims.outcrops];
  const views = WORLD_ISLANDS.map(def => {
    const [x,,z] = def.position, center = new THREE.Vector3(x,sampleContinentHeight(x,z),z);
    return stationApproachView(def,{position:new THREE.Vector3(19,13.5,23).add(center),
      lookAt:new THREE.Vector3(0,5.5,0).add(center)},barriers);
  });
  const grove = new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const scene = new THREE.Scene();
  scene.add(grove.group);
  scene.updateMatrixWorld(true);
  const tiles = [], expected = new Map(), crowns = new Set(), species = new Set();
  let roots=0, before=0, after=0, fitted=0, worst=-Infinity, peak=-Infinity;
  grove.group.traverse(mesh => {
    if (!mesh.isInstancedMesh) return;
    const g = mesh.geometry, {position,wood,dabSize,groveRoot} = g.attributes;
    if (dabSize && mesh.customDepthMaterial === grove.crownDepth) {
      for (let i=0; i<mesh.count; ++i) crowns.add(key(mesh,i));
    }
    if (!wood) return;
    const first = !species.has(g);
    tiles.push(mesh);
    species.add(g);
    assert.equal(mesh.material,tiles[0].material);
    assert.equal(mesh.customDepthMaterial,tiles[0].customDepthMaterial);
    assert.equal(mesh.castShadow,false);
    assert.equal(mesh.instanceColor.itemSize,3);
    // Derive ranges independently from the original trunk and limb topology.
    const oak = position.getY(0) > -2;
    assert.equal(mesh.receiveShadow,!oak && !compact);
    const base = oak ? (compact ? 13*10 : 19*15) : (compact ? 12*9 : 18*12);
    const sides = compact ? 5 : 7, length = (compact ? 5 : 6) * sides, count = oak ? 7 : 5;
    if (first) {
      for (let j=0; j<position.count; j++) {
        const id = j>=base && j<base+count*length ? 1+Math.floor((j-base)/length) : 0;
        assert.equal(groveRoot.getX(j),id,'bend spilled beyond a root');
      }
    }
    for (let i=0; i<mesh.count; i++) {
      const id = key(mesh,i);
      assert.ok(!expected.has(id));
      expected.set(id, packed(mesh,i));
      mesh.getMatrixAt(i,matrix);
      for (let k=0; k<count; ++k) {
        const bits = mesh.instanceColor.array[3*i+Math.floor(k/3)] * 2**24;
        assert.ok(Number.isInteger(bits) && bits >= 0 && bits < 2**24);
        const fit = ((bits >>> (8*(k%3))) & 255)/256;
        const end = base + (k+1)*length;
        let original = Infinity, highest = -Infinity, fixed = -Infinity;
        for (let j=end-length; j<end; ++j) {
          if (j >= end-sides) {
            tip.fromBufferAttribute(position,j).applyMatrix4(matrix);
            const gap = tip.y-ground(tip.x,tip.z);
            original = Math.min(original,gap);
            highest = Math.max(highest,gap);
          } else if (!fit) continue;
          tip.fromBufferAttribute(position,j);
          tip.x *= 1-fit;
          tip.z *= 1-fit;
          tip.y += (tip.y-.7)*.5*fit;
          assert.ok(g.boundingBox.containsPoint(tip),'fitted root escaped original local bound');
          tip.applyMatrix4(matrix);
          assert.ok(mesh.boundingBox.containsPoint(tip),'fitted root escaped tile bounds');
          if (j >= end-sides) fixed = Math.max(fixed,tip.y-ground(tip.x,tip.z));
        }
        assert.equal(fit > 0, highest > -.015,'changed a buried root or missed an exposed tip');
        assert.ok(fixed < -.014, 'tip exposed at '+id+' root '+k+' gap '+fixed);
        before += Number(original > .05);
        after += Number(fixed > .05);
        peak = Math.max(peak, original);
        worst = Math.max(worst, fixed);
        fitted += Number(fit > 0);
        roots++;
      }
    }
  });
  assert.equal(species.size,2);
  assert.ok(expected.size>=(compact?740:1230) && roots>=(compact?4000:6600) && before>100);
  for (const id of expected.keys()) assert.ok(crowns.has(id),'trunk and canopy transforms diverged');
  for (const {x,y,z,s} of grove.crowns) assert.ok(grove.obstacleTop(x,z,0)>=y+17*s,'missing obstacle');
  checkShaders(tiles[0].material,tiles[0].customDepthMaterial);
  const trees = expected.size, pages = checkPacking(scene,tiles,expected);
  assert.equal(after,0);
  console.log({compact,trees,roots,before,after,fitted,pages,peak:+peak.toFixed(3),worst:+worst.toFixed(4)});
  grove.dispose(); rims.dispose();
  assert.equal(grove.resources.size,0);
}
arenas.dispose();
