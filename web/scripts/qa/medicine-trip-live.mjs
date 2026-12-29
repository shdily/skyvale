// node --single-threaded scripts/qa/medicine-trip-live.mjs --self-test
// node scripts/qa/medicine-trip-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json result.json]
// One imported adventure profile. No purchases of finished medicine or injected battle states.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createRequire, registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const args = process.argv.slice(2);
const { values } = parseArgs({ args: args.map((arg, i) =>
  arg === '--json' && (!args[i + 1] || args[i + 1].startsWith('--')) ? '--json=-' : arg), options: {
  'web-root': { type: 'string' }, 'self-test': { type: 'boolean' }, url: { type: 'string' },
  'executable-path': { type: 'string' }, touch: { type: 'boolean' }, json: { type: 'string' },
} });
const root = values['web-root'] ? pathToFileURL(resolve(values['web-root']) + '/') : new URL('../../', import.meta.url);
const qa = file => import(new URL('scripts/qa/' + file, root).href);
const { committed } = await qa('adventure-save.mjs');
const { actionPanel, waitAction, pauseAction, readAction, fleeAction } = await qa('action-campaign.mjs');
const cpu = !!values['self-test'] || !values.url;
const touch = !!values.touch;
const subject = 'apothecary-carp', region = 'qinglan-meadow', tonic = 'power-tonic';
const starter = { 'bell-resonance': 1, 'cure-poison': 1 };
const profile = {
  xp: 500, cores: 42, travellerId: 'rowan', companions: { foundation: 1 }, activeCompanion: 'foundation',
  inventory: starter, roster: { instances: [
    { uid: subject, speciesId: 'scale-fry', nickname: '朝露', level: 12, evs: {}, source: 'wild' },
  ], party: [subject] },
};
const buys = [['emberroot', '赤芯根', 2, 16], ['sunberry', '阳蜜果', 4, 20]];
const bill = {
  start: [42, starter], emberroot: [26, { ...starter, emberroot: 2 }],
  sunberry: [6, { ...starter, emberroot: 2, sunberry: 4 }],
  crafted: [0, { ...starter, [tonic]: 2 }], used: [0, { ...starter, [tonic]: 1 }],
};
const report = { passed: false, mode: cpu ? 'cpu' : touch ? 'touch' : 'desktop', stage: 'import', saves: [], errors: [] };
function verify(game, phase) {
  assert.deepEqual([game.cores, game.inventory], bill[phase], phase);
  assert.deepEqual(game.roster.party, [subject]);
  assert.deepEqual(game.roster.instances.map(p => [p.uid, p.speciesId, p.level]), [[subject, 'scale-fry', 12]]);
  for (const item of [game, game.roster.instances[0]]) {
    assert.equal(item.boosts, undefined);
    assert.equal(item.itemCd, undefined);
  }
}

