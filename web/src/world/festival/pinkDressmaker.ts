import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Surface, loop, tau, type P } from './pinkStalls';

// All lengths are fractions of adult standing height (~2.20 m, ~6.8 heads tall).
// The bodice and skirt share the hip frame (placed at y = 0.535 H).
// Each limb is cut about its own pivot, pointing down -Y.
export const hip = 0, chest = 1, throat = 2;
export const arm = 3, leg = 6, stride = 6;
export const hem = 15, gores = 16, knee = hem + gores, shawl = knee + gores, pins = shawl + 3;
export const waistY = .085, bustY = .180, neckY = .285;
export const armLength = .136, sleeveLength = .128, legLength = .238;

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

// Elongated adult royal ballgown skirt cut on the bias. Sweeps from a
// sculpted hourglass waist down to a floor-skimming A-line hem and soft train.
function sk(a:number,t:number,d=0):P {
  const k=a+.030*sin(PI*t)*sin(3*a+.4), front=cos(k);
  const r=.054+.156*pow(t,.98)+.018*sin(t*PI);
  const pleat=(.0085*cos(12*a)+.0038*sin(24*a+.45)+.0028*cos(7*a+.3))*(.16+.84*t);
  const back=pow(.5-.5*front,1.5);
  const y=waistY-(.604+.028*back)*t+.005*cos(12*a)*t*t;
  const depth=r*(.88-.05*t)+.098*t*t*back;
  return [(r+pleat+d)*sin(k),y,(depth+pleat+d)*front-.008*t*t];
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

  // Loops turn inside out at the knot at the sculpted adult back waist.
  for(const side of [-1,1]){
    const bow=(u:number,t:number,r=0):P=>{
      const a=PI*t,w=.011+.028*sin(a);
      return [side*(.006+.096*sin(a)+.014*(u-.5)*sin(a)),
        waistY-.008+.020*sin(a)+(2*u-1)*w+.010*cos(a),
        -.066-.052*sin(a)-.026*sin(2*a)+.008*cos(u*tau)*sin(a)-r];
    };
    s.wash(ruby,candy,6,compact?8:14,(u,t)=>bow(u,t),
      (u,t)=>.3+.37*sin(PI*t)+.19*cos(tau*u+.55*t));
    for(const u of [.02,.98])s.cord(glint,line(10,t=>bow(u,t,.002)),.0014,4);
    const tail=(u:number,t:number,r=0)=>sk(PI+side*(.052+.46*t+.095*sin(PI*t*2)
      +(u-.5)*(.24+.12*t)),.042+.62*t+.11*t*t*abs(u-.52)+side*.012*t,
      .034+r+.011*t*sin(PI*t*3+.97*side)+.006*sin(PI*u));
    s.wash(rose,blush,5,rows,(u,t)=>tail(u,t),(u,t)=>.27+.35*t+.21*sin(PI*u)+.1*sin(t*PI*3));
    for(const u of [0,1])s.cord(milk,line(rows,t=>tail(u,t,.002)),.0016,4);
  }
  s.pearl(rose,0,waistY-.004,-.092,.028,.026,.024,10,6);
  blossom(s,[0,waistY-.004,-.114],PI,.028,true);
}

