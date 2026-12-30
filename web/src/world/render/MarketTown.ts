import { springQuarter, silkLight } from './townSpring';
import { rooftopTrade } from './townTrades';
import { press, bandstand } from './townFestival';
import { inn, stable } from './townStation';
import { canal, paddleWheel } from './townCanal';
import { guild } from './townGuild';
import { greenhouse } from './townGreenhouse';
import { MarketClock } from './marketClock';
import { cityLinden } from './painterly/cityLindens';
import { cityPlanter } from './painterly/cityPlanters';
import { GardenQuarter } from './gardenQuarters';
import { MarketShell } from './marketShell';
import { belfry, bellRoof, marketFront } from './marketArchitecture';
import { gateBell, gateBanners } from './marketOrnament';
import * as THREE from 'three';
import { BELL_LIFT, FESTOONS, LINDENS, MARKET, SHOPS, STALLS, TEA_POSTS } from './marketLayout';
import { Craft, cream, ink, lamp, marketPaint, oak, slate, teal, trim, vermilion,
  FABRIC, LAMP, ROAD, STONE, TILE, WATER, WOOD, type Point } from './marketCraft';
import { stall } from './marketStalls';
import { entrance, greenery, streets } from './townStreets';
import { TOWN_HOUSES, WHEEL } from './townPlan';
import { townhouse } from './townRoofs';
import type { StreetArt } from './townDetail';

const halfTurn=Math.PI, quarterTurn=halfTurn/2, sides=[-1,1];
const sails=[teal,vermilion,trim,'#795990','#4186af'];

function lantern(c:Craft,x:number,y:number,z:number,scale:number){
  c.marketLantern(x,y,z,scale);
}

function festoon(c:Craft,x:number,index:number){
  for(const s of sides){
    c.box(oak,x,3.91,s*6.3,.346,7.82,.346,WOOD);
    c.box(slate,x,.41,s*6.3,.487,.82,.487,STONE);
    c.box(trim,x,7.51,s*6.3,.448,.185,.448);
    c.jewel(trim,x,7.77,s*6.3,.22);
  }
  const point=(z:number):Point=>[x,6.49+z*z*.025,z];
  const step=12.6/13;
  for(let j=0;j<13;j++){
    const z=-6.3+j*step, a=point(z), b=point(z+step), mz=z+step*.5;
    c.beam(ink,a,b,.044);
    if((index%2===1 ? j%2===1 : j===3||j===9)) {
      const y=point(mz)[1];
      c.beam(ink,[x,y,mz],[x,y-.327,mz],.057);
      silkLight(c,x,y-.547,mz,.368,true);
    }
    else {
      const hue=sails[(j+index)%sails.length], y=point(mz)[1];
      const tip:Point=[x,y-.89,mz];
      if(c.compact)c.pennant(hue,point(z+.059),point(z+step-.059),tip);
      else {
        const l:Point=[x,y-.435,mz-.215],r:Point=[x,y-.435,mz+.215];
        c.panel(hue,FABRIC,point(z+.059),point(z+step-.059),r,l);
        c.pennant(hue,l,r,tip);
        for(const s of sides) {
          const face=x+s*.042;
          c.panel((j+index)%2?cream:trim,LAMP,[face,y-.069,mz],[face,y-.216,mz-.129],
            [face,y-.391,mz],[face,y-.216,mz+.129]);
        }
      }
    }
  }
}

