import * as THREE from 'three';
import { SKY_ISLANDS, SKY_TREES, type SkyTree } from '../graph/skyCapital';
import { Branches, barkMaterial } from './painterly/branches';
import { createDabs, createCrownDepthMaterial, createCrownMaterial, finishFoliage } from './painterly/crowns';
import { SkyFlowers, skyFlowersMaterial } from './skyCapitalFlowers';

export interface SkyCapitalGardens {
  group: THREE.Group;
  update(dt:number,feet:THREE.Vector3,reduced:boolean):void;
  dispose():void;
}

const palette=(...colors:string[])=>colors.map(c=>new THREE.Color(c));
const seasons={
  spring:palette('#7d3d76','#b55389','#ee88a8','#ffb3ba','#fff1cc'),
  summer:palette('#124f5a','#19755c','#44a648','#89cd45','#e6ef72'),
  autumn:palette('#74213a','#aa252e','#de4321','#fd7b1e','#ffca4e'),
  winter:palette('#23506c','#24738c','#52afba','#9fdae0','#effaf6'),
  ancient:palette('#182f62','#135477','#10947d','#55cf9c','#e2f595'),
};
const water=new THREE.Color('#56eef4');
const orchid=new THREE.Color('#c596ff');
const V=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
const tau=2*Math.PI;

function* growTree(t:SkyTree,wood:Branches,crown:ReturnType<typeof createDabs>,flowers:SkyFlowers,compact:boolean) {
  const {x,y,z,radius:r,crown:R,canopyY:low,island}=t;
  const high=y+t.height, span=high-low;
  const great=t.id==='greatTree',winter=island==='bells',fruit=island==='orchard';
  const spring=island==='garden'||island==='relay';
  const colors=great?seasons.ancient:winter?seasons.winter:fruit?seasons.autumn:
    spring?seasons.spring:seasons.summer;
  const random=crown.random;
  // Keep the skeleton and its contact points identical at both tiers.
  let seed=(x*51673+z*9173)>>>0;
  const shape=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const start=shape()*tau;
  const foot=V(x,y-.38,z),knee=V(x-.18*r,y+.56*r,z+.09*r);
  const bole=wood.limb([foot,knee,V(x+.152*r,low-.4,z-.144*r),
    V(x-.37*r,low+span*.25,z+.35*r),V(x+.18*r,low+span*.77,z)],
    r*.667,r*.12,great?(compact?16:24):(compact?8:11),great?(compact?10:15):(compact?7:9),.127);
  yield;
  // Fluted buttresses enter the deck inside the walkable trunk radius.
  const roots=great?9:5;
  for(let i=0;i<roots;i++){
    const angle=start+tau*i/roots+.099*Math.sin(i*3.45);
    const point=(d:number,h:number,twist:number)=>
      V(x+r*d*Math.cos(angle+twist),y+r*h,z+r*d*Math.sin(angle+twist));
    wood.limb([knee,point(.48,.275,.29),point(.71,.117,-.105),point(.921,-.117,.045)],
      r*.245,r*.046,great?6:3,great?(compact?5:7):5);
  }
  const lobes=great?18:9;
  for(let i=0;i<lobes;i++){
    yield;
    const t=i/(lobes-1),a=start+i*2.399963+.147*shape();
    const dir=V(Math.cos(a),0,Math.sin(a)),side=V(-dir.z,0,dir.x);
    const reach=R*((winter?.605*(1.-t*.89):.623-.446*t*t)+.054*(shape()-.5));
    const tip=V(x,low+span*(.266+.566*t+.065*(shape()-.5)),z).addScaledVector(dir,reach);
    const base=bole.getPoint(.6+.31*t);
    const elbow=base.clone().lerp(tip,.48).addScaledVector(side,.137*R*Math.cos(a*2));
    elbow.y=Math.max(low+r*.45,elbow.y-.063*span);
    const limb=wood.limb([base,elbow,tip],r*(.235-.093*t),r*.035,
      great?(compact?5:8):(compact?3:4),great?(compact?6:8):5);
    if(i%2===0){
      const twig=tip.clone().addScaledVector(side,(i%4?-.148:.148)*R);
      twig.y-=.055*span;
      wood.limb([limb.getPoint(.53),limb.getPoint(.77).addScaledVector(side,(i%4?-.07:.07)*R),twig],
        .116*r,.026*r,great?5:3,great?6:4);
    }
    // Each branch carries a dark, continuous mass plus separately lit
    // outer sprays. A winter shoulder narrows towards the silver tip.
    const cards=great?(compact?88:168):(compact?31:58);
    const spread=R*(winter?.29-.128*t:great?.276:.30);
    for(let j=0;j<cards;j++){
      const core=j<cards*.235,s=random()*tau,h=2*random()-1,d=Math.sqrt(1.-h*h);
      const n=V(Math.sin(s)*d,h,Math.cos(s)*d);
      const scale=spread*(core?.65:.91+.145*random());
      const p=tip.clone().addScaledVector(n,scale);
      p.y-=n.y*scale*(winter?.61:.48);
      const w=spread*(core?.397+.21*random():.15+.142*random())*(compact?1.124:1);
      const tall=w*(core?.718:.829),pad=Math.hypot(w,tall);
      const sway=great?.82:core?.225:.331;
      const rr=Math.hypot(p.x-x,p.z-z);
      const m=Math.min(1,(R-pad-.66*sway-.01)/Math.max(.001,rr));
      p.x=x+m*(p.x-x);p.z=z+m*(p.z-z);
      p.y=THREE.MathUtils.clamp(p.y,low+pad+.06*sway+.01,high-pad-.06*sway-.01);
      const tone=THREE.MathUtils.clamp(.34+.27*t+.31*n.y+.19*random()-(core?.145:0),0,.999)*4;
      const k=Math.floor(tone);
      const colour=colors[k].clone().lerp(colors[k+1],tone-k);
      crown.add(p.x,p.y,p.z,{normal:n,w,h:tall,turn:(random()-.5)*(core?.8:2.28),
        kind:core?2:winter?1:0,inner:.59+.224*n.y,seed:random(),colour,sway});
    }
    if(great||spring){
      // Vary the strand lengths, but keep the tips in the canopy volume.
      for(let k=0;k<(great?(compact?2:3):1);k++){
        const root=limb.getPoint(.70+.142*k);
        const drop=Math.min(root.y-low-.37,(great?2.41:1.09)+random()*(great?5.61:1.46));
        if(drop>.35)flowers.strand(root,drop,a+k*.69,k%2?orchid:water,random(),compact);
      }
    }else if(fruit){
      flowers.fruit(limb.getPoint(.79),low,random());
      flowers.fruit(tip,low,random());
    }
  }
}

