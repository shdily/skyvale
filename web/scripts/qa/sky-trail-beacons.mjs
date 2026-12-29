// CPU only. From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/sky-trail-beacons.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { extname } from 'node:path';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(!id.startsWith('.') && !id.startsWith('@/'))return next(id,context);
    const u=id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if(!u.href.startsWith(src.href))return next(id,context);
    if(!extname(u.pathname)) {
      for(const ext of ['.ts','/index.ts','.js']){
        if(existsSync(new URL(u.href+ext))){u.pathname+=ext;break;}
      }
    }
    return {url:u.href,shortCircuit:true};
  },
  load(url,context,next) {
    if(!url.startsWith(src.href))return next(url,context);
    if(url.endsWith('?url'))return {format:'module',shortCircuit:true,source:'export default '+JSON.stringify(url)};
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json') ? 'export default '+text :
      stripTypeScriptTypes(text,{mode:'transform'}).replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return {format:'module',shortCircuit:true,source};
  },
});
globalThis.window=new EventTarget();
globalThis.document=new EventTarget();
const {GroundTravelController}=await import('../../src/world/render/GroundTravelController.ts');
const {SkyTrailBeacons}=await import('../../src/world/render/skyTrailBeacons.ts');
const {SKY_TRAIL_VISITS:sites}=await import('../../src/world/render/skyTrailVisits.ts');
const {SKY_BRIDGES,skyDeck,blockedInSkyCapital}=await import('../../src/world/graph/skyCapital.ts');

const v=()=>new THREE.Vector3();
const near=(a,b,epsilon=3e-4)=>assert(Math.abs(a-b)<=epsilon, a+' vs '+b);
const triangles=mesh=>mesh.geometry.index.count/3;
assert.equal(sites.length,23);
assert.equal(sites.filter(p=>p.island).length,7);
assert.equal(new Set(sites.map(p=>p.id)).size,23);
assert.equal(new Set(sites.map(p=>p.bit)).size,23);

function inspect(mesh) {
  const {attributes,index}=mesh.geometry;
  const a=v(),b=v(),c=v(),n=v();
  for(const attr of Object.values(attributes))assert(attr.array.every(Number.isFinite));
  const pos=attributes.position;
  assert.equal(index.count%3,0);
  for(let i=0;i<index.count;i+=3){
    const j=index.getX(i);
    a.fromBufferAttribute(pos,j);
    b.fromBufferAttribute(pos,index.getX(i+1)).sub(a);
    c.fromBufferAttribute(pos,index.getX(i+2)).sub(a);
    b.cross(c);
    assert(b.lengthSq()>1e-14,mesh.name+' degenerate triangle');
    if(attributes.normal)assert(b.dot(n.fromBufferAttribute(attributes.normal,j))>0,mesh.name+' winding');
  }
  if(!mesh.isInstancedMesh)return;
  const glass=new Set();
  for(let i=0;i<pos.count;i++){
    const brush=attributes.aBrush.getX(i);
    if(brush===12 || brush===16 || brush===20)glass.add(brush);
  }
  assert.equal(glass.size,3);
  assert(!mesh.castShadow && mesh.receiveShadow);
}

// Locate a slot by its actual matrix. The instance list may be reordered as
// the camera crosses a lamp or a different group of islands comes in range.
function slot(mesh,site) {
  const m=new THREE.Matrix4(),p=v();
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,m);
    p.setFromMatrixPosition(m);
    if(Math.hypot(p.x-site.anchorX,p.y-site.anchorY,p.z-site.anchorZ)<.001){
      const a=mesh.geometry.attributes.lampState;
      return {m,lit:a.getX(i),active:a.getY(i),age:a.getZ(i),alpha:a.getW(i)};
    }
  }
}

