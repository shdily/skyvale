/**
 * 背包持久层（道具系统）。
 *
 * 纯运算在 items.ts；本模块负责与存档/快照的衔接：
 * 发放、消耗、商店购买、伙伴携带、战斗中使用（useItemInBattle）。
 * 战斗系统只需构造 ItemBattleTarget 并调用 useItemInBattle，
 * 成功（ok=true）即视为占用出战伙伴当回合行动，不消耗技能次数。
 */
import { getGameSnapshot, readGame, refreshGameState, type GamePersist } from '@/app/gameState';
import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { playtest } from '@/app/playtest';
import { companionById } from '@/world/rpg/modelCompanions';
import shopConfig from './shopContent.json' with { type: 'json' };
import {
  addItem,
  countItem,
  hasItem,
  isItemId,
  itemById,
  listItems,
  readInventory,
  removeItem,
  ITEM_STACK_MAX,
  resolveItemUse,
  type ItemBattleTarget,
  type ItemEntry,
  type ItemId,
  type ItemUseResult,
  type Inventory,
} from './items';

/* ------------------------------------------------------------ 存档读写 */

function readGameRecord(): Partial<GamePersist> {
  const saved = readSaveRecord('game') as Partial<GamePersist> | undefined;
  // New players own the starter pack before their first write. Detach the
  // outer record so an aborted transaction never mutates the live payload.
  return saved ? { ...saved } : readGame();
}

function writeGameRecord(game: Partial<GamePersist>): void {
  writeSaveRecord('game', game, true);
  refreshGameState();
}

/* ------------------------------------------------------------ 查询接口 */

/** 当前背包（快照口径，UI 直接用；随 useGameState 响应式更新）。 */
export function getInventory(): Inventory {
  return readInventory(getGameSnapshot().inventory);
}

export function getItemCount(itemId: string): number {
  return isItemId(itemId) ? countItem(readGameRecord().inventory, itemId) : 0;
}

export function hasItemInBag(itemId: string, count = 1): boolean {
  return isItemId(itemId) && Number.isSafeInteger(count) && count > 0
    && hasItem(readGameRecord().inventory, itemId, count);
}

/** 伙伴随身持有道具表（companionId → itemId）。 */
export function getHeldItems(): Record<string, string> {
  return { ...(readGameRecord().heldItems ?? {}) };
}

/* ------------------------------------------------------------ 发放与消耗 */

export const PLAYTEST_REFILL = 30;

// Leave ten places for quest drops. Never shrink an older, fuller stack.
export function supplyRoom(owned: number): number {
  return Math.max(0, ITEM_STACK_MAX - (playtest ? 10 : 0) - owned);
}

/** One explicit transaction in the isolated playtest save, including reward-only gear. */
export function refillPlaytestSupplies() {
  if (!playtest) return { ok: false, message: '仅自由试玩可用。' };
  const game = readGameRecord();
  const inventory = readInventory(game.inventory);
  let changed = 0;
  for (const { id } of listItems()) {
    if (countItem(inventory, id) >= PLAYTEST_REFILL) continue;
    inventory[id] = PLAYTEST_REFILL;
    changed++;
  }
  if (changed) writeGameRecord({ ...game, inventory });
  return { ok: true, message: changed
    ? `已将 ${changed} 种试用品补至 ${PLAYTEST_REFILL} 件。`
    : `每种试用品都已备足 ${PLAYTEST_REFILL} 件。` };
}

/** 发放道具（任务/战斗奖励入口），返回发放后的背包。 */
export function grantItems(entries: Partial<Record<ItemId, number>>): Inventory {
  const game = readGameRecord();
  let inv = readInventory(game.inventory);
  let changed = false;
  for (const [key, count] of Object.entries(entries)) {
    if (!isItemId(key) || !Number.isSafeInteger(count) || !count || count < 1 || countItem(inv, key) >= ITEM_STACK_MAX) continue;
    inv = addItem(inv, key, count);
    changed = true;
  }
  if (!changed) return inv;
  game.inventory = inv;
  writeGameRecord(game);
  return inv;
}

/** 消耗道具（收服铃铛、进化纹路等系统通用扣减入口）。存量不足返回 false 且不改动。 */
export function consumeItem(itemId: string, count = 1): boolean {
  if (!isItemId(itemId) || !Number.isSafeInteger(count) || count <= 0) return false;
  const game = readGameRecord();
  const inv = readInventory(game.inventory);
  if (!hasItem(inv, itemId, count)) return false;
  game.inventory = removeItem(inv, itemId, count);
  writeGameRecord(game);
  return true;
}

