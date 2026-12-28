import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, MathUtils,
  Mesh, Points, ShaderMaterial, Vector3, type Group, type Vector2 } from 'three';
import type { EnemyAttackPose } from './BossRig';
import type { HdModel } from './hdContract';
import { acquireHd, type HdGroundSampler, type HdHandle } from './hdActors';

type Light = { emission: Color; rest: Color };
const flash = new Color('#fff1ca');
const cleanse = new Color('#a8fff1');

/** One small draw for all jaws. The first point of each jet follows its
 * current animated socket, independently of LOD, scale and combat targeting. */
class MouthBreath {
  private readonly perJaw = 24;
  private readonly xyz: BufferAttribute;
  private readonly plume: BufferAttribute;
  private readonly draw: Points<BufferGeometry, ShaderMaterial>;
  private readonly start = new Vector3();
  private readonly aim = new Vector3();
  private readonly direction = new Vector3();
  private readonly toward = new Vector3();

  constructor(private readonly mouths: string[], root: Group, accent: Color, private readonly height: number) {
    const count = mouths.length * this.perJaw;
    this.xyz = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
    this.plume = new BufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage);
    const geometry = new BufferGeometry().setAttribute('position', this.xyz).setAttribute('plume', this.plume);
    const material = new ShaderMaterial({
      uniforms: { accent: { value: accent }, size: { value: height * 34 } },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `
        attribute float plume;
        uniform float size;
        varying float intensity;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * view;
          float radius = size * length(modelViewMatrix[1].xyz) * (.35 + plume);
          gl_PointSize = clamp(radius / max(1., -view.z), 1., 88.);
          intensity = plume * smoothstep(.3, 2., -view.z);
        }`,
      fragmentShader: `
        uniform vec3 accent;
        varying float intensity;
        void main() {
          vec2 uv = 2. * gl_PointCoord - 1.;
          float glow = max(0., 1. - dot(uv, uv));
          vec3 hot = mix(accent, vec3(1., .89, .55), glow * glow);
          gl_FragColor = vec4(hot, glow * glow * intensity * .66);
        }`,
    });
    this.draw = new Points(geometry, material);
    this.draw.name = 'hd-mouth-breath';
    this.draw.raycast = () => {};
    this.draw.userData.skipPainterlyAir = true;
    this.draw.frustumCulled = false;
    this.draw.visible = false;
    root.add(this.draw);
  }

  hide() { this.draw.visible = false; }

  update(actor: HdHandle, pose: EnemyAttackPose, target: Vector3) {
    const { charge, strike } = pose;
    if (!actor.root.visible || (charge < .02 && strike < .02)) return this.hide();
    actor.root.worldToLocal(this.aim.copy(target));
    let count = 0;
    for (let j = 0; j < this.mouths.length; j++) {
      const socket = actor.socket(this.mouths[j]);
      if (!socket) continue;
      actor.root.worldToLocal(socket.getWorldPosition(this.start));
      this.direction.set(0, 0, 1).applyQuaternion(socket.quaternion);
      this.toward.subVectors(this.aim, this.start).normalize();
      if (this.direction.dot(this.toward) > 0) this.direction.lerp(this.toward, .78).normalize();
      const phase = pose.attackPhase ?? pose.chargePhase ?? 0;
      const gain = .32 * charge + .92 * strike;
      for (let i = 0; i < this.perJaw; i++) {
        const t = i / (this.perJaw - 1);
        const reach = t * this.height * (.038 + .245 * strike);
        const spread = this.height * t * (.018 + .036 * strike);
        const angle = i * 2.4 + 11 * phase + j * 1.8;
        this.xyz.setXYZ(count, this.start.x + reach * this.direction.x + spread * Math.cos(angle),
          this.start.y + reach * this.direction.y + spread * (Math.sin(angle) + .42 * t),
          this.start.z + reach * this.direction.z);
        this.plume.setX(count++, gain * (1 - t*t));
      }
    }
    this.draw.visible = count > 0;
    this.draw.geometry.setDrawRange(0, count);
    this.xyz.needsUpdate = this.plume.needsUpdate = true;
  }

  dispose() {
    this.draw.removeFromParent();
    this.draw.geometry.dispose();
    this.draw.material.dispose();
  }
}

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

  private place(back: number, lean: number, lift: number) {
    const root = this.actor!.root;
    const { x, y, z } = this.origin.position;
    const displacement = back * this.height;
    const yaw = this.facing.rotation.y;
    const ground = (displacement
      ? this.floor(x + Math.sin(yaw) * displacement, z + Math.cos(yaw) * displacement)
      : this.floor(x, z)) - y;
    const offset = this.airborne ? Math.max(ground + .08 * this.height, -.5 * this.height) : ground;
    root.position.set(0, offset + lift * this.height, displacement);
    root.rotation.x = lean;
  }

  get top() {
    return (this.actor?.root.position.y ?? 0) + this.height + this.facing.position.y;
  }

  pose(dt: number, speed: number, hit: number, collapse: number | undefined, attack: EnemyAttackPose,
    reduced: boolean, hitPhase: number, target: Vector3) {
    const handle = this.actor;
    if (!handle) return;
    const broken = collapse !== undefined;
    const { charge, strike, attackPhase, chargePhase } = attack;
    const walk = this.airborne || speed > .03;
    const gait = !this.airborne && speed > this.height * .82 ? 'run' : this.stride;
    const clip = broken ? this.slump : hit > 0 ? 'hit' : attackPhase !== undefined ? 'attack' : charge > 0 ? this.charge
      : walk ? gait : 'idle';
    const phase = broken ? collapse : hit > 0 ? hitPhase : attackPhase ?? (clip === 'charge' ? chargePhase : undefined);
    // Retain the authored foot contacts. Give hovering opponents travel along
    // their facing axis and ground-bound opponents only a brief impact recoil.
    const push = reduced ? 0 : this.airborne ? .115 * strike - .06 * charge - .07 * hit : -.018 * hit;
    const tilt = reduced ? 0 : .065 * strike - .045 * charge - .074 * hit;
    this.place(push, tilt, 0);
    if (reduced && !broken) handle.update(dt, 'idle', undefined, speed);
    else handle.update(dt, clip, undefined, speed, phase);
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
    const dissolve = MathUtils.smoothstep(fraction, .18, 1);
    this.place(0, 0, dissolve * .19);
    this.breath?.hide();
    handle.update(dt, this.finish, undefined, undefined, fraction);
    this.bindPaint();
    if (this.contact) this.contact.visible = false;
    this.tint.copy(cleanse).multiplyScalar(.47 * Math.sin(fraction * Math.PI));
    for (const layer of this.lights) layer.emission.copy(layer.rest).add(this.tint);
    // HdPool rewrites each interval before this pass. Preserve its LOD split.
    for (const interval of this.coverage) interval.multiplyScalar(1 - dissolve);
  }

  release() {
    this.breath?.dispose();
    this.breath = undefined;
    this.actor?.release();
    this.actor = undefined;
    this.bound = false;
    this.contact = undefined;
    this.coverage.length = this.lights.length = 0;
  }
}
