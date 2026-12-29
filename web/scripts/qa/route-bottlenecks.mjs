// From web/, node --single-threaded scripts/qa/route-bottlenecks.mjs <run directory | report.json ...> [--json]
// Offline diagnosis only. world-frame-matrix remains the release check.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareTimeline, summarize } from './world-frame-metrics.mjs';
import { routes } from './world-frame-routes.mjs';

const round = n => Math.round(n*1000)/1000;
const read = file => JSON.parse(readFileSync(file,'utf8'));
const profiles = ['oss/desktop','oss/touch','hd-only/desktop','hd-only/touch'];
const jobs = ['world-frame-budget','world-frame-budget.touch','world-frame-budget.hd','world-frame-budget.hd.touch'];
const phases = new Map();
for (const route of routes) {
  const name=route.name;
  phases.set(name+':entry',{route:name,action:'entry'});
  if (route.flight) phases.set(route.sprint ? name+':takeoff' : 'takeoff',{route:name,action:'takeoff'});
  phases.set(name,{route:name,action:'steady'});
}
const reasons = ['gap','update','submit','mixed','legacy'];
const checks = {
  gap:'Correlate the prior submit with input, main-thread tasks and the next callback in a scheduling trace.',
  update:'Profile callbacks and world updates before the first perspective render.',
  submit:'Compare CPU pass times with asynchronous GPU queries, shader links and uploads.',
  mixed:'Review each event before selecting a profiler.',
  legacy:'Compare the warmup probe timeline with the first full-size draw.',
};
const notes = {
  gap:'Previous submission end to observer arrival. May include browser scheduling, other tasks, driver waits or skipped ticks.',
  update:'Observer arrival to first perspective render includes simulation and other callbacks. No per-function timings.',
  submit:'Render start to display submission includes JS and possible driver stalls. Neither GPU timer nor screen presentation.',
  mixed:'Two or more segments share the largest duration.',
  legacy:'Older first-submit clock includes preparation. Report separately when only this clock exceeds 50 ms.',
  clocks:'First display has no preceding interval. Callback, RAF and cold windows overlap displays and are never added to them.',
  intervals:'P95 uses nearest rank. Minimum FPS is 1000 / longest interval. First display is excluded from FPS.',
  priority:'Rank phases by total time above 50 ms, then peak. The longest segment is an observation, not a root cause.',
  scope:'Offline analysis. Touch is Chrome emulation. See world-frame-matrix for release eligibility.',
};

function stats(rows,continuous=false) {
  const s=summarize(rows,{continuous});
  return {frames:s.frames,fps:s.fps,p95Ms:s.intervalMs[1],minFps:s.minFps,
    minRolling1sFps:s.minRolling1sFps,maxMs:s.intervalMs[3],over25:s.over25,over50:s.over50};
}

// Clip a shared-tick callback to the preceding submission end. Its original
// observer timestamp may precede several submissions on that same tick.
function split(row,prior,index,ordinal) {
  const start=prior?.at??row.callback;
  const arrival=Math.max(row.callback,start);
  const world=prior ? row.renderStart : row.worldStart??row.renderStart;
  const ms=round(row.at-start), gap=round(arrival-start);
  const update=round(world-arrival), submit=round(row.at-world);
  assert(gap>=0 && update>=0 && submit>=0 && round(gap+update+submit)===ms,'Unbalanced sample '+index);
  const values={gap,update,submit};
  const largest=Object.keys(values).filter(k=>values[k]===Math.max(gap,update,submit));
  const legacyOnly=!prior && ms<=50 && row.submit>50;
  return {
    frame:index+1,tick:row.tick,at:row.at,phase:prior?row.phase:'first-display',
    ...(prior ? phases.get(row.phase) : {route:'opening',action:'first-display'}),
    ordinal,ms,gateMs:legacyOnly?row.submit:ms,gapMs:prior?gap:null,updateMs:update,submitMs:submit,
    dominant:legacyOnly?'legacy':largest.length===1?largest[0]:'mixed',
    previousPhase:prior?.phase,previousSubmitMs:prior?.submit,rafGapMs:row.rafGap,
    callbackGapMs:row.callbackGap,arrivalLagMs:round(row.callback-row.raf),
    skippedTicks:prior?Math.max(0,row.ticks-1):0,sharedTick:row.ticks===0,
    calls:row.calls,triangles:row.triangles,
    ...(!prior && {legacySubmitMs:row.submit,legacyPreparationMs:round(world-row.renderStart)}),
  };
}

