import * as THREE from 'three';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { CASTLE } from './highCastleLayout';
import { CAMP_HOMES, type LodgeSite } from './lodgeSites';
import { sampleContinentHeight } from './macroTerrain';
import { Craft, cream, FABRIC, ink, LAMP, marketPaint, oak, STONE, trim, WOOD, type Point } from './marketCraft';
import { HOUSES, facing } from './royalParcels';
import type { StreetPosition } from './streetCrowd';
import { dryingRack, silkLight, swallows } from './townSpring';

const cinnabar='#c62839',shell='#fc6733',yellow='#ffda66',jade='#157f78';
const sides=[-1,1] as const;

// Pairs follow the graded centreline of the two approaches and the orchard
// trail. No cable crosses the road, so a low flyer has a clear central lane.
const roads=[
  {name:'集市东驿路',x:-187,z:124,points:[[-197,124,0],[-182,124,0],[-169,132,.51]]},
  {name:'梨园南驿路',x:-342,z:218,points:[[-346,212,Math.PI/2],[-339,229,.82]]},
  {name:'王城南驿路',x:736,z:50,points:[[747,29,Math.PI/2],[747,47,Math.PI/2],[717,75,0]]},
  {name:'花岭驿路',x:652,z:69,points:[[672,70,0],[644,75.7,0],[613,65,.31]]},
] as const;

const posts=roads.flatMap(road=>road.points.flatMap(([x,z,yaw])=>sides.map(sign=>{
  const dx=-Math.sin(yaw)*sign,dz=Math.cos(yaw)*sign;
  const u=x+dx*6.48,v=z+dz*6.48;
  return {road,x:u,z:v,y:sampleContinentHeight(u,v),dx,dz};
})));
export const springObstacles=posts.map(({x,y,z})=>({
  x,z,radius:.55,top:y+6.04,coping:{y:y+3.68,radius:1.81},
}));

function roadside(c:Craft,p:typeof posts[number],i:number) {
  const {x,y,z,dx,dz}=p;
  const at=(u:number,v:number,w=0):Point=>[x-u*dx+w*dz,y+v,z-u*dz-w*dx];
  c.column('#625862',x,y-.04,z,.531,.77,STONE);
  c.taper('#a77b54',x,y+.478,z,.426,.41,STONE);
  c.column(cinnabar,x,y+2.96,z,.177,4.83,WOOD);
  for(const h of [.73,1.01,4.49,5.22])c.column(trim,x,y+h,z,.244,.114,LAMP);
  c.cone(ink,x,y+5.48,z,.541,.49,WOOD);
  c.jewel(yellow,x,y+5.8,z,.112,.241,.112,LAMP);
  c.beam(oak,at(-.59,5),at(1.41,5),.164);
  c.beam(trim,at(0,4.29),at(.738,5),.124);
  c.beam(ink,at(1.17,5),at(1.17,4.68),.05);
  silkLight(c,...at(1.17,4.24),.431);
  // Split-tail silk fish ride the wind on the field side of each pole.
  const color=i%2?shell:jade;
  c.beam(ink,at(-.47,5),at(-.47,4.49),.04);
  c.puff(color,...at(-.47,4.19),.233,.397,.233,LAMP);
  for(const s of sides) {
    c.puff(cream,...at(-.47,4.36,s*.193),.078,.081,.079,LAMP);
    c.puff(ink,...at(-.47,4.36,s*.244),.048,.052,.052);
    c.pennant(color,at(-.37,3.86),at(-.57,3.86),at(-.47+s*.25,3.31,s*.03));
    c.pennant(trim,at(-.47,4.19,s*.187),at(-.47,4.03,s*.187),at(-.68,3.84,s*.23));
  }
  // Rounded foundation stones, short grass and an arc of fallen petals.
  for(let j=0;j<7;j++){
    const a=j*2.4,u=.52*Math.cos(a),v=.52*Math.sin(a);
    const h=sampleContinentHeight(x+u,z+v);
    c.puff(j%2?'#629643':'#4c7255',x+u,h+.036,z+v,.17,.119,.17);
    c.puff(j%3===0?'#ff8d88':'#ac8966',x+u*.96,h+.135,z+v,.086,.069,.093);
  }
}

