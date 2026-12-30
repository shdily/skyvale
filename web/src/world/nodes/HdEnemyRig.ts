import { Color, MathUtils, Mesh, ShaderMaterial, type Group, type Vector2, type Vector3 } from 'three';
import { BossFollow, MouthBreath } from './BossMotion';
import type { EnemyAttackPose } from './BossRig';
import type { HdModel } from './hdContract';
import { acquireHd, type HdGroundSampler, type HdHandle } from './hdActors';

type Light = { emission: Color; rest: Color };
const flash = new Color('#fff1ca');
const cleanse = new Color('#a8fff1');


/** The combat pivot is the aim point, whereas pack roots sit on the soles.
 * Move only this child: the HUD, hit volumes, arena markers and audio keep
 * using the original pivot throughout a lunge, stagger or departure. */
export class HdEnemyRig {
  readonly height: number;
  readonly airborne: boolean;
  private readonly scale: number;
  private readonly stride: string;
  private readonly charge: string;
  private readonly slump: string;
  private readonly finish: string;
  private readonly accent: Color;
  private readonly tint = new Color();
  private readonly glint = new Color();
  private readonly lights: Light[] = [];
  private readonly coverage: Vector2[] = [];
  private contact?: Mesh;
  private breath?: MouthBreath;
  private actor?: HdHandle;
  private bound = false;
  private reach = 0;
  private pitch = 0;
  private bank = 0;
  private follow?: BossFollow;

  constructor(
    private readonly model: HdModel,
    private readonly facing: Group,
    private readonly origin: Group,
    private readonly floor: HdGroundSampler,
    handle: HdHandle, maxHeight: number, accent: string,
  ) {
    this.height = Math.min(maxHeight, model.heightM);
    this.scale = this.height / model.heightM;
    this.stride = model.rig === 'winged' ? 'fly' :
      model.rig === 'aquatic' || model.rig === 'serpentine' ? 'swim' : 'walk';
    this.airborne = this.stride !== 'walk';
    this.charge = model.clips.includes('charge') ? 'charge' : 'idle';
    this.slump = model.clips.includes('break') ? 'break' : 'hit';
    this.finish = model.clips.includes('purify') ? 'purify' : this.slump;
    this.accent = new Color(accent);
    this.attach(handle);
  }

  private attach(handle: HdHandle) {
    this.actor = handle;
    if (this.model.kind==='boss') this.follow=new BossFollow();
    this.reach = this.pitch = this.bank = 0;
    handle.root.scale.setScalar(this.scale);
    const mouths = this.model.sockets?.filter(name => /^socket_mouth(?:_[lr])?$/.test(name));
    if (mouths?.length) this.breath = new MouthBreath(mouths, handle.root, this.accent, this.model.heightM);
    handle.setGroundSampler(this.floor);
    this.place(0, 0, 0);
    handle.update(0, this.airborne ? this.stride : 'idle');
  }

  resume() {
    if (!this.actor) {
      const handle = acquireHd(this.model.entityId, this.facing);
      if (!handle) throw new Error('Lost registered enemy ' + this.model.entityId);
      this.attach(handle);
    }
  }

