// Installed only by Playwright in its disposable browser context. A query
// watches the same draw the player sees. No framebuffer data is transferred.
export function installJourneyProbe() {
  const bus=window.__THREE_DEVTOOLS__=new EventTarget();
  const state=bus.journey={frames:0,errors:[],passes:[],flightPhases:[],active:null};
  state.watch=(name,kind)=>{
    state.active={name,kind,frames:0,present:false,visible:false,draws:0,queries:0,
      passed:0,hdPassed:0,pending:0,ticks:[],visibleFrames:0};
  };
  bus.addEventListener('observe',({detail:r})=>{
    if (!r?.isWebGLRenderer) return;
    const render=r.render,direct=r.renderBufferDirect;
    const pending=[];
    let gl,main;
    const fail=message=>{if(state.errors.length<32) state.errors.push(message);};
    function drain() {
      for (let i=pending.length-1;i>=0;i--) {
        const {q,record,hd}=pending[i];
        if (!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)) continue;
        if (gl.getQueryParameter(q,gl.QUERY_RESULT)) {
          record.passed++;
          if (hd) record.hdPassed++;
        }
        gl.deleteQuery(q);
        record.pending--;
        pending.splice(i,1);
      }
      return pending.length;
    }
    function initialize() {
      gl=r.getContext();
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      state.gpu=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
      state.gl=gl.getParameter(gl.VERSION);
      const getError=gl.getError.bind(gl);
      gl.getError=()=>{
        const n=getError();
        if (n!==gl.NO_ERROR) fail('frame '+state.frames+' gl 0x'+n.toString(16));
        return n;
      };
      r.domElement.addEventListener('webglcontextlost',()=>fail('context lost'));
      state.flush=()=>{
        const count=drain();
        for (let i=0;i<32 && gl.getError()!==gl.NO_ERROR;i++) {}
        if (gl.isContextLost()) fail('context lost');
        return count;
      };
    }
    function trackFlight() {
      const p=window.__worldPerf;
      if (!p?.gliding) return;
      const pass=p.skyRingPass,pose=p.flightPose;
      if (pose?.phase && state.flightPhases.at(-1)!==pose.phase) state.flightPhases.push(pose.phase);
      if (pass && state.passes.at(-1)?.serial!==pass.serial) {
        const {x,y,z,gliding,landing}=p;
        state.passes.push({...pass,x,y,z,gliding,landing,frame:state.frames});
      }
    }
    r.renderBufferDirect=function(camera,scene,geometry,material,mesh) {
      if (!main?.root || camera!==main.camera || r.getRenderTarget()!==main.rt)
        return direct.apply(this,arguments);
      const {record,root}=main;
      let parent=mesh;
      while (parent && parent!==root) parent=parent.parent;
      if (!parent) return direct.apply(this,arguments);
      const hd=!!mesh.isSkinnedMesh && mesh.userData.hdEntity===record.name.split(':').at(-1);
      const needs=record.queries<64 && record.pending<6 &&
        (!record.passed || (hd && !record.hdPassed)) &&
        (record.frames<4 || record.frames%4===0);
      const q=needs ? gl.createQuery() : null;
      if (q) gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      const before=r.info.render.calls;
      let result;
      try { result=direct.apply(this,arguments); }
      finally { if (q) gl.endQuery(gl.ANY_SAMPLES_PASSED); }
      if (r.info.render.calls>before) {
        record.draws++;
        if (q) {
          record.queries++;
          record.pending++;
          pending.push({q,record,hd});
        }
      } else if (q) gl.deleteQuery(q);
      return result;
    };
    r.render=function(scene,camera) {
      const rt=r.getRenderTarget();
      if (!camera.isPerspectiveCamera || !rt?.depthTexture || rt.texture.type!==1016 ||
          !r.domElement.matches('.world__canvas canvas') ||
          rt.width!==r.domElement.width || rt.height!==r.domElement.height)
        return render.apply(this,arguments);
      if (!gl) initialize();
      trackFlight();
      const record=state.active;
      const root=record ? scene.getObjectByName(record.name) : null;
      main={record,root,rt,camera};
      try {
        const result=render.apply(this,arguments);
        state.frames++;
        drain();
        if (record) {
          record.frames++;
          record.present=!!root;
          record.visible=!!root;
          for(let p=root;p;p=p.parent) if (!p.visible) record.visible=false;
          if (record.visible) record.visibleFrames++;
          if (record.kind==='treasure') {
            if (!record.site && root?.parent?.name==='island-treasures') {
              record.site={x:root.position.x,z:root.position.z,yaw:root.rotation.y};
            }
            record.lid=root?.getObjectByName('hinged-lid')?.rotation.x??null;
          } else if (record.kind==='salute' && root?.isPoints) {
            const {uClock,uEnergy}=root.material.uniforms;
            if (record.ticks.length<32 && record.ticks.at(-1)!==uClock.value) record.ticks.push(uClock.value);
            record.energy=uEnergy.value;
            record.vertices=root.geometry.attributes.position?.count??0;
          }
        }
        return result;
      } finally { main=null; }
    };
  });
}

// Project the actual committed record inside the browser. Never put data back.
export async function committedRecord() {
  if (!(await indexedDB.databases()).some(d=>d.name==='echo-isles')) return null;
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('echo-isles');
    req.onerror=()=>reject(req.error);
    req.onupgradeneeded=()=>req.transaction.abort();
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('saveSlots','readonly');
      const slot=tx.objectStore('saveSlots').get('main');
      tx.onabort=()=>{db.close();reject(tx.error);};
      tx.oncomplete=()=>{
        db.close();
        try {
          const save=slot.result?.envelope;
          if (!save?.payload) return resolve(null);
          const {game={},weather}=save.payload;
          const roster=game.roster??{},dex=game.petDex?.entries??{};
          const pets=(roster.instances??[]).map(({uid,speciesId,level,source,ivs})=>({
            uid,speciesId,level,source,ivs,ivTotal:Object.values(ivs).reduce((a,b)=>a+b,0),
            bestIvTotal:dex[speciesId]?.bestIvTotal,
            skills:!!roster.skills?.[uid],caught:!!dex[speciesId]?.caught,captures:dex[speciesId]?.captures,
          }));
          resolve({revision:save.revision,weather,cores:game.cores??0,xp:game.xp??0,
            inventory:game.inventory??{'heal-low':3,'cure-poison':2,'bell-resonance':3},
            treasure:game.treasure??{sites:{},flights:{},regions:{}},pets,
            captures:Object.fromEntries(Object.entries(dex).map(([id,v])=>[id,v.captures]))});
        } catch(e) {reject(e);}
      };
    };
  });
}
