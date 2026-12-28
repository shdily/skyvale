import { SKY_PASSAGES, type SkyPassage } from '../render/skyPassages';
import { itemById, type ItemId } from '../state/items';
import {
  TREASURE_FLIGHTS, TREASURE_REGION_IDS, TREASURE_REGIONS, TREASURE_SITES,
  type TreasureKind, type TreasureRegion, type TreasureSite,
} from './treasureSites';

export * from './treasureSites';

export interface TreasureProgress {
  sites: Record<string, true>;
  flights: Record<string, true>;
  regions: Partial<Record<TreasureRegion, true>>;
}
export interface TreasurePass {
  readonly serial: number;
  readonly flight: number;
  readonly pathId: string;
  readonly index: number;
  readonly total: number;
}
export type TreasureAction =
  | { kind: 'site'; id: string; moves?: readonly number[] }
  | { kind: 'flight'; passes: readonly TreasurePass[] }
  | { kind: 'region'; region: TreasureRegion };
export interface TreasureReward { cores: number; xp: number; item?: ItemId }
export interface TreasureResult {
  ok: boolean;
  progress: TreasureProgress;
  reward: TreasureReward;
  message: string;
}
export interface TreasureNotice { message: string; action?: TreasureAction }

const sites = new Map(TREASURE_SITES.map(s => [s.id,s]));
const lanes = new Map(SKY_PASSAGES.map(l => [l.id,l]));
const byRegion = new Map(TREASURE_REGION_IDS.map(region => [region, {
  sites: TREASURE_SITES.filter(s => s.region === region),
  flights: SKY_PASSAGES.filter(l => TREASURE_FLIGHTS[l.id].region === region),
}]));

function receipt(raw: unknown, id: string) {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw)
    && Object.hasOwn(raw,id) && (raw as Record<string,unknown>)[id] === true;
}

/** Every permanent effect has exactly one receipt. A fragment or badge total
 * is always derived, including on import of saves from a previous release. */
