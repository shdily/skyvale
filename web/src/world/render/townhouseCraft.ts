import { cream, ink, lamp, oak, trim, FABRIC, LAMP, TILE, WOOD, type Point } from './marketCraft';
import { brass, Facade, pi, sides, type StreetArt } from './townDetail';
import type { TownHouse } from './townPlan';

type Profile = readonly (readonly [number,number])[];
const gambrel:Profile=[[0,1],[.68,.78],[1,0]];
const fan:Profile=[[0,1],[.28,.91],[.52,.55],[.56,.28],[.81,.076],[1,0]];
const cross:Profile=[[0,1],[.32,.54],[.71,.16],[1,0]];
const lean:Profile=[[0,1],[.54,.49],[1,0]];
const walnut='#623337', cedar='#b86039';

// The tile, fascia and return share their cut line. The free corners turn
// upwards over the last two rafters, independently of the pitch above.
function eave({base:c,near:n}:StreetArt,f:Facade,span:number,y:number,b:TownHouse) {
  const lift=b.roof==='fan'?.48:b.roof==='cross'?.36:.27;
  const mitre=b.roof==='belfry';
  const stops=[-span,-span+1.65,span-1.65,span];
  const lip=(i:number,drop:number,z=.57)=>{
    const end=i===0?-1:i===3?1:0;
    return f.point(stops[i]+(mitre?z*end:0),y+(end?lift:.067)-drop,z);
  };
  const root=(i:number,drop:number)=>f.point(stops[i],y-drop,0);
  for(let i=0;i<3;i++){
    // A turning lip is not planar. Each half needs its own normal.
    c.panel(b.tile,TILE,root(i,0),root(i+1,0),lip(i+1,0));
    c.panel(b.tile,TILE,root(i,0),lip(i+1,0),lip(i,0));
    c.panel(ink,WOOD,lip(i,0),lip(i+1,0),lip(i+1,.205),lip(i,.205));
    c.panel(oak,WOOD,root(i,.205),lip(i,.205),lip(i+1,.205));
    c.panel(oak,WOOD,root(i,.205),lip(i+1,.205),root(i+1,.205));
    n.panel(i===1?brass:trim,0,lip(i,.034,.571),lip(i+1,.034,.571),lip(i+1,.098,.605),lip(i,.098,.605));
  }
  if(mitre)return;
  for(const j of [0,3]){
    c.panel(b.accent,WOOD,root(j,0),lip(j,0),lip(j,.205),root(j,.205));
  }
}

// Gables on the housing lots have a folded bargeboard and a narrow copper
// fillet. A single ridge joins both ends. Station roofs use their own cut.
export function houseRoof(art:StreetArt,b:TownHouse) {
  const {base:c,near:n}=art;
  const {roof:kind,x,z,w,d,h,rise,tile}=b;
  const turn=kind==='mill'||kind==='oven';
  const a=(turn?d:w)*.5+.49, span=(turn?w:d)*.5+.87;
  const ridge=kind==='lean'?-.23*a:0;
  const profile=kind==='fan'?fan:kind==='cross'?cross:kind==='lean'?lean:gambrel;
  const p=(u:number,y:number,v:number):Point=>turn?[x+v,h+y,z+u]:[x+u,h+y,z+v];
  const underside=(u:number,end:number)=>p(u,-.123,end*(span-.32));
  c.panel(walnut,WOOD,underside(-a,-1),underside(a,-1),underside(a,1),underside(-a,1));
  for(const s of sides){
    const high=kind==='lean'&&s<0?.24*rise:0;
    const at=(i:number,end:number,inset=0,drop=0)=>{
      const [t,k]=profile[i];
      return p(ridge+(s*a-ridge)*t,rise*k+t*(.16+high)-drop,end*(span-inset));
    };
    for(let j=1;j<profile.length;j++){
      c.panel(tile,TILE,at(j-1,-1),at(j,-1),at(j,1),at(j-1,1));
      for(const end of sides){
        const prev=at(j-1,end),next=at(j,end);
        const left=at(j-1,end,0,.283),right=at(j,end,0,.283);
        c.panel(oak,WOOD,underside(ridge,end),at(j-1,end,.32),at(j,end,.32));
        c.panel(ink,WOOD,prev,next,right,left);
        c.panel(cedar,WOOD,left,right,at(j,end,.32,.283),at(j-1,end,.32,.283));
        n.panel(brass,0,at(j-1,end,-.014,.071),at(j,end,-.014,.071),
          at(j,end,-.014,.134),at(j-1,end,-.014,.134));
        if(j===profile.length-1)c.panel(oak,WOOD,underside(ridge,end),at(j,end,.32),underside(s*a,end));
      }
      if(profile===gambrel&&j===1)c.beam(ink,at(j,-1),at(j,1),.208);
    }
    const last=profile.length-1;
    c.panel(ink,WOOD,at(last,-1,0,.283),at(last,1,0,.283),at(last,1),at(last,-1));
    if(high)c.panel(tile,TILE,underside(s*a,-1),underside(s*a,1),at(last,1,.32,.283),at(last,-1,.32,.283));
    const edge=p(s*a,0,0);
    eave(art,new Facade(art,edge[0],edge[2],turn?(s<0?pi:0):s*pi/2),span,h+.16+high,b);
  }
  c.beam(ink,p(ridge,rise,-span),p(ridge,rise,span),.33);
  // Fold the copper over the ridge, ending both pitches inside a pair
  // of turned leaf finials. The beam still seals the eaves at distance.
  for(const s of sides){
    n.panel(s>0?brass:trim,0,p(ridge,rise+.237,-span),p(ridge,rise+.237,span),
      p(ridge+s*.149,rise+.159,span),p(ridge+s*.149,rise+.159,-span));
  }
  for(const end of sides) {
    const crown=p(ridge,rise+.671,end*(span+.068)),foot=p(ridge,rise-.069,end*span);
    const edge=(j:number)=>p(ridge+.216*Math.cos(j*pi/3),rise+.248,end*(span+.192*Math.sin(j*pi/3)));
    for(let j=0;j<6;j++) {
      c.panel(j%2?brass:trim,0,edge(j),edge(j+1),crown);
      c.panel(j%2?cedar:'#a05531',0,edge(j+1),edge(j),foot);
    }
  }
}

