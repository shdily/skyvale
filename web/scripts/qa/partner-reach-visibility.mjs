// CPU self-occlusion regression for the OSS rowan and foundation pair.
// node --single-threaded scripts/qa/partner-reach-visibility.mjs [--json report.json]
// Optional --root WEB and --arm NODES allow a source snapshot or arm-fix overlay.
// No browser, textures, renderer or framebuffer. Only rigid, opaque actor geometry
// is considered here. The production probe still verifies actual depth-tested draws.
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as T from 'three';

const {values}=parseArgs({options:{json:{type:'string'},root:{type:'string'},arm:{type:'string'}}});
const src=values.root?new URL('src/',pathToFileURL(resolve(values.root)+'/')):new URL('../../src/',import.meta.url);
const report={ok:false,cpuOnly:true,actor:'rowan',partner:'foundation',raysPerPose:92,
  minimumVisible:8,profiles:[],errors:[]};
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="oss",getHdModel=()=>undefined,getHdModels=()=>[]',
  'world/render/lodgeSites.ts': 'export function guideLodgeCompanion(){} export function nearLodge(){}',
  'world/render/painterly/worldUniforms.ts': 'export function sampleWorldWind(out){return out.set(0,0,0)}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null}',
  'scene3d/shared/studioKit.ts': 'export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){throw Error("Unexpected save")}',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, ctx);
    const json = /\.json(\?|$)/.test(id);
    if (!json && !id.endsWith('.ts')) id += '.ts';
    const resolved = next(id, ctx);
    return json ? { ...resolved, format: 'module', importAttributes: {} } : resolved;
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const key = url.slice(src.href.length);
    let source = fixtures[key];
    if (!source) {
      const overlay=values.arm && /^world\/nodes\/(PlayerAdventurer|hdTraveller|partnerReach|partnerContact)\.ts$/.test(key);
      const input=readFileSync(overlay?join(values.arm,basename(key)):new URL(url),'utf8');
      source = /\.json(\?|$)/.test(url)
        ? 'const data=' + input + ';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(input, { mode: 'transform', sourceUrl: url });
    }
    return { format: 'module', source, shortCircuit: true };
  },
});


const load=name=>import(new URL('world/nodes/'+name+'.ts',src));
const ground={sampleVisualGround:()=>0};
const rest={speed:0,strafe:0,climb:0,forward:0,walked:0,dodgeProgress:0,heading:0,turn:0,grounded:true,slip:0};

function followCamera(touch) {
  // Mirror the unobstructed, standing follow view at the live probe's
  // placement. Work in player coordinates so yaw and world origin cancel.
  const code=readFileSync(new URL('world/render/GroundTravelController.ts',src),'utf8');
  const scalar=name=>Number(code.match(new RegExp('const '+name+' = ([.\\d]+);'))?.[1]);
  const eye=scalar('EYE_HEIGHT'), zoom=6, tilt=.11;
  const shoulder=touch?Number(code.match(/const shoulder = \(this\.phoneView \? ([.\d]+) : CAMERA_SHOULDER\)/)?.[1])
    :scalar('CAMERA_SHOULDER');
  assert([eye,shoulder,scalar('LOOK_LIFT'),scalar('LOOK_AHEAD')].every(Number.isFinite),'Review follow camera constants');
  const c=new T.PerspectiveCamera(50,touch?932/430:1920/1080,.1,100);
  c.position.set(-shoulder,eye+zoom*Math.sin(tilt),-zoom*Math.cos(tilt));
  c.lookAt(-shoulder,eye+scalar('LOOK_LIFT'),scalar('LOOK_AHEAD'));
  c.updateMatrixWorld(true);
  return c;
}

const indexAt=(geo,i)=>geo.index?geo.index.getX(i):i;
const elements=geo=>geo.index?.count??geo.attributes.position.count;
function aimGap(hand,pet) {
  const mark=pet.group.userData.partnerContact;
  const mesh=pet.group.getObjectByProperty('uuid',mark?.target);
  assert(mesh?.isMesh && Number.isInteger(mark.vertex),'animated contact marker missing');
  const target=mesh.getVertexPosition(mark.vertex,new T.Vector3());
  assert(target.distanceTo(mark.point)<1e-5,'stale contact point');
  target.applyMatrix4(mesh.matrixWorld);
  const tri=new T.Triangle(),nearest=new T.Vector3();
  let d=Infinity;
  for(let i=0;i<elements(hand.geometry);i+=3) {
    hand.getVertexPosition(indexAt(hand.geometry,i),tri.a).applyMatrix4(hand.matrixWorld);
    hand.getVertexPosition(indexAt(hand.geometry,i+1),tri.b).applyMatrix4(hand.matrixWorld);
    hand.getVertexPosition(indexAt(hand.geometry,i+2),tri.c).applyMatrix4(hand.matrixWorld);
    tri.closestPointToPoint(target,nearest);
    d=Math.min(d,nearest.distanceToSquared(target));
  }
  return +(Math.sqrt(d)*1000).toFixed(3);
}

