import * as THREE from 'three';
import { shops } from './pinkRules';
import {
  Surface, bloom, cream, festivalLamp, gold, honey, leaf, loop, plum, shopWindow,
  tau, stockWares, wood, type P, type Palette,
} from './pinkStalls';

const ends = [-1,1];
const names = ['花签铺','糖画摊','织愿坊','暖饮车','灯彩铺','甜品车','发饰铺','礼盒驿'];
const shopOrder = [0,2,4,6,1,3,5,7] as const;
const dyes: Palette[] = [
  {velvet:0xd54578,silk:0xffced5,trim:0xf68890,jewel:0x137e7c},
  {velvet:0xd55648,silk:0xffdc9e,trim:0xf99c4e,jewel:0xa52951},
  {velvet:0x187e82,silk:0xb2eee0,trim:0x54b8aa,jewel:0xb93366},
  {velvet:0xa73759,silk:0xffc495,trim:0xeb794e,jewel:0x1a8280},
  {velvet:0xc52d52,silk:0xffbe8d,trim:0xec6652,jewel:0x1a7772},
  {velvet:0xdf699a,silk:0xffe2d8,trim:0xfa9f99,jewel:0x9671af},
  {velvet:0x8764a9,silk:0xfbc9e3,trim:0xe990b7,jewel:0x217d87},
  {velvet:0x14877c,silk:0xffecd0,trim:0x6ac6a7,jewel:0xb4355e},
];

// A curved hipped pavilion. The draped panels on the ends meet the
// long panels at all six stations, including the swept-up corner hems.
function* canopy(m: Surface, lit: Surface, p: Palette, variant: number) {
  const height=[1.39,1.16,1.53,1.02][variant%4];
  const rise=(t:number)=>3.4+height*(.61*t+.39*t*t);
  const inset=(t:number)=>3.854-.714*t;
  const span=(t:number)=>2.836-2.664*t;
  const bevel=(t:number)=>.174*(1-t)**2;
  for(const s of ends){
    for(const flank of [false,true]){
      const count=flank?10:14;
      for(let k=0;k<count;k++){
        const tint=k%2===0?p.silk:p.velvet;
        const cloth=(u:number,t:number):P=>{
          const a=(k+u)*2/count-1;
          const fold=Math.sin(Math.PI*u)*Math.min(1,(1-t)*2);
          const w=inset(t),d=span(t);
          const y=rise(t)+bevel(t)*(flank?1:a**4)+.038*fold;
          return flank?[s*(w+.035*fold),y,a*d]:[w*a,y,s*(d+.044*fold)];
        };
        m.sheet(tint,4,5,cloth);
        // Each row of embroidery uses the same seven stations along the
        // hem. Sample the cloth once, including the lifted corner seam.
        const stitches=6;
        const hem=Array.from({length:stitches+1},(_,j)=>cloth(j/stitches,0));
        const skirt=(u:number,v:number):P=>{
          const [x,y,z]=hem[Math.round(u*stitches)];
          const curve=Math.sin(Math.PI*u);
          const kick=.067*v*curve-.03*Math.sin(Math.PI*v);
          const h=y-v*(.158+.219*curve);
          return flank?[x+s*kick,h,z]:[x,h,z+s*kick];
        };
        m.sheet(tint,stitches,2,(u,v)=>skirt(u,v*.86));
        m.sheet(gold,stitches,1,(u,v)=>skirt(u,.86+.14*v));
        if(k%2===1){
          // Two rows of goldwork on the scalloped velvet. Keep the cords
          // parallel to the hem, including the lifted corner sections.
          m.sheet(honey,stitches,1,(u,v)=>{
            const [x,y,z]=skirt(u,.677+.052*v);
            return flank?[x+s*.012,y,z]:[x,y,z+s*.012];
          });
          const [x,y,z]=skirt(.5,1);
          lit.bead(honey,x,y-.033,z,.043,.069);
        }
        if(k%4===3)yield;
      }
      yield;
    }
    for(const side of ends){
      m.cord(honey,Array.from({length:6},(_,i)=>{
        const t=i/5;
        return [side*inset(t),rise(t)+bevel(t)+.012,s*span(t)];
      }),.034);
    }
    const x=s*2.965,y=rise(1)+.016;
    m.turn(gold,x,y,0,[[.199,0],[.194,.113,honey],[.097,.182],[.114,.221],[.085,.273]],12);
    lit.pearl(0xffcb81,x,y+.383,0,.149,.173,.149,12,8);
    m.turn(gold,x,y+.517,0,[[.084,0],[.095,.057,honey],[.051,.098],[0,.222]],10);
  }
  m.box(p.velvet,0,rise(1)-.05,0,6.29,.112,.35);
  m.box(gold,0,rise(1)+.043,0,6.38,.092,.245);
  // A line of small brass stars across the crest.
  for(let i=-4;i<=4;i++){
    m.turn(honey,i*.632,rise(1)+.082,0,[[.065,0],[.076,.054],[0,.144]],8);
  }
}

