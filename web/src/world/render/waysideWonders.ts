import * as THREE from 'three';
import type { HeightAt } from './renderedGround';
import type { Obstacle } from './frontierCraft';
import { Craft, WOOD, TILE, LAMP, STONE, type Point } from './marketCraft';
import { RuinCraft, METAL, LIGHT, gold, honey, teal, brass, TAU, ruinPaint } from '../nodes/ruinCraft';
import { TRAIL_MARKS, type TrailMark } from './explorationTrails';
import { TRAIL_STOPS } from './trailStops';
import { regions, trailPlacements, trailVignette } from './trailVignettes';
import { onHarborDeck } from './terrainSampler';
import { SKY_PASSAGES, RING_RADIUS, COLUMN_RISE, type SkyPassage } from './skyPassages';
import { worldUniforms } from './painterly/worldUniforms';
import { marketFloor } from './marketLayout';
import { highCastleFloor } from './highCastleLayout';
import { strongholdFloor } from './strongholdSites';
import { windDeck } from '../graph/windReach';

const shore='#5a626c', wood='#72442e', bronze='#b88340', linen='#faf2ce';

function* detail(c:Craft, mark:TrailMark, index:number, floor:HeightAt, solids:Obstacle[]) {
  const {x,z,yaw,region}=mark, y=floor(x,z),dx=Math.sin(yaw),dz=Math.cos(yaw);
  const local=(u:number,h:number,v:number):Point=>[x+u*dz+v*dx, y+h, z-u*dx+v*dz];
  const color=regions[region], [ink,accent,sand,leaf]=color;
  const glyph=region==='whale'||region==='falls'?teal:honey;
  const city=marketFloor(x,z)!==undefined || highCastleFloor(x,z)!==undefined;
  const style=index===0?0:city?index%2===0?3:0:index%6;
  const radius=index===0?.19:style===3?.85:style===4?.89:.65;
  let top=3.5;
  // Root the pedestal or bench legs on the sloping verge. Do not place a
  // platform across the walking line or over the open water under the pier.
  const box=(tint:string,u:number,h:number,v:number,w:number,b:number,d:number,k=STONE,roll=0)=>
    c.box(tint,...local(u,h,v),w,b,d,k,roll,yaw);
  const foot=(u:number,v:number,thickness:number,height:number,tint:string)=>{
    const [a,,b]=local(u,0,v);
    const bottom=floor(a,b)-.19;
    c.column(tint,a,(bottom+y+height)*.5,b,thickness,Math.max(.12,y+height-bottom),WOOD);
  };
  yield;
  if(style===0) {
    // Hooded waylamp with a warm core and a pennant in the shared wind.
    foot(0,0,index===0?.12:.16,2.47,wood);
    yield;
    box(bronze,0,2.34,0,1.24,.12,.17,WOOD,-.06);
    c.beam(bronze,local(0,1.78,0),local(.43,2.33,0),.094);
    box(glyph,.43,1.97,0,.32,.47,.32,LAMP);
    box(ink,.43,2.23,0,.48,.11,.46,TILE);
    box(gold,.43,1.71,0,.38,.082,.36);
    c.pennant(accent,local(-.11,2.19,0),local(-.11,1.39,0),local(-.91,1.88,0));
    c.jewel(gold,...local(0,2.54,0),.144,.26,.14,LAMP);
    top=2.82;
  } else if(style===1) {
    // A miniature armillary above a trail-side tablet.
    box(shore,0,.19,0,1.22,.92,.87);
    box(sand,0,1,0,.89,.99,.72);
    box(ink,0,1,.38,.59,.66,.07,WOOD);
    for(let j=-1;j<=1;j++)box(gold,0,1+j*.147,.428,j===0?.29:.43,.041,.046);
    yield;
    c.ring(bronze,x,y+2.14,z,.65,yaw);
    yield;
    c.ring(gold,x,y+2.14,z,.46,yaw+.79,.75);
    c.jewel(glyph,x,y+2.14,z,.23,.38,.23,LAMP);
    top=2.84;
  } else if(style===2) {
    // Split crystals in the snow, amber reeds in the dunes, or bell flowers.
    for(let j=0;j<5;j++) {
      yield;
      const u=Math.sin(j*2.4)*.47,v=Math.cos(j*2.4)*.41,h=1.09+.92*Math.sin(j*2.39+index)**2;
      const [a,,b]=local(u,0,v);
      const ground=floor(a,b);
      if(region==='whale'||region==='dunes') {
        c.jewel(j%2?sand:accent,a,ground+.42*h,b,.247,h*.61,.294);
        c.jewel(j%2?linen:glyph,a,ground+.9*h,b,.131,h*.24,.124,LAMP);
      } else {
        c.beam(leaf,[a,ground-.07,b],local(u*.93,h*.73,v),.061);
        c.puff(accent,...local(u*.93,h*.78,v),.21,.27,.21);
        c.jewel(glyph,...local(u*.93,h*.9,v),.09,.14,.09,LAMP);
      }
    }
    top=2.45;
  } else if(style===3) {
    yield;
    for(const u of [-.72,.72])for(const v of [-.25,.25]){
      yield;
      foot(u,v,.108,.53,wood);
    }
    yield;
    for(let j=-1;j<=1;j++)box(j===0?ink:wood,0,.58,.21*j,1.83,.13,.195,WOOD);
    for(const u of [-.72,.72])box(wood,u,.91,-.237,.11,.89,.12,WOOD);
    box(accent,0,1.17,-.249,1.83,.36,.128,WOOD);
    box(linen,0,1.17,-.17,1.49,.054,.04);
    c.jewel(bronze,...local(-.58,.824,.08),.16,.199,.173);
    top=1.43;
  } else if(style===4) {
    // Wind-carved window, open at eye level to frame the opposite ridge.
    yield;
    for(const s of [-1,1]) {
      yield;
      foot(s*.74,0,.21,1.57,sand);
      box(shore,s*.74,.18,0,.57,.49,.62);
    }
    for(let j=0;j<8;j++) {
      yield;
      const a=j*Math.PI/8,b=(j+1)*Math.PI/8;
      c.beam(j%2?ink:sand,local(.74*Math.cos(a),1.55+.8*Math.sin(a),0),
        local(.74*Math.cos(b),1.55+.8*Math.sin(b),0),.27,STONE);
    }
    c.jewel(glyph,...local(0,2.38,.13),.13,.25,.1,LAMP);
    top=2.66;
  } else {
    // A weather vane whose wing tips line up with the path.
    foot(0,0,.18,2.11,shore);
    c.column(ink,x,y+.24,z,.41,.78,STONE);
    c.jewel(bronze,x,y+2.02,z,.34,.26,.38);
    for(const s of [-1,1])for(let j=0;j<3;j++) {
      yield;
      const tip=local(s*(1.15-j*.15),2.62-j*.33,-.22);
      c.beam(j===0?gold:ink,local(0,2.03,0),tip,.139);
    }
    c.jewel(glyph,x,y+2.33,z,.15,.21,.16,LAMP);
    top=2.76;
  }
  if(index!==0 && !city) {
    for(let i=0;i<6;i++) {
      yield;
      const a=i*2.4+index, reach=.51+(i%3)*.13;
      const u=x+reach*Math.sin(a),v=z+reach*Math.cos(a),h=floor(u,v);
      c.puff(i%2?leaf:sand,u,h+.038,v,.27,.147,.197,0,.11,a);
      if(i%2) c.puff(leaf,u,h+.19,v,.086,.31,.093,0,.59,a);
    }
  }
  solids.push({x,z,radius,top:y+top});
}

