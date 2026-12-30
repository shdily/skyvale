import { playtest } from '@/app/playtest';
import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { companionById } from './modelCompanions';
import { readVisitRank } from './habitatVisits';
import { WILD_HABITATS } from './wildHabitats';
// 共享亲密度的粗刻度上限（成就系统同源），改刻度时只需改 achievements 一处。
import { BOND_MAX as SHARED_BOND_MAX } from '@/world/state/achievements';

/**
 * 苍岚之境 · 栖风牧原/牧场逻辑层（纯函数 + 独立状态）。
 *
 * 状态挂在存档 'game' 记录的可选字段 petPark 上（旧存档缺省时全部回落到默认值），
 * 不依赖 gameState.ts 的内部函数，避免与其他系统的扩展互相覆盖。
 *
 * 设计要点：
 * - 公园是安全区：园内不会触发敌对遭遇（PARK_IS_SAFE_ZONE）。
 * - 解锁：完成两处不同栖地的回访合练，兼容已持有牧原钥匙的存档。
 * - 每日限额防刷：喂养 5 次 / 玩耍 3 次 / 休息 2 次 / 接球小游戏 2 局。
 * - 亲密度（bond）影响战斗表现：bondCritChance 提供暴击率加成（最高 +8%），
 *   战斗系统只需 import 本模块的纯函数即可，无需改动 combat/。
 */

export const BOND_MAX = 100;
export const FEED_DAILY_LIMIT = 5;
export const PLAY_DAILY_LIMIT = 3;
export const REST_DAILY_LIMIT = 2;
export const CATCH_DAILY_LIMIT = 2;
/** 解锁牧原所需的不同栖地数量。 */
export const PARK_VISIT_REQUIRED = 2;
/** 公园安全区标记：战斗/遭遇系统据此跳过公园范围内的遇敌。 */
export const PARK_IS_SAFE_ZONE = true;

export interface FoodDef { id: string; name: string; cost: number; bond: number; stamina: number; mood: number; note: string }
export interface ToyDef { id: string; name: string; mood: number; bond: number; cost: number; note: string }

export const FOODS: readonly FoodDef[] = [
  { id: 'sweet-berry', name: '甜浆果', cost: 6, bond: 4, stamina: 16, mood: 2, note: '牧原常见的浆果，清甜多汁' },
  { id: 'honey-cake', name: '蜂蜜蛋糕', cost: 14, bond: 8, stamina: 10, mood: 8, note: '烤得金黄的小蛋糕，宠物最爱' },
  { id: 'star-jelly', name: '星屿果冻', cost: 26, bond: 14, stamina: 26, mood: 12, note: '群岛的馈赠，恢复十分显著' },
];

export const TOYS: readonly ToyDef[] = [
  { id: 'bounce-ball', name: '回旋球', mood: 10, bond: 3, cost: 6, note: '怎么扔都会弹回来' },
  { id: 'feather-wand', name: '飞羽杖', mood: 14, bond: 5, cost: 8, note: '羽毛在空中打旋，勾得宠物追跑' },
  { id: 'breeze-kite', name: '逐风纸鸢', mood: 18, bond: 7, cost: 10, note: '借着海风飞得很高很高' },
];

export interface ParkPetState { bond: number; stamina: number; mood: number; tired: boolean }
export interface ParkDaily { day: string; feeds: number; plays: number; rests: number; games: number }
export interface ParkCatchAttempt { petId: string; seed: number; day: string }

export interface ParkState {
  /** 公园是否已解锁开放 */
  unlocked: boolean;
  /** 是否持有牧原钥匙（解锁时消耗） */
  keyHeld: boolean;
  pets: Record<string, ParkPetState>;
  /** foodId → 剩余份数 */
  food: Record<string, number>;
  daily: ParkDaily;
  /** 接球游戏历史最佳接住数 */
  bestCatch: number;
  /** 进行中的接球对局（seed 随对局保存，答案不落地） */
  pendingCatch: ParkCatchAttempt | null;
}

export interface ParkActionResult { ok: boolean; message: string }

const clamp01_100 = (value: number) => Math.max(0, Math.min(BOND_MAX, Math.round(value)));

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function freshDaily(): ParkDaily {
  return { day: todayKey(), feeds: 0, plays: 0, rests: 0, games: 0 };
}

export function emptyParkState(): ParkState {
  return { unlocked: false, keyHeld: false, pets: {}, food: {}, daily: freshDaily(), bestCatch: 0, pendingCatch: null };
}

