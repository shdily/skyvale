import { petRounds } from './pet-rounds.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const ending = process.argv.includes('--through-ending');
const deepTrials = ending || process.argv.includes('--deep-trials');
const secondGate = deepTrials || process.argv.includes('--through-second-gate');
const mirrorStations = secondGate || process.argv.includes('--mirror-stations');
const throughTitan = process.argv.includes('--through-titan') || mirrorStations;
const throughFirstGate = process.argv.includes('--through-first-gate') || throughTitan;
const resumeFinal = process.env.ECHO_QA_FINAL_SAVE;
assert.ok(!resumeFinal || ending);
const resumeDeep = resumeFinal || process.env.ECHO_QA_DEEP_SAVE;
assert.ok(!resumeDeep || deepTrials);
const resumeStations = resumeDeep || process.env.ECHO_QA_STATION_SAVE;
const resumeTitan = resumeStations || process.env.ECHO_QA_TITAN_SAVE;
const resume = resumeTitan || process.env.ECHO_QA_GATE_SAVE;
assert.ok(!resumeTitan || mirrorStations,'The titan snapshot starts the station route');
assert.ok(!resumeStations || secondGate,'Station snapshots start the second gate route');
assert.ok(!resume || throughTitan, 'Gate snapshots require --through-titan');
const manualEvaluation = process.argv.includes('--manual-evaluation');
const hudEvaluation = (throughFirstGate && !manualEvaluation) || process.argv.includes('--hud-evaluation');
const throughEvaluation = throughFirstGate || process.argv.includes('--through-evaluation');
const includeHydra = throughEvaluation || process.argv.includes('--hydra');
const requireChartLayout = throughEvaluation || process.argv.includes('--require-chart-clear');
const version = throughFirstGate || hudEvaluation ? 53 : throughEvaluation ? 50 : requireChartLayout ? 49 : includeHydra ? 48 : 45;
const route = ending ? 'ending' : deepTrials ? 'deep-trials' : secondGate ? 'second-gate' : mirrorStations ? 'mirror-stations'
  : throughTitan ? 'titan' : throughFirstGate ? (manualEvaluation ? 'first-gate-manual-evaluation' : 'first-gate')
  : hudEvaluation ? 'evaluation-hud' : throughEvaluation ? 'evaluation' : includeHydra ? 'hydra' : 'opening';
const port = 4256 + version;
const url = process.env.ECHO_QA_URL ?? `http://127.0.0.1:${port}/`;
const output = process.env.ECHO_QA_REPORT ?? `.ui-review/2026-12-07-gv${version}/campaign-${route}.json`;
assert.ok(!requireChartLayout || includeHydra, '--require-chart-clear requires --hydra.');
assert.ok(!hudEvaluation || throughEvaluation, '--hud-evaluation requires --through-evaluation.');
assert.ok(!manualEvaluation || (throughFirstGate && !hudEvaluation), '--manual-evaluation requires --through-first-gate without --hud-evaluation.');
await mkdir(dirname(output), { recursive: true });
const viewport = { width: 844, height: 390 };
const started = Date.now();
const report = { url, viewport, cpuThrottle: 4, startedAt: new Date(started).toISOString(), steps: [], errors: [] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const storageState = resume ? JSON.parse(await readFile(resume,'utf8')) : undefined;
if (storageState) {
  // Independent dist directories run on distinct loopback ports. Keep the
  // complete game state from the real run, without editing its payload.
  const origin = new URL(url);
  assert.equal(origin.hostname,'127.0.0.1');
  assert.equal(storageState.origins.length,1);
  assert.equal(new URL(storageState.origins[0].origin).hostname,'127.0.0.1');
  storageState.origins[0].origin = origin.origin;
}
const context = await browser.newContext({ viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
  storageState });
if (ending) {
  const { build } = await import('esbuild');
  const { outputFiles } = await build({
    stdin:{contents:"export { Raycaster } from 'three';",resolveDir:process.cwd()},
    bundle:true,write:false,format:'iife',globalName:'chartMath',
  });
  await context.addInitScript({content:outputFiles[0].text+'\nwindow.chartMath = chartMath;'});
}
await context.addInitScript(observeExhibit => {
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
  window.campaignQATouches = { pointerUps: 0, joystickReleases: 0 };
  document.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch' || !event.isTrusted) return;
    window.campaignQATouches.pointerUps++;
    if (event.target.closest?.('.adventure-controls__stick')) window.campaignQATouches.joystickReleases++;
  }, true);
  if (observeExhibit) {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer) return;
      const render = renderer.render;
      renderer.render = function(scene, camera) {
        // World frames go to the full HDR target. The canvas pass has an
        // orthographic camera and the planar reflections have their own view.
        const rt = this.getRenderTarget();
        if (camera.isPerspectiveCamera && rt?.depthTexture && rt.texture.type === 1016
          && rt.width === this.domElement.width && rt.height === this.domElement.height) {
          window.campaignQAExhibit = { scene, camera, output: this.domElement };
        }
        return render.call(this, scene, camera);
      };
    });
  }
}, includeHydra);
const page = await context.newPage();
report.models = [];
page.on('request',request => {
  const path = new URL(request.url()).pathname;
  if (/\.(glb|gltf|webp|jpe?g|png)$/i.test(path)) report.models.push(path);
});
page.setDefaultTimeout(18000);
page.on('pageerror', error => report.errors.push(error.message));
page.on('console', event => {
  if (event.type() === 'error' || /shader error|GL_INVALID|context lost/i.test(event.text())) report.errors.push(event.text());
});
const cdp = await context.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Emulation.setDeviceMetricsOverride', {
  ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, mobile: true, deviceScaleFactor: 1,
  screenOrientation: { type: 'landscapePrimary', angle: 90 },
});

const objective = page.getByRole('region', { name: '当前主线任务' });
const prompt = page.locator('.world__interact-prompt');
const stick = page.getByRole('button', { name: '移动摇杆' });
const elapsed = () => Math.round((Date.now() - started) / 10) / 100;
// Keep the live HUD, following camera and combat effects. No debug placement
// or movement changes. Write a location index even if a later route fails.
const journeyDir = process.env.ECHO_JOURNEY === '1' ? join(dirname(output),'journey') : null;
let journeyTimer, pendingFrame;
async function journeyFrame(label) {
  if (!journeyDir) return;
  if (pendingFrame) {
    if (!label) return;
    await pendingFrame;
  }
  pendingFrame = (async () => {
    const state = await page.evaluate(() => {
      const p = window.__worldPerf;
      if ((!p?.active && !p?.sanctuaryId) || document.querySelector('.world__loading')) return null;
      return {x:p.x,y:p.y,z:p.z,realm:p.sanctuaryId,weather:p.weather,
        touches:window.campaignQATouches.pointerUps,
        hud:document.querySelector('.world__main-objective')?.innerText};
    });
    if (!state) return;
    const prev = report.journey.at(-1);
    if (!label && prev && prev.touches === state.touches && prev.realm === state.realm &&
        Math.hypot(prev.x-state.x,prev.z-state.z) < 8 && elapsed()-prev.time < 4) return;
    const file = String(report.journey.length+1).padStart(4,'0')+'.jpg';
    const time = elapsed();
    const {data} = await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:91,fromSurface:true});
    await writeFile(join(journeyDir,file),Buffer.from(data,'base64'));
    report.journey.push({file,time,label:label ?? report.currentStep,...state});
    await writeFile(join(journeyDir,'index.json'),JSON.stringify(report.journey));
    return file;
  })();
  try { return await pendingFrame; } finally { pendingFrame = undefined; }
}
if (journeyDir) {
  await mkdir(journeyDir,{recursive:true});
  report.journey = [];
  journeyTimer = setInterval(() => journeyFrame().catch(error => {
    if (!/Execution context was destroyed/.test(error.message)) report.errors.push(error.message);
  }),550);
}
const write = async () => writeFile(output, JSON.stringify(report, null, 2));
const position = () => page.evaluate(() => {
  const { x, y, z, speed } = window.__worldPerf ?? {};
  return { x, y, z, speed };
});