// Keep the bell chamber above the hip ridge and below the turret skirt.
// On the octagon each frame sits on a flat, not the larger corner radius.
export function bellChamber(art:StreetArt,b:TownHouse,r:number){
  const {base:c,near:n}=art;
  const {x,z,h,w,d,rise}=b;
  for(let i=0;i<4;i++){
    const angle=i*pi/2,run=(i%2?d:w)/2+.49,depth=(i%2?w:d)/2+.49;
    eave(art,new Facade(art,x+Math.sin(angle)*depth,z+Math.cos(angle)*depth,angle),run,h+.125,b);
    const f=new Facade(art,x+Math.sin(angle)*r*.924,z+Math.cos(angle)*r*.924,angle);
    const y=h+rise*.685;
    f.arch(c,ink,0,y,r*.69,.59,.398,.02,WOOD);
    f.arch(n,'#ffb54b',0,y+.06,r*.54,.56,.286,.041,LAMP);
    for(const j of [0,1,2])f.paint(n,walnut,0,y+.16+.185*j,r*.58,.081,.068);
  }
}

// Cut back the glazing behind the jambs. The two folded surfaces meet
// the wall, so the window has a return even when seen along the street.
export function casement(f:Facade,u:number,y:number,w:number,h:number,arched:boolean) {
  const {near:n}=f.art;
  const top=y+h-(arched?w*.41:0);
  for(const s of sides){
    const a=u+s*(w/2-.114),b=u+s*(w/2+.026);
    n.panel(cedar,WOOD,f.point(a,y,.064),f.point(b,y,.198),f.point(b,top,.198),f.point(a,top,.064));
    n.panel(walnut,WOOD,f.point(b,y,.198),f.point(b,y,0),f.point(b,top,0),f.point(b,top,.198));
  }
  if(arched){
    const arch=(j:number,p:number)=>f.point(u+(w/2+p)*Math.cos(j*pi/6),top+(w*.41+p)*Math.sin(j*pi/6),
      p>0?.198:.064);
    const outer=(i:number)=>f.point(u+(w/2+.026)*Math.cos(i*pi/6),top+(w*.41+.026)*Math.sin(i*pi/6),0);
    for(let j=0;j<6;j++){
      n.panel(j===2||j===3?brass:cedar,WOOD,arch(j,-.114),arch(j,.026),arch(j+1,.026),arch(j+1,-.114));
      n.panel(walnut,WOOD,arch(j,.026),outer(j),outer(j+1),arch(j+1,.026));
    }
  } else {
    n.panel(walnut,WOOD,f.point(u-w/2-.026,top,0),f.point(u+w/2+.026,top,0),
      f.point(u+w/2+.026,top,.198),f.point(u-w/2-.026,top,.198));
    n.panel(oak,WOOD,f.point(u-w/2-.026,top,.198),f.point(u+w/2+.026,top,.198),
      f.point(u+w/2-.114,top-.114,.064),f.point(u-w/2+.114,top-.114,.064));
  }
}

