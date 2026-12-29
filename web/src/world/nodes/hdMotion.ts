import * as THREE from 'three';
import type { HdGroundSampler } from './hdActors';
import type { HdModel } from './hdContract';

const airClips = new Set(['fly', 'glide', 'jump', 'fall', 'ride', 'dive', 'bank_l', 'bank_r', 'climb', 'swim']);
const walking = new Set(['walk', 'run', 'sprint']);
const oneShot = new Set(['land', 'hit', 'startle', 'purify', 'break', 'jump', 'attack', 'interact', 'pet']);

export function hasFooting(model: HdModel, clip: string): boolean {
  return model.rig !== 'aquatic' && model.rig !== 'serpentine' && !airClips.has(clip);
}

/** A single phase cursor drives both mixers, even if the clips have different durations. */
export class HdMotion {
  name = 'idle';
  phase = 0;
  readonly land: boolean;
  readonly humanoid: boolean;
  readonly compact: boolean;
  private seatDistance = Infinity;
  private readonly durations = new Map<string, number>();

  get clearingSeat() { return this.seatDistance < 1; }

  constructor(private readonly model: HdModel, animations: THREE.AnimationClip[], bind: THREE.Group) {
    this.land = model.rig === 'quadruped' || model.rig === 'biped';
    this.humanoid = model.rig === 'humanoid';
    // The land exporter pairs the legs of bipeds with a narrow, contiguous base.
    const left = model.rig === 'biped' && bind.getObjectByName('socket_sole_l');
    const right = left && bind.getObjectByName('socket_sole_r');
    this.compact = !!(left && right &&
      Math.abs(left.getWorldPosition(a).x - right.getWorldPosition(b).x) < .1 * model.heightM);
    for (const clip of animations) this.durations.set(clip.name, clip.duration);
  }

  advance(dt: number, requested: string, height: number, speed?: number, phase?: number) {
    let name = requested;
    if (!this.durations.has(name)) {
      const fallback = this.model.rig === 'winged' ? 'fly' :
        this.model.rig === 'aquatic' || this.model.rig === 'serpentine' ? 'swim' :
        airClips.has(requested) ? 'glide' : walking.has(requested) ? 'run' : 'idle';
      name = this.durations.has(fallback) ? fallback : 'idle';
    }
    const gait = walking.has(name);
    // Finish an airborne running step before selecting a slower gait.
    // A walk has no flight interval and would plant a raised foot instantly.
    const finishStep = this.humanoid && gait && walking.has(this.name) && dt > 0 && phase === undefined &&
      humanSupport(this.name) < humanSupport(name) && this.phase % .5 > humanSupport(this.name) - .045;
    if (finishStep) name = this.name;
    if (name !== this.name && gait && walking.has(this.name)) {
      if (this.humanoid) this.phase = changeGait(this.phase, this.name, name);
    } else if (name !== this.name) {
      // A foot leaving rest is already below the hip. Start at mid-stance
      // so the first push travels only the remaining half of the support arc.
      this.phase = this.humanoid && gait ? humanSupport(name) / 2 : 0;
    }
    this.name = name;
    // While still within a body length of the saddle, brace the first
    // stop with both feet before taking another unsupported step.
    if (this.humanoid) {
      if (name === 'ride') this.seatDistance = 0;
      else if (this.clearingSeat) this.seatDistance += dt * Math.abs(speed ?? 0) / Math.max(.001,height);
    }
    // Keep the real delta for LOD and pose fades. Each mixer converts this
    // shared fraction to the duration of its own clip, including its last key.
    if (name === requested && phase !== undefined && Number.isFinite(phase)) {
      this.phase = THREE.MathUtils.clamp(phase, 0, 1);
      return;
    }
    let cycles = 1 / this.durations.get(name)!;
    if (gait && speed !== undefined && Number.isFinite(speed)) {
      // Distance per full left/right pair, in body heights, shared with the rig exporters.
      const stride = this.land ? (name === 'walk' ? .42 : .66) :
        name === 'walk' ? .80 : name === 'run' ? 1.36 : 1.86;
      cycles = Math.abs(speed) / Math.max(.001, stride * height);
    }
    if (finishStep) cycles = Math.max(1.65, cycles);
    this.phase += dt * cycles;
    if (oneShot.has(name)) this.phase = Math.min(1, this.phase);
    else this.phase -= Math.floor(this.phase);
  }
}

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const tip = new THREE.Vector3(), target = new THREE.Vector3(), axis = new THREE.Vector3();
const bend = new THREE.Vector3(), joint = new THREE.Vector3(), source = new THREE.Vector3(), goal = new THREE.Vector3();
const world = new THREE.Quaternion(), delta = new THREE.Quaternion(), inverse = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
// Leave a few micrometres for matrix round-off after converting back to parent space.
const clearance = .00002;

