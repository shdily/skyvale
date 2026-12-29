// Run with Playwright and an isolated local game. No screenshots or existing saves.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { actionPanel, actionDecision, chargeResonance, playAction } from './action-campaign.mjs';

const url = new URL(process.argv[2] || 'http://127.0.0.1:5188/');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
url.search = '?playtest=1&fps=1';
url.hash = '/world';
const browser = await chromium.launch({ channel:'chrome' });
try {
  const page = await browser.newPage({ viewport:{ width:1280, height:760 } });
  // A dev-server hot update can reset a running encounter. Only disconnect
  // the local page's live-reload socket, leaving the user's tabs untouched.
  await page.routeWebSocket('ws://' + url.host + '/**', () => {});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const button = name => page.getByRole('button', { name, exact:true }).first();
  const pair = () => page.evaluate(() => {
    const { partnerId, partnerAbility, companionVisible, travellerVisible } = window.__worldPerf;
    return [partnerId, partnerAbility, companionVisible, travellerVisible];
  });
  await page.goto(url.href, { waitUntil:'domcontentloaded' });
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0,
    null, { timeout:140000 });
  const menu = page.locator('.world__travel-toggle').first();
  if (await menu.getAttribute('aria-expanded') !== 'true') await menu.click();
  await page.locator('button[aria-label^="伙伴中心"]').click();
  await page.locator('.pc__camp').click();
  await button('灵脉共育').click();
  await page.locator('.field-camp__gifts button').first().click();
  await button('野外寻迹').click();
  await page.locator('.field-camp__list button').filter({ hasText:'霜羽雀' }).first().click();
  const record = page.locator('.camp-record');
  const trail = record.locator('span').filter({ hasText:'霜羽雀' });
  const progress = page.locator('.field-camp progress[aria-label="寻迹进度"]');
  await trail.filter({ hasText:/还差\s*64\s*步/ }).waitFor();

  // The meadow faces the sea. Move with the real controls and use the
  // observed shoreline and starting point as turn markers, independent of FPS.
  const position = () => page.evaluate(() => {
    const { x, z, immersion } = window.__worldPerf;
    return { x, z, immersion };
  });
  const travel = async (key, axis, target, direction = 1) => {
    await page.keyboard.down('Shift');
    try {
      await page.keyboard.down(key);
      await page.waitForFunction(({ axis, target, direction }) => {
        return direction * (window.__worldPerf[axis] - target) >= 0;
      }, { axis, target, direction }, { timeout:15000 });
    } finally {
      await page.keyboard.up(key);
      await page.keyboard.up('Shift');
    }
    await page.waitForFunction(() => window.__worldPerf.speed < 0.1);
    return position();
  };
  // Opening camp commits the steps walked since the last checkpoint.
  // The HUD alone need not update at every footfall.
  const checkProgress = async () => {
    await record.click();
    const steps = await progress.evaluate(bar => bar.value);
    await button('继续赶路').click();
    await trail.waitFor();
    return steps;
  };
  const start = await position();
  assert.ok(start.immersion < 0.5);
  const shore = await travel('w', 'immersion', 1);
  const onFoot = await checkProgress();
  assert.ok(onFoot > 0 && onFoot < 64, 'The dry approach must count towards the trail');
  const swimming = await travel('w', 'x', shore.x - 4, -1);
  assert.ok(shore.immersion >= 1 && swimming.immersion >= 1);
  const afterSwim = await checkProgress();
  assert.equal(afterSwim, onFoot, 'Swimming must not advance the trail');

  const bank = await travel('s', 'x', start.x);
  const turn = await travel('a', 'z', bank.z + 10);
  const finish = await travel('d', 'z', bank.z, -1);
  assert.ok([bank, turn, finish].every(p => p.immersion < 0.5), 'Return along the dry meadow');
  await trail.filter({ hasText:'发现踪迹' }).waitFor({ timeout:20000 });
  assert.equal(await trail.getAttribute('data-ready'), 'true');
  await record.click();
  const completed = await progress.evaluate(bar => [bar.value, bar.max]);
  assert.deepEqual(completed, [64, 64]);
  console.log('Trail progress', { onFoot, afterSwim, completed });
  await button('接近目标').click();
  const battle = button('与伙伴并肩应战');
  const next = button('继续探索');
  const retry = button('再试一次');
  let caught;
  for (let i=0; i<10 && !await battle.isVisible(); i++) {
    await page.locator('.wild-encounter__actions .btn--primary').first().click();
    // A throw can fail without the target fleeing. In this case throw again.
    await page.locator('.wild-encounter:is([data-phase=caught],[data-phase=broken],[data-phase=fled])').waitFor();
    if (await page.locator('.wild-encounter[data-phase=broken]').count()) {
      // The broken seal has a 520 ms transition before a possible escape.
      await page.waitForTimeout(620);
      if (!await retry.isVisible()) continue;
    }
    if (await next.isVisible()) {
      caught = (await page.locator('.wild-encounter__foe-name').innerText()).split(/\s*Lv\./)[0];
      await next.click();
      await battle.waitFor();
    } else await retry.click();
  }
  assert.ok(caught);
  assert.ok(await battle.evaluate(b=>b.hasAttribute('data-partner-battle')));
  // This QA is isolated to the playtest slot. Wait for an actual committed
  // individual, then verify the same UID receives experience after settlement.
  const committedPet = async (uid, after) => {
    const handle = await page.waitForFunction(async ({uid, after}) => {
      const name = 'echo-isles-playtest';
      if (!(await indexedDB.databases()).some(db => db.name === name)) return false;
      return new Promise((resolve,reject) => {
        const open = indexedDB.open(name);
        open.onupgradeneeded = () => open.transaction.abort();
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('saveSlots', 'readonly');
          const read = tx.objectStore('saveSlots').get('main');
          tx.onabort = () => { db.close(); reject(tx.error); };
          tx.oncomplete = () => {
            db.close();
            const entry = read.result?.envelope;
            const pets = entry?.payload?.game?.roster?.instances;
            const pet = uid ? pets?.find(p => p.uid === uid) : pets?.[0];
            resolve(entry?.checksum && pet && (after === undefined || pet.exp > after) ? pet : false);
          };
        };
      });
    }, {uid, after}, {polling:160, timeout:20000});
    try { return await handle.jsonValue(); } finally { await handle.dispose(); }
  };
  const captured = await committedPet();
  const arena = page.locator(actionPanel);
  const attempts = [];
  const target = await page.locator('.wild-encounter__foe-name').innerText();
  let opening;
  for (let i = 0; i < 5; ++i) {
    await battle.click();
    let cast = false;
    const result = await playAction(page,{
      mode:'wild', requireWin:false,
      async onLive(s) {
        const ally = s.player.team[s.player.active];
        const foe = s.foe.team[s.foe.active];
        assert.equal(ally.id, captured.uid);
        assert.equal(ally.name, caught + (captured.shiny ? ' · 异色' : ''));
        assert.ok(target.includes(foe.name));
        const stats = [ally.hp, ally.max, foe.id, foe.hp, foe.max, foe.afflictions, ally.energy];
        opening ??= stats;
        assert.deepEqual(stats, opening, 'Retry must start a fresh encounter');
        assert.equal(ally.hp, ally.max);
        assert.equal(foe.hp, foe.max);
        assert.equal(ally.skills[3].id, 'resonance');
        assert.ok(ally.energy < ally.skills[3].cost);
        assert.equal(await arena.locator('[data-action=dodge]').count(), 1);
        assert.doesNotMatch(await arena.innerText(), /合体|回合推演/);
        await page.waitForFunction(id => {
          const p=window.__worldPerf;
          return p.partnerId === id && p.travellerVisible && p.companionVisible;
        }, captured.uid);
        const active = await pair();
        assert.deepEqual(active.slice(2), [true, true]);
        assert.match(active[1], /^(assist|guard|flight)$/);
        if (caught === '霜羽雀') {
          assert.equal(captured.speciesId, 'fluff-sparrow');
          assert.equal(active[1], 'flight');
        }
      },
      decide(s) {
        const pet = s.player.team[s.player.active];
        if (pet.cooldowns[3]) cast = true;
        // Fill the meter with timed evades so a weak target survives to see a
        // finisher. Stop steering into another dodge while it winds up.
        if (s.player.cast?.move.id === 'resonance') return {direction:{x:0,z:0}};
        return cast ? actionDecision(s) : chargeResonance(s);
      },
      async beforeFinish(row) {
        assert.equal((await committedPet(captured.uid)).exp, captured.exp);
        assert.equal(await page.locator('.wild-encounter:visible').count(), 0);
        if (row.outcome === 'won') {
          assert.ok(row.dodges > 0 && row.perfect > 0 && row.movement > 0);
          assert.ok(row.moves.includes('resonance'), 'The winning attempt must include a charged skill');
          assert.ok(row.damage >= opening[4]);
        }
      },
    });
    attempts.push(result);
    await page.waitForFunction(()=>{
      const p=window.__worldPerf;
      return p.actionState===null && p.partnerId===null && p.travellerVisible && p.companionVisible;
    });
    assert.deepEqual(await pair(), [null, null, true, true]);
    if (result.outcome === 'won') break;
    assert.equal(result.outcome, 'lost');
    assert.equal(result.playerHp[0], 0);
    assert.equal((await committedPet(captured.uid)).exp, captured.exp);
    await battle.waitFor();
    assert.equal(await page.locator('.wild-encounter__foe-name').innerText(), target);
  }
  assert.equal(attempts.at(-1).outcome, 'won');
  const weak = page.locator('.wild-encounter [role=meter][aria-valuenow="1"]');
  await weak.waitFor();
  assert.equal(Number(await weak.getAttribute('aria-valuemax')), opening[4]);
  assert.equal(await battle.count(), 0, 'No extra XP by replaying a weakened opponent');
  const rewarded = await committedPet(captured.uid, captured.exp);
  assert.equal(rewarded.speciesId, captured.speciesId);
  assert.ok(rewarded.level >= captured.level);
  assert.deepEqual(errors, []);
  console.log('PASS wild real-time duel, release and reward', {attempts, xp:rewarded.exp-captured.exp});
} finally {
  await browser.close();
}
