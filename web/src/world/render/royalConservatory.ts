import { LAMP, STONE, WATER, type Craft, type Point } from './marketCraft';
import { BOTH, CONSERVATORY, GLASS_RIBS, PETAL_BEDS, ROYAL_PAVING, WARDENS } from './royalParcels';
import { amber, chalk, copper, frame, gold, ice, ink, lantern, lathe, medallion,
  pave, pi, polar, sea, stone, tau, type Ward } from './royalCraft';

const malachite='#165a5b', willow='#bcdc55', fern='#438345', reed='#237659';
const petals=['#ff747b','#ffc44d','#eedff3','#e668aa','#8e81fa'];
const panes=['#4cbebd','#86dbc5','#63aece','#54cda9','#7ad6d2'];

// Blades and petals crest along the centre vein. Shorter blooms open outwards
// to the water, while the upper petals curve back towards the stamens.
function rosette(c:Craft,x:number,y:number,z:number,size:number,color:string,phase:number){
  for(let j=0;j<8;j++){
    const a=j*pi/4+phase,p=frame(x,z,a);
    const thick=j%2===0;
    const root=p(0,y), tip=p(0,y+(thick?.37:.84)*size,(thick?1:.7)*size);
    const side=(s:number)=>p(s*.29*size,y+(thick?.09:.44)*size,.53*size);
    c.panel(color,0,root,side(1),tip);
    c.panel(thick?chalk:color,0,root,tip,side(-1));
  }
  if(!c.compact)c.jewel(gold,x,y+size*.38,z,.27*size,.51*size,.27*size,LAMP);
}

function leaf(c:Craft,x:number,y:number,z:number,r:number,a:number,color:string) {
  const p=frame(x,z,a);
  const root=p(0,y),tip=p(0,y+r*.52,r),vein=p(0,y+r*.46,r*.61);
  for(const s of BOTH){
    const edge=p(s*r*.396,y+r*.22,r*.56);
    c.panel(s<0?color:fern,0,root,edge,vein);
    c.panel(color,0,edge,tip,vein);
  }
}

function flowerBed({body:c,detail:f,compact}:Ward,x:number,z:number,id:number){
  lathe(c,x,z,12,[[3.19,0],[3.51,.72],[3.08,.79],[0,.89]],stone,STONE);
  lathe(c,x,z,12,[[3.42,.46],[3.56,.61],[3.52,.74]],copper);
  lathe(c,x,z,12,[[3.02,.81],[2.04,1.13],[0,1.34]],reed);
  // Planting is staggered through two radii so the flower bed has a crown
  // rather than a uniform row of identical ornaments.
  for(let j=0;j<(compact?13:21);j++){
    const a=j*2.399+id;
    const r=.12+Math.sqrt((j+.28)/(compact?13:21))*2.34;
    const [u,y,v]=polar(x,1.49-r*.118,z,r,a);
    for(let k=0;k<3;k++) leaf(f,u,y-.19,v,.77,a+k*2.04,k%2?fern:willow);
    rosette(f,u,y+.08,v,.56,petals[(id*2+j)%5],a);
  }
}

function lilyPool({body:c,detail:f,compact}:Ward,x:number,z:number,sign:number) {
  lathe(c,x,z,20,[[4.29,.01],[4.58,.29],[4.58,.55],[4.38,.71],[3.96,.71],[3.88,.55]],chalk,STONE);
  lathe(c,x,z,20,[[4.59,.28],[4.59,.42]],gold);
  lathe(c,x,z,20,[[3.94,.61],[0,.61]],'#28a8b8',WATER);
  for(let i=0;i<(compact?7:11);i++){
    const angle=i*2.399+sign,r=i===0?0:1.83+i*.127;
    const [u,y,v]=polar(x,.67+.008*i,z,r,angle);
    for(let j=0;j<7;j++){
      const pos=(k:number)=>polar(u,y,v,.57+.12*Math.cos(i),angle+k*pi/4);
      f.panel(i%2?fern:reed,0,[u,y,v],pos(j),pos(j+1));
    }
    if(i%2===0)rosette(f,u,y+.016,v,.61,petals[(i+3)%5],angle);
  }
  lathe(c,x,z,8,[[.55,.64],[.31,1.29],[.18,2.39]],reed);
  for(let i=0;i<9;i++)leaf(c,x,1.48,z,1.27,tau*i/9,i%2?fern:willow);
  rosette(c,x,2.2,z,1.6,'#f36ba7',.44);
  c.jewel(amber,x,3.39,z,.54,.98,.54,LAMP);
  // Tiny frog with throat, folded back legs and raised eyes on a lily pad.
  const p=frame(x+1.23,z-sign*2.62,sign>0?pi-.42:.48);
  const [u,,v]=p(0,1);
  lathe(f,u,v,8,[[.68,.73],[0,.76]],reed);
  f.jewel('#73b936',...p(0,1.02),.44,.35,.47);
  f.jewel(willow,...p(0,1.19,.26),.49,.31,.33);
  f.jewel(chalk,...p(0,1,.42),.31,.16,.12);
  for(const s of BOTH){
    f.jewel(fern,...p(s*.33,.95,-.17),.22,.18,.36);
    f.jewel(willow,...p(s*.24,1.38,.27),.185,.171,.18);
    f.jewel(ink,...p(s*.24,1.4,.398),.109,.112,.101);
    f.jewel(chalk,...p(s*.225,1.44,.48),.044,.045,.043,LAMP);
  }
}

