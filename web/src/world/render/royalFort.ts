import { FABRIC, LAMP, STONE, type Point } from './marketCraft';
import { gateFestival, lacquer, vermilion } from './royalFestival';
import { ARCHES, BASTIONS, BOTH, CITY_WALLS, NORTH, SOUTH, RAMPART, ROYAL_PAVING, type Bastion } from './royalParcels';
import { amber, archway, biscuit, blue, chalk, copper, flame, frame, gold, ice, ink, lancet, lathe,
  medallion, pave, pennon, pi, polar, rose, sea, shadow, stone, tau, terminal, type Ward } from './royalCraft';

export function avenues({body:c}:Ward){
  const y=ROYAL_PAVING;
  // The inner court has its own, slightly raised floor. The promenade and
  // cross streets run continuously underneath the surrounding gatehouses.
  pave(c,0,(SOUTH+NORTH)/2,RAMPART*2,SOUTH-NORTH,y-.029,'#beaa95',STONE);
  pave(c,0,100,16,10,y,stone,STONE);
  const road=(x:number,z:number,length:number,w:number,ns:boolean)=>{
    const p=frame(x,z,ns?pi/2:0);
    const stripe=(u:number,v:number,span:number,width:number,lift:number,tint:string,k=0)=>{
      const q=p(u,y+lift,v);
      pave(c,q[0],q[2],ns?width:span,ns?span:width,q[1],tint,k);
    };
    const track=ns?.007:0;
    stripe(0,0,length,w,-.013+track,'#e1caaa',STONE);
    for(const sign of BOTH){
      stripe(0,sign*(w*.5-.57),length,.49,.002+track,ink);
      stripe(0,sign*(w*.5-.99),length,.118,.002+track,gold);
    }
  };
  road(0,70.5,49,16,true);
  road(0,69,253,12,false);
  road(0,-69,128,11,false);
  road(0,-76,12,15,true);
  for(const s of BOTH){
    road(64*s,-18,212,9.7,true);
    road(94*s,17,74,12,false);
    road(94*s,-41,61,8,false);
    road(96*s,-11.3,53,10,true);
    road(96*s,46,55,8,true);
    for(const z of [-69,69,17,-41])
      medallion(c,s*64,y+.019,z,3.81,blue,z>0?rose:sea,6);
  }
  medallion(c,0,y+.022,72,6.2,ink,rose);
  for(const s of BOTH)for(let i=0;i<6;i++){
    const z=81+i*3.17;
    c.panel(gold,0,[6*s,y+.012,z],[6.53*s,y+.012,z+1.3],[6*s,y+.012,z+2.6],[5.47*s,y+.012,z+1.3]);
  }
}

function drum({body:c,detail:f,compact}:Ward,t:Bastion){
  const {x,z,r,h,spire}=t,n=(compact?8:12);
  const gate=z===SOUTH&&Math.abs(x)<23;
  lathe(c,x,z,n,[[r+.37,-.52],[r+.37,1.35],[r,2.89],[r,h-3.35],
    [r+.73,h-2.42],[r+.73,h-.51],[r+.86,h-.36],[r+.86,h],[0,h]],stone,STONE);
  const tint=gate?vermilion:z<-84?'#62489e':x<0?sea:blue;
  lathe(c,x,z,n,[[r+.77,h-2.39],[r+.77,h-.54]],tint);
  if(gate) {
    lathe(c,x,z,n,[[r+.12,2.83],[r+.12,3.8]],lacquer);
    lathe(c,x,z,n,[[r+.21,3.8],[r+.21,4.12]],gold);
    lathe(c,x,z,n,[[r+.18,10.11],[r+.18,10.52]],gold);
  }
  for(const [e,b] of [[1.4,r+.39],[h-2.41,r+.76],[h-.47,r+.91]]){
    lathe(c,x,z,n,[[b,e-.29],[b,e]],e===1.4?shadow:gate?gold:copper);
  }
  for(let i=0;i<n;i++){
    const a=tau*(i+.5)/n;
    if(!spire){
      const p=polar(x,h+.43,z,r-.21,a);
      c.box(stone,...p,r*3.42/n,1.02,1.15,STONE,0,a);
    }
    if(i%2&&!gate)continue;
    const radius=r*Math.cos(pi/n);
    const [dx,y,dz]=polar(x,h-(gate?11.2:7.6),z,radius+.014,a);
    lancet(gate?c:f,dx,y,dz,a,gate?1.78:1.12,gate?6.82:3.42,i%3?amber:ice,gate);
    if(gate){
      f.box(chalk,...polar(x,h*.48,z,r+.07,tau*i/n),.53,h-3,.55,STONE,0,tau*i/n);
      f.box(gold,...polar(x,h-3.6,z,r+.07,tau*i/n),.77,.34,.73,0,0,tau*i/n);
    }
  }
  if(spire>0){
    terminal(c,x,z,h,r+.85,spire,gate?blue:tint,n);
    if(gate||z===NORTH||z===SOUTH){
      c.box(gold,x,h+spire+1,z,.18,2.35,.18);
      const p=(u:number,v:number):Point=>[x+u,h+spire+v,z+.33*Math.sin(u*1.51)];
      c.pennant(gate?flame:rose,p(0,2.1),p(0,.56),p(4.9,1.76));
    }
  }
  if(gate){
    for(const s of BOTH) pennon(c,x,h-5.48,z+s*(r+.57),4.63,12.8,s===1?0:pi,vermilion);
    for(const s of BOTH) {
      const u=x+s*(r-.31);
      lathe(c,u,z,8,[[.05,h-4.9],[1.51,h-.74],[1.42,h+3.11]],chalk,STONE);
      terminal(c,u,z,h+3,1.81,5.66,blue,8);
    }
  }
}