function corsage(s:Brocade,v:Brocade,compact:boolean){
  const n=compact?24:36;
  // Tailored hourglass sweetheart corset from upper hip up to sculpted bustline (open shoulders).
  const profile=[
    [.064,.042,.054],[.059,.068,.048],[.054,.088,.044],[.061,.124,.049],
    [.073,.164,.060],[.078,.192,.058],[.076,.216,.050],[.071,.230,.044],
  ];
  const satin=(u:number,t:number,d=0):P=>{
    const a=u*tau,k=t*(profile.length-1),i=Math.min(profile.length-2,Math.floor(k)),f=k-i;
    const [x,y,z]=profile[i],next=profile[i+1];
    const gather=.0016*cos(12*a+.87*t)*sin(PI*t);
    // Gentle sweetheart dip at center front of the top corset edge.
    const dip=t>.78 ? -.010*pow(Math.max(0,cos(a)),3)*((t-.78)/.22) : 0;
    return [(lerp(x,next[0],f)+d+gather)*sin(a),lerp(y,next[1],f)+dip,
      (lerp(z,next[2],f)+d+gather)*cos(a)];
  };
  s.wash(ruby,candy,n,10,(u,t)=>satin(u,t),
    (u,t)=>.18+.54*t+.12*sin(PI*t)+.14*cos(8*tau*u+2*t));

  // Cross two softly gathered silk panels into a sweetheart bodice.
  for(const side of [-1,1]){
    const tuck=(u:number,t:number,r=0)=>{
      const a=side*((u-.14)*(.112+.096*t)-.028*t);
      const rise=.16+.64*t+.10*t*sin(PI*u);
      return satin(a,clamp(rise,0,1),.003+.0018*cos(PI*u*6)+r+(side>0?.0024:0));
    };
    s.wash(rose,blush,compact?9:15,6,(u,t)=>tuck(u,t),
      (u,t)=>.29+.27*t+.21*cos(u*6*PI)+.19*sin(PI*u));
    s.cord(pearl,line(7,t=>tuck(0,t,.001)),.0017,4);
  }
  const sash=(u:number,t:number,r=0):P=>{
    const a=u*tau, w=.0020*sin(PI*t*3+a);
    return [(.068-.011*t+r+w)*sin(a),waistY-.012+.032*t+.004*(1-cos(a))-.005*cos(a)**8,
      (.058-.012*t+r+w)*cos(a)];
  };
  s.wash(mulberry,peony,n,5,(u,t)=>sash(u,t),
    (u,t)=>.35+.38*t+.22*sin(PI*t*3+u*tau));
  for(const t of [0,1])s.cord(foil,loop(n,a=>sash(a/tau,t,.0016)),.0014,4,true);
  for(const side of [-1,1]){
    s.wash(peony,milk,3,5,(u,t)=>sash(side*(.012+.075*t),.36+.47*t+(.024+.48*sin(PI*t))*(u-.5),
      .0045+.0045*sin(PI*u)*sin(PI*t)));
  }
  blossom(s,[0,waistY+.003,.062],0,.020,true);

  // Smooth, natural warm peach-apricot anime skin matching the face:
  // organic trapezius slope from shoulders into a graceful slender neck centered under the jaw.
  const skinBase=0xf0bd98, skinWarm=0xffe0c4;
  const skinProfile=[
    [.069,.212,.047,0],[.073,.234,.044,.001],[.075,.248,.039,.002],[.063,.258,.034,.003],
    [.043,.267,.028,.0035],[.025,.275,.023,.004],[.0195,.284,.0195,.004],[.0190,.296,.0190,.004],
    [.0195,.308,.0195,.004],[.0165,.318,.0165,.004],
  ];
  const bare=(u:number,t:number):P=>{
    const a=u*tau,k=t*(skinProfile.length-1),i=Math.min(skinProfile.length-2,Math.floor(k)),f=k-i;
    const [rx,y,rz,cz]=skinProfile[i],next=skinProfile[i+1];
    return [lerp(rx,next[0],f)*sin(a),lerp(y,next[1],f),lerp(cz,next[3],f)+lerp(rz,next[2],f)*cos(a)];
  };
  s.wash(skinBase,skinWarm,n,10,bare,(u,t)=>.46+.42*smooth(t,.12,.72)+.10*Math.max(0,cos(u*tau)));
  s.pearl(skinWarm,0,.318,.004,.016,.006,.016,10,4);

  // Soft sculpted off-shoulder sweetheart portrait ruffle hugging the corset top & upper arms.
  const ruffle=(u:number,t:number,r=0):P=>{
    const a=tau*u, c=cos(a), scallop=cos(14*a);
    const dip=-.012*pow(Math.max(0,c),2.5);
    const rx=.073+.016*t+.0020*scallop*t+r;
    const rz=.045+.011*t+.0016*scallop*t+r;
    const y=.238+dip-t*(.026-.004*sin(a)**2)+.004*sin(PI*t);
    return [rx*sin(a),y,rz*c];
  };
  const m=compact?48:72;
  s.wash(blush,pearl,m,4,(u,t)=>ruffle(u,t),(u,t)=>.32+.58*t+.10*cos(14*tau*u));
  s.cord(pearl,loop(m,a=>ruffle(a/tau,1,.0016)),.0020,compact?4:5,true);
  s.cord(foil,loop(m,a=>ruffle(a/tau,.12,.0018)),.0013,compact?3:4,true);

  // Dainty thin pearl & rose-gold ribbon choker sitting gracefully at the base of her neck
  // plus a visible delicate V-chain necklace & ruby teardrop resting cleanly ON TOP of her collarbone!
  const choker=(u:number,t:number):P=>{
    const a=u*tau;
    return [.0228*sin(a),.281+.0065*t,.004+.0225*cos(a)];
  };
  s.wash(peony,pearl,compact?24:36,2,choker,(u,t)=>.35+.55*t+.10*cos(12*tau*u));
  s.cord(foil,loop(compact?24:36,a=>choker(a/tau,0)),.0010,4,true);
  s.cord(foil,loop(compact?24:36,a=>choker(a/tau,1)),.0010,4,true);
  const necklace=(u:number):P=>{
    const a=(u-.5)*PI*1.06;
    const drop=.016*pow(Math.max(0,cos(a)),2);
    return [.044*sin(a),.274-drop,.004+.036*cos(a)];
  };
  s.cord(gold,line(20,necklace),.0013,4);
  for(let i=2;i<=16;i+=2){
    const [nx,ny,nz]=necklace(i/18);
    const pr=.0025+.0012*sin(PI*i/18);
    s.pearl(pearl,nx,ny,nz,pr,pr,pr,5,3);
  }
  // Sparkling rose-ruby teardrop pendant resting visibly at center collarbone.
  const [px,py,pz]=necklace(.5);
  s.bead(foil,px,py-.007,pz+.0025,.0055,.0095);
  s.pearl(ruby,px,py-.008,pz+.0048,.0042,.0064,.0030,6,4);
  s.pearl(pearl,px-.0012,py-.006,pz+.007,.0015,.0018,.0015,5,3);
  // Subtle camellia accent at center of the sweetheart neckline.
  blossom(s,[0,.224,.054],0,.012,true);

  // Sheer translucent organza shoulder shawl floating lightly behind the arms & back.
  for(const side of [-1,1]){
    const gauze=(u:number,t:number,r=0):P=>{
      const a=.18+u*2.02;
      const fold=.008*cos(8*PI*u)*t;
      return [side*(.074+.082*t+fold+r)*sin(a),
        .234-.020*u-t*(.096+.092*sin(PI*u))-.006*t*cos(6*PI*u),
        -(.048+.078*t+fold+r)*cos(a)-.034*t*t];
    };
    const count=compact?16:24;
    v.wash(rose,milk,count,compact?6:9,(u,t)=>gauze(u,t),
      (u,t)=>.47+.32*t+.16*cos(8*PI*u));
    s.wash(candy,pearl,count,2,(u,t)=>gauze(u,.952+.048*t,.0016));
    s.cord(glint,line(9,t=>gauze(1,t)),.0014,4);
    for(let i=0;i<6;i++){
      const u=(i+.5)/6;
      const [x,y,z]=gauze(u,1,.0016);
      s.bead(pearl,x,y-.003,z,.0026,.0048);
    }
  }
}

