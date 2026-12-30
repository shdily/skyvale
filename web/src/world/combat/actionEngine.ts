import {
  DODGE_CD, DODGE_END, DODGE_START, strikeOffset,
  type ActionCommand, type ActionEvent, type ActionLoop, type ActionMatch,
  type ActionMove, type ActionOutcome, type ActionResult, type ActionState,
  type ArenaSurface, type Body, type Bolt, type Cast, type Combatant, type FighterSeed, type Point, type RemedyUse, type Side,
} from './actionTypes';
import { playerMoves } from './actionMoves';
import { enemyMoves, enemyPlan } from './actionAI';
import { boostScale } from './battleItems';
import type { Status } from './statusEffects';
import type { GymRuleContext, GymRuleEffect } from '../rpg/gymRules';
import combat from './adventureCombat.json' with { type: 'json' };

// Local metres and simulation seconds. No wall clock, renderer or save access.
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

/** Sweep through terrain first, then clip against the other body. A
 * glancing stride spends its remaining displacement along the tangent.
 * Recheck that tangent against terrain before committing the new position. */
function moveBy(body: Body, x: number, z: number, other: Body, surface?: ArenaSurface) {
  if (!x && !z) { body.moving = false; return; }
  const ox = body.x, oz = body.z;
  if (surface) surface.move(body, ox + x, oz + z);
  else { body.x += x; body.z += z; }
  const radius = body.hull ?? other.hull;
  if (radius) {
    const dx = body.x-ox, dz = body.z-oz;
    const rx = ox-other.x, rz = oz-other.z, r = radius+.36;
    const dot = dx*rx+dz*rz, a = dx*dx+dz*dz;
    if (dot<0 && a>EPS*EPS) {
      const discriminant = dot*dot - a*Math.max(0,rx*rx+rz*rz-r*r);
      if (discriminant>0) {
        const t = Math.max(0,(-dot-Math.sqrt(discriminant))/a);
        if (t<1) {
          const nx = rx+dx*t, nz = rz+dz*t;
          const normal = (1-t)*(dx*nx+dz*nz)/Math.max(EPS,nx*nx+nz*nz);
          const bx = ox+dx-normal*nx, bz = oz+dz-normal*nz;
          if (surface) {
            body.x=ox; body.z=oz;
            surface.move(body,bx,bz);
          } else { body.x=bx; body.z=bz; }
          // A slide along a nearby wall must not undo the first contact.
          if (Math.hypot(body.x-other.x,body.z-other.z)+EPS<Math.min(r,Math.hypot(rx,rz))) {
            body.x=ox; body.z=oz;
          }
        }
      }
    }
  }
  body.moving = Math.hypot(body.x - ox, body.z - oz) > EPS;
}

function face(source: Body, target: Point, aim?: Point) {
  const dx = target.x - source.x, dz = target.z - source.z;
  const distance = Math.hypot(dx, dz);
  if (aim) {
    source.dx = aim.x;
    source.dz = aim.z;
  } else if (distance > EPS) {
    source.dx = dx / distance;
    source.dz = dz / distance;
  }
  return distance;
}

function reach(surface: ArenaSurface, x: number, z: number, dx: number, dz: number, length: number) {
  if (length <= EPS) return 0;
  const clear = surface.range(x, z, dx, dz, length);
  return Number.isFinite(clear) ? Math.max(0, Math.min(length, clear)) : 0;
}

function visible(surface: ArenaSurface, x: number, z: number, target: Point) {
  const dx = target.x - x, dz = target.z - z, length = Math.hypot(dx, dz);
  return length <= EPS || reach(surface, x, z, dx / length, dz / length, length) + EPS >= length;
}

function turn({ x, z }: Point, angle: number): Point {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - z * s, z: z * c + x * s };
}

/** Resolve once. Neither walking nor a new aim command can move an existing warning. */
function lockCast(side: Side, source: Body, target: Body, move: ActionMove, surface?: ArenaSurface, aim?: Point): Cast {
  const centres = face(source, target, aim);
  const { dx, dz } = source;
  // Place the telegraph at the leading edge of a giant. A solid wall
  // between the core and the edge still cuts off the whole attack.
  const support = move.shape === 'guard' || move.shape === 'heal';
  const offset = support ? 0 : Math.min(centres,strikeOffset(source));
  const x = source.x+dx*offset, z = source.z+dz*offset;
  const distance = Math.max(0,centres-offset-strikeOffset(target));
  let range = support ? 0 : move.shape === 'disk' ? Math.min(distance, move.range) : move.range;
  if (offset && surface && reach(surface,source.x,source.z,dx,dz,offset)+EPS<offset) range = 0;
  if (surface) {
    range = reach(surface, x, z, dx, dz, range);
    if (move.shape === 'arc' && range < move.range) move = { ...move, range, radius: range };
  }
  return { side, x, z, tx: x + dx * range, tz: z + dz * range, move, elapsed: 0 };
}

