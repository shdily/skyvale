// node --no-warnings --single-threaded --v8-pool-size=1 scripts/qa/cavern-stone.mjs
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from 'three';
const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {SanctuaryStage}=await import('@/world/render/SanctuaryStage');
const {GroundTravelController}=await import('@/world/render/GroundTravelController');
const {GROTTO_LEVEL}=await import('@/world/render/painterly/reflectedPool');
const {painterlyAir}=await import('@/world/render/painterly/air');
globalThis.window=new EventTarget();
const gradient=()=>({addColorStop(){}});
globalThis.document={createElement:()=>({getContext:()=>({
  createRadialGradient:gradient,createLinearGradient:gradient,fillRect(){}})})};

// Before this change, same full stage assembly and fixture.
const limits={
  'dawn-cavern':[[186,318384,18],[184,159602,18]],
  'waterfall-grotto':[[232,274902,10],[222,171914,10]],
};
const targets={
  'dawn-gallery':12,'dawn-chute':2,'dawn-fault':21,
  'grotto-apron':9,'grotto-flowstone':8,'grotto-calcite':20,'grotto-ribs':18,'grotto-reef':16,
};

// Ordered volume ratios are unchanged by a mesh's translation, yaw and
// non-uniform scale. Count distinct rock forms independently of placement.
function profile(points){
  const a=points[0],b=points[3].clone().sub(a),c=points[8].clone().sub(a);
  const axis=b.cross(c);
  const h=points.map(p=>axis.dot(p.clone().sub(a)));
  const extent=Math.max(...h)-Math.min(...h);
  assert.ok(extent>1e-5);
  return h.map(x=>Math.round(300*x/extent)).join();
}

function auditBlock(mesh,records,arches){
  const g=mesh.geometry,{position:p,normal:n}=g.attributes;
  const vertices=[],seen=new Set(),edges=new Map(),labels=Array.from({length:p.count},(_,i)=>i);
  const root=i=>{while(labels[i]!==i)i=labels[i];return i;};
  for(let i=0;i<p.count;i++){
    const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
    assert.ok(Math.abs(new T.Vector3().fromBufferAttribute(n,i).length()-1)<.0001);
    const key=v.toArray().map(x=>Math.round(1e4*x)).join();
    assert.ok(!seen.has(key),'unwelded corner '+mesh.name);
    seen.add(key); vertices.push(v);
    const x=Math.abs(v.x),z=v.z;
    if(mesh.name==='dawn-gallery')assert.ok(x>5.02);
    if(mesh.name==='dawn-chute')assert.ok(x>19.23);
    if(mesh.name==='dawn-fault')assert.ok(x>19.23 || z< -56,'dawn camera');
    if(mesh.name==='grotto-apron')assert.ok(z>51.5);
    if(mesh.name==='grotto-calcite')assert.ok(v.y>11.8);
    if(['grotto-flowstone','grotto-ribs','grotto-reef'].includes(mesh.name))
      assert.ok(x>17.23 || z< -55.9,'grotto camera');
  }
  const index=g.index.array;
  for(let j=0;j<index.length;j+=3){
    for(let k=0;k<3;k++){
      const a=index[j+k],b=index[j+(k+1)%3];
      const edge=Math.min(a,b)*p.count+Math.max(a,b);
      // Each welded edge is traversed once in each direction.
      const flag=a<b?1:2,prior=edges.get(edge)??0;
      assert.equal(prior&flag,0);
      edges.set(edge,prior|flag);
      const from=root(a),to=root(b);
      if(from!==to)labels[Math.max(from,to)]=Math.min(from,to);
    }
  }
  for(const e of edges.values())assert.equal(e,3);
  const parts=new Map();
  vertices.forEach((v,i)=>{
    const label=root(i);
    if(!parts.has(label))parts.set(label,[]);
    parts.get(label).push(v);
  });
  assert.ok(parts.size<=4);
  for(const points of parts.values()){
    if(mesh.name==='grotto-apron'||mesh.name==='grotto-reef'){
      const low=Math.min(...points.map(p=>p.y));
      assert.ok(low<GROTTO_LEVEL-.35,'rock suspended above water');
    }
    if(mesh.name==='grotto-calcite'){
      const cap=points.at(-2),tip=points.at(-1);
      const ray=new T.Raycaster(new T.Vector3(cap.x,cap.y-6,cap.z),new T.Vector3(0,1,0),0,14);
      const joint=ray.intersectObjects(arches,false)[0];
      assert.ok(joint && joint.point.y+.10<cap.y && tip.y<joint.point.y,'detached calcite');
    }
    const row=records[mesh.name]??=new Set();
    const signature=profile(points);
    assert.ok(!row.has(signature),'repeated '+mesh.name);
    row.add(signature);
  }
}