function savedGame() {
  return page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(db => db.name === 'echo-isles')) return null;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('echo-isles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('saveSlots', 'readonly');
        const slot = tx.objectStore('saveSlots').get('main');
        tx.oncomplete = () => {
          db.close();
          const envelope = slot.result?.envelope;
          resolve(envelope ? { schemaVersion: envelope.schemaVersion, game: envelope.payload.game, checkpoint: envelope.payload.checkpoint } : null);
        };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  });
}

async function waitForSave(predicate) {
  const end = Date.now() + 9000;
  do {
    const save = await savedGame();
    if (save && predicate(save.game ?? {}, save.checkpoint)) return save;
    await page.waitForTimeout(140);
  } while (Date.now() < end);
  throw new Error('IndexedDB did not reach the expected campaign state.');
}

async function record(label, extra = {}) {
  const save = await savedGame();
  const game = save?.game ?? {};
  const step = {
    frame: await journeyFrame(label),
    label, at: new Date().toISOString(), elapsedSec: elapsed(), position: await position(),
    objective: await objective.isVisible() ? await objective.innerText() : null,
    save: {
      schemaVersion: save?.schemaVersion ?? null, cores: game.cores ?? null, xp: game.xp ?? null,
      knowledge: game.knowledge ?? {}, talkedNpcs: game.talkedNpcs ?? {}, defeatedEnemies: game.defeatedEnemies ?? {},
      quizSolved: game.quizSolved ?? {}, upgrades: game.upgrades ?? {}, companions: game.companions ?? {},
      sanctuaries: game.sanctuaries ?? {},
      activeCompanion: game.activeCompanion ?? null, checkpoint: save?.checkpoint ?? null,
      foundationTraining: game.companionTraining?.foundation?.summary ?? null,
    },
    ...extra,
  };
  report.steps.push(step);
  await write();
  return step;
}

async function toggleTravel(open) {
  const button=page.locator('.world__travel-toggle');
  if(await button.isVisible() && (await button.getAttribute('aria-expanded')==='true')!==open)await button.tap();
}

async function openMainRoute() {
  // The phone HUD keeps the sidebar switch inside the travel menu.
  if (await page.locator('.world[data-panels="folded"]').isVisible()) {
    await toggleTravel(true);
    await page.getByRole('button', { name: '展开侧栏', exact: true }).tap();
  }
  await toggleTravel(false);
  const button=objective.locator('.world__mission-bearing');
  await button.waitFor();
  if(await button.getAttribute('aria-expanded')==='false')await button.tap();
}

async function expectStep(number, title) {
  await openMainRoute();
  await objective.locator('.world__mission-bearing').getByText('主线 '+number+'/14',{exact:true}).waitFor();
  await objective.locator('.world__mission-route strong').filter({hasText:title}).waitFor();
}

async function walkToPrompt(name, routePlan, navigationHud = objective) {
  report.currentStep = `Follow the on-screen route to ${name}`;
  const wanted = prompt.filter({ hasText: name });
  const box = await stick.boundingBox();
  assert.ok(box, 'Touch joystick is missing.');
  const center = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const deadline = Date.now() + (routePlan ? 110000 : 85000);
  let sampleAt = 0;
  const navigation = [];
  const from = await position();
  let waypointIndex = 0;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
  try {
    while (!await wanted.isVisible() && Date.now() < deadline) {
      const route = await navigationHud.evaluate((root, waypoint) => {
        const arrow = root.querySelector('.world__objective-arrow');
        const hudAngle = Number(arrow?.style.transform.match(/rotate\(([-.\d]+)rad\)/)?.[1]);
        const { x, z, speed } = window.__worldPerf;
        if (!waypoint) return { angle: hudAngle, x, z, speed, hud: root.textContent };
        const { point, target } = waypoint;
        const camera = window.campaignQAExhibit?.camera;
        const cameraDirection = camera?.getWorldDirection(camera.position.clone());
        const detour = !root.querySelector('.world__detour-cue')?.hidden;
        const yaw = Number.isFinite(hudAngle) && !detour ? hudAngle - Math.atan2(target[0] - x, z - target[1])
          : cameraDirection ? Math.atan2(-cameraDirection.x, -cameraDirection.z) : 0;
        return { angle: Math.atan2(point[0] - x, z - point[1]) + yaw, x, z, speed,
          hud: root.textContent, waypoint: point, waypointDistance: Math.hypot(point[0] - x, point[1] - z) };
      }, routePlan?.waypoints[waypointIndex] ? { point: routePlan.waypoints[waypointIndex], target: routePlan.target } : null);
      if (route.waypointDistance < 1.2) waypointIndex++;
      if (Number.isFinite(route.angle)) {
        const length = box.width * 0.35;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...center,
          x: center.x + Math.sin(route.angle) * length, y: center.y - Math.cos(route.angle) * length,
        }] });
      }
      if (Date.now() >= sampleAt) {
        navigation.push({ elapsedSec: elapsed(), ...route });
        sampleAt = Date.now() + 750;
        const recent = navigation.slice(-11);
        if (recent.length === 11 && recent.every(point => point.speed < 0.1 &&
          Math.hypot(point.x - route.x, point.z - route.z) < 0.25)) break;
      }
      await page.waitForTimeout(90);
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    report.lastNavigation = { name, from, end: await position(), samples: navigation };
  }
  const arrival = await position();
  assert.ok(Math.hypot(arrival.x - from.x, arrival.z - from.z) > 2, `No grounded approach to ${name}.`);
  assert.ok(await wanted.isVisible(), `Ground route to ${name} stalled or expired before the nearby prompt appeared.`);
  await journeyFrame('到达 · '+name);
  await wanted.tap({ timeout: 3000 });
  return { from, arrival, samples: navigation };
}

async function setRangeByTouch(slider, target) {
  const box = await slider.boundingBox();
  assert.ok(box, 'Touch slider is missing.');
  const bounds = await slider.evaluate(element => ({ min: Number(element.min), max: Number(element.max) }));
  let lo = Math.ceil(box.x + 3);
  let hi = Math.floor(box.x + box.width - 3);
  let x = Math.round(lo + (hi - lo) * (target - bounds.min) / (bounds.max - bounds.min));
  const attempts = [];
  while (hi >= lo && attempts.length < 12) {
    await page.touchscreen.tap(x, Math.round(box.y + box.height / 2));
    const value = Number(await slider.inputValue());
    attempts.push({ x, value });
    if (Math.abs(value - target) < 0.0001) return attempts;
    if (value < target) lo = x + 1;
    else hi = x - 1;
    x = Math.floor((lo + hi) / 2);
  }
  throw new Error(`Touch slider could not select ${target}: ${JSON.stringify(attempts)}`);
}

