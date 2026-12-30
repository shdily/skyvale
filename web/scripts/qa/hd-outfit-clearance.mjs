// Numeric audit of the home-camp saddle and low high-five. No WebGL,
// texture decode, generated assets or camera capture. Run a few poses per call:
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --case partner
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --case ride
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --gesture cheer --slot 0 --stage 2 --samples .30,.5,.69 --check
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --gesture highFive --slot 4 --actor 1 --lod 1 --reduced --check
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --gesture cheer --partner foundation --stage 2 --check
// node --single-threaded scripts/qa/hd-outfit-clearance.mjs --gesture highFive --slot 4 --actor 1 --samples .30,.50,.69 --check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const { values } = parseArgs({ options:{
  web:{type:'string'}, pack:{type:'string'}, case:{type:'string',default:'partner'},
  samples:{type:'string'}, lod:{type:'string',default:'0'}, wind:{type:'string',default:'0,0'},
  speed:{type:'string',default:'0'}, actor:{type:'string'}, partner:{type:'string',default:'moss'},
  stage:{type:'string',default:'0'},slot:{type:'string'},
  gesture:{type:'string',default:'highFive'}, check:{type:'boolean',default:false},
  reduced:{type:'boolean',default:false},
  eye:{type:'string'}, look:{type:'string'},
} });
const root=resolve(values.web ?? fileURLToPath(new URL('../../',import.meta.url)));
const pack=resolve(values.pack ?? resolve(root,'private-assets/hd-pack'));
const ride=values.case==='ride', level=Number(values.lod), speed=Number(values.speed);
const gesture=values.gesture;
const reduced=values.reduced;
assert(['highFive','pet','feed','cheer'].includes(gesture));
assert(['ride','partner'].includes(values.case) && (level===0 || level===1));
const samples=(values.samples ?? (ride?'0.5':'0.445185185')).split(',').map(Number);
assert(samples.every(p=>Number.isFinite(p) && p>=0 && (ride || p<=1)));
const wind=values.wind.split(',').map(Number);
assert(wind.length===2 && wind.every(Number.isFinite));
const worldUrl=pathToFileURL(resolve(root,'src/world')+'/').href;
const file=n=>new URL(n,worldUrl);
const models=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8')).models;
const species=JSON.parse(readFileSync(file('rpg/companionSpecies.json'),'utf8')).species;
const decoder = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
decoder.register(parser=>({
  name:'numeric-geometry',
  beforeRoot() {
    for (const m of parser.json.meshes) for(const p of m.primitives) delete p.material;
  },
}));

