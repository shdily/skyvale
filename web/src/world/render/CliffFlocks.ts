import * as THREE from 'three';
import { CLIFF_ANCHORS } from './cliffRoutes';
import { cliffBird, cliffBirdDepth, cliffBirdPaint } from './painterly/cliffBirds';
import type { HeightAt } from './renderedGround';

type Route=(typeof CLIFF_ANCHORS)[number];
type Flight='polar'|'coast';
const clamp=THREE.MathUtils.clamp, tau=2*Math.PI;
const ease=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
const step=(x:number,to:number,rate:number,dt:number)=>x+(to-x)*(1-Math.exp(-rate*dt));

function newFlock(route:Route,id:number,size:number) {
  return {
    route,cos:Math.cos(route.yaw),sin:Math.sin(route.yaw),phase:id*2.399963,
    joined:0,reported:false,parting:-1,alert:0,gather:0,across:0,along:0,lift:0,
    ready:false,departed:false,
    birds:Array.from({length:size},(_,i)=>({
      order:i/size,seed:2.399963*(i+1)+.71*id,
      at:new THREE.Vector3(),shed:new THREE.Vector3(),yaw:0,pitch:0,bank:0,
    })),
  };
}
type Flock=ReturnType<typeof newFlock>;

/** Six independent eyries. Only the active groups write instance data.
 * Each bird, both hinged wings and its departing pinion share one draw.
 * No flight or position data survives scene disposal. */
export class CliffFlocks {
  readonly group=new THREE.Group();
  private readonly flocks:Flock[];
  private readonly mesh:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.MeshLambertMaterial>;
  private readonly depth=cliffBirdDepth();
  private readonly bounds=new THREE.Box3();
  private readonly point=new THREE.Vector3();
  private readonly previous=new THREE.Vector3();
  private readonly lead=new THREE.Vector3();
  private tracked=false;
  private readonly at:THREE.InstancedBufferAttribute;
  private readonly right:THREE.InstancedBufferAttribute;
  private readonly up:THREE.InstancedBufferAttribute;
  private readonly nose:THREE.InstancedBufferAttribute;
  private readonly beat:THREE.InstancedBufferAttribute;
  private readonly drop:THREE.InstancedBufferAttribute;
  private time=0;
  private written=0;
  private disposed=false;

