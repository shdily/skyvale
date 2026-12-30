import { FlightSeat } from './FlightSeat';
import * as THREE from 'three';
import { CompanionRoam, CompanionStride, type CompanionRange } from './CompanionRoam';
import { companionSweepClear } from './companionSpace';
import type { PartnerAction } from './partnerActions';
import { PartnerReactions } from './partnerReactions';
import { guideLodgeCompanion } from '../render/lodgeSites';
import { disposeSubtree, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import type { companionById } from '@/world/rpg/modelCompanions';
import { evolutionStageView } from '../rpg/evolution';
import { familiarCornea } from './FamiliarSurfaces';
import { figurePaint } from '../render/painterly/figure';
import { eyeOpening, HdPet, joinOrnaments, type PetAction } from './PetPortrait';
import type { HdHandle } from './hdActors';
import { setHdPetForm } from './hdPetForm';
import type { GroundTravelController } from '../render/GroundTravelController';
import { unpackMesh } from './art/meshpack';
import pets from './art/familiars.mesh.json';

type Companion = NonNullable<ReturnType<typeof companionById>>;
type Surface = Pick<GroundTravelController, 'sampleVisualGround'> & Partial<CompanionRange>;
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

/** Animated field and shoulder familiar, with visual differences by species and evolution stage. */
export class ModelCompanion {
  readonly roam = new CompanionRoam();
  private readonly stride = new CompanionStride();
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
  private actor?: HdPet;
  private disposed = false;
  private readonly response = new PartnerReactions(this.group);
  private flank = 1;
  private checkedFlank?: 'field' | 'paused';

  get hd(): HdHandle | undefined { return this.actor?.handle; }
  private readonly seat = new FlightSeat();

  seatForFlight(reduced:boolean):number {
    return this.seat.place(this.group,this.hd,this.body.height,
      reduced ? 0 : this.bank,reduced ? 0 : .034*Math.sin(this.wingPhase-.57));
  }
  get partnerAction() { return this.response.action; }
  get partnerPhase() { return this.response.progress; }

  interactionLift(action: PartnerAction) { return this.response.lift(action, this.actor); }

  interactWithPlayer(action: PartnerAction, player: THREE.Object3D) {
    return !this.disposed && !!this.id && this.response.begin(action, player, this.actor, this.flank);
  }

  cancelInteraction() {
    if (this.response.active) this.actor?.resumeAfterGesture();
    this.response.reset();
  }

  playAction(action: PetAction, seconds?: number) {
    this.response.play(action, seconds);
  }

  private time = 0;
  private stage = 0;
  private formScale = 1;
  // All four extents are metres. Measure the neutral sculpt exactly once.
  // Animated wings, breathing and ornament halos must never drive resizing.
  readonly body = {radius:.42, front:.48, back:.52, height:.68, hover:true};
  private readonly rest = {radius:.42, front:.48, back:.52, height:.68};
  private updateBody() {
    const {rest, body, formScale} = this;
    body.radius = rest.radius * formScale;
    body.front = rest.front * formScale;
    body.back = rest.back * formScale;
    body.height = rest.height * formScale;
    body.hover = !this.actor?.grounded;
    this.group.scale.setScalar(formScale);
  }
  private formSpread = 1;

  constructor() {
    this.group.name = 'model-companion';
    this.face.name = 'familiar-head';
    this.group.visible = false;
  }

  setSpecies(pet: Companion | undefined, stage?: number | string): void {
    if (this.disposed) return;
    // The foundation companion has its own four-foot rig and saddle.
    if (pet?.id === 'foundation') pet = undefined;
    this.group.visible = !!pet;
    if (this.id !== pet?.id) this.response.reset();
    const form = pet ? evolutionStageView(pet.id, typeof stage === 'number' ? stage : 0) : undefined;
    if (this.id === pet?.id && this.stage === (form?.stage ?? 0)) return;
    if (this.actor && form && this.id === pet?.id) {
      this.stage = form.stage;
      this.formScale = 1 + this.stage * .06;
      this.updateBody();
      setHdPetForm(this.actor.handle, form);
      return;
    }
    // Detach pooled meshes before a traversal can dispose their shared GPU data.
    this.response.bindRigid();
    this.actor?.handle.release();
    this.actor = undefined;
    this.id = pet?.id;
    this.stage = form?.stage ?? 0;
    const oldGeometry = new Set<THREE.BufferGeometry>();
    this.group.traverse(part => {
      if (part instanceof THREE.Mesh) oldGeometry.add(part.geometry);
      if (part instanceof THREE.Sprite) part.material.dispose();
    });
    for (const geometry of oldGeometry) geometry.dispose();
    this.group.clear();
    this.face.clear();
    this.face.scale.setScalar(1);
    this.face.rotation.set(0,0,0);
    this.previousHeading = NaN;
    this.flank=1;
    this.checkedFlank=undefined;
    this.bank = 0;
    this.airborne = this.speedBlend = 0;
    this.wings.length = this.eyes.length = 0;
    this.tail = undefined;
    this.roam.reset();
    this.stride.reset();
    this.haloRing.clear();
    if (!pet || pet.id === 'foundation') return;

    const kind = pet.id;
    this.profile = motion[kind];
    this.formScale = 1 + this.stage * .06;
    this.formSpread = 1 + this.stage * .12;
    this.actor = HdPet.acquire(kind, this.group);
    if (this.actor) {
      // The pack contract specifies metres at rest. Use a conservative
      // swept footprint until the mesh is resident. Never resize by device.
      const height = this.actor.model.heightM;
      this.rest.height = height;
      this.rest.radius = height * (this.actor.grounded ? .54 : .82);
      this.rest.front = height * .9;
      this.rest.back = height * 1.1;
      this.updateBody();
      if (form) setHdPetForm(this.actor.handle, form);
      return;
    }

    const glow = new THREE.Color(pet.accent);
    if (form && this.stage) glow.lerp(new THREE.Color(form.formAccent), .68);
    this.accent.color.copy(glow);
    this.accent.emissive.copy(glow);
    this.accent.emissiveIntensity = .15 + this.stage * .04;
    this.featherMat.color.set('#ffffff');
    if (this.stage) this.featherMat.color.lerp(glow, .14);
    this.featherMat.emissive.copy(glow);
    this.goldMat.color.set(this.stage > 1 ? '#ffdb85' : '#d8b46a');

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
    const mask = new THREE.Mesh(unpackMesh(pets[kind]),this.markings);
    mask.name = 'familiar-mask';
    this.face.add(mask);
    this.group.add(this.face);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeometry, this.markings);
      eye.position.set(side*ex*.001,ey*.001,ez*.001);
      eye.scale.set(rx*.001,this.eyeHeight,.014);
      eye.rotation.set(0,side*yaw,side*slant,'YXZ');
      this.eyes.push(eye);
      this.face.add(eye);
    }
    this.addFormSignature(pet.shape);
    if (this.stage > 0) {
      const shards = new THREE.OctahedronGeometry(0.051);
      const shardCount = this.stage > 1 ? 7 : 4;
      for (let index = 0; index < shardCount; index++) {
        const bearing = index * 2 * Math.PI / shardCount;
        const radius = this.stage > 1 ? .27 : .22;
        const shard = new THREE.Mesh(shards, this.stage > 1 ? this.goldMat : this.accent);
        shard.position.set(radius * Math.cos(bearing), 0.02 + 0.065 * Math.sin(index * 1.4), radius * Math.sin(bearing));
        shard.scale.set(0.58, this.stage > 1 ? 1.62 : 1.13, 0.72);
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
      wing.name = side < 0 ? 'familiar-left-wing' : 'familiar-right-wing';
      wing.position.set(side*wx*.001,wy*.001,wz*.001);
      wing.scale.x=side;
      if (side > 0) this.response.bindRigid({mask, wing});
      this.wings.push({mesh:wing,side,beat});
      this.group.add(wing);
    }
    this.tail = new THREE.Mesh(unpackMesh(pets[`${kind}Tail`]),this.featherMat);
    this.tail.position.set(0,rig.tail[0]*.001,rig.tail[1]*.001);
    this.group.add(this.tail);
    // Public vertices and the rig offsets above were authored in metres
    // and millimetres respectively. Ignore the sprite and floating jewellery.
    const bounds = new THREE.Box3();
    for (const mesh of [torso,mask,this.tail,...this.wings.map(wing=>wing.mesh)]) {
      mesh.updateMatrix();
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrix));
    }
    this.rest.radius = Math.max(-bounds.min.x,bounds.max.x);
    this.rest.front = Math.max(0,bounds.max.z);
    this.rest.back = Math.max(0,-bounds.min.z);
    this.rest.height = bounds.max.y-bounds.min.y;
    this.updateBody();
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: glow,
      transparent: true,
      opacity: .12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    aura.scale.set(0.68, 0.68, 1);
    this.group.add(aura);
    this.group.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      part.castShadow = (part.material as THREE.Material).opacity === 1;
      part.receiveShadow = true;
    });
  }

  private addFormSignature(shape: Companion['shape']): void {
    if (!this.stage) return;
    const robust = this.stage > 1;
    const count = robust ? 6 : 3;
    const uneven = !robust;
    const signature = new THREE.Group();
    const geometry = shape === 'shell' ? new THREE.CylinderGeometry(0.072, 0.105, 0.038, 6)
      : shape === 'bird' || shape === 'ray' ? new THREE.ConeGeometry(0.048, 0.28, 6)
        : shape === 'sprout' ? new THREE.SphereGeometry(0.085, 10, 7) : new THREE.OctahedronGeometry(0.082, robust ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count;
      const part = new THREE.Mesh(geometry, i % 2 ? this.accent : this.goldMat);
      const radius = robust ? 0.18 : 0.13 + (i % 2) * 0.15;
      part.position.set(Math.cos(angle) * radius, 0.03 + (uneven ? Math.cos(angle) * 0.11 : 0.04), Math.sin(angle) * radius);
      part.rotation.set(0.20 + angle, angle, uneven ? -0.77 + i * 0.32 : 0.40 * Math.cos(angle));
      if (shape === 'sprout') part.scale.set(1.15, 0.27, robust ? 1.86 : 1.12);
      else if (shape === 'ray') part.scale.set(1.82, 0.48, 0.65);
      else if (uneven) part.scale.set(0.47, 1.6, 0.63);
      signature.add(part);
    }
    this.group.add(signature);
  }

  update(dt: number, flying: boolean, reducedMotion: boolean, phoneEscort = false,
    range?: CompanionRange, speed = 0, surface?: Surface, immersion = 0, held?: {x:number;z:number}): void {
    if (this.disposed || !this.group.visible) {this.roam.reset(); this.stride.reset(); this.response.reset(); return;}
    this.response.restore();
    // Formation changes still need travel time with ornamental motion off.
    // A zero-time call explicitly places the initial pose for portraits.
    const smooth = !dt ? 1 : 1-Math.exp(-dt*11);
    const stride = Math.min(dt,.05) / .30;
    this.airborne = !dt ? Number(flying) :
      THREE.MathUtils.clamp(this.airborne + (flying ? stride : -stride),0,1);
    this.speedBlend = THREE.MathUtils.lerp(this.speedBlend, THREE.MathUtils.smoothstep(speed,.3,8),smooth);
    const air = THREE.MathUtils.smoothstep(this.airborne,0,1);
    const [frequency,lift,tilt,fan] = this.profile;
    if (!reducedMotion) {
      this.time += dt;
      // Maintaining phase prevents a jump at the precise frame of takeoff.
      this.wingPhase += dt*frequency*(4.6+air*6.4+this.speedBlend*.89);
    }
    const t = reducedMotion ? 0 : this.time;
    const orbit = !flying && this.actor?.grounded ? 0 : Math.sin(t*.63);
    const hover = reducedMotion ? 0 : lift*Math.sin(this.wingPhase-.57);
    const side = Math.max(1.12, .88 + this.body.radius, .86 + .73*this.body.front);
    const following = side + (phoneEscort ? .12 : 0) + orbit*.085;
    const owner=this.group.parent;
    // Reserve a clear approach before posing the palm. Check once per stop
    // and again on entering a menu, where exploration is disabled and
    // telemetry may still describe the last stride. Keep the chosen side
    // through the take, withdrawal and the first stride away.
    const space=range ?? surface;
    const mode=range ? 'field' : 'paused';
    if (flying || held || (range && speed>.08)) this.checkedFlank=undefined;
    else if (owner && this.checkedFlank!==mode && !this.response.active && space?.petPathClear) {
      const clear=(sign:number)=>companionSweepClear(space,owner,sign*following,-.48,0,
        sign*(.43+.36*this.body.front),.33+.22*this.body.front,-sign*2.12,this.body);
      if (!clear(this.flank) && clear(-this.flank)) this.flank*=-1;
      this.checkedFlank=mode;
    }
    this.group.position.set(THREE.MathUtils.lerp(following, Math.max(1.84,side+.34) + orbit*.058, air),
      1.64+air*.70+hover, THREE.MathUtils.lerp(-.48+orbit*.15, -.62+orbit*.06, air));
    // Combat and trials stop exploration, but the follower still has feet.
    // Keep supporting callers that provide one controller for both purposes.
    const footing = this.actor?.grounded
      ? surface ?? (range && 'sampleVisualGround' in range ? range as CompanionRange & Surface : undefined)
      : undefined;
    const ground = !flying && footing;
    if (ground) this.group.position.y = 0;
    if (!flying && !held) this.group.position.x*=this.flank;
    this.roam.step(this.group.parent,this.group.position,
      flying || reducedMotion || this.response.active ? undefined : range,dt,speed,!ground,this.body);
    const lean = reducedMotion ? 0 : this.speedBlend*.19 + .034*Math.sin(t*2.25);
    const sway = reducedMotion || ground ? 0 : .074*Math.sin(t*1.64)*(1-air);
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
    this.group.scale.setScalar(this.formScale);
    const halfHeight = this.actor ? this.actor.model.heightM * this.group.scale.y * .5 : 0;
    // Apply water support before publishing the contact surface. Otherwise
    // the solved palm stays behind as the scene raises the companion.
    const waterLift = .58 * immersion;
    const airborneY = 1.64+air*.70+hover-halfHeight;
    if (!ground) this.group.position.y = (footing ? air*airborneY : this.group.position.y-halfHeight) + waterLift;
    this.response.place(dt, reducedMotion, !!ground, flying, halfHeight);
    if (!flying && this.group.parent) {
      guideLodgeCompanion(this.group.parent,this.group.position);
      if (held) { this.group.position.x = held.x; this.group.position.z = held.z; }
      else if (!this.response.active) space?.fitCompanionSlot?.(this.group.parent,this.group.position,
        this.group.rotation.y,this.body);
    }
    if (this.actor) {
      // Public familiars are centred on their torso. HD rigs have a foot origin.
      if (ground && !air && !immersion && !held && !this.response.active && this.roam.activity==='following') {
        speed=this.stride.follow(this.group,this.body,space,dt,reducedMotion);
      } else this.stride.reset();
      if (ground) {
        this.group.rotation.x = this.group.rotation.z = 0;
        if (immersion || air) this.actor.settle(this.group,ground);
        else this.stride.settle(this.group,ground,this.actor.model.heightM);
        this.group.position.y = THREE.MathUtils.lerp(this.group.position.y,airborneY,air) + waterLift;
      }
      if (this.response.active) this.actor.resumeAfterGesture();
      this.response.pose(this.actor, dt, reducedMotion, this.roam, speed, flying);
      this.response.finish(this.actor, !!ground);
      return;
    }
    this.face.rotation.x += .36 * this.response.bow;
    const open = eyeOpening(t) * (1 - this.response.soften);
    for (const eye of this.eyes) eye.scale.y = this.eyeHeight*open;
    const phase = reducedMotion ? 0 : Math.sin(this.wingPhase-.94);
    const pulse = this.id==='tide';
    if (this.tail) {
      this.tail.rotation.set(phase*fan*.62+.09*air,
        -.10*this.bank+fan*Math.sin(t*1.78*frequency) + .6 * this.response.wag,
        .11*Math.sin(t*2.82*frequency));
      if (pulse) this.tail.scale.y=1+.14*phase;
    }
    if (pulse) this.face.scale.set(1+.06*phase,1-.095*phase,1+.06*phase);
    const wave = reducedMotion ? 0 : Math.sin(this.wingPhase);
    for (const wing of this.wings) {
      const beat = .09*(this.formSpread-1) + wave*(.24+air*.32) - wing.side*.043*this.bank
        + (wing.side < 0 ? .76 : .16) * this.response.raise;
      wing.mesh.quaternion.setFromAxisAngle(WING_HINGE_AXIS, wing.side*beat*wing.beat);
    }
    this.haloRing.rotation.y = t*.9;
    this.response.finish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.response.reset();
    this.response.bindRigid();
    this.actor?.handle.release();
    this.actor = undefined;
    disposeSubtree(this.group);
    this.group.clear();
    this.accent.dispose();
    this.featherMat.dispose();
    this.goldMat.dispose();
    this.markings.dispose();
    this.group.removeFromParent();
  }
}