const num = (raw: unknown, fallback: number, max = BOND_MAX) =>
  typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(max, raw)) : fallback;
const int = (raw: unknown, fallback: number, max: number) =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? Math.min(max, raw) : fallback;

/** 迁移/容错读取：任何缺省字段都回落到默认值，旧存档无感升级。 */
export function readParkState(raw: unknown): ParkState {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const state = emptyParkState();
  state.unlocked = source.unlocked === true;
  state.keyHeld = source.keyHeld === true;
  state.bestCatch = int(source.bestCatch, 0, 99);
  const pets: Record<string, ParkPetState> = {};
  if (source.pets && typeof source.pets === 'object') {
    for (const [id, value] of Object.entries(source.pets as Record<string, unknown>)) {
      if (!companionById(id) || !value || typeof value !== 'object') continue;
      const pet = value as Record<string, unknown>;
      pets[id] = {
        bond: num(pet.bond, 0), stamina: num(pet.stamina, BOND_MAX),
        mood: num(pet.mood, 60), tired: pet.tired === true,
      };
    }
  }
  state.pets = pets;
  const food: Record<string, number> = {};
  if (source.food && typeof source.food === 'object') {
    for (const def of FOODS) food[def.id] = int((source.food as Record<string, unknown>)[def.id], 0, 99);
  }
  state.food = food;
  const daily = (source.daily && typeof source.daily === 'object' ? source.daily : {}) as Record<string, unknown>;
  if (daily.day === todayKey()) {
    state.daily = {
      day: todayKey(),
      feeds: int(daily.feeds, 0, FEED_DAILY_LIMIT), plays: int(daily.plays, 0, PLAY_DAILY_LIMIT),
      rests: int(daily.rests, 0, REST_DAILY_LIMIT), games: int(daily.games, 0, CATCH_DAILY_LIMIT),
    };
  }
  const attempt = source.pendingCatch;
  if (attempt && typeof attempt === 'object') {
    const record = attempt as Record<string, unknown>;
    if (typeof record.petId === 'string' && companionById(record.petId) &&
        Number.isSafeInteger(record.seed) && (record.seed as number) >= 0) {
      state.pendingCatch = { petId: record.petId, seed: record.seed as number, day: String(record.day ?? '') };
    }
  }
  return state;
}

type GameRecord = Record<string, unknown>;

function readGameRecord(): GameRecord {
  const raw = readSaveRecord('game');
  return raw && typeof raw === 'object' ? (raw as GameRecord) : {};
}

export function getParkState(): ParkState {
  const state = readParkState(readGameRecord().petPark);
  if (state.daily.day !== todayKey()) state.daily = freshDaily();
  return state;
}

/** Preview visitors do not earn a key, a permanent unlock or used-up days. */
export function canVisitPark(state: ParkState): boolean {
  return playtest || state.unlocked;
}

export function parkRemaining(used: number, limit: number): number {
  return playtest ? Infinity : Math.max(0, limit - used);
}

/** 写回 'game' 记录；apply 允许同一事务里顺带修改其他字段（如扣回响碎片）。 */
function commit(state: ParkState, apply?: (record: GameRecord) => void): void {
  if (state.daily.day !== todayKey()) state.daily = freshDaily();
  const record = readGameRecord();
  record.petPark = state;
  apply?.(record);
  writeSaveRecord('game', record);
}

function fail(message: string): ParkActionResult {
  return { ok: false, message };
}

/**
 * 共享亲密度桥接：gameState.bond 使用 0..SHARED_BOND_MAX 粗刻度（成就系统用）。
 * 公园内 0..BOND_MAX 的亲密度以「只升不降」的方式映射过去，避免覆盖训练等系统写入的值。
 * 写入前校验宠物 ID（调用方均已通过 ownedPet/迁移校验，这里再兜底一次）。
 */
function syncSharedBond(record: GameRecord, petId: string, parkBond: number): void {
  if (!companionById(petId)) return;
  const derived = Math.max(0, Math.min(SHARED_BOND_MAX,
    Math.ceil(parkBond / (BOND_MAX / SHARED_BOND_MAX))));
  const existing = record.bond && typeof record.bond === 'object'
    ? { ...(record.bond as Record<string, unknown>) } : {};
  if (derived > (Number(existing[petId]) || 0)) existing[petId] = derived;
  record.bond = existing;
}
function ownedPet(record: GameRecord, petId: string): boolean {
  if (playtest) return !!companionById(petId);
  const companions = record.companions;
  return Boolean(companionById(petId) && companions && typeof companions === 'object' &&
    Number((companions as Record<string, unknown>)[petId]) >= 1);
}

