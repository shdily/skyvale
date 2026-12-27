// Exercise the same joint hierarchy after each costume swap, including the
// transition from ground stride to winged flight, swim and landing.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWorldServer} from './world-test-server.mjs';
const server = await createWorldServer();
try {
  const {PlayerAdventurer} = await server.ssrLoadModule('/world/nodes/PlayerAdventurer.ts');
  const {TRAVELLERS} = await server.ssrLoadModule('/world/rpg/travellers.ts');
  globalThis.window = new EventTarget();
  globalThis.document = {createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}), fillRect(){}
  })})};
  const origin = new THREE.Vector3();
  const telemetry = { speed:0, boosting:false, strafe:0, yawRate:0, flying:false, climb:0 };
  let frames = 0;
  for (const reduced of [false,true]) {
    const actor = new PlayerAdventurer(reduced);
    actor.prepareFusion();
    const wing = actor.group.getObjectByName('fusion-wing');
    assert(wing && !wing.visible && !actor.fusion);
    assert.equal(actor.group.getObjectByName('fusion-wave').visible, false);
    let releases = 0;
    wing.geometry.addEventListener('dispose', () => releases++);
    for (const {id} of TRAVELLERS) {
      actor.setTraveller(id);
      assert.equal(actor.group.getObjectByName('fusion-wing'), wing);
      assert.equal(releases, 0, 'swapping rigs must retain warmed equipment');
      const previous = actor.fusion;
      if(previous) assert.equal(actor.group.getObjectByName('fusion-armor').visible,true);
      actor.setFusion();
      const joint = name => actor.group.getObjectByName(name);
      let wave = 0, arc = 0;
      for (let i=0;i<420;i++) {
        if (i===0) actor.greet();
        if (i===104) actor.triggerFire();
        const riding = i>=210 && i<252, flying = i>=252 && i<296;
        if(i===252) actor.setFusion({id:'foundation',accent:'#44bbdd',ability:'flight'});
        if(i===296) actor.setFusion();
        const swimming = i>=296 && i<375;
        const speed = i>=144 && i<375 ? 7 : 0;
        actor.updateGround(1/60,origin,.18,{...telemetry,speed,boosting:speed>0,
          yawRate:Math.sin(i/33),flying},flying,false,riding,swimming ? 1.3 : 0);
        if (riding) actor.alignRider(1);
        actor.group.updateMatrixWorld(true);
        if (riding) assert(Math.abs(joint('hips').position.y-1.105)<1e-4);
        if(flying) {
          assert.ok(joint('fusion-wing').visible && joint('fusion-armor').visible);
          assert.equal(joint('fusion-wave').visible, !reduced && i<280);
        }
        if(swimming) assert.ok(!joint('fusion-wing').visible && !joint('fusion-armor').visible);
        actor.group.traverse(o=>assert(o.matrixWorld.elements.every(Number.isFinite),id+' '+o.name));
        assert.notEqual(joint('lids').visible, joint('eyes').visible);
        if (i<98) wave=Math.max(wave,Math.abs(joint('upper_arm_l').rotation.z));
        if (i>=104 && i<140) arc=Math.max(arc,Math.abs(joint('upper_arm_r').rotation.x));
        frames++;
      }
      assert(wave>1 && arc>.5, JSON.stringify({id,reduced,wave,arc}));
      // Follow the moving root in world space. During steady support a
      // planted boot should stay on the floor, not slide with the avatar.
      const foot=new THREE.Vector3(), root=new THREE.Vector3();
      for(const speed of [5.4,10.2]){
        let previousZ, supports=0;
        for(let frame=0;frame<180;frame++){
          root.z=frame*speed/60;
          actor.updateGround(1/60,root,0,{...telemetry,speed,boosting:speed>6});
          frames++;
          if(frame<90)continue;
          joint('ankle_l').getWorldPosition(foot);
          if(Math.abs(foot.y-.10)>.00001){previousZ=undefined;continue;}
          if(previousZ!==undefined){
            assert.ok(Math.abs(foot.z-previousZ)<.001,id+' planted foot slid at '+speed);
            supports++;
          }
          previousZ=foot.z;
        }
        assert.ok(supports>6,id+' missing support phase at '+speed);
      }
      const pose=(sample,air=false)=>{
        actor.updateGround(0,origin,0,{...telemetry,...sample},air);
        return {knee:joint('shin_l').rotation.x,arm:joint('upper_arm_l').rotation.x,
          hip:joint('hips').position.y};
      };
      const rise=pose({climb:1},true), fall=pose({climb:-1},true);
      assert.ok(rise.knee>fall.knee+.4 && rise.arm>pose({flying:true},true).arm+.5);
      assert.ok(pose({speed:18,dodgeProgress:.5}).hip<pose({}).hip-.08);
      const heads=[];
      actor.group.traverse(o=>{if(o.name==='head') heads.push(o);});
      assert.equal(heads.length,1);
      for (const ability of ['assist','guard']) {
        actor.setFusion({id:ability,accent:'#c87940',ability});
        actor.updateGround(1/60,origin,.18,telemetry);
        assert.equal(joint('fusion-strike').visible,ability==='assist');
        assert.equal(joint('fusion-guard').visible,ability==='guard');
        assert.ok(!joint('fusion-wing').visible);
        const seen=[];
        actor.group.traverseVisible(o=>{if(o.name.startsWith('fusion-')) seen.push(o);});
        assert.ok(seen.length<=6);
      }
    }
    actor.dispose();
    assert.equal(releases, 1);
  }
  console.log('PASS',TRAVELLERS.length,'travellers,',frames,'frames, normal and reduced motion');
} finally {
  await server.close();
}
