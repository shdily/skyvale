// Run in web with node --single-threaded scripts/qa/filtered-light.mjs.
// Uses the real Three objects and records submissions without a GL context.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as T from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!id.startsWith('@/') && !(ctx.parentURL?.startsWith(src.href) && id.startsWith('.'))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (existsSync(new URL(url.href+'.ts'))) url.pathname += '.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url,ctx);
    const source = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {createPainterlyOutput} = await import('@/world/render/painterly/tone');
const {worldUniforms} = await import('@/world/render/painterly/worldUniforms');
const {scatterNoise} = await import('@/world/render/painterly/scatterNoise');
const air = worldUniforms();
const world = new T.Scene(), sky = new T.Mesh(), camera = new T.PerspectiveCamera(49,16/9,.5,1500);
world.add(sky);
const sun = new T.Vector3(0,.24,-1).normalize();
const dims = new T.Vector2(1920,1080);
const gl = {
  RGBA16F:1, DEPTH_COMPONENT24:2,
  getInternalformatParameter:(_,fmt)=>new Int32Array(fmt===1 ? [8,4,2] : [4,2]),
};
let active = null, display, main, particles = 0, peakSamplers = 0;
const steps = [], compiled = new Set(), attachments = new Set();
const renderer = {
  getDrawingBufferSize:v=>v.copy(dims),getContext:()=>gl,extensions:{has:()=>true},
  setRenderTarget:t=>{active=t;},getRenderTarget:()=>active,
  compile(scene) { scene.traverse(o=>{ if(o.material) compiled.add(o.material.name); }); },
  render(scene,eye) {
    steps.push(active?.texture.name || (active?'scene':'display'));
    if(active) attachments.add(active);
    if(eye.isPerspectiveCamera) {
      main=active;
      assert.equal(main.texture.type,T.HalfFloatType);
      assert.equal(main.texture.generateMipmaps,false);
      assert.equal(main.depthTexture.type,T.UnsignedIntType);
      return;
    }
    if(active) {
      assert.equal(active.depthBuffer,false);
      assert.equal(active.samples,0);
    } else display=scene.children[0].material;
    for (const o of scene.children) {
      const m=o.material;
      if(!m.visible || !o.visible) continue;
      assert(m.isShaderMaterial && !m.toneMapped && !m.depthWrite);
      const names=[...(m.vertexShader+m.fragmentShader).matchAll(/uniform sampler2D ([^;]+);/g)]
        .flatMap(x=>x[1].split(',').map(s=>s.trim()));
      for(const name of names) {
        assert(m.uniforms[name],name);
        if(active) assert.notEqual(m.uniforms[name].value,active.texture,'attachment feedback');
      }
      peakSamplers=Math.max(peakSamplers,names.length);
      if(o.isPoints) {
        assert.equal(active.texture.name,'Bloom 1/2');
        assert.equal(m.blending,T.AdditiveBlending);
        assert(m.premultipliedAlpha);
        assert.equal(m.uniforms.uNow,air.uNow);
        particles += o.geometry.attributes.position.count;
      }
    }
  },
};
const output=createPainterlyOutput(renderer,world,camera,sun,sky);
const old = new T.WebGLRenderTarget(2,2);
active=old;
for(const _ of output.prepareProgramSteps()) assert.equal(active,old);
assert(compiled.has('Backlit pollen') && compiled.has('Sun scatter') && compiled.has('Bloom 1/2 up'));
const pages = [...compiled].sort();
compiled.clear();
output.preparePrograms();
assert.deepEqual([...compiled].sort(),pages);
assert.equal(active,old);
renderer.setRenderTarget(null);
for(const _ of output.prepareDistrict(new T.Group())) assert.equal(active,null);
const clear = new T.Vector4(0,0,0,0);
function frame({layers=clear,moon=0,glow=true,ray=false,visible=true}={}) {
  steps.length=particles=0;
  sky.visible=visible;
  output.glowEnabled=glow;
  output.setSun(sun,layers,moon);
  output.render();
  const u=display.uniforms;
  assert.equal(active,null);
  assert.equal(u.tDrawn.value,main.texture);
  assert.equal(u.tDepth.value,main.depthTexture);
  assert.equal(main.resolveDepthBuffer,ray||glow);
  assert.equal(u.uSunUv.value.z>0,ray);
  assert.equal(u.uGlow.value,glow);
  assert.equal(Boolean(u.tRays.value),ray);
  assert.equal(Boolean(u.tGlow.value),glow);
  assert.equal(particles,ray&&glow?512:0);
  assert.deepEqual(steps,['scene',...(ray?['Solar transmission','Sun scatter']:[]),
    ...(glow?['Bloom 1/2','Bloom 1/4','Bloom 1/8','Bloom 1/4','Bloom 1/2']:[]),'display']);
  return [...u.uBloom.value.toArray(),u.uSunUv.value.z];
}
const clearResult=frame({ray:true});
assert.equal(main.samples,4);
assert.equal(attachments.size,6);
assert.equal(peakSamplers,4);
assert.match(display.fragmentShader,/AgXToneMapping\(/);
assert.equal(display.fragmentShader.match(/linearToOutputTexel\(/g).length,1);
let bytes=0;
for(const t of attachments) {
  const stride=t===main?12*(1+t.samples):t.texture.format===T.RedFormat?1:t.texture.format===T.RGFormat?4:8;
  bytes+=t.width*t.height*stride;
}
assert.equal(bytes,1920*1080*60+8*(960*540+480*270+240*135)+4*480*270+1);
air.uDusk.value=1;
air.uNight.value=.24;
const sunset=frame({layers:new T.Vector4(1,0,0,0),ray:true});
assert(sunset[0]<clearResult[0] && sunset[1]>clearResult[1] && sunset[2]>clearResult[2]);
air.uNight.value=air.uDusk.value=0;
air.uWetnessAmount.value=.94;
const wet=frame({layers:new T.Vector4(0,1,0,0)});
assert(wet[0]<clearResult[0] && wet[1]>clearResult[1]);
frame({layers:new T.Vector4(0,0,1,0)});
frame({layers:new T.Vector4(0,0,0,1)});
frame({moon:1});
frame({visible:false,glow:false});
air.uHighland.value=0;
assert.deepEqual(frame().slice(0,2),clearResult.slice(0,2));
air.uHighland.value=1;
frame({glow:false,ray:true});
camera.rotation.y=Math.PI;
frame();
camera.rotation.y=0;
output.setLesson({camera:new T.PerspectiveCamera(42,1,.1,320),scene:new T.Scene()});
frame();
assert.deepEqual(display.uniforms.uSolarClip.value.toArray(),[.1,320]);
output.setLesson();
const hdr=main.texture,depth=main.depthTexture;
const released=new Set();
for(const t of attachments) t.addEventListener('dispose',()=>released.add(t));
output.releaseTargets();
assert.equal(released.size,6);
dims.set(1919,1077);
output.setSize();
frame({ray:true});
assert.equal(main.texture,hdr);
assert.equal(main.depthTexture,depth);
assert.deepEqual([...attachments].map(t=>[t.width,t.height]),[[1919,1077],[1,1],[480,270],[960,539],[480,270],[240,135]]);
dims.set(5120,3240);
output.setSize();
frame({ray:true});
assert.equal(main.samples,0);
output.setOutdoorPass(()=>{throw Error('interrupted draw');});
assert.throws(()=>output.render(),/interrupted draw/);
assert.equal(active,null);
assert.equal(world.matrixWorldAutoUpdate,true);
released.clear();
output.dispose();
assert.equal(released.size,6);
// Touch detection and an implementation with just half-float RGBA support.
globalThis.window={};
globalThis.screen={width:844,height:390};
globalThis.matchMedia=()=>({matches:true});
dims.set(844,390);
renderer.extensions.has=()=>false;
const mobile=createPainterlyOutput(renderer,world,camera,sun,sky);
mobile.setSun(sun,clear);
mobile.render();
assert.equal(main.samples,0);
assert.equal(display.defines.RESOLVE_CONTOURS,1);
assert.equal(display.uniforms.tRays.value.format,T.RGBAFormat);
assert.equal(display.uniforms.tRays.value.type,T.HalfFloatType);
mobile.dispose();
delete globalThis.window;
delete globalThis.screen;
delete globalThis.matchMedia;
console.log('Pass graph, switches, depth, warmup, resize and disposal OK', {peakSamplers,bytes,clearResult,sunset,wet});

// Compare the fixed tile's low-frequency power with white noise of equal
// variance. A deterministic permutation alone would not establish blue noise.
const tile=scatterNoise(), {width:n,data}=tile.image;
const counts=new Uint32Array(256);
let variance=0,energy=0,bins=0;
for(const v of data) { counts[v]++; variance+=(v-127.5)**2; }
assert(counts.every(v=>v===4));
for(let y=-3;y<=3;y++) for(let x=-3;x<=3;x++) {
  if(!(x||y)) continue;
  let a=0,b=0;
  for(let k=0;k<data.length;k++) {
    const phase=2*Math.PI*(x*(k%n)+y*Math.floor(k/n))/n;
    a+=(data[k]-127.5)*Math.cos(phase);
    b+=(data[k]-127.5)*Math.sin(phase);
  }
  energy+=a*a+b*b;
  bins++;
}
const noiseRatio=energy/(bins*variance);
assert(noiseRatio<.1);
console.log('Blue noise low-frequency power / white',noiseRatio);
tile.dispose();

// Simulate an edge across a physical pixel row. A thin branch is deliberately
// between quarter-resolution centres, where ordinary interpolation leaks most.
const half=x=>T.DataUtils.fromHalfFloat(T.DataUtils.toHalfFloat(x));
const near=.5,far=1500,levels=2**24-1;
const range=m=>{
  const z=Math.round((1-near/m)/(1-near/far)*levels)/levels;
  return near/(1-z*(1-near/far));
};
const light=d=>1-Math.exp(-range(d)*.027);
// Check the 24 stratified intervals against the continuous integral. Solid
// depth taps and cloud transmission both reduce energy, and a fully covered
// sun must contribute nothing even when there are visible gaps elsewhere.
function scatter(d,disc,transmission,block) {
  const interval=.72*3.2/24,decay=Math.exp(-interval);
  let total=0;
  for(let k=0;k<256;k++) {
    const j=(k+.5)/256;
    let w=Math.exp(-interval*(1-j));
    for(let i=23;i>=0;i--) {
      if(i>=block) total+=transmission*w;
      w*=decay;
    }
  }
  return total*light(d)*disc/(24*256);
}
const open=scatter(far,1,1,0),canopy=scatter(far,1,1,12);
assert(Math.abs(open-(1-Math.exp(-.72*3.2))/(.72*3.2))<1e-7);
assert.equal(scatter(far,0,1,0),0);
assert.equal(scatter(far,1,0,0),0);
assert.equal(scatter(far,1,1,24),0);
assert(0<canopy && canopy<open && scatter(2,1,1,0)<.06*open);
assert(Math.abs(scatter(far,.5,.5,0)-open*.25)<1e-7);
console.log('Sun path open / half canopy / full cover',open,canopy,0);
function profile(depth,scale) {
  const width=257,n=Math.ceil(width/scale);
  const taps=Array.from({length:n},(_,i)=>{
    const d=depth(Math.floor((i+.5)*width/n));
    return [half(Math.log2(range(d))),half(light(d))];
  });
  let raw=0,leak=0,error=0;
  for(let x=0;x<width;x++) {
    const z=depth(x),ref=Math.log2(range(z)),p=(x+.5)*n/width-.5,f=p-Math.floor(p);
    let sum=0,w=0,linear=0;
    for(let j=0;j<2;j++) {
      const [code,c]=taps[T.MathUtils.clamp(Math.floor(p)+j,0,n-1)];
      const b=j?f:1-f;
      const weight=b*Math.max(0,1-2*Math.abs(code-ref))**2;
      sum+=weight*c;
      w+=weight;
      linear+=b*c;
    }
    const out=sum/Math.max(.00001,w);
    if(z<=8) {
      raw=Math.max(raw,linear-light(z));
      leak=Math.max(leak,out-light(z));
    }
    error+=Math.abs(out-light(z));
  }
  return {raw,leak,mae:error/width};
}
for(const scale of [2,4]) {
  const twig=profile(x=>x===127?2:far,scale);
  const wall=profile(x=>x<119?8:far,scale);
  const slope=profile(x=>4*16**(x/256),scale);
  assert(twig.raw>.9 && twig.leak===0 && wall.leak===0 && slope.mae<.002);
  console.log('Depth reconstruction at 1/'+scale,{twig,wall,slope});
}

// Reconstruct the AgX matrices from the installed Three revision. Use the
// production exposure and the centre of the frame, before any extra bloom.
const chunk=T.ShaderChunk.tonemapping_pars_fragment;
function mat(name){
  const body=chunk.split('const mat3 '+name+' = mat3(')[1].split(');')[0];
  const values=[...body.matchAll(/vec3\(([^)]+)\)/g)]
    .flatMap(m=>m[1].split(',').map(x=>Number(x.replaceAll(/\s/g,''))));
  assert.equal(values.length,9);
  return new T.Matrix3().fromArray(values);
}
const inset=mat('AgXInsetMatrix').multiply(mat('LINEAR_SRGB_TO_LINEAR_REC2020'));
const outset=mat('AgXOutsetMatrix'),srgb=mat('LINEAR_REC2020_TO_LINEAR_SRGB');
function film(c) {
  const v=new T.Vector3(...c).multiplyScalar(.94*1.28).applyMatrix3(inset);
  for(const k of ['x','y','z']) {
    const x=T.MathUtils.clamp((Math.log2(Math.max(v[k],1e-10))+12.47393)/16.5,0,1);
    v[k]=15.5*x**6-40.14*x**5+31.96*x**4-6.868*x**3+.4298*x*x+.1191*x-.00232;
  }
  v.applyMatrix3(outset);
  v.fromArray(v.toArray().map(x=>Math.max(0,x)**2.2)).applyMatrix3(srgb).clampScalar(0,1);
  const l=.2126*v.x+.7152*v.y+.0722*v.z,lo=Math.min(...v.toArray()),hi=Math.max(...v.toArray());
  const sat=Math.min(.34,.96*lo/(l-lo+.00001),.96*(1-hi)/(hi-l+.00001));
  const shade=1-T.MathUtils.smoothstep(l,0,.22);
  const rgb=v.toArray().map((x,i)=>T.MathUtils.clamp(x+(x-l)*sat+[.001,.002,.004][i]*shade,0,1));
  return new T.Color(...rgb).convertLinearToSRGB().toArray().map(x=>Math.round(x*255));
}
const ramp=[0,.015,.18,.5,1,1.45,2,3.1,4.5,6].map(x=>film([x,x,x])[1]);
assert(ramp.every((v,i)=>i===0||v>ramp[i-1]));
const blue=film([.03,.18,.6]),cloud=film([1.45,1.42,1.35]),silver=film([3.1,2.95,2.8]);
const cyan=film([.04,2.5,3.3]),amber=film([3.3,1.15,.02]);
assert(blue[2]-blue[0]>130 && silver[1]-cloud[1]>=15 && silver[0]<250);
assert(cyan[2]-cyan[0]>45 && amber[0]-amber[2]>90);
console.log('AgX RGB8 CPU reference',{ramp,blue,cloud,silver,cyan,amber});
