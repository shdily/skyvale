// Reuse pink-episode.mjs for navigation. Attach before goto, mark before
// each UI action, finish before the browser closes. No Playwright clock.
// From web/: node --single-threaded scripts/qa/pink-frame.mjs --self-test
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { installMeter } from './world-frame-meter.mjs';

const scenes=['enter','arrival','market','fireworks','hall','dance'];

// Serialized together with installMeter so the Three listener is installed
// in a known order. No polling, GL waits, forced readbacks or test input.
function installPinkProbe({eventTime,low}) {
  if(eventTime!=null) {
    const RealDate=Date, offset=eventTime-RealDate.now(), now=()=>RealDate.now()+offset;
    globalThis.Date=new Proxy(RealDate,{
      get:(target,key)=>key==='now'?now:target[key],
      construct:(target,args,type)=>Reflect.construct(target,args.length?args:[now()],type),
      apply:()=>new RealDate(now()).toString(),
    });
  }
  if(low) {
    Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,value:4});
    Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:2});
  }
  const marks=[],issues=[],glCalls=[],methods=[],restore=[],renderers=[];
  const clock=window.__worldFrameClock;
  const listen=({detail})=>{if(detail?.isWebGLRenderer)renderers.push(detail);};
  window.__THREE_DEVTOOLS__.addEventListener('observe',listen);
  let current;
  function hook(gl,methodsToTime) {
    // Time calls made by the application. Never issue one just to measure
    // latency. Keep every call >= 2 ms, including those between submissions.
    for(const name of methodsToTime??[
      'drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','blitFramebuffer',
      'compileShader','linkProgram','getProgramParameter','getShaderParameter','checkFramebufferStatus',
      'getProgramInfoLog','getShaderInfoLog','getUniformLocation','getActiveUniform','getActiveAttrib','getError',
      'bufferData','bufferSubData','texImage2D','texSubImage2D','compressedTexImage2D','texStorage2D',
      'renderbufferStorageMultisample','generateMipmap','getParameter','getQueryParameter','getBufferSubData',
      'readPixels','clientWaitSync','waitSync','flush','finish',
    ]) {
      const fn=gl[name], own=Object.hasOwn(gl,name);
      if(typeof fn!=='function')continue;
      const timed=function() {
        const at=performance.now();
        try {return fn.apply(this,arguments);}
        finally {
          const cost=performance.now()-at;
          current.gl.count++;
          current.gl.totalMs+=cost;
          if(cost>current.gl.maxMs){current.gl.maxMs=cost;current.gl.slowest=name;}
          if(cost>=2)glCalls.push([current.name,clock.tick,at,name,cost]);
        }
      };
      gl[name]=timed;
      if(gl[name]!==timed){issues.push('Could not instrument '+name);continue;}
      methods.push(name);
      restore.push(()=>{if(gl[name]===timed){if(own)gl[name]=fn;else delete gl[name];}});
    }
  }
  function point(name) {
    const at=performance.now(), tick=clock.tick;
    performance.mark('skyvale:pink:'+name);
    const {pinkZone:zone,pinkShow:show}=document.querySelector('.pink-event')?.dataset??{};
    return {name,at,tick,zone,show,hidden:document.hidden};
  }
  window.__pinkFrameProbe={
    mark(name) {
      const meter=window.profileWorld;
      if(!current) {
        const world=renderers.find(r=>r.domElement===meter?.canvas);
        if(!world || !meter?.firstFrame)issues.push('No completed world submission before first mark');
        if(world) {
          hook(world.getContext());
          // BatchedMesh bypasses drawElements on hosts with multi-draw.
          if(world.extensions?.has('WEBGL_multi_draw'))hook(world.extensions.get('WEBGL_multi_draw'),[
            'multiDrawArraysWEBGL','multiDrawElementsWEBGL','multiDrawArraysInstancedWEBGL','multiDrawElementsInstancedWEBGL',
          ]);
        }
      }
      if(meter)meter.phase=name;
      current={...point(name),gl:{count:0,totalMs:0,maxMs:0,slowest:null}};
      marks.push(current);
    },
    finish() {
      const end=point('end');
      for(const undo of restore)undo();
      window.__THREE_DEVTOOLS__.removeEventListener('observe',listen);
      const meter=window.profileWorld, data=meter?.finish();
      const memory=navigator.deviceMemory??null,cores=navigator.hardwareConcurrency??null;
      const device={viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
        touch:navigator.maxTouchPoints>0,coarse:matchMedia('(pointer: coarse)').matches,
        cores,memoryGiB:memory,lowCapacity:(memory!=null && memory<=4)||(cores>0 && cores<=4),
        emulatedCapacity:low,calendarShifted:eventTime!=null,
        software:/SwiftShader|llvmpipe|software rasterizer/i.test(meter?.gpu??'')};
      if(globalThis.__pwClock)issues.push('Playwright clock installed during capture');
      const supportsTasks=!!globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask');
      const first=marks[0], raf=[], ticks=data?.rafTicks??[];
      // Include the preceding tick as an anchor, so the very first interval
      // and every gap crossing a phase boundary can be reconstructed.
      for(let i=Math.max(0,(first?.tick??1)-1)*2;i<ticks.length;i+=2) {
        raf.push([i/2+1,ticks[i],ticks[i+1],i?ticks[i]-ticks[i-2]:null,i?ticks[i+1]-ticks[i-1]:null]);
      }
      const rows=[];
      let anchorAt=data?.firstFrame?.at??null;
      if(data && first)for(const row of data.rows) {
        if(row.phase==='opening:entry'){anchorAt=row.at;continue;}
        rows.push([row.phase,row.tick,row.at,row.ms,row.submit,row.calls,row.triangles]);
      }
      return {device,marks,end,issues,methods,timeOrigin:performance.timeOrigin,
        visibility:data?.visibility??[],glErrors:data?.glErrors??[],quality:data?.quality??[],
        raf:{columns:['tick','stamp','callback','rafMs','callbackMs'],rows:raf},
        world:{anchorAt,columns:['phase','tick','at','gapMs','submitMs','calls','triangles'],rows},
        gl:{columns:['phase','tick','at','method','cpuWallMs'],rows:glCalls},
        longTasks:supportsTasks?(data?.longTasks??[]).filter(([at,ms])=>at+ms>=(first?.at??0)):null};
    },
  };
}

