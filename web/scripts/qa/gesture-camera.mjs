// CPU geometry and camera regression. Run from web/ with
// node --single-threaded scripts/qa/gesture-camera.mjs [--pack DIR] [--details]
// A local pack keeps its actual bones, vertex weights and animation tracks.
// As in partner-signal.mjs only the GPU material and texture path is omitted.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { relative, resolve, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const { values } = parseArgs({ options: { pack: { type: 'string' }, details:{type:'boolean'}, pillar:{type:'boolean'}, 'local-camera':{type:'boolean'} } });
const pack = resolve(values.pack ?? 'private-assets/hd-pack/');
const manifest = resolve(pack,'pack-manifest.json');
const { models } = values.pack || existsSync(manifest) ? JSON.parse(readFileSync(manifest,'utf8')) : { models: [] };

// Keep the real skinned meshes and animation tracks. Skip all image decoding.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_gesture',
  beforeRoot() {
    for (const mesh of parser.json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  },
}));
async function decode(file, level) {
  const path = resolve(pack, file.url);
  const rel = relative(pack, path);
  assert(!rel.startsWith('..') && !isAbsolute(rel));
  const bytes = readFileSync(path);
  assert.equal(bytes.byteLength, file.bytes);
  assert(createHash('sha256').update(bytes).digest('hex') === file.sha256, 'Invalid mesh digest');
  const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  asset.scene.name = 'qa-level-' + level;
  return asset;
}
const bank = new Map();
for (const model of models.filter(m => ['rowan','foundation','moss','mist-fox'].includes(m.entityId))) {
  const levels = [await decode(model.lod0, 0), await decode(model.lod1, 1)];
  bank.set(model.entityId, { model, levels, ready: Promise.resolve() });
}
globalThis.signalBank = bank;

