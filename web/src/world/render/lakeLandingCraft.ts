import { Craft, CANOPY, WOOD, type Point } from './marketCraft';
import type { HeightAt } from './renderedGround';

const TAU=2*Math.PI;
const timber=['#ae693a','#c9864e','#b77543','#b8703b','#ca8850','#b87746','#bd7040'];
const edges=['#dd9b63','#edb77b','#dc985e'];
const weave=['#e6b56d','#b77942','#f5cd86'];
const stone=['#7a7972','#909398','#585d69','#959287','#74655d'];
const leaf=['#366745','#768535','#abb83e','#4b873a'];

// Each plank is a closed, bevelled board. Keep the brush strokes slightly
// below the nail heads and in the same tilted frame as the walking plane.
export function* plankCourse(c:Craft,x:number,z:number,y:number,grade:number,half:number,pitch:number,i:number) {
  const p=(u:number,v:number,h=0):Point=>[x+u,y+h+grade*v,z+v];
  const r=pitch*.5-.004;
  const rim=(w:number,d:number,h:number)=>[p(-w,d,h),p(w,d,h),p(w,-d,h),p(-w,-d,h)];
  const top=rim(half-.016,r-.013,0),side=rim(half,r,-.016),base=rim(half,r,-.127);
  c.panel(timber[i%7],WOOD,top[0],top[1],top[2],top[3]);
  c.panel('#643828',WOOD,base[3],base[2],base[1],base[0]);
  for(let j=0;j<4;j++){
    const k=(j+1)%4;
    c.panel(edges[(j+i)%3],WOOD,top[j],side[j],side[k],top[k]);
    c.panel(j%2?'#915731':'#623726',WOOD,side[j],base[j],base[k],side[k]);
  }
  if(i<3)yield;
  const knot=i%4===1;
  const cx=.79*Math.sin(i*1.704);
  const middle=.041*Math.cos(i*3.4);
  for(let j=0;j<(c.compact?2:4);j++){
    const v=(j+.08*Math.cos(i*3+j)-(c.compact?.5:1.5))*(c.compact?.104:.057);
    const start=-1.237+.127*Math.sin(i+j),run=2.39-.16*Math.cos(i-j*2.33);
    const point=(k:number,sign:number)=>{
      const t=k/7, u=start+t*run;
      const detour=knot?Math.sign(v-middle)*.025*Math.max(0,1-3.5*Math.abs(u-cx)):0;
      const width=.001+.004*Math.sin(t*Math.PI);
      return p(u,v+detour+.007*Math.sin(7*t+i-j)+sign*width,.002);
    };
    for(let k=0;k<7;k++) c.panel(j%2?'#97552e':'#d49254',WOOD,
      point(k,1),point(k+1,1),point(k+1,-1),point(k,-1));
  }
  if(knot){
    yield;
    for(let j=0;j<10;j++){
      const ring=(k:number,f:number)=>p(cx+.142*f*Math.cos(TAU*k/10),middle+.025*f*Math.sin(TAU*k/10),.004);
      c.panel('#7f422c',WOOD,ring(j,1),ring(j+1,1),ring(j+1,.66),ring(j,.66));
      c.panel('#81402b',WOOD,p(cx,middle,.004),ring(j,.36),ring(j+1,.36));
    }
  }
  for(const s of [-1,1]) {
    const u=s*1.106;
    const edge=(k:number)=>p(u+.027*Math.cos(k*TAU/6),.027*Math.sin(k*TAU/6),.002);
    for(let k=0;k<6;k++)c.panel(k<2?'#f0b560':k===3?'#90592c':'#58372b',0,
      edge(k),p(u,0,.012),edge(k+1));
  }
}

/** Cut an octagonal timber and its brass cap as one open-bottom profile.
 * The submerged section enters the sampled bed, with no hidden tube caps. */
