// Reproduce the last victory with an unedited Playwright checkpoint. The
// temporary in-memory adapter prevents writes to either the file or a browser.
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const state = JSON.parse(await readFile(process.argv[2], 'utf8'));
const slots = state.origins[0].indexedDB.find(db => db.name === 'echo-isles')
  .stores.find(store => store.name === 'saveSlots');
const { payload } = slots.records.find(r => r.value.key === 'main').value.envelope;
const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false, appType:'custom', optimizeDeps:{noDiscovery:true,include:[]}});
try {
  const save = await vite.ssrLoadModule('/src/app/appSave.ts');
  save.appSave.schedule = () => {};
  save.appSave.flush = async () => {};
  for (const [key,value] of Object.entries(payload)) save.writeSaveRecord(key,value);
  const { getGameSnapshot,recordEnemyDefeated } = await vite.ssrLoadModule('/src/app/gameState.ts');
  const { activeMainQuest,WORLD_ENEMIES } = await vite.ssrLoadModule('/src/world/rpg/rpgContent.ts');
  const before = getGameSnapshot();
  const frozen = structuredClone(before);
  const quest = activeMainQuest(before);
  assert.equal(quest.step,14);
  const enemy = WORLD_ENEMIES.find(e => e.id===quest.target.id);
  const result = recordEnemyDefeated(enemy.id,enemy.chapterId,enemy.rewardXp,enemy.rewardCores);
  const after = getGameSnapshot();
  console.log(JSON.stringify({step:quest.step,oldStepAfterVictory:activeMainQuest(before)?.step ?? null,
    newStep:activeMainQuest(after)?.step ?? null,firstKill:result.firstKill,cores:after.cores-frozen.cores}));
  assert.equal(activeMainQuest(before)?.step,14);
  assert.deepEqual(before,frozen);
  assert.equal(activeMainQuest(after),null);
  assert.equal(after.cores-frozen.cores,enemy.rewardCores);
  assert.ok(result.firstKill);
} finally {
  await vite.close();
}
