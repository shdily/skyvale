import type { GameSnapshot } from '@/app/gameState';
import { companionById, type CompanionId } from '@/world/rpg/modelCompanions';
import { species, fighterModifiers, type PetFighter } from '@/world/combat/petBattle';

/**
 * PVP 对战系统（异步：对手由 AI 模拟，无需实时联网）。
 *
 * - 准备阶段：从已有伙伴中选 ≤3 只出战，可禁用（ban）对手可能使用的宠物。
 * - 回合裁决：与训练师战一致的回合制——速度定先后、元素克制、守心回复。
 * - 对手 AI：确定性伪随机决策（同 seed 同回合结果一致，便于回放）。
 * - 结算：胜负、MVP（造成最多伤害的获胜方宠物）、回响碎片奖励。
 *
 * 所有函数均为纯函数 + 不可变状态。
 */

export type PvpSkill = 'pulse' | 'signature' | 'shelter' | 'resonance';
export const PVP_SKILLS: readonly PvpSkill[] = ['pulse', 'signature', 'shelter', 'resonance'];

export const MAX_PVP_TEAM = 3;

const ELEMENT_BEATS: Record<string, string> = { 风: '潮', 潮: '岩', 岩: '风' };
const elemFactor = (a: string, b: string): number =>
  a === b ? 1 : ELEMENT_BEATS[a] === b ? 1.45 : 0.78;

