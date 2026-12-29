// node --single-threaded scripts/qa/supply-live.mjs --self-test
// node scripts/qa/supply-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json report.json]
// One legacy adventure import in a new context. All purchases, selections,
// cancellations and deductions after that import use the ordinary controls.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { committed } from './adventure-save.mjs';

const raw = process.argv.slice(2);
const { values } = parseArgs({
  args: raw.map((arg, i) => arg === '--json' && (!raw[i+1] || raw[i+1].startsWith('--')) ? '--json=-' : arg),
  options: {
    url: {type:'string'}, json: {type:'string'}, touch: {type:'boolean'}, 'self-test': {type:'boolean'},
    headed: {type:'boolean'}, 'executable-path': {type:'string'},
  },
});
const touch = !!values.touch;
const cpu = !!values['self-test'];
const source = name => readFile(new URL('../../src/world/' + name, import.meta.url), 'utf8');
const { shops } = JSON.parse(await source('state/shopContent.json'));
const prices = new Map(shops.flatMap(shop => shop.entries.map(e => [e.itemId, e.price])));
const subject = 'supply-carp';
const offers = ['dust-exp', 'pattern-wind', 'pattern-tide', 'pattern-rock', 'bell-strong', 'seal-boss'];
const normal = 'bell-resonance';
const profile = {
  xp: 500, cores: 1000, travellerId: 'rowan', companions: {foundation: 1}, activeCompanion: 'foundation',
  inventory: {'heal-low':1},
  roster: {instances: [
    {uid:subject, speciesId:'scale-fry', nickname:'朝露', level:12, evs:{atk:4}, source:'wild'},
    {uid:'supply-fox', speciesId:'mist-fox', nickname:'云起', level:8, evs:{}, source:'wild'},
  ], party:[subject]},
};
const report = {
  passed:false, mode:cpu?'cpu':touch?'touch':'desktop', stage:'start', fixture:'two wild partners, no training or capture supplies',
  purchases:[], used:[], cancelled:[], defaults:[], layout:[], checkedTargets:0, clicks:0, errors:[],
};
const mark = text => { report.stage = text; };
const stock = (game, id) => game.inventory?.[id] ?? 0;
const pet = game => game.roster.instances.find(p => p.uid === subject);
const keys = [...offers, normal];
const snapshot = game => ({
  cores:game.cores, items:keys.map(id => stock(game,id)), training:game.petTraining ?? null,
  pets:game.roster.instances.map(p => [p.uid,p.speciesId,p.level,p.evs?.atk ?? 0]),
});

async function selfTest() {
  mark('contracts and narrow screen budgets');
  const {species} = JSON.parse(await source('rpg/petSpeciesExpanded.json'));
  const s = species[pet(profile).speciesId];
  assert.equal(s.element, '潮');
  assert.equal(s.evolveLevel, 14);
  assert(keys.every(id => prices.get(id) > 0 && !stock(profile, id)));
  assert(keys.reduce((n,id) => n + prices.get(id), 0) < profile.cores);
  const { default:postcss } = await import('postcss');
  const css = postcss.parse(await source('ui/training-supplies.css'));
  const fields = [];
  css.walkDecls(d => fields.push([d.parent.selector ?? '',d.prop,d.value]));
  for (const [selector,prop,value] of [
    ['.wild-encounter__odds-hint','display','block'],
    ['.pet-care__message','position','static'],
    ['.wild-encounter__item','min-height','44px'],
    ['button.btn','min-height','44px'],
    ['select','font-size','16px'],
    ['.dialog__body','overflow','auto'],
    ['.wild-encounter__items','grid-template-columns','repeat(auto-fit,minmax(min(83px,100%),1fr))'],
  ]) assert(fields.some(([k,p,v]) => k.includes(selector) && p === prop && v === value), selector+'/'+prop);
  const training = await source('ui/PetTrainingPanel.tsx');
  const wild = await source('ui/WildEncounterPanel.tsx');
  assert.match(training, /data-choice=\{stat\}/);
  assert.match(training, /data-supply=\{pending.offer.itemId\}/);
  assert.match(training, /data-ok=\{receipt.ok\}/);
  assert.match(wild, /data-item=\{option.id\}/);
  assert.match(wild, /<ItemArt id=\{option.id\}/);
  assert.match(wild, /items\.find\(item => item\.id === 'bell-resonance'\).*BARE_HAND_ID/);
  for (const [width,height,insetX,insetY] of [
    [320,568,12,20],[390,844,12,34],[568,320,12,10],[667,320,44,21],[844,390,47,21],
    [932,430,59,21],[768,1024,12,20],[1024,768,12,20],[1440,900,12,10],
  ]) {
    const short = height <= 520;
    const usable = width - 2*insetX - 2;
    const paper = Math.min(usable,short?860:540) - (short?16:52) - 9;
    const rail = short ? Math.max(144,paper*.3) + 10 : 0;
    const controls = paper - rail;
    const gap = short ? 5 : 6;
    const card = width<=620 ? 115 : short?83:92;
    const columns = Math.min(4,Math.max(1, Math.floor((controls + gap)/(card + gap))));
    const item = (controls - (columns-1)*gap)/columns;
    const page = Math.min(930,usable) - Math.max(24,Math.min(44,.04*width)) - 13;
    const stats = width>=800 ? 6 : width>620 ? 3 : 2;
    const statTile = (page - (stats-1)*8)/stats;
    const body = height - 2*insetY - 2 - 44 - 20;
    assert(item >= 80 && statTile >= 106 && (controls-7)/2 >= 100 && body > 160);
    assert((page-10)/3 >= 74);
    report.layout.push({width,height,columns,controlWidth:Math.floor(item),statWidth:Math.floor(statTile)});
  }
  mark('complete');
}