function humanSupport(clip: string) {
  return clip === 'walk' ? .5 : clip === 'run' ? .3125 : .25;
}

// The same fraction of a walk and a sprint can represent opposite parts
// of a step. Preserve the supporting side and progress through push-off.
function changeGait(phase: number, from: string, to: string) {
  const start = phase < .5 ? 0 : .5;
  const progress = phase - start;
  const old = humanSupport(from), next = humanSupport(to);
  if (progress <= old) return start + progress / old * next;
  return (start + next + (progress - old) / (.5 - old) * (.5 - next)) % 1;
}

function pointAt(bone: THREE.Object3D, child: THREE.Object3D, destination: THREE.Vector3) {
  const origin = source.setFromMatrixPosition(bone.matrixWorld);
  goal.copy(destination).sub(origin).normalize();
  source.setFromMatrixPosition(child.matrixWorld).sub(a.setFromMatrixPosition(bone.matrixWorld)).normalize();
  delta.setFromUnitVectors(source, goal);
  bone.getWorldQuaternion(world);
  bone.parent!.getWorldQuaternion(inverse).invert();
  bone.quaternion.copy(inverse).multiply(delta).multiply(world);
  bone.updateMatrixWorld(true);
}

/** Solve a leg in world space from its real bind lengths. Undo procedural edits before
 * the next mixer sample, including repeated zero-delta samples on paused portraits. */
class Foot {
  private readonly ankle: THREE.Object3D;
  private readonly shin: THREE.Object3D;
  private readonly leg: THREE.Object3D;
  private readonly oldHip = new THREE.Quaternion();
  private readonly oldShin = new THREE.Quaternion();
  private readonly oldFoot = new THREE.Quaternion();
  private readonly oldPosition = new THREE.Vector3();
  private readonly ankleWorld = new THREE.Quaternion();
  private readonly ankleOffset = new THREE.Vector3();
  private readonly paw: boolean;
  private humanoid = false;
  private lockedTurn = false;
  private readonly anchor = new THREE.Vector3();
  private readonly stepFrom = new THREE.Vector3();
  private readonly stepRotation = new THREE.Quaternion();
  private settle = 0;
  private edited = false;
  private planted = false;
  private correcting = false;
  private phase = 0;
  private height = 0;
  private clip = '';

  constructor(private readonly sole: THREE.Object3D, private readonly right: boolean,
    private readonly rear: boolean) {
    this.paw = sole.name.startsWith('socket_paw_');
    this.ankle = sole.parent!;
    this.shin = this.ankle.parent!;
    this.leg = this.shin.parent!;
  }

  restore() {
    if (!this.edited) return;
    this.edited = false;
    this.leg.quaternion.copy(this.oldHip);
    this.shin.quaternion.copy(this.oldShin);
    this.ankle.quaternion.copy(this.oldFoot);
    this.ankle.position.copy(this.oldPosition);
  }

  sync(other?: Foot) {
    this.planted = false;
    if (!other || other.sole.name !== this.sole.name) {
      this.clip = '';
      this.settle = 0;
      return;
    }
    this.planted = other.planted;
    this.anchor.copy(other.anchor);
    this.stepFrom.copy(other.stepFrom);
    this.stepRotation.copy(other.stepRotation);
    this.settle = other.settle;
    this.ankleWorld.copy(other.ankleWorld);
    this.ankleOffset.copy(other.ankleOffset);
    this.phase = other.phase;
    this.height = other.height;
    this.clip = other.clip;
  }

