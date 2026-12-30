import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Surface, loop, tau, type P } from './pinkStalls';

// All lengths are fractions of standing height. The bodice and skirt share
// the hip frame. Each limb is cut about its own pivot, pointing down -Y.
export const hip = 0, chest = 1, throat = 2;
export const arm = 3, leg = 6, stride = 6;
export const hem = 15, gores = 16, knee = hem + gores, shawl = knee + gores, pins = shawl + 3;
export const bustY = .121, neckY = .258, waistY = .060;
export const armLength = .107, sleeveLength = .102, legLength = .183;

const { sin, cos, PI, abs, pow } = Math;
const { smoothstep:smooth, lerp, clamp } = THREE.MathUtils;
const wine=0x933953, mulberry=0xc54769, ruby=0xe85c81, rose=0xfa86a2, peony=0xffa7be;
const candy=0xffb8bc, blush=0xffd7cf, milk=0xfff1db, pearl=0xfffaf2, orchid=0xffdaeb;
const amber=0xc8804b, gold=0xe8ad65, foil=0xffda97, glint=0xffefc6;

type Weave = (x:number,y:number,z:number)=>readonly [number,number?,number?,number?,number?,number?,number?];
type Curve = (u:number)=>P;
type Panel = (u:number,t:number)=>P;
const line=(n:number,f:Curve)=>Array.from({length:n+1},(_,i)=>f(i/n));

// Dye the pattern pieces before they're joined. The gradient follows the
// curl of a petal or a pleat, even when the panel folds back on itself.
class Brocade extends Surface {
  private readonly panels=new Surface(1536);
  private readonly dyes:number[]=[];

  wash(from:number,to:number,nu:number,nv:number,point:Panel,dye=(_u:number,t:number)=>t){
    const a=new THREE.Color(from),b=new THREE.Color(to);
    this.panels.sheet(from,nu,nv,(u,t)=>{
      const k=clamp(dye(u,t),0,1);
      this.dyes.push(lerp(a.r,b.r,k),lerp(a.g,b.g,k),lerp(a.b,b.b,k));
      return point(u,t);
    });
  }

  pieces(){
    const plain=this.finish();
    if(!this.dyes.length)return [plain];
    const g=this.panels.finish(),color=g.getAttribute('color');
    for(let i=0;i<color.count;i++){
      color.setXYZ(i,this.dyes[i*3],this.dyes[i*3+1],this.dyes[i*3+2]);
    }
    this.dyes.length=0;
    if(plain.attributes.position.count)return [plain,g];
    plain.dispose();
    return [g];
  }
}

// Merge once across joints, so all the braid, pearls, leather and satin
// share one skinning pass. The organza is a second transparent pass.
class Cut {
  readonly surface=new Brocade(3072);
  private readonly pieces:THREE.BufferGeometry[]=[];
  sew(pin:number|Weave) {
    for(const g of this.surface.pieces())this.attach(g,pin);
  }
  private attach(g:THREE.BufferGeometry,pin:number|Weave){
    const p=g.getAttribute('position');
    const joints=new Uint8Array(4*p.count), weights=new Float32Array(4*p.count);
    for(let i=0;i<p.count;i++){
      const k=4*i;
      if(typeof pin==='number'){joints[k]=pin;weights[k]=1;continue;}
      const [a,b=0,w=0,c=0,t=0,d=0,v=0]=pin(p.getX(i),p.getY(i),p.getZ(i));
      joints[k]=a;joints[k+1]=b;joints[k+2]=c;joints[k+3]=d;
      weights[k]=Math.max(0,1-w-t-v);weights[k+1]=w;weights[k+2]=t;weights[k+3]=v;
    }
    g.setAttribute('skinIndex',new THREE.BufferAttribute(joints,4));
    g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
    this.pieces.push(g);
  }
  join(){
    const g=mergeGeometries(this.pieces,false)!;
    for(const piece of this.pieces)piece.dispose();
    this.pieces.length=0;
    return g;
  }
}

