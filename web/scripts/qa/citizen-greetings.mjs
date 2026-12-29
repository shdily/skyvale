// Node 24+. Use the production crowd and baked wardrobe, without a renderer or a server.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import {Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id,src));

const {Settlements}=await load('render/Settlements');
const {StreetCrowd}=await load('render/streetCrowd');
const {merchants,courtiers,citizenAt,citizenFeet}=await load('render/citizens');
const {CITY_VISITS,hostsByPerson}=await load('graph/cityGuide');
const {hitsMarket}=await load('render/marketLayout');
const {hitsHighCastle}=await load('render/highCastleLayout');
const town=new Settlements(false);
const everyone=[...merchants,...courtiers];
const group=p=>p.street==='bell-market'?merchants:courtiers;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const behind=(a,b)=>Math.acos(Math.cos(a.yaw-Math.atan2(b.x-a.x,b.z-a.z)));
const away=new Vector3();
const vector=new Vector3();
function approach(p,range) {
  const solid=p.street==='bell-market'?hitsMarket:hitsHighCastle;
  for(let i=0;i<32;i++) {
    const yaw=p.yaw+Math.PI+(i%2?1:-1)*Math.ceil(i/2)*Math.PI/16;
    const x=p.x+range*Math.sin(yaw),z=p.z+range*Math.cos(yaw);
    if(!solid(x,z,.45)&&citizenAt(x,z)===p)return new Vector3(x,p.y,z);
  }
  assert.fail('No standing position for '+p.id);
}
function checkPose(model,a,time,reduced=false) {
  model.perform(a,time,reduced);
  model.updateMatrixWorld(true);
  model.skeleton.update();
  assert.ok(model.skeleton.boneMatrices.every(Number.isFinite),a.person.id);
  return model.skeleton.bones;
}

