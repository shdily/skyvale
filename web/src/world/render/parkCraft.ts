import { ADVENTURE_CAMPS } from './adventureLocations';
import {
  Craft, cream, ink, oak, trim, FABRIC, LAMP, LEAF, STONE, TILE, WATER, WOOD, type Point,
} from './marketCraft';
import type { HeightAt } from './renderedGround';
import type { Footprint, PlaceProp } from './villageTrades';

const cedar='#ae5b36', honey='#d78b4f', larch='#edb66e', bronze='#ad5a2e';
const mint='#76ccb1', jade='#237769', coral='#ee6050', straw='#fbcb61';
const sides=[-1,1] as const, tau=2*Math.PI;
const camp=ADVENTURE_CAMPS['sector-start'];
const origin={x:camp.x-20,z:camp.z+1.3};

// A crescent on the west side of the nursery forecourt. All four fronts
// face the common green. Keep the nursery door and stair centreline open.
export const PET_HOME_SITES=[
  {set:'den',x:origin.x+1.8,z:origin.z-2,yaw:-.19, half:.69,depth:.57,floor:.16,eave:1.14,rise:.604,dye:'#c04441',edge:'#ff9862'},
  {set:'roost',x:origin.x-.7,z:origin.z-2.3,yaw:.27,half:.74,depth:.57,floor:.843,eave:1.864,rise:.591,dye:'#247e88',edge:'#62c6b1'},
  {set:'shelter',x:origin.x-2.2,z:origin.z+1.1,yaw:1.63,half:.991,depth:.756,floor:.14,eave:2.727,rise:.739,dye:'#4a6893',edge:'#8db8c8'},
  {set:'feed',x:origin.x+1.4,z:origin.z+2.38,yaw:Math.PI+.395,half:.769,depth:.346,floor:.09,eave:1.157,rise:.316,dye:'#dd7c30',edge:'#ffd568'},
] as const;
type Site=typeof PET_HOME_SITES[number];

/** Work in each building's own frame. Bake into the same indexed and
 * pigment-packed mesh as the village stalls, even on sloping ground. */
class Frame {
  readonly co:number;
  readonly si:number;
  readonly low:number;
  readonly base:number;
  constructor(readonly c:Craft,readonly site:Site,ground:HeightAt,readonly anchorY:number) {
    const {x,z,half,depth,yaw}=site;
    this.co=Math.cos(yaw); this.si=Math.sin(yaw);
    let low=ground(x,z),high=low;
    for(const i of sides)for(const j of sides){
      const y=ground(x+i*half*this.co+j*depth*this.si,z+j*depth*this.co-i*half*this.si);
      low=Math.min(y,low);high=Math.max(y,high);
    }
    this.low=low-high-.058;
    this.base=high;
  }
  at(u:number,y:number,v:number):Point {
    return [this.site.x-origin.x+this.co*u+this.si*v, this.base-this.anchorY+y,
      this.site.z-origin.z+this.co*v-this.si*u];
  }
  box(color:string,x:number,y:number,z:number,w:number,h:number,d:number,k=WOOD,roll=0) {
    this.c.box(color,...this.at(x,y,z),w,h,d,k,roll,this.site.yaw);
  }
  puff(color:string,x:number,y:number,z:number,w:number,h:number,d:number,k=0,roll=0){
    this.c.puff(color,...this.at(x,y,z),w,h,d,k,roll,this.site.yaw);
  }
  // An inset pin or inlay only needs the convex face above its backing.
  pin(color:string,x:number,y:number,z:number,w:number,h:number,k=0){
    const n=this.c.compact?5:7;
    const at=(i:number):Point=>[x+w*Math.sin(i*tau/n),y+h*Math.cos(i*tau/n),z];
    for(let i=0;i<n;i++)this.panel(color,k,at(i),at(i+1),[x,y,z+Math.min(w,h)*.39]);
  }
  beam(color:string,a:Point,b:Point,w:number,k=WOOD){
    this.c.beam(color,this.at(...a),this.at(...b),w,k);
  }
  panel(color:string,k:number,a:Point,b:Point,d:Point,e?:Point) {
    this.c.panel(color,k,this.at(...a),this.at(...b),this.at(...d),e&&this.at(...e));
  }
  pennant(color:string,a:Point,b:Point,d:Point){
    this.c.pennant(color,this.at(...a),this.at(...b),this.at(...d));
  }
  column(color:string,x:number,y:number,z:number,r:number,h:number,k=WOOD) {
    this.c.column(color,...this.at(x,y,z),r,h,k,0,this.site.yaw+Math.PI/8);
  }
}

