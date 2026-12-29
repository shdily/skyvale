// node --single-threaded scripts/qa/partner-call.mjs [--pack <pack directory>]
// CPU only. Use the shore simulation's actors, real GLBs, two LODs and skinning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { CALL_SECONDS, PartnerCall } from '../../src/world/render/partnerCall.ts';

// shore-partner is a standalone script. Expose its setup only, leaving the
// shore scenarios and every production module untouched.
const simulator = new URL('./shore-partner.mjs',import.meta.url);
const fixture = registerHooks({
  load(url,context,next) {
    if(url!==simulator.href) return next(url,context);
    const shore=readFileSync(simulator,'utf8');
    const boundary=shore.indexOf('const report =');
    const ready=shore.indexOf('scene.add(owner)');
    assert(ready>=0 && boundary>ready,'shore simulator setup changed');
    return {format:'module',shortCircuit:true,source:shore.slice(0,boundary)+
      'export { roster, bank, values, actors, FoundationCompanion, ModelCompanion, owner, scene, camera, detach, hooks };'};
  },
});
const { roster, bank, values, actors, FoundationCompanion, ModelCompanion, owner, scene, camera, detach, hooks } =
  await import(simulator).finally(()=>fixture.deregister());

const report={oss:0,hd:0,lod0:0,lod1:0,actions:0,frames:0,pauses:0,clears:0,disposed:0,
  minSurfaceGap:Infinity,contactFrames:0,contactChecks:0,floorSamples:0,maxFloorSamples:0,
  maxVertices:[0,0],maxIndices:[0,0],scatter:[0,0],skinSamples:0,maxSkinDisplacement:0,
  minClearance:Infinity,minRibbonClearance:Infinity,maxSkinError:0,maxArcError:0,maxHeightError:0,maxPauseError:0};
const {clamp}=THREE.MathUtils;
const p=new THREE.Vector3(),q=new THREE.Vector3(),expected=new THREE.Vector3();
const near=(a,b,label)=>assert(Math.abs(a-b)<1e-5,label+' '+a+' vs '+b);
const meshOf=fx=>fx.group.getObjectByName('wind-seed');
function empty(fx) {
  const m=meshOf(fx);
  assert(!m.visible && m.geometry.drawRange.count===0,'stale geometry after interruption');
}

// Capture only the indices requested by begin(). Recreate each point from
// the base mesh + bone transforms independently of SkinnedMesh.getVertexPosition.
function sample(fx,actor) {
  const root=actor.group, hits=[], undo=[];
  root.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const read=mesh.getVertexPosition;
    mesh.getVertexPosition=function(i,out) {hits.push([this,i]);return read.call(this,i,out);};
    undo.push(()=>{mesh.getVertexPosition=read;});
  });
  try { assert(fx.begin(actor)); } finally {for(const restore of undo) restore();}
  assert.equal(hits.length,288,'exactly one bounded silhouette pass');
  assert.equal(fx.samples.length,hits.length);
  const visible=new Set();
  root.traverseVisible(m=>visible.add(m));
  let high=-Infinity,low=Infinity,skinned=0;
  for(const [i,[m,j]] of hits.entries()) {
    assert(visible.has(m) && !/shadow|contact/.test(m.name),'non-body sample');
    THREE.Mesh.prototype.getVertexPosition.call(m,j,p);
    if(m.isSkinnedMesh) {
      q.copy(p);
      m.applyBoneTransform(j,p);
      report.maxSkinDisplacement=Math.max(report.maxSkinDisplacement,q.distanceTo(p));
      report.skinSamples++;
      skinned++;
    }
    p.applyMatrix4(m.matrixWorld);
    const err=q.copy(fx.samples[i]).applyMatrix4(root.matrixWorld).distanceTo(p);
    report.maxSkinError=Math.max(report.maxSkinError,err);
    assert(err<1e-5,'sample does not follow actual vertex');
    low=Math.min(low,p.y); high=Math.max(high,p.y);
  }
  if(actor.hd) assert(skinned>0,'HD sample skipped the live skeleton');
  assert(high>low);
  near(fx.center.y,(low+high)*.5,'silhouette midpoint');
  return (low+high)*.5-root.matrixWorld.elements[13];
}

