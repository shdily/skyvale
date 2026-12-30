// CPU only, from web/: node --single-threaded --v8-pool-size=1 scripts/qa/phone-light-path.mjs [continent-height.bin]
// The two candidate modules may live in an isolated patch tree. Resolve all
// other modules and Three from the current web package, without bundling.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const web = pathToFileURL(resolve('.')+sep), root = new URL('src/',web), local = new URL('../../src/',import.meta.url);
const T = await import(new URL('node_modules/three/build/three.module.js',web));
const shared = new URL('../shared/',web);
registerHooks({
  resolve(id,ctx,next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && (ctx.parentURL?.startsWith(root.href) ||
         ctx.parentURL?.startsWith(shared.href)))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),root) : new URL(id,ctx.parentURL);
    if (!/\.(ts|json|js)$/.test(url.pathname)) url.pathname += existsSync(new URL(url.href+'.ts')) ? '.ts' : '/index.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(root.href) && !url.startsWith(shared.href)) return next(url,ctx);
    const file = /\/painterly\/(lightKernels|harborReflection)\.ts$/.test(url) ?
      new URL(url.slice(root.href.length),local) : new URL(url);
    const text = readFileSync(file,'utf8');
    const source = url.endsWith('.json') ? 'const data = '+text+';export default data;export const {palettes}=data;' :
      stripTypeScriptTypes(text.replaceAll('import.meta.env.BASE_URL','"./"')
        .replaceAll('import.meta.env.DEV','false').replaceAll('import.meta.env.PROD','true'),{mode:'transform'});
    return {format:'module',shortCircuit:true,source};
  },
});
globalThis.window = new EventTarget();
window.innerWidth = 932;
window.innerHeight = 430;
window.screen = globalThis.screen = {width:932,height:430};
window.matchMedia = globalThis.matchMedia = query=>({matches:query==='(pointer: coarse)'});
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'iPhone',maxTouchPoints:5}});
const load = name=>import(new URL('world/render/'+name+'.ts',root));

