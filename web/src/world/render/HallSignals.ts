import * as THREE from 'three';
import type {HallKey, HallProgress, SwitchSide} from '../rpg/hallStudies';
import {SUMMIT, SUN_DIAL} from './heroSites';
import {HALLS} from './strongholdSites';
import {relicPaint} from './painterly/relic';

interface Target {
  key:HallKey;
  position:THREE.Vector3;
  yaw:number;
  color:number;
}
const palette={quay:0xffb74c,orrery:0x66eaff,tempest:0xc096ff,summit:0xfad786};

// Three facets sleep above each instrument. Restore their state on arrival.
// A single instanced draw also carries the moving trace from the companion.
export class HallSignals {
  private readonly gems=new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1),
    relicPaint('crystal',0xffffff,0xa2bdd5,.36), 23,
  );
  private readonly targets:Target[]=[];
  private readonly pen=new THREE.Object3D();
  private readonly start=new THREE.Vector3();
  private readonly end=new THREE.Vector3();
  private readonly spot=new THREE.Vector3();
  private readonly tint=new THREE.Color();
  private elapsed=0;
  private time=0;
  private side:SwitchSide=0;
  private progress:HallProgress={};
  private active:Target|undefined;
  private success=false;
  private delivered=0;
  private resting=false;
  constructor(group:THREE.Group, summitFloor:number) {
    for(const h of HALLS){
      this.targets.push({key:h.id,color:palette[h.id],yaw:h.east?Math.PI/2:0,
        position:new THREE.Vector3(h.x+(h.east?h.table:0),h.floor+(h.id==='tempest'?3.87:3.53),
          h.z+(h.east?0:h.table))});
    }
    for(const side of [-1,1]){
      const u=side*SUN_DIAL.x*SUMMIT.scale, v=SUN_DIAL.z*SUMMIT.scale;
      const x=SUMMIT.x+u*Math.cos(SUMMIT.yaw)+v*Math.sin(SUMMIT.yaw);
      const z=SUMMIT.z-u*Math.sin(SUMMIT.yaw)+v*Math.cos(SUMMIT.yaw);
      this.targets.push({key:'summit',color:side>0?palette.summit:0x68dbff,yaw:SUMMIT.yaw,
        position:new THREE.Vector3(x,summitFloor+3.62,z)});
    }
    this.gems.name='hall-relay';
    this.gems.frustumCulled=false;
    this.gems.visible=false;
    this.gems.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gems.setColorAt(0,this.tint);
    this.gems.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    group.add(this.gems);
  }
  sync(progress:HallProgress) {
    this.progress=progress;
    this.resting=false;
  }
  send(source:THREE.Object3D,side:SwitchSide,success:boolean,stage:number) {
    if(!this.active)return;
    source.getWorldPosition(this.start);
    this.start.y+=.52;
    this.elapsed=.001;
    this.side=side;
    this.success=success;
    this.delivered=stage;
    this.resting=false;
  }
  update(dt:number,feet:THREE.Vector3,reduced:boolean) {
    const nearby=this.targets.find(t=>Math.abs(feet.x-t.position.x)<14 && feet.distanceToSquared(t.position)<13*13 &&
      (t.key!=='summit'||(feet.x-SUMMIT.x)*(t.position.x-SUMMIT.x)>0));
    if(nearby!==this.active){
      this.active=nearby;
      this.gems.visible=!!nearby;
      this.elapsed=0;
      this.resting=false;
    }
    if(!nearby||reduced&&this.resting)return;
    this.resting=reduced;
    this.time+=dt;
    const {position,yaw,color,key}=nearby;
    if(this.elapsed>0)this.elapsed+=dt;
    const pulse=this.elapsed>0 && this.elapsed<.74 && !reduced;
    const clock=reduced?0:this.time;
    const solved=this.progress[key]??0;
    let count=0;
    const put=(pos:THREE.Vector3,size:number,spin:number,hex:number)=>{
      this.pen.position.copy(pos);
      this.pen.rotation.set(.1,spin,.08);
      this.pen.scale.set(size*.72,size*1.52,size*.72);
      this.pen.updateMatrix();
      this.gems.setMatrixAt(count,this.pen.matrix);
      this.gems.setColorAt(count++,this.tint.setHex(hex));
    };
    for(let i=0;i<3;i++){
      const offset=(i-1)*.69;
      this.spot.copy(position);
      this.spot.x+=offset*Math.cos(yaw);
      this.spot.z-=offset*Math.sin(yaw);
      this.spot.y+=i===1 ? .23 : 0;
      if(!reduced)this.spot.y+=.054*Math.sin(clock*1.6+i);
      const here=i===this.delivered;
      const lit=i<solved && !(pulse&&here&&this.success&&this.elapsed<.46);
      if(here)this.end.copy(this.spot);
      const accent=pulse&&here?Math.sin(this.elapsed/.74*Math.PI)*.092:0;
      put(this.spot,(lit ? .16 : .113)+accent,clock+.6*i,
        pulse&&here&&!this.success?0xfc765c:lit?color:0x45638a);
    }
    if(pulse){
      const flip=this.side?1:-1;
      const amount=Math.min(1,this.elapsed/.53);
      for(let j=0;j<20;j++){
        const f=this.elapsed*2-j*.022;
        if(f<=0||f>=1)continue;
        const arc=Math.sin(f*Math.PI);
        this.spot.lerpVectors(this.start,this.end,f);
        this.spot.y+=.9*arc;
        this.spot.x+=Math.cos(yaw)*flip*arc*1.13;
        this.spot.z-=Math.sin(yaw)*flip*arc*1.13;
        put(this.spot,(.12-j*.0045)*(.65+.35*amount),clock+j*.29,this.success?color:0xfd8361);
      }
    }
    this.gems.count=count;
    this.gems.instanceMatrix.needsUpdate=true;
    this.gems.instanceColor!.needsUpdate=true;
  }
}
