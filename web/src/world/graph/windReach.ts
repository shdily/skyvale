/** The old northern limit stays a cliff edge except at the windward pass. */
export const RIDGE_EDGE = -185;
export const NORTH_EDGE = -304;
export const CITY_WARP = {
  id:'sky-windward', sectorId:'sector-arch', name:'云帆天城', sky:true,
  x:198, z:-201, landing:{x:198,z:-195.4,name:'天城南台'}, hint:'从北坡循金边风桥上城。东西风塔各收一束风，再到北端观测厅合流。',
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
  {id:'wind-dial-193.8',key:'dial',x:193.8,z:-281.75,value:4,name:'风衡 · 四'},
  {id:'wind-dial-198',key:'dial',x:198,z:-281.75,value:5,name:'风衡 · 五'},
  {id:'wind-dial-202.2',key:'dial',x:202.2,z:-281.75,value:8,name:'风衡 · 八'},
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
/** Keep pillars solid at their real heights and leave the valley floor accessible. */
export function blockedInWindCity(x:number,z:number,clearance:number,eyeY?:number){
  if (z> -175) return false;
  if (z> -197 || x<140 || x>260) return false;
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

export function readWind(value:unknown) {
  return typeof value==='number'&&[1,2,3,7].includes(value) ? value : 0;
}
export function windObjective(value:number){
  return ['东西两座风塔各采一组风速','带着西塔的读数前往东塔','带着东塔的读数前往西塔','北厅选总均值 · 西塔 1 次均值 2，东塔 3 次均值 6'][value] ?? '双塔已合流 · 风衡校准完成';
}
export function windStep(value:number,action:WindAction){
  let next=readWind(value);
  if(action.key==='west'||action.key==='east'){
    next|=action.key==='west'?1:2;
    const reading=action.key==='west'?'西塔 · 1 次观测，风速为 2':'东塔 · 3 次观测，平均风速为 6';
    return {next,feedback:reading+'。'+windObjective(next)+'。'};
  }
  if(next<3)return {next,feedback:windObjective(next)+'。'};
  if(action.key==='north')return {next,feedback:'西塔 1 次均值 2，东塔 3 次均值 6。走到对应的数字上，选择全部 4 次观测的均值。'};
  if(action.value===4)return {next,feedback:'两塔的观测次数不同，不能把两个均值直接平分。'};
  if(action.value===8)return {next,feedback:'先把两组均值乘各自的样本数，相加后再除以总样本数 4。'};
  return {next:7,feedback:'风衡归位！四次观测的均值为 (1×2 + 3×6) ÷ 4 = 5。'};
}

/** Pick the next *connected* span. A direct vector to a distant instrument
 * leads into open sky when the player approaches from a side island. */
export function windBearing(x:number,z:number,value:number) {
  if(x<114 || x>253 || z> -179.85 || (z>=RIDGE_EDGE&&windDeck(x,z)===undefined))return;
  const {bend,south,center}=PLATFORMS;
  if(z> -217&&x<153.5)return bend;
  if(z> -215&&x<197.4)return south;
  const enRoute=value===3||value===7 ? 2 : value===1 ? 1 : value===2||x<=198 ? 0 : 1;
  const node=INSTRUMENTS[enRoute];
  if(enRoute===2){
    if(Math.abs(x-center.x)>1.2&&z> -263)return center;
    return node;
  }
  if(Math.abs(z-center.z)>1.4 && (Math.abs(x-center.x)<22||z> -225||z< -260))return center;
  return node;
}