function gate(c:Craft){
  const x=43;
  for(const s of sides){
    const z=6.1*s;
    c.box('#bb9075',x,.58,z,2.22,1.16,2.22,STONE);
    c.box(ink,x,1.24,z,1.92,.31,1.92,WOOD);
    c.box(vermilion,x,4.82,z,1.58,6.94,1.58,WOOD);
    c.box(trim,x,1.56,z,1.73,.26,1.73);
    c.box(oak,x,7.38,z,2.02,1.33,2.02,WOOD);
    for(const a of sides){
      c.box(teal,x+a*.819,4.29,z,.11,4.72,1.02,FABRIC);
      for(let j=-1;j<=1;j++)c.box(trim,x+a*.894,4.36+j*1.02,z,.085,.496,.496,0,0,0,quarterTurn*.5);
      c.beam(ink,[x+a*.71,7.08,z],[x+a*.71,8.11,z-s*1.66],.28);
      lantern(c,x+a*1.62,7.38,z,1.28);
      c.box(oak,x+a*1.155,8.29,z,1.31,.21,.21,WOOD);
    }
    c.box(ink,x,8.21,z,3.15,.29,3.41,WOOD);
    c.box(trim,x,8.56,z,3.34,.18,3.68);
  }
  c.box(ink,x,8.22,0,2.42,1.78,15.36,WOOD);
  c.box(vermilion,x,8.43,0,2.52,.91,15.38,WOOD);
  c.box(trim,x,7.57,0,2.52,.184,15.4);
  // Two rows of jade tiles sweep up at each end of the eaves.
  for(let tier=0;tier<2;tier++){
    const y=9.12+tier*1.69, run=tier?4.6:8, reach=tier?1.94:2.36;
    c.box(oak,x,y+.35,0,2.14,1.16,run*1.69,WOOD);
    for(const a of sides)for(const s of sides){
      const sx=x+s*reach,z=a*run, near=z*.79;
      c.panel(teal,TILE,[x,y+1.52,0],[sx,y,0],[sx,y,near],[x,y+1.52,near]);
      c.panel(teal,TILE,[x,y+1.52,near],[sx,y,near],[sx,y+.52,z],[x,y+1.87,z]);
      c.beam(ink,[sx,y,0],[sx,y,near],.208);
      c.beam(ink,[sx,y,near],[sx,y+.52,z],.208);
      c.beam(trim,[sx,y+.52,z],[x,y+1.87,z],.156);
    }
    c.box('#20526b',x,y+1.57,0,.37,.32,run*2);
  }
  for(const s of sides){
    const dx=x+s*2.51;
    c.column('#2a4765',dx,9.1,0,1.83,.44,0,quarterTurn,quarterTurn);
    c.ring(trim,dx+s*.235,9.1,0,1.63,quarterTurn);
    gateBell(c,dx,s);
  }
  gateBanners(c,x+1.99);
  c.column(trim,x,12.67,0,.119,1.46);
  c.jewel(trim,x,13.34,0,.268,.39,.268);
}

function tower(c:Craft){
  const z=-24;
  const lift=BELL_LIFT;
  c.box('#c6ad91',0,5.18,z,8.31,10.36,8.31,STONE);
  belfry(c,z);
  c.box('#ffdbac',0,lift+14.1,z,7.49,8.8,7.49);
  for(const s of sides){
    c.box(ink,0,2.43,z+s*4.13,3.38,4.86,.31,WOOD);
    c.box(teal,0,2.27,z+s*4.31,2.87,4.54,.15,WOOD);
    c.box(trim,0,2.26,z+s*4.399,.133,4.49,.08);
    for(const a of sides){
      c.box(oak,s*3.84,5.07,z+a*3.84,.8,10.14,.8,WOOD);
      c.box(ink,s*3.62,lift+14.27,z+a*3.62,.51,8.35,.51,WOOD);
      c.box(oak,s*2.48,lift+20.24,z+a*2.48,.65,4.8,.65,WOOD);
      c.box(trim,s*2.48,lift+21.91,z+a*2.48,.84,.46,.84);
      c.box(ink,s*4.11,5.6,z+a*1.67,.29,5.31,1.58,WOOD);
      c.box(lamp,s*4.285,5.6,z+a*1.67,.09,4.94,1.26,LAMP);
      lantern(c,s*2.65,4.96,z+a*4.21,1.29);
    }
    c.box(ink,0,7.24,z+s*4.17,2.93,3.16,.17,WOOD);
    for(const a of [-1,0,1])c.box(lamp,a*.827,7.24,z+s*4.284,.619,2.71,.12,LAMP);
  }
  for(const y of [10.27,lift+10.27,lift+18.46,lift+22.37]){
    const w=y>lift+20?8.66:10;
    c.box(ink,0,y,z,w,.49,w,WOOD);
    c.box(teal,0,y+.32,z,w+.38,.33,w+.38,TILE);
    c.box(trim,0,y-.26,z,w-.44,.22,w-.44);
  }
  for(let k=0;k<4;k++){
    const yaw=k*quarterTurn, sx=Math.sin(yaw),sz=Math.cos(yaw),y=lift+14.38;
    c.column('#204259',sx*3.86,y,z+sz*3.86,2.96,.36,0,quarterTurn,yaw);
    c.ring(trim,sx*4.09,y,z+sz*4.09,2.74,yaw);
    c.column(cream,sx*4.09,y,z+sz*4.09,2.45,.13,LAMP,quarterTurn,yaw);
    for(let j=0;j<12;j++){
      const a=j*halfTurn/6, u=Math.sin(a)*2.02;
      c.box(ink,sx*4.19+sz*u,y+2.02*Math.cos(a),z+sz*4.19-sx*u,
        j%3?.137:.278,j%3?.384:.623,.09,0,-a,yaw);
    }
    const p:Point=[sx*4.24,y,z+sz*4.24];
    c.jewel(trim,...p,.224);
  }
  c.taper('#c28a3c',0,lift+20.71,z,1.46,2.38);
  c.column(trim,0,lift+19.46,z,1.61,.28);
  c.jewel(ink,0,lift+19.05,z,.337);
  bellRoof(c,z);
}

