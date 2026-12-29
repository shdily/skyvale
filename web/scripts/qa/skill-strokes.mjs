// Observe submitted HDR geometry during real-time combat. No forced poses or image readback.
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {recordTurns} from './record-turns.mjs';
import { actionDecision, actionPanel, chargeResonance, playAction, readAction } from './action-campaign.mjs';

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
    await page.addInitScript(id=>{
      localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        companions:{seedbell:1,shale:1,swift:1,echo:1,foundation:1},activeCompanion:id,
      }));
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.trace=[];
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        let pending,previous,submitted;
        r.render=function(scene,camera){
          const rt=r.getRenderTarget();
          const result=render.apply(this,arguments);
          const s=window.__worldPerf?.actionState;
          if(!s)return result;
          if(rt && camera.isPerspectiveCamera && rt.depthTexture && rt.texture.type===1016 &&
              rt.width===this.domElement.width && rt.height===this.domElement.height){
            const group=scene.getObjectByName('action-effects');
            if(!group)return result;
            const count=name=>{
              const mesh=group.getObjectByName(name);
              return group.visible && mesh?.visible ? mesh.geometry.drawRange.count : 0;
            };
            const fields=count('action-fields'),facets=count('action-facets');
            const p=s.player,pet=p.team[p.active];
            if(p.cast)pending={id:p.cast.move.id,actor:pet.id,damage:s.damage,shield:pet.shield};
            // A very short guard can complete in one frame. Observe its actual
            // cooldown transition as well as the shield increase in this case.
            else if(previous?.actor===pet.id && pet.cooldowns[2]>previous.guard){
              pending={id:'shelter',actor:pet.id,damage:s.damage,shield:previous.shield};
            }
            const hit=pending && pending.actor===pet.id && !p.cast &&
              (pending.id==='shelter'?pet.shield>pending.shield:s.damage>pending.damage);
            const phase=p.cast?'cast':hit?'hit':p.dodge?'dodge':'';
            const move=p.cast?.move.id??(hit?pending.id:phase);
            previous={actor:pet.id,guard:pet.cooldowns[2],shield:pet.shield};
            submitted=phase && fields+facets>0 ? {
              time:s.time,actor:pet.id,phase,move,damage:s.damage,shield:pet.shield,
              hp:[pet.hp,s.foe.team[s.foe.active].hp],fields,facets,
              reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
            } : null;
            if(hit || p.dodge)pending=null;
          }else if(!rt && submitted && scene.children[0]?.material?.uniforms?.tDrawn){
            window.trace.push(submitted);
            submitted=null;
          }
          return result;
        };
      });
    },id);
    const press=b=>touch?b.tap():b.click();
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:80000});
    await page.locator('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
    const world=page.locator('.world[data-game-mode=adventure]');
    if(await world.getAttribute('data-panels')==='folded'){
      const menu=page.locator('.world__travel-toggle').first();
      const expand=world.getByRole('button',{name:'展开侧栏',exact:true});
      if(!await expand.isVisible() && await menu.isVisible())await press(menu);
      if(await expand.isVisible())await press(expand);
      else await press(world.getByRole('button',{name:'展开旅途详情',exact:true}));
      if(await menu.isVisible() && await menu.getAttribute('aria-expanded')==='true')await press(menu);
    }
    const bearing=page.locator('.world__mission-bearing');
    await bearing.waitFor();
    if(await bearing.getAttribute('aria-expanded')==='false')await press(bearing);
    await press(page.locator('#mission-actions').getByRole('button',{name:'快捷抵达',exact:true}));
    const duel=page.locator(actionPanel);
    const entry={id,width,height,reduced};
    report.battles.push(entry);
    const still={direction:{x:0,z:0}};
    let stop,evaded=false,guarded=false,pulsed=false,charging=false,released=false,baseline;
    entry.result=await playAction(page,{
      enemyId:'mob-noise-slime',touch,
      async onLive(s){
        assert.equal(s.activeId,id);
        entry.opening=await duel.innerText();
        entry.buttons=await duel.locator('button:visible').evaluateAll(items=>items.map(b=>{
          const r=b.getBoundingClientRect();
          return {name:b.innerText,height:r.height,width:r.width,
            fits:r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&b.scrollWidth<=b.clientWidth+1};
        }));
        assert.ok(entry.buttons.length>=8 && entry.buttons.every(b=>b.fits&&(!touch||b.height>=44)),id+' clipped skill');
        if(film)stop=await recordTurns(page,out,id);
        else if(id==='swift'){
          await press(duel.locator('[data-action=skill][data-index="2"]'));
          await page.waitForFunction(()=>{
            const p=window.__worldPerf.actionState.player;
            return p.team[p.active].shield>0;
          });
          guarded=true;
          await page.setViewportSize({width:390,height:844});
          await page.locator('.turn-phone:modal').waitFor();
          const before=await readAction(page);
          await page.waitForTimeout(1700);
          const after=await readAction(page);
          assert.equal(after.time,before.time);
          assert.deepEqual(after.player,before.player);
          assert.deepEqual(after.foe,before.foe);
          entry.paused=true;
          await page.setViewportSize({width,height});
          await page.locator('.turn-phone:modal').waitFor({state:'hidden'});
        }
      },
      decide(s){
        const p=s.player,pet=p.team[p.active];
        if(p.stun || p.dodge || p.cast || p.recovery)return still;
        if(!evaded){
          evaded=true;
          return {direction:{x:0,z:1},dodge:true};
        }
        if(pet.id!==id)return actionDecision(s);
        if(id==='swift'){
          if(pet.cooldowns[2])guarded=true;
          if(!guarded)return {...still,skill:2};
          if(pet.cooldowns[0])pulsed=true;
          if(!pulsed)return {...still,skill:0};
          if(pet.cooldowns[3])released=true;
          if(!released)return chargeResonance(s);
        }else{
          const dx=s.foe.x-p.x,dz=s.foe.z-p.z;
          if(pet.cooldowns[1]>0)charging=true;
          if(!charging || s.damage===baseline){
            if(Math.hypot(dx,dz)>3.5)return {direction:{x:Math.sign(dx),z:Math.sign(dz)}};
            if(!pet.cooldowns[1]){baseline=s.damage;return {...still,skill:1};}
            return still;
          }
        }
        return actionDecision(s);
      },
    });
    if(stop)entry.video=await stop();
    entry.trace=await page.evaluate(()=>window.trace);
    const observed=new Set(entry.trace.filter(t=>t.actor===id).map(t=>t.move+'-'+t.phase));
    assert.ok(entry.trace.length && entry.trace.every(t=>t.reduced===reduced && t.fields+t.facets>0));
    assert.ok(entry.result.dodges>0 && observed.has('dodge-dodge'));
    const expected=id==='swift'?['shelter-hit','pulse-cast','resonance-hit']:['signature-cast','signature-hit'];
    for(const key of expected)assert.ok(observed.has(key),id+' missing submitted effect '+key);
    if(film)assert.ok(entry.video.seconds>1);
    console.log(id,[...observed].join(','),entry.trace.length);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  await writeFile(join(out,'skills.json'),JSON.stringify(report,null,2));
  await browser.close();
}
