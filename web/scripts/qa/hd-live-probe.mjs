// Runs in the production page before Three is imported. Observe the real draw
// and its samples, excluding shadow maps, portraits, picker and mirror cameras.
// No replacement materials, render replay, pixel access or state overrides.
export function installHdProbe(catalog) {
  const models = new Map(catalog.map(m=>[m.id,m]));
  const live = window.__hdLive = {
    first:[], errors:[], glErrors:[], frame:0, phase:'arrival', current:[],
  };
  const seen = new WeakMap(), geometry = new WeakMap();
  const fail = reason => { if (live.errors.length < 100) live.errors.push(live.phase+' '+reason); };
  const point = node => node?.matrixWorld.elements.slice(12,15);
  const distance = (a,b) => a && b ? Math.hypot(...a.map((n,i)=>n-b[i])) : null;
  const position = (root,name) => point(root.getObjectByName('hd-attachment-'+name));
  const valid = m => !!m && m.elements.every(Number.isFinite) && Math.abs(m.determinant()) > 1e-12;
  const keys = ['map','normalMap','roughnessMap','metalnessMap','aoMap'];

  // Use the manifest and the JSON chunk of the exact responses consumed by
  // the application. No additional requests, private paths in reports, GLB
  // binary payload parsing, texture readback or changes to response bytes.
  const files=new Map(), layouts=new Map(), decoder=new TextDecoder();
  function observePack(url,buffer) {
    if (url.pathname==='/hd-pack/pack-manifest.json') {
      const pack=JSON.parse(decoder.decode(buffer));
      for (const model of pack.models) {
        for (const lod of [0,1]) {
          const file=model['lod'+lod];
          const path=new URL(file.url.split('/').map(encodeURIComponent).join('/'),url).pathname;
          files.set(path,{id:model.entityId,lod,bytes:file.bytes});
        }
      }
      return;
    }
    const file=files.get(url.pathname);
    if (!file) return;
    const view=new DataView(buffer),n=view.getUint32(12,true);
    if (file.bytes!==buffer.byteLength || view.getUint32(0,true)!==0x46546c67 ||
        view.getUint32(4,true)!==2 || view.getUint32(8,true)!==file.bytes ||
        view.getUint32(16,true)!==0x4e4f534a || !n || n>file.bytes-20)
      throw Error('Invalid model response header');
    const doc=JSON.parse(decoder.decode(new Uint8Array(buffer,20,n)));
    const rows=doc.materials.map(material=>{
      const pbr=material.pbrMetallicRoughness,orm=pbr.metallicRoughnessTexture;
      const uses=[pbr.baseColorTexture,material.normalTexture,orm,orm,material.occlusionTexture];
      return uses.map(use=>{
        const tex=doc.textures[use.index];
        const ext=tex.extensions?.KHR_texture_basisu?'KHR_texture_basisu':'EXT_texture_webp';
        const source=tex.extensions?.[ext]?.source;
        const image=doc.images[source];
        if (!Number.isInteger(source) || !image || !doc.extensionsRequired?.includes(ext) ||
            !doc.bufferViews[image.bufferView]?.byteLength) throw Error('Missing embedded PBR source');
        return {source,ext,mime:image.mimeType,name:tex.name||image.name,channel:use.texCoord??0};
      });
    });
    layouts.set(file.id+'|'+file.lod,rows);
  }
  const readBuffer=Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer=function() {
    const promise=readBuffer.apply(this,arguments);
    if (this.ok && this.url.startsWith(location.origin+'/hd-pack/')) {
      const url=new URL(this.url);
      promise.then(buffer=>observePack(url,buffer)).catch(()=>fail('Invalid HD transport metadata'));
    }
    return promise;
  };

  // Three r170 uses texStorage2D for both native block formats and RGBA8.
  // A Basis RGBA fallback still carries isCompressedTexture. Observe the
  // actual transfer calls during initTexture and match their bound GL handle
  // to the one in use on the first draw. Never retain the pixel buffers.
  const uploads=new WeakMap();
  let nextHandle=0;
  function observeUploads(renderer) {
    const gl=renderer.getContext(),init=renderer.initTexture;
    let texture=null,trace=null;
    renderer.initTexture=function(tex) {
      if (!tex?.userData?.mimeType) return init.apply(this,arguments);
      texture=tex;
      try { return init.apply(this,arguments); }
      finally { texture=trace=null; }
    };
    for (const op of ['texStorage2D','texSubImage2D','compressedTexSubImage2D','generateMipmap']) {
      const original=gl[op];
      gl[op]=function() {
        const result=original.apply(this,arguments);
        if (!texture || arguments[0]!==gl.TEXTURE_2D) return result;
        const a=arguments;
        if (op==='texStorage2D') {
          const handle=gl.getParameter(gl.TEXTURE_BINDING_2D);
          if (!handle) { fail('Missing upload binding'); return result; }
          trace={handle:++nextHandle,levels:a[1],internal:a[2],width:a[3],height:a[4],generated:false,mips:[]};
          uploads.set(handle,trace);
        } else if (trace && op==='generateMipmap') {
          trace.generated=true;
        } else if (trace) {
          const block=op==='compressedTexSubImage2D',image=!block && a.length===7;
          const index=a[1],data=a[image?6:block?7:8];
          const source=texture.mipmaps?.[index];
          const width=image?data?.width:a[4],height=image?data?.height:a[5];
          trace.mips.push({index,width,height,block,format:a[image?4:6],type:block?null:a[image?5:7],
            bytes:image?null:data?.byteLength,matched:a[2]===0 && a[3]===0 &&
              (image ? data===texture.image : data instanceof Uint8Array && data===source?.data &&
                source.width===width && source.height===height)});
        }
        return result;
      };
    }
  }

  function inspectGeometry(mesh) {
    const geo = mesh.geometry;
    if (geometry.has(geo)) return geometry.get(geo);
    const {position:p,normal:n,uv,skinWeight:w,skinIndex:j} = geo.attributes;
    const total = p?.count ?? 0;
    const info = {vertices:total,triangles:(geo.index?.count ?? total)/3,invalid:0,uvArea:0};
    if (!total || ![n,uv,w,j].every(a=>a && a.count===total) || w.itemSize!==4 || j.itemSize!==4) {
      info.invalid++;
    } else {
      let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
      for (let i=0; i<total; i++) {
        const x=uv.getX(i), y=uv.getY(i);
        u0=Math.min(u0,x); u1=Math.max(u1,x); v0=Math.min(v0,y); v1=Math.max(v1,y);
        const length = Math.hypot(n.getX(i),n.getY(i),n.getZ(i));
        let sum = 0;
        for (let k=0; k<4; k++) {
          const bone=j.getComponent(i,k), weight=w.getComponent(i,k);
          if (!Number.isInteger(bone) || bone<0 || bone>=mesh.skeleton.bones.length || weight<0 || weight>1) info.invalid++;
          sum+=weight;
        }
        if (!Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i)+sum+x+y+length) ||
            length<.5 || length>1.5 || Math.abs(sum-1)>.001) info.invalid++;
      }
      info.uvArea = (u1-u0)*(v1-v0);
    }
    geometry.set(geo,info);
    return info;
  }

  function inspectRig(mesh) {
    const {bones,boneInverses,boneMatrices} = mesh.skeleton;
    const tmp = mesh.matrixWorld.clone();
    let bad = 0;
    for (const m of [mesh.matrixWorld,mesh.bindMatrix,mesh.bindMatrixInverse]) if (!valid(m)) bad++;
    for (let i=0; i<bones.length; i++) {
      if (!valid(bones[i].matrixWorld)) bad++;
      if (!valid(boneInverses[i])) bad++;
      if (!(boneMatrices?.length>=16*(i+1)) || !valid(tmp.fromArray(boneMatrices,16*i))) bad++;
    }
    return bad;
  }

  // Measure the upper-arm, elbow and wrist directions in the actor's frame.
  // A turned body or a raised hand alone must not look like two straight,
  // opposed, horizontal arms. This is a geometric test of the first draw.
  function armPose(level,root) {
    const inverse = root.matrixWorld.clone().invert();
    const local = name => {
      const node = level.getObjectByName(name);
      if (!node) throw Error('missing arm joint '+name);
      return node.position.clone().setFromMatrixPosition(node.matrixWorld).applyMatrix4(inverse);
    };
    const arms = ['l','r'].map(side => {
      const a=local('upper_arm_'+side), b=local('forearm_'+side), c=local('hand_'+side);
      const upper=b.clone().sub(a), lower=c.clone().sub(b), span=c.clone().sub(a);
      if (Math.min(upper.length(),lower.length(),span.length())<1e-5) throw Error('degenerate arm');
      return {span:span.normalize(), straight:upper.normalize().dot(lower.normalize())};
    });
    const maxRise=Math.max(...arms.map(a=>Math.abs(a.span.y)));
    const straight=Math.min(...arms.map(a=>a.straight));
    const opposed=arms[0].span.dot(arms[1].span);
    return {maxRise,straight,opposed,tPose:maxRise<.12 && straight>.975 && opposed<-.97};
  }

  function locate(mesh) {
    const id=mesh.userData.hdEntity;
    let level=mesh;
    while (level.parent && level.parent.userData.hdEntity!==id) level=level.parent;
    const root=level.parent;
    if (!root || root.name!=='hd-'+id) throw Error('missing HD owner '+id);
    const model=models.get(id);
    if (!model) throw Error('unregistered HD owner '+id);
    let role=model.kind;
    for (let node=root.parent; node; node=node.parent) {
      if (node.name==='adventurer_asset') { role='hero'; break; }
      if (node.name==='foundation-companion') { role='mount'; break; }
      if (node.name==='model-companion') { role='companion'; break; }
      if (node.name==='野外伙伴') { role='roaming'; break; }
    }
    const levels=root.children.filter(o=>o.getObjectByName('root')?.isBone);
    return {id,model,root,level,role,lod:levels.indexOf(level),levels:levels.length};
  }

  function firstDraw(mesh,material,renderer,gl) {
    const {id,model,root,level,role,lod,levels}=locate(mesh);
    const issues=[];
    const require = (condition,reason) => { if (!condition) issues.push(reason); };
    const shape = inspectGeometry(mesh);
    require(shape.vertices>0 && shape.triangles>0 && Number.isInteger(shape.triangles) &&
      shape.invalid===0 && shape.uvArea>1e-10,'invalid geometry, UV, weights or normals');
    require(valid(root.matrixWorld) && valid(level.matrixWorld),'invalid actor transform');
    require(levels===2 && lod>=0,'missing LOD pair');
    require(!!mesh.boundingBox && !mesh.boundingBox.isEmpty() && mesh.boundingSphere?.radius>0 &&
      Number.isFinite(mesh.boundingSphere.radius) && mesh.boundingSphere.center.toArray().every(Number.isFinite),
      'missing pose bounds');
    const bones = new Set(mesh.skeleton.bones.map(o=>o.name));
    require(model.bones.every(n=>bones.has(n)),'missing skin joint');
    require(model.sockets.every(n=>valid(level.getObjectByName(n)?.matrixWorld) &&
      valid(root.getObjectByName('hd-attachment-'+n)?.matrixWorld)),'missing or invalid socket');
    const badMatrices = inspectRig(mesh);
    require(!badMatrices,'invalid bone, inverse bind or palette');
    const pose = model.rig==='humanoid' ? armPose(level,root) : null;
    require(!pose?.tPose,'T-pose on first draw');
    const floor = material.uniforms?.uHdFoot?.value;
    const coverage = material.uniforms?.uHdCoverage?.value;
    require(material.name==='hd-painterly' && material.isShaderMaterial && material.lights &&
      floor?.toArray().every(Number.isFinite) && coverage?.x>=0 && coverage.y>coverage.x && coverage.y<=1,
      'HD shader not ready');
    const layout=layouts.get(id+'|'+lod)?.find(row=>row.every((source,i)=>
      !!source.name && source.name===material[keys[i]]?.name && source.channel===material[keys[i]]?.channel));
    require(!!layout,'missing or mismatched PBR channel mapping');
    const textures = keys.map((key,i) => {
      const tex=material[key], gpu=tex && renderer.properties.get(tex).__webglTexture;
      const mime=tex?.userData?.mimeType, width=tex?.image?.width, height=tex?.image?.height;
      const uploaded=!!gpu && gl.isTexture(gpu);
      const transfer=uploads.get(gpu),source=layout?.[i];
      const mapped=!!tex?.isTexture && material.uniforms[key]?.value===tex && source?.mime===mime &&
        (mime==='image/webp' || mime==='image/ktx2');
      require(mapped && tex.colorSpace===(key==='map' ? 'srgb' : '') &&
        width>0 && height>0 && uploaded && !!transfer,'invalid PBR '+key);
      return {key,mime,width,height,uploaded,mapped,source:source?.source,extension:source?.ext,
        colorSpace:tex?.colorSpace,format:tex?.format,type:tex?.type,compressed:!!tex?.isCompressedTexture,
        mipCount:tex?.mipmaps?.length,generate:tex?.generateMipmaps,minFilter:tex?.minFilter,transfer};
    });
    const spotId=role==='roaming' && root.parent?.userData.speciesId===id ? root.parent.name : undefined;
    const record = {id,role,lod,spotId,phase:live.phase,frame:live.frame+1,draws:0,queries:0,passed:0,
      shape,bones:bones.size,badMatrices,pose,textures,coverage:coverage?.toArray(),issues};
    live.first.push(record);
    for (const issue of issues) fail(id+' '+issue);
    return {record,root,level,mesh,material};
  }

  function observeContacts(scene,active) {
    const hero=active.get('hero'), mount=active.get('mount');
    const measured = live.measure;
    if (!measured || measured.done || measured.frames.length>=measured.count) return;
    const water=scene.getObjectByName('continent-water');
    const deck=water.material.uniforms.uWaterLevel.value+1.68;
    const row = {frame:live.frame,hero:hero?.record.id,mount:mount?.record.id,deck,
      at:[window.__worldPerf.x,window.__worldPerf.z],speed:window.__worldPerf.speed};
    function read(entry,sockets) {
      const {level,root,mesh,material}=entry;
      const anchors = sockets.map(name=>{
        const p=position(root,name);
        // The attachment is a persistent LOD proxy. Read phase and pre-IK
        // lift from the actual sole, and validate the solved sole against a
        // known deck height, independently of both the solver and its proxy.
        const sole=level.getObjectByName(name);
        const raw=point(sole);
        const onDeck=raw && raw[0]>=-134.5 && raw[0]<=-75 && Math.abs(raw[2]-10)<2.85;
        const data=sole?.userData ?? {};
        return {name,deltaM:onDeck ? raw[1]-deck : null,anchorErrorM:distance(p,raw),
          clip:data.hdClip,phase:data.hdPhase,stance:data.hdStance,rawLiftM:data.hdRawLift,
          heightM:data.hdHeightM,floorErrorM:Number.isFinite(data.hdGroundY) ? data.hdGroundY-deck : null};
      });
      return {anchors,badMatrices:inspectRig(mesh),contact:!!root.getObjectByName('hd-contact')?.visible,
        contactWeight:material.uniforms?.uHdFoot?.value.z};
    }
    if (hero) {
      row.rider=read(hero,['socket_sole_l','socket_sole_r']);
      row.thigh=hero.level.getObjectByName('upper_leg_l')?.quaternion.toArray();
    }
    if (mount) row.paws=read(mount,['socket_paw_fl','socket_paw_fr','socket_paw_bl','socket_paw_br']);
    if (hero && mount) {
      const a=position(hero.root,'socket_seat'), b=position(mount.root,'socket_saddle');
      row.seatErrorM=distance(a,b);
      row.seatDeltaM=a && b ? a.map((n,i)=>n-b[i]) : null;
      row.rigSeatErrorM=distance(point(hero.level.getObjectByName('socket_seat')),
        point(mount.level.getObjectByName('socket_saddle')));
    }
    measured.frames.push(row);
    const from=measured.frames[0].at;
    measured.done=measured.frames.length>=measured.count || (measured.distanceM>0 &&
      Math.hypot(row.at[0]-from[0],row.at[1]-from[1])>=measured.distanceM);
  }

  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    observeUploads(r);
    const render=r.render, direct=r.renderBufferDirect;
    let gl, main, active;
    const queue=[];
    function resolve() {
      for (let i=queue.length-1; i>=0; i--) {
        const {q,record,frame,full}=queue[i];
        if (!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)) continue;
        if (gl.getQueryParameter(q,gl.QUERY_RESULT)) {
          record.passed++;
          record.lastPassed=frame;
          if (full) record.lastFullPassed=Math.max(record.lastFullPassed??0,frame);
        }
        gl.deleteQuery(q);
        queue.splice(i,1);
      }
    }
    r.renderBufferDirect=function(camera,scene,g,material,mesh) {
      if (!active || camera!==main.camera || r.getRenderTarget()!==main.rt ||
          !mesh?.userData?.hdEntity || !mesh.isSkinnedMesh) return direct.apply(this,arguments);
      let entry=seen.get(mesh);
      // A pooled mesh can be attached to a different encounter. Do not
      // credit its new samples to the owner that released it.
      if (entry && entry.root!==entry.level.parent) entry=undefined;
      const record=entry?.record;
      const needs=!record || entry.phase!==live.phase ||
        (!entry.success && entry.attempts<12 && record.draws%6===0);
      const q=needs ? gl.createQuery() : null;
      if (q) gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      const before=r.info.render.calls;
      let result;
      try { result=direct.apply(this,arguments); }
      finally { if (q) gl.endQuery(gl.ANY_SAMPLES_PASSED); }
      if (r.info.render.calls<=before) { if (q) gl.deleteQuery(q); return result; }
      try {
        if (!entry) {
          entry=firstDraw(mesh,material,r,gl);
          seen.set(mesh,entry);
        }
        const {record}=entry;
        record.draws++;
        record.lastFrame=live.frame+1;
        if (!active.has(record.role) || mesh.castShadow) active.set(record.role,entry);
        if (entry.phase!==live.phase) {
          entry.phase=live.phase;
          entry.attempts=0;
          entry.start=live.frame;
        }
        entry.success=(live.requireFull ? record.lastFullPassed : record.lastPassed)>entry.start;
        if (q) {
          record.queries++;
          entry.attempts++;
          const span=material.uniforms?.uHdCoverage?.value;
          const full=live.requireFull && span?.x===0 && span.y===1;
          queue.push({q,record,frame:live.frame+1,full});
        }
      } catch (e) {
        if (q) gl.deleteQuery(q);
        fail(e.message);
      }
      return result;
    };
    r.render=function(scene,camera) {
      const rt=r.getRenderTarget();
      if (!camera.isPerspectiveCamera || !rt?.depthTexture || rt.texture.type!==1016 ||
        rt.width!==r.domElement.width || rt.height!==r.domElement.height ||
        !r.domElement.matches('.world__canvas canvas')) return render.apply(this,arguments);
      if (!gl) {
        gl=r.getContext();
        const raw=gl.getError.bind(gl);
        gl.getError=()=>{
          const n=raw();
          if (n!==gl.NO_ERROR && live.glErrors.length<100) live.glErrors.push([live.phase,'0x'+n.toString(16)]);
          return n;
        };
        const ext=gl.getExtension('WEBGL_debug_renderer_info');
        live.gpu=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
        live.glVersion=gl.getParameter(gl.VERSION);
        r.domElement.addEventListener('webglcontextlost',()=>fail('WebGL context lost'));
        live.locate=(id,spotId)=>{
          const scope=spotId ? scene.getObjectByName('野外伙伴')?.getObjectByName(spotId) : scene;
          const root=scope?.getObjectByName('hd-'+id);
          if (!root) return {present:false};
          let active=true;
          for (let node=root;node;node=node.parent) if (!node.visible) active=false;
          const center=point(root), m=root.matrixWorld.elements;
          const height=models.get(id).heightM*Math.hypot(m[4],m[5],m[6]);
          center[1]+=.5*height;
          return {present:true,active,center,height,eye:camera.position.toArray(),
            submitted:live.first.some(r=>r.id===id),hour:new Date().getHours()};
        };
        live.drain=()=>{
          resolve();
          for (let n=0; n<32 && gl.getError()!==gl.NO_ERROR; n++) {}
          if (gl.isContextLost()) fail('WebGL context lost');
          return queue.length;
        };
      }
      main={rt,camera};
      active=new Map();
      try {
        const result=render.apply(this,arguments);
        live.frame++;
        live.current=[...active.values()].map(({record:r,material,root})=>({
          role:r.role,id:r.id,lod:r.lod,contact:!!root.getObjectByName('hd-contact')?.visible,
          contactWeight:material.uniforms?.uHdFoot?.value.z,
        }));
        observeContacts(scene,active);
        resolve();
        return result;
      } finally { active=undefined; }
    };
  });
}
