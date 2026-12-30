import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

const { clamp, lerp, smoothstep } = MathUtils;

/** Exact critically damped solution over a constant goal. Frequencies are rad/s. */
export class Spring {
  value = 0;
  velocity = 0;
  reset(value = 0) {
    this.velocity = 0;
    return this.value = value;
  }
  step(goal: number, omega: number, dt: number) {
    const error = this.value - goal;
    const impulse = (this.velocity + omega * error) * dt;
    const decay = Math.exp(-omega * dt);
    this.velocity = (this.velocity - omega * impulse) * decay;
    this.value = goal + (error + impulse) * decay;
    if (Math.abs(this.value-goal) + Math.abs(this.velocity) < .00001) this.reset(goal);
    return this.value;
  }
}

export type TravelSurface = 'stone' | 'sand' | 'grass' | 'timber' | 'water' | 'snow';
export type FlightPhase = 'ground' | 'launch' | 'climb' | 'glide' | 'dive' | 'skim' | 'land';

export interface FlightPose {
  phase: FlightPhase;
  /** Body angles in local +Z forward coordinates. +pitch leans forward. */
  pitch: number;
  bank: number;
  air: number;
  dive: number;
  boost: number;
  climb: number;
  height: number;
  verticalSpeed: number;
  /** Flight identity for discontinuities in particles and camera damping. */
  flight: number;
}

export interface SkyRingPass {
  readonly serial: number;
  readonly flight: number;
  readonly pathId: string;
  readonly index: number;
  readonly total: number;
}

/** One instance per traveller. These springs run at the physics rate. */
export class FlightDynamics {
  readonly pose: FlightPose = {
    phase:'ground', pitch:0, bank:0, air:0, dive:0, boost:0, climb:0,
    height:0, verticalSpeed:0, flight:0,
  };
  private readonly forward = new Spring();
  private readonly plunge = new Spring();
  private readonly spread = new Spring();
  private readonly roll = new Spring();
  private readonly lean = new Spring();
  private readonly rush = new Spring();
  private readonly lift = new Spring();
  private launchSpeed = 0;

  launch(speed: number) {
    this.reset();
    this.launchSpeed = this.forward.reset(speed);
    this.pose.flight++;
    this.pose.phase = 'launch';
  }

  reset() {
    this.plunge.reset();
    this.spread.reset();
    this.roll.reset();
    this.lean.reset();
    this.rush.reset();
    this.lift.reset();
    const p = this.pose;
    p.phase = 'ground';
    p.pitch = p.bank = p.air = p.dive = p.boost = p.climb = p.verticalSpeed = p.height = 0;
  }

  /** The column/roof clearance remains a lower bound even in a dive. */
  speed(cruise: number, elapsed: number, hover: boolean, dive: number, dt: number) {
    const amount = this.plunge.step(hover ? 0 : dive, 13, dt);
    this.pose.dive = amount;
    // An unsteered climb pins the horizontal position on this very tick.
    // Discard both momentum and any running start. A new stick input or the
    // release of climb will accelerate from rest through the usual spring.
    if (hover) {
      this.launchSpeed = 0;
      return this.forward.reset();
    }
    // Blend in the cruise ramp on takeoff without braking a running launch.
    const target = lerp(this.launchSpeed, lerp(cruise, 18.5, amount), smoothstep(elapsed, 0, .82));
    const speed = this.forward.step(target, 20, dt);
    return speed < .01 ? 0 : speed;
  }

  update(dt: number, speed: number, vertical: number, yawRate: number,
      height: number, landing: boolean, boosted: boolean) {
    const p = this.pose;
    p.height = Math.max(0, height);
    p.verticalSpeed = vertical;
    const pace = smoothstep(speed, 1, 18.5);
    const ascent = smoothstep(vertical, 2.2, 11);
    const descending = smoothstep(-vertical, 2.5, 17);
    const active = landing ? smoothstep(height, .55, 5) : 1;
    p.air = this.spread.step(active, landing ? 21 : 12, dt);
    p.boost = this.rush.step(boosted ? pace : 0, 12, dt);
    p.climb = this.lift.step(ascent, 13, dt);
    if (landing) p.dive = this.plunge.step(0, 16, dt);
    const turn = -Math.atan(yawRate * speed * .028);
    p.bank = this.roll.step(clamp(turn, -.65, .65) * active, 15, dt);
    const pitch = .72 + .43*pace + .27*descending - .37*ascent + .16*p.dive;
    p.pitch = this.lean.step(clamp(pitch, .4, 1.52)*active, 14, dt);
    p.phase = landing ? 'land' : p.air < .63 ? 'launch' :
      p.dive > .3 ? (height < 2.9 ? 'skim' : 'dive') :
      p.climb > .47 ? 'climb' : 'glide';
  }
}