async function chartEvidence(name) {
  const deadline = Date.now() + 12000;
  let sample;
  do {
    sample = await page.evaluate(() => {
      const { scene, camera, output } = window.campaignQAExhibit ?? {};
      let result = null;
      scene?.traverseVisible(mesh => {
        const map = mesh.material?.map;
        if (mesh.geometry?.parameters?.width !== 15.8 || !map?.isCanvasTexture) return;
        const { x, y, z } = mesh.getWorldPosition(camera.position.clone()).project(camera);
        if (Math.abs(x) >= 1 || Math.abs(y) >= 1 || Math.abs(z) >= 1) return;
        const { width, height } = map.image;
        const left = Math.round(width * 0.13), top = Math.round(height * 0.30);
        const areaWidth = Math.round(width * 0.80);
        const rgba = map.image.getContext('2d').getImageData(left, top, areaWidth, Math.round(height * 0.47)).data;
        let amber = 0, cyan = 0;
        let rightmostAmber = 0, rightmostCyan = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          const pixelX = left + (i / 4) % areaWidth;
          if (rgba[i] === 246 && rgba[i + 1] === 186 && rgba[i + 2] === 118) {
            amber++;
            rightmostAmber = Math.max(rightmostAmber, pixelX);
          }
          if (rgba[i] === 130 && rgba[i + 1] === 229 && rgba[i + 2] === 241) {
            cyan++;
            rightmostCyan = Math.max(rightmostCyan, pixelX);
          }
        }
        const view = output.getBoundingClientRect();
        const controls = document.querySelector('[aria-label="原位破防实验"]')?.getBoundingClientRect();
        const geometry = mesh.geometry.parameters;
        const halfW = geometry.width / 2, halfH = geometry.height / 2;
        const quad = [[-halfW, halfH], [halfW, halfH], [halfW, -halfH], [-halfW, -halfH]].map(([a, b]) => {
          const clip = camera.position.clone().set(a, b, 0).applyMatrix4(mesh.matrixWorld).project(camera);
          return { x: view.left + (1 + clip.x) * view.width / 2,
            y: view.top + (1 - clip.y) * view.height / 2, z: clip.z };
        });
        const bounds = { left: Math.min(...quad.map(point => point.x)), right: Math.max(...quad.map(point => point.x)),
          top: Math.min(...quad.map(point => point.y)), bottom: Math.max(...quad.map(point => point.y)) };
        const insideViewport = quad.every(point => point.x >= 0 && point.x <= innerWidth &&
          point.y >= 0 && point.y <= innerHeight && Math.abs(point.z) <= 1);
        const overlap = controls ? {
          width: Math.max(0, Math.min(bounds.right, controls.right) - Math.max(bounds.left, controls.left)),
          height: Math.max(0, Math.min(bounds.bottom, controls.bottom) - Math.max(bounds.top, controls.top)),
        } : null;
        result = { width, height, version: map.version, projectedCenter: [x, y, z], amber, cyan,
          rightmostAmber, rightmostCyan, quad, bounds, controls: controls?.toJSON(), insideViewport, overlap };
      });
      return result;
    });
    const seriesVisible = sample?.amber > 10 && sample.cyan > 10;
    // The latest series is drawn last and can cover a nearly identical baseline tail.
    const seriesComplete = sample?.rightmostCyan > sample?.width * 0.88;
    const clear = sample?.insideViewport && sample?.overlap && (sample.overlap.width === 0 || sample.overlap.height === 0);
    if (seriesVisible && (!requireChartLayout || seriesComplete)) {
      const screenshot = join(dirname(output), `hydra-${name}.png`);
      await page.screenshot({ path: screenshot, timeout: 15000 });
      if (requireChartLayout && !clear) {
        report.chartLayoutIssues ??= [];
        report.chartLayoutIssues.push({ name, ...sample, screenshot });
      }
      return { ...sample, screenshot };
    }
    await page.waitForTimeout(200);
  } while (Date.now() < deadline);
  report.chartFailure = { name, sample, requireChartLayout };
  throw new Error(`The ${name} experiment did not meet the CanvasTexture visibility checks.`);
}

// petRounds owns the real touch controls, including the approach prompt.
// Observe the live duet while the panel is mounted, before confirmation.
async function partnerRounds() {
  const [,turns]=await Promise.all([
    page.waitForFunction(()=>{
      const cue=document.querySelector('.duel .fusion-crest[data-partner-id][data-partner-action]');
      const p=window.__worldPerf;
      return !!cue && !!cue.querySelector('.partner-cue__hand') && !!cue.querySelector('.partner-cue__paw') &&
        !!p.partnerId && cue.dataset.partnerId===p.partnerId &&
        p.companionVisible===true && p.travellerVisible===true && !document.querySelector('.duel').innerText.includes('合体');
    },null,{timeout:14000}),
    petRounds(page,report),
  ]);
  return turns;
}

const fieldPair=ability=>page.waitForFunction(ability=>{
  const p=window.__worldPerf;
  return !!p.partnerId && p.partnerAbility===ability && p.companionVisible===true && p.travellerVisible===true;
},ability,{timeout:4000});

async function traverseHydra() {
  const name = '炽冕三首兽';
  const id = 'boss-nan-hydra';
  const bossApproach = await walkToPrompt(name);
  report.currentStep = 'Choose pet moves against the hydra';
  const target = page.locator('.duel__rival').filter({ hasText: name });
  const field = page.getByRole('region', { name: '原位破防实验' });
  await target.waitFor();
  const attackStart = await position();
  const combatReadouts = [await target.innerText()];
  const strikes = await partnerRounds();
  await field.waitFor();
  assert.ok(strikes > 0);
  await record('Step 5. Walked to the hydra and broke its guard', { bossApproach, attackStart, strikes, combatReadouts });

  report.currentStep = 'Test the hydra learning-rate comparison';
  const rate = field.getByRole('group', { name: '学习率', exact: true });
  const run = field.getByRole('button', { name: '运行实验' });
  const next = field.getByRole('button', { name: '进入预热实验' });
  const feedback = field.getByRole('status');
  const readings = () => field.locator('.field-lesson__experiment-readout > div').evaluateAll(items =>
    Object.fromEntries(items.map(item => [item.querySelector('dt').textContent, Number(item.querySelector('dd').textContent)])));
  assert.equal(await rate.getByRole('button', { name: '1.10', exact: true }).getAttribute('aria-pressed'), 'true');
  await run.tap();
  const largeFeedback = await feedback.innerText();
  const large = await readings();
  assert.match(largeFeedback, /误差在放大/);
  assert.ok(large['本次末步误差'] > 1);
  assert.equal(await next.isVisible(), false);
  assert.ok(!(await savedGame())?.game?.defeatedEnemies?.[id]);
  await rate.getByRole('button', { name: '0.26', exact: true }).tap();
  await run.tap();
  await next.waitFor();
  const stableFeedback = await feedback.innerText();
  const stable = await readings();
  assert.match(stableFeedback, /十步内稳定达标/);
  assert.ok(stable['本次末步误差'] < 0.08);
  await record('Hydra experiment 1. Default step diverges, 0.26 passes', {
    large, largeFeedback, stable, stableFeedback, chart: await chartEvidence('step-size'),
  });

  report.currentStep = 'Test the hydra warmup comparison';
  await next.tap();
  const warmup = field.getByRole('group', { name: '预热步数', exact: true });
  const finish = field.getByRole('button', { name: '发动知识终结技', exact: true });
  assert.equal(await warmup.getByRole('button', { name: '0 步', exact: true }).getAttribute('aria-pressed'), 'true');
  await run.tap();
  const noWarmupFeedback = await feedback.innerText();
  const noWarmup = await readings();
  assert.match(noWarmupFeedback, /初期误差还在抬升/);
  assert.ok(noWarmup['本次峰值'] > 1);
  assert.equal(await finish.isVisible(), false);
  assert.ok(!(await savedGame())?.game?.defeatedEnemies?.[id]);
  await warmup.getByRole('button', { name: '4 步', exact: true }).tap();
  await run.tap();
  await finish.waitFor();
  const warmedFeedback = await feedback.innerText();
  const warmed = await readings();
  assert.match(warmedFeedback, /抑制了这次开局的误差峰值/);
  assert.ok(warmed['本次峰值'] <= 1 && warmed['本次末步误差'] < 0.045);
  await record('Hydra experiment 2. No warmup fails, four steps pass', {
    noWarmup, noWarmupFeedback, warmed, warmedFeedback, chart: await chartEvidence('warmup'),
  });

  report.currentStep = 'Finish the hydra and verify the saved reward';
  const before = (await savedGame()).game;
  assert.ok(!before.defeatedEnemies?.[id]);
  await finish.tap();
  const victory = await waitForSave(game => game.defeatedEnemies?.[id] && game.quizSolved?.['1.3']);
  const gain = { cores: victory.game.cores - before.cores, xp: victory.game.xp - before.xp };
  assert.deepEqual(gain, { cores: 110, xp: 280 });
  await page.getByRole('button', { name: '稍后再来', exact: true }).tap();
  await expectStep(6, '双谷验真');
  await record('Step 5. Hydra victory and reward saved', { before: { cores: before.cores, xp: before.xp }, gain });
}

