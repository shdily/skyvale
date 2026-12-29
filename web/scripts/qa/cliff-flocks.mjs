// CPU geometry and gameplay-camera probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/cliff-flocks.mjs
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
const {sampleContinentHeight,continentAxes}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');


function terrain(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

const {CLIFF_ANCHORS,CLIFF_ROUTES}=await load('cliffRoutes');
const {CliffFlocks}=await load('CliffFlocks');
const vec=()=>new THREE.Vector3();
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,[x,y].join(' vs '));
const kind=route=>route.region==='polar'?'polar':'coast';
function model(mesh) {
  const {position:p,normal:n,kiteTone:k}=mesh.geometry.attributes,idx=mesh.geometry.index.array;
  const a=vec(),b=vec(),c=vec(),d=vec(),v=vec();
  const edges=new Map();
  const link=(u,v)=>{
    const key=Math.min(u,v)*p.count+Math.max(u,v);
    edges.set(key,(edges.get(key)??0)+(u<v?1:-1));
  };
  for(let i=0;i<idx.length;i+=3) {
    const j=idx[i],l=idx[i+1],o=idx[i+2];
    link(j,l);link(l,o);link(o,j);
    assert.equal(k.getW(j),k.getW(l));assert.equal(k.getW(j),k.getW(o));
    a.fromBufferAttribute(p,j);b.fromBufferAttribute(p,l);c.fromBufferAttribute(p,o);
    b.sub(a).cross(c.sub(a));
    assert.ok(b.lengthSq()>1e-18 && b.dot(d.fromBufferAttribute(n,j)
      .add(v.fromBufferAttribute(n,l)).add(v.fromBufferAttribute(n,o)))>0,'degenerate or inverted face');
  }
  for(const count of edges.values())assert.equal(count,0,'open feather edge');
  const build=(m,key)=>{
    const s={...THREE.ShaderLib[key],uniforms:{}};
    m.onBeforeCompile(s,null);
    assert.ok(s.vertexShader.includes('transformed=birdVertex(position,birdAxis);'));
    return s.vertexShader.match(/vec3 birdVertex\([\s\S]+?\n  \}/)[0];
  };
  assert.equal(build(mesh.material,'lambert'),build(mesh.customDepthMaterial,'depth'));
  return idx.length/3;
}
function feedback(world,mesh,anchor,reduced) {
  const point=new THREE.Vector3(anchor.x,anchor.y,anchor.z),out=point.clone();
  out.z-=Math.cos(anchor.yaw)*55;
  const tick=(frames,flying,where=point)=>{
    const events=[];
    for(let i=0;i<frames;i++) {
      const event=world.update(1/60,where,flying,reduced);
      if(event)events.push([i,event]);
    }
    return events;
  };
  tick(330,false,out);
  assert.deepEqual(tick(210,false),[]);
  assert.deepEqual(tick(89,true),[]);
  assert.deepEqual(tick(1,true),[[0,kind(anchor)]]);
  const attrs=mesh.geometry.attributes;
  const frozen=attrs.birdAt.array.slice();
  assert.equal(world.update(0,point,true,reduced),undefined);
  assert.deepEqual(attrs.birdAt.array,frozen);
  assert.deepEqual(tick(155,true),[]);
  assert.ok(attrs.birdDrop.array.some((v,i)=>i%4===3&&v>0),'no parting pinion');
  assert.deepEqual(tick(460,true),[]);
  assert.ok(!attrs.birdDrop.array.some((v,i)=>i%4===3&&v>0),'pinion persisted');
  assert.deepEqual(tick(65,true,out),[]);
  assert.deepEqual(tick(100,true),[[89,kind(anchor)]]);
}

