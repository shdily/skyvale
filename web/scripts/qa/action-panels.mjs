// Single-threaded CPU tests from web/. Invoke the actual panel handlers in
// memory, replacing the DOM, React hooks and save storage with local fixtures.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

Date.now = () => 1798515855562;
const data = code => 'data:text/javascript,' + encodeURIComponent(code);
const hooks = data('export const {useState,useRef,useEffect,useMemo,useSyncExternalStore}=globalThis.panelHooks;');
const jsx = data('export const jsx=(type,props)=>({type,props}), jsxs=jsx, Fragment="fragment";');
const memory = data([
  'const store = new Map();',
  'export const readSaveRecord = key => structuredClone(store.get(key));',
  'export const writeSaveRecord = (key,value) => store.set(key,structuredClone(value));',
].join('\n'));
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
globalThis.window = { localStorage, setTimeout: callback => { callback(); return 1; }, clearTimeout() {} };
globalThis.location = { search: '' };

let ui;
const init = value => typeof value === 'function' ? value() : value;
globalThis.panelHooks = {
  useState(value) {
    const { slots } = ui;
    const i = ui.index++;
    if (!(i in slots)) slots[i] = init(value);
    return [slots[i], update => { slots[i] = typeof update === 'function' ? update(slots[i]) : update; }];
  },
  useRef: value => globalThis.panelHooks.useState({ current: value })[0],
  useMemo: create => create(),
  useEffect(fn) {
    const i = ui.index++;
    if (!(i in ui.cleanup)) ui.cleanup[i] = fn();
  },
  useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
};

