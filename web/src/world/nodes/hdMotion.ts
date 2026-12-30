import * as THREE from 'three';
import type { HdGroundSampler } from './hdActors';
import type { HdModel } from './hdContract';
import { HdAirPose } from './hdAirPose';

const airClips = new Set(['fly', 'glide', 'jump', 'fall', 'ride', 'dive', 'bank_l', 'bank_r', 'climb', 'swim']);
const walking = new Set(['walk', 'run', 'sprint']);
const oneShot = new Set(['land', 'hit', 'startle', 'purify', 'break', 'jump', 'attack', 'interact', 'pet']);
const braced = new Set(['idle', 'attack', 'charge', 'hit', 'break']);

export function hasFooting(model: HdModel, clip: string): boolean {
  return model.rig !== 'aquatic' && model.rig !== 'serpentine' && !airClips.has(clip);
}

/** Sample the secondary movement once per animal, before either LOD is
 * posed. The lungs and trailing joints keep their own time when a hit
 * interrupts an attack, while push-off and contact follow the clip. */
class CreatureMovement {
  pitch = 0;
  roll = 0;
  turn = 0;
  head = 0;
  trail = 0;
  private clock = 0;
  private follow = 0;

  constructor(private readonly land: boolean) {}

  advance(dt: number, name: string, phase: number) {
    if (!(dt > 0)) return;
    this.clock += dt;
    const gait = walking.has(name);
    const beat = phase * Math.PI * 2;
    const rest = name === 'idle' || gait || name === 'swim' || name === 'fly' || name === 'glide';
    const breath = rest ? Math.sin(this.clock * 2.72) : 0;
    const step = gait ? Math.sin(beat) : 0;
    const push = gait ? Math.sin(beat * 2) : 0;
    const wave = name === 'swim' ? Math.sin(beat) : 0;
    const load = name === 'charge' ? THREE.MathUtils.smoothstep(phase, 0, .87) :
      name === 'attack' && phase < .46 ? Math.sin(Math.PI * phase / .46) : 0;
    const strike = name === 'attack' ? 1 - THREE.MathUtils.smoothstep(Math.abs(phase - .48), 0, .29) : 0;
    const hit = name === 'hit' ? 1 - THREE.MathUtils.smoothstep(Math.abs(phase - .18), 0, .51) : 0;
    const fall = name === 'break' ? THREE.MathUtils.smoothstep(phase, 0, .64) : 0;
    const drive = strike - .66 * load - hit;
    // A grounded trunk has to stay within leg reach on a cross slope.
    const lift = this.land ? .054 : .152;
    const gain = -Math.expm1(-dt * (name === 'hit' ? 42 : 27));
    this.pitch += gain * (lift * drive + .014 * breath + .023 * push + .048 * fall - this.pitch);
    this.roll += gain * (.032 * step + .042 * wave + .048 * hit + .036 * fall - this.roll);
    this.turn += gain * (.026 * step + .061 * wave + .045 * load - .056 * strike - this.turn);
    this.head += gain * (.095 * drive - .018 * breath - .027 * push - this.head);
    // Follow-through lags the spine, with a softer return after impact.
    this.follow += -Math.expm1(-dt * 12) * (drive + .35 * step + .55 * wave - this.follow);
    this.trail += -Math.expm1(-dt * 16) * (.24 * this.follow + .025 * breath - this.trail);
  }
}

/** A single phase cursor drives both mixers, even if the clips have different durations. */
export class HdMotion {
  name = 'idle';
  phase = 0;
  readonly land: boolean;
  readonly humanoid: boolean;
  readonly compact: boolean;
  readonly creature?: CreatureMovement;
  private seatDistance = Infinity;
  private deferredGait?: string;
  private readonly durations = new Map<string, number>();

  get clearingSeat() { return this.seatDistance < 1; }

  constructor(private readonly model: HdModel, animations: THREE.AnimationClip[], bind: THREE.Group) {
    this.land = model.rig === 'quadruped' || model.rig === 'biped';
    this.humanoid = model.rig === 'humanoid';
    if (!this.humanoid && model.kind !== 'sky' && model.kind !== 'npc') this.creature = new CreatureMovement(this.land);
    // The land exporter pairs the legs of bipeds with a narrow, contiguous base.
    const left = model.rig === 'biped' && bind.getObjectByName('socket_sole_l');
    const right = left && bind.getObjectByName('socket_sole_r');
    this.compact = !!(left && right &&
      Math.abs(left.getWorldPosition(a).x - right.getWorldPosition(b).x) < .1 * model.heightM);
    for (const clip of animations) this.durations.set(clip.name, clip.duration);
  }

