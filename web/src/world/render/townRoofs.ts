import { cream, ink, lamp, oak, trim, LAMP, STONE, TILE, WOOD, type Craft, type Point } from './marketCraft';
import { brass, Facade, jade, navy, pi, sides, type StreetArt } from './townDetail';
import { bellChamber, bracket, casement, houseRoof, houseTrade, porchLight } from './townhouseCraft';
import type { TownHouse } from './townPlan';

type Profile=readonly (readonly [number,number])[];

// A four-sided roof follows a walk around the same eaves and ridge. The
// merlon, gambrel and swept slopes get actual changes in pitch and shadow.
export function roof(art:StreetArt,x:number,z:number,y:number,w:number,d:number,rise:number,
  tile:string,style:'lean'|'gambrel'|'fan'|'hip'|'cross',rotate=false) {
  const {base:c,near:n}=art;
  const a=(rotate?d:w)/2,b=(rotate?w:d)/2;
  const p=(u:number,h:number,v:number):Point=>rotate?[x+v,y+h,z+u]:[x+u,y+h,z+v];
  if(style==='hip') {
    const top=a*.47;
    for(const s of sides) {
      c.panel(tile,TILE,p(-a,0,b*s),p(a,0,b*s),p(top,rise,0),p(-top,rise,0));
      c.panel(tile,TILE,p(a*s,0,-b),p(a*s,0,b),p(top*s,rise,0));
      for(const ss of sides)c.beam(ink,p(a*s,0,b*ss),p(top*s,rise,0),.21);
    }
    c.box(ink,x,y,z,w,.3,d,WOOD);
    c.beam(ink,p(-top,rise,0),p(top,rise,0),.34);
    return;
  }
  const slope:Profile=style==='gambrel'?[[0,1],[.68,.78],[1,0]]:
    style==='fan'?[[0,1],[.28,.91],[.52,.55],[.56,.28],[.82,.08],[1,.043]]:
      style==='cross'?[[0,1],[.32,.54],[.71,.16],[1,0]]:
        [[0,1],[.54,.49],[1,0]];
  const ridge=style==='lean'?-.23*a:0;
  for(const s of sides) {
    const along=(i:number,v:number,shrink=0):Point=>{
      const [t,k]=slope[i],u=t*s*a+(1-t)*ridge;
      return p(u,k*rise+((style==='lean'&&s===-1)?t*rise*.24:0),v*(b-shrink));
    };
    for(let j=1;j<slope.length;j++){
      c.panel(tile,TILE,along(j-1,-1),along(j,-1),along(j,1),along(j-1,1));
      for(const end of sides) {
        c.panel(style==='fan'?tile:oak,WOOD,p(ridge,-.12,end*(b-.28)),along(j-1,end,.28),along(j,end,.28));
        if(j===slope.length-1)c.panel(oak,WOOD,p(ridge,-.12,end*(b-.28)),along(j,end,.28),p(s*a,-.12,end*(b-.28)));
        c.beam(ink,along(j-1,end),along(j,end),.28);
        n.beam(brass,along(j-1,end,-.17),along(j,end,-.17),.067,0);
      }
      if(style==='gambrel' && j===1)c.beam(ink,along(j,-1),along(j,1),.21);
    }
    const last=slope.length-1;
    c.beam(ink,along(last,-1),along(last,1),.33);
    if(style==='lean'&&s===-1)c.panel(tile,TILE,p(s*a,0,-b),p(s*a,0,b),along(last,1),along(last,-1));
  }
  c.beam(ink,p(ridge,rise,-b),p(ridge,rise,b),.33);
  for(const end of sides){
    c.jewel(trim,...p(ridge,rise+.22,end*b),.231,.453,.231);
    n.beam(brass,p(ridge,rise+.19,-b),p(ridge,rise+.19,b),.064,0);
  }
}

