// Node 24: node --single-threaded --experimental-transform-types scripts/qa/meadow-pass-cache.mjs
// CPU only. Use production seeds on a small synthetic surface. Upload bytes
// are full R32F page sizes on version changes, not measured GPU transfers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const folder=new URL('../../src/world/render/painterly/',import.meta.url);
const hooks=registerHooks({resolve(id,context,next){
  if(id.startsWith('.')&&context.parentURL?.endsWith('.ts')&&!id.endsWith('.ts'))id+='.ts';
  return next(id,context);
}});
const {meadowBlocks,GrowthMask}=await import(new URL('meadowBlocks.ts',folder));
const {MirrorPass}=await import(new URL('../mirrorHorizon.ts',folder));
const {setPassWindow,resetPassWindow}=await import(new URL('../passClip.ts',folder));
hooks.deregister();

const read=name=>readFileSync(new URL(name+'.ts',folder),'utf8');
// Isolate the two pure seed functions without loading the entire scene.
function isolate(name,fn){
  const text=read(name);
  const start=text.indexOf('function '+fn+'('),end=text.indexOf('\n}',start);
  assert(start!==-1&&end>start);
  return Function('return '+stripTypeScriptTypes(text.slice(start,end+2)))();
}
const groupRoots=isolate('meadowPlacement','groupRoots');
const seeds=isolate('grass','seeds');
const blade=read('grass'), placement=read('meadowPlacement');
assert.match(blade,/ROOT_LOOKUP \+ ROOT_POSITION \+ BLADE/);
assert.match(blade,/height \* gKeep \* 1\.36 < \.05[^}]+return;[^]*?\$\{ROOT_FIELD\}[^]*?height \* growth \* 1\.36 < \.05/);
assert.match(placement,/ROOT_POSITION = coordinates \+ fade/);
assert.match(placement,/ROOT_FIELD = [^]*?texture2D\(tGround, gUv\)[^]*?streamBank\(gW\)/);

const map=new THREE.Vector4(-320,-320,1/640,640);
const field=new Float32Array(4*128*128);
for(let i=0;i<128*128;i++)field[i*4+1]=.47+.39*Math.cos(Math.floor(i/128)*.59)*Math.sin(i%128*.39);
const mask=new GrowthMask(map,128,(x,z,w,d,h,pad)=>{
  const y=1.6+.84*Math.cos(x*.18)+Math.sin(z*.21);
  const slope=.16*w+.22*d+.38*pad;
  h.set(y-slope,y+slope);
});
mask.bake(field);
const textures=new Map(),disposed=new Set();
function observe(texture){
  if(textures.has(texture))return;
  textures.set(texture,0);
  texture.addEventListener('dispose',()=>{
    assert(!disposed.has(texture),'disposed twice');
    disposed.add(texture);
  });
}
function layer(count,seed,tile,fade,size,verts){
  const roots=groupRoots(seeds(count,seed));
  const reach=1.5*size[1]*1.55*1.35+size[0]*1.3*(1+(fade[1]+fade[2]*.5)*size[2])+.01;
  const blocks=meadowBlocks(roots,tile,mask,fade,reach,size);
  const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry(),new THREE.MeshBasicMaterial());
  blocks.attach(mesh);
  const {tRoots,tVisibleBlocks}=blocks.uniforms;
  assert.deepEqual(tRoots.value.image.data.subarray(0,roots.length),roots);
  observe(tVisibleBlocks.value);
  return {blocks,mesh,tVisibleBlocks,tile,fade,size,verts,roots};
}
const layers=[
  layer(150000,11,30,[10,15,6,-100],[.016,.5,.012],7),
  layer(250000,23,104,[34,52,14,9],[.03,.54,.022],5),
];
const main=new THREE.PerspectiveCamera(51,16/9,.5,1500), water=main.clone(), side=main.clone();
const scene=new THREE.Scene(),renderer={},mirror=new MirrorPass(),proof={proofVersion:1,hidesTransient:b=>b.max.y<1.15&&b.min.z>0};
const smooth=THREE.MathUtils.smoothstep;
const wrap=(v,c,t)=>v*t+Math.floor((c-v*t)/t+.5)*t;
const digest=createHash('sha256');
let total=0,draws=0,bytes=0,uploads=0;

