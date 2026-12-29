import { FORAGE_SITES, type ForageItemId } from '../graph/forageSites';
import { todayKey } from './dailyQuests';

export type HerbId = ForageItemId;
export const ORDER_SLOTS = ['local','courier','guild'] as const;
export type OrderSlot = typeof ORDER_SLOTS[number];

export interface TradeLedger {
  /** 与每日委托共用东八区日界。 */
  day: string;
  gathered: string[];
  completed: string[];
  reputation: number;
  /** 按地点或订单档位归档。每月只保存一个位图，防止回拨后重复结算。 */
  past?: Record<string, Record<string, number>>;
}

const sites = new Set<string>(FORAGE_SITES.map(site => site.id));
const validKeys = new Set<string>([...sites,...ORDER_SLOTS]);
export const orderId = (day: string, slot: OrderSlot) => day + ':' + slot;

function monthLength(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 0;
  const year = Number(month.slice(0,4)), m = Number(month.slice(5));
  if (m === 2) return year%4 === 0 && (year%100 !== 0 || year%400 === 0) ? 29 : 28;
  return m===4 || m===6 || m===9 || m===11 ? 30 : 31;
}

function dayBit(day: string) {
  const n = Number(day.slice(8));
  return /^\d{4}-\d\d-\d\d$/.test(day) && n >= 1 && n <= monthLength(day.slice(0,7)) ? 1 << (n-1) : 0;
}

/** Read-only migration. A clock correction restores the receipts for that
 * date, without blocking the player on a different or future date. */
export function readTradeLedger(raw?: unknown, day = todayKey()): TradeLedger {
  const state: TradeLedger = {day,gathered:[],completed:[],reputation:0};
  if (!raw || typeof raw !== 'object') return state;
  const saved = raw as Partial<TradeLedger>;
  if (typeof saved.reputation === 'number' && Number.isSafeInteger(saved.reputation) && saved.reputation > 0) {
    state.reputation = saved.reputation;
  }
  const prior = typeof saved.day === 'string' ? saved.day : '';
  const current = new Set<string>();
  const remember = (key:string,month:string,mask:number) => {
    const history = state.past ??= {};
    const months = history[key] ??= {};
    months[month] = (months[month] ?? 0) | mask;
  };
  if (saved.past && typeof saved.past === 'object' && !Array.isArray(saved.past)) {
    const month = day.slice(0,7), bit = dayBit(day);
    for (const [key,months] of Object.entries(saved.past)) {
      if (!validKeys.has(key) || !months || typeof months !== 'object' || Array.isArray(months)) continue;
      for (const [stamp,mask] of Object.entries(months)) {
        if (!Number.isSafeInteger(mask) || mask < 1 || mask >= 2 ** monthLength(stamp)) continue;
        const paid = stamp === month ? mask & bit : 0;
        if (paid) current.add(key);
        if (paid !== mask) remember(key,stamp,mask & ~paid);
      }
    }
  }
  const oldBit = dayBit(prior);
  if (oldBit) {
    const receipt = (key:string) => {
      if (day === prior) current.add(key);
      else remember(key,prior.slice(0,7),oldBit);
    };
    if (Array.isArray(saved.gathered)) {
      for (const id of saved.gathered) if (sites.has(id)) receipt(id);
    }
    if (Array.isArray(saved.completed)) {
      for (const slot of ORDER_SLOTS) if (saved.completed.includes(orderId(prior,slot))) receipt(slot);
    }
  }
  for (const key of current) if (sites.has(key)) state.gathered.push(key);
  for (const slot of ORDER_SLOTS) if (current.has(slot)) state.completed.push(orderId(day,slot));
  return state;
}
