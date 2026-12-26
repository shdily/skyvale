import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';
import { barrel, beacon, brass, cherry, crate, Facade, jade, navy, pi, sides, turn, type StreetArt } from './townDetail';
import { BANDSTAND, PRESS } from './townPlan';
import { tileTurret } from './townRoofs';
import { shed } from './townStation';
import { pavement, rose } from './townStreets';

function pear(f:Facade,y:number) {
  const {base:c,near:n}=f.art;
  f.disc(c,ink,0,y,2.19,2.19,.12);
  f.disc(c,trim,0,y,2.04,2.04,.15);
  f.disc(c,'#165b56',0,y,1.86,1.86,.18);
  f.disc(c,'#ffae31',0,y-.44,1.07,.939,.223,LAMP);
  f.disc(c,'#ffae31',0,y+.14,.67,.85,.244,LAMP);
  f.ribbon(c,oak,0,y+.91,.23,y+1.56,.17,.26);
  f.diamond(c,'#85d466',-.471,y+1.19,1.123,.645,.28,LAMP);
  f.disc(n,cream,-.608,y-.435,.179,.246,.328,LAMP);
}

// The wooden fruit screw is visible from the orchard path. The barrel on
// its right receives the juice, with boxed pears waiting on the other side.
export function press(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=PRESS;
  shed(art,PRESS,'#c84f2e');
  pavement(c,'#c99550',x,z,19,17,.027,WOOD);
  const gable=new Facade(art,x,z-10.31,pi);
  pear(gable,8.65);
  for(const s of sides) {
    gable.banner(s*5.43,8.55,2.06,4.61,jade,.024);
    n.beam(ink,[x+5.43*s,8.5,z-9],[x+5.43*s,8.5,z-10.47],.168);
  }
  const u=x-4,v=z+1;
  c.box(ink,u,.442,v,6.27,.87,4.92,WOOD);
  barrel(c,u,.887,v,2.213,2.02,'#f1ac38');
  for(const s of sides) {
    c.box(oak,u+s*2.72,3.42,v,.58,6.79,.64,WOOD);
    for(let i=0;i<3;i++)c.box(brass,u+s*2.72,1.03+i*2.613,v,.727,.294,.776);
    c.box(ink,u,6.11,v+s*.298,6.32,1.08,.248,WOOD);
  }
  c.column('#633935',u,4.88,v,.463,5.22,WOOD);
  c.column('#da9051',u,3.41,v,1.94,.509,WOOD);
  for(let i=0;i<7;i++)n.column(brass,u,3.89+i*.218,v,.571,.103);
  c.box(oak,u,6.98,v,6.25,.311,.332,WOOD);
  for(let j=0;j<13;j++) {
    const a=turn*j/13;
    n.jewel(j%2?'#e37137':'#ffcd45',u+1.79*Math.sin(a),2.923,v+1.79*Math.cos(a),.39,.427,.378);
  }
  barrel(c,u+.45,.024,v-2.337,.726,1.26,'#fbb13d');
  n.beam(brass,[u,2.124,v-1.85],[u+.46,1.91,v-2.39],.226);
  n.beam('#ffcd39',[u+.46,1.91,v-2.39],[u+.46,1.23,v-2.39],.091,LAMP);
  for(let i=0;i<3;i++) {
    const a=x+2.96+i*2.021,b=z+5.477;
    barrel(c,a,.027,b,.964,2.12,oak);
    crate(c,a,.027,b-2.41,1.84,1.79,1.31);
    for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++) {
      n.jewel(j%2?'#ffbd2e':'#f58833',a+j*.52,1.424,b-2.41+k*.493,.336,.479,.315);
    }
  }
  // A covered, stone-lined cistern beside the last row of orchard trees.
  const a=-155,b=48;
  c.column('#bf8b69',a,.715,b,2.748,1.433,STONE);
  c.column(ink,a,1.468,b,2.89,.213,WOOD);
  c.column('#208783',a,1.594,b,2.5,.031);
  for(const s of sides)c.box(oak,a+2.41*s,3.49,b,.376,6.98,.373,WOOD);
  c.box(ink,a,4.69,b,5.57,.267,.266,WOOD);
  c.column(ink,a,3.82,b,.065,2.33,WOOD);
  barrel(c,a,2.11,b,.65,.76,oak);
  tileTurret(art,a,b,6.02,3.61,6.13,'#187975');
}

