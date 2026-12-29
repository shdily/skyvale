// node --single-threaded scripts/qa/action-effects.mjs
// No renderer, image decoding or wall clock. Inspect the same attribute
// streams that carry the locked attacks into the two arena draw calls.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
const src=new URL('../../src/world/combat/',import.meta.url);
const base=new URL('../../src/',import.meta.url).href;
const hooks=registerHooks({resolve(id,ctx,next){
  if(id.startsWith('@/'))id=new URL(id.slice(2),base).href;
  if(id.startsWith('.') && ctx.parentURL?.startsWith(base))id=new URL(id,ctx.parentURL).href;
  if(!id.startsWith(base))return next(id,ctx);
  if(!/\.(ts|js|json)$/.test(id))id+='.ts';
  const found=next(id,ctx);
  return id.endsWith('.json')?{...found,importAttributes:{type:'json'}}:found;
}});
const {ActionEffects}=await import(src.href+'ActionEffects.ts');
const {ARENA_RADIUS}=await import(src.href+'actionTypes.ts');
const {ActionEngine}=await import(src.href+'actionEngine.ts');
hooks.deregister();
assert.equal(ARENA_RADIUS,11);

const summary={passes:0,frames:0,points:0,casts:0,events:0,freezes:0,resources:0,
  maxVertices:[0,0],maxIndices:[0,0],maxZones:0,maxError:0};
function near(x,y) {
  const diff=Math.abs(x-y);
  assert(diff<.00001,x+' differs from '+y);
  summary.maxError=Math.max(summary.maxError,diff);
}
const moves=[
  ['disk',12,2.8],['arc',5.6,5.6,2.35],['line',15,.94],['dash',8.3,1.15],
  ['bolt',14,.6],['guard',0,0],['heal',0,0],['disk',0,4.5],
  ['arc',8,8,3.35],['dash',12,1.5],['disk',12,4],
].map(([shape,range,radius,angle],i)=>({
  id:i>=8?'resonance':shape,shape,range,radius,angle,
  element:i===8?'潮':i===9?'风':i===10?'岩':['风','潮','岩'][i%3],
  windup:.8,recovery:.34,speed:24,
}));
function body(z) {
  return {x:0,z,cast:null,dodge:0,invincible:false,active:0,recovery:0,stun:0,
    team:[{shield:0,max:120,hp:110,element:z>0?'风':'岩'}]};
}
const state=()=>({player:body(4),foe:body(-4),time:0,bolts:[],result:null});
function snapshot(mesh) {
  const g=mesh.geometry,data=g.attributes.position.data,n=data.updateRanges[0]?.count??0;
  return [g.drawRange.count,data.array.slice(0,n),g.index.array.slice(0,g.drawRange.count)];
}

