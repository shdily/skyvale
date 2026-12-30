// Injected into a disposable context before the production bundle loads. Observe the
// normal colour pass and query depth-tested draws. Never copy the framebuffer.
export function installPartnerProbe() {
  const bus = window.__THREE_DEVTOOLS__ = new EventTarget();
  const state = bus.partners = { frames: 0, errors: [], active: null };
  const error = value => { if (state.errors.length < 16) state.errors.push(value); };
  state.watch = target => {
    state.active = { ...target, frames: [], colors: [], pending: 0, ended: false, misses: 0 };
  };
  const below = (mesh, root) => {
    for (let n=mesh; n; n=n.parent) {
      if (!n.visible) return false;
      if (n===root) return true;
    }
    return false;
  };
  const joint = (root, name) => {
    let match;
    root.traverseVisible(n=>{ if (!match && n.name===name) match=n; });
    return match;
  };
  const world = n => n.position.clone().setFromMatrixPosition(n.matrixWorld);
  const vec = v => v.toArray().map(x=>+x.toFixed(5));
  function geometrySample(mesh, material, hd) {
    const geometry=mesh.geometry;
    const shape=[geometry.attributes.position.count,geometry.index?.count??0];
    if (hd) {
      const diffuse=material.uniforms?.diffuse?.value;
      if (diffuse?.isColor) return {shape, values:vec(diffuse)};
    } else {
      const c=geometry.attributes.color;
      if (!c) return;
      const values=[];
      for(let i=0; i<c.count; i+=Math.max(1,Math.ceil(c.count/24))) {
        values.push(c.getX(i),c.getY(i),c.getZ(i));
      }
      return {shape,values};
    }
  }
  // CPU geometry is evaluated on the exact submitted mesh and animation pose.
  // Cache topology only. Never retain skinned positions between rendered frames.
  const gloveCache=new WeakMap(), patchCache=new WeakMap();
  const touches=a=>['pet','feed','highFive'].includes(a);
  const apex=f=>f.phase>=.28 && f.phase<=.71;
  const countOf=g=>g.index?.count??g.attributes.position.count;
  const indexOf=(g,i)=>g.index?g.index.getX(i):i;
  function faces(mesh,keep) {
    const g=mesh.geometry, list=[];
    for (let i=0;i+2<countOf(g);i+=3) {
      const a=indexOf(g,i),b=indexOf(g,i+1),c=indexOf(g,i+2);
      if (keep(a,b,c)) list.push(i);
    }
    return list;
  }
  function glove(mesh,hd) {
    if (gloveCache.has(mesh)) return gloveCache.get(mesh);
    const g=mesh.geometry, {skinIndex,skinWeight,position}=g.attributes;
    let offsets=[];
    if (hd) {
      const ix=mesh.skeleton.bones.findIndex(b=>b.name==='hand_l' && b.parent?.name==='forearm_l');
      const bone=mesh.skeleton.bones[ix], socket=bone?.getObjectByName('socket_offhand');
      if (bone && socket && skinIndex && skinWeight) {
        const toHand=mesh.skeleton.boneInverses[ix].clone().multiply(mesh.bindMatrix);
        const radius=bone.position.length()*.38;
        const eligible=new Uint8Array(position.count),v=bone.position.clone();
        for (let i=0;i<position.count;i++) {
          if (skinIndex.getX(i)!==ix || skinWeight.getX(i)<.76) continue;
          if (v.fromBufferAttribute(position,i).applyMatrix4(toHand).distanceTo(socket.position)<radius) eligible[i]=1;
        }
        offsets=faces(mesh,(a,b,c)=>eligible[a] && eligible[b] && eligible[c]);
      }
    } else if (mesh.parent?.name==='hand_r' && mesh.name!=='trail_sabre') {
      offsets=faces(mesh,()=>true);
    }
    gloveCache.set(mesh,offsets);
    return offsets;
  }
  function patch(mesh,mark,record,hd) {
    const g=mesh.geometry;
    if (record.uid) {
      const t=mark.triangle;
      if (!Number.isInteger(t) || t%3 || t<0 || t+2>=countOf(g)) return;
      return {part:'wild-face',offsets:[t]};
    }
    const v=mark.vertex, five=record.action==='highFive';
    if (!Number.isInteger(v) || v<0 || v>=g.attributes.position.count) return;
    let part;
    if (hd) {
      const {skinIndex,skinWeight}=g.attributes;
      part=mesh.skeleton.bones[skinIndex?.getX(v)]?.name;
      if (!(skinWeight?.getX(v)>.72) ||
          !(five?['paw_fl','wing_tip_l','fin_tip_l']:['head']).includes(part)) return;
    } else {
      part=five && mesh.parent?.name==='starter-right-wing'?mesh.parent.name:mesh.name;
      if (!(five?['starter-right-wing','familiar-right-wing']:['starter-mask','familiar-mask']).includes(part)) return;
    }
    let cache=patchCache.get(mesh);
    if (!cache) patchCache.set(mesh,cache=new Map());
    if (!cache.has(v)) cache.set(v,faces(mesh,(a,b,c)=>a===v || b===v || c===v));
    return {part,offsets:cache.get(v)};
  }
  function worldFaces(draw) {
    const {mesh,offsets,start,limit}=draw, g=mesh.geometry, points=new Map(),list=[];
    const v=i=>{
      const k=indexOf(g,i);
      if (!points.has(k)) points.set(k,mesh.getVertexPosition(k,mesh.position.clone()).applyMatrix4(mesh.matrixWorld));
      return points.get(k);
    };
    const u=mesh.position.clone(),w=u.clone();
    for (const i of offsets) if (i>=start && i+2<limit) {
      const a=v(i),b=v(i+1),c=v(i+2);
      if (u.subVectors(b,a).cross(w.subVectors(c,a)).lengthSq()>1e-20) list.push([a,b,c]);
    }
    return list;
  }
  function triangleMath(vector) {
    const v=()=>vector.clone();
    const u=v(),w=v(),r=v(),n=v(),d=v(),tmp=v(),crossing=v();
    const clip=t=>Math.max(0,Math.min(1,t));
    // Squared closest distance of finite edges (including degenerate points).
    function edges(a,b,c,e) {
      u.subVectors(b,a); w.subVectors(e,c); r.subVectors(a,c);
      const aa=u.dot(u),bb=u.dot(w),cc=w.dot(w),dd=u.dot(r),ee=w.dot(r);
      const det=aa*cc-bb*bb;
      let s=det>1e-22?clip((bb*ee-cc*dd)/det):0;
      const t=cc?clip((ee+bb*s)/cc):0;
      if (aa) s=clip((bb*t-dd)/aa);
      return r.addScaledVector(u,s).addScaledVector(w,-t).lengthSq();
    }
    function inside(p,[a,b,c]) {
      d.subVectors(p,a);
      if (tmp.subVectors(b,a).cross(d).dot(n)<-1e-18) return false;
      d.subVectors(p,b);
      if (tmp.subVectors(c,b).cross(d).dot(n)<-1e-18) return false;
      d.subVectors(p,c);
      return tmp.subVectors(a,c).cross(d).dot(n)>=-1e-18;
    }
    function normal([a,b,c]) { n.subVectors(b,a).cross(w.subVectors(c,a)).normalize(); }
    function point(p,tri) {
      normal(tri);
      const [a,b,c]=tri;
      if (inside(p,tri)) return r.subVectors(p,a).dot(n)**2;
      return Math.min(edges(p,p,a,b),edges(p,p,b,c),edges(p,p,c,a));
    }
    function across(a,b) {
      normal(b);
      let best=Infinity;
      for (let i=0;i<3;i++) {
        const p=a[i],q=a[(i+1)%3],s=r.subVectors(p,b[0]).dot(n),t=r.subVectors(q,b[0]).dot(n);
        if (inside(p,b)) best=Math.min(best,s*s);
        if (s*t<0 && inside(crossing.lerpVectors(p,q,s/(s-t)),b)) return 0;
      }
      return best;
    }
    function distance(a,b) {
      let best=Math.min(across(a,b),across(b,a));
      for (let i=0;i<3 && best>0;i++) for (let j=0;j<3;j++)
        best=Math.min(best,edges(a[i],a[(i+1)%3],b[j],b[(j+1)%3]));
      return best;
    }
    return {point,distance};
  }
  function contact({frame,actor,pet,camera,mark,targets,gloves,hd,record}) {
    if (!mark?.point || !targets.length || !gloves.length) return;
    const inv=actor.matrixWorld.clone().invert();
    const onScreen=p=>{
      const eye=p.clone().applyMatrix4(camera.matrixWorldInverse);
      if (eye.z>=-camera.near || eye.z<=-camera.far) return false;
      const ndc=eye.applyMatrix4(camera.projectionMatrix);
      return Math.max(Math.abs(ndc.x),Math.abs(ndc.y),Math.abs(ndc.z))<1;
    };
    const math=triangleMath(pet.position);
    for (const target of targets) {
      const {mesh,part}=target;
      const surface=worldFaces(target);
      if (!surface.length) continue;
      const published=mesh.position.clone().copy(mark.point).applyMatrix4(mesh.matrixWorld);
      // A visitor can meet the hand anywhere on its submitted skinned face.
      // Check the animated triangle, including its edges, to one micrometre.
      if (record.uid && !(math.point(published,surface[0])<1e-12)) continue;
      const point=record.uid ? published :
        mesh.getVertexPosition(mark.vertex,mesh.position.clone()).applyMatrix4(mesh.matrixWorld);
      const local=point.clone().applyMatrix4(inv);
      if (!(point.distanceTo(published)<.0001 && local.x>.03 && onScreen(point))) continue;
      if (record.uid && !(point.clone().applyMatrix4(pet.matrixWorld.clone().invert()).z>0)) continue;
      for (const hand of gloves) {
        const palm=worldFaces(hand);
        let gap=Infinity,aim=Infinity;
        for (const face of palm) {
          const pointGap=math.point(point,face);
          if (pointGap>.06**2 || !face.some(onScreen)) continue;
          aim=Math.min(aim,pointGap);
          for (const patch of surface) gap=Math.min(gap,math.distance(face,patch));
        }
        if (!Number.isFinite(gap) || !Number.isFinite(aim)) continue;
        const result={part,hand:hd?'hand_l':'hand_r',palmFaces:palm.length,targetFaces:surface.length,
          mark:vec(local),gap:+Math.sqrt(gap).toFixed(6),aim:+Math.sqrt(aim).toFixed(6),
          targetDraw:target.hit,handDraw:hand.hit};
        if (!frame.contact || frame.contact.aim>result.aim) frame.contact=result;
      }
    }
  }
  function measure(main) {
    const {actor,avatar,pet,record,frame,bodies,hd}=main;
    const inv=actor.matrixWorld.clone().invert();
    const local=n=>world(n).applyMatrix4(inv);
    const left=(hd && joint(avatar,'socket_offhand')) || joint(avatar,'hand_l');
    const right=joint(avatar,hd?'socket_weapon':'hand_r');
    const hips=joint(avatar,'hips');
    if (!left || !right || !hips) return;
    frame.hands=[...vec(local(left)),...vec(local(right))];
    frame.hips=vec(local(hips));
    frame.pet=vec(local(pet));
    frame.turn=vec(pet.quaternion);
    // The common parent can itself be scaled. Measure the partner's three
    // axes relative to that parent, independently of its pose and rotation.
    const basis=inv.clone().multiply(pet.matrixWorld).elements;
    frame.axes=[0,4,8].map(i=>Math.hypot(basis[i],basis[i+1],basis[i+2]));
    frame.scale=pet.scale.y;
    if (record.id==='foundation' && ['ride','rest','flight'].includes(record.action)) {
      const saddle=joint(pet,hd?'hd-attachment-socket_saddle':'starter-saddle');
      const seat=hd ? joint(avatar,'hd-attachment-socket_seat') : hips;
      if (saddle && seat) {
        const top=saddle.position.clone().set(0,hd?0:1,0).applyMatrix4(saddle.matrixWorld);
        frame.seat=vec(world(seat).sub(top));
        if (record.action==='flight') {
          const limb=joint(pet,hd?'head':'starter-left-wing');
          if (limb) frame.mount=[...vec(top.applyMatrix4(inv)),...vec(local(limb)),...vec(limb.quaternion)];
        }
      }
    }
    if (frame.phase<.28 || frame.phase>.72 || !['pet','feed','highFive'].includes(record.action)) return;
    if (apex(frame)) contact(main);
    // Keep the previous wrist-to-sampled-body diagnostic for historical reports.
    // The grade below uses the animated target and the correct glove instead.
    const hands=[world(left),world(right)];
    const point=hands[0].clone();
    let gap=Infinity;
    for (const mesh of bodies) {
      const count=mesh.geometry.attributes.position.count;
      const stride=Math.max(1,Math.ceil(count/384));
      for (let i=0; i<count; i+=stride) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
        gap=Math.min(gap,point.distanceToSquared(hands[0]),point.distanceToSquared(hands[1]));
      }
    }
    if (Number.isFinite(gap)) frame.gap=+Math.sqrt(gap).toFixed(5);
  }
  bus.addEventListener('observe',({detail:r})=>{
    if (!r?.isWebGLRenderer) return;
    const render=r.render, direct=r.renderBufferDirect;
    let gl, main;
    const queries=[];
    function drain() {
      for (let i=queries.length-1;i>=0;i--) {
        const {q,frame,side,record,hit}=queries[i];
        if (!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)) continue;
        if (gl.getQueryParameter(q,gl.QUERY_RESULT)) {
          frame[side].passed++;
          if (hit) hit.passed=true;
        }
        gl.deleteQuery(q);
        record.pending--;
        queries.splice(i,1);
      }
    }
    function init() {
      gl=r.getContext();
      state.gpu=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
      state.gl=gl.getParameter(gl.VERSION);
      r.domElement.addEventListener('webglcontextlost',()=>error('WebGL context lost'));
      const getError=gl.getError.bind(gl);
      gl.getError=()=>{
        const result=getError();
        if (result!==gl.NO_ERROR) error('WebGL '+result+' at frame '+state.frames);
        return result;
      };
      state.flush=()=>{ drain(); gl.getError(); if(gl.isContextLost()) error('context lost'); };
    }
    function sample(scene, camera, rt) {
      const p=window.__worldPerf, record=state.active;
      if (!p || !record || record.ended || record.frames.length>=360) return;
      const staticPose=['ride','rest'].includes(record.action);
      // Flight is a continuous mounted state. Follow the first 18 metres of
      // actual horizontal travel, including takeoff, independent of FPS.
      const flight=record.action==='flight';
      if (flight ? !p.gliding || p.landing || p.partnerAbility!=='flight' : !staticPose && p.partnerAction!==record.action) {
        if (record.frames.length) record.ended=true;
        return;
      }
      if (staticPose && (p.partnerAction || p.partnerId || p.partnerAbility)) return;
      const actor=scene.getObjectByName('player-adventurer');
      const avatar=actor?.getObjectByName('adventurer_asset');
      const pet=actor?.getObjectByName(record.uid?'visiting-partner':
        record.id==='foundation'?'foundation-companion':'model-companion');
      if (!actor || !avatar || !pet || !below(avatar,scene) || !below(pet,scene)) {
        if (touches(record.action) && p.partnerPhase>=.28 && p.partnerPhase<=.71) record.lost=true;
        record.misses++;
        return;
      }
      const hd=record.tier==='hd-only';
      const frame={
        index:state.frames, phase:staticPose?0:p.partnerPhase, id:p.partnerId,
        ability:p.partnerAbility, uid:p.partnerUid, shiny:p.partnerShiny,
        gliding:p.gliding, landing:p.landing, visible:!!(p.travellerVisible && p.companionVisible),
        siblings:avatar!==pet && avatar.parent===actor && pet.parent===actor,
        visitor:!!actor.getObjectByName('visiting-partner')?.visible,
        avatar:{draws:0,passed:0}, partner:{draws:0,passed:0},
      };
      if (flight) {
        record.start ??= [p.x,p.z];
        frame.distance=Math.hypot(p.x-record.start[0],p.z-record.start[1]);
        if (frame.distance>=18) record.ended=true;
      }
      record.frames.push(frame);
      const mark=touches(record.action) && apex(frame)?pet.userData.partnerContact:undefined;
      return {record,frame,actor,avatar,pet,camera,rt,hd,bodies:new Set(),mark,targets:[],gloves:[]};
    }
    r.renderBufferDirect=function(camera,scene,geometry,material,mesh,group) {
      if (!main || camera!==main.camera || main.rt!==r.getRenderTarget() ||
          !mesh.isMesh || !geometry.attributes.position || geometry.attributes.position.count<12 ||
          !material.visible || material.colorWrite===false || material.opacity===0)
        return direct.apply(this,arguments);
      const {record,frame,avatar,pet,hd}=main;
      const isPet=below(mesh,pet);
      if (!isPet && !below(mesh,avatar)) return direct.apply(this,arguments);
      const side=isPet?'partner':'avatar';
      const expected=isPet?record.id:avatar.userData.appearance;
      const entity=mesh.userData.hdEntity;
      const marked=isPet && mesh.uuid===main.mark?.target;
      // An HD traveller can invite a wild species absent from the validated
      // pack. Keep the traveller and all catalogued visitors on the HD path.
      const field=hd && isPet && !!record.uid && !!record.fieldName;
      if (hd && !field) {
        if (!expected || !mesh.isSkinnedMesh || !mesh.skeleton?.bones?.length ||
            entity!==expected || !below(mesh,(isPet?pet:avatar).getObjectByName('hd-'+expected)))
          return direct.apply(this,arguments);
      } else {
        // Public wild animals also use a skeleton. Their weights and vertex colours
        // are local attributes. Only packed HD meshes have the hdEntity marker.
        const wildMesh=isPet && !!record.uid;
        if (entity || !!mesh.isSkinnedMesh!==wildMesh || geometry.type==='PlaneGeometry' ||
            (wildMesh && (!mesh.skeleton?.bones.length || !geometry.attributes.color)))
          return direct.apply(this,arguments);
        if (field && (mesh.name!==record.fieldName || !geometry.attributes.skinIndex ||
            !geometry.attributes.skinWeight)) return direct.apply(this,arguments);
        if (isPet && !marked && !record.uid && record.id!=='foundation' &&
            mesh.name!=='familiar-body' && mesh.parent?.name!=='familiar-head') return direct.apply(this,arguments);
        if (isPet && !marked && record.id==='foundation' && (mesh.name==='starter-contact' || material.transparent))
          return direct.apply(this,arguments);
        if (!isPet && !/^(head|chest|hips|upper_arm_|forearm_|upper_leg_|shin_|hand_|ankle_)/.test(mesh.parent?.name))
          return direct.apply(this,arguments);
      }
      const tally=frame[side], before=r.info.render.calls;
      const region=!main.mark ? null : marked ? patch(mesh,main.mark,record,hd) :
        !isPet ? {offsets:glove(mesh,hd)} : null;
      const hit=region?.offsets.length?{passed:false}:undefined;
      const q=hit || (tally.draws<4 && record.pending<48) ? gl.createQuery() : null;
      if (q) gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      let result;
      try { result=direct.apply(this,arguments); }
      finally { if(q) gl.endQuery(gl.ANY_SAMPLES_PASSED); }
      if (r.info.render.calls>before) {
        tally.draws++;
        tally.entity=entity??null;
        tally.skinned=!!mesh.isSkinnedMesh;
        if (field) tally.fieldName=mesh.name;
        if (isPet) {
          main.bodies.add(mesh);
          if (!hd && mesh.name==='familiar-body' && !record.body) {
            const v=geometry.attributes.position;
            record.body=[v.count,geometry.index?.count, v.getX(0),v.getY(0),v.getZ(0),
              v.getX(v.count-1),v.getY(v.count-1),v.getZ(v.count-1)].join(',');
          }
          if (record.uid && frame.phase>=.28 && frame.phase<=.72 && record.colors.length<16) {
            const data=geometrySample(mesh,material,hd && !field);
            if (data && !record.colors.some(c=>c.shape.join()===data.shape.join() &&
                c.values.join()===data.values.join())) record.colors.push(data);
          }
        }
        if (hit) {
          const range=geometry.drawRange;
          const start=Math.max(range.start,group?.start??0);
          const limit=Math.min(range.start+range.count,group ? group.start+group.count : Infinity);
          (isPet?main.targets:main.gloves).push({...region,mesh,hit,start,limit});
        }
        if (q) { record.pending++; queries.push({q,frame,side,record,hit}); }
      } else if (q) gl.deleteQuery(q);
      return result;
    };
    r.render=function(scene,camera) {
      const rt=r.getRenderTarget();
      if (!camera.isPerspectiveCamera || !rt?.depthTexture || rt.texture.type!==1016 ||
          !r.domElement.matches('.world__canvas canvas') ||
          rt.width!==r.domElement.width || rt.height!==r.domElement.height)
        return render.apply(this,arguments);
      if (!gl) init();
      state.frames++;
      drain();
      main=sample(scene,camera,rt);
      try {
        const result=render.apply(this,arguments);
        if (main) measure(main);
        return result;
      } finally { main=null; }
    };
  });
}

