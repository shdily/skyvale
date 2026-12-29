// CPU only. node --single-threaded --experimental-transform-types scripts/qa-creek-window.mjs [--edges]
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';

registerHooks({resolve(spec, context, next) {
  if (spec.startsWith('@/') || (spec.startsWith('.') && !spec.endsWith('.js') && context.parentURL?.includes('/src/'))) {
    const url = spec.startsWith('@/') ? new URL('../src/'+spec.slice(2),import.meta.url) : new URL(spec,context.parentURL);
    for (const suffix of ['.ts','/index.ts','']) {
      const file = new URL(url.href+suffix);
      if (existsSync(file)) return next(file.href,context);
    }
  }
  return next(spec,context);
}});
const { Shoreline,creekEdgeAbove }=await import('../src/world/render/shoreline.ts');
// Independent barycentric interpolation at both ends of the overlap.
// Include one-knot intersections, thin cells and reversed gradients.
let edgeCases=0;
for (const start of [-625,-.004,0,166,1054]) for(const width of [1/8192,.02,1.5,8]) {
  const a=Math.fround(start),b=Math.fround(start+width);
  for (const [y0,y1] of [[-10,175],[175,-10],[3.8,3.8],[.25,.25001]]) {
    const at=x=>((b-x)*y0+(x-a)*y1)/(b-a);
    for (let i=-1;i<=8;i++) for (let j=Math.max(0,i);j<=9;j++) {
      const lo=a+i*(b-a)/8,hi=a+j*(b-a)/8;
      const low=Math.min(at(Math.max(a,lo)),at(Math.min(b,hi)));
      for(const delta of [-.0001,0,.0001]) {
        assert.equal(creekEdgeAbove(a,b,y0,y1,lo,hi,low+delta),delta<0);
        ++edgeCases;
      }
    }
  }
}
for (const edge of [[0,0,9,9,0,0,1],[1,0,9,9,0,1,1],[0,1,9,9,.4,.3,1],
  [0,1,9,9,2,3,1],[0,1,9,9,-2,-1,1],[0,1,9,NaN,0,1,1],[0,1,Infinity,9,0,1,1]]) {
  assert.equal(creekEdgeAbove(...edge),false);
  ++edgeCases;
}
console.log(JSON.stringify({edgeCases}));
if (process.argv.includes('--edges')) process.exit(0);
const { bindTerrainHorizon }=await import('../src/world/render/terrainHorizon.ts');
const { axisLookup }=await import('../src/world/render/terrainSampler.ts');
const { MacroContinentTerrain,WATER_LEVEL:L }=await import('../src/world/render/macroTerrain.ts');
const { computeLook }=await import('../src/world/render/look.ts');
const { ReflectionWindow,waterFootprint }=await import('../src/world/render/reflectionWindow.ts');

// Independent grid walk from qa-mirror-horizon. Require an actual closer,
// front-facing triangle inside the primary depth range, not a height sample.
function oracle(geometry) {
  const p=geometry.attributes.position, { widthSegments:w,heightSegments:h }=geometry.parameters;
  const xs=axisLookup(w,i=>p.getX(i)), zs=axisLookup(h,i=>p.getZ(i*(w+1)));
  const ray=new T.Ray(), a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3(), d=new T.Vector3();
  const contact=new T.Vector3(), ndc=new T.Vector3();
  return (eye,point,projection)=>{
    const dx=point.x-eye.x,dz=point.z-eye.z;
    const stepX=Math.sign(dx),stepZ=Math.sign(dz);
    ray.set(eye,ray.direction.subVectors(point,eye).normalize());
    const end=eye.distanceToSquared(point), depth=ndc.copy(point).applyMatrix4(projection).z;
    function hit(v0,v1,v2) {
      if (!ray.intersectTriangle(v0,v1,v2,true,contact) || eye.distanceToSquared(contact) >= end) return false;
      const z=ndc.copy(contact).applyMatrix4(projection).z;
      return z>=-1 && z<depth-2/65535;
    }
    let i=xs.cell(eye.x),j=zs.cell(eye.z);
    while (i>=0 && i<w && j>=0 && j<h) {
      const k=j*(w+1)+i;
      a.fromBufferAttribute(p,k); b.fromBufferAttribute(p,k+w+1);
      c.fromBufferAttribute(p,k+w+2); d.fromBufferAttribute(p,k+1);
      if (hit(a,b,d) || hit(b,c,d)) return true;
      const tx=dx ? (xs.axis[i+(dx>0?1:0)]-eye.x)/dx : Infinity;
      const tz=dz ? (zs.axis[j+(dz>0?1:0)]-eye.z)/dz : Infinity;
      if (Math.min(tx,tz)>1) break;
      if (tx<=tz) i+=stepX;
      if (tz<=tx) j+=stepZ;
    }
    return false;
  };
}