const round=n=>Math.round(n*1000)/1000;
function distribution(values,ms=false) {
  const v=values.toSorted((a,b)=>a-b),n=v.length;
  const q=p=>n?round(v[Math.ceil(n*p/100)-1]):null;
  const result={n,p50:q(50),p95:q(95),p99:q(99),max:q(100)};
  if(ms)Object.assign(result,{over33:v.filter(x=>x>33).length,over50:v.filter(x=>x>50).length});
  return result;
}

export function summarizePinkFrames(raw,{profile='unknown',required=scenes}={}) {
  const issues=[...raw.issues],phases=Object.create(null);
  const {marks,end,world,raf,longTasks,gl}=raw;
  if(!marks.length)issues.push('No scene marks');
  if(!world.rows.length)issues.push('No world submissions');
  if(!raw.methods.length || !marks.some(m=>m.gl.count))issues.push('No WebGL methods observed');
  if(raw.glErrors.length)issues.push('WebGL error or context loss');
  const inconsistent=(before,after,gap)=>!Number.isFinite(before) || !Number.isFinite(after) ||
    !Number.isFinite(gap) || Math.abs(after-before-gap)>1e-6;
  if(raf.rows[0]?.[0]!==marks[0]?.tick || raf.rows.some((row,i,rows)=>i && (
    inconsistent(rows[i-1][1],row[1],row[3]) || inconsistent(rows[i-1][2],row[2],row[4]))))
    issues.push('RAF gaps differ from recorded timestamps');
  if(world.rows.some((row,i,rows)=>inconsistent(i?rows[i-1][2]:world.anchorAt,row[2],row[3])))
    issues.push('World gaps differ from recorded submissions');
  if(end.hidden || marks.some(m=>m.hidden) || raw.visibility.some(v=>v.hidden && v.at>=marks[0]?.at))
    issues.push('Page hidden during capture');
  if(raw.device.software)issues.push('Software rendering');
  for(const [i,m] of marks.entries()) {
    const next=marks[i+1]??end;
    const ticks=raf.rows.filter(r=>r[0]>m.tick && r[0]<=next.tick);
    const frames=world.rows.filter(r=>r[0]===m.name);
    const calls=gl.rows.filter(r=>r[0]===m.name);
    if(m.name in phases)issues.push('Duplicate mark '+m.name);
    if(next.at<m.at || next.tick<m.tick || ticks.length!==next.tick-m.tick ||
      ticks.some((r,j)=>r[0]!==m.tick+j+1 || !Number.isFinite(r[3]) || r[3]<=0 || !Number.isFinite(r[4]) || r[4]<0))
      issues.push(m.name+' invalid or missing RAF timestamps');
    if(frames.some(r=>!r.slice(2).every(Number.isFinite) || r[3]<=0 || r[4]<0 || r[5]<=0 || r[6]<=0))
      issues.push(m.name+' invalid submission');
    const times=(rows,index)=>distribution(rows.map(r=>r[index]),true);
    const peak=(rows,index)=>rows.reduce((worst,row)=>!worst || row[index]>worst[index]?row:worst,null);
    const tasks=longTasks?.filter(([at])=>at>=m.at && at<next.at);
    const costs=times(calls,4),slowFrame=peak(frames,3),slowTick=peak(ticks,3);
    phases[m.name]={
      durationMs:round(next.at-m.at),rafMs:times(ticks,3),callbackMs:times(ticks,4),
      worldMs:times(frames,3),submitMs:times(frames,4),
      calls:distribution(frames.map(r=>r[5])),triangles:distribution(frames.map(r=>r[6])),
      slowestRaf:slowTick && {tick:slowTick[0],at:slowTick[2],callbackMs:round(slowTick[4])},
      slowestWorld:slowFrame && {tick:slowFrame[1],at:slowFrame[2],submitMs:round(slowFrame[4]),
        calls:slowFrame[5],triangles:slowFrame[6]},
      longTasks:tasks?times(tasks,1):null,
      gl:{...m.gl,maxMs:round(m.gl.maxMs),totalMs:round(m.gl.totalMs),atLeast2Ms:costs},
    };
  }
  if(world.rows.some(row=>!(row[0] in phases)))issues.push('Unassigned world submissions');
  for(const name of required) {
    const phase=phases[name];
    if(!phase)issues.push('Missing phase '+name);
    else if(!phase.rafMs.n)issues.push(name+' has no RAF intervals');
    else if(name!=='enter' && !phase.worldMs.n)issues.push(name+' has no world submissions');
  }
  return {schema:'pink-frame-v1',profile,complete:!issues.length,issues,device:raw.device,phases,raw,
    notes:['Diagnostic only. No release verdict. Durations are in ms. Nearest-rank percentiles. Counts use strict >33 and >50.',
      'RAF and world gaps belong to their ending callback or submission, including boundary gaps. Entry can pause the world while loading.',
      'Long tasks use start times. null means unsupported. WebGL timings measure synchronous JS wall time, not GPU execution.',
      'Capacity overrides change reported cores and memory only. Touch emulation uses the host GPU.']};
}

