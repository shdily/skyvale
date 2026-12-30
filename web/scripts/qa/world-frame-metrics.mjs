import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { routes } from './world-frame-routes.mjs';

const round = x => Math.round(x*100)/100;
const precise = x => Math.round(x*1000)/1000;
function quantiles(values) {
  const sorted = [...values].sort((a,b)=>a-b);
  return [.5,.95,.99,1].map(q=>precise(sorted[Math.ceil(sorted.length*q)-1]));
}

function sampleDetails(r) {
  const {phase,at,ms,submit,rafGap,callbackGap,ticks,untilRender,preRender,parts} = r;
  return {phase,at,ms,submit,rafGap,callbackGap,ticks,untilRender,preRender,parts};
}

function peak(rows,key) {
  return sampleDetails(rows.reduce((worst,row)=>row[key]>worst[key] ? row : worst));
}

// Rolling windows cannot bridge separate runs or skip over a removed entry.
// A global summary of the complete timeline is the only continuous aggregate.
export function summarize(rows,{continuous=false}={}) {
  assert(rows.length>=2,'Insufficient full world submissions');
  const intervals = rows.map(r=>r.ms);
  assert(intervals.every(ms=>Number.isFinite(ms) && ms>0),'Invalid frame timestamps');
  const sum = intervals.reduce((a,b)=>a+b,0);
  let minRolling = Infinity, elapsed = 0, first = 0;
  for (let last=0; last<rows.length; last++) {
    if (!continuous && last && rows[last].phase!==rows[last-1].phase) {
      elapsed = 0;
      first = last;
    }
    elapsed += intervals[last];
    while (elapsed-intervals[first]>=1000) elapsed -= intervals[first++];
    if (elapsed>=1000) minRolling = Math.min(minRolling,1000*(last-first+1)/elapsed);
  }
  const intervalMs = quantiles(intervals);
  const data = {
    frames:rows.length,durationMs:round(sum),
    fps:round(rows.length*1000/sum),minFps:round(1000/intervalMs[3]),
    minRolling1sFps:Number.isFinite(minRolling) ? round(minRolling) : null,
    intervalMs,submitMs:quantiles(rows.map(r=>r.submit)),
    calls:quantiles(rows.map(r=>r.calls)),triangles:quantiles(rows.map(r=>r.triangles)),
    overBudget:intervals.filter(ms=>ms>1000/60+.5).length,
    over25:intervals.filter(ms=>ms>25).length,
    over50:intervals.filter(ms=>ms>50).length,
    over100:intervals.filter(ms=>ms>100).length,
    spikes:rows.filter(r=>r.ms>50).map(sampleDetails),
    peaks:{interval:peak(rows,'ms'),submit:peak(rows,'submit')},
  };
  if (rows.every(r=>Number.isFinite(r.rafGap))) {
    data.rafGapMs = quantiles(rows.map(r=>r.rafGap));
    data.callbackGapMs = quantiles(rows.map(r=>r.callbackGap));
    data.untilRenderMs = quantiles(rows.map(r=>r.untilRender));
    data.preRenderMs = quantiles(rows.map(r=>r.preRender));
    data.submissionsSharingTick = rows.filter(r=>r.ticks===0).length;
    data.rafTicksWithoutSubmission = rows.reduce((n,r)=>n+Math.max(0,r.ticks-1),0);
    data.peaks.rafGap = peak(rows,'rafGap');
    data.peaks.callbackGap = peak(rows,'callbackGap');
    data.peaks.untilRender = peak(rows,'untilRender');
    data.peaks.preRender = peak(rows,'preRender');
  }
  if (rows[0].parts) {
    data.passMs = Object.fromEntries(['primary','otherPerspective','intermediate','display'].map(
      (name,i)=>[name,quantiles(rows.map(r=>r.parts[i]))]));
  }
  return data;
}

