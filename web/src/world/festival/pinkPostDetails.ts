import { Surface, type P, tau, gold, honey, cream, rose, plum, jade, leaf, bloom, loop } from './pinkStalls';

// The local +Z face of each garden piece looks down the western approach.
// In this frame lettering reads left to right and the mail slot faces the player.
const { sin,cos,PI }=Math;
const ruby=0xbc1545, wine=0x751331, cherry=0xf82b58, shell=0xff9e96;
const indigo=0x292449, pearl=0xfff3dd, flame=0xffbd5c, aqua=0x42e4da;
const rim=(x:number,y:number,z:number,r:number,t:number):P=>[x+r*sin(t),y,z+r*cos(t)];
const path=(n:number,at:(t:number)=>P)=>Array.from({length:n+1},(_,i)=>at(i/n));

function star(m:Surface,x:number,y:number,z:number,r:number,c=honey,n=5) {
  const edge=(i:number):P=>{
    const a=i*PI/n,l=i%2 ? .43*r : r;
    return [x+l*sin(a),y+l*cos(a),z];
  };
  for(let i=0;i<2*n;i++)m.face(i%2?c:pearl,[x,y,z+r*.29],edge(i),edge(i+1));
}

function heart(m:Surface,x:number,y:number,z:number,r:number,c=cherry) {
  const ring=loop(22,t=>[x+r*sin(t)**3,y+r*(13*cos(t)-5*cos(2*t)-2*cos(3*t)-cos(4*t))/16,z]);
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    m.face(i<10?c:rose,[x,y,z+r*.33],a,b);
  }
  m.cord(honey,ring,.065*r,4,true);
}

// Envelope flap, gilt fold, wax stamp and a tiny heart catch.
export function letter(m:Surface,x:number,y:number,z:number,r:number) {
  const point=(u:number,v:number,d=0):P=>[x+u*r,y+v*r,z+r*d];
  m.box(cream,x,y,z,1.52*r,.96*r,.088*r);
  for(const s of [-1,1]){
    m.face(0xf4b594,point(.76*s,-.48,.045),point(0,.095,.054),point(.76*s,.48,.045));
    m.cord(gold,[point(.76*s,-.48,.047),point(0,.08,.055)],.018*r,4);
  }
  m.face(pearl,point(-.76,.48,.053),point(.76,.48,.053),point(0,-.12,.078));
  m.cord(gold,[point(-.76,.48,.06),point(0,-.12,.085),point(.76,.48,.06)],.024*r,5);
  m.pearl(wine,x,y-.062*r,z+.077*r,.185*r,.18*r,.061*r,10,4);
  heart(m,x,y-.057*r,z+.145*r,.145*r);
}

function spray(m:Surface,x:number,y:number,z:number,r:number,compact:boolean) {
  for(let i=0;i<6;i++) {
    const t=tau*i/6,at=(l:number,w:number,d:number):P=>
      [x+r*(l*cos(t)+w*sin(t)),y+r*(l*sin(t)-w*cos(t)),z+r*d];
    m.face(i%2?jade:leaf,at(0,0,0),at(.88,.36,.34),at(1.46,.18,.14),at(.92,-.31,.1));
  }
  if(!compact){bloom(m,x,y,z+.16*r,r,cherry,6);return;}
  for(let i=0;i<5;i++){
    const a=tau*i/5;
    m.face(i%2?rose:cherry,[x,y,z+.42*r],[x+r*sin(a-.76),y+r*cos(a-.76),z+.47*r],
      [x+r*sin(a),y+r*cos(a),z+.6*r],[x+r*sin(a+.76),y+r*cos(a+.76),z+.43*r]);
  }
  m.bead(honey,x,y,z+.53*r,.24*r);
}

