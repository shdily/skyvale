// From web/ run node --single-threaded --no-warnings scripts/qa/static-batches-mirror.mjs
// Real Reflector, MirrorPass and BatchedMesh callbacks. No GL renderer or canvas.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import * as T from 'three';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))) {
      const url=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(url.pathname))return {url:url.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(!url.startsWith(src.href))return next(url,ctx);
    const file=new URL(url);
    if(url.endsWith('.json'))return {format:'module',shortCircuit:true,source:'export default '+readFileSync(file,'utf8')};
    if(!url.endsWith('.ts'))return next(url,ctx);
    return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(readFileSync(file,'utf8'),{mode:'transform'})};
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));
const {batchDistrict,batchStones,disposeDistrictBatches,staticShadowParts}=await load('staticBatches');
const {terrainPlane}=await load('terrainPlane');
const {bindTerrainHorizon,mirrorHorizonFor}=await load('terrainHorizon');
const {MirrorPass}=await load('mirrorHorizon');
const {passClip}=await load('passClip');

const material=key=>{
  const m=new T.MeshLambertMaterial();
  m.customProgramCacheKey=()=>key;
  return m;
};
const renderer={
  coordinateSystem:T.WebGLCoordinateSystem,xr:{enabled:false,isPresenting:false},capabilities:{},
  shadowMap:{autoUpdate:false,needsUpdate:false},state:{buffers:{depth:{setMask(){}}}},
  getRenderTarget:()=>null,setRenderTarget(){},render(){},
};
const tests={rays:0,submissions:0,passes:0};
const all=[0,1,2],open=[1,2];
for(const alongX of [false,true])for(const sign of [-1,1]) {
  const point=(d,y,lateral=0)=>alongX?new T.Vector3(sign*d,y,lateral):new T.Vector3(lateral,y,sign*d);
  const world=new T.Scene(),land=new T.Group(),town=new T.Group();
  const axis=Array.from({length:65},(_,i)=>2*i-64);
  const grid=terrainPlane(128,128,axis,axis,undefined,(x,z)=>{
    const d=sign*(alongX?x:z),side=alongX?z:x;
    return d>=-8&&d<=-4&&Math.abs(side)<=6?7.5:-5;
  });
  grid.setDrawRange(0,grid.index.count);
  const ground=new T.Mesh(grid,material('painted-continent'));
  land.add(ground);
  const water=new Reflector(new T.PlaneGeometry(1,1),{clipBias:.0006});
  water.rotation.x=-Math.PI/2;
  const primary=new T.PerspectiveCamera(82,2,.5,250);
  const light=new T.OrthographicCamera(-90,90,90,-90,.1,180);
  light.position.set(0,80,0);light.up.set(0,0,-1);light.lookAt(0,0,0);light.updateMatrixWorld();
  // Both batches represent the same world locations. The second exploits
  // a translated parent, so a shared temporary world box cannot be cached.
  const sites=[point(28,13),point(28,31),point(28,13,30)];
  const cube=p=>new T.BoxGeometry(2,2,2).translate(...p.toArray());
  const stones=sites.map(cube),rocks=batchStones(stones,material('mossed-river-stone'));
  rocks.name='field-boulders';
  const paint=material(sign>0?'market-pigments':'windward-cloister-v2');
  town.position.copy(point(23,4,2));
  const sources=sites.map(p=>new T.Mesh(cube(p.clone().sub(town.position)),paint));
  town.add(...sources);
  for(const _ of batchDistrict(town)) { /* complete the page */ }
  const district=town.children[0];
  assert(district.isBatchedMesh);
  const batches=[rocks,district];
  for(const batch of batches)batch.castShadow=true;
  world.add(water,land,rocks,town);
  world.updateMatrixWorld(true);
  bindTerrainHorizon(primary,land);
  const frustum=c=>new T.Frustum().setFromProjectionMatrix(passClip(new T.Matrix4(),c));
  const prepare=c=>mirrorHorizonFor(world,primary,c,frustum(c));
  function reflect(side=0,level=0) {
    // Raise both the eye and its aim by twice the water level. This leaves
    // the virtual eye fixed while the oblique near plane moves independently.
    water.position.y=level;
    water.updateMatrixWorld(true);
    primary.position.copy(point(-34,4+2*level,side));
    primary.lookAt(point(28,-13+2*level));
    primary.updateMatrixWorld();
    let reflected;
    renderer.render=(scene,c)=>{assert.equal(scene,world);reflected=c;};
    water.onBeforeRender(renderer,world,primary);
    assert(reflected);
    return reflected;
  }
  const camera=reflect();
  const pass=new MirrorPass();
  const proof=prepare(camera);
  assert(proof,'failed to construct an oblique water proof');
  const volume=frustum(camera),near=volume.planes[5],caster=new T.Raycaster();
  function blocked(target) {
    const dir=target.clone().sub(camera.position);
    caster.far=dir.length()-.001;
    dir.normalize();
    caster.near=-near.distanceToPoint(camera.position)/near.normal.dot(dir);
    assert(caster.near>0&&caster.near<caster.far);
    caster.set(camera.position,dir);
    tests.rays++;
    return caster.intersectObject(ground,false).length>0;
  }
  // A ray starts at the actual oblique clip plane, not at the virtual eye
  // below the water. Check all eight corners of every motion-padded box
  // against the original terrain triangles.
  for(const batch of batches) {
    for(const [id,part] of [...staticShadowParts(batch)].entries()) {
      const box=part.box.clone().applyMatrix4(batch.matrixWorld);
      assert(volume.intersectsBox(box));
      for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]) {
        assert.equal(blocked(new T.Vector3(x,y,z)),id===0,'ridge fixture ray '+id);
      }
      assert.equal(proof.hidesTransient(box),id===0,'invalid ridge fixture '+id);
    }
  }
  // The ridge hides the centre but leaves the top-right corner unobstructed.
  // Testing just a centre ray here would incorrectly remove visible paint.
  const edge=15;
  assert(blocked(point(28,13,edge)));
  assert(!blocked(point(27,14,edge+1)));
  function check(batch,expected,label,cam=camera,r=renderer,shadow=false) {
    world.updateMatrixWorld(true);
    const g=batch.geometry;
    if(shadow)batch.onBeforeShadow(r,batch,camera,light,g,batch.material,null);
    else batch.onBeforeRender(r,world,cam,g,world.overrideMaterial??batch.material,null);
    const ids=[];
    for(let i=0;i<batch._multiDrawCount;i++) {
      assert.equal(batch._multiDrawCounts[i],36);
      ids.push(batch._multiDrawStarts[i]/(36*g.index.array.BYTES_PER_ELEMENT));
    }
    assert.deepEqual(ids.sort((a,b)=>a-b),expected,(batch===rocks?'stone ':'town ')+label);
    tests.submissions++;
  }
  function both(expected,label,cam,r,shadow) {
    for(const batch of batches)check(batch,expected,label,cam,r,shadow);
  }
  function during(horizon,fn) {
    pass.begin(renderer,world,camera,horizon);
    try {fn();tests.passes++;}
    finally {pass.end();}
  }
  both(all,'unbound reflection');
  both(all,'ordinary view',primary);
  during(proof,()=>{
    both(open,'active reflection');
    both(open,'same eye repeated');
    both(all,'ordinary camera during reflection',primary);
    both(all,'other camera',camera.clone());
    both(all,'other renderer',camera,{...renderer});
    both(all,'shadow camera',camera,renderer,true);
    world.overrideMaterial=paint;
    both(all,'override material');
    world.overrideMaterial=null;
    for(const batch of batches) {
      for(const [field,bypass] of [['depthTest',false],['depthFunc',T.AlwaysDepth],['polygonOffset',true]]) {
        const old=batch.material[field];
        batch.material[field]=bypass;
        check(batch,all,'depth override '+field);
        batch.material[field]=old;
      }
      check(batch,open,'depth test restored');
      batch.position.y=-7;
      check(batch,open,'ordinary ridge test still active',primary);
      check(batch,all,'shadow receiver after ordinary pass',camera,renderer,true);
      batch.position.copy(point(0,0,edge));
      check(batch,all,'partially revealed corner');
      batch.position.copy(point(0,0,24));
      check(batch,all,'moved off ridge');
      batch.position.set(0,0,0);
      check(batch,open,'restored translation');
      batch.rotation.y=.01;
      check(batch,all,'rotated parent');
      batch.rotation.y=0;
      batch.scale.x=1.01;
      check(batch,all,'non-translation');
      batch.scale.x=1;
      check(batch,open,'restored scale');
    }
    sources[1].visible=false;
    check(district,[2],'hidden detail');
    sources[1].visible=true;
    check(district,open,'visible detail');
  });
  both(all,'reflection ended');
  ground.material.depthWrite=false;
  assert.equal(prepare(camera),undefined);
  during(undefined,()=>both(all,'unproven terrain'));
  ground.material.depthWrite=true;
  during(prepare(camera),()=>{
    both(open,'restored terrain');
    assert.equal(reflect(30),camera);
    assert(prepare(camera));
    both(all,'expired mirror proof');
  });
  during(prepare(camera),()=>both(all,'camera moved past the ridge'));
  reflect();
  during(prepare(camera),()=>both(open,'restored eye'));
  const eye=camera.position.clone();
  reflect(0,8);
  assert(eye.distanceTo(camera.position)<1e-6);
  const raised=prepare(camera);
  assert(raised);
  const clip=frustum(camera).planes[5];
  assert(clip.distanceToPoint(point(-6,7.5))<0 && clip.distanceToPoint(sites[0])>0);
  during(raised,()=>both(all,'ridge completely clipped by raised water'));
  reflect();
  during(prepare(camera),()=>both(open,'restored water plane'));
  disposeDistrictBatches(town);
  for(const source of sources)source.geometry.dispose();
  rocks.dispose();rocks.material.dispose();paint.dispose();
  for(const stone of stones)stone.dispose();
  ground.geometry.dispose();ground.material.dispose();
  water.geometry.dispose();water.dispose();
}
console.log('static mirror batches',tests);
