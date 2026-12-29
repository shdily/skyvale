import * as THREE from 'three';
import type { CourtBuilder } from './painterly/windStone';
import { CROWN } from './crownProfile';

const tau = 2*Math.PI;
const gold='#ffce69', bronze='#bc7132', cobalt='#204391', pearl='#fff3da';
const alabaster='#f8e2c6', shade='#58334b', glacier='#66c6ec', honey='#ffd684';
type Point = readonly [number, number, number];

// The glazed shoulders remain visible from the parade ground after the
// individual tiles have fallen below a pixel. One blue bay per quadrant.
const enamel = [
  ['#274492','#387cc2','#83d8ef'],
  ['#902145','#d13c4b','#ff9375'],
  ['#86224d','#b93659','#ef8475'],
  ['#952134','#da4e37','#ffae63'],
] as const;
const quarter=[0,1,2,3,2,1];

/** A meridian is an ellipse terminating in a circular skylight. There is a
 * physical section through every seam, from the bronze feet to the ridge.
 * Duplicate just the material transitions so enamel and brass keep distinct
 * tangents. The rest of the vault shares indexed, analytic smooth normals. */
export function glazedCupola(compact:boolean) {
  const { z, radius, throat, rise, spring, ribs } = CROWN;
  const span=radius-throat, step=tau/ribs;
  const levels=compact?12:16, tiles=compact?3:5;
  const positions:number[]=[], normals:number[]=[], pigment:number[]=[];
  const uv:number[]=[], finish:number[]=[], index:number[]=[];
  const colour=new THREE.Color(),foot=new THREE.Color(),body=new THREE.Color(),lip=new THREE.Color();
  const rows=Array.from({length:levels+1},(_,i)=>{
    const a=i*Math.PI/(2*levels), sin=Math.sin(a), cos=Math.cos(a);
    const inv=1/Math.hypot(cos*rise,sin*span);
    return {
      r:throat+span*cos, y:spring+rise*sin, nr:cos*rise*inv, ny:sin*span*inv,
      half:.09+.185*cos, relief:.11+.195*cos,
    };
  });
  // The interval [0,1] traverses one bay. The two following bands
  // traverse the bevels of the rib on its right edge.
  function strip(bay:number, material:number, stops:readonly [string,string,string], count:number, side:number) {
    const base=finish.length;
    foot.set(stops[0]); body.set(stops[1]); lip.set(stops[2]);
    for(let j=0;j<=levels;j++) {
      const {r,y,nr,ny,half,relief}=rows[j];
      const v=j/levels;
      colour.lerpColors(foot,body,THREE.MathUtils.smoothstep(v,0,.45))
        .lerp(lip,THREE.MathUtils.smoothstep(v,.5,1));
      for(let i=0;i<=count;i++) {
        const t=i/count;
        const u=side===0?half/r+(step-2*half/r)*t:step+(t-(side<0?1:0))*half/r;
        const a=step*bay+u, s=Math.sin(a), c=Math.cos(a);
        const lift=side===0?0:relief*(side<0?t:1-t);
        const radial=r+nr*lift, tangent=side*relief/half;
        const inv=1/Math.hypot(1,tangent);
        positions.push(s*radial,y+ny*lift,z+c*radial);
        normals.push((s*nr+c*tangent)*inv,ny*inv,(c*nr-s*tangent)*inv);
        // A dark fired edge at the foot of each raised metal seam.
        const glaze=side===0 ? .84+.25*Math.sin(Math.PI*t) : 1;
        pigment.push(colour.r*glaze,colour.g*glaze,colour.b*glaze);
        finish.push(material);
        uv.push((bay+u/step)*4.84,j*28.6/levels);
        if(i===count || j===levels)continue;
        const p=base+j*(count+1)+i, q=p+count+1;
        index.push(p,p+1,q+1,p,q+1,q);
      }
    }
  }
  for(let i=0;i<ribs;i++) {
    strip(i,3,enamel[quarter[i%6]],tiles,0);
    strip(i,2,['#b35829','#e08b42','#f8b662'],1,-1);
    strip(i,2,['#eca54d','#ffdf88','#fff0b7'],1,1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('tint',new THREE.Float32BufferAttribute(pigment,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('aBrush',new THREE.Float32BufferAttribute(finish,1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** One round-headed opening in local tangent coordinates. The pane, radial
 * voussoirs and centre mullion project from the drum in separate courses. */
function clerestory(a:CourtBuilder, angle:number, radius:number, y:number, w:number,
                     h:number, n:number, glass:string) {
  const s=Math.sin(angle), c=Math.cos(angle);
  const at=(u:number,v:number,d:number):Point=>[
    s*(radius+d)+u*c,y+v,CROWN.z+c*(radius+d)-u*s,
  ];
  const r=w*.5, spr=h*.68, rise=h-spr;
  const block=(l:number,b:number,u:number,t:number,d:number,tint:string)=>
    a.quad(at(l,b,d),at(u,b,d),at(u,t,d),at(l,t,d),tint,2);
  for(let j=0;j<n;j++) {
    const head=(k:number,add:number,d:number):Point=>{
      const t=k*Math.PI/n;
      return at(-(r+add)*Math.cos(t),spr+(rise+add)*Math.sin(t),d);
    };
    const u=(k:number)=>-r*Math.cos(k*Math.PI/n);
    const edge=Math.min(j,n-1-j);
    const pane=edge===0?(glass===glacier?'#3864ad':'#c25946'):
      edge===n/2-1?(glass===glacier?'#a8f5f8':'#fff2ba'):glass;
    a.quad(at(u(j),0,.06),at(u(j+1),0,.06),head(j+1,0,.06),head(j,0,.06),pane,6);
    a.quad(head(j,0,.10),head(j+1,0,.10),head(j+1,.19,.10),head(j,.19,.10),
      j===n/2 || j===n/2-1?gold:shade,2);
    a.quad(head(j,.19,.125),head(j+1,.19,.125),head(j+1,.37,.125),head(j,.37,.125),
      j%2?alabaster:pearl,2);
  }
  for(const side of [-1,1]) {
    const u=side*(r+.112);
    block(u-.105,-.12,u+.105,spr,.1,shade);
    block(u-.042,-.12,u+.042,spr,.14,gold);
  }
  block(-r-.34,-.21,r+.34,0,.15,gold);
  const mullion=w*.047;
  block(-mullion,0,mullion,h-.05,.15,bronze);
  block(-r,spr-.11,r,spr+.055,.16,gold);
  if(w>2) {
    // A jewel in a metal bezel on the wider drum lights.
    const inset=(s:number,d:number,tint:string,finish:number)=>{
      const v=h*.36;
      a.quad(at(0,v-s,d),at(.58*s,v,d),at(0,v+s,d),at(-.58*s,v,d),tint,finish);
    };
    inset(.67,.19,gold,2);
    inset(.46,.218,glass===glacier?honey:glacier,6);
  }
  const j=spr+.48*rise;
  a.quad(at(0,j-.36,.18),at(.23,j,.18),at(0,j+.36,.18),at(-.23,j,.18),pearl,6);
}

export function crownDrum(a:CourtBuilder,compact:boolean) {
  const { z, ribs, spring, rise, pinnacle }=CROWN;
  const n=2*ribs, ledge=spring+rise;
  // Set the supporting cylinder through the pitch of the existing lead
  // roof. Its lower rim remains above the enclosed vault of the nave.
  a.lathe(0,0,z,[[17.69,31.82],[17.69,43.73],[18.44,44.19],[18.44,44.81],
    [17.83,45.08],[17.83,50.28],[18.33,50.68],[18.38,51.15]],alabaster,0,n);
  a.lathe(0,0,z,[[17.8,44.08],[18.62,44.32],[18.62,44.61],[17.82,44.94]],cobalt,3,n);
  a.lathe(0,0,z,[[18,50.71],[19.26,51.14],[19.32,51.71],[18.83,52.27]],cobalt,3,n);
  a.lathe(0,0,z,[[18.98,51.32],[19.4,51.41],[19.4,51.65],[19.26,51.67]],gold,2,n);
  a.lathe(0,0,z,[[18.57,51.95],[19.28,52.08],[19.28,52.27],[18.1,52.34]],gold,2,n);
  for(let i=0;i<ribs;i++) {
    const t=tau*i/ribs, x=17.87*Math.sin(t), w=z+17.87*Math.cos(t);
    clerestory(a,t+Math.PI/ribs,17.84,45.48,2.26,4.53,compact?6:8,i%3?glacier:honey);
    a.lathe(x,0,w,[[.46,44.69],[.31,45.32],[.31,49.78],[.56,50.41],[.4,51.24]],pearl,2,6);
    a.lathe(x,0,w,[[.28,49.81],[.52,49.94],[.48,50.08]],gold,2,6);
  }
  // Eight glazed bays form the lantern. Its tiered cobalt bell ends in
  // a burnished spear, with an amber light between the two collars.
  a.lathe(0,ledge,z,[[2.12,-.32],[3.7,.05],[3.7,.48],[2.93,.88],
    [2.93,5.26],[3.46,5.55],[3.46,5.8]],alabaster,0,24);
  for(let i=0;i<8;i++) {
    const t=tau*i/8;
    clerestory(a,t,2.948,ledge+1.15,1.33,3.73,6,i%2?glacier:honey);
  }
  a.lathe(0,ledge,z,[[2.66,.48],[3.61,.52],[3.48,.72],[2.94,.97]],gold,2,24);
  a.lathe(0,ledge,z,[[3.33,5.36],[3.64,5.61],[3.7,5.98],[3.28,6.15]],gold,2,24);
  a.lathe(0,ledge,z,[[3.56,5.99],[2.54,7.42],[2.11,8.64],[1.32,9.71],[.44,10.29]],cobalt,3,24);
  a.lathe(0,ledge,z,[[1.09,9.89],[1.08,10.36],[.58,10.65],[.34,11.53]],gold,2,16);
  a.lathe(0,ledge,z,[[.3,11.27],[.89,12.33],[.88,12.69],[.28,13.47]],honey,6,12);
  a.lathe(0,ledge,z,[[.24,13.22],[.65,13.48],[.28,14.23],[.018,pinnacle-ledge]],gold,2,12);
}
