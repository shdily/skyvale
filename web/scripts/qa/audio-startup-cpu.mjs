// Run from web with node --single-threaded scripts/qa/audio-startup-cpu.mjs.
// Exercise the activation boundary only. No real audio graph, device or media data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src = new URL('../../src/world/',import.meta.url).href;
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src) || !id.startsWith('.')) return next(id,ctx);
    return {url:new URL(id+'.ts',ctx.parentURL).href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src) || !url.endsWith('.ts')) return next(url,ctx);
    const source = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const { AdventureAudio } = await import('../../src/world/adventureAudio.ts');
hooks.deregister();

const flush = () => new Promise(r => setImmediate(r));
let timers = 0, passed = 0;
const deadlines = new Set();
globalThis.setTimeout = fn => { deadlines.add(fn); return fn; };
globalThis.clearTimeout = fn => deadlines.delete(fn);
globalThis.setInterval = () => ++timers;
globalThis.clearInterval = () => --timers;
globalThis.document = {hidden:false};
let mediaCalls = 0;
Object.defineProperty(globalThis, 'navigator', {value:{
  get mediaDevices() { mediaCalls++; throw Error('unexpected device access'); },
  get permissions() { mediaCalls++; throw Error('unexpected permission request'); },
}});

function makeCase({secure=true, legacy=false, initial='suspended', fail='', policy, rate=44100,
  delaySuspend=false, delayResume=false}={}) {
  globalThis.isSecureContext = secure;
  document.permissionsPolicy = policy;
  const contexts = [], builds = [], buffers = [], routes = [], activations = [];
  const suspension = Promise.withResolvers(), resumption = Promise.withResolvers();
  let gesture = false;
  class Output {
    constructor(options) {
      if (fail === 'activation' && !gesture) throw new DOMException('Activate first','NotAllowedError');
      if (fail === 'deferred' && !options && !gesture) throw new DOMException('Private mode','SecurityError');
      if (options && fail === 'constructor') throw Error('unsupported option');
      this.options = options;
      this.argc = arguments.length;
      this.state = initial;
      this.output = fail === 'ignored' ? '' : options?.sinkId ?? '';
      this.sampleRate = options ? 48000 : rate;
      this.closes = 0;
      this.resumes = 0;
      contexts.push(this);
    }
    async suspend() {
      if (delaySuspend) await suspension.promise;
      if (fail === 'suspend' && this.options) throw Error('Cannot suspend');
      if (this.state !== 'closed') this.state = 'suspended';
    }
    async close() {
      this.closes++;
      this.state = 'closed';
      if (fail === 'close') throw Error('close rejected');
    }
    async resume() {
      activations.push(gesture);
      if (++this.resumes === 1 && fail === 'resume') throw Error('autoplay blocked');
      if (delayResume) await resumption.promise;
      if (this.state !== 'closed') this.state = 'running';
    }
  }
  globalThis.AudioContext = legacy ? Output : class extends Output {
    get sinkId() { return this.output; }
    setSinkId(value) {
      if (fail === 'throw') throw Error('permission denied');
      const job = Promise.withResolvers();
      routes.push({value, ...job});
      return job.promise.then(() => { if (fail !== 'unchanged') this.output = value; });
    }
  };
  const audio = new AdventureAudio();
  audio.makeAmbience = ctx => { buffers.push(ctx); return {sampleRate:ctx.sampleRate}; };
  audio.build = ctx => {
    assert.ok(gesture);
    assert.equal(ctx.output,'');
    assert.equal(ctx.argc,0);
    assert.equal(ctx.sampleRate,rate);
    if (audio.ambienceBuffer) assert.equal(audio.ambienceBuffer.sampleRate,rate);
    assert.notEqual(ctx.state,'closed');
    builds.push(ctx);
    audio.audio = ctx;
  };
  audio.playScore = () => assert.equal(audio.audio.state,'running');
  const begin = () => {
    gesture = true;
    try { return audio.begin(); } finally { gesture = false; }
  };
  const verify = () => {
    audio.dispose();
    audio.dispose();
    assert.equal(timers,0);
    assert.equal(deadlines.size,0);
    assert.equal(mediaCalls,0);
    for (const ctx of contexts) {
      if (ctx.options) {
        assert.deepEqual(ctx.options,{sinkId:{type:'none'}});
        assert.equal(ctx.resumes,0);
        assert.ok(!buffers.includes(ctx));
        assert.ok(!builds.includes(ctx));
      } else assert.equal(ctx.argc,0);
      assert.equal(ctx.closes,1);
    }
    for (const job of routes) assert.equal(job.value,'');
    assert.ok(activations.every(Boolean),'a resume call lost its input gesture');
    passed++;
  };
  return {audio,contexts,routes,builds,buffers,begin,verify,suspension,resumption,activations};
}

