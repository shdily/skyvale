import type { BufferGeometry } from 'three';

interface Surface {
  x:number; z:number; y:number;
  ux:number; uz:number; vx:number; vz:number;
  riseU:number; riseV:number;
  a:number; b:number; c:number;
}
const cell = (x:number,z:number) => Math.floor(x/2)+Math.floor(z/2)*2048;

/** Index the four upper triangles of each cut flagstone as it is laid.
 * This surface only seats the visible rig, never changes route or save data. */
export class CampPaving {
  private readonly cells = new Map<number,Surface[]>();

  lay(slab:BufferGeometry,top:readonly number[]){
    const p=slab.getAttribute('position');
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
