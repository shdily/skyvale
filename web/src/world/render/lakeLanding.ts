import * as THREE from 'three';
import { Craft, WOOD, marketPaint } from './marketCraft';
import { landingHeather, mooringLines, plankCourse, shorePile } from './lakeLandingCraft';
import { LandingRibbons } from './lakeLandingRibbons';
import type { HeightAt } from './renderedGround';

// A short approach is let into the bank. Both the rendered terrain and the
// analytic walking surface meet the same continuous plane above the planks.
export const LAKE_LANDING = {
  x:223, root:-43.8, tip:-49.5, half:1.35,
  approach:-43.46, height:-.394, grade:.032,
  stop:{x:223,z:-48.5},
} as const;
const deck=LAKE_LANDING, axis=deck.x;
const surface=(z:number)=>deck.height+(z-deck.root)*deck.grade;
const rows=[-44.36,-45.98,-47.6,-49.22] as const;
const rail=1.326;
const brass='#e4a749', dark='#512e26';
const pole={x:axis+rail,z:rows[2],y:3.86};
type Obstacle={
  x:number;z:number;radius:number;top:number;
  footing?:{halfX:number;halfZ:number};
};

/** Low jetty on the south shore of Mirror Lake. One stable timber batch,
 * one small deforming silken vane. The shared paint already handles fog,
 * receiver shadows, local lights, lightning and both reflection passes. */
export class LakeLanding {
  readonly group=new THREE.Group();
  readonly obstacles:Obstacle[]=[];
  readonly paving:{x:number;z:number;radius:number}[]=[];
  private readonly paint=marketPaint();
  private ribbons?:LandingRibbons;
  private disposed=false;
  private constructor() { this.group.name='镜湖南岸·系风汀'; }

  static *assemble(ground:HeightAt,compact=false):Generator<void,LakeLanding> {
    const site=new LakeLanding();
    let complete=false;
    try {
      yield;
      yield* site.build(ground,compact);
      complete=true;
      return site;
    } finally {
      if(!complete)site.dispose();
    }
  }

  private *build(ground:HeightAt,compact:boolean) {
    const c=new Craft(compact);
    const length=deck.approach-deck.tip;
    const depth=(deck.approach+deck.tip)*.5;
    const angle=-Math.atan(deck.grade);
    for(const offset of [-1.12,0,1.12]) {
      c.box(dark,axis+offset,surface(depth)-.215,depth,.165,.224,length-.05,WOOD,0,0,angle);
    }
    const count=23, pitch=length/count;
    for(let i=0;i<count;i++){
      const z=deck.approach-(i+.5)*pitch;
      yield;
      yield* plankCourse(c,axis,z,surface(z),deck.grade,deck.half,pitch,i);
    }
    for(const [i,z] of rows.entries()){
      const y=surface(z);
      c.box('#74402c',axis,y-.391,z,2.87,.172,.187,WOOD);
      for(const sign of [-1,1]){
        yield;
        const x=axis+sign*rail;
        const vane=i===2 && sign===1;
        const floor=ground(x,z)-.34,head=y+(vane?1.03:.91);
        yield* shorePile(c,x,z,floor,y,head);
        c.beam('#8f4e31',[x,y-.68,z],[axis+sign*.77,y-.28,z],.116);
        this.obstacles.push({x,z,radius:.174,top:vane?pole.y+.368:head+.02});
      }
    }
    for(const sign of [-1,1]) {
      const x=axis+sign*rail;
      yield* mooringLines(c,x,rows,surface);
      for(let i=1;i<rows.length;i++){
        const a=rows[i-1],b=rows[i],halfZ=(a-b)*.5;
        this.obstacles.push({x,z:(a+b)*.5,radius:halfZ+.006,top:surface(a)+.75,
          footing:{halfX:.045,halfZ}});
      }
    }
    yield;
    const base=surface(pole.z)+.97;
    c.column('#a4602c',pole.x,(pole.y+base)*.5,pole.z,.054,pole.y-base,WOOD);
    for(const y of [base+.17,base+.33,pole.y-1.04,pole.y-.73,pole.y-.14,pole.y-.05]){
      c.column(brass,pole.x,y,pole.z,.078,.05);
    }
    c.column('#2c7774',pole.x,pole.y-.4,pole.z,.060,.44);
    c.taper('#f4b848',pole.x,pole.y+.03,pole.z,.139,.126);
    c.puff('#fff1b2',pole.x,pole.y+.168,pole.z,.102,.121,.102);
    c.cone(brass,pole.x,pole.y+.303,pole.z,.069,.129);
    for(const z of [-43.88,-45.52,-47.16,-48.8])this.paving.push({x:axis,z,radius:1.61});
    yield* landingHeather(c,ground,this.obstacles);
    const timber=new THREE.Mesh(yield* c.finishSteps(),this.paint);
    timber.name='镜湖·栈板与石楠';
    timber.castShadow=!compact;
    timber.receiveShadow=true;
    timber.matrixAutoUpdate=false;
    this.group.add(timber);
    yield;
    this.ribbons=yield* LandingRibbons.assemble(this.paint,pole);
    this.group.add(this.ribbons.mesh);
  }

  heightAt(x:number,z:number,ground:number) {
    if(x<axis-deck.half || x>axis+deck.half || z>deck.approach || z<deck.tip)return ground;
    return Math.max(ground,surface(z));
  }

  update(dt:number,feet:Pick<THREE.Vector3,'x'|'z'>) {
    if(dt<=0 || !this.ribbons)return;
    this.ribbons.update(dt,feet);
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    this.group.removeFromParent();
    for(const mesh of this.group.children)if(mesh instanceof THREE.Mesh)mesh.geometry.dispose();
    this.ribbons=undefined;
    this.group.clear();
    this.paint.dispose();
    this.paving.length=this.obstacles.length=0;
  }
}
