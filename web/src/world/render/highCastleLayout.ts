// 云冠王城. All construction dimensions are in metres relative to the forecourt.
// Keep this module independent of Three so the travel controller can use it
// without instantiating the scenery.
import { royalClearance } from './royalClearance';
import { crownRoof } from './crownProfile';
import { CROSS, NORTH, RAMPART, ROYAL_PAVING, SOUTH } from './royalParcels';
export { ROYAL_COVERS as CASTLE_COVERS } from './royalParcels';
export const CASTLE = { x:747, y:62, z:-94 };
export const SIDES = [-1,1] as const;
export const PAVING = .16;
export const STAIR = { count:12, rise:.2, tread:.75, start:13, half:16 };
export const NAVE = PAVING + STAIR.count * STAIR.rise;
export const DAIS = { count:5, rise:.18, tread:.52, start:-32, half:10 };
export const THRONE = NAVE + DAIS.count * DAIS.rise;
export const BAYS = [-11,-20,-29,-38];
export const GARDEN = { x:22, z:24, r:5.3 };
export const LAMPS = [14.79,36,56];
// Leave a passage to each fountain between the raised beds.
export const FLOWER_BEDS = [
  {x:7.8,z:21.75,width:1.78,depth:4.94,top:1.94},
  {x:7.8,z:32.25,width:1.78,depth:4.94,top:1.94},
  // A shorter bed clears the flared foot of the gate towers.
  {x:7.8,z:53.45,width:1.78,depth:3.3,top:1.94},
];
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
export const TOWERS: Tower[] = [{x:0,z:-53,r:8,ledge:72,top:104,crown:true}];
export const WALLS = [{ x:0,z:-56,w:52,d:3,h:12 }];
for (const sign of SIDES) {
  TOWERS.push(
    {x:sign*12.5,z:46,r:5.4,ledge:23,top:38},
    {x:sign*50,z:46,r:5.8,ledge:17,top:31},
    {x:sign*50,z:-6,r:5.6,ledge:21,top:35},
    {x:sign*50,z:-56,r:5.9,ledge:25,top:42},
    {x:sign*22,z:-5,r:5.5,ledge:35,top:55},
    {x:sign*22,z:-43,r:6,ledge:52,top:76},
  );
  // Keep the guard towers while cutting two posterns and a full-width
  // east/west walk through the old inner defences.
  WALLS.push(
    {x:sign*43,z:-56,w:14,d:3,h:12},
    {x:sign*50,z:(CROSS-6-56)/2,w:3,d:CROSS-6+56,h:10.5},
    {x:sign*50,z:(CROSS+6+46)/2,w:3,d:46-CROSS-6,h:10.5},
    {x:sign*31.25,z:46,w:37.5,d:3,h:9.5},
  );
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
  for (const bed of FLOWER_BEDS) box(sign*bed.x,bed.z,bed.width,bed.depth,bed.top);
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
  if(v>66 || v< -54.6 || u>48.6 || (v>46 && u>6.5)){
    if ((u<=RAMPART && v>=NORTH && v<=SOUTH) || (u<=8 && v>SOUTH && v<=105))
      return CASTLE.y+ROYAL_PAVING;
    return;
  }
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
  if(royalClearance(u,v,margin,false,y===undefined?undefined:y-CASTLE.y)>-Infinity)return true;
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
    if(h>45 && h-margin<=crownRoof(u,v,margin)) return true;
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
  let roof=royalClearance(u,v,margin,true);
  if(Math.abs(u)>58+margin || Math.abs(v)>63+margin) return CASTLE.y+roof;
  for(const s of solids) if(s.top>roof && touches(s,u,v,margin)) roof=s.top;
  if(Math.abs(v-46)<=4.4+margin && Math.abs(u)<=12+margin) roof=Math.max(roof,18.5);
  if(v>=-49-margin && v<=-1+margin && Math.abs(u)<=24+margin)
    roof=Math.max(roof,45-Math.max(0,Math.abs(u)-margin)*.55,crownRoof(u,v,margin));
  return CASTLE.y+roof;
}

// Keep the order fixed. The first six stops are also waypoints in the city
// journal. Coordinates below are offsets in the same frame as the buildings.
const local = (name:string,x:number,z:number,yaw:number,line:string) => ({
  name,x:CASTLE.x+x,z:CASTLE.z+z,yaw,line,
});
export const ROYAL_NEIGHBORS = [
  local('曜武 · 教官',93,35,Math.PI,'曦光练武场的两道金线相隔十二步。先让伙伴站稳，再发出第一道指令。'),
  local('苔音 · 花师',-92,22,Math.PI,'琉璃花苑里最早醒来的是睡莲。沿西边的小径找找，叶子下面还有一群小客人。'),
  local('墨羽 · 馆长',99,-61,-Math.PI/2,'这座潮汐书院收藏着航海家的手记。你带伙伴去过的地方，会不会也画在星图上？'),
  local('岚翎 · 驯鹰师',-92,-72,-Math.PI/2,'站在飞羽台看旗子。远处的旗尖刚刚抬起，山口的风就要来了。'),
  local('晖璃 · 祭司',-4,-96,Math.PI/2,'星辉圣堂的穹顶收着一片夜空。抬头看，行星正从金环里穿过去。'),
  local('云筝 · 驿使',-48,73,0,'沿街向东去找白底红纹的旗子，那就是练武场。往西则是种满花木的玻璃长廊。'),
  local('宿雨 · 值夜骑士',6,84,-1.3,'北面那两座尖塔是内城的门楼，过了门沿星纹路就到王座了。'),
  local('澄野 · 制图员',-58,-65,-Math.PI/2,'这里是内城北环道，沿城墙走到另一头，书院的青瓦会先露出来。'),
  local('怀瑾 · 修书匠',85,-41,.37,'用海藻浆补过的书页会泛一点蓝。下次翻到船长的航海图，你可以仔细看看。'),
  local('钟离 · 乐师',17,-73,2.67,'我在拱廊里练习时，停在屋脊上的小鸟也会跟着唱几句。'),
  local('砚青 · 石匠',-45,-80,0,'圣堂柱脚用的石料来自千层壁。顺着断纹凿开，石板就像书页一样整齐。'),
  local('祈年 · 园丁',-115,10,1.18,'沿门廊转一圈吧，长枝上挂着的不是风铃，是刚结出的橙果。'),
  local('枫石 · 护具师',112,22,-1.34,'护盾上的太阳花一共有八瓣。护腕的松紧合适，伙伴才跑得开。'),
  local('绒羽 · 育雏员',-72,-31,1.44,'幼鸟喜欢在花苑的暖棚边打盹。等它们羽翼丰满，我会带它们去北面的飞羽台。'),
  local('林沐 · 烘焙师',31,71,0,'今日的面包里加了归帆集的杏仁。给伙伴掰一小块吧！'),
  local('阿芙 · 油彩匠',70,59,-.94,'我在练习画城门上的双翼。金色最难调，天稍微一暗，它就变成橘黄色了。'),
  local('柳笛 · 牧者',-74,62,.35,'我从城外的山道上来。南门前的石路又直又宽，很适合带着伙伴散步。'),
  local('霁川 · 见习卫士',98,-13,-.17,'和我一起练习的伙伴正在休息。过一会儿，我们要再跑一圈东西大道。'),
];
