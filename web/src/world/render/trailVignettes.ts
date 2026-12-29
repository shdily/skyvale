import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { Craft, WOOD, TILE, STONE, FABRIC, WATER, LAMP, CANOPY, type Point } from './marketCraft';
import type { TrailStop } from './trailStops';
import type { TrailMark } from './explorationTrails';
import type { HeightAt } from './renderedGround';
import type { Obstacle } from './frontierCraft';

export const regions={
  harbor: ['#1e8990','#ca4c36','#d7b471','#729a46'],
  falls: ['#207a73','#6baca4','#c4ccb4','#45845c'],
  orchard: ['#b44838','#ee9389','#d7b97b','#91aa47'],
  dunes: ['#a34b34','#eda540','#d98f51','#8d883c'],
  whale: ['#37608e','#92eeff','#b7cbe1','#cfedff'],
  shore: ['#524076','#df5039','#af93a0','#68a196'],
  crown: ['#283758','#e4b052','#ead9bd','#427d63'],
} as const;

type XY=readonly [number,number];
type Signal='lamp'|'vane'|undefined;
const paper='#fff2cc', gilt='#f6bd59', wood='#86452b', shade='#493643', bronze='#b57940';
const tau=2*Math.PI;

// A rounded, lopsided rock shared by the embedded masonry and the moss caps.
// It is a CPU template for Craft.plant. There is no mesh, material or clock per stop.
function shoulderStone(sides:number) {
  const g=new BufferGeometry(), p:number[]=[], n:number[]=[], ix:number[]=[], normal=new Vector3();
  for (const [row,[radius,y]] of [[1,-.39],[.841,.674]].entries()) {
    for (let i=0;i<sides;i++) {
      const a=tau*(i+.22*row)/sides, x=Math.cos(a),z=Math.sin(a);
      const r=radius*(1+.08*Math.cos(3*a+.4)+.055*Math.sin(2*a));
      p.push(r*x+.08*y,y+.055*Math.sin(2*a),r*z);
      normal.set(x*radius,y,z*radius).normalize();
      n.push(normal.x,normal.y,normal.z);
      const k=row*sides+i,j=row*sides+(i+1)%sides;
      if (row) ix.push(k-sides,k,j,j,j-sides,k-sides);
      if (row===1) ix.push(k,2*sides,j);
    }
  }
  p.push(.10,1.02,-.07); n.push(0,1,0);
  g.setAttribute('position',new Float32BufferAttribute(p,3));
  g.setAttribute('normal',new Float32BufferAttribute(n,3));
  g.setIndex(ix);
  return g;
}
const gravel=shoulderStone(6), moss=shoulderStone(8);

function variation(id:string) {
  let value=0;
  for (const ch of id) value=(31*value+ch.charCodeAt(0))>>>0;
  return value;
}

// +v is the trail-facing side. Keep all structural anchors inside the one
// collision disc. Only an eave or an upturned fin can project past it.
class Scene {
  readonly dx:number;
  readonly dz:number;
  readonly y:number;
  readonly ink:string;
  readonly accent:string;
  readonly stone:string;
  readonly leaf:string;
  readonly light:string;
  readonly sign:number;
  readonly design:number;
  readonly salt:number;
  peak=0;

  constructor(readonly c:Craft,readonly stop:TrailStop,readonly floor:HeightAt,readonly paved:boolean,readonly edition:number) {
    this.dx=Math.sin(stop.yaw); this.dz=Math.cos(stop.yaw);
    this.y=floor(stop.x,stop.z);
    [this.ink,this.accent,this.stone,this.leaf]=regions[stop.region];
    this.light=['whale','falls','shore'].includes(stop.region)?'#a2edee':'#ffce78';
    this.salt=variation(stop.id);
    this.sign=edition%2?1:-1;
    this.design=edition%3;
  }

  p(u:number,h:number,v:number):Point {
    return [this.stop.x+u*this.dz+v*this.dx,this.y+h,this.stop.z+v*this.dz-u*this.dx];
  }