function shrub(m:Surface,lit:Surface,x:number,y:number,z:number,r:number,compact:boolean) {
  m.turn(plum,x,y,z,[[.72*r,0],[r,.28*r,gold],[.94*r,.44*r,ruby],[r,.55*r,gold],[0,.56*r]],10);
  m.pearl(0x17665f,x,y+.86*r,z,.95*r,.73*r,.84*r,9,5);
  for(let i=0;i<5;i++) {
    const a=2.4*i,d=.72*r;
    const u=x+d*sin(a),v=y+r*(.95+.34*cos(a)),w=z+d*Math.abs(cos(a));
    m.pearl(i%2?jade:leaf,u,v,w,.37*r,.39*r,.32*r,6,3);
    spray(m,u,v+.064*r,w+.25*r,.31*r,compact||i%2===0);
    if(i%2===0)star(lit,u,v+.4*r,w+.31*r,.145*r,honey,4);
  }
}

function arch(m:Surface,x:number,y:number,z:number,r:number,h:number) {
  const frame=path(16,t=>[x-r*cos(t*PI),y+h+r*sin(t*PI),z]);
  frame.unshift([x-r,y,z]);frame.push([x+r,y,z]);
  for(let i=1;i<frame.length;i++)m.face(0xffce7d,[x,y+h*.57,z],frame[i-1],frame[i]);
  m.cord(gold,frame,.066,6);
  m.box(plum,x,y-.04,z,2*r+.2,.14,.16);
  m.box(wine,x,y+.5*h,z+.028,.065,h,.062);
  m.box(wine,x,y+h,z+.032,2*r,.074,.065);
  for(const t of [-.25,0,.25]){
    m.cord(wine,[[x,y+h,z+.033],[x+r*sin(t*PI),y+h+r*cos(t*PI),z+.033]],.029,5);
  }
}

// The brass relief reads 星光邮局 independently of device fonts.
const glyphs=[
  '2,1 10,1 10,5 2,5 2,1/2,3 10,3/2,6 1,8/2,7 10,7/6,5 6,11/3,9 9,9/1,11 11,11',
  '6,1 6,6/2,2 4,4/10,2 8,4/1,6 11,6/4.5,6 4,9 1,11/7.5,6 7.5,10 8.5,11 10.5,11 11,9',
  '1,3 6,3 6,10 1,10 1,3/1,6.5 6,6.5/3.5,1 3.5,10/8,11 8,1.5 11,1.5 9.5,5 11,7 11,9 9,9',
  '2,1 10,1 10,4 2,4/2,1 2,7 1,11/2,6 11,6 11,10 10,11 9,11/4,8 8,8 8,10.5 4,10.5 4,8',
];
function sign(m:Surface,lit:Surface) {
  m.box(gold,0,4.49,3.81,4.4,1.21,.25);
  m.box(wine,0,4.49,3.94,4.28,1.07,.064);
  for(const s of [-1,1])star(lit,s*1.846,4.49,4.012,.156,honey,4);
  glyphs.forEach((ch,i)=>{
    for(const line of ch.split('/')){
      lit.cord(honey,line.split(' ').map(pair=>{
        const [x,y]=pair.split(',').map(Number);
        return [(i-1.5)*.816+(x-6)*.068,4.49+(6-y)*.076,4.018] as P;
      }),.039,5);
    }
  });
}