  capture(floor: number) {
    // Sample lift before tilting the trunk around the terrain pivot.
    this.sole.userData.hdRawLift = tip.setFromMatrixPosition(this.sole.matrixWorld).y - floor;
  }

  private needsRecoveryStep() {
    a.setFromMatrixPosition(this.leg.matrixWorld);
    b.setFromMatrixPosition(this.shin.matrixWorld);
    c.setFromMatrixPosition(this.ankle.matrixWorld);
    target.copy(this.anchor).add(this.ankleOffset);
    // Keep roughly half a leg of vertical reach as the running pose folds into idle.
    const reach = a.distanceTo(b) + b.distanceTo(c);
    return Math.hypot(a.x - target.x, a.z - target.z) > .85 * reach;
  }

  plan(motion: HdMotion, sample: HdGroundSampler | undefined, height: number, floor: number,
    holdIdle: boolean, dt: number, turning: boolean, braking: boolean) {
    this.correcting = false;
    this.humanoid = motion.humanoid;
    const meta = this.sole.userData;
    meta.hdStance = meta.hdGroundY = meta.hdStretch = undefined;
    if (!sample) {
      this.planted = false;
      this.settle = 0;
      this.clip = '';
      meta.hdClip = meta.hdPhase = meta.hdHeightM = meta.hdRawLift = undefined;
      return;
    }
    tip.setFromMatrixPosition(this.sole.matrixWorld);
    const rearOffset = this.rear ? (motion.name === 'run' ? .5 : .25) : 0;
    const phase = motion.compact ? motion.phase : (motion.phase + (this.right ? .5 : 0) + rearOffset) % 1;
    // Record the pre-IK decision on the actual sole, independent of its proxy and final pose.
    const resized = this.paw && Math.abs(height - this.height) > .15 * height;
    this.height = height;
    meta.hdClip = motion.name;
    meta.hdPhase = phase;
    meta.hdHeightM = height;
    // Match rig_land.py and rig_humanoid.py. A low swinging paw is not a planted paw.
    const gait = walking.has(motion.name);
    const support = motion.compact ? (motion.name === 'walk' ? .4375 : .3125) :
      motion.land ? (motion.name === 'walk' ? .625 : .4375) :
      humanSupport(motion.name);
    let stance = !gait || phase <= support;
    const ground = sample(tip.x, tip.z);
    if (Number.isFinite(ground)) {
      meta.hdStance = stance;
      meta.hdGroundY = ground;
    }
    if (!Number.isFinite(ground) || Math.abs(ground - floor) > height * .6) {
      this.planted = false;
      return;
    }
    // Complete the swing on braking, transfer weight to it, then bring
    // the original support foot back under the hip. Holding both takeoff
    // anchors indefinitely would leave the traveller in a split at rest.
    // Finish the recovery within the 125 ms blend before reduced motion freezes idle.
    const settleTime = this.paw ? .12 : .14;
    let step = 0;
    if (this.humanoid || this.paw) {
      if (gait || !holdIdle) this.settle = 0;
      else {
        const recover = this.paw && !resized && walking.has(this.clip) && this.needsRecoveryStep();
        const pivot = this.humanoid && turning && this.planted && this.settle === 0 &&
          motion.name === 'idle' && this.clip === 'idle' &&
          (Math.hypot(this.anchor.x - tip.x, this.anchor.z - tip.z) > .045 * height ||
            this.ankleWorld.angleTo(this.ankle.getWorldQuaternion(world)) > .46);
        // A hard halt (for example after dismount) requires both feet now.
        if ((braking && walking.has(this.clip)) || pivot || recover) {
          this.stepFrom.copy(this.anchor);
          this.stepRotation.copy(this.ankleWorld);
          this.settle = !recover && (pivot ? this.right : this.planted) ? 2 * settleTime : settleTime;
        }
        if (this.settle > 0) {
          this.settle = Math.max(0, this.settle - dt);
          if (this.settle < settleTime) {
            step = THREE.MathUtils.smoothstep(this.settle, 0, settleTime);
            stance = step === 0;
            meta.hdStance = stance;
          }
        }
      }
    }
    // A braking crossfade moves the authored paw even after travel stops.
    // Keep the first planted world point until lift-off or a new placement.
    const sameClip = this.clip === motion.name;
    const keep = this.humanoid ? (gait ? !sameClip || phase >= this.phase : holdIdle) :
      sameClip ? (gait ? phase >= this.phase : holdIdle) :
      this.paw && (gait || holdIdle) && (walking.has(this.clip) || this.clip === 'idle');
    const continuing = this.planted && stance && keep && !resized &&
      this.anchor.distanceToSquared(tip) <= height * height;
    if (!continuing) this.anchor.copy(tip);
    if (step) this.anchor.lerp(this.stepFrom, step);
    // A point constraint alone lets the paw spin about its socket on turns.
    // Preserve the whole pad's touchdown orientation through the stance,
    // including when the other LOD takes over midway through a stride.
    this.lockedTurn = (this.paw || this.humanoid) && (stance || meta.hdRawLift < .008 * height);
    this.ankleOffset.setFromMatrixPosition(this.ankle.matrixWorld).sub(tip);
    this.ankle.getWorldQuaternion(world);
    if (!this.lockedTurn || !continuing) this.ankleWorld.copy(world);
    if (this.lockedTurn) {
      if (!continuing) {
        // Fit the local grade on approach and at touchdown, then retain
        // that orientation. The slope under the trunk can be different.
        const span = .016 * height;
        const dx = ground - sample(tip.x + span, tip.z);
        const dz = ground - sample(tip.x, tip.z + span);
        if (Math.hypot(dx, dz) < span) {
          source.copy(up).applyQuaternion(world);
          goal.set(dx, span, dz).normalize();
          this.ankleWorld.premultiply(delta.setFromUnitVectors(source, goal));
        }
      }
      if (step) this.ankleWorld.slerp(this.stepRotation, step);
      this.ankleOffset.applyQuaternion(inverse.copy(world).invert()).applyQuaternion(this.ankleWorld);
    }
    this.planted = stance;
    this.phase = phase;
    this.clip = motion.name;
    const y = continuing || step ? sample(this.anchor.x, this.anchor.z) : ground;
    if (!Number.isFinite(y)) { this.planted = false; return; }
    meta.hdGroundY = y;
    // Keep the curved edge of a finite-width pad off a convex slope
    // just before touchdown, without turning a swing into a planted foot.
    const lift = stance ? 0 : step ? Math.max(0, this.anchor.y - y) + .022 * height * Math.sin(Math.PI * step) :
      Math.max(this.paw ? .00025 : 0, meta.hdRawLift);
    this.anchor.y = y + clearance + lift;
    this.correcting = true;
  }

