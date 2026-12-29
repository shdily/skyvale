import * as THREE from 'three';
import { LEAF,STONE,WOOD,type Craft,type Point } from '../marketCraft';

const tau=Math.PI*2;
const gold='#edb95f',bronze='#955133',grout='#4b3833';
const leaves=['#377343','#57913d','#79b23c','#4a963e'];
const petals=['#ff6957','#ffc649','#fff0cc','#ffa3bd'];
const gems=['#f96576','#ffbb26','#f6dcff','#47d4c9'];
const stones=['#b39479','#847363','#cfaf83','#644e47'];

function template(points:Point[],indices:number[],leaf=false) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
  g.setIndex(indices);
  if(leaf){
    const normals=points.flatMap(([x,y,z])=>[.32*x,.81+.15*y,.31*z]);
    g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  }else g.computeVertexNormals();
  return g;
}

// A curved, ridged buttress. Its two lower edges and the tapered toe tuck
// below soil level. The open underside is never seen from inside the bed.
const root=template([
  [-1,-.18,0],[0,1,0],[1,-.18,0],
  [-.43,-.17,.46],[.32,.64,.49],[1.03,-.17,.49],
  [-.71,-.15,.79],[-.33,.31,.78],[.09,-.15,.81],
  [.29,-.05,1],
],[0,3,4,0,4,1,1,4,5,1,5,2,3,6,7,3,7,4,4,7,8,4,8,5,6,9,7,7,9,8]);

const fern=(()=>{
  const points:Point[]=[[-.08,-.04,0],[.08,-.04,0],[-.046,.87,.63],[.046,.87,.63],[.19,.93,1]];
  const ids=[0,2,3,0,3,1,2,4,3];
  const stem=(y:number)=>(y+.04)*.63/.91;
  for(let i=0;i<4;i++)for(const sign of [-1,1]){
    const y=.241+i*.166, z=stem(y), tip=1-i*.157;
    const start=points.length;
    points.push([0,y,z],[sign*tip,y+.157,z+.17],[0,y+.117,stem(y+.117)]);
    ids.push(start,start+1,start+2);
  }
  return template(points,ids,true);
})();
const blade=template([[0,-.05,0],[-1,.57,.38],[.17,1,1],[.76,.52,.48]],[0,1,2,0,2,3],true);
const pollen=template([[-.34,0,-.17],[0,.07,.37],[.34,.04,-.21],[0,.32,0]],
  [0,1,3,1,2,3,2,0,3,0,2,1],true);

const bloom=(()=>{
  const points:Point[]=[[0,0,0]],ids:number[]=[];
  for(let i=0;i<5;i++) {
    const a=i*tau/5,b=points.length;
    for(const t of [-.47,0,.47]){
      const r=t===0?1:.68;
      points.push([r*Math.sin(a+t),.21*r+.34*Math.cos(a+t),r*Math.cos(a+t)]);
    }
    ids.push(0,b,b+1,0,b+1,b+2);
  }
  return template(points,ids,true);
})();

type Bed={
  x:number; z:number; r:number; soil:number; seed:number; bark:string;
  kind:'market'|'spring'|'street'|'fruit'|'royal';
};

/** Stone and soil stay in the existing street batch. Inlaid joints, gravel
 * and flowering ferns use the same detail batch as the trees they sit under. */