function passage(world,mesh,ground,route,speed,reduced) {
  const g=mesh.geometry,attrs=g.attributes;
  const a=vec(),b=vec(),right=vec(),up=vec(),nose=vec(),point=vec(),tip=vec(),prev=[],events=[];
  const first=route.anchors[0],last=route.anchors.at(-1),sign=Math.sign(last.x-first.x);
  const dt=1/30;
  point.set(first.x-sign*64,first.y,first.z);
  for(let i=0;i<150;i++)world.update(dt,point,false,reduced);
  let peak=0,clearance=Infinity,separation=Infinity,proximity=Infinity,dropCount=0,beat=0,lead=0;
  for(let t=-64;t<sign*(last.x-first.x)+72;t+=speed*dt){
    point.x=first.x+sign*t;
    const event=world.update(dt,point,true,reduced);
    if(event)events.push(event);
    assert.ok(mesh.visible);
    for(let i=0;i<g.instanceCount;i++){
      a.fromBufferAttribute(attrs.birdAt,i);
      if(prev[i])peak=Math.max(peak,a.distanceTo(prev[i])/dt);
      if(!prev[i])prev[i]=a.clone();else prev[i].copy(a);
      for(let j=0;j<i;j++)separation=Math.min(separation,a.distanceTo(b.fromBufferAttribute(attrs.birdAt,j)));
      proximity=Math.min(proximity,a.distanceTo(point));
      right.fromBufferAttribute(attrs.birdRight,i);
      up.fromBufferAttribute(attrs.birdUp,i);
      nose.fromBufferAttribute(attrs.birdNose,i);
      close(b.crossVectors(right,up).dot(nose),1);
      const w=attrs.birdBeat,s=Math.abs(attrs.birdAt.getW(i));
      beat=Math.max(beat,Math.abs(w.getY(i)));
      if(a.distanceTo(point)<13 && nose.x*sign>.65)lead++;
      // Recreate both hinge rotations on the longest primary of each wing.
      const dx=.52*w.getZ(i)+.041*w.getW(i)+.418;
      const dy=.52*w.getW(i)-.041*w.getZ(i)+.024;
      const side=.062+w.getX(i)*dx-w.getY(i)*dy,lift=.028+w.getY(i)*dx+w.getX(i)*dy;
      for(const u of [-1,1]){
        tip.copy(a).addScaledVector(right,u*side*s).addScaledVector(up,lift*s).addScaledVector(nose,.029*s);
        assert.ok(g.boundingBox.containsPoint(tip)&&g.boundingSphere.containsPoint(tip));
        clearance=Math.min(clearance,tip.y-ground(tip.x,tip.z));
      }
      if(attrs.birdDrop.getW(i)>0) {
        const q=tip.fromBufferAttribute(attrs.birdDrop,i);dropCount++;
        assert.ok(g.boundingBox.containsPoint(q));
        clearance=Math.min(clearance,q.y-ground(q.x,q.z));
      }
    }
  }
  assert.deepEqual(events,route.anchors.map(kind));
  assert.ok(peak<30 && proximity>2.45 && separation>2.1 && clearance>1);
  assert.ok(dropCount>0 && lead>48);
  assert.ok(reduced?beat<.26:beat>.48);
  return {region:route.region,speed,events:events.length,peak,clearance,separation,proximity,lead,beat};
}
assert.equal(CLIFF_ANCHORS.length,6);
for(const compact of [false,true]) {
  const h=terrain(compact),world=new CliffFlocks(h,compact);
  assert.equal(world.group.children.length,1);
  const [mesh]=world.group.children,triangles=model(mesh),passes=[];
  for(const anchor of CLIFF_ANCHORS)feedback(world,mesh,anchor,compact);
  for(const route of CLIFF_ROUTES)for(const speed of [19.8,24.8])
    passes.push(passage(world,mesh,h,route,speed,compact));
  const instances=mesh.geometry.instanceCount;
  assert.ok(instances*triangles<=(compact?12000:21000));
  world.update(1/60,new THREE.Vector3(300,800,0),false,false);
  assert.ok(!mesh.visible && !mesh.geometry.instanceCount);
  let freed=0;
  for(const r of [mesh.geometry,mesh.material,mesh.customDepthMaterial])r.addEventListener('dispose',()=>freed++);
  world.dispose();world.dispose();
  assert.ok(freed===3 && !world.group.children.length);
  console.log(JSON.stringify({compact,triangles,instances,passes},(_,n)=>typeof n==='number'?+n.toFixed(3):n));
}
