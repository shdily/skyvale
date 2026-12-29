// Metres, Y up. A hall looks out along local +Z (v). The elevation, walkable
// threshold, door reveals, flight envelope and drawn plan share these values.
import { GATE_AXIS, GATE_FLOOR, HARBOR_TOWERS, KEEP, KEEP_DRUM_FOOT } from './painterly/harborFort';

import { SUMMIT } from './heroSites';
import { WATER_LEVEL } from './waterLevel';

export type HallId = 'quay' | 'orrery' | 'tempest';
export interface Hall {
  id: HallId; x: number; z: number; east: boolean;
  floor: number; halfW: number; halfD: number; height: number;
  door: number; spring: number; wall: number;
  aisles: number; bays: number; table: number;
}
export const OBSERVATORY = { x:238, z:-94 };
export const COURT_Y = 19.95;
export const GATE_TREAD = GATE_FLOOR + .166;
export const LAKE_Y = WATER_LEVEL + 4.15;
export const LAKE_BANK = 276;
export const LAKE_AXIS = OBSERVATORY.z - .6;
export const LAKE_PATH = { x:278.3, near:LAKE_AXIS+4.42, count:13, depth:1.24, rise:.12, width:4.08 };
export const pathLength = LAKE_PATH.depth * LAKE_PATH.count;
export const bankTurn = (z:number) => {
  const t=Math.max(0,Math.min(1,(z-LAKE_PATH.near)/pathLength));
  return LAKE_PATH.x+1.72*t*t*(3-2*t);
};
const pathSteps = { start:-LAKE_PATH.near-LAKE_PATH.depth*.5, count:LAKE_PATH.count,
  depth:LAKE_PATH.depth, rise:LAKE_PATH.rise };
export const QUAY_HALL: Hall = {
  id:'quay', ...KEEP, z:GATE_AXIS, east:true, halfW:8.45, halfD:8.5,
  door:2.26, spring:3.69, wall:1.12, aisles:4.45, bays:3, table:-4.8,
};
export const LAKE_HALL: Hall = {
  id:'orrery', x:OBSERVATORY.x, z:LAKE_AXIS, east:true, floor:LAKE_Y, halfW:5.3, halfD:5.3,
  height:7.24, door:1.9, spring:3.0, wall:.82, aisles:3.38, bays:2, table:0,
};
export const STORM_HALL: Hall = {
  id:'tempest', x:468, z:-108.6, east:false, floor:COURT_Y+.84, halfW:12.1, halfD:8.9,
  height:14.1, door:3.05, spring:4.53, wall:1.36, aisles:6.63, bays:3, table:-5.1,
};
// The lead cap sits on a 1:1 pitch. The main slates, seams and dormers
// use this same section for building, rider clearance and the camera arm.
export const STORM_ROOF = {
  half:STORM_HALL.halfW+.30, reach:STORM_HALL.halfD+.63,
  ridge:STORM_HALL.floor+STORM_HALL.height+STORM_HALL.halfD+.73,
  cap:.13, front:STORM_HALL.halfD-1.21,
};
export const STORM_DORMERS = [
  [-7.65,1,1], [0,1,1.16], [7.65,1,1], [-4.1,-1,1], [4.1,-1,1],
].map(([u,side,scale])=>{
  const sill=STORM_ROOF.ridge-STORM_ROOF.front+.24;
  return {u,side,scale,sill,peak:sill+3.61*scale};
});
export const HALLS = [QUAY_HALL, LAKE_HALL, STORM_HALL] as const;

