import type { ActionMove, AttackShape, FighterSeed } from './actionTypes';
import { moveById, species } from './petBattle';
import { elementStatus, statusInfo, type Element, type Status } from './statusEffects';
import { REVERSE_LEGACY_MAP } from './typeChart';
import { resonanceArt } from './fusionArts';
import { expandedSpeciesById, moveDefById, movesOf, stageOf } from '../rpg/petStats';
import { combatSkillOf, skillLevel } from '../rpg/skillUpgrade';
import { LOADOUT_SIZE } from '../rpg/skillLoadout';
import type { RosterFighter } from '../rpg/rosterFighter';

type Strike = Exclude<AttackShape, 'guard' | 'heal'>;
type Pattern = Strike | 'ring';
type Style = readonly [Pattern, Status?];

// The timing and hit test both consume these dimensions. A zero-range disk
// follows the cast origin, while a ranged disk locks the enemy's position.
const footprints = {
  bolt: { shape:'bolt', range:14, radius:.6, speed:24 },
  line: { shape:'line', range:15, radius:.94 },
  arc:  { shape:'arc', range:5.6, radius:5.6, angle:2.35 },
  dash: { shape:'dash', range:8.3, radius:1.15 },
  disk: { shape:'disk', range:12, radius:2.8 },
  ring: { shape:'disk', range:0, radius:4.5 },
} as const;
const verbs: Record<Pattern, string> = {
  bolt:'直射', line:'贯穿直线', arc:'扇形横扫', dash:'向前冲刺', disk:'锁定落点', ring:'周身环震',
};
const round = (n: number) => Math.round(n * 100) / 100;

function strike(id: string, name: string, element: Element, pattern: Pattern,
  power: number, windup: number, recovery: number, cd: number, breakPower: number,
  status?: Status, cost = 0): ActionMove {
  const detail = status ? ' · ' + statusInfo[status].name : '';
  return {
    id, name, element, ...footprints[pattern], power:round(power), windup, recovery, cd, breakPower,
    ...(status && { status }), ...(cost > 0 && { cost }),
    description:verbs[pattern] + ' · ' + round(power) + ' 倍威力' + detail,
  };
}

function withShield(move: ActionMove, restore: number): ActionMove {
  return { ...move, restore, description:move.description + ' · 命中获得 ' + Math.round(restore*100) + '% 护盾' };
}

function protect(id: string, name: string, element: Element, shape: 'guard' | 'heal',
  restore: number, cd: number, cost = 0): ActionMove {
  const guard = shape === 'guard';
  return {
    id, name, element, shape, restore, cd, ...(cost > 0 && { cost }), power:0, range:0, radius:0,
    windup:guard ? .08 : .32, recovery:guard ? .24 : .36, breakPower:0,
    description:(guard ? '护盾吸收量' : '恢复量') + '为体力上限的 ' + Math.round(restore*100) + '%',
  };
}

const companionStyle: Record<keyof typeof species, Style> = {
  foundation:['arc','paralysis'], echo:['line','freeze'], moss:['ring','silence'],
  kite:['dash'], mirror:['disk','confusion'], tide:['ring','freeze'],
  seedbell:['disk','charm'], shale:['arc','burn'], swift:['bolt','paralysis'],
  'cavern-spark':['line','burn'], 'foam-fin':['dash','freeze'],
  'prism-moth':['ring','sleep'], 'astral-echo':['disk','regen'],
};
const wildStyle: Record<string, Style> = {
  'sky-plunge':['dash'], 'nine-veil':['ring','confusion'], 'violet-judgment':['line','paralysis'],
  'storm-dive':['disk','paralysis'], 'dream-scale':['disk','sleep'],
  'abyss-leap':['disk'], 'dragon-rise':['line','freeze'], 'pearl-guard':['ring','freeze'],
  'tide-fang':['dash'], 'mist-veil':['ring','charm'],
  'titan-slam':['disk'], 'prism-burst':['line'], 'magma-erupt':['disk','burn'],
  'warden-oath':['ring','silence'], 'reef-crush':['arc'],
};
const signatureRhythm = {
  // power, windup, recovery, cooldown, poise damage
  bolt:[1.55,.21,.28,2.5,18], dash:[1.76,.24,.31,2.7,20],
  line:[1.7,.31,.34,3,21], disk:[1.8,.43,.38,3.4,24],
  arc:[1.84,.27,.33,2.8,23], ring:[1.72,.25,.36,3.5,26],
} as const;