export async function attachPinkFrames(page,{profile='unknown',low=false,eventTime=null}={}) {
  assert(eventTime==null || Number.isFinite(eventTime),'Expected eventTime in Unix milliseconds');
  const options=JSON.stringify({low:!!low,eventTime});
  await page.addInitScript({content:'if(window===window.top){('+installMeter.toString()+')({diagnostic:true});'+
    '('+installPinkProbe.toString()+')('+options+');}'});
  const names=new Set();
  let capture;
  return {
    async mark(name) {
      assert(!capture && /^[a-z][a-z0-9_-]*$/.test(name) && name!=='end' && !names.has(name),'Invalid or duplicate mark '+name);
      await page.evaluate(n=>window.__pinkFrameProbe.mark(n),name);
      names.add(name);
    },
    async finish({required=scenes}={}) {
      capture??=page.evaluate(()=>window.__pinkFrameProbe.finish());
      return summarizePinkFrames(await capture,{profile,required});
    },
  };
}

// Drive the actual injected meter and adapter. The renderer and observer
// are in-memory stand-ins. No canvas, external assets, browser or GL driver.
async function selfTest() {
  const {createContext,runInContext}=await import('node:vm');
  let now=0,t=0,raf,target,stall;
  const records=[],events=[],dataset={pinkZone:'field',pinkShow:'none'};
  const env=createContext({
    EventTarget,navigator:{maxTouchPoints:1},innerWidth:844,innerHeight:390,devicePixelRatio:3,
    matchMedia:()=>({matches:true}),requestAnimationFrame:fn=>{raf=fn;},
    performance:{now:()=>now,mark:n=>events.push(n),setResourceTimingBufferSize(){}},
    document:{hidden:false,addEventListener(){},removeEventListener(){},querySelector:()=>({dataset})},
    PerformanceObserver:class {
      static supportedEntryTypes=['longtask'];
      observe(){} disconnect(){} takeRecords(){return records;}
    },
  });
  runInContext('window=top=globalThis',env);
  const page={
    addInitScript:({content})=>runInContext(content,env),
    evaluate(fn,value) {
      env.arg=value;
      const result=runInContext('('+fn.toString()+')(arg)',env);
      return result===undefined?undefined:structuredClone(result);
    },
  };
  const probe=await attachPinkFrames(page,{profile:'cpu',low:true,eventTime:1_800_000_000_000});
  assert.equal(env.performance.now(),0);
  assert(Math.abs(runInContext('new Date().getTime()',env)-1_800_000_000_000)<5000);
  const gl={NO_ERROR:0,getError:()=>0,isContextLost:()=>false,getExtension:()=>null,getParameter:()=>'fixture',
    drawElements(){if(stall)records.push({startTime:now,duration:stall});now+=stall;},
    finish(){assert.fail('The probe must not force a GL wait');}};
  const batch=()=>{now+=5;}, multi={multiDrawElementsWEBGL:batch};
  const original=gl.drawElements;
  const hdr={width:800,height:600,samples:4,depthTexture:{},texture:{type:1016}};
  const camera={isPerspectiveCamera:true,matrixWorld:{elements:[0,0,0,0,0,0,0,0,0,0,1]}};
  const display={children:[{material:{uniforms:{tDrawn:{value:hdr.texture}}}}]};
  const renderer={isWebGLRenderer:true,getContext:()=>gl,getRenderTarget:()=>target,shadowMap:{enabled:true},
    extensions:{has:name=>name==='WEBGL_multi_draw',get:()=>multi},
    domElement:{matches:()=>true,width:800,height:600,addEventListener(){}},
    info:{render:{},reset(){this.render.calls=this.render.triangles=0;}},
    render(){
      if(target) {
        if(env.profileWorld.phase==='dance')multi.multiDrawElementsWEBGL();
        else gl.drawElements();
      }
      this.info.render.calls+=target?3:1;
      this.info.render.triangles+=target?120:2;
      now++;
    }};
  env.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:renderer}));
  const draw=(gap,extra=0,paused=false)=>{
    t+=gap;
    assert(t>=now);
    now=t;stall=extra;raf(now-1);
    if(paused)return;
    target=hdr;renderer.render({},camera);
    target=null;renderer.render(display,{});
  };
  draw(100);
  await probe.mark('enter');
  for(let i=0;i<96;i++)draw(16);
  draw(33);draw(34);draw(50,68);draw(105);
  await probe.mark('paused');
  draw(33,0,true);
  dataset.pinkZone='court';dataset.pinkShow='arrival';
  for(const name of scenes.slice(1)){await probe.mark(name);draw(16);draw(16);}
  const result=await probe.finish(),{enter,paused,arrival}=result.phases;
  assert(result.complete,result.issues.join('\n'));
  assert.deepEqual(enter.rafMs,{n:100,p50:16,p95:16,p99:50,max:105,over33:3,over50:1});
  assert.equal(enter.worldMs.max,118);
  assert.equal(enter.submitMs.max,70);
  assert.equal(enter.gl.maxMs,68);
  assert.equal(enter.gl.atLeast2Ms.over50,1);
  assert.equal(result.phases.dance.gl.slowest,'multiDrawElementsWEBGL');
  assert.equal(result.phases.dance.gl.maxMs,5);
  assert.equal(enter.longTasks.max,68);
  assert.equal(enter.calls.p50,4);assert.equal(enter.triangles.p95,122);
  assert.equal(paused.rafMs.n,1);assert.equal(paused.worldMs.n,0);
  assert.equal(arrival.worldMs.max,49);
  assert.deepEqual((await probe.finish({required:['paused']})).issues,['paused has no world submissions']);
  assert.equal(result.device.lowCapacity,true);
  assert.equal(result.device.touch,true);
  assert.equal(events.length,scenes.length+2);
  assert.equal(gl.drawElements,original);
  assert.equal(multi.multiDrawElementsWEBGL,batch);
  const partial=structuredClone(result.raw);
  partial.longTasks=null;
  partial.raf.rows.splice(5,1);
  partial.world.rows[3][3]=15;
  partial.visibility.push({at:t,hidden:true});
  const rejected=summarizePinkFrames(partial,{required:[...scenes,'missing']});
  assert(!rejected.complete);
  assert.equal(rejected.phases.enter.longTasks,null);
  for(const message of ['Page hidden','invalid or missing RAF','World gaps differ','Missing phase missing'])
    assert(rejected.issues.some(s=>s.includes(message)),message);
  console.log(JSON.stringify({cpuOnly:true,scenes:scenes.length,rafMs:enter.rafMs,
    worldMaxMs:enter.worldMs.max,glMaxMs:enter.gl.maxMs,invalidTraceRejected:!rejected.complete}));
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv[2],'--self-test','Import attachPinkFrames from pink-episode.mjs or use --self-test');
  await selfTest();
}
