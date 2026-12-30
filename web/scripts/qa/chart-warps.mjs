// Walk the public chart controls with a legacy save or an entirely fresh playtest slot.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Compare the character's actual feet against map content, independently of
// the UI closing. Mirrors the public approach distances, never writes a pose.
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:[
  "export {ADVENTURE_CAMPS, ADVENTURE_GATES, HARBOR_MEADOW} from './src/world/render/adventureLocations'",
  "export {WORLD_ISLANDS} from './src/world/graph/worldContent'",
  "export {CITY_WARP} from './src/world/graph/windReach'",
  "export {SKY_STOPS} from './src/world/graph/skyTrail'",
  "export {RIDGE_HIKE} from './src/world/rpg/ridgeHike'",
  "export {SETTLEMENTS, FRONTIER_SITES} from './src/world/graph/outerRanges'",
  "export {HALL_STOPS} from './src/world/graph/hallStops'",
  "export {EXPEDITION_PLACES} from './src/world/graph/expeditionLayout'",
  "export {SANCTUARIES, sanctuaryApproach} from './src/world/rpg/sanctuaries'",
  "export {WILD_HABITATS} from './src/world/rpg/wildHabitats'",
  "export {FIELD_TRIALS} from './src/world/rpg/fieldTrials'",
].join(';')},platform:'node',bundle:true,format:'esm',write:false,
  define:{'import.meta.env.DEV':'false','import.meta.env.MODE':'"production"'}});
const map=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const targets=new Map();
function target(id,{x,z},reach){
  assert.ok(!targets.has(id)&&[x,z,reach].every(Number.isFinite),id);
  targets.set(id,{x,z,reach});
}
for(const [id,camp] of Object.entries(map.ADVENTURE_CAMPS))target(id,camp,4.5);
map.ADVENTURE_GATES.forEach((gate,i)=>target('gate-'+i,gate,7.5));
target(map.CITY_WARP.id,map.CITY_WARP.landing,.16);
// The meadow has a fixed outdoor landing, like authored town entrances.
target(map.HARBOR_MEADOW.id,map.HARBOR_MEADOW,.32);
for(const fort of map.HALL_STOPS)target(fort.id,fort.landing,.32);
for(const town of map.SETTLEMENTS)target(town.id,town.landing,.32);
for(const view of [...map.EXPEDITION_PLACES,...map.FRONTIER_SITES])target(view.id,view,4);
for(const room of map.SANCTUARIES)target(room.id,map.sanctuaryApproach(room,3.5),1.5);
for(const station of map.WORLD_ISLANDS){
  const [x,,z]=station.position;
  target(station.id,{x,z},(station.kind==='terrain'?station.size*.85:16)+6);
}
for(const field of [...map.WILD_HABITATS,...map.FIELD_TRIALS])target(field.id,field,4.5);
function landing(id,after){
  const goal=targets.get(id);
  assert.ok(goal,'Unknown destination '+id);
  const distance=Math.hypot(after.x-goal.x,after.z-goal.z);
  return {...goal,distance,within:distance<=goal.reach+.001};
}

