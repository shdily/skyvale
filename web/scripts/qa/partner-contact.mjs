// CPU only. Replay the field update order and verify the correspondence
// against the actual posed animal and glove meshes on every contact frame.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWorldServer } from './world-test-server.mjs';

const v = () => new THREE.Vector3();
const p = v(), q = v(), target = v(), normal = v(), transform = new THREE.Matrix3();
const triangle = new THREE.Triangle();
const samples = [];
function checkGlove(mesh, mark, record) {
  // Independently recover the tagged point from the drawn primitive.
  const animal = mark.target;
  assert.equal(record.target,animal.uuid);
  const index = animal.geometry.index;
  if (record.vertex !== undefined) animal.getVertexPosition(record.vertex,target);
  else {
    assert(Number.isInteger(record.triangle));
    target.setScalar(0);
    for (let j=0; j<3; j++) {
      const i = record.triangle+j;
      target.add(animal.getVertexPosition(index ? index.getX(i) : i,p));
    }
    target.multiplyScalar(1/3);
  }
  assert(target.distanceTo(record.point)<1e-5,'surface correspondence drift');
  target.applyMatrix4(animal.matrixWorld);
  normal.copy(mark.normal).applyNormalMatrix(transform.getNormalMatrix(animal.matrixWorld));
  // Check all glove triangles. Ignore the weapon child and the unused hand.
  const geo = mesh.geometry;
  let depth = Infinity, distance = Infinity;
  for (let i=0; i<geo.attributes.position.count; i++) {
    const pt = samples[i] ??= v();
    mesh.getVertexPosition(i,pt).applyMatrix4(mesh.matrixWorld);
    depth = Math.min(depth,p.subVectors(pt,target).dot(normal));
  }
  const indices = geo.index.array;
  for (let i=0; i<indices.length; i+=3) {
    triangle.set(samples[indices[i]],samples[indices[i+1]],samples[indices[i+2]]);
    distance = Math.min(distance,triangle.closestPointToPoint(target,q).distanceTo(target));
  }
  assert(distance<.018 && depth>-.001,'glove missed or crossed surface '+JSON.stringify({distance,depth}));
  return distance;
}

const server = await createWorldServer();
try {
  const load = name => server.ssrLoadModule('/world/'+name+'.ts');
  const { PlayerAdventurer } = await load('nodes/PlayerAdventurer');
  const { FoundationCompanion } = await load('nodes/FoundationCompanion');
  const { ModelCompanion } = await load('nodes/ModelCompanion');
  const { VisitingPartner } = await load('nodes/VisitingPartner');
  const { PARTNER_ACTION_SECONDS } = await load('nodes/partnerActions');
  const { getPartnerContact } = await load('nodes/partnerContact');
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  const { MODEL_COMPANIONS } = await load('rpg/modelCompanions');
  const { TRAVELLERS } = await load('rpg/travellers');
  globalThis.window = new EventTarget();
  globalThis.document = {createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
  })})};
  const origin = v().set(30,0,-51), ground = {sampleVisualGround:()=>0};
  const telemetry = {speed:0,boosting:false,strafe:0,yawRate:0,flying:false,climb:0};
  let frames = 0, actions = 0, maxGap = 0, minGap = Infinity, sole = 0;
  for (const reduced of [false,true]) {
    await prepareTraveller(TRAVELLERS[0].id);
    const hero = new PlayerAdventurer(reduced,TRAVELLERS[0].id);
    const mount = new FoundationCompanion(reduced), pet = new ModelCompanion();
    const wild = new VisitingPartner(ground,reduced);
    hero.group.add(mount.group,pet.group,wild.group);
    const step = (actor,dt) => {
      hero.updateGround(dt,origin,-.44,telemetry);
      if (actor===mount) mount.update(dt,true,false,false,0,reduced,ground);
      else if (actor===wild) wild.update(dt,reduced);
      else pet.update(dt,false,reduced);
      hero.group.updateMatrixWorld(true);
    };
    for (const {id} of TRAVELLERS) {
      await prepareTraveller(id);
      hero.setTraveller(id);
      const joint = name=>hero.group.getObjectByName(name);
      const hand = joint('hand_r').children.find(m=>m.isMesh);
      const weapon = joint('trail_sabre');
      for (const species of [...MODEL_COMPANIONS,{id:'mist-fox'},{id:'mist-fox',shiny:true}]) {
        const actor = species.id==='foundation' ? mount : species.id==='mist-fox' ? wild : pet;
        if (actor===pet) pet.setSpecies(species,reduced ? 2 : 0);
        if (actor===wild) wild.select(species.id,!!species.shiny,species.shiny?'rare':'plain');
        for (let i=0; i<6; i++) step(actor,.1);
        for (const action of actor===wild ? ['pet','feed'] : ['pet','feed','highFive']) {
          const duration = PARTNER_ACTION_SECONDS[action];
          const before = weapon?.visible;
          if (actor===wild) wild.play(action);
          else assert(actor.interactWithPlayer(action,hero.group));
          hero.interactWithPartner(action,actor.group,actor===wild ? wild.lift : actor.interactionLift(action));
          actions++;
          for (let i=1; i<=25; i++) {
            step(actor,duration/24);
            if (i<7 || i>17) continue;
            assert.equal(actor.group.parent,hero.group);
            const mark = getPartnerContact(actor.group);
            assert(mark?.target.isMesh && mark.target.visible,id+' '+species.id+' '+action+' missing surface');
            const gap = checkGlove(hand,mark,actor.group.userData.partnerContact);
            minGap = Math.min(minGap,gap);
            maxGap = Math.max(maxGap,gap);
            for (const side of ['l','r']) sole = Math.max(sole,Math.abs(joint('ankle_'+side).getWorldPosition(p).y-.10));
            frames++;
          }
          assert.equal(actor.group.userData.partnerContact,undefined);
          assert.equal(weapon?.visible,before);
        }
      }
      wild.play('pet');
      hero.interactWithPartner('pet',wild.group,wild.lift);
      for (let i=0; i<8; i++) step(wild,.08);
      hero.cancelPartnerAction();
      assert.equal(wild.group.userData.partnerContact,undefined);
      wild.dispose();
      step(wild,.05);
      assert.equal(weapon?.visible,true);
    }
    mount.dispose();
    pet.dispose();
    hero.dispose();
  }
  assert.equal(frames,actions*11);
  assert(sole<.0001);
  console.log('PASS paired surfaces',{actions,frames,minGap,maxGap,sole});
} finally {
  await server.close();
}