// In-memory production save service. Exercise the single-dose cooldown, live
// save before retreat, and the leftover dose in a fresh, unbuffed encounter.
async function selfTest() {
  const src = new URL('src/', root);
  const hooks = registerHooks({
    resolve(id, ctx, next) {
      if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
      if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
      if (!id.startsWith(src.href)) return next(id, ctx);
      if (!/\.(ts|json)$/.test(id)) id += '.ts';
      return { url: id, format: 'module', shortCircuit: true, importAttributes: {} };
    },
    load(url, ctx, next) {
      if (!url.startsWith(src.href)) return next(url, ctx);
      const raw = readFileSync(new URL(url), 'utf8');
      const source = url.endsWith('.json') ? 'const data=' + raw + ';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(raw.replaceAll('import.meta.env', '({DEV:false,MODE:"production"})'), { mode: 'transform', sourceUrl: url });
      return { source, format: 'module', shortCircuit: true };
    },
  });
  const { appSave, loadAppSave, writeSaveRecord } = await import('@/app/appSave');
  const { readGame, refreshGameState, getGameSnapshot, recordWildSighting } = await import('@/app/gameState');
  const { buyItem, useItemInBattle } = await import('@/world/state/inventory');
  const { craftItem } = await import('@/world/state/workshop');
  const { readRoster, fieldParty, getPetSkills, bumpEncounterSeq } = await import('@/world/state/rosterState');
  const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter');
  const { rollEncounter } = await import('@/world/rpg/wildEncounter');
  const { spawnWildFoe, beginWorldBattle } = await import('@/world/combat/worldBattle');
  const { wildMatch } = await import('@/world/combat/actionMatches');
  const { ActionEngine } = await import('@/world/combat/actionEngine');
  const { medicineGate, medicineChoice, resolveMedicine, boostScale, boostLabel } = await import('@/world/combat/battleItems');
  const storage = new Map();
  appSave.transact = async writes => appSave.readAndWrite({
    put: slot => storage.set(slot.key, structuredClone(slot)), delete: key => storage.delete(key),
  }, [...storage.values()], writes);
  async function saved(phase) {
    await appSave.flush();
    const { payload, revision } = storage.get('main').envelope;
    verify(payload.game, phase);
    report.saves.push({ phase, revision });
    return revision;
  }
  function encounter(seed) {
    const snapshot = getGameSnapshot();
    const event = rollEncounter(region, seed, { playerLevel: snapshot.level, timeSlot: 'day' });
    assert.ok(event);
    bumpEncounterSeq();
    recordWildSighting(event.speciesId, false, event.level);
    const roster = readRoster(snapshot.roster);
    const team = fieldParty(roster).map(pet => {
      const slot = getPetSkills(pet.uid, roster);
      return prepareRosterFighter(pet, slot.loadout, slot.book, slot.upgrades);
    });
    return new ActionEngine(wildMatch(beginWorldBattle(team, spawnWildFoe(event))), undefined, medicineGate(useItemInBattle));
  }
  try {
    report.stage = 'raw materials and two paid crafts';
    await loadAppSave();
    writeSaveRecord('game', { ...readGame(), ...structuredClone(profile) });
    refreshGameState();
    await saved('start');
    for (const [id, , count] of buys) {
      assert.ok(buyItem('shop-herbs', id, count, 0).ok);
      await saved(id);
    }
    assert.equal(craftItem(tonic, 3, 0).ok, false);
    assert.ok(craftItem(tonic, 2, 0).ok);
    const crafted = await saved('crafted');
    report.stage = 'live encounter and one reserved dose';
    const battle = encounter(73);
    const pet = battle.state.player.team[0];
    assert.equal(pet.id, subject);
    const dose = id => ({ kind: 'item', item: medicineChoice(pet, id, getGameSnapshot().inventory) });
    assert.equal(battle.command(dose('cure-poison')), false);
    assert.equal(battle.command(dose('bell-resonance')), false);
    const preview = resolveMedicine(pet, 0, dose(tonic).item);
    assert.ok(preview.ok);
    assert.match(preview.text, /1\.3 倍，持续 3 秒/);
    const before = await saved('crafted');
    assert.ok(before > crafted);
    assert.ok(battle.command(dose(tonic)));
    assert.equal(battle.state.itemCd, 4);
    assert.equal(boostScale(pet, 'attack', 0), 1.3);
    assert.equal(battle.command(dose(tonic)), false);
    assert.ok(battle.command({ kind: 'skill', index: 0 }));
    const used = await saved('used');
    assert.ok(used > before);
    battle.advance(3.05);
    assert.equal(battle.result(), null);
    assert.ok(battle.state.damage > 0);
    report.damage = battle.state.damage;
    assert.equal(boostScale(pet, 'attack', battle.state.time), 1);
    assert.ok(battle.state.itemCd > 0);
    assert.ok(!battle.command(dose(tonic)));
    assert.ok(battle.command({ kind: 'flee' }));
    assert.equal(await saved('used'), used);
    report.stage = 'reload without cooldown or attack boost';
    await loadAppSave();
    refreshGameState();
    verify(getGameSnapshot(), 'used');
    const next = encounter(84);
    const ally = next.state.player.team[0];
    assert.equal(next.state.itemCd, 0);
    assert.equal(boostLabel(ally, 0), '');
    const last = medicineChoice(ally, tonic, getGameSnapshot().inventory);
    assert.equal(last.stock, 1);
    assert.ok(resolveMedicine(ally, 0, last).ok);
    await saved('used');
    report.effect = { stat: 'attack', multiplier: 1.3, seconds: 3, cooldown: 4, left: last.stock };
  } finally {
    await appSave.close();
    hooks.deregister();
  }
}

