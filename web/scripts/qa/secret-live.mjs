// From web/ (Node 24) run node scripts/qa/secret-live.mjs --url http://127.0.0.1:4173/ [--touch] [--all] [--json FILE]
// CPU-only checks: node --single-threaded scripts/qa/secret-live.mjs --self-test
// No imported save or world mutations beyond shortening the journeys. Work
// out the answers from the displayed clues, never the game's solution fields.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const argv=process.argv.slice(2);
const {values:args}=parseArgs({
  args:argv.map((v,i)=>v==='--json' && (!argv[i+1] || argv[i+1].startsWith('--'))?'--json=-':v),
  options:{url:{type:'string'},touch:{type:'boolean'},all:{type:'boolean'},json:{type:'string'},
    'self-test':{type:'boolean'},'executable-path':{type:'string'},headed:{type:'boolean'}},
});
const load=name=>import(pathToFileURL(resolve('src/world',name+'.ts')).href);
const {SECRET_SITES:sites}=await load('graph/secretSites');
const {TREASURE_REGIONS}=await load('rpg/treasureSites');
const {ITEM_STACK_MAX,itemById,createStartingInventory}=await load('state/items');
const regions={...TREASURE_REGIONS,sky:{name:'天空之城'}};
const themes={prism:'折光虹',beacon:'灯号',trail:'足印宝藏',garden:'花蝶',chime:'风铃',pond:'跃鲤'};
const gifts={prism:'frostbud',beacon:'emberroot',trail:'sunberry',garden:'mistleaf',chime:'starcap',pond:'tidesalt'};
const prompts={prism:'折光寻虹',beacon:'回应灯号',trail:'循迹寻宝',garden:'唤蝶开花',chime:'拨响风铃',pond:'引鱼跃水'};
// Dry approaches surveyed in secret-sites.mjs. On the last sky island the
// walk starts at the bend south-east of the tree, clear of its trunk.
const starts={
  harbor:[[-49.5,-23],[-94.521,-6.433],[-63.5,-27.8],[-37.3,-7.8],[-32.8,82.9],[-76.079,14.733]],
  falls:[[205.567,213.979],[197.2,319.2],[196.3,100.5],[223.2,-38.8],[232.9,402.9],[207.567,-44.121]],
  orchard:[[-376.4,351.7],[-307.9,251.8],[-407.8,379.9],[-250.8,120.9],[-296.3,120.7],[-376.8,157.2]],
  dunes:[[463.579,228.667],[511.4,331.7],[439.779,126.467],[861.6,274.3],[895.2,321.2],[358.4,254.6]],
  whale:[[727.6,-551.5],[-55.7,-545.5],[-385.9,-533.9],[256.7,-335.6],[239.6,-538.7],[-147.1,-106.2]],
  shore:[[234.1,540.7],[627.3,548.3],[612,477],[-45.1,535.1],[-60.3,460.5],[220.9,561.2]],
  crown:[[800.2,157.4],[754.479,-55.933],[656.9,74.2],[668.4,-78.4],[761.1,-195.9],[773.8,-63.5]],
  sky:[[322,-330],[276,-243],[187,-126],[72,-185],[101,-285],[234,-351]],
};
function approachPoint(site) {
  const [x,z]=starts[site.region][Object.keys(themes).indexOf(site.kind)];
  const yaw=Math.atan2(x-site.x,z-site.z);
  assert(Math.hypot(x-site.x,z-site.z)>6.9);
  return {x,z,yaw,sky:site.y!=null};
}
const touch=!!args.touch, all=!!args.all;
const viewport=touch?{width:844,height:390}:{width:1440,height:900};
const itinerary=sites.filter(s=>all||s.region==='harbor');
const cpu=!!args['self-test'];
const report={ok:false,profile:cpu?'self-test':touch?'touch':'desktop',all,
  viewport,stage:'setup',transactions:[],cancellations:[],replays:[],tracks:[],completedRegions:[],
  reloads:0,approaches:[],receipts:[],inputs:{keys:0,taps:0,clicks:0},errors:[]};