function visibility(avatar,pet,camera) {
  const palm=avatar.group.getObjectByName('hand_r');
  const hand=palm.children.find(m=>m.isMesh && m.visible && m.name!=='trail_sabre');
  assert(hand && hand.material.visible,'missing right glove');
  const origin=camera.position, projection=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const bounds=new T.Box3(), samples=[];
  const stride=Math.ceil(hand.geometry.attributes.position.count/report.raysPerPose);
  for (let i=0;i<hand.geometry.attributes.position.count;i+=stride) {
    const p=hand.getVertexPosition(i,new T.Vector3()).applyMatrix4(hand.matrixWorld);
    const screen=p.clone().applyMatrix4(projection);
    assert(Math.max(...screen.toArray().map(Math.abs))<1,'hand outside camera');
    bounds.expandByPoint(screen);
    samples.push({screen,ray:new T.Ray(origin,p.clone().sub(origin).normalize()),limit:p.distanceTo(origin)-1e-4});
  }
  assert.equal(samples.length,report.raysPerPose,'review glove topology');
  // Reject triangles outside the glove's projection before exact ray tests.
  // This only prunes candidates. The closest opaque face still determines each hit.
  const point=new T.Vector3(),box=new T.Box3(),mvp=new T.Matrix4();
  avatar.group.traverseVisible(mesh=>{
    if(!mesh.isMesh || mesh===hand || mesh.material.transparent || !mesh.material.visible ||
       !mesh.material.depthWrite || !mesh.geometry.attributes.position) return;
    const g=mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    mvp.multiplyMatrices(projection,mesh.matrixWorld);
    box.copy(g.boundingBox).applyMatrix4(mvp);
    const misses=()=>box.min.x>bounds.max.x || box.max.x<bounds.min.x ||
      box.min.y>bounds.max.y || box.max.y<bounds.min.y || box.min.z>bounds.max.z;
    if (misses()) return;
    const world=[],ndc=[];
    for (let i=0;i<g.attributes.position.count;i++) {
      const p=mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld);
      world.push(p);
      ndc.push(p.clone().applyMatrix4(projection));
    }
    const flip=(mesh.material.side===T.BackSide)!==(mesh.matrixWorld.determinant()<0);
    const cull=mesh.material.side!==T.DoubleSide;
    for (let i=0;i<elements(g);i+=3) {
      const a=indexAt(g,i+(flip?2:0)),b=indexAt(g,i+1),c=indexAt(g,i+(flip?0:2));
      box.makeEmpty().expandByPoint(ndc[a]).expandByPoint(ndc[b]).expandByPoint(ndc[c]);
      if (misses()) continue;
      for (const s of samples) {
        if (s.screen.x<box.min.x || s.screen.x>box.max.x || s.screen.y<box.min.y || s.screen.y>box.max.y) continue;
        if (!s.ray.intersectTriangle(world[a],world[b],world[c],cull,point)) continue;
        const dist=origin.distanceTo(point);
        if (dist>=s.limit) continue;
        s.limit=dist;
        s.occluder=mesh.name||mesh.parent.name||'unnamed';
      }
    }
  });
  const blockers={};
  let visible=0;
  for (const {occluder} of samples) {
    if (!occluder) visible++;
    else blockers[occluder]=(blockers[occluder]??0)+1;
  }
  return {phase:+pet.partnerPhase.toFixed(5),aimMm:aimGap(hand,pet),visible,blockers};
}

async function run() {
  globalThis.window=Object.assign(new EventTarget(),{innerHeight:960});
  const {PlayerAdventurer}=await load('PlayerAdventurer');
  const {FoundationCompanion}=await load('FoundationCompanion');
  const {PARTNER_ACTION_SECONDS}=await load('partnerActions');
  await (await load('art/travellerMesh')).prepareTraveller(report.actor);
  for (const touch of [false,true]) {
    const camera=followCamera(touch);
    const avatar=new PlayerAdventurer(false,report.actor);
    const pet=new FoundationCompanion(touch);
    avatar.group.add(pet.group);
    const position=new T.Vector3(),dt=1/30;
    const tick=()=>{
      avatar.updateGround(dt,position,0,rest);
      pet.update(dt,true,false,false,0,false,ground,0,undefined);
      avatar.group.updateMatrixWorld(true);
    };
    for (let i=0;i<24;i++) tick();
    const profile={name:touch?'touch':'desktop',eye:camera.position.toArray(),actions:[]};
    report.profiles.push(profile);
    for (const action of ['pet','feed','highFive']) {
      const duration=PARTNER_ACTION_SECONDS[action];
      const steps=new Set([.30,.40,.50,.60,.70].map(f=>Math.round(f*duration/dt)));
      assert(pet.interactWithPlayer(action,avatar.group));
      avatar.interactWithPartner(action,pet.group,pet.interactionLift(action));
      const samples=[];
      for (let i=1;i<=Math.ceil(duration/dt)+2 && pet.partnerAction;i++) {
        tick();
        if (steps.has(i)) samples.push(visibility(avatar,pet,camera));
      }
      assert(!pet.partnerAction && samples.length===5,'gesture did not complete');
      const minVisible=Math.min(...samples.map(s=>s.visible));
      const maxAimMm=Math.max(...samples.map(s=>s.aimMm));
      profile.actions.push({action,minVisible,maxAimMm,samples});
      if (minVisible<report.minimumVisible || !(maxAimMm<=15))
        report.errors.push(profile.name+' '+action+' minimum '+minVisible+'/92 visible, maximum '+maxAimMm+' mm');
    }
  }
}

try { await run(); }
catch(e) { report.errors.push(e.stack??String(e)); }
finally {
  hooks.deregister();
  report.ok=!report.errors.length;
  if (values.json) {
    mkdirSync(dirname(resolve(values.json)),{recursive:true});
    writeFileSync(resolve(values.json),JSON.stringify(report,null,2)+'\n');
  }
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode=1;
}
