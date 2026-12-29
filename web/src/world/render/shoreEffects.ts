import * as THREE from 'three';
import { SHORE_TIMING, type ShoreFrame } from '../nodes/shorePartner';

const { smoothstep, clamp } = THREE.MathUtils;
const TAU = 2*Math.PI;
const GRAVITY = 9.81;
// One transit time lets a short companion and a tall mount share the
// same choreography. A moving muzzle cannot retime drops already in flight.
const TRANSIT = .29;
const SECTIONS = 36, SIDES = 12;
const WATER = new THREE.Color(.018,.42,.93);
const SURF = new THREE.Color(.065,.86,1.32);
const MIST = new THREE.Color(.47,1.15,1.47);
const FOAM = new THREE.Color(1.15,1.53,1.66);
const GLINT = new THREE.Color(2.05,2.38,2.5);
const fract = (a:number) => a-Math.floor(a);

// The transparent colour program is also used by FlightWake. Allocate the
// largest combination of ribbons, foam and drops once, then upload its live prefix.
function stream(array: Float32Array | Uint16Array, width: number) {
  const attribute = new THREE.BufferAttribute(array,width).setUsage(THREE.DynamicDrawUsage);
  const range = { start:0, count:0 };
  return {
    attribute,
    commit(count:number) {
      range.count = width*count;
      // Three clears its queue after a transfer. Reuse the descriptor even
      // if several simulations ran without an intervening render.
      attribute.updateRanges[0] = range;
      attribute.needsUpdate = true;
    },
  };
}

/** A world-space mesh. No sprites, render targets, timers or separate emitters. */
export class ShoreEffects {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly paint = new THREE.MeshBasicMaterial({
    transparent:true, vertexColors:true, depthWrite:false, side:THREE.DoubleSide,
  });
  private readonly surface = new THREE.Mesh(this.geometry,this.paint);
  private readonly points = stream(new Float32Array(4096*3),3);
  private readonly colors = stream(new Float32Array(4096*4),4);
  private readonly faces = stream(new Uint16Array(20480),1);
  private readonly base = new THREE.Vector3();
  private readonly path = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private readonly bounds = new THREE.Sphere();
  private count = 0;
  private indices = 0;
  private level = 0;
  private width = 0;
  private disposed = false;

  constructor() {
    this.group.name = 'shore-effects';
    this.geometry.setAttribute('position',this.points.attribute);
    this.geometry.setAttribute('color',this.colors.attribute);
    this.geometry.setIndex(this.faces.attribute);
    this.geometry.boundingSphere = this.bounds;
    this.paint.forceSinglePass = true;
    this.surface.name = 'shore-water';
    this.surface.layers.enable(1); // Draw on both the lake reflection and the main camera.
    this.surface.renderOrder = 4;
    this.surface.raycast = () => {};
    this.surface.matrixAutoUpdate = false;
    this.group.add(this.surface);
    this.clear();
  }

  clear() {
    this.count = this.indices = 0;
    this.geometry.setDrawRange(0,0);
    this.surface.visible = false;
  }

  private point(x:number,y:number,z:number,color:THREE.Color,alpha:number) {
    this.points.attribute.setXYZ(this.count,x,y,z);
    this.colors.attribute.setXYZW(this.count++,color.r,color.g,color.b,alpha);
  }

  private triangle(a:number,b:number,c:number) {
    const index = this.faces.attribute.array;
    index[this.indices++] = a;
    index[this.indices++] = b;
    index[this.indices++] = c;
  }

  // Connect two cross-sections, including their closing edge.
  private join(row:number,n:number) {
    for(let j=0;j<n;j++) {
      const a=row+j, b=row+(j+1)%n;
      this.triangle(a-n,b-n,a);
      this.triangle(a,b-n,b);
    }
  }

