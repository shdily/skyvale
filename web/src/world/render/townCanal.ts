import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WATER, WOOD, type Craft, type Point } from './marketCraft';
import { barrel, brass, cherry, Facade, jade, navy, pi, sides, turn, type StreetArt } from './townDetail';
import { bridgeMax, bridgeMin, bridgeRise, BRIDGES, CANAL, WHEEL } from './townPlan';

// Copper-bound oil lights mark the bridge entries. Low turned caps leave
// a clear view over the middle of the span towards the mill.
function cap(c:Craft,[x,y,z]:Point,lit:boolean) {
  const p=(i:number,r:number,h:number):Point=>[x+Math.sin(i*pi/3)*r,y+h,z+Math.cos(i*pi/3)*r];
  for(let i=0;i<6;i++){
    const band=(color:string,r:number,h:number,t:number,v:number,k=0)=>
      c.panel(color,k,p(i,r,h),p(i+1,r,h),p(i+1,t,v),p(i,t,v));
    if(lit){
      band(brass,.112,1.16,.183,1.235);
      band('#db712f',.183,1.235,.195,1.284,LAMP);
      band(lamp,.195,1.284,.171,1.397,LAMP);
      band('#bd632e',.171,1.397,.129,1.438,LAMP);
      c.panel(ink,WOOD,p(i,.129,1.438),p(i+1,.129,1.438),[x,y+1.497,z]);
    }else{
      band(brass,.186,1.154,.162,1.242);
      c.panel(i%2?trim:brass,0,p(i,.162,1.242),p(i+1,.162,1.242),[x,y+1.372,z]);
    }
  }
}

// Scalloped plantings sit on the coping. Individual shoots stand at
// different heights, with a dark side and a sun-facing fold.
function bankFlowers(c:Craft,x:number,z:number) {
  const angle=x*1.27+z*.63;
  const p=(i:number,j:number):Point=>[x+(i<2?1:-1)*(j ? .4 : .362),j ? .534 : .416,z+(i===0||i===3?1:-1)*(j ? .472 : .428)];
  for(let i=0;i<4;i++){
    const k=(i+1)%4;
    c.panel('#c28664',STONE,p(i,0),p(k,0),p(k,1),p(i,1));
  }
  c.panel('#e3bf8c',STONE,p(0,1),p(1,1),p(2,1),p(3,1));
  c.panel('#544334',0,[x-.34,.54,z-.345],[x+.34,.54,z-.345],[x+.34,.54,z+.345],[x-.34,.54,z+.345]);
  for(let j=0;j<7;j++){
    const a=angle+j*turn/7,s=Math.sin(a),v=Math.cos(a);
    const leaf=(r:number,d:number,h:number):Point=>[x+r*s+d*v,h,z+r*v-d*s];
    const root=leaf(.04,0,.536),tip=leaf(.358+.038*Math.cos(3*a),0,.622+.084*Math.sin(2*a));
    c.panel(j%2?'#428459':'#397352',FABRIC,root,leaf(.209,-.102,.603),tip);
    c.panel(j%2?'#79ad4e':'#9cb54b',FABRIC,root,leaf(.192,.104,.664),tip);
  }
  for(const side of sides){
    const u=x+.134*side,v=z+side*.093*Math.sin(angle),h=.712+side*.037+.023*Math.cos(angle);
    const hue=side>0?cream:Math.sin(angle)>0?'#f6685f':'#ef9855';
    const bud:Point=[u,h,v];
    c.panel('#497c48',FABRIC,[x-.028,.539,z+.04],[x+.032,.539,z-.04],bud);
    for(let j=0;j<5;j++) {
      const a=angle+turn*j/5;
      const petal=(t:number,r:number):Point=>[u+r*Math.sin(a+t),h+.43*r+.03*Math.cos(a),v+r*Math.cos(a+t)];
      c.panel(hue,FABRIC,bud,petal(-.531,.113),petal(0,.157),petal(.531,.113));
    }
    c.panel('#ffcf53',0,[u-.053,h+.025,v],[u,h+.026,v-.05],[u+.053,h+.025,v],[u,h+.026,v+.05]);
  }
}

function waterLily(c:Craft,x:number,z:number,phase:number) {
  const pad=(i:number):Point=>{
    const a=phase+i*.621;
    return [x+.519*Math.sin(a),.016+.012*Math.cos(a*3),z+.373*Math.cos(a)];
  };
  for(let j=0;j<9;j++)c.panel(j%3?'#508e50':'#73a74a',FABRIC,[x,.018,z],pad(j),pad(j+1));
  for(let j=0;j<10;j++){
    const a=phase+j*2.4,r=j<6 ? .238 : .119,h=j<6 ? .14 : .235;
    const at=(t:number,d:number,y:number):Point=>[x+r*d*Math.sin(a+t),y,z+r*d*Math.cos(a+t)];
    const root=at(0,.081,.018),tip=at(0,1,h);
    for(const s of sides)c.panel(s>0?'#f67e87':'#ffc2b4',FABRIC,root,at(s*.501,.78,h*.62),tip);
  }
  c.puff('#ffd679',x,.182,z,.082,.068,.081,LAMP);
}

function crossing(art:StreetArt, x:number, w:number) {
  const {base:c,near:n}=art;
  const pt=(i:number,u:number,h=0):Point=>{
    const z=bridgeMin+i;
    return [x+u,bridgeRise(z)+h,z];
  };
  const length=bridgeMax-bridgeMin;
  const hull=w>5?cherry:jade;
  for(let i=0;i<length;i++) {
    const depth=['#aa6844','#bf7e51','#b57546','#cf8856','#b36e44'][i%5];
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
      cap(c,pt(i,u),i===0||i===length);
      if(i===length)break;
      c.beam(hull,pt(i,u,1.046),pt(i+2,u,1.046),.181);
      c.beam(hull,pt(i,u,.223),pt(i+2,u,.223),.163);
      const left=pt(i+.31,u,.61),right=pt(i+1.69,u,.61);
      n.panel(hull,WOOD,left,pt(i+1,u,.269),right,pt(i+1,u,.96));
      n.panel(trim,0,pt(i+.679,u-side*.022,.61),pt(i+1,u-side*.022,.42),pt(i+1.321,u-side*.022,.61),pt(i+1,u-side*.022,.8));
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
      for(let x=from+.5;x<to-.42;x+=2.8)bankFlowers(n,x,z);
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
      waterLily(n,x,v,i*.71);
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
