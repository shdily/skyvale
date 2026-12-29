// From web/ run node --single-threaded --experimental-transform-types scripts/qa/street-margins.mjs
// Exercise the actual street geometry and WebGL multi-draw range callbacks on CPU.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));


const {StreetMargins}=await load('StreetMargins');
const {marketFloor,MARKET,LINDENS,SHOPS}=await load('marketLayout');
const {highCastleFloor,CASTLE}=await load('highCastleLayout');
const {STREET_SEALS:roses,TOWN_HOUSES}=await load('townPlan');
const {HOUSES}=await load('royalParcels');
const eyes=[
  [[-329,40.7,124],[-329,40,110]],
  [[-329,42.12,129.3],[-329,40.70,124]],
  [[-263,42,125],[-320,44,121]],
  [[747,65,-53],[747,76,-134]],
  [[747,63.58,-12],[747,63,-39]],
];
const scene=new THREE.Scene();
const a=new THREE.Vector3(),b=new THREE.Vector3(),d=new THREE.Vector3();
const v=new THREE.Vector3(),n=new THREE.Vector3();
const down=new THREE.Vector3(0,-1,0),ray=new THREE.Raycaster();
function height(mesh,x,z){
  const y=mesh.userData.district==='castle'?highCastleFloor(x,z):marketFloor(x,z);
  ray.set(v.set(x,y+1,z),down);ray.far=2;
  return (ray.intersectObject(mesh,false)[0]?.point.y??-Infinity)-y;
}

function survey(mesh,royal) {
  const g=mesh.geometry,{position,normal,pigment}=g.attributes;
  assert.equal(mesh.receiveShadow,true);
  assert.equal(mesh.material.customProgramCacheKey(),'market-pigments');
  assert.equal(position.count,pigment.count);
  const origin=royal?CASTLE:MARKET;
  const homes=royal?HOUSES:[...SHOPS,...TOWN_HOUSES];
  const floor=royal?highCastleFloor:marketFloor;
  const index=g.index.array;
  let max=0;
  for(let i=0;i<position.count;i++){
    const {x,y,z}=a.fromBufferAttribute(position,i);
    const h=y-floor(x,z);
    if(!(h>.006&&h<=.06401))assert.fail('tread tolerance '+[x,y,z,h]);
    max=Math.max(max,h);
    assert.equal(pigment.array[i*4+3],0,'static stone and metal only');
    assert.ok(g.boundingBox.containsPoint(a)&&g.boundingSphere.containsPoint(a));
    if(!royal){
      const u=x-origin.x,t=z-origin.z;
      assert.ok(Math.abs(t)>4.92,'market through lane');
      for(const [l,r,q] of roses)assert.ok(Math.hypot(u-l,t-r)>q,'covered medallion');
    }
  }
  for(let i=0;i<index.length;i+=3){
    a.fromBufferAttribute(position,index[i]);
    b.fromBufferAttribute(position,index[i+1]);
    d.fromBufferAttribute(position,index[i+2]);
    n.fromBufferAttribute(normal,index[i]);
    const x=(a.x+b.x+d.x)/3-origin.x,z=(a.z+b.z+d.z)/3-origin.z;
    for(const home of homes)if(Math.abs(x-home.x)<home.w*.5&&Math.abs(z-home.z)<home.d*.5)
      assert.fail('hidden pavement under a building '+[x,z]);
    const area=v.copy(b).sub(a).cross(d.sub(a));
    assert.ok(area.lengthSq()>1e-14&&area.dot(n)>0,'degenerate or inverted stone');
  }
  if(!royal){
    assert.ok(height(mesh,-329,124-5.354)>.048,'near kerb');
    assert.ok(height(mesh,-329,124-5.861)>.016,'inset keys');
    assert.ok(height(mesh,-327.70,124-5.089)>.042,'grating');
    for(const {x,z,d:depth} of SHOPS){
      const s=Math.sign(z);
      assert.ok(height(mesh,origin.x+x,origin.z+z-s*(depth*.5+.786))>.014,'doorway');
      assert.ok(height(mesh,origin.x+x,origin.z+z+s*(depth*.5+1.232))>.011,'back alley');
    }
    for(const [x,z] of LINDENS){
      let hits=0;
      for(let j=0;j<12;j++)if(height(mesh,origin.x+x+1.142*Math.sin(j*Math.PI/6),
        origin.z+z+1.142*Math.cos(j*Math.PI/6))>0)hits++;
      assert.equal(hits,12,'broken tree surround');
    }
  }else{
    assert.ok(height(mesh,CASTLE.x+6.078,CASTLE.z+34.51)>.013,'inner promenade');
    assert.ok(height(mesh,CASTLE.x+64+5.315,CASTLE.z-28.184)>.013,'eastern avenue');
    assert.ok(height(mesh,CASTLE.x-64-5.316,CASTLE.z-28.185)>.013,'western avenue');
  }
  return {triangles:index.length/3,vertices:position.count,max};
}