function verifyAnchor(site,mesh,matrix,camera) {
  const point=v(), p=v(), a=v();
  const span=SKY_BRIDGES.find(s=>site.bridge===s.from+'-'+s.to);
  const axis=v().set(site.x-site.anchorX,0,site.z-site.anchorZ).normalize();
  near(point.set(0,0,1).transformDirection(matrix).dot(axis),1);
  const {position, aBrush}=mesh.geometry.attributes;
  let clearance=Infinity, nearRail=false, screenEdge=0;
  const half=span?.half??0;
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i);
    p.copy(point).applyMatrix4(matrix);
    if(span){
      const edge=Math.abs((p.x-span.a.x)*span.uz-(p.z-span.a.z)*span.ux)-half;
      clearance=Math.min(clearance,edge);
      if(edge<.23 && point.y>=1.01 && point.y<=1.16)nearRail=true;
    }else{
      clearance=Math.min(clearance,p.y-site.anchorY);
      assert(!blockedInSkyCapital(p.x,p.z,.15,p.y),site.id+' overlaps a roof or tree');
    }
    if(aBrush.getX(i)>=10){
      // Lower bound under the full hinge excursion, including the tip
      // and the glass ribs, independent of time or wind direction.
      const pivot=(Math.floor((aBrush.getX(i)-10)/4)-1)*.69;
      const radius=Math.hypot(point.x-pivot,point.y-3.79);
      assert(3.79-radius>2.7,site.id+' swinging chime below clearance');
      a.copy(p).project(camera);
      screenEdge=Math.max(screenEdge,Math.abs(a.x),Math.abs(a.y));
      assert(a.z>0 && a.z<1);
    }
  }
  assert(screenEdge<.7,site.id+' lamps outside follow view');
  if(span)assert(nearRail && clearance>.21,site.id+' must meet rail outside walkable deck');
  else assert(clearance>2.7,site.id+' hanging lamp clips a visitor');
  return {clearance,screenEdge};
}

