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
import type { ActionEvent, ActionMove, ActionState } from '../combat/actionTypes';
import combat from '../combat/adventureCombat.json' with { type: 'json' };

type Gesture = 'attack'|'hit'|'greet'|'interact'|'pet';
const lengths = { attack: .49, hit: .42, greet: 1.68, interact: .96, pet: 1.42 };
const clamp = THREE.MathUtils.clamp;

const smooth = THREE.MathUtils.smoothstep;

/** Both LODs and the rigid wardrobe follow the simulation's release frame.
 * Only reactions without a clock in ActionState need a local timer. */
export class FieldBattlePose {
  move?: ActionMove;
  wind = 0;
  recovery = 0;
  dodge = 0;
  lateral = -1;
  recoil = 0;
  stagger = 0;
  fall = 0;
  motion = 1;
  ready = 0;
  delta = 0;
  private hurt = 0;
  private force = 0;
  private down = false;

  event(event: ActionEvent) {
    switch (event.kind) {
      case 'cast': this.move = event.move; break;
      case 'dodge': this.move = undefined; this.hurt = 0; break;
      case 'break': case 'hit': case 'crit': case 'block':
        this.hurt = .32;
        this.force = event.kind === 'block' ? .34 : event.kind === 'hit' ? .76 : 1;
        if (event.kind === 'break') this.move = undefined;
        break;
      case 'down': this.down = true; this.move = undefined; break;
      case 'swap':
        this.down = false;
        this.move = undefined;
        this.hurt = this.fall = 0;
        break;
    }
  }

  step(dt: number, state: ActionState, strafe: number, reduced: boolean) {
    const body = state.player;
    const defeated = this.down || state.result === 'lost';
    this.delta = dt;
    this.ready += ((defeated ? 0 : body.moving ? .46 : 1)-this.ready)*(1-Math.exp(-dt*12));
    this.motion = reduced ? .52 : 1;
    this.fall = defeated ? Math.min(1,Math.max(.25,this.fall)+dt*2.4) : 0;
    this.stagger = smooth(body.stun,0,.14);
    this.hurt = Math.max(0,this.hurt-dt);
    this.recoil = this.force * smooth(this.hurt,0,.265) * (1-this.fall);
    if (body.dodge && Math.abs(strafe) > .05) this.lateral = Math.sign(strafe);
    this.dodge = body.dodge && !defeated
      ? Math.sin(Math.PI*clamp(body.dodge/combat.dodge.duration,0,1)) : 0;
    if (body.cast) this.move = body.cast.move;
    if (body.dodge || defeated || body.stun || (!body.cast && !body.recovery)) this.move = undefined;
    const move = this.move;
    this.wind = !move ? 0 : body.cast ? clamp(body.cast.elapsed/Math.max(.001,move.windup),0,1) : 1;
    this.recovery = !move || body.cast ? 0 : clamp(1-body.recovery/Math.max(.001,move.recovery),0,1);
  }
}

// Equipment can be part of the same primitive as the glove. Measure its
// rigid extremity in wrist space, once, without relying on costume IDs.
class FieldArm {
  readonly upper: THREE.Object3D;
  readonly elbow: THREE.Object3D;
  readonly wrist: THREE.Object3D;
  readonly grip: THREE.Object3D;
  readonly sign: number;
  readonly held: boolean;
  readonly staff: boolean;
  private readonly tip = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly joint = new THREE.Vector3();
  private readonly local = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly inverse = new THREE.Quaternion();
  private readonly rigid?: THREE.Object3D;

