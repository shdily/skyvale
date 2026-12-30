// node --single-threaded scripts/qa/field-traveller.mjs [--web <web>] [--pack <dir>] [--oss]
// CPU only. No files, IDs, textures, renderer output or scene captures are exported.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const {values} = parseArgs({options:{web:{type:'string'},pack:{type:'string'},oss:{type:'boolean'}}});
const local = fileURLToPath(new URL('../../',import.meta.url));
const web = resolve(values.web ?? local);
const src = pathToFileURL(resolve(web,'src')+'/').href;
const pack = resolve(values.pack ?? resolve(web,'private-assets/hd-pack'));
const bank = globalThis.fieldAssets = new Map();
const overlay = new Set(['world/nodes/hdTraveller.ts','world/nodes/PlayerAdventurer.ts']);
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
  'scene3d/shared/studioKit.ts':'export const getGlowOrbTexture=()=>null;',
  'world/render/pbrMaterials.ts':'export const getGroundContactAoTexture=()=>null;',
  'world/render/painterly/figure.ts':`
    import {MeshLambertMaterial} from 'three';
    export const figureOutdoors={value:1},figurePaint=(color,_,o)=>new MeshLambertMaterial({color,...o});`,
  'world/render/painterly/worldUniforms.ts':'export const sampleWorldWind=v=>v.set(.12,0,-.09);',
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
const {PlayerAdventurer}=await load('nodes/PlayerAdventurer');
const {prepareTraveller}=await load('nodes/art/travellerMesh');
const {TRAVELLERS}=await load('rpg/travellers');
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
const metrics={oss:0,hd:0,lods:0,steps:0,casts:0,planted:0,restores:0,
  maxFootError:0,maxOriginError:0,maxReturnError:0,minSweep:Infinity,minReach:Infinity};
const world=node=>node.getWorldPosition(new T.Vector3());
const ground=(x,z)=>3+.023*x-.042*z+.11*Math.sin(.6*x);
const telemetry={speed:0,flying:false,boosting:false,climb:0,strafe:0,yawRate:0};
const position=new T.Vector3(), origin=new T.Vector3(), direction=new T.Vector3();
const frame=1/60;
const limit=(key,error,allowed=1e-6)=>{
  metrics[key]=Math.max(metrics[key],Math.abs(error));
  assert(metrics[key]<allowed,key+' '+metrics[key]);
};
// Exercise the displayed pose, after both the animation mixer and the IK pass.
// Simulate a 120 Hz screen with a fresh physics sample on alternate frames.
const motion = { cadence:0, support:0, maxSlide:0, elbow:Infinity, bank:Infinity,
  seatError:0, airborne:0, breaks:0, cancelStep:0 };
