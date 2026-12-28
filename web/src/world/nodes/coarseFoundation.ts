import * as THREE from 'three';
import type { CompanionRoam } from './CompanionRoam';
import { figurePaint } from '../render/painterly/figure';
import { eyeOpening } from './PetPortrait';
import { starterPortrait } from './coarseStarterPortrait';
import pets from './art/pets.mesh.json';
import { unpackMesh } from './art/meshpack';
import { getGroundContactAoTexture } from '../render/pbrMaterials';
import type { GroundTravelController } from '../render/GroundTravelController';
import type { EvolutionStage } from '../rpg/evolution';
import { WORLD_ISLANDS } from '@/world/graph/worldContent';

const GEM_COLORS = ['#8ae3bb', '#a5dcff', '#ffe29c', '#72f4ed', '#bbbaff', '#ffada1', '#ffdc72'];
const GEM_THRESHOLDS = [1, 4, 7, 10, 13, 17, 21];

// The pads are sculpted around a unit ellipsoid, scaled at the ankle.
// The terrain solver uses these same radii for every pose.
const pawWidth = .166, pawHeight = .112, pawLength = .207;
const ankleDrop = .509, pawOffset = .07;

export default class CoarseFoundation {
  private readonly body = new THREE.Group();
  private readonly limbs: { pivot: THREE.Group; paw: THREE.Mesh; phase: number }[] = [];
  private readonly wings: THREE.Group[] = [];
  private readonly footLevels = new Float32Array(4);
  private readonly modules: THREE.MeshLambertMaterial[] = [];
  private readonly forms = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  private clock = 0;
  private time = 0;
  private air = 0;
  private gait = 0;
  private readonly sculpt: {
    portrait: ReturnType<typeof starterPortrait>;
    saddle: THREE.Mesh;
    contact: THREE.Mesh;
    flank: THREE.MeshLambertMaterial;
    vanes: THREE.MeshLambertMaterial;
    trim: THREE.MeshLambertMaterial;
    glazing: THREE.MeshLambertMaterial;
  };

  private readonly group: THREE.Group;
  private readonly roam: CompanionRoam;
  private readonly formation: THREE.Vector3;

  get saddleHeight(): number {
    const { saddle } = this.sculpt;
    return this.body.position.y + saddle.position.y + saddle.scale.y;
  }

