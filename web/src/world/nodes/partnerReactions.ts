import { Box3, MathUtils, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3, type Group, type Object3D } from 'three';
import { setPartnerContact } from './partnerContact';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './partnerActions';
import type { CompanionRoam } from './CompanionRoam';
import type { HdPet, PetAction } from './PetPortrait';

// Prefer a pack's dedicated take, then a gesture from the same creature rig.
const responses: Record<PartnerAction, string[]> = {
  pet: ['pet', 'sit', 'look'],
  feed: ['feed', 'sniff', 'look'],
  highFive: ['highFive', 'startle', 'look'],
  cheer: ['cheer', 'shake', 'look'],
  guard: ['guard', 'look', 'sit'],
  flight: ['flight', 'glide', 'fly', 'look'],
  assist: ['assist', 'attack'],
};

const smooth = MathUtils.smoothstep;
const size = new Vector3();
const touchFacing = -2.12;
// A long foreleg comes forward to meet a standing traveller. Small animals
// need to lift the pad farther above the shoulder for a crouching traveller.
const raisedPaw = new Vector3(.28,.93,.29).normalize();
const sidePaw = new Vector3(.50,.79,.36).normalize();
const offeredPaw = new Vector3(.49,.234,.839).normalize();
const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

type Touch = 'pet' | 'feed' | 'highFive';

// The field owns a permanent follower or a visiting actor, never both for
// one touch. Visitors disappear on dismissal, but the player can still ease
// out using the pose already sampled on the last frame.
const followers = new WeakMap<Object3D,PartnerReactions>();
const releases = new WeakMap<Object3D,()=>void>();

export function fieldActionSide(actor: Object3D) {
  return followers.get(actor)?.actionSide ?? 0;
}

export function onFieldTouchRelease(actor: Object3D, release?: () => void) {
  if (release) releases.set(actor,release);
  else releases.delete(actor);
}

export function releaseFieldTouch(actor: Object3D): boolean {
  const release = releases.get(actor);
  const returning = followers.get(actor)?.withdraw();
  release?.();
  return !!release || !!returning;
}

// A rigid sculpt supplies direct references at assembly. This keeps the
// per-model attachment points inside the corresponding optional asset module.
type RigidContacts = {
  mask: Mesh; wing: Mesh; head?: Object3D; hinge?: Object3D;
  highFive?: [number, number, number];
};
type Surface = {
  mesh: Mesh; vertex: number; paired?: boolean; pivot?: Object3D; rest: Quaternion; base: Vector3;
  head?: { bone: Object3D; rest: Quaternion };
};
const patches = new WeakMap<Mesh, Partial<Record<Touch, Surface>>>();
const contactAction = (action?: PartnerAction): action is Touch =>
  action === 'pet' || action === 'feed' || action === 'highFive';

/** Pick a real vertex, once per surface and cue, in the undeformed mesh.
 * The posed position is evaluated from the same skin weights as the renderer. */