  constructor(level: THREE.Object3D, side: 'l'|'r') {
    this.upper = level.getObjectByName('upper_arm_'+side)!;
    this.elbow = this.upper.getObjectByName('forearm_'+side)!;
    this.wrist = this.elbow.getObjectByName('hand_'+side)!;
    this.rigid = this.wrist.getObjectByName('trail_sabre');
    this.grip = this.rigid ?? this.wrist.getObjectByName(side === 'l' ? 'socket_offhand' : 'socket_weapon') ?? this.wrist;
    this.sign = Math.sign(this.upper.position.x);
    const span = this.elbow.position.length()+this.wrist.position.length();
    let back = 0;
    if (this.rigid) {
      this.tip.copy(this.rigid.getObjectByName('attack_tip')!.position);
    } else if (this.grip !== this.wrist) {
      const bind = new THREE.Matrix4();
      level.traverse(mesh => {
        if (!(mesh instanceof THREE.SkinnedMesh)) return;
        const index = mesh.skeleton.bones.findIndex(bone => bone === this.wrist);
        if (index < 0) return;
        bind.multiplyMatrices(mesh.skeleton.boneInverses[index],mesh.bindMatrix);
        const {position,skinIndex,skinWeight} = mesh.geometry.attributes;
        const stride = Math.max(1,Math.ceil(position.count/12288));
        for (let i=0; i<position.count; i+=stride) {
          if (skinIndex.getX(i) !== index || skinWeight.getX(i) < .95) continue;
          const point = this.local.fromBufferAttribute(position,i).applyMatrix4(bind);
          back = Math.max(back,point.y);
          if (point.y < 0 && point.lengthSq() > this.tip.lengthSq()) this.tip.copy(point);
        }
      });
    }
    this.held = this.tip.length() > .65*span;
    this.staff = this.held && back > .36*span;
    if (!this.held) this.tip.set(0,-.38*span,0);
  }

  // Two-link solve in chest space. Derive each rotation from the actual
  // bone translations so different bind elbows reach the same stroke.
  reach(x: number, y: number, z: number, extension: number, weight: number,
        edgeX: number, edgeY: number) {
    if (!weight) return;
    const a = this.elbow.position.length(), b = this.wrist.position.length();
    const d = clamp(extension*(a+b),Math.abs(a-b)+1e-5,a+b-1e-5);
    const axis = this.axis.set(x,y,z).normalize();
    const pole = this.joint.set(this.sign*.58,-1,-.12);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along = (d*d+a*a-b*b)/(2*d);
    pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-along*along))).addScaledVector(axis,along);
    const target = this.local.copy(this.elbow.position).normalize();
    this.turn.setFromUnitVectors(target,pole.normalize());
    this.upper.quaternion.slerp(this.turn,weight);
    this.inverse.copy(this.turn).invert();
    axis.multiplyScalar(d).addScaledVector(pole,-a).normalize().applyQuaternion(this.inverse);
    this.turn.setFromUnitVectors(target.copy(this.wrist.position).normalize(),axis);
    this.elbow.quaternion.slerp(this.turn,weight);
    this.inverse.premultiply(this.turn.invert());
    // Only the wrist turns the blade. The opposite end of a staff passes
    // outside the forearm instead of trailing through the wearer's face.
    axis.set(edgeX,edgeY,1).normalize().applyQuaternion(this.inverse);
    target.copy(this.tip).normalize();
    if (this.rigid) target.applyQuaternion(this.rigid.quaternion);
    this.wrist.quaternion.slerp(this.turn.setFromUnitVectors(target,axis),weight);
  }

  line(grip: THREE.Vector3, tip: THREE.Vector3) {
    this.grip.getWorldPosition(grip);
    (this.rigid ?? this.wrist).localToWorld(tip.copy(this.tip));
  }
}

/** Applied after the gait and foot solver. Preserve the supporting heels
 * when dropping the centre of mass for an evade or a stagger. */
export class FieldBattleRig {
  private readonly chest: THREE.Object3D;
  private readonly head: THREE.Object3D;
  private readonly hips: THREE.Object3D;
  private readonly lead: FieldArm;
  private readonly free: FieldArm;
  private readonly footing: PartnerReach;
  private readonly freeElbow = new THREE.Quaternion();
  private readonly freeHand = new THREE.Quaternion();
  private readonly follow: { joint: THREE.Object3D; rotation: THREE.Quaternion }[];
  private source?: FieldBattlePose;
  private tail = 0;
  private edited = false;
  trail = 0;

  constructor(level: THREE.Object3D) {
    this.chest = level.getObjectByName('chest')!;
    this.hips = level.getObjectByName('hips')!;
    this.head = level.getObjectByName('head')!;
    const left = new FieldArm(level,'l'), right = new FieldArm(level,'r');
    this.lead = left.held && !right.held ? left : right;
    this.free = this.lead === left ? right : left;
    this.follow = [left.upper,left.elbow,left.wrist,right.upper,right.elbow,right.wrist]
      .map(joint => ({ joint, rotation: new THREE.Quaternion() }));
    this.footing = new PartnerReach(this.chest,this.head,this.lead.upper,this.free.upper,
      this.lead.grip.name.startsWith('socket_') ? this.lead.grip : this.lead.wrist);
  }

