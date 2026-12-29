// Compare the emitted lookup, runtime recomputation and the preceding build.
// No ground data or shader uniforms are supplied by the test.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const [before,after,out]=process.argv.slice(2);
const bakedReference=process.argv.includes('--baked-reference');
assert.ok(before && after && out,'terrain-atlas.mjs PREVIOUS_URL URL OUT [--baked-reference]');
await mkdir(out,{recursive:true});
const report={runs:[],errors:[]};
const current=before==='--current-proof';
const cpuFile=join(out,'cpu.json');
const buffers=join(out,'buffers');
let cpu;
if(current) {
  assert.ok(process.argv[5],'--current-proof requires the built atlas');
  execFileSync(process.execPath,['--single-threaded','--v8-pool-size=1','scripts/qa/terrain-atlas-current.mjs',
      process.argv[5],cpuFile,'-',buffers],{windowsHide:true,stdio:'inherit'});
  cpu=JSON.parse(await readFile(cpuFile,'utf8'));
  assert.equal(cpu.passed,true);
  report.reference=cpu.reference;
  report.packet=cpu.packet;
}
// The two WebGL paths must agree bit for bit on every attribute. When a
// Node/Chrome math library rounds differently, also check each coordinate
// against the independent CPU reference, with a tenth of a millimetre cap.
async function verifyReference(page,run) {
  const {mode,hashes,instances,vertices}=run;
  const ref=cpu.runs.find(r=>r.mode===mode && r.source==='original');
  assert.equal(run.coarse,mode==='compact');
  assert.equal(instances,ref.instances);
  assert.equal(vertices,ref.vertices);
  assert.deepEqual(Object.keys(hashes).sort(),Object.keys(ref.hashes).sort());
  run.vectors={};
  for(const [key,expected] of Object.entries(ref.hashes)) {
    if(hashes[key]===expected) continue;
    if(key!=='position' && key!=='normal')assert.equal(hashes[key],expected,mode+' '+key);
    const reference=await readFile(join(buffers,mode+'-'+key+'.bin'));
    const rendered=Buffer.from(await page.evaluate(name=>{
      const land=window.observedView.scene.getObjectByName('macro-continent')
        .children.find(o=>o.geometry?.attributes.aGorgeWetness);
      const a=land.geometry.attributes[name].array;
      if(!(a instanceof Float32Array))throw Error(name+' not Float32');
      return new Uint8Array(a.buffer,a.byteOffset,a.byteLength).toBase64();
    },key),'base64');
    const xyz=(data,check)=>{
      assert.equal(data.byteLength,vertices*12);
      assert.equal(createHash('sha256').update(data).digest('hex'),check);
      return new Float32Array(data.buffer,data.byteOffset,3*vertices);
    };
    const a=xyz(reference,expected),b=xyz(rendered,hashes[key]);
    let maximum=0,changed=0,worst=-1;
    for(let i=0;i<a.length;i+=3) {
      const x=a[i]-b[i],y=a[i+1]-b[i+1],z=a[i+2]-b[i+2];
      if(key==='position')assert.ok(x===0 && z===0,'terrain shifted at vertex '+i/3);
      const error=Math.sqrt(x*x+y*y+z*z);
      assert.ok(Number.isFinite(error));
      if(error>0)changed++;
      if(error>maximum){maximum=error;worst=i/3;}
    }
    run.vectors[key]={vertices,maximum,changed,worst};
    assert.ok(maximum<0.0001,mode+' '+key+' '+JSON.stringify(run.vectors[key]));
  }
}
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const mode of ['regular','compact','review']) {
    for (const source of current?['baked','missing']:['original','baked','missing']) {
      if (!current && mode==='review' && source==='missing') continue;
      const landscape={width:932,height:430};
      const page=await browser.newPage(current && mode==='compact'
        ? {viewport:landscape,screen:landscape,hasTouch:true,isMobile:true,deviceScaleFactor:3}
        : {viewport:{width:1920,height:1080},deviceScaleFactor:1});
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
        return {coarse:matchMedia('(pointer: coarse)').matches,hashes,instances,vertices:attributes.position.count,programs:renderer.info.programs.length};
      });
      report.runs.push({source,mode,maps,...evidence});
      console.log(mode,source,evidence.vertices,evidence.programs,maps.length);
      if(current)await verifyReference(page,report.runs.at(-1));
      await page.close();
      assert.deepEqual(maps.map(m=>m[0]),source==='original' && !bakedReference?[]:[source==='missing'?204:200]);
      const original=report.runs.find(r=>r.mode===mode);
      assert.equal(evidence.vertices,original.vertices);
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