function travel(hero,avatar,far) {
  const actor=hero.hd, point=new T.Vector3(1,0,-.4);
  let yaw=0, walked=0;
  const live=()=>actor ? actor.root.children.find(n=>n.visible &&
    n.getObjectByProperty('isSkinnedMesh',true)?.castShadow) : avatar;
  function draw(dt,speed,advance,turn=0,flying=false,riding=false) {
    yaw+=turn*dt;
    point.x+=advance*Math.sin(yaw);
    point.z+=advance*Math.cos(yaw);
    walked+=advance;
    const w=parent.localToWorld(point.clone());
    point.y=ground(w.x,w.z)-parent.position.y+(flying?15:0);
    camera.position.copy(w).z+=far?96:4;
    const flightPose=flying ? {phase:'dive',air:1,dive:.85,boost:.4,climb:0,pitch:1.26,
      bank:turn>0?-.44:.44,verticalSpeed:-5,height:15,flight:2} : undefined;
    hero.updateGround(dt,point,yaw,{...telemetry,walked,speed,travelEpoch:12,yawRate:turn,
      flying,flightPose},flying,false,riding);
    if (riding) hero.alignRider(1.27);
    scene.updateMatrixWorld(true);
    return live();
  }
  for(let i=0;i<20;i++) draw(frame,0,0);
  if (actor) {
    const last=new Map();
    for (const [speed,clip] of [[2.4,'walk'],[6.3,'run'],[10.4,'sprint']]) {
      let lo=Infinity, hi=-Infinity;
      for(let f=0; f<110; f++) {
        const level=draw(1/120,speed,f%2 ? 0 : speed/60);
        for (const side of ['l','r']) {
          const foot=level.getObjectByName('socket_sole_'+side);
          const p=world(foot);
          if (foot.userData.hdStance) {
            if(last.has(side)) {
              motion.support++;
              motion.maxSlide=Math.max(motion.maxSlide,p.distanceTo(last.get(side)));
            }
            last.set(side,p);
          } else last.delete(side);
          if(f>24) assert.equal(foot.userData.hdClip,clip,'clip flickered while maintaining speed');
        }
        if(f>24) {
          const angle=level.getObjectByName('forearm_l').rotation.x;
          lo=Math.min(lo,angle);
          hi=Math.max(hi,angle);
        }
        motion.cadence++;
      }
      motion.elbow=Math.min(motion.elbow,hi-lo);
      assert(hi-lo>.095,'stiff elbow through '+clip);
    }
    for(let i=0;i<4;i++) draw(frame,5.4,0);
    assert.equal(live().getObjectByName('socket_sole_l').userData.hdClip,'idle','frozen actor kept walking');
  }
  for(let i=0;i<18;i++) draw(frame,5,5*frame,0,false,true);
  const mount=live();
  const local=n=>hero.group.worldToLocal(world(mount.getObjectByName(n)));
  const spread=()=>Math.abs(local('shin_l').x-local('shin_r').x);
  const ridingSpan=spread(), chest=mount.getObjectByName('chest');
  const restPitch=chest.rotation.x;
  let bank;
  for (const turn of [1.8,-1.8]) {
    for(let f=0; f<32; f++) {
      const level=draw(frame,24,24*frame,turn,true,true);
      assert.equal(level,mount);
      assert(spread()>=ridingSpan*.95,'rider released the saddle');
      if (actor) {
        const seat=hero.group.worldToLocal(world(actor.socket('socket_seat')));
        motion.seatError=Math.max(motion.seatError,Math.abs(seat.y-1.27));
        for(const foot of ['socket_sole_l','socket_sole_r'])
          assert(!level.getObjectByName(foot).userData.hdStance,'airborne foot was planted');
      } else assert(Math.abs(level.getObjectByName('hips').position.y-1.375)<1e-6);
      motion.airborne++;
    }
    assert(chest.rotation.x>restPitch+.07,'the rider did not brace into the air');
    if(bank==null) bank=chest.rotation.z;
    else motion.bank=Math.min(motion.bank,chest.rotation.z-bank);
    const plume=hero.group.getObjectByName('flight-condensation');
    assert(plume?.visible && plume.geometry.drawRange.count>0,'missing riding wake');
  }
  draw(frame,0,0);
  assert(!hero.group.getObjectByName('flight-condensation').visible);
}
async function check(id,model) {
  const hero=new PlayerAdventurer(false,id,model ? {id,entityId:model.entityId,height:model.heightM} : undefined);
  const root=hero.group;
  const followers=['model-companion','foundation-companion','visiting-partner'].map((name,i)=>{
    const follower=new T.Group();
    follower.name=name;
    follower.visible=i!==1;
    root.add(follower);
    return follower;
  });
  const other=new T.Group();
  root.add(other);
  parent.add(root);
  hero.hd?.setGroundSampler(ground);
  await hd.waitForHdActors();
  assert(hero.ready);
  const actor=hero.hd;
  assert.equal(!!actor,!!model);
  const avatar=root.getObjectByName('adventurer_asset');
  const lantern=root.getObjectByName('inner-orbit').parent;
  const oldParent=avatar.parent;
  const h=hero.fieldBattleHeight;
  assert(h>1 && h<4);
  const state={result:null,player:{moving:false,stun:0,dodge:0,recovery:0,cast:null}};
  const b=state.player;
  const yaw=1.14;
  let level;
  const localOrigin=()=>root.worldToLocal(origin.clone());
  const step=(dt=frame,reduced=false)=>{
    position.y=ground(position.x,position.z);
    hero.updateFieldBattle(dt,position,yaw,state,reduced);
    scene.updateMatrixWorld(true);
    assert(hero.fieldBattleOrigin(origin));
    assert.equal(hero.group,root);
    assert.equal(root.parent,parent);
    assert.equal(avatar.parent,oldParent);
    assert.equal(hero.hd,actor);
    assert(other.visible && !lantern.visible && followers.every(n=>!n.visible));
    assert(world(root).distanceTo(position)<1e-6);
    assert(root.getWorldDirection(direction).dot(new T.Vector3(Math.sin(yaw),0,Math.cos(yaw)))>.999999);
    const local=localOrigin();
    assert(Number.isFinite(local.lengthSq()) && local.y>0 && local.y<1.15*h);
    if (actor) {
      level=actor.root.children.find(n=>n.name.startsWith('qa-level-') && n.visible &&
        n.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
      assert(level);
      for (const side of ['l','r']) {
        const sole=level.getObjectByName('socket_sole_'+side);
        if (sole.userData.hdStance) {
          const p=world(sole);
          limit('maxFootError',p.y-ground(p.x,p.z),.001);
          metrics.planted++;
        }
      }
      for (const name of ['socket_weapon','socket_offhand','socket_shoulder']) {
        const ref=level.getObjectByName(name), slot=actor.socket(name);
        if (ref && slot) limit('maxOriginError',world(ref).distanceTo(world(slot)));
      }
    } else level=avatar;
    const grips=actor ? ['socket_weapon','socket_offhand'] : ['trail_sabre'];
    limit('maxOriginError',Math.min(...grips.map(name=>world(level.getObjectByName(name)).distanceTo(origin))));
    metrics.steps++;
    return local;
  };
  const send=(kind,move,side='player')=>hero.fieldBattleEvent({kind,move,side,x:0,z:0});
  const walk=(direction=1)=>{
    position.x+=Math.sin(yaw)*frame*4.2*direction;
    position.z+=Math.cos(yaw)*frame*4.2*direction;
  };
  for (const far of actor ? [false,true] : [false]) {
    travel(hero,avatar,far);
    state.result=null;
    Object.assign(b,{moving:false,stun:0,dodge:0,recovery:0,cast:null});
    position.set(17,0,-18);
    camera.position.copy(position).add(new T.Vector3(0,2,far?95:4));
    hero.updateGround(frame,new T.Vector3(1,.6,-.4),-.29,telemetry);
    scene.updateMatrixWorld(true);
    const entry=world(root), entryQ=root.quaternion.clone(), eye=hero.eyePosition(new T.Vector3());
    const before=followers.map(n=>n.visible);
    assert(!hero.fieldBattleOrigin(origin));
    hero.beginFieldBattle();
    hero.beginFieldBattle();
    for (let i=0;i<17;i++) step();
    if (actor) {
      assert.equal(level.name,'qa-level-'+Number(far));
      metrics.lods++;
    }
    const rest=step(0);
    send('hit',undefined,'foe');
    send('cast',{shape:'arc'},'foe');
    assert(step(0).distanceTo(rest)<1e-5,'opponent event moved the hero');
    const chest=level.getObjectByName('chest');
    const idle=chest.quaternion.clone();
    for (const shape of ['arc','bolt','dash','line','disk','guard','heal']) {
      const move={id:shape,shape,windup:.2,recovery:.3};
      send('cast',move);
      b.moving=shape==='arc';
      b.cast={move,elapsed:0};
      let from, peak=0, strides=new Set(), trail=false;
      for (let i=1;i<=30;i++) {
        if (b.moving) walk();
        if (i<12) b.cast.elapsed=i*frame;
        else {b.cast=null;b.recovery=(30-i)*frame;}
        const p=step();
        if (i===6) from=p;
        if (i===12) {
          if (shape==='bolt') {
            metrics.minReach=Math.min(metrics.minReach,p.z/h);
            assert(p.z>.13*h,'spell stopped short');
          }
          if (actor) {
            const paused=step(0);
            assert(p.distanceTo(paused)<1e-5,'paused pose drift');
          }
        }
        if (shape==='arc') {
          if (from) peak=Math.max(peak,Math.abs(p.x-from.x)/h);
          trail ||= hero.swingArc.visible;
          const ankle=level.getObjectByName('ankle_l');
          strides.add(Math.round(root.worldToLocal(world(ankle)).z*1000));
        }
      }
      if (shape==='arc') {
        metrics.minSweep=Math.min(metrics.minSweep,peak);
        assert(peak>.12,'insufficient cross-body sweep');
        assert(trail && strides.size>12,'walking attack stopped gait or trail');
      }
      metrics.casts++;
    }
    for (let i=0;i<15;i++) step();
    const spell={id:'cast',shape:'disk',windup:.4,recovery:.36};
    send('cast',spell);
    b.cast={move:spell,elapsed:.21};
    step();
    const hand=level.getObjectByName('forearm_l');
    const previous=hand.quaternion.clone();
    send('dodge');
    b.cast=null;
    b.dodge=.38;
    step();
    motion.cancelStep=Math.max(motion.cancelStep,hand.quaternion.angleTo(previous));
    motion.breaks++;
    b.dodge=0;
    for(let i=0;i<14;i++) step();
    send('crit');
    step();
    assert(chest.quaternion.angleTo(idle)>.11,'missing hit reaction');
    send('break');
    b.stun=.4;
    step();
    b.stun=0;
    send('dodge');
    b.dodge=.20;
    position.x-=Math.cos(yaw)*.16;
    position.z+=Math.sin(yaw)*.16;
    step();
    assert(chest.rotation.z>.18,'evade did not lean into sidestep');
    position.x+=Math.cos(yaw)*.16;
    position.z-=Math.sin(yaw)*.16;
    step();
    assert(chest.rotation.z<-.18,'opposite evade did not switch side');
    b.dodge=0;
    const move={id:'reduced',shape:'arc',windup:.2,recovery:.3};
    send('cast',move);
    b.cast={move,elapsed:.17};
    for(let i=0;i<4;i++) step(frame,true);
    assert(!hero.swingArc.visible);
    b.cast=null;
    send('down');
    send('swap');
    step();
    for(let i=0;i<20;i++) step();
    const up=hero.eyePosition(new T.Vector3()).y;
    send('down');
    state.result='lost';
    for(let i=0;i<22;i++) step();
    assert(hero.eyePosition(new T.Vector3()).y<up-h*.10,'defeat did not lower stance');
    hero.endFieldBattle();
    hero.endFieldBattle();
    assert(!hero.fieldBattleOrigin(origin));
    assert.deepEqual(followers.map(n=>n.visible),before);
    assert(lantern.visible && other.visible && !hero.swingArc.visible);
    limit('maxReturnError',world(root).distanceTo(entry));
    limit('maxReturnError',root.quaternion.angleTo(entryQ));
    limit('maxReturnError',hero.eyePosition(new T.Vector3()).distanceTo(eye));
    metrics.restores++;
    hero.interactWithPartner('cheer',followers[0]);
    for (let i=0;i<28;i++) hero.updateGround(frame,root.position,root.rotation.y,telemetry);
    assert(hero.partner.active && hero.partner.weight>.1,'exploration interaction was lost');
    hero.cancelPartnerAction();
    hero.triggerFire();
    for (let i=0;i<14;i++) hero.updateGround(frame,root.position,root.rotation.y,telemetry);
    if (!model && id==='alder') {
      // The original archer draws a bow instead of making a sabre trail.
      assert(!hero.swingArc.visible,'archer should not swing a sword in exploration');
      assert(hero.bowDirection.x < -1.4 && hero.bowDirection.z < -1.3,'archer did not draw the bow');
      for(let i=0;i<22;i++) hero.updateGround(frame,root.position,root.rotation.y,telemetry);
      assert(Math.abs(hero.bowDirection.x+.11)<1e-6,'bow did not return to rest');
    } else assert(hero.swingArc.visible,'exploration attack was lost');
  }
  for (const node of [...followers,other]) node.removeFromParent();
  hero.dispose();
  assert(!root.parent);
}
for (const entry of TRAVELLERS) {
  await prepareTraveller(entry.id);
  await check(entry.id);
  metrics.oss++;
}
if (!values.oss && (values.pack || existsSync(resolve(pack,'pack-manifest.json')))) {
  const models=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8')).models.filter(m=>m.kind==='traveller');
  assert(models.length>0);
  for (const model of models) {
    const levels=[await decode(model.lod0,0),await decode(model.lod1,1)];
    bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
    await check(TRAVELLERS[0].id,model);
    metrics.hd++;
    bank.clear();
  }
  assert(metrics.planted>0 && metrics.lods===metrics.hd*2);
}
detach();
hd.disposeHdPool();
hooks.deregister();
assert(motion.seatError<.001 && motion.bank>.18 && motion.cancelStep<.32,JSON.stringify(motion));
if(metrics.hd) assert(motion.support>100 && motion.maxSlide<.001,JSON.stringify(motion));
console.log(JSON.stringify({pass:true,...metrics,motion}));
