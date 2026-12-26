import * as THREE from 'three';
import { CompanionRoam, type CompanionRange } from './CompanionRoam';
import { guideLodgeCompanion } from '../render/lodgeSites';
import { figurePaint } from '../render/painterly/figure';
import { eyeOpening, starterPortrait } from './PetPortrait';
import pets from './art/pets.mesh.json';
import { unpackMesh } from './art/meshpack';
import { getGroundContactAoTexture } from '../render/pbrMaterials';
import type { GroundTravelController } from '../render/GroundTravelController';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { KNOWLEDGE_NODES, type KnowledgeProgress } from '../learning/knowledge';
import { trainingAppearance, type TrainingForm } from '../learning/companionTraining';

// The pads are sculpted around a unit ellipsoid, scaled at the ankle.
// The terrain solver uses these same radii for every pose.
const pawWidth = .166, pawHeight = .112, pawLength = .207;
const ankleDrop = .509, pawOffset = .07;

/** 小岚兽的可骑地面骨架，位于旅人坐骑姿态的骨盆下方。 */
export class FoundationCompanion {
  readonly group = new THREE.Group();
  readonly roam = new CompanionRoam();
  private readonly body = new THREE.Group();
  private readonly limbs: { pivot: THREE.Group; paw: THREE.Mesh; phase: number }[] = [];
  private readonly wings: THREE.Group[] = [];
  private readonly footLevels = new Float32Array(4);
  private readonly contact = new THREE.Mesh(new THREE.PlaneGeometry(1.54,2.47),
    new THREE.MeshBasicMaterial({map:getGroundContactAoTexture(),transparent:true,opacity:.64,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1}));
  private readonly modules: THREE.MeshLambertMaterial[] = [];
  private readonly localPosition = new THREE.Vector3();
  private readonly formation = new THREE.Vector3();
  private readonly flank = figurePaint('#29b8ce', 'story');
  private readonly vanes = figurePaint('#ffffff', 'story', {vertexColors:true,emissive:'#247e94',emissiveIntensity:.15});
  private readonly trimMaterial: THREE.MeshLambertMaterial;
  private readonly wingMaterial: THREE.MeshLambertMaterial;
  private readonly forms = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  private formScale = 1;
  private jitter = 0;
  private clock = 0;
  private time = 0;
  private air = 0;
  private gait = 0;
  private readonly portrait: ReturnType<typeof starterPortrait>;
  private readonly saddle: THREE.Mesh;

  // Both characters share the traveller's frame. Include growth and flight bob.
  get saddleHeight(): number {
    return this.group.position.y + this.group.scale.y *
      (this.body.position.y + this.saddle.position.y + this.saddle.scale.y);
  }


