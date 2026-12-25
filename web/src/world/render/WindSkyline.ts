import type {Material} from 'three';
import {DISCS, SPANS, deckHeight} from '../graph/windReach';
import {CourtBuilder} from './painterly/windStone';

const turn=Math.PI*2;
type Point=readonly [number,number,number];

/** Scalloped banks sit below the parapets. Air can be seen between the
 * lobes and under the high eastern bank from both sides of a crossing. */
export function lowerClouds(mat:Material) {
  const b=new CourtBuilder();
  let state=17773;
  const next=()=>{
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return state/4294967296;
  };
  function swell(x:number,y:number,z:number,w:number,h:number,d:number){
    // Include the largest lobe deformation and wind displacement. A bank
    // can graze the edge of a span even if its centre is far off the route.
    const reach=Math.max(w,d)*1.14+2.1;
    let ceiling=Infinity;
    for(const p of DISCS) {
      if(Math.hypot(x-p.x,z-p.z)<reach+p.r+1.2)ceiling=Math.min(ceiling,p.y-5);
    }
    for(const span of SPANS) {
      const dx=x-span.a.x,dz=z-span.a.z;
      const along=dx*span.ux+dz*span.uz, across=Math.abs(dx*span.uz-dz*span.ux);
      if(across>reach+span.half+1.2 || along<span.start-reach || along>span.end+reach) continue;
      ceiling=Math.min(ceiling,deckHeight(span,along-reach)-5);
    }
    y=Math.min(y,ceiling-h*1.06);
    const phase=turn*next(),step=turn/12;
    const profile=[-.99,-.52,.11,.57,.86,.999];
    const shape=(a:number,t:number):Point=>{
      const u=Math.sqrt(1-t*t)*(1+.088*Math.sin(3*a+phase)+.044*Math.sin(5*a+phase+t));
      return [x+Math.sin(a)*u*w,y+t*h*(t<0?.46:1)+.05*h*u*Math.sin(3*a),z+Math.cos(a)*u*d];
    };
    for(let i=0;i<12;i++)for(let j=1;j<profile.length;j++){
      const a=step*i,v=profile[j-1],t=profile[j];
      b.quad(shape(a,v),shape(a+step,v),shape(a+step,t),shape(a,t),'#d2efff',7,a,v,step,t-v);
    }
  }
  // The open sector looks back toward the real mountain pass.
  for(let i=0;i<17;i++){
    const a=(i-8)*.277;
    const r=96+next()*77;
    const x=198+Math.sin(a)*r,z=-245-Math.cos(a)*r;
    const y=44+next()*17;
    for(let k=0;k<7;k++){
      const t=k/6-.5;
      const peak=1-1.4*Math.abs(t);
      const drift=(next()-.5)*13;
      swell(x+Math.cos(a)*t*64+Math.sin(a)*drift,y+next()*6,
        z+Math.sin(a)*t*64-Math.cos(a)*drift,10+next()*12,
        (8+next()*21)*peak,11+next()*12);
    }
  }
  for(const [x,y,z,w] of [[216,46,-306,56],[158,48,-288,39],[248,57,-268,29],[131,53,-228,29],
    [174,53,-217,24],[229,43,-213,25],[205,49,-258,30]]){
    for(let i=0;i<8;i++){
      const a=i*2.4;
      swell(x+Math.sin(a)*w*(next()-.5),y+5*next(),z+Math.cos(a)*w*(next()-.5),
        5+w*.25*next(),4+8*next(),6+w*.19*next());
    }
  }
  const mesh=b.mesh(mat,'windward-cloud-banks');
  mesh.castShadow=mesh.receiveShadow=false;
  return mesh;
}
