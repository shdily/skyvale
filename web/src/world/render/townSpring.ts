import { cream, ink, oak, trim, FABRIC, LAMP, STONE, WOOD, type Craft, type Point } from './marketCraft';
import { brass, cherry, Facade, pi, sides, turn, type StreetArt } from './townDetail';
import { BLOSSOM_PLOTS, EAST_POST, SPRING_CARTS, SPRING_FRAMES } from './townPlan';
import { SHOPS } from './marketLayout';
import { gardenBranch, gardenCrown } from './painterly/gardenTrees';

const scarlet='#e82b27',orange='#ff8d27',vermilion='#ff4524',gold='#ffce57';
const pink=['#ad3651','#e65473','#ff96a5','#ffe1bd'];
const red=['#9f2c51','#d33651','#f76265','#ffbca8'];
const citrus=['#215346','#3c833d','#80af41','#b9d53e'];

// Silk panels curve up to the two caps. Leave a tiny tassel under every
// shade so even a lantern seen edge-on has a warm silhouette.
export function silkLight(c:Craft,x:number,y:number,z:number,r:number,rich=true) {
  if(rich) {
    const pt=(j:number,h:number,w:number):Point=>[x+r*w*Math.cos(j*pi/4),y+r*h,z+r*w*Math.sin(j*pi/4)];
    for(let i=0;i<8;i++) {
      const tint=i%2?scarlet:vermilion;
      for(const side of sides) {
        c.panel(tint,LAMP,pt(i,0,1),pt(i+1,0,1),pt(i+1,side,.56),pt(i,side,.56));
        c.panel(i%2?gold:brass,LAMP,pt(i,.88*side,.64),pt(i+1,.88*side,.64),
          pt(i+1,1.11*side,.54),pt(i,1.11*side,.54));
      }
    }
  } else c.puff(vermilion,x,y,z,r,r*1.1,r,LAMP);
  const p=(u:number,h:number,w:number):Point=>[x+r*u,y+r*h,z+r*w];
  for(const s of sides) {
    c.panel(gold,LAMP,p(-.28*s,-1,0),p(.26*s,-1,0),p(.19*s,-1.66,.089*s),p(-.19*s,-1.66,.089*s));
    c.panel(scarlet,LAMP,p(0,-1,.18*s),p(0,-1,-.18*s),p(0,-1.98,.08*s));
  }
  if(rich)c.puff(trim,x,y-1.28*r,z,.252*r,.269*r,.252*r,LAMP);
}

function silkKnot(f:Facade,u:number,y:number,r:number,depth:number) {
  const c=f.art.near;
  const p=(a:number,b:number,d=0):Point=>f.point(u+a*r,y+b*r,depth+d);
  f.diamond(c,cherry,u,y,2*r,2*r,depth,FABRIC);
  f.diamond(c,trim,u,y,1.55*r,1.55*r,depth+.035,LAMP);
  f.diamond(c,scarlet,u,y,1.27*r,1.27*r,depth+.056,FABRIC);
  f.diamond(c,gold,u,y,.68*r,.68*r,depth+.077,LAMP);
  for(const s of sides) {
    c.panel(cherry,FABRIC,p(.13*s,-.55),p(.45*s,-1.41),p(.37*s,-2.18),p(.08*s,-1.94));
    c.panel(trim,LAMP,p(.21*s,-1.05,.02),p(.37*s,-1.47,.02),p(.17*s,-1.39,.02));
    for(const end of sides){
      const a=.67*s,b=.67*end;
      f.ribbon(c,scarlet,u+a*r,y+b*r,u+.41*r*s,y+.41*r*end,.162*r,depth+.09);
      f.diamond(c,vermilion,u+a*r,y+b*r,.384*r,.38*r,depth+.11,LAMP);
    }
  }
}

function flower(c:Craft,x:number,y:number,z:number,r:number,color:string,seed:number) {
  const a=2.4*seed,cs=Math.cos(a),sn=Math.sin(a);
  const point=(j:number,w:number,h=0):Point=>{
    const t=j*turn/5,u=r*Math.cos(t)*w,v=r*Math.sin(t)*w;
    return [x+cs*u-sn*.43*v,y+h+.86*v,z+sn*u+cs*.43*v];
  };
  for(let j=0;j<5;j++)c.panel(color,LAMP,[x,y,z],point(j-.46,.618),point(j,1),point(j+.46,.618));
  c.panel(gold,LAMP,point(0,.39,.019),point(1.67,.39,.019),point(3.34,.39,.019));
}

