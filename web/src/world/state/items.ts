/**
 * 道具定义与背包纯函数（苍岚之境 · 道具系统）。
 *
 * 本模块保持零游戏状态依赖：目录、效果判别联合、背包纯运算、
 * 战斗使用裁决（resolveItemUse）全部可单测。持久化读写见 inventory.ts。
 * 货币统一为回响碎片（cores），价格表见 shopContent.json。
 */

/** 异常状态：中毒 / 冰冻 / 混乱（战斗系统接入后由战斗侧维护实例状态）。 */
export type StatusId = 'poison' | 'freeze' | 'confusion';

export const STATUS_LABELS: Record<StatusId, string> = {
  poison: '中毒',
  freeze: '冰冻',
  confusion: '混乱',
};

/** 道具大类（UI 分组用）。 */
export type ItemType = 'heal' | 'cure' | 'capture' | 'boost' | 'evolution';

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  heal: '回复',
  cure: '状态解除',
  capture: '收服',
  boost: '强化',
  evolution: '进化',
};

/** 道具效果判别联合；战斗/收服/进化系统按 kind 分派。 */
export type ItemEffect =
  /** 按最大体力比例回复（初级/高级回复露）。 */
  | { kind: 'heal'; ratio: number }
  /** 全恢复并解除所有异常（全复灵露）。 */
  | { kind: 'revive-full' }
  /** 解除异常；'all' 为全解，否则按列表单解。 */
  | { kind: 'cleanse'; statuses: readonly StatusId[] | 'all' }
  /** 收服铃铛/印记：tier 决定适用对象，rateBonus 为收服率加成。 */
  | { kind: 'capture'; tier: 'normal' | 'strong' | 'boss'; rateBonus: number }
  /** 临时强化：倍率作用于攻击或防御，持续 turns 个回合。 */
  | { kind: 'boost'; stat: 'attack' | 'defense'; multiplier: number; turns: number }
  /** 经验星尘：增加训练值（训练经济接入点，由训练系统兑现）。 */
  | { kind: 'training'; amount: number }
  /** 进化纹路：对应元素（风/潮/岩）的进化耗材。 */
  | { kind: 'evolution'; element: '风' | '潮' | '岩' };

export interface ItemDef {
  readonly name: string;
  readonly desc: string;
  readonly type: ItemType;
  /** 回响碎片售价；0 表示不出售（仅奖励掉落）。 */
  readonly price: number;
  readonly effect: ItemEffect;
  /** 是否可在战斗中使用（占用宠物一次行动）。 */
  readonly battleUsable: boolean;
}

/**
 * 道具目录。id 即键名；新增道具只需在此追加一行。
 */
