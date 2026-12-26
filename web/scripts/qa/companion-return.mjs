// Numerical replay of the idle excursion followed by the player walking away.
// Keep the same clearance threshold as starter-travel; no renderer or saves.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWorldServer} from './world-test-server.mjs';

const server = await createWorldServer();
try {
  const {FoundationCompanion} = await server.ssrLoadModule('/world/nodes/FoundationCompanion.ts');
  globalThis.window = new EventTarget();
  globalThis.document = {createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}), fillRect(){}
  })})};
  const level = {sampleVisualGround: () => 0};
  const area = {canExploreWithPet: true, petPathClear: () => true};
  const owner = new THREE.Group();
  const m = new THREE.Matrix4();
  let minimum = Infinity, runs = 0, worst;
  for (const fps of [24, 60]) for (const pause of [2.95, 3.24, 3.66, 4.13, 4.84, 5.8, 7.3, 9.4, 12, 16.5, 21.5, 30]) {
    const pet = new FoundationCompanion(fps < 30);
    owner.add(pet.group);
    owner.position.set(0,0,0);
    const wings = ['left','right'].map(side => pet.group.getObjectByName('starter-'+side+'-wing'));
    let speed = 0, left = false;
    for (let frame = 0; frame < (pause + 2) * fps; frame++) {
      if (frame / fps >= pause) speed += (5.5-speed) * (1-Math.exp(-12/fps));
      owner.position.z += speed / fps;
      pet.update(1/fps, true, false, false, speed, false, level, 0, area);
      if (pet.roam.activity !== 'following') left = true;
      if (!left || pet.roam.activity === 'following') continue;
      owner.updateMatrixWorld(true);
      for (const wing of wings) {
        const e = m.copy(owner.matrixWorld).invert().multiply(wing.matrixWorld).elements;
        const p = wing.children[0].geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
          const dx=e[0]*x+e[4]*y+e[8]*z+e[12], dz=e[2]*x+e[6]*y+e[10]*z+e[14];
          const d = dx*dx+dz*dz;
          if (d < minimum) {
            minimum = d;
            worst = {fps,pause,frame,side:wing.name,phase:pet.roam.activity,position:pet.group.position.toArray(),turn:pet.roam.turning};
          }
        }
      }
    }
    assert.ok(left);
    assert.equal(pet.roam.activity, 'following', 'The companion must rejoin within two seconds');
    pet.dispose();
    runs++;
  }
  console.log({runs,clearance:Math.sqrt(minimum),worst});
  assert.ok(minimum > .26**2, 'Companion crosses the player while turning back to follow');
} finally {
  await server.close();
}