async function traverseEvaluation() {
  // The straight HUD bearing crosses submerged ground before the western bank.
  const stationApproach = await walkToPrompt('双谷辨真庭', hudEvaluation ? undefined : {
    target: [-87, 64], waypoints: [[-22, -14], [-26, 2], [-28, 26], [-44, 62], [-44, 70], [-58, 70]],
  });
  if (hudEvaluation) assert.ok(stationApproach.samples.length > 1 && stationApproach.samples.every(sample => !sample.waypoint));
  report.currentStep = 'Diagnose overfitting and recover the best validation checkpoint';
  const station = page.locator('.world__island-card').filter({ hasText: '遗迹 1.5' });
  await station.getByRole('button', { name: '开始应用试炼' }).tap();
  const trial = page.locator('.knowledge-trial[data-trial="evaluation"]');
  const checkpoint = trial.getByRole('slider', { name: '恢复检查点' });
  const submit = trial.getByRole('button', { name: '提交试炼' });
  const feedback = trial.locator('.knowledge-trial__footer').getByRole('status');
  const readings = async () => trial.locator('.knowledge-trial__metrics > div').evaluateAll(items =>
    Object.fromEntries(items.map(item => [item.querySelector('dt').textContent, Number(item.querySelector('dd').textContent)])));

  assert.equal(await checkpoint.inputValue(), '12');
  await submit.tap();
  const defaultFeedback = await feedback.innerText();
  const lastStep = await readings();
  assert.match(defaultFeedback, /训练损失还在下降/);
  assert.ok(!(await savedGame())?.game?.knowledge?.evaluation);
  await trial.getByRole('group', { name: '诊断', exact: true }).getByRole('button', { name: '过拟合', exact: true }).tap();
  await submit.tap();
  const diagnosisOnly = await feedback.innerText();
  assert.match(diagnosisOnly, /验证曲线的低点/);
  assert.ok(!(await savedGame())?.game?.knowledge?.evaluation);
  const touchSamples = await setRangeByTouch(checkpoint, 3);
  await submit.tap();
  const restored = await feedback.innerText();
  const bestStep = await readings();
  assert.match(restored, /解锁辨真纹/);
  assert.equal(bestStep['当前恢复步'], 3);
  assert.ok(bestStep['该步验证损失'] < lastStep['该步验证损失'] && bestStep['该步训练损失'] > lastStep['该步训练损失']);
  await waitForSave(game => game.knowledge?.evaluation && game.quizSolved?.['1.5']);
  await trial.getByRole('button', { name: '离开试炼' }).tap();
  await trial.waitFor({ state: 'hidden' });
  if (await station.isVisible()) await station.getByRole('button', { name: '继续探索' }).tap();
  await expectStep(7, '银叶林的来信');
  await openMainRoute();
  await objective.getByText(/通关.*萤晶洞窟/).waitFor();
  await openMainRoute();
  await objective.getByRole('button', { name: '抵达秘境' }).waitFor();
  assert.equal(await page.evaluate(() => window.__worldPerf.gate1), false);
  await record('Step 6. Best validation checkpoint saved, main route points to the cavern', {
    navigationMode: hudEvaluation ? 'Game HUD only' : 'Dry-land waypoints',
    stationApproach, lastStep, bestStep, defaultFeedback, diagnosisOnly, restored, touchSamples,
  });

  report.currentStep = 'Check that camp travel cannot bypass the first closed gate';
  const before = await position();
  const log = page.getByRole('button', { name: /^旅图\s*\(/ });
  await toggleTravel(true);
  await log.tap();
  await page.locator('.world__log-switch button:has-text("手记")').tap();
  const camps = page.getByRole('navigation', { name: '营地快捷通行' });
  await camps.getByRole('button', { name: '银叶林海', exact: true }).tap();
  const blocked = page.locator('.toast-stack').getByText(/先完成萤晶洞窟和听风渡门条件/);
  await blocked.waitFor();
  const campFeedback = await blocked.innerText();
  const after = await position();
  const gate1 = await page.evaluate(() => window.__worldPerf.gate1);
  assert.equal(gate1, false);
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.5);
  await page.getByRole('button', { name: '关闭旅图' }).tap();
  await openMainRoute();
  await objective.getByText(/通关.*萤晶洞窟/).waitFor();
  await record('Closed first gate rejects camp travel and preserves the cavern route', { before, after, gate1, campFeedback });
}

async function recruitSeedbell() {
  report.currentStep = 'Track the seedbell habitat from the travel journal';
  const journal = page.getByRole('navigation', { name: '群岛居民、遗迹与首领' });
  await toggleTravel(true);
  await page.getByRole('button', { name: /^旅图\s*\(/ }).tap();
  await page.locator('.world__log-switch button:has-text("手记")').tap();
  await journal.getByRole('button', { name: /青芽坡 · 青芽灵/ }).tap();
  const fieldObjective = page.getByRole('region', { name: '野外探索目标' });
  await fieldObjective.getByText(/青芽坡/).waitFor();
  // Skirt the inlet between the evaluation ruin and the habitat on foot.
  const habitatApproach = await walkToPrompt('青芽坡', {
    target: [-10, 32], waypoints: [[-40, 70], [-12, 34]],
  }, fieldObjective);
  report.currentStep = 'Respond to the seedbell melody and recruit the companion';
  const habitat = page.getByRole('region', { name: '野外结伴 · 青芽灵' });
  const confirm = habitat.getByRole('button', { name: '结伴同行' });
  const status = habitat.getByRole('status');
  await habitat.getByRole('button', { name: '中音籽铃' }).tap();
  const rejectedNote = await status.innerText();
  assert.match(rejectedNote, /回应低音籽铃/);
  assert.ok(await confirm.isDisabled());
  assert.ok(!(await savedGame())?.game?.companions?.seedbell);
  for (const note of ['低音', '高音', '中音']) {
    assert.match(await status.innerText(), new RegExp(`回应${note}籽铃`));
    await habitat.getByRole('button', { name: `${note}籽铃` }).tap();
  }
  await confirm.tap();
  await waitForSave(game => game.companions?.seedbell === 1 && game.activeCompanion === 'seedbell');
  await fieldObjective.getByRole('button', { name: '返回主线' }).tap();
  await openMainRoute();
  await objective.getByText(/通关.*萤晶洞窟/).waitFor();
  await record('Seedbell recruited and equipped through the outdoor habitat', { habitatApproach, rejectedNote });
}

async function walkCavern(label, stop, threshold) {
  report.currentStep = label;
  const box = await stick.boundingBox();
  assert.ok(box, 'Touch joystick is missing in the cavern.');
  const center = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ ...center, y: center.y - box.width * 0.35 }],
    });
    await page.waitForFunction(stop, threshold, { timeout: 25000 });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  return position();
}

