// Run from web/ with node --single-threaded scripts/qa/action-courts.mjs
// Uses the shipped procedural geometry, with no textures, WebGL or HD leases.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url).href;
const fixtures={
  'world/nodes/assetRegistry.ts':'export const ASSET_TIER="oss",getHdModel=()=>null,getHdModels=()=>[]',
  'world/nodes/hdActors.ts':'export function acquireHd(){} export function prepareHd(){}',
  'world/render/macroTerrain.ts':'export const WATER_LEVEL=-20,sampleContinentHeight=()=>0',
  'world/render/pbrMaterials.ts':'export const getGroundContactAoTexture=()=>null',
  'scene3d/shared/studioKit.ts':'export const getGlowOrbTexture=()=>null; export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'world/render/painterly/worldUniforms.ts':'export const sampleWorldWind=out=>out.set(0,0,0)',
  'world/render/painterly/figure.ts':'import {MeshLambertMaterial} from "three"; export const figureOutdoors={value:1},figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p})',
  'world/render/painterly/globalAir.ts':'export function patchPainterlyAir(){}',
  'world/render/lodgeSites.ts':'export function guideLodgeCompanion(){} export function hitsLodge(){return false} export function nearLodge(){return false}',
  'app/appSave.ts':'export function readSaveRecord(){} export function writeSaveRecord(){}',
};
const hooks=registerHooks({
  resolve(id,c,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') && c.parentURL?.startsWith(src))id=new URL(id,c.parentURL).href;
    if(!id.startsWith(src))return next(id,c);
    if(!/\.(ts|json)$/.test(id))id+='.ts';
    return {url:id,format:'module',importAttributes:{},shortCircuit:true};
  },
  load(url,c,next) {
    if(!url.startsWith(src))return next(url,c);
    const stub=fixtures[url.slice(src.length)];
    const raw=stub?'':readFileSync(new URL(url),'utf8');
    const source=stub ?? (url.endsWith('.json')?'export default '+raw:stripTypeScriptTypes(raw,{mode:'transform'}));
    return {source,shortCircuit:true,format:'module'};
  },
});
const load=key=>import(src+'world/'+key+'.ts');
const {ActionFighters}=await load('combat/ActionFighters');
const {ActionEffects}=await load('combat/ActionEffects');
const {FieldFormation,openFormation}=await load('combat/fieldFormation');
const {FieldCamera}=await load('combat/FieldCamera');
const {WORLD_ENEMIES}=await load('rpg/rpgContent');
const {battleElementOf,ruleForGym}=await load('rpg/gymRules');
const {gyms}=JSON.parse(readFileSync(new URL('world/rpg/gymLeaders.json',src),'utf8'));
hooks.deregister();

