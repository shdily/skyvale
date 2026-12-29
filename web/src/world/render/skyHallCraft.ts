import { FABRIC, LAMP, STONE, TILE, WOOD, type Craft, type Point } from './marketCraft';

// Local axes are right, up, out. The origin of each building faces its
// island's plaza. Vertices arrive in the shared batch already in world space.
export type Frame=(x:number,y:number,z:number)=>Point;
export interface Glaze {
  main:string;
  shade:string;
  edge:string;
  silk:string;
  glass:string;
}

export const ivory='#ffefc6', marble='#e4c3a0', shadow='#9e807b', night='#1c334d';
export const brass='#be7333',gold='#ffbe48',sun='#fff09a',opal='#7ce7dd';
export const tau=2*Math.PI;
export const ends=[-1,1] as const;

export function turn(at:Frame,angle:number,radius=0):Frame {
  const s=Math.sin(angle),c=Math.cos(angle);
  return (x,y,z)=>at(x*c+(z+radius)*s,y,(z+radius)*c-x*s);
}

export function translate(at:Frame,u:number,v:number,d:number):Frame {
  return (x,y,z)=>at(x+u,y+v,z+d);
}

type Band=[radius:number,level:number,hue:string,kind?:number];

// Each band describes the visible surface arriving at that ring. Solid
// profiles end in a disc; a hollow throat can turn back inside the bell.
export function mould(c:Craft,at:Frame,n:number,r:number,y:number,bands:Band[],sectors=n) {
  for(let i=0;i<sectors;i++) {
    const a=(i-.5)*tau/n,b=(i+.5)*tau/n;
    const x=Math.sin(a),z=Math.cos(a),u=Math.sin(b),v=Math.cos(b);
    let l=at(x*r,y,z*r),h=at(u*r,y,v*r);
    for(const [radius,level,hue,kind=0] of bands) {
      const p=at(x*radius,level,z*radius),q=at(u*radius,level,v*radius);
      if(radius===0)c.panel(hue,kind,l,h,p);
      else c.panel(hue,kind,l,h,q,p);
      l=p; h=q;
    }
  }
}

export function panel(c:Craft,at:Frame,hue:string,k:number,l:number,r:number,b:number,t:number,d:number){
  c.panel(hue,k,at(l,b,d),at(r,b,d),at(r,t,d),at(l,t,d));
}

export function lozenge(c:Craft,at:Frame,x:number,y:number,z:number,w:number,h:number,hue:string,k=0) {
  c.panel(hue,k,at(x-w,y,z),at(x,y+h,z),at(x+w,y,z),at(x,y-h,z));
}

// Ribbed hanging lights have opaque enamel collars and a sharp tassel.
export function lantern(c:Craft,at:Frame,r:number,hue:string) {
  const n=c.compact?5:8;
  mould(c,at,n,r*.14,0,[
    [r*.14,-r*.87,night,WOOD],[r*1.08,-r*1.39,brass],
    [r,-r*1.58,sun],[r*.73,-r*3.23,hue,LAMP],
    [r*.87,-r*3.34,gold],[r*.19,-r*3.89,brass],[0,-r*4.86,gold],
  ]);
  if(!c.compact)for(const s of ends){
    const f=turn(at,s*Math.PI*.125);
    panel(c,f,brass,0,-r*.078,r*.078,-r*3.23,-r*1.54,r*.948);
  }
}

// Carved capitals, dark corbels and little saddle blocks support the eaves.
// The two brackets in a pair share a pier with the neighbouring arch.
export function pier(c:Craft,at:Frame,r:number,y:number,t:number,w:number,n:number,hue:string) {
  const base=y+.15*(t-y),top=t-.136*(t-y);
  mould(c,at,8,1.48*r,y,[
    [1.48*r,y+.145,marble,STONE],[1.21*r,base-.119,ivory,STONE],
    [1.21*r,base,brass],[r,base+.033,sun],
    [r,top,hue,WOOD],[r*1.28,top+.073,gold],
    [r*1.4,t-.204,ivory,STONE],[r*1.39,t-.083,brass],[r*1.49,t,night],
  ]);
  panel(c,at,gold,0,-.124*r,.124*r,base+.026,top+.052,r*.943);
  for(const s of ends){
    const face=s<0?turn(at,-tau/n):at;
    const p=(u:number,v:number,d:number)=>face(u*w*s,v,d*r);
    c.panel(night,WOOD,p(0,t-.97,.63),p(.701,t-.191,.63),p(.701,t-.024,.63),p(0,t-.036,.63));
    c.panel(brass,WOOD,p(0,t-.97,.63),p(.701,t-.191,.63),p(.701,t-.191,-.28),p(0,t-.97,-.28));
    if(!c.compact)c.panel(gold,0,p(.118,t-.713,.684),p(.56,t-.226,.684),p(.313,t-.226,.684));
  }
  c.beam(night,at(0,t-.936,0),at(0,t-.119,r*2.86),r*.69);
}