  ground(u:number,v:number) {
    const [x,,z]=this.p(u,0,v);
    return this.floor(x,z)-this.y;
  }

  box(color:string,u:number,h:number,v:number,w:number,b:number,d:number,k=WOOD,roll=0) {
    this.c.box(color,...this.p(u,h,v),w,b,d,k,roll,this.stop.yaw);
    this.peak=Math.max(this.peak,h+(Math.abs(b*Math.cos(roll))+Math.abs(w*Math.sin(roll)))*.5);
  }

  beam(color:string,a:Point,b:Point,w:number,k=WOOD) {
    this.c.beam(color,this.p(...a),this.p(...b),w,k);
    this.peak=Math.max(this.peak,Math.max(a[1],b[1])+.76*w);
  }

  face(color:string,k:number,a:Point,b:Point,d:Point,e?:Point) {
    this.c.panel(color,k,this.p(...a),this.p(...b),this.p(...d),e && this.p(...e));
    this.peak=Math.max(this.peak,a[1],b[1],d[1],e?.[1]??0);
  }

  // Raised medallions, cut-stone facets and the lacquered edges of painted sails.
  plaque(color:string,outline:readonly XY[],v:number,depth:number,k=STONE,rim=shade) {
    const first=outline[0];
    for (let i=0;i<outline.length;i++) {
      const [x,y]=outline[i],[u,h]=outline[(i+1)%outline.length];
      if (i>0 && i+1<outline.length) {
        this.face(color,k,[...first,v],[x,y,v],[u,h,v]);
        this.face(rim,k,[...first,v-depth],[u,h,v-depth],[x,y,v-depth]);
      }
      this.face(rim,k,[x,y,v],[x,y,v-depth],[u,h,v-depth],[u,h,v]);
    }
  }

  // Conform each exposed joint to the final world-space floor, both on
  // embankments and on town decks. The buried skirt closes uneven terrain.
  foot(u:number,v:number,w:number,d:number,top:number,color:string,k:number) {
    const plan:XY[]=[[u-w,v-d],[u+w,v-d],[u+w,v+d],[u-w,v+d]];
    const y=plan.map(([x,z])=>this.ground(x,z));
    for (let i=0;i<4;i++) {
      const j=(i+1)%4,[x,z]=plan[i],[a,b]=plan[j];
      this.face(shade,STONE,[x,y[i]-.14,z],[a,y[j]-.14,b],[a,y[j]+.045,b],[x,y[i]+.045,z]);
      this.face(color,k,[x,y[i]+.045,z],[a,y[j]+.045,b],[a,top,b],[x,top,z]);
    }
    this.face(color,k,[u-w,top,v-d],[u-w,top,v+d],[u+w,top,v+d],[u+w,top,v-d]);
  }

  pebble(u:number,v:number,r:number,h:number,green:boolean) {
    const y=this.ground(u,v);
    const tint=green?this.leaf:this.stone;
    this.c.plant(green && !this.c.compact?moss:gravel,tint,green?CANOPY:0,
      ...this.p(u,y,v),r,h,r*.76,this.stop.yaw+u);
  }

  // Stone, greenery and a small tuft share the foot of a post. In town the
  // same greenery is planted in the gap inside a raised stone border.
  *apron() {
    const sign=this.sign, frame=this.stop.kind==='frame';
    const a=frame ? .58 : .48,b=.21+.035*this.design;
    if (this.paved) {
      this.foot(sign*.30,.39,.144,.104,.18,this.ink,STONE);
      this.box(bronze,sign*.30,.186,.39,.316,.047,.224);
    } else {
      this.pebble(-sign*a,b,.174,.16,false);
      this.pebble(sign*(a-.08),b-.04,.218,.142,true);
      yield;
      this.pebble(sign*(a+.11),b+.068,.102,.083,false);
    }
    const x=sign*(this.paved ? .30 : a-.07),z=this.paved ? .39 : b,h=this.paved ? .19 : this.ground(x,z)+.057;
    for (const i of [-1,0,1]) {
      const u=x+.086*i, v=z+i*.043;
      const top=h+.21+.08*Math.cos(i+this.salt);
      this.face(this.leaf,CANOPY,[x-.043,h-.06,z],[x+.043,h-.06,z],[u+.045,top-.095,v],[u-.045,top-.095,v]);
      this.face(i===0?this.leaf:this.stone,CANOPY,[u-.045,top-.095,v],[u+.045,top-.095,v],[u+.032*i,top,v-.04]);
    }
  }
}