export function* office(m:Surface,lit:Surface,compact:boolean) {
  m.box(plum,0,.15,0,11.5,.3,7.1);
  m.box(gold,0,.31,0,11.38,.1,7.02);
  m.box(ruby,0,2.7,0,11.16,4.76,6.56);
  for(const y of [.55,3.43,4.96])m.box(gold,0,y,0,11.4,.16,6.77);
  m.box(wine,0,1.82,3.35,2.42,3.04,.15);
  for(const s of [-1,1]){
    const x=s*.55;
    m.box(0x9c1b44,x,1.76,3.45,1.045,2.89,.095);
    arch(lit,x,1.54,3.51,.37,.93);
    m.box(gold,x,.97,3.545,.77,.13,.07);
    m.pearl(honey,s*.155,1.36,3.565,.081,.086,.071,7,4);
    // Twin bays, parcel windows and timber mullions.
    for(let i=0;i<3;i++){
      arch(lit,s*(1.75+.8*i),1.26,3.305,.346,1.36);
      for(const y of [1.71,2.16])m.box(wine,s*(1.75+.8*i),y,3.37,.72,.055,.06);
    }
    m.box(wine,s*2.55,1.16,3.406,2.55,.24,.27);
    m.box(gold,s*2.55,1.25,3.55,2.61,.11,.07);
    for(const x of [1.24,3.87,5.43]){
      m.turn(plum,s*x,0,3.34,[[.18,.25],[.18,.63],[.132,.74,gold],[.132,3.09],[.212,3.26,gold],
        [.214,3.44],[.12,3.62,gold],[.14,5.13]],9);
    }
    for(const z of [-2.41,-1.2,0,1.2,2.41]){
      lit.box(flame,5.607*s,2.13,z,.08,1.86,.89);
      for(const y of [1.23,2.4,3.02])m.box(gold,5.66*s,y,z,.11,.082,.96);
      m.box(wine,5.66*s,2.14,z,.11,1.82,.074);
    }
    for(const x of [1,2.8,4.6])arch(lit,s*x,1.07,-3.318,.59,1.76);
    shrub(m,lit,s*4.97,0,3.01,.51,compact);
    m.turn(ruby,s*4.67,0,2.27,[[.87,.47],[.85,3.56],[.98,3.68,gold],[.88,3.85,plum],
      [.82,5.6],[.97,5.74,gold],[1.04,5.92,wine],[1.18,6.07,gold],[.56,6.79,ruby],
      [.16,7.52,rose],[.13,7.78,honey],[0,7.98]],12);
    arch(lit,s*4.67,4.01,3.316,.47,.94);
    star(lit,s*4.67,6.35,3.246,.31);
    for(let i=0;i<5;i++)spray(m,s*(1.58+.47*i),3.59,3.61,.235,compact||i%2===0);
    yield;
  }
  // The steep shingled roof closes all four sides. Narrow seams catch light.
  for(const s of [-1,1])for(const flank of [false,true]){
    const count=flank?7:11;
    for(let j=0;j<count;j++){
      const tile=(u:number,t:number):P=>{
        const w=5.79-1.64*t,d=3.65-2.7*t;
        const edge=(j+u)*2/count-1,h=5.04+1.99*t-.32*sin(t*PI)+.047*sin(u*PI);
        return flank?[s*w,h,edge*d]:[edge*w,h,s*d];
      };
      m.sheet(j%2?0xa31847:0x8a173e,2,4,tile);
      m.cord(j%2?cherry:gold,path(4,t=>tile(0,t)),.026,4);
      m.cord(gold,[tile(0,0),tile(1,0)],.073,5);
    }
  }
  m.box(wine,0,7.034,0,8.42,.17,2.017);
  m.box(gold,0,7.15,0,8.56,.093,2.082);
  yield;
  // The sorting-room cupola carries a winged letter beneath a star clock.
  m.turn(ruby,0,0,.76,[[2.22,4.92],[2.22,7.24],[2.32,7.36,gold],[2.34,7.52,wine],
    [2.21,7.61,gold],[1.95,7.78],[1.87,8.77],[2.19,8.89,honey],[2.31,9.06,plum],
    [2.32,9.19,gold],[1.53,9.44,ruby],[.86,9.85,cherry],[.37,10.36,ruby],[.14,10.79,gold],
    [.14,11.03,plum],[0,11.13,gold]],20);
  for(let j=0;j<12;j++){
    const a=tau*j/12;
    const x=sin(a),z=cos(a);
    lit.turn(flame,1.9*x,0,.76+1.9*z,[[.16,7.8],[.16,8.49],[0,8.72]],6);
    m.cord(gold,[[2.31*x,9.2,.76+2.31*z],[1.53*x,9.45,.76+1.53*z],
      [.86*x,9.86,.76+.86*z],[.37*x,10.37,.76+.37*z],[.14*x,10.8,.76+.14*z]],.032,5);
  }
  star(lit,0,11.23,.79,.526);
  m.pearl(wine,0,6.37,3.08,1.33,1.36,.33,24,8);
  m.cord(gold,loop(32,t=>[1.315*sin(t),6.37+1.315*cos(t),3.21]),.084,6,true);
  m.cord(honey,loop(32,t=>[1.13*sin(t),6.37+1.13*cos(t),3.33]),.028,5,true);
  letter(lit,0,6.37,3.43,1.03);
  for(const s of [-1,1]){
    for(let j=0;j<4;j++){
      const a=6.66-j*.218,b=(2.57-.186*j)*s;
      lit.face(j%2?cream:honey,[1.22*s,a,3.235],[b,a+.53-.134*j,3.16],
        [b*.93,a+.21-.13*j,3.24],[1.17*s,a-.28,3.25]);
    }
  }
  // A scalloped silk hood frames the door, clear of the player at ground level.
  for(let i=0;i<9;i++){
    const cloth=(u:number,t:number):P=>[(i+u)*.49-2.205,4.018-.60*t-.15*sin(t*PI),3.399+1.21*t];
    const edge=(u:number,v:number):P=>[(i+u)*.49-2.205,3.418-(.124+.166*sin(u*PI))*v,4.61+.063*v];
    m.sheet(i%2?cream:cherry,2,4,cloth);
    m.sheet(i%2?cream:ruby,5,2,edge);
    m.cord(gold,path(5,u=>edge(u,1)),.022,4);
  }
  sign(m,lit);
  for(const s of [-1,1]){
    m.cord(gold,[[s*3.13,4.9,3.39],[s*3.13,4.9,4.02],[s*3.13,4.53,4.02]],.055,5);
    lit.turn(flame,s*3.13,0,4.02,[[0,3.54],[.14,3.71,gold],[.29,4.14,pearl],
      [.29,4.32],[.35,4.38,gold],[0,4.59,ruby]],9);
    heart(lit,s*3.13,4.16,4.33,.156);
  }
}

