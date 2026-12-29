/** The old northern limit stays a cliff edge except at the windward pass. */
export const RIDGE_EDGE = -185;
export const NORTH_EDGE = -304;
export const CITY_WARP = {
  id:'sky-windward', sectorId:'sector-arch', name:'云帆驿', sky:true,
  x:198, z:-201, landing:{x:198,z:-195.4,name:'驿站南台'}, hint:'沿北坡的金边风桥到驿站。西塔藏着白昼的风，东塔留着夜里的风。绕到东塔外沿可乘风升至天空之城。',
} as const;

export const PLATFORMS = {
  pass:   {x:120, z:-181, y:58.25, r:5.65},
  bend:   {x:154, z:-201, y:68, r:6.25},
  south:  {x:198, z:-201, y:75, r:10.8},
  center: {x:198, z:-243, y:81, r:18.8},
  west:   {x:155, z:-243, y:84, r:11.7},
  east:   {x:241, z:-243, y:84, r:11.7},
  north:  {x:198, z:-284, y:85.2, r:13.5},
} as const;
export type Platform = keyof typeof PLATFORMS;
export const DISCS = Object.values(PLATFORMS);

function span(from:Platform,to:Platform,half:number) {
  const a=PLATFORMS[from], b=PLATFORMS[to];
  const length=Math.hypot(b.x-a.x,b.z-a.z);
  const ux=(b.x-a.x)/length, uz=(b.z-a.z)/length;
  // The slope starts at the tangent. A level apron covers each chord.
  const start=a.r, end=length-b.r;
  const slope=(b.y-a.y)/(end-start);
  return {from,to,a,b,ux,uz,half,length,start,end,slope};
}
export const SPANS=[
  span('pass','bend',2.62),span('bend','south',2.65),
  span('south','center',3.95),span('center','west',2.55),
  span('center','east',2.55),span('center','north',3.45),
];
export type SkySpan = (typeof SPANS)[number];

export function deckHeight(s:SkySpan,d:number) {
  return s.a.y + (Math.max(s.start,Math.min(s.end,d))-s.start)*s.slope;
}

const blend = (d:number,a:number,b:number) => {
  const t=Math.min(1,Math.max(0,(d-a)/(b-a)));
  return t*t*(3-2*t);
};

/** Join exactly one ridge to the new route. Old grid knots are preserved. */
export function gradeWindPass(x:number,z:number,h:number) {
  if (x<100 || x>154 || z> -112 || z< -214) return h;
  const p=PLATFORMS.pass, s=SPANS[0];
  const dx=x-p.x,dz=z-p.z;
  const weight=1-blend(Math.hypot(dx,dz),7,18);
  const surface=p.y-.16*(1-blend(Math.hypot(dx,dz),3.8,p.r));
  const saddleBase=h+(surface-h)*weight;
  // A rider needs the same climbable transition from both sides. The old
  // summit noise climbed two metres per metre at the final turn.
  const southTrail=1-blend(Math.abs(dx),3.8,12);
  const pathHeight=p.y-Math.max(0,z+174)*.858;
  const foot=blend(-z,112,141)*(1-blend(-z,174,175.3))*southTrail;
  const saddle=saddleBase+(pathHeight-saddleBase)*foot;
  const d=dx*s.ux+dz*s.uz, cross=Math.abs(dx*s.uz-dz*s.ux);
  const w=blend(d,1,7)*(1-blend(d,22,30))*(1-blend(cross,4,11));
  return saddle-w*Math.max(0,saddle-(deckHeight(s,d)-1.85));
}

/** The same landing discs and sloping spans feed geometry and footsteps. */
export function windDeck(x:number,z:number,clearance=0):number|undefined {
  if (z> -175 || x<114 || x>253 || z< -298) return;
  for (const p of DISCS){
    const dx=x-p.x,dz=z-p.z;
    if(dx*dx+dz*dz<=(p.r-clearance)**2)return p.y;
  }
  for (const s of SPANS){
    const dx=x-s.a.x,dz=z-s.a.z;
    const d=dx*s.ux+dz*s.uz;
    if(d<0||d>s.length||Math.abs(dx*s.uz-dz*s.ux)>s.half-clearance)continue;
    return deckHeight(s,d);
  }
}