// Small raised, faceted stitch. One pointed end, two different catching
// planes and a darker lower facet remain distinct under painterly lighting.
function stitch(s:Surface,p:P,a:number,w:number,h:number,ink=foil,tip=glint){
  const [x,y,z]=p, dx=w*cos(a), dz=-w*sin(a);
  const l:P=[x-dx,y,z-dz], r:P=[x+dx,y,z+dz], u:P=[x,y+h,z], b:P=[x,y-h,z];
  const c:P=[x+.66*w*sin(a),y+.18*h,z+.66*w*cos(a)];
  s.face(tip,l,c,u);s.face(ink,c,r,u);s.face(ink,l,b,c);s.face(ink,c,b,r);
}

// Petal panels are cut on the bias. Their gathers start at the belt and
// grow into two different wavelengths, leaving a short walking hem in front.
function sk(a:number,t:number,d=0):P {
  const k=a+.038*sin(PI*t)*sin(3*a+.4), front=cos(k);
  const r=.079+.174*pow(t,.94)+.019*sin(t*PI);
  const pleat=(.012*cos(12*a)+.005*sin(24*a+.45)+.0035*cos(7*a+.3))*(.18+.82*t);
  const back=pow(.5-.5*front,1.5);
  const y=waistY-(.373+.092*back)*t+.0065*cos(12*a)*t*t;
  const depth=r*(.86-.094*t)+.115*t*t*back;
  return [(r+pleat+d)*sin(k),y,(depth+pleat+d)*front-.009*t*t];
}

// Fold the edges of each little silk petal back into the light. A second
// row turns inwards around the central pearl. The same motif reappears on
// the sleeves, waist ribbon, skirts and slippers at different scales.
function blossom(s:Brocade,p:P,a:number,r:number,full=false){
  const [x,y,z]=p,dx=cos(a),dz=sin(a);
  for(let j=0;j<(full?9:5);j++){
    const inner=j>=5, angle=(inner?1.04+(j-5)*PI/2:.31+j*tau/5);
    const w=r*(inner?.64:1);
    s.wash(inner?ruby:rose,inner?blush:pearl,inner?3:full?4:2,full&&!inner?4:3,(u,t)=>{
      const k=(u-.5)*2, phi=angle+.34*t;
      const width=w*k*(.086+.53*pow(Math.max(0,sin(t*PI)),.58));
      const reach=w*(.12+.88*t-.088*k*k*t);
      const l=cos(phi)*reach-sin(phi)*width, h=sin(phi)*reach+cos(phi)*width;
      const relief=(inner?.32:.12)*r+w*(.43*sin(PI*t*.78)+.13*k*k+.065*k);
      return [x+l*dx+relief*dz,y+h,z-l*dz+relief*dx];
    },(u,t)=>t*.87+.13*sin(PI*u));
  }
  s.pearl(glint,x+.62*r*dz,y,z+.62*r*dx,.22*r,.22*r,.22*r,full?8:5,3);
  if(full)s.pearl(pearl,x+.77*r*dz,y+.045*r,z+.77*r*dx,.14*r,.14*r,.14*r,6,4);
}

