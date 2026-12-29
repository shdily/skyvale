import {
  ARENA_RADIUS, DODGE_CD, DODGE_END, DODGE_START,
  type ActionCommand, type ActionEvent, type ActionLoop, type ActionMatch,
  type ActionMove, type ActionOutcome, type ActionResult, type ActionState,
  type Body, type Bolt, type Cast, type Combatant, type FighterSeed, type Point, type RemedyUse, type Side,
} from './actionTypes';
import { playerMoves } from './actionMoves';
import { enemyMoves, enemyPlan } from './actionAI';
import { boostScale } from './battleItems';
import type { Status } from './statusEffects';
import type { GymRuleContext, GymRuleEffect } from '../rpg/gymRules';
import combat from './adventureCombat.json' with { type: 'json' };

// Arena metres and simulation seconds. No wall clock, renderer or save access.
const HZ = 120;
const DT = 1 / HZ;
const EPS = 1e-8;
const GYM_INTERVAL = 2.5;
const DODGE_DURATION = combat.dodge.duration;
const CHAIN_WINDOW = combat.chain.expiryMs / 1000;
const chain = combat.chain.multipliers;
const strongAgainst = { 风: '潮', 潮: '岩', 岩: '风' } as const;
const tick = (seconds: number) => seconds > DT + EPS ? seconds - DT : 0;
const current = (body: Body) => body.team[body.active];
const has = (pet: Combatant, status: Status) => pet.afflictions.some(a => a.status === status);
const controlled = (pet: Combatant) => has(pet, 'freeze') || has(pet, 'sleep');
const energy = (pet: Combatant, points: number) => { pet.energy = Math.min(100, pet.energy + points); };

function unit(seed: FighterSeed, side: Side): Combatant {
  const skills = side === 'player' ? playerMoves(seed) : enemyMoves(seed);
  return {
    ...seed, skills, cooldowns: skills.map(() => 0), shield: 0,
    energy: Math.min(100, Math.max(0, (seed.fighter?.charge ?? 0) * 25)),
    afflictions: (seed.fighter?.afflictions ?? []).map(a => ({ status: a.status, end: a.turns })),
  };
}

function resistance(side: Side, pet: Combatant) {
  return side === 'player' ? 72 : pet.boss ? 120 : 64;
}

function body(side: Side, seeds: readonly FighterSeed[], index?: number): Body {
  const team = seeds.map(seed => unit(seed, side));
  const active = index !== undefined && team[index]?.hp > 0 ? index : team.findIndex(p => p.hp > 0);
  if (active < 0) throw new Error('战斗双方都需要可出战的伙伴。');
  const poise = resistance(side, team[active]);
  const facing = side === 'player' ? -1 : 1;
  return {
    x: 0, z: -4 * facing, dx: 0, dz: facing, team, active, poise, maxPoise: poise,
    moving: false, cast: null, recovery: 0, stun: 0, dodge: 0, invincible: false,
  };
}

function moveBy(body: Body, x: number, z: number) {
  const nx = body.x + x, nz = body.z + z;
  const distance = Math.hypot(nx, nz);
  const scale = distance > ARENA_RADIUS ? ARENA_RADIUS / distance : 1;
  body.moving = Math.hypot(nx * scale - body.x, nz * scale - body.z) > EPS;
  body.x = nx * scale;
  body.z = nz * scale;
}

function face(source: Body, target: Point) {
  const dx = target.x - source.x, dz = target.z - source.z;
  const distance = Math.hypot(dx, dz);
  if (distance > EPS) {
    source.dx = dx / distance;
    source.dz = dz / distance;
  }
  return distance;
}

/** Freeze both ends of the warning on cast, clipping a ray at the circle
 * without rotating it. Disks lock the target's current position, not its future one. */
function lockCast(side: Side, source: Body, target: Body, move: ActionMove): Cast {
  const distance = face(source, target);
  const { x, z, dx, dz } = source;
  const dot = x * dx + z * dz;
  const edge = Math.sqrt(Math.max(0, dot * dot + ARENA_RADIUS ** 2 - x * x - z * z)) - dot;
  const range = move.shape === 'guard' || move.shape === 'heal' ? 0
    : move.shape === 'disk' ? Math.min(distance, move.range)
    : Math.min(move.range, Math.max(0, edge));
  return { side, x, z, tx: x + dx * range, tz: z + dz * range, move, elapsed: 0 };
}

