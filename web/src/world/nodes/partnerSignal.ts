import { Euler, MathUtils, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from 'three';
import type { HdHandle } from './hdActors';
import type { PlayerAdventurer } from './PlayerAdventurer';

export type PartnerSignalAction = 'call' | 'recall' | 'spray' | 'plunge';

const { clamp, smoothstep } = MathUtils;
const phases = {
  call: [.36, .90, 1.42],
  recall: [.45, 1.75, 1.85],
  spray: [.34, .84, 1.22],
  plunge: [.35, .76, 1.15],
} as const;
const axis = new Vector3(), end = new Vector3(), bend = new Vector3(), joint = new Vector3();
const direction = new Vector3(), ray = new Vector3(), local = new Vector3();
const upperQ = new Quaternion(), lowerQ = new Quaternion(), handQ = new Quaternion();
const wristEuler = new Euler();
const space = new Matrix4();

// Infer the classic glove centre once, in wrist space. Packed characters
// provide their own anatomical palm anchor beside the weapon socket.
function palmOffset(wrist: Object3D) {
  const centre = new Vector3();
  let largest = 0;
  for (const mesh of wrist.children) {
    if (!(mesh instanceof Mesh) || !mesh.visible || mesh.name === 'trail_sabre') continue;
    const count = mesh.geometry.attributes.position?.count ?? 0;
    if (count <= largest) continue;
    mesh.updateMatrix();
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox!.getCenter(centre).applyMatrix4(mesh.matrix);
    largest = count;
  }
  if (!largest) centre.set(0, -.24*wrist.position.length(), 0);
  return centre;
}

interface Socket {
  source: Object3D;
  proxy: Object3D;
  position: Vector3;
  rotation: Quaternion;
  scale: Vector3;
  matrix: Matrix4;
}

class SignalRig {
  private readonly chest: Object3D;
  private readonly head: Object3D;
  private readonly shoulder: Object3D;
  private readonly elbow: Object3D;
  private readonly wrist: Object3D;
  private readonly side: number;
  private readonly palm?: Object3D;
  private readonly centre: Vector3;
  private readonly joints: Array<{bone:Object3D; rest:Quaternion}>;
  private readonly slots: Socket[] = [];
  private readonly skin?: Object3D;
  private changed = false;
  private projected = false;

  constructor(readonly level: Object3D, private readonly hd?: HdHandle) {
    const get = (name: string) => level.getObjectByName(name)!;
    this.chest = get('chest');
    this.head = get('head');
    const weapon = hd ? 'socket_weapon' : 'trail_sabre';
    // The rigid and skinned armatures have opposite lateral signs. Select
    // the chain opposite the grip, then derive the throw side from the bind.
    const suffix = get('upper_arm_l').getObjectByName(weapon) ? 'r' : 'l';
    this.shoulder = get('upper_arm_'+suffix);
    this.elbow = get('forearm_'+suffix);
    this.wrist = get('hand_'+suffix);
    this.side = Math.sign(this.shoulder.position.x) || 1;
    this.palm = this.wrist.getObjectByName('socket_offhand');
    this.centre = this.palm ? this.palm.position.clone() : palmOffset(this.wrist);
    this.joints = [this.chest,this.head,this.shoulder,this.elbow,this.wrist]
      .map(bone=>({bone,rest:new Quaternion()}));
    if (hd) {
      this.skin = level.getObjectByProperty('isSkinnedMesh',true);
      const add = (source:Object3D, proxy:Object3D) => this.slots.push({
        source,proxy,position:new Vector3(),rotation:new Quaternion(),scale:new Vector3(),matrix:new Matrix4(),
      });
      this.chest.traverse(source=>{
        if (!source.name.startsWith('socket_')) return;
        const proxy = hd.socket(source.name);
        if (proxy) add(source,proxy);
      });
      const grip = hd.root.getObjectByName('traveller-grip');
      if (grip) add(get(weapon),grip);
    }
  }

  get dominant() { return this.level.visible && (!this.skin || this.skin.castShadow); }

  restore() {
    if (!this.changed) return;
    for (const {bone,rest} of this.joints) bone.quaternion.copy(rest);
    if (this.projected) for (const slot of this.slots) {
      const {proxy} = slot;
      proxy.position.copy(slot.position);
      proxy.quaternion.copy(slot.rotation);
      proxy.scale.copy(slot.scale);
      proxy.matrix.copy(slot.matrix);
      proxy.updateMatrixWorld(true);
    }
    this.projected = this.changed = false;
    this.level.updateMatrixWorld(true);
  }

  present(hand: Vector3) {
    if (this.palm) this.palm.getWorldPosition(hand);
    else this.wrist.localToWorld(hand.copy(this.centre));
    if (!this.hd || !this.changed) return;
    this.projected = true;
    space.copy(this.hd.root.matrixWorld).invert();
    for (const slot of this.slots) {
      const {proxy,source} = slot;
      slot.position.copy(proxy.position);
      slot.rotation.copy(proxy.quaternion);
      slot.scale.copy(proxy.scale);
      slot.matrix.copy(proxy.matrix);
      proxy.matrix.multiplyMatrices(space,source.matrixWorld);
      proxy.matrix.decompose(proxy.position,proxy.quaternion,proxy.scale);
      proxy.updateMatrixWorld(true);
    }
  }

  pose(action: PartnerSignalAction, t: number, target: Vector3, look: number, reduced: boolean) {
    if (!this.level.visible) return;
    const [rise, fall, finish] = phases[action];
    const weight = smoothstep(t,0,rise) * (1-smoothstep(t,fall,finish));
    if (weight<=0) return;
    for (const {bone,rest} of this.joints) rest.copy(bone.quaternion);
    this.changed = true;
    const {chest,head,shoulder,elbow,wrist,side} = this;
    const cast = action==='call', receive = action==='recall';
    const throwPhase = cast ? .62*smoothstep(t,.36,.58)+.38*clamp((t-.36)/.22,0,1) : 1;
    const load = 1-throwPhase;
    const take = receive ? smoothstep(t,1.48,1.75) : 0;
    const follow = cast ? smoothstep(t,.54,.64)*(1-smoothstep(t,.64,.9)) : 0;
    const accent = reduced ? .43 : 1;
    // Prepare with the free shoulder behind the torso, then lead the throw
    // with the shoulder. Only the upper spine turns, never the shared root.
    const twist = clamp(.43*look + side*(.29*load-.14*throwPhase-.11*follow)*accent,-.59,.59);
    chest.rotateY(twist*weight);
    chest.rotateX(weight*accent*(.045+.115*follow-.085*load-.055*take));
    chest.updateMatrixWorld(true);
    head.rotateY(clamp(look-twist,-.64,.64)*weight);
    chest.worldToLocal(local.copy(target)).sub(head.position);
    head.rotateX(clamp(-.64*Math.atan2(local.y,Math.hypot(local.x,local.z)),-.37,.42)*weight);
    head.updateMatrixWorld(true);

    // Construct a wrist target in the shoulder's parent space. The arc
    // passes outside the face even for a cross-body throw.
    chest.worldToLocal(local.copy(target)).sub(shoulder.position);
    const azimuth = clamp(Math.atan2(local.x,Math.max(.04,local.z))*side,-.81,1.36)*side;
    const elevation = clamp(Math.atan2(local.y,Math.hypot(local.x,local.z)),-.63,.56);
    const reach = cast ? .967 : receive ? .92 : action==='spray' ? .925 : .895;
    ray.set(Math.sin(azimuth)*Math.cos(elevation), Math.sin(elevation),
      Math.cos(azimuth)*Math.cos(elevation));
    end.copy(ray).multiplyScalar(reach);
    if (load>0) {
      const u=throwPhase;
      const az=2.18*side*load+azimuth*u;
      const el=.26*load+elevation*u+.36*4*u*load;
      end.set(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el))
        .multiplyScalar(.72*load+reach*u);
    }
    if (take>0) end.lerp(local.set(side*.11,-.67,.42),take);

    const upper=elbow.position.length(), lower=wrist.position.length();
    const length=upper+lower;
    end.multiplyScalar(length);
    const dist=clamp(end.length(),Math.abs(upper-lower)+.0001,length*.978);
    axis.copy(end).normalize();
    bend.set(side*.77,-1,-.29);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    const mid=(upper*upper-lower*lower+dist*dist)/(2*dist);
    joint.copy(axis).multiplyScalar(mid).addScaledVector(bend,Math.sqrt(Math.max(0,upper*upper-mid*mid)));
    upperQ.setFromUnitVectors(direction.copy(elbow.position).normalize(),joint.normalize());
    direction.copy(wrist.position).normalize();
    end.copy(axis).multiplyScalar(dist).addScaledVector(joint,-upper).normalize();
    shoulder.quaternion.slerp(upperQ,weight);
    // Solve elbow flexion in the moving upper arm's frame. A world-space
    // shortest arc flips the glove when the forearm passes straight up.
    lowerQ.setFromUnitVectors(direction,end.applyQuaternion(upperQ.invert()));
    elbow.quaternion.slerp(lowerQ,weight);
    handQ.setFromEuler(wristEuler.set(.13*load-.19*follow-.12*take,
      side*(.21+.32*load-.28*take),side*(.14*load-.13*throwPhase),'YXZ'));
    wrist.quaternion.slerp(handQ,weight);
    shoulder.updateMatrixWorld(true);
  }
}

