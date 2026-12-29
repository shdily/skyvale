import { EVOLUTION_ITEMS, EXPANDED_SPECIES, expandedSpeciesById, movesOf, type MoveDef } from './petStats';

/**
 * 苍岚之境 · 进化数据配置层。
 *
 * 数据来源（两路合并，均为只读）：
 * 1. 物种表派生：petSpeciesExpanded.json 的 evolvesTo / evolveLevel / evolveItem
 *    字段自动派生为「等级进化」「道具进化」规则——与繁殖系统 evolvePet 的行为一致。
 * 2. 扩展分支表 EXTRA_EVOLUTION_RULES：道具/亲密/时间/地点/交易等进化路线，
 *    让同一只伙伴可能存在多条进化分支（多分支进化的数据基础）。
 *
 * 本模块是纯数据 + 纯查询函数，不依赖 React、不读写存档。
 */

/* ---------------- 条件类型定义 ---------------- */

/** 进化条件种类：等级 / 道具 / 亲密度 / 时间 / 地点 / 交易。 */
export type EvolutionConditionKind =
  | 'level'
  | 'item'
  | 'affection'
  | 'time'
  | 'location'
  | 'trade';

/**
 * 进化条件（可辨识联合）。
 * 一条进化规则可携带多个条件，全部满足才可进化（AND 语义）。
 * 新增条件种类时：在此追加成员 + 在 evolutionConditions.ts 注册检查器即可。
 */
export type EvolutionCondition =
  | { kind: 'level'; minLevel: number }
  | { kind: 'item'; itemId: string; count: number }
  | { kind: 'affection'; minAffection: number }
  | { kind: 'time'; fromHour: number; toHour: number; slot?: 'night' }
  | { kind: 'location'; locationId: string }
  | { kind: 'trade'; itemId: string; count: number };

export const CONDITION_KIND_LABELS: Readonly<Record<EvolutionConditionKind, string>> = {
  level: '等级',
  item: '道具',
  affection: '亲密度',
  time: '时间',
  location: '地点',
  trade: '交换',
};

/** 进化奖励：进化后获得的经验加成 / 额外技能 / 说明文案。 */
export interface EvolutionReward {
  /** 进化后额外学会的招式 id（需存在于招式表，非法 id 会被忽略）。 */
  learnMoves?: readonly string[];
  /** 进化瞬间获得的经验加成。 */
  expBonus?: number;
  /** 图鉴/确认页展示用说明。 */
  note?: string;
}

/** 单条进化规则：from 物种 → to 物种，附带条件与奖励。 */
export interface EvolutionRule {
  id: string;
  /** 源物种 id。 */
  from: string;
  /** 目标物种 id。 */
  to: string;
  /** 全部条件（AND）。 */
  conditions: readonly EvolutionCondition[];
  reward?: EvolutionReward;
  /** 排序权重（小者优先，作为默认推荐分支）。 */
  priority: number;
  /** 中文路线说明。 */
  description: string;
  /** species = 物种表派生；extra = 扩展分支配置。 */
  origin: 'species' | 'extra';
}

/* ---------------- 条件文案 ---------------- */