// Old waylights become working lanterns on the new structure. At vane
// sites, keep the twin flight feathers and copper spindle on the same post.
function token(s:Scene,signal:Signal,u:number,h:number,v:number) {
  if (signal==='vane') {
    s.box(bronze,u,h,v,.043,.34,.057);
    for (const a of [-1,1]) {
      s.face(a===s.sign?gilt:s.accent,TILE,[u,h+.03,v],[u+a*.19,h+.146,v],[u+a*.125,h-.025,v],[u,h-.056,v]);
    }
    s.box(s.light,u,h,v+.044,.074,.074,.067,LAMP,.785);
  } else {
    s.box(s.light,u,h,v,.171,.24,.141,LAMP);
    s.box(signal?gilt:s.ink,u,h+.13,v,.238,.055,.197,TILE);
    s.face(bronze,WOOD,[u-.096,h-.13,v+.072],[u+.096,h-.13,v+.072],
      [u+.096,h-.095,v+.072],[u-.096,h-.095,v+.072]);
  }
}

const crowns = {
  harbor: [1.69,1.93,2.23], falls: [1.55,2.08,2.17], orchard: [1.94,1.87,2.03],
  dunes: [1.54,1.79,2.15], whale: [1.68,2.16,2.04], shore: [1.69,1.99,2.15], crown: [1.74,1.92,2.26],
} as const;

function* windowFrame(s:Scene,signal:Signal) {
  const region=s.stop.region;
  const [edge,mid,tip]=crowns[region];
  const crest=tip+[0,.093,-.056][s.design];
  const b=mid+[0,-.064,.089][s.design], stone=region==='dunes'||region==='whale'||region==='crown';
  const posts=stone?s.stone:wood;
  const outline:XY[]=[[-.64,edge],[-.40,b],[0,crest],[.40,b],[.64,edge]];
  for (const sign of [-1,1]) {
    yield;
    const x=.64*sign;
    s.foot(x,0,.145,.15,.44,s.stone,STONE);
    s.box(posts,x,(edge+.40)/2,0,.165,edge-.34,.163,stone?STONE:WOOD);
    s.box(s.ink,x,.48,0,.262,.112,.26,TILE);
    s.box(gilt,x,edge-.064,0,.236,.061,.226);
  }
  // The open centre stays clear through eye height, even on the lower
  // orchard lintel. A band of contrast continues around both jambs.
  for (let i=1;i<outline.length;i++) {
    const [x,y]=outline[i-1],[a,h]=outline[i];
    const along=(k:number,d:number):Point=>[k>0?a:x,k>0?h:y,d];
    const ridge=(k:number,d:number):Point=>[k>0?a*1.18:x*1.18,(k>0?h:y)+.167,d];
    const material=stone?STONE:TILE;
    s.face(s.ink,material,along(0,.13),along(1,.13),ridge(1,.13),ridge(0,.13));
    s.face(s.ink,material,along(1,-.13),along(0,-.13),ridge(0,-.13),ridge(1,-.13));
    s.face(s.stone,material,ridge(0,.13),ridge(1,.13),ridge(1,-.13),ridge(0,-.13));
    s.face(bronze,WOOD,along(0,-.13),along(1,-.13),along(1,.13),along(0,.13));
    s.face(gilt,WOOD,along(0,.133),along(1,.133),[a,h+.027,.133],[x,y+.027,.133]);
    if(i%2===0)yield;
  }
  for(const sign of [-1,1]) {
    s.face(bronze,WOOD,[sign*.64,edge,-.13],[sign*.64,edge,.13],
      [sign*.64*1.18,edge+.167,.13],[sign*.64*1.18,edge+.167,-.13]);
    if (region==='orchard'||region==='shore')
      s.beam(s.accent,[sign*.58,edge+.11,0],[sign*.94,edge+.27,0],.093,TILE);
    if (region==='dunes'||region==='crown')
      s.box(s.accent,sign*.64,edge+.127,0,.191,.315,.247,TILE);
    if (region==='falls'||region==='whale') {
      const x=sign*.474;
      s.face(region==='whale'?paper:s.leaf,CANOPY,[x-.069,b,.108],[x+.059,b+.033,.108],
        [x+sign*.057,b-.349,.084]);
    }
  }
  if (region==='harbor') {
    const a=s.sign;
    s.beam(wood,[a*.64,edge,0],[a*.64,2.36,0],.062);
    s.c.pennant(s.accent,s.p(a*.64,2.33,0),s.p(a*.64,2.01,0),s.p(a*.20,2.258,0));
  }
  s.box(gilt,0,crest+.05,.149,.18,.18,.085,WOOD,.785);
  s.box(s.light,0,crest+.05,.20,.114,.114,.036,LAMP,.785);
  token(s,signal,s.sign*.64,1.24,.136);
}

