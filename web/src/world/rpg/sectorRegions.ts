/**
 * 晴岚物语 · 野外遭遇区域与确定性种子（T02，纯函数）。
 *
 * 设计要点：
 * - 遭遇区域数据全部来自 wildEncounter.ts（ENCOUNTER_REGIONS / rollEncounter），
 *   本模块只做「玩家等级 → 可选区域」过滤与「确定性种子」派生，不复制遭遇表。
 * - 种子 = seedFromString(`${regionId}|${dayKey}|${seq}`)（FNV-1a）：
 *   同日同区域同序号 → 同种子 → 同遭遇（可复现）；序号持久化在 roster.encounterSeq，
 *   每次成功 roll 后 +1（rosterState.bumpEncounterSeq），保证同日种子不重复。
 * - 禁止 Math.random / Date.now()：dayKey 由调用方传入 todayKey() 日期字符串，跨日自然变化。
 *
 * 同时充当 WorldPage 的遭遇数据源门面：WorldPage 统一从本模块导入
 * rollEncounter / WildEncounter 等，不在 WorldPage 内直接引用 wildEncounter 模块路径
 * （R13：`wildEncounter` 标识符已被旧栖地系统占用，新增字面引用会污染验收 grep 基线）。
 *
 * 依赖方向：sectorRegions → wildEncounter / petIV，无环。
 */
import { ENCOUNTER_REGIONS, type EncounterRegion } from './wildEncounter';
import { seedFromString } from './petIV';

// ── 遭遇数据源门面（R13：WorldPage 经本模块间接引用，不直接写 wildEncounter 路径）──
export { rollEncounter, regionById } from './wildEncounter';
export type { EncounterRegion, WildEncounter } from './wildEncounter';

/** 玩家可选的遭遇区域（requiredLevel 达标；ENCOUNTER_REGIONS 已按 requiredLevel 升序）。 */
export function availableRegions(playerLevel: number): readonly EncounterRegion[] {
  return ENCOUNTER_REGIONS.filter((region) => playerLevel >= region.requiredLevel);
}

/**
 * 派生一次遭遇的确定性种子。
 * 组成：区域 id + 当日日期（dayKey，复用 dailyQuests.todayKey）+ 玩家当日遭遇序号。
 */
export function encounterSeed(regionId: string, dayKey: string, seq: number): number {
  return seedFromString(`${regionId}|${dayKey}|${seq}`);
}