import { EXPEDITION_PLACES, expeditionTrailX as terrainTrailX } from '../graph/expeditionLayout';
import { FRONTIER_TRAILS } from '../graph/outerRanges';
import approaches from '../graph/walkingApproaches.json' with { type: 'json' };

type Path = readonly (readonly number[])[];
type Region = 'harbor'|'falls'|'orchard'|'dunes'|'whale'|'shore'|'crown';

// Keep the terrain's grading knots stable. Only the guide, chart and wayside
// details take these detours around a foundation, a lodge, or a narrow door.
export const WALKING_APPROACHES: typeof approaches = {
  ...approaches,
  // Round the south edge of the lodge courtyard before turning down the quay.
  'hall-harbor': [
    approaches['hall-harbor'][0],[-28.2,41],approaches['hall-harbor'][1],
    [-41,43.6],[-48.8,43.2],...approaches['hall-harbor'].slice(2),
  ],
  '1.5': [...approaches['1.5'].slice(0,3),[-30.5,29.2],...approaches['1.5'].slice(3)],
  'hall-orrery': [
    [193.65,35.3],[194.9,29.1],[201.3,21.6],[204,18.6],
    ...approaches['hall-orrery'].slice(2,4),[238.4,10],[245,-9],[248.8,-22],
    ...approaches['hall-orrery'].slice(7,9),[299,-48],[294.9,-62.4],...approaches['hall-orrery'].slice(12),
  ],
  'sky-windward': [
    ...approaches['sky-windward'].slice(0,4),[176.1,-29.4],...approaches['sky-windward'].slice(4,7),
    [145.1,-90.6],[144.9,-92.5],...approaches['sky-windward'].slice(8),
  ],
  'hall-summit-east': approaches['hall-summit-east'].map(([x,z])=>x===-19&&z===-13?[-21,z]:[x,z]),
  'hall-tempest': [approaches['hall-tempest'][0],[413.5,7],...approaches['hall-tempest'].slice(4)],
  'sanctuary-waterfall-grotto': [
    [262,-26],[245,-9],[238.4,10],[222,13],[200,17],[194.7,29.3],[194,37],
    ...approaches['sanctuary-waterfall-grotto'].slice(5,7),[191,113.5],...approaches['sanctuary-waterfall-grotto'].slice(7),
  ],
  'gate-1': [
    ...approaches['gate-1'].slice(0,5),[191,113.5],...approaches['gate-1'].slice(5,8),
    [212,33],...approaches['gate-1'].slice(9,14),[292.2,-5.2],...approaches['gate-1'].slice(14),
  ],
};

export const RIDGE_APPROACHES: readonly Path[] = FRONTIER_TRAILS.map((trail,index)=>{
  if(index===1) return [
    ...trail.slice(0,4),[-336,124],[-336,137],[-336,148],[-340,155],[-340,168],
    [-341,176],[-340,188],[-340,196],...trail.slice(4),
  ];
  // The short straight climb to the copper summit exceeds the walking grade.
  if(index===2) return [[-324,243],[-333,250],[-336,266.5],[-340,258],[-347,262],[-354,263]];
  return trail;
});

// These bends follow the dry side of the actual canyon rocks, the shrine
// jambs and both desktop and compact forest scatter. Preserve every endpoint.
const expeditions=EXPEDITION_PLACES.map((place,index)=>{
  const samples=Array.from({length:place.z-place.approachZ+1},(_,i)=>{
    const z=place.approachZ+i;
    return [terrainTrailX(place,z),z];
  });
  if(index===0)return [...samples.slice(0,37),[-33,86],[-34,108],...samples.slice(76)];
  if(index===1)return [...samples.slice(0,135),[190.5,184.7],...samples.slice(157)];
  return [
    ...samples.slice(0,41),[422.9,84.3],[429.5,91],[429.6,93.1],[427.2,102.2],
    ...samples.slice(84,113),[443.4,153.5],...samples.slice(132,138),[451.5,184.9],...samples.slice(166),
  ];
});

export function expeditionTrailX(place:Parameters<typeof terrainTrailX>[0],z:number) {
  if(z<=place.approachZ||z>=place.z)return terrainTrailX(place,z);
  const path=expeditions[EXPEDITION_PLACES.findIndex(p=>p.id===place.id)];
  if(!path)return terrainTrailX(place,z);
  let i=0,j=path.length-1;
  while(j>i+1) {
    const k=(i+j)>>1;
    if(path[k][1]<=z)i=k;
    else j=k;
  }
  const [x0,z0]=path[i],[x1,z1]=path[j];
  return x0+(x1-x0)*(z-z0)/(z1-z0);
}

