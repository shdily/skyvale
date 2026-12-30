// Node 24, from web/: node scripts/qa/checkpoint-recovery.mjs OLD_55CD960_URL CURRENT_URL OUT
// The previous server's revision is an operator-supplied input, not inferred from
// game text. Even ab5ea05 already has both obstacles. Only the FIRST case is an
// actual previous-build save. The other two simulate coordinates, never history.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';

const sourceRef = '55cd960a8eb7c18354f7b62ec6afb03e7326ffe4';
const tower = [448, -30], headwall = [-82.4, 134.7], realLanding = [448, -25.5];
const cases = [
  { id: 'actual', source: 'original committed IndexedDB main slot', point: realLanding, key: 'ArrowDown' },
  { id: 'tower', source: 'simulated tower coordinate on source payload copy', point: tower, key: 'ArrowUp' },
  { id: 'headwall', source: 'simulated rock coordinate on source payload copy', point: headwall, key: 'ArrowUp' },
];
const distance = (a, [x, z]) => Math.hypot(a.x - x, a.z - z);
const coords = ({ x, z }) => [x, z];
function worldUrl(base) {
  const url = new URL(base);
  assert.match(url.protocol, /^https?:$/);
  url.searchParams.set('playtest', '0');
  url.hash = '/world';
  return url.href;
}

function geometry(id, from, to) {
  const offset = distance(to, coords(from));
  if (id === 'headwall') {
    assert.ok(offset > 7 && offset <= 27, 'Expected nearby recovery outside the new spur');
    return { offset };
  }
  const clearance = distance(to, [448, -42]);
  assert.ok(clearance >= 16.45, 'Tower plinth still obstructs the recovered checkpoint');
  if (id === 'actual') assert.deepEqual(coords(to), coords(from), 'A valid real save must not move');
  else assert.ok(offset > 0 && offset < 10, 'Expected local recovery outside the tower');
  return { offset, clearance };
}

// Cross-version names and titles may change. Persisted IDs, ranks, balances,
// the discovered story location and existing quest state must survive exactly.
function progress({ payload: { game, quests } }) {
  assert.ok(game?.discovered?.['3.6'] === true, 'No durable discovery from the old build');
  assert.ok(Number.isSafeInteger(game.xp) && game.xp > 0);
  assert.ok(Number.isSafeInteger(game.cores) && game.cores > 0);
  assert.equal(game.activeCompanion, 'prism-moth');
  assert.equal(game.companions[game.activeCompanion], 1);
  const { xp, cores, companions, activeCompanion, discovered, defeatedEnemies, talkedNpcs, quizSolved,
    upgrades, sanctuaries, relics, fieldTrials, hallSeals, forgettingTrialPassed } = game;
  for (const field of [defeatedEnemies, talkedNpcs, quizSolved, upgrades, sanctuaries, relics, fieldTrials, hallSeals]) {
    assert.ok(field && typeof field === 'object' && !Array.isArray(field));
  }
  return { xp, cores, companions, activeCompanion, discovered, defeatedEnemies, talkedNpcs, quizSolved,
    upgrades, sanctuaries, relics, fieldTrials, hallSeals, forgettingTrialPassed, quests };
}
function summary(record) {
  const { format, schemaVersion, revision, checksum, payload } = record;
  assert.equal(format, 'echo-isles-save');
  assert.equal(schemaVersion, 1);
  assert.match(checksum, /^[0-9a-f]{8}$/);
  assert.ok(Number.isSafeInteger(revision) && revision > 0);
  return { format, schemaVersion, revision, checksum, checkpoint: payload.checkpoint,
    keys: Object.keys(payload).sort(), gameKeys: Object.keys(payload.game).sort() };
}
function copiedPayload(record, [x, z]) {
  const payload = structuredClone(record.payload);
  Object.assign(payload.checkpoint, { x, z });
  return payload;
}
function stableHud({ level, xp, cores, companionRank, mission, sanctuaryId }) {
  return { level, xp, cores, companionRank, mission, sanctuaryId };
}
function checkSample(view, record, reference) {
  const { xp, cores, companions, activeCompanion } = progress(record);
  assert.deepEqual(coords(view), coords(record.payload.checkpoint), 'Committed checkpoint differs from live feet');
  assert.equal(view.xp, xp);
  assert.equal(view.cores, cores);
  assert.equal(view.companionRank, companions[activeCompanion]);
  assert.equal(view.mission, '1/14', 'The first story objective must remain active');
  assert.ok(Number.isSafeInteger(view.level) && view.level >= 1);
  assert.equal(view.sanctuaryId, null);
  assert.ok(view.companion && view.rank);
  if (reference) assert.deepEqual(stableHud(view), stableHud(reference));
}

