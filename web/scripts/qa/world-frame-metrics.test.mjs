import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateBudget, summarize } from './world-frame-metrics.mjs';
import { prepareTimeline, summarizeRun, summarizeRaf } from './world-frame-metrics.mjs';
import { entryURL, routes, validateEntry } from './world-frame-routes.mjs';
import { installMeter, installFrameDiagnostics } from './world-frame-meter.mjs';
import { frameMatrix } from '../world-frame-matrix.mjs';
import vm from 'node:vm';

function sample(intervals) {
  let at=0;
  return summarize(intervals.map(ms=>({at:at+=ms, ms, submit:3, calls:21, triangles:100})));
}

test('nearest-rank P95 and strictly greater than 50 ms',()=>{
  const stats = sample([...Array(18).fill(15),50,100]);
  assert.deepEqual(stats.intervalMs,[15,50,100,100]);
  assert.equal(stats.minFps,10);
  assert.equal(stats.minRolling1sFps,null);
  assert.equal(stats.over50,1);
  assert.equal(stats.over100,0);
  assert.equal(stats.spikes[0].at,420);
});

test('instantaneous floor is distinct from the lowest rolling second',()=>{
  const steady = sample(Array(80).fill(25));
  assert.equal(steady.minRolling1sFps,40);
  assert.equal(steady.minFps,40);
  const slow = sample([100,...Array(80).fill(25)]);
  assert.equal(slow.minFps,10);
  assert.equal(slow.minRolling1sFps,37);
});

test('entry and takeoff stalls cannot be hidden by fast movement',()=>{
  const pass = sample(Array(60).fill(16.667));
  const spike = sample([55,16]);
  const report = {
    hardware:true, quality:[{width:1920,height:1080,samples:4,shadows:true}], buffer:[1920,1080,4],
    routes:[{name:'market',entry:pass,...pass}], errors:[], glErrors:[], takeoff:pass,
    initial:{jsGzipBytes:3_800_000},
  };
  assert(evaluateBudget(report,60).pass);
  report.referenceBuffer=[1920,1080,8];
  assert(!evaluateBudget(report,60).pass);
  report.referenceBuffer=[1920,1080,4];
  assert(evaluateBudget(report,60).pass);
  report.routes[0].entry=spike;
  report.takeoff=spike;
  report.quality[0].samples=0;
  report.initial.jsGzipBytes++;
  assert.equal(evaluateBudget(report,40).issues.length,4);
});

test('production uses the root entry and validates mode and tier',()=>{
  for(const build of ['oss','hd-only']) {
    const url = entryURL('http://127.0.0.1:4141/#/world',build);
    assert.equal(url.href,'http://127.0.0.1:4141/');
    const actual = {url:url.href,entryUrl:url.href,surface:'game',gameMode:'adventure',
      assetTier:build,playtest:false,build};
    validateEntry(actual);
    for(const change of [{gameMode:'study'},{playtest:true},{assetTier:'overlay'},
      {entryUrl:url+'#/world'},{entryUrl:url+'?playtest=1'}]) {
      assert.throws(()=>validateEntry({...actual,...change}));
    }
  }
  assert.throws(()=>entryURL('https://example.org/','oss'));
  assert.equal(entryURL('http://localhost:4141/','playtest').href,'http://localhost:4141/?playtest=1#/world');
});

test('rolling seconds never combine unrelated movements',()=>{
  const rows = Array.from({length:64},(_,i)=>({
    phase:i<32 ? 'walk' : 'flight',ms:18,submit:7,calls:12,triangles:200,at:18*(i+1),
  }));
  assert.equal(summarize(rows).minRolling1sFps,null);
  assert.equal(summarize(rows,{continuous:true}).minRolling1sFps,55.56);
});

