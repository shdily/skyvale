// Separate synchronous construction from GPU stalls. Run apart from cold timings.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';

const [url, file, save] = process.argv.slice(2);
assert.ok(url && file, 'sanctuary-timing.mjs URL REPORT.json');
const storageState=save ? JSON.parse(await readFile(save,'utf8')) : undefined;
if(storageState)storageState.origins[0].origin=new URL(url).origin;
const entries=JSON.parse(await readFile(new URL('../../src/world/rpg/sanctuaryContent.json',import.meta.url),'utf8'));
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ storageState,viewport: { width:1920,height:1080 } });
const errors = [], rows = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', msg => { if(msg.type()==='error') errors.push(msg.text()); });
try {
  await page.addInitScript(() => {
    const data = window.probe = { times: [], calls: {}, render: [] };
    const gl = WebGL2RenderingContext.prototype;
    for (const name of ['linkProgram','compileShader','getProgramInfoLog','getProgramParameter','bufferData','texImage2D','getUniformLocation','getAttribLocation','drawElements','drawArrays','deleteProgram']) {
      const fn = gl[name];
      gl[name] = function (...args) {
        const record = data.calls[name] ??= { count:0, ms:0, max:0 };
        const start = performance.now();
        const result = fn.apply(this,args);
        const elapsed = performance.now()-start;
        record.count++;
        record.ms+=elapsed;
        record.max=Math.max(record.max,elapsed);
        return result;
      };
    }
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail:r}) => {
      if(!r.isWebGLRenderer) return;
      const draw = r.render;
      r.render = function(scene, camera) {
        const start=performance.now();
        const result=draw.apply(this,arguments);
        const rt=this.getRenderTarget();
        if (rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera) {
          data.render.push({ms:performance.now()-start, programs:this.info.programs.length, calls:this.info.render.calls});
          data.pending=rt.texture;
        } else if (!rt && data.pending && data.pending===scene.children[0]?.material?.uniforms?.tDrawn?.value) {
          data.times.push(performance.now());
          data.pending=null;
        }
        return result;
      };
    });
  });
  await page.goto(new URL('#/world',url).href);
  await page.waitForFunction(()=>window.probe.times.length>12 && window.__worldShaderWarmupDone &&
    window.__worldPerf?.active>0 && !document.querySelector('.world__loading'));
  for(const id of ['dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins']) {
    if (save) {
      const entry=entries.find(s=>s.id===id);
      const approach=await page.evaluate(async ({entryX,entryZ})=>{
        const d=window.probe;
        d.times=[d.times.at(-1)];
        d.calls={}; d.render=[];
        window.__worldPlacePlayer(entryX,entryZ+2,0);
        await new Promise(resolve=>setTimeout(resolve,2200));
        return {gaps:d.times.slice(1).map((v,i)=>v-d.times[i]),calls:d.calls,
          active:window.__worldPerf.sanctuaryId,x:window.__worldPerf.x,z:window.__worldPerf.z};
      },entry);
      rows.push({id,approach});
      console.log(id,'approach',Math.round(Math.max(...approach.gaps)),approach.calls.linkProgram?.count);
      assert.equal(approach.active??null,null);
    }
    for (const enter of [true,false]) {
      const row=await page.evaluate(async ({id,enter,bypass})=>{
        const d=window.probe;
        d.times=[d.times.at(-1)];
        d.calls={}; d.render=[];
        const start=performance.now();
        if(enter) window.__worldEnterSanctuary(id,bypass);
        else window.__worldExitSanctuary();
        const sync=performance.now()-start;
        // Entering keeps the old scene alive for a cancellable boarding
        // interval. Include those frames in timing, then observe the commit.
        const expected=enter?id:null;
        while(d.times.length<7 || window.__worldPerf.sanctuaryId!==expected){
          if(performance.now()-start>15000) throw Error('Missing HDR submissions or room transition for '+id);
          await new Promise(requestAnimationFrame);
        }
        const gaps=d.times.slice(1).map((v,i)=>v-d.times[i]);
        return {id,enter,sync,gaps,calls:d.calls,render:d.render,active:window.__worldPerf.sanctuaryId};
      },{id,enter,bypass:!save});
      rows.push(row);
      assert.ok(row.gaps.length>=6);
      assert.ok(row.render.length && row.gaps.every(t=>Number.isFinite(t) && t>=0));
      assert.equal(row.active??null,enter?id:null);
      console.log(id,enter?'in':'out',...[row.sync,Math.max(...row.gaps),row.render[0]?.ms,
        row.calls.linkProgram?.count??0,row.calls.getProgramInfoLog?.ms??0].map(Math.round));
      await page.waitForTimeout(650);
    }
  }
  assert.deepEqual(errors,[]);
} finally {
  await writeFile(file,JSON.stringify({rows,errors},null,2));
  await browser.close();
}
