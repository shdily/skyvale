// node --single-threaded --experimental-transform-types scripts/qa/harbor-ranges.mjs [--compact] [--atlas=path.bin] [--timing] [--warm]
// --expect-landmarks=original|bevelled|graded also pins the intended source revision.
// Compare colour submissions against the original 3,072-triangle deck
// intervals and intact masonry shadow path. No browser or GL context.
import {bytesOfStage,inspectStone} from './harbor-stone.mjs';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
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
const load=name=>import(new URL('world/render/'+name+'.ts',src));

globalThis.window=new EventTarget();
globalThis.document={
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),
};
const {GrandWorldLandmarks,GeometryBatcher}=await load('GrandWorldLandmarks');
const {HarborRanges,prepareHarborViews}=await load('harborRanges');
const {GroundTravelController}=await load('GroundTravelController');
const {renderedGround}=await load('renderedGround');
const {MasonryDraws}=await load('painterly/masonry');
const {clipStaticRanges}=await load('clipStaticRanges');
const {WATER_LEVEL,continentAxes,sampleContinentHeight}=await load('macroTerrain');
const {passClip,setPassWindow,resetPassWindow}=await load('passClip');
const {bindTerrainHorizon,horizonFor,mirrorHorizonFor}=await load('terrainHorizon');
const {MirrorPass}=await load('mirrorHorizon');
const {ReflectionWindow}=await load('reflectionWindow');
const {BRIDGE_X,BRIDGE_Z,HALF_SPAN}=await load('rainBridge');
const compact=process.argv.includes('--compact');
const flags=process.argv.slice(2);
const atlas=flags.find(a=>a.startsWith('--atlas='))?.slice(8) ?? flags.find(a=>!a.startsWith('--'));
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(49,16/9,.1,1500);
const terrain=new THREE.Group(), paint=new THREE.MeshLambertMaterial();
paint.customProgramCacheKey=()=>'painted-continent';

// A low intervening ridge is enough to exercise the packer in a clean
// checkout. With --atlas use the same Float32 heights as the production grid.
const {xs,zs}=atlas?continentAxes(compact):{
  xs:Array.from({length:131},(_,i)=>i*10-600),
  zs:Array.from({length:101},(_,i)=>i*10-500),
};
const ground=new THREE.PlaneGeometry(1,1,xs.length-1,zs.length-1);
const points=ground.attributes.position;
let heights, cut;
if(atlas) {
  const {unpackTerrain}=await load('terrainPacket');
  const {GROVE_BYTES}=await load('terrainAtlas');
  const {cutDeckHeight}=await load('terrainRelief');
  const {WORLD_ISLANDS}=await import(new URL('world/graph/worldContent.ts',src));
  const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
    x,z,ceiling:sampleContinentHeight(x,z)+.32,
  }));
  cut=(x,z)=>cutDeckHeight(x,z,sampleContinentHeight(x,z),cuts);
  const packet=readFileSync(atlas);
  const data=unpackTerrain(packet.buffer.slice(packet.byteOffset,packet.byteOffset+packet.byteLength),GROVE_BYTES);
  const [full,small]=new Uint32Array(data,0,2);
  assert.equal(points.count,compact?small:full,'atlas grid changed');
  heights=new Float32Array(data,8+512*512*4+(compact?full*4:0),points.count);
}
let k=0;
for(const z of zs)for(const x of xs) {
  const h=heights ? (Number.isFinite(heights[k])?heights[k]:cut(x,z)) : x>243&&x<312 ? 20 : x< -75 ? -4 : 2;
  points.setXYZ(k++,x,h,z);
}
ground.setDrawRange(0,ground.index.count);
terrain.add(new THREE.Mesh(ground,paint));
scene.add(terrain);
bindTerrainHorizon(camera,terrain);
const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
  visibleGround:renderedGround(atlas?terrain:undefined)});