/** One district draw each for bark, foliage and petals. No moving objects
 * or texture uploads are needed for the breeze or nocturnal fluorescence. */
export function* assembleSkyCapitalGardens(compact:boolean):Generator<void,SkyCapitalGardens>{
  const group=new THREE.Group();
  group.name='sky-capital-gardens';
  const motion={value:1};
  const bark=barkMaterial(),leaves=createCrownMaterial(0xffffff,true);
  const depth=createCrownDepthMaterial(),petals=skyFlowersMaterial(motion);
  const geometry:THREE.BufferGeometry[]=[];
  let disposed=false,complete=false;
  const dispose=()=>{
    if(disposed)return;
    disposed=true;
    group.clear();
    for(const item of geometry)item.dispose();
    for(const material of [bark,leaves,depth,petals])material.dispose();
  };
  try {
    for(const [index,island] of SKY_ISLANDS.entries()){
      yield;
      const wood=new Branches(new THREE.Color(island.id==='tree'?'#835050':'#a35a3a'));
      const crown=createDabs(718218+index*331),flowers=new SkyFlowers();
      const plant=(g:THREE.BufferGeometry,material:THREE.Material,kind:string)=>{
        geometry.push(g);
        const mesh=new THREE.Mesh(g,material);
        mesh.name='sky-'+island.id+'-'+kind;
        mesh.castShadow=material!==petals;
        mesh.receiveShadow=true;
        if(material===leaves)mesh.customDepthMaterial=depth;
        group.add(mesh);
      };
      for(const tree of SKY_TREES)if(tree.island===island.id){
        yield* growTree(tree,wood,crown,flowers,compact);
      }
      yield;
      plant(wood.build(),bark,'bark');
      yield;
      plant(yield* crown.buildSteps(),leaves,'crowns');
      yield;
      // A separate stream keeps planting positions stable across crown tiers.
      let state=7301+index*1347;
      yield* flowers.plant(island,compact,()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296));
      yield;
      plant(flowers.build(),petals,'flowers');
    }
    complete=true;
    return {group,dispose,update(_dt,_feet,reduced){motion.value=reduced?0:1;}};
  } finally {
    if(!complete)dispose();
  }
}

export function buildSkyCapitalGardens(compact:boolean) {
  return finishFoliage(assembleSkyCapitalGardens(compact));
}