function petOf(state: ParkState, petId: string): ParkPetState {
  return state.pets[petId] ?? { bond: 0, stamina: BOND_MAX, mood: 60, tired: false };
}

function petName(petId: string): string {
  return companionById(petId)?.name ?? '伙伴';
}

/** 喂养：消耗一份食物，提升亲密度、恢复体力与心情。每日限 FEED_DAILY_LIMIT 次。 */
export function feedPet(petId: string, foodId: string): ParkActionResult & { bond?: number } {
  const record = readGameRecord();
  const state = getParkState();
  if (!canVisitPark(state)) return fail('牧原还没有开放');
  const food = FOODS.find(def => def.id === foodId);
  if (!food) return fail('不知道这种东西');
  if (!ownedPet(record, petId)) return fail('还没有这位伙伴');
  if ((state.food[food.id] ?? 0) <= 0) return fail(`没有${food.name}了，先去牧原补给箱补充吧`);
  if (!parkRemaining(state.daily.feeds, FEED_DAILY_LIMIT)) return fail('今天已经喂得很饱了，明天再来吧');
  const pet = petOf(state, petId);
  state.food[food.id] = (state.food[food.id] ?? 0) - 1;
  if (!playtest) state.daily.feeds += 1;
  pet.bond = clamp01_100(pet.bond + food.bond);
  pet.stamina = clamp01_100(pet.stamina + food.stamina);
  pet.mood = clamp01_100(pet.mood + food.mood);
  state.pets[petId] = pet;
  commit(state, next => syncSharedBond(next, petId, pet.bond));
  return { ok: true, bond: pet.bond, message: `${petName(petId)} 吃掉了${food.name}，亲密度 +${food.bond}` };
}

/** 用回响碎片购买食物（playtest 模式免费）。 */
export function buyFood(foodId: string): ParkActionResult {
  const record = readGameRecord();
  const state = getParkState();
  if (!canVisitPark(state)) return fail('牧原还没有开放');
  const food = FOODS.find(def => def.id === foodId);
  if (!food) return fail('补给箱里没有这种东西');
  const cores = typeof record.cores === 'number' && Number.isFinite(record.cores) ? record.cores : 0;
  if (!playtest && cores < food.cost) return fail(`回响碎片不足（需要 ${food.cost}）`);
  if ((state.food[food.id] ?? 0) >= 9) return fail(`${food.name}已经带够啦`);
  state.food[food.id] = (state.food[food.id] ?? 0) + 1;
  commit(state, next => { if (!playtest) next.cores = cores - food.cost; });
  return { ok: true, message: `购买了${food.name} ×1${playtest ? '' : `（-${food.cost} 回响碎片）`}` };
}

/** 玩耍：消耗体力换心情与亲密度。玩具是常驻道具，不消耗；每日限 PLAY_DAILY_LIMIT 次。 */
export function playWithPet(petId: string, toyId: string): ParkActionResult & { mood?: number } {
  const record = readGameRecord();
  const state = getParkState();
  if (!canVisitPark(state)) return fail('牧原还没有开放');
  const toy = TOYS.find(def => def.id === toyId);
  if (!toy) return fail('没有这件玩具');
  if (!ownedPet(record, petId)) return fail('还没有这位伙伴');
  if (!parkRemaining(state.daily.plays, PLAY_DAILY_LIMIT)) return fail('今天玩得够多了，明天再来吧');
  const pet = petOf(state, petId);
  if (pet.stamina < toy.cost) return fail(`${petName(petId)} 累得跑不动了，先休息一下吧`);
  if (!playtest) state.daily.plays += 1;
  pet.mood = clamp01_100(pet.mood + toy.mood);
  pet.bond = clamp01_100(pet.bond + toy.bond);
  pet.stamina = clamp01_100(pet.stamina - toy.cost);
  state.pets[petId] = pet;
  commit(state, next => syncSharedBond(next, petId, pet.bond));
  return { ok: true, mood: pet.mood, message: `${petName(petId)} 玩了${toy.name}，心情 +${toy.mood}` };
}