{
  const {audio,contexts,verify} = makeCase();
  document.hidden = true;
  audio.prepareOutput();
  document.hidden = false;
  globalThis.AudioContext = undefined;
  audio.prepareOutput();
  await audio.begin();
  assert.equal(contexts.length,0);
  verify();
}
for (const opts of [{},{initial:'running'},{rate:96000}]) {
  const {audio,contexts,routes,builds,buffers,begin,verify} = makeCase(opts);
  audio.prepareOutput();
  audio.prepareOutput();
  await flush();
  assert.equal(contexts.length,1);
  assert.equal(routes.length,1);
  assert.equal(contexts[0].state,'suspended');
  assert.equal(builds.length,0);
  routes[0].resolve();
  await flush();
  audio.prepareOutput();
  assert.equal(timers,0);
  assert.equal(contexts[0].resumes,0);
  assert.equal(contexts.length,2);
  assert.equal(contexts[0].state,'closed');
  assert.equal(contexts[1].state,'suspended');
  assert.deepEqual(buffers,[contexts[1]]);
  const first = begin();
  assert.equal(contexts[1].resumes,1);
  await Promise.all([first,begin()]);
  assert.equal(timers,1);
  assert.deepEqual(builds,[contexts[1]]);
  verify();
}
for (const opts of [{secure:false},{legacy:true},{fail:'constructor'},
  {policy:{allowsFeature:() => false}},{policy:{allowsFeature:() => { throw Error('blocked'); }}}]) {
  const {audio,contexts,routes,builds,begin,verify} = makeCase(opts);
  audio.prepareOutput();
  assert.equal(routes.length,0);
  assert.equal(contexts.length,1);
  await begin();
  assert.deepEqual(builds,[contexts[0]]);
  verify();
}
for (const fail of ['reject','throw','unchanged','close','ignored','suspend']) {
  const {audio,contexts,routes,builds,begin,verify} = makeCase({fail,initial:fail==='suspend'?'running':'suspended'});
  audio.prepareOutput();
  if (fail === 'unchanged') routes[0].resolve();
  else routes[0]?.reject(Error('blocked'));
  await flush();
  assert.equal(contexts.length,2);
  assert.equal(contexts[0].state,'closed');
  const started = begin();
  assert.equal(contexts[1].resumes,1);
  assert.equal(contexts[1].options,undefined);
  await started;
  assert.deepEqual(builds,[contexts[1]]);
  verify();
}
for (const outcome of ['resolve','reject']) {
  const {audio,contexts,routes,builds,begin,verify,buffers} = makeCase();
  audio.prepareOutput();
  const started = begin();
  assert.equal(contexts[0].state,'closed');
  assert.equal(contexts[1].resumes,1);
  routes[0][outcome]();
  await started;
  await flush();
  assert.equal(buffers.length,0);
  assert.deepEqual(builds,[contexts[1]]);
  verify();
}
{
  const {audio,contexts,routes,builds,buffers,begin,verify} = makeCase();
  audio.prepareOutput();
  audio.dispose();
  audio.prepareOutput();
  routes[0].resolve();
  await flush();
  assert.equal(buffers.length,0);
  assert.equal(contexts[1].state,'suspended');
  routes[1].resolve();
  await flush();
  await begin();
  assert.deepEqual(builds,[contexts[2]]);
  verify();
}
for (const fail of ['activation','deferred']) {
  const {audio,contexts,routes,builds,begin,verify} = makeCase({fail});
  audio.prepareOutput();
  routes[0]?.resolve();
  await flush();
  audio.prepareOutput();
  assert.ok(contexts.every(ctx=>ctx.state==='closed'));
  const started = begin();
  assert.equal(contexts.at(-1).resumes,1);
  await started;
  assert.deepEqual(builds,[contexts.at(-1)]);
  verify();
}
for (const cancel of ['hidden','timeout','dispose']) {
  const {audio,contexts,routes,buffers,builds,begin,verify} = makeCase();
  audio.prepareOutput();
  if (cancel === 'hidden') {
    document.hidden = true;
    audio.setHidden(true);
    document.hidden = false;
    audio.setHidden(false);
  } else if (cancel === 'timeout') {
    assert.equal(deadlines.size,1);
    for (const fn of deadlines) fn();
  } else audio.dispose();
  assert.equal(contexts[0].state,'closed');
  routes[0].resolve();
  await flush();
  assert.equal(contexts.length,1);
  assert.equal(buffers.length,0);
  if (cancel !== 'dispose') {
    audio.prepareOutput();
    await begin();
    assert.deepEqual(builds,[contexts[1]]);
    assert.equal(routes.length,1);
  }
  verify();
}
{
  const {audio,contexts,routes,builds,verify} = makeCase();
  audio.prepareOutput();
  routes[0].resolve();
  await flush();
  assert.equal(contexts.length,2);
  assert.equal(builds.length,0);
  verify();
}
{
  const {audio,suspension,routes,verify} = makeCase({initial:'running',delaySuspend:true});
  audio.prepareOutput();
  audio.dispose();
  suspension.resolve();
  await flush();
  assert.equal(routes.length,0);
  verify();
}
{
  const {audio,begin,builds,verify} = makeCase({fail:'resume'});
  await begin();
  assert.equal(timers,0);
  await begin();
  audio.prepareOutput();
  assert.equal(timers,1);
  assert.equal(builds.length,1);
  verify();
}
{
  const {audio,begin,resumption,verify} = makeCase({delayResume:true});
  const pending = begin();
  audio.dispose();
  resumption.resolve();
  await pending;
  assert.equal(timers,0);
  verify();
}
console.log('Audio startup CPU PASS',passed,'cases, 44100/96000 native rates, 48000 disposable route, no media calls.');
