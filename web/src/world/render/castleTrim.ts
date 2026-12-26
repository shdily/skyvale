import type { CourtBuilder } from './painterly/windStone';
import { GATES, SIDES, archHeight, type Tower } from './highCastleLayout';

type Point = readonly [number,number,number];
const pi=Math.PI, ink='#202d5c', sky='#4493b7', gold='#ffc862', amber='#ffce5d', pearl='#fff3c7';

// The enamel bands share the masons' pointed arch profile, including its
// squared spacing near each spring, to avoid cutting into the gate opening.
export function archivolt(a:CourtBuilder,g:typeof GATES[number],steps:number) {
  const {radius:r,rise,spring}=g;
  const point=(t:number,w:number,offset:number):Point=>{
    const v=t/steps*2-1, u=Math.sign(v)*(1-(1-Math.abs(v))**2);
    return [u*(r+w),spring+(rise+w)*archHeight(u),g.z+g.depth/2+offset];
  };
  for(let i=0;i<steps;i++) {
    const band=(inner:number,outer:number,z:number,tint:string)=>
      a.quad(point(i,inner,z),point(i+1,inner,z),point(i+1,outer,z),point(i,outer,z),tint,2);
    band(.028,.18,.205,gold);
    band(.18,.727,.205,ink);
    band(.727,.881,.205,gold);
    a.quad(point(i+.5,.231,.237),point(i+.91,.453,.237),point(i+.5,.681,.237),point(i+.09,.453,.237),
      i%2?sky:amber,6);
  }
  const front=g.z+g.depth/2;
  for(const sign of SIDES) {
    const x=sign*(r+.531),z=front+.391;
    const q=(u:number,v:number,d=0):Point=>[x+u,v,z+d];
    a.quad(q(-.236,.24),q(.236,.24),q(.236,spring-.437),q(-.236,spring-.437),ink,2);
    for(let j=1.27;j<spring-1;j+=1.53) {
      a.quad(q(0,j-.57,.026),q(.196,j,.026),q(0,j+.57,.026),q(-.196,j,.026),gold,2);
      a.quad(q(0,j-.208,.044),q(.128,j,.044),q(0,j+.208,.044),q(-.128,j,.044),sky,6);
    }
  }
  // Stepped wings of the crest catch the light above the south entry.
  if(g.z<0)return;
  for(const sign of SIDES)for(let j=0;j<3;j++){
    const wing=(u:number,v:number):Point=>[sign*(u+j*.73),g.top-1.01-j*.54+v,front+.44];
    a.quad(wing(1.24,-.22*sign),wing(5.81-.48*j,.36-.18*sign),
      wing(5.81-.48*j,.36+.18*sign),wing(1.24,.22*sign),j===1?sky:gold,2);
  }
}

// Straps and a fleuron run along each ridge on the broad slate roofs.
// A strip follows both slopes and turns up over the lip of the second cap.
export function roofRibs(a:CourtBuilder,tower:Tower,n:number) {
  const {x,z,ledge,top}=tower,r=tower.r+1.16,h=top-ledge;
  for(let i=0;i<n;i+=n>8?2:1) {
    const angle=2*pi*i/n,s=Math.sin(angle),c=Math.cos(angle);
    const at=(u:number,rad:number,t:number):Point=>[x+(r*rad+.037)*s+u*c,ledge+t*h,z+(r*rad+.037)*c-u*s];
    const strip=(a0:number,t0:number,a1:number,t1:number,w:number,w1:number)=>{
      a.quad(at(-w,a0,t0),at(w,a0,t0),at(w1,a1,t1),at(-w1,a1,t1),gold,2);
    };
    strip(1,.18/h,.76,.17,.092,.072);
    strip(.76,.17,.4,.48,.072,.067);
    strip(.4,.48,.29,.65,.067,.047);
    a.quad(at(0,.967,.038),at(.309,.878,.096),at(0,.777,.174),at(-.309,.878,.096),pearl,6);
  }
}

// A compass inlaid into the paving. Give each stone a tiny bevel, but keep
// the entire star below the traveller's step tolerance.
export function compass(a:CourtBuilder,x:number,y:number,z:number,r:number) {
  const at=(t:number,w:number,lift:number):Point=>[x+Math.cos(t)*r*w,y+lift,z-Math.sin(t)*r*w];
  for(let i=0;i<32;i++){
    const t=i*pi/16,k=(i+1)*pi/16;
    a.quad(at(t,.001,0),at(t,.958,0),at(k,.958,0),at(k,.001,0),ink,2);
    a.quad(at(t,.958,0),at(t,1,0),at(k,1,0),at(k,.958,0),gold,2);
    a.quad(at(t,.823,.004),at(t,.868,.004),at(k,.868,.004),at(k,.823,.004),sky,6);
    if(i%2)continue;
    const u=i%4?.621:.911;
    a.quad(at(t-.19,.26,.009),at(t,u,.009),at(t+.19,.26,.009),at(t,.116,.009),i%4?sky:gold,2);
    a.quad(at(t-.098,.282,.014),at(t,u*.72,.014),at(t+.098,.282,.014),at(t,.177,.014),pearl,6);
  }
  a.lathe(x,y,z,[[r*.141,.009],[.001,.018]],amber,6,16);
}

// The sun motif from the gate reappears as stepped glass feathers framing
// the carved throne, against the much taller stone wall of the apse.
export function throneScreen(a:CourtBuilder,h:number){
  for(const sign of SIDES) {
    const p=(u:number,v:number,d=0):Point=>[sign*u,h+v,-44.71+d];
    const panel=(u:number,v:number,w:number,rise:number,color:string,depth:number)=>{
      a.quad(p(u,v,depth),p(u+sign*w,v+.39*rise,depth),p(u,v+rise,depth),p(u-sign*w,v+.39*rise,depth),color,2);
    };
    for(let j=0;j<5;j++) {
      const u=2.16+j*.901, rise=5.78-j*.41;
      panel(u,.047,.58,rise,ink,.027*j);
      panel(u,.22,.42,rise-.48,gold,.15);
      panel(u,.44,.288,rise-.947,j%2?ink:sky,.18);
      panel(u,.99,.121,rise-2.13,pearl,.201);
    }
    for(const level of [.71,1.39,2.07]){
      const l=sign>0?1:18.85, r=sign>0?18.85:1;
      a.quad(p(l,level,-.038),p(r,level,-.038),p(r,level+.18,-.038),p(l,level+.18,-.038),gold,2);
    }
  }
}

export function glassTracery(a:CourtBuilder,p:(u:number,v:number,d:number)=>Point,h:number,half:number) {
  for(const s of SIDES) {
    // Jewel-coloured edge panes and a pair of nested lancets.
    for(let j=0;j<6;j++){
      const v=h*(.075+j*.105);
      a.quad(p(s*half*.72,v-.042*h,.249),p((s*.72+.21)*half,v,.249),
        p(s*half*.72,v+.042*h,.249),p((s*.72-.21)*half,v,.249),j%2?sky:amber,6);
    }
    const band=(u:number,v:number,w:number,k:number,shade:string,d:number)=>{
      a.quad(p(s*u-w,v,d),p(s*u+w,v,d),p(s*.421*half+w,k,d),p(s*.421*half-w,k,d),shade,2);
    };
    band(.421*half,0,.061,.681*h,ink,.254);
    band(0,.924*h,.087,.681*h,gold,.237);
  }
}
