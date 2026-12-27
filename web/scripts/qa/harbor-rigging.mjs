// Follow camera only. Walk the public quay, look up into the sails,
// then compare the matrices submitted to the reflected and direct passes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url,out] = process.argv.slice(2);
assert.ok(url && out, 'harbor-rigging.mjs URL OUT');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const viewport={width:1920,height:1080};
const page=await browser.newPage({viewport,deviceScaleFactor:1});
const report={url,errors:[],views:[]};
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
await page.addInitScript(()=>{
  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if(!r.isWebGLRenderer)return;
    const render=r.render;
    let frame=0,boat;
    r.render=function(scene,camera){
      const rt=r.getRenderTarget();
      // Presentation ends a frame regardless of whether the mirror ran
      // before the main camera or during its water draw.
      if(!rt && scene.children[0]?.material?.uniforms?.tDrawn) frame++;
      if(camera.isPerspectiveCamera && rt?.depthTexture && rt.width===1920 && rt.height===1080){
        if(!boat)scene.traverse(o=>{
          if(o.parent?.position.x!==-114 || o.material?.customProgramCacheKey?.()!=='painted-harbor-canvas')return;
          boat=o.parent;
          window.shipDraws=[];
          for(const part of boat.children){
            const id=part.material?.customProgramCacheKey?.();
            const surface=id==='painted-joinery' ? id+'-'+part.material.userData.paintFinish : id;
            const kind={'painted-harbor-canvas':'canvas','painted-joinery-hull':'hull','painted-joinery-lamp':'lights'}[surface];
            if(!kind)continue;
            const old=part.onBeforeRender;
            part.onBeforeRender=function(renderer,world,eye,...args){
              old.call(this,renderer,world,eye,...args);
              const target=renderer.getRenderTarget();
              if(!target || !eye.isPerspectiveCamera)return;
              window.shipDraws.push({frame,kind,camera:eye.position.y,pass:[target.width,target.height],
                matrix:this.matrixWorld.toArray()});
              if(window.shipDraws.length>900)window.shipDraws.splice(0,300);
            };
          }
        });
      }
      return render.apply(this,arguments);
    };
  });
});
const turn=async(dx,dy)=>{
  await page.mouse.move(905,548);
  await page.mouse.down();
  await page.mouse.move(905+dx,548+dy,{steps:22});
  await page.mouse.up();
};
const walk=async x=>{
  await page.keyboard.down('w');
  try{await page.waitForFunction(x=>window.__worldPerf.x<=x,x,{timeout:10000});}
  finally{await page.keyboard.up('w');}
};
async function shot(name){
  await page.waitForTimeout(550);
  const location=await page.evaluate(()=>{
    const {x,z,weather}=window.__worldPerf;
    return {x,z,weather};
  });
  report.views.push({name,...location});
  await page.screenshot({path:join(out,name+'.png')});
}
try{
  await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
  await page.evaluate(()=>{
    window.__worldSetWeather('sunset',true);
    window.__worldPlacePlayer(-87,10,Math.PI/2,.10,6);
  });
  await shot('pier');
  await walk(-103);
  await turn(-241,-83);
  await shot('canvas');
  await turn(0,106);
  await shot('bow');
  await turn(241,-23);
  await walk(-111);
  await turn(-340,-30);
  await shot('broadside');
  await turn(0,60);
  await shot('ripples');
  await page.waitForTimeout(450);
  await shot('ripples-b');
  const rows=await page.evaluate(()=>window.shipDraws);
  assert.ok(rows?.length,'No boat in the HDR scene');
  const reflected=rows.filter(r=>r.camera< -1.35);
  const frames=[...new Set(reflected.map(r=>r.frame))];
  report.samples=rows;
  report.pairs=[];
  for(const frame of frames){
    const group=rows.filter(r=>r.frame===frame);
    const kinds=['canvas','hull','lights'];
    if(!kinds.every(k=>group.some(r=>r.kind===k && r.camera< -1.35) &&
        group.some(r=>r.kind===k && r.pass[0]===1920 && r.camera> -1.35))) continue;
    const m=group[0].matrix;
    for(const r of group)assert.deepEqual(r.matrix,m);
    report.pairs.push({frame,heave:m[13],roll:m[1]});
  }
  const y=report.pairs.map(p=>p.heave);
  report.amplitude=Math.max(...y)-Math.min(...y);
  await turn(340,-30);
  await walk(-121);
  await shot('gate');
  assert.ok(report.views.every(v=>v.weather==='sunset' && Math.abs(v.z-10)<2));
  assert.ok(report.pairs.length>5 && report.amplitude>.01,'Need matching moving reflection passes');
  assert.deepEqual(report.errors,[]);
}finally{
  await writeFile(join(out,'rigging.json'),JSON.stringify(report));
  console.log(report.views,report.pairs?.length,report.amplitude,report.errors.slice(0,2));
  await browser.close();
}