// Reconstruct local coordinates from the submitted quad. Compare signed
// distances with independent dot-product, rectangle and capsule hit tests.
function probe(field,cast,dx,dz) {
  const {position,footprint:f,timing:t,tint}=field.geometry.attributes;
  const {move:m,x,z,tx,tz}=cast;
  const norm=Math.hypot(tx-x,tz-z);
  const reach=m.shape==='disk'?m.radius:m.shape==='arc'?m.range:norm;
  const mode=['disk','arc','line','dash','bolt'].indexOf(m.shape);
  if(mode<0){assert.equal(t.getX(0),6);assert.equal(tint.getW(0),0);return;}
  for(let i=0;i<4;i++) {
    assert.equal(t.getX(i),mode);
    near(t.getY(i),cast.elapsed/m.windup);
    near(f.getZ(i),reach);
    near(f.getW(i),m.radius+(m.shape==='bolt' ? .4:0));
    const cx=mode===0?tx:x,cz=mode===0?tz:z;
    near(position.getX(i),cx+f.getY(i)*dx-f.getX(i)*dz);
    near(position.getZ(i),cz+f.getY(i)*dz+f.getX(i)*dx);
    assert.equal(tint.getW(i),cast.side==='foe'?1:0);
  }
  const side=f.getW(0),length=f.getZ(0);
  for(let i=0;i<320;i++) {
    const px=(i*37%313)*.072-11.03,pz=(i*83%317)*.071-11.04;
    const x0=px-x,z0=pz-z,forward=x0*dx+z0*dz,distance=Math.hypot(x0,z0);
    const along=Math.max(0,Math.min(norm,forward));
    const expect=mode===0?Math.hypot(px-tx,pz-tz)<=m.radius:
      mode===1?distance<=m.range && forward>=distance*Math.cos(m.angle/2):
      mode===4?Math.hypot(x0-along*dx,z0-along*dz)<=m.radius+.4:
      forward>=0 && forward<=norm && Math.abs(dx*z0-dz*x0)<=m.radius;
    const u=f.getX(0)+dx*(pz-position.getZ(0))-dz*(px-position.getX(0));
    const v=f.getY(0)+dx*(px-position.getX(0))+dz*(pz-position.getZ(0));
    const edge=mode===0?length-Math.hypot(u,v):
      mode===1?Math.min(length-Math.hypot(u,v),v*t.getZ(0)-Math.abs(u)*t.getW(0)):
      mode===4?side-Math.hypot(u,v-Math.max(0,Math.min(length,v))):
      Math.min(side-Math.abs(u),v,length-v);
    const inQuad=u>=f.getX(0) && u<=f.getX(1) && v>=f.getY(0) && v<=f.getY(2);
    const radius=Math.hypot(px,pz);
    assert.equal(inQuad && edge>=0 && radius<=field.material.uniforms.arena.value,expect && radius<=11);
    summary.points++;
  }
}

