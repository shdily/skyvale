// Node 24+. Run against a local release, e.g.
// node scripts/qa/merchant-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json report.json]
// Fresh adventure profile, no save fixture. Only the long trips to the market
// and orchard road are shortened. Both approaches require real movement.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { committed } from './adventure-save.mjs';
import { FORAGE_SITES, FORAGE_REACH } from '../../src/world/graph/forageSites.ts';

const raw = process.argv.slice(2);
const { values: args } = parseArgs({
  args: raw.map((arg, i) => arg === '--json' && (!raw[i+1] || raw[i+1].startsWith('--')) ? '--json=-' : arg),
  options: {
    url: { type: 'string' }, json: { type: 'string' }, touch: { type: 'boolean' },
    headed: { type: 'boolean' }, 'executable-path': { type: 'string' },
  },
});
const url = new URL(args.url ?? 'http://127.0.0.1:4173/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
assert.ok(!url.username && !url.password);
url.searchParams.set('playtest', '0');
url.hash = '/world';
const touch = !!args.touch;
const viewport = touch ? { width: 844, height: 390 } : { width: 1440, height: 900 };
const stall = { x: -316.38, z: 130.5, name: '杜衡的草药行' };
const berry = FORAGE_SITES.find(site => site.id === 'forage-orchard-01');
assert.ok(berry && berry.itemId === 'sunberry' && berry.count === 3);
const starter = { 'heal-low': 3, 'cure-poison': 2, 'bell-resonance': 3 };
const report = {
  passed: false, profile: 'fresh adventure', touch, viewport, stage: 'launch',
  taps: 0, walks: [], transactions: [], cancelled: [], tracks: [], errors: [],
};
const stage = name => { report.stage = name; };
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const amount = (bag, id) => bag[id] ?? 0;

async function run(page) {
  const root = page.locator('.world.world--adventure[data-game-mode=adventure]');
  const merchant = page.locator('.merchant');
  const dialog = page.getByRole('dialog', { name: '商店', exact: true });
  const receipt = merchant.locator('.mr-receipt');
  const prompt = page.locator('button.world__interact-prompt');
  const field = page.getByRole('region', { name: '野外探索目标', exact: true });
  const directions = field.locator('#field-directions');
  const distanceLabel = async text => {
    const selector = await page.locator('.field-bearing').isVisible()
      ? '.field-bearing__distance' : '#field-directions strong span';
    await wait(({ selector, text }) => document.querySelector(selector)?.textContent === text, { selector, text });
    await page.locator(selector).waitFor();
  };
  const control = (parent, name) => parent.getByRole('button', { name, exact: true });
  const hit = async target => {
    if (touch) await target.tap();
    else await target.click();
    report.taps++;
  };
  const click = (name, parent = merchant) => hit(control(parent, name));
  const wait = (fn, arg, timeout = 20000) => page.waitForFunction(fn, arg, { timeout });
  const position = () => page.evaluate(() => {
    const { x, z, heading } = window.__worldPerf;
    return { x, z, heading };
  });

  async function boot(reload = false) {
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await root.waitFor({ timeout: 150000 });
    await wait(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
      !document.querySelector('.world__loading') && typeof window.__worldPlacePlayer === 'function', null, 150000);
    await page.locator('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
    assert.notEqual(await root.getAttribute('data-playtest'), 'true');
    assert.deepEqual(report.errors, []);
  }

  // Read the production IndexedDB slot. No component props or runtime stores
  // are exposed to the test. A toast is not sufficient evidence of a write.
  async function saved(test) {
    const until = Date.now() + 18000;
    let slot;
    do {
      slot = await page.evaluate(committed);
      if (slot && test(slot)) {
        assert.equal(slot.schema, 1);
        return slot;
      }
      await page.waitForTimeout(100);
    } while (Date.now() < until);
    const { cores, inventory, trade } = slot?.game ?? {};
    throw Error('Save mismatch at ' + report.stage + ': ' +
      JSON.stringify({ cores, inventory, trade, checkpoint: slot?.checkpoint }));
  }

  async function approach(label, start, destination, stopZ) {
    const prior = await position();
    assert(distance(prior, start) > 70, 'Only long distances may be shortened');
    await page.evaluate(({ x, z }) => window.__worldPlacePlayer(x, z, Math.PI), start);
    await wait(({ x,z }) => Math.hypot(window.__worldPerf.x-x, window.__worldPerf.z-z) < .2, start);
    const initial = await position();
    assert(Math.cos(initial.heading) < -.98, 'Expected a south-facing approach');
    assert(distance(initial, destination) > FORAGE_REACH);
    if (destination === berry) {
      await distanceLabel(Math.round(distance(initial, berry)) + ' m');
      assert(!await prompt.filter({ hasText: '采集' }).isVisible(), 'Harvest offered outside reach');
    }
    const advance = () => wait(z => window.__worldPerf.z >= z, stopZ, 10000);
    if (touch) {
      const stick = page.locator('.adventure-controls__stick:visible');
      await stick.waitFor();
      const rect = await stick.boundingBox();
      assert(rect && rect.width > 0);
      const point = { x: rect.x + rect.width/2, y: rect.y + rect.height/2, id: 4, force: .8 };
      const cdp = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      await send('touchStart', point);
      try {
        await send('touchMove', { ...point, y: point.y - rect.height * .5 });
        await advance();
      } finally {
        await send('touchEnd');
        await cdp.detach();
      }
      await wait(() => !document.querySelector('.adventure-controls__stick[data-active]'));
    } else {
      await page.keyboard.down('w');
      try { await advance(); } finally { await page.keyboard.up('w'); }
    }
    const final = await position();
    assert.ok(final.z - initial.z >= 1, 'Approach did not use world movement');
    assert.ok(distance(final, destination) < distance(initial, destination));
    report.walks.push({ label, initial, final, skipped: distance(prior, initial) });
  }

  async function checkPanel() {
    await dialog.waitFor();
    await merchant.waitFor();
    assert.equal(await merchant.getAttribute('data-mode'), 'buy');
    await dialog.evaluate(node => Promise.all(node.getAnimations().filter(a => a.animationName === 'dialog-in').map(a => a.finished)));
    const summary = await dialog.evaluate(node => {
      const box = node.getBoundingClientRect();
      return {
        onScreen: box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
        overflow: [...node.querySelectorAll('.mr-counter,.mr-catalog,.mr-shelf,.mr-receipt,.mr-checkout')]
          .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2).map(n => n.className),
        art: node.querySelectorAll('.mr-entry svg.item-art').length,
      };
    });
    assert.ok(summary.onScreen);
    assert.deepEqual(summary.overflow, []);
    assert.ok(summary.art > 0);
    return summary;
  }

  const tab = async (name, mode) => {
    await click(name, merchant.locator('.mr-nav'));
    await merchant.locator('.mr-catalog').waitFor();
    assert.equal(await merchant.getAttribute('data-mode'), mode);
  };
  const choose = async name => {
    await click('查看' + name, merchant.locator('.mr-catalog'));
    await receipt.waitFor();
    assert.equal((await receipt.locator('h3').innerText()).trim(), name);
  };
  const balance = async () => {
    const value = (await dialog.locator('.mr-wallet b').first().innerText()).trim();
    assert.match(value, /^\d+$/);
    return Number(value);
  };
  const quote = async total => assert.equal(Number((await receipt.locator('.mr-ledger .mr-price').innerText()).trim()), total);
  const quantity = async n => assert.match(await receipt.locator('.mr-picker output').innerText(), new RegExp('^' + n + ' (件|份)$'));
  const confirm = async (action, name) => {
    await click(action + name, receipt);
    await receipt.locator('.mr-review').waitFor();
    assert((await receipt.locator('.mr-review').innerText()).includes(name));
  };
  const bag = { ...starter };
  let wallet;
  const add = (id, count) => {
    const updated = amount(bag, id) + count;
    assert.ok(updated >= 0 && updated <= 99);
    if (updated) bag[id] = updated;
    else delete bag[id];
  };
  async function posted(label, payment) {
    wallet += payment;
    await wait(n => Number(document.querySelector('.mr-wallet b')?.textContent) === n, wallet);
    const slot = await saved(({ game }) => game.cores === wallet && Object.entries(bag).every(([key, n]) => game.inventory?.[key] === n));
    assert.deepEqual(slot.game.inventory, bag);
    report.transactions.push({ label, payment, balance: wallet, revision: slot.revision });
    return slot;
  }
  async function cancel(action) {
    const before = await page.evaluate(committed);
    await click('取消', receipt);
    await receipt.locator('.mr-review').waitFor({ state: 'detached' });
    assert.equal(await balance(), wallet);
    const after = await page.evaluate(committed);
    for (const key of ['inventory','cores','trade']) assert.deepEqual(after?.game[key], before?.game[key], action + ' cancel ' + key);
    report.cancelled.push(action);
  }

  stage('enter apothecary from the street');
  await boot();
  await approach('stall', { x: stall.x, z: stall.z - 3 }, stall, stall.z - .2);
  const enter = prompt.filter({ hasText: '进店' }).filter({ hasText: stall.name });
  await enter.waitFor();
  assert(distance(await position(), stall) < 1);
  await hit(enter);
  report.shop = await checkPanel();
  assert.equal(await control(merchant.locator('.mr-filter'), stall.name).getAttribute('aria-pressed'), 'true');
  assert.equal(await merchant.locator('.mr-entry').count(), 9);
  wallet = await balance();
  report.startingCores = wallet;

  stage('insufficient funds, missing ingredients, locked recipe');
  await click('烛鸢的秘藏', merchant.locator('.mr-filter'));
  await choose('首领印记');
  assert(await control(receipt, '购买首领印记').isDisabled());
  assert.match(await receipt.innerText(), /碎片不足/);
  await tab('药剂台', 'craft');
  await choose('初级回复露');
  assert(await control(receipt, '调制初级回复露').isDisabled());
  assert.match(await receipt.innerText(), /材料不足/);
  await tab('药剂台', 'craft');
  await choose('清心露');
  assert(await control(receipt, '调制清心露').isDisabled());
  assert.match(await receipt.innerText(), /声望/);
  assert.equal(await balance(), wallet);

  // The starting pack finances the entire run, including the most expensive
  // one of the four local requests. No seeded purse or materials are needed.
  stage('sell starter supplies');
  await tab('出售', 'sell');
  await choose('共鸣铃铛');
  await click('最多', receipt);
  await quantity(3);
  await quote(36);
  await confirm('卖出', '共鸣铃铛');
  await click('确认卖出共鸣铃铛', receipt);
  add('bell-resonance', -3);
  await posted('共鸣铃铛 ×3', 36);

  await tab('出售', 'sell');
  await choose('解毒散');
  await click('增加数量', receipt);
  await quantity(2);
  await quote(12);
  await confirm('卖出', '解毒散');
  await cancel('sale');
  await quantity(1);
  await click('最多', receipt);
  await quantity(2);
  await confirm('卖出', '解毒散');
  await click('确认卖出解毒散', receipt);
  add('cure-poison', -2);
  await posted('解毒散 ×2', 12);

  stage('buy ingredients in batches');
  const openHerbs = async () => {
    await tab('买入', 'buy');
    await click(stall.name, merchant.locator('.mr-filter'));
  };
  for (const [name, id, price] of [['露凝叶', 'mistleaf', 4], ['阳蜜果', 'sunberry', 5]]) {
    await openHerbs();
    await choose(name);
    await click('+5', receipt);
    const quoted = Math.min(6, Math.floor(wallet / price));
    await quantity(quoted);
    if (quoted === 6) await click('减少数量', receipt);
    await quantity(5);
    await quote(5 * price);
    await click('购买' + name, receipt);
    add(id, 5);
    await posted(name + ' ×5', -5 * price);
  }

  stage('craft and cancel');
  await tab('药剂台', 'craft');
  await choose('初级回复露');
  await click('增加数量', receipt);
  await quantity(2);
  assert.equal(await receipt.locator('.mr-needs li').count(), 2);
  assert.equal(await receipt.locator('.mr-needs strong[aria-label="持有 5，需要 2"]').count(), 2);
  await quote(0);
  await confirm('调制', '初级回复露');
  await cancel('craft');
  await quantity(1);
  await click('增加数量', receipt);
  await confirm('调制', '初级回复露');
  await click('确认调制初级回复露', receipt);
  add('mistleaf', -2);
  add('sunberry', -2);
  add('heal-low', 2);
  await posted('初级回复露 ×2', 0);

  stage('read and fulfill the daily local order');
  await tab('委托单', 'orders');
  assert.equal(await merchant.locator('.mr-entry').count(), 3);
  const title = (await merchant.locator('.mr-entry strong').first().innerText()).trim();
  await choose(title);
  const request = await receipt.locator('.mr-needs li').evaluateAll(lines => lines.map(line => ({
    item: line.querySelector('span')?.textContent, counts: line.querySelector('strong')?.getAttribute('aria-label'),
  })));
  const payment = Number((await receipt.locator('.mr-ledger .mr-price').innerText()).trim());
  assert.ok(Number.isInteger(payment) && payment >= 11 && payment <= 14);
  assert.match(await receipt.locator('.mr-ledger').innerText(), /声望\s*\+1/);
  const needs = {};
  for (const { item, counts } of request) {
    const id = { '露凝叶': 'mistleaf', '阳蜜果': 'sunberry' }[item];
    assert.ok(id && !needs[id], 'Unexpected local request ' + item);
    const match = /^持有 3，需要 ([1-3])$/.exec(counts);
    assert.ok(match);
    needs[id] = Number(match[1]);
  }
  assert.equal(Object.values(needs).reduce((sum, n) => sum + n, 0), 3);
  await confirm('交付', title);
  await cancel('order');
  await confirm('交付', title);
  await click('确认交付' + title, receipt);
  for (const [id, n] of Object.entries(needs)) add(id, -n);
  const ordered = await posted(title, payment);
  const orderId = ordered.game.trade.day + ':local';
  assert.deepEqual(ordered.game.trade.completed, [orderId]);
  assert.equal(ordered.game.trade.reputation, 1);
  assert(await control(receipt, '已交付' + title).isDisabled());
  report.order = { title, orderId, needs, payment };

  const route = async site => {
    await merchant.waitFor({ state: 'detached' });
    await field.waitFor();
    const handle = field.locator('.field-guide__handle');
    if (await handle.isVisible() && await handle.getAttribute('aria-expanded') === 'false') await hit(handle);
    await directions.locator('small').first().waitFor();
    const here = await position();
    const metres = Math.round(distance(here, site));
    await distanceLabel(metres + ' m');
    assert.ok((await directions.textContent()).includes(site.place), site.place + ' missing from route');
    assert.ok((await directions.textContent()).includes('阳蜜果 ×' + site.count));
    const compass = await page.locator('.field-bearing').isVisible()
      ? page.locator('.field-bearing > svg') : field.locator('.world__objective-arrow');
    await compass.waitFor();
    const arrow = await compass.evaluate(el => el.style.transform);
    assert.match(arrow, /^rotate\(-?[\d.]+rad\)$/);
    const slot = await saved(slot => slot.checkpoint?.trackId === site.id);
    report.tracks.push({ site: site.id, place: site.place, metres, arrow, revision: slot.revision });
    return slot;
  };
  function nearest(here, gathered = []) {
    return FORAGE_SITES.filter(site => site.itemId === 'sunberry' && !gathered.includes(site.id))
      .sort((a, b) => distance(here, a) - distance(here, b))[0];
  }

  stage('find nearest unharvested berry from a recipe');
  await tab('药剂台', 'craft');
  await choose('清心露');
  assert.doesNotMatch(await receipt.locator('.mr-reason').innerText(), /声望/);
  await tab('药剂台', 'craft');
  await choose('初级回复露');
  assert.equal(nearest(await position()).id, berry.id);
  await click('寻材阳蜜果', receipt);
  const tracking = await route(berry);
  assert.deepEqual(tracking.game.inventory, bag);
  assert.deepEqual(tracking.game.trade.gathered, []);

  stage('walk from orchard road, gather, clear route');
  await approach('orchard', { x: berry.x, z: 124 }, berry, berry.z - 1.7);
  const gather = prompt.filter({ hasText: '采集' }).filter({ hasText: '阳蜜果 ×3' });
  await gather.waitFor();
  await distanceLabel('就在附近');
  assert.ok(distance(await position(), berry) <= FORAGE_REACH);
  await hit(gather);
  await field.waitFor({ state: 'detached' });
  await gather.waitFor({ state: 'detached' });
  add('sunberry', berry.count);
  const harvested = await saved(({ game, checkpoint }) => game.trade?.gathered.includes(berry.id) &&
    game.inventory?.sunberry === bag.sunberry && checkpoint && !checkpoint.trackId && distance(checkpoint, berry) <= FORAGE_REACH);
  assert.deepEqual(harvested.game.inventory, bag);
  assert.deepEqual(harvested.game.trade.gathered, [berry.id]);
  assert.deepEqual(harvested.game.trade.completed, [orderId]);
  assert.equal(harvested.game.trade.reputation, 1);
  assert.ok(harvested.revision > tracking.revision);
  report.harvest = { item: 'sunberry', count: berry.count, checkpoint: harvested.checkpoint, revision: harvested.revision };

  stage('reload, inspect sold goods and completed order');
  await boot(true);
  const restored = await saved(({ game }) => game.trade?.gathered.includes(berry.id));
  assert.deepEqual(restored.game.inventory, harvested.game.inventory);
  assert.deepEqual(restored.game.trade, harvested.game.trade);
  assert.equal(restored.game.cores, harvested.game.cores);
  assert.ok(distance(await position(), berry) <= FORAGE_REACH);
  assert.equal(await gather.count(), 0);
  assert.equal(await field.count(), 0);
  const toggle = page.locator('.world__travel-toggle').first();
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await hit(toggle);
  await hit(page.locator('#world-travel-actions button[aria-label^="伙伴中心"]'));
  await hit(page.locator('.pc__bar button[data-page="shop"]'));
  await checkPanel();
  assert.equal(await balance(), harvested.game.cores);
  await tab('委托单', 'orders');
  await choose(title);
  assert.ok(await control(receipt, '已交付' + title).isDisabled());
  assert.match(await merchant.locator('.mr-guide').innerText(), /1\s*\/\s*3/);
  await tab('出售', 'sell');
  assert.equal(await merchant.locator('.mr-entry[data-item="bell-resonance"],.mr-entry[data-item="cure-poison"]').count(), 0);
  await choose('初级回复露');
  assert.match(await receipt.locator('.mr-feature').innerText(), /持有\s*5\s*\/\s*99/);
  await openHerbs();
  await choose('阳蜜果');
  assert.ok((await receipt.locator('.mr-feature').innerText()).includes('持有 ' + bag.sunberry + ' / 99'));

  stage('seek again and skip the harvested site');
  const next = nearest(await position(), [berry.id]);
  assert(next && next.id !== berry.id);
  await click('寻材阳蜜果', receipt);
  const retracked = await route(next);
  assert.deepEqual(retracked.game.trade.gathered, [berry.id]);
  assert.deepEqual(retracked.game.inventory, bag);
  assert.equal(await gather.count(), 0);
  assert.equal(report.transactions.length, 6);
  assert.deepEqual(report.cancelled, ['sale', 'craft', 'order']);
  assert.deepEqual(report.errors, []);
  stage('complete');
}

const executablePath = args['executable-path'] ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({
  headless: !args.headed, ...(executablePath ? { executablePath } : { channel: 'chrome' }),
});
let page;
try {
  page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, locale: 'zh-CN' });
  page.setDefaultTimeout(22000);
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', error => report.errors.push(report.stage + ' ' + error.message));
  page.on('console', message => {
    if (message.type() === 'error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(message.text())) {
      report.errors.push(report.stage + ' ' + message.text().slice(0, 300));
    }
  });
  await run(page);
  report.passed = true;
} catch (error) {
  report.failure = String(error);
  if (page && !page.isClosed()) {
    report.visible = await page.locator('body').innerText({ timeout: 3000 }).then(text => text.slice(-1300), () => '');
  }
  throw error;
} finally {
  await browser.close();
  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (args.json && args.json !== '-') await writeFile(args.json, json + '\n');
}