function instruments(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=BANDSTAND;
  // A brass horn with a pleated flare and a pair of painted drums.
  const u=x+6,v=z+1;
  c.box(ink,u,.68,v,3.65,1.36,2.92,WOOD);
  c.box('#ab483d',u,1.416,v,3.92,.21,3.06,WOOD);
  c.ring(brass,u,1.724,v,.911);
  const mouth=(i:number,r:number):Point=>[u+1.14+r*Math.sin(i*pi/6),2.5+r*Math.cos(i*pi/6),v-1.61*r];
  for(let i=0;i<12;i++) {
    c.panel(i%2?brass:trim,0,mouth(i,.202),mouth(i,1.23),mouth(i+1,1.23),mouth(i+1,.202));
    c.beam('#ffd568',mouth(i,1.23),mouth(i+1,1.23),.118,0);
  }
  c.beam(brass,[u,2.41,v],[u+1.14,2.49,v-.287],.373,0);
  for(const s of sides){
    const a=x-6+s*1.16,b=z+2-s*.74,h=1.94+s*.42;
    c.column(s<0?'#159894':'#aa334f',a,h*.5,b,1.29,h,WOOD);
    for(const y of [.291,h-.27])c.column(brass,a,y,b,1.346,.166);
    c.column(cream,a,h,b,1.31,.152,FABRIC);
    for(let i=0;i<8;i++) {
      const point=(j:number,y:number):Point=>[a+Math.cos(j*pi/4)*1.32,y,b+Math.sin(j*pi/4)*1.32];
      n.beam(cream,point(i,.29),point(i+.5,h-.26),.05);
      n.beam(cream,point(i+.5,h-.26),point(i+1,.29),.05);
    }
    n.beam(ink,[a-.72,h+.11,b-.62],[a+.45,h+.11,b+.49],.102);
    n.jewel(cherry,a+.45,h+.162,b+.49,.21);
  }
}

function curtain(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=BANDSTAND;
  const f=new Facade(art,x,z+7.5,pi);
  f.plank(c,navy,0,5.65,24.24,11.32,.662,-.37);
  const outside=new Facade(art,x,z+8.216,0);
  for(let j=-3;j<=3;j++)outside.banner(j*3.25,9.9,1.972,6.84,j%2?jade:cherry,.052);
  // Stylized dawn over a scalloped proscenium in the back wall.
  const p=(i:number,r:number,d:number)=>f.point(Math.cos(pi*i/20)*r,2+Math.sin(pi*i/20)*r,d);
  for(let i=0;i<20;i++){
    c.panel(i%2?'#ae3654':'#dc4955',FABRIC,p(i,8.68,.042),p(i,2,.042),p(i+1,2,.042),p(i+1,8.68,.042));
    n.panel(brass,0,p(i,8.48,.058),p(i,8.172,.058),p(i+1,8.172,.058),p(i+1,8.48,.058));
    n.panel(cream,LAMP,p(i+.28,2.95,.063),p(i+.5,6.361,.063),p(i+.76,2.95,.063));
  }
  f.disc(c,brass,0,2.593,2.82,2.47,.092);
  f.disc(c,lamp,0,2.593,2.53,2.24,.127,LAMP);
  for(const side of sides) {
    const a=x+side*11.65;
    c.box(navy,a,4.171,z,1.19,8.34,16.53,WOOD);
    const g=new Facade(art,a-side*.679,z,-side*pi/2);
    for(let j=-2;j<=2;j++){
      g.banner(j*3.07,7.48,2.32,6.04,j%2?jade:cherry,.057);
      const outside=new Facade(art,a+side*.61,z,side*pi/2);
      outside.window(j*3,1.514,2.09,4.5,jade,'curve');
    }
    for(let i=0;i<4;i++) {
      const u=x+side*(11.168+i*.328);
      c.column(i%2?'#dd3955':'#9d2146',u,4.438,z-7.886,.429,8.815,FABRIC);
      c.column(brass,u,3.29,z-7.89,.451,.323);
    }
  }
  instruments(art);
}

export function bandstand(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=BANDSTAND;
  pavement(c,'#dc9158',x,z,23.78,16,.032,WOOD);
  rose(c,x,z-3,3.91,'#b34159',.051);
  curtain(art);
  // A shell roof. Each strip narrows towards the stage backdrop and fans
  // forward, casting a scalloped shadow across the square.
  const point=(i:number,t:number):Point=>{
    const angle=i*pi/16;
    const r=1.12*Math.sin((i%2)*pi/2);
    return [x+Math.cos(angle)*(12.69-.369*t),8.38+Math.sin(angle)*(8.91-5.42*t+r),z-9.24+t*18.31];
  };
  for(let i=0;i<16;i++){
    const color=i%2?'#cc4368':'#fb9b4f';
    c.panel(color,FABRIC,point(i,0),point(i+1,0),point(i+1,1),point(i,1));
    c.beam(i%2?brass:trim,point(i,0),point(i+1,0),.293,0);
    c.beam(navy,point(i,1),point(i+1,1),.268);
    n.beam(i%2?oak:brass,point(i,0),point(i,1),.241);
    const a=point(i,0);
    if(i%2===1) {
      c.beam(ink,a,[a[0],a[1]-1.71,a[2]],.08);
      beacon(c,[a[0],a[1]-1.83,a[2]],.47);
    }
    c.panel(navy,WOOD,point(i,1),point(i+1,1),[x,9.98,z+9.02]);
  }
  for(const s of sides) {
    c.beam(navy,[x+s*12.07,8.12,z-8],[x+s*8.263,12.75,z-9.22],.478);
  }
}
