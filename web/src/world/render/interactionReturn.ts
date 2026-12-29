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
  private applied = false;
  private elapsed = 0;
  private duration = 0;
  private arc = 0;
  private lift = 0;
  private inset = 0;
  private handYaw?: number;

  constructor(private readonly camera:PerspectiveCamera,private readonly clear:Clear) {}

  get active() { return this.duration>0; }

  restore() {
    if (!this.applied) return;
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
    const t=MathUtils.smoothstep(this.elapsed,0,this.duration);
    const point=this.position(centre,t,arc,steer);
    if (!this.clear(point,centre)) { this.cancel(); return; }
    this.camera.position.copy(point);
    // Interpolate residual pitch after matching the orbital azimuth.
    this.camera.quaternion.setFromAxisAngle(up,steer+arc*t).multiply(this.facing);
    this.rotation.setFromAxisAngle(up,arc*(t-1)).multiply(this.pose);
    this.camera.quaternion.slerp(this.rotation,t);
    this.camera.updateMatrixWorld();
    this.applied=true;
  }
}
