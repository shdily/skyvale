// Place a clean test save on each open path. From there use only ordinary
// key / joystick input, the near-action button and each menu's close path.
import {createWorldServer} from './world-test-server.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
const [url,out,mode='desktop',what='all']=process.argv.slice(2);
const entry=new URL(url);
assert(['localhost','127.0.0.1'].includes(entry.hostname));
entry.searchParams.set('playtest','1');
entry.hash='/world';
await mkdir(out,{recursive:true});
const vite=await createWorldServer();
let lodges;
try {
  lodges=(await vite.ssrLoadModule('/world/render/lodgeSites.ts')).LODGES;
}finally{await vite.close()}
const mobile=mode!=='desktop';
const viewport=mode==='small'?{width:568,height:320}:mobile?{width:844,height:390}:{width:1920,height:1080};
const report={mode,close:process.argv.includes('--close'),viewport,runs:[],errors:[],passed:false};
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage({screen:viewport,viewport,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,590))});
  if(mobile)await page.addInitScript(()=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
  });
  const cdp=await page.context().newCDPSession(page);
  const press=el=>mobile?el.tap():el.click();
  page.setDefaultTimeout(6400);
  const ready=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),null,{timeout:100000});
  const move=async(a,forward,gate=false)=>{
    const key=forward?'w':'s';
    const pos=[a.x,a.z,a.c,a.s,gate?a.d+.23:forward?a.counter+1.72:a.foot+.75,forward?-1:1];
    const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    if(mobile){
      const b=await page.locator('.adventure-controls__stick').boundingBox();
      assert(b,'joystick');
      const p={id:1,x:b.x+b.width/2,y:b.y+b.height/2};
      await send('touchStart',[p]);
      await send('touchMove',[{...p,y:p.y+(forward?-1:1)*b.height*.415}]);
    }else await page.keyboard.down(key);
    try {
      await page.waitForFunction(([x,z,c,s,v,t])=>{
        const p=window.__worldPerf;
        return t*((p.z-z)*c+(p.x-x)*s-v)>0;
      },pos,{timeout:9300});
    }finally{
      if(mobile)await send('touchEnd',[]);
      else await page.keyboard.up(key);
    }
  };
  await page.goto(entry.href,{waitUntil:'commit'});
  await ready();
  for(const a of lodges){
    if(what!=='all'&&!what.split(',').includes(a.id))continue;
    const row={id:a.id,name:a.name,use:a.use,steps:[]};
    report.runs.push(row);
    const shot=async tag=>{
      await page.waitForTimeout(360);
      const file=a.id+'-'+tag+'.png';
      const p=await page.evaluate(()=>{
        const {x,y,z,weather}=window.__worldPerf;
        const button=document.querySelector('.world__interact-prompt');
        return {x,y,z,weather,prompt:button?.textContent??''};
      });
      row.steps.push({...p,tag,file});
      await page.screenshot({path:join(out,file)});
      console.log(row.id,tag,p.x.toFixed(2),p.y.toFixed(2),p.z.toFixed(2),p.prompt);
      return p;
    };
    try{
      const weather=a.lake?'rain':a.use==='forge'?'sunset':a.use==='routes'?'snow':'clear';
      await page.evaluate(([weather,...position])=>{
        window.__worldSetWeather(weather,true);
        window.__worldPlacePlayer(...position);
      },[weather,...a.at(0,a.foot+2.1),a.yaw,...(process.argv.includes('--close')?[.102,4.2]:[])]);
      await page.waitForTimeout(550);
      await shot('approach');
      if(process.argv.includes('--close')){
        await move(a,true,true);
        await shot('gate');
      }
      await move(a,true);
      const p=await shot('inside');
      assert(Math.abs(p.y-a.floor)<.14,'floor '+p.y+' expected '+a.floor);
      const action=page.locator('.world__interact-prompt');
      await action.waitFor();
      assert.ok((await action.innerText()).includes(a.name),a.id+' must open this lodge');
      await press(action);
      const panel=page.locator(({forge:'[role=dialog][aria-label="行装工坊"]',routes:'#travel-log',companions:mobile?'.album-roll button':'.companion-roster__card'})[a.use]).first();
      await panel.waitFor();
      if(a.use==='forge')await panel.getByRole('button',{name:'关闭行装工坊',exact:true}).waitFor();
      if(a.use==='routes')assert.equal(await panel.getAttribute('data-tab'),'chart');
      await shot('opened');
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
      await page.waitForTimeout(240);
      await move(a,false);
      const outside=await shot('exit');
      assert((outside.z-a.z)*a.c+(outside.x-a.x)*a.s>a.foot,'exit');
      row.passed=true;
    }catch(error){
      await shot('failure');
      await writeFile(join(out,a.id+'-failure.txt'),await page.locator('body').ariaSnapshot());
      report.errors.push([a.id,String(error).slice(0,600)]);
      break;
    }
  }
  assert.deepEqual(report.errors,[]);
  assert.equal(report.runs.length,what==='all'?10:what.split(',').length);
  report.passed=true;
}finally{
  await browser.close();
  await writeFile(join(out,'play.json'),JSON.stringify(report,null,2));
}