// The hood seats in the canopy at 3.965 m. The folded facets turn under
// the ribs above the lane clearance at 3.18 m.
export function porchLight(f:Facade,u:number,depth:number) {
  const n=f.art.near;
  const p=(j:number,y:number,r:number)=>f.point(u+r*Math.sin(j*pi/3),y,depth+r*Math.cos(j*pi/3));
  for(let j=0;j<6;j++){
    n.panel(j%2?'#ee9947':'#ffb949',LAMP,p(j,3.345,.212),p(j+1,3.345,.212),p(j+1,3.511,.31),p(j,3.511,.31));
    n.panel(j%2?lamp:'#ffe29c',LAMP,p(j,3.511,.31),p(j+1,3.511,.31),p(j+1,3.855,.273),p(j,3.855,.273));
    n.panel(brass,0,p(j,3.369,.239),p(j+1,3.369,.239),p(j,3.226,0));
    n.panel(j%2?ink:walnut,WOOD,p(j,3.804,.357),p(j+1,3.804,.357),p(j,3.996,0));
    n.panel('#a1552d',0,p(j-.044,3.51,.312),p(j+.044,3.51,.312),
      p(j+.044,3.851,.281),p(j-.044,3.851,.281));
  }
}

// The concave corbel is cut from both cheeks with an exposed end grain.
export function bracket(f:Facade,u:number) {
  const n=f.art.near;
  const path:Profile=[[-.014,3.28],[.36,3.58],[.76,3.79],[1.12,3.86],[1.12,3.99],[-.014,3.99]];
  const point=(j:number,side:number)=>f.point(u+side*.092,path[j][1],path[j][0]);
  for(let j=0;j<4;j++){
    n.panel(cedar,WOOD,point(j,-1),point(j+1,-1),point(j+1,1),point(j,1));
    for(const s of sides)n.panel(walnut,WOOD,point(j,s),point(j+1,s),point(5,s));
  }
}

// Tools, drying cloths and glazing are built in the front wall's local frame.
export function houseTrade(art:StreetArt,b:TownHouse,front:Facade) {
  const {base:c,near:n}=art;
  const {roof:kind,h,rise,w,accent}=b;
  const y=h+rise*.34;
  if(kind==='fan'){
    for(let j=0;j<8;j++){
      const t=(j+.5)*pi/4;
      front.ribbon(n,brass,.19*Math.cos(t),y+.19*Math.sin(t),.909*Math.cos(t),y+.909*Math.sin(t),.068,.12,0);
    }
  } else if(kind==='gambrel'){
    for(const side of sides){
      const u=side*1.73;
      front.plank(c,walnut,u,y,.834,1.673,.222,.026);
      for(const j of [-2,-1,0,1,2])front.paint(n,accent,u,y+.287*j,.712,.211,.156);
      front.ribbon(n,brass,u-.336,y-.76,u+.336,y+.76,.074,.181,0);
    }
  } else if(kind==='lean'){
    front.plank(c,ink,0,h+1.61,3.064,.131,.46,.09);
    for(let j=-1;j<=1;j++){
      const u=j*.73,bottom=h+.32+.078*j;
      const p=(x:number,v:number,z:number)=>front.point(u+x,v,z);
      const dye=j?accent:'#367b80';
      c.panel(dye,FABRIC,p(-.324,h+1.61,.312),p(.324,h+1.61,.312),p(.31,bottom,.267),p(-.31,bottom,.267));
      front.paint(n,cream,u,bottom+.092,.615,.052,.296,FABRIC);
      front.diamond(n,j?brass:cream,u,h+.97,.41,.74,.335,FABRIC);
    }
  } else if(kind==='cross'){
    const span=w*.077;
    for(let j=-5;j<5;j++){
      front.ribbon(n,oak,(j+.06)*span,4.81,(j+.94)*span,5.49,.104,1.127);
      front.ribbon(n,cedar,(j+.94)*span,4.81,(j+.06)*span,5.49,.104,1.145);
    }
  } else if(kind==='oven'){
    for(let j=-2;j<=2;j++){
      const u=j*1.68;
      front.paint(n,walnut,u,2.99,1.55,.154,-.455);
      front.diamond(n,trim,u,3.389,.347,.41,-.424,0);
    }
  } else if(kind==='mill'){
    const u=w*.328;
    front.banner(u,h-1,2.19,5.9,'#317984',.56);
    for(const s of sides){
      const x=u+s*.886;
      n.beam(cedar,front.point(x,h-1.69,-.578),front.point(x,h-1,.555),.114);
      for(let j=0;j<4;j++){
        const y=h-4.652+j*.298;
        front.ribbon(n,trim,u,y,u+s*.312,y+.256,.134,.694,FABRIC);
      }
    }
  }
}
