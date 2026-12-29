import * as THREE from 'three';
import type { FAR_SITES } from '../graph/outerRanges';
import type { HeightAt } from './renderedGround';
import { Craft, LAMP, type Point } from './marketCraft';
import { patchPainterlyAir } from './painterly/globalAir';

export type FarSite = (typeof FAR_SITES)[number];
type Body = { x:number; z:number; radius:number; top:number; coping?:{ y:number;radius:number };
  footing?:{halfX:number; halfZ:number} };
type Animate = (time:number, height:number, viewer?:Readonly<THREE.Vector3>)=>void;
export const pi=Math.PI, tau=2*pi;
export const brass='#e9af51', midnight='#142d56', litGold='#ffca68', ivory='#fff1d4';
export const circle=(x:number,y:number,z:number,r:number,a:number):Point=>[x+r*Math.sin(a),y,z+r*Math.cos(a)];

/** Geometry lives only near the player. Register the footings up front so a
 * saved position, chart landing or camera sweep never sees a missing solid. */
export class ScenicPlan {
  readonly solids:Body[]=[];
  readonly paint:((scene:ScenicBatch)=>void)[]=[];
  private readonly cos:number;
  private readonly sin:number;
  constructor(readonly site:FarSite, private readonly height:HeightAt) {
    this.cos=Math.cos(site.yaw);
    this.sin=Math.sin(site.yaw);
  }
  ground(x:number,z:number){
    return this.height(this.site.x+x*this.cos+z*this.sin,this.site.z+z*this.cos-x*this.sin)-this.site.y;
  }
  foot(u:number,v:number,radius:number,h:number,canopy?:[number,number]){
    const x=this.site.x+u*this.cos+v*this.sin,z=this.site.z+v*this.cos-u*this.sin;
    const y=this.height(x,z);
    const coping=canopy?{y:y+canopy[0],radius:canopy[1]}:undefined;
    this.solids.push({x,z,radius,top:y+h,coping});
    return y-this.site.y;
  }
  /** Thin rails run along local Z. The path planner uses a conservative
   * circle but walking and camera checks use the actual rectangular span. */
  rail(u:number,v:number,halfX:number,halfZ:number,h:number) {
    const x=this.site.x+u*this.cos+v*this.sin,z=this.site.z+v*this.cos-u*this.sin;
    this.solids.push({x,z,radius:Math.hypot(halfX,halfZ),top:this.height(x,z)+h,footing:{
      halfX:Math.abs(halfX*this.cos)+Math.abs(halfZ*this.sin),
      halfZ:Math.abs(halfX*this.sin)+Math.abs(halfZ*this.cos),
    }});
  }
}

/** One shared atlas material. Each separately moving part adds one draw. */
export class ScenicBatch {
  readonly group=new THREE.Group();
  readonly fixed:Craft;
  private readonly motion:Animate[]=[];
  private readonly cleanup: Array<() => void> = [];
  private time=0;
  constructor(readonly plan:ScenicPlan, readonly compact:boolean, private readonly material:THREE.Material) {
    const {site}=plan;
    this.group.position.set(site.x,site.y,site.z);
    this.group.rotation.y=site.yaw;
    this.group.name=site.name;
    this.group.updateMatrix();
    this.group.matrixAutoUpdate=false;
    this.fixed=new Craft(compact);
    for(const draw of plan.paint)draw(this);
    const fixedMesh=this.part(this.fixed,site.id);
    fixedMesh.updateMatrix();
    fixedMesh.matrixAutoUpdate=false;
    patchPainterlyAir(this.group,true);
    this.update(0,site.y);
  }
  part(c:Craft,name:string,shadow=true) {
    const geo=c.finish();
    geo.computeBoundingSphere();
    const mesh=new THREE.Mesh(geo,this.material);
    mesh.name=name;
    mesh.castShadow=shadow && !this.compact;
    this.group.add(mesh);
    return mesh;
  }
  animate(tick:Animate) { this.motion.push(tick); }
  onDispose(release: () => void) { this.cleanup.push(release); }
  update(dt:number,playerY:number,viewer?:Readonly<THREE.Vector3>) {
    this.time+=dt;
    for(const tick of this.motion)tick(this.time,playerY-this.plan.site.y,viewer);
  }
  dispose(){
    for(const release of this.cleanup) release();
    this.cleanup.length = 0;
    for(const o of this.group.children) if(o instanceof THREE.Mesh) o.geometry.dispose();
    this.group.clear();
    this.motion.length=0;
  }
}

export function lantern(c:Craft,x:number,y:number,z:number,r:number,shade=litGold){
  c.jewel(shade,x,y,z,r,r*1.32,r,LAMP);
  for(const sign of [-1,1])c.box(midnight,x,y+sign*r,z,1.1*r,.32*r,1.1*r,0,0,pi/4);
  c.beam(brass,[x,y-1.05*r,z],[x,y-2.05*r,z],.19*r);
}

// Each light cluster has a different drift without an individual scene node.
export function fireflies(scene:ScenicBatch,shade:string,y:number,depth:number) {
  const glow=new Craft(scene.compact);
  for(let i=0;i<(scene.compact?42:92);i++){
    const a=i*2.39996,r=3+11*Math.sqrt((i*.38197)%1);
    const x=r*Math.cos(a),z=depth+r*Math.sin(a),h=y+2.5*Math.sin(i*7.29);
    const s=.026+.063*(.5+.5*Math.sin(2.14*i));
    glow.panel(shade,LAMP,[x-s,h,z],[x,h+s*1.7,z],[x+s,h,z],[x,h-s*1.7,z]);
  }
  const swarm=scene.part(glow,'流光',false);
  scene.animate(t=>{
    swarm.position.set(Math.sin(t*.41),.43*Math.sin(t*.84),Math.cos(t*.34));
    swarm.rotation.y=.073*Math.sin(t*.37);
  });
}