function camp(c:Craft,home:LodgeSite) {
  const {x,z,d,top,floor,door,half,ridge}=home;
  const front=z+d;
  // Reuse the two bracket feet and the trim of the existing lodge. All
  // decoration is outside the doorway and follows its actual floor level.
  for(const s of sides) {
    const u=x+s*(door+.47),w=front+.44;
    c.box(oak,u,floor+3.84,front+.498,.093,.094,1.26,WOOD);
    c.beam(trim,[u,floor+3.84,front+1.08],[u,floor+3.61,front+1.08],.036);
    silkLight(c,u,floor+3.29,front+1.08,.303);
    c.box(trim,u,floor+1.965,w,.328,2.51,.034,LAMP);
    c.box(cinnabar,u,floor+1.965,w+.028,.281,2.438,.036,FABRIC);
    for(let i=0;i<5;i++){
      const v=floor+1.1+i*.422;
      c.panel(yellow,LAMP,[u-.086,v,w+.056],[u,v+.14,w+.056],
        [u+.086,v,w+.056],[u,v-.14,w+.056]);
    }
  }
  const center=top+.27;
  for(const [r,dye] of [[.61,trim],[.54,cinnabar],[.24,yellow]] as const){
    const w=front+.226-r*.067;
    c.panel(dye,FABRIC,[x-r,center,w],[x,center+r,w],[x+r,center,w],[x,center-r,w]);
  }
  if(home.use==='companions')swallows(c,x,top+ridge+.262,z+d*.47);
  if(home.use==='routes'){
    for(const s of sides){
      const u=x+s*(half-.34);
      c.beam(oak,[u,top-.55,front+.12],[u,top-.55,front+.8],.11);
      silkLight(c,u,top-1.12,front+.8,.429);
    }
  }
}

function palaceRoofs(c:Craft,south:boolean) {
  for(const [i,home] of HOUSES.entries()) {
    if((home.z>0)!==south)continue;
    const {x,z,w,h,d,rise,style,accent}=home;
    const u=x+CASTLE.x,v=z+CASTLE.z;
    if(style==='inn'||style==='attic')swallows(c,u+w*.21,h+rise+.156+CASTLE.y,v);
    if(style==='inn'||i%4===0) {
      const sign=facing(home);
      dryingRack(c,u,h+CASTLE.y-.47,v+sign*(d*.5+.83),sign,accent);
    }
  }
}

interface FestivalPatch {
  name:string;x:number;z:number;range:number;draw:(c:Craft)=>void;
  mesh?:THREE.Mesh;
}

/** Independent visibility per village and approach. Distant patches never
 * become children of the active world. Re-entry reuses their static batch. */
export class SpringTrail {
  readonly group=new THREE.Group();
  private readonly paint=marketPaint();
  private readonly patches:FestivalPatch[]=[
    ...Object.entries(ADVENTURE_CAMPS).map(([key,site])=>({
      name:'春帖 · '+key,x:site.x,z:site.z,range:75,
      draw:(c:Craft)=>{for(const home of CAMP_HOMES)if(home.sector===key)camp(c,home);},
    })),
    ...roads.map(road=>({
      name:road.name,x:road.x,z:road.z,range:86,
      draw:(c:Craft)=>posts.forEach((p,i)=>{if(p.road===road)roadside(c,p,i);}),
    })),
    ...[true,false].map(south=>({
      name:south?'王城南街 · 屋脊':'王城北街 · 屋脊',x:CASTLE.x,z:CASTLE.z+(south?66:-66),
      range:164,draw:(c:Craft)=>palaceRoofs(c,south),
    })),
  ];
  private cursor=0;
  constructor(private readonly compact:boolean) {this.group.name='双城春信';}
  private mount(piece:FestivalPatch) {
    if(piece.mesh)return piece.mesh;
    const c=new Craft(this.compact);
    piece.draw(c);
    const mesh=new THREE.Mesh(c.finish(),this.paint);
    mesh.name=piece.name;
    mesh.visible=false;
    mesh.matrixAutoUpdate=false;
    mesh.receiveShadow=true;
    piece.mesh=mesh;
    this.group.add(mesh);
    return mesh;
  }
  prepare() {
    if(this.cursor>=this.patches.length)return true;
    this.mount(this.patches[this.cursor++]);
    return false;
  }
  update(feet:StreetPosition) {
    let count=0;
    for(const piece of this.patches) {
      const near=(feet.x-piece.x)**2+(feet.z-piece.z)**2<piece.range**2;
      if(near){
        this.mount(piece).visible=true;
        count++;
      }else if(piece.mesh)piece.mesh.visible=false;
    }
    this.group.visible=count>0;
  }
  dispose() {
    for(const p of this.patches)p.mesh?.geometry.dispose();
    this.paint.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
