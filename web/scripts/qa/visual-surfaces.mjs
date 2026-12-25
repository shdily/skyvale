import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [base,dir,scope='pages',requested] = process.argv.slice(2);
const origin = new URL(base);
if (!['127.0.0.1','localhost'].includes(origin.hostname)) throw Error('QA uses a local build');
const pages = scope==='chapter'?{chapter:'chapter/1.3'}:scope==='lab'?{lab:'lab'}:{home:'', atlas:'atlas', start:'start', reader:'atlas/1.3', first:'first', chapter:'chapter/1.3',
  lab:'lab', pipeline:'pipeline', code:'code', missing:'unlisted-page'};
const world = scope==='world';
const browser = await chromium.launch({channel:'chrome',args:world?[]:['--disable-gpu','--enable-unsafe-swiftshader']});
await mkdir(dir,{recursive:true});
const report = {base,scope,views:[],events:[],errors:[],blocked:[],probes:[]};
try {
 for (const width of (requested ? requested.split(',').map(Number) : [390,1280])) {
  const mobile=width<950, height=width===844?390:width===390?844:800;
  const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,
    reducedMotion:mobile?'reduce':'no-preference',colorScheme:'dark',serviceWorkers:'block'});
  await page.route('**/*',route=>{
    const req=route.request();
    if (['GET','HEAD'].includes(req.method()) && new URL(req.url()).origin===origin.origin) return route.continue();
    report.blocked.push(req.method()+' '+req.url().slice(0,140));
    return route.abort();
  });
  await page.addInitScript(()=>{
    window.qaPress=[];
    new PerformanceObserver(list=>list.getEntries().forEach(e=>{
      if(e.interactionId) window.qaPress.push([e.name,Math.round(e.duration),e.target?.className?.toString()?.slice(0,65)]);
    })).observe({type:'event',durationThreshold:16,buffered:true});
  });
  page.on('pageerror',e=>report.errors.push([page.url(),e.message]));
  page.on('console',e=>{if(e.type()==='error')report.errors.push([page.url(),e.text().slice(0,180)]);});
  const cdp=await page.context().newCDPSession(page);
  async function capture(name) {
    const id=name+'-'+width;
    await page.waitForTimeout(350);
    const data=await page.evaluate(()=>{
      const small=[],clip=[];
      for(const e of document.querySelectorAll('button,a[href],input,select,[role=button]')) {
        const r=e.getBoundingClientRect();
        if(!r.width||!r.height||!e.checkVisibility()||e.closest('[aria-hidden=true]')) continue;
        const label=e.getAttribute('aria-label')||e.textContent.trim().slice(0,22);
        if(Math.min(r.width,r.height)<24) small.push([label,Math.round(r.width),Math.round(r.height)]);
        if((r.left<-1||r.right>innerWidth+1)&&r.bottom>0&&r.top<innerHeight)clip.push(label);
      }
      return {overflow:document.documentElement.scrollWidth-innerWidth,small,clip,theme:document.documentElement.dataset.theme,
        focus:document.activeElement?.className?.toString(),heading:document.querySelector('h1,h2')?.textContent};
    });
    report.views.push({id,...data});
    await page.screenshot({path:join(dir,id+'.png'),animations:'disabled',timeout:15000});
    const tree=await cdp.send('Accessibility.getFullAXTree');
    await writeFile(join(dir,id+'.ax.json'),JSON.stringify(tree));
    console.log(id,data.overflow,data.small.length,data.clip.length);
  }
  async function events(name){
    await page.waitForTimeout(150);
    report.events.push({name,width,measurements:await page.evaluate(()=>window.qaPress.splice(0))});
  }
  for (const [name,path] of Object.entries(world?{world:'world'}:pages)) {
    await page.goto(base+'#/'+path,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#root > *',{timeout:18000});
    if(world) {
      await capture('loading');
      await page.waitForFunction(()=>window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
    }
    await page.waitForTimeout(world?2100:680);
    await capture(name);
    if(name==='home'){
      await page.keyboard.press('Tab');
      await capture('tab');
      const trigger=page.getByRole('button',{name:'显示设置'});
      if(await trigger.isVisible()) {
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
        await trigger.focus();
        await page.keyboard.press('Enter');
        await capture('settings');
        await page.getByRole('button',{name:'浅色',exact:true}).click();
        await page.getByRole('button',{name:'纯色',exact:true}).click();
        await capture('settings-light');
        await page.getByRole('button',{name:'深色',exact:true}).click();
        await page.getByRole('button',{name:'自动',exact:true}).click();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        report.probes.push({width,name:'settings',restored:await trigger.evaluate(e=>e===document.activeElement)});
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
        await events('settings');
      }
    }
    if(name==='chapter') {
      const open=page.locator('.dock__quick [aria-haspopup]');
      if(await open.isVisible()){
        await open.click({timeout:3500});
        const modal=page.getByRole('dialog',{name:'实验参数'});
        await modal.waitFor({timeout:4500});
        await modal.locator('.dock__gear').nth(2).click();
        await modal.getByRole('button',{name:'多盆地',exact:true}).click();
        await capture('parameters');
        report.probes.push({width,name:'parameters',gear:await modal.locator('.dock__gear.is-active').allTextContents(),
          selection:await modal.locator('[aria-pressed=true]').allTextContents()});
        await page.keyboard.press('Escape');
        await modal.waitFor({state:'hidden',timeout:3000});
        report.probes.push({width,name:'params',restored:await open.evaluate(e=>e===document.activeElement)});
        const jump=page.locator('.timeline-panel__jump');
        await jump.click({timeout:6000});
        const list=page.getByRole('dialog',{name:'播放与定位'});
        const speed=list.getByRole('button',{name:'2×',exact:true});
        await speed.click({timeout:6000});
        assert.equal(await speed.getAttribute('aria-pressed'),'true');
        await capture('timeline');
        await list.locator('.cue-list > button').filter({hasText:'0:20'}).first().click({timeout:5500});
        await list.waitFor({state:'hidden',timeout:4000});
        await capture('jumped');
        console.log('seek',await page.locator('.timeline-panel__range').inputValue(),await page.locator('.subtitle-card__text').allTextContents());
        assert.equal(Number(await page.locator('.timeline-panel__range').inputValue()),20);
        assert.match(await page.locator('.subtitle-card__text').innerText(),/步子太大/);
        report.probes.push({width,name:'jump',restored:await jump.evaluate(e=>e===document.activeElement),
          playhead:await page.locator('.timeline-panel__range').inputValue()});
        await page.locator('.dock__steps [aria-label="下一步"]').click({timeout:4000});
        assert.ok(Number(await page.locator('.timeline-panel__range').inputValue())>20);
        await page.locator('.dock__steps [aria-label="上一步"]').click({timeout:4000});
        assert.equal(Number(await page.locator('.timeline-panel__range').inputValue()),20);
        const rail=page.locator('.rail-toggle');
        if(await rail.isVisible()){
          await rail.click();
          await page.locator('.rail').waitFor({timeout:4000});
          await capture('chapter-index');
          await page.keyboard.press('Escape');
          await page.locator('.rail').waitFor({state:'hidden',timeout:4000});
          report.probes.push({width,name:'rail',restored:await rail.evaluate(e=>e===document.activeElement)});
        }
        await events('chapter');
      }
    }
    if(name==='lab'){
      const tabs=page.locator('.lab__tabs [role=tab]');
      const active=async j=>{
        await page.waitForFunction(index=>document.querySelectorAll('.lab__tabs [role=tab]')[index]?.ariaSelected==='true',j,{timeout:5000});
        return true;
      };
      assert.equal(await tabs.count(),7);
      for(let j=1;j<7;j++){
        await tabs.nth(j).click({timeout:6000});
        await capture('lab-'+j);
        assert.ok(await active(j), 'lab tab '+j);
      }
      const legacy={d:'spiral',n:.17,l:.075,h:[4,7]};
      const checkConfig=async()=>{
        await page.locator('.xt__canvas').waitFor({timeout:6000});
        await page.waitForFunction(()=>location.hash.startsWith('#/lab?tab=transparent&exp='),null,{timeout:5000});
        const state=JSON.parse(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('exp'));
        for(const k of Object.keys(legacy)) assert.deepEqual(state[k],legacy[k]);
        assert.ok(await active(2));
      };
      await page.goto(base+'#exp='+encodeURIComponent(JSON.stringify(legacy)));
      await checkConfig();
      await page.reload();
      await checkConfig();
      await tabs.nth(5).click();
      await page.waitForURL('**/#/lab?tab=bpe');
      assert.ok(await active(5));
      await page.goBack();
      await checkConfig();
      await page.goto(base+'#/lab?tab=transparent&exp=%7Bbad');
      await page.waitForFunction(()=>location.hash.includes('%22circle%22'),null,{timeout:5000});
      assert.ok(await active(2));
      report.probes.push({width,name:'lab',tabs:7,legacy:true,reload:true,back:true,badValue:true});
      await events('lab');
    }
    if(world) {
      for(const [key,text] of Object.entries({forge:'行装工坊',roster:'伙伴 (',map:'旅图 ('})) {
        const trigger=page.getByRole('button',{name:text}).first();
        if(!await trigger.isVisible()){report.probes.push({width,name:key,missing:text});continue;}
        await trigger.focus();
        await trigger.click({timeout:3500});
        await capture(key);
        await page.keyboard.press('Tab');
        if(key==='forge')await capture('forge-focus');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        report.probes.push({width,name:key,restored:await trigger.evaluate(e=>e===document.activeElement),
          focus:await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,145))});
        await events(key);
      }
      await page.getByRole('button',{name:'切换界面主题'}).click();
      await capture('world-light');
      await page.getByRole('button',{name:'行装工坊',exact:true}).first().click();
      await capture('forge-light');
      await page.keyboard.press('Escape');
      await events('light');
    }
  }
  await page.close();
 }
} finally {
 await writeFile(join(dir,scope+'.json'),JSON.stringify(report,null,2));
 await browser.close();
}