function surface(mesh: Mesh, action: Touch, rigid?: RigidContacts): Surface {
  let cache = patches.get(mesh);
  if (!cache) patches.set(mesh, cache = {});
  const found = cache[action];
  if (found) return found;
  const attrs = mesh.geometry.attributes, pos = attrs.position;
  const bones = mesh instanceof SkinnedMesh ? mesh.skeleton.bones : [];
  const hand = action === 'highFive';
  let pivot: Object3D | undefined;
  let joints: number[] = [];
  if (bones.length) {
    const named = (name: string) => bones.find(bone => bone.name === name);
    pivot = hand ? named('leg_fl') ?? named('wing_l') ?? named('fin_l') : named('head');
    const candidates = hand ? ['paw_fl','wing_tip_l','fin_tip_l'] : ['head'];
    joints = candidates.map(label => bones.findIndex(bone => bone.name === label)).filter(i => i >= 0);
  } else if (hand) {
    pivot = rigid?.hinge ?? mesh;
  } else pivot = rigid?.head;
  const typed = joints.length && attrs.skinIndex && attrs.skinWeight;
  const applies = (i: number) => !typed ||
    joints.includes(attrs.skinIndex.getX(i)) && attrs.skinWeight.getX(i) > .72;
  const bounds = new Box3();
  const point = new Vector3();
  for (let i=0; i<pos.count; i++) if (applies(i)) bounds.expandByPoint(point.fromBufferAttribute(pos,i));
  const all = bounds.isEmpty();
  if (all) for (let i=0; i<pos.count; i++) bounds.expandByPoint(point.fromBufferAttribute(pos,i));
  const extent = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  let best = -Infinity, index = 0;
  for (let i=0; i<pos.count; i++) {
    if (!all && !applies(i)) continue;
    const x = (pos.getX(i)-center.x)/Math.max(.001,extent.x);
    const y = (pos.getY(i)-center.y)/Math.max(.001,extent.y);
    const z = (pos.getZ(i)-center.z)/Math.max(.001,extent.z);
    const outward = attrs.normal?.getZ(i) ?? 0;
    const up = attrs.normal?.getY(i) ?? 0;
    // Favour the exposed, forward part of the forehead. The highest vertex
    // can be recessed between two ears even if both ears have their own joint.
    const forehead = typed || (rigid && !rigid.head) ? y+2.05*z+.10*up+.09*outward : y+.60*z+.08*up;
    // Present the outer surface of the wing to the palm.
    const wing = pivot?.name==='wing_l' || (rigid && !rigid.head);
    const outer = wing ? .15*extent.x*(attrs.normal?.getX(i) ?? 0) : 0;
    const score = hand ? (pivot?.name === 'leg_fl' ? -.86*y+.4*z : Math.abs(pos.getX(i))+.18*pos.getZ(i)+outer) :
      action === 'pet' ? forehead-1.16*x*x : z-.48*x*x-.65*(y+.1)**2 + .12*outward + .05*up;
    if (score > best) { best = score; index = i; }
  }
  const head = pivot?.name === 'leg_fl' ? bones.find(bone => bone.name === 'head') : undefined;
  return cache[action] = {
    mesh, pivot, vertex: index, rest: new Quaternion(), base: new Vector3(),
    head: head ? { bone: head, rest: new Quaternion() } : undefined,
  };
}

/** A coarser mesh can have a different best crown or muzzle vertex. Pick a
 * retained vertex near the detailed landmark, while both LODs are resident.
 * Matching the rest point and skin weights keeps both animated points paired. */
