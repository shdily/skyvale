// Touch the public controls in a fresh landscape session. Keep a separate
// legacy save for the quest so the playtest profile never changes owners.
import {chromium} from 'playwright';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [base,out,widths='844,568,667,932',mode='both']=process.argv.slice(2);
const url=new URL(base);
assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
url.hash='/world';
const species=JSON.parse(await readFile('src/world/rpg/companionSpecies.json','utf8')).species;
const cutout = process.argv.includes('--cutout');
const report={cutout,errors:[],runs:[],passed:false};
const browser=await chromium.launch({channel:'chrome'});
await mkdir(out,{recursive:true});
try {
  for(const width of widths.split(',').map(Number))for(const duel of [false,true]){
    if(mode==='battle'&&!duel||mode==='travel'&&duel)continue;
    const height=({568:320,667:375,844:390,932:430,1024:768,740:360})[width];
    const viewport={width,height};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:width===844?3:2});
    page.setDefaultTimeout(6200);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,210));});
    const margin = cutout ? (width===932 ? 59 : 47) : 0;
    const insets = {left:margin,right:margin,top:0,bottom:cutout?21:0};
    if (cutout) {
      const session=await page.context().newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
    }
    const run={width,height,duel,insets,screens:[],checks:[]};
    report.runs.push(run);
    const el=s=>page.locator(s);
    const tap=s=>el(s).first().tap();
    const button=name=>page.getByRole('button',{name,exact:true});
    const capture=async(name,selector)=>{
      const id=width+'-'+name;
      await page.waitForTimeout(280);
      await page.screenshot({path:join(out,id+'.png')});
      run.screens.push(id);
      if(!selector)return;
      if (duel) {
        const clipped = await page.locator('.duel__status strong, .duel__forecast, .duel__team :is(b,small)')
          .evaluateAll(items=>items.filter(item=>{
            const parent=item.closest('.duel__status,button').getBoundingClientRect();
            const box=item.getBoundingClientRect();
            return box.right>parent.right+0.5 || box.left<parent.left-0.5 || item.scrollWidth>item.clientWidth+1;
          }).map(item=>item.innerText));
        assert.deepEqual(clipped,[],id+' battle text should fit the controls');
      }
      const controls=await page.evaluate(({s,area})=>[...document.querySelectorAll(s)].filter(a=>a.checkVisibility()&&getComputedStyle(a).visibility==='visible').map(a=>{
        const {x,y,width:w,height:h}=a.getBoundingClientRect();
        const probes=[[0,0],[-.28,0],[.28,0],[0,-.28],[0,.28]];
        const hits=probes.filter(([u,v])=>a.contains(document.elementFromPoint(x+w*(.5+u),y+h*(.5+v)))).length;
        return {name:a.ariaLabel||a.innerText||a.className,
          rect:[x,y,w,h].map(Math.round),hits,
          issue:w<43.9||h<43.9||x<area.left-.5||y<area.top-.5||x+w>innerWidth-area.right+.5||y+h>innerHeight-area.bottom+.5||hits<5};
      }),{s:selector,area:insets});
      assert.ok(controls.length,name);
      run.checks.push({id,controls});
      for(const c of controls.filter(c=>c.issue))console.log(id,c.name,c.rect,c.hits);
    };
    const field='.field-party button,.field-bearing,.adventure-controls button,.world__companion-actions button,'+
      '.room-tools button,.room-choice,.world__interact-prompt,.explore-tool,.world__travel-toggle';
    const actions='.duel__moves button,.duel__tools button,.duel__team button,.duel__outcome button';
    try{
      if(duel)await page.addInitScript(ids=>{
        if(localStorage.getItem('mtlab.game.v1'))return;
        localStorage.setItem('mtlab.game.v1',JSON.stringify({
          xp:500,cores:0,talkedNpcs:{'npc-turing':true},
          knowledge:{data:true,training:true,evaluation:true,regularization:true,finetuning:true,alignment:true,architecture:true},
          quizSolved:{'2.1':true,'2.2':true},defeatedEnemies:{'boss-entropy-overlord':true},
          companions:Object.fromEntries(ids.map((id,i)=>[id,i<6?2:1])),activeCompanion:'foundation',
          battleOrder:ids.slice(0,6),
        }));
      },Object.keys(species));
      url.searchParams.set('playtest',duel?'0':'1');
      await page.goto(url.href,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
      await el('.field-pet').first().waitFor();
      assert.equal(await el('.field-pet').count(),1);
      if(duel){
        await tap('.field-party__fold');
        assert.equal(await el('.field-pet').count(),6);
        const order=()=>el('.field-pet').evaluateAll(items=>items.map(b=>b.dataset.member));
        const saved=await order();
        await tap('.field-pet[data-member="moss"]');
        await el('.field-pet[data-member="moss"][aria-pressed=true]').waitFor();
        assert.equal(await el('.field-pet').count(),1);
        await tap('.field-party__fold');
        assert.deepEqual(await order(),saved);
        await tap('.field-party__fold');
        await tap('.world__travel-toggle');
        await tap('.explore-fold');
        await tap('.world__mission-bearing');
        await el('.world__mission').getByRole('button',{name:'快捷抵达'}).tap();
        await el('.duel').waitFor({timeout:18000});
        await el('.world__crossing').waitFor({state:'hidden'});
        await page.waitForTimeout(600);
        await capture('duel',actions);
        const turn=()=>el('.duel').getAttribute('data-turn');
        const health=()=>el('.duel__hp').evaluateAll(bars=>bars.map(b=>+b.getAttribute('aria-valuenow')));
        const hp=await health();
        assert.equal(await turn(),'1');
        assert.ok((await el('.duel__head').innerText()).includes(species[saved[0]].name));
        await button('推演').tap();
        await capture('plan',actions);
        assert.equal(await el('.duel__forecast').count(),4);
        await button('收起').tap();
        assert.equal(await turn(),'1');
        assert.deepEqual(await health(),hp);
        await button('换宠').tap();
        await capture('swap',actions);
        await el('.duel__team button').nth(1).tap();
        await el('.duel[data-turn="2"][aria-busy="false"]').waitFor();
        assert.ok((await el('.duel__head').innerText()).includes(species[saved[1]].name));
        await button('推演').tap();
        const attack=el('[data-skill="signature"]');
        const forecast=await attack.locator('.duel__forecast').innerText();
        const start=await health();
        await attack.tap();
        await el('.duel[data-turn="3"][aria-busy="false"]').waitFor();
        const end=await health();
        const changes=[end[0]-start[0],start[1]-end[1]];
        run.turn={forecast,changes};
        assert.equal(+forecast.match(/体力 ([-+]?\d+)/)[1],changes[0]);
        assert.equal(+forecast.match(/对手 −(\d+)/)[1],changes[1]);
        await capture('turn',actions);
        await button('撤离').tap();await capture('leave',actions);
        await button('继续战斗').tap();assert.equal(await turn(),'3');
        await button('撤离').tap();await button('撤离战斗').tap();
        await el('.duel').waitFor({state:'hidden'});
      }else{
        if (cutout) {
          const applied=await el('.field-party').evaluate(e=>parseFloat(getComputedStyle(e).left));
          assert.equal(applied,margin,'safe area emulation is inactive');
        }
        await capture('explore',field);
        // The hit tests above still require 44px controls. Only their artwork shrinks.
        for (const selector of ['.field-party__fold svg:not(.field-chevron)', '.chart-shortcut .voyage-icon', '.world__travel-toggle .voyage-icon']) {
          const box=await el(selector).boundingBox();
          assert.ok(box && Math.min(box.width,box.height)>=18 && Math.max(box.width,box.height)<=32,selector+' should be compact and visible');
        }
        const opacity=await el('[data-panels=folded] .world__pilot-deck').evaluate(node=>Number(getComputedStyle(node).opacity));
        assert.ok(opacity>=.65 && opacity<1,'folded status should be translucent but readable');
        const checkLeft = async () => {
          const party = await el('.field-party').boundingBox();
          const stick = await el('.adventure-controls__stick').boundingBox();
          assert.ok(party.x <= stick.x + 1 && party.y + party.height <= stick.y, 'party must clear the joystick');
          const opaque=await el('.field-party,.field-party button').evaluateAll(nodes=>nodes.filter(node=>{
            const css=getComputedStyle(node);
            return css.backgroundImage!=='none' || css.backgroundColor!=='rgba(0, 0, 0, 0)' || css.boxShadow!=='none';
          }).map(node=>node.className));
          assert.deepEqual(opaque,[],'party and buttons should not have backplates');
          // The portrait itself used to paint a rounded tile even with clear button CSS.
          const faces=await el('.party-medallion').evaluateAll(items=>items.map(canvas=>{
            const {width:w,height:h}=canvas;
            const pixels=canvas.getContext('2d').getImageData(0,0,w,h).data;
            const alpha=(x,y)=>pixels[4*(Math.floor(y*h)*w+Math.floor(x*w))+3];
            let ink=0;
            for(let i=3;i<pixels.length;i+=4)if(pixels[i]>128)ink++;
            const coverage=ink/(w*h);
            return coverage>.1 && coverage<.6 && [.08,.92].every(x=>[.08,.92].every(y=>alpha(x,y)<8));
          }));
          assert.equal(faces.length,await el('.field-pet').count());
          assert.ok(faces.every(Boolean),'portraits should be visible with transparent corners');
        };
        await checkLeft();
        assert.ok(await el('.chart-shortcut').isVisible());
        for (const selector of ['.field-bearing', '.world__pilot-deck', '.world__hud-actions']) {
          const clear = await el(selector).evaluate(node=>{
            const css=getComputedStyle(node);
            return css.backgroundImage==='none' && css.backgroundColor==='rgba(0, 0, 0, 0)' && css.backdropFilter==='none';
          });
          assert.ok(clear,selector+' should be transparent');
        }
        assert.equal(await el('.field-party__fold .companion-portrait').count(),0);
        await tap('.field-party__fold');
        await capture('unfold',field);
        await checkLeft();
        assert.equal(await el('.field-pet').count(),6);
        await tap('.field-party__fold');
        await capture('fold',field);
        assert.equal(await el('.field-pet').count(),1);
        await tap('.field-party__fold');
        const reserve=el('.field-pet[aria-pressed=false]').first();
        const pick=await reserve.getAttribute('data-member');
        await reserve.tap();
        await el('.field-pet[data-member="'+pick+'"][aria-pressed=true]').waitFor();
        await capture('travel',field);
        if (await el('.field-pet').count() === 1) {
          await tap('.field-party__fold');
        }
        await tap('.field-pet[aria-pressed=true]');
        await el('.companion-roster').waitFor();
        const album='.album-tabs button,.album-actions button,.party-toggle,.dialog__head button';
        await capture('roster',album);
        assert.ok(await el('.album-roll button').evaluateAll(a=>a.every(b=>b.scrollWidth<=b.clientWidth+1)));
        assert.equal(await el('.album-roll button').count(),Object.keys(species).length);
        assert.equal(await el('.album-title h3').innerText(),species[pick].name);
        await tap('.album-roll [data-pet="foundation"]');
        assert.match(await el('.album-page').innerText(),/满体力约 \d+ 秒/);
        await button('招式').tap();
        await capture('moves',album);
        assert.match(await el('.album-detail').innerText(),/风羽回旋/);
        const partnerList=width===844 ? Object.keys(species) : ['mirror','shale','astral-echo'];
        run.album=[];
        for(const id of partnerList){
          const target=el('.album-roll [data-pet="'+id+'"]');
          await target.scrollIntoViewIfNeeded();
          await target.tap();
          const title=await el('.album-title h3').innerText();
          assert.equal(title,species[id].name);
          const moves=await el('.album-detail p').allInnerTexts();
          assert.equal(moves.length,4);
          const fit=await el('.album-page').evaluate(node=>[...node.querySelectorAll('p,button,h3,.album-detail,.album-actions')].every(b=>b.clientWidth>0 && b.scrollWidth<=b.clientWidth+2));
          assert.ok(fit,id+' detail clipped');
          run.album.push({id,title,moves});
        }
        await button('同行').tap();
        await capture('last',album);
        const box=await el('.album-figure').boundingBox();
        const touch=await page.context().newCDPSession(page);
        for(let i=0;i<=6;i++){
          const point={x:box.x+box.width*(.8-.1*i),y:box.y+box.height*.5,id:1};
          await touch.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[point]});
        }
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await touch.detach();
        await el('.album-roll [data-pet="foundation"][aria-pressed=true]').waitFor();
        assert.equal(await el('.album-title h3').innerText(),species.foundation.name);
        await page.keyboard.press('Escape');
        await el('.companion-roster').waitFor({state:'hidden'});
        await tap('.world__travel-toggle');await capture('menu','.world__hud-actions button');
        assert.ok(await el('.world__log-toggle').isVisible());
        await tap('.city-shortcut');
        await el('.city-map').waitFor();
        await page.keyboard.press('Escape');
        await el('.city-map').waitFor({state:'hidden'});
        await tap('.world__travel-toggle');
        await tap('.world__log-toggle');
        await el('.travel-chart canvas[data-painted=true]').waitFor();
        await button('关闭旅图').tap();
        await tap('.chart-shortcut');
        await el('.travel-chart__tools').getByText('遗迹',{exact:true}).tap();
        const ruins=el('.travel-chart__pin[data-kind=ruin] > span');
        assert.equal(await ruins.count(),21);
        const label=ruins.nth(4);
        await label.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
        await label.tap();
        await el('.travel-chart__tools').getByText('遗迹',{exact:true}).tap();
        assert.equal(await el('.travel-chart__destination strong').innerText(),await label.innerText());
        await button('收起地点详情').tap();
        await el('.travel-chart__destination').waitFor({state:'detached'});
        await button('关闭旅图').tap();
        await tap('.world__travel-toggle');
        const skies=el('#world-weather-actions .world__weather-pill');
        assert.deepEqual(await skies.allTextContents(),['晴空','黑夜']);
        assert.ok(await el('.sky-clock__district').innerText());
        const original=await skies.evaluateAll(list=>list.findIndex(k=>k.ariaPressed==='true'));
        assert.ok(original>=0);
        for(const step of [1,2]){
          const i=(original+step)%2;
          await skies.nth(i).tap();
          await el('.world__travel-toggle[aria-expanded=false]').waitFor();
          assert.equal(await skies.nth(i).getAttribute('aria-pressed'),'true');
          await tap('.world__travel-toggle');
        }
        await page.touchscreen.tap(Math.floor(width*.25),Math.floor(height/2));
        await el('.world__travel-toggle[aria-expanded=false]').waitFor();
        await tap('.field-bearing');
        await el('.travel-chart canvas[data-painted=true]').waitFor();
        await capture('chart','.travel-chart__tools button,.travel-chart__actions button,.world__log-switch button');
        await el('.travel-chart__tools').getByText('远行',{exact:true}).tap();
        const pin=el('[data-site="mirror-illusion"]');
        await pin.scrollIntoViewIfNeeded();await pin.tap();
        await tap('.travel-chart__warp');
        await el('.world__interact-prompt').filter({hasText:'月镜水廊'}).waitFor();
        await capture('door',field);
        await tap('.world__interact-prompt');
        await el('.room-guide[data-place="mirror-illusion"]').waitFor({timeout:10000});
        await page.waitForTimeout(750);await capture('mirror',field);
        await tap('.room-choice');await capture('modes','.room-modes__panel button,.room-choice');
        await tap('.room-modes__panel button');await tap('.room-nav');
        await capture('navigation','.world__hud-actions button,.room-tools button');
        await tap('.room-nav');await button('返回群岛').tap();
        await page.waitForFunction(()=>window.__worldPerf.sanctuaryId===null);
        await capture('back',field);
      }
      run.passed=true;
    }catch(e){
      await page.screenshot({path:join(out,width+(duel?'-battle':'-travel')+'-error.png')}).catch(()=>{});
      report.errors.push(width+' '+duel+' '+e.message.slice(0,450));
      console.log(report.errors.at(-1));
    }finally{
      await page.close();
      await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
    }
  }
  assert.deepEqual(report.errors,[]);
  assert.ok(report.runs.length);
  assert.ok(report.runs.every(r=>r.passed&&r.checks.every(s=>s.controls.every(c=>!c.issue))));
  report.passed=true;
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