const seq=n=>Array.from({length:n},(_,i)=>i);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const steps=(a,b,w)=>Math.abs(a%w-b%w)+Math.abs(Math.floor(a/w)-Math.floor(b/w));
const ids=(region)=>sites.filter(s=>s.region===region).map(s=>s.id);
const repeatText=site=>site.name+' · 已收录，随时可以再来。';
const goal=(site,visited,bag={})=>{
  assert(!visited.includes(site.id));
  const next=[...visited,site.id];
  const region=ids(site.region).every(id=>next.includes(id));
  const complete=next.length===sites.length;
  const gift=gifts[site.kind],full=(bag[gift]??0)>=ITEM_STACK_MAX;
  const xp=18+(region?42:0)+(complete?160:0);
  const cores=6+(full?4:0)+(region?30:0)+(complete?120:0);
  const note=complete?'集齐全部奇遇':region?'此地六枚印章集齐':site.name;
  const material=full?'材料已满，折合 4 枚计入晶核':itemById(gift).name+' ×1';
  const text=note+' · 经验 +'+xp+' · 晶核 +'+cores+' · '+material;
  return {region,complete,xp,cores,gift,full,text};
};
const balances=g=>({secrets:g.secrets??[],xp:g.xp??0,cores:g.cores??0,bag:g.inventory??createStartingInventory()});
const credited=(before,site,reward)=>({
  secrets:[...before.secrets,site.id],
  xp:before.xp+reward.xp,cores:before.cores+reward.cores,
  bag:reward.full?before.bag:{...before.bag,[reward.gift]:(before.bag[reward.gift]??0)+1},
});

function notch(value,hint) {
  if(hint==='已对齐')return value;
  const m=/^(下移|上移|展开|收拢)(\d+) 格$/.exec(hint);
  assert(m,'Unknown lens hint '+hint);
  return value+(m[1]==='下移'||m[1]==='展开'?1:-1)*Number(m[2]);
}
function possible(clues) {
  return seq(15).filter(i=>clues.every(([cell,d])=>steps(i,cell,5)===d));
}
function flowers(bed,start) {
  function search(path) {
    if(path.length===bed.length)return path;
    for(const i of bed)if(!path.includes(i)&&steps(i,path.at(-1),4)===1) {
      const found=search([...path,i]);
      if(found)return found;
    }
  }
  const route=search([start]);
  assert(route && bed.includes(start),'No valid flower path');
  return route;
}
// The fish launches from (28,139). Fit the falling half of the parabola
// through the visible hoop using only positions reachable by the arrow keys.
function aimAtHoop(hoop) {
  let best;
  for(let x=204;x<=340;x+=8) {
    const t=(hoop.x-28)/(x-28);
    if(t<.52 || t>.93)continue;
    for(let y=19;y<=99;y+=8) {
      const error=Math.abs(139-4*(139-y)*t*(1-t)-hoop.y);
      const cost=error+Math.abs(t-.72)*8;
      if(!best || cost<best.cost)best={x,y,error,cost};
    }
  }
  assert(best?.error<7,'No reachable descending trajectory');
  return best;
}

// Run the real settlement code against isolated, in-memory records. This
// module hook exists only in the CPU process. Browser runs always start empty.
async function checkRewards() {
  const {registerHooks}=await import('node:module');
  const src=pathToFileURL(resolve('src')+'/');
  const moduleURL=js=>'data:text/javascript,'+encodeURIComponent(js);
  const memory=moduleURL('const slots=new Map();export let writes=0;'+
    'export function readSaveRecord(key){return structuredClone(slots.get(key))}'+
    'export function writeSaveRecord(key,v){writes++;slots.set(key,structuredClone(v))}');
  const hooks=registerHooks({resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
    if(!id.startsWith(src.href))return next(id,ctx);
    if(!/\.[cm]?[jt]sx?$|\.json$/.test(id))id+='.ts';
    if(id===new URL('app/appSave.ts',src).href)return {url:memory,shortCircuit:true};
    if(id.endsWith('/travellers.bind.json')&&!ctx.importAttributes?.type){
      const url=moduleURL('import data from '+JSON.stringify(id)+' with {type:"json"};export const {palettes}=data;');
      return {url,shortCircuit:true};
    }
    const resolved=next(id,ctx);
    return id.endsWith('.json')?{...resolved,importAttributes:{type:'json'}}:resolved;
  }});
  try{
    const {finishDiscovery,readGame}=await import('@/app/gameState');
    const storage=await import(memory);
    const metrics={first:0,fullStacks:0,repeated:0,regions:0,complete:0,overflow:0};
    function reject(id,text) {
      const saved=storage.readSaveRecord('game'),writes=storage.writes;
      assert.deepEqual(finishDiscovery(id),{first:false,regionComplete:false,allComplete:false,text});
      assert.equal(storage.writes,writes);
      assert.deepEqual(storage.readSaveRecord('game'),saved);
    }
    const start=readGame();
    assert.equal(ITEM_STACK_MAX,99);
    for(const full of [false,true]) {
      const inventory={...start.inventory};
      if(full)for(const id of Object.values(gifts))inventory[id]=ITEM_STACK_MAX;
      storage.writeSaveRecord('game',{...start,inventory});
      for(const site of sites) {
        const baseline=balances(readGame());
        const reward=goal(site,baseline.secrets,baseline.bag);
        assert.equal(reward.full,full);
        const writes=storage.writes;
        assert.deepEqual(finishDiscovery(site.id),{first:true,regionComplete:reward.region,
          allComplete:reward.complete,text:reward.text});
        assert.equal(storage.writes,writes+1);
        assert.deepEqual(balances(storage.readSaveRecord('game')),credited(baseline,site,reward));
        reject(site.id,repeatText(site));
        metrics.first++;metrics.repeated++;
        metrics.fullStacks+=Number(full);metrics.regions+=Number(reward.region);metrics.complete+=Number(reward.complete);
      }
      assert.deepEqual([readGame().xp-start.xp,readGame().cores-start.cores],[1360,full?840:648]);
    }
    // Test both integer limits independently at each reward boundary.
    for(const index of [0,5,47]) {
      const site=sites[index],secrets=sites.slice(0,index).map(s=>s.id);
      const delta=goal(site,secrets,start.inventory);
      for(const field of ['xp','cores']) {
        const amount=Number.MAX_SAFE_INTEGER-delta[field]+1;
        storage.writeSaveRecord('game',{...start,secrets,[field]:amount});
        assert.equal(readGame()[field],amount);
        reject(site.id,field==='xp'?'经验将超出存档上限，奖励尚未领取。':'碎片将超出存档上限，请先在商店购买补给。');
        metrics.overflow++;
      }
    }
    reject('secret-unknown','这里的线索已随风散去。');
    assert.deepEqual(metrics,{first:96,fullStacks:48,repeated:96,regions:16,complete:2,overflow:6});
    return metrics;
  }finally{hooks.deregister();}
}

