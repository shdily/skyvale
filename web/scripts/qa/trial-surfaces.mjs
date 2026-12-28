// Exercise the learning panels in isolation. Gameplay and saves are tested
// through the actual entry points by campaign-opening.mjs.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const out = process.argv[2];
assert.ok(out, 'node scripts/qa/trial-surfaces.mjs OUT');
await mkdir(out, {recursive:true});
const bundle = await build({
  bundle:true, write:false, format:'iife', outdir:'trial-preview', jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.BASE_URL':'"/"'},
  stdin: {resolveDir:process.cwd(),loader:'tsx',contents:`
    import './src/ui/styles/tokens.css';
    import './src/ui/styles/base.css';
    import './src/ui/styles/layout.css';
    import './src/ui/styles/components.css';
    import './src/ui/styles/voyage.css';
    import './src/world/world.css';
    import './src/world/ui/adventure.css';
    import './src/world/ui/voyage.css';
    import { createRoot } from 'react-dom/client';
    import { KnowledgeTrialControls } from './src/world/learning/KnowledgeTrialControls';
    import { TrainingControls } from './src/world/learning/TrainingControls';
    import { KNOWLEDGE_NODES } from './src/world/learning/knowledge';
    const root=createRoot(document.querySelector('main'));
    const noop=()=>{};
    const passed=Object.fromEntries(KNOWLEDGE_NODES.map(n=>[n.id,true]));
    window.pendingCalls=0;
    window.pendingTraining=()=>{
      window.pendingCalls++;
      return new Promise((resolve,reject)=>{ window.rejectTraining=()=>reject(new Error('test failure')); });
    };
    window.trials=[...Object.keys(passed),'forgetting','partner','contest'];
    window.openTrial=(id)=>{
      const node=id==='forgetting' ? KNOWLEDGE_NODES[0] : KNOWLEDGE_NODES.find(n=>n.id===id);
      root.render(node ? <KnowledgeTrialControls key={id} node={node} onExit={noop} onPass={noop}
        forgetting={id==='forgetting'?{onMemoryChange:noop,onPass:noop}:undefined} />
        : <TrainingControls key={id} pet={{id:'foundation',name:'苍岚灵狐',shape:'foundation'}}
          competition={id==='contest'} knowledge={id==='intro'?{}:passed} cost={5}
          canCommit={id!=='shortfall'} blockReason="回响碎片不足，可以继续预演。"
          onCommit={id==='pending'?window.pendingTraining:noop} onExit={noop}/>);
    };
  `},
});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],views:[]};
try {
  const page=await browser.newPage({hasTouch:true,deviceScaleFactor:1});
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.route('http://localhost/datasets/mnist-lite.json', r=>r.fulfill({path:'public/datasets/mnist-lite.json',contentType:'application/json'}));
  await page.route('http://localhost/',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html>'}));
  await page.goto('http://localhost/');
  await page.setContent('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><main style="position:fixed;inset:0;background:#688381" class="world world--adventure"></main></html>');
  await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.css')).text});
  await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
  const ids=await page.evaluate(()=>window.trials);
  for(const [width,height,theme] of [[1440,900,'dark'],[844,390,'dark'],[667,375,'light'],[390,844,'light'],[320,640,'dark']]){
    await page.setViewportSize({width,height});
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    for(const id of ids){
      await page.evaluate(id=>window.openTrial(id),id);
      const box=page.locator('.knowledge-trial').filter({has:page.locator('.trial-seal')});
      await page.waitForFunction(id=>document.querySelector('.knowledge-trial')?.dataset.trial===id ||
        (['partner','contest'].includes(id) && document.querySelector('.companion-training')),id);
      if(id==='contest') await box.getByRole('heading',{name:'知识大赛'}).waitFor();
      if(id==='forgetting'){
        await box.locator('progress').waitFor({state:'hidden'});
        assert.equal(await box.getByRole('alert').count(),0,'MNIST training failed');
        await box.getByRole('button',{name:'准确率下降'}).waitFor();
      }
      const slider=box.locator('input[type=range]:enabled:visible').first();
      if(await slider.count()){
        const current=await slider.inputValue();
        const atEnd=await slider.evaluate(el=>el.value===el.max);
        await slider.press(atEnd?'ArrowLeft':'ArrowRight');
        assert.notEqual(await slider.inputValue(),current);
        if(id==='evaluation'){
          assert.equal(await box.locator('.knowledge-trial__dot').count(),2);
          const x=await box.locator('.knowledge-trial__cursor').getAttribute('x1');
          for(const dot of await box.locator('.knowledge-trial__dot').all()) assert.equal(await dot.getAttribute('cx'),x);
        }
        await slider.press(atEnd?'ArrowRight':'ArrowLeft');
        assert.equal(await slider.inputValue(),current);
        await box.evaluate(el=>el.scrollTop=0);
      }
      const summary=await box.evaluate(el=>{
        const b=el.getBoundingClientRect();
        const controls=[...el.querySelectorAll('button,input,select')];
        const clipped=controls.filter(c=>{
          if(c.closest('.training-replay[hidden]'))return false;
          const r=c.getBoundingClientRect();
          return r.left<b.left-1 || r.right>b.right+1 || (c.tagName==='BUTTON' && r.height<43.5);
        });
        return {overflow:el.scrollWidth-el.clientWidth,scroll:el.scrollHeight-el.clientHeight,
          outside:b.top<0 || b.bottom>innerHeight || b.left<0 || b.right>innerWidth,
          clipped:clipped.map(c=>c.textContent || c.type),controls:controls.length};
      });
      const file=width+'-'+id+'.png';
      report.views.push({width,height,theme,id,...summary,file});
      await box.screenshot({path:join(out,file)});
      if(id==='forgetting' && width===844) {
        const tap=async name=>box.getByRole('button',{name,exact:true}).tap();
        await tap('准确率下降');
        await tap('只用 5–9 续训');
        await tap('新样本更新了旧任务共用的权重');
        await tap('选择缓解策略');
        await tap('运行所选策略');
        await box.locator('select').first().waitFor();
        assert.equal(await box.getByRole('alert').count(),0);
        await box.screenshot({path:join(out,'replay.png')});
        report.replay=await box.locator('.forgetting-comparison').innerText();
        const readings=await box.locator('meter').evaluateAll(meters=>meters.map(el=>el.value));
        assert.equal(readings.length,6);
        const change=(i)=>readings[i]===readings[i+3]?'相同':readings[i]>readings[i+3]?'下降':'提高';
        for(const i of [1,2]) await box.locator('select').nth(i-1).selectOption({label:change(i)});
        await tap('提交报告');
        await box.getByText(/用图里的结果解释/).waitFor();
        await box.locator('textarea').fill('回放约20%旧样本帮助旧任务保留识别能力，新任务准确率稍降但仍超过九成。');
        await box.locator('footer').scrollIntoViewIfNeeded();
        await box.screenshot({path:join(out,'answer.png')});
        await tap('提交报告');
        await box.getByText('两组数字都能辨认了。').waitFor();
        await tap('再试一次');
        await box.getByRole('button',{name:'准确率下降'}).waitFor();
        report.memoryRetry=true;
      }
      const submit=box.locator('.knowledge-trial__submit:enabled');
      if(await submit.count() && !['partner','contest','forgetting'].includes(id)){
        await submit.first().tap();
        await box.locator('[data-status=retry],[data-status=passed]').waitFor();
      }
    }
  }
  report.trainingEdges=[];
  for (const [width,height] of [[320,640],[844,390],[1280,800]]){
    await page.setViewportSize({width,height});
    const box=page.locator('.companion-training');
    const apply=box.getByRole('button',{name:/应用训练|正在应用/});
    const replay=box.getByRole('button',{name:'逐步回看训练'});
    const capture=async key=>{
      const file=width+'-'+key;
      await page.screenshot({path:join(out,file+'.png')});
      await writeFile(join(out,file+'.yml'),await box.ariaSnapshot());
      const clipped=await box.evaluate(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1);
      assert.ok(!clipped,file);
      report.trainingEdges.push(file);
    };
    await page.evaluate(()=>window.openTrial('intro'));
    await box.getByText(/完成封藏样本试炼/).waitFor();
    assert.ok(await apply.isDisabled());
    await capture('intro');
    await page.evaluate(()=>window.openTrial('shortfall'));
    await box.getByText(/回响碎片不足/).waitFor();
    assert.ok(await apply.isDisabled() && await replay.isEnabled());
    const visibleReason=await box.getByText(/回响碎片不足/).evaluate(el=>{
      const reason=el.getBoundingClientRect(), bounds=el.parentElement.getBoundingClientRect();
      return reason.top>=bounds.top-1 && reason.bottom<=bounds.bottom+1 && el.parentElement.scrollTop===0;
    });
    assert.ok(visibleReason,'Reason should be readable without scrolling at '+width);
    await capture('shortfall');
    await page.evaluate(()=>window.openTrial('pending'));
    await page.waitForFunction(()=>!document.querySelector('.companion-training .knowledge-trial__submit')?.disabled);
    const data=box.getByRole('button',{name:'未核对素材'});
    await data.tap();
    const start=await page.evaluate(()=>window.pendingCalls);
    await apply.tap();
    await box.getByText('正在应用').waitFor();
    assert.ok(await apply.isDisabled() && await replay.isDisabled());
    await apply.evaluate(e=>e.click());
    assert.equal(await page.evaluate(()=>window.pendingCalls),start+1);
    await capture('pending');
    await page.evaluate(()=>window.rejectTraining());
    await box.getByText(/未能应用/).waitFor();
    assert.ok(await apply.isEnabled() && await replay.isEnabled());
    assert.equal(await data.getAttribute('aria-pressed'),'true');
    await capture('retry');
  }
  const faults=report.views.filter(v=>v.outside || v.overflow>1 || v.clipped.length);
  console.log(report.views.length,'panels',faults);
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(faults,[]);
} finally {
  await writeFile(join(out,'panels.json'),JSON.stringify(report,null,2));
  await browser.close();
}