const stage=new GrandWorldLandmarks(false,compact);
scene.add(stage.group);
scene.updateMatrixWorld(true);
// Pin the combined stage before any range, mirror or shadow mutations.
const {signature}=await inspectStone(stage,compact?'compact':'runtime',load);
const [dawn,lake,tide]=stage.sectors.map(s=>s.group);
const deck=dawn.children.find(m=>m.name==='landmark-harborDeck');
const pitch=new THREE.OrthographicCamera(-1000,1000,1000,-1000,.1,1500);
pitch.position.set(0,500,0);pitch.up.set(0,0,-1);pitch.lookAt(0,0,0);pitch.updateMatrixWorld(true);
const oldDeck=new THREE.Mesh(new THREE.BufferGeometry(),deck.material);
oldDeck.geometry.setAttribute('position',deck.geometry.attributes.position);
oldDeck.geometry.setIndex(deck.geometry.index);
if(deck.geometry.index.count>240000) {
  const g=oldDeck.geometry, p=new THREE.Vector3(), blocks=[];
  g.setDrawRange(0,g.index.count);
  g.boundingBox=new THREE.Box3();
  for(let i=0;i<g.index.count;i+=3072*3) {
    const box=new THREE.Box3(), end=Math.min(i+3072*3,g.index.count);
    for(let j=i;j<end;j++)box.expandByPoint(p.fromBufferAttribute(g.attributes.position,g.index.array[j]));
    box.expandByScalar(.05);
    g.boundingBox.union(box);
    blocks.push({start:i,end,box});
  }
  clipStaticRanges(oldDeck,blocks);
}

let bytes, ranges=[];
const ext={multiDrawElementsWEBGL(mode,counts,at,type,offsets,first,n) {
  assert.equal(type,bytes);
  for(let i=0;i<n;i++)ranges.push([offsets[first+i]/bytes,counts[at+i]]);
}};
const multi={has:()=>true,get:()=>ext}, basic={has:()=>false,get:()=>null};
const renderer={
  extensions:multi, xr:{isPresenting:false}, shadowMap:{autoUpdate:false,needsUpdate:false,type:THREE.PCFShadowMap},
  getContext:()=>({TRIANGLES:4,UNSIGNED_SHORT:2,UNSIGNED_INT:4}),info:{render:{calls:0,triangles:0}},
  renderBufferDirect(c,s,g) { ranges.push([g.drawRange.start,g.drawRange.count]); },
};
function draw(m,c,times) {
  const g=m.geometry, args=[renderer,scene,c,g,m.material,null];
  const {start,count}=g.drawRange;
  ranges.length=0;
  bytes=g.index.array.BYTES_PER_ELEMENT;
  const t=times && performance.now();
  m.onBeforeRender(...args);
  if(times)times.push(performance.now()-t);
  if(g.drawRange.count)ranges.push([g.drawRange.start,Math.min(g.index.count,g.drawRange.count)]);
  m.onAfterRender(...args);
  assert.equal(g.drawRange.start,start);
  assert.equal(g.drawRange.count,count);
  if(renderer.extensions===basic)assert(ranges.length<=3);
  return ranges.reduce((total,r)=>total+r[1]/3,0);
}
function mirrorCamera(camera) {
 const n=new THREE.Vector3(0,1,0), c=camera.clone();c.position.y=2*WATER_LEVEL-camera.position.y;
 const d=camera.getWorldDirection(new THREE.Vector3()).reflect(n);
 c.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(n);
 c.lookAt(c.position.clone().add(d));c.updateMatrixWorld(true);
 const plane=new THREE.Plane(n,-WATER_LEVEL).applyMatrix4(c.matrixWorldInverse);
 const v=new THREE.Vector4(...plane.normal.toArray(),plane.constant),p=c.projectionMatrix.elements;
 const q=new THREE.Vector4((Math.sign(v.x)+p[8])/p[0],(Math.sign(v.y)+p[9])/p[5],-1,(1+p[10])/p[14]);
 v.multiplyScalar(2/v.dot(q));p[2]=v.x;p[6]=v.y;p[10]=v.z+1-.0006;p[14]=v.w;
 return c;
}
const ref=new MirrorPass(), view=new THREE.Frustum(),world=new THREE.Matrix4();

