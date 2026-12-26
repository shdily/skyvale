import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { barrel, beacon, brass, cherry, crate, Facade, jade, navy, pi, post, sides, turn, type StreetArt } from './townDetail';
import { BALLOON as b,GUILD as g } from './townPlan';
import { tileTurret } from './townRoofs';
import { pavement, rose } from './townStreets';

// Segmented canvas, paired ropes and weighted bags on the moored mail ship.
function airpost({base:c,near:n}:StreetArt) {
  const profile=[[8.3,2.53],[10,3.72],[14.9,6.34],[20.4,9.85],[24.8,10.77],
    [29.39,10.19],[33.4,7.9],[36.1,4.9],[37.28,1.74]];
  const count=20;
  const point=(i:number,t:number,bias=0):Point=>{
    const part=Math.min(profile.length-2,Math.floor(t)),u=t-part;
    const [h,r]=profile[part],[height,radius]=profile[part+1];
    const w=r+(radius-r)*u+bias,angle=i*turn/count;
    return [b.x+Math.sin(angle)*w,h+(height-h)*u,b.z+Math.cos(angle)*w];
  };
  for(let i=0;i<count;i++){
    const color=[cherry,'#ea5e37',cream,'#315c70'][i%4];
    for(let j=0;j<profile.length-1;j++) {
      c.panel(color,FABRIC,point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1));
      if(i%2===0)n.beam('#804031',point(i,j,.038),point(i,j+1,.038),.109);
    }
    for(const y of [1.52,3.08,4.8,6.36]) {
      const w=y>5?.235:.107;
      c.panel(trim,0,point(i,y,.065),point(i+1,y,.065),point(i+1,y+w,.071),point(i,y+w,.071));
    }
    const badge=(hue:string,u:number,d:number,bias:number)=>{
      for(const s of sides) {
        const m=i+.5;
        n.panel(hue,FABRIC,point(m-u,4,.062+bias),point(m+u,4,.062+bias),point(m,4+s*d,.072+bias));
      }
    };
    badge(i%4===2?navy:cream,.395,.59,0);
    badge(color,.264,.422,.038);
    if(i%2===0) {
      const a=i*turn/count;
      c.beam(ink,[b.x+Math.sin(a)*2.6,1.68,b.z+Math.cos(a)*1.97],point(i,0),.115);
      c.beam(brass,point(i,6,.07),point(i+.5,5.75,.07),.084);
      c.beam(brass,point(i+.5,5.75,.07),point(i+1,6,.07),.084);
    }
  }
  c.column(navy,b.x,8.44,b.z,2.72,.482,WOOD);
  c.column(trim,b.x,37.38,b.z,1.95,.66);
  c.jewel(navy,b.x,37.86,b.z,1.2,.55,1.2);
  c.column(ink,b.x,39.54,b.z,.109,3.84,WOOD);
  c.pennant(cherry,[b.x,41.23,b.z],[b.x,39.64,b.z],[b.x+4.43,40.12,b.z]);
  c.box(oak,b.x,1.3,b.z,5.76,2.43,4.03,WOOD);
  for(let j=0;j<6;j++)c.box(j%2?'#ad7137':'#d49e5a',b.x,.32+j*.413,b.z,5.88,.281,4.18,FABRIC);
  for(const side of sides){
    const x=b.x+4.74*side;
    post(c,x,b.z,1.45,.35);
    c.beam(cream,[x,1.3,b.z],[b.x+side*2.59,3.98,b.z],.145);
    crate(n,b.x+side*1.38,2.49,b.z,1.96,2.73,1.37);
    for(let k=-2;k<=2;k++)n.jewel('#d8af6b',b.x+k,1.52,b.z+2.04*side,.46,.715,.317);
  }
}

function crest(art:StreetArt) {
  const {base:c,near:n}=art;
  const f=new Facade(art,g.x,g.z+14,0);
  f.disc(c,ink,0,14.2,4.28,4.28,1.54,WOOD,16);
  f.disc(c,brass,0,14.2,4.08,4.08,1.64,0,16);
  f.disc(c,navy,0,14.2,3.75,3.75,1.74,0,16);
  const pt=(u:number,y:number,d=1.82)=>f.point(u,14.2+y,d);
  c.panel(cream,LAMP,pt(-2,.09),pt(-.32,.09),pt(-.32,2.47));
  c.panel(trim,LAMP,pt(.04,2.71),pt(.04,.09),pt(2.21,.09));
  c.panel(cream,LAMP,pt(-2.69,-.25),pt(-1.73,-1.45),pt(1.41,-1.45),pt(2.79,-.25));
  for(let i=-3;i<=3;i++) {
    f.diamond(n,navy,i*.47,13.35,.262,.384,1.86);
  }
}

