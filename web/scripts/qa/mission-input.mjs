// Fresh, throttled touch contexts. Attribute each delay to input queue,
// processing, or the wait for presentation. Keep the game rendering normally.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{ recursive:true });
const browser = await chromium.launch({ channel:'chrome' });
const report = { errors:[], runs:[] };
try {
  for (let i=0; i<3; i++) {
    const p = await browser.newPage({viewport:{width:667,height:375},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('console',m=>{if (m.type()==='error') report.errors.push(m.text());});
    const cdp = await p.context().newCDPSession(p);
    await p.addInitScript(()=>{
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
      Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      const perf = window.missionPerf = { events:[], changes:[], frames:[], presses:[], audio:[] };
      new PerformanceObserver(list=>{
        for (const e of list.getEntries()) if (e.interactionId) {
          perf.events.push({name:e.name, id:e.interactionId, t:e.startTime, ms:e.duration,
            start:e.processingStart, end:e.processingEnd });
        }
      }).observe({type:'event',durationThreshold:16});
      for (const type of ['pointerdown','pointerup','click','keydown']) {
        window.addEventListener(type,e=>{
          if (e.target.closest?.('.world__mission-switch')) perf.presses.push([type,performance.now()]);
        },true);
      }
      const create = AudioContext.prototype.createBuffer;
      AudioContext.prototype.createBuffer = function(...args) {
        perf.audio.push(['buffer',performance.now(),...args]);
        return create.apply(this,args);
      };
      const play = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        perf.audio.push(['play',performance.now()]);
        return play.apply(this,args);
      };
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if (!r.isWebGLRenderer) return;
        const render = r.render;
        r.render = function(scene,camera) {
          if (!camera.isPerspectiveCamera || !r.getRenderTarget()?.depthTexture) return render.apply(this,arguments);
          const start = performance.now();
          const result = render.apply(this,arguments);
          perf.frames.push([start,performance.now()]);
          return result;
        };
      });
    });
    await p.goto(url+'#/world');
    await p.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await p.evaluate(()=>{
      window.__worldSetWeather('rain',true);
      window.__worldPlacePlayer(178,78,Math.PI/2,0.11,10);
    });
    await p.waitForTimeout(1200);
    const btn=p.locator('.world__mission-switch');
    // A new player must be able to reach both actions without opening
    // the sidebar or setting a preference in storage first.
    const mission=p.locator('.world__mission');
    const checkControls=async()=>mission.evaluate(card=>{
      const buttons=[...card.querySelectorAll('button')].filter(b=>b.getClientRects().length);
      const blocked=buttons.filter(b=>{
        const {x,y,width:w,height:h}=b.getBoundingClientRect();
        return w<43.9 || h<43.9 || x<0 || y<0 || x+w>innerWidth || y+h>innerHeight ||
          [[.5,.5],[.25,.5],[.75,.5],[.5,.25],[.5,.75]].some(([u,v])=>
            !b.contains(document.elementFromPoint(x+w*u,y+h*v)));
      }).map(b=>b.className);
      const bounds=card.getBoundingClientRect();
      const stick=document.querySelector('.adventure-controls__stick').getBoundingClientRect();
      return {blocked,buttons:buttons.length,leftOfCenter:bounds.right<innerWidth/2,
        aboveStick:bounds.bottom+10<=stick.top};
    });
    assert.equal(await p.locator('.world').getAttribute('data-panels'),'folded');
    assert.equal(await mission.locator('.world__mission-bearing').getAttribute('aria-expanded'),'false');
    assert.equal(await btn.getAttribute('aria-expanded'),'false');
    assert.equal(await btn.isVisible(),true);
    assert.equal(await mission.locator('#mission-actions').isVisible(),true);
    assert.deepEqual(await checkControls(),{blocked:[],buttons:3,leftOfCenter:true,aboveStick:true});
    await btn.evaluate(el=>new MutationObserver(()=>{
      window.missionPerf.changes.push([el.getAttribute('aria-expanded'),performance.now()]);
    }).observe(el,{attributes:true,attributeFilter:['aria-expanded']}));
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:3});
    for (let k=0;k<10;k++) {
      if (k===7) {
        await btn.focus();
        await p.keyboard.press('Enter');
      } else await btn.tap();
      await p.waitForTimeout(300);
      assert.equal(await btn.getAttribute('aria-expanded'),String(k%2===0));
      assert.equal(await p.locator('#mission-notes').isVisible(),k%2===0);
      assert.equal(await p.locator('.world__mission .world__objective-actions').isVisible(),k%2!==0);
      assert.deepEqual(await checkControls(),{blocked:[],buttons:k%2===0?2:3,leftOfCenter:true,aboveStick:true});
    }
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    // Dragging away on a scrollable task must not trigger the control.
    const b=await btn.boundingBox();
    const x=b.x+b.width/2, y=b.y+b.height/2;
    for (const [type,dy] of [['touchStart',0],['touchMove',-60],['touchEnd',-60]]) {
      await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+dy}]});
    }
    await p.waitForTimeout(350);
    const run=await p.evaluate(()=>window.missionPerf);
    report.runs.push(run);
    assert.equal(run.changes.length,10);
    assert.ok(run.audio.some(([name])=>name==='play'));
    assert.ok(run.frames.at(-1)[0]>run.changes.at(-1)[1]);
    assert.equal(await btn.getAttribute('aria-expanded'),'false','drag away must not open hints');
    await mission.locator('.world__mission-bearing').tap();
    assert.equal(await mission.locator('.world__mission-route strong').isVisible(),true);
    assert.deepEqual(await checkControls(),{blocked:[],buttons:3,leftOfCenter:true,aboveStick:true});
    assert.deepEqual(await mission.locator('.world__mission-route strong,.world__mission-route small:not(.world__detour-cue)')
      .evaluateAll(lines=>lines.map(line=>Math.round(line.offsetHeight / parseFloat(getComputedStyle(line).lineHeight)))),[1,1]);
    await p.locator('.world__travel-toggle').tap();
    assert.equal(await mission.isVisible(),false,'menu and quest should not overlap');
    await p.locator('.world__travel-toggle').tap();
    assert.equal(await btn.isVisible(),true);
    assert.equal(await mission.locator('.world__mission-bearing').getAttribute('aria-expanded'),'true');
    const party=p.locator('.field-party__fold');
    if (await party.isVisible()) {
      await party.tap();
      assert.equal(await mission.isVisible(),false,'party buttons should have a free row');
      await party.tap();
      assert.deepEqual(await checkControls(),{blocked:[],buttons:3,leftOfCenter:true,aboveStick:true});
    }
    const starts=run.events.filter(e=>e.name==='pointerdown'||e.name==='keydown').slice(0,10);
    console.log(i,starts.map(e=>e.ms).join(','),'peak',Math.max(...run.events.map(e=>e.ms)));
    await p.close();
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(out,'input.json'),JSON.stringify(report));
  await browser.close();
}
