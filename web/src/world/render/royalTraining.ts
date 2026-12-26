import { FABRIC, LAMP, STONE, WOOD, type Craft, type Point } from './marketCraft';
import { ARENA_POSTS, BOTH, QUADRANTS, ROYAL_PAVING, SKY, SKY_SPIRES, TILT_YARD } from './royalParcels';
import { amber, biscuit, blue, chalk, copper, flame, frame, gold, ice, ink, lantern, lathe,
  medallion, oak, pave, pennon, pi, polar, rose, sea, shadow, stone, tau, type Ward } from './royalCraft';

// The long primary feathers fold around the leading edge. The two-toned
// surfaces read from behind the bird as well as from the falconer's booth.
function eagle({body:c,detail:f}:Ward,x:number,z:number){
  const p=frame(x,z,0);
  lathe(c,x,z,10,[[5.1,.03],[5.1,.76],[4.34,.96],[4.17,1.37],[3.78,1.65]],biscuit,STONE);
  lathe(c,x,z,10,[[3.94,1.54],[3.94,2.15],[2.92,2.58],[2.68,6.08],[3.39,6.78]],ink,STONE);
  lathe(c,x,z,10,[[3.48,6.47],[3.87,6.89],[3.82,7.27],[0,7.38]],gold);
  lathe(f,x,z,10,[[3.3,2.25],[3.3,2.58]],gold);
  for(let j=0;j<10;j++){
    const t=(j+.5)*tau/10;
    const d=frame(x+2.81*Math.sin(t),z+2.81*Math.cos(t),t);
    c.panel(gold,0,d(-.52,4.03),d(0,2.82),d(.52,4.03),d(0,5.43));
    f.panel(ice,LAMP,d(-.27,4.03,.073),d(0,3.27,.073),d(.27,4.03,.073),d(0,4.84,.073));
  }
  c.jewel(copper,...p(0,9.4),2.26,2.77,2.25);
  c.jewel(gold,...p(0,10.18,.43),2.24,2.57,2.21);
  c.jewel(chalk,...p(0,12.08,1.42),1.66,1.36,1.6);
  c.jewel(ink,...p(0,9.84,2.38),1.02,1.38,.37);
  c.jewel(amber,...p(0,9.84,2.48),.91,1.22,.44,LAMP);
  c.jewel(ice,...p(0,9.84,2.81),.58,.87,.35,LAMP);
  // Hooked beak, eyebrow shields and talons.
  for(const s of BOTH){
    c.panel(amber,0,p(0,12.32,2.48),p(0,12.01,4.14),p(s*.72,11.72,2.72));
    c.panel(copper,0,p(0,12.01,4.14),p(0,11.06,3.98),p(s*.72,11.72,2.72));
    c.jewel(ink,...p(s*.81,12.18,2.54),.34,.27,.33);
    c.jewel(ice,...p(s*.79,12.16,2.76),.14,.14,.14,LAMP);
    c.beam(gold,p(s*1.55,12.78,1.54),p(s*.42,12.39,2.96),.28,0);
    c.jewel(gold,...p(s*1.01,7.79,.51),.54,1.26,.69);
    for(let n=-1;n<=1;n++)f.jewel(amber,...p(s*1.01+n*.42,7.49,1.35),.25,.33,1.06);
    c.panel(copper,0,p(s,10.76),p(6.5*s,12.06,-.15),p(s*9.58,15.93,-1.51),p(s*2.46,10.56,-1.11));
    for(let k=0;k<8;k++){
      const u=12.28-.66*k, h=17.26-1.216*k,t=-1.81-.23*k;
      const stem=p((1.02+k*.14)*s,11.21-k*.26,.19);
      const mid=p((u*.73)*s,h*.72+2.81,t*.4+.25);
      const tip=p(u*s,h,t);
      const lower=p((u*.81)*s,h*.73+1.65,t*.91);
      c.panel(k%2?copper:gold,0,stem,mid,tip,lower);
      const bevel=p(u*.77*s,h*.744+1.97,t*.45+.43);
      c.panel(k%2?amber:chalk,0,stem,bevel,tip,mid);
      f.panel(ice,LAMP,p(2.56*s,11.02-k*.19,.68),p(u*.62*s,h*.46+5.56,t*.15+.53),
        p(u*.39*s,h*.27+7.51,t*.12+1.13));
    }
    for(let j=0;j<5;j++) {
      const u=1.68+j*1.23;
      const at=(v:number,h:number)=>p((u+v)*s,10.77+j*.52+h,.68-j*.13);
      c.panel(blue,0,at(-.48,0),at(.38,.66),at(1.21,-1.34),at(.11,-.92));
      c.panel(gold,0,at(.18,.04),at(.41,.23),at(.99,-1.01));
    }
  }
}

