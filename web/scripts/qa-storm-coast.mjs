// From web: node --single-threaded --experimental-transform-types scripts/qa-storm-coast.mjs
// Exact coastal terrain knots and water geometry. No renderer or GPU.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';

const src=new URL('../src/',import.meta.url);
registerHooks({ resolve(id,context,next) {
  if (id.startsWith('@/') || (id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
    const url=id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname+='.ts';
    if (existsSync(url)) return {url:url.href,shortCircuit:true,
      ...(url.pathname.endsWith('.json') ? {importAttributes:{type:'json'}} : {})};
  }
  return next(id,context);
}});
const load=name=>import('../src/world/render/'+name+'.ts');
const { WORLD_ISLANDS }=await load('../graph/worldContent');
const { GroundTravelController }=await load('GroundTravelController');
const { WeatherSystem }=await load('WeatherSystem');
const { painterlyAir }=await load('painterly/air');
const { worldUniforms,sampleWorldWind }=await load('painterly/worldUniforms');
const { CLOCKS,RegionalSky,weatherAt,STORM_REEF }=await load('regionalSky');
const { lerpLook,lookDistance }=await load('look');
const { MacroContinentTerrain,continentAxes,sampleContinentHeight:h,WATER_LEVEL:level }=await load('macroTerrain');
const { axisLookup,gridSampler }=await load('terrainSampler');
const { terrainGrid }=await load('terrainGrid');
const { cutDeckHeight }=await load('terrainRelief');
const { TERRAIN_CX:cx,TERRAIN_W:w,TERRAIN_D:d }=await load('terrainAtlas');
const { bayDepth,refineStormBay,SWELL_BANDS,MAX_SWELL }=await load('stormSea');
const { createStormSurf }=await load('stormSurf');
const { clamp,smoothstep }=T.MathUtils;

// Retain both original deck cuts and the atlas quantisation before bilinear filtering.
const decks=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({x,z,ceiling:h(x,z)+.32}));
const visual=(x,z)=>Math.fround(cutDeckHeight(x,z,h(x,z),decks));
const bytes=new Uint8Array(512*512*4);
for (let j=200;j<288;j++) for (let i=80;i<174;i++) {
  const q=Math.round(clamp((visual((i/511-.5)*w+cx,(j/511-.5)*d)+10)/185,0,1)*65535);
  const offset=(j*512+i)*4;
  bytes[offset]=q>>8; bytes[offset+1]=q&255;
}
const atlasDepth=bayDepth(new T.DataTexture(bytes,512,512),-10,175);

function shore(compact) {
  const axes=continentAxes(compact);
  const xs=axes.xs.filter(x=>x>=-360 && x<=-53), zs=axes.zs.filter(z=>z>=-159 && z<=95);
  const {xyz}=terrainGrid(xs,zs,undefined,visual);
  const p=new T.BufferAttribute(xyz,3);
  const gx=axisLookup(xs.length-1,i=>p.getX(i)), gz=axisLookup(zs.length-1,i=>p.getZ(i*xs.length));
  const bed=gridSampler(xs.length-1,zs.length-1,p,h);
  const depth=(x,z)=>{
    assert.ok(x>=-349 && x<=-65 && z>=-146 && z<=80);
    return Math.min(atlasDepth(x,z),level-bed(x,z));
  };

  // Walk exactly the grid cells under a sight line and test both actual faces.
  const ray=new T.Ray(), hit=new T.Vector3();
  const [a,b,c,e]=Array.from({length:4},()=>new T.Vector3());
  function visible(eye,target) {
    ray.origin.copy(eye);
    const end=ray.direction.subVectors(target,eye).length();
    ray.direction.normalize();
    const {x:dx,z:dz}=ray.direction;
    let i=gx.cell(eye.x),j=gz.cell(eye.z);
    for (;;) {
      const id=i+j*xs.length;
      a.fromBufferAttribute(p,id); b.fromBufferAttribute(p,id+xs.length);
      c.fromBufferAttribute(p,id+1); e.fromBufferAttribute(p,id+xs.length+1);
      if ((ray.intersectTriangle(a,b,c,false,hit) && hit.distanceTo(eye)<end) ||
          (ray.intersectTriangle(b,e,c,false,hit) && hit.distanceTo(eye)<end)) return false;
      const tx=dx ? ((dx>0?c.x:a.x)-eye.x)/dx : Infinity;
      const tz=dz ? ((dz>0?b.z:a.z)-eye.z)/dz : Infinity;
      if (Math.min(tx,tz)>=end) return true;
      if (tx<=tz) i+=Math.sign(dx);
      if (tz<=tx) j+=Math.sign(dz);
      assert.ok(i>=0 && i<xs.length-1 && j>=0 && j<zs.length-1);
    }
  }
  return {bed,depth,visible};
}