function readClocks(report,first,rows) {
  const ticks=report.rafTrace?.ticks;
  if (!ticks) return {warning:'No raw callback trace'};
  assert(ticks.length%2===0 && ticks.length>=rows.at(-1).tick*2,'Incomplete RAF trace');
  const byTick=new Map();
  for(const [i,row] of [first,...rows].entries()) {
    assert(row.raf===ticks[2*row.tick-2] && row.callback===ticks[2*row.tick-1],'RAF mismatch at '+(i+1));
    if(!byTick.has(row.tick))byTick.set(row.tick,[]);
    byTick.get(row.tick).push(i+1);
  }
  const clocks=[];
  for(let i=first.tick;i<ticks.length/2;i++) {
    const rafMs=round(ticks[2*i]-ticks[2*i-2]);
    const callbackMs=round(ticks[2*i+1]-ticks[2*i-1]);
    if(rafMs>50 || callbackMs>50)clocks.push({tick:i+1,rafMs,callbackMs,frames:byTick.get(i+1)??[]});
  }
  const cold=report.startup?.coldSpikes;
  return {
    worldClockEvents:clocks,callbackOver50:clocks.filter(e=>e.callbackMs>50).length,
    rafOver50:clocks.filter(e=>e.rafMs>50).length,
    // The final cold interval is exactly the observer-to-first-display sample.
    coldBeforeDisplay:cold?.filter(e=>e.boundary!=='display').map(e=>({
      tick:e.tick,boundary:e.boundary,ms:round(e.ms),start:e.start,end:e.end,
      setupRenderMs:e.renderMs,probeMs:e.probeMs,unclassifiedMs:round(e.ms-e.renderMs),
    }))??null,
    coldDisplayOverlaps:cold?.filter(e=>e.boundary==='display').length??null,
    firstSubmitMs:round(report.firstSubmitMs??first.at),readyMs:report.readyMs,
    firstProbeToDisplayMs:report.startup?.firstProbeToDisplayMs,
  };
}

function profileReport(r) {
  const profile=r.build+'/'+r.mode;
  assert(r.schema===2 && r.timeline?.rows?.length>1 && !r.failure && !r.partial,'Expected a full schema 2 timeline');
  const {columns,rows:raw}=r.timeline;
  const msIndex=columns.indexOf('ms');
  const frames=raw.map(values=>Object.fromEntries(columns.map((name,i)=>[name,values[i]])));
  const [first,...rows]=frames;
  first.worldStart=r.firstFrame?.worldStart??r.startup?.worldStart;
  if(first.worldStart!=null)first.worldStart=round(first.worldStart);
  prepareTimeline(first,rows);
  const groups=new Map(), events=[], warnings=[];
  const display=split(first,null,0,1);
  if(display.gateMs>50)events.push(display);
  for(let i=0;i<rows.length;i++) {
    const row=rows[i];
    assert(phases.has(row.phase),'Unknown route phase '+row.phase);
    assert.equal(row.ms,raw[i+1][msIndex],'Interval mismatch at '+(i+2));
    assert(Math.abs(row.submit-(row.at-row.renderStart))<.003,'Submit clock mismatch at '+(i+2));
    if(!groups.has(row.phase))groups.set(row.phase,[]);
    const ordinal=groups.get(row.phase).push(row);
    if(row.ms>50)events.push(split(row,frames[i],i+1,ordinal));
  }
  const actions=Array.from(phases,([phase,definition])=>{
    const list=groups.get(phase);
    assert(list?.length>=2,'Missing or short phase '+phase);
    return {phase,...definition,...stats(list)};
  });
  const complete=stats(rows,true);
  assert.equal(actions.reduce((n,a)=>n+a.frames,0),rows.length);
  assert.equal(actions.reduce((n,a)=>n+a.over50,0),complete.over50);
  assert.equal(events.length,complete.over50+Number(display.gateMs>50));
  const clocks=readClocks(r,first,rows);
  if(clocks.warning)warnings.push(clocks.warning);
  if(!clocks.coldBeforeDisplay)warnings.push('No cold preparation windows');
  if(first.worldStart==null)warnings.push('World start unavailable. First submit may include preparation.');
  if(r.summary?.spikesOver50!==events.length)warnings.push('Saved spike total differs or is missing');
  if(r.summary?.complete?.frames!==rows.length)warnings.push('Saved interval count differs or is missing');
  if(r.rafTrace?.world?.callbackOver50!==clocks.callbackOver50)warnings.push('Callback spike count differs');
  if(r.diagnostic)warnings.push('Diagnostic capture includes profiling overhead');
  if(r.visibility?.some(v=>v.hidden))warnings.push('Hidden tab during capture');
  return {profile,started:r.started,sourceGate:r.gate?.pass??null,warnings,complete,display,
    actions,over50:events.length,events,clocks};
}