  restore() {
    if (!this.edited) return;
    this.footing.restore();
    this.free.elbow.quaternion.copy(this.freeElbow);
    this.free.wrist.quaternion.copy(this.freeHand);
    this.edited = false;
  }

  origin(out: THREE.Vector3) { this.lead.grip.getWorldPosition(out); }
  line(grip: THREE.Vector3, tip: THREE.Vector3) { this.lead.line(grip,tip); }

  apply(pose: FieldBattlePose) {
    this.footing.save();
    this.freeElbow.copy(this.free.elbow.quaternion);
    this.freeHand.copy(this.free.wrist.quaternion);
    this.edited = true;
    const {wind,recovery,move,motion} = pose;
    const side = this.lead.sign;
    const fall = smooth(pose.fall,0,1);
    const hit = pose.recoil*motion, evade = pose.dodge*motion, stagger = pose.stagger*motion;
    const brace = Math.max(evade,stagger,fall);
    const charge = smooth(wind,0,.49) * (1-smooth(recovery,.28,1));
    const ready = pose.ready*motion*(1-brace)*(1-charge);
    const dip = .16*evade+.09*stagger+.30*fall+
      .032*charge*(1-smooth(wind,.47,1))*motion;
    if (dip) {
      this.hips.position.y *= 1-dip;
      this.hips.updateWorldMatrix(true,false);
      this.footing.replant(0);
    }
    const sweep = move?.shape === 'arc' || move?.shape === 'dash' ||
      (move?.id === 'pulse' && this.lead.held && !this.lead.staff);
    const guard = move?.shape === 'guard' || move?.shape === 'heal';
    const power = charge * (.44+.56*motion);
    const strike = .6*smooth(wind,.44,1)+.4*smooth(recovery,0,.36);
    const release = smooth(wind,.5,1);
    const cut = move?.shape === 'dash' ? .68-release*.94 : 1-2*strike;
    const twist = side*(.13*ready+power*(sweep ? .49*cut : guard ? 0 : .24-.54*release));
    const lean = .072*ready+.42*evade+.23*stagger+.69*fall-.27*hit+power*(.18*release-.08);
    this.chest.rotateY(twist+side*.12*hit);
    this.chest.rotateX(lean);
    this.chest.rotateZ(-.47*pose.lateral*evade+side*(.12*stagger+.08*hit));
    this.head.rotateX(-.56*lean+.58*fall+.18*stagger);
    this.head.rotateY(-.73*twist);
    this.head.rotateZ(.23*pose.lateral*evade);
    // Keep a soft guard between spells. The free arm leads and the
    // weapon arm follows through, even when the feet are strafing.
    this.free.upper.rotateX(-.21*ready);
    this.free.elbow.rotateX(-.52*ready);
    this.lead.upper.rotateZ(side*.13*ready);
    this.lead.elbow.rotateX(-.31*ready);
    if (sweep) {
      this.lead.reach(side*.75*cut,.39-.70*strike,1,.78+.205*Math.sin(Math.PI*strike),power,
        side*1.22*cut,.64-1.06*strike);
      this.free.reach(-side*.63,-.49,.44,.69,power,-side*.63,.16);
    } else if (guard) {
      const lift = move?.shape === 'heal' ? .16+.5*release : -.14;
      this.lead.reach(-side*.46,lift,1,.69,power,side*.15,.84);
      this.free.reach(side*.46,lift,1,.69,power,-side*.15,.84);
    } else if (move) {
      const lift = move.shape === 'disk' ? 1.1 : .4;
      this.lead.reach(side*(.48-.72*release),lift*(1-release)-.055,1,.59+.39*release,power,
        side*(.48-.82*release),.92*(1-release)+.09);
      this.free.reach(-side*(.24+.49*release),-.13,.69,.62+.2*release,power,-side*.51,.43);
    }
    if (brace) {
      this.lead.reach(side*.56,-.75,.78,.75,brace,side*.66,-.28);
      this.free.reach(-side*.64,-.47,.92,.76,brace,-side*.5,.2);
    }
    this.lead.upper.rotateX(.39*hit);
    this.free.upper.rotateX(.33*hit);
    // The game cancels damage immediately on a roll. Let the wrists
    // finish the interrupted arc without delaying the dodge or its trail.
    if (move) {
      this.source = pose;
      this.tail = .095*charge;
      if (this.tail) for (const {joint,rotation} of this.follow) rotation.copy(joint.quaternion);
    } else if (this.source === pose && this.tail > 0) {
      this.tail = Math.max(0,this.tail-pose.delta);
      const amount = smooth(this.tail,0,.095);
      for (const {joint,rotation} of this.follow) joint.quaternion.slerp(rotation,amount);
    }
    this.hips.updateMatrixWorld(true);
    this.trail = sweep && motion === 1 ? .54*charge*Math.sin(Math.PI*strike) : 0;
  }
}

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