// Offset paired columns from the openings, including their widest plinths.
export const columnAt = (h: Hall, i:number) => (2*i+1-h.bays)*(h.halfD-h.wall)/h.bays;
export const pedestalRadius = (h:Hall) => h.id==='orrery' ? .99 : 1.41;
export const OCEAN_GATE = { x:-135, inner:2.46, depth:3.4, spring:GATE_FLOOR+3.15 };
export const STORM_GATE = { z:-91.5, inner:3.62, depth:3.2, spring:COURT_Y+4.65 };
export const STORM_MERLON = {pitch:3, count:8, halfWidth:.83, coping:12.92, halfRise:.10};
export const STORM_TOWERS = [
  [416,-92,3.6,26], [442,-112,4.2,35], [494,-112,4.2,37], [520,-90,3.6,28], [468,-126,5.4,48],
  [442,STORM_GATE.z,3.85,24], [494,STORM_GATE.z,3.85,26],
] as const;
export const LAKE_TOWERS = [
  [-6.8,3.6,1.45,18], [7.4,3,1.6,20.5], [-5.6,-5.6,1.3,16.5], [5.8,-5.4,1.38,17.8], [-10.2,-.8,1.15,14.8],
] as const;
// Centre, width, parapet height, yaw, depth. Side walls return all the way
// to the gate towers. The two windward wings follow the sloping escarpment.
export const STORM_WALLS = [
  [428,-98,28,11,.25,3.2], [508,-96,28,11,-.24,3.2],
  [468,-118.7,55,13,0,3.2], [442,-105,27.4,12,Math.PI/2,3.2], [494,-105,27.4,12,Math.PI/2,3.2],
] as const;
export const QUAY_RETURNS = [
  [-148.9,-3.62,27.65,6.9,0,1.03], [-148.9,23.62,27.65,6.9,0,1.03],
  [-162.25,10,28.25,6.9,Math.PI/2,1.03],
] as const;
export const LAKE_RAIL = 1.91;
export const LAKE_SPAN_START = 246;
export const LAKE_SPAN_END = 275.7;
export const QUAY_STEPS = {start:-138.66, count:4, depth:.64, rise:.12};
export const STORM_STEPS = {start:-95.21, count:6, depth:.61, rise:.14};
export const firstRiser = (s:typeof QUAY_STEPS) => s.start+s.depth*.5;
export const lastTread = (s:typeof QUAY_STEPS) => firstRiser(s)-s.depth*s.count;

// The foot is flat on each tread. Blend across a shoe length at the riser
// so all stride lengths and the reverse journey use the same elevation.
function ramp(along:number, s:typeof QUAY_STEPS) {
  const run=firstRiser(s)-along;
  const index=Math.round(run/s.depth);
  const t=Math.min(1,Math.max(0,.5+(run-index*s.depth)/.20));
  return Math.min(s.count,Math.max(0,index+t))*s.rise;
}

// Terrain stays below the stonework. A small blend at the west gate avoids
// the old islet poking through the threshold. The storm court cuts into the
// hillside and has a tapered apron in front, leaving distant slopes untouched.
export function gradeCourt(x:number,z:number,ground:number) {
  if (x>268 && x<298 && z>LAKE_AXIS-10 && z<LAKE_PATH.near+pathLength+7) {
    // Bank the road up the south shore. Ease the old nine-metre cut back
    // into the hillside over a long grade, leaving open water untouched.
    const length=Math.min(pathLength, Math.max(0,z-LAKE_PATH.near));
    const centre=bankTurn(z);
    const dx=Math.max(0, x-centre-2.04, (z<LAKE_PATH.near?LAKE_SPAN_END:centre-2.04)-x);
    const dz=Math.max(0,LAKE_AXIS-2.04-z,z-LAKE_PATH.near-pathLength);
    const t=Math.max(0,1-Math.hypot(dx/(x>centre?16:6.4),dz/6.5));
    const grade=LAKE_Y-.078+length/LAKE_PATH.depth*LAKE_PATH.rise;
    return ground+(grade-ground)*t*t*(3-2*t);
  }
  if (x < -132 && x > -143 && Math.abs(z-GATE_AXIS)<4.4) {
    const a=Math.min(1,(-132-x)/.8,(x+143)/1.85,(4.4-Math.abs(z-GATE_AXIS))/1.22);
    return ground+Math.min(0,.315-ground)*a;
  }
  if (x>434 && x<502 && z>-126 && z<-81) {
    const edge=Math.max(Math.abs(x-468)-25,-z-119,z+89);
    const t=Math.max(0,Math.min(1,1-edge/8.6));
    return ground+(COURT_Y-.05-ground)*t*t*(3-2*t);
  }
  return ground;
}

