// Installed only in a disposable final-review tab. No image access, game
// changes, synthetic poses or clock changes. Must be serializable on its own.
export function installReviewEvidence(win=window) {
  const doc=win.document, raf=win.requestAnimationFrame.bind(win), cancel=win.cancelAnimationFrame.bind(win);
  const query=selector=>doc.querySelector(selector);
  let active, held, deferred, shot, ready, pending=[], fault, reason='waiting for a world frame';
  let armedAt=0,inspect;
  // The manager queues its own next frame at the beginning of its loop.
  // Let the selected loop finish all post passes. Defer only its next call
  // while the browser composites, polls visibility and takes one picture.
  win.requestAnimationFrame=function(callback) {
    const id=raf(function(time) {
      if (held && callback===held) {
        if (deferred) fault='Unexpected duplicate world frame loop';
        deferred={id,callback};
        return;
      }
      const old=active;
      active=callback;
      try {return callback.call(this,time);}
      finally {active=old;}
    });
    return id;
  };
  win.cancelAnimationFrame=function(id) {
    if (deferred?.id===id) deferred=undefined;
    cancel(id);
  };
  function release() {
    held=undefined;
    if (deferred) {
      const {callback}=deferred;
      deferred=undefined;
      win.requestAnimationFrame(callback);
    }
  }
  function discard() {
    for(const item of pending) item.gl.deleteQuery(item.q);
    pending=[];
  }
  function reset() {
    discard();
    ready=shot=inspect=undefined;
    release();
  }
  function box(element,min=1) {
    if (!element || element.hidden || !element.getClientRects().length) return;
    const {left,top,width,height}=element.getBoundingClientRect();
    if (!(width>=min && height>=min && left>=-1 && top>=-1 &&
      left+width<=win.innerWidth+1 && top+height<=win.innerHeight+1)) return;
    for(let n=element;n?.nodeType===1;n=n.parentElement) {
      const css=win.getComputedStyle(n);
      if (css.visibility!=='visible' || css.display==='none' || Number(css.opacity)<.1) return;
    }
    return [left,top,width,height].map(v=>Math.round(v*10)/10);
  }
  let speciesNames=[];
  function wildHud() {
    const layer=query('.wild-meet-hud:not([hidden])'), spot=layer?.dataset.spot;
    const lock=layer?.querySelector('.wild-meet-hud__lock[aria-pressed="true"]');
    const level=lock?.querySelector('.wild-meet-hud__level');
    const label=lock?.querySelector('span:first-child')?.textContent.trim();
    const tag=box(lock), aim=box(layer?.querySelector('.wild-meet-hud__aim'));
    if (!spot || !tag || !aim || !box(level) || !label || !/\d/.test(level.textContent)) return;
    // A site can now host different individuals. Resolve the actual badge
    // against the public catalogue and independently check the drawn rig.
    const name=label.replace(/^✦\s*异色\s*/,'');
    const declared=layer.dataset.species??layer.dataset.speciesId;
    if (layer.dataset.shiny!==undefined && (layer.dataset.shiny==='true')!==(label!==name)) return;
    const entries=speciesNames.filter(([id,title])=>title===name && (declared===undefined || declared===id));
    if (entries.length!==1) return;
    return {spot,label,species:entries[0][0],level:level.textContent.trim(),tag,aim};
  }
  function sameWild(previous) {
    const live=wildHud();
    return !!(live && previous && live.spot===previous.spot && live.species===previous.species &&
      live.label===previous.label && live.level===previous.level);
  }
  let touchReport;
  const checks=['before','beforeHeld','beforeRun','beforeIdle','open',
    'after','afterHeld','afterRun','afterIdle'];
  const verified={};
  function mobileHud(step='final') {
    const open=step==='open' || step==='final';
    const info=touchReport={step,width:win.innerWidth,height:win.innerHeight,dpr:win.devicePixelRatio,
      coarse:win.matchMedia('(pointer: coarse)').matches,controls:{},issues:[],passed:Object.keys(verified)};
    if (info.width!==932 || info.height!==430 || info.dpr!==3 || !info.coarse) info.issues.push('viewport');
    const elements={
      toggle:query('.world__travel-toggle[aria-expanded="'+open+'"]'),
      stick:query('.adventure-controls__stick'),
      sprint:query('.adventure-controls__sprint')
    };
    if (open) {
      elements.menu=query('#world-travel-actions');
      elements.item=query('#world-weather-actions button[data-clock="day"]');
    }
    const visible={};
    for(const [key,el] of Object.entries(elements)) {
      if (!el) {info.issues.push(key+' missing');continue;}
      const rect=box(el,key==='menu'?1:22);
      const item=info.controls[key]={box:rect,disabled:!!el.disabled};
      if (key==='sprint' && open) {
        // The native menu deliberately hides the action cluster. Check
        // that neither its centre nor any inset corner can receive a tap.
        const css=win.getComputedStyle(el);
        const old=verified.before?.sprint;
        const idle=el.getAttribute('aria-pressed')==='false';
        const hidden=el.hidden || css.display==='none' || css.visibility==='hidden';
        const safe=old && [[.5,.5],[.2,.2],[.2,.8],[.8,.2],[.8,.8]].every(([a,b])=>
          !el.contains(doc.elementFromPoint(old[0]+a*old[2],old[1]+b*old[3])));
        Object.assign(item,{idle,hidden,safe});
        if (!idle || !hidden || !safe) info.issues.push('sprint reachable under menu');
        visible.sprintGuard=!!(idle && hidden && safe);
        continue;
      }
      if (!rect || el.disabled) {
        const raw=el.getBoundingClientRect(), style=win.getComputedStyle(el);
        item.raw=[raw.left,raw.top,raw.width,raw.height];
        item.opacity=Number(style.opacity);
        item.visibility=style.visibility==='visible';
        info.issues.push(key+' bounds or hidden');
        continue;
      }
      const [x,y,w,h]=rect;
      const hit=doc.elementFromPoint(x+w/2,y+h/2);
      const owner=key==='stick' ? el.closest('.adventure-controls__stick-zone') : el;
      item.hit=!!owner?.contains(hit);
      if (!item.hit) {
        item.coveredBy=Object.keys(elements).find(k=>elements[k]?.contains(hit))??'other';
        info.issues.push(key+' obscured');
      }
      if (key==='stick' && (el.dataset.active==='true')!==step.endsWith('Held'))
        info.issues.push('stick capture');
      if (key==='sprint' && el.getAttribute('aria-pressed')!==String(step.endsWith('Run')))
        info.issues.push('sprint state');
      visible[key]=rect;
    }
    if (step==='final' && !checks.every(key=>verified[key])) info.issues.push('incomplete touch sequence');
    if (info.issues.length) return;
    return step==='final' ? {...visible,before:verified.before,after:verified.after,
      verified:Object.keys(verified)} : visible;
  }
  function touchStep(step) {
    if (checks[Object.keys(verified).length]!==step) throw new Error('Invalid touch verification sequence');
    const sample=mobileHud(step);
    if (!sample) return false;
    verified[step]=sample;
    return sample;
  }
  // Checked against FlightWake and qa/flight-dynamics. At 36Hz the
  // 23-sample history has filled before any of the three planned poses.
  function wake(geometry,mesh,view) {
    const {position,color}=geometry.attributes, count=geometry.drawRange?.count;
    if (!Number.isInteger(count) || count<2112 || position?.count<450 || color?.itemSize!==4) return;
    const tip=(i)=>[position.getX(i),position.getY(i),position.getZ(i)];
    const distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
    const separation=distance(tip(2),tip(227));
    const trail=Math.min(distance(tip(2),tip(102)),distance(tip(227),tip(327)));
    const alpha=Math.min(...[2,227,102,327].map(i=>color.getW(i)));
    if (!(separation>.08 && trail>.5 && alpha>.01 && [separation,trail,alpha].every(Number.isFinite))) return;
    const result={indices:count,separation,trail,alpha};
    if (shot?.id==='W04') {
      const stream=offset=>{
        const samples=[];
        for (let i=offset;i<=offset+210;i+=5) {
          if (!(color.getW(i)>.025)) continue;
          const p=mesh.position.clone().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).project(view);
          if (Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>=.99) continue;
          samples.push([p.x*.5+.5,.5-p.y*.5]);
        }
        const head=samples[0],end=samples.at(-1);
        if (samples.length<3 || end[1]-head[1]<.1) return;
        return {head,end};
      };
      const left=stream(2),right=stream(227);
      if (!left || !right || Math.abs(left.end[0]-right.end[0])<.025) return;
      result.projected=[left,right];
    }
    return result;
  }
  // Work from geometry on the held, submitted frame. Nothing here draws,
  // reads a framebuffer or stores model vertices. The HUD uses the full
  // viewport, while the detail plate uses coordinates inside the real crop.
  function portrait(v,s,view,bodies,obstacles) {
    const [left,top,width,height]=s.crop;
    const point=world=>{
      const p=world.clone().project(view);
      return [(p.x*.5+.5-left)/width,(.5-p.y*.5-top)/height,p.z];
    };
    const inside=(a,pad)=>a && a[2]>-1 && a[2]<1 &&
      a[0]>=pad && a[0]<=1-pad && a[1]>=pad && a[1]<=1-pad;
    const bounds=()=>[1,1,0,0];
    const include=(b,p)=>{
      b[0]=Math.min(b[0],p[0]); b[1]=Math.min(b[1],p[1]);
      b[2]=Math.max(b[2],p[0]); b[3]=Math.max(b[3],p[1]);
    };
    const head=bounds(), pet=bounds();
    let headCount=0,headInside=0, petCount=0,petInside=0, hit, hand;
    const face=view.position.clone().set(0,0,0);
    const solids=new Set();
    for(const [mesh,{role,mark}] of bodies) {
      const hero=role==='hero';
      const bones=mesh.skeleton?.bones??[];
      const skin=mesh.geometry.attributes.skinIndex;
      const headId=hero ? bones.findIndex(b=>b.name==='head') : -1;
      const palm=hero && bones.find(b=>b.name==='hand_l');
      if (palm) hand=palm.position.clone().setFromMatrixPosition(palm.matrixWorld);
      if (mark?.point && role==='contact') hit=mark.point.clone().applyMatrix4(mesh.matrixWorld);
      solids.add(mesh);
      if (hero && (headId<0 || !skin)) continue;
      const temp=mesh.position.clone();
      const count=mesh.geometry.attributes.position.count;
      // Camera QA only. Measure the complete HD head, plus both edges and
      // the lower extent of the other live body, after skinning.
      for(let i=0;i<count;i++) {
        if (hero && skin.getX(i)!==headId) continue;
        const p=point(mesh.getVertexPosition(i,temp).applyMatrix4(mesh.matrixWorld));
        if (hero) {
          headCount++;include(head,p);face.add(temp);
          if (inside(p,.012)) headInside++;
        } else {
          petCount++;include(pet,p);
          if (inside(p,.012)) petInside++;
        }
      }
    }
    const report=v.framing={head,headCoverage:headCount ? headInside/headCount : 0};
    if (s.id!=='D06') {
      report.partner=pet;
      report.partnerCoverage=petCount ? petInside/petCount : 0;
      if (hit) report.contact=point(hit);
      if (hand) report.palm=point(hand);
      if (hand && hit) report.reach=hand.distanceTo(hit);
    }
    if (!(report.headCoverage>=.98 && head[1]>=.05 && head[3]-head[1]>(s.id==='D06'?.19:.045)))
      return 'head or hair outside crop';
    const origin=view.position.clone().setFromMatrixPosition(view.matrixWorld);
    function blocked(target,objects,clearance) {
      const direction=target.clone().sub(origin);
      const far=direction.length()-clearance;
      if (far<=view.near) return true;
      direction.normalize();
      const ray={origin,direction,intersectsSphere(sphere) {
        const delta=sphere.center.clone().sub(origin);
        const t=Math.max(0,Math.min(far,delta.dot(direction)));
        return delta.addScaledVector(direction,-t).lengthSq()<=sphere.radius**2;
      }};
      const intersections=[];
      for (const mesh of objects) {
        // Keep this limited to nearby solids, never the procedural land or
        // shader-positioned foliage. The actor test uses skinned surfaces.
        if (!mesh.isSkinnedMesh) {
          const bound=mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere;
          if (!bound || !ray.intersectsSphere(bound.clone().applyMatrix4(mesh.matrixWorld))) continue;
        }
        mesh.raycast({ray,near:view.near,far},intersections);
        if (intersections.some(i=>i.distance<=far)) return true;
      }
      return false;
    }
    report.foreground=blocked(face.multiplyScalar(1/headCount),obstacles,.12);
    if (report.foreground) return 'scenery between camera and face';
    if (s.id==='D06') return;
    if (!(report.partnerCoverage>.96 && pet[3]<=.95 && pet[3]-pet[1]>.12)) return 'partner outside crop';
    if (s.id!=='D08') return;
    if (!hit || !hand) return 'missing contact or palm';
    const {contact,palm}=report;
    if (!inside(contact,.1) || !inside(palm,.07) || !(report.reach<.32) ||
        contact[0]<.45 || contact[0]>.65 || contact[1]<.57 || contact[1]>.77)
      return 'contact outside crop or reach';
    // A full-body draw can pass while the chest hides the palm. Test the
    // eye-to-contact ray against the same deformed, visible bodies. The
    // short terminal interval belongs to the touching paw and fingers.
    report.blocked=blocked(hit,solids,.095) || blocked(hand,solids,.095);
    if (report.blocked) return 'contact hidden behind body';
    if (blocked(hit,obstacles,.06)) return 'scenery between camera and contact';
  }
  // HighCastle.glazedCupola is one segment on a district page in r170.
  // The page inherits the first part's name. Use the actual camera's
  // filtered byte offsets and the 24 authored elliptical bays instead.
  function cupolaSegment(mesh,g,material,stats) {
    stats.pages++;
    const key=material.customProgramCacheKey?.()??'';
    if (!key.startsWith('windward-cloister-v2')) return;
    stats.glaze++;
    const {position:p,aBrush:brush,tint,uv}=g.attributes;
    const bytes=g.index?.array?.BYTES_PER_ELEMENT;
    if (!p || !brush || !tint || !uv || ![2,4].includes(bytes) ||
        !mesh._multiDrawStarts || !mesh._multiDrawCounts || mesh._multiDrawInstances!=null) return;
    stats.indexBytes=bytes;
    stats.segments+=mesh._multiDrawCount;
    const close=(a,b)=>Math.abs(a-b)<.002;
    for(let slot=0;slot<mesh._multiDrawCount;slot++) {
      const count=mesh._multiDrawCounts[slot];
      if (count!==16128 && count!==8640) continue;
      stats.matchingSizes++;
      const offset=mesh._multiDrawStarts[slot], first=offset/bytes;
      if (!Number.isInteger(first) || first<0 || first+count>g.index.count) continue;
      const levels=count===16128?16:12, tiles=levels===16?5:3;
      const base=g.index.getX(first), stride=(tiles+5)*(levels+1);
      if (base+24*stride>p.count) continue;
      let matches=true;
      for(let bay=0;bay<24 && matches;bay++) {
        const root=base+bay*stride, top=root+levels*(tiles+1);
        const index=first+bay*count/24;
        const radius=i=>Math.hypot(p.getX(i),p.getZ(i)+24.75);
        matches=g.index.getX(index)===root && g.index.getX(index+1)===root+1 &&
          g.index.getX(index+2)===root+tiles+2 && brush.getX(root)===3 &&
          brush.getX(top+tiles+1)===2 && close(p.getY(root),52.2) && close(radius(root),18.9) &&
          close(p.getY(top),72.6) && close(radius(top),3.08);
      }
      if (matches) return {slot,count,offset,bytes};
    }
  }
  // The actual page has just drawn. Reuse its bound program, VAO, matrices
  // and depth attachment. Suppress all framebuffer writes. Keep the leading
  // zero counts so gl_DrawID addresses the same instance as the live page.
  function queryCupola(gl,part,stats) {
    const {slot,count,offset,bytes}=part;
    Object.assign(stats,{slot,indices:count,queried:false});
    if (gl.getQuery(gl.ANY_SAMPLES_PASSED,gl.CURRENT_QUERY) ||
        gl.getQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE,gl.CURRENT_QUERY)) {
      fault='Overlapping cupola query';return;
    }
    const program=gl.getParameter(gl.CURRENT_PROGRAM);
    const depth=gl.getParameter(gl.DEPTH_FUNC);
    const mask=gl.getParameter(gl.COLOR_WRITEMASK), write=gl.getParameter(gl.DEPTH_WRITEMASK);
    stats.depthFunc=depth;
    if (!program || !gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING) ||
        !gl.isEnabled(gl.DEPTH_TEST) || gl.isEnabled(gl.STENCIL_TEST) ||
        ![gl.LESS,gl.LEQUAL,gl.EQUAL].includes(depth) || !mask.some(Boolean)) {
      fault='Unusable cupola depth state';return;
    }
    const extension=gl.getExtension('WEBGL_multi_draw');
    const indexType=bytes===2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT;
    const location=extension?null:gl.getUniformLocation(program,'_gl_DrawID');
    if (!extension && location===null) {fault='Missing indexed draw selector';return;}
    const previous=extension?null:gl.getUniform(program,location);
    const q=gl.createQuery();
    if (!q) {fault='Cannot allocate cupola query';return;}
    let open=false,submitted=false;
    try {
      gl.colorMask(false,false,false,false);
      gl.depthMask(false);
      if (depth===gl.LESS && write) gl.depthFunc(gl.LEQUAL);
      if (!extension) gl.uniform1i(location,slot);
      gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      open=true;
      if (extension) {
        const counts=new Int32Array(slot+1),offsets=new Int32Array(slot+1);
        counts[slot]=count;offsets[slot]=offset;
        extension.multiDrawElementsWEBGL(gl.TRIANGLES,counts,0,indexType,offsets,0,slot+1);
      } else gl.drawElements(gl.TRIANGLES,count,indexType,offset);
      submitted=true;
    } finally {
      if (open) gl.endQuery(gl.ANY_SAMPLES_PASSED);
      if (!extension) gl.uniform1i(location,previous);
      if (depth===gl.LESS && write) gl.depthFunc(depth);
      gl.depthMask(write);
      gl.colorMask(...mask);
      if (!submitted) gl.deleteQuery(q);
    }
    stats.queried=true;
    stats.multiDraw=!!extension;
    pending.push({gl,q,role:'dome'});
  }
  function valid(v,p,s) {
    if (!v || !v.shadows || !p || !v.draws || query('.world__loading')) return 'world';
    // WorldPage counts actors in this camera, not rendered frames. Only
    // these authored vistas have no actor subject. Every one has a mandatory
    // main-camera visibility query in subjects(), including the night salute.
    const scenery=s.group==='world' && !s.hero && s.eye && s.look &&
      ['W01','W02','W03','W05','W06','W07','W09'].includes(s.id) && subjects(s).length>0;
    if (!Number.isInteger(p.active) || p.active<0 || (!scenery && p.active===0)) return 'visible actors';
    if (p.clock!==s.clock || (s.weather!=='regional' && p.weather!==s.weather) ||
        (s.clock==='night' && !(p.moonlight>.5))) return 'weather';
    if (s.eye) {
      const origin=s.relative ? [p.x,p.y,p.z] : [0,0,0];
      if (!(Math.hypot(...s.eye.map((x,i)=>x+origin[i]-v.eye[i]))<.35)) return 'camera placement';
    }
    if (s.hero && !v.models.hero) return 'traveller';
    if (s.action==='flight' && !(p.gliding && p.boosting && p.speed>19.8 && v.wake && v.twinWake)) return 'twin wakes';
    if (s.verticalKey==='Space' && !(p.climbing && p.flightPose?.verticalSpeed>0)) return 'climb';
    if (s.verticalKey==='Control' && !(p.flightPose?.dive>.3 && p.flightPose.height<4.5)) return 'dive';
    if (s.flightWindow) {
      const {minX,maxX,z,tolerance,maxHeight}=s.flightWindow;
      if (!(p.x>=minX && p.x<=maxX && Math.abs(p.z-z)<tolerance &&
            p.flightPose?.height<maxHeight)) return 'outside dune pass';
    }
    if (s.id==='D03' && p.flightPose?.phase!=='glide') return 'glide';
    if (s.action==='mount' && v.models.mount!=='foundation') return 'mounted companion';
    if (s.action==='partner') {
      const c=v.partner;
      if (!c || c.action!==s.gesture || c.id!==s.partnerId || !c.travellerVisible ||
          !c.companionVisible || v.models.companion!==s.partnerId || !v.models.hero ||
          !v.contactDraw || !Number.isFinite(c.phase) || c.phase<s.contact[0] ||
          c.phase>s.contact[1]) return 'contact window';
    }
    if (s.action==='lightning' && !v.lightning) return 'lightning';
    if (s.action==='fireworks' && !(v.fireworks>=8.18 && v.fireworks<=8.85)) return 'fireworks';
    if (s.action==='wild' && (!v.treasure || !v.wild || !v.models.wild ||
      v.models.wild!==v.wild.species)) return 'live wild focus and chest';
    if (s.action==='menu' && !v.touchControls) return 'touch controls and menu';
  }
  function subjects(s) {
    const roles=s.hero ? ['hero'] : [];
    if (s.action==='partner') roles.push('contact');
    if (s.action==='wild') roles.push('wild','treasure');
    if (s.action==='flight') roles.push('wake');
    if (s.action==='mount') roles.push('mount');
    if (s.action==='lightning' || s.action==='fireworks') roles.push(s.action);
    if (s.id==='W01' || s.id==='W02') roles.push('grass');
    if (['W01','W02','W06'].includes(s.id)) roles.push('grove');
    if (s.id==='W03') roles.push('dome');
    if (s.id==='W05') roles.push('rings');
    if (s.id==='W07') roles.push('water','surf');
    if (s.weather==='rain' || s.weather==='storm') roles.push('rain');
    if (s.weather==='snow') roles.push('snow');
    return roles;
  }
  function check(v,p) {
    reason=valid(v,p,shot);
    if (reason) {discard();return;}
    const required=subjects(shot);
    for (const role of required) {
      if (pending.some(item=>item.role===role)) continue;
      reason=role+' draw';
      discard();
      return;
    }
    if (shot.action!=='menu') {
      if (!active) {discard();reason='world frame callback';return;}
      held=active;
    }
    ready={...v,visibleActors:p.active,position:[p.x,p.y,p.z],heading:p.heading,speed:p.speed,boosting:p.boosting,
      gliding:p.gliding,flightPhase:p.flightPose?.phase,altitude:p.flightPose?.height,
      verticalSpeed:p.flightPose?.verticalSpeed,clock:p.clock,weather:p.weather,
      district:p.district,moonlight:p.moonlight,
      viewport:[win.innerWidth,win.innerHeight],dpr:win.devicePixelRatio,
      label:v.wild?.label,visible:{},held:!!held};
  }
  function poll() {
    if (fault) throw new Error(fault);
    if (!ready && shot?.action==='menu') {
      check({...win.__finalView,touchControls:mobileHud()},win.__worldPerf);
    }
    if (!ready) return;
    if (ready.frame!==win.__finalView.frame) throw new Error('World advanced during review');
    if (held && !deferred) return;
    for(let i=pending.length-1;i>=0;i--) {
      const {gl,q,role}=pending[i];
      if (gl.isContextLost()) throw new Error('Lost WebGL context');
      if (!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)) continue;
      if (gl.getQueryParameter(q,gl.QUERY_RESULT)) ready.visible[role]=true;
      gl.deleteQuery(q);
      pending.splice(i,1);
    }
    if (pending.length) return;
    // A hidden subject can be tried again before, never after, the shutter.
    const missed=subjects(shot).find(role=>!ready.visible[role]);
    if (missed) {
      reason=missed+' occluded';
      ready=undefined;
      release();
      return;
    }
    if (shot.id==='W06') {
      const {sunUv,rays,glow}=ready.display;
      if (!sunUv || !(sunUv[2]>.70) || !glow || !(rays?.[0]===480 && rays?.[1]===270) ||
          !shot.sunUv.every((x,i)=>Math.abs(sunUv[i]-x)<.025))
        throw new Error((reason='Sun or shafts outside target')+' '+JSON.stringify(ready.display));
    }
    if (inspect) {
      const problem=inspect(ready);
      inspect=undefined;
      if (problem) {reason=problem;throw new Error(problem+' '+JSON.stringify(ready.framing));}
    }
    if (shot.action==='wild' && !sameWild(ready.wild))
      throw new Error('Locked label changed before review');
    if (shot.action==='menu' && !mobileHud()) throw new Error('Touch layout changed before review');
    return ready;
  }
  win.__finalReview={
    arm(s) {
      reset();
      shot=s;
      armedAt=win.__finalView?.frame??0;
      reason='waiting for '+s.id;
    },
    poll,reset,touchStep,
    setSpeciesNames(entries) {speciesNames=entries;},
    status:()=>fault || reason || (ready ? 'pending visibility' : 'waiting for world'),
    diagnostics() {
      // Never return error strings from the browser, material IDs, resource
      // URLs, geometry buffers or shader sources. Only fixed keys and numbers.
      const v=ready??win.__finalView,p=win.__worldPerf;
      return {reason:fault || reason || (ready?'visibility pending':'world pending'),
        frames:(v?.frame??0)-armedAt,draws:v?.draws,features:v?.features,visible:v?.visible,
        active:p?.active,shadows:v?.shadows,cupola:v?.cupola,display:v?.display,buffer:v?.buffer,
        touch:touchReport,
        held:!!held,pending:pending.length,framing:v?.framing,contact:p?.partnerPhase,
        gliding:p?.gliding,boosting:p?.boosting,x:p?.x,z:p?.z,speed:p?.speed,
        altitude:p?.flightPose?.height,wake:v?.twinWake,lightning:v?.flash,stormDrive:v?.stormDrive};
    },
    unchanged:id=>ready?.frame===id && win.__finalView?.frame===id &&
      (shot.action!=='wild' || sameWild(ready.wild)) &&
      (shot.action==='menu' ? !!mobileHud() : !!held && !!deferred)
  };
  win.__THREE_DEVTOOLS__=new win.EventTarget();
  win.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r?.isWebGLRenderer) return;
    const render=r.render,direct=r.renderBufferDirect;
    let primary,camera,current,lastFrame=0,roles=[],spot,bodies,obstacles;
    r.render=function(scene,view) {
      const target=r.getRenderTarget();
      const world=target?.depthTexture && view.isPerspectiveCamera && target.texture.type===1016 &&
        target.width===r.domElement.width && target.height===r.domElement.height &&
        r.domElement.matches('.world__canvas canvas');
      if (!world) return render.apply(this,arguments);
      primary=target;
      camera=view;
      current={frame:++lastFrame,models:{},draws:0,wake:false,lightning:false,fireworks:null,
        treasure:false,features:{},display:{},buffer:[target.width,target.height,target.samples],shadows:r.shadowMap.enabled};
      roles=shot && !ready ? subjects(shot) : [];
      bodies=shot && !ready && ['D04','D06','D08'].includes(shot.id) ? new Map() : null;
      obstacles=bodies ? new Set() : null;
      if (shot?.action==='wild') current.wild=wildHud();
      spot=current.wild?.spot;
      try {
        const result=render.apply(this,arguments);
        current.eye=camera.position.toArray();
        current.quaternion=camera.quaternion.toArray();
        current.fov=camera.fov;
        current.at=win.performance.now();
        const p=win.__worldPerf;
        if (p?.partnerAction && p.partnerId) current.partner={id:p.partnerId,action:p.partnerAction,
          phase:p.partnerPhase,travellerVisible:p.travellerVisible,
          companionVisible:p.companionVisible,source:'partnerPhase'};
        win.__finalView=current;
        if (shot && !ready && shot.action!=='menu' && current.frame>armedAt) {
          check(current,p);
          if (ready && bodies) inspect=v=>portrait(v,shot,camera,bodies,obstacles);
        }
        return result;
      } finally {primary=undefined;}
    };
    r.renderBufferDirect=function(view,scene,geometry,material,mesh) {
      if (shot?.id==='W06' && current && !primary && !r.getRenderTarget() && material.uniforms?.tRays &&
          material.uniforms.uSunUv && material.uniforms.uSunCol && material.uniforms.uGlow) {
        const before=r.info.render.calls,result=direct.apply(this,arguments);
        if (r.info.render.calls>before) {
          const u=material.uniforms,rt=u.tRays.value?.image;
          Object.assign(current.display,{sunUv:u.uSunUv.value.toArray(),sunColor:u.uSunCol.value.toArray(),
            glow:u.uGlow.value,rays:[rt?.width,rt?.height]});
        }
        return result;
      }
      if (!primary || view!==camera || r.getRenderTarget()!==primary || material.colorWrite===false ||
          material.visible===false || material.opacity===0) return direct.apply(this,arguments);
      const model=mesh.userData?.hdEntity;
      let role,feature,mark;
      if (mesh.name==='flight-condensation') role='wake';
      if (mesh.isPoints && geometry.attributes?.spark && material.uniforms?.uClock) role='fireworks';
      let wildRoot=false;
      for(let node=mesh;node;node=node.parent) {
        const n=node.name;
        // Query the bright white plasma core itself. A visible violet halo
        // must not certify an occluded core or a dim tail on another draw.
        if(n==='offshore-discharge' || n==='storm-discharge') {
          const u=material.uniforms, color=u?.uColor?.value;
          if (color && Math.min(color.r,color.g,color.b)>.95 && u.uPower?.value>0 &&
              u.uOpacity?.value>=.4) role='lightning';
        }
        if(n==='weather-system' && geometry.attributes?.aOffset &&
           material.uniforms?.uOpacity?.value>.02 && material.uniforms.uHighland?.value>0) {
          if (geometry.attributes.aSpeed) role='rain';
          if (geometry.attributes.aMeta) role='snow';
        }
        if(n==='chart-harbor') role='treasure';
        if(!mesh.isBatchedMesh && mesh===node && n==='王城·绛霞穹顶') role='dome';
        if(n==='star-rings' && node.parent?.name==='sky-passage-windward') role='rings';
        // The same parent also owns sea mist, which is not a breaking wave.
        if(n==='storm-surf' && mesh.name==='storm-breaking-spray' &&
           material.uniforms?.uStormArc?.value?.w>0) role='surf';
        if(mesh===node && n==='continent-water') role='water';
        if(n==='painterly-grass') role='grass';
        if(n==='visible-grove' || n==='macro-groves') feature='grove';
        if(n==='continent-water') feature='water';
        if(n==='云冠王城') feature='castle';
        if(n==='macro-continent' && !feature) feature='terrain';
        if (!model || !mesh.isSkinnedMesh) continue;
        if (n==='adventurer_asset') role='hero';
        if (n==='model-companion') {
          mark=node.userData?.partnerContact;
          role=mesh.uuid && mark?.target===mesh.uuid ? 'contact' : 'companion';
        }
        if (n==='foundation-companion') role='mount';
        if (spot && n===spot) wildRoot=true;
        if (n==='野外伙伴' && wildRoot && model===current.wild?.species) role='wild';
      }
      if (!role && feature==='grove') role='grove';
      const sample=roles.includes(role) && pending.filter(x=>x.role===role).length<12;
      const gl=sample && r.getContext();
      let q;
      if (sample) {
        if (gl.getQuery(gl.ANY_SAMPLES_PASSED,gl.CURRENT_QUERY)) fault='Overlapping visibility query';
        else if (!(q=gl.createQuery())) fault='Cannot allocate visibility query';
        else gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      }
      const before=r.info.render.calls;
      let result;
      try {result=direct.apply(this,arguments);}
      finally {
        if (q) {
          gl.endQuery(gl.ANY_SAMPLES_PASSED);
          if(r.info.render.calls>before) pending.push({gl,q,role});
          else gl.deleteQuery(q);
        }
      }
      if (r.info.render.calls<=before) return result;
      current.draws++;
      if (shot?.id==='W03' && feature==='castle' && mesh.isBatchedMesh && roles.includes('dome')) {
        const stats=current.cupola??={pages:0,glaze:0,segments:0,matchingSizes:0};
        const part=cupolaSegment(mesh,geometry,material,stats);
        if (part && !stats.queried) queryCupola(r.getContext(),part,stats);
      }
      if (shot?.id==='W06' && material.uniforms?.uCloudDrift && material.uniforms.uLayers) {
        current.display.drift=material.uniforms.uCloudDrift.value.toArray();
        current.display.layers=material.uniforms.uLayers.value.toArray();
      }
      if (obstacles && !model && !feature && mesh.isMesh && !mesh.isSkinnedMesh &&
          !mesh.isBatchedMesh && !material.transparent && material.depthWrite!==false &&
          !geometry.isInstancedBufferGeometry && (!mesh.isInstancedMesh || mesh.count<=96) &&
          geometry.attributes?.position?.count<50000 && mesh.raycast)
        obstacles.add(mesh);
      if (bodies && ['hero','contact','companion','mount'].includes(role)) bodies.set(mesh,{role,mark});
      if (feature) current.features[feature]=(current.features[feature]??0)+1;
      if (role==='wake') {current.wake=true;current.twinWake=wake(geometry,mesh,view);}
      if (role==='fireworks') current.fireworks=material.uniforms.uClock.value%10.5;
      if (role==='surf') current.stormDrive=material.uniforms.uStormArc.value.w;
      if (role==='lightning') {
        const alpha=material.uniforms?.uOpacity?.value??0;
        current.flash=Math.max(current.flash??0,alpha);
        current.lightning=current.flash>=.4;
      }
      if (role==='rain' || role==='snow') current.features[role]=material.uniforms.uOpacity.value;
      if (role==='treasure') current.treasure=true;
      if (role==='contact') {current.contactDraw=true;current.models.companion=model;}
      if (['hero','companion','mount','wild'].includes(role)) current.models[role]=model;
      return result;
    };
  });
}