function view(mesh,camera,multi){
  const g=mesh.geometry;
  const bytes=g.index.array.BYTES_PER_ELEMENT;
  const hits=new Uint8Array(g.index.count/3);
  const mark=(start,count)=>hits.fill(1,start/3,(start+count)/3);
  const renderer={
    extensions:{has:()=>multi,get:()=>({multiDrawElementsWEBGL(_mode,counts,k,_type,offsets,l,runs){
      for(let i=0;i<runs;i++)mark(offsets[l+i]/bytes,counts[k+i]);
    }})},
    getContext:()=>({}),info:{render:{triangles:0,calls:0}},
    renderBufferDirect(){
      mark(g.drawRange.start,g.drawRange.count);
      this.info.render.calls++;
      this.info.render.triangles+=g.drawRange.count/3;
    },
  };
  mesh.onBeforeRender(renderer,scene,camera,g,mesh.material,null);
  renderer.renderBufferDirect();
  mesh.onAfterRender(renderer,scene,camera,g,mesh.material,null);
  assert.equal(g.drawRange.start,0);
  assert.equal(g.drawRange.count,Infinity,'restore complete geometry for next view');
  assert.equal(hits.reduce((sum,h)=>sum+h,0),renderer.info.render.triangles);
  assert.ok(renderer.info.render.calls<=(multi?2:3));
  const frustum=new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(let i=0;i<hits.length;i++)if(!hits[i]){
    for(let j=0;j<3;j++){
      v.fromBufferAttribute(g.attributes.position,g.index.array[i*3+j]);
      assert.ok(!frustum.containsPoint(v),'in-view paving was culled');
    }
  }
  return renderer.info.render;
}

for(const compact of [false,true]){
  const it=StreetMargins.assemble(compact),times=[];
  let margins;
  for(;;){
    const start=performance.now(),step=it.next();
    times.push(performance.now()-start);
    if(step.done){margins=step.value;break}
  }
  const direct=new StreetMargins(compact),meshes=margins.group.children;
  assert.equal(meshes.length,2);
  assert.equal(meshes[0].material,meshes[1].material);
  const stats=[];
  let disposed=0;
  for(const [i,m] of meshes.entries()){
    const g=direct.group.children[i].geometry;
    for(const [name,attr] of Object.entries(g.attributes))
      assert.deepEqual(attr.array,m.geometry.attributes[name].array);
    assert.deepEqual(g.index.array,m.geometry.index.array);
    stats.push(survey(m,i===1));
    m.geometry.addEventListener('dispose',()=>disposed++);
  }
  meshes[0].material.addEventListener('dispose',()=>disposed++);
  direct.dispose();
  const shots=[];
  for(const [i,[eye,target]] of eyes.entries()){
    const cam=new THREE.PerspectiveCamera(58,16/9,.1,1500);
    cam.position.fromArray(eye);cam.lookAt(...target);cam.updateMatrixWorld(true);
    const m=meshes[i<3?0:1];
    const packed=view(m,cam,true),fallback=view(m,cam,false);
    assert.ok(packed.triangles>0&&packed.triangles<=fallback.triangles);
    shots.push([packed.triangles,fallback.triangles]);
    if(i<2){
      const px=(x,y,z)=>new THREE.Vector3(x,y,z).project(cam);
      const left=px(-328.061,39.166,119.061),right=px(-327.338,39.166,118.763);
      const w=(right.x-left.x)*800,h=(right.y-left.y)*450;
      assert.ok(w>46&&h>5&&Math.abs(left.x)<1&&Math.abs(right.y)<1,'grate readability at 1600x900');
    }
  }
  margins.dispose();margins.dispose();
  assert.equal(disposed,3);
  assert.equal(meshes.length,0);
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({compact,stats,shots,steps:times.length,
    p95:times[Math.floor(times.length*.95)],max:times.at(-1)}));
}
