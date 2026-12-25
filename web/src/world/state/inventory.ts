/**
 * 背包持久层（道具系统）。
 *
 * 纯运算在 items.ts；本模块负责与存档/快照的衔接：
 * 发放、消耗、商店购买、伙伴携带、战斗中使用（useItemInBattle）。
 * 战斗系统只需构造 ItemBattleTarget 并调用 useItemInBattle，
 * 成功（ok=true）即视为占用出战伙伴当回合行动，不消耗技能次数。
 */
import { getGameSnapshot, refreshGameState, type GamePersist } from '@/app/gameState';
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
  return (readSaveRecord('game') as Partial<GamePersist> | undefined) ?? {};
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
  return isItemId(itemId) && hasItem(readGameRecord().inventory, itemId, count);
}

/** 伙伴随身持有道具表（companionId → itemId）。 */
export function getHeldItems(): Record<string, string> {
  return { ...(readGameRecord().heldItems ?? {}) };
}

/* ------------------------------------------------------------ 发放与消耗 */

/** 发放道具（任务/战斗奖励入口），返回发放后的背包。 */
export function grantItems(entries: Partial<Record<ItemId, number>>): Inventory {
  const game = readGameRecord();
  let inv = readInventory(game.inventory);
  for (const [key, count] of Object.entries(entries)) {
    if (isItemId(key) && Number.isFinite(count) && (count as number) > 0) inv = addItem(inv, key, count as number);
  }
  game.inventory = inv;
  writeGameRecord(game);
  return inv;
}

/** 消耗道具（收服铃铛、进化纹路等系统通用扣减入口）。存量不足返回 false 且不改动。 */
export function consumeItem(itemId: string, count = 1): boolean {
  if (!isItemId(itemId) || !Number.isFinite(count) || count <= 0) return false;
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
  const inv = readGameRecord().inventory;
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
export function buyItem(shopId: string, itemId: string, count = 1): { ok: boolean; reason?: string; coresLeft?: number } {
  const shop = SHOPS.find(entry => entry.id === shopId);
  const entryDef = shop?.entries.find(entry => entry.itemId === itemId);
  if (!shop || !entryDef || !isItemId(itemId)) return { ok: false, reason: '商店没有这件商品' };
  const amount = Number.isFinite(count) ? Math.floor(count) : 0;
  if (amount < 1) return { ok: false, reason: '购买数量无效' };
  const item = itemById(itemId)!;
  const unitPrice = Number.isFinite(entryDef.price) && entryDef.price >= 0 ? entryDef.price : item.price;
  const total = unitPrice * amount;
  const game = readGameRecord();
  const inv = readInventory(game.inventory);
  if (countItem(inv, itemId) + amount > ITEM_STACK_MAX) {
    return { ok: false, reason: `背包放不下（单种上限 ${ITEM_STACK_MAX}）` };
  }
  const cores = Number.isFinite(game.cores) ? (game.cores as number) : 0;
  if (!playtest && cores < total) return { ok: false, reason: `回响碎片不足（需要 ${total}，当前 ${cores}）` };
  if (!playtest) game.cores = cores - total;
  game.inventory = addItem(inv, itemId, amount);
  writeGameRecord(game);
  return { ok: true, coresLeft: playtest ? cores : cores - total };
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