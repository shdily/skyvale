#!/usr/bin/env node
// Run with node --single-threaded scripts/qa/highland-forms.mjs.
// Load only the field skeleton, the public species table and its builders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import ts from 'typescript';
import * as T from 'three';

const world=fileURLToPath(new URL('../../src/world/',import.meta.url));
const roster=JSON.parse(readFileSync(resolve(world,'rpg/petSpeciesExpanded.json'),'utf8')).species;
const cache=new Map();
function load(id) {
  if(id==='three')return T;
  if(id==='./roamingCoat')return {roamingCoat:()=>new T.MeshBasicMaterial()};
  assert(/^\.\/(?:roaming(?:Rig|Highland\w+)|fieldGesture)$/.test(id),id);
  if(cache.has(id))return cache.get(id);
  const source=readFileSync(resolve(world,'render',id+'.ts'),'utf8');
  const {outputText}=ts.transpileModule(source,{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
  }});
  const exported={};
  cache.set(id,exported);
  new Function('exports','require',outputText)(exported,load);
  return exported;
}
const {FieldRig}=load('./roamingRig');
const {buildHighlands}=load('./roamingHighlands');
const expected=[65,69,70,71,75,81,83,85,88,89,91,94,95,96,97];
const models=Object.entries(roster).map(([id,def])=>({id,...def})).sort((a,b)=>a.dex-b.dex);

const v=new T.Vector3(), a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
const stats={forms:0,poses:0,landmarks:0,compactTriangles:0,fullTriangles:0,maxHeightError:0,
  maxGroundError:0,minFlight:Infinity,minProfileDistance:Infinity};
const counts=new Map();
const signed=[-1,1];
function checkForm(def,geometry) {
  const p=geometry.attributes.position;
  const has=(rule,label)=>{
    for(let i=0;i<p.count;i++)if(rule(p.getX(i),p.getY(i),p.getZ(i))) {
      stats.landmarks++;
      return;
    }
    assert.fail(def.id+' missing '+label);
  };
  const both=(rule,label)=>{
    for(const s of signed)has((x,y,z)=>rule(s*x,y,z),label);
  };
  if(def.shape!=='bird') {
    both((x,y)=>x>.08 && y<.001,'ground pads');
    if(def.native.form!=='rabbit')for(const end of signed)
      both((x,y,z)=>x>.08 && y<.001 && z*end>.08,'separate feet');
  } else {
    both((x,y,z)=>x>.07 && y<.061 && z>.1,'curved talons');
    has((x,y,z)=>Math.abs(x)<.045 && y<.932 && z>.612,'hooked beak');
  }
  switch(def.id) {
    case 'sprout-fawn':
      both((x,y,z)=>x>.26 && y>1.56 && z>.48,'paired sprouts');
      break;
    case 'aurora-deer':
      both((x,y,z)=>x>.6 && y>2.19 && z>.41,'outer antler beam');
      both((x,y,z)=>x>.21 && x<.46 && y>2.19 && z>.4,'deer tines');
      break;
    case 'leaf-fox':
      both((x,y,z)=>x>.32 && y<.69 && z< -1.24,'trailing willow sprays');
      break;
    case 'frost-fox':
      both((x,y,z)=>x>.17 && y>1.03 && z<-.83,'ice blossom');
      break;
    case 'stone-jackal':
      both((x,y,z)=>x>.07 && y<.7 && z>.89,'obsidian fangs');
      both((x,y,z)=>x>.19 && y>1.46 && z>.4,'pricked ears');
      break;
    case 'bloom-bunny':
      has((x,y,z)=>x<-.43 && y>.93 && z>.09,'flopped ear');
      has((x,y)=>x>.18 && y>1.49,'raised ear');
      both((x,y,z)=>x>.11 && y>.921 && z>.275,'flower crown');
      break;
    case 'snow-bunny':
      both((x,y,z)=>x>.18 && y>1.65 && z<-.13,'swept ears');
      both((x,y,z)=>x>.25 && y<.1 && z>.19,'broad hind feet');
      break;
    case 'thorn-hedgehog': {
      let spikes=0;
      for(let i=0;i<p.count;i++)if(p.getY(i)>.46 && p.getZ(i)<.257 &&
        Math.hypot(p.getX(i),(p.getY(i)-.446)/.89,(p.getZ(i)+.113)/1.13)>.519)spikes++;
      assert(spikes>=30,def.id+' quill fan');
      has((x,y,z)=>z>.69 && y<.43,'pointed nose');
      break;
    }
    case 'moss-bear':
      has((x,y,z)=>y>1.41 && z<.03,'back foliage');
      both((x,y,z)=>x>.45 && y>1 && z<.2,'moss mantle');
      break;
    case 'desert-lynx':
      both((x,y,z)=>x>.29 && y>1.31 && z>.3,'ear tufts');
      assert(geometry.boundingBox.min.z>-.9,'lynx needs a short tail');
      break;
    case 'snow-leopard':
      has((x,y,z)=>z< -1.52 && x>.13,'long curled tail');
      both((x,y,z)=>x>.322 && y<.1 && z>.37,'snowshoe forepaws');
      break;
    case 'pharaoh-sphinx':
      both((x,y,z)=>x>.91 && y>1.6 && z<-.4,'folded primary tips');
      has((x,y,z)=>Math.abs(x)<.08 && y>1.72 && z>.57,'sun crown');
      break;
    case 'glacier-whelp':
      has((x,y,z)=>Math.abs(x)<.023 && y>1.28 && z>.31,'ice crest');
      both((x,y,z)=>x>.43 && y>.9 && z>.19,'round ears');
      break;
    case 'obsidian-roc':
      both((x,y,z)=>x>2.12 && y>.8 && z>-.27,'extended obsidian primaries');
      has((x,y,z)=>z< -1.18 && y<.299,'fanned tail');
      break;
    case 'frost-owl':
      both((x,y,z)=>x>1.73 && y>.79 && z>-.46,'round primaries');
      both((x,y,z)=>x>.33 && y>1.41 && z>.113,'crown tufts');
      both((x,y,z)=>x>.12 && y>1 && z>.613,'forward eye discs');
      break;
    default:assert.fail('Unexpected ecology '+def.id);
  }
}