// Playwright executes this in the page. Include nested scrollports: a
// button can fit the viewport and still sit under a sticky status banner.
function inspect(target) {
  const box = target.getBoundingClientRect();
  const {width,height,left,right,top,bottom} = box;
  const inside = (x,y) => {
    const found = document.elementFromPoint(x,y);
    return found === target || target.contains(found);
  };
  const points = [[left+6,top+height/2],[right-6,top+height/2],[left+width/2,bottom-6]];
  const blocked = points.map(([x,y])=>!inside(x,y));
  const dialog = target.closest('.dialog');
  const body = target.closest('.dialog__body');
  const clipping = [dialog,body].filter(Boolean).some(n => {
    const b=n.getBoundingClientRect();
    return top<b.top-1 || left<b.left-1 || right>b.right+1 || bottom>b.bottom+1;
  });
  const overflow = [...(body?.querySelectorAll('.pet-training-panel,.pet-care__body,.pet-care__options,.wild-encounter,.wild-encounter__items,.wild-encounter__actions') ?? [])]
    .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>n.className);
  return {
    label:target.getAttribute('aria-label') ?? target.textContent.trim().slice(0,36),
    width,height,blocked,overflow,clipping,
    screen:left>=-1 && right<=innerWidth+1 && top>=-1 && bottom<=innerHeight+1,
  };
}

