import { cream, ink, oak, trim, FABRIC, LAMP, WOOD, type Craft, type Point } from './marketCraft';
import { brass, cherry, jade, navy, pi, sides, turn } from './townDetail';
import { ROOF_SIGNS } from './townPlan';

// At a crossroads read the silhouettes first, the enamel details lower down.
// All signs are freestanding sculptures, so they also read in gliding views.
function pear(c:Craft,x:number,y:number,z:number,r:number,color:string) {
  c.puff(color,x,y,z,r,r*.98,r);
  c.puff(color,x,y+.648*r,z,.587*r,.854*r,.588*r);
  c.beam(oak,[x,y+1.1*r,z],[x+.26*r,y+1.89*r,z],.152*r);
  c.puff('#76be39',x-.47*r,y+1.51*r,z,.79*r,.29*r,.46*r,0,-.37);
  c.puff(cream,x-.43*r,y+.17*r,z+.77*r,r*.122,r*.2,r*.09,LAMP);
}

function tart(c:Craft,x:number,y:number,z:number) {
  c.column('#a4471b',x,y+.64,z,3.88,1.13,WOOD);
  c.column('#ee8344',x,y+1.41,z,4.25,1.24);
  c.column('#fff1b8',x,y+2.08,z,4.28,.517);
  c.column('#e35237',x,y+2.421,z,3.91,.298);
  for(let i=0;i<16;i++){
    const a=i*turn/16,u=Math.sin(a),v=Math.cos(a);
    c.puff('#ffa446',x+3.73*u,y+1.21,z+3.73*v,.83,1.067,.811);
    c.puff(cream,x+3.88*u,y+2.13,z+3.88*v,1.16,.78,.86,0,0,a);
    if(i%2===0)c.puff(i%4===0?'#e93b5e':'#ffaf25',x+3.32*u,y+2.82,z+3.32*v,.611,.711,.607);
  }
  pear(c,x-.07,y+4.06,z,1.73,'#ffc939');
  c.puff('#ff7547',x+1.71,y+3.53,z+1.1,.916,1.13,.84);
  c.puff('#d8324a',x-1.8,y+3.417,z-1.16,.933,1.066,.96);
  c.puff('#81bd4a',x-1.9,y+3.59,z+1.26,1.31,.48,.61,0,-.38,.62);
  for(const s of sides){
    const point=(f:number):Point=>[x+s*(1.487+1.88*f),y+2.31+3.814*f,z-1.11];
    for(let j=0;j<9;j++)c.beam(j%2?cherry:cream,point(j/9),point((j+1)/9),.487);
  }
}

function bottle(c:Craft,x:number,y:number,z:number,flask:boolean) {
  const accent=flask?'#45d996':'#df5185',glass=flask?'#b4f4c2':'#ffcadd';
  const shape=[[1.39,.19],[2.22,1.69],[2.08,2.36],[1,3.42],[.93,4.06]];
  const p=(i:number,j:number):Point=>{
    const a=i*turn/12,[r,h]=shape[j];
    return [x+Math.sin(a)*r,y+h,z+Math.cos(a)*r];
  };
  for(let i=0;i<12;i++){
    for(let j=0;j<4;j++)c.panel(j>1?glass:accent,0,p(i,j),p(i+1,j),p(i+1,j+1),p(i,j+1));
  }
  c.column(brass,x,y+3.74,z,1.23,.414);
  c.column(oak,x,y+4.21,z,.866,.592,WOOD);
  c.column(trim,x,y+4.51,z,.943,.177);
  c.puff(cream,x-.91,y+2.57,z+1.69,.236,.61,.17,LAMP,-.64);
  c.puff(cream,x-.98,y+1.74,z+1.97,.143,.156,.145,LAMP);
  c.ring(cream,x,y+1.72,z-2.12,.786);
  c.puff(trim,x,y+1.72,z-2.12,.62,.64,.184,LAMP);
  if(flask)return;
  for(const s of sides) {
    c.puff('#915ac7',x+1.06*s,y+3.83,z+.55,1.34,.772,.607,0,.42*s);
    c.puff('#cc6cc6',x+.78*s,y+3.34,z+.95,.83,.39,.324,0,-.61*s);
  }
  c.puff(trim,x,y+3.67,z+1.23,.55,.52,.56);
  for(let j=0;j<3;j++)c.puff(cream,x+(j-1),y+5.31+.36*Math.sin(j*1.59),z,.23+j*.067,.28+j*.068,.25,LAMP);
}

function spool(c:Craft,x:number,y:number,z:number,r:number,h:number,color:string) {
  c.column(color,x,y+h/2,z,r,h,FABRIC);
  for(let j=1;j<5;j++)c.column(j%2?cream:'#ef7767',x,y+j*h/5,z,r+.076,.116,FABRIC);
  for(const v of [.11,h-.11]) {
    c.column(ink,x,y+v,z,r+.36,.35,WOOD);
    c.column(brass,x,y+v+.13,z,r+.38,.154);
  }
  c.column('#bd8247',x,y+h,z,r*.29,.39);
}

function shears(c:Craft,x:number,y:number,z:number) {
  for(const s of sides){
    const a=x+s*1.58,t=z-.412*s;
    c.ring(cherry,a,y+1.35,t,1.176);
    c.ring(brass,a,y+1.35,t,1.326);
    c.beam(brass,[a-s*.68,y+2.09,t],[x,y+3.48,t],.476,0);
    const base:Point=[x,y+3.14,t],corner:Point=[x-1.14*s,y+3.31,t],tip:Point=[x-3.96*s,y+7.96,t];
    c.panel(cream,LAMP,base,corner,tip);
    c.beam('#6793ab',tip,corner,.322,0);
    c.beam(cream,tip,base,.196,0);
  }
  c.column(navy,x,y+3.46,z,.779,1.253,0,pi/2,0);
  for(const s of sides)c.jewel(trim,x,y+3.46,z+.676*s,.558,.558,.28);
}

