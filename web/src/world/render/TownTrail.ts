import * as THREE from 'three';
import { CITY_VISITS, type CityStop } from '../graph/cityGuide';
import { SETTLEMENTS, settlementAt } from '../graph/outerRanges';
import { straightWalk, streetHeight, streetRoute, type StreetPoint } from '../graph/streetRoute';
import { TownRun, type RunStatus } from '../rpg/townRun';
import type { RunId, TownLife } from '../rpg/townLife';
import type { HeightAt } from './renderedGround';

const gold=new THREE.Color('#ffcf52'), sky=new THREE.Color('#65ffee');
const red=new THREE.Color('#e83630'), pearl=new THREE.Color('#fffbd0');
const yAxis=new THREE.Vector3(0,1,0);

function pennant() {
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute([
    -.4,0,-.26, 0,0,0, .4,0,-.26, 0,0,.5,
  ],3));
  geom.setIndex([0,1,3,1,2,3]);
  return geom;
}

/** Wayfinding is part of the street scene. Mesh counts are independent
 * of the number of quests, residents or distance to the destination. */
export class TownTrail {
  readonly group=new THREE.Group();
  private readonly paint=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,toneMapped:false});
  private readonly gems=new THREE.InstancedMesh(new THREE.OctahedronGeometry(),this.paint,96);
  private readonly arrows=new THREE.InstancedMesh(pennant(),this.paint,24);
  private readonly rings=new THREE.InstancedMesh(new THREE.TorusGeometry(2.44,.09,6,60),this.paint,3);
  private readonly dummy=new THREE.Object3D();
  private age=0;
  private route:StreetPoint[]=[];
  private previous?:StreetPoint;
  private refresh=0;
  private lastX=Infinity;
  private lastZ=Infinity;
  run?:TownRun;
  waypoint?:StreetPoint;
  constructor(private readonly ground:HeightAt) {
    this.group.name='灯会 · 街道指引';
    this.group.userData.dynamicMatrix=true;
    for(const m of [this.gems,this.arrows,this.rings]){
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled=false;
      m.setColorAt(0,gold);
      m.count=0;
      this.group.add(m);
    }
  }
  start(job:RunId,feet:StreetPoint) {
    this.run=new TownRun(job,feet);
    this.previous=undefined;
    return this.run.status;
  }
  cancel(){
    this.run=undefined;
    this.previous=undefined;
    this.waypoint=undefined;
  }
  private draw(m:THREE.InstancedMesh,color:THREE.Color,x:number,y:number,z:number,
    sx:number,sy=sx,sz=sx,heading=0) {
    const obj=this.dummy;
    obj.position.set(x,y,z);
    obj.scale.set(sx,sy,sz);
    obj.quaternion.setFromAxisAngle(yAxis,heading);
    obj.updateMatrix();
    m.setMatrixAt(m.count,obj.matrix);
    m.setColorAt(m.count++,color);
  }
  private groundAt(p:StreetPoint){return streetHeight(p)??this.ground(p.x,p.z);}
  private directions(p:StreetPoint,goal:CityStop | undefined,dt:number) {
    const target=this.run?.target??goal;
    this.waypoint=undefined;
    if(!target) {this.previous=undefined;return;}
    const city=goal?.street??(this.run?.job==='courier'?'bell-market':'cloud-crown');
    if(settlementAt(p.x,p.z,2)?.id!==city) {
      this.previous=undefined;
      this.waypoint=SETTLEMENTS.find(s=>s.id===city)!.landing;
      return;
    }
    if(!this.run && Math.hypot(target.x-p.x,target.z-p.z)<1.1)return;
    this.refresh-=dt;
    if(target!==this.previous || (this.refresh<=0 && Math.hypot(p.x-this.lastX,p.z-this.lastZ)>1.15)){
      this.route=streetRoute(city,p,target);
      this.previous=target;
      this.refresh=.28;
      this.lastX=p.x;this.lastZ=p.z;
    }
    if(this.route.length>1&&Math.hypot(this.route[0].x-p.x,this.route[0].z-p.z)<1.75&&straightWalk(p,this.route[1],.46))
      this.route.shift();
    this.waypoint=this.route[0]??target;
    let a=p,u=1.15+(this.age*1.55)%2.1;
    for(const b of this.route) {
      const dx=b.x-a.x,dz=b.z-a.z;
      const len=Math.hypot(dx,dz);
      const yaw=Math.atan2(dx,dz);
      while(u<len && this.arrows.count<22){
        const x=a.x+dx*u/len,z=a.z+dz*u/len;
        const s=this.arrows.count<14?.94:.7;
        this.draw(this.arrows,this.arrows.count%3?sky:pearl,x,this.groundAt({x,z})+.19,z,s,1,s,yaw);
        u+=2.1;
      }
      u-=len;
      if(this.arrows.count>=22)break;
      a=b;
    }
  }
  private gate(a:StreetPoint,b:StreetPoint,active:boolean) {
    const yaw=Math.atan2(b.x-a.x,b.z-a.z);
    const y=this.groundAt(b)+1.85;
    this.draw(this.rings,active?gold:sky,b.x,y,b.z,1,1,1,yaw);
    if(!active)return;
    this.draw(this.rings,pearl,b.x,y,b.z,1.095,1.095,.5,yaw);
    for(let i=0;i<10;i++){
      const t=i*Math.PI*.2+this.age*.5;
      const r=Math.cos(t)*2.6;
      this.draw(this.gems,i%2?red:gold,b.x+r*Math.cos(yaw),y+Math.sin(t)*2.6,b.z-r*Math.sin(yaw),.18,.26,.18,yaw);
    }
    this.draw(this.gems,red,b.x,y+3.25,b.z,.45,.59,.45,this.age);
  }
  update(dt:number,p:THREE.Vector3,reduced:boolean,book:TownLife|undefined,stop:CityStop|undefined,grounded:boolean):RunStatus|undefined {
    if(!reduced)this.age+=dt;
    const status=this.run?.advance(dt,p,grounded);
    if(status?.score||status?.message)this.cancel();
    const inCity=settlementAt(p.x,p.z,6);
    this.group.visible=!!inCity;
    if(!inCity&&!this.run&&!stop){this.waypoint=undefined;this.previous=undefined;return status;}
    this.gems.count=this.rings.count=this.arrows.count=0;
    this.directions(p,this.run?undefined:stop,dt);
    if(this.run){
      this.gate(this.run.from,this.run.target,true);
      if(this.run.ahead)this.gate(this.run.target,this.run.ahead,false);
    }else if(inCity) {
      for(let i=0;i<CITY_VISITS.length;i++) {
        const host=CITY_VISITS[i],a=host.npc;
        if(inCity.id!==host.street || (a.x-p.x)**2+(a.z-p.z)**2>44**2)continue;
        const y=a.y+3.04+.115*Math.sin(this.age*2.1+i),v=host===stop?1.38:1;
        const done=book?.seals[host.job];
        this.draw(this.gems,done?sky:red,a.x,y,a.z,.26*v,.4*v,.26*v,this.age);
        this.draw(this.gems,done?pearl:gold,a.x,y+.05,a.z,.36*v,.14*v,.36*v,-this.age);
        this.draw(this.gems,gold,a.x,y-.5*v,a.z,.08*v,.1*v,.08*v);
      }
    }
    if(inCity&&book?.seals.sanctum&&grounded) {
      for(let i=0;i<12;i++){
        const t=this.age*1.25+i*Math.PI/6,w=1.06+.095*Math.sin(3*t);
        const x=p.x+w*Math.cos(t),z=p.z+w*Math.sin(t),y=p.y+.26+.14*Math.sin(2*t);
        this.draw(this.gems,i%3?gold:pearl,x,y,z,.052,.15,.052,t);
        if(i%3===0)this.draw(this.gems,pearl,x,y,z,.135,.04,.135,t);
      }
    }
    for(const mesh of [this.gems,this.rings,this.arrows]){
      mesh.visible=!!mesh.count;
      if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor!.needsUpdate=true;
    }
    return status;
  }
  dispose() {
    for(const m of [this.gems,this.rings,this.arrows]){m.dispose();m.geometry.dispose();}
    this.paint.dispose();
  }
}
