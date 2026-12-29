// From web, run node --single-threaded --v8-pool-size=1 scripts/qa/weather-mist-cpu.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {DirectionalLight, Group, Vector3} from 'three';

const src = new URL('../../src/',import.meta.url);
const kit = new URL('scene3d/shared/studioKit.ts',src);
registerHooks({
  resolve(id,ctx,next) {
    if (id==='@/scene3d/shared/studioKit' && ctx.parentURL?.endsWith('/WeatherSystem.ts')) {
      return {url:'qa:mist-kit',shortCircuit:true};
    }
    if (!id.startsWith('@/') && !(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    // Only the unrelated lantern texture needs a browser canvas.
    if (url==='qa:mist-kit') return {format:'module',shortCircuit:true,source:
      'export {makeSeededRandom,disposeSubtree} from '+JSON.stringify(kit.href)+'; export const getGlowOrbTexture=()=>null;'};
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url,ctx);
    const source = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {format:'module',shortCircuit:true,source};
  },
});
const {WeatherSystem} = await import('@/world/render/WeatherSystem');
const {CLOCKS,regionalLook} = await import('@/world/render/regionalSky');
const {cloneLook,lerpLook} = await import('@/world/render/look');
const {painterlyAir} = await import('@/world/render/painterly/air');
const {worldUniforms} = await import('@/world/render/painterly/worldUniforms');
const {patchPainterlyAir,resetPainterlyScene,setPainterlyReducedMotion} = await import('@/world/render/painterly/globalAir');
const look = (time,weather='clear',weight=1)=>regionalLook('light','start',{weather,weight,name:'probe'},time);
const close = (a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);
const scene = new Group(), eye = new Vector3(-45,15,76), clock = globalThis.performance;
const shared = worldUniforms();
resetPainterlyScene();
const weather = new WeatherSystem(look('day'),false,false,false);
const mat = weather.mistMat, u = mat.uniforms;
const opacity = ()=>u.uOpacity.value;
const luminance = ()=>opacity()*(.2126*u.uColor.value.r+.7152*u.uColor.value.g+.0722*u.uColor.value.b);
const banks = weather.mistGroup.children;
assert.equal(banks.length,10);
const centers = banks.map(bank=>bank.position.clone());
assert.equal(u.uCloudDrift,shared.uCloudDrift);
assert.match(mat.vertexShader,/uCloudDrift\s*\/\s*radius\.xz/);
assert.equal(mat.fragmentShader.match(/-\s*[\d.]+\*vMistDrift/g)?.length,2);
assert.doesNotMatch(mat.fragmentShader,/uTime|sampler/);
let samples=0, maxStep=0, firstFrame=0, now=1000;
try {
  for (const [time,preset,alpha,rgb] of [
    ['day','clear',.12,'bbd4e9'],['day','sunset',.20,'f2b188'],['day','rain',.34,'96b2cc'],
    ['day','snow',.46,'d2e2f2'],['day','storm',.36,'8288ab'],['dawn','clear',.12,'cfdff3'],
    ['dusk','clear',.20,'f2b188'],['night','clear',.12,'a5b0c1'],
  ]) {
    weather.applyLook(look(time,preset),true);
    close(opacity(),alpha);
    assert.equal(u.uColor.value.getHexString(),rgb);
  }
  const peak={sunset:.20,rain:.34,snow:.46,storm:.36};
  for (const {key} of CLOCKS) for (const id of Object.keys(peak)) {
    const base = key==='dusk' ? .20 : .12;
    let previous;
    for (let i=0;i<=40;i++) {
      const weight=i/40;
      weather.applyLook(look(key,id,weight),true);
      const target=id==='sunset' && key!=='day' ? base : peak[id];
      close(opacity(),base+(target-base)*weight);
      assert.ok(u.uColor.value.toArray().every(x=>x>=0 && x<=1));
      if (i) maxStep=Math.max(maxStep,Math.abs(luminance()-previous));
      previous=luminance();
      ++samples;
    }
    // WorldPage changes the weather tag on the first interpolated step.
    const start=look(key), next=cloneLook(start);
    weather.applyLook(start,true);
    const before=luminance();
    lerpLook(next,look(key,id,.025),1.65/60);
    weather.applyLook(next);
    weather.update(1/60,eye);
    firstFrame=Math.max(firstFrame,Math.abs(luminance()-before));
  }
  assert.ok(maxStep<.012 && firstFrame<.0001);
  for (const id of ['rain','snow','storm']) {
    weather.applyLook(look('day',id),true);
    const daylight=luminance();
    weather.applyLook(look('night',id),true);
    assert.ok(luminance()<daylight);
    close(opacity(),peak[id]);
  }
  globalThis.performance = {now:()=>now};
  const frame=dt=>{weather.update(dt,eye); now+=dt*1000; patchPainterlyAir(scene);};
  frame(0);
  const drift=u.uCloudDrift.value;
  for (const id of ['clear','rain','snow','storm']) {
    weather.applyLook(look('day',id),true);
    const start=drift.clone();
    frame(.1);
    const wind=shared.uWind.value;
    close(drift.x-start.x,.17*wind.x*wind.z);
    close(drift.y-start.y,.17*wind.y*wind.z);
  }
  const fixed=drift.clone();
  setPainterlyReducedMotion(true);
  weather.setReduceMotion(true);
  frame(3);
  weather.applyLook(look('night','rain'),true);
  frame(.2);
  close(opacity(),.34);
  close(drift.distanceTo(fixed),0);
  setPainterlyReducedMotion(false);
  weather.setReduceMotion(false);
  frame(.1);
  close(drift.distanceTo(fixed),0);
  painterlyAir().setInterior(new DirectionalLight());
  frame(.1);
  assert.equal(weather.mistGroup.visible,false);
  close(drift.distanceTo(fixed),0);
  painterlyAir().setInterior(null);
  frame(.1);
  assert.ok(weather.mistGroup.visible && drift.distanceTo(fixed)>0);
  banks.forEach((bank,i)=>assert.ok(bank.position.equals(centers[i])));
  console.log(JSON.stringify({status:'PASS',banks:banks.length,samples,maxStep,firstFrame}));
} finally {
  globalThis.performance=clock;
  weather.dispose();
  resetPainterlyScene();
}
