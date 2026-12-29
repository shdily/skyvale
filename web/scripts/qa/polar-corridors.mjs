// CPU only. node --single-threaded scripts/qa/polar-corridors.mjs [--web <web>] [--manifest <pack-manifest.json>]
// Compare real patrol motion to both terrain grids, including asynchronous
// tail strokes. The optional pack run reads skinned geometry only.
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as T from 'three';

const {values} = parseArgs({options:{web:{type:'string'},manifest:{type:'string'}}});
const local = new URL('../../src/',import.meta.url);
const src = values.web ? pathToFileURL(resolve(values.web,'src')+'/') : local;
const changed = ['FrontierLandmarks','FarRanges','farScenery','whalePassage'].map(f=>'world/render/'+f+'.ts');
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (id.startsWith(src.href) && !/\.\w+$/.test(id)) id += existsSync(new URL(id + '/index.ts')) ? '/index.ts' : '.ts';
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    if (!url.endsWith('.ts')) return next(url, context);
    const key = url.slice(src.href.length);
    const file = changed.includes(key) ? new URL(key,local) : new URL(url);
    const source = stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const load = path => import(new URL('world/'+path+'.ts',src).href);

const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {FAR_SITES,RIDGE_SITES}=await load('graph/outerRanges');
const {RIVER_GORGES}=await load('graph/riverGorges');
const {GorgeRockRims}=await load('render/GorgeRockRims');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {ExpeditionVistas}=await load('render/ExpeditionVistas');
const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
const {FarRanges}=await load('render/FarRanges');
const {continentAxes,sampleContinentHeight}=await load('render/macroTerrain');
const {gridSampler}=await load('render/terrainSampler');
const {withHarborFloor}=await load('render/harborFloor');
const {cutDeckHeight}=await load('render/terrainRelief');
const {fitCompanionSlot}=await load('nodes/companionSpace');
const {regionalLook,weatherAt}=await load('render/regionalSky');
const cuts = WORLD_ISLANDS.filter(s => s.kind !== 'terrain').map(({position:[x,,z]}) =>
  ({ x,z,ceiling:sampleContinentHeight(x,z)+.32 }));
// Resolve the original float32 grid lazily, as in defaultGroveGround.
function terrain(compact) {
  const { xs,zs } = continentAxes(compact);
  const x = i => xs[i%xs.length], z = i => zs[Math.floor(i/xs.length)];
  const cache = new Map();
  return withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
    getX:i => Math.fround(x(i)), getZ:i => Math.fround(z(i)),
    getY:i => {
      if (!cache.has(i)) {
        const h = sampleContinentHeight(x(i),z(i));
        cache.set(i,Math.fround(cutDeckHeight(x(i),z(i),h,cuts)));
      }
      return cache.get(i);
    },
  },sampleContinentHeight));
}


globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const v=(x,y,z)=>new T.Vector3(x,y,z);


hooks.deregister();
globalThis.window=new EventTarget();
function field(compact) {
  const ground=terrain(compact),city=new FarRanges(ground,compact);
  const ridges=new FrontierLandmarks(ground,compact), rocks=new GorgeRockRims(ground,compact);
  const vistas=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const aspect=compact?844/390:16/9;
  const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35)*360/Math.PI);
  const camera=new T.PerspectiveCamera(fov,aspect,.5,1500);
  const g=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
    visibleGround:ground,rockSurface:(x,z)=>rocks.surface.heightAt(x,z)});
  g.setExclusions([...city.obstacles,...ridges.obstacles,...rocks.obstacles,...vistas.obstacles]);
  if(compact)g.usePhoneCamera();
  const groups=[city.group,ridges.group,rocks.group,vistas.group];
  function warp(p,center=false) {
    const spot=center?p:g.outdoorApproach(p.x,p.z,4,p.arrivalYaw??p.yaw);
    assert.ok(spot,p.id+' approach');
    g.placeAt(spot.x,spot.z,center?p.yaw:Math.atan2(spot.x-p.x,spot.z-p.z));
    if (p.zoom) g.frameHallEntrance(p.tilt,p.zoom);
    else g.setCameraView(.14,compact?7.12:10.1);
    const feet=g.getPlayerPosition();
    camera.updateMatrixWorld(true);
    city.update(0,feet);
    ridges.update(0,feet);
    for (const group of groups) group.updateMatrixWorld(true);
    return feet;
  }
  return {city,ridges,ground,groups,camera,g,warp,dispose(){
    for(const part of [city,ridges,rocks,vistas,g])part.dispose();
  }};
}
const BODY={radius:.42,front:.48,back:.52,height:.68,hover:true};

