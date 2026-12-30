import type { ActionState, ArenaSurface, Point } from './actionTypes';

const TAU = 2*Math.PI;
const turns = [0, -.55, .55, -1.05, 1.05, -1.55, 1.55, -2.05, 2.05, -2.6, 2.6, Math.PI];
const clamp = (v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
const shortest = (v:number)=>v-TAU*Math.round(v/TAU);

/** Place the controllable traveller on the entry footprint. The immutable
 * anchor lives on FieldSurface, so movement cannot drag the terrain with it. */
export function openFormation(state:ActionState, spawn:Point) {
  const len = Math.hypot(spawn.x, spawn.z);
  if (!Number.isFinite(len) || len < .9) throw new RangeError('No room for an encounter');
  const { player, foe } = state;
  player.x = player.z = 0;
  player.dx = spawn.x / len;
  player.dz = spawn.z / len;
  foe.x = spawn.x;
  foe.z = spawn.z;
  foe.dx = -player.dx;
  foe.dz = -player.dz;
}

/** Search in polar coordinates around the traveller. A change of side arcs
 * around the traveller instead of interpolating through the character. */
export class FieldFormation implements Point {
  x = 0;
  z = 0;
  private angle = 0;
  private reach = 0;
  private flank = 1;
  private previous = -1;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastFoeX = Infinity;
  private lastFoeZ = Infinity;
  private lastRadius = -1;
  private lastFoeRadius = -1;
  private settled = false;

  constructor(private readonly surface: ArenaSurface) {}

  update(state: ActionState, dt:number, radius:number, foeRadius:number) {
    const { player:p, foe:f } = state;
    if (this.settled && p.x===this.lastX && p.z===this.lastZ &&
        f.x===this.lastFoeX && f.z===this.lastFoeZ && radius===this.lastRadius &&
        foeRadius===this.lastFoeRadius && this.previous===p.active) return;
    const dx = f.x-p.x, dz = f.z-p.z;
    const distance = Math.hypot(dx,dz);
    const facing = distance>.02 ? Math.atan2(dx,dz) : Math.atan2(p.dx,p.dz);
    const separation = Math.max(1.25, radius+.68);
    const forward = clamp((distance - foeRadius - radius)*.24, -.8, 1.18);
    const requested = Math.hypot(separation,forward);
    // For forward -Z, camera-right is +X, i.e. negative polar rotation.
    const preferred = facing-this.flank*Math.atan2(separation,forward);
    const min = Math.max(.6, radius+.34);
    let win = -Infinity, winAngle = preferred, winRange = 0;
    for (let i=0; i<turns.length; i++) {
      const a = preferred+turns[i]*this.flank, ax = Math.sin(a), az = Math.cos(a);
      const free = this.surface.range(p.x,p.z,ax,az,requested+.12);
      const d = clamp(free-.10,0,requested);
      const towardFoe = Math.hypot(dx-ax*d,dz-az*d);
      const cost = 5*Math.max(0,min-d) + 3*Math.max(0,radius+foeRadius+.15-towardFoe);
      const score = d-cost-.17*Math.abs(turns[i]);
      if (score>win) { win=score; winAngle=a; winRange=d; }
      if (i===0 && d>=requested-.001 && cost===0) break;
    }
    // Keep the new side until it is obstructed. This also avoids oscillation
    // when the traveller is near a small gap in a hedge or bridge railing.
    if (Math.sin(facing-winAngle)*this.flank < -.35) this.flank*=-1;
    const fresh = this.previous!==p.active;
    const delta = shortest(winAngle-this.angle);
    const turn = fresh ? delta : clamp(delta,-dt*6.5,dt*6.5);
    const a = this.angle+turn;
    const d = fresh ? winRange : this.reach+clamp(winRange-this.reach,-dt*8,dt*7);
    const room = Math.abs(turn-delta)<1e-6 && d<=winRange ? d :
      this.surface.range(p.x,p.z,Math.sin(a),Math.cos(a),d);
    if (room<Math.min(min,winRange*.8)) {
      // A pillar cuts the orbit. Rejoin the traveller on the reachable side.
      this.angle=winAngle; this.reach=winRange;
    } else {
      this.angle=shortest(a); this.reach=room;
    }
    this.previous=p.active;
    this.x=p.x+Math.sin(this.angle)*this.reach;
    this.z=p.z+Math.cos(this.angle)*this.reach;
    this.lastX=p.x; this.lastZ=p.z;
    this.lastFoeX=f.x; this.lastFoeZ=f.z;
    this.lastRadius=radius; this.lastFoeRadius=foeRadius;
    this.settled=Math.abs(delta-turn)<1e-5 && Math.abs(winRange-this.reach)<1e-5;
  }
}
