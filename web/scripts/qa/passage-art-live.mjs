// node scripts/qa/passage-art-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json report.json]
// --self-test runs without Playwright. As in league-ladder-live, the only save
// fixture is a trained party with no earned badges, in a disposable context.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const argv = process.argv.slice(2);
const { values } = parseArgs({
  args: argv.map((value, i) => value === '--json' && (!argv[i+1] || argv[i+1].startsWith('--')) ? '--json=-' : value),
  options: { url: { type: 'string' }, json: { type: 'string' }, touch: { type: 'boolean' }, 'self-test': { type: 'boolean' } },
});
const touch = !!values.touch;
const market = 'market-companion.webp', summit = 'summit-duel.webp', portrait = 'high-winds.webp';
const panoramas = ['harbor-trail.webp', 'whale-aurora.webp'];
const posters = ['first-light.webp', 'bellwind-harbor.webp', 'starfall-lake.webp', 'silverleaf-grove.webp', ...panoramas];
const paintings = [...posters, portrait, market, summit];
const fixture = {
  xp: 5200, cores: 100, litRuins: {}, travellerId: 'rowan',
  upgrades: { cannon: 4, shield: 4, thruster: 0, radar: 0 },
  companions: { foundation: 3, moss: 3, echo: 3, tide: 2, kite: 2, swift: 2 },
  activeCompanion: 'foundation', battleOrder: ['foundation', 'moss', 'echo', 'tide', 'kite', 'swift'],
};
const report = {
  mode: values['self-test'] ? 'cpu' : touch ? 'touch' : 'desktop',
  stage: 'start', runs: [], errors: [], passed: false,
};
const stage = name => { report.stage = name; };
const dimensions = name => panoramas.includes(name) ? [1983,793] : name === portrait ? [941,1672] : [1672,941];
const viewport = (width,height) => ({width,height});
const phone = viewport(390,844), landscape = viewport(844,390);
const home = touch ? landscape : viewport(1440,900);
const sizes = touch ? [home,viewport(768,1024),viewport(667,320)] : [home,phone];
const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
const source = (url,name) => new URL('art/' + name,url).href;
const picture = '.world__loading picture img.first-light';
const decor = '.pc__market img,.gym-summit img';
function gameUrl(input) {
  const url = new URL(input ?? 'http://127.0.0.1:4173/');
  assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
  assert(!url.username && !url.password && (!url.hash || url.hash === '#/world'));
  assert([...url.searchParams].every(([k,v]) => k === 'playtest' && v === '0'));
  url.searchParams.set('playtest','0');
  url.hash = '/world';
  return url;
}

// Project faces, fruit and hands through the browser's actual cover crop.
// The rightmost 22% of the summit on wide layouts has a dark caption fade.
function landmarks({name,width,height,position,fade}) {
  const [w,h] = dimensions(name);
  const points = name === market ? [[704,315],[859,464],[984,431],[864,513]] :
    [[496,402],[1028,409],[596,466],[951,488]];
  const pos = position.split(' ');
  assert(pos.length === 2 && pos.every(s => /^\d+(?:\.\d+)?%$/.test(s)), position);
  const [fx,fy] = pos.map(s => parseFloat(s)/100);
  const scale = Math.max(width/w,height/h);
  return points.map(([x,y]) => {
    const u = (width-w*scale)*fx+x*scale;
    const v = (height-h*scale)*fy+y*scale;
    assert(u >= 2 && u <= width*(fade ? .78 : 1)-2 && v >= 2 && v <= height-2,
      JSON.stringify({name,width,height,position,x,y,u,v}));
    return [u,v];
  });
}

