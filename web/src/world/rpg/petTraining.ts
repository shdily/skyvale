import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { applyEVs, EV_MAX_PER_STAT, expToLevel, STAT_LABELS, type EVs, type StatKey } from './petStats';
import { gainExp, petLabel, type PetInstance } from './petBreeding';
import { makeLCG, seedFromString } from './petIV';
import { reportQuestProgress } from './petQuest';

/**
 * 苍岚之境 · 灵能研习系统（PetTraining）—— 针对单项能力的特训。
 *
 * 规则：
 * - 六种训练项目对应六维能力（力量/敏捷/智力/体质/守御/意念）。
 * - 每次特训消耗训练体力（TRAIN_STAMINA_MAX），体力每日恢复满值。
 * - 特训提升对应项努力值（与 petStats.applyEVs 共用单项及总量上限）并给予经验。
 * - 每日特训次数有限（TRAIN_DAILY_LIMIT），防止无脑刷。
 *
 * 对象是 petBreeding.PetInstance（uid 标识，扩展物种体系）；
 * 公园亲密度体系（companion id）不受本模块影响。
 *
 * 持久化挂在存档 'game' 记录的 petTraining 字段；PetInstance 本体
 * 的保存仍由调用方负责（trainPet 返回更新后的实例）。
 */

export const TRAIN_STAMINA_MAX = 100;
export const TRAIN_DAILY_LIMIT = 4;

export interface TrainingDef {
  id: string;
  name: string;
  stat: StatKey;
  /** 每次特训获得的努力值。 */
  evGain: number;
  /** 每次特训获得的经验。 */
  expGain: number;
  /** 消耗的训练体力。 */
  staminaCost: number;
  /** 开放等级。 */
  minLevel: number;
  desc: string;
}

/** 六个训练项目：与六维一一对应。 */
export const TRAININGS: readonly TrainingDef[] = [
  { id: 'strength', name: '力量训练', stat: 'atk', evGain: 4, expGain: 30, staminaCost: 25, minLevel: 5, desc: '负重折返跑，锻炼出拳的力道' },
  { id: 'agility', name: '敏捷训练', stat: 'spe', evGain: 4, expGain: 30, staminaCost: 25, minLevel: 5, desc: '梅花桩折返，练就一个快字' },
  { id: 'intellect', name: '智力训练', stat: 'spa', evGain: 4, expGain: 34, staminaCost: 30, minLevel: 8, desc: '追逐风铃的回音，凝聚灵能' },
  { id: 'vitality', name: '体质训练', stat: 'hp', evGain: 4, expGain: 34, staminaCost: 30, minLevel: 8, desc: '长跑与耐力，磐石般的体魄' },
  { id: 'guard', name: '守御训练', stat: 'def', evGain: 4, expGain: 30, staminaCost: 25, minLevel: 5, desc: '顶风站桩，练就一个稳字' },
  { id: 'focus', name: '意念训练', stat: 'spd', evGain: 4, expGain: 30, staminaCost: 25, minLevel: 5, desc: '静心凝神，特防固若金汤' },
];

export function trainingById(id: string): TrainingDef | undefined {
  return TRAININGS.find((def) => def.id === id);
}

/* ---------------- 训练元数据（每只实例一份） ---------------- */

export interface TrainingMeta {
  /** 剩余训练体力。 */
  stamina: number;
  /** 体力/次数计数的归属日（YYYY-MM-DD）。 */
  day: string;
  /** 当日已训次数。 */
  dayCount: number;
  /** 累计特训次数（日记/成就用）。 */
  totalSessions: number;
}

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function emptyTrainingMeta(): TrainingMeta {
  return { stamina: TRAIN_STAMINA_MAX, day: todayKey(), dayCount: 0, totalSessions: 0 };
}

/** 纯函数：跨日重置（新的一天体力回满、次数清零）。 */
export function refreshMeta(meta: TrainingMeta): TrainingMeta {
  const today = todayKey();
  if (meta.day === today) return meta;
  return { stamina: TRAIN_STAMINA_MAX, day: today, dayCount: 0, totalSessions: meta.totalSessions };
}

const intAt = (raw: unknown, fallback: number, max: number): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? Math.min(max, raw) : fallback;

/** 迁移/容错读取单只实例的训练元数据。 */
export function readTrainingMeta(raw: unknown): TrainingMeta {
  const meta = emptyTrainingMeta();
  if (!raw || typeof raw !== 'object') return meta;
  const source = raw as Record<string, unknown>;
  meta.stamina = intAt(source.stamina, TRAIN_STAMINA_MAX, TRAIN_STAMINA_MAX);
  meta.day = typeof source.day === 'string' ? source.day : meta.day;
  meta.dayCount = intAt(source.dayCount, 0, TRAIN_DAILY_LIMIT);
  meta.totalSessions = intAt(source.totalSessions, 0, 99999);
  return refreshMeta(meta);
}

/* ---------------- 持久化容器 ---------------- */

export interface TrainingState {
  metas: Record<string, TrainingMeta>;
}

export function emptyTrainingState(): TrainingState {
  return { metas: {} };
}

export function readTrainingState(raw: unknown): TrainingState {
  const state = emptyTrainingState();
  if (!raw || typeof raw !== 'object') return state;
  const source = raw as Record<string, unknown>;
  if (source.metas && typeof source.metas === 'object') {
    for (const [uid, value] of Object.entries(source.metas as Record<string, unknown>)) {
      state.metas[uid] = readTrainingMeta(value);
    }
  }
  return state;
}