function miniatureGarden(art:StreetArt,plot:typeof BLOSSOM_PLOTS[number],seed:number) {
  const [x,z,k,variant]=plot,{base:c,near:n}=art;
  const leaf=variant===0?pink:variant===1?red:citrus;
  c.taper('#ad6340',x,.367,z,1.226*k,.69,STONE);
  c.column(ivy(seed),x,.688,z,1.21*k,.206);
  const fork:Point=[x+.33*k*Math.cos(seed),2.67,z];
  gardenBranch(c,'#85422c',[x,.71,z],fork,.471*k);
  const turn=seed*1.37;
  const level=2.75+k*2.71;
  gardenCrown(c,leaf[0],x,level-.378*k,z,k*2.347,k*1.56,k*2.373);
  for(let j=0;j<5;j++) {
    const a=turn+j*2.4,s=Math.sin(a),t=Math.cos(a),v=.23+.32*(j%3);
    const px=x+1.65*k*s,pz=z+1.62*k*t;
    const root:Point=[px,level+(v-.62)*k,pz];
    if(j%2===0)gardenBranch(c,'#85422c',fork,root,.24*k,.087*k);
    gardenCrown(c,leaf[1+j%2],...root,1.636*k,1.46*k,1.514*k);
    if(!c.compact)gardenCrown(n,leaf[2+(j+1)%2],px-.18*k,root[1]+.843*k,pz+.09*k,1.212*k,1.051*k,1.414*k);
    const u=x+2.93*k*s,w=z+2.841*k*t;
    if(variant===2){
      n.puff(orange,u,root[1]-.44*k,w,.328*k,.331*k,.33*k,LAMP);
      n.puff(gold,u-.362*k,root[1]-.2*k,w+.258*k,.24*k,.245*k,.226*k,LAMP);
    }else{
      flower(n,u,root[1],w,.391*k,j%2?cream:'#ffc2c2',j+seed);
      if(!c.compact)flower(n,u-.3*s,root[1]-.684*k,w-.23*t,.237*k,'#ffdc7d',j+seed+2);
    }
    const baseX=x+.912*k*s,baseZ=z+.898*k*t;
    gardenCrown(n,ivy(j+seed),baseX,.789,baseZ,.42*k,.39*k,.487*k);
    if(!c.compact || j%2===0)flower(n,baseX,.983,baseZ,.29*k,j%2?cream:'#ff7053',seed+j);
  }
  gardenCrown(c,leaf[2],x,level+1.34*k,z,k*2.022,k*1.73,k*1.94);
  gardenCrown(n,leaf[3],x-.721*k,level+2.12*k,z-.33*k,1.279*k,1.047*k,1.24*k);
  if(seed%3===1) {
    const a=turn+pi/4,s=Math.sin(a)*2.07*k,t=Math.cos(a)*2.07*k;
    n.beam(ink,[x+s,level+.14,z+t],[x+s,level-1.51*k,z+t],.066);
    silkLight(n,x+s,level-1.64*k,z+t,.322*k,!c.compact);
  }
}

function ivy(i:number){return i%2?'#519124':'#83b644';}

