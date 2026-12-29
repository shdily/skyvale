// CPU-only assembly, geometry, clearance and lifecycle probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/sky-capital-craft.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});

globalThis.window=new EventTarget();
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {SkyCapital}=await load('SkyCapital');
const {SKY_ISLANDS:islands,SKY_BRIDGES:bridges,SKY_RINGS:rings,SKY_PLOTS:plots,
  SKY_LAUNCH,SKY_ARRIVAL,skyAscend,skyBridgeHeight,skyDeck}=await load('../graph/skyCapital');
const V=()=>new THREE.Vector3();
const rounded=n=>+n.toFixed(5);
const count=m=>(m.geometry.index??m.geometry.attributes.position).count/3*(m.isInstancedMesh?m.count:1);
const opaque=m=>m.isMesh&&!m.material.transparent;

function geometry(mesh){
  const {position:p,normal:n}=mesh.geometry.attributes;
  const idx=mesh.geometry.index.array;
  const a=V(),b=V(),c=V(),N=V();
  for(let i=0;i<p.count;i++){
    a.fromBufferAttribute(p,i);
    N.fromBufferAttribute(n,i);
    assert.ok(Number.isFinite(a.lengthSq())&&Math.abs(N.lengthSq()-1)<.0001,mesh.name);
  }
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(p,idx[i]);
    b.fromBufferAttribute(p,idx[i+1]).sub(a);
    c.fromBufferAttribute(p,idx[i+2]).sub(a);
    N.fromBufferAttribute(n,idx[i]);
    assert.ok(b.cross(c).dot(N)>1e-8,mesh.name+' degenerate or reversed face');
  }
}

// Vertical rays against the actual upward-facing triangles. Bin their
// footprints in two-metre squares to avoid traversing a span at every step.
function depth(mesh){
  const bins=new Map(),cell=(x,z)=>Math.floor(x*.5)+Math.floor(z*.5)*1024;
  const p=mesh.geometry.attributes.position.array,idx=mesh.geometry.index.array;
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const x=p[a],z=p[a+2],bx=p[b]-x,bz=p[b+2]-z,cx=p[c]-x,cz=p[c+2]-z;
    if(bx*cz-bz*cx>=-1e-8)continue;
    const first=Math.floor(Math.min(x,p[b],p[c])*.5),last=Math.floor(Math.max(x,p[b],p[c])*.5);
    const low=Math.floor(Math.min(z,p[b+2],p[c+2])*.5),high=Math.floor(Math.max(z,p[b+2],p[c+2])*.5);
    for(let v=low;v<=high;v++)for(let u=first;u<=last;u++){
      const key=u+v*1024;
      let parts=bins.get(key);
      if(!parts){parts=[];bins.set(key,parts);}
      parts.push(i);
    }
  }
  return (x,z)=>{
    let h=-Infinity;
    const parts=bins.get(cell(x,z));
    if(!parts)return h;
    for(const i of parts){
      const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
      const ax=p[a],az=p[a+2],ux=x-ax,uz=z-az;
      const bx=p[b]-ax,bz=p[b+2]-az,cx=p[c]-ax,cz=p[c+2]-az,D=1/(bx*cz-bz*cx);
      const v=(ux*cz-uz*cx)*D,w=(bx*uz-bz*ux)*D;
      if(v<-.00003||w<-.00003||v+w>1.00003)continue;
      h=Math.max(h,p[a+1]*(1-v-w)+p[b+1]*v+p[c+1]*w);
    }
    return h;
  };
}

function decks(find){
  assert.equal(islands.length,7);
  assert.equal(bridges.length,8);
  const land=new Map();
  let maxPad=0,maxWalk=0,probes=0;
  for(const p of islands){
    const f=depth(find('sky-island-'+p.id));
    land.set(p.id,f);
    for(let i=0;i<30;i++)for(let k=0;k<48;k++){
      const d=p.r*i/29,t=k*Math.PI/24;
      const delta=Math.abs(f(p.x+d*Math.cos(t),p.z+d*Math.sin(t))-p.y);
      assert.ok(delta<.093,p.id+' landing surface');
      maxPad=Math.max(maxPad,delta);
      probes++;
    }
    for(const q of plots.filter(q=>q.island===p.id)){
      const dx=q.x-p.x,dz=q.z-p.z,scale=1-(q.radius+.2)/Math.hypot(dx,dz);
      assert.ok(Math.abs(f(p.x+scale*dx,p.z+scale*dz)-p.y)<.03,'threshold '+q.id);
    }
  }
  for(const s of bridges){
    const mesh=find('sky-bridge-'+s.from+'-'+s.to);
    const f=depth(mesh),a=land.get(s.from),b=land.get(s.to);
    for(let i=0;i<=224;i++){
      const d=s.start-1.2+(s.end-s.start+2.4)*i/224;
      for(const u of [0,-.8*s.half,.8*s.half,.018-s.half,s.half-.018]){
        const x=s.a.x+d*s.ux+u*s.uz,z=s.a.z+d*s.uz-u*s.ux;
        const y=skyBridgeHeight(s,d);
        assert.ok(Math.abs(skyDeck(x,z)-y)<.0001,mesh.name+' contact');
        const gap=Math.abs(Math.max(f(x,z),a(x,z),b(x,z))-y);
        assert.ok(gap<.03,mesh.name+' open joint or step '+[d,u,gap]);
        maxWalk=Math.max(maxWalk,gap);
        probes++;
      }
    }
    const pos=mesh.geometry.attributes.position;
    let rails=0;
    for(let j=0;j<pos.count;j++){
      const x=pos.getX(j)-s.a.x,z=pos.getZ(j)-s.a.z;
      const d=x*s.ux+z*s.uz,u=x*s.uz-z*s.ux;
      if(d<s.start||d>s.end)continue;
      const rise=pos.getY(j)-skyBridgeHeight(s,d);
      if(rise>=1)rails++;
      if(Math.abs(u)<s.half)assert.ok(rise<.03,mesh.name+' rail inside walkway');
    }
    assert.ok(rails>100,'missing parapets');
  }
  return {probes,maxPad:rounded(maxPad),maxWalk:rounded(maxWalk)};
}

