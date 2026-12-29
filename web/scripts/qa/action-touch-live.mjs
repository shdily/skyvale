// node scripts/qa/action-touch-live.mjs <local-url> <out-dir> [iphone,android] [hd-only|oss]
// Chromium device emulation. Fresh profiles, touch input only, no camera,
// progression, clock or combat writes. No screenshots or videos.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { actionPanel, waitAction, readAction, pauseAction, resumeAction, playAction } from './action-campaign.mjs';
import { committed } from './adventure-save.mjs';

const [base, out, requested = 'iphone,android', tier = 'auto'] = process.argv.slice(2);
const url = new URL(base);
assert(out && ['localhost','127.0.0.1'].includes(url.hostname) && ['http:','https:'].includes(url.protocol));
assert(['auto','hd-only','oss'].includes(tier));
url.searchParams.set('playtest','0');
url.hash = '/world';
const specs = {
  iphone: ['iPhone 13 landscape',844,390,3,47,21],
  android: ['Pixel 7 landscape',915,412,2.625,0,0],
  568: ['iPhone 13 landscape',568,320,2,0,0],
  667: ['iPhone 13 landscape',667,375,2,0,0],
  932: ['iPhone 13 landscape',932,430,3,59,21],
};
const profiles = requested.split(',').map(name => name === '844' ? 'iphone' : name === '915' ? 'android' : name);
for (const name of profiles) assert(Object.hasOwn(specs,name), 'Unknown touch profile '+name);
const catalog = async file => JSON.parse(await readFile(new URL('../../src/world/rpg/'+file,import.meta.url),'utf8'));
const enemy = (await catalog('adversaries.json')).find(e => e.id === 'mob-noise-slime');
const recruit = (await catalog('companionSpecies.json')).species.echo;
assert.equal(recruit.source,enemy.id);
const report = {passed:false, runs:[]};

// Observe actual trusted touches and the short messages that can appear while
// the arena loads. Record text only, never send synthetic events to the app.
function observe() {
  const touches = [], prompts = [];
  document.addEventListener('touchstart', e => {
    const keys = Array.from(e.touches,t => t.target.closest?.('[data-action]')?.dataset.action);
    if (keys.some(Boolean)) touches.push({trusted:e.isTrusted, keys});
  },true);
  const selector = '.ah-feats [role=status],.toast__text,.world__capture output,.world__spark-comms-body,.ah-warning b,'+
    '.voyage-book[aria-labelledby=voyage-book-title] li[data-tone=success]>span';
  const note = el => {
    const label = el.textContent.trim();
    if (label && !prompts.includes(label) && prompts.length<100) prompts.push(label);
  };
  new MutationObserver(records => {
    for (const r of records) {
      const target = r.type === 'characterData' ? r.target.parentElement : r.target;
      if (target?.matches?.(selector)) note(target);
      for (const n of r.addedNodes) if (n.nodeType === 1) {
        if (n.matches(selector)) note(n);
        n.querySelectorAll(selector).forEach(note);
      }
    }
  }).observe(document,{subtree:true,childList:true,characterData:true});
  window.__touchAudit = { touches,prompts };
}