function mastRoom(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=g;
  pavement(c,'#e5c28c',x,z,g.w,g.d,.029,WOOD);
  pavement(c,'#a63842',x,z+1,9.95,26,.038,FABRIC);
  for(const side of sides)pavement(c,trim,x+side*4.57,z+1,.16,26,.044);
  rose(c,x,z,4.32,navy,.059);
  for(const side of sides) {
    const u=x+side*13.75;
    // Counters of fabric, cargo and stone samples under the two side galleries.
    c.box(ink,u,.734,z,3.33,1.46,16,WOOD);
    c.box('#a25235',u,1.51,z,3.52,.2,16.27,WOOD);
    for(let j=-3;j<=3;j++) {
      const v=z+2.06*j;
      if(side>0){
        for(let k=0;k<2+j%2;k++) {
          const cloth=[cream,cherry,'#4face4',jade][(k+j+3)%4];
          n.box(cloth,u,1.82+k*.44,v,2.6,.406,1.82,FABRIC);
          n.box(brass,u,1.84+k*.44,v,2.63,.443,.231);
        }
      }else if(j%2===0)barrel(n,u,1.62,v,.87,2.08,oak);
      else crate(n,u,1.62,v,1.55,1.3,1.12);
    }
    for(const v of [-7,7]) {
      const a=x+side*9;
      post(c,a,z+v,13.44,.616,navy);
      for(const end of sides)c.beam(oak,[a,10.6,z+v],[a+end*2.91,13.11,z+v],.42);
      const f=new Facade(art,a,z+v,0);
      f.banner(0,10.74,.96,5.53,side===1?jade:cherry,.515);
    }
  }
  // A navigational map and a rack of sealed letters behind the reception.
  c.box('#9d5733',x,.76,z-7.9,13.91,1.51,2.24,WOOD);
  c.box(ink,x,1.57,z-7.9,14.2,.19,2.39,WOOD);
  const counter=new Facade(art,x,z-6.74,0);
  for(let i=-3;i<=3;i++) {
    counter.diamond(n,trim,i*1.81,.78,.93,1.18,.05);
    counter.diamond(n,navy,i*1.81,.78,.682,.91,.081);
    n.box(cream,x+i*1.84,1.741,z-7.64,1.18,.153,.811,FABRIC,0,i*.18);
    n.jewel(cherry,x+i*1.84,1.87,z-7.64,.141,.089,.14);
  }
  const wall=new Facade(art,x,z-13.45,0);
  wall.paint(c,'#2c8391',0,6.65,14.71,8.42,.16);
  const islands=[[-4.8,4.2,1.31],[-2.15,6.37,.94],[1,7.47,1.42],[4.56,7,1.16],[3.73,4.48,.78]];
  for(const [i,[u,v,r]] of islands.entries()) {
    wall.disc(n,trim,u,v,r+.12,r*.73+.09,.19);
    wall.disc(n,'#90b86d',u,v,r,r*.73,.24);
    if(!i)continue;
    const [a,b]=islands[i-1];
    wall.ribbon(n,cream,u,v,a,b,.105,.29);
  }
  for(const s of sides) {
    wall.plank(c,brass,s*7.45,6.65,.27,8.79,.17,.265);
    wall.plank(c,brass,0,6.65+s*4.24,15.15,.28,.18,.27);
  }
  // A compass chandelier fastened to the centre tie beam.
  c.column(ink,x,12.45,z,.078,8.1);
  c.ring(brass,x,8.54,z,2.41,0,pi/2);
  for(let i=0;i<8;i++) {
    const a=i*pi/4;
    beacon(n,[x+Math.sin(a)*2.37,7.92,z+Math.cos(a)*2.37],i%2?.409:.57);
    c.beam(ink,[x,11.3,z],[x+Math.sin(a)*2.37,8.54,z+Math.cos(a)*2.37],.07);
  }
}