function trellis({body:c,detail:f}:Ward,x:number,z:number,s:number) {
  const v=z+s*7.68;
  c.box(malachite,x,.56,v,26.96,1.18,2.96,STONE);
  c.box(gold,x,1.09,v,27.06,.23,3.02);
  c.box(reed,x,1.31,v,26.6,.36,2.78);
  for(let i=-8;i<=8;i++){
    const u=x+i*1.49,t=i*2.47;
    c.jewel(i%2?fern:'#609939',u,1.48,v,.98,.53,.93);
    for(let j=0;j<3;j++)leaf(f,u,1.54,v,.85,t+j*2,j%2?reed:willow);
    rosette(f,u,1.64,v-s*.42,.51,petals[(i+12+s)%5],t);
    if(i%2===0) {
      const bottom=4.11+.57*Math.sin(t);
      f.beam(malachite,[u,bottom,v],[u,11.31,v],.086);
      for(let j=0;j<6;j++){
        const base=bottom+.52*j;
        leaf(f,u,base,v,.76,t+j*2,willow);
        const [tx,ty,tz]=polar(u,base+.012,v,.31,t+j*2);
        if(j%2===0)f.jewel('#ff9a29',tx,ty,tz,.27,.31,.27,LAMP);
      }
    }
  }
}

// A vaulted, open-sided winter garden. The paired folded glass panels leave
// skylights along the ridge and a clear through lane between the raised beds.
function glazedRoof({body:c,detail:f,compact}:Ward,x:number,z:number) {
  const n=compact?8:12;
  const point=(u:number,i:number,lift=0):Point=>{
    const a=i*pi/n;
    return [x+u,6.66+(7.09+lift)*Math.sin(a),z+(9.8+lift)*Math.cos(a)];
  };
  for(const [j,u] of GLASS_RIBS.entries()){
    for(const s of BOTH){
      const v=z+9.8*s;
      lathe(c,x+u,v,6,[[.53,.03],[.53,1.08],[.3,1.39],[.32,5.42],[.54,6.09],[.54,6.82]],malachite);
      lathe(f,x+u,v,6,[[.57,5.69],[.57,6.15]],gold);
    }
    for(let i=0;i<n;i++){
      const stripe=(lift:number,w:number,tint:string,mesh:Craft)=>{
        mesh.panel(tint,0,point(u-w,i,lift),point(u+w,i,lift),point(u+w,i+1,lift),point(u-w,i+1,lift));
      };
      stripe(.06,.26,malachite,c);
      stripe(-.039,.28,malachite,c);
      stripe(.079,.093,gold,f);
      if(!j)continue;
      if((i===n/2-1 || i===n/2) && (j===1 || j===4))continue;
      c.panel(panes[(i+2*j)%5],LAMP,point(u-8,i),point(u,i),point(u,i+1),point(u-8,i+1));
      for(const k of [-4,0]){
        const side=(t:number,a:number)=>point(u+k+t,i+a,.024);
        f.panel(sea,0,side(-.081,0),side(.082,0),side(.082,1),side(-.081,1));
      }
      const edge=(a:number,t:number)=>point(u+a,i+t,.03);
      f.panel(gold,0,edge(-8,-.045),edge(0,-.045),edge(0,.045),edge(-8,.045));
      if((i+j)%2===0){
        f.panel('#dbf8f1',LAMP,edge(-6.13,.02),edge(-5.69,.02),edge(-4.47,.98),edge(-4.89,.98));
      }
    }
  }
  for(const s of BOTH){
    c.box(malachite,x,6.71,z+s*9.8,33,.52,.59);
    c.box(gold,x,6.37,z+s*9.8,33,.16,.49);
    {
      const u=16*s;
      const pt=(j:number,r:number)=>point(u+Math.sign(u)*.16,j,r);
      for(let i=0;i<n;i++)c.panel(gold,0,pt(i,0),pt(i+1,0),pt(i+1,-.41),pt(i,-.41));
      f.beam(gold,pt(0,0),pt(0,-1.37),.19);
    }
  }
  c.box(malachite,x,13.74,z,32.86,.68,1.22);
  for(const u of [-16,-8,0,8,16]){
    c.jewel(gold,x+u,14.43,z,.49,1.26,.49,LAMP);
    f.beam(gold,[x+u,13.51,z],[x+u,9.14,z],.086);
    lantern(f,x+u,8.67,z,1.48,ice);
  }
}

export function conservatory(ward:Ward){
  const {body:c,detail:f}=ward,{x,z}=CONSERVATORY;
  medallion(c,x,ROYAL_PAVING+.019,z,5.13,malachite,'#e679a2');
  for(const s of BOTH) {
    pave(c,x,z+5.51*s,31.5,.35,ROYAL_PAVING+.024,sea);
    lilyPool(ward,x,z+s*17,s);
    trellis(ward,x,z,s);
  }
  for(const [i,p] of PETAL_BEDS.entries())flowerBed(ward,p[0],p[1],i);
  glazedRoof(ward,x,z);
  for(const [u,v] of WARDENS) {
    for(const s of BOTH) {
      lathe(c,u,v+s*5.5,6,[[.74,0],[.74,1.12],[.34,1.45],[.34,6.47],[.67,7.24],[.67,8.34]],malachite);
      lantern(f,u,8.53,v+s*5.5,1.17);
      const end=(d:number,y:number):Point=>[u,y,v+s*d];
      c.beam(sea,end(5.5,4.84),end(2.73,7.71),.47);
      for(let j=0;j<4;j++)leaf(f,u,6+j*.48,v+5.5*s,.76,j*2.4,willow);
    }
    c.box(malachite,u,7.75,v,.76,.64,13.1);
    c.box(gold,u,8.16,v,.82,.26,13.86);
    rosette(c,u,8.11,v,1.58,'#ef6993',.65);
  }
}
