// node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/mirror-stone.mjs
// Exercise real room geometry and actor collision data without WebGL.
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
    if(url.endsWith('?url'))return {format:'module',source:'export default '+JSON.stringify(url),shortCircuit:true};
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
globalThis.window=new EventTarget();
const gradient=()=>({addColorStop(){}});
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:gradient,createLinearGradient:gradient,fillRect(){}}),
})};
const {SanctuaryStage}=await import('@/world/render/SanctuaryStage');
const {makeFlutedColumnGeometry}=await import('@/world/render/painterly/cutStone');
const {GroundTravelController}=await import('@/world/render/GroundTravelController');
const close=(a,b)=>assert(Math.abs(a-b)<.00001,a+' != '+b);
const up=new T.Vector3(0,1,0),down=new T.Vector3(0,-1,0);
function verifyShaft(mesh,solids){
  const g=mesh.geometry;
  const {height,radiusTop,radiusBottom,radialSegments}=g.parameters;
  const original=makeFlutedColumnGeometry(radiusTop,radiusBottom,height,radialSegments/8);
  const [side,top,bottom]=original.groups;
  const under=radiusBottom===.9; // armillaries have a visible opening beneath their base
  for(const key of ['normal','position','uv']) assert.deepEqual(g.attributes[key].array,original.attributes[key].array);
  assert.deepEqual(g.index.array.subarray(0,side.count),original.index.array.subarray(0,side.count));
  assert.equal(g.index.count,side.count+(under?bottom.count:0));
  if(under)assert.deepEqual(g.index.array.subarray(side.count),original.index.array.subarray(bottom.start));
  const center=mesh.getWorldPosition(new T.Vector3());
  // Test the centre, flute arrises and intervening arcs on both sides of
  // each omitted disk. Both rays must land on the same enclosing solid.
  let tested=0;
  for(const sign of under?[1]:[-1,1]){
    const y=center.y+sign*height/2;
    const r=sign===1?radiusTop:radiusBottom;
    const targets=solids.filter(({box})=>box.min.y<=y+1e-5 && box.max.y>=y-1e-5 &&
      box.min.x<=center.x-r+1e-5 && box.max.x>=center.x+r-1e-5 &&
      box.min.z<=center.z-r+1e-5 && box.max.z>=center.z+r-1e-5);
    assert(targets.length,'no seat '+[center.x,y,center.z]);
    for(let i=-1;i<32;i++){
      const angle=i*Math.PI/16;
      const x=center.x+(i<0?0:r*Math.cos(angle)),z=center.z+(i<0?0:r*Math.sin(angle));
      const above=new T.Raycaster(new T.Vector3(x,y+6,z),down,0,6.00001);
      const below=new T.Raycaster(new T.Vector3(x,y-6,z),up,0,6.00001);
      assert(targets.some(({o})=>above.intersectObject(o,false).length && below.intersectObject(o,false).length),
        'open disk '+[center.x,y,center.z,i]);
      tested++;
    }
  }
  original.dispose();
  return {tested,saved:(top.count+(under?0:bottom.count))/3};
}
function verifyBlock(mesh){
  const g=mesh.geometry;
  // Match stone-survey's 32 cm/35 degree test across the entire exposed
  // course. All 53 repeated treads have the same orientation and level.
  const matrix=mesh.matrixWorld.clone(),edges=new Map();
  if(mesh.isInstancedMesh){
    const m=new T.Matrix4();
    mesh.getMatrixAt(0,m);
    matrix.multiply(m);
  }
  const {position:p,normal:n,uv}=g.attributes;
  assert.equal(p.count,n.count);
  assert.equal(p.count,uv.count);
  const a=new T.Vector3(),b=a.clone(),c=a.clone();
  for(let i=0;i<p.count;i++){
    close(a.fromBufferAttribute(n,i).length(),1);
    assert(Number.isFinite(uv.getX(i)+uv.getY(i)));
  }
  const v=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(matrix));
  const key=v.map(q=>q.toArray().map(k=>Math.round(k*1e4)).join());
  const limit=Math.cos(35*Math.PI/180);
  const idx=g.index.array;
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(p,idx[i]);
    b.fromBufferAttribute(p,idx[i+1]);
    c.fromBufferAttribute(p,idx[i+2]);
    const cross=b.sub(a).cross(c.sub(a));
    assert(cross.length()>1e-9,'flat or non-finite');
    const avg=a.fromBufferAttribute(n,idx[i]).add(c.fromBufferAttribute(n,idx[i+1])).add(c.fromBufferAttribute(n,idx[i+2]));
    assert(cross.dot(avg)>-1e-7,'winding');
    const face=cross.clone().normalize();
    for(let j=0;j<3;j++){
      const u=idx[i+j],w=idx[i+(j+1)%3];
      if((v[u].y+v[w].y)/2<-.06 || v[u].distanceToSquared(v[w])<.32**2)continue;
      const pair=key[u]<key[w]?key[u]+'|'+key[w]:key[w]+'|'+key[u];
      const other=edges.get(pair);
      if(other)assert(Math.abs(other.dot(face))>limit,mesh.name+' sharp '+pair);
      else edges.set(pair,face);
    }
  }
}
for(const compact of [false,true]){
  const stage=new SanctuaryStage('mirror-illusion',false,compact,compact);
  const actor=new GroundTravelController({camera:new T.PerspectiveCamera(),domElement:new EventTarget(),
    reduceMotion:false,visibleGround:()=>0});
  try{
    for(const _ of stage.assemble())void _;
    stage.group.updateMatrixWorld(true);
    const cfg=stage.travelConfig;
    const [sx,,sz]=stage.spawnPoint;
    actor.enterSanctuaryMode(cfg,sx,sz);
    const solids=[],columns=[],ashlar=[],disposed=new Set();
    let meshes=0,triangles=0,dressed=0;
    stage.group.traverse(o=>{
      if(!o.isMesh)return;
      const g=o.geometry;
      assert.notEqual(g.type,'BoxGeometry');
      const faces=(g.index?.count??g.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
      meshes++;
      triangles+=faces;
      if(g.name==='lunar-ashlar'){
        ashlar.push(o);
        dressed+=faces;
        verifyBlock(o);
        g.addEventListener('dispose',()=>disposed.add(g));
      }
      if(g.name==='lunar-shaft')columns.push(o);
      if(g.name==='lunar-ashlar'||g.type==='ConeGeometry'||g.type==='CylinderGeometry'&&!g.name)
        solids.push({o,box:new T.Box3().setFromObject(o)});
    });
    let checked=0,buried=0;
    for(const col of columns){
      const {tested,saved}=verifyShaft(col,solids);
      checked+=tested;
      buried+=saved;
    }
    assert.equal(columns.length,compact?18:24);
    const named=n=>stage.group.getObjectByName(n);
    const bed=named('mirror-court-foundations'),trim=named('mirror-coping-and-imposts');
    const treads=named('mirror-stone-treads'),piers=named('mirror-obsidian-supports');
    assert.equal(treads.count,53);
    assert.equal(piers.material,bed.material);
    assert.deepEqual([treads,bed,trim].map(m=>m.material.color.getHexString()),['8698ad','525b78','b0bfd0']);
    for(const mesh of [bed,treads,trim])assert(mesh.receiveShadow);
    const pool=stage.reflectedPool;
    assert(pool.isReflector);
    close(pool.position.y,-.065);
    const {width,height}=pool.getRenderTarget();
    assert.equal(width,compact?320:768);
    assert.equal(height,Math.round(width*9/16));
    let rays=0,error=0;
    function sole(x,z,material,y){
      const ray=new T.Raycaster(new T.Vector3(x,.15,z),down,0,.4);
      const hit=ray.intersectObject(material,false)[0];
      assert(hit,'gap under boot '+[x,z]);
      close(hit.point.y,y);
      error=Math.max(error,Math.abs(hit.point.y-cfg.heightAt(x,z)));
      rays++;
    }
    for(let z=-54;z<=50;z+=2){
      for(const x of [-2.3,0,2.3]){
        sole(x,z,treads,0);
        sole(x,z+.95,treads,0);
        if(z<50)sole(x,z+1,bed,-.038);
      }
      for(const x of [-2.23,2.23])sole(x,z,trim,.009);
    }
    for(const x of [-5.4,5.4])sole(x,-18,bed,0);
    for(const wall of stage.barriers){
      const sill=wall.mesh.children.find(m=>m.geometry?.name==='lunar-ashlar');
      sole(0,wall.z,sill,.035);
      assert.equal(wall.kind,'guard');
    }
    assert.equal(stage.barriers.length,2);
    assert.equal(stage.buildExclusions().length,compact?12:24);
    for(const p of stage.fittings)assert(!actor.isFree(p.x,p.z));
    for(let i=-110;i<=102;i++){
      const z=i/2,edge=z< -30||z>34?14.5:Math.abs(z+18)<10?13.5:8.8;
      assert(actor.isFree(0,z));
      for(const dir of [-1,1]){
        assert(cfg.isWalkable(dir*edge,z));
        assert(!cfg.isWalkable(dir*(edge+.01),z));
      }
    }
    assert.equal(cfg.gravityScale,.42);
    // Exclude arches and the guardian, whose tessellation is independent.
    // Before this change 315/261 pieces used box geometry. Each of the
    // 53 rounded desktop treads alone contributed 300 triangles.
    const extra=dressed-buried-(compact?261*12:262*12+53*300);
    assert(extra<=(compact?4300:0));
    assert.equal(ashlar.length,14);
    stage.dispose();
    assert.equal(disposed.size,new Set(ashlar.map(m=>m.geometry)).size);
    console.log({compact,meshes,triangles,dressed,extra,covered:checked,rays,footErrorMm:Math.round(1000*error),width});
  } finally {
    actor.dispose();
    if(stage.group.children.length)stage.dispose();
  }
}