const root = pathToFileURL(resolve('src') + '/').href;
const mapped = url => ({ url, shortCircuit: true });
registerHooks({
  resolve(id, ctx, next) {
    if (id === 'react' && (ctx.parentURL.endsWith('.tsx') || ctx.parentURL.endsWith('/app/gameState.ts'))) return mapped(hooks);
    if (id === 'react/jsx-runtime') return mapped(jsx);
    if (id.endsWith('.css')) return mapped(data(''));
    if (id === '@/ui/components') return mapped(data('export const Dialog="dialog"'));
    if (id === './VoyageIcon') return mapped(data('export const VoyageIcon="icon"'));
    if (id === '@/app/toast') return mapped(data('export const toast=()=>{}'));
    if (id.startsWith('@/')) id = new URL(id.slice(2), root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(root)) return next(id, ctx);
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
    if (id.endsWith('/app/appSave.ts')) return mapped(memory);
    if (id.endsWith('/travellers.bind.json') && !ctx.importAttributes?.type) {
      return mapped(data('import entries from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=entries;'));
    }
    const result = next(id, ctx);
    return id.endsWith('.json') ? { ...result, importAttributes: { type: 'json' } } : result;
  },
  load(id, ctx, next) {
    if (!id.endsWith('.tsx')) return next(id, ctx);
    const raw = next(id, { ...ctx, format: 'module' }).source;
    const source = ts.transpileModule(Buffer.from(raw).toString('utf8'), {
      fileName: id, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    return { format: 'module', source, shortCircuit: true };
  },
});

const { GymChallengePanel } = await import('@/world/ui/GymChallengePanel.tsx');
const { TrainerPanel } = await import('@/world/ui/TrainerPanel.tsx');
const { PVPPanel } = await import('@/world/ui/PVPPanel.tsx');
const { RankingBoard } = await import('@/world/ui/RankingBoard.tsx');
const { GYMS, readGymProgress } = await import('@/world/rpg/gymChallenge');
const { TRAINERS } = await import('@/world/rpg/trainerBattle');
const { ActionEngine } = await import('@/world/combat/actionEngine');
const { readStore, writeStore, replaySteps, createActionRequest } = await import('@/world/rpg/battleRecord');
const { readProfile } = await import('@/world/rpg/rankingSystem');
const game = await import('@/app/gameState');
const { readSaveRecord, writeSaveRecord } = await import(memory);
const saved = () => readSaveRecord('game');
const state = () => ({ game: saved(), ladder: readProfile(), records: readStore() });
const initial = {
  ...game.readGame(), xp: 6000, cores: 100, companions: { foundation: 3, moss: 3, echo: 3 },
  battleOrder: ['foundation', 'moss', 'echo'], activeCompanion: 'foundation', petPark: { unlocked: true },
};
writeSaveRecord('game', initial);
game.refreshGameState();

const flatten = node => !node || typeof node !== 'object' ? [] : Array.isArray(node)
  ? node.flatMap(flatten) : [node, ...flatten(node.props?.children)];
const label = node => Array.isArray(node) ? node.map(label).join('') : node?.props
  ? label(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
function mount(component, props = {}) {
  const instance = { slots: [], index: 0, cleanup: [] };
  const calls = [];
  let accepted = true;
  const onAction = (match, finish) => { calls.push({ match, finish }); return accepted; };
  const draw = () => {
    ui = instance;
    ui.index = 0;
    return component({ ...props, onAction });
  };
  const button = (name, index = 0) => {
    const tree = draw();
    const entry = flatten(tree).filter(node => node.type === 'button' && !node.props.disabled && label(node).includes(name))[index];
    assert.ok(entry, name + ' missing from ' + label(tree).slice(0, 140));
    return entry.props.onClick;
  };
  return {
    draw, button, calls, click: (...args) => button(...args)(),
    accept: value => { accepted = value; },
    close: () => instance.cleanup.forEach(fn => fn?.()),
  };
}


function play(match, intent = 'won') {
  const moments = [];
  const arena = new ActionEngine({ ...match, seed: 1921 }, event => {
    if (event.kind !== 'hit' && event.kind !== 'crit') return;
    const side = event.side === 'player' ? 'foe' : 'player';
    const body = arena.state[side];
    moments.push({ seconds: arena.state.time, side, actor: body.team[body.active].id, text: event.text, damage: event.value });
  });
  if (intent === 'fled') arena.command({ kind: 'flee' });
  for (let i = 0; i < 3000 && !arena.result(); ++i) {
    if (intent === 'won') {
      const { player, foe } = arena.state;
      const x = foe.x - player.x, z = foe.z - player.z, distance = Math.hypot(x, z);
      arena.command({ kind: 'move', x: distance > 4 ? x : 0, z: distance > 4 ? z : 0 });
      if (foe.cast && foe.cast.move.windup - foe.cast.elapsed < .15 && foe.cast.move.shape !== 'bolt') {
        arena.command({ kind: 'dodge' });
      }
      if (!(distance <= 5 && arena.command({ kind: 'skill', index: 3 }))
        && !(distance <= 3.6 && arena.command({ kind: 'skill', index: 1 }))) {
        arena.command({ kind: 'skill', index: 0 });
      }
    }
    arena.advance(.05);
  }
  const result = arena.result();
  assert.equal(result?.outcome, intent, match.mode);
  return { ...result, moments };
}

function begin(panel, label, mode) {
  const count = panel.calls.length;
  const start = panel.button(label);
  start();
  start();
  assert.equal(panel.calls.length, count + 1, 'double tap');
  assert.equal(panel.draw(), null, 'hide while the arena owns focus');
  const call = panel.calls.at(-1);
  assert.equal(call.match.mode, mode);
  return call;
}
function complete(call, intent = 'won') {
  const result = play(call.match, intent);
  call.finish(result);
  const after = state();
  call.finish(result);
  assert.deepEqual(state(), after, 'repeated callback');
  return result;
}

const legacy = {
  id: 'legacy', mode: 'trainer', opponent: '旧旅人', startedAt: 10, endedAt: 11,
  won: true, turns: 2, teamIds: ['foundation'],
  steps: [{ turn: 1, side: 'player', text: '旧回放', damage: 4 }],
};
writeStore({ records: [legacy] });
function rejectLaunch(panel, label) {
  const before = state();
  panel.accept(false);
  panel.click(label);
  assert.deepEqual(state(), before, 'rejected start changes no storage');
  panel.accept(true);
  return panel.calls.at(-1);
}

const gym = mount(GymChallengePanel);
const leaf = GYMS[0];
const progress = () => readGymProgress()[leaf.id];
gym.click('发起挑战');
const stale = rejectLaunch(gym, '开始对战');
const first = begin(gym, '开始对战', 'gym');
assert.ok(first.match.rule.flags.noSwitch);
assert.equal(progress().attempts, 1);
const untouched = state();
stale.finish(play(stale.match, 'fled'));
assert.deepEqual(state(), untouched);
assert.equal(gym.draw(), null, 'a late rejection cannot release the active arena');
const victory = complete(first);
assert.equal(progress().clears, 1);
assert.equal(progress().bestSeconds, victory.seconds);
assert.equal(progress().bestTurns, undefined);
assert.equal(saved().cores, initial.cores + leaf.reward.cores);
assert.equal(saved().xp, initial.xp + 40);
assert.equal(saved().inventory['skill-shard'], 4);
assert.equal(saved().gymBadges[leaf.badge], true);
assert.match(label(gym.draw()), /最快通关 [\d.]+ 秒/);

// A migrated legacy best and the previous real-time best must both survive a slower run.
const mixed = saved();
Object.assign(mixed.gymProgress[leaf.id], { bestTurns: 4, bestSeconds: 1.875 });
writeSaveRecord('game', mixed);
game.refreshGameState();
gym.click('再次挑战');
complete(begin(gym, '开始对战', 'gym'));
assert.equal(progress().clears, 2);
assert.equal(progress().bestSeconds, 1.875);
assert.equal(progress().bestTurns, 4);
assert.equal(saved().inventory['skill-shard'], 6);
assert.equal(saved().cores, mixed.cores + Math.round(leaf.reward.cores * .35));
assert.equal(saved().xp, mixed.xp + 12);
const rewards = () => [saved().xp, saved().cores, saved().inventory['skill-shard']];
const earned = rewards();
gym.click('再次挑战');
complete(begin(gym, '开始对战', 'gym'), 'lost');
assert.equal(progress().defeats, 1);
assert.equal(progress().attempts, 3);
gym.click('重整旗鼓');
complete(begin(gym, '开始对战', 'gym'), 'fled');
assert.deepEqual(rewards(), earned);
assert.equal(progress().attempts, 4);
assert.equal(progress().clears, 2);
assert.equal(progress().defeats, 1);
assert.match(label(gym.draw()), /最快 1\.88 秒 · 旧版最佳 4 回合/);
assert.deepEqual(readStore().records, [legacy]);
gym.close();

// Even a synchronous callback can be accepted or rejected only once.
const gate = createActionRequest();
let writes = 0;
for (const accept of [false, true]) {
  assert.equal(gate.start((_match, finish) => {
    finish(victory);
    finish(victory);
    return accept;
  }, first.match, () => ++writes), accept);
  assert.equal(gate.busy, false);
  assert.equal(writes, Number(accept));
}

function checkReplay(record) {
  const board = mount(RankingBoard);
  const entry = flatten(board.draw()).find(node => node.props?.record?.id === record.id);
  assert.ok(entry);
  const replay = mount(entry.type, entry.props);
  replay.click(record.opponent);
  replay.click('下一步');
  const text = label(replay.draw());
  assert.ok(text.includes(record.steps[0].text));
  if (record.seconds !== undefined) {
    assert.ok(text.includes(record.seconds.toFixed(1) + ' 秒'));
    assert.ok(text.includes(record.steps[0].seconds.toFixed(1) + ' 秒'));
    assert.doesNotMatch(text, /回合/);
  } else {
    assert.match(text, /2 回合.*第 1 回合/);
    assert.doesNotMatch(text, /秒/);
  }
  replay.close();
  board.close();
}

const trainer = mount(TrainerPanel);
const beforeTrainer = saved();
rejectLaunch(trainer, '发起挑战');
const duel = begin(trainer, '发起挑战', 'trainer');
const rival = TRAINERS.find(t => t.name === duel.match.title);
const win = complete(duel);
assert.equal(saved().cores, beforeTrainer.cores + rival.rewards.cores);
assert.equal(saved().xp, beforeTrainer.xp + 40);
assert.ok(saved().defeatedEnemies[rival.id]);
assert.equal(readStore().records.length, 2);
assert.deepEqual(readStore().records[0], legacy);
const real = readStore().records[1];
assert.equal(real.seconds, win.seconds);
assert.equal(real.turns, undefined);
assert.equal(real.mode, 'trainer');
assert.equal(real.won, true);
assert.ok(real.steps.some(step => step.side === 'rival'));
assert.ok(real.steps.some(step => step.side === 'player'));
assert.deepEqual(replaySteps(real), win.moments.map(m => ({ ...m, side: m.side === 'foe' ? 'rival' : m.side })));
checkReplay(legacy);
checkReplay(real);
const afterTrainer = saved();
complete(begin(trainer, '再次挑战', 'trainer'));
assert.equal(saved().cores, afterTrainer.cores + Math.round(rival.rewards.cores * .35));
assert.equal(saved().xp, afterTrainer.xp + 12);
const repeated = rewards();
const loss = complete(begin(trainer, '再次挑战', 'trainer'), 'lost');
assert.deepEqual(rewards(), repeated);
assert.equal(readStore().records.length, 4);
assert.equal(readStore().records.at(-1).won, false);
for (const pet of loss.team) {
  assert.equal(pet.hp, 0);
  assert.equal(saved().petPark.pets[pet.id].stamina, 0, 'wear applied to ' + pet.id);
}
const preFlee = state();
complete(begin(trainer, '重整旗鼓', 'trainer'), 'fled');
assert.deepEqual(state(), preFlee);
const abandoned = begin(trainer, '再次挑战', 'trainer');
trainer.close();
abandoned.finish(win);
assert.deepEqual(state(), preFlee, 'callbacks cannot settle after unmount');

const pvp = mount(PVPPanel);
pvp.click('开始匹配');
assert.match(label(pvp.draw()), /禁用药剂.*撤离计为败北/);
pvp.click('禁用 ');
const banned = rejectLaunch(pvp, '进入对战');
assert.equal(banned.match.team.length, 2);
assert.ok([...banned.match.team, ...banned.match.foes].every(pet => pet.id !== 'foundation'));
pvp.click('已禁用 ');
pvp.click('苍岚灵狐');
const ranked = begin(pvp, '进入对战', 'pvp');
assert.equal(ranked.match.noItems, true);
assert.deepEqual(ranked.match.team.map(pet => pet.id), ['moss', 'echo', 'foundation']);
const rankedWin = complete(ranked);
const profile = readProfile();
assert.equal(profile.games, 1);
assert.equal(profile.wins, 1);
const report = readStore().records.at(-1);
assert.equal(report.mode, 'pvp');
assert.equal(report.seconds, rankedWin.seconds);
assert.deepEqual(report.teamIds, rankedWin.team.map(pet => pet.id));
const inflicted = new Map();
for (const m of rankedWin.moments) {
  if (m.side === 'player') inflicted.set(m.actor, (inflicted.get(m.actor) ?? 0) + m.damage);
}
assert.equal(report.mvp, [...inflicted].sort((a, b) => b[1] - a[1])[0][0]);
assert.ok(report.ratingDelta > 0);
assert.equal(profile.mmr, 1200 + report.ratingDelta);
checkReplay(report);
const retry = begin(pvp, '再战一场', 'pvp');
assert.equal(retry.match.noItems, true);
complete(retry, 'fled');
assert.equal(readProfile().games, 2);
assert.equal(readProfile().losses, 1);
assert.equal(readStore().records.length, 6);
assert.equal(readStore().records.at(-1).won, false);
assert.ok(readStore().records.at(-1).ratingDelta < 0);
assert.match(label(pvp.draw()), /撤离，计为败北/);
assert.deepEqual(saved(), preFlee.game, 'ranked matches do not award or consume adventure resources');
pvp.close();

console.log('PASS action-panels', {
  gymAttempts: progress().attempts, gymClears: progress().clears,
  trainerBattles: readStore().records.filter(r => r.mode === 'trainer' && r.id !== legacy.id).length,
  rankedGames: readProfile().games, replays: readStore().records.length,
  xp: saved().xp, cores: saved().cores,
});
