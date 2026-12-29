// Ordinary adventure campaign. From web/ (Node 24):
//   node scripts/qa/adventure-campaign.mjs --self-test
//   node scripts/qa/adventure-campaign.mjs --url http://127.0.0.1:4173/ [--route fixture] [--json report.json]
// The default route starts in a fresh context. The optional fixture imports ONE
// pre-boss exploration save before boot. Both routes play every boss in the DOM.
// No world control hooks, retries that skip failures, image capture or tracing.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { actionPanel, playAction, simulateAction } from './action-campaign.mjs';

const { values: args } = parseArgs({ options: {
  'self-test': { type: 'boolean' }, url: { type: 'string' }, route: { type: 'string', default: 'full' },
  root: { type: 'string' }, 'legacy-turns': { type: 'boolean' },
  json: { type: 'string' }, states: { type: 'string' }, 'executable-path': { type: 'string' }, headed: { type: 'boolean' },
} });
const route = args['self-test'] ? 'self-test' : args.route;
const report = { ok: false, route, combat: args['self-test']?'both':args['legacy-turns']?'turns':'action' };
const started = Date.now();
assert(!args.root || args['self-test'],'--root is for isolated CPU runs only');
const root = args.root ? pathToFileURL(resolve(args.root,'src')+sep) : new URL('../../src/', import.meta.url);
const source = file => readFile(new URL(file, root), 'utf8');
const data = async name => JSON.parse(await source('world/rpg/' + name + '.json'));
const entries = rows => Object.fromEntries(rows.map(row => [row.id, row]));
const quests = await data('mainQuestPath');
const foes = entries(await data('adversaries'));
const guides = entries(await data('residents'));
const rooms = entries(await data('sanctuaryContent'));
const species = (await data('companionSpecies')).species;
const landmarks = await source('world/graph/worldContent.ts');
const sites = Object.fromEntries([...landmarks.matchAll(/chapterId:\s*'(\d\.\d)'[^{}]*?stationName:\s*'([^']+)'/g)]
  .map(([, id, name]) => [id, name]));
const bosses = ['boss-nan-hydra', 'boss-blind-titan', 'boss-entropy-overlord'];
const seals = ['dawn-cavern', 'waterfall-grotto'];
const gates = [
  { number: 1, from: 'sector-start', to: 'sector-arch', title: '银叶林海', required: 3, camp: [193.65, 35.3] },
  { number: 2, from: 'sector-arch', to: 'sector-deep', title: '星落海岸', required: 4, camp: [412.65, 26.5] },
];
const recruit = id => Object.entries(species).find(([, pet]) => pet.source === id)?.[0];
const flags = keys => Object.fromEntries(keys.map(key => [key, true]));

// An explorer with both rooms cleared but every boss still alive. In this route
// 2.3 is deliberately left to step 13 so the return trip is also exercised.
function fixture() {
  const litRuins = flags(['1.1', '1.2', '1.4', '2.1', '2.2', '2.4', '2.5', '3.3', '3.5']);
  return {
    xp: 1900, cores: 150, discovered: { ...litRuins }, litRuins,
    defeatedEnemies: flags(['mob-noise-slime']), talkedNpcs: flags(['npc-turing']),
    upgrades: { cannon: 2, shield: 2, thruster: 0, radar: 0 },
    companions: { foundation: 2, echo: 2, 'cavern-spark': 2, 'foam-fin': 1 }, activeCompanion: 'foundation',
    relics: flags(seals.map(id => rooms[id].relic.id)),
    sanctuaries: Object.fromEntries(seals.map(id => [id, { cleared: true, clears: 1 }])),
  };
}

// Step numbers are the game's authored objectives. Gate prerequisites leave the
// step unchanged. On a fresh save 2.3 counts both here and towards the finale.
function plan(short) {
  return [
    ...short ? [] : [[1, 'npc', 'npc-turing'], [2, 'fight', 'mob-noise-slime'], [3, 'upgrade', 'cannon']],
    [4, 'ruin', '1.3'], [5, 'fight', bosses[0], 'foundation'], [6, 'ruin', '1.5'],
    ...short ? [] : [[7, 'ruin', '1.1'], [7, 'room', seals[0], 'echo']],
    [7, 'gate', 1], [7, 'npc', 'npc-hebb'], [8, 'fight', bosses[1], 'echo'],
    ...short ? [] : [[9, 'ruin', '2.1'], [9, 'ruin', '2.2'], [9, 'ruin', '2.3'], [9, 'ruin', '2.4'],
      [9, 'room', seals[1], 'foundation']],
    [9, 'gate', 2], [9, 'npc', 'npc-ada'],
    ...short ? [] : [[10, 'ruin', '3.3'], [11, 'ruin', '3.5']],
    [12, 'ruin', '3.6'],
    ...short ? [[13, 'ruin', '2.3'], [14, 'gate', 2]] : [],
    [14, 'fight', bosses[2], 'cavern-spark'],
  ].map(([step, kind, id, lead]) => ({ step, kind, id, lead }));
}