async function inspect(page, run, stage) {
  const frame = await page.locator(actionPanel).evaluate(async dialog => {
    const card = dialog.querySelector('.ah-card');
    if (card) await Promise.all(card.getAnimations().map(a => a.finished));
    const controls = [...dialog.querySelectorAll('[data-action]')].map(control => {
      const {x,y,width,height} = control.getBoundingClientRect();
      const misses = [];
      for (const u of [.25,.5,.75]) for (const v of [.25,.5,.75]) {
        const hit = document.elementFromPoint(x+width*u,y+height*v);
        if (!control.contains(hit)) misses.push([u,v,hit?.tagName,hit?.className?.toString()]);
      }
      const span = control.matches('[data-action=skill],[data-action=attack],[data-action=dodge],[data-action=swap],[data-action=bag]')
        ? control.querySelector(':scope>span') : null;
      const text = span?.getBoundingClientRect();
      const clipped = !!span && (span.scrollWidth > span.clientWidth+1 || span.scrollHeight > span.clientHeight+1 ||
        text.x < x-.5 || text.right > x+width+.5 || text.y < y-.5 || text.bottom > y+height+.5);
      return {action:control.dataset.action,index:control.dataset.index,label:span?.textContent,x,y,width,height,clipped,misses,
        shortcut:control.getAttribute('aria-keyshortcuts'),key:control.querySelector('kbd')?.textContent,
        meter:control.querySelector('i[data-read]')?.dataset.read};
    });
    return {controls, modal:dialog.matches(':modal'), view:dialog.dataset.view, focused:dialog.contains(document.activeElement)};
  });
  run.layout[stage] = frame;
  assert(frame.modal && frame.focused && frame.controls.length,stage+' dialog inactive');
  const {width:w,height:h} = run.viewport;
  const {left,right,bottom} = run.insets;
  for (const [i,t] of frame.controls.entries()) {
    const label = stage+' '+t.action+' '+(t.label??'');
    assert(t.width >= 44 && t.height >= 44,label+' target below 44px');
    assert(t.x >= left-.5 && t.y >= -.5 && t.x+t.width <= w-right+.5 && t.y+t.height <= h-bottom+.5,label+' outside safe bounds');
    assert.deepEqual(t.misses,[],label+' obscured');
    assert(!t.clipped,label+' clipped');
    for (const a of frame.controls.slice(0,i)) {
      assert(a.x+a.width <= t.x+.01 || t.x+t.width <= a.x+.01 || a.y+a.height <= t.y+.01 ||
        t.y+t.height <= a.y+.01,label+' overlaps '+a.action);
    }
  }
  return frame.controls;
}

async function enter(page, run) {
  await page.addInitScript(observe);
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    document.querySelector('.world__canvas canvas') && !document.querySelector('.world__loading'),null,{timeout:120000});
  const world = page.locator('.world');
  assert.equal(await world.getAttribute('data-game-mode'),'adventure');
  assert.notEqual(await world.getAttribute('data-playtest'),'true');
  run.tier = await world.getAttribute('data-asset-tier');
  if (tier !== 'auto') assert.equal(run.tier,tier);
  run.device = await page.evaluate(() => ({
    w:innerWidth,h:innerHeight,touch:navigator.maxTouchPoints,ua:navigator.userAgent,dpr:devicePixelRatio,
  }));
  assert(run.device.touch>0 && run.device.w===run.viewport.width && run.device.h===run.viewport.height);
  assert.match(run.device.ua,run.model.startsWith('iPhone') ? /iPhone/ : /Android/);
  const map = page.locator('.field-bearing:visible,.chart-shortcut:visible').first();
  if (await map.isVisible()) await map.tap();
  else {
    const menu = page.locator('.world__travel-toggle');
    if (await menu.getAttribute('aria-expanded')!=='true') await menu.tap();
    await page.locator('.world__log-toggle').tap();
  }
  await page.locator('.world__log-switch').getByRole('button',{name:'手记',exact:true}).tap();
  // The ledger uses content-visibility:auto. Reveal its section first so
  // Chromium lays out the real rows in place of the 280px placeholder.
  const clues = page.locator('#travel-log .world__ledger > section').filter({
    has:page.locator('h3',{hasText:'异象伙伴线索'}),
  });
  await clues.scrollIntoViewIfNeeded();
  const challenge = clues.locator('.world__log-item').filter({hasText:recruit.name}).filter({hasText:'前往挑战'});
  await challenge.scrollIntoViewIfNeeded();
  const opponent = challenge.locator('.world__log-main small');
  await opponent.waitFor({state:'visible'});
  run.challenge = await challenge.innerText();
  assert.equal(await opponent.innerText(),enemy.name);
  assert(run.challenge.includes(enemy.name) && run.challenge.includes(recruit.name) && run.challenge.includes('前往挑战'));
  await challenge.tap();
  const s = await waitAction(page,{enemyId:enemy.id,timeout:45000});
  await page.locator('.world__crossing').waitFor({state:'hidden'});
  assert.equal(s.activeId,'foundation');
  assert.equal(s.foe.team[s.target].hp,enemy.maxHp);
  assert.equal(s.player.team[s.active].skills[2].id,'shelter');
  const controls = await inspect(page,run,'live');
  const buttons = controls.filter(c => c.action === 'skill');
  const skills = s.player.team[s.active].skills.slice(1);
  assert(skills.length >= 3 && skills.length <= 7);
  assert.deepEqual(buttons.map(b => [Number(b.index),b.label,b.shortcut,b.key,b.meter]),
    skills.map((m,i) => [i+1,m.name,String(i+1),String(i+1),'skill'+(i+1)]));
  assert(buttons.find(b => b.index === '3').width>44);
  return controls;
}