export function* shorePile(c:Craft,x:number,z:number,floor:number,y:number,head:number) {
  const profile:[number,number,string][]=[
    [floor,.145,'#583332'],[y-.29,.139,'#965433'],
    [head-.12,.139,'#c78e42'],[head-.10,.158,'#f7cb76'],
    [head-.074,.158,'#512e26'],[head,.158,'#bf803e'],
    [head+.008,.129,'#e6ad70'],[head+.011,.077,'#a6643e'],[head+.015,.051,'#df9b55'],
  ];
  for(let i=0;i<8;i++){
    if(i===4)yield;
    const a=i*TAU/8,dx=Math.sin(a),dz=Math.cos(a);
    const p=(k:number,j:number):Point=>[x+profile[j][1]*Math.sin(a+k*TAU/16),profile[j][0],
                                       z+profile[j][1]*Math.cos(a+k*TAU/16)];
    for(let j=0;j<profile.length-1;j++)
      c.panel(profile[j][2],j<2?WOOD:0,p(-1,j),p(1,j),p(1,j+1),p(-1,j+1));
    c.panel(profile[8][2],WOOD,p(-1,8),p(1,8),[x,head+.015,z]);
    const mark=(u:number,v:number):Point=>[x+.1305*dx+u*dz,y+v,z+.1305*dz-u*dx];
    c.panel(i%2?'#69372b':'#bd8051',WOOD,mark(-.013,.04),mark(.009,.08),mark(.018,.56),mark(.002,.49));
  }
}

// An actual three-strand lay. Each strand curls around the parabolic
// catenary approximation. The endpoints enter the two bound post collars.
export function* mooringLines(c:Craft,x:number,posts:readonly number[],top:(z:number)=>number) {
  const steps=c.compact?18:27;
  for(let span=1;span<posts.length;span++){
    const a=posts[span-1]-.122,b=posts[span]+.122;
    for(let strand=0;strand<3;strand++){
      yield;
      const section=(i:number)=>{
        const t=i/steps, z=a+t*(b-a),hang=.149*4*t*(1-t);
        const twist=TAU*(4.5*t+strand/3);
        return Array.from({length:3},(_,j):Point=>{
          // Sweep each section by translation. Rotating a triangle by
          // a whole quarter-turn between compact samples folds the strip.
          const u=TAU*j/3+strand*.52;
          return [x+.014*Math.cos(twist)+.0149*Math.cos(u),
            top(z)+.685-hang+.014*Math.sin(twist)+.0149*Math.sin(u),z];
        });
      };
      let prev=section(0);
      for(let i=1;i<=steps;i++){
        const next=section(i);
        for(let j=0;j<3;j++){
          const k=(j+1)%3;
          c.panel(weave[strand],0,prev[j],next[j],next[k],prev[k]);
        }
        prev=next;
      }
    }
  }
  for(const z of posts){
    yield;
    const y=top(z)+.685;
    // The rope touches the timber along its inner surface. Only the
    // convex outside of each of the three turns is exposed.
    const knot=(i:number,t:number,f:number):Point=>{
      const a=(i-.5)*TAU/8,r=f===0?.163:.14;
      return [x+r*Math.sin(a),y+(t+.5*f)*.044,z+r*Math.cos(a)];
    };
    for(let i=0;i<8;i++)for(let k=-1;k<=1;k++) {
      c.panel(weave[k+1],0,knot(i,k,-1),knot(i+1,k,-1),knot(i+1,k,0),knot(i,k,0));
      c.panel(weave[2],0,knot(i,k,0),knot(i+1,k,0),knot(i+1,k,1),knot(i,k,1));
    }
    const dx=x<223?1:-1;
    c.beam('#f1cc84',[x+dx*.154,y+.074,z-.055],[x+dx*.154,y-.073,z+.041],.024,0);
    c.beam('#ca8d4b',[x+dx*.148,y-.043,z+.024],[x+dx*.115,y-.193,z+.11],.025,0);
  }
  if(x<223) {
    // A loose, flat coil inside the last pair of bollards.
    const cx=x+.384,cz=posts[2]-.53;
    const q=(i:number,side=0):Point=>{
      const t=i/60,r=.052+.147*t+.017*side,a=3.75*TAU*t;
      const z=cz+r*Math.sin(a);
      return [cx+r*Math.cos(a),top(z)+(side===0?.036:.006),z];
    };
    for(let i=0;i<60;i++) {
      if(i%20===0)yield;
      c.panel(weave[1],0,q(i,-1),q(i),q(i+1),q(i+1,-1));
      c.panel(weave[2],0,q(i),q(i,1),q(i+1,1),q(i+1));
    }
    c.beam(weave[2],q(60),[cx-.316,top(cz-.07)+.032,cz-.07],.026,0);
  }
}