function curtain({body:c,detail:f,compact}:Ward,w:typeof CITY_WALLS[number]){
  const {x,z,h}=w,side=w.d>w.w;
  const d=side?w.w:w.d,length=side?w.d:w.w;
  const a=side?pi/2:0;
  const p=frame(x,z,a);
  c.box(stone,x,h*.5-.31,z,length,h+.62,d,STONE,0,a);
  c.box(biscuit,x,.52,z,length,1.39,d+.81,STONE,0,a);
  const tint=z===SOUTH?lacquer:side?sea:shadow;
  c.box(tint,x,h-1.14,z,length,.89,d+.46,0,0,a);
  c.box(gold,x,h-1.69,z,length,.16,d+.52,0,0,a);
  c.box(chalk,x,h-.38,z,length,.73,d+.79,STONE,0,a);
  const count=Math.floor(length/(compact?3.77:2.86));
  for(let i=1;i<count;i++) {
    const u=length*(i/count-.5);
    const pos=p(u,h+.67);
    if(BASTIONS.some(t=>(t.x-pos[0])**2+(t.z-pos[2])**2<t.r**2))continue;
    c.box(stone,...pos,1.54,1.39,d+.3,STONE,0,a);
    if(i%2===0) {
      for(const s of BOTH){
        const point=(v:number,t:number,off=0)=>p(u+v,h-t,(d/2+.038+off)*s);
        f.panel(ink,0,point(-.28,5.64),point(.28,5.64),point(.28,2.51),point(-.28,2.51));
        f.panel(copper,0,point(-.68,5.68),point(.68,5.68),point(.68,5.45),point(-.68,5.45));
        if(i%6===2 && s===1) {
          f.box(biscuit,...p(u,h*.38,0),1.1,h*.76,d+.62,STONE,0,a);
          f.box(chalk,...p(u,h*.76,0),1.47,.39,d+.79,0,0,a);
        }
      }
    }
  }
}

// The inner portal remains visible between two heraldic griffin wings.
function goldenGate({body:c,detail:f}:Ward){
  const x=0,z=SOUTH;
  c.box(ink,x,20.52,z,23,.91,6.55,STONE);
  c.box(gold,x,21.09,z,22.4,.29,6.86);
  const t=frame(x,z,0);
  for(let i=-4;i<=4;i++) {
    const u=i*1.99;
    c.box(stone,u,21.77,z,1.36,1.18,6.29,STONE);
    c.box(chalk,u,22.45,z,1.52,.22,6.59);
  }
  for(const face of BOTH) {
    for(const s of BOTH){
      c.box(chalk,s*10.61,8.8,z,1.9,18,7.4,STONE);
      c.box(gold,s*10.61,9,z,2.31,.47,7.64);
      for(let j=0;j<4;j++){
        const feather=(u:number,y:number,d=0)=>t(s*(u+.38*j),19.32-j*.72+y,face*(3.68+d));
        const length=9.09-j*1.1;
        c.panel(gold,0,feather(1.48,-.24),feather(length*.78,.72),feather(length,1.36),feather(length-1,.26));
        f.panel(chalk,LAMP,feather(2.12,-.31,.053),feather(length,.91,.053),feather(length-1.48,.17,.053));
      }
      const p=frame(s*10.7,z+face*3.82,face===1?0:pi);
      for(let j=0;j<4;j++){
        const y=2.11+j*1.65;
        c.panel(blue,0,p(-.65,y),p(0,y+.69),p(.65,y),p(0,y-.69));
        c.panel(amber,LAMP,p(-.23,y,.046),p(0,y+.33,.046),p(.23,y,.046),p(0,y-.33,.046));
      }
    }
    const center=face*4.01;
    c.box(ink,...t(0,19.63,center),4.6,4.6,.71,0,pi/4);
    c.box(gold,...t(0,19.63,center+face*.42),3.63,3.63,.31,0,pi/4);
    c.box(blue,...t(0,19.63,center+face*.67),2.91,2.91,.25,0,pi/4);
    c.jewel(ice,...t(0,19.63,center+face*.95),1.19,1.69,.68,LAMP);
  }
  // Ribbed portcullis held above the gate, visible from inside the passage.
  for(let i=-6;i<=6;i++) {
    const u=i*1.26,h=15.33-3.33*(i/6)**2;
    f.panel(shadow,FABRIC,t(u-.16,h,-1.2),t(u+.16,h,-1.2),t(u,h-1.43,-1.2));
    f.box(copper,...t(u,h,-1.2),.28,1.25,.3);
  }
}

export function outerFort(ward:Ward,side:-1|0|1) {
  const inZone=(x:number)=>Math.abs(x)<67?side===0:Math.sign(x)===side;
  for(const w of CITY_WALLS)if(inZone(w.x))curtain(ward,w);
  for(const tower of BASTIONS)if(inZone(tower.x))drum(ward,tower);
  for(const g of ARCHES)if(inZone(g.x))archway(ward,g);
  if(!side){
    goldenGate(ward);
    gateFestival(ward);
  }
}