const player={id:'foundation',hp:100,max:100,element:'风'};
const bosses=WORLD_ENEMIES.filter(d=>d.isBoss);
const matches=[
  ...gyms.map(g=>({mode:'gym',team:[player],rule:ruleForGym(g.id),
    foes:g.team.map(p=>({id:p.speciesId,element:battleElementOf(g.element),hp:100,max:100}))})),
  ...bosses.map((b,i)=>({mode:'field',team:[player],foes:[{
    id:b.id,archetype:b.archetype,element:['潮','岩','风'][i],boss:true,hp:100,max:100,
  }]})),
];
const body=(team,sign)=>({
  team,active:0,dx:0,dz:-sign,x:0,z:4*sign,moving:false,cast:null,dodge:0,stun:0,recovery:0,
});
const metrics={matches:matches.length,frames:0,minHero:1,maxHero:0,blocked:0,probes:0,stages:0};
assert.equal(gyms.length,8);
assert.equal(bosses.length,3);
const ground=(x,z)=>.07*x-.09*z;
const surface={range:(_x,_z,_u,_v,d)=>d};
const clear=()=>true;
function screen(camera,root,x,y,z){
  return new T.Vector3(x,y,z).applyMatrix4(root.matrixWorld).project(camera);
}
const inFrame=(p,margin)=>Math.max(Math.abs(p.x),Math.abs(p.y))<margin && Math.abs(p.z)<1;
function checkView(camera,root,lens,state,ally,fighters,hero,reduced) {
  const p=state.player,f=state.foe,pt=fighters.height('player'),ft=fighters.height('foe');
  lens.update(1/60,reduced,p,ally,f,pt,ft,hero);
  assert.ok(lens.locked && Math.abs(lens.bearing)<.001);
  assert.ok(Math.abs(lens.right.dot(lens.forward))<1e-8);
  const foot=screen(camera,root,p.x,ground(p.x,p.z),p.z);
  const head=screen(camera,root,p.x,ground(p.x,p.z)+hero,p.z);
  const size=(head.y-foot.y)/2;
  const msg=JSON.stringify({hero,foe:f.team[0].id,distance:f.z,aspect:camera.aspect,head,foot,size});
  assert(inFrame(foot,.81) && inFrame(head,.81),msg);
  assert(size>.25 && size<.47,msg);
  metrics.minHero=Math.min(size,metrics.minHero);
  metrics.maxHero=Math.max(size,metrics.maxHero);
  for(const [pos,height] of [[ally,pt],[f,Math.min(ft,3)]]) {
    for(const y of [0,height/2,height]) {
      const v=screen(camera,root,pos.x,ground(pos.x,pos.z)+y,pos.z);
      assert(inFrame(v,.91),JSON.stringify({v,pos,y,msg}));
    }
  }
  metrics.frames++;
}
for(const match of matches)for(const compact of [false,true]) {
  const root=new T.Group();
  // A camera or raycast which mistakes relative coordinates for world
  // space must fail even when the ground at the entry point happens to be 0.
  root.position.set(137.8,compact?1835.11:7.25,-209);
  const fighters=new ActionFighters(match,{completed:{},evolutionStages:{},roster:{instances:[]}},compact,ground);
  const state={player:body(match.team,1),foe:body(match.foes,-1),time:0,bolts:[],result:null};
  const ally=new FieldFormation(surface);
  const effects=new ActionEffects(compact,side=>fighters.height(side),ground);
  root.add(fighters.group,effects.group);
  assert(fighters.ready);
  const boss=match.mode==='field';
  const f=state.foe;
  f.hull=fighters.hull('foe');
  assert(f.hull>=.22 && (boss ? f.hull>3 : f.hull<1));
  const foe=fighters.group.getObjectByName('arena-foe');
  const friend=fighters.group.getObjectByName('arena-player');
  for(const distance of [boss?12:8,f.hull+.44]) {
    openFormation(state,{x:0,z:-Math.max(1,distance)});
    f.z=-distance;
    f.stun=.6;
    for(let i=0;i<32;i++){
      ally.update(state,1/60,fighters.radius('player'),f.hull);
      fighters.update(state,1/60,compact,ally);
    }
    assert(Math.hypot(ally.x,ally.z)>1);
    assert(Math.hypot(ally.x-f.x,ally.z-f.z)>f.hull+fighters.radius('player'));
    assert(foe.position.distanceTo(new T.Vector3(f.x,ground(f.x,f.z),f.z))<1e-6);
    assert(friend.position.distanceTo(new T.Vector3(ally.x,ground(ally.x,ally.z),ally.z))<1e-6);
    effects.update(state,1/60,compact);
    root.updateMatrixWorld(true);
    const blockers=[];
    foe.traverseVisible(m=>{
      if(m.isMesh && m.material.depthTest && (!m.material.transparent || m.material.opacity>.9))blockers.push(m);
    });
    assert(blockers.length);
    const air=effects.group.getObjectByName('action-facets');
    assert(air.visible && air.material.depthTest,'no always-on-top overlay');
    const p=air.geometry.attributes.position, used=p.data.updateRanges[0].count/p.data.stride;
    assert(used>0 && used%3===0 && used<=120);
    for(const aspect of [4/3,16/9,2.2])for(const hero of [1.74,2.06,2.48]) {
      const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/Math.pow(Math.max(1,aspect*9/16),.35))*360/Math.PI);
      const camera=new T.PerspectiveCamera(fov,aspect,.15,3500);
      camera.position.set(-6,1.7,5);
      camera.lookAt(3,0,-2);
      const before=camera.clone();
      const lens=new FieldCamera(camera,root,ground,clear);
      checkView(camera,root,lens,state,ally,fighters,hero,compact);
      // Six outer points of each star's long facet, all three stars.
      for(let j=0;j<3;j++)for(let k=0;k<6;k++) {
        const point=new T.Vector3().fromBufferAttribute(p,j*(used/3)+k).applyMatrix4(air.matrixWorld);
        const ndc=point.clone().project(camera);
        assert(inFrame(ndc,1),JSON.stringify({id:f.team[0].id,distance,hero,aspect,ndc}));
        const ray=new T.Raycaster(camera.position,point.clone().sub(camera.position).normalize(),
          camera.near,point.distanceTo(camera.position)-.02);
        if(ray.intersectObjects(blockers,false).length)metrics.blocked++;
        metrics.probes++;
      }
      lens.dispose();lens.dispose();
      assert(camera.position.equals(before.position) && camera.quaternion.equals(before.quaternion));
    }
    f.stun=0;
    effects.update(state,1/60,compact);
    assert(!air.visible,'stun left a stale marker');
    metrics.stages++;
  }
  effects.dispose();fighters.dispose();
  assert(!fighters.group.children.length && !effects.group.children.length);
}
assert.equal(metrics.blocked,0);
metrics.minHero=+metrics.minHero.toFixed(4);
metrics.maxHero=+metrics.maxHero.toFixed(4);
console.log('action-courts OK',metrics);