function checkFrame(fx,call,time,release,land,reduced,world,actor) {
  const m=meshOf(fx),g=m.geometry;
  const ribbon=time>release-.23 && time<land+.13;
  const tail=ribbon && (time-release)/(land-release)>.001;
  const burst=call ? time>.88 && time<1.89 : time>.32 && time<1.43;
  // One three-column strip per ribbon. A sparkle is a fan of four triangles.
  const strips=burst ? (reduced?1:3) : 0;
  const dust=burst ? (reduced?72:288) : 0;
  const seeds=(ribbon?3:0)+(tail?(reduced?3:15):0);
  const fans=seeds+dust+Number(burst);
  const vertices=strips*43*3+Number(tail)*25*3+fans*5;
  const n=(strips*42+Number(tail)*24+fans)*12;
  assert.equal(g.drawRange.start,0);
  assert.equal(g.drawRange.count,n,'incorrect draw range at '+time);
  assert.equal(m.visible,n>0);
  if(!n) return;
  const {position:v,color:c}=g.attributes,idx=g.index;
  const mode=Number(reduced);
  report.maxVertices[mode]=Math.max(report.maxVertices[mode],vertices);
  report.maxIndices[mode]=Math.max(report.maxIndices[mode],n);
  for(const a of [v,c,idx]) {
    const count=a===idx?n:vertices*a.itemSize;
    assert.equal(a.usage,THREE.DynamicDrawUsage);
    assert(count<=a.array.length && a.updateRanges.length===1);
    const range=a.updateRanges[0];
    assert(range.start===0 && range.count===count,'invalid upload span');
    if(count<a.array.length) assert.equal(a.array[count],a===idx?65535:NaN,'writes beyond upload span');
  }
  let maxIndex=-1;
  for(let i=0;i<n;i++) maxIndex=Math.max(maxIndex,idx.array[i]);
  assert.equal(maxIndex,vertices-1,'out-of-bounds or truncated fan');
  const sphere=g.boundingSphere;
  assert(Number.isFinite(sphere.radius) && sphere.radius>0);
  for(let i=0;i<vertices;i++) {
    p.fromBufferAttribute(v,i);
    assert(p.distanceTo(sphere.center)<=sphere.radius+1e-5,'non-finite or culled position');
    const alpha=c.getW(i);
    assert(Number.isFinite(c.getX(i)+c.getY(i)+c.getZ(i)) && alpha>=0 && alpha<=1,'invalid HDR sample');
  }
  if(ribbon) {
    const tip=Number(tail)*75+seeds*5-5;
    p.fromBufferAttribute(v,tip);
    if(time>=release && time<=land) assert(c.getW(tip)>.99,'invisible launch seed');
    near(p.distanceTo(fx.focus),0,'seed diverged from focus');
  }
  if(!burst) return;
  const first=vertices-5*(dust+1);
  // Keep the optional no-surface path measurable on the original gentle bank.
  for(let i=first-strips*43*3+1;i<first;i+=3) {
    if(c.getW(i)<=0) continue;
    p.fromBufferAttribute(v,i);
    report.minRibbonClearance=Math.min(report.minRibbonClearance,p.y-world.sampleVisualGround(p.x,p.z));
  }
  let lit=0;
  for(let i=0;i<dust;i++) {
    const center=first+5*i;
    p.fromBufferAttribute(v,center);
    if(c.getW(center)>0) {
      const clearance=p.y-world.sampleVisualGround(p.x,p.z);
      report.minClearance=Math.min(report.minClearance,clearance);
      assert(clearance>=-1e-5,'visible particle below ground by '+(-clearance));
      report.scatter[mode]++;
      lit++;
    }
    // At this instant sample zero has fully arrived and has no curl or lift yet.
    if(call && time===1.178 && i===0) {
      q.copy(fx.samples[0]).applyMatrix4(actor.group.matrixWorld);
      near(p.distanceTo(q),0,'rendered sample missed skin');
    }
  }
  if(call?time===1.178:time===.8) assert.equal(lit,dust,'missing silhouette particles');
}

