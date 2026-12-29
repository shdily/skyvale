import type { BufferGeometry } from 'three';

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
  return undefined;
}

// Sparse triangles of the two small garden walks. The highest intersected
// facet is the actual sole height, including the bevel or a buried root.
// Bare ground and the spaces between stones stay on the live terrain.
type Landing = {
  x:number;z:number;y:number;
  ux:number;uz:number;vx:number;vz:number;du:number;dv:number;
};
export class GroveSurface {
  private readonly cells=new Map<number,Landing[]>();

  constructor(private readonly ground:(x:number,z:number)=>number) {}

  // The controller calls this for both analytic footsteps and visible soles.
  // Match the mesh all the way across the walk, then ease back to the supplied
  // terrain outside the clearing. Never promote decorative leaves to steps.
  standingHeight(x:number,z:number,base:number) {
    for (const [cx,cz,s] of ECHO_TREE_GROVES) {
      const d2=(x-cx)**2+(z-cz)**2;
      if (d2>=100*s*s) continue;
      const y=this.ground(x,z);
      if (d2<=64*s*s) return Math.max(y,this.heightAt(x,z));
      const t=(Math.sqrt(d2)/s-8)*.5;
      return y+(base-y)*t*t*(3-2*t);
    }
    return base;
  }

  add(geometry:BufferGeometry,cx:number,cy:number,cz:number,s:number,end:number){
    const index=geometry.index!.array,p=geometry.getAttribute('position');
    for(let i=0;i<end;i+=3){
      const a=index[i],b=index[i+1],c=index[i+2];
      const x=cx+s*p.getX(a),y=cy+s*p.getY(a),z=cz+s*p.getZ(a);
      const x1=cx+s*p.getX(b),x2=cx+s*p.getX(c);
      const z1=cz+s*p.getZ(b),z2=cz+s*p.getZ(c);
      const det=(x1-x)*(z2-z)-(z1-z)*(x2-x);
      if(det>=-1e-9)continue;
      const tri={x,y,z,ux:(z2-z)/det,uz:(x-x2)/det,vx:(z-z1)/det,vz:(x1-x)/det,
        du:cy+s*p.getY(b)-y,dv:cy+s*p.getY(c)-y};
      const maxX=Math.floor(2*Math.max(x,x1,x2)),maxZ=Math.floor(2*Math.max(z,z1,z2));
      for(let j=Math.floor(2*Math.min(x,x1,x2));j<=maxX;j++)
        for(let k=Math.floor(2*Math.min(z,z1,z2));k<=maxZ;k++){
          const key=j+8192*k,cell=this.cells.get(key);
          if(cell)cell.push(tri);else this.cells.set(key,[tri]);
        }
    }
  }

  heightAt(x:number,z:number){
    const list=this.cells.get(Math.floor(x*2)+8192*Math.floor(z*2));
    if(!list)return -Infinity;
    let y=-Infinity;
    for(const tri of list){
      const dx=x-tri.x,dz=z-tri.z;
      const u=dx*tri.ux+dz*tri.uz,v=dx*tri.vx+dz*tri.vz;
      if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)y=Math.max(y,tri.y+tri.du*u+tri.dv*v);
    }
    return y;
  }

  clear(){this.cells.clear();}
}
