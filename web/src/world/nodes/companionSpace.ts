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

/** Prefer the authored slot. In a narrow lane tuck in behind the walker,
 * then try the open flank and, if the rear is blocked, the space ahead.
 * Only the companion's offset may change. Never move a rider or hand target. */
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
