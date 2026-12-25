// Observe submitted HDR frames during normal quest combat, never force a turn or pose.
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {recordTurns} from './record-turns.mjs';

const [url,out,only]=process.argv.slice(2);
const film=only==='--film';
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],battles:[]};
try{
  for(const [id,width,height,reduced] of [
    ['swift',844,390,false],['seedbell',844,390,false],['shale',667,375,false],['echo',1280,720,false],['foundation',568,320,true]
  ]){
    if(!film && only && only!==id)continue;
    const touch=width<1000;
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,
      reducedMotion:reduced?'reduce':'no-preference'});
    page.setDefaultTimeout(16000);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.addInitScript(({id,film})=>{
      localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500, cores:0, talkedNpcs:{'npc-turing':true},
        knowledge:{data:true,training:true,evaluation:true,regularization:true,finetuning:true,alignment:true,architecture:true},
        quizSolved:{'2.1':true,'2.2':true},defeatedEnemies:{'boss-entropy-overlord':true},
        companions:{seedbell:1,shale:1,swift:1,echo:1,foundation:1},activeCompanion:id
      }));
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.shots={};
      window.trace=[];
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        let stroke;
        r.render=function(scene,camera){
          const rt=r.getRenderTarget();
          const result=render.apply(this,arguments);
          if(rt && camera.isPerspectiveCamera && rt.depthTexture && rt.texture.type===1016){
            stroke=scene.children.find(el=>el.name==='duel-skill-ink');
          }else if(!rt && stroke?.visible && scene.children[0]?.material?.uniforms?.tDrawn){
            const {progress:t,source,move,reduced}=stroke.userData;
            const phase=t>=.5?'hit':'cast';
            const name=move+'-'+phase;
            const hp=[...document.querySelectorAll('.duel__hp')].map(el=>el.getAttribute('aria-valuenow'));
            window.trace.push({t,source,move,hp,reduced,vertices:stroke.geometry.drawRange.count});
            if(!film && (phase==='cast'?t>.23:t>.56) && !window.shots[name])
              window.shots[name]=r.domElement.toDataURL('image/png').split(',')[1];
            stroke=null;
          }
          return result;
        };
      });
    },{id,film});
    const shot=name=>page.screenshot({path:join(out,id+'-'+name+'.png')});
    const press=b=>touch?b.tap():b.click();
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:80000});
    await press(page.locator('.explore-fold'));
    await press(page.locator('.world__mission-bearing'));
    await press(page.locator('.world__mission').getByRole('button',{name:'快捷抵达'}));
    const duel=page.locator('.duel');
    await duel.waitFor();
    await page.locator('.world__crossing').waitFor({state:'hidden'});
    await page.waitForTimeout(900);
    const entry={id,width,height,reduced,opening:await duel.innerText(),rounds:[]};
    report.battles.push(entry);
    await shot('choose');
    const buttons=await duel.locator('button:visible').evaluateAll(items=>items.map(b=>{
      const r=b.getBoundingClientRect();
      return {name:b.innerText,height:r.height,width:r.width,
        fits:r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&b.scrollWidth<=b.clientWidth+1};
    }));
    entry.buttons=buttons;
    assert.ok(buttons.every(b=>b.fits&&(!touch||b.height>=44)),id+' clipped skill');
    const use=async name=>{
      const button=duel.locator('[data-skill="'+name+'"]');
      const turn=await duel.getAttribute('data-turn');
      await press(button);
      if(!film && id==='swift' && name==='shelter'){
        await page.setViewportSize({width:390,height:844});
        await page.locator('.turn-phone:modal').waitFor();
        const before=await duel.innerText();
        await page.waitForTimeout(1700);
        assert.equal(await duel.innerText(),before);
        assert.equal(await duel.getAttribute('aria-busy'),'true');
        entry.paused=true;
        await page.setViewportSize({width,height});
        await page.locator('.turn-phone:modal').waitFor({state:'hidden'});
      }
      await page.waitForFunction(t=>{
        const d=document.querySelector('.duel');
        return d?.dataset.turn!==t && d?.getAttribute('aria-busy')==='false';
      },turn);
      entry.rounds.push({name,turn,after:await duel.innerText()});
      if(film) await page.waitForTimeout(380);
      else await shot('after-'+name);
    };
    const stop=film ? await recordTurns(page,out,id) : null;
    if(id==='swift'){
      await use('shelter');
      await use('pulse');
      if(await duel.getAttribute('data-result')==='choose')await use('resonance');
    }else await use('signature');
    if(stop)entry.video=await stop();
    entry.trace=await page.evaluate(()=>window.trace);
    entry.captures=await page.evaluate(()=>Object.keys(window.shots));
    for(const name of entry.captures){
      const png=await page.evaluate(name=>window.shots[name],name);
      await writeFile(join(out,id+'-'+name+'.png'),Buffer.from(png,'base64'));
    }
    console.log(id,entry.captures.join(','),entry.trace.length);
    assert.ok(entry.trace.length && entry.trace.every(t=>t.reduced===reduced&&t.vertices>0));
    if(film)assert.ok(entry.video.seconds>1);
    else if(id==='swift')assert.ok(['shelter-hit','pulse-cast','resonance-hit'].every(k=>entry.captures.includes(k)));
    else assert.ok(entry.captures.includes('signature-cast') && entry.captures.includes('signature-hit'));
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  await writeFile(join(out,'skills.json'),JSON.stringify(report,null,2));
  await browser.close();
}
