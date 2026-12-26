import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WATER, WOOD, type Craft, type Point } from './marketCraft';
import { barrel, brass, cherry, Facade, jade, navy, pi, sides, turn, type StreetArt } from './townDetail';
import { bridgeMax, bridgeMin, bridgeRise, BRIDGES, CANAL, WHEEL } from './townPlan';

function crossing(art:StreetArt, x:number, w:number) {
  const {base:c,near:n}=art;
  const pt=(i:number,u:number,h=0):Point=>{
    const z=bridgeMin+i;
    return [x+u,bridgeRise(z)+h,z];
  };
  const length=bridgeMax-bridgeMin;
  const hull=w>5?cherry:jade;
  for(let i=0;i<length;i++) {
    const depth=i%2?'#b36e44':'#cf8856';
    c.panel(depth,WOOD,pt(i,-w/2),pt(i+1,-w/2),pt(i+1,w/2),pt(i,w/2));
    n.panel(ink,WOOD,pt(i+.015,-w/2,.008),pt(i+.054,-w/2,.008),pt(i+.054,w/2,.008),pt(i+.015,w/2,.008));
    for(const side of sides) {
      const u=side*w/2;
      c.panel(ink,WOOD,pt(i,u),pt(i,u,-.45),pt(i+1,u,-.45),pt(i+1,u));
      n.panel(brass,0,pt(i,u-.28*side,.015),pt(i+1,u-.28*side,.015),
        pt(i+1,u-.34*side,.015),pt(i,u-.34*side,.015));
      if(i%2===0)n.beam(hull,pt(i+1,u),pt(i+1,u,1.07),.099);
    }
  }
  for(const side of sides) {
    const u=side*w/2;
    for(let i=0;i<=length;i+=2) {
      c.beam(ink,pt(i,u,-.099),pt(i,u,1.18),.25);
      n.box(brass,...pt(i,u,.89),.287,.126,.287);
      c.jewel(i===0||i===length?lamp:trim,...pt(i,u,1.262),.195,.199,.195,LAMP);
      if(i===length)break;
      c.beam(hull,pt(i,u,1.046),pt(i+2,u,1.046),.181);
      c.beam(hull,pt(i,u,.223),pt(i+2,u,.223),.163);
      const left=pt(i+.31,u,.61),right=pt(i+1.69,u,.61);
      n.panel(hull,WOOD,left,pt(i+1,u,.269),right,pt(i+1,u,.96));
      n.panel(trim,0,pt(i+.679,u+.022,.61),pt(i+1,u+.022,.42),pt(i+1.321,u+.022,.61),pt(i+1,u+.022,.8));
    }
  }
}

// Keep the paddle wheel in its own local frame. Only the axle rotates,
// while the working platform, waterline and foam remain at the mill.
export function paddleWheel(c:Craft) {
  const count=16;
  const pt=(i:number,r:number,z:number):Point=>[Math.cos(turn*i/count)*r,Math.sin(turn*i/count)*r,z];
  for(const s of sides){
    const z=1.14*s;
    for(let i=0;i<count;i++) {
      for(const r of [2.73,4.46]) {
        c.panel(r>4?oak:'#a75b33',WOOD,pt(i,r-.28,z),pt(i+1,r-.28,z),pt(i+1,r+.24,z),pt(i,r+.24,z));
        c.panel(ink,WOOD,pt(i,r+.24,z),pt(i+1,r+.24,z),pt(i+1,r+.24,z-s*.3),pt(i,r+.24,z-s*.3));
        c.panel(ink,WOOD,pt(i,r-.28,z),pt(i+1,r-.28,z),pt(i+1,r-.28,z-s*.3),pt(i,r-.28,z-s*.3));
      }
      c.beam(ink,pt(i,.11,z-.16*s),pt(i,4.619,z-.16*s),.287);
      if(!c.compact || i%2===0)c.jewel(brass,...pt(i,4.45,z+.086*s),.14);
      if(s>0) {
        c.panel('#c88352',WOOD,pt(i-.12,3.94,-1.4),pt(i-.12,3.94,1.4),
          pt(i,WHEEL.r,1.4),pt(i,WHEEL.r,-1.4));
        c.beam('#4b3933',pt(i,WHEEL.r,-1.54),pt(i,WHEEL.r,1.54),.164);
      }
    }
  }
  c.column(ink,0,0,0,1.07,2.39,WOOD,pi/2,0);
  c.column(brass,0,0,-1.245,.812,.24,0,pi/2,0);
  c.column(navy,0,0,-1.49,.56,.31,0,pi/2,0);
  c.jewel(trim,0,0,-1.79,.41,.41,.36);
}