function gateReady(game, number) {
  const count = Object.entries(game.litRuins ?? {}).filter(([key, on]) => on && key.startsWith(number + '.')).length;
  return count >= gates[number - 1].required && !!game.sanctuaries?.[seals[number - 1]]?.cleared;
}
function checkRoom(game, room) {
  assert.equal(game.sanctuaries[room.id].cleared, true);
  assert.equal(game.sanctuaries[room.id].clears, 1);
  assert.equal(game.relics[room.relic.id], true);
  assert.ok(game.companions[room.exclusiveCompanionId] >= 1);
}
function progress(game) {
  return {
    litRuins: game.litRuins, defeatedEnemies: game.defeatedEnemies, talkedNpcs: game.talkedNpcs,
    sanctuaries: game.sanctuaries, relics: game.relics, companions: game.companions, upgrades: game.upgrades,
    activeCompanion: game.activeCompanion, xp: game.xp, cores: game.cores,
  };
}
function checkComplete(game) {
  assert.ok(!game.legacyLearningPath && !game.legacyGateAccess, 'Legacy skip detected');
  assert.equal(quests.length, 14);
  for (const { target: { type, id } } of quests) {
    if (type === 'upgrade') assert.ok(game.upgrades.cannon >= 1);
    else {
      const ledger = { npc: 'talkedNpcs', station: 'litRuins', enemy: 'defeatedEnemies' }[type];
      assert.equal(game[ledger][id], true, 'Unfinished ' + id);
    }
  }
  for (const id of seals) checkRoom(game, rooms[id]);
  for (const { number } of gates) assert.ok(gateReady(game, number));
  for (const id of ['echo', 'kite', 'mirror']) assert.ok(game.companions[id] >= 1);
  assert.ok(Object.values(game.quizSolved ?? {}).every(v => !v));
}
function checkReward(before, after, xp, cores) {
  // A daily commission or achievement may pay out on the same action.
  assert.ok(after.xp - before.xp >= xp && after.cores - before.cores >= cores,
    'Missing reward ' + JSON.stringify({ xp, cores, gained: [after.xp - before.xp, after.cores - before.cores] }));
}
function skillOrder(heavy) {
  return heavy ? ['shelter', 'fusion', 'signature', 'pulse'] : ['fusion', 'signature', 'resonance', 'pulse'];
}
function instruction(label) {
  const match = label.match(/^风印 (\d+) · (?:已点亮|指向([东南西])，顺时针旋转)$/);
  assert.ok(match, 'Unrecognized wind seal: ' + label);
  return { index: Number(match[1]), remaining: match[2] ? 4 - '北东南西'.indexOf(match[2]) : 0 };
}