// Hand-cut brush paths on a 12-unit square. Stroke geometry keeps the
// eight signboards legible without a system font or a canvas atlas.
const lettering: Record<string,string> = {
  花:'1,2 11,2/4,1 4,4/8,1 8,4/4,5 3,7 1,9/3,7 3,11/6,5 6,10 7,11 10,11 11,9/10,5 8,7 5,9',
  签:'3,1 1,4/2,2 5,2/3,2 4,4/8,1 6,4/7,2 11,2/9,2 10,4/1,7 6,4 11,7/4,7 8,7/2,8 3,10/5,8 6,10/10,8 8,10/1,11 11,11',
  铺:'2,1 1,4/2,2 4,2/1,5 4,5/1,7 4,7/2,5 2,11 4,9/5,3 11,3/8,1 8,11/10,1 11,2/5,11 5,5 11,5 11,11 10,11/5,7 11,7/5,9 11,9',
  糖:'1,2 2,4/4,2 3,4/1,5 4,5/2,1 2,11/2,6 1,9/3,6 4,8/7,1 8,2/11,2 5,2 5,8 4,11/6,4 10,4 10,7 6,7/5,5 11,5/8,3 8,8/6,8 10,8 10,11 6,11 6,8',
  画:'1,1 11,1/3,3 9,3 9,9 3,9 3,3/6,3 6,9/3,6 9,6/1,3 1,11 11,11 11,3',
  摊:'1,3 4,3/3,1 3,11 2,11/1,7 4,5/4,3 6,3 5,8 4,10/4,5 6,9/8,1 6,5/7,4 7,11/9,1 10,3/7,3 11,3/9,3 9,10/7,5 11,5/7,8 11,8/7,10 11,10',
  织:'4,1 1,5 4,5/5,3 1,8 5,7/1,11 5,9/6,2 11,2 11,7 6,7 6,2/7,8 5,11/9,8 11,11',
  愿:'11,1 2,1 2,7 1,11/7,1 6,3/4,3 10,3 10,6 4,6 4,3/4,4.5 10,4.5/7,6 7,8 6,8/5,6 3,8/9,6 11,8/4,9 3,11/5,9 6,11 9,11 10,10/7,9 8,10/10,9 11,10',
  坊:'1,4 4,4/3,1 3,9/1,10 5,8/7,1 8,3/5,3 11,3/7,3 7,7 5,11/7,6 11,6 10,11 8,11',
  暖:'1,2 4,2 4,10 1,10 1,2/1,6 4,6/5,2 11,1/5,3 6,4/8,3 8,4/11,2 10,4/5,5 11,5/5,7 11,7/7,5 6,9 4,11/7,8 11,8 9,10 6,11/7,8 9,10 11,11',
  饮:'3,1 1,5/2,3 5,3 4,5/3,5 3,11 5,9/8,1 6,5/7,3 11,3 10,6/8,5 8,7 7,9 5,11/8,6 9,9 11,11',
  车:'1,3 11,3/5,1 2,7 11,7/7,5 7,11/1,9 11,9',
  灯:'2,4 1,7/3,1 3,7 1,11/5,3 3,6/3,7 5,10/5,2 11,2/9,2 9,11 7,11',
  彩:'1,2 7,1/1,3 2,5/4,3 4,5/7,2 6,5/1,6 7,6/4,5 4,11/4,6 1,10/4,6 7,9/11,1 8,4/11,4 8,7/11,7 9,10 7,11',
  甜:'1,2 6,1/1,5 6,5/4,2 4,7/2,7 6,7 6,11 2,11 2,7/6,3 11,3/7,1 7,11 10,11 10,1/7,7 10,7',
  品:'3,1 9,1 9,5 3,5 3,1/1,7 5,7 5,11 1,11 1,7/7,7 11,7 11,11 7,11 7,7',
  发:'3,2 2,4 11,4/6,1 5,5 3,9 1,11/5,6 10,6 8,9 4,11/5,6 7,9 11,11/9,1 10,2',
  饰:'3,1 1,5/2,3 5,3 4,5/3,5 3,11 5,9/7,1 5,5/6,3 11,3/8,4 8,11/5,10 5,6 11,6 11,10 10,10',
  礼:'3,1 4,2/1,4 5,4 3,7 1,8/3,7 3,11/4,6 6,8/7,1 7,10 8,11 10,11 11,8',
  盒:'1,4 6,1 11,4/4,4 8,4/3,5 9,5 9,7 3,7 3,5/2,11 2,8 10,8 10,11/5,8 5,11/7,8 7,11/1,11 11,11',
  驿:'1,2 4,2 3,7/2,4 1,7 4,7 4,11 2,11/1,9 3,9/5,1 11,1 9,4 5,6/6,1 8,4 11,5/6,7 10,7/5,9 11,9/8,5 8,11',
};