function dyeYard(art:StreetArt) {
  const {base:c,near:n}=art;
  const blues=['#224e87','#23959b','#b8374b'];
  for(const [i,x] of [-75,-69,-63].entries()) {
    barrel(c,x,.014,26,1.81,1.51,blues[i]);
    const f=new Facade(art,x,26,pi);
    const hue=['#558edd','#56bebc','#e66668'][i];
    const pt=(s:number,t:number)=>f.point(.602*s,1.56-1.13*Math.max(0,t-.58),
      t<.59?1.86*t/.58:1.86-.116*(t-.58));
    n.panel(hue,FABRIC,pt(-1,0),pt(1,0),pt(1,.58),pt(-1,.58));
    n.panel(hue,FABRIC,pt(-1,.58),pt(1,.58),pt(1,1.31),pt(-1,1.31));
    f.diamond(n,cream,0,1.14,.584,.541,1.895);
    n.beam(oak,[x+1.43,.09,26.65],[x-.86,2.07,25.21],.117);
  }
  const f=new Facade(art,-99,26.5,pi);
  for(const x of [-108,-90]) {
    c.box(ink,x,2.96,26.5,.342,5.92,.34,WOOD);
    c.box(brass,x,5.68,26.5,.455,.375,.45);
  }
  const rail=(u:number)=>5.16+u*u*.0062;
  for(let i=0;i<11;i++) {
    const u=1.579*(i-5),l=u-.733,r=u+.733,top=rail(u),h=1.67+.43*Math.sin(i*2.4);
    c.beam(oak,f.point(u-.91,rail(u-.91)),f.point(u+.92,rail(u+.92)),.112);
    const hue=[navy,jade,'#4789b1',cherry,'#c97943'][i%5];
    for(const side of sides) {
      const offset=side*.075;
      c.panel(hue,FABRIC,f.point(l,rail(l)),f.point(r,rail(r)),f.point(r,top-h,offset),f.point(l,top-h,offset));
      for(const v of [.19,.83])f.paint(n,cream,u,top-h*v,1.463,.084,side*.097,FABRIC);
      f.diamond(n,trim,u,top-.47*h,.565,.435,side*.11);
    }
  }
}

export function canal(art:StreetArt) {
  const {base:c,near:n}=art;
  const {west,east,north,south}=CANAL;
  const mid=(north+south)/2;
  c.panel('#2996ac',WATER,[west,-.043,north],[west,-.043,south],[east,-.043,south],[east,-.043,north]);
  // Split the low banks at the gangways, then let the parapets follow the
  // actual arched deck. The eye can see the water right under the bridge.
  let from:number=west;
  for(const b of [...BRIDGES,{x:east,w:0}]) {
    const to=b.x-b.w*.5;
    for(const z of [north,south]) {
      const u=(from+to)/2,w=to-from;
      c.box('#96765e',u,.049,z,w,.55,.805,STONE);
      c.box('#d9b37f',u,.349,z,w,.162,.93,STONE);
      for(let x=from+.5;x<to-.42;x+=2.8) {
        n.box('#e3bf8c',x,.36,z,.8,.348,.944,STONE);
        n.jewel('#749146',x,.39,z,.43,.31,.314);
        n.jewel(x%3<-1?cream:'#ff817e',x-.11,.64,z,.155,.14,.143);
      }
    }
    if(b.w)crossing(art,b.x,b.w);
    from=b.x+b.w*.5;
  }
  for(const x of [west,east]){
    c.box('#927461',x,.046,mid,.816,.55,south-north,STONE);
    c.box('#c9aa74',x,.35,mid,.93,.184,south-north,STONE);
  }
  for(let i=0;i<51;i++){
    const x=west+1+(i*7.37)%(east-west-2), z=mid+3.11*Math.sin(i*2.37);
    const p=(u:number,v:number):Point=>[x+u,-.018,z+v];
    n.panel('#98dfe0',WATER,p(-.75,.015),p(.27,-.081),p(.79,.021),p(.18,.066));
    if(i%3===0){
      const v=z+(z>mid?-.48:.48);
      n.jewel('#73b358',x,-.004,v,.64,.066,.398);
      for(let j=-1;j<=1;j++)n.jewel(j?'#ff9c9f':'#fff3ab',x+.133*j,.07,v,.11,.25,.16,LAMP);
    }
  }
  const {x,z}=WHEEL;
  c.column(oak,x,5.083,z+2.12,.53,4.51,WOOD,pi/2,0);
  c.box('#b3815e',x,.42,z+1.96,7.8,.85,.61,STONE);
  for(const side of sides)c.beam(ink,[x+3.46*side,.21,z+1.92],[x,5.13,z+1.92],.381);
  for(let i=0;i<19;i++){
    n.jewel(i%2?'#b5f2ed':'#5cc2cf',x+Math.sin(i*2.4)*2.16,.035,43.18+.29*Math.sin(i*5.5),.37,.273,.27,WATER);
  }
  dyeYard(art);
}
