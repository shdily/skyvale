import { petRounds } from './pet-rounds.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:4296/';
const viewport = { width: 844, height: 390 };
const realm = process.argv[2] ?? 'dawn-cavern';
const routes = {
  'dawn-cavern': {
    name: '萤晶洞窟', entry: [-62, -94, 0], spawnZ: 48, arenaZ: -40, target: '晶背岩熊',
    knowledge: { data: true }, equipped: 'seedbell', abilityLabel: '协力追击',
    shards: 65, xp: 180, companion: 'cavern-spark', relic: 'relic-cavern-core',
    traverse: traverseCavern, stickReleases: 4,
  },
  'waterfall-grotto': {
    landing: [189.36676607422, 190.36075059865],
    name: '飞瀑花庭', entry: [194, 190, -Math.PI * 0.35], spawnZ: 46, arenaZ: -38, target: '铃潮飞鳐',
    knowledge: { data: true, training: true, evaluation: true }, equipped: 'swift', abilityLabel: '乘风飞行',
    shards: 80, xp: 230, companion: 'foam-fin', relic: 'relic-foam-wings',
    traverse: traverseGrotto, stickReleases: 4,
  },
  'mirror-illusion': {
    name: '月镜水廊', entry: [148, -40, 0], spawnZ: 46, arenaZ: -40, target: '月镜灵狐',
    knowledge: { data: true, training: true, evaluation: true }, quizSolved: { '2.1': true, '2.2': true },
    equipped: 'shale', abilityLabel: '展开护罩',
    shards: 90, xp: 260, companion: 'prism-moth', relic: 'relic-prism-charm',
    traverse: traverseMirror, stickReleases: 6,
  },
  'tide-echo-ruins': {
    name: '潮汐圣殿', entry: [432, -62, 0], spawnZ: 50, arenaZ: -44, target: '曜冠狮鹫',
    landing: [432, -58.8],
    knowledge: { data: true, training: true, evaluation: true, regularization: true, finetuning: true, alignment: true, architecture: true },
    defeatedEnemies: { 'boss-entropy-overlord': true }, companions: { seedbell: 1, shale: 1, swift: 1 },
    equipped: 'seedbell', abilityLabel: '协力追击',
    shards: 140, xp: 380, companion: 'astral-echo', relic: 'relic-astrolabe-seal',
    traverse: traverseRuins, stickReleases: 9, abilityUses: 3, switches: 2,
  },
};
const route = routes[realm];
assert.ok(Object.hasOwn(routes, realm), `Choose one of ${Object.keys(routes).join(', ')}.`);
const out = process.env.ECHO_TRAVERSAL_OUT && join(process.env.ECHO_TRAVERSAL_OUT, realm);
if (out) await mkdir(out, { recursive: true });
const clearGate = process.env.ECHO_CLEAR_GATE === '1';
const initialXp = 500;
const report = { url, realm, viewport, cpuThrottle: 4, steps: [], errors: [] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const browserContext = await browser.newContext({ viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
await browserContext.addInitScript(({ knowledge, quizSolved, defeatedEnemies, companions, equipped, xp }) => {
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
  if (!sessionStorage.getItem('sanctuary-traversal-seed')) {
    sessionStorage.setItem('sanctuary-traversal-seed', 'set');
    localStorage.setItem('mtlab.game.v1', JSON.stringify({
      xp, cores: 0, knowledge, quizSolved, defeatedEnemies, talkedNpcs: { 'npc-turing': true },
      companions, activeCompanion: equipped, upgrades: { cannon: 2, shield: 2 },
    }));
  }
  window.sanctuaryQATouches = { stick: 0, ability: 0, strike: 0, switch: 0 };
  document.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch' || !event.isTrusted) return;
    const button = event.target.closest?.('button');
    if (button?.matches('.adventure-controls__stick')) window.sanctuaryQATouches.stick++;
    if (button?.matches('.world__companion-ability')) window.sanctuaryQATouches.ability++;
    if (button?.matches('.adventure-controls__strike')) window.sanctuaryQATouches.strike++;
    if (button?.closest('[aria-label="秘境原位状态"]') && button.textContent.trim().startsWith('切换 ')) {
      window.sanctuaryQATouches.switch++;
    }
  }, true);
}, {
  knowledge: route.knowledge, quizSolved: route.quizSolved ?? {}, defeatedEnemies: route.defeatedEnemies ?? {},
  companions: route.companions ?? { [route.equipped]: 1 }, equipped: route.equipped, xp: initialXp,
});
const page = await browserContext.newPage();
page.setDefaultTimeout(18000);
page.on('pageerror', error => report.errors.push(error.message));
page.on('console', event => {
  if (event.type() === 'error' || /shader error|GL_INVALID|context lost/i.test(event.text())) {
    report.errors.push(event.text());
  }
});
const cdp = await browserContext.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Emulation.setDeviceMetricsOverride', {
  ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, mobile: true, deviceScaleFactor: 1,
  screenOrientation: { type: 'landscapePrimary', angle: 90 },
});
const hud = page.getByRole('region', { name: '秘境原位状态' });
const stick = page.getByRole('button', { name: '移动摇杆' });
const companionAction = page.locator('.world__companion-actions .world__companion-ability');
const where = () => page.evaluate(() => ({ ...window.__worldPerf }));
async function photo(name) {
  if (!out) return;
  const file = name + '.png';
  await page.screenshot({ path: join(out, file), timeout: 8000 });
  return file;
}
async function record(label, position) {
  const frame = { label, ...(position ?? await where()), cue: await hud.getByRole('status').textContent() };
  report.steps.push(frame);
  frame.file = await photo(String(report.steps.length).padStart(2, '0'));
}

