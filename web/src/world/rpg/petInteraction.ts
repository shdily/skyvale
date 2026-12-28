import { playtest } from '@/app/playtest';
import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { companionById } from './modelCompanions';
import { FEED_DAILY_LIMIT, FOODS } from './petPark';
import type { PetInstance } from './petBreeding';
import {
  BOND_MAX, bondEventById, canTriggerEvent, clampBond, markBondTouch, readBondMeta,
  tierOfBond, writeSharedBond, type BondTierId,
} from './bondSystem';
import { nudgeMood, type PetStatus } from './petStatus';
import { reportQuestProgress } from './petQuest';

/**
 * 苍岚之境 · 灵契互动系统（PetInteraction）—— 触摸 / 对话 / 礼物 / 表情。
 *
 * 亲密度与心情写入 petPark 状态（与喂养/玩耍同源），并同步成就系统的
 * 粗刻度亲密度；每次互动都会刷新 bondSystem 元数据的 lastTouch（衰减判据），
 * 并向任务系统上报进度。表情系统把生活状态翻译成可视化表情。
 *
 * 持久化：互动次数的每日限额挂在存档 'game' 记录的 petInteraction 字段。
 */

/* ---------------- 触摸互动 ---------------- */

export interface TouchDef {
  id: string;
  name: string;
  mood: number;
  bond: number;
  note: string;
}

export const TOUCHES: readonly TouchDef[] = [
  { id: 'head-pat', name: '摸头', mood: 4, bond: 2, note: '几乎所有伙伴都无法拒绝的动作' },
  { id: 'chin-scratch', name: '挠下巴', mood: 6, bond: 2, note: '会舒服得眯起眼睛' },
  { id: 'fur-stroke', name: '顺毛', mood: 5, bond: 3, note: '顺着毛发生长轻抚，特别安心' },
  { id: 'hug', name: '拥抱', mood: 8, bond: 4, note: '需要「熟悉」以上的亲密度' },
];

export const TOUCH_DAILY_LIMIT = 6;
/** 拥抱需要达到的亲密度（熟悉级）。 */
export const HUG_MIN_BOND = 20;

export function touchById(id: string): TouchDef | undefined {
  return TOUCHES.find((touch) => touch.id === id);
}

/* ---------------- 礼物系统 ---------------- */

export interface GiftDef {
  id: string;
  name: string;
  /** 回响碎片价格。 */
  cost: number;
  bond: number;
  mood: number;
  note: string;
}

export const GIFTS: readonly GiftDef[] = [
  { id: 'wind-chime', name: '海风铃', cost: 12, bond: 5, mood: 6, note: '铃声一响，伙伴会竖起耳朵' },
  { id: 'knitted-scarf', name: '织围巾', cost: 20, bond: 7, mood: 8, note: '冬天围着它，暖意直达心里' },
  { id: 'star-album', name: '星屿相册', cost: 32, bond: 10, mood: 10, note: '贴满两人回忆的相册' },
];

export const GIFT_DAILY_LIMIT = 2;

export function giftById(id: string): GiftDef | undefined {
  return GIFTS.find((gift) => gift.id === id);
}

/* ---------------- 对话系统（按亲密度等级） ---------------- */

/** 每个亲密等级对应的伙伴「想说的话」。 */
export const BOND_DIALOGUES: Readonly<Record<BondTierId, readonly string[]>> = {
  stranger: [
    '……（它悄悄打量着你）',
    '（伙伴抱着自己的小玩具，警惕又好奇）',
    '……哼，别以为送点小点心就能收买我。（其实尾巴已经在摇了）',
  ],
  familiar: [
    '「你来啦！今天也要一起去牧原玩哦。」',
    '「这边的海风……和你离开时的味道，好像啊。」',
    '「我数过了，你今天已经看了我三次啦。」',
  ],
  intimate: [
    '「不管去哪，只要和你一起，地图再大也不怕。」',
    '「累的话，就靠一会儿吧。我的肩膀借给你。」',
    '「刚才战斗的时候，我全程都盯着你呢——因为我也不想输给你啊。」',
  ],
  soulbound: [
    '「不用说出口，我也知道你在想什么。这就是我们的默契。」',
    '「成为你的伙伴，是我做过最正确的决定。」',
    '「就算世界断电重启，我也会第一个找到你。」',
  ],
};