function wingTip(c:Craft,at:Frame,r:number,top:number) {
  // The ridge rolls into an outward-facing gilt leaf in silhouette.
  const p=(s:number,t:number,d:number)=>at(s*r,top+t*r,d*r);
  for(const s of ends){
    c.panel(gold,0,p(0,-.22,-1.26),p(.546*s,.485,-.49),p(0,2.06,.42),p(0,.634,-.847));
    c.panel(brass,0,p(0,-.22,-1.26),p(0,-.377,.12),p(.546*s,.485,-.49));
    c.panel(sun,0,p(0,-.377,.12),p(.546*s,.485,-.49),p(0,2.06,.42));
  }
}

// Swept courses bring the tiled field up into wing tips at each corner.
// Corners turn upward while the centre of the same course falls into shade.
export function* roof(c:Craft,root:Frame,paint:Glaze,sides:number,outer:number,inner:number,
    bottom:number,rise:number,lamps:boolean) {
  const half=Math.PI/sides,a=Math.sin(half),b=Math.cos(half);
  const steps=c.compact?4:8;
  const rings=c.compact?[0,.38,.68,.89,1]:[0,.189,.384,.583,.752,.896,1];
  const r=Math.min(.28,.052*outer);
  const lift=.24*rise;
  for(let face=0;face<sides;face++) {
    const f=turn(root,face*tau/sides);
    const at=(u:number,v:number,h=0):Point=>{
      const w=inner+(outer-inner)*v;
      const y=bottom+rise*(1-v)**1.72+lift*u*u*u*u*v*v;
      return f(a*w*u,y+h,b*w);
    };
    for(let i=0;i<steps;i++){
      const u=2*i/steps-1,v=2*(i+1)/steps-1;
      for(let j=1;j<rings.length;j++){
        const s=rings[j-1],t=rings[j];
        const hue=j===rings.length-1?paint.edge:j===rings.length-2?paint.shade:paint.main;
        c.panel(hue,TILE,at(u,s),at(v,s),at(v,t),at(u,t));
      }
      // Thick scalloped water board. Even from below, no sky shows
      // through between the fascia and the inner wall.
      c.panel(gold,0,at(u,1),at(v,1),at(v,1,-r*.38),at(u,1,-r*.38));
      c.panel(night,WOOD,at(u,1,-r*.38),at(v,1,-r*.38),at(v,1,-r*1.43),at(u,1,-r*1.43));
      c.panel(brass,WOOD,at(u,1,-r*1.43),at(v,1,-r*1.43),f(v*a*outer*.63,bottom-.16,b*outer*.63),f(u*a*outer*.63,bottom-.16,b*outer*.63));
      const m=(u+v)/2;
      if(!c.compact)c.panel(i%2?gold:ivory,0,at(u,1,-r*1.43),at(v,1,-r*1.43),at(m,1,-r*2.08));
    }
    yield;
    // Each gold roll straddles a seam. Its two sloping sides reflect
    // differently as a traveller rounds the roof.
    for(let j=1;j<rings.length;j++){
      const l=rings[j-1],h=rings[j];
      const taper=(v:number)=>Math.min(.222,.124/(a*(inner+(outer-inner)*v)));
      const ridge=(v:number)=>at(-1,v,.128);
      c.panel(gold,0,ridge(l),ridge(h),at(-1+taper(h),h,.026),at(-1+taper(l),l,.026));
      c.panel(brass,0,at(1,l,.128),at(1,h,.128),at(1-taper(h),h,.026),at(1-taper(l),l,.026));
      if(!c.compact)c.panel(paint.edge,TILE,at(-.023,l,.028),at(.023,l,.028),at(.023,h,.028),at(-.023,h,.028));
    }
    const corner=turn(root,face*tau/sides-half,outer);
    wingTip(c,corner,r,bottom+lift+.06);
    if(lamps)lantern(c,translate(corner,0,bottom+lift-r*1.26,-r*.72),r*.74,'#ffc361');
    yield;
  }
}

