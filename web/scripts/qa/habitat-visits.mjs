// Fresh profiles, real map pins and touch controls. No game-state or camera writes.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [base,out,mode='tour',width='844']=process.argv.slice(2);
const root=new URL(base);
assert.ok(['127.0.0.1','localhost'].includes(root.hostname));
const normal=mode==='normal';
root.searchParams.set('playtest',normal?'0':'1');
root.hash='/world';
const viewport=+width===568?{width:568,height:320}:{width:844,height:390};
const report={mode,viewport,steps:[],errors:[],passed:false};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2});
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,160))});
  const el=s=>page.locator(s);
  const hit=async l=>l.tap({timeout:6300});
  const button=name=>page.getByRole('button',{name,exact:true});
  const visit=el('.visit:not(.wild-capture)');
  const stage=async name=>el('.visit[data-stage="'+name+'"]').waitFor();
  const shot=async name=>{
    await page.waitForTimeout(350);
    const view=await page.evaluate(()=>{
      const v=document.querySelector('.visit');
      if(!v)return null;
      const r=v.getBoundingClientRect();
      const targets=[...v.querySelectorAll('button:not(:disabled)')].map(b=>{
        const rect=b.getBoundingClientRect();
        return [b.textContent,Math.round(rect.width),Math.round(rect.height),b.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2))];
      });
      return {height:r.height,overflow:v.scrollHeight-v.clientHeight,targets,text:v.innerText,x:window.__worldPerf?.x,z:window.__worldPerf?.z};
    });
    report.steps.push({name,view});
    await page.screenshot({path:join(out,name+'.png')});
    if(view)assert.ok(view.overflow<2 && view.targets.every(t=>t[1]>=44&&t[2]>=44&&t[3]),name+' '+JSON.stringify(view));
  };
  const ready=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),null,{timeout:90000});
  const travel=async id=>{
    await hit(el('.chart-shortcut'));
    await hit(el('.travel-chart__tools').getByText('栖地',{exact:true}));
    await hit(el('[data-site="'+id+'"]'));
    await hit(el('.travel-chart__warp'));
    await page.locator('#travel-log').waitFor({state:'hidden'});
    await page.waitForTimeout(780);
    await hit(el('.world__interact-prompt'));
  };
  const play=async(id,rank)=>{
    const caption=id+'-'+rank;
    if(id==='seed-hollow'){
      await stage('listen');
      const sequence=await page.evaluate(async()=>{
        const notes=[];
        let prev=-1;
        const until=performance.now()+8500;
        while(document.querySelector('.visit[data-stage=listen]') && performance.now()<until){
          const buttons=[...document.querySelectorAll('.visit__notes button')];
          const current=buttons.findIndex(b=>b.dataset.note==='true');
          if(current>=0&&current!==prev)notes.push(current);
          prev=current;
          await new Promise(requestAnimationFrame);
        }
        return notes;
      });
      assert.equal(sequence.length,rank+2);
      if(rank===1){
        await hit(el('.visit__notes button').nth((sequence[0]+1)%3));
        await shot(caption+'-retry');
        assert.equal(await el('.visit__steps [data-lit=true]').count(),0);
      }
      for(const choice of sequence)await hit(el('.visit__notes button').nth(choice));
    }else{
      await stage('play');
      await shot(caption+'-playing');
      for(let i=0;i<rank+2;i++){
        if(id==='shale-creek'){
          const vals=(await el('.visit__rain button').allInnerTexts()).map(s=>+s.match(/\d+/)[0]);
          await hit(el('.visit__rain button').nth(vals.indexOf(Math.max(...vals))));
        }else{
          const [goal,drift]=(await el('.visit output').innerText()).match(/[+-]?\d+/g).map(Number);
          const angle=parseInt(await el('.visit__wind text').textContent(),10);
          const diff=goal-drift-angle;
          for(let n=0;n<Math.abs(diff)/15;n++)await hit(button(diff>0?'升高十五度':'降低十五度'));
          await hit(button('放飞信羽'));
        }
        await page.waitForTimeout(280);
      }
    }
    await stage('done');
    await shot(caption+'-done');
    assert.match(await visit.innerText(),new RegExp('默契升至 '+rank+' 阶'));
  };
  await page.goto(root.href,{waitUntil:'commit'});
  await ready();
  for(const id of normal?['seed-hollow']:['seed-hollow','shale-creek','wind-perch']){
    console.log('visiting',id);
    await travel(id);
    await el('.wild-capture').waitFor();
    await shot(id+'-encounter');
    if(normal){
      for(const name of ['低音籽铃','高音籽铃','中音籽铃'])await hit(button(name));
      await hit(button('结伴同行'));
      await el('.wild-capture').waitFor({state:'hidden'});
      await page.waitForTimeout(800);
      await hit(el('.world__interact-prompt'));
    }else await hit(button('默契合练'));
    await stage('ready');
    await shot(id+'-ready');
    await hit(button('开始合练'));
    for(let rank=1;rank<=(mode==='tour'?3:1);rank++){
      if(rank>1)await hit(button('挑战下一阶'));
      await play(id,rank);
    }
    await hit(button('追踪试炼'));
    await visit.waitFor({state:'hidden'});
    await page.waitForTimeout(450);
    await shot(id+'-return');
  }
  await page.reload({waitUntil:'commit'});
  await ready();
  await travel('seed-hollow');
  if(!normal)await hit(button('默契合练'));
  await stage('ready');
  await shot('reload');
  assert.match(await visit.innerText(),mode==='tour'?/三阶已集齐/:/默契 2 阶/);
  await hit(visit.getByRole('button',{name:'离开'}));
  await visit.waitFor({state:'hidden'});
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} catch(e) {
  report.failure=String(e);
  await browser.contexts()[0]?.pages()[0]?.screenshot({path:join(out,'failure.png')}).catch(()=>{});
  throw e;
} finally {
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
