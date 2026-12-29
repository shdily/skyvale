import { MathUtils, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3, type Group } from 'three';
import type { HdHandle } from './hdActors';

export type ShoreAction = 'spray' | 'plunge';
export const SHORE_TIMING = {
  sprayStart: 1.72, sprayEnd: 3.72, sprayDuration: 5, landing: 2.58, plungeDuration: 5.52,
} as const;

export interface ShoreSurface {
  sampleVisualGround(x: number, z: number): number;
  waterHeight(x: number, z: number): number | undefined;
}

interface RigidJoints {
  trunk: Object3D;
  head: Object3D;
  muzzle: Mesh;
  tail: Object3D;
  contact: Object3D;
  wings: readonly Object3D[];
  paws: readonly Object3D[];
}

export interface ShoreActor {
  readonly shoreRig?: RigidJoints;
  readonly group: Group;
  readonly hd?: HdHandle;
  /** Animated silhouette centre in world metres above the actor root. */
  readonly centerY?: number;
  /** A field visitor has its own rig and supports its actual moving skin. */
  applyShore?(frame: ShoreFrame, surface: ShoreSurface, reduced: boolean): void;
  restoreShore?(): void;
  readonly body: { height: number; radius: number; foldedRadius?: number; front: number; back: number; hover: boolean };
}

export interface ShoreFrame {
  action: ShoreAction;
  phase: number;
  time: number;
  stage: 'watch' | 'turn' | 'charge' | 'spray' | 'recover' | 'run' | 'leap' | 'splash' | 'return' | 'join';
  /** The actor root, animated nozzle and fixed water hit are all in world space. */
  position: Vector3;
  mouth: Vector3;
  target: Vector3;
  direction: Vector3;
  waterY: number;
  jet: number;
  splash: number;
  done: boolean;
}

const { clamp, lerp, smoothstep } = MathUtils;
const smooth = (t: number, a: number, b: number) => smoothstep(t, a, b);
const arc = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
const yaw = (v: Vector3) => Math.atan2(v.x, v.z);
const up = new Vector3(0, 1, 0);
const turn = (a: number, b: number, k: number) => a + arc(b-a)*k;
const pulse = (t: number, a: number, b: number, c: number) =>
  smooth(t, a, b) * (1 - smooth(t, b, c));

interface Route {
  start: Vector3;
  edge: Vector3;
  target: Vector3;
  depth: number;
  face: number;
}

function depthAt(surface: ShoreSurface, x: number, z: number) {
  const level = surface.waterHeight(x,z);
  return level !== undefined && Number.isFinite(level) ? level - surface.sampleVisualGround(x,z) : -Infinity;
}

/** Search from the follower's actual side of the traveller, first straight ahead.
 * Test a patch of water, not a single submerged terrain sample at the lip. */