// A read-only transaction, never creating an empty slot when the game failed to save.
async function readMain() {
  if (!(await indexedDB.databases()).some(db => db.name === 'echo-isles')) return null;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('echo-isles');
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('saveSlots', 'readonly');
      const slot = tx.objectStore('saveSlots').get('main');
      tx.oncomplete = () => { db.close(); resolve(slot.result?.envelope ?? null); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
async function committedAt(page, view, minimumRevision = 1) {
  let last;
  // Wait for a real 2.5 s checkpoint tick and the asynchronous save debounce.
  for (let n = 0; n < 40; n++) {
    last = await page.evaluate(readMain);
    const point = last?.payload.checkpoint;
    if (last?.revision >= minimumRevision && point?.x === view.x && point.z === view.z && last.payload.game) return last;
    await page.waitForTimeout(250);
  }
  assert.fail('No durable checkpoint at ' + coords(view) + ', last=' + JSON.stringify(last?.payload.checkpoint));
}
async function ready(page) {
  await page.waitForFunction(() => window.__worldShaderWarmupDone &&
    window.__worldPerf?.active + window.__worldPerf?.dormant > 0, null, { timeout: 60000 });
  await page.waitForTimeout(750);
}
async function sample(page) {
  return page.evaluate(() => {
    const { x, z, sanctuaryId } = window.__worldPerf;
    const read = selector => document.querySelector(selector)?.textContent?.trim();
    const rank = read('.world__rank-chip');
    const xp = document.querySelector('.world__xp-bar')?.title;
    const companion = read('.world__companion-actions');
    const mission = read('.world__mission-bearing')?.match(/主线\s*(\d+\/\d+)/)?.[1];
    return { x, z, sanctuaryId, rank, level: Number(rank?.match(/LV\.\s*(\d+)/i)?.[1]),
      xp: Number(xp?.match(/(\d+)\s*XP/i)?.[1]), cores: Number(read('.world__cores-pill')),
      companion, companionRank: Number(companion?.match(/(\d+)\s*阶/)?.[1]), mission };
  });
}

// Serve the actual project's save modules in an otherwise blank page on the
// target origin. No private checksum helper, manual IDB write, boot-time patch
// or game hook is involved in importing or generating a backup.
async function saveModules() {
  const modules = new Map();
  for (const name of ['SaveService', 'playtest', 'appSave']) {
    const src = await readFile(new URL('../../src/app/' + name + '.ts', import.meta.url), 'utf8');
    modules.set(name, stripTypeScriptTypes(src));
  }
  return modules;
}
async function transfer(page, modules, target, source, replacement) {
  const folder = new URL('/__checkpoint_qa__/', target);
  const pattern = url => url.origin === folder.origin && url.pathname.startsWith(folder.pathname);
  await page.route(pattern, route => {
    const name = new URL(route.request().url()).pathname.slice(folder.pathname.length);
    if (!name) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">' });
    if (!modules.has(name)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: modules.get(name) });
  });
  await page.goto(folder.href + '?playtest=0');
  assert.equal(await page.evaluate(readMain), null, 'Each import must use an empty target database');
  const result = await page.evaluate(async ({ raw, point }) => {
    const { appSave, importAppSave, exportAppSave } = await import(new URL('appSave', location.href).href);
    try {
      await importAppSave(raw);
      const imported = JSON.parse(await exportAppSave());
      if (!point) return { imported };
      const [x, z] = point;
      const invalid = JSON.parse(raw);
      Object.assign(invalid.payload.checkpoint, { x, z });
      let rejection;
      try { await importAppSave(JSON.stringify(invalid)); }
      catch (error) { rejection = error.message; }
      if (!rejection?.includes('校验和')) throw Error('Tampered coordinates passed checksum validation');
      if (JSON.stringify(imported) !== JSON.stringify(JSON.parse(await exportAppSave()))) {
        throw Error('A rejected backup changed the imported slot');
      }
      await appSave.update(save => ({ ...save, checkpoint: { ...save.checkpoint, x, z } }), { immediate: true });
      const generated = JSON.parse(await exportAppSave());
      return { imported, generated, rejection };
    } finally { await appSave.close(); }
  }, { raw: JSON.stringify(source), point: replacement });
  await page.unroute(pattern);
  assert.deepEqual(result.imported.payload, source.payload, 'An import changed original payload values or keys');
  if (replacement) {
    assert.deepEqual(result.generated.payload, copiedPayload(source, replacement), 'Only x and z may change');
    assert.ok(result.generated.revision > result.imported.revision);
    assert.notEqual(result.generated.checksum, result.imported.checksum);
  }
  assert.deepEqual(await page.evaluate(readMain), result.generated ?? result.imported);
  return result;
}

async function run([oldBase, newBase, out, ...rest]) {
  assert.ok(oldBase && newBase && out && !rest.length,
    'Usage: node scripts/qa/checkpoint-recovery.mjs OLD_55CD960_URL CURRENT_URL OUT');
  const oldUrl = worldUrl(oldBase), currentUrl = worldUrl(newBase);
  assert.notEqual(oldUrl, currentUrl, 'Use separate previous and current builds');
  const report = { ok: false, expectedSourceRef: sourceRef, revisionEvidence: 'operator-supplied previous server',
    oldUrl, currentUrl, requested: tower, expectedLanding: realLanding, cases: [], errors: [] };
  await mkdir(out, { recursive: true });
  const modules = await saveModules();
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  async function inContext(label, fn) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    try {
      const page = await ctx.newPage();
      page.on('pageerror', error => report.errors.push({ label, error: error.message }));
      page.on('console', msg => { if (msg.type() === 'error') report.errors.push({ label, error: msg.text() }); });
      return await fn(page);
    } finally { await ctx.close(); }
  }
  try {
    const original = await inContext('previous', async page => {
      await page.goto(oldUrl);
      await ready(page);
      await page.evaluate(([x, z]) => window.__worldPlacePlayer(x, z, 0), tower);
      await page.waitForTimeout(2600);
      const before = report.before = await sample(page);
      assert.ok(distance(before, realLanding) < .2, 'Expected the corrected 55cd960 landing');
      const saved = await committedAt(page, before);
      report.saved = summary(saved);
      checkSample(before, saved);
      await page.reload();
      await ready(page);
      const reloaded = report.original = await sample(page);
      assert.deepEqual(reloaded, before);
      const durable = await committedAt(page, reloaded, saved.revision);
      assert.deepEqual(durable.payload, saved.payload, 'Source reload changed payload');
      checkSample(reloaded, durable);
      report.source = summary(durable);
      report.progress = progress(durable);
      return durable;
    });
    for (const test of cases) {
      const row = { ...test, simulated: test.id !== 'actual' };
      report.cases.push(row);
      let input = original;
      if (row.simulated) {
        const { generated, rejection } = await inContext(test.id + ' generator',
          page => transfer(page, modules, currentUrl, original, test.point));
        row.staleChecksumRejected = rejection;
        input = generated;
      }
      row.input = summary(input);
      await inContext(test.id, async page => {
        const { imported } = await transfer(page, modules, currentUrl, input);
        row.imported = summary(imported);
        await page.goto(currentUrl);
        await ready(page);
        const recovered = row.recovered = await sample(page);
        row.measurements = geometry(test.id, input.payload.checkpoint, recovered);
        const saved = await committedAt(page, recovered, imported.revision + Number(row.simulated));
        row.saved = summary(saved);
        assert.deepEqual(progress(saved), report.progress);
        checkSample(recovered, saved, report.original);
        await page.waitForTimeout(2200);
        await page.reload();
        await ready(page);
        const reloaded = row.reloaded = await sample(page);
        assert.deepEqual(reloaded, recovered, 'A second boot must not displace the player');
        const durable = await committedAt(page, reloaded, saved.revision);
        row.durable = summary(durable);
        assert.deepEqual(progress(durable), report.progress);
        assert.deepEqual(durable.payload.checkpoint, saved.payload.checkpoint);
        checkSample(reloaded, durable, report.original);
        // The real landing touches the north plinth. Step away from the wall.
        // Recovery candidates must additionally allow forward travel.
        await page.keyboard.down(test.key);
        try { await page.waitForTimeout(600); }
        finally { await page.keyboard.up(test.key); }
        row.walk = await sample(page);
        row.metres = distance(row.walk, coords(reloaded));
        assert.ok(row.metres > 1, test.id + ' failed to walk more than 1 m');
        assert.deepEqual(stableHud(row.walk), stableHud(reloaded));
        row.ok = true;
      });
    }
    assert.deepEqual(report.errors, []);
    report.ok = true;
    console.log('PASS checkpoint-recovery', report.cases.map(r => [r.id, r.measurements, r.metres]));
  } catch (error) {
    report.failure = error.stack;
    throw error;
  } finally {
    await browser.close();
    await writeFile(join(out, 'recovery.json'), JSON.stringify(report, null, 2) + '\n');
  }
}

