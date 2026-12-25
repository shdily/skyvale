// Shared by the terrain, rendered masonry, walking and the grass distribution.
export const SUMMIT = { x: 12, z: -96, scale: 1.42, yaw: -0.08, drop: 1.74 };
// Local position on the twin chapel floor, shared by plinths, relays and travel.
export const SUN_DIAL = { x: 5.28, z: -1.83, radius: .86 };
export const ECHO_TREE_GROVES = [[-55, 7, 1.12], [194, -14, 1.05]] as const;
export const HERO_PAVING = [
  { x: SUMMIT.x, z: SUMMIT.z, radius: 13.55 * SUMMIT.scale },
  ...ECHO_TREE_GROVES.map(([x,z,s]) => ({ x,z,radius: 6.67*s })),
];
const cos = Math.cos(SUMMIT.yaw), sin = Math.sin(SUMMIT.yaw);

export function hitsHeroStructure(x: number, z: number, margin: number) {
  const dx = x-SUMMIT.x, dz = z-SUMMIT.z;
  if (Math.abs(dx) < 17 && Math.abs(dz) < 17) {
    const across = Math.abs(dx*cos-dz*sin) / SUMMIT.scale;
    const forward = (dx*sin+dz*cos)/SUMMIT.scale;
    const along = Math.abs(forward);
    if ((across-SUN_DIAL.x)**2+(forward-SUN_DIAL.z)**2 < (SUN_DIAL.radius+margin/SUMMIT.scale)**2) return true;
    const pad = margin/SUMMIT.scale;
    // An open hall with a central pier on each side of the through aisle.
    // The paired side rooms are reached through the two gaps in the arcade.
    if (across>1.83-pad && across<9.14+pad && along>4.76-pad && along<6.24+pad) return true;
    if (across>8.32-pad && across<9.14+pad && along<5.71+pad) return true;
    if (across>1.86-pad && across<3.11+pad && along<.65+pad) return true;
    if ((across-7.4)**2+(along-6.6)**2 < (2.93+pad)**2) return true;
  }
  for (const [cx,cz,s] of ECHO_TREE_GROVES) {
    if ((x-cx)**2+(z-cz)**2 < (s*1.84+margin)**2) return true;
  }
  return false;
}

// Flat-topped treads with short transitions at risers. The sixteen-sided
// foundation is inscribed in its circumcircle, not a circular collision disk.
function radius16(x: number,z: number) {
  const sector = Math.PI/8;
  const angle = Math.atan2(x,z);
  return Math.hypot(x,z)*Math.cos(angle-Math.round(angle/sector)*sector)/Math.cos(sector/2);
}
const edge = (d: number, r: number, w: number) => Math.min(1, Math.max(0, (r-d)/w+0.5));

export function heroFooting(x: number, z: number, ground: (x: number,z: number) => number) {
  const dx = x-SUMMIT.x, dz = z-SUMMIT.z;
  if (Math.abs(dx) < 22 && Math.abs(dz) < 22) {
    const u = (dx*cos-dz*sin)/SUMMIT.scale, v = (dx*sin+dz*cos)/SUMMIT.scale;
    const r = radius16(u,v);
    if (r < 14.6) {
      const lower = 1.24*SUMMIT.scale-SUMMIT.drop;
      let lift = lower*edge(r,13.55,0.16)+0.25*SUMMIT.scale*edge(r,13.25,0.25);
      for (let i=0;i<3;i++) {
        const delta = Math.max(Math.abs(u)-(3.30-0.16*i),Math.abs(v-13.89+0.53*i)-0.285);
        lift = Math.max(lift,((1.29+i*0.1)*SUMMIT.scale-SUMMIT.drop)*edge(delta,0,0.25));
      }
      if (lift > 0) return ground(SUMMIT.x,SUMMIT.z)+lift;
    }
  }
  for (const [cx,cz,s] of ECHO_TREE_GROVES) {
    if (Math.abs(x-cx) > 8 || Math.abs(z-cz) > 8) continue;
    const d = radius16(x-cx,z-cz)/s;
    if (d < 6.8) return ground(cx,cz) + (0.39*s-0.35)*edge(d,6.67,0.22)
      + s*(0.24*edge(d,4.18,0.24)+0.33*edge(d,3.2,0.32));
  }
  return undefined;
}
