// Exercise movement with the actual camera and the residents of both districts in place.
// A successful checkpoint restore alone cannot prove a stair is walkable.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=id=>vite.ssrLoadModule('/world/render/'+id+'.ts');
try {
  const {GroundTravelController}=await load('GroundTravelController');
  const {sampleContinentHeight}=await load('macroTerrain');
  const {highCastleRoof,hitsHighCastle}=await load('highCastleLayout');
  const {marketRoof,hitsMarket}=await load('marketLayout');
  const {citizenAt,citizenObstacles,merchants,courtiers,guideCitizenCompanion}=await load('citizens');
  const {Settlements}=await load('Settlements');
  const {SETTLEMENTS}=await vite.ssrLoadModule('/world/graph/outerRanges.ts');
  globalThis.window=new EventTarget();
  // Exercise both resource policies independently of the host CPU and RAM.
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  try {
    // Compact geometry is independent of memory and CPU capacity.
    for(const [hardwareConcurrency,deviceMemory,compact,retain] of [
      [8,8,false,true],[8,8,true,true],[8,4,false,false],[4,undefined,true,false],
    ]) {
      Object.defineProperty(globalThis,'navigator',{configurable:true,value:{hardwareConcurrency,deviceMemory}});
      const towns=new Settlements(compact);
      const [market,castle]=SETTLEMENTS;
      const visit=site=>{
        towns.update(new Vector3(site.x,site.y,site.z),.1,false);
        const model=towns.group.getObjectByName(site.name);
        assert.ok(model?.isGroup && model.children.length>0,site.name);
        return model;
      };
      const releases=new Map();
      const watch=model=>model.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const owned=[mesh.geometry].concat(mesh.material);
        if(mesh.isInstancedMesh)owned.push(mesh);
        for(const resource of owned) {
          if(releases.has(resource))continue;
          releases.set(resource,0);
          resource.addEventListener('dispose',()=>releases.set(resource,releases.get(resource)+1));
        }
      });
      const first=visit(market);
      watch(first);
      const wheel=first.getObjectByName('染溪水车');
      const rotation=wheel.rotation.z;
      const second=visit(castle);
      assert.equal(first.parent,null);
      assert.equal(wheel.rotation.z,rotation);
      for(const count of releases.values())assert.equal(count,retain?0:1);
      watch(second);
      // Returning inside the eviction margin must not show a stale district.
      towns.update(new Vector3(market.x+market.halfX+220,market.y,market.z),.1,false);
      assert.equal(towns.group.children.length,0);
      const back=visit(market);
      assert.equal(back===first,retain);
      if(retain)assert.notEqual(wheel.rotation.z,rotation);
      else watch(back);
      assert.equal(second.parent,null);
      towns.dispose();
      assert.equal(towns.group.children.length,0);
      for(const count of releases.values())assert.equal(count,1,'each active or cached resource is released once');
    }
  } finally {
    if(navigatorDescriptor)Object.defineProperty(globalThis,'navigator',navigatorDescriptor);
    else delete globalThis.navigator;
  }
  let frames=0;
  for(const mobile of [false,true]) {
    const settlements=new Settlements(mobile);
    for(const residents of [merchants,courtiers,merchants]) {
      const p=residents[0];
      settlements.update(new Vector3(p.x,p.y,p.z),1/60,false);
      for(const person of residents) {
        const actor=settlements.group.getObjectByName(person.name);
        assert.ok(actor?.isMesh && actor.geometry.attributes.position.count>1000,person.name);
        const {min,max}=actor.geometry.boundingBox;
        assert.ok(max.x-min.x<2 && max.z-min.z<2 && max.y-min.y>2,person.name);
        assert.ok(Math.abs(min.y)<1e-4);
      }
      const distant=residents===merchants ? courtiers[0] : merchants[0];
      assert.equal(settlements.group.getObjectByName(distant.name),undefined);
    }
    settlements.dispose();
    const camera=new PerspectiveCamera(49,mobile?844/390:16/9,.1,1500);
    const player=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
      visibleGround:sampleContinentHeight});
    player.setExclusions(citizenObstacles);
    if(mobile)player.usePhoneCamera();
    const walk=(x,z,yaw,distance,fps,riding)=>{
      player.setRiding(false);
      assert.ok(player.restoreGroundPosition(x,z,yaw));
      player.setSpeedMultiplier(riding?1.65:1);
      assert.ok(player.setRiding(riding));
      player.setSprintInput(riding);
      player.setMoveInput(0,riding?1:.45);
      for(let i=0;i<fps*60;i++){
        player.update(1/fps);
        const pos=player.getPlayerPosition();
        const p=camera.position;
        assert.ok(!hitsMarket(p.x,p.z,.08,p.y) && !hitsHighCastle(p.x,p.z,.08,p.y),'camera '+p.toArray());
        assert.ok(!hitsMarket(pos.x,pos.z,.36) && !hitsHighCastle(pos.x,pos.z,.36),String(pos.toArray()));
        assert.ok(!player.jumping,'stair drop '+pos.toArray());
        frames++;
        if(Math.hypot(x-pos.x,z-pos.z)>=distance)return;
      }
      assert.fail('stopped at '+player.getPlayerPosition().toArray());
    };
    for(const riding of [true,false]) {
      const fps=riding ? 20 : 120;
      walk(-240,124,Math.PI/2,100,fps,riding);
      walk(-340,124,-Math.PI/2,100,fps,riding);
      walk(747,-27,0,104,fps,riding);
      walk(747,-131,Math.PI,104,fps,riding);
    }
    player.setRiding(false);
    player.setSpeedMultiplier(1);
    for(const [x,z] of [[747,-117],[-256,117.55]]) {
      assert.ok(player.restoreGroundPosition(x,z,0));
      assert.equal(player.startGlide(46),false);
    }
    for(const [x,z,yaw,roof,distance] of [[747,-26,0,148],[-240,124,Math.PI/2,102]].map(
      ([x,z,yaw,d])=>[x,z,yaw,x>0 ? highCastleRoof : marketRoof,d])) {
      assert.ok(player.restoreGroundPosition(x,z,yaw));
      assert.ok(player.startGlide(46));
      for(let j=0;j<1200;j++){
        player.update(1/60);
        const p=player.getPlayerPosition();
        assert.ok(p.y>roof(p.x,p.z,.39),'flight '+p.toArray());
        if(Math.hypot(x-p.x,z-p.z)>distance)break;
        assert.ok(j<1199,'blocked flight');
      }
      player.landGlide();
      for(let j=0;player.gliding&&j<900;j++) player.update(1/60);
      assert.ok(!player.gliding);
    }
    for(const person of [...courtiers,...merchants]){
      const x=person.x+3.15*Math.sin(person.yaw),z=person.z+3.15*Math.cos(person.yaw);
      assert.ok(citizenAt(x,z)===person || citizenAt(person.x,person.z)===person);
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6,c=Math.cos(a),s=Math.sin(a),offset={x:1.08,z:-.68};
        if(hitsMarket(x,z,.45)||hitsHighCastle(x,z,.45))continue;
        guideCitizenCompanion({position:{x,z},rotation:{y:a}},offset);
        const u=x+c*offset.x+s*offset.z,v=z+c*offset.z-s*offset.x;
        assert.ok(!hitsMarket(u,v,.36)&&!hitsHighCastle(u,v,.36),person.name);
      }
    }
    player.dispose();
  }
  console.log('Walk, ride, fly, pose and reload checks passed.',frames,'travel frames');
} finally {
  await vite.close();
}
