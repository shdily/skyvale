import * as THREE from 'three';
import type { GroundTelemetry } from '../render/GroundTravelController';
import { acquireHd, type HdHandle } from './hdActors';
import type { HdModel } from './hdContract';
import type { FlightPose } from '../render/flightDynamics';
import { DrapeLayer, type TravelCloth } from './travelCloth';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './partnerActions';
import { getPartnerContact, onPartnerContact, setPartnerContact } from './partnerContact';
import { contactPoint, PartnerReach } from './partnerReach';
import { fieldActionSide, onFieldTouchRelease } from './partnerReactions';
import { SaddleDrape } from './saddleDrape';

type Gesture = 'attack'|'hit'|'greet'|'interact'|'pet';
const lengths = { attack: .49, hit: .42, greet: 1.68, interact: .96, pet: 1.42 };
const clamp = THREE.MathUtils.clamp;

// Save only the joints adjusted by a reach, once per interrupted action.
// The traveller keeps its own gait, planted soles and current LOD.
class ReachHandover {
  private readonly position: THREE.Vector3;
  private readonly turns: {joint: THREE.Object3D; from: THREE.Quaternion}[] = [];
  constructor(private readonly hips: THREE.Object3D, private readonly tuck: number) {
    this.position = hips.position.clone();
    for (const name of ['chest','head','upper_arm_l','upper_arm_r','forearm_l','forearm_r',
      'hand_l','hand_r','hem_l','hem_r','cape']) {
      const joint = hips.getObjectByName(name);
      if (joint) this.turns.push({joint,from:joint.quaternion.clone()});
    }
  }

  blend(reach: PartnerReach, amount: number) {
    this.hips.position.lerp(this.position,amount);
    for (const {joint,from} of this.turns) joint.quaternion.slerp(from,amount);
    this.hips.updateWorldMatrix(true,false);
    reach.replant(THREE.MathUtils.lerp(reach.kneeTuck,this.tuck,amount));
    this.hips.updateMatrixWorld(true);
  }
}

/** The partner remains an independent actor. Sample its moving contact target in
 * world space, then solve the arm in the frame of the current costume. */
export class PartnerPose {
  private actor?: THREE.Object3D;
  private lift?: number;
  private elapsed = 0;
  private readonly local = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly current = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly inverse = new THREE.Matrix4();
  private side = 0;
  private motion = 1;
  readonly focus = new THREE.Vector3();
  action: PartnerAction = 'pet';
  get active() { return !!this.actor; }
  weight = 0;
  private phase = 0;
  private readonly fitting = new WeakMap<THREE.Object3D,PartnerReach>();
  private readonly activeLevels = new Map<PartnerReach,THREE.Object3D>();
  private readonly handover = new Map<THREE.Object3D,ReachHandover>();
  private remainingPose = 0;
  private withdrawing = false;

  constructor(private readonly refresh?: () => void) {}

  private readonly finish = () => {
    if (!this.actor || !this.weight || !this.activeLevels.size) return;
    for (const [reach,hips] of this.activeLevels) {
      reach.place(this.actor,this.action,this.weight,this.phase,this.motion);
      this.handover.get(hips)?.blend(reach,this.remainingPose);
    }
    this.refresh?.();
  };

  private restore() {
    for (const reach of this.activeLevels.keys()) reach.restore();
    this.activeLevels.clear();
  }

  private keepPose() {
    this.handover.clear();
    for (const [reach,hips] of this.activeLevels)
      this.handover.set(hips,new ReachHandover(hips,reach.kneeTuck));
  }

  // A dismissed panel gives movement back immediately. Preserve only a
  // snapshot of the traveller so even a disposed visitor leaves no reference.
  private readonly withdraw = () => {
    if (!this.actor || !this.activeLevels.size) { this.clear(); return; }
    this.keepPose();
    this.detach();
    this.elapsed = 0;
    this.withdrawing = true;
  };

  start(action: PartnerAction, actor: THREE.Object3D, liftM?: number) {
    if (actor === this.actor && this.activeLevels.size &&
        (action==='pet' || action==='feed' || action==='highFive' || action==='cheer')) {
      // The button can be pressed after both actors have already updated.
      // Keep this frame intact until the next step restores the base pose.
      this.keepPose();
      this.detach();
    } else this.clear();
    this.action = action;
    this.actor = actor;
    if (action==='pet' || action==='feed' || action==='highFive') {
      onPartnerContact(actor,this.finish);
      onFieldTouchRelease(actor,this.withdraw);
    }
    this.side = 0;
    this.lift = liftM;
    this.elapsed = this.weight = 0;
  }