// Node's native type stripping runs the actual progress, roster and combat rules
// in one process. Only the save transport is replaced. No app or renderer boots.
async function selfTest() {
  const { registerHooks } = await import('node:module');
  const moduleURL = code => 'data:text/javascript,' + encodeURIComponent(code);
  const memory = moduleURL('const state={};export function readSaveRecord(k){return structuredClone(state[k])}' +
    'export function writeSaveRecord(k,v){state[k]=structuredClone(v)}');
  const hooks = registerHooks({ resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(root.href)) return next(id, ctx);
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
    if (id === new URL('app/appSave.ts', root).href) return { url: memory, shortCircuit: true };
    if (id.endsWith('/travellers.bind.json') && !ctx.importAttributes?.type) {
      // The app normally gets this named JSON export from Vite.
      const url = moduleURL('import data from ' + JSON.stringify(id) + ' with {type:"json"};export const {palettes}=data;');
      return { url, shortCircuit: true };
    }
    const resolved = next(id, ctx);
    return id.endsWith('.json') ? { ...resolved, importAttributes: { type: 'json' } } : resolved;
  } });
  try {
    const game = await import('@/app/gameState');
    const battle = await import('@/world/combat/petBattle');
    const { ActionEngine } = await import('@/world/combat/actionEngine');
    const { fieldMatch } = await import('@/world/combat/actionMatches');
    const { activeMainQuest } = await import('@/world/rpg/rpgContent');
    const { computeAdventureFlow } = await import('@/world/rpg/knowledgeFlow');
    const { ADVENTURE_GATES, ADVENTURE_CAMPS } = await import('@/world/render/adventureLocations');
    for (const gate of gates) {
      const def = ADVENTURE_GATES[gate.number - 1];
      assert.deepEqual([def.from, def.to, def.required], [gate.from, gate.to, gate.required]);
      const { x, z, arrivalOffsetZ } = ADVENTURE_CAMPS[gate.to];
      assert.deepEqual(gate.camp, [x + 1.65, z + arrivalOffsetZ]);
    }
    const { readSaveRecord, writeSaveRecord } = await import(memory);
    const snap = game.getGameSnapshot;
    function restore(record) {
      writeSaveRecord('game', record);
      game.refreshGameState();
    }
    assert.equal(Object.keys(sites).length, 21);
    assert.deepEqual(['东', '南', '西'].map(d => instruction('风印 1 · 指向' + d + '，顺时针旋转').remaining), [3, 2, 1]);
    assert.equal(instruction('风印 3 · 已点亮').remaining, 0);
    report.simulations = [];
    for (const short of [false, true]) {
      const run = { route: short ? 'fixture' : 'full', gates: [], ruins: [], duels: [], bossWins: [] };
      report.simulations.push(run);
      restore(short ? fixture() : undefined);
      assert.ok(bosses.every(id => !snap().defeatedEnemies[id]));
      for (const { step, kind, id, lead } of plan(short)) {
        report.current = run.route + '/' + id;
        assert.equal(activeMainQuest(snap())?.step, step, id + ' objective');
        const target = quests[step - 1].target;
        if (kind === 'npc' || kind === 'fight') assert.equal(target.id, id);
        if (kind === 'ruin' && target.id !== id) {
          // Detours use the first unlit site in the gate's region.
          assert.equal(Object.keys(sites).find(key => key[0] === id[0] && !snap().completed[key]), id);
        }
        if (lead) game.equipCompanion(lead);
        const before = snap();
        const flow = computeAdventureFlow(before.completed, before);
        if (kind === 'npc') {
          const npc = guides[id];
          assert.ok(game.recordNpcLesson(id, npc.chapters, npc.rewardXp, npc.rewardCores).firstTalk);
        } else if (kind === 'upgrade') {
          assert.ok(game.upgradeShipModule(id).ok);
        } else if (kind === 'ruin') {
          assert.ok(sites[id] && game.recordChapterMastered(id).isNew);
          assert.ok(snap().litRuins[id]);
          run.ruins.push(id);
        } else if (kind === 'gate') {
          assert.ok(gateReady(before, id) && flow['gate' + id + 'Unlocked']);
          run.gates.push(id);
        } else {
          const room = rooms[id];
          if (room) assert.equal(flow['gate' + (seals.indexOf(id) + 1) + 'Unlocked'], false);
          const enemy = room?.eliteEnemy ?? foes[id];
          let state = battle.beginBattle(before, enemy, !!room);
          assert.equal(state.turn, 1);
          assert.equal(state.foe.hp, enemy.maxHp);
          if (lead) assert.equal(state.team[0].id, lead);
          const duel = { id: enemy.id, moves: [], wards: 0 };
          run.duels.push(duel);
          // Same authored stats and team as the campaign, tested independently
          // at multiple input cadences. The original turn forecast follows.
          duel.action=[];
          const match=fieldMatch(state,enemy);
          assert.equal(match.foes[0].id,enemy.id);
          assert.equal(match.foes[0].hp,enemy.maxHp);
          for(const [index,interval] of [1/16,1/10,1/6].entries()) {
            const live=simulateAction(new ActionEngine({...match,seed:1103+index}),{interval});
            assert.equal(live.outcome,'won','Real-time fight '+enemy.id);
            assert(live.damage>=enemy.maxHp && live.movement>0);
            if(enemy.isBoss)assert(live.moves.includes('signature') && live.dodges>0 && live.breaks>0);
            duel.action.push({interval,seconds:live.seconds,damage:live.damage,combo:live.bestCombo,
              dodges:live.dodges,perfect:live.perfect,breaks:live.breaks,skills:[...new Set(live.moves)]});
          }
          assert.equal(state.foe.hp,enemy.maxHp,'Real-time engine changed the historical input');
          while (state.result !== 'won' && duel.moves.length < 60) {
            assert.notEqual(state.result, 'lost', id);
            const actor = state.team[state.active];
            const action = state.result === 'replace'
              ? { swap: state.team.findIndex(p => p.hp > 0) }
              : { skill: skillOrder(battle.nextIntent(state).heavy).find(k => !battle.skillBlocked(actor, k)) };
            const forecast = battle.forecastPetAction(state, action);
            const beats = battle.playTurn(state, action);
            const next = beats.at(-1).state;
            assert.equal(state.foe.hp - next.foe.hp, forecast.foeDamage);
            assert.equal(next.result, forecast.result);
            duel.moves.push(action.skill ?? 'replace');
            duel.wards += Number(beats.some(b => b.brokeWard));
            state = next;
          }
          assert.equal(state.result, 'won');
          assert.deepEqual(progress(snap()), progress(before));
          if (room) {
            assert.ok(game.recordSanctuaryClear(id, 60).firstClear);
            checkRoom(snap(), room);
          } else {
            assert.ok(game.recordEnemyDefeated(id, enemy.chapterId, enemy.rewardXp, enemy.rewardCores).firstKill);
            checkReward(before, snap(), enemy.rewardXp, enemy.rewardCores);
            if (enemy.isBoss) {
              assert.equal(duel.wards, 1);
              assert.ok(duel.moves.includes('fusion'));
              run.bossWins.push(id);
            }
            const pet = recruit(id);
            if (pet && id !== bosses.at(-1)) assert.ok(game.captureCompanion(pet, species[pet].tuning));
          }
        }
      }
      assert.deepEqual(run.bossWins, bosses);
      const saved = readSaveRecord('game');
      checkComplete(saved);
      restore(JSON.parse(JSON.stringify(saved)));
      assert.equal(activeMainQuest(snap()), null);
      assert.deepEqual(progress(snap()), progress(saved));
      run.objectives = quests.length;
    }
  } finally { hooks.deregister(); }
}