/** 确定性伪随机（与 petBattle 的 detRoll 同构），保证 AI 决策可复现。 */
function detRoll(turn: number, seed: number, salt: string): number {
  let h = (turn * 2654435761) ^ (seed * 40503) ^ 0x9e3779b9;
  for (let i = 0; i < salt.length; i += 1) h = ((h << 5) - h + salt.charCodeAt(i)) | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * 由游戏快照构造一名 PVP 战斗单位（与训练师战的玩家队伍构建一致）。
 *
 * 亲密度 + 生活状态修正统一走 `petBattle.fighterModifiers`（与野外/道馆同口径）；
 * 旧存档无 petPark / petStatus 时倍率全为 1、crit 0，数值与接入前逐字段相同。
 * 对外签名不变。
 *
 * ⚠️ 结算侧禁令（见 PVPPanel.useSkill）：PVP **不上报** `reportQuestProgress`、
 * **不触发** `triggerBondEvent`、**不清零** `winStreak` —— 防刷分且语义不符。
 */
export function makeFighter(game: GameSnapshot, id: CompanionId): PetFighter | null {
  const pet = companionById(id);
  if (!pet) return null;
  const rank = game.companions[id] ?? 1;
  const [element, signature] = species[pet.id];
  const max = 100 + rank * 20;
  const mods = fighterModifiers(game, pet.id);
  return {
    id: pet.id, name: pet.name, rank, element: element as PetFighter['element'], signature,
    hp: max, max,
    power: Math.round((20 + rank * 8 + game.cannonDamage * 0.3) * mods.power),
    speed: Math.round((7 + game.level + rank) * mods.speed), charge: 0,
    uses: { pulse: Infinity, signature: 4, shelter: 3, resonance: 2 },
    slots: [], afflictions: [], crit: mods.crit,
  };
}

/**
 * 按出战顺序（battleOrder 优先）构建队伍，跳过禁用名单，取前 size 只。
 * 队伍为空时返回 null。
 */
export function buildPvpTeam(
  game: GameSnapshot,
  banned: readonly string[] = [],
  size = MAX_PVP_TEAM,
): PetFighter[] | null {
  const order: string[] = [...(game.battleOrder ?? [])];
  for (const id of Object.keys(game.companions)) {
    if (!order.includes(id)) order.push(id);
  }
  const team: PetFighter[] = [];
  for (const id of order) {
    if (banned.includes(id)) continue;
    const fighter = makeFighter(game, id as CompanionId);
    if (fighter) team.push(fighter);
    if (team.length >= size) break;
  }
  return team.length ? team : null;
}

/* ------------------------------------------------------------- 准备阶段 */

/** PVP 准备配置：出战选择 + 禁用名单。 */
export interface PvpPrep {
  selected: readonly string[];
  banned: readonly string[];
}

export function createPrep(game: GameSnapshot): PvpPrep {
  const owned = Object.keys(game.companions);
  return { selected: owned.slice(0, MAX_PVP_TEAM), banned: [] };
}

/** 切换出战选择（纯函数）：选中则加入（至多 MAX_PVP_TEAM），否则移除；禁用中的宠物不可选。 */
export function toggleSelected(prep: PvpPrep, id: string): PvpPrep {
  if (prep.selected.includes(id)) {
    return { ...prep, selected: prep.selected.filter(v => v !== id) };
  }
  if (prep.banned.includes(id) || prep.selected.length >= MAX_PVP_TEAM) return prep;
  return { ...prep, selected: [...prep.selected, id] };
}

/** 切换禁用（纯函数）：只能禁用已拥有的伙伴；禁用中的宠物自动移出出战选择。 */
export function toggleBan(prep: PvpPrep, id: string): PvpPrep {
  if (prep.banned.includes(id)) {
    return { ...prep, banned: prep.banned.filter(v => v !== id) };
  }
  return {
    ...prep,
    banned: [...prep.banned, id],
    selected: prep.selected.filter(v => v !== id),
  };
}

export function validatePrep(prep: PvpPrep, game: GameSnapshot): { ok: boolean; reason: string } {
  if (!prep.selected.length) return { ok: false, reason: '至少选择一只出战伙伴' };
  if (prep.selected.length > MAX_PVP_TEAM) return { ok: false, reason: `最多 ${MAX_PVP_TEAM} 只出战伙伴` };
  for (const id of prep.selected) {
    if (!game.companions[id]) return { ok: false, reason: '出战名单中有未拥有的伙伴' };
    if (prep.banned.includes(id)) return { ok: false, reason: '出战伙伴不能同时被禁用' };
  }
  return { ok: true, reason: '' };
}

/* ------------------------------------------------------------- 对战状态 */

export interface PvpSide {
  /** 训练师名称（玩家名或 AI 对手名）。 */
  name: string;
  team: PetFighter[];
  active: number;
}

export interface PvpBattleState {
  player: PvpSide;
  rival: PvpSide;
  turn: number;
  /** AI 决策种子：同 seed 同回合决策一致，保证回放可复现。 */
  seed: number;
  result: 'choose' | 'won' | 'lost' | 'draw';
}

export interface PvpBeat {
  state: PvpBattleState;
  side: 'player' | 'rival';
  /** 行动宠物 id（用于统计与 MVP 判定）。 */
  actor: string;
  text: string;
  damage: number;
}

export function beginPvpBattle(
  playerName: string,
  rivalName: string,
  playerTeam: readonly PetFighter[],
  rivalTeam: readonly PetFighter[],
  seed: number,
): PvpBattleState | null {
  if (!playerTeam.length || !rivalTeam.length) return null;
  return {
    player: { name: playerName, team: [...playerTeam], active: 0 },
    rival: { name: rivalName, team: [...rivalTeam], active: 0 },
    turn: 1,
    seed,
    result: 'choose',
  };
}

/** 对手 AI 决策：确定性（turn, seed, 宠物 id）→ 技能选择。 */
export function aiDecide(self: PetFighter, foe: PetFighter, turn: number, seed: number): PvpSkill {
  const r = detRoll(turn, seed, self.id);
  if (self.hp / self.max < 0.35 && r < 0.55) return 'shelter';
  if (foe.hp / foe.max < 0.3 && r > 0.5) return 'resonance';
  if (r > 0.82) return 'signature';
  return 'pulse';
}

const SKILL_SCALE: Record<PvpSkill, number> = { pulse: 1.0, signature: 1.3, shelter: 0, resonance: 2.0 };
const SKILL_GUARD: Record<PvpSkill, number> = { pulse: 1, signature: 0.5, shelter: 0.2, resonance: 1 };
const SKILL_NAME: Record<PvpSkill, string> = {
  pulse: '脉冲击', signature: 'Signature 技', shelter: '守心', resonance: '共鸣终结',
};

/**
 * 结算一个 PVP 回合：玩家选技能，对手 AI 应招。
 * 返回不可变 beat 序列；速度相同玩家先手。双方同回合同时倒下判平局。
 */
export function playPvpTurn(initial: PvpBattleState, playerSkill: PvpSkill): PvpBeat[] {
  if (initial.result !== 'choose') return [];
  const beats: PvpBeat[] = [];
  let s = initial;

  const pPet = (): PetFighter => s.player.team[s.player.active];
  const rPet = (): PetFighter => s.rival.team[s.rival.active];
  const setPlayerPet = (p: PetFighter): void => {
    s = { ...s, player: { ...s.player, team: s.player.team.map((v, i) => (i === s.player.active ? p : v)) } };
  };
  const setRivalPet = (p: PetFighter): void => {
    s = { ...s, rival: { ...s.rival, team: s.rival.team.map((v, i) => (i === s.rival.active ? p : v)) } };
  };

  const rivalSkill = aiDecide(rPet(), pPet(), s.turn, s.seed);

  const act = (side: 'player' | 'rival', skill: PvpSkill): void => {
    const self = side === 'player' ? pPet() : rPet();
    const target = side === 'player' ? rPet() : pPet();
    if (self.hp <= 0) return;
    const applySelf = (p: PetFighter): void => {
      if (side === 'player') setPlayerPet(p); else setRivalPet(p);
    };
    const applyTarget = (p: PetFighter): void => {
      if (side === 'player') setRivalPet(p); else setPlayerPet(p);
    };
    if (skill === 'shelter') {
      const heal = Math.min(self.max - self.hp, Math.round(self.max * 0.2));
      applySelf({ ...self, hp: self.hp + heal });
      beats.push({ state: s, side, actor: self.id, text: `${self.name} 守心回复 ${heal}`, damage: 0 });
      return;
    }
    // 对方本回合若使用守心则按守心系数减伤。
    const foeSkill = side === 'player' ? rivalSkill : playerSkill;
    const dmg = Math.min(target.hp, Math.max(1, Math.round(
      self.power * SKILL_SCALE[skill] * elemFactor(self.element, target.element) * SKILL_GUARD[foeSkill],
    )));
    applyTarget({ ...target, hp: target.hp - dmg });
    beats.push({
      state: s, side, actor: self.id,
      text: `${self.name} ${SKILL_NAME[skill]} · ${target.name} −${dmg}`,
      damage: dmg,
    });
  };

  // 速度决定先后（同速玩家先手）。
  const playerFirst = pPet().speed >= rPet().speed;
  if (playerFirst) {
    act('player', playerSkill);
    if (rPet().hp > 0 && pPet().hp > 0) act('rival', rivalSkill);
  } else {
    act('rival', rivalSkill);
    if (pPet().hp > 0 && rPet().hp > 0) act('player', playerSkill);
  }

  // 胜负判定与自动换宠。
  const rivalDown = s.rival.team.every(u => u.hp <= 0);
  const playerDown = s.player.team.every(u => u.hp <= 0);
  let result: PvpBattleState['result'] = 'choose';
  if (rivalDown && playerDown) result = 'draw';
  else if (rivalDown) result = 'won';
  else if (playerDown) result = 'lost';
  else {
    if (pPet().hp <= 0) {
      const next = s.player.team.findIndex(p => p.hp > 0);
      if (next >= 0) s = { ...s, player: { ...s.player, active: next } };
    }
    if (rPet().hp <= 0) {
      const next = s.rival.team.findIndex(p => p.hp > 0);
      if (next >= 0) s = { ...s, rival: { ...s.rival, active: next } };
    }
  }
  s = { ...s, turn: s.turn + 1, result };
  const last = beats[beats.length - 1];
  if (last) last.state = s;
  return beats;
}

/* --------------------------------------------------------------- 结算 */

export interface PvpSettlement {
  winner: 'player' | 'rival' | 'draw';
  turns: number;
  /** 获胜方造成最多伤害的宠物 id；平局或无数据时为 null。 */
  mvp: string | null;
  cores: number;
}

export function settlePvp(state: PvpBattleState, beats: readonly PvpBeat[]): PvpSettlement {
  const winner = state.result === 'won' ? 'player' : state.result === 'lost' ? 'rival' : 'draw';
  const winnerTeam = winner === 'player' ? state.player.team : state.rival.team;
  const winnerIds = new Set<string>(winnerTeam.map(p => p.id));
  const damage = new Map<string, number>();
  for (const beat of beats) {
    if (winner !== 'draw' && beat.side !== winner) continue;
    if (!winnerIds.has(beat.actor)) continue;
    damage.set(beat.actor, (damage.get(beat.actor) ?? 0) + beat.damage);
  }
  let mvp: string | null = null;
  let best = -1;
  for (const [id, dmg] of damage) {
    if (dmg > best) { best = dmg; mvp = id; }
  }
  const cores = winner === 'player' ? 30 : winner === 'rival' ? 8 : 15;
  return { winner, turns: state.turn - 1, mvp, cores };
}