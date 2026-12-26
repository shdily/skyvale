import type { CourtBuilder } from './painterly/windStone';
import { FLOWER_BEDS, SIDES } from './highCastleLayout';

type Point=readonly [number,number,number];
const earth='#445033', copper='#db9853', leaf=['#3d8856','#57953d','#6eab32','#9fbe3f'];
const petals=['#fd5968','#ff9aab','#fff7ce','#917dff','#ffcf52'];
const tau=2*Math.PI;

// A bloom is tilted out over the leaves, facing the processional path. The
// radial faces share the same coordinates at the heart to avoid cut-outs.
function bloom(a:CourtBuilder,x:number,y:number,z:number,angle:number,r:number,tint:string){
  const sn=Math.sin(angle),cs=Math.cos(angle);
  const point=(t:number,d:number,h:number):Point=>{
    const u=r*d*Math.cos(t), v=r*d*Math.sin(t), w=r*h;
    return [x+cs*u+sn*(.73*w-.68*v),y+.73*v+.68*w,z-sn*u+cs*(.73*w-.68*v)];
  };
  for(let j=0;j<5;j++) {
    const t=tau*j/5+angle;
    a.quad(point(t,.07,0),point(t-.61,.69,.24),point(t,1,.48),point(t+.61,.69,.24),tint,2);
  }
  a.quad(point(0,.38,.21),point(tau*.25,.38,.21),point(tau*.5,.38,.21),point(tau*.75,.38,.21),'#ffcb37',6);
}

export function gardenBeds(a:CourtBuilder,compact:boolean) {
  for(const sign of SIDES)for(const [id,bed] of FLOWER_BEDS.entries()) {
    const {z,width,depth}=bed;
    const w=width/2,d=depth/2,x=sign*bed.x;
    // Four courses of glazed indigo stone with a brighter coping.
    const frame=(y:number,r:number):Point[]=>[
      [x-w*r,y,z+d*r],[x+w*r,y,z+d*r],[x+w*r,y,z-d*r],[x-w*r,y,z-d*r],
    ];
    const low=frame(-.17,.92),tile=frame(.52,.92),lip=frame(.565,1),cap=frame(.706,1),soil=frame(.704,.81);
    for(let k=0;k<4;k++) {
      const n=(k+1)%4;
      a.quad(low[k],low[n],tile[n],tile[k],'#32597b',2);
      a.quad(tile[k],tile[n],lip[n],lip[k],copper,2);
      a.quad(lip[k],lip[n],cap[n],cap[k],'#f4d59d',2);
      a.quad(cap[k],cap[n],soil[n],soil[k],'#ffebc5',2);
    }
    a.quad(soil[0],soil[1],soil[2],soil[3],earth,4);
    const count=Math.round(depth*(compact?1.84:2.46));
    for(let j=0;j<count;j++) {
      const theta=2.4*j+id*1.7, f=j%2?1:-1;
      const q=x+f*.247,v=z+(j/(count-1)-.5)*(depth-1.09);
      const h=.49+.18*Math.sin(theta);
      // Low, irregular mounds and blades with wind displacement at the tips.
      a.lathe(q,.68,v,[[.48,-.05],[.45,h*.61],[.012,h]],leaf[(j+id)%4],4,5,theta,.17);
      const stem:Point=[q-.12,.85,v-.17], tip:Point=[q+.32*Math.sin(theta),1.54,v+.41*Math.cos(theta)];
      a.quad(stem,[q+.27,.86,v-.06],tip,tip,leaf[(j+2)%4],9);
      const angle=(sign>0?-1:1)*1.21+.91*Math.sin(theta);
      bloom(a,q-sign*.087,.759+h,v,angle,.315,petals[(j+id)%5]);
      if(!compact)bloom(a,q-sign*.121,.97+h*.54,v-.233,angle-.95,.221,petals[(j+3)%5]);
    }
  }
}
