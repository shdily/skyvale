// Injected before Three is loaded. No scene mutation, CPU replay or replacement
// materials. Query actual draws, including their depth tests, in the main pass.
export function installNumericMeter() {
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail:r}) => {
    if (!r.isWebGLRenderer) return;
    const render = r.render;
    let meter, pending, displayed;
    r.render = function(scene,camera) {
      if (!meter) {
        if (!r.domElement.matches('.world__canvas canvas')) return render.apply(this,arguments);
        const gl = r.getContext(), getError = gl.getError.bind(gl), glErrors = [];
        gl.getError = () => {
          const code = getError();
          if (code !== gl.NO_ERROR) glErrors.push('0x' + code.toString(16));
          return code;
        };
        r.domElement.addEventListener('webglcontextlost', () => glErrors.push('context lost'));
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        meter = window.__numeric = {
          glVersion:gl.getParameter(gl.VERSION),
          gpu:gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          drain() {
            for (let i = 0; i < 32 && gl.getError() !== gl.NO_ERROR; i++) {}
            if (gl.isContextLost()) glErrors.push('context lost');
            return glErrors;
          },
          sample:frames => sample(gl,frames),
        };
      }
      const target = r.getRenderTarget();
      if (target?.texture.type === 1016 && target.depthTexture && camera.isPerspectiveCamera &&
          target.width === r.domElement.width && target.height === r.domElement.height) {
        pending = {scene,camera,rt:target,renderer:r};
      }
      if (target && camera.isPerspectiveCamera) meter.onPass?.(target,camera);
      const result = render.apply(this,arguments);
      if (!target && pending && scene.children[0]?.material?.uniforms?.tDrawn?.value === pending.rt.texture) {
        meter.view = pending;
        pending = undefined;
        displayed?.();
      }
      return result;
    };

    async function sample(gl,frames) {
      const {scene,camera,rt} = meter.view;
      const water = scene.getObjectByName('continent-water');
      const uniforms = water.material.uniforms;
      const mirror = uniforms.uHarborReflection.value;
      const near = scene.getObjectByName('near-sun');
      const far = near?.parent?.children.find(o => o !== near && o.isDirectionalLight && o.castShadow);
      if (!near?.shadow.map || !far?.shadow.map || !mirror) throw Error('Missing outdoor CSM or reflection');
      const maps = new Map([[near.shadow.map.texture,'near'],[far.shadow.map.texture,'far'],[mirror,'water']]);
      const shadow = light => {
        const {map,camera:cam,matrix} = light.shadow;
        return {width:map.width,height:map.height,span:cam.right-cam.left,
          enabled:light.castShadow && light.visible && r.shadowMap.enabled,
          matrixValid:matrix.elements.every(Number.isFinite) && Math.abs(matrix.determinant()) > 1e-15};
      };
      const cascades = {near:shadow(near),far:shadow(far)};
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const queries = [], rows = [], visibility = {};
      const direct = r.renderBufferDirect, bind = r.setRenderTarget;
      let disjoint = false, segment, probing = false;
      const pass = () => ({calls:0,triangles:0,submitMs:0,gpuMs:ext ? 0 : null,pixels:0,fullPixels:0});
      const frame = () => ({calls:0,triangles:0,depthCalls:0,batchedCalls:0,near:pass(),far:pass(),
        water:{...pass(),renders:0}});
      let row = frame();
      const begin = (type, data) => {
        const q = gl.createQuery();
        if (!q) throw Error('Unable to allocate WebGL query');
        queries.push({q,...data});
        gl.beginQuery(type,q);
      };
      const close = () => {
        if (!segment) return;
        segment.cost.submitMs += performance.now()-segment.start;
        if (ext) gl.endQuery(ext.TIME_ELAPSED_EXT);
        segment = undefined;
      };
      // Reflector can trigger both shadow maps before drawing the mirror. Split
      // timer intervals at target switches so those costs never overlap.
      function setTarget(target) {
        close();
        const result = bind.apply(this,arguments);
        const name = maps.get(target?.texture);
        if (!probing && name) {
          const cost = row[name];
          const full = target.width * target.height;
          cost.fullPixels = full;
          cost.pixels = target.scissorTest ? target.scissor.z * target.scissor.w : full;
          if (ext) begin(ext.TIME_ELAPSED_EXT,{cost});
          segment = {cost,start:performance.now()};
        }
        return result;
      }
      const subjects = new Map();
      // The companion and contact shadow are siblings of the outfit. Passing
      // either of those tests alone cannot stand in for the player.
      const actor = scene.getObjectByName('player-adventurer');
      for (const part of actor?.children ?? []) {
        if (part.name === 'model-companion' || part.name === 'foundation-companion') continue;
        if (part.name === 'adventurer_asset' || part.getObjectByName('hips')) {
          part.traverseVisible(o=>{ if (o.isMesh) subjects.set(o,'player'); });
        }
      }
      for (const o of scene.getObjectByName('macro-continent')?.children ?? []) {
        if (o.geometry?.attributes.aCoast) subjects.set(o,'terrain');
      }
      subjects.set(water,'water');
      function draw(cam,root,geometry,material,object) {
        if (probing) {
          const subject = subjects.get(object);
          if (!subject || cam !== camera || r.getRenderTarget() !== rt ||
              !material.colorWrite || !material.depthTest || material.opacity === 0 ||
              material.isMeshDepthMaterial) return direct.apply(this,arguments);
          const v = visibility[subject] ??= {queries:0,passed:0};
          if (v.queries >= 128) return direct.apply(this,arguments);
          v.queries++;
          begin(gl.ANY_SAMPLES_PASSED,{v});
          try { return direct.apply(this,arguments); }
          finally { gl.endQuery(gl.ANY_SAMPLES_PASSED); }
        }
        const info = r.info.render;
        const before = info.calls, tris = info.triangles;
        const result = direct.apply(this,arguments);
        // r170 may reset info between the shadow and scene passes. Read deltas
        // per direct draw to leave autoReset and application counters untouched.
        const n = info.calls-before, t = info.triangles-tris;
        row.calls += n;
        row.triangles += t;
        if (segment) {
          segment.cost.calls += n;
          segment.cost.triangles += t;
        }
        if (object.isBatchedMesh) row.batchedCalls += n;
        if (cam === camera && !material.colorWrite && material.depthWrite) row.depthCalls += n;
        return result;
      }
      let timeout;
      try {
        try {
          if (ext) gl.getParameter(ext.GPU_DISJOINT_EXT);
          r.setRenderTarget = setTarget;
          r.renderBufferDirect = draw;
          meter.onPass = (target,cam) => {
            if (probing || target.texture !== mirror) return;
            row.water.renders++;
            const p = camera.position, q = cam.position;
            row.water.eyeErrorM = Math.hypot(q.x-p.x,q.y+p.y-2*uniforms.uWaterLevel.value,q.z-p.z);
          };
          await new Promise((resolve,reject) => {
            timeout = setTimeout(() => reject(Error('Timed out waiting for displayed frames')),20000);
            displayed = () => {
              close();
              if (probing) { resolve(); return; }
              row.water.weights = [uniforms.uHarborVisibility.value, uniforms.uCreekVisibility.value,
                uniforms.uLakeVisibility.value];
              rows.push(row);
              row = frame();
              probing = rows.length === frames;
            };
          });
        } finally {
          clearTimeout(timeout);
          close();
          r.renderBufferDirect = direct;
          r.setRenderTarget = bind;
          displayed = meter.onPass = undefined;
        }
        // Availability only changes after yielding to the browser. Never use
        // gl.finish or request a pending query's result.
        const deadline = performance.now()+10000;
        while (queries.some(({q}) => !gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))) {
          if (gl.isContextLost() || performance.now() > deadline) throw Error('GPU query timeout');
          await new Promise(resolve => setTimeout(resolve,16));
        }
        disjoint = !!ext && !!gl.getParameter(ext.GPU_DISJOINT_EXT);
        for (const {q,cost,v} of queries) {
          const result = gl.getQueryParameter(q,gl.QUERY_RESULT);
          if (v) v.passed += Number(result);
          else if (!disjoint) cost.gpuMs += result/1e6;
        }
        if (disjoint) for (const f of rows) for (const key of ['near','far','water']) f[key].gpuMs = null;
      } finally {
        for (const {q} of queries) gl.deleteQuery(q);
      }
      return {rows,visibility,cascades,timer:!ext ? 'unavailable' : disjoint ? 'disjoint' : 'gpu',
        buffer:[rt.width,rt.height,rt.samples],weather:window.__worldPerf.weather};
    }
  });
}