function fixture(diagnostic=false,samples=64,startup) {
  let at=100,tick=1;
  function row(phase,ms=16,sprint=false,flight=false) {
    at += ms;
    return {phase,at,tick:tick++,raf:at-7,callback:at-6,renderStart:at-4,
      submit:4,yaw:tick*.12,calls:300,triangles:600000,
      // GroundTravelController's level cruise and boosted cruise, in m/s.
      speed:flight ? (sprint ? 16.4 : 13.6) : 10,gliding:flight,boosting:sprint,active:5,
      parts:diagnostic ? [2,1,.5,.5] : undefined};
  }
  const report = {
    schema:2,build:'oss',assetTier:'oss',gameMode:'adventure',diagnostic,
    hardware:true,routes:[],sprints:[],buffer:[1920,1080,4],errors:[],initial:{jsGzipBytes:2_000_000},
  };
  const frames = {firstFrame:row('opening:entry'),rows:[],visibility:[],glErrors:[],startup,
    quality:[{width:1920,height:1080,samples:4,shadows:true}]};
  const observations = [];
  for (const def of routes) {
    const {name,coords=[0,0],sprint=false,flight=false,weather='clear'} = def;
    const placed = [coords[0],0,coords[1]], after = [coords[0]+30,0,coords[1]];
    observations.push({name,placed,before:placed,after,sprint,gliding:flight,travel:30,requestedMs:samples>=192?3000:1000,weather});
    for(let i=0;i<6;i++) frames.rows.push(row(name+':entry'));
    if(flight) for(let i=0;i<4;i++) frames.rows.push(row(sprint ? name+':takeoff' : 'takeoff',16,false,true));
    for(let i=0;i<samples;i++) frames.rows.push(row(name,16,sprint,flight));
  }
  frames.rafTicks=[frames.firstFrame,...frames.rows].flatMap(r=>[r.raf,r.callback]);
  summarizeRun(report,frames,observations);
  return report;
}

test('all 14 movements, all entries, both takeoffs and the very first draw are accounted for',()=>{
  const report = fixture();
  assert.deepEqual(report.routes.map(t=>t.name),['opening','camp','walk','harbor','market','castle','flight','rain-bridge']);
  assert.equal(report.sprints.length,6);
  assert.equal(report.timeline.rows.length,1+14*(6+64)+8);
  assert.equal(report.summary.complete.frames,report.timeline.rows.length-1);
  assert.equal(report.summary.originalSteady.frames,8*64);
  assert.equal(report.summary.sprints.frames,6*64);
  assert.equal(report.summary.steady.frames,14*64);
  assert.equal(report.firstFrame.frameMs,6);
  const gate = evaluateBudget(report,60);
  assert.equal(gate.pass,true,gate.issues.join('\n'));
  for (const mutate of [
    r=>r.firstFrame.frameMs=51,
    r=>r.sprints.pop(),
    r=>r.sprints[0].durationMs=999,
    r=>r.summary.complete.submissionsSharingTick=1,
    r=>r.sprints[2].boostFrames=1,
    r=>r.sprints[4].speed[0]=5,
    r=>r.sprints[5].gliding=false,
    r=>r.sprints[0].entry.over50++,
    r=>r.sprintTakeoff.over50++,
    r=>r.visibility.push({hidden:true}),
    r=>r.timeline.rows.pop(),
  ]) {
    const copy = structuredClone(report);
    mutate(copy);
    assert.equal(evaluateBudget(copy,60).pass,false);
  }
});

test('both FPS targets require sustained air sprint speed and reject even one over-cap dive',()=>{
  const report=fixture();
  const air=report.sprints.find(s=>s.name==='sprint-flight');
  assert.equal(report.routes.find(r=>r.name==='flight').speed[0],13.6);
  assert.deepEqual(air.speed,[16.4,16.4,16.4,16.4]);
  for(const target of [60,40]) {
    for(const [median,peak,reason] of [
      [16.4,18.5,null],
      [16,18.5,'sprint speed not sustained'],
      [16.4,18.502,'air sprint exceeded the dive cap'],
    ]) {
      air.speed=[median,16.4,16.4,peak];
      const gate=evaluateBudget(report,target);
      assert.deepEqual(gate.issues,reason ? ['sprint-flight '+reason] : []);
      assert.equal(gate.pass,reason===null);
    }
  }
});

