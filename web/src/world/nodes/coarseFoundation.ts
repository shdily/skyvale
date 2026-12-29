import * as THREE from 'three';
import type { CompanionRoam } from './CompanionRoam';
import type { PartnerReactions } from './partnerReactions';
import { figurePaint } from '../render/painterly/figure';
import { nearLodge } from '../render/lodgeSites';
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
  private readonly wingAngles = new THREE.Euler();
  private readonly wingFlight = new THREE.Quaternion();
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

  // Keep the sculpt's joint layout in its own optional asset module.
  get shoreRig() {
    const { portrait, contact } = this.sculpt;
    return {
      trunk: this.body, head: portrait.head, muzzle: portrait.mask, tail: portrait.brush,
      contact, wings: this.wings, paws: this.limbs.map(limb=>limb.paw),
    };
  }

  private readonly group: THREE.Group;
  private readonly roam: CompanionRoam;
  private readonly formation: THREE.Vector3;

  get saddleHeight(): number {
    const { saddle } = this.sculpt;
    return this.body.position.y + saddle.position.y + saddle.scale.y;
  }

  constructor(compact: boolean, group: THREE.Group, roam: CompanionRoam, formation: THREE.Vector3,
              response?: PartnerReactions) {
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
      // At full stature the fan spans over two metres. Offer the outer
      // feathers just above the hinge, forward and clear of the muzzle.
      if (side > 0) response?.bindRigid({
        mask: portrait.mask, head: portrait.head, wing: fan, hinge: wing, highFive: [.50,.13,.856],
      });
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
    // The pet and the traveller can be several treads apart. Measure the
    // available leg extension against the ground below the pet itself.
    const wx=x+c*this.group.position.x+s*this.group.position.z;
    const wz=z-s*this.group.position.x+c*this.group.position.z;
    const ground=surface.sampleVisualGround(wx,wz)-y;
    // A missing field range (for example while the menu owns input) must
    // not put the pet on the sea bed or at the bottom of a cliff.
    const lodge=nearLodge(wx,wz,18);
    if (!Number.isFinite(ground) || (!lodge && Math.abs(ground)>.62)) return false;
    let center=0;
    for (let i=0;i<4;i++) {
      const {x:dx,z:dz}=this.limbs[i].pivot.position;
      const u=this.group.position.x+(pc*dx+ps*(dz+pawOffset))*scale;
      const v=this.group.position.z+(pc*(dz+pawOffset)-ps*dx)*scale;
      const h=surface.sampleVisualGround(x+c*u+s*v,z-s*u+c*v)-y;
      if (!Number.isFinite(h) || Math.abs(h-ground)>.62*scale) return false;
      this.footLevels[i]=h;
      center+=h*.25;
    }
    const [a,b,d,e]=this.footLevels;
    const span=Math.max(a,b,d,e)-Math.min(a,b,d,e);
    let grade=(b+e-a-d)/(2.44*scale);
    const v=lodge ? (wx-lodge.x)*lodge.s+(wz-lodge.z)*lodge.c : 0;
    const ramp=lodge && v>lodge.d-.4 && v<lodge.foot+1 &&
      Math.abs((wx-lodge.x)*lodge.c-(wz-lodge.z)*lodge.s)<lodge.porch;
    // As a grown animal lowers its crest, carry the extra displacement in
    // the knees. Keep the four pads and their shadow on the support plane.
    let lower=0, normalDrop=0;
    if (lodge && scale>1) {
      const reach=2.23*scale+.46;
      const amount=Math.min(.16,Math.max(0,2.34*scale-lodge.lintel+.28));
      lower=amount*(1-THREE.MathUtils.smoothstep(Math.abs(v-lodge.d),reach,reach+1.1));
      normalDrop=lower;
    }
    if (ramp) {
      // On an authored stair rotate the torso onto the supporting plane.
      // Subtract the same rise from the hoof targets and the contact patch.
      const limit=Math.abs(lodge.floor-lodge.apron)/lodge.stairRun;
      grade=THREE.MathUtils.clamp(grade,-limit,limit);
      center-=grade*pawOffset*scale;
      normalDrop=lower/Math.hypot(1,grade);
      for (let i=0;i<4;i++) {
        this.footLevels[i]-=grade*(this.limbs[i].pivot.position.z+pawOffset)*scale+lower-normalDrop;
      }
      this.group.rotateX(-Math.atan(grade));
      grade=0;
    } else if (span>.58*scale) return false;
    this.formation.y=this.group.position.y=center-lower;
    this.sculpt.contact.position.y=(.03+normalDrop)/scale;
    this.sculpt.contact.rotation.set(-Math.PI/2-Math.atan(grade),0,
      Math.atan((d+e-a-b)/(1.16*scale)),'ZXY');
    return true;
  }

  // The companion can be several metres ahead of its owner. Fold at the
  // pet's own approach to the porch, including the angled lakeside stairs.
  private porchFold() {
    const owner = this.group.parent;
    if (!owner) return 0;
    const {x, z} = this.group.position;
    const c = Math.cos(owner.rotation.y), s = Math.sin(owner.rotation.y);
    const wx = owner.position.x + c*x + s*z, wz = owner.position.z - s*x + c*z;
    const lodge = nearLodge(wx, wz, 12);
    if (!lodge) return 0;
    const dx = wx-lodge.x, dz = wz-lodge.z;
    const u = dx*lodge.c - dz*lodge.s, v = dx*lodge.s + dz*lodge.c;
    const outside = Math.max(Math.abs(u)-lodge.half, -lodge.d-v, v-lodge.foot);
    return 1 - THREE.MathUtils.smoothstep(outside, 1.95, 3.75);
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
    const tuck = flying ? 0 : this.porchFold();
    const sweep = THREE.MathUtils.lerp(1.4, 1.53, tuck);
    const flex = .008 + .012*breath + .013*run*Math.sin(this.clock-.52);
    // The hinge slides over the shoulder as it opens. Keep the tips
    // raised through the intermediate sweep, especially on touchdown.
    const shoulder = .39 - .03*spread + .18*spread*(1-spread);
    const stroke = reducedMotion ? 0 : beat*.39 + .5*(1-spread);
    for (let index=0; index<2; index++) {
      const wing = this.wings[index];
      const side = index === 0 ? -1 : 1;
      // Turn the broad fan upright before sweeping it along the flank.
      // Yaw alone drives the inner feathers through the opposite shoulder.
      wing.position.set(side*shoulder, .91 - .05*spread, .43 - .12*spread);
      wing.quaternion.setFromEuler(this.wingAngles.set(1.54, side*sweep, side*flex, 'YXZ'));
      if (spread > 0) {
        this.wingFlight.setFromEuler(this.wingAngles.set(.091*Math.sin(wingPhase-.94),
          side*(.082+.073*Math.cos(wingPhase-.26)), side*stroke, 'XYZ'));
        wing.quaternion.slerp(this.wingFlight, spread);
      }
    }
  }

}
