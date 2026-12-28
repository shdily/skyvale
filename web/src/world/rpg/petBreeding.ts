import {
  EGG_STEPS, EXPANDED_SPECIES, LEVEL_CAP, MIN_BREED_LEVEL,
  applyEVs, battleExpGain, calcStats, effortYieldFor, expandedSpeciesById,
  expToLevel, levelFromExp, movesOf, natureById, speciesChain, stageOf,
  type EVs, type PetStats,
} from './petStats';
import {
  inheritIVs, makeLCG, randomIVs, readTraits, recordedIVTotal, seedFromString,
  type IVs,
} from './petIV';
import { NATURES } from './petStats';

/**
 * 苍岚之境 · 灵脉共育系统（培育屋 / 栖风牧原配对）。
 *
 * 规则（群岛风格）：
 * - 两只同蛋组（eggGroup）的非传说伙伴可配对，等级 ≥ MIN_BREED_LEVEL。
 * - 子代物种 = 首位亲代（A 位）所在进化链的初始形态。
 * - 子代个体值按项从双亲继承，含小幅突变与「保证项」机制（道具加成）。
 * - 蛋需要 EGG_STEPS 步行走/战斗里程孵化；孵化时按稀有度区间重新掷个体
 *   （继承结果作为保底基准，见 inheritIVs 调用方传参）。
 * - 升级靠战斗经验（沿用累计经验曲线），等级达到进化要求后可进化（保留全部个体/努力）。
 *
 * 纯函数 + 不可变状态：所有函数返回新对象，持久化由调用方负责
 * （建议挂在存档 'game' 记录的 petBreeding 字段，参照 petPark 的做法）。
 */

/** Shared by roster decoding and historical dex recovery. */
export const ROSTER_BOX_CAP = 60;

export interface PetInstance {
  uid: string;
  speciesId: string;
  /** Individual traits survive levelling and evolution. Absent on older saves. */
  shiny?: boolean;
  /** Only present if saved traits were missing, repaired or inherited from repaired data. */
  ivsInferred?: true;
  affection?: number;
  nickname?: string;
  level: number;
  /** 累计经验（升级判据见 expToLevel / levelFromExp）。 */
  exp: number;
  ivs: IVs;
  evs: EVs;
  natureId?: string;
  source: 'wild' | 'egg' | 'gift' | 'evolved';
  createdAt: number;
}

export interface Egg {
  uid: string;
  speciesId: string;
  /** 孵化前的预期个体（继承+突变结果），孵出时即采用。 */
  ivs: IVs;
  ivsInferred?: true;
  parents: [string, string];
  progress: number;
  requiredSteps: number;
  seed: number;
  /** 孵化时随机性格的种子偏移。 */
  natureSeed: number;
}

export interface ActionResult { ok: boolean; message: string }

let uidCounter = 0;
function nextUid(prefix: string, seed: number): string {
  uidCounter = (uidCounter + 1) % 0xffffff;
  return `${prefix}-${seed.toString(36)}-${uidCounter.toString(36)}-${Date.now().toString(36)}`;
}

/* ---------------- 实例构造 ---------------- */

export interface NewPetOptions {
  shiny?: boolean;
  level?: number;
  natureId?: string;
  source?: PetInstance['source'];
  nickname?: string;
  ivs?: IVs;
  ivsInferred?: true;
  exp?: number;
}

// Old saves may contain decimal strings. Never invoke conversion hooks on damaged objects.
function savedNumber(value: unknown, fallback: number): number {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : fallback;
}

/** 创建一只新宠物实例（收服/孵化/赠礼统一入口）。 */
export function newPet(speciesId: string, seed: number, options: NewPetOptions = {}): PetInstance | null {
  const species = expandedSpeciesById(speciesId);
  if (!species) return null;
  const level = Math.max(1, Math.min(LEVEL_CAP, Math.floor(savedNumber(options.level, 5))));
  const traits = options.ivs === undefined && !options.ivsInferred
    ? { ivs: randomIVs(seed >>> 0, species.rarity) }
    : readTraits(options, () => randomIVs(seed >>> 0, species.rarity));
  const natureId = options.natureId
    ?? NATURES[(seed >>> 3) % NATURES.length].id;
  return {
    uid: nextUid('pet', seed >>> 0),
    speciesId,
    ...(options.shiny === true ? { shiny: true } : {}),
    nickname: options.nickname,
    level,
    exp: options.exp ?? expToLevel(level),
    ...traits,
    evs: {},
    natureId,
    source: options.source ?? 'wild',
    createdAt: Date.now(),
  };
}

