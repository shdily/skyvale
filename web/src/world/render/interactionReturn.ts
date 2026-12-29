import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three';

const up = new Vector3(0,1,0);
type Clear = (eye:Vector3, centre:Vector3) => boolean;

/** A temporary orbit over the live travel camera. The simulation always
 * sees its own unmodified previous frame, including when a guide takes over. */
export class InteractionReturn {
  private readonly base = new Vector3();
  private readonly pose = new Quaternion();
  private readonly start = new Vector3();
  private readonly facing = new Quaternion();
  private readonly sample = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly eye = new Vector3();
  private readonly previous = new Vector3();
  private readonly motion = new Vector3();
  private readonly preview = new Vector3();
  private applied = false;
  private elapsed = 0;
  private duration = 0;
  private arc = 0;
  private lift = 0;
  private inset = 0;
  private advance = 0;
  private look = 0;
  private handYaw?: number;

  constructor(private readonly camera:PerspectiveCamera,private readonly clear:Clear) {}

  get active() { return this.duration>0; }

  restore() {
    if (!this.applied) return;
    this.eye.copy(this.camera.position);
    this.camera.position.copy(this.base);
    this.camera.quaternion.copy(this.pose);
    this.camera.updateMatrixWorld();
    this.applied=false;
  }

  cancel() {
    this.restore();
    this.duration=0;
    this.handYaw=undefined;
  }

  private saveTravel() {
    this.base.copy(this.camera.position);
    this.pose.copy(this.camera.quaternion);
  }

  private angle(centre:Vector3) {
    const x=this.base.x-centre.x,z=this.base.z-centre.z;
    return Math.atan2(this.start.z*x-this.start.x*z,this.start.x*x+this.start.z*z);
  }

  private position(centre:Vector3,t:number,arc:number,steer=0) {
    const start=Math.hypot(this.start.x,this.start.z);
    const end=Math.hypot(this.base.x-centre.x,this.base.z-centre.z);
    const w=Math.sin(Math.PI*t);
    const length=MathUtils.lerp(start,end,t);
    // Pull the middle of the arc in around posts. Never draw a chord
    // through the player, even when the two views are opposite.
    const radius=MathUtils.lerp(length,Math.min(1.65,length),this.inset*w*w);
    const p=this.sample.copy(this.start).setY(0).normalize()
      .applyAxisAngle(up,steer+arc*t).multiplyScalar(radius).add(centre);
    p.y=MathUtils.lerp(centre.y+this.start.y,this.base.y,t)+this.lift*w;
    return p;
  }

  private openAhead(centre:Vector3) {
    // Check half a stride too. The far endpoint may already be on the
    // opposite side of a thin post. Both vectors here are scratch space.
    const next=this.preview.copy(centre).add(this.motion);
    return this.clear(this.sample.add(this.motion),next)
      && this.clear(this.sample.addScaledVector(this.motion,-.5),next.addScaledVector(this.motion,-.5));
  }

  begin(centre:Vector3,release:()=>void) {
    if (this.active) { release(); return; }
    this.start.subVectors(this.camera.position,centre);
    this.facing.copy(this.camera.quaternion);
    release();
    this.saveTravel();
    const distance=this.sample.subVectors(this.base,centre).distanceTo(this.start);
    const turn=this.pose.angleTo(this.facing);
    if (distance<.001 && turn<.001) return;
    if (Math.hypot(this.start.x,this.start.z)<.1) return;
    const short=this.angle(centre);
    const other=short+(short<0 ? 2 : -2)*Math.PI;
    const radius=Math.max(Math.hypot(this.start.x,this.start.z),
      Math.hypot(this.base.x-centre.x,this.base.z-centre.z));
    // Check the entire route once, then check each moving frame again.
    for (const arc of [short,other]) {
      for (const [inset,lift] of [[0,0],[.62,.75],[1,1.15]]) {
        this.inset=inset;
        this.lift=lift;
        const n=Math.max(2,Math.ceil((radius*Math.abs(arc)+distance)/.38));
        let clear=true;
        for (let i=1;i<n;i++) {
          if (!this.clear(this.position(centre,i/n,arc),centre)) { clear=false; break; }
        }
        if (!clear) continue;
        this.arc=arc;
        this.advance=this.look=0;
        this.previous.copy(centre);
        this.elapsed=0;
        this.duration=MathUtils.clamp(.22+Math.max(turn,Math.abs(arc))*.36+distance*.012,.32,1.95);
        this.camera.position.copy(this.start).add(centre);
        this.camera.quaternion.copy(this.facing);
        this.camera.updateMatrixWorld();
        this.applied=true;
        return;
      }
    }
    // Both paths cross solids. Keep the collision-tested travel pose.
  }