// Only the asset provider, renderer services and unrelated scene imports
// are stubbed. The actor pool, animation, clothing, contacts and IK run live.
globalThis.clearanceAssets=new Map();
globalThis.clearanceWind=wind;
const stubs = new Map([
  ['./assetRegistry',"export const ASSET_TIER='hd-only', getHdModel=id=>globalThis.clearanceAssets.get(id)?.model;"],
  ['./hdAssets','export const hdStep=(_,f)=>Promise.resolve().then(f); export class HdAssets {dispose(){}} export class HdContext {constructor(_,view){this.view=view;} retain(m){return globalThis.clearanceAssets.get(m.entityId)} release(){} dispose(){} }'],
  ['./hdPainterlyBridge',"import {Mesh,ShaderMaterial} from 'three'; export const hdPainterlyBridge=()=>new ShaderMaterial(); export const createHdContact=()=>new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));"],
  ['@/app/settings','export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};'],
  ['@/scene3d/manager/FrameStream','export function streamFor(){throw Error("unexpected render");}'],
  ['@/scene3d/shared/studioKit',"import {Texture} from 'three';export function disposeSubtree(){};export const getGlowOrbTexture=()=>new Texture();"],
  ['../render/painterly/figure',"import {MeshLambertMaterial} from 'three';export const figurePaint=(color,_,o)=>new MeshLambertMaterial({color,...o});"],
  ['../render/pbrMaterials',"import {Texture} from 'three';export const getGroundContactAoTexture=()=>new Texture();"],
  ['@/world/graph/worldContent','export const WORLD_ISLANDS=[];'],
  ['../render/lodgeSites','export function guideLodgeCompanion(){} export function nearLodge(){}'],
  ['../render/painterly/worldUniforms','export const sampleWorldWind=v=>v.set(globalThis.clearanceWind[0],0,globalThis.clearanceWind[1]);'],
  ['./coarseFoundation','export default class Coarse {constructor(){throw Error("HD asset missing");}}'],
  ['./coarseStarterPortrait','export function starterPortrait(){throw Error("unexpected portrait");}'],
]);
const hooks=registerHooks({
  resolve(spec,ctx,next){
    if (ctx.parentURL?.startsWith(worldUrl)) {
      if (stubs.has(spec)) return {shortCircuit:true,url:file('numeric-'+encodeURIComponent(spec)+'.stub').href};
      if (spec.startsWith('.')) return {shortCircuit:true,url:new URL(spec+(spec.endsWith('.json')?'':'.ts'),ctx.parentURL).href};
    }
    return next(spec,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(worldUrl)) return next(url,ctx);
    const source=url.endsWith('.stub') ? stubs.get(decodeURIComponent(url.slice(worldUrl.length+8,-5))) :
      url.endsWith('.json') ? 'const data='+readFileSync(new URL(url),'utf8')+'; export default data; export const palettes=data.palettes' :
      stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {source,format:'module',shortCircuit:true};
  },
});
const load=n=>import(file('nodes/'+n+'.ts'));
const actors=await load('hdActors');
const { HdTraveller, PartnerPose }=await load('hdTraveller');
const { TravelCloth }=await load('travelCloth');
const { PARTNER_ACTION_SECONDS }=await load('partnerActions');
const { getPartnerContact }=await load('partnerContact');
const { TRAVELLERS }=await import(file('rpg/travellers.ts'));
const person=values.actor===undefined ? models.find(m=>m.entityId===TRAVELLERS[0].id) :
  models.filter(m=>m.rig==='humanoid')[Number(values.actor)];
const partnerId=ride?'foundation':values.slot===undefined?values.partner:Object.keys(species)[Number(values.slot)];
const stage=Number(values.stage);
const { maxEvolutionStage }=await import(file('rpg/evolution.ts'));
assert(Number.isInteger(stage) && stage>=0 && stage<=maxEvolutionStage(partnerId),'invalid growth stage');
const mount=partnerId==='foundation';
const animal=models.find(m=>m.entityId===partnerId);
// A roster slot may have a public companion only. Exercise the production
// fallback for that slot. Named and riding fixtures still require both skins.
assert(person?.rig==='humanoid' && species[partnerId] &&
  (animal || (!mount && values.slot!==undefined)),'missing fixture');
for (const model of animal?[person,animal]:[person]) {
  const path=resolve(pack,model['lod'+level].url),rel=relative(pack,path);
  assert(!isAbsolute(rel) && !rel.startsWith('..'));
  const bytes=readFileSync(path);
  const asset=await decoder.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  globalThis.clearanceAssets.set(model.entityId,{model,levels:[asset,asset],ready:Promise.resolve()});
}

const vec=()=>new T.Vector3();
const scene=new T.Scene(), owner=new T.Group(), camera=new T.PerspectiveCamera(49,16/9,.03,100);
scene.add(owner);
owner.rotation.y=Math.PI;
const floor=4.2;
owner.position.set(-22.35,floor,40.5);
camera.position.fromArray(values.eye?.split(',').map(Number) ?? (ride?[3.8,1.45,-1.65]:[-1.02,1.35,2.5])).add(owner.position);
camera.lookAt(vec().fromArray(values.look?.split(',').map(Number) ?? (ride?[0,1.24,0]:[.25,1,.1])).add(owner.position));
camera.updateMatrixWorld(true);
const detach=actors.configureHdRenderer({compile(){},initTexture(){},properties:{get:()=>({})}},scene,camera);
actors.setHdFailureHandler(e=>{throw e;});
const hero=new HdTraveller(owner,person), pose=new PartnerPose(()=>hero.refreshPartner()), cloth=new TravelCloth();
const companion=mount ? new (await load('FoundationCompanion')).FoundationCompanion(reduced) :
  new (await load('ModelCompanion')).ModelCompanion();
