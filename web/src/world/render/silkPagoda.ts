import { type Craft, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { brass, circle, ivory, litGold, midnight, pi, tau, type ScenicPlan } from './farScenery';

const jade='#15746c',wine='#952539',ink='#382647';
const copper='#b96c32',smoke='#43394a',cedar='#ae342d',celadon='#419a9d';

// Layered octagonal castings and turned fittings share one static batch.
type Course=readonly [radius:number,height:number,color:string,kind?:number];
function mould(c:Craft,x:number,y:number,z:number,n:number,steps:readonly Course[],phase=0) {
  for(let i=0;i<n;i++){
    const a=tau*i/n+phase,b=a+tau/n;
    for(let j=0;j+1<steps.length;j++) {
      const [r,h,color,kind=0]=steps[j],[u,v]=steps[j+1];
      const p=circle(x,y+h,z,r,a),q=circle(x,y+h,z,r,b);
      if(u===0)c.panel(color,kind,p,q,[x,y+v,z]);
      else c.panel(color,kind,p,q,circle(x,y+v,z,u,b),circle(x,y+v,z,u,a));
    }
  }
}

function paperLamp(c:Craft,x:number,y:number,z:number) {
  // The dark contact at the foot, stone bevels and cast collar share
  // adjacent rings. No caps inside the post, even at the two flared ends.
  const n=8;
  mould(c,x,y,z,n,[
    [.606,-.043,'#746469',STONE],[.601,.026,smoke,STONE],[.531,.072,'#8d8184',STONE],[.487,.204,'#bcaca1',STONE],
    [.453,.478,smoke,STONE],[.364,.561,brass],[.198,.603,cedar,WOOD],
    [.163,2.071,ink,WOOD],[.447,2.231,brass],[.427,2.291,ink],[.255,2.337,ink]
  ],pi/n);

  // The brightest paper is halfway between the two metal shades. Thin
  // bamboo ribs are part of the contour, without overlapping glowing faces.
  const paper=['#96342b','#cb5132','#e77840','#f6a75d','#ffc880'];
  const form=[[.255,2.337],[.33,2.405],[.393,2.509],[.436,2.635],[.46,2.783],
              [.46,2.923],[.436,3.071],[.393,3.197],[.33,3.301],[.255,3.369]];
  const at=(i:number,l:number)=>{
    const [r,h]=form[l],offset=Math.abs(i-Math.round(i));
    // Match the octagonal rims exactly at both ends.
    const scale=l===0||l===form.length-1 ? Math.cos(pi/n)/Math.cos((1-2*offset)*pi/n) : 1;
    return circle(x,y+h,z,r*scale,(i+.5)*tau/n);
  };
  for(let i=0;i<n;i++){
    const left=c.compact&&i%2 ? 0 : .031, right=c.compact&&!(i%2) ? 0 : .031;
    for(let j=0;j<form.length-1;j++){
      const hue=paper[Math.min(j,form.length-2-j)];
      c.panel(hue,LAMP,at(i+left,j),at(i+1-right,j),at(i+1-right,j+1),at(i+left,j+1));
      if(left)c.panel(j===4?copper:cedar,WOOD,at(i-left,j),at(i+left,j),at(i+left,j+1),at(i-left,j+1));
    }
  }
  mould(c,x,y,z,n,[
    [.255,3.369,brass],[.331,3.407,ink],[.606,3.451,copper],[.603,3.496,midnight,TILE],
    [.274,3.606,jade,TILE],[.123,3.734,brass],[.12,3.855,litGold],[0,3.966,litGold]
  ],pi/n);
}

function windBell(c:Craft,[x,y,z]:Point) {
  const n=c.compact?5:6;
  mould(c,x,y,z,n,[
    [.242,-1.116,brass],[.236,-1.036,copper],[.177,-.963,'#46756b'],
    [.154,-.788,brass],[0,-.714,ink]
  ]);
  for(const [dx,dz] of [[.021,0],[0,.021]]){
    c.panel(ink,0,[x-dx,y,z-dz],[x+dx,y,z+dz],
      [x+dx,y-.75,z+dz],[x-dx,y-.75,z-dz]);
    c.panel(litGold,0,[x,y-.994,z],[x+dx*3,y-1.13,z+dz*3],
      [x,y-1.234,z],[x-dx*3,y-1.13,z-dz*3]);
  }
  c.pennant('#be352f',[x-.054,y-1.194,z],[x+.052,y-1.194,z],[x+.082,y-1.644,z+.065]);
}

type Radial=(d:number,u:number,up:number)=>Point;

function sweptEaves(c:Craft,a:number,r:number,level:number,post:number,radial:Radial) {
  // Intermediate purlins follow the same section as the sloping tiles.
  const n=c.compact?6:8,layers=c.compact?2:3;
  const edge=(j:number,t:number,lift=0):Point=>{
    const d=(r+3.28-t*(level===4?3.67:3.05))*Math.cos(pi/8);
    const side=j*2/n-1,corner=Math.floor(j);
    // Trim follows the baked facets, including the curled corner tiles.
    const sweep=(corner*2/n-1)**4*(1-j+corner)+((corner+1)*2/n-1)**4*(j-corner);
    return radial(d,side*d*Math.tan(pi/8),3.92+1.33*(1-t)*sweep+(level===4?2.48:1.622)*t*t+lift);
  };
  const beamStart=(j:number)=>radial(r*Math.cos(pi/8),(j*2/n-1)*post,3.62);
  for(let j=0;j<n;j++) {
    c.panel(j%2?ink:smoke,WOOD,beamStart(j),beamStart(j+1),edge(j+1,0,-.136),edge(j,0,-.136));
    c.panel(copper,0,edge(j,0,-.136),edge(j+1,0,-.136),edge(j+1,0),edge(j,0));
    for(let k=0;k<layers;k++) {
      const t=k/layers,q=(k+1)/layers;
      c.panel(k?'#173963':'#166074',TILE,edge(j,t),edge(j+1,t),edge(j+1,q),edge(j,q));
      if(!j) {
        c.panel(brass,0,edge(0,t,.094),edge(.137,t),edge(.137,q),edge(0,q,.094));
        c.panel(copper,0,edge(n,t,.094),edge(n-.137,t),edge(n-.137,q),edge(n,q,.094));
      } else c.panel(celadon,0,edge(j-.046,t,.016),edge(j+.046,t,.016),edge(j+.046,q,.016),edge(j-.046,q,.016));
    }
  }
  const tip=edge(0,0);
  const fin=edge(0,-.066,.492);
  const foot=edge(0,.073,.046);
  for(const sign of [-1,1]){
    const cheek=circle(tip[0],tip[1]+.087,tip[2],.149,a+pi/8+sign*pi/2);
    c.panel(brass,0,foot,cheek,fin);
    c.panel(copper,0,tip,cheek,fin);
  }
  windBell(c,tip);
}

function tierFace(c:Craft,h:number,z:number,a:number,r:number,level:number) {
  const s=Math.sin(a),v=Math.cos(a);
  const radial=(d:number,u:number,up:number):Point=>[s*d+v*u,h+up,z+v*d-s*u];
  const wall=r*.935;
  const w=r*.53;
  const entry=a===0 && level===0;

  const panel=(color:string,offset:number,low:number,high:number,left:number,right:number,k=WOOD)=>
    c.panel(color,k,radial(wall+offset,left,low),radial(wall+offset,right,low),
      radial(wall+offset,right,high),radial(wall+offset,left,high));
  panel('#532239',.21,.339,3.69,-w*.5-.165,w*.5+.165);
  for(const sign of [-1,1]){
    const off=(w*.5+.165)*sign;
    c.panel(ink,WOOD,radial(wall+.21,off,.34),radial(wall-.08,off,.34),
      radial(wall-.08,off,3.686),radial(wall+.21,off,3.686));
  }
  panel(entry?'#762532':'#e89762',.225,.561,3.464,-w*.5,w*.5);
  if(!entry) {
    for(const u of [-.328,0,.328]){
      panel('#f6c185',.239,1.051,2.838,w*(u-.134),w*(u+.134),LAMP);
      panel('#da754b',.242,2.843,3.334,w*(u-.134),w*(u+.134),0);
      panel(ink,.253,.908,3.37,w*u-.028,w*u+.028);
    }
    for(const b of [1.426,2.427,2.743])panel(ink,.26,b,b+.065,-w*.5,w*.5);
  }
  for(const off of [-.493,-.164,.164,.493])panel(ink,.261,.551,3.49,off*w-.067,off*w+.067);
  for(const b of [.67,2.94,3.47])panel(brass,.274,b,b+.092,-w*.521,w*.521,0);
  if(entry) {
    panel(ink,.257,.61,3.42,-.04,.04);
    for(const off of [-.43,.43]){
      const handle=(j:number,r:number)=>radial(wall+.292,off+Math.sin(tau*j/12)*r,2+Math.cos(tau*j/12)*r);
      for(let j=0;j<12;j++)c.panel(j<6?brass:litGold,0,
        handle(j,.174),handle(j,.221),handle(j+1,.221),handle(j+1,.174));
      panel(copper,.286,2.146,2.349,off-.075,off+.075,0);
    }
  }
  const post=r*Math.sin(pi/8);
  const [px,,pz]=radial(r*Math.cos(pi/8),-post,0);
  mould(c,px,h,pz,c.compact?6:8,[
    [.248,.219,cedar,WOOD],[.248,3.314,brass],[.32,3.404,copper],[.32,3.876,ink]
  ]);
  if(!entry) {
    const reach=(wall+.69)*Math.tan(pi/8);
    panel(cedar,.69,.828,.952,-reach,reach);
    c.panel(brass,0,radial(wall+.69,-reach,.952),radial(wall+.69,reach,.952),
      radial(wall+.541,reach-.0617,.952),radial(wall+.541,-reach+.0617,.952));
    for(const off of [-.85,0,.85]) {
      const u=reach*off;
      panel(wine,.648,.343,.867,u-.063,u+.063);
      c.panel(ink,WOOD,radial(wall+.648,u-.063,.343),radial(wall+.648,u-.063,.867),
        radial(wall+.535,u-.063,.867),radial(wall+.535,u-.063,.343));
    }
  }

  sweptEaves(c,a,r,level,post,radial);
  // Alternating tiers reach from the wall to the underside of the roof.
  for(let j=0;j<3;j++) {
    const d=.489+j*.236,b=3.134+j*.179,l=.288+j*.206;
    const arm=(u:number,t:number,up:number)=>radial(wall+d+t,u,b+up);
    panel(j%2?brass:jade,d,b,b+.18,-l,l);
    c.panel(ink,WOOD,arm(-l,0,0),arm(l,0,0),arm(l,-.298,0),arm(-l,-.298,0));
    for(const sign of [-1,1])c.panel(cedar,WOOD,arm(l*sign,0,0),arm(l*sign,0,.18),
      arm(l*sign,-.298,.18),arm(l*sign,-.298,0));
    panel(j%2?ink:brass,d+.016,b-.011,b+.19,-.11,.11,0);
  }
}

function bridgeDeck(c:Craft,plan:ScenicPlan) {
  const pt=(s:number,v:number,up=0):Point=>[s,plan.ground(s,v)+up,v];
  // The existing landing is planar. Keep its collision floor and cover it
  // with a thin inlaid deck; a single dark bed shows between the planks.
  c.panel(smoke,WOOD,pt(-6.087,1,.009),pt(6.087,1,.009),pt(4.087,-28.4,.009),pt(-4.087,-28.4,.009));
  for(let i=0;i<50;i++){
    const v=1-i*.588,w=v-.588;
    const a=6.2-.04*i-.113,b=a-.04;
    const shade=['#996046','#92503c','#995139','#a96948'][i%4];
    c.panel(shade,WOOD,pt(-a,v-.014,.014),pt(a,v-.014,.014),pt(b,w+.01,.014),pt(-b,w+.01,.014));
    for(const s of [-1,1]){
      const strip=(u:number,d:number)=>pt(s*(a-u),v-d,.018);
      c.panel(i%10===0?brass:'#592f32',WOOD,strip(.029,.002),strip(.274,.002),strip(.314,.58),strip(.069,.58));
    }
  }
}

export function paintPagoda(plan:ScenicPlan,z:number,y:number) {
  plan.paint.push(scene=>{
    const c=scene.fixed;

    mould(c,0,y,z,8,[
      [8.88,-.082,'#756873',STONE],[8.856,.03,smoke,STONE],[8.733,.094,'#958993',STONE],[8.68,.212,ivory,STONE],
      [8.38,.221,'#ae9b97',STONE],[8.376,.444,smoke,STONE],[8.59,.487,copper],
      [8.552,.549,ink,WOOD],[8.277,.563,'#baaa9b',STONE],[8.223,.883,ivory,STONE],
      [8.33,.96,smoke,STONE],[8.253,1.017,brass],[7.931,1.03,'#a79b99',STONE],
      [7.93,1.41,smoke,STONE],[8.083,1.533,ivory,STONE],[8.042,1.621,'#b9aa98',STONE],[0,1.621,ivory]
    ],pi/8);
    for(let j=0;j<9;j++){
      const v=-28.39-1.285*j,w=v-1.26;
      for(const s of [-1,1]) {
        const u=s*(3.67-.055*j),f=s*.012;
        c.panel((j+s)%3?'#c8afa1':'#ddc6ab',STONE,[u,.012,v],[f,.012,v],[f,.012,w],[u,.012,w]);
      }
    }
    const turn=pi/4;
    for(let level=0;level<5;level++){
      const h=y+1.62+level*5.44, r=6.58-.744*level;
      // Each upper sill mates to the high edge of the roof below.
      mould(c,0,h,z,8,[
        [r+.974,level ? .102 : -.002,midnight,TILE],[r+.974,.252,brass],
        [r+.995,.344,ink,WOOD],[r,.344,wine,WOOD],[r,3.62,ink]
      ],pi/8);
      for(let i=0;i<8;i++)tierFace(c,h,z,i*turn,r,level);
    }
    bridgeDeck(c,plan);
    const high=y+29.67;
    mould(c,0,high,z,8,[
      [3.214,.11,'#16485e',TILE],[1.54,.748,midnight,TILE],[.365,1.741,brass],[0,1.944,ink]
    ],pi/8);
    c.column(ink,0,high+2.41,z,.22,5.65);
    for(let j=0;j<5;j++)c.column(brass,0,high+1.36+j*.47,z,.98-.14*j,.23);
    c.jewel(litGold,0,high+4.58,z,.38,.708,.38,LAMP);
  });
  for(const side of [-1,1]) for(let j=0;j<6;j++){
    const x=side*(6.2-.4*j),v=1-5.88*j;
    const b=plan.foot(x,v,.61,3.98);
    if(j>0)plan.rail(x+.2*side,v+2.94,.275,2.94,1.26);
    plan.paint.push(({fixed:c})=>{
      paperLamp(c,x,b,v);
      if(j>0) {
        const previous=x+.4*side,w=v+5.88;
        const h=plan.ground(previous,w);
        for(const offset of [.49,1.18])c.beam(wine,[x,b+offset,v],[previous,h+offset,w],.137);
        for(let i=1;i<6;i++){
          const u=x+.4*side*i/6,t=v+.98*i;
          mould(c,u,b,t,4,[[.087,.536,cedar,WOOD],[.087,1.154,cedar]],pi/4);
        }
      }
    });
  }
}