function itemLabel(itemId: string): string {
  return EVOLUTION_ITEMS[itemId] ?? itemId;
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/** 条件的中文描述（UI 清单用）。 */
export function describeCondition(condition: EvolutionCondition): string {
  switch (condition.kind) {
    case 'level':
      return `等级达到 Lv.${condition.minLevel}`;
    case 'item':
      return `携带进化道具「${itemLabel(condition.itemId)}」×${condition.count}`;
    case 'affection':
      return `亲密度达到 ${condition.minAffection}`;
    case 'time':
      if (condition.slot === 'night') return '将旅途时段切换至「黑夜」';
      return `在 ${hourLabel(condition.fromHour)}–${hourLabel(condition.toHour)} 之间进化`;
    case 'location':
      return `在「${locationLabel(condition.locationId)}」进化`;
    case 'trade':
      return `向蓝靛交付「${itemLabel(condition.itemId)}」×${condition.count}`;
    default: {
      const exhaustive: never = condition;
      return exhaustive;
    }
  }
}

/** 地点 id → 中文名（未收录时回落为原 id，与 newRegions.json 对齐）。 */
const LOCATION_LABELS: Readonly<Record<string, string>> = {
  'secret-forest': '幽篁秘林',
  'ruins-desert': '砾金古漠',
  'frostfield': '霜穹雪原',
};

export function locationLabel(locationId: string): string {
  return LOCATION_LABELS[locationId] ?? locationId;
}

/* ---------------- 物种表派生规则 ---------------- */

/** 由物种表 evolvesTo/evolveLevel/evolveItem 派生的默认进化规则。 */
function deriveSpeciesRules(): EvolutionRule[] {
  const rules: EvolutionRule[] = [];
  for (const species of EXPANDED_SPECIES) {
    if (!species.evolvesTo) continue;
    const to = expandedSpeciesById(species.evolvesTo);
    if (!to) continue;
    const conditions: EvolutionCondition[] = [];
    if (species.evolveLevel != null) {
      conditions.push({ kind: 'level', minLevel: species.evolveLevel });
    }
    if (species.evolveItem) {
      conditions.push({ kind: 'item', itemId: species.evolveItem, count: 1 });
    }
    if (conditions.length === 0) continue;
    const parts: string[] = [];
    if (species.evolveLevel != null) parts.push(`Lv.${species.evolveLevel}`);
    if (species.evolveItem) parts.push(`使用「${itemLabel(species.evolveItem)}」`);
    rules.push({
      id: `evo-${species.id}-${species.evolvesTo}`,
      from: species.id,
      to: species.evolvesTo,
      conditions,
      priority: 100,
      description: parts.join(' 且 '),
      origin: 'species',
    });
  }
  return rules;
}

/* ---------------- 扩展分支规则 ---------------- */

/**
 * 扩展进化分支（手工配置）。
 *
 * 设计说明：
 * - meta.items 中的三件进化道具（苍穹之羽/海神之泪/化龙鳞）在此启用为
 *   「提前进化」通道：无需等待等级，携带道具即可跨越等级要求。
 * - 其余规则演示亲密度/时间/地点/交易四类条件的实战配置；
 *   新增分支只需向本表追加条目（可指向物种表中任意存在的物种 id）。
 */
const EXTRA_EVOLUTION_RULES: readonly EvolutionRule[] = [
  {
    id: 'evo-item-sky-plume',
    from: 'gale-falcon',
    to: 'azure-plume',
    conditions: [{ kind: 'item', itemId: 'sky-plume', count: 1 }],
    reward: { expBonus: 120, note: '苍羽引路，顿悟经验 +120' },
    priority: 40,
    description: '携带「苍穹之羽」提前进化',
    origin: 'extra',
  },
  {
    id: 'evo-item-sea-tear',
    from: 'wave-toad',
    to: 'abyss-toad',
    conditions: [{ kind: 'item', itemId: 'sea-tear', count: 1 }],
    reward: { expBonus: 120, note: '海泪浸润，顿悟经验 +120' },
    priority: 40,
    description: '携带「海神之泪」提前进化',
    origin: 'extra',
  },
  {
    id: 'evo-item-dragon-scale',
    from: 'brocade-carp',
    to: 'dragon-carp',
    conditions: [{ kind: 'item', itemId: 'dragon-scale', count: 1 }],
    reward: { expBonus: 150, note: '龙鳞加身，顿悟经验 +150' },
    priority: 40,
    description: '携带「化龙鳞」提前进化',
    origin: 'extra',
  },
  {
    id: 'evo-affection-chime-bud',
    from: 'chime-bud',
    to: 'lily-sprite',
    conditions: [{ kind: 'affection', minAffection: 80 }],
    reward: { note: '心意相通，无需等级即可进化' },
    priority: 60,
    description: '亲密度 ≥ 80 时结伴进化',
    origin: 'extra',
  },
  {
    id: 'evo-time-night-fox',
    from: 'mist-fox',
    to: 'cloud-fox',
    conditions: [{ kind: 'time', fromHour: 20, toHour: 4, slot: 'night' }],
    reward: { note: '月光滋养的夜之进化' },
    priority: 60,
    description: '在黑夜中沐浴月光进化',
    origin: 'extra',
  },
  {
    id: 'evo-location-moss-golem',
    from: 'moss-golem',
    to: 'moss-idol',
    conditions: [{ kind: 'location', locationId: 'secret-forest' }],
    reward: { note: '秘境灵脉共鸣进化' },
    priority: 60,
    description: '前往银叶林海的白鹿跃台，在「幽篁秘林」落地进化',
    origin: 'extra',
  },
  {
    id: 'evo-trade-jelly-mini',
    from: 'jelly-mini',
    to: 'mirage-jelly',
    conditions: [{ kind: 'trade', itemId: 'sea-tear', count: 1 }],
    reward: { note: '以海神之泪为信物的交换进化' },
    priority: 50,
    description: '归帆集 · 溪桥染坊，向蓝靛交换进化信物',
    origin: 'extra',
  },
];

/* ---------------- 查询接口 ---------------- */

const speciesRules: readonly EvolutionRule[] = deriveSpeciesRules();
const allRules: readonly EvolutionRule[] = [...speciesRules, ...EXTRA_EVOLUTION_RULES];
const rulesByFrom = new Map<string, EvolutionRule[]>();
const ruleById = new Map<string, EvolutionRule>(allRules.map((rule) => [rule.id, rule]));

for (const rule of allRules) {
  const list = rulesByFrom.get(rule.from) ?? [];
  list.push(rule);
  rulesByFrom.set(rule.from, list);
}

/** 某物种的全部进化分支（按 priority 升序，首条为默认推荐）。 */
export function getRulesFor(speciesId: string): readonly EvolutionRule[] {
  return (rulesByFrom.get(speciesId) ?? []).slice().sort((a, b) => a.priority - b.priority);
}

/** 按 id 取规则；不存在返回 undefined。 */
export function getRuleById(ruleId: string): EvolutionRule | undefined {
  return ruleById.get(ruleId);
}

/** 全部进化规则（图鉴「进化路线」总览用）。 */
export function getAllRules(): readonly EvolutionRule[] {
  return allRules;
}

/** 某物种可进化的目标形态 id（去重，保序）。 */
export function getBranchTargets(speciesId: string): readonly string[] {
  const targets: string[] = [];
  for (const rule of getRulesFor(speciesId)) {
    if (!targets.includes(rule.to)) targets.push(rule.to);
  }
  return targets;
}

/** 该物种是否为最终形态（无任何进化分支）。 */
export function isFinalForm(speciesId: string): boolean {
  return getRulesFor(speciesId).length === 0;
}

/* ---------------- 招式奖励辅助 ---------------- */

const moveRegistryCache = new Map<string, string[]>();

/** 进化后新学会的招式（目标物种招式 − 源物种已有招式，按 id 去重）。 */
export function newlyLearnedMoves(fromSpeciesId: string, toSpeciesId: string): MoveDef[] {
  const oldIds = new Set(movesOf(fromSpeciesId).map((move) => move.id));
  return movesOf(toSpeciesId).filter((move) => !oldIds.has(move.id));
}

/** 某物种招式 id 列表（带缓存；供奖励技能合法性校验与 UI 展示）。 */
export function knownMoveIds(speciesId: string): readonly string[] {
  const cached = moveRegistryCache.get(speciesId);
  if (cached) return cached;
  const list = movesOf(speciesId).map(m => m.id);
  moveRegistryCache.set(speciesId, list);
  return list;
}