// The crown is built from convex gores of coloured glaze. Brass ribs are
// narrower at the neck so the silhouette keeps its curved, petalled outline.
export function* cupola(c:Craft,root:Frame,paint:Glaze,sides:number,r:number,y:number,h:number) {
  const steps=c.compact?3:5;
  const fields=c.compact?[[1,0],[.942,.19],[.76,.45],[.392,.775],[.128,1]]:
    [[1,0],[.986,.104],[.902,.281],[.761,.453],[.562,.638],[.374,.781],[.201,.921],[.128,1]];
  const at=(u:number,j:number,d=0):Point=>{
    const a=tau*u/sides;
    const rho=r*fields[j][0]*(1+.061*Math.sin(Math.PI*(u-Math.floor(u))))+d;
    return root(Math.sin(a)*rho,y+h*fields[j][1],Math.cos(a)*rho);
  };
  for(let i=0;i<sides;i++){
    for(let j=1;j<fields.length;j++){
      const k=j-1;
      for(let a=0;a<steps;a++){
        const l=i+a/steps,t=i+(a+1)/steps;
        c.panel(j===1?paint.shade:i%4===0?paint.edge:paint.main,TILE,
          at(l,k),at(t,k),at(t,j),at(l,j));
      }
      for(const s of ends)c.panel(s<0?brass:gold,0,at(i,k,.042*r),at(i,j,.042*r),
        at(i+s*.073,j,.008*r),at(i+s*.073,k,.008*r));
    }
    yield;
  }
  mould(c,root,sides*2,r*1.09,y-.127,[
    [r*1.095,y,gold],[r*.987,y+.081,brass],[r*.902,y+.09,night],
  ]);
}

// A suspended compass with nested inclined hoops and a single sunstone.
// All axes and mountings are physical silhouettes in the main shadow pass.
export function spire(c:Craft,root:Frame,base:number,height:number,grand:boolean) {
  const r=height*.206,centre=base+height*.43;
  mould(c,root,grand?12:8,r*.83,base-.069,[
    [r*1.12,base+.088,brass],[r*.998,base+height*.116,gold],
    [r*.417,base+height*.181,brass],[r*.136,base+height*.216,sun],
    [r*.136,base+height*.696,brass],[r*.28,base+height*.762,gold],[0,base+height,sun],
  ]);
  const origin=root(0,centre,0),axis=root(0,centre,1);
  const yaw=Math.atan2(axis[0]-origin[0],axis[2]-origin[2]);
  c.ring(gold,...origin,r, yaw);
  if(grand||!c.compact)c.ring(brass,...origin,r*.92,yaw+Math.PI*.5,.465);
  if(grand)c.ring(sun,...origin,r*1.218,yaw+.391,1.145);
  c.puff(opal,...root(0,centre,0),r*.426,r*.651,r*.426,LAMP);
  for(const s of ends)c.jewel(sun,...root(s*r,centre,0),r*.136,r*.304,r*.136);
}

export function* greatBell(c:Craft,root:Frame,y:number,t:number,r:number) {
  const point=(a:number,level:number,rho:number)=>root(Math.sin(a)*rho,y+(t-y)*level,Math.cos(a)*rho);
  const n=c.compact?16:32;
  const band=(v:number)=>y+(t-y)*v;
  const profile:Band[]=[
    [r*.14,band(.84),night,WOOD],[r*.36,band(.82),gold],[r*.421,band(.763),brass],
    [r*.729,band(.69),gold],[r*.788,band(.61),brass],[r*.869,band(.58),sun],
    [r*.872,band(.526),night],[r*.839,band(.51),gold],[r*.958,band(.29),'#ab6438'],
    [r*1.086,band(.235),gold],[r*1.191,band(.217),brass],[r*1.191,band(.172),sun],
    [r*.975,band(.172),brass],[r*.713,band(.481),night],[0,band(.481),night],
  ];
  // Break the deep cast into sectors. A half is rotated by pi, with the
  // same angular step on both sides.
  for(let i=0;i<2;i++){
    mould(c,turn(root,i*Math.PI),n,r*.133,t,profile,n/2);
    yield;
  }
  c.column(night,...root(0,band(.308),0),.09,.416*(t-y),WOOD);
  c.puff(gold,...root(0,band(.138),0),r*.221,r*.296,r*.221,LAMP);
  for(let i=0;i<16;i++){
    const a=i*tau/16;
    c.panel(i%2?gold:sun,0,point(a-.107,.398,r*.941),point(a,.47,r*.902),
      point(a+.107,.398,r*.941),point(a,.321,r*.994));
  }
}

export function streamers(c:Craft,at:Frame,r:number,hue:string) {
  const p=(x:number,y:number,d:number)=>at(x*r,-y*r,d*r);
  c.beam(brass,p(-.61,0,0),p(.61,0,0),.094);
  c.panel(hue,FABRIC,p(-.492,0,0),p(.492,0,0),p(.492,2.5,.18),p(-.492,2.5,.18));
  c.panel(gold,FABRIC,p(-.492,2.21,.186),p(.492,2.21,.186),p(.492,2.4,.206),p(-.492,2.4,.206));
  c.panel(ivory,FABRIC,p(-.315,1.14,.129),p(0,.435,.079),p(.315,1.14,.129),p(0,1.875,.185));
  c.pennant(hue,p(-.492,2.5,.18),p(.492,2.5,.18),p(.048,3.384,.28));
}
