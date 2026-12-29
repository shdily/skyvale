// Production main only. The first session is completely unseeded. A second
// isolated origin store emulates an upgrade from a real adventure save.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const [folder='dist',tier='oss']=args.filter(v=>!v.startsWith('--'));
const turns = args.includes('--legacy-turns');
const clinical = /TensorFlow|tfjs|训练集|测试集|学习率|调参|欠拟合|过拟合|知识卡|知识试炼|答题|听课|课程|梯度下降|神经网络|损失函数|模型训练|AI\s*实验室|学习模式|学习版|学习之旅|学习路线|学习地图|实验室|知识图谱|返回启程页|选择模式|进入学习|学习中心|Study\s*Mode/i;
const forbiddenPath = /tensorflow|tfjs|(?:^|[\\/])(?:tf-(?:core|learning|webgl|cpu)|StudyRoutes|studyActions|studyProgress|TrainLabPage|AtlasPage|ChapterPage|GraphCourse|PipelinePage|FirstRunPage|CodePage|HomePage|StartPage|atlasData|mnist\w*|lab|pipeline|study|lessons?|knowledge)(?:[.\/-]|$)/i;
const legacyLink = /#\/(?:start|study|lab|pipeline|chapter|atlas|code|first)(?:$|[/?])|#exp=|[?&]\/?mode=study\b/i;
const js = /\.m?js$/i;
// Vite emits these workers outside the main Rollup chunk table.
const auxiliary = /^assets\/(?:(?:chartPaint|district|hdDecode|meadow|residentSculpt|terrainGeometry|travellerDecode)\.worker|basis_transcoder)(?:-[a-z0-9_-]+)?\.js$/i;
const learningAction = /^(?:学习|Study|课程|切换模式|学习入口|Lab|课堂|知识点|返回首页)$/i;
const forbiddenSelector = '.journey-mode,.journey-start,.world__return-mode,.home2,[data-mode="study"],[data-game-mode="study"]';
const cold = ['', '#/study', '#/lab', '#/pipeline', '?mode=study', '?/mode=study', '#/world'];
const jumps = ['#/start', '#/start?guide=1', '#/first', '#/atlas', '#/atlas/3.2', '#/chapter/1.1',
  '#/code', '#/lab?tab=transparent', '#exp=legacy', '#/study', '#/pipeline', '#/world?mode=study', '#/world'];
const settings = {version:1,state:{gameMode:'study',mode:'expert',theme:'dark',motion:'system',uiEffects:'solid'}};
const changed = {version:1,state:{...settings.state,gameMode:'adventure',motion:'reduced'}};
const atlas = {completed:{'1.4':true,'3.2':true},lastChapter:'3.2',lastVisitedAt:1718123456789};
const checkpoint = {x:193.65,z:35.3,yaw:Math.PI,visitedWorld:true};
const gameKeys = ['xp','cores','litRuins','defeatedEnemies','winStreak','companionTraining','quizSolved','knowledge','studies','legacyGateAccess'];