  // A tapered, faceted drop aligned with its actual velocity. The bright
  // facet and elongated back catch the light even when seen edge-on.
  private drop(x:number,y:number,z:number,dx:number,dy:number,dz:number,
               size:number,stretch:number,alpha:number) {
    const above=y-this.level;
    if(above<.001) return;
    size=Math.min(size,above);
    const h = Math.hypot(dx,dz);
    const length = Math.hypot(h,dy) || 1;
    const ux = h>1e-6 ? dz/h : 1, uz = h>1e-6 ? -dx/h : 0;
    dx/=length; dy/=length; dz/=length;
    const vx=dy*uz, vy=dz*ux-dx*uz, vz=-dy*ux;
    const start=this.count, tail=dy>0 ? Math.min(size*stretch,above/dy) : size*stretch;
    this.point(x-dx*tail,y-dy*tail,z-dz*tail,MIST,alpha*.33);
    this.point(x+dx*size,y+dy*size,z+dz*size,FOAM,alpha);
    this.point(x+ux*size,y,z+uz*size,SURF,alpha*.73);
    this.point(x+vx*size,y+vy*size,z+vz*size,GLINT,alpha);
    this.point(x-ux*size,y,z-uz*size,MIST,alpha*.74);
    this.point(x-vx*size,y-vy*size,z-vz*size,WATER,alpha*.64);
    for(let i=0;i<4;i++) {
      const a=start+2+i,b=start+2+(i+1)%4;
      this.triangle(start,a,b);
      this.triangle(start+1,b,a);
    }
  }

  private charge(time:number,quiet:boolean) {
    const t=clamp(1+(time-SHORE_TIMING.sprayStart)/.64,0,1);
    if (t<=0 || t>=1) return;
    const n=quiet ? 6 : 20;
    const gain=smoothstep(t,0,.17)*(1-smoothstep(t,.88,1));
    for(let i=0;i<n;i++) {
      const p=fract(t*(quiet ? .62 : 1.48)+i*.61803399);
      const phase=i*2.4 + p*(quiet ? .22 : 1.93);
      const r=(.09+.36*(1-p))*(.7+this.width);
      const a=r*Math.cos(phase), b=r*Math.sin(phase);
      const d=.07+.34*(1-p);
      const x=this.base.x+this.tangent.x*d+this.right.x*a+this.up.x*b;
      const y=this.base.y+this.tangent.y*d+this.up.y*b;
      const z=this.base.z+this.tangent.z*d+this.right.z*a+this.up.z*b;
      const alpha=gain*Math.sin(p*Math.PI)*(quiet ? .48 : .93);
      this.drop(x,y,z,this.base.x-x,this.base.y-y,this.base.z-z,.016+.019*p,2.4,alpha);
    }
  }

  // Parameter s is flight time divided by total travel time. Linear
  // horizontal velocity and gravity give a parabola with exact endpoints.
  private section(s:number) {
    const rise=.5*GRAVITY*TRANSIT*TRANSIT;
    this.center.copy(this.base).addScaledVector(this.path,s);
    this.center.y+=rise*s*(1-s);
    this.tangent.copy(this.path);
    this.tangent.y+=rise*(1-2*s);
    this.tangent.normalize();
    this.up.crossVectors(this.tangent,this.right).normalize();
  }

  private radius(s:number,clock:number,quiet:boolean) {
    const opening=.105+.895*smoothstep(s,0,.22);
    const lobes=quiet ? 1 : 1+.065*Math.sin(29*s-clock)+.032*Math.sin(47*s-clock*.8);
    return this.width*opening*(.83+.24*s)*lobes;
  }