for (const [x,z,expected] of [[-120,7,'sunset'],[-168,133,'sunset'],[-199,-7,'clear'],[-272,11,'clear'],
  [469,-105,'storm'],[541,-190,'storm'],[164,121,'rain'],[-57,94,'snow']]) {
  assert.equal(weatherAt(x,z).weather,expected);
}
const climate=new RegionalSky('dawn');
assert.equal(climate.look('light','start').cloudLayers.x,.23);
climate.move(-120,7); climate.time='day';
assert.equal(climate.look('light','start').cloudLayers.x,1);
const forced=new RegionalSky('day','storm');
assert.equal(forced.move(-120,7),false);
assert.equal(forced.look('light','start').cloudLayers.w,1);
const [rx,rz,wide,deep]=STORM_REEF;
const core=Math.sqrt(.41);
assert.ok(rx-wide*core>=-277 && rx+wide*core<=-165 && rz-deep*core>=-102 && rz+deep*core<=44);
const weights=new Set();
for (let z=rz+deep;z>=rz;z-=.25) weights.add(weatherAt(rx,z).weight);
assert.equal(weights.size,41);

// Only input listeners and the optional lantern gradient need DOM stubs.
globalThis.window={addEventListener(){},removeEventListener(){}};
globalThis.document={createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};
const compact=process.argv.includes('--compact');
const {bed,depth,visible}=shore(compact);
const camera=new T.PerspectiveCamera(49,16/9,.1,650);
const walker=new GroundTravelController({camera,domElement:window,reduceMotion:false,visibleGround:bed});
assert.ok(walker.restoreGroundPosition(-189,-76.5,Math.atan2(63,-72.5)));
walker.setCameraView(.24,5.3);
camera.updateMatrixWorld(true);
const eye=camera.position,feet=walker.getPlayerPosition();
assert.ok(feet.y>level+5 && climate.move(feet.x,feet.z));
assert.equal(climate.current.weather,'storm');
assert.equal(climate.current.weight,1);
const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
const atSea=new T.Vector3(-252,level,-4);
assert.ok(depth(atSea.x,atSea.z)>3.8 && frustum.containsPoint(atSea) && visible(eye,atSea));
assert.ok(!visible(eye,new T.Vector3(feet.x,level,feet.z)));

const air=painterlyAir(),field=worldUniforms();
const weather=new WeatherSystem(climate.look('light','start'),false,compact,false);
const water=new T.PlaneGeometry(w,d,Math.ceil(w/9),Math.ceil(d/9)).rotateX(-Math.PI/2);
const calm=water.index.count;
const selectSwell=refineStormBay(water,depth);
const travel=new T.Vector2();
const uniforms={...field,uSeaTravel:{value:travel},uTime:{value:0},uWaterLevel:{value:level}};
const surf=createStormSurf(depth,uniforms);
const terrain=Object.assign(Object.create(MacroContinentTerrain.prototype),{
  waterMat:{uniforms},seaTravel:travel,selectSwell,surf,clock:0,reduceMotion:false,
});
const spray=surf.getObjectByName('storm-breaking-spray');
assert.equal(surf.children.length,2);
for(const mesh of surf.children) for(const key of ['uSquall','uSeaTravel','uStormArc','uWind']) {
  assert.equal(mesh.material.uniforms[key],uniforms[key]);
}
const anchors=spray.geometry.attributes.aAnchor;
let legacy=0,extra=0,visibleExtra=0;
for(let i=0;i<anchors.count;i+=7) {
  const x=anchors.getX(i),z=anchors.getY(i),wet=depth(x,z);
  assert.ok(wet>.37 && wet<2.11);
  const cell=(x+309)/2.7;
  if (Math.abs(cell-Math.round(cell))<.001) {
    assert.equal(extra,0);
    ++legacy;
  } else {
    assert.equal(weatherAt(x,z).weight,1);
    assert.ok(depth(x+2*anchors.getZ(i),z+2*anchors.getW(i))<-.079);
    const p=new T.Vector3(x,level+1,z);
    if (frustum.containsPoint(p) && visible(eye,p)) ++visibleExtra;
    ++extra;
  }
}
assert.ok(extra>0 && visibleExtra>0);

const delta=1/60;
const wind=new T.Vector3();
let maxWindError=0,peak=0,softPeak=0;
function frame(reduced=false,position=eye) {
  const before=travel.clone(),time=terrain.clock;
  const pulse=weather.update(delta,position);
  air.setDischarge(weather.lightningSource,pulse);
  terrain.update(delta,position);
  if (reduced) {
    softPeak=Math.max(softPeak,pulse);
    assert.ok(travel.equals(before) && terrain.clock===time);
  } else {
    peak=Math.max(peak,pulse);
    sampleWorldWind(wind);
    maxWindError=Math.max(maxWindError,Math.abs((travel.x-before.x)/(2.7*delta)-wind.x),
      Math.abs((travel.y-before.y)/(2.7*delta)-wind.z));
  }
}
for (const {key} of CLOCKS) {
  climate.time=key;
  const look=climate.look('light','start');
  assert.equal(look.moonlight,Number(key==='night'));
  air.applyLook(look); weather.applyLook(look,true);
  frame();
  assert.ok(surf.visible && water.drawRange.count>calm && field.uSquall.value===1);
  const strike=weather.lightningBolts[weather.lightningActiveIdx];
  assert.equal(strike.group.name,'offshore-discharge');
  assert.equal(strike.x,atSea.x); assert.equal(strike.z,atSea.z);
  assert.ok(strike.group.visible && field.uStormArc.value.w>.99);
}