function assertTarget(state) {
  const detail = JSON.stringify(state);
  assert(state.width >= 43.95 && state.height >= 43.95 && state.onScreen && !state.clipped,detail);
  assert.deepEqual(state.blocked,[],detail);
  assert.deepEqual(state.overflow,[],detail);
}
function assertLazy(requests) {
  for (const {name,access} of requests) {
    if (name === market) assert(access >= 1,'Companion illustration requested before opening partner centre');
    if (name === summit) assert(access >= 2,'Summit illustration requested before gym');
  }
}
function selfTest() {
  const url = gameUrl('http://127.0.0.1:4173/demo/');
  assert.equal(source(url,market),'http://127.0.0.1:4173/demo/art/market-companion.webp');
  assert.throws(() => gameUrl('http://example.invalid/'));
  assert.equal(new Set(paintings).size,9);
  const controls = {width:44,height:44,onScreen:true,clipped:false,blocked:[],overflow:[]};
  assertTarget(controls);
  for (const bad of [{width:39},{clipped:true},{blocked:['bottom']},{onScreen:false},{overflow:['.pc']}])
    assert.throws(() => assertTarget({...controls,...bad}));
  assertLazy([{name:market,access:1},{name:summit,access:2}]);
  for (const [name,access] of [[market,0],[summit,1]]) assert.throws(() => assertLazy([{name,access}]));
  let points = 0;
  for (const [mw,mh,sw,sh,fade] of [[300,169,430,160,true],[185,77,240,80,true],[338,160,332,128,false],[223,126,316,160,true]]) {
    points += landmarks({name:market,width:mw,height:mh,position:'51% 43%'}).length;
    points += landmarks({name:summit,width:sw,height:sh,position:'46% 46%',fade}).length;
  }
  assert.throws(() => landmarks({name:market,width:600,height:50,position:'51% 0%'}));
  assert.throws(() => landmarks({name:summit,width:48,height:200,position:'46% 46%'}));
  report.cpu = {points,negativeCases:10,liveViewports:sizes};
}

