// From web/: node --single-threaded scripts/qa/meshpack-clean.mjs
// No server, renderer, export directory or changes to the source packs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {gzipSync,gunzipSync} from 'node:zlib';
import * as THREE from 'three';
import {cleanPart,cleanPacks} from '../art/clean-meshpack.mjs';

const art=new URL('../../src/world/nodes/art/',import.meta.url);
const codec=new URL('../meshpackPlugin.ts',import.meta.url);
const hook=registerHooks({resolve(id,ctx,next){
  if ((ctx.parentURL===codec.href||ctx.parentURL?.startsWith(art.href)) &&
      id.startsWith('.')&&!/\.\w+$/.test(id)) {
    return {url:new URL(id+'.ts',ctx.parentURL).href,shortCircuit:true};
  }
  return next(id,ctx);
}});
const {packMeshParts}=await import(codec);
const {unpackMesh}=await import(new URL('meshpack.ts',art));
hook.deregister();
const zip=bytes=>gzipSync(bytes).toString('base64');
const open=s=>gunzipSync(Buffer.from(s,'base64'));
function fixture(vertices,triangles,scale=1) {
  const bytes=Buffer.alloc(vertices.length*8+triangles.length*6);
  const albedo=Buffer.alloc(vertices.length*4);
  for(const [i,p] of vertices.entries()){
    p.forEach((x,j)=>bytes.writeInt16LE(x,i*8+j*2));
    bytes[i*8+6]=i%2;bytes[i*8+7]=120+i;
    albedo.writeUInt32LE(0xff00aa00+i,i*4);
  }
  triangles.flat().forEach((x,k)=>bytes.writeUInt16LE(x,vertices.length*8+k*2));
  return {data:zip(bytes),count:vertices.length,paints:['#fff','#fa4'],scale,albedo:zip(albedo)};
}

// Different material slots on fully coincident faces, reversed winding,
// collapsed edges, and unreferenced points which affect the support extent.
const a=[0,0,0],b=[1,0,0],c=[0,1,0];
const src=fixture([a,a,b,c,a,b,c,[2,0,0],[10,0,0]],
  [[0,2,3],[4,5,6],[3,2,0],[0,1,2],[0,0,0],[0,2,7]]);
const copy=structuredClone(src),trial=cleanPart(src);
assert.deepEqual(src,copy);
assert.deepEqual([...trial.remap],[0,-1,1,2,3,4,5,6,7]);
assert.deepEqual([...trial.keep],[1,1,1,0,0,1]);
assert.deepEqual([trial.removedFaces,trial.removedVertices],[2,1]);
assert.deepEqual(open(trial.part.albedo),Buffer.concat([open(src.albedo).subarray(0,4),open(src.albedo).subarray(8)]));
assert.equal(cleanPart(trial.part).part,trial.part,'cleaning is not idempotent');
const subtle=fixture([[-7079,3085,13627],[-7084,3085,13631],[-7089,3085,13635]],[[0,1,2]],.00025389865809349047);
assert.equal(cleanPart(subtle).part,subtle,'grid line gained nonzero area in the Float32 decoder');
// Exactly collinear at rest, including in Float32. Rounding each transformed
// position separately can give a rigid triangle nonzero area in a later pose.
const line=fixture([a,b,[2,0,0]],[[0,1,2]]);
assert.equal(cleanPart(line).part,line);
const rotated=unpackMesh(line).applyMatrix4(new THREE.Matrix4().makeRotationZ(.3).setPosition(.2,.1,0));
const point=i=>new THREE.Vector3().fromBufferAttribute(rotated.attributes.position,i);
assert(new THREE.Triangle(point(0),point(1),point(2)).getArea()>0);
rotated.dispose();
assert.throws(()=>cleanPart(fixture([a,a,a],[[0,1,2]])),/remaining/);
assert.throws(()=>cleanPart(fixture([a,b,c],[[0,0,3]])),/index/);
assert.throws(()=>cleanPart({...src,albedo:zip(Buffer.alloc(7))}),/albedo/);
assert.throws(()=>cleanPart({...src,paints:['#fff']}),/slot/);
assert.throws(()=>cleanPart({...src,scale:Infinity}),/Invalid part/);