/** Nearest point of the hurt volume, measured from the attack source or
 * epicentre. A manually aimed attack still has to face its target. */
function contact(target:Body, x:number, z:number):Point {
  const offset = strikeOffset(target);
  if (!offset) return target;
  const dx = x-target.x, dz = z-target.z;
  const fraction = offset/Math.max(offset,Math.hypot(dx,dz));
  return { x:target.x+dx*fraction, z:target.z+dz*fraction };
}

function contains(cast: Cast, target: Point, surface?: ArenaSurface) {
  const { x, z, tx, tz, move } = cast;
  if (move.shape === 'disk') {
    return Math.hypot(target.x - tx, target.z - tz) <= move.radius &&
      (!surface || (visible(surface, tx, tz, target) && visible(surface, x, z, target)));
  }
  const dx = tx - x, dz = tz - z;
  const length = Math.hypot(dx, dz);
  const rx = target.x - x, rz = target.z - z;
  if (length < EPS) return !surface && Math.hypot(rx, rz) <= move.radius;
  if (surface && !visible(surface, x, z, target)) return false;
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
  private readonly surface?: ArenaSurface;
  private aim?: Point;
  private quickRecovery = false;
  private obscured = false;
  private detour?: Point & { angle: number };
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

  constructor(match: ActionMatch, emit?: (event: ActionEvent) => void, medicine?: RemedyUse, surface?: ArenaSurface) {
    this.state = {
      match, time: 0, player: body('player', match.team, match.active), foe: body('foe', match.foes, match.enemy),
      bolts: [], combo: 0, bestCombo: 0, perfect: 0, damage: 0, dodgeCd: 0, swapCd: 0, itemCd: 0, result: null,
    };
    this.openingWard = !!match.openingWard;
    this.rng = match.seed >>> 0;
    this.emit = emit;
    this.medicine = medicine;
    this.surface = surface;
  }

  result() { return this.summary; }

  private random() {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  private event(side: Side, kind: ActionEvent['kind'], text?: string, value?: number, move?: ActionMove) {
    const body=this.state[side];
    const { x, z } = side==='foe' && (kind==='hit'||kind==='crit'||kind==='break'||kind==='block')
      ? contact(body,this.state.player.x,this.state.player.z) : body;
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
        case 'aim': {
          const length = Math.hypot(cmd.x, cmd.z);
          if (!Number.isFinite(length)) return false;
          if (length) {
            this.aim ??= { x: 0, z: 0 };
            this.aim.x = cmd.x / length;
            this.aim.z = cmd.z / length;
          } else this.aim = undefined;
          if (!body.cast && !body.dodge && !body.stun && !controlled(pet)) face(body, s.foe, this.aim);
          return true;
        }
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
    const player = side === 'player';
    b.cast = lockCast(side, b, player ? s.foe : s.player, move, this.surface, player ? this.aim : undefined);
    if (!player) b.moving = false;
    if (player) this.quickRecovery = index === 0;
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
      this.quickRecovery = false;
      s.swapCd = 2;
      s.combo = 0;
    } else {
      this.obscured = false;
      this.detour = undefined;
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
    const { x, z } = s.player;
    this.walkPlayer();
    this.walkEnemy(s.player.x - x, s.player.z - z);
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
      moveBy(b, this.dash.x * 12.5 * DT, this.dash.z * 12.5 * DT, s.foe, this.surface);
    } else {
      b.invincible = false;
      if (b.stun || controlled(pet)) return;
      const field = s.match.rule?.playerSpeedScale?.(this.context()) ?? 1;
      // Full stride through a basic attack. Heavy actions trade some foot
      // speed for power and still let the player sidestep or roll-cancel.
      const pace = this.quickRecovery ? 1 : b.cast ? .52 : b.recovery ? .6 : 1;
      const speed = Math.min(6.5, 3.9 + pet.speed * .105) * field * this.mobility(pet) * pace;
      moveBy(b, this.axis.x * speed * DT, this.axis.z * speed * DT, s.foe, this.surface);
    }
    if (!b.cast) face(b, s.foe, this.aim);
  }

  private mobility(pet: Combatant) {
    return has(pet, 'paralysis') ? .65 : has(pet, 'curse') ? .8 : 1;
  }

  private walkEnemy(playerDx: number, playerDz: number) {
    const s = this.state, b = s.foe, pet = current(b);
    const surface = this.surface;
    if (b.cast || b.stun || controlled(pet)) return;
    if (!b.recovery) this.enemyDelay = tick(this.enemyDelay);
    const dx = s.player.x - b.x, dz = s.player.z - b.z;
    const gap = Math.hypot(dx, dz);
    const retreat = gap > EPS ? (dx * playerDx + dz * playerDz) / (DT * gap) : 0;
    // Amortise line-of-sight checks while closing, then verify on commitment.
    if (surface && (this.frames === 1 || this.frames % 12 === 0)) {
      const span = Math.min(gap, 16);
      this.obscured = span > EPS && reach(surface, b.x, b.z, dx / gap, dz / gap, span) + EPS < span;
    }
    let plan = enemyPlan(s, this.sequence, this.obscured, retreat);
    if (surface && !this.enemyDelay && plan.index >= 0 && pet.skills[plan.index].power > 0
      && !visible(surface, b.x, b.z, s.player)) {
      this.obscured = true;
      plan = enemyPlan(s, this.sequence, true, retreat);
    }
    if (!this.enemyDelay && plan.index >= 0 && this.startCast('foe', plan.index)) {
      this.sequence++;
      this.enemyDelay = plan.delay;
      return;
    }
    // Only accelerate on approach. Once within reach, authored combat
    // speed, cast tells and crowd control still govern each exchange.
    const pace = Math.min(5.3, 2.6 + pet.speed * .09);
    const sprint = Math.min(8.6, retreat>2 ? retreat + 2.1 : Math.max(0, gap-8)*2);
    // Keep a punishable recovery window even for a strafing ranged opponent.
    const speed = Math.max(pace, sprint) * this.mobility(pet) * (b.recovery ? .25 : 1);
    if (!this.obscured) this.detour = undefined;
    else if (!this.detour) {
      // Keep the chosen hand through a corner, even if clearing it requires
      // briefly moving away from the player.
      const angle = plan.x * dz - plan.z * dx < 0 ? Math.PI / 6 : -Math.PI / 6;
      this.detour = { x: plan.x, z: plan.z, angle };
    } else if (surface && this.frames % 12 === 0 && this.detour.x * dx + this.detour.z * dz < .45 * gap) {
      const inward = turn(this.detour, -this.detour.angle);
      if (reach(surface, b.x, b.z, inward.x, inward.z, 1) >= 1 - EPS) {
        Object.assign(this.detour, inward);
      }
    }
    const heading = this.detour ?? plan;
    const x = b.x, z = b.z;
    moveBy(b, heading.x * speed * DT, heading.z * speed * DT, s.player, surface);
    if (this.detour) {
      const step = Math.hypot(b.x - x, b.z - z);
      if (step <= EPS) {
        // Some surfaces stop completely, others resolve a sliding tangent.
        // Turn farther toward the same side until a free step is found.
        Object.assign(this.detour, turn(this.detour, this.detour.angle));
      } else if (step < speed * DT * .98) {
        this.detour.x = (b.x - x) / step;
        this.detour.z = (b.z - z) / step;
      }
    }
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
      if (this.surface && length <= EPS) {
        this.event(side, 'miss', '未命中', undefined, move);
        return;
      }
      const bolt: Bolt = {
        side, x, z, move, vx: b.dx * speed, vz: b.dz * speed, remaining: length / speed,
      };
      this.owners.set(bolt, pet);
      s.bolts.push(bolt);
      return;
    }
    if (move.shape === 'dash') {
      const offset = strikeOffset(b);
      const dx = tx - b.x - offset*b.dx, dz = tz - b.z - offset*b.dz;
      const length = Math.hypot(dx, dz);
      const fraction = this.surface && length > EPS
        ? reach(this.surface, b.x, b.z, dx / length, dz / length, Math.min(length, move.range)) / length : 1;
      moveBy(b, dx * fraction, dz * fraction, side==='player'?s.foe:s.player, this.surface);
    }
    const target = side === 'player' ? s.foe : s.player;
    const disk = move.shape==='disk';
    if (contains(cast, contact(target,disk?tx:x,disk?tz:z), this.surface)) this.strike(side, pet, move);
    else if (target.invincible && contains(cast, this.dodgeOrigin, this.surface)) this.perfect();
    else this.event(side, 'miss', '避开了' + move.name, undefined, move);
  }

  private projectiles() {
    const s = this.state;
    for (let i = s.bolts.length - 1; i >= 0; --i) {
      const bolt = s.bolts[i];
      const target = bolt.side === 'player' ? s.foe : s.player;
      const dt = Math.min(DT, bolt.remaining);
      const dx = bolt.vx * dt, dz = bolt.vz * dt;
      const radius = bolt.move.radius + .4 + strikeOffset(target);
      // The swept radius may touch a target just beyond the end of a ray.
      // A hit or perfect dodge cannot be granted through solid cover.
      const hit = crossed(bolt.x, bolt.z, dx, dz, target, radius)
        && (!this.surface || visible(this.surface, bolt.x, bolt.z, contact(target,bolt.x,bolt.z)));
      if (!hit && target.invincible && crossed(bolt.x, bolt.z, dx, dz, this.dodgeOrigin, radius)
        && (!this.surface || visible(this.surface, bolt.x, bolt.z, this.dodgeOrigin))) this.perfect();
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