function signature(seed: FighterSeed, speciesId?: string): ActionMove {
  const { element, fighter } = seed;
  const wild = expandedSpeciesById(speciesId);
  const native = wild && moveDefById(wild.signature);
  const id = fighter?.id ?? seed.id;
  const partner = Object.hasOwn(species, id) ? id as keyof typeof species : undefined;
  const name = native?.name ?? (partner ? species[partner][1] : fighter?.signature || element + '灵破阵');
  // Rank on a roster fighter is its evolutionary stage. Combat power already
  // reflects level, so the signature only gains a small bonus per stage.
  const rank = fighter?.rank ?? seed.rank ?? (wild ? stageOf(wild.id)+1 : 1);
  const stage = rank && Number.isFinite(rank) ? Math.max(0, Math.min(2, Math.floor(rank)-1)) : 0;
  if (native?.kind === 'heal') return protect('signature', name, element, 'heal', round(.18 + .01*stage), 7);
  const style = native ? wildStyle[native.id] : partner ? companionStyle[partner] : undefined;
  const [pattern, status] = style ?? ['line', elementStatus[element]];
  const [power, windup, recovery, cd, poise] = signatureRhythm[pattern];
  const move = strike('signature', name, element, pattern, power + .07*stage,
    windup, recovery, cd, poise, status);
  if (pattern === 'ring') return withShield(move, .06);
  if (pattern === 'bolt') { move.radius = .9; move.speed = 29; }
  return move;
}

function finisher(element: Element): ActionMove {
  const pattern = element === '风' ? 'dash' : element === '潮' ? 'arc' : 'disk';
  const move = strike('resonance', resonanceArt(element).name, element, pattern,
    3.1, .47, .48, 7, 36, element === '潮' ? 'regen' : undefined, 75);
  if (pattern === 'dash') { move.range = 12; move.radius = 1.5; }
  if (pattern === 'arc') { move.range = move.radius = 8; move.angle = 3.35; }
  if (pattern === 'disk') { move.radius = 4; return withShield(move, .09); }
  return move;
}

function learnedMove(id: string, level: number, fallback: Element): ActionMove | undefined {
  const skill = combatSkillOf(id, level);
  if (!skill) return;
  const { name, effects, flags } = skill;
  const element = REVERSE_LEGACY_MAP[skill.type] ?? fallback;
  const status = effects.find(e => e.kind === 'status')?.status;
  const heal = effects.find(e => e.kind === 'heal');
  const drain = effects.find(e => e.kind === 'drain');
  const grow = level - 1;
  // Self skills strengthen their shield or heal and recharge sooner. A spell
  // targeting the opponent (notably the lullaby) must still connect to work.
  if (skill.target === 'self' || skill.target === 'field') {
    if (heal) return protect(id, name, element, 'heal', round(.08 + heal.ratio * .24), round(7.8 - grow*.1), 20);
    const base = effects.some(e => e.kind === 'protect') ? .18 : .14;
    return protect(id, name, element, 'guard', round(base + grow*.005), round(6.5 - grow*.1), 12);
  }
  // Use the unmodified tier for cost and cast speed. Upgrading a move never
  // slows its cast or increases its energy requirement.
  const base = level === 1 ? skill : combatSkillOf(id, 1)!;
  const heavy = base.power >= 100;
  const fast = skill.priority > 0 || (base.power > 0 && base.power <= 56);
  const wide = skill.target === 'allFoes';
  const pattern: Pattern = wide ? 'disk'
    : flags.includes('slice') || flags.includes('punch') ? 'arc'
    : flags.includes('contact') ? 'dash'
    : flags.includes('bullet') || fast ? 'bolt'
    : flags.includes('pulse') ? 'line' : 'disk';
  const impact = effects.some(e => e.kind === 'flinch' || e.kind === 'stat' || e.kind === 'multiHit');
  const poise = (heavy ? 26 : fast ? 13 : 18) + (impact ? 5 : 0);
  const power = skill.power > 0 ? 1 + skill.power/175 : 1.08 + .025*grow;
  const move = strike(id, name, element, pattern, power,
    heavy ? .44 : fast ? .16 : .29, heavy ? .41 : fast ? .22 : .31,
    heavy ? 4.2 : fast ? 1.8 : 3.3, poise, status, heavy ? 25 : fast ? 0 : 12);
  if (wide) move.radius = 3.6;
  if (drain) return withShield(move, round(drain.ratio * .2));
  return move;
}