function pavilion(c:Craft){
  for(const [x,z] of TEA_POSTS){
    c.column(vermilion,x,2.75,z,.32,5.51,WOOD);
    c.column(slate,x,.31,z,.41,.62,STONE);
    c.column(trim,x,.72,z,.346,.22);
    c.column(trim,x,4.88,z,.369,.263);
    lantern(c,3+(x-3)*.79,4.31,22+(z-22)*.79,1.18);
  }
  c.column(ink,3,5.36,22,7.13,.41,WOOD);
  c.column(trim,3,5.61,22,7.42,.16);
  c.cone(teal,3,7.29,22,7.87,3.47,TILE);
  c.column(vermilion,3,8.32,22,3.58,1.41,WOOD);
  c.column(trim,3,9,22,3.84,.21);
  c.cone('#2f5777',3,10.18,22,4.56,2.31,TILE);
  c.jewel(trim,3,11.39,22,.378,.54,.378);
  c.box(ink,3,.42,23.8,3.94,.84,1.12,WOOD);
  c.box(oak,3,.91,23.8,4.5,.18,1.5,WOOD);
  for(let i=-1;i<=1;i++){
    c.column(cream,3+i,.988+.148,23.8,.242,.303);
    c.column('#773636',3+i,1.292,23.8,.203,.031);
  }
}

function fountain(c:Craft){
  const z=9.7;
  for(const s of [-1,1])c.column('#c6a790',0,.46+s*.287,z,2.67,.25,STONE);
  c.column('#dbb99a',0,.45,z,2.54,.37,STONE);
  c.column('#45adaf',0,.884,z,2.31,.044,WATER);
  c.column('#e0d1c9',0,1.24,z,.59,1.54,STONE);
  c.column('#72d2dc',0,2.05,z,1.31,.3,WATER);
  c.column(trim,0,1.935,z,1.41,.21);
  c.column(teal,0,2.58,z,.337,.94);
  c.jewel(trim,0,3.15,z,.542,.88,.542);
  c.jewel(lamp,0,3.157,z,.632,.29,.632,LAMP);
  for(let i=0;i<8;i++){
    const a=i*quarterTurn/2, x=Math.sin(a), u=Math.cos(a);
    const stream=(t:number,edge:number):Point=>{
      const r=1.12+.79*t, w=.098-.051*t;
      return [x*r+edge*u*w,2.18+.76*t-2.04*t*t+(Math.abs(edge)<1?.009:0),z+u*r-edge*x*w];
    };
    const n=c.compact?4:7;
    for(let k=0;k<n;k++){
      const t=k/n,v=(k+1)/n;
      c.panel('#78cdda',WATER,stream(t,-1),stream(t,1),stream(v,1),stream(v,-1));
      c.panel('#c1f9ff',WATER,stream(t,.12),stream(t,.61),stream(v,.61),stream(v,.12));
    }
    c.jewel('#c7fafd',x*1.91,.9,z+u*1.91,.244,.135,.25,WATER);
  }
}

function mill(c:Craft){
  const x=-32,z=32;
  c.taper('#f9d9b5',x,5.74,z,3.25,11.48,STONE);
  c.column('#ae4536',x,11.8,z,2.39,1.65,WOOD);
  c.cone('#bd523b',x,14.49,z,3.24,4.12,TILE);
  c.jewel(trim,x,16.64,z,.375);
  c.column(ink,x,12.62,z,3.18,.34,WOOD);
  for(const a of sides){
    c.box(ink,x+a*2.66,5.29,z,.5,2.33,1.6,WOOD);
    c.box(lamp,x+a*2.934,5.29,z,.09,2.09,1.35,LAMP);
  }
  c.box(ink,x,1.68,z-2.83,1.78,3.35,.37,WOOD);
  c.box(oak,x,1.54,z-3.05,1.49,3.1,.18,WOOD);
  c.column(ink,x,10.13,z-2.61,.39,1.62,WOOD,quarterTurn,0);
}

