// Exercise the production hash router and controls in a throwaway browser profile.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [base, out, mode = 'courses', sizes = '390,844,1280'] = process.argv.slice(2);
const origin = new URL(base);
assert.ok(['127.0.0.1','localhost'].includes(origin.hostname));
const players = ['1.1','1.3','2.1','2.2'];
const courses = [5,7,9].flatMap((n,i) => Array.from({length:n}, (_,j) => (i+1)+'.'+(j+1)))
  .concat('metrics','continual-learning','moe-frontier','pretraining-alignment','rlhf','retrieval-augmentation','distributed-training');
const report = {base,mode,views:[],errors:[],blocked:[]};
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const width of sizes.split(',').map(Number)) {
    const mobile = width < 980;
    const viewport = {width,height:width===844 ? 390 : width===390 ? 844 : 800};
    const page = await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',
      reducedMotion:mobile?'reduce':'no-preference',deviceScaleFactor:1});
    page.setDefaultTimeout(5000);
    if(mode==='players') {
      await page.addInitScript(()=>{
        window.__THREE_DEVTOOLS__=new EventTarget();
        window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
          if(!r.isWebGLRenderer)return;
          const render=r.render;
          r.render=function(scene,camera){
            const result=render.call(this,scene,camera);
            if(this.getRenderTarget() || !scene.isScene || !scene.children.length)return result;
            const last=window.studyFrame;
            if(last?.canvas===this.domElement && last.scene===scene)return result;
            let paints=0,models=0;
            scene.traverse(o=>{
              if(!o.isMesh)return;
              models++;
              for(const m of [o.material].flat())if(m?.isMeshStandardMaterial||m?.isMeshPhysicalMaterial)paints++;
            });
            if(models>0)window.studyFrame={canvas:this.domElement,scene,models,paints,environment:!!scene.environment};
            return result;
          };
        });
      });
    }
    await page.route('**/*',route=>{
      const r = route.request();
      if (['HEAD','GET'].includes(r.method()) && new URL(r.url()).origin===origin.origin) return route.continue();
      report.blocked.push([r.method(),r.url().slice(0,120)]);
      return route.abort();
    });
    page.on('pageerror',e=>report.errors.push([page.url(),e.message]));
    page.on('console',e=>{if(e.type()==='error') report.errors.push([page.url(),e.text().slice(0,180)]);});
    for (const chapter of mode==='courses'?courses.filter(id=>!players.includes(id)):players) {
      const id = chapter+'-'+width;
      const view = {id};
      report.views.push(view);
      const capture = async suffix=>page.screenshot({path:join(out,id+suffix+'.png'),animations:'disabled'});
      try {
        await page.goto(base+'#/chapter/'+chapter,{waitUntil:'domcontentloaded',timeout:20000});
        await page.waitForSelector('#root > *');
        await page.waitForTimeout(500);
        if(players.includes(chapter)) {
          const clock = page.locator('.timeline-panel__range');
          await clock.waitFor({state:'attached'});
          const pause = page.locator('.transport__play[aria-label="暂停"]');
          if(await pause.isVisible()) await pause.click();
          if(chapter==='1.3') {
            await page.waitForTimeout(550);
            if(await pause.isVisible()) await pause.click();
          }
          if(mode==='players'){
            await page.waitForFunction(()=>window.studyFrame?.canvas.isConnected,null,{timeout:16000});
            view.rendered=await page.evaluate(()=>{
              const {models,paints,environment}=window.studyFrame;
              return {models,paints,environment};
            });
            assert.equal(view.rendered.paints,0);
            assert.equal(view.rendered.environment,false);
          }
          await capture('');
          const toggle = page.locator('.rail-toggle');
          view.railToggle = await toggle.isVisible();
          view.jump = await page.locator('.timeline-panel__jump').isVisible();
          if(mobile) {
            assert.ok(view.railToggle,'missing chapter rail opener');
            await toggle.click();
            await capture('-info');
            const close = page.locator('.rail-dismiss');
            assert.ok(await close.isVisible(),'missing rail close');
            await close.click();
            await page.locator('.rail').waitFor({state:'hidden'});
            if(chapter!=='1.3') await toggle.click();
          }
          const demo=page.locator(chapter==='1.3'?'.stage-head__tools button':'.rail button').filter({hasText:'演示模式'}).first();
          await demo.click();
          const bar=page.locator('.demo-bar');
          await bar.waitFor();
          await capture('-demo');
          const start = Number(await clock.inputValue());
          await bar.getByRole('button',{name:'后退一秒'}).waitFor();
          await bar.getByRole('button',{name:'前进一秒'}).click();
          await page.waitForFunction(t=>Number(document.querySelector('.timeline-panel__range').value)>t,start);
          view.advanced = Number(await clock.inputValue());
          await bar.getByRole('button',{name:'后退一秒'}).click();
          assert.ok(Math.abs(Number(await clock.inputValue())-start)<0.2);
          await bar.getByRole('button',{name:'退出演示'}).click();
          await bar.waitFor({state:'hidden'});
          view.returned = await page.locator('.transport__play').isVisible();
          assert.ok(view.returned);
        } else {
          await capture('');
          Object.assign(view,await page.evaluate(()=>{
            const body=document.querySelector('#root');
            const visible=el=>el.getClientRects().length>0 && el.checkVisibility();
            const controls=[...body.querySelectorAll('button,a[href],input,select,textarea')].filter(el=>!el.closest('.topbar') && visible(el));
            const last=controls.at(-1);
            last?.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
            const r=last?.getBoundingClientRect();
            const hit=r && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            return {heading:body.querySelector('h1,h2')?.textContent,controls:controls.length,
              overflow:document.documentElement.scrollWidth-innerWidth,
              last:last?.textContent?.trim().slice(0,55),visible:!!last && !!hit && last.contains(hit),
              bottom:r && Math.round(r.bottom)};
          }));
          await capture('-end');
          assert.ok(view.heading && view.visible && !view.overflow,'check title and final action');
        }
      } catch(e) {
        view.failed=String(e).slice(0,210);
        await capture('-problem').catch(()=>{});
      }
      console.log(id,view.failed??'ok',view.bottom??'');
      await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
    }
    await page.close();
  }
} finally {
  await browser.close();
}
if(report.errors.length || report.views.some(v=>v.failed)) process.exitCode=1;
