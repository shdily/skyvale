import * as THREE from 'three';
import { Craft, LAMP, type Point } from './marketCraft';
import { brass, ivory, midnight, tau, type ScenicBatch } from './farScenery';

// Taper from a high forehead and broad throat into a narrow tail stock.
// Each cross-section records axial position, spine height and the two radii.
const stations=[
  [-16,.35,.2,.64],[-15,.39,1.88,2.92],[-12.9,.49,3.39,4.24],
  [-10,.65,4.09,4.6],[-6.7,.85,4.46,4.66],[-2.8,.92,4.31,4.37],
  [1.5,.63,3.64,3.7],[6,.27,2.63,2.83],[10,-.11,1.72,1.79],
  [13,-.26,1.07,1.1],[16,.12,.58,.81],[18,.57,.27,.4],
];
const back=['#1c4675','#266294','#388cb0','#6bd6d4'];
const belly=['#b3eaef','#cae7ff',ivory];
export function skyWhale(scene:ScenicBatch) {
  const c=new Craft(scene.compact),n=scene.compact?16:24;
  const p=(i:number,j:number,s=1):Point=>{
    const [x,y,h,w]=stations[i], a=tau*j/n;
    return [x,y+s*h*Math.cos(a),s*w*Math.sin(a)];
  };
  for(let i=0;i<stations.length-1;i++){
    for(let j=0;j<n;j++){
      const b=Math.min(j+.5,n-j-.5)/n;
      const lip=(i===0?.23:i<4?.26:.29);
      const shade=b>lip?belly[j%3]:back[Math.min(3,Math.floor(12*b))];
      c.panel(shade,0,p(i,j),p(i+1,j),p(i+1,j+1),p(i,j+1));
      if(i<7 && b>.32)c.beam('#65a6b8',p(i,j,1.008),p(i+1,j,1.008),.049,0);
    }
  }
  for(const i of [0,stations.length-1]) for(let j=0;j<n;j++){
    c.panel(i?back[2]:ivory,0,p(i,j),p(i,j+1),p(i,j,0));
  }
  // The flukes and long, swept pectoral fins have a raised ridge on both sides.
  for(const sign of [-1,1]){
    const point=(x:number,y:number,z:number):Point=>[x,y,sign*z];
    const fin=(a:Point,b:Point,t:Point,d:Point,u:Point)=>{
      c.panel('#165384',0,a,b,t);
      c.panel('#53a8c1',0,a,t,d);
      c.panel('#97e6e6',0,a,d,u);
      c.panel('#27618e',0,a,u,b);
      c.beam('#ffc669',b,t,.105,LAMP);
      c.beam('#ffe9ae',t,d,.085,LAMP);
    };
    fin(point(17.85,1.14,2.76),point(14.75,.1,.3),point(20.66,2.23,7.52),
      point(19.49,.64,2.68),point(17.6,.48,0));
    fin(point(-.38,-1.12,7.47),point(-5.38,-.18,3.2),point(5.35,-3.24,12.42),
      point(2.8,-2.1,7.4),point(-1.85,-.43,3.4));
    c.jewel(midnight,...point(-10.69,.65,4.49),.56,.53,.31);
    c.jewel('#ffb450',...point(-10.72,.69,4.71),.33,.34,.19,LAMP);
    c.jewel('#fff6df',...point(-10.85,.79,4.88),.135,.135,.088,LAMP);
    c.beam(midnight,point(-16,.24,.4),point(-14.83,-.06,3),.103,0);
    c.beam(midnight,point(-14.83,-.06,3),point(-12.24,.34,4.36),.1,0);
    for(let i=2;i<stations.length-2;i++){
      const j=(.171+.044*Math.sin(i*1.34))*n*sign;
      const q=p(i,j,1.03);
      c.jewel('#fff2af',...q,.27,.24,.23,LAMP);
      c.beam(brass,q,p(i+1,(.171+.044*Math.sin((i+1)*1.34))*n*sign,1.03),.058,LAMP);
      for(let k=1;k<=4;k++){
        const dot=p(i+k%2,sign*(.055+.02*k)*n,1.02);
        c.jewel('#9effff',...dot,.12,.1,.11,LAMP);
      }
    }
  }
  c.panel('#1c4972',0,[1,3.82,0],[5.7,6.41,0],[6.8,2.19,0]);
  const whale=scene.part(c,'云鲸',false);
  const position=whale.geometry.getAttribute('position') as THREE.BufferAttribute;
  const rest=new Float32Array(position.array);
  position.setUsage(THREE.DynamicDrawUsage);
  whale.geometry.boundingSphere!.radius+=5;
  let lastTime=-1;
  scene.animate((time,playerY)=>{
    const t=time*.27;
    // A rider ascending into the same airspace causes the whale to climb.
    whale.position.set(10*Math.sin(t*.48),Math.max(16,playerY+14)+1.25*Math.sin(t),-49+6*Math.sin(t*.63));
    whale.rotation.set(-.36+.13*Math.sin(t),.31*Math.cos(.6*t),.068*Math.sin(t));
    if(lastTime===time)return;
    lastTime=time;
    // Phase lags from the shoulders to the tail. Keep the face rigid and the
    // trailing tips flexible. The entire moving silhouette is a single draw.
    for(let i=0;i<rest.length;i+=3) {
      const x=rest[i],z=Math.abs(rest[i+2]);
      const flex=Math.max(0,x+6)/26;
      const fin=x<8?Math.max(0,z-4):0;
      position.array[i+1]=rest[i+1]+4.15*flex*flex*Math.sin(1.16*time-.131*x)
        +.27*fin*Math.sin(.72*time-.081*z);
    }
    position.needsUpdate=true;
  });
}