async function walk(label, predicate, threshold, direction = [0, -1]) {
  const rect = await stick.boundingBox();
  assert.ok(rect, 'The touch joystick must be visible.');
  const point = { id: 1, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  report.currentStep = label;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ ...point,
        x: point.x + direction[0] * rect.width * 0.35, y: point.y + direction[1] * rect.width * 0.35 }],
    });
    await page.waitForFunction(predicate, threshold, { timeout: 25000 });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await record(label);
}

async function shatterWall(wallZ, count) {
  await walk(`Crystal wall ${count} stops forward movement`, stoppedAtAssistWall, wallZ);
  await hud.getByText(new RegExp('击碎晶壁.*' + (count - 1) + '/2')).waitFor();
  report.currentStep = 'Use assist on crystal wall ' + count;
  await companionAction.tap({ timeout: 22000 });
  if (count === 1) await hud.getByText(/击碎晶壁.*1\/2/).waitFor();
  else await hud.getByText(/踩亮中央绿环/).waitFor();
  await record('Crystal wall ' + count + ' shattered through assist HUD');
}

function stoppedAtAssistWall(wallZ) {
  const p = window.__worldPerf;
  return p.z > wallZ + 1.1 && p.z < wallZ + 3.1 && p.speed < 0.12;
}

async function flyAcrossGap(number, southEdge, northEdge, landing) {
  await walk(`Gap ${number} stops forward movement`, edge => {
    const p = window.__worldPerf;
    return p.z >= edge - 0.01 && p.z < edge + 0.55 && p.speed < 0.12;
  }, northEdge);
  report.currentStep = `Use companion flight above gap ${number}`;
  await companionAction.tap({ timeout: 22000 });
  const midflight = await page.waitForFunction(({ from, to }) => {
    const p = window.__worldPerf;
    return p.z < from && p.z > to && p.y > 1 ? { ...p } : false;
  }, { from: northEdge, to: southEdge });
  await record(`Gap ${number} crossed aloft`, await midflight.jsonValue());
  report.currentStep = `Land across gap ${number}`;
  const landed = await page.waitForFunction(({ z, y }) => {
    const p = window.__worldPerf;
    return Math.abs(p.x) < 0.05 && Math.abs(p.z - z) < 0.05 && Math.abs(p.y - y) < 0.02 ? { ...p } : false;
  }, landing);
  await record(`Gap ${number} landed on far bank`, await landed.jsonValue());
}

async function traverseCavern() {
  await shatterWall(26, 1);
  await shatterWall(-4, 2);
  await walk('Step on central green ring and enable stable gradient mode', () =>
    window.__worldPerf.sanctuaryMode === 1 && window.__worldPerf.z < -16.4, null);
  await hud.getByText(/迎战晶背岩熊/).waitFor();
}

async function traverseGrotto() {
  await flyAcrossGap(1, 12.6, 24.4, { z: 10.2, y: 0.32 });
  await walk('Step on central green ring and enable 3×3 edge detection', () => {
    const p = window.__worldPerf;
    return p.sanctuaryMode === 1 && Math.hypot(p.x, p.z - 6.2) < 2;
  }, null);
  const mode = hud.getByRole('button', { name: '3×3 局部边缘核', exact: true, pressed: true });
  await mode.waitFor();
  await hud.getByText(/乘风飞至深礁台/).waitFor();
  await flyAcrossGap(2, -24.4, -10.6, { z: -26.8, y: 0.85 });
}

async function shieldThroughCurtain(obstacle, positionZ) {
  await walk(`${obstacle} repels the player without a guard`, curtainZ => {
    const p = window.__worldPerf;
    const message = document.querySelector('.toast-stack')?.textContent;
    return p.z > curtainZ + 3.6 && p.z < curtainZ + 4.2 && p.speed < 0.12 && message?.includes('棘光阻路');
  }, positionZ);
  report.currentStep = `Activate companion guard before ${obstacle}`;
  await companionAction.tap({ timeout: 22000 });
  await walk(`${obstacle} crossed with companion guard`, curtainZ =>
    window.__worldPerf.z < curtainZ - 2, positionZ);
}