/** Restore before the normal player update. Sample the signal immediately
 * afterwards, before the prop or particles read the off-hand world position. */
export class PartnerSignal {
  readonly hand = new Vector3();
  private avatar?: Object3D;
  private handle?: HdHandle;
  private rigs: SignalRig[] = [];

  restore() {
    for (const rig of this.rigs) rig.restore();
  }

  reset() {
    this.restore();
    this.avatar = undefined;
    this.handle = undefined;
    this.rigs.length = 0;
  }

  update(hero: PlayerAdventurer, action: PartnerSignalAction, elapsed: number, target: Vector3, reduced: boolean) {
    this.restore();
    const avatar = hero.group.children.find(child=>child.name==='adventurer_asset' && child.visible);
    if (!avatar || !hero.ready) return;
    const hd = hero.hd;
    if (avatar!==this.avatar || hd!==this.handle) {
      this.avatar = avatar;
      this.handle = hd;
      const levels = hd ? hd.root.children.filter(n=>n.getObjectByName('socket_weapon')) : [avatar];
      this.rigs = levels.map(root=>new SignalRig(root,hd));
    }
    avatar.updateWorldMatrix(true,true);
    hero.group.worldToLocal(local.copy(target));
    const look = clamp(Math.atan2(local.x,Math.max(.06,local.z)),-1.5,1.5);
    for (const rig of this.rigs) rig.pose(action,elapsed,target,look,reduced);
    const active = this.rigs.find(rig=>rig.dominant) ?? this.rigs.find(rig=>rig.level.visible);
    active?.present(this.hand);
  }
}