  /** Vertical hip correction required to reach the locked ground target with the authored segments. */
  drop() {
    if (!this.correcting) return 0;
    a.setFromMatrixPosition(this.leg.matrixWorld);
    b.setFromMatrixPosition(this.shin.matrixWorld);
    c.setFromMatrixPosition(this.ankle.matrixWorld);
    target.copy(this.anchor).add(this.ankleOffset);
    const length = a.distanceTo(b) + b.distanceTo(c);
    const dx = a.x - target.x, dz = a.z - target.z;
    return a.y - target.y - Math.sqrt(Math.max(0, length*length - dx*dx - dz*dz));
  }

  solve() {
    if (!this.correcting) return;
    tip.setFromMatrixPosition(this.sole.matrixWorld);
    if (!this.lockedTurn && tip.distanceToSquared(this.anchor) < 1e-18) return;
    this.oldHip.copy(this.leg.quaternion);
    this.oldShin.copy(this.shin.quaternion);
    this.oldFoot.copy(this.ankle.quaternion);
    this.oldPosition.copy(this.ankle.position);
    this.edited = true;
    a.setFromMatrixPosition(this.leg.matrixWorld);
    b.setFromMatrixPosition(this.shin.matrixWorld);
    c.setFromMatrixPosition(this.ankle.matrixWorld);
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    target.copy(this.anchor).add(this.ankleOffset);
    axis.subVectors(target, a);
    const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(l1-l2)+1e-6, l1+l2-1e-6);
    if (l1 > .0001 && l2 > .0001 && distance > 1e-6) {
      axis.normalize();
      bend.subVectors(b, a);
      bend.addScaledVector(axis, -bend.dot(axis));
      // The human rig uses a forward knee pole. Projecting an almost
      // straight baked knee after changing its target can reverse its bend.
      if (this.humanoid || bend.lengthSq() < 1e-8) {
        bend.set(0, 0, 1).transformDirection(this.leg.parent!.matrixWorld);
        bend.addScaledVector(axis, -bend.dot(axis));
      }
      const along = (l1*l1-l2*l2+distance*distance)/(2*distance);
      joint.copy(a).addScaledVector(axis, along).addScaledVector(bend.normalize(), Math.sqrt(Math.max(0,l1*l1-along*along)));
      pointAt(this.leg, this.shin, joint);
      pointAt(this.shin, this.ankle, target);
      this.shin.getWorldQuaternion(inverse).invert();
      this.ankle.quaternion.copy(inverse).multiply(this.ankleWorld);
    }
    // Resolve the remaining error in shin space, after any body correction.
    this.shin.worldToLocal(target);
    this.sole.userData.hdStretch = this.ankle.position.distanceTo(target) /
      Math.max(.0001, this.ankle.position.length());
    this.ankle.position.copy(target);
    this.ankle.updateMatrixWorld(true);
  }
}