owner.add(companion.group);
if(mount) companion.setQuality(stage);
else companion.setSpecies({id:partnerId,...species[partnerId]},stage);
await actors.waitForHdActors();
assert(hero.ready && !!companion.hd===!!animal);
const ground={sampleVisualGround:()=>floor};
hero.handle.setGroundSampler(ground.sampleVisualGround);
companion.hd?.setGroundSampler(ground.sampleVisualGround);
const telemetry={speed,boosting:false,flying:false,strafe:0,yawRate:0,climb:0};
function step(dt){
  owner.position.z-=speed*dt;
  camera.position.z-=speed*dt;
  camera.updateMatrixWorld(true);
  cloth.step(dt,owner.position,Math.PI,telemetry,reduced);
  pose.step(dt,owner,reduced,!ride);
  hero.update(dt,telemetry,false,ride,0,reduced,false,cloth,speed,pose);
  if (mount) {
    companion.update(dt,true,ride,false,speed,reduced,ground);
    if (ride) assert(actors.alignHdSockets(hero.handle,companion.hd));
  } else companion.update(dt,false,reduced,false,undefined,0,ground);
  scene.updateMatrixWorld(true);
}
function meshOf(root){
  const meshes=[];
  root.traverseVisible(m=>{if(m.isSkinnedMesh && m.castShadow)meshes.push(m);});
  assert.equal(meshes.length,1,'expected one active skin');
  return meshes[0];
}
function skin(mesh){
  const n=mesh.geometry.attributes.position.count;
  return Array.from({length:n},(_,i)=>mesh.getVertexPosition(i,vec()).applyMatrix4(mesh.matrixWorld));
}
// Check each sole independently. A planted heel on one side can otherwise
// conceal a floating boot on the other when the waist turns toward the paw.
function supportAudit(mesh,points){
  const min=[Infinity,Infinity], sole=['ankle_l','ankle_r'];
  const ids=sole.map(name=>mesh.skeleton.bones.findIndex(b=>b.name===name));
  const index=mesh.geometry.attributes.skinIndex;
  for(let i=0;i<points.length;i++) {
    const side=ids.indexOf(index.getX(i));
    if(side>=0) min[side]=Math.min(min[side],points[i].y-floor);
  }
  const pads=[];
  companion.hd?.root.traverseVisible(node=>{
    if(/^socket_(paw|sole)/.test(node.name) && node.userData.hdStance===true)
      pads.push(node.getWorldPosition(vec()).y-floor);
  });
  return {bootsMm:min.map(mm),padsMm:pads.map(mm),planted:
    min.every(x=>Math.abs(x)<.001) && pads.every(x=>Math.abs(x)<.001)};
}
const mm=x=>+((x*1000).toFixed(4));
const xyz=p=>p.toArray().map(mm);

