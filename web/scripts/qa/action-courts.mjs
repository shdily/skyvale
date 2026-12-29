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
const {ActionRing}=await load('combat/ActionRing');
const {ActionEffects}=await load('combat/ActionEffects');
const {ARENA_RADIUS}=await load('combat/actionTypes');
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
const dimensions=new Set(),silhouettes=new Set(),paints=new Set();
const metrics={matches:matches.length,maxFaces:0,maxDraws:0,minRadius:Infinity,minSkyline:1,blocked:0,probes:0,resources:0};
assert.equal(gyms.length,8);
assert.equal(bosses.length,3);

function checkDeck(match) {
  const ring=new ActionRing(match), list=ring.group.children;
  const [floor,trim,flags]=list;
  const {uClock,uCourt,uRock,uGlaze}=floor.material.uniforms;
  assert.equal(list.length,3);
  assert.ok(!list.some(m=>m.material.transparent),'opaque stage only');
  let faces=0,disposed=0;
  for(const m of list) {
    const g=m.geometry;
    faces+=(g.index?.count ?? g.attributes.position.count)/3;
    for(const target of [g,m.material])target.addEventListener('dispose',()=>disposed++);
    for(const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
  }
  assert.ok(faces<5000,'mobile face budget');
  assert.ok(floor.geometry.parameters.radius>ARENA_RADIUS);
  const type=ring.group.userData.court;
  const attr=trim.geometry.attributes.position;
  let top=0, rear=0;
  for(let i=0;i<attr.count;i++) {
    const h=attr.getY(i),z=attr.getZ(i);
    if(h<=0)continue;
    const r=Math.hypot(attr.getX(i),z);
    metrics.minRadius=Math.min(metrics.minRadius,r);
    assert.ok(r>=ARENA_RADIUS+.03,'intrusion from '+type);
    assert.ok(z<0,'landmark in front of camera');
    if(z< -3 && h>1)rear++;
    top=Math.max(top,h);
  }
  if(type!=='standard') {
    assert.ok(uCourt.value>0 && rear>150 && top>2.5,type+' has no skyline');
    const luminance=c=>.2126*c.r+.7152*c.g+.0722*c.b;
    assert.ok(luminance(uRock.value)-luminance(uGlaze.value)>.18,'low inlay contrast');
    dimensions.add(uCourt.value);
    silhouettes.add(JSON.stringify(Array.from(attr.array)));
    paints.add(uRock.value.getHexString()+uGlaze.value.getHexString());
    if(match.mode==='gym')assert.equal(type,match.rule.id);
  } else assert.equal(uCourt.value,0);
  const dynamic=flags.geometry.attributes.position;
  const still=dynamic.array.slice();
  ring.update(.1,true);
  assert.deepEqual(dynamic.array,still);
  assert.equal(uClock.value,0);
  ring.update(.125,false);
  assert.notDeepEqual(dynamic.array,still);
  assert.equal(uClock.value,.125);
  const version=dynamic.version;
  ring.update(0,false);
  assert.equal(dynamic.version,version,'paused flag upload');
  assert.equal(trim.geometry.attributes.position,attr);
  assert.ok(dynamic.array.every(Number.isFinite));
  metrics.maxFaces=Math.max(faces,metrics.maxFaces);
  metrics.maxDraws=Math.max(list.length,metrics.maxDraws);
  ring.dispose();
  ring.dispose();
  assert.equal(disposed,6);
  assert.equal(list.length,0);
  metrics.resources+=disposed;
}
for(const match of matches) checkDeck(match);
for(const element of ['风','潮','岩'])checkDeck({mode:'wild',foes:[{element}]});
assert.deepEqual([dimensions.size,silhouettes.size,paints.size],[11,11,11]);

const body=(team,sign)=>({
  team,active:0,dx:0,dz:-sign,x:0,z:4*sign,moving:false,cast:null,dodge:0,stun:0,recovery:0,
});
// Use the same initial aim and perspective fit as ActionArena. The two
// inclinations cover wide phones and regular displays.
function openingCamera(fighters,aspect) {
  const pitch=(aspect>1.85?47:42)*Math.PI/180;
  const up=Math.sin(pitch),back=Math.cos(pitch);
  const widen=Math.max(1,aspect/(16/9));
  const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/Math.pow(widen,.35))*360/Math.PI);
  const tan=Math.tan(fov*Math.PI/360);
  const large=fighters.height('foe')>3.2;
  const y=large?1.15:.57;
  let distance=large?12:10.8;
  for(const [z,side] of [[-4,'foe'],[4,'player']]) {
    const h=fighters.height(side),width=T.MathUtils.clamp(h*.66,.82,3.4);
    for(const p of [-y-.42,h-y+.48]) {
      const v=back*p-up*(z-.45);
      const fit=Math.max((width+.35)/(tan*aspect*.62),Math.abs(v)/(tan*(v>0?.61:.52)));
      distance=Math.max(distance,back*(z-.45)+up*p+fit);
    }
  }
  const camera=new T.PerspectiveCamera(fov,aspect,.5,1500);
  camera.position.set(0,y+up*distance,.45+back*distance);
  camera.lookAt(0,y,.45);
  camera.updateMatrixWorld(true);
  return camera;
}

