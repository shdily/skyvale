// Observe HDR submissions through a direct portal transition, including
// outdoor frames during any asynchronous preparation. No timing overrides.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [url,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const report={url,errors:[],runs:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  let trace;
  const traceRoom = process.env.ECHO_TRACE_ENTRY === '1' ? 'dawn-cavern' : process.env.ECHO_TRACE_ENTRY;
  const profiler=process.argv.includes('--profile') ? await page.context().newCDPSession(page) : null;
  async function traceStart() {
    trace = await page.context().newCDPSession(page);
    await trace.send('Tracing.start',{categories:'devtools.timeline,cc,gpu,blink.user_timing,v8,v8.execute,disabled-by-default-gpu.service,toplevel',transferMode:'ReturnAsStream'});
  }
  async function traceEnd() {
    const done = new Promise(resolve => trace.once('Tracing.tracingComplete', resolve));
    await trace.send('Tracing.end');
    const {stream} = await done;
    let result = '';
    for (;;) {
      const {data,eof} = await trace.send('IO.read',{handle:stream});
      result += data;
      if(eof)break;
    }
    await trace.send('IO.close',{handle:stream});
    await trace.detach();
    const {traceEvents} = JSON.parse(result);
    const threads = new Map(traceEvents.filter(e=>e.name==='thread_name').map(e=>[e.tid,e.args.name]));
    const mark = traceEvents.find(e=>e.name==='door-start');
    const rows=traceEvents.filter(e=>e.dur>6000 || e.name==='FireAnimationFrame' || e.name==='DrawFrame').map(e=>[
      +((e.ts-mark.ts)/1000).toFixed(2),+(e.dur/1000).toFixed(2),threads.get(e.tid),e.name
    ]).sort((a,b)=>a[0]-b[0]);
    await writeFile(join(out,'trace.json'),JSON.stringify(rows,null,2));
  }
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const state=window.timings={frames:[],calls:[]};
      const beat=(key,schedule)=>{
        const tick=()=>{
          if(state[key])state[key].push(performance.now());
          schedule(tick);
        };
        schedule(tick);
      };
      beat('callbacks',fn=>requestAnimationFrame(fn));
      beat('timers',fn=>setTimeout(fn,16));
      new PerformanceObserver(list=>{
        for(const task of list.getEntries()) {
          if(task.startTime>=state.start)state.tasks.push([task.startTime,task.duration]);
        }
      }).observe({entryTypes:['longtask']});
      const gl=r.getContext();
      let hdr;
      const record=(api,name)=>{
        const original=api[name];
        api[name]=function(...args){
          if(!state.enabled)return original.apply(this,args);
          const target=r.getRenderTarget();
          const start=performance.now();
          const result=original.apply(this,args);
          const end=performance.now();
          if(end-start>=3 || name==='compile')state.calls.push({name,start,end,ms:end-start,programs:r.info.programs.length});
          if(name==='render' && r.domElement.matches('.world__canvas canvas')){
            if(target?.depthTexture && target.texture.type===1016 && target.width===r.domElement.width &&
               target.height===r.domElement.height && args[1]?.isPerspectiveCamera) {
              const stage=args[0].children.find(o=>o.visible && o.name.startsWith('sanctuary-stage-'));
              hdr={tex:target.texture,ms:end-start,room:stage?.name.slice('sanctuary-stage-'.length)??null};
            }else if(!target && hdr && args[0].children?.[0]?.material?.uniforms?.tDrawn?.value===hdr.tex){
              state.frames.push({end,ms:hdr.ms,room:hdr.room,telemetry:window.__worldPerf?.sanctuaryId??null,programs:r.info.programs.length});
              hdr=undefined;
            }
          }
          return result;
        };
      };
      for(const key of ['getProgramInfoLog','getProgramParameter','getUniformLocation','getActiveUniform','getShaderInfoLog','bufferData','texImage2D','checkFramebufferStatus','linkProgram','compileShader','getParameter','shaderSource','createShader','getActiveAttrib','getAttribLocation','createProgram','attachShader','bindAttribLocation','getExtension','getShaderPrecisionFormat'])record(gl,key);
      record(r,'compile');
      record(r,'render');
    });
  });
  await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
  await page.evaluate(()=>window.timings.enabled=true);
  await page.waitForTimeout(800);
  if(profiler){
    await profiler.send('Profiler.enable');
    await profiler.send('Profiler.start');
  }
  for(const id of ['dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins','dawn-cavern','tide-echo-ruins']){
    for(const enter of [true,false]){
      const diagnostic=enter && id===traceRoom && !report.runs.some(run=>run.id===id);
      if(diagnostic)await traceStart();
      await page.evaluate(({id,enter})=>{
        if(enter)performance.mark('door-start');
        const m=window.timings;
        m.frames=m.frames.slice(-1);m.calls=[];
        m.start=performance.now();
        m.callbacks=[m.start];m.timers=[m.start];m.tasks=[];
        if(enter)window.__worldEnterSanctuary(id,true);
        else window.__worldExitSanctuary();
        m.returned=performance.now();
      },{id,enter});
      await page.waitForFunction(room=>window.timings.frames.some(f=>f.end>window.timings.start && f.room===room),enter?id:null,{timeout:10000});
      await page.waitForTimeout(460);
      if(diagnostic)await traceEnd();
      const {frames,calls,start,returned,callbacks,timers,tasks}=await page.evaluate(()=>window.timings);
      const first=frames.find(f=>f.end>start && f.room===(enter?id:null));
      const intervals=frames.slice(1).map((f,i)=>f.end-frames[i].end);
      const peak=Math.max(...intervals);
      const sync=returned-start;
      const wait=first.end-start;
      const over50=intervals.filter(n=>n>50);
      const stall=calls.filter(c=>c.name.startsWith('get')).reduce((s,c)=>s+c.ms,0);
      const link=calls.filter(c=>c.name==='compile').reduce((s,c)=>s+c.ms,0);
      const gaps=events=>events.slice(1).map((end,i)=>[events[i]-start,end-events[i]]);
      report.runs.push({id,enter,peak,wait,sync,stall,link,over50,frames,calls,start,returned,
        animation:gaps(callbacks),timers:gaps(timers),longTasks:tasks.map(([t,ms])=>[t-start,ms])});
      console.log(enter?'enter':'exit',id,...[peak,wait,sync,stall,link,first.ms].map(Math.round),intervals.length);
    }
  }
  assert.deepEqual(report.errors,[]);
  if(profiler) {
    const {profile}=await profiler.send('Profiler.stop');
    await writeFile(join(out,'cpu.json'),JSON.stringify(profile));
  }
} finally {
  await writeFile(join(out,'transitions.json'),JSON.stringify(report,null,2));
  await browser.close();
}
