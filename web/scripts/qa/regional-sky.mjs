// Actual UI switches. Never calls __worldSetWeather, even for weather photos.
// A fresh playtest save and the normal clock are used for every browser size.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out,dimensions='712x680,844x390t,568x320t,1280x720',coverage='full']=process.argv.slice(2);
const entry=new URL(url);
assert(['127.0.0.1','localhost'].includes(entry.hostname));
entry.searchParams.set('playtest','1');
entry.hash='/world';
await mkdir(out,{recursive:true});
const report={runs:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
const save=async()=>writeFile(join(out,'sky.json'),JSON.stringify(report,null,2));
const samples=[
  ['camp',-24,40.5,'clear','晴风地带',0,.07],
  ['rainforest',166,102,'rain','银叶雨林',-.43,.04],
  ['ridge',-33,62,'snow','西泠雪脊',2.65,.03],
  ['ocean',-87,10,'sunset','落日湾',1.57,-.075],
  ['cape',468,-70,'storm','潮汐雷岬',0,-.08],
  ['grass',-53,227,'clear','晴风地带',.43,-.16],
];
try {
  for(const tag of dimensions.split(',')){
    const [width,height]=tag.replace('t','').split('x').map(Number),mobile=tag.includes('t');
    const viewport={width,height};
    const run={tag,viewport,steps:[],menus:[]};
    report.runs.push(run);
    const page=await browser.newPage({screen:viewport,viewport,deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
    page.on('pageerror',e=>report.errors.push([tag,e.message]));
    page.on('console',m=>{if(m.type()==='error')report.errors.push([tag,m.text().slice(0,980)])});
    page.setDefaultTimeout(13000);
    const open=page.locator('.world__travel-toggle').first();
    const press=b=>mobile?b.tap():b.click();
    const state=()=>page.evaluate(()=>{
      const {x,y,z,clock,district,weather,weatherWeight,moonlight,localClouds,skyDelta}=window.__worldPerf;
      return {x,y,z,clock,district,weather,weight:weatherWeight,moonlight,localClouds,skyDelta};
    });
    const ready=async()=>page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),null,{timeout:120000});
    const settle=async()=>page.waitForFunction(()=>window.__worldPerf?.skyDelta<.009,null,{timeout:30000});
    const snap=async label=>{
      const file=tag+'-'+label+'.png';
      const step={label,file,...await state()};
      run.steps.push(step);
      console.log(tag,label,step.clock,step.district,step.weather,step.weight,step.moonlight);
      await page.screenshot({path:join(out,file)});
      await save();
      return step;
    };
    const toggle=async clock=>{
      if(await open.getAttribute('aria-expanded')!=='true')await press(open);
      const menu=page.locator('#world-weather-actions .sky-clock');
      const buttons=menu.locator('button');
      await menu.waitFor({state:'visible'});
      assert.deepEqual(await buttons.allTextContents(),['黎明','晴空','黄昏','黑夜']);
      const choice=menu.locator('button[data-clock="'+clock+'"]');
      await choice.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      const geometry=await menu.evaluate(e=>[...e.querySelectorAll('button,.sky-clock__district')].map(n=>{
        const {x,y,width:w,height:h}=n.getBoundingClientRect();
        return {label:n.textContent,x,y,w,h,visible:n.contains(document.elementFromPoint(x+w*.5,y+h*.5))};
      }));
      run.menus.push(geometry);
      const before=await snap('menu-to-'+clock);
      assert.equal(geometry[4].label,before.district);
      for(const item of geometry.slice(0,4)){
        assert.ok(item.w>=43.9 && item.h>=43.9 && item.visible && item.x>=0 && item.y>=0 && item.x+item.w<=width+.5 && item.y+item.h<=height+.5,JSON.stringify(item));
      }
      for (let n=1;n<geometry.length;n++) {
        assert.ok(geometry[n-1].x+geometry[n-1].w<geometry[n].x+1 && geometry[n].x+geometry[n].w<=width+1,'clock or climate badge overlap');
      }
      await press(choice);
      await page.waitForFunction(time=>window.__worldPerf.clock===time,clock);
      await settle();
      const after=await snap(clock);
      assert.ok(clock==='night'?after.moonlight>.99:after.moonlight<.01);
      assert.ok(Math.hypot(after.x-before.x,after.z-before.z)<.001);
      assert.equal(await open.getAttribute('aria-expanded'),'false');
    };
    const photos=async clock=>{
      for(const [label,x,z,weather,district,yaw,tilt] of samples) {
        await page.evaluate(({x,z,yaw,tilt})=>window.__worldPlacePlayer(x,z,yaw,tilt),{x,z,yaw,tilt});
        if(!await page.waitForFunction(({x,z})=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)<6,{x,z},{timeout:4500}).catch(()=>null)) {
          throw Error('Unreachable probe '+label+' '+JSON.stringify(await state()));
        }
        await page.waitForTimeout(770);
        await settle();
        const current=await snap(clock+'-'+label);
        assert.equal(current.clock,clock);
        assert.equal(current.district,district);
        assert.equal(current.weather,clock==='night'&&weather==='sunset'?'clear':weather);
        if(weather!=='clear'&&weather!=='sunset')assert.ok(current.weight>.47);
      }
    };
    try {
      await page.goto(entry.href,{waitUntil:'domcontentloaded'});
      await ready();
      await settle();
      await snap('field');
      const full=coverage==='full'&&['844x390t','1280x720','1920x1080'].includes(tag);
      if(full)await photos('day');
      await toggle('dawn');
      await toggle('dusk');
      await toggle('night');
      if(full)await photos('night');
      if(full){
        await page.evaluate(()=>window.__worldPlacePlayer(-24,40.5,Math.PI,.11));
        await page.waitForTimeout(720);
        await settle();
        run.crossing=[];
        await page.keyboard.down('w');
        for(let i=0;i<64;i++){
          await page.waitForTimeout(130);
          const p=await state();
          run.crossing.push(p);
          if(p.weather==='snow'&&p.weight>.68)break;
        }
        await page.keyboard.up('w');
        await settle();
        await snap('walk');
        const snow=run.crossing.filter(p=>p.weather==='snow');
        assert.ok(snow.length>3 && new Set(snow.map(p=>p.weight)).size>=3,'missing regional blend');
        assert.ok(run.crossing.every(p=>p.clock==='night'&&p.moonlight>.99));
      }
      if(coverage!=='quick'){
        await page.reload({waitUntil:'domcontentloaded'});
        await ready();await settle();
        assert.equal((await snap('reload')).clock,'night');
      }
      await toggle('day');
      run.passed=true;
    } catch(err) {
      report.errors.push([tag,String(err).slice(0,760)]);
      console.error(tag,report.errors.at(-1));
      await snap('fail').catch(()=>{});
    } finally {await page.close();await save();}
  }
  report.passed=!report.errors.length && report.runs.every(r=>r.passed);
  if(!report.passed)process.exitCode=1;
} finally {await save();await browser.close();}
