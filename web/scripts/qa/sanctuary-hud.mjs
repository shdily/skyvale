// UI smoke test only. Play through the actual doors in sanctuary-traversal.mjs.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, out, save] = process.argv.slice(2);
assert.ok(url && out && save, 'sanctuary-hud.mjs URL DIR STORAGE_STATE');
const storageState = JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin = new URL(url).origin;
const rooms = JSON.parse(await readFile('src/world/rpg/sanctuaryContent.json','utf8'));
await mkdir(out, { recursive: true });
const report = { shots:[], errors:[], failures:[] };
const browser = await chromium.launch({ channel:'chrome' });
try {
  for (const mobile of [true,false]) {
    const page = await browser.newPage({ isMobile:mobile,hasTouch:mobile,storageState,
      viewport: mobile ? {width:844,height:390} : {width:1920,height:1080} });
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    const use = async button=>mobile ? button.tap() : button.click();
    const guide = page.getByRole('region',{name:'秘境原位状态'});
    const choice = guide.locator('.room-choice');
    const travel = guide.getByRole('button',{name:'旅行操作'});
    async function shot(name) {
      await page.waitForTimeout(320);
      const result = await page.evaluate(()=>{
        const faults=[], zones={};
        const portrait=matchMedia('(pointer: coarse) and (orientation: portrait) and (max-width:700px)').matches;
        const curtain=document.querySelector('dialog.turn-phone:modal');
        // A rotated phone intentionally pauses the world and moves all input
        // to a modal until landscape returns. Check the active surface and
        // prove that it really blocks the controls behind it.
        if(portrait) {
          if(!curtain || !curtain.querySelector('h1')?.innerText.includes('横屏'))
            return {zones,faults:['missing landscape instructions']};
          const boxes=[...curtain.querySelectorAll('button,h1,small,p')];
          let active=0;
          for(const el of boxes) {
            const r=el.getBoundingClientRect();
            if(!r.width || !r.height)continue;
            if(r.left<-.1 || r.right>innerWidth+.1 || r.top<-.1 || r.bottom>innerHeight+.1)
              faults.push('offscreen '+el.innerText);
            if(el.matches('button')) {
              active++;
              if(r.width<43.95 || r.height<43.95)faults.push('size '+el.innerText);
              if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))faults.push('covered '+el.innerText);
            }
          }
          for(const el of document.querySelectorAll('.room-guide button,.adventure-controls button,.world__companion-ability')) {
            const r=el.getBoundingClientRect();
            if(r.width && r.height && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
              faults.push('input escaped portrait guard');
          }
          if(document.fullscreenEnabled && !document.fullscreenElement && !active)faults.push('no fullscreen action');
          zones.portrait=[innerWidth,innerHeight,active];
          return {zones,faults};
        }
        if(curtain)faults.push('orientation guard still open');
        const controls = '.room-guide button,.world__target-bar button,.world__hud-actions button,.world__companion-ability,.world__interact-prompt,.adventure-controls__actions button';
        for(const el of document.querySelectorAll(controls)){
          const r=el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const label=el.getAttribute('aria-label') || el.innerText || el.title;
          if (r.left<-.1 || r.right>innerWidth+.1 || r.bottom>innerHeight+.1 || r.top<-.1) faults.push('offscreen '+label);
          if (r.width<43.95 || r.height<43.95) faults.push('size '+label+' '+r.width+' × '+r.height);
          if (!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) faults.push('covered '+label);
        }
        for(const selector of ['.room-ledger','.room-kit','.world__pilot-deck','.world__companion-actions','.world__target-bar']){
          const el=document.querySelector(selector);
          if (!el) continue;
          const r=el.getBoundingClientRect();
          zones[selector]=[r.x,r.y,r.width,r.height].map(Math.round);
          if(el.scrollWidth>el.clientWidth+1)faults.push('overflow '+selector);
        }
        if(document.querySelector('.world__interact-prompt[data-return]') && matchMedia('(pointer:coarse)').matches &&
           !document.querySelector('.adventure-controls__dodge')?.getClientRects().length)faults.push('dodge hidden at exit');
        const partner=zones['.world__companion-actions'];
        // In the 844x390 touch traversal the right pad reaches x=690 in the
        // grotto. Leave its rim and a finger's width of stone in view.
        if (partner && innerWidth===844 && innerHeight===390 && partner[0]<708)
          faults.push('companion obscures right floor switch');
        const rects = [...document.querySelectorAll('.world__companion-actions,.room-extra .btn,.room-tools,.room-ledger,.world__interact-prompt,.world__pilot-deck,.world__target-bar,.adventure-controls__actions,.adventure-controls__stick,.toast')].map(el=>[el.className,el.getBoundingClientRect()]).filter(([,r])=>r.width&&r.height);
        for(const [i,[name,r]] of rects.entries()) {
          for(const [other,p] of rects.slice(i+1)){
            if(Math.min(p.right,r.right)-Math.max(p.left,r.left)>1 && Math.min(p.bottom,r.bottom)-Math.max(p.top,r.top)>1) faults.push(name+' overlaps '+other);
          }
        }
        if(document.querySelector('.world__main-objective')) faults.push('overworld tracker still visible');
        return {zones,faults};
      });
      report.shots.push({name,...result});
      if(result.faults.length) report.failures.push([name,result.faults]);
      await page.screenshot({path:join(out,name+'.png')});
    }
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:100000});
    for(const room of rooms){
      const id=room.id;
      await page.evaluate(id=>window.__worldEnterSanctuary(id,true),id);
      await guide.waitFor();
      const canvas=await page.locator('.world__canvas canvas').first().elementHandle();
      const sizes=mobile?[[844,390],[667,375],[390,844],[320,640]]:[[1920,1080]];
      for(const [width,height] of sizes){
        await page.setViewportSize({width,height});
        await shot(id+'-'+width);
      }
      const w=mobile?844:1920;
      await page.setViewportSize({width:w,height:mobile?390:1080});
      if(mobile) {
        await shot(id+'-'+w+'-resumed');
        assert.ok(await canvas.evaluate(el=>el.isConnected && el===document.querySelector('.world__canvas canvas')));
        assert.equal(await page.evaluate(()=>window.__worldPerf.sanctuaryId),id);
      }
      await canvas.dispose();
      await use(choice);
      await guide.locator('.room-modes__panel').waitFor();
      await page.screenshot({path:join(out,id+'-'+w+'-choose.png')});
      await page.keyboard.press('Escape');
      await guide.locator('.room-modes__panel').waitFor({state:'hidden'});
      for (const index of [1,2,0]) {
        await use(choice);
        await use(guide.locator('.room-modes__panel').getByRole('button',{name:room.knowledgeModes[index],exact:true}));
        await page.waitForFunction(i=>window.__worldPerf.sanctuaryMode===i,index);
      }
      const arenaZ = {'dawn-cavern':-40,'waterfall-grotto':-38,'mirror-illusion':-40,'tide-echo-ruins':-44}[id];
      await page.evaluate(z=>window.__worldPlacePlayer(0,z,0),arenaZ);
      await page.locator('.world__target-bar').waitFor();
      await shot(id+'-'+w+'-arena');
      if(mobile) {
        await page.setViewportSize({width:667,height:375});
        await shot(id+'-667-arena');
        await page.setViewportSize({width:390,height:844});
        await shot(id+'-390-arena');
        await page.setViewportSize({width:844,height:390});
      }
      await use(travel);
      const theme=page.getByRole('button',{name:'切换界面主题'});
      await theme.waitFor();
      await page.screenshot({path:join(out,id+'-'+w+'-nav.png')});
      await use(theme);
      await theme.waitFor({state:'hidden'});
      await use(guide.getByRole('button',{name:'入口重试'}));
      await shot(id+'-'+w+'-retry');
      await use(guide.getByRole('button',{name:'返回群岛'}));
      await guide.waitFor({state:'hidden'});
      console.log(id,w,'ok');
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.failures,[]);
} catch (e) {
  report.failure=String(e);
  console.log(report.failure.slice(0,480));
  process.exitCode=1;
} finally {
  await writeFile(join(out,'hud.json'),JSON.stringify(report,null,2));
  await browser.close();
}
