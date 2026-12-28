import type { PetFighter } from './petBattle';

export const RESONANCE_COST = 3;
// The saved action key 'fusion' and earlier imports must remain valid.
export const FUSION_COST = RESONANCE_COST;

const cues = {
  assist: { action: 'assist', signal: '指向对手', response: '伙伴应声出击' },
  guard: { action: 'guard', signal: '抬臂示警', response: '伙伴挺身掩护' },
  highFive: { action: 'highFive', signal: '伸出手掌', response: '伙伴击掌回应' },
} as const;
export type PartnerCue = typeof cues[keyof typeof cues];

/** The traveller signals. The active partner answers and performs the move. */
export function partnerCue(skill: string): PartnerCue {
  if (skill === 'fusion' || skill === 'resonance') return cues.highFive;
  if (skill === 'shelter' || skill === 'rock-wall' || skill === 'tide-mirror') return cues.guard;
  return cues.assist;
}

export function partnerCast(name: string, skill: string, cast: string): string {
  return name + (skill === 'fusion' ? ' · 共鸣技 · ' : ' · ') + cast;
}

export function partnerEntry(name: string, kind: 'call' | 'replace' | 'rival'): string {
  if (kind === 'call') return name + '应声上场';
  return (kind === 'rival' ? '对方的' : '') + name + '接替出战';
}

/** 共鸣技只消耗出战伙伴的共鸣。heal 按伙伴的最大体力计算，guard 为本回合减伤比例。 */
export interface ResonanceArt {
  name: string;
  note: string;
  scale: number;
  priority: number;
  heal: number;
  guard: number;
}

export type FusionArt = ResonanceArt;

const arts: Record<PetFighter['element'], ResonanceArt> = {
  风: { name: '凌空破阵', note: '先手突袭 · 2.4 倍威力', scale: 2.4, priority: 1, heal: 0, guard: 0 },
  潮: { name: '回澜星斩', note: '2 倍威力 · 回复 25% 体力', scale: 2, priority: 0, heal: .25, guard: 0 },
  岩: { name: '磐曜重击', note: '2.1 倍威力 · 本回合减伤 50%', scale: 2.1, priority: 0, heal: 0, guard: .5 },
};

export function resonanceArt(element: PetFighter['element']): ResonanceArt {
  return arts[element];
}

export { resonanceArt as fusionArt };