// Test the most adverse growth (fully green, no bank attenuation) as well
// as the sampled field. A rejected blade must also fail the old height guard.
function samples(c,layer,count,ids,report){
  const {tile,fade,size,verts,roots}=layer;
  for(let k=0;k<count;k++){
    const i=(ids[k>>6]+(k&63))*4;
    const x=wrap(roots[i],c.position.x,tile),z=wrap(roots[i+1],c.position.z,tile);
    const dist=Math.hypot(x-c.position.x,z-c.position.z),s=roots[i+2],t=roots[i+3];
    const keep=(1-smooth(dist+(s-.5)*fade[2],fade[0],fade[1]))*smooth(dist+(t-.5)*3,fade[3]-2,fade[3]+2);
    const h=size[1]*(.5+.8*t*t+.25*s);
    report.vertices+=verts;
    if(h*keep*1.36>=.05)continue;
    report.early+=verts;
    const u=(x-map.x)*map.z*128-.5,v=(z-map.y)*map.z*128-.5;
    const a=Math.floor(u),b=Math.floor(v),p=4*(a+b*128)+1;
    const row=q=>field[q]*(a+1-u)+field[q+4]*(u-a);
    const green=row(p)*(b+1-v)+row(p+512)*(v-b);
    assert(h*(smooth(green,.3,.7)*keep)*1.36<.05);
    assert(h*keep*1.35<.05);
  }
}
function pass(c,report,withProof=true){
  if(c===water)mirror.begin(renderer,scene,water,withProof?proof:undefined);
  for(const layer of layers){
    const {mesh,tVisibleBlocks}=layer;
    mesh.onBeforeRender(renderer,scene,c);
    const count=mesh.geometry.instanceCount;
    const texture=tVisibleBlocks.value;
    observe(texture);
    assert(!disposed.has(texture));
    assert.equal(texture.image.width,512);
    assert.equal(texture.image.data.length,texture.image.height*512);
    assert(count<=texture.image.data.length*64);
    if(textures.get(texture)!==texture.version){
      textures.set(texture,texture.version);
      bytes+=texture.image.data.byteLength;
      uploads++;
    }
    const ids=texture.image.data.subarray(0,Math.ceil(count/64));
    digest.update(Uint32Array.of(count)).update(ids);
    total+=count;draws++;
    if(report)samples(c,layer,count,ids,report);
  }
  if(c===water)mirror.end();
}
function pose(x,y,z,yaw,pitch){
  for(const c of [main,water]){
    const s=c===main?1:-1;
    c.position.set(x,s*y,z);
    c.rotation.set(s*pitch,yaw,0,'YXZ');
    c.updateMatrixWorld();
  }
}
const frames=[];
setPassWindow(water,new THREE.Vector4(10,20,650,310),896,504);
for(const [label,x,y,z,yaw,pitch] of [['bridge',145,4.6,78,-1.57,-.18],['wood',178,5,96,.4,-.16],['low',-53,3.5,204,0,-.22]]){
  const f={label,vertices:0,early:0};
  pose(x,y,z,yaw,pitch);
  pass(water,f);pass(main,f);
  const warm=bytes;
  pass(water);pass(main);
  assert.equal(bytes,warm,'unchanged mirror and main lists must remain resident');
  pose(x+.3,y,z-.48,yaw+.05,pitch);
  pass(water);pass(main);
  f.moveBytes=bytes-warm;
  assert(f.moveBytes<53248 && f.early>0);
  frames.push(f);
}
// Toggle the proof and crop, evict one camera, then clear and rebake the mask.
pose(-52,3.4,15,-2.6,-.6);
pass(water,null,false);pass(main);
const stable=bytes;
pass(water,null,false);pass(main);
assert.equal(bytes,stable);
proof.proofVersion++;
resetPassWindow(water);pass(water);pass(main);
side.position.set(15,4,-52);
side.updateMatrixWorld();
pass(side);pass(main);
mask.bake(new Float32Array(field.length));
pass(water);pass(main);
mask.bake(field);
pass(water);pass(main);
// Captured on the original single-texture path, before changing residency.
// The digest covers every draw's instance count and ordered block offsets.
assert.equal(digest.digest('hex'),'ff36f1ab6785bad85cb78f3d328981be9e443bd9b5a6fa6ebacbbb45198cdc3f');
assert.equal(total,1398336);
assert.equal(draws,60);
assert(bytes<798720 && uploads<60);
// The same mirror and clip matrix can acquire a different occlusion proof.
// A change in instance count alone need not dirty the retained prefix.
function reflectedCounts(){
  mirror.begin(renderer,scene,water,proof);
  try {
    return layers.map(({mesh})=>{
      mesh.onBeforeRender(renderer,scene,water);
      return mesh.geometry.instanceCount;
    });
  } finally { mirror.end(); }
}
const visible=reflectedCounts(),hide=proof.hidesTransient;
assert(visible.some(n=>n>0));
proof.hidesTransient=()=>true;
proof.proofVersion++;
assert.deepEqual(reflectedCounts(),[0,0]);
proof.hidesTransient=hide;
proof.proofVersion++;
assert.deepEqual(reflectedCounts(),visible);
for(const {blocks,mesh} of layers){blocks.dispose();mesh.geometry.dispose();mesh.material.dispose();}
assert.equal(disposed.size,textures.size);
console.log({total,draws,frames,bytes,uploads,oldBytes:798720,oldUploads:60,pages:disposed.size});