// Reconstruct from the actual callback clocks, never the animation's clamped dt.
// "untilRender" includes waiting between callbacks plus game updates. Only the
// callback observer stamp to first perspective draw is called "preRender".
export function prepareTimeline(first,rows) {
  assert(first && rows.length,'Incomplete capture');
  let previous;
  for (const r of [first,...rows]) {
    for (const key of ['at','submit','callback','raf','renderStart']) {
      assert(Number.isFinite(r[key]),'Missing '+key+' for '+r.phase);
      r[key] = precise(r[key]);
    }
    const worldStart=!previous && r.worldStart!=null ? precise(r.worldStart) : r.renderStart;
    assert(r.at>=worldStart && worldStart>=r.renderStart && worldStart>=r.callback && r.tick>0,
      'Invalid frame clock');
    assert(r.calls>0 && r.triangles>0,'Empty frame '+r.phase);
    r.preRender = precise(worldStart-r.callback);
    if (r.parts) r.parts = r.parts.map(precise);
    if (previous) {
      r.ms = precise(r.at-previous.at);
      r.rafGap = precise(r.raf-previous.raf);
      r.callbackGap = precise(r.callback-previous.callback);
      r.ticks = r.tick-previous.tick;
      r.untilRender = precise(r.renderStart-previous.at);
      assert(r.ms>0 && r.ticks>=0 && r.untilRender>=0,'Reversed frame clock');
    } else {
      r.frameMs = precise(r.at-r.callback);
    }
    previous = r;
  }
  const columns = ['phase','at','ms','callback','raf','tick','renderStart','submit',
    'calls','triangles','speed','gliding','boosting','active','yaw'];
  if (first.parts) columns.push('parts');
  return {
    columns,rows:[first,...rows].map(r=>columns.map(k=>r[k])),
    timing:'ms from navigation. First row has no preceding interval. RAF stamps are from the frame observer.',
  };
}

// Browser ticks may continue when no world image is submitted. Keep their raw
// timestamps separate from presentation intervals, including before first draw.
export function summarizeRaf(ticks,firstTick) {
  function windowStats(begin,end) {
    if (end-begin<2) return null;
    const timestamps=[],callbacks=[];
    let peakStamp,peakCallback;
    for(let i=begin+1; i<end; ++i) {
      const stamp = precise(ticks[i*2]-ticks[i*2-2]);
      const gap = precise(ticks[i*2+1]-ticks[i*2-1]);
      const item = {tick:i+1,at:ticks[2*i+1],rafGap:stamp,callbackGap:gap};
      if (!peakStamp || stamp>peakStamp.rafGap) peakStamp=item;
      if (!peakCallback || gap>peakCallback.callbackGap) peakCallback=item;
      timestamps.push(stamp);
      callbacks.push(gap);
    }
    return {intervals:timestamps.length,stampMs:quantiles(timestamps),callbackMs:quantiles(callbacks),
      peakStamp,peakCallback,callbackOver50:callbacks.filter(ms=>ms>50).length};
  }
  assert(ticks.length%2===0 && firstTick>0 && firstTick<=ticks.length/2,'Incomplete callback trace');
  return {
    columns:['rafTimestamp','observerArrival'],ticks:ticks.map(precise),
    loading:windowStats(0,firstTick),world:windowStats(firstTick-1,ticks.length/2),
  };
}