// Operands are binary16 texture colours and binary32 intermediate values.
// Test the exact old guide and highlight reduction, including cases where
// all weights vanish and a single bright sample needs three dark weights.
const {extractGlow} = await load('painterly/lightKernels');
const shader = extractGlow.replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
const main = shader.split('voidmain(){')[1];
assert.equal(main.match(/pigment\(/g)?.length,4);
assert.equal(main.match(/highlight\(/g)?.length,4);
assert.match(main,/floatref=guide\(textureLod\(tDepth,vUv,0\.\).r\);/);
assert.match(main,/pigment\(lo\).*pigment\(east\).*pigment\(north\).*pigment\(hi\).*max\(max\(a.a,b.a\),max\(c.a,d.a\)\)/);
assert.match(main,/if\(\(brightest-uBloom.x\)\+\.32<=0\.\)\{outC=vec4\(0\.,0\.,0\.,ref\);return;\}vec4sum=highlight\(lo,a,ref\)\+highlight\(east,b,ref\)\+highlight\(north,c,ref\)\+highlight\(hi,d,ref\);/);
assert.match(shader,/floatknee=clamp\(bright\+\.32,0\.,\.64\);floatv=max\(bright,knee\*knee\/1\.28\);/);
assert.match(shader,/similarity\(ref,guide\(texelFetch\(tDepth,p,0\).r\)\)/);
const f = Math.fround;
const half = n=>T.DataUtils.fromHalfFloat(T.DataUtils.toHalfFloat(n));
const clamp = (x,n)=>Math.max(0,Math.min(n-1,x));
const glow = {cases:0,zero:0,oldReads:0,newReads:0,hot:0,clampedCoordinates:0};
for (const n of [1,2,3,321,430,1179,1290,2532,2796,4095,4096]) {
  const halfSize = Math.ceil(n*.5);
  for (let k=0;k<halfSize;k++) {
    const p = Math.floor(f(f(f((k+.5)/halfSize)*n)-.5));
    const low = clamp(p,n), high = clamp(p+1,n);
    for (const offset of [0,1]) {
      assert.equal(offset ? high : low,clamp(p+offset,n));
      glow.clampedCoordinates++;
    }
  }
}
let seed = 5791;
function random() { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; }
const guides = [0,.00001,.4,.95,.999,1].map(z=>f(Math.log2(f(.5/f(f(1-z)+f(z*f(.5/1500)))))));
function render(colors,depths,ref,cut,early) {
  const samples = colors.map(rgb=>rgb.map(v=>Math.max(0,v)));
  const peaks = samples.map(([r,g,b])=>Math.max(r,g,b));
  if (early && f(f(Math.max(...peaks)-cut)+f(.32))<=0) {
    glow.zero++; glow.newReads+=5;
    return [0,0,0,ref];
  }
  if (early) glow.newReads+=9;
  else glow.oldReads+=9;
  const sum = [0,0,0];
  let sumW = 0;
  for(let i=0;i<4;i++) {
    const delta = Math.abs(f(ref-depths[i])), t = Math.max(0,f(1-f(2*delta))), w = f(t*t);
    const bright = f(peaks[i]-cut), knee = Math.max(0,Math.min(f(.64),f(bright+f(.32))));
    const v = Math.max(bright,f(f(knee*knee)/f(1.28)));
    const gain = f(v/Math.max(peaks[i],f(.0001))), weight = f(w/f(1+f(f(.12)*v)));
    for(let j=0;j<3;j++) sum[j]=f(sum[j]+f(f(samples[i][j]*gain)*weight));
    sumW=f(sumW+w);
  }
  return [...sum.map(c=>f(c/Math.max(sumW,f(.00001)))),ref];
}
function check(colors,depths,ref,cut) {
  const old = render(colors,depths,ref,f(cut),false);
  assert.deepEqual(render(colors,depths,ref,f(cut),true),old);
  if (old[0]||old[1]||old[2]) glow.hot++;
  glow.cases++;
}
for(const cut of [.93,1,1.13,1.25,1.32]) {
  const bits = T.DataUtils.toHalfFloat(cut-.32);
  for(let i=-3;i<=3;i++) for(let hot=0;hot<4;hot++) {
    const values = [[0,0,0],[0,0,0],[0,0,0],[0,0,0]];
    values[hot][hot%3]=T.DataUtils.fromHalfFloat(bits+i);
    check(values,[1,1,1,1],1,cut);
    check(values,[0,1,2,3],8,cut);
  }
}
for(let k=0;k<20000;k++) {
  const scale = [.5,1.1,2.5,65504][k%4];
  const colors = Array.from({length:4},()=>Array.from({length:3},()=>half((random()*1.25-.25)*scale)));
  const depths = colors.map(()=>guides[Math.floor(random()*guides.length)]);
  check(colors,depths,depths[k%4],.93+.39*random());
}
assert(glow.hot>1000 && glow.zero>1000 && glow.oldReads-glow.newReads===4*glow.zero);
console.log('Glow branch coverage (synthetic, not a frame profile)',glow);

const atlas = await load('terrainAtlas');
const terrain = await load('macroTerrain');
const {GroundTravelController} = await load('GroundTravelController');
const {renderedGround} = await load('renderedGround');
const {HARBOR_MEADOW} = await load('adventureLocations');
const {computeLook} = await load('look');
const {bindTerrainHorizon} = await load('terrainHorizon');
const {ReflectionWindow} = await load('reflectionWindow');
if (process.argv[2]) {
  const bytes = readFileSync(process.argv[2]);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      assert.equal(url,'local-atlas');
      return new Response(bytes);
    };
    atlas.primeTerrainAtlas('local-atlas');
    await atlas.settleTerrainAtlas();
  } finally { globalThis.fetch = original; }
  assert.equal(atlas.terrainPigments()?.length,512*512*4);
}

const scene = new T.Scene();
const surface = new terrain.MacroContinentTerrain(computeLook('light','start','clear'),false,true);
scene.add(surface.group);
scene.updateMatrixWorld(true);
const water = scene.getObjectByName('continent-water'), uniforms = water.material.uniforms;
const aspect = window.innerWidth/window.innerHeight;
const halfHeight = Math.tan(49*Math.PI/360)/Math.pow(Math.max(1,aspect/(16/9)),.35);
const camera = new T.PerspectiveCamera(Math.max(44,Math.atan(halfHeight)*360/Math.PI),aspect,.5,1500);
const cruise = new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,
  visibleGround:renderedGround(surface.group)});