const roles=new Map(),trades=new Set(),birds=new Set(),speakers=new Set();
let worstFacing=0,highWaves=0,totalStands=0;
function greeting(p,model,range,fps) {
  const crowd=new StreetCrowd(group(p)),a=crowd.people[p.slot];
  try {
    crowd.update(away,0,false);
    const feet=approach(p,range);
    const dt=1/fps;
    crowd.update(feet,dt,false);
    assert.equal(a.action,'listen',p.id+' passive attention');
    assert.equal(crowd.people.filter(n=>n.action==='listen').length,1);
    const first=checkPose(model,a,crowd.time);
    assert.equal(first[4].scale.y,1);
    assert.equal(a.emphasis,0);
    const base=first[11].getWorldPosition(new Vector3());
    const route=a.stride;
    const watch=p.trade==='watch';
    const solid=p.street==='bell-market'?hitsMarket:hitsHighCastle;
    let lift=0,open=0,closed=0,call=0,maxTurn=0,bob=0,glance=0,hand=0;
    for(let i=1;i<=7*fps;i++) {
      crowd.update(feet,dt,false,p);
      assert.equal(a.action,'listen',p.id);
      assert.equal(a.stride,route);
      assert.equal(dist(p,a),0);
      const bones=checkPose(model,a,crowd.time);
      const [,,head,,mouth]=bones;
      const free=bones[watch?5:7],holding=bones[watch?7:5];
      const elbow=bones[watch?6:8],tool=bones[watch?8:6];
      assert.ok(bones[11].getWorldPosition(vector).distanceTo(base)<1e-5,p.id+' foot slid');
      assert.ok(Math.abs(holding.rotation.x)<=.14&&Math.abs(tool.rotation.x)<.14,p.id+' unstable tool');
      if(watch)assert.equal(Math.abs(holding.rotation.x),0,p.id+' raised a baton');
      if(i===fps)worstFacing=Math.max(worstFacing,behind(a,feet));
      if(i>fps)assert.ok(behind(a,feet)<.035,p.id+' not facing player');
      if(i>fps/2&&i<fps*2) {
        if(mouth.scale.y>1.24)open++;
        if(mouth.scale.y<1.08)closed++;
      }
      if(i>=fps*3)assert.ok(Math.abs(free.rotation.x)<.1,p.id+' repeated greeting');
      lift=Math.max(lift,-free.rotation.x);
      hand=Math.max(hand,-elbow.rotation.x);
      maxTurn=Math.max(maxTurn,Math.abs(a.turn));
      bob=Math.max(bob,head.rotation.x+bones[1].rotation.x-a.pitch);
      if(a.familiar) {
        const pet=a.familiar;
        assert.ok(!solid(pet.x,pet.z,.18)&&dist(pet,a)<2.1,p.id+' bird obstruction');
        if(i>fps*.75&&i<fps*2) {
          call=Math.max(call,Math.abs(a.birdCall));
          glance=Math.max(glance,Math.abs(head.rotation.y));
        }
        if(i>fps*3)assert.equal(Math.abs(a.birdCall),0);
      }
    }
    assert.ok(open>0&&closed>0,p.id+' missing syllable changes');
    assert.equal(model.skeleton.bones[4].scale.y,1,p.id+' still speaking after line');
    assert.ok(lift>.17&&hand>.28,p.id+' free hand');
    assert.ok(maxTurn<=.48,p.id+' head turn');
    if(a.familiar) {
      assert.ok(call>.4&&glance>.065,p.id+' missing bird response');
      birds.add(p.id);
    }
    if(a.manner==='elder')assert.ok(bob>.2&&lift<.28,p.id+' measured bow');
    if(a.manner==='child')assert.ok(hand>1.1,p.id+' lively greeting');
    if(hostsByPerson.has(p))assert.equal(a.manner,'host');
    if(a.manner==='host')assert.ok(lift>.63,p.id+' introduction');
    if(lift>.8)highWaves++;
    for(let i=0;i<fps/2;i++)crowd.update(feet,dt,false,null);
    assert.equal(a.emphasis,0);
    assert.equal(a.reply,0);
    const quiet=checkPose(model,a,crowd.time);
    assert.equal(quiet[4].scale.y,1);
    crowd.update(feet,dt,false,p);
    assert.ok(a.reply<=dt+.00001,p.id+' re-entry');
    const before=crowd.time;
    crowd.update(feet,0,false,p);
    assert.equal(crowd.time,before);
    const other=new Vector3(p.x+2.25,p.y,p.z);
    crowd.update(other,dt,true,p);
    const still=checkPose(model,a,crowd.time,true);
    assert.ok(behind(a,other)<1e-5);
    assert.equal(still[4].scale.y,1);
    assert.equal(Math.abs(still[watch?5:7].rotation.x),0);
    assert.equal(crowd.time,before);
    assert.equal(a.stride,route);
    if(!speakers.has(p.id))roles.set(a.manner,(roles.get(a.manner)??0)+1);
    speakers.add(p.id);
    trades.add(p.trade);
    totalStands++;
  } finally {crowd.dispose();}
}

// A walker arriving beside a stall may have to fly its familiar from one
// shoulder to the other. Probe the turn after the bird has left its high perch.
function birdTurns(p) {
  let views=0;
  for(let i=0;i<16;i++) {
    const c=new StreetCrowd(group(p)),a=c.people[p.slot],bird=a.familiar;
    try {
      for(let j=0;j<30;j++)c.update(away,1/60,false);
      const yaw=a.yaw+Math.PI*i/8;
      const feet=new Vector3(a.x+2.35*Math.sin(yaw),a.y,a.z+2.35*Math.cos(yaw));
      if(citizenAt(feet.x,feet.z,p)!==p)continue;
      views++;
      for(let j=0;j<160;j++) {
        c.update(feet,1/60,false,p);
        assert.ok(bird.y-a.y>=2.48||dist(a,bird)>.64,p.id+' bird crossed its owner');
      }
    } finally {c.dispose();}
  }
  assert.ok(views>=8,p.id+' bird turn coverage');
  return views;
}

