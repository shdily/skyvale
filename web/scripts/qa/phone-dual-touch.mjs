// node scripts/qa/phone-dual-touch.mjs http://127.0.0.1:4287/
// Disposable Chromium phone profile. All input comes from touch dispatch or taps.
// No save seeding, world overrides, game hooks for movement, or screenshots.
import assert from 'node:assert/strict';

const landscape = { width: 844, height: 390 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const turn = (a, b) => Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
function checkPan(start, end, pixels, sensitivity) {
  const radians = turn(start, end);
  assert.ok(Math.abs(radians + pixels * .004 * sensitivity) < .03,
    JSON.stringify({ radians, pixels, sensitivity }));
  return radians;
}

function checkStop(event, rest) {
  // The HUD must release synchronously. Ground velocity has a short brake
  // curve (5.4 m/s at 24/s), so measure remaining travel from pointer release.
  assert.ok(event.trusted && !event.active && !event.thumb, 'stick held past its release event');
  assert.ok(!rest.active && !rest.thumb && !rest.boost && rest.speed < .01, 'field input stayed latched');
  const drift = distance(event, rest);
  assert.ok(drift < .27, 'ground drift ' + drift + ' m');
  return drift;
}

function checkArena({ hand, scale, width, height, stick, dodge }) {
  assert.equal(hand, 'left');
  assert.equal(scale, '1.2');
  assert.ok(dodge.x < width / 2 && stick.x > width / 2, 'battle controls were not mirrored');
  const size = 1.2 * Math.max(44, Math.min(66, Math.min(width, height) * .11));
  for (const side of [dodge.width, dodge.height]) assert.ok(Math.abs(side - size) < 1, 'dodge size ' + side);
  for (const target of [stick, dodge]) assert.ok(target.hit, 'touch target occluded');
}

async function live(base) {
  const url = new URL(base);
  assert.ok(['localhost','127.0.0.1'].includes(url.hostname) && ['http:','https:'].includes(url.protocol));
  url.search = '?playtest=0';
  url.hash = '';
  const { chromium, devices } = await import('playwright');
  const { actionPanel, waitAction, fleeAction } = await import('./action-campaign.mjs');
  const browser = await chromium.launch({ channel: 'chrome' });
  const result = { documents: 0, drift: {}, errors: [] };
  try {
    const page = await browser.newPage({ ...devices['iPhone 13 landscape'], viewport: landscape, screen: landscape });
    page.setDefaultTimeout(10000);
    const cdp = await page.context().newCDPSession(page);
    const dispatch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const button = name => page.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const view = () => page.evaluate(() => window.dualTouch.sample());
    const stick = button('移动摇杆');
    const dodge = button('闪避');
    page.on('pageerror', e => result.errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || /GL_INVALID|SHADER ERROR|context lost/i.test(m.text())) result.errors.push(m.text());
    });
    page.on('request', req => {
      if (req.resourceType() === 'document' && req.frame() === page.mainFrame()) result.documents++;
    });

    async function ready() {
      await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
        document.querySelector('.world__canvas canvas') && !document.querySelector('.world__loading'),
        null, { timeout: 120000 });
      await stick.waitFor();
      await dodge.waitFor();
      assert.equal(await page.locator('.world').getAttribute('data-game-mode'), 'adventure');
      assert.notEqual(await page.locator('.world').getAttribute('data-playtest'), 'true');
      await page.evaluate(() => {
        const canvas = document.querySelector('.world__canvas canvas');
        const perf = window.__worldPerf;
        const sample = () => {
          const pad = document.querySelector('.adventure-controls__stick');
          return { x: perf.x, z: perf.z, heading: perf.heading, speed: perf.speed, boost: perf.boosting,
            active: pad?.dataset.active === 'true', thumb: !!pad?.firstElementChild?.style.transform,
            retained: canvas.isConnected && canvas === document.querySelector('.world__canvas canvas') &&
              perf === window.__worldPerf, scroll: [scrollX, scrollY] };
        };
        const log = window.dualTouch = { sample, events: [], fingers: 0, crossedEdge: false };
        window.addEventListener('pointermove', event => {
          if (event.isTrusted && event.pointerType === 'touch' && event.target.closest?.('.world__canvas'))
            log.cameraX=event.clientX;
          if (event.isTrusted && event.pointerType === 'touch' && event.clientX >= innerWidth - 1 &&
            event.target.closest?.('.adventure-controls__stick-zone')) log.crossedEdge = true;
        }, { passive: true });
        for (const type of ['touchstart','touchend','touchcancel']) {
          document.addEventListener(type, e => { log.fingers = e.touches.length; }, { capture:true, passive:true });
        }
        // Observe releases after React's delegated pointer handlers, before the next frame.
        for (const type of ['pointerup','pointercancel']) window.addEventListener(type, event => {
          if (event.pointerType !== 'touch') return;
          const zone = event.target.closest?.('.adventure-controls__stick-zone') ? 'stick' :
            event.target.closest?.('.world__canvas') ? 'camera' : 'button';
          log.events.push({ ...sample(), zone, type, trusted: event.isTrusted, id: event.pointerId });
        });
      });
    }
    async function stable(reference, frames = 8) {
      const samples = await page.evaluate(async count => {
        const rows = [];
        while (count-- > 0) {
          await new Promise(resolve => requestAnimationFrame(resolve));
          rows.push(window.dualTouch.sample());
        }
        return rows;
      }, frames);
      for (const row of samples) {
        assert.ok(row.retained && !row.active && !row.boost && row.speed < .01);
        assert.ok(distance(reference, row) < .01 && Math.abs(turn(reference, row)) < .005, 'unintended field input');
        assert.deepEqual(row.scroll, [0,0]);
      }
    }
    const center = async (locator, id) => locator.evaluate((el, id) => {
      const r = el.getBoundingClientRect();
      return { id, x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    }, id);
    const rightThumb = () => page.evaluate(() => {
      // Pick uncovered scenery, not a HUD button or the on-screen joystick.
      for (const y of [.4,.35,.5,.55]) for (const x of [.78,.71,.66,.6]) {
        const point = { id: 2, x: Math.round(innerWidth * x), y: Math.round(innerHeight * y) };
        if (document.elementFromPoint(point.x, point.y)?.closest('.world__canvas')) return point;
      }
      throw Error('No right-thumb view target');
    });
    async function move() {
      const origin = await center(stick, 1);
      const held = { ...origin, y: origin.y - 64 };
      await dispatch('touchStart', origin);
      await dispatch('touchMove', held);
      await page.waitForFunction(() => window.__worldPerf.speed > 1);
      assert.ok((await view()).active);
      return held;
    }
    async function pan(held, sensitivity) {
      const start = await view();
      const finger = await rightThumb();
      const kept = held ? [held] : [];
      await page.evaluate(()=>{window.dualTouch.cameraX=undefined;});
      await dispatch('touchStart', ...kept, finger);
      for (let i = 1; i <= 8; i++) await dispatch('touchMove', ...kept, { ...finger, x: finger.x - i * 18 });
      // CDP accepts a move before Chromium dispatches the coalesced
      // pointermove. Require the final trusted sample, not a guessed delay.
      await page.waitForFunction(x=>window.dualTouch.cameraX===x, finger.x-144, {timeout:800});
      const end = await view();
      assert.equal(end.active, !!held);
      const radians = checkPan(start, end, -144, sensitivity);
      return { radians, finger: { ...finger, x: finger.x - 144 } };
    }
    async function release(cancel) {
      const index = await page.evaluate(() => window.dualTouch.events.length);
      await dispatch(cancel ? 'touchCancel' : 'touchEnd');
      const events = await page.evaluate(start => window.dualTouch.events.slice(start), index);
      assert.deepEqual(events.map(e => e.zone).sort(), ['camera', 'stick']);
      assert.equal(new Set(events.map(e => e.id)).size, 2);
      assert.ok(events.every(e => e.type === (cancel ? 'pointercancel' : 'pointerup') && e.trusted));
      await page.waitForFunction(() => window.__worldPerf.speed < .01, null, { timeout: 3000 });
      const rest = await view();
      result.drift[cancel ? 'cancel' : 'release'] = checkStop(events.find(e => e.zone === 'stick'), rest);
      await stable(rest);
    }

    await page.goto(url.href, { waitUntil: 'commit' });
    await ready();
    assert.equal(result.documents, 1);
    const start = await view();
    let held = await move();
    const first = await pan(held, 1);
    result.pan = first.radians;
    await page.waitForFunction(p => Math.hypot(window.__worldPerf.x - p.x, window.__worldPerf.z - p.z) > .4, start);
    await release(false);

    // Drag all the way beyond the viewport under capture. Cancel both fingers
    // without sending up, then reuse the same contacts for fresh actions.
    held = await move();
    const second = await pan(held, 1);
    await dispatch('touchMove', { ...held, x: landscape.width + 20 }, second.finger);
    await page.waitForFunction(() => window.dualTouch.crossedEdge);
    assert.ok(await stick.evaluate(el => {
      const pad = el.getBoundingClientRect(), thumb = el.firstElementChild.getBoundingClientRect();
      const offset = thumb.x + thumb.width / 2 - pad.x - pad.width / 2;
      return el.dataset.active === 'true' && offset > .3 * pad.width && offset < .36 * pad.width;
    }), 'long swipe lost capture or exceeded the stick radius');
    await release(true);

    const idle = await view();
    const buttonPoint = await center(dodge, 3);
    await dispatch('touchStart', buttonPoint);
    await dispatch('touchMove', { ...buttonPoint, x: buttonPoint.x - 90 });
    await dispatch('touchMove', buttonPoint);
    await dispatch('touchEnd');
    await stable(idle);
    await dispatch('touchStart', buttonPoint);
    await dispatch('touchCancel');
    await stable(idle);
    await dodge.tap();
    await page.waitForFunction(() => window.__worldPerf.boosting && window.__worldPerf.speed > 12);
    await page.waitForFunction(() => !window.__worldPerf.boosting && window.__worldPerf.speed < .01);
    const dodged = await view();
    result.dodge = distance(idle, dodged);
    assert.ok(result.dodge > 1 && result.dodge <= 7.21, 'unexpected dodge distance ' + result.dodge);
    await stable(dodged);

    // A held stick must be cleared by rotation, even if its up event arrives late.
    held = await move();
    await dispatch('touchStart', held, await rightThumb());
    await page.setViewportSize({ width: landscape.height, height: landscape.width });
    const curtain = page.locator('.turn-phone:modal');
    await curtain.waitFor();
    await page.waitForFunction(() => !window.dualTouch.sample().active && window.__worldPerf.speed < .01);
    const paused = await view();
    if (await page.evaluate(() => window.dualTouch.fingers > 0)) await dispatch('touchEnd');
    await stable(paused);
    await page.setViewportSize(landscape);
    await curtain.waitFor({ state: 'hidden' });
    await stick.waitFor();
    await stable(paused);

    result.resumePan = (await pan(null, 1)).radians;
    await dispatch('touchEnd');
    const resumed = await view();
    assert.ok(distance(paused, resumed) < .01, 'rotation left movement active');

    const preferences = page.locator('#travel-log[data-tab=journal] .world__preferences[open]');
    const slider = preferences.getByRole('slider', { name: '触控灵敏度' });
    const preferenceButton = name => preferences.getByRole('button', { name, exact: true });
    async function openSettings() {
      await tap('展开菜单');
      await tap('游戏设置');
      await preferences.waitFor();
      assert.equal(await preferenceButton('触控').getAttribute('aria-pressed'), 'true');
      assert.ok(await preferences.evaluate(p => p.querySelector('summary') === document.activeElement));
    }
    async function saved() {
      assert.equal(await preferenceButton('左手').getAttribute('aria-pressed'), 'true');
      assert.equal(await preferenceButton('120%').getAttribute('aria-pressed'), 'true');
      assert.equal(Number(await slider.inputValue()), result.sensitivity);
      const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-isles.preferences.v1')));
      assert.equal(profile.touchSensitivity, result.sensitivity);
      assert.equal(profile.sensitivity, 1, 'touch calibration leaked into mouse controls');
      assert.equal(profile.battleHand, 'left');
      assert.equal(profile.buttonScale, 1.2);
    }

    await openSettings();
    assert.equal(await preferenceButton('右手').getAttribute('aria-pressed'), 'true');
    assert.equal(await preferenceButton('100%').getAttribute('aria-pressed'), 'true');
    await preferenceButton('左手').tap();
    await preferenceButton('120%').tap();
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    await slider.tap({ position: { x: box.width * .8, y: box.height / 2 } });
    result.sensitivity = Number(await slider.inputValue());
    assert.ok(result.sensitivity > 1 && result.sensitivity <= 2);
    await saved();
    await tap('关闭旅图');
    await preferences.waitFor({ state: 'hidden' });
    await stable(resumed);
    assert.equal(result.documents, 1);

    // The second document must hydrate through normal storage, and use the
    // persisted sensitivity for a real right-hand drag without moving the feet.
    await page.reload({ waitUntil: 'commit' });
    await ready();
    assert.equal(result.documents, 2);
    const beforePan = await view();
    result.restoredPan = (await pan(null, result.sensitivity)).radians;
    await dispatch('touchEnd');
    const restored = await view();
    assert.ok(distance(beforePan, restored) < .01);
    await stable(restored);
    await openSettings();
    await saved();

    // Only the arena mirrors and scales its buttons. Enter by the actual
    // journal challenge, measure hit targets and leave without a victory.
    const clues = page.locator('#travel-log .world__ledger > section').filter({
      has: page.locator('h3', { hasText: '异象伙伴线索' }),
    });
    await clues.scrollIntoViewIfNeeded();
    const challenge = clues.locator('.world__log-item').filter({ hasText: '溯音灵' }).filter({ hasText: '前往挑战' });
    await challenge.scrollIntoViewIfNeeded();
    await challenge.tap();
    await waitAction(page, { enemyId: 'mob-noise-slime', timeout: 45000 });
    await page.locator('.world__crossing').waitFor({ state: 'hidden' });
    result.arena = await page.locator(actionPanel).evaluate(panel => {
      const target = name => {
        const node = panel.querySelector('[data-action="' + name + '"]');
        const box = node.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        return { x, y, width: box.width, height: box.height, hit: node.contains(document.elementFromPoint(x, y)) };
      };
      return { hand: panel.dataset.hand, scale: panel.dataset.scale, width: innerWidth, height: innerHeight,
        stick: target('stick'), dodge: target('dodge') };
    });
    checkArena(result.arena);
    await fleeAction(page, true);
    await stick.waitFor();
    assert.ok((await view()).retained);
    assert.equal(result.documents, 2);
    assert.deepEqual(result.errors, []);
    console.log(JSON.stringify({ passed: true, ...result }));
  } catch (error) {
    console.error(JSON.stringify(result));
    throw error;
  } finally {
    await browser.close();
  }
}

if (process.argv[2] === '--self-test') {
  const start = { x: 0, z: 0, heading: 3, trusted: true };
  const rest = { ...start, x: .21, speed: 0 };
  checkStop(start, rest);
  checkPan(start, { heading: 3 + .576 - 2 * Math.PI }, -144, 1);
  const arena = { ...landscape, hand: 'left', scale: '1.2', stick: { x: 760, hit: true },
    dodge: { x: 160, hit: true, width: 52.8, height: 52.8 } };
  checkArena(arena);
  assert.throws(() => checkStop({ ...start, active: true }, rest));
  assert.throws(() => checkStop(start, { ...rest, z: .3 }));
  assert.throws(() => checkPan(start, { heading: 3.576 }, -144, 1.8));
  assert.throws(() => checkArena({ ...arena, stick: { x: 120, hit: true } }));
  assert.throws(() => checkArena({ ...arena, dodge: { ...arena.dodge, width: 44 } }));
  assert.throws(() => checkArena({ ...arena, dodge: { ...arena.dodge, hit: false } }));
  console.log('PASS: gesture metric checks only. Browser not started.');
} else {
  await live(process.argv[2]);
}