/** 休息：回满体力并解除疲乏状态（战斗后使用）。每日限 REST_DAILY_LIMIT 次。 */
export function restPet(petId: string): ParkActionResult {
  const record = readGameRecord();
  const state = getParkState();
  if (!canVisitPark(state)) return fail('牧原还没有开放');
  if (!ownedPet(record, petId)) return fail('还没有这位伙伴');
  if (!parkRemaining(state.daily.rests, REST_DAILY_LIMIT)) return fail('今天休息得够多了');
  const pet = petOf(state, petId);
  if (pet.stamina >= BOND_MAX && !pet.tired) return fail(`${petName(petId)} 现在精神得很好`);
  if (!playtest) state.daily.rests += 1;
  pet.stamina = BOND_MAX;
  pet.tired = false;
  pet.mood = clamp01_100(pet.mood + 3);
  state.pets[petId] = pet;
  commit(state);
  return { ok: true, message: `${petName(petId)} 在宠物窝里睡了个好觉，体力全满` };
}

/** 战斗结束后调用：按损失体力登记疲乏（体力低于 35 会进入 tired 状态）。 */
export function recordBattleWear(petId: string, fatigue: number): void {
  if (!Number.isFinite(fatigue) || fatigue <= 0) return;
  const state = getParkState();
  if (!canVisitPark(state)) return;
  const pet = petOf(state, petId);
  if (pet.stamina >= BOND_MAX && !pet.tired && fatigue < 10) return;
  pet.stamina = clamp01_100(pet.stamina - fatigue);
  if (pet.stamina < 35) pet.tired = true;
  state.pets[petId] = pet;
  commit(state);
}

/** 获得牧原钥匙（任务/商店奖励入口）。 */
export function grantParkKey(): ParkActionResult {
  const state = getParkState();
  if (state.keyHeld) return fail('已经持有牧原钥匙了');
  if (state.unlocked) return fail('牧原已经开放了');
  state.keyHeld = true;
  commit(state);
  return { ok: true, message: '获得了牧原钥匙！' };
}

/** 与游戏读档使用同一组栖地和默契等级。重复合练只计一处。 */
function parkGate(record: GameRecord, state: ParkState): { ready: boolean; hint: string } {
  if (state.unlocked) return { ready: false, hint: '牧原已经开放了' };
  if (state.keyHeld) return { ready: true, hint: '持有牧原钥匙，可以开门了' };
  const visits = record.habitatVisits as Record<string, unknown> | undefined;
  const remaining = WILD_HABITATS.filter(site => !readVisitRank(visits?.[site.id]));
  const completed = WILD_HABITATS.length - remaining.length;
  if (completed >= PARK_VISIT_REQUIRED) return { ready: true, hint: `已完成 ${completed} 处栖地的回访合练，可以打开牧原大门了` };
  const names = remaining.map(site => site.name).join('、');
  return { ready: false, hint: `在 ${PARK_VISIT_REQUIRED} 处不同栖地各完成一次回访合练（${completed}/${PARK_VISIT_REQUIRED}）。可前往${names}。` };
}

export function unlockPark(): ParkActionResult {
  const record = readGameRecord();
  const state = readParkState(record.petPark);
  const gate = parkGate(record, state);
  if (!gate.ready) return fail(gate.hint);
  state.unlocked = true;
  state.keyHeld = false;
  state.food['sweet-berry'] = (state.food['sweet-berry'] ?? 0) + 3;
  commit(state);
  return { ok: true, message: '牧原大门打开了！收到开园礼物：甜浆果 ×3' };
}

export function parkUnlockHint(record: GameRecord = readGameRecord()): string {
  return parkGate(record, readParkState(record.petPark)).hint;
}
/** 亲密度阶段：战斗外展示用。 */
export function bondTier(bond: number): { label: string; next: number | null } {
  if (bond >= 80) return { label: '心有灵犀', next: null };
  if (bond >= 50) return { label: '亲密无间', next: 80 };
  if (bond >= 20) return { label: '渐渐熟悉', next: 50 };
  return { label: '还需磨合', next: 20 };
}

/** 亲密度 → 暴击率加成（0 → 0%，100 → +8%）。战斗系统直接 import 使用。 */
export function bondCritChance(bond: number): number {
  return Math.max(0, Math.min(BOND_MAX, bond)) * 0.0008;
}

/** 便捷入口：读取某伙伴当前的暴击加成。 */
export function critChanceFor(petId: string): number {
  return bondCritChance(getParkState().pets[petId]?.bond ?? 0);
}

