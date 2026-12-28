import { playtest } from '../../app/playtest';
import { WORLD_ISLANDS, islandByChapterId, type WorldIslandDef } from '@/world/graph/worldContent';
import { ADVENTURE_GATES } from '@/world/render/adventureLocations';
import type { SanctuaryId } from '@/world/rpg/sanctuaries';

/** The lantern grows with the number of distinct ruins lit, in any order. */

export type CompanionStage = 0 | 1 | 2 | 3;

export interface CompanionEvolution {
  stage: CompanionStage;
  codename: string;
  title: string;
  accent: string;
  summary: string;
  progressRatio: number;
}

export interface ActNarrative {
  actNumber: 1 | 2 | 3;
  name: string;
  subtitle: string;
  storyBeat: string;
  sectorId: string;
  doneCount: number;
  totalCount: number;
}

export interface AdventureFlowSnapshot {
  companion: CompanionEvolution;
  currentAct: ActNarrative;
  prevStation: WorldIslandDef | null;
  nextStation: WorldIslandDef | null;
  afterNextStation: WorldIslandDef | null;
  /** Current lead, including a missing sanctuary when the local ruins are lit. */
  bridgeReason: string;
  /** Whether each Sector Star-Gate (I->II and II->III) has been unlocked by progress. */
  gate1Unlocked: boolean;
  gate2Unlocked: boolean;
  /** Whether the linked Sanctuary trial for Gate 1 / Gate 2 is satisfied (or bypassed by legacy save progress). */
  gate1SanctuaryCleared: boolean;
  gate2SanctuaryCleared: boolean;
}

const ACTS = [
  {
    actNumber: 1 as const,
    name: '第一幕 · 遗失的船灯',
    subtitle: '在听风原野找回灯芯与火种',
    storyBeat: '苔灯捡到一盏旧灯，灯罩上结着海盐。哪艘船会在草原上抛锚？',
    sectorId: 'sector-start',
  },
  {
    actNumber: 2 as const,
    name: '第二幕 · 云上的白鲸',
    subtitle: '沿着银叶林海的旧航道追踪鲸影',
    storyBeat: '槐声的地图上多了一笔，蜿蜒的航线穿过林梢，直抵海岸。还有一头鲸在等我们。',
    sectorId: 'sector-arch',
  },
  {
    actNumber: 3 as const,
    name: '第三幕 · 万灯归航',
    subtitle: '解开海眼的封印，送归航号回家',
    storyBeat: '星落海岸的灯都熄了，唯独海眼深处亮如白昼。永夜司命扣下了所有归船的灯火。',
    sectorId: 'sector-deep',
  },
];

const LANTERN_STAGES = [
  { codename: 'SEED', title: '微光初燃', accent: '#7cd4f8', summary: '古灯里醒来一粒火星，听风原野的遗迹能让它亮起来。' },
  { codename: 'BREEZE', title: '原野流萤', accent: '#f2a63b', summary: '三缕风吹开灯罩，青铜环在微光里缓缓转动。' },
  { codename: 'BOUGH', title: '银枝映月', accent: '#38e2f0', summary: '灯罩长出银色枝纹，低头能看见枝叶间的月光。' },
  { codename: 'TIDE', title: '暮潮共鸣', accent: '#a78bfa', summary: '三棱晶冠全亮了。把灯贴近耳边，能听见归船的桨声。' },
];

export function computeCompanionEvolution(completedCount: number): CompanionEvolution {
  const stage: CompanionStage = completedCount >= 18 ? 3 : completedCount >= 10 ? 2 : completedCount >= 3 ? 1 : 0;
  return {
    ...LANTERN_STAGES[stage],
    stage,
    progressRatio: Math.max(0, Math.min(1, completedCount / WORLD_ISLANDS.length)),
  };
}

export function nextStationInFlow(chapterId: string): WorldIslandDef | null {
  const idx = WORLD_ISLANDS.findIndex((i) => i.chapterId === chapterId);
  if (idx < 0 || idx + 1 >= WORLD_ISLANDS.length) return null;
  return WORLD_ISLANDS[idx + 1];
}

