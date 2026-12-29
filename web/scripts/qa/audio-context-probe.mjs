// Run against an isolated build. Observe source starts and device lifetime
// without recording sound, changing volume, or requiring a microphone.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const [url,file,expect='auto'] = process.argv.slice(2);
assert.ok(url && file && ['auto','native','prewarm'].includes(expect),
  'audio-context-probe.mjs URL OUT.json [auto|native|prewarm]');
const results = [];
function checkDevices(snapshot) {
  const {contexts,starts,forbidden} = snapshot;
  assert.deepEqual(forbidden,[]);
  const warm = contexts.filter(c=>c.role==='warmup');
  const output = contexts.filter(c=>c.role==='output');
  assert.equal(contexts.length,warm.length+output.length,'unrecognized constructor options');
  assert.ok(warm.length<=1 && output.length<=1,'duplicate context');
  for (const c of warm) {
    assert.equal(c.activation,false);
    assert.equal(c.state,'closed');
    assert.equal(c.factories,0);
    assert.equal(c.connections,0);
    assert.equal(c.resumes,0);
    assert.ok(c.routes<=1);
  }
  for (const c of output) {
    assert.equal(c.routes,0);
    assert.ok(c.sink==='default' || c.sink==='unsupported');
  }
  assert.ok(starts.every(s=>s.activation && s.role==='output'));
  return {warm,output};
}
for (const mode of ['pointer','keyboard','activation-only','silent-exit']) {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(mode=>{
      const contexts = [], starts = [], forbidden = [];
      const tracked = new WeakMap();
      let rejected = 0, activation = false;
      for (const event of ['pointerdown','keydown']) {
        window.addEventListener(event,e=>{if(e.isTrusted) activation=true;},{capture:true});
      }
      // These APIs must never be needed for the browser's default output.
      const devices = window.MediaDevices?.prototype;
      for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(devices ?? {}))) {
        // Cover all device operations, including new ones, without reading native getters.
        if (name === 'constructor' || typeof descriptor.value !== 'function') continue;
        devices[name] = async function() {
          forbidden.push(name);
          throw new DOMException('Device API forbidden in probe','NotAllowedError');
        };
      }
      const Native = window.AudioContext;
      window.AudioContext = class extends Native {
        constructor(...params) {
          if (mode==='activation-only' && !activation) {
            rejected++;
            throw new DOMException('Activation required','NotAllowedError');
          }
          const t = performance.now();
          super(...params);
          const options=params[0], sink=options?.sinkId;
          const role=params.length===0 ? 'output' :
            params.length===1 && sink?.type==='none' && Object.keys(options).length===1 &&
            Object.keys(sink).length===1 ? 'warmup' : 'other';
          const info={role,activation,ms:performance.now()-t,routes:0,routed:0,
            factories:0,connections:0,resumes:0,rate:this.sampleRate};
          contexts.push({context:this,info});
          tracked.set(this,info);
        }
      };
      const proto=window.AudioContext.prototype;
      const intercept=(name,call)=>{
        const original=Native.prototype[name];
        if(typeof original !== 'function') return;
        Object.defineProperty(proto,name,{configurable:true,writable:true,value:function(...args) {
          const info=tracked.get(this);
          if (!info) forbidden.push('untracked '+name);
          return call(info,args,()=>original.apply(this,args));
        }});
      };
      intercept('setSinkId',(info,args,run)=>{
        info.routes++;
        if (activation || info.role!=='warmup' || args.length!==1 || args[0]!=='') {
          forbidden.push('invalid route');
          return Promise.reject(new DOMException('Invalid output','NotAllowedError'));
        }
        return run().then(()=>{info.routed++;});
      });
      intercept('resume',(info,args,run)=>{
        info.resumes++;
        if (!activation) forbidden.push('early resume');
        return run();
      });
      for (const source of [BaseAudioContext.prototype,Native.prototype]) {
        for (const key of Object.getOwnPropertyNames(source).filter(k=>k.startsWith('create'))) {
          intercept(key,(info,args,run)=>{info.factories++;return run();});
        }
      }
      const connect=AudioNode.prototype.connect;
      AudioNode.prototype.connect=function(...args) {
        const info=tracked.get(this.context);
        if (info) info.connections++;
        if (!activation || info?.role!=='output') forbidden.push('early or auxiliary graph');
        return connect.apply(this,args);
      };
      for (const type of [AudioBufferSourceNode,OscillatorNode,ConstantSourceNode]) {
        const start = type.prototype.start;
        type.prototype.start = function(...params) {
          const role=tracked.get(this.context)?.role;
          starts.push({type:type.name,activation,role});
          if (!activation || role!=='output') {
            forbidden.push('unauthorized source');
            throw new DOMException('Invalid source','NotAllowedError');
          }
          return start.apply(this,params);
        };
      }
      window.auditSound = ()=>({
        contexts:contexts.map(({context,info})=>({...info,state:context.state,
          sink:context.sinkId===undefined?'unsupported':context.sinkId===''?'default':
            context.sinkId?.type==='none'?'none':'other'})),
        starts,rejected,forbidden,
      });
    }, mode);
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    const before = await page.evaluate(()=>window.auditSound());
    assert.equal(before.starts.length,0);
    const initial=checkDevices(before);
    assert.ok(initial.output.every(c=>c.state==='suspended' && !c.activation && !c.connections));
    if (mode==='activation-only') {
      assert.equal(before.contexts.length,0);
      if (expect!=='auto') assert.ok(before.rejected>0);
    } else if (expect==='prewarm') {
      assert.equal(initial.warm.length,1);
      assert.equal(initial.warm[0].routes,1);
      assert.equal(initial.warm[0].routed,1);
      assert.equal(initial.warm[0].sink,'default');
      assert.equal(initial.output.length,1);
    } else if (expect==='native') {
      assert.equal(initial.warm.length,0);
      assert.equal(initial.output.length,1);
    }
    if (mode!=='silent-exit') {
      if (mode==='pointer') await page.mouse.click(634,360);
      else await page.keyboard.press('Shift');
      await page.waitForFunction(()=>window.auditSound().starts.some(s=>s.type==='OscillatorNode'));
      await page.keyboard.press('Shift');
    }
    const active = await page.evaluate(()=>window.auditSound());
    const live=checkDevices(active);
    assert.equal(live.warm.length,initial.warm.length);
    if (mode!=='silent-exit') {
      assert.deepEqual(live.output.map(c=>c.state),['running']);
      assert.equal(active.starts.filter(s=>s.type==='AudioBufferSourceNode').length,1);
      if(mode==='activation-only') assert.ok(live.output[0].activation);
    } else assert.equal(active.starts.length,0);
    // The default adventure home (#/) keeps WorldRoute mounted.
    await page.evaluate(()=>{location.hash='#/start';});
    await page.waitForFunction(()=>document.querySelector('.journey-start') &&
      !document.querySelector('.world__canvas') && window.auditSound().contexts.every(c=>c.state==='closed'));
    const after = await page.evaluate(()=>window.auditSound());
    const closed=checkDevices(after);
    assert.ok(after.contexts.every(c=>c.state==='closed'));
    assert.equal(after.contexts.length,active.contexts.length);
    assert.equal(after.starts.filter(s=>s.type==='AudioBufferSourceNode').length,mode==='silent-exit'?0:1);
    assert.deepEqual(errors,[]);
    const counts={warmup:closed.warm.length,output:closed.output.length,
      routes:closed.warm[0]?.routes??0,closed:after.contexts.length};
    results.push({mode,before,active,after,errors,counts});
    console.log(mode,counts,active.contexts.map(c=>c.state));
  } finally {
    await writeFile(file,JSON.stringify(results,null,2));
    await browser.close();
  }
}
