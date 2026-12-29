const SAVE_FORMAT = 'echo-isles-save';
const STORE = 'saveSlots';
const MAIN_KEY = 'main';
const BACKUP_KEYS = ['backup-1', 'backup-2', 'backup-3'] as const;

interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  schemaVersion: number;
  revision: number;
  savedAt: number;
  payload: unknown;
  checksum: string;
}

interface SaveSlot {
  key: string;
  envelope: SaveEnvelope;
}

interface ValidSave<T> {
  key: string;
  envelope: SaveEnvelope;
  value: T;
}

interface SaveServiceOptions<T> {
  schemaVersion: number;
  validate: (value: unknown) => value is T;
  createDefault: () => T;
  readLegacy?: () => T | null;
  migrate?: (value: unknown, fromVersion: number) => T | null;
  databaseName?: string;
  debounceMs?: number;
  onError?: (error: unknown) => void;
}

interface PendingWrite<T> {
  apply: (value: T) => T;
  retryAfterStorageFailure: boolean;
  resolve?: (value: T) => void;
  reject?: (error: unknown) => void;
}

const checksumTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function checksum(fields: Omit<SaveEnvelope, 'checksum'>): string {
  const text = JSON.stringify([fields.format, fields.schemaVersion, fields.revision, fields.savedAt, fields.payload]);
  const bytes = new TextEncoder().encode(text);
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ checksumTable[(crc ^ byte) & 255];
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

/** The only localStorage read path for pre-IndexedDB game records. */
export function readLegacyJson(key: string): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw === null || raw === undefined ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readLocalSetting(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}

export function writeLocalSetting(key: string, value: string): void {
  try { globalThis.localStorage?.setItem(key, value); } catch { /* Settings are best-effort. */ }
}

function parseEnvelope(value: unknown): SaveEnvelope | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<SaveEnvelope>;
  if (item.format !== SAVE_FORMAT || typeof item.checksum !== 'string' || !('payload' in item)
      || !Number.isSafeInteger(item.schemaVersion) || Number(item.schemaVersion) < 1
      || !Number.isSafeInteger(item.revision) || Number(item.revision) < 1
      || !Number.isSafeInteger(item.savedAt) || Number(item.savedAt) < 0) return null;
  const envelope = item as SaveEnvelope;
  try {
    return checksum(envelope) === envelope.checksum ? envelope : null;
  } catch {
    return null;
  }
}

/** One logical record may contain several progress domains that must commit together. */
export class SaveService<T> {
  private readonly options: SaveServiceOptions<T>;
  private readonly pending: PendingWrite<T>[] = [];
  private database: Promise<IDBDatabase> | null = null;
  private tail: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listening = false;

  constructor(options: SaveServiceOptions<T>) {
    if (!Number.isSafeInteger(options.schemaVersion) || options.schemaVersion < 1) {
      throw new Error('存档版本必须是正整数。');
    }
    this.options = options;
  }

  load(): Promise<T> {
    return this.flush();
  }

  schedule(snapshot: T): void {
    const value = this.validateCopy(snapshot);
    const write = { apply: () => value, retryAfterStorageFailure: true };
    // Replace consecutive snapshots in this pending batch instead of holding every frame in memory.
    const last = this.pending.at(-1);
    if (last?.retryAfterStorageFailure) this.pending[this.pending.length - 1] = write;
    else this.pending.push(write);
    this.armTimer();
  }