function findRoute(action: ShoreAction, actor: ShoreActor, surface: ShoreSurface): Route | undefined {
  const {group, body, hd} = actor, owner = group.parent;
  if (!owner || !group.visible || (hd && !hd.ready) || !(body.height > 0)) return;
  const origin = owner.getWorldPosition(new Vector3());
  const front = owner.getWorldDirection(new Vector3()).setY(0).normalize();
  if (front.lengthSq() < .9) return;
  const home = group.getWorldPosition(new Vector3());
  const side = new Vector3(front.z,0,-front.x);
  const offset = home.clone().sub(origin).dot(side);
  const radius = Math.max(.12,body.radius);
  const dive = action === 'plunge';
  const minDepth = dive ? clamp(.25*body.height,.14,.58) : .10;
  const reach = dive ? 7.4 : 8.5;
  const minRange = dive ? clamp(1.85+.48*body.height,2,3.4) : Math.max(3.7,body.front+2.3);
  // Long field tails can still be above the dry ledge when the root is a
  // metre offshore. Check their own landing lane before choosing an arc.
  const trail=dive ? (actor.applyShore ? body.height*1.35 : Math.min(.96,.94*body.back)) : 0;
  const forward = new Vector3(), start = home.clone(), test = new Vector3();
  const handed = offset >= 0 ? 1 : -1;
  const spacing=Math.max(.86,radius+.42);
  // A narrow pier may have deep water under both default follower slots.
  // Test both edges of the folded body before moving it forward beside the player.
  const width=(body.hover ? Math.min(.39,.62*radius) : body.foldedRadius ?? radius)+.07;
  const safeBank=(p: Vector3)=>{
    const y=surface.sampleVisualGround(p.x,p.z);
    if (!Number.isFinite(y) || Math.abs(y-origin.y)>1.15) return false;
    for (const k of [-width,0,width]) {
      const x=p.x+k*side.x, z=p.z+k*side.z;
      if (depthAt(surface,x,z)>.015 || !(Math.abs(surface.sampleVisualGround(x,z)-y)<.65)) return false;
    }
    return true;
  };
  if (Math.abs(offset)<spacing) start.addScaledVector(side,handed*spacing-offset);
  if (!safeBank(start)) {
    let found=false;
    for (const ahead of [0,.42,.76,1.10,1.45]) {
      for (const lane of [spacing,.70,.48,.24]) {
        if (Math.hypot(lane,ahead)<width+.32 || (lane<width && ahead<body.back+.35)) continue;
        start.copy(origin).addScaledVector(side,handed*lane).addScaledVector(front,ahead);
        if (safeBank(start)) { found=true; break; }
      }
      if (found) break;
    }
    if (!found) return;
  }
  // On a raised, flat landing a short animal's mouth can be several
  // metres behind the lip. Walk it up the open lane before it fires: a
  // descending stream cannot pass through the deck or the mooring posts.
  // Only accept an unbroken strip of dry footing ending in deep water.
  if (!dive && !body.hover && radius < .57) {
    const lane = Math.max(width+.24,.71);
    const room = Math.max(.5,.73*body.front);
    const lip = origin.clone().addScaledVector(side,handed*lane);
    let last = origin.y;
    for (let i=0;i<=23;i++) {
      const d = i*.10;
      test.copy(lip).addScaledVector(front,d);
      const floor=surface.sampleVisualGround(test.x,test.z);
      if(depthAt(surface,test.x,test.z)>.35) {
        const stop=d-.05-room, level=surface.waterHeight(test.x,test.z);
        if (level===undefined || last-level<.50 || stop < .10) break;
        test.copy(lip).addScaledVector(front,stop);
        if (safeBank(test) && Math.hypot(test.x-start.x,test.z-start.z)<2.35) start.copy(test);
        break;
      }
      if (!safeBank(test) || Math.abs(floor-last)>.065) break;
      last=floor;
    }
  }
  const berth=start.clone();
  for (const angle of [0,.26,-.26,.53,-.53,.76,-.76,.97,-.97]) {
    forward.copy(front).applyAxisAngle(up,handed*angle);
    start.copy(berth);
    if (dive) {
      for (let step=0; step<5; ++step) {
        test.copy(start).addScaledVector(forward,.67);
        if (depthAt(surface,test.x,test.z) < -.01) break;
        start.addScaledVector(forward,-.24);
      }
    }
    start.y = surface.sampleVisualGround(start.x,start.z);
    if (!safeBank(start)) continue;
    let shore = Infinity, lastGround = start.y;
    for (let step=1; step*.20<=reach; ++step) {
      const d = step*.20;
      test.copy(start).addScaledVector(forward,d);
      const {x,z} = test, ground = surface.sampleVisualGround(x,z);
      if (!Number.isFinite(ground)) break;
      const level = surface.waterHeight(x,z);
      const depth = level !== undefined && Number.isFinite(level) ? level-ground : -Infinity;
      if (depth>.01 && !Number.isFinite(shore)) shore=d;
      if (dive && d<shore && (Math.abs(ground-lastGround)>.23 ||
          Math.hypot(x-origin.x,z-origin.z)<Math.min(spacing,.8*radius+.32))) break;
      lastGround = ground;
      if (d < minRange || depth < minDepth || level === undefined || !Number.isFinite(level)) continue;
      if (!dive && Math.abs(start.y-level)>Math.min(4.8,.72*d+1.1)) continue;
      const margin = dive ? clamp(.35*radius,.14,.44) : .14;
      if (depthAt(surface,x+margin*forward.z,z-margin*forward.x)<.05 ||
          depthAt(surface,x-margin*forward.z,z+margin*forward.x)<.05 ||
          depthAt(surface,x-margin*forward.x,z-margin*forward.z)<.04 ||
          (trail>margin && depthAt(surface,x-trail*forward.x,z-trail*forward.z)<.04)) continue;
      const run = clamp(shore-.38,.25,Math.min(d-1.45,Math.max(3.95,body.height*1.9)));
      if (dive && d-run>Math.max(3.55,trail+1.45)) break;
      const edge = start.clone().addScaledVector(forward,run);
      edge.y = surface.sampleVisualGround(edge.x,edge.z);
      if (!Number.isFinite(edge.y) || (dive && (depthAt(surface,edge.x,edge.z)>.015 ||
          Math.abs(edge.y-level)>1.20))) continue;
      return {start,edge,target:test.clone().setY(level), depth, face:yaw(forward)};
    }
  }
}