for(const compact of [false,true]){
  const camera=new THREE.PerspectiveCamera(49,compact?844/390:16/9,.5,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:()=>0});
  if(compact)actor.usePhoneCamera();
  const view=new SkyTrailBeacons(compact);
  const root=new THREE.Group();
  root.add(view.group);
  const [islands,bridges,echo]=view.group.children;
  assert.equal(view.group.children.length,3);
  assert.equal(islands.count,7);
  assert.equal(bridges.count,16);
  assert.equal(islands.material,bridges.material);
  assert(echo.material.transparent && !echo.material.depthWrite && echo.material.forceSinglePass);
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
  islands.material.onBeforeCompile(shader,{});
  assert(shader.vertexShader.includes('site=modelMatrix*instanceMatrix'));
  assert(shader.vertexShader.includes('aBrush') && shader.vertexShader.includes('lampState'));
  assert(shader.fragmentShader.includes('air(color,vLampWorld)'));
  const clock=shader.uniforms.uBellTime.value;
  for(const mesh of view.group.children)inspect(mesh);
  let freed=0;
  const watch=thing=>thing.addEventListener('dispose',()=>freed++);
  for(const mesh of view.group.children)watch(mesh.geometry);
  for(const part of [islands,bridges,islands.material,echo.material])watch(part);
  let mask=0, maxWork=0, minGap=Infinity, lowest=Infinity, edge=0;
  const eye=v(),position=v(),target=v();
  for(const site of sites){
    assert(actor.restoreSkyPosition(site.x,site.z,site.yaw),site.id);
    const p=actor.getPlayerPosition();
    near(site.x,p.x); near(site.y,p.y); near(site.z,p.z);
    near(p.y,skyDeck(p.x,p.z));
    actor.setCameraView(.14,7.12);
    camera.updateMatrixWorld(true);
    const mesh=site.bridge?bridges:islands;
    view.update(.016,p,false,mask,site.id,camera.position);
    const visible=slot(mesh,site);
    assert(visible && visible.active && !visible.lit && visible.alpha===1,site.id+' missing while facing');
    const {clearance,screenEdge}=verifyAnchor(site,mesh,visible.m,camera);
    edge=Math.max(edge,screenEdge);
    if(site.bridge)minGap=Math.min(minGap,clearance);else lowest=Math.min(lowest,clearance);
    const work=islands.count*triangles(islands)+bridges.count*triangles(bridges)+triangles(echo);
    maxWork=Math.max(maxWork,work);
    assert(work<(compact?15000:26000),'triangle budget '+work);

    mask|=site.bit;
    view.update(.045,p,false,mask,null,camera.position);
    const hit=slot(mesh,site);
    assert(hit.lit && !hit.active && hit.age>0 && echo.visible && echo.material.opacity>0);
    near(echo.position.x,site.anchorX);near(echo.position.z,site.anchorZ);
    position.copy(echo.position);
    const age=clock.x;
    view.update(0,p,false,mask,null,camera.position);
    assert.equal(clock.x,age);
    assert(position.equals(echo.position));
    for(let j=0;j<16;j++)view.update(.1,p,false,mask,null,camera.position);
    assert(!echo.visible && slot(mesh,site).lit && slot(mesh,site).age===-1);
    view.light(site.id);
    view.update(.08,p,false,mask,null,camera.position);
    assert(echo.visible && slot(mesh,site).age>0);
    const frozen=clock.x;
    view.update(.12,p,true,mask,site.id,camera.position);
    assert.equal(clock.x,frozen);
    assert.equal(clock.y,0);
    assert(!echo.visible && slot(mesh,site).lit && slot(mesh,site).age===-1);
    view.update(.08,p,false,mask,null,camera.position);
    assert(!echo.visible,'motion toggle replayed a strike');
    const attr=mesh.geometry.attributes.lampState;
    const version=attr.version, transforms=mesh.instanceMatrix.version;
    for(let j=0;j<20;j++)view.update(1/60,p,false,mask,null,camera.position);
    assert.equal(attr.version,version,'idle instance uploads');
    assert.equal(mesh.instanceMatrix.version,transforms,'idle matrix uploads');

    // Cross the lens from a clear angle. At least one intermediate opacity
    // must precede full cutoff. Leaning back restores the completed enamel.
    target.set(site.anchorX,site.anchorY+3.69,site.anchorZ);
    let partial=false;
    for(let j=0;j<=60;j++){
      eye.copy(camera.position).lerp(target,j/60);
      view.update(1/60,p,false,mask,null,eye);
      const value=slot(mesh,site)?.alpha??0;
      if(value>0 && value<1)partial=true;
    }
    assert(partial && !slot(mesh,site),site.id+' lens collision');
    view.update(1/60,p,false,mask,null,camera.position);
    assert.equal(slot(mesh,site).lit,1);
    for(const height of [.73,1.4,2.86,3.3,4.1,4.71]){
      position.set(site.anchorX,site.anchorY+height,site.anchorZ);
      view.update(.03,position,false,mask,null,camera.position);
      assert(!slot(mesh,site),site.id+' glider sweep @ '+height);
    }
    view.update(.03,position.set(site.anchorX,site.anchorY+6.8,site.anchorZ),false,mask);
    assert.equal(slot(mesh,site)?.lit,1);
  }

  assert.equal(mask,(1<<23)-1);
  const first=sites[0];
  view.update(1/60,first,false,0);
  assert.equal(slot(islands,first).lit,0);
  view.update(1/60,position.set(0,30,0),false,0);
  assert(view.group.children.every(mesh=>!mesh.visible));
  view.update(1/60,position.set(-1000,795,-1000),false,0);
  assert.equal(islands.count+bridges.count,0);
  view.update(1/60,first,false,0,first.id);
  assert(slot(islands,first)?.active);
  view.dispose();view.dispose();
  assert.equal(freed,7);
  assert.equal(root.children.length+view.group.children.length,0);
  view.light(first.id);
  view.update(1,first,false,mask);
  assert.equal(view.group.children.length,0);
  actor.dispose();
  console.log(JSON.stringify({compact,lamps:sites.length,draws:{idle:2,success:3,ground:0},
    maxWork,deckGap:+minGap.toFixed(3),islandClearance:+lowest.toFixed(3),maxGlassNdc:+edge.toFixed(3),freed}));
}