  // Pool materials are per actor, while geometry and texture maps are shared.
  // Cache the existing uniforms once after warm-up. Both LODs must use the
  // same fade and a shared coverage interval must only be attenuated once.
  private bindPaint() {
    const root = this.actor?.root;
    if (!root?.visible || this.bound) return;
    this.bound = true;
    root.traverse(node => {
      if (!(node instanceof Mesh)) return;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!(mat instanceof ShaderMaterial)) continue;
        const interval = mat.uniforms.uHdCoverage?.value as Vector2 | undefined;
        if (interval && !this.coverage.includes(interval)) this.coverage.push(interval);
        if (mat.name === 'hd-contact') this.contact = node;
        const emission = mat.uniforms.emissive?.value;
        if (emission instanceof Color && !this.lights.some(layer => layer.emission === emission)) {
          this.lights.push({ emission, rest: emission.clone() });
        }
      }
    });
  }

  private place(back: number, lean: number, lift: number, offsetYaw=0) {
    const root = this.actor!.root;
    const { x, y, z } = this.origin.position;
    const displacement = back * this.height;
    const yaw = this.facing.rotation.y + offsetYaw;
    const ground = (displacement
      ? this.floor(x + Math.sin(yaw) * displacement, z + Math.cos(yaw) * displacement)
      : this.floor(x, z)) - y;
    const offset = this.airborne ? Math.max(ground + .08 * this.height, -.5 * this.height) : ground;
    root.position.set(Math.sin(offsetYaw)*displacement, offset + lift * this.height, Math.cos(offsetYaw)*displacement);
    root.rotation.set(lean,offsetYaw,this.bank,'YXZ');
  }

  /** Keep the telegraph and the actual contact frame exact. Only the
   * weight transfer of the rendered animal has inertia. In particular a
   * charge can end abruptly when it is interrupted by a hit. */
  private shift(dt:number, push:number, pitch:number, bank:number, impact:boolean) {
    const elapsed = Math.max(0,dt);
    const gain = -Math.expm1(-elapsed * (impact ? 33 : 20));
    // A strike interrupted at full extension reverses the whole travel
    // vector. Limit that reversal in body heights per second on slow frames.
    const travel = 1.7 * elapsed;
    this.reach += MathUtils.clamp((push - this.reach) * gain,-travel,travel);
    this.pitch += (pitch - this.pitch) * gain;
    this.bank += (bank - this.bank) * gain;
  }

  get top() {
    return (this.actor?.root.position.y ?? 0) + this.height + this.facing.position.y;
  }

  pose(dt: number, speed: number, hit: number, collapse: number | undefined, attack: EnemyAttackPose,
    reduced: boolean, hitPhase: number, target: Vector3) {
    const handle = this.actor;
    if (!handle) return;
    // A setting can change while paused. Keep the last sampled skeleton
    // and cancel any change of its parent bearing until the next real step.
    if (!dt && this.follow && handle.root.userData.hdStill !== undefined) {
      this.place(this.reach, this.pitch, 0, this.follow.steer(0, this.facing.rotation.y, false));
      if (reduced) this.breath?.hide();
      return;
    }
    const broken = collapse !== undefined;
    const { charge, strike, attackPhase, chargePhase } = attack;
    const walk = this.airborne || speed > .03;
    const gait = !this.airborne && speed > this.height * .82 ? 'run' : this.stride;
    const clip = broken ? this.slump : hit > 0 ? 'hit' : attackPhase !== undefined ? 'attack' : charge > 0 ? this.charge
      : walk ? gait : 'idle';
    const phase = broken ? collapse : hit > 0 ? hitPhase : attackPhase ?? (clip === 'charge' ? chargePhase : undefined);
    // The first idle sample still needs the creature mixer's weights.
    // Otherwise a hit that interrupted a strike drops the strike entirely.
    const still = reduced && (!this.follow || handle.root.userData.hdStill !== false);
    handle.root.userData.hdStill = still;
    if (reduced) {
      this.pitch = this.bank = 0;
      // Settle a lunge over the same 125 ms as the idle blend.
      this.reach = this.follow ? Math.sign(this.reach) * Math.max(0, Math.abs(this.reach) - dt * .92) : 0;
    } else {
      // A stagger interrupts a lunge instead of adding both displacements.
      const release = broken || hit > 0 ? 0 : strike;
      const load = broken || hit > 0 ? 0 : charge * (1 - release);
      const push = this.airborne ? .115 * release - .06 * load - .07 * hit : -.018 * hit;
      const tilt = .065 * release - .045 * load - .074 * hit;
      const side = (target.x-this.origin.position.x)*Math.cos(this.facing.rotation.y)
        - (target.z-this.origin.position.z)*Math.sin(this.facing.rotation.y);
      const roll = (this.airborne ? .084 : .034) * hit * (side < 0 ? -1 : 1);
      this.shift(dt, push, tilt, roll, hit > 0);
    }
    this.place(this.reach, this.pitch, 0, this.follow?.steer(dt,this.facing.rotation.y,reduced));
    this.follow?.restore();
    // Advance only the blend clock. The reduced idle stays at frame zero.
    if (reduced && !broken) handle.update(this.follow ? dt : 0, 'idle', undefined, speed, this.follow ? 0 : undefined);
    else handle.update(dt, clip, undefined, speed, phase);
    this.follow?.apply(handle, this.model, dt, broken || hit > 0 ? 0 : strike, still);
    handle.root.userData.hdStill = reduced;
    if (reduced || broken || hit > 0) this.breath?.hide();
    else this.breath?.update(handle, attack, target);
    this.bindPaint();
    if (this.airborne && this.contact) this.contact.visible = false;
    const pulse = hit * hit * (reduced ? .14 : .55);
    this.tint.copy(this.accent).multiplyScalar(charge * .19 + strike * .1);
    this.glint.copy(flash).multiplyScalar(pulse);
    for (const layer of this.lights) layer.emission.copy(layer.rest).add(this.glint).add(this.tint);
  }

  purify(dt: number, fraction: number) {
    const handle = this.actor;
    if (!handle) return;
    this.breath?.hide();
    const dissolve = MathUtils.smoothstep(fraction, .18, 1);
    this.shift(dt, 0, 0, 0, false);
    this.place(this.reach, this.pitch, dissolve * .19,this.follow?.steer(dt,this.facing.rotation.y,false));
    this.follow?.restore();
    // shatter() must publish the finish clip immediately. A zero mixer
    // delta hard-cuts to it. Start its fade at phase zero without moving
    // the actor or advancing the explicit defeat clock.
    handle.update(dt || Number.EPSILON, this.finish, undefined, undefined, fraction);
    this.follow?.apply(handle,this.model,dt,0);
    this.bindPaint();
    if (this.contact) this.contact.visible = false;
    this.tint.copy(cleanse).multiplyScalar(.47 * Math.sin(fraction * Math.PI));
    for (const layer of this.lights) layer.emission.copy(layer.rest).add(this.tint);
    // HdPool rewrites each interval before this pass. Preserve its LOD split.
    for (const interval of this.coverage) interval.multiplyScalar(1 - dissolve);
  }

  release() {
    this.follow=undefined;
    this.breath?.dispose();
    this.breath = undefined;
    this.actor?.release();
    this.actor = undefined;
    this.bound = false;
    this.contact = undefined;
    this.coverage.length = this.lights.length = 0;
  }
}