async function exercise(page, session, run, controls) {
  const point = (action,id,offset=0) => {
    const t = controls.find(c => c.action === action && (action!=='skill' || c.index==='2'));
    assert(t,action);
    return {id,x:t.x+t.width*(.5+offset),y:t.y+t.height*.5,radiusX:3,radiusY:3,force:1};
  };
  const touch = (type,touchPoints) => session.send('Input.dispatchTouchEvent',{type,touchPoints});
  const initial = await readAction(page);
  const hold = async (points,check) => {
    await touch('touchStart',points);
    try { await check(); }
    finally { await touch('touchEnd',[]); }
  };
  await hold([point('stick',1,-.24),point('skill',2)],async () => {
    await page.waitForFunction(x => {
      const s=window.__worldPerf.actionState, p=s.player;
      return p.team[p.active].cooldowns[2]>0 && p.x < x-.18;
    },initial.player.x,{timeout:5000});
  });
  const guard = await readAction(page);
  assert(guard.player.team[guard.active].cooldowns[2]>0);
  await hold([point('stick',3,-.24),point('dodge',4)],async () => {
    await page.waitForFunction(x => {
      const s=window.__worldPerf.actionState;
      return s.dodgeCd>0 && s.player.x<x-.3;
    },guard.player.x,{timeout:5000});
  });
  const rolled = await readAction(page);
  assert(rolled.dodgeCd>0);
  const paused = await pauseAction(page,true);
  await inspect(page,run,'pause');
  assert.deepEqual(await readAction(page),paused);
  run.opening = {x:[initial.player.x,guard.player.x,rolled.player.x],cooldown:guard.player.team[guard.active].cooldowns[2],
    dodgeCd:rolled.dodgeCd,paused:paused.time};
  await resumeAction(page,true);
  await page.waitForFunction(t => window.__worldPerf.actionState.time>t,paused.time);
}

async function saved(page, predicate) {
  const end = Date.now()+12000;
  do {
    const record = await page.evaluate(committed);
    if (record && predicate(record.game)) return record;
    await page.waitForTimeout(120);
  } while (Date.now()<end);
  throw Error('Missing committed victory or capture');
}

