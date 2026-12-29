import { Craft, FABRIC, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { archHeight } from './highCastleLayout';
import {
  amber, archway, biscuit, blue, chalk, copper, dome, frame, gold, ice, ink, lancet, lantern,
  lathe, medallion, oak, pave, pennon, pi, polar, rose, sea, shadow, stone, tau, terminal, type Ward,
} from './royalCraft';
import {
  ACADEMY, BOTH, LIBRARY_ROWS, ORRERY_R, PAVILION_POSTS, PERGOLAS, READING_DESKS,
  ROYAL_PAVING, SANCTUM, hallPortal, type Hall,
} from './royalParcels';

function lightwheel(c:Craft,x:number,y:number,z:number,r:number,face:number,reverse=false){
  const p=frame(x,z,face);
  const at=(i:number,k:number,d:number)=>p((reverse?-1:1)*k*r*Math.sin(tau*i/12),y+k*r*Math.cos(tau*i/12),d);
  for(let i=0;i<12;i++){
    c.panel(ink,0,at(i,.01,0),at(i,1,0),at(i+1,1,0),at(i+1,.01,0));
    c.panel(gold,0,at(i,.9,.06),at(i,1,.06),at(i+1,1,.06),at(i+1,.9,.06));
    c.panel([ice,amber,rose,blue][i%4],LAMP,at(i,.15,.069),at(i-.43,.6,.069),at(i,.866,.069),at(i+.43,.6,.069));
    c.panel(amber,LAMP,at(i,.18,.09),at(i+1,.18,.09),p(0,y,.09));
  }
}

function book(c:Craft,x:number,y:number,z:number,size:number,a=0){
  const p=frame(x,z,a);
  for(const s of BOTH) {
    const page=(u:number,v:number,lift=0)=>p(u*s*size,y+size*(.38*u+lift),size*v);
    c.panel(oak,WOOD,page(0,-.77),page(1,-.77),page(1,.77),page(0,.77));
    c.panel(chalk,0,page(0,-.67,.06),page(.87,-.67,.062),page(.87,.67,.061),page(0,.67,.06));
    for(let i=0;i<5;i++){
      const t=i*.22-.49;
      c.panel(i===0?copper:shadow,0,page(.13,t,.076),page(.69,t,.076),page(.69,t+.06,.076),page(.13,t+.06,.076));
    }
  }
}

// The west/east wing windows already have coloured panes. Build a sloping
// reveal around their actual lancet profile, with alternating arch stones.
function reveal(c:Craft,p:ReturnType<typeof frame>,u:number,r:number,h:number) {
  const spring=3.1+.68*h;
  const edge=(t:number,outer:boolean,depth=outer?-.008:.185)=>{
    const rise=.32*h+(outer?.49:0);
    return p(u+t*(r+(outer?.49:0)),spring+rise*archHeight(t),depth);
  };
  for(const s of BOTH){
    const foot=(outer:boolean)=>p(u+s*(r+(outer?.49:0)),2.99,outer?-.008:.185);
    c.panel(chalk,STONE,foot(false),foot(true),edge(s,true),edge(s,false));
    c.panel(biscuit,STONE,foot(false),edge(s,false),p(u+s*r,spring),p(u+s*r,2.99));
  }
  for(let i=-4;i<4;i++){
    const a=i/4,b=(i+1)/4;
    c.panel(i%2?chalk:stone,STONE,edge(a,false),edge(b,false),edge(b,true),edge(a,true));
    c.panel(biscuit,STONE,edge(a,false),edge(b,false),edge(b,false,0),edge(a,false,0));
  }
}

// A folded water table, tapered masonry piers and lap joints all sit inside
// the existing wall clearance. Sills on the wings spring from the older
// projecting plinth. The narrower rear wall has its own stepped foundation.
function libraryBays(c:Craft,hall:Hall,side:number) {
  const {x,z,w,d,h}=hall,back=side===0;
  const p=back?frame(x,z-d/2-.65,pi):frame(x+side*(w/2+.6),z,side*pi/2);
  const span=(back?w:d)/2-1.5;
  const ledge=(color:string,y:number,v:number,Y:number,V:number,k=STONE)=>{
    c.panel(color,k,p(-span,y,v),p(span,y,v),p(span,Y,V),p(-span,Y,V));
  };
  if(back){
    ledge(shadow,.01,.219,.67,.219);
    ledge(biscuit,.67,.219,1.91,.138);
  }
  ledge(chalk,back?1.91:2,back?.138:.225,2.15,.108);
  ledge(hall.tint,2.15,.108,2.66,.108,0);
  ledge(gold,2.66,.108,2.76,.234,0);
  ledge(stone,2.76,.234,2.94,.234);
  ledge(chalk,2.94,.234,3.05,0);
  ledge(ink,h-2.04,.008,h-1.57,.149,0);
  ledge(sea,h-1.57,.149,h-1.31,.149,0);
  ledge(gold,h-1.31,.149,h-1.14,.243,0);
  for(const s of BOTH)for(const delta of back?[6.34,14.73]:[d*.145,d*.417]){
    const u=s*delta,depth=back?.263:.407;
    const half=(sign:number,y:number,r:number,v:number)=>p(u+sign*r,y,v);
    const step=(y:number,Y:number,r:number,R:number,v:number,V:number,color:string,k=STONE)=>{
      for(const t of BOTH){
        const a=half(t,y,r,v),b=half(t,Y,R,V);
        c.panel(biscuit,STONE,a,b,half(t,Y,R+.42*V,0),half(t,y,r+.42*v,0));
      }
      c.panel(color,k,half(-1,y,r,v),half(1,y,r,v),half(1,Y,R,V),half(-1,Y,R,V));
    };
    step(.08,3.24,.879,.768,depth,depth,biscuit);
    step(3.24,3.59,.768,.544,depth,depth*.76,chalk);
    step(3.59,h-3.18,.544,.464,depth*.76,depth*.76,stone);
    step(h-3.18,h-2.48,.464,.855,depth*.76,depth,chalk);
    step(h-2.48,h-1.17,.855,.855,depth,depth,hall.cap,0);
    const crest=(a:number,b:number)=>p(u+a,h-1.84+b,depth+.012);
    c.panel(gold,0,crest(-.533,0),crest(0,-.508),crest(.533,0),crest(0,.508));
    c.panel(hall.tint,0,p(u-.207,4,depth*.76+.016),p(u+.207,4,depth*.76+.016),
      p(u+.12,h-4.18,depth*.76+.016),p(u-.12,h-4.18,depth*.76+.016));
  }
  if(!back){
    for(const u of [-d*.29,0,d*.29]){
      reveal(c,p,u,2,h*.66);
      // Continue each jamb below the glazed sill into a battered footing.
      for(const s of BOTH){
        const foot=(t:number,top:boolean,inset=false)=>p(u+s*2.13+t*(top?.269:.391),
          top?2.987:.064,inset?.094:top?.289:.377);
        c.panel(stone,STONE,foot(-1,false),foot(1,false),foot(1,true),foot(-1,true));
        for(const t of BOTH)c.panel(biscuit,STONE,foot(t,false,true),foot(t,false),foot(t,true),foot(t,true,true));
      }
    }
    return;
  }
  // Echo the interior wheel on the outer face, with a recessed glass field
  // and two tall companion windows.
  lightwheel(c,...p(0,9.52,.021),5.42,pi);
  for(const s of BOTH){
    const u=s*10.53;
    lancet(c,...p(u,3.1),pi,4.86,h*.66,s<0?amber:ice,false);
    reveal(c,p,u,2.43,h*.66);
    c.panel(gold,0,p(u-.123,3.09,.097),p(u+.123,3.09,.097),p(u+.123,12.41,.097),p(u-.123,12.41,.097));
    for(const y of [6.63,10.37])
      c.panel(ink,0,p(u-2.13,y,.118),p(u+2.13,y,.118),p(u+2.13,y+.173,.118),p(u-2.13,y+.173,.118));
  }
}

function archive({body:c,detail:f,compact}:Ward) {
  const {x,z}=ACADEMY, palette=[blue,sea,rose,'#db8049','#95568c','#a87c40'];
  for(const s of BOTH)for(const [i,v] of LIBRARY_ROWS.entries()){
    const u=x+s*18.16,front=u-s*.92;
    c.box(oak,u,5,v,1.77,9.9,8.21,WOOD);
    const shelves=compact?6:8;
    for(let j=0;j<shelves;j++){
      const y=.82+j*8.61/shelves;
      c.box(copper,front,y,v,.46,.18,8.81,WOOD);
      const row=compact?12:19;
      const width=8.1/row;
      for(let k=0;k<row;k++){
        const kind=(k*13+i*7+j*17+Math.floor(k*.37))%palette.length;
        const l=v+(k-row/2)*width,u0=front-.153*s,h=y+(.61+.089*(kind%4))*8.61/shelves;
        f.panel(palette[kind],0,[u0,y+.09,l],[u0,y+.09,l+width*.93],[u0,h,l+width*.93],[u0,h,l]);
        if(!compact||k%3===1){
          const q=u0-.013*s;
          f.panel(gold,0,[q,h-.14,l],[q,h-.14,l+width*.93],[q,h-.09,l+width*.93],[q,h-.09,l]);
        }
      }
    }
    for(const end of BOTH)c.box(oak,front,5,v+end*4.29,.42,10,.28,WOOD);
  }
  for(const [u,v] of READING_DESKS){
    f.box(oak,u,1.19,v,3.42,.23,1.95,WOOD);
    f.box(gold,u,1.02,v,3.22,.1,1.81);
    for(const s of BOTH)f.box(oak,u+s*1.33,.66,v,.23,1.02,1.62,WOOD);
    book(f,u,1.34,v,.8,.12);
    lantern(f,u+1.17,1.77,v-.21,.61);
    c.box(shadow,u,.53,v+1.17,2.53,.8,.48,WOOD);
  }
  c.box(oak,x,1.04,-79,5.17,1.8,2.63,WOOD);
  book(c,x,2,-79,1.35);
  lightwheel(c,x,10,z-16.61,5.42,0);
  for(const s of BOTH)lancet(c,x+s*8.36,4,z-16.6,0,3.21,9.3,ice,true);
  const p=frame(x,z+18.33,0);
  for(const s of BOTH){
    // Raised gilt book over the doorway, bound in the academy's teal livery.
    const cover=(u:number,v:number,d:number)=>p(s*u,13.58+.21*u+v,d);
    c.panel(sea,0,cover(0,-1.87,0),cover(3.3,-1.87,0),cover(3.3,1.78,0),cover(0,1.78,0));
    c.panel(chalk,LAMP,cover(.26,-1.57,.02),cover(2.99,-1.57,.02),cover(2.99,1.49,.02),cover(.26,1.49,.02));
    for(let j=-2;j<3;j++){
      const y=j*.42;
      f.panel(copper,0,cover(.57,y,.055),cover(2.64,y,.055),cover(2.63,y+.14,.055),cover(.57,y+.14,.055));
    }
  }
}

// Both sides of the north wall see the same twelve petals and four lancets.
// The cames and stone returns sit in the street-detail batch. The coloured
// windows are part of the hall itself and remain lit beyond that batch's reach.
const chapelRose=6.73, chapelLights=[9.42,13.22] as const;
const chapelSill=3.21, chapelWidth=2.93, chapelHeight=13.6;
type NorthFrame=ReturnType<typeof frame>;

function roseMoulding(c:Craft,p:NorthFrame){
  const at=(i:number,r:number,d:number)=>p(r*Math.sin(tau*i/24),12+r*Math.cos(tau*i/24),d);
  for(let i=0;i<24;i++){
    const course=(r:number,d:number,R:number,D:number,color:string,kind=0)=>
      c.panel(color,kind,at(i,r,d),at(i+1,r,d),at(i+1,R,D),at(i,R,D));
    // The dark polygon behind the wheel has twelve sides. The bevel
    // overlaps its inscribed circle so no bare wall shows at the seams.
    course(6.28,.014,6.39,.111,ink);
    course(6.39,.111,6.54,.20,ink);
    course(6.54,.20,6.62,.234,gold);
    course(6.62,.234,7.04,.187,i%2?stone:chalk,STONE);
    course(7.04,.187,7.19,.228,i%2?copper:gold);
    course(7.19,.228,7.41,-.009,biscuit,STONE);
    course(1.13,.13,1.30,.156,gold);
    course(1.30,.156,1.47,.033,ink);
    if(i%2===0){
      const a=i+1;
      for(const s of BOTH){
        c.panel(s===1?gold:copper,0,at(a,.99,.161),at(a+s*.18,1.41,.04),
          at(a+s*.071,6.52,.074),at(a,6.53,.178));
        c.panel(chalk,STONE,at(i,6.04,.082),at(i+s*.16,6.31,.103),
          at(i+s*.166,6.61,.207),at(i,6.85,.246));
      }
    }
  }
}

function chapelLancet({body:c,detail:f}:Ward,p:NorthFrame,u:number,tint:string){
  const half=chapelWidth/2,h=chapelHeight,y=chapelSill,spring=y+h*.68;
  const at=(x:number,Y:number,d:number)=>p(u+x,Y,d);
  const glass=half*.81;
  c.panel(tint,LAMP,at(-glass,y+.2,.036),at(glass,y+.2,.036),at(glass,spring,.036),at(-glass,spring,.036));
  // A recessed pane, dark leading and splayed limestone jambs. Match
  // the eight spans of the interior glass, even in the compact profile.
  const tip=(t:number,r:number,offset:number,d:number)=>at(t*r,spring+(h*.32+offset)*archHeight(t),d);
  for(let i=0;i<8;i++){
    const t=i*.25-1,b=t+.25;
    const course=(r:number,offset:number,d:number,R:number,other:number,D:number,col:string,kind:number)=>
      c.panel(col,kind,tip(t,r,offset,d),tip(b,r,offset,d),tip(b,R,other,D),tip(t,R,other,D));
    c.panel(tint,LAMP,at(0,spring,.036),tip(b,glass,-.2,.036),tip(t,glass,-.2,.036));
    course(glass,-.2,.036,half,0,.143,ink,0);
    course(half,0,.143,half+.092,.094,.199,gold,0);
    course(half+.092,.094,.199,half+.36,.44,-.008,i%2?stone:chalk,STONE);
  }
  for(const s of BOTH){
    const jamb=(r:number,d:number,R:number,D:number,color:string,k:number)=>
      c.panel(color,k,at(s*r,y+.2,d),at(s*R,y+.2,D),at(s*R,spring,D),at(s*r,spring,d));
    jamb(glass,.036,half,.143,ink,0);
    jamb(half,.143,half+.092,.199,gold,0);
    jamb(half+.092,.199,half+.36,-.008,chalk,STONE);
    f.panel(gold,0,at(0,y+.2,.074),at(.137*s,y+.2,.051),
      at(.137*s,y+h*.69,.051),at(0,y+h*.78,.074));
    f.panel(ink,0,at(0,y+h*.75,.098),at(1.07*s,y+h*.54,.098),
      at(1.07*s,y+h*.57,.098),at(0,y+h*.78,.098));
  }
  for(const v of [.19,.37,.57]){
    const s=y+h*v;
    f.panel(ink,0,at(-glass,s,.085),at(glass,s,.085),at(glass,s+.138,.085),at(-glass,s+.138,.085));
  }
  f.panel(chalk,LAMP,at(0,y+h*.65,.11),at(.31,y+h*.52,.11),at(0,y+h*.39,.11),at(-.31,y+h*.52,.11));
  const sill=(Y:number,d:number,H:number,D:number,tone:string,k:number)=>
    c.panel(tone,k,at(-1.87,Y,d),at(1.87,Y,d),at(1.87,H,D),at(-1.87,H,D));
  sill(y-.11,-.006,y+.01,.239,biscuit,STONE);
  sill(y+.01,.239,y+.204,.239,chalk,STONE);
  sill(y+.204,.239,y+.227,-.007,shadow,STONE);
  for(const s of BOTH){
    const edge=(b:number,v:number)=>at(s*1.87,y+b,v);
    c.panel(biscuit,STONE,edge(-.11,-.006),edge(.01,.239),edge(.204,.239),edge(.227,-.007));
  }
}

function chapelBack(ward:Ward) {
  const {x,z,w,d,h}=SANCTUM;
  const {body:c,detail:f}=ward,back=z-d/2-.65;
  const p=frame(x,back,pi);
  lightwheel(c,x,12,back-.018,chapelRose,pi,true);
  roseMoulding(f,p);
  for(const s of BOTH){
    for(const u of chapelLights)chapelLancet(ward,p,u*s,u>12?rose:ice);
    // Battered corner piers stop before the octagonal turrets. No
    // projection exceeds the 28 cm reserved by the rear wall collider.
    const a=(u:number,y:number,v:number)=>p(s*16.64+u,y,v);
    const pier=(y:number,r:number,v:number,Y:number,R:number,V:number,col:string,k=STONE)=>{
      f.panel(col,k,a(-r,y,v),a(r,y,v),a(R,Y,V),a(-R,Y,V));
      for(const t of BOTH)f.panel(biscuit,STONE,a(t*r,y,v),a(t*R,Y,V),a(t*(R+.11),Y,-.01),a(t*(r+.11),y,-.01));
    };
    pier(.06,1.15,.267,3.24,1.06,.257,biscuit);
    pier(3.24,1.06,.257,3.86,.72,.183,chalk);
    pier(3.86,.72,.183,17.65,.58,.154,stone);
    pier(17.65,.58,.154,18.62,.95,.24,chalk);
    pier(18.62,.95,.24,h-1.01,.84,.22,ink,0);
    f.panel(rose,0,a(-.335,3.89,.199),a(.335,3.89,.199),a(.22,17.61,.17),a(-.22,17.61,.17));
    f.panel(gold,0,a(0,4.68,.216),a(.205,5.36,.216),a(0,14.8,.204),a(-.205,5.36,.216));
    // A folded diamond crowns each pair of windows, pointing at the
    // gap between their two keystones.
    const k=(u:number,y:number,d:number)=>p(s*11.32+u,y,d);
    for(const t of BOTH){
      f.panel(t>0?biscuit:stone,STONE,k(0,16.074,-.01),k(t*1.99,18.63,-.01),
        k(t*1.43,18.63,.175),k(0,16.78,.175));
      f.panel(chalk,STONE,k(t*1.99,18.63,-.01),k(0,20.52,-.01),k(0,20.14,.175),k(t*1.43,18.63,.175));
      f.panel(t>0?blue:ink,0,k(0,16.78,.175),k(t*1.43,18.63,.175),k(0,20.14,.175));
      f.panel(t>0?gold:copper,0,k(0,17.08,.169),k(t*.58,18.63,.169),k(0,18.63,.239));
      f.panel(t>0?copper:gold,0,k(t*.58,18.63,.169),k(0,19.61,.169),k(0,18.63,.239));
    }
  }

  const span=w/2-1.09;
  const band=(y:number,v:number,Y:number,V:number,col:string,k=STONE)=>
    f.panel(col,k,p(-span,y,v),p(span,y,v),p(span,Y,V),p(-span,Y,V));
  band(.063,.23,.62,.222,shadow);
  band(.62,.222,.94,.108,biscuit);
  band(.94,.108,1.06,.173,chalk);
  band(1.06,.173,1.25,.082,copper,0);
  band(1.25,.082,2.49,.082,ink,0);
  band(2.49,.082,2.64,.148,gold,0);
  band(2.64,.148,2.79,.108,chalk);
  band(2.79,.108,3.16,-.009,stone);
  band(h-2.59,-.009,h-2.14,.148,biscuit);
  band(h-2.14,.148,h-1.52,.148,ink,0);
  band(h-1.52,.148,h-1.12,.227,gold,0);
  band(h-1.12,.227,h-.97,.221,chalk);
  // Folded star inlays in the low frieze repeat the wheel at eye height.
  for(const u of [-13.22,-9.42,-5.62,-2.84,0,2.84,5.62,9.42,13.22]){
    const wide=Math.abs(u)>7;
    const at=(i:number,r:number,v:number)=>p(u+(wide?1.96:1.56)*r*Math.sin(i*pi/4),1.87+r*Math.cos(i*pi/4),v);
    for(let i=0;i<8;i++){
      const inner=wide ? .321 : .21;
      const r=i%2 ? inner : .565,R=i%2 ? .565 : inner;
      f.panel(i%2?gold:copper,0,at(i,r,.12),at(i+1,R,.12),at(0,0,.202));
      f.panel(wide?rose:sea,0,at(i,r,.12),at(i+1,R,.12),at(i+1,.61,.067));
      f.panel(wide?rose:sea,0,at(i,r,.12),at(i+1,.61,.067),at(i,.61,.067));
    }
  }
}

function chapel({body:c,detail:f}:Ward){
  const {x,z}=SANCTUM;
  lightwheel(c,x,12,z-14.14,chapelRose,0);
  lightwheel(c,x,18.96,z+15.79,3.04,0);
  for(const s of BOTH){
    for(const u of chapelLights)lancet(c,x+s*u,chapelSill,z-14.19,0,chapelWidth,chapelHeight,u>12?rose:ice,true);
    for(const u of [6.7,10.9])pennon(f,s*u,19,z+14.1,2.58,10.33,pi,rose);
    for(let j=0;j<3;j++){
      const u=s*(2.69+.94*j);
      lathe(c,u,-110,8,[[.6,.17],[.48,2.71],[.73,3.16]],gold);
      c.jewel(amber,u,3.88,-110,.62,1.31,.62,LAMP);
    }
  }
  c.box(chalk,0,.94,-110,9.72,1.66,3.27,STONE);
  c.box(gold,0,1.82,-110,10,.23,3.48);
  c.jewel(ice,0,3.3,-110,1.37,1.96,1.37,LAMP);
  c.box(gold,0,21.08,z,.15,8.97,.15);
}
export function celestial(c:Craft){
  const radius=ORRERY_R;
  c.jewel(amber,0,0,0,2.81,2.81,2.81,LAMP);
  for(let i=0;i<3;i++){
    const r=radius-i*1.55;
    const tilt=(i-1)*.66+.22,turn=i*1.61;
    const p=(a:number,h:number):Point=>{
      const x=r*Math.cos(a),z=r*Math.sin(a)*Math.cos(tilt);
      return [x*Math.cos(turn)+z*Math.sin(turn),h+r*Math.sin(a)*Math.sin(tilt),z*Math.cos(turn)-x*Math.sin(turn)];
    };
    const count=c.compact?20:32;
    for(let j=0;j<count;j++){
      const u=j*tau/count,v=(j+1)*tau/count;
      c.panel(i===1?ice:gold,LAMP,p(u,-.129),p(u,.129),p(v,.129),p(v,-.129));
    }
    c.jewel([ice,'#e991b5','#60d8bb'][i],...p(.86+i,.08),.7,.7,.7,LAMP);
  }
}

export function ceremonialHall(ward:Ward,hall:Hall) {
  const {body:c,detail:f,compact}=ward;
  const {x,z,w,d,h,cap,tint}=hall;
  const gate=hallPortal(hall);
  const outer=w*.5,front=z+d/2,back=z-d/2;
  const chapelHall=hall.name==='sanctum';
  const diameter=chapelHall?25:22;
  const height=chapelHall?28:16;
  const base=ROYAL_PAVING+.021;
  pave(c,x,z,w,d,base,chapelHall?'#a99c9e':'#c9a885',STONE);
  pave(c,x,z+d*.19,6.25,d*.75,base+.006,tint,FABRIC);
  medallion(c,x,base+.014,z,8.13,ink,tint,8);
  archway(ward,gate);
  c.box(stone,x,h/2,back,w,h,1.3,STONE);
  for(const s of BOTH) {
    const side=x+s*outer,offset=(w+gate.span)*.25;
    c.box(stone,x+s*offset,h/2,front,(w-gate.span)*.5,h,1.21,STONE);
    c.box(stone,side,h/2,z,1.2,h,d,STONE);
    c.box(biscuit,side,1,z,1.65,2,d,STONE);
    for(const v of [front,back]){
      const q=x+s*(outer-.2),high=v===front?h+4:h+1.84;
      lathe(c,q,v,8,[[2.76,.02],[2.76,1.4],[2.11,2.26],[2.11,high-.82],[2.42,high]],biscuit,STONE);
      lathe(c,q,v,8,[[2.13,high-3.67],[2.29,high-3.45],[2.16,high-3.23]],gold);
      terminal(c,q,v,high,2.74,v===front?7.67:5.27,blue,8);
    }
    for(let j=0;j<3;j++){
      const u=x+s*(outer-6),v=z+(j-1)*d*.29;
      lathe(c,u,v,8,[[.9,.12],[.9,1.09],[.53,1.58],[.51,h-2.54],[.93,h-.63]],stone,STONE);
      for(const y of [1.21,h-2.19])lathe(f,u,v,8,[[.56,y-.26],[.94,y],[.92,y+.27],[.49,y+.42]],gold);
      const hue=j===1?ice:amber;
      lancet(c,side+.603*s,3.1,v,s*pi/2,4,h*.66,hue,true);
      if(chapelHall)lancet(c,side-.603*s,3.25,v,-s*pi/2,4.7,h*.66,hue,true);
      lantern(f,u,h-3.53,v+1.01,1.44);
      f.beam(gold,[u,h-2.33,v],[u,h-2.62,v+1.04],.15);
      f.beam(gold,[u,h-2.62,v+1.04],[u,h-3.03,v+1.01],.15);
    }
    lancet(c,x+s*offset,3.31,front+.63,0,4.95,h*.67,ice,true);
    pennon(c,x+s*(outer-4.13),h-2.12,front+1.03,2.92,h*.57,0,tint);
    c.box(gold,side,h-1.03,z,2.16,.34,d+.42);
    c.box(chalk,side,h-.48,z,2.68,.7,d+1.03,STONE);
  }
  // Roof slopes meet the rim of a round lantern rather than sealing the dome.
  for(let j=0;j<12;j++){
    const point=(i:number,inside:boolean):Point=>{
      const t=tau*(i+.5)/12;
      const dx=Math.sin(t),dz=Math.cos(t),scale=inside?diameter*.5:
        Math.min((outer+1.72)/Math.abs(dx),(d*.5+1.67)/Math.abs(dz));
      return [x+dx*scale,h+(inside?4.49:.02),z+dz*scale];
    };
    c.panel(j%2?cap:blue,TILE,point(j,false),point(j+1,false),point(j+1,true),point(j,true));
  }
  for(const sign of BOTH) {
    c.box(gold,x,h-.27,z+d*.5*sign,w+1,.41,2.74);
    c.box(chalk,x,h-.79,z+d*.5*sign,w+.52,.55,2.23,STONE);
  }
  const radius=diameter*.5,drumTop=h+7.15;
  lathe(c,x,z,12,[[radius+.21,h+4.08],[radius,h+4.72],[radius,drumTop]],stone,STONE,pi/12);
  for(let j=0;j<12;j++){
    const a=j*pi/6,at=polar(x,h+4.73,z,radius*Math.cos(pi/12)+.015,a);
    lancet(f,...at,a,2.67,2.19,j%2?amber:ice,false);
  }
  dome(ward,x,z,drumTop,radius+.63,height,cap,compact?12:20);
  if(chapelHall){
    chapel(ward);
    chapelBack(ward);
  }
  else {
    archive(ward);
    for(const side of [-1,0,1])libraryBays(ward.detail,hall,side);
  }
}

export function cloisters({body:c,detail:f}:Ward) {
  for(const x of PERGOLAS){
    c.box(shadow,x,7.49,-97,9,.74,28,STONE);
    c.box(gold,x,7.88,-97,9.15,.16,28.14);
    for(const s of BOTH)c.panel(blue,TILE,[x,11,-111],[x,11,-83],[x+s*4.56,7.91,-83],[x+s*4.56,7.91,-111]);
    for(const z of [-111,-83])c.panel(stone,STONE,[x-4.5,7.91,z],[x+4.5,7.91,z],[x,11,z]);
    for(const v of [-89,-97,-105])medallion(f,x,ROYAL_PAVING+.017,v,2.18);
  }
  for(const [x,z] of PAVILION_POSTS) {
    lathe(c,x,z,8,[[.66,.01],[.66,.61],[.36,.87],[.36,5.64],[.66,6.41],[.66,7.38]],stone,STONE);
    lathe(f,x,z,8,[[.38,5.39],[.51,5.61],[.44,5.78]],gold);
  }
}