export function petLabel(pet: PetInstance): string {
  const name = pet.nickname ?? expandedSpeciesById(pet.speciesId)?.name ?? '神秘伙伴';
  return pet.shiny ? `${name} · 异色` : name;
}

export function petStatsOf(pet: PetInstance): PetStats {
  const species = expandedSpeciesById(pet.speciesId);
  if (!species) return { hp: 1, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 };
  return calcStats(species.stats, pet.level, pet.ivs, pet.evs, natureById(pet.natureId));
}

/** 迁移/容错读取 unknown → PetInstance（存档兼容用）。 */
export function readPetInstance(raw: unknown): PetInstance | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.speciesId !== 'string') return null;
  const species = expandedSpeciesById(r.speciesId);
  if (!species) return null;
  const level = Math.max(1, Math.min(LEVEL_CAP, Math.floor(savedNumber(r.level, 1))));
  return {
    uid: typeof r.uid === 'string' ? r.uid : nextUid('pet', seedFromString(String(r.speciesId))),
    speciesId: r.speciesId,
    ...(r.shiny === true ? { shiny: true } : {}),
    ...(typeof r.affection === 'number' && Number.isFinite(r.affection)
      ? { affection: Math.min(100, Math.max(0, Math.floor(r.affection))) } : {}),
    nickname: typeof r.nickname === 'string' && r.nickname ? r.nickname : undefined,
    level,
    exp: Math.max(0, savedNumber(r.exp, expToLevel(level))),
    ...readTraits(r, () => randomIVs(seedFromString(typeof r.uid === 'string' ? r.uid : 'undefined'),
      species.rarity)),
    evs: (r.evs && typeof r.evs === 'object' ? r.evs : undefined) as EVs ?? {},
    natureId: typeof r.natureId === 'string' ? r.natureId : undefined,
    source: r.source === 'egg' || r.source === 'gift' || r.source === 'evolved' ? r.source : 'wild',
    createdAt: savedNumber(r.createdAt, Date.now()),
  };
}

/* ---------------- 配对与蛋 ---------------- */

export interface BreedCheck { ok: boolean; reason: string }

/** 配对判定：同蛋组、非传说、等级达标、非同一只。 */
export function checkBreeding(a: PetInstance, b: PetInstance): BreedCheck {
  const sa = expandedSpeciesById(a.speciesId);
  const sb = expandedSpeciesById(b.speciesId);
  if (!sa || !sb) return { ok: false, reason: '只有御风群岛的原生伙伴才能配对' };
  if (a.uid === b.uid) return { ok: false, reason: '同一只伙伴不能自己陪自己哦' };
  if (sa.rarity === 'legendary' || sb.rarity === 'legendary') {
    return { ok: false, reason: '传说伙伴不为培育屋所动' };
  }
  if (sa.eggGroup !== sb.eggGroup) {
    return { ok: false, reason: `${sa.name} 与 ${sb.name} 的蛋组不同，彼此没有感觉` };
  }
  if (a.level < MIN_BREED_LEVEL || b.level < MIN_BREED_LEVEL) {
    return { ok: false, reason: `双方都需要达到 ${MIN_BREED_LEVEL} 级才愿意筑巢` };
  }
  return { ok: true, reason: `${petLabel(a)} 与 ${petLabel(b)} 情投意合` };
}

export interface CreateEggResult extends ActionResult { egg?: Egg }

/**
 * 配对产蛋。
 * @param seed 确定性种子（同一对亲代 + 同一种子 → 同一只子代）。
 * @param guarantee 保证满继承的个体项数（力量护符类道具，0–6）。
 */
export function createEgg(a: PetInstance, b: PetInstance, seed?: number, guarantee = 0): CreateEggResult {
  const check = checkBreeding(a, b);
  if (!check.ok) return { ok: false, message: check.reason };
  const useSeed = (seed ?? (Date.now() ^ Math.floor(Math.random() * 0xffffffff))) >>> 0;
  const baseSpecies = speciesChain(a.speciesId)[0];
  const ivs = inheritIVs(a.ivs, b.ivs, useSeed, guarantee);
  const egg: Egg = {
    uid: nextUid('egg', useSeed),
    speciesId: baseSpecies,
    ivs,
    ...(recordedIVTotal(a) === undefined || recordedIVTotal(b) === undefined ? { ivsInferred: true as const } : {}),
    parents: [a.uid, b.uid],
    progress: 0,
    requiredSteps: EGG_STEPS,
    seed: useSeed,
    natureSeed: (useSeed ^ 0x5eed) >>> 0,
  };
  const name = expandedSpeciesById(baseSpecies)?.name ?? '神秘伙伴';
  return { ok: true, egg, message: `培育屋的暖箱里出现了一枚蛋，里面似乎住着${name}的幼体` };
}