const localCamera=values['local-camera'] ? new URL('../../src/world/render/gestureCamera.ts',import.meta.url) : null;
const root = pathToFileURL(resolve('src')+sep);
const report={ok:false,hdModels:bank.size,frames:0,interruptions:0,pauses:0,errors:[]};
const rows=[];
const fixtures = {
  'world/nodes/hdAssets.ts': `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.signalBank.get(model.entityId);}
      release(){}
      dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts': `
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){return new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}))}
  `,
  'app/settings.ts':'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};',
  'scene3d/manager/FrameStream.ts':'export function streamFor(){throw Error("Unexpected renderer call")}',
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="overlay",getHdModel=id=>globalThis.useHd?globalThis.signalBank.get(id)?.model:undefined,getHdModels=()=>[]',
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
      const file=localCamera && key==='world/render/gestureCamera.ts' ? localCamera : new URL(url);
      const text=readFileSync(file,'utf8');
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


const {prepareTraveller}=await load('nodes/art/travellerMesh');
const {PlayerAdventurer}=await load('nodes/PlayerAdventurer');
const {FoundationCompanion}=await load('nodes/FoundationCompanion');
const {ModelCompanion}=await load('nodes/ModelCompanion');
const {VisitingPartner}=await load('nodes/VisitingPartner');
const {getPartnerContact}=await load('nodes/partnerContact');
const {PARTNER_ACTION_SECONDS}=await load('nodes/partnerActions');
const {companionById}=await load('rpg/modelCompanions');
const {GroundTravelController}=await load('render/GroundTravelController');
const {sampleContinentHeight}=await load('render/macroTerrain');
const actors=await load('nodes/hdActors');
const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
const scene=new THREE.Scene();
const renderer={compile(){},initTexture(){},properties:{get:()=>({})}};
const detach=actors.configureHdRenderer(renderer,scene,camera);
actors.setHdFailureHandler(error=>{throw error;});
camera.layers.enable(1);
await prepareTraveller('rowan');
globalThis.useHd=false;
const v=()=>new THREE.Vector3();
const p=v();
const round=n=>Math.round(n*1e4)/1e4;

const actions=['pet','feed','highFive','cheer'];
const pillar={x:29.06,z:-51.41,radius:.25,bottom:-10,top:22};
async function pair(hd,id,width,height,zoom,hz,visit,post=false,preview=false,interrupted) {
  globalThis.useHd=hd;
  const phone=height<700;
  const dt=1/hz;
  const aspect=width/height;
  window.innerHeight=height;
  camera.aspect=aspect;
  camera.fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/Math.pow(phone?Math.max(1,aspect/(16/9)):1,.35))*360/Math.PI);
  if(interrupted)camera.fov=46;
  camera.updateProjectionMatrix();
  const cruise=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:sampleContinentHeight});
  if(phone)cruise.usePhoneCamera();
  assert(preview ? cruise.restoreGroundPosition(-59,2,Math.PI/2) : cruise.restoreGroundPosition(30,-51,0));
  if(post)cruise.setExclusions([interrupted ? pillar : {x:33.5,z:-48.1,radius:.27,top:8.1}]);
  cruise.setCameraView(preview ? .11 : .14,zoom);
  if(!interrupted)cruise.lockInput({pauseFlight:true});
  const hero=new PlayerAdventurer(false,'rowan');
  const wild=id==='mist-fox',mount=id==='foundation';
  const partner=wild?new VisitingPartner(cruise,phone):mount?new FoundationCompanion(phone):new ModelCompanion();
  scene.add(hero.group);
  hero.group.add(partner.group);
  const player=v();
  cruise.getVisualPlayerPosition(player);
  hero.updateGround(0,player,cruise.playerYaw+Math.PI,cruise.telemetry);
  if(wild)partner.select(id,false,'preview');
  else if(mount)partner.setQuality(2);
  else partner.setSpecies(companionById(id),interrupted ? 2 : undefined);
  const actor=wild ? partner.sceneActor : partner;
  await actors.waitForHdActors();
  assert(hero.ready && !!hero.hd===hd && !!actor.hd===hd && (!wild || partner.ready),id+' asset');
  const ground=(x,z)=>cruise.sampleVisualGround(x,z);
  hero.hd?.setGroundSampler(ground);
  actor.hd?.setGroundSampler(ground);
  const idle=()=>{
    if(interrupted && cruise.inputLocked)cruise.updateConversationCamera(dt);
    else cruise.update(dt);
    cruise.getVisualPlayerPosition(player);
    hero.updateGround(dt,player,cruise.playerYaw+Math.PI,cruise.telemetry);
    if(wild)partner.update(dt,false);
    else if(mount)partner.update(dt,true,false,false,0,false,cruise);
    else partner.update(dt,false,false,phone,cruise.inputLocked ? undefined : cruise,cruise.telemetry.speed,cruise);
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
  };
  for(let i=0;i<(interrupted?4:8);i++)idle();
  if(interrupted) {cruise.lockInput({pauseFlight:true});cruise.resumeFollow();}
  for(const action of interrupted ? [interrupted] : actions) {
    const start=()=>{
      if(wild)partner.play(action);
      else assert(partner.interactWithPlayer(action,hero.group));
      hero.interactWithPartner(action,actor.group,wild?partner.lift:partner.interactionLift(action));
    };
    const duration=PARTNER_ACTION_SECONDS[action];
    const name=[hd?'hd':'oss',id,width,hz,zoom,action,post?'post':'open'].join('/');
    visit({name,hd,id,width,height,hz,zoom,dt,action,duration,hero,partner,actor,player,idle,cruise,start,preview});
    assert(!partner.partnerAction);
    idle();
  }
  partner.dispose();
  hero.dispose();
  hero.group.removeFromParent();
  cruise.dispose();
}


// Build a CPU-only ray surface from the same animated vertices used by draw.
// Skin once per sampled frame, before testing individual rays.
const prepared=new WeakMap(),gloveCache=new WeakMap(),otherGlove=new WeakMap();
const countOf=g=>g.index?.count??g.attributes.position.count;
  const indexOf=(g,i)=>g.index?g.index.getX(i):i;
  function faces(mesh,keep) {
    const g=mesh.geometry, list=[];
    for (let i=0;i+2<countOf(g);i+=3) {
      const a=indexOf(g,i),b=indexOf(g,i+1),c=indexOf(g,i+2);
      if (keep(a,b,c)) list.push(i);
    }
    return list;
  }
  function glove(mesh,hd,side) {
    const cache=side<0 ? otherGlove : gloveCache;
    if (cache.has(mesh)) return cache.get(mesh);
    const g=mesh.geometry, {skinIndex,skinWeight,position}=g.attributes;
    let offsets=[];
    if (hd) {
      const arm=side<0 ? 'r':'l';
      const ix=mesh.skeleton.bones.findIndex(b=>b.name==='hand_'+arm && b.parent?.name==='forearm_'+arm);
      const bone=mesh.skeleton.bones[ix], socket=bone?.getObjectByName(side<0?'socket_weapon':'socket_offhand');
      if (bone && socket && skinIndex && skinWeight) {
        const toHand=mesh.skeleton.boneInverses[ix].clone().multiply(mesh.bindMatrix);
        const radius=bone.position.length()*.38;
        const eligible=new Uint8Array(position.count),v=bone.position.clone();
        for (let i=0;i<position.count;i++) {
          if (skinIndex.getX(i)!==ix || skinWeight.getX(i)<.76) continue;
          if (v.fromBufferAttribute(position,i).applyMatrix4(toHand).distanceTo(socket.position)<radius) eligible[i]=1;
        }
        offsets=faces(mesh,(a,b,c)=>eligible[a] && eligible[b] && eligible[c]);
      }
    } else if (mesh.parent?.name===(side<0?'hand_l':'hand_r') && mesh.name!=='trail_sabre') {
      offsets=faces(mesh,()=>true);
    }
    cache.set(mesh,offsets);
    return offsets;
  }

function bodyParts(root,hd,hero,side=1) {
  const list=[];
  root.traverseVisible(node=>{
    if(!node.isMesh || !node.material.visible || node.material.opacity<.25 ||
       /contact|shadow/.test(node.name) || !node.geometry.attributes.position) return;
    let part=prepared.get(node);
    if(!part) {
      const g=node.geometry;
      const geometry=node.isSkinnedMesh ? new THREE.BufferGeometry()
        .setAttribute('position',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3),3))
        .setIndex(g.index) : g;
      part=new THREE.Mesh(geometry,node.material);
      part.matrixAutoUpdate=false;
      part.name=node.name || node.parent.name;
      prepared.set(node,part);
    }
    if(hero && (!hd || node.isSkinnedMesh)) part.hand=glove(node,hd,side);
    if(node.isSkinnedMesh) {
      const pos=part.geometry.attributes.position;
      for(let i=0;i<pos.count;i++) {
        node.getVertexPosition(i,p);
        pos.setXYZ(i,p.x,p.y,p.z);
      }
      part.geometry.computeBoundingSphere();
    }
    part.matrixWorld.copy(node.matrixWorld);
    list.push(part);
  });
  assert(list.length>0);
  return list;
}
const ray=new THREE.Raycaster(),hits=[];
function firstHit(origin,point,parts) {
  ray.ray.origin.copy(origin);
  ray.ray.direction.subVectors(point,origin).normalize();
  ray.near=camera.near;
  ray.far=point.distanceTo(origin)+.0001;
  hits.length=0;
  ray.intersectObjects(parts,false,hits);
  return hits[0];
}
function geometry(hero,actor,action,side=1) {
  const hd=!!hero.hd;
  const travel=hero.group.getObjectByName('adventurer_asset');
  const human=bodyParts(travel,hd,true,side),animal=bodyParts(actor.group,!!actor.hd,false);
  const glove=human.find(m=>m.hand?.length);
  const eyes=hero.eyePosition(v()),center=actor.group.getWorldPosition(v());
  center.y+=actor.centerY ?? (actor.body.hover && !actor.hd ? 0 : actor.body.height*.5);
  const data={human,animal,eyes,center};
  if(action==='cheer')return data;
  const mark=getPartnerContact(actor.group),record=actor.group.userData.partnerContact;
  assert(mark?.target.isMesh && mark.target.visible && record?.target===mark.target.uuid,'missing surface');
  assert(glove,'missing palm');
  const target=mark.target;
  const tri=new THREE.Triangle();
  if(record.vertex!==undefined) target.getVertexPosition(record.vertex,p);
  else {
    const offset=record.triangle;
    assert(Number.isInteger(offset));
    for(let j=0;j<3;j++)target.getVertexPosition(indexOf(target.geometry,offset+j),[tri.a,tri.b,tri.c][j]);
    tri.closestPointToPoint(mark.point,p);
  }
  assert(p.distanceTo(mark.point)<1e-5,'stale marker');
  const contact=p.clone().applyMatrix4(target.matrixWorld);
  const palm=[];
  let nearest=Infinity;
  for(const face of glove.hand) {
    const {geometry:g}=glove;
    for(let j=0;j<3;j++) [tri.a,tri.b,tri.c][j].fromBufferAttribute(g.attributes.position,indexOf(g,face+j)).applyMatrix4(glove.matrixWorld);
    nearest=Math.min(nearest,tri.closestPointToPoint(contact,p).distanceTo(contact));
    palm.push(tri.getMidpoint(v()));
  }
  return {...data,glove,contact,palm,nearest};
}
// A close palm and a visible silhouette can coexist with a sleeve clipping
// the face. Intersect the posed triangles on both sides of the reach.
function crossesFace(human) {
  const arms=human.filter(mesh=>/^(upper_arm_r|forearm_r|hand_r)$/.test(mesh.name));
  const head=human.filter(mesh=>/^(head|eyes|lids|mouth)$/.test(mesh.name));
  assert(arms.length>=3 && head.length,'missing rigid face or arm');
  const beam=new THREE.Ray(), hit=v();
  function cuts(a,b) {
    for (let i=0;i<3;i++) {
      beam.origin.copy(a[i]);
      beam.direction.subVectors(a[(i+1)%3],a[i]);
      const length=beam.direction.length();
      if (!length) continue;
      beam.direction.multiplyScalar(1/length);
      if (beam.intersectTriangle(b[0],b[1],b[2],false,hit) && hit.distanceTo(beam.origin)<length) return true;
    }
    return false;
  }
  function patches(meshes) {
    return meshes.map(mesh=>{
      const g=mesh.geometry;
      if(!g.boundingBox)g.computeBoundingBox();
      return {mesh,box:g.boundingBox.clone().applyMatrix4(mesh.matrixWorld)};
    });
  }
  const tri=[v(),v(),v()],box=new THREE.Box3();
  function near({mesh},overlap) {
    const g=mesh.geometry,list=[];
    const {position}=g.attributes;
    for (let i=0;i+2<countOf(g);i+=3) {
      for (let j=0;j<3;j++)tri[j].fromBufferAttribute(position,indexOf(g,i+j)).applyMatrix4(mesh.matrixWorld);
      if (box.setFromPoints(tri).intersectsBox(overlap))
        list.push({tri:tri.map(p=>p.clone()),box:box.clone()});
    }
    return list;
  }
  const skull=patches(head), reach=patches(arms), overlap=new THREE.Box3();
  for (const limb of reach) for (const face of skull) {
    if (!limb.box.intersectsBox(face.box)) continue;
    overlap.copy(limb.box).intersect(face.box);
    const a=near(limb,overlap);
    if(!a.length)continue;
    const b=near(face,overlap);
    for (const x of a) for(const y of b)
      if (x.box.intersectsBox(y.box) && (cuts(x.tri,y.tri) || cuts(y.tri,x.tri))) return true;
  }
  return false;
}

function visibility(origin,pose,handCount=7){
  const {human,animal,eyes,center,glove,contact,palm}=pose;
  const petOccluded=!!firstHit(origin,center,human);
  const eyesOccluded=!!firstHit(origin,eyes,animal);
  if(!contact) return {petOccluded,eyesOccluded};
  const a=firstHit(origin,contact,human);
  const b=firstHit(origin,contact,animal);
  const loss=Math.max(0,origin.distanceTo(contact)-Math.min(a?.distance??Infinity,b?.distance??Infinity));
  let palmSeen=0;
  const both=human.concat(animal);
  for(let i=0;i<handCount;i++){
    const pt=palm[Math.floor((i+.5)/handCount*palm.length)];
    const hit=firstHit(origin,pt,both);
    if(hit?.object===glove && glove.hand.includes(hit.faceIndex*3)) palmSeen++;
  }
  return {petOccluded,eyesOccluded,loss,palmSeen};
}

const active=(group,pattern)=>{
  let match;
  group.traverseVisible(n=>{if(!match && pattern.test(n.name))match=n;});
  return match;
};
function gaze(hero,actor) {
  const hd=!!hero.hd;
  const avatar=hero.group.getObjectByName('adventurer_asset');
  const head=active(avatar,/^head$/),muzzle=active(actor.group,/^(head|starter-mask|familiar-head|familiar-mask)$/);
  const l=active(avatar,/^eyelid_l$/),r=active(avatar,/^eyelid_r$/);
  const eyes=hero.eyePosition(v());
  const face=head.getWorldDirection(v());
  const edge= v().setFromMatrixColumn(head.matrixWorld,0).normalize();
  const one=l?l.getWorldPosition(v()):eyes.clone().addScaledVector(edge,.076);
  const two=r?r.getWorldPosition(v()):eyes.clone().addScaledVector(edge,-.076);
  if(!hd){
    const lids=active(avatar,/^eyes$/),mesh=lids?.children.find(n=>n.visible && n.isMesh);
    if(mesh){
      const box=new THREE.Box3().setFromObject(mesh,true);
      box.getCenter(one);
      two.copy(one);
      one.addScaledVector(edge,.075);two.addScaledVector(edge,-.075);
    }
  }
  const mdir=(muzzle||actor.group).getWorldDirection(v());
  const tip=(muzzle||actor.group).getWorldPosition(v());
  const size=actor.body.height;
  if(hd) {
    tip.addScaledVector(mdir,.243*size);
    tip.addScaledVector(v().setFromMatrixColumn(muzzle.matrixWorld,1).normalize(),.061*size);
  } else if(muzzle)tip.addScaledVector(mdir,.30*size);
  else tip.y+=actor.centerY??size*.5;
  const slot=muzzle?v().setFromMatrixColumn(muzzle.matrixWorld,0).normalize():edge;
  const a=tip.clone().addScaledVector(slot,size*.09),b=tip.clone().addScaledVector(slot,-size*.09);
  if(!hd && actor.eyes?.length===2) {
    actor.eyes[0].getWorldPosition(a);
    actor.eyes[1].getWorldPosition(b);
  }
  return {one,two,face,mdir,a,b,eyes,tip};
}
function faceVis(eye,data,g) {
  const human=eye.distanceTo(g.one)<eye.distanceTo(g.two)?g.one:g.two;
  const animal=eye.distanceTo(g.a)<eye.distanceTo(g.b)?g.a:g.b;
  const hf=g.face.dot(v().subVectors(eye,human).normalize());
  const af=g.mdir.dot(v().subVectors(eye,animal).normalize());
  const h=firstHit(eye,human,data.human),a=firstHit(eye,animal,data.animal);
  const hd=eye.distanceTo(human)-(h?.distance??eye.distanceTo(human));
  const ad=eye.distanceTo(animal)-(a?.distance??eye.distanceTo(animal));
  const blocked=!!firstHit(eye,human,data.animal)||!!firstHit(eye,animal,data.human);
  const depth=(point,parts)=>{
    const through=point.clone().addScaledVector(v().subVectors(point,eye).normalize(),.27);
    const f=firstHit(eye,through,parts);
    return f ? point.distanceTo(f.point) : Infinity;
  };
  return {hf,af,hd,ad,blocked,faceDepth:depth(human,data.human),petDepth:depth(animal,data.animal)};
}
const {GestureCamera}=await load('render/gestureCamera');
const m=new THREE.Matrix4(),vp=new THREE.Matrix4();
function span(parts) {
  let left=1,bottom=1,top=-1,right=-1;
  for(const mesh of parts) {
    const a=m.multiplyMatrices(vp,mesh.matrixWorld).elements;
    const pos=mesh.geometry.attributes.position;
    for(let i=0;i<pos.count;i++) {
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const d=a[3]*x+a[7]*y+a[11]*z+a[15];
      const h=(a[0]*x+a[4]*y+a[8]*z+a[12])/d;
      const v=(a[1]*x+a[5]*y+a[9]*z+a[13])/d;
      left=Math.min(left,h);
      right=Math.max(right,h);
      top=Math.max(top,v);
      bottom=Math.min(bottom,v);
    }
  }
  return {left,right,top,bottom};
}
function test({name,hd,id,width,height,hz,zoom,dt,action,duration,hero,partner,actor,player,idle,cruise,start,preview}) {
  const row={name,hd,id,action,width,height,preview,hf:1,af:1,hdLoss:0,adLoss:0,angleFront:0,nearBlocked:0,faceDepth:0,petDepth:0,hz,zoom,post:name.endsWith('/post'),checks:0,frames:0,occluded:0,eye:0,pet:0,wall:0,
    clipped:0,covered:0,loss:0,mm:0,visible:0,push:0,step:0,angle:0,margin:1,heroShare:1,petShare:1,restore:0,blocks:0};
  const bar=width===844 && zoom===11 ? 89 : 58;
  globalThis.document={querySelector:selector=>selector.includes('partner-gestures__tray')
    ? {getBoundingClientRect:()=>({top:height-bar})} : null};
  const lens=new GestureCamera(camera,(a,b,r)=>{
    const clear=cruise.clearBattleView(a,b,r);
    if(!clear)row.blocks++;
    return clear;
  });
  const last=camera.position.clone(),rotation=camera.quaternion.clone();
  const base=last.clone(),original=rotation.clone(),chest=v();
  const error=()=>Math.max(camera.position.distanceTo(base),camera.quaternion.angleTo(original));
  const stages=[.33,.5,.66];
  let seen=0;
  const warmup=Math.ceil(1.58*hz);
  for(let i=1-warmup;i<=Math.ceil(duration*hz)+1;i++) {
    if(i===1)start();
    lens.restore();
    row.restore=Math.max(row.restore,error());
    idle();
    const phase=partner.partnerPhase??1;
    base.copy(camera.position);
    original.copy(camera.quaternion);
    lens.update(hero,actor,partner.partnerAction,phase,dt);
    chest.copy(player).y+=.88;
    if(!cruise.clearBattleView(camera.position,chest,.14))row.wall++;
    row.push=Math.max(row.push,camera.position.distanceTo(base));
    row.step=Math.max(row.step,camera.position.distanceTo(last));
    row.angle=Math.max(row.angle,THREE.MathUtils.radToDeg(camera.quaternion.angleTo(rotation)));
    last.copy(camera.position);
    rotation.copy(camera.quaternion);
    assert(Number.isFinite(row.push+row.angle+row.step),name+' camera state');
    if(phase>.40 && phase<.64 && !row.pauseChecked) {
      row.pauseChecked=true;
      const check=camera.clone();
      check.position.copy(base);
      check.quaternion.copy(original);
      const probe=new GestureCamera(check,(eye,subject,radius)=>cruise.clearBattleView(eye,subject,radius));
      probe.update(hero,actor,action,phase,dt);
      const hold=check.position.clone(),rot=check.quaternion.clone();
      probe.restore();
      probe.update(hero,actor,action,phase,0);
      assert(check.position.distanceTo(hold)<1e-6 && check.quaternion.angleTo(rot)<1e-6,name+' pause drift');
      report.pauses++;
      probe.reset();
      assert(check.position.distanceTo(base)<1e-6 && check.quaternion.angleTo(original)<1e-6,name+' cancel');
      probe.update(hero,actor,'guard',phase,dt);
      assert(check.position.distanceTo(base)<1e-6 && check.quaternion.angleTo(original)<1e-6,name+' guard');
      report.interruptions++;
    }
    report.frames++;
    row.frames++;
    if(i<1 || seen>=stages.length || phase<stages[seen]-.5*dt/duration)continue;
    seen++;
    row.checks++;
    const pose=geometry(hero,actor,action);
    const vis=visibility(camera.position,pose);
    if (!hd && action==='highFive') {
      assert(!crossesFace(pose.human),name+' arm crossing the face at '+phase);
      const view=hero.group.getObjectByName('head').getWorldDirection(v());
      const aim=pose.contact.clone().sub(pose.eyes);
      assert(view.angleTo(aim)<Math.PI/12,name+' gaze missing the raised palm at '+phase);
    }
    const f=faceVis(camera.position,pose,gaze(hero,actor));
    row.hf=Math.min(row.hf,f.hf);
    row.af=Math.min(row.af,f.af);
    row.hdLoss=Math.max(row.hdLoss,f.hd);
    row.adLoss=Math.max(row.adLoss,f.ad);
    if(f.blocked)row.nearBlocked++;
    if(preview){
      row.faceDepth=Math.max(row.faceDepth,f.faceDepth);
      row.petDepth=Math.max(row.petDepth,f.petDepth);
    }
    const local=hero.group.worldToLocal(camera.position.clone());
    row.angleFront=Math.max(row.angleFront,Math.abs(Math.atan2(local.x,local.z))*180/Math.PI);
    if(vis.petOccluded)row.pet++;
    if(vis.eyesOccluded)row.eye++;
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const h=span(pose.human),a=span(pose.animal);
    const top=Math.max(h.top,a.top),bottom=Math.min(h.bottom,a.bottom);
    const edge=Math.max(Math.abs(h.left),Math.abs(h.right),Math.abs(a.left),Math.abs(a.right),top,-bottom);
    const seenEyes=p.copy(pose.eyes).project(camera);
    assert(Math.abs(seenEyes.x)<.97 && Math.abs(seenEyes.y)<.88,name+' eyes outside');
    row.margin=Math.min(row.margin,1-edge);
    row.heroShare=Math.min(row.heroShare,(h.top-h.bottom)*.5);
    row.petShare=Math.min(row.petShare,(a.top-a.bottom)*.5);
    if(edge>1)row.clipped++;
    if(top>1-72/height || bottom<2*bar/height-1)row.covered++;
    if(pose.contact) {
      const screen=p.copy(pose.contact).project(camera);
      assert(Math.abs(screen.x)<.95 && Math.abs(screen.y)<.84,name+' mark outside');
      row.mm=Math.max(row.mm,1000*pose.nearest);
      row.loss=Math.max(row.loss,vis.loss);
      if(vis.palmSeen>0)row.visible++;
      if(vis.loss>.11)row.occluded++;
    }
  }
  lens.reset();
  row.restore=Math.max(row.restore,error());
  for(const k in row)if(typeof row[k]==='number')row[k]=round(row[k]);
  delete globalThis.document;
  rows.push(row);
}


// Let other CPU regressions use exactly the same rig loader and geometry.
export async function withGestureActors(run) {
  try {
    return await run({ pair, geometry, getPartnerContact, seconds:PARTNER_ACTION_SECONDS, packed:bank.size===4 });
  } finally {
    detach();
    hooks.deregister();
  }
}

async function cameraSuite() {
  for(const hd of bank.size ? [false,true] : [false]) {
    if(hd) assert.equal(bank.size,4,'Required HD test models are missing');
    for(const id of ['foundation','moss','mist-fox']) {
      for(const [width,height,zoom,hz] of [[568,320,5.65,24],[844,390,5.65,60],[844,390,11,60]])
        await pair(hd,id,width,height,zoom,hz,test);
    }
  }
  for(const hz of [24,60]) await pair(false,'foundation',844,390,5.65,hz,test,true);
  if(bank.size) await pair(true,'moss',1440,900,6,60,test,false,true);
  assert(rows.some(row=>row.post && row.blocks>0),'post fixture did not obstruct a proposed view');
  assert.equal(report.pauses,rows.length);
  assert.equal(report.interruptions,rows.length);
  const check=(name,fails)=>{
    const bad=rows.filter(fails);
    if(bad.length) report.errors.push({name,cases:bad.length,first:bad[0].name});
  };
  check('incomplete animation',r=>r.checks!==3 || r.frames<r.hz);
  check('missing push',r=>!r.post && r.push<.25);
  check('view intersects the bank or post',r=>r.wall>0);
  check('framing',r=>r.clipped>0 || r.covered>0);
  check('eyes or companion centre occluded',r=>r.eye>0 || r.pet>0);
  check('contact',r=>r.action!=='cheer' && (r.mm>18 || r.visible!==r.checks || r.occluded));
  check('not looking from the front',r=>r.angleFront>=80);
  // Recreate the saved preview pose. A palm can be visible from behind;
  // require the near eyelid and the animal's face to face the camera, too.
  check('front eye / muzzle',r=>r.preview && r.action==='highFive' &&
    (r.hf<.18 || r.af<.30 || r.nearBlocked || r.faceDepth>.035 || r.petDepth>.075 || r.loss>.05));
  check('camera restore',r=>r.restore>1e-6);
  check('jump',r=>r.hz*r.angle>180 || r.hz*r.step>31);
  const summary=cases=>{
    const min=k=>Math.min(...cases.map(r=>r[k])), max=k=>Math.max(...cases.map(r=>r[k]));
    const sum=k=>cases.reduce((n,r)=>n+r[k],0);
    return {runs:cases.length,samples:sum('checks'),palms:sum('visible'),
      maxGapMm:max('mm'),maxCoverM:max('loss'),missed:sum('occluded'),hiddenEyes:sum('eye'),
      hiddenPet:sum('pet'),lossOfFrame:sum('clipped'),trayOverlap:sum('covered'),minMargin:min('margin'),
      minHeroShare:min('heroShare'),minPetShare:min('petShare'),minPush:min('push'),maxPush:max('push'),
      maxAngle:max('angle'),maxStep:max('step'),protected:sum('blocks'),wall:sum('wall'),drift:max('restore')};
  };
  report.public=summary(rows.filter(r=>!r.hd && !r.post));
  if(bank.size)report.hd=summary(rows.filter(r=>r.hd));
  report.visitors=summary(rows.filter(r=>r.id==='mist-fox'));
  report.preview=rows.find(r=>r.preview && r.action==='highFive');
  report.obstacle=summary(rows.filter(r=>r.post));
}

// Replay the near-post menu exit separately, including the frame on which
// an unpaused dash moves the pivot across the original return orbit.
async function pillarSuite() {
  const {releaseFieldTouch}=await load('nodes/partnerReactions');
  function run({name,id,dt,hz,action,duration,hero,partner,actor,idle,cruise,start}) {
    const lens=new GestureCamera(camera,(a,b,r)=>cruise.clearBattleView(a,b,r));
    const menu=()=>{
      lens.restore();
      idle();
      lens.update(hero,actor,partner.partnerAction,partner.partnerPhase,dt);
      report.frames++;
    };
    let gap=Infinity,step=0,angle=0,clearance=Infinity,mm=0;
    const measure=()=>{
      for(const mesh of bodyParts(actor.group,!!actor.hd,false)) {
        const position=mesh.geometry.attributes.position;
        for(let i=0;i<position.count;i++) {
          p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
          if(p.y<pillar.bottom || p.y>pillar.top)continue;
          gap=Math.min(gap,Math.hypot(p.x-pillar.x,p.z-pillar.z)-pillar.radius);
        }
      }
    };
    for(let i=0;i<Math.round(1.9*hz);i++)menu();
    measure();
    start();
    for(let i=0;i<Math.ceil(.48*duration*hz);i++) {menu();measure();}
    assert(actor.group.position.x<0 && gap>0,name+' companion crossed pillar');
    if(action!=='cheer') {
      mm=1000*geometry(hero,actor,action,-1).nearest;
      assert(mm<18,name+' missed opposite palm '+mm);
    }
    const prev=camera.position.clone(),rotation=camera.quaternion.clone();
    cruise.returnFromInteraction(()=>{
      lens.reset();
      releaseFieldTouch(actor.group);
      if(id==='mist-fox')partner.select();
    });
    assert(cruise.returnLens?.active && camera.position.distanceTo(prev)<1e-6 &&
      rotation.angleTo(camera.quaternion)<1e-6,name+' snapped at close');
    cruise.unlockInput();
    cruise.setMoveInput(0,1);
    cruise.setSprintInput(true);
    report.interruptions++;
    const line=new THREE.Line3(),post=v().set(pillar.x,0,pillar.z);
    for(let i=1;i<=Math.ceil(hz*2.1);i++) {
      if(i===2)assert(cruise.dodge(),name+' missing dodge');
      idle();
      report.frames++;
      step=Math.max(step,prev.distanceTo(camera.position));
      angle=Math.max(angle,rotation.angleTo(camera.quaternion)*180/Math.PI);
      line.start.copy(camera.position).setY(0);
      line.end.copy(cruise.pivot).setY(0);
      clearance=Math.min(clearance,line.closestPointToPoint(post,true,p).distanceTo(post)-pillar.radius);
      assert(!cruise.lensBlocked(camera.position) && Math.abs(p.copy(cruise.pivot).project(camera).x)<1,
        name+' blocked view');
      prev.copy(camera.position);
      rotation.copy(camera.quaternion);
    }
    assert(!cruise.returnLens.active && !cruise.returnLens.applied,name+' travel pose did not resume');
    assert(step<1.55 && angle<10 && clearance>.17,name+' dodge cut '+[step,angle,clearance]);
    rows.push({name,gap:round(gap),mm:round(mm),step:round(step),angle:round(angle),clearance:round(clearance)});
  }
  for(const hd of bank.size ? [false,true] : [false])
    for(const id of ['moss','mist-fox'])
      for(const action of actions)await pair(hd,id,844,390,6,20,run,true,false,action);
  if(bank.size)for(const id of ['moss','mist-fox'])await pair(true,id,844,390,6,60,run,true,false,'cheer');
  report.pillar=rows;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {
    await withGestureActors(values.pillar ? pillarSuite : cameraSuite);
  } catch(error) {
    report.errors.push(String(error.stack ?? error));
  }
  report.ok=!report.errors.length;
  report.runs=rows.length;
  if(values.details) report.rows=rows;
  console.log(JSON.stringify(report));
  if(!report.ok)process.exitCode=1;
}
