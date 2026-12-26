import type { Object3D, Vector3 } from 'three';
import type { GroundTravelController } from '../render/GroundTravelController';

export type CompanionRange = Pick<GroundTravelController,'canExploreWithPet'|'petPathClear'>;

/** A companion picks a short outing, looks around and turns back to its
 * owner. Keep the destination in world coordinates, so turning the camera
 * and pivoting the player never drag the pet around in a circle. */
export class CompanionRoam {
  private x=0;
  private z=0;
  private targetX=0;
  private targetZ=0;
  private heading=0;
  private timer=2.6;
  private sequence=0;
  private phase:'following'|'wandering'|'looking'|'returning'='following';
  private leg=0;
  private returnArc = NaN;
  private returnRadius = 0;
  bow=0;
  turning=0;
  pace=0;

  get activity() { return this.phase; }

  reset() {
    this.phase='following';
    this.timer=2.6;
    this.bow=this.pace=this.turning=0;
    this.leg=0;
    this.returnArc=NaN;
  }

  private choose(owner:Object3D, range:CompanionRange, hover:boolean) {
    const {x,z}=owner.position;
    // Low discrepancy samples give a different heading and distance on
    // successive outings. Prefer points in front, to either side of the trail.
    for(let i=0;i<6;i++) {
      const n=++this.sequence;
      const scatter=(n*.61803399)%1-.5;
      // Keep the traveller's silhouette open. The pet may cross ahead,
      // but it looks around at the side of the trail, clear of the backpack.
      const arc=Math.sign(scatter)*(.56+1.68*Math.abs(scatter));
      const yaw=owner.rotation.y+arc;
      const distance=(hover?1.72:1.48)+(n*.41421356%1)*.88;
      const tx=x+Math.sin(yaw)*distance, tz=z+Math.cos(yaw)*distance;
      if(Math.hypot(tx-this.x,tz-this.z)<.87)continue;
      const dx=tx-this.x,dz=tz-this.z;
      const along=Math.max(0,Math.min(1,((x-this.x)*dx+(z-this.z)*dz)/(dx*dx+dz*dz)));
      if(Math.hypot(this.x+dx*along-x,this.z+dz*along-z)<.72)continue;
      if(!range.petPathClear(this.x,this.z,tx,tz,hover))continue;
      this.targetX=tx;
      this.targetZ=tz;
      this.phase='wandering';
      this.leg++;
      return true;
    }
    return false;
  }

  step(owner:Object3D|null, local:Vector3, range:CompanionRange|undefined,
       dt:number, speed:number, hover:boolean) {
    if(!owner || !range?.canExploreWithPet || dt<=0) {this.reset();return;}
    const yaw=owner.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
    const {x,z}=owner.position;
    const homeX=x+c*local.x+s*local.z,homeZ=z-s*local.x+c*local.z;
    const moving=speed>.22;
    const step=Math.min(dt,.085);
    if(this.phase==='following') {
      if(moving) {this.timer=1.9;return;}
      this.timer-=step;
      if(this.timer>0)return;
      this.x=homeX;
      this.z=homeZ;
      this.heading=yaw;
      this.leg=0;
      if(!this.choose(owner,range,hover)) {this.timer=2.2;return;}
    }
    const separation=Math.hypot(this.x-x,this.z-z);
    if(separation>3.45) {this.reset();return;}
    if(moving || separation>2.72)this.phase='returning';
    let look=this.heading;
    let bow=0;
    this.pace=0;
    if(this.phase==='looking') {
      this.timer-=step;
      const t = 1 - Math.max(0,this.timer)/1.68;
      bow=Math.sin(t*Math.PI)**2;
      // Sniff the flowers, then look over one shoulder toward the traveller.
      if(t>.5)look=Math.atan2(x-this.x,z-this.z);
      if(this.timer<=0 && (this.leg>=2 || !this.choose(owner,range,hover)))this.phase='returning';
    } else if (this.phase==='returning' && !hover) {
      // A straight chord to a moving side slot can run right through the
      // traveller. Orbit in the owner's frame, turn clear of the backpack,
      // then close the last gap. Check each step against the ground too.
      const homeRadius = Math.hypot(local.x,local.z);
      const homeAngle = Math.atan2(local.z,local.x)-yaw;
      if (!Number.isFinite(this.returnArc)) {
        const arc = Math.atan2(this.z-z,this.x-x)-homeAngle;
        this.returnArc = Math.atan2(Math.sin(arc),Math.cos(arc));
        this.returnRadius = separation;
      }
      const arcStep = Math.sign(this.returnArc)*Math.min(Math.abs(this.returnArc),3.4*step);
      this.returnArc -= arcStep;
      const radius = !this.returnArc && Math.abs(this.turning)<.08 ? homeRadius : 1.68;
      this.returnRadius += Math.max(-3.2*step,Math.min(3.2*step,radius-this.returnRadius));
      const a = homeAngle+this.returnArc;
      const nx=x+this.returnRadius*Math.cos(a), nz=z+this.returnRadius*Math.sin(a);
      if (!range.petPathClear(this.x,this.z,nx,nz,false) ||
          (radius===homeRadius && Math.abs(this.returnRadius-radius)<.001)) {this.reset();return;}
      this.pace = Math.hypot(nx-this.x,nz-this.z)/step;
      look = this.returnArc ? Math.atan2(nx-this.x,nz-this.z) : yaw;
      this.x=nx;
      this.z=nz;
    } else {
      const returning=this.phase==='returning';
      const tx=returning?homeX:this.targetX,tz=returning?homeZ:this.targetZ;
      const d=Math.hypot(tx-this.x,tz-this.z);
      if(returning && d<Math.max(.071,(speed+1)*step)) {
        // Match a moving formation before turning. The target advances by
        // one walking step each tick and never stops exactly under the pet.
        this.x=tx;
        this.z=tz;
        this.pace=speed;
        look=yaw;
        if(Math.abs(this.turning)<.08) {this.reset();return;}
      } else if(d<.035) {
        this.phase='looking';
        this.timer=1.68;
      } else {
        const run=returning ? Math.max(3.2,speed+3.4) : hover?1.83:1.41;
        look=Math.atan2(tx-this.x,tz-this.z);
        const t=Math.min(1,step*run/d);
        const nx=this.x+(tx-this.x)*t,nz=this.z+(tz-this.z)*t;
        // Excursions are checked once when chosen. A moving target needs
        // to be checked again on the way back, especially at door jambs.
        if(returning && !range.petPathClear(this.x,this.z,nx,nz,hover)) {this.reset();return;}
        this.x=nx;
        this.z=nz;
        this.pace=d*t/step;
      }
    }
    this.bow=bow;
    const turn=Math.atan2(Math.sin(look-this.heading),Math.cos(look-this.heading));
    this.heading+=turn*(1-Math.exp(-step*10));
    this.turning=Math.atan2(Math.sin(this.heading-yaw),Math.cos(this.heading-yaw));
    local.x=c*(this.x-x)-s*(this.z-z);
    local.z=s*(this.x-x)+c*(this.z-z);
    if(hover)local.y+=.08*this.pace-.30*bow;
  }
}