export class HdPose {
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private readonly feet: Foot[] = [];
  private readonly body?: THREE.Object3D;
  private readonly restPosition = new THREE.Vector3();
  private readonly restRotation = new THREE.Quaternion();
  private editedBody = false;
  private readonly mountHead?: { bone: THREE.Object3D; rotation: THREE.Quaternion; applied: boolean };
  private mounted = false;
  private lastX = NaN;
  private lastZ = NaN;
  private lastYaw = NaN;
  private travelling = false;
  private current?: THREE.AnimationAction;
  private last?: THREE.AnimationAction;
  private mix = 1;

  constructor(readonly scene: THREE.Group, animations: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(scene);
    this.body = scene.getObjectByName('body') ?? scene.getObjectByName('hips');
    const head = scene.getObjectByName('socket_saddle') && scene.getObjectByName('head');
    if (head) this.mountHead = { bone: head, rotation: new THREE.Quaternion(), applied: false };
    for (const clip of animations) this.clips.set(clip.name, clip);
    for (const side of ['l', 'r', 'fl', 'fr', 'bl', 'br']) {
      const four = side.length === 2;
      const sole = scene.getObjectByName((four ? 'socket_paw_' : 'socket_sole_') + side);
      // Community packs may omit intermediate quadruped shin bones.
      if (sole?.parent?.parent?.parent?.parent &&
        sole.parent.parent.name === 'shin_' + side) {
        this.feet.push(new Foot(sole, side.endsWith('r'), side.startsWith('b')));
      }
    }
  }

  /** Resume an invisible level in the same crossfade, even if it missed several actions. */
  sync(other: HdPose) {
    this.restore();
    this.mixer.stopAllAction();
    for (let i = 0; i < this.feet.length; ++i) this.feet[i].sync(other.feet[i]);
    this.lastX = other.lastX;
    this.lastZ = other.lastZ;
    this.lastYaw = other.lastYaw;
    this.travelling = other.travelling;
    this.mounted = other.mounted;
    this.mix = other.mix;
    this.last = this.match(other.last);
    this.current = this.match(other.current);
  }

  private match(from?: THREE.AnimationAction) {
    if (!from) return;
    const clip = this.clips.get(from.getClip().name)!;
    const action = this.mixer.clipAction(clip).reset().play();
    action.time = from.time * clip.duration / from.getClip().duration;
    return action;
  }

  private restore() {
    // The mixer can skip identical samples, including a paused riding pose.
    const head = this.mountHead;
    if (head?.applied) {
      head.bone.quaternion.copy(head.rotation);
      head.applied = false;
    }
    if (this.editedBody && this.body) {
      this.body.position.copy(this.restPosition);
      this.body.quaternion.copy(this.restRotation);
      this.editedBody = false;
    }
    for (const foot of this.feet) foot.restore();
  }