  private detach() {
    if (!this.actor) return;
    onPartnerContact(this.actor);
    onFieldTouchRelease(this.actor);
    setPartnerContact(this.actor);
    this.actor = undefined;
  }

  clear() {
    this.detach();
    this.restore();
    this.handover.clear();
    this.withdrawing = false;
    this.weight = 0;
  }

  step(dt: number, root: THREE.Group, reduced: boolean, grounded = true) {
    this.restore();
    if (this.withdrawing) {
      this.elapsed += dt;
      this.weight = this.remainingPose = 1-THREE.MathUtils.smoothstep(this.elapsed,0,.24);
      if (!this.weight) this.clear();
      else root.localToWorld(this.focus.set(0,1.68,6));
      return;
    }
    const actor = this.actor;
    if (!actor) return;
    const contact = this.action === 'pet' || this.action === 'feed' || this.action === 'highFive';
    if (contact && !grounded) { this.clear(); return; }
    this.elapsed += dt;
    const phase = this.phase = this.elapsed / PARTNER_ACTION_SECONDS[this.action];
    if (phase >= 1 || !actor.visible || !actor.parent) { this.clear(); return; }
    actor.getWorldPosition(this.focus);
    root.worldToLocal(this.local.copy(this.focus));
    // Floating partners are anchored at their centre. Walking partners have
    // a ground-level origin. Callers can instead supply the precise lift.
    this.up.set(0,1,0).transformDirection(root.matrixWorld);
    this.focus.addScaledVector(this.up,this.lift ?? Math.max(0,1.02-this.local.y));
    if (this.action === 'highFive') this.focus.addScaledVector(this.up,.10);
    if (contact) contactPoint(actor,this.focus);
    root.worldToLocal(this.local.copy(this.focus));
    this.across.set(1,0,0).transformDirection(root.matrixWorld);
    if (!this.side) this.side = fieldActionSide(actor) || (this.local.x >= 0 ? 1 : -1);
    // Reduce the oscillation rather than ending contact short of the hand.
    this.motion = reduced ? .2 : 1;
    const approach = THREE.MathUtils.smoothstep(phase,0,.26);
    this.remainingPose = 1-approach;
    if (!this.remainingPose) this.handover.clear();
    this.weight = approach * (1-THREE.MathUtils.smoothstep(phase,.71,1)) * (reduced && !contact ? .54 : 1);
  }

  private aim(bone: THREE.Object3D, end: THREE.Object3D, goal: THREE.Vector3) {
    if (!bone.parent) return;
    // A rotation extracted from a non-uniformly scaled parent's world
    // matrix is not an orthonormal basis. Transform both endpoints first.
    this.inverse.copy(bone.parent.matrixWorld).invert();
    const from = this.current.setFromMatrixPosition(end.matrixWorld)
      .applyMatrix4(this.inverse).sub(bone.position).normalize();
    const to = this.desired.copy(goal).applyMatrix4(this.inverse).sub(bone.position).normalize();
    if (!from.lengthSq() || !to.lengthSq()) return;
    this.rotation.setFromUnitVectors(from,to).multiply(bone.quaternion);
    bone.quaternion.slerp(this.rotation,this.weight);
    bone.updateMatrixWorld(true);
  }