/** One set of motion cues for the two skeletons. The mixer and the foot
 * solver still receive the exact displayed distance, including zero. */
class TravelBalance {
  stride = 0;
  run = 0;
  lean = 0;
  turn = 0;
  lateral = 0;
  seat = 0;
  beat = 0;
  wind = 0;
  bank = 0;
  private travel = 0;
  private priorSpeed = 0;
  private stationary = 0;
  private previous = 'idle';
  private epoch?: number;

  gait(t: GroundTelemetry, speed: number, dt: number) {
    // A display refresh may land between physics ticks. Keep a single
    // zero-distance sample from restarting the walk at mid-stance.
    if (speed < .08 && t.speed > .08 && t.walked !== undefined && t.travelEpoch === this.epoch &&
        (this.previous === 'walk' || this.previous === 'run' || this.previous === 'sprint')) {
      this.stationary += dt;
      if (this.stationary < .034) return this.previous;
    }
    this.stationary = 0;
    if (speed < .08) return 'idle';
    const pace = t.walked === undefined || t.speed < .08 ? speed : t.speed;
    const sprint = this.previous === 'sprint' ? 7.85 : 8.1;
    const run = this.previous === 'run' || this.previous === 'sprint' ? 5.35 : 5.6;
    return t.boosting || t.dodgeProgress || pace > sprint ? 'sprint' : pace > run ? 'run' : 'walk';
  }

  update(dt: number, t: GroundTelemetry, moving: string, speed: number, side: number) {
    const riding = moving === 'ride';
    const walking = moving === 'walk' || moving === 'run' || moving === 'sprint';
    const pace = riding || walking ? (t.walked === undefined ? speed : t.speed) : 0;
    if (this.epoch !== t.travelEpoch || riding !== (this.previous === 'ride')) {
      this.priorSpeed = pace;
      this.stationary = this.lean = this.turn = this.lateral = this.stride = this.run = this.seat = 0;
    }
    this.epoch = t.travelEpoch;
    this.previous = moving;
    if (!dt) return;
    const fast = 1 - Math.exp(-dt * 15), slow = 1 - Math.exp(-dt * 9);
    const acceleration = clamp((pace - this.priorSpeed) / dt, -28, 28);
    this.priorSpeed = pace;
    this.stride += ((walking ? smooth(pace,0,2.1) : 0) - this.stride) * fast;
    this.run += (smooth(pace,3.1,10) - this.run) * slow;
    this.lean += (.0048 * acceleration - this.lean) * slow;
    this.turn += (clamp(t.yawRate / 3.8,-1,1) - this.turn) * slow;
    this.lateral += (side*this.stride - this.lateral) * fast;
    this.seat += ((riding ? smooth(pace,0,11) : 0) - this.seat) * slow;
    if (riding) {
      const flight = t.flying ? t.flightPose : undefined;
      const air = t.flying ? flight?.air ?? 1 : 0;
      this.wind += (air*(.072+.12*(flight?.pitch ?? 1)) - this.wind)*fast;
      this.bank += (.38*(flight?.bank ?? 0) - this.bank)*fast;
      this.travel = (this.travel + Math.min(15,speed) * dt * 1.14) % (2*Math.PI);
      this.beat = this.seat * Math.sin(this.travel) * (1-.9*air);
    } else {
      this.wind = this.bank = 0;
    }
  }
}

/** The saddle and planted feet change constraint immediately. Let the chest
 * lead the reach for the reins, then settle the elbows and wrists. Share the
 * last displayed pose between detail levels, including during a reversal. */
class ArmFollow {
  private readonly previous = Array.from({length:8}, () => new THREE.Quaternion());
  private readonly start = this.previous.map(q => q.clone());
  private source?: UpperBody;
  private mounted?: boolean;
  private epoch?: number;
  private elapsed = 1;
  private shoulder = 0;
  private elbow = 0;
  private wrist = 0;

