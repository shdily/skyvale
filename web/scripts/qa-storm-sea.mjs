// CPU-only. node --single-threaded web/scripts/qa-storm-sea.mjs [--desktop]
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.env.GOMAXPROCS = '1';
const web = fileURLToPath(new URL('../',import.meta.url));
const source = [
  "export * as T from 'three'",
  "export { WeatherSystem } from './src/world/render/WeatherSystem'",
  "export { MacroContinentTerrain, WATER_LEVEL, sampleContinentHeight } from './src/world/render/macroTerrain'",
  "export { painterlyAir } from './src/world/render/painterly/air'",
  "export { worldUniforms, sampleWorldWind } from './src/world/render/painterly/worldUniforms'",
  "export { computeLook, WEATHER_PRESETS } from './src/world/render/look'",
  "export { ReflectionWindow } from './src/world/render/reflectionWindow'",
  "export { terrainSampler } from './src/world/render/terrainSampler'",
  "export * from './src/world/render/stormSea'",
].join('\n');
const bundle = await build({
  stdin: { contents:source, resolveDir:web, loader:'ts' },
  platform:'node', format:'esm', bundle:true, write:false,
});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const { T, WATER_LEVEL:level, worldUniforms, sampleWorldWind, MAX_SWELL, SWELL_BANDS } = api;
const air = api.painterlyAir(), field = worldUniforms(), wind = new T.Vector3();
const eye = new T.Vector3(-189,7.35,-76.5);
// No canvas, render context or browser is created. The lantern constructor
// only needs the radial gradient API to populate a shared glow texture.
globalThis.document = {createElement: () => ({getContext: () => ({
  createRadialGradient: () => ({addColorStop(){}}), fillRect(){},
})})};
const look = id => api.computeLook('light','start',id);
const weather = new api.WeatherSystem(look('clear'),false,false,false);
const handheld = new api.WeatherSystem(look('storm'),false,true,false);
assert.equal(handheld.rainMesh.count,weather.rainMesh.count);
assert.ok(handheld.update(1/60,eye)>.99);
assert.equal(handheld.lightningBolts[handheld.lightningActiveIdx].x,-252);
for (const system of [weather,handheld]) {
  const bolts = system.lightningBolts;
  assert.equal(bolts.length,8);
  assert.equal(new Set(bolts.map(b=>b.group.children[0].geometry)).size,5);
  for (const bolt of bolts) {
    assert.equal(bolt.group.children.reduce((n,m)=>n+m.geometry.index.count/3,0),7680);
    if (bolt.group.name==='offshore-discharge') {
      assert.ok(api.sampleContinentHeight(bolt.x-3,bolt.z+2)<level);
      assert.ok(Math.abs(bolt.origin.y-level-158)<1e-6);
    }
  }
}
handheld.dispose();
delete globalThis.document;
const compact = !process.argv.includes('--desktop');
const terrain = new api.MacroContinentTerrain(look('clear'),false,compact,false);
const water = terrain.group.getObjectByName('continent-water');
const geometry = water.geometry, uniforms=water.material.uniforms;
const surf = water.getObjectByName('storm-surf');
for (const name of ['uWind','uSquall','uStormArc','uWetnessAmount']) assert.equal(uniforms[name],field[name]);
function checkBindings(material) {
  for(const code of [material.vertexShader,material.fragmentShader]) {
    const names = new Set();
    for (const match of code.matchAll(/\buniform\s+\w+\s+([^;]+);/g)) {
      for(const param of match[1].split(',')) {
        const name = param.trim().split('[')[0];
        assert.ok(!names.has(name),'Duplicate uniform '+name);
        assert.ok(name in material.uniforms,'Missing binding '+name);
        names.add(name);
      }
    }
    for(const [name] of code.matchAll(/\bu[A-Z]\w*/g)) assert.ok(names.has(name),'Undeclared '+name);
  }
}
checkBindings(water.material);
surf.children.forEach(mesh=>checkBindings(mesh.material));
checkBindings(weather.rainMat);
checkBindings(weather.snowFineMat);
const rain = weather.rainMesh, travel = weather.travel;
assert.equal(rain.material.uniforms.uWind,field.uWind);
assert.equal(rain.material.uniforms.uStormArc,field.uStormArc);
assert.equal(weather.snowFineMat.uniforms.uWind,field.uWind);
const dt = 1/60;
let maxWindError=0, minStorm=2, maxStorm=0, peak=0, reducedPeak=0, ticks=0;
let seaWindError=0;
const strikes = new Set();
for (const {id} of api.WEATHER_PRESETS) {
  weather.setWeather(id,true);
  weather.applyLook(look(id));
  terrain.applyLook(look(id));
  for (let i=0; i<1200; ++i) {
    const dx=travel.x, dz=travel.y;
    const beforeX=terrain.seaTravel.x, beforeZ=terrain.seaTravel.y;
    const flash = weather.update(dt,eye);
    air.setDischarge(weather.lightningSource,flash);
    terrain.update(dt,eye);
    air.tick(++ticks*dt);
    sampleWorldWind(wind);
    seaWindError = Math.max(seaWindError,Math.abs((terrain.seaTravel.x-beforeX)/(2.7*dt)-wind.x),
      Math.abs((terrain.seaTravel.y-beforeZ)/(2.7*dt)-wind.z));
    assert.equal(surf.visible,id==='storm');
    maxWindError = Math.max(maxWindError,
      Math.abs((travel.x-dx)/(9.4*dt)-wind.x), Math.abs((travel.y-dz)/(9.4*dt)-wind.z));
    assert.ok(field.uWind.value.w>=0 && field.uWind.value.w<=1);
    assert.equal(field.uStormArc.value.w,flash);
    if (id !== 'storm') { assert.equal(flash,0); continue; }
    minStorm=Math.min(minStorm,wind.length());
    maxStorm=Math.max(maxStorm,wind.length());
    peak=Math.max(peak,flash);
    if (flash>.04) {
      const bolt = weather.lightningBolts[weather.lightningActiveIdx];
      assert.ok(api.sampleContinentHeight(bolt.x,bolt.z)<level);
      assert.equal(bolt.group.children.length,2);
      assert.equal(weather.lightningBolts.filter(b=>b.group.visible).length,1);
      assert.ok(Math.abs(weather.lightningDirection.length()-1)<1e-10);
      assert.ok(weather.lightningSource.distanceTo(eye)<250);
      strikes.add(weather.lightningActiveIdx);
    }
  }
}
assert.ok(peak>.99 && minStorm>=1.62 && maxStorm<=1.98 && strikes.size>=2);
const previous=weather.travel.clone(), seaBefore=terrain.seaTravel.clone();
weather.setWeather('rain',true);
weather.applyLook(look('rain'));
terrain.applyLook(look('rain'));
weather.update(dt,eye);
terrain.update(dt,eye);
assert.ok(previous.distanceTo(weather.travel)<=2*9.4*dt);
assert.ok(seaBefore.distanceTo(terrain.seaTravel)<=2*2.7*dt);
assert.ok(maxWindError<1e-9 && seaWindError<1e-9);
weather.setReduceMotion(true);
weather.setWeather('storm',true);
terrain.setReduceMotion(true);
const stopped=terrain.seaTravel.clone();
terrain.update(1,eye);
assert.ok(stopped.equals(terrain.seaTravel));
terrain.setReduceMotion(false);
for (let i=0;i<480;++i) reducedPeak=Math.max(reducedPeak,weather.update(dt,eye));
assert.ok(reducedPeak<=.12 && reducedPeak>.1);
air.setInterior(new T.DirectionalLight());
air.setDischarge(weather.lightningSource,1);
assert.equal(weather.update(dt,eye)+sampleWorldWind(wind).length()+field.uStormArc.value.w,0);
air.setInterior(null);

