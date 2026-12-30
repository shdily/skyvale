import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { attachLeafDrake } from './art/leafDrake';
import { dressTraveller, type AdventurerRig } from './art/travellerMesh';
import { travellerById, type TravellerId, type Traveller } from '../rpg/travellers';
import { activeAppearance, type TravellerAppearance } from '../rpg/travellerAppearance';
import { getHdModel } from './assetRegistry';
import type { HdHandle } from './hdActors';
import { FieldBattlePose, FieldBattleRig, HdTraveller, PartnerPose } from './hdTraveller';
import type { ActionEvent, ActionState } from '../combat/actionTypes';
import type { PartnerAction } from './partnerActions';
import { TravelCloth } from './travelCloth';
import { FlightWake } from './flightWake';
import type { GroundTelemetry } from '../render/GroundTravelController';
import { getGroundContactAoTexture } from '@/world/render/pbrMaterials';
import { figurePaint, figureOutdoors } from '../render/painterly/figure';
import { getGlowOrbTexture } from '@/scene3d/shared/studioKit';



const TWO_PI = 2 * Math.PI;
const STEP_ATTACK_TIME = 0.49;
const HIP_OFFSET_Y = .02;
const ANKLE_HEIGHT = .10;
const TARGET_HEIGHT = 1.38;
const SWING_SAMPLES = 7;

const fieldFollowers = new Set(['model-companion','foundation-companion','visiting-partner']);

// The exploration group stays in its original scene. Save the visible pose
// once so a paused return frame can precede the next terrain controller tick.
class FieldSession {
  readonly pose = new FieldBattlePose();
  readonly telemetry: GroundTelemetry = {
    speed:0, boosting:false, flying:false, strafe:0, climb:0, yawRate:0,
  };
  readonly previous = new THREE.Vector3();
  readonly local = new THREE.Vector3();
  readonly direction = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private readonly visibility = new Map<THREE.Object3D,boolean>();
  private readonly restore: (() => void)[] = [];
  private yaw?: number;
  rig?: FieldBattleRig;

  constructor(private readonly root: THREE.Group, avatar: THREE.Group, private readonly lantern: THREE.Group) {
    const save = (node: THREE.Object3D) => {
      const p = node.position.clone(), q = node.quaternion.clone(), s = node.scale.clone();
      const matrix = node.matrixAutoUpdate ? undefined : node.matrix.clone();
      const {visible,castShadow} = node;
      this.restore.push(() => {
        node.position.copy(p);
        node.quaternion.copy(q);
        node.scale.copy(s);
        if (matrix) node.matrix.copy(matrix);
        node.visible = visible;
        node.castShadow = castShadow;
      });
    };
    save(root);
    save(lantern);
    avatar.traverse(save);
    this.hideFollowers();
  }

  hideFollowers() {
    for (const node of this.root.children) {
      if (node !== this.lantern && !fieldFollowers.has(node.name)) continue;
      if (!this.visibility.has(node)) this.visibility.set(node,node.visible);
      node.visible = false;
    }
  }

  sample(step: number, point: THREE.Vector3, yaw: number, state: ActionState, reduced: boolean) {
    const t = this.telemetry;
    const forward = this.direction.set(Math.sin(yaw),0,Math.cos(yaw));
    if (this.yaw !== undefined && step > 0) {
      const x = point.x-this.previous.x, z = point.z-this.previous.z;
      const distance = Math.hypot(x,z);
      // A dash can relocate the hero several metres in a single tick.
      // Keep that translation out of the leg cycle and cloth velocity.
      t.speed = distance < step*18 ? distance/step : 0;
      t.strafe = distance > 1e-6 ? (x*forward.z-z*forward.x)/distance : 0;
      t.yawRate = Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw))/step;
    } else if (this.yaw === undefined) t.speed = state.player.moving ? 4.5 : 0;
    this.previous.copy(point);
    this.yaw = yaw;
    this.pose.step(step,state,t.strafe,reduced);
    if (this.pose.fall) t.speed = 0;
    this.local.copy(point);
    const parent = this.root.parent;
    if (parent) {
      parent.updateWorldMatrix(true,false);
      this.inverse.copy(parent.matrixWorld).invert();
      this.local.applyMatrix4(this.inverse);
      forward.transformDirection(this.inverse);
    }
    return Math.atan2(forward.x,forward.z);
  }

  finish() {
    for (const reset of this.restore) reset();
    for (const [node,visible] of this.visibility) node.visible = visible;
    this.root.updateWorldMatrix(true,true);
  }
}

type ResolvedTheme = 'light' | 'dark';
const COMPANION_COLORS = ['#ffc878', '#8ce8f5', '#82e6b0', '#caa8ff'] as const;

/** Sculpt a high-resolution tailored flowing RPG mantle with curved shoulder wrap, asymmetric swallowtail taper & deep organic pleats (ZERO boxy trapezoid bib!). */
function makeDrapedPanel(
  topW: number,
  botW: number,
  length: number,
  archBack: number,
  rippleAmp: number,
  phase = 0,
  swallowPeak = 0.085,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1, length, 48, 44);
  // Shift top edge to y = 0, hanging downward to y = -length (uv.y = 1 at top, uv.y = 0 at bottom hem!)
  geo.translate(0, -length * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const pleats = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i); // -0.5 .. +0.5
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, -y / length)); // 0 at top, 1 at hem
    const absU = Math.abs(u * 2); // 0 at center, 1 at side edge
    // Graceful cinched shoulder line flaring organically like woven velvet drapery
    const flare = Math.pow(t, 0.78) * (1.0 + 0.12 * Math.sin(t * Math.PI));
    const w = THREE.MathUtils.lerp(topW, botW, flare);
    const x = u * w;
    // Curved shoulder yoke drop along top edge so cape flows organically off the collar (NO horizontal board bar!)
    const shoulderDrop = Math.pow(absU, 1.7) * 0.075 * (1.0 - t * 0.65);
    // Natural curved chevron/pointed royal cloak hem (gracefully longer at center back, sweeping up cleanly along flanks!)
    const hemLift = Math.pow(absU, 1.65) * swallowPeak * Math.pow(t, 0.9);
    // Wrap deeply around upper back & shoulders, releasing into billowing pleated folds
    const wrapZ = Math.pow(absU, 1.9) * (0.092 * (1.0 - t * 0.55) + 0.030) - Math.pow(t, 0.88) * archBack;
    pleats[i] = (
      Math.sin(u * Math.PI * 6.0 + phase) * 0.58
      + Math.cos(u * Math.PI * 10.0 - phase * 0.7) * 0.30
      + Math.sin(u * Math.PI * 3.0 + t * 1.4) * 0.12
    );
    const fold = pleats[i] * rippleAmp * Math.pow(t, 0.95);
    // Let the shoulder seam sit between the cowl and the tunic.
    const standOff = 0.025 * (1 - THREE.MathUtils.smoothstep(t, .16, .45));
    pos.setXYZ(i, x, y - shoulderDrop + hemLift, wrapZ + fold - standOff);
  }
  geo.setAttribute('aPleat',new THREE.BufferAttribute(pleats,1));
  geo.computeVertexNormals();
  return geo;
}

