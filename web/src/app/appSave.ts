import { playtest } from './playtest';
import { SaveService, readLegacyJson, readLocalSetting } from './SaveService';

const LEGACY_KEYS = {
  game: 'mtlab.game.v1',
  atlas: 'mtlab.progress.v1',
  checkpoint: 'mtlab.world.checkpoint.v1',
  quests: 'mtlab.world.quests.v1',
} as const;

type SaveRecord = keyof typeof LEGACY_KEYS;
type AppSave = Partial<Record<SaveRecord, object>> & { weather?: string };

function isRecord(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validate(value: unknown): value is AppSave {
  if (!isRecord(value)) return false;
  const save = value as AppSave;
  return Object.keys(save).every(key => {
    if (key === 'weather') return typeof save.weather === 'string';
    return Object.hasOwn(LEGACY_KEYS, key) && isRecord(save[key as SaveRecord]);
  });
}

function legacySave(): AppSave {
  if (playtest) return {};
  const save: AppSave = {};
  for (const key of Object.keys(LEGACY_KEYS) as SaveRecord[]) {
    const value = readLegacyJson(LEGACY_KEYS[key]);
    if (isRecord(value)) save[key] = value;
  }
  const weather = readLocalSetting('mtlab.world.weather');
  if (weather) save.weather = weather;
  return save;
}

export const appSave = new SaveService<AppSave>({
  databaseName: playtest ? 'echo-isles-playtest' : 'echo-isles',
  schemaVersion: 1,
  validate,
  createDefault: () => ({}),
  readLegacy: legacySave,
});

let current: AppSave = legacySave();
let replacing = false;

// A blocked IndexedDB open is not evidence of an empty database. Until
// verified, localStorage is only a fallback for this in-memory session.
interface Recovery {
  baseline: string;
  pending?: Promise<void>;
}
let recovery: Recovery | undefined;

export async function loadAppSave(): Promise<void> {
  try {
    current = await appSave.load().catch(() => appSave.load());
    recovery = undefined;
  } catch {
    recovery ??= { baseline: JSON.stringify(current) };
  }
}

// Compare and write atomically. If the real slot differs, leave it intact
// until reload. Multiple saves during a retry share a single transaction.
function recoverSession(state: Recovery): Promise<void> {
  let written: AppSave | undefined;
  return state.pending ??= appSave.update(durable => {
    if (state !== recovery || JSON.stringify(durable) !== state.baseline) return durable;
    written = current;
    return written;
  }, { immediate: true }).then(() => {
    if (!written || state !== recovery) return;
    recovery = undefined;
    if (!replacing && current !== written) appSave.schedule(current);
  }).catch(error => {
    state.pending = undefined;
    throw error;
  });
}

export function readSaveRecord<K extends keyof AppSave>(key: K): AppSave[K] {
  return current[key];
}

export function writeSaveRecord<K extends keyof AppSave>(key: K, value: NonNullable<AppSave[K]>, immediate = false): void {
  if (replacing) return;
  current = { ...current, [key]: value };
  if (recovery) {
    void recoverSession(recovery).catch(() => { /* Retry on the next write or export. */ });
    return;
  }
  // Assemble the whole live payload before forcing a save so simultaneous
  // progression updates and automatic terrain checkpoints stay in one transaction.
  appSave.schedule(current);
  if (immediate) void appSave.flush().catch(() => { /* SaveService retains pending snapshots. */ });
}

export async function exportAppSave(): Promise<string> {
  if (recovery) await recoverSession(recovery);
  return appSave.exportJson();
}

export async function importAppSave(text: string): Promise<void> {
  replacing = true;
  try {
    current = await appSave.importJson(text);
    recovery = undefined;
    // The caller reloads after a successful import. Ignore final pagehide
    // writes from the superseded world while the imported save takes effect.
  } catch (error) {
    replacing = false;
    throw error;
  }
}