export interface HatchResult { hatched: PetInstance | null; message: string }

/** 增加蛋的里程（行走/战斗胜利累加）。达标即孵化。 */
export function addEggProgress(egg: Egg, steps: number): { egg: Egg; hatched: PetInstance | null; message: string } {
  const progress = Math.min(egg.requiredSteps, egg.progress + Math.max(0, Math.floor(steps)));
  const next: Egg = { ...egg, progress };
  if (progress < egg.requiredSteps) {
    const left = egg.requiredSteps - progress;
    return { egg: next, hatched: null, message: `蛋轻轻晃了晃，还要走 ${left} 步` };
  }
  const hatched = newPet(egg.speciesId, egg.seed, {
    level: 5,
    source: 'egg',
    ...readTraits(egg),
    natureId: NATURES[egg.natureSeed % NATURES.length].id,
  });
  return {
    egg: next,
    hatched,
    message: hatched
      ? `蛋壳裂开了！${petLabel(hatched)} 来到了御风群岛（Lv.5）`
      : '蛋壳里空空的……这枚蛋没能孵化',
  };
}

/** 蛋的剩余里程与进度文案（UI 用）。 */
export function eggStatus(egg: Egg): { left: number; percent: number; label: string } {
  const left = Math.max(0, egg.requiredSteps - egg.progress);
  const percent = egg.requiredSteps > 0 ? Math.round(100 * egg.progress / egg.requiredSteps) : 100;
  const name = expandedSpeciesById(egg.speciesId)?.name ?? '未知';
  return { left, percent, label: `${name}的蛋 · 孵化进度 ${percent}%` };
}

/* ---------------- 成长：经验 / 努力 / 升级 ---------------- */

export interface LevelUpResult { pet: PetInstance; levelsGained: number; messages: string[] }

/** 增加经验并重算等级（可连升多级）。 */
export function gainExp(pet: PetInstance, amount: number): LevelUpResult {
  const messages: string[] = [];
  // Some early saves contain a level but only the XP earned within that level.
  const baseline = expToLevel(pet.level);
  const exp = Math.max(baseline, Number.isFinite(pet.exp) ? pet.exp : 0)
    + (Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0);
  const newLevel = Math.max(pet.level, Math.min(LEVEL_CAP, levelFromExp(exp)));
  const levelsGained = newLevel - pet.level;
  const next: PetInstance = { ...pet, exp, level: newLevel };
  if (levelsGained > 0) {
    messages.push(`${petLabel(pet)} 升到了 Lv.${newLevel}！`);
    const evo = evolutionOpportunity(next);
    if (evo.ok) messages.push(evo.message);
  }
  return { pet: next, levelsGained, messages };
}

export interface BattleReward {
  pet: PetInstance;
  expGain: number;
  evGain: EVs;
  messages: string[];
}

/**
 * 战斗胜利结算：获得经验 + 按被击破物种的种族倾向获得努力值，
 * 并处理升级。失败方不损失个体/努力（只扣战斗内 HP，由战斗系统负责）。
 */
