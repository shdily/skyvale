import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils, Matrix4,
  Mesh, Points, Quaternion, ShaderMaterial, Vector3, type Color, type Group, type Object3D } from 'three';
import type { EnemyAttackPose } from './BossRig';
import type { HdModel } from './hdContract';
import type { HdHandle } from './hdActors';

/** One small draw for all jaws. The first point of each jet follows its
 * current animated socket, independently of LOD, scale and combat targeting. */
export class MouthBreath {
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

type Joint = { bone:Object3D; base:Quaternion; previous:Quaternion; rate:number; lead:number; arm:boolean };

/** Keep combat targeting on the supplied bearing. The visible body takes a
 * short step around a sudden reversal, with the eyes leading the shoulders.
 * Filter only the upper chains, never the planted legs or the action clock. */
export class BossFollow {
  private heading?: number;
  private turn = 0;
  private posed = false;
  private readonly inverse = new Matrix4();
  private readonly levels: { scene:Object3D; skin:Mesh; joints:Joint[];
    slots:{source:Object3D; proxy:Object3D}[] }[] = [];

  steer(dt:number, yaw:number, reduced:boolean) {
    if (this.heading===undefined) {
      this.heading=yaw;
      this.turn=0;
      return 0;
    }
    const gap=yaw-this.heading;
    const arc=Math.atan2(Math.sin(gap),Math.cos(gap));
    const step=MathUtils.clamp(arc,-9*dt,9*dt);
    this.heading=yaw-arc+step;
    // Keep steering even with secondary motion disabled. Switching settings
    // halfway through a reversal must not teleport the body to the target.
    if (reduced) this.turn=0;
    else if (dt>0) this.turn+=(MathUtils.clamp(step/(dt*4),-1,1)-this.turn)*-Math.expm1(-dt*14);
    return step-arc;
  }

  private bind(handle:HdHandle, model:HdModel) {
    const history=new Map<string,Quaternion>();
    for (const scene of handle.root.children) {
      const skin=scene.getObjectByProperty('isSkinnedMesh',true);
      if (!(skin instanceof Mesh)) continue;
      const joints:Joint[]=[];
      for (const name of model.bones) {
        const match=/^(neck|head|arm|forearm)(?:_([lr]))?$/.exec(name);
        if (!match) continue;
        const bone=scene.getObjectByName(name);
        if (!bone) continue;
        const previous=history.get(name) ?? new Quaternion();
        history.set(name,previous);
        const side=match[2]==='r' ? -1 : match[2]==='l' ? 1 : 0;
        const arm=match[1].endsWith('arm');
        const rate=match[1]==='head' ? 36 : match[1]==='arm' ? 32 : 24;
        const lead=arm ? .10*side : match[1]==='head' ? .15 : .066;
        joints.push({bone,previous,base:new Quaternion(),rate:rate+side*3,lead,arm});
      }
      const slots:{source:Object3D; proxy:Object3D}[]=[];
      for (const name of model.sockets) {
        const source=scene.getObjectByName(name),proxy=handle.socket(name);
        if (source && proxy) slots.push({source,proxy});
      }
      this.levels.push({scene,skin,joints,slots});
    }
  }

  restore() {
    if (this.posed) for (const level of this.levels) {
      if (level.scene.visible) for (const j of level.joints) j.bone.quaternion.copy(j.base);
    }
  }

  apply(handle:HdHandle, model:HdModel, dt:number, strike:number, reduced=false) {
    if (!handle.root.visible || reduced) { this.posed=false; return; }
    if (!this.levels.length) this.bind(handle,model);
    let active;
    // Give the authored attack its exact pose at contact. Both LODs read
    // the same history before the dominant skeleton publishes the next one.
    const weight=1-strike*strike;
    for (const level of this.levels) {
      if (!level.scene.visible) continue;
      if (!active || level.skin.castShadow) active=level;
      for (const j of level.joints) {
        j.base.copy(j.bone.quaternion);
        const lead=j.lead*this.turn*weight;
        if(j.arm)j.bone.rotateX(lead);
        else j.bone.rotateY(lead);
        if (this.posed) j.bone.quaternion.slerp(j.previous,dt>0 ? weight*Math.exp(-dt*j.rate) : 1);
      }
      level.scene.updateMatrixWorld(true);
    }
    if (!active) return;
    this.posed=true;
    for (const j of active.joints) j.previous.copy(j.bone.quaternion);
    // Reproject the mouths after the neck moves, before the breath pass.
    this.inverse.copy(handle.root.matrixWorld).invert();
    for (const {source,proxy} of active.slots) {
      proxy.matrix.multiplyMatrices(this.inverse,source.matrixWorld);
      proxy.matrix.decompose(proxy.position,proxy.quaternion,proxy.scale);
      proxy.updateMatrixWorld(true);
    }
  }
}
