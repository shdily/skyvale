// CPU-only simulation of the production HTML injection and r170 upload queue.
// Run from web with node --single-threaded scripts/qa/preload-upload.mjs.
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync,existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';

const root=new URL('../../',import.meta.url);
const text=url=>readFileSync(new URL(url,root),'utf8');
registerHooks({
  resolve(id,context,next) {
    if (id.startsWith('.') && context.parentURL?.startsWith(root.href)) {
      const path = new URL(id,context.parentURL);
      if (existsSync(fileURLToPath(path)+'.ts')) return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,context);
  },
  load(url,ctx,next) {
    if (url.startsWith(root.href) && url.endsWith('.ts')) {
      return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(text(url),{mode:'transform'})};
    }
    return next(url,ctx);
  }
});
const {terrainBake}=await import('../terrainBake.ts');
const {streamFor,STREAM_BUDGET_MS}=await import('../../src/scene3d/manager/FrameStream.ts');
const {VertexWarmup,prepareBounds,outdoorUploads}=await import('../../src/world/render/painterly/vertexWarmup.ts');
const {compilePages}=await import('../../src/world/render/painterly/warmupMeshes.ts');

const boot=text('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const hook=terrainBake().transformIndexHtml.handler;
const hashFile='assets/continent-height-G9_DF8-n.bin';
const [tag]=hook('',{path:'/index.html',bundle:{[hashFile]:{}}});
assert.equal(tag.injectTo,'head');
assert.equal(hook('',{path:'/index.html',bundle:{}}),undefined);
assert.equal(hook('',{path:'/chapter.html',bundle:{[hashFile]:{}}}),undefined);
// The game surface is present in HTML even before the first script.
// Hydrate the simulated DOM from the actual document, including legacy URLs.
const html=text('index.html').match(/<html\b[^>]*>/i)?.[0] ?? '';
const surface=html.match(/\bdata-surface="([^"]+)"/)?.[1];
assert.equal(surface,'game');
let checks=0;
for(const hash of ['','#/','#/start','#/start?intro=1','#/study','#/world',
  '#/world?weather=rain','#/worldx','#/lab?tab=moons','#/pipeline','#/chapter/1']) {
 for(const mode of [undefined,'adventure','study']) {
  const links=[];
  const env={location:{hash},matchMedia:()=>({matches:false}),
    sessionStorage:{getItem(){},setItem(){}},
    localStorage:{getItem:()=>JSON.stringify({state:{gameMode:mode}})},
    document:{createElement:()=>({}),head:{appendChild:item=>links.push(item)},
      documentElement:{dataset:{surface},style:{setProperty(){}}},querySelector:()=>({content:''})}};
  env.window=env;
  runInNewContext(boot,env);
  runInNewContext(tag.children,env);
  assert.equal(env.document.documentElement.dataset.surface,'game');
  const fetch=links.filter(item=>item.as==='fetch');
  assert.equal(fetch.length,1);
  assert.equal(fetch[0].href,'./'+hashFile);
  assert.equal(fetch[0].crossOrigin,'anonymous');
  assert.equal(fetch[0].rel,'preload');
  assert.equal(links.filter(item=>item.as==='image').length,1);
  checks++;
 }
}
console.log('HTML surface routing',checks,'passed');

