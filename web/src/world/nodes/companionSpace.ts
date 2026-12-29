import type { GroundTravelController } from '../render/GroundTravelController';

/** Posed extent in world metres, measured from the root, facing local +Z.
 * Include any hover or lift in the height above the walking surface. */
export interface CompanionBody {
  readonly radius: number;
  /** Width actually occupied with the wings folded against the body indoors. */
  readonly foldedRadius?: number;
  /** Actual vertical knee travel under a low lintel, zero for rigid rigs. */
  readonly crouch?: number;
  readonly front: number;
  readonly back: number;
  readonly height: number;
  readonly hover?: boolean;
}
type XZ = { x: number; z: number };
export type CompanionOwner = { position: XZ; rotation: { y: number } };
type Space = Partial<Pick<GroundTravelController, 'petPoseClear' | 'petPathClear' | 'sampleVisualGround' | 'fitCompanionDoor'>> | undefined;

// Portraits, the duel and isolated rig tests have no walking map. They must
// remain independent of the field's collision controller.
export function companionPoseClear(range: Space, owner: CompanionOwner | null, x: number, z: number,
                                   turn: number, body: CompanionBody): boolean {
  if (!owner || !range?.petPoseClear) return true;
  const yaw = owner.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
  return range.petPoseClear(owner.position.x + c*x + s*z, owner.position.z - s*x + c*z, yaw+turn, body);
}

export function companionSweepClear(range: Space, owner: CompanionOwner | null,
                                   ax: number, az: number, aturn: number,
                                   bx: number, bz: number, bturn: number, body: CompanionBody): boolean {
  if (!owner || !range?.petPathClear) return true;
  const yaw = owner.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
  const {x,z} = owner.position;
  return range.petPathClear(x + c*ax + s*az, z - s*ax + c*az,
    x + c*bx + s*bz, z - s*bx + c*bz, !!body.hover, body, yaw+aturn, yaw+bturn);
}

// A post can force the centre onto the last plank while an outside paw is
// over open water. Check the same fore and hind offsets and extension budget
// as the standing rig. A leading animal can turn along a slope below.
function supportedFlank(range:Space,owner:CompanionOwner,u:number,v:number,body:CompanionBody) {
  if (!range?.sampleVisualGround || Math.abs(u)<body.radius) return true;
  const c=Math.cos(owner.rotation.y),s=Math.sin(owner.rotation.y);
  const x=owner.position.x+c*u+s*v,z=owner.position.z-s*u+c*v;
  const scale=body.radius/1.15;
  const h=(a:number,b:number)=>range.sampleVisualGround!(x+scale*(c*a+s*b),z+scale*(c*b-s*a));
  const a=h(-.29,-.54),b=h(-.29,.68),d=h(.29,-.54),e=h(.29,.68);
  return Math.max(a,b,d,e)-Math.min(a,b,d,e)<=.58*scale;
}

/** Keep the authored slot when it fits. Only change the follower's offset,
 * leaving the traveller, rider and any active hand target in place. */
export function fitCompanionSlot(range: Space, owner: CompanionOwner | null,
                                 position: XZ, turn: number, body: CompanionBody): boolean {
  if (!owner || !range?.petPoseClear) return true;
  const {x,z} = position;
  // The old porch offset is a single-file formation for small companions.
  // A full-length animal's head can extend through the walker at this offset.
  const c=Math.cos(turn), s=Math.sin(turn);
  const depth=-(x*s+z*c), across=Math.abs(x*c-z*s);
  const room=across>body.radius+.34 || depth>body.front+.55 || depth< -body.back-.65;
  if (body.foldedRadius && range.fitCompanionDoor?.(owner,position,turn,body,true)) return true;
  if (room && companionPoseClear(range,owner,x,z,turn,body)) return true;
  if (range.fitCompanionDoor?.(owner,position,turn,body)) return true;
  const side = Math.sign(x) || 1;
  const width = Math.max(Math.abs(x),body.radius + .44);
  const behind = Math.max(.92,body.front + .74);
  const ahead = Math.max(1.08,body.back + .84);
  if (body.foldedRadius && Math.abs(turn)<.1) {
    // A long brush directly behind the walker reaches the camera before
    // the head reaches the backpack. Move along the open shoulder first,
    // and use a leading file on slopes too narrow to walk side by side.
    const outer = side * width;
    const inner = side * (body.radius+.47);
    const step = Math.max(.65,body.front*.5);
    const take = (u:number,v:number) => {
      if (!companionPoseClear(range,owner,u,v,turn,body) || !supportedFlank(range,owner,u,v,body)) return false;
      position.x=u;
      position.z=v;
      return true;
    };
    if (take(outer,z+step) || take(outer,z-step) || take(outer,z+2*step) ||
        take(inner,z) || take(inner,z-step*.5) || take(outer,ahead) ||
        take(-outer,z) || take(-outer,z-step) || take(-inner,z-step) ||
        take(-side*.23*body.radius,ahead) || take(side*.23*body.radius,ahead) ||
        take(0,ahead)) return true;
  }
  for (let i=0; i<7; ++i) {
    const u = i===0 || i===5 ? 0 : side * width * (i===1 || i===3 || i===6 ? -1 : 1);
    const v = i===1 ? z : i<4 ? -behind : ahead;
    if (!companionPoseClear(range,owner,u,v,turn,body)) continue;
    position.x=u;
    position.z=v;
    return true;
  }
  return false;
}

