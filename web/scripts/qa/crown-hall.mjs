// CPU geometry probes. Run node --single-threaded --experimental-transform-types scripts/qa/crown-hall.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
globalThis.window=new EventTarget();
const {HighCastle}=await import('../../src/world/render/HighCastle.ts');
const {CASTLE,NAVE,hitsHighCastle}=await import('../../src/world/render/highCastleLayout.ts');
const {CROWN}=await import('../../src/world/render/crownProfile.ts');
const triangles=m=>m.geometry.index.count/3*(m.isInstancedMesh?m.count:1);

// Linear vertex tints are measured before light, post-processing and fog.
function checkGlaze(dome,drum) {
  const {aBrush,tint}=dome.geometry.attributes;
  const levels=new Set();
  let total=0,samples=0;
  for(let i=0;i<aBrush.count;i++){
    if(aBrush.getX(i)!==3)continue;
    const y=.2126*tint.getX(i)+.7152*tint.getY(i)+.0722*tint.getZ(i);
    assert.ok(y>0 && y<1);
    total+=y;samples++;
    levels.add(y.toFixed(5));
  }
  const mean=total/samples;
  assert.ok(mean>.18 && mean<.32 && levels.size>=90,'lost enamel shading');
  // Tangent width of each full-height lead, projected head on at 1080p.
  const {position:p,aBrush:tag}=drum.geometry.attributes;
  const widths=[];
  for(let i=0;i<p.count;i+=4) {
    if(tag.getX(i)!==2 || Math.abs(p.getY(i)-45.48)>.001 || p.getY(i+2)-p.getY(i)<4.3)continue;
    widths.push(Math.hypot(p.getX(i+1)-p.getX(i),p.getZ(i+1)-p.getZ(i)));
  }
  assert.equal(widths.length,CROWN.ribs);
  const focal=540/Math.tan(THREE.MathUtils.degToRad(49/2));
  const pixels=[160,55].map(d=>+(Math.min(...widths)*focal/d).toFixed(2));
  assert.ok(pixels[0]>=1.5 && pixels[1]>=4,'drum mullions subpixel');
  return {mean:+mean.toFixed(4),levels:levels.size,pixels};
}

function checkHall(hall,blocks) {
  assert.ok(blocks.isInstancedMesh);
  const v=new THREE.Vector3(),mx=new THREE.Matrix4();
  const points=hall.geometry.attributes.position;
  const lamps=[-15.5,-33.5].map(z=>{
    let span=0,low=Infinity,count=0;
    function checkPoint(p) {
      assert.ok(p.y>=14 && Math.abs(p.x)<3.2 && Math.abs(p.z-z)<3.2);
      assert.ok(hitsHighCastle(CASTLE.x+p.x,CASTLE.z+p.z,0,CASTLE.y+p.y),'outside lamp collider');
      low=Math.min(low,p.y);span=Math.max(span,Math.hypot(p.x,p.z-z));
      count++;
    }
    for(let i=0;i<points.count;i++) {
      v.fromBufferAttribute(points,i);
      if(Math.abs(v.x)<4 && Math.abs(v.z-z)<4 && v.y>11 && v.y<29)checkPoint(v);
    }
    // The stays are instances. Check their corners as well as the glass.
    for(let i=0;i<blocks.count;i++) {
      blocks.getMatrixAt(i,mx);
      v.setFromMatrixPosition(mx);
      if(Math.abs(v.x)>4 || Math.abs(v.z-z)>4 || v.y<=11 || v.y>=29)continue;
      for(const x of [-.5,.5])for(const y of [-.5,.5])for(const d of [-.5,.5])
        checkPoint(v.set(x,y,d).applyMatrix4(mx));
    }
    assert.ok(count>600 && low<15 && span>2.5);
    assert.ok(!hitsHighCastle(CASTLE.x,CASTLE.z+z,.1,CASTLE.y+13.8));
    return +span.toFixed(2);
  });
  assert.ok(lamps[0]-lamps[1]>.35,'the two pendant silhouettes should differ');
  const ray=new THREE.Raycaster();
  ray.ray.direction.set(0,1,0);
  let detailed=0,slab=0;
  const heights=new Set();
  for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
    ray.ray.origin.set(CASTLE.x+i*1.6,CASTLE.y+NAVE+1.6,CASTLE.z+CROWN.z+j*1.6);
    const hit=ray.intersectObjects([hall,blocks],false)[0];
    assert.ok(hit,'open ceiling');
    const y=hit.point.y-CASTLE.y;
    if(hit.object===blocks && Math.abs(y-29.65)<.001)slab++;
    if(hit.object===hall && y>=29){
      assert.ok(y<29.65 && hit.face.normal.y<0,'coffer facing or clearance');
      assert.ok(hitsHighCastle(hit.point.x,hit.point.z,0,hit.point.y));
      heights.add(y.toFixed(2));detailed++;
    }
  }
  assert.ok(detailed>=90 && slab===0 && heights.size>=14);
  return {lamps,detailed,slab,heights:heights.size};
}

for(const compact of [false,true]){
  const castle=new HighCastle(compact,true);
  try {
    const parts=castle.group.children;
    for(const _ of castle.assembly)if(parts.some(p=>p.name==='王城·双泉庭'))break;
    castle.group.updateMatrixWorld(true);
    const hall=parts.find(p=>p.name==='王城·星穹殿');
    const dome=parts.find(p=>p.name==='王城·绛霞穹顶');
    const drum=parts.find(p=>p.name==='王城·穹顶采光亭');
    assert.equal(hall.material,dome.material);
    assert.equal(drum.material,dome.material);
    assert.equal(parts.length,10);
    const cap=triangles(dome)+triangles(drum);
    const core=parts.reduce((n,m)=>n+triangles(m),0)-cap;
    assert.ok(cap<=(compact?9300:12000) && core<=(compact?47000:65000));
    console.log({compact,core,cap,...checkGlaze(dome,drum),...checkHall(hall,parts[parts.indexOf(hall)+1])});
  } finally { castle.dispose(); }
}
