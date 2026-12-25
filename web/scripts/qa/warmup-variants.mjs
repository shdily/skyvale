// Compare the HDR warm-up list to the actual target tree, including hidden actors.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const [server,file]=process.argv.slice(2);
const url=new URL(server);
assert(file&&['127.0.0.1','localhost'].includes(url.hostname));
url.hash='/world';
const browser=await chromium.launch({channel:'chrome'});
const report={runs:[],errors:[]};
try{
  for(const touch of [false,true]){
    const page=await browser.newPage({viewport:touch?{width:844,height:390}:{width:1920,height:1080},
      hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,256))});
    await page.addInitScript(()=>{
      const records=window.variants=[];
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const compile=r.compile;
        const scan=root=>{
          const keys=new Set(),materials=new Set();
          let count=0;
          root.traverse(o=>{
            if(!(o.isMesh||o.isLine||o.isPoints||o.isSprite)||!o.material)return;
            const geometry=o.geometry,attrib=geometry.attributes,morph=geometry.morphAttributes;
            for(const mat of Array.isArray(o.material)?o.material:[o.material]){
              count++;
              materials.add(mat);
              // Independently encode r170 object flags. All other fields come from
              // the material itself, the renderer, or the common target scene.
              keys.add([mat.uuid,!!o.isPoints,!!o.isSprite,!!o.isLine,!!o.isSkinnedMesh,
                !!o.isBatchedMesh,!!o._colorsTexture,!!o.isInstancedMesh,!!o.instanceColor,!!o.morphTexture,
                !!attrib.tangent,attrib.color?.itemSize===4,!!o.isPoints&&!!attrib.uv,
                ...['position','color','normal'].map(t=>morph[t]?.length??-1)].join('/'));
            }
          });
          return {keys,count,materials};
        };
        r.compile=function(batch,camera,target){
          const complete=scan(target??batch), compact=scan(batch);
          const t=performance.now();
          const result=compile.apply(r,arguments);
          const ms=performance.now()-t;
          records.push({hdr:!!r.getRenderTarget()?.depthTexture,all:complete.count,visits:compact.count,
            variants:compact.keys.size,materials:complete.materials.size,returned:result.size,ms,
            missing:[...complete.keys].filter(k=>!compact.keys.has(k)),
            extra:[...compact.keys].filter(k=>!complete.keys.has(k)),
            skipped:[...complete.materials].filter(m=>!result.has(m)).map(m=>m.uuid)});
          return result;
        };
      });
    });
    await page.goto(url.href,{waitUntil:'commit'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
    const rows=await page.evaluate(()=>window.variants);
    report.runs.push({touch,rows});
    const hdr=rows.filter(v=>v.hdr);
    const sum=k=>hdr.reduce((a,r)=>a+r[k],0);
    console.log({touch,hdr:hdr.length,all:sum('all'),visits:sum('visits'),variants:sum('variants'),ms:sum('ms')});
    assert(hdr.length>=2&&sum('all')>sum('visits'));
    for(const r of rows){
      assert.equal(r.materials,r.returned);
      assert.deepEqual([...r.missing,...r.extra,...r.skipped],[]);
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
}finally{
  await writeFile(file,JSON.stringify(report,null,2));
  await browser.close();
}
