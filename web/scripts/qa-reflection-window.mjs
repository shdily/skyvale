// CPU only. node --single-threaded --experimental-transform-types scripts/qa-reflection-window.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

// Resolve the app's extensionless TS imports in memory, without a build.
registerHooks({resolve(spec, context, next) {
  if (spec.startsWith('.') && !spec.endsWith('.js') && context.parentURL?.includes('/src/')) {
    const file = new URL(spec+'.ts',context.parentURL);
    if (existsSync(file)) return next(file.href,context);
  }
  return next(spec,context);
}});
const { ReflectionWindow } = await import('../src/world/render/reflectionWindow.ts');
const { MAX_SWELL } = await import('../src/world/render/stormSea.ts');
const { WATER_LEVEL:level } = await import('../src/world/render/waterLevel.ts');
const { smoothstep, clamp, degToRad } = T.MathUtils;

// Independently bound the AA envelope in creekWash, including the hollow,
// arbitrary pixel widths and the largest drop. These two fades can overlap.
let peak = 0;
for (let i=0; i<=1000; ++i) for (const px of [.006,.032,.034,.10,.20,.29,1,4]) {
  const age=i/1000, radius=.012+.30*age;
  const crest=(radius+.009+px)*Math.min(1,.032/px);
  const hollow=(radius-.024+.012+px)*Math.min(1,.034/px);
  peak=Math.max(peak,Math.max(crest,hollow)*(1-smoothstep(age,.14,.96)));
}
assert.ok(peak < .17);

// Use Three's own reflected texture matrix as the independent projection
// oracle, including rolled and off-axis cameras. No renderer or GL context.
const mirror = new Reflector(new T.PlaneGeometry(1,1),{ multisample:0,clipBias:.0006 });
mirror.rotation.x=-Math.PI/2;
mirror.position.y=level;
mirror.updateMatrixWorld();
const renderer={
  xr:{}, shadowMap:{}, state:{ buffers:{ depth:{ setMask(){} } } },
  getRenderTarget(){}, setRenderTarget(){}, render(){},
};
const target=mirror.getRenderTarget(), camera=new T.PerspectiveCamera();
const crop=new ReflectionWindow(), view=new T.Frustum(), vp=new T.Matrix4();
const point=new T.Vector3(), clip=new T.Vector4(), foot=new T.Vector4();
const pulses=Array.from({length:6},()=>new T.Vector4());
const counts={};
function checkTaps(value,size,edge,span) {
  const first=Math.floor(clamp(value,.002,.998)*size-.5);
  assert.ok(Math.max(first,0)>=edge && Math.min(first+1,size-1)<edge+span);
}