async function clearFirstCavern() {
  const cavernApproach = await walkToPrompt('萤晶洞窟');
  await page.waitForFunction(() => window.__worldPerf?.sanctuaryId === 'dawn-cavern');
  const spawn = await position();
  assert.deepEqual([spawn.x, spawn.z], [0, 48]);
  const hud = page.getByRole('region', { name: '秘境原位状态' });
  await hud.waitFor({state:'visible'});
  assert.equal(await hud.getByText('低配降级', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.__worldPerf.sanctuaryLowSpec), false);
  const ability = page.locator('.world__companion-actions .world__companion-ability').filter({ hasText: '协力追击' });
  await record('Walked to the Echo Cavern and entered from the outdoor prompt', { cavernApproach, spawn });

  for (const [index, wallZ] of [26, -4].entries()) {
    const stopped = await walkCavern(`Approach crystal wall ${index + 1} on foot`, z => {
      const p = window.__worldPerf;
      return p.z > z + 1.1 && p.z < z + 3.1 && p.speed < 0.12;
    }, wallZ);
    await hud.getByText(new RegExp(`击碎晶壁.*${index}/2`)).waitFor();
    await ability.tap({ timeout: 22000 });
    await fieldPair('assist');
    const nextCue = index === 0 ? /击碎晶壁.*1\/2/ : /踩亮中央绿环/;
    await hud.getByText(nextCue).waitFor();
    await record(`Crystal wall ${index + 1} blocked walking and was removed by touch assist`, { stopped });
  }
  const ring = await walkCavern('Step on the central green gradient ring', () =>
    window.__worldPerf.sanctuaryMode === 1 && window.__worldPerf.z < -16.4, null);
  await hud.getByText(/迎战晶背岩熊/).waitFor();
  const arena = await walkCavern('Walk to the cavern elite arena', () => window.__worldPerf.z < -40, null);
  await page.locator('.world__target-head').filter({ hasText: '晶背岩熊' }).waitFor();
  await record('Green ring activated and the elite arena reached on foot', { ring, arena });

  report.currentStep = 'Beat the cavern elite and verify first-clear rewards';
  const before = (await savedGame()).game;
  assert.ok(!before.sanctuaries?.['dawn-cavern']?.cleared);
  const strikes = await partnerRounds();
  assert.ok(strikes > 0);
  await page.waitForFunction(() => window.__worldPerf.sanctuaryCleared);
  const result = (await waitForSave(game => game.sanctuaries?.['dawn-cavern']?.cleared)).game;
  assert.equal(result.sanctuaries['dawn-cavern'].clears, 1);
  assert.equal(result.companions['cavern-spark'], 1);
  assert.equal(result.relics['relic-cavern-core'], true);
  const gain = { cores: result.cores - before.cores, xp: result.xp - before.xp };
  assert.deepEqual(gain, { cores: 65, xp: 180 });
  await record('Cavern first clear and rewards saved', { strikes, gain, relic: 'relic-cavern-core' });
  await hud.getByRole('button', { name: '返回群岛' }).tap();
  await page.waitForFunction(() => window.__worldPerf.sanctuaryId === null && window.__worldPerf.gate1 === true);
  await openMainRoute();
  await objective.getByText(/渡门.*银叶林海/).waitFor();
}

async function traverseFirstGate() {
  await recruitSeedbell();
  await clearFirstCavern();
  const gateApproach = await walkToPrompt('渡门 · 银叶林海');
  const fromGate = gateApproach.arrival;
  assert.ok(Math.hypot(fromGate.x - 112, fromGate.z + 12) <= 10.5);
  await page.waitForFunction(() => window.__worldPerf.x > 180 && window.__worldPerf.x < 205);
  const landed = await position();
  assert.ok(Math.hypot(landed.x - 193.65, landed.z - 35.3) < 3);
  await expectStep(7, '银叶林的来信');
  await openMainRoute();
  await objective.getByText(/拜访 槐声/).waitFor();
  const landingSave = await waitForSave((game, point) => game.sanctuaries?.['dawn-cavern']?.cleared &&
    point && Math.hypot(point.x - landed.x, point.z - landed.z) < 1);
  await record('Walked to the unlocked first gate and continued in Mirrorwood on the same page', {
    gateApproach, landed, gate1: await page.evaluate(() => window.__worldPerf.gate1), savedLanding: landingSave.checkpoint,
  });
}

async function snapshot(name) {
  const file = join(dirname(output), name + '.json');
  await context.storageState({ indexedDB:true, path:file });
  return file;
}

async function traverseTitan() {
  const location = await walkToPrompt('槐声');
  report.currentStep = 'Complete all three Mirrorwood mentor lessons';
  const mentor = page.getByRole('region',{name:'导师现场演示'});
  const topics = mentor.getByRole('group',{name:'导师演示主题'}).getByRole('button');
  await topics.first().waitFor();
  const count = await topics.count();
  assert.ok(count >= 3);
  for (let i=1;i<count;i++) await topics.nth(i).tap();
  await page.screenshot({path:join(dirname(output),'mirror-mentor.png')});
  await mentor.getByRole('button',{name:'完成居民授业'}).tap();
  await waitForSave(game => game.talkedNpcs?.['npc-hebb']);
  await expectStep(8,'林心巨像');
  await record('Step 7. Mirrorwood mentor saved', {location,count});

  const {approach,after} = await defeatBoss('boss-blind-titan');
  await page.getByRole('button',{name:'稍后再来',exact:true}).tap();
  await expectStep(9,'岸边的萤火');
  await record('Step 8. Titan cleared and chapter progress persisted',{approach,
    state:await snapshot('after-titan'),solved:after.quizSolved});
}

async function checkFinalChart(stage) {
  await page.waitForTimeout(1500);
  const evidence = await page.evaluate(() => {
    const {scene,camera} = window.campaignQAExhibit;
    const meshes = [];
    let face;
    scene.traverseVisible(obj => {
      if (!obj.isMesh || obj.geometry.isInstancedBufferGeometry) return;
      if (obj.geometry.parameters?.width===15.8 && obj.material?.map?.isCanvasTexture) face = obj;
      else if (!obj.material?.transparent && !obj.material?.wireframe) meshes.push(obj);
    });
    const ray = new window.chartMath.Raycaster();
    const hits = [];
    const screen = face.geometry.parameters;
    for (const u of [-0.46,0,0.46]) for (const v of [-0.46,0,0.46]) {
      const point = camera.position.clone().set(u*screen.width,v*screen.height,0).applyMatrix4(face.matrixWorld);
      ray.far = point.distanceTo(camera.position)-0.03;
      ray.set(camera.position,point.clone().sub(camera.position).normalize());
      const hit = ray.intersectObjects(meshes,false)[0];
      if (!hit) continue;
      const path = [];
      for (let p=hit.object;p;p=p.parent) if (p.name) path.unshift(p.name);
      hits.push({u,v,path,at:hit.point.toArray(),geometry:hit.object.geometry.type});
    }
    return {eye:camera.position.toArray(),chart:face.getWorldPosition(camera.position.clone()).toArray(),hits};
  });
  report.finalCharts ??= {};
  report.finalCharts[stage] = evidence;
  await page.screenshot({path:join(dirname(output),'overlord-'+stage+'.png')});
}