// Run the effect against a lake bank and a flight of steps. Test real
// triangles: even a transparent tip can pull the alpha=.05 edge underground.
function terrainContact(fx,actor,reduced,base,hand,ground) {
  const root=actor.group;
  root.position.copy(base);
  root.visible=true;
  const origin=root.getWorldPosition(new THREE.Vector3());
  const floor=ground.sampleVisualGround(origin.x,origin.z);
  const g=meshOf(fx).geometry,{position:v,color:c}=g.attributes;
  const indices=g.index.array;
  const scale=root.scale.clone();
  for(const action of ['recall','call']) {
    let calls=0;
    const bank=action==='recall';
    const terrain=(x,z)=>bank ? floor+.74*(z-origin.z)+.08*(x-origin.x)
      : floor+.18*Math.floor(((x-origin.x)*.6+(z-origin.z)*.8+.17)/.44);
    const water=floor-.26;
    const surface={sampleVisualGround(x,z){calls++;return terrain(x,z);},waterHeight:()=>water};
    const check=(x,y,z)=>{
      const gap=y-Math.max(terrain(x,z),water);
      report.minSurfaceGap=Math.min(report.minSurfaceGap,gap);
      report.contactChecks++;
      assert(gap>=-1e-5,'visible geometry under '+(bank?'bank':'steps')+' by '+(-gap));
    };
    root.position.copy(base);
    assert(fx.begin(actor,surface));
    const target=fx.center.clone();
    hand.copy(origin).add(p.set(-1.8,1.3,-.85));
    for(let frame=1;frame<=7;frame++) {
      const start=calls, t=frame/30;
      fx.update(action,t,actor,hand,camera,reduced);
      const warm=calls;
      assert(warm-start<=96,'terrain work concentrated in the first gesture frame');
      fx.update(action,t,actor,hand,camera,reduced);
      assert.equal(calls,warm,'paused gesture should not prefetch');
    }
    const times=bank ? [.36,.51,.64,.78,.89,1,1.11,1.15,1.22,1.31,1.4,1.66,1.85]
      : [.34,.46,.68,.85,.94,1.04,1.11,1.19,1.29,1.37,1.48,1.61,1.76,1.86];
    for(const t of times) {
      root.position.set(base.x+.11*t,base.y,base.z-.18*t);
      const before=calls;
      fx.update(action,t,actor,hand,camera,reduced);
      report.contactFrames++;
      report.maxFloorSamples=Math.max(report.maxFloorSamples,calls-before);
      assert(root.scale.equals(scale) && root.visible);
      root.getWorldPosition(q);
      q.sub(origin).add(target);
      near(q.distanceTo(fx.center),0,'stale centre over terrain');
      const n=g.drawRange.count;
      assert(n>0);
      for(let i=0;i<n;i+=3) {
        const a=indices[i],b=indices[i+1],d=indices[i+2];
        if(c.getW(a)+c.getW(b)+c.getW(d)>.15) {
          check((v.getX(a)+v.getX(b)+v.getX(d))/3,
            (v.getY(a)+v.getY(b)+v.getY(d))/3,(v.getZ(a)+v.getZ(b)+v.getZ(d))/3);
        }
        for(let k=0;k<3;k++) {
          const j=indices[i+k], next=indices[i+(k+1)%3];
          const alpha=c.getW(j), other=c.getW(next);
          if(alpha>.05) check(v.getX(j),v.getY(j),v.getZ(j));
          if((alpha>.05)!==(other>.05)) {
            p.fromBufferAttribute(v,j).lerp(q.fromBufferAttribute(v,next),(.05-alpha)/(other-alpha));
            check(p.x,p.y,p.z);
          }
        }
      }
      if(t===1.11) {
        const saved=calls;
        fx.update(action,t,actor,hand,camera,reduced);
        assert.equal(calls,saved,'paused frames must reuse the ground patch');
      }
    }
    report.floorSamples+=calls;
    fx.clear();
    empty(fx);
  }
  root.position.copy(base);
}

function freeze(fx,redraw) {
  const g=meshOf(fx).geometry;
  const focus=fx.focus.clone();
  const buffers=[g.attributes.position,g.attributes.color,g.index];
  const snapshot=buffers.map(a=>a.array.slice(0,a.updateRanges[0].count));
  redraw();
  for(const [i,a] of buffers.entries()) assert.deepEqual(a.array.subarray(0,a.updateRanges[0].count),snapshot[i]);
  report.maxPauseError=Math.max(report.maxPauseError,focus.distanceTo(fx.focus));
  assert(focus.equals(fx.focus),'paused focus moved');
  report.pauses++;
}