function run(compact,reduced) {
  const fx=new ActionEffects(compact),root=new THREE.Group();
  root.add(fx.group);
  const field=fx.group.getObjectByName('action-fields');
  const air=fx.group.getObjectByName('action-facets');
  const surfaces=[field,air];
  assert.equal(fx.group.children.length,2);
  const buffers=surfaces.map(mesh=>mesh.geometry.attributes.position.data);
  const s=state(),p=new THREE.Vector3();
  const counts=[0,0];
  for(const mesh of surfaces) {
    assert(mesh.material.forceSinglePass && mesh.material.transparent && !mesh.material.depthWrite);
    assert(mesh.layers.isEnabled(1));
    mesh.material.addEventListener('dispose',()=>counts[0]++);
    mesh.geometry.addEventListener('dispose',()=>counts[1]++);
  }
  const frame=dt=>{
    if(dt>0&&Number.isFinite(dt))s.time+=dt;
    fx.update(s,dt,reduced);
    summary.frames++;
    for(const [slot,mesh] of surfaces.entries()){
      const g=mesh.geometry,data=g.attributes.position.data,n=g.drawRange.count;
      assert.equal(buffers[slot],data);
      assert.equal(mesh.visible,n>0);
      assert.equal(n%3,0);
      assert(n<=g.index.count);
      if(!mesh.visible) continue;
      const range=data.updateRanges[0];
      assert(range.start===0 && range.count<=data.array.length);
      const vertices=range.count/data.stride;
      let last=-1;
      for(let i=0;i<n;i++)last=Math.max(last,g.index.array[i]);
      assert.equal(last+1,vertices,'index crossed active buffer');
      for(let i=0;i<range.count;i++)assert(Number.isFinite(data.array[i]));
      if(slot===0) summary.maxZones=Math.max(summary.maxZones,vertices/4);
      else {
        assert.equal(g.index.updateRanges[0].count,n);
        summary.maxVertices[+compact]=Math.max(summary.maxVertices[+compact],vertices);
        summary.maxIndices[+compact]=Math.max(summary.maxIndices[+compact],n);
      }
      for(let i=0;i<vertices;i++){
        p.fromBufferAttribute(g.attributes.position,i);
        assert(p.y>0 && p.y<2.8 && g.boundingSphere.containsPoint(p));
        if(slot)assert(g.attributes.color.getW(i)>=0 && g.attributes.color.getW(i)<=1);
      }
    }
    assert.equal(fx.group.visible,air.visible||field.visible);
  };
  const freeze=()=>{
    const before=surfaces.map(snapshot);
    frame(0);frame(NaN);
    assert.deepEqual(surfaces.map(snapshot),before);
    summary.freezes++;
  };
  frame(0);
  assert(!fx.group.visible);
  for(const move of moves)for(const side of ['player','foe']) {
    const x=.8,z=side==='foe'?-4:4,angle=side==='foe' ? .58:-2.42;
    const dx=move.range?Math.sin(angle):0,dz=move.range?Math.cos(angle):side==='foe'?1:-1;
    const len=Math.min(move.range,move.shape==='arc'?2.45:8);
    const cast={side,move,x,z,tx:x+dx*len,tz:z+dz*len,elapsed:0};
    s[side].cast=cast;
    for(const fraction of [0,.25,.68,.999]) {
      s[side].x+=.13;
      cast.elapsed=fraction*move.windup;
      frame(.016);
      assert.equal(field.geometry.drawRange.count,6);
      probe(field,cast,dx,dz);
      summary.casts++;
    }
    freeze();
    s[side].cast=null;
    s[side].stun=.4;
    frame(.02);
    assert(!field.visible);
    s[side].stun=0;
    frame(.02);
    assert(!air.visible,'stagger must cancel the attack');
    s[side].x=0;
  }
  const fire=(kind,move=moves[4])=>{
    fx.event({kind,side:'player',x:s.player.x,z:s.player.z,move});
    summary.events++;
  };
  const colours=[];
  for(const m of moves.slice(-3)) {
    s.player.cast={x:0,z:4,tx:0,tz:-4,move:m,side:'player',elapsed:m.windup-.01};
    frame(.03);
    assert(field.visible && air.visible);
    s.player.cast=null;
    s.player.recovery=.3;
    frame(.02);
    assert(!field.visible && air.visible);
    const colour=air.geometry.attributes.color;
    colours.push([colour.getX(1),colour.getY(1),colour.getZ(1)].join(','));
    freeze();
    s.player.recovery=0;frame(1);
    assert(!fx.group.visible);
  }
  assert.equal(new Set(colours).size,3,'resonance palettes collapsed');
  s.player.cast={x:0,z:4,tx:0,tz:-4,move:moves[9],side:'player',elapsed:.79};
  frame(.01);
  s.player.cast=null;s.player.recovery=.32;s.result='won';
  frame(.02);
  assert(!field.visible && air.visible,'last blow lost its release');
  frame(.8);
  assert(!fx.group.visible);
  s.result=null;s.player.recovery=0;
  s.foe.cast={x:0,z:-4,tx:0,tz:-4,move:moves[2],side:'foe',elapsed:.1};
  frame(.02);
  assert.equal(field.geometry.attributes.timing.getX(0),0);
  near(field.geometry.attributes.footprint.getZ(0),moves[2].radius);
  s.foe.cast=null;
  const projectile={x:1,z:3,vx:3,vz:-4,remaining:1.34,side:'foe',move:moves[4]};
  s.bolts=[projectile];
  frame(.05);
  projectile.x+=.3;projectile.z-=.4;projectile.remaining-=.1;
  frame(.1);
  const attrs=field.geometry.attributes;
  assert.equal(attrs.timing.getX(0),5);
  near(attrs.footprint.getZ(0),6.2);
  near(attrs.footprint.getW(0),1);
  const head=air.geometry.attributes.position;
  near(.5*(head.getX(0)+head.getX(1)),projectile.x);
  near(.5*(head.getZ(0)+head.getZ(1)),projectile.z);
  freeze();
  projectile.remaining=0;frame(.01);
  assert(!fx.group.visible);
  s.bolts=[];

  for(const kind of ['cast','hit','crit','block','break','heal','item','swap','down','miss']) {
    fire(kind);frame(.07);
    assert(air.visible && !field.visible,kind);
    freeze();frame(1);assert(!fx.group.visible);
  }
  s.player.team[0].shield=20;
  frame(.2);assert(air.visible);
  s.player.team[0].shield=0;
  frame(.1);assert(!air.visible);
  fire('dodge');
  s.player.dodge=.18;s.player.x=1.32;
  frame(.08);
  fire('perfect');s.player.x=2.34;
  frame(.07);
  const ghost=snapshot(air);
  assert(ghost[0]>0);
  freeze();
  s.player.dodge=0;frame(.9);
  assert(!fx.group.visible);

  // Fill both event and bolt pools. The live projectile and both cast
  // footprints must remain complete even if decorative marks saturate.
  for(let j=0;j<48;j++) fire(j%2?'crit':'perfect');
  for(const side of ['foe','player']){
    const body=s[side];
    body.cast={side,move:moves[8],x:0,z:body.z,tx:0,tz:-body.z,elapsed:.4};
    body.team[0].shield=12;
    body.invincible=true;
  }
  s.bolts=Array.from({length:16},(_,i)=>({...projectile,x:i*.3-2,remaining:1}));
  frame(.016);
  assert.equal(field.geometry.drawRange.count,18*6);
  freeze();
  s.result='won';frame(1);
  assert(!fx.group.visible);
  fx.dispose();fx.dispose();fire('hit');fx.update(s,.03,reduced);
  assert.deepEqual(counts,[2,2]);
  assert(!fx.group.parent && !fx.group.children.length && !fx.group.visible);
  summary.resources+=counts[0]+counts[1];
  summary.passes++;
}
for(const compact of [false,true])for(const reduced of [false,true])run(compact,reduced);
// Use the 120 Hz simulation as the authority for on-screen cast duration,
// projectiles and stagger, including fractional steps between visual frames.
summary.actualFrames=summary.actualBolts=summary.actualCasts=0;
for(const [i,element] of ['风','潮','岩'].entries()) {
  const compact=i===1,fx=new ActionEffects(compact);
  const fighter={id:'foundation',name:'A',element,max:1200,hp:1200,speed:6,power:12};
  const engine=new ActionEngine({seed:37,mode:'field',title:'test',team:[fighter],
    foes:[{...fighter,id:'boss-entropy-overlord',boss:true}]},e=>fx.event(e));
  const s=engine.state;
  s.player.team[0].energy=100;
  assert(engine.command({kind:'skill',index:3}));
  const dt=compact?1/24:1/60;
  const field=fx.group.getObjectByName('action-fields');
  let releases=0;
  for(let frame=0;frame<240&&!s.result;frame++) {
    if(frame>1)engine.command({kind:'skill',index:0});
    engine.advance(dt);
    fx.update(s,dt,i===2);
    const casts=Number(!!s.player.cast)+Number(!!s.foe.cast);
    assert.equal(field.geometry.drawRange.count,6*(casts+s.bolts.length));
    if(s.player.cast) near(field.geometry.attributes.timing.getY(0),
      s.player.cast.elapsed/s.player.cast.move.windup);
    if(fx.marks.some(m=>m.kind==='release'&&m.move.id==='resonance'&&m.age<m.life)) releases++;
    summary.actualFrames++;
    summary.actualBolts+=s.bolts.length;
    summary.actualCasts+=casts;
  }
  assert(releases>0,'no visible finisher for '+element);
  fx.dispose();
}
assert(summary.actualBolts>0 && summary.actualCasts>0);
console.log(JSON.stringify({pass:true,...summary}));