  private jet(time:number,progress:number,pressure:number,quiet:boolean) {
    const clock = time*(quiet ? 2.3 : 12.3);
    const turns = 2.35*TAU;
    const strands = quiet ? 2 : 3;
    // Transparent blue body first, then fully three-dimensional winding
    // filaments. Draw the brightest facets last within this same batch.
    for(let strand=0;strand<=strands;strand++) {
      const n=strand ? 5 : SIDES;
      for(let i=0;i<=SECTIONS;i++) {
        const s=progress*i/SECTIONS;
        this.section(s);
        const radius=this.radius(s,clock,quiet)*(.52+.48*pressure);
        // Flatten the last cross-sections into the foam instead of
        // pushing a transparent cylinder through the surface.
        this.up.multiplyScalar(clamp((this.center.y-this.level)/(1.3*radius),0,1));
        const phase=turns*s-clock+TAU*strand/strands;
        const wave=.5+.5*Math.sin(18*s-clock+strand*1.5);
        if(strand) {
          const offset=radius*(.94+.16*wave)*smoothstep(s,0,.105);
          this.center.addScaledVector(this.right,offset*Math.cos(phase));
          this.center.addScaledVector(this.up,offset*Math.sin(phase));
        }
        const row=this.count;
        const r=strand ? radius*(.058+.072*wave) : radius;
        for(let j=0;j<n;j++) {
          const angle=TAU*j/n;
          const cos=Math.cos(angle),sin=Math.sin(angle);
          const a=r*cos, b=r*sin;
          const caustic=.5+.5*Math.cos(angle*3-phase);
          const tint=strand ? (j===1 ? FOAM : strand===2 ? MIST : SURF) :
            caustic>.87 ? MIST : sin>.18 ? SURF : WATER;
          const alpha=strand ? .23+.44*wave : .21+.14*caustic;
          this.point(this.center.x+this.right.x*a+this.up.x*b,
            this.center.y+this.up.y*b,this.center.z+this.right.z*a+this.up.z*b,
            tint,pressure*alpha);
        }
        if(i) this.join(row,n);
      }
    }
    const n=quiet ? 7 : 34;
    for(let i=0;i<n;i++) {
      const s=fract(i*.61803399 + time*(quiet ? .43 : 1.72));
      if(s<.075 || s>=progress) continue;
      this.section(s);
      const a=i*2.4+s*8.4;
      const r=this.radius(s,clock,quiet)*(1.1+.98*fract(i*.342));
      this.center.addScaledVector(this.right,r*Math.cos(a));
      this.center.addScaledVector(this.up,r*Math.sin(a));
      const {x,y,z}=this.center;
      const alpha=pressure*Math.sin(s*Math.PI)*.95;
      const size=.012+.024*fract(i*.372);
      this.drop(x,y,z,this.tangent.x,this.tangent.y,this.tangent.z,size,2.6,alpha);
      if(!quiet && i%5===0) this.drop(x,y,z,0,1,0,size*.52,3.6,alpha);
    }
  }

  // A raised ridge with a soft skirt on both sides. The crown has taller
  // scalloped fingers and a curling lip, leaving the animal visible inside.
  private ring(x:number,y:number,z:number,radius:number,width:number,
               height:number,phase:number,opacity:number,crown=false,tiny=false) {
    if(opacity<.001) return;
    const n=tiny ? 12 : 40;
    for(let band=0;band<3;band++) {
      const row=this.count;
      for(let i=0;i<n;i++) {
        const angle=i*TAU/n;
        const grain=Math.sin(7*angle+phase)*.62+Math.sin(11*angle-1.31*phase)*.38;
        const lip=crown ? Math.pow(.52+.48*grain,2) : 0;
        const r=radius*(1+grain*(crown ? .07 : .022)) + width*(band-1)
          + (band===1 ? lip*width*.77 : 0);
        const h=band===1 ? height*(crown ? .3+1.24*lip : 1+.18*grain) : 0;
        const color=band===1 ? (crown || grain>0 ? FOAM : MIST) : SURF;
        const alpha=band===1 ? .86+.14*grain : crown ? .22 : 0;
        this.point(x+Math.cos(angle)*r,y+.024+h,z+Math.sin(angle)*r,color,opacity*alpha);
      }
      if(band) this.join(row,n);
    }
  }

