// node --single-threaded scripts/qa/phone-hd-lan.mjs dist-phone report.json
// Playwright fulfills every request locally. No listener, public upload or
// real device is involved. The server's opt-in is checked by phone-lan.mjs.
import assert from 'node:assert/strict';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { chromium } from 'playwright';

const [dist,out] = process.argv.slice(2);
assert(dist && out, 'Supply the HD build and report file');
const root = await realpath(dist);
const type = {
  '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.json':'application/json',
  '.wasm':'application/wasm', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp',
  '.woff2':'font/woff2', '.glb':'model/gltf-binary',
};
const browser = await chromium.launch({channel:'chrome'});
const results = [];
async function exercise(mode) {
  const base = mode==='outside' ? 'http://preview.example.test' : 'http://192.168.48.9:5173';
  const screen = {width:932,height:430};
  const ctx = await browser.newContext({serviceWorkers:'block',viewport:screen,screen,
    hasTouch:true,isMobile:true,deviceScaleFactor:3});
  const counts = {mode,manifests:0,models:0,workers:0,foreign:0};
  const errors = [];
  const page = await ctx.newPage();
  function diagnose(message) {
    if (message.includes('SHA-256 mismatch')) errors.push('mismatch');
    else if (message.includes('verification requires HTTPS')) errors.push('untrusted');
    else errors.push('unexpected');
  }
  page.on('pageerror',e=>diagnose(e.message));
  page.on('console',m=>{if (m.type()==='error') diagnose(m.text());});
  await ctx.route('**/*',async route=>{
    const u = new URL(route.request().url());
    if (u.origin!==base) { counts.foreign++; return route.abort(); }
    const key = decodeURIComponent(u.pathname).slice(1)||'index.html';
    let file;
    try { file=await realpath(resolve(root,key)); } catch { return route.fulfill({status:404}); }
    const inside = relative(root,file);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) return route.abort();
    const body = await readFile(file);
    const manifest = key==='hd-pack/pack-manifest.json', model = key.endsWith('.glb');
    if (manifest) counts.manifests++;
    if (model) counts.models++;
    if (key.includes('lanDigest.worker-')) counts.workers++;
    // Simulate transfer damage in memory, never change the built pack.
    if ((manifest&&mode==='manifest') || (model&&mode==='model')) body[body.length-1]^=1;
    const headers = (model||manifest) && mode!=='unmarked' ? {'X-Skyvale-Preview':'lan'} : {};
    await route.fulfill({status:200,contentType:type[extname(file)]??'application/octet-stream',body,headers});
  });
  try {
    await page.goto(base+'/?playtest=1#/world',{waitUntil:'domcontentloaded'});
    assert(await page.evaluate(()=>!isSecureContext && !crypto.subtle));
    const until = Date.now()+120000;
    let ready = false;
    do {
      ready = await page.evaluate(()=>!!window.__worldPerf?.active && !document.querySelector('.world__loading'));
      if (ready || errors.length) break;
      await page.waitForTimeout(120);
    } while (Date.now()<until);
    assert.equal(counts.foreign,0);
    assert.equal(counts.manifests,1);
    const intact = mode==='local', marked = mode!=='outside' && mode!=='unmarked';
    assert.equal(ready,intact,mode+' readiness');
    assert.equal(counts.workers>0,marked,mode+' worker');
    assert.equal(counts.models>0,intact || mode==='model',mode+' payload');
    if (intact) assert.deepEqual(errors,[]);
    else assert.equal(errors[0],marked?'mismatch':'untrusted',mode+' refusal');
    results.push({...counts,ready,status:errors[0]??'ready'});
  } finally { await ctx.close(); }
}
try {
  for (const mode of ['unmarked','outside','manifest','model','local']) await exercise(mode);
  console.log('Local phone integrity PASS',results.length);
} finally {
  await browser.close();
  await writeFile(out,JSON.stringify({results},null,2));
}
