// node --single-threaded --v8-pool-size=1 --disable-warning=ExperimentalWarning scripts/qa/hillside-craft.mjs
// No renderer or web server. Inspect the final batches as well as the local
// trim templates, and drive the real controller up and down every stair.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id,src));

const { AdventureCommons }=await load('render/AdventureCommons.ts');
const { FrontierLandmarks }=await load('render/FrontierLandmarks.ts');
const { GroundTravelController }=await load('render/GroundTravelController.ts');
const { hillsideCraft }=await load('render/hillsideCraft.ts');
const { LODGES, hitsLodge, deskAt }=await load('render/lodgeSites.ts');
const { RIDGE_SITES }=await load('graph/outerRanges.ts');
const { SURFACE }=await load('render/painterly/lodgePaint.ts');
const { LAMP, TILE, WOOD }=await load('render/marketCraft.ts');
const { sampleContinentHeight:ground }=await load('render/macroTerrain.ts');

function take(it) {
  let state;
  do state=it.next(); while(!state.done);
  return state.value;
}

function measure(group) {
  let draws=0,triangles=0;
  group.updateMatrixWorld(true);
  group.traverse(mesh=>{
    if (!mesh.isMesh) return;
    draws++;
    const {index,attributes}=mesh.geometry;
    triangles+=(index?.count??attributes.position.count)/3;
  });
  return {draws,triangles};
}

function lodge(a,compact,commons,actor,report) {
  const g=take(hillsideCraft(a,compact));
  const {room,position,normal,ink}=g.attributes;
  const cluster=commons.group.getObjectByName(a.lake ? 'mirror-lodge' : 'camp-'+a.sector);
  const batch=cluster.children.find(mesh=>mesh.geometry.attributes.ink);
  assert.ok(batch && batch.geometry.index);
  assert.deepEqual(Object.keys(batch.geometry.attributes).sort(),Object.keys(g.attributes).sort());
  const normals=new Vector3();
  const lights=new Set();
  const ids=g.index.array;
  assert.ok(ids.length/3<=(compact?2000:2260));
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    const u=room.getX(i),v=room.getZ(i),h=room.getY(i);
    assert.ok(hitsLodge(x,z,0,y),a.id+' exposed trim '+[u,h,v]);
    assert.ok(Math.abs(normals.fromBufferAttribute(normal,i).length()-1)<.015);
    assert.ok(Math.abs(u)>=a.half-.232 || Math.abs(v)>=a.d-.23,a.id+' interior intrusion');
    assert.ok(v<a.d-.11 || Math.abs(u)>a.door || h>a.lintel+.09,a.id+' lintel');
    if(ink.getW(i)===SURFACE.paper) {
      if(v < -a.d) lights.add('rear');
      if(v > a.d) lights.add('porch');
      if(Math.abs(u)>a.half)lights.add(Math.sign(u));
    }
  }
  for(let i=0;i<ids.length;i+=3) {
    const p=position.array;
    const at=d=>(p[3*ids[i]+d]+p[3*ids[i+1]+d]+p[3*ids[i+2]+d])/3;
    assert.ok(hitsLodge(at(0),at(2),0,at(1)),a.id+' face outside the existing wall');
  }
  report.checkedVertices+=position.count;
  report.newTriangles+=ids.length/3;
  assert.deepEqual(lights,new Set(a.lake?[-1,1,'rear']:[-1,1,'rear','porch']));
  g.dispose();

  const vec=(u,h,v)=>{
    const [x,z]=a.at(u,v);
    return new Vector3(x,a.floor+h,z);
  };
  const ray=(start,target)=>new Raycaster(start,target.clone().sub(start).normalize(),.002,
    target.distanceTo(start)).intersectObject(cluster,true)[0];
  // Probe the assembled mesh, not the source pane. A hidden, reversed or
  // detached window would not be the first hit from the garden.
  for(const s of [-1,1]) {
    const q=a.lake?0:1.77;
    const side=ray(vec(s*(a.half+1),1.875,q+.108),vec(s*(a.half-.1),1.875,q+.108));
    assert.ok(side?.object===batch && batch.geometry.attributes.ink.getW(side.face.a)===SURFACE.paper,
      a.id+' side pane '+s);
  }
  const rear=ray(vec(.098,2.088,-a.d-1),vec(.098,2.088,-a.d+.05));
  assert.ok(rear?.object===batch && batch.geometry.attributes.ink.getW(rear.face.a)===SURFACE.paper,a.id+' rear light');
  for(const u of [-.48,0,.48])for(const h of [.3,1.82,2.14]){
    assert.ok(!ray(vec(u,h,a.d+1.48),vec(u,h,0)),a.id+' blocked threshold');
    report.clearRays++;
  }
  assert.ok(actor.restoreGroundPosition(...a.at(0,a.foot+2.1),a.yaw),a.id+' public approach');
  for(const direction of [1,-1]) {
    let v=0;
    for(let i=0;i<274;i++) {
      actor.setMoveInput(0,direction);
      actor.update(1/60);
      report.walkFrames++;
      const p=actor.getPlayerPosition();
      v=(p.x-a.x)*a.s+(p.z-a.z)*a.c;
      assert.ok(Math.abs((p.x-a.x)*a.c-(p.z-a.z)*a.s)<.041,a.id+' deflection');
      if(direction===1?v<a.counter+1.42:v>a.foot+.79)break;
    }
    actor.releaseControls();
    const p=actor.getPlayerPosition();
    if(direction===1) assert.ok(deskAt(p.x,p.z)===a && Math.abs(a.floor-p.y)<.071,a.id+' desk');
    else assert.ok(v>a.foot+.7&&!deskAt(p.x,p.z),a.id+' return');
    report.trips++;
  }
}

