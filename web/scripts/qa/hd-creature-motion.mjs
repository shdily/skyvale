// node --single-threaded scripts/qa/hd-creature-motion.mjs [--web <web>] [--pack <dir>]
// CPU only. No files, IDs, textures, renderer output or scene captures are exported.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const {values} = parseArgs({options:{web:{type:'string'},pack:{type:'string'}}});
const local = fileURLToPath(new URL('../../',import.meta.url));
const web = resolve(values.web ?? local);
const src = pathToFileURL(resolve(web,'src')+'/').href;
const pack = resolve(values.pack ?? resolve(web,'private-assets/hd-pack'));
const bank = globalThis.fieldAssets = new Map();
const overlay = new Set(['world/nodes/hdMotion.ts','world/nodes/HdEnemyRig.ts','world/nodes/BossMotion.ts']);
const stubs = {
  'world/nodes/assetRegistry.ts':`
    export const ASSET_TIER='hd-only',getHdModel=id=>globalThis.fieldAssets.get(id)?.model,
      getHdModels=()=>Array.from(globalThis.fieldAssets.values(),p=>p.model);`,
  'world/nodes/hdAssets.ts':`
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view}
      retain(m){const lease=globalThis.fieldAssets.get(m.entityId);lease.count++;return lease}
      release(p){p.count--} dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts':`
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export const createHdContact=()=>new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));`,
  'app/settings.ts':'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};',
  'app/playtest.ts':'export const playtest=false;',
  'scene3d/manager/FrameStream.ts':'export function streamFor(){throw Error("Unexpected renderer");}',
};
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (id === 'three' || id.startsWith('three/')) return next(id,{...ctx,parentURL:src+'main.ts'});
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id=new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id,ctx);
    id=id.split('?')[0];
    if (!/\.\w+$/.test(id)) id+='.ts';
    return {url:id,format:'module',shortCircuit:true,importAttributes:{}};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src)) return next(url,ctx);
    const key=url.slice(src.length);
    const text=stubs[key] ? '' : readFileSync(overlay.has(key) ? resolve(local,'src',key) : new URL(url),'utf8');
    const source=stubs[key] ?? (url.endsWith('.json') ?
      'const data='+text+'; export default data; export const palettes=data.palettes' :
      stripTypeScriptTypes(text,{mode:'transform'}));
    return {source,format:'module',shortCircuit:true};
  },
});
const T=await import('three');
const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
const {MeshoptDecoder}=await import('three/examples/jsm/libs/meshopt_decoder.module.js');
const load = name => import(src+'world/'+name+'.ts');
const hd=await load('nodes/hdActors');
const {HdEnemyRig}=await load('nodes/HdEnemyRig');
const {EnemyAttackPose}=await load('nodes/BossRig');
const scene=new T.Scene(), parent=new T.Group(), camera=new T.PerspectiveCamera();
scene.add(parent);
const detach=hd.configureHdRenderer({compile(){},initTexture(){},properties:{get:()=>({})}},scene,camera);
hd.setHdFailureHandler(error=>{throw error;});
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser=>({
  name:'cpu-poses',
  beforeRoot(){
    for(const mesh of parser.json.meshes) for(const p of mesh.primitives) delete p.material;
  },
}));
async function decode(file,lod) {
  const path=resolve(pack,file.url), rel=relative(pack,path);
  assert(!isAbsolute(rel) && !rel.startsWith('..'));
  const bytes=readFileSync(path);
  assert.equal(bytes.length,file.bytes);
  const asset=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  asset.scene.name='qa-level-'+lod;
  return asset;
}
const models=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8')).models
  .filter(m=>['pet','roaming','boss','guardian','enemy'].includes(m.kind));
assert(models.length,'No HD combat actors');
const metrics={actors:0,bosses:0,levels:0,frames:0,stances:0,swings:0,interrupts:0,mouths:0,released:0,
  peakFootM:0,peakSlipM:0,peakSocketM:0,peakPauseM:0,peakInterruptRad:0,peakRecoil:0,minAttackRad:Infinity};
const peak=(key,value,limit)=>{
  assert(Number.isFinite(value) && value<limit,key+' '+value+' >= '+limit);
  metrics[key]=Math.max(metrics[key],value);
};
const point=n=>n.getWorldPosition(new T.Vector3());
const active=h=>h.root.children.find(n=>n.visible && n.name.startsWith('qa-level-') &&
  n.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
const flat=()=>1.25;
const slope=(x,z)=>1.3+.108*x-.09*z+.062*Math.sin(.74*x);
const trunk=level=>level.getObjectByName('body') ?? level.getObjectByName('hips');

async function sampleAnimal(model,lod,ground,hz) {
  const carrier=new T.Group();
  parent.add(carrier);
  const actor=hd.acquireHd(model.entityId,carrier);
  actor.setGroundSampler(ground);
  const height=model.heightM;
  const groundBased=['biped','quadruped'].includes(model.rig);
  const distance=lod?500:2;
  const dt=1/hz;
  carrier.position.set(2,0,-3);
  carrier.rotation.y=.63;
  await hd.waitForHdActors();
  const history=new Map();
  const paws=model.sockets.filter(key=>/^socket_(paw|sole)_/.test(key));
  function step(clip,phase,speed=0,elapsed=dt,d=distance) {
    carrier.position.x+=elapsed*speed*Math.sin(carrier.rotation.y);
    carrier.position.z+=elapsed*speed*Math.cos(carrier.rotation.y);
    carrier.position.y=ground(carrier.position.x,carrier.position.z)+(groundBased?0:height*.36);
    actor.update(elapsed,clip,d,speed,phase);
    scene.updateMatrixWorld(true);
    const level=active(actor);
    assert(level,'Missing dominant skinned LOD');
    for(const key of model.sockets){
      peak('peakSocketM',point(actor.socket(key)).distanceTo(point(level.getObjectByName(key))),1e-6);
    }
    for(const key of paws) {
      const foot=level.getObjectByName(key), meta=foot.userData;
      const p=point(foot);
      const error=p.y-ground(p.x,p.z);
      if(meta.hdStance) {
        metrics.stances++;
        peak('peakFootM',Math.abs(error),.001);
        const old=history.get(key);
        if(old && old.clip===clip && (!speed || old.phase<=meta.hdPhase)) {
          peak('peakSlipM',Math.hypot(old.x-p.x,old.z-p.z),.001);
        }
        history.set(key,{x:p.x,z:p.z,clip,phase:meta.hdPhase});
      } else {
        history.delete(key);
        if (speed && error>.008*height) metrics.swings++;
      }
    }
    metrics.frames++;
    return level;
  }
  const until=(sec,clip,speed=0)=>{
    for(let i=0;i<Math.round(hz*sec);++i) step(clip,undefined,speed);
  };
  until(.32,'idle');
  assert.equal(active(actor).name,'qa-level-'+lod);
  metrics.levels++;
  const swings=metrics.swings;
  if(groundBased) {
    until(.7,'walk',.58*height);
    until(.7,'run',1.21*height);
    assert(metrics.swings>swings,'Stride without a lifted foot');
  } else until(.7,model.rig==='winged'?'fly':'swim',1.12*height);
  until(.4,'idle');
  const bone=trunk(active(actor));
  const idle=bone.quaternion.clone();
  // An interrupted windup must start from the visible blend. Deliberately
  // interrupt inside the first 125 ms, before the old idle has faded out.
  step('attack',.39);
  const pre=bone.quaternion.clone();
  step('hit',.04,0,.001);
  peak('peakInterruptRad',pre.angleTo(bone.quaternion),.04);
  metrics.interrupts++;
  let recoil=0;
  for(let i=1;i<=hz/3;i++) {
    step('hit',Math.min(1,i*3*dt));
    recoil=Math.max(recoil,idle.angleTo(bone.quaternion));
  }
  assert(recoil>.04,'Missing hit reaction');
  until(.4,'idle');
  let peakAttack=0;
  for(let i=0;i<=hz;i++){
    const phase=i*dt;
    const level=step('attack',phase);
    peakAttack=Math.max(peakAttack,idle.angleTo(trunk(level).quaternion));
    if(i===hz/2){
      const points=model.sockets.map(name=>point(actor.socket(name)));
      for(let pause=0;pause<3;pause++)step('attack',phase,0,0);
      for(let j=0;j<points.length;j++)peak('peakPauseM',points[j].distanceTo(point(actor.socket(model.sockets[j]))),1e-6);
    }
  }
  metrics.minAttackRad=Math.min(metrics.minAttackRad,peakAttack);
  assert(peakAttack>.06,'Rigid trunk during attack '+peakAttack);
  // Hand the two mixers a gait change in the middle of an LOD fade.
  const gait=groundBased?'walk':model.rig==='winged'?'fly':'swim';
  const to=lod?2:500;
  for(let i=0;i<hz*.34;i++) step(gait,undefined,height*.55,dt,to);
  assert.equal(active(actor).name,'qa-level-'+(1-lod));
  actor.release();
  actor.release();
  assert(!actor.root.parent);
  carrier.removeFromParent();
  metrics.released++;
}

async function sampleBoss(model,lod,ground,hz) {
  const origin=new T.Group(), facing=new T.Group();
  parent.add(origin);
  origin.add(facing);
  facing.rotation.y=.57;
  const h=model.heightM*.87, dt=1/hz;
  origin.position.set(4,ground(4,-2)+.5*h,-2);
  const start=origin.position.clone();
  camera.position.copy(start).add(new T.Vector3(0,1,lod?500:2));
  const handle=hd.acquireHd(model.entityId,facing);
  const rig=new HdEnemyRig(model,facing,origin,ground,handle,h,'#c18350');
  await hd.waitForHdActors();
  const attack=new EnemyAttackPose();
  const target=start.clone().add(new T.Vector3(7,1,10));
  const jaws=model.sockets.filter(s=>/^socket_mouth(?:_[lr])?$/.test(s));
  const breath=handle.root.getObjectByName('hd-mouth-breath');
  function pose(hit=0,collapse,reduced=false) {
    rig.pose(dt,0,hit,collapse,attack,reduced,1-hit,target);
    scene.updateMatrixWorld(true);
    assert.deepEqual(origin.position,start);
    assert(Number.isFinite(rig.top));
    if(breath?.visible) {
      const positions=breath.geometry.attributes.position;
      const stride=positions.count/jaws.length;
      for(let j=0;j<jaws.length;j++){
        const start=breath.localToWorld(new T.Vector3().fromBufferAttribute(positions,j*stride));
        peak('peakSocketM',start.distanceTo(point(handle.socket(jaws[j]))),.00001);
        metrics.mouths++;
      }
    }
  }
  for(let i=0;i<=hz;i++){
    attack.duel(i*dt,.5);
    attack.sample(0,1,0,1,true,dt);
    pose();
    if(i===hz/2){
      if(jaws.length) assert(breath?.visible,'Missing emission on contact');
      const at=handle.root.position.clone();
      pose(1);
      peak('peakRecoil',handle.root.position.distanceTo(at)/h,.061);
      assert(!breath?.visible);
    }
  }
  assert.equal(active(handle).name,'qa-level-'+lod);
  attack.duel();
  attack.sample(0,1,0,1,true,dt);
  for(let i=0;i<hz*.3;i++)pose(1-i/(hz*.3));
  for(let i=0;i<=hz/2;i++)pose(0,i*dt*2);
  pose(0,undefined,true);
  assert.equal(handle.root.rotation.x,0);
  assert.equal(handle.root.rotation.z,0);
  assert(!breath?.visible);
  for(let i=0;i<=hz;i++)rig.purify(dt,i*dt);
  rig.release();
  assert(!handle.root.parent && !breath?.parent);
  rig.resume();
  await hd.waitForHdActors();
  rig.release();
  rig.release();
  assert(!facing.children.length);
  origin.removeFromParent();
  metrics.released+=2;
}

for(const model of models) {
  const levels=[await decode(model.lod0,0),await decode(model.lod1,1)];
  const pair={model,levels,ready:Promise.resolve(),count:0};
  bank.set(model.entityId,pair);
  const boss=['boss','guardian','enemy'].includes(model.kind);
  for(const lod of [0,1]) for (const ground of [flat,slope]) {
    const hz=(ground===flat) === (lod===0) ? 60 : 30;
    await sampleAnimal(model,lod,ground,hz);
    if(boss)await sampleBoss(model,lod,ground,hz);
    await Promise.resolve();
    assert.equal(pair.count,0,'Retained a lease after exit');
  }
  metrics.actors++;
  if(boss)metrics.bosses++;
  bank.clear();
}
detach();
hd.disposeHdPool();
hooks.deregister();
assert(metrics.levels===models.length*4 && metrics.interrupts===metrics.levels);
console.log(JSON.stringify({pass:true,...metrics}));
