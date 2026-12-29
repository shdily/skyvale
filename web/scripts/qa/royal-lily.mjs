// From web: node --single-threaded --v8-pool-size=1 scripts/qa/royal-lily.mjs
// Validate the actual district batches, then look along both flower rows from the aisle.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, ctx);
    if (!/\.(ts|json)$/.test(id)) id += '.ts';
    return { url:id, format:'module', importAttributes:{}, shortCircuit:true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const text = readFileSync(new URL(url), 'utf8');
    const source = url.endsWith('.json') ? 'export default ' + text
      : stripTypeScriptTypes(text, { mode:'transform', sourceUrl:url });
    return {source, format:'module', shortCircuit:true};
  },
});

const load = name => import(new URL('world/render/' + name + '.ts', src));
const { Craft, CANOPY, LEAF } = await load('marketCraft');
const { GardenQuarter } = await load('gardenQuarters');
const { CONSERVATORY: { x, z }, BOTH, GLASS_RIBS, ROYAL_PAVING } = await load('royalParcels');
const { royalClearance } = await load('royalClearance');
const { crownLily } = await load('royalLily');
const { conservatory } = await load('royalConservatory');

class Detail extends Craft {
  plants = 0;
  plant(...args) { this.plants++; super.plant(...args); }
}
const mat = new MeshBasicMaterial({ side:DoubleSide });
const a = new Vector3(), b = new Vector3(), c = new Vector3(), ray = new Raycaster();
for (const compact of [true, false]) {
  const plots = new Map(), body = new GardenQuarter(compact, plots), detail = new Detail(compact);
  const jewel = body.jewel.bind(body);
  body.jewel = (color, u, y, v, ...rest) => {
    if (Math.abs(Math.abs(v-z)-7.68)<1.4 && y<2.12 && Math.abs(x-u)<13.3) assert.fail('hard gem in planter');
    jewel(color, u, y, v, ...rest);
  };
  conservatory({body, detail, compact});
  const batch = detail.finish();
  assert.equal(plots.size, 0, 'new garden plots');
  assert.equal(batch.groups.length, 0, 'extra detail draw');
  assert.ok(batch.index.array instanceof Uint16Array);
  const mesh = new Mesh(batch, mat);
  let instances = 0, triangles = 0, visible = 0, count = 0;
  let aisle = Infinity, gap = Infinity, highest = 0;
  const colours = new Set();
  for (const s of BOTH) for (let i=-8; i<=8; i++) {
    const u = x + i*1.49, v = z + s*7.68;
    const plant = new Detail(compact);
    crownLily(plant, u, v, s, i);
    const g = plant.finish(), {position, normal, pigment} = g.attributes;
    instances += plant.plants;
    triangles += g.index.count/3;
    count++;
    const layers = new Set();
    g.computeBoundingBox();
    const box = g.boundingBox, size = box.getSize(a);
    assert.ok(size.x>1.55 && size.z>1.55 && size.y>.48, 'missing canopy');
    assert.ok(box.min.y<=1.49 && box.min.y>=1.45, 'floating roots');
    for (let k=0; k<position.count; k++) {
      const {x:X,y,z:Z} = a.fromBufferAttribute(position, k);
      const tag = pigment.array[k*4+3];
      layers.add(tag);
      colours.add(pigment.array.slice(k*4,k*4+3).join(','));
      const motion = tag===LEAF ? .045 : 0;
      assert.ok(Math.abs(X-x)+motion<13.3 && Math.abs(Z-v)+motion<1.39, 'outside soil');
      assert.ok(y<=2.12 && royalClearance(X,Z,0,false)>=y, 'outside planter collision');
      assert.ok(Math.abs(b.fromBufferAttribute(normal,k).length()-1)<.01, 'normal');
      highest = Math.max(highest,y);
      aisle = Math.min(aisle,Math.abs(Z-z)-motion);
      for (const d of GLASS_RIBS) gap = Math.min(gap,Math.hypot(X-x-d,Z-z-s*9.8)-.55-motion);
    }
    assert.deepEqual(layers,new Set([CANOPY,LEAF,0]));
    for (let k=0; k<g.index.count; k+=3) {
      a.fromBufferAttribute(position,g.index.getX(k));
      b.fromBufferAttribute(position,g.index.getX(k+1));
      c.fromBufferAttribute(position,g.index.getX(k+2));
      assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-10,'collapsed face');
    }
    const eye = new Vector3(u,ROYAL_PAVING+1.57,z);
    let seen = false;
    for (const y of [1.84,1.9,1.96]) for (const dx of [-.15,0,.15]) {
      ray.set(eye,a.set(dx,y-eye.y,s*7.2).normalize());
      const hit = ray.intersectObject(mesh,false)[0];
      if (!hit || hit.distance>8) continue;
      const p = batch.attributes.pigment.array, j = hit.face.a*4;
      if (p[j+3]===0 && (p[j]>p[j+1] || p[j+2]>p[j+1])) seen = true;
    }
    if (seen) visible++;
    g.dispose();
  }
  console.log({compact, count, visible, triangles, colours:colours.size, gap, aisle, highest});
  assert.equal(instances,detail.plants,'all crowns baked into one detail mesh');
  assert.equal(count,34);
  assert.equal(visible,count);
  assert.ok(aisle>6.35 && gap>.36 && highest<2.12);
  assert.ok(colours.size>=20 && triangles<=(compact?5200:8800));
  batch.dispose();
}
mat.dispose();