type Offset = readonly [distance:number, side:number];
type Itinerary = readonly [region:Region, path:Path, ...marks:Offset[]];
const walk=WALKING_APPROACHES, ridge=RIDGE_APPROACHES;
const itineraries: readonly Itinerary[] = [
  ['harbor',walk['hall-harbor']], // Two fixtures on the edge of the actual pier, below.
  ['harbor',walk['hall-summit-east']],
  ['harbor',walk['1.5'],[74.5,2.8]],
  ['harbor',expeditions[0],[48,4.4],[93,-3.4],[138,2.8]],
  ['harbor',ridge[4],[27,2.8]],
  ['falls',walk['hall-orrery'],[208.5,3.4]],
  ['falls',walk['sanctuary-waterfall-grotto'],[165,-2.8],[204,-2.8]],
  ['falls',walk['gate-1']],
  ['falls',expeditions[1]],
  ['falls',ridge[5],[26.5,-2.8]],
  ['falls',ridge[16],[50.3,3.4],[93.7,-2.8]],
  ['orchard',ridge[1],[94.6,-3.4],[138.1,-3.4],[181.7,-3.4],[225.3,-3.4],[268.9,3.4],[312.4,-2.8]],
  ['orchard',ridge[2]],
  ['orchard',ridge[10],[41.5,-3.4],[80,-3.4],[118.5,-3.4]],
  ['orchard',ridge[13],[45.5,2.8],[84,-2.8],[122.5,-2.8],[201.1,-3.4]],
  ['orchard',ridge[23],[41.8,2.8],[83.6,-4.4],[125.4,-2.8],[167.2,-2.8]],
  ['dunes',expeditions[2],[39,2.8],[78,2.8],[117,-2.8],[156,-2.8]],
  ['dunes',ridge[6]],
  ['dunes',ridge[17],[41.5,-2.8],[83,-2.8],[124.5,-2.8],[212.7,-3.4]],
  ['whale',ridge[0],[36,2.8]],
  ['whale',ridge[3]],
  ['whale',ridge[8],[36,3.4],[118.6,-4.4]],
  ['whale',ridge[11],[38.2,2.8],[76.4,2.8]],
  ['whale',ridge[14],[37.3,-2.8],[74.5,2.8],[111.8,2.8]],
  ['whale',ridge[15],[38.3,-2.8],[76.7,-2.8]],
  ['whale',ridge[18],[44.5,-2.8],[89,-3.4],[133.5,-2.8]],
  ['whale',ridge[19],[38.8,-2.8],[76.6,2.8],[114.4,2.8],[152.2,2.8]],
  ['whale',ridge[20],[44.6,-2.8],[89.1,2.8],[133.7,2.8],[178.2,-3.4],
    [222.8,-2.8],[267.3,-3.4],[311.9,2.8],[356.4,-2.8]],
  ['whale',ridge[21],[43,2.8],[86,2.8],[129,-2.8],[172,-2.8]],
  ['whale',ridge[22],[44.7,-2.8],[89.4,2.8],[134.1,2.8],[178.9,-3.4],[223.6,-2.8],[268.3,-2.8]],
  ['shore',walk['hall-tempest'],[35.5,2.8]],
  ['shore',ridge[24],[46.8,2.8],[86.7,2.8],[126.5,-2.8],[166.3,-2.8],[206.2,-2.8]],
  ['shore',ridge[25],[39,-2.8],[78,-2.8],[117,2.8]],
  ['shore',ridge[26],[45.2,-2.8],[90.3,2.8],[135.5,-2.8],[180.7,2.8],[225.8,2.8]],
  ['crown',walk['sky-windward'],[180,2.8],[211,-3.4]],
  ['crown',ridge[7],[32.5,2.8],[125,-2.8],[170,-2.8],[271,-2.8],[355.1,2.8]],
  ['crown',ridge[9],[91,-3.4]],
  ['crown',ridge[12],[44.2,-2.8],[88.4,-2.8],[132.6,2.8],[176.8,-2.8],[221,-3.4]],
];

export const TRAIL_ROUTES=itineraries.map(([region,path])=>({region,path}));

function sample(path:Path,distance:number) {
  for(let i=1;i<path.length;i++) {
    const [u,v]=path[i-1], dx=path[i][0]-u,dz=path[i][1]-v,d=Math.hypot(dx,dz);
    if(distance<=d && d>0)return {x:u+dx*distance/d,z:v+dz*distance/d};
    distance-=d;
  }
  const [x,z]=path[path.length-1];
  return {x,z};
}

export interface TrailMark {
  readonly x:number;
  readonly z:number;
  readonly yaw:number;
  readonly region:Region;
}

/** Signed offsets are surveyed in metres from the walking centreline. They
 * preserve the approach and keep the resting places facing the trail. */
export const TRAIL_MARKS: readonly TrailMark[] = [
  {region:'harbor',x:-106,z:11.55,yaw:Math.PI},
  {region:'harbor',x:-65,z:14,yaw:0},
  ...itineraries.flatMap(([region,path,...marks])=>marks.map(([s,side])=>{
    const p=sample(path,s),a=sample(path,s-1),b=sample(path,s+1);
    const yaw=Math.atan2((b.z-a.z)*side,(a.x-b.x)*side);
    return {region,x:p.x-Math.abs(side)*Math.sin(yaw),z:p.z-Math.abs(side)*Math.cos(yaw),yaw};
  })),
];
