import { Craft, LAMP, WOOD, type Point } from './marketCraft';
import { circle, fireflies, ivory, lantern, tau, type ScenicPlan } from './farScenery';
import { WATER_LEVEL } from './waterSurface';
import { islandPlum } from './painterly/islandTrees';
import { silkCherry } from './painterly/silkCherry';
import { paintPagoda } from './silkPagoda';
import { PAGODA_OFFSET } from '../graph/outerRanges';
export { redSails } from './redSails';

const ink='#382647';
const caps=['#8246ac','#df4d66','#1b9da9','#ef7845'];
const fringes=['#ffc5ff','#ffc373','#99ffeb','#ffe69e'];

function mushroom(c:Craft,x:number,y:number,z:number,h:number,index:number){
  const r=.36*h,cap=caps[index%4],edge=fringes[index%4],n=c.compact?11:17;
  const point=(i:number,level:number,w:number):Point=>{
    const a=tau*i/n,b=.042*Math.sin(4*a+index)+.021*Math.sin(3*a);
    return [x+r*w*Math.sin(a),y+h*(level+b*w),z+r*w*Math.cos(a)];
  };
  const ring=(i:number,layer:number)=>{
    const [level,w]=[[.53,.12],[.62,.57],[.6,1],[.65,1.02],[.86,.84],[.98,.39],[1,0]][layer];
    return point(i,level,w);
  };
  for(let j=0;j<n;j++){
    for(let l=0;l<6;l++){
      const shade=l===2?edge:l<2?(j%2?'#e4b2dd':'#c17eac'):l===5?fringes[index%4]:cap;
      if(l===5)c.panel(shade,0,ring(j,l),ring(j+1,l),ring(j,6));
      else c.panel(shade,l===2?LAMP:0,ring(j,l),ring(j+1,l),ring(j+1,l+1),ring(j,l+1));
    }
    c.beam(edge,ring(j,0),ring(j,1),.043*r,LAMP);
    c.beam(edge,ring(j,1),ring(j,2),.032*r,LAMP);
    if(j%3!==0) c.jewel(edge,...point(j,.788,.922),r*.071,r*.059,r*.066,LAMP);
    if(j%3===0&&h>5){
      const tip=ring(j,2);
      const end:Point=[tip[0],tip[1]-.123*h*(1+.4*Math.sin(j)),tip[2]];
      c.beam('#ffdaac',tip,end,.034);
      c.jewel(edge,...end,.105,.23,.105,LAMP);
    }
  }
  c.taper('#eedbbc',x,y+.26*h,z,.106*h,.68*h);
  c.taper('#ba86b3',x,y+.38*h,z,.114*h,.1*h);
  for(let j=0;j<5;j++)c.beam('#cdacb1',[x,y+h*.22,z],circle(x,y-.096,z,.164*h,j*tau/5),.05*h);
}

export function mushroomForest(plan:ScenicPlan) {
  const sites=[[-6,1,9],[8,-2,13],[-7,-8,15],[6,-11,8],[-4,-17,9],[3,-23,16],
    [-13,-19,12],[14,-14,11],[-13,-2,6],[-15,13,14],[18,-26,17],[-6,-31,12],[19,7,10]];
  for(const [i,[x,z,h]] of sites.entries()){
    const y=plan.foot(x,z,.146*h,h,[.48*h,.392*h]);
    plan.paint.push(({fixed:c})=>{
      mushroom(c,x,y,z,h,i);
      for(let j=0;j<3;j++){
        const a=i*1.57+j*2,u=x+h*.176*Math.sin(a),v=z+h*.176*Math.cos(a);
        const b=plan.ground(u,v);
        c.taper(ivory,u,b+.29,v,.128,.7);
        c.jewel(caps[(i+j)%4],u,b+.74,v,.45,.35,.45,LAMP);
        for(let k=0;k<5;k++){
          const t=a+k*1.67;
          const corner=circle(u,b+.25,v,.27,t);
          c.panel(k%2?'#2a7a5e':'#53bb9a',0,[u,b-.04,v],corner,circle(u,b+.9,v,.55,t+.44),circle(u,b+.25,v,.27,t+.74));
        }
      }
    });
  }
  plan.paint.push(scene=>fireflies(scene,'#ffec65',3.37,-10));
}