const CATALOG = {
  'heal-low': {
    name: '初级回复露', desc: '凝聚晨岚的回复露，回复 30% 体力。',
    type: 'heal', price: 15, battleUsable: true, effect: { kind: 'heal', ratio: 0.3 },
  },
  'heal-high': {
    name: '高级回复露', desc: '深层回响熬制的回复露，回复 80% 体力。',
    type: 'heal', price: 40, battleUsable: true, effect: { kind: 'heal', ratio: 0.8 },
  },
  'heal-full': {
    name: '全复灵露', desc: '完全回复体力并解除所有异常状态。',
    type: 'heal', price: 90, battleUsable: true, effect: { kind: 'revive-full' },
  },
  'cleanse-all': {
    name: '清心露', desc: '澄澈心泉，解除目标所有异常状态。',
    type: 'cure', price: 30, battleUsable: true, effect: { kind: 'cleanse', statuses: 'all' },
  },
  'cure-poison': {
    name: '解毒散', desc: '苔灯配制的散剂，解除中毒。',
    type: 'cure', price: 12, battleUsable: true, effect: { kind: 'cleanse', statuses: ['poison'] as readonly StatusId[] },
  },
  'cure-freeze': {
    name: '解冻灵', desc: '暖雾之灵，解除冰冻。',
    type: 'cure', price: 12, battleUsable: true, effect: { kind: 'cleanse', statuses: ['freeze'] as readonly StatusId[] },
  },
  'cure-confusion': {
    name: '清神香', desc: '安神香烟，解除混乱。',
    type: 'cure', price: 12, battleUsable: true, effect: { kind: 'cleanse', statuses: ['confusion'] as readonly StatusId[] },
  },
  'bell-resonance': {
    name: '共鸣铃铛', desc: '与野生伙伴共鸣的铃铛，用于普通收服。',
    type: 'capture', price: 25, battleUsable: false, effect: { kind: 'capture', tier: 'normal', rateBonus: 0 },
  },
  'bell-strong': {
    name: '强效铃铛', desc: '强化共鸣频率，显著提高收服成功率。',
    type: 'capture', price: 60, battleUsable: false, effect: { kind: 'capture', tier: 'strong', rateBonus: 0.25 },
  },
  'seal-boss': {
    name: '首领印记', desc: '刻有群岛古纹的印记，唯有它能让首领停下脚步。',
    type: 'capture', price: 150, battleUsable: false, effect: { kind: 'capture', tier: 'boss', rateBonus: 0.4 },
  },
  'chip-knowledge': {
    name: '锋芒结晶', desc: '让星芒附着在爪牙与羽翼上，攻击提升 40%，持续 3 回合。',
    type: 'boost', price: 35, battleUsable: true, effect: { kind: 'boost', stat: 'attack', multiplier: 1.4, turns: 3 },
  },
  'crystal-guard': {
    name: '护势结晶', desc: '凝实护势的结晶，战斗中提升防御 50%，持续 3 回合。',
    type: 'boost', price: 35, battleUsable: true, effect: { kind: 'boost', stat: 'defense', multiplier: 1.5, turns: 3 },
  },
  'dust-exp': {
    name: '经验星尘', desc: '坠落的星屑，为伙伴注入 20 点训练值。',
    type: 'boost', price: 20, battleUsable: false, effect: { kind: 'training', amount: 20 },
  },
  'pattern-wind': {
    name: '进化纹路·风', desc: '风之纹路残页，引导风系伙伴沿风路进化。',
    type: 'evolution', price: 120, battleUsable: false, effect: { kind: 'evolution', element: '风' },
  },
  'pattern-tide': {
    name: '进化纹路·潮', desc: '潮之纹路残页，引导潮系伙伴随暮潮进化。',
    type: 'evolution', price: 120, battleUsable: false, effect: { kind: 'evolution', element: '潮' },
  },
  'pattern-rock': {
    name: '进化纹路·岩', desc: '岩之纹路残页，引导岩系伙伴如磐岸进化。',
    type: 'evolution', price: 120, battleUsable: false, effect: { kind: 'evolution', element: '岩' },
  },
  // ── 技能系统材料（skillTree.ts / skillUpgrade.ts 的 SKILL_TREE_MATERIALS）──
  // 缺失时 readInventory 会用 isItemId 把它们从存档里过滤掉，技能树解锁条件永远无法满足。
  // price: 0 = 不出售（仅奖励掉落）。amount: 0 = 不作为「经验星尘」兑现，纯材料。
  'skill-shard': {
    name: '技能碎片', desc: '技能回路的残片，用于点亮技能树节点与提升技能等级。',
    type: 'boost', price: 0, battleUsable: false, effect: { kind: 'training', amount: 0 },
  },
  // ── 进化道具（petSpeciesExpanded.json meta.items / evolutionData.EXTRA_EVOLUTION_RULES）──
  'sky-plume': {
    name: '苍穹之羽', desc: '引导风系伙伴沿风路提前进化。',
    type: 'evolution', price: 0, battleUsable: false, effect: { kind: 'evolution', element: '风' },
  },
  'sea-tear': {
    name: '海神之泪', desc: '引导潮系伙伴提前进化，亦是交换进化的信物。',
    type: 'evolution', price: 0, battleUsable: false, effect: { kind: 'evolution', element: '潮' },
  },
  'dragon-scale': {
    name: '化龙鳞', desc: '引导岩系伙伴如龙磐般进化。',
    type: 'evolution', price: 0, battleUsable: false, effect: { kind: 'evolution', element: '岩' },
  },
} as const satisfies Record<string, ItemDef>;

