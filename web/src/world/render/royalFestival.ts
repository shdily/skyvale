import { FABRIC, LAMP, type Craft, type Point } from './marketCraft';
import { BOTH, ROYAL_PAVING, SOUTH } from './royalParcels';
import { amber, chalk, copper, frame, gold, ink, lathe, oak, pave, pi, polar, tau, type Ward } from './royalCraft';

export const vermilion='#e3271f', scarlet='#ff3921', lacquer='#a9182d', silk='#ffe868';

// Pleated silk has alternating glowing panels. The brass caps, red knot
// and long tassel are all part of the same batch as the adjoining facade.
export function palaceLight(c:Craft,x:number,y:number,z:number,r:number,regal=false) {
  const parts=regal?10:6;
  const profile=[[.56,-.98],[.96,-.64],[1,.33],[.85,.72],[.48,.97]];
  const at=(idx:number,k:number,offset=0)=>{
    const [radius,h]=profile[k];
    return polar(x,y+h*r,z,r*(radius+offset),tau*idx/parts+pi/parts);
  };
  for(let i=0;i<parts;i++) {
    for(let j=0;j<4;j++) {
      const tint=j===0?lacquer:i%2?vermilion:scarlet;
      c.panel(tint,LAMP,at(i,j),at(i+1,j),at(i+1,j+1),at(i,j+1));
      if(regal)c.panel(silk,LAMP,at(i-.03,j,.015),at(i+.03,j,.015),at(i+.03,j+1,.015),at(i-.03,j+1,.015));
    }
  }
  lathe(c,x,z,parts,[[.61*r,y+.91*r],[.61*r,y+1.11*r],[0,y+1.14*r]],gold,LAMP,pi/parts);
  lathe(c,x,z,parts,[[0,y-1.15*r],[.62*r,y-1.11*r],[.62*r,y-.89*r]],gold,LAMP,pi/parts);
  for(let j=0;j<2;j++){
    const center=frame(x,z,j*pi*.5);
    const p=(u:number,v:number)=>center(u*r,y+v*r);
    c.panel(scarlet,FABRIC,p(-.09,-1.09),p(.09,-1.09),p(.19,-2.14),p(-.19,-2.14));
    c.panel(silk,LAMP,p(-.11,-1.61),p(.11,-1.61),p(.11,-1.7),p(-.11,-1.7));
    if(regal)for(const s of BOTH) {
      const tip=(u:number,v:number)=>center(u*r*s,y+v*r,r*.017);
      c.panel(amber,LAMP,tip(.04,-1.36),tip(.34,-1.51),tip(.54,-1.32),tip(.24,-1.23));
    }
  }
  if(regal)c.jewel(gold,x,y-r*1.3,z,r*.21,r*.33,r*.21,LAMP);
}

// Gilded octagonal coin and petals punched through a diamond embroidery.
// Narrow cords trail down below the three red tiers of the knot.
function tassel(c:Craft,x:number,y:number,z:number,a:number,r:number) {
  const origin=frame(x,z,a);
  const p=(u:number,v:number,h=0)=>origin(r*u,y+r*v,h);
  const diamond=(size:number,h:number,color:string,k=0)=>{
    c.panel(color,k,p(-size,0,h),p(0,size,h),p(size,0,h),p(0,-size,h));
  };
  diamond(1.06,.02,lacquer,FABRIC);
  diamond(.94,.04,gold,LAMP);
  diamond(.87,.06,vermilion,LAMP);
  for(const s of BOTH)for(const b of BOTH){
    const petal=(u:number,v:number)=>p(u*s,v*b,.081);
    c.panel(amber,LAMP,petal(.08,.08),petal(.49,.12),petal(.37,.37),petal(.12,.49));
    c.panel(lacquer,0,petal(.18,.18),petal(.34,.18),petal(.32,.31),petal(.18,.34));
  }
  diamond(.23,.103,silk,LAMP);
  for(let i=-1;i<=1;i++){
    const u=i*.29,bottom=Math.abs(i)*.28-1.98;
    c.panel(scarlet,FABRIC,p(u-.069,-.65),p(u+.069,-.65),p(u+.098,bottom),p(u-.098,bottom));
    c.panel(amber,LAMP,p(u-.11,bottom+.32,.047),p(u+.11,bottom+.32,.047),
      p(u+.11,bottom+.21,.047),p(u-.11,bottom+.21,.047));
  }
}