// Independently classify every omitted triangle from the original rounded
// coordinates. A whole box may choose a different dominant terrain axis
// from one of its triangles, so retain each successful ridge witness too.
const triBox=new THREE.Box3(), a=new THREE.Vector3(),b=new THREE.Vector3(),d=new THREE.Vector3();
const eye=new THREE.Vector3(), towards=new THREE.Vector3(), hidden=[];
let checked=0;
function invisible(box,horizon) {
  return !view.intersectsBox(box) || (horizon?.hidesTransient ? horizon.hidesTransient(box) : horizon?.hides(box)) ||
    hidden.some(b=>b.containsBox(box));
}
function checkTriangles(m,c,horizon) {
  const g=m.geometry, p=g.attributes.position, ids=g.index.array;
  eye.setFromMatrixPosition(c.matrixWorld);
  let cursor=0;
  for(let run=0;run<=ranges.length;run++) {
    const [start,count]=ranges[run]??[ids.length,0];
    assert(start>=cursor && start+count<=ids.length && !(start%3) && !(count%3));
    for(let i=cursor;i<start;i+=3) {
      checked++;
      a.fromBufferAttribute(p,ids[i]);
      b.fromBufferAttribute(p,ids[i+1]);
      d.fromBufferAttribute(p,ids[i+2]);
      triBox.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(d);
      if(renderer.extensions===multi && m.material.side===THREE.FrontSide &&
          (m===deck || m.name==='landmark-harborCurb') &&
          b.sub(a).cross(d.sub(a)).dot(towards.subVectors(eye,a))<0)continue;
      assert(invisible(triBox,horizon),m.name+' omitted a potentially visible triangle at '+i/3);
    }
    cursor=start+count;
  }
}

let packed=false, transfers=0;
const uploads=new WeakMap();
function masonry(group,c,horizon,pending) {
  const source=group.children.find(m=>m.isInstancedMesh&&m.material.customProgramCacheKey()==='painted-building-piece');
  const at=group.children.indexOf(source), draws=new MasonryDraws();
  renderer.shadowMap.needsUpdate=pending;
  draws.collect(source);
  draws.show(renderer,scene,c);
  const object=group.children[at], pages=object.isInstancedMesh?[object]:object.children;
  const seen=new Uint8Array(source.count);
  let count=0, calls=0, previous=-1, casters=0;
  try {
    for(const p of pages) {
      if(!p.visible)continue;
      assert.equal(p.material,source.material);
      const look=p.geometry.attributes.aLook;
      if(pending) {
        assert.equal(p.castShadow,source.castShadow);
        p.onBeforeShadow(renderer,p,c,pitch);
        casters+=p.count;
        p.onAfterShadow(renderer,p,c,pitch);
      }
      p.onBeforeRender(renderer,scene,c);
      if(p.count)calls++;
      count+=p.count;
      for(let i=0;i<p.count;i++) {
        const n=look.itemSize===1?i:look.getY(i)+i;
        assert(n>previous && n<source.count);
        previous=n;
        seen[n]=1;
        assert.equal(look.getX(i),source.geometry.attributes.aLook.getX(n));
        for(const key of ['instanceMatrix','instanceColor']) {
          const dim=p[key].itemSize;
          for(let j=0;j<dim;j++)assert.equal(p[key].array[i*dim+j],source[key].array[n*dim+j]);
        }
      }
      p.onAfterRender(renderer,scene,c);
    }
    if(pending)assert.equal(casters,source.count,'pending shadow lost a caster');
    if(object.isInstancedMesh && object!==source) {
      packed=true;
      assert(!pending && count<source.count);
      for(const attr of [object.instanceMatrix,object.instanceColor,object.geometry.attributes.aLook]) {
        if(!uploads.has(attr)||attr.updateRanges.length)transfers++;
        const copy=uploads.get(attr)??attr.array.slice();
        for(const {start,count:n} of attr.updateRanges)copy.set(attr.array.subarray(start,start+n),start);
        const end=count*attr.itemSize;
        assert.deepEqual(copy.subarray(0,end),attr.array.subarray(0,end),'stale packed data');
        attr.clearUpdateRanges();
        uploads.set(attr,copy);
      }
    }
    const local=new THREE.Box3(new THREE.Vector3().setScalar(-.5),new THREE.Vector3().setScalar(.5));
    const matrix=new THREE.Matrix4();
    for(let i=0;i<seen.length;i++)if(!seen[i]) {
      source.getMatrixAt(i,matrix);
      assert(invisible(triBox.copy(local).applyMatrix4(matrix),horizon),'lost visible instance '+i);
    }
  } finally {
    draws.restore();
    renderer.shadowMap.needsUpdate=false;
  }
  assert.equal(group.children[at],source);
  return [count*12,calls];
}