function board(m: Surface, lit: Surface, title: string, p: Palette) {
  const y=3.481;
  const edge=([x,h]:number[],scale:number,z:number):P=>[x*1.115*scale,y+h*1.214*scale,z];
  const points=[[-1.53,0],[-1.348,-.197],[-1.32,-.328],[-1.15,-.394],[1.15,-.394],[1.32,-.328],[1.348,-.197],[1.53,0],
    [1.348,.197],[1.32,.328],[1.15,.394],[-1.15,.394],[-1.32,.328],[-1.348,.197]];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    m.face(wood,edge(a,1,2.85),edge(b,1,2.85),edge(b,1,2.948),edge(a,1,2.948));
    lit.face(i<7?0xe89b47:0xffdf8b,edge(a,1,2.948),edge(b,1,2.948),edge(b,.932,2.983),edge(a,.932,2.983));
    lit.face(0x872136,edge(a,.932,2.983),edge(b,.932,2.983),edge(b,.898,2.977),edge(a,.898,2.977));
    lit.face(0xffbb58,edge(a,.898,2.977),edge(b,.898,2.977),edge(b,.871,2.979),edge(a,.871,2.979));
    lit.face(0x791b37,[0,y,2.974],edge(a,.871,2.979),edge(b,.871,2.979));
    m.face(p.velvet,[0,y,2.849],edge(b,1,2.85),edge(a,1,2.85));
  }
  for (const [i,name] of [...title].entries()) {
    const x=(i-1)*.706;
    for(const stroke of lettering[name].split('/')){
      const path=stroke.split(' ').map(s=>s.split(',').map(Number));
      for(let j=1;j<path.length;j++){
        const [u,v]=path[j-1], [a,b]=path[j];
        const length=Math.hypot(a-u,b-v), dx=(a-u)/length, dy=(v-b)/length;
        const point=(s:number,t:number):P=>[
          x+((s?a:u)-6)*.053+(s?.019:-.019)*dx-t*dy,
          y+(6-(s?b:v))*.055+(s?.019:-.019)*dy+t*dx,2.994,
        ];
        lit.face(0xfff5c4,point(0,-.025),point(1,-.022),point(1,.022),point(0,.025));
      }
    }
  }
  for(const s of ends){
    const x=s*1.216;
    for(let i=0;i<6;i++){
      const point=(t:number,d:number):P=>[x+d*Math.cos(t*tau/6),y+d*Math.sin(t*tau/6),2.986];
      lit.face(i%2?0xff9071:honey,point(i,.028),point(i-.47,.092),point(i,.156),point(i+.47,.092));
    }
    lit.face(cream,[x-.039,y,2.989],[x,y-.055,2.989],[x+.039,y,2.989],[x,y+.055,2.989]);
    m.box(wood,s*.938,3.35,2.715,.114,.128,.344);
  }
}