const scene=new T.Scene(), camera=new T.PerspectiveCamera(49,16/9,.5,1500);
const land=new MacroContinentTerrain(computeLook('light','start','rain'),false,false,false);
scene.add(land.group);
scene.updateMatrixWorld();
bindTerrainHorizon(camera,land.group);
const mesh=land.group.children[0], hit=oracle(mesh.geometry);
const water=land.group.getObjectByName('continent-water'), u=water.material.uniforms;
const bounds=new T.Box3(new T.Vector3(151,L-.4,51),new T.Vector3(181,L+.4,105));
const cells=waterFootprint(water,bounds,L,3,true);
const base=new ReflectionWindow(), out=new T.WebGLRenderTarget(896,504);
let width=1920,height=1080,target,views=0,reduced=0,pixels=0,closer=0,subsamples=0;
const cpu={
  xr:{},shadowMap:{autoUpdate:false},state:{buffers:{depth:{setMask(){}}},viewport(){}},
  getRenderTarget(){},setRenderTarget(t){if(t)target=t;},
  getDrawingBufferSize(size){size.set(width,height);},render(){},
};
function pose() {
  camera.position.set(144.56043902043302,3.237783008371748,78.74);
  camera.lookAt(155.75,2.34,78.74);
  camera.aspect=width/height; camera.filmOffset=0;camera.near=.5; camera.fov=49;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
function draw() {
  ++views;
  camera.updateMatrixWorld();
  target=undefined;
  base.begin(camera,L);
  const active=base.includeCreek(cells,u.uWetnessAmount.value);
  water.onBeforeRender(cpu,scene,camera,water.geometry,water.material,null);
  assert.equal(Boolean(target),active);
  if (!active) return;
  out.setSize(target.width,target.height);
  base.write(out);
  const prior=out.scissor, now=target.scissor;
  assert.equal(prior.x,now.x);assert.equal(prior.z,now.z);
  assert.equal(prior.y+prior.w,now.y+now.w);
  assert.ok(now.y>=prior.y && now.w>0);
  if (now.y>prior.y) ++reduced;
  return now.y-prior.y;
}
const vp=new T.Matrix4(), d=new T.Vector3(), a=new T.Vector3(), b=new T.Vector3(), uv=new T.Vector4();
const covered=new T.Vector3();
function mirrorV(p) {
  uv.set(p.x,-p.z,0,1).applyMatrix4(u.uHarborProjection.value);
  return uv.w>0 ? uv.y/uv.w : 0;
}
// A negative control must be a wet, visible interval, not a dry corner
// of the conservative footprint. Require every fine-map tap to be wet.
function wetInterval(a,b) {
  if (Math.max(Math.abs(a.x-166),Math.abs(b.x-166))>=12 ||
      Math.max(Math.abs(a.z-78),Math.abs(b.z-78))>=21) return false;
  const {data,width}=u.uCreekDepth.value.image;
  const left=Math.floor(4*(Math.min(a.x,b.x)-151)-.51);
  const right=Math.ceil(4*(Math.max(a.x,b.x)-151)-.49);
  const top=Math.floor(4*(Math.min(a.z,b.z)-51)-.51);
  const bottom=Math.ceil(4*(Math.max(a.z,b.z)-51)-.49);
  for (let j=top;j<=bottom;j++) for (let i=left;i<=right;i++)
    if (!(data[j*width+i]>51)) return false;
  return true;
}
function requireCoverage(first,row) {
  if(first<row && !hit(camera.position,a,vp)) assert.fail('possibly visible tap '+[a.toArray(),row]);
}
let firstWet;
function check(stride,ox=.5,oy=.5) {
  if (!draw()) return;
  const eye=camera.position, e=camera.matrixWorld.elements, p=camera.projectionMatrix.elements;
  vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  for (let j=0;j<height;j+=stride) for (let i=0;i<width;i+=stride) {
    ++pixels;
    const x=(2*(i+ox)/width-1+p[8])/p[0],y=(2*(j+oy)/height-1+p[9])/p[5];
    d.set(e[0]*x+e[4]*y-e[8],e[1]*x+e[5]*y-e[9],e[2]*x+e[6]*y-e[10]);
    if (d.y>=0) continue;
    const begin=Math.max(camera.near,(L+.03528-eye.y)/d.y);
    const end=Math.min(camera.far,(L-.03528-eye.y)/d.y);
    if (begin>end) continue;
    a.copy(eye).addScaledVector(d,begin);b.copy(eye).addScaledVector(d,end);
    if (Math.max(a.x,b.x)<151 || Math.min(a.x,b.x)>181 ||
        Math.max(a.z,b.z)<51 || Math.min(a.z,b.z)>105) continue;
    // The reflected V is fractional-linear over the whole wave column.
    // Unattenuated rain, no shelter, highest normal and first filter tap.
    const v=Math.min(mirrorV(a),mirrorV(b))-.074*(.84*.175+.0475+.42*.17);
    const first=Math.floor(T.MathUtils.clamp(v,.002,.998)*target.height-.5);
    if (first>=target.scissor.y) {
      if (stride===1 && firstWet===undefined && wetInterval(a,b) && !hit(eye,b,vp)) {
        requireCoverage(first,first);
        assert.throws(()=>requireCoverage(first,first+1),/possibly visible tap/);
        firstWet=first;
      }
      continue;
    }
    requireCoverage(first,target.scissor.y);
    ++closer;
    // A shaded centre need not be a covered MSAA sample. Test the earliest
    // possible crest along the four distinct corner rays of this pixel.
    if (stride===1 && ((i|j)&3)===0) {
      for(const sx of [-1,1]) for(const sy of [-1,1]) {
        const dx=sx/(width*p[0]),dy=sy/(height*p[5]);
        covered.set(d.x+dx*e[0]+dy*e[4],d.y+dx*e[1]+dy*e[5],d.z+dx*e[2]+dy*e[6]);
        assert.ok(covered.y<0);
        covered.multiplyScalar((L+.03528-eye.y)/covered.y).add(eye);
        assert.ok(hit(eye,covered,vp),'visible subpixel behind a hidden centre');
        ++subsamples;
      }
    }
  }
}
pose();u.uWetnessAmount.value=1;u.uSquall.value=0;
check(1);
const before=out.scissor.toArray(),after=target.scissor.toArray();
assert.ok(after[1]>=50 && closer>10000 && subsamples>10000);
assert.ok(firstWet>=after[1]);
scene.fog=new T.FogExp2(0x334444,.18);
assert.equal(draw(),after[1]);
scene.fog=null;
camera.rotateY(Math.PI);
assert.equal(draw(),undefined);
assert.equal(u.uCreekVisibility.value,0);
pose();
// Independently walk the long rays used to bound MSAA extrapolation, out
// to the far side of the continent. The foreground proof above only
// touches the first few metres of the same indexed surface.
let distant=0;
const view=new T.Frustum().setFromProjectionMatrix(vp);
for(const x of [camera.position.x+96,300,560,850,1055]) for (let i=-128;i<=128;i++) {
  const z=camera.position.z+i*(x-camera.position.x)/128;
  if (Math.abs(z)>696) continue;
  for(const y of [L-.03528,L+.03528]) {
    a.set(x,y,z);
    if (!view.containsPoint(a)) continue;
    assert.ok(hit(camera.position,a,vp));
    ++distant;
  }
}
assert.ok(distant>1000);
for (const x of [.001,.999]) for (const y of [.001,.999]) check(4,x,y);
for (const size of [[390,844],[844,390],[1280,720],[1920,1080]]) {
  [width,height]=size;
  for (let i=-5;i<=5;i++) {
    pose();camera.rotateZ(.035*i);camera.rotateY(.016*i);camera.rotateX(.012*i);
    camera.filmOffset=i*.23;camera.updateProjectionMatrix();
    u.uWetnessAmount.value=[0,.94,1][(i+5)%3];check(6);
  }
}
pose();u.uWetnessAmount.value=1;
for(const [obj,key,value] of [[u.uSquall,'value',1e-8],[u.uSquall,'value',.001],[u.uSquall,'value',1],
  [u.uWetnessAmount,'value',1.01],[mesh.material,'depthWrite',false],[mesh.material,'transparent',true],
  [mesh.material,'side',T.BackSide],[mesh.material,'wireframe',true],[mesh.geometry.index,'version',1],
  [camera,'viewport',new T.Vector4(0,0,480,360)],[camera.projectionMatrixInverse.elements,0,999],
  [camera.position,'y',L+.001],[cpu,'xr',{isPresenting:true}],[cpu,'capabilities',{logarithmicDepthBuffer:true}],
  [land.group.children[1],'visible',false],[scene,'overrideMaterial',mesh.material],
  [water.geometry.drawRange,'start',3],[cpu,'clippingPlanes',[new T.Plane()]]]) {
  const old=obj[key];obj[key]=value;
  assert.equal(draw(),0);obj[key]=old;
}
u.uSquall.value=1;land.update(0,camera.position);
assert.equal(draw(),0);
u.uSquall.value=0; // storm topology still bound for a transition frame
assert.equal(draw(),0);
land.update(0,camera.position);
assert.equal(draw(),after[1]);
for (let i=0;i<360;i+=3) {
  pose();camera.rotateY(i*Math.PI/180);check(21);
}
pose();assert.equal(draw(),after[1]);
const clip=new Shoreline(cells,L,true), costs=[];
for(let i=0;i<100;i++) {
  camera.position.z+=i%2?-.002:.002;
  camera.updateMatrixWorld();
  base.begin(camera,L);base.includeCreek(cells,1);base.write(out);
  const start=performance.now();clip.trim(scene,camera,water,out,width,height);
  costs.push(performance.now()-start);
  assert.ok(out.scissor.y>=50);
}
costs.sort((a,b)=>a-b);
console.log(JSON.stringify({before,after,views,reduced,pixels,closer,distant,subsamples,firstWet,
  medianMs:costs[50],p95Ms:costs[95]}));
out.dispose();land.dispose();