// CPU-only checks exercise the QA assertions. They are not evidence of a browser
// run, a historical landing or successful persistence in IndexedDB.
async function selfTest() {
  const { registerHooks } = await import('node:module');
  const modules = await saveModules();
  const base = 'https://qa.invalid/__checkpoint_qa__/';
  const hooks = registerHooks({
    resolve(id, ctx, next) {
      if (id.startsWith(base) || ctx.parentURL?.startsWith(base)) {
        return { shortCircuit: true, url: new URL(id, base).href };
      }
      return next(id, ctx);
    },
    load(url, ctx, next) {
      if (!url.startsWith(base)) return next(url, ctx);
      return { shortCircuit: true, format: 'module', source: modules.get(url.slice(base.length)) };
    },
  });
  try {
    const { importAppSave } = await import(base + 'appSave');
    await assert.rejects(importAppSave('{"checksum":"stale"}'), /校验和/);
  } finally { hooks.deregister(); }
  const at = ([x, z]) => ({ x, z });
  const old = at(realLanding);
  geometry('actual', old, old);
  geometry('tower', at(tower), old);
  geometry('headwall', at(headwall), { x: -82.4, z: 145 });
  assert.throws(() => geometry('actual', old, { ...old, z: -25 }));
  assert.throws(() => geometry('tower', at(tower), { x: 448, z: -25.6 }));
  assert.throws(() => geometry('tower', at(tower), { x: 448, z: -20 }));
  for (const dx of [7, 27.1]) {
    assert.throws(() => geometry('headwall', { x: 0, z: 0 }, { x: dx, z: 0 }));
  }
  const game = { discovered: { '3.6': true }, activeCompanion: 'foundation', companions: { foundation: 1 },
    cores: 10, xp: 30, defeatedEnemies: {}, talkedNpcs: {}, quizSolved: {}, upgrades: {}, sanctuaries: {},
    relics: {}, fieldTrials: {}, hallSeals: {}, forgettingTrialPassed: false };
  const record = { payload: { game, checkpoint: { ...old, yaw: 0, trackId: 'preserve' }, quests: { stage: 1 } } };
  const snapshot = structuredClone(record);
  const copy = copiedPayload(record, headwall);
  assert.deepEqual(record, snapshot);
  assert.deepEqual(copy.checkpoint, { ...at(headwall), yaw: 0, trackId: 'preserve' });
  assert.deepEqual(progress({ payload: copy }), progress(record));
  copy.game.talkedNpcs.changed = true;
  assert.notDeepEqual(progress({ payload: copy }), progress(record));
  const hud = { ...old, xp: 30, cores: 10, level: 1, rank: 'initial', companion: 'old',
    companionRank: 1, mission: '1/14', sanctuaryId: null };
  checkSample({ ...hud, rank: 'updated', companion: 'new' }, record, hud);
  assert.throws(() => checkSample({ ...hud, level: 2 }, record, hud));
  assert.throws(() => checkSample({ ...hud, mission: '2/14' }, record, hud));
  assert.throws(() => checkSample({ ...hud, companionRank: 2 }, record, hud));
  assert.throws(() => checkSample({ ...hud, cores: 9 }, record, hud));
  assert.throws(() => checkSample({ ...hud, x: 447 }, record, hud));
  console.log('PASS checkpoint-recovery --self-test (assertions and module imports only)');
}

if (process.argv.length === 3 && process.argv[2] === '--self-test') await selfTest();
else await run(process.argv.slice(2));