// Pin assumptions about Three's zero-instance path. Rendering the standalone
// proxy prepares both attribute types but submits no visible geometry.
assert.equal(THREE.REVISION,'170');
const rendererSource=text('node_modules/three/src/renderers/WebGLRenderer.js');
assert.match(rendererSource,/bindingStates\.setup\( object, material, program, geometry, index \);[\s\S]*renderer\.renderInstances\( drawStart, drawCount, object.count \)/);
for(const file of ['WebGLBufferRenderer','WebGLIndexedBufferRenderer']) {
  assert.match(text('node_modules/three/src/renderers/webgl/'+file+'.js'),/if \( primcount === 0 \) return;/);
}
// Run the installed r170 compile() against its real scene-state cache and
// program-key implementation. No canvas, GL context, or hidden draw needed.
{
  const {WebGLPrograms}=await import('three/src/renderers/webgl/WebGLPrograms.js');
  const {WebGLRenderStates}=await import('three/src/renderers/webgl/WebGLRenderStates.js');
  const {createPainterlyOutput}=await import('../../src/world/render/painterly/tone.ts');
  const {createCrownDepthMaterial}=await import('../../src/world/render/painterly/crowns.ts');
  const compile=rendererSource.slice(rendererSource.indexOf('this.compile = function'),rendererSource.indexOf('// compileAsync'));
  assert.match(compile,/renderStates\.get\( targetScene \)/);
  assert.match(rendererSource,/shadowMap\.render\( shadowsArray, scene, camera \);[\s\S]*?currentRenderState\.setupLights\(\);/);
  const shadowSource=text('node_modules/three/src/renderers/webgl/WebGLShadowMap.js');
  const depthSource=shadowSource.slice(shadowSource.indexOf('function getDepthMaterial('),shadowSource.indexOf('function renderObject('));
  assert.match(shadowSource,/renderer\.renderBufferDirect\( shadowCamera, null,/);
  const extensions={has:()=>true}, maps=new Map(), states=WebGLRenderStates(extensions);
  const camera=new THREE.PerspectiveCamera(), mirror=new THREE.PerspectiveCamera();
  camera.layers.enable(1);
  const hdr=new THREE.WebGLRenderTarget(4,4), blank=new THREE.Scene();
  const simulation={
    extensions,state:{buffers:{depth:{getReversed:()=>false}}},
    shadowMap:{enabled:true,type:THREE.PCFShadowMap},outputColorSpace:THREE.SRGBColorSpace,
    getDrawingBufferSize:size=>size.set(1920,1080),getContext:()=>({getInternalformatParameter:()=>[4]}),
    target:hdr,getRenderTarget(){return this.target;},setRenderTarget(next){this.target=next;},
  };
  const programs=WebGLPrograms(simulation,maps,maps,extensions,
    {precision:'highp',vertexTextures:true,logarithmicDepthBuffer:false},{},{numPlanes:0,numIntersection:0});
  const warmed=new Set(), flightKeys=new Set();
  const retained=[];
  const earlyKeys=new Set();
  function key(state,room,mesh,paint) {
    const params=programs.getParameters(paint,state.lights.state,state.shadowsArray,room,mesh);
    return programs.getProgramCacheKey(params);
  }
  const scope={renderStates:states,renderStateStack:[],currentRenderState:null,
    prepareMaterial(paint,room,mesh){
      const cacheKey=key(scope.currentRenderState.state,room,mesh,paint);
      if(paint.isMeshDepthMaterial){
        warmed.add(cacheKey);
        if (paint.depthPacking===THREE.BasicDepthPacking) {
          assert.equal(paint.blending,THREE.NoBlending);
          assert.equal(paint.colorWrite,false);
          assert.equal(paint.polygonOffset,true);
          earlyKeys.add(cacheKey);
        }
      }
      if (paint.isMeshBasicMaterial && paint.vertexColors) flightKeys.add(cacheKey);
      if (mesh.geometry.morphAttributes.position) retained.push([paint,cacheKey]);
    }};
  runInNewContext(compile,scope);
  simulation.compile=scope.compile;
  const getDepthMaterial=runInNewContext('('+depthSource.trim()+')',{
    renderer:simulation,VSMShadowMap:THREE.VSMShadowMap,
    shadowSide:[THREE.BackSide,THREE.FrontSide,THREE.DoubleSide],
    _depthMaterial:new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking}),
  });
  const ge=new THREE.BufferGeometry(), plain=new THREE.MeshBasicMaterial();
  const foliage=createCrownDepthMaterial(), needles=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const leaves=new THREE.InstancedMesh(ge,needles,1), tintedLeaves=new THREE.InstancedMesh(ge,needles,1);
  leaves.customDepthMaterial=tintedLeaves.customDepthMaterial=foliage;
  tintedLeaves.setColorAt(0,new THREE.Color());
  const tinted=new THREE.InstancedMesh(ge,plain,1);
  tinted.setColorAt(0,new THREE.Color());
  const hd=new THREE.MeshStandardMaterial({map:new THREE.Texture(),side:THREE.DoubleSide});
  const bells=new THREE.InstancedMesh(ge,needles,3);
  bells.setColorAt(0,new THREE.Color());
  const resident=new THREE.SkinnedMesh(ge,needles);
  const casters=[new THREE.Mesh(ge,plain),tintedLeaves,leaves,new THREE.BatchedMesh(1,3,3,plain),
    tinted,bells,resident,new THREE.SkinnedMesh(ge,hd)];
  // PCF runs before setupLights() on the first render of the actual scene.
  function pass(scene,view) {
    const state=states.get(scene);
    state.init(view);
    scene.traverseVisible(node=>{
      if(!node.isLight || !view.layers.test(node.layers))return;
      state.pushLight(node);
      if(node.castShadow)state.pushShadow(node);
    });
    const keys=casters.map(mesh=>key(state.state,blank,mesh,
      getDepthMaterial(mesh,mesh.material,sun,THREE.PCFShadowMap)));
    state.setupLights();
    return keys;
  }
  const sun=new THREE.DirectionalLight(), near=new THREE.DirectionalLight();
  sun.castShadow=near.castShadow=true;
  const weather=new THREE.PointLight(), lamp=new THREE.PointLight();
  const lights=[sun,near,new THREE.DirectionalLight(),new THREE.DirectionalLight(),
    new THREE.HemisphereLight(),weather,lamp];
  const scene=new THREE.Scene();
  scene.fog=new THREE.FogExp2(0x777777,.003);
  scene.environment=new THREE.Texture();
  const masked=new THREE.DirectionalLight(), hidden=new THREE.Group();
  masked.layers.set(2);
  masked.castShadow=true;
  hidden.add(new THREE.PointLight());
  hidden.visible=false;
  scene.add(...lights,masked,hidden,...casters);
  const output=createPainterlyOutput(simulation,scene,camera,new THREE.Vector3(0,1,0));
  output.prepareShadows(lights,foliage);
  const cold=pass(scene,mirror);
  assert.equal(cold.filter(k=>!warmed.has(k)).length,casters.length);
  const actual=pass(scene,camera);
  assert(actual.every(k=>warmed.has(k)));
  assert.notEqual(actual[4],actual[5],'camp bells must use the two-sided PCF instance key');
  assert.notEqual(actual[6],actual[7],'unmapped townsfolk and mapped HD actors differ');
  // A native elder crown uses the grove mask, but no instance matrix.
  // Match r170's first PCF key and keep the owner available to the 2x2 pass.
  {
    const {buildMeadowElder}=await import('../../src/world/render/painterly/heroLandmarks.ts');
    const elder=buildMeadowElder(-55,0,7,1.12,()=>0,{add(){}});
    const canopy=elder.getObjectByName('native-canopy');
    const sibling=new THREE.Mesh(canopy.geometry,canopy.material);
    sibling.customDepthMaterial=createCrownDepthMaterial();
    sibling.castShadow=true;
    const owner=canopy.customDepthMaterial;
    const expected=key(states.get(scene).state,blank,canopy,
      getDepthMaterial(canopy,canopy.material,sun,THREE.PCFShadowMap));
    assert(!warmed.has(expected),'the instanced grove cannot cover the ordinary canopy');
    const original=scope.prepareMaterial, has=extensions.has;
    let released=0;
    owner.addEventListener('dispose',()=>released++);
    const compiled=[];
    scope.prepareMaterial=(paint,room,mesh)=>{
      if(paint===owner||paint===sibling.customDepthMaterial){
        assert.equal(room.fog,null);
        assert.equal(room.environment,null);
        assert.equal(mesh.geometry,canopy.geometry);
        compiled.push(paint);
      }
      original(paint,room,mesh);
    };
    scene.add(elder,sibling);
    try {
      for(const parallel of [true,false]){
        extensions.has=ext=>ext!=='KHR_parallel_shader_compile'||parallel;
        compiled.length=0;
        warmed.delete(expected);
        for(const _ of compilePages(simulation,camera,scene,hdr))assert.equal(simulation.target,hdr);
        assert(warmed.has(expected),'missing native PCF canopy');
        assert.equal(compiled.length,1,'duplicate crown owners must share a preflight');
        assert.equal(compiled[0],owner);
        assert.equal(canopy.parent,elder);
        assert.equal(released,0);
      }
      // A later pass must not retain an owner which left the scene.
      scene.remove(elder);
      compiled.length=0;
      for(const _ of compilePages(simulation,camera,scene,hdr)){}
      assert.equal(compiled.length,1);
      assert.equal(compiled[0],sibling.customDepthMaterial);
      console.log('Native PCF crown',{vertices:canopy.geometry.attributes.position.count,variants:compiled.length});
    } finally {
      scope.prepareMaterial=original;
      extensions.has=has;
      scene.remove(elder,sibling);
      sibling.customDepthMaterial.dispose();
      elder.traverse(mesh=>{
        if(!mesh.isMesh)return;
        mesh.geometry.dispose();
        mesh.material.dispose();
      });
    }
    assert.equal(released,1);
  }
  // EarlyDepth uses NoBlending. Its actual key excludes the OPAQUE define.
  const earlySource=text('src/world/render/earlyDepth.ts');
  const earlyFactory=earlySource.slice(earlySource.indexOf('function depthMaterial('),earlySource.indexOf('/** A leading opaque'));
  const depthMaterial=runInNewContext('('+stripTypeScriptTypes(earlyFactory,{mode:'transform'}).trim()+')',{THREE});
  for(const side of [THREE.FrontSide,THREE.DoubleSide]){
    const depth=depthMaterial(side);
    const real=key(states.get(scene).state,scene,new THREE.Mesh(ge,depth),depth);
    assert(earlyKeys.has(real),'missed early depth winding');
    depth.blending=THREE.NormalBlending;
    assert(!earlyKeys.has(key(states.get(scene).state,scene,new THREE.Mesh(ge,depth),depth)));
  }
  const {FlightWake}=await import('../../src/world/nodes/flightWake.ts');
  const trail=new FlightWake();
  assert(flightKeys.has(key(states.get(scene).state,scene,trail.mesh,trail.mesh.material)),'cold flight wake');
  trail.dispose();
  const other=new THREE.Scene();
  other.fog=scene.fog;
  other.environment=scene.environment;
  other.add(...scene.children.slice());
  for(const _ of compilePages(simulation,camera,other,hdr))assert.equal(simulation.target,hdr);
  assert.deepEqual(pass(other,mirror),actual);
  weather.intensity=22;
  sun.intensity=0;
  lamp.intensity=10;
  assert.deepEqual(pass(other,camera),actual);
  // A detached district may have its own lights. It must not replace
  // the outdoor depth state on a later streamed arrival.
  const district=new THREE.Group();
  district.add(new THREE.PointLight(),new THREE.Mesh(ge,plain));
  for(const _ of compilePages(simulation,camera,other,hdr,district))assert.equal(simulation.target,hdr);
  assert.deepEqual(pass(other,camera),actual);
  hd.map.channel=1;
  assert.notEqual(pass(other,mirror).at(-1),actual.at(-1));
  hd.map.channel=0;
  hd.side=THREE.FrontSide;
  const single=pass(other,camera).at(-1);
  assert.notEqual(single,actual.at(-1));
  assert(warmed.has(single));
  const birdGeometry=new THREE.PlaneGeometry();
  birdGeometry.morphAttributes.position=[birdGeometry.attributes.position.clone()];
  const feather=new THREE.MeshLambertMaterial({side:THREE.DoubleSide});
  feather.customProgramCacheKey=()=> 'market-pigments';
  const flock=new THREE.Group();
  flock.add(new THREE.Mesh(birdGeometry,feather),new THREE.Mesh(birdGeometry,feather));
  // A driver without the KHR extension still needs detached district pages.
  extensions.has=key=>key!=='KHR_parallel_shader_compile';
  for(const _ of output.prepareDistrict(flock))assert.equal(simulation.target,hdr);
  extensions.has=()=>true;
  assert.equal(retained.length,3);
  assert.equal(retained.filter(([paint])=>paint===feather).length,2);
  assert.equal(new Set(retained.map(([,key])=>key)).size,1,'morph program owner key mismatch');
  let released=0;
  retained.find(([m])=>m!==feather)[0].addEventListener('dispose',()=>released++);
  feather.dispose();
  assert.equal(released,0);
  output.dispose();
  assert.equal(released,1);
  console.log('PCF keys',{coldMisses:casters.length,mirrorMisses:0,nightRainMisses:0,mappedSkinSides:2,
    earlyKeys:earlyKeys.size,flight:flightKeys.size,morphOwner:released});
}
const geometry=new THREE.PlaneGeometry(230,194,137,97);
const reference=geometry.clone();
reference.computeBoundingSphere();
const pages=[...prepareBounds(geometry)];
assert(pages.length>2);
assert(geometry.boundingSphere.equals(reference.boundingSphere));
const animated=new THREE.BoxGeometry();
animated.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
assert.deepEqual([...prepareBounds(animated)],[]);
assert.equal(animated.boundingSphere,null);