function skirt(s:Brocade,v:Brocade,compact:boolean){
  const n=compact?48:84,rows=compact?8:13;
  const pleat=(u:number,t:number)=>.24+.36*t+.17*cos(12*tau*u)+.12*sin(PI*t);
  s.wash(mulberry,candy,n,2,(u,t)=>sk(u*tau,.79+.206*t,-.008),pleat);
  s.wash(ruby,candy,n,rows,(u,t)=>sk(u*tau,.984*t),pleat);

  // Two gathered flounces. The upper one is caught in the seams of the
  // split overskirt while the ivory lining curls out under the walking hem.
  for(const upper of [false,true]){
    const edge=(u:number,t:number,r=0)=>{
      const a=u*tau, ripple=cos(24*a+(upper?.58:0));
      const gather=(.009*cos(12*a)+.005*ripple)*t;
      return sk(a,(upper?.853:.935)+t*(upper?.099:.079)+gather,
        (upper?.012:.007)+t*(.006+.005*ripple)+r);
    };
    const m=compact?72:96;
    s.wash(upper?peony:blush,upper?blush:pearl,m,3,(u,t)=>edge(u,t),
      (u,t)=>t*.88+.12*cos(24*tau*u));
    s.sheet(upper?glint:milk,m,1,(u,t)=>edge(u,.958+.042*t,.0012));
  }

  // A silk godet with a blush centre opens underneath two lifted skirts.
  // The inlay sits clear of the pleats and overlaps both turned-back hems.
  const panel=(u:number,t:number,r=0)=>sk((u-.5)*(.57+.79*t),.019+.879*t,.012+r);
  s.wash(rose,milk,compact?14:24,rows,(u,t)=>panel(u,t),
    (u,t)=>.28+.33*t+.22*sin(u*PI)+.083*cos(5*PI*(u-.5)));
  for(const side of [-1,1]){
    const leaf=(u:number,t:number,d=0)=>{
      const a=side*(.183+2.985*u+.433*t*t*(1-u));
      const f=t*(.584+.267*u+.123*sin(PI*u)-.024*cos(6*PI*u));
      return sk(a,f,.023+.012*sin(PI*t)+d);
    };
    s.wash(ruby,peony,n/2,rows,(u,t)=>leaf(u,t),
      (u,t)=>.2+.46*t+.16*cos(6*PI*u)+.10*sin(PI*t));
    s.wash(candy,blush,n/2,3,(u,t)=>leaf(u,.867+.132*t,.002),
      (u,t)=>.61*t+.31*sin(PI*t)+.1*cos(6*PI*u));
    s.cord(foil,line(n/2,u=>leaf(u,1,.002)),.00185,compact?3:4);
    s.cord(milk,line(rows,t=>leaf(0,t,.002)),.0027,4);
    // The filigree on the godet winds in and out, ending in silk flowers.
    for(let i=0;i<3;i++){
      const start=.431+i*.137;
      const sprig=(u:number,d=0)=>panel(.5+side*(.26+.093*sin(u*PI)+.10*u+d),
        start+.116*u,.007);
      s.sheet(foil,1,7,(u,t)=>sprig(t,(u-.5)*.017));
      s.sheet(pearl,2,4,(u,t)=>sprig(.26+.56*t,(u-.5)*(.004+.069*sin(PI*t))-.072*t));
    }
  }
  for(let i=0;i<3;i++){
    const t=.391+i*.164, r=.014+.003*i;
    blossom(s,panel(.5,t,.006),0,r);
    stitch(s,panel(.5,t+.081,.006),0,.004,.008,foil,pearl);
  }

  // Embroidered sprays have a raised stem with paired satin leaves.
  for(let i=0;i<12;i++){
    const a=(i+.5)*tau/12, h=.811+.021*cos(a);
    for(const side of [-1,1]){
      const stem=(t:number,d=0)=>sk(a+side*(.209*t+.041*sin(PI*t)+d),
        h-.078*sin(t*PI)+.038*t,.027);
      s.sheet(foil,1,compact?5:8,(u,t)=>stem(t,.009*(u-.5)));
      for(let j=0;j<2;j++){
        s.wash(peony,pearl,2,3,(u,t)=>{
          const p=.23+.24*j, angle=a+side*(.209*p+.041*sin(PI*p)+t*(.058-.16*j));
          return sk(angle+side*(u-.5)*(.003+.058*sin(PI*t)),h-.078*sin(p*PI)+.038*p-.051*t,
            .028+.004*sin(PI*u));
        });
      }
    }
    stitch(s,sk(a,h-.008,.028),a,.008,.014,foil,milk);
    const [x,y,z]=sk(a,h+.023,.029);
    s.pearl(pearl,x,y,z,.0045,.0065,.0045,5,3);
  }

  // A transparent petal veil with softly rolled edges. Its tips and the
  // light-catching stitches have exactly the veil's joint weights.
  for(let i=0;i<8;i++){
    const a=(i+.5)*tau/8;
    const veil=(u:number,t:number,d=0)=>{
      const l=sin(PI*u),k=a+(u-.5)*(.956-.12*t*t);
      return sk(k,.013+t*(.398+.178*l-.077*cos(a)+.016*cos(u*6*PI)),
        .028+.015*sin(PI*t)+.008*l*t+.003*t*sin(6*PI*u)+d);
    };
    const m=compact?7:13;
    v.wash(i%2?peony:candy,i%2?orchid:pearl,m,compact?5:8,(u,t)=>veil(u,t),
      (u,t)=>.29+.41*t+.21*sin(PI*u)+.08*cos(6*PI*u));
    s.wash(blush,pearl,m,1,(u,t)=>veil(u,.971+.029*t,.002));
    for(let j=0;j<3;j++){
      const u=(j+.5)/3;
      stitch(s,veil(u,j%2?.75:.895,.004),a+(u-.5)*.825,.0035,.0065);
    }
    const [x,y,z]=veil(.5,1,.002);
    s.bead(pearl,x,y-.004,z,.005,.008);
  }

  // Loops turn inside out at the knot. Each ribbon flutters away from
  // the petal veil, ending in a soft, asymmetrical swallowtail.
  for(const side of [-1,1]){
    const bow=(u:number,t:number,r=0):P=>{
      const a=PI*t,w=.013+.035*sin(a);
      return [side*(.008+.123*sin(a)+.018*(u-.5)*sin(a)),
        .046+.023*sin(a)+(2*u-1)*w+.013*cos(a),
        -.091-.066*sin(a)-.033*sin(2*a)+.011*cos(u*tau)*sin(a)-r];
    };
    s.wash(ruby,candy,6,compact?8:14,(u,t)=>bow(u,t),
      (u,t)=>.3+.37*sin(PI*t)+.19*cos(tau*u+.55*t));
    for(const u of [.02,.98])s.cord(glint,line(10,t=>bow(u,t,.002)),.0017,4);
    const tail=(u:number,t:number,r=0)=>sk(PI+side*(.057+.58*t+.118*sin(PI*t*2)
      +(u-.5)*(.292+.148*t)),.044+.64*t+.126*t*t*abs(u-.52)+side*.014*t,
      .043+r+.014*t*sin(PI*t*3+.97*side)+.008*sin(PI*u));
    s.wash(rose,blush,5,rows,(u,t)=>tail(u,t),(u,t)=>.27+.35*t+.21*sin(PI*u)+.1*sin(t*PI*3));
    for(const u of [0,1])s.cord(milk,line(rows,t=>tail(u,t,.002)),.0019,4);
  }
  s.pearl(rose,0,.052,-.125,.039,.035,.033,10,6);
  blossom(s,[0,.052,-.154],PI,.037,true);
}