export function gateFestival({body:c,detail:f}:Ward) {
  palaceLanternGate(c,f);
  // Paired lanterns flank each gateway, keeping the line of sight to the
  // round windows open. Their low points clear both the rider and the lens.
  for(const s of BOTH)for(const face of BOTH) {
    const back=face===-1;
    const y=back?12:13.31;
    const a=back?pi:0;
    const p=frame(s*10.65,SOUTH,a);
    c.box(lacquer,...p(0,y,5.13),.46,.46,3.66);
    c.box(gold,...p(0,y+.31,5.13),.48,.18,3.74);
    f.beam(copper,p(0,y-1.56,3.77),p(0,y,5.54),.31);
    c.beam(gold,p(0,y,6.49),p(0,y-1.22,6.49),.13);
    palaceLight(c,...p(0,y-2.69,6.49),1.46,true);
    tassel(f,...p(0,4.11,3.99),a,.84);
  }
  for(const s of BOTH){
    for(const [u,z,y,r] of [[7.04,46,8.21,.92],[11.76,-3,9.89,1.12],[19.7,46,9.11,1.08]]){
      const x=u*s,depth=z>0?3.72:2.77;
      const pole=depth+(u>19?.24:1.12),tip=z+pole;
      c.box(lacquer,x,y,z+depth*.51,.33,.27,pole*1.32);
      c.box(gold,x,y+.21,z+depth*.51,.38,.17,1.35*pole);
      c.beam(gold,[x,y,tip],[x,y-r*1.27,tip],.087);
      palaceLight(c,x,y-r*2.36,tip,r,true);
    }
    // Golden coins set into the processional carpet.
    for(let j=0;j<6;j++){
      const u=s*2.97,v=78.81+j*4.29;
      const y=ROYAL_PAVING+.042;
      lathe(c,u,v,12,[[.536,y],[.339,y]],gold,LAMP);
      pave(c,u,v,.29,.29,y,silk);
    }
    pave(c,s*3.62,91.5,.14,27,ROYAL_PAVING+.045,amber);
    pave(c,s*3.95,91.5,.32,27,ROYAL_PAVING+.045,ink);
    for(const face of BOTH){
      for(let i=0;i<3;i++){
        const u=s*(6.3-i*1.58),y=12.14-Math.abs(u)*.61;
        const end=[u,y,46+face*4] as Point;
        f.beam(oak,[u,y+1.61,46+face*3.64],end,.089);
        palaceLight(f,u,y-.46,46+face*4,.42);
      }
    }
  }
  pave(c,0,91.5,7.81,27,ROYAL_PAVING+.029,lacquer,FABRIC);
  pave(c,0,91.5,4.19,27,ROYAL_PAVING+.032,vermilion,FABRIC);
}

export function couplets(c:Craft,x:number,z:number,yaw:number,half:number) {
  const p=frame(x,z,yaw);
  for(const s of BOTH) {
    const u=s*half;
    const sheet=(w:number,h:number,off:number,tint:string)=>{
      c.panel(tint,FABRIC,p(u-w,.39,off),p(u+w,.39,off),p(u+w,h,off),p(u-w,h,off));
    };
    sheet(.246,3.28,.361,gold);
    sheet(.205,3.22,.392,vermilion);
    for(let j=0;j<6;j++) {
      const h=.68+j*.41;
      c.panel(j%2?chalk:gold,LAMP,p(u-.118,h,.421),p(u,h+.16,.421),p(u+.118,h,.421),p(u,h-.16,.421));
    }
  }
  tassel(c,...p(0,2.18,.48),yaw,.46);
}

// A ceremonial avenue crossing. Keep the route through the centre open
// beneath the suspended row of lanterns, in sync with royalClearance.
function palaceLanternGate(c:Craft,f:Craft) {
  const z=70;
  for(const s of BOTH){
    const x=s*9;
    c.column(lacquer,x,5.62,z,.56,11.24);
    c.column(ink,x,.86,z,.77,1.72);
    for(const y of [1.62,2.01,8.36,8.8,10.94])c.column(gold,x,y,z,.72,.23,LAMP);
    c.cone(ink,x,11.58,z,.75,1.43);
    c.jewel(silk,x,12.25,z,.36,.53,.36,LAMP);
    c.beam(vermilion,[x,7.26,z],[s*6.74,9.61,z],.38);
    for(const face of BOTH)tassel(f,x,5.19,z+face*.56,face>0?0:pi,.54);
  }
  c.box(lacquer,0,9.63,z,20.94,.89,.84,FABRIC);
  for(const y of [9.22,10.1])c.box(gold,0,y,z,21.11,.14,1.05,LAMP);
  for(let i=0;i<12;i++){
    const x=i*1.75-10.5;
    const top=(a:number):Point=>[a,10.36+.008*a*a,z];
    c.beam(ink,top(x),top(x+1.75),.43);
  }
  for(let i=-4;i<=4;i++){
    const x=i*1.77,r=i%2===0?.73:.56,y=8.04+.24*Math.cos(i*pi);
    c.beam(gold,[x,9.53,z],[x,y+.8*r,z],.095);
    palaceLight(c,x,y,z,r,!c.compact||i===0);
    for(const s of BOTH)f.box(silk,x,9.64,z+s*.443,.46,.46,.06,LAMP,pi/4);
  }
}