let clock=100,serial=0,frame=0;
const frames=new Map(),uploads=[],costs=[];
const original=globalThis.performance;
globalThis.performance={now:()=>clock};
globalThis.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};
globalThis.cancelAnimationFrame=id=>frames.delete(id);
function tick() {
  const before=clock;
  const callbacks=[...frames.values()];
  frames.clear();
  frame++;
  for(const callback of callbacks) callback(clock);
  costs.push(clock-before);
  clock=before+16;
}
function drain() {
  for(let i=0;frames.size;i++) {
    assert(i<300,'staging queue did not settle');
    tick();
  }
}
const originalTarget={name:'original'};
let target=originalTarget, compileCount=0, polls=0, linkedAfter=2;
const renderer={
  autoClear:true,sortObjects:true,extensions:{has:()=>true},
  properties:{get:()=>({currentProgram:{isReady(){polls++;return frame>linkedAfter;}}})},
  getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>3,
  getRenderTarget:()=>target,setRenderTarget(t,face,mip){
    if (t) assert.deepEqual([face,mip],[2,3]);
    target=t;
  },
  compile(){compileCount++;},
  render(scene) {
    assert.equal(this.autoClear,false);
    assert.equal(this.sortObjects,false);
    assert.equal(target,null);
    assert.equal(scene.children.length,1);
    const proxy=scene.children[0];
    assert(proxy.isInstancedMesh&&proxy.frustumCulled===false);
    assert.equal(proxy.count,0);
    assert(proxy.material.visible&&!proxy.material.colorWrite&&!proxy.material.depthWrite);
    uploads.push([proxy.geometry,proxy.instanceMatrix,proxy.instanceColor]);
    clock+=.25;
  },
};
const staging=new VertexWarmup(renderer);
const stream=streamFor(renderer);
const assets=Array.from({length:54},()=>new THREE.BoxGeometry());
const promises=assets.map(g=>staging.stage(g));
assert.equal(staging.stage(assets[0]),promises[0]);
assert(stream.preparing);
tick();tick();
assert.equal(uploads.length,0);
assert.equal(polls,2);
drain();
await Promise.all(promises);
assert(!stream.preparing);
assert.equal(new Set(uploads.map(([g])=>g)).size,54);
assert.equal(compileCount,1);
assert.equal(target,originalTarget);
assert(renderer.autoClear&&renderer.sortObjects);
assert(Math.max(...costs)<=STREAM_BUDGET_MS);
console.log('54 paused uploads',{frames:frame,peak:Math.max(...costs),polls});

