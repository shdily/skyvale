import { MathUtils, Vector3, type Group, type PerspectiveCamera } from 'three';

type Point = { x:number; z:number; y?:number };
type Clearance = (eye:Vector3, subject:Vector3, radius:number) => boolean;
const { clamp, lerp, smoothstep } = MathUtils;
const turn = (a:number) => Math.atan2(Math.sin(a),Math.cos(a));
const comfort = Math.tan(49*Math.PI/360);

/** A traveller-centred orbit. Movement, ground samples and actors are local
 * to the encounter. Only the clearance queries and final shot use world space. */
export class FieldCamera {
  readonly forward = new Vector3(0,0,-1);
  readonly right = new Vector3(1,0,0);
  readonly target = new Vector3(0,0,-1);
  get aim(){ return this.locked ? this.target : this.forward; }
  get locked(){ return this.tracking; }
  get bearing(){ return Math.atan2(this.target.dot(this.right),this.target.dot(this.forward)); }

  private readonly savedPosition;
  private readonly savedRotation;
  private readonly hero = new Vector3();
  private readonly companion = new Vector3();
  private readonly enemy = new Vector3();
  private readonly pivot = new Vector3();
  private readonly probe = new Vector3();
  private readonly eye = new Vector3();
  private readonly focus = new Vector3();
  private tracking = true;
  private initialized = false;
  private disposed = false;
  private yaw = 0;
  private tiltInput = 0;
  private hold = 0;
  private drag = 0;
  private shoulder = 0;
  private side = 1;
  private tilt = 0;
  private length = 0;
  private pivotHeight = 0;
  private includeEnemy = false;
  private includePet = false;
  private compression = 1;
  private shoulderScale = 1;
  private lift = 0;
  private retry = 0;
  private visibility = 0;

  constructor(
    private readonly camera:PerspectiveCamera,
    private readonly root:Group,
    private readonly ground:(x:number,z:number)=>number,
    private readonly clearBattleView:Clearance,
  ){
    this.savedPosition=camera.position.clone();
    this.savedRotation=camera.quaternion.clone();
  }

  private orient(yaw:number){
    this.yaw=turn(yaw);
    this.forward.set(Math.sin(this.yaw),0,-Math.cos(this.yaw));
    this.right.set(-this.forward.z,0,this.forward.x);
  }

  /** Match the exploration drag response. A small look temporarily nudges
   * lock-on. A continuous drag takes over without snapping back on release. */
  look(dx:number,dy:number){
    if(this.disposed || !Number.isFinite(dx+dy) || !(dx||dy))return;
    this.orient(this.yaw+dx*.004);
    this.tiltInput=clamp(this.tiltInput+dy*.004,-.46,.62);
    if(this.tracking){
      this.drag+=Math.hypot(dx,dy);
      this.hold=.28;
      if(this.drag>=45)this.toggleLock();
    }
  }

  toggleLock(){
    if(this.disposed)return;
    this.tracking=!this.tracking;
    this.drag=this.hold=0;
  }

  private floor(p:Point){
    const y=p.y??this.ground(p.x,p.z);
    return Number.isFinite(y) ? y : 0;
  }

  /** Required extra distance along the optical axis. A pullback along this
   * axis adds to depth without changing screen-plane coordinates. */
  private fit(x:number,z:number,y:number,width:number,limit:number,s:number,c:number,h:number,v:number){
    const depth=z*c-y*s;
    return Math.max((Math.abs(x)+width)/h,Math.abs(y*c+z*s)/(v*limit))-depth;
  }