async function browserCampaign() {
  assert.ok(args.url, 'Provide --url pointing to the ordinary adventure entry, or use --self-test');
  const url = new URL(args.url);
  assert.ok(/^https?:$/.test(url.protocol) && !url.username && !url.password);
  assert.ok(!url.searchParams.getAll('playtest').some(v => v !== '0'), 'No playtest flags');
  assert.ok(!url.hash || /^#\/(?:world)?$/.test(url.hash), 'Use the default adventure entry');
  const short = route === 'fixture';
  if (args.states) {
    // Export only a fresh local adventure run, never imported or external state.
    assert.ok(!short && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
    await mkdir(args.states, {recursive:true});
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: !args.headed,
    executablePath: args['executable-path'] || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  let page;
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 960 }, locale: 'zh-CN',
      storageState: short ? { cookies: [], origins: [{ origin: url.origin,
        localStorage: [{ name: 'mtlab.game.v1', value: JSON.stringify(fixture()) }] }] } : undefined,
    });
    page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.setDefaultNavigationTimeout(90000);
    Object.assign(report, { campaignComplete: false, persisted: false, bossWins: [], gates: [], ruins: [],
      sanctuaries: [], duels: [], recruited: [], objectives: [], errors: [], clicks: 0 });
    page.on('pageerror', error => report.errors.push(error.message));
    await play(page, url, short);
    assert.deepEqual(report.errors, []);
  } catch (error) {
    if (page && !page.isClosed()) {
      report.visible = await page.locator('body').innerText({ timeout: 3000 }).then(t => t.slice(0, 900), () => '');
    }
    throw error;
  } finally { await browser.close(); }
}