const [url,out,mode] = process.argv.slice(2);
if(mode==='playtest'){
  for(const site of map.SKY_STOPS)target(site.id,site,.2);
  for(const site of map.RIDGE_HIKE)target(site.id,site,4);
}
const entry = new URL(url);
entry.searchParams.set('playtest',mode==='playtest'?'1':'0');
entry.hash='/world';
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const repeat=process.argv.includes('--repeat-portals');
const visit=process.argv.includes('--visit-portals');
assert.ok(!visit || (!repeat && mode==='playtest'));
const data={rows:[],errors:[],repeat,visit};
try {
  const viewport=visit?{width:844,height:390}:{width:1280,height:720};
  const page=await browser.newPage(visit?{viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:3}:{viewport});
  const press=button=>visit?button.tap():button.click();
  page.setDefaultTimeout(4500);
  if(mode!=='playtest') await page.addInitScript(()=>{
    const completed={};
    for(let i=1;i<=3;i++)for(let j=1;j<=(3+i*2);j++)completed[i+'.'+j]=true;
    localStorage.setItem('mtlab.progress.v1',JSON.stringify({completed}));
    localStorage.setItem('mtlab.game.v1',JSON.stringify({xp:5200,legacyLearningPath:true,talkedNpcs:{'npc-turing':true},
      sanctuaries:{'dawn-cavern':{cleared:true},'mirror-illusion':{cleared:true}}}));
  });
  page.on('pageerror',e=>data.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')data.errors.push(m.text().slice(0,450))});
  await page.goto(entry.href);
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf && !document.querySelector('.world__loading'),null,{timeout:90000});
  // Use a separate invocation: sampling skews time and should not be used
  // for the normal map travel numbers. CDP timestamps are monotonic.
  const cdp=process.argv.includes('--profile-portals') ? await page.context().newCDPSession(page) : null;
  if(cdp){
    await cdp.send('Performance.enable');
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval',{interval:750});
    await cdp.send('Profiler.start');
  }
  const position=()=>page.evaluate(()=>{
    const {x,y,z,gate1,gate2,sanctuaryId,skyHigh}=window.__worldPerf;
    return {x,y,z,gate1,gate2,sanctuaryId,skyHigh};
  });
  assert.ok((await position()).gate2);
  assert.equal(await page.locator('.world[data-playtest]').count(),mode==='playtest'?1:0);
  // Actual touch path, starting from a map pin. The debug enter helper
  // bypasses the time the player spends at a door after a map jump.
  const visitRoom=async room=>{
    const hud=page.getByRole('region',{name:'秘境原位状态'});
    const crossing=async (button,expected)=>{
      await button.evaluate(el=>el.addEventListener('pointerdown',()=>{
        const sample=window.passageSample={start:performance.now(),ticks:[]};
        const tick=()=>{
          if(window.passageSample!==sample)return;
          sample.ticks.push({ms:performance.now()-sample.start,
            id:window.__worldPerf.sanctuaryId,
            overlay:!!document.querySelector('.world__crossing'),
            progress:document.querySelector('.sea-passage .passage-track')?.getAttribute('aria-valuenow')});
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },{once:true,capture:true}));
      await button.tap();
      await page.waitForFunction(id=>window.__worldPerf.sanctuaryId===id &&
        !document.querySelector('.world__crossing'),expected,{timeout:12000});
      await hud.waitFor({state:expected?'visible':'hidden'});
      await page.waitForTimeout(700);
      const {ticks}=await page.evaluate(()=>{
        const sample=window.passageSample;
        delete window.passageSample;
        return sample;
      });
      const gaps=ticks.map((tick,i)=>tick.ms-(ticks[i-1]?.ms??0));
      const arrived=ticks.find(t=>t.id===expected&&!t.overlay);
      assert.ok(arrived && ticks.length>5,room.id);
      const progress=ticks.flatMap((tick,i)=>tick.progress && tick.progress!==ticks[i-1]?.progress?[+tick.progress]:[]);
      assert.ok(progress.every((p,i)=>Number.isFinite(p)&&p>=0&&p<=100&&(!i||p>=progress[i-1])),room.id);
      if(expected)assert.ok(progress.some(p=>p<100),room.id);
      return {observedMs:arrived.ms,peakMs:Math.max(...gaps),progress,
        slow:gaps.flatMap((gap,i)=>gap>50?[{gap,...ticks[i]}]:[]),after:await position()};
    };
    const door=page.locator('.world__interact-prompt').filter({hasText:room.name});
    await door.waitFor();
    const enter=await crossing(door,room.id);
    await page.screenshot({path:join(out,room.id+'.png')});
    const leave=await crossing(hud.getByRole('button',{name:'返回群岛'}),null);
    const ret=map.sanctuaryApproach(room);
    assert.ok(Math.hypot(leave.after.x-ret.x,leave.after.z-ret.z)<.2,room.id);
    return {enter,leave};
  };
  const open=async layer=>{
    if(!await page.locator('.travel-chart__tools').isVisible()){
      await press(page.locator('.chart-shortcut'));
    }
    await press(page.locator('.travel-chart__tools').getByText(layer,{exact:true}));
    await page.locator('.travel-chart__pin').first().waitFor({state:'attached'});
  };
  for(const layer of (repeat||visit)?['远行']:['远行','遗迹','栖地','试炼',...(mode==='playtest'?['远足']:[])]){
    await open(layer);
    const route=['sector-deep','dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins'];
    const ids=visit?route.slice(1):repeat?[...route,...route,...route]:await page.locator('[data-site]').evaluateAll(pins=>pins.map(p=>p.dataset.site));
    for(const id of ids){
      if(mode!=='playtest' && map.SKY_STOPS.some(p=>p.id===id)){
        // Check that a fresh adventure still requires a first visit.
        await open(layer);
        await page.locator('[data-site="'+id+'"]').press('Enter');
        assert.ok(await page.locator('.travel-chart__warp').isDisabled());
        await press(page.locator('.travel-chart__dismiss'));
        continue;
      }
      await open(layer);
      const pin=page.locator('[data-site="'+id+'"]');
      if(visit){
        await pin.scrollIntoViewIfNeeded();
        await pin.tap();
        assert.equal(await pin.getAttribute('aria-pressed'),'true');
      }else{
        await pin.focus();
        await pin.press('Enter');
      }
      const detail=page.locator('.travel-chart__destination[data-place="'+id+'"]');
      await detail.waitFor();
      const btn=detail.locator(id.startsWith('sector-')?'.travel-chart__actions button':'.travel-chart__warp');
      assert.equal(await btn.count(),1,id+' must offer its own travel action');
      assert.ok(await btn.isEnabled(),id);
      const name=await detail.locator('strong').innerText();
      assert.equal(await pin.getAttribute('aria-label'),'标记 · '+name,id);
      const before=await position();
      // Observe the click and the next display callbacks. These are travel UI
      // timings, not the HDR submit measurements taken by harbor-performance.
      await btn.evaluate(button=>{
        button.addEventListener('click',()=>{
          const sample=window.chartTravelSample={start:performance.now(),ticks:[],tasks:[]};
          if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
            sample.observer=new PerformanceObserver(list=>{
              for(const task of list.getEntries())sample.tasks.push({ms:task.startTime-sample.start,duration:task.duration});
            });
            sample.observer.observe({type:'longtask'});
          }
          const tick=()=>{
            if(window.chartTravelSample!==sample)return;
            const ms=performance.now()-sample.start;
            const p=window.__worldPerf;
            sample.ticks.push({ms,x:p.x,z:p.z,closed:!document.querySelector('#travel-log')});
            if(ms<1400)requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        },{once:true,capture:true});
      });
      await press(btn);
      const closed=await page.locator('#travel-log').waitFor({state:'hidden',timeout:1200}).then(()=>true,()=>false);
      await page.waitForTimeout(repeat?1200:460);
      const after=await position();
      if(map.SKY_STOPS.some(stop=>stop.id===id)) assert.ok(after.skyHigh && after.y>600,'wrong elevation '+id);
      else assert.ok(!after.skyHigh,'expected ground travel '+id);
      const issues=(await page.locator('.toast-stack').allInnerTexts()).join(' ');
      const {ticks,tasks,start}=await page.evaluate(()=>{
        const sample=window.chartTravelSample;
        delete window.chartTravelSample;
        sample?.observer?.disconnect();
        return {ticks:sample?.ticks??[],tasks:sample?.tasks??[],start:sample?.start};
      });
      const arrived=ticks.find(t=>t.closed&&landing(id,t).within);
      const intervals=ticks.map((t,i)=>t.ms-(ticks[i-1]?.ms??0));
      const timing={firstVisibleMs:arrived?.ms??null,peakCallbackMs:Math.max(...intervals),ticks:ticks.length};
      const slow=intervals.flatMap((gap,i)=>gap>40?[{startMs:ticks[i].ms-gap,gap}]:[]);
      const row={id,name,closed,before,after,issues,start,landing:landing(id,after),timing,slow,tasks};
      data.rows.push(row);
      if(visit)row.passage=await visitRoom(map.SANCTUARIES.find(room=>room.id===id));
      console.log(id,closed,after.x,after.z,closed?'':issues);
      if(!closed)await page.getByRole('button',{name:'关闭旅图'}).click();
    }
  }
  if(cdp){
    const {profile}=await cdp.send('Profiler.stop');
    const {metrics}=await cdp.send('Performance.getMetrics');
    const origin=metrics.find(item=>item.name==='NavigationStart').value*1000;
    await writeFile(join(out,'portal-cpu.json'),JSON.stringify({profile,origin}));
    await cdp.detach();
  }
  assert.deepEqual(data.errors,[]);
  assert.deepEqual(data.rows.filter(r=>!r.closed || r.after.sanctuaryId),[]);
  assert.equal(data.rows.length,visit?4:repeat?15:targets.size);
  if(!repeat&&!visit){
    assert.deepEqual(data.rows.map(r=>r.id).sort(),[...targets.keys()].sort());
    // Adjacent ruins can share part of their valid approach circles.
    // Check actual feet too, so a reused landing cannot pass both radii.
    for(const [i,a] of data.rows.entries())for(const b of data.rows.slice(0,i)){
      assert.ok(Math.hypot(a.after.x-b.after.x,a.after.z-b.after.z)>1,a.id+' shares a landing with '+b.id);
    }
  }
  assert.deepEqual(data.rows.filter(r=>!r.landing.within||r.timing.firstVisibleMs==null),[]);
} finally {
  await writeFile(join(out,'warps.json'),JSON.stringify(data,null,2));
  await browser.close();
}