export type ItemId = keyof typeof CATALOG;

/** 完整道具定义（含 id）。 */
export type ItemEntry = ItemDef & { id: ItemId };

export const ITEMS: Readonly<Record<ItemId, ItemDef>> = CATALOG;

export const ITEM_LIST: readonly ItemEntry[] = (Object.keys(CATALOG) as ItemId[])
  .map(id => ({ id, ...CATALOG[id] }));

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(CATALOG, value);
}

export function itemById(id: string | null | undefined): ItemEntry | undefined {
  return isItemId(id) ? { id, ...CATALOG[id] } : undefined;
}

export function listItems(type?: ItemType): readonly ItemEntry[] {
  return type ? ITEM_LIST.filter(item => item.type === type) : ITEM_LIST;
}

/* ------------------------------------------------------------ 背包纯运算 */

/** 背包：道具 id → 数量；缺省键视为 0。 */
export type Inventory = Record<string, number>;

/** 单种道具堆叠上限。 */
export const ITEM_STACK_MAX = 99;

/** 新档初始背包：少量基础道具。 */
export function createStartingInventory(): Inventory {
  return { 'heal-low': 3, 'cure-poison': 2, 'bell-resonance': 3 };
}

export function countItem(inv: Readonly<Inventory> | undefined, id: ItemId): number {
  const value = inv?.[id];
  return Number.isFinite(value) && (value as number) > 0 ? Math.floor(value as number) : 0;
}

export function hasItem(inv: Readonly<Inventory> | undefined, id: ItemId, count = 1): boolean {
  return countItem(inv, id) >= count;
}

/** 增加道具（纯函数；超出堆叠上限截断，数量非正数时原样返回副本）。 */
export function addItem(inv: Readonly<Inventory> | undefined, id: ItemId, count = 1): Inventory {
  const next: Inventory = { ...(inv ?? {}) };
  if (!Number.isFinite(count) || count <= 0) return next;
  next[id] = Math.min(ITEM_STACK_MAX, countItem(inv, id) + Math.floor(count));
  return next;
}

/** 扣除道具（纯函数；存量不足时不改动，返回副本）。 */
export function removeItem(inv: Readonly<Inventory> | undefined, id: ItemId, count = 1): Inventory {
  const next: Inventory = { ...(inv ?? {}) };
  if (!Number.isFinite(count) || count <= 0 || countItem(inv, id) < count) return next;
  const rest = countItem(inv, id) - Math.floor(count);
  if (rest > 0) next[id] = rest;
  else delete next[id];
  return next;
}

/** 存档迁移：过滤非法 id 与非正数量，全部清零时返回空对象。 */
export function readInventory(value: unknown): Inventory {
  const out: Inventory = {};
  if (value && typeof value === 'object') {
    for (const [key, count] of Object.entries(value)) {
      if (isItemId(key) && Number.isFinite(count) && (count as number) > 0) {
        out[key] = Math.min(ITEM_STACK_MAX, Math.floor(count as number));
      }
    }
  }
  return out;
}

/** 存档迁移：伙伴携带表只保留键非空、值为合法道具的条目。 */
export function readHeldItems(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (value && typeof value === 'object') {
    for (const [key, itemId] of Object.entries(value)) {
      if (key && isItemId(itemId)) out[key] = itemId;
    }
  }
  return out;
}

/* ------------------------------------------------------ 战斗中使用裁决 */

/** 战斗中使用道具所需的最小目标信息（由战斗系统从 PetBattle 构造）。 */
export interface ItemBattleTarget {
  /** 目标伙伴 id（通常为出战位）。 */
  companionId: string;
  hp: number;
  maxHp: number;
  /** 目标当前异常状态；缺省视为无。 */
  statuses?: readonly StatusId[];
}

