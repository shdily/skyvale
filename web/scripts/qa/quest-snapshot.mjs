// Reproduce the last victory with an unedited Playwright checkpoint. The
// temporary in-memory adapter prevents writes to either the file or a browser.
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const state = JSON.parse(await readFile(process.argv[2], 'utf8'));
const slots = state.origins[0].indexedDB.find(db => db.name === 'echo-isles')
  .stores.find(store => store.name === 'saveSlots');
const { payload } = slots.records.find(r => r.value.key === 'main').value.envelope;
// Vite middleware defaults to free play in development. Use the release
// override so the UI balance is the amount committed to the game slot.
globalThis.location = new URL('http://127.0.0.1/?playtest=0#/world');
const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false, appType:'custom', optimizeDeps:{noDiscovery:true,include:[]}});
try {
  const save = await vite.ssrLoadModule('/src/app/appSave.ts');
  save.appSave.schedule = () => {};
  save.appSave.flush = async () => {};
  for (const [key,value] of Object.entries(payload)) save.writeSaveRecord(key,value);
  const { playtest } = await vite.ssrLoadModule('/src/app/playtest.ts');
  assert.equal(playtest,false);
  const { checkAchievements } = await vite.ssrLoadModule('/src/world/state/achievements.ts');
  const { advanceDaily,normalizeDaily,todayKey } = await vite.ssrLoadModule('/src/world/state/dailyQuests.ts');
  const { getGameSnapshot,readGame,recordEnemyDefeated } = await vite.ssrLoadModule('/src/app/gameState.ts');
  const { activeMainQuest,WORLD_ENEMIES } = await vite.ssrLoadModule('/src/world/rpg/rpgContent.ts');
  const before = getGameSnapshot();
  const frozen = structuredClone(before);
  const quest = activeMainQuest(before);
  assert.equal(quest.step,14);
  const enemy = WORLD_ENEMIES.find(e => e.id===quest.target.id);
  assert.ok(enemy?.isBoss && !before.defeatedEnemies[enemy.id]);
  assert.equal(before.cores,payload.game.cores);
  const daily = advanceDaily(normalizeDaily(before.daily,todayKey()),'battle');
  const dailyCores = daily.completed.reduce((n,q)=>n+q.reward,0);
  const result = recordEnemyDefeated(enemy.id,enemy.chapterId,enemy.rewardXp,enemy.rewardCores);
  const after = getGameSnapshot();
  const saved = readGame();
  const newlyEarned = checkAchievements(saved).filter(p=>p.complete && !before.achievements?.[p.def.id]);
  const achievements = newlyEarned.reduce((n,p)=>n+p.def.reward,0);
  assert.deepEqual(Object.keys(after.achievements).filter(id=>!before.achievements?.[id]).sort(),
    newlyEarned.map(p=>p.def.id).sort());
  assert.deepEqual(after.daily,daily.state);
  console.log(JSON.stringify({step:quest.step,oldStepAfterVictory:activeMainQuest(before)?.step ?? null,
    balanceBefore:before.cores,balanceAfter:after.cores,base:result.coresGained,achievements,dailyCores,
    newStep:activeMainQuest(after)?.step ?? null,firstKill:result.firstKill,cores:after.cores-frozen.cores}));
  assert.equal(activeMainQuest(before)?.step,14);
  assert.deepEqual(before,frozen);
  assert.equal(activeMainQuest(after),null);
  assert.equal(result.xpGained,enemy.rewardXp);
  assert.equal(after.xp-frozen.xp,enemy.rewardXp);
  assert.equal(result.coresGained,enemy.rewardCores);
  assert.equal(after.cores-frozen.cores,enemy.rewardCores+achievements+dailyCores);
  assert.equal(saved.cores,after.cores);
  assert.equal(saved.defeatedEnemies[enemy.id],true);
  assert.ok(result.firstKill);
  const replay = recordEnemyDefeated(enemy.id,enemy.chapterId,enemy.rewardXp,enemy.rewardCores);
  assert.equal(replay.firstKill,false);
  assert.equal(replay.coresGained,Math.round(enemy.rewardCores*.4));
  // Replays can independently complete a streak or daily. Each original
  // achievement must retain its receipt and must never pay a second time.
  const replayed = readGame();
  const replayDaily=advanceDaily(normalizeDaily(after.daily,todayKey()),'battle');
  assert.deepEqual(replayed.daily,replayDaily.state);
  for (const [id,time] of Object.entries(after.achievements))
    assert.equal(replayed.achievements[id],time);
  const repeatAchievements = checkAchievements(replayed)
    .filter(p=>p.complete && !after.achievements[p.def.id]);
  assert.deepEqual(Object.keys(replayed.achievements).filter(id=>!after.achievements[id]).sort(),
    repeatAchievements.map(p=>p.def.id).sort());
  const earned = repeatAchievements.reduce((n,p)=>n+p.def.reward,0) +
    replayDaily.completed.reduce((n,q)=>n+q.reward,0);
  assert.equal(replayed.cores-after.cores,replay.coresGained+earned);
  assert.equal(replayed.xp-after.xp,Math.round(enemy.rewardXp*.35));
  assert.deepEqual(before,frozen);
} finally {
  await vite.close();
}
