// Run in web/ with node --single-threaded scripts/qa/street-update-cost.mjs [previous-web-directory]
// Exercise the actual resident simulation and rigs. Only streetCrowd and streetFigures
// change between columns. Each side has its own published feet and guide identities.
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const local=new URL('../../src/',import.meta.url);
const src=[local,pathToFileURL(resolve('src')+'/'),pathToFileURL(resolve('web/src')+'/')]
  .find(root=>existsSync(new URL('world/render/Settlements.ts',root)));
assert.ok(src,'Run from a web source tree with the production residents');
const prior=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):null;
if(prior)assert.notEqual(local.href,prior.href);
const THREE=await import(new URL('../node_modules/three/build/three.module.js',src));
assert.equal(THREE.REVISION,'170');
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    if(/\/(citizens|cityGuide|streetFigures|streetCrowd)\.ts$/.test(url.pathname))url.search=new URL(context.parentURL).search;
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(url.endsWith('?url'))return {format:'module',shortCircuit:true,source:'export default ""'};
    if(url.endsWith('.json'))return {format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8')};
    if(!url.startsWith(src.href)||!new URL(url).pathname.endsWith('.ts'))return next(url,ctx);
    const file=/\/(streetCrowd|streetFigures)\.ts\?/.test(url)?
      new URL(url.slice(src.href.length),url.endsWith('?before')?prior:local):new URL(url);
    const source=stripTypeScriptTypes(readFileSync(file,'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  }
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const {prepareResidents}=await import('@/world/nodes/art/residentMesh');
await prepareResidents();
const feet=new THREE.Vector3();
const versions=[];
for(const version of prior?['before','after']:['after']){
  const {Settlements}=await import(new URL('world/render/Settlements.ts?'+version,src));
  const guide=await import(new URL('world/render/citizens.ts?'+version,src));
  const towns=new Settlements(false);
  versions.push({towns,guide});
}
function build({towns,guide},index) {
  const region=towns.regions[index], group=towns.locals(region);
  while(!group.step()){}
  const actors=region.crowd.people, models=group.people;
  return {group,actors,models,guide,site:region.site,
    tick(dt,reduced=false,speaker=-1){
      group.update(feet,dt,reduced,actors[speaker]?.person??null);
    }};
}
function sameFloat(a,b,what) {
  if(a.length!==b.length)assert.fail(what+' length');
  for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))assert.fail(what+' '+i+' '+a[i]+' != '+b[i]);
}
function sameNode(a,b) {
  assert.equal(a.visible,b.visible);
  sameFloat(a.matrix.elements,b.matrix.elements,'local');
  sameFloat(a.matrixWorld.elements,b.matrixWorld.elements,'world');
  assert.ok(a.rotation.equals(b.rotation)&&a.quaternion.equals(b.quaternion));
  assert.equal(a.children.length,b.children.length);
  if(a.morphTargetInfluences)sameFloat(a.morphTargetInfluences,b.morphTargetInfluences,'wing');
  for(let j=0;j<a.children.length;j++)sameNode(a.children[j],b.children[j]);
}
// Each 120-frame digest is the original K43 CPU output on Three r170.
// Pack numeric results little-endian, preserving signed zero. No GPU data,
// timing, object UUIDs, dynamic material IDs or OS-specific paths enter it.
const k43={
  'bell-market':{
    stats:{frames:900, bones:513000, speaking:494, targets:590, contacts:165,
      actions:{walk:7472, yield:19, work:24953, listen:579, chat:1177}},
    priorChanges:72793,
    checkpoints:[
      '5de5e5376fcbf04824018d462b923209a1d9f27f7e08930347d5c49974c9e3f5',
      '6e023aed5b75210e57aff9fe258530b162b0efe86f4c39b9f929acb68e27350c',
      '38625f669b1a86f813a7dce21f5c4f0850dded09e35c99365d95eda486e8dbed',
      'a42dc71123d20345cc17099b7f86850b6a9eba08f136f7607f824578f9974489',
      'cf00718a0216811f7c0d1a4d9d7ab08c0f3ef5319a10ac7263f1ac265d5a1fd4',
      'c6dd31179df4aeac4319ec3ccfee5284bbec0c8e696176c5a73053fd8399be80',
      'f63a3ca653bb90f5bc1c3bffdc14b06b83ce93aab70a69e1083ec68f8e706bb3',
      'faf43a7fc16ce81a6123acea4e55902981a826bd6dbad8f406c626b0046e62d2',
    ],
  },
  'cloud-crown':{
    stats:{frames:690, bones:248400, speaking:312, targets:375, contacts:212,
      actions:{walk:7913, yield:23, work:7679, listen:346, chat:599}},
    priorChanges:46015,
    checkpoints:[
      'dcfacdee85327d2c28d9f1a9e65adb9205ae1006db12159f42f9082fd8c97bbb',
      'f2be55c9f80fe2d04d0a6afa027b6b28d89755c1b154c9eb3c5e36fa3dea2fd0',
      'b77367e91db0bb625606a7c99b7d5d60096c60b1a945fb57a37033ae5a7214a2',
      'dc8809af4ef89c11db39deaaef04d568f4ebaea6c492f7185f011d59820010d6',
      'c4b713379bba8515072a21a3fbca502dc3aa2a3d1cc36558373a73da54a71658',
      '412425a0f543760ef448bd48f170b922b1cfeaab806fccb1527980327719ecbf',
    ],
  },
};
const actionNames=['walk','yield','work','listen','chat'];
const orders=['XYZ','XZY','YXZ','YZX','ZXY','ZYX'];
function replayDigest() {
  const data=Buffer.allocUnsafe(512*1024),digests=[];
  let at=0,frame=0,hash=createHash('sha256');
  function emit(value) {
    if(!Number.isFinite(value))assert.fail('non-finite component in frame '+frame);
    at=data.writeDoubleLE(value,at);
  }
  function array(row) {
    emit(row.length);
    for(let j=0;j<row.length;j++)emit(row[j]);
  }
  function position(v){emit(v.x);emit(v.y);emit(v.z);}
  function node(o) {
    emit(+o.visible);
    array(o.matrix.elements);array(o.matrixWorld.elements);
    position(o.rotation);emit(orders.indexOf(o.rotation.order));
    position(o.quaternion);emit(o.quaternion.w);
    if(o.morphTargetInfluences)array(o.morphTargetInfluences);else emit(0);
    emit(o.children.length);
    for(let i=0;i<o.children.length;i++)node(o.children[i]);
  }
  function close(){
    digests.push(hash.digest('hex'));
    hash=createHash('sha256');
  }
  return {
    record(side,dt,reduced,speaker,prompt,blocked){
      at=0;
      emit(++frame);emit(dt);emit(+reduced);emit(speaker);
      position(feet);emit(prompt?.slot??-1);emit(+blocked);
      for(let i=0;i<side.actors.length;i++){
        const u=side.actors[i];
        emit(u.person.slot);emit(actionNames.indexOf(u.action));
        position(u);emit(u.yaw);emit(u.stride);emit(u.phase);emit(u.blend);
        emit(u.goal);emit(u.direction);emit(u.hold);emit(u.wait);
        emit(u.offset);emit(u.side);emit(+u.addressed);emit(u.reply);
        emit(u.emphasis);emit(u.turn);emit(u.pitch);emit(u.birdCall);
        emit(+!!u.familiar);if(u.familiar)position(u.familiar);
        array(side.models[i].skeleton.boneMatrices);
      }
      node(side.group.group);
      hash.update(data.subarray(0,at));
      if(frame%120===0)close();
    },
    finish(){if(frame%120)close();return digests;},
  };
}
function verify(pair) {
  const a=pair.at(-1),b=prior?pair[0]:undefined;
  let bones=0,speaking=0,frames=0;
  const digest=replayDigest();
  const actions={walk:0,yield:0,work:0,listen:0,chat:0};
  let targets=0,contacts=0;
  const tick=(dt,reduced=false,speaker=-1)=>{
    for(const side of pair){
      side.tick(dt,reduced,speaker);
      side.group.group.updateMatrixWorld(true);
      for(const model of side.models)model.skeleton.update();
    }
    const prompt=a.guide.citizenAt(feet.x,feet.z);
    const blocked=a.guide.blocksWalkingCitizen(feet.x,feet.z,.46,feet.y);
    if(prompt)targets++;
    if(blocked)contacts++;
    if(b){
      assert.equal(prompt?.id,b.guide.citizenAt(feet.x,feet.z)?.id);
      assert.equal(blocked,b.guide.blocksWalkingCitizen(feet.x,feet.z,.46,feet.y));
      sameNode(a.group.group,b.group.group);
    }
    digest.record(a,dt,reduced,speaker,prompt,blocked);
    for(let i=0;i<a.actors.length;i++){
      const u=a.actors[i];
      if(b){
        const v=b.actors[i];
        for(const k in u)if(k!=='person'&&k!=='route'&&k!=='familiar')assert.equal(u[k],v[k],k);
        if(u.familiar)assert.deepEqual(u.familiar,v.familiar);
        sameFloat(a.models[i].skeleton.boneMatrices,b.models[i].skeleton.boneMatrices,'skin texture');
      }
      actions[u.action]++;
      if(u.addressed)speaking++;
      bones+=a.models[i].skeleton.bones.length;
    }
    frames++;
  };
  feet.copy(a.site);
  // Cover work gestures, conversations, alternating footsteps, courier calls,
  // reduced-motion cuts, large and zero deltas, and a return after absence.
  for(let i=0;i<a.actors.length;i++){
    const p=a.actors[i];
    feet.set(p.x+.61,p.y,p.z+.22);
    for(let j=0;j<12;j++)tick(.05,false,i);
    tick(0,false,i);tick(1/60,true,i);
    feet.z-=.26;tick(1/60);
  }
  for(let i=0;i<330;i++){
    if(i===120)feet.set(a.site.x-170,a.site.y,a.site.z+60);
    else feet.set(a.site.x+12*Math.sin(i*.07),a.site.y,a.site.z+19*Math.cos(i*.033));
    tick(i%5===0?.033:1/60);
  }
  const stats={frames,bones,speaking,targets,contacts,actions};
  const checkpoints=digest.finish();
  const id=a.site.id,expected=k43[id];
  assert.deepEqual(stats,expected.stats,id+' activity changed');
  assert.equal(checkpoints.length,expected.checkpoints.length);
  for(let i=0;i<checkpoints.length;i++)assert.equal(checkpoints[i],expected.checkpoints[i],
    id+' diverged from K43 in frames '+(i*120+1)+'–'+Math.min(frames,(i+1)*120));
  console.log(id,{...stats,verifiedBlocks:checkpoints.length});
}
const quantile=(rows,q)=>rows.slice().sort((a,b)=>a-b)[Math.floor(rows.length*q)];
function measure(pair){
  feet.copy(pair[0].site);
  const times=pair.map(()=>[]),bytes=pair.map(()=>[]),n=16;
  for(let round=-32;round<96;round++){
    for(let order=0;order<pair.length;order++){
      const k=pair.length===1?0:(round+order)&1,side=pair[k];
      const before=process.memoryUsage().heapUsed;
      const start=performance.now();
      for(let j=0;j<n;j++)side.tick(1/60);
      const elapsed=(performance.now()-start)*1000/n;
      const delta=(process.memoryUsage().heapUsed-before)/n;
      if(round>=0){times[k].push(elapsed);if(delta>0)bytes[k].push(delta);}
    }
  }
  if(prior)assert.ok(bytes.every(row=>row.length>64));
  const p=(sets,q=.5)=>sets.map(a=>+quantile(a,q).toFixed(1));
  console.log(pair[0].site.id,prior?'baseline/current':'current',{
    medianUs:p(times),p90Us:p(times,.9),medianHeapDeltaBytes:p(bytes),positiveBatches:bytes.map(v=>v.length)});
}
// Count costly Euler/quaternion synchronisations on these rigs only, after
// timing. The counters are independent of GC pauses and scheduler noise.
function countChanges(pair){
  const changes=pair.map(()=>0);
  let visible=0;
  for(const [column,side] of pair.entries()){
    for(const model of side.models)for(const joint of model.skeleton.bones){
      for(const rotation of [joint.rotation,joint.quaternion]){
        const change=rotation._onChangeCallback;
        rotation._onChange(function(){changes[column]++;change.call(this);});
      }
    }
  }
  for(let j=0;j<120;j++){
    for(const side of pair){
      side.tick(1/60);
      side.group.group.updateMatrixWorld(true);
    }
    for(const model of pair.at(-1).models)if(model.visible)visible++;
    if(prior)sameNode(pair[0].group.group,pair[1].group.group);
  }
  if(prior)assert.ok(changes[1]<changes[0]&&changes[1]>0);
  // Each live pose publishes at least its head and chest. Across the same
  // 120 frames, retain a quarter fewer callbacks than K43 (measured 27–28%).
  const reference=k43[pair[0].site.id].priorChanges;
  const min=2*visible,max=Math.floor(reference*.75),actual=changes.at(-1);
  assert.ok(min>0&&actual>=min&&actual<=max,'joint synchronisations '+actual+' outside '+min+'..'+max);
  console.log('120 frames, joint synchronisations',{reference,actual,min,max});
}
for(let i=0;i<2;i++){
  const pair=versions.map(v=>build(v,i));
  if(prior)assert.notEqual(pair[0].actors[0].person,pair[1].actors[0].person);
  verify(pair);
  measure(pair);
  countChanges(pair);
  for(const x of pair)x.group.detach();
}