function* posts(m: Surface, p: Palette) {
  for(const side of ends)for(const end of ends){
    const x=side*3.53,z=end*2.41;
    m.turn(wood,x,0,z,[
      [.244,0,plum],[.244,.105],[.225,.147,gold],[.181,.192,honey],[.161,.267],
      [.155,.413,p.velvet],[.172,.464,gold],[.135,.54,honey],[.127,.591],[.116,2.731],
      [.142,2.78,gold],[.158,2.85,p.jewel],[.143,2.928],[.203,3.071,gold],[.222,3.137,honey],
      [.194,3.178,p.velvet],[.216,3.358],[.263,3.452,gold],
    ],12);
    // Paired carved brackets under the fascia, finished on both sides.
    for(const along of [false,true]){
      const point=(d:number,y:number,w:number):P=>[
        x-side*(along?d:w),y,z-end*(along?w:d),
      ];
      const sections=[[.093,2.571],[.23,2.82],[.48,3.053],[.777,3.181],[1.064,3.218]];
      for(let j=1;j<sections.length;j++){
        const [u,h]=sections[j-1],[v,k]=sections[j];
        for(const s of ends)m.face(j%2?p.trim:gold,point(u,h,s*.074),point(v,k,s*.074),
          point(v,3.325,s*.074),point(u,3.325,s*.074));
        m.face(plum,point(u,h,-.074),point(v,k,-.074),point(v,k,.074),point(u,h,.074));
      }
    }
    if(end===1)yield;
  }
  for(const s of ends){
    m.box(plum,0,3.31,s*2.411,7.321,.197,.179);
    m.box(gold,0,3.222,s*2.411,7.327,.044,.204);
    m.box(wood,s*3.53,3.326,0,.21,.174,4.982);
    // Rippled velvet draws aside at the mid-height tie, leaving the
    // crossing beside the seller open and the rear shelves in view.
    for(const end of ends){
      const curtain=(u:number,v:number):P=>{
        const pull=Math.sin(Math.PI*v);
        return [s*(3.599+.069*Math.cos(tau*4*u)+.019*pull),
          .266+3.067*v+.081*(1-v)*Math.cos(tau*4*u),end*(2.324-(1.233-.762*pull)*u)];
      };
      m.sheet(p.velvet,16,8,curtain);
      m.box(gold,s*3.599,1.788,end*2.082,.197,.156,.539);
      m.box(honey,s*3.599,1.788,end*2.082,.209,.053,.557);
      const c=curtain(1,.5);
      m.cord(gold,[c,[c[0]+s*.15,c[1]-.057,c[2]-.176*end],[c[0]+s*.158,c[1]-.367,c[2]-.216*end]],.031);
      m.pearl(p.jewel,c[0]+s*.158,c[1]-.411,c[2]-.216*end,.067,.106,.067);
    }
    yield;
  }
}

function* back(m: Surface, lit: Surface, p: Palette, kind:number) {
  m.box(wood,0,1.681,-2.43,7.03,3.302,.143);
  for(const y of [.186,1.046,3.106]){
    m.box(plum,0,y,-2.456,7.083,.116,.308);
    m.box(gold,0,y+.064,-2.456,7.118,.027,.319);
  }
  for(let j=-5;j<=5;j++){
    m.box(j%2?p.velvet:p.jewel,j*.582,.597,-2.514,.533,.628,.053,'front');
  }
  for(const s of ends){
    const x=s*2.094;
    // Pearl glass with a fanlight and brass mullions on the alley side.
    lit.face(0xffba71,[x-.891,1.204,-2.525],[x+.891,1.204,-2.525],[x+.891,2.313,-2.525],[x-.891,2.313,-2.525]);
    const point=(a:number,d:number):P=>[x+.891*Math.cos(a),2.313+.644*Math.sin(a),d];
    const arc=Array.from({length:13},(_,i)=>point(i*Math.PI/12,-2.577));
    for(let i=0;i<12;i++){
      lit.face(i%2?0xffbb79:0xffda95,[x,2.313,-2.525],point(i*Math.PI/12,-2.525),point((i+1)*Math.PI/12,-2.525));
      if(i%3===0)m.cord(gold,[[x,2.313,-2.558],arc[i]],.022,5);
    }
    m.cord(p.jewel,[[x+.891,1.193,-2.577],...arc,[x-.891,1.193,-2.577]],.063);
    for(const d of [-1,0,1])m.box(wood,x+d*.439,1.737,-2.551,.047,1.166,.054);
    for(const y of [1.213,1.809,2.318])m.box(gold,x,y,-2.566,1.804,.056,.036);
    m.box(p.jewel,x,1.167,-2.567,2.023,.14,.377);
    yield;
    shopWindow(m,lit,p,kind,x);
    yield;
  }
  m.cord(gold,loop(28,t=>[.758*Math.sin(t),2+.758*Math.cos(t),-2.579]),.044,7,true);
  // Turn the relief outwards for the rear street.
  for(let i=0;i<8;i++){
    m.sheet(i%2?cream:p.trim,2,4,(u,v)=>{
      const t=(i+.41*(2*u-1)*Math.sin(.12+v*2.85))*tau/8;
      const d=.132+(.552-.157*(u-.5)**2)*v;
      return [d*Math.sin(t),2+d*Math.cos(t),-2.531-.088*Math.sin(v*3)-.017*Math.sin(u*3)];
    });
  }
  lit.pearl(honey,0,2,-2.573,.172,.172,.089,12);
  // Round glazed silk behind the vendor. Leave the centre free of lines
  // so the face is legible against the lighter paper at night.
  for(let i=0;i<32;i++){
    const at=(a:number,r:number,d=-2.303):P=>[r*Math.sin(tau*a/32),1.91+r*Math.cos(tau*a/32),d];
    lit.face(i<8||i>=24?0xffde9b:0xffb176,[0,1.91,-2.303],at(i,.827),at(i+1,.827));
    lit.face(0xffe2a5,at(i,.827),at(i,.87),at(i+1,.87),at(i+1,.827));
    if(i%2===0)lit.face(0xb82f41,at(i,.639,-2.297),at(i-.87,.785,-2.297),at(i,.829,-2.297),at(i+.87,.785,-2.297));
  }
}