  /** Stop the automatic turn at the displayed azimuth. Hand steering
   * rotates both endpoints together while only the distance settles. */
  steer(centre:Vector3,bias:number) {
    if (!this.active || this.handYaw!==undefined) return;
    this.start.subVectors(this.camera.position,centre);
    this.facing.copy(this.camera.quaternion);
    this.elapsed=0;
    this.duration=.42;
    this.advance=this.look=0;
    this.lift=this.arc=this.inset=0;
    return this.handYaw=Math.atan2(this.start.x,this.start.z)-bias;
  }

  apply(centre:Vector3,dt:number,yaw:number) {
    if (!this.active) return;
    this.elapsed+=Math.min(dt,1/15);
    if (this.elapsed>=this.duration) { this.cancel(); return; }
    this.saveTravel();
    const steer=this.handYaw===undefined ? 0 : yaw-this.handYaw;
    const raw=this.angle(centre)-steer;
    const arc=raw+2*Math.PI*Math.round((this.arc-raw)/(2*Math.PI));
    const phase=MathUtils.smoothstep(this.elapsed,0,this.duration);
    let t=MathUtils.lerp(this.advance,1,phase);
    const point=this.position(centre,t,arc,steer);
    if (!this.clear(point,centre)) {
      // A running pivot can sweep the arm through a post after planning.
      // Find the nearest open point ahead, then keep that lead while the
      // original easing curve lands on the live travel camera.
      const n=MathUtils.clamp(Math.ceil(Math.abs(arc)*(1-t)*24),4,48);
      let lo=t,hi=t;
      for (let i=1;i<=n;i++) {
        hi=MathUtils.lerp(t,1,i/n);
        if (this.clear(this.position(centre,hi,arc,steer),centre)) break;
        lo=hi;
      }
      if (hi<=lo) { this.cancel(); return; }
      for (let i=0;i<5;i++) {
        const mid=(lo+hi)*.5;
        if (this.clear(this.position(centre,mid,arc,steer),centre)) hi=mid;
        else lo=mid;
      }
      // Leave clearance between the discrete samples of the camera arm.
      const margin=Math.min(1,hi+.035/Math.max(.1,Math.abs(arc)));
      t=this.clear(this.position(centre,margin,arc,steer),centre) ? margin : hi;
      this.position(centre,t,arc,steer);
    }
    // Look one stride ahead when the player moves. Spread the turn over
    // multiple frames instead of waiting for the post to fill the view.
    const delta=this.motion.subVectors(centre,this.previous).setY(0);
    this.previous.copy(centre);
    if (this.handYaw===undefined && delta.lengthSq()>.000004 && Math.abs(arc)>.2 && t<1 && dt>0) {
      delta.multiplyScalar(.32/dt).clampLength(0,.94);
      if (!this.openAhead(centre)) {
        const limit=(dt*31)**2;
        let lo=t,hi=Math.min(1,t+dt*9/Math.abs(arc)),best;
        for (let i=0;i<7;i++) {
          const mid=.5*(lo+hi);
          this.position(centre,mid,arc,steer);
          if (point.distanceToSquared(this.eye)>limit || !this.clear(point,centre)) hi=mid;
          else if (this.openAhead(centre)) best=hi=mid;
          else lo=mid;
        }
        t=best ?? lo;
      }
      this.position(centre,t,arc,steer);
    }
    this.advance=(t-phase)/(1-phase);
    this.camera.position.copy(point);
    // Interpolate residual pitch after matching the orbital azimuth.
    // Turn at half a revolution per second. Only a fast lateral dodge
    // that would carry the player out of frame needs extra catch-up.
    const lag=(t-this.look)*Math.abs(arc)-dt*Math.PI;
    const speed=Math.PI+2*MathUtils.smoothstep(lag,.62,.76);
    const look=this.look=Math.max(phase,Math.min(t,this.look+dt*speed/Math.max(.1,Math.abs(arc))));
    this.camera.quaternion.setFromAxisAngle(up,steer+arc*look).multiply(this.facing);
    this.rotation.setFromAxisAngle(up,arc*(look-1)).multiply(this.pose);
    this.camera.quaternion.slerp(this.rotation,look);
    this.camera.updateMatrixWorld();
    this.applied=true;
  }
}