export function prevStationInFlow(chapterId: string): WorldIslandDef | null {
  const idx = WORLD_ISLANDS.findIndex((i) => i.chapterId === chapterId);
  if (idx <= 0) return null;
  return WORLD_ISLANDS[idx - 1];
}

export interface AdventureFlowOptions {
  readonly sanctuaries?: Partial<Record<SanctuaryId, { readonly cleared: boolean }>>;
  /** Only the save migration can grant prior access. New map discoveries never do. */
  readonly legacyGateAccess?: number;
}

export function computeAdventureFlow(
  completed: Record<string, boolean>,
  options: AdventureFlowOptions = {},
): AdventureFlowSnapshot {
  const acts = ACTS.map(act => {
    const ruins = WORLD_ISLANDS.filter(ruin => ruin.sectorId === act.sectorId);
    const doneCount = ruins.filter(ruin => completed[ruin.chapterId]).length;
    return { ...act, doneCount, totalCount: ruins.length };
  });
  const companion = computeCompanionEvolution(acts.reduce((count, act) => count + act.doneCount, 0));
  const { sanctuaries, legacyGateAccess = 0 } = options;
  const gate1SanctuaryCleared = legacyGateAccess >= 1 || !!sanctuaries?.['dawn-cavern']?.cleared;
  const gate2SanctuaryCleared = legacyGateAccess >= 2
    || !!sanctuaries?.['mirror-illusion']?.cleared || !!sanctuaries?.['waterfall-grotto']?.cleared;
  const gate1Unlocked = playtest || (acts[0].doneCount >= ADVENTURE_GATES[0].required && gate1SanctuaryCleared);
  const gate2Unlocked = playtest || (acts[1].doneCount >= ADVENTURE_GATES[1].required && gate2SanctuaryCleared);

  // A route must never aim through a closed gate. Prioritize the newly opened
  // region, then offer missed side trips. In playtest, start at the first ruin.
  const frontier = !gate1Unlocked ? 0 : !gate2Unlocked ? 1 : 2;
  const accessibleActs = acts.slice(0, frontier + 1);
  const reachable = WORLD_ISLANDS.filter(ruin => accessibleActs.some(act => act.sectorId === ruin.sectorId));
  const remaining = reachable.filter(ruin => !completed[ruin.chapterId]);
  const preferred = playtest ? remaining : remaining.filter(ruin => ruin.sectorId === acts[frontier].sectorId);
  const nextStation = preferred[0] ?? remaining[0] ?? null;
  const afterNextStation = preferred[1] ?? remaining.find(ruin => ruin !== nextStation) ?? null;
  const prevStation = reachable.filter(ruin => completed[ruin.chapterId]).at(-1) ?? null;
  const currentAct = acts.find(act => act.sectorId === nextStation?.sectorId) ?? acts[frontier];

  let bridgeReason = nextStation?.blurb ?? '二十一处遗迹都亮了。白鲸的航线在云中连成一片，远方传来一声长鸣。';
  if (!gate1Unlocked && acts[0].doneCount >= ADVENTURE_GATES[0].required) {
    bridgeReason = '带上协击伙伴，前往汲星井北边的萤晶洞窟。通关后第一渡门就会开启。';
  } else if (gate1Unlocked && !gate2Unlocked && acts[1].doneCount >= ADVENTURE_GATES[1].required) {
    bridgeReason = '带守护伙伴去月镜水廊，或带飞行伙伴去飞瀑花庭。任选一处通关即可开启第二渡门。';
  }

  return {
    companion, currentAct, prevStation, nextStation, afterNextStation, bridgeReason,
    gate1SanctuaryCleared, gate2SanctuaryCleared, gate1Unlocked, gate2Unlocked,
  };
}