const a = new Vector3(), b = new Vector3(), c = new Vector3(), goal = new Vector3();
const axis = new Vector3(), bend = new Vector3(), joint = new Vector3();
const oldRotation = new Quaternion(), rotation = new Quaternion(), inverse = new Quaternion();

function pointBone(bone: Object3D, child: Object3D, point: Vector3) {
  bone.getWorldPosition(a);
  axis.copy(point).sub(a).normalize();
  child.getWorldPosition(b).sub(a).normalize();
  rotation.setFromUnitVectors(b,axis).multiply(bone.getWorldQuaternion(inverse));
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(inverse).invert()).multiply(rotation);
  bone.updateMatrixWorld(true);
}

/** Adapt the current animated leg, retaining its knee direction and sole tilt.
 * The public one-piece leg pivots at its shoulder instead. */
class ShoreLeg {
  private readonly anchor = new Vector3();
  private readonly from = new Vector3();
  private readonly neutral = new Vector3();
  private readonly contact = new Vector3();
  private elapsed = 0;
  private duration = 0;
  private planted = false;
  readonly upper: Object3D;

  constructor(readonly sole: Object3D, readonly index: number, private readonly rigid: boolean) {
    this.upper = this.rigid ? sole.parent! : sole.parent!.parent!.parent!;
  }

  capture() {
    this.sole.getWorldPosition(this.neutral);
  }

  plan(dt: number, surface: ShoreSurface, height: number, floating: boolean, lift: number,
    motion: number, returning: number) {
    const {sole,upper,anchor,neutral} = this;
    const step = Math.hypot(neutral.x-anchor.x,neutral.z-anchor.z);
    if (floating || !this.planted) {
      anchor.copy(neutral);
      this.duration=0;
      this.planted=!floating;
    } else if (motion>.01 && this.duration===0 && step>height*(this.index%2 ? .072 : .053)) {
      this.duration=clamp(.12*height/Math.max(.25,motion),.038,.16);
      this.from.copy(anchor);
      this.elapsed=0;
    }
    if (this.duration) {
      this.elapsed+=dt;
      const u=clamp(this.elapsed/this.duration,0,1);
      anchor.lerpVectors(this.from,neutral,smooth(u,0,1));
      lift+=height*.045*Math.sin(Math.PI*u);
      if (u>=1) this.duration=0;
    }
    const contact=this.contact.lerpVectors(anchor,neutral,returning);
    const terrain=surface.sampleVisualGround(contact.x,contact.z);
    if (!Number.isFinite(terrain)) { contact.copy(neutral); return 0; }
    // A rear paw can still be swimming while its partner is on the bank.
    const level=surface.waterHeight(contact.x,contact.z);
    const ground=level!==undefined && Number.isFinite(level) ? Math.max(terrain,level-.20*height) : terrain;
    if (this.rigid) {
      const reach = Math.max(.01,Math.abs(sole.position.y)*height/2.3);
      upper.rotateX(clamp(((neutral.z-anchor.z)*upper.matrixWorld.elements[10] +
        (neutral.x-anchor.x)*upper.matrixWorld.elements[8])/reach,-.45,.45)+lift/height*.75);
      sole.rotateX(-upper.rotation.x*.8);
      upper.updateMatrixWorld(true);
      const m=sole.matrixWorld.elements;
      const bottom=Math.hypot(m[1],m[5],m[9]);
      contact.y=(floating ? Math.max(ground+bottom,neutral.y) : ground+bottom)+lift;
      // Keep the rigid hoof and the leg welded at their authored joint.
      upper.getWorldPosition(a).add(contact).sub(sole.getWorldPosition(b));
      upper.position.copy(upper.parent!.worldToLocal(a));
      upper.updateMatrixWorld(true);
      return 0;
    }
    const foot=sole.parent!, knee=foot.parent!;
    upper.getWorldPosition(a);
    knee.getWorldPosition(b);
    foot.getWorldPosition(c);
    contact.y=(floating ? Math.max(ground,neutral.y) : ground)+lift+.00002;
    goal.copy(contact).add(c).sub(sole.getWorldPosition(axis));
    const reach=a.distanceTo(b)+b.distanceTo(c);
    const flat=(goal.x-a.x)**2+(goal.z-a.z)**2;
    return Math.max(0,a.y-goal.y-Math.sqrt(Math.max(0,reach*reach-flat)));
  }