  reset() { this.mounted = undefined; }

  begin(dt: number, riding: boolean, epoch: number | undefined, reduced: boolean) {
    const fresh = this.mounted === undefined || epoch !== this.epoch;
    if (fresh) this.elapsed = 1;
    else if (this.mounted !== riding) {
      this.elapsed = 0;
      for (let i=0; i<this.start.length; i++) this.start[i].copy(this.previous[i]);
    }
    this.mounted = riding;
    this.epoch = epoch;
    this.elapsed += reduced ? dt*1.3 : dt;
    // A 120 Hz display can show alternating moving and stationary physics
    // samples. Keep the swing continuous without retiming the foot cycle.
    this.shoulder = fresh || riding ? 0 : Math.exp(-dt*48);
    this.elbow = fresh || riding ? 0 : Math.exp(-dt*40);
    this.wrist = fresh || riding ? 0 : Math.exp(-dt*34);
  }

  apply(level: UpperBody) {
    if (!this.source || level.dominant) this.source = level;
    if (this.mounted && this.elapsed >= .28) return;
    const joints = level.reachJoints;
    for (let i=0; i<joints.length; i++) {
      const q = joints[i].quaternion;
      const duration = i<2 ? .17 : i<4 ? .23 : i<6 ? .255 : .28;
      if (this.elapsed < duration) q.slerp(this.start[i],1-smooth(this.elapsed,0,duration));
      if (i>=2) q.slerp(this.previous[i],i<4 ? this.shoulder : i<6 ? this.elbow : this.wrist);
    }
  }

  remember() {
    if (!this.source) return this.reset();
    const joints = this.source.reachJoints;
    this.source = undefined;
    for (let i=0; i<joints.length; i++) this.previous[i].copy(joints[i].quaternion);
  }
}

/** Per-LOD overlay. Undo our offsets before sampling the next animation,
 * including repeated dt=0 samples in the preview and invisible LODs. */
