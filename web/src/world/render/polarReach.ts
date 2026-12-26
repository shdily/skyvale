import { OBSERVATORY_OFFSET } from '../graph/outerRanges';
import { Craft, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { brass, circle, fireflies, ivory, lantern, litGold, midnight, pi, tau, type ScenicPlan } from './farScenery';
import { skyWhale } from './skyWhale';

const snow='#e1f7ff', blue='#3678a4', frost='#97d8ed', spark='#8cf2ff';
const greens=['#10374e','#185464','#247376','#42908b'];
function fir(c:Craft,x:number,y:number,z:number,h:number,phase:number){
  c.column('#563039',x,y+.33*h,z,.026*h,.78*h,WOOD);
  // Long branches curl under the snow. The gaps between the tiers show
  // the shaded green needles below a broken sunlit crust.
  const steps=c.compact?5:7, arms=c.compact?8:11;
  for(let j=0;j<steps;j++){
    const t=j/steps, turn=phase+j*2.41;
    const r=h*(.222-.167*t), base=y+h*(.18+.77*t);
    const reach=h*(.32-.17*t);
    const tip:Point=[x,Math.min(y+h,base+reach),z];
    const rim=(a:number,side:number,cover:boolean):Point=>{
      const b=turn+tau*a/arms;
      const s=r*(side?.69:1.08+.16*Math.cos(3*b+phase))*(cover?1.02:1);
      return circle(x,base+(.1*Math.sin(5*b)+.19*side+(cover?.14:0))*r,z,s,b);
    };
    for(let i=0;i<arms;i++){
      const a=rim(i,0,false),b=rim(i+.5,1,false),d=rim(i+1,0,false);
      const a1=rim(i,0,true),b1=rim(i+.5,1,true),d1=rim(i+1,0,true);
      c.panel(greens[j%3],0,a,b,b1,a1);
      c.panel(greens[1+i%3],0,b,d,d1,b1);
      c.panel(i%4===0?'#acdbed':snow,0,a1,b1,tip);
      c.panel(i%2?'#9cc9e1':'#b6ebf1',0,b1,d1,tip);
      if(!c.compact){
        c.panel(greens[0],0,a,[x,base+.05*r,z],b);
        c.panel(greens[1],0,b,[x,base+.05*r,z],d);
      }
    }
  }
}

function evergreens(plan:ScenicPlan,sites:number[][]) {
  for(const [i,[x,z,h]] of sites.entries()){
    const y=plan.foot(x,z,.054*h,h+1,[.16*h,.28*h]);
    plan.paint.push(({fixed:c})=>fir(c,x,y,z,h,i*1.36));
  }
}

export function snowGrove(plan:ScenicPlan){
  const trees=[[-7,1,14],[7,-3,16],[-9,-12,19],[7,-16,13],[-4,-25,16],[4,-32,24],
    [-14,8,17],[16,7,12],[-14,-5,10],[18,-11,22],[-17,-21,18],[14,-27,16],
    [-21,-7,25],[23,-23,21],[-23,14,23],[-9,-36,24],[15,-39,26]];
  evergreens(plan,trees);
  // Pairs of pine trunks support the festoons, not invisible poles.
  plan.paint.push(scene=>{
    const c=scene.fixed;
    for(let row=0;row<3;row++){
      const [ax,az]=trees[2*row],[bx,bz]=trees[2*row+1];
      const span=(t:number):Point=>[ax+(bx-ax)*t,8.3+row*.86-9.2*t*(1-t),az+(bz-az)*t];
      for(let i=0;i<16;i++){
        c.beam(midnight,span(i/16),span((i+1)/16),.047);
        if(i%2===0||i<2||i>14)continue;
        const [x,y,z]=span(i/16),len=.54+.3*Math.sin(1.7*i);
        c.beam(brass,[x,y,z],[x,y-len,z],.039);
        lantern(c,x,y-len-.34,z,i%4===1?.33:.47,i%4===1?litGold:'#ff7845');
      }
    }
    fireflies(scene,'#ffd474',3,-9);
  });
}

export function observatory(plan:ScenicPlan) {
  const z=-OBSERVATORY_OFFSET,y=plan.foot(0,z,10,31,[12,11.2]);
  evergreens(plan,[[-14,-10,9],[15,-5,13],[-19,-19,16],[17,-22,12]]);
  plan.paint.push(scene=>{
    const c=scene.fixed;
    const radial=(r:number,h:number,a:number)=>circle(0,y+h,z,r,a);
    for(const [i,r] of [10,9.44,8.94,8.48].entries()){
      c.column(i%2?midnight:'#45587d',0,y-.6+i*.68,z,r,1.92,STONE);
      c.column(brass,0,y+.36+i*.68,z,r+.07,.14);
    }
    c.column('#204969',0,y+5.03,z,7.52,5.25,STONE);
    // Copper ribs, midnight glass, inset brass stars and a layered cornice.
    for(let i=0;i<16;i++){
      const a=(i+.5)*pi/8;
      c.box('#2d5677',...radial(7.31,5.1,a),2.67,4.81,.65,STONE,0,a);
      c.box(brass,...radial(7.66,5.04,a),1.7,3.86,.17,0,0,a);
      c.box(midnight,...radial(7.79,5.04,a),1.48,3.63,.14,0,0,a);
      c.box('#40b6c9',...radial(7.92,5.1,a),.94,2.82,.11,LAMP,0,a);
      c.box(midnight,...radial(7.99,5.1,a),.084,3.01,.08,0,0,a);
      for(const h of [4.34,5.68])c.box(brass,...radial(8.01,h,a),1.22,.1,.085,0,0,a);
      c.column(ivory,...radial(7.81,5,a-pi/16),.31,5.16,STONE);
      c.column(brass,...radial(7.81,7.27,a-pi/16),.49,.31);
    }
    for(let j=0;j<3;j++)c.column(j===1?brass:midnight,0,y+7.57+j*.31,z,8.76-.22*j,.32);
    const dome=(i:number,j:number)=>radial(7.88*Math.cos(.217*j),8.32+3.86*Math.sin(.217*j),i*pi/12);
    for(let i=0;i<24;i++)for(let j=0;j<6;j++){
      c.panel(i%2?'#156076':'#21868a',TILE,dome(i,j),dome(i+1,j),dome(i+1,j+1),dome(i,j+1));
      if(i%2===0)c.beam(brass,dome(i,j),dome(i,j+1),.13,0);
    }
    c.column(midnight,0,y+12.32,z,2.77,1.2,STONE);
    c.column(brass,0,y+13,z,3.05,.32);
    const h=y+20.4;
    c.jewel('#ffbd48',0,h,z,2.32,2.32,2.32,LAMP);
    for(let i=0;i<16;i++){
      const a=i*pi/8;
      c.jewel(litGold,2.63*Math.sin(a),h+2.63*Math.cos(a),z,.18,.19,.18,LAMP);
    }
    const arm=new Craft(scene.compact);
    arm.ring(brass,0,0,0,8.56);
    for(let i=0;i<48;i++){
      const a=tau*i/48;
      arm.box(i%4===0?litGold:ivory,8.6*Math.sin(a),8.6*Math.cos(a),0,.15,i%4===0?2.14:1.15,.31,LAMP,-a);
      if(i%12===0)arm.jewel('#5aeafa',9.69*Math.sin(a),9.69*Math.cos(a),0,.54,.54,.54,LAMP);
    }
    const dial=scene.part(arm,'黄道刻度');
    dial.position.set(0,h,z);dial.rotation.x=-.27;
    const globe=new Craft(scene.compact);
    globe.ring('#e08436',0,0,0,7.62,.99,.74);
    globe.ring('#66d9ef',0,0,0,6.26,-.89,-.51,LAMP);
    globe.ring(brass,0,0,0,5.03,.42,-.91);
    globe.beam(brass,[-3,-8,0],[3,8,0],.24,0);
    globe.jewel('#8ffffa',3,8,0,.74,.74,.74,LAMP);
    const orbit=scene.part(globe,'行星仪');
    orbit.position.set(0,h,z);
    scene.animate(t=>{dial.rotation.z=.064*t; orbit.rotation.y=.34*t+.32;});
  });
}

const glacier=['#358ab6','#66badc','#a2e5fa','#5ac4e2','#387caa'];
function prism(c:Craft,x:number,y:number,z:number,r:number,h:number,lean:number){
  // Stagger the shoulders. Adjacent faces share the same vertices so a
  // tapered ice vein can catch the light without a coplanar decal.
  const corner=(i:number,t:number)=>circle(x+lean*t,y+t*h,z,r*(1-.26*t),i*tau/5);
  const cap=(i:number)=>corner(i,.72+.079*Math.sin((i%5)*2.38+x));
  const tip:Point=[x+lean,y+h,z];
  for(let i=0;i<5;i++){
    const a=corner(i,-.21),b=corner(i+1,-.21),d=cap(i+1),e=cap(i);
    const m=corner(i,.25+.14*Math.cos(i+x));
    c.panel(glacier[i],LAMP,a,b,m);
    c.panel(glacier[(i+4)%5],LAMP,b,d,m);
    c.panel(i%2?frost:'#71c9ed',LAMP,m,d,e);
    c.panel(i%2?snow:frost,LAMP,e,d,tip);
  }
}

export function iceArch(plan:ScenicPlan) {
  const z=-15;
  for(const sign of [-1,1]){
    const x=sign*7.6;
    const y=plan.foot(x,z,3.5,19,[7.14,8.1]);
    plan.paint.push(({fixed:c})=>{
      prism(c,x,y,z,3.6,18.6,1.7*sign);
      prism(c,x+.48*sign,y,z+1.37,2.23,12.4,4.63*sign);
    });
    for(const [j,[u,v]] of [[5.3,-3],[7,-26],[14,-19],[21,-28],[14,-6],[11,5]].entries()){
      const h=5+j*1.83,r=1.31+j*.17;
      const b=plan.foot(u*sign,v,r,h+1,[2,r*1.66]);
      plan.paint.push(({fixed:c})=>prism(c,u*sign,b,v,r,h,sign*r*.83));
    }
  }
  plan.paint.push(scene=>{
    const c=scene.fixed;
    const arc=(step:number,face:number):Point=>{
      const a=pi*step/16,b=face*pi/4;
      const radius=6.89+2.03*Math.cos(b)+.47*Math.sin(step*7.71+face*1.17);
      return [radius*Math.cos(a),5.87+1.31*radius*Math.sin(a),z+2.2*Math.sin(b)+.41*Math.cos(step*2.18)];
    };
    for(let i=0;i<16;i++){
      for(let k=0;k<8;k++){
        const corners=[arc(i,k),arc(i+1,k),arc(i+1,(k+1)%8),arc(i,(k+1)%8)];
        const shade=[blue,'#72c3e6',frost,'#4184bb','#7addf3'][k%5];
        c.panel(shade,LAMP,corners[0],corners[1],corners[2]);
        c.panel(k<2?snow:shade,LAMP,corners[2],corners[3],corners[0]);
      }
      if(i>1&&i<15){
        const [x,y,v]=arc(i,3);
        const len=1.26+2.31*(.5+.5*Math.cos(i*2.4));
        prism(c,x,y,v,.25+.16*(i%2),-len,0);
      }
    }
    c.ring(spark,0,15.4,z+2.53,1.7,0,0,LAMP);
    c.jewel('#137bc2',0,15.4,z+2.6,1.1,2.12,.75,LAMP);
    fireflies(scene,spark,3.4,-15);
  });
}

export function whaleFjord(plan:ScenicPlan) {
  evergreens(plan,[[-12,-2,12],[14,-13,16],[28,-23,21],[-26,-24,14],[-20,10,11],[25,4,14]]);
  for(const side of [-1,1])for(let i=0;i<3;i++) {
    const x=side*(6.5+2.4*i),z=-9.2-6.2*i,h=4+i*2.7;
    const y=plan.foot(x,z,1.26,h,[1.9,1.62]);
    plan.paint.push(({fixed:c})=>{
      prism(c,x,y,z,1.22,h,.69*side);
      c.pennant('#1b6588',[x,y+h*.66,z],[x,y+h*.36,z],[x+side*2,y+h*.45,z]);
    });
  }
  plan.paint.push(skyWhale);
}