export function summarizeRun(report,frames,observations) {
  const {firstFrame,rows,rafTicks,...graphics} = frames;
  report.rafTrace = summarizeRaf(rafTicks,firstFrame.tick);
  Object.assign(report,graphics);
  report.timeline = prepareTimeline(firstFrame,rows);
  report.firstFrame = firstFrame;
  const byPhase = new Map();
  for (const row of rows) {
    if (!byPhase.has(row.phase)) byPhase.set(row.phase,[]);
    byPhase.get(row.phase).push(row);
  }
  const phase = name=>{
    const samples = byPhase.get(name);
    assert(samples?.length>=2,'Incomplete phase '+name);
    return samples;
  };
  report.takeoff = summarize(phase('takeoff'));
  report.sprintTakeoff = summarize(phase('sprint-flight:takeoff'));
  for (const observation of observations) {
    const {name} = observation;
    const movement = phase(name), entry = summarize(phase(name+':entry'));
    const rotation = movement.slice(1).reduce((sum,r,i)=>{
      const dy = r.yaw-movement[i].yaw;
      return sum+Math.abs(Math.atan2(Math.sin(dy),Math.cos(dy)));
    },0);
    const speed = quantiles(movement.map(r=>r.speed));
    const stats = summarize(movement);
    const samples = movement.filter(r=>r.boosting!==null);
    const run = {...observation,rotation,entry,entryMs:entry.intervalMs,...stats,speed,
      glidingFrames:movement.filter(r=>r.gliding).length,
      boostSamples:samples.length,boostFrames:samples.filter(r=>r.boosting).length};
    (observation.sprint ? report.sprints : report.routes).push(run);
  }
  assert(rows.at(-1).tick<=rafTicks.length/2,'Truncated RAF trace');
  const original = rows.filter(r=>!r.phase.startsWith('sprint-'));
  const isEntry = r=>r.phase.endsWith(':entry');
  const isMovement = r=>!isEntry(r) && !r.phase.endsWith('takeoff');
  report.summary = {
    originalSteady:summarize(original.filter(isMovement)),
    originalEntries:summarize(original.filter(isEntry)),
    sprints:summarize(rows.filter(r=>isMovement(r) && r.phase.startsWith('sprint-'))),
    steady:summarize(rows.filter(isMovement)),entries:summarize(rows.filter(isEntry)),
    complete:summarize(rows,{continuous:true}),
  };
  report.summary.spikesOver50 = report.summary.complete.over50 + Number(firstFrame.frameMs>50 || firstFrame.submit>50);
  // Additional evidence only. Keep the original timeline and gate comparable
  // with older reports even when the preflight camera projection changes.
  const s=report.startup;
  if (s?.warmupTrace) report.summary.coldStart={
    rendererToWorldMs:s.preparationWallMs,warmupWallMs:s.warmupWallMs,warmupRenderMs:s.warmupRenderMs,
    warmupGapMs:s.warmupGapMs,pipelineWallMs:s.pipelineWallMs,pipelineRenderMs:s.pipelineRenderMs,
    pipelineGapMs:s.pipelineGapMs,firstProbeToDisplayMs:s.firstProbeToDisplayMs,
    firstProbeProjection:s.firstProbeProjection,legacySubmitMs:s.legacySubmitMs,worldSubmitMs:s.worldSubmitMs,
    maxFrameMs:s.coldMaxFrameMs,over50:s.coldSpikes.length,peakRenderMs:s.warmupMaxRender?.ms??null,
    peakProbeMs:s.pipelineMaxRender?.ms??null,probeRendersOver50:s.pipelineRendersOver50,
  };
  const total = [...report.routes,...report.sprints].reduce((n,t)=>n+t.frames+t.entry.frames,0)
    + report.takeoff.frames + report.sprintTakeoff.frames;
  assert.equal(total,rows.length,'A frame was skipped or counted twice');
}


function verifyMotion(route,definition,issues) {
  const {name,rotation,travel,after,placed,gliding,speed,entry} = route;
  const check = (ok,msg)=>{ if (!ok) issues.push(name+' '+msg); };
  check(!!entry && route.frames>=2 && route.durationMs>=route.requestedMs,'incomplete movement sample');
  check(definition.pan ? rotation>1 : travel>1,'camera or avatar did not move');
  if (definition.coords) {
    const [x,z] = definition.coords;
    check(Math.hypot(x-placed[0],z-placed[2])<6,'missed waypoint');
  }
  if (definition.weather) check(route.weather===definition.weather,'weather mismatch');
  if (definition.flight) check(gliding && route.glidingFrames>0,'flight did not persist');
  if (definition.bridge) check(route.before[0]<157 && after[0]>175 &&
    Math.abs(after[2]-78)<1.95 && route.weather==='rain','did not cross the bridge in rain');
  if (definition.sprint) {
    // Ordinary cruise tops out at 13.6 m/s. Demand a sustained sprint
    // near the new 16.4 m/s target, and check the absolute airspeed cap.
    const limit = definition.flight ? 16 : 5.4;
    if(definition.flight)check(speed[3]<=18.501,'air sprint exceeded the dive cap');
    check(speed[0]>limit && travel>limit,'sprint speed not sustained');
    if (route.boostSamples) check(route.boostFrames>route.boostSamples/2,'sprint state did not persist');
  }
}