export type WindStation = 'west'|'east'|'north';
export const INSTRUMENTS=[
  {id:'wind-west',key:'west', x:153, z:-243, y:84, name:'听风塔'},
  {id:'wind-east',key:'east', x:243, z:-243, y:84, name:'乘风塔'},
  {id:'wind-north',key:'north',x:198, z:-286, y:85.2, name:'合风观测厅'},
] as const;
export const PLATES=[
  {id:'wind-dial-193.8',key:'dial',x:193.8,z:-281.75,value:4,name:'朝日印',sigil:'sun'},
  {id:'wind-dial-198',key:'dial',x:198,z:-281.75,value:5,name:'归航星印',sigil:'star'},
  {id:'wind-dial-202.2',key:'dial',x:202.2,z:-281.75,value:8,name:'弦月印',sigil:'moon'},
] as const;
export type WindAction = (typeof PLATES)[number] | (typeof INSTRUMENTS)[number];
export const windInstrument=(x:number,z:number): WindAction|undefined=>{
  if(z> -235)return;
  return PLATES.find(item=>Math.hypot(x-item.x,z-item.z)<2.04)
    ?? INSTRUMENTS.find(item=>Math.hypot(x-item.x,z-item.z)<4.1);
};

export function roundGallery(site:WindStation) {
  const p=PLATFORMS[site],north=site==='north';
  const r=north?8.9:7.45;
  return Array.from({length:8},(_,i)=>{
    const angle=(i+.5)*Math.PI/4;
    return {x:p.x+r*Math.sin(angle),z:p.z+r*Math.cos(angle),y:p.y,
      radius:north ? .9 : .75,height:north?10:7.8,angle};
  });
}
export const GALLERIES=INSTRUMENTS.map(({key})=>({key,columns:roundGallery(key)}));
export const WATCHES=[-1,1].flatMap(side=>[
  {x:198+side*10.7,z:-253,y:81,radius:2.45,height:23},
  {x:198+side*10.7,z:-233,y:81,radius:1.96,height:16},
  {x:198+side*5.85,z:-204.6,y:75,radius:1.12,height:12},
]);
const pillars=[
  ...GALLERIES.flatMap(g=>g.columns),
  ...WATCHES,...INSTRUMENTS.map(p=>({...p,radius:.94,height:3.8})),
];
// Match WindCity.crossing in the sloping span's local frame. Its level
// aprons run onto the landing discs, but the rails stop at the end posts.
function hitsWindRail(s:SkySpan,x:number,z:number,pad:number,y?:number) {
  const dx=x-s.a.x, dz=z-s.a.z;
  const d=dx*s.ux+dz*s.uz;
  const endGap=Math.max(0,s.start-d,d-s.end);
  if(endGap>pad+.28)return false;
  const across=Math.abs(dx*s.uz-dz*s.ux);
  const edge=Math.abs(across-(s.half-.21));
  if(edge>pad+.325)return false;
  const above=y===undefined?0:y-deckHeight(s,d);
  // Keep a continuous footprint from the stone curb to the handrail.
  // A jumping walker must not land wedged inside the wider curb. Account
  // for the rise across the uphill half of the travel cylinder.
  const rise=pad*(1+s.slope);
  if(above>=-.35-rise && above<=1.12+rise) {
    const curb=Math.max(0,Math.abs(across-(s.half-.27))-.265);
    if(curb*curb+Math.max(0,endGap-.12)**2<=pad*pad)return true;
  }
  // Every second post carries a taller lamp. Do not extend its cap over
  // the entire crossing or a low flight between lamps would hit empty air.
  const length=s.end-s.start, bays=Math.ceil(length/3.3);
  const i=Math.max(0,Math.min(bays,Math.round((d-s.start)*bays/length)));
  const post=s.start+i*length/bays;
  const height=y===undefined?0:y-deckHeight(s,post);
  if(height<-.26-pad || height>(i%2 ? 1.31 : 1.99)+pad)return false;
  const along=Math.abs(d-post);
  if(Math.max(0,along-.28)**2+Math.max(0,edge-.28)**2+
     Math.max(0,height-1.31,-.26-height)**2<=pad*pad)return true;
  return i%2===0 && Math.max(0,along-.22)**2+Math.max(0,edge-.22)**2+
    Math.max(0,height-1.99,1.30-height)**2<=pad*pad;
}

/** Keep rails and pillars solid at their real heights and leave the valley accessible. */
export function blockedInWindCity(x:number,z:number,clearance:number,eyeY?:number){
  if (z> -175 || z< -298 || x<114 || x>260) return false;
  for(const s of SPANS)if(hitsWindRail(s,x,z,clearance,eyeY))return true;
  if (z> -197 || x<140) return false;
  for(const p of pillars){
    const dx=x-p.x,dz=z-p.z;
    if(dx*dx+dz*dz>(clearance+p.radius)**2) continue;
    if(eyeY===undefined || (eyeY>=p.y-.2 && eyeY<=p.y+p.height+clearance)) return true;
  }
  return false;
}

