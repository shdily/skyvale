import type { PetFighter } from './petBattle';

export const FUSION_COST = 3;

/** 合体技只消耗当前搭档的共鸣。heal 按自身最大体力算，guard 为当回合抵消的比例。 */
export interface FusionArt {
  name: string;
  note: string;
  scale: number;
  priority: number;
  heal: number;
  guard: number;
}

const arts: Record<PetFighter['element'], FusionArt> = {
  风: { name: '凌空破阵', note: '先手突袭 · 2.4 倍威力', scale: 2.4, priority: 1, heal: 0, guard: 0 },
  潮: { name: '回澜星斩', note: '2 倍威力 · 回复 25% 体力', scale: 2, priority: 0, heal: .25, guard: 0 },
  岩: { name: '磐曜重击', note: '2.1 倍威力 · 本回合减伤 50%', scale: 2.1, priority: 0, heal: 0, guard: .5 },
};

export function fusionArt(element: PetFighter['element']): FusionArt {
  return arts[element];
}