/** An obstacle can change the preferred offset by a whole shoulder in one
 * frame. Walk towards the new slot without interpolating through the post.
 * The local pose is never reused for an attachment, teleport or doorway. */
export class FollowerStep {
  private lastX=NaN;
  private lastZ=0;
  private u=0;
  private v=0;

  reset() { this.lastX=NaN; }

  apply(range:Space,owner:CompanionOwner,slot:XZ,body:CompanionBody,dt:number,speed:number) {
    const {x,z}=owner.position;
    const du=slot.x-this.u,dv=slot.z-this.v;
    const distance=Math.hypot(du,dv),step=5.6*dt;
    const shifting=step>0 && distance>1e-5 && Math.hypot(x-this.lastX,z-this.lastZ)<.9;
    if (shifting && distance>step) {
      const take=(u:number,v:number)=>{
        if (Math.abs(u)<body.radius+.34 && v<body.back+.65 && v> -body.front-.55) return false;
        if (!companionPoseClear(range,owner,u,v,0,body) || !supportedFlank(range,owner,u,v,body)) return false;
        slot.x=u;
        slot.z=v;
        return true;
      };
      // Slide along the post when a direct step runs into it. Keep the
      // original valid solution if every neighbouring step is blocked.
      if (!take(this.u+du*step/distance,this.v+dv*step/distance) &&
          !take(this.u-Math.sign(this.u)*step,this.v) &&
          !take(this.u,this.v+Math.sign(dv)*step)) take(this.u,this.v);
    }
    if (shifting) {
      const c=Math.cos(owner.rotation.y),s=Math.sin(owner.rotation.y);
      const dx=slot.x-this.u,dz=slot.z-this.v;
      speed=Math.min(12,Math.hypot(x-this.lastX+c*dx+s*dz,z-this.lastZ-s*dx+c*dz)/dt);
    }
    this.lastX=x;
    this.lastZ=z;
    this.u=slot.x;
    this.v=slot.z;
    return speed;
  }

  // On a cross-slope, point the long axis along the contour. This leaves
  // the fore and hind paws on each side within the same leg extension.
  contour(range:Space,owner:CompanionOwner,slot:XZ,body:CompanionBody) {
    if (!range?.sampleVisualGround || Math.abs(slot.x)>=body.radius || slot.z<body.back+.65) return 0;
    const c=Math.cos(owner.rotation.y),s=Math.sin(owner.rotation.y);
    const x=owner.position.x+c*slot.x+s*slot.z;
    const z=owner.position.z-s*slot.x+c*slot.z;
    const h=(u:number,v:number)=>range.sampleVisualGround!(x+c*u+s*v,z-s*u+c*v);
    const across=(h(.29,0)-h(-.29,0))/.58;
    if (Math.abs(across)<=.45) return 0;
    const along=(h(0,.61)-h(0,-.61))/1.22;
    const angle=Math.min(.26,Math.max(-.26,Math.atan(-along/across)));
    return companionPoseClear(range,owner,slot.x,slot.z,angle,body) ? angle : 0;
  }
}