for (const kind of ['calm','storm','dry','rain','still','wake']) {
  const bay=kind==='calm'||kind==='storm', lake=kind==='still'||kind==='wake';
  const [cx,cz,step]=bay ? [-245,-6,40] : lake ? [224,-80,8] : [166,78,3];
  const cells=[{left:cx-step/2,right:cx+step/2,front:cz-step/2,back:cz+step/2}];
  const height=kind==='storm' ? MAX_SWELL-.004 : .03528;
  const wet=kind==='rain'?1:0;
  let samples=0, cropped=0, projected=0;
  for (let angle=0; angle<360; ++angle) for (let j=0; j<9; ++j) {
    const k=angle*9+j;
    const yaw=degToRad(angle), pitch=degToRad([-89,-60,-33,-12,-.1,0,17,40,82][j]);
    const radius=[.02,1,6,14,24,60,90,125][k%8];
    const aspect=[9/16,1,16/9,32/9][(angle+j)%4];
    const width=[384,896,1280][angle%3];
    target.setSize(width,Math.round(width/aspect));
    camera.position.set(cx+radius*Math.sin(yaw),level+[.002,.15,1.8,4,15][k%5],cz+radius*Math.cos(yaw));
    camera.rotation.set(pitch,yaw+((angle%7)-3)*.14,(angle%5-2)*.12,'YXZ');
    camera.aspect=aspect; camera.fov=[35,49,72,96][k%4];
    camera.near=k%2 ? .1 : .5; camera.far=1500; camera.filmOffset=angle%3-1;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    mirror.onBeforeRender(renderer,null,camera);
    const matrix=mirror.material.uniforms.textureMatrix.value;
    const age=[0,.04,.32,.87,1.649999,1.65][(angle+j)%6];
    const amplitude=kind==='wake'?1.25:0;
    foot.set(cx,level,cz,1);
    // All six impacts coincide, even at the maximum first-contact weight.
    for (const p of pulses) p.set(cx-.28-1.62*age,cz,age,amplitude);
    crop.begin(camera,level);
    const included=bay ? crop.includeBay(cells,kind==='storm'?MAX_SWELL:undefined) :
      lake ? crop.includeLake(cells,foot,pulses) : crop.includeCreek(cells,wet);
    if (included) {
      crop.write(target);
      if (target.scissorTest) ++cropped;
    }
    const rect=target.scissor;
    for (const dx of [-.5,0,.5]) for (const dz of [-.5,0,.5]) {
      const x=cx+step*dx, z=cz+step*dz;
      let visible=false;
      for (const h of [-height,0,height]) {
        if (view.containsPoint(point.set(x,level+h,z))) visible=true;
      }
      if (!visible) continue;
      ++projected;
      assert.ok(included);
      clip.set(x,-z,0,1).applyMatrix4(matrix);
      if (clip.w<=0) continue;
      const d=Math.hypot(camera.position.x-x,camera.position.z-z);
      const scale=.45+.55*(1-smoothstep(d,14,90));
      const stroke=6*amplitude*.19*(1-smoothstep(age,.04,1.65));
      const nx=kind==='storm' ? .22 : .19/2+.08/2, nz=kind==='storm' ? .22 : .24/2+.11/2;
      const sx=bay ? nx : lake ? .33*nx+stroke : .49*nx+.036/2+.42*peak*wet;
      const sz=bay ? nz : lake ? .64*nz+stroke : .84*nz+.095/2+.42*peak*wet;
      for (const sign of [-1,1]) {
        checkTaps(clip.x/clip.w+sign*.052*sx*scale,target.width,rect.x,rect.z);
        checkTaps(clip.y/clip.w+sign*.074*sz*scale,target.height,rect.y,rect.w);
        ++samples;
      }
    }
  }
  assert.ok(cropped>0 && samples>0);
  counts[kind]={projected,samples,cropped};
}

// A wake has local support. A distant impact, an inactive player, or a
// fully faded ring must leave this cell's calm reflection unchanged.
camera.position.set(224,level+2,-70);
camera.lookAt(224,level,-80);
camera.aspect=16/9; camera.fov=49; camera.filmOffset=0;
camera.updateProjectionMatrix(); camera.updateMatrixWorld();
target.setSize(896,504);
const tile=[{left:223.9,right:224.1,front:-80.1,back:-79.9}];
function area(include) {
  crop.begin(camera,level);
  assert.ok(include());
  crop.write(target);
  return target.scissor.z*target.scissor.w;
}
function lakeArea(distance,active,age,offset) {
  foot.set(224+distance,level,-80,active);
  for (const pulse of pulses) pulse.set(224+offset,-80,age,1.25);
  return area(()=>crop.includeLake(tile,foot,pulses));
}
const still=lakeArea(0,0,0,.28);
assert.equal(still,lakeArea(13,1,0,.28));
assert.equal(still,lakeArea(0,1,0,.6));
assert.equal(still,lakeArea(0,1,1.65,2.95));
assert.ok(still<lakeArea(11.999,1,.04,.3448));
assert.ok(still<area(()=>crop.include(tile,.102)));
assert.ok(area(()=>crop.includeCreek(tile,1))<area(()=>crop.include(tile,.058)));
assert.ok(area(()=>crop.includeBay(tile))<area(()=>crop.include(tile,.017)));
mirror.geometry.dispose();
mirror.dispose();
console.log(JSON.stringify({views:360*9*6,peak,counts}));
