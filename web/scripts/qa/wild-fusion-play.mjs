// Run with Playwright and an isolated local game. No screenshots or existing saves.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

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
  await record.waitFor();
  await page.keyboard.down('Shift');
  await page.keyboard.down('w');
  try {
    await record.filter({ hasText:'发现踪迹' }).waitFor({ timeout:20000 });
  } finally {
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
  }
  await record.click();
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
  await battle.click();
  await button('回合推演').click();
  const duel = page.locator('.wild-duel');
  const hp = () => duel.getByRole('meter').evaluateAll(list => list.map(n => Number(n.ariaValueNow)));
  await page.waitForFunction(() => {
    const p=window.__worldPerf;
    return !!p.partnerId && p.travellerVisible && p.companionVisible;
  });
  const active = await pair();
  assert.deepEqual(active.slice(2), [true, true]);
  const cue = duel.locator('.fusion-crest[data-partner-action]');
  await cue.locator('.partner-cue__hand').waitFor();
  await cue.locator('.partner-cue__paw').waitFor();
  assert.equal(await cue.getAttribute('data-partner-id'),active[0]);
  assert.equal(await cue.getAttribute('data-partner-action'),'cheer');
  assert.doesNotMatch(await duel.innerText(),/合体/);
  assert.match(active[1], /^(assist|guard|flight)$/);
  assert.ok((await duel.locator('.duel__status').first().innerText()).includes(caught));
  if (caught === '霜羽雀') assert.deepEqual(active, ['fluff-sparrow', 'flight', true, true]);
  const casts = [];
  for (let i=0; i<12; i++) {
    if (await duel.getAttribute('data-result') !== 'choose') break;
    assert.deepEqual(await pair(), active);
    const art = duel.locator('[data-skill=fusion]');
    const shelter = duel.locator('[data-skill=shelter]');
    const cast = await art.isEnabled();
    const move = cast ? art : await shelter.isEnabled() ? shelter : duel.locator('[data-skill=pulse]');
    const reaction = cast ? 'highFive' : move===shelter ? 'guard' : 'assist';
    const forecast = await move.innerText();
    const before = await hp();
    const turn = await duel.getAttribute('data-turn');
    await move.click();
    await page.waitForFunction(previous => {
      const panel = document.querySelector('.wild-duel');
      return panel && panel.dataset.turn !== previous && panel.getAttribute('aria-busy') === 'false';
    }, turn);
    if (await duel.getAttribute('data-result')==='choose') {
      assert.equal(await cue.getAttribute('data-partner-action'),reaction);
    }
    if (cast) {
      const after = await hp();
      assert.match(forecast, /共鸣技/);
      assert.match(forecast, /凌空破阵|回澜星斩|磐曜重击/);
      assert.match(forecast, /共鸣 0\/3/);
      if (after[1] === 0) assert.match(forecast, /击败对手/);
      else assert.ok(forecast.includes('敌 −' + (before[1] - after[1])));
      casts.push({ turn, before, after });
    }
  }
  assert.ok(casts.length);
  assert.equal(await duel.getAttribute('data-result'), 'won');
  await page.waitForFunction(()=>{
    const p=window.__worldPerf;
    return p.partnerId===null && p.travellerVisible && p.companionVisible;
  });
  assert.deepEqual(await pair(), [null, null, true, true]);
  await page.getByRole('button', { name:/领取奖励/ }).click();
  await page.locator('.wild-encounter [role=meter][aria-valuenow="1"]').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS wild partner actions, preview, victory, release and reward', casts);
} finally {
  await browser.close();
}