function* shelter(s:Scene,signal:Signal) {
  const {sign,design,ink,accent}=s;
  const snow=s.stop.region==='whale', coast=s.stop.region==='harbor'||s.stop.region==='shore';
  const rise=.04*design;
  for (const a of [-1,1]) {
    yield;
    const x=a*.525;
    s.foot(x,0,.101,.29,.536,wood,WOOD);
    s.box(ink,x,.422,0,.232,.086,.61);
    s.box(wood,x,1.239+rise*.5,-.241,.088,1.508+rise,.098);
    s.beam(bronze,[x,1.506,-.22],[x,1.945+rise,.243],.054);
  }
  // Slatted seat, folded travelling rug and hanging tassel.
  for (const i of [-1,0,1]) s.box(i===0?ink:wood,0,.577,.199*i,1.419,.099,.193);
  s.box(accent,-sign*.311,.657,.044,.518,.06,.526,FABRIC);
  s.box(accent,-sign*.311,.496,.314,.518,.326,.046,FABRIC);
  s.face(paper,FABRIC,[-sign*.57,.396,.34],[-sign*.052,.396,.34],[-sign*.052,.426,.34],[-sign*.57,.426,.34]);
  s.box(wood,0,.883,-.231,1.256,.184,.103);
  yield;
  const valance=(u:number)=>rise+(design===0?1.858+.169*u*u:
    design===1?1.989-.154*Math.abs(u):1.92+.039*Math.cos(u*7));
  for (let i=0;i<4;i++) {
    const a=-.783+i*.3915,b=a+.3915, h=valance(a),k=valance(b);
    const stripe=snow?paper:(i+design)%2===0?ink:accent;
    s.face(stripe,FABRIC,[a,h+.092,-.367],[b,k+.092,-.367],[b,k,.418],[a,h,.418]);
    s.face(stripe,FABRIC,[a,h,.418],[b,k,.418],[b,k-.103,.433],[a,h-.103,.433]);
    s.face(gilt,WOOD,[a,h-.103,.433],[b,k-.103,.433],[b,k-.133,.434],[a,h-.133,.434]);
    if (coast || snow || s.stop.region==='dunes')
      s.face(snow?s.light:paper,FABRIC,[a,h-.133,.434],[b,k-.133,.434],
        [(a+b)/2,(h+k)/2-(snow?.215+.024*((i+design)%3):.217),.433]);
  }
  s.box(wood,0,1.916+rise,-.24,1.568,.081,.121);
  yield;
  token(s,signal,sign*.526,1.369,-.144);
  // Each stopping place carries something local to the ridge.
  if (s.stop.region==='orchard'||s.stop.region==='falls') {
    s.box(bronze,sign*.31,.683,.043,.378,.114,.222,WOOD);
    for (const i of [-1,0,1]) s.c.plant(gravel,i===0?accent:s.leaf,0,
      ...s.p(sign*.31+i*.079,.753-.022*Math.abs(i),.02+.063*i*i),.072,.083,.079);
  } else if (snow||coast) {
    s.c.column(snow?paper:s.stone,...s.p(sign*.28,.784,.04),.148,.40,FABRIC,Math.PI/2,s.stop.yaw);
    s.face(ink,FABRIC,[sign*.22,.934,-.111],[sign*.34,.934,-.111],[sign*.34,.934,.20],[sign*.22,.934,.20]);
  } else {
    s.face(paper,FABRIC,[sign*.117,.664,.176],[sign*.33,.654,.176],[sign*.33,.654,-.105],[sign*.117,.664,-.105]);
    s.face(paper,FABRIC,[sign*.33,.654,.176],[sign*.526,.729,.176],[sign*.526,.729,-.105],[sign*.33,.654,-.105]);
    s.box(gilt,sign*.33,.651,.026,.037,.06,.328);
  }
}