// One deliberately stalled loading page, then two independent real boots.
// Only the latter negative case gets undecodable bytes. No synthetic image
// fetch is used to check readiness, so a missed request cannot be masked.
async function scenario(browser,url,mode) {
  const deck = mode === 'posters', missing = mode === 'missing';
  const mobile = deck || touch;
  const initial = deck ? landscape : touch ? phone : home;
  const run = {mode,requests:[],responses:[],pictures:[],targets:[],clicks:0};
  report.runs.push(run);
  stage(mode + '/boot');
  const context = await browser.newContext({
    viewport: initial, screen: initial, hasTouch:mobile, isMobile:mobile, deviceScaleFactor:1,
    locale:'zh-CN', reducedMotion:'no-preference', serviceWorkers:'block',
    storageState:{ cookies:[], origins:[{origin:url.origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(fixture)}]}] },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(24000);
  const known = new Map(paintings.map(name => [source(url,name),name]));
  let access = 0;
  const issue = text => report.errors.push(report.stage+' '+text.slice(0,350));
  page.on('pageerror',e => issue(e.message));
  page.on('console',m => { if (m.type()==='error'||/GL_INVALID|context lost/i.test(m.text())) issue(m.text()); });
  page.on('request',r => {
    const name = known.get(r.url());
    if (name) run.requests.push({name,access,stage:report.stage});
  });
  page.on('response',r => {
    const name = known.get(r.url());
    if (name) run.responses.push({name,status:r.status(),type:r.headers()['content-type']});
  });
  page.on('requestfailed',r => { if (known.has(r.url())) issue(r.url()+' '+r.failure()?.errorText); });
  if (deck) {
    // Same boundary as passage-ui.mjs. Leave the shuffled order, clocks,
    // CSS animation and responsive picture source entirely under app control.
    await page.route(/\/WorldPage(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/,() => { run.pendingScene = true; });
  }
  if (missing) {
    run.damaged = [];
    await page.route(u => known.has(u.href),route => {
      run.damaged.push(known.get(route.request().url()));
      return route.fulfill({status:200,contentType:'image/webp',body:Buffer.from('invalid WebP')});
    });
  }
  try {
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    if (deck) await checkPosters(page,url,run);
    else await exercise(page,url,run,missing,level => {access = Math.max(access,level);});
    assertLazy(run.requests);
    const expected = deck ? [portrait,...panoramas] : [market,summit];
    for (const name of expected) {
      assert(run.requests.some(r=>r.name===name),mode+' missing request '+name);
      assert(run.responses.some(r=>r.name===name && r.status===200 && /^image\/webp/i.test(r.type)),mode+' bad response '+name);
      if (missing) assert(run.damaged.includes(name));
    }
    if (missing) assert(run.damaged.some(n => posters.includes(n) || n === portrait),'missing startup fault injection');
    assert.deepEqual(report.errors,[]);
  } catch (error) {
    run.failureAt = report.stage;
    run.visible = await page.locator('body').innerText({timeout:2000}).then(t=>t.slice(-350),()=>'(closed)');
    throw error;
  } finally {
    await context.close();
  }
}

async function checkPosters(page,url,run) {
  const read = async (name,size) => {
    const expected = source(url,name);
    await page.waitForFunction(({selector,expected}) => {
      const images = document.querySelectorAll(selector);
      return images.length===1 && images[0].currentSrc===expected && images[0].complete && images[0].naturalWidth>0;
    },{selector:picture,expected},{timeout:16000});
    const state = await page.locator(picture).evaluate(async img => {
      await img.decode();
      const css = getComputedStyle(img);
      const progress = document.querySelector('.world__loading [role=progressbar]').getBoundingClientRect();
      return {
        src:img.currentSrc, size:[img.naturalWidth,img.naturalHeight], fit:css.objectFit, focus:css.objectPosition,
        portrait:matchMedia(img.previousElementSibling.media).matches, opacity:css.opacity,
        width:img.clientWidth,height:img.clientHeight,
        progressVisible:progress.left>=-1 && progress.right<=innerWidth+1 && progress.bottom<=innerHeight+1 &&
          progress.top>=0 && progress.width>innerWidth*.75 && progress.height>0,
      };
    });
    run.pictures.push({name,...state});
    assert.equal(state.src,expected);
    assert.deepEqual(state.size,dimensions(name));
    assert.equal(state.fit,'cover');
    assert.equal(state.focus,name===portrait ? '50% 50%' : '69% 48%');
    assert.equal(state.portrait,name===portrait);
    assert(state.opacity==='1' && state.progressVisible && state.width>=size.width-1 && state.height>=size.height-1);
  };
  await page.locator(picture).first().waitFor();
  await page.waitForFunction(selector => {
    const img = document.querySelector(selector);
    return img?.src.endsWith('/art/'+document.documentElement.dataset.posters?.split(' ').at(-1));
  },picture);
  const {order,preload,variable} = await page.evaluate(() => ({
    order:document.documentElement.dataset.posters.split(' '),
    preload:document.querySelector('link[rel=preload][as=image][href*="/art/"]').href,
    variable:getComputedStyle(document.documentElement).getPropertyValue('--first-light'),
  }));
  assert.deepEqual([...order].sort(),[...posters].sort());
  const first = order.at(-1);
  assert.equal(preload,source(url,first));
  assert(variable.includes(preload),'CSS background and preloaded poster diverged');
  await read(first,landscape);
  assert.deepEqual([...new Set(run.requests.map(r=>r.name))],[first]);
  stage('posters/portrait');
  await page.setViewportSize(phone);
  await read(portrait,phone);
  await page.setViewportSize(landscape);
  await read(first,landscape);
  stage('posters/crossfade');
  // Wait for both new panoramas, even if the shuffle placed them last.
  for (const next of order.slice(0,-1)) {
    if (panoramas.every(name => run.pictures.some(p=>p.name===name))) break;
    await read(next,landscape);
  }
  assert(run.pendingScene && panoramas.every(name=>run.pictures.some(p=>p.name===name)));
}

// Every action is a real tap or click. Also sample the touch edges that a
// centred automation click could miss, after scrolling the inner container.
async function present(target) {
  await target.waitFor();
  await target.evaluate(async el => {
    const animations = [];
    for (let n=el;n;n=n.parentElement) {
      for (const a of n.getAnimations()) {
        const timing = a.effect?.getComputedTiming();
        if (timing?.endTime<1000 && a.playState==='running') animations.push(a.finished);
      }
    }
    await Promise.allSettled(animations);
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
  });
}
function inspect(el) {
  const {top,bottom,left,right,width,height} = el.getBoundingClientRect();
  const x = left+width/2, y = top+height/2;
  const samples = {center:[x,y],left:[left+6,y],right:[right-6,y],bottom:[x,bottom-6]};
  const blocked = Object.entries(samples).filter(([,p])=>!el.contains(document.elementFromPoint(...p))).map(([key])=>key);
  const clipped = [el.closest('.dialog'),el.closest('.dialog__body'),el.closest('.pc__banner')].some(node=>{
    if (!node) return false;
    const r = node.getBoundingClientRect();
    return left<r.left-1 || right>r.right+1 || top<r.top-1 || bottom>r.bottom+1;
  });
  const overflow = [...document.querySelectorAll('.pc__landing,.pc__banner,.pc__bar,.pc__lead,.gym-panel__cover,.gym-panel__caption,.gym-panel__grid,.gym-intro,.dialog__body:has(.pc)')]
    .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>n.className);
  return {
    label:el.getAttribute('aria-label')||el.textContent.trim().slice(0,24),
    width,height,onScreen:left>=-1 && right<=innerWidth+1 && top>=-1 && bottom<=innerHeight+1,clipped,blocked,overflow,
  };
}
async function plate(page,url,run,missing,name,where) {
  stage(run.mode+'/'+where);
  const selector = name===market ? '.pc__market' : '.gym-summit';
  const image = page.locator(selector+' img');
  await present(page.locator(selector));
  await page.waitForFunction(s=>document.querySelector(s+' img')?.complete,selector);
  const state = await image.evaluate(async img => {
    let decoded = false;
    try { await img.decode(); decoded = true; } catch { /* checked in both scenarios */ }
    const css = getComputedStyle(img);
    const r = img.getBoundingClientRect();
    const panel = img.closest('.pc__banner,.gym-panel__cover');
    const body = img.closest('.dialog__body').getBoundingClientRect();
    const overlaps = [...panel.querySelectorAll('.pc__portrait,.pc__lead,.pc__camp,.gym-panel__caption,button')].filter(n=>{
      const o = n.getBoundingClientRect();
      return Math.min(o.right,r.right)-Math.max(o.left,r.left)>1 && Math.min(o.bottom,r.bottom)-Math.max(o.top,r.top)>1;
    }).map(n=>n.className);
    return {
      src:img.currentSrc||img.src,decoded,natural:[img.naturalWidth,img.naturalHeight],
      width:r.width,height:r.height,position:css.objectPosition,fit:css.objectFit,overlaps,
      fade:panel.classList.contains('gym-panel__cover') && innerWidth>540,
      decorative:img.alt==='' && !img.draggable && img.loading==='lazy' && img.decoding==='async' &&
        img.parentElement.getAttribute('aria-hidden')==='true' && css.pointerEvents==='none',
      visible:css.visibility==='visible' && Number(css.opacity)>.9 && r.left>=Math.max(0,body.left)-1 &&
        r.right<=Math.min(innerWidth,body.right)+1 && r.top>=Math.max(0,body.top)-1 && r.bottom<=Math.min(innerHeight,body.bottom)+1,
      viewport:[innerWidth,innerHeight],
    };
  });
  run.pictures.push({name,where,...state});
  const {width,height} = page.viewportSize();
  assert.deepEqual(state.viewport,[width,height],where+' viewport changed during interaction');
  assert.equal(await page.locator(decor).count(),1);
  assert.equal(state.src,source(url,name));
  assert.equal(state.decoded,!missing);
  assert.deepEqual(state.natural,missing ? [0,0] : dimensions(name));
  assert(state.decorative && state.visible && state.width>=100 && state.height>=64 && state.fit==='cover',JSON.stringify(state));
  assert.deepEqual(state.overlaps,[]);
  const points = landmarks({name,...state});
  const hits = await image.evaluate((img,points) => {
    const r = img.getBoundingClientRect(), panel=img.closest('.pc__banner,.gym-panel__cover');
    return points.map(([x,y])=>{
      const hit = document.elementFromPoint(r.left+x,r.top+y);
      return panel.contains(hit) && !hit.closest('button,canvas,.pc__lead,.gym-panel__caption');
    });
  },points);
  assert(hits.every(Boolean),where+' blocked landmarks '+JSON.stringify(hits));
}

