import { playtest } from '@/app/playtest';
import { getHdModel, getHdModels } from '../nodes/assetRegistry';
import { prepareHd } from '../nodes/hdActors';
import { prepareResidents } from '../nodes/art/residentMesh';
import { prepareTraveller } from '../nodes/art/travellerMesh';
import { TRAVELLERS, travellerById, type TravellerId } from './travellers';

/** A cosmetic pack entry belongs to a stable saved traveller. The packed ID
 * is never written to the game snapshot or used as a filename. */
export interface TravellerAppearance {
  readonly id: TravellerId;
  readonly entityId: string;
  readonly name: string;
  readonly role: string;
  readonly cape: string;
  readonly height?: number;
}

const key = playtest ? 'skyvale.traveller-look.preview' : 'skyvale.traveller-look';
let preference: { id: string; entityId: string } | null | undefined;
const choices = new Map<TravellerId, readonly TravellerAppearance[]>();
const given = ['岚','霁','星','澄','鸢','晴','栖','月','瑾','雪','绯','雾'];
const endings = ['羽','汐','穗','澈','烁','盏','苓','铃','遥','歌','弦','缈','宵'];
const dyes = ['#348b83','#bd5969','#5e65bd','#4a9c74','#b48a46','#527dbe'];

function readPreference() {
  if (preference !== undefined) return preference;
  preference = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof saved?.id === 'string' && typeof saved.entityId === 'string') preference = saved;
  } catch { /* Session-only cosmetics when storage isn't available. */ }
  return preference;
}

export function appearancesFor(base: TravellerId): readonly TravellerAppearance[] {
  const cached = choices.get(base);
  if (cached) return cached;
  const entries: TravellerAppearance[] = TRAVELLERS.map(({ id, name, role, cape }) =>
    ({ id, entityId: id, name, role, cape, height: getHdModel(id)?.heightM }));
  const names = new Set(entries.map(e => e.name));
  for (const model of getHdModels()) {
    if (model.kind !== 'traveller' || TRAVELLERS.some(t => t.id === model.entityId)) continue;
    // Stable fantasy names stay independent of pack file paths and display
    // order. Never show a raw asset key in the wardrobe.
    let seed = 17;
    for (const c of model.entityId) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
    const root = given[seed % given.length] + endings[(seed >>> 8) % endings.length];
    let name = root;
    for (let i = 2; names.has(name); i++) name = root + i;
    names.add(name);
    entries.push({ id: base, entityId: model.entityId, name, role: '远星旅人',
      cape: dyes[(seed >>> 12) % dyes.length], height: model.heightM });
  }
  choices.set(base, entries);
  return entries;
}

export function activeAppearance(id?: TravellerId): TravellerAppearance {
  const base = travellerById(id).id;
  const entries = appearancesFor(base);
  const pref = readPreference();
  const selected = pref?.id === base ? entries.find(e => e.id === base && e.entityId === pref.entityId) : undefined;
  return selected ?? entries.find(e => e.entityId === base)!;
}

export function selectAppearance(entry: TravellerAppearance): void {
  const { id, entityId } = entry;
  preference = id === entityId ? null : { id, entityId };
  try {
    if (preference) localStorage.setItem(key, JSON.stringify(preference));
    else localStorage.removeItem(key);
  } catch { /* The in-memory preference remains valid for this session. */ }
}

export function clearAppearanceOverride(): void {
  preference = null;
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

export async function prepareAppearance(entry: TravellerAppearance, scope: 'world' | 'preview' = 'world',
  signal?: AbortSignal): Promise<void> {
  const model = getHdModel(entry.entityId);
  if (model) {
    if (model.kind !== 'traveller' || model.rig !== 'humanoid') throw new Error('Invalid HD traveller rig');
    await Promise.all([prepareHd(entry.entityId, scope, signal), prepareResidents()]);
    return;
  }
  if (entry.entityId !== entry.id) throw new Error('Unregistered traveller appearance');
  await prepareTraveller(entry.id);
}
