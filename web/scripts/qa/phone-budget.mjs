// Local-only probe. Timing queries are optional and do not affect the game build.
// Times come from the host GPU, even in touch emulation. Use the on-device meter
// to check actual phone frame submission rate.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [origin,out,ratio='3',limit='4',route='opening']=process.argv.slice(2);
const url=new URL(origin);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
await mkdir(out,{recursive:true});
const viewport={width:932,height:430};
const report={viewport,route,dpr:+ratio,scale:+limit,errors:[],phases:[]};
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:+ratio});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|Shader Error|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,500))});
  await page.addInitScript(()=>{
    const log=window.trial={mark:'',frames:[],queries:[],groups:{},tasks:[],moves:[],sizes:[],memory:navigator.deviceMemory};
    if(PerformanceObserver.supportedEntryTypes.includes('longtask'))
      new PerformanceObserver(l=>l.getEntries().forEach(e=>log.tasks.push([log.mark,e.startTime,e.duration]))).observe({type:'longtask'});
    addEventListener('pointermove',e=>log.moves.push([log.mark,performance.now(),e.clientX]),true);
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const gl=r.getContext(), timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const pending=[];
      let start=0,yaw=0,track=false,collect=false,info,active,index=0,target;
      function stop(){
        if(active){gl.endQuery(timer.TIME_ELAPSED_EXT);pending.push(active);active=null}
      }
      function begin(key){
        if(!timer||!collect||key===active?.key)return;
        stop();
        active={query:gl.createQuery(),key,index,mark:log.mark};
        gl.beginQuery(timer.TIME_ELAPSED_EXT,active.query);
      }
      function drain(){
        if(!timer||!pending.length)return;
        if(gl.getParameter(timer.GPU_DISJOINT_EXT)){
          for(const v of pending)gl.deleteQuery(v.query);
          pending.length=0;
          return;
        }
        while(pending.length&&gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
          const {query,key,index,mark}=pending.shift();
          log.queries.push([mark,index,key,gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6]);
          gl.deleteQuery(query);
        }
      }
      const draw=r.renderBufferDirect;
      r.renderBufferDirect=function(c,s,g,m,o,group){
        if(!track||!collect)return draw.apply(this,arguments);
        const rt=r.getRenderTarget(), roots=[];
        for(let a=o;a;a=a.parent)if(a.name)roots.push(a.name);
        const key=rt==null?'display':rt.width!==r.domElement.width?'offscreen-'+rt.width:
          (roots.at(-1)||m.type);
        if(log.mark.startsWith('sweep'))begin(key);
        const count=JSON.stringify([key,roots.slice(0,3).join('/'),m.type,m.customProgramCacheKey().slice(-26),!!m.transparent]);
        const row=log.groups[log.mark][count]??=[0,0,0];
        const n=o.isInstancedMesh?o.count:g.isInstancedBufferGeometry?g.instanceCount:1;
        const limit=g.index?.count??g.attributes.position?.count??0;
        const start=Math.max(g.drawRange.start,group?.start??0);
        const end=Math.min(limit,g.drawRange.start+g.drawRange.count,
          group?group.start+group.count:Infinity);
        const faces=Math.max(0,end-start)/3*n;
        row[0]++;row[1]+=faces;row[2]+=n;
        return draw.apply(this,arguments);
      };
      const render=r.render;
      r.render=function(scene,camera){
        const rt=r.getRenderTarget();
        if(!r.domElement.matches('.world__canvas canvas'))return render.apply(this,arguments);
        const hdr=rt?.depthTexture&&rt.texture.type===1016&&camera.isPerspectiveCamera
          &&rt.width===r.domElement.width&&rt.height===r.domElement.height;
        const display=!rt&&scene.children[0]?.material?.uniforms?.tDrawn;
        if(hdr&&!track){
          target=rt.texture;
          const previous=log.sizes.at(-1);
          if(!previous || previous[1]!==rt.width || previous[2]!==rt.height) {
            log.sizes.push([log.mark,rt.width,rt.height]);
          }
          drain();
          track=true;
          index++;
          start=performance.now();
          const a=camera.matrixWorld.elements;
          yaw=Math.atan2(a[8],a[10]);
          collect=log.mark.startsWith('sweep')||log.mark==='total';
          if(collect){
            log.groups[log.mark]??={};
            log.target=[rt.width,rt.height,rt.samples,rt.texture.generateMipmaps];
            begin('world');
          }
        }
        if(display&&log.mark&&(!track||target!==display.value))throw Error('Missing full-size world HDR pass');
        if(display&&track)begin('display');
        const result=render.apply(this,arguments);
        if(hdr&&track){
          info=[r.info.render.calls,r.info.render.triangles,r.info.programs.length];
          stop();
        }
        if(display&&track){
          stop();
          const t=performance.now();
          log.frames.push([log.mark,index,t,t-start,yaw,...info]);
          track=collect=false;
        }
        return result;
      };
    });
  });
  const cdp=await page.context().newCDPSession(page);
  await page.goto(url.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
  if(route==='camp')await page.evaluate(()=>__worldPlacePlayer(-22.35,40.5,0,.14,7.12));
  await page.waitForTimeout(900);
  const phase=name=>page.evaluate(name=>{window.trial.mark=name},name);
  const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y:166,id:1}]});
  const drag=async(name,n)=>{
    await phase(name);
    await touch('touchStart',718);
    for(let j=1;j<=n;j++)await touch('touchMove',718-430*j/n);
    for(let j=n-1;j>=0;j--)await touch('touchMove',718-430*j/n);
    await touch('touchEnd');
    await phase('');
    await page.waitForTimeout(270);
  };
  await phase('rest');
  await page.waitForTimeout(1100);
  await drag('pan',56);
  await phase('total');
  await page.waitForTimeout(1250);
  await phase('');
  await drag('sweep',24);
  if(+limit>1){
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:+limit});
    await drag('slower',36);
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  }
  const raw=await page.evaluate(()=>window.trial);
  await writeFile(join(out,'trace.json'),JSON.stringify(raw));
  report.target=raw.target;
  report.sizes=raw.sizes;
  for(const name of ['rest','pan','total','sweep','slower']){
    const frames=raw.frames.filter(([m])=>m===name);
    if(!frames.length&&name==='slower'&&+limit<=1)continue;
    assert.ok(frames.length>1,'Missing frame intervals in '+name);
    const series=v=>{
      v.sort((a,b)=>a-b);
      return [.5,.95,1].map(q=>+(v[Math.ceil(v.length*q)-1]??0).toFixed(2));
    };
    const gaps=frames.slice(1).map((f,i)=>f[2]-frames[i][2]);
    const gpu={};
    for(const [m,i,k,t] of raw.queries)if(m===name){const row=gpu[k]??={};row[i]=(row[i]??0)+t}
    const spans=frames.map(f=>f[4]);
    const detail={name,n:frames.length,fps:+(1000*gaps.length/gaps.reduce((a,b)=>a+b,0)).toFixed(2),gap:series(gaps),
      submit:series(frames.map(f=>f[3])),calls:series(frames.map(f=>f[5])),tris:series(frames.map(f=>f[6])),
      rotation:Math.max(...spans)-Math.min(...spans),
      gpu:Object.fromEntries(Object.entries(gpu).map(([k,v])=>[k,series(Object.values(v))]))};
    report.phases.push(detail);
    console.log(name,detail.fps,detail.gap,detail.submit,detail.calls[0],detail.tris[0]);
    if(['pan','slower'].includes(name))assert.ok(detail.rotation>1);
  }
  assert.ok(!report.errors.length);
  // The original DPR may already exceed the device's HDR memory limit.
  // The initial allocation must survive every drag and the throttled pass.
  const pixels=raw.memory<=2?1280*720:raw.memory<=4?1600*900:1920*1080;
  const dpr=Math.min(+ratio,Math.sqrt(pixels/(viewport.width*viewport.height)));
  assert.deepEqual(raw.sizes[0].slice(1),[Math.floor(viewport.width*dpr),Math.floor(viewport.height*dpr)]);
  for(const [,w,h] of raw.sizes) {
    assert.deepEqual([w,h],raw.sizes[0].slice(1),'automatic downscaling under pressure');
    assert.ok(w*h<=pixels && w>=viewport.width*Math.min(1,dpr) && h>=viewport.height*Math.min(1,dpr));
    assert.ok(Math.abs(w-h*viewport.width/viewport.height)<3);
  }
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