// Shared with the CPU replay below. Event names, labels, and visible flags
// alone cannot satisfy any model, motion, or contact condition.
export function reviewCue(record) {
  const {id,uid,tier,action,frames,shiny}=record;
  const check=(condition,why)=>{ if (!condition) throw Error([id,uid,action,why].filter(Boolean).join(' ')); };
  const hd=tier==='hd-only', still=action==='ride' || action==='rest';
  const field=hd && !!uid && !!record.fieldName;
  const pair=frames.filter(f=>f.avatar.passed>0 && f.partner.passed>0);
  check(record.ended && !record.pending,'unfinished draw queries');
  check(pair.length>=2,'no simultaneous visible pair');
  check(pair.every(f=>f.avatar.draws>0 && f.partner.draws>0 && f.siblings && f.visible &&
    f.visitor===!!uid && f.avatar.skinned===hd && f.partner.skinned===(hd || !!uid) &&
    (hd ? f.avatar.entity && (field ? !f.partner.entity && f.partner.fieldName===record.fieldName :
      f.partner.entity===id) : !f.avatar.entity && !f.partner.entity)),
    'wrong tier or ownership');
  check(pair.every(f=>f.hands?.length===6 && f.pet?.length===3 &&
    [...f.hands,...f.pet,...f.turn].every(Number.isFinite)),'incomplete rig');
  check(pair.every(f=>f.id===(still?null:id) && f.uid===(uid??null) && f.shiny===!!shiny),'wrong actor identity');
  const sample=pair.at(-1);
  check(Number.isFinite(sample.scale) && sample.scale>0 && pair.every(f=>
    f.scale===sample.scale && f.axes?.length===3 &&
    f.axes.every(axis=>Math.abs(axis-sample.scale)<1e-6)),'companion resized during action');
  const result={id,uid,action,body:record.body,shiny:!!shiny,tier,scale:sample.scale,frames:frames.length,simultaneous:pair.length,
    hero:sample.avatar.entity??'adventurer_asset',partner:sample.partner.entity??sample.partner.fieldName??(uid?'visiting-partner':
      id==='foundation'?'foundation-companion':'model-companion'),
    draws:['avatar','partner'].map(side=>frames.reduce((n,f)=>n+f[side].draws,0)),
    passed:['avatar','partner'].map(side=>frames.reduce((n,f)=>n+f[side].passed,0))};
  const radius=f=>Math.hypot(f.pet[0],f.pet[2]);
  if (still) {
    const settled=pair.slice(-3);
    check(settled.every(f=>!f.gliding && !f.landing && !f.ability && !f.visitor),'stale action after exit');
    result.radius=radius(sample);
    if (action==='ride') {
      check(settled.every(f=>f.seat?.length===3 && Math.abs(f.seat[1])<.22 &&
        Math.hypot(f.seat[0],f.seat[2])<.32 && radius(f)<.38 &&
        (!hd || Math.hypot(...f.seat)<.001)),'saddle misalignment');
      result.seatOffset=sample.seat;
    } else {
      check(settled.every(f=>radius(f)>.42 && (id!=='foundation' ||
        (f.seat?.length===3 && Math.hypot(...f.seat)>.65))),'companion did not resume following');
    }
    return result;
  }
  const range=key=>Math.max(...pair.map(f=>Math.hypot(...f[key].map((x,i)=>x-pair[0][key][i]))));
  result.handTravel=+range('hands').toFixed(4);
  result.partnerTravel=+range('pet').toFixed(4);
  result.partnerTurn=+range('turn').toFixed(4);
  check(result.handTravel>.032,'traveller pose frozen '+result.handTravel);
  if (action==='flight') {
    check(pair.length>=6 && pair[0].distance<3 && pair.at(-1).distance>=16 &&
      frames.at(-1).distance>=18 && !record.misses,'incomplete mounted flight');
    check(frames.every(f=>f.gliding && !f.landing && f.ability==='flight' &&
      f.siblings && f.id===id && f.seat?.length===3 && Math.abs(f.seat[1])<.22 &&
      Math.hypot(f.seat[0],f.seat[2])<.32 && radius(f)<.38 &&
      (!hd || Math.hypot(...f.seat)<.001)),'unseated in flight');
    check(pair.every(f=>f.mount?.length===10 && f.mount.every(Number.isFinite)),'missing mount motion');
    result.mountMotion=+range('mount').toFixed(4);
    result.distance=+frames.at(-1).distance.toFixed(2);
    result.maxSeatGap=+Math.max(...frames.map(f=>Math.hypot(...f.seat))).toFixed(5);
    check(result.mountMotion>.035,'frozen flying mount');
    return result;
  }
  const apex=pair.filter(f=>f.phase>=.28 && f.phase<=.72);
  const phase=pair.map(f=>f.phase);
  check(apex.length>0 && phase[0]<.43 && phase.at(-1)>.60 &&
    phase.every((p,i)=>Number.isFinite(p) && p>=0 && p<=1 && (!i || p>=phase[i-1])),'missing action phases');
  result.phase=[phase[0],phase.at(-1)];
  check(result.partnerTravel>.035 || result.partnerTurn>.025,'partner pose frozen');
  if (['pet','feed','highFive'].includes(action)) {
    const gaps=apex.map(f=>f.gap).filter(Number.isFinite).sort((a,b)=>a-b);
    result.closest=gaps[0];
    result.median=gaps[Math.floor(gaps.length/2)];
    // Historical diagnostics only. A full-size fox can place its snout at the
    // palm with its root over one metre away. Verify the actual motion surface.
    result.rootRadius=apex.map(radius).sort((a,b)=>a-b)[Math.floor(apex.length/2)];
    const hold=frames.filter(f=>f.phase>=.28 && f.phase<=.71);
    check(!record.lost && hold.length>=2 && hold.at(-1).phase-hold[0].phase>=.1 &&
      hold.every(f=>f.contact && f.siblings && f.visible && f.id===id && f.uid===(uid??null) &&
        f.shiny===!!shiny && f.contact.hand===(hd?'hand_l':'hand_r') && f.contact.mark[0]>.03),
      'missing visible animated target or correct hand');
    const drawn=hold.filter(f=>f.contact.handDraw.passed && f.contact.targetDraw.passed);
    check(drawn.length>=2 && drawn.at(-1).phase-drawn[0].phase>=.1,'contact draw did not pass depth test');
    const mm=value=>+(value*1000).toFixed(3);
    const distances=hold.map(f=>f.contact.gap).sort((a,b)=>a-b);
    const c=result.contact={samples:hold.length,visible:drawn.length,hand:hold[0].contact.hand,
      part:hold[0].contact.part,palmFaces:hold[0].contact.palmFaces,targetFaces:hold[0].contact.targetFaces,
      minMm:mm(distances[0]),medianMm:mm(distances[Math.floor(distances.length/2)]),
      maxMm:mm(distances.at(-1)),aimMaxMm:mm(Math.max(...hold.map(f=>f.contact.aim)))};
    check(c.minMm>=0 && c.medianMm<=15 && c.maxMm<=22 && c.aimMaxMm<=25,
      'palm missed target '+JSON.stringify(c));
  }
  if (['assist','guard'].includes(action)) check(apex.some(f=>f.ability===action),'missing ability');
  return result;
}

