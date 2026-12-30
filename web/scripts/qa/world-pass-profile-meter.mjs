// Serialized by Playwright. Independent of the FPS meter. Keep only one
// TIME_ELAPSED_EXT query active, including during nested water/shadow passes.
export function installPassProfiler({limit=90}) {
  const now=()=>performance.now(), ms=n=>Math.round(n*1000)/1000;
  let tick=0,stamp=0,arrival=0,stopped=false;
  const callbacks=[],visibility=[],tasks=[];
  requestAnimationFrame(function observe(t) {
    if (stopped) return;
    tick++;
    stamp=t;
    arrival=now();
    callbacks.push([ms(stamp),ms(arrival)]);
    requestAnimationFrame(observe);
  });
  const visibilityChange=()=>visibility.push([ms(now()),document.hidden]);
  document.addEventListener('visibilitychange',visibilityChange);
  if (document.hidden) visibilityChange();
  let observer;
  const recordTasks=list=>list.forEach(e=>tasks.push([ms(e.startTime),e.duration]));
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
    observer=new PerformanceObserver(list=>recordTasks(list.getEntries()));
    observer.observe({type:'longtask',buffered:true});
  }
  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    const gl=r.getContext(), ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    const gpu=gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const glVersion=gl.getParameter(gl.VERSION);
    const rows=[],preparation=[],queue=[],errors=[],slowCalls=[],unclassified=[],restore=[];
    const mirrors=new WeakMap(),depthObjects=new Set(),beforeWorld={};
    const started=now();
    let meter,active,seg,inFlight,scope,shadowLights,hdr,firstPerspectiveAt;
    let discarded=0,highWater=0,externalTimer=false;
    if (ext) gl.getParameter(ext.GPU_DISJOINT_EXT);
    function hook(obj,name,wrap) {
      const original=obj?.[name];
      if (typeof original!=='function') return;
      const own=Object.hasOwn(obj,name), fn=wrap(original);
      obj[name]=fn;
      restore.push(()=>{
        if(obj[name]===fn) {
          if(own) obj[name]=original;
          else delete obj[name];
        }
      });
    }
    function invalidate(reason) {
      for(const {query,part} of queue) {
        part.status=reason;
        gl.deleteQuery(query);
      }
      queue.length=0;
    }
    // Poll outside measured windows. Never read a query before AVAILABLE.
    function poll() {
      if (!queue.length) return;
      if (gl.isContextLost()) { invalidate('context-lost'); return; }
      let n=0;
      while(n<queue.length && gl.getQueryParameter(queue[n].query,gl.QUERY_RESULT_AVAILABLE)) n++;
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) { invalidate('disjoint'); return; }
      const readyAt=ms(now());
      for(let i=0;i<n;i++) {
        const {query,part}=queue[i];
        const elapsed=gl.getQueryParameter(query,gl.QUERY_RESULT);
        if(Number.isFinite(elapsed) && elapsed>=0) {
          part.gpuMs=ms(elapsed/1e6);
          part.readyAt=readyAt;
          part.status='gpu';
        } else part.status='invalid-result';
        gl.deleteQuery(query);
      }
      queue.splice(0,n);
    }
    function close() {
      if(!seg)return;
      const end=now();
      seg.cpuMs=ms(end-seg.at);
      seg.at=ms(seg.at);
      if (inFlight) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        queue.push({query:inFlight,part:seg});
        highWater=Math.max(highWater,queue.length);
        inFlight=undefined;
      }
      seg=undefined;
    }
    function change(tag) {
      if(!active || seg?.tag===tag)return;
      close();
      seg={tag,calls:0,triangles:0,gpuMs:null,status:'pending'};
      active.segments.push(seg);
      if(!ext) seg.status='unsupported';
      else if(externalTimer) seg.status='external-timer';
      else if(queue.length>=512) seg.status='queue-full';
      else {
        inFlight=gl.createQuery();
        if(inFlight) gl.beginQuery(ext.TIME_ELAPSED_EXT,inFlight);
        else seg.status='allocation-failed';
      }
      seg.at=now();
    }
    function start(world) {
      poll();
      externalTimer=!!(ext && gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY));
      const t=now();
      active={frame:world?rows.length+1:0,phase:world?meter.phase:'preparation',
        tick,raf:ms(stamp),callback:ms(arrival),start:ms(t),segments:[]};
    }
    function commit() {
      close();
      const row=active;
      row.at=ms(now());
      row.cpuSubmitMs=ms(row.at-row.start);
      row.unassignedCpuMs=ms(row.cpuSubmitMs-row.segments.reduce((sum,s)=>sum+s.cpuMs,0));
      if (row.frame) {
        const last=rows.at(-1);
        row.intervalMs=last ? ms(row.at-last.at) : null;
        row.callbackWaitMs=last ? ms(row.callback-last.at) : null;
        row.preRenderMs=ms(row.start-row.callback);
        row.rafGapMs=last ? ms(row.raf-last.raf) : null;
        row.gliding=!!window.__worldPerf?.gliding;
        row.boosting=!!window.__worldPerf?.boosting;
        rows.push(row);
        hdr=undefined;
      } else preparation.push(row);
      active=undefined;
      if (limit>0 && rows.length>=limit) stop();
    }
    function stop() {
      if(stopped) return;
      stopped=true;
      close();
      for(const undo of restore.reverse()) undo();
      if(observer) {recordTasks(observer.takeRecords());observer.disconnect();}
      document.removeEventListener('visibilitychange',visibilityChange);
    }
    async function finish() {
      stop();
      const deadline=now()+5000;
      poll();
      while(queue.length && now()<deadline) {
        await new Promise(resolve=>setTimeout(resolve,16));
        poll();
      }
      if (queue.length) invalidate('timeout');
      for (let i=0; i<32; i++) {
        const code=gl.getError();
        if (code===gl.NO_ERROR) break;
        errors.push('0x'+code.toString(16));
      }
      if(gl.isContextLost())errors.push('context lost');
      const first=rows[0];
      return {gpu,glVersion,timerSupported:!!ext,queryHighWater:highWater,glErrors:errors,
        rows,preparation,partial:active,callbacks,visibility,longTasks:tasks,unclassified,
        startup:{rendererAt:ms(started),firstPerspectiveAt,firstWorldAt:first?.start,
          legacySubmitMs:first && firstPerspectiveAt!=null ? ms(first.at-firstPerspectiveAt) : null,
          actualSubmitMs:first?.cpuSubmitMs},
        beforeWorld,slowCalls:slowCalls.sort((a,b)=>b.ms-a.ms),discarded};
    }
    function slow(name,at,elapsed,detail) {
      if(elapsed<2)return;
      const e={frame:active?.frame ?? (rows.length ? null : 0),tick,tag:seg?.tag ?? 'outside',
        name,at:ms(at),ms:ms(elapsed),...detail};
      if(slowCalls.length<192) slowCalls.push(e);
      else {
        discarded++;
        let low=0;
        for(let i=1;i<slowCalls.length;i++)if(slowCalls[i].ms<slowCalls[low].ms) low=i;
        if(e.ms>slowCalls[low].ms) slowCalls[low]=e;
      }
    }
    function uploadSize(name,args) {
      if(name!=='bufferData' && name!=='bufferSubData')return 0;
      const src=args[name==='bufferData'?1:2];
      if(!src?.byteLength)return 0;
      const elem=src.BYTES_PER_ELEMENT || 1;
      return args[4] ? args[4]*elem : src.byteLength-(args[3] || 0)*elem;
    }
    // GL calls and draws sit inside CPU pass time, they are never added to it.
    for(const name of ['linkProgram','compileShader','getProgramInfoLog','getShaderInfoLog',
      'getProgramParameter','getActiveUniform','texStorage2D','texStorage3D',
      'texImage2D','texImage3D','texSubImage2D','texSubImage3D','compressedTexSubImage2D',
      'bufferData','bufferSubData','renderbufferStorageMultisample','blitFramebuffer']) {
      hook(gl,name,fn=>function() {
        if(name==='blitFramebuffer' && scope?.tag==='main')change('main.resolve');
        const at=now(), result=fn.apply(this,arguments);
        const elapsed=now()-at;
        const table=seg ? (seg.gl ??= {}) : rows.length===0 ? beforeWorld : null;
        if(table) {
          const stat=table[name] ??= {count:0,cpuMs:0,maxMs:0};
          stat.count++;
          stat.cpuMs=ms(stat.cpuMs+elapsed);
          stat.maxMs=Math.max(stat.maxMs,ms(elapsed));
          const bytes=uploadSize(name,arguments);
          if(bytes)stat.sourceBytes=(stat.sourceBytes || 0)+bytes;
        }
        slow(name,at,elapsed);
        return result;
      });
    }
    // r170 binds each actual directional shadow map before clear/draw. A
    // no-op shadowMap.render (cached or disabled) must not start a timer.
    hook(r.shadowMap,'render',fn=>function(lights) {
      if(!active || !active.frame || !lights?.length) return fn.apply(this,arguments);
      const old=shadowLights, previous=seg.tag;
      shadowLights=lights;
      try { return fn.apply(this,arguments); }
      finally {shadowLights=old;change(previous);}
    });
    hook(r,'setRenderTarget',fn=>function(target) {
      // Returning from a pre-HDR mirror is not part of post-processing.
      if (active?.frame && !scope && seg) change(hdr ? 'post.bind' : 'other.preHdrBind');
      if (active && shadowLights && target) {
        const light=shadowLights.find(light=>light.shadow?.map===target || light.shadow?.mapPass===target);
        if (light) {
          const near=light.name==='near-sun';
          const far=light.isDirectionalLight && light.parent?.children?.some(n=>n.name==='near-sun');
          change(near ? 'shadow.near' : far ? 'shadow.far' : 'shadow.other');
          seg.target=[target.width,target.height];
          seg.parent=scope?.tag;
        }
      }
      return fn.apply(this,arguments);
    });
    hook(r,'renderBufferDirect',fn=>function(view,scene,geometry,material,object) {
      if(!seg)return fn.apply(this,arguments);
      if(shadowLights) {
        if(!seg.tag.startsWith('shadow.')) change('shadow.other');
      } else if(scope.tag==='main') {
        // EarlyDepth attaches proxies via group.children.push, without parent.
        const depth=depthObjects.has(object);
        change(depth?'earlyZ':'main');
      } else if(scope.tag==='bloom.up2') {
        change(object?.isPoints ? 'post.pollen' : 'bloom.up2');
      }
      const s=seg, info=r.info.render, calls=info.calls,triangles=info.triangles,at=now();
      const result=fn.apply(this,arguments);
      const elapsed=now()-at;
      s.calls+=info.calls-calls;
      s.triangles+=info.triangles-triangles;
      if(elapsed>=2)slow('renderBufferDirect',at,elapsed,{
        object:object?.name,material:material?.name||material?.type,
        kind:object?.isSkinnedMesh?'skin':object?.isBatchedMesh?'batch':object?.isInstancedMesh?'instance':'regular',
      });
      return result;
    });
    function unknown(target,view,material) {
      const reason=view.isPerspectiveCamera ? 'other.perspective' : target ? 'other.offscreen' : 'other.screen';
      const entry={frame:active?.frame ?? (target && view.isPerspectiveCamera ? rows.length+1 : 0),
        tick,tag:reason,width:target?.width,height:target?.height,
        target:target?.texture?.name,material:material?.name,type:material?.type};
      unclassified.push(entry);
      return reason;
    }
    function classify(scene,view,target) {
      const material=scene.children?.[0]?.material;
      if(target?.width===2 && target.height===2 && !active) return 'warmup.pipeline';
      if(target && view.isPerspectiveCamera) {
        if(target.depthTexture && target.texture.type===1016 && target.width===r.domElement.width &&
          target.height===r.domElement.height)return 'main';
        if(!mirrors.has(scene))mirrors.set(scene,
          scene.getObjectByName?.('continent-water')?.material?.uniforms?.uHarborReflection);
        if(target.texture && target.texture===mirrors.get(scene)?.value)return 'mirror';
      }
      // The first manager tick may precede installation of the post chain.
      // Only accept this initial default-framebuffer pass if it stays empty.
      if(!active && !rows.length && !preparation.length && !target && view.isPerspectiveCamera && !material)
        return 'warmup.clear';
      if(!active && !target && !view.isPerspectiveCamera && !material?.uniforms?.tDrawn)
        return 'warmup.screen';
      // The mobile post chain primes only a single pixel on the real
      // output surface. Keep that draw in the warmup costs, separate
      // from full presentation and from unknown default-buffer draws.
      if(!active && !rows.length && !hdr && !target && view.type==='Camera' &&
          material?.uniforms?.tDrawn?.value?.isRenderTargetTexture && r.getScissorTest()){
        const clip=r.getScissor({copy:v=>v});
        if(clip.x===0 && clip.y===0 && clip.z===1 && clip.w===1)return 'warmup.tone';
      }
      if(!target && hdr && material?.uniforms?.tDrawn?.value===hdr)return 'tone';
      if(!view.isPerspectiveCamera && target) {
        const up=material?.defines?.KAWASE_UP===1;
        switch(target.texture.name) {
          case 'Bloom 1/2': return up?'bloom.up2':'bloom.extract';
          case 'Bloom 1/4': return up?'bloom.up4':'bloom.down4';
          case 'Bloom 1/8': return 'bloom.down8';
          case 'Solar transmission': return 'post.solar';
          case 'Sun scatter': return 'post.scatter';
        }
      }
      return unknown(target,view,material);
    }
    hook(r,'render',fn=>function(scene,view) {
      if (!meter) {
        if(window.profileWorld || !r.domElement.matches('.world__canvas canvas')) return fn.apply(this,arguments);
        meter=window.profileWorld={rows,canvas:r.domElement,phase:'boot',finish,
          position:()=>[window.__worldPerf.x,window.__worldPerf.y,window.__worldPerf.z]};
        r.domElement.addEventListener('webglcontextlost',()=>errors.push('context lost'));
      }
      const target=r.getRenderTarget(), parent=scope;
      if(target && view.isPerspectiveCamera) firstPerspectiveAt ??= ms(now());
      const tag=classify(scene,view,target);
      if (!active) start(tag==='main' || tag==='mirror' || (target && tag==='other.perspective'));
      scope={tag,target};
      if (parent && tag==='mirror') active.nestedMirror=true;
      if(tag==='main') {
        hdr=target.texture;
        active.buffer=[target.width,target.height,target.samples];
        active.shadows=r.shadowMap.enabled;
        active.bloom=false;
        depthObjects.clear();
        const proxies=scene.children?.find(n=>n.name==='opaque-depth')?.children;
        if(proxies) for(const proxy of proxies) depthObjects.add(proxy);
      }
      if(tag==='tone') {
        const uniforms=scene.children[0].material.uniforms;
        active.bloom=!!uniforms.tGlow?.value;
        active.rays=!!uniforms.tRays?.value;
      }
      const prior=seg?.tag;
      change(tag);
      if(target)seg.target=[target.width,target.height];
      try { return fn.apply(this,arguments); }
      finally {
        scope=parent;
        if(tag==='warmup.clear' && active.segments.some(s=>s.calls || s.triangles))
          active.segments[0].tag=unknown(target,view,scene.children?.[0]?.material);
        if(parent && prior)change(prior);
        else if(tag==='tone' || active.frame===0)commit();
      }
    });
  });
}