function rosette(f:Frame,x:number,y:number,z:number,r:number,dye:string) {
  const n=f.c.compact?5:7;
  for(let i=0;i<n;i++) {
    const petal=(t:number,u:number,v:number):Point=>
      [x+r*u*Math.cos(t),y+r*(.77*u*Math.sin(t)+.64*v),z+r*(.77*v-.64*u*Math.sin(t))];
    const a=i*tau/n;
    f.panel(dye,0,[x,y,z],petal(a-.51,.69,.14),petal(a,1.1,.37),petal(a+.51,.69,.14));
  }
  f.pin('#ffcb4d',x,y+.009,z+.014,r*.35,r*.33,LAMP);
}

function garden(f:Frame,x:number,z:number,side:number) {
  const {compact}=f.c;
  f.puff('#41845a',x,.044,z,.162,.132,.138,LEAF);
  for(let i=0;i<(compact?5:8);i++){
    const a=i*2.399+side,c=Math.cos(a),s=Math.sin(a),h=.201+.152*(i%3)/2;
    const base:Point=[x,.018,z], tip:Point=[x+c*.183,h,z+s*.135];
    const mid:Point=[x+c*.098,h*.643,z+s*.077];
    for(const k of sides)f.panel(k===1?'#318259':'#8ebf54',LEAF,base,
      [mid[0]+k*s*.054,mid[1]-.037,mid[2]-k*c*.054],tip,mid);
  }
  for(let i=0;i<(compact?2:3);i++) {
    const u=x+.09*(i-1),h=.31+.07*Math.cos(i*4.6);
    f.panel(jade,LEAF,[x-.009,.06,z],[x+.009,.06,z],[u+.006,h,z+.066],[u-.006,h,z+.066]);
    rosette(f,u,h,z+.063,.066,i===0?coral:i===1?cream:'#db7ac4');
  }
}

function badge(f:Frame,y:number,z:number,r:number){
  f.puff(ink,0,y,z,r*1.16,r*1.12,.042,WOOD);
  f.puff(trim,0,y,z+.018,r*1.05,r*1.03,.043);
  f.puff(f.site.dye,0,y,z+.043,r*.91,r*.91,.035,FABRIC);
  f.pin(cream,0,y-.262*r,z+.076,.444*r,.339*r,LAMP);
  for(const s of sides){
    f.pin(cream,s*.198*r,y+.37*r,z+.077,.148*r,.21*r,LAMP);
    f.pin(cream,s*.532*r,y+.112*r,z+.071,.124*r,.174*r,LAMP);
  }
}

/** Swept eaves with a dark timber soffit. Each course steps down over the
 * next one. Raised tile lips and corner returns cast their own shadows. */
