// ============================================================================
// 技能配置系统（SkillLoadout）
// ----------------------------------------------------------------------------
// 每只宠物可装备 4 个出战技能（LOADOUT_SIZE），支持：
//   · 装备 / 卸下 / 交换槽位（校验技能在技能书中、不重复装备）
//   · 配置方案保存与切换（presets，最多 MAX_PRESETS 套）
//   · 推荐配置（recommendLoadout：威力 × STAB × 等级加成评分，
//     保证至少 1 个攻击技、至多 2 个变化技）
//
// equippedIds() 输出可直接喂给 petBattle.equipSlots / 战斗 UI。
// 全部为纯函数 + 不可变状态，不读写存档、不依赖 React。
// ============================================================================

import { skillById, type Skill } from '../combat/battleMechanics';
import { LEGACY_MAP, type BattleType } from '../combat/typeChart';
import { expandedSpeciesById } from './petStats';

/** 出战技能槽位数。 */
export const LOADOUT_SIZE = 4;
/** 最多保存的配置方案数。 */
export const MAX_PRESETS = 6;

/** 一套保存的配置方案。 */
export interface LoadoutPreset {
  id: string;
  name: string;
  slots: readonly (string | null)[];
}

/** 宠物技能配置（4 槽 + 方案库）。 */
export interface SkillLoadout {
  petId: string;
  /** 4 个槽位：技能 id 或 null（空槽）。 */
  slots: readonly (string | null)[];
  presets: readonly LoadoutPreset[];
}

/** 配置操作结果（reason 为中文说明）。 */
export interface LoadoutResult {
  ok: boolean;
  reason: string;
  loadout: SkillLoadout;
}

/** 新建空配置。 */
export function emptyLoadout(petId: string): SkillLoadout {
  return { petId, slots: Array<string | null>(LOADOUT_SIZE).fill(null), presets: [] };
}

/** 当前已装备的技能 id（按槽位顺序，跳过空槽）。 */
export function equippedIds(loadout: SkillLoadout): string[] {
  return loadout.slots.filter((id): id is string => Boolean(id));
}

/** 槽位是否合法。 */
function validSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < LOADOUT_SIZE;
}

/* ------------------------------------------------------------ 装备 / 卸下 / 交换 */

/**
 * 装备技能到指定槽位：技能必须已学会且不重复装备。
 * 槽位原有技能会被顶替（如需换装请先卸下或直接装备到空槽）。
 */
export function equipSkill(
  loadout: SkillLoadout, slot: number, skillId: string, known: readonly string[],
): LoadoutResult {
  if (!validSlot(slot)) return { ok: false, reason: '槽位无效', loadout };
  if (!skillById(skillId)) return { ok: false, reason: '技能不存在', loadout };
  if (!known.includes(skillId)) return { ok: false, reason: '尚未学会该技能', loadout };
  const existing = loadout.slots.indexOf(skillId);
  if (existing >= 0 && existing !== slot) {
    return { ok: false, reason: '该技能已装备在其他槽位', loadout };
  }
  const slots = [...loadout.slots];
  slots[slot] = skillId;
  return { ok: true, reason: '装备成功', loadout: { ...loadout, slots } };
}

/** 卸下槽位技能（空槽返回原对象）。 */
export function unequipSlot(loadout: SkillLoadout, slot: number): SkillLoadout {
  if (!validSlot(slot) || loadout.slots[slot] == null) return loadout;
  const slots = [...loadout.slots];
  slots[slot] = null;
  return { ...loadout, slots };
}

/** 交换两个槽位的技能（移动端拖拽的降级操作）。 */
export function swapSlots(loadout: SkillLoadout, a: number, b: number): SkillLoadout {
  if (!validSlot(a) || !validSlot(b) || a === b) return loadout;
  const slots = [...loadout.slots];
  [slots[a], slots[b]] = [slots[b], slots[a]];
  return { ...loadout, slots };
}

/** 一键卸下全部技能。 */
export function clearLoadout(loadout: SkillLoadout): SkillLoadout {
  return equippedIds(loadout).length === 0
    ? loadout
    : { ...loadout, slots: Array<string | null>(LOADOUT_SIZE).fill(null) };
}