function contains(cast: Cast, target: Point) {
  const { x, z, tx, tz, move } = cast;
  if (move.shape === 'disk') return Math.hypot(target.x - tx, target.z - tz) <= move.radius;
  const dx = tx - x, dz = tz - z;
  const length = Math.hypot(dx, dz);
  const rx = target.x - x, rz = target.z - z;
  if (length < EPS) return Math.hypot(rx, rz) <= move.radius;
  const forward = (rx * dx + rz * dz) / length;
  if (move.shape === 'arc') {
    const distance = Math.hypot(rx, rz);
    return distance <= move.range && forward >= distance * Math.cos((move.angle ?? Math.PI) * .5);
  }
  return forward >= 0 && forward <= length && Math.abs(rx * dz - rz * dx) <= move.radius * length;
}

function crossed(x: number, z: number, dx: number, dz: number, target: Point, radius: number) {
  const rx = target.x - x, rz = target.z - z;
  const t = Math.max(0, Math.min(1, (rx * dx + rz * dz) / Math.max(EPS, dx * dx + dz * dz)));
  return (rx - t * dx) ** 2 + (rz - t * dz) ** 2 <= radius * radius;
}

export class ActionEngine implements ActionLoop {
  readonly state: ActionState;
  private frames = 0;
  private remainder = 0;
  private axis = { x: 0, z: 0 };
  private dash = { x: 0, z: 0 };
  private dodgeOrigin = { x: 0, z: 0 };
  private awarded = false;
  private chainEnd = 0;
  private repeatedBasics = 0;
  private enemyDelay = .45;
  private sequence = 0;
  private openingWard: boolean;
  private rng: number;
  private busy = false;
  private owners = new WeakMap<Bolt, Combatant>();
  private nextTick = new WeakMap<object, number>();
  private summary: ActionResult | null = null;
  private readonly emit?: (event: ActionEvent) => void;
  private readonly medicine?: RemedyUse;

  constructor(match: ActionMatch, emit?: (event: ActionEvent) => void, medicine?: RemedyUse) {
    this.state = {
      match, time: 0, player: body('player', match.team, match.active), foe: body('foe', match.foes, match.enemy),
      bolts: [], combo: 0, bestCombo: 0, perfect: 0, damage: 0, dodgeCd: 0, swapCd: 0, itemCd: 0, result: null,
    };
    this.openingWard = !!match.openingWard;
    this.rng = match.seed >>> 0;
    this.emit = emit;
    this.medicine = medicine;
  }

  result() { return this.summary; }

  private random() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  private event(side: Side, kind: ActionEvent['kind'], text?: string, value?: number, move?: ActionMove) {
    const { x, z } = this.state[side];
    this.emit?.({ side, kind, x, z, text, value, move });
  }

  private finish(outcome: ActionOutcome) {
    const s = this.state;
    if (s.result) return;
    s.result = outcome;
    s.player.cast = s.foe.cast = null;
    s.player.moving = s.foe.moving = false;
    s.bolts.length = 0;
    this.summary = {
      outcome, seconds: s.time, team: s.player.team, active: s.player.active, foes: s.foe.team, enemy: s.foe.active,
      damage: s.damage, bestCombo: s.bestCombo, perfect: s.perfect,
    };
  }