function readGameRecord(): Record<string, unknown> {
  const raw = readSaveRecord('game');
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export function getTrainingMeta(uid: string): TrainingMeta {
  const state = readTrainingState(readGameRecord().petTraining);
  return state.metas[uid] ?? emptyTrainingMeta();
}

function saveMeta(uid: string, meta: TrainingMeta): void {
  const state = readTrainingState(readGameRecord().petTraining);
  state.metas[uid] = meta;
  const record = readGameRecord();
  record.petTraining = state;
  writeSaveRecord('game', record);
}

/* ---------------- 训练执行 ---------------- */

export type TrainingCheck =
  | { ok: false; reason: string }
  | { ok: true; reason: ''; gain: number; evs: EVs };

/** 纯函数：能否开始这次特训（等级/体力/次数）。 */
export function canTrain(pet: PetInstance, def: TrainingDef, meta: TrainingMeta): TrainingCheck {
  if (pet.level < def.minLevel) return { ok: false, reason: `需 Lv.${def.minLevel}` };
  if (meta.dayCount >= TRAIN_DAILY_LIMIT) return { ok: false, reason: '今日次数已用完' };
  if (meta.stamina < def.staminaCost) return { ok: false, reason: `需 ${def.staminaCost} 体力` };
  const current = pet.evs[def.stat] ?? 0;
  if (current >= EV_MAX_PER_STAT) return { ok: false, reason: `${STAT_LABELS[def.stat]}努力值已满` };
  const evs = applyEVs(pet.evs, { [def.stat]: def.evGain });
  const gain = (evs[def.stat] ?? 0) - current;
  if (gain <= 0) return { ok: false, reason: '努力值总和已满' };
  return { ok: true, reason: '', gain, evs };
}

export interface TrainingOutcome {
  ok: boolean;
  message: string;
  /** 训练成功时返回更新后的实例（调用方负责保存）。 */
  pet?: PetInstance;
  evGain?: EVs;
  meta?: TrainingMeta;
  expGain?: number;
}

/** Five-note relay. Every next chime is different and the pattern survives a panel reopen. */
export function trainingChimes(uid: string, trainingId: string, meta: TrainingMeta): readonly number[] {
  const draw = makeLCG(seedFromString([uid, trainingId, meta.day, meta.totalSessions].join('|')));
  const pattern = [draw(3)];
  while (pattern.length < 5) pattern.push((pattern[pattern.length - 1] + 1 + draw(2)) % 3);
  return pattern;
}

export function chimeProgress(pattern: readonly number[], taps: readonly number[]) {
  let hits = 0;
  for (const key of taps) {
    if (hits === pattern.length || !Number.isInteger(key) || key < 0 || key > 2) {
      return { hits, misses: taps.length - hits, complete: false };
    }
    if (key === pattern[hits]) hits++;
  }
  return { hits, misses: taps.length - hits, complete: hits === pattern.length };
}

/**
 * 执行一次特训：扣体力、加努力值与经验、记次数。
 * 努力值/经验上限由 applyEVs 与 gainExp 保证；失败时原样返回。
 */
export function resolveTraining(pet: PetInstance, trainingId: string, meta: TrainingMeta,
  taps?: readonly number[]): TrainingOutcome {
  const def = trainingById(trainingId);
  if (!def) return { ok: false, message: '没有这项训练' };
  const check = canTrain(pet, def, meta);
  if (!check.ok) return { ok: false, message: check.reason };
  let bonus = 0;
  let praise = '';
  if (taps) {
    const pattern = trainingChimes(pet.uid, trainingId, meta);
    const { complete, misses } = chimeProgress(pattern, taps);
    if (!complete || misses > 3) {
      return { ok: false, message: '风铃接力还没完成，体力和次数都保留了。' };
    }
    // An unbroken run grants a larger share of the next level; every completed relay earns a bonus.
    const step = expToLevel(pet.level + 1) - expToLevel(pet.level);
    bonus = Math.max(0, Math.round(step * (misses === 0 ? .16 : .08)));
    praise = misses === 0 ? '五连响！' : '接力成功！';
  }
  const nextMeta: TrainingMeta = {
    stamina: Math.max(0, meta.stamina - def.staminaCost),
    day: meta.day,
    dayCount: meta.dayCount + 1,
    totalSessions: meta.totalSessions + 1,
  };
  const expGain = def.expGain + bonus;
  const leveled = gainExp(pet, expGain);
  const nextPet: PetInstance = { ...leveled.pet, evs: check.evs };

  return {
    ok: true,
    pet: nextPet,
    expGain,
    evGain: { [def.stat]: check.gain },
    meta: nextMeta,
    message: `${praise}${petLabel(pet)} 完成了${def.name}！${STAT_LABELS[def.stat]}努力 +${check.gain}，经验 +${expGain}`
      + (bonus ? `（接力奖励 +${bonus}）` : '') + leveled.messages.join(' '),
  };
}

/** Compatibility entry for standalone training clients that persist the returned pet themselves. */
export function trainPet(pet: PetInstance, trainingId: string, taps?: readonly number[]): TrainingOutcome {
  const outcome = resolveTraining(pet, trainingId, getTrainingMeta(pet.uid), taps);
  if (outcome.ok && outcome.meta) {
    saveMeta(pet.uid, outcome.meta);
    reportQuestProgress('train', 1);
  }
  return outcome;
}
