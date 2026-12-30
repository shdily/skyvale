// node --single-threaded scripts/qa/hd-packed-motion.mjs [--web <web>] [--pack <dir>]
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
const overlay = new Set(['world/combat/ActionFighters.ts']);
// Only replace the unused procedural fallback actors, asset transport and
// renderer glue. Feed deterministic battle states to the real packed rigs,
// clips, IK and mixers.
const stubs = {
  'world/nodes/EnemySystem.ts':'export class EnemyUnit{}',
  'world/nodes/FoundationCompanion.ts':'export class FoundationCompanion{}',
  'world/nodes/ModelCompanion.ts':'export class ModelCompanion{}',
  'world/render/roamingModel.ts':'export function createRoamingModel(){} export function tintWildActor(){}',
  'world/render/roamingSupport.ts':'export class RoamingSupport{}',
  'app/appSave.ts':'export function readSaveRecord(){} export function writeSaveRecord(){}',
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

const {ActionFighters}=await load('combat/ActionFighters');
const {enemyMoves}=await load('combat/actionAI');
const {WORLD_ENEMIES}=await load('rpg/rpgContent');
const {MODEL_COMPANIONS}=await load('rpg/modelCompanions');
const {EXPANDED_SPECIES}=await load('rpg/petStats');
const defs=[...WORLD_ENEMIES,...MODEL_COMPANIONS,...EXPANDED_SPECIES];
const stats={bosses:0,actors:0,levels:0,updates:0,interruptions:0,pauseM:0,
  turnRad:0,interruptRad:0,interruptHeights:0,pawM:0,socketM:0,leases:0,
  stops:0,doubleSupport:0,driftM:0,brakeHeights:0};
const max=(key,v)=>{assert.ok(Number.isFinite(v),key);stats[key]=Math.max(stats[key],v)};
const pos=n=>new T.Vector3().setFromMatrixPosition(n.matrixWorld);
const quat=n=>new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(n.matrixWorld)).normalize();
const flat=()=>0;
const slope=(x,z)=>.048*x+.057*z;
const game={roster:{instances:[]},evolutionStages:{},completed:{}};
const bosses=models.filter(m=>m.kind==='boss');
assert.ok(bosses.length>=2,'The two packed opponents must be present');
const sweep=enemyMoves(defs.find(e=>e.id===bosses[0].entityId))[0];