const full=new THREE.Frustum();
function test(label,group,c,reflection=false) {
  const vp=passClip(world,c);
  view.setFromProjectionMatrix(vp);
  full.setFromProjectionMatrix(world.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse));
  const horizon=reflection?mirrorHorizonFor(scene,camera,c,view):horizonFor(c,deck);
  if(reflection)ref.begin(renderer,scene,c,horizon);
  const original=horizon?.hides;
  hidden.length=0;
  if(horizon)horizon.hides=function(box) {
    const result=original.call(this,box);
    if(result && box!==triBox)hidden.push(box);
    return result;
  };
  try {
    const was=masonry(group,c,horizon,true), now=masonry(group,c,horizon,false);
    let before=0,after=0,oldCalls=0,newCalls=0;
    const calls=()=>Math.max(1,renderer.extensions===multi?Math.min(2,ranges.length):ranges.length);
    for(const mesh of group.children) {
      if(!mesh.isMesh||mesh.isInstancedMesh||mesh.onBeforeRender===THREE.Object3D.prototype.onBeforeRender||
        !full.intersectsObject(mesh))continue;
      before+=mesh===deck?draw(oldDeck,c):mesh.geometry.index.count/3;
      oldCalls+=mesh===deck?calls():1;
      after+=draw(mesh,c);
      newCalls+=calls();
      checkTriangles(mesh,c,horizon);
    }
    console.log(label,'static (triangles, calls)',[before,oldCalls],'->',[after,newCalls],'masonry',was,'->',now);
    return {before,after,was,now};
  } finally {
    if(horizon)delete horizon.hides;
    if(reflection)ref.end();
  }
}

function place(x,z,yaw,tilt,zoom) {
  actor.restoreGroundPosition(x,z,yaw);
  actor.frameHallEntrance(tilt,zoom,true);
  camera.updateMatrixWorld(true);
}
// Interrupt an in-progress preparation, then dispose and rebuild the same
// small run. Advancing a suspended iterator must not resurrect its mesh.
function checkLifecycle() {
  const root=new THREE.Group(), shape=new THREE.BoxGeometry(.5,.35,2,5,5,16);
  const material=new THREE.MeshLambertMaterial();
  shape.setAttribute('harborBoard',new THREE.BufferAttribute(new Uint32Array(shape.attributes.position.count),1));
  scene.add(root);
  const make=()=>{
    const batch=new GeometryBatcher(new HarborRanges());
    for(let i=0;i<16;i++)batch.add('harborDeck',shape,-84-i,.4,-16);
    batch.flush(root,{harborDeck:material});
    return root.children[0];
  };
  const first=make(), c=camera.clone();
  bindTerrainHorizon(c,terrain);
  const interrupted=prepareHarborViews(root,c,WATER_LEVEL);
  for(let i=0;i<4;i++)assert(!interrupted.next().done);
  interrupted.return();
  assert(interrupted.next().done);
  const cancelled=prepareHarborViews(root,c,WATER_LEVEL);
  for(let i=0;i<4;i++)assert(!cancelled.next().done);
  first.geometry.dispose();
  assert(cancelled.next().done);
  root.clear();
  const rebuilt=make();
  const moving=prepareHarborViews(root,c,WATER_LEVEL);
  for(let i=0;i<4;i++)assert(!moving.next().done);
  c.position.x+=3;
  c.rotateY(.1);
  c.updateMatrixWorld(true);
  while(!moving.next().done) { /* changed camera during preparation */ }
  const fresh=c.clone();
  bindTerrainHorizon(fresh,terrain);
  draw(rebuilt,c);
  const moved=ranges.slice();
  draw(rebuilt,fresh);
  assert.deepEqual(moved,ranges,'stale candidate after moving during preparation');
  rebuilt.geometry.dispose();
  shape.dispose();
  material.dispose();
  root.removeFromParent();
}

function prepareOpening() {
  const aborted=stage.prepareHarbor(camera);
  const first=aborted.next();
  if(!first.done) {
    aborted.return();
    assert(aborted.next().done);
  }
  const it=stage.prepareHarbor(camera), costs=[];
  while(true) {
    const t=performance.now();
    const step=it.next();
    costs.push(performance.now()-t);
    if(step.done)break;
    assert.equal(step.value,undefined);
  }
  if(!compact)assert(costs.length>16);
  assert(stage.prepareHarbor(camera).next().done);
  assert.equal(bytesOfStage(stage),signature);
  costs.sort((a,b)=>a-b);
  console.log('opening preparation steps/total/p95/max ms',costs.length,
    costs.reduce((sum,c)=>sum+c,0).toFixed(3),costs[Math.floor(costs.length*.95)].toFixed(3),costs.at(-1).toFixed(3));
}

