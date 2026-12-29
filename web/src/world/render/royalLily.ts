import * as THREE from 'three';
import { CANOPY, LEAF, type Craft } from './marketCraft';
import { lathe, tau } from './royalCraft';

const foliage=['#267557','#408448','#29856b','#519941','#70a535','#9ebb46'];
const blooms=[
  ['#d9346a','#ff8493','#ffe2aa'], ['#8654c5','#cf9ffa','#ffdfbd'],
  ['#ef7536','#ffbf53','#fff0bc'], ['#c83680','#f877c1','#ffe7de'],
  ['#4876bf','#95cafa','#fff7cf'],
];

// A broad, rolled blade, pinched at both ends. The three tracks share
// their centre vein so the packed normals follow its bend through the light.
type Section=readonly [reach:number, rise:number, width:number, fold:number, twist:number];
function blade(rows:Section[], tip:number) {
  const points=[0,0,0], triangles=[0,1,2,0,2,3];
  for(const [i,[z,y,w,fold,twist]] of rows.entries()){
    const b=points.length/3;
    points.push(-w,y-fold-twist,z, 0,y,z+.018, w,y-fold+twist,z);
    if(i>0)for(let k=b;k<=b+1;k++)triangles.push(k-3,k,k+1,k-3,k+1,k-2);
  }
  const end=points.length/3;
  points.push(.09,tip,1);
  triangles.push(end-3,end,end-2,end-2,end,end-1);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setIndex(triangles);
  g.computeVertexNormals();
  return g;
}

// Only CPU templates. Craft.plant bakes them into the conservatory's
// existing close-detail batch, including the normal transform per leaf.
function lilyForms(compact:boolean) {
  const leaf:Section[]=[[.28,.78,.65,.26,.077],[.62,1,1,.34,-.08]];
  if(!compact)leaf.push([.84,.69,.71,.19,-.1]);
  const petal:Section[]=[[.57,.38,.97,-.2,.079]];
  if(!compact)petal.push([.82,.94,.77,-.05,-.044]);
  return {
    outer:blade(leaf,.21),
    inner:blade([[.34,.63,.71,.23,-.05],[.72,1,1,.17,.08]],.84),
    petal:blade(petal,.87),
    heart:blade([[.59,.69,1,-.12,.06]],1),
  };
}
const forms=new Map<boolean,ReturnType<typeof lilyForms>>();

export function crownLily(f:Craft,x:number,z:number,side:number,i:number) {
  let g=forms.get(f.compact);
  if(!g)forms.set(f.compact,g=lilyForms(f.compact));
  const t=i*2.39996+side*.72, phase=Math.sin(t);
  const outer=f.compact?6:8, inner=f.compact?4:5;
  // Older leaves roll down towards the edge of the planter. Keep the
  // upright fans behind the flower so its face opens onto the centre aisle.
  for(let j=0;j<outer;j++){
    const a=t+j*tau/outer, r=1.021+.097*Math.sin(3*a+t);
    f.plant(g.outer,foliage[(j+i+8)%4],CANOPY,x,1.464,z,
      .306+.036*Math.cos(t-j),.268+.053*Math.sin(t+j),r,a);
  }
  for(let j=0;j<inner;j++){
    const a=t+.73+j*tau/inner;
    const h=.421+.101*side*Math.cos(a)+.037*Math.sin(j+t);
    f.plant(g.inner,foliage[2+(j+i+8)%4],LEAF,x,1.47,z,.215,h,.64+.096*Math.sin(a+t),a);
  }

  const u=x+phase*.164, v=z-side*(.48+.071*Math.cos(t));
  const y=1.803+.034*phase;
  const [base,rim,heart]=blooms[(i+12+side)%blooms.length];
  lathe(f,u,v,f.compact?4:5,[[.037,1.471],[.043,y-.086],[.123,y+.016]],'#609138');
  const count=f.compact?6:8;
  for(let j=0;j<count;j++){
    const a=t+j*tau/count, back=.5+.5*side*Math.cos(a);
    f.plant(g.petal,j%2?rim:base,0,u,y,v,.136,.074+.195*back,.337+.047*Math.sin(j*2+t),a);
  }
  for(let j=0;j<4;j++){
    const a=t+.39+j*tau/4;
    f.plant(g.heart,j%2?heart:rim,0,u,y+.007,v,.091,.144+.061*side*Math.cos(a),.188,a);
    f.plant(g.heart,'#ffba30',0,u,y+.013,v,.037,.198+.038*Math.sin(a),.064,a+.6);
  }
}