  apply(chest: THREE.Object3D, head: THREE.Object3D, left: THREE.Object3D,
    right: THREE.Object3D, palmL: THREE.Object3D, palmR: THREE.Object3D) {
    const w = this.weight;
    if (!w) return;
    const action = this.action;
    const sign = this.side;
    const wave = Math.sin(this.phase*Math.PI*4)*this.motion;
    // The two skeleton conventions have opposite left/right labels.
    const a = left.position.x*sign > 0 ? left : right;
    if (this.withdrawing) {
      const reach = this.fitting.get(a);
      const from = reach && this.handover.get(chest.parent!);
      if (reach && from) {
        reach.save();
        this.activeLevels.set(reach,chest.parent!);
        from.blend(reach,this.remainingPose);
      }
      return;
    }
    const b = a === left ? right : left;
    const palm = a === left ? palmL : palmR;
    let elbow = palm;
    while (elbow.parent && elbow.parent !== a) elbow = elbow.parent;
    if (!elbow.parent || elbow === palm) return;
    const contact = action === 'pet' || action === 'feed' || action === 'highFive';
    if (this.actor && ((contact && getPartnerContact(this.actor)) || this.handover.size)) {
      let reach = this.fitting.get(a);
      if (!reach) {
        reach = new PartnerReach(chest,head,a,b,palm);
        this.fitting.set(a,reach);
      }
      reach.save();
      this.activeLevels.set(reach,chest.parent!);
      const fitted = contact && reach.place(this.actor,action,w,this.phase,this.motion);
      const from = this.handover.get(chest.parent!);
      if (fitted || (contact && from)) {
        from?.blend(reach,this.remainingPose);
        return;
      }
    }
    // A full torso turn pulls the near shoulder *away* from a partner at
    // our side. Let the head do most of the turn while the shoulder leans in.
    chest.rotateY(clamp(Math.atan2(this.local.x,this.local.z),-.43,.43)*w*(contact ? .35 : 1));
    if (action === 'cheer' || action === 'flight') {
      const raise = action === 'cheer' ? 1.46+.23*wave : .68+.16*wave;
      a.rotateZ(sign*raise*w);
      b.rotateZ(-sign*raise*w);
      a.rotateX(-.53*w);
      b.rotateX(-.53*w);
      head.rotateX((action === 'cheer' ? .12*wave : -.24)*w);
    } else if (action === 'guard') {
      a.rotateX(-.92*w);
      b.rotateX(-.98*w);
      a.rotateZ(-sign*.27*w);
      b.rotateZ(sign*.27*w);
      head.rotateX(.11*w);
    } else if (action === 'assist') {
      b.rotateX(-.72*w);
      a.rotateZ(.34*sign*w);
    } else {
      chest.rotateX((action === 'pet' ? .19 : .105)*w);
      chest.rotateZ(-sign*.115*w);
      head.rotateX((action === 'pet' ? .09 : .04)*w);
      chest.updateMatrixWorld(true);
      this.inverse.copy(chest.matrixWorld).invert();
      this.shoulder.setFromMatrixPosition(a.matrixWorld).applyMatrix4(this.inverse);
      this.elbow.setFromMatrixPosition(elbow.matrixWorld).applyMatrix4(this.inverse);
      this.hand.setFromMatrixPosition(palm.matrixWorld).applyMatrix4(this.inverse);
      const l1 = this.shoulder.distanceTo(this.elbow), l2 = this.elbow.distanceTo(this.hand);
      if (l1 < 1e-5 || l2 < 1e-5) return;
      this.goal.copy(this.focus);
      if (action === 'pet') {
        this.goal.addScaledVector(this.across, .057*wave);
        this.goal.addScaledVector(this.up,.021*this.motion*Math.cos(this.phase*Math.PI*4));
      } else if (action === 'feed') {
        this.goal.addScaledVector(this.up,.042*this.motion*Math.sin(this.phase*Math.PI));
      } else {
        this.goal.addScaledVector(this.up,.088*this.motion*Math.sin(this.phase*Math.PI));
      }
      this.goal.applyMatrix4(this.inverse);
      let availableLean = .46;
      for (let pass=0; pass<2 && availableLean>0; ++pass) {
        const excess = this.goal.distanceTo(this.shoulder)-.997*(l1+l2);
        if (excess <= 0) break;
        // Taller outfits may have a longer torso. Let the near shoulder
        // dip to meet the offering without stretching the arm or feet.
        const lean = Math.min(availableLean,1.16*excess/Math.max(.06,Math.abs(this.shoulder.x)))*w;
        availableLean -= lean;
        this.goal.applyMatrix4(chest.matrixWorld);
        chest.rotateZ(-sign*lean);
        chest.rotateY(-sign*.38*lean);
        chest.updateMatrixWorld(true);
        this.inverse.copy(chest.matrixWorld).invert();
        this.goal.applyMatrix4(this.inverse);
      }
      const axis = this.axis.subVectors(this.goal,this.shoulder);
      const d = clamp(axis.length(),Math.abs(l1-l2)+1e-5,.999*(l1+l2));
      axis.normalize();
      this.goal.copy(this.shoulder).addScaledVector(axis,d);
      const pole = this.pole.copy(this.across).multiplyScalar(sign*.61);
      pole.sub(this.up).transformDirection(this.inverse);
      pole.addScaledVector(axis,-pole.dot(axis)).normalize();
      const along = (d*d+l1*l1-l2*l2)/(2*d);
      this.elbow.copy(this.shoulder).addScaledVector(axis,along)
        .addScaledVector(pole,Math.sqrt(Math.max(0,l1*l1-along*along)));
      this.aim(a,elbow,this.elbow.applyMatrix4(chest.matrixWorld));
      this.aim(elbow,palm,this.goal.applyMatrix4(chest.matrixWorld));
      return;
    }
    chest.updateMatrixWorld(true);
    if (this.handover.size) {
      const reach = this.fitting.get(a);
      if (reach) this.handover.get(chest.parent!)?.blend(reach,this.remainingPose);
    }
  }
}

