// CPU-only. Exercise the real manager, FrameStream, HD pair cache and input
// handlers. The renderer and webview are deterministic test doubles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import ts from 'typescript';

const frames = new Map();
let serial = 0, time = 0;
const captures = new Map();
function tick(ms = 16) {
  time += ms;
  for (const [id, callback] of [...frames]) if (frames.delete(id)) callback(time);
}
function until(condition, limit = 40) {
  while (!condition() && limit-- > 0) tick();
  assert.ok(condition(), 'frame stream stalled');
}
const events = () => new EventTarget();
const queries = new Map();
const media = query => {
  if (!queries.has(query)) queries.set(query, Object.assign(events(), { matches: query === '(pointer: coarse)' }));
  return queries.get(query);
};
class Element extends EventTarget {
  style = {};
  dataset = {};
  hasPointerCapture(id) { return captures.get(id) === this; }
  setPointerCapture(id) { captures.set(id, this); }
  releasePointerCapture(id) { if (this.hasPointerCapture(id)) captures.delete(id); }
  matches(query) { return query === '.world__canvas canvas'; }
  setAttribute() {}
  remove() {}
}
const browser = Object.assign(events(), { devicePixelRatio: 3, innerWidth: 932, matchMedia: media });
const document = Object.assign(new Element(), { hidden: false });
const navigator = { deviceMemory: 8, maxTouchPoints: 5, userAgent: 'Android' };
const scope = {
  Element, window: browser, document, navigator, screen: { width: 932, height: 430 },
  matchMedia: media, performance: { now: () => time },
  requestAnimationFrame(fn) { frames.set(++serial,fn); return serial; },
  cancelAnimationFrame(id) { frames.delete(id); },
  ResizeObserver: class { constructor(deliver){this.deliver=deliver;} observe() {} disconnect() {} },
};
function load(path, imports = {}, overrides = {}) {
  const url = new URL('../../src/' + path, import.meta.url);
  const text = readFileSync(url,'utf8').replaceAll('import.meta.url',JSON.stringify(url.href));
  const { outputText } = ts.transpileModule(text, { fileName: path, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const env = { ...scope, ...overrides };
  const exports = {};
  const require = key => {
    assert.ok(Object.hasOwn(imports,key), 'unexpected test import ' + key);
    return imports[key];
  };
  Function('exports','require',...Object.keys(env),outputText)(exports,require,...Object.values(env));
  return exports;
}
const scale = load('scene3d/manager/MobileRenderScale.ts');
const { surfacePixelRatio, handheldPixelBudget, handheldTextureBudget, worldPixelRatio } = scale;
const max = 7680 * 4320;
for (const density of [1,1.25,1.5,2,2.75,3,3.5,4]) {
  for (const [w,h] of [[568,320],[844,390],[960,540],[390,844],[1280,720]]) {
    assert.equal(surfacePixelRatio(density,w,h,max,8192),density);
  }
}
assert.equal(surfacePixelRatio(3,1920,1080,max,4096),4096/1920);
assert.equal(surfacePixelRatio(4,3840,2160,max,16384),2);
assert.equal(surfacePixelRatio(1,7680,4320,max,8192),1);
assert.equal(surfacePixelRatio(2,1080,1920,Infinity,4096),2);
assert.equal(worldPixelRatio(.88,'smooth'),.88);
assert.equal(worldPixelRatio(1.2,'smooth'),1);
assert.equal(worldPixelRatio(2,'smooth'),1.36);
assert.equal(worldPixelRatio(2,'quality'),2);
assert.equal(worldPixelRatio(2,'auto'),2);
assert.equal(handheldTextureBudget(8,true,3).textureEdge,1024);
assert.equal(handheldTextureBudget(8,true,3).workers,1);
assert.equal(handheldTextureBudget(8,false,3).workers,2);
assert.equal(handheldTextureBudget(2,true,2).idlePairs,0);
assert.equal(handheldTextureBudget(4,true,3).textureEdge,512);
navigator.deviceMemory = undefined;
assert.equal(handheldTextureBudget().textureEdge,512);

const stream = load('scene3d/manager/FrameStream.ts');
class Renderer {
  capabilities = { maxTextureSize: 8192 };
  shadowMap = {};
  domElement = new Element();
  gl = { MAX_RENDERBUFFER_SIZE: 0, getParameter: () => this.edge, isContextLost: () => this.lost };
  extensions = { has: () => true };
  info = { programs: [{ isReady: () => true, getUniforms: () => { this.links++; } }] };
  edge = 4096;
  lost = false;
  allocations = 0;
  links = 0;
  getContext() { return this.gl; }
  getSize(v) { return v.set(this.w,this.h); }
  getPixelRatio() { return this.dpr; }
  setDrawingBufferSize(w,h,dpr) {
    this.allocations++;
    this.w = w; this.h = h; this.dpr = dpr;
    this.domElement.width = Math.floor(w*dpr);
    this.domElement.height = Math.floor(h*dpr);
  }
  lose() {
    this.lost = true;
    assert.equal(this.domElement.dispatchEvent(new Event('webglcontextlost',{cancelable:true})), false);
  }
  restore() {
    this.lost = false;
    this.domElement.dispatchEvent(new Event('webglcontextrestored'));
  }
  render() {}
  forceContextLoss() {}
  dispose() {}
}
const { Scene3DManager } = load('scene3d/manager/Scene3DManager.ts', {
  './FrameStream':stream, './MobileRenderScale':scale, three:{...THREE,WebGLRenderer:Renderer},
  'three/examples/jsm/controls/OrbitControls.js':{ OrbitControls:class {
    target=new THREE.Vector3(); update() {} dispose() {}
  } },
});
function fixture(width=932, height=430, density=3, memory=8) {
  browser.devicePixelRatio = density;
  navigator.deviceMemory = memory === null ? undefined : memory;
  const state = { events:[], frames:[], releases:0, draws:0, compiled:0, cost:0 };
  const container = { clientWidth:width, clientHeight:height, appendChild() {} };
  const manager = new Scene3DManager({ container, adaptiveWorld:true, idleRenderIntervalMs:31,
    maxBufferPixels:max, antialias:false, onDisplayInterrupted:phase=>state.events.push(phase),
    onFrame:(dt,movement)=>state.frames.push([dt,movement]) });
  const sun = new THREE.DirectionalLight();
  manager.scene.add(sun);
  manager.setPostProcessor({
    *prepareProgramSteps(){ state.compiled++; yield; },
    releaseTargets(){ state.releases++; },
    render(){ assert.ok(!manager.renderer.lost); state.draws++; time += state.cost; },
  });
  manager.setIdleRendering(false,true);
  const canvas = manager.renderer.domElement;
  const size = () => [canvas.width,canvas.height];
  until(()=>state.draws>0);
  return { manager, r:manager.renderer, state, sun, size, container };
}
// The initial observer delivery often lands under the loading cover. The
// first playable frame must not synchronously read layout a second time.
{
  const {manager,r,container,size}=fixture();
  const deliver=manager.resizeObserver.deliver;
  let width=container.clientWidth, reads=0;
  Object.defineProperty(container,'clientWidth',{get(){reads++;return width;}});
  manager.setPaused(true);
  deliver();
  const expected=reads;
  let shown=0;
  manager.onNextFrameSubmitted(()=>shown++);
  manager.setPaused(false);
  tick(160);
  assert.equal(shown,1);
  assert.equal(reads,expected,'redundant layout after first ResizeObserver delivery');
  assert.equal(r.allocations,1);
  width=914;deliver();
  assert.equal(manager.camera.aspect,width/430);
  tick(90); assert.equal(r.allocations,1);
  width=916;deliver();tick(90);
  assert.equal(r.allocations,1);
  tick(65);
  assert.equal(r.allocations,2);
  assert.equal(size()[0],Math.floor(916*Math.sqrt(1920*1080/(916*430))));
  manager.dispose();
}
let pairs = 0;
for (const [memory,limit] of [[null,1920*1080],[8,1920*1080],[4,1600*900],[2,1280*720]]) {
  assert.equal(handheldPixelBudget(memory ?? undefined),limit);
  for (const [w,h] of [[568,320],[844,390],[932,430],[1280,720],[1366,1024]]) {
    for (const dpr of [1,1.5,2,2.75,3,4]) {
      const { manager,r,state,size } = fixture(w,h,dpr,memory);
      const ratio = Math.min(dpr,Math.sqrt(limit/(w*h)),4096/Math.max(w,h));
      const wanted = [Math.floor(w*ratio),Math.floor(h*ratio)];
      assert.deepEqual(size(),wanted);
      assert.ok(wanted[0]*wanted[1]<=limit);
      r.lose(); r.restore();
      until(()=>state.events.at(-1)==='ready');
      assert.deepEqual(size(),wanted);
      assert.equal(r.allocations,1);
      manager.dispose();
      assert.equal(frames.size,0);
      pairs++;
    }
  }
}
console.log('40 DPR checks,',pairs,'device/restore pairs kept the original framebuffer');

// Use the same display timestamp for all callbacks in one refresh. Main
// thread delivery delay and work inside each callback advance only now().
const {PortalPreparation} = load('world/render/PortalPreparation.ts', {
  '../../scene3d/manager/FrameStream':stream,
});
for (const hz of [60,90,120,144]) {
  const { manager, r, state, size } = fixture();
  const period = 1000/hz;
  let stamp = time;
  const pulse = (cost=1, delay=0, step=period) => {
    stamp += step;
    assert.ok(time <= stamp+delay+.001);
    time = stamp + delay;
    state.cost = cost;
    for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(stamp);
  };
  const start = state.draws;
  for (let i=0;i<25;i++) pulse(1,i%2 ? .8 : 0,i%9 ? period : 2*period);
  const budget = period*.78;
  for (let i=0;i<8;i++) pulse(budget-.08);
  assert.equal(manager.deferRoomPreparation,false,'unexpected pressure at '+hz);
  for (let i=0;i<6;i++) pulse(budget+.08);
  assert.equal(manager.deferRoomPreparation,true,'missing pressure at '+hz);
  for (let i=0;i<6;i++) pulse();
  assert.equal(manager.deferRoomPreparation,false);
  assert.equal(state.draws-start,45,'active frames cannot be throttled');

  // Opening/closing HUD controls during the grace period after motion should
  // paint on the last camera image, even before the idle rate kicks in.
  manager.setIdleRendering(false, false);
  const settling = state.draws;
  manager.prioritizeOverlay();
  pulse();
  assert.equal(state.draws, settling, 'HUD release competed with a stationary draw');
  manager.prioritizeOverlay();
  pulse();
  assert.equal(state.draws, settling+1, 'stationary tap starved the field');
  manager.prioritizeOverlay();
  manager.setIdleRendering(false, true);
  pulse();
  assert.equal(state.draws, settling+2, 'second thumb stopped a moving camera');
  manager.setIdleRendering(false, false);
  manager.prioritizeOverlay();
  manager.onNextFrameSubmitted(()=>{});
  pulse();
  assert.equal(state.draws, settling+3, 'HUD deferred a warp');
  manager.setIdleRendering(false,true);

  // An initial spike or late callback must let the foreground stream
  // progress and leave an unrequested detached scene for a later tick.
  let urgent=0, built=0;
  const room = () => new PortalPreparation({
    def:{}, *assemble(){ built++; yield; }, dispose(){},
  },r,function*(){},()=>manager.deferRoomPreparation);
  const optional = room();
  manager.stream.enqueue(()=>{ urgent++;return 'done'; });
  pulse(period-.5);
  assert.deepEqual([urgent,built,optional.complete],[1,0,false]);
  pulse(period*.45,period*.55-.5);
  assert.equal(built,0);
  pulse(1,0,period*2);
  assert.equal(built,0,'a missed refresh can follow a short submission');
  pulse();
  assert.deepEqual([built,optional.complete],[1,true]);
  const requested = room();
  manager.steerCamera();
  const entry = requested.enter();
  pulse(period-.5);
  assert.ok(requested.complete && await entry,'explicit entry must not wait for spare capacity');
  assert.equal(manager.deferRoomPreparation,true);
  for (let i=0;i<Math.ceil(180/period);i++) pulse();
  assert.equal(manager.deferRoomPreparation,false);
  assert.deepEqual(size(),[2120,978]);
  assert.equal(r.allocations,1);
  assert.ok(r.shadowMap.enabled && !manager.canReuseWaterFrame);
  manager.setIdleRendering(true);
  for (let i=0;i<Math.ceil(1300/period);i++) pulse();
  const idle = state.draws;
  for (let i=0;i<hz;i++) pulse();
  assert.ok(Math.abs(state.draws-idle-hz/Math.ceil(31/period))<=1);
  manager.setIdleRendering(false,true);
  // Only sustained changes to a slower refresh rate may relax prefetch.
  for (let i=0;i<48;i++) pulse(9,0,1000/60);
  assert.equal(manager.deferRoomPreparation,false,'stale fast-display budget');
  manager.dispose();
  assert.equal(frames.size,0);
}
console.log('60/90/120/144 Hz pressure, first spike, queued uploads, explicit entry and idle pacing passed');

// Compile pages and resolve uniforms on both driver paths. Lose the display
// mid-page, then require a complete fresh batch before the replacement draw.
for (const parallel of [false,true]) {
  const { manager,r,state } = fixture();
  const draws = state.draws;
  let batch = 0, pages = 0, closed = 0, polls = 0, peak = 0;
  const uniforms = [], seen = new Set(), linked = new Set();
  r.extensions.has = name => name === 'KHR_parallel_shader_compile' && parallel;
  manager.setPostProcessor({
    *prepareProgramSteps() {
      const id = ++batch;
      pages = 0;
      r.info.programs = Array.from({ length:8 }, (_,i)=>({
        isReady() {
          polls++;
          if (!seen.has(i)) { seen.add(i); return false; }
          linked.add(i);
          return true;
        },
        getUniforms() { uniforms.push([id,i,pages,linked.size]); time+=.25; },
      }));
      try {
        for (let i=0;i<6;i++) { pages++; time+=.25; yield; }
      } finally { closed++; }
    },
    render() { state.draws++; },
  });
  const step = () => {
    const start = time;
    tick();
    peak = Math.max(peak,time-start-16);
    assert.ok(peak<=stream.STREAM_BUDGET_MS);
  };
  browser.__worldShaderWarmupDone = false;
  const interrupted = manager.warmupShaders();
  assert.equal(interrupted,manager.warmupShaders());
  step();
  assert.ok(pages>0 && pages<6);
  r.lose();
  await interrupted;
  step();
  assert.equal(browser.__worldShaderWarmupDone,false);
  assert.deepEqual([closed,uniforms.length,frames.size,state.draws],[1,0,0,draws]);
  r.restore();
  for(let i=0;i<24 && state.events.at(-1)!=='ready';i++) {
    if (uniforms.length<8) assert.equal(state.draws,draws);
    step();
  }
  assert.deepEqual(state.events,['lost','restoring','ready']);
  assert.deepEqual([batch,closed,pages,state.draws],[2,2,6,draws+1]);
  assert.deepEqual(uniforms,Array.from({length:8},(_,i)=>[2,i,6,parallel?8:0]));
  if (!parallel) assert.equal(polls,0);
  assert.equal(browser.__worldShaderWarmupDone,true);
  const completed = {parallel,pages,uniforms:uniforms.length,polls,peak};
  const cancelled = manager.warmupShaders();
  step();
  manager.dispose();
  await cancelled;
  assert.deepEqual([closed,frames.size,uniforms.length],[3,0,8]);
  console.log('shader restore',completed);
}

{
  const { manager,r,state,size,sun } = fixture();
  const feed = (n,ms,cost=0) => {
    const start=state.draws;
    state.cost=cost;
    for(let i=0;i<n;i++) {
      tick(ms-cost);
      assert.equal(manager.canReuseWaterFrame,false);
    }
    assert.equal(state.draws-start,n);
  };
  feed(240,1000/60);
  for(let i=0;i<6;i++){ feed(1,110);feed(58,1000/60); }
  feed(8,42);feed(15,42);feed(1,3500);
  assert.deepEqual(state.frames.at(-1),[.05,.1]);
  feed(1,75); assert.deepEqual(state.frames.at(-1),[.05,.075]);
  feed(30,1000/30);feed(460,1000/60);feed(400,35);feed(100,29);feed(100,24);
  feed(360,1000/60);feed(80,23,21);feed(70,32,30);feed(100,21,19);feed(200,33,29);feed(200,26,10);
  assert.deepEqual(size(),[2120,978]); assert.equal(r.allocations,1);
  for(const mode of ['smooth','quality','auto']) {
    manager.setWorldResolution(mode);
    feed(500,35);feed(500,16);
    assert.deepEqual(size(),mode==='smooth'?[1441,665]:[2120,978]);
  }
  const pressureDraws=state.draws-1;
  let submitted=0, uploaded=0;
  manager.onNextFrameSubmitted(()=>submitted++);
  manager.stream.enqueue(()=>{ uploaded++;return 'done'; },true);
  const prior = state.frames.length;
  r.lose();r.lose();
  assert.equal(state.releases,1);
  manager.stream.enqueue(()=>{ uploaded++;return 'done'; });
  tick(700);
  assert.equal(uploaded,0);
  assert.equal(frames.size,0);
  document.hidden=true;
  r.restore(); r.restore();
  tick(500);
  manager.setOrientationPaused(true);
  document.hidden=false; document.dispatchEvent(new Event('visibilitychange'));
  tick(300); assert.equal(submitted,0);
  manager.setOrientationPaused(false);
  until(()=>submitted===1);
  assert.equal(state.frames.length,prior);
  assert.equal(uploaded,2);
  assert.deepEqual(state.events,['lost','restoring','ready']);
  assert.ok(sun.shadow.needsUpdate && r.shadowMap.needsUpdate && r.shadowMap.enabled);
  assert.equal(state.compiled,2); assert.equal(r.links,2);
  assert.deepEqual(size(),[2120,978]);
  manager.setPaused(true);
  manager.onNextFrameSubmitted(()=>submitted++);
  r.lose();r.restore();manager.refreshPausedFrame();
  r.lose();r.restore(); // interrupt an in-flight warmup
  until(()=>state.events.at(-1)==='ready');
  assert.equal(state.frames.length,prior);
  assert.equal(submitted,1); assert.equal(frames.size,0);
  manager.setPaused(false);
  until(()=>submitted===2);
  browser.dispatchEvent(new Event('pagehide'));
  const held=state.frames.length;
  tick(8000); assert.equal(state.frames.length,held);
  browser.dispatchEvent(new Event('pageshow'));tick(16);
  assert.deepEqual(state.frames.at(-1),[.016,.016]);
  browser.devicePixelRatio=1.5;
  media('(resolution: 3dppx)').dispatchEvent(new Event('change'));
  tick(80);assert.deepEqual(size(),[2120,978]);
  tick(80);assert.deepEqual(size(),[1398,645]);
  manager.dispose();
  assert.equal(frames.size,0);
  console.log(pressureDraws,'pressure draws, context loss during upload, pause, warmup, portrait, page cache and live DPR passed');
}

// Exercise the normal HD pair path with both bitmap and compressed maps.
// Keep the real PBR checks and use two skinned scenes for both memory tiers.
{
  let closed=0;
  class Loader {
    setMeshoptDecoder(){ return this; }
    async parseAsync() {
      const mips=[1024,512,256,128].map(width=>({width,height:width,data:new Uint8Array(16)}));
      const albedo = new THREE.Texture({width:1024,height:512,close(){ closed++; }});
      const packed = new THREE.CompressedTexture(mips,1024,1024);
      const paint = new THREE.MeshStandardMaterial({ map:albedo,normalMap:packed,roughnessMap:packed,
        metalnessMap:packed,aoMap:packed });
      const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(),paint);
      mesh.skeleton = new THREE.Skeleton([]);
      return {scene:mesh, animations:[{name:'idle',tracks:[{}],duration:1}]};
    }
  }
  const bridge = load('world/nodes/hdPainterlyBridge.ts',{
    './hdPortrait':load('world/nodes/hdPortrait.ts',{}),
    three:THREE,'../render/painterly/air':{},'../render/painterly/worldUniforms':{},
    './hdEyes':load('world/nodes/hdEyes.ts',{three:THREE}),
  });
  const {HdAssets,HdContext} = load('world/nodes/hdAssets.ts',{
    three:THREE, './hdPainterlyBridge':bridge, './assetRegistry':{},
    '@/scene3d/manager/MobileRenderScale':scale, '@/scene3d/manager/FrameStream':stream,
    'three/examples/jsm/loaders/GLTFLoader.js':{GLTFLoader:Loader},
    'three/examples/jsm/loaders/KTX2Loader.js':{},
    'three/examples/jsm/libs/meshopt_decoder.module.js':{},
    'three/examples/jsm/libs/basis/basis_transcoder.js?url':{},
    'three/examples/jsm/libs/basis/basis_transcoder.wasm?url':{},
  },{requestAnimationFrame:undefined,createImageBitmap:async(_,options)=>({
    width:options.resizeWidth,height:options.resizeHeight,close(){ closed++; },
  })});
  for (const [memory,edge] of [[2,512],[4,512],[8,1024],[undefined,512]]) {
    browser.devicePixelRatio=3;
    navigator.deviceMemory=memory;
    const assets = new HdAssets(), uploaded=[];
    assets.read=async()=>[new ArrayBuffer(4),new ArrayBuffer(4)];
    const context = new HdContext(assets,{renderer:{capabilities:{maxTextureSize:4096},
      initTexture:t=>uploaded.push([t.image.width,t.image.height])}});
    const model={entityId:'mobile-fixture',clips:['idle']};
    const pair=context.retain(model);
    await pair.ready;
    assert.deepEqual(uploaded,[[edge,edge/2],[edge,edge],[edge,edge/2],[edge,edge]]);
    assert.equal(pair.levels.length,2);
    assert.ok(pair.levels.every(level=>level.scene.isSkinnedMesh));
    assert.equal(context.retain(model),pair);
    context.release(pair);
    assert.equal(pair.count,1);
    assert.equal(pair.levels.length,2);
    context.release(pair);
    context.dispose();assets.dispose();
    await Promise.resolve();
    assert.equal(pair.levels.length,0);
  }
  assert.equal(closed,14);
  console.log('4 HD device tiers, 8 retained skinned levels and 16 texture uploads passed');
}

// React handlers execute synchronously here. The fixture only substitutes
// hooks/DOM nodes, allowing event ordering to be tested without a browser.
{
  const cleanups=[];
  const hooks={
    useEffect:fn=>cleanups.push(fn()),
    useRef:value=>({current:value}),
    useCallback:fn=>fn,
    useState:value=>[value,()=>{}],
    useSyncExternalStore:(_,read)=>read(),
  };
  const jsx=(type,props)=>({type,props});
  const ui={react:hooks,'react/jsx-runtime':{jsx,jsxs:jsx},'@/ui/components':{},'./VoyageIcon':{},
    './playInput':load('world/ui/playInput.ts')};
  const press=load('world/ui/useTouchAction.ts',ui);
  const {AdventureControls}=load('world/ui/AdventureControls.tsx',{...ui,'./useTouchAction':press});
  const {FlightClimb}=load('world/ui/CompanionAbilityControls.tsx',{
    ...ui,'./useTouchAction':press,'./flight-controls.css':{},'../rpg/modelCompanions':{},
  });
  const button=new Element(), upKey=new Element(), downKey=new Element();
  const point=(pointerId,x=200,y=290,target=button)=>({currentTarget:target,target,pointerId,
    clientX:x,clientY:y,pointerType:'touch',button:0,preventDefault(){}});
  let taps=0;
  const tap=press.useTouchAction(()=>taps++);
  tap.onPointerDown(point(1));tap.onPointerUp(point(1));
  tap.onClick({detail:1,nativeEvent:{pointerType:'touch'}});
  assert.equal(taps,1);
  const lose = id => tap.onLostPointerCapture({...point(id),type:'lostpointercapture'});
  for (const end of ['onPointerCancel','onLostPointerCapture','onPointerMove']) {
    tap.onPointerDown(point(1));
    if (end==='onLostPointerCapture') {
      button.releasePointerCapture(1);
      lose(1);
    } else tap[end](point(1,209));
    tap.onPointerUp(point(1));
    tap.onClick({detail:1,nativeEvent:{}});
  }
  assert.equal(taps,1);
  tap.onPointerDown(point(1));tap.onPointerDown(point(2));tap.onPointerUp(point(2));
  assert.equal(taps,1);
  tap.onPointerUp(point(1));tap.onClick({detail:0,nativeEvent:{}});
  assert.equal(taps,3);
  // On transfer, the old target has already lost capture when it receives
  // the loss event. A delayed loss after recapture must keep the new tap.
  tap.onPointerDown(point(16));
  downKey.setPointerCapture(16);
  assert(!button.hasPointerCapture(16));
  lose(16);
  button.releasePointerCapture(16);
  assert(downKey.hasPointerCapture(16));
  downKey.releasePointerCapture(16);
  assert.equal(taps,3);
  tap.onPointerDown(point(17));
  button.releasePointerCapture(17);
  tap.onPointerDown(point(17));
  lose(17);
  tap.onPointerUp(point(17));
  assert.equal(taps,4);
  assert.equal(captures.size,0);
  const movement=[], sprint=[], altitude=[];
  const feedback={subscribe:()=>()=>{},getFlightMode:()=>'ground'};
  const controls=AdventureControls({feedback,move:(...v)=>movement.push(v),sprint:x=>sprint.push(x)});
  const zone=controls.props.children[0].props;
  const stick=zone.children.props;
  const dom=Object.assign(new Element(),{offsetWidth:110,parentElement:{
    getBoundingClientRect:()=>({left:12,bottom:418}),
  }});
  stick.ref.current=dom;stick.children.props.ref.current=new Element();
  const [climb,dive]=FlightClimb({feedback:{getFlight:()=>({airborne:true,landing:false})},
    climb:x=>altitude.push(['up',x]),dive:x=>altitude.push(['down',x])}).props.children.map(b=>b.props);
  const cancel=[
    ()=>browser.dispatchEvent(new Event('blur')),
    ()=>browser.dispatchEvent(new Event('pagehide')),
    ()=>media('(orientation: portrait)').dispatchEvent(new Event('change')),
    ()=>browser.dispatchEvent(new Event('orientationchange')),
    ()=>{ document.hidden=true; document.dispatchEvent(new Event('visibilitychange')); document.hidden=false; },
    ()=>document.dispatchEvent(new Event('webglcontextlost')),
  ];
  for(const stop of cancel) {
    zone.onPointerDown(point(11));zone.onPointerMove(point(11,200,110));
    assert.deepEqual(movement.at(-1),[0,1]);
    zone.onPointerCancel(point(12));
    assert.equal(dom.dataset.active,'true');
    dive.onPointerDown(point(12,200,290,downKey));climb.onPointerDown(point(13,200,290,upKey));
    assert.deepEqual(altitude.at(-1),['down',true]);
    tap.onPointerDown(point(14));
    assert(dom.hasPointerCapture(11) && downKey.hasPointerCapture(12) && button.hasPointerCapture(14));
    assert(!upKey.hasPointerCapture(13));
    const before=taps;
    stop();
    assert.deepEqual(movement.at(-1),[0,0]);
    assert.equal(sprint.at(-1),false);
    assert.equal(dom.style.transform,'');
    assert.deepEqual(altitude.at(-1),['down',false]);
    assert.equal(captures.size,0);
    tap.onPointerUp(point(14)); assert.equal(taps,before);
    tap.onPointerDown(point(15));tap.onPointerUp(point(15));
    assert.equal(taps,before+1);
    assert.equal(captures.size,0);
  }
  climb.onPointerDown(point(1,200,290,upKey));climb.onPointerCancel(point(1,200,290,upKey));
  assert.deepEqual(altitude.slice(-2),[['up',true],['up',false]]);
  for(const cleanup of cleanups) cleanup?.();
  assert.equal(captures.size,0);
  console.log('Tap slop, duplicate click, keyboard, independent stick and altitude, 6 lifecycle resets passed');
}

// Simulate Safari standalone/legacy and Android rejection without changing
// location, reloading the world or retaining stale visual viewport heights.
{
  const viewport = browser.visualViewport = Object.assign(events(), { height:390, scale:1 });
  const style = new Map();
  const root = document.documentElement = new Element();
  root.style={setProperty:(name,value)=>style.set(name,value),removeProperty:name=>style.delete(name)};
  const full=load('world/ui/fullscreenPlay.ts');
  navigator.standalone=true;
  let stop=full.enterLandscapePlay();
  assert.equal(style.get('--world-height'),'390px');
  viewport.height=312.25;viewport.dispatchEvent(new Event('resize'));tick();
  assert.equal(style.get('--world-height'),'312px');
  viewport.height=250;viewport.dispatchEvent(new Event('resize'));
  browser.dispatchEvent(new Event('pagehide'));
  assert.equal(frames.size,0);
  viewport.height=430;browser.dispatchEvent(new Event('pageshow'));tick();
  assert.equal(style.get('--world-height'),'430px');
  viewport.height=0;browser.dispatchEvent(new Event('orientationchange'));tick();
  assert.equal(style.get('--world-height'),'430px');
  viewport.height=315;viewport.scale=2;viewport.dispatchEvent(new Event('resize'));tick();
  assert.equal(style.get('--world-height'),'430px');
  viewport.scale=1;document.dispatchEvent(new Event('fullscreenchange'));tick();
  assert.equal(style.get('--world-height'),'315px');
  stop();assert.equal(style.size,0);
  navigator.standalone=false;
  document.fullscreenEnabled=true;
  let requests=0;
  root.requestFullscreen=async()=>{ requests++;throw Error('host denied fullscreen'); };
  stop=full.enterLandscapePlay();
  assert.equal(await full.requestWorldFullscreen(),false);
  assert.equal(await full.requestWorldFullscreen(),false);
  assert.equal(requests,1);
  assert.equal(await full.requestWorldFullscreen(true),false);
  assert.equal(requests,2);
  stop();
  document.fullscreenEnabled=false;
  document.webkitFullscreenEnabled=true;
  root.webkitRequestFullscreen=()=>{ document.webkitFullscreenElement=root; };
  document.webkitExitFullscreen=()=>{ document.webkitFullscreenElement=null; };
  stop=full.enterLandscapePlay();
  assert.equal(await full.requestWorldFullscreen(true),true);
  assert.equal(full.isWorldFullscreen(),true);
  stop(); assert.equal(full.isWorldFullscreen(),false);
  assert.equal(frames.size,0);
  console.log('Visual viewport, page cache, denied fullscreen, manual retry and legacy WebKit passed');
}