async function selfTest() {
  const rules=await load('ui/secretGames');
  const seen=new Set();
  const metrics={sites:0,arrangements:0,leaps:0,paths:0,clues:0,xp:0,cores:0};
  for(const site of sites) {
    const {x,z,yaw}=approachPoint(site);
    const range=Math.hypot(x-site.x,z-site.z);
    assert(dist(site,{x:x-range*Math.sin(yaw),z:z-range*Math.cos(yaw)})<.001);
    assert(!seen.has(site.id)&&themes[site.kind]&&regions[site.region]);
    const reward=goal(site,[...seen]);
    metrics.sites++;metrics.xp+=reward.xp;metrics.cores+=reward.cores;
    seen.add(site.id);
    for(let variant=0;variant<3;variant++) {
      const rng=rules.randomFor(site.id,variant);
      if(site.kind==='prism') {
        const {start,target}=rules.prismSetup(rng);
        const lens={...start};
        for(const k of ['axis','spread']) {
          const d=target[k]-start[k];
          const hint=(k==='axis'?(d>0?'下移':'上移'):(d>0?'展开':'收拢'))+Math.abs(d)+' 格';
          lens[k]=notch(lens[k],hint);
        }
        assert.equal(rules.prismAccuracy(lens,target),1);
      }else if(site.kind==='beacon') {
        const code=rules.beaconCode(rng);
        assert.equal(rules.reply(code,0,(code[0]+1)%3),0);
        assert.equal(code.reduce((n,c)=>rules.reply(code,n,c),0),code.length);
      }else if(site.kind==='trail') {
        const {den,cache}=rules.cacheSite(rng);
        const clues=[[den,steps(den,cache,5)]];
        while(clues.at(-1)[1]) {
          const cells=possible(clues);
          assert.deepEqual(cells,rules.possibleSites(cache,clues.map(c=>c[0])));
          clues.push([cells[0],steps(cells[0],cache,5)]);
          assert(clues.length<=15);
        }
        assert.equal(clues.at(-1)[0],cache);metrics.clues+=clues.length;
      }else if(site.kind==='garden') {
        const bed=rules.flowerRoute(rng);
        const path=flowers([...bed].sort((a,b)=>a-b),bed[0]);
        assert.deepEqual(path.slice(1).reduce((p,c)=>rules.pollinate(bed,p,c),[bed[0]]),path);
        metrics.paths++;
      }else if(site.kind==='chime') {
        assert.equal(rules.chimeBeats(rng).length,4);
        assert(!rules.beatOpen(.1) && rules.beatOpen(.67));
      }else for(const {hoop} of rules.lilyHoops(rng)) {
        const aim=aimAtHoop(hoop);
        for(const dx of [-1,0,1])for(const dy of [-1,0,1])
          assert.equal(rules.leapResult({x:aim.x+dx,y:aim.y+dy},hoop),'穿环');
        metrics.leaps++;
      }
      metrics.arrangements++;
    }
  }
  for(const region of Object.keys(regions))assert.deepEqual(sites.filter(s=>s.region===region).map(s=>s.kind),Object.keys(themes));
  assert.deepEqual([metrics.sites,metrics.arrangements,metrics.xp,metrics.cores],[48,144,1360,648]);
  report.rules=metrics;
  report.rewards=await checkRewards();
}