function* roof(f:Frame):Generator<void,void> {
  const {half,depth,eave,rise,dye,edge,set}=f.site;
  const canopy=set==='feed', large=set==='shelter';
  const w=half+(canopy?.113:.191),d=depth+(canopy?.127:.183);
  const steps=f.c.compact?4:large?8:6, tiles=f.c.compact?4:large?9:7;
  const profile=(u:number,v:number,drop=0):Point=>[
    w*u,eave+rise*(1-Math.abs(u))**1.6+.069*Math.abs(u)**9
      +(.018+.073*u*u)*v**4-drop,d*v,
  ];
  const roofKind=canopy?FABRIC:TILE;
  for(const side of sides) {
    for(let i=0;i<steps;i++) {
      yield;
      const a=side*i/steps,b=side*(i+1)/steps;
      const shade=i%3===1?edge:dye;
      for(const end of sides) {
        f.panel(oak,WOOD,profile(a,0,.056),profile(a,end,.056),profile(b,end,.056),profile(b,0,.056));
        f.panel(ink,WOOD,profile(a,end,.081),profile(b,end,.081),profile(b,end),profile(a,end));
        const face=end*1.009;
        f.panel(end>0?larch:cedar,WOOD,profile(a,face,.079),profile(b,face,.079),
          profile(b,face,.026),profile(a,face,.026));
        f.panel(end>0?trim:edge,0,profile(a,face,.026),profile(b,face,.026),
          profile(b,face,.004),profile(a,face,.004));
        if(!canopy) {
          // Spandrels close only the gable, never the entrance below it.
          const v=end*(depth-.05)/d;
          const p=profile(a,v,.035),q=profile(b,v,.035);
          f.panel(end>0?honey:cedar,WOOD,[p[0],eave-.106,p[2]],p,q,[q[0],eave-.106,q[2]]);
        }
      }
      for(let j=0;j<tiles;j++) {
        const u=-1+j*2/tiles,v=-1+(j+1)*2/tiles;
        const top=profile(a,u),back=profile(a,v);
        const front=profile(b,u,-.019),end=profile(b,v,-.019);
        const pigment=canopy?(j%2?cream:dye):((j+i*3)%5===0?shade:dye);
        f.panel(pigment,roofKind,top,back,end,front);
        if(!f.c.compact || i===steps-1)
          f.panel(canopy?edge:oak,roofKind,front,end,profile(b,v,.017),profile(b,u,.017));
        if(!f.c.compact && ((i+j)%3===1 || i===steps-1)){
          const lip=profile(b,(u+v)/2,.039);
          lip[0]+=side*.039;
          f.panel(edge,roofKind,front,lip,end);
        }
      }
    }
    f.beam(ink,[w*side,eave+.014,-d],[w*side,eave+.014,d],.071);
    for(const end of sides) {
      const x=side*w,z=end*d;
      f.puff(bronze,x,eave+.082,z,.069,.069,.073,WOOD);
      if(end===1)f.pin(trim,x,eave+.103,z+.067,.045,.052,LAMP);
      if(!canopy && end===1) {
        f.beam(trim,[x,eave+.042,z],[x,eave-.074,z],.017);
        f.c.taper(edge,...f.at(x,eave-.086,z),.054,.093,FABRIC);
        f.puff(trim,x,eave-.142,z,.024,.026,.024,LAMP);
      }
    }
  }
  const crown=eave+rise;
  f.box(ink,0,crown+.011,0,.172,.093,2*d+.127);
  for(let j=0;j<tiles;j++){
    const a=d*(2*j/tiles-1),b=d*((2*j+2)/tiles-1)-.006;
    const y=crown+.103+.021*((a+b)/(2*d))**4;
    for(const s of sides)f.panel(j%3===1?edge:dye,roofKind,
      [s*.103,crown+.026,a],[s*.103,crown+.026,b],[0,y,b],[0,y,a]);
  }
  for(const s of sides) {
    f.beam(bronze,[0,crown+.016,d*s],[0,crown+.148,(d+.09)*s],.097);
    f.puff(trim,0,crown+.151,(d+.09)*s,.064,.059,.057,LAMP);
  }
}

