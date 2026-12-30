import type * as THREE from 'three';
import type { GroundTravelController } from '../render/GroundTravelController';
import type { Body, Point } from './actionTypes';

// Shorter than a footstep and the travel controller's collision radius. Long
// lunges, knockback and projectile traces must test the path, not just its end.
const STRIDE = .125;
const EPSILON = 1e-8;

/** Combat coordinates are offsets from the entry position, with world axes.
 * The traveller may move independently after combat, so freeze the origin. */
export class FieldSurface {
  readonly origin: THREE.Vector3;
  private readonly cruise: GroundTravelController;
  private readonly entryFloor: number;

  constructor(origin:THREE.Vector3,cruise:GroundTravelController) {
    this.origin = origin.clone();
    this.cruise = cruise;
    const y = cruise.battleGround(origin.x,origin.z);
    this.entryFloor = Number.isFinite(y) ? y : origin.y;
  }

  readonly supported = (x:number,z:number):boolean =>
    Number.isFinite(this.cruise.battleContact(this.origin.x+x,this.origin.z+z));

  readonly swimming = (x:number,z:number):boolean =>
    this.cruise.battleSwimming(this.origin.x+x,this.origin.z+z);

  // Off-platform effect samples must stay finite, but cannot grant movement.
  readonly worldGround = (x:number,z:number):number => {
    const y = this.cruise.battleGround(this.origin.x+x,this.origin.z+z);
    return Number.isFinite(y) ? y : this.entryFloor;
  };

  readonly ground = (x:number,z:number):number => this.worldGround(x,z)-this.origin.y;

  travellerFeet(x:number,z:number,surface:number):number {
    return this.cruise.battleFeet(this.origin.x+x,this.origin.z+z,surface);
  }

  clearView(from:THREE.Vector3,to:THREE.Vector3,extent:number):boolean {
    return this.cruise.clearBattleView(from,to,extent,true);
  }

  /** Distance along an unobstructed ray. Use the last successful step as
   * the reference height, even for very long traces up winding terrain. */
  range(x:number,z:number,dx:number,dz:number,range:number):number {
    const norm = Math.hypot(dx,dz);
    if (!(norm>EPSILON && range>0) || !Number.isFinite(x+z+norm+range)) return 0;
    dx /= norm;
    dz /= norm;
    x += this.origin.x;
    z += this.origin.z;
    let ax = x, az = z, y = this.cruise.battleContact(x,z);
    if (!Number.isFinite(y)) return 0;
    let clear = 0;
    while (clear < range) {
      const end = Math.min(clear+STRIDE,range);
      const bx = x+dx*end, bz = z+dz*end;
      const next = this.cruise.battleStep(ax,az,y,bx,bz);
      if (!Number.isFinite(next)) {
        // Resolve the contact to within a quarter millimetre. This also
        // avoids losing an entire frame of slow movement at a wall.
        let blocked = end;
        for (let i=0;i<9;i++) {
          const t = (clear+blocked)*.5;
          if (Number.isFinite(this.cruise.battleStep(ax,az,y,x+dx*t,z+dz*t))) clear = t;
          else blocked = t;
        }
        break;
      }
      clear = end;
      ax = bx;
      az = bz;
      y = next;
    }
    return clear;
  }

  move(body:Body,x:number,z:number):void {
    const dx = x-body.x, dz = z-body.z;
    const length = Math.hypot(dx,dz);
    if (!Number.isFinite(length) || length<=EPSILON) return;
    const clear = this.range(body.x,body.z,dx,dz,length);
    if (clear===length) {
      body.x = x;
      body.z = z;
      return;
    }
    body.x += dx*(clear/length);
    body.z += dz*(clear/length);
    if (Math.abs(dx)<=EPSILON || Math.abs(dz)<=EPSILON) return;
    // Spend only the untravelled component on sliding, never teleport to
    // an otherwise open destination on the far side of a corner.
    const sx = this.range(body.x,body.z,dx,0,Math.abs(x-body.x));
    const sz = this.range(body.x,body.z,0,dz,Math.abs(z-body.z));
    if (sx>sz) body.x += Math.sign(dx)*sx;
    else body.z += Math.sign(dz)*sz;
  }

  /** Keep the encounter bearing whenever possible. A visible and reachable
   * point in a cramped room takes precedence over the nominal separation. */
  spawn(dx:number,dz:number,distance:number):Point {
    if (!(distance>0) || !Number.isFinite(distance) || !this.supported(0,0)) return {x:0,z:0};
    const bearing = Number.isFinite(dx+dz) && Math.hypot(dx,dz)>EPSILON ? Math.atan2(dx,dz) : Math.PI;
    const eye = this.origin.clone().setY(this.entryFloor+1.05);
    const target = eye.clone();
    let best = 0, point = {x:0,z:0};
    for (let i=0;i<24;i++) {
      const angle = bearing + (i%2 ? 1 : -1)*Math.ceil(i/2)*Math.PI/12;
      const u = Math.sin(angle), v = Math.cos(angle);
      // A walkable rise may still hide a foe on its far side. Try a closer
      // point on this ray before abandoning the bearing for another one.
      for (let clear=this.range(0,0,u,v,distance);clear>best && clear>EPSILON;clear*=.75) {
        const x = u*clear, z = v*clear;
        target.set(this.origin.x+x,this.worldGround(x,z)+1.05,this.origin.z+z);
        if (!this.clearView(eye,target,.12)) continue;
        if (clear===distance) return {x,z};
        best=clear;
        point={x,z};
      }
    }
    return point;
  }
}
