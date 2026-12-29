import type { ItemId } from '../state/items';
import { itemById } from '../state/items';
import { expandedSpeciesById } from './petStats';
import trainers from './trainerContent.json';

export const TOWN_SEALS = ['courier','orchard','oven','nursery','loom','guild'] as const;
export const CROWN_SEALS = ['outpost','garden','academy','falcon','arena','sanctum'] as const;
export const ALL_SEALS = [...TOWN_SEALS, ...CROWN_SEALS] as const;
export type Commission = typeof ALL_SEALS[number];
export type StreetGame = 'orchard'|'oven'|'loom'|'academy';
export type RunId = 'courier'|'falcon';

export const FESTIVAL_GOODS = [
  {id:'bell-resonance',cost:1}, {id:'bell-strong',cost:3},
  {id:'heal-high',cost:2}, {id:'seal-boss',cost:6},
  {id:'pattern-wind',cost:5}, {id:'pattern-tide',cost:5}, {id:'pattern-rock',cost:5},
] as const satisfies readonly {id:ItemId;cost:number}[];
export type FestivalGood = typeof FESTIVAL_GOODS[number]['id'];

export interface TownLife {
  seals: Partial<Record<Commission,true>>;
  best: Partial<Record<Commission,number>>;
  // Keep the last receipt readable by old saves. Earlier paid dates use one
  // bit per day, per job and calendar month. A future receipt never locks
  // every intervening date when the device clock is corrected.
  paid: Partial<Record<Commission,string>>;
  pastPaid?:Partial<Record<Commission,Record<string,number>>>;
  pears:number;
  tarts:number;
  ribbons:number;
  tickets:number;
  sightings:string[];
}

const count=(raw:unknown,max=9999)=>typeof raw==='number' && Number.isSafeInteger(raw)
  ? Math.max(0,Math.min(max,raw)) : 0;

// todayKey() already supplies the UTC+8 calendar date. Do not convert it to
// local midnight, or daylight-saving and time-zone changes can move a receipt.
function daysInMonth(month:string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return 0;
  const year=Number(month.slice(0,4)),m=Number(month.slice(5));
  if(m===2)return year%4===0 && (year%100!==0 || year%400===0) ? 29 : 28;
  return m===4 || m===6 || m===9 || m===11 ? 30 : 31;
}
function dayBit(day:string) {
  if(!/^\d{4}-\d\d-\d\d$/.test(day))return 0;
  const n=Number(day.slice(8));
  return n>=1 && n<=daysInMonth(day.slice(0,7)) ? 1<<(n-1) : 0;
}
function remember(book:TownLife,job:Commission,month:string,mask:number) {
  const history=book.pastPaid??={};
  const months=history[job]??={};
  months[month]=(months[month]??0)|mask;
}
export function readTownLife(raw?:Partial<TownLife>):TownLife {
  const book:TownLife={seals:{},paid:{},best:{},pears:count(raw?.pears),tarts:count(raw?.tarts),
    ribbons:count(raw?.ribbons), tickets:count(raw?.tickets),sightings:[]};
  for (const key of ALL_SEALS) {
    if (raw?.seals?.[key]===true) book.seals[key]=true;
    const day=raw?.paid?.[key];
    if (book.seals[key] && typeof day==='string' && dayBit(day)) book.paid[key]=day;
    const history=raw?.pastPaid?.[key];
    if(book.seals[key] && !PAID_ONCE.has(key) && history && typeof history==='object' && !Array.isArray(history)) {
      for(const [month,mask] of Object.entries(history)) {
        if(Number.isSafeInteger(mask) && mask>0 && mask<2**daysInMonth(month))remember(book,key,month,mask);
      }
    }
    const record=count(raw?.best?.[key],999999);
    if (record) book.best[key]=record;
  }
  if (Array.isArray(raw?.sightings)) book.sightings=[...new Set(raw.sightings.filter(
    id=>typeof id==='string' && !!expandedSpeciesById(id)))];
  return book;
}

export type Proof = {job:Commission;score?:number} | {job:'exchange';item:FestivalGood};
export interface VisitRecord { catchCount:number; wins:number }
export function visitRecord(game:{
  defeatedEnemies:Record<string,boolean>;
  petDex?:{entries:Record<string,{caught:boolean}>}
}):VisitRecord {
  return {catchCount:Object.values(game.petDex?.entries??{}).filter(entry=>entry.caught).length,
    wins:trainers.trainers.filter(t=>game.defeatedEnemies[t.id]).length};
}

