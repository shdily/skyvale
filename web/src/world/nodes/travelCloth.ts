import { MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import type { GroundTelemetry } from '../render/GroundTravelController';
import { Spring } from '../render/flightDynamics';
import { sampleWorldWind } from '../render/painterly/worldUniforms';

const { clamp } = MathUtils;

/** Local angular deflections over the authored cloth animation. One physical
 * state follows the wearer across both LODs, with a separate lag at the hem. */
export class TravelCloth {
  readonly mantle = new Spring();
  readonly hem = new Spring();
  readonly side = new Spring();
  readonly braid = new Spring();
  readonly tip = new Spring();
  readonly wing = new Spring();
  readonly tail = new Spring();
  private readonly wind = new Vector3();
  private readonly prior = new Vector3();
  private speed = 0;
  private rise = 0;
  private clock = 0;
  private ready = false;

  reset() {
    this.ready = false;
    this.mantle.reset();
    this.hem.reset();
    this.side.reset();
    this.braid.reset();
    this.tip.reset();
    this.wing.reset();
    this.tail.reset();
  }

  step(dt: number, position: Vector3, yaw: number, t: GroundTelemetry, reduced: boolean) {
    if (reduced) {
      if (this.ready) this.reset();
      return;
    }
    if (dt <= 0) return;
    const speed = t.speed;
    const rise = t.flightPose?.verticalSpeed ?? 0;
    if (!this.ready || position.distanceToSquared(this.prior) > 36) {
      this.reset();
      this.ready = true;
      this.speed = speed;
      this.rise = rise;
    }
    this.prior.copy(position);
    const accel = clamp((speed-this.speed)/dt,-32,32);
    const climb = clamp((rise-this.rise)/dt,-28,28);
    this.speed = speed;
    this.rise = rise;
    const wind = sampleWorldWind(this.wind);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const across = wind.x*c - wind.z*s;
    const ahead = wind.x*s + wind.z*c;
    const pressure = clamp(speed*.036-ahead*.36, -.34, 1.45);
    const turn = clamp(t.yawRate, -3.5, 3.5);
    const steps = Math.max(1,Math.ceil(dt*60)), delta = dt/steps;
    for (let k=0; k<steps; k++) {
      this.clock += delta;
      const ripple = Math.sin(this.clock*7.4)*.017*pressure + Math.sin(this.clock*4.8)*.016*across;
      const lift = clamp(.17*pressure + .0028*accel - .002*climb + ripple,-.05,.31);
      const cross = clamp(.115*across - .062*turn + ripple,-.30,.30);
      this.mantle.step(lift, 14, delta);
      this.hem.step(.76*this.mantle.value + ripple, 9, delta);
      this.side.step(cross, 11, delta);
      this.braid.step(.54*lift + .002*climb + ripple, 18, delta);
      this.tip.step(.87*this.braid.value + .17*cross, 10, delta);
      this.wing.step(clamp(.084*pressure + .0036*climb + ripple,-.14,.21), 14, delta);
      this.tail.step(.66*cross + .25*this.hem.value, 8, delta);
    }
  }
}

const joints = ['cape','cape_tip','scarf','hair','hair_tip','hem_l','hem_r','tail','wing_l','wing_r'] as const;

/** Optional weighted joints vary by costume. Never accumulate a deflection
 * onto the previous frame, even when an LOD has been asleep for several ticks. */
export class DrapeLayer {
  private readonly parts: { joint: Object3D; rotation: Quaternion }[] = [];
  private active = false;

  constructor(root: Object3D) {
    for (const name of joints) {
      const joint = root.getObjectByName(name);
      if (joint) this.parts.push({joint,rotation:new Quaternion()});
    }
  }

  restore() {
    if (!this.active) return;
    for (const part of this.parts) part.joint.quaternion.copy(part.rotation);
    this.active = false;
  }

  apply(cloth: TravelCloth) {
    this.active = true;
    const cross = cloth.side.value;
    for (const part of this.parts) {
      const bone = part.joint;
      part.rotation.copy(bone.quaternion);
      switch (bone.name) {
        case 'cape': bone.rotateX(cloth.mantle.value); bone.rotateZ(.52*cross); break;
        case 'cape_tip': bone.rotateX(cloth.hem.value); bone.rotateY(-cross); break;
        case 'scarf': bone.rotateX(-cloth.hem.value*.35); bone.rotateZ(cross*.45); break;
        case 'hair': bone.rotateX(cloth.braid.value); bone.rotateZ(cross*.49); break;
        case 'hair_tip': bone.rotateX(cloth.tip.value); bone.rotateY(-cross*.6); break;
        case 'hem_l':
        case 'hem_r': bone.rotateX(cloth.hem.value*.53); bone.rotateZ(cross*.32); break;
        case 'tail': bone.rotateY(cloth.tail.value); break;
        default: bone.rotateX(cloth.wing.value); bone.rotateZ(cross*.32);
      }
      bone.updateMatrixWorld(true);
    }
  }
}