export function tileTurret(art:StreetArt,x:number,z:number,y:number,r:number,h:number,tile:string){
  const {base:c,near:n}=art;
  const shape:Profile=[[1,.02],[.85,.073],[.56,.23],[.47,.46],[.37,.57],[.31,.68],[.11,.91],[.04,1]];
  const point=(i:number,j:number):Point=>{
    const [width,lift]=shape[j],a=pi*(i+.5)/6;
    return [x+r*width*Math.sin(a),y+h*lift,z+r*width*Math.cos(a)];
  };
  for(let i=0;i<12;i++) {
    for(let j=1;j<shape.length;j++){
      c.panel(j===5?brass:tile,j===5?0:TILE,point(i,j-1),point(i+1,j-1),point(i+1,j),point(i,j));
      if(i%3===0)n.beam(ink,point(i,j-1),point(i,j),r*.022);
    }
    c.beam(ink,point(i,0),point(i+1,0),r*.071);
    c.panel(oak,WOOD,point(i,0),point(i+1,0),[x,y,z]);
  }
  c.jewel(trim,x,y+h+.14,z,r*.087,r*.121,r*.087);
}

function bakery(c:Craft,n:Craft,f:Facade,b:TownHouse) {
  const x=b.x,z=b.z+b.d/2;
  c.box(ink,x,.49,z+1.24,8.75,.98,1.14,WOOD);
  c.box('#c0824e',x,.995,z+1.24,8.96,.16,1.31,WOOD);
  for(let k=-3;k<=3;k++){
    const p=x+k*1.19,v=1.31+(k%2)*.04;
    c.jewel(k%3?'#e99a46':'#bd5137',p,v,z+1.24,.683,.407,.563);
    for(let j=-1;j<=1;j++)n.box('#ffe6ab',p+j*.244,v+.295,z+1.23,.071,.047,.424,0,.5*j,-.32);
  }
  for(const l of [-1,0,1])f.diamond(n,l?trim:cream,l*2.6,.52,.58,.52,1.83);
  f.paint(c,oak,0,5.3,7,.92,.24);
  for(let i=0;i<10;i++) {
    const a=pi*(i+.18)/10,b=pi*(i+.83)/10;
    const point=(angle:number,d:number)=>f.point(Math.cos(angle)*d,5.02+Math.sin(angle)*d*.58,.332);
    n.panel(i%2?trim:cream,LAMP,point(a,1.06),point(b,1.06),point(b,1.61),point(a,1.61));
  }
}

// Keep the outer corner arrises and both short returns. The pavement and
// projecting cornice enclose the ends of these posts.
function cornerPosts(c:Craft,b:TownHouse) {
  for(const s of sides)for(const end of sides){
    const x=b.x+s*b.w*.495,z=b.z+end*b.d*.495;
    const upright=(a:number,d:number,u:number,v:number)=>{
      const at=(px:number,pz:number,y:number):Point=>[x+s*px,y,z+end*pz];
      c.panel(oak,WOOD,at(a,d,0),at(u,v,0),at(u,v,b.h),at(a,d,b.h));
    };
    upright(-.21,.21,.21,.21);
    upright(.21,.21,.21,-.21);
    upright(.21,-.21,b.w*.005,-.21);
    upright(-.21,.21,-.21,b.d*.005);
  }
}

// Deep paired shutters over the back workbench. The sloping leaves have
// different highlights as one walks past them. A fanlight sits above.
function workWindow(f:Facade,b:TownHouse,run:number) {
  const {base:c,near:n}=f.art;
  const half=Math.min(1.49,run*.082);
  const glass=b.roof==='mill'||b.roof==='cross'?'#83bcb9':'#f8c383';
  f.paint(c,ink,0,2.344,2*half+.226,2.262,.091);
  f.paint(c,glass,0,3.163,2*half,.397,.115,LAMP);
  const rim=half+.113;
  n.panel(oak,WOOD,f.point(-rim,3.475,0),f.point(rim,3.475,0),
    f.point(rim,3.475,.091),f.point(-rim,3.475,.091));
  n.panel(ink,WOOD,f.point(-half,2.849,.213),f.point(half,2.849,.213),
    f.point(half,2.943,.091),f.point(-half,2.943,.091));
  for(const s of sides) {
    const p=(t:number,y:number)=>f.point(s*(.027+t*(half-.027)),y,.213-t*.102);
    c.panel(b.accent,WOOD,p(0,1.331),p(1,1.331),p(1,2.849),p(0,2.849));
    const inset=(t:number,y:number)=>f.point(s*(.027+t*(half-.027)),y,.22-t*.102);
    n.panel(oak,WOOD,inset(.092,1.495),inset(.89,1.495),inset(.89,2.683),inset(.092,2.683));
    const brace=(t:number,y:number)=>f.point(s*(.027+t*(half-.027)),y,.226-t*.102);
    n.panel(ink,WOOD,brace(.092,1.494),brace(.092,1.681),brace(.89,2.691),brace(.89,2.502));
    f.ribbon(n,ink,0,2.924,s*half*.706,3.419,.079,.131);
    f.diamond(n,trim,s*.134,2.087,.142,.246,.234);
    n.panel(oak,WOOD,f.point(s*(half+.113),1.213,0),f.point(s*(half+.113),1.213,.091),
      f.point(s*(half+.113),3.475,.091),f.point(s*(half+.113),3.475,0));
  }
  const lip=(s:number,d:number,y:number)=>f.point(s*(half+.17),y,d);
  n.panel(brass,0,lip(-1,.025,1.323),lip(1,.025,1.323),lip(1,.28,1.305),lip(-1,.28,1.305));
  f.paint(n,oak,0,1.252,2*half+.34,.106,.28);
}