export function evaluateBudget(report,target) {
  assert(target===60 || target===40,'Unsupported target');
  const issues = [];
  const p95 = target===60 ? 18 : 25;
  if (report.errors.length || report.glErrors.length) issues.push('Browser or WebGL error');
  if (!report.hardware) issues.push('Hardware acceleration unavailable or unverified');
  if (report.referenceBuffer?.some((v,i)=>report.buffer[i]<v))
    issues.push('Initial drawing buffer or MSAA below baseline');
  for (const size of report.quality) {
    if (size.width<report.buffer[0] || size.height<report.buffer[1] || size.samples<report.buffer[2])
      issues.push('Drawing buffer or MSAA decreased during playback');
    if (!size.shadows) issues.push('Shadow map disabled');
  }
  const all = [...report.routes,...(report.sprints ?? [])];
  if (report.schema===2) {
    if (report.visibility.some(v=>v.hidden)) issues.push('Tab was hidden');
    if (!report.firstFrame || report.firstFrame.frameMs>50 || report.firstFrame.submit>50)
      issues.push('First world draw missing or over 50 ms');
    if (report.gameMode!=='adventure') issues.push('Not in adventure mode');
    if (report.build!=='playtest' && (report.playtest || report.assetTier!==report.build))
      issues.push('Incorrect production tier or mode');
    if (!report.quality.length) issues.push('Missing drawing buffer samples');
    if (all.length!==routes.length || routes.some((d,i)=>all[i]?.name!==d.name ||
        !!d.sprint!==all[i].sprint)) issues.push('Expected eight original routes and six sprints');
    else for (let i=0;i<routes.length;i++) verifyMotion(all[i],routes[i],issues);
    if (!report.sprintTakeoff || report.sprintTakeoff.over50)
      issues.push('Sprint takeoff missing or over 50 ms');
    if (report.summary.complete.submissionsSharingTick) issues.push('Multiple displays in one RAF tick');
    if (report.timeline.rows.length!==report.summary.complete.frames+1)
      issues.push('Incomplete frame timeline');
  }
  for (const route of all) {
    if (route.intervalMs[1]>p95) issues.push(route.name+' P95 exceeds '+p95+' ms');
    if (route.over25) issues.push(route.name+' minimum below 40 FPS');
    if (route.over50) issues.push(route.name+' '+route.over50+' spikes');
    if (route.entry.over50) issues.push(route.name+' entry '+route.entry.over50+' spikes');
  }
  if (report.takeoff.over50) issues.push('takeoff '+report.takeoff.over50+' spikes');
  if (report.initial.jsGzipBytes>3_800_000) issues.push('Initial JS gzip exceeds 3.8 MB');
  return {target,p95LimitMs:p95,pass:issues.length===0,issues:[...new Set(issues)]};
}
// Re-fetch only the observed loopback scripts after sampling. Compression is
// independent per file, matching Vite gzip reporting even on an identity server.
export async function initialResources(base, resources) {
  const scripts = [];
  let bytes = 0;
  for (const [path, size] of new Map(resources)) {
    bytes += size;
    if (!/\.m?js(?:$|\?)/i.test(path)) continue;
    const url = new URL(path,base);
    assert.equal(url.origin,base.origin);
    const response = await fetch(url,{redirect:'error'});
    assert(response.ok, 'Cannot measure '+path);
    const data = new Uint8Array(await response.arrayBuffer());
    assert.equal(data.length,size,'Script size changed during benchmark '+path);
    scripts.push({path, bytes:data.length, gzipBytes:gzipSync(data).length});
  }
  assert(scripts.length,'No initial scripts recorded');
  scripts.sort((a,b) => b.gzipBytes-a.gzipBytes);
  return { uniqueBodyBytes:bytes, jsGzipBytes:scripts.reduce((n,s)=>n+s.gzipBytes,0), scripts };
}