for (const match of matches) {
  const fighters=new ActionFighters(match,{completed:{},evolutionStages:{},roster:{instances:[]}},false);
  const venue=new ActionRing(match);
  const trim=venue.group.children[1].geometry.attributes.position;
  const state={player:body(match.team,1),foe:body(match.foes,-1),time:0,bolts:[],result:null};
  state.foe.stun=.6;
  const boss=match.mode==='field';
  for(const compact of boss?[false,true]:[false]) {
    const effects=new ActionEffects(compact,compact?undefined:side=>fighters.height(side));
    const reduced=compact;
    fighters.update(state,1/60,reduced);
    fighters.group.updateMatrixWorld(true);
    const blockers=[];
    fighters.group.getObjectByName('arena-foe').traverseVisible(m=>{
      if(m.isMesh && m.material.depthTest && (!m.material.transparent || m.material.opacity>.9))blockers.push(m);
    });
    assert.ok(blockers.length);
    effects.update(state,1/60,reduced);
    const air=effects.group.getObjectByName('action-facets');
    assert.ok(air.visible && air.material.depthTest,'no always-on-top overlay');
    const p=air.geometry.attributes.position;
    const used=p.data.updateRanges[0].count/p.data.stride;
    assert.equal(used%3,0);
    assert.ok(used<=120);
    for(const aspect of [16/9,2.2]) {
      const camera=openingCamera(fighters,aspect);
      // Measure the upper silhouette against a padded opening frame. Exclude
      // the flagstaffs, which are intentionally shared by all venues.
      if(!compact) {
        let total=0,inside=0;
        const point=new T.Vector3();
        for(let i=0;i<trim.count;i++) {
          point.fromBufferAttribute(trim,i);
          if(point.z> -3 || point.y<2.2)continue;
          total++;
          point.project(camera);
          if(Math.abs(point.y)<.86 && Math.abs(point.x)<.92)inside++;
        }
        assert.ok(total>0 && inside/total>.65,venue.group.userData.court+' outside the padded view');
        metrics.minSkyline=Math.min(metrics.minSkyline,inside/total);
      }
      // Six outer points of each star's long facet, all three stars.
      for(let j=0;j<3;j++)for(let k=0;k<6;k++) {
        const point=new T.Vector3().fromBufferAttribute(p,j*(used/3)+k);
        const ndc=point.clone().project(camera);
        assert.ok(Math.abs(ndc.x)<1 && Math.abs(ndc.y)<1);
        const ray=new T.Raycaster(camera.position,point.clone().sub(camera.position).normalize(),
          camera.near,point.distanceTo(camera.position)-.02);
        if(ray.intersectObjects(blockers,false).length)metrics.blocked++;
        metrics.probes++;
      }
    }
    state.foe.stun=0;
    effects.update(state,1/60,reduced);
    assert.ok(!air.visible,'stun left a stale marker');
    effects.dispose();
    state.foe.stun=.6;
  }
  fighters.dispose();
  venue.dispose();
}
assert.equal(metrics.blocked,0);
metrics.minRadius=+metrics.minRadius.toFixed(3);
metrics.minSkyline=+metrics.minSkyline.toFixed(3);
console.log('action-courts OK',metrics);
