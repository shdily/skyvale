// The invitation is a private quest, never a map site or a playtest warp.
export interface WindowDates { start:number; peak:number; end:number }
export function readDates(value:unknown):WindowDates|null {
  if(!value || typeof value!=='object')return null;
  const f=value as Record<string,unknown>;
  if(f.enabled!==true)return null;
  function date(raw:unknown) {
    if(typeof raw!=='string')return NaN;
    const parts=/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw);
    if(!parts)return NaN;
    const day=new Date(raw.slice(0,10)+'T00:00:00Z');
    if(day.getUTCDate()!==Number(parts[3]))return NaN;
    return Date.parse(raw);
  }
  const start=date(f.startsAt),peak=date(f.midnight),end=date(f.endsAt);
  return start<peak && peak<end ? {start,peak,end} : null;
}
export function openAt(dates:WindowDates|null,now:number) {
  return !!dates && dates.start<=now && now<dates.end;
}

export const trail=[
  {x:-68,z:-17,name:'绯色花笺',hint:'海风原野的花丛里，飘来一封金羽信。'},
  {x:-85,z:13.6,name:'潮声贝灯',hint:'沿海港木栈桥南侧，寻找浮在水面的贝壳灯。'},
  {x:-257,z:124,name:'五瓣花结',hint:'沿石路到集市东街，寻找彩灯下没编完的花结。'},
] as const;
export const burstNames=['绯霞玫瑰','星河烁金','怦然心动','流光垂柳','浪漫蝶翼','重瓣牡丹','星环奇旅','双心相扣','高空星瀑','玉兔笑颜','璀璨金冠','彩虹千轮'] as const;
export const burstLimit=1<<burstNames.length;
export const bouquets=['初雪山茶','绯霞玫瑰','星月铃兰'] as const;
export const wishes=['和喜欢的人看遍四季','勇敢走向新风景','把温柔也留给自己'] as const;
// Each market stall sits in a distinct corner/courtyard of the 118 m x 125 m castle:
// (sx, sz, yaw) = 3D booth centre & counter facing angle; (x, z) = walkable prompt 4 m in front.
export const shops=[
  {x:45,z:89,sx:45,sz:93,yaw:Math.PI,name:'花签铺',host:'棠梨',hint:'挑一朵今晚的花，别在星愿笺上。'},
  {x:-45,z:89,sx:-45,sz:93,yaw:Math.PI,name:'灯彩铺',host:'阿照',hint:'选一句心愿，留在花灯里。'},
  {x:-18,z:38,sx:-22,sz:38,yaw:Math.PI/2,name:'糖画摊',host:'麦芽婆婆',hint:'一勺金糖绕着石板转，画出一只报春燕。'},
  {x:48,z:38.5,sx:48,sz:42.5,yaw:Math.PI,name:'甜品车',host:'糯糯',hint:'刚蒸好的花糕还热着。和身边的小伙伴分一块吧。'},
  {x:-47,z:38.5,sx:-47,sz:42.5,yaw:Math.PI,name:'织愿坊',host:'锦儿',hint:'把一缕月光编进花绳，许愿时就能听见水声。'},
  {x:18,z:-4,sx:22,sz:-4,yaw:-Math.PI/2,name:'发饰铺',host:'小葵',hint:'拿好这枚会发光的花钿，喷泉边还有它的另一半。'},
  {x:-48,z:-16,sx:-48,sz:-20,yaw:0,name:'暖饮车',host:'茶茶',hint:'桂花和雪梨一起慢慢煮。捧在手心，就暖和了。'},
  {x:47,z:-16.5,sx:47,sz:-20.5,yaw:0,name:'礼盒驿',host:'阿礼',hint:'逛齐八家小铺，还能收到一份压轴的贺礼。'},
] as const;
export const sites=[...shops,
  {x:10,z:21.8,name:'流星三彩'},
  {x:-10,z:13.4,name:'双绸应鼓'},
  {x:0,z:-19.4,name:'星冠长阶'},
  {x:0,z:0,name:'月泉'},
  {x:0,z:53,name:'花门'},
  {x:-36,z:14,name:'鸳梦水庭'},
  {x:36,z:14,name:'星光邮局'},
  {x:41.2,z:-7,name:'旋转木马'},
  {x:46,z:29,name:'月牙秋千'},
  {x:0,z:-24.5,name:'星穹舞厅'},
  // The inner court (58.8m x 90m) has a separate coordinate space and is never a map warp.
  {x:0,z:41.5,name:'花市金门'},
  {x:0,z:-25,name:'星穹共舞'},
  {x:0,z:3.6,name:'双星王座'},
  {x:-21.2,z:-38.5,name:'西廊望月'},
  {x:21.2,z:-38.5,name:'东廊观星'},
];
export const DRUM=8, DANCE=9, PRINCE=10, FOUNTAIN=11, GATE=12;
export const CANAL=13, POST=14, CAROUSEL=15, MOON=16, PALACE=17;
export const HALL_GATE=18, BALL=19, THRONE=20, WEST=21, EAST=22;
export type MiniGame='shell'|'ribbon'|'beat';
export type Show='none'|'arrival'|'crown'|'sky'|'view'|'waltz';
export interface Progress {
  clues:number;
  flower:number;
  wish:number;
  stamps:number;
  cheered:boolean;
  blessed:boolean;
  crowned:boolean;
  lit:number;
  river?:number;
  letter?:number;
  danced?:boolean;
  balcony?:number;
}
export const progressKey=(preview:boolean,peak:number)=>
  'skyvale:new-year:'+peak+':'+(preview?'playtest':'adventure');
