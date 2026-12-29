// CPU only. Run from web with node --single-threaded scripts/qa/shore-effects.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const world=new URL('../../src/world/',import.meta.url);
const partner=new URL('nodes/shorePartner.ts',world).href;
const effects=new URL('render/shoreEffects.ts',world).href;
const hooks=registerHooks({
  resolve(id,context,next) {
    if(id==='../nodes/shorePartner')return {url:partner,shortCircuit:true};
    return next(id,context);
  },
  load(url,context,next) {
    if(url!==partner && url!==effects)return next(url,context);
    const source=stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {source,format:'module',shortCircuit:true};
  },
});
const {ShoreEffects}=await import(effects);
const {ShorePartner,SHORE_TIMING}=await import(partner);
hooks.deregister();

const fx=new ShoreEffects();
const mesh=fx.group.getObjectByName('shore-water');
const geometry=mesh.geometry,material=mesh.material;
const {position,color}=geometry.attributes;
const faces=geometry.index;
const points=position.array,colors=color.array,indices=faces.array;
const near=(x,y,epsilon=1e-4)=>assert(Math.abs(x-y)<epsilon,x+' vs '+y);
const level=2.2;
const center=new THREE.Vector3(),v=new THREE.Vector3();
const ringCenter=offset=>{
  center.setScalar(0);
  for(let i=offset;i<offset+12;i++)center.add(v.fromBufferAttribute(position,i));
  return center.multiplyScalar(1/12);
};
assert.equal(fx.group.children.length,1);
assert(material.transparent && material.vertexColors && material.forceSinglePass);
assert(material.depthTest && !material.depthWrite && mesh.layers.isEnabled(1) && mesh.layers.isEnabled(0));
assert.equal(color.itemSize,4);
assert.equal(geometry.drawRange.count,0);
near(SHORE_TIMING.sprayEnd-SHORE_TIMING.sprayStart,2);

function audit() {
  const n=geometry.drawRange.count;
  assert.equal(Boolean(n),mesh.visible);
  assert.equal(n%3,0);
  assert(n<=faces.count);
  assert.equal(geometry.index.array,indices);
  assert.equal(geometry.attributes.position.array,points);
  assert.equal(geometry.attributes.color.array,colors);
  if(!n)return 0;
  const active=position.updateRanges[0].count/3;
  assert(active<=position.count && active>0);
  assert.equal(faces.updateRanges[0].count,n);
  assert.equal(color.updateRanges[0].count,active*4);
  for(let j=0;j<n;j++)if(indices[j]>=active)assert.fail('stale triangle '+j);
  for(let j=0;j<active;j++){
    const y=points[3*j+1],a=colors[4*j+3];
    if(!Number.isFinite(points[3*j]+y+points[3*j+2]+a) || y<level-.0001 || a<0 || a>1)
      assert.fail('invalid water vertex '+j);
  }
  return n;
}

// Use the real choreography at both ends of the companion height range.
// The mouth is a child of the turning head, never a fixed camera offset.
const owner=new THREE.Group(),group=new THREE.Group(),head=new THREE.Group(),socket=new THREE.Group();
head.name='starter-head';
socket.name='socket_mouth';
owner.add(group);group.add(head);head.add(socket);
owner.position.set(114,level+.28,-202);
group.position.set(2.12,0,.56);
const shore={
  waterHeight:()=>level,
  sampleVisualGround:(_x,z)=>level+.28-Math.max(0,z+200.5)*.55,
};

function exercise(action,hz,quiet,height) {
  const animation=new ShorePartner();
  const body={height,radius:.34*height,front:.55*height,back:.84*height,hover:false};
  head.position.set(0,height*.84,.24*height);
  socket.position.set(0,0,.28*height);
  assert(animation.begin(action,{group,body},shore));
  let peak=0,charge=0,spray=0,contact=0,clear=0,error=0,diameter=0,drops=0;
  const dt=1/hz;
  for(let i=0;i<Math.ceil(6*hz) && animation.active;i++){
    animation.restore();
    const f=animation.update(dt,quiet);
    assert(f);
    fx.update(f,dt,quiet);
    const n=audit();
    peak=Math.max(peak,n);
    if(f.stage==='charge' && n)charge++;
    if(f.stage==='spray' && f.jet>.001){
      spray++;
      assert(n>4500);
      const at=socket.getWorldPosition(new THREE.Vector3());
      error=Math.max(error,ringCenter(0).distanceTo(at));
      if(f.time>=SHORE_TIMING.sprayStart+.30){
        error=Math.max(error,ringCenter(36*12).distanceTo(f.target));
        const middle=ringCenter(18*12);
        const linearY=(f.mouth.y+f.target.y)*.5;
        assert(middle.y>linearY+.08,'missing ballistic arc');
        diameter=Math.max(diameter,2*v.fromBufferAttribute(position,18*12).distanceTo(middle));
        contact++;
      }
    }
    if(action==='plunge'){
      if(f.time<SHORE_TIMING.landing)assert.equal(n,0);
      else if(f.time<SHORE_TIMING.landing+.43 && n)drops++;
    }
    if(f.stage==='join' && !n)clear++;
    // Simulate the renderer consuming the ranges after one upload.
    position.clearUpdateRanges();color.clearUpdateRanges();faces.clearUpdateRanges();
  }
  assert(!animation.active && clear>0);
  assert(!mesh.visible && !geometry.drawRange.count);
  if(action==='spray'){
    assert(charge>.5*hz && contact>1.55*hz);
    near(spray/hz,2,.09);
    assert(error<.00005 && diameter>.25,JSON.stringify({error,diameter}));
  }else assert(drops>.35*hz);
  return {action,hz,quiet,height,peak,error,diameter};
}

const rows=[];
for(const [hz,height] of [[24,.32],[60,2.32]])for(const action of ['spray','plunge']){
  const full=exercise(action,hz,false,height),quiet=exercise(action,hz,true,height);
  assert(full.peak>quiet.peak && quiet.peak>0);
  rows.push({action,hz,peak:full.peak,reduced:quiet.peak,diameter:+full.diameter.toFixed(3),
    maxErrorMicrons:Math.ceil(1e6*Math.max(full.error,quiet.error))});
}

// Recover one drop's centre from its equatorial vertices. Gravity must be
// the same across the apex, regardless of the display interval.
const hit={action:'plunge',target:new THREE.Vector3(1,level,4),waterY:level,
  done:false,splash:1,jet:0,time:0};
function height(t){
  hit.time=SHORE_TIMING.landing+t;
  fx.update(hit,1/60,false);
  const n=audit();
  for(let k=0;k<n;k+=3){
    const j=indices[k];
    if(indices[k+1]===j+2 && indices[k+2]===j+3 && indices[k+3]===j+1)
      return (position.getY(j+2)+position.getY(j+4))*.5;
  }
  assert.fail('missing splash drops');
}
const acceleration=(height(.32)-2*height(.4)+height(.48))/.08**2;
near(acceleration,-9.81,.001);
fx.update(undefined,0,false);
assert(!mesh.visible && !geometry.drawRange.count);
height(.24);fx.clear();fx.clear();
assert(!mesh.visible && !geometry.drawRange.count);
const scene=new THREE.Scene();
scene.add(fx.group);
let disposed=0;
for(const resource of [geometry,material])resource.addEventListener('dispose',()=>disposed++);
fx.dispose();fx.dispose();fx.update(hit,1/30,false);
assert.equal(scene.children.length,0);
assert.equal(disposed,2);
assert(!mesh.visible);
console.log('PASS shore effects',rows,'gravity',acceleration);
