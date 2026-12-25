// Compare the emitted lookup, runtime recomputation and the preceding build.
// No ground data or shader uniforms are supplied by the test.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [before,after,out]=process.argv.slice(2);
const bakedReference=process.argv.includes('--baked-reference');
assert.ok(before && after && out,'terrain-atlas.mjs PREVIOUS_URL URL OUT [--baked-reference]');
await mkdir(out,{recursive:true});
const report={runs:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const mode of ['regular','compact','review']) {
    for (const source of ['original','baked','missing']) {
      if (mode==='review' && source==='missing') continue;
      const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
      page.on('pageerror',e=>report.errors.push(e.message));
      page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text());});
      const url=source==='original'?before:after;
      const maps=[];
      page.on('response',r=>{if (/continent-height-.+\.bin$/.test(r.url())) maps.push([r.status(),r.url()]);});
      if (source==='missing') await page.route('**/continent-height-*.bin',r=>r.fulfill({status:204}));
      await page.addInitScript(mode=>{
        if (mode==='compact') {
          Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
          Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        }
        if (mode==='review') window.__worldWaterVariant='review';
        window.__THREE_DEVTOOLS__=new EventTarget();
        window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
          if (!r.isWebGLRenderer) return;
          const draw=r.render;
          r.render=function(scene,camera){
            const rt=this.getRenderTarget();
            if (rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera) {
              window.observedView={scene,renderer:this};
            }
            return draw.apply(this,arguments);
          };
        });
      },mode);
      await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.observedView && window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
      const evidence=await page.evaluate(async()=>{
        const {scene,renderer}=window.observedView;
        const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(n=>n.toString(16).padStart(2,'0')).join('');
        const terrain=scene.getObjectByName('macro-continent');
        const land=terrain.children.find(o=>o.geometry?.attributes.aGorgeWetness);
        const {attributes,index}=land.geometry;
        const uniforms=renderer.properties.get(land.material).uniforms;
        const hashes={};
        for (const [k,v] of Object.entries({...attributes,index})) hashes[k]=await hash(v.array);
        for (const k of ['landData','growthTexture']) hashes[k]=await hash(uniforms[k].value.image.data);
        for (const id of ['golden-rim','mirror-falls','amethyst-coast']) {
          const geo=scene.getObjectByName(id+'-cascade-pools').geometry;
          hashes[id]=await hash(geo.attributes.position.array);
        }
        // Hash the final, sightline-adjusted positions, including offscreen batches.
        // Counting instances alone misses a changed random stream or a swapped tile.
        const grove=scene.getObjectByName('macro-groves');
        const groups={transforms:[],tints:[],boulders:[],fireflies:[]};
        let instances=0;
        grove.traverse(o=>{
          if (o.isInstancedMesh) {
            instances+=o.count;
            groups.transforms.push(o.instanceMatrix.array);
            if(o.instanceColor) groups.tints.push(o.instanceColor.array);
          }
          if (o.name==='field-boulders') groups.boulders.push(o.geometry.attributes.position.array);
          if (o.isPoints && o.geometry.attributes.aPhase) {
            groups.fireflies.push(o.geometry.attributes.position.array,o.geometry.attributes.aPhase.array);
          }
        });
        for (const [key,arrays] of Object.entries(groups)) {
          if(!arrays.length)throw new Error('Missing grove data: '+key);
          const pieces=await Promise.all(arrays.map(a=>hash(a)));
          hashes[key]=await hash(new TextEncoder().encode(pieces.join('/')));
        }
        return {hashes,instances,vertices:attributes.position.count,programs:renderer.info.programs.length};
      });
      report.runs.push({source,mode,maps,...evidence});
      console.log(mode,source,evidence.vertices,evidence.programs,maps.length);
      await page.close();
      assert.deepEqual(maps.map(m=>m[0]),source==='original' && !bakedReference?[]:[source==='missing'?204:200]);
      const original=report.runs.find(r=>r.mode===mode);
      assert.equal(evidence.instances,original.instances);
      assert.deepEqual(evidence.hashes,original.hashes);
    }
  }
  // Desktop and review now share the same dense mountain grid. Compact
  // keeps its own spacing around the bridge and the gorge approaches.
  const mode = name => report.runs.find(run => run.mode === name && run.source === 'baked');
  assert.deepEqual(mode('review').hashes, mode('regular').hashes);
  assert.ok(mode('compact').vertices < mode('regular').vertices);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  await browser.close();
  await writeFile(join(out,'terrain-check.json'),JSON.stringify(report,null,2));
}