function frame(f:Frame) {
  const {half:w,depth:d,floor,eave:h,set,dye}=f.site;
  const feeding=set==='feed',shelter=set==='shelter';
  const gauge=feeding?.073:shelter?.126:.098;
  const px=w-gauge*.6,pz=d-gauge*.6;
  if(!feeding) {
    const n=f.c.compact?5:8;
    for(let i=0;i<n;i++)f.box(i%3?cedar:honey,(2*i+1-n)*w/n,floor-.043,0,2*w/n-.006,.086,d*2+.123);
    f.box(oak,0,floor-.084,d+.059,2*w+.09,.105,.074);
  }
  for(const s of sides){
    for(const end of sides){
      const x=s*px,z=end*pz;
      const foot=feeding?.061:.138;
      f.box('#71645e',x,(foot+f.low)*.5,z,gauge*1.62,foot-f.low,gauge*1.62,STONE);
      f.box(cedar,x,(h+foot)*.5,z,gauge,h-foot,gauge);
      for(const height of [foot+.056,h-.128]) {
        f.box(oak,x,height,z,gauge*1.267,gauge*.76,gauge*1.267);
        if(!f.c.compact || end===1)f.box(trim,x,height+.023,z,gauge*1.299,.018,gauge*1.299,0);
      }
      const arm=feeding?.102:shelter?.277:.177;
      f.beam(honey,[x,h-.091-arm,z],[x-s*arm,h-.077,z],gauge*.61);
      if(!f.c.compact || shelter)f.beam(honey,[x,h-.091-arm,z],[x,h-.077,z-end*arm],gauge*.61);
    }
    f.box(oak,0,h-.071,s*pz,2*w+.058,.102,gauge);
    f.box(honey,s*px,h-.058,0,gauge,.092,d*2+.17);
    if(!feeding){
      f.box(dye,s*px,h-.126,0,gauge*1.18,.037,d*2+.218,FABRIC);
      f.pin(trim,s*px,h-.093,d+.051,.036,.036,LAMP);
    }
  }
}

// Overlapping vertical boards outside and horizontal lining inside. The
// two skins share their edges with the corner posts, floor and eave beam.
function cottageBack(f:Frame,roost:boolean,top:number) {
  const {half,depth,floor,dye,edge}=f.site;
  const w=half-.07,h=top-floor;
  const outside=-depth+.006,inside=-depth+.084;
  const board=(x:number,y:number,z:number):Point=>[x,floor+y,z];
  const count=roost?7:6;
  for(let j=0;j<count;j++){
    const x=w*(2*j/count-1),right=w*(2*(j+1)/count-1);
    const a:Point=board(x,0,outside+.019),b:Point=board(x+.023,0,outside);
    const c:Point=board(right,0,outside+.019);
    const high=([u,,v]:Point)=>board(u,h,v);
    f.panel(oak,WOOD,a,high(a),high(b),b);
    f.panel(j%2?cedar:'#995037',WOOD,b,high(b),high(c),c);
  }
  for(let j=0;j<4;j++){
    const y=h*j/4;
    const side=(s:number,t:number,z:number)=>board(s*w,y+t,z);
    f.panel(oak,WOOD,side(-1,0,inside),side(1,0,inside),side(1,.025,inside+.023),side(-1,.025,inside+.023));
    f.panel(j%2?'#c87c50':'#b96842',WOOD,side(-1,.025,inside+.023),side(1,.025,inside+.023),
      side(1,h/4,inside),side(-1,h/4,inside));
  }
  // Fold a coloured lining around the little paper light over the bed.
  const y=floor+h*.618,z=inside+.035,r=roost?.158:.186;
  const corner=(j:number,radius:number,depth:number):Point=>[
    radius*Math.cos(j*Math.PI/3),y+radius*Math.sin(j*Math.PI/3),depth];
  for(let j=0;j<6;j++){
    f.panel(j%3?dye:edge,WOOD,corner(j,r,inside),corner(j+1,r,inside),
      corner(j+1,r*.76,z),corner(j,r*.76,z));
    f.panel(j%2?'#ffd188':'#ffb35e',LAMP,corner(j,r*.76,z),corner(j+1,r*.76,z),[0,y,z+.027]);
  }
  for(let j=0;j<6;j++)f.panel(bronze,0,corner(j,.044,z+.023),
    corner(j+1,.044,z+.023),[0,y,z+.042]);
  for(const s of sides) {
    const u=s*(w-.126);
    f.panel(edge,FABRIC,board(u-.041,.177,inside+.026),board(u+.041,.177,inside+.026),
      board(u+.041,h-.112,inside+.026),board(u-.041,h-.112,inside+.026));
    f.pin(trim,u,top-.148,inside+.025,.021,.021);
  }
}

