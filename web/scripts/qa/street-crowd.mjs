// Node-only gameplay and rig test. No renderer, browser or persisted saves.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const server=await createWorldServer();
const load=file=>server.ssrLoadModule('/world/'+file+'.ts');
try {
  const {merchants,courtiers,citizenAt,citizenFeet,blocksWalkingCitizen}=await load('render/citizens');
  const {StreetCrowd}=await load('render/streetCrowd');
  const {Settlements}=await load('render/Settlements');
  const {CITY_VISITS,hostsByPerson,serviceFor,SERVICE_NAME}=await load('graph/cityGuide');
  const {hitsMarket,marketFloor}=await load('render/marketLayout');
  const {hitsHighCastle,highCastleFloor}=await load('render/highCastleLayout');
  const {springObstacles}=await load('render/springTrail');
  const {SALUTES}=await load('render/crownFireworks');
  const {readTownLife,completeCommission,ALL_SEALS}=await load('rpg/townLife');
  const people=[...merchants,...courtiers],walkers=people.filter(p=>p.errand);
  const groupOf=p=>p.street==='bell-market'?merchants:courtiers;
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  const away=new Vector3(0,0,0);
  const residents=people.filter(p=>!hostsByPerson.has(p));
  const serviceIds=residents.map(serviceFor).filter(Boolean);
  const allServices=new Set([...serviceIds,...CITY_VISITS.map(s=>s.service)]);
  assert.deepEqual([merchants.length,courtiers.length,walkers.length],[38,24,25]);
  assert.equal(new Set(people.map(p=>p.id)).size,62);
  assert.equal(serviceIds.length,35);
  assert.equal(allServices.size,13);
  for(const id of allServices)assert.ok(SERVICE_NAME[id]);
  for(const p of people) {
    assert.equal(groupOf(p)[p.slot],p);
    assert.equal(p.id.split('-').at(-1),String(p.slot));
    assert.equal(serviceFor({...p,name:'改名 · 职业'}),serviceFor(p));
  }
  assert.deepEqual(CITY_VISITS.map(s=>s.npc.slot),[22,20,23,18,21,19,11,7,8,9,6,10]);
  const checkPosts=()=>{
    for(const s of CITY_VISITS) {
      assert.equal(s.npc.errand,undefined);
      assert.equal(hostsByPerson.get(citizenAt(s.x,s.z)),s);
    }
  };
  checkPosts();

  const chatter=new Set(),birds=new Set(),laps=new Map();
  for(const group of [merchants,courtiers]) {
    const market=group===merchants;
    const hits=market?hitsMarket:hitsHighCastle,floor=market?marketFloor:highCastleFloor;
    const crowd=new StreetCrowd(group);
    const active=crowd.people.filter(p=>p.person.errand);
    crowd.update(away,.05,true);
    for(const p of active) {
      assert.equal(distance(p,p.person),0);
      assert.ok(blocksWalkingCitizen(p.x,p.z,.45));
      assert.ok(!blocksWalkingCitizen(p.x,p.z,.45,p.y+4));
    }
    for(let i=0;i<2400;i++) {
      crowd.update(away,.05,false);
      if(i%20===0)checkPosts();
      for(const p of active) {
        assert.ok(!hits(p.x,p.z,.44),p.person.name+' crossed a solid');
        assert.equal(p.y,floor(p.x,p.z),'feet off street');
        assert.equal(citizenFeet(p.person),p);
        if(i%10===0)assert.equal(citizenAt(p.x,p.z),p.person);
        if(p.direction===-1)laps.set(p.person.id,true);
        if(p.action==='chat')chatter.add(p.person.id);
        if(p.familiar) {
          birds.add(p.person.id);
          assert.ok(!hits(p.familiar.x,p.familiar.z,.18),'familiar inside a wall');
          assert.ok(distance(p.familiar,p)<2.1);
        }
      }
    }
    const rest=active.map(p=>[p.x,p.z,p.stride]);
    crowd.update(away,0,false);
    crowd.update(away,.05,true);
    assert.deepEqual(active.map(p=>[p.x,p.z,p.stride]),rest);
    crowd.dispose();
    for(const p of active) {
      assert.equal(citizenFeet(p.person),p.person);
      assert.ok(!blocksWalkingCitizen(p.x,p.z,.45));
    }
  }
  assert.deepEqual([laps.size,chatter.size,birds.size],[25,10,8]);

  // Approach every walker head-on at 6 m/s. Also verify that dialogue
  // suspends the route at the current pose until the player leaves.
  let nearest=Infinity;
  for(const p of walkers) {
    const c=new StreetCrowd(groupOf(p)),a=c.people[p.slot],goal=a.route[1];
    const dx=(goal.x-p.x)/distance(p,goal),dz=(goal.z-p.z)/distance(p,goal);
    const at=t=>({x:p.x+t*dx,y:p.y,z:p.z+t*dz});
    c.update(at(2.2),1/60,false,p);
    assert.equal(a.action,'listen');
    assert.equal(distance(a,p),0);
    let yields=0;
    for(let i=0;i<130;i++){
      const feet=at(5-i*.1);
      c.update(feet,1/60,false);
      if(a.action==='yield')yields++;
      nearest=Math.min(nearest,distance(a,feet));
    }
    assert.ok(yields>0,p.name+' failed to yield');
    c.dispose();
  }
  assert.ok(nearest>.94,'personal space');
  checkPosts();

  const seals=readTownLife({sightings:['mist-fox','fluff-sparrow']});
  const visit={wins:1,catchCount:1};
  const finish=job=>completeCommission(seals,{job,score:9},'2026-12-28',visit);
  assert.equal(finish('sanctum').ok,false);
  let cores=0,xp=0;
  for(const job of ALL_SEALS){
    const result=finish(job);
    assert.ok(result.reward,job);
    cores+=result.reward.cores;xp+=result.reward.xp;
    assert.deepEqual(readTownLife(JSON.parse(JSON.stringify(seals))),seals);
    assert.equal(finish(job).reward,undefined);
  }
  assert.deepEqual([Object.keys(seals.seals).length,seals.tickets,cores,xp],[12,41,414,820]);

  // Walk the actual staged constructor one slice at a time, then check
  // both city roots, morphs, all six jobs, live rigs, pause and eviction.
  let slices=0,bindings=0;
  const stream={started:true,enqueue(run,required){
    assert.ok(required);
    this.run=run;
    return ()=>{this.run=null;};
  }};
  const towns=new Settlements(false,undefined,stream);
  try {
    while(stream.run()!=='done')assert.ok(++slices<50000);
    assert.equal(towns.group.children.length,0);
    assert.equal(springObstacles.length,22);
    for(const post of springObstacles)assert.ok(post.top>post.coping.y&&post.radius<post.coping.radius);
    assert.equal(towns.spring.group.children.length,9);
    for(const patch of towns.spring.group.children){
      assert.ok(patch.geometry.attributes.position.count>0);
      assert.ok(patch.geometry.boundingSphere.radius>0);
    }
    for(const patch of towns.spring.patches) {
      towns.spring.update(patch);
      assert.ok(patch.mesh.visible);
    }
    for(const group of [merchants,courtiers,merchants]){
      const p=group[0],near=new Vector3(p.x,p.y,p.z+2);
      towns.update(near,.016,false,false);
      const current=towns.group.getObjectByName(p.name);
      assert.ok(current?.isSkinnedMesh);
      const head=current.skeleton.getBoneByName('head');
      const rest=head.quaternion.clone();
      for(let frame=0;frame<50;frame++)towns.update(near,.016,false,false);
      towns.group.updateMatrixWorld(true);
      assert.ok(head.quaternion.angleTo(rest)>.00001);
      assert.equal(towns.fireworks.points.parent,null);
      for(const person of group){
        const model=towns.group.getObjectByName(person.name);
        assert.ok(model?.isSkinnedMesh);
        assert.equal(model.userData.citizenId,person.id);
        assert.ok(model.geometry.attributes.position.count>1000);
        assert.equal(model.geometry.attributes.skinIndex.count,model.geometry.attributes.position.count);
        assert.ok(distance(model.position,citizenFeet(person))<.001);
        model.skeleton.update();
        assert.ok(model.skeleton.boneMatrices.every(Number.isFinite));
        const v=model.getVertexPosition(0,new Vector3());
        assert.ok(v.toArray().every(Number.isFinite));
        bindings++;
      }
      checkPosts();
      if(group===courtiers) {
        towns.update(near,.05,false,true);
        const sky=towns.fireworks.points;
        assert.equal(sky.parent,towns.group);
        assert.equal(SALUTES.length,7);
        const {arc,position,spark}=sky.geometry.attributes;
        assert.equal(position.count,5530);
        assert.ok(arc.array.every(Number.isFinite)&&spark.array.every(Number.isFinite));
        const clock=sky.material.uniforms.uClock;
        const start=clock.value;
        towns.update(near,.05,false,true);
        assert.notEqual(clock.value,start);
        const paused=clock.value;
        towns.update(near,0,false,true);
        assert.equal(clock.value,paused);
        towns.update(near,.05,true,true);
        const still=clock.value;
        towns.update(near,.05,true,true);
        assert.equal(clock.value,still);
        towns.update(near,.05,false,false);
        assert.equal(sky.parent,null);
      }
    }
    towns.update(away,.05,false,true);
    assert.equal(towns.fireworks.points.parent,null);
    for(const person of people)assert.equal(citizenFeet(person),person);
  } finally {towns.dispose();}
  console.log({citizens:people.length,bindings,slices,walkers:laps.size,conversations:chatter.size/2,
    familiars:birds.size,nearest:+nearest.toFixed(2),trades:new Set(people.map(p=>p.trade)).size,
    services:allServices.size,stamps:ALL_SEALS.length,roads:springObstacles.length/2,salutes:SALUTES.length});
} finally {await server.close();}