/** 记录伙伴随身持有道具；itemId 为 null 表示卸下。只校验存在性，不转移所有权。 */
export function setHeldItem(companionId: string, itemId: string | null): boolean {
  if (!companionById(companionId)) return false;
  if (itemId !== null && !isItemId(itemId)) return false;
  const game = readGameRecord();
  const held: Record<string, string> = { ...(game.heldItems ?? {}) };
  if (itemId === null) delete held[companionId];
  else held[companionId] = itemId;
  game.heldItems = held;
  writeGameRecord(game);
  return true;
}

/* ---------------------------------------------------------------- 商店 */

interface ShopEntryDef { itemId: string; price: number }
interface ShopDef {
  id: string; npcId: string; npcName: string; title: string; hint: string;
  entries: ShopEntryDef[];
}

const shopData = shopConfig as { currency: string; currencyLabel: string; shops: ShopDef[] };

export const SHOP_CURRENCY_LABEL = shopData.currencyLabel;
export const SHOPS: readonly ShopDef[] = shopData.shops;

export interface ShopListing {
  item: ItemEntry;
  price: number;
  /** 玩家当前持有数。 */
  owned: number;
}

/** 商店货架（含道具定义与玩家持有数）；shopId 缺省列出全部商店。 */
export function listShop(shopId?: string): { shop: ShopDef; listings: ShopListing[] }[] {
  const inv = readInventory(readGameRecord().inventory);
  return SHOPS
    .filter(shop => !shopId || shop.id === shopId)
    .map(shop => ({
      shop,
      listings: shop.entries
        .filter(entry => isItemId(entry.itemId))
        .map(entry => ({
          item: itemById(entry.itemId)!,
          price: Number.isFinite(entry.price) && entry.price >= 0 ? entry.price : itemById(entry.itemId)!.price,
          owned: countItem(inv, entry.itemId as ItemId),
        })),
    }));
}

/** 用回响碎片购买道具；playtest 模式免费。 */
export function buyItem(shopId: string, itemId: string, count = 1, expectedOwned?: number):
  { ok: boolean; reason?: string; coresLeft?: number; received?: number } {
  const shop = SHOPS.find(entry => entry.id === shopId);
  const entryDef = shop?.entries.find(entry => entry.itemId === itemId);
  if (!shop || !entryDef || !isItemId(itemId)) return { ok: false, reason: '商店没有这件商品' };
  if (!Number.isSafeInteger(count) || count < 1 || count > ITEM_STACK_MAX) return { ok: false, reason: '购买数量无效' };
  const amount = count;
  const item = itemById(itemId)!;
  const unitPrice = Number.isFinite(entryDef.price) && entryDef.price >= 0 ? entryDef.price : item.price;
  const total = unitPrice * amount;
  const game = readGameRecord();
  const inv = readInventory(game.inventory);
  const owned = countItem(inv, itemId);
  if (expectedOwned !== undefined && expectedOwned !== owned) return { ok:false, reason:'持有数量已变化，请重新确认。' };
  if (playtest) {
    const received = Math.min(amount, supplyRoom(owned));
    if (received) writeGameRecord({ ...game, inventory: addItem(inv, itemId, received) });
    return { ok: true, coresLeft: game.cores ?? 0, received };
  }
  if (owned + amount > ITEM_STACK_MAX) {
    return { ok: false, reason: `背包放不下（单种上限 ${ITEM_STACK_MAX}）` };
  }
  const cores = game.cores ?? 0;
  if (!Number.isSafeInteger(cores) || cores < 0 || !Number.isSafeInteger(total)) {
    return { ok:false, reason:'碎片余额或价格无效。' };
  }
  if (cores < total) return { ok: false, reason: `回响碎片不足（需要 ${total}，当前 ${cores}）` };
  game.cores = cores - total;
  game.inventory = addItem(inv, itemId, amount);
  writeGameRecord(game);
  return { ok: true, coresLeft: cores - total };
}

/** A full stack can block a one-time treasure even for items absent from
 * the shop shelves. Free play purchases cannot be converted to currency. */
function resalePrice(item: ItemEntry): number {
  if (playtest) return 0;
  const offers = SHOPS.flatMap(shop => shop.entries.filter(e => e.itemId === item.id).map(e => e.price));
  // Reward-only items still have a one-core value in the full-stack recovery flow.
  if (!offers.length && !item.price) return 1;
  return Math.floor(Math.min(item.price, ...offers) / 2);
}