// The backs of the muntins are sunk into the glass. Fold each outward
// face to a raised arris and cap the two ends at the corners.
function sash(f:Frame,s:number) {
  const {half:w,floor}=f.site;
  const y=floor+.51;
  f.box('#ffdc99',s*(w-.024),y,-.033,.025,.38,.442,LAMP);
  for(let j=-1;j<=1;j++)for(const vertical of [false,true]){
    const point=(end:number,cross:number):Point=>[s*(w+(cross?-.014:.024)),
      y+(vertical?end*.226:j*.188+cross*.018),-.033+(vertical?j*.212+cross*.019:end*.221)];
    const a=point(-1,-1),b=point(-1,0),c=point(-1,1);
    const d=point(1,-1),e=point(1,0),g=point(1,1);
    f.panel(oak,WOOD,a,d,e,b);
    f.panel(cedar,WOOD,b,e,g,c);
    f.panel(oak,WOOD,a,b,c);
    f.panel(oak,WOOD,d,g,e);
  }
}

// Real arch intrados, a hollow interior and a back wall. The curved opening
// and the raised perch stay the same size on both detail settings.
function cottage(f:Frame,roost:boolean) {
  const {half:w,depth:d,floor,eave:h,dye,edge}=f.site;
  const r=roost?.249:.358, spring=floor+(roost?.414:.359);
  const z=d-.024, top=h-.094, n=f.c.compact?8:14;
  cottageBack(f,roost,top);
  for(const s of sides) {
    const cols=f.c.compact?4:6;
    for(let j=0;j<cols;j++){
      const u=(d-.086)*(2*j+1-cols)/cols;
      f.box(j%3===1?honey:cedar,s*(w-.066),(floor+top)/2,u,.071,top-floor,(d-.086)*2/cols-.006);
    }
    sash(f,s);
    const side=w-r-.09;
    const count=roost?4:3;
    for (let j=0;j<count;j++)f.box(j%2?larch:honey,s*(r+side*(j+.5)/count),
      (floor+top)/2,z-.039,side/count-.005,top-floor,.08);
    f.box(dye,s*(r+.045),(floor+spring)/2,z+.017,.092,spring-floor,.103);
    f.box(trim,s*(r+.006),(floor+spring)/2,z+.073,.018,spring-floor,.022,0);
    for(let i=0;i<2;i++){
      const y=floor+.14+i*.169;
      f.box(bronze,s*(r+.126),y,z+.008,.143,.038,.03,0);
      f.pin(trim,s*(r+.166),y,z+.029,.015,.017,LAMP);
    }
  }
  for(let j=0;j<n;j++){
    const a=j*Math.PI/n,b=(j+1)*Math.PI/n;
    const arc=(t:number,radius:number,v:number):Point=>[Math.cos(t)*radius,spring+Math.sin(t)*radius,z+v];
    const left=arc(a,r,0),right=arc(b,r,0);
    f.panel(j%2?larch:honey,WOOD,left,right,[right[0],top,z],[left[0],top,z]);
    f.panel(oak,WOOD,arc(a,r,-.081),arc(b,r,-.081),arc(b,r,.076),arc(a,r,.076));
    f.panel(dye,WOOD,arc(a,r,.072),arc(a,r+.091,.072),arc(b,r+.091,.072),arc(b,r,.072));
    f.panel(edge,WOOD,arc(a,r+.091,.072),arc(a,r+.091,-.009),arc(b,r+.091,-.009),arc(b,r+.091,.072));
    f.panel(trim,0,arc(a,r,.078),arc(a,r+.016,.078),arc(b,r+.016,.078),arc(b,r,.078));
  }
  badge(f,h+.089,d+.055,.134);
  if (roost) {
    f.box(oak,0,.316,-.462,1.389,.081,.087);
    for (const s of sides) {
      f.beam(cedar,[s*.497,.613,d-.045],[s*.497,.884,d+.265],.053);
      f.box(honey,s*.504,.918,d+.156,.082,.081,.448);
      f.beam(oak,[s*(w-.064),.188,-.477],[s*(w-.064),floor-.053,.409],.068);
    }
    f.beam(cedar,[-.637,.966,d+.304],[.637,.966,d+.304],.096);
    for(let i=-3;i<=3;i++)f.box(i%2?straw:cream,i*.071,.967,d+.305,.036,.104,.104,FABRIC);
    // A second sheltered perch under the loft and a braided nest above it.
    f.beam(honey,[-.68,.379,d-.049],[.68,.379,d-.049],.084);
    f.puff(straw,0,floor+.071,.141,.349,.079,.30,FABRIC);
    const twigs=f.c.compact?8:12;
    for(let j=0;j<twigs;j++){
      const a=j*tau/twigs;
      f.puff(j%2?larch:honey,.237*Math.sin(a),floor+.133,.159+.191*Math.cos(a),.104,.058,.081,WOOD,-a);
    }
  } else {
    f.box(dye,0,floor+.044,.09,.922,.08,.728,FABRIC);
    f.puff('#eda886',0,floor+.11,.114,.487,.134,.35,FABRIC);
    f.puff('#ffdaa3',-.079,floor+.19,-.057,.341,.122,.231,FABRIC);
    f.box(oak,0,.084,d+.158,.978,.136,.234);
    for(let i=-2;i<=2;i++)f.box(i%2?honey:larch,i*.188,.155,d+.161,.182,.031,.236);
  }
  for (const s of sides)garden(f,s*(w+.029),d+.061,s);
}

