// node --single-threaded scripts/qa/hd-boss-continuity.mjs [--web <web>] [--pack <dir>]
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
const overlay = new Set(['world/nodes/HdEnemyRig.ts','world/nodes/BossMotion.ts']);
const stubs = {
  'world/render/macroTerrain.ts':'export const WATER_LEVEL=0,sampleContinentHeight=(x,z)=>1.2+.02*x-.03*z;',
  'scene3d/shared/studioKit.ts':'export function disposeSubtree(){}',
  'world/render/painterly/figure.ts':'export function figurePaint(){throw Error("Unexpected coarse paint")}',
  'world/render/painterly/relic.ts':'import {MeshBasicMaterial} from "three"; export function relicPaint(){return new MeshBasicMaterial()}',
  'world/nodes/SanctuaryGuardians.ts':'export const GUARDIAN_HEIGHT=6;export function guardianFor(){}',
  'world/nodes/coarseBossRig.ts':'export function buildBossRig(){throw Error("Unexpected coarse boss")}',
  'world/nodes/PetPlumage.ts':'export function meadowSprite(){throw Error("Unexpected alternate boss")}',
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
const {EnemyUnit}=await load('nodes/EnemySystem');
const {WORLD_ENEMIES}=await load('rpg/rpgContent');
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
  .filter(m=>m.kind==='boss');
assert(models.length,'No HD combat actors');

const point=n=>n.getWorldPosition(new T.Vector3());
const active=h=>h.root.children.find(n=>n.visible && n.name.startsWith('qa-level-') &&
  n.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
async function each(fn){
  for(const m of models){
    const levels=[await decode(m.lod0,0),await decode(m.lod1,1)];
    const lease={model:m,levels,ready:Promise.resolve(),count:0};
    bank.set(m.entityId,lease);
    const def=WORLD_ENEMIES.find(d=>d.id===m.entityId);
    assert(def?.isBoss);
    for(const hz of [30,60,120]) {
      const unit=new EnemyUnit(def,false,0);
      parent.add(unit.group);
      const rig=unit.hd;
      assert(rig instanceof HdEnemyRig);
      await hd.waitForHdActors();
      const target=unit.group.position.clone();
      camera.position.copy(target).z+=5;
      target.z+=15;
      await fn(unit,rig,target,m,hz);
      unit.dispose();
      unit.group.removeFromParent();
      await Promise.resolve();
      assert.equal(lease.count,0);
    }
    bank.clear();
  }
  detach();hd.disposeHdPool();hooks.deregister();
}

const stats={actors:models.length,frames:0,sockets:0,breaths:0,overlap:0,contacts:0,zero:0,paused:0,anchor:0,
  resume:0,wrap:0,yawRate:0,still:0,reducedTurn:0,toggle:0,hitToggle:0,settling:0,recover:0,interruptions:0,
  recoil:0,recoilHead:0,collapse:0,flip:0,exit:0,exitDistance:0,leastTurn:Infinity};
const peak=(key,n)=>{assert(Number.isFinite(n));stats[key]=Math.max(stats[key],n);};
const rotation=node=>node.getWorldQuaternion(new T.Quaternion()).normalize();
await each(async(unit,rig,target,m,hz)=>{
  const dt=1/hz,origin=unit.group.position.clone(),actor=rig.actor;
  const tracked=m.bones.filter(s=>/^(neck|head|arm|forearm)(_[lr])?$/.test(s));
  const mouths=m.sockets.filter(s=>/^socket_mouth(?:_[lr])?$/.test(s));
  const breath=actor.root.getObjectByName('hd-mouth-breath');
  const levels=actor.root.children.filter(n=>n.name.startsWith('qa-level-'));
  assert(tracked.length && levels.length===2);
  const prior=new Map();
  let head,turn=0,lastStage,lastYaw;
  function inspect(stage) {
    stats.frames++;
    assert(unit.group.position.equals(origin),'moved gameplay pivot');
    const level=active(actor);
    assert(level);
    const forward=actor.root.getWorldDirection(new T.Vector3());
    const yaw=Math.atan2(forward.x,forward.z);
    if(lastYaw!==undefined) {
      const delta=yaw-lastYaw;
      peak('yawRate',Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))/dt);
    }
    lastYaw=yaw;
    if(levels.every(n=>n.visible))stats.overlap++;
    for(const name of tracked) {
      const bone=level.getObjectByName(name),p=point(bone),w=rotation(bone);
      const local=bone.quaternion.clone().normalize(),old=prior.get(name);
      if(old){
        const angle=old.w.angleTo(w),step=old.p.distanceTo(p)/rig.height;
        if(stage==='zero'||stage==='paused'||stage==='still')peak(stage,Math.max(angle,step));
        // A 180° reversal after pause includes the intended turn as well
        // as the resumed clip. Check it against the normal reversal limit.
        if(lastStage==='paused' && stage!=='paused')peak(stage==='reverse'?'flip':'resume',angle);
        if(['flip','wrap','reducedTurn','toggle','hitToggle','settling','recover'].includes(stage))peak(stage,angle);
        if(stage==='exit') {
          peak('exit',angle);
          peak('exitDistance',step);
        }
        if(hz===60) {
          if(stage==='recoil' && /^arm/.test(name))peak('recoil',old.local.angleTo(local));
          if(stage==='recoil' && /^head/.test(name))peak('recoilHead',angle);
          if(stage==='collapse')peak('collapse',angle);
        }
      }
      if(stage==='turn' && name==='head') {
        head??=local;
        turn=Math.max(turn,head.angleTo(local));
      }
      prior.set(name,{p,w,local});
    }
    lastStage=stage;
    for(const name of m.sockets) {
      peak('anchor',point(actor.socket(name)).distanceTo(point(level.getObjectByName(name))));
      stats.sockets++;
    }
    if(breath?.visible) {
      const positions=breath.geometry.attributes.position;
      for(const [j,name] of mouths.entries()) {
        const start=breath.localToWorld(new T.Vector3().fromBufferAttribute(positions,j*positions.count/mouths.length));
        peak('anchor',start.distanceTo(point(actor.socket(name))));
        stats.breaths++;
      }
    }
  }
  function pause() {
    unit.update(0,target,true,true);
    scene.updateMatrixWorld(true);
    inspect('paused');
  }
  function play(stage,count,phase=()=>undefined,bearing=()=>0) {
    for(let i=0;i<count;i++) {
      const yaw=bearing(i),progress=phase(i);
      target.copy(origin).add(new T.Vector3(Math.sin(yaw)*15,1,Math.cos(yaw)*15));
      unit.poseDuel(progress,.5);
      unit.update(dt,target,true,true);
      scene.updateMatrixWorld(true);
      inspect(stage);
      if(stage==='strike' && progress===.5){
        assert.equal(unit.attackPose.strike,1);
        assert.equal(unit.attackPose.attackPhase,.5);
        if(mouths.length)assert(breath.visible,'missing plume at contact');
        stats.contacts++;
      }
      if(stage==='strike' && Math.abs(progress-.4)<1e-6) {
        for(let j=0;j<6;j++)pause();
      }
    }
  }
  play('idle',Math.ceil(hz*.8));
  play('charge',.3*hz+1,i=>i/hz);
  play('strike',.1*hz,i=>.3+(i+1)/hz);
  // Interrupt the strike after the dominant skeleton has just switched.
  // Reverse the camera move before the near skeleton has been culled.
  camera.position.copy(origin).z+=500;
  play('strike',.1*hz,i=>.4+(i+1)/hz);
  assert(levels.every(n=>n.visible) && active(actor)===levels[1]);
  stats.interruptions++;
  unit.showDuelHealth(unit.hp-1);
  camera.position.copy(origin).z+=5;
  const hitFrames=Math.round(hz/12);
  play('recoil',hitFrames,i=>.5+(i+1)/hz);
  assert.equal(active(actor),levels[0]);
  unit.showDuelHealth(unit.hp-1);
  play('recoil',hitFrames,i=>.5+(i+1+hitFrames)/hz);
  pause();
  play('settle',Math.ceil(.13*hz));
  play('recover',Math.ceil(.27*hz));
  const turns=hz*2/3;
  play('turn',turns,undefined,i=>i*Math.PI/turns);
  stats.leastTurn=Math.min(stats.leastTurn,turn);
  // Standing still, the target straddles the atan2 seam in both directions.
  const seam=i=>(i%2?1:-1)*(Math.PI-.015);
  play('align',Math.ceil(.3*hz),undefined,()=>Math.PI);
  play('wrap',12,undefined,seam);
  play('flip',.4*hz);
  assert(Math.abs(actor.root.rotation.y)<1e-6,'failed to finish turning');
  target.copy(origin).z-=15;
  pause();
  play('reverse',1,undefined,()=>Math.PI);
  unit.setReduceMotion(true);
  play('reducedTurn',.4*hz,undefined,()=>Math.PI);
  play('wrap',12,undefined,seam);
  play('reducedTurn',.4*hz);
  assert(Math.abs(actor.root.rotation.y)<1e-6,'reduced motion stalled steering');
  unit.setReduceMotion(false);
  play('attack',.5*hz+1,i=>i/hz);
  for(const reduced of [true,false]) {
    unit.setReduceMotion(reduced);
    pause();
    play('toggle',1,()=>.5);
    if(reduced)assert(!breath?.visible,'reduced motion left breath enabled');
    play('settling',Math.ceil(.2*hz),()=>.5);
    if(reduced)play('still',5,()=>.5);
  }
  // During the strike-to-hit blend both clips still contribute. Dropping
  // the strike on the settings change used to rotate the head by >1 rad.
  unit.showDuelHealth(unit.hp-1);
  play('impact',Math.ceil(.012*hz));
  unit.setReduceMotion(true);
  play('hitToggle',1);
  play('settling',Math.ceil(.2*hz));
  play('still',5);
  unit.setReduceMotion(false);
  play('recover',Math.ceil(.3*hz));
  camera.position.copy(origin).z+=500;
  play('charge',.3*hz+1,i=>i/hz);
  assert.equal(active(actor),levels[1]);
  play('strike',.2*hz,i=>.3+(i+1)/hz);
  unit.showDuelHealth(0);
  play('collapse',Math.ceil(hz*.83));
  assert.equal(unit.state,'broken');
  unit.shatter();
  scene.updateMatrixWorld(true);
  inspect('zero');
  play('exit',Math.floor(.94*hz));
  unit.updatePurification(.1);
  assert(!unit.group.visible && !actor.root.parent && !breath?.parent);
  unit.startChallenge();
  await hd.waitForHdActors();
  unit.setReduceMotion(true);
  unit.update(dt,target,true,true);
  assert.notEqual(rig.actor,actor);
  assert.equal(rig.actor.root.rotation.x,0);
  assert.equal(rig.actor.root.rotation.z,0);
  assert(!rig.actor.root.getObjectByName('hd-mouth-breath')?.visible);
});
assert(stats.actors>=2 && stats.contacts===models.length*6 && stats.overlap>0);
assert.equal(stats.interruptions,models.length*3);
assert(stats.resume>0 && stats.resume<.4 && stats.recover<.15,'snap after pause or impact');
assert(stats.wrap<.12 && stats.reducedTurn<.42 && stats.yawRate<=9+1e-6,'heading snapped across ±π or on reduced motion');
assert(stats.toggle<.38 && stats.hitToggle<.42 && stats.settling<.57,'motion setting cut a blend short');
assert(stats.still<1e-6,'reduced idle continued moving');
assert(stats.sockets>0 && stats.breaths>0 && stats.anchor<1e-5,'attachment escaped the active skeleton');
assert(stats.zero<1e-6 && stats.paused<1e-6,'zero-time sample moved an upper joint');
assert(stats.recoil>0 && stats.recoil<.4 && stats.recoilHead<.45,'single-frame impact snap');
assert(stats.flip<.5 && stats.leastTurn>.08,'abrupt body turn or a rigid gaze');
assert(stats.collapse<.5 && stats.exit<.35 && stats.exitDistance<.13,'discontinuous defeat animation');
console.log(JSON.stringify({pass:true,...stats}));