async function traverseMirror() {
  await hud.getByText(/0\.42G 低重幻境/).waitFor();
  await hud.getByText(/穿过棘光幕.*0\/2/).waitFor();
  await shieldThroughCurtain('Thorn curtain 1', 22);
  await hud.getByText(/穿过棘光幕.*1\/2/).waitFor();
  await shieldThroughCurtain('Thorn curtain 2', -8);
  await hud.getByText(/踩亮青色符环/).waitFor();
  await walk('Step on central cyan ring and enable long-range self-attention', () => {
    const p = window.__worldPerf;
    return p.sanctuaryMode === 1 && Math.hypot(p.x, p.z + 18) < 2;
  }, null);
  await hud.getByRole('button', { name: '跨距自注意力', exact: true, pressed: true }).waitFor();
  await hud.getByText(/净化月镜灵狐/).waitFor();
}

async function switchCompanion(abilityLabel) {
  report.currentStep = `Equip a companion for ${abilityLabel}`;
  const button = hud.getByRole('button', { name: new RegExp(`^切换 .*${abilityLabel}`) });
  const label = await button.innerText();
  await button.tap();
  await companionAction.filter({ hasText: abilityLabel }).waitFor();
  await record(label);
}

async function traverseRuins() {
  await hud.getByText(/残响台 I ·/).waitFor();
  await walk('Overfit wall stops forward movement', stoppedAtAssistWall, 26);
  report.currentStep = 'Use companion assist on the overfit wall';
  await companionAction.tap();
  await hud.getByText(/残响台 II ·/).waitFor();
  await record('Overfit wall shattered through assist HUD');

  await switchCompanion('展开护罩');
  await shieldThroughCurtain('Gradient storm', 2);
  await hud.getByText(/残响台 III ·/).waitFor();
  await switchCompanion('乘风飞行');
  await flyAcrossGap(1, -34.4, -21.6, { z: -37.2, y: 1.1 });

  await walk('Move right toward the golden ring', () => window.__worldPerf.x > 5.4, null, [1, 0]);
  await walk('Step on the golden ring and enable stable convergence', () => {
    const p = window.__worldPerf;
    return p.sanctuaryMode === 2 && Math.hypot(p.x - 5.8, p.z + 40) < 2;
  }, null);
  const stableMode = hud.getByRole('button', { name: '收敛稳定态', exact: true, pressed: true });
  await stableMode.waitFor();
  await walk('Walk south beyond the ring row', () => window.__worldPerf.z < -42.7, null);
  await walk('Return to the arena centreline without changing mode', () => window.__worldPerf.x < 0.45, null, [-1, 0]);
  await stableMode.waitFor();
}

