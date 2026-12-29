import { MathUtils, Matrix3, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { getPartnerContact } from './partnerContact';
import type { PartnerAction } from './partnerActions';

const { clamp } = MathUtils;
const v = () => new Vector3();
const q = () => new Quaternion();
const scratch = v(), bend = v(), axis = v(), elbow = v(), goal = v(), source = v();
const rotation = q(), total = q(), inverse = new Matrix4(), normalMatrix = new Matrix3();
const point = v(), normal = v(), direction = v(), end = v(), offset = v();
const down = v().set(0,-1,0);

export function contactPoint(actor: Object3D, out: Vector3) {
  const mark = getPartnerContact(actor);
  if (!mark) return false;
  mark.target.localToWorld(mark.point ? out.copy(mark.point) : out.set(0,0,0));
  return Number.isFinite(out.lengthSq());
}

// Work in the parent frame of the upper limb, including any nonuniform outfit
// scale. The knee/elbow pole chooses the bend plane. End orientation is free.
function chain(upper: Object3D, lower: Object3D, tip: Object3D, finish: Vector3, pole: Vector3, w = 1) {
  const a = lower.position.length(), b = tip.position.length();
  if (a*b < 1e-7) return;
  axis.subVectors(finish,upper.position);
  const d = clamp(axis.length(),Math.abs(a-b)+1e-6,a+b-1e-6);
  axis.normalize();
  bend.copy(pole).addScaledVector(axis,-pole.dot(axis)).normalize();
  const along = (d*d+a*a-b*b)/(2*d);
  elbow.copy(axis).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)));
  source.copy(lower.position).normalize().applyQuaternion(upper.quaternion);
  rotation.setFromUnitVectors(source,scratch.copy(elbow).normalize()).multiply(upper.quaternion);
  upper.quaternion.slerp(rotation,w);
  goal.copy(axis).multiplyScalar(d).sub(elbow).normalize().applyQuaternion(rotation.copy(upper.quaternion).invert());
  source.copy(tip.position).normalize().applyQuaternion(lower.quaternion);
  rotation.setFromUnitVectors(source,goal).multiply(lower.quaternion);
  lower.quaternion.slerp(rotation,w);
}

class FootLock {
  private readonly upper: Object3D;
  private readonly lower: Object3D;
  private readonly ankle: Object3D;
  private readonly oldUpper = q();
  private readonly oldLower = q();
  private readonly oldAnkle = q();
  private readonly position = v();
  private readonly pole = v();

  constructor(hips: Object3D, side: 'l'|'r') {
    this.upper = hips.getObjectByName('upper_leg_'+side)!;
    this.lower = this.upper.getObjectByName('shin_'+side)!;
    this.ankle = this.lower.getObjectByName('ankle_'+side)!;
    this.pole.set(Math.sign(this.upper.position.x)*.36,0,1);
  }

  save() {
    this.oldUpper.copy(this.upper.quaternion);
    this.oldLower.copy(this.lower.quaternion);
    this.oldAnkle.copy(this.ankle.quaternion);
    this.position.setFromMatrixPosition(this.ankle.matrixWorld);
  }

  restore() {
    this.upper.quaternion.copy(this.oldUpper);
    this.lower.quaternion.copy(this.oldLower);
    this.ankle.quaternion.copy(this.oldAnkle);
  }

  // A forward weight shift on an already straight leg needs a small
  // downward hip adjustment to keep the ankle within its reach sphere.
  sink(up: Vector3) {
    scratch.copy(this.position).applyMatrix4(inverse).sub(this.upper.position);
    const length = this.lower.position.length()+this.ankle.position.length()-1e-6;
    const excess = scratch.lengthSq()-length*length;
    if (excess<=0) return 0;
    const y = -scratch.dot(up);
    return Math.max(0,(y-Math.sqrt(Math.max(0,y*y-up.lengthSq()*excess)))/up.lengthSq());
  }

  solve(side: number, tuck: number) {
    end.copy(this.position).applyMatrix4(inverse);
    const sign = Math.sign(this.upper.position.x);
    this.pole.x = sign * (sign === side ? .36 - .46*tuck : .36);
    chain(this.upper,this.lower,this.ankle,end,this.pole);
    // Keep the boot orientation as well as its ankle centre. This also
    // preserves the terrain-adjusted sole offset on the packed skeleton.
    this.ankle.quaternion.copy(this.upper.quaternion).multiply(this.lower.quaternion).invert()
      .multiply(this.oldUpper).multiply(this.oldLower).multiply(this.oldAnkle);
  }
}