function checkHosts(region) {
  const jobs=CITY_VISITS.filter(s=>s.street===region.site.id);
  for(const stop of jobs) {
    const p=stop.npc,a=region.crowd.people[p.slot],model=region.rigs[p.slot];
    const feet=new Vector3(stop.x,p.y,stop.z);
    assert.equal(citizenAt(feet.x,feet.z),p);
    const tick=dt=>region.people.update(feet,dt,false,town.speaker);
    tick(1/60);
    assert.equal(model.userData.action,'listen',stop.job+' at the chart landing');
    assert.equal(model.skeleton.bones[4].scale.y,1);
    town.setSpeaker(p);
    let mouth=1;
    for(let i=0;i<60;i++){
      tick(1/60);
      mouth=Math.max(mouth,model.skeleton.bones[4].scale.y);
    }
    assert.ok(mouth>1.45&&Math.abs(Math.sin(model.rotation.y-a.yaw))<.001);
    assert.ok(behind(a,feet)<.035);
    const elapsed=a.reply;
    tick(0);
    assert.equal(a.reply,elapsed);
    town.setSpeaker(null);
    for(let i=0;i<12;i++)tick(1/60);
    assert.equal(a.reply,0);
    assert.equal(model.skeleton.bones[4].scale.y,1);
  }
  region.people.detach();
  return jobs.length;
}

// The clockmaker and the travelling merchant both cross the listener's
// sightline. Keep the original speaker until they actually leave reach.
function crossing(x,z,slot,fps) {
  const crowd=new StreetCrowd(merchants),p=merchants[slot],feet=new Vector3(x,p.y,z);
  try {
    crowd.update(feet,1/fps,false);
    assert.equal(citizenAt(x,z),p);
    let overtakes=0;
    for(let i=0;i<7*fps;i++) {
      crowd.update(feet,1/fps,false,p);
      if(citizenAt(x,z)!==p)overtakes++;
      assert.equal(citizenAt(x,z,p),p,p.id+' lost conversation');
      assert.ok(dist(citizenFeet(p),feet)<3.65);
    }
    assert.ok(overtakes>fps);
    assert.notEqual(citizenAt(p.x+3.66,p.z,p),p);
    crowd.update(new Vector3(p.x+3.66,p.y,p.z),1/fps,false,p);
    assert.equal(crowd.people[slot].addressed,false);
    return overtakes;
  } finally {crowd.dispose();}
}

const chatters=new Set();
function pairs(region) {
  const crowd=new StreetCrowd(region.site.id==='bell-market'?merchants:courtiers);
  try {
    for(let i=0;i<1200;i++) {
      crowd.update(away,.05,false);
      for(const a of crowd.people) {
        if(a.action!=='chat')continue;
        const b=crowd.people[a.person.errand.meet];
        if(b.action!=='chat'||a.person.slot>b.person.slot)continue;
        const posed=actor=>{
          const model=region.rigs[actor.person.slot];
          model.perform(actor,crowd.time,false);
          return model.skeleton.bones[4].scale.y>1.05;
        };
        const first=posed(a),second=posed(b);
        assert.ok(!(first&&second),'both neighbours speaking');
        if(first)chatters.add(a.person.id);
        if(second)chatters.add(b.person.id);
      }
    }
  } finally {crowd.dispose();}
}

try {
  let hosts=0,retainedFrames=0,birdViews=0;
  for(const region of town.regions) {
    // Only materialise the production residents. The building and weather
    // workers are independent of their skeletons and collision routes.
    town.updatePeople(region,0);
    hosts+=checkHosts(region);
    pairs(region);
    for(const model of region.rigs) {
      const p=everyone.find(c=>c.id===model.userData.citizenId);
      assert.ok(p&&model.isSkinnedMesh);
      greeting(p,model,3.42,30);
      greeting(p,model,2.52,60);
      if(p.errand?.familiar)birdViews+=birdTurns(p);
    }
  }
  for(const fps of [30,60]) {
    retainedFrames+=crossing(-286.32,114.4,3,fps);
    retainedFrames+=crossing(-306,117.72,5,fps);
  }
  assert.deepEqual([speakers.size,totalStands,trades.size,hosts,birds.size,chatters.size],[62,124,6,12,8,10]);
  assert.equal(roles.get('host'),hosts);
  assert.ok(roles.get('elder')>0&&roles.get('child')>0);
  assert.equal(highWaves,2*roles.get('child'));
  console.log({speakers:speakers.size,totalStands,trades:trades.size,roles:Object.fromEntries(roles),birds:birds.size,
    worstFacingDeg:+(worstFacing*180/Math.PI).toFixed(2),highWaves,chatters:chatters.size,birdViews,retainedFrames});
} finally {town.dispose();}
