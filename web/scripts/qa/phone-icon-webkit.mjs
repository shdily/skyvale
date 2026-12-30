// node scripts/qa/phone-icon-webkit.mjs <local URL> <report.json>
// Playwright WebKit offers single-finger taps. The Chromium suite tests chords.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { devices, webkit } from 'playwright';

const [base, out, engine = 'webkit'] = process.argv.slice(2);
const url = new URL(base);
assert(['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1'].includes(url.hostname));
assert(out && engine === 'webkit');
url.searchParams.set('playtest', '1');
const screen = { width: 844, height: 390 };
const selectors = {
  menu: '.world__travel-toggle',
  map: '.chart-shortcut',
  close: '#travel-log .rpg-close',
};
const errors = [], maps = [];
const report = { engine, screen, errors, maps, ok: false };
let browser, page;

// Listen above the document's touch bridge. A tap may dispatch an untrusted
// button.click() inside touchend. The two original touch events must be real.
function monitor(selectors) {
  const menu = document.querySelector(selectors.menu);
  const label = node => Object.keys(selectors).find(key => node?.closest?.(selectors[key])) ||
    node?.closest?.('button')?.className || node?.getAttribute?.('class') || node?.tagName || 'none';
  const state = window.iconProbe = { events: [], changes: [], label };
  const center = node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2, width, height };
  };
  const fixed = center(menu);
  const onMenu = () => menu.contains(document.elementFromPoint(fixed.x, fixed.y));
  const observer = new MutationObserver(records => {
    const { x, y } = center(menu);
    for (const record of records) state.changes.push({
      from: record.oldValue, to: menu.getAttribute('aria-expanded'), hit: onMenu(),
      drift: Math.hypot(x - fixed.x, y - fixed.y), clicks: state.events.filter(e => e.type === 'click').length,
    });
  });
  observer.observe(menu, { attributes: true, attributeOldValue: true, attributeFilter: ['aria-expanded'] });
  for (const type of ['touchstart', 'touchend', 'touchcancel', 'click']) {
    window.addEventListener(type, event => {
      const target = label(event.target);
      const point = event.changedTouches?.[0];
      state.events.push({ type, target, trusted: event.isTrusted, ms: Math.round(performance.now()),
        x: point?.clientX, y: point?.clientY, focus: label(document.activeElement) });
      if (type === 'click' && target === 'map') {
        const active = document.activeElement;
        // A touch browser need not focus the launcher. The body cannot be
        // used as evidence that a usable control regained focus.
        state.opener = active && active !== document.body && active !== document.documentElement ? active : null;
      }
    }, { capture: true, passive: true });
  }
  state.restored = () => {
    const old = state.opener;
    const expected = old?.isConnected && old.getClientRects().length ? old : document.querySelector(selectors.map);
    return !!expected && expected === document.activeElement && !expected.closest('[inert]') &&
      !!expected.getClientRects().length && getComputedStyle(expected).visibility === 'visible';
  };
  return { ...fixed, hit: onMenu(), expanded: menu.getAttribute('aria-expanded') };
}

async function snapshot() {
  return page.evaluate(() => {
    const probe = window.iconProbe;
    if (!probe) return {};
    return { events: probe.events, changes: probe.changes, focus: probe.label(document.activeElement),
      mapOpen: !!document.querySelector('#travel-log'), expanded: document.querySelector('.world__travel-toggle')?.getAttribute('aria-expanded') };
  });
}

function checkTaps(probe, rounds) {
  const expected = [...Array(8).fill('menu'), ...Array(rounds).fill(['map', 'close']).flat()];
  assert.deepEqual(probe.events.map(e => [e.type, e.target]),
    expected.flatMap(target => ['touchstart','touchend','click'].map(type => [type, target])),
    'Missed tap, duplicate click, cancellation or input reaching another control');
  assert(probe.events.every(e => e.type === 'click' || e.trusted), 'Expected native touch input');
  for (const event of probe.events) {
    if (event.target === 'menu' && event.type !== 'click') {
      assert(Math.hypot(event.x - report.menu.x, event.y - report.menu.y) <= 1.5, 'Unexpected touch coordinates');
    }
  }
  assert.equal(probe.changes.length, 8);
  for (const [i, entry] of probe.changes.entries()) {
    assert.equal(entry.clicks, i + 1);
    assert.equal(entry.from, String(i % 2 === 1));
    assert.equal(entry.to, String(i % 2 === 0));
    assert(entry.hit && entry.drift <= 4, 'Menu moved away from its fixed tap point');
  }
  assert.equal(probe.expanded, 'false');
  assert(!probe.mapOpen);
}

async function tap(name) {
  const point = await page.locator(selectors[name]).evaluate(el => {
    const rect = el.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    return { x, y, hit: !el.disabled && el.contains(document.elementFromPoint(x, y)) };
  });
  assert(point.hit, name + ' button not hittable ' + JSON.stringify(point));
  await page.touchscreen.tap(point.x, point.y);
}

try {
  browser = await webkit.launch({ executablePath: process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH });
  page = await browser.newPage({ viewport: screen, screen, hasTouch: true, isMobile: true,
    deviceScaleFactor: 3, userAgent: devices['iPhone 13'].userAgent });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /INVALID_OPERATION|CONTEXT_LOST_WEBGL/.test(msg.text())) errors.push(msg.text().slice(0, 190));
  });
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
    !document.querySelector('.world__loading') && !!document.querySelector('.world__travel-toggle'), null, { timeout: 120000 });
  const fixed = report.menu = await page.evaluate(monitor, selectors);
  assert(fixed.hit && fixed.width >= 43.9 && fixed.height >= 43.9, 'Menu must be reachable by touch');
  assert.equal(fixed.expanded, 'false');
  // No selector lookup, retry, wait or simulated click between taps.
  for (let i = 0; i < 8; i++) await page.touchscreen.tap(fixed.x, fixed.y);
  await page.waitForFunction(() => window.iconProbe.changes.length >= 8);
  checkTaps(await snapshot(), 0);

  for (let i = 1; i <= 3; i++) {
    await tap('map');
    await page.waitForFunction(() => document.activeElement?.matches('#travel-log .rpg-close') &&
      document.querySelector('.chart-shortcut')?.closest('[inert]') &&
      document.querySelector('#travel-log .travel-chart__pin')?.getClientRects().length > 0);
    const count = await page.locator('#travel-log .travel-chart__pin').count();
    assert(count > 0);
    await tap('close');
    await page.waitForFunction(() => !document.querySelector('#travel-log') && window.iconProbe.restored());
    const after = await snapshot();
    checkTaps(after, i);
    maps.push({ round: i, pins: count, focus: after.focus });
  }
  // Verify that focus and the last close survive the next rendered frame.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  report.probe = await snapshot();
  checkTaps(report.probe, 3);
  assert(await page.evaluate(() => window.iconProbe.restored()));
  assert.deepEqual(errors, []);
  report.ok = true;
  console.log('WebKit PASS: 8 fixed-point toggles, 3 map focus round trips, 14 single activations');
} catch (error) {
  report.failure = error.message;
  if (page && !page.isClosed()) report.probe = await snapshot().catch(() => null);
  throw error;
} finally {
  try { await writeFile(out, JSON.stringify(report, null, 2)); }
  finally { await browser?.close(); }
}
