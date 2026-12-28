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
        let paged;
        r.compile=function(batch,camera,target){
          const compact=scan(batch), complete=target ? scan(target) : compact;
          const t=performance.now();
          const result=compile.apply(r,arguments);
          const ms=performance.now()-t;
          const hdr=!!r.getRenderTarget()?.depthTexture;
          const row={hdr,all:complete.count,visits:compact.count,
            variants:compact.keys.size,materials:complete.materials.size,returned:result.size,ms,
            missing:[...complete.keys].filter(k=>!compact.keys.has(k)),
            extra:[...compact.keys].filter(k=>!complete.keys.has(k)),
            skipped:[...complete.materials].filter(m=>!result.has(m)).map(m=>m.uuid)};
          records.push(row);
          // r170's third argument supplies light state. The empty object
          // primes PCF on the real scene, then its HDR meshes arrive in
          // pages. Retain the entire expected set until each key and
          // returned material appears under the same camera and environment.
          if(target?.isScene && batch.type==='Object3D' && !batch.children.length &&
              !compact.count && complete.count){
            row.lightSetup=true;
            row.targetVariants=complete.keys.size;
            row.pages=0;
            paged={row,camera,fog:target.fog,environment:target.environment};
          }else if(paged && hdr && !target && camera===paged.camera &&
              batch.isScene && !batch.children.length && compact.count &&
              batch.fog===paged.fog && batch.environment===paged.environment){
            const source=paged.row;
            const returned=new Set([...result].map(m=>m.uuid));
            source.pages++;
            source.missing=source.missing.filter(k=>!compact.keys.has(k));
            source.skipped=source.skipped.filter(id=>!returned.has(id));
            if(!source.missing.length&&!source.skipped.length)paged=undefined;
          }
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
      if(r.lightSetup){
        assert.equal(r.visits,0);
        assert.equal(r.returned,0);
        assert(r.pages>0,'No HDR pages followed the outdoor light setup');
        console.log({touch,pages:r.pages,materials:r.materials,variants:r.targetVariants});
      }else assert.equal(r.materials,r.returned);
      assert.deepEqual([...r.missing,...r.extra,...r.skipped],[]);
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
}finally{
  await writeFile(file,JSON.stringify(report,null,2));
  await browser.close();
}
