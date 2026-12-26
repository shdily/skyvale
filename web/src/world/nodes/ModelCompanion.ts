import * as THREE from 'three';
import { CompanionRoam, type CompanionRange } from './CompanionRoam';
import { guideLodgeCompanion } from '../render/lodgeSites';
import { disposeSubtree, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import type { companionById } from '@/world/rpg/modelCompanions';
import { trainingAppearance, type TrainingForm } from '../learning/companionTraining';
import { familiarCornea } from './FamiliarSurfaces';
import { figurePaint } from '../render/painterly/figure';
import { eyeOpening, joinOrnaments } from './PetPortrait';
import { unpackMesh } from './art/meshpack';
import pets from './art/familiars.mesh.json';

type Companion = NonNullable<ReturnType<typeof companionById>>;
// Flutter rate, lift, head tilt and tail fan. The ray glides and banks,
// small birds dart, and the heavy shells bob less between strokes.
const motion = {
  echo: [1.27,.048,.11,.27], moss: [.88,.032,.085,.18],
  kite: [1.14,.061,.044,.36], mirror: [1.02,.043,.14,.24],
  tide: [.95,.038,.078,.33], seedbell: [1.22,.056,.14,.22],
  shale: [.81,.028,.052,.14], swift: [1.49,.051,.058,.39],
  'cavern-spark': [1.35,.047,.093,.22], 'foam-fin': [.73,.067,.082,.18],
  'prism-moth': [1.66,.036,.122,.33], 'astral-echo': [1.06,.049,.087,.29],
} as const;
const WING_HINGE_AXIS = new THREE.Vector3(0, 0, 1);

/** Animated field and shoulder familiar, with visual differences by species and training form. */
export class ModelCompanion {
  readonly roam = new CompanionRoam();
  readonly group = new THREE.Group();
  private readonly wings: { mesh: THREE.Mesh; side: number; beat: number }[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  private tail?: THREE.Mesh;
  private wingPhase = 0;
  private airborne = 0;
  private speedBlend = 0;
  private profile: typeof motion[keyof typeof motion] = motion.echo;
  private readonly face = new THREE.Group();
  private previousHeading = NaN;
  private bank = 0;
  private readonly haloRing = new THREE.Group();
  private readonly accent = figurePaint('#7098ae');
  private readonly featherMat = figurePaint('#ffffff','story',{vertexColors:true, emissiveIntensity:.055});
  private readonly goldMat = figurePaint('#d8b46a');
  private eyeHeight = 1;
  private readonly markings = figurePaint('#ffffff','story',{vertexColors:true});
  private id: string | undefined;
  setFused(active: boolean) {
    this.group.visible = !!this.id && !active;
  }
  private time = 0;
  private quality: TrainingForm | undefined;
  private formScale = 1;
  private formSpread = 1;
  private jitter = 0;

  constructor() {
    this.group.name = 'model-companion';
    this.face.name = 'familiar-head';
    this.group.visible = false;
  }

  setSpecies(pet: Companion | undefined, quality?: TrainingForm): void {
    // The foundation companion has its own four-foot rig and saddle.
    if (pet?.id === 'foundation') pet = undefined;
    this.group.visible = Boolean(pet);
    if (this.id === pet?.id && this.quality === quality) return;
    this.id = pet?.id;
    this.quality = quality;
    const oldGeometry = new Set<THREE.BufferGeometry>();
    this.group.traverse(part => {
      if (part instanceof THREE.Mesh) oldGeometry.add(part.geometry);
      if (part instanceof THREE.Sprite) part.material.dispose();
    });
    for (const geometry of oldGeometry) geometry.dispose();
    this.group.clear();
    this.face.clear();
    this.face.scale.setScalar(1);
    this.previousHeading = NaN;
    this.bank = 0;
    this.wings.length = this.eyes.length = 0;
    this.tail = undefined;
    this.roam.reset();
    this.haloRing.clear();
    if (!pet || pet.id === 'foundation') return;

    const kind = pet.id;
    this.profile = motion[kind];
    const look = quality ? trainingAppearance(quality) : undefined;
    const faded = quality === 'forgotten';
    this.formScale = look?.scale ?? 1;
    this.formSpread = look?.spread ?? 1;
    this.jitter = look?.jitter ?? 0;
    const glow = new THREE.Color(pet.accent);
    if (look) glow.lerp(new THREE.Color(look.accent), faded ? 0.91 : 0.52);
    this.accent.color.copy(glow);
    this.accent.emissive.copy(glow);
    this.accent.emissiveIntensity = .15 * (look?.intensity ?? 1);
    this.accent.color.multiplyScalar(1.12 - 0.24 * (look?.roughness ?? 0.42));
    this.featherMat.color.set('#ffffff');
    if (look) this.featherMat.color.lerp(glow, faded ? .55 : .16);
    this.featherMat.emissive.copy(glow);
    this.goldMat.color.set(faded ? '#a8b8b0' : '#d8b46a');
    this.featherMat.opacity = look?.opacity ?? 1;
    // Closed, outward-facing volumes use one depth-tested draw per moving joint.
    if (this.featherMat.transparent !== (this.featherMat.opacity < 1)) {
      this.featherMat.transparent = this.featherMat.opacity < 1;
      this.featherMat.depthWrite = !this.featherMat.transparent;
      this.featherMat.needsUpdate = true;
    }
    for (const material of [this.accent, this.goldMat, this.markings]) {
      material.opacity = faded ? look?.opacity ?? 1 : 1;
      const transparent = material.opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.depthWrite = !transparent;
        material.needsUpdate = true;
      }
    }

    const rig = pets.rig[kind];
    const torso = new THREE.Mesh(unpackMesh(pets[`${kind}Vest`]),this.markings);
    torso.name = 'familiar-body';
    this.group.add(torso);
    const eyeGeometry = familiarCornea();
    const uv = eyeGeometry.attributes.uv;
    const iris = new THREE.Float32BufferAttribute(new Float32Array(uv.count*3),3);
    const light = new THREE.Color(pet.accent);
    const dark = new THREE.Color('#101c37');
    const spot = new THREE.Color('#fffdee');
    const shade = new THREE.Color();
    const smooth = THREE.MathUtils.smoothstep;
    for (let i=0; i<uv.count; i++) {
      const x = 2*uv.getX(i)-1, y = 2*uv.getY(i)-1;
      const radius = Math.sqrt(x*x+y*y);
      // Inlaid iris, upper-lid shadow and a pair of corneal highlights.
      shade.copy(dark).lerp(light,smooth(radius,.36,.52)*(1-smooth(radius,.7,.83))*(1-smooth(y,-.51,.45)));
      shade.lerp(spot,1-smooth((x+.29)**2+(y-.34)**2,.016,.084));
      shade.lerp(spot,1-smooth((x-.34)**2+(y+.35)**2,.003,.03));
      iris.setXYZ(i,shade.r,shade.g,shade.b);
    }
    eyeGeometry.setAttribute('color',iris);
    // Eye sockets and limb pivots are exported with the matching sculpt in millimetres.
    const [ex,ey,ez,rx,ry,yaw,slant] = rig.eye;
    this.eyeHeight = ry*.001;
    this.face.add(new THREE.Mesh(unpackMesh(pets[kind]),this.markings));
    this.group.add(this.face);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeometry, this.markings);
      eye.position.set(side*ex*.001,ey*.001,ez*.001);
      eye.scale.set(rx*.001,this.eyeHeight,.014);
      eye.rotation.set(0,side*yaw,side*slant,'YXZ');
      this.eyes.push(eye);
      this.face.add(eye);
    }
    this.addFormSignature(pet.shape, quality);
    if (quality === 'converged' || quality === 'overfit' || quality === 'diverged') {
      const shards = new THREE.OctahedronGeometry(0.051);
      const shardCount = quality === 'converged' ? 7 : quality === 'overfit' ? 5 : 3;
      for (let index = 0; index < shardCount; index++) {
        const bearing = index * 2 * Math.PI / shardCount;
        const radius = quality === 'diverged' ? 0.30 : 0.22;
        const shard = new THREE.Mesh(shards, quality === 'overfit' ? this.goldMat : this.accent);
        shard.position.set(radius * Math.cos(bearing), 0.02 + 0.065 * Math.sin(index * 1.4), radius * Math.sin(bearing));
        shard.scale.set(0.58, quality === 'overfit' ? 2.1 : 1.13, 0.72);
        shard.rotation.z = bearing;
        this.haloRing.add(shard);
      }
    }
    this.group.add(this.haloRing);
    for (const material of [this.goldMat,this.accent]) joinOrnaments(this.haloRing,material);

    const feather = unpackMesh(pets[`${kind}Wing`]);
    feather.name = 'familiar-wing';
    const [wx,wy,wz,beat] = rig.wing;
    for (const side of [-1,1]) {
      const wing = new THREE.Mesh(feather,this.featherMat);
      wing.position.set(side*wx*.001,wy*.001,wz*.001);
      wing.scale.x=side;
      this.wings.push({mesh:wing,side,beat});
      this.group.add(wing);
    }
    this.tail = new THREE.Mesh(unpackMesh(pets[`${kind}Tail`]),this.featherMat);
    this.tail.position.set(0,rig.tail[0]*.001,rig.tail[1]*.001);
    this.group.add(this.tail);
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: faded ? glow : pet.accent,
      transparent: true,
      opacity: faded ? 0.08 : 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    aura.scale.set(0.68, 0.68, 1);
    this.group.add(aura);
    this.group.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      part.castShadow = (part.material as THREE.Material).opacity === 1;
      part.receiveShadow = !faded;
    });
  }

  private addFormSignature(shape: Companion['shape'], quality?: TrainingForm): void {
    const count = quality === 'converged' ? 6 : quality === 'overfit' || quality === 'diverged' || quality === 'forgotten' ? 3 : 2;
    const robust = quality === 'converged';
    const uneven = count === 3;
    if (!quality) return;
    const signature = new THREE.Group();
    const geometry = shape === 'shell' ? new THREE.CylinderGeometry(0.072, 0.105, 0.038, 6)
      : shape === 'bird' || shape === 'ray' ? new THREE.ConeGeometry(0.048, 0.28, 6)
        : shape === 'sprout' ? new THREE.SphereGeometry(0.085, 10, 7) : new THREE.OctahedronGeometry(0.082, robust ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count;
      const part = new THREE.Mesh(geometry, i % 2 ? this.accent : this.goldMat);
      const radius = robust ? 0.18 : uneven ? 0.13 + (i % 2) * 0.15 : 0.10;
      part.position.set(Math.cos(angle) * radius, 0.03 + (uneven ? Math.cos(angle) * 0.11 : 0.04), Math.sin(angle) * radius);
      part.rotation.set(0.20 + angle, angle, uneven ? -0.77 + i * 0.32 : 0.40 * Math.cos(angle));
      if (shape === 'sprout') part.scale.set(1.15, 0.27, robust ? 1.86 : 1.12);
      else if (shape === 'ray') part.scale.set(1.82, 0.48, 0.65);
      else if (uneven) part.scale.set(0.47, 1.6, 0.63);
      signature.add(part);
    }
    this.group.add(signature);
  }

  update(dt: number, flying: boolean, reducedMotion: boolean, phoneEscort = false, range?:CompanionRange, speed=0): void {
    if (!this.group.visible) {this.roam.reset(); return;}
    const smooth = reducedMotion || !dt ? 1 : 1-Math.exp(-dt*11);
    this.airborne = THREE.MathUtils.lerp(this.airborne, flying ? 1 : 0,smooth);
    this.speedBlend = THREE.MathUtils.lerp(this.speedBlend, THREE.MathUtils.smoothstep(speed,.3,8),smooth);
    const air = this.airborne;
    const [frequency,lift,tilt,fan] = this.profile;
    if (!reducedMotion) {
      this.time += dt;
      // Maintaining phase prevents a jump at the precise frame of takeoff.
      this.wingPhase += dt*frequency*(4.6+air*6.4+this.speedBlend*.89);
    }
    const t = reducedMotion ? 0 : this.time;
    const orbit = Math.sin(t*.63);
    const hover = reducedMotion ? 0 : lift*Math.sin(this.wingPhase-.57);
    this.group.position.set(((phoneEscort ? .95 : .76)+orbit*.12)*(1-air),
      1.64+air*.70+hover*(1-air), -.05+(-.43+orbit*.15)*(1-air));
    this.group.position.x += Math.sin(t*14)*this.jitter;
    this.roam.step(this.group.parent,this.group.position,flying || reducedMotion ? undefined : range,dt,speed,true);
    const lean = reducedMotion ? 0 : this.speedBlend*.19 + .034*Math.sin(t*2.25);
    const sway = reducedMotion ? 0 : .074*Math.sin(t*1.64)*(1-air);
    const heading = (this.group.parent?.rotation.y ?? 0) + this.roam.turning;
    const delta = heading - this.previousHeading;
    const steering = !reducedMotion && Number.isFinite(delta) && dt>0 ?
      THREE.MathUtils.clamp(Math.atan2(Math.sin(delta),Math.cos(delta))/dt,-3,3) : 0;
    this.previousHeading = heading;
    this.bank += (steering-this.bank)*smooth;
    this.group.rotation.set(this.roam.bow*.21 + lean,this.roam.turning+sway, -sway*.81-.078*this.bank,'YXZ');
    const glance = reducedMotion ? 0 : Math.sin(t*.94*frequency)*Math.cos(t*1.59)*(1-air);
    this.face.rotation.set(this.roam.bow*.29 - lean*.45 + .42*tilt*glance,
      glance*.225 + .058*this.bank,glance*tilt + .037*this.bank,'YXZ');
    if(!flying && this.group.parent)guideLodgeCompanion(this.group.parent,this.group.position);
    this.group.scale.setScalar(THREE.MathUtils.lerp(phoneEscort ? 1.13 : .65,1.55,air)*this.formScale);
    const open = eyeOpening(t);
    for (const eye of this.eyes) eye.scale.y = this.eyeHeight*open;
    const phase = reducedMotion ? 0 : Math.sin(this.wingPhase-.94);
    const pulse = this.id==='tide';
    if (this.tail) {
      this.tail.rotation.set(phase*fan*.62+.09*air,
        -.10*this.bank+fan*Math.sin(t*1.78*frequency),
        .11*Math.sin(t*2.82*frequency));
      if (pulse) this.tail.scale.y=1+.14*phase;
    }
    if (pulse) this.face.scale.set(1+.06*phase,1-.095*phase,1+.06*phase);
    const wave = reducedMotion ? 0 : Math.sin(this.wingPhase);
    for (const wing of this.wings) {
      const beat = .09*(this.formSpread-1) + wave*(.24+air*.32) - wing.side*.043*this.bank;
      wing.mesh.quaternion.setFromAxisAngle(WING_HINGE_AXIS, wing.side*beat*wing.beat);
    }
    this.haloRing.rotation.y = t*.9;
  }

  dispose(): void {
    disposeSubtree(this.group);
    this.accent.dispose();
    this.featherMat.dispose();
    this.goldMat.dispose();
    this.markings.dispose();
    this.group.removeFromParent();
  }
}