function blades(c:Craft){
  for(let i=0;i<4;i++){
    const theta=i*quarterTurn;
    const point=(u:number,v:number):Point=>[u*Math.cos(theta)-v*Math.sin(theta),u*Math.sin(theta)+v*Math.cos(theta),0];
    c.beam(oak,point(.34,0),point(5.78,0),.216);
    c.panel(cream,FABRIC,point(1.26,0),point(5.61,0),point(5.61,1.39),point(1.26,.61));
    c.beam(vermilion,point(1.26,.61),point(5.61,1.39),.169);
    for(const t of [1.34,3.4,4.4,5.51])c.beam(vermilion,point(t,0),point(t,.396+t*.177),.09);
  }
  c.column(oak,0,0,0,.656,.572,WOOD,quarterTurn,0);
  c.jewel(trim,0,0,-.38,.416);
}

function linden(c:Craft,x:number,z:number,id:number){
  const foliage=id%4===1?['#ab453c','#d7643e','#ee9760','#ffc56b']:
    ['#235e4e','#398552','#70a653','#a9cb62'];
  const soil=.67;
  cityPlanter(c,c,{x,z,r:.924,soil,seed:id,bark:oak,kind:'market'});
  cityLinden(c,c,{x,z,seed:id,soil,split:3.12,height:8.74,reach:3.1,radius:.241,
    colors:foliage,bark:oak,form:'market'});
}