async function exercise(page,url,run,missing,unlock) {
  const el = selector => page.locator(selector);
  const wait = (test,timeout=24000) => page.waitForFunction(test,null,{timeout});
  const world = el('.world.world--adventure[data-game-mode=adventure]');
  const landing = el('.pc__landing');
  const tab = el('.pc__bar button[data-page=gym]');
  const cards = el('.gym-panel__grid .gym-card');
  const close = el('.overlay:not(.overlay--parked) > .dialog:has(.pc) .dialog__head').getByRole('button',{name:'关闭',exact:true});
  const hud = el('dialog.action-hud[data-mode=gym]');
  const click = async target => {
    assert(await target.isEnabled(),report.stage);
    if (touch) await target.tap(); else await target.click();
    run.clicks++;
  };
  const probe = async (target,use=false) => {
    await present(target);
    const measured = await target.evaluate(inspect);
    run.targets.push({stage:report.stage,...measured});
    assertTarget(measured);
    if (use) await click(target);
  };
  const open = async () => {
    const toggle = el('.world__travel-toggle').first();
    if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded')!=='true') await click(toggle);
    const entry = el('#world-travel-actions button[aria-label^="伙伴中心"]');
    await entry.waitFor();
    if (!run.pictures.length) {
      assert.equal(run.requests.filter(r=>[market,summit].includes(r.name)).length,0);
      assert.equal(await el(decor).count(),0);
    }
    unlock(1);
    await click(entry);
    await landing.waitFor();
  };
  const centre = async tag => {
    await plate(page,url,run,missing,market,tag+'/centre');
    const model = el('.pc__model[role=slider][aria-label="旋转同行伙伴"]');
    await el('.pc__model[data-ready=true] canvas').waitFor();
    await probe(model);
    assert.notEqual(await model.getAttribute('aria-valuenow'),null);
    const before = Number(await model.getAttribute('aria-valuenow'));
    await model.press('ArrowRight');
    assert.equal(Number(await model.getAttribute('aria-valuenow')),(before+15)%360);
    await model.press('ArrowLeft');
    assert.equal(Number(await model.getAttribute('aria-valuenow')),before);
    await probe(el('.pc__camp'));
    await probe(tab);
    unlock(2);
    await click(tab);
  };
  const list = async tag => {
    await cards.first().waitFor();
    assert.equal(await cards.count(),8);
    assert.equal(await el('.gym-panel__constellation i').count(),8);
    assert.equal(await el('.gym-panel__constellation [data-earned]').count(),0);
    assert.equal(await el('.gym-card[data-locked=true] button:disabled').count(),7);
    assert.match(await el('.gym-panel__caption').innerText(),/星曜试炼庭[\s\S]*0\/8/);
    await plate(page,url,run,missing,summit,tag+'/list');
  };
  if (touch) {
    const curtain = el('dialog.turn-phone:modal');
    await curtain.waitFor({timeout:150000});
    const gate = await curtain.evaluate(node=>({
      background:getComputedStyle(node).backgroundImage,
      title:node.querySelector('h1').textContent,
      preload:document.querySelector('link[rel=preload][as=image][href*="/art/"]').href,
    }));
    assert.equal(gate.preload,source(url,portrait));
    assert(gate.background.includes(source(url,portrait)) && gate.title.includes('横屏'));
    assert.equal(await el('.world__canvas canvas').count(),0);
    run.gate = gate;
    await page.setViewportSize(home);
    await curtain.waitFor({state:'hidden'});
  }
  await world.waitFor({timeout:150000});
  await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),150000);
  await el('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
  assert.notEqual(await world.getAttribute('data-playtest'),'true');
  assert.deepEqual(report.errors,[]);

  await open();
  const layouts = missing ? [home] : sizes;
  for (const [index,size] of layouts.entries()) {
    const tag = size.width+'x'+size.height;
    if (index) {
      await page.setViewportSize(size);
      await frame(page);
      await landing.waitFor();
      assert.equal(await el('.turn-phone[open]').count(),0);
    }
    await centre(tag);
    await list(tag);
    const title = await cards.first().locator('header strong').innerText();
    await probe(cards.last().locator('button'));
    await probe(cards.first().getByRole('button',{name:'发起挑战',exact:true}),true);
    const intro = el('.gym-panel--intro');
    await intro.waitFor();
    assert.equal(await intro.locator('.gym-panel__caption h2').innerText(),title);
    assert.match(await intro.innerText(),/出战顺序/);
    await plate(page,url,run,missing,summit,tag+'/intro');
    const enter = el('.gym-intro__start');
    await probe(enter);
    if (index===layouts.length-1) {
      stage(run.mode+'/battle');
      await click(enter);
      await el('dialog.action-hud[open][data-mode=gym][data-view=battle][data-status=live]').waitFor();
      await wait(()=>Number(document.querySelector('dialog.action-hud')?.dataset.seconds)>0);
      assert.equal(await el(decor+',.sea-passage,.gym-panel__cover').count(),0);
      assert.equal(await el('.overlay:has(.pc):visible').count(),0,'Partner page still covering arena');
      const press = async (view,action) => {
        stage(run.mode+'/battle/'+action);
        await el('dialog.action-hud[data-view="'+view+'"]').waitFor();
        await probe(hud.locator('button[data-action="'+action+'"]'),true);
      };
      await press('battle','pause');
      await press('pause','flee');
      await press('leave','confirm-flee');
      await press('fled','finish');
      await hud.waitFor({state:'detached'});
      await list(tag+'/return');
      assert.equal(await el('.gym-panel__error,.gym-panel--battle').count(),0);
      run.arena = 'live → paused → fled → gym';
    }
    await probe(close,true);
    await landing.waitFor();
    await tab.waitFor();
  }
  await plate(page,url,run,missing,market,'return');
  await probe(close,true);
  await landing.waitFor({state:'detached'});
  assert.equal(await el(decor).count(),0);
  stage(run.mode+'/reopen');
  await open();
  await centre('reopen');
  await list('reopen');
  await probe(close,true);
  await landing.waitFor();
  await probe(close,true);
  await landing.waitFor({state:'detached'});
  assert.equal(await el(decor+',dialog.action-hud,.sea-passage').count(),0);
  await world.waitFor();
  run.reopened = true;
}

let browser;
try {
  if (values['self-test']) selfTest();
  else {
    const url = gameUrl(values.url);
    const {chromium} = await import('playwright');
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    browser = await chromium.launch(executablePath ? {executablePath} : {channel:'chrome'});
    for (const mode of ['posters','loaded','missing']) await scenario(browser,url,mode);
    assert.deepEqual(report.errors,[]);
  }
  stage('complete');
  report.passed = true;
} catch (e) {
  report.failure = String(e);
  throw e;
} finally {
  await browser?.close();
  const json = JSON.stringify(report,null,2);
  console.log(json);
  if (values.json && values.json!=='-') await writeFile(values.json,json+'\n');
}
