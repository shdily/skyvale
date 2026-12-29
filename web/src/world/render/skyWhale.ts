import * as THREE from 'three';
import { acquireHd, type HdHandle } from '../nodes/hdActors';
import { getHdModel } from '../nodes/assetRegistry';
import { skyWhale as sculptWhale } from './coarseSkyWhale';
import type { ScenicBatch } from './farScenery';
import { whalePassage } from './whalePassage';

// A pack can supply an explicit mouth socket. Older aquatic rigs expose
// only the wake. Find the forward lip once per visible level and sample the
// animated vertex at note onset, without changing authored bones or clips.
function voice(actor: HdHandle, height: number) {
  const lips = new WeakMap<THREE.SkinnedMesh, number>();
  const rootInverse = new THREE.Matrix4(), local = new THREE.Matrix4();
  const p = new THREE.Vector3();
  return (out: THREE.Vector3) => {
    const mouth = actor.socket('socket_mouth');
    if (mouth) { mouth.getWorldPosition(out); return; }
    const root = actor.root;
    root.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
    let found = false;
    root.traverseVisible(part => {
      if (found || !(part instanceof THREE.SkinnedMesh)) return;
      let index = lips.get(part);
      if (index === undefined) {
        rootInverse.copy(root.matrixWorld).invert();
        local.multiplyMatrices(rootInverse, part.matrixWorld);
        const pos = part.geometry.getAttribute('position');
        let best = -Infinity;
        index = 0;
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(local);
          const score = p.z - .18 * Math.abs(p.y - .42 * height) - .12 * Math.abs(p.x);
          if (score > best) { best = score; index = i; }
        }
        lips.set(part, index);
      }
      part.getVertexPosition(index, out).applyMatrix4(part.matrixWorld);
      found = true;
    });
    if (!found) root.localToWorld(out.set(0, height * .42, height));
  };
}

export function skyWhale(scene: ScenicBatch) {
  const model = getHdModel('sky-whale');
  if (!model) return sculptWhale(scene);
  const carrier = new THREE.Group();
  carrier.name = '云鲸';
  scene.group.add(carrier);
  const actor = acquireHd(model.entityId, carrier)!;
  whalePassage(scene, {
    carrier, root: actor.root, center: model.heightM * .5,
    pose: (_time, dt) => actor.update(dt, 'swim'),
    wake: () => actor.socket('socket_wake'),
    mouth: voice(actor, model.heightM),
  });
  scene.onDispose(() => actor.release());
}