function createTraveller(look: Traveller, appearance: TravellerAppearance) {
  const root = new THREE.Group();
  root.name = 'adventurer_asset';
  root.userData.traveller = look.id;
  root.userData.appearance = appearance.entityId;
  const model = getHdModel(appearance.entityId);
  if (model && (model.kind !== 'traveller' || model.rig !== 'humanoid')) throw new Error('Invalid HD traveller');
  if (!model && appearance.entityId !== look.id) throw new Error('Unregistered traveller appearance');
  const painted = figurePaint('#ffffff', 'story', { vertexColors: true, side: THREE.DoubleSide });
  if (model) {
    const hero = new HdTraveller(root, model);
    return { root, hero, rig: undefined, painted, materials: [painted], drake: undefined };
  }
  const rig = dressTraveller(root, look.id, painted);
  if (look.id === 'alder' || look.id === 'reef' || look.id === 'dusk') {
    const drake = look.id === 'alder' ? attachLeafDrake(rig.chest) : undefined;
    return { root, hero: undefined, rig, painted, materials: [painted], drake };
  }
  // The embroidered, swaying panels use a separate UV and pleat shader.
  const brocadeCapeMat = figurePaint(look.cape, 'voyager', { side: THREE.DoubleSide });
  const ridingCoatMat = figurePaint(look.lining, 'tails', { side: THREE.DoubleSide });
  const length = { rowan: .74, reef: .37, clover: .43, dusk: .967 }[look.id];
  const mantle = new THREE.Mesh(makeDrapedPanel(0.41, 0.72, length, 0.21, 0.048, 0.35, 0.11), brocadeCapeMat);
  mantle.name = 'voyager-mantle';
  mantle.position.set(0, 0.022, -0.010);
  rig.scarf.add(mantle);

  // Graceful split swallowtail riding coat tails underneath the mantle
  for (const [side, joint] of [[-1, rig.coat_l], [1, rig.coat_r]] as const) {
    if (look.id === 'clover') continue;
    const tail = new THREE.Mesh(makeDrapedPanel(0.23, 0.29, 0.435, 0.125, 0.030, side * 1.1, 0.07), ridingCoatMat);
    tail.name = side < 0 ? 'voyager-left-tail' : 'voyager-right-tail';
    tail.rotation.y = -side * 0.16;
    joint.add(tail);
  }

  root.traverse(child => { if (child instanceof THREE.Mesh) child.castShadow = true; });
  return { root, hero: undefined, rig, painted, materials: [painted, brocadeCapeMat, ridingCoatMat] };
}

function batchRigidParts(joint: THREE.Object3D, material: THREE.MeshLambertMaterial) {
  const parts: THREE.BufferGeometry[] = [];
  function collect(parent: THREE.Object3D, transform: THREE.Matrix4) {
    for (const part of [...parent.children]) {
      if (part.name) continue;
      part.updateMatrix();
      const local = new THREE.Matrix4().multiplyMatrices(transform, part.matrix);
      if (part instanceof THREE.Group) {
        collect(part, local);
        if (!part.children.length) parent.remove(part);
      } else if (part instanceof THREE.Mesh && part.material.emissive.getHex() === 0) {
        const g: THREE.BufferGeometry = part.geometry.clone().applyMatrix4(local);
        const size = g.getAttribute('position').count;
        if (!g.index) g.setIndex(Array.from({length: size}, (_, i) => i));
        if (!g.hasAttribute('color')) {
          const rgb = new THREE.BufferAttribute(new Float32Array(size * 3), 3);
          const {r, g: green, b} = part.material.color;
          for (let i = 0; i < size; i++) rgb.setXYZ(i, r, green, b);
          g.setAttribute('color', rgb);
        }
        parts.push(g);
        parent.remove(part);
      }
    }
  }
  collect(joint, new THREE.Matrix4());
  if (parts.length) {
    const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
    if (!geometry) throw new Error('Incompatible adventurer geometry on ' + joint.name);
    joint.add(new THREE.Mesh(geometry, material));
  }
}
// Classic outfits use rigid boots. Plan the two feet before solving the
// knees: a support point belongs to the ground, not to the turning hip.
class StepTarget {
  private readonly anchor = new THREE.Vector3();
  private planted = false;
  private home = 0;
  private unloaded = false;
  private readonly last = new THREE.Vector3();
  x = 0;
  z = 0;
  height = 0;
  toe = 0;
  get recovering() { return this.home>0; }
  get drift() { return Math.hypot(this.x,this.z); }

  reset() {
    this.planted = this.unloaded = false;
    this.x = this.z = this.height = this.toe = this.home = 0;
  }

  settle(delay: number) {
    this.home = .14 + delay;
    this.last.set(this.x,delay ? 0 : this.height,this.z);
  }

  plan(root: THREE.Vector3, yaw: number, hips: THREE.Group, leg: THREE.Group,
       dt: number, speed: number, phase: number, swing: number, stride: number, lift: number) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const {x:sx,z:sz} = hips.scale;
    const offset = leg.position.x;
    const dx = this.anchor.x-root.x, dz = this.anchor.z-root.z;
    const x = (dx*c-dz*s)/sx-offset, z = (dz*c+dx*s)/sz;
    if (!speed) {
      // Recover the unloaded leg first, then put the other one underneath
      // the pelvis. Both settle in the rest pose, even after a hard stop.
      this.home = Math.max(0,this.home-dt);
      if (this.planted && (!this.home || this.home>=.14) && Math.hypot(x,z)<.38) {
        // During an in-place turn the waiting heel remains in world space
        // until the opposite foot has landed and can accept the weight.
        this.x = x;
        this.z = z;
        this.last.set(x,0,z);
        return;
      }
      const t = Math.min(1,this.home/.14);
      const q = t*t*(3-2*t);
      this.x = this.last.x*q;
      this.z = this.last.z*q;
      this.height = this.home>.14 ? Math.max(0,this.height-3*dt)
        : this.last.y*q + Math.min(.046,Math.hypot(this.last.x,this.last.z)*.52)*Math.sin(Math.PI*t);
      this.toe = 0;
      this.unloaded = false;
      this.planted = this.home === 0 || (t === 1 && this.height === 0);
    } else if (phase<swing || this.unloaded) {
      if (phase<swing) this.unloaded = false;
      const t = this.unloaded ? 0 : phase/swing;
      // A stick can jump straight from neutral to a full sprint. Bound the
      // approach to the toe arc instead of snapping both feet to its extremes.
      const travel = (.62+1.2*speed)*dt;
      this.x += THREE.MathUtils.clamp(-this.x,-travel,travel);
      this.z += THREE.MathUtils.clamp(-stride*Math.cos(Math.PI*t)-this.z,-travel,travel);
      const clearance = this.unloaded ? .028 : lift*Math.sin(Math.PI*t);
      this.height += THREE.MathUtils.clamp(clearance-this.height,-3*dt,2*dt);
      this.toe = this.height * 2.1 * Math.cos(Math.PI*t);
      this.planted = false;
      return;
    } else {
      this.height = this.toe = 0;
      if (this.planted) {
        // Keep a little extra reach for the outside leg on a slow turn.
        if (Math.hypot(x,z)<(speed<=2.5 ? .59 : .495) && x*Math.sign(offset)>-.32) {
          this.x = x;
          this.z = z;
          return;
        }
        // A sharp pivot or an accelerating push-off may exhaust the leg
        // before the nominal toe-off. Lift before taking another foothold.
        this.planted = false;
        this.unloaded = true;
        this.height = Math.min(.028,dt*2);
        return;
      }
      const travel = (.62+1.2*speed)*dt;
      this.x += THREE.MathUtils.clamp(-this.x,-travel,travel);
      this.z += THREE.MathUtils.clamp(stride*(1-2*(phase-swing)/(1-swing))-this.z,-travel,travel);
      this.planted = true;
    }
    if (this.planted) {
      const x = (offset+this.x)*sx, z = this.z*sz;
      this.anchor.set(root.x+c*x+s*z,0,root.z+c*z-s*x);
    }
  }

  limit(leg: number) {
    return HIP_OFFSET_Y + ANKLE_HEIGHT + this.height + Math.sqrt(leg*leg-this.x*this.x-this.z*this.z);
  }
}

/** Sculpted AAA High-Fantasy Adventurer Rig. Root coordinates sit cleanly on the ground. */
export class PlayerAdventurer {
  readonly group = new THREE.Group();
  private field?: FieldSession;
  private classicBattle?: FieldBattleRig;
  private readonly cloth = new TravelCloth();
  private wake?: FlightWake;
  private leafTail?: THREE.Object3D;
  private avatar: THREE.Group;
  private pending?: ReturnType<typeof createTraveller>;
  private classic?: AdventurerRig;
  private hero?: HdTraveller;
  private appearance: TravellerAppearance;
  private readonly partner = new PartnerPose(() => {
    if (this.hero) this.hero.refreshPartner();
    else if (this.traveller.id === 'alder') this.poseBow();
  });
  private readonly lastGround = new THREE.Vector3();
  private lastEpoch?: number;
  private readonly gaze = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private looking = false;