function pebble(c:Craft,x:number,y:number,z:number,r:number,seed:number) {
  const point=(i:number,h:number):Point=>{
    const a=TAU*i/7+seed;
    const d=r*(.96+.09*Math.cos(3*a)-.49*h);
    return [x+d*Math.sin(a)+h*r*.18,y+r*(-.99+.25*h+1.23*h*h)+.04*r*Math.sin(2*a),z+d*.82*Math.cos(a)];
  };
  for(let i=0;i<7;i++){
    const a=point(i,0),b=point(i+1,0),d=point(i+1,1),e=point(i,1);
    c.panel(stone[(seed+i)%stone.length],0,a,b,d,e);
    c.panel(i%3===0?'#89935d':'#afaca2',0,e,d,[x+r*.09,y+.59*r,z-.06*r]);
  }
}

// Long heather racemes with pairs of folded leaves and bell-shaped blooms.
function* heather(c:Craft,x:number,y:number,z:number,seed:number,scale:number) {
  for(let i=0;i<(c.compact?4:6);i++){
    if(i%2===0)yield;
    const a=seed+i*2.4,dx=Math.sin(a),dz=Math.cos(a);
    const h=(.41+.136*Math.sin(17.4*a))*scale;
    const p=(t:number,w=0,u=0):Point=>{
      const run=(.05+.11*t*t)*scale+u;
      return [x+dx*run+dz*w,y-.076+t*h,z+dz*run-dx*w];
    };
    for(let k=0;k<2;k++){
      const lo=k*.5,hi=lo+.5;
      c.panel('#62862d',0,p(lo,-.008),p(lo,.008),p(hi,.008),p(hi,-.008));
      c.panel('#88a840',0,p(lo,0,-.008),p(lo,0,.008),p(hi,0,.008),p(hi,0,-.008));
    }
    for(let j=0;j<5;j++){
      const side=j%2?1:-1,v=.22+.053*j;
      const mid=p(v+.194,side*.059,.062);
      const tip=p(v+.29,side*.129,.121);
      c.panel(leaf[(i+j)%4],CANOPY,p(v),mid,tip);
      c.panel(leaf[(i+j+1)%4],CANOPY,p(v),tip,p(v+.10,side*.039,.103));
    }
    const honey=seed%5===2 || i===4;
    for(let j=0;j<5;j++){
      const t=.64+j*.085,s=j%2?1:-1, radius=.043-j*.003;
      const base=p(t,s*.004);
      const rim=(k:number)=>p(t+.04+.041*Math.sin(k*TAU/3),s*radius,.011+radius*.57*Math.cos(k*TAU/3));
      for(let k=0;k<3;k++)c.panel(honey?'#ffa22c':j%2?'#b661c3':'#8451bc',0,base,rim(k),rim(k+1));
      c.panel(honey?'#ffe784':'#f0b1ef',0,rim(0),rim(2),rim(1));
    }
  }
}

export function* landingHeather(c:Craft,ground:HeightAt,obstacles:{x:number;z:number;radius:number;top:number}[]) {
  const stones=[
    [219.7,-43.79,.47],[219.13,-44.17,.32],[220.27,-44.49,.29],[219.51,-44.77,.33],
    [225.58,-43.9,.39],[226.1,-44.32,.53],[226.56,-44.83,.25],[225.94,-45.24,.32],
  ];
  for(const [i,[x,z,r]] of stones.entries()) {
    yield;
    const y=ground(x,z);
    pebble(c,x,y,z,r,i);
    obstacles.push({x,z,radius:r*.84,top:y+.6*r});
  }
  for(const [seed,[x,z,size]] of [
    [219.19,-43.35,1.19],[219.9,-43.25,1.49],[220.42,-43.6,1.15],
    [220.82,-43.19,.98],[219.01,-42.97,1.06],[218.61,-43.68,1.03],
    [225.57,-43.39,1.05],[225.98,-43.57,1.21],[226.41,-43.63,1.41],
    [226.82,-43.87,.92],[226.31,-43.03,1.04],[227.25,-43.39,1.32],
  ].entries()) {
    yield* heather(c,x,ground(x,z),z,seed,size);
  }
}