function* counter(m: Surface,lit: Surface,p: Palette,cart: boolean) {
  const foot=cart?.309:.037;
  m.box(plum,0,(foot+.934)*.5,2.583,6.604,.934-foot,.557);
  m.box(wood,0,.942,2.627,6.736,.089,.647);
  m.box(gold,0,.978,2.643,6.813,.051,.682);
  m.box(cream,0,1.017,2.64,6.844,.046,.72);
  m.box(gold,0,foot+.018,2.6,6.673,.076,.589);
  const count=cart?5:7,w=cart?.777:.917;
  for(let i=0;i<count;i++){
    const x=w*(i-(count-1)*.5);
    const y=(foot+.911)*.5, h=.783-foot;
    const c=i%2===0?p.velvet:p.jewel;
    m.box(c,x,y,2.867,w-.045,h,.036,'back');
    const diamond=(r:number,d:number,color:number)=>{
      const X=r*(w-.11)/2,Y=r*(h-.057)/2;
      m.face(color,[x-X,y,d],[x,y-Y,d],[x+X,y,d],[x,y+Y,d]);
    };
    diamond(1,2.889,gold);
    diamond(.857,2.893,c);
    if(i%2===1) bloom(m,x,y,2.895,cart?.128:.168,p.silk,5);
    else{
      for(let j=0;j<6;j++){
        const petal=(a:number,r:number):P=>[x+r*.169*Math.cos(tau*a/6),y+r*.239*h*Math.sin(tau*a/6),2.898];
        lit.face(j%2?p.trim:p.silk,petal(j,.173),petal(j-.397,.677),petal(j,1),petal(j+.397,.677));
      }
      lit.bead(honey,x,y,2.911,.039,.048);
    }
    // A little tassel on each join, shorter on wheeled carts.
    if(i<count-1){
      const u=x+w*.5, drop=cart?.165:.278;
      lit.bead(0xffc264,u,.842,2.941,.043,.078);
      for(let j=-1;j<=1;j++){
        const end=u+.045*j;
        lit.face(j===0?0xffb149:0xdc2942,
          [u+.018*j-.012,.778,2.942],[u+.018*j+.012,.778,2.942],
          [end+.021,.778-drop,2.964],[end-.021,.778-drop,2.964]);
      }
    }
  }
  if(cart)for(const s of ends){
    yield;
    const x=s*2.613;
    for(const d of [2.405,2.932]){
      const radius=.394,y=.437;
      const ring=(r:number,z:number)=>loop(24,t=>[x+r*Math.cos(t),y+r*Math.sin(t),z]);
      m.cord(wood,ring(radius,d),.043,8,true);
      m.cord(gold,ring(radius,d+.036),.016,5,true);
      for(let j=0;j<6;j++){
        const dx=radius*Math.sin(j*Math.PI/6),dy=radius*Math.cos(j*Math.PI/6);
        m.cord(p.trim,[[x-dx,y-dy,d],[x+dx,y+dy,d]],.027,5);
      }
      m.pearl(honey,x,y,d,.112,.112,.062);
    }
  }
  if(!cart)for(const x of [-2.97,-1.431,1.431,2.97]){
    m.box(wood,x,.079,2.621,.207,.158,.517);
  }
}