export function mailbox(m:Surface,lit:Surface) {
  m.turn(ruby,0,0,0,[[.51,.018],[.51,.115,plum],[.46,.176,gold],[.397,.224,wine],[.38,.38,ruby],
    [.41,.46,honey],[.375,.49,wine],[.375,1.49,ruby],[.42,1.57,gold],[.48,1.62,plum],
    [.46,1.69,gold],[.4,1.775,cherry],[.284,1.86,ruby],[.118,1.899,gold],[0,1.912]],20);
  m.box(gold,0,1.379,.337,.651,.258,.112);
  m.box(indigo,0,1.38,.397,.578,.132,.027);
  m.box(honey,0,1.484,.428,.668,.056,.16);
  m.box(gold,0,.87,.359,.47,.551,.062);
  m.box(wine,0,.87,.395,.413,.49,.027);
  letter(lit,0,.873,.414,.21);
  star(lit,0,1.976,.028,.112);
  for(const s of [-1,1]){
    m.cord(gold,[[s*.285,.63,.253],[s*.285,1.148,.253],[s*.21,1.208,.322]],.019,5);
    for(let i=0;i<3;i++){
      const x=(.52-.052*i)*s,y=1.66-.06*i;
      lit.face(i===1?cream:honey,[.14*s,y,.37],[x,y+.138-.037*i,.319],
        [x*.95,y+.047-.033*i,.348],[.14*s,y-.066,.37]);
    }
  }
  heart(lit,0,1.66,.494,.114);
}