export function cityPlanter(c:Craft,f:Craft,t:Bed) {
  const {x,z,r,soil,seed,kind,bark}=t;
  const market=kind==='market',royal=kind==='royal',field=kind==='fruit';
  const rich=market||royal;
  const sides=market?12:8,step=tau/sides,phase=seed*2.39996+.357;
  const p=(a:number,d:number,y:number):Point=>[x+r*d*Math.sin(a),y,z+r*d*Math.cos(a)];
  const course=(batch:Craft,a:number,b:number,y:number,d:number,h:number,e:number,color:string,k=STONE)=>{
    batch.panel(color,k,p(a,d,y),p(b,d,y),p(b,e,h),p(a,e,h));
  };
  const stone=royal?(seed%3===2?'#9b4456':'#2a4462'):market?'#576478':kind==='street'?'#846049':'#b36346';
  const lip=royal?'#d79748':market?'#dfc3a4':'#eab887';
  const base=soil-.12;
  const wall=(y:number)=>.819+.107*(y+.032)/(base+.032);
  for(let i=0;i<sides;i++){
    const a=phase+i*step,b=a+step;
    const top=field?.749:.95;
    c.panel(i%3===0?'#563727':'#69432f',0,[x,soil,z],p(a,top,soil),p(b,top,soil));
    if(field){
      course(c,a,b,.004,.99,soil,top,'#826340',0);
      continue;
    }
    // Dark footing, splayed wall and a recessed lip. The wall continues
    // through every break in the cap and hides the paving edge.
    course(c,a,b,-.032,.819,base,.926,stone);
    course(c,a,b,base,.926,soil,top,grout);
    course(f,a,b,.014,.901,.126,wall(.126)-.002,royal?gold:'#735645');
    const t0=a+.017,t1=b-.017,notch=(i+seed)%7===2;
    const h=soil+(notch?.021:rich?.121:.089)+.008*Math.sin(phase+i*5.41);
    const outer=notch?.947:1,inside=notch?.776:.729;
    const face=notch?bronze:i%3===0?'#af815b':lip;
    course(f,t0,t1,soil-.044,.939,h,outer,face);
    course(f,t0,t1,h,outer,h,inside,notch?bronze:lip);
    course(f,t1,t0,soil,inside,h,inside,'#885735');
    for(const end of [t0,t1]) {
      const v=p(end,inside,soil),w=p(end,.939,soil-.044),q=p(end,outer,h),s=p(end,inside,h);
      if(end===t0)f.panel(bronze,0,w,v,s,q);
      else f.panel(bronze,0,v,w,q,s);
    }
    if(rich){
      // A warm forged strap against the cold stone and a repeated lozenge.
      course(f,a,b,base-.052,.934,base-.012,wall(base-.012)-.002,royal?gold:bronze,0);
      const mid=(a+b)*.5;
      if(i%2===0){
        const pin=(dy:number,turn:number,rise=0)=>p(mid+turn,
          wall(base-dy)*Math.cos(step/2)/Math.cos(turn)+rise,base-dy);
        const center=pin(.221,0,.048);
        const studs=[pin(.132,0),pin(.221,.096),pin(.306,0),pin(.221,-.096)];
        for(let j=0;j<4;j++)f.panel(j%2?gold:'#d28b3e',0,studs[j],center,studs[(j+1)%4]);
      }
    }
  }

  const count=rich?5:3;
  for(let i=0;i<count;i++) {
    const a=phase+tau*i/count+.183*Math.cos(seed+i*4.5),span=.706+.021*Math.sin(i*3.7);
    f.panel('#3e3228',0,p(a-.28,.28,soil+.004),p(a-.17,span,soil+.004),
      p(a+.05,span+.027,soil+.004),p(a+.23,.34,soil+.004));
    f.plant(root,bark,WOOD,x,soil,z,.132*r,Math.min(.304,.34*r),r*span,a);
  }
  const gravel=rich?10:c.compact?4:6;
  for(let i=0;i<gravel;i++) {
    const a=phase+2.4*i+.59,d=.591+.053*Math.cos(2.71*i),width=.047+.023*Math.sin(i*4.1);
    const peak=p(a+.012,d,soil+width*r*.929);
    const u=p(a-.117,d-.031,soil-.007),v=p(a+.086,d-.05,soil-.007),w=p(a+.025,d+.095,soil-.007);
    const hue=stones[(i+seed)%stones.length];
    f.panel(hue,STONE,u,w,peak);
    f.panel(hue,STONE,w,v,peak);
    f.panel(hue,STONE,v,u,peak);
  }

  // Stagger the fronds and small flowers instead of encircling the tree
  // with a continuous hedge. Taller stalks sit in the gaps between roots.
  const tufts=royal?7:market?6:field?3:4;
  const size=market?.29:Math.min(.493,r*.423);
  for(let j=0;j<tufts;j++) {
    const a=phase+j*2.4+.53*Math.cos(seed+j*.73);
    const h=size*(.79+.153*Math.cos(a*3.11));
    const [u,,v]=p(a,.54+.029*Math.sin(a*4),soil);
    for(const sign of [-1,1]){
      f.plant(blade,leaves[(j+seed+(sign>0?1:0))%4],LEAF,u,soil,v,r*.076,h*.76,r*.312,a+sign*.84);
      if(sign>0||rich)f.plant(fern,leaves[(j+seed+(sign>0?2:3))%4],LEAF,
        u,soil,v,r*.123,h,r*.278,a+sign*.397);
    }
  }
  const flowers=royal?(c.compact?6:9):market?(c.compact?5:8):kind==='spring'?(c.compact?3:5):3;
  for(let i=0;i<flowers;i++){
    const a=phase+i*2.4+.65+.22*Math.cos(3*i+seed);
    const [u,,v]=p(a,.59,soil);
    const h=size*(.881+.107*Math.cos(3*a+seed));
    const w=Math.min(.12,r*.105),y=soil+h;
    const [sx,,sz]=p(a+.163,.528,soil);
    f.panel('#509443',LEAF,[sx-.012,soil-.019,sz],[u,y,v],[sx+.012,soil-.019,sz+.011]);
    f.plant(bloom,(royal?gems:petals)[(seed+i)%4],LEAF,u,y,v,w,w*.69,w,a);
    f.plant(pollen,'#ffd86b',LEAF,u,y-.005,v,w,w,w,a);
  }
}