// Estimate the rotation that lifts a long hem behind a crouching traveller.
// Sample the bind mesh once, then rotate the original joints without changing
// the radius of a sword, skirt or cape. A midline panel needs both sides.
class HemLift {
  private readonly left: Object3D;
  private readonly right: Object3D;
  private readonly oldL = q();
  private readonly oldR = q();
  private angle = 0;

  constructor(mesh: SkinnedMesh, left: Object3D, right: Object3D, height: number) {
    this.left = left;
    this.right = right;
    const sk = mesh.skeleton;
    const l = sk.bones.findIndex(bone=>bone===left), r = sk.bones.findIndex(bone=>bone===right);
    if (l<0 || r<0) return;
    const {position,skinIndex,skinWeight} = mesh.geometry.attributes;
    const bindL = new Matrix4().multiplyMatrices(sk.boneInverses[l],mesh.bindMatrix);
    const bindR = new Matrix4().multiplyMatrices(sk.boneInverses[r],mesh.bindMatrix);
    const stride = Math.max(1, Math.ceil(position.count/3072));
    for (let i=0;i<position.count;i+=stride) {
      const bone = skinIndex.getX(i);
      if ((bone!==l && bone!==r) || skinWeight.getX(i)<.32) continue;
      scratch.fromBufferAttribute(position,i).applyMatrix4(bone===l ? bindL : bindR);
      const span = Math.hypot(scratch.y,scratch.z);
      if (-scratch.y<.40*height) continue;
      const lift = Math.atan2(scratch.z,-scratch.y)+Math.acos(Math.min(1,.32*height/span));
      this.angle = Math.max(this.angle,Math.min(1.48,lift));
    }
  }

  save() {
    this.oldL.copy(this.left.quaternion);
    this.oldR.copy(this.right.quaternion);
  }

  restore() {
    this.left.quaternion.copy(this.oldL);
    this.right.quaternion.copy(this.oldR);
  }

  lift(squat: number, cuffTurn: number) {
    const turn = this.angle*MathUtils.smoothstep(squat,.025,.39);
    if (turn) {
      this.left.rotateX(turn);
      this.right.rotateX(turn);
    }
    if (cuffTurn) (cuffTurn>0 ? this.left : this.right).rotateY(cuffTurn);
  }
}

interface Glove {
  mesh: SkinnedMesh;
  readonly i: number;
  edge: number[];
  shaft: Vector3;
  back: number;
  pad: {index: number; local: Vector3}[];
  cuff: number;
  overhang: number;
}

/** Choose a real distal glove vertex, once per hand and costume. The packed
 * body shares a primitive with its equipment, so only accept bind positions
 * inside the hand envelope. Limit discovery even on very large assets. */