export const SKY_PATH=[
  [120,-181],[154,-201],[198,-201],[198,-243],
] as const;

/** Fly across the gaps without descending to the valley bed mid-span.
 * This envelope never supplies a landing point. Only the real deck does. */
export function windFlightFloor(x:number,z:number,ground:number) {
  if(z> -147 || x<91 || x>286) return ground;
  let crossing=ground;
  for(const p of DISCS) {
    const d=Math.max(0,Math.hypot(p.x-x,p.z-z)-p.r);
    crossing=Math.max(crossing,p.y-.46*d);
  }
  return ground+(crossing-ground)*blend(-z,147,193)*blend(x,91,119)*(1-blend(x,260,286));
}

// Keep the original west/east/north bits for older saves and the crystal rig.
// The two temporary seals persist across a reload and fold into the original
// completed state, 7, which is the sole first-clear receipt in gameState.
const WEST = 1, EAST = 2, BOTH = WEST | EAST, COMPLETE = 7;
const SUN = 8, MOON = 16, PAIRED = BOTH | SUN | MOON;
const objectives: Record<number, string> = {
  0: '走过金边风桥，唤醒东西两座风塔',
  [WEST]: '西塔送来一缕金风，去东边的乘风塔寻夜风',
  [EAST]: '东塔送来一缕青风，去西边的听风塔寻晨风',
  [BOTH]: '北厅石刻「昼夜各归其位，群星才肯引航」',
  [BOTH | SUN]: '朝日印已亮，夜风在寻找一弯新月',
  [BOTH | MOON]: '弦月印已亮，晨风在寻找初升的太阳',
  [PAIRED]: '日月交辉，回到两者之间唤醒归航星',
  [COMPLETE]: '双塔合风，归航星已为船队引路',
};

export function readWind(value: unknown) {
  return typeof value === 'number' && Object.hasOwn(objectives, value) ? value : 0;
}

export function windObjective(value: number) {
  return objectives[readWind(value)];
}

export function windSealLit(value: number, sigil: (typeof PLATES)[number]['sigil']) {
  if (value === COMPLETE) return true;
  return sigil === 'sun' ? !!(value & SUN) : sigil === 'moon' && !!(value & MOON);
}

export function windActionLabel(action: WindAction, value: number) {
  if (action.key === 'north') return '读石刻';
  if (action.key === 'dial') {
    if (windSealLit(value, action.sigil)) return '回望星路';
    return action.sigil === 'star' ? '唤醒归航星' : '引风入印';
  }
  if (value & (action.key === 'west' ? WEST : EAST)) return '聆听风声';
  return action.key === 'west' ? '收拢晨风' : '收拢夜风';
}

export function windStep(value: number, action: WindAction) {
  const state = readWind(value);
  const result = (next: number, lead = '') => ({ next, feedback: lead + windObjective(next) + '。' });
  if (state === COMPLETE) return result(state);
  if (action.key === 'west' || action.key === 'east') {
    return result(state | (action.key === 'west' ? WEST : EAST));
  }
  if (state < BOTH) return result(state, '石印沉睡着。');
  if (action.key === 'north') return result(state);
  if (action.sigil === 'sun') return result(state | SUN);
  if (action.sigil === 'moon') return result(state | MOON);
  return state === PAIRED ? result(COMPLETE) : result(state, '星印仍暗着。');
}

/** Pick the next *connected* span. A direct vector to a distant instrument
 * leads into open sky when the player approaches from a side island. */
export function windBearing(x:number,z:number,value:number) {
  if(x<114 || x>253 || z> -179.85 || (z>=RIDGE_EDGE&&windDeck(x,z)===undefined))return;
  const {bend,south,center}=PLATFORMS;
  if(z> -217&&x<153.5)return bend;
  if(z> -215&&x<197.4)return south;
  const enRoute=value>=BOTH ? 2 : value===WEST ? 1 : value===EAST||x<=198 ? 0 : 1;
  const node=INSTRUMENTS[enRoute];
  if(enRoute===2){
    if(Math.abs(x-center.x)>1.2&&z> -263)return center;
    // Turn off the causeway only once the player reaches the north platform.
    if(z<=-274){
      if(value===(BOTH|SUN))return PLATES[2];
      if(value===(BOTH|MOON))return PLATES[0];
      if(value===PAIRED)return PLATES[1];
    }
    return node;
  }
  if(Math.abs(z-center.z)>1.4 && (Math.abs(x-center.x)<22||z> -225||z< -260))return center;
  return node;
}