export function verifyShiny(normal,rare) {
  if (normal.id!==rare.id || normal.tier!==rare.tier || !normal.uid || !rare.uid ||
      normal.uid===rare.uid || normal.shiny || !rare.shiny) throw Error('Not two distinct wild individuals');
  if (normal.fieldName!==rare.fieldName) throw Error('Inconsistent visitor rigs');
  const hd=normal.tier==='hd-only' && !normal.fieldName;
  for (const base of normal.colors) {
    const expected=[];
    for (let i=0;i<base.values.length;i+=3) {
      const [r,g,b]=base.values.slice(i,i+3);
      if (hd) expected.push(1.44*r,.74*g,1.12*b);
      else expected.push(.78*b+.22*r,.84*r+.16*g,.8*g+.2*b);
    }
    const delta=Math.max(...expected.map((value,i)=>Math.abs(value-base.values[i])));
    if (!(delta>.002)) continue;
    const match=rare.colors.some(c=>c.shape.join()===base.shape.join() && c.values.length===expected.length &&
      expected.every((v,i)=>Math.abs(v-c.values[i])<(hd ? .0001 : .5/255+1e-6)));
    if (match) return {source:hd?'diffuse':'vertexColor',vertices:base.shape[0],delta:+delta.toFixed(5)};
  }
  throw Error('No shiny paint change on the submitted body geometry');
}
