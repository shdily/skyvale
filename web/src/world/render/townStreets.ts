import { Craft, cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';
import { gardenBranch, gardenCrown } from './painterly/gardenTrees';
import { beacon, brass, cherry, jade, navy, pi, post, sides, type StreetArt } from './townDetail';
import { tileTurret } from './townRoofs';
import {
  BASKETS, BENCHES, BOX_HEDGES, CANAL, EAST_POST, FLOWERING_TREES, FRUIT_TREES,
  LAMPOSTS, STREET_SEALS, TOWN_BOUNDS,
} from './townPlan';

export function pavement(c:Craft,color:string,x:number,z:number,w:number,d:number,y:number,k=STONE){
  c.panel(color,k,[x-w/2,y,z-d/2],[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2]);
}

// Inlaid eight-point wind roses pick out the new crossroads on the long road.
export function rose(c:Craft,x:number,z:number,r:number,accent:string,y=.037) {
  const p=(i:number,d:number):Point=>[x+r*d*Math.sin(i*pi/8),y,z+r*d*Math.cos(i*pi/8)];
  for(let i=0;i<16;i++) {
    c.panel(brass,0,p(i,1),p(i+1,1),p(i+1,.945),p(i,.945));
    c.panel(navy,STONE,p(i,.945),p(i+1,.945),p(i+1,.87),p(i,.87));
    const a=i%2?.32:.84,b=i%2?.84:.32;
    c.panel(accent,STONE,p(i,.87),p(i+1,.87),p(i+1,b),p(i,a));
    c.panel(i%2?'#ffd27a':cream,0,p(i,a),p(i+1,b),p(i+1,.17),p(i,.17));
    c.panel(i%2?navy:jade,0,p(i,.17),p(i+1,.17),[x,y,z]);
  }
}

export function streets(c:Craft) {
  const {minX,maxX,minZ,maxZ}=TOWN_BOUNDS;
  const {west,east,north,south}=CANAL;
  const slab=(x:number,end:number,z:number,stop:number,color:string,k=STONE)=>{
    c.box(color,(x+end)/2,-.15,(z+stop)/2,end-x,.3,stop-z,k);
  };
  // The old market remains flush with its apron. Leave a real channel
  // in the slab so the shallow water does not coincide with the stones.
  slab(minX,-48,minZ,north,'#c8b49a');
  slab(minX,-48,south,maxZ,'#c8b49a');
  slab(minX,west,north,south,'#baa575');
  slab(east,-48,north,south,'#c8b49a');
  slab(-48,48,minZ,-37,'#c8b49a');
  slab(-48,48,37,maxZ,'#c8b49a');
  slab(48,maxX,minZ,maxZ,'#c8b49a');

  // Station courtyards, orchard turf and guild terrace.
  for(const [x,z,w,d,color] of [
    [-135,26.5,47,40,'#83a455'],[-135,-40,45,49,'#879f55'],[-82,-24,54,37,'#d7bfa8'],
    [-135,59,47,25,'#b79258'],[-99,57,29,24,'#c6956e'],[-67,58,24,26,'#caa381'],
    [0,60,37,26,'#85a05a'],[61,24,29,25,'#ba9161'],[61,-29,27,34,'#ceb295'],
  ] as const)pavement(c,color,x,z,w,d,.008,color.startsWith('#8')?0:STONE);
  for(const [x,z,w,d] of [
    [-105,0,114,9.86],[64,0,32,9.86],[-81.8,-10,10,16],
    [-135,-12,8,22],[-135,23,7.74,40],[-82,17.5,9,28],[-82,58,8.2,21],
    [-55,-18,7.5,109],[-56,56,7,38],[51,0,6,149],[61,-9,8,17],[61,9,8,14],
    [-14,-42,122,7],[0,42,94,7],[0,49,8,13],
  ])pavement(c,'#f5dbb9',x,z,w,d,d>w?.018:.023);
  for(const s of sides)for(const [x,z,w,d] of [
    [-105,s*4.55,114,.23],[64,s*4.55,32,.23],[-135+s*3.54,21, .23,32],
    [-135+s*3.57,-14,.23,18],[-82+s*4.1,17,.23,24],
    [0,42+s*3.47,94,.23],[-14,-42+s*3.47,122,.23],
  ])pavement(c,'#496a6d',x,z,w,d,.029);
  for(const [x,z,r] of STREET_SEALS)rose(c,x,z,r,z?'#a25b4b':'#20617b');
  for(let j=-38;j<=18;j++) {
    if(j>=-12&&j<=12)continue;
    const x=j*4;
    if(STREET_SEALS.some(([u,v,r])=>!v&&Math.abs(x-u)<r+1))continue;
    for(const s of sides) {
      const z=s*3.84;
      c.panel('#9f6945',STONE,[x-.52,.033,z],[x,.033,z+.36],[x+.52,.033,z],[x,.033,z-.36]);
    }
  }
}

function tree(art:StreetArt,x:number,z:number,k:number,seed:number,fruit:boolean) {
  const {base:c,near:n}=art;
  const shades=fruit?['#316445','#538b48','#77a449','#b5c751']:
    seed%2?['#ab4f68','#ef7a83','#ff9fac','#fed3b9']:['#437552','#6f994c','#89b856','#c0cc59'];
  if(!fruit){
    c.box('#996c4c',x,.32*k,z,1.52*k,.64*k,1.52*k,STONE);
    c.box('#e3bc8a',x,.62*k,z,1.66*k,.17*k,1.66*k,STONE);
  }
  const toe:Point=[x,fruit?-.23:.3*k,z],elbow:Point=[x+.24*k,2.98*k,z+.12*k];
  gardenBranch(c,'#864b30',toe,elbow,.639*k,.38*k);
  for(let j=0;j<6;j++) {
    const a=j*2.4+seed,dx=Math.sin(a),dz=Math.cos(a);
    const y=2.58+(.86+j*.157)*k;
    const b:Point=[elbow[0]+dx*k*.47,y-.68,elbow[2]+dz*k*.47];
    const t:Point=[x+dx*k*1.87,y+1.21*k,z+dz*k*1.87];
    gardenBranch(c,oak,elbow,b,.213*k,.18*k);
    gardenBranch(c,oak,b,t,.18*k,.056*k);
    gardenCrown(c,shades[j%2],...t,1.91*k,1.43*k,1.65*k);
    gardenCrown(n,shades[2+j%2],t[0]+dx*.51*k,t[1]+.75*k,t[2]+dz*.29*k,1.56*k,1.5*k,1.38*k);
    for(let m=0;m<(c.compact?2:4);m++){
      const r=2.8-.36*Math.sin(j*42+m);
      const u=x+r*k*Math.sin(a+.2*m),v=z+r*k*Math.cos(a+.2*m);
      const blade=(t:number):Point=>[u+t*dz*k*.47,y+.19*m+(.26-.22*Math.abs(t))*k,v+t*dx*k*.56];
      if(fruit) {
        n.jewel(m%3===2?'#f27835':'#ffce4e',u,y+m*.19-.08,v,.25*k,.35*k,.251*k);
        n.panel('#aebf43',FABRIC,blade(-.1),blade(1),[u+dz*.33,y+.19*m+.55,v+dx*.31]);
      }else {
        n.panel(shades[2+m%2],FABRIC,blade(-1),[u+.14,y+.19*m-.11,v],blade(1),blade(0));
      }
    }
  }
  gardenCrown(c,shades[2],x,2.5+3.64*k,z,2.3*k,2.31*k,2.23*k);
  gardenCrown(n,shades[3],x-.23,2.5+4.62*k,z+.14,1.4*k,1.51*k,1.73*k);
}

function hedge(art:StreetArt,x:number,z:number,w:number,d:number) {
  const {base:c,near:n}=art;
  const long=w>d;
  c.box('#87654c',x,.31,z,w,.62,d,WOOD);
  const count=Math.ceil(Math.max(w,d)/.95);
  // Reserve room for the folded leaf tips at both ends of the planter.
  // Keep the same number of overlapping crowns and flower pairs.
  const span=Math.max(w,d)-.52;
  for(let j=0;j<count;j++){
    const t=((j+.5)/count-.5)*span,u=x+(long?t:0),v=z+(long?0:t);
    gardenCrown(c,'#418949',u,.79,v,long?.76:w*.54,.38,long?d*.54:.76);
    gardenCrown(n,j%2===0?'#679538':'#98b954',u,.97,v,.71,.41,.61);
    for(const s of sides) {
      const cx=u+(long?0:s*.42),cz=v+(long?s*.42:0);
      const hue=['#ff9c92',cream,'#ffbe34'][(j+1+s)%3];
      const p=(i:number):Point=>[cx+.16*Math.sin(pi*i*.5),1.25+.11*Math.sin(i*pi*.5),cz+.16*Math.cos(pi*i*.5)];
      n.panel(hue,LAMP,p(0),p(1),p(2),p(3));
    }
  }
}

export function greenery(art:StreetArt,west:boolean) {
  const {base:c,near:n}=art;
  const here=(x:number)=>west===(x< -55);
  for(const [i,[x,z,k]] of FLOWERING_TREES.entries())if(here(x))tree(art,x,z,k,i,false);
  if(west)for(const [i,[x,z,k]] of FRUIT_TREES.entries())tree(art,x,z,k,i,true);
  for(const [x,z,w,d] of BOX_HEDGES)if(here(x))hedge(art,x,z,w,d);
  for(const [x,z] of BENCHES)if(here(x)){
    const face=z<0?1:-1;
    for(const i of sides)c.box(ink,x+i*1.64,.36,z,.23,.68,.98,WOOD);
    for(const j of [-1,0,1])c.box('#a65632',x,.661,z+j*.32,4.2,.16,.27,WOOD);
    for(const i of sides)n.box(ink,x+i*1.61,1,z-face*.46,.22,1.31,.22,WOOD);
    for(const j of [1.21,1.53])c.box('#a65632',x,j,z-face*.46,4.11,.23,.149,WOOD);
  }
  for(const [x,z] of LAMPOSTS)if(here(x)){
    post(c,x,z,3.86,.38,navy);
    beacon(c,[x,4.63,z],.582);
    n.box(brass,x,5.345,z,.118,1.26,.118);
    n.jewel(trim,x,5.91,z,.24,.35,.24,LAMP);
  }
  if(west)for(const [x,z] of BASKETS) {
    c.taper('#b77735',x,.44,z,.813,.88,WOOD);
    for(let j=0;j<7;j++){
      const a=j*2.4,r=j<5?.43:.18;
      n.jewel(j%2?'#f39932':'#ffce46',x+r*Math.sin(a),.889+.046*j,z+r*Math.cos(a),.247,.288,.245);
    }
  }
}

export function entrance(art:StreetArt) {
  const {base:c,near:n}=art,x=EAST_POST;
  for(const sign of sides) {
    const z=7.8*sign;
    post(c,x,z,9.76,.97,navy);
    for(const y of [1.09,6.46,9.14])c.box(brass,x,y,z,1.93,.28,1.93);
    c.box(cherry,x,7.73,z,2.3,2.13,2.38,WOOD);
    for(const u of sides){
      const p=(a:number,b:number):Point=>[x+1.18*u,b,z+a];
      c.panel(lamp,LAMP,p(-.672,6.94),p(.672,6.94),p(.672,8.57),p(-.672,8.57));
      n.box(ink,x+1.217*u,7.735,z,.062,1.89,.113,WOOD);
      n.box(ink,x+1.219*u,7.735,z,.066,.114,1.62,WOOD);
    }
    tileTurret(art,x,z,9.32,2.07,4.25,jade);
  }
  const string=(v:number):Point=>[x,7.34+.026*v*v,v];
  for(let i=0;i<16;i++) {
    const v=(i-8)*.875,end=v+.875;
    c.beam(ink,string(v),string(end),.073);
    if(i===7||i===8)continue;
    c.pennant([cherry,cream,jade,trim][i%4],string(v+.04),string(end-.04),[x,string(v+.43)[1]-1.02,v+.43]);
  }
}