// Check both immutable index ranges for cracks, winding and overlap.
const texture = uniforms.uDataTex.value;
const depth = api.bayDepth(texture,-10,175);
const bed = api.terrainSampler(terrain.group.children.find(mesh=>mesh.geometry?.attributes.aCoast).geometry,api.sampleContinentHeight);
assert.ok(depth(-252,-4)>3.8 && depth(eye.x,eye.z)<0);
for (let i=0;i<104;++i) {
  const sample=eye.clone().lerp(new T.Vector3(-252,level,-4),i/104);
  assert.ok(sample.y-bed(sample.x,sample.z)>1);
}
for(const b of weather.lightningBolts.filter(b=>b.group.name==='offshore-discharge')) {
  assert.ok(Math.min(depth(b.x-3,b.z+2),level-bed(b.x-3,b.z+2))>1);
}
function topology(storm) {
  terrain.applyLook(look(storm ? 'storm' : 'clear'));
  terrain.update(dt,eye);
  const {start,count}=geometry.drawRange, ids=geometry.index.array, p=geometry.attributes.position;
  const edges=new Map();
  function edge(a,b) {
    const id=Math.min(a,b)*p.count+Math.max(a,b);
    edges.set(id,(edges.get(id)??0)+1);
  }
  let area=0;
  for (let i=start;i<start+count;i+=3) {
    const a=ids[i], b=ids[i+1], c=ids[i+2];
    const cross=(p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))-(p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a));
    assert.ok(cross>0);
    area+=cross*.5;
    edge(a,b); edge(b,c); edge(c,a);
  }
  let open=0;
  for (const n of edges.values()) { assert.ok(n===1 || n===2); if(n===1) ++open; }
  assert.equal(open,2*(geometry.parameters.widthSegments+geometry.parameters.heightSegments));
  assert.ok(Math.abs(area-geometry.parameters.width*geometry.parameters.height)<.01);
  return count/3;
}
const calmFaces=topology(false), stormFaces=topology(true);
const jets=surf.getObjectByName('storm-breaking-spray');
const anchors=jets.geometry.attributes.aAnchor;
assert.ok(anchors.count>0 && surf.children.length===2);
for (let i=0;i<anchors.count;i++) {
  const x=anchors.getX(i),z=anchors.getY(i);
  const d=Math.min(depth(x,z),level-bed(x,z));
  assert.ok(d>.37 && d<2.11);
}
let low=0, high=0;
for(let t=0;t<60;t+=.05) {
  const x=-252-t*3.84, z=-4-t*2.98;
  let y=0;
  for(const [kx,kz,amplitude,sharp,phase] of SWELL_BANDS) {
    const c=Math.cos(x*kx+z*kz+phase-.36*Math.sqrt(9.81*Math.hypot(kx,kz))*t);
    y+=amplitude*(c+sharp*(2*c*c-1));
  }
  assert.ok(Math.abs(y)+.03528<MAX_SWELL);
  low=Math.min(low,y); high=Math.max(high,y);
}
assert.ok(high-low>3.5);
const camera=new T.PerspectiveCamera(60,16/9,.1,400),frustum=new T.Frustum(),vp=new T.Matrix4();
camera.position.set(-210,level+2,-6);
const crop=new api.ReflectionWindow(), cell=[{left:-265.4,right:-225.4,front:-16.4,back:23.6}];
let missed=0, visible=0, oldMissed=0;
for(let angle=-45;angle<=60;angle+=.5) {
  camera.lookAt(-211,camera.position.y+Math.tan(angle*Math.PI/180),-6);
  camera.updateMatrixWorld(true);
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  if(!frustum.containsPoint(new T.Vector3(-227,level+2.5,-6)))continue;
  ++visible;
  crop.begin(camera,level);
  if (!crop.include(cell,.017))++oldMissed;
  crop.begin(camera,level);
  if (!crop.include(cell,.017,MAX_SWELL))++missed;
}
assert.ok(visible>0 && oldMissed>0 && missed===0);
weather.dispose();
terrain.dispose();
console.log(JSON.stringify({compact,ticks,maxWindError,seaWindError,minStorm,maxStorm,peak,reducedPeak,strikes:strikes.size,
  calmFaces,stormFaces,spray:anchors.count,low,high,visible,oldMissed,missed}));