  constructor(compact: boolean, group: THREE.Group, roam: CompanionRoam, formation: THREE.Vector3) {
    this.group = group;
    this.roam = roam;
    this.formation = formation;
    this.group.add(this.body);
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(1.54,2.47),
      new THREE.MeshBasicMaterial({map:getGroundContactAoTexture(),transparent:true,opacity:.64,depthWrite:false,
        polygonOffset:true,polygonOffsetFactor:-1}));
    const flank = figurePaint('#29b8ce', 'story');
    const vanes = figurePaint('#ffffff', 'story', {vertexColors:true,emissive:'#247e94',emissiveIntensity:.15});
    contact.visible = false;
    contact.name = 'starter-contact';
    contact.rotation.x = -Math.PI/2;
    contact.layers.set(1);
    this.group.add(contact);
    const trim = figurePaint('#b8a36a', 'plain', { emissive: '#997c3d', emissiveIntensity: 0.18,
    });
    const glazing = figurePaint('#6fd9db', 'wing', { emissive: '#247e94',
      emissiveIntensity: 0.55, transparent: true, opacity: 0.71, side: THREE.DoubleSide, depthWrite: false,
    });
    const barrel = unpackMesh(pets.cubBody);
    const torso = new THREE.Mesh(barrel, flank);
    torso.name = 'starter-flank';
    torso.castShadow = torso.receiveShadow = true;
    this.body.add(torso);
    const saddle = new THREE.Mesh(new THREE.SphereGeometry(1,compact ? 12 : 24,compact ? 8 : 14), trim);
    saddle.scale.set(.4,.13,.61);
    saddle.position.set(0,.96,-.08);
    saddle.name = 'starter-saddle';
    this.body.add(saddle);
    const portrait = starterPortrait(this.body);
    this.sculpt = { portrait, saddle, contact, flank, vanes, trim, glazing };
    const harness = new THREE.Mesh(unpackMesh(pets.cubHarness),portrait.paint);
    harness.castShadow = harness.receiveShadow = true;
    this.body.add(harness);
    const legs = [unpackMesh(pets.cubHock),unpackMesh(pets.cubForeleg)];
    const pad = unpackMesh(pets.cubPaw);
    const flightFeathers = unpackMesh(pets.cubWing);
    for (const side of [-1, 1]) {
      for (const front of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side*.29,.621,front*.61);
        const leg = new THREE.Mesh(legs[front>0 ? 1 : 0],portrait.paint);
        leg.scale.x = side;
        const paw = new THREE.Mesh(pad,portrait.paint);
        paw.scale.set(pawWidth,pawHeight,pawLength);
        paw.position.set(0,-ankleDrop,pawOffset);
        paw.name = 'starter-hoof';
        paw.castShadow = leg.castShadow = true;
        pivot.add(leg,paw);
        this.limbs.push({ pivot, paw, phase: front === side ? 0 : Math.PI });
        this.body.add(pivot);
      }
      const wing = new THREE.Group();
      wing.name = side<0 ? 'starter-left-wing' : 'starter-right-wing';
      wing.position.set(side * 0.34, 0.86, 0.31);
      const fan = new THREE.Mesh(flightFeathers,vanes);
      fan.scale.x = side;
      fan.receiveShadow = true;
      wing.add(fan);
      this.wings.push(wing);
      this.body.add(wing);
    }
    const inset = new THREE.IcosahedronGeometry(0.123, compact ? 0 : 1);
    for (const [index, color] of GEM_COLORS.entries()) {
      const module = figurePaint('#294055', 'plain', { emissive: color, emissiveIntensity: 0 });
      this.modules.push(module);
      const gem = new THREE.Mesh(inset, module);
      gem.position.set(0, 0.98 + Math.sin(index * 0.53) * 0.08, 0.71 - index * 0.249);
      gem.scale.set(0.60, 1, 0.81);
      this.body.add(gem);
    }
    const [young, resonant, spines] = this.forms;
    const bud = new THREE.IcosahedronGeometry(0.15, compact ? 0 : 1);
    const crest = new THREE.ConeGeometry(0.13, 0.58, compact ? 5 : 8);
    const spine = new THREE.OctahedronGeometry(0.15);
    for (const side of [-1, 1]) {
      const shortCrest = new THREE.Mesh(bud, glazing);
      shortCrest.position.set(side * 0.24, 1.8, 0.9);
      shortCrest.position.sub(portrait.head.position);
      young.add(shortCrest);
      for (let i = 0; i < 3; i++) {
        const plate = new THREE.Mesh(crest, i === 1 ? glazing : trim);
        plate.position.set(side * (0.18 + 0.23 * i), 1.3 - i * 0.06, -0.28 - i * 0.32);
        plate.rotation.z = -side * (0.34 + i * 0.29);
        resonant.add(plate);
        const sliver = new THREE.Mesh(spine, glazing);
        sliver.position.set(side * (0.32 + 0.16 * i), 0.93 - i * 0.12, -0.28 - i * 0.40);
        sliver.scale.set(0.44, i % 2 ? 1.8 : 0.67, 1.1);
        sliver.rotation.z = side * (0.35 + i * 0.23);
        spines.add(sliver);
      }
    }
    for (const branch of this.forms) {
      branch.visible = false;
      (branch === young ? portrait.head : this.body).add(branch);
    }
  }

  sync(progress: Readonly<Record<string, boolean | undefined>>): void {
    let count = 0;
    for (const site of WORLD_ISLANDS) if (progress[site.chapterId] === true) count++;
    for (let index = 0; index < this.modules.length; index++) {
      const powered = count >= GEM_THRESHOLDS[index];
      const material = this.modules[index];
      material.emissiveIntensity = powered ? 0.94 : 0;
      material.color.set(powered ? GEM_COLORS[index] : '#294055');
    }
  }

  setQuality(form: EvolutionStage): void {
    const { flank, glazing, vanes, trim } = this.sculpt;
    const evolved = form.stage > 0;
    flank.color.set(evolved ? form.formAccent : '#29b8ce').multiplyScalar(evolved ? .72 : 1);
    glazing.emissive.set(evolved ? form.formAccent : '#247e94');
    glazing.emissiveIntensity = .34 + form.stage * .06;
    vanes.emissive.copy(glazing.emissive);
    vanes.emissiveIntensity = .15 + form.stage * .035;
    trim.color.set(form.stage > 1 ? '#edcb73' : '#b8a36a');
    this.forms[0].visible = evolved;
    this.forms[1].visible = form.stage > 1;
    this.forms[2].visible = form.stage === 1;
  }

  // Work in the traveller's local frame. The mount and the duel have their
  // own placement; never feed the companion's pose back into navigation.
  private settleFeet(surface: Pick<GroundTravelController,'sampleVisualGround'>) {
    const owner=this.group.parent!;
    const {x,y,z}=owner.position;
    const c=Math.cos(owner.rotation.y), s=Math.sin(owner.rotation.y);
    const scale=this.group.scale.x;
    const pc=Math.cos(this.group.rotation.y), ps=Math.sin(this.group.rotation.y);
    let center=0;
    for (let i=0;i<4;i++) {
      const {x:dx,z:dz}=this.limbs[i].pivot.position;
      const u=this.group.position.x+(pc*dx+ps*(dz+pawOffset))*scale;
      const v=this.group.position.z+(pc*(dz+pawOffset)-ps*dx)*scale;
      const h=surface.sampleVisualGround(x+c*u+s*v,z-s*u+c*v)-y;
      if (!Number.isFinite(h) || Math.abs(h)>.62) return false;
      this.footLevels[i]=h;
      center+=h*.25;
    }
    const [a,b,d,e]=this.footLevels;
    // Stay airborne at a ledge instead of stretching a leg down the cliff.
    if (Math.max(a,b,d,e)-Math.min(a,b,d,e)>.58*scale) return false;
    this.formation.y=this.group.position.y=center;
    // Offset in world units even on a miniature, so the shadow clears a
    // woven rug without floating above the stair treads.
    this.sculpt.contact.position.y=.03/scale;
    this.sculpt.contact.rotation.set(-Math.PI/2-Math.atan((b+e-a-d)/(2.44*scale)),0,
      Math.atan((d+e-a-b)/(1.16*scale)),'ZXY');
    return true;
  }

  update(dt: number, riding: boolean, flying: boolean, speed: number, reducedMotion: boolean,
    surface: Pick<GroundTravelController,'sampleVisualGround'> | undefined, immersion: number, skim: number, blend: number) {
    const ridden = riding || flying;
    if (!reducedMotion) this.time += dt;
    const moving = THREE.MathUtils.smoothstep(speed,.08,2.25);
    this.gait = reducedMotion ? 0 : THREE.MathUtils.lerp(this.gait,moving,blend);
    this.air = THREE.MathUtils.lerp(this.air, flying ? 1 : skim, blend);
    if (!reducedMotion) this.clock += dt * (3.2 + Math.min(speed, 12) * (riding ? .72 : 1.48));
    const t = reducedMotion ? 0 : this.time;
    const run = this.gait * (1-this.air);
    const idle = reducedMotion ? 0 : (1-this.gait)*(1-this.air);
    const {head, gaze, ears, brush} = this.sculpt.portrait;
    gaze.scale.y = eyeOpening(t);
    const breath = idle*Math.sin(t*2.63);
    const glance = idle * Math.sin(t*1.26) * Math.sin(t*.71);
    head.rotation.set(this.roam.bow*.48 + .038*breath + .05*run*Math.sin(2*this.clock-.7) - .087*this.air,
      .29*glance, .094*glance + .035*run*Math.sin(this.clock),'YXZ');
    head.position.y = 1.425 + .017*breath - .101*this.roam.bow;
    brush.rotation.y = Math.sin(t*2.82) * (.24*idle+.15*run) + .12*run*Math.sin(this.clock-1.4);
    brush.rotation.x = .131*idle*Math.sin(t*2.1-.3) + run*(.11+.118*Math.sin(this.clock-.62)) - .29*this.air;
    brush.rotation.z = .12*idle*Math.cos(t*2.82-.71) + .073*this.air*Math.cos(t*4.16);
    for (let i=0; i<2; i++) {
      const twitch = Math.max(0, 1-Math.abs((t+i*.29)%4.24-1.27)*4.1);
      ears[i].rotation.z = (i ? -1 : 1)*(.25*idle*twitch*Math.sin(22*t) + .048*breath);
      ears[i].rotation.x = -.23*this.air - .12*run + .095*run*Math.sin(this.clock-.45);
    }
    const grounded = !!surface && !!this.group.parent && !ridden && !immersion && this.settleFeet(surface);
    this.sculpt.contact.visible = grounded;
    const wingPhase = t*8.32;
    this.body.position.y = reducedMotion ? 0 : flying ? .051*Math.sin(wingPhase-.91)
      : riding ? .025*run*Math.sin(2*this.clock)
        : Math.sin(this.clock) * (grounded ? .014 : .051);
    for (let i=0; i<this.limbs.length; i++) {
      const limb = this.limbs[i];
      const step = run * Math.sin(this.clock + limb.phase) * (ridden ? 0.44 : 0.28);
      limb.pivot.rotation.x = step + this.air * ((i%2 ? .24 : .48) + .032*Math.sin(wingPhase-.3));
      const lift = .092*run*moving*Math.max(0,Math.cos(this.clock+limb.phase));
      const c=Math.cos(limb.pivot.rotation.x), s=Math.sin(limb.pivot.rotation.x);
      // Keep a supporting paw flatter than the upper leg. The exposed toes
      // tuck back in flight, and the heel rolls when this foot lifts.
      limb.paw.rotation.x = -.73*step + lift*1.27 + .087*this.air;
      const sole = limb.pivot.rotation.x + limb.paw.rotation.x;
      const hoof = ankleDrop*c + pawOffset*s + Math.hypot(pawHeight*Math.cos(sole),pawLength*Math.sin(sole));
      limb.pivot.position.y = grounded ? hoof+lift-this.body.position.y
        +(this.footLevels[i]-this.group.position.y)/this.group.scale.x : riding ? hoof+lift-this.body.position.y : .62;
    }
    const spread = this.air;
    const beat = Math.sin(wingPhase) + .115*Math.sin(wingPhase*2-.53);
    for (let index=0; index<2; index++) {
      const wing = this.wings[index];
      const side = index === 0 ? -1 : 1;
      wing.rotation.z = side * THREE.MathUtils.lerp(.36 + breath*.043 + run*.049*Math.sin(this.clock-.52),
        reducedMotion ? 0 : beat * .39, spread);
      wing.rotation.y = side * THREE.MathUtils.lerp(.86, .082+.073*Math.cos(wingPhase-.26),spread);
      wing.rotation.x = spread * .091 * Math.sin(wingPhase-.94);
    }
  }

}