test('diagnostic samples have identical gates and no grace frames',()=>{
  const regular=fixture(), diagnostic=fixture(true);
  assert.deepEqual(regular.summary.complete.intervalMs,diagnostic.summary.complete.intervalMs);
  assert.equal(diagnostic.summary.complete.passMs.primary[1],2);
  for(const r of [regular,diagnostic]) {
    r.sprints[0].intervalMs[1]=18.001;
    assert(!evaluateBudget(r,60).pass);
    assert(evaluateBudget(r,40).pass);
    r.sprints[0].over25++;
    assert(!evaluateBudget(r,40).pass);
  }
});

test('interval, submit, pre-render and RAF peaks are independently paired',()=>{
  const row=(at,callback,renderStart,tick)=>({phase:'camp',at,callback,renderStart,tick,
    raf:callback-1,submit:at-renderStart,calls:3,triangles:400});
  const first=row(10,3,5,1), rows=[row(85,69,74,4),row(145,90,96,5),row(202,147,197,6)];
  prepareTimeline(first,rows);
  const stats=summarize(rows);
  assert.equal(stats.peaks.interval.at,85);
  assert.equal(stats.peaks.submit.at,145);
  assert.equal(stats.peaks.preRender.at,202);
  assert.equal(stats.peaks.rafGap.rafGap,66);
  assert.equal(stats.rafTicksWithoutSubmission,2);
  assert.equal(stats.over50,3);
  assert.equal(stats.spikes[0].untilRender,64);
});


test('CPU-only fake draw sequence retains inactive draws, RAF gaps and nested mirror time',()=>{
  let time=0,raf;
  const env = {
    EventTarget,performance:{now:()=>time,setResourceTimingBufferSize(){}},
    requestAnimationFrame:next=>{raf=next;},
    window:{__worldPerf:{active:0,speed:0}},document:{hidden:false,addEventListener(){},removeEventListener(){}},
  };
  vm.runInNewContext('('+installMeter.toString()+')({diagnostic:true})',env);
  const gl = {getExtension:()=>null,getParameter:()=>'',getError:()=>0,NO_ERROR:0,isContextLost:()=>false};
  const hdr = {texture:{type:1016},depthTexture:{},width:800,height:600,samples:4};
  const camera = {isPerspectiveCamera:true,matrixWorld:{elements:[0,0,0,0,0,0,0,0,0,0,1]}};
  const mirror = {texture:{}}, final = {children:[{material:{uniforms:{tDrawn:{value:hdr.texture}}}}]};
  let target;
  const renderer = {
    isWebGLRenderer:true,domElement:{matches:()=>true,width:800,height:600,addEventListener(){}},
    getRenderTarget:()=>target,getContext:()=>gl,shadowMap:{enabled:true},
    info:{render:{calls:5,triangles:100},reset(){}},
    render() {
      if(target===hdr) {
        time+=3;target=mirror;renderer.render({},camera);target=hdr;time+=2;
      } else time+=target===mirror ? 4 : 1;
    },
  };
  env.window.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:renderer}));
  function tick(at,draw) {
    time=at;
    raf(at-1);
    if (!draw) return;
    target=hdr;
    renderer.render({},camera);
    target=null;
    renderer.render(final,{});
  }
  tick(100,true);
  tick(116,false);
  tick(164,true);
  env.window.__worldPerf.active=1;
  tick(180,true);
  const result = env.window.profileWorld.finish();
  const trace = summarizeRaf(result.rafTicks,result.firstFrame.tick);
  assert.equal(trace.world.intervals,3);
  assert.equal(trace.world.peakStamp.rafGap,48);
  assert.equal(trace.world.callbackOver50,0);
  assert.equal(result.firstFrame.at,110);
  assert.equal(result.firstFrame.active,0);
  assert.equal(result.rows.length,2);
  assert.equal(result.rows[0].ms,64);
  assert.equal(result.rows[0].submit,10);
  assert.deepEqual(Array.from(result.rows[0].parts),[5,4,0,1]);
  prepareTimeline(result.firstFrame,result.rows);
  assert.equal(summarize(result.rows).over50,1);
});

