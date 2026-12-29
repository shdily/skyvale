import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getHdModel } from './assetRegistry';
import { acquireHd, type HdHandle } from './hdActors';
import type { HdModel } from './hdContract';
import type { CompanionRoam } from './CompanionRoam';
import type { GroundTravelController } from '../render/GroundTravelController';

export { starterPortrait } from './coarseStarterPortrait';
export type PetAction = 'attack' | 'hit' | 'startle' | 'shake';

/** A covered pet never touches the packed sculpt, including while its first pose warms up. */
export class HdPet {
  private action?: PetAction;
  private remaining = 0;
  private gliding = false;
  private flightSpeed = NaN;
  private lastClip?: string;
  private fade = 0;
  private holdFirstFrame = false;
  private readonly floor = new THREE.Vector3();

  private constructor(readonly handle: HdHandle, readonly model: HdModel) {}

  static acquire(id: string, group: THREE.Group): HdPet | undefined {
    const handle = acquireHd(id, group);
    return handle ? new HdPet(handle, getHdModel(id)!) : undefined;
  }

  get grounded() {
    return this.model.rig === 'quadruped' || this.model.rig === 'biped';
  }

  playAction(action: PetAction, seconds = .7) {
    if (!this.model.clips.includes(action)) return;
    this.action = action;
    this.remaining = seconds;
  }

  /** Root follows the local surface. The pooled skeleton handles individual paws. */
  settle(group: THREE.Group, surface: Pick<GroundTravelController, 'sampleVisualGround'>) {
    if (!group.parent) return;
    group.getWorldPosition(this.floor);
    const y = surface.sampleVisualGround(this.floor.x, this.floor.z);
    // A full-size mount can land well downhill of the rider's origin on dismount.
    const maxStep = Math.max(.62, .36 * this.model.heightM * group.scale.y);
    if (!Number.isFinite(y) || Math.abs(y - this.floor.y) > maxStep) return;
    this.floor.y = y;
    group.position.y = group.parent.worldToLocal(this.floor).y;
  }

  /** Gestures can drive the pooled handle directly, bypassing our gait cursor. */
  resumeAfterGesture() {
    this.lastClip = undefined;
  }

  private clip(roam: CompanionRoam, speed: number, flying: boolean, dt: number): string {
    const { rig, clips } = this.model;
    if (this.action && this.remaining > 0) return this.action;
    if (roam.activity === 'looking') {
      if (roam.bow > .05 && clips.includes('sniff')) return 'sniff';
      if (clips.includes('look')) return 'look';
    }
    if (rig === 'winged') {
      // Filter the controller's instantaneous pace. The two thresholds keep
      // braking near cruise speed from restarting both clips every frame.
      if (!flying) {
        this.flightSpeed = NaN;
        this.gliding = false;
      } else if (!Number.isFinite(this.flightSpeed) || !dt) {
        this.flightSpeed = speed;
        this.gliding = speed > 4;
      } else {
        this.flightSpeed += (speed-this.flightSpeed)*(1-Math.exp(-dt*9));
        if (!this.fade) this.gliding = this.flightSpeed > (this.gliding ? 3.6 : 4.4);
      }
      return this.gliding ? 'glide' : 'fly';
    }
    if (rig === 'aquatic' || rig === 'serpentine') {
      return speed > .08 || flying ? 'swim' : clips.includes('pulse') ? 'pulse' : 'idle';
    }
    if (flying) return clips.includes('glide') ? 'glide' : clips.includes('fly') ? 'fly' : 'idle';
    return speed > 3 ? 'run' : speed > .08 ? 'walk' : 'idle';
  }

  update(dt: number, reduced: boolean, roam: CompanionRoam, speed: number, flying: boolean) {
    const pace = roam.pace || speed;
    const clip = this.clip(roam, pace, flying, dt);
    const moving = clip === 'walk' || clip === 'run' || (pace > .08 &&
      (clip === 'swim' || clip === 'glide' || clip === 'fly'));
    const freeze = reduced && !moving && this.remaining <= 0;
    // HdPose blends for 125 ms. A zero delta on landing skips that blend.
    // Advance the mixer clock but keep the incoming resting pose still.
    if (clip !== this.lastClip) {
      this.lastClip = clip;
      this.fade = .125;
      this.holdFirstFrame = freeze;
    } else if (!freeze) this.holdFirstFrame = false;
    const step = freeze ? Math.min(dt, this.fade, .04) : dt;
    this.handle.update(step, clip, undefined, pace, this.holdFirstFrame ? 0 : undefined);
    this.fade = Math.max(0, this.fade - Math.min(step,.12));
    this.remaining = Math.max(0, this.remaining - dt);
  }
}

/** Only combine rigid siblings. Never include a wing, the eyes, or a named interaction anchor. */
export function joinOrnaments(parent: THREE.Group, material: THREE.Material) {
  const meshes = parent.children.filter((o): o is THREE.Mesh =>
    o instanceof THREE.Mesh && !o.name && o.material === material);
  if (meshes.length < 2) return;
  const parts = meshes.map(mesh => {
    mesh.updateMatrix();
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    if (!g.index) g.setIndex(Array.from({length: g.attributes.position.count}, (_, i) => i));
    return g;
  });
  const joined = new THREE.Mesh(mergeGeometries(parts), material);
  parent.add(joined);
  for (const mesh of meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const part of parts) part.dispose();
}

/** One double blink per cycle keeps the eyelids from moving at a fixed cadence. */
export function eyeOpening(time: number) {
  const cycle = time % 11.2;
  const d = Math.min(Math.abs(cycle - 2.76), Math.abs(cycle - 6.65),
    Math.abs(cycle - 6.97), Math.abs(cycle - 9.84));
  return .048 + .952 * THREE.MathUtils.smoothstep(d, .012, .114);
}