// Distribute the riding pose around the flanks of a broad mount. Swing
// each femur about its own hip and counter-rotate the shin. The authored
// seat, leg lengths, boot attitude and ankle swing all stay independent.
class RidingLeg {
  readonly clearance: number;
  private readonly thigh: THREE.Object3D;
  private readonly shin: THREE.Object3D;
  private readonly aim = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly roll = new THREE.Quaternion();
  private readonly swing = new THREE.Quaternion();
  private readonly upper = new THREE.Quaternion();
  private readonly lower = new THREE.Quaternion();
  private readonly stirrup = new THREE.Quaternion();

  constructor(hips: THREE.Object3D, side: 'l'|'r') {
    this.thigh = hips.getObjectByName('upper_leg_'+side)!;
    this.shin = this.thigh.getObjectByName('shin_'+side)!;
    const sign = Math.sign(this.thigh.position.x);
    // The mount has fixed dimensions. A shorter femur needs a wider ankle
    // and a little extra abduction to put the boot outside the saddle.
    const length = this.shin.position.length();
    const width = Math.abs(this.thigh.position.x)+length*.655;
    const open = 1-THREE.MathUtils.smoothstep(width,.416,.444);
    this.clearance = Math.max(open, THREE.MathUtils.smoothstep(length,.5,.6));
    const down = .695-.035*open, back = .55+.03*open;
    this.aim.set(sign*Math.cos(down)*Math.cos(back),-Math.sin(down),-Math.cos(down)*Math.sin(back));
    this.roll.setFromAxisAngle(this.aim,sign*.19);
    this.stirrup.setFromEuler(new THREE.Euler(-.14*open,0,sign*.19*open));
  }

  apply() {
    this.upper.copy(this.thigh.quaternion);
    this.lower.copy(this.shin.quaternion);
    this.from.copy(this.shin.position).normalize().applyQuaternion(this.upper);
    this.swing.setFromUnitVectors(this.from,this.aim);
    this.thigh.quaternion.premultiply(this.swing).premultiply(this.roll);
    this.shin.quaternion.copy(this.thigh.quaternion).invert().multiply(this.stirrup)
      .multiply(this.upper).multiply(this.lower);
  }

  restore() {
    this.thigh.quaternion.copy(this.upper);
    this.shin.quaternion.copy(this.lower);
  }
}

const reinL = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.82,-.80,-.42));
const reinR = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.82, .80, .42));
const panelL = new THREE.Quaternion().setFromEuler(new THREE.Euler(.72,.75,.82));
const panelR = new THREE.Quaternion().setFromEuler(new THREE.Euler(.72,-.75,-.82));

/** Per-LOD overlay. Undo our offsets before sampling the next animation,
 * including repeated dt=0 samples in the preview and invisible LODs. */
class UpperBody {
  private readonly legs: RidingLeg[];
  private mounted = false;
  private readonly skirtL = new THREE.Quaternion();
  private readonly skirtR = new THREE.Quaternion();
  private readonly mantle = new THREE.Quaternion();
  private readonly fringe = new THREE.Quaternion();
  private readonly flareL = new THREE.Quaternion();
  private readonly flareR = new THREE.Quaternion();
  private readonly saddle: SaddleDrape;
  private readonly remountL = new THREE.Quaternion();
  private readonly remountR = new THREE.Quaternion();
  private readonly collarL = new THREE.Vector3();
  private readonly collarR = new THREE.Vector3();
  private readonly shrugL = new THREE.Quaternion();
  private readonly shrugR = new THREE.Quaternion();
  private readonly drape: DrapeLayer;
  private readonly hips: THREE.Object3D;
  private readonly chest: THREE.Object3D;
  private readonly cape?: THREE.Object3D;
  private readonly capeTip?: THREE.Object3D;
  private readonly hemL?: THREE.Object3D;
  private readonly hemR?: THREE.Object3D;
  private readonly back = new THREE.Vector3();
  private readonly chestRotation = new THREE.Quaternion();
  private readonly leftElbowRotation = new THREE.Quaternion();
  private readonly hipsRotation = new THREE.Quaternion();
  private readonly target = new THREE.Quaternion();
  private readonly angles = new THREE.Euler();
  readonly mounts: THREE.Object3D[] = [];
  readonly head: THREE.Object3D;
  readonly left: THREE.Object3D;
  readonly handL: THREE.Object3D;
  readonly right: THREE.Object3D;
  readonly weapon: THREE.Object3D;
  readonly offhand?: THREE.Object3D;
  private readonly upperL: THREE.Object3D;
  private readonly upperR: THREE.Object3D;
  private readonly headRotation = new THREE.Quaternion();
  private readonly leftRotation = new THREE.Quaternion();
  private readonly rightRotation = new THREE.Quaternion();
  private readonly elbowRotation = new THREE.Quaternion();
  private edited = false;
  private anchor?: THREE.Mesh;

