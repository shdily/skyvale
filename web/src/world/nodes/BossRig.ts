import * as THREE from 'three';
import pack from './art/boss.mesh.json';
import { unpackMesh } from './art/meshpack';
import type { EnemyArchetype } from '../rpg/rpgContent';

export interface BossRig {
  dial?: THREE.Mesh;
  pose: (time: number, impact: number, charge: number, strike: number, broken: boolean) => void;
}

function blink(time: number, hurt: number, broken: boolean): number {
  const phase = time % 4.3;
  const close = Math.max(0, 1 - Math.abs(phase - 3.51) / .095);
  return 1 - Math.max(broken ? .55 : 0, hurt * .54, close * .94);
}

/** One Blender batch per independent pivot. Instances share geometry within one
 * enemy, so unloading a court never invalidates another court's buffers. */
export function buildBossRig(kind: EnemyArchetype, root: THREE.Group,
  paint: THREE.MeshLambertMaterial, glow: THREE.MeshLambertMaterial): BossRig {
  const shapes = new Map<keyof typeof pack, THREE.BufferGeometry>();
  function joint(parent: THREE.Object3D, name: keyof typeof pack, x = 0, y = 0, z = 0) {
    let shape = shapes.get(name);
    if (!shape) {
      shape = unpackMesh(pack[name]);
      shapes.set(name, shape);
    }
    const mesh = new THREE.Mesh(shape, paint);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  const stone = new THREE.Mesh(unpackMesh(pack.heart), glow);
  stone.name = 'heart';
  if (kind === 'hydra-boss') {
    const body = joint(root, 'hydraBody');
    const tail = joint(body, 'hydraTail', 0, -1.21, -3.23);
    stone.position.set(0, -.44, 4.3);
    stone.scale.set(1.09, 1.18, .79);
    body.add(stone);
    const heads = [-1, 0, 1].map(side => {
      const head = joint(body, 'hydraHead', side * 5.35, side ? 3.01 : 5.06, side ? 1.43 : 2.61);
      head.scale.setScalar(side ? .74 : 1);
      const crest = side === 0 ? joint(head, 'hydraCrest', 0, 2.47, .44) : null;
      const gaze = joint(head, 'hydraGaze', 0, .12);
      const jaw = joint(head, 'hydraJaw', 0, -1.1, 1.13);
      return { side, head, gaze, jaw, crest };
    });
    return { pose(t, hurt, charge, strike, broken) {
      body.position.y = .15 * Math.sin(t * 1.65);
      body.rotation.x = -.09 * hurt + .13 * strike;
      tail.rotation.y = .21 * Math.sin(t * 1.22) + .22 * strike;
      tail.rotation.z = .083 * Math.sin(t * 1.8) - .12 * hurt;
      for (const { side, head, gaze, jaw, crest } of heads) {
        const phase = t * 1.76 + side * 2.1;
        if (crest) {
          crest.position.y = 2.47 + .1 * Math.cos(phase) + .47 * charge;
          crest.rotation.z = .16 * Math.sin(phase) + .39 * strike;
        }
        head.rotation.z = side * (.09 + .05 * Math.cos(phase) - .16 * charge);
        head.rotation.y = side * .19 + Math.sin(phase) * .09;
        head.rotation.x = .05 + .062 * Math.cos(phase) - .19 * charge + .12 * strike + (broken ? .33 : 0);
        head.position.y = (side ? 3.01 : 5.06) + .18 * Math.sin(phase) - hurt * .42;
        head.position.z = (side ? 1.43 : 2.61) + .61 * strike - .37 * charge;
        jaw.rotation.x = .07 + .054 * Math.sin(phase) + .46 * charge + .24 * strike;
        gaze.scale.y = blink(t + (side + 1) * .62, hurt, broken);
      }
    } };
  }

  if (kind === 'titan-boss') {
    const body = joint(root, 'titanBody');
    const head = joint(body, 'titanHead', 0, 3.6, 1.22);
    const gaze = joint(head, 'titanGaze', 0, .12);
    const left = joint(body, 'titanFist', -4.17, 1.75, .33);
    const right = joint(body, 'titanFist', 4.17, 1.75, .33);
    left.scale.x = -1;
    stone.position.set(0, -.76, 3.89);
    stone.scale.set(1.06, 1.15, .72);
    body.add(stone);
    return { pose(t, hurt, charge, strike, broken) {
      const breath = Math.sin(t * 1.51);
      body.position.y = .12 * breath;
      body.rotation.x = -.115 * hurt + .19 * strike;
      head.rotation.x = .045 * breath - .14 * charge + (broken ? .35 : 0);
      head.rotation.y = .074 * Math.sin(t * 1.14);
      head.position.y = 3.6 + .09 * breath - .32 * strike - .14 * hurt;
      gaze.scale.y = blink(t, hurt, broken);
      left.rotation.x = -.14 - .075 * breath - .67 * charge + .18 * strike;
      right.rotation.x = -.14 + .075 * breath - .93 * charge + .21 * strike;
      left.rotation.z = -.075 - .12 * charge;
      right.rotation.z = .075 + .12 * charge;
      left.position.z = right.position.z = .33 + .86 * strike - .44 * hurt;
    } };
  }

  const body = joint(root, 'owlBody');
  const head = joint(body, 'owlHead', 0, 3.82, 1.28);
  const gaze = joint(head, 'owlGaze', 0, -.25);
  const left = joint(body, 'owlWing', -3.34, 1.43, -.79);
  const right = joint(body, 'owlWing', 3.34, 1.43, -.79);
  left.scale.x = -1;
  const dial = joint(body, 'owlDial', 0, 1.89, -5.37);
  stone.position.set(0, -1.25, 4.14);
  stone.scale.set(1.03, 1.67, .81);
  body.add(stone);
  return { dial, pose(t, hurt, charge, strike, broken) {
    const phase = t * 1.85;
    const wing = .22 * Math.sin(phase) + .43 * charge - .29 * strike - (broken ? .34 : 0);
    body.position.y = .235 * Math.cos(phase);
    body.rotation.x = -.08 * hurt + .09 * strike;
    gaze.scale.y = blink(t + .71, hurt, broken);
    head.rotation.z = .124 * Math.sin(t * .96) * (1 - charge);
    head.rotation.y = .091 * Math.cos(t * 1.31);
    head.rotation.x = -.11 * charge + .03 * Math.sin(phase) + (broken ? .3 : 0);
    dial.rotation.z = -.105 * t;
    left.rotation.z = -wing;
    right.rotation.z = wing;
    left.rotation.y = .12 * Math.cos(phase) + .46 * strike;
    right.rotation.y = -left.rotation.y;
  } };
}