function corsage(s:Brocade,v:Brocade,compact:boolean){
  const n=compact?20:32;
  const profile=[
    [.081,.036,.072],[.084,.058,.066],[.078,.084,.064],[.09,.12,.070],
    [.101,.153,.078],[.107,.177,.071],[.103,.196,.062],[.074,.211,.056],
    [.049,.229,.042],[.034,.249,.031],[.029,.262,.027],
  ];
  const satin=(u:number,t:number,d=0):P=>{
    const a=u*tau,k=t*(profile.length-1),i=Math.min(profile.length-2,Math.floor(k)),f=k-i;
    const [x,y,z]=profile[i],next=profile[i+1];
    const gather=.0026*cos(12*a+.87*t)*sin(PI*t);
    return [(lerp(x,next[0],f)+d+gather)*sin(a),lerp(y,next[1],f),
      (lerp(z,next[2],f)+d+gather)*cos(a)];
  };
  s.wash(ruby,candy,n,10,(u,t)=>satin(u,t),
    (u,t)=>.18+.54*t+.12*sin(PI*t)+.14*cos(8*tau*u+2*t));

  // Cross two softly gathered silk panels into a sweetheart bodice.
  for(const side of [-1,1]){
    const tuck=(u:number,t:number,r=0)=>{
      const a=side*((u-.14)*(.117+.104*t)-.031*t);
      const rise=.155+.434*t+.115*t*sin(PI*u);
      return satin(a,rise,.004+.0023*cos(PI*u*6)+r+(side>0?.003:0));
    };
    s.wash(rose,blush,compact?9:15,6,(u,t)=>tuck(u,t),
      (u,t)=>.29+.27*t+.21*cos(u*6*PI)+.19*sin(PI*u));
    s.cord(pearl,line(7,t=>tuck(0,t,.001)),.0022,4);
  }
  const sash=(u:number,t:number,r=0):P=>{
    const a=u*tau, w=.0028*sin(PI*t*3+a);
    return [(.111-.022*t+r+w)*sin(a),.055+.037*t+.006*(1-cos(a))-.007*cos(a)**8,
      (.105-.026*t+r+w)*cos(a)];
  };
  s.wash(mulberry,peony,n,5,(u,t)=>sash(u,t),
    (u,t)=>.35+.38*t+.22*sin(PI*t*3+u*tau));
  for(const t of [0,1])s.cord(foil,loop(n,a=>sash(a/tau,t,.002)),.0017,4,true);
  for(const side of [-1,1]){
    s.wash(peony,milk,3,5,(u,t)=>sash(side*(.013+.083*t),.36+.47*t+(.026+.534*sin(PI*t))*(u-.5),
      .006+.006*sin(PI*u)*sin(PI*t)));
  }
  blossom(s,[0,.071,.103],0,.026,true);

  // A narrow, capped inset bridges the bottom of the actual animated
  // jaw and the top of the standing lace, including a deep curtsy.
  s.turn(0xffd1b6,0,0,0,[[0,.232],[.028,.24],[.025,.29],[.023,.318],
    [.026,.345],[.029,.355],[.021,.364],[0,.369]],n/2+2,.91);

  // A scalloped, lined capelet. Each lobe has a raised blush facing,
  // a rolled edge, and a narrow champagne thread set just inside it.
  const mantle=(u:number,t:number,r=0):P=>{
    const a=tau*u,c=cos(a),lobe=cos(12*a),w=t*t*(1.71-.71*t);
    const top=.297-.01*c, bottom=.177+.027*sin(a)**2-.006*c-.006*lobe;
    const ripple=(.0016+.0034*t)*lobe+.002*sin(8*a+t*1.7)*t;
    return [(.039+.111*w+ripple+r)*sin(a),
      lerp(top,bottom,t)+.011*sin(PI*t)+.16*r,
      (.038+.063*w+ripple+r)*c];
  };
  const m=compact?48:72;
  s.wash(blush,milk,m,compact?6:7,(u,t)=>mantle(u,t),
    (u,t)=>.53+.17*sin(PI*t)+.2*cos(12*tau*u)+.1*cos(4*tau*u));
  s.wash(peony,blush,m,3,(u,t)=>mantle(u,.759+.242*t,.0028),
    (u,t)=>.24+.52*t+.18*cos(12*tau*u));
  s.cord(pearl,loop(m,a=>mantle(a/tau,1,.003)),.003,compact?4:5,true);
  s.cord(foil,loop(m,a=>mantle(a/tau,.778,.004)),.00165,compact?3:4,true);
  for(let i=0;i<12;i++){
    const a=i/12;
    s.wash(candy,pearl,3,3,(u,t)=>mantle(a+(.003+.036*sin(PI*t))*(u-.5),.46+.302*t,
      .0025+.002*sin(PI*u)),(u,t)=>.18+.38*t+.42*sin(PI*u));
    const [x,y,z]=mantle(a,.899,.006);
    s.pearl(pearl,x,y,z,.0038,.0046,.0038,5,3);
  }

  // Ruffled lace rolls open towards the hair, with a smaller rose velvet
  // ribbon underneath. The inside edge stays below the chin as it turns.
  const lace=(u:number,t:number):P=>{
    const a=tau*u, scallop=cos(16*a), r=.0385-.004*sin(t*PI)+.0065*t*t+.0021*scallop*t;
    return [r*sin(a),.277-.011*cos(a)+t*(.029+.003*scallop),r*.96*cos(a)];
  };
  s.wash(candy,pearl,m,compact?4:5,lace,(u,t)=>.24+.68*t+.085*cos(16*tau*u));
  s.cord(glint,loop(m,a=>lace(a/tau,1)),.0018,4,true);
  s.cord(rose,loop(n,a=>mantle(a/tau,.117,.003)),.0037,5,true);

  // Graduated pearls follow the slope of the cape instead of floating on
  // a flat ring. A camellia and a pendant mark the meeting of the panels.
  const chain=(u:number)=>mantle((u-.5)*.433,.335+.313*sin(PI*u),.008);
  s.cord(gold,line(20,chain),.00155,4);
  for(let i=0;i<=18;i++){
    const [x,y,z]=chain(i/18),r=.0037+.0023*sin(PI*i/18);
    s.pearl(pearl,x,y,z,r,r,r,compact?6:8,4);
  }
  blossom(s,mantle(0,.697,.009),0,.017,true);
  const [x,y,z]=mantle(0,.866,.011);
  s.bead(foil,x,y,z,.009,.014);
  s.pearl(mulberry,x,y+.001,z+.005,.0061,.009,.004,7,4);
  s.pearl(pearl,x-.0019,y+.005,z+.008,.0018,.002,.0018,5,3);

  // A shoulder veil arcs over the sleeves and opens in the back to
  // leave room for the bow. It swings on a slower clock than the arms.
  for(const side of [-1,1]){
    const gauze=(u:number,t:number,r=0):P=>{
      const a=.085+u*2.105;
      const fold=.012*cos(8*PI*u)*t;
      return [side*(.09+.105*t+fold+r)*sin(a),
        .214-.025*u-t*(.095+.096*sin(PI*u))-.008*t*cos(6*PI*u),
        -(.064+.099*t+fold+r)*cos(a)-.043*t*t];
    };
    const count=compact?16:24;
    v.wash(rose,milk,count,compact?6:9,(u,t)=>gauze(u,t),
      (u,t)=>.47+.32*t+.16*cos(8*PI*u));
    s.wash(candy,pearl,count,2,(u,t)=>gauze(u,.952+.048*t,.002));
    s.cord(glint,line(9,t=>gauze(1,t)),.0019,4);
    for(let i=0;i<6;i++){
      const u=(i+.5)/6;
      const [x,y,z]=gauze(u,1,.002);
      s.bead(pearl,x,y-.004,z,.0035,.0065);
    }
  }
}