  constructor(readonly level: THREE.Object3D) {
    this.drape = new DrapeLayer(level);
    this.hips = level.getObjectByName('hips')!;
    this.legs = [new RidingLeg(this.hips,'l'),new RidingLeg(this.hips,'r')];
    this.chest = level.getObjectByName('chest')!;
    this.cape = level.getObjectByName('cape');
    this.capeTip = level.getObjectByName('cape_tip');
    this.flareL.slerp(panelL,this.legs[0].clearance);
    this.flareR.slerp(panelR,this.legs[1].clearance);
    this.saddle = new SaddleDrape(level);
    this.hemL = level.getObjectByName('hem_l');
    this.hemR = level.getObjectByName('hem_r');
    this.head = level.getObjectByName('head')!;
    this.left = level.getObjectByName('forearm_l')!;
    this.handL = level.getObjectByName('hand_l')!;
    this.right = level.getObjectByName('forearm_r')!;
    this.upperL = level.getObjectByName('upper_arm_l')!;
    this.upperR = level.getObjectByName('upper_arm_r')!;
    // A deep bind-pose elbow or a wide cuff needs a higher grip on the reins.
    // Fit each arm independently, keeping the wrists on their respective sides.
    const deep = THREE.MathUtils.smoothstep(-this.right.position.z,.07,.14);
    const broad = THREE.MathUtils.smoothstep(this.left.position.x,.095,.128)
      * THREE.MathUtils.smoothstep(-this.left.position.z,.036,.06);
    const reach = THREE.MathUtils.smoothstep(this.left.position.length(),.28,.39);
    this.remountL.setFromEuler(new THREE.Euler((-.18-.23*reach)*broad,-.31*broad,.045*broad)).multiply(reinL);
    this.remountR.setFromEuler(new THREE.Euler(-.42*deep,-.13*deep,.07*deep)).multiply(reinR);
    // A broad shoulder can meet the crest on the upstroke. Pivot the
    // clavicle in the chest plane, preserving the original span to the joint.
    const axis = new THREE.Vector3(0,0,1);
    this.shrugL.setFromAxisAngle(axis,.20*THREE.MathUtils.smoothstep(Math.abs(this.upperL.position.x),.34,.4));
    this.shrugR.setFromAxisAngle(axis,-.20*THREE.MathUtils.smoothstep(Math.abs(this.upperR.position.x),.34,.4));
    this.weapon = level.getObjectByName('socket_weapon')!;
    this.offhand = level.getObjectByName('socket_offhand');
    level.traverse(node => {
      if (!this.anchor && node instanceof THREE.Mesh) this.anchor = node;
      if (node.name.startsWith('socket_')) this.mounts.push(node);
    });
  }

  get dominant() { return this.anchor?.castShadow ?? true; }

  dispose() {
    this.restore();
    this.saddle.dispose();
  }

  restore() {
    if (!this.edited) return;
    this.drape.restore();
    if (this.mounted) {
      for (const leg of this.legs) leg.restore();
      this.hemL?.quaternion.copy(this.skirtL);
      this.hemR?.quaternion.copy(this.skirtR);
      this.cape?.quaternion.copy(this.mantle);
      this.capeTip?.quaternion.copy(this.fringe);
      this.upperL.position.copy(this.collarL);
      this.upperR.position.copy(this.collarR);
      this.mounted = false;
    }
    this.hips.quaternion.copy(this.hipsRotation);
    this.chest.quaternion.copy(this.chestRotation);
    this.left.quaternion.copy(this.leftElbowRotation);
    this.head.quaternion.copy(this.headRotation);
    this.upperL.quaternion.copy(this.leftRotation);
    this.upperR.quaternion.copy(this.rightRotation);
    this.right.quaternion.copy(this.elbowRotation);
    this.edited = false;
  }

  private keepClothClear(height: number) {
    // Wind can push a hem across the opposite thigh. The tips should
    // always open away from the legs, even while changing direction.
    if (this.hemL && this.hemL.rotation.z < .018) {
      this.hemL.rotation.z = .018;
      this.hemL.updateMatrixWorld(true);
    }
    if (this.hemR && this.hemR.rotation.z > -.018) {
      this.hemR.rotation.z = -.018;
      this.hemR.updateMatrixWorld(true);
    }
    if (!this.cape || !this.capeTip || this.capeTip.parent !== this.cape) return;
    const point = this.hips.worldToLocal(this.back.setFromMatrixPosition(this.capeTip.matrixWorld));
    const overlap = point.z + height*.074;
    if (overlap > 0) {
      const arm = Math.max(height*.08,-this.capeTip.position.y);
      this.cape.rotateX(clamp(overlap/arm,0,.52));
      this.cape.updateMatrixWorld(true);
    }
  }