function gloveTip(arm: Object3D, wrist: Object3D, palm: Object3D) {
  const tip = v();
  let surface: Glove | undefined;
  const shaft = v(), pad: Glove['pad'] = [];
  let cuff = 0, rigid = 0, distal = -1, back = 0;
  const lengths = new Float32Array(24), edge = new Int32Array(24).fill(-1);
  const m = new Matrix4();
  const hd = wrist !== palm;
  const radius = wrist.position.length()*.38;
  const read = (mesh: Mesh) => {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position) return;
    let index = -1;
    if (hd) {
      if (!(mesh instanceof SkinnedMesh) || !skinIndex || !skinWeight) return;
      index = mesh.skeleton.bones.findIndex(bone=>bone===wrist);
      if (index < 0) return;
      m.multiplyMatrices(mesh.skeleton.boneInverses[index],mesh.bindMatrix);
    } else {
      if (mesh.parent !== wrist) return;
      mesh.updateMatrix();
      m.copy(mesh.matrix);
    }
    // One bounded bind-pose sample per outfit. A sparse body-wide stride
    // can miss the outer knuckle entirely on a narrow glove.
    const stride = Math.max(1,Math.ceil(position.count/12288));
    for (let i=0; i<position.count; i+=stride) {
      if (hd && skinIndex.getX(i)!==index) continue;
      scratch.fromBufferAttribute(position,i).applyMatrix4(m);
      if (mesh instanceof SkinnedMesh && scratch.lengthSq() < 2.25*wrist.position.lengthSq()) {
        if (skinWeight.getX(i)>.95) ++rigid;
        if (skinWeight.getY(i)>.1 && mesh.skeleton.bones[skinIndex.getY(i)]?.name.startsWith('hem_')) ++cuff;
      }
      if (hd && skinWeight.getX(i)<.76) continue;
      // The extended fingers point down the wrist's local Y axis. A staff
      // also projects behind the fist, unlike a one-ended blade.
      if (hd && skinWeight.getX(i)>.95) back = Math.max(back,scratch.y);
      if (hd && skinWeight.getX(i)>.95 && scratch.lengthSq()>shaft.lengthSq()) {
        shaft.copy(scratch);
        distal = i;
      }
      if (hd && scratch.distanceToSquared(palm.position)>radius*radius) continue;
      if (hd) {
        if (skinWeight.getX(i)>.8) pad.push({index:i,local:scratch.clone()});
        const azimuth = Math.atan2(scratch.z,scratch.x);
        const sector = Math.min(7,Math.floor(4*(azimuth/Math.PI+1)));
        const cell = sector + (scratch.y < palm.position.y*1.45 ? 0 : scratch.y < palm.position.y ? 8 : 16);
        if (scratch.lengthSq()>lengths[cell]) { lengths[cell]=scratch.lengthSq(); edge[cell]=i; }
        if (skinWeight.getX(i)<.90) continue;
      }
      if (scratch.y<0 && scratch.lengthSq()>tip.lengthSq()) {
        tip.copy(scratch);
        if (mesh instanceof SkinnedMesh) surface = {mesh,i,edge:[],shaft,pad,back:0,cuff:0,overhang:0};
      }
    }
  };
  if (hd) {
    let level: Object3D = arm;
    while (level.parent && level.name!=='root' && level.name!=='adventurer_asset') level = level.parent;
    if (level.name==='root' && level.parent) level=level.parent;
    level.traverse(n=>{if (n instanceof SkinnedMesh) read(n);});
  } else {
    for (const child of wrist.children) if (child instanceof Mesh) read(child);
  }
  if (!tip.lengthSq()) tip.copy(hd ? palm.position : down).setLength(wrist.position.length()*.39);
  if (surface) {
    // A long, rigid fingertip can lie just beyond the palm socket's
    // sampling radius. Include it only inside the hand-length envelope.
    if (distal>=0 && shaft.y<0 && shaft.length()>tip.length() && shaft.length()<wrist.position.length()*.85) {
      tip.copy(shaft);
      surface={...surface,i:distal};
    }
    surface.edge = Array.from(edge).filter(i=>i>=0);
    surface.back = back;
    // A cuff jointly skinned to the hem moves past the rigid fingertips
    // when the robe folds back. Estimate that extra thickness at the wrist.
    surface.cuff = .75*radius*Math.max(0,cuff-rigid)/Math.max(1,cuff+rigid);
    // Measure how far the chosen support point lies outside the central
    // half of the palm. The two detail levels have different fingertips.
    surface.overhang = Math.max(0,Math.abs(tip.x-palm.position.x)-radius*.5);
  }
  return {tip,surface};
}

// Track the same point on a grip as the contact normal turns. Picking
// the extremal vertex afresh each frame can switch from thumb to little
// finger across a flat face. Tilt the wrist just enough to keep the other
// samples behind the tangent plane through the original point.
function keepSupport(pad: Glove['pad'], pivot: Vector3, grip: Quaternion) {
  source.copy(axis);
  for (let pass=0;pass<4;pass++) {
    let changed = false;
    for (const vertex of pad) {
      scratch.subVectors(vertex.local,pivot);
      const depth = scratch.dot(axis);
      if (depth>=-.00001) continue;
      axis.addScaledVector(scratch,-depth/scratch.lengthSq());
      changed = true;
    }
    if (!changed) break;
  }
  if (axis.lengthSq()>1e-8) grip.multiply(rotation.setFromUnitVectors(axis.normalize(),source));
}