function sheaf(c:Craft,x:number,y:number,z:number) {
  for(let j=-2;j<=2;j++) {
    const pt=(t:number):Point=>[x+j*(.21+1.14*t),y+(.18+6.32*t)-Math.abs(j)*.54*t,z+.53*(j%2)];
    c.beam('#cd7935',pt(-.034),pt(1.062),.206);
    for(let i=0;i<5;i++){
      const s=i%2?1:-1,[u,h,v]=pt(.52+.094*i);
      c.puff(i%2?'#f8ac22':'#ffd95e',u+.25*s,h,v,.414,.74,.461,0,-.528*s-.156*j);
    }
    c.puff('#ffbf32',...pt(1.044),.407,.742,.456,0,-.193*j);
  }
  for(const s of sides)c.puff('#86bb40',x+s*1.11,y+1.72,z+1.1,1.91,.58,.43,0,s*.89);
  c.column(cherry,x,y+.89,z,1.52,.47,FABRIC);
}

function blossom(c:Craft,x:number,y:number,z:number) {
  c.taper('#a34334',x,y+.61,z,1.54,1.35);
  c.column('#ffb54a',x,y+1.29,z,1.69,.41);
  for(const i of [-1,0,1]){
    const a=x+2.386*i,h=y+(i?3.48:4.79),r=i?.91:1.36;
    c.beam('#398c45',[x,y+.72,z],[a,h,z],.254);
    for(let j=0;j<6;j++) {
      const k=turn*j/6;
      c.puff(['#ffb82c','#ff527f','#ffc733'][i+1],a+.717*r*Math.sin(k),h+.77*r*Math.cos(k),z,
        r*.47,r*.62,.336,0,-k);
    }
    c.puff(i?'#ea7a31':'#ffe751',a,h,z+.24,.571*r,.571*r,.345,LAMP);
    for(const s of sides)c.puff('#79b83a',x+i*.73+.517*s,y+2.027,z+.358,1.16,.372,.324,0,s*.428);
  }
}

function harp(c:Craft,x:number,y:number,z:number) {
  const pt=(t:number):Point=>[x-2.63+t*5,y+2+t*2+1.36*Math.sin(pi*t*1.859+.21),z];
  for(let j=0;j<10;j++){
    c.beam(brass,pt(j/10),pt((j+1)/10),.451);
    if(j>0)c.beam(cream,[x-2.63+j*.5,y+.39,z],pt(j/10),.084,0);
  }
  c.beam(brass,pt(0),[x-2.611,y+.34,z],.64);
  c.beam(brass,pt(1),[x+1.611,y+.34,z],.64);
  c.beam('#f68a2d',[x-2.62,y+.34,z],[x+2.081,y+.34,z],.69);
  for(const i of [0,1])c.puff(cream,...pt(i),.468,.531,.466,LAMP);
  c.puff('#77dbdb',x+2.218,y+4.195,z,.429,1.26,.436,LAMP,.376);
}

export function rooftopTrade(c:Craft,old:boolean) {
  for(const [kind,x,z,y,r] of ROOF_SIGNS){
    if((Math.abs(z)<36&&x>-49)!==old)continue;
    c.taper(ink,x,y-.49,z,r*.687,1.09,WOOD);
    c.column(brass,x,y+.072,z,r*.629,.249);
    switch(kind){
      case 'tart':tart(c,x,y,z);break;
      case 'tonic':case 'perfume':bottle(c,x,y,z,kind==='tonic');break;
      case 'flower':blossom(c,x,y,z);break;
      case 'pears':
        for(const s of sides)pear(c,x+s*1.23,y+1.788,z,1.539,s<0?'#ffd633':'#ff6244');
        break;
      case 'bun':
        for(let i=-2;i<=2;i++){
          c.puff(i%2?'#ffc34c':'#ff942f',x+i*1.23,y+1.88-i*i*.34,z,1.242,.938,1.33,0,-i*.617);
          c.puff(cream,x+1.26*i,y+2.57-i*i*.34,z+.419,.236,.271,.898,0,-i*.581);
        }
        break;
      case 'grain':sheaf(c,x,y,z);break;
      case 'harp':harp(c,x,y,z);break;
      case 'shears':shears(c,x,y,z);break;
      case 'spool':
        spool(c,x,y,z,1.91,3.76,'#ca3870');
        c.beam('#f7e4b6',[x-2.35,y+.436,z+1.699],[x+1.482,y+4.91,z+1.887],.211,0);
        c.ring(brass,x+1.68,y+5.04,z+1.857,.302);
        break;
      case 'dyes':
        for(let i=-1;i<=1;i++)
          spool(c,x+i*2.25,y,z,.852,4.82-i*i*1.15,[jade,'#496bcf','#d44476'][i+1]);
        break;
      case 'leaf':
        for(let i=-2;i<=2;i++) {
          c.puff(['#8de445','#3db889','#c1d947'][i<0?-i:i],x+i*.919,y+2.36-i*i*.19,z+(i%2)*.851,
            1.027,3.36,.661,0,-i*.338);
          c.beam(jade,[x,y+.136,z],[x+i*1.84,y+4.81-i*i*.366,z+(i%2)*.851+.58],.117);
        }
        break;
    }
  }
}