function windLane(find,parts){
  assert.equal(rings.length,15);
  const air=parts.filter(opaque).filter(m=>m.name!=='sky-launch-inlay');
  const ray=new THREE.Raycaster();
  let passed=0;
  for(const [i,ring] of rings.entries()){
    const mesh=find('sky-lift-'+Math.floor(i/5));
    const axis=V().set(ring.dx,ring.dy,ring.dz);
    const turn=new THREE.Quaternion().setFromUnitVectors(V().set(0,0,1),axis);
    const origin=V().copy(ring).addScaledVector(axis,-1);
    assert.ok(V().copy(skyAscend(ring.t)).distanceTo(ring)<1e-5);
    ray.near=0;ray.far=2;
    for(let k=0;k<16;k++){
      const angle=(k+.5)*Math.PI/8;
      const radial=V().set(Math.cos(angle),Math.sin(angle),0).applyQuaternion(turn);
      for(const r of [ring.r-.018,ring.r+.21]){
        ray.set(origin.clone().addScaledVector(radial,r),axis);
        const hit=ray.intersectObject(mesh,false)[0];
        assert.equal(!!hit,r>ring.r,'clear aperture and solid ring '+i);
      }
      passed++;
    }
  }
  // Preserve the channel between the two inlaid landing pads.
  const asPoint=t=>V().copy(skyAscend(t));
  assert.ok(asPoint(0).distanceTo(SKY_LAUNCH)<1e-5&&asPoint(1).distanceTo(SKY_ARRIVAL)<1e-5);
  for(let i=1;i<149;i++){
    const a=asPoint(i/150),dir=asPoint((i+1)/150).sub(a);
    ray.far=dir.length();
    ray.set(a,dir.normalize());
    const hit=ray.intersectObjects(air,false)[0];
    assert.ok(!hit,'blocked ascent at '+i+' by '+hit?.object.name);
  }
  return passed;
}

function shader(city,find){
  const m=find('sky-current-0').material;
  assert.ok(m.transparent&&!m.depthWrite&&m.forceSinglePass);
  const source={...THREE.ShaderLib.lambert,uniforms:{}};
  m.onBeforeCompile(source,null);
  assert.ok(source.fragmentShader.includes('uCapitalJourney')&&source.vertexShader.includes('vCapitalPath=uv'));
  const v=source.uniforms.uCapitalJourney.value;
  const start=v.w;
  city.update(.25,V().copy(SKY_LAUNCH),false);
  assert.equal(v.w,start+.25);
  city.update(.25,V().copy(SKY_ARRIVAL),true);
  assert.equal(v.w,start+.25);
  assert.equal(v.y,SKY_ARRIVAL.y);
}

function cancellation(){
  const added=THREE.Group.prototype.add,live=new Set();
  const observe=resource=>{
    if(live.has(resource))return;
    live.add(resource);
    resource.addEventListener('dispose',()=>live.delete(resource));
  };
  THREE.Group.prototype.add=function(...parts){
    if(this.name==='sky-capital')for(const m of parts)if(m.isMesh){
      observe(m.geometry);
      observe(m.material);
    }
    return added.apply(this,parts);
  };
  const stream=SkyCapital.assemble(true);
  try{
    for(let i=0;i<11;i++)assert.equal(stream.next().done,false);
    assert.ok(live.size>=5);
  }finally{
    delete THREE.Group.prototype.add;
    stream.return();
  }
  assert.equal(live.size,0,'unfinished island resources');
}

cancellation();
for(const compact of [false,true]){
  const stream=SkyCapital.assemble(compact);
  let r,steps=0,peak=0;
  do{
    const start=performance.now();
    r=stream.next();
    peak=Math.max(peak,performance.now()-start);
    steps++;
  }while(!r.done);
  const city=r.value;
  const parent=new THREE.Group();
  parent.add(city.group);
  parent.updateMatrixWorld(true);
  const parts=city.group.children.filter(m=>m.isMesh),all=[];
  city.group.traverse(m=>{if(m.isMesh)all.push(m);});
  const districts=city.group.children.filter(m=>m.isGroup);
  assert.equal(districts.length,2);
  for(const group of districts)assert.ok(group.children.length>=6,'missing district '+group.name);
  const find=name=>{
    const mesh=city.group.getObjectByName(name);
    assert.ok(mesh?.isMesh,name);
    return mesh;
  };
  for(const mesh of parts){
    geometry(mesh);
    if(opaque(mesh))assert.ok(mesh.castShadow&&mesh.receiveShadow);
  }
  const checks=decks(find),rings=windLane(find,all);
  shader(city,find);
  const base=parts.reduce((n,m)=>n+count(m),0),combined=all.reduce((n,m)=>n+count(m),0);
  assert.ok(base<(compact?200000:222000)&&parts.length<=25);
  const resources=new Set(parts.flatMap(m=>[m.material,m.geometry]));
  let freed=0;
  for(const asset of resources)asset.addEventListener('dispose',()=>freed++);
  city.dispose();city.dispose();
  assert.equal(parent.children.length,0);
  assert.equal(city.group.children.length,0);
  assert.equal(freed,resources.size);
  console.log(JSON.stringify({compact,steps,peakMs:rounded(peak),base,combined,meshes:all.length,
    apertures:rings,...checks}));
}