async function defeatBoss(id) {
  const enemies = JSON.parse(await readFile(new URL('../../src/world/rpg/adversaries.json',import.meta.url),'utf8'));
  const enemy = enemies.find(e => e.id === id);
  const approach = await walkToPrompt(enemy.name);
  report.currentStep = 'Retry each break phase and verify rewards for '+id;
  await page.locator('.duel__rival').filter({hasText:enemy.name}).waitFor();
  const experiment = id === 'boss-entropy-overlord';
  const challenge = page.getByRole('region',{name:experiment ? '原位破防实验' : '原位破防挑战'});
  await partnerRounds();
  await challenge.waitFor();
  const before = (await savedGame()).game;
  if (experiment) {
    const run = challenge.getByRole('button',{name:'运行对照'});
    const next = challenge.getByRole('button',{name:'校验更新回路'});
    await run.tap();
    assert.ok(!await next.isVisible());
    await challenge.getByLabel('学习率').selectOption('0.28');
    await challenge.getByLabel('每批样本').selectOption('1');
    await run.tap();
    assert.ok(!await next.isVisible());
    await challenge.getByLabel('每批样本').selectOption('0');
    await run.tap();
    await checkFinalChart('comparison');
    await next.tap();
    const probe = challenge.getByRole('button',{name:'运行探针'});
    const win = challenge.getByRole('button',{name:'发动知识终结技'});
    await probe.tap();
    assert.ok(!await win.isVisible());
    assert.ok(!(await savedGame()).game.defeatedEnemies?.[id]);
    await challenge.getByLabel('更新回路').selectOption('2');
    await probe.tap();
    await checkFinalChart('probe');
    await win.tap();
  } else for (const [i,phase] of enemy.breakPhases.entries()) {
    const answers = challenge.locator('.field-lesson__answers button');
    await answers.nth(phase.correct).waitFor();
    assert.equal(await answers.nth(phase.correct).innerText(),phase.options[phase.correct]);
    await answers.nth((phase.correct+1)%phase.options.length).tap();
    await challenge.getByText(/偏差未命中弱点/).waitFor();
    assert.ok(!(await savedGame()).game.defeatedEnemies?.[id]);
    await answers.nth(phase.correct).tap();
    await page.screenshot({path:join(dirname(output),id+'-'+i+'.png')});
    await challenge.getByRole('button',{name:/进入阶段|发动知识终结技/}).tap();
  }
  const after = (await waitForSave(game => game.defeatedEnemies?.[id])).game;
  assert.equal(after.xp-before.xp,enemy.rewardXp);
  assert.equal(after.cores-before.cores,enemy.rewardCores);
  return {approach,after};
}

async function traverseMirrorStations() {
  const visits = [['2.3','听叶回廊',1],['2.4','像域巡望台',0],['2.1','枝脉穹亭',0]];
  for (const [id,name,correct] of visits) {
    const old = (await savedGame()).game;
    if (old.quizSolved[id]) continue;
    await openMainRoute();
    await objective.getByText(new RegExp('掌握 '+name)).waitFor();
    const approach = await walkToPrompt(name);
    report.currentStep = 'Check choices, stepping and knowledge at '+name;
    const card = page.locator('.world__island-card').filter({hasText:'遗迹 '+id});
    const verify = card.getByRole('button',{name:'验证知识'});
    await verify.waitFor();
    const modes = card.locator('.world__model-choices button');
    await modes.first().waitFor();
    const count = await modes.count();
    assert.ok(count >= 3);
    for (let i=0;i<count;i++) {
      await modes.nth(i).tap();
      assert.equal(await modes.nth(i).getAttribute('aria-pressed'),'true');
    }
    const playback = card.locator('.world__model-playback');
    await playback.getByRole('button',{name:/暂停/}).tap();
    await playback.getByRole('button',{name:/播放/}).waitFor();
    await playback.getByRole('button',{name:'单步推进三维动画'}).tap();
    await page.screenshot({path:join(dirname(output),'station-'+id+'.png')});
    await playback.getByRole('button',{name:/播放/}).tap();
    await verify.tap();
    const answers = card.locator('.world__model-check button');
    await answers.nth((correct+1)%3).tap();
    await card.getByText(/再试一次/).waitFor();
    assert.ok(!(await savedGame()).game.quizSolved[id]);
    await answers.nth(correct).tap();
    await card.getByText(/验证通过/).waitFor();
    await waitForSave(game => game.quizSolved?.[id]);
    await card.getByRole('button',{name:'继续探索'}).tap();
    await record('Mirrorwood station '+id+' solved',{approach,count});
  }
  await openMainRoute();
  await objective.getByText(/通关.*飞瀑花庭/).waitFor();
  await record('Second gate now requires a sanctuary clear',{state:await snapshot('after-stations')});
}

async function traverseSecondGate() {
  const approach = await walkToPrompt('飞瀑花庭');
  const hud = page.getByRole('region',{name:'秘境原位状态'});
  await page.waitForFunction(() => window.__worldPerf.sanctuaryId === 'waterfall-grotto');
  await hud.getByRole('button',{name:/切换.*乘风飞行/}).tap();
  const fly = page.locator('.world__companion-actions .world__companion-ability').filter({hasText:'乘风飞行'});
  await fly.waitFor();
  await record('Entered the grotto with the first-act companions',{approach});
  for (const [edge,landing] of [[24.4,10.2],[-10.6,-26.8]]) {
    await walkCavern('Walk to grotto ledge '+edge, limit => {
      const p = window.__worldPerf;
      return p.z >= limit-0.01 && p.z < limit+0.55 && p.speed < 0.12;
    },edge);
    await fly.tap({timeout:22000});
    await fieldPair('flight');
    await page.waitForFunction(z => Math.abs(window.__worldPerf.z-z)<0.05,landing);
    if (edge>0) {
      await walkCavern('Set the convolution ring on foot',() =>
        window.__worldPerf.sanctuaryMode===1 && Math.abs(window.__worldPerf.z-6.2)<1.8,null);
      await hud.getByRole('button',{name:'3×3 局部边缘核',pressed:true}).waitFor();
    }
    await record('Crossed the grotto ledge '+edge,{landing});
  }
  await walkCavern('Reach the grotto elite',() => window.__worldPerf.z < -38,null);
  await page.locator('.world__target-head').filter({hasText:'鸣潮飞鳐'}).waitFor();
  await partnerRounds();
  const result = (await waitForSave(game => game.sanctuaries?.['waterfall-grotto']?.cleared)).game;
  assert.equal(result.sanctuaries['waterfall-grotto'].clears,1);
  assert.ok(result.companions['foam-fin'] && result.relics['relic-foam-wings']);
  await hud.getByRole('button',{name:'返回群岛'}).tap();
  await page.waitForFunction(() => window.__worldPerf.sanctuaryId === null && window.__worldPerf.gate2);
  await record('Second gate unlocked by a normal grotto clear');
  const gateApproach = await walkToPrompt('渡门 · 星落海岸');
  await page.waitForFunction(() => Math.hypot(window.__worldPerf.x-412.65,window.__worldPerf.z-26.5)<3);
  await expectStep(9,'岸边的萤火');
  await waitForSave((_,p) => p && Math.hypot(p.x-412.65,p.z-26.5)<3);
  await record('Walked from the lagoon to the second gate and entered the last region',
    {gateApproach,state:await snapshot('after-second-gate')});
}