class UpperBody {
  battle?: FieldBattleRig;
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
  private readonly handR: THREE.Object3D;
  readonly reachJoints: THREE.Object3D[];
  private readonly palmL = new THREE.Quaternion();
  private readonly palmR = new THREE.Quaternion();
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
    this.handR = level.getObjectByName('hand_r')!;
    this.reachJoints = [this.chest,this.head,this.upperL,this.upperR,this.left,this.right,this.handL,this.handR];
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
    this.battle?.restore();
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
    this.handL.quaternion.copy(this.palmL);
    this.handR.quaternion.copy(this.palmR);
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
      riding = false, balance?: TravelBalance, arms?: ArmFollow) {
    if (!riding) this.saddle.setMounted(false);
    if (!this.level.visible) return;
    this.edited = true;
    this.hipsRotation.copy(this.hips.quaternion);
    this.chestRotation.copy(this.chest.quaternion);
    this.leftElbowRotation.copy(this.left.quaternion);
    this.palmL.copy(this.handL.quaternion);
    this.palmR.copy(this.handR.quaternion);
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
    if (balance) {
      const {stride,run,lean,turn,lateral,seat,beat} = balance;
      // Drive elbow flex from the sampled shoulder swing, not a second
      // stride clock. This stays in phase on starts and across LOD fades.
      const swing = clamp((this.upperL.rotation.x-this.upperR.rotation.x)*.94,-1,1);
      const carry = strength * stride;
      const flex = carry * (.14+.095*run) * swing;
      const pitch = strength * (lean + (riding ? .049*seat+.041*beat+balance.wind : .035*run*stride));
      const roll = strength * (balance.bank - (.039+.097*run)*turn - .105*lateral);
      const twist = strength * (.15*turn-.17*lateral);
      this.chest.rotateX(pitch);
      this.chest.rotateY(twist);
      this.chest.rotateZ(roll);
      this.head.rotateX(-.68*pitch);
      this.head.rotateY(-.38*twist);
      this.head.rotateZ(-.6*roll);
      if (riding) {
        // Absorb the mount's gait above the seat. Do not move the pelvis,
        // stirrups or their contact sockets away from the saddle.
        this.upperL.rotateX(-.67*pitch);
        this.upperR.rotateX(-.67*pitch);
        this.left.rotateX(strength*(.056*beat+.038*turn));
        this.right.rotateX(strength*(.056*beat-.038*turn));
      } else {
        this.upperL.rotateZ(.045*carry-.24*roll);
        this.upperR.rotateZ(-.045*carry-.24*roll);
        this.left.rotateX(flex-.065*carry);
        this.right.rotateX(-flex-.065*carry);
        if (arms) {
          const pivot = strength*turn*(1-.56*stride);
          this.upperL.rotateX(.16*pivot);
          this.upperR.rotateX(-.16*pivot);
          this.left.rotateX(.064*pivot);
          this.right.rotateX(-.064*pivot);
          const bend = carry*(.034+.025*run)*swing-.064*pivot;
          this.handL.rotateX(bend);
          this.handR.rotateX(-bend);
        }
      }
    }
    this.head.rotateY(yaw);
    this.head.rotateX(pitch);
    arms?.apply(this);
    (balance ? this.chest : this.head).updateMatrixWorld(true);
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
  private readonly balance = new TravelBalance();
  private arms?: ArmFollow;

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

  private locomotion(t: GroundTelemetry, air: boolean, riding: boolean, immersion: number, speed: number, dt: number) {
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
    const gait = this.balance.gait(t,speed,dt);
    return gait === 'idle' && this.landing > 0 ? 'land' : gait;
  }

  update(dt: number, telemetry: GroundTelemetry, air: boolean, riding: boolean, immersion: number,
      reduced: boolean, arena: boolean, cloth?: TravelCloth, speed = telemetry.speed, partner?: PartnerPose, side = 0) {
    const h = this.handle;
    if (!riding) h.root.position.set(0, 0, 0);
    const offGround = air || telemetry.flying;
    if (this.wasAirborne && !offGround && !riding && immersion < .54) this.landing = .37;
    this.wasAirborne = offGround;
    if (offGround || riding) this.landing = 0;
    const moving = this.locomotion(telemetry, air, riding, immersion, speed, dt);
    this.balance.update(dt,telemetry,moving,speed,side);
    // A held movement input must keep the distance-driven leg cycle alive
    // from the first grounded frame, even during landing recovery.
    const impact = this.landing > 0 && moving !== 'land' ? Math.sin(Math.PI*this.landing/.37) : 0;
    const oneShot = this.remaining > 0 && !(riding && offGround) ? this.gesture : undefined;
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
    const balance = this.resident || (!riding && (offGround || immersion > .54)) || arena || partner?.weight ||
      (oneShot && !layer) ? undefined : this.balance;
    const arms = balance && !layer && telemetry.walked !== undefined ? (this.arms ??= new ArmFollow()) : undefined;
    if (arms) arms.begin(dt,riding,telemetry.travelEpoch,reduced);
    else this.arms?.reset();
    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].apply(this.yaw, this.pitch, layer, phase, strength,
        this.height,impact*strength,pose,reduced ? undefined : cloth,partner,riding,balance,arms);
    }
    arms?.remember();
    if (!this.resident) this.syncAttachments(layer !== undefined, !!balance || riding || !!pose || !!impact || !!partner?.weight);
    this.landing = Math.max(0, this.landing - dt);
    this.remaining = Math.max(0, this.remaining - dt);
  }

  refreshPartner() {
    if (this.fitted && !this.closed && !this.resident) this.syncAttachments(false,true);
  }

  poseFieldBattle(pose: FieldBattlePose) {
    let active: FieldBattleRig | undefined;
    for (const layer of this.layers) {
      if (!layer.level.visible) continue;
      const rig = layer.battle ??= new FieldBattleRig(layer.level);
      rig.apply(pose);
      if (!active || layer.dominant) active = rig;
    }
    if (active) this.syncAttachments(false,true);
    return active;
  }

  endFieldBattle() {
    for (const layer of this.layers) layer.restore();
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
    if (!seat) return;
    // The seat proxy is a direct child of the rider root. Balance and
    // banking move it sideways as well as vertically. Solve a fresh offset
    // in the traveller frame so successive strokes cannot accumulate drift.
    const root = this.handle.root;
    this.delta.copy(seat.position).multiply(root.scale).applyQuaternion(root.quaternion);
    root.position.set(-this.delta.x, height - this.delta.y, -this.delta.z);
  }

  release() {
    if (this.closed) return;
    this.closed = true;
    for (const layer of this.layers) layer.dispose();
    this.layers.length = 0;
    this.handle.release();
  }
}
