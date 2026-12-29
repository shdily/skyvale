// Exercise the installed production app, including a positive control which
// must actually load the optional study route. No saved profile or screenshots.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { actionPanel, playAction } from './action-campaign.mjs';

const [folder='dist',tier='oss']=process.argv.slice(2).filter(v=>v!=='--legacy-turns');
const dist = resolve(folder);
const index = JSON.parse(await readFile(resolve(dist, '../.cache/adventure', basename(dist) + '.json'), 'utf8'));
const modules = Object.entries(index.chunks);
assert(modules.some(([,c]) => c.tf > 0) && modules.some(([,c]) => c.study > 0), 'Missing positive controls');
for (const [name, c] of modules) {
  const file = await readFile(resolve(dist, name));
  assert.equal(createHash('sha256').update(file).digest('hex'), c.hash, 'Stale QA index for ' + name);
}
let browser, server, page;
const errors = [], scripts = new Set(), requests = [];
let phase = 'root';
const report = {tier, errors, requests,combat:process.argv.includes('--legacy-turns')?'turns':'action'};
const clinical = /TensorFlow|tfjs|训练集|测试集|学习率|调参|欠拟合|过拟合|知识卡|知识试炼|答题|听课|课程|梯度下降|神经网络|损失函数|模型训练|AI 实验室/i;
function audit(label) {
  return page.evaluate(() => document.body.innerText).then(text => assert.doesNotMatch(text, clinical, label));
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
async function network() {
  const urls = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => new URL(e.name).origin === location.origin).map(e => new URL(e.name).pathname.slice(1)));
  const files = [...new Set([...scripts, ...urls.filter(name => name.endsWith('.js'))])];
  const loaded = files.filter(name => index.chunks[name]?.tf || index.chunks[name]?.study);
  const unclassified = files.filter(name => !index.chunks[name] && !/worker|basis_transcoder/i.test(name));
  assert.deepEqual(unclassified, [], 'Unclassified scripts');
  assert.deepEqual(loaded, [], 'Study module requested in ' + phase);
  assert.deepEqual(requests, []);
  for (const name of index.entry) assert(files.includes(name), 'Did not exercise ' + name);
  return files;
}
try {
  server = await preview({configFile:false, build:{outDir:dist}, preview:{host:'127.0.0.1',port:0,strictPort:true}});
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
  browser = await chromium.launch({channel:'chrome'});
  page = await browser.newPage({viewport:{width:1600,height:900}});
  page.setDefaultTimeout(18000);
  page.on('pageerror', err => errors.push(err.message.slice(0, 800)));
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL/i.test(msg.text())) {
      errors.push(msg.text().slice(0,1200));
    }
  });
  page.on('response', res => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + res.url().slice(0,200));
  });
  page.on('request', req => {
    if (!req.url().startsWith('http')) return;
    const path = new URL(req.url()).pathname.slice(1);
    if (path.endsWith('.js')) scripts.add(path);
    if (phase !== 'study' && (/tensorflow|tfjs|[\\/](?:lab|pipeline|lessons?|knowledge)(?:[.\/-]|$)/i.test(path)
      || index.chunks[path]?.tf || index.chunks[path]?.study)) requests.push([phase,path]);
  });
  await page.goto(base, { waitUntil:'domcontentloaded' });
  await waitWorld();
  const world = page.locator('.world');
  assert.equal(await world.getAttribute('data-game-mode'), 'adventure');
  assert.equal(await world.getAttribute('data-asset-tier'), tier);
  assert.notEqual(await world.getAttribute('data-playtest'), 'true');
  const initial = await network();
  report.initialJS = initial.length;
  report.gzipBytes = (await Promise.all(initial.map(async name =>
    gzipSync(await readFile(resolve(dist,name))).length))).reduce((a,b) => a+b, 0);
  await audit('first arrival');
  console.log('adventure startup', report.initialJS, 'scripts, gzip', report.gzipBytes, 'bytes');
  phase = 'journal';
  await ledger();
  await audit('journal');
  const ruins = page.locator('.world__log-item').filter({
    has:page.locator('.world__log-main b').filter({hasText:/^(?:0[1-9]|1[0-9]|2[01])$/}),
  });
  assert.equal(await ruins.count(), 21);
  // The adventure journal presents a single expedition, while saved keys keep their chapter numbers.
  assert.deepEqual((await ruins.locator('.world__log-main b').allTextContents()).sort(),
    Array.from({length:21}, (_,i) => String(i + 1).padStart(2, '0')));
  // Locked shortcuts must not teleport or pay a discovery reward.
  await ruins.last().click();
  await page.locator('.toast__text').filter({hasText:'先解开通往目标区域的渡门。'}).waitFor();
  assert.equal(await page.locator('.wind-seal').count(), 0);
  phase = 'ruin';
  await ledger();
  await ruins.first().click();
  const seal = page.locator('.wind-seal');
  await seal.waitFor({state:'visible'});
  await audit('wind seal');
  const off = seal.locator('button[aria-pressed="false"]');
  let turns = 0;
  while (await off.count() && turns < 10) {
    await off.first().click();
    turns++;
  }
  assert(turns > 0 && turns < 10);
  report.sealTurns = turns;
  await seal.waitFor({state:'hidden'});
  await ledger();
  assert.match(await ruins.first().innerText(), /已点亮/);
  phase = 'battle';
  await page.locator('.world__log-item').filter({hasText:'前往挑战'}).first().click();
  if(process.argv.includes('--legacy-turns')) {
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
  // Full reload also checks that adventure is persistent across sessions.
  phase = 'reload';
  await page.reload({waitUntil:'domcontentloaded'});
  await waitWorld();
  await ledger();
  assert.match(await ruins.first().innerText(), /已点亮/);
  await page.locator('.world__preferences > summary').click();
  await page.getByRole('link', { name:'返回启程页' }).click();
  await page.locator('.journey-mode[data-mode=adventure]').waitFor();
  await network();
  phase = 'study';
  await page.locator('.journey-mode[data-mode=study]').click();
  await page.locator('.home2').waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mtlab.settings')).state.gameMode), 'study');
  assert([...scripts].some(name => index.chunks[name]?.study), 'Study positive control did not load');
  await page.goto(base + '#/start');
  await page.locator('.journey-mode[data-mode=adventure]').click();
  await waitWorld();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mtlab.settings')).state.gameMode), 'adventure');
  assert.deepEqual(errors, []);
  assert(report.gzipBytes <= 3800000, 'Initial JavaScript exceeded 3.8 MB gzip');
  console.log(JSON.stringify({...report, result:'PASS'}));
} catch (error) {
  console.error(JSON.stringify({ ...report, phase, errors:errors.slice(0,5),
    text:await page?.evaluate(() => document.body.innerText.slice(0,900)).catch(() => '') }));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
}