function verifyIndex(index) {
  assert.ok(Array.isArray(index.entry) && index.entry.length,'No build entries');
  for(const id of index.entry) assert.ok(Object.hasOwn(index.chunks,id),'Entry absent from QA index');
  for(const [name,chunk] of Object.entries(index.chunks)) {
    assert.equal(chunk.tf,0,'TensorFlow retained in '+name);
    assert.equal(chunk.study,0,'Learning dependency retained in '+name);
    assert.doesNotMatch(name,forbiddenPath);
    assert.match(chunk.hash,/^[a-f0-9]{64}$/);
    for(const dep of chunk.imports) assert.ok(Object.hasOwn(index.chunks,dep),'Unclassified dependency of '+name);
  }
}
function verifyScript(name,chunks) {
  assert.doesNotMatch(name,forbiddenPath);
  assert.ok(Object.hasOwn(chunks,name)||auxiliary.test(name),'Unclassified script '+name);
}
function verifyArchive(snapshot,expected,preferences) {
  assert.deepEqual(snapshot.settings,preferences,'Unexpected settings migration');
  assert.deepEqual(snapshot.payload.atlas,atlas,'Course history changed');
  assert.equal(snapshot.land,'sector-arch','Second-region save was displaced');
  const p=snapshot.payload.checkpoint;
  assert.ok(Math.hypot(p.x-checkpoint.x,p.z-checkpoint.z)<.15,'Camp checkpoint moved');
  for(const key of gameKeys) assert.deepEqual(snapshot.payload.game[key],expected[key],'Lost saved '+key);
}
function selfTest() {
  const chunk={tf:0,study:0,imports:[],hash:'a'.repeat(64)};
  const valid={entry:['app.js'],chunks:{'app.js':chunk}};
  verifyIndex(valid);
  let rejected=0;
  function reject(check) {assert.throws(check,assert.AssertionError);rejected++;}
  for(const bad of [{tf:1},{study:1},{tf:undefined},{study:undefined},{hash:''},{imports:['other.js']}])
    reject(()=>verifyIndex({...valid,chunks:{...valid.chunks,'unused.js':{...chunk,...bad}}}));
  for(const id of ['tf-cpu-A.js','assets/StudyRoutes-Z.js','assets/lab/index.js','assets/mnistTrainer-a.js','assets/unknown.js','assets/train.worker-xy.js'])
    reject(()=>verifyScript(id,valid.chunks));
  for(const id of ['app.js','assets/chartPaint.worker-xy.js','assets/basis_transcoder-xy.js']) verifyScript(id,valid.chunks);
  for(const ref of [...cold,...jumps].filter(v=>v&&v!=='#/world')) assert.match(ref,legacyLink);
  for(const term of ['TensorFlow','知识卡','课程','进入学习','AI 实验室','返回启程页']) assert.match(term,clinical);
  assert.doesNotMatch('旅图 手记 风印 已点亮 音频与操作设置',clinical);
  const game=Object.fromEntries(gameKeys.map((key,i)=>[key,i]));
  const state={settings,payload:{game,atlas,checkpoint},land:'sector-arch'};
  verifyArchive(state,game,settings);
  verifyArchive({...state,settings:changed},game,changed);
  for (const key of gameKeys) reject(()=>verifyArchive({...state,payload:{...state.payload,game:{...game,[key]:-1}}},game,settings));
  reject(()=>verifyArchive(state,game,changed));
  reject(()=>verifyArchive({...state,land:'sector-start'},game,settings));
  reject(()=>verifyArchive({...state,payload:{...state.payload,atlas:{}}},game,settings));
  reject(()=>verifyArchive({...state,payload:{...state.payload,checkpoint:{x:0,z:0}}},game,settings));
  console.log(JSON.stringify({ok:true,mode:'cpu',rejected,cold:cold.length,hashChanges:jumps.length}));
}
if(args.includes('--self-test')) {selfTest();process.exit(0);}

const dist=resolve(folder);
const index=JSON.parse(await readFile(resolve(dist,'../.cache/adventure',basename(dist)+'.json'),'utf8'));
verifyIndex(index);
for(const [name,c] of Object.entries(index.chunks)) {
  const file=await readFile(resolve(dist,name));
  assert.equal(createHash('sha256').update(file).digest('hex'),c.hash,'Stale QA index for '+name);
}
for(const name of await readdir(resolve(dist,'assets'),{recursive:true})) {
  if(js.test(name))verifyScript('assets/'+name.replaceAll('\\','/'),index.chunks);
}
const {preview}=await import('vite');
const {chromium}=await import('playwright');
const {actionPanel,playAction}=await import('./action-campaign.mjs');
let browser,server,page,base;
const errors=[],scripts=new Set(),requests=[];
let phase='root';
const report={tier,errors,requests,combat:turns?'turns':'action',chunks:Object.keys(index.chunks).length,routes:[]};
async function audit(label) {
  const view=await page.evaluate(selector=>({
    text:document.body.innerText, title:document.title, markers:window.__pureMarkers,
    prohibited:document.querySelectorAll(selector).length,
    actions:[...document.querySelectorAll('button,a,[role="button"],[role="link"]')]
      .flatMap(node=>[node.textContent?.trim(),node.getAttribute('aria-label')]).filter(Boolean),
    links:[...document.querySelectorAll('a[href],form[action]')].map(a=>a.getAttribute('href')||a.getAttribute('action')||''),
    names:[...document.querySelectorAll('[title],[aria-label],[placeholder]')].map(node=>
      ['title','aria-label','placeholder'].map(attr=>node.getAttribute(attr)).join(' ')).join('\n'),
  }),forbiddenSelector);
  assert.equal(view.prohibited,0,label+' contains a mode control');
  assert.equal(view.markers,0,label+' exposed a transient mode control');
  assert.doesNotMatch([view.title,view.text,view.names].join('\n'),clinical,label);
  for(const name of view.actions)assert.doesNotMatch(name,learningAction,label);
  for(const href of view.links)assert.doesNotMatch(href,legacyLink,label);
}
const waitWorld = () => page.waitForFunction(() =>
  window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
  document.querySelector('.world__canvas canvas') && !document.querySelector('.world__loading'),
  null, { timeout: 120000 });
