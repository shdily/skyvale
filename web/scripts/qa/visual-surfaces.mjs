// Check the live game, legacy bookmarks and keyboard/touch menus using DOM and AX data only.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [base, dir, scope = 'pages', requested] = process.argv.slice(2);
const origin = new URL(base);
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'QA uses a local build');
assert.ok(['pages', 'world', 'chapter', 'lab'].includes(scope), 'Unknown QA scope');
const bookmarks = {
  home: '', root: '#/', start: '#/start', atlas: '#/atlas', reader: '#/atlas/1.3',
  first: '#/first', chapter: '#/chapter/1.3', lab: '#/lab', pipeline: '#/pipeline',
  code: '#/code', missing: '#/unlisted-page',
  ignored: '#/start?node=1.4&sanctuary=dawn-cavern&weather=storm',
};
const routes = scope === 'pages' ? bookmarks : { [scope]: '#/' + (scope === 'chapter' ? 'chapter/1.3' : scope) };
const report = { base, scope, views: [], events: [], errors: [], blocked: [], probes: [] };
const widths = requested ? requested.split(',').map(Number) : [390, 1280];
assert.ok(widths.every(w => Number.isInteger(w) && w > 0));
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of widths) {
    const mobile = width < 950, height = width === 844 ? 390 : width === 390 ? 844 : 800;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile,
      isMobile: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference', colorScheme: 'dark', serviceWorkers: 'block' });
    page.setDefaultTimeout(18000);
    await page.route('**/*', route => {
      const req = route.request();
      if (['GET', 'HEAD'].includes(req.method()) && new URL(req.url()).origin === origin.origin) return route.continue();
      report.blocked.push(req.method() + ' ' + req.url().slice(0, 140));
      return route.abort();
    });
    await page.addInitScript(() => {
      window.qaPress = [];
      new PerformanceObserver(list => list.getEntries().forEach(e => {
        if (e.interactionId) window.qaPress.push([e.name, Math.round(e.duration), e.target?.className?.toString()?.slice(0, 65)]);
      })).observe({ type: 'event', durationThreshold: 16, buffered: true });
    });
    page.on('pageerror', e => report.errors.push([page.url(), e.message]));
    page.on('console', e => { if (e.type() === 'error') report.errors.push([page.url(), e.text().slice(0, 180)]); });
    const cdp = await page.context().newCDPSession(page);
    const use = element => mobile ? element.tap() : element.click();
    async function capture(name) {
      const id = name + '-' + width;
      await page.waitForTimeout(350);
      const data = await page.evaluate(() => {
        const small = [], clip = [];
        for (const e of document.querySelectorAll('button,a[href],input,select,[role=button],summary')) {
          const r = e.getBoundingClientRect();
          if (!r.width || !r.height || !e.checkVisibility({ visibilityProperty: true }) || e.closest('[aria-hidden=true],[inert]')) continue;
          const label = e.getAttribute('aria-label') || e.textContent.trim().slice(0, 22);
          if (Math.min(r.width, r.height) < 24) small.push([label, Math.round(r.width), Math.round(r.height)]);
          if ((r.left < -1 || r.right > innerWidth + 1) && r.bottom > 0 && r.top < innerHeight) clip.push(label);
        }
        return { viewport: [innerWidth, innerHeight], hash: location.hash,
          overflow: document.documentElement.scrollWidth - innerWidth, small, clip, theme: document.documentElement.dataset.theme,
          focus: document.activeElement?.className?.toString(), heading: document.querySelector('dialog[open] h1,.world__mission strong,h2')?.textContent };
      });
      report.views.push({ id, ...data });
      const tree = await cdp.send('Accessibility.getFullAXTree');
      await writeFile(join(dir, id + '.ax.json'), JSON.stringify(tree));
      console.log(id, data.overflow, data.small.length, data.clip.length);
      assert.ok(data.overflow <= 1, id + ' document overflow: ' + data.overflow);
    }
    async function events(name) {
      await page.waitForTimeout(150);
      report.events.push({ name, width, measurements: await page.evaluate(() => window.qaPress.splice(0)) });
    }

    const game = page.locator('.world--adventure[data-game-mode=adventure]');
    const canvas = game.locator('.world__canvas canvas').first();
    async function ready() {
      await page.waitForFunction(() => window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'), null, { timeout: 120000 });
      await page.locator('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
      await canvas.waitFor();
      await canvas.evaluate(node => { window.qaGameCanvas = node; });
    }
    async function verify(name, hash) {
      await page.waitForFunction(hash => location.hash === hash, hash);
      await capture(name);
      assert.equal(new URL(page.url()).hash, hash, 'Bookmark was rewritten');
      assert.equal(await canvas.evaluate(node => node === window.qaGameCanvas && window.__worldPerf?.active > 0), true,
        name + ' recreated or stopped the game');
      assert.equal(await page.locator('.station-console:visible,.world__loading:visible').count(), 0);
      assert.ok(!await page.evaluate(() => window.__worldPerf?.sanctuaryId));
    }
    async function visit(name, hash, initial = false) {
      const next = new URL(origin);
      next.hash = hash;
      await page.goto(next.href, { waitUntil: 'domcontentloaded' });
      if (initial) {
        await page.waitForSelector('#root > *', { timeout: 60000 });
        if (mobile && width < height && width <= 700) {
          const rotate = page.locator('.turn-phone:modal');
          await rotate.waitFor({ timeout: 60000 });
          assert.match(await rotate.innerText(), /请横屏游玩/);
          await capture('rotate');
          await page.setViewportSize({ width: height, height: width });
          await rotate.waitFor({ state: 'hidden' });
        }
        await capture('loading');
        await ready();
      }
      await verify(name, next.hash);
    }
    let first = true;
    for (const [name, hash] of Object.entries(routes)) {
      await visit(name, hash, first);
      first = false;
    }
    if (scope === 'pages' || scope === 'lab') {
      const shared = '#exp=' + encodeURIComponent(JSON.stringify({ d: 'spiral', n: .17, l: .075, h: [4, 7] }));
      await visit('shared', shared);
      await events('bookmarks');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await ready();
      await verify('reload', shared);
      await visit('tab-link', '#/lab?tab=bpe');
      await page.goBack({ waitUntil: 'commit' });
      await verify('back', shared);
      await visit('malformed', '#/lab?tab=transparent&exp=%7Bbad');
      report.probes.push({ width, name: 'bookmarks', reload: true, back: true, malformed: true });
    }
    if (scope !== 'world') await visit('world', '#/world');
    await page.keyboard.press('Tab');
    await capture('tab');
    const travel = page.locator('#world-travel-actions');
    const menu = travel.locator('.world__travel-toggle');
    const panel = page.locator('#travel-log');
    async function action(name, keyboard = false) {
      const trigger = travel.getByRole('button', { name, exact: typeof name === 'string' });
      if (!await trigger.isVisible()) await use(menu);
      await trigger.waitFor();
      await trigger.focus();
      // Capture the opener while its menu is still shown. A hidden button
      // no longer matches the visible role query when the dialog closes.
      const opener = await trigger.elementHandle();
      if (keyboard) await page.keyboard.press('Enter');
      else await use(trigger);
      return opener;
    }
    async function close(key, trigger, target) {
      await page.keyboard.press('Escape');
      await target.waitFor({ state: 'hidden' });
      await page.waitForTimeout(350);
      report.probes.push({ width, name: key, restored: await trigger.evaluate(e => e === document.activeElement),
        focus: await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 145)) });
      await trigger.dispose();
      await events(key);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    try {
      const trigger = await action('游戏设置', true);
      const preferences = panel.locator('.world__preferences[open]');
      await preferences.waitFor();
      assert.equal(await panel.getAttribute('data-tab'), 'journal');
      await preferences.locator('summary:focus').waitFor();
      await capture('settings');
      await page.keyboard.press('Tab');
      assert.equal(await preferences.locator('.wp-tabs button:focus').count(), 1);
      for (const [tab, label] of [['sound', '音画'], ['keys', '按键重映射'], ['touch', '触控']]) {
        const button = preferences.locator('.wp-tabs').getByRole('button', { name: label, exact: true });
        await use(button);
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal(await preferences.getAttribute('data-page'), tab);
        if (tab === 'sound') {
          await preferences.getByRole('slider', { name: '总音量' }).waitFor();
          const palette = preferences.locator('.wp-colors select');
          const original = await palette.inputValue();
          const contrast = original === 'standard' ? 'blue-amber' : 'standard';
          await palette.selectOption(contrast);
          assert.equal(await game.getAttribute('data-colors'), contrast);
          await palette.selectOption(original);
          assert.equal(await game.getAttribute('data-colors'), original);
        }
        if (tab === 'touch') {
          const invert = preferences.getByRole('switch', { name: '反转触控 Y 轴' });
          const original = await invert.isChecked();
          await use(invert);
          assert.equal(await invert.isChecked(), !original);
          await use(invert);
          assert.equal(await invert.isChecked(), original);
        }
        await capture('settings-' + tab);
      }
      await close('settings', trigger, panel);
    } finally { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); }

    const forge = page.getByRole('dialog', { name: '行装工坊' });
    const roster = page.getByRole('dialog').filter({ has: page.locator('.companion-roster') });
    for (const [key, button, target] of [
      ['forge', '行装工坊', forge], ['roster', /^伙伴 \(/, roster], ['map', /^旅图 \(/, panel],
    ]) {
      const trigger = await action(button);
      await target.waitFor();
      if (key === 'forge') await target.locator('.rpg-forge__card').first().waitFor();
      if (key === 'roster') await target.locator('.album-roll:visible,.companion-roster__card:visible').first().waitFor();
      if (key === 'map') assert.equal(await panel.getAttribute('data-tab'), 'chart');
      await capture(key);
      await page.keyboard.press('Tab');
      assert.ok(await target.evaluate(el => el.contains(document.activeElement)), key + ' lost keyboard focus');
      if (key === 'forge') await capture('forge-focus');
      await close(key, trigger, target);
    }
    const theme = value => page.waitForFunction(t => document.documentElement.dataset.theme === t, value);
    await theme('dark');
    await (await action('切换界面主题')).dispose();
    await theme('light');
    await capture('world-light');
    const lightForge = await action('行装工坊');
    await forge.waitFor();
    await capture('forge-light');
    await close('forge-light', lightForge, forge);
    await (await action('切换界面主题')).dispose();
    await theme('dark');
    await events('theme');
    assert.ok(await canvas.evaluate(node => node === window.qaGameCanvas));
    await page.close();
  }
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.blocked, []);
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(join(dir, scope + '.json'), JSON.stringify(report, null, 2));
}
