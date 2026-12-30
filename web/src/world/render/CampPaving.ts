import { Vector3, type BufferGeometry } from 'three';

interface Surface {
  x:number; z:number; y:number;
  ux:number; uz:number; vx:number; vz:number;
  riseU:number; riseV:number;
  a:number; b:number; c:number;
}
const cell = (x:number,z:number) => Math.floor(x/2)+Math.floor(z/2)*2048;

// The six-sided camp profile has a four-triangle sole, two rings of six
// non-indexed quads and a four-triangle walking surface. Dress only the two
// rings, before batching. Scratch vectors are reused across the entire camp.
const sides = 6, foot = 12, lip = foot + sides*6, table = lip + sides*6;
const edges = Array.from({length:sides}, () => ({
  wall:new Vector3(), bevel:new Vector3(), polish:0, chip:0,
}));
const a = new Vector3(), b = new Vector3(), direction = new Vector3(), up = new Vector3(0,1,0);
function dressRim(slab:BufferGeometry) {
  const {position:p, normal:n, color:c}=slab.attributes;
  if (slab.index || p.count!==table+12 || !n || !c) return;
  // World-space stone corners seed the wear. Recede towards the top of
  // the cut, never out into the adjacent joint. Keep both cap rings fixed.
  for (let i=0;i<sides;i++) {
    const j=(i+sides-1)%sides, k=lip+6*i;
    const tx=p.getX(k+5),tz=p.getZ(k+5);
    const grain=Math.sin(tx*8.73+tz*17.81)*1453.16;
    const w=grain-Math.floor(grain), chip=Math.max(0,(w-.78)/.22);
    const polish=w*(1-chip);
    edges[i].polish=polish;
    edges[i].chip=chip;
    const retreat=.04+.16*polish+.34*chip;
    const lift=.06+.35*polish-.23*chip;
    const x=p.getX(k)+(tx-p.getX(k))*retreat;
    const y=p.getY(k)+(p.getY(k+5)-p.getY(k))*lift;
    const z=p.getZ(k)+(tz-p.getZ(k))*retreat;
    // Both halves of both adjacent quads meet at this exact corner.
    p.setXYZ(k,x,y,z); p.setXYZ(k+3,x,y,z); p.setXYZ(lip+6*j+1,x,y,z);
    p.setXYZ(foot+6*i+5,x,y,z);
    p.setXYZ(foot+6*j+2,x,y,z); p.setXYZ(foot+6*j+4,x,y,z);
  }
  // The cross product of the diagonals averages the two real triangle
  // normals by area, without favouring either side of a split quad.
  function face(k:number, out:Vector3) {
    a.fromBufferAttribute(p,k+2).sub(b.fromBufferAttribute(p,k));
    b.fromBufferAttribute(p,k+5).sub(out.fromBufferAttribute(p,k+1));
    out.crossVectors(a,b).normalize();
  }
  for (let i=0;i<sides;i++) {
    face(foot+6*i,edges[i].wall);
    face(lip+6*i,edges[i].bevel);
  }
  function paint(k:number, normal:Vector3, light:number) {
    n.setXYZ(k,normal.x,normal.y,normal.z);
    // Cooler skin below the worn limestone rim.
    c.setXYZ(k,c.getX(k)*light,c.getY(k)*(.92*light+.08),c.getZ(k)*(.78*light+.22));
  }
  for (let i=0;i<sides;i++) {
    const side=edges[i];
    for (let end=0;end<2;end++) {
      const other=edges[(i+(end?1:sides-1))%sides];
      const {polish,chip}=end?other:side;
      const mix=.06+.17*Math.max(0,side.bevel.dot(other.bevel));
      a.copy(side.wall).lerp(other.wall,mix).normalize();
      b.copy(side.bevel).lerp(other.bevel,mix).normalize();
      const lower=foot+i*6, upper=lip+i*6;
      const base=.65+.09*polish, shade=.79+.12*polish-.11*chip;
      const sheen=1.02+.11*polish-.08*chip;
      paint(lower+end,a,base);
      if (!end) paint(lower+3,a,base);
      direction.copy(a).lerp(b,.63).normalize();
      paint(lower+(end?2:5),direction,shade);
      if (end) paint(lower+4,direction,shade);
      paint(upper+end,direction,shade);
      if (!end) paint(upper+3,direction,shade);
      direction.copy(b).lerp(up,.54+.13*polish-.1*chip).normalize();
      paint(upper+(end?2:5),direction,sheen);
      if (end) paint(upper+4,direction,sheen);
    }
  }
}

/** Index the four upper triangles of each cut flagstone as it is laid.
 * This surface only seats the visible rig, never changes route or save data. */
export class CampPaving {
  private readonly cells = new Map<number,Surface[]>();

  lay(slab:BufferGeometry,top:readonly number[]){
    const p=slab.getAttribute('position');
    if (top.length===4 && top[0]===table) dressRim(slab);
    for (const i of top) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
      const x1=p.getX(i+1),x2=p.getX(i+2),z1=p.getZ(i+1),z2=p.getZ(i+2);
      const det=(x1-x)*(z2-z)-(z1-z)*(x2-x);
      if(Math.abs(det)<1e-7)continue;
      const ux=(z2-z)/det,uz=(x-x2)/det,vx=(z-z1)/det,vz=(x1-x)/det;
      const tri:Surface={x,y,z,ux,uz,vx,vz,riseU:p.getY(i+1)-y,riseV:p.getY(i+2)-y,
        a:1/Math.hypot(ux,uz),b:1/Math.hypot(vx,vz),c:1/Math.hypot(ux+vx,uz+vz)};
      for(let row=Math.floor((Math.min(z,z1,z2)-.32)/2);row<=Math.floor((Math.max(z,z1,z2)+.32)/2);row++){
        for(let col=Math.floor((Math.min(x,x1,x2)-.32)/2);col<=Math.floor((Math.max(x,x1,x2)+.32)/2);col++){
          const id=col+row*2048;
          const tris=this.cells.get(id);
          if(tris)tris.push(tri);else this.cells.set(id,[tri]);
        }
      }
    }
  }

  heightAt(x:number,z:number,ground:number){
    const tris=this.cells.get(cell(x,z));
    if(!tris)return ground;
    let height=ground, nearest=-Infinity;
    for(const t of tris){
      const dx=x-t.x,dz=z-t.z;
      const u=dx*t.ux+dz*t.uz,v=dx*t.vx+dz*t.vz;
      const d=Math.min(u*t.a,v*t.b,(1-u-v)*t.c);
      if(d<nearest||d<-.32)continue;
      nearest=d;
      // Bridge narrow joints under the sole. At the outside rim blend
      // down over one stride rather than popping at the last arris.
      const f=Math.min(1,(d+.32)/.18);
      const y=t.y+u*t.riseU+v*t.riseV;
      height=ground+Math.max(0,y-ground)*f*f*(3-2*f);
    }
    return height;
  }
}
