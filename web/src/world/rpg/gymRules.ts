/**
 * 苍岚之境 · 试炼庭规则引擎（纯函数 · 可配置 · 可扩展）。
 *
 * 每座试炼庭对应一个 GymRule：组队限制（禁用/必含元素）、伤害/速度修正、
 * 回合开始/结束的场地事件钩子。规则只产出不可变的 GymRuleEffect 声明，
 * 由 gymChallenge 的战斗引擎统一结算，本模块不持有战斗状态、不读写存档。
 *
 * 元素约定：战斗内沿用 petBattle/trainerBattle 的 风/潮/岩 三元素三角；
 * 试炼庭主题元素（草/火/虫/地/冰/水…）通过 THEME_TO_BATTLE 映射到战斗元素，
 * 用于禁牌/必含校验与庭主队伍属性（庭主只派出本属性伙伴）。
 * 映射假设：火/虫/风 归入灵活的风系；草/水/冰 归入水的潮系；地/岩 归入岩系。
 */

/** 战斗元素（与 petBattle 的 Element 一致）。 */
export type BattleElement = '风' | '潮' | '岩';

export const BATTLE_ELEMENTS: readonly BattleElement[] = ['风', '潮', '岩'];

const BEATS: Record<BattleElement, BattleElement> = { 风: '潮', 潮: '岩', 岩: '风' };

/** 元素克制系数：同系 1，克制 1.45，被克 0.78（与 trainerBattle 保持一致）。 */
export function elemFactor(a: BattleElement, b: BattleElement): number {
  return a === b ? 1 : BEATS[a] === b ? 1.45 : 0.78;
}

/** 试炼庭主题元素 → 战斗元素映射表（可扩展：新主题在此追加）。 */
export const THEME_TO_BATTLE: Readonly<Record<string, BattleElement>> = {
  草: '潮', 火: '风', 虫: '风', 风: '风', 地: '岩', 岩: '岩', 冰: '潮', 水: '潮',
};

/** 主题元素 → 战斗元素（未知主题回退风系，保证规则引擎永不崩溃）。 */
export function battleElementOf(theme: string): BattleElement {
  return THEME_TO_BATTLE[theme] ?? '风';
}

/** 确定性伪随机（与 petBattle.detRoll 同风格）：同 seed+turn+salt 结果可复现。 */
export function deterministicRoll(seed: number, turn: number, salt: string): number {
  let h = (Math.imul(turn, 2654435761) ^ Math.imul(seed | 0, 40503) ^ 0x9e3779b9) | 0;
  for (let i = 0; i < salt.length; i += 1) h = (Math.imul(h, 31) + salt.charCodeAt(i)) | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = (h ^ (h >>> 13)) | 0;
  return ((h >>> 0) % 100000) / 100000;
}

/** 规则组队校验用的成员快照。 */
export interface RuleTeamMember {
  id: string;
  name: string;
  element: BattleElement;
}

/**
 * 规则产生的战斗效果（不可变声明，由引擎结算）：
 * - damage：按最大体力百分比扣血；
 * - skip：目标本回合无法行动（丝缠/冻结）；
 * - slow：目标速度减半若干回合；
 * - note：纯播报。
 */
export type GymRuleEffect =
  | { kind: 'damage'; target: 'player-active' | 'player-random' | 'foe-active'; pct: number; text: string }
  | { kind: 'skip'; target: 'player-slowest' | 'player-random'; text: string }
  | { kind: 'slow'; target: 'player-slowest' | 'player-random'; turns: number; text: string }
  | { kind: 'note'; text: string };

/** 规则结算上下文：引擎每回合提供给规则钩子。 */
export interface GymRuleContext {
  /** 当前回合数（从 1 开始）。 */
  turn: number;
  /** 本场挑战的随机会话种子。 */
  seed: number;
  /** 玩家出战位索引。 */
  playerActive: number;
  /** 存活的玩家宠物索引（升序）。 */
  alivePlayers: readonly number[];
}

/** 规则的对局开关标记（UI 展示与引擎约定用）。 */
export interface GymRuleFlags {
  /** 禁止使用道具。 */
  noItems?: boolean;
  /** 禁止主动交换伙伴（倒下后的自动接替不受限）。 */
  noSwitch?: boolean;
  /** 战斗时间不设上限。 */
  noTimeLimit?: boolean;
  /** 禁止一击必杀类技能。 */
  noOhko?: boolean;
}

