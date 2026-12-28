import { MathUtils } from 'three';
import { WATER_LEVEL } from './waterSurface';

export const BRIDGE_X = 166;
export const BRIDGE_Z = 78;
export const HALF_SPAN = 9;
export const BOARDS = 40;
export const BOARD_PITCH = 2 * HALF_SPAN / BOARDS;
export const RAIL_OFFSET = 1.76;
export const ABUTMENT = 3.5;
export const LANDING_Y = WATER_LEVEL + 1.91;
export const LAMP_X = BRIDGE_X - HALF_SPAN - 0.64;
export const LAMP_Z = BRIDGE_Z + 2.23;

// Plank top vertices sit on this arch. The actual surface between two joints
// is a plane, so the collision query interpolates the same two endpoints.
export function bridgeJointY(joint: number): number {
  return LANDING_Y + 1.88 * Math.sin(Math.PI * joint / BOARDS);
}

export function bridgeFloor(x: number, z: number): number | undefined {
  const dx = x - BRIDGE_X;
  if (Math.abs(dx) > HALF_SPAN + ABUTMENT) return;
  if (Math.abs(dx) >= HALF_SPAN) return Math.abs(z - BRIDGE_Z) <= 2.50 ? LANDING_Y : undefined;
  if (Math.abs(z - BRIDGE_Z) > 1.95) return;
  const u = (dx + HALF_SPAN) / BOARD_PITCH;
  const i = Math.floor(u);
  return MathUtils.lerp(bridgeJointY(i), bridgeJointY(i + 1), u - i);
}

export function hitsBridgeRail(x: number, z: number, radius: number, eyeY?: number): boolean {
  const dx = Math.abs(x - BRIDGE_X);
  if (dx > HALF_SPAN + 1 + radius) return false;
  const dz = Math.abs(z - BRIDGE_Z);
  const post = radius + 0.15;
  if (dx < HALF_SPAN + post && Math.abs(dz - RAIL_OFFSET) < post) {
    if (eyeY === undefined || eyeY < bridgeFloor(x, BRIDGE_Z)! + 1.52) return true;
  }
  return (x - LAMP_X) ** 2 + (z - LAMP_Z) ** 2 < (radius + 0.23) ** 2
    && (eyeY === undefined || eyeY < LANDING_Y + 3.3);
}

// Floodplain under the span remains the stream bed. Grade the west spur down
// toward the existing south shore and the east causeway up into the forest.
export function bridgeBanks(x: number, z: number, bed: number): number {
  const { smoothstep, lerp } = MathUtils;
  const west = x < BRIDGE_X;
  const bend = smoothstep(z, 81, 96);
  const mid = west ? 152.1 + 3.7 * bend + 0.32 * Math.sin((z - 78) * 0.52) : 180.9;
  const shoulder = west ? 0.54 * Math.sin(z * 0.66) : 0.45 * Math.cos(z * 0.75);
  const distance = west
    ? Math.max(Math.abs(x - mid), 76 - z, z - 92)
    : Math.max(Math.abs(z - BRIDGE_Z), 180 - x, x - 184);
  const cover = 1 - smoothstep(distance, 3.1, 6.7 + shoulder);
  const apron = LANDING_Y - 0.045;
  const ground = west ? apron + 1.09 * bend : apron + 0.50 * smoothstep(x, 180, 185);
  const rough = smoothstep(distance, 2.7, 5.2) * (0.15 + 0.33 * Math.sin(x * 1.2 + z * 0.69));
  const rise = west ? 0 : (x - 182) * 0.66 * smoothstep(x, 182, 188);
  const bank = lerp(bed, ground + rough + rise, cover);
  if (!west || bank >= ground) return bank;
  // Keep a level approach west of the stone cap. The coarse terrain
  // triangles span beyond both shoulders of the path into the stream.
  const westCap = BRIDGE_X - HALF_SPAN - ABUTMENT;
  const approach = Math.max(Math.abs(x - (westCap - 2.5)) * 2, Math.abs(z - BRIDGE_Z));
  return lerp(ground, bank, smoothstep(approach, 5.5, 8));
}