// ---------------------------------------------------------------------------
// 接球小游戏（确定性种子逻辑，3D 表现预留接口）
// ---------------------------------------------------------------------------

export const CATCH_THROWS = 6;
export const CATCH_LANES = 3;

export interface CatchThrow { lane: number; swing: number }
export interface CatchRound { seed: number; throws: CatchThrow[] }

/** 与 habitatVisits 相同的 LCG：种子随对局保存，按种子可完整重建题目。 */
export function catchRound(seed: number, count: number = CATCH_THROWS): CatchRound {
  let state = seed >>> 0;
  const draw = (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  const throws: CatchThrow[] = [];
  let last = -1;
  for (let i = 0; i < count; i++) {
    // 避免连续三个同方向，保证读档可玩性。
    const lane = last >= 0 && throws[i - 1].lane === last ? (last + 1 + draw(CATCH_LANES - 1)) % CATCH_LANES : draw(CATCH_LANES);
    last = lane;
    throws.push({ lane, swing: draw(2) ? 1 : -1 });
  }
  return { seed, throws };
}

/** 开始一局接球游戏：占用一次玩耍额度与小游戏次数，返回确定性题目。 */
export function startCatchGame(petId: string): ParkActionResult & { round?: CatchRound } {
  const record = readGameRecord();
  const state = getParkState();
  if (!canVisitPark(state)) return fail('牧原还没有开放');
  if (!ownedPet(record, petId)) return fail('还没有这位伙伴');
  if (state.pendingCatch) return fail('上一局还没结束呢');
  if (!parkRemaining(state.daily.games, CATCH_DAILY_LIMIT)) return fail('今天的接球挑战结束啦');
  if (!parkRemaining(state.daily.plays, PLAY_DAILY_LIMIT)) return fail('今天玩得够多了，明天再来吧');
  const seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  state.pendingCatch = { petId, seed, day: todayKey() };
  if (!playtest) {
    state.daily.plays += 1;
    state.daily.games += 1;
  }
  commit(state);
  return { ok: true, round: catchRound(seed), message: `${petName(petId)} 盯着飞出的玩具，准备接球！` };
}

/** 提交接球选择（每题一个 0..2 的赛道）。奖励回响碎片并涨亲密度。 */
export function finishCatchGame(picks: readonly number[]): ParkActionResult & { hits?: number; reward?: number } {
  const state = getParkState();
  const attempt = state.pendingCatch;
  if (!attempt) return fail('没有进行中的接球游戏');
  if (attempt.day !== todayKey()) {
    state.pendingCatch = null;
    commit(state);
    return fail('这一局已经过期了');
  }
  const round = catchRound(attempt.seed);
  if (picks.length !== round.throws.length ||
      picks.some(pick => !Number.isInteger(pick) || pick < 0 || pick >= CATCH_LANES)) {
    return fail('接球记录不完整');
  }
  const hits = round.throws.reduce((total, throw_, i) => total + (picks[i] === throw_.lane ? 1 : 0), 0);
  const perfect = hits === round.throws.length;
  const reward = hits * 4 + (perfect ? 6 : 0);
  const pet = petOf(state, attempt.petId);
  pet.bond = clamp01_100(pet.bond + 2 + (perfect ? 2 : 0));
  pet.mood = clamp01_100(pet.mood + 4);
  pet.stamina = clamp01_100(pet.stamina - 6);
  state.pets[attempt.petId] = pet;
  state.bestCatch = Math.max(state.bestCatch, hits);
  state.pendingCatch = null;
  commit(state, record => {
    const cores = typeof record.cores === 'number' && Number.isFinite(record.cores) ? record.cores : 0;
    if (!playtest) record.cores = cores + reward;
    syncSharedBond(record, attempt.petId, pet.bond);
  });
  return {
    ok: true, hits, reward,
    message: `接住了 ${hits}/${round.throws.length} 个玩具${perfect ? '，完美！' : '，'}获得 ${reward} 枚回响碎片`,
  };
}

/** 取消进行中的接局（不返还次数）。 */
export function cancelCatchGame(): ParkActionResult {
  const state = getParkState();
  if (!state.pendingCatch) return fail('没有进行中的接球游戏');
  state.pendingCatch = null;
  commit(state);
  return { ok: true, message: '放下了玩具，休息了一会儿' };
}