export function* carousel(m:Surface,lit:Surface,compact:boolean) {
  const n=compact?12:16,segments=n*2;
  m.turn(wine,0,0,0,[[5.12,.012],[5.12,.22],[5.06,.31,gold],[4.84,.32,plum],[4.84,.5,ruby],
    [4.93,.57,honey],[4.88,.65,gold],[0,.65,0xc56b55]],segments);
  // The inner drum is a ring of turquoise mirrors and raised garnet frames.
  m.turn(ruby,0,0,0,[[1.56,.65],[1.56,.85,plum],[1.48,1.,gold],[1.21,1.27],
    [1.23,1.42,gold],[1.17,4.4,0x21506b],[1.36,4.62,gold],[1.65,4.86],[1.65,5.52,plum]],n);
  for(let j=0;j<n;j++){
    const a=tau*j/n,b=tau*(j+1)/n,q=(a+b)/2;
    const rod=(t:number,y:number,r:number)=>rim(0,y,0,r,t);
    m.face(j%2?0xb35d55:0xe88a67,rod(a,.655,1.53),rod(a,.655,4.75),rod(b,.655,4.75),rod(b,.655,1.53));
    m.cord(gold,[rod(a,1.09,1.26),rod(a,4.49,1.26)],.069,6);
    lit.face(j%2?0x6ac3d6:0xd87499,rod(q,1.61,1.27),rod(a+.048,2.81,1.23),
      rod(q,4.2,1.27),rod(b-.048,2.81,1.23));
    const [x,,z]=rod(q,0,1.29);
    lit.bead(honey,x,2.925,z,.115,.213);
    m.cord(honey,[rod(a,3.85,1.36),rod(a,5.37,3.46),rod(a,5.42,4.72)],.075,5);
    const bulb=rod(a,.412,4.86);
    lit.pearl(j%2?flame:pearl,...bulb,.083,.08,.083,6,3);
  }
  for(let i=0;i<n/2;i++){
    const [x,,z]=rim(0,0,0,3.47,tau*i/(n/2));
    m.turn(gold,x,0,z,[[.17,.61],[.17,.81,plum],[.083,.87,honey],[.061,5.03],
      [.166,5.16,honey],[.17,5.42,ruby]],8);
    m.cord(cream,path(18,t=>[x+.066*sin(5*tau*t),.89+4.12*t,z+.066*cos(5*tau*t)]),.015,4);
  }
  yield;
  m.turn(plum,0,0,0,[[0,5.41],[4.87,5.41],[4.94,5.53,gold],[4.89,5.76,wine],[4.95,5.85,honey]],segments);
  for(let j=0;j<n;j++){
    const a=tau*j/n,step=tau/n;
    const hood=(u:number,t:number):P=>{
      const bulge=sin(PI*u),r=4.97-3.78*t;
      return rim(0,5.88+1.97*t-.32*sin(PI*t)+.11*bulge*(1-t),0,r,a+step*u);
    };
    const swag=(u:number,v:number):P=>rim(0,5.86-v*(.62+.53*sin(PI*u)),0,4.96+.056*sin(PI*v),a+step*u);
    const cloth=j%2?0xfde8be:j%4?ruby:cherry;
    m.sheet(cloth,4,5,hood);
    m.cord(gold,path(5,t=>hood(0,t)),.044,6);
    m.sheet(j%2?rose:ruby,6,2,swag);
    m.sheet(honey,6,1,(u,v)=>swag(u,.86+v*.14));
    m.cord(honey,path(5,t=>swag(t,.21+.096*sin(t*PI))),.027,4);
    const [x,,z]=rim(0,0,0,5.041,a+step*.5);
    lit.bead(j%2?aqua:pearl,x,5.197,z,.174,.25);
    lit.bead(honey,x,4.665,z,.071,.131);
    m.cord(gold,[[x,4.74,z],[x,4.56,z]],.023,4);
    const [u,,v]=rim(0,0,0,4.98,a);
    lit.pearl(flame,u,5.758,v,.094,.106,.094,6,4);
    m.cord(gold,[[u,5.8,v],[u,5.17,v]],.049,5);
    if(!compact)lit.bead(cream,u,5.078,v,.092,.132);
  }
  m.turn(wine,0,0,0,[[1.16,7.72],[1.36,7.87,honey],[1.33,8.035],[1.15,8.12,gold],
    [.76,8.49,ruby],[.23,8.79,cherry],[.23,8.96,gold],[0,9.11]],n);
  for(let j=0;j<n;j++){
    const a=tau*j/n,[x,,z]=rim(0,0,0,1.33,a);
    m.cord(gold,[[x,8.02,z],[.56*x,8.48,.56*z],[.18*x,8.8,.18*z]],.044,5);
    lit.pearl(j%2?flame:aqua,x,7.98,z,.096,.104,.096,6,4);
  }
  star(lit,0,9.257,.054,.395);
}

