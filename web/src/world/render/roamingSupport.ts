import { Matrix3, Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three';
import type { HeightAt } from './renderedGround';

const up=new Vector3(0,1,0);
const ring=Array.from({length:12},(_,i)=>[Math.sin(i*Math.PI/6),Math.cos(i*Math.PI/6)]);

/** Local support for one outdoor field rig. The address, encounter and
 * skeleton scale are immutable. Only the nearby physical stance can move. */
export class RoamingSupport {
  readonly rotation=new Quaternion();
  private readonly normal=new Vector3();
  private readonly shadeRotation=new Quaternion();
  private readonly span:number;
  private readonly radius:number;
  private readonly scale:number;
  private readonly height:number;
  private readonly hover:boolean;
  private previousYaw=Infinity;
  private sine=0;
  private cosine=1;
  private x=Infinity;
  private z=Infinity;
  private floor=0;
  private dx=0;
  private dz=0;
  private distance=0;
  private overWater=false;
  private residual=0;
  private bodyOffset=-Infinity;
  private readonly bones;
  private readonly planted;
  private readonly rest;
  private readonly raw;
  private readonly low;
  private readonly high;
  private readonly demand;
  private readonly saved;
  private readonly inverse=new Matrix3();
  private adjusted=false;
  readonly articulated:boolean;
  bottom=0;
  top=0;
  maxY=-Infinity;
  offset=0;

  constructor(mesh:SkinnedMesh, height:number, hover:boolean, private readonly ground:HeightAt,
    private readonly water:HeightAt, x:number, z:number) {
    this.scale=mesh.scale.y;
    this.height=height;
    this.hover=hover;
    const p=mesh.geometry.getAttribute('position');
    const skin=mesh.geometry.getAttribute('skinIndex');
    this.bones=mesh.skeleton.bones;
    const count=this.bones.length;
    this.planted=new Uint8Array(count);
    this.rest=new Float64Array(count).fill(Infinity);
    this.raw=new Float64Array(count);
    this.low=new Float64Array(count);
    this.high=new Float64Array(count);
    this.demand=new Float64Array(count);
    this.saved=this.bones.map(()=>new Vector3());
    const floor=mesh.geometry.boundingBox!.min.y;
    let span=0,radius=0;
    for(let i=0;i<p.count;i++) {
      const d=p.getX(i)**2+p.getZ(i)**2;
      radius=Math.max(radius,d);
      if((p.getY(i)-floor)*this.scale<height*.2)span=Math.max(span,d);
      const j=skin.getX(i);
      this.rest[j]=Math.min(this.rest[j],p.getY(i)-floor);
    }
    let pads=0;
    for(let j=0;j<count;j++)if(this.rest[j]*this.scale<=height*.018) {
      this.planted[j]=1;
      pads++;
    }
    this.articulated=!hover && pads>1;
    this.span=Math.max(.055,Math.sqrt(span)*this.scale);
    this.radius=Math.max(this.span,Math.sqrt(radius)*this.scale);
    this.findStand(x,z);
  }

  // Prefer a nearby plane over a bank edge. Rank the whole turning disc,
  // not just the centre. The shift must be reachable from the original site.
  private cost(x:number,z:number,y:number) {
    const r=this.span;
    const gx=(this.ground(x+r,z)-this.ground(x-r,z))*.5;
    const gz=(this.ground(x,z+r)-this.ground(x,z-r))*.5;
    let rough=0,wet=0,spill=0;
    for(const [a,b] of ring) {
      const u=x+r*a,v=z+r*b,h=this.ground(u,v);
      rough=Math.max(rough,Math.abs(h-y-a*gx-b*gz));
      wet=Math.max(wet,this.water(u,v)+.025-h);
      // The surface of a high basin can stop abruptly above the trail.
      // Leave enough room for the moving head, wings and tail on either side.
      const reach=this.radius*1.12+.04;
      spill=Math.max(spill,this.water(x+a*reach,z+b*reach)-y+.035);
    }
    return (this.hover?0:rough+Math.max(0,Math.hypot(gx,gz)-.24*r)+wet*3.5)+spill*5;
  }

  private findStand(x:number,z:number) {
    const y=this.ground(x,z), tolerance=.013+.035*this.span;
    let best=this.cost(x,z,y);
    if(best<tolerance)return;
    const reach=Math.min(2.55,.32+this.radius*1.3);
    for(let step=1;step<=5;step++) {
      const d=reach*step/5;
      if(d*.085>=best)break;
      for(const [a,b] of ring) {
        const u=x+d*a,v=z+d*b,h=this.ground(u,v);
        if(h<this.water(u,v)+.06 || Math.abs(h-y)>.84*d)continue;
        const mx=(x+u)*.5,mz=(z+v)*.5,mid=this.ground(mx,mz);
        if(mid<this.water(mx,mz)+.035 || Math.abs(mid-(h+y)*.5)>.2)continue;
        const value=this.cost(u,v,h)+d*.085;
        if(value<best) {
          best=value; this.dx=d*a; this.dz=d*b; this.distance=d;
        }
      }
      if(best<tolerance+d*.085)break;
    }
  }

  get shifted(){return this.distance>0;}
  place(x:number,z:number,feet:Vector3,out:Vector3) {
    const gap=Math.hypot(x-feet.x,z-feet.z);
    const k=Math.max(0,Math.min(1,(gap-1.61)/this.distance));
    out.x=x+k*this.dx;
    out.z=z+k*this.dz;
  }

  /** Sample the visible triangle patch in the final yaw of this frame. */
  prepare(x:number,z:number,floor:number,yaw:number) {
    if(this.x===x && this.z===z && this.previousYaw===yaw && this.floor===floor)return false;
    this.x=x;this.z=z;this.floor=floor;this.previousYaw=yaw;
    const s=Math.sin(yaw),c=Math.cos(yaw);
    this.sine=s*this.scale;
    this.cosine=c*this.scale;
    const r=this.span;
    const gx=(this.ground(x+r,z)-this.ground(x-r,z))/(2*r);
    const gz=(this.ground(x,z+r)-this.ground(x,z-r))/(2*r);
    const gain=Math.min(1,.75/Math.max(.001,Math.hypot(gx,gz)));
    this.normal.set(-gx*gain,1,-gz*gain).normalize();
    this.shadeRotation.setFromUnitVectors(up,this.normal);
    if(!this.hover) {
      this.normal.set(gain*(s*gz-c*gx),1,-gain*(s*gx+c*gz)).normalize();
      this.rotation.setFromUnitVectors(up,this.normal);
    }
    let peak=0,span=0,error=0;
    this.overWater=false;
    for(const [a,b] of ring) {
      const u=x+a*this.radius,v=z+b*this.radius;
      let dh=this.ground(u,v)-floor;
      if(this.hover) {
        const surface=this.water(u,v)-floor;
        if(surface>0) {
          this.overWater=true;
          dh=Math.max(dh,surface);
        }
      } else {
        const plane=gain*(a*gx+b*gz)*this.radius;
        const mid=this.ground((u+x)*.5,(v+z)*.5)-floor;
        error=Math.max(error,dh-plane,mid-plane*.5);
        span=Math.max(span,Math.abs(mid));
      }
      peak=Math.max(peak,dh);
      span=Math.max(span,Math.abs(dh));
    }
    // Reject vertices above the patch before querying individual triangles.
    this.maxY=span<.0001?-Infinity:(peak+.17*this.height+.035)/this.scale;
    this.residual=(error+.022+.025*this.height)/this.scale;
    return true;
  }

  restore() {
    if(!this.adjusted)return;
    for(let i=0;i<this.bones.length;i++)this.bones[i].position.copy(this.saved[i]);
    this.adjusted=false;
  }
  begin() {
    this.offset=-Infinity;
    this.bodyOffset=-Infinity;
    if(this.articulated) {
      this.raw.fill(Infinity);
      this.low.fill(Infinity);
      this.high.fill(-Infinity);
      this.demand.fill(-Infinity);
    }
  }
  record(j:number,y:number) {
    if(y<this.low[j])this.low[j]=y;
    if(y>this.high[j])this.high[j]=y;
  }
  include(j:number,x:number,y:number,z:number) {
    if(!this.hover) {
      // The ground gradient has already been applied to the pose. Only
      // samples close enough to its residual relief can change a contact.
      const n=this.normal;
      const raw=n.x*x+n.y*y+n.z*z;
      if(this.articulated)this.raw[j]=Math.min(this.raw[j],raw);
      const bound=this.articulated?(this.planted[j]?this.demand[j]:this.bodyOffset):this.offset;
      if(raw/n.y+bound>this.residual)return;
    }
    const u=this.x+this.cosine*x+this.sine*z;
    const v=this.z-this.sine*x+this.cosine*z;
    const y0=this.ground(u,v);
    const h=(this.overWater?Math.max(y0,this.water(u,v)):y0)-this.floor;
    const delta=(h+(this.hover?.055:0))/this.scale-y;
    this.offset=Math.max(this.offset,delta);
    if(this.articulated) {
      this.demand[j]=Math.max(this.demand[j],delta);
      if(!this.planted[j])this.bodyOffset=Math.max(this.bodyOffset,delta);
    }
  }

  /** Solve planted joints separately. The average moves the torso, the
   * residual is expressed in each parent's basis. Motion above the lowest
   * rest contact stays in the gait, including raised pincers and toes. */
  settle(transforms:Matrix4[],parents:number[]) {
    let baseline=Infinity,body=-Infinity;
    const count=this.bones.length;
    for(let j=0;j<count;j++) {
      if(this.planted[j])baseline=Math.min(baseline,this.raw[j]);
      else body=Math.max(body,this.demand[j]);
    }
    if(!Number.isFinite(baseline))return false;
    let sum=0,n=0;
    for(let j=0;j<count;j++) {
      if(!this.planted[j] || !Number.isFinite(this.demand[j]))continue;
      const lift=Math.max(0,this.raw[j]-baseline-this.rest[j]);
      this.demand[j]+=lift;
      sum+=this.demand[j];
      n++;
    }
    if(n<2)return false;
    body=Math.max(body,sum/n);
    this.bottom=Infinity;this.top=-Infinity;
    for(let j=0;j<count;j++) {
      const bone=this.bones[j];
      const correction=this.planted[j] && Number.isFinite(this.demand[j]) ? this.demand[j] : body;
      this.demand[j]=correction;
      this.bottom=Math.min(this.bottom,this.low[j]+correction);
      this.top=Math.max(this.top,this.high[j]+correction);
      this.saved[j].copy(bone.position);
      if(!j) {bone.position.y+=correction;continue;}
      const change=correction-this.demand[parents[j]];
      if(Math.abs(change)<1e-8)continue;
      const m=this.inverse.setFromMatrix4(transforms[parents[j]]).invert().elements;
      bone.position.x+=m[3]*change;
      bone.position.y+=m[4]*change;
      bone.position.z+=m[5]*change;
    }
    this.adjusted=true;
    return true;
  }
  alignShadow(matrix:Matrix4) {matrix.makeRotationFromQuaternion(this.shadeRotation);}
}