// Each stele is read by its relief, with no type or floating markers.
function emblem(s:Scene) {
  const sign=s.sign;
  const stroke=([a,b]:XY,[x,y]:XY,w=.044,tint=gilt)=>{
    const d=.5*w/Math.hypot(x-a,y-b),u=(y-b)*d,v=(a-x)*d;
    s.face(tint,0,[a-u,b-v,.245],[x-u,y-v,.245],[x+u,y+v,.245],[a+u,b+v,.245]);
  };
  const gem=(u:number,h:number,w:number)=>s.box(s.light,u,h,.256,w,w,.042,LAMP,.785);
  switch (s.stop.region) {
    case 'harbor':
      stroke([-.29,1.02],[.29,1.02],.071);
      stroke([0,1.02],[0,1.784]);
      s.face(paper,FABRIC,[-.041,1.693,.248],[-.304,1.128,.248],[-.041,1.128,.248]);
      s.face(s.accent,FABRIC,[.041,1.49,.248],[.31,1.128,.248],[.041,1.128,.248]);
      break;
    case 'falls':
      for(const i of [-1,0,1]) {
        stroke([i*.176,1.55+i*.103],[i*.176,1.20+i*.103],.076,paper);
        gem(i*.176,1.045+i*.103,.108);
      }
      break;
    case 'orchard':
      stroke([-.22,1.04],[.194,1.659],.06,wood);
      for (const [x,y] of [[.19,1.643],[-.125,1.286],[.134,1.283]]) {
        for(let i=0;i<5;i++) {
          const a=tau*i/5;
          s.face(s.accent,FABRIC,[x,y,.248],[x+.111*Math.cos(a),y+.111*Math.sin(a),.248],
            [x+.10*Math.cos(a+.83),y+.1*Math.sin(a+.83),.248]);
        }
        gem(x,y,.066);
      }
      break;
    case 'dunes':
      for(const i of [-1,1]) stroke([i*.3,1.053],[0,1.26],.055,paper);
      gem(0,1.497,.232);
      for(const i of [-1,0,1]) stroke([i*.17,1.61+.07*(1-Math.abs(i))],[i*.24,1.703+.064*(1-Math.abs(i))],.036);
      break;
    case 'whale':
      for(const a of [-1,1]) {
        s.face(paper,FABRIC,[0,1.245,.248],[a*.324,1.493,.248],[a*.16,1.57,.27],[0,1.467,.248]);
        stroke([a*.27,1.003],[0,1.184],.038,s.accent);
      }
      gem(0,1.687,.075);
      break;
    case 'shore':
      for(const a of [-1,1]) {
        stroke([a*.3,1.058],[0,1.058]);
        s.face(s.accent,FABRIC,[0,1.149,.248],[a*.287,1.386,.248],[a*.153,1.187,.248]);
      }
      gem(0,1.442,.22);
      break;
    case 'crown':
      for(const a of [-1,1]) {
        stroke([a*.224,1.129],[a*.283,1.54],.065);
        stroke([a*.283,1.54],[0,1.256],.049);
      }
      stroke([-.224,1.129],[.224,1.129],.072);
      gem(0,1.562,.162);
  }
  stroke([sign*.022,.874],[sign*.239,.874],.037,bronze);
  stroke([-sign*.085,.874],[-sign*.209,.874],.037,bronze);
}