export function listFullStacks() {
  const inventory = readInventory(readGameRecord().inventory);
  return listItems().filter(item => countItem(inventory, item.id) === ITEM_STACK_MAX)
    .map(item => ({ item, unitPrice: resalePrice(item) }));
}

/** Keep event rewards and scarce gear out of the regular sell list.
 * At 99 the separate, explicit 1/10-item recovery flow is still available. */
export function isProtectedItem(itemId: string): boolean {
  const item = itemById(itemId);
  return !item || item.type === 'evolution' || item.price === 0 || item.price >= 60;
}

export interface SellListing { item: ItemEntry; owned: number; unitPrice: number }

export function listSellable(): SellListing[] {
  const inventory = readInventory(readGameRecord().inventory);
  return listItems().filter(item => countItem(inventory, item.id) > 0 && !isProtectedItem(item.id))
    .map(item => ({ item, owned: countItem(inventory, item.id), unitPrice: resalePrice(item) }));
}

type SaleResult = { ok: true; earned: number; remaining: number } | { ok: false; reason: string };

function commitSale(game: Partial<GamePersist>, item: ItemEntry, count: number, owned: number): SaleResult {
  const earned = resalePrice(item) * count;
  const balance = game.cores ?? 0;
  if (!Number.isSafeInteger(balance) || balance < 0 || !Number.isSafeInteger(balance + earned)) {
    return { ok: false, reason: '碎片余额已满，请先使用一些。' };
  }
  game.inventory = removeItem(readInventory(game.inventory), item.id, count);
  game.cores = balance + earned;
  writeGameRecord(game);
  return { ok: true, earned, remaining: owned - count };
}

/** The confirmation carries only the quoted quantity. Price and balance
 * are always computed from the live record, never supplied by the UI. */
export function sellItem(itemId: string, count = 1, expectedOwned?: number): SaleResult & { message: string } {
  const fail = (message: string) => ({ok:false as const, reason:message, message});
  const item = itemById(itemId);
  if (!item) return fail('没有这件道具。');
  if (isProtectedItem(item.id)) return fail(`珍稀道具已保护。装满 ${ITEM_STACK_MAX} 件后，可到整理行囊中腾出空位。`);
  if (!Number.isSafeInteger(count) || count < 1 || count > ITEM_STACK_MAX) return fail('出售数量无效。');
  const game = readGameRecord();
  const owned = countItem(readInventory(game.inventory),item.id);
  if (expectedOwned !== undefined && expectedOwned !== owned) return fail('持有数量已变化，请重新确认。');
  if (count > owned) return fail(`${item.name}不足，当前只有 ${owned} 件。`);
  const result = commitSale(game,item,count,owned);
  if (!result.ok) return fail(result.reason);
  const message = result.earned
    ? `卖出${item.name} ×${count}，获得 ${result.earned} 枚回响碎片。`
    : `已移出${item.name} ×${count}。`;
  return {...result,message};
}

export type SaleQuantity = 1 | 10;
export function sellFromFullStack(itemId: string, count: SaleQuantity): SaleResult {
  const item = itemById(itemId);
  if (!item || (count !== 1 && count !== 10)) return { ok: false, reason: '请选择要整理的道具和数量。' };
  // Read again on confirmation. A repeated click or another purchase must
  // never sell from a partial stack, or pay for the same items twice.
  const game = readGameRecord();
  if (countItem(readInventory(game.inventory), item.id) !== ITEM_STACK_MAX) {
    return { ok: false, reason: '这件道具已有空位，无需再整理。' };
  }
  return commitSale(game,item,count,ITEM_STACK_MAX);
}

/* ---------------------------------------------------------- 战斗中使用 */

/**
 * 战斗中使用道具：校验 → 计算效果 → 持久化扣减。
 * 返回的 effect 供战斗系统应用到 PetBattle（回复/解除/强化），
 * ok=true 时本回合出战伙伴的行动即被道具占用。
 */
export function useItemInBattle(itemId: string, target: ItemBattleTarget): ItemUseResult {
  const game = readGameRecord();
  const inv: Inventory = readInventory(game.inventory);
  const { result, nextInventory } = resolveItemUse(inv, itemId, target);
  if (!result.ok) return result;
  game.inventory = nextInventory;
  writeGameRecord(game);
  return result;
}