function pairLandmarks(actor: HdPet, action: Touch) {
  const meshes: SkinnedMesh[] = [];
  actor.handle.root.traverse(node => {
    if (node instanceof SkinnedMesh) meshes.push(node);
  });
  if (meshes.length !== 2) return;
  const [near, far] = meshes.sort((a,b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  const detail = surface(near, action);
  if (detail.paired) return;
  const coarse = surface(far, action);
  detail.paired = true;
  const high = near.geometry.attributes, low = far.geometry.attributes;
  if (!high.skinIndex || !low.skinIndex || !high.skinWeight || !low.skinWeight) return;
  const joint = high.skinIndex.getX(detail.vertex);
  const name = near.skeleton.bones[joint]?.name;
  const other = far.skeleton.bones.findIndex(b => b.name === name);
  if (other < 0) return;
  const sameSkin = (i: number, j: number) => {
    for (let k = 0; k < 4; k++) {
      const a = high.skinWeight.getComponent(i,k), b = low.skinWeight.getComponent(j,k);
      if (Math.abs(a-b) > .00025) return false;
      if (a > .00025 && near.skeleton.bones[high.skinIndex.getComponent(i,k)]?.name !==
        far.skeleton.bones[low.skinIndex.getComponent(j,k)]?.name) return false;
    }
    return true;
  };
  const origin = new Vector3().fromBufferAttribute(high.position, detail.vertex);
  const point = new Vector3();
  // Keep a shared landmark when both levels selected it independently.
  // A thin wing has coincident vertices on its outer and inner faces.
  // Replacing the selected index with the first seam match can reverse
  // the palm normal while leaving the measured point completely still.
  if (detail.pivot?.name==='wing_l' && sameSkin(detail.vertex,coarse.vertex) &&
      point.fromBufferAttribute(low.position,coarse.vertex).distanceToSquared(origin)<1e-10) return;
  const preferOuter = detail.pivot?.name==='wing_l' && high.normal && low.normal;
  const outer = preferOuter ? new Vector3().fromBufferAttribute(high.normal,detail.vertex) : undefined;
  const direction = new Vector3();
  // Restrict the search to the same anatomical feature. A 0.1 mm grid
  // allows for small differences in the two files' position quantization.
  const radius = Math.min(.2, .06 * actor.model.heightM);
  const key = () => (Math.round(point.x * 1e4) * 8192 + Math.round(point.y * 1e4)) * 8192 + Math.round(point.z * 1e4);
  const retained = new Map<number, number>();
  let best = radius * radius;
  for (let i = 0; i < low.position.count; i++) {
    if (low.skinIndex.getX(i) !== other || low.skinWeight.getX(i) <= .72) continue;
    point.fromBufferAttribute(low.position, i).sub(origin);
    if (point.lengthSq() >= best) continue;
    const cell = key(), old = retained.get(cell);
    if (outer && old!==undefined && direction.fromBufferAttribute(low.normal,old).dot(outer) >=
      direction.fromBufferAttribute(low.normal,i).dot(outer)) continue;
    retained.set(cell, i);
  }
  for (let i = 0; i < high.position.count; i++) {
    if (high.skinIndex.getX(i) !== joint || high.skinWeight.getX(i) <= .72) continue;
    point.fromBufferAttribute(high.position, i).sub(origin);
    const distance = point.lengthSq() + (outer ? 1e-12*
      direction.fromBufferAttribute(high.normal,i).distanceToSquared(outer) : 0);
    if (distance >= best) continue;
    const match = retained.get(key());
    if (match === undefined || !sameSkin(i,match)) continue;
    best = distance;
    detail.vertex = i;
    coarse.vertex = match;
  }
}

function posed(target: Surface, point: Vector3, normal?: Vector3) {
  const { mesh, vertex: index } = target;
  const attrs = mesh.geometry.attributes;
  const skin = mesh instanceof SkinnedMesh && attrs.skinIndex && attrs.skinWeight;
  point.fromBufferAttribute(attrs.position,index);
  if (normal) {
    if (attrs.normal) normal.fromBufferAttribute(attrs.normal,index);
    else normal.set(0,1,0);
    if (skin) mesh.applyBoneTransform(index, normal.add(point));
  }
  if (skin) {
    mesh.applyBoneTransform(index,point);
    if (normal) normal.sub(point);
  }
  normal?.normalize();
}

/** Coordinates a single response on the existing companion root. The root
 * remains a sibling of the player rig, including during a costume change. */
export class PartnerReactions {
  private readonly start = new Vector3();
  private readonly target = new Vector3();
  private readonly previous = new Vector3();
  private yaw = 0;
  private player?: Object3D;
  private gesture?: PartnerAction;
  private clip?: string;
  private time = 0;
  private phase = 0;
  private pace = 0;
  private impact?: PetAction;
  private remaining = 0;
  bow = 0;
  wag = 0;
  raise = 0;
  soften = 0;

  private rigid?: RigidContacts;
  private readonly ornaments: {node: Object3D; rest: Vector3}[] = [];
  private withdrawing = false;
  constructor(private readonly group: Group) { followers.set(group,this); }

  bindRigid(parts?: RigidContacts) {
    this.restore();
    this.rigid = parts;
    this.candidates.length = 0;
    this.ornaments.length = 0;
    if (parts && !parts.head) {
      // On the public floating rig the two mesh groups beside the face
      // carry the orbiting shards and the evolved form's crest. Body,
      // wings and tail are individual meshes, never part of these groups.
      for (const node of this.group.children) {
        if (node === parts.mask.parent || node instanceof Mesh || !node.children.length) continue;
        if (node.children.every(child => child instanceof Mesh))
          this.ornaments.push({node,rest:node.position.clone()});
      }
    }
  }

  private readonly origin = new Vector3();
  private readonly point = new Vector3();
  private readonly normal = new Vector3();
  private readonly offset = new Vector3();
  private readonly reach = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly bend = new Quaternion();
  private readonly inverse = new Matrix4();
  private readonly modified: Surface[] = [];
  private readonly candidates: Mesh[] = [];
  private weight = 0;
  private headTilt = 0;
  private paw = raisedPaw;
  private facing = touchFacing;
  private tall = false;
  private longStep = false;
  private cheerX = 0;
  private flank = 1;

  // Keep the celebratory turn beside the traveller. Unlike a touch cue the
  // animal has no outstretched paw to separate its chest from the player.
  // Project the existing mesh bounds toward the raised arm at both ends
  // of the turn. This runs once per cue, including for the rigid fallback.
  private planCheer(player: Object3D) {
    const { group } = this;
    // Leave room for the travelling sabre's outward arc at wrist height.
    let sleeve = this.rigid && !this.rigid.head ? 1.22 : .94;
    for (const side of ['l','r']) {
      const shoulder = player.getObjectByName('upper_arm_'+side);
      const elbow = shoulder?.getObjectByName('forearm_'+side);
      const hand = elbow?.getObjectByName('hand_'+side);
      if (shoulder && elbow && hand && this.flank*shoulder.position.x>0) {
        const tip = hand.getObjectByName('attack_tip');
        const grip = tip ? Math.max(.15,tip.position.length()) : .15;
        sleeve = Math.max(sleeve,this.flank*shoulder.position.x+elbow.position.length()+hand.position.length()+grip);
      }
    }
    group.updateWorldMatrix(true,true);
    const local = new Matrix4().copy(group.matrixWorld).invert();
    const bounds = new Box3();
    let reach = 0;
    group.traverseVisible(node=>{
      if (!(node instanceof Mesh) || !node.geometry.attributes.position) return;
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const box = node.geometry.boundingBox;
      if (!box || box.isEmpty()) return;
      bounds.copy(box).applyMatrix4(this.inverse.multiplyMatrices(local,node.matrixWorld));
      const x = (this.flank < 0 ? bounds.max.x : -bounds.min.x)*group.scale.x;
      const z = bounds.max.z*group.scale.z;
      for (const yaw of [.84,1.02,1.20]) reach = Math.max(reach,Math.cos(yaw)*x+Math.sin(yaw)*z);
    });
    this.cheerX = sleeve+reach+.06;
  }

  /** Undo the small interaction layer before either the HD or OSS pose runs. */
  restore() {
    for (const {node,rest} of this.ornaments) node.position.copy(rest);
    for (const patch of this.modified) {
      patch.pivot!.quaternion.copy(patch.rest);
      patch.pivot!.position.copy(patch.base);
      patch.pivot!.updateMatrixWorld(true);
      if (patch.head) {
        patch.head.bone.quaternion.copy(patch.head.rest);
        patch.head.bone.updateMatrixWorld(true);
      }
    }
    this.modified.length = 0;
  }

  private find(action: Touch, actor?: HdPet) {
    const meshes = this.candidates;
    meshes.length = 0;
    if (actor) {
      actor.handle.root.traverseVisible(object => {
        if (object instanceof SkinnedMesh) meshes.push(object);
      });
      if (meshes.length > 1 && !meshes[0].castShadow) meshes.reverse();
    } else if (this.rigid) {
      meshes.push(action === 'highFive' ? this.rigid.wing : this.rigid.mask);
    }
    return meshes;
  }

  private turn(patch: Surface, action: Touch, amount: number, small: boolean) {
    const pivot = patch.pivot;
    if (!pivot?.parent || amount <= 0) return;
    patch.rest.copy(pivot.quaternion);
    patch.base.copy(pivot.position);
    this.modified.push(patch);
    if (patch.head) {
      patch.head.rest.copy(patch.head.bone.quaternion);
      patch.head.bone.rotateZ(this.headTilt * amount);
      patch.head.bone.updateMatrixWorld(true);
    }
    const mountHead = pivot === this.rigid?.head;
    if (action === 'highFive' || mountHead || this.tall || (action === 'feed' && (small || pivot.parent.name === 'body'))) {
      posed(patch, this.point);
      const local = this.inverse.copy(pivot.parent.matrixWorld).invert();
      this.from.copy(this.point).applyMatrix4(patch.mesh.matrixWorld).applyMatrix4(local)
        .sub(pivot.position).normalize();
      // Let the animal present its muzzle with a natural upward tilt. Leave
      // a little of the eating take underneath, including its chewing motion.
      if (mountHead) {
        // The rider's companion bows from the neck. Keep the shoulder,
        // folded wings and four planted feet at their full scale.
        this.to.set(0,action === 'feed' ? .035 : .22,1);
        pivot.position.y -= .243*amount;
        pivot.position.z += .062*amount;
      } else if (this.tall && action !== 'highFive') this.to.set(0, action === 'pet' ? .195 : .127, 1);
      else if (action === 'feed') this.to.set(0,small ? .84 : .52,small ? .54 : .85);
      else if (pivot.name === 'leg_fl') this.to.copy(this.paw);
      else if (this.rigid?.highFive) this.to.set(...this.rigid.highFive);
      else this.to.set(.78,.44,.45);
      this.to.transformDirection(this.group.matrixWorld).transformDirection(local);
      this.bend.setFromUnitVectors(this.from, this.to);
      const mix = mountHead ? .96 : action === 'feed' && !this.tall ? Math.min(.88, 1.28 / (2*Math.acos(Math.min(1,this.bend.w)))) : 1;
      pivot.quaternion.slerp(this.bend.multiply(patch.rest), amount * mix);
      if (action==='highFive' && (pivot.name==='wing_l' || (this.rigid && !this.rigid.head))) {
        // Open the flight feathers around the reach axis. The wing tip
        // stays at the same distance from its shoulder throughout.
        pivot.quaternion.premultiply(this.bend.setFromAxisAngle(this.to,.70*amount));
      }
      if (small && action === 'feed') {
        // Counter the downward sniff with a few centimetres of neck lift.
        // Keep the body and each of the four planted legs in their own pose.
        pivot.updateMatrixWorld(true);
        posed(patch,this.point);
        const height = this.group.worldToLocal(patch.mesh.localToWorld(this.point)).y * this.group.scale.y;
        const lift = MathUtils.clamp(.305 - height, 0, .044) * amount;
        this.to.set(0,1,0).transformDirection(this.group.matrixWorld).transformDirection(local);
        pivot.position.addScaledVector(this.to, lift / Math.max(.001,pivot.parent.getWorldScale(this.from).y));
      }
    } else if (small) {
      // A small ground companion can offer its forehead or lift its muzzle
      // without changing scale or breaking contact with the ground.
      pivot.rotateX(-.28*amount);
    }
    pivot.updateMatrixWorld(true);
  }

  private prepareMark(action: Touch, actor?: HdPet) {
    const sizeM = actor?.grounded ? actor.model.heightM * this.group.scale.y : 0;
    const small = sizeM > 0 && sizeM < .85;
    this.tall = sizeM > 1.45;
    const height = action === 'pet' ? 1.02 : action === 'feed' ? .99 : 1.08;
    // A crouch brings the knee and boot forward. Wider companions also
    // need space for the traveller's belt before planting the supporting feet.
    const crouch = sizeM > 0 ? 1 - smooth(sizeM, .95, 1.10) : 0;
    const spread = crouch * smooth(sizeM, .55, .85) * (action === 'highFive' ? 1 : .5);
    const kneel = action === 'pet' ? crouch : 0;
    this.reach.set(.40 + .03 * spread + .022 * kneel, height, .30 + .01 * crouch + .05 * spread + .013 * kneel);
    if (this.rigid?.head && action==='pet') {
      // Let the rider lean over the crest without meeting it forehead first.
      this.reach.x += .048;
      this.reach.z += .022;
    }
    this.headTilt = 0;
    this.paw = this.tall ? offeredPaw : raisedPaw;
    // A hovering partner turns side-on so the reaching wing, not the
    // forehead, leads the approach. Use the same angle in both pose passes.
    const hovering = actor ? !actor.grounded : !this.rigid?.head;
    if (hovering && action==='highFive') {
      this.reach.x+=.05;
      this.reach.z+=.03;
    }
    this.facing = action === 'highFive' && hovering ? -2.89 : touchFacing;
    this.offset.set(0,0,0);
    if (actor) pairLandmarks(actor, action);
    const mesh = this.find(action, actor)[0];
    if (!mesh) return;
    this.group.updateWorldMatrix(true, false);
    this.group.updateMatrixWorld(true);
    const patch = surface(mesh,action,this.rigid);
    const joint = mesh instanceof SkinnedMesh && patch.pivot?.name === 'leg_fl'
      ? mesh.skeleton.bones.findIndex(bone => bone === patch.pivot) : -1;
    this.longStep = this.tall && action==='highFive' && joint >= 0;
    if (mesh instanceof SkinnedMesh && joint >= 0) {
      // An approaching paw can still be locked to its last stride. Plan the
      // raised pad from the resting shoulder and leg length, before foot IK.
      this.from.setFromMatrixPosition(this.inverse.copy(mesh.skeleton.boneInverses[joint]).invert());
      this.from.applyMatrix4(this.inverse.copy(mesh.bindMatrix).invert());
      const length = this.to.fromBufferAttribute(mesh.geometry.attributes.position, patch.vertex).distanceTo(this.from);
      this.offset.copy(this.from).addScaledVector(this.paw,this.tall ? length * 1.095 : length);
      // On a short foreleg the palm can land beside the cheek. Let the
      // companion tilt its head away while the paw and supporting legs stay put.
      if (actor && crouch > 0 && patch.head) {
        const crown = mesh.skeleton.bones.findIndex(b => b === patch.head?.bone);
        this.from.setFromMatrixPosition(this.inverse.copy(mesh.skeleton.boneInverses[crown]).invert());
        this.from.applyMatrix4(this.inverse.copy(mesh.bindMatrix).invert());
        let gap = (this.offset.x - this.from.x) / actor.model.heightM;
        if (Math.abs(gap) < .24) {
          this.paw = sidePaw;
          this.offset.addScaledVector(raisedPaw,-length).addScaledVector(sidePaw,length);
          gap = (this.offset.x - this.from.x) / actor.model.heightM;
        }
        this.headTilt = .50 * crouch * Math.sign(gap) * (1 - smooth(Math.abs(gap), .28, .42));
      }
      this.group.worldToLocal(mesh.localToWorld(this.offset));
      return;
    }
    this.turn(patch, action, 1, small);
    posed(patch,this.offset);
    this.group.worldToLocal(mesh.localToWorld(this.offset));
    // Sitting draws the crown back over the chest. Reserve that travel
    // before planting the paws so the root will stay still during the cue.
    if (this.tall && actor && action === 'pet') this.offset.z -= .044 * actor.model.heightM;
    this.restore();
  }

  /** Publish only after posing. The player consumes the actual visual point
   * in this frame, including skinned, mirrored and articulated surfaces. */
  finish(actor?: HdPet, grounded = false) {
    const action = this.gesture;
    if (!contactAction(action) || !this.player || !this.group.parent || this.weight <= 0) return;
    const small = !!actor?.grounded && actor.model.heightM * this.group.scale.y < .85;
    const meshes = this.find(action, actor);
    if (!meshes.length) return;
    this.group.updateWorldMatrix(true, false);
    this.group.updateMatrixWorld(true);
    for (const mesh of meshes) this.turn(surface(mesh,action,this.rigid), action, this.weight, small);
    const mark = surface(meshes[0],action,this.rigid);
    if (this.ornaments.length) {
      // Orbit above and behind the offered surface. Keep the gems' own
      // spin and dimensions, and ease back with the same approach weight.
      this.to.set(action==='highFive' ? -.17 : 0,.045,-.18);
      for (const {node,rest} of this.ornaments)
        node.position.copy(rest).addScaledVector(this.to,this.weight);
    }
    posed(mark,this.point,this.normal);
    if (!grounded) {
      // A hovering familiar can meet the hand with the actual wing tip or
      // muzzle while the rest of its floating animation continues.
      this.target.copy(this.reach);
      if (this.player !== this.group.parent) this.group.parent.worldToLocal(this.player.localToWorld(this.target));
      this.group.parent.worldToLocal(mark.mesh.localToWorld(this.origin.copy(this.point)));
      // Plan against the final facing. Rotating a wide wing through its
      // approach angle would otherwise swing the entire torso around its tip.
      this.origin.sub(this.group.position);
      const yaw = this.facing - this.group.rotation.y;
      const { x, z } = this.origin;
      this.origin.x = x*Math.cos(yaw) + z*Math.sin(yaw);
      this.origin.z = z*Math.cos(yaw) - x*Math.sin(yaw);
      this.group.position.lerp(this.target.sub(this.origin), this.weight);
      this.group.updateMatrixWorld(true);
    }
    if (actor) {
      // The pool sampled attachments before this extra pose. Refresh only
      // sockets below the joint we moved, including the dominant LOD pad.
      for (const patch of this.modified) {
        for (const name of actor.model.sockets) {
          const node = patch.pivot!.getObjectByName(name);
          if (!node) continue;
          if (name === 'socket_paw_fl') node.userData.hdStance = false;
          if (patch !== mark) continue;
          const proxy = actor.handle.socket(name);
          if (!proxy) continue;
          proxy.matrix.copy(actor.handle.root.matrixWorld).invert().multiply(node.matrixWorld);
          proxy.matrix.decompose(proxy.position,proxy.quaternion,proxy.scale);
          proxy.updateMatrixWorld(true);
        }
      }
    }
    setPartnerContact(this.group, mark.mesh, this.point, this.normal, mark);
  }


  get action() { return this.gesture; }
  get progress() { return this.gesture ? this.phase : null; }
  get active() { return !!this.player; }

  // The player solves the near hand in world metres. A floating public
  // familiar is torso-centred, whereas HD actors use a foot origin.
  lift(action: PartnerAction, actor?: HdPet, mount = false) {
    const scale = this.group.getWorldScale(size).y;
    if (actor) return scale * actor.model.heightM * (action === 'pet' ? .89 : action === 'feed' ? .66 : .74);
    if (mount) return scale * (action === 'pet' ? 1.33 : action === 'feed' ? 1.20 : 1.19);
    return scale * (action === 'pet' ? .18 : action === 'feed' ? .03 : .08);
  }

  private capture() {
    this.start.copy(this.group.position);
    this.previous.copy(this.start);
    this.yaw = this.group.rotation.y;
    this.time = this.phase = this.weight = this.pace = 0;
  }

  // A follower may start on the opposite side of the player while routing
  // around an obstacle. Choose the hand by its destination, not that start.
  get actionSide() {
    return this.gesture && this.group.parent === this.player ? this.flank : 0;
  }

  begin(action: PartnerAction, player: Object3D, actor?: HdPet, side = 1) {
    if (!this.group.visible || !this.group.parent || player === this.group) return false;
    this.restore();
    setPartnerContact(this.group);
    this.withdrawing = false;
    this.capture();
    this.flank = side < 0 ? -1 : 1;
    if (contactAction(action)) {
      this.prepareMark(action, actor);
      if (side < 0) {
        // Rotate the entire contact plan about the player. The chosen pad,
        // wing and muzzle stay on their original skeleton and surface.
        this.facing -= 2*Math.atan2(this.reach.x,this.reach.z);
        this.reach.x *= -1;
      }
    } else if (action === 'cheer') this.planCheer(player);
    this.player = player;
    this.gesture = action;
    this.clip = actor && responses[action].find(name => actor.model.clips.includes(name));
    this.impact = undefined;
    return true;
  }

  // Return from the displayed pose, even if the panel closes during
  // approach. Drop the active action and the marker immediately. The next
  // simulation tick restores the joint layer before sampling locomotion.
  withdraw() {
    if (!this.player || !contactAction(this.gesture)) return false;
    this.capture();
    setPartnerContact(this.group);
    this.gesture = this.clip = undefined;
    this.withdrawing = true;
    return true;
  }

  // A hit interrupts the shared cue. Ease out from the current offset,
  // even if the hit arrived halfway through the approach.
  play(action: PetAction, seconds = .7) {
    if (this.active) {
      this.restore();
      setPartnerContact(this.group);
      this.capture();
      this.gesture = undefined;
      this.clip = undefined;
    }
    this.withdrawing = false;
    this.impact = action;
    this.remaining = seconds;
  }

  reset() {
    this.restore();
    setPartnerContact(this.group);
    this.withdrawing = false;
    this.player = this.gesture = this.clip = this.impact = undefined;
    this.bow = this.wag = this.raise = this.soften = this.pace = 0;
  }

  /** Apply before obstacle avoidance, height sampling and foot IK. No scale
   * changes are needed for either evolution stage or mobile framing. */
  place(dt: number, reduced: boolean, grounded: boolean, airborne: boolean, halfHeight = 0) {
    const { player, group, gesture } = this;
    if (!player) return;
    if (!group.parent || (airborne && gesture !== 'flight')) { this.reset(); return; }
    this.time += Math.max(0, dt);
    const p = this.phase = this.time / (gesture ? PARTNER_ACTION_SECONDS[gesture] : this.withdrawing ? .32 : .18);
    this.bow = this.wag = this.raise = this.soften = this.pace = 0;
    if (p >= 1 - 1e-8) {
      setPartnerContact(group);
      this.withdrawing = false;
      this.player = this.gesture = this.clip = undefined;
      return;
    }
    if (!gesture) {
      const back = 1 - smooth(p, 0, 1);
      group.position.lerp(this.start, back);
      group.rotation.y += shortest(this.yaw - group.rotation.y) * back;
      if (this.withdrawing && grounded && dt > 0) {
        this.pace = Math.hypot(group.position.x-this.previous.x,group.position.z-this.previous.z)/dt;
        this.previous.copy(group.position);
      }
      return;
    }
    const approach = smooth(p, 0, .26);
    const weight = this.weight = approach * (1 - smooth(p, .71, 1));
    const wave = Math.sin(2 * Math.PI * smooth(p, .24, .74));
    const accent = weight * (reduced ? .18 : 1);
    const lift = Math.sin(Math.PI * smooth(p, .28, .68));
    switch (gesture) {
      case 'pet': this.bow = (.33 + wave * .18) * accent; this.soften = .72 * accent; break;
      case 'feed': this.bow = (.29 + wave * wave * .43) * accent; break;
      case 'highFive': this.raise = lift * accent; this.bow = -.29 * this.raise; break;
      case 'cheer': this.wag = wave * accent; this.bow = -.24 * this.wag; break;
      case 'guard': this.bow = .41 * accent; break;
      case 'flight': this.raise = .78 * accent; break;
      case 'assist': this.bow = -.38 * wave * accent; break;
    }
    if (airborne) {
      // Keep the flight formation. Never drag a soaring companion down to a hand.
      group.rotation.z += .12 * this.raise;
      return;
    }
    const touch = contactAction(gesture);
    // Allow the last part of the approach to settle before contact, and
    // keep the pads under the body until the departure stride starts.
    // Give a long foreleg the whole approach to turn towards the hand.
    const stride = this.longStep && gesture==='highFive' ? .25 : .20;
    const walkIn = grounded && touch ? smooth(p,0,stride) : approach;
    const walkOut = grounded && touch ? 1-smooth(p,1-stride,1) : weight;
    const facing = touch ? this.facing : gesture === 'guard' || gesture === 'assist' ? 0 : -1.02*this.flank;
    const target = gesture === 'cheer'
      ? this.target.set(this.flank*this.cheerX,0,.34)
      : this.target.set(this.flank*.50,0,.20);
    if (touch) {
      // Place the face, wing or pad at the mark, not the root beneath it.
      const c = Math.cos(facing), s = Math.sin(facing);
      const x = group.scale.x * this.offset.x, z = group.scale.z * this.offset.z;
      target.x = this.reach.x - (c*x+s*z);
      target.z = this.reach.z - (c*z-s*x);
    }
    if (group.parent !== player) group.parent.worldToLocal(player.localToWorld(target));
    if (!grounded) target.y += Math.max(.1, 1.09 - halfHeight) + .13 * this.raise + .07 * this.wag - .08 * this.bow;
    // Floating actors meet the hand once, after posing, in finish(). A
    // second approach blend here doubles the initial speed of wide wings.
    const floatTouch = !grounded && touch;
    if (p < .26) {
      if (floatTouch) group.position.copy(this.start);
      else group.position.lerpVectors(this.start, target, walkIn);
      group.rotation.y = this.yaw + shortest(facing - this.yaw) * walkIn;
    } else {
      if (!floatTouch) group.position.lerp(target, walkOut);
      group.rotation.y += shortest(facing - group.rotation.y) * walkOut;
    }
    group.rotation.y += this.flank * .18 * this.wag;
    if (!grounded) {
      group.rotation.x += this.bow * .36;
      group.rotation.z += .18 * this.raise + this.flank * .13 * this.wag;
    }
    if (dt > 0) this.pace = Math.hypot(group.position.x - this.previous.x, group.position.z - this.previous.z) / dt;
    this.previous.copy(group.position);
  }

  pose(actor: HdPet, dt: number, reduced: boolean, roam: CompanionRoam, speed: number, flying: boolean) {
    // A direct hit or greeting can bypass the usual gait update right
    // when a mount lands. Keep the flight clock independent of the clip.
    if (actor.grounded) {
      const meta = actor.handle.root.userData;
      meta.hdAirTime = flying ? Math.min(1,(meta.hdAirTime ?? 0) + dt) : undefined;
    }
    if (this.impact && this.remaining > 0 && actor.model.clips.includes(this.impact)) {
      this.remaining = Math.max(0, this.remaining - dt);
      // Direct takes bypass HdPet's gait cursor. Invalidate a frozen idle
      // so the next ordinary pose gets its full recovery blend.
      actor.resumeAfterGesture();
      actor.handle.update(dt, this.impact, undefined, speed);
      return;
    }
    // Keep the take on the player's clock (.16–.84). For a short high five,
    // blend into frame zero early enough for the 125 ms crossfade to finish
    // before the supporting pads plant at .26, even at high frame rates.
    // A large forepaw can still be locked to a world-space stride anchor
    // when the shoulder turns. Begin and end the turn on the take's bookend
    // poses so the gait never releases that anchor halfway through the reach.
    const longStep = this.longStep && this.gesture==='highFive';
    const start = this.gesture === 'highFive' && actor.grounded
      ? Math.min(.16, .26 - .125 / PARTNER_ACTION_SECONDS.highFive) : .16;
    if (this.gesture && this.clip && (longStep || (this.phase >= start && this.phase <= .84)) && !flying) {
      actor.resumeAfterGesture();
      actor.handle.update(dt, this.clip, undefined, speed, MathUtils.clamp((this.phase - .16) / .68,0,1));
    } else {
      actor.update(dt, reduced, roam, Math.max(speed, this.pace), flying);
    }
  }
}