  solve() {
    if (this.rigid) return;
    const foot=this.sole.parent!, knee=foot.parent!, upper=this.upper;
    upper.getWorldPosition(a);
    knee.getWorldPosition(b);
    foot.getWorldPosition(c);
    foot.getWorldQuaternion(oldRotation);
    goal.copy(this.contact).add(c).sub(this.sole.getWorldPosition(axis));
    const l1=a.distanceTo(b), l2=b.distanceTo(c);
    if (Math.min(l1,l2)<.0001) return;
    axis.subVectors(goal,a);
    const distance=clamp(axis.length(),Math.abs(l1-l2)+.00001,l1+l2-.00001);
    axis.normalize();
    bend.subVectors(b,a);
    bend.addScaledVector(axis,-bend.dot(axis));
    if (bend.lengthSq()<1e-8) {
      bend.set(0,0,1).transformDirection(upper.parent!.matrixWorld);
      bend.addScaledVector(axis,-bend.dot(axis));
    }
    const along=(l1*l1-l2*l2+distance*distance)/(2*distance);
    joint.copy(a).addScaledVector(axis,along)
      .addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,l1*l1-along*along)));
    pointBone(upper,knee,joint);
    pointBone(knee,foot,goal);
    foot.quaternion.copy(knee.getWorldQuaternion(inverse).invert()).multiply(oldRotation);
    // Preserve segment lengths. The shoulder solves the residual instead of
    // stretching the ankle between a dry ledge and the submerged lake bed.
    const length=foot.position.length();
    foot.position.copy(knee.worldToLocal(goal)).clampLength(.95*length,1.06*length);
    foot.updateMatrixWorld(true);
  }
}

// Find a centred, forward-facing point on the actual head surface. The
// detached eyes, whiskers, ornaments and the water trail never emit a jet.
function mouthVertex(mesh: Mesh) {
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  const skin=mesh instanceof SkinnedMesh ? mesh : undefined;
  const head=skin?.skeleton.bones.findIndex(n=>n.name==='head' || n.userData.fieldRole==='head') ?? -1;
  const eye=skin?.skeleton.bones.findIndex(n=>n.userData.fieldRole==='eye') ?? -1;
  // Field eyes are separate articulated shells. Pick a solid head vertex
  // below the eye line in bind space, excluding eyes, antennae and feathers.
  let lips=0;
  if (skin && eye>=0) {
    const pivot=skin.skeleton.boneInverses[eye].clone().invert().premultiply(skin.bindMatrix.clone().invert());
    lips=pivot.elements[13]-.6*Math.abs(pivot.elements[12]);
    const mouth=skin.skeleton.bones[head]?.userData.fieldMouth;
    if (mouth instanceof Vector3) {
      const bind=skin.skeleton.boneInverses[head].clone().invert().premultiply(skin.bindMatrix.clone().invert());
      lips=mouth.clone().applyMatrix4(bind).y;
    }
  }
  let best=-Infinity, chosen=0;
  for (let i=0;i<position.count;++i) {
    if (head>=0 && skinIndex && skinWeight &&
      !(skinIndex.getX(i)===head || (skinIndex.getY(i)===head && skinWeight.getY(i)>.25))) continue;
    const score=position.getZ(i)-.78*Math.abs(position.getX(i))-(eye<0 ? 0 : .68*Math.abs(position.getY(i)-lips));
    if (score>best) {best=score;chosen=i;}
  }
  return chosen;
}

interface Gesture {
  glance: number;
  nod: number;
  press: number;
  wing: number;
  tail: number;
  paw: number;
  float: boolean;
  tuck: number;
  join: number;
}

class ShoreRig {
  private readonly head?: Object3D;
  private readonly trunk?: Object3D;
  private readonly tail?: Object3D;
  private readonly wings: Array<{pivot:Object3D; side:number}> = [];
  private readonly legs: ShoreLeg[] = [];
  private readonly sockets: Object3D[] = [];
  private readonly rootInverse = new Matrix4();
  private readonly muzzle?: Mesh;
  private readonly outlet?: Object3D;
  private readonly vertex: number;
  readonly active: () => boolean;