/** Use the speed of sound in air for both the audible and tactile shock. */
export function thunderDelay(distance: number) {
  return clamp(Number.isFinite(distance) ? distance / 343 : 0, .025, 4);
}

/** Lens response is visual only. It never steers the body or its landing. */
export class FollowLens {
  private readonly arm = new Spring();
  private readonly distance = new Spring();
  private readonly tilt = new Spring();
  private readonly widen = new Spring();
  private readonly roll = new Spring();
  private readonly velocity = new Vector3();
  private readonly impulse = new Vector3();
  private readonly error = new Vector3();
  private baseFov = 0;
  private appliedFov = 0;
  private tremor = Infinity;
  private impulseGain = 0;
  private impact = 0;

  get extension() { return this.distance.value; }
  get elevation() { return this.tilt.value; }

  thunder(distance: number) {
    if (this.tremor < .35) return;
    this.tremor = -thunderDelay(distance);
    this.impulseGain = 1 / (1 + Math.max(0, distance) / 185);
  }

  touchdown(speed: number) {
    this.impact = .006 * smoothstep(speed, 5, 20);
  }

  private fov(camera: PerspectiveCamera, delta: number) {
    // ResizeObserver owns the base projection, including landscape phones.
    if (camera.fov !== this.appliedFov) this.baseFov = camera.fov;
    const next = this.baseFov + delta;
    if (Math.abs(next-camera.fov) > .0001 || (!delta && next !== camera.fov)) {
      camera.fov = next;
      camera.updateProjectionMatrix();
    }
    this.appliedFov = camera.fov;
  }

  reset(camera: PerspectiveCamera) {
    this.velocity.setScalar(0);
    this.arm.reset(1);
    this.distance.reset();
    this.tilt.reset();
    this.widen.reset();
    this.roll.reset();
    this.tremor = Infinity;
    this.impact = 0;
    this.fov(camera, 0);
  }

  frame(camera: PerspectiveCamera, dt: number, p: FlightPose, speed: number, reduced: boolean) {
    if (reduced) {
      this.reset(camera);
      return;
    }
    // Keep the same view of approaching obstacles at the capped cruise pace.
    const speedRatio = smoothstep(speed, 6, 18.5);
    const enabled = p.phase === 'land' ? 0 : p.air;
    this.distance.step(enabled * (1.3 + .62 * speedRatio), 7.5, dt);
    this.tilt.step(enabled * (.087 + .096*p.dive - .045*p.climb), 9, dt);
    this.roll.step(p.bank * .034 * enabled, 10, dt);
    this.fov(camera, this.widen.step(enabled * (8.9*speedRatio+.6*p.boost), 9, dt));
    this.tremor += dt;
    this.impact *= Math.exp(-dt*17);
  }

  // Compress ahead of the final safety ray, then ease out of a narrow doorway.
  clearance(fraction: number, dt: number, snap: boolean) {
    if (snap) return this.arm.reset(fraction);
    return clamp(this.arm.step(fraction, fraction < this.arm.value ? 21 : 10, dt), .015, 1);
  }

  follow(value: Vector3, target: Vector3, dt: number, snap: boolean, flying: boolean) {
    if (snap) {
      this.velocity.setScalar(0);
      value.copy(target);
      return;
    }
    const omega = flying ? 21 : 25;
    const decay = Math.exp(-omega*dt);
    this.error.subVectors(value, target);
    this.impulse.copy(this.velocity).addScaledVector(this.error, omega).multiplyScalar(dt);
    value.copy(target).addScaledVector(this.error, decay).addScaledVector(this.impulse, decay);
    this.velocity.addScaledVector(this.impulse, -omega).multiplyScalar(decay);
  }

  orient(camera: PerspectiveCamera) {
    if (this.roll.value) camera.rotateZ(this.roll.value);
    const t = this.tremor;
    const shake = t >= 0 && t < .58
      ? Math.sin(t * 84) * Math.exp(-t*8) * .007 * this.impulseGain : 0;
    if (shake || this.impact > .00001) camera.rotateX(shake + this.impact);
  }
}