// Keep existing callers source-compatible. Old discovery and study fields are ignored.
export type LearningFlowSnapshot = AdventureFlowSnapshot;
export interface LearningFlowOptions extends AdventureFlowOptions {
  readonly discovered?: Record<string, boolean>;
  readonly defeatedEnemies?: Record<string, boolean>;
  readonly knowledge?: Readonly<Partial<Record<string, boolean>>>;
  readonly legacyLearningPath?: boolean;
}
export const computeLearningFlow: (completed: Record<string, boolean>, options?: LearningFlowOptions) => LearningFlowSnapshot =
  computeAdventureFlow;

export type SparkCommsTone = 'story' | 'boss' | 'evolution';

export interface SparkCommsMessage {
  key: string;
  tag: string;
  text: string;
  tone: SparkCommsTone;
}

const SPARK_BOSS_INTEL: Record<string, string> = {
  'boss-nan-hydra': '炽冕三首兽要守住火种。让伙伴轮流上阵，等它露出破绽再合力进攻。',
  'boss-blind-titan': '苍木古像挡住了林海的出口。留意伙伴的体力，及时换下受伤的精灵。',
  'boss-entropy-overlord': '永夜司命守着万家灯火。等它露出破绽，和伙伴击掌发动共鸣技。',
};

const SPARK_EVOLUTION_BEATS: Record<CompanionStage, string> = {
  0: '灯里有一声很轻的叹息。去听风营地找苔灯，问问旧船灯的来历吧。',
  1: '灯上的铜环转起来了！我在北崖听见了萤晶洞窟里的水声。',
  2: '灯罩上的银枝开花了。原来这些花瓣拼起来，就是一幅航图。',
  3: '晶冠亮了！这下即便隔着整片海，船上的人也能看见我们了。',
};

export function sparkStationWhisper(chapterId: string): SparkCommsMessage | null {
  const ruin = islandByChapterId(chapterId);
  if (!ruin) return null;
  return { key: 'st-' + chapterId, tag: '灯灵 · ' + ruin.stationName, text: ruin.blurb, tone: 'story' };
}

export function sparkSectorBeat(sectorId: string): SparkCommsMessage | null {
  const act = ACTS.find(entry => entry.sectorId === sectorId);
  if (!act) return null;
  return { key: 'sec-' + sectorId, tag: act.name, text: act.storyBeat, tone: 'story' };
}

export function sparkBossIntel(enemyId: string): SparkCommsMessage | null {
  if (!Object.hasOwn(SPARK_BOSS_INTEL, enemyId)) return null;
  const text = SPARK_BOSS_INTEL[enemyId];
  return { key: `boss-${enemyId}`, tag: '灯灵 · 首领情报', text, tone: 'boss' };
}

const SPARK_SANCTUARY_WHISPERS: Record<SanctuaryId, string> = {
  'dawn-cavern': '北崖深处有滴水声。带上协击伙伴，去萤晶洞窟击碎晶壁。',
  'waterfall-grotto': '瀑布后面传来花香！乘风飞过礁渊，就能深入飞瀑花庭。',
  'mirror-illusion': '银叶林里的月镜水廊浮出水面了。带上守护伙伴，撑开护罩穿过棘光幕。',
  'tide-echo-ruins': '潮汐圣殿里亮起金光。带齐协击、守护和飞行伙伴，去寻找最后一枚星盘印。',
};

export function sparkSanctuaryWhisper(id: SanctuaryId): SparkCommsMessage {
  return {
    key: `sanc-${id}`,
    tag: '灯灵 · 秘境感应',
    text: SPARK_SANCTUARY_WHISPERS[id],
    tone: 'evolution',
  };
}

export function sparkEvolutionBeat(stage: CompanionStage): SparkCommsMessage {
  return {
    key: `evo-${stage}`,
    tag: stage === 0 ? '灯灵 · 拾回微光' : '灯灵 · 回响相合',
    text: SPARK_EVOLUTION_BEATS[stage],
    tone: stage === 0 ? 'story' : 'evolution',
  };
}