stream.begin();
const world=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
const rain=new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial(),6720);
rain.visible=false;
const material=new THREE.MeshBasicMaterial();
const a=new THREE.Mesh(geometry,material);
const b=new THREE.Mesh(geometry.clone(),material);
const deck=new THREE.Group();
deck.add(a,b,rain);
world.add(deck);
const snapshots=world.children.slice();
const stageObjects=outdoorUploads(staging,false);
for(const _ of compilePages(renderer,camera,world,null,world,stageObjects)) { /* CPU scan */ }
assert(stream.preparing);
drain();
assert(uploads.some(([g])=>g===a.geometry)&&uploads.some(([g])=>g===b.geometry));
assert(uploads.some(([g,m])=>g===rain.geometry&&m===rain.instanceMatrix));
assert.equal(rain.visible,false);
assert.equal(rain.count,6720);
assert.equal(rain.parent,deck);
assert.deepEqual(world.children,snapshots);

// Repeated sector geometries share their actual GL buffers. Use real
// attributes, including interleaved channels and separate wrappers over
// one typed array. A full compact queue fits exactly 15 + 3 + 30 MiB.
{
  const before=uploads.length, enqueue=outdoorUploads(staging,true);
  const mib=1024*1024;
  const shared=new THREE.InterleavedBuffer(new Float32Array(12*mib/4),6);
  const index=new THREE.BufferAttribute(new Uint32Array(3*mib/4),1);
  function sector(indices=index) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.InterleavedBufferAttribute(shared,3,0));
    g.setAttribute('normal',new THREE.InterleavedBufferAttribute(shared,3,3));
    g.setIndex(indices);
    g.boundingSphere=new THREE.Sphere();
    return new THREE.Mesh(g,material);
  }
  const first=sector(), other=sector(new THREE.BufferAttribute(index.array,1));
  const last=new THREE.Mesh(new THREE.BufferGeometry(),material);
  last.geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(30*mib/4),3));
  last.geometry.boundingSphere=new THREE.Sphere();
  enqueue(a); // Explicitly warmed before this scan. It cannot take budget twice.
  const invalid=new THREE.BufferGeometry().setIndex(index);
  enqueue(new THREE.Mesh(invalid,material)); // No position, so not an upload.
  const huge=sector();
  huge.geometry.morphAttributes.position=Array.from({length:3},()=>new THREE.BufferAttribute(shared.array,3));
  enqueue(huge); // An over-budget request must not mark its attributes as paid.
  enqueue(first);
  for(let i=0;i<34;i++)enqueue(sector());
  enqueue(other);
  enqueue(last);
  enqueue(new THREE.Mesh(geometry.clone(),material));
  drain();
  const staged=uploads.slice(before);
  assert.equal(staged.length,3,'terrain views must only consume unique bytes');
  assert.deepEqual(staged.map(([g])=>g.id),[first,other,last].map(o=>o.geometry.id));
  console.log('35 shared terrain views, exact 48 MiB budget',staged.length,'uploads');
}
{
  const before=uploads.length, enqueue=outdoorUploads(staging,false);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6144),3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(3072),1));
  enqueue(new THREE.Mesh(g,material)); // 30 KiB, still eligible with instances.
  const tinted=new THREE.InstancedMesh(g,material,256);
  tinted.setColorAt(0,new THREE.Color());
  enqueue(tinted); // 30 + 16 + 3 KiB
  const full=new THREE.InstancedMesh(g,material,4096);
  full.count=2; // WebGL uploads the underlying capacity, even with two in view.
  enqueue(full);
  const dyed=new THREE.InstancedMesh(g,material,4096);
  dyed.instanceMatrix=full.instanceMatrix;
  dyed.setColorAt(0,new THREE.Color());
  enqueue(dyed);
  const alias=new THREE.InstancedMesh(g,material,0);
  alias.instanceMatrix=dyed.instanceMatrix;
  alias.instanceColor=dyed.instanceColor;
  enqueue(alias);
  drain();
  const list=uploads.slice(before);
  assert.equal(list.length,3);
  for(const mesh of [tinted,full,dyed])assert(list.some(([geo,m,c])=>
    geo===g && m===mesh.instanceMatrix && c===mesh.instanceColor));
  console.log('instance byte budget, counts, colour and aliases OK');
}
// The speculative small allowance is a subset of the same 48/128 MiB.
// Force visible siblings behind a hidden root, reject translucent and
// callback-driven geometry, and exercise true aliasing of instance buffers.
{
  const before=uploads.length, scan=outdoorUploads(staging,false,camera);
  const root=new THREE.Scene(), hidden=new THREE.Group();
  const sample=()=> {
    const m=new THREE.Mesh(new THREE.PlaneGeometry(2,2,8,8),new THREE.MeshBasicMaterial());
    m.position.z=-12;
    return m;
  };
  hidden.visible=false;
  hidden.add(sample());
  const visible=sample(), alias=visible.clone();
  root.add(hidden,visible,alias);
  const rejected=[];
  const skip=node=>{root.add(node);rejected.push(node);return node;};
  skip(sample()).visible=false;
  skip(sample()).position.z=200;
  skip(sample()).layers.set(5);
  skip(sample()).onBeforeRender=()=>assert.fail('mutating before callback');
  skip(sample()).onAfterRender=()=>assert.fail('mutating after callback');
  skip(sample()).onBeforeShadow=()=>assert.fail('shadow callback');
  skip(sample()).material.transparent=true;
  skip(sample()).material.opacity=.8;
  skip(sample()).material.alphaTest=.3;
  skip(sample()).material.alphaToCoverage=true;
  skip(sample()).material.alphaHash=true;
  skip(sample()).material.blending=THREE.AdditiveBlending;
  skip(sample()).geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  skip(sample()).geometry.morphAttributes.position=[visible.geometry.attributes.position];
  const batch=new THREE.BatchedMesh(2,500,600,material);
  batch.addInstance(batch.addGeometry(visible.geometry));
  skip(batch);
  skip(new THREE.SkinnedMesh(visible.geometry,material));
  const custom=new THREE.InstancedBufferGeometry();
  custom.setAttribute('position',visible.geometry.attributes.position.clone());
  skip(new THREE.Mesh(custom,material));
  const instanceGeometry=sample().geometry;
  function instance(g) {
    const mesh=new THREE.InstancedMesh(g,material,32);
    mesh.position.z=-8;
    root.add(mesh);
    return mesh;
  }
  const pair=[instance(instanceGeometry),instance(instanceGeometry)];
  const same=instance(sample().geometry), other=instance(same.geometry);
  other.instanceMatrix=same.instanceMatrix;
  for(const _ of compilePages(renderer,camera,root,null,root,scan)){}
  assert(!scan.bindings.has(visible),'buffer transfer pending');
  drain();
  const issued=uploads.slice(before);
  assert.equal(issued.length,4,'one ordinary, two distinct matrix streams, one alias pair');
  assert.equal(issued.filter(([g])=>g===visible.geometry).length,1);
  assert(issued.every(([g])=>g!==hidden.children[0].geometry));
  assert(rejected.every(item=>!scan.bindings.has(item)));
  assert(scan.bindings.has(visible)&&scan.bindings.has(alias));
  assert(!scan.bindings.has(pair[0])&&!scan.bindings.has(pair[1]));
  assert(scan.bindings.has(same));
  same.instanceMatrix.needsUpdate=true;
  assert(!scan.bindings.has(same));
  visible.geometry.dispose();
  assert(!scan.bindings.has(visible));
  scan.bindings.clear();
  console.log('visible small geometry',{uploads:issued.length,excluded:rejected.length,ambiguousInstances:pair.length});
}
{
  for(const [compact,cap] of [[true,12],[false,28]]) {
    const scan=outdoorUploads(staging,compact,camera);
    const before=uploads.length;
    const parts=[];
    for(let i=0;i<40;i++){
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1,8,8),material);
      mesh.position.z=-8;
      parts.push(mesh);
      scan(mesh,true);
    }
    const giant=new THREE.BufferGeometry();
    if(compact) {
      giant.setAttribute('position',new THREE.BufferAttribute(new Float32Array(48*1024*1024/4),3));
      giant.boundingSphere=new THREE.Sphere();
      scan(new THREE.Mesh(giant,material),true);
    }
    drain();
    const staged=uploads.slice(before);
    assert.equal(staged.length,cap);
    assert(!staged.some(([g])=>g===giant),'small requests were charged to the existing cap');
    assert(scan.bindings.has(parts[0]));
    scan.bindings.clear();
    assert(!scan.bindings.has(parts[0]));
  }
}

