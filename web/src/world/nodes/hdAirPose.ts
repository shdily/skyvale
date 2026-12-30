import * as THREE from 'three';

/** A ground rig with no authored flight clip still needs to release its
 * planted legs and level the saddle. Carry the actual launch pose through
 * the first quarter second, including an LOD transition on take-off. */
export class HdAirPose {
  private readonly joints: {
    node: THREE.Object3D; flex: number;
    launch: THREE.Vector3; orientation: THREE.Quaternion;
    rest: THREE.Vector3; rotation: THREE.Quaternion;
  }[] = [];
  private edited = false;
  private launched = false;

  constructor(scene: THREE.Group) {
    const add = (node: THREE.Object3D, flex: number) => this.joints.push({
      node, flex, launch: new THREE.Vector3(), orientation: new THREE.Quaternion(),
      rest: new THREE.Vector3(), rotation: new THREE.Quaternion(),
    });
    const body = scene.getObjectByName('body');
    if (body) add(body,0);
    for (const side of ['fl','fr','bl','br']) {
      const paw = scene.getObjectByName('socket_paw_' + side)?.parent;
      const shin = paw?.parent;
      const leg = shin?.parent;
      if (!leg || !shin || !paw || shin.name !== 'shin_' + side) continue;
      // Fold the forelegs under the chest. The hocks trail the hind legs.
      const front = side[0] === 'f';
      add(leg,front ? .35 : -.21);
      add(shin,front ? -.74 : .91);
      add(paw,front ? .51 : -.42);
    }
  }

  capture(source?: HdAirPose) {
    if (!source && this.launched) return;
    for (let i=0;i<this.joints.length;i++) {
      const j = this.joints[i], other = source?.joints[i];
      const from = other?.node.name === j.node.name ? other : undefined;
      if (from && source?.launched) {
        j.launch.copy(from.launch);
        j.orientation.copy(from.orientation);
      } else {
        const node = from?.node ?? j.node;
        j.launch.copy(node.position);
        j.orientation.copy(node.quaternion);
      }
    }
    this.launched = true;
  }

  restore(airborne: boolean) {
    if (this.edited) for (const j of this.joints) {
      j.node.position.copy(j.rest);
      j.node.quaternion.copy(j.rotation);
    }
    this.edited = false;
    if (!airborne) this.launched = false;
  }

  pose(elapsed: number) {
    const weight = this.launched ? 1 - THREE.MathUtils.smoothstep(elapsed,0,.24) : 0;
    for (const j of this.joints) {
      j.rest.copy(j.node.position);
      j.rotation.copy(j.node.quaternion);
      if (j.flex) j.node.rotateX(j.flex);
      if (weight) {
        j.node.position.lerp(j.launch,weight);
        j.node.quaternion.slerp(j.orientation,weight);
      }
    }
    this.edited = true;
  }
}