async function play(page, url, short) {
  const { committed } = await import('./adventure-save.mjs');
  const el = selector => page.locator(selector);
  const world = el('.world.world--adventure[data-game-mode=adventure]');
  const mission = el('.world__mission');
  const ending = el('.world__homecoming');
  const ready = () => el('.sea-passage').first().waitFor({ state: 'hidden', timeout: 120000 });
  const until = (predicate, arg, timeout = 30000) => page.waitForFunction(predicate, arg, { timeout });
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const hit = async locator => {
    await locator.waitFor({ state: 'visible' });
    // Locator.click also checks stability, hit testing and disabled state.
    await locator.click();
    report.clicks++;
  };
  const saved = async (test = () => true) => {
    const end = Date.now() + 15000;
    do {
      const record = await page.evaluate(committed);
      if (record && test(record.game, record.checkpoint)) {
        assert.equal(record.schema, 1);
        assert.ok(!record.game.legacyLearningPath && !record.game.legacyGateAccess);
        return record;
      }
      await page.waitForTimeout(120);
    } while (Date.now() < end);
    throw Error('Committed save did not reach ' + report.current);
  };
  async function open(reload) {
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await world.waitFor({ timeout: 120000 });
    assert.notEqual(await world.getAttribute('data-playtest'), 'true', 'Supply the release build or ?playtest=0');
    await until(() => window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'), null, 120000);
    await ready();
    if (await world.getAttribute('data-panels') === 'folded') {
      const menu = el('.world__travel-toggle');
      const expand = button(world, '展开侧栏');
      if (!await expand.isVisible() && await menu.isVisible()) await hit(menu);
      if (await expand.isVisible()) await hit(expand);
      else await hit(button(world, '展开旅途详情'));
      if (await menu.isVisible() && await menu.getAttribute('aria-expanded') === 'true') await hit(menu);
    }
    await el('.world[data-panels=expanded]').waitFor();
  }
  async function objective({ step, kind, id, lead }) {
    await ready();
    const q = quests[step - 1];
    const bearing = mission.locator('.world__mission-bearing');
    await bearing.getByText('主线 ' + step + '/' + quests.length, { exact: true }).waitFor();
    if (await bearing.getAttribute('aria-expanded') === 'false') await hit(bearing);
    await mission.locator('.world__mission-route strong').filter({ hasText: q.title }).waitFor();
    if (lead) {
      const party = el('.field-party');
      await party.waitFor();
      if (await party.getAttribute('data-fold') === 'true') await hit(party.locator('.field-party__fold'));
      const pet = party.locator('[data-member="' + lead + '"]');
      await pet.waitFor();
      if (await pet.getAttribute('aria-pressed') !== 'true') await hit(pet);
      await saved(game => game.activeCompanion === lead);
    }
    const detour = kind === 'ruin' && id !== q.target.id;
    const label = kind === 'upgrade' ? '打开工坊' : kind === 'gate' ? '抵达渡门' :
      kind === 'room' ? '抵达秘境' : detour ? '抵达遗迹' : '快捷抵达';
    const target = kind === 'gate' ? gates[id - 1].title : kind === 'room' ? rooms[id].name :
      detour ? sites[id] : q.target.label;
    await mission.locator('.route-target').filter({ hasText: target }).waitFor({ state: 'attached' });
    await hit(button(mission.locator('#mission-actions'), label));
    report.objectives.push({ step, label, id });
  }

  async function guide(id) {
    const npc = guides[id];
    const dialog = page.getByRole('dialog').filter({ has: el('.guide-visit') });
    for (let i = 0; i < npc.dialogue.length; i++) {
      await dialog.locator('.guide-visit p').filter({ hasText: npc.dialogue[i].text }).waitFor();
      await hit(button(dialog, i === npc.dialogue.length - 1 ? '记下线索' : '再听一段'));
    }
    await dialog.waitFor({ state: 'hidden' });
    await saved(game => game.talkedNpcs?.[id]);
  }
  async function forge() {
    const dialog = page.getByRole('dialog', { name: '行装工坊' });
    const card = dialog.locator('.rpg-forge__card').filter({ hasText: '唤灵风铃' });
    const before = (await saved()).game;
    await hit(card.getByRole('button', { name: /升级/ }));
    const after = (await saved(game => game.upgrades?.cannon === 1)).game;
    assert.equal(before.cores - after.cores, 40);
    await hit(button(dialog, '关闭行装工坊'));
  }
  async function windSeal(id) {
    const panel = el('.station-console');
    await panel.locator('.world__island-head strong').filter({ hasText: sites[id] }).waitFor();
    const dials = panel.locator('.wind-seal button');
    await dials.first().waitFor();
    assert.equal(await dials.count(), 3);
    const before = (await saved()).game;
    assert.ok(!before.litRuins?.[id]);
    const turns = [];
    for (let i = 0; i < 3; i++) {
      const dial = dials.nth(i);
      const start = instruction(await dial.getAttribute('aria-label'));
      assert.equal(start.index, i + 1);
      assert.ok(start.remaining > 0);
      turns.push(start.remaining);
      for (let n = start.remaining; n > 0; n--) {
        assert.equal(await dial.getAttribute('aria-pressed'), 'false');
        await hit(dial);
        if (i === 2 && n === 1) break; // solved controls are replaced by the receipt
        assert.equal(instruction(await dial.getAttribute('aria-label')).remaining, n - 1);
        assert.equal(await dial.getAttribute('aria-pressed'), String(n === 1));
      }
    }
    await panel.locator('.world__badge.is-done').filter({ hasText: '已点亮' }).waitFor();
    const after = (await saved(game => game.litRuins?.[id])).game;
    checkReward(before, after, 120, 35);
    assert.equal(after.discovered[id], true);
    assert.equal(Object.values(after.litRuins).filter(Boolean).length,
      Object.values(before.litRuins ?? {}).filter(Boolean).length + 1);
    report.ruins.push({ id, turns });
    await hit(button(panel, '继续探索'));
    await panel.waitFor({ state: 'hidden' });
    await el('.world[data-land=' + ['sector-start', 'sector-arch', 'sector-deep'][Number(id[0]) - 1] + ']').waitFor();
  }

  async function capture(id) {
    const speciesId = recruit(id);
    if (!speciesId || id === bosses.at(-1)) return;
    const pet = species[speciesId];
    const panel = el('.world__capture').filter({ hasText: pet.name });
    const slider = panel.getByRole('slider', { name: '心跳共鸣' });
    await slider.press('Home');
    for (let n = 0; n < pet.tuning; n += 5) await slider.press('ArrowRight');
    assert.match(await slider.getAttribute('aria-valuetext'), /已合拍/);
    await hit(button(panel, '收服'));
    await panel.waitFor({ state: 'hidden' });
    await saved(game => game.companions?.[speciesId] === 1);
    report.recruited.push(speciesId);
  }

  async function duel(id) {
    if(args['legacy-turns'])return legacyDuel(id);
    const room=rooms[id],enemy=room?.eliteEnemy??foes[id];
    const panel=el(actionPanel);
    const settled=game=>room?!!game.sanctuaries?.[id]?.cleared:!!game.defeatedEnemies?.[id];
    let before;
    const live=await playAction(page,{enemyId:enemy.id,
      async onLive(s) {
        const foe=s.foe.team[s.foe.active];
        assert.deepEqual([foe.name,foe.hp,foe.max],[enemy.name,enemy.maxHp,enemy.maxHp]);
        await panel.locator('.ah-vitals[data-side=foe]').filter({hasText:enemy.name}).waitFor();
        await panel.locator('[data-read=foecount]').filter({hasText:enemy.maxHp+'/'+enemy.maxHp}).waitFor();
        if(enemy.isBoss) {
          assert(s.foe.maxPoise>0 && s.foe.poise===s.foe.maxPoise);
          await panel.locator('[data-read=poise]').waitFor();
        }
        await until(id=>{
          const p=window.__worldPerf;
          return p.partnerId===id && p.travellerVisible && p.companionVisible;
        },s.activeId,4000);
        assert.equal(await panel.locator('.ah-vitals[data-side=player]>div:first-child b').innerText(),
          s.player.team[s.active].name);
        assert.doesNotMatch(await panel.innerText(),/合体/);
        before=await saved();
        assert(!settled(before.game),'Already defeated '+id);
      },
      async beforeFinish(row) {
        assert(row.damage>=enemy.maxHp && row.movement>0);
        if(enemy.isBoss)assert(row.moves.includes('signature') && row.dodges>0 && row.breaks>0,
          'Missing boss skill, dodge or poise break');
        await page.waitForTimeout(650);
        const pending=(await saved()).game;
        assert(!settled(pending),'Reward recorded before confirmation');
        assert.deepEqual([pending.xp,pending.cores],[before.game.xp,before.game.cores]);
      },
    });
    const row={...live,id:enemy.id,initialHp:enemy.maxHp,confirmed:false};
    report.duels.push(row);
    const after=await saved(settled);
    assert(after.revision>before.revision);
    checkReward(before.game,after.game,room?.firstClearXp??enemy.rewardXp,
      room?.firstClearShards??enemy.rewardCores);
    row.confirmed=true;
    row.revision=after.revision;
    if(room)checkRoom(after.game,room);
    if(enemy.isBoss)report.bossWins.push(enemy.id);
  }
  async function legacyDuel(id) {
    const room = rooms[id];
    const enemy = room?.eliteEnemy ?? foes[id];
    const panel = el('.story-duel[role=dialog][aria-label="精灵对战"]');
    const rival = panel.locator('.duel__rival');
    const partner=async action=>{
      const cue=panel.locator('.fusion-crest[data-partner-id][data-partner-action="'+action+'"]');
      await cue.locator('.partner-cue__hand').waitFor();
      await cue.locator('.partner-cue__paw').waitFor();
      const id=await cue.getAttribute('data-partner-id');
      assert.ok(id);
      await until(id=>{
        const p=window.__worldPerf;
        return p.partnerId===id && p.travellerVisible===true && p.companionVisible===true;
      },id,4000);
      return id;
    };
    const hp = async () => Number(await rival.getByRole('meter').getAttribute('aria-valuenow'));
    await rival.filter({ hasText: enemy.name }).waitFor();
    await partner('cheer');
    assert.doesNotMatch(await panel.innerText(),/合体/);
    assert.equal(await panel.getAttribute('data-turn'), '1');
    assert.equal(await panel.getAttribute('data-result'), 'choose');
    assert.equal(await hp(), enemy.maxHp);
    if (enemy.isBoss) assert.match(await rival.locator('.duel__detail').innerText(), /护盾 ×2/);
    const before = await saved();
    const settled = game => room ? !!game.sanctuaries?.[id]?.cleared : !!game.defeatedEnemies?.[id];
    assert.ok(!settled(before.game), 'Already defeated ' + id);
    const row = { id: enemy.id, initialHp: enemy.maxHp, actions: [], wards: 0, confirmed: false };
    report.duels.push(row);
    for (let i = 0; i < 60; i++) {
      await el('.story-duel[aria-busy=false]').waitFor();
      const result = await panel.getAttribute('data-result');
      const turn = Number(await panel.getAttribute('data-turn'));
      const oldHp = await hp();
      if (result === 'won') {
        assert.equal(oldHp, 0);
        assert.ok(row.actions.length > 0);
        if (enemy.isBoss) assert.equal(row.wards, 1, 'Boss ward was never broken');
        const confirm = button(panel, '继续净化');
        await confirm.waitFor();
        // Allow an erroneous premature SaveService write (420 ms debounce) to commit.
        await page.waitForTimeout(650);
        const pending = (await saved()).game;
        assert.ok(!settled(pending), 'Reward recorded before confirmation');
        assert.deepEqual([pending.xp, pending.cores], [before.game.xp, before.game.cores]);
        await hit(confirm);
        await panel.waitFor({ state: 'hidden' });
        const after = await saved(settled);
        assert.ok(after.revision > before.revision);
        checkReward(before.game, after.game, room?.firstClearXp ?? enemy.rewardXp,
          room?.firstClearShards ?? enemy.rewardCores);
        row.confirmed = true;
        row.revision = after.revision;
        if (room) checkRoom(after.game, room);
        if (enemy.isBoss) report.bossWins.push(enemy.id);
        return;
      }
      if (result === 'replace') {
        await hit(panel.locator('.duel__team button:enabled').first());
        await el('.story-duel[data-result=choose][aria-busy=false]').waitFor();
        await partner('cheer');
        assert.equal(Number(await panel.getAttribute('data-turn')), turn);
        row.actions.push({ turn, skill: 'replace' });
        continue;
      }
      assert.equal(result, 'choose', enemy.name + ' lost on turn ' + turn);
      const heavy = await panel.locator('.duel__report .is-heavy').isVisible();
      await hit(panel.locator('button[title="回合推演"]'));
      const available = await panel.locator('button[data-skill]:enabled').evaluateAll(
        nodes => nodes.map(node => node.dataset.skill));
      const skill = skillOrder(heavy).find(name => available.includes(name));
      assert.ok(skill, 'No selectable move on turn ' + turn);
      const move = panel.locator('button[data-skill="' + skill + '"]');
      if(skill==='fusion')assert.match(await move.innerText(),/共鸣技/);
      const forecast = await move.locator(skill === 'fusion' ? 'span' : '.duel__forecast b').textContent();
      const prediction = forecast.match(/(?:对手|敌)\s*−(\d+)/);
      assert.ok(prediction, 'No damage preview: ' + forecast);
      const damage = Number(prediction[1]);
      if (forecast.includes('破盾')) row.wards++;
      if (enemy.isBoss && turn === 1) assert.match(forecast, /破盾/);
      await hit(move);
      await el('.story-duel[aria-busy=false][data-turn="' + (turn + 1) + '"]').waitFor();
      const left = await hp();
      if(await panel.getAttribute('data-result')==='choose') {
        await partner(skill==='shelter' ? 'guard' : skill==='fusion' || skill==='resonance' ? 'highFive' : 'assist');
      }
      if (enemy.isBoss && turn === 1) assert.doesNotMatch(await rival.locator('.duel__detail').innerText(), /护盾 ×/);
      assert.equal(oldHp - left, damage, 'Damage differs from visible forecast');
      row.actions.push({ turn, skill, damage, left });
    }
    throw Error('Turn budget exceeded: ' + id);
  }

  async function gate(number) {
    const { to, title, camp } = gates[number - 1];
    const prompt = el('.world__interact-prompt').filter({ hasText: title }).filter({ hasText: '通行' });
    await ready();
    await prompt.waitFor();
    const before = await saved();
    assert.ok(gateReady(before.game, number));
    await until(n => window.__worldPerf['gate' + n] === true, number);
    await hit(prompt);
    await el('.world[data-land=' + to + ']').waitFor();
    await ready();
    await until(([x, z]) => Math.hypot(window.__worldPerf.x - x, window.__worldPerf.z - z) < 3, camp);
    const landed = await saved((_, p) => p && !p.trackId && Math.hypot(p.x - camp[0], p.z - camp[1]) < 3);
    assert.deepEqual(progress(landed.game), progress(before.game));
    report.gates.push({ number, to, x: landed.checkpoint.x, z: landed.checkpoint.z });
  }

  // All movement is genuine keyboard input. The world telemetry is read-only.
  async function walk(predicate, arg) {
    await page.keyboard.down('w');
    try { await until(predicate, arg); }
    finally { await page.keyboard.up('w'); }
  }
  async function sanctuary(id) {
    const room = rooms[id];
    const number = seals.indexOf(id) + 1;
    const hud = el('.room-guide[data-place="' + id + '"]');
    const ability = el('.world__companion-actions .world__companion-ability');
    await ready();
    const entrance = el('.world__interact-prompt[data-portal=true]').filter({ hasText: room.name });
    await entrance.filter({ hasText: '踏入秘境' }).waitFor();
    await until(n => window.__worldPerf['gate' + n] === false, number);
    await hit(entrance);
    await hud.locator('.room-cue').waitFor({ timeout: 120000 });
    await ready();
    await until(key => window.__worldPerf.sanctuaryId === key, id);
    const steps = { id, abilities: 0, mode: room.knowledgeModes[1], cleared: false };
    report.sanctuaries.push(steps);
    const fieldPair=ability=>until(ability=>{
      const p=window.__worldPerf;
      return !!p.partnerId && p.partnerAbility===ability && p.travellerVisible===true && p.companionVisible===true;
    },ability,4000);
    async function fly(edge, landing) {
      await walk(z => {
        const p = window.__worldPerf;
        return p.z >= z - 0.02 && p.z <= z + 0.6 && p.speed < 0.12;
      }, edge);
      await hit(ability.filter({ hasText: '乘风飞行' }));
      await fieldPair('flight');
      await until(z => Math.abs(window.__worldPerf.z - z) < 0.1 && Math.abs(window.__worldPerf.x) < 0.1, landing);
      steps.abilities++;
    }
    if (number === 1) {
      for (const [i, wall] of [26, -4].entries()) {
        await walk(z => {
          const p = window.__worldPerf;
          return p.z > z + 1.1 && p.z < z + 3.1 && p.speed < 0.12;
        }, wall);
        await hud.locator('.room-cue').filter({ hasText: i + '/2' }).waitFor();
        await hit(ability.filter({ hasText: '协力追击' }));
        await fieldPair('assist');
        await hud.locator('.room-cue').filter({ hasText: i === 0 ? '1/2' : '中央绿环' }).waitFor();
        steps.abilities++;
      }
    } else await fly(24.4, 10.2);
    const mode = hud.locator('.room-choice');
    await hit(mode);
    await hit(button(hud.locator('.room-modes__panel'), steps.mode));
    await hud.locator('.room-choice[aria-pressed=true]').filter({ hasText: steps.mode }).waitFor();
    await until(() => window.__worldPerf.sanctuaryMode === 1);
    // Walk over the corresponding green ring after selecting it in the HUD.
    await walk(z => window.__worldPerf.z < z, number === 1 ? -18.5 : 6.2);
    if (number === 2) await fly(-10.6, -26.8);
    await walk(z => window.__worldPerf.z < z, room.eliteEnemy.patrolCenter[2] + 3);
    await hud.locator('.room-cue').filter({ hasText: room.eliteEnemy.name }).waitFor();
    const target = el('.world__target-bar').filter({ hasText: room.eliteEnemy.name });
    await hit(target.locator('.world__target-actions button').filter({ hasText: /出战|迎战/ }));
    await duel(id);
    await until(() => window.__worldPerf.sanctuaryCleared === true);
    await hud.locator('.room-steps[aria-label*="已通关"]').waitFor();
    await hit(hud.locator('button[title="返回群岛"]'));
    await until(n => window.__worldPerf.sanctuaryId === null && window.__worldPerf['gate' + n], number);
    steps.cleared = true;
  }

  const snapshot = async name => {
    if (!args.states) return;
    const state = await page.context().storageState({indexedDB:true});
    const origin = state.origins.find(entry => entry.origin === url.origin);
    assert.ok(origin?.indexedDB?.some(db => db.name === 'echo-isles' &&
      db.stores.some(store => store.name === 'saveSlots' &&
        store.records.some(r => r.value.key === 'main' && r.value.envelope?.payload?.game))));
    assert.equal(state.origins.length, 1);
    assert.deepEqual(state.cookies, []);
    await writeFile(join(args.states, name + '.json'), JSON.stringify(state), {flag:'wx'});
  };
  report.current = 'adventure entry';
  await open(false);
  const first = await saved(game => !short || game.defeatedEnemies?.['mob-noise-slime']);
  assert.ok(bosses.every(id => !first.game.defeatedEnemies?.[id]));
  assert.equal(Object.values(first.game.litRuins ?? {}).filter(Boolean).length, short ? 9 : 0);
  await until(unlocked => window.__worldPerf.gate1 === unlocked && window.__worldPerf.gate2 === unlocked, short);
  for (const action of plan(short)) {
    const { step, kind, id } = action;
    report.current = [step, kind, id].join('/');
    console.log('[campaign]', report.current, 'clicks', report.clicks);
    if (kind === 'gate') await el('.world[data-land=' + gates[id - 1].from + ']').waitFor();
    if (args.states && step === 14 && kind === 'fight' && id === bosses.at(-1)) {
      await saved(game => bosses.slice(0,-1).every(key => game.defeatedEnemies?.[key]) &&
        !game.defeatedEnemies?.[id] && gateReady(game, 2));
      await snapshot('before-final-boss');
    }
    await objective(action);
    if (kind === 'npc') await guide(id);
    else if (kind === 'upgrade') await forge();
    else if (kind === 'ruin') await windSeal(id);
    else if (kind === 'gate') await gate(id);
    else if (kind === 'room') await sanctuary(id);
    else {
      await duel(id);
      await capture(id);
    }
  }
  report.current = 'homecoming';
  await ending.getByRole('status').filter({ hasText: '主线完成' }).waitFor();
  assert.deepEqual(report.bossWins, bosses);
  assert.ok(report.duels.every(duel => duel.confirmed));
  assert.deepEqual(report.gates.map(g => g.number), short ? [1, 2, 2] : [1, 2]);
  assert.deepEqual(report.sanctuaries.filter(s => s.cleared && s.abilities === 2).map(s => s.id), short ? [] : seals);
  const complete = await saved(game => game.defeatedEnemies?.[bosses.at(-1)]);
  checkComplete(complete.game);
  if(args['legacy-turns'])assert.ok(report.duels.some(row => row.actions.some(turn => turn.skill === 'fusion')));
  else assert(report.duels.some(row=>row.moves.includes('resonance')),'No real-time finisher');
  report.campaignComplete = true;
  const explore = button(ending, '继续探索');
  // The last objective can outlive the mission rail. Verify its whole tap
  // area against the actual hit-test tree before using it and after reload.
  const checkExplore = async () => {
    const metrics = await explore.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const blocked = [];
      for (const u of [.15, .5, .85]) for (const v of [.2, .5, .8]) {
        const hit = document.elementFromPoint(x + u * width, y + v * height);
        if (!button.contains(hit)) blocked.push(hit?.className ?? 'outside');
      }
      return { viewport: [innerWidth, innerHeight], x, y, width, height, blocked };
    });
    (report.explore ??= []).push(metrics);
    assert.ok(metrics.width >= 44 && metrics.height >= 44, JSON.stringify(metrics));
    assert.deepEqual(metrics.blocked, [], JSON.stringify(metrics));
  };
  await checkExplore();
  await hit(explore);
  await ending.waitFor({ state: 'hidden' });
  report.current = 'reload committed campaign';
  await open(true);
  await ending.getByRole('status').filter({ hasText: '主线完成' }).waitFor();
  assert.equal(await mission.count(), 0);
  await until(() => window.__worldPerf.gate1 && window.__worldPerf.gate2);
  const restored = await saved();
  checkComplete(restored.game);
  assert.ok(restored.revision >= complete.revision);
  assert.deepEqual(progress(restored.game), progress(complete.game));
  report.save = { before: complete.revision, after: restored.revision, schema: restored.schema,
    quests: quests.length, lit: Object.values(restored.game.litRuins).filter(Boolean).length };
  await snapshot('after-ending');
  report.persisted = true;
  if (short) {
    for (const [width, height] of [[1280, 720], [932, 430], [667, 320], [390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await checkExplore();
    }
    await hit(explore);
    await ending.waitFor({ state: 'hidden' });
  }
}

try {
  assert.ok(['full', 'fixture'].includes(args.route), 'Expected --route full|fixture');
  if (args['self-test']) await selfTest();
  else await browserCampaign();
  delete report.current;
  report.ok = true;
} catch (error) {
  report.error = error.stack ?? String(error);
  process.exitCode = 1;
}
report.elapsedMs = Date.now() - started;
if (args.json) {
  await mkdir(dirname(args.json), { recursive: true });
  await writeFile(args.json, JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