/* ------------------------------------------------------------ 推荐配置 */

/** 物种主属性类型（STAB 判定用；未知物种返回 undefined）。 */
export function primaryTypeOf(speciesId: string): BattleType | undefined {
  const species = expandedSpeciesById(speciesId);
  return species ? LEGACY_MAP[species.element] : undefined;
}

/**
 * 技能评分（推荐算法核心，确定性）：
 *   攻击技 = 威力 × STAB(1.35) × (1 + 0.05 × (等级-1))
 *   变化技 = 基础 45 + 每个强化/回复效果 +10，再乘等级加成
 */
export function skillScore(
  skillId: string, primary: BattleType | undefined, level = 1,
): number {
  const skill = skillById(skillId);
  if (!skill) return 0;
  const grow = 1 + 0.05 * (Math.max(1, level) - 1);
  if (skill.power <= 0) {
    let score = 45;
    for (const effect of skill.effects) {
      if (effect.kind === 'stat' || effect.kind === 'heal') score += 10;
    }
    return Math.round(score * grow);
  }
  const stab = primary && skill.type === primary ? 1.35 : 1;
  return Math.round(skill.power * stab * grow);
}

/**
 * 推荐配置：从已学技能中按评分挑 4 个。
 * 约束：至少 1 个攻击技（威力 > 0）、至多 2 个变化技。
 * @param levels 技能等级表（skillId → 等级，缺省 1 级）。
 */
