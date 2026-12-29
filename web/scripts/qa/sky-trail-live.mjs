// Run from web/: node scripts/qa/sky-trail-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json FILE]
// The shared runner uses a normal first-gate save. This check walks from the
// east instrument to the lift and never teleports, advances clocks or grants items.
import assert from 'node:assert/strict';
import { runSkyCheck } from './sky-journey-live.mjs';

function install() {
  // A software pad reports edges through the standard Gamepad API. No app
  // input or scene function is called from the page. Mouse/touch are trusted.
  const pad={id:'Sky QA',mapping:'standard',connected:true,index:0,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({pressed:false,value:0,touched:false}))};
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
  const qa=window.__lampQA={inputs:[],trace:null};
  document.addEventListener('pointerdown',event=>{
    if(event.isTrusted && event.target.closest?.('.wind-lamp button,.world__interact-prompt'))
      qa.inputs.push(event.pointerType);
  },true);
  const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  qa.press=async index=>{
    const button=pad.buttons[index];
    await tick();
    Object.assign(button,{pressed:true,value:1,touched:true});
    try {await tick();await tick();await tick();}
    finally {Object.assign(button,{pressed:false,value:0,touched:false});}
    await tick();await tick();
  };
  qa.begin=()=>{
    const frames=qa.trace=[];
    function record(){
      if(frames!==qa.trace)return;
      const p=window.__worldPerf;
      const nodes=document.querySelectorAll('.world__interact-prompt');
      const name=nodes[0]?.querySelector('strong')?.textContent?.trim();
      const label=nodes[0]?.querySelector(':scope > span')?.firstChild?.textContent?.trim();
      frames.push({x:p.x,y:p.y,z:p.z,high:p.skyHigh,transit:p.skyTransit,active:p.activeLamp,
        count:nodes.length,name,label});
      requestAnimationFrame(record);
    }
    record();
  };
  qa.finish=()=>{const result=qa.trace;qa.trace=null;return result;};
}

const names=['月牙','星芒','卷云'];
function permutation(labels){
  assert.equal(labels.length,3);
  const order=labels.map(word=>names.indexOf(word.replace('✓','').trim()));
  assert.deepEqual(order.slice().sort(),[0,1,2]);
  return order;
}

function inspectTrace(frames,expected,bridge){
  assert(frames.length>=10,'missing walking frames');
  const seen=new Set();
  const legal=new Set();
  for(const p of frames){
    const target=expected(p);
    if(target)legal.add(target.action+'|'+target.name);
  }
  for(const p of frames){
    assert(p.high&&!p.transit && p.active===null,'automatic action or layer change');
    assert(p.count<=1,'more than one nearby prompt');
    if(!p.count) continue;
    assert(legal.has(p.label+'|'+p.name),'foreign prompt '+p.label+' '+p.name);
    const target=expected(p);
    if(target?.bridge && target.name===p.name && target.action===p.label)seen.add(target.id);
  }
  for(const lamp of bridge)assert(seen.has(lamp.id),'no walking prompt for '+lamp.id);
  return {frames:frames.length,lamps:[...seen]};
}

function selfTest({upperPrompt,lamps,route,skyDeck,upperSecrets,high,touch}){
  assert.equal(upperPrompt(high).action,'返回地表');
  const [a,b]=route;
  const bridge=lamps.filter(s=>s.bridge==='relay-jade');
  assert.equal(bridge.length,2);
  assert.equal(upperPrompt({x:270,z:-253,y:720}).action,'观景');
  assert.equal(upperPrompt(upperSecrets.find(s=>s.kind==='beacon')).action,'回应灯号');
  const frames=Array.from({length:321},(_,k)=>{
    const x=a.x+(b.x-a.x)*k/320,z=a.z+(b.z-a.z)*k/320,y=skyDeck(x,z,.45);
    const hit=upperPrompt({x,y,z});
    return {x,y,z,count:hit?1:0,high:true,transit:null,active:null,name:hit?.name,label:hit?.action};
  });
  for(const trace of [frames,frames.slice().reverse()])assert.equal(inspectTrace(trace,upperPrompt,bridge).lamps.length,2);
  for(const malformed of [{active:'unexpected'},{count:2},{label:'收拢夜风',count:1},{high:false}])
    assert.throws(()=>inspectTrace([{...frames[0],...malformed},...frames],upperPrompt,bridge));
  assert.throws(()=>inspectTrace(frames.map(p=>({...p,count:0})),upperPrompt,bridge));
  assert.deepEqual(permutation(['星芒✓','卷云','月牙']),[1,2,0]);
  assert.throws(()=>permutation(['月牙','月牙','星芒']));
  if(!process.argv.includes('--json')&&!process.argv.includes('--json=-'))
    console.log('PASS sky trail CPU',touch?'touch':'desktop','two directions, rejects foreign/duplicate/auto-open prompts');
}

