// Run from web/ with node --single-threaded scripts/qa/companion-space.mjs.
// Production controller and posed OSS meshes on the actual quay and cottage plans.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const root = pathToFileURL(resolve('src') + sep);
const report = {ok:false,lamps:[],doors:0,rotations:0,roam:{},contacts:0,errors:[]};
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="oss",getHdModel=()=>undefined,getHdModels=()=>[]',
  'world/render/painterly/globalAir.ts':'export function patchPainterlyAir(){}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null} export function createBrushedBronzeMaterial(){} export function createWeatheredStoneMaterial(){}',
  'scene3d/shared/studioKit.ts': 'export function makeSeededRandom(){throw Error("Unexpected world build")} export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){throw Error("Unexpected save")}',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) id = new URL(id,ctx.parentURL).href;
    if (!id.startsWith(root.href)) return next(id,ctx);
    if (!/\.(ts|json)(\?|$)/.test(id)) id += '.ts';
    return { url:id, format:'module', importAttributes:{}, shortCircuit:true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(root.href)) return next(url,ctx);
    const key = url.slice(root.href.length);
    let source = fixtures[key];
    if (!source) {
      const text = readFileSync(new URL(url),'utf8');
      source = /\.json(\?|$)/.test(key)
        ? 'const data='+text+';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(text,{ mode:'transform' });
    }
    return { format:'module',source,shortCircuit:true };
  },
});
globalThis.window = new EventTarget();
window.innerHeight = 900;
const load = name => import(new URL('world/'+name+'.ts',root));