// Weld duplicate texture seams only for connected-component labels. Every
// subsequent measurement uses the original indices and full posed vertices.
function topology(mesh,personHeight=0){
  const g=mesh.geometry, {position,skinIndex}=g.attributes;
  const n=position.count;
  const indices=g.index?.array ?? Uint32Array.from({length:n},(_,i)=>i);
  const bones=Array.from({length:n},(_,i)=>mesh.skeleton.bones[skinIndex.getX(i)].name);
  const faces=[];
  const parent=Int32Array.from({length:n},(_,i)=>i);
  function find(i){
    while(i!==parent[i]) {parent[i]=parent[parent[i]]; i=parent[i];}
    return i;
  }
  const union=(i,j)=>{parent[find(i)]=find(j);};
  const boxes=new Map();
  let main;
  if (personHeight || ride) {
    const weld=new Map(), bind=skin(mesh);
    for(let i=0;i<n;i++){
      const key=bind[i].toArray().map(x=>Math.round(1e5*x)).join(',');
      if(weld.has(key)) union(i,weld.get(key));
      else weld.set(key,i);
    }
    for(let i=0;i<indices.length;i+=3) {
      union(indices[i],indices[i+1]); union(indices[i],indices[i+2]);
    }
    const sizes=new Map();
    for(let i=0;i<n;i++){
      const id=find(i);
      if(!boxes.has(id)) boxes.set(id,new T.Box3());
      boxes.get(id).expandByPoint(bind[i]);
      sizes.set(id,1+(sizes.get(id)??0));
      if (main===undefined || sizes.get(id)>sizes.get(main)) main=id;
    }
  }
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    const bone=bones[b]===bones[c]?bones[b]:bones[a];
    const box=boxes.get(find(a));
    let part='torso';
    if (!personHeight) {
      part=/head|ear|jaw|neck/.test(bone)?'head':/paw|shin|leg/.test(bone)?'limb':
        ride && bone==='body' && find(a)!==main ? 'detachedFitting' : 'body';
    } else if ((box.min.x>0 || box.max.x<0) && box.max.y-box.min.y>.24*personHeight &&
          box.max.z-box.min.z>.15*personHeight && box.min.y<.32*personHeight && box.max.y>.43*personHeight) {
      // Separate the entire long side accessory, including the vertices
      // influenced by skirt and cape bones, from the actual leg surface.
      part='sideGear';
    } else if (/^(hand|forearm)_/.test(bone)) part=bone;
    else if (/^cape/.test(bone)) part='cape';
    else if (/^hair/.test(bone)) part='hair';
    else if (/^(upper_leg|shin|ankle)_/.test(bone) && box.max.y<.43*personHeight) part=bone;
    else if (/^(upper_leg|hem|hips)/.test(bone)) part='hipGarment';
    faces.push({i,a,b,c,part});
  }
  return faces;
}
function posed(mesh,faces){
  const points=skin(mesh);
  const all=[], groups={};
  for(const f of faces) {
    const tri=new T.Triangle(points[f.a],points[f.b],points[f.c]);
    if (!tri.getArea()) continue;
    const box=new T.Box3().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
    const item={tri,box,id:f.i,part:f.part,verts:[tri.a,tri.b,tri.c]};
    all.push(item);
    (groups[f.part]??=[]).push(item);
  }
  return {all,groups,points};
}
function rigidPose(root) {
  const all=[];
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh || !mesh.geometry.attributes.position ||
       !mesh.material.visible || mesh.material.transparent || !mesh.material.depthWrite) return;
    const part=mesh.name==='familiar-mask'?'head':mesh.name.includes('wing')?'limb':'body';
    const {index,attributes}=mesh.geometry;
    const count=index?.count??attributes.position.count;
    const faces=[];
    for(let i=0;i<count;i+=3) faces.push({i:all.length+i/3,part,
      a:index?.getX(i)??i,b:index?.getX(i+1)??i+1,c:index?.getX(i+2)??i+2});
    for(const face of posed(mesh,faces).all) all.push(face);
  });
  assert(all.length,'empty public companion');
  return {all};
}
// Piecewise-linear height on a terrace has its extremum at a triangle
// corner. Clip the triangle at the floor to integrate the submerged area.
function groundAudit(groups){
  const parts={};
  for(const [label,items] of Object.entries(groups)) {
    let min=Infinity,below=0,area=0,lowest=Infinity,distal;
    for(const {tri,verts} of items) {
      const d=[];
      for (const p of verts) {
        const h=p.y-floor;
        if(h<min){min=h;distal=p;}
        d.push(h);
        lowest=Math.min(lowest,(1+p.clone().project(camera).y)/2);
      }
      d.sort((a,b)=>a-b);
      const [a,b,c]=d;
      if(a>=0) continue;
      below++;
      const fraction=c<=0?1:b>=0?a*a/((a-b)*(a-c)):1-c*c/((c-a)*(c-b));
      area+=fraction*tri.getArea();
    }
    parts[label]={heightMm:mm(min),below,areaCm2:+(area*1e4).toFixed(3),
      bottomPx:+(1080*lowest).toFixed(2),pointMm:xyz(distal.clone().sub(owner.position))};
  }
  return parts;
}
const bindMesh=globalThis.clearanceAssets.get(person.entityId).levels[0].scene;
bindMesh.updateMatrixWorld(true);
const personTopology=topology(bindMesh.getObjectByProperty('isSkinnedMesh',true),person.heightM);
const animalTopology=animal && topology(globalThis.clearanceAssets.get(animal.entityId).levels[0].scene.getObjectByProperty('isSkinnedMesh',true));
const restGeometry = new Map();
if (ride) hero.handle.root.traverse(node=>{
  if (node.isSkinnedMesh) restGeometry.set(node,node.geometry);
});