function priorities(runs) {
  const groups=new Map();
  for(const run of runs)for(const event of run.events) {
    const {phase,gateMs,dominant}=event;
    if(!groups.has(phase))groups.set(phase,{phase,profiles:new Set(),over50:0,excessMs:0,peakMs:0,
      dominant:Object.fromEntries(reasons.map(key=>[key,0]))});
    const item=groups.get(phase);
    item.profiles.add(run.profile);
    item.over50++;
    item.dominant[dominant]++;
    item.excessMs=round(item.excessMs+gateMs-50);
    item.peakMs=Math.max(item.peakMs,gateMs);
  }
  return [...groups.values()].sort((a,b)=>b.excessMs-a.excessMs || b.peakMs-a.peakMs)
    .map(item=>({...item,profiles:[...item.profiles],next:reasons.filter(k=>item.dominant[k]>0).map(k=>checks[k])}));
}

export function analyze(reports) {
  const runs=reports.map(profileReport), seen=new Set();
  for(const run of runs) {
    const id=run.profile+'@'+run.started;
    assert(!seen.has(id),'Duplicate report '+id);
    seen.add(id);
  }
  const ranked=priorities(runs);
  const total=runs.reduce((n,r)=>n+r.over50,0);
  assert.equal(ranked.reduce((n,r)=>n+r.over50,0),total);
  const steady=runs.flatMap(r=>r.actions.filter(a=>a.action==='steady' && (a.p95Ms>18||a.over25))
    .map(a=>({profile:r.profile,phase:a.phase,p95Ms:a.p95Ms,minFps:a.minFps,over25:a.over25})))
    .sort((a,b)=>b.p95Ms-a.p95Ms || a.minFps-b.minFps);
  return {analysisOnly:true,missing:profiles.filter(p=>!runs.some(r=>r.profile===p)),
    intervals:runs.reduce((n,r)=>n+r.complete.frames,0),firstDisplays:runs.length,over50:total,
    dominant:Object.fromEntries(reasons.map(k=>[k,ranked.reduce((n,r)=>n+r.dominant[k],0)])),
    priorities:ranked,steady,runs,notes};
}