/** 使用成功后的效果，战斗系统据此修改 PetBattle 并生成播报。 */
export type ItemUseEffect =
  | { kind: 'heal'; amount: number }
  | { kind: 'revive-full'; amount: number; cleared: StatusId[] }
  | { kind: 'cleanse'; cleared: StatusId[] }
  | { kind: 'boost'; stat: 'attack' | 'defense'; multiplier: number; turns: number };

export interface ItemUseResult {
  ok: boolean;
  /** 失败原因（未持有 / 战斗不可用 / 无对应异常等）。 */
  reason?: string;
  /** 使用成功后的剩余数量；未扣减时为 -1。 */
  remaining: number;
  effect?: ItemUseEffect;
  /** 可直接上屏的播报文案。 */
  text?: string;
}

/**
 * 战斗中使用道具的纯裁决：校验 battleUsable 与持有数、计算效果、
 * 成功时从背包扣 1。持久化扣减由 inventory.ts 的 useItemInBattle 完成。
 * 成功即视为占用出战伙伴当回合行动（不消耗技能使用次数）。
 */
export function resolveItemUse(
  inv: Readonly<Inventory> | undefined,
  itemId: string | null | undefined,
  target: ItemBattleTarget,
): { result: ItemUseResult; nextInventory: Inventory } {
  const fail = (reason: string): { result: ItemUseResult; nextInventory: Inventory } =>
    ({ result: { ok: false, reason, remaining: -1 }, nextInventory: { ...(inv ?? {}) } });
  if (!isItemId(itemId)) return fail('道具不存在');
  const def = CATALOG[itemId];
  if (!def.battleUsable) return fail(`${def.name} 不能在战斗中使用`);
  if (countItem(inv, itemId) < 1) return fail(`${def.name} 已用完`);
  const maxHp = Number.isFinite(target.maxHp) && target.maxHp > 0 ? target.maxHp : 0;
  const hp = Number.isFinite(target.hp) ? Math.max(0, Math.min(target.hp, maxHp)) : 0;
  const statuses = (target.statuses ?? []).filter(status => Object.hasOwn(STATUS_LABELS, status));
  const name = def.name;
  let effect: ItemUseEffect;
  let text: string;
  switch (def.effect.kind) {
    case 'heal': {
      const amount = Math.min(maxHp - hp, Math.round(maxHp * def.effect.ratio));
      effect = { kind: 'heal', amount };
      text = amount > 0 ? `${name}回复了 ${amount} 点体力。` : '体力已满，没有变化的样子。';
      break;
    }
    case 'revive-full': {
      effect = { kind: 'revive-full', amount: maxHp - hp, cleared: [...statuses] };
      text = `体力完全回复，${statuses.length ? '异常状态也被净化了。' : '状态极佳。'}`;
      break;
    }
    case 'cleanse': {
      const scope = def.effect.statuses;
      const targets = scope === 'all' ? statuses : statuses.filter(s => scope.includes(s));
      if (!targets.length) return fail('目标没有可以解除的异常。');
      effect = { kind: 'cleanse', cleared: [...targets] };
      text = `${targets.map(s => STATUS_LABELS[s]).join('、')}被${name}解除了。`;
      break;
    }
    case 'boost': {
      effect = { kind: 'boost', stat: def.effect.stat, multiplier: def.effect.multiplier, turns: def.effect.turns };
      text = `${def.effect.stat === 'attack' ? '攻击' : '防御'}提升了，持续 ${def.effect.turns} 回合。`;
      break;
    }
    default:
      return fail(`${name} 不能在战斗中使用`);
  }
  return {
    result: { ok: true, remaining: countItem(inv, itemId) - 1, effect, text },
    nextInventory: removeItem(inv, itemId, 1),
  };
}

/** 建议战斗系统并入 BattleAction 的道具行动标记（不改动 petBattle.ts）。 */
export interface BattleItemAction {
  kind: 'item';
  itemId: ItemId;
  targetIndex?: number;
}