async function ledger() {
  if (!(await page.getByLabel('关闭旅图').isVisible())) await page.keyboard.press('m');
  await page.getByRole('button', { name:'手记', exact:true }).click();
  await page.locator('.world__ledger').waitFor({state:'visible'});
}
const ruins = () => page.locator('.world__log-item').filter({
  has:page.locator('.world__log-main b').filter({hasText:/^(?:0[1-9]|1[0-9]|2[01])$/}),
});
async function checkRuins() {
  assert.equal(await ruins().count(),21);
  assert.deepEqual((await ruins().locator('.world__log-main b').allTextContents()).sort(),
    Array.from({length:21},(_,i)=>String(i+1).padStart(2,'0')));
}
async function network() {
  const urls=await page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(e=>new URL(e.name).origin===location.origin).map(e=>new URL(e.name).pathname.slice(1)));
  const files=[...new Set([...scripts,...urls.filter(name=>js.test(name))])];
  for(const name of files)verifyScript(name,index.chunks);
  for(const name of index.entry)assert.ok(files.includes(name),'Did not exercise '+name+' in '+phase);
  assert.deepEqual(requests,[],'Study module requested in '+phase);
  assert.deepEqual(errors,[],'Client error in '+phase);
  return files;
}
async function world() {
  await waitWorld();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const root=page.locator('.world');
  assert.equal(await root.getAttribute('data-game-mode'),'adventure');
  assert.equal(await root.getAttribute('data-asset-tier'),tier);
  assert.notEqual(await root.getAttribute('data-playtest'),'true');
  assert.equal(await page.locator('html').getAttribute('data-surface'),'game');
  await audit(phase);
  return network();
}
async function newSession(localStorage=[]) {
  const context=await browser.newContext({viewport:{width:1600,height:900},
    ...(localStorage.length?{storageState:{cookies:[],origins:[{origin:new URL(base).origin,localStorage}]}}:{})});
  await context.addInitScript(selector=>{
    if(window!==window.top)return;
    performance.setResourceTimingBufferSize(4096);
    window.__pureMarkers=0;
    new MutationObserver(records=>{
      for(const change of records)for(const node of change.addedNodes) {
        if(node.nodeType===1 && (node.matches(selector)||node.querySelector(selector)))window.__pureMarkers++;
      }
    }).observe(document,{childList:true,subtree:true});
  },forbiddenSelector);
  page=await context.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror',err=>errors.push(err.message.slice(0,800)));
  page.on('console',msg=>{
    if(msg.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL/i.test(msg.text()))
      errors.push(msg.text().slice(0,1200));
  });
  context.on('response',res=>{
    if(res.status()>=400)errors.push(res.status()+' '+res.url().slice(0,200));
  });
  context.on('request',req=>{
    if(!req.url().startsWith('http'))return;
    const url=new URL(req.url()),path=url.pathname.slice(1);
    if(js.test(path)||req.resourceType()==='script')scripts.add(path);
    if(forbiddenPath.test(path)||index.chunks[path]?.tf||index.chunks[path]?.study||
       (req.resourceType()==='script'&&url.origin!==new URL(base).origin)) requests.push([phase,path]);
  });
  return context;
}
// Only read a committed slot. Recreating legacy records on navigation would
// conceal accidental writes, so seed a storageState once and leave it alone.
async function snapshot() {
  return page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('echo-isles');
      request.onupgradeneeded=()=>request.transaction.abort();
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>resolve(request.result);
    });
    try {
      const envelope=await new Promise((resolve,reject)=>{
        const tx=db.transaction('saveSlots','readonly');
        const req=tx.objectStore('saveSlots').get('main');
        tx.onabort=()=>reject(tx.error);
        tx.oncomplete=()=>resolve(req.result?.envelope);
      });
      if(!envelope?.payload)throw Error('Missing adventure save');
      return {revision:envelope.revision,payload:envelope.payload,land:document.querySelector('.world')?.dataset.land,
        settings:JSON.parse(localStorage.getItem('mtlab.settings')||'null')};
    } finally {db.close();}
  });
}
async function committed(label,ready) {
  const until=Date.now()+8000;
  do {
    const saved=await snapshot();
    if(ready(saved.payload.game??{}))return saved;
    await new Promise(resolve=>setTimeout(resolve,100));
  } while(Date.now()<until);
  assert.fail('No committed '+label+' in '+phase);
}
function flags(game,key) {return Object.keys(game?.[key]??{}).filter(id=>game[key][id]===true).sort();}
async function preferences(change=false) {
  const panel=page.locator('.world__preferences');
  await panel.locator('summary').click();
  for(const label of ['触控','按键重映射','音画']) {
    const tab=panel.getByRole('button',{name:label,exact:true});
    await tab.click();
    assert.equal(await tab.getAttribute('aria-pressed'),'true');
    await audit('preferences '+label);
  }
  if(change) {
    const motion=panel.getByRole('switch',{name:'减少动态效果',exact:true});
    assert.equal(await motion.isChecked(),false);
    await motion.click();
    assert.equal(await motion.isChecked(),true);
  }
  await panel.locator('summary').click();
  await network();
}
async function legacySession(earned) {
  const game={...earned,knowledge:{training:true},quizSolved:{'2.6':true},studies:{'2.1':true},legacyGateAccess:1};
  const entries=Object.entries({'mtlab.settings':settings,'mtlab.progress.v1':atlas,'mtlab.game.v1':game,
    'mtlab.world.checkpoint.v1':checkpoint}).map(([name,row])=>({name,value:JSON.stringify(row)}));
  const ctx=await newSession(entries);
  for(const suffix of cold) {
    phase='cold '+(suffix||'/');
    await page.goto('about:blank');
    scripts.clear();
    await page.goto(base+suffix,{waitUntil:'domcontentloaded'});
    await world();
    verifyArchive(await snapshot(),game,settings);
    report.routes.push(phase);
  }
  for(const suffix of jumps) {
    phase='hash '+suffix;
    await page.goto(base+suffix,{waitUntil:'domcontentloaded'});
    await world();
    verifyArchive(await snapshot(),game,settings);
    report.routes.push(phase);
  }
  phase='legacy journal';
  await ledger();
  await checkRuins();
  await audit(phase);
  assert.match(await ruins().first().innerText(),/已点亮/);
  assert.equal(await ruins().filter({hasText:'已点亮'}).count(),flags(earned,'litRuins').length,
    'Archived learning progress lit a new station');
  verifyArchive(await snapshot(),game,settings);
  await preferences(true);
  verifyArchive(await snapshot(),game,changed);
  phase='saved preference';
  scripts.clear();
  await page.reload({waitUntil:'domcontentloaded'});
  await world();
  verifyArchive(await snapshot(),game,changed);
  assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
  report.archive={region:'sector-arch',preserved:true,preferenceUpdated:true};
  await ctx.close();
}
try {
  server=await preview({configFile:false,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  base='http://127.0.0.1:'+server.httpServer.address().port+'/';
  browser=await chromium.launch({channel:'chrome'});
  const clean=await newSession();
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const initial=await world();
  assert.equal(await page.locator('.world').getAttribute('data-land'),'sector-start');
  report.initialJS=initial.length;
  report.gzipBytes=(await Promise.all(initial.map(async name=>
    gzipSync(await readFile(resolve(dist,name))).length))).reduce((a,b)=>a+b,0);
  assert(report.gzipBytes<=3800000,'Initial JavaScript exceeded 3.8 MB gzip');
  console.log('adventure startup',report.initialJS,'scripts, gzip',report.gzipBytes,'bytes');
  phase='journal';
  await ledger();
  await checkRuins();
  await audit('journal');
  const before=await snapshot();
  assert.deepEqual(flags(before.payload.game,'litRuins'),[]);
  await ruins().last().click();
  await page.locator('.toast__text').filter({hasText:'先解开通往目标区域的渡门。'}).waitFor();
  assert.equal(await page.locator('.wind-seal').count(),0);
  const locked=await snapshot();
  assert.equal(locked.land,before.land);
  for(const key of ['discovered','litRuins'])assert.deepEqual(flags(locked.payload.game,key),flags(before.payload.game,key));
  for(const key of ['xp','cores'])assert.equal(locked.payload.game?.[key]??0,before.payload.game?.[key]??0);
  phase='ruin';
  await ledger();
  await ruins().first().click();
  const seal=page.locator('.wind-seal');
  await seal.waitFor({state:'visible'});
  await audit('wind seal');
  const discovered=await committed('discovery',g=>g.discovered?.['1.1']===true);
  assert.deepEqual(flags(discovered.payload.game,'litRuins'),[]);
  const off = seal.locator('button[aria-pressed="false"]');
  let movesToSeal = 0;
  while (await off.count() && movesToSeal < 10) {
    await off.first().click();
    movesToSeal++;
  }
  assert(movesToSeal > 0 && movesToSeal < 10);
  report.sealTurns = movesToSeal;
  await seal.waitFor({state:'hidden'});
  await ledger();
  assert.match(await ruins().first().innerText(), /已点亮/);
  const lit=await committed('wind seal',g=>g.litRuins?.['1.1']===true);
  assert.deepEqual(flags(lit.payload.game,'litRuins'),['1.1']);
  assert.equal(lit.payload.game.xp,discovered.payload.game.xp+120);
  assert.ok(lit.payload.game.cores>=discovered.payload.game.cores+35);
  assert.ok(lit.revision>discovered.revision);
  phase = 'battle';
  await page.locator('.world__log-item').filter({hasText:'前往挑战'}).first().click();
  if(turns) {
    const moves = page.locator('.duel__moves [data-skill]:enabled');
    await moves.first().waitFor();
    await audit('battle choices');
    report.firstSkill = await moves.first().getAttribute('data-skill');
    await moves.first().click();
    await page.waitForFunction(() => Number(document.querySelector('.duel__turn b')?.textContent) > 1 ||
      document.querySelector('.duel__outcome'));
    await audit('battle resolution');
  } else {
    report.battle=await playAction(page,{
      async onLive(s) {
        const skills=s.player.team[s.player.active].skills;
        const panel=page.locator(actionPanel);
        assert.equal(await panel.locator('[data-action=skill]').count(),skills.length-1);
        assert.equal(await panel.locator('[data-action=attack]').count(),1);
        await audit('battle choices');
        await network();
      },
      async beforeFinish(row) {
        report.firstSkill=row.moves[0];
        assert(report.firstSkill && row.damage>0);
        await audit('battle resolution');
      },
    });
  }
  await network();
  const paid=turns?lit:await committed('battle victory',g=>flags(g,'defeatedEnemies').length>0);
  if(!turns) {
    const victory=paid.payload.game;
    assert.equal(flags(victory,'defeatedEnemies').length,1);
    assert.equal(victory.winStreak,1);
    assert.ok(victory.xp>lit.payload.game.xp&&victory.cores>lit.payload.game.cores);
    assert.ok(paid.revision>lit.revision);
    report.growth={discovery:discovered.payload.game.xp,seal:lit.payload.game.xp,victory:victory.xp,cores:victory.cores};
  }
  phase='reload';
  scripts.clear();
  await page.reload({waitUntil:'domcontentloaded'});
  await world();
  await ledger();
  await checkRuins();
  assert.match(await ruins().first().innerText(),/已点亮/);
  const restored=await snapshot();
  const earned=restored.payload.game;
  for(const key of ['litRuins','defeatedEnemies','winStreak'])
    assert.deepEqual(earned[key],paid.payload.game[key],'Missing restored '+key);
  assert.ok(earned.xp>=paid.payload.game.xp&&earned.cores>=paid.payload.game.cores);
  assert.deepEqual(flags(earned,'quizSolved'),[]);
  assert.deepEqual(flags(earned,'knowledge'),[]);
  assert.deepEqual(flags(restored.payload.atlas,'completed'),[]);
  await preferences();
  await clean.close();
  await legacySession(earned);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log(JSON.stringify({...report,result:'PASS'}));
} catch(error) {
  console.error(JSON.stringify({...report,phase,errors:errors.slice(0,5),
    text:await page?.evaluate(()=>document.body.innerText.slice(0,900)).catch(()=>'')}));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
}