// Each ornamental plum grows from a forked trunk toward the light over
// the sea. Petals at the base follow the actual triangles under the tree.
function floweringPlum(plan:ScenicPlan,x:number,z:number,phase:number,size:number) {
  const y=plan.foot(x,z,.91*size,8.8*size,[3.8*size,4.08*size]);
  plan.paint.push(({fixed:c})=>{
    const origin:Point=[x,y-.3,z];
    const joint=circle(x,y+2.5*size,z,.34*size,phase);
    const plum=islandPlum(c,origin,joint,size);
    const colors=['#b94369','#ed6085','#ff8d9b','#ffafbf','#ffe2ce'];
    const bloom=[0,1,2,1,3,2,4];
    for(let i=0;i<7;i++){
      const a=phase+i*2.39996;
      const t=(i+1)/7,h=(4.35+t*2.5)*size;
      const bend=circle(x,y+.69*h,z,(1.42-t*.88)*size,a);
      const tip=circle(x,y+h,z,(3.17-2.52*t*t)*size,a+.32);
      plum.spray(bend,tip,a,colors[bloom[i]]);
      const [u,b,v]=tip;
      for(let j=0;j<(c.compact?9:28);j++){
        const r=1.32+.44*Math.sin(j*4);
        const [px,py,pz]=circle(u,b+size*Math.sin(j*2.22),v,r*size,a+2.4*j);
        c.panel(colors[j%4+1],0,[px-.24,py,pz],[px,py+.23,pz+.15],[px+.14,py,pz-.13],[px,py-.25,pz-.08]);
        if(j%2===0){
          const [gx,,gz]=circle(x,0,z,2*r*size,a*1.57+j);
          const gy=plan.ground(gx,gz)+.036;
          c.panel(colors[1+j%3],0,[gx-.12,gy,gz],[gx+.14,gy,gz-.05],[gx+.03,gy,gz+.17]);
        }
      }
    }
    plum.finish();
  });
}

export function pagoda(plan:ScenicPlan) {
  const z=-PAGODA_OFFSET,y=plan.foot(0,z,8.9,35,[3.3,10.4]);
  for(const [x,v,a,size] of [[-12,-7,2,.97],[11,-12,4,1.11],[-9,-21,1,1.28],
    [12,-30,3,1.41],[16,-42,5,1.03],[-16,-39,6,1.47]])silkCherry(plan,x,v,a,size);
  paintPagoda(plan,z,y);
}

function lotus(c:Craft,x:number,y:number,z:number,r:number,angle:number,pink:boolean){
  for(let j=0;j<12;j++) {
    const inner=j>=7, a=angle+j*(inner?tau/5:tau/7);
    const h=inner?1.13:.68,d=inner?.61:1;
    const petal=(amp:number,up:number,turn=0)=>circle(x,y+up*r,z,r*amp,a+turn);
    const base=petal(.1,0),mid=petal(d*.69,h*.36),tip=petal(d,h);
    for(const side of [-1,1]){
      const rim=petal(.6*d,h*.66,.56*side);
      c.panel(pink?'#ed66a0':'#ffc6ac',0,base,rim,mid);
      c.panel(pink?'#ffd1df':'#fffae6',0,mid,rim,tip);
    }
  }
  c.jewel('#ffdb64',x,y+.48*r,z,.31*r,.52*r,.3*r,LAMP);
}

export function lotusBay(plan:ScenicPlan){
  const water=WATER_LEVEL-plan.site.y;
  const bloomZ=-16.6;
  plan.foot(0,bloomZ,2.68,water-plan.ground(0,bloomZ)+3.37);
  floweringPlum(plan,-11.8,1.8,.59,1.04);
  floweringPlum(plan,10.5,.1,1.8,.85);
  plan.paint.push(scene=>{
    const c=scene.fixed;
    for(let j=0;j<(c.compact?99:187);j++){
      const a=j*2.39996, r=Math.sqrt(j+4)*2.88;
      const x=r*Math.cos(a),z=-18+.71*r*Math.sin(a),s=.52+.95*Math.cos(j*2.86)**2;
      if(plan.ground(x,z)>water-.14 || Math.hypot(x,z-bloomZ)<3.5)continue;
      const h=water+.105+.057*Math.cos(3.24*j);
      for(let i=0;i<10;i++){
        const edge=(n:number)=>circle(x,h+.04,z,s,n*.586+a);
        c.panel(i%3?'#328661':'#449659',0,[x,h,z],edge(i),edge(i+1));
      }
      if(j%4===0||j<9)lotus(c,x,h+.05,z,s*.81,a,j%3!==0);
    }
    const petals=new Craft(c.compact);
    lotus(petals,0,0,0,3.18,-.42,true);
    const bloom=scene.part(petals,'莲花');
    scene.animate(t=>{bloom.position.set(0,water+.1+.034*Math.sin(t*1.1),bloomZ);bloom.rotation.y=.07*Math.sin(t*.38);});
    for(let i=0;i<9;i++){
      const x=Math.sin(i*2.4)*(7+1.62*i),z=-24+Math.cos(i*2.4)*7;
      c.column(ink,x,water+.12,z,.59,.16,WOOD);
      lantern(c,x,water+.69,z,.43);
    }
    fireflies(scene,'#ffd884',2.34,-19);
  });
}