function arms(cut:Cut,side:number,start:number,compact:boolean){
  const s=cut.surface,n=compact?10:16;
  // Gathered lantern sleeves. Narrow darts of pearl satin turn into
  // blush petals on the outside without a hard stripe over the shoulder.
  const sleeve=(a:number,t:number,d=0):P=>{
    const puff=.029+.024*pow(Math.max(0,sin(PI*t)),.7)+.004*cos(8*a)*sin(PI*t)+d;
    return [puff*sin(a),.022-.101*t,puff*.98*cos(a)];
  };
  s.wash(rose,blush,compact?24:40,compact?6:7,(u,t)=>sleeve(u*tau,t),
    (u,t)=>.37+.19*sin(PI*t)+.23*cos(8*tau*u));
  s.pearl(peony,0,.009,0,.036,.026,.034,n,5);
  for(let i=0;i<4;i++){
    s.wash(blush,milk,compact?2:3,compact?4:5,(u,t)=>sleeve(i*tau/4+(u-.5)*(.03+.61*sin(PI*t)),t,.0024),
      (u,t)=>.18+.63*sin(PI*u)+.17*t);
  }
  s.turn(milk,0,0,0,[[0,-.129],[.023,-.119],[.026,-.102],[.031,-.085],
    [.036,-.082,blush],[.036,-.078,peony],[.035,-.072,rose],[.034,-.07,foil],[0,-.068]],n);
  blossom(s,[.053*side,-.037,.009],side*1.36,.016);
  cut.sew(start);

  // Opera gloves have a turned-back scallop above the wrist. Their
  // opening and palm overlap during a handshake even at maximum flex.
  s.turn(milk,0,0,0,[[0,-.118],[.017,-.113,blush],[.019,-.085,pearl],[.025,-.041],
    [.026,-.021,pearl],[.024,.006],[.019,.013],[0,.014]],n);
  const cuff=(u:number,t:number):P=>{
    const a=u*tau, flute=cos(a*8);
    const r=.021+.008*t+.0018*flute*t;
    return [r*sin(a),-.101+.021*t+.0033*flute*t,r*cos(a)];
  };
  s.wash(peony,pearl,compact?16:24,3,cuff,(u,t)=>.23+.65*t+.12*cos(tau*8*u));
  s.cord(glint,loop(n,a=>cuff(a/tau,0)),.0016,4,true);
  for(let j=0;j<3;j++){
    const r=.0036-.00034*j;
    s.pearl(pearl,side*(.021+.0018*j),-.085+.012*j,.008,r,r,r,5,3);
  }
  cut.sew(start+1);
  s.pearl(milk,0,-.014,0,.016,.025,.022,n,6);
  for(let i=0;i<4;i++){
    const z=(i-1.5)*.0093,k=.058-.004*abs(i-1.5)-.003*(i===0?1:0);
    s.cord(pearl,[[side*.005,-.021,z],[side*.004,-.036,z],
      [-side*.001,-k+.009,z+.001],[-side*.007,-k,z+.002]],.0052,5);
    s.pearl(pearl,-side*.007,-k,z+.002,.0053,.005,.0053,5,3);
  }
  s.cord(milk,[[-side*.008,-.007,.009],[-side*.016,-.018,.018],[-side*.019,-.032,.021]],.007,6);
  s.pearl(pearl,-side*.019,-.032,.021,.007,.006,.007,6,4);
  cut.sew(start+2);
}