export function strongholdFloor(x:number,z:number):number|undefined {
  if (x < -130.4 && x >= -162.8) {
    const u=Math.abs(z-GATE_AXIS);
    if (x > -136.65 && u<2.54) return GATE_TREAD - Math.min(.136,Math.max(0,x+132.38)*.25);
    if (x <= -136.65 && u<14.14) {
      if (u<3.86) return GATE_TREAD+ramp(x,QUAY_STEPS);
      return QUAY_HALL.floor;
    }
  }
  if (x>441.8 && x<494.2 && z<STORM_GATE.z+1.82 && z>=-119.1) {
    if (Math.abs(x-468)<STORM_HALL.halfW+.52 && z<firstRiser(STORM_STEPS)+.10) {
      return COURT_Y+ramp(z,STORM_STEPS);
    }
    return COURT_Y;
  }
  if(x>=LAKE_SPAN_END && x<282.2 && z>=LAKE_AXIS-2.04 && z<LAKE_PATH.near+pathLength){
    if(z<LAKE_PATH.near && x<=LAKE_PATH.x+LAKE_PATH.width*.5) return LAKE_Y+ramp(-z,pathSteps);
    if(Math.abs(x-bankTurn(z))<LAKE_PATH.width*.5) return LAKE_Y+ramp(-z,pathSteps);
  }
  if (x>226 && x<LAKE_SPAN_END && Math.abs(z-LAKE_AXIS)<12) {
    if ((x-OBSERVATORY.x)**2+(z-OBSERVATORY.z)**2<8.86**2 ||
        (x>=LAKE_SPAN_START && Math.abs(z-LAKE_AXIS)<=LAKE_RAIL+.18)) return LAKE_Y;
  }
  return undefined;
}

type Spans = readonly (readonly [number,number,number,number,number,number])[];
function hitsSpan(x:number,z:number,margin:number,spans:Spans) {
  for(const [cx,cz,width,,a,depth] of spans){
    const c=Math.cos(a),s=Math.sin(a);
    if (Math.abs((x-cx)*c-(z-cz)*s)<width/2+margin &&
        Math.abs((x-cx)*s+(z-cz)*c)<depth/2+margin) return true;
  }
  return false;
}

/** Highest solid surface in the flight corridor. Ground navigation uses
 * the openings below it. Keep the flight wall and the roof silhouette tied
 * to the same dimensions as addBatchedTower in GrandWorldLandmarks. */