// Mirror first, as in the real frame. Keep the CPU callback time separate
// from both the mock emitter and the independent geometric proof below.
function profileOpening(primary,water,report) {
  const result=[];
  for(const c of [water,primary]) {
    view.setFromProjectionMatrix(passClip(world,c));
    const mirror=c!==primary;
    const sight=mirror?mirrorHorizonFor(scene,primary,c,view):horizonFor(primary,deck);
    if(mirror)ref.begin(renderer,scene,c,sight);
    const times=[];
    try {
      for(const mesh of dawn.children) {
        if(!mesh.isMesh||mesh.isInstancedMesh||mesh.onBeforeRender===THREE.Object3D.prototype.onBeforeRender)continue;
        draw(mesh,c,times);
        result.push([mesh.name,ranges.slice()]);
      }
    } finally {
      if(mirror)ref.end();
    }
    if(report)console.log(mirror?'mirror':'primary','first before hooks/ms',
      times.length,times.reduce((a,b)=>a+b,0).toFixed(3),times.map(t=>+t.toFixed(3)));
  }
  return result;
}

place(-65,-18,1.51,-.15,9.7);
const virtual=mirrorCamera(camera);
if(flags.includes('--warm'))prepareOpening();
if(flags.includes('--warm') || flags.includes('--timing')) {
  const prepared=profileOpening(camera,virtual,true);
  const isolated=camera.clone();
  bindTerrainHorizon(isolated,terrain);
  assert.deepEqual(prepared,profileOpening(isolated,mirrorCamera(isolated),false),
    'prepared intervals differ from a fresh pair of cameras');
  assert.deepEqual(prepared,profileOpening(camera,virtual,false),'reused intervals changed');
}
if(flags.includes('--warm'))checkLifecycle();
const boot=test('opening',dawn,camera);
if(!compact)assert(boot.before>boot.after+25000);
const wide=test('opening reflection',dawn,virtual,true);
assert.deepEqual(wide.now,wide.was,'a full harbor view must keep the intact tower');
setPassWindow(virtual,new THREE.Vector4(110,30,420,230),896,504);
const narrow=test('cropped reflection',dawn,virtual,true);
assert(narrow.now[0]>0 && narrow.now[0]<narrow.was[0]/4 && narrow.now[1]===1,
  'the cropped harbor should retain a single ordered subset');