async function traverseDeepTrials() {
  const location = await walkToPrompt('烛鸢');
  const mentor = page.getByRole('region',{name:'导师现场演示'});
  const topics = mentor.getByRole('group',{name:'导师演示主题'}).getByRole('button');
  await topics.first().waitFor();
  const count = await topics.count();
  assert.ok(count > 1);
  for (let i=0;i<count;i++) await topics.nth(i).tap();
  await page.screenshot({path:join(dirname(output),'deep-mentor.png')});
  await mentor.getByRole('button',{name:'完成居民授业'}).tap();
  await waitForSave(game => game.talkedNpcs?.['npc-ada']);
  await expectStep(10,'风暴回测');
  await record('Step 9. Completed the deep region mentor lessons',{location,count});
  const visits = [
    ['3.3','暮刻锚库','regularization',['允许使用真正有用的特征'],0.2,'晶脉修复'],
    ['3.5','低秩支流塔','finetuning',['声纹'],1,'镜像归位'],
    ['3.6','双生语义庭','alignment',['桥','塔'],null,'回廊观星'],
    ['2.3','听叶回廊','architecture',['完整已知前缀'],null,'灯塔重明'],
  ];
  for (const [i,[chapter,name,id,answers,value,next]] of visits.entries()) {
    const approach = await walkToPrompt(name);
    report.currentStep = 'Fail and retry the '+id+' trial';
    const station = page.locator('.world__island-card').filter({hasText:'遗迹 '+chapter});
    await station.getByRole('button',{name:'开始应用试炼'}).tap();
    const trial = page.locator('.knowledge-trial[data-trial="'+id+'"]');
    const submit = trial.getByRole('button',{name:'提交试炼'});
    await submit.tap();
    const feedback = trial.locator('.knowledge-trial__footer').getByRole('status');
    const rejected = await feedback.innerText();
    assert.ok(!(await savedGame()).game.knowledge?.[id]);
    const groups = trial.locator('.knowledge-trial__controls').getByRole('group');
    for (const [index,answer] of answers.entries()) {
      await groups.nth(index).getByRole('button',{name:answer,exact:true}).tap();
    }
    if (value !== null) await setRangeByTouch(trial.getByRole('slider'),value);
    await submit.tap();
    await waitForSave(game => game.knowledge?.[id] && game.quizSolved?.[chapter]);
    await page.screenshot({path:join(dirname(output),'trial-'+id+'.png')});
    await trial.getByRole('button',{name:'离开试炼'}).tap();
    await trial.waitFor({state:'hidden'});
    if (await station.isVisible()) await station.getByRole('button',{name:'继续探索'}).tap();
    await expectStep(i+11,next);
    await record('Step '+(i+10)+'. Passed '+id,{approach,rejected,state:await snapshot('after-'+id)});
  }
}