function profile(geometry){
  const p=geometry.attributes.position, {min,max}=geometry.boundingBox;
  const h=max.y-min.y, samples=new Array(24).fill(0);
  for(let i=0;i<p.count;i++){
    const band=Math.min(7,Math.floor((p.getY(i)-min.y)*8/h))*3;
    samples[band]=Math.max(samples[band],Math.abs(p.getX(i))/h);
    samples[band+1]=Math.max(samples[band+1],p.getZ(i)/h);
    samples[band+2]=Math.max(samples[band+2],-p.getZ(i)/h);
  }
  return samples;
}
function bounds(mesh){
  mesh.updateMatrixWorld(true);
  let floor=Infinity,crown=-Infinity;
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
    mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
    assert(Number.isFinite(v.x+v.y+v.z),'invalid posed vertex');
    floor=Math.min(floor,v.y);
    crown=Math.max(crown,v.y);
  }
  return {floor,crown};
}
for(const compact of [false,true]){
  const built=[],profiles=[];
  for(const def of models) {
    const rig=new FieldRig(def,compact);
    if(!buildHighlands(rig))continue;
    const model=rig.finish(), {mesh}=model, g=mesh.geometry;
    built.push(def.dex);
    stats.forms++;
    assert(mesh.isSkinnedMesh && mesh.skeleton.bones.length>=10,def.id);
    const {position,normal,color,skinIndex,skinWeight}=g.attributes;
    for(const arr of [position,normal,color,skinIndex,skinWeight])assert(arr.array.every(Number.isFinite));
    assert(skinIndex.array.every(i=>i<mesh.skeleton.bones.length));
    assert(g.index.array.every(i=>i<position.count));
    assert(new Set(color.array).size>8,'limited palette '+def.id);
    const triangles=g.index.count/3;
    if(compact){
      assert(triangles<counts.get(def.id),def.id+' compact mesh');
      stats.compactTriangles+=triangles;
    } else {
      counts.set(def.id,triangles);
      stats.fullTriangles+=triangles;
    }
    for(let i=0;i<g.index.count;i+=3){
      a.fromBufferAttribute(position,g.index.getX(i));
      b.fromBufferAttribute(position,g.index.getX(i+1));
      c.fromBufferAttribute(position,g.index.getX(i+2));
      assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-19,'collapsed face '+def.id);
    }
    checkForm(def,g);
    const samples=profile(g);
    for(const previous of profiles) {
      const distance=Math.max(...samples.map((x,i)=>Math.abs(x-previous[i])));
      assert(distance>.06,def.id+' duplicate silhouette');
      stats.minProfileDistance=Math.min(stats.minProfileDistance,distance);
    }
    profiles.push(samples);
    const rest=bounds(mesh);
    stats.maxHeightError=Math.max(stats.maxHeightError,Math.abs(rest.crown-rest.floor-def.height));
    assert(Math.abs(rest.crown-rest.floor-def.height)<1e-5,def.id+' rest height');
    const pose0=mesh.skeleton.bones.map(j=>j.matrix.clone());
    const animated=new Set();
    const scale=mesh.scale.clone();
    for(const time of [0,.37,1.21,1.8,2.77,3.69,5.83,7.44]){
      model.pose(time,time<2.6?.19:.95);
      const {floor,crown}=bounds(mesh);
      mesh.skeleton.bones.forEach((j,i)=>{
        if(j.matrix.elements.some((x,k)=>Math.abs(x-pose0[i].elements[k])>.002))animated.add(i);
      });
      assert(scale.equals(mesh.scale),'animated size '+def.id);
      if(def.shape==='bird'){
        stats.minFlight=Math.min(stats.minFlight,floor);
        assert(floor>.05,'wing clearance '+def.id);
      } else {
        stats.maxGroundError=Math.max(stats.maxGroundError,Math.abs(floor));
        assert(Math.abs(floor)<1e-5,'floating foot '+def.id);
      }
      assert(Math.abs(model.crest-crown)<1e-5,def.id+' moving crown');
      assert(Math.abs(model.centerY-(floor+crown)*.5)<1e-5,def.id+' moving centre');
      stats.poses++;
    }
    assert(animated.size>=5,'too few moving joints '+def.id);
    const second=new FieldRig(def,compact);
    assert(buildHighlands(second));
    const shared=second.finish();
    assert.equal(shared.mesh.geometry.attributes.position.array,position.array);
    assert.notEqual(shared.mesh.skeleton,mesh.skeleton);
    const again=bounds(shared.mesh);
    assert(Math.abs(again.crown-rest.crown)<1e-5,'pose leaked into cache '+def.id);
    model.dispose();
    shared.dispose();
  }
  assert.deepEqual(built,expected);
}
console.log('Highland anatomy',stats);
