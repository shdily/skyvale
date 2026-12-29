// Verify every touch destination and its history entry when WebGL is unavailable.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, out] = process.argv.slice(2);
const address = new URL(base);
assert.ok(['localhost', '127.0.0.1'].includes(address.hostname));
address.hash = '/world';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-webgl'] });
const results = { rows: [], errors: [] };
const save = () => writeFile(join(out, 'test.json'), JSON.stringify(results, null, 2));
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => results.errors.push([page.url(), e.message]));
  page.on('console', m => { if (m.type() === 'error') results.errors.push([page.url(), m.text().slice(0, 200)]); });
  await page.goto(address.href, { waitUntil: 'domcontentloaded' });
  const atlas = page.locator('.flat-atlas');
  const nav = atlas.locator('nav button');
  const pins = atlas.locator('.flat-atlas__chart button');
  const heading = async () => (await atlas.locator('h1').innerText()).trim().replace(/\s+/g, ' ');
  async function selected(station) {
    await atlas.waitFor();
    const pin = atlas.locator('.flat-atlas__chart button[aria-pressed=true]');
    await pin.waitFor();
    assert.equal(await pin.getAttribute('aria-label'), station);
    assert.equal(await heading(), station);
    assert.equal(await atlas.locator('footer button').count(), 1, '重试应留在旅图内');
    assert.ok((await atlas.locator('[aria-live] p').textContent()).trim());
  }
  await atlas.waitFor();
  assert.equal(await nav.count(), 3);
  for (const [region, count] of [5, 7, 9].entries()) {
    for (let i = 0; i < count; i++) {
      const number = String(results.rows.length + 1).padStart(2, '0');
      const id = 'island-' + (region + 1) + '-' + (i + 1);
      await nav.nth(region).tap();
      assert.equal(await nav.nth(region).getAttribute('aria-pressed'), 'true');
      assert.equal(await pins.count(), count);
      const pin = pins.nth(i);
      assert.equal(await pin.innerText(), number);
      const station = await pin.getAttribute('aria-label');
      assert.ok(station?.startsWith(number + ' ') && station.length > 3);
      await pin.tap();
      await selected(station);
      const previous = await atlas.elementHandle();
      await atlas.locator('.flat-atlas__go').tap();
      await page.waitForFunction(id => location.hash === '#/world?node=' + id, id);
      // A retry remounts the chart. Avoid reading the pin on the old chart.
      await previous.waitForElementState('hidden');
      await previous.dispose();
      await selected(station);
      const reloaded = i === count - 1;
      if (reloaded) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await selected(station);
      }
      const details = await atlas.evaluate(el => ({
        title: el.querySelector('h1').textContent.trim(),
        overflow: document.documentElement.scrollWidth - innerWidth,
        actions: el.querySelectorAll('button:enabled').length,
      }));
      await page.goBack({ waitUntil: 'commit' });
      await page.waitForFunction(id => location.hash === '#/world' && history.state?.flatStation === id, id);
      await selected(station);
      const back = await heading();
      results.rows.push({ id, number, station, ...details, reloaded, back, restored: station === back });
      await save();
      console.log(number, id, station, details.overflow, results.errors.length);
    }
  }
  assert.equal(new Set(results.rows.map(row => row.id)).size, 21);
  assert.equal(new Set(results.rows.map(row => row.station.slice(3))).size, 21);
  // Old world links use the short station number. Open one without a
  // matching history selection so the deep link must select the destination.
  address.hash = '/world?node=1.4';
  await page.goto(address.href, { waitUntil: 'commit' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await selected(results.rows[3].station);
  const old = await atlas.elementHandle();
  await atlas.locator('footer button').tap();
  await old.waitForElementState('hidden');
  await old.dispose();
  await selected(results.rows[3].station);
  results.shortLink = await heading();
  assert.equal(new URL(page.url()).hash, address.hash);
  assert.deepEqual(results.errors, []);
  assert.ok(results.rows.every(row => row.restored && !row.overflow && row.actions > 0));
  results.passed = true;
} finally {
  await browser.close();
  await save();
}