async function opening() {
  report.currentStep = 'Start a new save on the harbour meadow';
  await page.goto(url + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'), null, { timeout: 85000 });
  report.readySec = elapsed();
  report.bundle = await page.evaluate(() => performance.getEntriesByType('resource')
    .find(entry => /\/WorldPage-[^/]+\.js$/.test(entry.name))?.name);
  const spawn = await position();
  assert.deepEqual([spawn.x, spawn.z], [-65, -18], 'A new adventure should start on 朝岚花坡.');
  await expectStep(1, '初到听风镇');
  const initialSave = (await savedGame())?.game ?? {};
  assert.deepEqual(initialSave.knowledge ?? {}, {});
  assert.deepEqual(initialSave.defeatedEnemies ?? {}, {});
  assert.ok(!initialSave.legacyLearningPath);
  assert.ok(!Object.values(initialSave.upgrades ?? {}).some(Boolean));
  await record('Fresh save on the harbour meadow');

  const mentorApproach = await walkToPrompt('苔灯');
  report.currentStep = 'Complete the mentor lesson and apply data knowledge';
  const mentor = page.getByRole('region', { name: '导师现场演示' });
  const topics = mentor.getByRole('group', { name: '导师演示主题' }).getByRole('button');
  await topics.first().waitFor();
  for (let index = 1; index < await topics.count(); index++) await topics.nth(index).tap();
  await mentor.getByRole('button', { name: '完成居民授业' }).tap();
  const data = page.locator('.knowledge-trial[data-trial="data"]');
  const dataStatus = data.locator('.knowledge-trial__footer').getByRole('status');
  await data.getByRole('button', { name: '提交试炼' }).tap();
  const rejected = await dataStatus.innerText();
  assert.match(rejected, /继续调整/);
  assert.ok(!(await savedGame())?.game?.knowledge?.data);
  await data.getByRole('button', { name: '按采集地点' }).tap();
  await data.getByRole('button', { name: '石桥', exact: true }).tap();
  await data.getByRole('button', { name: '提交试炼' }).tap();
  const accepted = await dataStatus.innerText();
  assert.match(accepted, /解锁采样纹/);
  await waitForSave(game => game.knowledge?.data && game.talkedNpcs?.['npc-turing'] && game.quizSolved?.['1.4']);
  await data.getByRole('button', { name: '离开试炼' }).tap();
  await expectStep(2, '原野的杂音');
  const mastery = await record('Step 1. Data trial passed and mentor progress saved', { mentorApproach, rejected, accepted });

  report.currentStep = 'Train the foundation companion after first knowledge mastery';
  await openMainRoute();
  await objective.getByRole('button', { name: '基座初训' }).tap();
  const training = page.locator('.companion-training');
  await training.getByRole('button', { name: '未核对素材' }).tap();
  const weak = await training.getAttribute('data-quality');
  assert.equal(weak, 'underfit');
  assert.ok(!(await savedGame())?.game?.companionTraining?.foundation);
  await training.getByRole('button', { name: '多地核对素材' }).tap();
  assert.equal(await training.getAttribute('data-quality'), 'converged');
  await training.getByRole('button', { name: /应用训练.*8 碎片/ }).tap();
  await training.getByRole('status').filter({ hasText: '已应用共鸣形' }).waitFor();
  const trained = await waitForSave(game => game.companions?.foundation === 2 &&
    game.companionTraining?.foundation?.summary?.quality === 'converged');
  const applied = trained.game.companionTraining.foundation.summary;
  assert.ok(applied.assistScale > 1 && applied.guardScale > 1 && applied.cooldownScale < 1);
  await training.getByRole('button', { name: '离开星盘' }).tap();
  const closure = await record('First learning-to-training loop persisted', { underfitPreview: weak, trained: applied });
  report.learningLoop = {
    fromColdNavigationSec: closure.elapsedSec, fromWorldReadySec: Number((closure.elapsedSec - report.readySec).toFixed(2)),
    fromFirstMasterySec: Number((closure.elapsedSec - mastery.elapsedSec).toFixed(2)), withinTenMinutes: closure.elapsedSec < 600,
  };
  await write();
  assert.ok(report.learningLoop.withinTenMinutes);

  const battleApproach = await walkToPrompt('蚀噪游灵');
  report.currentStep = 'Break the noise anomaly and complete the combat lesson';
  const breakPanel = page.getByRole('region', { name: '原位破防挑战' });
  const target = page.locator('.duel__rival').filter({ hasText: '蚀噪游灵' });
  await target.waitFor();
  const beforeCombat = await target.innerText();
  if (process.env.ECHO_DUEL_VIEWS === '1') {
    report.duelViews = [];
    for (const [width,height] of [[1920,1080],[568,320],[667,375],[844,390]]) {
      await page.setViewportSize({width,height});
      await page.waitForTimeout(1100);
      const layout = await page.locator('.duel').evaluate(d => {
        const rect = sel => d.querySelector(sel).getBoundingClientRect();
        const commands = d.querySelector('.duel__commands');
        return {
          opening:rect('.duel__commands').top-rect('.duel__head').bottom,
          overflow:commands.scrollWidth-commands.clientWidth,
          clipped:commands.scrollHeight-commands.clientHeight,
        };
      });
      report.duelViews.push({width,height,...layout});
      await page.screenshot({path:join(dirname(output),'duel-'+width+'.png')});
      await write();
      assert.ok(layout.opening > height*.28 && layout.overflow <= 1 && layout.clipped <= 1);
    }
  }
  const strikes = await partnerRounds();
  await breakPanel.getByRole('button', { name: '优化器依据反向梯度更新参数 θ', exact: true }).tap();
  await breakPanel.getByRole('button', { name: /发动知识终结技.*净化异常体/ }).tap();
  await waitForSave(game => game.defeatedEnemies?.['mob-noise-slime'] && game.quizSolved?.['1.1']);
  await page.getByRole('button', { name: '稍后再来', exact: true }).tap();
  await expectStep(3, '山径的行装');
  await record('Step 2. First anomaly purified and saved', { battleApproach, beforeCombat, strikes });

  report.currentStep = 'Upgrade the tide blade through the equipment workshop';
  await openMainRoute();
  await objective.getByRole('button', { name: '打开工坊' }).tap();
  const forge = page.getByRole('dialog', { name: '行旅风物工坊' });
  await forge.locator('.rpg-forge__card').filter({ hasText: '唤灵风铃' }).getByRole('button', { name: /升级/ }).tap();
  await waitForSave(game => game.upgrades?.cannon === 1);
  await forge.getByRole('button', { name: '关闭行装工坊' }).tap();
  await expectStep(4, '择步下谷');
  await record('Step 3. Tide blade upgrade saved');

  const stationApproach = await walkToPrompt('步幅峡谷');
  report.currentStep = 'Apply and save the learning-rate trial at station 1.3';
  const station = page.locator('.world__island-card').filter({ hasText: '遗迹 1.3' });
  await station.getByRole('button', { name: '开始应用试炼' }).tap();
  const trial = page.locator('.knowledge-trial[data-trial="training"]');
  const feedback = trial.locator('.knowledge-trial__footer').getByRole('status');
  await trial.getByRole('button', { name: '提交试炼' }).tap();
  const oversized = await feedback.innerText();
  assert.match(oversized, /继续调整/);
  assert.ok(!(await savedGame())?.game?.knowledge?.training);
  const touchSamples = await setRangeByTouch(trial.getByRole('slider', { name: '学习率 η' }), 0.30);
  await trial.getByRole('button', { name: '提交试炼' }).tap();
  const stable = await feedback.innerText();
  assert.match(stable, /解锁稳步纹/);
  await waitForSave(game => game.knowledge?.training && game.quizSolved?.['1.3']);
  await trial.getByRole('button', { name: '离开试炼' }).tap();
  await trial.waitFor({ state: 'hidden' });
  if (await station.isVisible()) await station.getByRole('button', { name: '继续探索' }).tap();
  await expectStep(5, '步幅峡谷的三首守灵');
  await record('Step 4. Learning-rate trial passed and saved', { stationApproach, oversized, stable, touchSamples });

  if (includeHydra) await traverseHydra();
  if (throughEvaluation) await traverseEvaluation();
  if (throughFirstGate) await traverseFirstGate();
}

try {
  if (resume) {
    report.resumedFrom = resume;
    await page.goto(url + '#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.gate1,null,{timeout:85000});
    if (resumeFinal) await expectStep(14,'灯塔重明');
    else if (resumeTitan) await expectStep(9,'岸边的萤火');
    else await expectStep(7,'银叶林的来信');
    assert.ok((await savedGame()).game.sanctuaries['dawn-cavern'].cleared);
    await record('Reloaded the campaign at '+(resumeFinal ? 'the final quest' : resumeDeep ? 'the second gate' : resumeStations ? 'the grotto approach'
      : resumeTitan ? 'the titan victory' : 'the first gate'));
  } else await opening();
  if (throughTitan) {
    if (!resume) report.gateSnapshot = await snapshot('after-first-gate');
    if (!resumeTitan) await traverseTitan();
    if (mirrorStations && !resumeStations) await traverseMirrorStations();
    if (secondGate && !resumeDeep) await traverseSecondGate();
    if (deepTrials && !resumeFinal) await traverseDeepTrials();
    if (ending) {
      const gate = await walkToPrompt('渡门 · 星落海岸');
      await page.waitForFunction(() => Math.hypot(window.__worldPerf.x-412.65,window.__worldPerf.z-26.5)<3);
      const {approach,after} = await defeatBoss('boss-entropy-overlord');
      const finished = page.getByRole('region',{name:'主线完成'});
      await finished.waitFor();
      await page.screenshot({path:join(dirname(output),'ending.png')});
      await finished.getByRole('button',{name:'继续探索'}).tap();
      await finished.waitFor({state:'hidden'});
      await stick.waitFor();
      await record('Step 14. Victory and free exploration',{gate,approach,state:await snapshot('after-ending')});
      report.touches = await page.evaluate(() => window.campaignQATouches);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.gate2,null,{timeout:85000});
      const restored = (await savedGame()).game;
      assert.ok(restored.defeatedEnemies['boss-entropy-overlord']);
      assert.deepEqual(restored.knowledge,after.knowledge);
      assert.equal(restored.xp,after.xp);
      assert.equal(restored.cores,after.cores);
      assert.ok(!await objective.isVisible());
      await record('Reloaded the cleared world without losing or duplicating rewards');
    }
  }
  report.touches ??= await page.evaluate(() => window.campaignQATouches);
  assert.ok(report.touches.joystickReleases >= (resume ? 2 : throughTitan ? 14 : throughFirstGate ? 12 : throughEvaluation ? 5 : includeHydra ? 4 : 3));
  assert.deepEqual(report.errors, []);
  report.routePassed = true;
  if (ending) for (const chart of Object.values(report.finalCharts)) {
    assert.deepEqual(chart.hits,[],'An opaque mesh covers the final experiment board');
  }
  report.currentStep = 'Verify that the entire drawn chart clears the experiment controls';
  assert.equal(report.chartLayoutIssues?.length ?? 0, 0, 'The rendered chart intersects the experiment controls or leaves the viewport.');
  report.passed = true;
  delete report.currentStep;
} catch (error) {
  report.passed = false;
  report.failure = error.stack;
  await page.screenshot({path:join(dirname(output),'failure.png')}).catch(() => {});
  report.positionAtFailure = await position().catch(() => null);
  report.visibleTextAtFailure = await page.locator('.world').innerText({ timeout: 1200 }).then(text => text.slice(-5000)).catch(() => null);
  report.touches ??= await page.evaluate(() => window.campaignQATouches).catch(() => null);
  process.exitCode = 1;
} finally {
  clearInterval(journeyTimer);
  await pendingFrame?.catch(() => {});
  report.finishedAt = new Date().toISOString();
  await browser.close();
  await write();
  console.log(JSON.stringify({ passed: report.passed, output, step: report.currentStep, failure: report.failure,
    learningLoop: report.learningLoop, errors: report.errors, touches: report.touches }, null, 2));
}