function* stele(s:Scene,signal:Signal) {
  const {design,sign,stone,ink}=s;
  s.foot(0,0,.529,.321,.464,stone,STONE);
  s.box(shade,0,.492,0,1.135,.106,.683,STONE);
  s.box(gilt,0,.549,0,1.053,.038,.608);
  yield;
  const left=design===1?1.713:1.84,right=design===0?1.696:1.85,tip=2.13+.089*design;
  s.plaque(stone,[[-.456,.55],[.456,.55],[.441,right],[.293,2.019],[.077*sign,tip],[-.327,1.972],[-.434,left]],.188,.376);
  s.plaque(ink,[[-.353,.75],[.353,.75],[.353,1.718],[0,1.957],[-.353,1.718]],.24,.06,TILE,bronze);
  s.box(gilt,0,1.963,.241,.139,.139,.06,WOOD,.785);
  yield;
  emblem(s);
  if(signal) {
    s.box(bronze,.493*sign,.699,.065,.138,.341,.171);
    token(s,signal,.518*sign,.904,.12);
  }
}

// Exhibits show the trade or wildlife of the route at eye level. The central
// plinth remains narrow so a traveller can walk around the display.
function* exhibit(s:Scene,signal:Signal) {
  const {ink,stone,accent,sign}=s;
  s.foot(0,0,.34,.28,.829,stone,STONE);
  s.box(ink,0,.832,0,.962,.144,.663,TILE);
  s.box(gilt,0,.924,0,.914,.047,.616);
  if(signal) token(s,signal,sign*.296,.685,.34);
  yield;
  switch (s.stop.region) {
    case 'harbor': {
      s.plaque(ink,[[-.728,1.287],[-.425,.936],[.414,.936],[.766,1.339]],.123,.253,WOOD);
      s.beam(gilt,[-.724,1.282,.142],[.761,1.322,.142],.059);
      s.box(wood,-sign*.125,1.736,0,.076,1.197,.075);
      for(const side of [-1,1]) {
        const peak=side===sign?2.245:1.772+s.design*.18;
        const mast=-sign*.125+side*.021;
        s.face(side===sign?accent:paper,FABRIC,[mast,peak,0],[mast,1.372,0],
          [side*.643,1.376,.044],[side*.409,1.805,.17]);
        s.beam(wood,[mast,1.369,0],[side*.679,1.369,.041],.034);
      }
      s.c.pennant(gilt,s.p(-sign*.125,2.317,0),s.p(-sign*.125,2.155,0),s.p(-sign*.494,2.206,0));
      break;
    }
    case 'falls': {
      s.beam(wood,[0,.94,-.11],[-sign*.374,2.054,-.12],.131);
      s.beam(wood,[sign*.241,.931,-.07],[sign*.241,1.167,-.07],.112);
      for (let i=0;i<3;i++) {
        yield;
        const u=sign*(i-1)*.31,h=1.982-.421*i, side=i===1?-1:1;
        s.box(ink,u,h,0,.628,.154,.334,TILE,sign*side*.135);
        s.box(s.light,u,h+.078,0,.597,.028,.292,LAMP,sign*side*.135);
        if (i!==2) {
          const a=u+sign*.265,b=a+sign*.026;
          s.face(s.light,WATER,[a-.043,h+.067,.093],[a+.043,h+.067,.093],[b+.068,h-.37,.117],[b-.068,h-.37,.117]);
        }
      }
      break;
    }
    case 'orchard': {
      for (const a of [-1,1]) s.beam(wood,[.352*a,.923,0],[0,1.595,0],.119);
      s.c.column(bronze,...s.p(0,1.594,.05),.143,.399,WOOD,Math.PI/2,s.stop.yaw);
      for(let i=0;i<8;i++) {
        if(i%2===0)yield;
        const a=tau*(i+(.067+.174*s.design)*sign)/8,x=.562*Math.cos(a),y=1.594+.562*Math.sin(a);
        s.beam(gilt,[0,1.594,.189],[x,y,.189],.046);
        s.box(i%2?accent:ink,x,y,.106,.114,.454,.278,TILE,a);
      }
      break;
    }
    case 'dunes': {
      // A striated stone fan and brass ray casting a shadow over its scale.
      s.box(wood,0,1.062,0,.62,.245,.309);
      for(let i=-3;i<=3;i++) {
        if(i%2===0)yield;
        const a=i*(.235+.018*s.design),x=.992*Math.sin(a),y=1.096+.992*Math.cos(a);
        s.beam(i%2===0?stone:ink,[0,1.034,-.09],[x,y,-.085],.18,STONE);
        s.beam(gilt,[.75*x,1.096+.75*.992*Math.cos(a),.012],[x,y,.012],.035);
      }
      s.beam(accent,[0,1.069,.182],[sign*.321,1.969,.142],.096);
      s.box(s.light,0,1.094,.231,.179,.179,.072,LAMP,.785);
      break;
    }
    case 'whale': {
      // A carved cloud whale on two supports, with a swept divided tail.
      for(const d of [-1,1]) s.beam(bronze,[d*.203,.931,0],[d*.228,1.576,0],.06);
      const back=(x:number,y:number):XY=>[sign*x,y+x*(s.design-1)*.293];
      const layer=(a:XY[],color:string,z:number)=>
        s.plaque(color,a.map(([x,y])=>back(x,y)),z,z*2,TILE,stone);
      layer([[-.734,1.539],[-.512,1.311],[.017,1.285],[.57,1.612],
        [.114,1.839],[-.484,1.824],[-.696,1.734]],ink,.193);
      for (const a of [-1,1]) {
        const v=a*.197;
        const point=(x:number,y:number,scale=1):Point=>[...back(x,y),v*scale];
        s.face(paper,FABRIC,point(-.736,1.546),point(-.49,1.296),point(-.029,1.29),point(.141,1.423));
        s.face(accent,TILE,point(-.23,1.531,.96),point(.114,1.49,.96),point(.316,1.146,1.56),point(.065,1.219,1.56));
        s.box(s.light,...point(-.518,1.59),.088,.088,.064,LAMP,.785);
      }
      layer([[.407,1.55],[.52,1.743],[.837,2.05],[.829,1.821],[.601,1.588]],accent,.074);
      layer([[.464,1.607],[.643,1.604],[.852,1.403],[.667,1.335]],ink,.071);
      if (s.edition>=6) {
        for (const u of [-.17,0,.17])
          s.face(s.light,WATER,[...back(-.34,1.77),0],[...back(-.258,1.79),0],
            [sign*(u-.3),2.34-.8*Math.abs(u),.047]);
      }
      break;
    }
    case 'shore': {
      // Folded nacre ribs are a continuous scallop shell around the pearl.
      const spread=.239+.016*s.design;
      const tip=(i:number):Point=>[.793*Math.sin(i*spread),1.216+.87*Math.cos(i*spread),i%2 ? .129 : -.147];
      for(let i=-5;i<5;i++) {
        if(i%3===0)yield;
        s.face(i%2===0?stone:accent,TILE,[0,.948,0],tip(i),tip(i+1));
        s.beam(paper,tip(i),tip(i+1),.045);
      }
      s.c.plant(moss,s.light,LAMP,...s.p(0,1.15,.143),.247,.239,.235);
      s.box(ink,0,1.007,.113,.67,.153,.408,TILE);
      break;
    }
    case 'crown': {
      for (const a of [-1,1]) s.beam(wood,[a*.321,.925,0],[0,1.535,0],.08);
      s.box(gilt,0,1.489,0,.22,.289,.347);
      const axis=(u:number):Point=>[u*sign,1.54+(.31+.18*s.design)*u,0];
      s.beam(ink,axis(-.588),axis(.54),.213,TILE);
      s.beam(bronze,axis(.248),axis(.72),.317);
      s.beam(s.light,axis(.717),axis(.755),.244,LAMP);
      s.beam(gilt,axis(-.74),axis(-.491),.164);
      s.box(accent,0,1.571,.181,.169,.169,.052,TILE,.785);
    }
  }
}

