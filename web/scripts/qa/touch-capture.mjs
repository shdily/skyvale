// CPU only. Run the shipped handlers synchronously against simulated native
// pointer ownership. No DOM renderer, timers or animation frames are involved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const owners = new Map();
class Element extends EventTarget {
  style = {};
  dataset = {};
  closest() { return null; }
  matches(selector) { return selector === '.world__canvas canvas'; }
  setPointerCapture(id) {
    if (this.reject === 'throw') throw new DOMException('ended', 'NotFoundError');
    if (this.reject !== 'silent') owners.set(id, this);
  }
  hasPointerCapture(id) { return owners.get(id) === this; }
  releasePointerCapture(id) { if (this.hasPointerCapture(id)) owners.delete(id); }
}
const orientation = new EventTarget();
const window = Object.assign(new EventTarget(), { innerWidth: 844, matchMedia: () => orientation });
const document = new Element();
const cleanups = [];
const hooks = {
  useState: value => [value, () => {}], useRef: current => ({ current }), useCallback: fn => fn,
  useSyncExternalStore: (_, read) => read(), useEffect: fn => cleanups.push(fn()),
};
const jsx = (type, props) => ({ type, props });
const modules = {
  react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx }, './VoyageIcon': {},
  '@/ui/components': {}, './flight-controls.css': {}, '../rpg/modelCompanions': {},
};
function load(name) {
  const source = readFileSync(new URL('../../src/world/ui/' + name, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { fileName: name, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const exports = {};
  const require = key => {
    assert.ok(Object.hasOwn(modules, key), 'unexpected import ' + key);
    return modules[key];
  };
  const scope = { exports, require, window, document, Element, ResizeObserver: class { disconnect() {} } };
  new Function(...Object.keys(scope), outputText)(...Object.values(scope));
  return exports;
}
const input = modules['./playInput'] = load('playInput.ts');
const press = modules['./useTouchAction'] = load('useTouchAction.ts');
const { AdventureControls } = load('AdventureControls.tsx');
const { FlightClimb } = load('CompanionAbilityControls.tsx');
let moves = [0, 0], altitude = 0, taps = 0, resets = 0;
const feedback = { getFlightMode: () => 'flying', getFlight: () => ({ airborne: true, landing: false }) };
const controls = AdventureControls({ feedback, move: (x, y) => { moves = [x, y]; }, sprint() {} });
const zone = controls.props.children[0].props;
const stick = Object.assign(new Element(), {
  offsetWidth: 108, parentElement: { getBoundingClientRect: () => ({ left: 0, bottom: 390 }) },
});
zone.children.props.ref.current = stick;
zone.children.props.children.props.ref.current = new Element();
const [climb, dive] = FlightClimb({ feedback,
  climb: on => { altitude = on ? 1 : 0; }, dive: on => { altitude = on ? -1 : 0; },
}).props.children.map(b => b.props);
const tap = press.useTouchAction(() => taps++);
const stopWorld = input.watchPlayInput(() => resets++);
const up = new Element(), down = new Element(), key = new Element();
const at = (target, pointerId, x = 50, y = 300) => ({
  pointerType: 'touch', button: 0, currentTarget: target, target, pointerId,
  clientX: x, clientY: y, preventDefault() {},
});
const outside = (type, pointerId) => {
  owners.delete(pointerId);
  window.dispatchEvent(Object.assign(new Event(type), { pointerId }));
};
function start() {
  zone.onPointerDown(at(stick, 1));
  zone.onPointerMove(at(stick, 1, 50, 160));
  climb.onPointerDown(at(up, 2));
  tap.onPointerDown(at(key, 3));
}
function idle() {
  assert.deepEqual(moves, [0, 0]);
  assert.equal(stick.dataset.active, undefined);
  assert.equal(altitude, 0);
  assert.equal(owners.size, 0);
}

for (const reject of ['throw', 'silent']) {
  stick.reject = up.reject = key.reject = reject;
  start();
  tap.onPointerUp(at(key, 3));
  tap.onClick({ detail: 1, nativeEvent: {} });
  assert.equal(taps, 0, reject);
  idle();
  stick.reject = up.reject = key.reject = undefined;
}

for (let i = 0; i < 128; i++) {
  start();
  zone.onLostPointerCapture({ ...at(new Element(), 1), type: 'lostpointercapture' });
  zone.onPointerDown(at(stick, 4));
  zone.onPointerMove(at(stick, 4, 150));
  dive.onPointerDown(at(down, 5));
  assert.deepEqual(moves, [0, 1]);
  assert.equal(altitude, 1);
  tap.onPointerUp(at(key, 3, 58));
  tap.onClick({ detail: 1, nativeEvent: { pointerType: 'touch' } });
  assert.equal(taps, i + 1);
  tap.onPointerDown(at(key, 3));
  tap.onPointerMove(at(key, 3, 59));
  tap.onPointerUp(at(key, 3));
  assert.equal(taps, i + 1, 'a swipe returned inside the tap radius');
  outside(i % 2 ? 'pointercancel' : 'pointerup', 1);
  assert.deepEqual(moves, [0, 0]);
  assert.equal(altitude, 1, 'lifting the left thumb cancelled the right one');
  outside('pointerup', 2);
  idle();
}
assert.equal(resets, 0, 'a normal pointer release reset the world');

// Webview discarded both capture and terminal events. The next contact
// must take over, including when the platform recycles a pointer id.
for (const id of [1, 6]) {
  start();
  owners.clear();
  zone.onPointerDown(at(stick, id));
  zone.onPointerMove(at(stick, id, 150));
  dive.onPointerDown(at(down, id + 1));
  assert.equal(moves[0], 1);
  assert.equal(altitude, -1);
  outside('pointercancel', 3);
  tap.onPointerUp(at(key, 3));
  assert.equal(taps, 128);
  zone.onPointerCancel(at(stick, id));
  dive.onLostPointerCapture(at(down, id + 1));
  idle();
}

for (const [target, type] of [[window, 'blur'], [window, 'pagehide'], [orientation, 'change'],
  [window, 'orientationchange'], [document, 'visibilitychange'], [document, 'webglcontextlost']]) {
  start();
  document.hidden = type === 'visibilitychange';
  target.dispatchEvent(new Event(type));
  document.hidden = false;
  tap.onPointerUp(at(key, 3));
  assert.equal(taps, 128);
  idle();
}
assert.equal(resets, 6);
climb.onKeyDown({ key: 'Enter', currentTarget: up, preventDefault() {} });
dive.onPointerDown(at(down, 2));
outside('pointerup', 2);
assert.equal(altitude, 1);
climb.onKeyUp({ key: 'Enter' });
tap.onClick({ detail: 0, nativeEvent: {} });
assert.equal(taps, 129);

// A new dialog control can occupy the pixel under the finger by the time
// Chrome dispatches the compatibility click. Only that exact tap is spent.
const release = (pointerId) => {
  const event = {...at(key, pointerId), isPrimary:true, timeStamp:100};
  tap.onPointerDown(event);
  tap.onPointerUp(event);
};
const click = (pointerId, extra={}) => {
  const e = new Event('click', {cancelable:true});
  Object.defineProperties(e,Object.fromEntries(Object.entries({
    pointerId, pointerType:'touch', clientX:51, clientY:300, timeStamp:100, detail:1, ...extra,
  }).map(([key,value])=>[key,{value}])));
  return window.dispatchEvent(e);
};
release(61);
assert.ok(click(61,{detail:0}));
assert.ok(click(62));
assert.ok(click(61,{pointerType:'mouse'}));
assert.ok(!click(61));
assert.ok(click(61));
release(63);
window.dispatchEvent(Object.assign(new Event('pointerdown'),{pointerId:63,isPrimary:true}));
assert.ok(click(63));
release(64);
assert.ok(click(64,{timeStamp:900}));
release(65);
assert.ok(click(0,{pointerType:'',clientX:80}));
assert.ok(!click(0,{pointerType:''}));
assert.equal(taps,133);
start();
zone.children.props.ref.current = null;
stopWorld();
for (const cleanup of cleanups.reverse()) cleanup?.();
idle();
console.log('Touch capture PASS: thrown/silent failures, 128 three-finger cycles, missed releases, 6 interruptions, keyboard, unmount');