test('orthographic and perspective 2x2 probes share one cold clock independent of the legacy gate',()=>{
  for(const projection of ['perspective','orthographic','none']) {
    let now=0,raf,target,cost;
    const env={EventTarget,performance:{now:()=>now,setResourceTimingBufferSize(){}},
      requestAnimationFrame:f=>raf=f,window:{__worldPerf:{active:1}},
      document:{hidden:false,addEventListener(){},removeEventListener(){}}};
    vm.runInNewContext('('+installMeter.toString()+')({diagnostic:false})',env);
    const gl={NO_ERROR:0,getExtension:n=>{assert.equal(n,'WEBGL_debug_renderer_info');return null;},
      getParameter:()=>'',getError:()=>0,isContextLost:()=>false};
    const renderer={isWebGLRenderer:true,getContext:()=>gl,getRenderTarget:()=>target,
      domElement:{matches:()=>true,width:800,height:600,addEventListener(){}},shadowMap:{enabled:true},
      info:{render:{calls:0,triangles:0},reset(){this.render.calls=this.render.triangles=0;}},
      render(){now+=cost;this.info.render.calls++;this.info.render.triangles+=2;}};
    env.window.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:renderer}));
    const camera={isPerspectiveCamera:true,matrixWorld:{elements:[0,0,0,0,0,0,0,0,0,0,1]}};
    const probe=projection==='orthographic'?{isOrthographicCamera:true}:camera;
    const hdr={width:800,height:600,samples:4,texture:{type:1016},depthTexture:{}};
    const final={children:[{material:{uniforms:{tDrawn:{value:hdr.texture}}}}]};
    const draw=(ms,rt,eye,scene={})=>{target=rt;cost=ms;renderer.render(scene,eye);};
    now=2;raf(1);
    draw(2,null,{});
    now=10;raf(9);
    if(projection!=='none') {
      draw(60,{width:2,height:2,texture:{type:1009}},probe);
      draw(6,{width:2,height:2,texture:{type:1016}},probe);
    }
    now=110;raf(109);
    if(projection!=='none')draw(4,{...hdr,width:2,height:2},probe);
    now=220;raf(219);
    draw(7,hdr,camera);draw(1,null,{},final);
    const {firstFrame,startup:s}=env.window.profileWorld.finish();
    assert.equal(firstFrame.submit,projection==='perspective'?218:8);
    assert.equal(s.worldSubmitMs,8);
    assert.equal(s.coldMaxFrameMs,110);
    assert.equal(s.coldSpikes.length,2);
    assert.equal(s.coldPeakFrame.tick,3);
    const report=fixture(false,64,s);
    assert.equal(report.summary.coldStart.over50,2);
    assert.equal(report.summary.coldStart.maxFrameMs,110);
    assert.equal(report.summary.spikesOver50,0);
    if(projection==='none') {
      assert.equal(s.firstProbeAt,null);
      assert.equal(s.firstProbeToDisplayMs,null);
      assert.equal(s.pipelineMaxRender,null);
      assert.equal(s.pipelineWallMs,null);
      assert.equal(s.pipelineGapMs,null);
      continue;
    }
    assert.equal(s.firstProbeProjection,projection);
    assert.equal(s.firstProbeToDisplayMs,218);
    assert.equal(s.firstProbeToWorldMs,210);
    assert.equal(s.warmupWallMs,112);
    assert.equal(s.warmupRenderMs,72);
    assert.equal(s.warmupGapMs,40);
    assert.equal(s.pipelineWallMs,104);
    assert.equal(s.pipelineRenderMs,70);
    assert.equal(s.pipelineGapMs,34);
    assert.equal(s.pipelineMaxRender.ms,60);
    assert.equal(s.pipelinePeakRenderTick.probeMs,66);
    assert.equal(s.pipelineRendersOver50,1);
    assert.equal(s.warmupTrace.rows.length,4);
    assert.equal(s.warmupTrace.rows.map(r=>r[s.warmupTrace.columns.indexOf('kind')]).join(','),
      'screen,shadow,mirror,hdr');
    assert.equal(report.summary.coldStart.firstProbeToDisplayMs,218);
    assert.equal(report.summary.coldStart.peakProbeMs,60);
  }
});