function boots(cut:Cut,side:number,start:number,compact:boolean){
  const s=cut.surface,n=compact?10:16;
  s.turn(wine,0,0,0,[[0,-.209],[.034,-.193],[.039,-.177],[.044,-.126],[.047,-.042],[0,-.025]],8);
  cut.sew(start);
  s.turn(milk,0,0,0,[[0,-.19],[.027,-.175],[.032,-.111],[.04,-.056],
    [.039,-.016],[.033,.009],[0,.017]],compact?8:12);
  cut.sew(start+1);
  const shoe=(u:number,t:number,r=0):P=>{
    const a=u*tau,b=(1+cos(a))*.5;
    const upper=.5-.5*cos(t*PI);
    return [(.039+.007*b-.011*upper+r)*sin(a),
      -.056+t*(.085-.051*b*b),(.071-.033*upper+r)*cos(a)+.035*(1-upper)];
  };
  s.turn(wine,0,0,.035,[[0,-.068],[.038,-.068],[.042,-.065],
    [.042,-.059,amber],[.041,-.056,gold],[0,-.055]],n,1.74);
  s.wash(mulberry,rose,n,5,(u,t)=>shoe(u,t));
  s.pearl(rose,0,-.037,.055,.039,.024,.05,n,5);
  s.turn(ruby,0,0,0,[[0,-.045],[.035,-.038],[.037,-.003],[.04,.044],
    [.042,.058,rose],[.047,.06,gold],[.047,.068,foil],[.043,.075,milk],[0,.076]],n,1.04);
  for(let j=0;j<3;j++){
    const y=.006+j*.015;
    for(const edge of [-1,1])s.cord(foil,[[edge*.016,y,.036],[0,y+.006,.041],[-edge*.016,y+.013,.038]],.0019,4);
  }
  s.pearl(gold,side*.042,.053,.004,.008,.014,.013,6,4);
  s.pearl(pearl,side*.048,.053,.004,.005,.007,.008,5,3);
  blossom(s,[0,-.015,.075],0,.014);
  cut.sew(start+2);
}