async function live(page, url) {
  const el = selector => page.locator(selector);
  const hit = node => touch ? node.tap() : node.click();
  const tap = (parent, name) => hit(parent.getByRole('button', { name, exact: true }));
  const close = () => hit(el('.overlay:not(.overlay--parked) > .dialog .dialog__head .icon-btn:visible'));
  const landing = el('.pc__landing'), shop = el('.merchant'), receipt = shop.locator('.mr-receipt');
  const encounter = el('.wild-encounter'), arena = el(actionPanel);
  const key = id => arena.locator('[data-action="' + id + '"]');
  const drug = id => arena.locator('.ah-list [data-item="' + id + '"]');
  async function boot(reload = false) {
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    const world = el('.world.world--adventure[data-game-mode=adventure]');
    await world.waitFor({ timeout: 150000 });
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0
      && !document.querySelector('.world__loading'), null, { timeout: 150000 });
    await el('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
    assert.notEqual(await world.getAttribute('data-playtest'), 'true');
    assert.deepEqual(report.errors, []);
  }
  async function saved(phase, after = -1) {
    const limit = Date.now() + 20000;
    let slot;
    do {
      slot = await page.evaluate(committed);
      if (slot?.game?.roster?.instances?.some(p => p.uid === subject) && slot.revision > after
        && slot.game.cores === bill[phase][0] && slot.game.inventory?.[tonic] === bill[phase][1][tonic]) {
        assert.equal(slot.schema, 1);
        verify(slot.game, phase);
        report.saves.push({ stage: report.stage, phase, revision: slot.revision });
        return slot.revision;
      }
      await page.waitForTimeout(100);
    } while (Date.now() < limit);
    throw Error('Missing committed ' + phase + ': ' + JSON.stringify(slot?.game?.inventory));
  }
  async function menu(name) {
    const dial = el('.world__travel-toggle').first();
    if (await dial.getAttribute('aria-expanded') !== 'true') await hit(dial);
    await hit(el('#world-travel-actions button[aria-label^="' + name + '"]'));
  }
  async function openShop() {
    await menu('伙伴中心');
    await hit(landing.locator('.pc__tab[data-page="shop"]'));
    await tap(shop.locator('.mr-filter'), '杜衡的草药行');
  }
  async function leaveShop() {
    await close();
    await landing.waitFor();
    await close();
    await landing.waitFor({ state: 'hidden' });
  }
  async function entry(id, name) {
    await hit(shop.locator('.mr-entry[data-item="' + id + '"]'));
    await receipt.waitFor();
    assert.equal((await receipt.locator('h3').innerText()).trim(), name);
  }
  async function batch(count, total) {
    for (let i = 1; i < count; i++) await tap(receipt, '增加数量');
    assert.equal(parseInt(await receipt.locator('.mr-picker output').innerText(), 10), count);
    assert.equal(Number(await receipt.locator('.mr-ledger .mr-price').innerText()), total);
  }
  async function openBattle() {
    await menu('野外探索');
    await hit(el('.survey-map__site[data-site="' + region + '"]'));
    await hit(encounter.locator('[data-partner-battle]'));
    const initial = await waitAction(page, { mode: 'wild' });
    assert.equal(initial.activeId, subject);
    assert.equal(initial.itemCd, 0);
    assert.doesNotMatch(await arena.locator('[data-read=playerstatus]').innerText(), /攻×/);
    return pauseAction(page, touch);
  }
  async function preview(count) {
    await hit(key('bag'));
    await arena.locator('.ah-case').waitFor();
    assert.equal(await drug('bell-resonance').count(), 0);
    assert.equal(await arena.locator('.ah-list [data-item]').count(), 2);
    await hit(drug('cure-poison'));
    assert.ok(await key('use').isDisabled());
    await hit(drug(tonic));
    assert.equal(await drug(tonic).getAttribute('aria-pressed'), 'true');
    assert.equal(await drug(tonic).locator('small').innerText(), '×' + count);
    assert.match(await arena.locator('.ah-detail strong').innerText(), /1\.3 倍，持续 3 秒/);
    assert.ok(await key('use').isEnabled());
  }
  async function retreat() {
    await fleeAction(page, touch);
    await encounter.waitFor();
    await close();
    await encounter.waitFor({ state: 'hidden' });
  }

  await boot();
  let revision = await saved('start');
  await openShop();
  for (const [id, name, count, total] of buys) {
    report.stage = 'buy ' + id;
    await entry(id, name);
    await batch(count, total);
    await tap(receipt, '购买' + name);
    await receipt.locator('.mr-notice[data-ok=true]').waitFor();
    revision = await saved(id, revision);
    const back = receipt.locator('.mr-back');
    if (await back.isVisible()) await hit(back);
  }
  report.stage = 'craft two from purchased ingredients';
  await tap(shop.locator('.mr-nav'), '药剂台');
  assert.equal(await shop.getAttribute('data-mode'), 'craft');
  await entry(tonic, '赤曜药剂');
  await batch(2, 6);
  for (const n of [2, 4]) assert.equal(await receipt.locator('.mr-needs strong[aria-label="持有 ' + n + '，需要 ' + n + '"]').count(), 1);
  await tap(receipt, '调制赤曜药剂');
  await receipt.locator('.mr-review').waitFor();
  await tap(receipt, '确认调制赤曜药剂');
  await receipt.locator('.mr-notice[data-ok=true]').waitFor();
  revision = await saved('crafted', revision);
  await leaveShop();

  report.stage = 'cancel medicine in wild match';
  const paused = await openBattle();
  await preview(2);
  await hit(key('back'));
  await key('resume').waitFor();
  assert.equal((await readAction(page)).time, paused.time);
  revision = await saved('crafted', revision);

  report.stage = 'use one, verify active effect and committed stock before retreat';
  await preview(2);
  await hit(key('use'));
  // Read the first live frame that shows both timers. Do not wait for IndexedDB
  // before checking a three-second effect.
  const frame = await page.waitForFunction(selector => {
    const panel = document.querySelector(selector);
    if (panel?.dataset.status !== 'live') return false;
    const status = panel.querySelector('[data-read=playerstatus]')?.textContent ?? '';
    const cd = Number(panel.querySelector('[data-read=bag]')?.textContent);
    if (!status.includes('攻×1.3') || !(cd > 0)) return false;
    return { status, cd, uid: panel.dataset.activeId };
  }, actionPanel, { timeout: 8000 });
  report.effect = await frame.jsonValue();
  assert.equal(report.effect.uid, subject);
  assert.ok(report.effect.cd <= 4);
  await hit(key('attack'));
  const fired = await readAction(page);
  assert.ok(fired.player.team[fired.active].cooldowns[0] > 0 && fired.itemCd > 1,
    'The partner did not fire while the tonic was active');
  report.effect.attackAt = fired.time;
  const cooling = await pauseAction(page, touch);
  assert.ok(cooling.itemCd > 0 && await key('bag').isDisabled());
  revision = await saved('used', revision);
  report.stage = 'withdraw with no refund';
  await retreat();
  assert.ok(await saved('used') >= revision);

  report.stage = 'reload, revisit apothecary and open a fresh battle';
  await boot(true);
  assert.ok(await saved('used') >= revision);
  await openShop();
  await entry(tonic, '赤曜药剂');
  assert.match(await receipt.locator('.mr-feature').innerText(), /持有\s*1\s*\/\s*99/);
  assert.ok(await receipt.getByRole('button', { name: '购买赤曜药剂', exact: true }).isDisabled());
  await leaveShop();
  await openBattle();
  await preview(1);
  await hit(key('back'));
  await key('resume').waitFor();
  await retreat();
  await saved('used', revision);
  assert.deepEqual(report.errors, []);
}

let browser;
try {
  if (cpu) await selfTest();
  else {
    const url = new URL(values.url);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
    url.searchParams.set('playtest', '0');
    url.hash = '/world';
    const { chromium } = createRequire(new URL('package.json', root))('playwright');
    const exe = values['executable-path'] ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
    const viewport = touch ? { width: 844, height: 390 } : { width: 1440, height: 900 };
    const context = await browser.newContext({
      viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch, locale: 'zh-CN',
      storageState: { cookies: [], origins: [{ origin: url.origin, localStorage: [
        { name: 'mtlab.game.v1', value: JSON.stringify(profile) },
      ] }] },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.setDefaultNavigationTimeout(150000);
    page.on('pageerror', e => report.errors.push(report.stage + ' ' + e.message));
    page.on('console', message => {
      if (message.type() === 'error' || /GL_INVALID|context lost/i.test(message.text())) report.errors.push(message.text().slice(0, 260));
    });
    await live(page, url);
  }
  report.stage = 'complete';
  report.passed = true;
} catch (error) {
  report.failure = String(error);
  throw error;
} finally {
  await browser?.close();
  const text = JSON.stringify(report, null, 2);
  console.log(text);
  if (values.json && values.json !== '-') await writeFile(values.json, text + '\n');
}