export class PartnerReach {
  private readonly hips: Object3D;
  private readonly forearm: Object3D;
  private readonly wrist: Object3D;
  private readonly feet: FootLock[];
  private readonly hem?: HemLift;
  private readonly cape?: Object3D;
  private readonly oldCape = q();
  private readonly finger: Vector3;
  private readonly surface?: Glove;
  private readonly grip = q();
  private pad?: Glove['pad'][number];
  private lastPhase = 0;
  private pinPhase = 0;
  private partnerId = -1;
  private action?: PartnerAction;
  private rim = -1;
  private readonly oldHip = v();
  private readonly oldChest = q();
  private readonly oldHead = q();
  private readonly oldArm = q();
  private readonly oldElbow = q();
  private readonly oldHand = q();
  private readonly oldOther = q();
  private readonly weapon?: Object3D;
  private shown = false;
  private readonly sign: number;
  private readonly separateGlove: boolean;
  private readonly eyes?: Object3D;

  constructor(private readonly chest: Object3D, private readonly head: Object3D, private readonly arm: Object3D,
      private readonly other: Object3D, palm: Object3D) {
    this.sign = Math.sign(arm.position.x);
    this.hips = chest.parent!;
    this.forearm = arm.getObjectByName(arm.name.endsWith('_l')?'forearm_l':'forearm_r')!;
    this.wrist = palm.name.startsWith('socket_') ? palm.parent! : palm;
    const pad = gloveTip(arm,this.wrist,palm);
    this.separateGlove = this.wrist===palm && palm.children.some(n=>n instanceof Mesh);
    if (this.separateGlove) this.eyes = head.getObjectByName('eyes');
    this.finger = pad.tip;
    this.surface = pad.surface;
    if (this.surface) this.cape = chest.getObjectByName('cape');
    const left = this.hips.getObjectByName('hem_l'), right = this.hips.getObjectByName('hem_r');
    if (left && right && this.surface?.mesh instanceof SkinnedMesh)
      this.hem = new HemLift(this.surface.mesh,left,right,this.hips.position.y);
    this.feet = [new FootLock(this.hips,'l'),new FootLock(this.hips,'r')];
    this.weapon = this.wrist.getObjectByName('trail_sabre');
  }

  save() {
    this.hem?.save();
    if (this.cape) this.oldCape.copy(this.cape.quaternion);
    this.oldHip.copy(this.hips.position);
    this.oldChest.copy(this.chest.quaternion);
    this.oldHead.copy(this.head.quaternion);
    this.oldArm.copy(this.arm.quaternion);
    this.oldElbow.copy(this.forearm.quaternion);
    this.oldHand.copy(this.wrist.quaternion);
    this.oldOther.copy(this.other.quaternion);
    this.shown = this.weapon?.visible ?? false;
    this.hips.updateWorldMatrix(true,true);
    for (const foot of this.feet) foot.save();
  }

  restore() {
    this.hem?.restore();
    this.cape?.quaternion.copy(this.oldCape);
    this.hips.position.copy(this.oldHip);
    this.chest.quaternion.copy(this.oldChest);
    this.head.quaternion.copy(this.oldHead);
    this.arm.quaternion.copy(this.oldArm);
    this.forearm.quaternion.copy(this.oldElbow);
    this.wrist.quaternion.copy(this.oldHand);
    this.other.quaternion.copy(this.oldOther);
    if (this.weapon) this.weapon.visible = this.shown;
    for (const foot of this.feet) foot.restore();
  }

  // Signed by the planted leg so switching hands blends through a neutral
  // stance instead of transferring the entire knee bend on the next frame.
  private tuck = 0;
  get kneeTuck() { return this.tuck; }

  // Both the regular reach and a handover between two gestures use the
  // same planted soles. Interpolating hip and knee angles alone lifts a boot.
  replant(tuck: number) {
    this.tuck = tuck;
    inverse.copy(this.hips.matrixWorld).invert();
    for (const foot of this.feet) foot.solve(Math.sign(tuck),Math.abs(tuck));
  }

