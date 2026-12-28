// Run with node scripts/qa/adventure-story.mjs. No browser, filesystem saves or renderer.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from './regression/esbuild-assets.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const entry = [
  "export * from './src/world/graph/worldContent'",
  "export * from './src/world/rpg/rpgContent'",
  "export * from './src/world/rpg/knowledgeFlow'",
  "export * from './src/world/rpg/sanctuaries'",
  "export { ADVENTURE_GATES } from './src/world/render/adventureLocations'",
  "export { default as companions } from './src/world/rpg/companionSpecies.json'",
].join(';\n');

async function bundle(mode, contents = entry) {
  const result = await build({
    absWorkingDir: root, stdin: { contents, resolveDir: root }, metafile: true,
    platform: 'node', format: 'esm', bundle: true, write: false,
    define: { 'import.meta.env': JSON.stringify({ MODE: mode, DEV: false }) },
  });
  const inputs = Object.keys(result.metafile.inputs);
  const study = inputs.filter(file => /\/(learning|theater|atlas|lab|tensorflow|@tensorflow|content\/knowledge)\//i.test(file));
  assert.deepEqual(study, [], 'adventure imports study content');
  const code = Buffer.from(result.outputFiles[0].contents).toString('base64');
  return import('data:text/javascript;base64,' + code);
}

const world = await bundle('production');
const {
  WORLD_ISLANDS: ruins, WORLD_ROUTES: routes, WORLD_NPCS: residents, WORLD_ENEMIES: enemies,
  MAIN_QUESTS: quests, SANCTUARIES: rooms, SANCTUARY_BY_ID: room, companions,
  activeMainQuest, computeAdventureFlow: flow, getSanctuaryUnlockState: unlock,
} = world;
const stages = ['sector-start', 'sector-arch', 'sector-deep'];
const ids = [5, 7, 9].flatMap((count, i) => Array.from({ length: count }, (_, j) => (i + 1) + '.' + (j + 1)));
const coords = [
  [58,-24], [-58,-54], [0,0], [46,44], [-87,64],
  [278,-48], [162,-78], [220,-7], [266,20], [160,-2], [296,12], [246,68],
  [504,-56], [382,-34], [440,20], [486,64], [380,42], [448,-42], [474,116], [528,32], [352,4],
];
assert.deepEqual(ruins.map(r => r.chapterId), ids);
assert.deepEqual(ruins.map(r => r.position), coords.map(([x,z]) => [x,0,z]));
assert.equal(new Set(ruins.map(r => r.stationName)).size, 21);
assert.equal(new Set(ruins.map(r => r.blurb)).size, 21);
assert.equal(routes.length, 20);
assert.deepEqual(world.ADVENTURE_GATES.map(g => g.required), [3, 4]);
const narrative = [ruins, residents, enemies, rooms, quests, companions, world.WORLD_SECTORS];
for (const [index, ruin] of ruins.entries()) {
  assert.equal(ruin.id, 'island-' + ids[index].replace('.', '-'));
  assert.equal(ruin.sectorId, stages[Number(ruin.chapterId[0]) - 1]);
  assert.equal(ruin.title, ruin.stationName);
  assert.equal(world.islandById(ruin.id), ruin);
  assert.equal(world.islandByChapterId(ruin.chapterId), ruin);
  assert.equal(world.prevStationInFlow(ruin.chapterId), ruins[index - 1] ?? null);
  assert.equal(world.nextStationInFlow(ruin.chapterId), ruins[index + 1] ?? null);
  if (index) assert.deepEqual(routes[index - 1], { from: ruins[index - 1].id, to: ruin.id });
  assert.equal(world.sparkStationWhisper(ruin.chapterId).text, ruin.blurb);
}
assert.deepEqual(residents.map(n => [n.id, ...n.position]), [
  ['npc-turing', -24, 2, 28], ['npc-neumann', 26, 2, -34], ['npc-hebb', 192, 2, 26],
  ['npc-shannon', 268, 2, -34], ['npc-ada', 406, 2, 62], ['npc-zero', 478, 2, 26],
]);
assert.deepEqual(residents.flatMap(n => n.chapters).sort(), ids);
for (const npc of residents) {
  assert.ok(npc.dialogue[0].text && npc.questHint);
  assert.deepEqual(npc.dialogue.flatMap(d => d.chapterIds).sort(), [...npc.chapters].sort());
  assert.ok(npc.chapters.every(id => world.islandByChapterId(id).sectorId === npc.sectorId));
}
assert.deepEqual(enemies.map(e => [e.id, ...e.patrolCenter]), [
  ['mob-noise-slime',24,9.5,22], ['mob-flat-wraith',-44,10.5,-18], ['mob-leak-drone',62,9.5,12],
  ['mob-overfit-mimic',-46,11,44], ['boss-nan-hydra',-6,15.5,-52], ['mob-vanish-wraith',182,11,-48],
  ['mob-hallucination-drone',238,12,28], ['mob-anchor-glitch',263,11.5,-14], ['mob-chrono-bug',188,10.5,58],
  ['boss-blind-titan',304,16.5,58], ['mob-imbalance-swarm',414,11.5,-42], ['mob-forget-golem',472,12.5,-26],
  ['mob-modality-rift',444,12,74], ['mob-oom-leviathan',506,12,91], ['boss-entropy-overlord',506,19,-4],
]);
assert.equal(enemies.filter(e => e.isBoss).length, 3);
assert.deepEqual(rooms.map(r => [r.id, r.entryX, r.entryZ, r.eliteEnemy.id]), [
  ['dawn-cavern',-62,-96,'sanctuary-elite-cavern'], ['waterfall-grotto',194,188,'sanctuary-elite-grotto'],
  ['mirror-illusion',148,-42,'sanctuary-elite-illusion'], ['tide-echo-ruins',432,-64,'sanctuary-elite-ruins'],
]);
for (const foe of [...enemies, ...rooms.map(r => r.eliteEnemy)]) {
  assert.ok(foe.maxHp > 0 && foe.rewardXp > 0 && foe.patrolCenter.every(Number.isFinite));
  assert.equal(world.islandByChapterId(foe.chapterId).sectorId, foe.sectorId);
  if (foe.isBoss) narrative.push(world.sparkBossIntel(foe.id).text);
}
assert.deepEqual(quests.map(q => q.id), [
  'q1-meet-turing', 'q2-first-kill', 'q3-upgrade-ship', 'learn-training', 'q4-boss-hydra',
  'learn-evaluation', 'q5-meet-hebb', 'q6-boss-titan', 'q7-meet-ada', 'learn-regularization',
  'learn-finetuning', 'learn-alignment', 'learn-architecture', 'q8-final-overlord',
]);
assert.deepEqual(quests.map(q => q.target.id), [
  'npc-turing', 'mob-noise-slime', 'gear', '1.3', 'boss-nan-hydra', '1.5', 'npc-hebb', 'boss-blind-titan',
  'npc-ada', '3.3', '3.5', '3.6', '2.3', 'boss-entropy-overlord',
]);
assert.deepEqual(Object.keys(companions.species), [
  'foundation', 'echo', 'moss', 'kite', 'mirror', 'tide', 'seedbell', 'shale', 'swift',
  'cavern-spark', 'foam-fin', 'prism-moth', 'astral-echo',
]);
const forms = Object.values(companions.evolution).flat();
assert.deepEqual(forms.map(node => node.to), [
  'foundation-stride', 'foundation-transfer', 'echo-discern', 'echo-twinmirror', 'moss-ward', 'moss-stargaze',
  'seedbell-core', 'seedbell-skycalyx', 'kite-gale', 'mirror-true', 'tide-clear', 'shale-vein', 'swift-fleet',
  'cavern-spark-chime', 'foam-fin-beam', 'prism-moth-facet', 'astral-echo-radiance',
]);
for (const { condition } of forms) assert.equal(condition.minBond, condition.minRank === 2 ? 1 : 3);
for (const stage of stages) narrative.push(world.sparkSectorBeat(stage).text);
for (const [count, stage] of [[0,0],[2,0],[3,1],[9,1],[10,2],[17,2],[18,3],[21,3]]) {
  const lantern = world.computeCompanionEvolution(count);
  assert.equal(lantern.stage, stage);
  assert.equal(lantern.progressRatio, count / 21);
  narrative.push(lantern, world.sparkEvolutionBeat(stage));
}

// All 32 x 128 exploration subsets and all 8 relevant sanctuary combinations.
// Neither travel, an unrelated chapter ID, a defeated boss nor a missing options object grants access.
const marks = list => Object.fromEntries(list.map(id => [id, true]));
const all = marks(ids);
const clear = id => ({ [id]: { cleared: true } });
assert.equal(flow(all).gate1Unlocked, false);
assert.equal(flow(all).gate2Unlocked, false);
assert.equal(flow(all, { legacyGateAccess: 1 }).gate1Unlocked, true);
assert.equal(flow(all, { legacyGateAccess: 1 }).gate2Unlocked, false);
assert.equal(flow(all, { legacyGateAccess: 2 }).gate2Unlocked, true);
assert.equal(flow({}, { legacyGateAccess: 2 }).gate1Unlocked, false);
assert.equal(flow({}, { legacyGateAccess: 2 }).gate2Unlocked, false);
assert.equal(flow(all, { legacyGateAccess: 2 }).nextStation, null);
let cases = 0;
for (let mask = 0; mask < 4096; mask++) {
  const seen = ids.slice(0, 12).filter((_, i) => mask & (1 << i));
  const completed = { ...marks(seen), '1.9': true, '2.8': true, '3.2': true };
  const startCount = seen.filter(id => id.startsWith('1.')).length;
  const groveCount = seen.length - startCount;
  assert.equal(unlock(room['mirror-illusion'], { completed, defeatedEnemies: {} }).unlocked, groveCount >= 2);
  for (let flags = 0; flags < 8; flags++) {
    const options = {
      discovered: all, defeatedEnemies: { 'boss-entropy-overlord': true }, legacyLearningPath: true,
      sanctuaries: {
        'dawn-cavern': { cleared: !!(flags & 1) },
        'mirror-illusion': { cleared: !!(flags & 2) },
        'waterfall-grotto': { cleared: !!(flags & 4) },
      },
      get knowledge() { throw Error('gate read study progress'); },
    };
    const result = world.computeLearningFlow(completed, options);
    assert.equal(result.gate1Unlocked, startCount >= 3 && !!(flags & 1));
    assert.equal(result.gate2Unlocked, groveCount >= 4 && !!(flags & 6));
    const frontier = !result.gate1Unlocked ? 0 : !result.gate2Unlocked ? 1 : 2;
    for (const r of [result.nextStation, result.afterNextStation].filter(Boolean)) {
      assert.ok(stages.indexOf(r.sectorId) <= frontier && !completed[r.chapterId]);
    }
    cases++;
  }
}

// Advance real quest predicates with a plain, disposable snapshot. Check both
// crossings and the optional return trip for players who missed the beacon.
function playCampaign(secondRoom, beaconEarly) {
  const game = {
    completed: {}, sanctuaries: {}, talkedNpcs: {}, defeatedEnemies: {}, legacyGateAccess: 0,
    upgrades: { cannon: 0, shield: 0, radar: 0, thruster: 0 },
  };
  Object.defineProperty(game, 'knowledge', {
    get() { throw Error('quest or sanctuary read study progress'); },
  });
  const abilities = new Set([companions.species.foundation.ability]);
  const canVisit = sector => {
    const gates = flow(game.completed, game);
    return sector === stages[0] || gates.gate1Unlocked && (sector === stages[1] || gates.gate2Unlocked);
  };
  const light = id => {
    assert.ok(canVisit(world.islandByChapterId(id).sectorId));
    game.completed[id] = true;
  };
  function defeat(foe) {
    assert.ok(canVisit(foe.sectorId));
    game.defeatedEnemies[foe.id] = true;
    for (const pet of Object.values(companions.species)) if (pet.source === foe.id) abilities.add(pet.ability);
  }
  function visit(id) {
    const def = room[id];
    assert.ok(canVisit(def.sectorId) && unlock(def, game).unlocked);
    for (const ability of def.requiredAbilitiesAll ?? [def.requiredAbility]) assert.ok(abilities.has(ability));
    defeat(def.eliteEnemy);
    Object.assign(game.sanctuaries, clear(id));
  }
  assert.equal(unlock(room['tide-echo-ruins'], game).unlocked, false);
  for (const quest of quests) {
    if (quest.step === 7) {
      light('1.4');
      visit('dawn-cavern');
      assert.ok(flow(game.completed, game).gate1Unlocked);
    } else if (quest.step === 9) {
      for (const id of ['2.1', '2.2', '2.6', beaconEarly ? '2.3' : '2.7']) light(id);
      if (secondRoom === 'mirror-illusion') defeat(world.enemyById('mob-overfit-mimic'));
      visit(secondRoom);
      assert.ok(flow(game.completed, game).gate2Unlocked);
    }
    if (beaconEarly && quest.step === 13) {
      assert.ok(quest.isDone(game));
      continue;
    }
    assert.equal(activeMainQuest(game), quest);
    const { id, type } = quest.target;
    if (type === 'npc') {
      assert.ok(canVisit(world.npcById(id).sectorId));
      game.talkedNpcs[id] = true;
    } else if (type === 'enemy') defeat(world.enemyById(id));
    else if (type === 'upgrade') game.upgrades.shield++;
    else if (type === 'station') light(id);
    else assert.fail('Unreachable quest type ' + type);
    assert.ok(quest.isDone(game));
  }
  assert.equal(activeMainQuest(game), null);
  if (!abilities.has('guard')) defeat(world.enemyById('mob-overfit-mimic'));
  visit('tide-echo-ruins');
  const old = { ...game, completed: {}, legacyLearningPath: true, legacyGateAccess: 2 };
  assert.equal(activeMainQuest(old), null);
  assert.deepEqual(old.completed, {});
  assert.equal(flow(old.completed, old).gate1Unlocked, false);
  assert.equal(activeMainQuest({ ...old, legacyLearningPath: false }).step, 4);
  assert.equal(activeMainQuest({ ...old, defeatedEnemies: { ...old.defeatedEnemies, 'boss-entropy-overlord': false } }).step, 14);
}
for (const branch of ['mirror-illusion', 'waterfall-grotto']) {
  playCampaign(branch, true);
  playCampaign(branch, false);
}

// Exercise the actual stage hints and pad transitions without constructing a
// Three.js scene. The four rooms use different combinations of active pads.
const { SanctuaryStage } = await bundle('production', "export { SanctuaryStage } from './src/world/render/SanctuaryStage'");
const validPads = { 'dawn-cavern': [1], 'waterfall-grotto': [1,2], 'mirror-illusion': [1,2], 'tide-echo-ruins': [2] };
for (const def of rooms) {
  narrative.push(world.sparkSanctuaryWhisper(def.id));
  assert.equal(def.knowledgeModes.length, 3);
  assert.equal(companions.species[def.exclusiveCompanionId].source, 'sanctuary:' + def.id);
  for (let mode = 0; mode < 3; mode++) {
    const stage = Object.assign(Object.create(SanctuaryStage.prototype), {
      def, runePads: [], attentionBeams: [], mechanismReady: false, activeMode: 0,
      barriers: [{ cleared: false }, { cleared: false }],
    });
    for (const barrier of stage.barriers) {
      narrative.push(stage.getHudSnapshot());
      barrier.cleared = true;
    }
    stage.setMode(mode);
    const hud = stage.getHudSnapshot();
    assert.equal(hud.activeMode, mode);
    assert.equal(hud.mechanismReady, validPads[def.id].includes(mode));
    if (hud.mechanismReady) assert.ok(hud.currentHint.includes(def.eliteEnemy.name));
    narrative.push(hud);
    stage.eliteUnit = { state: 'defeated' };
    assert.ok(stage.getHudSnapshot().eliteDefeated);
  }
}
const json = JSON.stringify(narrative);
assert.doesNotMatch(json, /"(breakPhases|challenge|question|labTab|formula|requiresKnowledge|knowledgeThemes|trainedFlightBonus|minimumTrainedAccuracy)":/);
// Old concept and renderer IDs remain machine-readable and never appear as labels.
const labels = JSON.stringify(narrative, (key, value) => key === 'conceptId' || key === 'kind' ? undefined : value);
assert.doesNotMatch(labels, /训练集|测试集|学习率|反向传播|卷积|注意力|知识|神经|模型|样本|梯度|拟合|调参|答题|听课|低秩|微调|LoRA|TF\.js/i);
const demo = await bundle('playtest');
assert.ok(demo.computeAdventureFlow({}).gate1Unlocked && demo.computeAdventureFlow({}).gate2Unlocked);
assert.ok(demo.SANCTUARIES.every(def => demo.getSanctuaryUnlockState(def, { completed: {}, defeatedEnemies: {} }).unlocked));
console.log(JSON.stringify({
  pass: true, ruins: ruins.length, routes: routes.length, residents: residents.length, foes: enemies.length,
  quests: quests.length, branches: 4, doors: cases, rooms: rooms.length, padStates: 12,
  forms: forms.length, studyImports: 0,
}));
