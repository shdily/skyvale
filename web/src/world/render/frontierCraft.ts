import type { RIDGE_SITES } from '../graph/outerRanges';
import type { HeightAt } from './renderedGround';
import { Craft, type Point } from './marketCraft';

type Site = (typeof RIDGE_SITES)[number];
export type Obstacle = {
  x:number; z:number; radius:number; top:number;
  coping?:{ y:number; radius:number };
};

// A stop's local +Z points at its approach. Work in that frame for the
// scenery, but sample the actual terrain triangles and index solids in world space.
export class Stop {
  readonly craft:Craft;
  private readonly s:number;
  private readonly c:number;
  constructor(readonly site:Site,private height:HeightAt,private solids:Obstacle[],compact:boolean) {
    this.craft=new Craft(compact);
    this.s=Math.sin(site.yaw);
    this.c=Math.cos(site.yaw);
  }
  ground(u:number,v:number) {
    return this.height(this.site.x+u*this.c+v*this.s,this.site.z+v*this.c-u*this.s)-this.site.y;
  }
  foot(u:number,v:number,radius:number,h:number,canopy?:[number,number]) {
    const x=this.site.x+u*this.c+v*this.s, z=this.site.z+v*this.c-u*this.s;
    const y=this.height(x,z);
    const coping=canopy ? {y:y+canopy[0],radius:canopy[1]} : undefined;
    this.solids.push({x,z,radius,top:y+h,coping});
    return y-this.site.y;
  }
}

// Join successive rings. Keep each facet flat so the painted material catches
// the light separately along an eroded seam or a rib of nacre.
export function band(c:Craft,from:Point[],to:Point[],color:string,kind=0){
  for(let i=0;i<from.length;i++){
    const j=(i+1)%from.length;
    c.panel(color,kind,from[i],from[j],to[j],to[i]);
  }
}

/** Cracked, low foundation with buried toes. Heights are relative to the
 * terrain under the middle of the footing. */
export function ledge(c:Craft,x:number,y:number,z:number,r:number,h:number,colors:string[]){
  const sides=c.compact?8:12;
  const rim=(level:number,scale:number):Point[]=>Array.from({length:sides},(_,i)=>{
    const a=i*2*Math.PI/sides+x;
    const reach=scale*r*(.93+.07*Math.sin(3*a+z));
    return [x+reach*Math.cos(a),y+level+Math.sin(2*a+z)*.048*h,z+.91*reach*Math.sin(a)];
  });
  let last=rim(-1,.86);
  for(let i=0;i<sides;i++)c.panel(colors[0],0,[x,y-1,z],last[i],last[(i+1)%sides]);
  colors.forEach((color,i)=>{
    const t=(i+1)/colors.length;
    const next=rim(h*t,1-.33*t*t);
    band(c,last,next,color);
    last=next;
  });
  for(let i=0;i<sides;i++)c.panel(colors[colors.length-1],0,last[i],last[(i+1)%sides],[x,y+h,z]);
}
