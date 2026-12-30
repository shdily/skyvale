import { readGame, writeGame, type GamePersist } from '@/app/gameState';
import { playtest } from '@/app/playtest';
import { FORAGE_SITES } from '../graph/forageSites';
import { grantItems, supplyRoom } from './inventory';
import { addItem, countItem, itemById, ITEM_STACK_MAX, readInventory, removeItem, type Inventory, type ItemId } from './items';
import { ORDER_SLOTS, orderId, readTradeLedger, type OrderSlot, type TradeLedger } from './tradeLedger';

export interface TradeNeed { itemId: ItemId; count: number }
export interface Recipe {
  id: string;
  itemId: ItemId;
  /** 单份的产量、工费、材料。 */
  count: number;
  fee: number;
  needs: TradeNeed[];
  /** 解锁所需的累计声望，制作时不扣声望。 */
  reputation: number;
}
export interface WorkshopRecipe extends Recipe {
  max: number;
  reason?: string;
}

interface Request {
  title: string;
  resident: string;
  story: string;
  needs: TradeNeed[];
  cores: number;
}
export interface WorkshopOrder extends Request {
  id: string;
  /** 本单交付后增加的声望。 */
  reputation: number;
  done: boolean;
  ready: boolean;
  reason?: string;
}
export interface WorkshopView {
  day: string;
  reputation: number;
  gathered: string[];
  recipes: WorkshopRecipe[];
  orders: WorkshopOrder[];
}
export interface TradeResult { ok: boolean; message: string }

const need = (itemId:ItemId,count=1):TradeNeed => ({itemId,count});
const recipe = (itemId:ItemId,reputation:number,fee:number,...needs:TradeNeed[]):Recipe =>
  ({id:itemId,itemId,count:1,reputation,fee,needs});

// Each output has a single recipe. Market ingredients plus the fee cost
// less than buying the finished item but more than its resale value.
const recipes = [
  recipe('heal-low',0,0,need('mistleaf'),need('sunberry')),
  recipe('cure-poison',0,0,need('mistleaf',2)),
  recipe('cure-freeze',0,0,need('sunberry',2)),
  recipe('cure-confusion',0,1,need('mistleaf'),need('tidesalt')),
  recipe('bell-resonance',0,2,need('tidesalt'),need('sunberry'),need('mistleaf')),
  recipe('heal-mid',0,2,need('mistleaf',2),need('sunberry',2)),
  recipe('power-tonic',0,3,need('emberroot'),need('sunberry',2)),
  recipe('ward-tonic',0,3,need('frostbud'),need('tidesalt'),need('mistleaf')),
  recipe('cleanse-all',1,3,need('frostbud'),need('starcap'),need('mistleaf')),
  recipe('heal-high',3,4,need('mistleaf',2),need('starcap'),need('sunberry',2)),
  recipe('chip-knowledge',6,4,need('emberroot',2),need('starcap')),
  recipe('crystal-guard',6,5,need('frostbud',2),need('tidesalt')),
  recipe('bell-strong',10,6,need('tidesalt',3),need('starcap',2),need('emberroot')),
  recipe('heal-full',18,10,need('mistleaf',3),need('starcap',3),need('frostbud',2),need('sunberry',2)),
];

const request = (resident:string,title:string,story:string,cores:number,...needs:TradeNeed[]):Request =>
  ({resident,title,story,cores,needs});