  advance(dt: number, requested: string, height: number, speed?: number, phase?: number) {
    // The last advance may have crossed the end of a suspended step. A
    // paused redraw must keep that sample until the next real tick. A new
    // clip or an explicit preview cursor still takes effect immediately.
    if (dt === 0 && phase === undefined && requested === this.deferredGait) return;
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
    this.deferredGait = finishStep ? requested : undefined;
    if (finishStep) name = this.name;
    if (name !== this.name && gait && walking.has(this.name)) {
      if (this.humanoid) this.phase = changeGait(this.phase, this.name, name);
    } else if (name !== this.name) {
      // A foot leaving rest is already below the hip. Start at mid-stance
      // so the first push travels only the remaining half of the support arc.
      this.phase = this.humanoid && gait ? humanSupport(name) / 2 :
        this.model.rig === 'quadruped' && name === 'walk' ? .375 : 0;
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
      this.creature?.advance(dt, name, this.phase);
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
    this.creature?.advance(dt, name, this.phase);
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

// Horizontal component exported by rig_land. Fore and rear legs have
// different offsets when blending between the lateral walk and diagonal run.
function pawReach(phase:number, run:boolean) {
  const support = run ? .4375 : .625;
  return (support*.5 - phase + THREE.MathUtils.smoothstep(phase,support,1)) * (run ? .66 : .42);
}

/** All feet of one pose share these measurements. Reuse the frame on
 * every sample, including each LOD's independent crossfade. */
class FootFrame {
  dt = 0;
  height = 1;
  floor = 0;
  turning = false;
  braking = false;
  holdIdle = false;
  redirected = false;
  private strideX = 0;
  private strideZ = 0;
  private forwardX = 0;
  private forwardZ = 0;
  private otherGait = 0;

  // The rig bakes a forward stride. A companion beside a turning owner
  // often sidesteps or backs up. Measure the difference once for all paws.
  redirect(dx: number, dz: number, travel: number, yaw: number, fading: readonly THREE.AnimationAction[]) {
    this.forwardX = Math.sin(yaw);
    this.forwardZ = Math.cos(yaw);
    this.strideX = dx / travel - this.forwardX;
    this.strideZ = dz / travel - this.forwardZ;
    this.otherGait = 0;
    for (const action of fading) {
      if (walking.has(action.getClip().name)) this.otherGait += action.getEffectiveWeight();
    }
    // A turn can match the direction of travel exactly for one frame.
    // Keep the same two-sided paw support throughout the arc.
    this.redirected = this.turning || !!(this.strideX || this.strideZ || this.otherGait);
  }

  adjustPaw(anchor: THREE.Vector3, phase: number, run: boolean, rear: boolean) {
    const reach = pawReach(phase, run) * this.height;
    // At touchdown, the previous gait can still be swinging. Subtract
    // its weighted reach so the new pad lands in the correct place.
    const otherPhase = rear ? (phase + (run ? .75 : .25)) % 1 : phase;
    const offset = this.otherGait ? (reach - pawReach(otherPhase, !run) * this.height) * this.otherGait : 0;
    anchor.x += reach * this.strideX + offset * this.forwardX;
    anchor.z += reach * this.strideZ + offset * this.forwardZ;
  }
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
  private turnStep = false;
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
    this.turnStep = false;
    if (!other || other.sole.name !== this.sole.name) {
      this.clip = '';
      this.settle = 0;
      return;
    }
    this.planted = other.planted;
    this.turnStep = other.turnStep;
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

  plan(motion: HdMotion, sample: HdGroundSampler | undefined, frame: FootFrame) {
    const {height, floor, holdIdle, dt, turning, braking} = frame;
    this.correcting = false;
    this.humanoid = motion.humanoid;
    const meta = this.sole.userData;
    meta.hdStance = meta.hdGroundY = meta.hdStretch = undefined;
    if (!sample) {
      this.planted = false;
      this.turnStep = false;
      this.settle = 0;
      this.clip = '';
      meta.hdClip = meta.hdPhase = meta.hdHeightM = meta.hdRawLift = undefined;
      return;
    }
    tip.setFromMatrixPosition(this.sole.matrixWorld);
    const rearOffset = this.rear ? (motion.name === 'run' ? .5 : .25) : 0;
    const phase = motion.compact ? motion.phase : (motion.phase + (this.right ? .5 : 0) + rearOffset) % 1;
    // Record the pre-IK decision on the actual sole, independent of its proxy and final pose.
    const resized = motion.land && Math.abs(height - this.height) > .15 * height;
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
    let ground = sample(tip.x, tip.z);
    if (Number.isFinite(ground)) {
      meta.hdStance = stance;
      meta.hdGroundY = ground;
    }
    if (!Number.isFinite(ground) || Math.abs(ground - floor) > height * .6) {
      this.planted = false;
      this.turnStep = false;
      return;
    }
    // Complete the swing on braking, transfer weight to it, then bring
    // the original support foot back under the hip. Holding both takeoff
    // anchors indefinitely would leave the traveller in a split at rest.
    const biped = motion.land && !this.paw;
    const settleTime = this.humanoid ? .14 : .12;
    let step = 0;
    if (this.humanoid || motion.land) {
      if (gait || !holdIdle) this.settle = 0;
      else {
        const recover = this.paw && !resized && walking.has(this.clip) && this.needsRecoveryStep();
        const pivot = this.humanoid && turning && this.planted && this.settle === 0 &&
          motion.name === 'idle' && this.clip === 'idle' &&
          (Math.hypot(this.anchor.x - tip.x, this.anchor.z - tip.z) > .045 * height ||
            this.ankleWorld.angleTo(this.ankle.getWorldQuaternion(world)) > .46);
        // A two-legged walker can stop in double support. The newer
        // contact carries the weight while the trailing foot steps in.
        // A hopping rig lands both soles together.
        const brake = biped && !resized && walking.has(this.clip) && motion.name === 'idle';
        if (brake || (braking && walking.has(this.clip)) || pivot || recover) {
          this.stepFrom.copy(this.anchor);
          this.stepRotation.copy(this.ankleWorld);
          const second = brake ? !motion.compact && this.planted && this.phase < .5 :
            !recover && (pivot ? this.right : this.planted);
          this.settle = second ? 2 * settleTime : settleTime;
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
    const sameClip = this.clip === motion.name;
    // A full stick reversal can turn the hips through half a circle before
    // toe-off. Release the boot at 60 degrees of twist and allow at least
    // 150 ms for a half turn. Relocations start on the new footing.
    const stride = this.humanoid && gait && walking.has(this.clip) && (dt > 0 || sameClip) &&
      this.anchor.distanceToSquared(tip) <= height * height;
    this.ankle.getWorldQuaternion(world);
    const turnAngle = stride ? this.ankleWorld.angleTo(world) : 0;
    const turnLimit = Math.PI * dt / .15;
    this.turnStep = stride && stance && (!sameClip || phase >= this.phase) &&
      (this.turnStep ? turnAngle > turnLimit : this.planted && turning && turnAngle > Math.PI / 3);
    if (this.turnStep) meta.hdStance = stance = false;
    // A braking crossfade moves the authored paw even after travel stops.
    // Keep the first planted world point until lift-off or a new placement.
    const brace = motion.land && holdIdle &&
      (braced.has(this.clip) || (biped && this.settle > 0 && walking.has(this.clip)));
    const keep = this.humanoid ? (gait ? !sameClip || phase >= this.phase : holdIdle) : brace ? true :
      sameClip ? (gait ? phase >= this.phase : holdIdle) :
      this.paw && (gait || holdIdle) && (walking.has(this.clip) || this.clip === 'idle');
    const continuing = this.planted && stance && keep && !resized &&
      this.anchor.distanceToSquared(tip) <= height * height &&
      // A braced animal can follow a small recoil. Release on a pivot or
      // relocation instead of stretching the old leg through the body.
      (!brace || !turning || Math.hypot(this.anchor.x-tip.x,this.anchor.z-tip.z) < .09*height);
    const turningBoot = !continuing && turnAngle > turnLimit;
    if (!continuing) {
      // Limit the sweep in world space too. At walking speed the root
      // can spin nearly in place while a fully extended boot traces an arc.
      const reach = turningBoot ? Math.hypot(tip.x - this.anchor.x, tip.z - this.anchor.z) : 0;
      const travel = height * 6.5 * dt;
      if (reach > travel) {
        this.anchor.lerp(tip, travel / reach);
        const landing = sample(this.anchor.x, this.anchor.z);
        if (Number.isFinite(landing) && Math.abs(landing - floor) <= height * .6) ground = landing;
        else this.anchor.copy(tip);
      } else this.anchor.copy(tip);
      // Preserve the authored lift and every planted world anchor.
      if (this.paw && gait && frame.redirected) frame.adjustPaw(this.anchor, phase, motion.name === 'run', this.rear);
    }
    if (step) this.anchor.lerp(this.stepFrom, step);
    // A point constraint alone lets the paw spin about its socket on turns.
    // Preserve the whole pad's touchdown orientation through the stance,
    // including when the other LOD takes over midway through a stride.
    this.lockedTurn = (this.paw || this.humanoid) && (stance || meta.hdRawLift < .008 * height);
    this.ankleOffset.setFromMatrixPosition(this.ankle.matrixWorld).sub(tip);
    if (turningBoot) this.ankleWorld.slerp(world, turnLimit / turnAngle);
    else if (!this.lockedTurn || !continuing) this.ankleWorld.copy(world);
    if (this.lockedTurn) {
      if (!continuing) {
        // A blended stride can land well away from the authored tip.
        // Fit the grade at the actual contact and retain it through stance.
        // At a triangle edge, fit a turning paw to the width of its pad
        // instead of the steepness at the socket alone.
        const care = this.paw && (motion.name === 'look' || motion.name === 'sniff' || motion.name === 'startle');
        const centered = frame.redirected || care;
        const span = centered ? Math.max(.016 * height, .75 * this.ankleOffset.length()) : .016 * height;
        const {x, z} = frame.redirected || turningBoot ? this.anchor : tip;
        const east = sample(x + span, z), north = sample(x, z + span);
        // A backstep can put the entire pad on the negative side of the
        // socket. Use a centred normal there, without extra mounted probes.
        let dx = centered ? .5 * (sample(x - span, z) - east) : ground - east;
        let dz = centered ? .5 * (sample(x, z - span) - north) : ground - north;
        if (care) {
          // The socket is near the toes. As the visitor turns to the hand,
          // fit the longer heel as well, retaining some toe-side support
          // across a concave crease. The planted socket stays fixed.
          goal.set(0, 0, -1).applyQuaternion(world);
          goal.y = 0;
          goal.normalize();
          const heel = ground - sample(x + span * goal.x, z + span * goal.z);
          const correction = (heel - dx * goal.x - dz * goal.z) * (2 / 3);
          dx += correction * goal.x;
          dz += correction * goal.z;
        }
        if (Math.hypot(dx, dz) < span) {
          source.copy(up).applyQuaternion(this.ankleWorld);
          goal.set(dx, span, dz).normalize();
          this.ankleWorld.premultiply(delta.setFromUnitVectors(source, goal));
        }
      }
      if (step) this.ankleWorld.slerp(this.stepRotation, step);
    }
    if (turningBoot) this.lockedTurn = true;
    if (this.lockedTurn) {
      this.ankleOffset.applyQuaternion(inverse.copy(world).invert()).applyQuaternion(this.ankleWorld);
    }
    this.planted = stance;
    this.phase = phase;
    this.clip = motion.name;
    const y = continuing || step || frame.redirected ? sample(this.anchor.x, this.anchor.z) : ground;
    if (!Number.isFinite(y)) { this.planted = false; return; }
    meta.hdGroundY = y;
    // Keep the curved edge of a finite-width pad off a convex slope
    // just before touchdown, without turning a swing into a planted foot.
    const lift = stance ? 0 : step ? Math.max(0, this.anchor.y - y) + .022 * height * Math.sin(Math.PI * step) :
      Math.max(this.turnStep ? .025 * height : this.paw ? .00025 : 0, meta.hdRawLift);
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

const localTurn = new THREE.Euler();

// A tail bone can clear a slope while the fur below it is already buried.
// Keep the lowest bind vertex on each side of both segments. Instances of
// the same detail mesh share indices, never animated positions or bones.
const tailSamples = new WeakMap<THREE.BufferGeometry, number[]>();
function tailSupport(mesh: THREE.SkinnedMesh) {
  const { geometry, skeleton } = mesh;
  const base = skeleton.getBoneByName('tail'), end = skeleton.getBoneByName('tail_tip');
  if (!base?.parent || end?.parent !== base) return;
  let samples = tailSamples.get(geometry);
  if (!samples) {
    const root = skeleton.bones.indexOf(base), tip = skeleton.bones.indexOf(end);
    const { position, skinIndex } = geometry.attributes;
    const low = [Infinity, Infinity, Infinity, Infinity], indices: number[] = [];
    for (let i = 0; i < position.count; ++i) {
      const bone = skinIndex.getX(i);
      if (bone !== root && bone !== tip) continue;
      a.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      const slot = (bone === root ? 0 : 2) + Number(a.x > 0);
      if (a.y < low[slot]) { low[slot] = a.y; indices[slot] = i; }
    }
    samples = indices.filter(Number.isInteger);
    tailSamples.set(geometry, samples);
  }
  if (samples.length) return { base, end, mesh, samples };
}

/** Bind once per skeleton. Restore the mixer's exact sample before the next
 * update, even if it skips writing unchanged tracks on a paused frame. */
class CreatureJoints {
  private readonly joints: { bone: THREE.Object3D; rest: THREE.Quaternion; role: string; sign: number }[] = [];
  private tail?: ReturnType<typeof tailSupport>;
  private applied = false;

  constructor(scene: THREE.Group, four: boolean) {
    scene.traverse(bone => {
      if (four && !this.tail && bone instanceof THREE.SkinnedMesh) this.tail = tailSupport(bone);
      const match = /^(neck|head|ear|tail|tail_tip|fin_tip|wing_tip|feeler)(?:_([lr]))?$/.exec(bone.name);
      if (match) this.joints.push({ bone, rest:new THREE.Quaternion(), role:match[1], sign:match[2] === 'r' ? -1 : 1 });
    });
  }

  /** After paw IK has lowered the trunk, pitch only the tail about its
   * root. Follow the grade at the skinned points, then ease back into
   * the authored stroke. restore() removes this rotation on every tick. */
  clearTail(sample: HdGroundSampler, normal: THREE.Vector3, height: number, previous: number, dt: number) {
    if (!this.tail) return 0;
    const { base, end, mesh, samples } = this.tail;
    a.setFromMatrixPosition(base.matrixWorld);
    b.setFromMatrixPosition(end.matrixWorld).sub(a).projectOnPlane(normal).normalize();
    if (b.lengthSq() === 0) return 0;
    let angle = previous * Math.exp(-18 * dt);
    // Soften the approach over a paw's width. On contact the rise must
    // still cover the whole deficit, with a narrow margin for blended fur.
    const ease = height * .09;
    for (const i of samples) {
      mesh.getVertexPosition(i, c).applyMatrix4(mesh.matrixWorld);
      const gap = (c.y - sample(c.x, c.z)) * normal.y;
      const needed = .012 * height - gap;
      if (!(needed > -ease) || needed > height * .6) continue;
      const rise = needed > ease ? needed : (needed + ease) ** 2 / (4 * ease);
      c.sub(a);
      const reach = c.dot(b), drop = c.dot(normal);
      if (reach < height * .025) continue;
      // Rotation through t raises the point to drop*cos(t) + reach*sin(t).
      const sine = Math.min(1, (drop + rise) / Math.hypot(reach, drop));
      angle = Math.max(angle, Math.asin(sine) - Math.atan2(drop, reach));
    }
    if (angle < 1e-5) return 0;
    angle = Math.min(.72, angle);
    axis.crossVectors(b, normal).applyQuaternion(base.parent!.getWorldQuaternion(inverse).invert());
    base.quaternion.premultiply(delta.setFromAxisAngle(axis, angle));
    base.updateMatrixWorld(true);
    return angle;
  }

  restore() {
    if (!this.applied) return;
    for (const j of this.joints) j.bone.quaternion.copy(j.rest);
    this.applied = false;
  }

  pose(m: CreatureMovement) {
    this.applied = true;
    for (const j of this.joints) {
      const { bone, role, sign } = j;
      j.rest.copy(bone.quaternion);
      switch (role) {
        case 'head': localTurn.set(m.head, -.6*m.turn, -.58*m.roll); break;
        case 'neck': localTurn.set(.45*m.head, -.2*m.turn, -.22*m.roll); break;
        case 'tail': localTurn.set(-.47*m.trail, -1.5*m.turn, 0); break;
        case 'tail_tip': localTurn.set(-.7*m.trail, -.6*m.trail, 0); break;
        case 'ear': case 'feeler': localTurn.set(-m.trail, 0, sign*.32*m.trail); break;
        default: localTurn.set(0, sign*.36*m.trail, -sign*.87*m.trail);
      }
      bone.quaternion.multiply(delta.setFromEuler(localTurn));
    }
  }
}

export class HdPose {
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private readonly feet: Foot[] = [];
  private readonly footFrame = new FootFrame();
  private readonly body?: THREE.Object3D;
  private readonly restPosition = new THREE.Vector3();
  private readonly restRotation = new THREE.Quaternion();
  private editedBody = false;
  private readonly mountHead?: { bone: THREE.Object3D; rotation: THREE.Quaternion; applied: boolean };
  private mounted = false;
  private air?: HdAirPose;
  private inFlight = false;
  private lastX = NaN;
  private lastZ = NaN;
  private lastYaw = NaN;
  private travelling = false;
  private current?: THREE.AnimationAction;
  private readonly fading: THREE.AnimationAction[] = [];
  private readonly startWeights: number[] = [];
  private creatureJoints?: CreatureJoints;
  private tailLift = 0;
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
    this.tailLift = other.tailLift;
    this.mounted = other.mounted;
    this.inFlight = other.inFlight;
    if (this.scene.parent?.userData.hdAirTime !== undefined && this.feet.length === 4) {
      this.air ??= new HdAirPose(this.scene);
      this.air.capture(other.air ?? new HdAirPose(other.scene));
      this.inFlight = true;
    }
    this.mix = other.mix;
    this.fading.length = 0;
    for (let i=0;i<other.fading.length;i++) {
      this.fading.push(this.match(other.fading[i])!);
      this.startWeights[i] = other.startWeights[i];
    }
    this.current = this.match(other.current);
  }

  private match(from?: THREE.AnimationAction) {
    if (!from) return;
    const clip = this.clips.get(from.getClip().name)!;
    const action = this.mixer.clipAction(clip).reset().play();
    action.time = from.time * clip.duration / from.getClip().duration;
    action.setEffectiveWeight(from.getEffectiveWeight());
    return action;
  }

  private restore() {
    this.air?.restore(this.inFlight);
    this.creatureJoints?.restore();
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
    const elapsed = this.scene.parent?.userData.hdAirTime;
    const flight = elapsed !== undefined && this.feet.length === 4;
    if (flight) {
      this.air ??= new HdAirPose(this.scene);
      if (!this.inFlight && this.current) this.air.capture();
    }
    this.inFlight = flight;
    this.restore();
    const mounted = this.scene.parent?.userData.hdMounted === true;
    const movement = mounted || this.scene.parent?.userData.hdStill ? undefined : motion.creature;
    if (this.current?.getClip().name !== motion.name) {
      const last = this.current;
      const next = this.mixer.clipAction(this.clips.get(motion.name)!);
      // A hit often interrupts an unfinished charge-to-strike blend.
      // Retain its actual contributors instead of snapping to the strike.
      for (let i=this.fading.length-1;i>=0;i--) {
        const action = this.fading[i];
        if (!movement || action === next || action.getEffectiveWeight() < .01) {
          action.stop();
          this.fading.splice(i,1);
        }
      }
      if (last) this.fading.push(last);
      for (let i=0;i<this.fading.length;i++) {
        this.startWeights[i] = movement ? this.fading[i].getEffectiveWeight() : 1;
      }
      this.current = next.reset().play();
      // The seat constraint starts or ends now. A standing-to-seated
      // crossfade under that constraint drives the knees through the saddle.
      const switchSeat = motion.name === 'ride' || last?.getClip().name === 'ride';
      this.mix = last && dt > 0 && !switchSeat ? 0 : 1;
    }
    this.mix = Math.min(1, this.mix + dt * (movement && motion.name === 'hit' ? 16 : 8));
    const weight = this.mix * this.mix * (3 - 2 * this.mix);
    let remaining = 1;
    for (let i=0;i<this.fading.length;i++) {
      const last = this.fading[i];
      if (this.mix >= 1) last.stop();
      else {
        const {name,duration} = last.getClip();
        if (walking.has(motion.name) && walking.has(name)) {
          if (motion.humanoid) last.time = changeGait(motion.phase, motion.name, name) * duration;
          else if (movement) last.time = motion.phase * duration;
        } else if (movement && (name === 'fly' || name === 'swim' || name === 'glide' || name === 'idle')) {
          last.time = (last.time + dt) % duration;
        }
        const part = this.startWeights[i] * (1 - weight);
        last.setEffectiveWeight(part);
        remaining -= part;
      }
    }
    if (this.mix >= 1) this.fading.length = 0;
    const current = this.current;
    current.time = motion.phase * current.getClip().duration;
    current.setEffectiveWeight(Math.max(0, remaining));
    this.mixer.update(0);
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
    if (movement) {
      this.creatureJoints ??= new CreatureJoints(this.scene, this.feet.length === 4);
      this.creatureJoints.pose(movement);
      if (this.body && (!ground || !this.feet.length)) this.poseTrunk(this.body, movement);
    }
    if (flight) this.air!.pose(elapsed);
    this.scene.updateMatrixWorld(true);
    if (!this.feet.length) return;
    const origin = this.scene.matrixWorld.elements;
    const four = this.feet.length === 4;
    // Braking below the gait cutoff still advances the controller. Allow
    // that tail and the small turn of a forward saddle without losing grip.
    const dx = origin[12] - this.lastX, dz = origin[14] - this.lastZ;
    const travel = Math.hypot(dx, dz);
    const yaw = motion.humanoid || movement ? Math.atan2(origin[8], origin[10]) : 0;
    const frame = this.footFrame;
    frame.dt = dt;
    frame.height = height;
    frame.floor = floor;
    frame.turning = Math.abs(yaw - this.lastYaw) > 1e-6;
    frame.redirected = false;
    if (movement && four && walking.has(motion.name) && travel > 1e-5 && travel < .55 * height) {
      frame.redirect(dx, dz, travel, yaw, this.fading);
    }
    this.lastYaw = yaw;
    frame.holdIdle = motion.humanoid ? travel <= .08 * dt + .001 * height :
      (movement ? braced.has(motion.name) : four && motion.name === 'idle') && travel <= .08 * dt + .01 * height;
    this.lastX = origin[12];
    this.lastZ = origin[14];
    // A saddle sits forward of its controller. On a grade the floor at
    // that point differs from the origin, while authored toe lift does not.
    if (ground) for (const foot of this.feet) foot.capture(four ? origin[13] : floor);
    const body = this.body;
    if (ground && body && body.parent) {
      this.poseTrunk(body, movement);
      if (slope && motion.land && four) {
        // Rotate about the ground origin, so the projected paws remain within
        // reach of the hips even on a steep cross-slope.
        delta.setFromUnitVectors(up, slope);
        body.position.applyQuaternion(delta);
        body.quaternion.premultiply(delta);
      }
      if (movement || (slope && motion.land && four)) body.updateMatrixWorld(true);
    }
    // Portrait and arena clips can run in place without transferring weight.
    frame.braking = this.travelling && !motion.clearingSeat;
    this.travelling = motion.humanoid && travel > 1e-7;
    for (const foot of this.feet) foot.plan(motion, ground, frame);
    if (!ground) { this.tailLift = 0; return; }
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
    if (movement && four && this.creatureJoints) {
      const normal = slope && this.scene.parent ? goal.copy(slope).transformDirection(this.scene.parent.matrixWorld) : up;
      this.tailLift = this.creatureJoints.clearTail(ground, normal, height, this.tailLift, dt);
    } else this.tailLift = 0;
  }

  private poseTrunk(body: THREE.Object3D, movement?: CreatureMovement) {
    this.editedBody = true;
    this.restPosition.copy(body.position);
    this.restRotation.copy(body.quaternion);
    if (movement) {
      localTurn.set(movement.pitch, movement.turn, movement.roll);
      body.quaternion.multiply(delta.setFromEuler(localTurn));
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.scene);
  }
}