function* airGates(path:SkyPassage,floor:HeightAt) {
  const c=new RuinCraft();
  const cyan=path.id==='falls'||path.id==='whale'||path.id==='windward'||path.id==='harbor';
  const tint=cyan?teal:honey;
  const stone=cyan?'#558083':'#916848';
  for(const [i,ring] of path.rings.entries()) {
    yield;
    const y=ring.y-path.y, z=ring.distance, r=RING_RADIUS;
    const hub:Point=[0,y,z];
    c.band(brass,hub,r,.205,.27);
    yield;
    c.band(tint,hub,r-.122,.092,.29,LIGHT);
    for(let j=0;j<4;j++) {
      yield;
      const a=j*TAU/4;
      c.band(gold,hub,r+.33,.088,.124,METAL,a+.12,TAU/4-.24);
      const x=Math.cos(a),v=Math.sin(a);
      c.gem(stone,[x*(r+.29),y+v*(r+.29),z],.76,.42,.46,METAL,a);
      for(const sign of [-1,1])c.gem(tint,[x*(r+.34),y+v*(r+.34),z+.36*sign],.407,.17,.13,LIGHT,a);
      for(let k=0;k<=i;k++){
        const b=a+.56+.18*k;
        c.gem(gold,[Math.cos(b)*(r+.38),y+Math.sin(b)*(r+.38),z],.157,.083,.116,METAL,b);
      }
    }
  }
  // A broken corona on the launch slope. Recessed inlays leave the circular
  // take-off area clear for foot travel and for vertical landing.
  for(let i=0;i<12;i++){
    yield;
    const a=TAU*i/12,r=3.48;
    const x=r*Math.sin(a),z=r*Math.cos(a);
    const y=floor(path.x+x*path.dz+z*path.dx,path.z+z*path.dz-x*path.dx)-path.y;
    c.box(stone,[x,y-.083,z],[.817,.245,.49],METAL,0,a);
    c.box(tint,[x,y+.05,z],[.579,.049,.093],LIGHT,0,a);
  }
  return yield* c.finishSteps();
}