// Different rotation lengths make a sixty-day calendar. No fresh roll on
// opening the panel, changing reputation or handing in another request.
const board: Record<OrderSlot,Request[]> = {
  local:[
    request('茉芽 · 孵育师','温室的露水袋','新破壳的幼崽怕干。想把露凝叶缝进小布袋，再用果汁引它们靠近。',12,need('mistleaf',2),need('sunberry')),
    request('松露 · 糕点师','烘焙巷的第一炉','今天的梨酥要送去果园。阳蜜果熬成糖衣，下面衬一片清香的叶子。',13,need('sunberry',2),need('mistleaf')),
    request('晴茉 · 调香师','松针瓶底的清香','我想留住雨后西街的气味。请带三片露凝叶来，叶心的水珠别抖掉。',11,need('mistleaf',3)),
    request('青禾 · 果园主','梨园试酿','今年第一缸梨汁偏酸，我和桑果约好用三颗阳蜜果试试新配比。',14,need('sunberry',3)),
  ],
  courier:[
    request('朝露 · 信使','山口的长信','下一袋信要翻过山口。烦请备好凝香药剂和一颗给同行伙伴的甜果。',30,need('heal-mid'),need('sunberry')),
    request('岚翎 · 驯鹰师','飞羽台的回音','幼鹰总把风铃声听成归巢的信号。我想加一粒潮晶盐，给巡游铃调个音。',29,need('bell-resonance'),need('tidesalt')),
    request('春棠 · 园丁','修枝前的准备','茶亭外的刺藤又爬上了篱笆。两队园丁各带一包解毒散，再分一颗甜果。',27,need('cure-poison',2),need('sunberry')),
    request('枫石 · 护具师','试甲的霜纹','一瓶云壁药剂配一枚冰苞，正好能让我看清盾面上哪一瓣霜纹最薄。',35,need('ward-tonic'),need('frostbud')),
    request('云筝 · 驿使','南门接力','接力队的伙伴要带赤曜药剂上路。我答应给头一棒的小家伙留颗阳蜜果。',32,need('power-tonic'),need('sunberry')),
  ],
  guild:[
    request('禾音 · 驿站长','两城换班','归帆集送出的邮艇今晚在王城换班。两份补给请分开包，别让瓶子相碰。',63,need('heal-high'),need('heal-mid')),
    request('曜武 · 教官','练武场的对练','新学员要轮换攻守。锋芒和护势两枚结晶，一边领一枚。',66,need('chip-knowledge'),need('crystal-guard')),
    request('格里 · 行会长','归航的铜铃','第一艘回港的货船要挂一枚强效铃铛。两粒潮晶盐留给钟表匠校音。',68,need('bell-strong'),need('tidesalt',2)),
    request('岩澈 · 骑士','寒星哨塔换防','两支巡逻队一攻一守，各带一瓶药剂。星伞菇留在岔路口，夜里能认路。',64,need('power-tonic'),need('ward-tonic'),need('starcap')),
    request('苔音 · 花师','花苑移栽日','两车睡莲要从西门运进花苑。请带两瓶清心露，另备两片叶子给水缸遮光。',65,need('cleanse-all',2),need('mistleaf',2)),
    request('杉舟 · 飞艇领航员','上层风带','两只领航伙伴轮流值夜。各装一瓶凝香药剂，再给我留点盐和一颗甜果。',61,need('heal-mid',2),need('tidesalt'),need('sunberry')),
  ],
};

function stock() {
  const game: GamePersist & {trade?: TradeLedger} = readGame();
  return {...game, inventory: readInventory(game.inventory), trade: readTradeLedger(game.trade)};
}
type Stock = ReturnType<typeof stock>;
const name = (id:ItemId) => itemById(id)!.name;
const fail = (message:string):TradeResult => ({ok:false,message});
function commit(game:Stock,message:string):TradeResult {
  writeGame(game);
  return {ok:true,message};
}
function spend(inventory: Inventory, needs: TradeNeed[], batches=1) {
  for (const part of needs) inventory = removeItem(inventory,part.itemId,part.count*batches);
  return inventory;
}
const copyNeeds = (needs:TradeNeed[]) => needs.map(part => ({...part}));

// Practice changes only the requested inventory slot. In particular a repeated
// delivery must not become a stamp or a source of reputation in the ledger.
function practiceItem(game: Stock, itemId: ItemId, amount: number, action: string): TradeResult {
  const received = Math.min(amount, supplyRoom(countItem(game.inventory, itemId)));
  if (received) grantItems({ [itemId]: received });
  return { ok: true, message: received
    ? `${action}${name(itemId)} ×${received}。`
    : `${action}${name(itemId)}，库存充足，未增加数量。` };
}

function quote(game: Stock, def: Recipe): WorkshopRecipe {
  if (playtest) return {...def, fee:0, reputation:0, needs:copyNeeds(def.needs), max:ITEM_STACK_MAX};
  const fee = def.fee;
  const space = ITEM_STACK_MAX - countItem(game.inventory,def.itemId);
  const max = Math.min(
    Math.floor(space / def.count),
    fee ? Math.floor(game.cores / fee) : ITEM_STACK_MAX,
    ...def.needs.map(part => Math.floor(countItem(game.inventory,part.itemId) / part.count)),
  );
  const missing = def.needs.find(part => countItem(game.inventory,part.itemId) < part.count);
  let reason: string | undefined;
  if (game.trade.reputation < def.reputation) reason = `声望达到 ${def.reputation} 后解锁。`;
  else if (space < def.count) reason = `${name(def.itemId)}已满，请先整理行囊。`;
  else if (missing) reason = `${name(missing.itemId)}不足，需要 ${missing.count} 份。`;
  else if (game.cores < fee) reason = '回响碎片不足。';
  return {...def,fee,needs:copyNeeds(def.needs),max:reason ? 0 : max,reason};
}

