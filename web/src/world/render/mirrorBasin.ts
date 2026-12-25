import { WATER_LEVEL } from './waterSurface';

import { LAKE_AXIS, LAKE_RAIL, LAKE_Y, OBSERVATORY } from './strongholdSites';
export { OBSERVATORY };

// Keep the swimmer, the chase camera and the geometry batch on one shoreline.
function rock(x: number, z: number, lift: number, yaw: number, sx: number, sy: number, sz: number) {
  return { x, z, y:WATER_LEVEL + lift, yaw, sx, sy, sz, c:Math.cos(yaw), s:Math.sin(yaw) };
}
export const LAKE_ROCKS = Array.from({length:16}, (_,i)=>{
  const a = i * Math.PI / 8 + .2, r = 11.8 + (i%3)*1.4;
  return rock(OBSERVATORY.x + Math.cos(a)*r, OBSERVATORY.z + Math.sin(a)*r*.9,
    .12, i*1.1, 1.35+(i%2)*.45, .62+(i%3)*.16, 1.20);
});
for (const [x,z,s] of [
  [188,-54,.52],[191,-59,.44],[251,-61,1.05],[255,-63,1.20],[262,-59,.95],[248,-58,.88],
]) LAKE_ROCKS.push(rock(x,z,.08,x*.8,s*1.15,s*.42,s));

export function hitsLakeStructure(x: number,z: number,clearance: number,eye?: number) {
  if (x < 184 || x > 266 || z < -112 || z > -50) return false;
  const dx = x-OBSERVATORY.x, dz = z-OBSERVATORY.z;
  // The swimmer meets the toe of the sea wall. The crown and the bridge
  // are walkable, but neither has a drop-through edge into the solid plinth.
  const r2 = dx*dx+dz*dz;
  const onBridge = dx>7.8 && Math.abs(z-LAKE_AXIS)<LAKE_RAIL;
  if (!onBridge && r2>(8.82-clearance)**2 && r2<(11.5+clearance)**2 &&
      (eye===undefined || eye<LAKE_Y+clearance)) return true;
  if (onBridge) return false;
  for (const p of LAKE_ROCKS) {
    const u = x-p.x, v = z-p.z;
    if (Math.abs(u)>4+clearance || Math.abs(v)>4+clearance) continue;
    if (eye!==undefined && eye>p.y+1.86*p.sy+clearance) continue;
    const across = (p.c*u-p.s*v)/(1.74*p.sx+clearance);
    const along = (p.s*u+p.c*v)/(1.74*p.sz+clearance);
    if (across*across+along*along<1) return true;
  }
  return false;
}