  update(dt:number,reduced:boolean,traveller:Point,pet:Point,foe:Point,
         petHeight:number,foeHeight:number,travellerHeight=1.74){
    if(this.disposed)return;
    const { camera,root,forward,right }=this;
    const step=Number.isFinite(dt)?clamp(dt,0,.1):0;
    const fresh=!this.initialized;
    const dx=foe.x-traveller.x, dz=foe.z-traveller.z;
    const separation=Math.hypot(dx,dz);
    if(separation>1e-6)this.target.set(dx/separation,0,dz/separation);
    this.hold=Math.max(0,this.hold-step);
    if(!this.hold)this.drag=0;
    if(fresh)this.orient(Math.atan2(this.target.x,-this.target.z)+this.yaw);
    else if(this.tracking && !this.hold){
      const rate=1-Math.exp(-step*(reduced?7.5:12));
      const cap=step*(reduced?3.1:5.2);
      this.orient(this.yaw+clamp(this.bearing*rate,-cap,cap));
      this.tiltInput*=1-rate;
    }

    const base=this.floor(traveller), py=this.floor(pet), fy=this.floor(foe);
    const px=pet.x-traveller.x, pz=pet.z-traveller.z;
    const petX=px*right.x+pz*right.z, petZ=px*forward.x+pz*forward.z;
    const foeX=dx*right.x+dz*right.z, foeZ=dx*forward.x+dz*forward.z;
    const speed=fresh?1:1-Math.exp(-step*(reduced?5:9));
    // Keep the view on the companion's side of the traveller. Hysteresis
    // avoids repeated cuts while it crosses behind them on a narrow path.
    if((fresh||this.tracking) && Math.abs(petX)>.42)this.side=Math.sign(petX);
    const v=Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    const h=v*camera.aspect*.81;
    const shoulder=this.side*clamp(.62*Math.abs(petX),.72,1.12)*Math.min(1,camera.aspect);
    this.shoulder=lerp(this.shoulder,shoulder,speed);
    this.includeEnemy=this.tracking && Math.abs(this.bearing)<.75;
    this.includePet=petZ>-.85 && Math.abs(petX)<3.8;
    const close=this.includeEnemy ? 1-smoothstep(separation,1.7,6.6) : 0;
    const rise=this.includeEnemy ? clamp((fy-base)*.3+(foeHeight-2)*.13,-.14,.85) : 0;
    const eyeY=base+2.42+close*.68+rise+(travellerHeight-1.74)*.4;
    // An oversized opponent is framed at the combat contact and chest.
    // Fitting a 15 m crown at melee range would reduce the traveller to a
    // few pixels. Free look still permits an upward view of the whole rig.
    const back=Math.max(4.55*clamp(comfort/v,.8,1.55),travellerHeight/(v*.88));
    const crown=Math.min(foeHeight,3.65+.30*Math.max(0,foeZ));

    // Balance the closest feet against the visible part of the target.
    let floor=Math.atan2(eyeY-base,back)-Math.atan(v*.61);
    let top=Math.atan2(eyeY-base-travellerHeight,back)+Math.atan(v*.69);
    if(this.includePet){
      floor=Math.max(floor,Math.atan2(eyeY-py,back+petZ)-Math.atan(v*.53));
      top=Math.min(top,Math.atan2(eyeY-py-petHeight,back+petZ)+Math.atan(v*.64));
    }
    if(this.includeEnemy){
      floor=Math.max(floor,Math.atan2(eyeY-fy,back+foeZ)-Math.atan(v*.56));
      top=Math.min(top,Math.atan2(eyeY-fy-crown,back+foeZ)+Math.atan(v*.61));
    }
    const weight=this.includeEnemy ? (back+foeZ)/(2*back+foeZ) : .5;
    const angle=clamp(lerp(floor,Math.min(floor,top),weight),-.19,.47);
    const s=Math.sin(angle), c=Math.cos(angle);
    let extra=Math.max(0,
      this.fit(-this.shoulder,back,base-eyeY,.35,.65,s,c,h,v),
      this.fit(-this.shoulder,back,base+travellerHeight-eyeY,.35,.69,s,c,h,v));
    if(this.includePet){
      const width=clamp(petHeight*.46,.4,1.7);
      extra=Math.max(extra,
        this.fit(petX-this.shoulder,back+petZ,py-eyeY,width,.57,s,c,h,v),
        this.fit(petX-this.shoulder,back+petZ,py+petHeight-eyeY,width,.66,s,c,h,v));
    }
    if(this.includeEnemy){
      const width=clamp(foeHeight*.54,.45,3.5);
      extra=Math.max(extra,
        this.fit(foeX-this.shoulder,back+foeZ,fy-eyeY,width,.59,s,c,h,v),
        this.fit(foeX-this.shoulder,back+foeZ,fy+crown-eyeY,width,.63,s,c,h,v));
    }
    const limit=Math.max(back/c,travellerHeight/(v*.54));
    const length=Math.min(back/c+extra,limit);
    this.length=fresh?length:lerp(this.length,length,length>this.length?Math.min(1,1.8*speed):speed*.6);
    this.tilt=lerp(this.tilt,angle,speed);
    // Preserve a floor margin even if the full projection exceeds the
    // maximum boom. Solve the foot's projected y at the chosen distance.
    const maxHeight=.67*v*length/(c-.67*v*s);
    this.pivotHeight=lerp(this.pivotHeight,Math.min(eyeY-back*s/c,base+maxHeight),speed);
    this.pivot.set(traveller.x,this.pivotHeight,traveller.z);
    root.updateWorldMatrix(true,false);
    this.hero.set(traveller.x,base+travellerHeight*.68,traveller.z).applyMatrix4(root.matrixWorld);
    // The travel controller tests a minimum 65 cm ground clearance, even
    // at the final sample of a ray to a very small creature.
    this.companion.set(pet.x,py+Math.max(.79,petHeight*.55),pet.z).applyMatrix4(root.matrixWorld);
    this.enemy.set(foe.x,fy+Math.max(.79,crown*.55),foe.z).applyMatrix4(root.matrixWorld);
    this.resolve(step,reduced);
    camera.position.copy(this.eye);
    if(camera.parent)camera.parent.worldToLocal(camera.position);
    camera.lookAt(this.focus);
    camera.updateMatrixWorld();
    this.initialized=true;
  }