function giftCart(art:StreetArt,cart:typeof SPRING_CARTS[number]) {
  const {base:c,near:n}=art;
  const [x,z,face,type]=cart;
  const color={flowers:'#cb294d',candy:'#d23326',fish:'#1d9986',knots:'#8e2963'}[type];
  const f=new Facade(art,x,z,face===1?0:pi);
  c.box(ink,x,.647,z,5.62,1.22,2.347,WOOD);
  c.box('#bd6432',x,1.309,z,5.94,.178,2.647,WOOD);
  f.paint(c,color,0,.723,5.63,.894,1.186,FABRIC);
  for(const v of [.27,1.18])f.paint(c,trim,0,v,5.61,.084,1.207);
  for(let i=-2;i<=2;i++){
    f.diamond(n,brass,i,.743,.782,.781,1.232);
    f.diamond(n,scarlet,i,.743,.641,.648,1.261);
    f.diamond(n,cream,i,.743,.374,.388,1.279,LAMP);
  }
  for(const side of sides) {
    f.plank(c,oak,side*2.72,2.17,.253,4.34,.257,-.88);
    c.ring(ink,...f.point(side*1.92,.609,-1.282),.58);
    f.banner(side*2.71,3.72,.741,1.56,scarlet,.95);
  }
  for(let i=-3;i<=3;i++){
    const a=(i-.5)*.923,b=a+.923;
    const p=(u:number,t:number):Point=>f.point(u,4.827+.039*u*u-.71*Math.abs(t)-.017*u*u*Math.abs(t),t*1.864);
    for(const s of sides)c.panel(i%2?color:cream,FABRIC,p(a,0),p(b,0),p(b,s),p(a,s));
    c.beam(trim,p(a,1),p(b,1),.1);
    if(i%2) {
      n.beam(oak,p(a+.458,.84),f.point(a+.458,3.618,1.471),.063);
      silkLight(n,...f.point(a+.458,3.646,1.471),.341,true);
    }
  }
  if(type==='candy') {
    for(const s of sides){
      const a=x+s*1.257;
      c.taper('#b44e21',a,1.663,z,.672,.562,WOOD);
      for(let i=-2;i<=2;i++) {
        const r=i*.331,u=a+r,v=z+.202*(i%2);
        n.beam(cream,[a+r*.314,1.902,z],[u,2.876,v],.058);
        for(let j=0;j<3;j++)
          n.puff(j%2?'#d8252c':vermilion,u-.021*r*j,2.881-j*.293,v,.175,.18,.171,LAMP);
      }
    }
  }else if(type==='flowers'){
    for(let i=-2;i<=2;i++){
      const a=x+i*.967,y=2.21+.228*Math.cos(i*3.43);
      c.taper('#eb9857',a,1.663,z,.433,.562,WOOD);
      n.puff('#759236',a,y,z,.55,.617,.59);
      for(let k=-1;k<=1;k++)flower(n,a+k*.242,y+.056-.058*k,z+face*.476,.316,
        [cream,'#ff6161',gold][(i+2)%3],2.65+.116*k);
    }
  }else if(type==='knots') {
    for(let i=-2;i<=2;i++){
      c.beam(ink,f.point(i,4.67),f.point(i,3.149),.059);
      silkKnot(f,i,2.877,.489,0);
    }
  }else {
    for(let i=-1;i<=1;i++) {
      const a=i*1.492;
      f.ribbon(n,brass,a,4.69,a,2.872,.054,.112);
      const p=(u:number,v:number):Point=>f.point(a+u,2.613+v,.031);
      c.panel(i%2?cherry:orange,LAMP,p(-.674,.433),p(-.26,0),p(-.674,-.454),p(-.513,0));
      c.puff(i%2?vermilion:orange,...f.point(a+.157,2.613),.619,.415,.425,LAMP);
      n.puff(cream,...f.point(a+.377,2.692,.341),.164,.163,.127,LAMP);
      n.puff(ink,...f.point(a+.392,2.708,.421),.091,.09,.082);
      n.puff(trim,...f.point(a-.119,2.387,.284),.233,.099,.129,LAMP);
    }
  }
}

export function springQuarter(art:StreetArt,quadrant:number){
  const zone=(x:number,z:number)=>x<-107?0:x<-49?1:z<0?2:3;
  if(quadrant===2)eastWelcome(art);
  for(const shop of SHOPS)if(zone(shop.x,shop.z)===quadrant&&shop.style!=='tower') {
    const front=shop.z-Math.sign(shop.z)*(shop.d*.5+.65);
    const face=shop.z<0?1:-1;
    if(shop.style==='hip'||shop.style==='arcade'||shop.style==='dormer') {
      // The chimney swallows sit directly on the capped hip ridge.
      const y=shop.h+(shop.style==='hip'?2.64:3.88)+.14;
      swallows(art.near,shop.x+.134*shop.w,y,shop.z);
    }
    if(shop.h>8&&shop.style!=='dormer')
      dryingRack(art.near,shop.x,shop.h-.43,front,face,shop.trim);
  }
  for(const x of SPRING_FRAMES)if(zone(x,0)===quadrant)marketLanternGate(art,x);
  for(const [i,plot] of BLOSSOM_PLOTS.entries())if(zone(plot[0],plot[1])===quadrant)
    miniatureGarden(art,plot,i);
  for(const cart of SPRING_CARTS)if(zone(cart[0],cart[1])===quadrant)
    giftCart(art,cart);
}