function highlands(site,region,actor,report) {
  const frame=region.group.getObjectByName(site.name);
  const mill=site.id==='sun-hill';
  assert.equal(frame.children.length,mill?2:1);
  const point=new Vector3();
  const fixed=frame.children.find(mesh=>mesh.name!=='风轮');
  const tags=new Map();
  const {position,pigment}=fixed.geometry.attributes;
  const wheel=frame.getObjectByName('风轮');
  let closest=Infinity;
  for(let i=0;i<position.count;i++) {
    point.fromBufferAttribute(position,i);
    const kind=pigment.array[i*4+3];
    tags.set(kind,(tags.get(kind)??0)+1);
    if(mill) {
      // Exclude only the axle. A cylinder swept by the entire moving
      // assembly bounds all four sails at every angle, including gusts.
      const r=Math.hypot(point.x-wheel.position.x,point.y-wheel.position.y);
      if(r>.82 && r<8.34)closest=Math.min(closest,wheel.position.z-point.z);
    }
    point.applyMatrix4(fixed.matrixWorld);
    const {x,y,z}=point;
    assert.ok(Number.isFinite(x+y+z));
    if(y-ground(x,z)>.9) {
      assert.ok(!actor.isFree(x,z,null,y),site.id+' lens '+point.toArray());
      if(y-ground(x,z)<2.5)assert.ok(!actor.isFree(x,z),site.id+' walk '+point.toArray());
      report.checkedVertices++;
    }
  }
  assert.ok(tags.get(TILE)>=64 && tags.get(WOOD)>=100,site.id+' missing roof or frame');
  if(site.id!=='mist-summit')assert.ok(tags.get(LAMP)>=40,site.id+' missing lamplight');
  if(mill) {
    const span=wheel.geometry.attributes.position;
    let rim=0;
    for (let i=0;i<span.count;i++)rim=Math.max(rim,-span.getZ(i));
    assert.ok(closest-rim>.22,'mill blade clearance');
    report.sailClearance=+(closest-rim).toFixed(3);
    const before=wheel.rotation.z;
    region.update(.25,point.copy(frame.position));
    assert.ok(wheel.rotation.z<before);
  }
  for(let i=-3;i<=3;i++) {
    assert.ok(actor.restoreGroundPosition(site.x+i*Math.cos(site.yaw),site.z-i*Math.sin(site.yaw),site.yaw),
      site.id+' obstructed approach');
    report.arrivals++;
  }
}

for(const compact of [true,false]) {
  const commons=new AdventureCommons(ground,compact),region=new FrontierLandmarks(ground,compact);
  const actor=new GroundTravelController({camera:new PerspectiveCamera(49,16/9,.1,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:ground});
  const homes=measure(commons.group),ridges=measure(region.group);
  const report={compact,homes,ridges,checkedVertices:0,newTriangles:0,clearRays:0,
    trips:0,walkFrames:0,arrivals:0};
  try {
    assert.equal(LODGES.length,10);
    assert.equal(commons.obstacles.filter(a=>a.lodge).length,LODGES.length);
    // Only the four lodging clusters belong to this budget. Vendors and
    // the boats run separate batches, even when they share the same hill.
    const clusters=commons.group.children.filter(o=>o.name.startsWith('camp-sector-')||o.name==='mirror-lodge');
    assert.equal(clusters.length,4);
    const batches=clusters.map(measure);
    assert.equal(batches.reduce((n,b)=>n+b.draws,0),31);
    const lodgingTriangles=batches.reduce((n,b)=>n+b.triangles,0);
    assert.equal(ridges.draws,93);
    assert.ok(lodgingTriangles<=(compact?165000:186000));
    assert.ok(ridges.triangles<=(compact?161000:194000));
    actor.setEnabled(true);
    actor.setExclusions([...commons.obstacles,...region.obstacles]);
    for(const a of LODGES)lodge(a,compact,commons,actor,report);
    // The shared room mesh now has fluted warm windows and trimmed pottery.
    // This count excludes the exterior joinery measured independently above.
    assert.equal(lodgingTriangles-report.newTriangles,compact?149522:168158);
    for(const id of ['sun-hill','glacier-beacon','west-light','mist-summit'])
      highlands(RIDGE_SITES.find(site=>site.id===id),region,actor,report);
    assert.equal(report.trips,20);
    assert.equal(report.arrivals,28);
    assert.equal(report.clearRays,90);
    console.log('PASS',JSON.stringify(report));
  } finally {
    actor.dispose();
    commons.dispose();
    region.dispose();
    assert.equal(commons.group.children.length+region.group.children.length,0);
  }
}
