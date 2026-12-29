// Deterministic scheduler. No navigation, GL context or wall-clock timing.
import assert from 'node:assert/strict';
import { StartupResources, startWorld } from '../../src/world/render/worldStartup.ts';

let time = 0, channels = 0, serial = 0;
const frames = new Map(), posted = [];
globalThis.requestAnimationFrame = fn => (frames.set(++serial,fn),serial);
globalThis.cancelAnimationFrame = id => { frames.delete(id); };
Object.defineProperty(globalThis,'performance',{ configurable:true, value:{ now:()=>time } });
globalThis.MessageChannel = class {
  port1 = { onmessage:null, close:()=>{ channels--; } };
  port2 = { postMessage:()=>posted.push(()=>this.port1.onmessage?.()), close:()=>{ channels--; } };
  constructor(){ channels += 2; }
};
function tick() {
  if (posted.length) return posted.shift()();
  const copy = [...frames.values()];
  frames.clear();
  copy.forEach(fn=>fn(time));
}
function drain(){
  let ticks = 0;
  while (frames.size || posted.length) {
    assert(++ticks < 200,'world kept posting after release');
    tick();
  }
  assert.equal(channels,0);
}
function run(cancel, failure) {
  const released = [];
  const events = [], errors = [];
  const resources = new StartupResources();
  function* harbor() {
    let done = false;
    try {
      for(let part=0;part<19;part++) {
        events.push(part);
        time += .4;
        if (part === failure) throw Error('invalid part '+part);
        yield;
      }
      done = true;
      return {dispose:()=>released.push('harbor')};
    } finally {
      if (!done) released.push('partial');
    }
  }
  function* scene() {
    events.push('terrain');
    const close = () => {resources.dispose();released.push('terrain');};
    yield resources.cancellationHandler(close);
    resources.keep({dispose:()=>released.push('island')});
    const harborScene = yield* harbor();
    resources.keep(harborScene);
    yield resources.cancellationHandler(close);
    events.push('display');
    const fullRelease = () => {harborScene.dispose();released.push('island','terrain');};
    resources.transfer(fullRelease);
    return fullRelease;
  }
  const stop = startWorld(scene, e=>errors.push(e.message));
  for(let k=0;k<cancel;k++) {
    const before = events.length;
    tick();
    assert(events.length-before <= 3);
  }
  const before = events.slice();
  stop(); stop();
  drain();
  assert.deepEqual(events,before);
  if (!events.length) assert.deepEqual(released,[]);
  else if (!events.includes(0)) assert.deepEqual(released,['terrain']);
  else {
    const complete = !errors.length && events.includes(18);
    assert.deepEqual(released,[complete?'harbor':'partial','island','terrain']);
  }
  if (failure !== undefined) assert.deepEqual(errors,['invalid part '+failure]);
  else assert.deepEqual(errors,[]);
  if (cancel === 20 && failure === undefined) {
    assert.deepEqual(events,['terrain',...Array.from({length:19},(_,k)=>k),'display']);
  }
}
for(let boundary=0;boundary<=20;boundary++) run(boundary);
for(let failed=0;failed<19;failed++) run(20,failed);
// Exercise late work with no additional paint between ownership change and
// cancellation. The old partial callback cannot release a transferred group.
for (const outcome of ['cancel','failure','complete']) {
  const resources = new StartupResources(), released = [], errors = [];
  const complete = () => released.push('world');
  const stop = startWorld(function*() {
    resources.keep({dispose:()=>released.push('orphan')});
    yield resources.cancellationHandler(() => { resources.dispose();released.push('terrain'); });
    resources.transfer(complete);
    time += 2;
    yield;
    if (outcome==='failure') throw new Error('late preparation');
    return complete;
  }, e=>errors.push(e.message));
  tick(); tick(); tick(); tick();
  assert.equal(posted.length,1);
  assert.deepEqual(released,[]);
  if (outcome!=='cancel') drain();
  stop(); stop(); drain();
  assert.deepEqual(released,['world']);
  assert.deepEqual(errors,outcome==='failure'?['late preparation']:[]);
}
// A clock that never advances must still hand control back to the browser.
let calls = 0;
const stop = startWorld(function*(){ for(;;){calls++;yield;} },assert.fail);
tick();tick();
assert.equal(calls,512);
stop();drain();assert.equal(calls,512);
console.log('PASS 21 cancellation points, 19 failures, 3 post-transfer exits, 1 coarse clock, 0 retained ports');