function shelter(f:Frame){
  const {half:w,depth:d,floor,eave:h,dye}=f.site;
  for(const s of sides) {
    f.box(cedar,0,s===1?.424:.857,-d+.068,w*2-.149,.137,.086);
    f.box(honey,s*(w-.083),.528,-.126,.072,.131,1.102);
    f.beam(oak,[s*(w-.057),floor+.124,-d+.116],[s*(w-.057),1.094,d-.191],.083);
    // Wrapped columns, suspended seed bells, and cut leather ties.
    for(let j=0;j<3;j++)f.box(j===1?trim:dye,s*(w-.076),1.216+j*.046,d-.076,.153,.044,.153,FABRIC);
    f.beam(oak,[s*.788,h-.062,d+.059],[s*.788,h-.381,d+.059],.024);
    f.c.taper(trim,...f.at(s*.788,h-.416,d+.059),.082,.116,LAMP);
    f.puff(bronze,s*.788,h-.49,d+.059,.041,.046,.037);
    garden(f,s*(w+.013),d*.764,s);
  }
  // The front is open for a shoulder-height animal. A low woven mat and a
  // high rack let a smaller animal curl up beside a feeding adult.
  for(let i=-3;i<=3;i++)f.box(i%2?straw:larch,.159*i,floor+.021,.091,.157,.042,1.091,FABRIC);
  for(const s of sides)f.box(cedar,s*.559,floor+.037,.091,.029,.049,1.114);
  f.box(oak,0,.737,-d+.202,1.142,.124,.343);
  const count=f.c.compact?5:9;
  for(let i=0;i<count;i++) {
    const x=(i/(count-1)-.5)*1.016;
    f.beam(i%2?cedar:honey,[x,.736,-d+.286],[x,1.057,-d+.414],.046);
    f.puff(i%2?'#dda041':'#f4c865',x,1.017+.05*Math.cos(i),-d+.213,.115,.209,.143,FABRIC,.077*i);
  }
  f.box(honey,0,1.068,-d+.402,1.126,.047,.036);
  f.box(ink,0,h-.071,d+.019,1.522,.124,.098);
  for(let i=-3;i<=3;i++){
    const x=i*.182;
    f.pennant(i%2?mint:trim,[x-.089,h-.104,d+.072],[x+.089,h-.104,d+.072],[x,h-.284,d+.081]);
  }
  badge(f,h+.108,d+.036,.168);
}

