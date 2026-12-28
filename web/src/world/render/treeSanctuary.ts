import { Color, Vector3 } from 'three';
import { type Craft, type Point, LAMP, WOOD } from './marketCraft';
import type { CourtBuilder } from './painterly/windStone';
import { Branches } from './painterly/branches';
import { gardenCrown } from './painterly/gardenTrees';
import { skyTemple } from './horizonMasonry';

const tau=Math.PI*2;
const bark='#824438', moss='#509757', cyan='#7bdcd9';
const jade=['#16736f','#36a45d','#69c654','#b2df51','#ffcd5f'];

/** The floating garden and the sanctuary share a seam of blue rock. Large
 * roots hang from its broken underside. Smaller shelves repeat the slope
 * of the torn stone instead of forming a stack of concentric discs. */
export function treeSanctuary(a:CourtBuilder,c:Craft) {
  const n=c.compact?24:32;
  a.lathe(0,0,0,[[.08,63.7],[5.1,70.4],[8.7,81.7],[18.8,92.5],[29.6,98.3],
    [32.2,103.9]],'#6f8196',4,n,.57,.14);
  a.lathe(0,0,0,[[32.2,103.9],[33.1,105.3],[30.41,108.3],[.001,108.3]],moss,4,n,.57,.14);
  for(let j=0;j<8;j++){
    const t=tau*j/8, s=Math.sin(t), k=Math.cos(t);
    const offset=18.6+4*Math.sin(t*4+.41),x=s*offset,z=k*offset;
    const foot=73.4+9.42*Math.sin(t*2-.51)+3.07*Math.cos(t*3);
    a.lathe(x,0,z,[[.06,foot],[2.58,foot+6.2],[5.09,92.3],[8.44,101.34],[3.56,105.13]],
      j%2?'#577181':'#8192a0',4,9,t,.15);
    const v=t+.25;
    // Tapered turquoise quartz interrupts the dark exposed rock.
    a.lathe(x+4.77*s,0,z+4.77*k,[[.05,foot+3.1],[.92,89.74],[1.72,97.58]],cyan,6,5,v);
    const y=106.3+1.29*Math.sin(j*2.4);
    gardenCrown(c,j%2?jade[1]:jade[2],28*s,y,28*k,5.12,3.15,5.51);
  }
  skyTemple(a);
  // Both anchor points are below their respective grass caps. The light
  // bridge has a narrow golden edge and a warm stone underside.
  for(let i=0;i<12;i++){
    const coordinate=(j:number,side:number,lift:number):Point=>{
      const t=j/12;
      return [3+3*t+side*1.93,107.6+t*6.94+2.21*Math.sin(t*Math.PI)+lift,-24-16*t];
    };
    a.quad(coordinate(i,-1,0),coordinate(i,1,0),coordinate(i+1,1,0),coordinate(i+1,-1,0),'#ffdfa3',1);
    a.quad(coordinate(i,1,-.84),coordinate(i,-1,-.84),coordinate(i+1,-1,-.84),coordinate(i+1,1,-.84),'#b57850',0);
    for(const s of [-1,1]) {
      const j=s===1?i:i+1, k=s===1?i+1:i;
      a.quad(coordinate(j,s,-.84),coordinate(k,s,-.84),coordinate(k,s,0),coordinate(j,s,0),'#fbbd54',2);
    }
  }

  // The boughs fork from actual points on the central spline. Its root
  // flare, taper and cross-section are evaluated in metres at this scale.
  const wood=new Branches(new Color(bark));
  const trunk=wood.limb([
    new Vector3(0,104,0),new Vector3(1.73,117,1.11),new Vector3(-1.35,130.63,3.82),
    new Vector3(-5.83,146.1,4.35),new Vector3(-3.88,159.8,8.78),
  ],7.93,2.27,16,c.compact?14:18,.24);
  for(let i=0;i<7;i++){
    const t=tau*i/7+.26, s=Math.sin(t), k=Math.cos(t);
    wood.limb([trunk.getPoint(.21),new Vector3(9.2*s,110.84,9.2*k),
      new Vector3(21.24*s,107.34,21.24*k)],2.63,.58,6,8);
    const x=28*s, z=28*k+6.13;
    const y=151.6+6.36*Math.sin(t*3)+4.78*Math.cos(t);
    const limb=wood.limb([trunk.getPoint(.33+.055*Math.sin(t*2)),
      new Vector3(x*.34,133.16,z*.34),new Vector3(x*.71,137.9+3.74*s,z*.71),
      new Vector3(x,y,z)],3.67,.88,10,c.compact?8:10);
    const fork=limb.getPoint(.64);
    wood.limb([fork,new Vector3(fork.x+5*k,y-4.7,fork.z-5*s),
      new Vector3(x+8*k,y+2.08,z-8*s)],1.42,.38,5,7);
    gardenCrown(c,jade[0],x*.87,y-1.48,z*.88,17.88,9.21,16.2);
    gardenCrown(c,jade[1+i%2],x,y+3.77,z,15.1,10.41,15.5);
    const dx=11*Math.cos(t+.42),dz=-11*Math.sin(t+.42);
    gardenCrown(c,i%3===1?jade[4]:jade[3],x+dx,y+7.4,z+dz,8.8,5.98,9.7);
    if(i%2){
      const px=1.24*x, pz=1.19*z;
      c.beam('#995132',[px,y-5,pz],[px,y-19,pz],.37);
      c.puff('#ffcb5e',px,y-19,pz,1.28,2.19,1.28,LAMP);
    }
  }
  const timber=wood.build();
  c.plant(timber,bark,WOOD,0,0,0,1,1,1);
  timber.dispose();
  gardenCrown(c,jade[1],-3,162.47,7.57,31.1,17.12,30.1);
  gardenCrown(c,jade[2],-4.32,171.45,10.42,25.87,14.04,22.72);
  gardenCrown(c,jade[3],1.04,179.6,11.72,17.14,9.61,15.17);
}