async function game(page,dialog,site,partial,replay,hit,key) {
  const q=s=>dialog.locator(s);
  const progress=async n=>{
    await q('[role=progressbar][aria-valuenow="'+Math.round(n*100)+'"]').waitFor();
    assert(Math.abs(Number(await dialog.getAttribute('data-progress'))-n)<.0001);
  };
  const arrows=async (n,pos,neg)=>{
    for(let i=0;i<Math.abs(n);i++)await key(n>0?pos:neg);
  };
  async function choose(type,index,width) {
    const target=q('[data-'+type+'="'+index+'"]');
    if(touch)return hit(target);
    const start=Number(await q('[data-'+type+']:focus').getAttribute('data-'+type));
    await arrows(index%width-start%width,'ArrowRight','ArrowLeft');
    await arrows(Math.floor(index/width)-Math.floor(start/width),'ArrowDown','ArrowUp');
    assert(await target.evaluate(b=>b===document.activeElement));
    await key('Enter');
  }
  const tip=q('.secret-tip');
  if(site.kind==='prism') {
    for(const k of ['axis','spread']) {
      const slider=q('[data-control='+k+']');
      const value=Number(await slider.inputValue());
      const target=notch(value,await slider.getAttribute('aria-valuetext'));
      assert.notEqual(target,value);
      if(touch) {
        const box=await slider.boundingBox();
        const x=13.5+(box.width-27)*target/Number(await slider.getAttribute('max'));
        await hit(slider,{position:{x,y:box.height/2}});
      }else{
        if(k==='spread')await key('Tab');
        assert(await slider.evaluate(node=>document.activeElement===node));
        await arrows(target-value,'ArrowRight','ArrowLeft');
      }
      if(k==='axis') {
        assert.equal(Number(await slider.inputValue()),target);
        assert.equal(await slider.getAttribute('aria-valuetext'),'已对齐');
        if(partial)return;
      }
    }
  }else if(site.kind==='beacon') {
    const stage=q('[data-phase]');
    await hit(q('[data-replay]'));
    const pads=[];
    let total=1;
    for(let i=1;i<=total;i++){
      const event=await tip.filter({hasText:new RegExp('^'+i+' / ')}).innerText();
      const clock=/^(\d+) \/ ([45])\s+([月日星])灯$/.exec(event);
      assert(clock,'Invalid lamp clue');
      total=Number(clock[2]);
      const pad='月日星'.indexOf(clock[3]);
      assert.equal(await stage.getAttribute('data-light'),String(pad));
      pads.push(pad);
    }
    await q('[data-phase=answer]').waitFor();
    const signal=i=>touch?hit(q('[data-pad="'+i+'"]')):key(String(i+1));
    if(partial) {
      await signal((pads[0]+1)%3);
      assert.match(await tip.innerText(),/次序有误/);
      await progress(0);
    }
    for(const [i,pad] of pads.entries()) {
      await signal(pad);
      if(i+1<total)await progress((i+1)/total);
      if(partial)return;
    }
  }else if(site.kind==='trail') {
    for(let i=0;i<15;i++) {
      const cells=await q('[data-cell]').evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label')));
      const clues=cells.flatMap((label,c)=>{
        const m=/相距(\d+)步/.exec(label);
        return m?[[c,Number(m[1])]]:[];
      });
      assert.equal(clues.length,i+1);
      const dig=q('[data-dig]');
      if(clues.some(c=>c[1]===0)) {
        await progress(.9);
        if(touch)await hit(dig);
        else {await q('[data-dig]:focus').waitFor();await key('Enter');}
        return;
      }
      assert(await dig.isDisabled());
      const valid=possible(clues);
      assert.deepEqual(cells.flatMap((label,c)=>label.endsWith('闻一闻')?[c]:[]),valid);
      await choose('cell',valid[0],5);
      if(partial)return;
    }
    throw Error('Trail exceeded 15 cells');
  }else if(site.kind==='garden') {
    const beds=await q('[data-flower]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
    const start=beds.findIndex(s=>s.endsWith('蝴蝶'));
    const route=flowers(beds.flatMap((s,i)=>s.endsWith('石头')?[]:[i]),start);
    if(replay){
      await choose('flower',route[1],4);
      await progress(1/(route.length-1));
      if(touch)await hit(q('[data-back]'));else await key('Backspace');
      await progress(0);
    }
    for(let i=1;i<route.length;i++) {
      await choose('flower',route[i],4);
      if(i+1<route.length)await progress(i/(route.length-1));
      if(partial)return;
    }
  }else if(site.kind==='chime') {
    if(replay && await q('.secret-key').getAttribute('aria-pressed')==='false')await hit(q('.secret-key'));
    for(const i of seq(4)) {
      // Poll the visible cue once per animation frame. A locator's backoff
      // can return at the very end of the shortest 324 ms scoring window.
      await page.waitForFunction(count=>{
        const d=document.querySelector('dialog.secret-frame');
        const button=d?.querySelector('[data-strike]');
        return button?.dataset.hit==='true' && button.dataset.count===String(count)
          && !!d.querySelector('.secret-tip')?.textContent.includes('敲铃');
      },i,{polling:'raf',timeout:6500});
      if(touch)await hit(q('[data-strike][data-count="'+i+'"][data-hit=true]'));
      else await key('Space');
      if(i<3)await progress((i+1)/4);
      if(partial)return;
    }
  }else if(site.kind==='pond') {
    for(const i of seq(3)) {
      const pool=q('.secret-pool[data-round="'+i+'"][data-flying=false]');
      await pool.waitFor();
      const hoop=await pool.locator('ellipse[rx="9"][ry="22"]').evaluate(n=>{
        const m=n.parentElement.transform.baseVal.getItem(0).matrix;
        return {x:m.e,y:m.f};
      });
      const aim=aimAtHoop(hoop);
      if(touch) {
        const box=await pool.boundingBox();
        await hit(pool,{position:{x:box.width*aim.x/360,y:box.height*aim.y/168}});
      }else{
        assert(await pool.evaluate(node=>document.activeElement===node));
        const [x,y]=(await pool.getAttribute('data-pond-aim')).split(',').map(Number);
        await arrows((aim.x-x)/8,'ArrowRight','ArrowLeft');
        await arrows((aim.y-y)/8,'ArrowDown','ArrowUp');
      }
      assert.equal(await pool.getAttribute('data-ready'),'true');
      assert.match(await tip.innerText(),/已对准/);
      if(touch)await hit(q('[data-jump]'));else await key('Space');
      if(i<2)await progress((i+1)/3);
      if(partial)return;
    }
  }else throw Error('Unexpected encounter');
}

async function run(page,url,committed) {
  const el=s=>page.locator(s);
  const root=el('.world.world--adventure[data-game-mode=adventure]');
  const book=el('dialog.secret-journal');
  const panel=el('dialog.secret-frame');
  const field=page.getByRole('region',{name:'野外探索目标',exact:true});
  const prompt=site=>el('button.world__interact-prompt').filter({hasText:site.name}).filter({hasText:prompts[site.kind]});
  const wait=(fn,value,timeout=15000)=>page.waitForFunction(fn,value,{timeout});
  const position=()=>page.evaluate(()=>{
    const {x,y,z,heading,skyHigh}=window.__worldPerf;
    return {x,y,z,heading,skyHigh};
  });
  async function key(name) {
    await page.keyboard.press(name);
    report.inputs.keys++;
  }
  async function hit(target,options) {
    if(touch){await target.tap(options);report.inputs.taps++;}
    else {await target.click(options);report.inputs.clicks++;}
  }
  const visited=[];
  async function saved(accept=()=>true) {
    const until=Date.now()+17500;
    do {
      const slot=await page.evaluate(committed);
      if(slot && accept(slot)) {
        assert.equal(slot.schema,1);
        assert(!slot.game.legacyGateAccess && !slot.game.legacyLearningPath);
        return slot;
      }
      await page.waitForTimeout(115);
    }while(Date.now()<until);
    throw Error('Missing committed transaction at '+report.stage);
  }
  const ledger=slot=>balances(slot.game);
  async function receipt(site,text,region=false,replay=false) {
    // The decorative glyph is separate from the announced reward. Allow the
    // entrance animation to finish before checking visibility and wrapping.
    const node=el('.world__secret-receipt[role=status][aria-live=polite]');
    await wait(expected=>{
      const n=document.querySelector('.world__secret-receipt'),label=n?.querySelector('strong');
      if(!label || label.textContent!==expected || Number(getComputedStyle(n).opacity)<.9)return false;
      return [n,label].every(part=>{
        const b=part.getBoundingClientRect();
        return part.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
          b.width>0 && b.height>0 && b.left>=-.5 && b.top>=-.5 &&
          b.right<=innerWidth+.5 && b.bottom<=innerHeight+.5 &&
          part.scrollWidth<=part.clientWidth+1 && part.scrollHeight<=part.clientHeight+1;
      });
    },text,4800);
    assert.equal(await node.getAttribute('data-complete'),String(region));
    const actual=(await node.locator('strong').innerText()).trim().replace(/\s+/g,' ');
    assert.equal(actual,text);
    report.receipts.push({id:site.id,replay,text:actual});
  }
  async function boot(reload=false) {
    if(reload){await page.reload({waitUntil:'domcontentloaded'});report.reloads++;}
    else await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await root.waitFor({timeout:150000});
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      typeof window.__worldPlacePlayer==='function' && !document.querySelector('.world__loading,.world__crossing'),null,155000);
    await el('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
    assert.notEqual(await root.getAttribute('data-playtest'),'true');
    assert.deepEqual(report.errors,[]);
  }
  async function menu() {
    const toggle=el('.world__travel-toggle').first();
    if(await toggle.isVisible() && await toggle.getAttribute('aria-expanded')!=='true')await hit(toggle);
    const entry=el('#world-travel-actions button[aria-label="奇遇集章册"]');
    await entry.waitFor();
    assert.equal((await entry.locator('.field-total').textContent()).trim(),visited.length+'/48');
    await hit(entry);
    await book.waitFor();
    assert(await book.evaluate(b=>b.matches(':modal')));
    assert.equal(await book.locator('h2').innerText(),'奇遇集章册');
    assert.equal((await book.locator('.sj-tally').textContent()).replace(/\s+/g,''),visited.length+'/48枚');
  }
  async function filter(label,id,name,group) {
    const done=group.filter(s=>visited.includes(s.id)).length;
    const total=group.length,complete=done===total;
    const counter=done+'/'+total;
    if(touch) {
      // Use the native select on a compact screen. Playwright drives the
      // control's public selection API, with no writes to React or the store.
      const select=book.locator('select[aria-label="'+label+'"]');
      await select.waitFor();
      assert.equal(await select.locator('option[value="'+id+'"]').textContent(),(complete?'✓ ':'')+name+' '+counter);
      await select.selectOption(id);
      assert.equal(await select.inputValue(),id);
    }else{
      const caption=name+' · '+counter+(complete?' · 已集齐':'');
      const button=book.locator('.sj-options[aria-label="'+label+'"]').getByRole('button',{name:caption,exact:true});
      assert.equal(await button.locator('.sj-badge').count(),Number(complete));
      await hit(button);
      assert.equal(await button.getAttribute('aria-pressed'),'true');
    }
  }
  async function route(site,closeOnly=false) {
    report.stage='journal '+site.id;
    await menu();
    const group=sites.filter(s=>s.region===site.region);
    await filter('地区',site.region,regions[site.region].name,group);
    const stamps=book.locator('.sj-stamp');
    assert.equal(await stamps.count(),6);
    assert.equal(await book.locator('.sj-stamp[data-earned=true]').count(),group.filter(s=>visited.includes(s.id)).length);
    await filter('主题',site.kind,themes[site.kind],sites.filter(s=>s.kind===site.kind));
    const earned=visited.includes(site.id);
    assert.equal(await stamps.count(),1);
    assert.equal(await stamps.getAttribute('aria-pressed'),'true');
    assert.equal(await stamps.getAttribute('data-region'),site.region);
    assert.equal(await stamps.getAttribute('data-earned'),String(earned));
    assert.equal(await book.locator('.sj-copy h3').textContent(),earned?site.name:'旅途线索');
    assert.equal(await book.locator('.sj-copy p').textContent(),site.hint);
    const track=book.locator('.sj-track');
    assert.equal((await track.textContent()).trim(),earned?'再去一次':'追踪线索');
    if(closeOnly) {
      await hit(book.getByRole('button',{name:'关闭奇遇集章册',exact:true}));
      await book.waitFor({state:'hidden'});
      return;
    }
    await hit(track);
    await book.waitFor({state:'hidden'});
    const slot=await saved(s=>s.checkpoint?.trackId===site.id);
    assert.deepEqual(ledger(slot).secrets,visited);
    if(!visited.length) {
      await boot(true);
      assert.equal((await saved()).checkpoint?.trackId,site.id);
    }
    await field.waitFor();
    const handle=field.locator('.field-guide__handle');
    if(await handle.isVisible() && await handle.getAttribute('aria-expanded')==='false')await hit(handle);
    const directions=field.locator('#field-directions');
    const title=await handle.isVisible()?handle:directions.locator('strong');
    await title.waitFor();
    await directions.locator('small').first().waitFor();
    assert((await title.innerText()).includes(site.name));
    const here=await position();
    if(site.y==null||here.skyHigh)assert((await directions.textContent()).includes(site.hint));
    const arrow=await el('.field-bearing').isVisible()?el('.field-bearing > svg'):field.locator('.world__objective-arrow');
    await arrow.waitFor();
    assert.match(await arrow.evaluate(n=>n.style.transform),/^rotate\(-?[\d.]+rad\)$/);
    report.tracks.push({id:site.id,earned,revision:slot.revision});
  }
  async function approach(site) {
    report.stage='walk '+site.id;
    const start=approachPoint(site);
    const skipped=dist(await position(),start);
    await page.evaluate(({x,z,yaw,sky})=>window.__worldPlacePlayer(x,z,yaw,undefined,undefined,sky),start);
    await wait(({x,z,sky})=>{
      const p=window.__worldPerf;
      return p.skyHigh===sky && Math.hypot(p.x-x,p.z-z)<.2;
    },start);
    const begin=await position();
    const before=dist(begin,site);
    assert(before>6.7 && Math.cos(begin.heading-start.yaw)>.98);
    assert(!await prompt(site).isVisible(),'Offered before approach');
    const selector=await el('.field-bearing').isVisible()?'.field-bearing__distance':'#field-directions strong span';
    const distanceLabel=label=>wait(([s,t])=>document.querySelector(s)?.textContent===t,[selector,label]);
    await distanceLabel(Math.round(before)+' m');
    const advance=()=>wait(({x,z})=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)<1.92,site,12500);
    if(touch) {
      const stick=el('.adventure-controls__stick:visible');
      await stick.waitFor();
      const r=await stick.boundingBox();
      const p={x:r.x+r.width/2,y:r.y+r.height/2,id:3,force:.8};
      assert(await stick.evaluate((n,p)=>n.contains(document.elementFromPoint(p.x,p.y)),p));
      const cdp=await page.context().newCDPSession(page);
      const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      try {
        await send('touchStart',p);
        await send('touchMove',{...p,y:p.y-r.height*.5});
        await advance();
      }finally {
        try{await send('touchEnd');}finally{await cdp.detach();}
      }
      await wait(()=>!document.querySelector('.adventure-controls__stick[data-active]'));
    }else{
      await page.keyboard.down('w');
      try{await advance();}finally{await page.keyboard.up('w');}
    }
    await prompt(site).waitFor();
    await distanceLabel('就在附近');
    const end=await position();
    assert(dist(begin,end)>4 && dist(end,site)<=3.1);
    if(site.y!=null)assert(Math.abs(end.y-site.y)<1.32);
    report.approaches.push({id:site.id,skipped,before,after:dist(end,site),walked:dist(begin,end)});
  }
  async function enter(site,replay=false) {
    const offer=prompt(site);
    await offer.waitFor();
    assert.equal((await offer.textContent()).includes('重游'),replay);
    if(touch)await hit(offer);else await key('f');
    await panel.waitFor();
    assert.equal(await panel.getAttribute('data-site'),site.id);
    assert.equal(await panel.getAttribute('data-secret'),site.kind);
    assert.equal(await panel.locator('h2').textContent(),site.name);
    assert.equal((await panel.locator('.secret-crown').textContent()).includes('重游'),replay);
    assert.equal(await panel.getAttribute('data-progress'),'0');
    await panel.locator('[data-entry]:focus').waitFor();
    await panel.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).filter(a=>a.animationName==='secret-arrival').map(a=>a.finished)));
    const visible=await panel.evaluate(n=>{
      const b=n.querySelector('.secret-plate').getBoundingClientRect();
      return n.matches(':modal') && b.left>=-.5 && b.top>=-.5 && b.right<=innerWidth+.5 && b.bottom<=innerHeight+.5;
    });
    assert(visible,'Encounter outside viewport');
  }
  await boot();
  const play=(s,partial=false,replay=false)=>game(page,panel,s,partial,replay,hit,key);
  for(const site of itinerary) {
    await route(site);
    await approach(site);
    const exercise=site.region==='harbor';
    await enter(site);
    const before=await saved(s=>s.checkpoint?.trackId===site.id&&dist(s.checkpoint,site)<=3.1);
    assert.equal(!!before.checkpoint.skyCapital,site.region==='sky');
    const baseline=ledger(before);
    assert.deepEqual(baseline.secrets,visited);
    if(exercise) {
      report.stage='cancel '+site.kind;
      await play(site,true);
      const progress=Number(await panel.getAttribute('data-progress'));
      assert(progress>0 && progress<1);
      if(touch)await hit(panel.locator('[data-leave]'));else await key('Escape');
      await panel.waitFor({state:'hidden'});
      await page.waitForTimeout(720);
      const cancelled=await saved();
      assert.deepEqual(ledger(cancelled),baseline);
      assert.equal(cancelled.checkpoint.trackId,site.id);
      report.cancellations.push({id:site.id,progress});
      await enter(site);
    }
    report.stage='first clear '+site.id;
    const reward=goal(site,visited,baseline.bag);
    assert.equal(reward.full,false,'Unexpectedly full inventory in a fresh game');
    await play(site);
    await panel.waitFor({state:'hidden'});
    await receipt(site,reward.text,reward.region);
    const after=await saved(s=>s.game.secrets?.includes(site.id)&&s.checkpoint&&!s.checkpoint.trackId);
    assert(after.revision>before.revision && dist(after.checkpoint,site)<=3.1);
    assert.equal(!!after.checkpoint.skyCapital,site.region==='sky');
    assert(after.game.inventory && Number.isFinite(after.game.xp) && Number.isFinite(after.game.cores));
    visited.push(site.id);
    const expected=credited(baseline,site,reward);
    assert.deepEqual(expected.secrets,visited);
    assert.deepEqual(ledger(after),expected);
    await field.waitFor({state:'detached'});
    report.transactions.push({id:site.id,revision:after.revision,...reward});
    if(reward.region)report.completedRegions.push(site.region);
    if(exercise) {
      report.stage='replay '+site.kind;
      await route(site);
      await enter(site,true);
      report.stage='repeat clear '+site.id;
      if(site.kind==='prism')await hit(panel.locator('[data-reroll]'));
      await play(site,false,true);
      await panel.waitFor({state:'hidden'});
      await receipt(site,repeatText(site),false,true);
      await field.waitFor({state:'detached'});
      const again=await saved(s=>s.checkpoint?.trackId!==site.id);
      await page.waitForTimeout(620);
      assert.deepEqual(ledger(again),expected);
      assert.deepEqual(ledger(await saved()),expected);
      report.replays.push(site.id);
    }
    if(reward.region) {
      await boot(true);
      const restored=await saved();
      assert(restored.revision>=after.revision);
      assert.deepEqual(ledger(restored),expected);
      assert(!restored.checkpoint?.trackId);
      assert.equal(!!restored.checkpoint?.skyCapital,site.region==='sky');
      await route(site,true);
    }
    assert.deepEqual(report.errors,[]);
  }
  assert.equal(report.transactions.length,all?48:6);
  assert.deepEqual(report.replays,ids('harbor'));
  assert.equal(report.receipts.length,report.transactions.length+report.replays.length);
  if(touch)assert(report.inputs.taps>report.receipts.length && !report.inputs.keys && !report.inputs.clicks);
  else assert(report.inputs.keys>report.receipts.length && report.inputs.clicks>0 && !report.inputs.taps);
  assert.deepEqual(report.cancellations.map(c=>c.id),ids('harbor'));
  assert.deepEqual(report.completedRegions,all?Object.keys(regions):['harbor']);
  assert.equal(report.transactions.at(-1).complete,all);
  report.xp=report.transactions.reduce((n,r)=>n+r.xp,0);
  report.cores=report.transactions.reduce((n,r)=>n+r.cores,0);
  assert.deepEqual([report.xp,report.cores],all?[1360,648]:[150,66]);
}