async function afterLift(h){
  const {page,wait,state,el,press,prompt,settle,saved,leg,trip,verifyUpperPrompt,report,
    phase,touch,lamps,upperSecrets,upperPrompt,route,high,low,gap,point}=h;
  const dialog=el('dialog.wind-lamp[open]');
  const keys=dialog.locator('.wind-lamp-rack button');
  const close=dialog.locator('.wind-lamp-close');
  const card=dialog.locator('.wind-lamp-note');
  const bridge=lamps.filter(s=>s.bridge==='relay-jade'),relay=lamps.find(s=>s.island==='relay');
  const result=report.windLamps={failedAndRetried:false,cancellations:[],wins:[],virtualPad:false};
  const pad=button=>page.evaluate(i=>window.__lampQA.press(i),button);
  const resources=slot=>[slot.game.xp,slot.game.cores,slot.game.skyStamps,slot.game.windSignals??0];
  const ensureClosed=async mask=>{
    await dialog.waitFor({state:'hidden'});
    await wait(value=>window.__worldPerf.activeLamp===null && window.__worldPerf.skyLamps===value,mask);
    await verifyUpperPrompt();
  };
  async function expectedSite(site){
    const actual=await verifyUpperPrompt();
    assert.equal(actual?.id,site.id,'incorrect prompt at '+site.id);
    return actual;
  }
  async function open(site,mode='player'){
    await expectedSite(site);
    if(mode==='pad')await pad(0);
    else if(mode==='button'||touch)await press(prompt);
    else await page.keyboard.press('f');
    await dialog.waitFor({timeout:8500});
    await wait(id=>window.__worldPerf.activeLamp===id,site.id);
    assert.equal(await dialog.getAttribute('data-site'),site.id);
    assert.equal(await dialog.locator('h2').textContent(),site.name);
    assert.equal(await keys.count(),3);
    assert.ok(await dialog.evaluate(node=>node.contains(document.activeElement)),'dialog did not receive focus');
    const measurements=await dialog.evaluate(node=>[...node.querySelectorAll('button')].map(button=>{
      const b=button.getBoundingClientRect();
      return {w:b.width,h:b.height,inside:b.top>=0 && b.left>=0 && b.right<=innerWidth+.5 && b.bottom<=innerHeight+.5,
        reachable:button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
    }));
    assert.equal(measurements.length,4);
    assert.ok(measurements.every(b=>b.w>=43.99&&b.h>=43.99&&b.inside&&b.reachable),JSON.stringify(measurements));
    assert.equal(await dialog.locator('button[aria-pressed=true]').count(),0);
    return permutation(await dialog.locator('.wind-lamp-order li').allTextContents());
  }
  async function choose(index,mode){
    if(mode==='pad'){
      const focused=()=>keys.evaluateAll(nodes=>nodes.indexOf(document.activeElement));
      assert.ok(await focused()>=0,'expected lantern focus');
      for(let i=0;i<3 && (await focused())!==index;i++)await pad(15);
      assert.equal(await focused(),index);
      await pad(0);
    } else await press(keys.nth(index));
  }
  async function solve(site,mask,mode,retry=false){
    const order=await open(site,mode);
    if(retry){
      await choose((order[0]+1)%3,mode);
      await card.filter({hasText:'风又绕回来了'}).waitFor();
      assert.equal(await dialog.locator('button[aria-pressed=true]').count(),0);
      assert.equal(await page.evaluate(()=>window.__worldPerf.skyLamps),mask);
    }
    for(const [i,index]of order.entries()){
      await choose(index,mode);
      await wait(n=>document.querySelectorAll('.wind-lamp-rack button[aria-pressed=true]').length===n,i+1);
      assert.equal(await keys.nth(index).getAttribute('aria-pressed'),'true');
    }
    const lit=mask|site.bit;
    await wait(value=>window.__worldPerf.skyLamps===value,lit);
    await close.filter({hasText:'收起'}).waitFor();
    assert.equal(await card.textContent(),site.text);
    if(mode==='pad')await pad(1);
    else await press(close);
    await ensureClosed(lit);
    if(retry)result.failedAndRetried=true;
    result.wins.push({id:site.id,mode:mode==='pad'?'virtual-pad':touch?'touch':'pointer',mask:lit});
    return order;
  }

  await page.bringToFront();
  phase('arrival and return priority');
  const arrival=await state();
  assert.equal((await verifyUpperPrompt())?.action,'返回地表');
  const start=await saved(1,arrival,true);
  assert.ok(await page.evaluate(()=>window.__worldPerf.skyLamps===0&&window.__worldPerf.activeLamp===null));
  const p=await leg(relay,'walk off lift to lamp');
  await expectedSite(relay);
  const before=await saved(1,p,true);
  assert.deepEqual(resources(start),resources(before));

  phase('partial cancel and escape');
  const first=await open(relay);
  await choose(first[0]);
  await wait(()=>document.querySelectorAll('.wind-lamp-rack button[aria-pressed=true]').length===1);
  await page.keyboard.press('Escape');
  await ensureClosed(0);
  result.cancellations.push('Escape');
  await open(relay,'button');
  await press(close);
  await ensureClosed(0);
  result.cancellations.push(touch?'tap':'click');

  phase('wrong lantern and retry');
  const order=await solve(relay,0,'player',true);
  phase('virtual gamepad replay');
  const replay=await solve(relay,relay.bit,'pad');
  assert.notDeepEqual(replay,order,'rematch did not change');
  result.virtualPad=true;
  const still=await state();
  assert(gap(still,p)<.1,'lamp moved player');
  assert.deepEqual(resources(await saved(1,still,true)),resources(before));

  phase('existing sky secret priority');
  const secret=upperSecrets.find(s=>s.kind==='beacon');
  await leg(secret,'walk to cloud beacon');
  await expectedSite(secret);
  assert.equal(await dialog.count(),0);
  result.secret=secret.id;
  await leg(relay,'cross back to relay');
  const view=await leg({x:270,y:720,z:-253},'walk to relay outlook');
  const sight=await verifyUpperPrompt();
  assert.equal(sight?.action,'观景');
  await press(prompt);
  await wait(text=>document.body.innerText.includes(text),sight.text,6000);
  await settle();
  assert(gap(view,await state())<.12);
  assert.equal(await dialog.count(),0);
  result.lookout=sight.id;
  await leg(relay,'return to bridge approach');

  phase('moving through both bridge lamps');
  await page.evaluate(()=>window.__lampQA.begin());
  const jade=await leg(route[1],'walk to jade');
  result.bridge=inspectTrace(await page.evaluate(()=>window.__lampQA.finish()),upperPrompt,bridge);
  const second=await saved(3,jade,true);
  assert.equal(second.game.xp-before.game.xp,15,'one first island visit only');
  const stop=await leg(bridge[0],'bridge stop',true,true);
  await expectedSite(bridge[0]);
  await solve(bridge[0],relay.bit,'player');
  assert.deepEqual(resources(await saved(3,stop,true)),resources(second),'bridge play rewarded');
  const back=await leg(high,'return to port');
  assert.equal((await verifyUpperPrompt())?.action,'返回地表');
  assert.deepEqual(resources(await saved(3,back,true)),resources(second),'return paid twice');
  result.back=point(back);

  await trip('down');
  await prompt.filter({hasText:'乘风上行'}).waitFor();
  const after=await saved(3,low,false);
  assert.deepEqual(resources(after),resources(second));
  assert.equal(await dialog.count(),0);
  assert.equal(await page.evaluate(()=>window.__worldPerf.activeLamp),null);
  const inputs=await page.evaluate(()=>window.__lampQA.inputs);
  result.trusted=inputs.filter(input=>input===(touch?'touch':'mouse')).length;
  assert(result.trusted>=9,'missing trusted lamp and travel inputs');
  result.resourcesStable=true;
}

await runSkyCheck({install,afterLift,selfTest});