// BVH rejection uses lower bounds only. There is no contact tolerance or
// vertex stride. Always descend boxes that can contain a closer triangle.
function tree(items) {
  const box=new T.Box3();
  for(const it of items) box.union(it.box);
  if(items.length<=8) return {box,items};
  const v=box.getSize(vec());
  const k=v.x>v.y&&v.x>v.z?'x':v.y>v.z?'y':'z';
  items.sort((a,b)=>a.box.min[k]+a.box.max[k]-b.box.min[k]-b.box.max[k]);
  const m=items.length>>1;
  return {box,left:tree(items.slice(0,m)),right:tree(items.slice(m))};
}
function gap2(a,b) {
  const x=Math.max(0,a.min.x-b.max.x,b.min.x-a.max.x);
  const y=Math.max(0,a.min.y-b.max.y,b.min.y-a.max.y);
  const z=Math.max(0,a.min.z-b.max.z,b.min.z-a.max.z);
  return x*x+y*y+z*z;
}
const u=vec(),v=vec(),r=vec(),s=vec(),t=vec(),p=vec();
const clip=x=>Math.max(0,Math.min(1,x));
function edgeDistSq(a,b,c,d) {
  u.subVectors(b,a);v.subVectors(d,c); r.subVectors(a,c);
  const A=u.dot(u), B=u.dot(v), C=v.dot(v), D=u.dot(r), E=v.dot(r);
  const det=A*C-B*B;
  let x=det>0?clip((B*E-C*D)/det):0;
  const y=clip((B*x+E)/C);
  x=clip((B*y-D)/A);
  return r.addScaledVector(u,x).addScaledVector(v,-y).lengthSq();
}
function surfaceDistSq(a,b){
  let min=Infinity;
  for(let i=0;i<3;i++){
    const l=a.verts[i], m=b.verts[i];
    min=Math.min(min,b.tri.closestPointToPoint(l,p).distanceToSquared(l),
      a.tri.closestPointToPoint(m,p).distanceToSquared(m));
    for(let j=0;j<3;j++) min=Math.min(min,edgeDistSq(l,a.verts[(i+1)%3],b.verts[j],b.verts[(j+1)%3]));
  }
  return min;
}

const cuts=Array.from({length:6},vec);
function cutEdges(a,b,n){
  b.tri.getNormal(s);
  const origin=s.dot(b.tri.a);
  for(let j=0;j<3;j++){
    const x=a.verts[j],y=a.verts[(j+1)%3];
    const d=s.dot(x)-origin,e=s.dot(y)-origin;
    if ((d>0 && e>0) || (d<0 && e<0) || d===e) continue;
    t.lerpVectors(x,y,d/(d-e));
    if(b.tri.containsPoint(t)) cuts[n++].copy(t);
  }
  return n;
}
function measure(source,target){
  const hitSet=new Set(), targetSet=new Set(), regions={}, contour=new T.Box3();
  let min=Infinity, pairs=0, length=0;
  function check(a,b) {
    const gap=gap2(a.box,b.box);
    if (gap>min) return;
    if(gap===0) {
      // Only a positive-length intersection counts as penetration.
      // A shared point or coplanar support has a gap of zero.
      const count=cutEdges(a,b,cutEdges(b,a,0));
      if(count>1) {
        let chord=0;
        for(let j=1;j<count;j++)for(let k=0;k<j;k++)chord=Math.max(chord,cuts[j].distanceTo(cuts[k]));
        if(chord>1e-9){
          for(let j=0;j<count;j++) contour.expandByPoint(cuts[j]);
          hitSet.add(a.id);targetSet.add(b.id);
          regions[b.part]=(regions[b.part]??0)+1;
          pairs++; length+=chord; min=0;
        }
      }
    }
    if(min>0) min=Math.min(min,surfaceDistSq(a,b));
  }
  function visit(a,b){
    if(gap2(a.box,b.box)>min) return;
    if(a.items && b.items) {
      for(const x of a.items)for(const y of b.items)check(x,y);
      return;
    }
    const split=!b.items && (a.items || b.box.getSize(u).lengthSq()>a.box.getSize(v).lengthSq());
    const a1=split?a:a.left, b1=split?b.left:b;
    const a2=split?a:a.right,b2=split?b.right:b;
    if(gap2(a1.box,b1.box)<gap2(a2.box,b2.box)){visit(a1,b1);visit(a2,b2);}
    else {visit(a2,b2);visit(a1,b1);}
  }
  visit(tree(source),target);
  return {gapMm:mm(Math.sqrt(min)),pairs,...(pairs?{faces:[hitSet.size,targetSet.size],
    crossingMm:mm(length),spanMm:xyz(contour.getSize(vec())),regions}: {})};
}
// Compare different actors only. The source garment can be sewn into its
// belt in the rest pose. That fixed join is never a companion collision.
function actorAudit(wearer,other,marker){
  const peer=tree(other.all);
  const result={};
  for(const [name,items] of Object.entries(wearer.groups)) {
    const contact=measure(items,peer);
    if (!ride && marker && name.startsWith('hand_')) {
      let min=Infinity;
      for(const {tri} of items) min=Math.min(min,tri.closestPointToPoint(marker,p).distanceTo(marker));
      contact.markerGapMm=mm(min);
    }
    result[name]=contact;
  }
  return result;
}