// One carved, tack-trimmed pony is instanced all around the rotating deck.
// Its long axis follows the tangent so the riders face the direction of travel.
export function pony(m:Surface,compact:boolean) {
  const n=compact?8:12;
  const mane=0xef8653;
  m.pearl(cream,0,0,0,.86,.366,.344,n,7);
  m.pearl(pearl,.495,.123,0,.351,.402,.349,n,6);
  m.pearl(cream,-.562,.046,0,.379,.372,.359,n,6);
  m.cord(pearl,[[.475,.12,0],[.61,.573,0],[.82,.91,0]],.237,n);
  m.pearl(cream,.873,.851,0,.335,.258,.249,n,6);
  m.pearl(shell,1.16,.739,0,.216,.142,.178,n,5);
  m.turn(honey,1.05,1.038,0,[[.073,0],[.035,.19],[0,.337]],7);
  for(const s of [-1,1]){
    m.turn(cream,.73,.988,s*.153,[[.094,0],[.076,.14],[0,.29]],7);
    m.pearl(indigo,1,.876,s*.216,.051,.066,.039,8,4);
    m.pearl(pearl,1.016,.895,s*.246,.017,.019,.018,6,3);
    m.pearl(wine,1.263,.761,s*.14,.038,.03,.019,6,3);
    const cheek:P=[.879,.727,s*.25];
    m.cord(gold,[[1.16,.641,s*.148],cheek,[.769,1.044,s*.183]],.028,5);
    m.cord(ruby,[cheek,[.547,.39,s*.34],[.169,.321,s*.298]],.021,5);
    m.bead(honey,...cheek,.051);
    // Bent knees alternate with outstretched hooves.
    for(const fore of [-1,1]){
      const flex=fore===s;
      const thigh:P=[.59*fore,-.061,s*.186];
      const knee:P=[(flex ? .592 : .862)*fore,-.399,s*.226];
      const hoof:P=[(flex ? .44 : 1.034)*fore,-(flex ? .706 : .792),s*.247];
      m.cord(pearl,[thigh,knee,hoof],.102,7);
      m.pearl(cream,...knee,.125,.125,.125,7,4);
      m.turn(indigo,...hoof,[[.134,-.094],[.132,.016],[.12,.073,gold]],7);
    }
    m.face(ruby,[-.43,.18,s*.303],[.25,.193,s*.331],[.159,-.15,s*.349],[-.138,-.242,s*.354]);
    m.cord(gold,[[-.43,.18,s*.324],[-.138,-.242,s*.371],[.159,-.15,s*.364],[.25,.193,s*.342]],.024,5);
    m.bead(aqua,-.092,.006,s*.373,.086,.119);
  }
  m.pearl(plum,-.086,.32,0,.418,.105,.301,n,4);
  m.pearl(ruby,-.082,.387,0,.369,.079,.28,n,4);
  for(let j=0;j<6;j++){
    const x=.246+j*.075,y=.176+.147*j;
    m.pearl(j%2?mane:gold,x,y,0,.171,.139,.205,8,4);
  }
  for(let j=0;j<3;j++){
    const offset=.093*j;
    m.cord(j%2?gold:mane,[[-.772,.143,0],[-1.064,.199+offset,0],[-1.268,-.079+offset,0],
      [-1.487,-.144+offset,0],[-1.684,-.024+offset,0]],.066,6);
  }
}

