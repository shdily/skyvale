import regions from './newRegions.json' with { type: 'json' };
import type { EvolutionContext } from './evolutionConditions';
import type { EvolutionRule } from './evolutionData';
import type { PetInstance } from './petBreeding';
import type { TimeSlotId } from './wildEncounter';

/** WorldPage 只在旅人落地后提供坐标。nearDyer 由实际的 NPC 交互检测给出。 */
export interface EvolutionSite {
  readonly x: number;
  readonly z: number;
  readonly sectorId: string;
  readonly nearDyer: boolean;
}

export interface EvolutionExchange {
  readonly petUid: string;
  readonly ruleId: string;
}

const forest = regions.regions.find(region => region.id === 'secret-forest');

function atDyer(site?: EvolutionSite): boolean {
  return !!site && site.sectorId === 'sector-start' && site.nearDyer
    && Number.isFinite(site.x) && Number.isFinite(site.z);
}

/** 只在玩家提出交换后保留本次约定。取消、改选和离开窗口都不会写档或预扣信物。 */
export function requestExchange(
  site: EvolutionSite | undefined,
  pet: PetInstance,
  rule: EvolutionRule,
  inventory?: EvolutionContext['inventory'],
): EvolutionExchange | undefined {
  const trade = rule.conditions.find(condition => condition.kind === 'trade');
  if (!trade || rule.from !== pet.speciesId || !atDyer(site)) return;
  if (!((inventory?.[trade.itemId] ?? 0) >= trade.count)) return;
  return { petUid: pet.uid, ruleId: rule.id };
}

/** 预览和结算各调用一次。结算时还会由仓库重读个体、背包与亲密度。 */
export function adventureEvolutionContext(
  time: TimeSlotId,
  site: EvolutionSite | undefined,
  petUid: string,
  exchange?: EvolutionExchange,
  ruleId?: string,
): Omit<EvolutionContext, 'pet'> {
  const inForest = forest && site && site.sectorId === forest.sectorId
    && Math.hypot(site.x - forest.center[0], site.z - forest.center[2]) <= forest.radius;
  return {
    timeSlot: time,
    locationId: inForest ? forest.id : undefined,
    trading: atDyer(site) && exchange?.petUid === petUid && (!ruleId || exchange.ruleId === ruleId),
  };
}