function survey(w) {
  const {city,camera,warp,groups,g,ground}=w;
  const ray=new T.Raycaster(),body=BODY;
  let visits=0,blocked=[],slots=0,walls=0,minScreen=1;
  const ice=[],ratios=[];
  for(const site of [...RIDGE_SITES,...RIVER_GORGES.map(g=>g.trail),...FAR_SITES.slice(0,4)]) {
    const feet=warp(site).clone(),yaw=g.groundYaw;
    const nearby=[];
    for(const group of groups)group.traverseVisible(o=>{
      if(!o.isMesh || o.material.transparent)return;
      if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
      const s=o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld);
      if(s.distanceToPoint(feet)<24)nearby.push(o);
    });
    const clear=(a,b)=>{
      const d=b.clone().sub(a);
      ray.near=.05;
      ray.far=d.length()-.05;
      ray.set(a,d.normalize());
      return !ray.intersectObjects(nearby,false).length;
    };
    function subject(p,h,tag) {
      const head=v(p.x,p.y+h,p.z);
      const screenHeight=head.clone().project(camera).y-p.clone().project(camera).y;
      minScreen=Math.min(minScreen,screenHeight*.5);
      if(!clear(camera.position,head))blocked.push(site.id+'/'+tag);
      if(!clear(v(p.x,p.y+.2,p.z),head))walls++;
      return screenHeight*.5;
    }
    const human=subject(feet,1.84,'walker');
    const owner={position:feet,rotation:{y:yaw}},slot={x:1.14,z:.64};
    if(fitCompanionSlot(g,owner,slot,0,body)){
      const x=feet.x+slot.x*Math.cos(yaw)+slot.z*Math.sin(yaw);
      const z=feet.z-slot.x*Math.sin(yaw)+slot.z*Math.cos(yaw);
      assert.ok(g.petPoseClear(x,z,yaw,body),site.id);
      const pet=subject(v(x,g.sampleVisualGround(x,z),z),body.height,'pet');
      ratios.push(pet/human);
      slots++;
    }
    visits++;
    const fixed=city.group.getObjectByName(site.name)?.getObjectByName('glacier-ice');
    if(fixed)ice.push(inspectIce(fixed,site,camera,ground));
  }
  assert.ok(visits===30 && visits===slots && !walls && !blocked.length,JSON.stringify({visits,slots,walls,blocked}));
  assert.ok(ratios.every(n=>n>.22 && n<.52),'companion screen size');
  assert.equal(ice.length,2);
  for(const sample of ice) assert.ok(sample.bright.every(n=>n>0),sample.site+' unlit facets');
  return {visits,slots,walls,blocked,minScreen,petRange:[Math.min(...ratios),Math.max(...ratios)],ice};
}

// Upper bound on direct specular response before fog, cloud shadow and
// frost. Sample the projected mesh normals, never a rendered image.
function inspectIce(mesh,site,camera,ground) {
  const {position,normal,ice}=mesh.geometry.attributes;
  const point=v(),eye=v(),n=v(),reflected=v();
  const lights=['day','dusk'].map(t=>regionalLook('light','arch',weatherAt(site.x,site.z),t).sunDir);
  const bright=[0,0],peak=[0,0];
  let visible=0;
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
    eye.copy(camera.position).sub(point).normalize();
    if(point.y<ground(point.x,point.z) || ice.getY(i)>.5)continue;
    point.project(camera);
    if(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))>1)continue;
    n.fromBufferAttribute(normal,i).transformDirection(mesh.matrixWorld);
    if(n.dot(eye)<=0)continue;
    reflected.copy(eye).negate().reflect(n);
    visible++;
    for(let j=0;j<lights.length;j++){
      const spec=Math.max(0,reflected.dot(lights[j]))**66;
      if(spec>.1)bright[j]++;
      peak[j]=Math.max(peak[j],spec);
    }
  }
  return {site:site.id,visible,bright,peak};
}

