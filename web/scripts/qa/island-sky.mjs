// CPU only, from web/:
// node --single-threaded --v8-pool-size=1 scripts/qa/island-sky.mjs
// Inherits --root, --sky and --atlas from the scalar sky interpreter.
import assert from 'node:assert/strict';
import * as T from 'three';
import {sky,shader,display,decode,material,applyPainterlySkyLook,stats} from './cloud-lighting.mjs';

const {painterlyAir,EVENING}=await import('@/world/render/painterly/air');
const {regionalLook,weatherAt}=await import('@/world/render/regionalSky');
const {lerpLook,lookDistance}=await import('@/world/render/look');
const {TERRAIN_D}=await import('@/world/render/terrainAtlas');
const air=painterlyAir(),fog=shader(EVENING);
const norm=d=>new T.Vector3(...d).normalize().toArray();
const colour=c=>display(c,.5,.5);
const delta=(x,y)=>Math.max(...x.map((v,k)=>Math.abs(v-y[k])));
const anchor=(time,weather='clear')=>regionalLook('light','start',{weather,weight:1},time);
const relay=[276,723,-243],ground=[0,6,0],mirror=[276,-725.7,-243];
const turn=[.86,.5],metres=.86782*turn[0]+.49688*turn[1];

function apply(env){
  applyPainterlySkyLook(material,env);
  air.applyLook(env);
  const u=decode(material.uniforms);
  assert.equal(material.uniforms.uCloudDrift,air.uniforms.uCloudDrift);
  return (eye,d,travel=0,trace={})=>{
    const drift=turn.map(v=>v*travel/metres);
    const c=sky({...u,cameraPosition:eye,vDir:d,uCloudDrift:drift,uTime:travel/.9},'main',[],trace);
    assert(c.length===4&&c.every(Number.isFinite)&&c[3]>=0&&c[3]<=1);
    return c;
  };
}

// Derivatives on a tangent frame, including the actual atlas mip response.
function sample(read,eye,d,travel){
  const x=new T.Vector3(d[2],0,-d[0]).normalize();
  const y=new T.Vector3(...d).cross(x).normalize();
  const next=v=>new T.Vector3(...d).addScaledVector(v,1/1080).normalize().toArray();
  const X={},Y={};
  read(eye,next(x),travel,{save:X});
  read(eye,next(y),travel,{save:Y});
  return read(eye,d,travel,{x:X,y:Y,step:1});
}

function testExit(read){
  // South edge of the terrain plane, looking down from the relay.
  const end=[relay[0],0,TERRAIN_D/2],d=norm(end.map((v,i)=>v-relay[i]));
  const u=decode(air.uniforms);
  const edge=read(relay,d,15);
  const ridge=fog({...u,cameraPosition:relay},'sharedAir',
    [[.105,.17,.2],end,[0,0,0,0],u.uSun,u.uHaze,u.uHazeSun,u.uAirK,15]);
  const gap=delta(colour(edge),colour(ridge));
  assert.equal(edge[3],0,'clouds over the outermost ridge');
  assert(gap<24,'exposed terrain edge '+gap);
  return gap;
}

function deck(time,weather,eye){
  const read=apply(anchor(time,weather));
  const alpha=[],motion=[],steps=[],luma=[];
  const gap=testExit(read);
  const below=y=>[0,-y,Math.sqrt(1-y*y)];
  assert(delta(read(eye,below(.00001)),read(eye,below(0)))<.001,'horizontal seam');
  for(let k=1;k<=104;k++){
    const a=k*2.39996323,y=.09+.41*((k*.56984)%1),l=Math.sqrt(1-y*y);
    const d=[Math.cos(a)*l,-y,Math.sin(a)*l];
    const upper=[d[0],y,d[2]];
    assert.deepEqual(read(eye,upper,15),read(ground,upper,15),'upper hemisphere changed with altitude');
    assert.deepEqual(read(mirror,d,15),read(ground,d,15),'virtual eye saw upper cloud surfaces');
    const c=sample(read,eye,d,26),next=sample(read,eye,d,26+.86/60),later=sample(read,eye,d,40);
    alpha.push(c[3]);motion.push(Math.abs(c[3]-later[3]));steps.push(Math.abs(c[3]-next[3]));
    luma.push(colour(c).reduce((s,v,j)=>s+v*[.2126,.7152,.0722][j],0));
  }
  const a=stats(alpha),light=stats(luma),movement=stats(motion),step=stats(steps);
  assert(a.lo===0&&a.p90>.52&&a.mean>.14&&a.mean<.65,'missing gaps or dense banks');
  assert(light.p90-light.p10>8,'featureless horizon');
  assert(movement.mean>.015&&step.hi<.025,'static or discontinuous advection');
  console.log(time,weather,eye[1],{gap,coverage:a.mean,drift:movement.mean,step:step.hi});
}

// Follow the same exponential convergence and final snap as WorldPage.
// The line of sight stays fixed throughout the dusk-to-night transition.
function transition(){
  const state=anchor('dusk'),night=anchor('night');
  const d=norm([.28,-.33,1]),levels=[];
  for(let frame=0;frame<=245;frame++){
    if(frame)lerpLook(state,night,1.65/60);
    if(lookDistance(state,night)<=.008)lerpLook(state,night,1);
    const c=apply(state)(relay,d,22+.86*frame/60);
    levels.push(colour(c));
    if(state.moonlight===1)break;
  }
  const jump=Math.max(...levels.slice(1).map((p,i)=>delta(p,levels[i])));
  assert.equal(state.moonlight,1);
  assert(jump<18&&delta(levels[0],levels.at(-1))>24,'twilight pop or stuck illumination');
  console.log('dusk to night',{frames:levels.length,jump});
}

try{
  assert.equal(material.fragmentShader.match(/uniform sampler/g)?.length,1);
  for(const [time,weather,eye] of [
    ['day','clear',[72,811,-185]],['dawn','clear',[101,796,-285]],['dusk','clear',relay],
    ['night','clear',[198,782,-243]],['day','snow',[223,763,-359]],
    ['day','rain',[322,741,-330]],['day','storm',[187,796,-126]],
  ])deck(time,weather,eye);
  const sight=norm([.1,-.29,1]);
  const read=apply(anchor('dusk'));
  assert.deepEqual(read([276,320,-243],sight),read(ground,sight));
  assert(delta(read([276,320.001,-243],sight),read(ground,sight))<1e-6);
  for(const [x,z] of [[-228,-71],[469,-105],[262,188],[-53,227]]){
    const look=regionalLook('light','start',weatherAt(x,z),'day');
    const local=apply(look),eye=[x,18,z];
    for(const m of [46,92]){
      const ray=norm([-.8,.37,.32]);
      assert(delta(local(eye,ray,m-.0001),local(eye,ray,m+.0001))<.004,'parcel handoff');
      assert.deepEqual(local(eye,sight,m),local(mirror,sight,m),'low altitude regression');
    }
  }
  transition();
}finally{
  material.dispose();
}
