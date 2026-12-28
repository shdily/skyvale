// Run against an isolated build. Observe source starts and device lifetime
// without recording sound, changing volume, or requiring a microphone.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const [url,file] = process.argv.slice(2);
assert.ok(url && file, 'audio-context-probe.mjs URL OUT.json');
const results = [];
for (const mode of ['pointer','keyboard','activation-only','silent-exit']) {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(mode=>{
      const contexts = [], starts = [];
      let rejected = 0, activation = false;
      for (const event of ['pointerdown','keydown']) {
        window.addEventListener(event,()=>{activation=true;},{capture:true});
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
          contexts.push({context:this,activation,ms:performance.now()-t});
        }
      };
      for (const type of [AudioBufferSourceNode,OscillatorNode]) {
        const start = type.prototype.start;
        type.prototype.start = function(...params) {
          starts.push({type:type.name,activation});
          return start.apply(this,params);
        };
      }
      window.auditSound = ()=>({
        contexts:contexts.map(({context,activation,ms})=>({state:context.state,activation,ms})),
        starts,rejected,
      });
    }, mode);
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    const before = await page.evaluate(()=>window.auditSound());
    assert.equal(before.starts.length,0);
    assert.ok(before.contexts.every(c=>c.state==='suspended'));
    if (mode!=='silent-exit') {
      if (mode==='pointer') await page.mouse.click(634,360);
      else await page.keyboard.press('Shift');
      await page.waitForFunction(()=>window.auditSound().starts.some(s=>s.type==='OscillatorNode'));
      await page.keyboard.press('Shift');
    }
    const active = await page.evaluate(()=>window.auditSound());
    if (mode!=='silent-exit') {
      assert.deepEqual(active.contexts.map(c=>c.state),['running']);
      assert.ok(active.starts.every(s=>s.activation));
      assert.equal(active.starts.filter(s=>s.type==='AudioBufferSourceNode').length,1);
      if(mode==='activation-only') assert.ok(active.contexts[0].activation);
    }
    // The default adventure home (#/) keeps WorldRoute mounted.
    await page.evaluate(()=>{location.hash='#/start';});
    await page.waitForFunction(()=>document.querySelector('.journey-start') &&
      !document.querySelector('.world__canvas') && window.auditSound().contexts.every(c=>c.state==='closed'));
    const after = await page.evaluate(()=>window.auditSound());
    assert.equal(after.contexts.length,active.contexts.length);
    assert.equal(after.starts.filter(s=>s.type==='AudioBufferSourceNode').length,mode==='silent-exit'?0:1);
    assert.deepEqual(errors,[]);
    results.push({mode,before,active,after,errors});
    console.log(mode,active.contexts,after.contexts.map(c=>c.state));
  } finally {
    await writeFile(file,JSON.stringify(results,null,2));
    await browser.close();
  }
}