/** Tapered ribbons trace the rising current instead of a solid column. */
function* windRibbons() {
  const pos:number[]=[],uv:number[]=[],idx:number[]=[];
  for(let i=0;i<11;i++) {
    yield;
    const n=20,base=pos.length/3;
    for(let k=0;k<=n;k++){
      for(const edge of [-1,1]){
        const t=k/n;
        pos.push(i*2.39,t,edge);
        uv.push(i/11,.72+.21*Math.sin(i*9.8));
      }
      const j=base+k*2;
      if(k<n)idx.push(j,j+1,j+2,j+1,j+3,j+2);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,COLUMN_RISE*.5,0),11);
  return g;
}

function windPaint(clock:THREE.IUniform<number>) {
  const {uWind,uHighland,uDusk,uNight,uAirK}=worldUniforms();
  return new THREE.ShaderMaterial({
    uniforms:{uWind,uHighland,uDusk,uNight,uAirK,uClock:clock},
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform vec4 uWind;
      uniform float uClock, uAirK;
      varying float vAlpha;
      void main(){
        float t=position.y;
        float a=position.x+uClock*uv.y+t*4.5;
        float h=fract(uClock*.32*uv.y+uv.x+t*.37);
        float pinch=sin(t*3.14159);
        float r=1.6+1.09*h+.58*uv.y+position.z*.093*pinch;
        vec3 p=vec3(cos(a)*r, h*${COLUMN_RISE.toFixed(1)}+.13, sin(a)*r);
        vec4 world=modelMatrix*vec4(p,1.);
        world.xz+=uWind.xy*uWind.z*h*h*1.42;
        float d=distance(world.xyz,cameraPosition);
        vAlpha=pinch*pinch*sin(h*3.14159)*exp(-d*uAirK)*(1.-smoothstep(90.,181.,d));
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      uniform float uHighland,uDusk,uNight;
      varying float vAlpha;
      void main(){
        vec3 c=mix(vec3(.43,.93,1.),vec3(1.,.61,.25),uDusk);
        gl_FragColor=vec4(c*(1.25+.62*uNight),vAlpha*.51*uHighland);
      }`,
  });
}

const DEFER_WAYSIDE = Symbol('defer wayside construction');

/** Geometry belongs to the parent FrontierLandmarks tree, including disposal.
 * Shared paint is released here, after the last district has gone away. */
export class WaysideWonders {
  private readonly clock={value:0};
  private readonly wind=windPaint(this.clock);
  private readonly goldwork=ruinPaint(true,false);
  private readonly zones:THREE.Mesh[]=[];
  private readonly lanes:THREE.Group[]=[];

  constructor(parent:THREE.Group, terrain:HeightAt, compact:boolean, paint:THREE.Material, solids:Obstacle[],
    mode?:typeof DEFER_WAYSIDE) {
    if (mode===DEFER_WAYSIDE) return;
    const steps=this.populate(parent,terrain,compact,paint,solids);
    while (!steps.next().done) { /* synchronous callers */ }
  }

  static *assemble(parent:THREE.Group,terrain:HeightAt,compact:boolean,paint:THREE.Material,
    solids:Obstacle[]): Generator<void,WaysideWonders> {
    const wayside=new WaysideWonders(parent,terrain,compact,paint,solids,DEFER_WAYSIDE);
    return yield* wayside.populate(parent,terrain,compact,paint,solids);
  }

  private *populate(parent:THREE.Group,terrain:HeightAt,compact:boolean,paint:THREE.Material,
    solids:Obstacle[]): Generator<void,WaysideWonders> {
    const before=solids.length;
    let complete=false;
    try {
      yield;
      yield* this.build(parent,terrain,compact,paint,solids);
      complete=true;
      return this;
    } finally {
      if (!complete) {
        // Completed groups normally belong to FrontierLandmarks. Roll back
        // only this attempt, preserving any pre-existing parent children.
        for(const object of [...this.zones,...this.lanes]) {
          object.removeFromParent();
          object.traverse(node=>{ if(node instanceof THREE.Mesh)node.geometry.dispose(); });
        }
        solids.length=before;
        this.dispose();
      }
    }
  }

  private *build(parent:THREE.Group,terrain:HeightAt,compact:boolean,paint:THREE.Material,solids:Obstacle[]) {
    const floor:HeightAt=(x,z)=>windDeck(x,z)??highCastleFloor(x,z)??marketFloor(x,z)??strongholdFloor(x,z)??terrain(x,z);
    const tiles=new Map<string,Craft>();
    for(const {index:i,mark,stop,edition,tile:key} of trailPlacements(TRAIL_MARKS,TRAIL_STOPS)) {
      let tile=tiles.get(key);
      if(!tile){ tile=new Craft(compact); tiles.set(key,tile); }
      yield;
      if (!stop) yield* detail(tile,mark,i,floor,solids);
      else {
        const {x,z}=mark;
        const city=marketFloor(x,z)!==undefined || highCastleFloor(x,z)!==undefined;
        const paved=city || onHarborDeck(x,z) || windDeck(x,z)!==undefined || strongholdFloor(x,z)!==undefined;
        const signal=i<0 ? undefined : !city && i%6===5 ? 'vane' : 'lamp';
        yield* trailVignette(tile,stop,floor,solids,paved,signal,edition);
      }
    }
    for(const [key,tile] of tiles) {
      yield;
      const mesh=new THREE.Mesh(yield* tile.finishSteps(),paint);
      mesh.name='trail-verge-'+key;
      mesh.castShadow=true;
      mesh.receiveShadow=true;
      parent.add(mesh);
      this.zones.push(mesh);
    }
    this.wind.forceSinglePass=true;
    for(const path of SKY_PASSAGES) {
      yield;
      const frame=new THREE.Group();
      frame.name='sky-passage-'+path.id;
      frame.position.set(path.x,path.y,path.z);
      frame.rotation.y=Math.atan2(path.dx,path.dz);
      const gates=new THREE.Mesh(yield* airGates(path,floor),this.goldwork);
      gates.name='star-rings';
      gates.receiveShadow=true;
      frame.add(gates);
      this.lanes.push(frame);
      parent.add(frame);
      yield;
      const column=new THREE.Mesh(yield* windRibbons(),this.wind);
      column.name='updraft';
      frame.add(column);
    }
  }

  update(dt:number,feet:THREE.Vector3) {
    this.clock.value+=dt;
    for(const tile of this.zones) {
      const sphere=tile.geometry.boundingSphere!;
      tile.visible=sphere.center.distanceToSquared(feet)<(184+sphere.radius)**2;
    }
    for(const lane of this.lanes)lane.visible=lane.position.distanceToSquared(feet)<334**2;
  }

  dispose() {
    this.wind.dispose();
    this.goldwork.dispose();
    this.lanes.length=this.zones.length=0;
  }
}
