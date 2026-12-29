// CPU reference tests. From web, run node --single-threaded scripts/qa/atmosphere-cpu.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if (!id.startsWith('@/') && !(context.parentURL?.startsWith(src.href) && id.startsWith('.'))) {
      return next(id,context);
    }
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!url.pathname.endsWith('.ts')) url.pathname += '.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next) {
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url,context);
    // Isolated atmosphere and water branches can be checked before merge.
    const path = url.endsWith('/render/waterLevel.ts') && process.env.WORLD_QA_WATER_LEVEL
      ? process.env.WORLD_QA_WATER_LEVEL : new URL(url);
    const source = stripTypeScriptTypes(readFileSync(path,'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});

const { AIR, EVENING, painterlyAir } = await import('@/world/render/painterly/air');
const { applyPainterlySkyLook, createPainterlySkyMaterial } = await import('@/world/render/painterly/sky');
const { cloudAtlas } = await import('@/world/render/painterly/cumulus');
const { patchPainterlyAir, resetPainterlyScene, setPainterlyReducedMotion } = await import('@/world/render/painterly/globalAir');
const { worldUniforms, setWorldWind, setGroundMotion } = await import('@/world/render/painterly/worldUniforms');
const { regionalLook } = await import('@/world/render/regionalSky');
const { WATER_LEVEL } = await import('@/world/render/waterLevel');
const air = painterlyAir(), u = worldUniforms();
const look = (weather,time) => regionalLook('light','start',{weather,weight:1},time);
const sky = createPainterlySkyMaterial(look('clear','day'));
const close = (a,b,tolerance = 1e-8) => assert.ok(Math.abs(a-b) < tolerance, [a,b].join(' vs '));

// Run the production material hooks with the real Three shader strings.
for (const [key,material] of [
  ['lambert',new THREE.MeshLambertMaterial()],
  ['standard',new THREE.MeshStandardMaterial()],
  ['basic',new THREE.MeshBasicMaterial()],
]) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(),material);
  patchPainterlyAir(mesh,true);
  const shader = {...THREE.ShaderLib[key], uniforms:{}};
  material.onBeforeCompile(shader,{});
  assert.ok(shader.fragmentShader.includes(EVENING));
  assert.ok(!shader.fragmentShader.includes('#include <fog_fragment>'));
  if (key !== 'basic') {
    assert.match(shader.fragmentShader,/vDirectionalShadowCoord\[1\]/);
    assert.match(shader.fragmentShader,/stormLight\(pWorld,/);
  }
  for (const name of ['uValleyMist','uCloudDrift','uSquall','uStormArc']) {
    assert.equal(shader.uniforms[name],u[name]);
  }
  assert.equal(shader.uniforms.uPAirK,u.uAirK);
  mesh.geometry.dispose();
  material.dispose();
}
// A model with its own atmospheric shader keeps its authored base colour.
const swatch = new THREE.DataTexture(new Uint8Array([50,130,180,255]),1,1);
const authored = new THREE.MeshStandardMaterial({map:swatch,fog:false});
const model = new THREE.Mesh(new THREE.BufferGeometry(),authored);
const clock = u.uNow.value;
assert.equal(patchPainterlyAir(model,true),0);
assert.equal(authored.color.getHex(),0xffffff);
assert.equal(u.uNow.value,clock);
model.geometry.dispose();
authored.dispose();
swatch.dispose();
assert.ok(AIR.includes(EVENING));
assert.match(AIR,/airWithReflection\(col,world,vec4\(0\.\)\)/);
assert.equal(sky.uniforms.uCloudDrift,u.uCloudDrift);
assert.match(sky.fragmentShader,/gl_FragColor = vec4\(col, 1\. - transmission\)/);
assert.equal(sky.fragmentShader.match(/uniform sampler/g)?.length,1);

// Compare the compact forward-scattering term with the full normalized
// phase law, from the centre of the sun to the opposite side of the dome.
const coefficient = Number(sky.fragmentShader.match(/1\.\s*\+\s*(\d+)\.\*\(1\.-clamp\(mu/)?.[1]);
let prior = -1;
for (let step=0; step<=256; ++step) {
  const mu = step/128-1, g = .75;
  const k = 1/(1+coefficient*(1-mu));
  const phase = k*Math.sqrt(k);
  close(phase,(1-g)**3/(1+g*g-2*g*mu)**1.5);
  assert.ok(phase > prior && phase <= 1);
  prior = phase;
}

// Densities and surface gradients are data in linear space. Count both
// steeply sunlit and shaded faces and check the cylindrical seam.
const atlas = sky.uniforms.uCloudAtlas.value, other = cloudAtlas();
const {width,height,data} = atlas.image;
assert.equal(atlas.wrapS,THREE.RepeatWrapping);
assert.equal(atlas.colorSpace,THREE.NoColorSpace);
assert.ok(atlas.generateMipmaps && width >= 2048 && height >= 384);
assert.equal(data,other.image.data);
let filled = 0, lips = 0, core = 0, up = 0, down = 0, seam = 0, neighbours = 0;
for (let i=0; i<data.length; i+=4) {
  if (i%(width*4) === 0) seam += Math.abs(data[i]-data[i+4*(width-1)]);
  else neighbours += Math.abs(data[i]-data[i-4]);
  const depth = data[i]/255;
  if (depth < .113) continue;
  ++filled;
  if (depth < .35) ++lips;
  if (depth > .83) ++core;
  const x = data[i+1]/127.5-1, y = data[i+2]/127.5-1;
  assert.ok(x*x+y*y <= 1.012);
  if (y > .2) ++up;
  if (y < -.2) ++down;
}
assert.ok(filled > .2*width*height && lips > .10*filled && core > .06*filled);
assert.ok(Math.min(up,down) > .13*filled);
assert.ok(seam < 1.5*neighbours/(width-1));
other.dispose();

// Compare the two analytic height integrals to independent midpoint
// quadrature, including the folded section between a virtual eye and water.
const smooth = (lo,hi,x) => THREE.MathUtils.smoothstep(x,lo,hi);
function integral(y,base,span) {
  const z = Math.max(0,WATER_LEVEL+Math.abs(y-WATER_LEVEL)-base);
  const t = Math.min(z/span,1);
  return Math.sign(y-WATER_LEVEL)*(span*t**3*(1-.5*t) + Math.max(z-span,0));
}
let worst = 0;
for (const [base,span] of [[2,23],[15,58]]) {
  for (const eye of [0,11,34,88,2*WATER_LEVEL-35,2*WATER_LEVEL-107]) {
    for (const end of [WATER_LEVEL,8,35,95]) {
      const analytic = (integral(end,base,span)-integral(eye,base,span))/(end-eye);
      let numeric = 0;
      for (let i=0; i<2048; i++) {
        const y = eye + (end-eye)*(i+.5)/2048;
        numeric += smooth(base,base+span,WATER_LEVEL+Math.abs(y-WATER_LEVEL))/2048;
      }
      worst = Math.max(worst,Math.abs(analytic-numeric));
    }
  }
}
assert.ok(worst < 1e-6);
// The mirror has already seen the virtual-camera column. Compare splitting
// it before compositing with recovering it in the final water shader.
for (const weight of [0,.15,.5,.99,1]) {
  for (const f of [0,.25,.75,.97]) {
    const local = .41, reflected = 1.64, haze = .76, shade = .79;
    const mirror = reflected*weight;
    const surface = local*(1-weight)+mirror;
    const split = (1-weight)*(local*shade*(1-f)+haze*f)+mirror;
    close(mirror+(surface-mirror)*shade*(1-f)+haze*(1-weight)*f,split);
  }
}
// Compare the old all-weather extinction ramp with the current dry-air
// profile. Use the analytic path average on both sides of the water plane.
const airCode=EVENING.slice(EVENING.indexOf('vec2 airColumn('),EVENING.indexOf('float airDistance('));
assert.match(airCode,/smoothstep\(32\.,116\.,distanceM\)/);
assert.match(airCode,/\.19\*smoothstep\(132\.,620\.,distanceM\)/);
assert.match(airCode,/smoothstep\(450\.,1000\.,distanceM\)/);
assert.doesNotMatch(airCode,/uNow|uWind|uCloudDrift/);
assert.match(EVENING,/vec2 path = airColumn\(d,world\.y\);/);
const airPath = (d,y,eye=y,legacy=false) => {
  const mean=(b,s)=>Math.abs(y-eye)<.5
    ? smooth(b,b+s,WATER_LEVEL+Math.abs((y+eye)*.5-WATER_LEVEL))
    : THREE.MathUtils.clamp((integral(y,b,s)-integral(eye,b,s))/(y-eye),0,1);
  const upper=mean(15,58), floor=mean(2,23);
  const low = .24+.21*smooth(8,88,d);
  const day=u.uClearDay.value, dusk=u.uDusk.value;
  const dry=Math.max(.001,day+dusk);
  const noon=legacy ? 0 : day*(1-smooth(.04*dry,.23*dry,dusk))*(1-smooth(450,1000,d));
  const open=smooth(32,116,d);
  const clear=(low*(1-.16*open)+.19*smooth(132,620,d))*(1-.15*upper*open);
  const ambient=low+(1-low)*smooth(82,308,d);
  const density=1-day+(day-noon)*ambient+noon*clear;
  const high = 1-.54*upper*smooth(0,200,d);
  const valley = u.uValleyMist.value.x*(1-floor)*smooth(5,60,d);
  const column=u.uHighland.value ? high*density+valley : 1;
  const before=d*column, remaining=Math.max(0,before-32);
  const sunset=legacy||!u.uHighland.value ? 0 : smooth(.26,.91,dusk)*(1-smooth(450,1000,d));
  const optical=before-sunset*.90*remaining*(remaining/(30+remaining));
  return {T:.03+.97*Math.exp(-u.uAirK.value*optical),blue:noon*open*(.72+.28*upper)};
};
const fog=(d,y)=>1-airPath(d,y).T;
const samples = [];
for (const [weather,time] of [
  ['clear','day'],['sunset','day'],['rain','day'],['snow','day'],
  ['storm','day'],['clear','night'],['storm','night'],
]) {
  const state = look(weather,time);
  air.applyLook(state);
  applyPainterlySkyLook(sky,state);
  close(sky.uniforms.uSunDir.value.distanceTo(u.uSun.value),0);
  for (const y of [0,13,30,50,73,120]) {
    let previous = 0;
    for (let d=1; d<=1100; ++d) {
      const next = fog(d,y);
      assert.ok(next > previous && next < 1);
      const former=1-airPath(d,y,y,true).T;
      if (weather==='sunset' && d<1000) {
        assert.ok(next<=former+1e-9);
        if (d <= 15) close(next,former);
        if (d===250 && y<16) assert.ok(former-next>.25);
        if (d===200 && y===0) assert.ok(next>.19 && next<.33, 'sunset harbour visibility '+next);
        if (d===245 && y===73) {
          const ridge = 1-airPath(d,y,4).T;
          assert.ok(ridge>next && ridge<.32,'sunset ridge visibility '+ridge);
        }
      } else if (weather!=='clear'||time!=='day'||d<=32||d>=1000) close(next,former);
      previous = next;
    }
  }
  assert.ok(fog(200,0)>fog(200,15) && fog(200,15)>fog(200,73));
  samples.push([weather,time,...[0,15,73].map(y=>+fog(200,y).toFixed(4))]);
}

// Compare actual dome uniforms with the world clock, including partially
// cloudy belts. A clear dawn and noon have identical cloud coverage.
let clockCases = 0;
const palettes = {dawn:['ffd6ac','426eb2'],day:['bceaff','3478d0'],dusk:['e88446','344b88']};
for (const time of ['dawn','day','dusk','night']) {
  const clearSun = look('clear',time).sunDir;
  for (const [weather,weight] of [
    ['clear',0],['sunset',1],['rain',.5],['rain',1],['snow',1],['storm',.5],['storm',1],
  ]) {
    const state = regionalLook('light','start',{weather,weight},time);
    air.applyLook(state);
    applyPainterlySkyLook(sky,state);
    close(sky.uniforms.uSunDir.value.distanceTo(u.uSun.value),0);
    close(u.uSun.value.length(),1);
    if (time !== 'day') close(clearSun.distanceTo(u.uSun.value),0);
    if (weather === 'clear' && palettes[time]) {
      assert.deepEqual(['uHorizon','uZenith'].map(k=>sky.uniforms[k].value.getHexString()),palettes[time]);
    }
    close(sky.uniforms.uMoonlight.value,Number(time === 'night'));
    assert.ok(sky.uniforms.uLayers.value.equals(state.cloudLayers));
    assert.ok(fog(200,0) > fog(200,73) && fog(200,0) < .97);
    for (const d of [20,90,200,320,450,1000]) {
      const folded=2*WATER_LEVEL-18;
      close(airPath(d,WATER_LEVEL,18).T,airPath(d,WATER_LEVEL,folded).T);
      close(airPath(d,WATER_LEVEL-1e-5,18).T,airPath(d,WATER_LEVEL+1e-5,18).T,1e-6);
      if (time!=='day') {
        const before=airPath(d,18,18,true).T, now=airPath(d,18).T;
        if (u.uDusk.value<=.26 || d<=20 || d>=1000) close(now,before);
        else assert.ok(now>=before-1e-9);
      }
    }
    ++clockCases;
  }
}

// Use world-space lines of sight from the meadow and high city. Check
// contrast in linear light before bloom and display conversion.
air.applyLook(look('clear','day'));
const round=n=>+n.toFixed(5);
const transmission=[20,50,100,150,200,250,320,450].map(d=>{
  const t=[0,100].flatMap(y=>[true,false].map(old=>airPath(d,y,y,old).T));
  assert.ok(t[1]>=t[0]-1e-9 && t[3]>=t[2]-1e-9);
  if (d===450) assert.ok(t[1]<.5 && t[3]<.8);
  return [d,...t.map(round)];
});
const scatter=(mu,blue)=>{
  const haze=u.uHaze.value, rim=u.uHazeSun.value, f=.6*mu**3;
  const cool=haze.clone().multiply(new THREE.Color(.64,.73,.89));
  const warm=rim.clone().multiply(new THREE.Color(1,.87,.74));
  return haze.clone().lerp(rim,f).lerp(cool.lerp(warm,f*mu*mu),blue);
};
const luma=c=>.2126*c.r+.7152*c.g+.0722*c.b;
const lines=[];
for (const [name,a,b] of [
  ['city',[804,169,119],[741,74,-98]],
  ['meadow',[-52,7.3,-16],[-200.2,62.8,-197.1]],
  ['ridge',[-52,7.3,-16],[-361,69.1,-268.5]],
]) {
  const ray=new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const d=ray.length(), mu=Math.max(0,ray.normalize().dot(u.uSun.value));
  const pair=[true,false].map(old=>{
    const {T,blue}=airPath(d,b[1],a[1],old);
    const veil=luma(scatter(mu,blue))*(1-T);
    const contrast=(.6-.04)*T/((.6+.04)*T+2*veil);
    return {T:round(T),veil:round(veil),contrast:round(contrast)};
  });
  assert.ok(pair[1].T-pair[0].T>.12 && pair[1].veil<pair[0].veil*.62);
  assert.ok(pair[1].contrast>pair[0].contrast*1.25);
  lines.push({name,d:round(d),before:pair[0],after:pair[1]});
}
for (const blue of [0,.5,1]) {
  const cold=scatter(0,blue), warm=scatter(1,blue);
  assert.ok(cold.b>cold.g && cold.g>cold.r && warm.r>cold.r && warm.b<cold.b);
  for (let i=0;i<=64;i++) assert.ok(scatter(i/64,blue).toArray().every(v=>v>=0 && v<=1));
}

// Inspect just the water shader. Roads use their own material elsewhere.
const terrain = readFileSync(new URL('world/render/macroTerrain.ts',src),'utf8');
const water = terrain.slice(terrain.indexOf('this.waterMat = new THREE.ShaderMaterial'),
  terrain.indexOf('const waterMesh = new THREE.Mesh'));
assert.match(water,/surface = airWithReflection\(surface,vWorldPos,reflection\)/);
assert.equal(water.match(/col = air\(col,vWorldPos\)/g)?.length,1);
assert.match(water,/scatterHarborAir\(col,/);
assert.doesNotMatch(water,/hFog|uFogDensity|uFogColor/);

// A real stop is distinct from a reversal or a long paused frame.
air.applyLook(look('storm','night'));
const drift = u.uCloudDrift.value, before = drift.clone();
setWorldWind(-1,0,1.8,.7);
air.tick(0);
air.tick(.125);
air.tick(.125);
close(drift.x-before.x,-.125*1.7*1.8);
close(drift.y,before.y);
close(u.uWind.value.z,1.8);
const moved = drift.clone();
setWorldWind(0,0,0);
air.tick(.225);
close(drift.distanceTo(moved),0);
air.setInterior(new THREE.DirectionalLight());
setWorldWind(0,1,1);
air.tick(.325);
close(drift.distanceTo(moved),0);
assert.equal(u.uValleyMist.value.lengthSq(),0);
air.setDischarge(new THREE.Vector3(10,20,30),1);
assert.equal(u.uStormArc.value.w,0);
air.setInterior(null);
air.tick(1000);
close(drift.y-moved.y,.25*1.7);
assert.equal(u.uSquall.value,1);
assert.equal(sky.uniforms.uCloudDrift.value,drift);

// Step the actual scene hook. App and OS pauses must both preserve phase,
// even if materials are attached or the user resumes minutes later.
const perf = globalThis.performance;
const bindings = Object.entries(u).map(([name,ref])=>[name,ref,ref.value]);
const scene = new THREE.Group();
let now = 10000, osReduced = false;
const advance = ms => { now += ms; patchPainterlyAir(scene); };
try {
  globalThis.performance = {now:()=>now};
  globalThis.window = {matchMedia:()=>({matches:osReduced})};
  resetPainterlyScene();
  setWorldWind(1,0,1.8,.4);
  advance(0);
  for (const control of [setPainterlyReducedMotion,value=>{osReduced=value;}]) {
    advance(100);
    const phase = u.uNow.value, paused = drift.clone();
    close(drift.x,phase*1.7*1.8);
    control(true);
    advance(60000);
    patchPainterlyAir(scene,true);
    control(false);
    advance(60000);
    close(u.uNow.value,phase);
    close(drift.distanceTo(paused),0);
  }
  close(u.uNow.value,.2);
  close(drift.x,.612);
  air.applyLook(look('storm','night'));
  air.setDischarge(new THREE.Vector3(10,20,30),.92);
  setGroundMotion(2,3,1,.8,2,3);
  air.field.step(new THREE.Vector3(2,0,3),3,.2,.02,false);
  u.uWetnessAmount.value = .8;
  assert.ok(u.uStrokes.value.some(r=>r.w>0));
  close(u.uStormArc.value.w,.92);
  setPainterlyReducedMotion(true);
  resetPainterlyScene();
  for (const [name,ref,value] of bindings) {
    assert.equal(worldUniforms()[name],ref);
    if (typeof value === 'object') assert.equal(ref.value,value);
  }
  for (const k of ['uStormArc','uCloudDrift','uGroundMotion','uGroundOrigin']) close(u[k].value.lengthSq(),0);
  for (const k of ['uNow','uWetnessAmount','uFrost','uSquall','uDusk','uNight']) close(u[k].value,0);
  for (const v of [u.uFoot.value,u.uTrail.value,...u.uStrokes.value,u.uWind.value]) close(v.w,0);
  close(u.uWind.value.z,0);
  close(u.uWind.value.length(),1);
  close(u.uClearDay.value,1);
  advance(60000);
  close(u.uNow.value,0);
  advance(100);
  close(u.uNow.value,.1);
  air.setInterior(new THREE.DirectionalLight());
  resetPainterlyScene();
  close(u.uHighland.value,1);
  close(u.uClearDay.value,1);
} finally {
  globalThis.performance = perf;
  delete globalThis.window;
  resetPainterlyScene();
}

sky.dispose();
console.log(JSON.stringify({filled,lips,core,up,down,worst,fogAt200m:samples,clockCases,bindings:bindings.length,
  transmissionColumns:['distanceM','seaBefore','seaAfter','ridgeBefore','ridgeAfter'],transmission,lines}));