  apply(yaw: number, pitch: number, layer: Gesture | undefined, phase: number, strength: number,
      height: number, landing: number, pose?: Readonly<FlightPose>, cloth?: TravelCloth, partner?: PartnerPose,
      riding = false) {
    if (!riding) this.saddle.setMounted(false);
    if (!this.level.visible) return;
    this.edited = true;
    this.hipsRotation.copy(this.hips.quaternion);
    this.chestRotation.copy(this.chest.quaternion);
    this.leftElbowRotation.copy(this.left.quaternion);
    this.headRotation.copy(this.head.quaternion);
    this.leftRotation.copy(this.upperL.quaternion);
    this.rightRotation.copy(this.upperR.quaternion);
    this.elbowRotation.copy(this.right.quaternion);
    if (riding) {
      this.mounted = true;
      for (const leg of this.legs) leg.apply();
      // Lay the back panels along the cantle, away from the animal's sides.
      if (this.hemL) {
        this.skirtL.copy(this.hemL.quaternion);
        this.hemL.rotateX(.55).quaternion.premultiply(this.flareL);
      }
      if (this.hemR) {
        this.skirtR.copy(this.hemR.quaternion);
        this.hemR.rotateX(.55).quaternion.premultiply(this.flareR);
      }
      if (this.cape) {
        this.mantle.copy(this.cape.quaternion);
        this.cape.rotateX(1.03*this.legs[0].clearance);
      }
      if (this.capeTip) {
        this.fringe.copy(this.capeTip.quaternion);
        this.capeTip.rotateX(.46*this.legs[0].clearance);
      }
      // Keep the elbows near the rib cage and the hands above the mane.
      this.chest.rotateX(-.22);
      this.head.rotateX(.22);
      this.collarL.copy(this.upperL.position);
      this.collarR.copy(this.upperR.position);
      this.upperL.position.applyQuaternion(this.shrugL);
      this.upperR.position.applyQuaternion(this.shrugR);
      this.upperL.quaternion.premultiply(this.remountL);
      this.upperR.quaternion.premultiply(this.remountR);
      this.hips.updateMatrixWorld(true);
    }
    if (pose) {
      // The clip owns limb shape. Match its torso continuously to airspeed
      // and curvature instead of snapping between the authored bank angles.
      this.angles.setFromQuaternion(this.hipsRotation,'XYZ');
      this.angles.x = pose.pitch;
      this.angles.z = pose.bank*strength;
      // Yield the pelvis to the sole solver before the first ground contact.
      const flight = pose.phase === 'land' ? THREE.MathUtils.smoothstep(pose.height,.4,1.5) : 1;
      this.hips.quaternion.slerp(this.target.setFromEuler(this.angles),pose.air*.91*flight);
      this.hips.updateMatrixWorld(true);
    }
    if (landing) {
      this.chest.rotateX(.135*landing);
      this.upperL.rotateZ(.11*landing);
      this.upperR.rotateZ(-.11*landing);
      this.chest.updateMatrixWorld(true);
    }
    this.head.rotateY(yaw);
    this.head.rotateX(pitch);
    this.head.updateMatrixWorld(true);
    if (partner?.weight) partner.apply(this.chest,this.head,this.upperL,this.upperR,
      this.offhand ?? this.handL,this.weapon);
    if (cloth) {
      this.drape.apply(cloth);
      this.keepClothClear(height);
    }
    if (riding) this.saddle.setMounted(true);
    if (!layer) return;
    // Keep the gait and planted legs alive when the player attacks in motion.
    const reach = Math.sin(phase * Math.PI) * strength;
    if (layer === 'attack') {
      // Blend towards a bounded strike instead of adding it to the full
      // forward swing. The blade then stays outside the near shoulder.
      this.angles.set(-.87-.56*phase, .28-.43*phase, -.34+.23*phase,'XYZ');
      this.upperR.quaternion.slerp(this.target.setFromEuler(this.angles),reach);
      this.angles.set(-.69+.38*phase,0,0);
      this.right.quaternion.slerp(this.target.setFromEuler(this.angles),reach);
    } else if (layer === 'hit') {
      this.upperL.rotateX(.34 * reach);
      this.upperR.rotateX(.31 * reach);
    } else if (layer === 'greet') {
      this.upperL.rotateZ(1.76 * reach);
      this.upperL.rotateX(-.37 * reach);
    } else {
      this.upperR.rotateX((layer === 'pet' ? -.61 : -.94) * reach);
      this.right.rotateX(-.41 * reach);
    }
    this.upperL.updateMatrixWorld(true);
    this.upperR.updateMatrixWorld(true);
  }
}

