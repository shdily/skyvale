// Node 24+. Use the production crowd and baked wardrobe, without a renderer or a server.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import {Bone, ShaderLib, Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id,src));

const {Settlements}=await load('render/Settlements');

const town = new Settlements(false);
const palettes = new Set(), shapes = new Set(), paints = new Set();
const soles = new Map();
const point = new Vector3(), other = new Vector3();

function checkPalette(model) {
  shapes.add(model.geometry);
  paints.add(model.material);
  const rig=model.skeleton;
  assert.equal(rig.bones.length,15);
  assert.equal(rig.boneTexture.image.width,8);
  assert.equal(rig.boneTexture.image.height,8);
  assert.equal(rig.boneTexture.image.data,rig.boneMatrices);
  rig.update();
  const palette=rig.boneMatrices.slice(240,248);
  assert.equal(palette[3],-1);
  assert.equal(palette[7],-1);
  palettes.add(palette.join(','));
  rig.dispose();
  rig.computeBoneTexture();
  rig.update();
  assert.deepEqual(rig.boneMatrices.slice(240,248),palette,'colours lost on re-entry');
}

function checkLayout(model,actor) {
  const shader={uniforms:{},vertexShader:ShaderLib.lambert.vertexShader,
    fragmentShader:ShaderLib.lambert.fragmentShader};
  model.material.onBeforeCompile(shader,{});
  assert.equal(shader.vertexShader.split('vec4 dye = texelFetch').length,2);
  assert.ok(shader.vertexShader.includes('#include <color_vertex>'));
  assert.ok(shader.vertexShader.includes('dye.a == -1.0'));
  // A future sixteenth joint occupies the padding. Even the first texture
  // upload, before the first update, must leave these matrix elements intact.
  const extra=new Bone();
  const rig=new model.skeleton.constructor([...model.skeleton.bones,extra]);
  rig.dress(actor.person);
  extra.position.set(2,3,4);
  extra.updateMatrixWorld(true);
  rig.update();
  const original=rig.boneMatrices.slice(240);
  rig.computeBoneTexture();
  assert.deepEqual(rig.boneMatrices.slice(240),original);
  rig.dispose();
}

function soleSamples(shape) {
  if(soles.has(shape))return soles.get(shape);
  const {position,skinIndex,skinWeight,uv}=shape.attributes;
  const indices=[];
  for(const joint of [11,14]) {
    let front=-Infinity,back=Infinity,toe=-1,heel=-1;
    for(let i=0;i<position.count;i++) {
      if(skinIndex.getX(i)!==joint || position.getY(i)>1e-5)continue;
      assert.equal(skinWeight.getX(i),1);
      if(position.getZ(i)>front){front=position.getZ(i);toe=i;}
      if(position.getZ(i)<back){back=position.getZ(i);heel=i;}
    }
    assert.ok(toe>=0 && heel>=0 && front>back);
    indices.push(toe,heel);
  }
  for(const finish of [-5,-3]) {
    let count=0;
    for(let i=0;i<uv.count;i++) if(uv.getX(i)===finish)count++;
    assert.ok(count>100,'missing cloth or trim finish');
  }
  soles.set(shape,indices);
  return indices;
}

// Sample the actual rigidly skinned heel and toe rather than inferring
// stance from the desired stride. Include delayed departures, half-turns,
// a player crossing the route and resuming an interrupted walk.
function replay(region,fps,yielding) {
  const {crowd,rigs}=region;
  const actors=crowd.people.filter(a=>a.person.errand);
  const probes=actors.map(a=>{
    const model=rigs[a.person.slot];
    const baton=[];
    if(a.person.trade==='watch') {
      const {position,skinIndex}=model.geometry.attributes;
      for(let i=0;i<position.count;i++)if(skinIndex.getX(i)===8 && position.getY(i)<.55)baton.push(i);
      assert.ok(baton.length>0);
    }
    return {a,model,baton,action:a.action,
      boots:soleSamples(model.geometry).map(id=>({id,planted:false,previous:new Vector3()})),
      arms:model.skeleton.bones.slice(5,9).map(joint=>({joint,last:joint.quaternion.clone()}))};
  });
  const player=new Vector3();
  let stops=0,holds=0,travel=0,passing=0,peakSlip=0,peakStep=0,groundError=0,armStep=0;
  const dt=1/fps;
  for(let frame=0;frame<(yielding?12:80)*fps;frame++){
    const t=frame*dt;
    if(yielding) {
      const first=actors[0];
      player.set(first.x+1.6*Math.sin(t),first.y,first.z+1.2*Math.cos(t));
    }
    crowd.update(player,dt,false);
    for(const entry of probes) {
      const {a,model,boots,arms}=entry;
      model.position.set(a.x,a.y,a.z);
      model.rotation.y=a.yaw;
      model.perform(a,crowd.time,false);
      model.updateMatrixWorld(true);
      if(entry.action==='walk' && a.action!=='walk')stops++;
      entry.action=a.action;
      if(a.action==='yield')passing++;
      const {bones}=model.skeleton;
      bones[11].getWorldPosition(point);
      bones[14].getWorldPosition(other);
      assert.ok(Math.hypot(point.x-other.x,point.z-other.z)>.18*model.scale.x,'ankles crossed');
      for(const tip of entry.baton) {
        model.getVertexPosition(tip,point).applyMatrix4(model.matrixWorld);
        assert.ok(point.y>=a.y-1e-5,'baton below ground');
      }
      let low=Infinity;
      for(const sole of boots){
        model.getVertexPosition(sole.id,point).applyMatrix4(model.matrixWorld);
        const height=point.y-a.y;
        low=Math.min(low,height);
        const planted=Math.abs(height)<1e-5;
        if(planted && sole.planted) {
          const slip=Math.hypot(point.x-sole.previous.x,point.z-sole.previous.z);
          peakSlip=Math.max(peakSlip,slip);
          if(a.action==='walk'||a.action==='yield')holds++;
        }
        if(height>.025)travel++;
        if(frame>0)peakStep=Math.max(peakStep,point.distanceTo(sole.previous));
        sole.previous.copy(point);
        sole.planted=planted;
      }
      groundError=Math.max(groundError,Math.abs(low));
      for(const {joint,last} of arms) {
        if(frame>0)armStep=Math.max(armStep,last.angleTo(joint.quaternion));
        last.copy(joint.quaternion);
      }
    }
  }
  assert.ok(holds>fps*4 && travel>fps*4 && stops>0);
  if(yielding)assert.ok(passing>fps);
  assert.ok(peakSlip<.001,'stance slip '+peakSlip);
  assert.ok(groundError<.0001,'foot height '+groundError);
  assert.ok(armStep*fps<4.1,'arm snapped '+armStep);
  return {city:region.site.id,fps,yielding,holds,stops,slipMm:peakSlip*1000,
    floorMm:groundError*1000,armDeg:armStep*180/Math.PI,swingMm:peakStep*1000};
}

try {
  for(const region of town.regions) {
    town.updatePeople(region,0);
    for(const model of region.rigs)checkPalette(model);
    checkLayout(region.rigs[0],region.crowd.people[0]);
    for(const fps of [30,60])console.log(replay(region,fps,false));
    console.log(replay(region,30,true));
  }
  assert.equal(palettes.size,62);
  assert.equal(shapes.size,6);
  assert.equal(paints.size,1);
  console.log('PASS',palettes.size,'colour pairs,',shapes.size,'shared cuts, one material');
} finally {town.dispose();}