try {
  for(let i=0;i<24;i++) step(1/60);
  if(!ride) {
    assert(companion.interactWithPlayer(gesture,owner));
    pose.start(gesture,companion.group,companion.interactionLift(gesture));
  }
  let elapsed=0;
  for(const sample of samples.sort((a,b)=>a-b)){
    const until=ride?sample:sample*PARTNER_ACTION_SECONDS[gesture];
    while(until-elapsed>1e-9){
      const dt=Math.min(1/60,until-elapsed);
      step(dt);elapsed+=dt;
    }
    const body=meshOf(hero.handle.root);
    const wearer=posed(body,personTopology);
    const other=animalTopology ? posed(meshOf(companion.hd.root),animalTopology) : rigidPose(companion.group);
    const mark=getPartnerContact(companion.group);
    const marker=ride?companion.hd.socket('socket_saddle').getWorldPosition(vec()):
      mark?.target.localToWorld(mark.point.clone());
    const report={scene:ride?'ride':gesture,sample,lod:level,stage,wind,speed,reduced,partnerSkin:!!animal,
      markerMm:marker&&xyz(marker.clone().sub(owner.position)),
      meshes:[wearer.all.length,other.all.length],ground:groundAudit(wearer.groups),peer:actorAudit(wearer,other,marker)};
    if (ride) report.seatErrorMm=mm(marker.distanceTo(hero.handle.socket('socket_seat').getWorldPosition(vec())));
    // Isolate the load-bearing skirt/saddle interface. Report even those
    // pairs in full above. Any contact with the host skin still fails.
    const crossings=Object.entries(report.peer).filter(([key,r])=>
      r.pairs && !(ride && key==='hipGarment' && r.regions.detachedFitting===r.pairs));
    report.crossings=crossings.map(([key])=>key);
    report.belowFloor=Object.entries(report.ground).filter(([,r])=>r.below>0).map(([k])=>k);
    const touching=!ride && gesture!=='cheer' && sample>=.26 && sample<=.71;
    if(!ride && !speed && sample>=.26 && sample<=.71) report.support=supportAudit(body,wearer.points);
    if(!ride && gesture==='cheer') assert.equal(mark,undefined,'cheer retained a hand contact');
    if (touching) report.handGapMm=Math.min(...Object.entries(report.peer)
      .filter(([k])=>k.startsWith('hand_')).map(([,r])=>r.markerGapMm ?? Infinity));
    report.pass=!crossings.length && !report.belowFloor.length &&
      (!ride || report.seatErrorMm<.001) && (!touching || report.handGapMm<10) &&
      (!report.support || report.support.planted);
    console.log(JSON.stringify(report));
    if (values.check && !report.pass) process.exitCode=1;
  }
  if (ride) {
    assert(restGeometry.size>0);
    hero.update(1/60,{...telemetry,speed:0},false,false,0,false,false,cloth,0,pose);
    for (const [mesh,geometry] of restGeometry) {
      assert(mesh.geometry===geometry,'a mounted clothing correction survived dismount');
    }
  }
} finally {
  pose.clear();
  hero.release();
  companion.dispose();
  detach();
  actors.disposeHdPool();
  hooks.deregister();
  delete globalThis.clearanceAssets;
  delete globalThis.clearanceWind;
}