export function recommendLoadout(
  known: readonly string[],
  speciesId: string,
  levels: Readonly<Record<string, number>> = {},
): (string | null)[] {
  const primary = primaryTypeOf(speciesId);
  const ranked = [...known]
    .filter(id => Boolean(skillById(id)))
    .sort((a, b) => {
      const diff = skillScore(b, primary, levels[b] ?? 1) - skillScore(a, primary, levels[a] ?? 1);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

  const picked: string[] = [];
  let statusCount = 0;
  // 第一轮：按评分顺序收录（应用变化技数量约束）。
  for (const id of ranked) {
    if (picked.length >= LOADOUT_SIZE) break;
    const skill = skillById(id)!;
    if (skill.power <= 0) {
      if (statusCount >= 2) continue;
      statusCount += 1;
    }
    picked.push(id);
  }
  // 第二轮：若全是变化技（无攻击技），用评分最高的攻击技替换末位。
  const hasAttack = picked.some(id => (skillById(id)?.power ?? 0) > 0);
  if (!hasAttack && picked.length > 0) {
    const attack = ranked.find(id => (skillById(id)?.power ?? 0) > 0);
    if (attack) picked[picked.length - 1] = attack;
  }

  const slots: (string | null)[] = Array<string | null>(LOADOUT_SIZE).fill(null);
  picked.slice(0, LOADOUT_SIZE).forEach((id, i) => { slots[i] = id; });
  return slots;
}

/** 按推荐配置填充空槽（已有装备不动）。 */
export function autoEquip(
  loadout: SkillLoadout, known: readonly string[], speciesId: string,
  levels: Readonly<Record<string, number>> = {},
): LoadoutResult {
  const recommended = recommendLoadout(known, speciesId, levels);
  const slots = [...loadout.slots];
  let cursor = 0;
  for (let i = 0; i < LOADOUT_SIZE; i++) {
    if (slots[i] != null) continue;
    // 跳过推荐列表中已装备的技能，避免重复。
    while (cursor < recommended.length && (recommended[cursor] == null || slots.includes(recommended[cursor]))) {
      cursor += 1;
    }
    if (cursor >= recommended.length) break;
    slots[i] = recommended[cursor];
    cursor += 1;
  }
  const changed = slots.some((id, i) => id !== loadout.slots[i]);
  return changed
    ? { ok: true, reason: '已按推荐填充空槽', loadout: { ...loadout, slots } }
    : { ok: true, reason: '没有可填充的空槽', loadout };
}

/* ------------------------------------------------------------ 配置方案 */

/** 保存当前配置为方案（超过上限时拒绝；重名自动追加序号）。 */
export function savePreset(loadout: SkillLoadout, name: string): LoadoutResult & { preset?: LoadoutPreset } {
  if (loadout.presets.length >= MAX_PRESETS) {
    return { ok: false, reason: `方案数量已达上限（${MAX_PRESETS}）`, loadout };
  }
  const trimmed = name.trim() || `方案 ${loadout.presets.length + 1}`;
  let finalName = trimmed;
  let seq = 2;
  while (loadout.presets.some(p => p.name === finalName)) {
    finalName = `${trimmed} ${seq++}`;
  }
  const preset: LoadoutPreset = {
    id: `preset-${Date.now().toString(36)}-${loadout.presets.length}`,
    name: finalName,
    slots: [...loadout.slots],
  };
  return {
    ok: true,
    reason: `已保存方案「${finalName}」`,
    loadout: { ...loadout, presets: [...loadout.presets, preset] },
    preset,
  };
}

/** 应用配置方案（过滤掉未学会/不存在的技能）。 */
export function applyPreset(
  loadout: SkillLoadout, presetId: string, known: readonly string[],
): LoadoutResult {
  const preset = loadout.presets.find(p => p.id === presetId);
  if (!preset) return { ok: false, reason: '方案不存在', loadout };
  const slots = preset.slots.map(id => (id && known.includes(id) ? id : null));
  return {
    ok: true,
    reason: `已切换到方案「${preset.name}」`,
    loadout: { ...loadout, slots },
  };
}

/** 删除配置方案。 */
export function deletePreset(loadout: SkillLoadout, presetId: string): LoadoutResult {
  const preset = loadout.presets.find(p => p.id === presetId);
  if (!preset) return { ok: false, reason: '方案不存在', loadout };
  return {
    ok: true,
    reason: `已删除方案「${preset.name}」`,
    loadout: { ...loadout, presets: loadout.presets.filter(p => p.id !== presetId) },
  };
}

/* ------------------------------------------------------------ 查询辅助 */

/** 已装备技能对象列表（战斗 UI / 战斗准备用）。 */
export function equippedSkills(loadout: SkillLoadout): Skill[] {
  return equippedIds(loadout)
    .map(id => skillById(id))
    .filter((s): s is Skill => Boolean(s));
}

/** 配置总评（已装备技能威力总和 × STAB 加成，UI 评级用）。 */
export function loadoutPower(
  loadout: SkillLoadout, speciesId: string,
  levels: Readonly<Record<string, number>> = {},
): number {
  const primary = primaryTypeOf(speciesId);
  return equippedIds(loadout)
    .reduce((sum, id) => sum + skillScore(id, primary, levels[id] ?? 1), 0);
}

/** 迁移/容错读取：任意来源的 unknown 规范为合法 SkillLoadout。 */
export function readLoadout(raw: unknown, petId: string): SkillLoadout {
  if (!raw || typeof raw !== 'object') return emptyLoadout(petId);
  const source = raw as Record<string, unknown>;
  const slots: (string | null)[] = Array<string | null>(LOADOUT_SIZE).fill(null);
  if (Array.isArray(source.slots)) {
    source.slots.slice(0, LOADOUT_SIZE).forEach((id, i) => {
      if (typeof id === 'string' && skillById(id)) slots[i] = id;
    });
  }
  const presets: LoadoutPreset[] = Array.isArray(source.presets)
    ? source.presets
        .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object')
        .map((p, i) => ({
          id: typeof p.id === 'string' ? p.id : `preset-${i}`,
          name: typeof p.name === 'string' ? p.name : `方案 ${i + 1}`,
          slots: Array.isArray(p.slots)
            ? (p.slots.slice(0, LOADOUT_SIZE) as unknown[]).map(v =>
                typeof v === 'string' && skillById(v) ? v : null)
            : Array<string | null>(LOADOUT_SIZE).fill(null),
        }))
        .slice(0, MAX_PRESETS)
    : [];
  return {
    petId: typeof source.petId === 'string' ? source.petId : petId,
    slots,
    presets,
  };
}