export function sewGown(compact:boolean){
  const silk=new Cut(), gauze=new Cut();
  skirt(silk.surface,gauze.surface,compact);
  const train:Weave=(x,y,z)=>{
    const a=(Math.atan2(x,z)/tau+1)*gores, i=Math.floor(a), f=a-i;
    const j=i%gores,k=(i+1)%gores,drop=waistY-y;
    if(drop<.19){
      const w=clamp(drop/.19,0,1);
      return [hip,knee+j,(1-f)*w,knee+k,f*w];
    }
    const w=clamp((drop-.19)/.226,0,1);
    return [knee+j,knee+k,(1-w)*f,hem+j,w*(1-f),hem+k,w*f];
  };
  silk.sew(train);gauze.sew(train);
  corsage(silk.surface,gauze.surface,compact);
  const upper:Weave=(x,y,z)=>{
    if(y<.146 && (z<-.095 || abs(x)>.125)){
      const k=smooth(y,.008,.171), w=smooth(abs(x),.01,.15)*(1-k);
      return [shawl+1,shawl+(x>0?2:0),w,chest,k];
    }
    if(y<.178)return [hip,chest,smooth(y,.063,.157)];
    return [chest,throat,smooth(y,.186,.29)];
  };
  silk.sew(upper);gauze.sew(upper);
  for(const side of [-1,1]){
    const k=side<0?0:stride;
    arms(silk,side,arm+k,compact);
    boots(silk,side,leg+k,compact);
  }
  return {silk:silk.join(),gauze:gauze.join()};
}