function walkSnow(w) {
  const {g,city,warp}=w;
  const report=[];
  for(const id of ['snow-lanterns','ice-arch','whale-fjord']) {
    const site=FAR_SITES.find(q=>q.id===id),from=warp(site).clone();
    const group=city.group.getObjectByName(site.name);
    const tree=city.obstacles.filter(o=>o.coping && Math.abs(o.coping.radius/o.radius-.28/.054)<.001 && Math.hypot(o.x-site.x,o.z-site.z)<50);
    const test=(o)=>!g.petPoseClear(o.x,o.z,0,BODY) && !g.isFree(o.x,o.z);
    if(id==='snow-lanterns')assert.equal(tree.length,17);
    if(id==='whale-fjord')assert.equal(tree.length,6);
    assert.ok(tree.every(test),'trunk contact '+id);
    const ray=new T.Raycaster(),meshes=group.children.filter(o=>o.isMesh&&!o.material.transparent);
    let actorHits=0,petHits=0,slots=0,overhead=Infinity,walked=0;
    g.setMoveInput(0,1);
    for(let i=0;i<360 && walked<22;i++) {
      g.update(1/60);
      const p=g.getPlayerPosition(),yaw=g.groundYaw;
      walked=Math.hypot(p.x-from.x,p.z-from.z);
      if(i%5)continue;
      ray.near=0;ray.far=25;ray.set(v(p.x,p.y+.2,p.z),v(0,1,0));
      const d=ray.intersectObjects(meshes,false)[0]?.distance??Infinity;
      if(d<1.64)actorHits++;
      overhead=Math.min(overhead,d-1.64);
      const slot={x:1.14,z:.64};
      if(fitCompanionSlot(g,{position:p,rotation:{y:yaw}},slot,0,BODY)) {
        slots++;
        const u=p.x+slot.x*Math.cos(yaw)+slot.z*Math.sin(yaw),z=p.z+slot.z*Math.cos(yaw)-slot.x*Math.sin(yaw);
        ray.set(v(u,g.sampleVisualGround(u,z)+.12,z),v(0,1,0));
        if((ray.intersectObjects(meshes,false)[0]?.distance??Infinity)<BODY.height-.12)petHits++;
      }
    }
    g.setMoveInput(0,0);
    assert.ok(walked>=22 && slots>=48 && !actorHits && !petHits && overhead>2,id+' obstructed');
    report.push({id,walked,trees:tree.length,slots,actorHits,petHits,overhead});
  }
  return report;
}

function crystalView(w) {
  const {ridges,camera,g,warp}=w;
  const site=RIDGE_SITES.find(q=>q.id==='glass-hill');
  const p=warp(site).clone(), mesh=ridges.group.getObjectByName(site.name).children[0];
  const {position,pigment}=mesh.geometry.attributes, q=v();
  function sample() {
    camera.updateMatrixWorld(true);
    const tones=new Set();
    let ymax=-Infinity,up=0,all=0;
    for(let i=0;i<position.count;i++){
      q.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
      const rise=q.y-w.ground(q.x,q.z);
      if(rise>.9)assert.ok(!g.isFree(q.x,q.z,null,q.y),'exposed edge '+q.toArray());
      if(rise>.9 && rise<2.5)assert.ok(!g.isFree(q.x,q.z),'unblocked base '+q.toArray());
      if(Math.round(pigment.getW(i)*255)!==4)continue;
      tones.add(pigment.array.slice(i*4,i*4+3).join(','));
      q.project(camera);all++;
      if(q.y>1)up++;
      ymax=Math.max(ymax,q.y);
    }
    return {ymax,up,all,tones:tones.size};
  }
  const arrival=sample();g.frameHallEntrance(-.17,13);
  assert.ok(mesh.geometry.index.count/3<=576,'new faces exceeded cluster budget');
  const trial=sample();
  assert.ok(trial.up===0 && trial.all>0 && trial.tones>20,'facet framing');
  return {at:p.toArray(),walking:arrival,framed:trial};
}
async function packedWhale(manifestURL,level) {
  const model=JSON.parse(readFileSync(manifestURL,'utf8')).models.find(m=>m.entityId==='sky-whale');
  const { GLTFLoader }=await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { MeshoptDecoder }=await import('three/examples/jsm/libs/meshopt_decoder.module.js');
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser=>({name:'geometry-only',beforeRoot() {
    for(const mesh of parser.json.meshes) for(const primitive of mesh.primitives) delete primitive.material;
  }}));
  const bytes=readFileSync(new URL(model[level].url,manifestURL));
  const asset=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const root=asset.scene,mixer=new T.AnimationMixer(root),skins=[];
  root.traverse(p=>{if(p.isSkinnedMesh)skins.push(p);});
  const clip=asset.animations.find(c=>c.name==='swim');
  mixer.clipAction(clip).play();
  const update=(time)=>{mixer.setTime(time);root.updateMatrixWorld(true);};
  const dispose=()=>{mixer.stopAllAction();for(const m of skins){m.geometry.dispose();m.material.dispose();m.skeleton.dispose();}};
  return {root,model,skins,clip,update,dispose};
}