function beacon({body:c,detail:f}:Ward,x:number,z:number,index:number){
  const top=index<2?13.12:10.4;
  lathe(c,x,z,8,[[2.41,.02],[2.41,.89],[1.91,1.11],[1.32,top-3.14],
    [2.21,top-2.52],[2.21,top-2.07],[1.74,top],[0,top]],stone,STONE);
  for(const [r,y] of [[2.14,1.07],[1.64,top-3.37],[2.32,top-2.51],[1.86,top-.36]]){
    lathe(c,x,z,8,[[r,y],[r,y+.39]],y<2?ink:gold);
  }
  c.jewel(ice,x,top+1.23,z,1.22,1.95,1.22,LAMP);
  for(const s of BOTH){
    pennon(f,x,top-2.83,z+s*1.94,2,top*.43,s>0?0:pi,sea);
    f.beam(gold,[x+s*1.63,top-.57,z],[x+s*2,top+1.51,z],.31,0);
    f.jewel(amber,x+s*2,top+1.64,z,.39,.72,.39,LAMP);
  }
  // Ribbon windsocks react to the same gusts as the keep's pennants.
  for(let j=0;j<3;j++){
    const stream=(step:number,h:number):Point=>[x+step,top-1.28+h-j*.39,z-1.53+Math.sin(step*.67)];
    f.pennant(j===1?chalk:sea,stream(0,.31),stream(0,-.22),stream(5.96+j*.31,.71-j*.067));
  }
}

export function falconry(ward:Ward){
  const {body:c,detail:f}=ward,{x,z}=SKY;
  medallion(c,x,ROYAL_PAVING+.029,z,10.84,sea,blue);
  for(const s of BOTH){
    // Bands of compass feathers run down the runway towards the south lane.
    for(let i=0;i<6;i++){
      const q=(u:number,v:number):Point=>[x+s*(5.13+u),ROYAL_PAVING+.027,z+9.9+3.19*i+v];
      c.panel(ink,0,q(.03,.22),q(8.27,-3.27),q(5.54,.14),q(.21,2.04));
      c.panel(gold,0,q(.21,2.04),q(5.54,.14),q(4.87,.83),q(.28,2.36));
    }
    for(let i=0;i<11;i++){
      const y=ROYAL_PAVING+.014,v=z-11+i*3.11;
      pave(f,x+s*15.2,v,2.51,.33,y,i%2?blue:gold);
    }
  }
  eagle(ward,x,z-14);
  for(const [i,[u,v]] of SKY_SPIRES.entries())beacon(ward,u,v,i);
}