function slotMove(id: string, seed: FighterSeed, meta: FighterSeed['meta'], speciesId?: string): ActionMove | undefined {
  // Guard against inherited property names in an older, hand-edited save.
  if (typeof id !== 'string' || Object.hasOwn(Object.prototype, id)) return;
  const level = meta?.skillLevels ? skillLevel({ levels:meta.skillLevels }, id) : 1;
  const learned = learnedMove(id, level, seed.element);
  if (learned) {
    if (meta?.known?.length && !meta.known.includes(id)) return;
    return learned;
  }

  // Shared elemental ids must use the owner's data: evolved wildlife have
  // scaled power, and the travelling party has its own set of legacy names.
  const def = speciesId ? movesOf(speciesId).find(m => m.id === id) : moveById(id);
  if (!def) return;
  const { element, name, kind } = def;
  if (kind === 'heal') return protect(id, name, element, 'heal', .15, 7, 18);
  if (kind === 'support') {
    if (id === 'wind-veil') return strike(id, name, element, 'ring', 1.1, .22, .28, 3.5, 15, 'paralysis', 10);
    return protect(id, name, element, 'guard', .15, 5.5, 10);
  }
  const scale = 'scale' in def ? def.scale : def.power;
  if (kind === 'swift') return strike(id, name, element, id === 'tide-ripple' ? 'bolt' : 'dash',
    .24 + scale, .14, .2, 1.6, 13);
  const heavy = !def.statusChance;
  const pattern = heavy ? 'disk' : element === '风' ? 'arc' : element === '潮' ? 'line' : 'disk';
  return strike(id, name, element, pattern, .25 + scale,
    heavy ? .4 : .28, heavy ? .39 : .3, heavy ? 3.8 : 3, heavy ? 27 : 19,
    def.statusChance ? elementStatus[element] : undefined, heavy ? 20 : 12);
}

/** Actions 0–3 stay fixed. Equipped moves occupy 4–7 in book order, skipping
 * empty or stale entries. The opponent uses this same order for its AI. */
export function playerMoves(seed: FighterSeed): ActionMove[] {
  const fighter = (seed.fighter ?? ('slots' in seed ? seed : undefined)) as Partial<RosterFighter> | undefined;
  const meta = seed.meta ?? fighter?.meta;
  const speciesId = meta?.speciesId ?? fighter?.speciesId ?? seed.speciesId ?? expandedSpeciesById(seed.id)?.id;
  const wild = expandedSpeciesById(speciesId);
  const { element } = seed;
  const moves = [
    strike('pulse', '回音弹', element, 'bolt', 1, .12, .22, .55, 10),
    signature(seed, speciesId),
    protect('shelter', '守心', element, 'guard', .16, 6),
    finisher(element),
  ];
  const limit = moves.length + LOADOUT_SIZE;
  const slots = Array.isArray(fighter?.slots) && fighter.slots.length ? fighter.slots
    : Array.isArray(seed.moves) ? seed.moves : wild?.moves ?? [];
  for (const id of slots) {
    if (id === wild?.signature || moves.some(m => m.id === id)) continue;
    const move = slotMove(id, seed, meta, wild?.id);
    if (move) moves.push(move);
    if (moves.length === limit) break;
  }
  return moves;
}