export class MarketTown {
  readonly group=new THREE.Group();
  private readonly paint=marketPaint();
  private rotor!:THREE.Mesh;
  private waterwheel!:THREE.Mesh;
  private clock!:MarketClock;
  private hands!:THREE.Mesh;
  private readonly inlays:THREE.Mesh[]=[];
  readonly assembly: Generator<void, void>;
  constructor(private readonly compact:boolean, staged=false){
    this.assembly=this.assemble(compact);
    if(!staged) while(!this.assembly.next().done) { /* synchronous entry */ }
  }
  private *assemble(compact:boolean) {
    this.group.name='归帆集';
    this.group.position.set(MARKET.x,MARKET.y,MARKET.z);
    const plots=new Map<number,Craft>();
    const attach=(name:string,c:Craft,casts=true)=>{
      const mesh=new THREE.Mesh(c.finish(),this.paint);
      mesh.name=name;
      mesh.castShadow=casts;
      mesh.receiveShadow=true;
      this.group.add(mesh);
      return mesh;
    };
    const batch=(name:string,build:(c:Craft)=>void,casts=true,c:Craft=new Craft(compact))=>{
      build(c);
      return attach(name,c,casts);
    };
    // Only these self-contained static batches can hide their own faces.
    const shell=(name:string,build:(c:Craft)=>void)=>batch(name,build,true,new MarketShell(compact).useShopCaps());
    batch('石板街',c=>c.box('#dcc7ab',0,-.15,0,MARKET.halfX*2,.3,MARKET.halfZ*2,ROAD),false);
    yield;
    shell('帆门',gate);
    yield;
    shell('钟楼',tower);
    this.clock=new MarketClock((name,build,casts)=>this.hands=batch(name,build,casts));
    this.hands.position.y=BELL_LIFT;
    yield;
    shell('茶亭',pavilion);
    shell('泉池',fountain);
    yield;
    shell('磨坊',mill);
    this.rotor=batch('风帆',blades);
    this.rotor.userData.dynamicMatrix=true;
    this.rotor.position.set(-32,10.13,28.68);
    this.rotor.rotation.z=.47;
    yield;
    for(const a of sides)for(const b of sides){
      batch('沿街铺屋',c=>{
        for(const shop of SHOPS)if(shop.x*a>0 && shop.z*b>0)marketFront(c,shop);
      });
      yield;
      shell('市摊',c=>{
        for(const cart of STALLS)if(cart.x*a>0 && cart.z*b>0)stall(c,cart);
      });
      yield;
    }
    shell('帆旗',c=>FESTOONS.forEach((x,i)=>festoon(c,x,i)));
    yield;
    const trees=new GardenQuarter(compact,plots);
    LINDENS.forEach(([x,z],i)=>linden(trees,x,z,i));
    attach('树池',trees);

    // Keep the silhouettes, door openings and pathways at every distance.
    // One more buffer per quarter holds fine joinery and small props.
    const block=(name:string,make:(art:StreetArt)=>void,garden=false)=>{
      const base=garden ? new GardenQuarter(compact,plots) : new MarketShell(compact).useShopCaps();
      const near=new Craft(compact);
      if(!garden) {
        // One opaque building can shelter its own hidden faces. Keep all
        // planting in the original independent 32 m plots, never in that hull.
        base.plant=trees.plant.bind(trees);
        near.useShopCaps();
      }
      make({base,near});
      for(const source of [base,near]) {
        const part=new THREE.Mesh(source.finish(),this.paint);
        part.name=name+(source===near?' · 细部':'');
        part.userData.quarter=name;
        part.receiveShadow=true;
        part.castShadow=source===base;
        this.group.add(part);
        if(source===near)this.inlays.push(part);
      }
    };
    yield;
    shell('老街招幌',c=>rooftopTrade(c,true)).userData.quarter='老街招幌';
    yield;
    shell('街坊招幌',c=>rooftopTrade(c,false)).userData.quarter='街坊招幌';
    yield;
    batch('西市驿道',streets,false).userData.quarter='驿道';
    yield;
    block('集市东口',entrance);
    yield;
    for(const [i,title] of ['梅花里','金橘巷','迎春街','鱼灯市'].entries()) {
      block(title,art=>springQuarter(art,i));
      yield;
    }
    block('归帆驿站',inn);
    yield;
    block('棚车马厩',stable);
    yield;
    block('远帆商会',guild);
    yield;
    block('琉芽温室',greenhouse);
    yield;
    block('溪桥染坊',canal);
    yield;
    block('蜜梨榨坊',press);
    yield;
    block('夕贝乐台',bandstand);
    yield;
    this.waterwheel=batch('染溪水车',paddleWheel);
    this.waterwheel.position.set(WHEEL.x,5.083,WHEEL.z);
    this.waterwheel.userData.dynamicMatrix=true;
    this.waterwheel.userData.quarter='溪桥染坊';
    yield;
    block('西市花木',art=>greenery(art,true),true);
    yield;
    block('街庭花木',art=>greenery(art,false),true);
    for(const s of sides)for(const side of sides){
      yield;
      const blockName=(s<0?'西':'东')+(side===1?'南':'北')+'里';
      block(blockName,art=>{
        for(const b of TOWN_HOUSES)if((b.x+51)*s>0 && b.z*side>0)townhouse(art,b);
      });
    }
    for(const plot of plots.values()){
      yield;
      attach('沿街花木',plot).userData.quarter='沿街花木';
    }
  }
  streamMaterials() { return [this.paint]; }

  streamBinding() {
    const index = (mesh:THREE.Mesh) => this.group.children.indexOf(mesh);
    return {
      rotor:index(this.rotor), wheel:index(this.waterwheel), hands:index(this.hands),
      inlays:this.inlays.map(index),
    };
  }

  bindStream(data: ReturnType<MarketTown['streamBinding']>) {
    const mesh = (index:number) => this.group.children[index] as THREE.Mesh;
    this.rotor = mesh(data.rotor);
    this.waterwheel = mesh(data.wheel);
    this.hands = mesh(data.hands);
    this.clock = new MarketClock(() => this.hands);
    for (const index of data.inlays) this.inlays.push(mesh(index));
  }

  update(dt:number,feet?:THREE.Vector3){
    if(feet)for(const part of this.inlays) {
      const {center,radius}=part.geometry.boundingSphere!;
      const dx=feet.x-MARKET.x-center.x, dz=feet.z-MARKET.z-center.z;
      const far=radius+(this.compact?36:62);
      part.visible=dx*dx+dz*dz < far*far;
    }
    this.clock.update(dt);
    this.waterwheel.rotation.z=(this.waterwheel.rotation.z+dt*.195)%(halfTurn*2);
    this.rotor.rotation.z=(this.rotor.rotation.z+dt*.31)%(halfTurn*2);
  }
  dispose(){
    this.assembly.return();
    for(const part of this.group.children)if(part instanceof THREE.Mesh)part.geometry.dispose();
    this.inlays.length=0;
    this.paint.dispose();
    this.group.clear();
  }
}