export function applyBattleVictory(pet: PetInstance, defeatedSpeciesId: string, defeatedLevel = 1): BattleReward {
  const species = expandedSpeciesById(defeatedSpeciesId);
  const dex = species?.dex ?? 14;
  const expGain = battleExpGain(dex, defeatedLevel);
  const evGain = effortYieldFor(defeatedSpeciesId);
  const leveled = gainExp(pet, expGain);
  const next: PetInstance = {
    ...leveled.pet, evs: applyEVs(leveled.pet.evs, evGain),
    affection: Math.min(100, (pet.affection ?? 0) + 1),
  };
  const evText = Object.entries(evGain)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}+${v}`)
    .join(' ');
  return {
    pet: next,
    expGain,
    evGain,
    messages: [...leveled.messages, `获得 ${expGain} 点经验${evText ? `，努力值 ${evText}` : ''}`],
  };
}

/* ---------------- 等级进化 ---------------- */

export interface EvolutionCheckResult extends ActionResult { to?: string }

/** 当前是否满足等级进化条件（道具进化需调用方传入库存）。 */
export function evolutionOpportunity(pet: PetInstance, inventory?: Readonly<Record<string, number>>): EvolutionCheckResult {
  const species = expandedSpeciesById(pet.speciesId);
  if (!species?.evolvesTo || species.evolveLevel == null) {
    return { ok: false, message: '它已经是最终形态了' };
  }
  const to = expandedSpeciesById(species.evolvesTo);
  if (pet.level < species.evolveLevel) {
    return { ok: false, message: `等级还不足（需 Lv.${species.evolveLevel}）` };
  }
  if (species.evolveItem && (inventory?.[species.evolveItem] ?? 0) < 1) {
    return { ok: false, message: '还需要对应的进化道具' };
  }
  return { ok: true, to: species.evolvesTo, message: `${petLabel(pet)} 可以进化为「${to?.name ?? '？'}」了！` };
}

export interface EvolveResult extends ActionResult { pet?: PetInstance }

/** 执行进化：形态变更但保留等级/经验/个体/努力/性格。 */
export function evolvePet(pet: PetInstance, inventory?: Readonly<Record<string, number>>): EvolveResult {
  const check = evolutionOpportunity(pet, inventory);
  if (!check.ok || !check.to) return { ok: false, message: check.message };
  const from = expandedSpeciesById(pet.speciesId);
  const to = expandedSpeciesById(check.to);
  if (!from || !to) return { ok: false, message: '进化之路模糊不清' };
  return {
    ok: true,
    pet: { ...pet, speciesId: to.id, source: 'evolved', nickname: undefined },
    message: `进化成功！${from.name} → ${to.name}`,
  };
}

/* ---------------- 培育屋状态容器（供 UI/存档） ---------------- */

export interface DaycareState {
  /** A 位（决定子代形态）。 */
  parentA?: PetInstance;
  parentB?: PetInstance;
  egg?: Egg;
  /** 已孵出的子代队列。 */
  hatched: PetInstance[];
  /** 累计孵化数（成就用）。 */
  totalHatched: number;
}

export function emptyDaycare(): DaycareState {
  return { hatched: [], totalHatched: 0 };
}

/** 迁移/容错读取培育屋状态。 */
export function readDaycare(raw: unknown): DaycareState {
  const state = emptyDaycare();
  if (!raw || typeof raw !== 'object') return state;
  const r = raw as Record<string, unknown>;
  state.parentA = readPetInstance(r.parentA) ?? undefined;
  state.parentB = readPetInstance(r.parentB) ?? undefined;
  if (r.egg && typeof r.egg === 'object') {
    const e = r.egg as Record<string, unknown>;
    const parents = Array.isArray(e.parents) ? e.parents : [];
    const egg: Egg = {
      uid: typeof e.uid === 'string' ? e.uid : nextUid('egg', 1),
      speciesId: typeof e.speciesId === 'string' ? e.speciesId : '',
      ...readTraits(e, () => randomIVs(1, 'common')),
      parents: [typeof parents[0] === 'string' ? parents[0] : '', typeof parents[1] === 'string' ? parents[1] : ''],
      progress: Math.max(0, savedNumber(e.progress, 0)),
      requiredSteps: Math.max(1, savedNumber(e.requiredSteps, EGG_STEPS) || EGG_STEPS),
      seed: savedNumber(e.seed, 1) >>> 0,
      natureSeed: savedNumber(e.natureSeed, 7) >>> 0,
    };
    if (expandedSpeciesById(egg.speciesId)) state.egg = egg;
  }
  if (Array.isArray(r.hatched)) {
    state.hatched = r.hatched.map(readPetInstance).filter(Boolean) as PetInstance[];
  }
  state.totalHatched = Math.max(0, savedNumber(r.totalHatched, 0));
  return state;
}

/** 图鉴辅助：全部可繁殖物种（非传说）按蛋组归类。 */
export function breedableByGroup(): Record<string, readonly string[]> {
  const groups: Record<string, string[]> = {};
  for (const s of EXPANDED_SPECIES) {
    if (s.rarity === 'legendary') continue;
    (groups[s.eggGroup] ??= []).push(s.id);
  }
  return groups;
}

export { makeLCG, seedFromString, movesOf, stageOf };