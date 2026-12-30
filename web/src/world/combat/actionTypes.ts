import type { PetFighter } from './petBattle';
import type { RosterCombatMeta } from '../rpg/rosterFighter';
import type { GymRule } from '../rpg/gymRules';
import type { BattleBoosts, MedicineAction, Remedy } from './battleItems';
import type { Element, Status } from './statusEffects';

/** Local metres. All times are seconds on the simulation clock.
 * A cast freezes the warning geometry, including direction, until contact. */
export const DODGE_CD = 1.1;
export const DODGE_START = .035;
export const DODGE_END = .245;
export type ActionMode = 'field' | 'wild' | 'gym' | 'trainer' | 'pvp';
export interface Point { x: number; z: number }
export interface ArenaSurface {
  /** Resolve a swept step towards an absolute local position. Write the resulting x/z on body. */
  move(body:Body, x:number, z:number):void;
  /** Clear distance along a unit vector, in metres, bounded by the requested range. */
  range(x:number, z:number, dx:number, dz:number, range:number):number;
}
export interface FighterSeed {
  id: string;
  name: string;
  element: Element;
  hp: number;
  max: number;
  speed: number;
  power: number;
  rank?: number;
  level?: number;
  speciesId?: string;
  boss?: boolean;
  archetype?: string;
  fighter?: PetFighter;
  meta?: RosterCombatMeta;
  moves?: readonly string[];
}
export interface ActionMatch {
  mode: ActionMode;
  title: string;
  team: readonly FighterSeed[];
  foes: readonly FighterSeed[];
  seed: number;
  rule?: GymRule;
  bonus?: boolean;
  openingWard?: boolean;
  noItems?: boolean;
  active?: number;
  enemy?: number;
}
export type AttackShape = 'bolt' | 'disk' | 'arc' | 'line' | 'dash' | 'guard' | 'heal';
export interface ActionMove {
  id: string;
  name: string;
  shape: AttackShape;
  element: Element;
  /** Multiplier of the basic attack, in metres for range and radius, radians for total spread. */
  power: number;
  range: number;
  radius: number;
  angle?: number;
  windup: number;
  recovery: number;
  cd: number;
  speed?: number;
  /** Fraction of max HP for healing or shielding. */
  restore?: number;
  status?: Status;
  /** Cost in [0,100] energy. Absent for basic skills. */
  cost?: number;
  breakPower?: number;
  description?: string;
}
export interface Combatant extends FighterSeed {
  skills: readonly ActionMove[];
  /** Remaining cooldowns in seconds. */
  cooldowns: number[];
  energy: number;
  shield: number;
  afflictions: {status:Status; end:number}[];
  boosts?: BattleBoosts;
}
export type Side = 'player' | 'foe';
export interface Cast extends Point {
  side: Side;
  move: ActionMove;
  /** Source (x,z) and intended impact or end of centreline (tx,tz) in local metres. */
  tx: number; tz: number;
  elapsed: number;
}
export interface Bolt extends Point {
  side: Side; move: ActionMove;
  vx: number; vz: number; remaining: number;
}
/** Distance from the centre to the near face of a large creature. The
 * standard 40 cm target margin is already included in each technique. */
export const strikeOffset = (body:Body) => Math.max(0,(body.hull ?? 0)-.4);

export interface Body extends Point {
  /** Grounded body radius. Decorative wings and tails do not block walking. */
  hull?: number;
  active: number;
  team: Combatant[];
  /** Unit facing vector. */
  dx: number; dz: number;
  moving: boolean;
  cast: Cast | null;
  recovery: number;
  stun: number;
  /** 0 at rest, else seconds remaining. */
  dodge: number;
  invincible: boolean;
  /** Current and maximum resistance to stagger. */
  poise: number; maxPoise: number;
}
export type ActionOutcome = 'won' | 'lost' | 'fled';
export interface ActionState {
  match: ActionMatch;
  time: number;
  player: Body;
  foe: Body;
  bolts: Bolt[];
  combo: number;
  bestCombo: number;
  perfect: number;
  damage: number;
  dodgeCd: number;
  swapCd: number;
  itemCd: number;
  result: ActionOutcome | null;
}
export type ActionCommand =
  | { kind:'move'; x:number; z:number }
  /** Hold this local aim direction. Zero resumes tracking the active opponent. */
  | { kind:'aim'; x:number; z:number }
  | { kind:'skill'; index:number }
  | { kind:'dodge' }
  | { kind:'swap'; index:number }
  | { kind:'item'; item:MedicineAction }
  | { kind:'flee' };
export interface ActionEvent extends Point {
  side: Side;
  kind: 'cast'|'hit'|'heal'|'block'|'break'|'dodge'|'perfect'|'swap'|'down'|'info'|'item'|'miss'|'crit';
  text?: string;
  value?: number;
  move?: ActionMove;
}
export interface ActionMoment {
  seconds: number;
  side: Side;
  actor: string;
  text: string;
  damage: number;
}
export interface ActionResult {
  /** Bounded event stream for replays. Entries are timestamped by the simulation, never wall time. */
  moments?: readonly ActionMoment[];
  outcome: ActionOutcome;
  seconds: number;
  team: Combatant[];
  foes: Combatant[];
  active: number;
  enemy: number;
  damage: number;
  perfect: number;
  bestCombo: number;
}
export type RemedyUse = (pet:Combatant, now:number, item:MedicineAction)=>Remedy<Combatant>;
export interface ActionLoop {
  readonly state: ActionState;
  readonly message?: string;
  look?(dx:number, dy:number):void;
  toggleLock?():void;
  readonly locked?: boolean;
  readonly bearing?: number;
  command(cmd: ActionCommand): boolean;
  advance(dt:number): void;
  result(): ActionResult | null;
}
export type ActionStart = (match:ActionMatch, finish:(result:ActionResult)=>void)=>boolean;
