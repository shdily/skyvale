import { Craft, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { brass, circle, fireflies, ivory, lantern, litGold, midnight, pi, tau, type ScenicPlan } from './farScenery';
import { WATER_LEVEL } from './waterSurface';
import { PAGODA_OFFSET } from '../graph/outerRanges';
export { redSails } from './redSails';

const jade='#15746c',wine='#952539',ink='#382647';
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
    c.beam(ink,origin,joint,.71*size);
    const colors=['#b94369','#ed6085','#ff8d9b','#ffafbf','#ffe2ce'];
    for(let i=0;i<7;i++){
      const a=phase+i*2.39996;
      const t=(i+1)/7,h=(4.35+t*2.5)*size;
      const bend=circle(x,y+.69*h,z,(1.42-t*.88)*size,a);
      const tip=circle(x,y+h,z,(3.17-2.52*t*t)*size,a+.32);
      c.beam(ink,joint,bend,.24*size);
      c.beam('#6c3649',bend,tip,.145*size);
      const [u,b,v]=tip;
      for(let k=0;k<5;k++){
        const point=circle(u,b+size*(k*.31-.57),v,(k===4?.23:.8)*size,a+k*2.4);
        c.jewel(colors[Math.min(k,i%2===0?3:4)],...point,1.11*size,.97*size,1.24*size);
      }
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
  });
}

export function pagoda(plan:ScenicPlan) {
  const z=-PAGODA_OFFSET,y=plan.foot(0,z,8.9,35,[3.3,10.4]);
  for(const [x,v,a,size] of [[-12,-7,2,.97],[11,-12,4,1.11],[-9,-21,1,1.28],
    [12,-30,3,1.41],[16,-42,5,1.03],[-16,-39,6,1.47]])floweringPlum(plan,x,v,a,size);
  plan.paint.push(scene=>{
    const c=scene.fixed;
    for(let j=0;j<3;j++) {
      c.column(j===1?ink:'#eee4d6',0,y-.46+j*.67,z,8.9-.43*j,1.32,STONE);
      c.column(brass,0,y+.22+j*.67,z,8.96-.43*j,.16);
    }
    const turn=pi/4;
    for(let level=0;level<5;level++){
      const h=y+1.62+level*5.44, r=6.58-.744*level;
      c.column(wine,0,h+2.08,z,r,4.22,WOOD);
      c.column(midnight,0,h+.06,z,r+.35,.47,TILE);
      c.column(brass,0,h+.3,z,r+.42,.11);
      for(let i=0;i<8;i++){
        const a=i*turn,s=Math.sin(a),v=Math.cos(a);
        const radial=(d:number,u:number,up:number):Point=>[s*d+v*u,h+up,z+v*d-s*u];
        const wall=r*.935;
        const box=(color:string,d:number,u:number,up:number,w:number,b:number,t:number,k=WOOD)=>
          c.box(color,...radial(d,u,up),w,b,t,k,0,a);
        const w=r*.53;
        const entry=i===0 && level===0;
        box('#532239',wall+.08,0,2.04,w+.33,3.48,.26);
        box(entry?'#7d2131':'#ffa951',wall+.23,0,2.08,w,3.05,.11,entry?WOOD:LAMP);
        for(const off of [-.45,0,.45])box(ink,wall+.31,off*w,2,.116,3.15,.1);
        for(const b of [.67,2.94,3.47])box(brass,wall+.37,0,b,w+.27,.098,.116,0);
        if(entry)for(const off of [-.43,.43])c.ring(brass,off,h+2,z+wall+.52,.22);
        const post=r*Math.sin(pi/8);
        c.column('#d42d30',...radial(wall,-post,2.12),.25,4.31,WOOD);
        c.column(brass,...radial(wall,-post,3.56),.34,.42);
        if(!entry) {
          box('#f65136',wall+.62,0,.89,r*.86,.129,.14);
          if(!c.compact || level<2)
            for(const off of [-.34,0,.34])box('#bd3942',wall+.61,off*r,.63,.105,.58,.105);
        }
        // Swept eaves. Sample each face between the corner rafters so that
        // the centre gutter stays low while the tips curl upwards.
        const edge=(j:number,t:number):Point=>{
          const d=(r+3.28-t*(3.95-.07*level))*Math.cos(pi/8);
          const side=j*.5-1;
          return radial(d,side*d*Math.tan(pi/8),3.92+1.33*(1-t)*side**4+2.48*t*t);
        };
        for(let j=0;j<4;j++) {
          c.panel(ink,WOOD,radial(wall,-post+j*post/2,3.62),radial(wall,-post+(j+1)*post/2,3.62),edge(j+1,0),edge(j,0));
          for(let k=0;k<2;k++){
            const p=k*.5;
            c.panel(k?'#153460':'#13526a',TILE,edge(j,p),edge(j+1,p),edge(j+1,p+.5),edge(j,p+.5));
            if(!c.compact||j===0)c.beam(j===0?brass:jade,edge(j,p),edge(j,p+.5),j===0?.16:.068,0);
          }
          c.beam(brass,edge(j,0),edge(j+1,0),.145,0);
        }
        const tip=edge(0,0);
        c.jewel(brass,tip[0],tip[1]+.27,tip[2],.18,.57,.18);
        c.beam(ink,tip,[tip[0],tip[1]-1.18,tip[2]],.048);
        lantern(c,tip[0],tip[1]-1.46,tip[2],.436,'#ff5637');
      }
    }
    const high=y+29.67;
    c.cone('#16485e',0,high,z,3.97,3.88,TILE);
    c.column(ink,0,high+2.41,z,.22,5.65);
    for(let j=0;j<5;j++)c.column(brass,0,high+1.36+j*.47,z,.98-.14*j,.23);
    c.jewel(litGold,0,high+4.74,z,.38,.83,.38,LAMP);
  });
  for(const side of [-1,1]) for(let j=0;j<6;j++){
    const x=side*(6.2-.4*j),v=1-5.88*j;
    const b=plan.foot(x,v,.61,3.98);
    if(j>0)plan.rail(x+.2*side,v+2.94,.275,2.94,1.26);
    plan.paint.push(({fixed:c})=>{
      c.column(ink,x,b+.23,v,.63,.77,STONE);
      c.column('#b9282f',x,b+1.94,v,.142,3.11,WOOD);
      c.column(brass,x,b+2.36,v,.34,.1);
      lantern(c,x,b+2.98,v,.49,'#ff7630');
      c.cone(ink,x,b+3.69,v,.76,.51,TILE);
      if(j>0) {
        const previous=x+.4*side,w=v+5.88;
        const h=plan.ground(previous,w);
        for(const offset of [.49,1.18])c.beam(wine,[x,b+offset,v],[previous,h+offset,w],.16);
        for(let i=1;i<6;i++){
          const u=x+.4*side*.1667*i, t=v+.98*i;
          c.box('#e04d37',u,b+.81,t,.12,.64,.12,WOOD);
        }
      }
    });
  }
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
