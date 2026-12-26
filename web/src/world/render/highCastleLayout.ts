// 云冠王城. All construction dimensions are in metres relative to the forecourt.
// Keep this module independent of Three so the travel controller can use it
// without instantiating the scenery.
export const CASTLE = { x:747, y:62, z:-94 };
export const SIDES = [-1,1] as const;
export const PAVING = .16;
export const STAIR = { count:12, rise:.2, tread:.75, start:13, half:16 };
export const NAVE = PAVING + STAIR.count * STAIR.rise;
export const DAIS = { count:5, rise:.18, tread:.52, start:-32, half:10 };
export const THRONE = NAVE + DAIS.count * DAIS.rise;
export const BAYS = [-11,-20,-29,-38];
export const GARDEN = { x:22, z:24, r:5.3 };
export const LAMPS = [18,36,56];
export const TREES = [[33,10],[33,24],[33,37],[22,36],[12,33],[12,20],[31,-22],[34,-48]] as const;
export const GATES = [
  {z:46, half:12, depth:7, radius:6, spring:7.8, rise:6, top:16.5},
  {z:-3, half:22, depth:3, radius:6.6, spring:12.5, rise:7, top:31},
];

// Two circular arcs tangent to the jambs. The collision test uses the
// same pointed vault as the inner edge of the stonework.
export function archHeight(t:number) {
  const u = Math.min(1,Math.abs(t));
  return Math.sqrt((1-u)*(1+u/2));
}

export type Tower = { x:number; z:number; r:number; ledge:number; top:number; crown?:boolean };
export const TOWERS: Tower[] = [{x:0,z:-53,r:8,ledge:59,top:87,crown:true}];
export const WALLS = [{ x:0,z:-56,w:100,d:3,h:12 }];
for (const sign of SIDES) {
  TOWERS.push(
    {x:sign*12.5,z:46,r:5.4,ledge:23,top:38},
    {x:sign*50,z:46,r:5.8,ledge:17,top:31},
    {x:sign*50,z:-6,r:5.6,ledge:21,top:35},
    {x:sign*50,z:-56,r:5.9,ledge:25,top:42},
    {x:sign*22,z:-5,r:5.5,ledge:35,top:55},
    {x:sign*22,z:-43,r:6,ledge:43,top:66},
  );
  WALLS.push({x:sign*50,z:-5,w:3,d:102,h:10.5},{x:sign*31.25,z:46,w:37.5,d:3,h:9.5});
}

type Solid = {x:number;z:number;rx:number;rz:number;top:number;round:boolean};
const solids: Solid[] = [];
function box(x:number,z:number,w:number,d:number,top:number) {
  solids.push({x,z,rx:w/2,rz:d/2,top,round:false});
}
function disk(x:number,z:number,r:number,top:number) {
  solids.push({x,z,rx:r,rz:r,top,round:true});
}
for (const t of TOWERS) disk(t.x,t.z,t.r+1,t.top+3.5);
for (const w of WALLS) box(w.x,w.z,w.w+1,w.d+1,w.h+1.8);
for (const gate of GATES) {
  for (const sign of SIDES) box(sign*(gate.half+gate.radius)/2,gate.z,
    gate.half-gate.radius,gate.depth+1.6,gate.top+1);
}
box(0,-46.5,44,3,32);
box(0,-42,5.2,4.8,11.6);
for (const sign of SIDES) {
  box(sign*21.5,-24.75,3,40.5,31);
  for (const z of BAYS) {
    disk(sign*12.5,z,1.22,30);
    box(sign*23.85,z,2.1,2.3,26);
  }
  for (const z of LAMPS) disk(sign*7.8,z,.64,4.4);
  for (const [x,z] of TREES) disk(sign*x,z,1.4,9);
  disk(sign*GARDEN.x,GARDEN.z,GARDEN.r,7);
  for (const z of [-38.5,-14.5,6.5,30]) box(sign*47.7,z,2,2,11.7);
}

function aboveSteps(x:number,z:number,stair:typeof STAIR) {
  const distance=Math.min(stair.start-z,stair.half-Math.abs(x));
  return Math.min(stair.count,Math.max(0,Math.ceil(distance/stair.tread)))*stair.rise;
}

export function highCastleFloor(x:number,z:number):number|undefined {
  const u=Math.abs(x-CASTLE.x), v=z-CASTLE.z;
  if(v>66 || v< -54.6 || u>48.6 || (v>46 && u>6.5)) return;
  if (v<=-1.5 && v>=-46.5 && u<=22)
    return CASTLE.y + NAVE + aboveSteps(u,v,DAIS);
  return CASTLE.y + PAVING + (v> -1.5 ? aboveSteps(u,v,STAIR) : 0);
}

function touches(s:Solid,x:number,z:number,m:number) {
  const dx=Math.abs(x-s.x), dz=Math.abs(z-s.z);
  if(dx>s.rx+m || dz>s.rz+m) return false;
  return !s.round || dx*dx+dz*dz<=(s.rx+m)**2;
}

export function hitsHighCastle(x:number,z:number,margin:number,y?:number):boolean {
  const u=x-CASTLE.x, v=z-CASTLE.z;
  if(Math.abs(u)>58+margin || Math.abs(v)>63+margin) return false;
  const h=y===undefined ? -Infinity : y-CASTLE.y;
  for(const s of solids) {
    if(h<=s.top+margin && touches(s,u,v,margin)) return true;
  }
  if(y===undefined) return false;
  for(const g of GATES) {
    if(Math.abs(v-g.z)>g.depth/2+.8+margin || Math.abs(u)>g.radius+margin) continue;
    const underside=g.spring+g.rise*archHeight((Math.abs(u)+margin)/g.radius);
    if(h+margin>=underside && h-margin<=g.top+1) return true;
  }
  if(Math.abs(u)<=24+margin && v>=-49-margin && v<=-1+margin) {
    if(h+margin>=29 && h-margin<=45) return true;
    // Pendant lamps hang well below the timber vault.
    if(h+margin>=14 && h-margin<=29 && Math.abs(u)<3.2+margin &&
      (Math.abs(v+15.5)<3.2+margin || Math.abs(v+33.5)<3.2+margin)) return true;
  }
  return false;
}

// Return world y. The flight planner approaches the entire massing from above,
// including the gate's arch and each of the two pitches of the great roof.
export function highCastleRoof(x:number,z:number,margin:number):number {
  const u=x-CASTLE.x, v=z-CASTLE.z;
  if(Math.abs(u)>58+margin || Math.abs(v)>63+margin) return -Infinity;
  let roof=-Infinity;
  for(const s of solids) if(s.top>roof && touches(s,u,v,margin)) roof=s.top;
  if(Math.abs(v-46)<=4.4+margin && Math.abs(u)<=12+margin) roof=Math.max(roof,18.5);
  if(v>=-49-margin && v<=-1+margin && Math.abs(u)<=24+margin)
    roof=Math.max(roof,45-Math.max(0,Math.abs(u)-margin)*.55);
  return CASTLE.y+roof;
}
