import * as THREE from 'three';
import pack from './art/boss.mesh.json';
import { unpackMesh } from './art/meshpack';
import type { EnemyArchetype } from '../rpg/rpgContent';

import type { BossRig } from './BossRig';
import hydra from './coarseBossHydra';
import titan from './coarseBossTitan';
import owl from './coarseBossOwl';

export type BossAssembly = (root: THREE.Group, joint: (parent: THREE.Object3D,
  name: keyof typeof pack, x?: number, y?: number, z?: number) => THREE.Mesh,
  stone: THREE.Mesh, blink: typeof eyeScale) => BossRig;

function eyeScale(time: number, hurt: number, broken: boolean): number {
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
  const assemble = kind === 'hydra-boss' ? hydra : kind === 'titan-boss' ? titan : owl;
  return assemble(root, joint, stone, eyeScale);
}