/**
 * 试炼庭规则定义。新增试炼庭规则只需实现一个 GymRule 并注册进 GYM_RULES。
 * 所有钩子必须是纯函数：相同输入得到相同输出。
 */
export interface GymRule {
  readonly id: string;
  readonly label: string;
  readonly desc: string;
  /** 禁用的战斗元素（组队校验）。 */
  readonly bannedElements?: readonly BattleElement[];
  /** 禁用规则的展示文案（按主题元素描述，如「禁用潮系伙伴」）。 */
  readonly banNote?: string;
  /** 队伍必须包含的战斗元素。 */
  readonly requiredElement?: BattleElement;
  /** 必含规则的展示文案（如「至少 1 只虫系伙伴」）。 */
  readonly requireNote?: string;
  readonly flags?: GymRuleFlags;
  /** 自定义组队校验：返回 null 通过，否则返回中文拒绝原因。 */
  validateTeam?(team: readonly RuleTeamMember[]): string | null;
  /** 玩家对庭主伤害系数。 */
  playerDamageScale?(ctx: GymRuleContext): number;
  /** 庭主对玩家伤害系数。 */
  leaderDamageScale?(ctx: GymRuleContext): number;
  /** 玩家宠物速度系数（场地降速等）。 */
  playerSpeedScale?(ctx: GymRuleContext): number;
  /** 回合开始事件（横风/塌陷/冻结/丝缠）。 */
  onTurnStart?(ctx: GymRuleContext): GymRuleEffect[];
  /** 回合结束事件（灼烧等）。 */
  onTurnEnd?(ctx: GymRuleContext): GymRuleEffect[];
}

/* ------------------------------------------------------------ 八座星曜试炼庭规则 */

/** 灵叶庭：新手试炼，禁用水系（潮）伙伴；庭主只派草系。 */
const leafRule: GymRule = {
  id: 'leaf',
  label: '新手试炼',
  desc: '庭主队伍按潮系对战。挑战者禁用潮系伙伴，战斗中不可主动换人。',
  bannedElements: ['潮'],
  banNote: '禁用潮系伙伴',
  flags: { noSwitch: true },
};

/** 炽炉庭：锻台灼热，每回合结束双方出战宠物受 5% 最大体力灼烧；禁止冰系（潮）伙伴。 */
const emberRule: GymRule = {
  id: 'ember',
  label: '锻台灼热',
  desc: '双方出战宠物每回合结束受到最大体力 5% 的灼烧伤害；禁止使用潮系伙伴。',
  bannedElements: ['潮'],
  banNote: '禁止使用潮系伙伴',
  onTurnEnd: () => [
    { kind: 'damage', target: 'player-active', pct: 0.05, text: '锻台热浪翻涌，灼烧蔓延' },
    { kind: 'damage', target: 'foe-active', pct: 0.05, text: '庭主的伙伴也被火星灼伤' },
  ],
};

/** 茧丝庭：丝网陷阱。场地持续降速；第 5 回合起我方最慢宠物隔回合被丝缠住；需至少 1 只虫系（风）。 */
const silkRule: GymRule = {
  id: 'silk',
  label: '丝网陷阱',
  desc: '速度降低 15%。从第 5 回合起，每隔一回合缠住最慢的伙伴一次。队伍需包含至少一只风系伙伴。',
  requiredElement: '风',
  requireNote: '请将至少一只风系伙伴排进队伍前三位',
  playerSpeedScale: () => 0.85,
  onTurnStart: (ctx) => ctx.turn >= 5 && ctx.turn % 2 === 1
    ? [{ kind: 'skip', target: 'player-slowest', text: '银丝骤起，缠住了最慢的伙伴——本回合无法行动' }]
    : [],
};

/** 风廊庭：乱流场地。每 3 回合随机横风把宠物吹向边缘悬崖；禁止携带持有道具。 */
const galeRule: GymRule = {
  id: 'gale',
  label: '乱流场地',
  desc: '不定时横风每 3 回合来袭，随机把一只伙伴吹向边缘悬崖（受最大体力 12% 伤害）；禁止携带持有道具。',
  flags: { noItems: true },
  onTurnStart: (ctx) => ctx.turn % 3 === 0
    ? [{ kind: 'damage', target: 'player-random', pct: 0.12, text: '横风呼啸，一只伙伴被吹向边缘悬崖' }]
    : [],
};