/** 确定性字符串散列（同一伙伴同一天对话稳定，跨天变化）。 */
function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/* ---------------- 表情系统（状态可视化） ---------------- */

export interface PetExpression {
  /** 短表情符号。 */
  face: string;
  label: string;
  tone: 'success' | 'default' | 'danger';
}

/** 生活状态 → 表情：优先反映最糟糕的那一项。 */
export function petExpression(status: PetStatus): PetExpression {
  const lowest = Math.min(status.hunger, status.mood, status.stamina, status.cleanliness);
  if (status.mood >= 75 && lowest >= 55) return { face: '★ω★', label: '开心到发光', tone: 'success' };
  if (status.hunger < 30) return { face: '>﹏<', label: '饿到发慌', tone: 'danger' };
  if (status.stamina < 30) return { face: '－_－', label: '困得直点头', tone: 'danger' };
  if (status.cleanliness < 30) return { face: '×﹏×', label: '脏得想打滚', tone: 'danger' };
  if (status.mood < 30) return { face: 'T^T', label: '委屈巴巴', tone: 'danger' };
  if (lowest >= 55) return { face: '^ω^', label: '心情不错', tone: 'default' };
  return { face: '·ω·', label: '安静发呆', tone: 'default' };
}

/* ---------------- 持久化：每日互动限额 ---------------- */

export interface InteractionDaily { day: string; touches: number; gifts: number; talks: number }

export interface InteractionState {
  daily: Record<string, InteractionDaily>;
}

export function emptyInteractionState(): InteractionState {
  return { daily: {} };
}

function freshDaily(): InteractionDaily {
  return { day: todayKey(), touches: 0, gifts: 0, talks: 0 };
}

const intAt = (raw: unknown, fallback: number, max: number): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? Math.min(max, raw) : fallback;