export function guild(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z,w,d,h}=g;
  airpost(art);
  mastRoom(art);
  for(const s of sides) {
    const a=x+s*w/2,u=x+s*18;
    c.box('#edc18c',a,h/2,z,.9,h,d,STONE);
    const outside=new Facade(art,a+s*.488,z,s*pi/2),inside=new Facade(art,a-s*.466,z,-s*pi/2);
    for(let j=-2;j<=2;j++) {
      outside.window(j*5.43,3.5,3.41,7.82,'#2d6186','curve');
      inside.window(j*5.43,3.5,3.41,7.82,jade,'curve');
    }
    const front=new Facade(art,x,z+d/2,0);
    front.plank(c,'#f4c891',s*11.1,6.51,9.87,13,.96,0,STONE);
    new Facade(art,x,z+d/2+.484,0).window(s*10.32,2.72,4.1,7.86,cherry,'curve',true);
    new Facade(art,x,z+d/2-.484,pi).window(s*10.32,2.72,4.1,7.86,cherry,'curve');
    front.banner(s*8.13,11.6,1.23,6.91,cherry,.711);
    post(c,x+6.16*s,z+14,13.14,.66,navy);
    beacon(n,[x+s*6.16,5.6,z+14.86],.64);
    const edge=(q:number):Point=>front.point(s*5.93*Math.cos(pi*q*.5),7.34+3.97*Math.sin(pi*q*.5));
    for(let i=0;i<8;i++) {
      const left=edge(i/8),right=edge((i+1)/8);
      c.panel(navy,STONE,left,right,[right[0],13,left[2]],[left[0],13,left[2]]);
      c.beam(i%2?brass:cream,left,right,.621,0);
    }
    // Twin capstan towers anchor the broad fly-away roof.
    c.column('#edd3a6',u,7.63,z+10,3.79,15.26,STONE);
    for(const y of [.89,7.31,14.53]) {
      c.column(ink,u,y,z+10,3.97,.45,WOOD);
      c.column(brass,u,y+.34,z+10,4.05,.19);
    }
    for(let i=0;i<8;i++) {
      const a=i*pi/4;
      const f=new Facade(art,u+3.53*Math.sin(a),z+10+3.53*Math.cos(a),a);
      f.window(0,8.55,1.59,4.84,navy,'curve');
      f.diamond(n,brass,0,4.25,1.74,3.58,.084);
      f.diamond(n,cherry,0,4.25,1.26,2.86,.103);
    }
    tileTurret(art,u,z+10,14.92,5.06,10.47,'#167a8d');
    c.column(brass,u,26.73,z+10,.095,3.62);
    c.pennant(cherry,[u,28.48,z+10],[u,26.9,z+10],[u+3.42,27.23,z+10]);
  }
  c.box('#b37b54',x,h/2,z-d/2,32,h,.91,STONE);
  for(const s of sides){
    const end=z+s*14;
    c.panel('#9a583a',WOOD,[x-16,13,end],[x+16,13,end],[x,22.6,end]);
    for(let k=-3;k<=3;k++) {
      const up=9.6-2.31*Math.abs(k);
      c.box(ink,x+k*3.8,13+up/2,end,.29,up,.31,WOOD);
      if(s===1)n.jewel(lamp,x+k*3.8,13.51,end+.22,.337,.337,.337,LAMP);
    }
    if(s===-1){
      const back=new Facade(art,x,end-.46,pi);
      for(let i=-2;i<=2;i++)back.window(i*5.77,3,3.2,8,'#3e6768','curve');
    }
  }
  for(const v of [0,-7,7])c.box(oak,x,12.61,z+v,32,.72,.47,WOOD);
  const pitch=(side:number,i:number,j:number):Point=>{
    const t=i/4,upturn=1.78*(Math.abs(j)/4)**5;
    return [x+side*17.3*t,13.11+9.74*(1-t)+upturn,z+3.92*j];
  };
  for(const s of sides)for(let j=-4;j<4;j++) {
    for(let i=0;i<4;i++) {
      c.panel(i%2?'#ba304b':'#d6493c',TILE,pitch(s,i,j),pitch(s,i+1,j),pitch(s,i+1,j+1),pitch(s,i,j+1));
      if(j%2===0)n.beam(ink,pitch(s,i,j),pitch(s,i+1,j),.31);
      if(j===3||j===-4) {
        const v=j===3?4:-4;
        c.beam(brass,pitch(s,i,v),pitch(s,i+1,v),.388);
      }
    }
    c.beam(ink,pitch(s,4,j),pitch(s,4,j+1),.528);
    if(s===1)c.beam(brass,pitch(s,0,j),pitch(s,0,j+1),.39);
  }
  crest(art);
}