  place(actor: Object3D, action: PartnerAction, weight: number, phase: number, motion: number) {
    const mark = getPartnerContact(actor);
    if (!mark || !contactPoint(actor,point)) return false;
    const { chest, hips, arm, forearm, wrist, finger, sign } = this;
    normal.copy(mark.normal ?? scratch.set(0,1,0)).applyNormalMatrix(normalMatrix.getNormalMatrix(mark.target.matrixWorld));
    if (!normal.lengthSq() || !Number.isFinite(normal.lengthSq())) normal.set(0,1,0);
    this.restore();
    this.tuck = 0;
    if (this.weapon) this.weapon.visible = false;
    const beat = Math.sin(phase*Math.PI*4)*motion;
    const full = forearm.position.length()+wrist.position.length();
    const threshold = action==='highFive' ? .62 : .68;
    const held = this.surface?.pad.length && this.surface.shaft.length()>full*threshold ? this.surface : undefined;
    const longGrip = !!held && held.shaft.length()>=full;
    const short = !!held && !longGrip;
    const staff = !!held && longGrip && held.back>.35*full;
    const late = MathUtils.smoothstep(phase,.50,.64);
    const tap = this.separateGlove && action==='highFive';
    // Ease the fingertips in along the offered surface normal. An angular
    // blend alone sweeps the knuckles through the wing just before contact.
    const approach = tap ? .70*full*weight*(1-weight) : 0;
    const clearance = action==='feed' ? .009 : this.surface ? .007 : .004+approach;
    point.addScaledVector(normal,clearance);
    const parent = hips.parent!;
    parent.updateWorldMatrix(true,false);
    inverse.copy(parent.matrixWorld).invert();
    const contactHeight = scratch.copy(point).applyMatrix4(inverse).y;
    const raised = MathUtils.smoothstep(contactHeight,.72,.94);
    // For a low paw, hinge at the waist and transfer weight to the far
    // foot. A straight vertical squat would drive the long back accessory
    // through the floor and put the near knee through the animal's head.
    const low = this.surface ? 1-MathUtils.smoothstep(contactHeight/Math.max(.1,this.oldHip.y),.55,.91) : 0;
    // A palm at knee level sits beside the trailing panels. Fold the
    // contact-side cuff back independently so the wrist can stay neutral.
    const sweep = this.surface && action==='highFive'
      ? (this.surface.cuff ? 1 : MathUtils.smoothstep(contactHeight,.41,.60))*
        (1-MathUtils.smoothstep(contactHeight,.70,.93)) : 0;
    // When a muzzle is pointing straight up, turn the palm to offer food
    // and fold the sleeve away from the nose before solving the wrist.
    const offer = action==='feed' && this.surface?.cuff ? MathUtils.smoothstep(normal.y,.94,.99) : 0;
    const roll = this.surface?.cuff ? sign*(sweep+.97*offer) : 0;
    if (this.surface?.cuff && action==='highFive') {
      point.addScaledVector(normal,MathUtils.lerp(low*this.surface.cuff,.47*this.surface.overhang,sweep));
    }
    const shoulderY = this.oldHip.y+chest.position.y+arm.position.y;
    const overhead = tap ? MathUtils.smoothstep(contactHeight-shoulderY,-.12*full,.17*full) : 0;
    // Let the shoulders follow the presented paw while the pelvis and
    // travel heading stay planted. A side-on reach keeps the cape behind.
    const turn = this.separateGlove
      ? clamp(Math.atan2(scratch.x-this.oldHip.x,scratch.z-this.oldHip.z)*(.93-.32*overhead),-.90,.90)
      : sign*.13;
    const drop = clamp(shoulderY-contactHeight-full*.55-finger.length()*Math.max(0,normal.y),0,
      Math.max(0,this.oldHip.y*(.695-.215*low)))*weight;
    const squat = drop/Math.max(.1,this.oldHip.y);
    this.hem?.lift(squat,(1.5*roll+(longGrip ? .52*sign*sweep : 0))*weight);
    if (this.cape && sweep) {
      // A long implement swings behind the elbow. Open the back panel
      // farther on the same side while the traveller lowers the grip.
      this.cape.rotateX((longGrip ? .80 : .45)*sweep*weight);
      this.cape.rotateY((longGrip ? .80+.75*late : .40)*sign*sweep*weight);
    }
    hips.position.y -= drop;
    // Shift over the supporting leg to open space between the bulky sleeve
    // and the separate glove. Keep the elbow below the contact on this rig.
    if (this.separateGlove) hips.position.x -= sign*Math.min(.135,full*.25)*weight;
    // A compact grip leaves the near leg directly beneath a high muzzle.
    // Shift over the supporting hip before solving the planted ankles.
    if (short) hips.position.x -= sign*Math.min(.11,.15*full)*raised*weight;
    hips.position.x -= sign*.12*low*drop;
    hips.position.z -= (.06+.12*low)*drop;
    // On a slope an outstretched wing can be above shoulder level. Open
    // the chest as the forearm rises so it clears the chin and both eyes.
    chest.rotateX((.12-.255*overhead+(.28+.40*low)*squat+.022*beat)*weight);
    chest.rotateY((turn-sign*.82*low*squat)*weight);
    chest.rotateZ(-sign*(.07+(.28+.17*low)*squat)*weight);
    this.head.rotateX((.055+.1*squat)*weight);
    this.other.rotateZ(-sign*.23*weight);
    this.other.rotateX(.18*weight);
    hips.updateMatrixWorld(true);
    // In chest coordinates a world surface normal transforms as M^T n.
    // This keeps the chosen support vertex tangent on a scaled costume.
    // A sleeve bound to the skirt pulls the pad beyond the rigid wrist.
    // Leave enough bend at the elbow for the final skinned correction.
    const reach = this.surface?.cuff ? .79 : !held ? .935 : action!=='highFive' ? .83 : longGrip ? .93 : .90;
    for (let i=0; i<4; i++) {
      inverse.copy(chest.matrixWorld).invert();
      direction.copy(normal).applyMatrix3(normalMatrix.setFromMatrix4(chest.matrixWorld).transpose()).normalize();
      end.copy(point).applyMatrix4(inverse).addScaledVector(direction,finger.length());
      const excess = end.distanceTo(arm.position)-full*reach;
      if (excess<=0 || i===3) break;
      if (i===0) {
        // Rotate the shoulder toward the wrist just far enough to fit the
        // arm's arc. On tall targets the shoulder must rise, not dip.
        const a = arm.position.length(), b = end.length();
        if (a*b<1e-6) break;
        const angle = Math.acos(clamp(arm.position.dot(end)/(a*b),-1,1));
        const limit = Math.acos(clamp((a*a+b*b-(full*(reach-.005))**2)/(2*a*b),-1,1));
        axis.crossVectors(arm.position,end).normalize();
        chest.rotateOnAxis(axis,clamp(angle-limit,0,.94)*weight);
      } else {
        // Shift weight toward a short companion. Replant both feet below.
        inverse.copy(parent.matrixWorld).invert().multiply(chest.matrixWorld);
        offset.subVectors(end,arm.position).setLength(excess*weight)
          .applyMatrix3(normalMatrix.setFromMatrix4(inverse));
        hips.position.x += clamp(offset.x,-.04,.04);
        hips.position.z += clamp(offset.z,-.08,.08);
        hips.position.y = Math.max(this.oldHip.y*.23,hips.position.y+Math.min(0,offset.y));
      }
      hips.updateMatrixWorld(true);
    }
    if (hips.position.distanceToSquared(this.oldHip)>1e-10) {
      source.setFromMatrixColumn(inverse.copy(hips.matrix).invert(),1);
      inverse.copy(hips.matrixWorld).invert();
      let sink = 0;
      for (const foot of this.feet) sink=Math.max(sink,foot.sink(source));
      if (sink) {
        hips.position.y-=sink;
        hips.updateMatrixWorld(true);
        inverse.copy(chest.matrixWorld).invert();
        end.copy(point).applyMatrix4(inverse).addScaledVector(direction,finger.length());
      }
      const target = offset.copy(end);
      // A kneeling hand over the muzzle leaves less space than a raised
      // paw. Fold the near knee inward while keeping its sole planted.
      const tuck = action==='highFive' || !this.surface ? low*(1+.30*sweep)
        : Math.max(low,2.07*MathUtils.smoothstep(squat,.20,.44));
      this.replant(sign*tuck*weight);
      end.copy(target);
    }
    inverse.copy(chest.matrixWorld).invert();
    if (this.separateGlove) {
      // Aim from the eyes after the shoulder turn and lean. The public
      // rig uses XYZ rotations. Resolve roll first, then yaw and pitch
      // so the ray along the face's +Z axis passes through the surface.
      scratch.copy(point).addScaledVector(normal,-clearance).applyMatrix4(inverse).sub(this.head.position);
      const head = this.head;
      if (this.eyes) source.copy(this.eyes.position).multiply(head.scale);
      else source.setScalar(0);
      const c = Math.cos(head.rotation.z), s = Math.sin(head.rotation.z);
      const x = c*source.x-s*source.y, y = s*source.x+c*source.y;
      const depth = Math.sqrt(Math.max(1e-6,scratch.y*scratch.y+scratch.z*scratch.z-y*y));
      const length = Math.sqrt(Math.max(1e-6,scratch.lengthSq()-x*x-y*y));
      const yaw = Math.atan2(scratch.x,depth)-Math.atan2(x,length);
      const pitch = Math.atan2(y,depth)-Math.atan2(scratch.y,scratch.z);
      // A low paw sits beside the near knee. Follow it with the neck as
      // the torso folds, with up to 45 degrees of turn in a deep crouch.
      const follow = tap ? MathUtils.smoothstep(squat,.10,.35) : 0;
      const yawRange = .66+.12*follow;
      head.rotation.y = MathUtils.lerp(head.rotation.y,clamp(yaw,-yawRange,yawRange),weight);
      head.rotation.x = MathUtils.lerp(head.rotation.x,clamp(pitch,-.50,.80+.06*follow),weight);
    }
    // A side grip can touch with a different knuckle than the bare palm.
    // Keep this selection local to the cue so the next stroke starts with
    // the fingertip whose direction was measured in the bind pose.
    let contactIndex = this.surface?.i;
    if (held) {
      // A short grip can angle across the body. A long shaft must clear
      // the partner's raised forearm as the wrist follows the paw down.
      if (action==='highFive') goal.set(-sign*(short ? .65 : .12),-.17-(short ? 0 : .21*sweep),1);
      else goal.set(-sign*.60,.12,1);
      // With a two-ended grip, lowering the front clears the butt of the
      // staff over the forearm while its tip stays above the floor.
      const high = MathUtils.smoothstep(contactHeight,.72,.95);
      const up = MathUtils.smoothstep(normal.y,.94,.99);
      const forward = normal.dot(source.setFromMatrixColumn(parent.matrixWorld,2).normalize());
      const early = 1-MathUtils.smoothstep(phase,.36,.49);
      if (staff) {
        if (action==='highFive') {
          // As the paw comes down, turn the back end clear of the ears.
          goal.y = MathUtils.lerp(-.40,goal.y,high);
          goal.x += sign*.18*late*(1-high)*(1-MathUtils.smoothstep(forward,.05,.30));
        } else if (action==='pet') goal.set(-sign*(.58+.01*early*high),.05+(.12*early+.07*late)*high,1);
        else goal.lerp(scratch.set(-sign*.52,-.215,1),up);
      } else if (short) {
        if (action==='feed') goal.x -= sign*.10*early*MathUtils.smoothstep(-normal.y,0,.20);
        if (action==='highFive') goal.y -= .125*up*late*(1-high);
      } else if (action==='feed') goal.y += .05*up;
      else if (action==='pet') {
        goal.x += sign*.10*early*high;
        goal.y += .07*late*high*MathUtils.smoothstep(-forward,.74,.92);
      }
      goal.transformDirection(parent.matrixWorld).transformDirection(inverse);
      this.grip.copy(arm.quaternion).multiply(forearm.quaternion).multiply(wrist.quaternion);
      axis.copy(held.shaft).normalize().applyQuaternion(this.grip);
      this.grip.premultiply(rotation.setFromUnitVectors(axis,goal));
      // Roll the fingers around the grip without swinging the shaft back
      // through the animal. A low, forward-facing pad needs the thumb side
      // of a long grip. Present the other edge for a compact implement.
      let twist: number;
      if (short) {
        twist = .66;
        if (action==='pet') twist += .49*MathUtils.smoothstep(-forward,.65,.80);
        if (action==='highFive') twist += .07*raised;
      } else if (action==='highFive') {
        const roll = -.60*MathUtils.smoothstep(forward,.025,.28);
        twist = staff ? MathUtils.lerp(-.76,roll,high) : roll;
      } else if (action==='pet') {
        twist = -.31*(staff ? 1 : MathUtils.smoothstep(normal.y,.68,.84));
        if (!staff) twist -= .20*early*high;
      } else twist = (staff ? -.02 : .35)*up;
      this.grip.premultiply(rotation.setFromAxisAngle(goal,twist));
      axis.copy(direction).applyQuaternion(rotation.copy(this.grip).invert());
      // The character poses before the partner. A second solve in the same
      // frame has the updated surface, so only pin a grip across frames.
      if (phase<this.lastPhase || phase<.255 || actor.id!==this.partnerId || action!==this.action) {
        this.pinPhase=0;
        this.pad=undefined;
        this.rim=-1;
      }
      this.lastPhase=phase;
      this.partnerId=actor.id;
      this.action=action;
      const pin = phase>=.255 && (short || staff) && (this.pinPhase>0 ||
        (contactHeight<1.18 && (staff || action!=='feed' || normal.y<.93)));
      if (pin && (!this.pinPhase || phase===this.pinPhase)) {
        this.pinPhase=phase;
        this.pad=undefined;
        this.rim=-1;
        // Place an approaching hand on the side that will carry the stroke.
        // A downward fin meets the upper edge of the glove instead.
        if (staff && action==='pet' && contactHeight>.89) {
          scratch.set(0,0,-1).transformDirection(parent.matrixWorld).transformDirection(inverse);
          axis.addScaledVector(scratch.applyQuaternion(rotation.copy(this.grip).invert()),.31).normalize();
        } else if (short && action==='highFive' && normal.y<-.15) {
          scratch.set(0,1,0).transformDirection(inverse);
          axis.addScaledVector(scratch.applyQuaternion(rotation.copy(this.grip).invert()),.27).normalize();
        }
      }
      let best = pin ? this.pad : undefined;
      if (best) keepSupport(held.pad,best.local,this.grip);
      else {
        let lowest = Infinity;
        for (const vertex of held.pad) {
          const distance = vertex.local.dot(axis);
          if (distance<lowest) {
            lowest=distance;
            best=vertex;
          }
        }
        if (pin) this.pad=best;
      }
      contactIndex=best!.index;
      scratch.copy(best!.local);
      end.copy(point).applyMatrix4(inverse).sub(scratch.applyQuaternion(this.grip));
    }
    const passes = held ? 6 : 4;
    for (let pass=0; pass<passes; pass++) {
      if (this.separateGlove) scratch.set(sign*.06,-1,-.18);
      else if (short && action==='highFive') scratch.set(sign*(.60+.18*raised),-1.25+.50*raised,-.26);
      else scratch.set(sign*.78,-.75,-.26);
      chain(arm,forearm,wrist,end,scratch,weight);
      total.copy(arm.quaternion).multiply(forearm.quaternion);
      source.copy(direction).negate().applyQuaternion(total.invert());
      offset.copy(finger).normalize().applyQuaternion(wrist.quaternion);
      rotation.setFromUnitVectors(offset,source).multiply(wrist.quaternion);
      if (held) rotation.multiplyQuaternions(total,this.grip);
      else if (!pass && offer) rotation.premultiply(this.grip.setFromAxisAngle(source,-1.5*offer));
      wrist.quaternion.slerp(rotation,weight);
      if (!pass) hips.updateMatrixWorld(true);
      else arm.updateMatrixWorld(true);
      if (!this.surface || pass===passes-1 || weight<.90) break;
      const {mesh,edge} = this.surface;
      const locked = held && this.pinPhase>0 && this.pinPhase!==phase;
      if (locked && this.rim>=0) contactIndex=this.rim;
      mesh.getVertexPosition(contactIndex!,offset).applyMatrix4(mesh.matrixWorld);
      offset.subVectors(point,offset);
      let depth = 0, leading = -1;
      // A blended knuckle can project past the chosen fingertip while the
      // wrist turns. Check only the cached rim of the glove against the pad.
      if (!locked) for (const id of edge) {
        mesh.getVertexPosition(id,scratch).applyMatrix4(mesh.matrixWorld).add(offset).sub(point);
        const h = scratch.dot(normal);
        const score = h + 5*(scratch.lengthSq()-h*h);
        if (score<depth) {depth=score; leading=id; source.copy(scratch);}
      }
      if (depth<-.002) {
        if (held && this.pinPhase) this.rim=leading;
        // The grip and weapon rotate as one. Seat the leading knuckle
        // against the pad instead of lifting the whole grip away from it.
        const t = held ? 1 : Math.min(1,(-depth-.002)/.023);
        offset.addScaledVector(source,-t);
        if (!held) offset.addScaledVector(normal,Math.max(0,t*source.dot(normal)-depth-.002+.006*t));
      }
      if (offset.lengthSq()<1e-7) break;
      if (offset.lengthSq()>.0025) offset.setLength(.05);
      end.addScaledVector(offset.applyMatrix3(normalMatrix.setFromMatrix4(inverse)),weight);
    }
    return true;
  }
}
