// From web: node --single-threaded scripts/qa/weather-clock-cpu.mjs
// Exercise the production constructor and update without a renderer, DOM or file output.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { DirectionalLight, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
const kit = new URL('scene3d/shared/studioKit.ts', src);
registerHooks({
  resolve(id, context, next) {
    // A sprite needs a canvas only for its glow map. Leave that optional map empty.
    if (id === '@/scene3d/shared/studioKit' && context.parentURL?.endsWith('/WeatherSystem.ts')) {
      return { url: 'qa:weather-kit', shortCircuit: true };
    }
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
      return next(id, context);
    }
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (url === 'qa:weather-kit') {
      return { format: 'module', shortCircuit: true, source:
        'export { makeSeededRandom, disposeSubtree } from ' + JSON.stringify(kit.href) +
        '; export const getGlowOrbTexture = () => null;' };
    }
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});

const { WeatherSystem } = await import('@/world/render/WeatherSystem');
const { CLOCKS, readClock, weatherAt, regionalLook, clearWeather } = await import('@/world/render/regionalSky');
const { lookDistance, computeLook, lerpLook } = await import('@/world/render/look');
const { painterlyAir } = await import('@/world/render/painterly/air');
const dt = 1 / 60, eye = new Vector3(469, 8, -105);
const clear = computeLook('light', 'start', 'clear');
const storm = computeLook('light', 'start', 'storm');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b);
const layers = { rain: 'y', snow: 'z', storm: 'w' };
let clockPairs = 0, minLookDelta = Infinity, maxSunError = 0;
const districts = [[-57, 94], [-26, -228], [164, 121], [262, 188], [469, -105], [541, -190]];
for (const theme of ['light', 'dark']) for (const mood of ['start', 'arch', 'deep']) {
  for (const [x, z] of districts) {
    const local = weatherAt(x, z);
    assert.equal(local.weight, 1);
    const keys = CLOCKS.map(({ key }) => {
      assert.equal(readClock(key === 'day' ? 'clear' : key), key);
      const look = regionalLook(theme, mood, local, key);
      const light = regionalLook(theme, mood, clearWeather(), key);
      assert.equal(look.weather, local.weather);
      assert.equal(look.cloudLayers[layers[local.weather]], 1);
      assert.equal(look.moonlight, Number(key === 'night'));
      maxSunError = Math.max(maxSunError, look.sunDir.distanceTo(light.sunDir));
      return look;
    });
    for (let i = 1; i < keys.length; ++i) for (let j = 0; j < i; ++j) {
      minLookDelta = Math.min(minLookDelta, lookDistance(keys[i], keys[j]));
      ++clockPairs;
    }
  }
}
assert.ok(minLookDelta > .008); // WorldPage's interpolation threshold.
assert.ok(maxSunError < 1e-12);

const system = new WeatherSystem(clear, false, true, true);
assert.equal(system.strikeSerial, 0);
let restores = 0, quietStorms = 0;
for (const { key } of CLOCKS) for (const weather of Object.keys(layers)) {
  for (let tick = 1; tick <= 40; ++tick) {
    const weight = tick / 40;
    const look = regionalLook('light', 'start', { weather, weight, name: 'probe' }, key);
    const before = system.strikeSerial;
    system.setWeather(weather, true);
    system.applyLook(look, true);
    close(system.rainBlend, weather === 'snow' ? 0 : weight);
    close(system.snowBlend, weather === 'snow' ? weight : 0);
    close(system.stormBlend, weather === 'storm' ? weight : 0);
    const flash = system.update(dt, eye);
    const strike = weather === 'storm' && weight > .25;
    assert.equal(system.strikeSerial - before, Number(strike));
    if (!strike) assert.equal(flash, 0);
    if (weather === 'storm' && !strike) ++quietStorms;
    ++restores;
  }
}

// Leave a storm with a bolt due immediately. Rain should taper, with no new discharge.
for (const immediate of [false, true]) {
  system.applyLook(storm, true);
  const before = system.strikeSerial;
  system.setWeather('clear', immediate);
  const fading = computeLook('light', 'start', 'storm');
  for (let i = 0; i < 180; ++i) {
    assert.equal(system.update(dt, eye), 0);
    assert.equal(system.strikeSerial, before);
    if (!i) assert.equal(system.rainBlend > 0, !immediate);
    lerpLook(fading, clear, dt * 1.65);
    system.applyLook(immediate ? clear : fading);
  }
}
system.applyLook(storm, true);
const air = painterlyAir(), beforeInside = system.strikeSerial;
air.setInterior(new DirectionalLight());
for (let i = 0; i < 180; ++i) assert.equal(system.update(dt, eye), 0);
assert.equal(system.strikeSerial, beforeInside);
air.setInterior(null);
system.update(dt, eye);
assert.equal(system.strikeSerial, beforeInside + 1);
system.setReduceMotion(true);
system.update(dt, eye);
assert.equal(system.strikeSerial, beforeInside + 1);
system.dispose();

const pulses = [];
for (const reduced of [false, true]) {
  const weather = new WeatherSystem(storm, reduced, true, true);
  let peak = 0, events = 0;
  assert.equal(weather.strikeSerial, 0);
  for (let frame = 0; frame < 3600; ++frame) {
    const last = weather.strikeSerial;
    const flash = weather.update(dt, eye);
    const newBolt = weather.lightningAge === 0 || weather.lightningAge === .055;
    assert.equal(weather.strikeSerial - last, Number(newBolt));
    if (newBolt) ++events;
    peak = Math.max(peak, flash);
  }
  assert.equal(weather.strikeSerial, events);
  assert.ok(events >= 9 && events <= 19);
  close(peak, reduced ? .12 : 1);
  pulses.push({ reduced, events, peak });
  weather.dispose();
}
console.log(JSON.stringify({ status: 'PASS', clockPairs, minLookDelta, maxSunError,
  restores, quietStorms, disabledFrames: 360, indoorFrames: 180, pulses }));
