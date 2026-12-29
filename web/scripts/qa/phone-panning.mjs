// Profile repeated, identical panning on a fresh local game. Optional
// isolation passes change the diagnostic page only. Never publish those
// readings as game performance.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const [server,out,list='default',scale='3']=process.argv.slice(2);
const url=new URL(server);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
const profiles={
  default:'',
  pins:'.world__pins{visibility:hidden!important}',
  bearing:'.field-bearing{visibility:hidden!important}',
  unfiltered:'.world *,.world *::before,.world *::after{filter:none!important;backdrop-filter:none!important}',
  arrow:'.field-bearing svg{transform:none!important}',
  strip:'.field-bearing__strip{transform:none!important}',
  mask:'.field-bearing__window{mask-image:none!important}',
  spin:'.field-bearing svg{will-change:transform}',
  layers:'.field-bearing svg,.field-bearing__strip{will-change:transform}',
  fixed:'.field-bearing svg,.field-bearing__strip{transform:none!important}',
  ground:'.world>*:not(.world__canvas){visibility:hidden!important}',
};
await mkdir(out,{recursive:true});
const results=[];
for(const name of list.split(',')){
  const profile=name.replace(/\d+$/,'');
  assert(Object.hasOwn(profiles,profile));
  const browser=await chromium.launch({channel:'chrome'});
  const viewport={width:844,height:390};
  const row={name,viewport,errors:[],passes:[]};
  results.push(row);
  try{
    const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:+scale});
    page.on('pageerror',e=>row.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|Shader Error|context lost/i.test(m.text()))row.errors.push(m.text().slice(0,290))});
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
      Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
      const moves=window.pan={frames:[],touch:[],tasks:[]};
      window.addEventListener('pointermove',e=>moves.touch.push([performance.now(),e.clientX]),true);
      new PerformanceObserver(l=>l.getEntries().forEach(e=>moves.tasks.push([e.startTime,e.duration]))).observe({type:'longtask'});
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        let hdr,yaw,drawAt;
        r.render=function(scene,camera){
          const target=r.getRenderTarget(),start=performance.now();
          const result=render.apply(this,arguments);
          if(!r.domElement.matches('.world__canvas canvas'))return result;
          if(target?.depthTexture&&camera.isPerspectiveCamera&&target.texture.type===1016&&target.width===r.domElement.width){
            if(target.height!==r.domElement.height)throw Error('World HDR height mismatch');
            drawAt=start;
            hdr=target.texture;
            const a=camera.matrixWorld.elements;
            yaw=Math.atan2(a[8],a[10]);
          }else if(!target&&hdr&&scene.children[0]?.material?.uniforms?.tDrawn?.value===hdr){
            const t=performance.now();
            moves.frames.push([t,yaw,t-drawAt,r.info.memory.geometries,r.info.memory.textures,r.info.programs.length]);
            moves.buffer=[r.domElement.width,r.domElement.height];
            hdr=null;
          }
          return result;
        };
      });
    });
    const cdp=await page.context().newCDPSession(page);
    await page.goto(url.href,{waitUntil:'commit'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
    if(profiles[profile])await page.addStyleTag({content:profiles[profile]});
    await page.waitForTimeout(1400);
    const send=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,
      touchPoints:x==null?[]:[{x:Math.round(x),y:160,id:1}]});
    const frameRaw=[];
    for(let i=0;i<3;i++){
      const start=await page.evaluate(()=>performance.now());
      await send('touchStart',650);
      for(let j=1;j<=48;j++)await send('touchMove',650-7.6*j);
      for(let j=47;j>=0;j--)await send('touchMove',650-7.6*j);
      await send('touchEnd');
      const end=await page.evaluate(()=>performance.now());
      const raw=await page.evaluate(([start,end])=>{
        const select=list=>list.filter(([t])=>t>=start&&t<=end);
        const {frames,touch,tasks,buffer}=window.pan;
        return {frames:select(frames),touch:select(touch),tasks:select(tasks),buffer};
      },[start,end]);
      frameRaw.push(raw);
      const frames=raw.frames;
      assert(frames.length>4);
      const gaps=frames.slice(1).map(([t],i)=>[t-frames[i][0],i+1]).sort((a,b)=>a[0]-b[0]);
      const [max,at]=gaps.at(-1);
      row.buffer=raw.buffer;
      const degrees=frames.map(x=>x[1]);
      const fps=1000*(frames.length-1)/(frames.at(-1)[0]-frames[0][0]);
      const movement=Math.max(...degrees)-Math.min(...degrees);
      const details={fps,p95:gaps[Math.floor(.95*gaps.length)][0],max,movement,
        tasks:raw.tasks,at,before:frames[at-1].slice(1),after:frames[at].slice(1)};
      assert(movement>1,'incomplete gesture');
      row.passes.push(details);
      await page.waitForTimeout(240);
    }
    console.log(name,row.passes.map(t=>[t.fps,t.p95,t.max].map(Math.round)));
    await writeFile(join(out,name+'-trace.json'),JSON.stringify(frameRaw));
    await page.screenshot({path:join(out,name+'.png'),scale:'css'});
    assert.equal(row.errors.length,0);
  }finally{
    await writeFile(join(out,'pans.json'),JSON.stringify(results,null,2));
    await browser.close();
  }
}