function feeder(f:Frame) {
  const {half:w,depth:d}=f.site;
  // The smaller bin has a ground-level lip. A second rail carries fruit
  // above the low tray and a glazed bowl hangs clear of the wood.
  for(const side of sides){
    const x=side*.33, y=side<0?.242:.588;
    f.box(oak,x,(y-.091)/2,0,.086,y-.091,.397);
    f.box(honey,x,y-.094,0,.627,.087,.516);
    for(const s of sides){
      f.box(cedar,x,y,s*.251,.652,.179,.042);
      f.box(trim,x,y+.089,s*.251,.675,.026,.056,0);
      f.box(oak,x+s*.294,y,0,.043,.19,.501);
      f.pin(trim,x+s*.207,y,.274,.02,.02,LAMP);
    }
    f.box('#783b34',x,y+.034,0,.544,.026,.427);
    for(let j=0;j<(f.c.compact?5:9);j++){
      const u=x+(j%3-1)*.157, v=.131*(Math.floor(j/3)-1);
      const c=side<0?(j%2?'#ffca56':'#e59f36'):(j%2?'#cd2547':'#f36241');
      f.puff(c,u,y+.101+.024*Math.sin(j*4.1),v,.091,.092,.09);
      f.panel(j%2?jade:'#76ae49',LEAF,[u,y+.174,v],[u+.009,y+.222,v-.034],[u+.065,y+.24,v]);
    }
  }
  for(const s of sides){
    f.box(honey,s*(w-.056),.801,0,.071,.053,2*d);
    f.c.ring(trim,...f.at(s*(w-.041),.892,d+.041),.072,f.site.yaw,0,0);
  }
  const x=-.498,z=d+.239;
  f.column('#9b6747',x,.051,z,.191,.103);
  f.c.taper(jade,...f.at(x,.134,z),.191,.134);
  f.column(mint,x,.206,z,.168,.029,FABRIC);
  f.column('#66c8dc',x,.224,z,.138,.013,WATER);
  garden(f,w+.017,.174,1);
  badge(f,1.103,d+.04,.087);
}

export function* assemblePetHomes(place:PlaceProp,ground:HeightAt,compact:boolean,obstacles:Footprint[]):Generator<void,void> {
  const batch=new Craft(compact);
  const anchorY=ground(origin.x,origin.z);
  for(const site of PET_HOME_SITES) {
    yield;
    const f=new Frame(batch,site,ground,anchorY);
    frame(f);
    yield;
    if(site.set==='shelter')shelter(f);
    else if(site.set==='feed')feeder(f);
    else cottage(f,site.set==='roost');
    yield* roof(f);
    const u=site.half+(site.set==='feed'?.213:.264);
    const v=site.depth+(site.set==='feed'?.477:site.set==='roost'?.397:.308);
    const halfX=Math.abs(u*f.co)+Math.abs(v*f.si);
    const halfZ=Math.abs(u*f.si)+Math.abs(v*f.co);
    obstacles.push({x:site.x,z:site.z,radius:Math.hypot(halfX,halfZ),top:f.base+site.eave+site.rise+.227,footing:{halfX,halfZ}});
  }
  yield;
  place('听风·伙伴小院',batch,origin.x,anchorY,origin.z);
}