test('first 2x2 pipeline time stays in the gate and is separate from real world drawing',async()=>{
  for (const mode of ['formal','unsupported','gpu','disjoint']) {
    let now=0,raf,target,active,reads=0,deleted=0,disjoint=false;
    const diagnostic=mode!=='formal';
    const env={EventTarget,URL,setTimeout,location:new URL('http://localhost/'),
      performance:{now:()=>now,setResourceTimingBufferSize(){},getEntriesByType:type=>
        type==='resource' ? [{name:'http://localhost/scene.js?token=hidden',initiatorType:'script',
          startTime:1,responseStart:3,responseEnd:20,transferSize:42,decodedBodySize:86}] : []},
      requestAnimationFrame:fn=>raf=fn,window:{__worldPerf:{active:1}},
      document:{hidden:false,addEventListener(){},removeEventListener(){}}};
    vm.runInNewContext('('+installMeter.toString()+')({diagnostic:'+diagnostic+'});'+
      (diagnostic ? '('+installFrameDiagnostics.toString()+')();' : ''),env);
    const timer={GPU_DISJOINT_EXT:54,TIME_ELAPSED_EXT:55};
    const gl={NO_ERROR:0,getError:()=>0,isContextLost:()=>false,
      getExtension:name=>{
        if (name!=='EXT_disjoint_timer_query_webgl2') return null;
        assert(diagnostic);
        return mode==='unsupported' ? null : timer;
      },
      getParameter:k=>k===54 ? disjoint : '',getQuery:()=>active,
      QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,createQuery:()=>({polled:0}),
      beginQuery(k,q){assert(!active);active=q;},endQuery(){assert(active);active=null;},
      getQueryParameter(q,key){
        if(key===1)return ++q.polled>1;
        assert(q.polled>1);reads++;return 6_800_000;
      },deleteQuery(){deleted++;},ARRAY_BUFFER:7,bufferData(){now++;},
    };
    const camera={isPerspectiveCamera:true,matrixWorld:{elements:[0,0,0,0,0,0,0,0,0,0,1]}};
    const small={texture:{},width:2,height:2};
    const hdr={texture:{type:1016},depthTexture:{},samples:4,width:800,height:600};
    const final={children:[{material:{uniforms:{tDrawn:{value:hdr.texture}}}}]};
    const renderer={isWebGLRenderer:true,getContext:()=>gl,getRenderTarget:()=>target,
      domElement:{matches:()=>true,width:800,height:600,addEventListener(){}},
      shadowMap:{enabled:true},info:{render:{calls:0,triangles:0},reset(){
        this.render.calls=this.render.triangles=0;
      }},render(){
        this.info.render.calls++;
        this.info.render.triangles+=2;
        if(target===small)gl.bufferData(7,new Float32Array(8),0);
        now+=target ? 4 : 1;
      }};
    env.window.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:renderer}));
    now=10;raf(9);target=small;renderer.render({},camera);
    now=40;raf(39);
    disjoint=mode==='disjoint';
    for(const at of [1010,1026,1042]) {
      now=at;raf(now-1);target=hdr;renderer.render({},camera);
      target=null;renderer.render(final,{});
    }
    const meter=env.window.profileWorld;
    const sample=diagnostic ? await meter.finishDetailed(1050) : meter.finish();
    assert.equal(sample.firstFrame.submit,1005);
    assert.equal(sample.startup.legacyPreparationMs,1000);
    assert.equal(sample.startup.pipelineRenderMs,5);
    assert.equal(sample.startup.firstProbeToDisplayMs,1005);
    assert.equal(sample.startup.warmupWallMs,5);
    assert.equal(sample.startup.coldMaxFrameMs,970);
    assert.equal(sample.startup.coldSpikes.length,1);
    assert.equal(sample.startup.worldSubmitMs,5);
    assert.equal(sample.startup.worldCalls,2);
    prepareTimeline(sample.firstFrame,sample.rows);
    assert.equal(sample.firstFrame.frameMs,5);
    const report=fixture();
    report.firstFrame=sample.firstFrame;
    assert.equal(evaluateBudget(report,60).pass,false);
    if(!diagnostic) {assert(!sample.diagnostics);continue;}
    const {gpu,uploads,raf:trace,resources,preparation}=sample.diagnostics;
    assert.equal(preparation.passes.pipeline2x2.totalMs,5);
    assert.equal(trace.rows[2][1],970);
    assert.equal(trace.rows[1][5],0);
    assert.equal(uploads.rows[0][7],32);
    assert.equal(resources.beforeFirst.transferBytes,42);
    assert.equal(resources.rows[0][0],'/scene.js');
    if(mode==='unsupported') {assert(!gpu.supported);continue;}
    assert.equal(gpu.rows.length,4);
    assert.equal(deleted,4);
    assert.equal(reads,mode==='gpu'?4:0);
    assert(gpu.rows.every(row=>row[4]===mode && row[2]===(mode==='gpu'?6.8:null)));
  }
});