function lowerFrame(f:Facade,b:TownHouse,run:number,front:boolean,back:boolean) {
  const {base:c,near:n}=f.art;
  if(front&&b.roof==='oven')return;
  // Place studs between the casements and the door, never over a shutter.
  const axis=run*(front ? .167 : .12);
  if(back) {
    workWindow(f,b,run);
    // An outer pair supports the overhang beyond the back casements.
    for(const side of sides) {
      const u=side*(run*.36+.32);
      f.paint(c,oak,u,2.42,.212,3.204,.112);
      f.ribbon(n,oak,u+side*.054,2.942,side*(run*.5-.161),3.91,.153,.102);
      f.ribbon(n,b.accent,u+side*.054,1.051,side*(run*.5-.161),1.902,.159,.107);
    }
  }
  for(const s of sides){
    const u=axis*s;
    const p=(side:number,y:number,d:number)=>f.point(u+side*.142,y,d);
    f.paint(c,oak,u,2.394,.284,3.224,.163);
    for(const side of sides) {
      c.panel(ink,WOOD,p(side,.79,0),p(side,.79,.163),p(side,4,.163),p(side,4,0));
      f.ribbon(n,oak,u+side*.112,3.484,u+side*Math.min(.94,run*.058),4.021,.136,.108);
    }
    f.paint(n,b.accent,u,1.152,.304,.193,.179);
    f.paint(n,brass,u,1.086,.316,.051,.191,0);
  }
  if(front){
    const width=(run-3.37)/2;
    for(const s of sides)f.paint(c,ink,s*(width*.5+1.53),.901,width,.144,.068);
  }else f.paint(c,ink,0,.924,run-.35,.216,.068);
}

