// node --single-threaded scripts/qa/traveller-continuity.mjs [--web <web>] [--pack <dir>]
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
const overlay = new Set(['world/nodes/hdTraveller.ts','world/nodes/PlayerAdventurer.ts','world/nodes/hdMotion.ts']);
const stubs = {
  'world/nodes/assetRegistry.ts':`
    export const ASSET_TIER='hd-only',getHdModel=id=>globalThis.fieldAssets.get(id)?.model,
      getHdModels=()=>Array.from(globalThis.fieldAssets.values(),p=>p.model);`,
  'world/nodes/hdAssets.ts':`
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view}
      retain(m){return globalThis.fieldAssets.get(m.entityId)}
      release(){} dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts':`
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export const createHdContact=()=>new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));`,
  'app/settings.ts':'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};',
  'app/playtest.ts':'export const playtest=false;',
  'scene3d/manager/FrameStream.ts':'export function streamFor(){throw Error("Unexpected renderer");}',
  'qa/scene3d/shared/studioKit.ts':'export const getGlowOrbTexture=()=>null;',
  'qa/world/render/pbrMaterials.ts':'export const getGroundContactAoTexture=()=>null;',
  'world/render/painterly/figure.ts':`
    import {MeshLambertMaterial} from 'three';
    export const figureOutdoors={value:1},figurePaint=(color,_,o)=>new MeshLambertMaterial({color,...o});`,
};
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (id === 'three' || id.startsWith('three/')) return next(id,{...ctx,parentURL:src+'main.ts'});
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id=new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id,ctx);
    id=id.split('?')[0];
    if (!/\.\w+$/.test(id)) id+='.ts';
    // Only the avatar needs texture doubles. The controller loads the real
    // terrain helpers from these same modules without creating a renderer.
    if(ctx.parentURL===src+'world/nodes/PlayerAdventurer.ts' && stubs['qa/'+id.slice(src.length)])
      id=src+'qa/'+id.slice(src.length);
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
const {HdMotion}=await load('nodes/hdMotion');
const {PlayerAdventurer}=await load('nodes/PlayerAdventurer');
const {prepareTraveller}=await load('nodes/art/travellerMesh');
const {TRAVELLERS}=await load('rpg/travellers');
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget()};
const {GroundTravelController}=await load('render/GroundTravelController');
const scene=new T.Scene(), parent=new T.Group(), camera=new T.PerspectiveCamera();
parent.position.set(5,1.1,-13);
parent.rotation.y=-.74;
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

const models=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8')).models.filter(m=>m.kind==='traveller');
assert(models.length>0);
const id=TRAVELLERS[0].id;
await prepareTraveller(id);
const ground=(x,z)=>3+.023*x-.042*z+.11*Math.sin(.6*x);
const world=n=>n.getWorldPosition(new T.Vector3());
const stats={models:models.length,frames:0,transfers:0,overlap:0,planted:0,slide:0,seat:0,
  mount:0,dismount:0,arm:0,wristStep:0,turn:Infinity,walk:Infinity,sprint:Infinity,
  preserved:0,betweenTicks:0,paused:0,socket:0};
const peak=(key,value)=>stats[key]=Math.max(stats[key],value);
const least=(key,value)=>stats[key]=Math.min(stats[key],value);
const phone=[24,30,60].map(hz=>({hz,cases:0,frames:0,locks:0,turnRad:0,localRad:0,turnM:0,stretch:0,
  wristRad:0,handM:0,releaseRad:0,releaseM:0,pausedM:0}));

function checkPause(model,level) {
  const motion=new HdMotion(model,level.animations,level.scene),h=model.heightM;
  motion.advance(0,'run',h,6);
  assert.equal(motion.name,'run','initial pose needs no clock tick');
  for(const next of ['jump','ride','idle','walk']) {
    motion.advance(0,'run',h,6,.495);
    motion.advance(1/60,'walk',h,1);
    const held=motion.phase;
    assert(motion.name==='run' && held>.5,'test missed the suspended step');
    motion.advance(0,'walk',h,1);
    assert(motion.name==='run' && motion.phase===held,'pause consumed the delayed step');
    motion.advance(0,next,h,0,next==='walk' ? .25 : undefined);
    assert.equal(motion.name,next,'pause swallowed a new pose');
    if(next==='walk') assert.equal(motion.phase,.25,'pause swallowed a preview cursor');
  }
}

async function check(model,far) {
  const hero=new PlayerAdventurer(false,id,{id,entityId:model.entityId,height:model.heightM});
  parent.add(hero.group);
  const handle=hero.hd;
  handle.setGroundSampler(ground);
  await hd.waitForHdActors();
  assert(hero.ready);
  const levels=handle.root.children.filter(n=>n.name.startsWith('qa-level-'));
  assert.equal(levels.length,2);
  const point=new T.Vector3(),saddle=new T.Vector3(0,1.25,0);
  let yaw=0,walked=0,lastRide,prior={};
  function display(dt,ride,telemetry) {
    const w=parent.localToWorld(point.clone());
    point.y=ground(w.x,w.z)-parent.position.y;
    w.y=point.y+parent.position.y;
    camera.position.copy(w).z+=far?96:4;
    hero.updateGround(dt,point,yaw,telemetry,false,false,ride);
    if(ride)hero.alignRider(saddle.y);
    scene.updateMatrixWorld(true);
    const level=levels.find(n=>n.visible&&n.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
    assert(level);
    return level;
  }
  function sample(speed,turn=0,ride=false,dt=1/60,advance=speed*dt,transfer=false) {
    yaw+=turn*dt;
    walked+=advance;
    point.x+=advance*Math.sin(yaw);
    point.z+=advance*Math.cos(yaw);
    const level=display(dt,ride,{speed,walked,yawRate:turn,climb:0,strafe:0,
      flying:false,boosting:false,travelEpoch:2});
    if(levels.every(n=>n.visible))stats.overlap++;
    if(lastRide!==undefined && lastRide!==ride)stats.transfers++;
    lastRide=ride;
    const bone=name=>level.getObjectByName(name);
    const chest=bone('chest');
    const local=node=>chest.worldToLocal(world(node));
    const current={};
    for(const side of ['l','r']){
      const hand=bone('hand_'+side),arm=bone('upper_arm_'+side),sole=bone('socket_sole_'+side);
      const p=local(hand),foot=world(sole),stance=!!sole.userData.hdStance;
      if(ride)assert(!stance);
      const previous=prior[side];
      if(previous) {
        const delta=p.distanceTo(previous.p);
        if(stance && previous.stance){
          stats.planted++;
          peak('slide',foot.distanceTo(previous.foot));
        }
        if(transfer) {
          peak(ride?'mount':'dismount',delta);
          peak('arm',arm.quaternion.angleTo(previous.arm));
          peak('wristStep',hand.quaternion.angleTo(previous.hand));
        }
        if(dt===0)peak('paused',delta);
        if(speed && dt===1/120 && !advance) {
          stats.betweenTicks++;
          if(delta>1e-4)stats.preserved++;
        }
      }
      current[side]={p,foot,stance,arm:arm.quaternion.clone(),hand:hand.quaternion.clone()};
    }
    for(const name of ['socket_weapon','socket_offhand']) {
      if(bone(name))peak('socket',world(bone(name)).distanceTo(world(handle.socket(name))));
    }
    if(ride) peak('seat',hero.group.worldToLocal(world(handle.socket('socket_seat'))).distanceTo(saddle));
    prior=current;
    stats.frames++;
    return {wrist:bone('hand_l').rotation.x,hand:current.l.p};
  }

  for(let i=0;i<30;i++)sample(0);
  for(const [speed,key] of [[2.4,'walk'],[6.3,'run'],[10.4,'sprint']]) {
    let low=Infinity,high=-Infinity;
    for(let i=0;i<120;i++) {
      const {wrist}=sample(speed,0,false,1/120,i%2?0:speed/60);
      if(i>24) {low=Math.min(low,wrist);high=Math.max(high,wrist);}
    }
    if(key!=='run')least(key,high-low);
  }
  // Brake, turn on a planted foot, then turn back without taking a step.
  for(let i=0;i<22;i++)sample(0);
  let hand;
  for(let i=0;i<30;i++)hand=sample(0,3.6).hand;
  for(let i=0;i<30;i++) {
    const other=sample(0,-3.6).hand;
    if(i===29)least('turn',hand.distanceTo(other));
  }
  for(let i=0;i<40;i++)sample(5.35);
  // Run to ride and back, pause during the reach, reverse halfway through
  // reaching for the reins and cross detail levels during the final reach.
  for(const [riding,speed,n] of [[true,5,22],[false,0,23],[true,0,7],[false,8,25],[true,8,24],[false,0,22]]) {
    for(let i=0;i<n;i++) {
      if (riding && n===24 && i===4)far=!far;
      sample(speed,0,riding,1/60,speed/60,true);
      if(i===5 && n>12)for(let j=0;j<5;j++)sample(speed,0,riding,0);
    }
  }
  hero.setReduceMotion(true);
  for (const riding of [true,false]) {
    for(let i=0;i<15;i++)sample(0,0,riding,1/60,0,true);
  }

  // Replay touch input through the 60 Hz physics clock and its interpolated
  // display position. A synthetic yaw alone misses the reversal near zero
  // speed and the first interpolated sample after reduced motion turns off.
  const savedCamera=camera.position.clone();
  for(const row of phone) for(const sprint of [false,true]) {
    const {hz}=row, dt=1/hz, floor=()=>128;
    const player=new GroundTravelController({camera:new T.PerspectiveCamera(49,390/844,.1,1600),
      domElement:new EventTarget(),reduceMotion:false,visibleGround:floor,portalFloor:floor});
    player.usePhoneCamera();
    player.placeAt(-120,480,-Math.PI/2);
    hero.setReduceMotion(false);
    assert(player.setRiding(true));
    player.setMoveInput(0,1);
    let previous={},live;
    function advance(stage,frames) {
      for(let i=0;i<frames;i++) {
        player.update(dt);
        player.getVisualPlayerPosition(point);
        yaw=player.playerYaw+Math.PI;
        const level=display(dt,player.riding,player.telemetry);
        live=level;
        const chest=level.getObjectByName('chest'),current={};
        for(const side of ['l','r']) {
          const wrist=level.getObjectByName('hand_'+side);
          const sole=level.getObjectByName('socket_sole_'+side),ankle=sole.parent;
          const {hdStance:stance,hdClip:clip,hdStretch:stretch}=sole.userData;
          const pose=current[side]={hand:chest.worldToLocal(world(wrist)),wrist:wrist.quaternion.clone(),
            foot:world(sole),ankle:world(ankle),rotation:ankle.getWorldQuaternion(new T.Quaternion()),
            local:ankle.quaternion.clone(),stance};
          if (player.riding) continue;
          const before=previous[side];
          const angle=pose.rotation.angleTo(before.rotation),distance=pose.ankle.distanceTo(before.ankle);
          row.handM=Math.max(row.handM,pose.hand.distanceTo(before.hand));
          row.wristRad=Math.max(row.wristRad,pose.wrist.angleTo(before.wrist));
          row.stretch=Math.max(row.stretch,stretch??0);
          const gap=pose.foot.y-ground(pose.foot.x,pose.foot.z);
          assert(gap>=-1e-5 && (!stance || gap<.001),'boot lost the sloped surface');
          if(stance && before.stance) {
            row.locks++;
            peak('slide',pose.foot.distanceTo(before.foot));
            assert(angle<.001,'planted ankle spun around its contact');
          }
          if(stage==='reverse') {
            row.turnRad=Math.max(row.turnRad,angle);
            row.localRad=Math.max(row.localRad,pose.local.angleTo(before.local));
            row.turnM=Math.max(row.turnM,distance);
          }
          if(stage==='resume' && !i) {
            row.releaseRad=Math.max(row.releaseRad,angle);
            row.releaseM=Math.max(row.releaseM,distance);
            assert.equal(clip,sprint?'sprint':'run','resuming motion interrupted the stride');
          }
          // The first grounded frame exchanges the stirrup for the floor.
          // All subsequent turns must fit the available display interval.
          if(stage==='dismount' && !i) assert(angle<.5 && distance<.55*model.heightM,'dismount jump');
          else assert(angle<.15+22*dt,'ankle snapped on '+stage+' at '+hz+' Hz');
        }
        if(stage==='reverse') {
          const held=display(0,false,player.telemetry);
          for(const side of ['l','r']) {
            const ankle=held.getObjectByName('ankle_'+side);
            row.pausedM=Math.max(row.pausedM,world(ankle).distanceTo(current[side].ankle));
            assert(ankle.getWorldQuaternion(new T.Quaternion()).angleTo(current[side].rotation)<1e-4,
              'paused turn rotated the ankle');
          }
        }
        previous=current;
        row.frames++;
      }
    }
    advance('ride',hz/2);
    assert(player.setRiding(false));
    if(sprint) player.setSprintInput(true);
    else player.setSpeedMultiplier(1.2);
    advance('dismount',2*Math.ceil(hz*.4));
    const heading=yaw,startLevel=live;
    if(!sprint) far=!far;
    player.setMoveInput(0,-1);
    advance('reverse',Math.ceil(hz*.45));
    assert(Math.cos(heading-yaw)<-.99,'reversal missed the opposite heading');
    if(!sprint) {
      assert(live!==startLevel,'reversal did not cross detail levels');
      far=!far;
    }
    for(const reduced of [true,false]) {
      player.setReduceMotion(reduced);
      hero.setReduceMotion(reduced);
      advance(reduced?'reduce':'resume',Math.ceil(hz*.45));
    }
    player.dispose();
    row.cases++;
  }
  camera.position.copy(savedCamera);
  hero.dispose();
}
for(const model of models) {
  const levels=[await decode(model.lod0,0),await decode(model.lod1,1)];
  checkPause(model,levels[0]);
  bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
  for(const far of [false,true]) await check(model,far);
  bank.clear();
}
detach();
hd.disposeHdPool();
hooks.deregister();
assert(stats.overlap>0 && stats.transfers===16*models.length,'missing detail switch or mount reversal');
assert(stats.planted>200*models.length && stats.slide<.001,'foot slid during stance');
assert(stats.seat<1e-6 && stats.socket<1e-6,'saddle or weapon detached from bone');
assert(stats.mount<.145 && stats.dismount<.145,'hand jumped relative to the chest');
assert(stats.arm<.33 && stats.wristStep<.075,'arm rotation discontinuity');
assert(stats.paused<1e-6,'arms continued reaching at zero dt');
assert(stats.turn>.05 && stats.walk>.07 && stats.sprint>.10,'rigid elbows or wrists');
assert(stats.preserved>stats.betweenTicks*.92,'arm swing paused between physics ticks');
for(const row of phone) {
  assert(row.cases===4*models.length && row.locks>row.cases*row.hz*.3,'missing phone contacts');
  assert(row.turnM*row.hz<20 && row.stretch<.03,'boot swept too far or stretched the shin');
  assert(row.localRad<1.25,'ankle twisted sharply relative to the shin');
  assert(row.pausedM<1e-6,'paused turn advanced the ankle');
  assert(row.handM*row.hz<6.5 && row.wristRad*row.hz<2.4,'hand jumped during touch input');
  assert(row.releaseM*row.hz<16 && row.releaseRad<.25,'ankle jumped on motion restore');
}
console.log(JSON.stringify({pass:true,...stats,phone}));