async function exercise([id,spec],index,hd,reduced) {
  const mount=id==='foundation';
  const actor=mount ? new FoundationCompanion(reduced) : new ModelCompanion();
  owner.position.set(23-index,1.74+index*.15,-15+index*.4);
  owner.rotation.y=.71+index*.68+(reduced?-1.31:0);
  owner.add(actor.group);
  camera.position.copy(owner.position).add(new THREE.Vector3(0,2,reduced?58:5));
  camera.lookAt(owner.position);
  camera.updateMatrixWorld();
  if(mount) actor.setQuality(reduced?2:0);
  else actor.setSpecies({id,...spec},reduced?2:0);
  await actors.waitForHdActors();
  assert.equal(!!actor.hd,hd);
  // Move along a contour of the same bank slope as the shore simulation.
  const sx=Math.sin(owner.rotation.y),sz=Math.cos(owner.rotation.y);
  const world={sampleVisualGround:(x,z)=>owner.position.y+.021*((x-owner.position.x)*sz-(z-owner.position.z)*sx)};
  actor.hd?.setGroundSampler(world.sampleVisualGround);
  const pose=dt=>mount ? actor.update(dt,true,false,false,0,reduced,world) :
    actor.update(dt,false,reduced,reduced,undefined,0,world);
  pose(0);
  for(let i=0;i<7;i++) pose(1/30);

  if(hd) {
    const lod=actor.hd.root.children.find(o=>o.visible && o.name.startsWith('qa-level-'));
    assert.equal(lod?.name,reduced?'qa-level-1':'qa-level-0');
    report[reduced?'lod1':'lod0']++;
  }
  report[hd?'hd':'oss']++;
  const fx=new PartnerCall();
  scene.add(fx.group);
  const mesh=meshOf(fx),g=mesh.geometry;
  const {position:v,color:c}=g.attributes,idx=g.index;
  assert.equal(fx.group.children.length,1);
  assert(mesh.material.transparent && !mesh.material.depthWrite && mesh.material.forceSinglePass);
  assert(v.count<=3072 && c.count<=3072 && idx.count<=12288 && idx.array instanceof Uint16Array);
  empty(fx);
  const root=actor.group,base=root.position.clone(),body={...actor.body};
  const transforms=[];
  root.traverse(node=>transforms.push([node,node.scale.clone(),node.position.clone(),node.quaternion.clone(),node.visible]));
  const hand=new THREE.Vector3(),start=new THREE.Vector3(),end=new THREE.Vector3();
  function unchanged(z,visible) {
    for(const [node,scale,pos,rotation,shown] of transforms) {
      assert(node.scale.equals(scale) && node.quaternion.equals(rotation),'VFX changed pose');
      assert(node.visible===(node===root?visible:shown),'VFX changed visibility');
      assert(node===root ? node.position.equals(p.copy(pos).setZ(z)) : node.position.equals(pos),'VFX moved actor');
    }
    const error=Math.abs(actor.body.height-body.height);
    report.maxHeightError=Math.max(report.maxHeightError,error);
    assert.equal(error,0);
  }
  for(const action of ['recall','call']) {
    const call=action==='call',release=call ? .46 : 1.15,land=call?1.04:1.85,finish=CALL_SECONDS[action];
    root.position.copy(base);
    root.visible=true;
    const mid=sample(fx,actor);
    unchanged(base.z,true);
    empty(fx);
    const fps=reduced?24:30;
    const middle=(release+land)*.5;
    const times=new Set([0,release-.12,release,middle,land,.8,1.178,finish]);
    for(let frame=1;frame<finish*fps;frame++) times.add(frame/fps);
    for(const t of [...times].sort((a,b)=>a-b)) {
      // Continue moving both endpoints after release. The launched end alone
      // must stay latched, also while the caller hides the companion.
      const z=base.z+.21*t,visible=call?t>=1.04:t<1.15;
      root.position.z=z;
      root.visible=visible;
      owner.localToWorld(hand.set(.24+.25*t,1.34+.15*Math.sin(5*t),.43-.15*t));
      root.getWorldPosition(end).y+=mid;
      const center=end.clone();
      if(t<=release) start.copy(call?hand:center);
      if(!call) end.copy(hand);
      const redraw=()=>fx.update(action,t,actor,hand,camera,reduced);
      v.array.fill(NaN); c.array.fill(NaN); idx.array.fill(65535);
      redraw();
      assert(mesh.geometry===g && g.attributes.position===v && g.attributes.color===c && g.index===idx);
      near(fx.center.distanceTo(center),0,'moving center');
      if(t>release-.23 && t<land+.13) {
        const u=clamp((t-release)/(land-release),0,1);
        const lift=(reduced ? .12 : .27)*clamp(start.distanceTo(end),1.55,3.6);
        expected.lerpVectors(start,end,u).y+=4*lift*u*(1-u);
        const err=expected.distanceTo(fx.focus);
        report.maxArcError=Math.max(report.maxArcError,err);
        assert(err<1e-5,'gesture release or arc drift at '+t);
      }
      checkFrame(fx,call,t,release,land,reduced,world,actor);
      if(t===middle || t===release-.12 || t===1.178) freeze(fx,redraw);
      unchanged(z,visible);
      report.frames++;
    }
    empty(fx);
    assert.deepEqual(actor.body,body);
    report.actions++;
    fx.clear();
    hand.x+=.63;
    fx.update(action,release-.12,actor,hand,camera,reduced);
    near(fx.focus.distanceTo(call?hand:fx.center),0,'origin survived cancellation');
    fx.update(action,middle,actor,hand,camera,reduced);
    assert(mesh.visible);
    fx.clear(); fx.clear();
    empty(fx);
    report.clears++;
  }
  terrainContact(fx,actor,reduced,base,hand,world);
  const emptyActor={group:new THREE.Group(),body};
  assert(!fx.begin(emptyActor));
  empty(fx);
  assert(fx.begin(actor));
  fx.update('recall',.8,actor,hand,camera,reduced);
  assert(mesh.visible,'expected active disposal');
  let geometry=0,material=0;
  g.addEventListener('dispose',()=>geometry++);
  mesh.material.addEventListener('dispose',()=>material++);
  fx.dispose();
  assert(!fx.group.parent && !fx.group.children.length && !mesh.visible && g.drawRange.count===0);
  assert.equal(geometry,1); assert.equal(material,1);
  report.disposed++;
  actor.dispose();
  owner.remove(actor.group);
}
try {
  assert.deepEqual(CALL_SECONDS,{call:2.4,recall:2.18});
  if(bank.size || values.pack) assert(bank.size>=12,'incomplete HD companion roster');
  for(const hd of [false,true]) {
    globalThis.enableHd=hd;
    for(const [index,entry] of roster.entries()) {
      if(hd&&!bank.has(entry[0])) continue;
      for(const reduced of [false,true]) await exercise(entry,index,hd,reduced);
    }
  }
  assert.equal(report.oss,roster.length*2);
  assert.equal(report.hd,bank.size*2);
  if(report.hd) {
    assert(report.lod0 && report.lod1 && report.maxSkinDisplacement>.001);
    assert(report.skinSamples>=report.hd*2);
  }
  assert.deepEqual(report.maxVertices,[1997,599]);
  assert.deepEqual(report.maxIndices,[5484,1740]);
  assert(report.scatter[0]>report.scatter[1] && report.scatter[1]>0);
  assert.equal(report.pauses,report.actions*3);
  assert.equal(report.clears,report.actions);
  assert.equal(report.disposed,report.oss+report.hd);
  assert.equal(report.contactFrames,27*report.disposed);
  assert(report.minSurfaceGap>=-1e-5 && report.maxFloorSamples<256);
  assert(report.floorSamples>0 && report.floorSamples<report.contactFrames*80);
  console.log(JSON.stringify({pass:true,...report}));
} finally {
  detach();
  actors.disposeHdPool();
  hooks.deregister();
  delete globalThis.enableHd;
  delete globalThis.shoreBank;
}
