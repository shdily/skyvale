import { DEFAULT_COMPANION_ID, MODEL_COMPANIONS, type CompanionId } from './modelCompanions';

export const PARTY_SIZE = 6;
type Ranks = Readonly<Record<string, number>>;

// Imported saves can reference pets no longer in the species list. Preserve the
// relative order of known, available entries. A missing order means automatic.
export function readParty(value: unknown, ranks: Ranks, unlocked = false): CompanionId[] | undefined {
  if (!Array.isArray(value)) return;
  const ids = new Set<CompanionId>();
  for (const item of value) {
    const pet = MODEL_COMPANIONS.find(p => p.id === item);
    if (pet && (unlocked || ranks[pet.id] > 0)) ids.add(pet.id);
    if (ids.size === PARTY_SIZE) break;
  }
  return ids.size ? [...ids] : undefined;
}

// The editor and combat must agree even just after a capture. Unfilled slots
// use the legacy order. Field travel never displaces a manually placed pet.
export function battleParty(ranks: Ranks, active: string | null, order?: readonly CompanionId[]) {
  const slots = readParty(order, ranks) ?? [];
  const fallback = MODEL_COMPANIONS.filter(p => ranks[p.id] > 0 && !slots.includes(p.id))
    .sort((a,b) => Number(b.id === active) - Number(a.id === active)
      || Number(b.id === DEFAULT_COMPANION_ID) - Number(a.id === DEFAULT_COMPANION_ID)
      || ranks[b.id] - ranks[a.id]);
  return [...slots, ...fallback.slice(0, PARTY_SIZE - slots.length).map(p => p.id)];
}

export function placeInParty(team: readonly CompanionId[], slot: number, id: CompanionId) {
  const next = team.slice();
  const previous = team.indexOf(id);
  if (previous >= 0) next[previous] = team[slot];
  next[slot] = id;
  return next;
}