/** One actor owns the gesture clock, not the LOD scenes. HD geometry,
 * textures, mixer state, foot IK and contact shadow remain with HdHandle. */
export class HdTraveller {
  readonly handle: HdHandle;
  readonly tip = new THREE.Group();
  readonly grip = new THREE.Group();
  private readonly layers: UpperBody[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly delta = new THREE.Vector3();
  private readonly gaze = new THREE.Vector3();
  private looking = false;
  private yaw = 0;
  private pitch = 0;
  private gesture?: Gesture;
  private remaining = 0;
  private layered = false;
  private jumpTime = 0;
  private wasAirborne = false;
  private landing = 0;
  private closed = false;
  private fitted = false;
  private readonly height: number;
  private readonly greetClip: boolean;
  private readonly swimClip: boolean;
  private readonly resident: boolean;

  get ready() { return this.fitted; }

  constructor(parent: THREE.Group, model: HdModel) {
    const handle = acquireHd(model.entityId, parent);
    if (!handle) throw new Error('Missing HD traveller ' + model.entityId);
    this.handle = handle;
    this.height = model.heightM;
    this.resident = model.kind === 'npc';
    this.greetClip = model.clips.includes('greet');
    this.swimClip = model.clips.includes('swim');
    this.tip.position.set(0, .022*this.height, .302*this.height);
    this.grip.name = 'traveller-grip';
    this.tip.name = 'attack_tip';
    this.grip.add(this.tip);
    if (!this.resident) handle.root.add(this.grip);
    // C6 records and propagates the original rejection to the world barrier.
    void handle.ready.then(() => {
      if (this.closed) return;
      for (const child of handle.root.children) {
        if (child.getObjectByName('hips') && child.getObjectByName('socket_weapon')) {
          this.layers.push(new UpperBody(child));
        }
      }
      this.fitted = true;
      if (!this.resident) this.syncAttachments();
    }, () => {});
  }

  play(gesture: Gesture) {
    this.gesture = gesture === 'greet' && !this.greetClip ? 'interact' : gesture;
    this.remaining = lengths[this.gesture];
    this.layered = false;
  }

  cancelGesture() {
    this.remaining = 0;
    this.gesture = undefined;
    this.layered = false;
  }

  lookAt(target?: THREE.Vector3) {
    this.looking = !!target;
    if (target) this.gaze.copy(target);
  }

  eyePosition(out: THREE.Vector3) {
    for (const layer of this.layers) {
      if (layer.level.visible && layer.dominant) {
        return layer.head.localToWorld(out.set(0, .089*this.height, .052*this.height));
      }
    }
    return this.handle.root.localToWorld(out.set(0, .79*this.height, 0));
  }

  private locomotion(t: GroundTelemetry, air: boolean, riding: boolean, immersion: number, speed: number) {
    if (riding) return 'ride';
    if (air && !t.flying) return t.climb > .01 ? 'jump' : 'fall';
    if (t.flying) {
      const p = t.flightPose;
      if (p && p.phase !== 'ground') {
        if (p.phase === 'land') {
          // Unfold the legs during the final vertical descent. A moving skim
          // or a low glide must keep its aerial pose until a landing is ordered.
          return p.verticalSpeed < 0 && Math.abs(speed) < .08 && p.height <= 2.2 ? 'land' : 'glide';
        }
        if (p.phase === 'dive' || p.phase === 'skim') return 'dive';
        if (p.phase === 'climb' || p.phase === 'launch') return 'climb';
        if (Math.abs(p.bank) > .18) return p.bank < 0 ? 'bank_l' : 'bank_r';
        return 'glide';
      }
      if (t.climb < -.34) return 'dive';
      if (t.climb > .36) return 'climb';
      const bank = t.yawRate + t.strafe * .72;
      return Math.abs(bank) < .46 ? 'glide' : bank > 0 ? 'bank_l' : 'bank_r';
    }
    if (immersion > .76) return this.swimClip ? 'swim' : 'glide';
    if (speed < .08) return this.landing > 0 ? 'land' : 'idle';
    return t.boosting || speed > 8.1 || t.dodgeProgress ? 'sprint' : speed > 5.6 ? 'run' : 'walk';
  }

  update(dt: number, telemetry: GroundTelemetry, air: boolean, riding: boolean, immersion: number,
      reduced: boolean, arena: boolean, cloth?: TravelCloth, speed = telemetry.speed, partner?: PartnerPose) {
    const h = this.handle;
    if (!riding) h.root.position.set(0, 0, 0);
    const offGround = air || telemetry.flying;
    if (this.wasAirborne && !offGround && !riding && immersion < .54) this.landing = .37;
    this.wasAirborne = offGround;
    if (offGround || riding) this.landing = 0;
    const moving = this.locomotion(telemetry, air, riding, immersion, speed);
    // A held movement input must keep the distance-driven leg cycle alive
    // from the first grounded frame, even during landing recovery.
    const impact = this.landing > 0 && moving !== 'land' ? Math.sin(Math.PI*this.landing/.37) : 0;
    const oneShot = this.remaining > 0 ? this.gesture : undefined;
    if (oneShot && moving !== 'idle' && !arena) this.layered = true;
    const layer = this.layered ? oneShot : undefined;
    const clip = layer ? moving : oneShot ?? moving;
    this.jumpTime = moving === 'jump' ? this.jumpTime + dt : 0;
    const phase = oneShot ? clamp(1 - (this.remaining-dt)/lengths[oneShot],0,1) : 0;
    // Restart a repeated one-shot and keep it on the same timeline when
    // switching from a full-body clip to an upper-body overlay.
    const cursor = oneShot && !layer ? phase : clip === 'jump' ? Math.min(1,this.jumpTime/.36) :
      clip === 'land' ? (offGround ? 0 : clamp(1-(this.landing-dt)/.37,0,1)) : undefined;
    for (let i = 0; i < this.layers.length; i++) this.layers[i].restore();
    // The arena floats in camera space, so its floor is intentionally absent.
    h.update(dt, clip, arena ? 0 : undefined, speed, cursor);
    if (!this.fitted) return;
    const strength = reduced ? .55 : 1;
    let yaw = clamp(telemetry.yawRate * .13, -.31, .31) * strength;
    let pitch = 0;
    if (this.looking || partner?.weight) {
      const p = h.root.worldToLocal(this.delta.copy(partner?.weight ? partner.focus : this.gaze));
      yaw = clamp(Math.atan2(p.x, p.z), -.66, .66);
      pitch = clamp(-Math.atan2(p.y - this.height*.78, Math.hypot(p.x, p.z)), -.32, .32);
    }
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 9);
    this.yaw += (yaw - this.yaw) * ease;
    this.pitch += (pitch - this.pitch) * ease;
    const pose = !riding && air && telemetry.flying && telemetry.flightPose?.phase !== 'ground'
      ? telemetry.flightPose : undefined;
    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].apply(this.yaw, this.pitch, layer, phase, strength,
        this.height,impact*strength,pose,reduced ? undefined : cloth,partner,riding);
    }
    if (!this.resident) this.syncAttachments(layer !== undefined, riding || !!pose || !!impact || !!partner?.weight);
    this.landing = Math.max(0, this.landing - dt);
    this.remaining = Math.max(0, this.remaining - dt);
  }

  refreshPartner() {
    if (this.fitted && !this.closed && !this.resident) this.syncAttachments(false,true);
  }

  private syncAttachments(layered = false, torsoMoved = false) {
    const h = this.handle;
    const weapon = h.socket('socket_weapon'), other = h.socket('socket_offhand');
    if (!weapon) return;
    this.matrix.copy(h.root.matrixWorld).invert();
    let active: UpperBody | undefined;
    for (const level of this.layers) {
      if (!level.level.visible) continue;
      active = level;
      if (level.dominant) break;
    }
    if (active && torsoMoved) {
      for (const bone of active.mounts) {
        const slot = h.socket(bone.name);
        if (slot) this.projectSocket(slot,bone);
      }
    }
    if (active && layered && !torsoMoved) {
      this.projectSocket(weapon, active.weapon);
      if (other && active.offhand) this.projectSocket(other, active.offhand);
    }
    this.grip.position.copy(weapon.position);
    this.grip.quaternion.copy(weapon.quaternion);
    this.grip.updateMatrixWorld(true);
  }

  private projectSocket(target: THREE.Object3D, source: THREE.Object3D) {
    this.local.multiplyMatrices(this.matrix, source.matrixWorld);
    target.matrix.copy(this.local);
    target.matrix.decompose(target.position, target.quaternion, target.scale);
    target.updateMatrixWorld(true);
  }

  alignRider(height: number) {
    const seat = this.handle.socket('socket_seat');
    if (seat) this.handle.root.position.y = height - seat.position.y;
  }

  release() {
    if (this.closed) return;
    this.closed = true;
    for (const layer of this.layers) layer.dispose();
    this.layers.length = 0;
    this.handle.release();
  }
}
