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
let viewportReads=0, resize;
Object.defineProperty(window,'innerWidth',{get(){++viewportReads;return 844;}});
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
  const scope = { exports, require, window, document, Element, ResizeObserver: class {
    constructor(callback){resize = (width,height) => callback([{contentRect:{width,height}}]);}
    disconnect() { resize=undefined; }
  } };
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
// Dispatch the window capture phase before the new target's React handler.
const begin = (target, pointerId, handler) => {
  window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerId, pointerType:'touch' }));
  handler(at(target,pointerId));
};
const outside = (type, pointerId) => {
  owners.delete(pointerId);
  window.dispatchEvent(Object.assign(new Event(type), { pointerId }));
};
function start() {
  begin(stick,1,zone.onPointerDown);
  zone.onPointerMove(at(stick, 1, 50, 160));
  begin(up,2,climb.onPointerDown);
  begin(key,3,tap.onPointerDown);
}
function idle() {
  assert.deepEqual(moves, [0, 0]);
  assert.equal(stick.dataset.active, undefined);
  assert.equal(altitude, 0);
  assert.equal(owners.size, 0);
}

// Map dismissal remounts this component. It must not force layout on a
// phone. Width comes from the observer and a toolbar-only resize keeps grip.
resize(844,390);
assert.equal(viewportReads,0,'stick mount read viewport synchronously');
zone.onPointerDown(at(stick, 20));
zone.onPointerMove(at(stick,20,90,300));
const original = stick.style.transform;
stick.parentElement.getBoundingClientRect=()=>({left:0,bottom:366});
resize(844,366);
assert.notEqual(stick.style.transform,original);
assert.equal(moves[0],1);
assert.equal(owners.get(20),stick);
resize(390,844);
idle();
assert.equal(stick.style.transform,'');
assert.equal(viewportReads,0,'stick resize forced another viewport read');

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
  owners.delete(id + 1);
  dive.onLostPointerCapture({ ...at(down, id + 1), type:'lostpointercapture' });
  idle();
}

// A recycled contact can start on the opposite side of the screen.
for (const other of [1, 9]) {
  begin(stick,1,zone.onPointerDown);
  zone.onPointerMove(at(stick,1,50,160));
  owners.delete(1);
  begin(up,other,climb.onPointerDown);
  assert.deepEqual(moves,[0,0],'old steering survived a new altitude press');
  assert.equal(altitude,1);
  assert.equal(owners.get(other),up);
  owners.delete(other);
  begin(stick,other,zone.onPointerDown);
  assert.equal(altitude,0,'old altitude survived a recycled steering contact');
  zone.onPointerMove(at(stick,other,50,160));
  zone.onLostPointerCapture({...at(stick,other),type:'lostpointercapture'});
  assert.deepEqual(moves,[0,1],'late loss erased a new capture');
  assert.equal(owners.get(other),stick);
  owners.delete(other);
  zone.onPointerMove(at(stick,other,150,300));
  idle();
}

// A stale tap must not fire when the id gets reused for steering. Measure
// the anchor before changing active styles, never on individual samples.
begin(key,7,tap.onPointerDown);
owners.delete(7);
const measured = [];
stick.parentElement.getBoundingClientRect = () => {
  measured.push(stick.dataset.active);
  return { left:0, bottom:366 };
};
begin(stick,7,zone.onPointerDown);
tap.onPointerUp(at(key,7));
assert.equal(taps,128);
for (let i=1; i<=240; i++) zone.onPointerMove(at(stick,7,50,300-i));
assert.deepEqual(measured,[undefined]);
assert.deepEqual(moves,[0,1]);
owners.delete(7);
zone.onLostPointerCapture({...at(stick,7),type:'lostpointercapture'});
idle();

// Cancellation affects only its own thumb.
begin(stick,10,zone.onPointerDown);
zone.onPointerMove(at(stick,10,50,160));
begin(up,11,climb.onPointerDown);
outside('pointercancel',11);
assert.deepEqual(moves,[0,1]);
assert.equal(altitude,0);
assert.equal(owners.get(10),stick);
begin(down,11,dive.onPointerDown);
assert.equal(altitude,-1);
outside('pointercancel',10);
assert.equal(altitude,-1);
outside('pointerup',11);
idle();

// A lifecycle reset ignores delayed samples and accepts both hands again.
for (const [target, type] of [[window, 'blur'], [window, 'pagehide'], [orientation, 'change'],
  [window, 'orientationchange'], [document, 'visibilitychange'], [document, 'webglcontextlost']]) {
  start();
  document.hidden = type === 'visibilitychange';
  target.dispatchEvent(new Event(type));
  document.hidden = false;
  if (type === 'visibilitychange') document.dispatchEvent(new Event(type));
  zone.onPointerMove(at(stick,1,150,300));
  tap.onPointerUp(at(key, 3));
  assert.equal(taps, 128);
  idle();
  begin(stick,1,zone.onPointerDown);
  zone.onPointerMove(at(stick,1,50,160));
  begin(up,2,climb.onPointerDown);
  assert.deepEqual(moves,[0,1]);
  assert.equal(altitude,1);
  outside('pointerup',2);
  outside('pointerup',1);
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

// Delayed loss from an earlier press must not cancel the right thumb's
// new hold. Check both directions, real loss, release and cancellation.
for (const [target, button, direction] of [[up,climb,1],[down,dive,-1]]) {
  for (const end of ['pointerup','pointercancel','lostpointercapture']) {
    begin(target,31,button.onPointerDown);
    owners.delete(31);
    begin(target,31,button.onPointerDown);
    button.onLostPointerCapture({...at(target,31),type:'lostpointercapture'});
    assert.equal(altitude,direction,'late loss cancelled a current hold');
    assert.equal(owners.get(31),target);
    begin(stick,32,zone.onPointerDown);
    for (let i=1; i<=60; i++) zone.onPointerMove(at(stick,32,50,300-i));
    assert.equal(altitude,direction);
    const event = {...at(target,31),type:end};
    if (end === 'lostpointercapture') {
      owners.delete(31);
      button.onLostPointerCapture(event);
    } else if (end === 'pointercancel') button.onPointerCancel(event);
    else button.onPointerUp(event);
    assert.equal(altitude,0);
    assert.deepEqual(moves,[0,1]);
    outside('pointerup',32);
    idle();
  }
  begin(target,33,button.onPointerDown);
  owners.delete(33);
  begin(stick,34,zone.onPointerDown);
  assert.equal(altitude,0,'silent altitude loss survived the next steering press');
  outside('pointerup',34);
  idle();
}
begin(key,35,tap.onPointerDown);
owners.delete(35);
begin(key,35,tap.onPointerDown);
tap.onLostPointerCapture({...at(key,35),type:'lostpointercapture'});
tap.onPointerUp(at(key,35));
assert.equal(taps,134,'late loss swallowed a fresh tap');
begin(key,36,tap.onPointerDown);
owners.delete(36);
tap.onPointerUp(at(key,36));
assert.equal(taps,134,'a revoked press triggered a stale tap');
idle();

start();
zone.children.props.ref.current = null;
stopWorld();
for (const cleanup of cleanups.reverse()) cleanup?.();
assert.equal(resize,undefined);
idle();
console.log('Touch capture PASS: 128 three-finger cycles, 240 drag samples, cross-control id reuse, climb/dive holds, capture loss, 6 interruptions and recoveries, keyboard, unmount');
