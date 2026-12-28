// Serialized into the page before navigation. No timing depends on the HUD,
// and the official measurement never installs diagnostic probes.
export function installMeter({diagnostic}) {
  performance.setResourceTimingBufferSize(4000);
  const clock = {tick:0,stamp:null,arrival:null};
  if (diagnostic) window.__worldFrameClock=clock;
  const longTasks = [], visibility = [], rafTicks = [];
  let running = true;
  requestAnimationFrame(function mark(stamp) {
    if (!running) return;
    clock.tick++;
    clock.stamp = stamp;
    clock.arrival = performance.now();
    rafTicks.push(stamp,clock.arrival);
    requestAnimationFrame(mark);
  });
  const observeVisibility = () => visibility.push({at:performance.now(),hidden:document.hidden});
  document.addEventListener('visibilitychange',observeVisibility);
  if (document.hidden) observeVisibility();
  let observer;
  const collect = items=>{
    for (const item of items) longTasks.push([item.startTime,item.duration]);
  };
  if (diagnostic && globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver(list=>collect(list.getEntries()));
    observer.observe({type:'longtask',buffered:true});
  }
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    const draw = r.render;
    let meter, start, yaw, hdr, previous, badge;
    const startup={rendererAt:performance.now(),preparationRenders:0,preparationRenderMs:0,
      pipelineRenders:0,pipelineRenderMs:0};
    // Keep all setup calls and RAF arrivals. Projection is metadata, never
    // the criterion for identifying 2x2 pipeline work. Aggregate after the run.
    const renders=[];
    function startupRecord(first) {
      if (startup.warmupTrace) return startup;
      const round=n=>Math.round(n*1000)/1000;
      const probes=renders.filter(r=>r.pipeline);
      const peak=(list,key)=>list.reduce((a,b)=>!a || b[key]>a[key] ? b : a,null);
      const span=list=>list.length ? round(list.at(-1).end-list[0].start) : null;
      const probe=probes[0], lastProbe=probes.at(-1);
      const ticks=new Map(), windows=[];
      for (const r of renders) {
        if (!ticks.has(r.tick)) ticks.set(r.tick,{renderMs:0,probeMs:0,renders:0,probes:0});
        const item=ticks.get(r.tick);
        item.renders++;
        item.renderMs+=r.ms;
        if (r.pipeline) {item.probes++;item.probeMs+=r.ms;}
      }
      // Cold windows stop at the first complete display. A callback gap
      // includes idle/driver scheduling, not just CPU work in the callback.
      for(let i=ticks.has(0)?0:1;first && i<=first.tick;i++) {
        const start=i ? rafTicks[2*i-1] : renders[0].start;
        const end=i===first.tick ? first.at : rafTicks[2*i+1];
        const a=ticks.get(i);
        windows.push({tick:i,start:round(start),end:round(end),ms:end-start,
          boundary:i===first.tick?'display':i?'callback':'before-first-callback',
          renders:a?.renders??0,renderMs:round(a?.renderMs??0),
          probes:a?.probes??0,probeMs:round(a?.probeMs??0)});
      }
      const peakFrame=peak(windows,'ms');
      const probeWindows=windows.filter(w=>w.probes>0);
      const columns=['tick','start','end','ms','pipeline','projection','width','height','samples','calls','kind'];
      Object.assign(startup,{
        warmupWallMs:span(renders),warmupRenderMs:round(startup.preparationRenderMs),
        warmupMaxRender:peak(renders,'ms'),pipelineWallMs:span(probes),
        warmupGapMs:renders.length ? round(span(renders)-startup.preparationRenderMs) : null,
        pipelineGapMs:probes.length ? round(span(probes)-startup.pipelineRenderMs) : null,
        firstProbeAt:probe?.start??null,lastProbeEnd:lastProbe?.end??null,
        firstProbeToDisplayMs:probe && first ? round(first.at-probe.start) : null,
        firstProbeToWorldMs:probe && first ? round(first.worldStart-probe.start) : null,
        firstProbeProjection:probe?.projection??null,
        pipelineMaxRender:peak(probes,'ms'),pipelineMaxFrame:peak(probeWindows,'ms'),
        pipelinePeakRenderTick:peak(probeWindows,'probeMs'),
        pipelineRendersOver50:probes.filter(r=>r.ms>50).length,
        coldMaxFrameMs:peakFrame?.ms??null,coldPeakFrame:peakFrame,
        coldSpikes:windows.filter(w=>w.ms>50),
        warmupTrace:{columns,rows:renders.map(r=>columns.map(k=>r[k])),probeWindows},
        timing:'Warmup wall is first to last setup render including gaps. Pipeline is every 2x2 probe. '+
          'Cold windows span observer callbacks through first display. Per-window CPU render time excludes gaps. '+
          'Legacy submit starts at the first perspective target. Compare firstProbeToDisplayMs across projection changes.',
      });
      return startup;
    }
    const parts = [0,0,0,0]; // primary, mirror/other perspective, intermediate, display
    let nested = 0;
    r.render = function(scene,camera) {
      if (!meter) {
        if (window.profileWorld || !r.domElement.matches('.world__canvas canvas'))
          return draw.apply(this,arguments);
        const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
        const errors = [], original = gl.getError.bind(gl);
        gl.getError = () => {
          const code = original();
          if (code !== gl.NO_ERROR) errors.push('0x'+code.toString(16));
          return code;
        };
        r.domElement.addEventListener('webglcontextlost',()=>errors.push('context lost'));
        meter = window.profileWorld = {
          gpu:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          version:gl.getParameter(gl.VERSION),canvas:r.domElement,rows:[],quality:[],
          phase:'opening:entry',position:()=>[window.__worldPerf.x,window.__worldPerf.y,window.__worldPerf.z],
          finish:()=>{
            running = false;
            document.removeEventListener('visibilitychange',observeVisibility);
            if (observer) { collect(observer.takeRecords()); observer.disconnect(); }
            for(let i=0; i<32 && gl.getError()!==gl.NO_ERROR; ++i) {}
            if (gl.isContextLost()) errors.push('context lost');
            return {glErrors:errors,quality:meter.quality,visibility,rafTicks,rows:meter.rows,
              firstFrame:meter.firstFrame,startup:startupRecord(meter.firstFrame),
              longTasks:diagnostic ? longTasks : undefined};
          },
        };
        r.info.autoReset = false;
        r.info.reset();
      }
      if (!running) return draw.apply(this,arguments);
      const target = r.getRenderTarget();
      if (target && camera.isPerspectiveCamera) start ??= performance.now();
      // A perspective 2x2 probe starts the legacy clock. An orthographic one
      // does not. Keep that gate unchanged and time all setup independently.
      let preparingAt,preparingCalls;
      if (!previous && startup.worldStart===undefined) {
        if (target && camera.isPerspectiveCamera && !(target.width===2 && target.height===2)) {
          startup.worldStart=performance.now();
          startup.worldTick=clock.tick;
          startup.preparationCalls=r.info.render.calls;
          startup.preparationTriangles=r.info.render.triangles;
        } else {
          preparingCalls=r.info.render.calls;
          preparingAt=performance.now();
        }
      }
      const primary = target?.depthTexture && target.texture.type===1016 && camera.isPerspectiveCamera &&
        target.width===r.domElement.width && target.height===r.domElement.height;
      if (primary) {
        hdr = target.texture;
        const e = camera.matrixWorld.elements;
        yaw = Math.atan2(e[8],e[10]);
        const {width,height,samples} = target, shadows = r.shadowMap.enabled;
        const last = meter.quality.at(-1);
        if (!last || width!==last.width || height!==last.height || samples!==last.samples || shadows!==last.shadows)
          meter.quality.push({phase:meter.phase,width,height,samples,shadows});
      }
      const display = !target && hdr && scene.children[0]?.material?.uniforms?.tDrawn?.value===hdr;
      let result;
      if (diagnostic) {
        const kind = primary ? 0 : display ? 3 : target && camera.isPerspectiveCamera ? 1 : 2;
        // A mirror may run inside the primary draw. Bill its wall time once.
        const old = nested;
        nested = 0;
        const t = performance.now();
        result = draw.apply(this,arguments);
        const elapsed = performance.now()-t;
        parts[kind] += Math.max(0,elapsed-nested);
        nested = old + elapsed;
      } else result = draw.apply(this,arguments);
      if (preparingAt!==undefined) {
        const end=performance.now(),elapsed=end-preparingAt;
        const pipeline=target?.width===2 && target.height===2;
        // See tinyTarget in pipelineWarmup.ts. Keep unknown types explicit.
        const kind=!pipeline ? (target?'offscreen':'screen') :
          target.texture?.type===1009 ? 'shadow' :
          target.texture?.type===1016 ? (target.depthTexture?'hdr':'mirror') : 'unknown';
        renders.push({tick:clock.tick,start:preparingAt,end,ms:elapsed,pipeline,kind,
          projection:camera.isOrthographicCamera?'orthographic':camera.isPerspectiveCamera?'perspective':'other',
          width:target?.width??null,height:target?.height??null,samples:target?.samples??null,
          calls:r.info.render.calls-preparingCalls});
        startup.preparationRenders++;
        startup.preparationRenderMs+=elapsed;
        if (pipeline) {
          startup.pipelineRenders++;
          startup.pipelineRenderMs+=elapsed;
        }
      }
      if (display) {
        const now = performance.now(), p = window.__worldPerf;
        const {calls,triangles} = r.info.render;
        if (!badge?.isConnected && meter.phase.startsWith('sprint-')) {
          badge = document.querySelector('.world__warp-tag');
        }
        const row = {
          phase:meter.phase,at:now,ms:previous ? now-previous.at : null,
          submit:now-start,yaw,calls,triangles,
          raf:clock.stamp,callback:clock.arrival,tick:clock.tick,renderStart:start,
          active:p?.active ?? 0,speed:p?.speed ?? 0,gliding:!!p?.gliding,
          boosting:p?.boosting ?? (badge ? badge.dataset.active==='true' : null),
        };
        if (diagnostic) row.parts = parts.slice();
        // The first presentation has no previous frame. Keep the entire first
        // draw as a separate sample. Never discard a later inactive interval.
        if (previous) meter.rows.push(row);
        else {
          meter.firstSubmitMs=now;
          meter.firstFrame=row;
          row.worldStart=startup.worldStart;
          Object.assign(startup,{firstPerspectiveAt:start,legacySubmitMs:row.submit,
            preparationWallMs:startup.worldStart-startup.rendererAt,
            legacyPreparationMs:startup.worldStart-start,worldSubmitMs:now-startup.worldStart,
            worldCalls:calls-startup.preparationCalls,worldTriangles:triangles-startup.preparationTriangles});
        }
        previous = row;
        r.info.reset();
        hdr = start = undefined;
        if (diagnostic) { parts.fill(0); nested=0; }
      }
      return result;
    };
  });
}