  constructor(private readonly heightAt:HeightAt,compact:boolean) {
    const size=compact?5:7,capacity=CLIFF_ANCHORS.length*size;
    this.flocks=CLIFF_ANCHORS.map((a,i)=>newFlock(a,i,size));
    const g=cliffBird(compact);
    const field=(name:string,n:number)=>{
      const a=new THREE.InstancedBufferAttribute(new Float32Array(capacity*n),n);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name,a);
      return a;
    };
    this.at=field('birdAt',4);this.right=field('birdRight',3);
    this.up=field('birdUp',3);this.nose=field('birdNose',3);
    this.beat=field('birdBeat',4);this.drop=field('birdDrop',4);
    g.boundingBox=this.bounds;
    g.boundingSphere=new THREE.Sphere();
    this.mesh=new THREE.Mesh(g,cliffBirdPaint());
    this.mesh.name='雪鸢与潮鸥';
    this.mesh.customDepthMaterial=this.depth;
    this.mesh.castShadow=this.mesh.receiveShadow=true;
    this.mesh.visible=false;
    this.mesh.matrixAutoUpdate=false;
    this.group.name='cliff-flocks';
    this.group.add(this.mesh);
  }

  private part(f:Flock){
    f.parting=0;
    f.joined=0;
    f.departed=false;
    for(const b of f.birds)b.shed.copy(b.at);
  }

  private approach(f:Flock,dt:number,p:THREE.Vector3,flying:boolean):Flight|undefined {
    const a=f.route,dx=p.x-a.x,dz=p.z-a.z,dy=p.y-a.y;
    const d=Math.hypot(dx,dz),vertical=Math.abs(dy);
    if(f.parting>=0){
      f.parting+=dt;
      // Passing through the same circling flock cannot farm notifications.
      if(d>34)f.departed=true;
      if(f.parting>4.2 && f.departed){f.parting=-1;f.reported=false;}
    }
    const near=f.parting<0 && d<(f.joined>0?34:21) && vertical<(f.joined>0?19:15);
    const active=near && flying;
    let event:Flight|undefined;
    if(dt>0){
      if(active) {
        f.joined+=dt;
        if(f.joined>=1.5-1e-7&&!f.reported){
          f.reported=true;
          event=a.region==='polar'?'polar':'coast';
        }
        if(f.joined>=3.16)this.part(f);
      } else if(f.joined>0) {
        if(f.joined>.38)this.part(f);else f.joined=0;
      }
    }

    const follow=f.joined>0;
    const alarm=Math.max(near?1-ease((d-6)/15):0,follow?1:0);
    f.alert=step(f.alert,alarm,4,dt);
    f.gather=step(f.gather,follow?1:0,follow?2.1:1.25,dt);
    // Stay on the open side of the ledge. The centre travels only a short
    // distance along the coast even when a rider is diving at full speed.
    const lateral=clamp((dx+this.lead.x)*f.cos-(dz+this.lead.z)*f.sin,-15,15);
    const forward=clamp(-(dx+this.lead.x)*f.sin-(dz+this.lead.z)*f.cos,-1.6,8.5);
    const reach=follow?1:.22*f.alert;
    const rate=follow?3.5:1.12;
    const lift=clamp(dy,0,17)*(follow?1:alarm);
    const du=lateral*reach-f.across,dv=forward*reach-f.along,dh=lift-f.lift;
    const limit=follow?10.2+9.6*ease(f.joined/.6):10.2;
    const blend=Math.min(1-Math.exp(-dt*rate),dt*limit/Math.max(.001,Math.hypot(du,dv,dh)));
    f.across+=blend*du;f.along+=blend*dv;f.lift+=blend*dh;
    return event;
  }

  private place(f:Flock,dt:number,reduced:boolean,fade:number) {
    const a=f.route, polar=a.region==='polar';
    const split=f.parting<0?0:ease(f.parting/1.4)*(1-ease((f.parting-1.4)/2.8));
    const rx=9.4-3.7*f.gather+2.7*split, rz=4.35-.72*f.gather+.56*split;
    const dir=polar?1:-1;
    const speed=(polar?.62:.78)*(reduced?.53:1);
    f.phase+=speed*dt;
    for(const b of f.birds){
      const phase=dir*(f.phase+tau*b.order)+.043*Math.sin(this.time*.78+b.seed);
      const cs=Math.cos(phase),sn=Math.sin(phase);
      const u=f.across+cs*rx, v=f.along+sn*rz+split*(6.6+.62*Math.sin(b.seed));
      const x=a.x+u*f.cos-v*f.sin,z=a.z-u*f.sin-v*f.cos;
      const heave=.64*Math.sin(2*phase+b.seed)+.29*Math.sin(.87*this.time+b.seed);
      const lift=f.lift+1.1*f.alert+split*(reduced?1.2:3.05);
      const base=a.y+3.65+lift+heave;
      // Check the outstretched wingtips on the visible terrain, including
      // the higher side of the triangle when a bird banks into the cliff.
      const h=this.heightAt,r=1.14;
      const bed=Math.max(h(x,z),h(x-r,z-r),h(x+r,z-r),h(x-r,z+r),h(x+r,z+r));
      const y=Math.max(base,bed+2.45);
      const dx=f.ready?x-b.at.x:dir*(-sn*rx*f.cos-cs*rz*f.sin);
      const dz=f.ready?z-b.at.z:dir*(sn*rx*f.sin-cs*rz*f.cos);
      const track=Math.hypot(dx,dz);
      if(track>1e-6){
        const heading=Math.atan2(dx,dz);
        const turn=Math.atan2(Math.sin(heading-b.yaw),Math.cos(heading-b.yaw));
        if(!f.ready){
          b.yaw=heading;b.pitch=0;b.bank=.12*dir;
        } else {
          b.yaw+=clamp(turn,-4.8*dt,4.8*dt);
          b.pitch=step(b.pitch,clamp(Math.atan2(y-b.at.y,track),-.38,.43),4.2,dt);
          b.bank=step(b.bank,clamp(-turn*1.6,-.59,.59),4.7,dt);
        }
      }
      b.at.set(x,y,z);
      const i=this.written++,scale=(polar?.968:.771)*(.97+.048*Math.sin(b.seed))*fade;
      const ca=Math.cos(b.yaw),sa=Math.sin(b.yaw),cp=Math.cos(b.pitch),sp=Math.sin(b.pitch);
      const cb=Math.cos(b.bank),sb=Math.sin(b.bank);
      this.at.setXYZW(i,x,y,z,polar?scale:-scale);
      this.nose.setXYZ(i,sa*cp,sp,ca*cp);
      this.right.setXYZ(i,ca*cb-sa*sp*sb,cp*sb,-sa*cb-ca*sp*sb);
      this.up.setXYZ(i,-ca*sb-sa*sp*cb,cp*cb,sa*sb-ca*sp*cb);
      this.bounds.expandByPoint(b.at);

      // Gliding pauses interrupt the wing beat. A second joint lags the
      // shoulder on the recovery stroke, keeping the distal feathers supple.
      const glide=ease((Math.sin(this.time*1.6+b.seed)+.47)*1.48);
      const pulse=this.time*(polar?13.72:17.21)+b.seed;
      const energy=(reduced?.19:1)*Math.max(.17+.41*glide,f.alert,split);
      const shoulder=.11+energy*.61*Math.sin(pulse), wrist=-.124+.51*energy*Math.sin(pulse-1.29);
      this.beat.setXYZW(i,Math.cos(shoulder),Math.sin(shoulder),Math.cos(wrist),Math.sin(wrist));

      const age=(f.parting-.2*b.order)/2.55;
      if(age>0 && age<1){
        const sway=Math.sin(age*7.56+b.seed)*.61;
        const drop=this.point.set(b.shed.x+f.cos*sway-f.sin*age,
          b.shed.y-1.24*age+.12*Math.sin(age*8),b.shed.z-f.sin*sway-f.cos*age);
        this.drop.setXYZW(i,drop.x,drop.y,drop.z,age);
        this.bounds.expandByPoint(drop);
      } else this.drop.setXYZW(i,x,y,z,0);
    }
    f.ready=true;
  }

  update(dt:number,position:THREE.Vector3,flying:boolean,reduceMotion:boolean):Flight|undefined {
    if(this.disposed)return;
    const delta=Number.isFinite(dt)?clamp(dt,0,.25):0;
    if(delta>0){
      if(this.tracked){
        this.lead.subVectors(position,this.previous);
        this.lead.y=0;
        if(this.lead.lengthSq()>(64*delta)**2)this.lead.set(0,0,0);
        else this.lead.multiplyScalar(.3/delta).clampLength(0,7.2);
      }
      this.previous.copy(position);
      this.tracked=true;
    }
    this.time+=delta*(reduceMotion?.48:1);
    this.written=0;
    this.bounds.makeEmpty();
    let event:Flight|undefined;
    for(const f of this.flocks){
      const d=Math.hypot(position.x-f.route.x,position.z-f.route.z,position.y-f.route.y);
      if(d>=430){
        f.ready=false;f.joined=0;f.reported=false;f.parting=-1;
        f.alert=f.gather=f.lift=f.across=f.along=0;
        continue;
      }
      const arrived=this.approach(f,delta,position,flying);
      if(arrived)event=arrived;
      this.place(f,delta,reduceMotion,1-ease((d-345)/85));
    }
    this.mesh.visible=this.written>0;
    this.mesh.geometry.instanceCount=this.written;
    if(this.written>0){
      this.bounds.expandByScalar(1.31).getBoundingSphere(this.mesh.geometry.boundingSphere!);
      for(const a of [this.at,this.right,this.up,this.nose,this.beat,this.drop])a.needsUpdate=true;
    }
    return event;
  }

  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.depth.dispose();
    this.group.clear();
    this.flocks.length=0;
  }
}
