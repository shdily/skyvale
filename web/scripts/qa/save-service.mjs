// Run with playwright-core and Chromium. Set SAVE_QA_CHROMIUM to select a browser.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const origin = 'http://127.0.0.1:5199';
const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.SAVE_QA_CHROMIUM ?? (existsSync(windowsChrome) ? windowsChrome : undefined);
const moduleSource = readFileSync(new URL('../../src/app/SaveService.ts', import.meta.url), 'utf8');
const moduleJs = ts.transpileModule(moduleSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage();
  await page.route(`${origin}/__save-service-qa__`, (route) => route.fulfill({
    contentType: 'text/html', body: '<title>SaveService QA</title>',
  }));
  await page.route(`${origin}/save-service.js`, (route) => route.fulfill({
    contentType: 'application/javascript', body: moduleJs,
  }));
  await page.goto(`${origin}/__save-service-qa__`);
  const checks = await page.evaluate(async () => {
    const { SaveService, readLegacyJson } = await import('/save-service.js');
    const databaseName = `save-qa-${crypto.randomUUID()}`;
    const checks = [];
    const assert = (condition, message) => {
      if (!condition) throw new Error(message);
      checks.push(message);
    };
    const rejects = async (promise) => {
      try { await promise; return false; } catch { return true; }
    };
    const validate = (value) => value !== null && typeof value === 'object' && Number.isSafeInteger(value.count)
      && Array.isArray(value.victories) && Array.isArray(value.captures);
    const fresh = () => ({ count: 0, victories: [], captures: [] });
    const options = { databaseName, schemaVersion: 1, validate, createDefault: fresh, debounceMs: 1000 };
    const legacyKey = `${databaseName}-legacy`;
    const initial = { ...fresh(), count: 7 };
    localStorage.setItem(legacyKey, JSON.stringify(initial));
    const first = new SaveService({ ...options, readLegacy: () => readLegacyJson(legacyKey) });
    const second = new SaveService(options);
    assert((await first.load()).count === 7, 'Legacy local record migrated');
    assert(JSON.stringify(readLegacyJson(legacyKey)) === JSON.stringify(initial), 'Legacy record unchanged');
    await Promise.all([
      first.update((state) => ({ ...state, count: state.count + 1 }), { immediate: true }),
      second.update((state) => ({ ...state, count: state.count + 2 }), { immediate: true }),
    ]);
    assert((await second.load()).count === 10, 'Concurrent reducers retain both updates');

    const background = { ...fresh(), count: 11 };
    first.schedule(background);
    background.count = 101;
    assert((await first.flush()).count === 11, 'Debounced snapshot captured at schedule time');
    const stopped = first.update(() => { throw new Error('abort'); }, { immediate: true });
    assert(await rejects(stopped), 'Thrown reducer rejects the transaction');
    assert((await second.load()).count === 11, 'Failed transaction leaves previous snapshot unchanged');

    const sameReward = { count: 12, victories: ['mimic'], captures: ['mimic-spark'] };
    await first.flush(sameReward);
    const reward = await second.load();
    assert(reward.victories[0] === 'mimic' && reward.captures[0] === 'mimic-spark', 'Victory and capture are committed together');
    await first.flush({ ...sameReward, count: 13 });
    const exported = await first.exportJson();
    assert(JSON.parse(exported).schemaVersion === 1, 'JSON export contains version metadata');
    assert(await rejects(first.importJson(exported.replace('"count": 13', '"count": 99'))), 'Tampered import fails checksum');
    assert((await first.importJson(exported)).count === 13, 'Export round-trips');

    const rawDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const slots = await new Promise((resolve, reject) => {
      const tx = rawDatabase.transaction('saveSlots', 'readwrite');
      const store = tx.objectStore('saveSlots');
      const request = store.getAll();
      request.onsuccess = () => {
        const row = request.result.find((item) => item.key === 'main');
        store.put({ ...row, envelope: { ...row.envelope, checksum: 'corrupt' } });
      };
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
    rawDatabase.close();
    assert(slots.length === 4, 'Main plus three rolling backups are stored');
    const recovered = await second.load();
    assert(recovered.count === 12 && recovered.captures.length === 1, 'Corrupt primary rolls back to previous valid backup');
    assert((await first.load()).count === 12, 'Recovered primary is visible to other readers');

    const upgraded = new SaveService({
      ...options, schemaVersion: 2,
      validate: (value) => validate(value) && value.competition === false,
      migrate: (value, version) => version === 1 && validate(value) ? { ...value, competition: false } : null,
    });
    assert((await upgraded.load()).competition === false, 'Older schema migrated in IndexedDB');
    assert(await rejects(first.load()), 'Older app cannot overwrite a newer schema');
    assert((await upgraded.importJson(exported)).count === 13, 'Export from older schema imports through migration');

    const visibilitySnapshot = { ...(await upgraded.load()), count: 14 };
    upgraded.schedule(visibilitySnapshot);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
    // Let the event's own commit complete. An observer with its own connection
    // reads durable state before the one-second debounce could have fired.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const observer = new SaveService({
      ...options, schemaVersion: 2,
      validate: (value) => validate(value) && value.competition === false,
    });
    assert((await observer.load()).count === 14, 'Visibility change flushes pending progress');
    await observer.close();

    const photo = `${databaseName}.png`;
    await upgraded.savePhoto(photo, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]));
    assert((await upgraded.listPhotos()).includes(photo), 'OPFS photo is listed');
    assert((await upgraded.readPhoto(photo)).size === 4, 'OPFS photo is readable');
    await upgraded.deletePhoto(photo);
    assert((await upgraded.readPhoto(photo)) === null, 'OPFS photo is removable');
    await Promise.all([first.close(), second.close(), upgraded.close()]);
    return checks;
  });
  console.log(checks.join('\n'));
} finally {
  await browser.close();
}
