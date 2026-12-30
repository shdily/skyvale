import type { Object3D, Vector3 } from 'three';
import type { GroundTravelController } from '../render/GroundTravelController';
import type { CompanionBody } from './companionSpace';

export type CompanionRange = Pick<GroundTravelController,'canExploreWithPet'|'petPathClear'> &
  Partial<Pick<GroundTravelController,'petPoseClear'|'fitCompanionSlot'|'petGroundY'>>;

type Footing = Pick<GroundTravelController,'sampleVisualGround'> &
  Partial<Pick<GroundTravelController,'jumping'|'petPoseClear'>>;

/** A walking partner follows a slot, but its stride belongs to its own
 * world-space displacement. This history survives resets of the outing AI. */
export class CompanionStride {
  private x = NaN;
  private z = 0;
  private yaw = 0;
  private pace = 0;
  private point?: Vector3;

  reset() { this.x = NaN; this.pace = 0; }

  follow(group:Object3D, body:CompanionBody, space:Partial<CompanionRange> | undefined,
         dt:number, reduced:boolean):number {
    const owner=group.parent;
    if (!owner) { this.reset(); return 0; }
    const offset=group.position, yaw=owner.rotation.y, c=Math.cos(yaw), s=Math.sin(yaw);
    const tx=owner.position.x+c*offset.x+s*offset.z, tz=owner.position.z-s*offset.x+c*offset.z;
    const dx=tx-this.x, dz=tz-this.z, distance=Math.hypot(dx,dz);
    let x=tx,z=tz,heading=yaw+group.rotation.y;
    if (dt>0 && dt<=.12 && distance<1.6) {
      // A short, bounded delay lets the animal accelerate and come to rest.
      // Never smooth across a seat change, teleport or a blocked doorway.
      if (!reduced && distance>.001 && space?.petPoseClear) {
        const lag=Math.min(.25/distance,Math.exp(-dt*13));
        const px=tx-lag*dx, pz=tz-lag*dz;
        const turn=Math.atan2(Math.sin(this.yaw-heading),Math.cos(this.yaw-heading));
        const facing=heading+Math.max(-.25,Math.min(.25,turn*Math.exp(-dt*9)));
        const u=px-owner.position.x,v=pz-owner.position.z;
        if (Math.hypot(u,v)>body.radius+.46 && space.petPoseClear(px,pz,facing,body)) {
          x=px; z=pz; heading=facing;
          offset.x=c*u-s*v; offset.z=s*u+c*v;
          group.rotation.y=heading-yaw;
        }
      }
      const measured=Math.min(12,Math.hypot(x-this.x,z-this.z)/dt);
      this.pace+=(measured-this.pace)*(1-Math.exp(-dt*20));
    } else this.pace=0;
    this.x=x; this.z=z; this.yaw=heading;
    return this.pace;
  }

  /** Sample below the animal, not at the jumping traveller's feet. For a
   * large difference verify the walking surface between both roots first,
   * so a bridge edge cannot pull the animal down to the riverbed. */
  settle(group:Object3D, surface:Footing, height:number) {
    const owner=group.parent;
    if (!owner) return;
    const p=this.point ??= group.position.clone();
    group.getWorldPosition(p);
    const x=p.x,z=p.z,y=surface.sampleVisualGround(x,z);
    if (!Number.isFinite(y)) return;
    const step=Math.max(.62,.36*height*group.scale.y);
    if (Math.abs(y-p.y)>step) {
      owner.getWorldPosition(p);
      let last=surface.sampleVisualGround(p.x,p.z);
      if (!Number.isFinite(last) || (!surface.jumping && Math.abs(p.y-last)>step)) return;
      const dx=x-p.x,dz=z-p.z, n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.21));
      for (let i=1;i<=n;++i) {
        const h=i===n ? y : surface.sampleVisualGround(p.x+dx*i/n,p.z+dz*i/n);
        if (!Number.isFinite(h) || Math.abs(last-h)>.225) return;
        last=h;
      }
    }
    group.position.y=owner.worldToLocal(p.set(x,y,z)).y;
  }
}