resetPassWindow(virtual);
assert.deepEqual(test('restored reflection',dawn,virtual,true).now,wide.now,'stale harbor crop');
renderer.extensions=basic;
test('no multi-draw',dawn,camera);
renderer.extensions=multi;
const raw=deck.geometry.index.count/3;
assert.equal(draw(deck,pitch),raw);
scene.overrideMaterial=paint;
assert.equal(draw(deck,camera),raw);
scene.overrideMaterial=null;
deck.material.side=THREE.DoubleSide;
assert.equal(draw(deck,camera),raw);
deck.material.side=THREE.FrontSide;
const restored=draw(deck,camera);
assert.equal(draw(deck,camera),restored);
camera.position.x+=.38;
camera.updateMatrixWorld(true);
test('inside eye guard',dawn,camera);
deck.onBeforeRender(renderer,scene,camera,deck.geometry,deck.material,null);
deck.onBeforeShadow(renderer,deck,camera,pitch);
assert.equal(Math.min(deck.geometry.index.count,deck.geometry.drawRange.count)/3,raw,'interrupted colour pass');
camera.position.set(-53,55,194);
camera.lookAt(-53,20,2);
camera.updateMatrixWorld(true);
test('flight',dawn,camera);
place(164,78,-Math.PI/2,.11,10);
const bridge=test('rain bridge',tide,camera);
assert(bridge.now[0]<bridge.was[0]);
const rain=mirrorCamera(camera);
test('bridge reflection',tide,rain,true);
// Include the entire 3 m creek grid, even the dry margins. This produces
// a conservative scissor independent of any rendered colour or depth texture.
const window=new ReflectionWindow(), cells=[];
for(let x=BRIDGE_X-HALF_SPAN-6;x<BRIDGE_X+HALF_SPAN+6;x+=3) {
  for(let z=BRIDGE_Z-27;z<BRIDGE_Z+27;z+=3)cells.push({left:x,right:x+3,front:z,back:z+3});
}
window.begin(camera,WATER_LEVEL);
assert(window.includeCreek(cells,1));
const target={width:compact?384:896,height:compact?216:504,scissor:new THREE.Vector4()};
window.write(target);
setPassWindow(rain,target.scissor,target.width,target.height);
const creek=test('creek window',tide,rain,true);
assert(creek.after<creek.before && creek.now[0]<=creek.was[0]);
resetPassWindow(rain);
place(161,78,-Math.PI/2,.11,10);
test('moving bridge',tide,camera);
// Adjacent raster heights round the wet creek's top edge differently. At
// this aspect the 32-stone bounds alone used to jump to the entire fort.
// Repeat each crop through a shadow refresh, and switch back on the same
// mirror camera to exercise the previous upload and the short final leaves.
const priorAspect=camera.aspect;
camera.aspect=932/430;
camera.updateProjectionMatrix();
place(154.5,78,-Math.PI/2,.11,10);
const phone=mirrorCamera(camera);
window.begin(camera,WATER_LEVEL);
assert(window.includeCreek(cells,1));
const counts=new Map();
for(const height of [177,178,178,177]) {
  const buffer={width:384,height,scissor:new THREE.Vector4()};
  window.write(buffer);
  setPassWindow(phone,buffer.scissor,buffer.width,height);
  const before=transfers, prior=counts.get(height);
  const shot=test('phone creek '+height,tide,phone,true);
  assert(shot.now[0]>0 && shot.now[0]<=shot.was[0]*.75 && shot.now[1]===1,
    'creek crop fell back to the whole fort at height '+height);
  if(prior)assert.deepEqual(shot.now,prior,'stale creek crop');
  if(height===178 && prior)assert.equal(transfers,before,'unchanged creek re-uploaded data');
  counts.set(height,shot.now);
}
assert.notDeepEqual(counts.get(177),counts.get(178),'creek did not cross a course boundary');
const priorTransfers=transfers;
const unaffected=test('lake outside refinement',lake,phone,true);
assert(unaffected.was[0]>0);
assert.deepEqual(unaffected.now,unaffected.was,'unrelated landmark changed its page selection');
assert.equal(transfers,priorTransfers,'unrelated landmark gained a colour proxy');
resetPassWindow(phone);
camera.aspect=priorAspect;
camera.updateProjectionMatrix();
assert(packed,'ridge did not exercise the ordered packer');
assert.equal(bytesOfStage(stage),signature,'authored buffers or draw state changed');
console.log(compact?'compact':'full',atlas?'terrain atlas':'ridge fixture','omitted triangles checked',checked,signature);
if(process.argv.includes('--timing')) {
  for(const group of [dawn,tide]) {
    const costs=[], prior=[], draws=new MasonryDraws();
    const list=group.children.filter(o=>o.isMesh&&!o.isInstancedMesh&&o.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender);
    const source=group.children.find(o=>o.isInstancedMesh&&o.material.customProgramCacheKey()==='painted-building-piece');
    draws.collect(source);
    for(let i=0;i<64;i++) {
      if(group===dawn)place(-65+i*.03,-18,1.51,-.15,9.7);
      else place(161+i*.05,78,-Math.PI/2,.11,10);
      renderer.shadowMap.needsUpdate=true;
      const previous=performance.now();
      draws.show(renderer,scene,camera);
      if(group===dawn)draw(oldDeck,camera);
      draws.restore();
      if(i>=24)prior.push(performance.now()-previous);
      renderer.shadowMap.needsUpdate=false;
      const start=performance.now();
      draws.show(renderer,scene,camera);
      for(const mesh of list)draw(mesh,camera);
      draws.restore();
      if(i>=24)costs.push(performance.now()-start);
    }
    for(const times of [prior,costs])times.sort((a,b)=>a-b);
    console.log(group.name,'warm moving CPU ms, median/p95',prior[20].toFixed(3),prior[37].toFixed(3),
      '->',costs[20].toFixed(3),costs[37].toFixed(3));
  }
}
actor.dispose();
oldDeck.geometry.dispose();
ground.dispose();
paint.dispose();
stage.dispose();
assert(stage.prepareHarbor(camera).next().done,'disposed harbor was prepared');
