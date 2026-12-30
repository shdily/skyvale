// CPU only, from web/: node --single-threaded scripts/qa/device-perf.mjs
// Exercise the real observer, stream, Three r170 counters and UI lifecycle.
// No canvas context, browser, GPU commands, file downloads or HTTP requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebGLInfo } from 'three/src/renderers/webgl/WebGLInfo.js';
import ts from 'typescript';

const read = name => readFileSync(new URL('../../src/' + name, import.meta.url), 'utf8');
const loaded = new Map();
const names = {
  './Scene3DManager': 'scene3d/manager/Scene3DManager',
  './FrameStream': 'scene3d/manager/FrameStream',
  './MobileRenderScale': 'scene3d/manager/MobileRenderScale',
  './devicePerf': 'world/ui/devicePerf',
  './menuTaps': 'world/ui/menuTaps',
  './devicePerfStats': 'world/ui/devicePerfStats',
  './devicePerfEntry': 'world/ui/devicePerfEntry',
};
function load(name) {
  if (name === './devicePerf.css' || name === 'three' || name.endsWith('OrbitControls.js')) return {};
  if (loaded.has(name)) return loaded.get(name);
  assert.ok(Object.hasOwn(names, name), 'Unexpected dependency ' + name);
  const exports = {};
  loaded.set(name, exports);
  const js = ts.transpileModule(read(names[name] + '.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  Function('require', 'exports', js)(load, exports);
  return exports;
}

class Node extends EventTarget {
  constructor(tag) {
    super(); this.tag = tag; this.children = []; this.width = 1280; this.height = 720;
  }
  setAttribute(key, value) { this[key] = value; }
  appendChild(node) { node.parent = this; this.children.push(node); return node; }
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  click() { if (this.tag === 'a') downloaded++; else this.onclick(); }
  descendants() { return [this, ...this.children.flatMap(child => child.descendants())]; }
}
let now = 100, downloaded = 0, serial = 0;
const frames = new Map(), timers = new Map();
const body = new Node('body'), canvas = new Node('canvas');
const clock = {
  now: () => now,
  getEntriesByName(name, kind) {
    assert.equal(kind, 'mark');
    const steps = { 'skyvale:main': 10, 'skyvale:save': 23, 'skyvale:world': 47, 'skyvale:prepared': 92 };
    assert.ok(Object.hasOwn(steps, name));
    // StrictMode or an aborted load can leave an earlier world attempt.
    const marks = name === 'skyvale:world' ? [37, steps[name]] : [steps[name]];
    return marks.map(startTime => ({ startTime, get detail() { throw Error('Private mark detail'); } }));
  },
};
const doc = Object.assign(new EventTarget(), { body, createElement: tag => new Node(tag), hidden: false });
const win = Object.assign(new EventTarget(), {
  setInterval(fn, ms) { assert(ms >= 500); timers.set(++serial, fn); return serial; },
  clearInterval(id) { assert(timers.delete(id)); },
  setTimeout(fn) { fn(); },
  __worldPerf: { active: 9, dormant: 42, sanctuaryId: 'private-location', partnerUid: 'private-id',
    get actionFrame() { throw Error('Unexpected read of player position'); } },
});
Object.assign(globalThis, {
  performance: clock, location: { search: '?devicePerf=0&token=private-token', hash: '#/world?devicePerf=1' },
  window: win, document: doc,
  requestAnimationFrame(fn) { frames.set(++serial, fn); return serial; },
  cancelAnimationFrame(id) { frames.delete(id); },
});
const nav = { userAgent: 'private-device', canShare: () => false };
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
const { Scene3DManager } = load('./Scene3DManager');
const { FrameStream } = load('./FrameStream');
const { beginDevicePerf, toggleDevicePerf } = load('./devicePerfEntry');
const stream = new FrameStream();
const gl = { TRIANGLES: 4 };
function info() {
  return Object.assign(WebGLInfo(gl), { programs: [{ name: 'private-program' }] });
}
const renderer = { info: info(), domElement: canvas };
const manager = Object.assign(Object.create(Scene3DManager.prototype), {
  renderer, stream, idleRenderIntervalMs: 31, lastRenderAt: 0,
});
const flush = () => new Promise(resolve => setImmediate(resolve));
const nextAnimationFrame = gap => {
  now += gap;
  for (const [id, fn] of [...frames]) {
    if (frames.delete(id)) fn(now);
  }
};
const draw = (gap, resting = false, cost = 6) => {
  now += gap;
  manager.lastRenderAt = now - cost;
  const i = renderer.info;
  i.reset();
  i.update(60, gl.TRIANGLES, 3);
  i.update(9, gl.TRIANGLES, 1);
  i.reset();
  i.update(6, gl.TRIANGLES, 1);
  manager.notifySubmitted(resting);
  assert.equal(i.autoReset, true);
  assert.equal(i.render.calls, 1);
  assert.equal(i.render.triangles, 2);
};
const plainReset = renderer.info.reset;
const inactive = beginDevicePerf(manager);
inactive.progress(58);
inactive.ready();
await flush();
assert(!loaded.has('./devicePerf') && !loaded.has('./devicePerfStats'));
assert.equal(manager.frameObserver, undefined);
assert.equal(renderer.info.reset, plainReset);
assert.equal(timers.size + frames.size + body.children.length, 0);
inactive.dispose();

const { DeviceStats } = load('./devicePerfStats');
const boot = { managerMs: now, steps: [] };
const cancel = stream.enqueue(() => 'wait', true);
const extra = stream.enqueue(() => 'wait');
assert.equal(stream.pendingCount, 2);
assert.equal(stream.blockingCount, 1);
const isolated = [];
const existing = (time, element, idle) => isolated.push([time, element.width, idle]);
const stopMeter = manager.observeWorldFrames(existing);
const stats = new DeviceStats(manager, boot);
draw(32); draw(230);
assert.equal(stats.report().active.intervals, 0);
assert.equal(stats.report().state, 'loading');
cancel(); extra();
assert.equal(frames.size, 0);
// WorldPage marks ready *after* the observer sees the first visible submission.
manager.onNextFrameSubmitted(() => { boot.readyMs = now; });
draw(17); draw(16); draw(55); draw(101); draw(70); draw(17);
let report = stats.report();
assert.deepEqual(report.stream, { queued: 0, blocking: 0, peakQueued: 2, peakBlocking: 1 });
assert.equal(report.active.intervals, 5);
assert.equal(report.active.atLeast50Ms, 3);
assert.equal(report.active.atLeast100Ms, 1);
assert.equal(report.active.longestSlowRun, 3);
assert.equal(report.active.longestSlowRunMs, 226);
assert.equal(report.active.recentP95Ms, 101);
assert.equal(report.active.worstMs, 101);
assert.equal(report.submission.cpuMs, 6);
assert.equal(report.submission.calls, 3);
assert.equal(report.submission.triangles, 65);
assert.equal(report.memory.jsHeapMiB, null);
assert.equal(report.area, 'sanctuary');
assert.equal(report.visible, 9);
assert.equal(report.dormant, 42);
assert.equal(report.slowestActive[0].gapMs, 101);
assert.equal(isolated.length, 8);
assert.equal(manager.frameObserver === existing, false);

manager.setCovered(true);
assert.deepEqual(stats.report().submission, report.submission);
draw(5000);
manager.setCovered(false);
draw(5000);
assert.deepEqual(stats.report().submission, report.submission, 'Discard draws under the cover');
draw(5000, true); draw(51, true); draw(52, true);
draw(900); draw(16);
doc.hidden = true; draw(7000); doc.hidden = false;
draw(7000); draw(17);
report = stats.report();
assert.equal(report.active.intervals, 7);
assert.equal(report.active.worstMs, 101);
assert.equal(report.resting.intervals, 2);
assert.equal(report.resting.atLeast50Ms, 2);
assert.equal(report.active.atLeast50Ms, 3);

stats.lost();
const prior = renderer.info;
renderer.info = info();
renderer.info.memory.textures = 42;
clock.memory = { usedJSHeapSize: 31457280 };
draw(1200); draw(22);
assert.equal(prior.reset, plainReset);
assert.equal(stats.report().memory.peakTextures, 42);
assert.equal(stats.report().memory.jsHeapMiB, 30);
assert.equal(stats.report().contextLosses, 1);
for (let i = 0; i < 14; i++) draw(110 + i);
for (let i = 0; i < 260; i++) draw(16);
report = stats.report();
assert.equal(report.slowestActive.length, 8);
assert.equal(report.slowestActive[0].gapMs, 123);
assert.equal(report.active.longestSlowRun, 14);
assert.equal(report.active.recentCount, 240);
assert.equal(report.active.recentP95Ms, 16);
assert.equal(report.active.worstMs, 123);
assert.equal(report.submission.calls, 3);
assert.equal(report.submission.triangles, 65);
assert.doesNotMatch(JSON.stringify(report), /private-|url|coordinates|partnerUid/i);
assert.equal(isolated.at(-1)[0], now);
assert.equal(report.menuTouches.count,0);
assert.equal(frames.size,0);
stats.menuTap(now-5);
stats.menuTap(now-3);
nextAnimationFrame(16);
assert.deepEqual(stats.report().menuTouches,{count:2,recentCount:2,recentQueueP95Ms:5,
  recentFrameP95Ms:21,worstFrameMs:21,atLeast50Ms:0});
stats.menuTap(now-70);
stats.cancelTaps();
assert.equal(frames.size,0);
assert.equal(stats.report().menuTouches.count,2);
stats.menuTap(now);
stats.dispose();
assert.equal(frames.size,0);
assert.equal(manager.frameObserver, existing);
stopMeter();
assert.equal(manager.frameObserver, undefined);

// Ignore the time before a late manual opt-in. Count every foreground
// submission, including high-refresh screens, without assuming 60 Hz.
const rates = [30, 60, 90, 120, 144];
for (const hz of rates) {
  const probe = new DeviceStats(manager, { managerMs: 100, readyMs: 200, steps: [] });
  draw(5000);
  for (let n = 0; n < 2 * hz; n++) draw(1000 / hz);
  const active = probe.report().active;
  assert.equal(active.intervals, 2 * hz);
  assert.equal(active.durationMs, 2000);
  assert.equal(active.fps, hz);
  assert.equal(active.recentP95Ms, Math.round(10000 / hz) / 10);
  assert.equal(active.atLeast50Ms, 0);
  probe.dispose();
}

const first = { managerMs: now, steps: [] };
const probe = new DeviceStats(manager, first);
manager.onNextFrameSubmitted(() => { first.readyMs = now; });
draw(3100);
assert.equal(probe.report().active.intervals, 0);
draw(1400, false, 8);
draw(16); draw(50); draw(100); draw(51); draw(16);
const stalled = probe.report();
assert.equal(stalled.active.worstMs, 1400);
assert.equal(stalled.active.durationMs, 1633);
assert.equal(stalled.active.fps, 3.7);
assert.equal(stalled.active.intervals, 6);
assert.equal(stalled.active.atLeast50Ms, 4);
assert.equal(stalled.active.atLeast100Ms, 2);
assert.equal(stalled.slowestActive[0].submitMs, 8);
assert.equal(stalled.active.longestSlowRun, 3);
assert.equal(stalled.active.longestSlowRunMs, 201);
assert.equal(stalled.active.peakSlowRunMs, 1400);
for (let n = 0; n < 8; n++) draw(101 + n);
const slots = new Set(probe.slowest);
assert.equal(slots.size, 8);
for (let n = 0; n < 512; n++) draw(200 + n);
assert(probe.slowest.every(slot => slots.has(slot)), 'Reuse the eight slow-frame records');
assert.deepEqual(probe.report().slowestActive.map(s => s.gapMs), [1400, 711, 710, 709, 708, 707, 706, 705]);
assert.deepEqual(stalled.slowestActive.map(s => s.gapMs), [1400, 100, 51, 50]);

// WebKit can supply epoch rather than page-relative touch timestamps.
const epoch = 1_700_000_000_000;
clock.timeOrigin = epoch;
probe.menuTap(epoch + now - 55);
delete clock.timeOrigin;
const wallClock = Date.now;
try {
  Date.now = () => epoch + now;
  probe.menuTap(epoch + now - 95);
} finally { Date.now = wallClock; }
nextAnimationFrame(10);
assert.deepEqual(probe.report().menuTouches, { count: 2, recentCount: 2, recentQueueP95Ms: 95,
  recentFrameP95Ms: 105, worstFrameMs: 105, atLeast50Ms: 2 });
for (let n = 0; n < 240; n++) {
  probe.menuTap(now - 3);
  nextAnimationFrame(8);
}
assert.deepEqual(probe.report().menuTouches, { count: 242, recentCount: 240, recentQueueP95Ms: 3,
  recentFrameP95Ms: 11, worstFrameMs: 105, atLeast50Ms: 2 });
probe.menuTap(now);
probe.lost();
assert.equal(frames.size, 0);
probe.dispose();

const events = [];
const baseline = renderer.info.reset;
location.search = '?playtest=1&devicePerf=1&token=private-value';
const stale = beginDevicePerf(manager);
stale.dispose();
await flush();
assert.equal(body.children.length + timers.size, 0);
assert.equal(renderer.info.reset, baseline);
const entry = beginDevicePerf(manager, value => events.push(value));
entry.progress(58);
entry.progress(58);
entry.progress(92);
await flush();
assert.equal(body.children.length, 1);
assert.equal(timers.size, 1);
const key = body.children[0].children[0];
key.click();
manager.onNextFrameSubmitted(entry.ready);
draw(16); draw(75); draw(60); draw(16);
doc.dispatchEvent(new Event('visibilitychange'));
draw(1500); draw(16);
// A bfcache navigation need not deliver a hidden animation callback.
const away = [80_000, 90_000];
win.dispatchEvent(new Event('pagehide'));
now += away[0];
win.dispatchEvent(new Event('pageshow'));
draw(300); draw(17);
doc.hidden = true;
doc.dispatchEvent(new Event('visibilitychange'));
now += away[1];
doc.hidden = false;
doc.dispatchEvent(new Event('visibilitychange'));
draw(350); draw(18);
canvas.dispatchEvent(new Event('webglcontextlost'));
canvas.dispatchEvent(new Event('webglcontextrestored'));
draw(2000); draw(16);
for (const callback of timers.values()) callback();
const tap = title => {
  const control = body.descendants().find(n => n.tag === 'button' && n.textContent === title);
  assert(control && !control.disabled, title + ' should be available');
  control.click();
};
let exported;
nav.canShare = () => true;
nav.share = async ({ files }) => {
  assert.equal(files[0].name, 'skyvale-device-perf.json');
  exported = await files[0].text();
};
tap('导出 JSON');
await flush();
assert.doesNotMatch(exported, /private-|token|https?:|[A-Z]:\\/i);
const data = JSON.parse(exported);
assert.equal(data.active.intervals, 7);
assert.equal(data.active.durationMs, 218);
assert.equal(data.active.worstMs, 75);
assert.equal(data.active.longestSlowRun, 2);
assert.equal(data.contextLosses, 1);
assert.equal(data.startup.preparedMs, 92);
assert.equal(data.startup.worldMs, 47);
assert.equal(data.startup.steps.length, 2);
assert.equal(data.startup.readyMs, data.sampledFromMs + 16);
// No arbitrary strings (URLs, identifiers, device labels or event details).
const allowedText = new Set(['skyvale-device-perf-v1', 'active', 'sanctuary', 'auto']);
JSON.parse(exported, (key, value) => {
  if (typeof value === 'string') assert(allowedText.has(value), 'Unexpected text in ' + key);
  return value;
});
nav.share = async () => { throw { name: 'AbortError' }; };
tap('导出 JSON');
await flush();
assert.equal(downloaded, 0, 'Cancelling a system share must not download a file');
nav.canShare = () => false;
tap('导出 JSON');
await flush();
assert.equal(downloaded, 1);
tap('收起');
assert.equal(key.hidden, false);
key.click();
tap('结束');
assert.equal(body.children.length + timers.size, 0);
assert.equal(renderer.info.reset, baseline);
assert.equal(manager.frameObserver, undefined);
toggleDevicePerf(manager);
await flush();
assert.equal(body.children[0].children[0].hidden, true);
const off = manager.observeWorldFrames(existing);
draw(16); draw(16);
off();
assert.notEqual(manager.frameObserver, undefined);
toggleDevicePerf(manager);
entry.dispose();
stream.dispose();
assert.deepEqual(events, [true, false, true, false]);
assert.equal(timers.size + frames.size + body.children.length, 0);
assert.equal(manager.frameObserver, undefined);
assert.equal(renderer.info.reset, baseline);
console.log(JSON.stringify({ ok: true, startup: data.startup.steps.length, monitorIntervals: report.active.intervals,
  rates, firstGapMs: stalled.active.worstMs, backgroundMs: away[0] + away[1], slowFrameSlots: slots.size,
  worstMs: report.active.worstMs, peakStreak: report.active.longestSlowRun, calls: report.submission.calls,
  triangles: report.submission.triangles, exports: 2, idleIntervals: report.resting.intervals,
  residualCallbacks: timers.size + frames.size }));