export function readInteractionState(raw: unknown): InteractionState {
  const state = emptyInteractionState();
  if (!raw || typeof raw !== 'object') return state;
  const daily = (raw as Record<string, unknown>).daily;
  if (daily && typeof daily === 'object') {
    for (const [id, value] of Object.entries(daily as Record<string, unknown>)) {
      if (!companionById(id) || !value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      if (record.day === todayKey()) {
        state.daily[id] = {
          day: todayKey(),
          touches: intAt(record.touches, 0, TOUCH_DAILY_LIMIT),
          gifts: intAt(record.gifts, 0, GIFT_DAILY_LIMIT),
          talks: intAt(record.talks, 0, 99),
        };
      }
    }
  }
  return state;
}

function readGameRecord(): Record<string, unknown> {
  const raw = readSaveRecord('game');
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function ownedPet(record: Record<string, unknown>, petId: string): boolean {
  const companions = record.companions;
  return Boolean(companionById(petId) && companions && typeof companions === 'object'
    && Number((companions as Record<string, unknown>)[petId]) >= 1);
}

function petName(petId: string): string {
  return companionById(petId)?.name ?? '伙伴';
}

/* ---------------- 亲密度元数据（lastTouch / 事件） ---------------- */

function readBondMetaOf(record: Record<string, unknown>, petId: string) {
  const store = record.bondSystem && typeof record.bondSystem === 'object'
    ? (record.bondSystem as Record<string, unknown>) : {};
  return readBondMeta(store[petId]);
}

function writeBondMeta(store: Record<string, unknown>, petId: string, meta: ReturnType<typeof readBondMeta>): void {
  store[petId] = { lastTouch: meta.lastTouch, seenEvents: meta.seenEvents };
}

/**
 * 统一的互动落盘：更新公园亲密度/心情 + 成就刻度 + lastTouch + 心情状态，
 * 全部在一次 'game' 记录写入里完成。
 */
function applyInteraction(
  record: Record<string, unknown>,
  petId: string,
  change: { bond: number; mood: number; eventId?: string },
): void {
  const now = Date.now();
  const petPark = record.petPark && typeof record.petPark === 'object'
    ? { ...(record.petPark as Record<string, unknown>) } : {};
  const pets = petPark.pets && typeof petPark.pets === 'object'
    ? { ...(petPark.pets as Record<string, unknown>) } : {};
  const pet = pets[petId] && typeof pets[petId] === 'object'
    ? { ...(pets[petId] as Record<string, unknown>) } : { bond: 0, stamina: BOND_MAX, mood: 60, tired: false };
  const bond = clampBond((Number(pet.bond) || 0) + change.bond);
  pet.bond = bond;
  pet.mood = clampBond((Number(pet.mood) || 0) + change.mood);
  pets[petId] = pet;
  petPark.pets = pets;
  record.petPark = petPark;
  writeSharedBond(record, petId, bond);
  const store = record.bondSystem && typeof record.bondSystem === 'object'
    ? { ...(record.bondSystem as Record<string, unknown>) } : {};
  const meta = markBondTouch(readBondMeta(store[petId]), now, change.eventId);
  writeBondMeta(store, petId, meta);
  record.bondSystem = store;
  writeSaveRecord('game', record);
  nudgeMood(petId, change.mood);
}

export interface InteractionResult { ok: boolean; message: string }

/* ---------------- 互动动作 ---------------- */

/** 触摸互动：摸头/挠下巴等，提升心情与亲密度，刷新 lastTouch。 */
export function touchPet(petId: string, touchId: string): InteractionResult {
  const touch = touchById(touchId);
  if (!touch) return { ok: false, message: '没有这个动作' };
  const record = readGameRecord();
  if (!ownedPet(record, petId)) return { ok: false, message: '还没有这位伙伴' };
  const state = readInteractionState(record.petInteraction);
  const daily = state.daily[petId] && state.daily[petId].day === todayKey()
    ? state.daily[petId] : freshDaily();
  state.daily[petId] = daily;
  if (daily.touches >= TOUCH_DAILY_LIMIT) return { ok: false, message: '今天已经被你摸够了，它要害羞了' };
  const bond = Number(((record.petPark as Record<string, unknown> | undefined)?.pets as Record<string, Record<string, unknown>> | undefined)?.[petId]?.bond ?? 0);
  if (touch.id === 'hug' && bond < HUG_MIN_BOND) {
    return { ok: false, message: `还没有熟悉到可以拥抱的程度（亲密度需达 ${HUG_MIN_BOND}）` };
  }
  daily.touches += 1;
  applyInteraction(record, petId, { bond: touch.bond, mood: touch.mood });
  const record2 = readGameRecord();
  record2.petInteraction = state;
  writeSaveRecord('game', record2);
  reportQuestProgress('touch', 1);
  return { ok: true, message: `${petName(petId)} 享受地眯起了眼睛（亲密度 +${touch.bond}，心情 +${touch.mood}）` };
}

/** 赠送礼物：消耗回响碎片换大量亲密度。每日限 GIFT_DAILY_LIMIT 份。 */
export function giftPet(petId: string, giftId: string): InteractionResult {
  const gift = giftById(giftId);
  if (!gift) return { ok: false, message: '没有这份礼物' };
  const record = readGameRecord();
  if (!ownedPet(record, petId)) return { ok: false, message: '还没有这位伙伴' };
  const state = readInteractionState(record.petInteraction);
  const daily = state.daily[petId] && state.daily[petId].day === todayKey()
    ? state.daily[petId] : freshDaily();
  state.daily[petId] = daily;
  if (daily.gifts >= GIFT_DAILY_LIMIT) return { ok: false, message: '今天心意已经传达够多了，明天再送吧' };
  const cores = typeof record.cores === 'number' && Number.isFinite(record.cores) ? record.cores : 0;
  if (!playtest && cores < gift.cost) return { ok: false, message: `回响碎片不足（需要 ${gift.cost}）` };
  daily.gifts += 1;
  if (!playtest) record.cores = cores - gift.cost;
  applyInteraction(record, petId, { bond: gift.bond, mood: gift.mood });
  const record2 = readGameRecord();
  record2.petInteraction = state;
  writeSaveRecord('game', record2);
  reportQuestProgress('gift', 1);
  return {
    ok: true,
    message: `${petName(petId)} 收下了${gift.name}，眼睛亮晶晶的！（亲密度 +${gift.bond}${playtest ? '' : `，-${gift.cost} 回响碎片`}）`,
  };
}

/** 对话：按当前亲密等级返回伙伴想说的话（同一天内稳定）。 */
export function talkToPet(petId: string): InteractionResult & { dialogue?: string } {
  const record = readGameRecord();
  if (!ownedPet(record, petId)) return { ok: false, message: '还没有这位伙伴' };
  const parkPet = ((record.petPark as Record<string, unknown> | undefined)?.pets as Record<string, unknown> | undefined)?.[petId] as Record<string, unknown> | undefined;
  const bond = clampBond(Number(parkPet?.bond) || 0);
  const tier = tierOfBond(bond);
  const lines = BOND_DIALOGUES[tier.id];
  const line = lines[hashString(`${petId}:${todayKey()}`) % lines.length];
  // 对话也算轻量互动：小幅心情 + 刷新 lastTouch（不占限额）。
  applyInteraction(record, petId, { bond: 1, mood: 2 });
  const state = readInteractionState(record.petInteraction);
  const daily = state.daily[petId] && state.daily[petId].day === todayKey()
    ? state.daily[petId] : freshDaily();
  daily.talks += 1;
  state.daily[petId] = daily;
  const record2 = readGameRecord();
  record2.petInteraction = state;
  writeSaveRecord('game', record2);
  return { ok: true, dialogue: line, message: `${petName(petId)}：${line}` };
}

/**
 * 触发亲密度事件（初次散步/胜利游行等）。
 * 一次性事件触发后记入元数据，不可重复；返回事件带来的加成。
 */
export function triggerBondEvent(petId: string, eventId: string): InteractionResult & { bond?: number } {
  const event = bondEventById(eventId);
  if (!event) return { ok: false, message: '没有这个事件' };
  const record = readGameRecord();
  if (!ownedPet(record, petId)) return { ok: false, message: '还没有这位伙伴' };
  const meta = readBondMetaOf(record, petId);
  if (!canTriggerEvent(meta, event)) return { ok: false, message: `「${event.name}」已经珍藏过了` };
  applyInteraction(record, petId, { bond: event.bond, mood: event.mood, eventId: event.id });
  return { ok: true, bond: event.bond, message: `事件「${event.name}」：${event.desc}（亲密度 +${event.bond}，心情 +${event.mood}）` };
}

/** 便捷入口：某伙伴的最近互动时间与是否触发过衰减（UI 提示用）。 */
export function bondMetaFor(petId: string) {
  return readBondMetaOf(readGameRecord(), petId);
}
/** Roster pets use individual UIDs, never the journey companions' species-keyed park records. */
export type FieldCareKind = 'touch' | 'feed' | 'gift';
export type FieldCareDaily = { day: string } & Record<FieldCareKind, number>;
export const FIELD_CARE_LIMITS = { touch: TOUCH_DAILY_LIMIT, feed: FEED_DAILY_LIMIT, gift: GIFT_DAILY_LIMIT };

export function fieldCareDaily(raw: unknown): FieldCareDaily {
  const day = todayKey();
  const daily = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (daily.day !== day) return { day, touch: 0, feed: 0, gift: 0 };
  return {
    day,
    touch: intAt(daily.touch, 0, TOUCH_DAILY_LIMIT),
    feed: intAt(daily.feed, 0, FEED_DAILY_LIMIT),
    gift: intAt(daily.gift, 0, GIFT_DAILY_LIMIT),
  };
}

/** Preview and settlement share availability, stock, price and affection limits. */
export function fieldCareOptions(pet: PetInstance, daily: FieldCareDaily,
  food: Readonly<Record<string, number>>, cores: number) {
  const affection = pet.affection ?? 0;
  const group = (kind: FieldCareKind, actions: readonly (TouchDef | GiftDef | typeof FOODS[number])[]) =>
    actions.map(action => {
      const stock = kind === 'feed' ? food[action.id] ?? 0 : 0;
      const cost = stock > 0 || playtest || !('cost' in action) ? 0 : action.cost;
      const gain = Math.min(BOND_MAX - affection, action.bond);
      const reason = gain <= 0 ? '亲密度已满'
        : daily[kind] >= FIELD_CARE_LIMITS[kind] ? '今日次数已用完'
          : action.id === 'hug' && affection < HUG_MIN_BOND ? `亲密度需达到 ${HUG_MIN_BOND}`
            : cores < cost ? '回响碎片不足' : '';
      return { id: action.id, name: action.name, kind, gain, cost, stock, reason };
    });
  return [...group('touch', TOUCHES), ...group('feed', FOODS), ...group('gift', GIFTS)];
}