  command(cmd: ActionCommand): boolean {
    const s = this.state;
    if (s.result || this.busy) return false;
    this.busy = true;
    try {
      const body = s.player, pet = current(body);
      switch (cmd.kind) {
        case 'move': {
          if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.z)) return false;
          const length = Math.max(1, Math.hypot(cmd.x, cmd.z));
          this.axis.x = cmd.x / length;
          this.axis.z = cmd.z / length;
          return true;
        }
        case 'flee':
          this.finish('fled');
          return true;
        case 'item': {
          if (!this.medicine || s.itemCd || s.match.noItems || s.match.mode === 'pvp'
            || s.match.rule?.flags?.noItems || body.dodge || body.cast || body.stun) return false;
          const used = this.medicine(pet, s.time, cmd.item);
          if (!used.ok) {
            this.event('player', 'info', used.reason);
            return false;
          }
          pet.hp = used.fighter.hp;
          pet.afflictions = used.fighter.afflictions;
          pet.boosts = used.fighter.boosts;
          s.itemCd = 4;
          this.event('player', 'item', used.name + ' · ' + used.text);
          return true;
        }
        case 'swap':
          if (s.match.rule?.flags?.noSwitch || s.swapCd || body.cast || body.dodge || body.stun
            || !Number.isInteger(cmd.index) || cmd.index === body.active || !(body.team[cmd.index]?.hp > 0)) return false;
          this.replace('player', cmd.index);
          return true;
        case 'dodge': {
          if (s.dodgeCd || body.stun || controlled(pet)) return false;
          const length = Math.hypot(this.axis.x, this.axis.z);
          this.dash.x = length > EPS ? this.axis.x / length : -body.dz;
          this.dash.z = length > EPS ? this.axis.z / length : body.dx;
          this.dodgeOrigin.x = body.x;
          this.dodgeOrigin.z = body.z;
          this.awarded = false;
          // Roll-cancel a committed attack without refunding its cost or cooldown.
          body.cast = null;
          body.recovery = 0;
          body.dodge = DODGE_DURATION;
          s.dodgeCd = DODGE_CD;
          this.event('player', 'dodge');
          return true;
        }
        case 'skill':
          return this.startCast('player', cmd.index);
      }
    } finally {
      this.busy = false;
    }
  }

  advance(dt: number): void {
    if (this.busy || this.state.result || !Number.isFinite(dt) || dt <= 0) return;
    this.busy = true;
    try {
      this.remainder += Math.min(60, dt) * HZ;
      while (this.remainder >= 1 - EPS && !this.state.result) {
        this.remainder -= 1;
        this.step();
      }
    } finally {
      this.busy = false;
    }
  }

  private startCast(side: Side, index: number) {
    const s = this.state;
    const b = s[side], p = current(b);
    const move = p.skills[index];
    if (!Number.isInteger(index) || !move || p.cooldowns[index] > 0 || b.cast || b.dodge || b.stun || b.recovery
      || controlled(p) || (index !== 0 && move.power > 0 && has(p, 'silence'))) return false;
    const cost = side === 'player' ? move.cost ?? 0 : 0;
    if (cost > p.energy || (move.shape === 'heal' && p.hp >= p.max && !move.status)) return false;
    p.energy -= cost;
    p.cooldowns[index] = move.cd;
    b.cast = lockCast(side, b, side === 'player' ? s.foe : s.player, move);
    b.moving = false;
    this.event(side, 'cast', move.name, undefined, move);
    return true;
  }

  private replace(side: Side, index: number) {
    const s = this.state, b = s[side];
    b.active = index;
    b.cast = null;
    b.dodge = b.stun = 0;
    b.recovery = .18;
    b.invincible = false;
    b.moving = false;
    b.poise = b.maxPoise = resistance(side, current(b));
    if (side === 'player') {
      s.swapCd = 2;
      s.combo = 0;
    } else {
      this.sequence = 0;
      this.repeatedBasics = 0;
      this.enemyDelay = .4;
    }
    this.event(side, 'swap', current(b).name + '出战');
  }

  private checkDown(side: Side) {
    const b = this.state[side];
    const pet = current(b);
    if (pet.hp > 0) return;
    this.event(side, 'down', pet.name + '退场');
    const next = b.team.findIndex(p => p.hp > 0);
    if (next < 0) this.finish(side === 'player' ? 'lost' : 'won');
    else this.replace(side, next);
  }

  private step() {
    const s = this.state;
    s.time = ++this.frames / HZ;
    s.dodgeCd = tick(s.dodgeCd);
    s.swapCd = tick(s.swapCd);
    s.itemCd = tick(s.itemCd);
    if (s.time >= this.chainEnd) s.combo = 0;
    this.clocks('player');
    if (s.result) return;
    this.clocks('foe');
    if (s.result) return;
    if (s.match.rule && this.frames % (GYM_INTERVAL * HZ) === 0) {
      this.environment();
      if (s.result) return;
    }
    this.walkPlayer();
    this.walkEnemy();
    this.release('player');
    if (s.result) return;
    this.release('foe');
    if (!s.result) this.projectiles();
  }

  private clocks(side: Side) {
    const s = this.state, b = s[side];
    b.moving = false;
    b.recovery = tick(b.recovery);
    if (b.stun) {
      b.stun = tick(b.stun);
      if (!b.stun) b.poise = b.maxPoise;
    }
    for (const pet of b.team) {
      for (let i = 0; i < pet.cooldowns.length; ++i) {
        if (pet.cooldowns[i]) pet.cooldowns[i] = tick(pet.cooldowns[i]);
      }
      for (let i = pet.afflictions.length - 1; i >= 0; --i) {
        const a = pet.afflictions[i];
        if (pet === current(b)) {
          const due = this.nextTick.get(a) ?? 1;
          if (s.time + EPS >= due && due <= a.end + EPS) {
            this.nextTick.set(a, due + 1);
            const fraction = a.status === 'regen' ? .04 : a.status === 'burn' ? -.025
              : a.status === 'badPoison' ? -.035 : a.status === 'poison' || a.status === 'curse' ? -.02 : 0;
            if (fraction) {
              const before = pet.hp;
              pet.hp = Math.max(0, Math.min(pet.max, before + Math.round(pet.max * fraction)));
              if (before !== pet.hp) this.event(side, fraction > 0 ? 'heal' : 'hit',
                fraction > 0 ? '再生' : '状态流失', Math.abs(before - pet.hp));
              if (side === 'foe') s.damage += Math.max(0, before - pet.hp);
              if (!pet.hp) {
                this.checkDown(side);
                return;
              }
            }
          }
        }
        if (a.end <= s.time + EPS) pet.afflictions.splice(i, 1);
      }
    }
  }

  private walkPlayer() {
    const s = this.state, b = s.player, pet = current(b);
    if (b.dodge) {
      b.dodge = tick(b.dodge);
      const elapsed = DODGE_DURATION - b.dodge;
      b.invincible = elapsed >= DODGE_START && elapsed < DODGE_END;
      moveBy(b, this.dash.x * 12.5 * DT, this.dash.z * 12.5 * DT);
    } else {
      b.invincible = false;
      if (b.cast || b.stun || controlled(pet)) return;
      const field = s.match.rule?.playerSpeedScale?.(this.context()) ?? 1;
      const speed = Math.min(6.5, 3.9 + pet.speed * .105) * field * this.mobility(pet) * (b.recovery ? .6 : 1);
      moveBy(b, this.axis.x * speed * DT, this.axis.z * speed * DT);
    }
    face(b, s.foe);
  }

  private mobility(pet: Combatant) {
    return has(pet, 'paralysis') ? .65 : has(pet, 'curse') ? .8 : 1;
  }

  private walkEnemy() {
    const s = this.state, b = s.foe, pet = current(b);
    if (b.cast || b.stun || b.recovery || controlled(pet)) return;
    this.enemyDelay = tick(this.enemyDelay);
    const plan = enemyPlan(s, this.sequence);
    if (!this.enemyDelay && plan.index >= 0 && this.startCast('foe', plan.index)) {
      this.sequence++;
      this.enemyDelay = plan.delay;
      return;
    }
    const speed = Math.min(5.3, 2.6 + pet.speed * .09) * this.mobility(pet);
    moveBy(b, plan.x * speed * DT, plan.z * speed * DT);
    face(b, s.player);
  }

  private release(side: Side) {
    const s = this.state, b = s[side], cast = b.cast;
    if (!cast || controlled(current(b))) return;
    cast.elapsed += DT;
    const { move, x, z, tx, tz } = cast;
    if (cast.elapsed + EPS < move.windup) return;
    b.cast = null;
    b.recovery = move.recovery;
    const pet = current(b);
    if (move.shape === 'heal' || move.shape === 'guard') {
      if (side === 'player') this.repeatedBasics = 0;
      if (move.shape === 'heal') {
        const restored = Math.min(pet.max - pet.hp, Math.round(pet.max * (move.restore ?? .15)));
        pet.hp += restored;
        this.event(side, 'heal', move.name, restored, move);
      } else this.shield(side, pet, move);
      if (move.status === 'regen') this.afflict(pet, 'regen');
      return;
    }
    if (move.shape === 'bolt') {
      const speed = move.speed ?? 18;
      const length = Math.hypot(tx - x, tz - z);
      const bolt: Bolt = {
        side, x, z, move, vx: b.dx * speed, vz: b.dz * speed, remaining: length / speed,
      };
      this.owners.set(bolt, pet);
      s.bolts.push(bolt);
      return;
    }
    if (move.shape === 'dash') moveBy(b, tx - b.x, tz - b.z);
    const target = side === 'player' ? s.foe : s.player;
    if (contains(cast, target)) this.strike(side, pet, move);
    else if (target.invincible && contains(cast, this.dodgeOrigin)) this.perfect();
    else this.event(side, 'miss', '避开了' + move.name, undefined, move);
  }

  private projectiles() {
    const s = this.state;
    for (let i = s.bolts.length - 1; i >= 0; --i) {
      const bolt = s.bolts[i];
      const target = bolt.side === 'player' ? s.foe : s.player;
      const dt = Math.min(DT, bolt.remaining);
      const dx = bolt.vx * dt, dz = bolt.vz * dt;
      const radius = bolt.move.radius + .4;
      const hit = crossed(bolt.x, bolt.z, dx, dz, target, radius);
      if (!hit && target.invincible && crossed(bolt.x, bolt.z, dx, dz, this.dodgeOrigin, radius)) this.perfect();
      bolt.x += dx;
      bolt.z += dz;
      bolt.remaining -= dt;
      if (!hit && bolt.remaining > EPS) continue;
      s.bolts.splice(i, 1);
      if (hit) {
        const pet = this.owners.get(bolt) ?? current(s[bolt.side]);
        this.strike(bolt.side, pet, bolt.move);
        if (s.result) return;
      } else this.event(bolt.side, 'miss', '未命中', undefined, bolt.move);
    }
  }

  private perfect() {
    if (this.awarded) return;
    this.awarded = true;
    const s = this.state;
    s.perfect++;
    this.repeatedBasics = 0;
    energy(current(s.player), 22);
    this.event('player', 'perfect', '精准闪避 · 共鸣 +22', 22);
  }

  private shield(side: Side, pet: Combatant, move: ActionMove) {
    const before = pet.shield;
    pet.shield = Math.min(Math.round(pet.max * .5), before + Math.round(pet.max * (move.restore ?? .16)));
    this.event(side, 'block', '护盾', pet.shield - before, move);
  }

  private afflict(pet: Combatant, status: Status, duration?: number) {
    const now = this.state.time;
    const end = now + (duration ?? (status === 'sleep' || status === 'freeze' ? .6 : status === 'silence' ? 1.7 : 3));
    const existing = pet.afflictions.find(a => a.status === status);
    if (existing) existing.end = Math.max(existing.end, end);
    else {
      const effect = { status, end };
      this.nextTick.set(effect, now + 1);
      pet.afflictions.push(effect);
    }
  }

  private strike(side: Side, pet: Combatant, move: ActionMove) {
    const s = this.state;
    const player = side === 'player';
    const victim = player ? 'foe' : 'player';
    const b = s[victim], other = current(b);
    if (b.invincible) {
      this.perfect();
      return;
    }
    if (!player && this.openingWard) {
      this.openingWard = false;
      this.event('player', 'block', '伙伴护盾', 0, move);
      return;
    }

    const element = move.id === 'pulse' || move.element === other.element ? 1
      : strongAgainst[move.element] === other.element ? 1.22 : .85;
    const rule = s.match.rule;
    const field = player ? rule?.playerDamageScale?.(this.context()) ?? 1 : rule?.leaderDamageScale?.(this.context()) ?? 1;
    const combo = player && move === pet.skills[0] ? chain[s.combo % chain.length] : 1;
    const critical = this.random() < (pet.fighter?.crit ?? 0);
    const weakened = has(pet, 'burn') || has(pet, 'charm') || has(pet, 'confusion') ? .78 : 1;
    const scale = boostScale(pet, 'attack', s.time) / boostScale(other, 'defense', s.time);
    const base = player ? .265 : pet.boss ? (pet.hp * 2 <= pet.max ? 1.2 : 1.02) : s.match.mode === 'field' ? .75 : .93;
    // A boss reads repeated volleys after one full three-hit chain. A
    // different skill or perfect dodge opens its guard for a new chain.
    const repeated = player && other.boss && move === pet.skills[0];
    if (player && !repeated) this.repeatedBasics = 0;
    const armor = repeated ? Math.max(.06, 1 - Math.max(0, ++this.repeatedBasics - 3) * .24) : 1;
    if (repeated && this.repeatedBasics === 4) this.event('foe', 'info', '首领防住了连发普攻，换招或精准闪避可破防');
    const amount = Math.max(1, Math.round(
      pet.power * move.power * base * element * field * scale * combo * weakened * armor *
      (critical ? 1.5 : 1) * (b.stun ? 1.35 : 1) * (player && s.match.bonus ? 1.45 : 1),
    ));
    const blocked = Math.min(other.shield, amount);
    other.shield -= blocked;
    if (blocked) this.event(victim, 'block', '护盾吸收', blocked, move);
    const damage = Math.min(other.hp, amount - blocked);
    if (!damage) return;
    other.hp -= damage;
    if (player) {
      s.damage += damage;
      s.combo++;
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      this.chainEnd = s.time + CHAIN_WINDOW;
      if (!move.cost) energy(pet, move === pet.skills[0] ? 13 : 8);
    }
    this.event(victim, critical ? 'crit' : 'hit', move.name, damage, move);
    if (move.restore) this.shield(side, pet, move);
    if (move.status === 'regen') this.afflict(pet, 'regen');
    if (other.hp <= 0) {
      this.checkDown(victim);
      return;
    }
    if (move.status && move.status !== 'regen') this.afflict(other, move.status);
    if (b.stun) return;
    b.poise = Math.max(0, b.poise - armor * (move.breakPower ?? (player ? 10 : 12)));
    if (!b.poise) {
      b.cast = null;
      b.recovery = 0;
      b.stun = player ? (other.boss ? .95 : .9) : .45;
      b.moving = false;
      if (player) energy(pet, 15);
      this.event(victim, 'break', '破韧', undefined, move);
    }
  }

  private context(): GymRuleContext {
    const s = this.state;
    const alivePlayers: number[] = [];
    s.player.team.forEach((pet, index) => { if (pet.hp > 0) alivePlayers.push(index); });
    return {
      turn: Math.max(1, Math.floor(s.time / GYM_INTERVAL)), seed: s.match.seed,
      playerActive: s.player.active, alivePlayers,
    };
  }

  /** Gym modifiers are continuous. Reuse timed hazards at a fixed cadence
   * independent of input rate, so standing still cannot stop the arena. */
  private environment() {
    const s = this.state, rule = s.match.rule!;
    for (const generate of [rule.onTurnStart, rule.onTurnEnd]) {
      for (const effect of generate?.(this.context()) ?? []) {
        this.hazard(effect);
        if (s.result) return;
      }
    }
  }

  private hazard(effect: GymRuleEffect) {
    const s = this.state;
    if (effect.kind === 'note') {
      this.event('player', 'info', effect.text);
      return;
    }
    const side = effect.target === 'foe-active' ? 'foe' : 'player';
    const b = s[side];
    const alive = this.context().alivePlayers;
    const index = effect.target === 'player-slowest'
      ? alive.reduce((i, j) => b.team[i].speed > b.team[j].speed ? j : i)
      : effect.target === 'player-random' ? alive[Math.floor(this.random() * alive.length)] : b.active;
    const pet = b.team[index];
    if (effect.kind === 'damage') {
      const damage = Math.min(pet.hp, Math.max(1, Math.round(pet.max * effect.pct)));
      pet.hp -= damage;
      this.event(side, 'hit', pet.name + effect.text, damage);
      if (index === b.active) this.checkDown(side);
    } else {
      if (effect.kind === 'skip') this.afflict(pet, 'freeze');
      else this.afflict(pet, 'paralysis', effect.turns * GYM_INTERVAL);
      this.event(side, 'info', pet.name + (effect.kind === 'skip' ? '被短暂束缚' : '速度降低'));
    }
  }
}
