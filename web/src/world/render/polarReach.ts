import { CylinderGeometry } from 'three';
import { OBSERVATORY_OFFSET } from '../graph/outerRanges';
import { Craft, LAMP, STONE, TILE, type Point } from './marketCraft';
import { islandFir } from './painterly/islandTrees';
import { brass, circle, fireflies, ivory, litGold, midnight, pi, tau, type ScenicPlan } from './farScenery';
import { addGlacier, type IceSpire } from './glacierIce';
import { skyWhale } from './skyWhale';

const spark='#8cf2ff';

function evergreens(plan:ScenicPlan,sites:number[][]) {
  for(const [i,[x,z,h]] of sites.entries()){
    const y=plan.foot(x,z,.054*h,h+1,[.16*h,.28*h]);
    plan.paint.push(({fixed:c})=>islandFir(c,x,y,z,h,i*1.36,(a,b)=>plan.ground(a,b),plan.site.id!=='snow-lanterns'));
  }
}

// A snow cap, rolled copper lip and amber glass taper into a three-sided
// ice drop. Share the rounded upper glass across all eighteen lanterns.
function snowLantern(c:Craft,glass:CylinderGeometry,x:number,y:number,z:number,gold:boolean,turn:number){
  const r=gold?.33:.47;
  const ring=(width:number,height:number)=>Array.from({length:6},(_,i)=>
    circle(x,y+r*height,z,r*width,turn+i*pi/3));
  // Reuse the cylinder's Float32 rim when cutting the adjacent panels.
  // Recomputing these corners in doubles can leave a one-ULP crack.
  const p=glass.attributes.position,co=r*Math.cos(turn),si=r*Math.sin(turn),h=y+.19*r;
  const rim=(row:number)=>Array.from({length:6},(_,i):Point=>{
    const j=i+row*(glass.parameters.radialSegments+1),u=p.getX(j),v=p.getZ(j);
    return [co*u+si*v+x,r*p.getY(j)+h,co*v-si*u+z];
  });
  const roof:Point=[x,y+1.16*r,z], tip:Point=[x,y-2.03*r,z];
  const eave=ring(.96,.76),neck=rim(0),belly=rim(1);
  const heel=ring(.52,-.82),bead=ring(.19,-1.17);
  c.plant(glass,gold?'#ffdf82':'#ff9754',LAMP,x,h,z,r,r,r,turn);
  for(let i=0;i<6;i++){
    const j=(i+1)%6;
    c.panel(i%3===0?'#b5d9ef':i%3===1?'#eefbff':'#d4ecfa',0,eave[i],eave[j],roof);
    c.panel(i%2?'#925336':'#d88941',0,neck[i],neck[j],eave[j],eave[i]);
    const shade=gold?(i%2?litGold:'#ffad39'):(i%2?'#ff7039':'#e64a2a');
    c.panel(shade,LAMP,heel[i],heel[j],belly[j],belly[i]);
  }
  // Each pair of glass panes terminates in one brass tooth. The icicle
  // shares its edge with the socket instead of intersecting a solid cap.
  for(let i=0;i<6;i+=2){
    const k=(i+2)%6;
    c.panel('#774437',0,bead[i],heel[i+1],heel[i]);
    c.panel(brass,0,bead[i],bead[k],heel[i+1]);
    c.panel('#aa5929',0,bead[k],heel[k],heel[i+1]);
    c.panel(i===0?'#ffedb4':i===2?'#79bdde':'#d2faff',0,tip,bead[k],bead[i]);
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
    const glass=new CylinderGeometry(.61,.89,.74,6,1,true);
    for(let row=0;row<3;row++){
      const [ax,az]=trees[2*row],[bx,bz]=trees[2*row+1];
      const span=(t:number):Point=>[ax+(bx-ax)*t,8.3+row*.86-9.2*t*(1-t),az+(bz-az)*t];
      for(let i=0;i<16;i++){
        c.beam(midnight,span(i/16),span((i+1)/16),.047);
        if(i%2===0||i<2||i>14)continue;
        const [x,y,z]=span(i/16),len=.54+.3*Math.sin(1.7*i);
        c.beam(brass,[x,y,z],[x,y-len,z],.039);
        snowLantern(c,glass,x,y-len-.34,z,i%4===1,i*.41+row*.73);
      }
    }
    glass.dispose();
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

export function iceArch(plan:ScenicPlan) {
  const z=-15, spires:IceSpire[]=[];
  for(const sign of [-1,1]){
    const x=sign*7.6;
    const y=plan.foot(x,z,3.5,19,[7.14,8.1]);
    spires.push([x,y,z,3.6,18.6,1.7*sign],[x+.48*sign,y,z+1.37,2.23,12.4,4.63*sign]);
    for(const [j,[u,v]] of [[5.3,-3],[7,-26],[14,-19],[21,-28],[14,-6],[11,5]].entries()){
      const h=5+j*1.83,r=1.31+j*.17;
      const b=plan.foot(u*sign,v,r,h+1,[2,r*1.66]);
      spires.push([u*sign,b,v,r,h,sign*r*.83]);
    }
  }
  plan.paint.push(scene=>{
    addGlacier(scene,spires,z);
    const c=scene.fixed;
    c.ring(spark,0,15.4,z+2.13,1.7,0,0,LAMP);
    c.jewel('#137bc2',0,15.4,z+2.2,1.1,2.12,.75,LAMP);
    fireflies(scene,spark,3.4,-15);
  });
}

export function whaleFjord(plan:ScenicPlan) {
  evergreens(plan,[[-12,-2,12],[14,-13,16],[28,-23,21],[-26,-24,14],[-20,10,11],[25,4,14]]);
  const spires:IceSpire[]=[];
  for(const side of [-1,1])for(let i=0;i<3;i++) {
    const x=side*(6.5+2.4*i),z=-9.2-6.2*i,h=4+i*2.7;
    const y=plan.foot(x,z,1.26,h,[1.9,1.62]);
    spires.push([x,y,z,1.22,h,.69*side]);
    plan.paint.push(({fixed:c})=>{
      c.pennant('#1b6588',[x,y+h*.66,z],[x,y+h*.36,z],[x+side*2,y+h*.45,z]);
    });
  }
  plan.paint.push(scene=>addGlacier(scene,spires));
  plan.paint.push(skyWhale);
}