// Use the actual Three.js decoder after the existing column codec. Independently
// walk surviving face corners in order, without relying on the cleaner's maps.
const asBits=a=>new Uint32Array(a.buffer,a.byteOffset,a.length);
function compareGeometry(before,after,dropped) {
  const attrs=Object.keys(before.attributes);
  assert.deepEqual(Object.keys(after.attributes),attrs);
  const pairs=attrs.map(name=>{
    const u=before.attributes[name],v=after.attributes[name];
    assert.equal(u.itemSize,v.itemSize);
    assert.equal(u.normalized,v.normalized);
    assert(u.array instanceof Float32Array && v.array instanceof Float32Array);
    return [asBits(u.array),asBits(v.array),u.itemSize];
  });
  const p=before.attributes.position.array,idx=before.index.array,output=after.index.array;
  const remap=new Int32Array(before.attributes.position.count).fill(-1);
  const reverse=new Int32Array(after.attributes.position.count).fill(-1);
  const same=(a,b)=>p[a]===p[b] && p[a+1]===p[b+1] && p[a+2]===p[b+2];
  let cursor=0;
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    if(same(a,b)||same(b,c)||same(a,c)){dropped?.push(i);continue;}
    for(let j=i;j<i+3;j++){
      const old=idx[j],next=output[cursor++];
      if(remap[old]!==-1){assert.equal(next,remap[old]);continue;}
      assert(next<reverse.length && reverse[next]===-1,'lost or welded a live point');
      remap[old]=next;reverse[next]=old;
      for(const [u,v,size] of pairs)for(let k=0;k<size;k++)assert.equal(u[old*size+k],v[next*size+k]);
    }
  }
  assert.equal(cursor,output.length);
  return (idx.length-cursor)/3;
}
function compare(source,candidate,palette) {
  const before=unpackMesh(source,palette),after=unpackMesh(candidate,palette);
  try {
    assert.deepEqual(Object.keys(before.attributes).sort(),['color','normal','position','uv']);
    return compareGeometry(before,after);
  }
  finally { before.dispose();after.dispose(); }
}
assert.equal(compare(src,trial.part,{}),2);
const {candidates,totals}=await cleanPacks();
const {palettes}=JSON.parse(readFileSync(new URL('travellers.bind.json',art)));
const variants={original:new Map(),candidate:new Map()};
const removedByStyle=new Map();
let activeFaces=0,activeVertices=0;
let removed=0,vertices=0,parts=0,retained=0,archived=0,codecBytesDelta=0,sourceBytesDelta=0,gzipBytesDelta=0;
for(const [name,file] of candidates){
  const original=readFileSync(new URL(name,art),'utf8');
  const source=JSON.parse(original),staged=JSON.parse(file);
  const packed=packMeshParts(structuredClone(staged));
  const before=JSON.stringify(packMeshParts(structuredClone(source))),after=JSON.stringify(packed);
  variants.original.set(name,before);
  variants.candidate.set(name,after);
  codecBytesDelta+=Buffer.byteLength(after)-Buffer.byteLength(before);
  gzipBytesDelta+=gzipSync(after).length-gzipSync(before).length;
  sourceBytesDelta+=Buffer.byteLength(file)-Buffer.byteLength(original);
  assert.deepEqual(Object.keys(source),Object.keys(staged));
  assert.deepEqual(staged.rig,source.rig);
  for(const [key,part] of Object.entries(source)){
    if(key==='rig')continue;
    const out=staged[key],palette=palettes[key.split('_')[0]]??palettes.rowan;
    assert.equal(cleanPart(out).part,out,'second pass changed '+key);
    const delta=compare(part,packed[key],palette);
    if(!delta&&out.count===part.count)assert.deepEqual(part,out);
    assert.equal(out.scale,part.scale);
    assert.deepEqual(out.paints,part.paints);
    assert.equal(typeof out.albedo,typeof part.albedo);
    const old=open(part.data),next=open(out.data);
    const oldColour=part.albedo&&open(part.albedo),nextColour=out.albedo&&open(out.albedo);
    let j=0;
    for(let i=0;i<part.count;i++){
      if(j<out.count&&old.readBigUInt64LE(8*i)===next.readBigUInt64LE(8*j)&&
          (!oldColour||oldColour.readUInt32LE(4*i)===nextColour.readUInt32LE(4*j)))j++;
    }
    assert.equal(j,out.count,'changed vertex bytes or ordering');
    const stale=name==='travellers.mesh.json' && /^(reef|dusk)_/.test(key);
    if(stale)archived+=delta;
    else {
      activeFaces+=(old.length-part.count*8)/6;
      activeVertices+=part.count;
      const style=key.split('_')[0];
      if(palettes[style])removedByStyle.set(style,(removedByStyle.get(style)??0)+delta);
    }
    retained+=(next.length-out.count*8)/6;
    parts++;
    removed+=delta;
    vertices+=part.count-out.count;
  }
  assert.equal(readFileSync(new URL(name,art),'utf8'),original);
}
assert.equal(candidates.size,8);
assert.equal(parts,totals.parts);
assert.equal(removed,totals.removedFaces);
assert.equal(vertices,totals.removedVertices);