export const LEVEL_TARGET:Partial<Record<StreetGame,number>>={orchard:6,oven:3,loom:1,academy:3};
// cityGuide imports ALL_SEALS, so the lower-level settlement cannot import
// it back. town-daily.mjs compares these ceilings against both live courses.
const RUN_LIMIT_MS:Record<RunId,number>={courier:65_000,falcon:100_000};
export const PAID_ONCE=new Set<Commission>(['guild','outpost','arena','garden','nursery','sanctum']);
export function dayPaid(book:TownLife,id:Commission,day:string) {
  if(book.paid[id]===day || (book.seals[id] && PAID_ONCE.has(id)))return true;
  return !!((book.pastPaid?.[id]?.[day.slice(0,7)]??0)&dayBit(day));
}
export function taskNeed(id:Commission,b:TownLife,record:VisitRecord):string | undefined {
  switch (id) {
    case 'oven': if(b.pears<2)return '需要 2 颗蜜梨，先到蜜梨果园采摘。'; break;
    case 'nursery': if(!b.tarts)return '需要 1 份梨酥，请到烘焙巷制作。'; break;
    case 'guild':
      if(b.sightings.length<2)return '到野外接近两种不同的精灵。绯霞塔与雾凇灯林都有低等级伙伴。';
      break;
    case 'outpost':
      if(!b.seals.courier)return '请先在归帆集的归帆驿站完成送信。';
      if(!b.ribbons)return '到溪桥染坊织一条彩缎，给王城的驿使。';
      break;
    case 'garden':
      if(!record.catchCount)return '先在野外收服一只精灵，把收服记录带给花师。';
      if(!b.tarts)return '花苑里的伙伴也想尝尝烘焙巷的梨酥，需要 1 份。';
      break;
    case 'arena':
      if(!record.wins)return '在旅人切磋中获胜一次，再回来向教官报到。';
      break;
    case 'sanctum':{
      const remaining=ALL_SEALS.filter(key=>key!=='sanctum' && !b.seals[key]).length;
      if(remaining)return `还差 ${remaining} 枚印章。根据城镇手册上的空位，完成其余委托。`;
    }
  }
}

export type CommissionResult = {
  ok:boolean; message:string;
  reward?:{ cores:number; xp:number; item?:ItemId };
};
export function completeCommission(book:TownLife, proof:Proof, day:string, record:VisitRecord):CommissionResult {
  const fail=(message:string)=>({ok:false,message});
  const job=proof.job;
  if(job==='exchange'){
    const good=FESTIVAL_GOODS.find(g=>g.id===proof.item);
    if(!good||book.tickets<good.cost)return fail('集市券不足，完成双城的委托可以获得。');
    book.tickets-=good.cost;
    return {ok:true,message:'已换取'+itemById(good.id)!.name+'，可以在背包中查看。',reward:{item:good.id,xp:0,cores:0}};
  }
  if(!ALL_SEALS.includes(job))return fail('未找到委托。');
  if(!dayBit(day))return fail('日期无效，请检查设备时间后再来交付。');
  const once=PAID_ONCE.has(job);
  const paid=dayPaid(book,job,day);
  const first=!book.seals[job];
  if(once && paid)return fail('这份委托已交付。');
  const racing=job==='courier'||job==='falcon';
  const score=count(proof.score,999999);
  const limit=racing ? 1 : LEVEL_TARGET[job as StreetGame] ?? 0;
  if (score<limit)return fail('还未达到目标，再试一次吧。');
  // TownRun checks expiry before rounding the successful time to milliseconds.
  if(racing && score>RUN_LIMIT_MS[job])return fail('时间到了，回到起点可以重新出发。');
  if(!paid) {
    const need=taskNeed(job,book,record);
    if(need)return fail(need);
  }
  const high=book.best[job];
  const improved=!!score && (!high || (racing ? score<high : score>high));
  if(improved)book.best[job]=score;
  if(paid)return {ok:true,message:(improved?'刷新了最好成绩！':'练习完成。')+'今天的报酬已领取，明天再来吧。'};
  book.seals[job]=true;
  const previous=book.paid[job];
  if(previous && !once)remember(book,job,previous.slice(0,7),dayBit(previous));
  book.paid[job]=day;
  const goods:string[]=[];
  if(job==='orchard'){book.pears+=5;goods.push('蜜梨 ×5');}
  if(job==='oven'){book.pears-=2;book.tarts+=3;goods.push('梨酥 ×3');}
  if(job==='loom'){book.ribbons+=2;goods.push('彩缎 ×2');}
  if(job==='nursery'||job==='garden')book.tarts--;
  if(job==='outpost')book.ribbons--;
  const finale=job==='sanctum';
  const tickets=finale?8:first?3:1;
  book.tickets+=tickets;
  const cores=finale?150:first?24:9;
  const xp=finale?160:first?60:15;
  const item:ItemId|undefined=job==='guild'||job==='nursery'?'bell-strong':
    job==='arena'||finale?'seal-boss':job==='courier'?'bell-resonance':undefined;
  if(item)goods.push(itemById(item)!.name);
  goods.push(`集市券 ×${tickets}`,`碎片 +${cores}`,`经验 +${xp}`);
  return {ok:true, message:(finale?'十二枚印章齐了，星羽环已点亮！':first?'获得新印章！':'今日交付完成。')+goods.join(' · '),
    reward:{cores,xp,item}};
}
