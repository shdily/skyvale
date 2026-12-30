/** Outdoor passages. The renderer and the flight controller consume the same
 * world-space planes. No progression, inventory or teleport state is changed. */
export interface SkyRing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distance: number;
}

export interface SkyPassage {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  readonly length: number;
  readonly rings: readonly SkyRing[];
}

export const RING_RADIUS = 4.65;
export const COLUMN_RADIUS = 5.7;
export const COLUMN_RISE = 11;
const RIDER_HEIGHT = 1.4;

function lane(id: string, x: number, y: number, z: number, endX: number, endZ: number, heights: number[]): SkyPassage {
  const length=Math.hypot(endX-x,endZ-z), dx=(endX-x)/length, dz=(endZ-z)/length;
  const rings=heights.map((y,i)=>{
    const distance=(length-10)*(i+1)/heights.length;
    return {x:x+distance*dx,z:z+distance*dz,y,distance};
  });
  return {id,x,y,z,dx,dz,length,rings};
}

// Heights include the existing 46 m look-ahead over ledges and roofs. The last
// ring always precedes the arrival point, leaving room for a voluntary descent.
export const SKY_PASSAGES: readonly SkyPassage[] = [
  lane('harbor',-71,1.7,-13,-188,-14,[14.1,14.1,14.1]),
  lane('falls',192,8,65,192,175,[20.5,20.4,23.2]),
  lane('orchard',-392,71,279,-416,378,[83.4,83.4,83.8]),
  lane('dunes',404,18.1,78,420,180,[30.5,30.5,36.3]),
  lane('whale',210,51.5,-401,233,-531,[63.9,63.9,66.1]),
  lane('shore',-49,35.6,371,-49,507,[48,48,48,48]),
  lane('windward',120,28.2,-139,179,-201,[48.5,76.4]),
  // Along the royal axis the rider dips after the outer arch, then rises
  // above the gatehouse. Centre each ring between cruise and sprint heights.
  lane('crown',747,62,56,747,-68,[81.7,79.4,93.5]),
];

export interface SkyCurrent {
  speed: number;
  floor: number;
  lane: SkyPassage | null;
  /** Forward pass reported to the controller during this boost. An inbound
   * approach can start the boost before the first scoreable crossing. */
  lastRing: SkyRing | null;
  boostRing: SkyRing | null;
  boost: number;
  x: number;
  y: number;
  z: number;
}

interface FootPosition { x:number; y:number; z:number }

/** Sample before computing horizontal speed and clearance, only during free
 * flight. Deliberate landing and stamina exhaustion bypass the entire effect.
 * A new flight owns a new state. Repeated hovering in a ring cannot retrigger it. */
export function sampleSkyCurrent(glide: {current?: SkyCurrent}, feet: FootPosition, dt: number): SkyCurrent {
  const {x,y,z}=feet;
  const state=glide.current ??= {
    speed:1, floor:-Infinity, lane:null, lastRing:null, boostRing:null, boost:0, x,y,z,
  };
  state.boost=Math.max(0,state.boost-dt);
  state.floor=-Infinity;
  // A reset or a teleport must not sweep through the intervening rings.
  if((x-state.x)**2+(z-state.z)**2>40**2) {
    state.lane=null;
    state.lastRing=null;
    state.boostRing=null;
    state.boost=0;
    state.x=x; state.y=y; state.z=z;
  }
  for(const path of SKY_PASSAGES) {
    const ox=x-path.x,oz=z-path.z;
    const along=ox*path.dx+oz*path.dz;
    const side=ox*path.dz-oz*path.dx;
    const outside=along < -COLUMN_RADIUS || along>path.length+3 || Math.abs(side)>12;
    if(outside && state.lane===path) state.lane=null;
    if(ox*ox+oz*oz<=COLUMN_RADIUS**2 && y<path.y+COLUMN_RISE+4) state.lane=path;
    if(state.lane===path) state.floor=path.y+COLUMN_RISE;
    if(along < 0 || along > path.length+35 || Math.abs(side)>RING_RADIUS+35) continue;
    const previous=(state.x-path.x)*path.dx+(state.z-path.z)*path.dz;
    if(previous===along) continue;
    for(const ring of path.rings) {
      // Intersect the swept rider segment with the plane. A long frame can
      // pass from one side to the other without ever lying inside a thin tube.
      if(previous===ring.distance || (previous-ring.distance)*(along-ring.distance)>0) continue;
      const t=(ring.distance-previous)/(along-previous);
      const across=(state.x+(x-state.x)*t-ring.x)*path.dz-(state.z+(z-state.z)*t-ring.z)*path.dx;
      const vertical=state.y+(y-state.y)*t+RIDER_HEIGHT-ring.y;
      if(across*across+vertical*vertical>(RING_RADIUS-.42)**2)continue;
      // Both directions grant speed, once per ring cooldown. Turning back
      // through the aperture can still earn the first forward pass without
      // extending the boost or counting repeated oscillations.
      if (state.boostRing !== ring || state.boost === 0) {
        state.boostRing=ring;
        state.lastRing=null;
        state.boost=2.15;
      }
      if (along > previous) state.lastRing=ring;
    }
  }
  const fade=Math.min(1,state.boost/1.42);
  state.speed=1+.24*fade*fade*(3-2*fade);
  state.x=x; state.y=y; state.z=z;
  return state;
}