bindTerrainHorizon(camera,surface.group);
cruise.usePhoneCamera();
const site = HARBOR_MEADOW;
assert(cruise.restoreGroundPosition(site.x,site.z,site.yaw));
cruise.frameHallEntrance(site.tilt,site.zoom,true);
camera.updateMatrixWorld(true);
const spawn = camera.clone();
const metrics = {cached:0,bayProjects:0,cellTests:0,mainFrames:0,mirrors:0,comparisons:0};
const oldInclude = ReflectionWindow.prototype.includeBay;
ReflectionWindow.prototype.includeBay = function(cells,swell) {
  metrics.bayProjects++;
  return oldInclude.call(this,cells,swell);
};
const oldProject = ReflectionWindow.prototype.project;
ReflectionWindow.prototype.project = function(...args) {
  metrics.cellTests++;
  return oldProject.apply(this,args);
};
let target=null,record, fail=false;
const screen = new T.Vector2(2796,1290);
const renderer = {
  coordinateSystem:T.WebGLCoordinateSystem,sortObjects:true,xr:{isPresenting:false,enabled:false},
  extensions:{},shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
  capabilities:{maxTextureSize:4096},autoClear:true,
  state:{buffers:{depth:{setMask(){}}}},getRenderTarget:()=>target,
  setRenderTarget(value){target=value;},
  getDrawingBufferSize(out){return out.copy(screen);},
  render(s,c) {
    s.onBeforeRender(this,s,c,target);
    if (!target) {
      assert.equal(c,camera);
      metrics.mainFrames++;
      water.onBeforeRender(this,s,c,water.geometry,water.material,water.parent);
    } else {
      assert.notEqual(c,camera);
      assert(!water.visible);
      metrics.mirrors++;
      if (fail) throw Error('simulated aborted reflection');
      record = {
        width:target.width,height:target.height,rect:target.scissor.toArray(),scissor:target.scissorTest,
        projection:c.projectionMatrix.toArray(),world:c.matrixWorld.toArray(),
      };
    }
  },
};
function frame() {
  const oldHook = scene.onBeforeRender;
  record = null;
  surface.update(1/60);
  camera.updateMatrixWorld(true);
  const oldMirrors = metrics.mirrors;
  surface.reflection.renderWorld(renderer,scene,camera,false);
  assert.equal(scene.onBeforeRender,oldHook);
  assert.equal(target,null);
  assert(water.visible);
  const weights = [uniforms.uHarborVisibility.value,uniforms.uCreekVisibility.value,uniforms.uLakeVisibility.value];
  assert.equal(metrics.mirrors-oldMirrors,Number(weights.some(w=>w>0)));
  return {weights,record,uv:uniforms.uHarborProjection.value.toArray()};
}
function compare() {
  const actual = frame();
  // Move the view, then restore the exact camera. The second sample must
  // go through the original uncached clipper. Compare every uniform and the
  // final bank-trimmed pixel rectangle, not just its area.
  const p = camera.projectionMatrix.clone(), inv = camera.projectionMatrixInverse.clone();
  camera.projectionMatrix.elements[8]+=.001;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  frame();
  camera.projectionMatrix.copy(p);
  camera.projectionMatrixInverse.copy(inv);
  const count = metrics.bayProjects;
  const expected = frame();
  if (expected.weights[0]>0) assert.equal(metrics.bayProjects,count+1);
  assert.deepEqual(actual,expected);
  metrics.comparisons++;
}
try {
  const start = frame();
  assert(start.weights[0]>0 && start.record?.width===384,'spawn must exercise the bay');
  const cells = metrics.cellTests;
  const projects = metrics.bayProjects;
  assert(cells>0);
  for (let i=0;i<120;i++) {
    const before = uniforms.uTime.value;
    assert.deepEqual(frame(),start);
    assert(uniforms.uTime.value>before);
    metrics.cached++;
  }
  assert.equal(metrics.bayProjects,projects);
  assert.equal(metrics.cellTests,cells);
  assert.equal(metrics.mirrors,121);
  assert.equal(metrics.mainFrames,121);
  console.log('Compact meadow', {eye:spawn.position.toArray(),rect:start.record.rect,
    idleFrames:120,oldProjectedCells:120*cells,newProjectedCells:0,mirrors:120});
  const from = metrics.bayProjects;
  for (let i=0;i<90;i++) {
    cruise.update(1/60);
    assert(frame().weights[0]>0);
  }
  console.log('90 live idle updates, projected envelopes',metrics.bayProjects-from);
  camera.copy(spawn);
  compare();
  screen.set(1920,1080); compare();
  screen.set(2532,1170); compare();
  surface.applyLook(computeLook('light','start','storm')); compare();
  surface.applyLook(computeLook('light','start','rain')); compare();
  camera.fov+=5; camera.updateProjectionMatrix(); compare();
  camera.setViewOffset(2340,1080,70,75,2150,920); compare();
  camera.clearViewOffset(); camera.copy(spawn);
  for (let i=0;i<15;i++) {
    camera.position.set(-65-i*.61,5+i*.27,-18+i*.18);
    camera.rotation.set(-.18+i*.019,i*Math.PI*2/15,0,'YXZ');
    compare();
  }
  for (const [x,y,z] of [[166,6,78],[224,5,-80],[74,7,124],[-72,-4,-5]]) {
    camera.position.set(x,y,z);
    camera.rotation.set(-.49,-.35,0,'YXZ');
    compare();
    camera.copy(spawn);
    compare();
  }
  fail=true;
  assert.throws(frame,/simulated aborted reflection/);
  fail=false;
  assert.equal(target,null);
  assert(water.visible && !renderer.xr.enabled && !renderer.shadowMap.autoUpdate);
  assert.equal(uniforms.uHarborVisibility.value,0);
  surface.reflection.releaseTarget();
  compare();
  console.log('Reflection path PASS',metrics);
} finally {
  ReflectionWindow.prototype.includeBay = oldInclude;
  ReflectionWindow.prototype.project = oldProject;
  surface.dispose();
  cruise.dispose();
}