function arms(cut:Cut,side:number,start:number,compact:boolean){
  const s=cut.surface,n=compact?12:18;
  // Soft off-shoulder romantic silk puff sleeve hugging the bare shoulder cap,
  // smoothly tapering into a naturally proportioned slender satin upper arm.
  const sleeve=(a:number,t:number,d=0):P=>{
    const puff=.019+.015*pow(Math.max(0,sin(PI*t)),.62)+.0022*cos(8*a)*sin(PI*t)+d;
    return [puff*sin(a),.012-.072*t,puff*.96*cos(a)];
  };
  s.wash(rose,blush,compact?24:40,compact?6:7,(u,t)=>sleeve(u*tau,t),
    (u,t)=>.37+.19*sin(PI*t)+.23*cos(8*tau*u));
  s.pearl(peony,0,.008,0,.022,.019,.021,n,5);
  for(let i=0;i<4;i++){
    s.wash(blush,milk,compact?2:3,compact?4:5,(u,t)=>sleeve(i*tau/4+(u-.5)*(.03+.54*sin(PI*t)),t,.0015),
      (u,t)=>.18+.63*sin(PI*u)+.17*t);
  }
  // Smooth satin upper arm flowing seamlessly into the elbow opera glove opening (no pinched elbow seam).
  s.turn(milk,0,0,0,[[0,-.146],[.0175,-.138],[.0185,-.106],[.0195,-.078],
    [.0218,-.068,blush],[.0222,-.062,peony],[.0212,-.056,rose],[.0202,-.052,foil],[0,-.050]],n);
  blossom(s,[.030*side,-.024,.006],side*1.36,.010);
  cut.sew(start);

  // Slender adult silk opera gloves tapering gracefully to the wrist.
  s.turn(milk,0,0,0,[[0,-.142],[.0125,-.136,blush],[.014,-.104,pearl],[.0185,-.048],
    [.0195,-.022,pearl],[.018,.006],[.014,.013],[0,.014]],n);
  const cuff=(u:number,t:number):P=>{
    const a=u*tau, flute=cos(a*8);
    const r=.0155+.006*t+.0014*flute*t;
    return [r*sin(a),-.124+.022*t+.0028*flute*t,r*cos(a)];
  };
  s.wash(peony,pearl,compact?16:24,3,cuff,(u,t)=>.23+.65*t+.12*cos(tau*8*u));
  s.cord(glint,loop(n,a=>cuff(a/tau,0)),.0012,4,true);
  for(let j=0;j<3;j++){
    const r=.0026-.00024*j;
    s.pearl(pearl,side*(.0155+.0014*j),-.108+.014*j,.006,r,r,r,5,3);
  }
  cut.sew(start+1);
  // Delicate adult silk-gloved hand & slender fingers.
  s.pearl(milk,0,-.012,0,.011,.020,.016,n,6);
  for(let i=0;i<4;i++){
    const z=(i-1.5)*.0068,k=.047-.0032*abs(i-1.5)-.0024*(i===0?1:0);
    s.cord(pearl,[[side*.0038,-.018,z],[side*.003,-.031,z],
      [-side*.001,-k+.007,z+.0008],[-side*.005,-k,z+.0014]],.0034,5);
    s.pearl(pearl,-side*.005,-k,z+.0014,.0034,.0032,.0034,5,3);
  }
  s.cord(milk,[[-side*.006,-.006,.007],[-side*.012,-.015,.014],[-side*.014,-.026,.016]],.0044,6);
  s.pearl(pearl,-side*.014,-.026,.016,.0044,.0040,.0044,6,4);
  cut.sew(start+2);
}