function* garlands(m: Surface, lit: Surface, p: Palette) {
  for(const s of ends){
    const curve=(t:number):P=>[s*(1.194+2.411*t),3.381-.483*Math.sin(Math.PI*t),2.587-.17*t];
    m.cord(gold,Array.from({length:15},(_,i)=>curve(i/14)),.019,5);
    for(let i=1;i<12;i++){
      const [x,y,z]=curve(i/12);
      lit.bead(i%2?honey:0xffdee9,x,y-.026,z,.043,i%3?.063:.099);
    }
    const x=s*2.578;
    m.cord(gold,[[x,3.382,2.403],[x,3.26,2.589],[x,2.825,2.589]],.028);
    festivalLamp(m,lit,x,2.619,2.589,.293,0xffb051);
    yield;
    m.cord(gold,[[s*3.554,3.347,0],[s*3.554,2.764,0]],.027);
    festivalLamp(m,lit,s*3.554,2.596,0,.201,0xff95ac);
    // Two forked streamers and enamel droplets hang beside the frame.
    for(const side of ends){
      const tail=(d:number,k:number):P=>[s*(3.342+.095*side+.148*Math.sin(k*3.1)+d),2.755-k*.78,2.758+.091*Math.sin(5*k+.42*d)];
      m.sheet(side<0?p.trim:p.jewel,1,6,(u,v)=>tail((u-.5)*.156,v));
      m.face(gold,tail(-.078,1),tail(.078,1),[s*(3.341+.095*side),1.834,2.708]);
    }
    bloom(m,s*3.35,2.751,2.768,.182,p.silk);
    // Fresh sprigs between the silk bows and the corner column.
    for(const side of ends){
      const x=s*(3.316+side*.173);
      m.face(leaf,[x-.129,2.772,2.752],[x,2.727,2.77],[x+.126,2.85,2.751],[x-.038,2.862,2.783]);
    }
    yield;
  }
}

/** Advance within the loading budget. Returning early releases the
 * completed surfaces, including a half-finished pair. On success ownership
 * of the whole market passes to the caller. */
export function* assemblePinkMarket():Generator<void,THREE.Group> {
  const market=new THREE.Group();
  market.name='花灯长街';
  const cloth=new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.58,metalness:.023,
    emissive:0x22100f,
  });
  cloth.color.setRGB(1.96,1.93,1.92);
  cloth.name='丝绒 · 雕木与金边';
  const light=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});
  light.name='灯彩 · 贝珠与金字';
  const owned:THREE.BufferGeometry[]=[];
  let complete=false;
  try{
    const m=new Surface(16896,true),lit=new Surface(5376);
    yield;
    for(const [i,title] of names.entries()){
      const p=dyes[i],cart=i===3||i===5;
      yield* canopy(m,lit,p,i);
      yield;
      yield* posts(m,p);
      yield* back(m,lit,p,i);
      yield;
      board(m,lit,title,p);
      yield;
      yield* counter(m,lit,p,cart);
      yield;
      yield* stockWares(m,lit,p,i);
      yield;
      yield* garlands(m,lit,p);
      // A tall, narrow finial lifts the centre of the AABB unnecessarily.
      // Centre on the eaves and feet instead. The radius still includes
      // every vertex. Each storefront and its lanterns cull independently.
      const timber=yield* m.finishSteps(new THREE.Vector3(0,2.175,0));
      owned.push(timber);
      yield;
      const glass=yield* lit.finishSteps(new THREE.Vector3(0,cart?3.17:2.833,.064));
      owned.push(glass);
      const stall=new THREE.Mesh(timber,cloth);
      stall.name=title;
      stall.receiveShadow=true;
      const spot=shops[shopOrder[i]];
      stall.position.set(spot.sx,0,spot.sz);
      stall.rotation.y=spot.yaw;
      const bulbs=new THREE.Mesh(glass,light);
      bulbs.name=title+' · 珠光';
      stall.add(bulbs);
      market.add(stall);
      yield;
    }
    complete=true;
    return market;
  }finally{
    if(!complete){
      market.clear();
      for(const geometry of owned)geometry.dispose();
      cloth.dispose();
      light.dispose();
    }
  }
}

export function createPinkMarket():THREE.Group {
  const steps=assemblePinkMarket();
  let part=steps.next();
  while(!part.done)part=steps.next();
  return part.value;
}
