import { Craft, FABRIC, LAMP, TILE, WOOD, type Point } from './marketCraft';
import { brass, ivory, lantern, type ScenicPlan } from './farScenery';
import { WATER_LEVEL } from './waterSurface';

const lacquer='#9e3229',timber='#502835',blue='#163654';
function sail(c:Craft,x:number,base:number,width:number,rise:number,side:number,red:boolean) {
  const pole:Point=[x,base+rise+1.23,0];
  c.column(timber,x,(pole[1]+2)*.5,0,.14,pole[1]-2,WOOD);
  c.jewel(brass,...pole,.23,.46,.23);
  c.pennant('#f94724',[x,pole[1]-.26,0],[x,pole[1]-1.11,0],[x-3.5,pole[1]-.63,.43]);
  // The broad leech is swept towards the stern. Each batten rides the same
  // bow as the cloth, including the highlights along its tensioned edges.
  const sheet=(i:number,j:number):Point=>{
    const u=i/4,t=j/7;
    const a=width*(-.67+.13*t+.32*t**4+u*(.98-.18*t));
    return [x+a,base+t*rise+u*(.73+2.13*t)-1.7*t*t,
      side*(.2+.57*Math.sin(Math.PI*u))+.14*a];
  };
  const hues=red?['#c22624','#ff4825','#ff6434']:['#d66a2a','#ffa143','#ffcd79'];
  for(let j=0;j<=7;j++){
    for(let i=0;i<4;i++){
      const a=sheet(i,j),b=sheet(i+1,j);
      if(j<7) {
        const d=sheet(i+1,j+1),e=sheet(i,j+1);
        c.panel(hues[(i+j)%3],FABRIC,a,b,d,e);
        if(i===0 || i===3)c.beam(ivory,i===0?a:b,i===0?e:d,.078,0);
      }
      c.beam(j===7 || j===0?brass:timber,a,b,.084);
    }
  }
  for(const sign of [-1,1])c.beam(timber,pole,[x+sign*width*.54,2.42,sign*1.4],.044);
}

function junk(compact:boolean,red:boolean){
  const c=new Craft(compact);
  const rib=(i:number,side:number,k:number):Point=>{
    const t=(i-6)/6;
    const curve=t**4;
    return [(10.26+k*.54)*t,-1.2+k*1.19+curve*2.37,side*(1.13+k*.73)*(1-.96*t*t)];
  };
  for(let i=0;i<12;i++){
    c.panel('#b25f37',WOOD,rib(i,-1,3),rib(i+1,-1,3),rib(i+1,1,3),rib(i,1,3));
    for(const side of [-1,1]){
      for(let k=0;k<3;k++)c.panel([timber,blue,lacquer][k],WOOD,rib(i,side,k),rib(i+1,side,k),rib(i+1,side,k+1),rib(i,side,k+1));
      for(let j=2;j<=3;j++) c.beam(brass,rib(i,side,j),rib(i+1,side,j),.13,0);
      const up=(i:number):Point=>{const [x,y,z]=rib(i,side,3);return [x,y+.81,z];};
      c.beam(timber,rib(i,side,3),up(i),.105);
      c.beam(timber,up(i),up(i+1),.117);
      if(i>1&&i<11&&i%2===0){
        const [x,y,z]=rib(i,side,3);
        lantern(c,x,y+.22,z+side*.11,.28);
      }
    }
  }
  c.box(lacquer,-6.6,3.54,0,4.6,2.55,3.6,WOOD);
  for(const side of [-1,1]){
    for(let i=0;i<4;i++)c.box('#ffbb65',-8.2+i,3.73,side*1.82,.71,1.04,.12,LAMP);
    c.box(blue,-6.6,5,side*1.07,5.84,.26,2.62,TILE,0,0,.33*side);
    c.beam(brass,[-9.6,4.62,side*2.28],[-3.64,4.62,side*2.28],.14,0);
  }
  sail(c,-6.1,6.1,6.16,7.77,-1,!red);
  sail(c,1.1,5.02,9.32,12.88,1,red);
  sail(c,7.56,4.81,5.3,8.5,1,red);
  c.beam(timber,[9,3.65,0],[15.5,6.41,0],.26);
  c.beam(timber,[15.5,6.41,0],[7.56,14.26,0],.059);
  c.pennant(ivory,[14.51,6.52,0],[8.69,12.32,.22],[9.02,6.08,.54]);
  return c;
}

export function redSails(plan:ScenicPlan) {
  const sea=WATER_LEVEL-plan.site.y;
  for(const [i,[x,z,yaw,size]] of [[-2,-34,.34,1.23],[33,-58,-.65,.82],[-31,-70,-.3,.72]].entries()){
    for(let j=-2;j<=2;j++){
      const u=x+j*4.79*Math.cos(yaw)*size,v=z-j*4.79*Math.sin(yaw)*size;
      plan.foot(u,v,(j%2===0&&j!==0?2.67:3.58)*size,sea-plan.ground(u,v)+19.6*size);
    }
    plan.paint.push(scene=>{
      const boat=scene.part(junk(scene.compact,i!==1),'赤帆船');
      boat.scale.setScalar(size);
      boat.rotation.order='YXZ';
      scene.animate(t=>{
        const phase=t*.73+2*i;
        boat.position.set(x,sea+.07*Math.sin(phase),z);
        boat.rotation.set(.018*Math.sin(phase),yaw,.009*Math.cos(phase));
      });
    });
  }
  for(const s of [-1,1]) for(let i=0;i<3;i++){
    const x=s*(5.15+.53*i),z=-5-i*2.73,y=plan.foot(x,z,.42,2.8);
    if(i>0)plan.rail(x-.265*s,z+1.365,.31,1.38,1.65);
    plan.paint.push(({fixed:c})=>{
      c.column(timber,x,y+.56,z,.29,2.23,WOOD);
      for(let j=0;j<3;j++)c.column(brass,x,y+1.35-.1*j,z,.32,.072);
      if(i===0)lantern(c,x,y+2.09,z,.43);
      if(i>0){
        const u=x-s*.53,v=z+2.73;
        for(const off of [1.08,.7])c.beam('#ca9559',[x,y+off,z],[u,plan.ground(u,v)+off,v],.094);
      }
    });
  }
}