function boots(cut:Cut,side:number,start:number,compact:boolean){
  const s=cut.surface,n=compact?10:16;
  // Slender adult thigh & calf stockings cleanly hidden inside the flowing gown.
  s.turn(wine,0,0,0,[[0,-.256],[.025,-.242],[.029,-.220],[.035,-.152],[.040,-.045],[0,-.024]],8);
  cut.sew(start);
  s.turn(milk,0,0,0,[[0,-.248],[.017,-.236],[.021,-.150],[.028,-.072],
    [.028,-.018],[.024,.009],[0,.016]],compact?8:12);
  cut.sew(start+1);
  // Dainty pointed-almond satin court slippers (no bulky clogs poking out).
  const shoe=(u:number,t:number,r=0):P=>{
    const a=u*tau,b=(1+cos(a))*.5;
    const upper=.5-.5*cos(t*PI);
    return [(.020+.0035*b-.006*upper+r)*sin(a),
      -.043+t*(.058-.032*b*b),(.046-.024*upper+r)*cos(a)+.024*(1-upper)];
  };
  s.turn(wine,0,0,.022,[[0,-.048],[.019,-.048],[.021,-.045],
    [.021,-.041,amber],[.020,-.039,gold],[0,-.038]],n,1.92);
  s.wash(mulberry,rose,n,5,(u,t)=>shoe(u,t));
  s.pearl(rose,0,-.028,.038,.020,.014,.032,n,5);
  s.turn(ruby,0,0,0,[[0,-.032],[.019,-.026],[.0195,-.002],[.021,.028],
    [.022,.038,rose],[.024,.040,gold],[.024,.046,foil],[.022,.050,milk],[0,.051]],n,1.04);
  s.pearl(gold,side*.022,.036,.003,.004,.007,.007,6,4);
  blossom(s,[0,-.016,.054],0,.0085);
  cut.sew(start+2);
}

export function sewGown(compact:boolean){
  const silk=new Cut(), gauze=new Cut();
  skirt(silk.surface,gauze.surface,compact);
  const train:Weave=(x,y,z)=>{
    const a=(Math.atan2(x,z)/tau+1)*gores, i=Math.floor(a), f=a-i;
    const j=i%gores,k=(i+1)%gores,drop=waistY-y;
    if(drop<.285){
      const w=clamp(drop/.285,0,1);
      return [hip,knee+j,(1-f)*w,knee+k,f*w];
    }
    const w=clamp((drop-.285)/.335,0,1);
    return [knee+j,knee+k,(1-w)*f,hem+j,w*(1-f),hem+k,w*f];
  };
  silk.sew(train);gauze.sew(train);
  corsage(silk.surface,gauze.surface,compact);
  const upper:Weave=(x,y,z)=>{
    if(y<.182 && (z<-.075 || abs(x)>.095)){
      const k=smooth(y,.015,.202), w=smooth(abs(x),.01,.11)*(1-k);
      return [shawl+1,shawl+(x>0?2:0),w,chest,k];
    }
    if(y<.210)return [hip,chest,smooth(y,.085,.186)];
    return [chest,throat,smooth(y,.278,.314)];
  };
  silk.sew(upper);gauze.sew(upper);
  for(const side of [-1,1]){
    const k=side<0?0:stride;
    arms(silk,side,arm+k,compact);
    boots(silk,side,leg+k,compact);
  }
  return {silk:silk.join(),gauze:gauze.join()};
}