  constructor(readonly root: Object3D, track: (node: Object3D) => void, private readonly joints?: RigidJoints) {
    const get=(name:string)=>root.getObjectByName(name);
    const skin=root.getObjectByProperty('isSkinnedMesh',true);
    this.muzzle=skin instanceof SkinnedMesh ? skin : joints?.muzzle ?? get('familiar-mask') as Mesh | undefined;
    this.outlet=get('socket_mouth');
    this.active=()=>root.visible && (!skin || skin.castShadow);
    this.vertex=this.muzzle ? mouthVertex(this.muzzle) : 0;
    this.head=joints?.head ?? get('head') ?? get('familiar-head');
    this.trunk=joints?.trunk ?? get('body') ?? get('hips');
    this.tail=joints?.tail ?? get('tail');
    for (const node of [this.head,this.trunk,this.tail]) if (node) track(node);
    root.traverse(node=>{
      if (node.name.startsWith('socket_')) this.sockets.push(node);
      if (joints?.wings.includes(node) || /^(wing|fin|arm)_[lr]$|^familiar-(left|right)-wing$/.test(node.name)) {
        this.wings.push({pivot:node,side:node.position.x<0 ? -1 : node.position.x>0 ? 1 :
          node.name.endsWith('_l') ? 1 : -1});
        track(node);
      }
      const rigid = !!joints?.paws.includes(node);
      if ((rigid || /^(socket_paw_[fb][lr]|socket_sole_[lr])$/.test(node.name)) && node.parent) {
        if (!rigid && !node.parent.parent?.parent) return;
        const leg=new ShoreLeg(node,this.legs.length,rigid);
        this.legs.push(leg);
        track(leg.upper);
        track(node.parent);
        if (rigid) track(node);
        else track(node.parent.parent!);
      }
    });
  }

  pose(state: Gesture, surface: ShoreSurface, dt: number, height: number, speed: number) {
    if (!this.root.visible) return;
    for (const leg of this.legs) leg.capture();
    const {head,trunk,tail}=this;
    if (trunk) {
      trunk.position.y-=state.press*height/Math.max(.001,trunk.getWorldScale(a).y);
      trunk.rotateX(state.press*1.25);
    }
    if (head) {
      head.rotateY(state.glance);
      head.rotateX(state.nod);
    }
    if (tail) {
      tail.rotateY(state.tail);
      tail.rotateX(-state.press*1.7+.16*state.tuck);
    }
    for (const {pivot,side} of this.wings) {
      // The public mount folds its feathers backwards. Unfold around the
      // shoulder before applying the stroke rather than twisting the tips.
      if (this.joints?.wings.includes(pivot)) {
        rotation.setFromAxisAngle(a.set(0,0,1),side*(.27+state.wing));
        pivot.quaternion.slerp(rotation,clamp(Math.abs(state.wing)*1.5,0,.88));
      } else pivot.rotateZ(side*state.wing);
    }
    this.root.updateMatrixWorld(true);
    let drop=0;
    for (const leg of this.legs) {
      const lift = state.tuck*(leg.index%2 ? .074 : .049)+(leg.index===0 ? state.paw : 0);
      drop=Math.max(drop,leg.plan(dt,surface,height,state.float,lift*height,speed,state.join));
    }
    if (trunk && drop>0) {
      trunk.position.y-=Math.min(drop,.16*height)/Math.max(.001,trunk.getWorldScale(a).y);
      trunk.updateMatrixWorld(true);
    }
    for (const leg of this.legs) leg.solve();
  }

  syncSockets(hd: HdHandle) {
    this.rootInverse.copy(hd.root.matrixWorld).invert();
    for (const source of this.sockets) {
      const proxy=hd.socket(source.name);
      if (!proxy) continue;
      proxy.matrix.multiplyMatrices(this.rootInverse,source.matrixWorld);
      proxy.matrix.decompose(proxy.position,proxy.quaternion,proxy.scale);
      proxy.updateMatrixWorld(true);
    }
  }

  mouth(point: Vector3) {
    if (this.outlet) this.outlet.getWorldPosition(point);
    else if (this.muzzle) {
      this.muzzle.getVertexPosition(this.vertex,point);
      point.applyMatrix4(this.muzzle.matrixWorld);
    } else (this.head ?? this.root).getWorldPosition(point);
  }
}

