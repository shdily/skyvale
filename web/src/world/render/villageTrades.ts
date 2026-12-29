import * as THREE from 'three';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { Craft, cream, ink, lamp, oak, teal, trim, vermilion, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';
import type { HeightAt } from './renderedGround';
import { assembleFishingBoat } from './watersideLife';

export type SceneryPart = {
  mesh: THREE.Mesh;
  animate?: (time: number) => void;
};

export type PlaceProp = (name: string, batch: Craft, x: number, y: number, z: number) => SceneryPart;

export type Footprint = {
  x: number; z: number; radius: number; top: number;
  footing: { halfX: number; halfZ: number };
};

const brass='#db9553', mint='#a0d87d', jade='#237d58', violet='#69518f';
const pi=Math.PI;

function bloom(c:Craft,x:number,y:number,z:number,r:number,index:number) {
  const dye=['#f03452','#ffad29','#fff0e4','#ef6f35'][index%4];
  c.beam(jade,[x+.05,y-.53,z],[x,y,z],.033,0);
  for(const s of [-1,1]) {
    c.panel(s===1 ? mint : jade,0,[x,y-.4,z],[x+s*.22,y-.15,z+.03],[x+s*.2,y-.28,z+.06]);
  }
  for(let i=0;i<6;i++){
    const a=i*pi/3+index*1.7;
    const petal=(d:number,t:number,b:number):Point=>[
      x+r*d*Math.cos(a+t),y+r*d*Math.sin(a+t),z+b*r,
    ];
    c.panel(dye,0,[x,y,z],petal(.86,-.54,.26),petal(1.17,.04,.49),petal(.86,.54,.26));
  }
  c.jewel('#ffc849',x,y,z+.035,r*.41,r*.41,r*.37,LAMP);
}

// Curved striped canvas, stitched fringe and spoke wheels.
function* flowerCart(c:Craft) {
  for(const s of [-1,1]) {
    yield;
    const x=s*1.16;
    c.ring(ink,x,.63,0,.61,pi/2);
    c.jewel(brass,x,.63,0,.164,.172,.172);
    c.beam(oak,[x*.88,.63,0],[x*1.16,.63,0],.169);
    yield;
    for(let j=0;j<5;j++) {
      const a=j*pi/5,u=.59*Math.sin(a),v=.59*Math.cos(a);
      c.beam(brass,[x,.63+u,v],[x,.63-u,-v],.064);
    }
    yield;
    for(const t of [-1,1]) {
      c.beam(oak,[s*.98,-.032,t*.65],[s*.98,.89,t*.6],.102);
      c.beam(oak,[s*.98,.86,t*.6],[s*.98,2.53,t*.64],.094);
      c.jewel(trim,s*.98,2.58,t*.64,.13);
    }
    c.box(brass,0,1.004,s*.71,2.32,.27,.066,WOOD);
    c.box(trim,0,1.147,s*.71,2.36,.051,.076);
    c.box(oak,s*1.1,1,0,.11,.245,1.43,WOOD);
  }
  yield;
  c.box(oak,0,.85,0,2.31,.215,1.49,WOOD);
  // Gilt inlay and a hand-painted blossom inset.
  c.box(brass,0,.799,.754,2.37,.055,.052);
  for(let i=-3;i<=3;i++)c.jewel(trim,i*.27,.982,.766,.044);
  c.ring(trim,0,.965,.811,.156);
  c.jewel(cream,0,.965,.812,.084,.095,.046);
  for(let i=0;i<7;i++) {
    yield;
    const x=(i-3)*.372,dye=i%2 ? cream : vermilion;
    const at=(s:number,a:number):Point=>[x+.186*s,2.52+.48*Math.cos(a),.98*Math.sin(a)];
    for(let j=-4;j<4;j++) {
      const a=j*pi/8,b=a+pi/8;
      c.panel(dye,FABRIC,at(-1,a),at(-1,b),at(1,b),at(1,a));
      if(!c.compact && (i===0||i===6)) {
        const s=i===0 ? -1 : 1;
        c.beam(trim,at(s,a),at(s,b),.045);
      }
    }
    for(const s of [-1,1]){
      const z=s*.98;
      c.panel(dye,FABRIC,[x-.186,2.52,z],[x+.186,2.52,z],[x+.186,2.33,z],[x-.186,2.33,z]);
      c.panel(dye,FABRIC,[x-.186,2.33,z],[x+.186,2.33,z],[x,2.18,z]);
    }
  }
  for(const i of [-1,0,1]) {
    yield;
    c.taper(i ? '#d96440' : teal,i*.65,1.27,-.26,.304,.52,WOOD);
    c.column(trim,i*.65,1.52,-.26,.235,.054);
    for(let j=0;j<(c.compact?3:5);j++) {
      yield;
      const a=2.4*j;
      bloom(c,i*.65+Math.cos(a)*.22,1.75+.25*Math.sin(a),-.16+.054*j,.164,4+i+j);
    }
  }
  for(let i=-4;i<=4;i++)for(const j of [0,1]) {
    yield;
    const x=.21*i,z=.26+.23*j;
    c.jewel(i<0?'#ff7641':'#f4c94b',x,1.135,z,.139);
    if(!c.compact)c.jewel(jade,x+.052,1.23,z,.078,.041,.037);
  }
}

const BLADE_RADIUS=.91;
function pinwheel(c:Craft) {
  for(let i=0;i<6;i++) {
    const a=i*pi/3;
    const at=(r:number,t:number,z:number):Point=>[Math.sin(a+t)*r,Math.cos(a+t)*r,z];
    const fold=at(.68,.42,.19),tip=at(BLADE_RADIUS,0,.06);
    c.panel([vermilion,teal,trim][i%3],FABRIC,[0,0,0],fold,tip);
    c.panel(cream,FABRIC,[0,0,0],fold,at(.48,.88,.02));
  }
  c.jewel(trim,0,0,.131,.164,.164,.118);
}

// A stretcher seen from the footpath. The corners tuck into the two
// rails. Each seam slopes into the darker backing between the staves.
function stretcher(c:Craft) {
  const colors=['#9b4e32','#ba7141','#bf7849','#a85b37','#b9663b','#975335'];
  for(let j=0;j<colors.length;j++){
    const x=-.984+j*.328;
    const a:Point=[x,1.044,.281],b:Point=[x+.042,1.044,.245];
    const d:Point=[x+.328,1.044,.281];
    const top=([u,,v]:Point):Point=>[u,2.317,v];
    c.panel('#743729',WOOD,a,top(a),top(b),b);
    c.panel(colors[j],WOOD,b,top(b),top(d),d);
  }
  for(const y of [1.032,2.328]) {
    c.box('#8f472e',0,y,.25,2,.107,.132,WOOD);
    for(const side of [-1,1]){
      const x=side*.886;
      c.panel(ink,WOOD,[x-.09,y-.056,.183],[x-.09,y+.056,.183],
        [x+.09,y+.056,.183],[x+.09,y-.056,.183]);
      const rim=(i:number):Point=>[x+.046*Math.cos(pi*i/3),y+.046*Math.sin(pi*i/3),.181];
      for(let i=0;i<6;i++)c.panel(i<3?trim:brass,0,rim(i),[x,y,.151],rim(i+1));
    }
  }
  // A folded corner brace with a cord stretched to the centre cleat.
  for(const s of [-1,1]){
    c.panel('#d69657',WOOD,[s*.98,1.075,.213],[s*.98,1.409,.249],[s*.649,1.075,.213]);
    c.beam(cream,[s*.852,2.306,.21],[0,1.79,.223],.03,FABRIC);
  }
  c.box(teal,0,1.782,.234,.16,.146,.13,WOOD,pi/4);
}

function* painter(c:Craft) {
  // Easel with a miniature view of the lake, including its needle spires.
  for(const sign of [-1,1]){
    yield;
    c.beam(oak,[.84*sign,-.03,.22],[0,2.84,.22],.11);
    c.beam(oak,[0,2.18,.22],[.43*sign,-.03,-.82],.083);
  }
  c.box(brass,0,.91,.32,2.19,.13,.47,WOOD);
  c.box(ink,0,1.68,.33,2.03,1.46,.092,WOOD);
  yield;
  stretcher(c);
  c.box(cream,0,1.68,.39,1.94,1.38,.044,FABRIC);
  // Translucent-looking washes use the same opaque paint as the rest
  // of the village. Only the raised sun catches the evening light.
  const wash=(color:string,y:number,high:number,z:number,x=0,w=1.81)=>{
    c.panel(color,0,[x-w*.5,y,z],[x+w*.5,y,z],[x+w*.5,high,z],[x-w*.5,high,z]);
  };
  wash('#aadfd7',1.06,1.812,.42);
  wash('#86d0e2',1.812,2.076,.42);
  wash('#67afce',2.076,2.30,.42);
  const sun=(j:number):Point=>[-.55+.173*Math.cos(j*pi/6),2.026+.173*Math.sin(j*pi/6),.419];
  for(let j=0;j<12;j++)c.panel('#ffdf8e',LAMP,[-.55,2.026,.452],sun(j),sun(j+1));
  for(let i=-3;i<=3;i++){
    yield;
    const x=i*.213,h=1.7+.233*Math.sin(i*2.7),z=.433+.0029*(i+3);
    c.panel(i%2?'#568ea5':'#5378a2',0,[x-.264,1.39,z],[x+.264,1.39,z],[x,h,z]);
  }
  wash('#288292',1.132,1.584,.453,0,1.802);
  wash('#68bbc2',1.53,1.588,.458,0,1.802);
  for(const i of [-1,0,1]) {
    yield;
    const x=i*.216+.2,h=i===0?.39:.174;
    wash(cream,1.473,1.473+h,.469,x,.195);
    c.panel('#414366',0,[x-.144,1.47+h,.481],[x+.144,1.47+h,.481],[x,1.72+h,.481]);
    if(!c.compact)wash('#8dd4dd',1.232,1.443,.467,x,.118);
  }
  for(let i=0;i<5;i++){
    const x=-.5+.16*i;
    const rim=(j:number):Point=>[x+.078*Math.cos(pi*j/3),.973,.49+.061*Math.sin(pi*j/3)];
    const color=[trim,teal,cream,vermilion,violet][i];
    for(let j=0;j<6;j++)c.panel(color,0,[x+.014,1.049,.491],rim(j+1),rim(j));
  }
  c.taper(teal,.7,1.09,.44,.143,.25,WOOD);
  for(let i=-1;i<2;i++) {
    yield;
    c.beam(brass,[.7,1.14,.453],[.7+i*.146,1.447,.508],.025);
    c.puff(ink,.7+i*.146,1.461,.508,.037,.066,.037);
  }
}

function counterBoards(c:Craft) {
  c.box(oak,0,.879,0,2.28,.158,1.38,WOOD);
  const timber=['#a55333','#bf703b','#ad5d37','#c77942','#a4542b'];
  const cuts=[0,.018,.258,.276];
  for(let i=0;i<5;i++) {
    const z=-.69+i*.276;
    const board=(s:number,j:number):Point=>[s*1.14,(j===1||j===2)?.98:.958,z+cuts[j]];
    for(let j=0;j<3;j++)c.panel(j===1?timber[i]:j===0?ink:'#d48d4b',WOOD,
      board(-1,j),board(-1,j+1),board(1,j+1),board(1,j));
    for(const s of [-1,1])c.panel(oak,WOOD,board(s,0),board(s,1),board(s,2),board(s,3));
  }
  // The runner folds down over the counter, behind the hanging shop sign.
  const edge=(r:number,x:number):Point=>[x,r===2?.892:.985,r?.697:-.007];
  for(const s of [-1,1]){
    const x=s*.832;
    for(let j=0;j<2;j++) {
      c.panel('#296571',FABRIC,edge(j,0),edge(j,x),edge(j+1,x),edge(j+1,0));
      c.panel('#e8ab51',FABRIC,edge(j,x),edge(j,x+s*.026),edge(j+1,x+s*.026),edge(j+1,x));
    }
  }
  for(let i=-2;i<=2;i++){
    const x=.313*i;
    const corner=(j:number):Point=>[x+.126*Math.sin(pi*j/2),.99,.482+.099*Math.cos(pi*j/2)];
    for(let j=0;j<4;j++)c.panel(j%2?'#6fba92':'#d5c27a',FABRIC,
      [x,.996,.482],corner(j),corner(j+1));
  }
}

// Turn the glaze, label, shoulder and lip around a shared profile.
// The foot is seated inside the board. The top is sealed by a lid.
type Band=readonly [height:number,radius:number,color:string,finish:number];
function teaJar(c:Craft,x:number,z:number,profile:readonly Band[]) {
  const ring=profile.map(([y,r])=>Array.from({length:8},(_,i):Point=>
    [x+r*Math.sin((i+.5)*pi/4),y,z+r*Math.cos((i+.5)*pi/4)]));
  for(let j=1;j<profile.length;j++){
    const [,,color,kind]=profile[j];
    const a=ring[j-1],b=ring[j];
    for(let i=0;i<8;i++)c.panel(color,kind,a[i],a[(i+1)%8],b[(i+1)%8],b[i]);
  }
  const cap=ring[ring.length-1];
  for(let i=1;i<7;i++)c.panel(trim,0,cap[0],cap[i],cap[i+1]);
}

function* teaBooth(c:Craft) {
  for(const s of [-1,1]){
    yield;
    const x=s*.959;
    c.beam(oak,[x,-.048,-.56],[x,2.78,-.56],.14);
    c.beam(oak,[x,-.048,.56],[x,1,.56],.14);
    c.beam(oak,[x,2.14,-.56],[x,2.58,.54],.079);
    c.box(trim,x,2.36,-.56,.179,.081,.179);
    c.pennant('#609d65',[x,2.78,.54],[x,2.43,.54],[x*1.49,2.51,.54]);
  }
  counterBoards(c);
  c.box(brass,0,.68,.502,2.17,.289,.088,WOOD);
  yield;
  for(let j=-2;j<=2;j++){
    c.box(j%2?teal:cream,.42*j,.642,.647,.419,.48,.051,FABRIC);
    c.jewel(j%2?cream:teal,.42*j,.611,.692,.071,.143,.038);
  }
  c.box(oak,0,1.22,-.427,2.15,.49,.356,WOOD);
  c.box(teal,0,1.464,-.427,2.19,.071,.383);
  for(const s of [-1,1]){
    yield;
    const fold:Point=[s*1.19,2.66,-.815];
    c.panel(teal,FABRIC,[0,3.23,-.815],fold,[s*1.19,2.524,.814],[0,3.094,.814]);
    c.panel('#6db898',FABRIC,[0,3.094,.814],[s*1.19,2.524,.814],[0,2.524,.814]);
    c.beam(trim,[0,3.094,.824],[s*1.19,2.524,.824],.077);
  }
  c.beam(ink,[-1.22,2.55,.68],[1.22,2.55,.68],.082);
  for(let i=-2;i<=2;i++) {
    yield;
    const x=i*.407,h=i%2 ? 2.13 : 2.245;
    c.beam(brass,[x,2.56,.685],[x,h,.685],.021);
    c.jewel(i%2 ? lamp : '#a7f7cf',x,h,.685,.109,.157,.109,LAMP);
    c.puff(trim,x,h-.16,.685,.062,.075,.062);
    const band=i%2?mint:cream, glaze=i===2?'#ee9749':'#a5f9cc';
    teaJar(c,x,-.354,[[1.493,.148,ink,WOOD],[1.615,.142,'#3e4162',WOOD],
      [1.748,.135,band,FABRIC],[1.785,.109,'#343854',0],[1.835,.157,brass,0]]);
    teaJar(c,x*.792,.226,[[.979,.079,teal,0],[1.114,.146,glaze,LAMP],
      [1.259,.059,i%2?'#62c2b2':glaze,LAMP],[1.365,.052,teal,0],[1.406,.065,brass,0]]);
  }
  c.ring(trim,0,2.824,.892,.196);
  c.jewel('#d5fda3',0,2.824,.91,.094,.154,.059,LAMP);
}

function* prospectorsCrate(c:Craft){
  for(const s of [-1,1]) {
    yield;
    c.box(oak,s*.616,.371,0,.114,.817,1.154,WOOD);
    for(const y of [.14,.396,.652])c.box(brass,0,y,s*.515,1.191,.231,.082,WOOD);
    for(const j of [-1,1])c.box(ink,s*.589,.389,j*.509,.189,.796,.185,WOOD);
    c.box(trim,0,.772,s*.519,1.39,.052,.198);
  }
  c.box(ink,0,.648,0,1.114,.24,.975);
  for(let i=-1;i<=1;i++)for(const j of [-1,1]) {
    yield;
    const x=i*.316,z=j*.191,h=(j>0?.45:.93)+.25*Math.cos(i*4+j),r=.194;
    const point=(a:number,t:number):Point=>[x*(1+.6*t)+Math.cos(a)*r,.725+h*t,z*(1+t)+Math.sin(a)*r];
    for(let k=0;k<5;k++){
      const a=k*pi*.4,b=a+pi*.4;
      c.panel([violet,'#8a78dc','#76cfe2'][(k+i+1)%3],0,point(a,0),point(b,0),point(b,.79),point(a,.79));
      c.panel(j===1?'#8de6ee':'#cca2ff',LAMP,point(a,.79),point(b,.79),[x*1.6,.725+h,z*2]);
    }
  }
}

/** Place each working area beside the main avenue. Use the bounds of the
 * actual mesh for walking, camera and flight. Preserve paths through the centre. */
export function villageTrades(place:PlaceProp,ground:HeightAt,compact:boolean,obstacles:Footprint[]) {
  const steps = assembleVillageTrades(place, ground, compact, obstacles);
  while (!steps.next().done) { /* synchronous entry */ }
}

export function* assembleVillageTrades(place:PlaceProp,ground:HeightAt,compact:boolean,obstacles:Footprint[]): Generator<void, void> {
  function* stall(id:string,name:string,dx:number,dz:number,make:(c:Craft)=>Generator<void>,sweep=0){
    yield;
    const camp=ADVENTURE_CAMPS[id],x=camp.x+dx,z=camp.z+dz,y=ground(x,z);
    const c=new Craft(compact);
    yield* make(c);
    yield;
    const {mesh}=place(name,c,x,y,z);
    yield;
    mesh.geometry.computeBoundingBox();
    const b=mesh.geometry.boundingBox!;
    // Include the full sweep of a moving blade, not just the pot below it.
    const minX=Math.min(b.min.x,-sweep);
    const halfX=(Math.max(b.max.x,sweep)-minX)*.5,halfZ=(b.max.z-b.min.z)*.5;
    obstacles.push({x:x+minX+halfX,z:z+b.min.z+halfZ,top:y+b.max.y,
      radius:Math.hypot(halfX,halfZ),footing:{halfX,halfZ}});
    return mesh.position;
  }

  yield* stall('sector-start','听风花车',-4.61,-5.8,flowerCart);
  const p=yield* stall('sector-start','风车花坛',4.38,-3.33,function* (c){
    c.column('#a47458',0,.205,0,.683,.523,STONE);
    c.column(trim,0,.483,0,.728,.11);
    c.column(ink,0,.541,0,.648,.05);
    c.column(oak,0,1.97,0,.077,2.96,WOOD);
    for(let i=0;i<9;i++){
      yield;
      const a=i*2.4,r=i<5?.432:.288;
      bloom(c,r*Math.sin(a),1.07+.186*Math.cos(5*a),r*Math.cos(a),.209,i);
    }
    c.jewel(trim,0,3.442,0,.115);
    c.beam(ink,[0,2.516,0],[0,2.516,.276],.091);
  },BLADE_RADIUS);
  yield;
  const blades=new Craft(compact);
  pinwheel(blades);
  yield;
  const rotor=place('纸风车',blades,p.x,p.y+2.516,p.z+.203);
  rotor.animate=time=>{rotor.mesh.rotation.z=time*1.34;};

  yield* stall('sector-arch','白汀画架',-4.25,-3.67,painter);
  yield* stall('sector-arch','草木茶摊',4.79,-7.32,teaBooth);
  yield* stall('sector-deep','暮岩造船台',-4.77,-5.3,function* (c){
    yield* assembleFishingBoat(c,.978,.55,'#764483');
    for(const s of [-1,1]) {
      c.box(oak,0,.49,s*.853,2.15,.164,.19,WOOD);
      for(const t of [-1,1])c.beam(oak,[1.04*t,-.022,s*.853],[.593*t,.93,s*.853],.142);
    }
  });
  yield* stall('sector-deep','潮汐晶箱',4.01,-2.15,prospectorsCrate);
}