async function run(m,lod){
  const seed={...defs.find(x=>x.id===m.entityId),hp:100,max:100};
  assert.ok(seed.id && seed.id===m.entityId,'Unrecognised packed actor');
  const boss=m.kind==='boss',move=boss?enemyMoves(seed)[0]:sweep;
  const ground=lod?slope:flat,dt=1/(lod?30:60);
  camera.position.set(0,1,lod?500:2);
  const body=side=>({team:[{...seed}],active:0,dx:0,dz:-side,x:0,z:4*side,
    moving:false,cast:null,dodge:0,stun:0,recovery:0});
  const state={player:body(1),foe:body(-1)};
  const pair=new ActionFighters({team:[seed],foes:[seed],mode:'field'},game,!!lod,ground,ground);
  parent.add(pair.group);
  await hd.waitForHdActors();
  assert.ok(pair.ready);
  const side=boss?'foe':'player',f=state[side],slot=pair.group.getObjectByName('arena-'+side);
  const root=slot.getObjectByName('hd-'+m.entityId);
  const level=()=>root.children.find(n=>n.visible&&n.name.startsWith('qa-level-')&&
    n.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
  const hull=pair.hull(side),h=pair.height(side);
  let radius;
  const hit=()=>pair.event({kind:'hit',side});
  function step(delta=dt,reduced=false){
    pair.update(state,delta,reduced);
    scene.updateMatrixWorld(true);
    assert.ok(pair.ready);
    radius??=pair.radius(side);
    assert.equal(pair.radius(side),radius);
    assert.equal(pair.hull(side),hull);
    assert.equal(pair.height(side),h);
    stats.updates++;
    const dominant=level();
    for(const name of m.sockets){
      const node=dominant.getObjectByName(name);
      const p=pos(node);
      max('socketM',p.distanceTo(pos(root.getObjectByName('hd-attachment-'+name))));
      if(node.userData.hdStance)max('pawM',Math.abs(p.y-ground(p.x,p.z)));
    }
  }
  function hold(s){for(let i=0;i<Math.ceil(s/dt);i++)step()}
  function snapshot(){
    const current=level();
    return [...m.bones,...m.sockets].map(name=>{
      const n=current.getObjectByName(name);
      return {p:pos(n),q:quat(n)};
    });
  }
  const pause=()=>{
    const before=snapshot();
    for(let i=0;i<3;i++)step(0);
    snapshot().forEach(({p,q},i)=>{
      max('pauseM',p.distanceTo(before[i].p));
      assert.ok(q.angleTo(before[i].q)<1e-6,'Pause changed active pose');
    });
  };
  const interrupt=apply=>{
    const before=snapshot();
    apply();
    step(.001);
    snapshot().forEach(({p,q},i)=>{
      max('interruptHeights',p.distanceTo(before[i].p)/h);
      max('interruptRad',q.angleTo(before[i].q));
    });
    stats.interruptions++;
  };
  hold(.36);
  assert.equal(level().name,'qa-level-'+lod);
  for(let i=0;i<Math.round(.25/dt);i++){
    f.z+=4.2*f.dz*dt;
    f.moving=true;
    step();
  }
  pause();
  f.moving=false;
  if(m.rig==='biped'){
    // Compare the actual soles, not the preview attachments. Walkers
    // transfer weight between feet. Small hoppers land both together.
    const soles=()=>m.sockets.flatMap(name=>{
      const obj=level().getObjectByName(name);
      const {hdStance:stance,hdClip:clip,hdPhase:phase}=obj.userData;
      return stance===undefined?[]:[{p:pos(obj),stance,clip,phase}];
    });
    const brake=reduced=>{
      let from=soles();
      assert.equal(from.length,2);
      assert.ok(from.every(s=>['walk','run'].includes(s.clip)));
      const walk=from[0].phase!==from[1].phase && from[0].clip==='walk';
      if(walk && from.every(s=>s.stance))stats.doubleSupport++;
      f.moving=false;
      for(let i=0;i<Math.ceil(.38/dt);i++){
        step(i?dt:.001,reduced);
        const to=soles();
        if(walk)assert.ok(to.some(s=>s.stance),'Walker lifted both feet at a stop');
        to.forEach(({p,stance},j)=>{
          const distance=p.distanceTo(from[j].p);
          if(!i)max('brakeHeights',distance/h);
          if(stance && from[j].stance)max('driftM',distance);
        });
        from=to;
      }
      assert.ok(from.every(s=>s.stance && s.clip==='idle'),'Unfinished recovery step');
      stats.stops++;
    };
    brake(false);
    for(const time of [.12,.34,.72]){
      f.moving=true;
      for(let i=0;i<Math.round(time/dt);i++){
        f.z+=4.2*f.dz*dt;
        step(dt,true);
      }
      brake(true);
    }
  } else hold(.38);
  const facing=quat(root);
  f.dz*=-1;
  step();
  max('turnRad',facing.angleTo(quat(root)));
  hold(.4);
  assert.ok(facing.angleTo(quat(root))>3.10,'Turn failed to converge');
  hit();hold(.10);
  interrupt(hit);
  hold(.4);
  const rest=snapshot();
  f.cast={move,elapsed:0};
  for(let i=0;i<Math.ceil(move.windup/dt);i++){
    f.cast.elapsed=Math.min(i*dt,.94*move.windup);
    step();
  }
  pause();
  assert.ok(snapshot().some(({q},i)=>q.angleTo(rest[i].q)>.12),'Lost the telegraph');
  interrupt(()=>{f.cast=null;f.stun=.86;hit()});
  for(let i=0;i<Math.round(.36/dt);i++){f.stun-=dt;step()}
  interrupt(()=>{f.team[0].hp=0});
  hold(.60);
  assert.equal(slot.userData.action,'down');
  pause();
  pair.dispose();
  await Promise.resolve();
  assert.ok(!root.parent && !pair.group.parent);
  assert.equal(bank.get(m.entityId).count,0);
  stats.levels++;
  stats.leases+=2;
}
for(const m of [...bosses,...models.filter(m=>m.kind!=='boss')]){
  bank.set(m.entityId,{model:m,levels:[await decode(m.lod0,0),await decode(m.lod1,1)],ready:Promise.resolve(),count:0});
  for(const lod of [0,1])await run(m,lod);
  stats.actors++;
  if(m.kind==='boss')stats.bosses++;
  bank.clear();
}
detach();
hd.disposeHdPool();
hooks.deregister();
console.log(JSON.stringify(stats));
assert.ok(stats.stops>=8 && stats.doubleSupport>0);
assert.ok(stats.driftM<.001 && stats.brakeHeights<.001);
assert.ok(stats.pauseM<1e-6);
assert.ok(stats.turnRad<.50);
assert.ok(stats.interruptHeights<.03 && stats.interruptRad<.07);
assert.ok(stats.pawM<.001 && stats.socketM<1e-6);
console.log('Packed battle motion PASS');