type Saved = {
  node:Object3D; position:Vector3; rotation:Quaternion; visible:boolean;
  attachment?: {matrix:Matrix4; scale:Vector3};
};
interface Session {
  actor: ShoreActor;
  owner: Object3D;
  surface: ShoreSurface;
  route: Route;
  frame: ShoreFrame;
  initial: Vector3;
  startYaw: number;
  watchYaw: number;
  glance: number;
  rigs: ShoreRig[];
  saved: Saved[];
  contact?: Object3D;
  hd?: HdHandle;
  previous: Vector3;
  lastYaw: number;
  applied: boolean;
}

function stageAt(action: ShoreAction, time: number): ShoreFrame['stage'] {
  if (time<.42) return 'watch';
  if (action==='spray') return time<1.08?'turn':time<SHORE_TIMING.sprayStart?'charge':
    time<SHORE_TIMING.sprayEnd?'spray':time<4.32?'recover':'join';
  return time<1.02?'turn':time<1.84?'run':time<SHORE_TIMING.landing?'leap':
    time<3.42?'splash':time<4.90?'return':'join';
}

/** A reversible layer over the live companion. Call restore before its regular
 * formation update, then update afterwards. The frame and vectors are reused. */
export class ShorePartner {
  private session?: Session;
  private readonly home = new Vector3();
  private readonly world = new Vector3();
  private readonly orient = new Quaternion();
  private readonly pose: Gesture = {
    glance:0,nod:0,press:0,wing:0,tail:0,paw:0,float:false,tuck:0,join:0,
  };

  get active() { return !!this.session; }

  canBegin(action: ShoreAction, actor: ShoreActor, surface: ShoreSurface) {
    return !this.active && !!findRoute(action,actor,surface);
  }

  begin(action: ShoreAction, actor: ShoreActor, surface: ShoreSurface) {
    if (this.active) return false;
    const {group,hd}=actor, owner=group.parent;
    if (!owner) return false;
    const route=findRoute(action,actor,surface);
    if (!route) return false;
    const saved: Saved[]=[];
    const track=(node:Object3D)=>{
      if (!saved.some(entry=>entry.node===node))
        saved.push({node,position:new Vector3(),rotation:new Quaternion(),visible:node.visible});
    };
    track(group);
    const joints = actor.shoreRig;
    const contact=hd ? group.getObjectByName('hd-contact') : joints?.contact;
    if (contact) track(contact);
    for (const node of hd?.root.children ?? []) {
      if (node.name.startsWith('hd-attachment-')) saved.push({node,position:new Vector3(),rotation:new Quaternion(),
        visible:node.visible,attachment:{matrix:node.matrix.clone(),scale:node.scale.clone()}});
    }
    const roots=hd ? hd.root.children.filter(n=>n.getObjectByProperty('isSkinnedMesh',true)) : [group];
    const rigs=roots.map(root=>new ShoreRig(root,track,joints));
    if (!rigs.length) return false;
    const initial=group.getWorldPosition(new Vector3());
    const startYaw=yaw(group.getWorldDirection(a));
    const look=yaw(owner.getWorldPosition(a).sub(initial));
    const watchYaw=startYaw+clamp(arc(look-startYaw),-.86,.86);
    const frame: ShoreFrame={
      action,phase:0,time:0,stage:'watch',position:initial.clone(),mouth:new Vector3(),
      target:route.target.clone(),direction:new Vector3(),waterY:route.target.y,jet:0,splash:0,done:false,
    };
    this.session={actor,hd,owner,route,frame,initial,startYaw,watchYaw,glance:clamp(arc(look-watchYaw),-.76,.76),
      rigs,saved,contact,surface,previous:initial.clone(),lastYaw:startYaw,applied:false};
    return true;
  }

  restore() {
    const session=this.session;
    if (!session?.applied) return;
    for (const {node,position,rotation,visible,attachment} of session.saved) {
      if (attachment) {
        node.matrix.copy(attachment.matrix);
        node.scale.copy(attachment.scale);
      }
      node.position.copy(position);
      node.quaternion.copy(rotation);
      if (node===session.contact) node.visible=visible;
    }
    session.actor.restoreShore?.();
    session.actor.group.updateMatrixWorld(true);
    session.applied=false;
  }

  cancel() {
    this.restore();
    this.session=undefined;
  }