export function* trailVignette(c:Craft,stop:TrailStop,floor:HeightAt,
  solids:Obstacle[],paved=false,signal?:Signal,edition=0) {
  const s=new Scene(c,stop,floor,paved,edition);
  switch(stop.kind) {
    case 'frame': yield* windowFrame(s,signal); break;
    case 'rest': yield* shelter(s,signal); break;
    case 'shrine': yield* stele(s,signal); break;
    case 'exhibit': yield* exhibit(s,signal); break;
  }
  yield;
  yield* s.apron();
  solids.push({x:stop.x,z:stop.z,radius:.85,top:s.y+s.peak+.046});
}

interface Verge {
  mark:TrailMark;
  index:number;
  tile:string;
  stop?:TrailStop;
  edition?:number;
}

/** Keep all original batches. A new verge shares the neighbouring batch
 * if the combined footprint still fits within one 128 m streaming cell.
 * Each final bounding sphere is computed from its own packed vertices. */
export function trailPlacements(marks:readonly TrailMark[],stops:readonly TrailStop[]):Verge[] {
  const upgrades=new Map<number,TrailStop>();
  for (const stop of stops) if (stop.replaces!==undefined) upgrades.set(stop.replaces,stop);
  const cells=new Map<string,{west:number;east:number;south:number;north:number}>();
  function assign({x,z}:TrailMark,add:boolean) {
    let key=Math.floor(x/128)+','+Math.floor(z/128);
    if (add && !cells.has(key)) {
      let score=Infinity;
      for (const [name,b] of cells) {
        const w=Math.max(x,b.east)-Math.min(x,b.west),d=Math.max(z,b.north)-Math.min(z,b.south);
        if (w>128 || d>128 || w*w+d*d>=score)continue;
        key=name;score=w*w+d*d;
      }
    }
    const box=cells.get(key);
    if (box) {
      box.west=Math.min(x,box.west); box.east=Math.max(x,box.east);
      box.south=Math.min(z,box.south); box.north=Math.max(z,box.north);
    } else cells.set(key,{west:x,east:x,south:z,north:z});
    return key;
  }
  const sites:Verge[]=marks.map((mark,index)=>({mark,index,stop:upgrades.get(index),tile:assign(mark,false)}));
  for (const stop of stops) if(stop.replaces===undefined) {
    sites.push({mark:stop,index:-1,stop,tile:assign(stop,true)});
  }
  // Stagger silhouettes and handedness within each local craft tradition.
  // Use stable survey order, independent of frame rate or terrain resolution.
  const counts=new Map<string,number>();
  for(const site of sites) if(site.stop) {
    const family=site.stop.region+'-'+site.stop.kind;
    site.edition=counts.get(family)??0;
    counts.set(family,site.edition+1);
  }
  return sites;
}