// Oriel, kiln, lintel and truss details depend on the craft of each house.
// The longer elevations have real windows at the back and on both flanks.
export function townhouse(art:StreetArt,b:TownHouse) {
  const {base:c,near:n}=art;
  const {x,z,w,d,h,rise,coat,tile,accent,roof:kind,face}=b;
  const wallY=h*.51;
  c.box(coat,x,wallY,z,w,h*1.02,d);
  c.box('#b38d76',x,.416,z,w+.22,.832,d+.22,STONE);
  for(const y of [4.14,h-.18]) {
    c.box(ink,x,y,z,w+.57,.33,d+.56,WOOD);
    c.box(accent,x,y+.19,z,w+.64,.122,d+.62,WOOD);
  }
  if(h>=10.45)c.box(oak,x,7.42,z,w+.39,.19,d+.48,WOOD);
  cornerPosts(c,b);
  const tall=h>=10.45;
  const levels=tall?[4.8,7.89]:[4.72];
  const paneH=tall?1.95:Math.min(2.74,h-5.21);
  for(let i=0;i<4;i++) {
    const front=i===0,back=i===2;
    const angle=pi*(face<0?1:0)+i*pi/2;
    const run=i%2?d:w,deep=i%2?w:d;
    const f=new Facade(art,x+Math.sin(angle)*deep/2,z+Math.cos(angle)*deep/2,angle);
    const mode=kind==='belfry'||kind==='fan'?'curve':kind==='lean'||kind==='oven'?'slat':'square';
    if(front||back)lowerFrame(f,b,run,front,back);
    if(front){
      const shop=kind==='oven';
      if(shop) {
        f.paint(c,ink,0,2.38,8.86,3.02,.05);
        for(let u=-2;u<=2;u++)f.paint(c,'#ffae55',u*1.68,2.39,1.5,2.73,.127,LAMP);
        bakery(c,n,f,b);
      } else f.door(0,accent,kind==='fan');
      for(const s of sides){
        f.window(s*run*.33,1.12,2,2.47,accent,mode);
        casement(f,s*run*.33,1.12,2,2.47,mode==='curve');
      }
      const width=shop?10.1:Math.min(7.1,w*.45);
      if(kind==='fan'||kind==='lean'||shop) f.awning(width,4.56,accent);
      else {
        f.plank(c,ink,0,4.15,width,.37,1.93,.78);
        f.plank(c,tile,0,4.43,width+.21,.24,2.08,.8,TILE);
        for(const s of sides) {
          const u=s*(width*.5-.42);
          bracket(f,u);
          if(kind==='belfry')porchLight(f,u,1.49);
          // Tuck both lamps between the corbels at the waterwheel.
          if(kind==='mill')porchLight(f,u-s*.54,.925);
        }
      }
    } else for(const s of sides){
      f.window(s*run*.22,1.45,1.67,1.99,accent,back?'square':mode);
      casement(f,s*run*.22,1.45,1.67,1.99,!back&&mode==='curve');
    }
    const count=run>16.65?4:3;
    for(let j=0;j<count;j++) {
      const u=run*((j+.5)/count-.5);
      if(j!==count-1) {
        const axis=u+run*.5/count;
        const arm=Math.min(1.17,run*.5/count-1.04);
        f.paint(c,oak,axis,(h+4.27)/2,.22,h-4,.137);
        for(const s of sides){
          const a=axis+s*.11;
          c.panel(ink,WOOD,f.point(a,4.135,0),f.point(a,4.135,.137),f.point(a,h+.135,.137),f.point(a,h+.135,0));
          f.ribbon(n,oak,axis,h-1.63,axis+s*arm,h-.17,.156,.072);
        }
      }
      for(const [index,y] of levels.entries()){
        f.window(u,y,1.78,paneH,accent,mode,front&&index===0&&(j===0||j===count-1));
        if(front)casement(f,u,y,1.78,paneH,mode==='curve');
      }
    }
    if((kind==='cross'||kind==='belfry')&&front) {
      f.plank(c,oak,0,4.58,w*.79,.28,1.92,.79);
      for(const y of [4.76,5.57])f.plank(c,accent,0,y,w*.79,.149,.13,1.71);
      for(let j=-5;j<=5;j++)f.plank(n,ink,w*.077*j,5.16,.116,.91,.114,1.71);
    }
  }
  const upper=new Facade(art,x,z+face*(d/2+.62),face===1?0:pi);
  if(kind==='belfry'){
    const r=Math.min(w,d)*.137;
    roof(art,x,z,h,w+.98,d+.98,rise*.67,tile,'hip');
    c.column(accent,x,h+rise*.646,z,r,rise*.433,STONE);
    bellChamber(art,b,r);
    tileTurret(art,x,z,h+rise*.85,r*1.5,rise*.30,tile);
  } else houseRoof(art,b);
  if(kind==='cross'||kind==='fan'||kind==='gambrel') {
    upper.disc(c,ink,0,h+rise*.34,1.18,1.18,0);
    upper.disc(c,lamp,0,h+rise*.34,.91,.91,.035,LAMP);
    for(const s of sides)upper.ribbon(n,accent,-.71,h+rise*.34+s*.71,.71,h+rise*.34-s*.71,.138,.078);
    upper.diamond(n,trim,0,h+rise*.34,.52,.52,.11);
  }
  const chimney=x+(kind==='lean'?.14:.29)*w;
  const rear=z-face*.183*d;
  c.box('#b36750',chimney,h+rise/2,rear,1.42,rise+1.95,1.53,STONE);
  for(const j of [0,1])c.box(j===0?ink:accent,chimney,h+rise+.67+j*.39,rear,1.7,.24,1.8,STONE);
  if(kind==='oven') {
    const f=new Facade(art,x,z+face*d*.427,face===1?0:pi);
    for(const side of sides) {
      f.plank(c,coat,side*4.3,h+rise*.29,3.56,3.52,3.1,-.123,STONE);
      f.plank(c,jade,side*4.3,h+rise*.59,4.43,.48,3.63,-.094,TILE);
      const g=new Facade(art,x+side*4.3,f.z+1.45,0);
      g.window(0,h+.746,2.13,2.51,navy,'curve');
    }
  }
  houseTrade(art,b,upper);
}
