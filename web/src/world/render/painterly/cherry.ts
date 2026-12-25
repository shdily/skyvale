import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createDabs } from './crowns';
import { paintSolid } from './paint';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const TAU = Math.PI * 2;

// A tree for the islands in the lunar hall. One pair of buffers is shared
// by the whole grove, including the planar reflection.
export function* buildLunarCherry(compact: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const blooms = createDabs(72191);
  const random = blooms.random;
  const pink = new THREE.Color('#ffd9eb');
  const mauve = new THREE.Color('#dda8ee');
  function branch(a: THREE.Vector3, b: THREE.Vector3, root: number, tip: number) {
    const delta = b.clone().sub(a);
    const mid = a.clone().lerp(b, .5);
    const limb = new THREE.CylinderGeometry(tip, root, delta.length() + .54 * tip, root > .26 ? 9 : 5);
    limb.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, delta.normalize()));
    parts.push(limb.translate(mid.x, mid.y, mid.z));
  }

  function flower(p: THREE.Vector3, n: THREE.Vector3, w: number, h: number, light: number,
    large: boolean, sway: number, phase: number) {
    blooms.add(p.x, p.y, p.z, {
      normal: n, w, h, turn: (random() - .5) * (large ? .56 : 2.8), kind: large ? 2 : 0,
      inner: light, colour: random() < .23 ? mauve : pink, seed: phase, sway,
    });
  }

  function spray(center: THREE.Vector3, angle: number, radius: number, lift: number) {
    // Short scalloped shoulders, stepping down to a fringe of pendant racemes.
    const direction = V(Math.cos(angle), 0, Math.sin(angle));
    const count = compact ? 57 : 203;
    for (let j = 0; j < count; j++) {
      const mass = j < (compact ? 13 : 36);
      const a = TAU * random();
      const y = 2 * random() - 1;
      const r = Math.sqrt(1 - y*y);
      const n = V(Math.sin(a) * r, y, Math.cos(a) * r);
      const offset = n.clone().multiplyScalar(radius * (mass ? .68 : .85 + .23 * random()));
      offset.y *= .54;
      offset.y -= .12 * radius * n.dot(direction);
      const p = center.clone().add(offset);
      const width = radius * (mass ? .32 + .18 * random() : .078 + .112 * random());
      const tone = .51 + lift + .25*y + .073*n.dot(direction) - (mass ? .095 : 0);
      flower(p, n, width, width * (mass ? .78 : .93), tone, mass, .44, random());
    }
    for (let j = 0; j < 6; j++) {
      const a = angle + (random() - .5) * 3.25;
      const n = V(Math.cos(a), -.15, Math.sin(a));
      const start = center.clone().addScaledVector(n, radius * (.65 + random() * .33));
      const length = radius * (.51 + 1.67 * random()**2);
      const phase = random();
      const steps = Math.ceil(length / (compact ? .20 : .12));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const p = start.clone().addScaledVector(n, .24*t + .093*Math.sin(5*t + 7*phase));
        p.y -= length*t;
        p.x += .11 * (random() - .5);
        p.z += .11 * (random() - .5);
        const w = (.29 - .18*t) * (.75 + .41*random());
        flower(p, n, w, 1.19*w, .49 + lift - .06*t + .09*Math.cos(10*t + 9*phase),
          k % 3 === 0 && t < .74, .5 + .68*t, phase);
      }
    }
  }

  const foot = V(0, -.74, 0), knee = V(.43, 1.77, .09), fork = V(-.18, 3.92, .25);
  const elbow = V(.42, 5.57, .36), crown = V(.03, 7.48, -.34);
  branch(foot, knee, .77, .52);
  branch(knee, fork, .54, .42);
  branch(fork, elbow, .43, .31);
  branch(elbow, crown, .31, .22);
  try {
    for (let i = 0; i < 11; i++) {
      yield;
      const angle = i * 2.4 + .32*random();
      const out = V(Math.cos(angle), 0, Math.sin(angle));
      const across = V(-out.z, 0, out.x);
      const base = i < 5 ? fork : i < 9 ? elbow : crown;
      const reach = 4.58 - .21*i + .62*random();
      const tip = out.clone().multiplyScalar(reach);
      tip.y = 5.88 + .359*i + .52*random();
      const bend = base.clone().lerp(tip, .48).addScaledVector(across, .41);
      bend.y -= .31;
      branch(base, bend, .247 - .009*i, .142);
      branch(bend, tip, .15, .048);
      const spur = bend.clone().lerp(tip, .56).addScaledVector(across, -1.06);
      spur.y += .73;
      branch(bend, spur, .117, .043);
      spray(tip, angle, 1.41 + random()*.43, .012*i);
      spray(spur, angle - .42, 1.39 + random()*.32, .014*i);
    }
    const top = V(.39, 10.03, -.26);
    branch(crown, top, .22, .053);
    spray(top, .7, 1.94, .16);
    yield;
    const trunk = mergeGeometries(parts, false)!;
    paintSolid(trunk, '#855064', { bark: true, scale: 11, seed: 31.78, moss: .14 });
    return { trunk, foliage: blooms.build() };
  } finally {
    for (const part of parts) part.dispose();
  }
}
