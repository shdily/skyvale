import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';
const root = resolve(process.argv[2]);
const TYPES = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.ktx2':'image/ktx2','.wasm':'application/wasm','.glb':'model/gltf-binary','.bin':'application/octet-stream','.rgba16f':'application/octet-stream' };
const server = createServer(async (req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');let f=normalize(join(root,decodeURIComponent(u.pathname)));if(!f.startsWith(root)){res.writeHead(403).end();return;}const i=await stat(f).catch(()=>null);if(!i||i.isDirectory())f=join(root,'index.html');res.writeHead(200,{'content-type':TYPES[extname(f)]??'application/octet-stream','cache-control':'no-store'});res.end(await readFile(f));}catch{res.writeHead(404).end();}});
await new Promise(d=>server.listen(0,'127.0.0.1',d));
const base=`http://127.0.0.1:${server.address().port}/`;
for (const [label, screen] of [['runtime-1080p',{width:1920,height:1080}],['review-8k-screen',{width:7680,height:4320}]]) {
  const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const p=await b.newPage({viewport:{width:1536,height:864},screen,deviceScaleFactor:1});
  await p.addInitScript(()=>{window.__THREE_DEVTOOLS__=new EventTarget();window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{if(r.isWebGLRenderer&&!window.__r){window.__r=r;}});});
  await p.goto(new URL('#/world',base).href,{waitUntil:'commit'});
  await p.waitForFunction(()=>window.__worldPerf?.active+window.__worldPerf?.dormant>0,null,{timeout:300000});
  await p.waitForTimeout(4000);
  const r = await p.evaluate(()=>({variant: window.__worldWaterVariantResolved ?? null, screenW: window.screen.width}));
  console.log(label, JSON.stringify(r));
  await b.close();
}
server.close();