  sample(motion: HdMotion, dt: number, ground?: HdGroundSampler, height = 1, floor = 0, slope?: THREE.Vector3) {
    this.restore();
    if (this.current?.getClip().name !== motion.name) {
      this.last?.stop();
      this.last = this.current;
      this.current = this.mixer.clipAction(this.clips.get(motion.name)!).reset().play();
      // The seat constraint starts or ends now. A standing-to-seated
      // crossfade under that constraint drives the knees through the saddle.
      const switchSeat = motion.name === 'ride' || this.last?.getClip().name === 'ride';
      this.mix = this.last && dt > 0 && !switchSeat ? 0 : 1;
    }
    this.mix = Math.min(1, this.mix + dt * 8);
    const weight = this.mix * this.mix * (3 - 2 * this.mix);
    if (this.last) {
      if (this.mix >= 1) { this.last.stop(); this.last = undefined; }
      else {
        // Keep both legs in phase while changing gait at speed.
        if (motion.humanoid && walking.has(motion.name) && walking.has(this.last.getClip().name)) {
          this.last.time = changeGait(motion.phase, motion.name, this.last.getClip().name) * this.last.getClip().duration;
        }
        this.last.setEffectiveWeight(1 - weight);
      }
    }
    const current = this.current;
    current.time = motion.phase * current.getClip().duration;
    current.setEffectiveWeight(weight);
    this.mixer.update(0);
    const mounted = this.scene.parent?.userData.hdMounted === true;
    if (mounted !== this.mounted) {
      // The mount moves between follow and saddle offsets in one frame.
      // Release the old world anchors even if the gait and size are unchanged.
      for (const foot of this.feet) foot.sync();
      this.mounted = mounted;
    }
    // Leave room in front of the rider without moving the saddle or paws.
    const head = this.mountHead;
    if (head && mounted) {
      head.rotation.copy(head.bone.quaternion);
      head.bone.rotateX(.26);
      head.applied = true;
    }
    this.scene.updateMatrixWorld(true);
    if (!this.feet.length) return;
    const origin = this.scene.matrixWorld.elements;
    const four = this.feet.length === 4;
    // Braking below the gait cutoff still advances the controller. Allow
    // that tail and the small turn of a forward saddle without losing grip.
    const travel = Math.hypot(origin[12] - this.lastX, origin[14] - this.lastZ);
    const yaw = motion.humanoid ? Math.atan2(origin[8], origin[10]) : 0;
    const turning = Math.abs(yaw - this.lastYaw) > 1e-6;
    this.lastYaw = yaw;
    const holdIdle = motion.humanoid ? travel <= .08 * dt + .001 * height :
      four && motion.name === 'idle' && travel <= .08 * dt + .01 * height;
    this.lastX = origin[12];
    this.lastZ = origin[14];
    // A saddle sits forward of its controller. On a grade the floor at
    // that point differs from the origin, while authored toe lift does not.
    if (ground) for (const foot of this.feet) foot.capture(four ? origin[13] : floor);
    const body = this.body;
    if (ground && body && body.parent) {
      this.editedBody = true;
      this.restPosition.copy(body.position);
      this.restRotation.copy(body.quaternion);
      if (slope && motion.land && four) {
        // Rotate about the ground origin, so the projected paws remain within
        // reach of the hips even on a steep cross-slope.
        delta.setFromUnitVectors(up, slope);
        body.position.applyQuaternion(delta);
        body.quaternion.premultiply(delta);
        body.updateMatrixWorld(true);
      }
    }
    // Portrait and arena clips can run in place without transferring weight.
    const braking = this.travelling && !motion.clearingSeat;
    this.travelling = motion.humanoid && travel > 1e-7;
    for (const foot of this.feet) foot.plan(motion, ground, height, floor, holdIdle, dt, turning, braking);
    if (!ground) return;
    if (body && body.parent) {
      let descent = 0;
      for (const foot of this.feet) descent = Math.max(descent, foot.drop());
      if (descent > 0) {
        target.setFromMatrixPosition(body.matrixWorld);
        target.y -= Math.min(.14 * height, descent);
        body.position.copy(body.parent.worldToLocal(target));
        body.updateMatrixWorld(true);
      }
    }
    for (const foot of this.feet) foot.solve();
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.scene);
  }
}