// Injected only with --diagnostic. No synchronous waits or pixel readbacks.
// All times except gpu.elapsedMs are CPU wall ms.
// Pass times exclude nested passes. Draw/GL counters sit INSIDE pass timings.
export function installFrameDiagnostics() {
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    const gl = r.getContext();
    const now = ()=>performance.now();
    const live = ()=>r.info.programs?.length ?? 0;
    let shaderId=0;
    const programs = [], shaders = new WeakMap(), byHandle = new WeakMap();
    const water = new WeakMap(), shadowTargets = new WeakMap(), keys = new Map();
    const firstDraws = {}, slowCalls = [], details = [], counts = [];
    const stats = () => ({passes:{},draws:{},gl:{},linked:0});
    const preparation = stats(), between = stats();
    let scope = 'preparation', bucket = preparation, nested = 0, frame = 0;
    let currentProgram, draw, lightList, hdr, lastRow, attached, pending = 0, dropped = 0;
    let unsynced = false;
    const phase = ()=>window.profileWorld?.phase ?? 'preparation';
    const ms = n=>Math.round(n*1000)/1000;
    // A single non-nested GPU timer bounds each full world submission.
    // A returned elapsed time measures the command stream, not time blocked
    // inside JS, display latency or the wait until the next RAF callback.
    const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const queries=[], gpuRows=[], uploads=[], restores=[];
    let activeQuery, lastUpload;
    const queueLimit=128;
    const nowMs=()=>ms(now());
    preparation.rendererAt=nowMs();
    if (timer) gl.getParameter(timer.GPU_DISJOINT_EXT); // discard stale state
    function discardQueries(status) {
      for (const {query,row} of queries) {
        row[4]=status;
        gl.deleteQuery(query);
      }
      queries.length=0;
    }
    function poll() {
      if (!queries.length) return;
      if (gl.isContextLost()) { discardQueries('context-lost'); return; }
      const available=[];
      for (const item of queries) {
        if (!gl.getQueryParameter(item.query,gl.QUERY_RESULT_AVAILABLE)) break;
        available.push(item);
      }
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) { discardQueries('disjoint'); return; }
      for (const {query,row} of available) {
        const result=gl.getQueryParameter(query,gl.QUERY_RESULT);
        if (Number.isFinite(result) && result>=0) {
          row[2]=ms(result/1e6);
          row[3]=nowMs();
          row[4]='gpu';
        } else row[4]='invalid-result';
        gl.deleteQuery(query);
      }
      if (available.length) queries.splice(0,available.length);
    }
    function beginFrame(stage) {
      if (!timer) return;
      poll();
      const row=[frame,nowMs(),null,null,'pending',stage,window.__worldFrameClock?.tick];
      gpuRows.push(row);
      if (gl.isContextLost()) { row[4]='context-lost'; return; }
      if (queries.length>=queueLimit) { row[4]='queue-full'; return; }
      if (gl.getQuery(timer.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)) { row[4]='busy'; return; }
      const query=gl.createQuery();
      if (!query) { row[4]='allocation-failed'; return; }
      gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
      activeQuery={query,row};
    }
    function endFrame() {
      if (!activeQuery) return;
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      queries.push(activeQuery);
      activeQuery=undefined;
    }
    function upload(at,elapsed,bytes,kind) {
      const stage=bucket===preparation ? 'preparation' : bucket===between ? 'between' : 'submit';
      const tick=window.__worldFrameClock?.tick ?? 0;
      if (!lastUpload || lastUpload[0]!==tick || lastUpload[1]!==frame || lastUpload[2]!==stage) {
        lastUpload=[tick,frame,stage,ms(at),0,0,0,0,0,0];
        uploads.push(lastUpload);
      }
      lastUpload[4]=ms(at+elapsed);
      lastUpload[5]++;
      lastUpload[6]=ms(lastUpload[6]+elapsed);
      lastUpload[7]+=bytes;
      if (kind==='texture' || kind==='compressed') lastUpload[8]++;
      if (kind==='storage') lastUpload[9]++;
    }
    function network(ready) {
      const first=window.profileWorld.firstFrame?.at;
      const rows=[];
      const totals=()=>({requests:0,transferBytes:0,decodedBytes:0,lastResponseEnd:0});
      const beforeFirst=totals(),beforeReady=totals();
      for (const type of ['navigation','resource']) {
        for (const e of performance.getEntriesByType?.(type) ?? []) {
          const u=new URL(e.name,location.href);
          const path=u.origin===location.origin ? u.pathname : '[external]';
          const entry=[path,e.initiatorType ?? type,e.startTime,e.fetchStart,e.requestStart,
            e.responseStart,e.responseEnd,e.duration,e.transferSize,e.encodedBodySize,e.decodedBodySize,
            e.nextHopProtocol,e.responseStatus];
          rows.push(entry.map(v=>typeof v==='number' ? ms(v) : v ?? null));
          for (const [until,group] of [[first,beforeFirst],[ready,beforeReady]]) {
            if (!(e.startTime<=until)) continue;
            group.requests++;
            group.transferBytes+=e.transferSize ?? 0;
            group.decodedBytes+=e.decodedBodySize ?? 0;
            group.lastResponseEnd=Math.max(group.lastResponseEnd,ms(e.responseEnd));
          }
        }
      }
      return {columns:['path','initiator','start','fetch','request','firstByte','responseEnd',
        'duration','transferBytes','encodedBodyBytes','decodedBodyBytes','protocol','status'],
        rows,beforeFirst,beforeReady:ready==null ? null : beforeReady,
        note:'Start-time cohorts may overlap. Requests run concurrently. Zero size can mean cache or restricted timing.'};
    }
    function deltas(sample) {
      const ticks=sample.rafTicks, rows=[];
      let index=0, previous;
      const frames=sample.firstFrame ? [sample.firstFrame,...sample.rows] : [];
      for (let i=0;i<ticks.length;i+=2) {
        const tick=i/2+1, frameIndex=index;
        const f=frames[index]?.tick===tick ? frames[index] : undefined;
        while (frames[index]?.tick===tick) index++;
        rows.push([tick,i ? ms(ticks[i]-ticks[i-2]) : null,i ? ms(ticks[i+1]-ticks[i-1]) : null,
          ms(ticks[i+1]-ticks[i]),f ? frameIndex+1 : null,index-frameIndex,
          f && previous ? ms(f.callback-previous.at) : null,f ? ms((f.worldStart ?? f.renderStart)-f.callback) : null,
          f ? ms(f.submit) : null,f?.ms==null ? null : ms(f.ms)]);
        if (f) previous=frames[index-1];
      }
      return {columns:['tick','rafGap','callbackGap','arrivalMinusStamp','firstFrame','submissions',
        'previousSubmitEndToCallback','worldPreRender','legacySubmit','interval'],rows};
    }
    function counter(table,key,elapsed) {
      const item = table[key] ??= {calls:0,totalMs:0,maxMs:0};
      item.calls++;
      item.totalMs += elapsed;
      if (elapsed>item.maxMs) item.maxMs = elapsed;
      return item;
    }
    function slow(name,at,elapsed,program,extra) {
      const entry = {frame,phase:phase(),pass:scope,name,at:ms(at),ms:ms(elapsed),
        program:program?.id,draw,...extra};
      if (slowCalls.length<128) slowCalls.push(entry);
      else {
        dropped++;
        let i=0;
        for (let k=1; k<slowCalls.length; ++k) if (slowCalls[k].ms<slowCalls[i].ms) i=k;
        if (entry.ms>slowCalls[i].ms) slowCalls[i]=entry;
      }
    }
    // Never export the raw key: customProgramCacheKey can include shader text.
    // Use full key equality for local IDs, plus a stable fingerprint across runs.
    function identify(p) {
      const key = String(p.cacheKey ?? '');
      if (keys.has(key)) return keys.get(key);
      let h=2166136261;
      for (let i=0; i<key.length; i++) h=Math.imul(h^key.charCodeAt(i),16777619);
      const label = {id:keys.size+1,hash:(h>>>0).toString(16).padStart(8,'0'),length:key.length};
      // r170 appends customProgramCacheKey last. Expose only compact labels
      // such as painted-continent, never the default callback source.
      const custom = key.slice(key.lastIndexOf(',')+1);
      if (/^[A-Za-z][\w.-]{0,79}$/.test(custom)) label.custom=custom;
      keys.set(key,label);
      return label;
    }
    function syncPrograms() {
      if (!unsynced) return;
      for (const p of r.info.programs ?? []) {
        const row = byHandle.get(p.program);
        if (!row || row.cacheKey) continue;
        row.cacheKey = identify(p);
        row.threeId = p.id;
        row.material = p.type;
        row.name = p.name;
      }
      unsynced = false;
    }
    function hook(obj,name,wrap) {
      if (typeof obj?.[name]!=='function') return;
      const original=obj[name], instrumented=wrap(original), own=Object.hasOwn(obj,name);
      obj[name]=instrumented;
      restores.push(()=>{
        if (obj[name]!==instrumented) return;
        if (own) obj[name]=original;
        else delete obj[name];
      });
    }
    hook(gl,'createShader',fn=>function(type) {
      const shader = fn.apply(this,arguments);
      if (shader) shaders.set(shader,{id:++shaderId,stage:type===gl.VERTEX_SHADER ? 'vertex' : 'fragment'});
      return shader;
    });
    hook(gl,'shaderSource',fn=>function(shader,src) {
      const meta = shaders.get(shader);
      if (meta) {
        meta.length = src.length;
        meta.defines = Array.from(src.matchAll(/^[ \t]*#define[ \t]+((?:SHADER_(?:TYPE|NAME)|USE_(?:SKINNING|BATCHING(?:_COLOR)?|INSTANCING(?:_COLOR|_MORPH)?|MORPH\w*|MAP|ALPHAMAP|NORMALMAP|SHADOWMAP|FOG)|SHADOWMAP_TYPE_\w+|NUM_(?:DIR|POINT|SPOT)_LIGHT\w*)(?:[ \t]+\w+)?)[ \t]*$/gm),m=>m[1]);
      }
      return fn.apply(this,arguments);
    });
    hook(gl,'createProgram',fn=>function() {
      const handle = fn.apply(this,arguments);
      if (handle) {
        const row = {id:programs.length+1,frame,phase:phase(),pass:scope,at:now(),draw};
        programs.push(row);
        byHandle.set(handle,row);
      }
      return handle;
    });
    hook(gl,'attachShader',fn=>function(handle,shader) {
      const row=byHandle.get(handle), meta=shaders.get(shader);
      if (row && meta) row[meta.stage]=meta;
      return fn.apply(this,arguments);
    });
    hook(gl,'useProgram',fn=>function(handle) {
      currentProgram = byHandle.get(handle);
      return fn.apply(this,arguments);
    });
    function uploadKind(name,args) {
      if (name==='bufferData' || name==='bufferSubData') {
        if (args[0]===gl.ARRAY_BUFFER) return 'vertex';
        if (args[0]===gl.ELEMENT_ARRAY_BUFFER) return 'index';
        if (args[0]===gl.UNIFORM_BUFFER) return 'uniform';
        return 'buffer';
      }
      if (name.startsWith('renderbuffer') || name.startsWith('texStorage') ||
          (name==='texImage2D' && args[8]===null) || (name==='texImage3D' && args[9]===null))
        return 'storage';
      if (name.includes('Image')) return name.startsWith('compressed') ? 'compressed' : 'texture';
    }
    // Buffer overloads take offsets/counts in elements. For image sources,
    // dimensions and pixel-store state make byte estimates unreliable.
    function bufferBytes(name,args) {
      const i = name==='bufferData' ? 1 : 2, src=args[i];
      if (typeof src==='number') return 0;
      if (!src?.byteLength) return 0;
      const stride=src.BYTES_PER_ELEMENT || 1;
      return args[4] ? args[4]*stride : src.byteLength-(args[3] || 0)*stride;
    }
    const timed = [
      'compileShader','linkProgram','getProgramParameter','getProgramInfoLog',
      'getShaderParameter','getShaderInfoLog','getActiveUniform','getActiveAttrib',
      'getUniformLocation','getAttribLocation','drawElements','drawArrays',
      'drawElementsInstanced','drawArraysInstanced','bufferData','bufferSubData',
      'texStorage2D','texStorage3D','texImage2D','texImage3D','texSubImage2D','texSubImage3D',
      'compressedTexImage2D','compressedTexSubImage2D','compressedTexImage3D','compressedTexSubImage3D',
      'renderbufferStorage','renderbufferStorageMultisample','generateMipmap','blitFramebuffer',
    ];
    for (const name of timed) hook(gl,name,fn=>function() {
      const at=now();
      const result=fn.apply(this,arguments);
      const elapsed=now()-at;
      const kind=uploadKind(name,arguments);
      const item=counter(bucket.gl,scope+'/'+(kind ? kind+'/' : '')+name,elapsed);
      if (kind) {
        const bytes=name==='bufferData' || name==='bufferSubData' ? bufferBytes(name,arguments) : 0;
        if (bytes) item.sourceBytes=(item.sourceBytes || 0)+bytes;
        upload(at,elapsed,bytes,kind);
      }
      const program=byHandle.get(arguments[0]);
      if (program && name.startsWith('get'))
        counter(program.queries ??= {},name,elapsed);
      if (name==='linkProgram') {
        unsynced=true;
        bucket.linked++;
        if (program) program.linkMs=ms(elapsed);
      }
      if (name==='compileShader') {
        const shader=shaders.get(arguments[0]);
        if (shader) shader.compileMs=ms(elapsed);
      }
      if (elapsed>=2) {
        const shader=shaders.get(arguments[0]);
        slow(name,at,elapsed,program ?? (draw && !shader ? currentProgram : undefined),
          {kind,shader:shader?.stage,shaderId:shader?.id,
            parameter:name==='getProgramParameter' ? arguments[1] : undefined});
      }
      return result;
    });
    function shadowName(target) {
      const texture=target?.texture;
      if (!texture) return 'shadow';
      const known=shadowTargets.get(texture);
      if (known) return known;
      for (const light of lightList ?? []) {
        if (light.shadow?.map?.texture!==texture) continue;
        const name=light.name==='near-sun' ? 'nearShadow' :
          light.isDirectionalLight ? 'farShadow' : 'otherShadow';
        shadowTargets.set(texture,name);
        return name;
      }
      return 'shadow';
    }
    hook(r,'renderBufferDirect',fn=>function(camera,scene,geometry,material,object) {
      const oldScope=scope, oldDraw=draw;
      if (lightList) scope=shadowName(r.getRenderTarget());
      const kind = object?.isSkinnedMesh ? 'skin' : object?.isBatchedMesh ? 'batch' :
        object?.isInstancedMesh ? 'instance' : 'regular';
      draw=kind;
      const count=r.info.render.calls, at=now();
      try {
        return fn.apply(this,arguments);
      } finally {
        const elapsed=now()-at, key=scope+'/'+kind;
        const submitted=r.info.render.calls>count;
        const item=counter(bucket.draws,key,elapsed);
        if (submitted) item.submitted=(item.submitted || 0)+1;
        if (elapsed>=2 || (submitted && (!firstDraws[key] || !currentProgram?.firstDraw))) {
          const meta={frame,phase:phase(),pass:scope,kind,at:ms(at),ms:ms(elapsed),
            material:material?.type,object:object?.name,program:currentProgram?.id,submitted};
          if (submitted) {
            firstDraws[key] ??= meta;
            if (currentProgram) currentProgram.firstDraw ??= meta;
          }
          if (elapsed>=2) slow('renderBufferDirect',at,elapsed,currentProgram,meta);
        }
        scope=oldScope;
        draw=oldDraw;
      }
    });
    function timedPass(label,fn,self,args) {
      const outer=scope, previous=nested;
      scope=label;
      nested=0;
      const at=now();
      try {
        return fn.apply(self,args);
      } finally {
        const elapsed=now()-at;
        counter(bucket.passes,label,Math.max(0,elapsed-nested));
        nested=previous+elapsed;
        scope=outer;
        syncPrograms();
      }
    }
    hook(r,'compile',fn=>function(){return timedPass('compile',fn,this,arguments);});
    hook(r.shadowMap,'render',fn=>function(lights) {
      const old=lightList;
      lightList=lights;
      try {
        return timedPass(scope+'/shadows',fn,this,arguments);
      } finally { lightList=old; }
    });
    function classify(scene,camera,target) {
      if (!target && hdr && scene.children[0]?.material?.uniforms?.tDrawn?.value===hdr) return 'display';
      if (target?.width===2 && target.height===2) return 'pipeline2x2';
      if (!target || !camera.isPerspectiveCamera) return 'intermediate';
      if (target.depthTexture && target.texture.type===1016 &&
          target.width===r.domElement.width && target.height===r.domElement.height) {
        hdr=target.texture;
        return 'primary';
      }
      if (!water.has(scene)) water.set(scene,
        scene.getObjectByName?.('continent-water')?.material?.uniforms?.uHarborReflection);
      if (water.get(scene)?.value===target.texture && target.texture) return 'harborReflection';
      return 'otherPerspective';
    }
    function results(sample,resources) {
      syncPrograms();
      return {
        cpuWallMs:true,
        gpu:{supported:!!timer,columns:['frame','startedAt','elapsedMs','observedReadyAt','status','stage','tick'],
          rows:gpuRows,note:'GPU elapsed time is not CPU stall time. Readiness is observed on later polls.'},
        resources,raf:deltas(sample),
        uploads:{columns:['tick','frame','stage','firstAt','lastEnd','calls','cpuMs',
          'bufferSourceBytes','textureCalls','storageCalls'],rows:uploads},
        accounting:'passes exclude nested passes. draws and gl overlap pass timings and each other. '+
          'sourceBytes counts only supplied buffer data. frame 0 is preparation.',
        programColumns:['frame','at','liveBefore','liveAfter','linkedDuringSubmit','linkedBetweenSubmissions'],
        counts,programs,uniqueCacheKeys:keys.size,firstDraws,preparation,between,
        selected:'first 3, intervals or submissions > 50 ms and submissions linking programs',
        details,partial:pending ? bucket : undefined,
        slowCallThresholdMs:2,slowCalls:slowCalls.sort((a,b)=>b.ms-a.ms),dropped,
      };
    }
    function attachFinish(meter) {
      const finish=meter.finish;
      let sample, resources;
      function stop(ready) {
        if (sample) return;
        endFrame();
        for (const restore of restores.reverse()) restore();
        sample=finish();
        resources=network(ready);
        poll();
      }
      function report(status) {
        if (queries.length) discardQueries(status);
        return {...sample,diagnostics:results(sample,resources)};
      }
      // Preserve the original synchronous finish() API for short boot probes.
      meter.finish=()=>{ stop(); return report('pending-at-stop'); };
      meter.finishDetailed=async ready=>{
        stop(ready);
        const deadline=now()+2000;
        while (queries.length && now()<deadline) {
          await new Promise(resolve=>setTimeout(resolve,16));
          poll();
        }
        return report('timeout');
      };
    }
    let priorLinks=0;
    hook(r,'render',fn=>function(scene,camera) {
      const target=r.getRenderTarget();
      const pass=classify(scene,camera,target);
      if (!frame && target && camera.isPerspectiveCamera) preparation.firstPerspectiveAt ??= nowMs();
      if (!pending && target && camera.isPerspectiveCamera && pass!=='pipeline2x2') {
        if (!frame) preparation.firstWorldAt=nowMs();
        frame++;
        pending=frame;
        scope='submit';
        bucket={frame,phase:phase(),liveBefore:live(),...stats()};
        beginFrame('world');
      }
      const prepare=!frame && !activeQuery;
      if (prepare) beginFrame(pass);
      const result=timedPass(pass,fn,this,arguments);
      if (prepare) endFrame();
      const meter=window.profileWorld;
      if (!meter || meter.canvas!==r.domElement) return result;
      if (!attached) {
        attachFinish(meter);
        attached=true;
      }
      const row=meter.rows.at(-1) ?? meter.firstFrame;
      if (pending && row && row!==lastRow) {
        endFrame();
        lastRow=row;
        const liveAfter=live(), linkedBefore=between.linked-priorLinks;
        counts.push([frame,row.at,bucket.liveBefore,liveAfter,bucket.linked,linkedBefore]);
        priorLinks=between.linked;
        if (frame<=3 || row.submit>50 || row.ms>50 || bucket.linked || linkedBefore) {
          details.push({...bucket,liveAfter,submit:row.submit,at:row.at,interval:row.ms});
        }
        hdr=undefined;
        pending=0;
        bucket=between;
        scope='between';
      }
      return result;
    });
  });
}