export function hasSeal(p:Progress) {return p.flower>=0 && p.wish>=0 && (p.cheered || p.stamps===255);}
export function stampCount(stamps:number) {
  let count=0;
  for(let i=0;i<8;i++)if(stamps & (1<<i))count++;
  return count;
}
export function restoreProgress(raw:string|null):Progress {
  const p:Progress={clues:0,flower:-1,wish:-1,stamps:0,cheered:false,blessed:false,crowned:false,lit:0};
  try {
    const data=raw?JSON.parse(raw):null;
    if(!data || !Number.isInteger(data.clues)||data.clues<1||data.clues>3)return p;
    p.clues=data.clues;
    if(p.clues!==3)return p;
    if(Number.isInteger(data.stamps)&&data.stamps>=0&&data.stamps<=255)p.stamps=data.stamps;
    for(const key of ['flower','wish'] as const) {
      const bit=key==='flower'?1:2;
      if((p.stamps&bit) && Number.isInteger(data[key]) && data[key]>=0 && data[key]<3)p[key]=data[key];
      else p.stamps&=~bit;
    }
    for(const key of ['river','letter'] as const){
      if(Number.isInteger(data[key])&&data[key]>=0&&data[key]<3)p[key]=data[key];
    }
    p.cheered=data.cheered===true;
    p.blessed=data.blessed===true&&(p.stamps&32)!==0;
    p.crowned=hasSeal(p)&&data.crowned===true;
    if(p.crowned&&data.danced===true)p.danced=true;
    if(p.crowned&&Number.isInteger(data.balcony)&&data.balcony>=1&&data.balcony<=3)p.balcony=data.balcony;
    if(p.crowned&&Number.isInteger(data.lit)&&data.lit>=0&&data.lit<burstLimit)p.lit=data.lit;
  } catch { /* Only a successfully decoded invitation can reveal the destination. */ }
  return p;
}

export function goalFor(p:Progress) {
  if(p.flower<0)return 0;
  if(p.wish<0)return 1;
  if(!hasSeal(p))return DRUM;
  if(!p.crowned)return PRINCE;
  if(!p.blessed)return p.stamps&32 ? FOUNTAIN : 5;
  return shops.findIndex((_,i)=>!(p.stamps&(1<<i)));
}

export function nearestSite(x:number,z:number,hall=false) {
  let which=-1,best=Infinity;
  for(let i=hall?HALL_GATE:0;i<(hall?sites.length:HALL_GATE);i++) {
    const a=sites[i],d=(a.x-x)**2+(a.z-z)**2;
    const reach=i===FOUNTAIN?6.4:i===GATE?3.6:i===PRINCE?5.8:i===PALACE?2.8:i===BALL?6.5:i===THRONE?5.4:4.4;
    if(d<best && d<=reach*reach+1e-10){which=i;best=d;}
  }
  return which;
}