  constructor(compact: boolean) {
    this.group.name = 'foundation-companion';
    this.group.visible = false;
    this.group.add(this.body);
    this.contact.visible = false;
    this.contact.name = 'starter-contact';
    this.contact.rotation.x = -Math.PI/2;
    this.contact.layers.set(1);
    this.group.add(this.contact);
    const trim = figurePaint('#b8a36a', 'plain', { emissive: '#997c3d', emissiveIntensity: 0.18,
    });
    const glazing = figurePaint('#6fd9db', 'wing', { emissive: '#247e94',
      emissiveIntensity: 0.55, transparent: true, opacity: 0.71, side: THREE.DoubleSide, depthWrite: false,
    });
    this.trimMaterial = trim;
    this.wingMaterial = glazing;
    const barrel = unpackMesh(pets.cubBody);
    const torso = new THREE.Mesh(barrel, this.flank);
    torso.name = 'starter-flank';
    torso.castShadow = torso.receiveShadow = true;
    this.body.add(torso);
    this.saddle = new THREE.Mesh(new THREE.SphereGeometry(1,compact ? 12 : 24,compact ? 8 : 14), trim);
    this.saddle.scale.set(.4,.13,.61);
    this.saddle.position.set(0,.96,-.08);
    this.saddle.name = 'starter-saddle';
    this.body.add(this.saddle);
    this.portrait = starterPortrait(this.body);
    const harness = new THREE.Mesh(unpackMesh(pets.cubHarness),this.portrait.paint);
    harness.castShadow = harness.receiveShadow = true;
    this.body.add(harness);
    const legs = [unpackMesh(pets.cubHock),unpackMesh(pets.cubForeleg)];
    const pad = unpackMesh(pets.cubPaw);
    const flightFeathers = unpackMesh(pets.cubWing);
    for (const side of [-1, 1]) {
      for (const front of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side*.29,.621,front*.61);
        const leg = new THREE.Mesh(legs[front>0 ? 1 : 0],this.portrait.paint);
        leg.scale.x = side;
        const paw = new THREE.Mesh(pad,this.portrait.paint);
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
      const fan = new THREE.Mesh(flightFeathers,this.vanes);
      fan.scale.x = side;
      fan.receiveShadow = true;
      wing.add(fan);
      this.wings.push(wing);
      this.body.add(wing);
    }
    const inset = new THREE.IcosahedronGeometry(0.123, compact ? 0 : 1);
    for (const [index, node] of KNOWLEDGE_NODES.entries()) {
      const module = figurePaint('#294055', 'plain', { emissive: node.reward.color });
      this.modules.push(module);
      const gem = new THREE.Mesh(inset, module);
      gem.position.set(0, 0.98 + Math.sin(index * 0.53) * 0.08, 0.71 - index * 0.249);
      gem.scale.set(0.60, 1, 0.81);
      this.body.add(gem);
    }
    const [young, resonant, unstable] = this.forms;
    const bud = new THREE.IcosahedronGeometry(0.15, compact ? 0 : 1);
    const crest = new THREE.ConeGeometry(0.13, 0.58, compact ? 5 : 8);
    const spine = new THREE.OctahedronGeometry(0.15);
    for (const side of [-1, 1]) {
      const shortCrest = new THREE.Mesh(bud, glazing);
      shortCrest.position.set(side * 0.24, 1.8, 0.9);
      shortCrest.position.sub(this.portrait.head.position);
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
        unstable.add(sliver);
      }
    }
    for (const branch of this.forms) {
      branch.visible = false;
      (branch === young ? this.portrait.head : this.body).add(branch);
    }
  }

  sync(progress: KnowledgeProgress): void {
    for (const [index, node] of KNOWLEDGE_NODES.entries()) {
      const powered = progress[node.id] === true;
      const material = this.modules[index];
      material.emissiveIntensity = powered ? 0.94 : 0;
      material.color.set(powered ? node.reward.color : '#294055');
    }
  }

  setQuality(quality?: TrainingForm): void {
    const look = quality ? trainingAppearance(quality) : undefined;
    const faded = quality === 'forgotten';
    this.flank.color.set(look?.accent ?? '#29b8ce').multiplyScalar(look ? 0.48 : 1);
    this.flank.color.multiplyScalar(1.13 - 0.30 * (look?.roughness ?? 0.35));
    this.wingMaterial.emissive.set(look?.accent ?? '#247e94');
    this.wingMaterial.emissiveIntensity = 0.34 * (look?.intensity ?? 1);
    this.wingMaterial.opacity = 0.71 * (look?.opacity ?? 1);
    this.vanes.emissive.copy(this.wingMaterial.emissive);
    this.vanes.emissiveIntensity = .15 * (look?.intensity ?? 1);
    this.trimMaterial.color.set(faded ? '#a8b8b0' : '#b8a36a');
    for (const material of [this.flank, this.vanes, this.trimMaterial, this.portrait.paint, ...this.modules]) {
      material.opacity = faded ? look!.opacity : 1;
      if (material.transparent !== faded) {
        material.transparent = faded;
        material.depthWrite = !faded;
        material.needsUpdate = true;
      }
    }
    this.formScale = look?.scale ?? 1;
    this.jitter = look?.jitter ?? 0;
    this.forms[0].visible = quality === 'underfit';
    this.forms[1].visible = quality === 'converged';
    this.forms[2].visible = quality === 'overfit' || quality === 'diverged' || quality === 'forgotten';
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
    this.contact.position.y=.03/scale;
    this.contact.rotation.set(-Math.PI/2-Math.atan((b+e-a-d)/(2.44*scale)),0,
      Math.atan((d+e-a-b)/(1.16*scale)),'ZXY');
    return true;
  }

  update(dt: number, visible: boolean, riding: boolean, flying: boolean, speed: number, reducedMotion: boolean,
    surface?: Pick<GroundTravelController,'sampleVisualGround'>, immersion = 0, range?: CompanionRange): void {
    const wasVisible = this.group.visible;
    this.group.visible = visible;
    if (!visible) {this.roam.reset(); return;}
    if (!reducedMotion) this.time += dt;
    const ridden = riding || flying;
    const skim = THREE.MathUtils.smoothstep(immersion, .04, .73);
    this.localPosition.set(ridden ? 0 : 1.02 + .28*skim, flying ? -0.61 : ridden ? 0 : 0.22 + immersion,
      ridden ? 0.18 : 0.16);
    const blend = reducedMotion || !wasVisible ? 1 : 1 - Math.exp(-dt * 13);
    // Solve from the unconstrained pose each frame. Feeding the corrected
    // offset back into the lerp causes the pet to stick to the front steps.
    this.formation.lerp(this.localPosition,blend);
    this.group.position.copy(this.formation);
    this.roam.step(this.group.parent, this.group.position,
      ridden || immersion || reducedMotion ? undefined : range,dt,speed,false);
    this.group.rotation.y=this.roam.turning;
    // Lower the head to investigate plants. Pitching the torso would lever
    // the hind feet off a flat path and detach a rider from the saddle.
    if (this.roam.pace>0) speed=this.roam.pace;
    const moving = THREE.MathUtils.smoothstep(speed,.08,2.25);
    this.gait = reducedMotion ? 0 : THREE.MathUtils.lerp(this.gait,moving,blend);
    this.air = THREE.MathUtils.lerp(this.air, flying ? 1 : skim, blend);
    if (!reducedMotion) this.clock += dt * (3.2 + Math.min(speed, 12) * (riding ? .72 : 1.48));
    const t = reducedMotion ? 0 : this.time;
    const run = this.gait * (1-this.air);
    const idle = reducedMotion ? 0 : (1-this.gait)*(1-this.air);
    const {head, gaze, ears, brush} = this.portrait;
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
    if (!ridden && this.group.parent) guideLodgeCompanion(this.group.parent,this.group.position);
    const scale = (ridden ? 1 : 0.55) * this.formScale;
    this.group.scale.setScalar(THREE.MathUtils.lerp(this.group.scale.x, scale, blend));
    const grounded = !!surface && !!this.group.parent && !ridden && !immersion && this.settleFeet(surface);
    this.contact.visible = grounded;
    const wingPhase = t*8.32;
    this.body.position.y = reducedMotion ? 0 : flying ? .051*Math.sin(wingPhase-.91)
      : riding ? .025*run*Math.sin(2*this.clock)
        : Math.sin(this.clock) * (grounded ? .014 : .051);
    this.body.position.x = reducedMotion ? 0 : Math.sin(this.clock * 4.7) * this.jitter;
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

  dispose(): void {
    disposeSubtree(this.group);
    this.group.removeFromParent();
  }
}