// The tail of an adult can extend more than two metres past the root.
// Stay on the open flank until there is room to turn back towards the walker.
function turnRadius(body:CompanionBody|undefined,hover:boolean) {
  if (hover || !body) return 0;
  const reach=Math.max(body.front,body.back,body.radius);
  return reach>1.15 ? reach+1.34 : 0;
}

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
  private homeAngle = 0;
  private previousGround?: number;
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
    this.previousGround=undefined;
  }

  private choose(owner:Object3D, range:CompanionRange, hover:boolean, body?:CompanionBody) {
    const {x,z}=owner.position;
    const radius=turnRadius(body,hover);
    // Low discrepancy samples give a different heading and distance on
    // successive outings. Prefer points in front, to either side of the trail.
    for(let i=0;i<6;i++) {
      const n=++this.sequence;
      const scatter=(n*.61803399)%1-.5;
      // Keep the traveller's silhouette open. The pet may cross ahead,
      // but it looks around at the side of the trail, clear of the backpack.
      const arc=radius ? Math.PI*(1/6+(scatter+.5)/8) : Math.sign(scatter)*(.56+1.68*Math.abs(scatter));
      const yaw=owner.rotation.y+arc;
      const distance=radius ? radius+(n*.41421356%1)*.23 : (hover?1.72:1.48)+(n*.41421356%1)*.88;
      const tx=x+Math.sin(yaw)*distance, tz=z+Math.cos(yaw)*distance;
      if(Math.hypot(tx-this.x,tz-this.z)<(radius ? .55 : .87))continue;
      const dx=tx-this.x,dz=tz-this.z;
      const along=Math.max(0,Math.min(1,((x-this.x)*dx+(z-this.z)*dz)/(dx*dx+dz*dz)));
      // Keep an outgoing animal from cutting through the traveller. A wide
      // companion can start close to its owner, but may not move closer.
      const space=body ? Math.min(Math.hypot(this.x-x,this.z-z),radius || Math.max(.72,body.radius+.34)) : .72;
      if(Math.hypot(this.x+dx*along-x,this.z+dz*along-z)<space)continue;
      if(!range.petPathClear(this.x,this.z,tx,tz,hover,body,this.heading,Math.atan2(dx,dz)))continue;
      this.targetX=tx;
      this.targetZ=tz;
      this.phase='wandering';
      this.leg++;
      return true;
    }
    return false;
  }

  step(owner:Object3D|null, local:Vector3, range:CompanionRange|undefined,
       dt:number, speed:number, hover:boolean, body?:CompanionBody) {
    if(!owner || !range?.canExploreWithPet || dt<=0) {this.reset();return;}
    const yaw=owner.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
    const {x,z}=owner.position;
    const homeX=x+c*local.x+s*local.z,homeZ=z-s*local.x+c*local.z;
    // A moving owner may climb a few centimetres between two samples.
    // Compare each end of the return step with its own owner's ground.
    const previousGround=this.previousGround;
    this.previousGround=range.petGroundY;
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
      if(!this.choose(owner,range,hover,body)) {this.timer=2.2;return;}
    }
    const separation=Math.hypot(this.x-x,this.z-z);
    const swing=turnRadius(body,hover);
    if(separation>Math.max(3.45,swing+1.1)) {this.reset();return;}
    if(moving || separation>Math.max(2.72,swing+.52))this.phase='returning';
    let look=this.heading;
    let bow=0;
    this.pace=0;
    if(this.phase==='looking') {
      this.timer-=step;
      const t = 1 - Math.max(0,this.timer)/1.68;
      bow=Math.sin(t*Math.PI)**2;
      // Sniff the flowers, then look over one shoulder toward the traveller.
      if(t>.5)look=Math.atan2(x-this.x,z-this.z);
      if(this.timer<=0 && (this.leg>=2 || !this.choose(owner,range,hover,body)))this.phase='returning';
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
      } else if (swing) {
        // Preserve the last world bearing when the traveller turns. Only
        // the bounded orbital step below should rotate the companion.
        const delta=this.returnArc+this.homeAngle-homeAngle;
        this.returnArc=Math.atan2(Math.sin(delta),Math.cos(delta));
      }
      this.homeAngle=homeAngle;
      const arcStep = Math.sign(this.returnArc)*Math.min(Math.abs(this.returnArc),(swing?1.6:3.4)*step);
      this.returnArc -= arcStep;
      const radius = !this.returnArc && Math.abs(this.turning)<.08 ? homeRadius : swing || 1.68;
      this.returnRadius += Math.max(-3.2*step,Math.min(3.2*step,radius-this.returnRadius));
      const a = homeAngle+this.returnArc;
      let nx=x+this.returnRadius*Math.cos(a), nz=z+this.returnRadius*Math.sin(a);
      look=swing && this.returnRadius<swing-.12 && radius!==homeRadius ? this.heading :
        this.returnArc && !swing ? Math.atan2(nx-this.x,nz-this.z) : yaw;
      if (radius===homeRadius && Math.abs(this.returnRadius-radius)<.001) {this.reset();return;}
      let clear=range.petPathClear(this.x,this.z,nx,nz,false,body,this.heading,look,previousGround);
      if (!clear && swing && Math.abs(this.turning)<.22) {
        for (let attempt=0;attempt<3 && !clear;attempt++) {
          this.returnRadius-=step*4;
          if (this.returnRadius<Math.max(homeRadius,swing-.56)) break;
          nx=x+this.returnRadius*Math.cos(a);
          nz=z+this.returnRadius*Math.sin(a);
          clear=range.petPathClear(this.x,this.z,nx,nz,false,body,this.heading,look,previousGround);
        }
      }
      if (!clear) {this.reset();return;}
      this.pace = Math.hypot(nx-this.x,nz-this.z)/step;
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
        look=swing && separation<swing-.15 ? yaw : Math.atan2(tx-this.x,tz-this.z);
        const t=Math.min(1,step*run/d);
        const nx=this.x+(tx-this.x)*t,nz=this.z+(tz-this.z)*t;
        // Excursions are checked once when chosen. A moving target needs
        // to be checked again on the way back, especially at door jambs.
        if(returning && !range.petPathClear(this.x,this.z,nx,nz,hover,body,this.heading,look)) {this.reset();return;}
        this.x=nx;
        this.z=nz;
        this.pace=d*t/step;
      }
    }
    this.bow=bow;
    const turn=Math.atan2(Math.sin(look-this.heading),Math.cos(look-this.heading));
    this.heading+=turn*(1-Math.exp(-step*10));
    // The sniff ends with a look back at the traveller. Check the head
    // and tail during this pivot as well as the walk out and back.
    if (body && this.phase==='looking' && range.petPoseClear &&
        !range.petPoseClear(this.x,this.z,this.heading,body)) {this.reset();return;}
    this.turning=Math.atan2(Math.sin(this.heading-yaw),Math.cos(this.heading-yaw));
    local.x=c*(this.x-x)-s*(this.z-z);
    local.z=s*(this.x-x)+c*(this.z-z);
    if(hover)local.y+=.08*this.pace-.30*bow;
  }
}