  /** Prefer an unobstructed traveller, then a clear target, then the pet.
   * Test the actual interpolated eye so an easing boom cannot enter a wall. */
  private tryView(compression:number,side:number,lift:number){
    const tilt=clamp(this.tilt+this.tiltInput,-.32,.94);
    const shoulder=this.shoulder*side*compression;
    const reach=this.length*compression;
    this.probe.copy(this.pivot).addScaledVector(this.right,shoulder)
      .addScaledVector(this.forward,-reach*Math.cos(tilt));
    this.probe.y+=reach*Math.sin(tilt)+lift;
    const floor=this.ground(this.probe.x,this.probe.z);
    if(Number.isFinite(floor))this.probe.y=Math.max(this.probe.y,floor+.78);
    this.probe.applyMatrix4(this.root.matrixWorld);
    if(!this.clearBattleView(this.probe,this.hero,.27))return false;
    let score=1;
    if(!this.includeEnemy || this.clearBattleView(this.probe,this.enemy,.28))score+=2;
    if(!this.includePet || this.clearBattleView(this.probe,this.companion,.22))score+=1;
    if(score>this.visibility){
      this.visibility=score;
      this.compression=compression;
      this.shoulderScale=side;
      this.lift=lift;
      this.eye.copy(this.probe);
      this.focus.copy(this.pivot).addScaledVector(this.right,shoulder).applyMatrix4(this.root.matrixWorld);
    }
    return score===4;
  }

  private resolve(dt:number,reduced:boolean){
    this.retry=Math.max(0,this.retry-dt);
    const relax=this.retry ? 0 : 1-Math.exp(-dt*(reduced?3.6:5.5));
    const arm=this.compression, side=this.shoulderScale, lift=this.lift;
    this.visibility=0;
    if(this.tryView(lerp(arm,1,relax),lerp(side,1,relax),lift*(1-relax)))return;
    if(this.retry && this.visibility)return;
    this.retry=.2;
    if(relax && (arm<1||side<1||lift>0) && this.tryView(arm,side,lift))return;
    if(this.tryView(1,0,0) || this.tryView(1,-1,0) || this.tryView(1,1,1.05))return;
    for(let scale=.77;scale>.12;scale-=.2){
      if(this.tryView(scale,1,0))return;
    }
    if(!this.visibility){
      // Even the traveller's endpoint may be marked blocked at a doorway.
      // Keep the camera close and level until a clearance query succeeds.
      this.eye.copy(this.probe);
      this.focus.copy(this.pivot).addScaledVector(this.right,this.shoulder*.17).applyMatrix4(this.root.matrixWorld);
      this.compression=.17;
      this.shoulderScale=1;
      this.lift=0;
    }
  }

  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.camera.position.copy(this.savedPosition);
    this.camera.quaternion.copy(this.savedRotation);
    this.camera.updateMatrixWorld();
  }
}