function readGame(key = 'game') {
  return page.evaluate(key => new Promise((resolve, reject) => {
    const connection = indexedDB.open('echo-isles');
    connection.onerror = () => reject(connection.error);
    connection.onsuccess = () => {
      const db = connection.result;
      const tx = db.transaction('saveSlots', 'readonly');
      const slot = tx.objectStore('saveSlots').get('main');
      tx.oncomplete = () => { db.close(); resolve(slot.result?.envelope.payload[key]); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), key);
}

async function readClear() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const game = await readGame();
    if (game?.sanctuaries?.[realm]?.cleared) return game;
    await page.waitForTimeout(140);
  }
  throw new Error('Sanctuary victory was not saved.');
}

try {
  await page.goto(url + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0, null, { timeout: 85000 });
  await page.waitForFunction(() => window.__worldShaderWarmupDone, null, { timeout: 85000 });
  report.bundle = await page.evaluate(() => performance.getEntriesByType('resource')
    .find(entry => /\/WorldPage-[^/]+\.js$/.test(entry.name))?.name);
  const portal = page.locator('.world__interact-prompt').filter({ hasText: route.name });
  report.currentStep = 'Find and touch the outdoor entrance';
  await page.evaluate(entry => window.__worldPlacePlayer(...entry), route.entry);
  await portal.waitFor();
  report.disabledTools = await page.evaluate(() => {
    const names = Object.keys(window).filter(key => key.startsWith('__world') && typeof window[key] === 'function');
    for (const key of names) Object.defineProperty(window, key, { value: undefined, writable: false });
    return names;
  });
  assert.ok(report.disabledTools.includes('__worldPlacePlayer'));
  report.entrance = { ...await where(), file: await photo('00-entrance') };
  await portal.tap();
  await page.waitForFunction(id => window.__worldPerf?.sanctuaryId === id, realm);
  await hud.waitFor({state:'visible'});
  assert.equal(await hud.getByText('低配降级', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.__worldPerf.sanctuaryLowSpec), false);
  const spawn = await where();
  assert.deepEqual([spawn.x, spawn.z, spawn.sanctuaryMode], [0, route.spawnZ, 0]);
  await record('Touch portal to enter at standard spawn');
  await companionAction.waitFor();
  assert.ok((await companionAction.innerText()).startsWith(route.abilityLabel));
  await route.traverse();
  await walk('Walk into elite arena', approachZ => window.__worldPerf.z < approachZ && Math.abs(window.__worldPerf.x) < 1.5, route.arenaZ);
  await page.locator('.world__target-head').filter({ hasText: route.target }).waitFor();
  report.arenaReached = true;

  report.currentStep = 'Read the saved balance before the elite battle';
  const beforeFight = await readGame();
  report.outdoorSaveDuringVisit = await readGame('checkpoint');
  assert.ok(beforeFight && !beforeFight.sanctuaries?.[realm]?.cleared);
  report.beforeFight = { cores: beforeFight.cores, xp: beforeFight.xp, discovered: Object.keys(beforeFight.discovered ?? {}) };
  report.currentStep = 'Defeat the elite in a companion duel';
  await petRounds(page,report,photo,true);
  await page.waitForFunction(() => window.__worldPerf.sanctuaryCleared);
  const game = await readClear();
  report.reward = {
    cores: game.cores, xp: game.xp, shardsGained: game.cores - beforeFight.cores, xpGained: game.xp - beforeFight.xp,
    clear: game.sanctuaries[realm], companion: route.companion, relic: route.relic,
  };
  assert.equal(game.sanctuaries[realm].clears, 1);
  assert.equal(game.companions[route.companion], 1);
  assert.equal(game.relics[route.relic], true);
  assert.equal(report.reward.shardsGained, route.shards);
  assert.equal(report.reward.xpGained, route.xp);
  await record('Touch battle clear saved in IndexedDB');
  if (clearGate) {
    await walk('Walk to the exit beyond the arena', z => window.__worldPerf.z < z,
      realm === 'tide-echo-ruins' ? -55.3 : -48.2);
    report.currentStep = 'Touch the unlocked exit';
    const exit = page.locator('.world__interact-prompt').filter({ hasText: '离开' + route.name });
    await exit.waitFor();
    report.gate = { ...await where(), file: await photo('exit-gate') };
    await exit.tap();
  } else {
    report.currentStep = 'Return to archipelago through sanctuary HUD';
    await hud.getByRole('button', { name: '返回群岛' }).tap();
  }
  await page.waitForFunction(() => window.__worldPerf.sanctuaryId === null);
  report.returned = { ...await where(), file: await photo('outdoors') };
  const [rx, rz] = route.landing ?? [route.entry[0], route.entry[1] + 3.2];
  const atLanding = p => p && Math.hypot(p.x - rx, p.z - rz) < 0.15;
  assert.ok(atLanding(report.returned), 'Return must use the outdoor portal landing');
  report.touches = await page.evaluate(() => window.sanctuaryQATouches);
  assert.ok(report.touches.stick >= route.stickReleases && report.touches.strike >= 1);
  assert.equal(report.touches.ability, route.abilityUses ?? 2);
  assert.equal(report.touches.switch, route.switches ?? 0);
  if (process.env.ECHO_CHECK_RELOAD === '1') {
    report.currentStep = 'Validate the checkpoint written during the fight';
    assert.ok(atLanding(report.outdoorSaveDuringVisit), 'Local arena coordinates leaked into the outdoor save');
    report.currentStep = 'Revisit, walk inside, wait for autosave and reload from IndexedDB';
    await portal.tap();
    await page.waitForFunction(id => window.__worldPerf?.sanctuaryId === id, realm);
    await walk('Move inside before reload', z => window.__worldPerf.z < z, route.spawnZ - 6);
    await page.waitForTimeout(3300);
    report.revisitCheckpoint = await readGame('checkpoint');
    assert.ok(atLanding(report.revisitCheckpoint));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0,
      null, { timeout: 85000 });
    report.resumed = { ...await where(), file: await photo('resumed') };
    assert.equal(report.resumed.sanctuaryId, null);
    assert.ok(atLanding(report.resumed), 'Reload must restore the same safe footing as the exit');
    assert.equal((await readGame()).sanctuaries[realm].clears, 1);
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
  delete report.currentStep;
} catch (error) {
  report.passed = false;
  report.failure = error.stack;
  await photo('failure').catch(() => {});
  report.lastPosition = await where().catch(() => null);
  report.lastHud = await hud.textContent({ timeout: 1000 }).catch(() => null);
  report.touches = await page.evaluate(() => window.sanctuaryQATouches).catch(() => null);
  process.exitCode = 1;
} finally {
  await browser.close();
  if (out) await writeFile(join(out, 'journey.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
