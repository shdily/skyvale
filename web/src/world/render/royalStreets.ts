import { LAMP, STONE, type Craft, type Point } from './marketCraft';
import { TREES } from './highCastleLayout';
import { gardenBranch, gardenCrown, gardenFir } from './painterly/gardenTrees';
import { BOTH, CITY_LAMPS, CITY_TREES, TREE_SHAPE, type TreeKind } from './royalParcels';
import { amber, chalk, copper, gold, ice, ink, lantern, lathe, oak, polar, rose, sea,
  tau, type Ward } from './royalCraft';

const foliage={
  coral:['#a24260','#ef647c','#ff98a2','#ffd0ab'],
  jade:['#19615b','#22816c','#4eb85f','#b0df55'],
  gold:['#b06036','#d58425','#ffba32','#ffee85'],
  iris:['#513b82','#7858b0','#aa75d0','#f1b6f3'],
  pine:['#184c51','#206356','#398356','#8bc85d'],
};
const flowers=['#f96576','#ffbb26','#f6dcff','#47d4c9'];

// Cloud shoulders and planting lamps stay in their district's existing batches.
function gardenTree({body:c,detail:f,compact}:Ward,x:number,z:number,kind:TreeKind,i:number) {
  const {height,radius:r,reach,crown}=TREE_SHAPE[kind];
  const color=foliage[kind];
  const a=i*2.3996,h=height-.46-.36*Math.sin(a);
  const planterColor=kind==='pine'?sea:i%3===2?rose:ink;
  lathe(c,x,z,6,[[r*.86,-.21],[r,.79],[r,.95],[0,.95]],planterColor,STONE,a);
  lathe(f,x,z,6,[[r+.02,.71],[r+.04,.93],[r,.99]],gold,0,a);
  if(kind==='pine'){
    // Clipped cypresses mark thresholds at a considerably smaller footprint.
    gardenFir(c,x,.88,z,h-.93,1.45,a);
    for(let k=0;k<6;k++){
      const pt=polar(x,1.47+k*.68,z,k<4?1.4:1.24,a+k*1.43);
      f.jewel(k%2===0?amber:ice,...pt,.135,.237,.135,LAMP);
    }
    return;
  }
  gardenBranch(c,oak,[x,.87,z],[x,crown+1.72,z],r*1.12,.53);
  const size=reach*.88, depth=h-crown;
  gardenCrown(c,color[0],x,crown+depth*.34,z,size,depth*.324,size);
  gardenCrown(c,color[2],x-.24,crown+depth*.625,z,size*.83,depth*.39,size*.79);
  for(let j=0;j<5;j++){
    const t=a+j*tau/5,upper=j%2===1;
    const offset=upper?.39:.53,mound=upper?.438:.42;
    const [u,y,v]=polar(x,crown+depth*(upper?.596:.337)+.26*Math.sin(t),z,offset*reach,t);
    const hue=upper?color[2]:color[1];
    gardenCrown(c,hue,u,y,v,mound*reach,depth*(upper?.326:.279),mound*reach);
    if(j%2===0)gardenBranch(c,oak,[x,2.34,z],[u,y,v],.28);
    if(compact&&j%2)continue;
    for(let k=0;k<(compact?2:4);k++){
      // Paired folded leaves catch the light on the exposed side of a bough.
      const turn=t+(k-1.5)*.63;
      const [tx,ty,tz]=polar(u,y+depth*.176+.31*Math.sin(k),v,mound*reach*.76,turn);
      gardenCrown(f,k%2?color[3]:color[2],tx,ty,tz,.61,.42,.67);
    }
  }
  for(let j=0;j<(compact?6:9);j++){
    const [u,y,v]=polar(x,1.16,z,r*.67,j*2.3996+i);
    gardenCrown(f,j%2?'#4b903e':'#76b33d',u,y,v,.44,.31,.42);
    gardenCrown(f,flowers[(j+i)%4],u,y+.28,v,.22,.23,.22);
  }
  if(i%3!==1) {
    const pt=polar(x,crown-.21,z,reach*.52,a);
    f.beam(gold,pt,[pt[0],crown+1.24,pt[2]],.065);
    lantern(f,...pt,.83,kind==='gold'?ice:amber);
  }
}

function streetLight({body:c,detail:f}:Ward,x:number,z:number,index:number){
  lathe(c,x,z,6,[[.49,-.21],[.49,.66],[.24,1.19],[.17,3.74],[.43,4.14]],ink);
  lathe(f,x,z,6,[[.46,.62],[.43,.89]],copper);
  lathe(f,x,z,6,[[.31,3.15],[.31,3.36]],gold);
  lantern(c,x,4.63,z,1.27,index%3?amber:ice);
  for(const s of BOTH) {
    const a=index*.86;
    f.beam(ink,polar(x,4.03,z,s*.31,a),polar(x,4.97,z,s*.48,a),.076);
  }
}

// The garlands touch the caps of two lamp posts. Small triangular pennants
// billow in the wind independently of the much heavier gold-thread cords.
function bunting(c:Craft,i:number,j:number){
  const [x,z]=CITY_LAMPS[i],[u,v]=CITY_LAMPS[j];
  const count=Math.round(Math.hypot(x-u,z-v)/1.63);
  const point=(step:number,off=0):Point=>{
    const t=step/count;
    return [x+(u-x)*t,5.296-.44*Math.sin(Math.PI*t)+off,z+(v-z)*t];
  };
  for(let k=0;k<count;k++){
    c.panel(gold,0,point(k),point(k+1),point(k+1,-.069),point(k,-.069));
    c.pennant([rose,amber,sea,chalk][(k+i+j)%4],point(k+.081),point(k+.918),point(k+.5,-.83));
  }
}

export function cityPlanting(ward:Ward,side:number,north:boolean) {
  const inDistrict=(x:number,z:number)=>Math.sign(x)===side && (z<0)===north;
  // The planters are part of the palace stonework, the trees belong to the
  // botanical batch in the very same local coordinate frame.
  for (const [i,[u,z]] of TREES.entries()) {
    if (inDistrict(side*u,z)) gardenFir(ward.body,side*u,.85,z,4.19+(i%3)*1.36,1.23,i);
  }
  for(const [i,[x,z,kind]] of CITY_TREES.entries())
    if(inDistrict(x,z))gardenTree(ward,x,z,kind,i);
  for(const [i,[x,z]] of CITY_LAMPS.entries())
    if(inDistrict(x,z))streetLight(ward,x,z,i);
  for(const [a,b] of [[0,4],[1,5],[6,8],[7,9],[25,26]])
    if(inDistrict(CITY_LAMPS[a][0],CITY_LAMPS[a][1]))bunting(ward.detail,a,b);
}