function dailyOrders(game: Stock): WorkshopOrder[] {
  const {day,completed,reputation} = game.trade;
  const stamp = Math.floor(Date.parse(day) / 86_400_000);
  return ORDER_SLOTS.map((slot,index) => {
    const pool = board[slot];
    const choice = pool[((stamp+index)%pool.length+pool.length)%pool.length];
    const id = orderId(day,slot);
    if (playtest) return {...choice,id,needs:copyNeeds(choice.needs),cores:0,reputation:0,done:false,ready:true};
    const cores = choice.cores, gain = index+1;
    const done = completed.includes(id);
    const missing = choice.needs.find(part => countItem(game.inventory,part.itemId) < part.count);
    let reason: string | undefined;
    if (done) reason = '今日已交付。';
    else if (missing) reason = `${name(missing.itemId)}不足，需要 ${missing.count} 份。`;
    else if (!Number.isSafeInteger(game.cores + cores)) reason = '回响碎片已满，请先花掉一些。';
    else if (!Number.isSafeInteger(reputation+gain)) reason = '声望已满，订单尚未交付。';
    return {...choice,id,needs:copyNeeds(choice.needs),cores,reputation:gain,done,ready:!reason,reason};
  });
}

/** Quoting never spends goods. Reopening or cancelling shows the current save. */
export function getWorkshop(): WorkshopView {
  const game = stock();
  const {day,reputation,gathered} = game.trade;
  return {day,reputation,gathered:playtest ? [] : gathered,recipes:recipes.map(def => quote(game,def)),orders:dailyOrders(game)};
}

export function craftItem(id:string,count=1,expectedOwned?:number):TradeResult {
  const def = recipes.find(row => row.id === id);
  if (!def || !Number.isSafeInteger(count) || count < 1 || count > ITEM_STACK_MAX) return fail('配方或制作数量无效。');
  const game = stock();
  if (expectedOwned !== undefined && expectedOwned !== countItem(game.inventory,def.itemId)) {
    return fail('成品数量已变化，请重新确认。');
  }
  const offer = quote(game,def);
  if (count > offer.max) return fail(offer.reason ?? `当前最多能制作 ${offer.max} 份，请重新确认。`);
  const amount = def.count*count;
  if (playtest) return practiceItem(game,def.itemId,amount,'试玩调制');
  game.inventory = addItem(spend(game.inventory,def.needs,count),def.itemId,amount);
  game.cores -= offer.fee*count;
  return commit(game,`制成${name(def.itemId)} ×${amount}。`);
}

export function fulfillOrder(id:string):TradeResult {
  const game = stock();
  const order = dailyOrders(game).find(row => row.id === id);
  if (!order) return fail('订单已更换，请查看今天的委托。');
  if (!order.ready) return fail(order.reason ?? '订单尚未备齐。');
  if (playtest) return {ok:true,message:`已试交「${order.title}」，可重复体验。`};
  game.inventory = spend(game.inventory,order.needs);
  game.trade.completed.push(id);
  game.trade.reputation += order.reputation;
  game.cores += order.cores;
  const payout = order.cores ? `回响碎片 +${order.cores}，` : '';
  return commit(game,`已交付「${order.title}」，${payout}声望 +${order.reputation}。`);
}

/** Quantity and material come from the site record, never from the caller. */
export function gatherHerb(siteId:string):TradeResult {
  const site = FORAGE_SITES.find(row => row.id === siteId);
  if (!site || !Number.isSafeInteger(site.count) || site.count < 1) return fail('找不到这处采集点。');
  const game = stock();
  if (playtest) return practiceItem(game,site.itemId,site.count,`在${site.place}采得`);
  if (game.trade.gathered.includes(site.id)) return fail('这里今天已采过，明天再来吧。');
  const shortfall = countItem(game.inventory,site.itemId) + site.count - ITEM_STACK_MAX;
  if (shortfall > 0) {
    return fail(`${name(site.itemId)}放不下，请再腾出 ${shortfall} 个空位。`);
  }
  game.inventory = addItem(game.inventory,site.itemId,site.count);
  game.trade.gathered.push(site.id);
  return commit(game,`在${site.place}采得${name(site.itemId)} ×${site.count}。`);
}