// Keep the two outfit caches separate and feed both the release codec output.
// Only the mesh consumers need a second instance. Everything else, including
// Three and the painterly shader factories, uses the normal shared modules.
const nodes=new URL('../',art),root=new URL('../../src/',import.meta.url);
function loadActors(){
  return registerHooks({
    resolve(id,ctx,next){
      if(!ctx.parentURL?.startsWith(root.href)||(!id.startsWith('.')&&!id.startsWith('@/')))return next(id,ctx);
      const url=id.startsWith('@/')?new URL(id.slice(2),root):new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(url.pathname))url.pathname+='.ts';
      if(/\/(travellerMesh|leafDrake)\.ts$|\.mesh\.json$/.test(url.pathname))url.hash=new URL(ctx.parentURL).hash;
      return {url:url.href,shortCircuit:true};
    },
    load(id,ctx,next){
      if(!id.startsWith(root.href))return next(id,ctx);
      const url=new URL(id),module=source=>({format:'module',source,shortCircuit:true});
      if(url.pathname.endsWith('.ts'))return module(stripTypeScriptTypes(readFileSync(url,'utf8'),{mode:'transform'}));
      if(url.pathname.endsWith('travellers.bind.json')){
        return module('const data='+readFileSync(url,'utf8')+';export default data;export const {palettes}=data;');
      }
      if(url.pathname.endsWith('.mesh.json')){
        const json=variants[url.hash.slice(1)].get(url.pathname.split('/').at(-1));
        assert(json,'Missing staged mesh '+id);
        return module('export default '+json);
      }
      return next(id,ctx);
    },
  });
}
function materialState(material){
  const {uuid,...settings}=material.toJSON();
  const {vertexShader,fragmentShader}=THREE.ShaderLib.lambert;
  const shader={vertexShader,fragmentShader,uniforms:{}};
  material.onBeforeCompile(shader);
  return {settings,program:material.customProgramCacheKey(),shader};
}
const framesPerRun=270;
const stats={travellers:0,bosses:0,frames:0,closedFrames:0,partialBlinks:0,materials:0,posedFaces:0};
function compareRig(a,b){
  const list=root=>{const result=[];root.traverse(node=>result.push(node));return result;};
  const left=list(a),right=list(b),materials=new Map(),changed=[];
  assert.equal(left.length,right.length);
  for(const [i,u] of left.entries()){
    const v=right[i];
    assert.equal(u.name,v.name);
    assert.equal(u.type,v.type);
    assert.equal(u.children.length,v.children.length);
    if(!u.isMesh)continue;
    const dropped=[];
    if(compareGeometry(u.geometry,v.geometry,dropped))changed.push([u,dropped]);
    if(!materials.has(u.material)){
      assert.deepEqual(materialState(u.material),materialState(v.material));
      materials.set(u.material,v.material);
      stats.materials++;
    }
    assert.equal(materials.get(u.material),v.material);
  }
  const triangle=new THREE.Triangle();
  return ()=>{
    a.updateWorldMatrix(true,true);b.updateWorldMatrix(true,true);
    for(const [i,u] of left.entries()){
      const v=right[i];
      assert.equal(u.visible,v.visible,u.name);
      assert(u.matrixWorld.elements.every(Number.isFinite)&&u.matrixWorld.equals(v.matrixWorld),u.name+' pose');
      if(u.isMesh){
        assert.equal(materials.get(u.material),v.material);
        assert.equal(u.material.opacity,v.material.opacity);
        assert.equal(u.material.emissiveIntensity,v.material.emissiveIntensity);
      }
    }
    // Matching rigid matrices plus matching local attributes cover all live
    // corners. Re-evaluate each discarded face in Float32 for every pose.
    for(const [mesh,dropped] of changed){
      const {index,attributes}=mesh.geometry;
      function pose(point,i){
        point.fromBufferAttribute(attributes.position,index.getX(i)).applyMatrix4(mesh.matrixWorld);
        point.set(Math.fround(point.x),Math.fround(point.y),Math.fround(point.z));
      }
      for(const i of dropped){
        pose(triangle.a,i);pose(triangle.b,i+1);pose(triangle.c,i+2);
        assert.equal(triangle.getArea(),0,mesh.name+' posed face '+i/3);
      }
      stats.posedFaces+=dropped.length;
    }
    stats.frames++;
  };
}
async function checkActors(){
  const versions=[];
  for(const key of Object.keys(variants)){
    const {PlayerAdventurer}=await import(new URL('PlayerAdventurer.ts#'+key,nodes));
    const {prepareTraveller}=await import(new URL('art/travellerMesh.ts#'+key,nodes));
    const {buildBossRig}=await import(new URL('coarseBossRig.ts#'+key,nodes));
    versions.push({PlayerAdventurer,prepareTraveller,buildBossRig});
  }
  const {TRAVELLERS}=await import(new URL('../rpg/travellers.ts',nodes));
  for(const {id} of TRAVELLERS){
    for(const api of versions)await api.prepareTraveller(id);
    for(const reduced of [false,true]){
      const actors=versions.map(api=>new api.PlayerAdventurer(reduced,id));
      const check=compareRig(...actors.map(actor=>actor.group.getObjectByName('adventurer_asset')));
      const eyes=actors[0].group.getObjectByName('eyes'),lids=actors[0].group.getObjectByName('lids');
      const position=new THREE.Vector3();
      let closed=0,partial=0;
      const start=stats.posedFaces;
      for(let i=0;i<framesPerRun;i++){
        const riding=i>=165&&i<190,flying=i>=190&&i<226,swimming=i>=226&&i<258;
        const speed=i>=130&&i<258?7:0;
        const input={speed,boosting:speed>0,flying,strafe:0,climb:0,yawRate:Math.sin(i/33)};
        position.z+=speed/60;
        for(const actor of actors){
          if(i===0)actor.greet();
          if(i===104)actor.triggerFire();
          actor.updateGround(1/60,position,.18,input,flying,false,riding,swimming?1.3:0);
          if(riding)actor.alignRider(1);
        }
        check();
        assert.notEqual(eyes.visible,lids.visible);
        if(lids.visible)closed++;
        else if(eyes.scale.y<1)partial++;
      }
      assert.equal(stats.posedFaces-start,(removedByStyle.get(id)??0)*framesPerRun,id+' cleanup coverage');
      assert.equal(closed>0,!reduced&&id!=='clover',id+' blink');
      assert.equal(partial>0,!reduced&&id!=='clover',id+' partial blink');
      stats.closedFrames+=closed;
      stats.partialBlinks+=partial;
      for(const actor of actors)actor.dispose();
    }
    stats.travellers++;
  }
  const {figurePaint}=await import(new URL('../render/painterly/figure.ts',nodes));
  const {relicPaint}=await import(new URL('../render/painterly/relic.ts',nodes));
  const {WORLD_ENEMIES}=await import(new URL('../rpg/rpgContent.ts',nodes));
  for(const {accent,archetype} of WORLD_ENEMIES.filter(enemy=>enemy.isBoss)){
    const bosses=versions.map(api=>{
      const group=new THREE.Group();
      const paint=figurePaint('#fff','story',{vertexColors:true,emissive:accent,emissiveIntensity:.012});
      const glow=relicPaint('crystal',new THREE.Color(accent).lerp(new THREE.Color('#ffedbf'),.32),accent,.78);
      return {group,rig:api.buildBossRig(archetype,group,paint,glow)};
    });
    const check=compareRig(...bosses.map(boss=>boss.group));
    const gaze=bosses[0].group.getObjectByName(bosses[0].group.children[0].name.replace('Body','Gaze'));
    let blink=false;
    for(let i=0;i<framesPerRun;i++){
      for(const {rig} of bosses)rig.pose(i/60,i<10 ? .6 : 0,i>20&&i<70 ? 1 : 0,i>=70&&i<90 ? 1 : 0,i>=240);
      check();
      if(gaze.scale.y<.15)blink=true;
    }
    assert(blink,archetype+' blink');
    for(const {group} of bosses)group.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
    stats.bosses++;
  }
}
const loader=loadActors();
try{
  // Only the player's procedural shadow and halo need a canvas in CPU tests.
  globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
  await checkActors();
}finally{
  delete globalThis.document;
  loader.deregister();
}
assert.equal(stats.travellers,5);
assert.equal(stats.bosses,3);
assert(stats.posedFaces>0,'No edited mesh reached the live actors');
console.log(JSON.stringify({...totals,retained,activeFaces,activeVertices,activeRemoved:removed-archived,archivedRemoved:archived,
  sourceBytesDelta,codecBytesDelta,gzipBytesDelta,...stats,verified:true}));