async function patrol(w,compact) {
  const {warp,city,camera,ground}=w;
  const site=FAR_SITES.find(s=>s.id==='whale-fjord');
  const feet=warp(site).clone(), whale=city.group.getObjectByName('云鲸');
  const pose=whale.geometry.attributes.position;
  const packed=values.manifest ? await packedWhale(pathToFileURL(resolve(values.manifest)),compact?'lod1':'lod0') : null;
  const pv=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const deck=new T.Matrix4(), point=v(), uv=v(), center=v();
  const period=2*Math.PI/.135, step=period/240;
  let gap=Infinity,packGap=Infinity,frame=0,packFrame=0,minWidth=1;
  const where=[];
  function check(q,hd) {
    const h=q.y-ground(q.x,q.z);
    uv.copy(q).applyMatrix4(pv);
    const edge=Math.max(Math.abs(uv.x),Math.abs(uv.y));
    if (hd) {
      packGap=Math.min(packGap,h);
      packFrame=Math.max(packFrame,edge);
    } else {
      if(h<gap){gap=h;where[0]=q.x;where[1]=q.y;where[2]=q.z;}
      frame=Math.max(frame,edge);
    }
  }
  try {
    // Several periods sample different phases of the independent fluke
    // and fin oscillators. Test the belly between the vertices too.
    const tri=whale.geometry.index.array, b=v(), c=v();
    for(let i=0;i<720;i++) {
      if(i)city.update(step,feet);
      city.group.updateMatrixWorld(true);
      let lo=Infinity,hi=-Infinity;
      for(let j=0;j<pose.count;j++){
        check(point.fromBufferAttribute(pose,j).applyMatrix4(whale.matrixWorld),false);
        lo=Math.min(lo,uv.x);hi=Math.max(hi,uv.x);
      }
      minWidth=Math.min(minWidth,(hi-lo)/2);
      for(let j=i%9*3;j<tri.length;j+=27) {
        point.fromBufferAttribute(pose,tri[j]).add(b.fromBufferAttribute(pose,tri[j+1]))
          .add(c.fromBufferAttribute(pose,tri[j+2])).multiplyScalar(1/3);
        check(point.applyMatrix4(whale.matrixWorld),false);
      }
      if (packed && i<240 && i%2===0) {
        packed.update(i*step);
        deck.copy(whale.matrixWorld).multiply(new T.Matrix4().makeTranslation(0,-packed.model.heightM*.5,0));
        for(const mesh of packed.skins){
          const transform=deck.clone().multiply(mesh.matrixWorld);
          for(let j=0;j<mesh.geometry.attributes.position.count;j++)
            check(mesh.getVertexPosition(j,point).applyMatrix4(transform),true);
        }
      }
    }
    assert.ok(gap>2 && frame<1 && minWidth>.14,'patrol '+JSON.stringify({gap,where,frame,minWidth}));
    if (packed) assert.ok(packGap>2 && packFrame<1,'packed '+JSON.stringify({packGap,packFrame}));
  } finally { packed?.dispose(); }

  // Run two copies on the identical clock. Approach the second in height,
  // hold a paused frame, then reappear in the upper layer and let it settle.
  const other=new FarRanges(ground,compact);
  let peakLift=0,maxStep=0,last=0;
  try {
    other.update(0,feet);
    const actor=other.group.getObjectByName('云鲸');
    const reference=new FarRanges(ground,compact);
    try {
      reference.update(0,feet);
      const control=reference.group.getObjectByName('云鲸');
      for(let i=0;i<720;i++){
        const dt=i===300 ? 0 : 1/60;
        const visitor=center.copy(control.position).add(site);
        if(i<150) visitor.x+=90;
        if(i>=300) visitor.y=780;
        reference.update(dt,feet);
        other.update(dt,visitor);
        const lift=actor.position.y-control.position.y;
        if(!dt)assert.equal(lift,last);
        maxStep=Math.max(maxStep,Math.abs(lift-last));
        peakLift=Math.max(peakLift,lift);
        if(i<150)assert.equal(lift,0);
        assert.ok(lift>=-1e-6 && lift<=13.01);
        last=lift;
      }
    } finally { reference.dispose(); }
  } finally { other.dispose(); }
  assert.ok(peakLift>12 && maxStep<.25 && Math.abs(last)<1e-4,'unsafe avoidance');
  return {gap,where,frame,minWidth,packGap,packFrame,peakLift,maxStep};
}
for (const compact of [false,true]) {
  const w=field(compact);
  try {
    const report=survey(w),snow=walkSnow(w),crystal=crystalView(w);
    console.log(JSON.stringify({compact,...report,snow,crystal,whale:await patrol(w,compact)},(_,n)=>typeof n==='number'?+n.toFixed(4):n));
  } finally { w.dispose(); }
}