async function browserTest() {
  const url=new URL(args.url??'http://127.0.0.1:4173/');
  assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&/^https?:$/.test(url.protocol));
  assert(!url.username && !url.password);
  url.searchParams.set('playtest','0');
  url.hash='/world';
  const {chromium}=await import('playwright');
  const {committed}=await import('./adventure-save.mjs');
  const executablePath=args['executable-path']??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser=await chromium.launch({headless:!args.headed,...(executablePath?{executablePath}:{channel:'chrome'})});
  try {
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1,locale:'zh-CN'});
    page.setDefaultTimeout(18000);
    page.setDefaultNavigationTimeout(140000);
    page.on('pageerror',e=>report.errors.push(e.message.slice(0,225)));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,225));
    });
    await run(page,url,committed);
    assert.deepEqual(report.errors,[]);
  }finally{await browser.close();}
}

const started=Date.now();
try {
  if(cpu)await selfTest();
  else await browserTest();
  report.ok=true;
  if(!cpu)report.passed=true;
  report.stage='done';
}catch(error){
  if(!cpu)report.passed=false;
  report.failure=String(error).slice(0,600);
  process.exitCode=1;
}finally{
  report.elapsedMs=Date.now()-started;
  const json=JSON.stringify(report);
  if(args.json&&args.json!=='-'){
    await mkdir(dirname(args.json),{recursive:true});
    await writeFile(args.json,json+'\n');
  }
  console.log(json);
}