function print(output) {
  console.log('Offline only. Intervals',output.intervals,'first displays',output.firstDisplays,
    'over 50 ms',output.over50,JSON.stringify(output.dominant));
  if(output.missing.length)console.log('Missing profiles',output.missing.join(', '));
  for(const r of output.runs) {
    const c=r.complete;
    console.log(r.profile,'gate',r.sourceGate,'P95',c.p95Ms,'minimum FPS',c.minFps,
      'rolling minimum',c.minRolling1sFps,'first ms',r.display.ms,'cold-only',r.clocks.coldBeforeDisplay?.length??'?');
    for(const warning of r.warnings)console.log('  Warning',warning);
    for(const e of r.events) console.log(' ',e.phase+'#'+e.ordinal,'F'+e.frame,'tick',e.tick,
      e.gateMs,'ms',e.dominant,'gap/update/submit',[e.gapMs??'-',e.updateMs,e.submitMs].join('/'));
  }
  console.log('Priorities by cumulative excess above 50 ms');
  for(const item of output.priorities)console.log(item.phase,item.over50,'events',item.excessMs,'ms excess',
    item.peakMs,'ms peak',JSON.stringify(item.dominant));
  console.log('Phase                     P95 ms / minimum FPS / events over 50 ms');
  console.log(' '.repeat(25),output.runs.map(r=>r.profile.padEnd(20)).join(''));
  for(const [i,phase] of [...phases.keys()].entries()) {
    console.log(phase.padEnd(25),output.runs.map(r=>{
      const a=r.actions[i];
      return [a.p95Ms,a.minFps,a.over50].join('/').padEnd(20);
    }).join(''));
  }
  console.log('Largest steady P95 values among phases exceeding 18 ms P95 or 25 ms maximum');
  for(const a of output.steady.slice(0,5))console.log(a.profile,a.phase,'P95',a.p95Ms,'minimum FPS',a.minFps);
  for(const reason of reasons)if(output.dominant[reason])console.log(reason,checks[reason]);
  for(const text of Object.values(notes))console.log(text);
}

function selfTest() {
  const row={phase:'harbor',tick:9,at:160,callback:155,raf:150,renderStart:157,submit:3};
  const a=split(row,{at:100},1,1);
  assert.deepEqual([a.ms,a.dominant,a.gapMs,a.updateMs,a.submitMs],[60,'gap',55,2,3]);
  const b=split({...row,ticks:0,callback:77},{at:100},2,2);
  assert.deepEqual([b.dominant,b.sharedTick,b.gapMs,b.updateMs],['update',true,0,57]);
  const first=split({...row,worldStart:157,renderStart:30,submit:130},null,0,1);
  assert.equal(first.dominant,'legacy');
  assert.equal(split({...row,at:150,callback:125,renderStart:137},{at:100},4,1).ms,50);
  const [item]=priorities([{profile:'a',events:[a,b]},{profile:'b',events:[a]}]);
  assert.deepEqual([item.over50,item.excessMs,item.profiles.length],[3,30,2]);
  const timeline={columns:['phase','at','ms','callback','raf','tick','renderStart','submit','calls','triangles'],
    rows:[['opening:entry',50,null,0,0,1,10,40,1,3]]};
  let at=50;
  for(const phase of phases.keys())for(let n=0;n<2;n++) {
    const ms=phase==='harbor'?60:50;
    at+=ms;
    timeline.rows.push([phase,at,ms,at-10,at-11,timeline.rows.length+1,at-5,5,1,3]);
  }
  const report={schema:2,build:'oss',mode:'desktop',timeline};
  const result=analyze([report]);
  assert.equal(result.over50,2);
  assert.deepEqual(result.runs[0].events.map(e=>e.ordinal),[1,2]);
  assert.equal(result.runs[0].complete.p95Ms,50);
  assert.equal(result.runs[0].complete.minFps,16.67);
  assert.throws(()=>analyze([report,report]),/Duplicate report/);
  timeline.rows.pop();
  assert.throws(()=>analyze([report]),/short phase/);
  console.log('PASS repeated spikes, shared callbacks and first-submit overlap');
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const {values,positionals}=parseArgs({allowPositionals:true,options:{json:{type:'boolean'},'self-test':{type:'boolean'}}});
    if(values['self-test'])selfTest();
    else {
      assert(positionals.length,'Supply a gate directory or one or more report.json paths');
      const files=positionals.flatMap(path=>statSync(path).isDirectory()
        ? jobs.map(name=>join(path,name,'report.json')):[path]);
      const output=analyze(files.map(read));
      if(values.json)console.log(JSON.stringify(output,null,2));
      else print(output);
    }
  } catch(error) {
    console.error(error.message);
    process.exitCode=2;
  }
}
