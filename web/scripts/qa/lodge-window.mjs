// From web/ run node --single-threaded --experimental-transform-types scripts/qa/lodge-window.mjs
// Ray-test the garden, glass and door in both assembled nursery batches.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Raycaster, Triangle, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (context.parentURL?.startsWith(src.href) && (id.startsWith('.') || id.startsWith('file:'))) {
      const url = new URL(id, context.parentURL);
      if (!/\.\w+$/.test(url.pathname)) return { url: url.href+'.ts', shortCircuit:true };
    }
    return next(id, context);
  },
  load(url, context, next) {
    if (url.startsWith(src.href) && url.endsWith('.json')) return {
      format:'module', shortCircuit:true, source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url, context);
  },
});
const load = name => import(new URL('world/render/'+name+'.ts',src));
const { AdventureCommons } = await load('AdventureCommons');
const { ADVENTURE_CAMPS } = await load('adventureLocations');
const { CAMP_HOMES, hitsLodge, lodgeFloor } = await load('lodgeSites');
const { sampleContinentHeight } = await load('macroTerrain');
const { nurseryWindow } = await load('lodgeWindow');
const home = CAMP_HOMES.find(h => h.id === 'sector-start-nest');
const camp = ADVENTURE_CAMPS[home.sector];
const centerY = home.floor+2.02, front = home.z+home.d;
const v = (attr, i) => new Vector3().fromBufferAttribute(attr,i);
const pieces = nurseryWindow();
assert.deepEqual(pieces.map(g => g.attributes.position.count), [72,12,24]);
const planes = new Set();
for (const g of pieces) {
  assert.equal(g.index,null);
  const { position:p, normal:n, color:c } = g.attributes;
  for (let i=0; i<p.count; i+=3) {
    const tri = new Triangle(v(p,i), v(p,i+1), v(p,i+2));
    const face = tri.getNormal(new Vector3());
    assert(tri.getArea() > .0001 && face.z > 0, 'degenerate or inward face');
    planes.add(face.toArray().map(value => Math.round(value*100)).join(','));
    for (let j=i;j<i+3;j++) {
      assert(v(n,j).dot(face) > .99999);
      assert(v(c,j).toArray().every(k => k > 0 && k <= 3));
      assert(home.windowX-Math.abs(p.getX(j)) >= home.door+.8999, 'door jamb clearance');
      assert(p.getZ(j) <= .321 && p.getZ(j) >= -.013);
    }
  }
}
assert(planes.size >= 18, 'missing bevel or crest facets');

function check(compact) {
  const model = new AdventureCommons(sampleContinentHeight,compact);
  try {
    const cluster = model.group.getObjectByName('camp-sector-start');
    model.group.updateMatrixWorld(true);
    const mesh = hex => {
      const list = cluster.children.filter(m => m.material.color.getHexString() === hex);
      assert.equal(list.length,1);
      return list[0];
    };
    const timber = mesh('8e633f'), paper = mesh('f6cf95');
    assert.equal(timber.castShadow,!compact);
    assert.equal(timber.receiveShadow,!compact);
    const ray = new Raycaster();
    let hits = 0, clear = 0;
    function first(origin, target) {
      ray.set(origin, target.clone().sub(origin).normalize());
      ray.far = origin.distanceTo(target) + .001;
      return ray.intersectObject(cluster,true)[0];
    }
    const startZ = camp.z+camp.arrivalOffsetZ;
    const start = new Vector3(camp.x,sampleContinentHeight(camp.x,startZ)+2.8,startZ);
    for (const side of [-1,1]) {
      const centerX = home.x+side*home.windowX;
      const at = (x,y,z) => new Vector3(centerX+x,centerY+y,front+z);
      // Compare every corner to the actual merged timber geometry.
      const p = timber.geometry.attributes.position;
      const offset = Array.from({length:p.count},(_,i)=>i).find(i =>
        Math.abs(p.getX(i)-centerX+.49)<.00001 && Math.abs(p.getY(i)-centerY+.54)<.00001 &&
        Math.abs(p.getZ(i)-front+.012)<.00001);
      assert.notEqual(offset,undefined);
      let k = offset;
      for (const g of pieces) for (let i=0;i<g.attributes.position.count;i++) {
        const local = v(g.attributes.position,i);
        assert(v(p,k++).distanceTo(at(local.x,local.y,local.z)) < .00001);
      }
      const inspect = (x,y,z,name,material=timber,eye=at(x,y,4)) => {
        const target = at(x,y,z);
        const hit = first(eye,target);
        assert(hit?.object === material && hit.point.distanceTo(target) < .002,
          name+' hidden or mis-seated '+JSON.stringify({side,compact,actual:hit?.point,target}));
        if (material === timber) assert(hit.face.a >= offset && hit.face.a < k);
        hits++;
      };
      inspect(.153,.167,.2075,'right light',paper);
      inspect(-.153,.167,.2075,'left light',paper);
      inspect(.008,.221,.245-.041*.008/.048,'upright');
      inspect(.211,.008,.255-.051*.008/.038,'crossbar');
      for (const s of [-1,1]) {
        inspect(.284*s,.344,.2425,'splayed shoulder');
        for (const x of [.339,.429]) inspect(x*s,.08,.2075+.0785*(x-.322)/.126,'reveal');
      }
      const depth = .320-.115*(.009/.116+.013/.136);
      inspect(.009,.013,depth,'peg');
      inspect(.009,.013,depth,'from steps',timber,new Vector3(home.x,home.floor+1.83,front+5));
      inspect(.009,.013,depth,'from arrival',timber,start);
    }
    for (const x of [-.8,0,.8]) for (const h of [.34,1.72,2.14]) {
      const line = z => new Vector3(home.x+x,home.floor+h,front+z);
      assert(!first(line(1.48),line(-1.1)), 'threshold obstruction');
      const point = line(.1);
      assert(!hitsLodge(point.x,point.z,.45) && lodgeFloor(point.x,point.z) === home.floor);
      clear++;
    }
    return { compact, hits, clear, timberTriangles:2*36, glassTriangles:2*12, planes:planes.size };
  } finally { model.dispose(); }
}
try { console.log(JSON.stringify([check(false),check(true)])); }
finally { pieces.forEach(g => g.dispose()); }