  update(dt: number, reducedMotion: boolean): ShoreFrame | undefined {
    const s=this.session;
    if (!s) return;
    this.restore();
    const {actor,owner,frame,route,surface}=s;
    const {group,body}=actor;
    const level=surface.waterHeight(route.target.x,route.target.z);
    if (group.parent!==owner || !group.visible || s.hd!==actor.hd ||
        level===undefined || !Number.isFinite(level) || depthAt(surface,route.target.x,route.target.z)<.04) {
      this.cancel();
      return;
    }
    const spray=frame.action==='spray';
    const duration=spray ? SHORE_TIMING.sprayDuration : SHORE_TIMING.plungeDuration;
    dt=Number.isFinite(dt)?Math.max(0,dt):0;
    const t=frame.time=frame.time+dt>=duration-1e-9 ? duration : frame.time+dt;
    frame.phase=t/duration;
    frame.stage=stageAt(frame.action,t);
    frame.waterY=frame.target.y=level;
    frame.done=t>=duration;
    frame.jet=spray ? smooth(t,SHORE_TIMING.sprayStart,1.85)*(1-smooth(t,3.54,SHORE_TIMING.sprayEnd)) : 0;
    frame.splash=!spray && t>=SHORE_TIMING.landing ? 1-smooth(t,2.58,3.32) : 0;
    const activeRig=s.rigs.find(r=>r.active()) ?? s.rigs.find(r=>r.root.visible) ?? s.rigs[0];
    if (frame.done) {
      group.updateWorldMatrix(true,true);
      group.getWorldPosition(frame.position);
      activeRig.mouth(frame.mouth);
      frame.direction.subVectors(frame.target,frame.mouth).normalize();
      this.session=undefined;
      return frame;
    }
    for (const saved of s.saved) {
      saved.position.copy(saved.node.position);
      saved.rotation.copy(saved.node.quaternion);
      saved.visible=saved.node.visible;
      if (saved.attachment) {
        saved.attachment.matrix.copy(saved.node.matrix);
        saved.attachment.scale.copy(saved.node.scale);
      }
    }
    s.applied=true;
    const home=group.getWorldPosition(this.home);
    const homeYaw=yaw(group.getWorldDirection(a));
    const height=body.height, subtle=reducedMotion ? .28 : 1;
    const watch=smooth(t,0,.42);
    const face=smooth(t,.42,spray?1.08:1.02);
    const join=smooth(t,spray?4.32:4.90,duration);
    const squareUp=spray ? join : smooth(t,4.38,duration);
    const pose=this.pose, point=this.world;
    pose.glance=s.glance*watch*(1-face);
    pose.press=pose.wing=pose.paw=pose.tail=pose.tuck=0;
    pose.nod=-.095*watch*(1-face);
    pose.float=false;
    pose.join=join;
    let bearing=turn(turn(s.startYaw,s.watchYaw,watch),route.face,face);
    const center=body.hover && !s.hd && !actor.applyShore ? height*.48 : 0;
    const above=body.hover ? clamp(home.y-surface.sampleVisualGround(home.x,home.z),center+.10,center+1.55) : 0;
    const drift=body.hover ? Math.max(.06,height*.12) : 0;
    point.copy(route.start);
    point.y+=lerp(above,center+drift,spray?0:face);

    if (spray) {
      const charge=pulse(t,1.08,1.55,1.82), release=pulse(t,1.56,1.80,2.16);
      const kick=pulse(t,3.53,3.85,4.29);
      const rhythm=Math.sin((t-1.72)*8.5)*subtle;
      const aim=smooth(t,.96,1.68)*(1-smooth(t,3.66,4.20));
      const lift=body.hover ? above+height*(s.hd ? .48 : 0) : height*.62;
      pose.nod+=clamp(Math.atan2(point.y-above+lift-level,Math.hypot(point.x-route.target.x,point.z-route.target.z)),.035,.58)*aim
        +.31*charge-.14*release-.18*kick+.023*rhythm*frame.jet;
      pose.press=.048*charge+.029*frame.jet+.034*kick;
      pose.paw=.054*pulse(t,1.12,1.39,1.57);
      pose.wing=.58*charge+.24*release+(.32+.11*rhythm)*frame.jet+.29*kick;
      pose.tail=-.26*charge+.14*kick+.08*rhythm*frame.jet;
      if (body.hover) point.y-=height*pose.press;
    } else {
      // Keep forward momentum through takeoff. The shore distance controls
      // the last running stride and the horizontal velocity of the jump.
      const u=clamp((t-1.02)/.82,0,1);
      const travel=Math.hypot(route.target.x-route.edge.x,route.target.z-route.edge.z);
      const runLength=Math.hypot(route.edge.x-route.start.x,route.edge.z-route.start.z);
      const exit=clamp(travel*.82/(.74*runLength),0,2.5);
      const run=u*u*(3-2*u+exit*(u-1)), jump=clamp((t-1.84)/.74,0,1);
      const airborne=4*jump*(1-jump);
      const sink=smooth(t,2.58,2.79);
      const turnHome=smooth(t,2.79,3.42);
      const returning=smooth(t,3.42,4.90);
      const paddle=Math.sin((t-2.58)*12)*subtle;
      const gait=Math.sin(t*13.5)*subtle;
      const push=pulse(t,1.55,1.77,1.98);
      const moving=smooth(t,1.02,1.23)*(1-smooth(t,1.66,1.84)) + pulse(t,3.42,4.19,4.90);
      if (t>=1.02 && t<1.84) {
        point.lerpVectors(route.start,route.edge,run);
        point.y=surface.sampleVisualGround(point.x,point.z)+center+drift;
      } else if (t>=1.84 && t<2.58) {
        point.lerpVectors(route.edge,frame.target,jump);
        point.y+=center+(1-jump)*drift+airborne*clamp(.55+height*.13,.57,.92);
      } else if (t>=2.58) {
        point.lerpVectors(frame.target,route.start,returning);
        const floor=surface.sampleVisualGround(point.x,point.z);
        const water=surface.waterHeight(point.x,point.z);
        const depth=water!==undefined&&Number.isFinite(water) ? Math.max(0,water-floor) : 0;
        const wet=smooth(depth,0,.25*height);
        const submerge=height*(.31*sink-.115*smooth(t,2.79,3.15)+.017*paddle*sink);
        point.y=floor+center+Math.max(0,depth-submerge)+drift*(1-wet);
        pose.float=depth>.14*height;
        bearing=turn(route.face,route.face+Math.PI,turnHome);
        pose.glance=.47*pulse(t,2.64,2.92,3.33);
        pose.nod-=.23*wet*sink;
      }
      pose.float ||= airborne>0;
      pose.tuck=airborne+.5*frame.splash;
      pose.press=.041*push+.025*frame.splash;
      pose.nod+=-.19*airborne+.28*pulse(t,2.24,2.56,2.76)+.062*gait*moving;
      pose.wing=.28*moving*(1+gait)+.66*airborne+(.35+.23*paddle)*frame.splash;
      pose.tail=.28*gait*moving+.34*airborne+.21*paddle*frame.splash;
    }
    if (![point.x,point.y,point.z].every(Number.isFinite)) {
      this.cancel();
      return;
    }
    point.lerpVectors(s.initial,point,smooth(t,0,.96)).lerp(home,join);
    // Use one continuous return arc even if the idle sway crosses ±pi.
    const inward=route.face+(spray ? 0 : Math.PI);
    const back=inward+arc(s.startYaw-inward)+arc(homeYaw-s.startYaw);
    if (squareUp>0) bearing=lerp(inward,back,squareUp);
    const speed=dt ? (point.distanceTo(s.previous)+Math.abs(arc(bearing-s.lastYaw))*height*.25)/dt : 0;
    s.previous.copy(point);
    s.lastYaw=bearing;
    frame.position.copy(point);
    group.position.copy(owner.worldToLocal(point));
    group.getWorldQuaternion(this.orient);
    rotation.setFromAxisAngle(up,bearing-homeYaw).multiply(this.orient);
    group.quaternion.copy(owner.getWorldQuaternion(inverse).invert()).multiply(rotation);
    if (!spray && t>1.84 && t<2.58)
      group.rotateX(-.30*Math.sin((t-1.84)/.74*2*Math.PI));
    group.updateMatrixWorld(true);
    if (s.contact && pose.float) s.contact.visible=false;
    for (const rig of s.rigs) rig.pose(pose,surface,dt,height,speed);
    group.updateMatrixWorld(true);
    actor.applyShore?.(frame,surface,reducedMotion);
    if (s.hd) activeRig.syncSockets(s.hd);
    activeRig.mouth(frame.mouth);
    frame.direction.subVectors(frame.target,frame.mouth).normalize();
    return frame;
  }
}