type Towers = readonly (readonly [number, number, number, number])[];
type HeightAt = (x:number, z:number) => number;
function towerTop(x:number,z:number,m:number,towers:Towers,ground:HeightAt) {
  const basin = towers === LAKE_TOWERS;
  let top = -Infinity;
  for(const [u,v,r,h] of towers) {
    const cx = basin ? OBSERVATORY.x+u : u, cz = basin ? OBSERVATORY.z+v : v;
    if(Math.abs(x-cx)>r*1.32+m || Math.abs(z-cz)>r*1.32+m) continue;
    const d = Math.max(0, Math.hypot(x-cx,z-cz)-m);
    if (d>r*1.32) continue;
    const y = towers===HARBOR_TOWERS ? cz===GATE_AXIS ? KEEP_DRUM_FOOT : GATE_FLOOR-2.2
      : basin ? WATER_LEVEL-2.1 : ground(cx,cz)-2.2;
    const eave = y+h*1.02+1.22;
    // Roof narrows towards the spindle. Leave clearance for the vane.
    top=Math.max(top, eave + (d<.89 ? h*.44+3.1 : Math.max(.16,1-d/(r*.94))*h*.44));
  }
  return top;
}
function wallTop(x:number,z:number,m:number,spans:Spans,ground:HeightAt){
  let top=-Infinity;
  for(const [cx,cz,width,h,a,depth] of spans){
    const c=Math.cos(a), s=Math.sin(a);
    if (Math.abs((x-cx)*c-(z-cz)*s)>width/2+m+.24 ||
        Math.abs((x-cx)*s+(z-cz)*c)>depth/2+m+.24) continue;
    top=Math.max(top,spans===STORM_WALLS ? ground(cx,cz)-2.4+h+1.7 : GATE_FLOOR+h+1.6);
  }
  return top;
}
function stormPitch(u:number,v:number,m:number) {
  const roof=STORM_ROOF;
  if(Math.abs(u)>roof.half+m+.01 || Math.abs(v)>roof.reach+m+.01)return -Infinity;
  // For a horizontal disk, the highest contact on the main roof is the
  // point nearest the ridge. Allow for the raised seams and lead saddles.
  let top=roof.ridge+Math.min(roof.cap,.48-Math.max(0,Math.abs(v)-m));
  for(const dormer of STORM_DORMERS){
    const {scale,side,peak}=dormer;
    const depth=side*v, across=Math.max(0,Math.abs(u-dormer.u)-m);
    if(across>1.65*scale || depth>roof.front+.42*scale+m ||
      depth<roof.front-4.22*scale-m)continue;
    top=Math.max(top,peak+Math.min(0,.15*scale-across));
  }
  return top+.01;
}
export function strongholdRoof(x:number,z:number,m:number,ground:HeightAt) {
  let top=-Infinity;
  if(x<-130 && Math.abs(z-GATE_AXIS)<25) {
    top = Math.max(towerTop(x,z,m,HARBOR_TOWERS,ground),wallTop(x,z,m,QUAY_RETURNS,ground));
    if(Math.abs(x-OCEAN_GATE.x)<OCEAN_GATE.depth/2+m+.6 && Math.abs(z-GATE_AXIS)<12+m) top=Math.max(top,GATE_FLOOR+10);
  } else if(x>406 && x<530 && z< -83 && z> -136) {
    top=Math.max(towerTop(x,z,m,STORM_TOWERS,ground),wallTop(x,z,m,STORM_WALLS,ground));
    const u=Math.abs(x-STORM_HALL.x), v=Math.abs(z-STORM_GATE.z);
    if(v<STORM_GATE.depth/2+m+.6 && u<26+m) {
      const {pitch,count,halfWidth,coping,halfRise}=STORM_MERLON;
      const bay=Math.min(count,Math.round(u/pitch));
      const raised=Math.abs(u-bay*pitch)<halfWidth+m+.01 && v<STORM_GATE.depth/2+m+.18;
      top=Math.max(top,COURT_Y+(raised?coping+halfRise+.01:12));
    }
    top=Math.max(top,stormPitch(x-STORM_HALL.x,z-STORM_HALL.z,m));
  } else if(x>221 && x<278 && Math.abs(z-LAKE_AXIS)<17) {
    top=towerTop(x,z,m,LAKE_TOWERS,ground);
    const r = Math.hypot(x-OBSERVATORY.x,z-OBSERVATORY.z)-m;
    if(r<3.35) top=Math.max(top,WATER_LEVEL+(r<1.75?42:r<2.78?34:19));
  } else return top;
  for(const h of HALLS) {
    if(Math.abs(x-h.x)<(h.east?h.halfD:h.halfW)+m+.74 &&
       Math.abs(z-h.z)<(h.east?h.halfW:h.halfD)+m+.74) top=Math.max(top,h.floor+h.height+1.35);
  }
  return top;
}

function blocksArch(u:number,y:number|undefined,margin:number,half:number,spring:number) {
  const r=half-margin;
  return u>r || (y!==undefined && y>spring && u*u+(y-spring)**2>r*r);
}

function hitsHall(h:Hall,x:number,z:number,m:number,y?:number) {
  const u=Math.abs(h.east?z-h.z:x-h.x), v=h.east?x-h.x:z-h.z;
  if(u>h.halfW+m+.34||Math.abs(v)>h.halfD+m+.31) return false;
  if(y!==undefined && y>h.floor+h.height-.36-m) return true;
  if(u>h.halfW-h.wall-m || v< -h.halfD+h.wall+m) return true;
  if(v>h.halfD-h.wall-m-.16 && blocksArch(u,y,m,h.door,h.floor+h.spring)) return true;
  if((u-h.aisles)**2<(m+.72)**2)for(let i=0;i<h.bays;i++) {
    if(Math.abs(v-columnAt(h,i))<m+.72)return true;
  }
  return u*u+(v-h.table)**2 < (pedestalRadius(h)+m)**2;
}

export function nearStronghold(x:number,z:number) {
  return (x<-110 && Math.abs(z-10)<43) || (x>202 && x<297 && Math.abs(z-LAKE_AXIS)<32)
    || (x>394 && x<542 && z< -66 && z> -151) || (Math.abs(x-12)<37 && Math.abs(z+96)<37);
}