async function live(page,url) {
  const el = selector => page.locator(selector);
  const world = el('.world.world--adventure[data-game-mode=adventure]');
  const landing = el('.pc__landing');
  const shop = el('.merchant');
  const receipt = shop.locator('.mr-receipt');
  const training = el('.pc[data-page=training] .pet-training-panel');
  const encounter = el('.wild-encounter');
  const button = (root,name) => root.getByRole('button',{name,exact:true});
  const close = async () => tap(el('.overlay:not(.overlay--parked) > .dialog .dialog__head .icon-btn:visible'));
  const wait = (test,arg,timeout=20000) => page.waitForFunction(test,arg,{timeout});
  const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
  async function load(reload=false) {
    if (reload) await page.reload({waitUntil:'domcontentloaded'});
    else await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await world.waitFor({timeout:150000});
    await wait(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'),null,150000);
    await el('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
    assert.notEqual(await world.getAttribute('data-playtest'),'true');
    assert.deepEqual(report.errors,[]);
  }
  async function saved(check = () => true) {
    const end = Date.now()+20000;
    let slot;
    do {
      slot = await page.evaluate(committed);
      if (slot?.game?.roster?.instances?.some(p => p.uid === subject) && check(slot.game)) {
        assert.equal(slot.schema,1);
        return slot;
      }
      await page.waitForTimeout(100);
    } while (Date.now()<end);
    throw Error('Missing committed save at '+report.stage+' '+JSON.stringify(slot?.game?.inventory));
  }
  async function tap(target, position) {
    if (touch) await target.tap({position});
    else await target.click({position});
    report.clicks++;
  }
  async function check(target) {
    await target.waitFor();
    await target.evaluate(async node => {
      const dialog=node.closest('.dialog');
      if (dialog) await Promise.all(dialog.getAnimations().filter(a=>a.animationName==='dialog-in').map(a=>a.finished));
      node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    });
    await frame();
    const state=await target.evaluate(inspect);
    const issue=JSON.stringify(state);
    assert(state.width>=43.95 && state.height>=43.95 && state.screen && !state.clipping,issue);
    assert.deepEqual(state.blocked,[false,false,false],issue);
    assert.deepEqual(state.overflow,[],issue);
    report.checkedTargets++;
    return state;
  }
  async function use(target,edge='bottom') {
    const {width,height}=await check(target);
    const x=edge==='left'?6:edge==='right'?width-6:width/2;
    await tap(target,{x,y:edge==='bottom'?height-6:height/2});
  }
  async function menu(name) {
    const dial=el('.world__travel-toggle').first();
    if (await dial.getAttribute('aria-expanded')!=='true') await tap(dial);
    await tap(el('#world-travel-actions button[aria-label^="'+name+'"]'));
  }
  async function center(id) {
    if (!await landing.isVisible()) await menu('伙伴中心');
    await tap(landing.locator('.pc__tab[data-page="'+id+'"]'));
  }
  async function purchase(id) {
    mark('buy '+id);
    const before=await saved();
    const price=prices.get(id);
    assert.equal(stock(before.game,id),0);
    const entry=shop.locator('.mr-entry[data-item="'+id+'"]');
    await tap(entry);
    await receipt.waitFor();
    assert.equal(await entry.getAttribute('aria-pressed'),'true');
    const submit=receipt.locator('button.mr-primary');
    assert.match(await submit.getAttribute('aria-label'),/^购买/);
    assert.equal(Number(await receipt.locator('.mr-ledger .mr-price').innerText()),price);
    await use(submit);
    await receipt.locator('.mr-notice[data-ok=true]').waitFor();
    const after=await saved(g=>stock(g,id)===1);
    assert(after.revision>before.revision);
    assert.equal(before.game.cores-after.game.cores,price);
    const expected=snapshot(before.game);
    expected.cores-=price;
    expected.items[keys.indexOf(id)]=1;
    assert.deepEqual(snapshot(after.game),expected);
    report.purchases.push({id,price,revision:after.revision});
    const back=receipt.locator('.mr-back');
    if (await back.isVisible()) await tap(back);
  }
  async function supply(choice,id,change,edge) {
    mark('training '+choice);
    const card=training.locator('button[data-choice="'+choice+'"]');
    const pending=training.locator('section[data-supply="'+id+'"]');
    const supply=training.locator('section[aria-label="道具培养"]');
    const before=await saved();
    const expected=snapshot(before.game);
    assert.equal(stock(before.game,id),1);
    await use(card,edge);
    await pending.waitFor();
    assert.match(await pending.innerText(),/×1，背包剩余 0/);
    assert.equal(await pending.locator('svg.item-art').count(),1);
    assert.equal(await pending.locator('.supply-rare').count(),id==='dust-exp'?0:1);
    const cancel=button(pending,'取消');
    await wait(() => document.activeElement?.textContent === '取消');
    assert.deepEqual(snapshot((await saved()).game),expected);
    await use(cancel,'left');
    await supply.waitFor();
    await wait(key => document.activeElement?.getAttribute('data-choice') === key,choice);
    assert.deepEqual(snapshot((await saved()).game),expected);
    report.cancelled.push(id);
    await use(card,edge);
    await use(button(pending,'确认使用'),'right');
    const notice=supply.locator('output[data-ok=true]');
    await notice.waitFor();
    assert.match(await notice.innerText(),/−1/);
    await wait(() => document.activeElement?.matches('output[data-ok=true]'));
    assert.deepEqual((await notice.evaluate(inspect)).blocked,[false,false,false]);
    const after=await saved(g=>stock(g,id)===0);
    assert(after.revision>before.revision);
    expected.items[keys.indexOf(id)]=0;
    const record=expected.pets.find(([uid])=>uid===subject);
    change(record);
    assert.deepEqual(snapshot(after.game),expected);
    assert.equal(await card.count(),0);
    report.used.push({id,revision:after.revision,level:pet(after.game).level,attack:pet(after.game).evs.atk});
  }
  async function field(fallback) {
    mark('wild selection '+fallback);
    const start=await saved();
    await menu('野外探索');
    await tap(el('.survey-map__site[data-site="qinglan-meadow"]'));
    await encounter.waitFor();
    const item=id=>encounter.locator('button[data-item="'+id+'"]');
    const selected=encounter.locator('.wild-encounter__item[aria-pressed=true]');
    const count=fallback==='bare-hand'?3:4;
    assert.equal(await selected.getAttribute('data-item'),fallback);
    assert.equal(await encounter.locator('.wild-encounter__item').count(),count);
    assert.equal(await encounter.locator('.wild-encounter__items svg.item-art').count(),count-1);
    assert.equal(await encounter.locator('.wild-encounter__item[data-rare]').count(),2);
    report.defaults.push(fallback);
    const hint=encounter.locator('.wild-encounter__odds-hint');
    await hint.waitFor();
    assert((await hint.innerText()).includes(count===3?'徒手不消耗道具':'成功才消耗共鸣铃铛'));
    await check(item(fallback));
    await use(item('seal-boss'),'left');
    assert.equal(await selected.getAttribute('data-item'),'seal-boss');
    assert.match(await hint.innerText(),/珍稀[\s\S]*成功才消耗首领印记/);
    await use(item('bell-strong'),'right');
    assert.equal(await selected.getAttribute('data-item'),'bell-strong');
    await check(encounter.locator('.wild-encounter__actions .btn--primary'));
    await check(encounter.locator('[data-partner-battle]'));
    await close();
    await encounter.waitFor({state:'hidden'});
    const after=await saved(g=>(g.roster.encounterSeq??0)>(start.game.roster.encounterSeq??0));
    assert.deepEqual(snapshot(after.game),snapshot(start.game));
    report.cancelled.push('capture '+fallback);
  }

  mark('adventure import');
  await load();
  const initial=await saved();
  assert.deepEqual(snapshot(initial.game),snapshot(profile));
  await center('shop');
  for (const id of offers) await purchase(id);
  await close();
  await landing.waitFor();
  if (touch) await page.setViewportSize({width:667,height:320});
  await center('training');
  mark('supply preview');
  await check(training.locator('select'));
  assert.equal(await training.locator('select').inputValue(),subject);
  await use(button(training,'道具培养'),'right');
  assert.equal(await training.locator('.supply-stat').count(),6);
  assert.equal(await training.locator('svg.item-art').count(),4);
  for (const id of ['pattern-wind','pattern-rock']) {
    const wrong=training.locator('button[data-supply="'+id+'"]');
    assert(await wrong.isDisabled());
    assert.match(await wrong.innerText(),/仅适合/);
    await check(wrong);
  }
  await supply('atk','dust-exp',record=>record[3]+=20,'left');
  await supply('pattern-tide','pattern-tide',record=>record[2]+=2,'right');
  await close(); await landing.waitFor(); await close();
  await field('bare-hand');
  if (touch) await page.setViewportSize({width:844,height:390});
  await center('shop');
  await purchase(normal);
  await close(); await landing.waitFor(); await close();
  await field(normal);

  mark('reload and inspect');
  const expected=snapshot((await saved()).game);
  await load(true);
  const reloaded=await saved();
  assert.deepEqual(snapshot(reloaded.game),expected);
  await center('training');
  await training.waitFor();
  assert.match(await training.locator('.card__head').innerText(),/Lv\.14/);
  await use(button(training,'道具培养'));
  assert.equal(await training.locator('button[data-choice=atk],button[data-supply=pattern-tide]').count(),0);
  assert.equal(await training.locator('button[data-supply]:disabled').count(),2);
  assert.deepEqual(report.errors,[]);
  mark('complete');
}

let browser;
try {
  if (cpu) await selfTest();
  else {
    const url=new URL(values.url ?? 'http://127.0.0.1:4173/');
    assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
    url.searchParams.set('playtest','0');
    url.hash='/world';
    const { chromium }=await import('playwright');
    const exe=values['executable-path'] ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    browser=await chromium.launch({headless:!values.headed,...(exe?{executablePath:exe}:{channel:'chrome'})});
    const viewport=touch?{width:844,height:390}:{width:1440,height:900};
    const context=await browser.newContext({
      viewport,screen:viewport,deviceScaleFactor:1,isMobile:touch,hasTouch:touch,locale:'zh-CN',
      storageState:{cookies:[],origins:[{origin:url.origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(profile)}]}]},
    });
    const page=await context.newPage();
    page.setDefaultTimeout(25000);
    page.on('pageerror',e=>report.errors.push(report.stage+' '+e.message));
    page.on('console',m=>{
      if (m.type()==='error'||/GL_INVALID|context lost/i.test(m.text())) report.errors.push(report.stage+' '+m.text().slice(0,200));
    });
    await live(page,url);
  }
  report.passed=true;
} catch (e) {
  report.failure=String(e);
  throw e;
} finally {
  await browser?.close();
  const text=JSON.stringify(report,null,2);
  console.log(text);
  if (values.json && values.json!=='-') await writeFile(values.json,text+'\n');
}