  private impact(frame:ShoreFrame,age:number,quiet:boolean) {
    const plunge=frame.action==='plunge';
    const duration=plunge ? .14 : SHORE_TIMING.sprayEnd-SHORE_TIMING.sprayStart;
    if(age<0 || age>duration+1.24) return;
    const {x,z}=frame.target;
    const y=frame.waterY;
    const scale=plunge ? 1.23 : clamp(.62+this.width*1.42,.84,1.12);
    const pulse=plunge ? clamp(frame.splash,0,1) :
      smoothstep(age,0,.08)*(1-smoothstep(age,duration,duration+.35));
    const foam=pulse*(quiet ? .64 : 1);
    const clock=age*(quiet ? 2 : 7);
    const r=scale*(plunge ? .46+.55*smoothstep(age,0,.65) : .34+.028*Math.sin(clock));
    if(foam>.001) {
      const lift=(plunge ? .56 : .29)*scale*(quiet ? .35 : 1);
      this.ring(x,y,z,r,.15*scale,lift*foam,clock,foam,true);
      this.ring(x,y,z,r*.81,r*.37,.085*scale,-clock,foam*.94);
      if(!plunge) this.ring(x,y,z,.14,.135,.12*foam,clock*.75,foam);
    }
    const interval=plunge ? .19 : .36;
    const waves=plunge ? 3 : 6;
    for(let i=0;i<waves;i++) {
      if(quiet && i%2) continue;
      const t=age-interval*i;
      if(t<0 || t>=1.12) continue;
      const u=t/1.12;
      const size=scale*(.38+1.64*u*(1.32-.32*u));
      const alpha=smoothstep(u,0,.1)*(1-smoothstep(u,.15,1))*(quiet ? .39 : .7);
      this.ring(x,y,z,size,.038+.088*u,.018+.056*(1-u),i*2+.9*u,alpha);
    }

    // Evaluate each launch analytically, including the exact time it
    // reaches the lake again. A slow frame cannot tunnel under the water.
    const total=plunge ? 72 : 108;
    for(let i=0;i<total;i+=quiet ? 4 : 1) {
      const t=age-duration*i/total;
      if(t<0) break;
      const seed=fract((i+1)*.61803399);
      const angle=i*2.399963+.19*Math.sin(i*2.3);
      const vy=(plunge ? 2.6+seed*2.17 : 1.7+seed*1.94)*(quiet ? .56 : 1);
      const speed=scale*(.54+1.29*fract((i+2)*.41421356))*(quiet ? .73 : 1);
      const flight=2*vy/GRAVITY;
      const dx=Math.cos(angle),dz=Math.sin(angle);
      const inner=plunge ? .46 : .126;
      const distance=inner+speed*Math.min(t,flight);
      const px=x+distance*dx, pz=z+distance*dz;
      if(t>=flight) {
        const u=(t-flight)/.23;
        if(!quiet && i%5===0 && u<1) {
          this.ring(px,y,pz,.045+.22*u,.028,.025*(1-u),i,.48*(1-u),false,true);
        }
        continue;
      }
      const altitude=t*(vy-.5*GRAVITY*t);
      const opacity=smoothstep(t,0,.047)*(1-smoothstep(t,flight-.072,flight));
      const size=(.022+.048*fract((i+3)*.371))*scale;
      const py=y+altitude;
      this.drop(px,py,pz,dx*speed,vy-GRAVITY*t,dz*speed,
        size,1.36+.56*Math.abs(vy-GRAVITY*t),opacity*(quiet ? .57 : .97));
      if(!quiet && i%7===0) this.drop(px,py,pz,-dz,.1,dx,size*.48,3.4,opacity);
    }
  }

  update(frame: ShoreFrame | undefined, dt: number, reducedMotion: boolean) {
    if(this.disposed) return;
    if(!frame || frame.done || !(dt>=0) ||
       !Number.isFinite(frame.time+frame.waterY+dt+frame.target.x+frame.target.z+frame.jet+frame.splash)) {
      this.clear();
      return;
    }
    // The action clock also drives the animated muzzle. Never integrate a
    // separate phase that could drift after pausing or a display-rate change.
    this.count=this.indices=0;
    this.level=frame.waterY;
    const t=frame.time;
    const {sprayStart,sprayEnd,landing}=SHORE_TIMING;
    this.bounds.center.copy(frame.target);
    this.bounds.radius=4.5;
    if(frame.action==='spray') {
      this.base.copy(frame.mouth);
      this.path.subVectors(frame.target,frame.mouth);
      const length=this.path.length();
      if(!Number.isFinite(length) || length<.05) {this.clear();return;}
      const horizontal=Math.hypot(this.path.x,this.path.z);
      this.bounds.radius=length+4;
      this.width=clamp(.092+.022*length,.15,.292);
      this.right.set(this.path.z,0,-this.path.x);
      if(horizontal<.0001) this.right.set(1,0,0);
      else this.right.multiplyScalar(1/horizontal);
      if(t>=sprayStart-.64 && t<sprayStart) {
        this.section(0);
        this.charge(t,reducedMotion);
      }
      if(t>sprayStart && t<sprayEnd && frame.jet>0) {
        this.jet(t-sprayStart, Math.min(1,(t-sprayStart)/TRANSIT),clamp(frame.jet,0,1),reducedMotion);
      }
      this.impact(frame,t-sprayStart-TRANSIT,reducedMotion);
    } else {
      this.impact(frame,t-landing,reducedMotion);
    }
    if(!this.indices) {this.clear();return;}
    this.geometry.setDrawRange(0,this.indices);
    this.points.commit(this.count);
    this.colors.commit(this.count);
    this.faces.commit(this.indices);
    this.surface.visible=true;
  }

  dispose() {
    if(this.disposed) return;
    this.clear();
    this.disposed=true;
    this.group.removeFromParent();
    this.group.clear();
    this.geometry.dispose();
    this.paint.dispose();
  }
}