export const pivotY=6.39;
export function* arbour(m:Surface,lit:Surface,compact:boolean) {
  const arc=(t:number,z:number):P=>[3.4*cos(t*PI),4.17+2.48*sin(t*PI),z];
  for(const s of [-1,1]){
    const x=3.4*s;
    m.turn(plum,x,0,0,[[.61,.005],[.61,.15,gold],[.493,.286,wine],[.35,.43,honey],
      [.26,.57],[.215,3.61,ruby],[.33,3.79,gold],[.335,3.95,wine],[.27,4.24,gold]],12);
    m.cord(jade,path(38,t=>[x+.307*cos(2.66*tau*t),.27+3.92*t,.321*sin(2.66*tau*t)]),.069,5);
    shrub(m,lit,x,.14,0,.49,compact);
    for(let j=0;j<7;j++){
      const y=.93+j*.502,t=3.1*j,z=.246+.051*cos(t);
      spray(m,x+.233*sin(t+.91),y,z,.249,compact||j%3!==1);
    }
    for(const z of [-.245,.245]){
      m.cord(gold,[[x,.47,z],[x,4.21,z]],.058,5);
    }
    for(const offset of [1.97,2.46,2.895]){
      const y=4.17+2.48*Math.sqrt(1-(offset/3.4)**2),drop=y-1.41-.73*sin(offset*13);
      m.cord(gold,[[s*offset,y,-.224],[s*offset,drop,-.224]],.024,4);
      star(lit,s*offset,drop,-.23,.286);
      lit.bead(aqua,s*offset,drop+.489,-.222,.081,.157);
    }
    yield;
  }
  for(const z of [-.249,.249])m.cord(gold,path(32,t=>arc(t,z)),.104,7);
  m.cord(jade,path(36,t=>arc(t,0)),.196,7);
  for(let j=0;j<=22;j++){
    const [x,y,z]=arc(j/22,.272);
    spray(m,x,y,z,j%2 ? .32 : .407,compact||j%4!==2);
    if(!(j%2))lit.bead(pearl,x,y-.283,z+.156,.078,.108);
  }
  heart(lit,0,6.77,.629,.49);
  for(const s of [-1,1]){
    m.cord(gold,[[s*1.503,pivotY,-.253],[s*1.503,pivotY,.257]],.088,7);
    m.cord(gold,path(12,t=>[s*3.28*t,6.46-2.072*t-.887*sin(t*PI),-.31]),.028,5);
    for(let j=1;j<=5;j++){
      const t=j/6;
      lit.bead(j%2?flame:aqua,s*3.28*t,6.46-2.072*t-.887*sin(t*PI),-.314,.087,.144);
    }
  }
}

export function crescent(m:Surface,compact:boolean) {
  // Offset circular arcs meet exactly at the two horn tips. The bevel
  // and rear face keep the moon solid in photographs from either side.
  const tip=.284*PI,radius=1.91,offset=.757,dx=radius*cos(tip)-offset,dy=radius*sin(tip);
  const angle=Math.atan2(dy,dx),inner=Math.hypot(dx,dy);
  const point=(t:number,inside:number,z:number):P=>{
    const a=tip+(tau-2*tip)*t,b=angle+(tau-2*angle)*t;
    return [(1-inside)*radius*cos(a)+inside*(offset+inner*cos(b)),
      2.471+(1-inside)*radius*sin(a)+inside*inner*sin(b),z];
  };
  const segments=compact?34:52;
  for(let i=0;i<segments;i++){
    const a=i/segments,b=(i+1)/segments;
    for(const s of [-1,1]){
      m.face(s===1?pearl:flame,point(a,.083,.163*s),point(b,.083,.163*s),
        point(b,.885,.163*s),point(a,.885,.163*s));
      for(const u of [0,1]){
        const v=u ? .885 : .083;
        m.face(honey,point(a,u,.084*s),point(b,u,.084*s),point(b,v,.163*s),point(a,v,.163*s));
      }
    }
    for(const u of [0,1])m.face(gold,point(a,u,-.084),point(b,u,-.084),point(b,u,.084),point(a,u,.084));
  }
  for(const u of [0,1])m.cord(gold,path(segments,t=>point(t,u,.11)),.037,5);
  for(let i=0;i<9;i++){
    const [x,y,z]=point(.171+i*.081,.49,.175);
    star(m,x,y,z,i%2 ? .084 : .132,i%3?gold:rose,4);
  }
  m.cord(gold,[[.87,4.132,.079],[.87,3.037,.079]],.018,5);
  star(m,.87,3.034,.094,.317,honey);
  m.bead(aqua,.87,3.512,.082,.079,.131);
  for(const s of [-1,1]){
    const x=1.503*s;
    m.cord(gold,[[x,pivotY,0],[x,1.042,0],[s*1.18,.903,0]],.037,6);
    for(let i=0;i<6;i++)m.bead(i%2?honey:rose,x,1.55+.81*i,0,.075,.134);
    for(const z of [-.357,.357])m.cord(gold,[[x,1.57,0],[1.346*s,.868,z]],.032,5);
    spray(m,1.322*s,1.031,.392,.205,compact);
  }
  m.box(gold,0,.872,0,2.78,.146,.825);
  m.box(ruby,0,.985,0,2.681,.137,.811);
  m.cord(cream,[[-1.346,.993,.408],[1.346,.993,.408]],.025,5);
  for(let j=-4;j<=4;j++)m.bead(honey,j*.29,.928,.423,.038,.054);
}