// Test the entire gate profile for the camera and a horizontal disk for the
// traveller. Do not apply an invisible cap across a traversable door.
export function hitsStronghold(x:number,z:number,m:number,y?:number) {
  if (x < -130 && Math.abs(z-GATE_AXIS)<24) {
    const u=Math.abs(z-GATE_AXIS);
    if (x>OCEAN_GATE.x-1.9-m && x<OCEAN_GATE.x+2.18+m && u<12+m
        && blocksArch(u,y,m,OCEAN_GATE.inner,OCEAN_GATE.spring))return true;
    // Open leaves and their hinge plates turn back along the passage.
    if (x<-135.85+m && x>-138.63-m && u>2.25-m && u<2.68+m) return true;
    if (x<-136.6 && x>-141.25 && Math.abs(u-3.94)<.31+m) return true;
    if (hitsSpan(x,z,m,QUAY_RETURNS) || hitsHall(QUAY_HALL,x,z,m,y)) return true;
    for (const [cx,cz,r] of HARBOR_TOWERS) {
      if (cz===GATE_AXIS) continue; // This drum now bears on the roof, above the hall.
      if ((x-cx)**2+(z-cz)**2 < (r*1.26+m)**2) return true;
    }
  } else if (x>406 && x<530 && z< -85 && z> -136) {
    const u=Math.abs(x-468);
    if (Math.abs(z-STORM_GATE.z)<STORM_GATE.depth/2+.31+m && u<26+m &&
        blocksArch(u,y,m,STORM_GATE.inner,STORM_GATE.spring))return true;
    // Low curbs separate the raised stairs from the two side courts.
    if (Math.abs(u-12.44)<.21+m && z<firstRiser(STORM_STEPS)+.23+m && z>-100.31-m
        && (y===undefined||y<STORM_HALL.floor+1.14+m))return true;
    if (hitsSpan(x,z,m+.09,STORM_WALLS)||hitsHall(STORM_HALL,x,z,m,y))return true;
    for (const [cx,cz,r] of STORM_TOWERS) if ((x-cx)**2+(z-cz)**2 < (r*1.27+m)**2) return true;
  } else if (x>221 && x<278 && Math.abs(z-LAKE_AXIS)<17) {
    if (x>LAKE_SPAN_START-m && x<LAKE_SPAN_END+m && Math.abs(Math.abs(z-LAKE_AXIS)-LAKE_RAIL)<m+.12
        && (y===undefined||y<LAKE_Y+1.22+m))return true;
    if (hitsHall(LAKE_HALL,x,z,m,y))return true;
    for (const [dx,dz,r] of LAKE_TOWERS) {
      if ((x-OBSERVATORY.x-dx)**2+(z-OBSERVATORY.z-dz)**2 < (r*1.19+m)**2)return true;
    }
  }
  return false;
}

// Clip the particle centre in world space. All four vertices agree even
// for slanted rain. Through the door, drops beyond the eaves remain visible.
export function shelterShader(summitFloor:number) {
  const n=(value:number)=>value.toFixed(4);
  const box=(x:number,z:number,w:number,d:number,top:number)=>
    `if(p.y<${n(top)} && all(lessThan(abs(p.xz-vec2(${n(x)},${n(z)})),vec2(${n(w)},${n(d)}))))return true;`;
  const {x,z,yaw,scale}=SUMMIT;
  return /* glsl */ `
    bool underMasonry(vec3 p) {
      ${HALLS.map(h=>box(h.x,h.z,(h.east?h.halfD:h.halfW)+.24,(h.east?h.halfW:h.halfD)+.24,h.floor+h.height+.38)).join('\n')}
      ${box(OCEAN_GATE.x, GATE_AXIS, OCEAN_GATE.depth/2+.14, 12, GATE_FLOOR+7.5)}
      ${box(468,STORM_GATE.z,26,STORM_GATE.depth/2+.24,COURT_Y+11.6)}
      vec2 delta = p.xz - vec2(${n(x)},${n(z)});
      vec2 localPoint = mat2(${n(Math.cos(yaw))},${n(Math.sin(yaw))},${n(-Math.sin(yaw))},${n(Math.cos(yaw))}) * delta;
      return p.y<${n(summitFloor+9.55*scale-SUMMIT.drop)}
        && all(lessThan(abs(localPoint), vec2(${n(9.3*scale)},${n(6.24*scale)})));
    }`;
}

export function insideHall(x:number,z:number) {
  return HALLS.find(h=>Math.abs(x-h.x)<(h.east?h.halfD:h.halfW)+1 &&
    Math.abs(z-h.z)<(h.east?h.halfW:h.halfD)+1);
}