/** Two swallows and a shallow nest. Centre y is the bearing surface. */
export function swallows(c:Craft,x:number,y:number,z:number) {
  c.taper(oak,x,y+.093,z,.463,.196,WOOD);
  for(let j=0;j<8;j++){
    const a=j*pi/4,b=a+1.05;
    c.beam(j%2?brass:oak,[x+.411*Math.cos(a),y+.185,z+.411*Math.sin(a)],
      [x+.406*Math.cos(b),y+.211,z+.406*Math.sin(b)],.054);
  }
  for(const s of sides){
    const u=x+s*.179,v=y+.287+(s<0?.043:0);
    c.puff(ink,u,v,z,.165,.164,.247);
    c.puff(cream,u,v-.028,z+.093,.143,.118,.182);
    c.puff('#253d61',u,v+.131,z+.116,.142,.121,.143);
    c.puff(gold,u,v+.119,z+.258,.062,.036,.075);
    for(const t of sides){
      c.puff(ink,u+t*.088,v+.149,z+.221,.022,.022,.019);
      c.panel('#233864',FABRIC,[u,v,z-.061],[u+t*.11,v+.029,z-.08],
        [u+t*.15,v+.128,z-.493]);
    }
  }
}

/** Laundry is pegged under a supported eave. Only the loose triangle
 * tips take the shared wind displacement of the pennant material. */
export function dryingRack(c:Craft,x:number,y:number,z:number,face:number,dye:string) {
  const h=(u:number)=>y-.23+.035*u*u;
  for(const s of sides)c.beam(oak,[x+s*2.6,y+.22,z-face*.65],[x+s*2.6,y,z],.119);
  for(let j=-3;j<=3;j++){
    const u=j*.721,a=u-.36,b=u+.36;
    c.beam(ink,[x+a,h(a),z],[x+b,h(b),z],.032);
    const dyeHere=j%3===0?dye:j%2?cream:'#ec9963';
    const low=h(u)-.61-(j%3===0?.43:.16);
    c.panel(dyeHere,FABRIC,[x+a+.06,h(a),z],[x+b-.06,h(b),z],
      [x+b-.09,low,z+face*.11],[x+a+.09,low,z+face*.11]);
    c.pennant(dyeHere,[x+a+.09,low,z+face*.11],[x+b-.09,low,z+face*.11],
      [x+u,low-.246,z+face*.124]);
    c.box(brass,x+u-.18,h(u),z,.062,.151,.071,WOOD);
  }
}

function eastWelcome(art:StreetArt) {
  const {base:c,near:n}=art,x=EAST_POST;
  for(const sign of sides){
    const z=sign*7.8;
    const f=new Facade(art,x,z,pi*.5);
    f.paint(c,gold,0,3.69,.91,4.42,1.018,LAMP);
    f.paint(c,cherry,0,3.69,.81,4.3,1.044,FABRIC);
    silkKnot(f,0,4.88,.491,1.08);
    for(let j=0;j<4;j++)f.diamond(n,gold,0,1.94+.54*j,.268,.341,1.089,LAMP);
    // Paired silk lanterns above the route, suspended from both turrets.
    c.beam(brass,[x+.73,9.26,z],[x+.73,9.26,z-sign*2.24],.154);
    for(const j of [0,1]) {
      const w=z-sign*(1.29+j*.84),r=j?.405:.548;
      const h=j?7.53:8.27;
      c.beam(ink,[x+.73,9.26,w],[x+.73,h+r,w],.061);
      silkLight(c,x+.73,h,w,r);
    }
  }
  // The central knot hangs from the existing flag rope.
  c.beam(brass,[x,7.37,0],[x+.083,7.17,0],.048);
  const front=new Facade(art,x,0,pi*.5);
  silkKnot(front,0,6.91,.369,.087);
}

// Red posts and lanterns use the exact frame centres in townSolids.
// Batch the silhouettes with the street, reserving silk pleats for nearby views.
function marketLanternGate({base:c,near:n}:StreetArt,x:number) {
  for(const s of sides) {
    const z=s*5.75;
    c.column(cherry,x,3.96,z,.29,7.92,WOOD);
    c.column(ink,x,.39,z,.445,.78,STONE);
    for(const y of [.81,1.05,6.27,7.62])c.column(gold,x,y,z,.39,.16,LAMP);
    c.jewel(gold,x,8,z,.39,.39,.39,LAMP);
    c.beam(cherry,[x,5.87,z],[x,7.15,s*4.39],.17);
  }
  c.box(cherry,x,7.21,0,.55,.49,13.04,WOOD);
  c.box(trim,x,7.49,0,.69,.13,13.12,LAMP);
  c.box(trim,x,6.95,0,.6,.09,13.01);
  for(let j=-3;j<=3;j++) {
    const z=j*1.48,y=6.16+.04*j*j,r=j===0?.492:.395;
    c.beam(brass,[x,y+r*.84,z],[x,7.06,z],.058);
    silkLight(c,x,y,z,r, !c.compact);
    for(const face of sides)n.box(gold,x+face*.29,7.22,z,.06,.31,.31,LAMP,Math.PI/4);
  }
}