// The context may be restored between two polls, with no new stage()
// call to otherwise invalidate the stale program. Keep waiting callers
// attached to their existing job, and only upload to the restored context.
{
  const before=uploads.length, compiled=compileCount;
  let lost=false, stalePolls=0, freshPolls=0;
  renderer.getContext=()=>({isContextLost:()=>lost});
  const old={has:()=>true};
  renderer.extensions=old;
  renderer.properties.get=()=>({currentProgram:renderer.extensions===old
    ? {isReady(){if(lost||renderer.extensions!==old)stalePolls++;return false;}}
    : {isReady(){return ++freshPolls>=2;}}});
  const g=new THREE.BoxGeometry(), h=new THREE.BoxGeometry();
  const p=staging.stage(g,true), q=staging.stage(h,true);
  tick();
  lost=true;
  tick();
  assert.equal(uploads.length,before);
  lost=false;
  renderer.extensions={has:()=>true};
  tick();
  assert.equal(stalePolls,0,'old-context program was polled');
  assert.equal(freshPolls,1);
  assert.equal(staging.stage(g,true),p);
  assert.equal(staging.stage(h,true),q);
  assert(stream.preparing);
  drain();
  await Promise.all([p,q]);
  assert.equal(compileCount,compiled+2);
  assert.equal(uploads.length,before+2);
  assert.equal(staging.stage(h,true),q);
  assert(!stream.preparing);
  // When a fresh request notices restoration first, keep waiting jobs too.
  const pendingGeometry=new THREE.BoxGeometry();
  const active=staging.stage(pendingGeometry,true);
  renderer.extensions={has:()=>false};
  const newRequest=staging.stage(g,true);
  assert.notEqual(newRequest,p);
  assert.equal(staging.stage(pendingGeometry,true),active);
  drain();
  await Promise.all([active,newRequest]);
  assert.equal(uploads.length,before+4);
  assert(!stream.preparing);
  console.log('in-flight context recovery',{stalePolls,freshPolls,uploads:uploads.length-before});
}