async function settle(page, run) {
  run.battle = await playAction(page,{
    touch:true,enemyId:enemy.id,
    async beforeFinish(row) {
      assert.equal(row.damage,enemy.maxHp);
      assert(row.movement>0 && row.moves.length>0);
      await inspect(page,run,'won');
      const pending = await page.evaluate(committed);
      assert(!pending?.game.defeatedEnemies?.[enemy.id] && !pending?.game.companions?.echo);
      assert.equal(await page.locator('.world__capture').count(),0);
    },
  });
  const capture = page.locator('.world__capture').filter({hasText:recruit.name});
  await capture.waitFor();
  // The sheet can be visible before its entry animation has settled. Keep
  // both the initial and painted geometry so scaling cannot hide a small hit box.
  run.capture = await capture.evaluate(async panel => {
    const sample = () => ({
      scale:getComputedStyle(panel).scale, box:panel.getBoundingClientRect().toJSON(),
      controls:[...panel.querySelectorAll('button,input[type=range]')].map(el => {
        const rect = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        return {name:el.getAttribute('aria-label') || el.textContent.trim(), rect:rect.toJSON(),
          layout:[el.offsetWidth,el.offsetHeight],minimum:[css.minWidth,css.minHeight],
          hit:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
      }),
    });
    const entry = sample();
    const transitions = panel.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime));
    await Promise.all(transitions.map(a => a.finished));
    await new Promise(requestAnimationFrame);
    return {coarse:matchMedia('(pointer:coarse)').matches,entry,settled:sample()};
  });
  const diagnostic = () => JSON.stringify({model:run.model,viewport:run.viewport,insets:run.insets,capture:run.capture});
  for (const item of run.capture.entry.controls) {
    assert(item.layout.every(size => size>=44) && item.rect.width>=44 && item.rect.height>=44,
      'Capture control below 44px at entry '+diagnostic());
  }
  for (const item of run.capture.settled.controls) {
    assert(item.rect.width>=44 && item.rect.height>=44 && item.hit,'Small or covered capture control '+diagnostic());
  }
  const won = await saved(page,game => !!game.defeatedEnemies?.[enemy.id]);
  assert(!won.game.companions?.echo);
  assert(won.game.xp>=enemy.rewardXp && won.game.cores>=enemy.rewardCores);
  const slider = capture.getByRole('slider',{name:'心跳共鸣'});
  const confirm = capture.getByRole('button',{name:'收服',exact:true});
  assert(await confirm.isDisabled());
  assert.match(await capture.locator('output').innerText(),/共鸣区间/);
  const zone = await capture.locator('.world__capture-zone').boundingBox();
  const rect = await slider.boundingBox();
  run.capture.zone = zone;
  run.capture.slider = rect;
  assert(rect && zone && rect.height>=44 && rect.width>=44,diagnostic());
  const x = zone.x+zone.width/2, y = rect.y+rect.height/2;
  assert(await slider.evaluate((s,p)=>s===document.elementFromPoint(p.x,p.y),{x,y}),'Covered resonance slider '+diagnostic());
  await page.touchscreen.tap(Math.round(x),Math.round(y));
  await capture.getByText('心跳合拍，可以结伴了',{exact:true}).waitFor();
  assert.match(await slider.getAttribute('aria-valuetext'),/已合拍/);
  assert(await confirm.isEnabled());
  await confirm.tap();
  await capture.waitFor({state:'hidden'});
  const caught = await saved(page,game => game.companions?.echo===1);
  assert(caught.revision>won.revision);
  assert(caught.game.defeatedEnemies[enemy.id]);
  run.save = {victory:won.revision,capture:caught.revision,xp:won.game.xp,cores:won.game.cores,echo:caught.game.companions.echo};
  // WorldPage enables voyage recording. Success notices go to the unread
  // journal, while only warnings also surface as transient toasts.
  const menu = page.locator('.world__travel-toggle');
  if (await menu.getAttribute('aria-expanded') !== 'true') await menu.tap();
  const mail = page.locator('.voyage-mail');
  await mail.waitFor();
  assert.match(await mail.getAttribute('aria-label'),/^旅途记录，[1-9]\d* 条未读$/);
  await mail.tap();
  const journal = page.getByRole('dialog',{name:'旅途记录',exact:true});
  const message = recruit.name+'加入了伙伴名册。';
  const notice = journal.locator('li[data-tone=success]').getByText(message,{exact:true});
  await notice.waitFor();
  assert.equal(await notice.count(),1);
  run.capture.notice = await notice.innerText();
  assert.equal(run.capture.notice,message);
  await journal.getByRole('button',{name:'关闭旅途记录',exact:true}).tap();
  await journal.waitFor({state:'hidden'});
  run.input = await page.evaluate(() => window.__touchAudit);
  assert(run.input.touches.every(t => t.trusted));
  for (const key of ['skill','dodge']) assert(run.input.touches.some(t => t.keys.includes('stick') && t.keys.includes(key)),
    'No trusted stick + '+key+' pair');
  assert(run.input.prompts.some(text=>text.includes('心跳合拍，可以结伴了')));
  assert(run.input.prompts.includes(message));
}

await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const name of profiles) {
    const [model,width,height,deviceScaleFactor,edge,bottom] = specs[name];
    const viewport = {width,height};
    const insets = {left:edge,right:edge,top:0,bottom};
    const run = {name,model,viewport,insets,layout:{},errors:[]};
    report.runs.push(run);
    const context = await browser.newContext({userAgent:devices[model].userAgent,viewport,screen:viewport,
      isMobile:true,hasTouch:true,deviceScaleFactor});
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>run.errors.push(e.message));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL|Shader Error/i.test(m.text()))
        run.errors.push(m.text().slice(0,500));
    });
    page.on('response',r=>{if(r.status()>=400)run.errors.push(r.status()+' '+r.url().slice(0,200));});
    try {
      if (edge) await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
      const controls = await enter(page,run);
      await exercise(page,session,run,controls);
      await settle(page,run);
      assert.deepEqual(run.errors,[]);
      console.log('PASS',name,run.tier,run.opening,run.battle.seconds,run.save);
    } catch (error) {
      run.failure = String(error);
      if (!page.isClosed()) {
        run.input = await page.evaluate(() => window.__touchAudit);
        run.last = (await page.locator('body').innerText()).slice(-720);
      }
      throw error;
    } finally { await context.close(); }
  }
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(join(out,'action-touch-live.json'),JSON.stringify(report,null,2));
}