function finish(material,levels){
  const shader={...T.ShaderLib.lambert,uniforms:{}};
  material.onBeforeCompile(shader,{});
  const name=material.userData.paintFinish,u=shader.uniforms;
  const lstar=c=>116*Math.cbrt(.2126*c.r+.7152*c.g+.0722*c.b)-16;
  const [low,base,high]=[u.caveLow,u.caveMid,u.caveHigh].map(o=>lstar(o.value));
  assert.ok(base-low>12 && high-base>15,name+' tone range');
  levels[name]=+base.toFixed(2);
  assert.ok(u.uSun===painterlyAir().uniforms.uSun && u.uSun.value.y>.5);
  if(name==='basalt')assert.equal(u.dawnLamp.value.length,6);
  const f=shader.fragmentShader;
  assert.match(f,/lampsOnFace\(vWorld,face\)/);
  assert.match(f,/reach\*projection/);
  assert.match(f,/fwidth\(vWorld\)/);
  assert.doesNotMatch(f,/\bcells3\(/);
}

function room(id,compact){
  const stage=new SanctuaryStage(id,false,compact,compact);
  for(const tick of stage.assemble())void tick;
  stage.group.updateMatrixWorld(true);
  stage.activate();
  const budget=limits[id][+compact];
  let meshes=0,triangles=0,lights=0;
  const records={},materials=new Set(),occluders=[];
  const arches=stage.group.children.filter(o=>o.isMesh && o.geometry.type==='TorusGeometry' &&
    o.material.userData?.paintFinish==='karst');
  if(id==='waterfall-grotto'){
    assert.equal(arches.length,5);
    for(const mesh of arches){
      const {normal}=mesh.geometry.attributes;
      const {radialSegments:r,tubularSegments:t}=mesh.geometry.parameters;
      for(let j=0;j<=t;j++){
        const a=new T.Vector3().fromBufferAttribute(normal,j),b=new T.Vector3().fromBufferAttribute(normal,r*(t+1)+j);
        assert.ok(a.distanceTo(b)<1e-6,'arch seam');
      }
    }
    const colors=stage.group.getObjectByName('grotto-vault').geometry.attributes.color;
    assert.ok(new Set(Array.from(colors.array,x=>Math.round(255*x))).size>=30);
  }
  stage.group.traverse(o=>{
    if(o.isLight)lights++;
    if(!o.isMesh)return;
    meshes++;const g=o.geometry;
    triangles+=(g.index?.count??g.attributes.position.count)/3;
    if(o.material.customProgramCacheKey?.().startsWith('cavern-bedding'))materials.add(o.material);
    if(Object.hasOwn(targets,o.name)){
      assert.ok(!o.matrixAutoUpdate && o.receiveShadow);
      occluders.push(o);
      auditBlock(o,records,arches);
    }
  });
  assert.ok(meshes<budget[0] && triangles<=budget[1]);
  assert.equal(lights,compact?4:11);
  const levels={};
  for(const material of materials)finish(material,levels);
  if(id==='waterfall-grotto')assert.ok(levels.karst-levels.plunge>14 && levels.calcite-levels.karst>9);
  for(const [name,total] of Object.entries(targets)){
    if(name.startsWith('dawn')!==(id==='dawn-cavern'))continue;
    assert.equal(records[name].size,compact&&name==='grotto-reef'?8:total,name);
  }
  const camera=new T.PerspectiveCamera(46.1,844/390,.5,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:()=>0});
  actor.usePhoneCamera();
  const cfg=stage.travelConfig,[x,,z]=stage.spawnPoint;
  actor.enterSanctuaryMode(cfg,x,z);
  assert.equal(cfg.exclusions.length,budget[2]);
  const body=new T.Vector3(x,1.31,z),ray=new T.Raycaster();
  for(let j=0;j<=180;j++){
    actor.orbitYaw=2*Math.PI*j/180;
    actor.setCameraView(.19,7.12);
    camera.updateMatrixWorld();
    ray.set(camera.position,body.clone().sub(camera.position).normalize());
    ray.near=.5;ray.far=camera.position.distanceTo(body)-.17;
    assert.equal(ray.intersectObjects(occluders,false).length,0);
  }
  for(const wall of stage.barriers.filter(b=>b.kind==='assist')){
    assert.ok(!actor.isFree(0,wall.z));
    assert.ok(stage.tryAssistBreak(new T.Vector3(0,1,wall.z+4.1)));
  }
  actor.updateSanctuaryExclusions(stage.buildExclusions());
  let steps=0;
  for(let z=cfg.bounds.minZ;z<=cfg.bounds.maxZ;z+=.5){
    if(cfg.isWalkable(0,z)){assert.ok(actor.isFree(0,z));steps++;}
  }
  stage.resetForRetry(false);
  actor.updateSanctuaryExclusions(stage.buildExclusions());
  assert.equal(cfg.exclusions.length,budget[2]);
  actor.dispose();stage.dispose();
  console.log(JSON.stringify({id,compact,meshes,triangles,lights,levels,steps,entranceAngles:181,
    profiles:Object.fromEntries(Object.entries(records).map(([name,set])=>[name,set.size]))}));
}
for(const id of Object.keys(limits))for(const compact of [false,true])room(id,compact);