// Each bank has a fan of raked seats and a striped silk canopy. Open
// quadrants leave four entrances so a rider never has to climb a stand.
function gallery({body:c,detail:f,compact}:Ward,t:number,id:number){
  const {x,z}=TILT_YARD;
  const count=compact?8:12;
  const hue=id%2?blue:rose;
  const point=(i:number,r:number,h:number)=>polar(x,h,z,r,t+(i/count-.5)*.974);
  for(let j=0;j<count;j++){
    const strip=(mesh:Craft,r1:number,y1:number,r2:number,y2:number,color:string,k=0)=>
      mesh.panel(color,k,point(j,r1,y1),point(j+1,r1,y1),point(j+1,r2,y2),point(j,r2,y2));
    strip(c,20,.02,20,.94,biscuit,STONE);
    strip(c,20,.93,20.44,1.25,stone,STONE);
    strip(c,20.44,1.25,25.94,4.43,shadow);
    strip(c,26.18,5.02,26.18,.02,biscuit,STONE);
    strip(c,26.18,5.02,25.31,5.02,chalk);
    strip(c,25.31,5.02,25.31,3.81,oak,WOOD);
    for(let k=0;k<5;k++) {
      const d=20.21+k*1.05,h=1.06+k*.59;
      strip(f,d,h-.57,d,h,oak,WOOD);
      strip(f,d,h,d+1.05,h,k%2?hue:'#b56042',WOOD);
      strip(f,d-.03,h-.087,d-.03,h,gold);
    }
    strip(c,19.25,7.59,23.72,9.93,j%2?hue:chalk,FABRIC);
    strip(c,23.72,9.93,26.38,8.71,j%2?hue:chalk,FABRIC);
    strip(c,19.25,7.61,19.25,7.19,j%2?hue:chalk,FABRIC);
    strip(f,19.23,7.66,19.23,7.53,gold);
    f.panel(j%2?hue:chalk,FABRIC,point(j,19.25,7.19),point(j+1,19.25,7.19),point(j+.5,19.25,6.48));
    if(j%2===0) {
      f.beam(oak,point(j,19.74,7.48),point(j,23.74,9.74),.26);
      if(j)c.beam(oak,point(j,25.93,4.71),point(j,25.93,8.92),.29);
    }
  }
  for(const j of [0,count]) {
    c.panel(stone,STONE,point(j,20,.04),point(j,20,1.01),point(j,26.18,5),point(j,26.18,.04));
    c.beam(copper,point(j,20,1.11),point(j,26.18,5.09),.36);
    c.beam(oak,point(j,25.92,4.89),point(j,25.92,8.72),.37);
    c.beam(oak,point(j,19.25,7.52),point(j,23.72,9.96),.37);
    c.beam(oak,point(j,23.72,9.96),point(j,26.41,8.67),.37);
  }
  const [u,,v]=point(count*.5,18.96,0);
  pennon(c,u,7.77,v,3.12,4.67,pi+t,hue);
  // A shield and two crossed practice lances at the stone curb.
  const p=frame(u,v,t+pi);
  for(const d of BOTH){
    f.beam(oak,p(d*1.07,.41,-.48),p(-d*1.13,3.76,-.48),.127);
    f.panel(gold,0,p(-d*1.02,3.69,-.48),p(-d*1.74,4.69,-.48),p(-d*1.42,3.61,-.48));
    f.panel(hue,0,p(0,.37,.38),p(d*1.07,1.41),p(d*1.07,2.76),p(0,3.12,.38));
    f.panel(gold,0,p(0,1.15,.43),p(d*.74,2.24,.24),p(0,2.56,.46));
    f.beam(gold,p(0,.37,.38),p(d*1.07,1.41),.14,0);
    f.beam(gold,p(d*1.07,1.41),p(d*1.07,2.76),.14,0);
    f.beam(gold,p(d*1.07,2.76),p(0,3.12,.38),.14,0);
  }
  f.jewel(amber,...p(0,2,.56),.33,.37,.33,LAMP);
}

export function trainingYard(ward:Ward){
  const {x,z}=TILT_YARD,{body:c,detail:f}=ward,y=ROYAL_PAVING+.018;
  const edges=ward.compact?32:52;
  const band=(r:number,R:number,lift:number,tint:string,k=0)=>lathe(c,x,z,edges,[[r,y+lift],[R,y+lift]],tint,k);
  band(20,0,0,'#e3b780',STONE);
  band(19,17.62,.007,rose);
  band(17.62,17.37,.007,gold);
  band(17.37,17.06,.007,ink);
  band(13.94,13.64,.007,chalk);
  band(12.1,11.91,.007,ink);
  medallion(c,x,y+.009,z,3.84,'#b8433c',blue);
  for(const s of BOTH){
    // Two starting lines sit exactly twelve metres apart.
    pave(c,x+s*6,z,.21,14.5,y+.012,gold,LAMP);
    const u=x+s*9.1;
    lathe(c,u,z,20,[[2.67,y+.011],[2.34,y+.011]],s===1?blue:rose);
    lathe(c,u,z,20,[[2.34,y+.015],[2.2,y+.015]],gold);
    lathe(c,u,z,12,[[.86,y+.016],[0,y+.016]],s===1?blue:rose);
  }
  for(let j=0;j<40;j++){
    const at=(scale:number,delta:number)=>polar(x,y+.013,z,scale,tau*j/40+delta);
    c.panel(j%2?chalk:gold,0,at(17.75,-.065),at(18.85,0),at(17.75,.065));
    if(j%5===0)f.panel(flame,0,at(16.56,-.04),at(14.5,0),at(16.56,.04));
  }
  QUADRANTS.forEach((angle,i)=>gallery(ward,angle,i));
  for(const [u,v] of ARENA_POSTS){
    lathe(c,u,v,6,[[.51,.01],[.51,1.23],[.24,1.41],[.24,7.74],[.32,8.39]],oak,WOOD);
    lathe(f,u,v,6,[[.36,6.43],[.36,6.79]],gold);
    lantern(f,u,8.92,v,1.25);
  }
}