export function readTreasure(raw?: unknown): TreasureProgress {
  const clean: TreasureProgress = { sites: {}, flights: {}, regions: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  const data = raw as Partial<TreasureProgress>;
  for (const {id} of TREASURE_SITES) if (receipt(data.sites,id)) clean.sites[id] = true;
  for (const {id} of SKY_PASSAGES) if (receipt(data.flights,id)) clean.flights[id] = true;
  for (const key of TREASURE_REGION_IDS) if (receipt(data.regions,key)) clean.regions[key] = true;
  return clean;
}

export function treasureStatus(progress: TreasureProgress, region: TreasureRegion) {
  const route = byRegion.get(region)!;
  const fragments = route.sites.filter(site => site.fragment && progress.sites[site.id]).length;
  const found = route.sites.filter(site => progress.sites[site.id]).length
    + route.flights.filter(path => progress.flights[path.id]).length;
  const total = route.sites.length + route.flights.length;
  return { ...route, fragments, found, total, complete: found === total, paid: !!progress.regions[region] };
}

// The middle tile and its four direct neighbours swap between sand and light.
// A 3 × 3 board has a unique minimum solution modulo repeated taps. Generate
// the initial erosion from a region's pattern and validate the player's moves.
const masks = Array.from({length:9},(_,i) =>
  (1 << i) | (i > 2 ? 1 << (i-3) : 0) | (i < 6 ? 1 << (i+3) : 0)
  | (i%3 > 0 ? 1 << (i-1) : 0) | (i%3 < 2 ? 1 << (i+1) : 0));
const patterns: Record<TreasureRegion, number> = {
  harbor: 0b000010001, falls: 0b010101000, orchard: 0b101000101, dunes: 0b001011100,
  whale: 0b010111010, shore: 0b110010011, crown: 0b101010101,
};
export const TREASURE_LIT = 0x1ff;
export function treasureBoard(region: TreasureRegion, moves: readonly number[]) {
  let board = TREASURE_LIT;
  for (let i=0;i<9;i++) if (patterns[region] & (1<<i)) board ^= masks[i];
  for (const move of moves) board ^= masks[move];
  return board;
}
export function treasureHint(region: TreasureRegion, moves: readonly number[]) {
  let parity = patterns[region];
  for (const move of moves) parity ^= 1 << move;
  return parity ? Math.log2(parity & -parity) : -1;
}

const siteReward: Record<TreasureKind,TreasureReward> = {
  wood: {cores: 6, xp: 12, item: 'heal-low'},
  fine: {cores: 12, xp: 24, item: 'bell-strong'},
  grand: {cores: 25, xp: 48, item: 'skill-shard'},
  rune: {cores: 10, xp: 20},
  vista: {cores: 5, xp: 10},
};
export const flightReward: TreasureReward = {cores: 15, xp: 30, item: 'dust-exp'};
export function treasureRegionReward(region: TreasureRegion): TreasureReward {
  return {cores: 40, xp: 60, item: TREASURE_REGIONS[region].item};
}
export function treasureSpoils(site: TreasureSite): TreasureReward {
  return site.kind === 'wood' && site.fragment
    ? {...siteReward.wood, item:'bell-resonance'} : {...siteReward[site.kind]};
}
export function treasurePayment({cores,xp,item}: TreasureReward) {
  return '回响碎片 +' + cores + ' · 经验 +' + xp + (item ? ' · ' + itemById(item)!.name + ' ×1' : '');
}

function validPass(pass: TreasurePass | undefined, lane: SkyPassage | undefined) {
  return !!pass && !!lane && pass.pathId === lane.id && pass.total === lane.rings.length
    && Number.isInteger(pass.index) && pass.index >= 0 && pass.index < pass.total
    && Number.isSafeInteger(pass.serial) && pass.serial > 0
    && Number.isSafeInteger(pass.flight) && pass.flight > 0;
}
function flightReceipt(passes: readonly TreasurePass[]) {
  if (!Array.isArray(passes) || !passes[0]) return;
  const first: TreasurePass = passes[0];
  const path = lanes.get(first.pathId);
  if (!path || passes.length !== path.rings.length) return;
  for (let i=0;i<passes.length;i++) {
    const p: TreasurePass = passes[i];
    if (!validPass(p,path) || p.index !== i || p.flight !== first.flight || p.serial !== first.serial + i) return;
  }
  return path;
}

/** Read the current game once immediately before this call, then persist the
 * returned receipts, wallet, experience and item in one successful write. */
export function applyTreasure(raw: unknown, action: TreasureAction): TreasureResult {
  const progress = readTreasure(raw);
  const reject = (message:string): TreasureResult => ({ok:false,progress,reward:{cores:0,xp:0},message});
  const pay = (title:string,reward:TreasureReward): TreasureResult => ({
    ok:true, progress, reward, message:title + ' · ' + treasurePayment(reward),
  });
  if (action?.kind === 'site') {
    const site = sites.get(action.id);
    if (!site) return reject('找不到这处遗藏。');
    if (progress.sites[site.id]) return reject('这处足迹已经记下了。');
    if (site.kind === 'grand' && treasureStatus(progress,site.region).fragments < 3)
      return reject('锁孔中缺少一角图纹，先拼齐本区的三张残图。');
    if (site.kind === 'rune') {
      const moves = action.moves;
      if (!Array.isArray(moves) || moves.length < 1 || moves.length > 9) return reject('让九枚风纹同时亮起。');
      const pressed = new Set<number>();
      for (const n of moves) {
        if (!Number.isInteger(n) || n < 0 || n >= 9 || pressed.has(n)) return reject('风纹尚未归位。');
        pressed.add(n);
      }
      if (treasureBoard(site.region,moves) !== TREASURE_LIT) return reject('让九枚风纹同时亮起。');
    }
    progress.sites[site.id] = true;
    const count = treasureStatus(progress,site.region).fragments;
    const clue = !site.fragment ? '' : count === 3 ? ' · 藏宝图已拼合' : ' · 藏宝图 ' + count + '/3';
    return pay(site.name + clue,treasureSpoils(site));
  }
  if (action?.kind === 'flight') {
    const path = flightReceipt(action.passes);
    if (!path) return reject('从第一环起，连续穿过同一条航线的全部星环。');
    if (progress.flights[path.id]) return reject('航线已盖章，本次为复飞。');
    progress.flights[path.id] = true;
    return pay(TREASURE_FLIGHTS[path.id].name + ' · 连环达成',{...flightReward});
  }
  if (action?.kind === 'region' && byRegion.has(action.region)) {
    const status = treasureStatus(progress,action.region);
    if (status.paid) return reject('本区纪念礼已领取。');
    if (!status.complete) return reject('还差 ' + (status.total-status.found) + ' 处足迹。');
    progress.regions[action.region] = true;
    return pay(TREASURE_REGIONS[action.region].name + ' · 全境寻获',treasureRegionReward(action.region));
  }
  return reject('这页航图没有记录。');
}

/** Consume the controller's positive swept-plane crossings. The last pass
 * persists over many frames. A landing, teleport or missed ring breaks the
 * chain. Only a fresh first ring may restart it. No timers tax slower glides. */
export class TreasureFlight {
  private queue: TreasurePass[] = [];
  private serial = -1;
  reset() {
    this.queue.length = 0;
    this.serial = -1;
  }
  update(pass: TreasurePass | null | undefined): TreasureNotice | null {
    if (pass === undefined) return null;
    if (pass === null) { this.queue.length = 0; return null; }
    if (pass.serial <= this.serial) return null;
    const lane = lanes.get(pass.pathId);
    if (!lane || !validPass(pass,lane)) { this.queue.length = 0; return null; }
    this.serial = pass.serial;
    const name = TREASURE_FLIGHTS[pass.pathId].name;
    if (pass.index === 0) this.queue.length = 0;
    const previous = this.queue[this.queue.length-1];
    if (pass.index !== this.queue.length || previous && (previous.pathId !== pass.pathId
      || previous.flight !== pass.flight || previous.serial+1 !== pass.serial)) {
      this.queue.length = 0;
      return {message:name + ' · 漏过星环，回到风柱从第一环重试'};
    }
    this.queue.push(pass);
    const message = name + ' · 连环 ' + this.queue.length + '/' + pass.total;
    if (this.queue.length < pass.total) return {message};
    const passes = this.queue;
    this.queue = [];
    return {message,action:{kind:'flight',passes}};
  }
}