test('four-profile summary requires unique, serial, non-diagnostic runs with six evidenced sprints',()=>{
  const reports=[],baselines={};
  for(const build of ['oss','hd-only']) for(const mode of ['desktop','touch']){
    const viewport=mode==='touch' ? {width:932,height:430} : {width:1920,height:1080};
    const reference=baselines[mode]={mode,viewport,buffer:[1920,1080,4]};
    const r=fixture(false,192), start=reports.length*60000;
    const url='http://127.0.0.1/';
    reports.push(Object.assign(r,{...reference,build,assetTier:build,url,entryUrl:url,surface:'game',
      playtest:false,coarse:mode==='touch',dpr:mode==='touch'?3:1,touchEmulation:mode==='touch',
      durationMs:3000,referenceBuffer:reference.buffer,gate:evaluateBudget(r,60),eligibleForRelease:true,
      started:new Date(start).toISOString(),finished:new Date(start+50000).toISOString()}));
  }
  const matrix=frameMatrix(reports,baselines);
  assert(matrix.pass,[...matrix.issues,...matrix.profiles.flatMap(p=>p.issues)].join('\n'));
  assert(!frameMatrix(reports.slice(1),baselines).pass);
  // Replay the former 24 m/s fixture, an unboosted cruise and one over-cap
  // sample. Keep saved gates and summaries passing to test raw-row replay.
  const stale=structuredClone(reports);
  for(const [i,speed] of [24,13.6,18.502].entries()) {
    const {columns,rows}=stale[i].timeline;
    const phase=columns.indexOf('phase'), velocity=columns.indexOf('speed');
    const air=rows.filter(row=>row[phase]==='sprint-flight');
    assert.equal(air.length,192);
    if(i===2) air.at(-1)[velocity]=speed;
    else for(const row of air) row[velocity]=speed;
  }
  const replay=frameMatrix(stale,baselines);
  assert.equal(replay.pass,false);
  assert.deepEqual(replay.issues,[]);
  assert.deepEqual(replay.profiles.map(p=>p.issues),[
    ['sprint-flight air sprint exceeded the dive cap'],
    ['sprint-flight sprint speed not sustained'],
    ['sprint-flight air sprint exceeded the dive cap'],[],
  ]);
  reports[0].diagnostic=true;
  reports[1].gate.target=40;
  const {columns,rows}=reports[2].timeline;
  for(const row of rows)if(row[0]==='sprint-harbor')row[columns.indexOf('boosting')]=null;
  reports[3].started=reports[2].started;
  const bad=frameMatrix(reports,baselines);
  assert(!bad.pass && bad.issues.length);
  assert.deepEqual(bad.profiles.map(p=>p.pass),[false,false,false,true]);
});