const count=uploads.length;
const drop=new THREE.BoxGeometry();
const pending=staging.stage(drop);
drop.dispose();
drain();
await pending;
assert.equal(uploads.length,count);
renderer.extensions={has:()=>false};
const restored=staging.stage(assets[0]);
drain();
await restored;
assert.equal(uploads.length,count+1);
const stopped=staging.stage(new THREE.BoxGeometry());
staging.dispose();
await stopped;
stream.dispose();
assert.equal(frames.size,0);
assert.equal(uploads.length,count+1);
globalThis.performance=original;
console.log('hidden weather, shared materials, cancellation, disposal, context restore OK');

// Numerical transport and brush commands only. No image files or canvas.
const {W,H}=await import('../../src/world/ui/chartPaint.ts');
const {paintPaths,writeBands}=await import('../../src/world/ui/chartLayers.ts');
const {paintChartArt,paintChartArtSteps}=await import('../../src/world/ui/chartLandmarks.ts');
const bytes=new Uint8ClampedArray(W*H*4);
bytes[4*((H>>1)*W+(W>>1))+3]=255;
for(let row=0;row<H;row++) {
  bytes[row*W*4]=row&255;
  bytes[(row+1)*W*4-1]=row>>>8;
}
globalThis.ImageData=class {
  constructor(data,width,height) {
    this.data=data; this.width=width; this.height=height;
  }
};
let bands=0,rows=0;
const pen={putImageData({data,width,height},x,y) {
  assert.equal(x,0);
  assert.equal(y,rows);
  assert.equal(width,W);
  assert.equal(data.buffer,bytes.buffer);
  assert.equal(data.byteOffset,4*W*y);
  assert.equal(data.length,height*4*W);
  assert(height>0&&height<=48);
  rows+=height;
  bands++;
}};
for(const _ of writeBands(pen,bytes)) { /* verify each borrowed span */ }
assert.equal(rows,H);
assert.equal(bands,Math.ceil(H/48));
assert.throws(()=>[...writeBands(pen,bytes.subarray(4))],/Invalid relief/);
const stamps=[];
const paths=[];
let depth=0;
const context={
  save(){depth++;},restore(){depth--;},beginPath(){},arc(){},lineTo(){},moveTo(){},fillRect(){},fill(){},
  createRadialGradient(){return {addColorStop(){}};},
  stroke(){paths.push(this.strokeStyle);},
  drawImage(sheet,...params) {
    assert(params.length===8&&params.every(Number.isFinite));
    stamps.push([sheet.id,...params]);
  },
};
const plates=['ports','ranges','capitals'].map(id=>({id,width:960,height:640}));
for(const _ of paintPaths(context)) { /* roads and river marks */ }
assert(paths.includes('#4bbac6c9')&&paths.includes('#ffe7a9')&&paths.includes('#fff5ce'));
paintChartArt(context,plates);
const full=stamps.splice(0);
assert(full.length>45);
assert.equal(new Set(full.map(row=>row[0])).size,3);
const steps=[...paintChartArtSteps(context,plates)];
assert.equal(steps.length,full.length);
assert.deepEqual(stamps,full);
assert.equal(depth,0);
assert.deepEqual([...paintChartArtSteps(context,[undefined,undefined,undefined])],[]);
console.log('chart transfer and fallback',{W,H,bytes:bytes.byteLength,bands,lines:paths.length,stamps:full.length});