/** 沙海庭：流沙塌陷 + 沙暴。每 3 回合随机塌陷（一只伙伴速度减半）；沙暴干扰使用户伤害 -10%。 */
const sandRule: GymRule = {
  id: 'sand',
  label: '流沙场地',
  desc: '每 3 回合流沙随机塌陷，一只伙伴陷入其中速度减半；沙暴弥漫干扰攻击，造成的伤害 -10%。',
  playerDamageScale: () => 0.9,
  onTurnStart: (ctx) => ctx.turn % 3 === 0
    ? [
        { kind: 'slow', target: 'player-random', turns: 1, text: '流沙塌陷，一只伙伴陷沙其中——速度减半' },
        { kind: 'note', text: '沙暴弥漫，攻击受到干扰' },
      ]
    : [],
};

/** 磐岩庭：磐岩主场。庭主宠物防御 +50%（受到的伤害降至 2/3）；禁止一击必杀；不设时间上限。 */
const stoneRule: GymRule = {
  id: 'stone',
  label: '磐岩主场',
  desc: '庭主宠物防御 +50%（我方造成的伤害降至 2/3）；禁止一击必杀类技能；战斗不设时间上限。',
  flags: { noTimeLimit: true, noOhko: true },
  playerDamageScale: () => 1 / 1.5,
};

/** 霜华试炼庭：深冻结冰。每 4 回合冰面冻结，随机一只伙伴无法行动；禁止火系（风）伙伴。 */
const frostRule: GymRule = {
  id: 'frost',
  label: '深冻结冰',
  desc: '冰镜场地每 4 回合冻结一块地面，随机一只伙伴被冻住无法行动；禁止使用风系伙伴。',
  bannedElements: ['风'],
  banNote: '禁止使用风系伙伴',
  onTurnStart: (ctx) => ctx.turn % 4 === 0
    ? [{ kind: 'skip', target: 'player-random', text: '冰面骤冻，一只伙伴被冻住原地——本回合无法行动' }]
    : [],
};

/** 冻港庭：终局试炼。无道具、无换人；庭主三只伙伴携带强化道具（庭主伤害 +15%）。 */
const tideRule: GymRule = {
  id: 'tide',
  label: '终局试炼',
  desc: '禁止使用道具、禁止中途交换伙伴；庭主三只伙伴全部携带强化道具（庭主伤害 +15%）。',
  flags: { noItems: true, noSwitch: true },
  leaderDamageScale: () => 1.15,
};

/** 试炼庭 id → 规则。键与 gymLeaders.json 的 gyms[].id 一致。 */
export const GYM_RULES: Readonly<Record<string, GymRule>> = {
  'gym-leaf': leafRule,
  'gym-ember': emberRule,
  'gym-silk': silkRule,
  'gym-gale': galeRule,
  'gym-sand': sandRule,
  'gym-stone': stoneRule,
  'gym-frost': frostRule,
  'gym-tide': tideRule,
};

/** 未配置规则的试炼庭使用标准规则（无场地效果，保证新试炼庭可直接上线）。 */
export const DEFAULT_GYM_RULE: GymRule = {
  id: 'standard',
  label: '标准规则',
  desc: '无特殊场地规则。',
};

/** 取试炼庭规则；未注册时回落标准规则。 */
export function ruleForGym(gymId: string): GymRule {
  return GYM_RULES[gymId] ?? DEFAULT_GYM_RULE;
}

/**
 * 组队校验：禁用元素 → 必含元素 → 自定义校验。
 * 返回 null 表示通过，否则返回中文拒绝原因。
 */
export function validateTeamAgainstRule(rule: GymRule, team: readonly RuleTeamMember[]): string | null {
  if (rule.bannedElements && rule.bannedElements.length > 0) {
    const banned = team.find(member => rule.bannedElements!.includes(member.element));
    if (banned) {
      return `${rule.label}规则·${rule.banNote ?? '元素限制'}（${banned.name} 无法出战）。`;
    }
  }
  if (rule.requiredElement && !team.some(member => member.element === rule.requiredElement)) {
    return `${rule.label}规则·${rule.requireNote ?? '队伍元素不符'}。`;
  }
  return rule.validateTeam ? rule.validateTeam(team) : null;
}