  /** The reducer runs against the latest durable state inside the write transaction. */
  update(reducer: (value: T) => T, { immediate = false } = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      this.pending.push({ apply: reducer, retryAfterStorageFailure: false, resolve, reject });
      if (immediate) void this.flush().catch(this.reportError);
      else this.armTimer();
    });
  }

  async flush(snapshot?: T): Promise<T> {
    return this.validateCopy((await this.commit(snapshot)).payload);
  }

  exportJson(): Promise<string> {
    return this.commit().then((entry) => JSON.stringify(entry, null, 2));
  }

  /** Accept versioned backups and leave the current record untouched when validation fails. */
  async importJson(text: string): Promise<T> {
    let imported: unknown;
    try { imported = JSON.parse(text); } catch { throw new Error('存档文件不是有效的 JSON。'); }
    const envelope = parseEnvelope(imported);
    if (!envelope) throw new Error('存档格式或校验和无效。');
    const value = this.readValue(envelope);
    if (value === null) throw new Error('存档数据和当前版本不兼容。');
    // A rejected import must never enter the retry queue for autosaves.
    // The same transaction still commits any pending work and the replacement.
    return this.update(() => value, { immediate: true });
  }

  async savePhoto(name: string, photo: Blob): Promise<void> {
    this.checkPhotoName(name);
    const handle = await (await this.photoDirectory()).getFileHandle(name, { create: true });
    const writer = await handle.createWritable();
    try {
      await writer.write(photo);
      await writer.close();
    } catch (error) {
      try { await writer.abort(); } catch { /* The stream may already be closed. */ }
      throw error;
    }
  }

  async readPhoto(name: string): Promise<File | null> {
    this.checkPhotoName(name);
    try { return await (await (await this.photoDirectory()).getFileHandle(name)).getFile(); }
    catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return null;
      throw error;
    }
  }

  async listPhotos(): Promise<string[]> {
    const directory = await this.photoDirectory() as FileSystemDirectoryHandle & {
      values(): AsyncIterable<FileSystemHandle>;
    };
    const photos: string[] = [];
    for await (const entry of directory.values()) if (entry.kind === 'file') photos.push(entry.name);
    return photos.sort();
  }

  async deletePhoto(name: string): Promise<void> {
    this.checkPhotoName(name);
    try { await (await this.photoDirectory()).removeEntry(name); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
    }
  }

  async close(): Promise<void> {
    try {
      if (this.pending.length) await this.flush();
      else await this.tail;
    }
    finally {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
      if (this.listening) {
        document.removeEventListener('visibilitychange', this.onVisibility);
        globalThis.removeEventListener('pagehide', this.onPageHide);
        this.listening = false;
      }
      const database = this.database;
      this.database = null;
      if (database) await database.then((db) => db.close(), () => undefined);
    }
  }

  private readonly reportError = (error: unknown) => { this.options.onError?.(error); };

  private readonly onPageHide = () => {
    if (this.pending.length) void this.flush().catch(this.reportError);
  };

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') this.onPageHide();
  };

  private attachLifecycle(): void {
    if (this.listening || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibility);
    globalThis.addEventListener('pagehide', this.onPageHide);
    this.listening = true;
  }

  private armTimer(): void {
    this.attachLifecycle();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush().catch(this.reportError), this.options.debounceMs ?? 420);
  }

  private validateCopy(value: unknown): T {
    const data: unknown = JSON.parse(JSON.stringify(value));
    if (!this.options.validate(data)) throw new Error('应用存档数据校验失败。');
    return data;
  }

  private readValue(envelope: SaveEnvelope): T | null {
    if (envelope.schemaVersion > this.options.schemaVersion) throw new Error('请使用能读取此存档版本的应用。');
    const value = envelope.schemaVersion === this.options.schemaVersion
      ? envelope.payload : this.options.migrate?.(envelope.payload, envelope.schemaVersion);
    return this.options.validate(value) ? value : null;
  }

  private commit(snapshot?: T): Promise<SaveEnvelope> {
    this.attachLifecycle();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (snapshot !== undefined) {
      const value = this.validateCopy(snapshot);
      this.pending.push({ apply: () => value, retryAfterStorageFailure: true });
    }
    const result = this.tail.then(async () => {
      // Detach before awaiting IndexedDB. New snapshots cannot replace writes in flight.
      const writes = this.pending.splice(0);
      try {
        const committed = await this.transact(writes);
        for (const write of writes) write.resolve?.(this.validateCopy(committed.payload));
        return committed;
      } catch (error) {
        this.pending.unshift(...writes.filter((write) => write.retryAfterStorageFailure));
        for (const write of writes) write.reject?.(error);
        throw error;
      }
    });
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  private open(): Promise<IDBDatabase> {
    if (this.database) return this.database;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('当前浏览器无法打开本地存档数据库。'));
        return;
      }
      let blocked = false;
      const request = globalThis.indexedDB.open(this.options.databaseName ?? 'echo-isles', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('其他页面占用存档数据库。'));
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) {
          database.close();
          return;
        }
        database.onversionchange = () => {
          database.close();
          this.database = null;
        };
        resolve(database);
      };
    });
    this.database = opening;
    void opening.catch(() => { if (this.database === opening) this.database = null; });
    return opening;
  }

  private async transact(writes: readonly PendingWrite<T>[]): Promise<SaveEnvelope> {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE, 'readwrite', { durability: 'strict' });
      const store = tx.objectStore(STORE);
      const request = store.getAll() as IDBRequest<SaveSlot[]>;
      let result: SaveEnvelope;
      let failure: unknown;
      request.onsuccess = () => {
        try { result = this.readAndWrite(store, request.result, writes); }
        catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('存档事务已取消。'));
    });
  }

  private readAndWrite(store: IDBObjectStore, slots: readonly SaveSlot[], writes: readonly PendingWrite<T>[]): SaveEnvelope {
    const valid: ValidSave<T>[] = [];
    for (const slot of slots) {
      const envelope = parseEnvelope(slot.envelope);
      if (!envelope || (slot.key !== MAIN_KEY && envelope.schemaVersion > this.options.schemaVersion)) continue;
      let value: T | null;
      try { value = this.readValue(envelope); } catch (error) {
        if (envelope.schemaVersion > this.options.schemaVersion) throw error;
        continue;
      }
      if (value !== null) valid.push({ key: slot.key, envelope, value });
    }
    valid.sort((a, b) => b.envelope.revision - a.envelope.revision);
    const current = valid.find((entry) => entry.key === MAIN_KEY) ?? valid[0];
    const legacy = slots.length === 0 ? this.options.readLegacy?.() : null;
    const original = this.validateCopy(current?.value ?? (this.options.validate(legacy) ? legacy : this.options.createDefault()));
    const originalJson = JSON.stringify(original);
    const proposed = this.validateCopy(writes.reduce((state, write) => write.apply(state), original));
    const changed = !current || JSON.stringify(proposed) !== originalJson || current.envelope.schemaVersion !== this.options.schemaVersion;
    if (!changed && current?.key === MAIN_KEY) return current.envelope;

    const fields = {
      format: SAVE_FORMAT,
      schemaVersion: this.options.schemaVersion,
      revision: (valid[0]?.envelope.revision ?? 0) + 1,
      savedAt: Date.now(),
      payload: proposed,
    } as const;
    const next: SaveEnvelope = changed ? { ...fields, checksum: checksum(fields) } : current!.envelope;
    const revisions = new Set<number>([next.revision]);
    const backups: SaveEnvelope[] = [];
    for (const entry of valid) {
      if (revisions.has(entry.envelope.revision)) continue;
      revisions.add(entry.envelope.revision);
      backups.push(entry.envelope);
      if (backups.length >= BACKUP_KEYS.length) break;
    }
    store.put({ key: MAIN_KEY, envelope: next } satisfies SaveSlot);
    BACKUP_KEYS.forEach((key, index) => {
      const envelope = backups[index];
      if (envelope) store.put({ key, envelope } satisfies SaveSlot);
      else store.delete(key);
    });
    return next;
  }

  private async photoDirectory(): Promise<FileSystemDirectoryHandle> {
    if (!globalThis.navigator?.storage?.getDirectory) throw new Error('当前浏览器无法使用照片存储。');
    const root = await globalThis.navigator.storage.getDirectory();
    return root.getDirectoryHandle('echo-isles-photos', { create: true });
  }

  private checkPhotoName(name: string): void {
    if (!name || name.length > 120 || name === '.' || name === '..' || /[\x00-\x1f\x7f/\\]/u.test(name)) {
      throw new Error('照片名称无效。');
    }
  }
}
