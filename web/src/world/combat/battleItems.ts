import {
  countItem, itemById, resolveItemUse,
  type Inventory, type ItemBattleTarget, type ItemId, type ItemUseResult,
} from '../state/items';
import type { Status } from './statusEffects';

type Stat = 'attack' | 'defense';
export type BattleBoosts = Partial<Record<Stat, { multiplier: number; end: number }>>;
export interface MedicineTarget {
  id: string;
  hp: number;
  max: number;
  afflictions: readonly { status: Status }[];
  boosts?: BattleBoosts;
}

export interface MedicineAction {
  itemId: ItemId;
  targetId: string;
  stock: number;
}

/** Stock is for preview only. The inventory transaction checks the latest save. */
export function medicineChoice(pet: MedicineTarget, itemId: ItemId, bag?: Inventory): MedicineAction {
  return { itemId, targetId: pet.id, stock: countItem(bag, itemId) };
}

function target(pet: MedicineTarget): ItemBattleTarget {
  return {
    companionId: pet.id, hp: pet.hp, maxHp: pet.max,
    statuses: pet.afflictions.map(a => a.status).filter(s => s !== 'regen'),
  };
}

/** All timestamps use the same simulation clock in seconds, frozen during pause. */
export function boostScale(pet: MedicineTarget, stat: Stat, now: number): number {
  const boost = pet.boosts?.[stat];
  return boost && now < boost.end ? boost.multiplier : 1;
}

export function boostLabel(pet: MedicineTarget, now: number): string {
  const labels: string[] = [];
  for (const stat of ['attack', 'defense'] as const) {
    const boost = pet.boosts?.[stat];
    if (boost && now < boost.end) {
      labels.push((stat === 'attack' ? '攻' : '防') + '×' + boost.multiplier + ' ' + Math.ceil(boost.end - now) + '秒');
    }
  }
  return labels.join(' · ');
}

export type Remedy<T extends MedicineTarget> = { ok: true; fighter: T; name: string; text: string }
  | { ok: false; reason: string };

/** A preview is pure. Keep the original catalog's duration field for old data,
 * converting to seconds here. Regeneration is beneficial and never cleansed. */
export function resolveMedicine<T extends MedicineTarget>(
  pet: T, now: number, action: MedicineAction, secondsPerUnit = 1,
): Remedy<T> {
  if (!pet || !(pet.hp > 0 && pet.hp <= pet.max) || !Number.isFinite(pet.max)
    || !Number.isFinite(now) || now < 0 || !Number.isFinite(secondsPerUnit) || secondsPerUnit <= 0
    || !action || action.targetId !== pet.id) {
    return { ok: false, reason: '请重新选择出战伙伴和药剂。' };
  }
  const item = itemById(action.itemId);
  if (!item?.battleUsable || !Number.isSafeInteger(action.stock) || action.stock < 1) {
    return { ok: false, reason: '这件道具当前不可用。' };
  }
  const { result } = resolveItemUse({ [item.id]: action.stock }, item.id, target(pet));
  const effect = result.effect;
  if (!result.ok || !effect) return { ok: false, reason: result.reason ?? '这瓶药剂现在没有效果。' };
  if (effect.kind === 'boost') {
    const { stat, multiplier } = effect;
    const label = stat === 'attack' ? '攻击' : '防御';
    if (boostScale(pet, stat, now) >= multiplier) {
      return { ok: false, reason: label + '强化仍在生效，无需重复使用。' };
    }
    const seconds = effect.turns * secondsPerUnit;
    const fighter = { ...pet, boosts: { ...pet.boosts, [stat]: { multiplier, end: now + seconds } } };
    return { ok: true, fighter, name: item.name, text: label + '提升至 ' + multiplier + ' 倍，持续 ' + seconds + ' 秒。' };
  }
  const amount = 'amount' in effect ? effect.amount : 0;
  const cleared = 'cleared' in effect ? effect.cleared : [];
  const afflictions = pet.afflictions.filter(a => a.status === 'regen' || !cleared.includes(a.status));
  if (!amount && afflictions.length === pet.afflictions.length) return { ok: false, reason: '这瓶药剂现在没有效果。' };
  const fighter = { ...pet, hp: Math.min(pet.max, pet.hp + amount), afflictions };
  return { ok: true, fighter, name: item.name, text: result.text ?? item.name };
}

/** One gate per encounter. Inject inventory.useItemInBattle and call only in
 * the live simulation. Publish the returned fighter only when ok is true. */
export function medicineGate(spend: (itemId: ItemId, target: ItemBattleTarget) => ItemUseResult) {
  const consumed = new WeakSet<MedicineAction>();
  let lastUse = -Infinity;
  let paying = false;
  return function use<T extends MedicineTarget>(pet: T, now: number, action: MedicineAction, secondsPerUnit = 1): Remedy<T> {
    if (paying || now <= lastUse || consumed.has(action)) return { ok: false, reason: '刚刚已使用药剂。' };
    const outcome = resolveMedicine(pet, now, action, secondsPerUnit);
    if (!outcome.ok) return outcome;
    paying = true;
    try {
      const receipt = spend(action.itemId, target(pet));
      if (!receipt.ok) return { ok: false, reason: receipt.reason ?? '药剂已用完。' };
      consumed.add(action);
      lastUse = now;
      return outcome;
    } finally {
      paying = false;
    }
  };
}
