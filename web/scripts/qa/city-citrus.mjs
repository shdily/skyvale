// CPU only. Run node --single-threaded scripts/qa/city-citrus.mjs [reference web directory].
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const local = new URL('../../src/', import.meta.url);
const src = process.argv[2] ? pathToFileURL(resolve(process.argv[2], 'src') + '/') : local;
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) return next(id, ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { shortCircuit:true, url:url.href };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const staged = /\/(marketCraft|townSpring|cityLeafPaint|cityCitrus|cityLindens)\.ts$/.test(url);
    const file = staged ? new URL(url.slice(src.href.length), local) : new URL(url);
    let text = readFileSync(file, 'utf8');
    if (url.endsWith('/townSpring.ts')) text += '\nexport {miniatureGarden};';
    const source = url.endsWith('.json') ? 'export default '+text : stripTypeScriptTypes(text, {mode:'transform'});
    return { format:'module', source, shortCircuit:true };
  },
});
const { Craft, marketPaint } = await import('@/world/render/marketCraft');
const { CITY_CITRUS, CITY_BARK, CITY_LEAF } = await import('@/world/render/painterly/cityLeafPaint');
const { BLOSSOM_PLOTS } = await import('@/world/render/townPlan');
const { miniatureGarden } = await import('@/world/render/townSpring');

const paint = marketPaint();
const shader = { ...THREE.ShaderLib.lambert, batching:true, uniforms:{} };
paint.onBeforeCompile(shader);
assert.ok(shader.fragmentShader.includes('springRind(c,p,n,townPitch)'));
assert.ok(shader.fragmentShader.includes('springBark(c,p,n,townPitch)'));
assert.ok(shader.fragmentShader.includes('cityLeafPaint(c,rest,n,top,townPitch)'));
assert.ok(shader.vertexShader.includes('13.+16.*sway'));
assert.equal(paint.customProgramCacheKey(), 'market-pigments');
for (let i = -240; i <= 240; i++) {
  const sway = i / 10000, marker = Math.fround((13+16*sway)/255);
  assert.equal(Math.round(marker*255), CITY_LEAF);
  assert.ok(Math.abs((marker*255-13)/16-sway)<1e-6);
}
paint.dispose();

// Distance of the nearest supporting plane from the centre. This bounds
// silhouette error over every view direction, including the two gallery shots.
function inradius(g) {
  const pos = g.attributes.position, idx = g.index;
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), n = a.clone();
  let inner = 1;
  for (let j=0; j<(idx?.count ?? pos.count); j+=3) {
    for (const [k,v] of [a,b,c].entries()) v.fromBufferAttribute(pos,idx ? idx.getX(j+k) : j+k);
    n.crossVectors(b.sub(a),c.sub(a)).normalize();
    const d = a.dot(n);
    assert.ok(d>0, 'reversed or collapsed peel face');
    inner = Math.min(inner,d);
  }
  return inner;
}
const old = new THREE.IcosahedronGeometry(1,0), previous = inradius(old);
old.dispose();
for (const compact of [true,false]) {
  let bodies = 0, count = 0, bladeCount = 0;
  const peel = new Set(), colours = new Set(), ends = [];
  class Collector extends Craft {
    plant(g, colour, kind, x,y,z,w,h,d, ...rest) {
      if (kind===CITY_BARK) bodies++;
      if (kind===CITY_CITRUS) {
        assert.ok(Math.abs(w/d-1)<.001 && h/w>.94 && h/w<1);
        peel.add(g);
        colours.add(colour);
        count++;
      }
      if (kind===CITY_LEAF) {
        const p = g.attributes.position;
        const at = i => new THREE.Vector3().fromBufferAttribute(p,i).multiply(new THREE.Vector3(w,h,d));
        for (let j=0; j<p.count; j+=4) {
          const tip = at(j+2);
          ends.push(THREE.MathUtils.radToDeg(at(j+1).sub(tip).angleTo(at(j+3).sub(tip))));
        }
        bladeCount+=p.count/4;
      }
      super.plant(g,colour,kind,x,y,z,w,h,d,...rest);
    }
  }
  for (const [i, plot] of BLOSSOM_PLOTS.entries()) {
    const base = new Collector(compact), near = new Collector(compact);
    const prior = count;
    miniatureGarden({base,near},plot,i);
    assert.equal(count-prior,plot[3]===2 ? 10 : 0);
    const detail = near.finish();
    const {pigment,normal} = detail.attributes;
    let vertices = 0;
    for (let j=0; j<pigment.count; j++) if (pigment.array[j*4+3]===CITY_CITRUS) {
      vertices++;
      assert.ok(Math.abs(Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j))-1)<.009);
      assert.ok(pigment.getX(j)>.99 && pigment.getZ(j)<.101, 'washed-out fruit');
    }
    assert.equal(vertices,(count-prior)*26);
    base.finish().dispose();
    detail.dispose();
  }
  assert.equal(peel.size,1);
  assert.equal(bodies,61);
  assert.equal(count,230);
  assert.equal(colours.size,2);
  assert.equal(bladeCount,61*(compact?236:424));
  const fruit = [...peel][0], radius = inradius(fruit);
  assert.ok((1-radius)<.55*(1-previous));
  assert.equal(fruit.index.count/3,48);
  ends.sort((a,b)=>a-b);
  const median = ends[ends.length>>1];
  assert.ok(median>92 && ends[Math.floor(.1*ends.length)]>73);
  console.log({compact,bodies,count,bladeCount,median,previous,radius});
}
hooks.deregister();