// Inspect only vertices in the selected draw range which have real deep-water support.
const ids=water.index.array,vertices=new Set();
const {position,aShoal}=water.attributes;
for (let i=water.drawRange.start;i<water.drawRange.start+water.drawRange.count;++i) {
  const index=ids[i];
  if (aShoal.getX(index)!==1) continue;
  const x=position.getX(index)+cx,z=position.getZ(index);
  if (x>=-277 && x<=-165 && z>=-102 && z<=-22) vertices.add(index);
}
assert.ok(vertices.size>0);
const bands=SWELL_BANDS.map(([kx,kz,a,q,phase])=>[kx,kz,a,q,phase,+(.36*Math.sqrt(9.81*Math.hypot(kx,kz))).toFixed(6)]);
let low=0,high=0,whiteFrames=0;
for (let tick=0;tick<180;++tick) {
  frame();
  if (tick%10) continue;
  const {x:wx,y:wz,z:speed}=field.uWind.value;
  const energy=.64+.18*speed, t=terrain.clock;
  let white=false;
  for (const id of vertices) {
    const x=position.getX(id)+cx,z=position.getZ(id);
    let height=0,slope=0;
    for (const [kx,kz,a,q,offset,omega] of bands) {
      const phase=(x-travel.x)*kx+(z-travel.y)*kz+offset-omega*t, c=Math.cos(phase);
      height+=energy*a*(c+q*(2*c*c-1));
      slope-=energy*a*Math.sin(phase)*(1+4*q*c)*(kx*wx+kz*wz);
    }
    assert.ok(Math.abs(height)+.03528<MAX_SWELL);
    // For any wave noise in [0,1], even the darkest foam has this lower bound.
    const minWhite=.29*energy*smoothstep(height+.74*slope-.32,.46,1.46);
    if (height<high && height>low && (white || minWhite<.2)) continue;
    const ripple=.49*(.038*Math.sin(.052*x+.174*z-.83*t)+.022*Math.sin(-.154*x+.116*z-1.03*t)
      +.012*Math.sin(.238*x+.051*z-1.27*t));
    const p=new T.Vector3(x,level+height+ripple,z);
    if (!frustum.containsPoint(p) || !visible(eye,p)) continue;
    low=Math.min(low,height); high=Math.max(high,height);
    if (minWhite>=.2) white=true;
  }
  whiteFrames+=Number(white);
}
assert.ok(high-low>3.5 && whiteFrames>0 && peak>.99 && maxWindError<1e-9);
terrain.setReduceMotion(true); weather.setReduceMotion(true);
weather.applyLook(climate.look('light','start'),true);
for(let i=0;i<90;++i) frame(true);
assert.ok(softPeak>.1 && softPeak<=.12);
for(const [x,z] of [[-120,7],[0,0],[164,121],[-57,94]]) {
  climate.move(x,z);
  const look=climate.look('light','start');
  air.applyLook(look); weather.applyLook(look,true);
  frame(true);
  assert.ok(!surf.visible && water.drawRange.count===calm && water.drawRange.start===0);
}
// Fly out from the sheltered island, pause above the rock, then leave.
// Poll the real district weights at 4 Hz and let the sky catch up at 60 Hz.
const route=new RegionalSky('day'),current=route.look('light','start');
const start=new T.Vector3(-199,12,-7),traveller=start.clone();
let target=route.look('light','start'),pulse=0;
weather.setReduceMotion(false); terrain.setReduceMotion(false);
weather.applyLook(current,true); air.applyLook(current);
for (let tick=0;tick<840;++tick) {
  const k=clamp(Math.min(tick,480-tick)/120,0,1);
  traveller.lerpVectors(start,eye,k);
  if (tick%15===0 && route.move(traveller.x,traveller.z)) {
    target=route.look('light','start');
    weather.applyLook(target);
  }
  if (lookDistance(current,target)>.008) {
    lerpLook(current,target,delta*1.65);
    if (lookDistance(current,target)<=.008) lerpLook(current,target,1);
    weather.applyLook(current);
    air.applyLook(current);
  }
  frame(false,traveller);
  pulse=Math.max(pulse,field.uStormArc.value.w);
  if (tick===345) assert.ok(surf.visible && field.uSquall.value>.99);
}
assert.ok(pulse>.25 && field.uSquall.value===0 && !surf.visible && water.drawRange.count===calm);
weather.dispose();
walker.dispose();
console.log(JSON.stringify({compact,legacy,extra,visibleExtra,low,high,whiteFrames,maxWindError,peak,softPeak,pulse}));