async function run() {
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  await prepareTraveller('rowan');
  const { PlayerAdventurer } = await load('nodes/PlayerAdventurer');
  const { FoundationCompanion } = await load('nodes/FoundationCompanion');
  const { ModelCompanion } = await load('nodes/ModelCompanion');
  const { VisitingPartner } = await load('nodes/VisitingPartner');
  const { getPartnerContact } = await load('nodes/partnerContact');
  const { GroundTravelController } = await load('render/GroundTravelController');
  const { WATER_LEVEL,sampleContinentHeight } = await load('render/macroTerrain');
  const { companionById } = await load('rpg/modelCompanions');
  const camera = new THREE.PerspectiveCamera(49,16/9,.1,1500);
  const cruise = new GroundTravelController({ camera, domElement:new EventTarget(),
    reduceMotion:false, visibleGround:sampleContinentHeight });
  const hero = new PlayerAdventurer(false,'rowan');
  const mount = new FoundationCompanion(false), pet = new ModelCompanion();
  const visitor = new VisitingPartner(cruise,false);
  hero.group.add(pet.group,mount.group,visitor.group);

  const { companionPoseClear, companionSweepClear, fitCompanionSlot }=await load('nodes/companionSpace');
  const { LODGES, LAKE_HOME, guideLodgeCompanion }=await load('render/lodgeSites');
  const { QUAY_POSTS:q }=await load('render/painterly/quay');
  const { CompanionRoam }=await load('nodes/CompanionRoam');
  const body=mount.body;
  const spawn=cruise.getPlayerPosition();
  const poleX=q.first-q.stride,poleZ=q.axis+2.66,poleY=WATER_LEVEL+1.55+1.48;
  const xyz=p=>p.toArray().map(x=>+x.toFixed(3));
  const point=new THREE.Vector3();
  const place=(x,z,yaw=Math.PI/2)=>{
    assert(cruise.restoreGroundPosition(x,z,yaw),'unreachable player '+[x,z]);
    const pos=cruise.getVisualPlayerPosition(new THREE.Vector3());
    hero.updateGround(.04,pos,cruise.playerYaw+Math.PI,cruise.telemetry);
    hero.group.updateMatrixWorld(true);
  };

  // The production lamp is a tapered cylinder with 24 sides. Work in its
  // local frame and inspect the actual deformed vertices, including skinning.
  // Check all faces analytically using the closest polygon normal.
  function insideLamp(group) {
    let inside=0, vertices=0;
    group.updateWorldMatrix(true,true);
    group.traverseVisible(mesh=>{
      if (!mesh.isMesh || mesh.material.visible===false || mesh.material.opacity<.7) return;
      for(let i=0; i<mesh.geometry.attributes.position.count; ++i) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
        vertices++;
        const dy=point.y-poleY;
        if (Math.abs(dy)>=1.45) continue;
        const dx=point.x-poleX, dz=point.z-poleZ;
        if (dx*dx+dz*dz>=.16*.16) continue;
        const turn=Math.PI/12, angle=THREE.MathUtils.euclideanModulo(Math.atan2(dx,dz),turn)-turn*.5;
        const width=.145-.03*dy/2.90;
        if (Math.hypot(dx,dz)*Math.cos(angle)<width*Math.cos(turn*.5)) ++inside;
      }
    });
    assert(vertices>100,group.name+' invisible');
    return inside;
  }
  // A paused follower still checks obstacles through its surface argument.
  // Expose only the real terrain sampler for the uncorrected control pose.
  const groundOnly={sampleVisualGround:cruise.sampleVisualGround.bind(cruise)};
  function lampFrame(x,z,large,paused=false) {
    place(x,z);
    const group=large?mount.group:pet.group;
    const pose=(range,surface)=>{
      if (large) mount.update(.04,true,false,false,0,false,surface,0,range);
      else pet.update(.04,false,false,false,range,0,surface,0);
    };
    pose(undefined,groundOnly);
    const initial=xyz(group.position), scale=group.scale.clone();
    const before=insideLamp(group);
    assert(Math.abs(group.position.y)<3 && before>0,'fixture missed lamp '+[x,z,large]);
    pose(paused?undefined:cruise,cruise);
    const after=insideLamp(group);
    assert(Number.isFinite(group.position.length()) && Math.abs(group.position.y)<3,'off the pier');
    assert.deepEqual(group.scale,scale);
    assert.equal(insideLamp(hero.avatar),0);
    assert.equal(after,0,'post after fit '+[x,z,large]);
    assert.equal(cruise.getPlayerPosition().x,x);
    assert.equal(cruise.getPlayerPosition().z,z);
    report.lamps.push({x:+x.toFixed(3),z,large,paused,before,after,initial,slot:xyz(group.position)});
  }
  for (const dx of [1.3,.48,0,-.85]) lampFrame(poleX+dx,10.61,true);
  lampFrame(poleX,11.62,true);
  assert(report.lamps.some(l=>l.before>0 && l.large),'missed lamp collision');
  mount.update(.04,false,false,false,0,false);
  // Reset the selected flank between the walking and menu cases. Each
  // must independently clear the very same post from the obstructed side.
  for (const paused of [false,true]) {
    pet.setSpecies(companionById('moss'));
    lampFrame(poleX-.46,11.45,false,paused);
    pet.setSpecies(undefined);
  }

  // The regular side is occupied. Check the alternate side with a real
  // skinned visitor, including a traveller replacement during contact.
  place(poleX,11.62);
  await prepareTraveller('reef');
  for (const [index,action] of ['feed','pet','highFive'].entries()) {
    assert(visitor.visitSpaceCheck('mist-fox'));
    visitor.select('mist-fox',index===0,'instance-'+index);
    assert(visitor.present && visitor.ready);
    visitor.play(action);
    hero.interactWithPartner(action,visitor.group,visitor.lift);
    for (let tick=0;tick<13;tick++) {
      if (!index && tick===8) assert(hero.setTraveller('reef'));
      hero.updateGround(.04,cruise.getVisualPlayerPosition(point),cruise.playerYaw+Math.PI,cruise.telemetry);
      visitor.update(.04,false);
      if (tick!==0 && tick!==8 && tick!==12) continue;
      assert(Number.isFinite(visitor.group.position.length()));
      assert(visitor.group.position.x<0,'visitor used blocked flank');
      assert.equal(insideLamp(visitor.group),0,action+' guest');
      assert.equal(insideLamp(hero.avatar),0,action+' traveller');
      if (tick) {
        const contact=getPartnerContact(visitor.group);
        assert(contact?.target.isSkinnedMesh && contact.point && hero.partner.active);
        report.contacts++;
      }
    }
    hero.cancelPartnerAction();
    visitor.select();
    assert(!visitor.present && !getPartnerContact(visitor.group));
  }

  // Every real doorway, both travel directions, a small oblique approach,
  // and three lateral lines through the door and up to the service counter.
  for (const lodge of LODGES) {
    const {d,at,yaw,counter}=lodge;
    for (const v of [d+2,d+1,d,d-.9,d-1.85,.2,counter+1.45]) {
      for (const lean of [0,.11,Math.PI]) for (const side of [-.32,0,.32]) {
        const [x,z]=at(side,v);
        place(x,z,yaw+lean);
        const player=cruise.getPlayerPosition();
        const p={x:2.12,z:.56};
        guideLodgeCompanion(hero.group,p);
        const label=[lodge.id,v,lean,side].join('/');
        assert(fitCompanionSlot(cruise,hero.group,p,0,body),label+' no safe position');
        assert(companionPoseClear(cruise,hero.group,p.x,p.z,0,body),label+' blocked');
        assert.deepEqual(cruise.getPlayerPosition(),player,label+' pushed player');
        report.doors++;
      }
    }
    const [x,z]=at(0,d);
    place(x,z,yaw);
    assert(cruise.petPoseClear(x,z,yaw,body),lodge.id+' folded');
    assert(!cruise.petPoseClear(x,z,yaw+Math.PI/2,body),lodge.id+' broadside');
    assert(!cruise.petPoseClear(x,z,yaw,{...body,height:lodge.lintel+.12}),lodge.id+' lintel');
  }
  assert(report.doors>=630);
  const [gx,gz]=LAKE_HOME.at(0,LAKE_HOME.d);
  place(gx,gz,LAKE_HOME.yaw);
  assert(!cruise.petPoseClear(gx,gz,LAKE_HOME.yaw,{...body,foldedRadius:undefined}));
  assert(!cruise.petPoseClear(gx,gz,LAKE_HOME.yaw,{...body,height:NaN}));
  assert(!cruise.petPathClear(gx,gz,gx,gz,false,body,NaN,0));

  // The root does not move, yet turning sweeps a long nose or tail across
  // the lamp. Both endpoint-only checks would accept these poses.
  place(poleX,11.4);
  assert(!cruise.petPoseClear(poleX,11.4,Math.PI/2,body),'wings clipping the lamp');
  for (const z of [10.90,11.03,11.16]) {
    place(poleX,z);
    const yaw=Math.PI/2;
    assert(cruise.petPoseClear(poleX,z,yaw,body));
    assert(cruise.petPoseClear(poleX,z,yaw+Math.PI,body));
    assert(!cruise.petPathClear(poleX,z,poleX,z,false,body,yaw,yaw+Math.PI));
    assert(!companionSweepClear(cruise,hero.group,0,0,0,0,0,-Math.PI,body));
    assert(companionSweepClear(cruise,hero.group,-1.4,0,0,-1.4,.15,.03,body));
    report.rotations++;
  }

  // Exercise the actual outing and return, without changing the player
  // collision radius. The turn must finish before the long tail comes home.
  place(spawn.x,spawn.z,0);
  for (const speed of [0,5.5]) {
    const roam=new CompanionRoam(), p=new THREE.Vector3();
    let tookOff=false, headingHome=false, peak=0, closestTurn=Infinity;
    let turns=0;
    for (let i=0;i<300;i++) {
      p.set(2.12,0,.56);
      roam.step(hero.group,p,cruise,.04,i>=131 ? speed : 0,false,body);
      const radius=Math.hypot(p.x,p.z);
      if (roam.activity==='wandering') tookOff=true;
      if (roam.activity==='returning') headingHome=true;
      if (Math.abs(roam.turning)>.5) {
        closestTurn=Math.min(closestTurn,radius);
        turns++;
      }
      peak=Math.max(peak,radius);
      if (headingHome && roam.activity==='following') break;
    }
    assert(tookOff && headingHome && turns && roam.activity==='following','outing incomplete');
    assert(peak>=3.55 && peak<=3.81,'turn radius '+peak);
    assert(closestTurn>=3.5,'tail crossed the walker '+closestTurn);
    assert.equal(roam.turning,0);
    report.roam[speed]={peak:+peak.toFixed(3),closestTurn:+closestTurn.toFixed(3),turns};
  }

  // Real fixed-step movement and full-size actor. Start either early on
  // the first leg or with the head turned toward the owner, then reverse.
  report.rates=[];
  for (const hz of [25,30,60,120]) {
    const dt=1/hz;
    for (const [when,dx,dz] of [[2.8,0,-1],[5.32,0,-1],[5.32,-1,0],[2.8,1,0]]) {
      const trigger=Math.round(when*hz);
      place(spawn.x,spawn.z,0);
      const actor=new FoundationCompanion(false);
      hero.group.add(actor.group);
      const old=new THREE.Vector3(), pos=new THREE.Vector3();
      let peak=0,peakFrame=0,departed=false,returning=false;
      for(let i=0;i<trigger+hz*3.2;i++) {
        if (i===trigger) cruise.setMoveInput(dx,dz);
        if (i>=trigger) cruise.update(dt);
        cruise.getVisualPlayerPosition(hero.group.position);
        hero.group.rotation.y=cruise.playerYaw+Math.PI;
        const speed=i>=trigger ? cruise.telemetry.speed : 0;
        actor.update(dt,true,false,false,speed,false,cruise,0,cruise);
        actor.group.getWorldPosition(pos);
        const jump=i ? pos.distanceTo(old) : 0;
        if(jump>peak){peak=jump;peakFrame=i;}
        if(actor.roam.activity==='wandering') departed=true;
        if(actor.roam.activity==='returning') returning=true;
        old.copy(pos);
        if(returning && actor.roam.activity==='following')break;
      }
      const name=[hz,when,dx,dz].join('/');
      assert(departed && returning && actor.roam.activity==='following',name+' did not return');
      // Full orbit plus player stride, allowing the 120 Hz physics tick to
      // fall on either side of a display interval. A frame cannot teleport.
      assert(peak<=13*dt+.035,name+' jumped '+peak+' at '+peakFrame);
      report.rates.push({hz,when,dx,dz,peak:+peak.toFixed(3),peakFrame});
      actor.dispose();
      hero.group.remove(actor.group);
      cruise.setMoveInput(0,0);
    }
  }

  // A continuous run across each entrance, with a separate geometric
  // check of the folded wings and crown in the narrowest aperture.
  report.gateVertices=0;
  report.entries=[];
  let gap=Infinity;
  for(const stage of [0,1,2]) for(const hz of [25,30,60,120]) {
    const dt=1/hz;
    const buildings=hz===25 ? LODGES : [LODGES[0],LAKE_HOME];
    let peak=0,worst='',runs=0;
    for(const a of buildings) for(const dir of [-1,1]) {
      const start=dir===1 ? a.counter+1.35 : a.foot+8;
      const end=dir===1 ? a.foot+7.1 : a.counter+1.57;
      const [x,z]=a.at(0,start);
      place(x,z,a.yaw+(dir===1 ? Math.PI : 0));
      const actor=new FoundationCompanion(false);
      hero.group.add(actor.group);
      actor.setQuality(stage);
      const scale=actor.group.scale.clone();
      const old=new THREE.Vector3(), pos=new THREE.Vector3();
      cruise.setMoveInput(0,1);
      let v=start;
      for(let i=0;i<5*hz;i++) {
        cruise.update(dt);
        const p=cruise.getVisualPlayerPosition(hero.group.position);
        hero.group.rotation.y=cruise.playerYaw+Math.PI;
        v=(p.x-a.x)*a.s+(p.z-a.z)*a.c;
        actor.update(dt,true,false,false,cruise.telemetry.speed,false,cruise,0,cruise);
        actor.group.getWorldPosition(pos);
        const jump=i ? pos.distanceTo(old) : 0;
        if(jump>peak) {peak=jump;worst=[a.id,dir,v.toFixed(2)].join('/');}
        assert(Number.isFinite(pos.length()) && actor.group.visible && actor.group.scale.equals(scale));
        if (hz===25 && (a===LAKE_HOME || a===LODGES[0])) {
          const localV=(pos.x-a.x)*a.s+(pos.z-a.z)*a.c;
          if (Math.abs(localV-a.d)<2.56) {
            actor.group.updateWorldMatrix(true,true);
            actor.group.traverseVisible(mesh=>{
              if (!mesh.isMesh || mesh.material.opacity<.7) return;
              for (let j=0;j<mesh.geometry.attributes.position.count;j++) {
                mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
                const x=point.x-a.x,z=point.z-a.z;
                if (Math.abs(x*a.s+z*a.c-a.d)>.27) continue;
                const jamb=a.door-Math.abs(x*a.c-z*a.s);
                const lintel=a.floor+a.lintel-.2-point.y;
                if (!(jamb>0 && lintel>0)) throw new Error([a.id,stage,dir,v,jamb,lintel].join('/'));
                report.gateVertices++;
                gap=Math.min(gap,jamb,lintel);
              }
            });
          }
        }
        old.copy(pos);
        if ((v-end)*dir>=0)break;
      }
      assert((v-end)*dir>=0,a.id+' entrance was not traversed');
      cruise.setMoveInput(0,0);
      actor.dispose();
      hero.group.remove(actor.group);
      runs++;
    }
    assert(peak<10*dt+.035,'step discontinuity '+worst+' '+peak);
    report.entries.push({stage,hz,runs,peak:+peak.toFixed(4),worst});
  }
  assert(report.gateVertices>100 && Number.isFinite(gap));
  report.minGateGap=+gap.toFixed(4);

  visitor.dispose();pet.dispose();mount.dispose();hero.dispose();cruise.dispose();
  report.ok=!report.errors.length;
}
try { await run(); }
catch(error) {
  report.errors.push(error.message);
  console.error(error.stack);
} finally {
  hooks.deregister();
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode=1;
}