  get hd(): HdHandle | undefined { return this.pending?.hero?.handle ?? this.hero?.handle; }
  get ready() { return !this.pending && (this.hero?.ready ?? true); }
  get displayName() { return this.appearance.name; }
  private get rig(): AdventurerRig {
    if (!this.classic) throw new Error('A packed traveller has no classic rig');
    return this.classic;
  }
  /** One call per action, synchronised with the companion's own controller.
   * The lift is measured in world metres above the moving actor's origin. */
  interactWithPartner(action: PartnerAction, actor: THREE.Object3D, liftM?: number) {
    this.greeting = 0;
    this.hero?.cancelGesture();
    if (action === 'assist') this.triggerFire();
    else {
      this.attackElapsed = STEP_ATTACK_TIME;
      this.swingArc.visible = false;
    }
    this.partner.start(action,actor,liftM);
  }

  cancelPartnerAction() {
    if (this.partner.active && this.partner.action === 'assist') {
      this.hero?.cancelGesture();
      this.attackElapsed = STEP_ATTACK_TIME;
      this.swingArc.visible = false;
    }
    this.partner.clear();
  }
  private ownMaterials: THREE.Material[];
  private traveller: Traveller;
  private readonly relativeBow = new THREE.Quaternion();
  private readonly bowDirection = new THREE.Euler();
  private drake?: (t: number) => void;
  private readonly protectionMaterial = new THREE.MeshBasicMaterial({
    color: '#82d0d3',
    opacity: 0,
    wireframe: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly protection = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.protectionMaterial);
  private readonly companion = new THREE.Group();
  private readonly companionCore = figurePaint(COMPANION_COLORS[0], 'plain', { emissive: COMPANION_COLORS[0] });
  private readonly companionHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.145,0.0085,5,24),figurePaint('#dfc080'));
  private readonly companionOuterHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.195,0.006,5,24),figurePaint('#ebd29c'));
  private readonly trailMaterial = new THREE.MeshBasicMaterial({
    color: '#ffd59c',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  });
  private readonly swingGeometry = new THREE.BufferGeometry();
  private readonly swingPosition = new THREE.BufferAttribute(new Float32Array(SWING_SAMPLES * 6), 3);
  private readonly swingColor = new THREE.BufferAttribute(new Float32Array(SWING_SAMPLES * 8), 4);
  private readonly swingArc = new THREE.Mesh(this.swingGeometry, this.trailMaterial);
  private readonly footShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.94), new THREE.MeshBasicMaterial({
    map: getGroundContactAoTexture(), transparent: true, opacity: 0.72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1,
  }));
  private readonly swingFrames = Array.from({ length: SWING_SAMPLES }, () => ({
    tip: new THREE.Vector3(),
    grip: new THREE.Vector3(),
  }));
  private swingHead = 0;
  private swingCount = 0;
  private reduceMotion: boolean;
  private elapsed = 0;
  private gait = 0;
  private pace = 0;
  private sprint = 0;
  private saddle = 0;
  private airborne = 0;
  private jumpPose = false;
  private stepCycle = 0;
  private readonly leftStep = new StepTarget();
  private readonly rightStep = new StepTarget();
  private striding = false;
  private standingHip = 0;
  private turn = 0;
  private attackElapsed = STEP_ATTACK_TIME;
  private flash = 0;

  constructor(reduceMotion: boolean, id?: TravellerId, appearance = activeAppearance(id)) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'player-adventurer';
    this.traveller = travellerById(id);
    this.appearance = appearance;
    const sculpted = createTraveller(this.traveller, appearance);
    this.avatar = sculpted.root;
    this.leafTail = this.avatar.getObjectByName('leafTail');
    this.drake = sculpted.drake;
    this.classic = sculpted.rig;
    this.hero = sculpted.hero;
    this.ownMaterials = sculpted.materials;
    this.group.add(this.avatar);

    this.footShadow.rotation.x = -Math.PI / 2;
    this.footShadow.position.y = 0.03;
    // Contact occlusion lies on the terrain. Planar reflection cameras sample
    // layer 0, where imitating the contact plane would produce depth speckles.
    this.footShadow.layers.set(1);
    this.footShadow.visible = !this.hero;
    this.group.add(this.footShadow);

    this.protection.position.y = 1.19;
    this.protection.scale.set(.91, 1.41, .85);
    this.protection.visible = false;
    const indices: number[] = [];
    for (let i = 0; i < SWING_SAMPLES - 1; i++) {
      const offset = i * 2;
      indices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
    }
    this.swingPosition.setUsage(THREE.DynamicDrawUsage);
    this.swingColor.setUsage(THREE.DynamicDrawUsage);
    this.swingGeometry.setAttribute('position', this.swingPosition);
    this.swingGeometry.setAttribute('color', this.swingColor);
    this.swingGeometry.setIndex(indices);
    this.swingArc.frustumCulled = false;
    this.swingArc.visible = false;
    this.group.add(this.protection, this.swingArc);

    // Delicate jewel-scale Celestial Armillary Lantern tucked gracefully off-flank so it never intrudes into 1:1 8K center crops!
    this.companion.position.set(-1.08, 1.94, -0.48);
    this.companionHalo.name = 'inner-orbit';
    this.companionOuterHalo.name = 'outer-orbit';
    const gimbalMat = this.companionHalo.material;
    this.companionHalo.rotation.x = Math.PI * 0.30;
    this.companionOuterHalo.rotation.set(-0.55, 0.48, 0);
    const innerMeridian = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.007, 5, 22), gimbalMat);
    innerMeridian.rotation.set(0.45, Math.PI * 0.5, 0.22);
    // Multi-faceted cut starlight crystal octahedron jewel with engraved gold equatorial bezel & inner cyan-gold prism glow (ZERO plain flat white oval egg!)
    this.companionCore.emissiveIntensity = 1.35;
    const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), this.companionCore);
    coreGem.scale.set(0.76, 1.26, 0.76);
    const gemCollar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.006, 5, 16), gimbalMat);
    gemCollar.rotation.x = Math.PI * 0.5;
    this.companion.add(gemCollar);
    // Seated flush gold cardinal bezel sockets & engraved finials attached cleanly onto the 128-seg gimbal ring (ZERO detached floating cones!)
    const cageGroup = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TWO_PI;
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 4), gimbalMat);
      socket.position.set(Math.cos(a) * 0.145, 0, Math.sin(a) * 0.145);
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.036, 16), gimbalMat);
      finial.position.set(Math.cos(a) * 0.165, 0, Math.sin(a) * 0.165);
      finial.rotation.z = -Math.PI * 0.5;
      finial.rotation.y = -a;
      cageGroup.add(socket, finial);
    }
    const polarAxis = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.29, 14), gimbalMat);
    const crownBead = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), gimbalMat);
    crownBead.position.y = 0.145;
    const baseBead = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), gimbalMat);
    baseBead.position.y = -0.145;
    const crownSpire = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.038, 16), gimbalMat);
    crownSpire.position.y = 0.168;
    const baseSpire = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.038, 16), gimbalMat);
    baseSpire.rotation.x = Math.PI;
    baseSpire.position.y = -0.168;
    const companionAura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: '#ffe5a8',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    companionAura.scale.set(0.46, 0.46, 1);
    this.companion.add(coreGem, innerMeridian, polarAxis, crownBead, baseBead, cageGroup, crownSpire, baseSpire, companionAura, this.companionHalo, this.companionOuterHalo);
    batchRigidParts(this.companion, sculpted.painted);
    this.group.add(this.companion);
    this.setCompanionStage(0);
    this.applyTheme('dark');
  }

  /** Swap only the local rig. Pets, camera follow, contacts and combat keep their root. */
  setTraveller(id: TravellerId) {
    const appearance = activeAppearance(id);
    if (this.pending?.root.userData.appearance === appearance.entityId) return false;
    this.cancelPending();
    if (id === this.traveller.id && appearance.entityId === this.appearance.entityId) return false;
    const next = travellerById(id);
    const built = createTraveller(next, appearance);
    if (built.hero) {
      // Keep the current rig and foot IK live until the new actor has a
      // posed frame in this renderer. Picker previews use a separate pool.
      this.pending = built;
      built.root.visible = false;
      this.group.add(built.root);
      void built.hero.handle.ready.then(() => {
        if (this.pending !== built) return;
        this.pending = undefined;
        this.commitTraveller(next,appearance,built);
      }, () => {
        if (this.pending === built) this.cancelPending();
      });
    } else this.commitTraveller(next,appearance,built);
    return true;
  }

  private cancelPending() {
    const pending = this.pending;
    if (!pending) return;
    this.pending = undefined;
    pending.hero?.release();
    pending.root.removeFromParent();
    for (const material of pending.materials) material.dispose();
  }

  private commitTraveller(next: Traveller, appearance: TravellerAppearance, built: ReturnType<typeof createTraveller>) {
    this.resetSteps();
    this.classicBattle = undefined;
    if (this.field) this.field.rig = undefined;
    this.lastEpoch = undefined;
    this.hero?.release();
    this.avatar.removeFromParent();
    this.avatar.traverse(object => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    // The lantern is part of the persistent root, but shares the rig's vertex paint.
    this.companion.traverse(object => {
      if (object instanceof THREE.Mesh && object.material === this.ownMaterials[0]) object.material = built.painted;
    });
    for (const mat of this.ownMaterials) mat.dispose();
    this.avatar = built.root;
    this.leafTail = this.avatar.getObjectByName('leafTail');
    this.cloth.reset();
    this.wake?.clear();
    this.drake = built.drake;
    this.classic = built.rig;
    this.hero = built.hero;
    this.footShadow.visible = !this.hero;
    this.ownMaterials = built.materials;
    this.traveller = next;
    this.appearance = appearance;
    this.attackElapsed = STEP_ATTACK_TIME;
    this.swingArc.visible = false;
    if (this.looking) this.hero?.lookAt(this.gaze);
    if (!this.reduceMotion && !this.partner.active && !this.field) this.greet();
    this.avatar.visible = true;
    if (!this.avatar.parent) this.group.add(this.avatar);
  }

  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.hero) return this.hero.handle.root.localToWorld(out.set(0, this.appearance.height! * .61, 0));
    return this.group.localToWorld(out.set(0, TARGET_HEIGHT, 0));
  }

  eyePosition(out: THREE.Vector3) {
    return this.hero ? this.hero.eyePosition(out) : this.rig.eyes.getWorldPosition(out);
  }

  get fieldBattleHeight(): number {
    const height = this.appearance.height ?? getHdModel(this.appearance.entityId)?.heightM ?? 2.16;
    this.group.updateWorldMatrix(true,false);
    const m = this.group.matrixWorld.elements;
    return height * Math.hypot(m[4],m[5],m[6]);
  }

  beginFieldBattle() {
    if (this.field) return;
    this.field = new FieldSession(this.group,this.avatar,this.companion);
    this.cancelPartnerAction();
    this.hero?.cancelGesture();
    this.hero?.lookAt();
    this.greeting = this.flash = this.swingCount = this.swingHead = 0;
    this.attackElapsed = STEP_ATTACK_TIME;
    this.protection.visible = this.swingArc.visible = false;
    this.wake?.clear();
    this.resetSteps();
    this.lastEpoch = undefined;
    this.saddle = this.airborne = 0;
    this.group.visible = true;
    this.group.rotation.set(0,0,0);
  }

  fieldBattleEvent(event: ActionEvent) {
    if (!this.field || event.side !== 'player') return;
    this.field.pose.event(event);
    if (event.kind === 'cast' || event.kind === 'dodge' || event.kind === 'down' || event.kind === 'swap') {
      this.swingCount = this.swingHead = 0;
      this.swingArc.visible = false;
    }
  }

  updateFieldBattle(dt: number, groundPosition: THREE.Vector3, yaw: number, state: ActionState, reduced: boolean, immersion = 0) {
    const field = this.field;
    if (!field) return;
    const step = Number.isFinite(dt) ? THREE.MathUtils.clamp(dt,0,.12) : 0;
    field.hideFollowers();
    this.classicBattle?.restore();
    const heading = field.sample(step,groundPosition,yaw,state,reduced);
    // Use the exploration sampler, including the real ground callback and
    // moving gait. Overlay the action only after foot planting and cloth.
    const prior = this.reduceMotion;
    this.reduceMotion = reduced;
    this.updateGround(step,field.local,heading,field.telemetry,false,false,false,immersion);
    this.reduceMotion = prior;
    if (this.hero) field.rig = this.hero.poseFieldBattle(field.pose);
    else {
      field.rig = this.classicBattle ??= new FieldBattleRig(this.avatar);
      field.rig.apply(field.pose);
      if (this.traveller.id === 'alder') this.poseBow();
    }
    if (field.rig?.trail && !reduced) {
      if (step) this.traceSwing(field.rig.trail,field.rig);
      else this.swingArc.visible = this.swingCount > 1;
    } else this.swingHead = this.swingCount = 0;
  }

  fieldBattleOrigin(out: THREE.Vector3): boolean {
    const rig = this.field?.rig;
    if (!rig || !this.group.visible) return false;
    rig.origin(out);
    return Number.isFinite(out.lengthSq());
  }

  endFieldBattle() {
    if (!this.field) return;
    this.hero?.endFieldBattle();
    this.classicBattle?.restore();
    this.field.finish();
    this.field = undefined;
    this.swingArc.visible = false;
    this.swingHead = this.swingCount = 0;
    this.lastEpoch = undefined;
    this.resetSteps();
    this.cloth.reset();
    if (this.looking) this.hero?.lookAt(this.gaze);
  }

  getMuzzleWorldPositions(): [THREE.Vector3, THREE.Vector3] {
    const tip = this.hero?.tip ?? this.rig.attack_tip;
    return [tip.localToWorld(new THREE.Vector3()), tip.localToWorld(new THREE.Vector3(0.14, 0, -0.12))];
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
    if (!visible) {
      this.wake?.clear();
      this.partner.clear();
      this.lastEpoch = undefined;
      this.resetSteps();
    }
  }

  setOutdoor(outdoor: boolean): void {
    figureOutdoors.value = outdoor ? 1.0 : 0.0;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      this.wake?.clear();
      this.cloth.reset();
    }
  }

  applyTheme(theme: ResolvedTheme): void {
    this.companionCore.emissiveIntensity = theme === 'light' ? 1.35 : 1.65;
  }

  setCompanionStage(stage: 0 | 1 | 2 | 3): void {
    this.companionCore.color.set(COMPANION_COLORS[stage]);
    this.companionCore.emissive.set(COMPANION_COLORS[stage]);
    this.companionHalo.visible = stage >= 1;
    this.companionOuterHalo.visible = stage >= 2;
    this.companion.scale.setScalar(0.26 + stage * 0.032);
  }

  triggerFire(): void {
    this.partner.clear();
    this.hero?.play('attack');
    this.greeting = 0;
    this.attackElapsed = 0;
    this.swingHead = 0;
    this.swingCount = 0;
  }

  triggerShieldFlash(hex = '#82d0d3', strength = 1): void {
    this.protectionMaterial.color.set(hex);
    this.flash = Math.max(this.flash, THREE.MathUtils.clamp(strength, 0, 1));
  }

  private strokePhase = 0;
  private greeting = 0;

  greet() {
    if (this.hero) { this.hero.play('greet'); return; }
    this.greeting = 1.57;
  }

  interact() { if (this.hero) this.hero.play('interact'); else this.greet(); }
  pet() { if (this.hero) this.hero.play('pet'); else this.greet(); }
  triggerHit() {
    this.partner.clear();
    this.attackElapsed = STEP_ATTACK_TIME;
    this.swingArc.visible = false;
    this.hero?.play('hit');
  }
  lookAt(target?: THREE.Vector3) {
    this.looking = !!target;
    if (target) this.gaze.copy(target);
    this.hero?.lookAt(target);
  }

  // Lift the elbow clear of the cheeks and wave from the wrist. Leave the
  // sword arm free. Movement cancels a greeting with a short ease out.
  private poseGreeting(dt: number, amount: number) {
    const age = 1.57 - this.greeting;
    this.greeting = Math.max(0, this.greeting - dt);
    if (this.greeting <= 0) return;
    const weight = amount * THREE.MathUtils.smoothstep(age, 0, .31)
      * THREE.MathUtils.smoothstep(this.greeting, 0, .39);
    const wave = this.reduceMotion ? 0 : Math.sin((age-.23) * 13.4) * weight;
    const { upper_arm_l, forearm_l, hand_l, chest, head, mouth } = this.rig;
    upper_arm_l.rotation.z -= 1.33 * weight;
    upper_arm_l.rotation.x -= .51 * weight;
    forearm_l.rotation.z -= .96 * weight + .21 * wave;
    forearm_l.rotation.x -= .41 * weight;
    hand_l.rotation.z = -.25 * weight - .44 * wave;
    chest.rotation.y += .14 * weight;
    head.rotation.z += .132 * weight;
    head.rotation.y -= .18 * weight;
    mouth.scale.y += weight * .19;
  }

  updateGround(dt: number, groundPosition: THREE.Vector3, playerYaw: number,
    telemetry: GroundTelemetry, carried = false, guarded = false, riding = false, immersion = 0, arena = false): void {
    this.group.position.copy(groundPosition);
    this.group.rotation.y = playerYaw;
    if (!this.group.visible) return;
    const step = Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, .12) : 0;
    this.cloth.step(step, groundPosition, playerYaw, telemetry, this.reduceMotion || arena);
    this.partner.step(step,this.group,this.reduceMotion,!carried && !riding && immersion < .54);
    if (this.hero) {
      let speed = telemetry.speed;
      // Stick left/right is camera-relative. Only the component across the
      // actor's own heading is a sidestep (notably when fighting locked on).
      let side = this.field ? this.field.telemetry.strafe : 0;
      // A render frame may straddle several fixed physics steps, or none.
      // Consume the actual horizontal displacement of the displayed root.
      // Portrait and duel rigs have no walker and supply their own pace.
      if (telemetry.walked !== undefined && step > 0 && !carried && !riding && !arena) {
        const epoch = telemetry.travelEpoch ?? 0;
        if (this.lastEpoch === epoch) {
          const dx = groundPosition.x-this.lastGround.x, dz = groundPosition.z-this.lastGround.z;
          const distance = Math.hypot(dx,dz);
          const pace = distance/step;
          if (pace < 30) {
            speed = pace;
            if (distance > 1e-5) side = (dx*Math.cos(playerYaw)-dz*Math.sin(playerYaw))/distance;
          }
        }
        this.lastEpoch = epoch;
        this.lastGround.copy(groundPosition);
      } else if (carried || riding || arena) this.lastEpoch = undefined;
      this.hero.update(step,telemetry,carried,riding,immersion,this.reduceMotion,arena,this.cloth,speed,this.partner,side);
      if (!this.hero.ready) return;
      this.elapsed += step;
      this.updateWake(step,telemetry,carried && !arena);
      if (!this.reduceMotion) {
        this.companion.position.y = 1.94 + .036 * Math.sin(this.elapsed * 2.1);
        this.companion.rotation.y = this.elapsed * .72;
      }
      this.attackElapsed = Math.min(STEP_ATTACK_TIME, this.attackElapsed + step);
      const phase = this.attackElapsed / STEP_ATTACK_TIME;
      this.swingArc.visible = false;
      if (!this.reduceMotion && phase > .21 && phase < .67) {
        this.traceSwing(Math.sin((phase - .21) / .46 * Math.PI) * .4);
      }
      this.updateGuard(step, guarded);
      return;
    }
    this.footShadow.visible = !arena && !carried && immersion <= 0;
    this.rig.hips.rotation.x = 0;
    this.rig.hips.rotation.z = 0;

    const motion = this.reduceMotion ? 0.55 : 1;
    const dodge = riding || carried ? 0 : Math.sin((telemetry.dodgeProgress ?? 0) * Math.PI) * motion;
    const moving = telemetry.speed > .08 && !carried && !riding && !telemetry.dodgeProgress;
    const walking = moving && immersion <= .54;
    const onFoot = !carried && !riding && !telemetry.dodgeProgress && immersion <= .54;
    if (!onFoot || !step || this.lastEpoch !== telemetry.travelEpoch) this.resetSteps();
    this.lastEpoch = telemetry.travelEpoch;
    const ease = (from:number, to:number, rate:number) =>
      this.reduceMotion || !step ? to : THREE.MathUtils.damp(from, to, rate, step);
    // Keep the same stride through changes in input device or frame rate.
    // Use actual speed, including slow stick input, wall slides and upgrades.
    this.pace = ease(this.pace, moving ? telemetry.speed : 0, 18);
    const running = this.sprint = ease(this.sprint, THREE.MathUtils.smoothstep(this.pace, 2.4, 9.8), 11);
    const flyingSeat = riding && carried && telemetry.flying;
    this.saddle = flyingSeat ? 1 : ease(this.saddle, riding ? 1 : 0, 17);
    if (carried) this.jumpPose = !telemetry.flying;
    this.airborne = riding ? 0 : ease(this.airborne, carried ? 1 : 0, carried ? 13 : 20);
    this.elapsed += step;
    this.drake?.(this.reduceMotion ? 0 : this.elapsed);
    this.gait = Math.min(1, this.pace / 3.25);
    // During support the ankle moves backwards at the root's forward speed.
    // Shorten contact at high speed rather than spinning both legs faster.
    const speed = walking ? telemetry.speed : 0;
    const cadence = Math.max(Math.min(.74 + .20 * speed, 1.25 + .102 * speed, 2.56),
      Math.min(speed,2.5)*.52/(.75*this.rig.hips.scale.z));
    const advance = speed / (cadence * this.rig.hips.scale.z);
    const stride = Math.min(.375 + running * .055, advance * .26);
    const swingFraction = advance > 0 ? 1 - 2 * stride / advance : .48;
    const lift = (.114 + running * .106) * Math.sqrt(this.gait) * motion;
    const starting = walking && !this.striding;
    if (starting) this.stepCycle = swingFraction*.5;
    if (onFoot && this.striding && !walking) {
      const rightFirst = this.rightStep.height > this.leftStep.height;
      this.leftStep.settle(rightFirst ? .14 : 0);
      this.rightStep.settle(rightFirst ? 0 : .14);
    } else if (onFoot && !walking && !this.leftStep.recovering && !this.rightStep.recovering) {
      const lead = this.leftStep.drift >= this.rightStep.drift ? this.leftStep : this.rightStep;
      if (lead.drift > .018) lead.settle(0);
    }
    this.striding = walking;
    // A long render frame must still display the loaded foot before toe-off.
    if (moving && immersion < 1.2) {
      const increment = starting ? Math.min(step*cadence,.4*(1-swingFraction)) : step*cadence;
      this.stepCycle = (this.stepCycle + increment) % 1;
    }

    const phase = (this.stepCycle - swingFraction * .5) * TWO_PI;
    const breath = this.reduceMotion ? 0 : Math.sin(this.elapsed * 2.1) * 0.008;
    const breeze = this.reduceMotion ? 0 : Math.sin(this.elapsed * 1.9) * 0.045;
    const leg = -this.rig.shin_l.position.y - this.rig.ankle_l.position.y;
    const rise = Math.sin(phase) ** 2 * (.027 + .024 * running) * motion;
    const { hips, upper_leg_l, upper_leg_r } = this.rig;
    if (!riding) {
      this.leftStep.plan(groundPosition,playerYaw,hips,upper_leg_l,step,speed,this.stepCycle,swingFraction,stride,lift);
      this.rightStep.plan(groundPosition,playerYaw,hips,upper_leg_r,step,speed,(this.stepCycle+.5)%1,swingFraction,stride,lift);
    }
    const flex = stride*this.gait;
    const ceiling = Math.min(this.leftStep.limit(leg),this.rightStep.limit(leg));
    let aim = Math.min(ceiling,
      HIP_OFFSET_Y + ANKLE_HEIGHT + Math.sqrt(leg * leg - flex * flex) - (.054 - rise) * this.gait - .18 * dodge);
    if (onFoot && this.standingHip)
      aim = Math.min(ceiling,THREE.MathUtils.clamp(aim,this.standingHip-2.6*step,this.standingHip+1.85*step));
    hips.position.y = aim;
    this.standingHip = onFoot ? aim : 0;
    if (!riding) {
      this.poseLeg('l', this.leftStep, dodge);
      this.poseLeg('r', this.rightStep, dodge);
    }
    this.rig.chest.position.y = .302 * this.rig.chest.scale.y + breath * 1.24;
    this.rig.chest.rotation.set(this.gait * (0.05 + 0.12 * running), 0.10 * Math.sin(phase) * this.gait, -0.05 * telemetry.strafe * this.gait);
    // Lead a turn with the gaze, then trail the locks and mantle behind it.
    const turnRate = THREE.MathUtils.clamp((telemetry.yawRate ?? 0) * .24, -1, 1);
    this.turn = this.reduceMotion ? 0 : ease(this.turn, turnRate, 7);
    const rest = (1 - this.gait) * (1 - this.saddle) * (1 - this.airborne) * (1 - dodge);
    const atRest = this.reduceMotion ? 0 : rest;
    const glance = atRest * .26 * Math.sin(this.elapsed * .87) * Math.sin(this.elapsed * 1.41);
    const idleBeat = atRest * Math.sin(this.elapsed * 1.64);
    const flourish = this.traveller.id === 'clover' ? 1.3 : this.traveller.id === 'dusk' ? .65 : 1;
    this.rig.head.rotation.set(-this.rig.chest.rotation.x * .65 - breath * 2.5,
      -this.rig.chest.rotation.y * .35 + this.turn * .26 + glance, -.22 * glance + idleBeat * .045 * flourish);
    const blink = Math.abs((this.elapsed % 4.37) - 3.62);
    const close = this.traveller.id !== 'clover' && !this.reduceMotion;
    this.rig.lids.visible = close && blink < .056;
    this.rig.eyes.visible = !this.rig.lids.visible;
    this.rig.eyes.scale.y = close ? .76 + .24 * THREE.MathUtils.smoothstep(blink, .056, .098) : 1;

    // The arm on the planted side swings forward as that foot travels back.
    const swing = Math.sin(phase - .1) * (.32 + running * .21) * this.gait * motion;
    // Natural relaxed heroic outdoor posture (subtle athletic shoulder poise & gently bent elbows, ZERO stiff straight puppet arms!)
    this.rig.mouth.scale.y = 1 + idleBeat * .088 * flourish + this.gait * .12;
    this.rig.upper_arm_l.rotation.set(swing - 0.06 + idleBeat * .035, 0.08, -0.238 - idleBeat * .043);
    this.rig.upper_arm_r.rotation.set(-swing - 0.09 - idleBeat * .035, -0.12, 0.263 + idleBeat * .043);
    this.rig.forearm_l.rotation.set(-.22 - this.gait * .24 - atRest*.22, 0, .067*atRest);
    this.rig.chest.rotation.y -= atRest * .16;
    this.rig.head.rotation.y += atRest * .065;
    this.rig.hand_l.rotation.z = .06 * swing;
    this.rig.forearm_r.rotation.set(-0.26 - this.gait * 0.18, 0, 0);
    this.rig.hand_r.rotation.set(.94, 0, 0);

    this.rig.trail_sabre.rotation.set(0.12, 0.24, -0.18);
    // Turn out the resting boots after IK, without rotating the solved knee
    // out of its support plane during the first low-speed steps.
    this.rig.ankle_l.rotateY(-.14 * (1-this.gait));
    this.rig.ankle_r.rotateY(.14 * (1-this.gait));

    // Let each silhouette relax into a different resting pose, then release
    // the arms ahead of a strike or greeting and when the mount takes over.
    const idle = rest
      * THREE.MathUtils.smoothstep(this.attackElapsed, STEP_ATTACK_TIME*.68, STEP_ATTACK_TIME)
      * (1-THREE.MathUtils.smoothstep(immersion, .05, .65));
    const free = idle*(1-THREE.MathUtils.smoothstep(this.greeting,0,.28));
    const {upper_arm_l,upper_arm_r,forearm_l,forearm_r,hand_r,head,chest} = this.rig;
    if (this.traveller.id === 'alder') {
      upper_arm_l.rotation.z += .085*free;
      forearm_l.rotation.x -= .65*free;
      forearm_l.rotation.z += .47*free;
      upper_arm_r.rotation.z -= .19*idle;
      forearm_r.rotation.z -= .42*idle;
      forearm_r.rotation.x -= .68*idle;
      hand_r.rotation.x -= .64*idle;
      chest.rotation.y += .12*idle;
      head.rotation.y -= .36*idle;
      head.rotation.z += .088*idle;
      this.rig.trail_sabre.rotation.set(.036, .056, -.56);
      this.rig.trail_sabre.position.set(.01,-.073,.004);
    } else if (this.traveller.id === 'reef') {
      // A sailor braces the anchor against his shoulder, left hand at hip.
      upper_arm_l.rotation.z -= .136*free;
      forearm_l.rotation.x -= .35*free;
      forearm_l.rotation.z += .285*free;
      upper_arm_r.rotation.z += .43*idle;
      forearm_r.rotation.x -= .94*idle;
      hand_r.rotation.x -= .92*idle;
      hand_r.rotation.y += .79*idle;
      chest.rotation.y += .44*idle;
      head.rotation.y -= .26*idle;
      head.rotation.x -= .087*idle;
    } else if (this.traveller.id === 'clover') {
      upper_arm_l.rotation.z -= (.18+.12*idleBeat)*free;
      forearm_r.rotation.x -= 1.07*idle;
      hand_r.rotation.x -= .97*idle;
      hand_r.rotation.y += .84*idle;
      head.rotation.z -= .134*idle;
      chest.rotation.z += .074*idle;
    } else if (this.traveller.id === 'dusk') {
      upper_arm_l.rotation.x -= .42*free;
      forearm_l.rotation.z += .94*free;
      forearm_l.rotation.x -= .97*free;
      upper_arm_r.rotation.z += .064*idle;
      forearm_r.rotation.x += .02*idle;
      hand_r.rotation.x += .16*idle;
      hand_r.rotation.y += .44*idle;
      this.rig.trail_sabre.rotation.z += .48*idle;
      head.rotation.z += .097*idle;
    } else {
      upper_arm_l.rotation.z -= .36*free;
      forearm_l.rotation.z += 1.03*free;
      upper_arm_r.rotation.z += .23*idle;
      hand_r.rotation.y += .33*idle;
      head.rotation.z += .082*idle;
    }

    const fabric = this.reduceMotion ? 0 : Math.sin(phase - 0.42) * this.gait * 0.10;
    this.rig.coat_l.rotation.set(0.08 + this.gait * 0.30 + fabric + breeze * 0.4, 0, -0.065);
    this.rig.coat_r.rotation.set(0.09 + this.gait * 0.30 - fabric + breeze * 0.4, 0, 0.065);
    this.rig.scarf.rotation.set(.12 + this.gait * .49 + fabric + breeze * .7, -fabric * .4 - this.turn * .18, breeze * .35);
    const bounce = this.reduceMotion ? 0 : Math.sin(phase * 2 - .84) * this.gait * .082;
    this.rig.ponytail.rotation.set(.12 + this.gait * .34 + bounce + breeze * .62,
      breeze * .5 - this.turn * .27, fabric * .76 + this.turn * .18 - glance * .33);

    this.companion.position.y = 1.94 + breath * 4.5;
    if (!this.reduceMotion) this.companion.rotation.y = this.elapsed * 0.72;

    if (this.saddle > .001) {
      const blend = (joint:THREE.Object3D, x:number, y?:number, z?:number) => {
        const rot = joint.rotation;
        rot.x = THREE.MathUtils.lerp(rot.x,x,this.saddle);
        if (y !== undefined) rot.y = THREE.MathUtils.lerp(rot.y,y,this.saddle);
        if (z !== undefined) rot.z = THREE.MathUtils.lerp(rot.z,z,this.saddle);
      };
      const flight = flyingSeat ? telemetry.flightPose : undefined;
      const wind = flyingSeat ? (.072+.12*(flight?.pitch ?? 1))*(flight?.air ?? 1)*motion : 0;
      const bank = (flight?.bank ?? 0)*.44*motion;
      blend(this.rig.chest, riding ? .16+wind : .25, 0, bank);
      this.rig.head.rotation.x -= .68*wind;
      this.rig.head.rotation.z -= .6*bank;
      // Only the upper body follows the saddle fade after dismount. The
      // supporting leg must already reach the floor on the first stride.
      if (riding) {
        // The seat is a hard contact, including the first airborne frame.
        this.rig.upper_leg_l.rotation.set(-1.08,.06,-.61);
        this.rig.upper_leg_r.rotation.set(-1.08,-.06,.61);
        this.rig.shin_l.rotation.set(1.28,0,0);
        this.rig.shin_r.rotation.set(1.28,0,0);
        this.rig.ankle_l.rotation.set(-.13,0,0);
        this.rig.ankle_r.rotation.set(-.13,0,0);
      }
      blend(this.rig.upper_arm_l, -.54-.67*wind);
      blend(this.rig.upper_arm_r, -.56-.67*wind);
      blend(this.rig.forearm_l, -0.40);
      blend(this.rig.forearm_r, -0.40);
    }
    const lean = this.turn * this.gait * motion;
    this.rig.chest.rotation.z -= lean * .112;
    this.rig.head.rotation.z += lean * .047;
    this.rig.chest.position.x = idleBeat * .017 + .024 * Math.cos(phase) * this.gait * motion;
    this.poseGreeting(step, rest);
    if (dodge) {
      chest.rotation.x += .52 * dodge;
      head.rotation.x -= .32 * dodge;
      upper_arm_l.rotation.x += .74 * dodge;
      upper_arm_r.rotation.x -= .65 * dodge;
      this.rig.scarf.rotation.x += .81 * dodge;
    }
    if (flyingSeat) {
      this.attackElapsed = STEP_ATTACK_TIME;
      this.swingArc.visible = false;
    } else this.poseAttack(step);
    if (this.airborne > .001) {
      const sway = this.reduceMotion ? 0 : Math.sin(this.elapsed*2.8)*.035;
      const blend = (joint:THREE.Object3D, x:number) => {
        joint.rotation.x = THREE.MathUtils.lerp(joint.rotation.x,x,this.airborne);
      };
      if (this.jumpPose) {
        // Tuck the lead knee on takeoff, extend the feet on the way down.
        const tuck = THREE.MathUtils.smoothstep(telemetry.climb, -.82, .4) * motion;
        blend(chest, .09 + .13 * tuck);
        blend(this.rig.upper_leg_l, -.19 - .84 * tuck);
        blend(this.rig.upper_leg_r, -.08 - .26 * tuck);
        blend(this.rig.shin_l, .25 + .90 * tuck);
        blend(this.rig.shin_r, .16 + .92 * tuck);
        blend(upper_arm_l, .14 + .34 * tuck);
        blend(upper_arm_r, -.28 - .56 * tuck);
        upper_arm_l.rotation.z -= this.airborne * .50 * motion;
        upper_arm_r.rotation.z += this.airborne * .50 * motion;
      } else {
        const pose = telemetry.flightPose;
        const gliding = pose && pose.phase !== 'ground' ? pose : undefined;
        const pitch = gliding?.pitch ?? .84;
        const span = .76 + .28*(gliding?.climb ?? 0) - .45*(gliding?.dive ?? 0);
        this.rig.hips.rotation.x = pitch*this.airborne;
        this.rig.hips.rotation.z = (gliding?.bank ?? 0)*this.airborne*motion;
        blend(chest, -.092 + sway);
        blend(head, -.52*pitch);
        blend(this.rig.upper_leg_l, -.12);
        blend(this.rig.upper_leg_r, -.09);
        blend(this.rig.shin_l, .26);
        blend(this.rig.shin_r, .18);
        blend(upper_arm_l, gliding ? .02 : -.78);
        blend(upper_arm_r, gliding ? -.04 : -.82);
        upper_arm_l.rotation.z -= span*this.airborne;
        upper_arm_r.rotation.z += span*this.airborne;
      }
      blend(this.rig.ankle_l, .14);
      blend(this.rig.ankle_r, .16);
      blend(this.rig.coat_l, 0.44 + 2*sway);
      blend(this.rig.coat_r, 0.44 - 2*sway);
      blend(this.rig.scarf, 0.52 + 2*sway);
    }
    if (!riding && immersion > .54) this.poseSwimming(immersion, step, motion);
    if (this.looking || this.partner.weight) {
      const p = this.group.worldToLocal(this.focus.copy(this.partner.weight ? this.partner.focus : this.gaze));
      head.rotation.y = THREE.MathUtils.clamp(Math.atan2(p.x,p.z)-chest.rotation.y,-.66,.66);
      head.rotation.x = THREE.MathUtils.clamp(-Math.atan2(p.y-1.68,Math.hypot(p.x,p.z)),-.32,.32);
    }
    if (this.partner.weight) {
      chest.updateWorldMatrix(true,true);
      this.partner.apply(chest,head,upper_arm_l,upper_arm_r,this.rig.hand_l,this.rig.hand_r);
    }
    if (this.traveller.id === 'alder') this.poseBow();
    const cloth = this.cloth;
    this.rig.scarf.rotation.x += cloth.mantle.value;
    this.rig.scarf.rotation.z += cloth.side.value;
    this.rig.coat_l.rotation.x += cloth.hem.value;
    this.rig.coat_r.rotation.x += cloth.hem.value;
    this.rig.ponytail.rotation.x += cloth.braid.value;
    this.rig.ponytail.rotation.y -= cloth.side.value*.5;
    if (this.leafTail) this.leafTail.rotation.y += cloth.tail.value;
    this.updateWake(step, telemetry, carried && !arena);
    this.updateGuard(step, guarded);
  }

  private updateWake(dt: number, telemetry: GroundTelemetry, carried: boolean) {
    const pose = telemetry.flightPose;
    if (this.reduceMotion || !carried || !telemetry.flying || !pose || pose.phase === 'ground') {
      this.wake?.clear();
      return;
    }
    const a = this.hero?.handle.socket('socket_sole_r') ?? this.classic?.ankle_l;
    const b = this.hero?.handle.socket('socket_sole_l') ?? this.classic?.ankle_r;
    if (!a || !b) { this.wake?.clear(); return; }
    if (!this.wake) {
      this.wake = new FlightWake();
      this.group.add(this.wake.mesh);
    }
    this.wake.update(dt,this.group,telemetry,a,b,false);
  }

  private updateGuard(step: number, guarded: boolean) {
    this.flash = Math.max(0, this.flash - step * 2.9);
    this.protection.visible = guarded || this.flash > 0.015;
    if (guarded && !this.flash) this.protectionMaterial.color.set('#a5e2bd');
    this.protectionMaterial.opacity = Math.max(guarded ? 0.12 : 0, this.flash * (this.reduceMotion ? 0.16 : 0.32));
  }

  // Blend wading into a breaststroke. The slower recovery brings the knees
  // forward before the kick. At rest the head stays up and the hands scull.
  private poseSwimming(depth: number, dt: number, motion: number) {
    const amount = THREE.MathUtils.smoothstep(depth, .54, 1.27);
    const pace = Math.min(1, this.gait * 1.22);
    this.strokePhase = (this.strokePhase + dt * (3.1 + 3.84 * pace) * motion) % TWO_PI;
    const pull = .5 - .5 * Math.cos(this.strokePhase);
    const sweep = Math.sin(this.strokePhase);
    const kick = (.5 + .5 * Math.sin(this.strokePhase - 1.83)) * pace;
    const pitch = .24 + .80 * pace + .065 * sweep * motion;
    const blend = (from: number, to: number) => THREE.MathUtils.lerp(from, to, amount);
    const rig = this.rig;
    rig.hips.rotation.x = pitch * amount;
    rig.hips.position.y = blend(rig.hips.position.y, .76 + .18 * pace + .054 * motion * pull);
    rig.chest.rotation.x = blend(rig.chest.rotation.x, -.13 - .09 * pull);
    rig.head.rotation.x = blend(rig.head.rotation.x, .13 - .82 * pitch);
    for (const side of ['l', 'r'] as const) {
      const dir = side === 'l' ? -1 : 1;
      const arm = rig[`upper_arm_${side}`].rotation;
      arm.x = blend(arm.x, -.73 - pace * (1.96 - 1.8 * pull));
      arm.z = blend(arm.z, dir * (.32 + .76 * pull + .31 * sweep) * motion);
      const elbow = rig[`forearm_${side}`].rotation;
      elbow.x = blend(elbow.x, -.35 - .98 * pull);
      const thigh = rig[`upper_leg_${side}`].rotation;
      thigh.x = blend(thigh.x, -.48 * kick);
      thigh.z = blend(thigh.z, dir * (.12 + .28 * kick));
      const shin = rig[`shin_${side}`].rotation;
      shin.x = blend(shin.x, .22 + kick * 1.03);
      const ankle = rig[`ankle_${side}`].rotation;
      ankle.x = blend(ankle.x, .28);
    }
  }

  alignRider(saddleHeight: number): void {
    if (this.hero) { this.hero.alignRider(saddleHeight); return; }
    // Offset from hip joint to the underside of the seated thigh.
    this.rig.hips.position.y = saddleHeight + HIP_OFFSET_Y + .085;
    this.rig.ankle_l.rotation.x = -.13;
    this.rig.ankle_r.rotation.x = -.13;
  }

  private resetSteps() {
    this.striding = false;
    this.standingHip = 0;
    this.leftStep.reset();
    this.rightStep.reset();
  }

  private poseLeg(side: 'l' | 'r', target: StepTarget, dodge: number): void {
    const z = THREE.MathUtils.lerp(target.z, side === 'l' ? .30 : -.31, dodge);
    const ankleY = ANKLE_HEIGHT + target.height
      + dodge * (side === 'l' ? .035 : .155);
    const down = Math.max(0.18, this.rig.hips.position.y - HIP_OFFSET_Y - ankleY);
    const upperLength = -this.rig.shin_l.position.y;
    const lowerLength = -this.rig.ankle_l.position.y;
    const vertical = Math.hypot(down,target.x);
    const distance = Math.min(upperLength + lowerLength - 1e-6, Math.hypot(vertical, z));
    const bend = Math.acos(THREE.MathUtils.clamp(
      (distance * distance - upperLength * upperLength - lowerLength * lowerLength) / (2 * upperLength * lowerLength), -1, 1,
    ));
    const upper = -Math.atan2(z, vertical) - Math.atan2(lowerLength * Math.sin(bend), upperLength + lowerLength * Math.cos(bend));
    const thigh=this.rig[`upper_leg_${side}`], shin=this.rig[`shin_${side}`], ankle=this.rig[`ankle_${side}`];
    thigh.rotation.set(upper, 0, Math.atan2(target.x,down), target.x ? 'ZXY' : 'XYZ');
    shin.rotation.x = bend;
    // Roll the toe through the airborne part of a step. Its lowest point
    // stays on the same contact plane when the foot takes the load again.
    ankle.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert();
    ankle.rotateX(target.toe);
  }

  // Set the bow angle in chest space so the upper limb clears the archer
  // throughout the walk cycle, independent of wrist flexion.
  private poseBow() {
    const { upper_arm_r, forearm_r, hand_r, trail_sabre, attack_tip } = this.rig;
    const limb = this.relativeBow.copy(upper_arm_r.quaternion).multiply(forearm_r.quaternion)
      .multiply(hand_r.quaternion).invert();
    const t = this.attackElapsed / STEP_ATTACK_TIME;
    const draw = THREE.MathUtils.smoothstep(t, 0, .41) * (1 - THREE.MathUtils.smoothstep(t, .58, 1));
    const running = Math.max(this.gait, this.airborne, this.saddle);
    const angle = this.bowDirection.set(-.11 - 1.46*draw, -.26 - .69*running, -.52-.93*draw);
    trail_sabre.quaternion.setFromEuler(angle).premultiply(limb);
    attack_tip.position.set(0, .025, 0);
  }

  private poseAttack(dt: number): void {
    this.attackElapsed = Math.min(STEP_ATTACK_TIME, this.attackElapsed + dt);
    this.swingArc.visible = false;
    if (this.attackElapsed >= STEP_ATTACK_TIME) return;

    const t = this.attackElapsed / STEP_ATTACK_TIME;
    const windup = THREE.MathUtils.smoothstep(t, 0, 0.23);
    const strike = THREE.MathUtils.smoothstep(t, 0.23, 0.55);
    const recover = THREE.MathUtils.smoothstep(t, 0.58, 1);
    const power = (1 - recover) * (this.reduceMotion ? 0.64 : 1);
    if (this.traveller.id === 'alder') {
      const pull = windup * power;
      const rig = this.rig;
      rig.chest.rotation.y -= .38 * pull;
      rig.head.rotation.y += .26 * pull;
      rig.upper_arm_r.rotation.x -= 1.31 * pull;
      rig.upper_arm_r.rotation.z -= .35 * pull;
      rig.forearm_r.rotation.x += .15 * pull;
      rig.upper_arm_l.rotation.x -= 1.18 * pull;
      rig.upper_arm_l.rotation.z -= (.37 - strike*.19) * pull;
      rig.forearm_l.rotation.z += 1.31 * pull;
      rig.forearm_l.rotation.x -= (.68 - strike*.62) * pull;
      return;
    }
    this.rig.chest.rotation.y += (0.5 - strike * 0.82) * windup * power;
    this.rig.upper_arm_r.rotation.x -= (0.70 + 0.61 * strike) * windup * power;
    this.rig.upper_arm_r.rotation.y += (0.58 - 1.29 * strike) * windup * power;
    this.rig.upper_arm_r.rotation.z += (0.68 - 1.21 * strike) * windup * power;
    this.rig.forearm_r.rotation.x -= (0.95 - 0.67 * strike) * windup * power;
    this.rig.hand_r.rotation.x -= (0.42 + 0.44 * strike) * windup * power;
    this.rig.trail_sabre.rotation.y += (0.77 - 1.32 * strike) * windup * power;

    if (!this.reduceMotion && t > 0.21 && t < 0.67) {
      this.traceSwing(Math.sin((t - 0.21) / 0.46 * Math.PI) * 0.4);
    }
  }

  private traceSwing(opacity: number, battle?: FieldBattleRig): void {
    const frame = this.swingFrames[this.swingHead];
    if (battle) battle.line(frame.grip,frame.tip);
    else {
      (this.hero?.tip ?? this.rig.attack_tip).getWorldPosition(frame.tip);
      (this.hero?.grip ?? this.rig.trail_sabre).getWorldPosition(frame.grip);
    }
    this.group.worldToLocal(frame.tip);
    this.group.worldToLocal(frame.grip);
    this.swingHead = (this.swingHead + 1) % SWING_SAMPLES;
    this.swingCount = Math.min(SWING_SAMPLES, this.swingCount + 1);
    if (this.swingCount < 2) return;

    for (let i = 0; i < this.swingCount; i++) {
      const index = (this.swingHead + SWING_SAMPLES - this.swingCount + i) % SWING_SAMPLES;
      const { grip, tip } = this.swingFrames[index];
      const strength = i / (this.swingCount - 1);
      const width = 0.10 + strength * 0.35;
      this.swingPosition.setXYZ(i * 2, tip.x, tip.y, tip.z);
      this.swingPosition.setXYZ(i * 2 + 1,
        tip.x + (grip.x - tip.x) * width,
        tip.y + (grip.y - tip.y) * width,
        tip.z + (grip.z - tip.z) * width,
      );
      this.swingColor.setXYZW(i * 2, 1, 1, 1, strength);
      this.swingColor.setXYZW(i * 2 + 1, 1, 1, 1, 0);
    }
    this.swingPosition.needsUpdate = true;
    this.swingColor.needsUpdate = true;
    this.swingGeometry.setDrawRange(0, (this.swingCount - 1) * 6);
    this.trailMaterial.opacity = opacity;
    this.swingArc.visible = true;
  }

  dispose(): void {
    this.cancelPending();
    this.wake?.dispose();
    this.partner.clear();
    // Remove pooled meshes before walking locally owned geometry.
    this.hero?.release();
    const geometries = new Set<THREE.BufferGeometry>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) geometries.add(object.geometry);
    });
    for (const part of this.companion.children) {
      if (part instanceof THREE.Sprite) part.material.dispose();
    }
    for (const geometry of geometries) geometry.dispose();
    for (const mat of this.ownMaterials) mat.dispose();
    this.protectionMaterial.dispose();
    this.companionCore.dispose();
    (this.companionHalo.material as THREE.Material).dispose();
    (this.companionOuterHalo.material as THREE.Material).dispose();
    this.trailMaterial.dispose();
    (this.footShadow.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
