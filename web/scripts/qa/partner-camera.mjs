// Run from web/ with node --single-threaded scripts/qa/partner-camera.mjs.
// Project production camera shots, OSS geometry and dynamic effects without a renderer.
// --hd-pier runs the animated HD pier pair without materials or images.
// --hd-menu covers the idle tray, action handoff, close and cancellation.
// --details includes every case. --local-camera reads the shot and route from
// the script's own worktree, keeping the rest of the production scene at cwd.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const localCamera=process.argv.includes('--local-camera')
  ? new URL('../../src/world/render/partnerCamera.ts',import.meta.url) : null;
const root = pathToFileURL(resolve('src') + sep);
const report={ok:false,runs:0,frames:0,cancellations:0,sites:{post:[-22,86,0],beach:[-22,86,0],inlet:[-124,62,0],bank:[-96,-46,Math.PI/2]},errors:[]};
const rows=[],{sites}=report;
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="oss",getHdModel=()=>undefined,getHdModels=()=>[]',
  'world/render/painterly/globalAir.ts':'export function patchPainterlyAir(){}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null} export function createBrushedBronzeMaterial(){} export function createWeatheredStoneMaterial(){}',
  'scene3d/shared/studioKit.ts': 'export function makeSeededRandom(){throw Error("Unexpected world build")} export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){throw Error("Unexpected save")}',
};

// A single pair of production rigs is enough to exercise a low, grounded
// muzzle and the tall travelling silhouette. Discard material references
// before parsing to avoid any image decode or renderer dependency.
const hdMenu=process.argv.includes('--hd-menu');
const hdPier=hdMenu||process.argv.includes('--hd-pier');
if(hdPier){
  const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
  const {MeshoptDecoder}=await import('three/examples/jsm/libs/meshopt_decoder.module.js');
  const {createHash}=await import('node:crypto');
  const pack=resolve('private-assets/hd-pack'),models=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8')).models;
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser=>({name:'camera-geometry',beforeRoot(){
    for(const mesh of parser.json.meshes)for(const primitive of mesh.primitives)delete primitive.material;
  }}));
  globalThis.cameraBank=new Map();
  for(const id of hdMenu?['moss','rowan','foundation']:['moss','rowan']){
    const model=models.find(m=>m.entityId===id),levels=[];
    for(const file of [model.lod0,model.lod1]){
      const path=resolve(pack,file.url);
      assert(path.startsWith(pack+sep));
      const data=readFileSync(path);
      assert.equal(data.byteLength,file.bytes);
      assert.equal(createHash('sha256').update(data).digest('hex'),file.sha256);
      levels.push(await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),''));
    }
    globalThis.cameraBank.set(id,{model,levels,ready:Promise.resolve()});
  }
  fixtures['world/nodes/assetRegistry.ts']=
    "export const ASSET_TIER='overlay',getHdModel=id=>globalThis.cameraBank.get(id)?.model,getHdModels=()=>[]";
  fixtures['world/nodes/hdAssets.ts']=`
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.cameraBank.get(model.entityId);}
      release(){}
      dispose(){}
    }`;
  fixtures['world/nodes/hdPainterlyBridge.ts']=`
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){
      const m=new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));
      m.name='hd-contact';
      return m;
    }`;
}
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) id = new URL(id,ctx.parentURL).href;
    if (!id.startsWith(root.href)) return next(id,ctx);
    if (!/\.(ts|json)(\?|$)/.test(id)) id += '.ts';
    return { url:id, format:'module', importAttributes:{}, shortCircuit:true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(root.href)) return next(url,ctx);
    const key = url.slice(root.href.length);
    let source = fixtures[key];
    if (!source) {
      const file=localCamera && key==='world/nodes/shorePartner.ts'?new URL('../nodes/shorePartner.ts',localCamera)
        : localCamera && key==='world/render/partnerScene.ts'?new URL('partnerScene.ts',localCamera)
        : localCamera && key==='world/render/partnerCamera.ts' ? localCamera : new URL(url);
      const text=readFileSync(file,'utf8');
      source = /\.json(\?|$)/.test(key)
        ? 'const data='+text+';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(text,{ mode:'transform' });
    }
    return { format:'module',source,shortCircuit:true };
  },
});
globalThis.window = new EventTarget();
window.innerHeight = 900;
const load = name => import(new URL('world/'+name+'.ts',root));


async function run() {
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  await prepareTraveller('rowan');
  const { PlayerAdventurer } = await load('nodes/PlayerAdventurer');
  const { FoundationCompanion } = await load('nodes/FoundationCompanion');
  const { ModelCompanion } = await load('nodes/ModelCompanion');
  const { GroundTravelController,waterSurfaceAt:waterHeight } = await load('render/GroundTravelController');
  const { sampleContinentHeight } = await load('render/macroTerrain');
  const { companionById } = await load('rpg/modelCompanions');
  const { SHORE_TIMING }=await load('nodes/shorePartner');
  const { CALL_SECONDS }=await load('render/partnerCall');
  const {PartnerScene}=await load('render/partnerScene');
  const actors=hdPier ? await load('nodes/hdActors') : undefined;
  const landing=hdPier ? await load('render/lakeLanding') : undefined;
  if(landing)sites.pier=[landing.LAKE_LANDING.stop.x,landing.LAKE_LANDING.stop.z,0];

  const p=new THREE.Vector3(),vp=new THREE.Matrix4(),m=new THREE.Matrix4();
  const player=new THREE.Vector3(),center=new THREE.Vector3(),chest=new THREE.Vector3(),eyes=new THREE.Vector3();
  const effectPoint=new THREE.Vector3();
  const round=n=>Math.round(n*1e5)/1e5;
  const candidates=[];
  // Bake only the posed positions. Ordinary geometry and the actual
  // camera matrices are shared with the regular framing and ray tests.
  const posed = new Map();
  function poseMesh(node) {
    if (!node.isSkinnedMesh) return node;
    const src=node.geometry;
    const dst=new THREE.BufferGeometry().setIndex(src.index);
    dst.setAttribute('position',src.attributes.position.clone());
    const mesh=new THREE.Mesh(dst,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    mesh.matrixWorld=node.matrixWorld;
    mesh.name=node.name;
    posed.set(node,mesh);
    return mesh;
  }
  function updatePose() {
    for(const [node,mesh] of posed){
      const g=mesh.geometry,pos=g.attributes.position;
      for(let i=0;i<pos.count;i++){
        node.getVertexPosition(i,p);
        pos.setXYZ(i,p.x,p.y,p.z);
      }
      g.computeBoundingBox();
      g.computeBoundingSphere();
    }
  }

  const meshes=root=>{
    const parts=[];
    root.traverseVisible(node=>{
      if (!node.isMesh || node.name.includes('contact') || node.name.includes('shadow')) return;
      if (!node.material.visible || node.material.opacity<.25) return;
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      assert(hdPier||!node.isSkinnedMesh,'This projection path expects rigid sculpted parts');
      parts.push(poseMesh(node));
    });
    assert(parts.length>0,'no visible parts');
    return parts;
  };
  // A box wholly in the frustum proves the part is framed. Otherwise
  // evaluate the actual posed vertices, never the empty corners of the box.
  let bottomLimit=1,topLimit=1;
  const within=(a,x,y,z)=>{
    const w=a[3]*x+a[7]*y+a[11]*z+a[15];
    return w>0 && Math.abs(a[0]*x+a[4]*y+a[8]*z+a[12])<=w &&
      a[1]*x+a[5]*y+a[9]*z+a[13]<=w*topLimit && a[1]*x+a[5]*y+a[9]*z+a[13]>=-w*bottomLimit &&
      Math.abs(a[2]*x+a[6]*y+a[10]*z+a[14])<=w;
  };
  function cut(parts,row,subject,primary) {
    for (const part of parts) {
      const g=part.geometry,{min,max}=g.boundingBox;
      const a=m.multiplyMatrices(vp,part.matrixWorld).elements;
      let inside=true;
      for(let i=0;i<8 && inside;i++)inside=within(a,i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z);
      if (inside) continue;
      const attr=g.attributes.position;
      for(let i=0;i<attr.count;i++) {
        if (!within(a,attr.getX(i),attr.getY(i),attr.getZ(i))) {
          if (primary && !row[subject+'Part']) {
            p.fromBufferAttribute(attr,i).applyMatrix4(m);
            row[subject+'Part']=(part.name || part.parent?.name || 'body')+'@'+[p.x,p.y].map(round);
          }
          return true;
        }
      }
    }
    return false;
  }
  // Exact NDC height once at release/arrival. Record size independently of
  // clipping, so a wider lens cannot hide the subjects by making them tiny.
  function coverage(parts) {
    let top=-Infinity,bottom=Infinity;
    for(const part of parts) {
      const pos=part.geometry.attributes.position;
      const a=m.multiplyMatrices(vp,part.matrixWorld).elements;
      for(let i=0;i<pos.count;i++) {
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        const h=(a[1]*x+a[5]*y+a[9]*z+a[13])/(a[3]*x+a[7]*y+a[11]*z+a[15]);
        top=Math.max(top,h);
        bottom=Math.min(bottom,h);
      }
    }
    return round((top-bottom)*.5);
  }
  function effectClip(mesh) {
    const g=mesh.geometry;
    if(!mesh.visible || !g.drawRange.count)return;
    const {position,color}=g.attributes;
    const n=position.updateRanges[0].count/3;
    assert(n>0 && n<=position.count);
    let visible=0,clipped=0;
    for(let i=0;i<n;i++) {
      if (color.getW(i)<.05) continue;
      if (!within(vp.elements,position.getX(i),position.getY(i),position.getZ(i))) clipped++;
      visible++;
    }
    return visible ? clipped/visible : undefined;
  }
  const ray=new THREE.Raycaster();
  ray.layers.enableAll();
  function blocked(camera,point,parts) {
    ray.ray.origin.copy(camera.position);
    ray.ray.direction.subVectors(point,camera.position).normalize();
    ray.near=camera.near;
    ray.far=camera.position.distanceTo(point)-.03;
    candidates.length=0;
    ray.intersectObjects(parts,false,candidates);
    return candidates.length>0;
  }
  function projects(v) {
    return within(vp.elements,v.x,v.y,v.z);
  }
  const shotError=(c,b)=>Math.max(c.position.distanceTo(b.position),c.quaternion.angleTo(b.quaternion));

  async function test(width,height,hz,range,mount,action,site,opposite=false) {
    window.innerHeight=height;
    const phone=width>height && height<=700;
    // Simulate the measured lower tray on a handset with a 34px
    // bottom safe area as well as a regular single-row tray.
    const trayHeight=phone && width===844 && range===11 ? 89 : 58;
    const aspect=width/height,widen=phone ? Math.max(1,aspect/(16/9)) : 1;
    const halfHeight=Math.tan(49*Math.PI/360)/Math.pow(widen,.35);
    const fov=Math.max(44,Math.atan(halfHeight)*360/Math.PI);
    const camera=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
    camera.layers.enable(1);
    let pier;
    if(landing){
      const build=landing.LakeLanding.assemble(sampleContinentHeight,phone);
      let step;
      do {step=build.next();}while(!step.done);
      pier=step.value;
      pier.group.updateMatrixWorld(true);
    }
    const cruise=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,
      portalFloor:pier?(x,z,h)=>pier.heightAt(x,z,h):undefined,visibleGround:sampleContinentHeight});
    if(pier)cruise.setExclusions(pier.obstacles);
    if(phone)cruise.usePhoneCamera();
    // Two real beaches and an actual bank where the full shoulder arc is obstructed.
    const [x,z,yaw]=hdMenu && mount ? [-59,2,Math.PI/2] : sites[site];
    assert(cruise.restoreGroundPosition(x,z,yaw));
    // The original bank no longer blocks a higher shot. Keep a separate
    // fixed post across the shoulder arc with a clear travel-camera ray.
    if(site==='post')cruise.setExclusions([{
      x:x+(action==='spray'?3.4:-4.6),z:z+(action==='spray'?1.05:0),radius:.32,top:6.2,
    }]);
    cruise.setCameraView(pier ? .11 : .14,range);
    cruise.lockInput({pauseFlight:true});
    const surface={sampleVisualGround:(x,z)=>cruise.sampleVisualGround(x,z),waterHeight};
    const activeScene=actors?new THREE.Scene():undefined;
    const detach=actors?.configureHdRenderer({compile(){},initTexture(){},properties:{get:()=>({})}},activeScene,camera);
    actors?.setHdFailureHandler(error=>{throw error;});
    const hero=new PlayerAdventurer(false,'rowan');
    const actor=mount?new FoundationCompanion(false):new ModelCompanion();
    if(mount) actor.setQuality(2);
    else actor.setSpecies(companionById('moss'),opposite ? 2 : 0);
    hero.group.add(actor.group);
    if(actors){
      activeScene.add(hero.group);
      await actors.waitForHdActors();
      assert(hero.hd?.ready && actor.hd?.ready);
      actor.hd.setGroundSampler(surface.sampleVisualGround);
    }

    const dt=1/hz;
    const shoreShot=action==='spray' || action==='plunge';
    const duration=shoreShot ? SHORE_TIMING[action+'Duration'] : CALL_SECONDS[action];
    const name=[width,hz,range,mount?'large':opposite?'opposite':'small',action,site].join('/');
    const row={name,hz,range,phone,action,mount,site,samples:0,hero:0,pet:0,heroEdges:0,petEdges:0,
      safeHero:0,safePet:0,trayHeight,fxPrimaryCut:0,fx:0,fxCut:0,fxLoss:0,hit:0,hitCut:0,aimEdge:0,heroHidden:0,petHidden:0,jetHidden:0,
      jetChecks:0,jetHero:0,jetPet:0,jetCut:0,impactChecks:0,impactHidden:0,baseBlocked:0,checks:0,restrict:0,blocked:0,angle:0,shift:0,screen:0,drift:0,margin:1};
    if(pier)Object.assign(row,{arcs:0,clearArcs:0,petClear:0,hitClear:0,maxHidden:0,postGap:10,minSpeed:30,maxSpeed:0,
      minWidth:1,crowns:0,minPeaks:20,clearCrowns:0});
    let limited=false;
    const clear=(from,to,amount)=>cruise.clearBattleView(from,to,amount);
    if(phone)globalThis.document={querySelector:selector=>selector.includes('partner-gestures__tray')
      ? {getBoundingClientRect:()=>({top:height-trayHeight})} : null};
    const scene=new PartnerScene(camera,surface,(from,to,amount)=>{
      const result=clear(from,to,amount);
      if (!result)limited=true;
      return result;
    },()=>{});
    const mesh=scene.group.getObjectByName(shoreShot?'shore-water':'wind-seed');
    const base={position:new THREE.Vector3(),quaternion:new THREE.Quaternion()};
    const last={position:new THREE.Vector3(),quaternion:new THREE.Quaternion()};
    const prevEyes=new THREE.Vector3();
    const idle=t=>{
      cruise.update(t);
      cruise.getVisualPlayerPosition(player);
      hero.updateGround(t,player,cruise.playerYaw+Math.PI,cruise.telemetry);
      if (mount) actor.update(t,true,false,false,0,false,cruise);
      else actor.update(t,false,false,phone,pier?cruise:undefined,0,cruise,0,scene.slotFor(actor));
      hero.group.updateMatrixWorld(true);
    };
    idle(0);
    if(pier)for(let k=0;k<hz;k++)idle(dt);
    if(opposite){
      // Exercise the other safe lane with the evolved, wider footprint.
      actor.group.position.set(.86,0,0);
      hero.group.updateMatrixWorld(true);
    }
    camera.updateMatrixWorld(true);
    if(action==='call') {
      assert.equal(scene.begin('recall',actor,hero),undefined);
      for(let i=0;scene.active && i<3*hz;i++) {
        scene.restore();
        idle(dt);
        scene.update(hero,actor,dt,false);
      }
      assert(scene.resting);
    }
    if(hdMenu){
      const {GestureCamera}=await load('render/gestureCamera');
      const menu=new GestureCamera(camera,clear);
      const travel=camera.clone();
      function frameMenu(){
        menu.restore();
        menu.update(hero,actor,undefined,1,dt);
      }
      function closeMenu(){
        const visible=camera.clone(), last=camera.clone();
        const projected=new THREE.Vector3();
        const offset=()=>{
          camera.updateMatrixWorld();
          return width*.5*(actor.group.getWorldPosition(projected).project(camera).x
            -hero.group.getWorldPosition(projected).project(camera).x);
        };
        const entryOffset=offset();
        let previous=entryOffset, maxPixels=0;
        let peak=0,turn=0,ticks=0;
        cruise.returnFromInteraction(()=>{
          menu.reset();
          scene.cancel();
          assert(shotError(camera,travel)<1e-6,'travel pose was not restored underneath the shot');
        });
        assert(shotError(camera,visible)<1e-5,name+' close snapped to travel');
        cruise.lockInput({pauseFlight:true});
        cruise.update(dt);
        assert(shotError(camera,visible)<1e-5,name+' paused return advanced');
        cruise.unlockInput();
        while(cruise.returnLens?.active && ticks++<2.2*hz){
          idle(dt);
          peak=Math.max(peak,camera.position.distanceTo(last.position));
          turn=Math.max(turn,camera.quaternion.angleTo(last.quaternion));
          const next=offset();
          maxPixels=Math.max(maxPixels,Math.abs(previous-next));
          previous=next;
          assert(!cruise.lensBlocked(camera.position),name+' lens blocked on return');
          last.copy(camera);
        }
        const error=shotError(camera,travel);
        cruise.lockInput({pauseFlight:true});
        assert(error<1e-6 && ticks<2.2*hz && peak*hz<30 && turn*hz<4.8,
          JSON.stringify({name,error,ticks,peak,turn}));
        if(width===1440 && action==='call' && ticks>50) {
          assert(entryOffset>250 && previous< -250 && maxPixels<22,'partner crossed frame in a single cut');
        }
        return {ticks,peak,turn,entryOffset,lastOffset:previous,maxPixels};
      }
      function trial(entry,cancel){
        if(action==='call' && cancel){
          assert.equal(scene.begin('recall',actor,hero),undefined);
          for(let i=0;scene.active && i<3*hz;i++){
            scene.restore();
            idle(dt);
            scene.update(hero,actor,dt,false);
          }
          assert(scene.resting);
        }
        if(action!=='call')for(let i=0;i<entry*hz;i++)frameMenu();
        const click=camera.clone(),last=click.clone();
        const trayShift=click.position.distanceTo(travel.position);
        assert.equal(scene.begin(action,actor,hero),undefined);
        let first=0,speed=0,turn=0,returnPath;
        for(let i=1;i<=Math.ceil(duration*hz)+1 && scene.active;i++){
          menu.restore();
          scene.restore();
          idle(dt);
          scene.update(hero,actor,dt,false);
          // The exit frame belongs to the travel controller. The menu
          // camera only starts framing again on the next idle frame.
          menu.reset();
          const step=last.position.distanceTo(camera.position);
          if(i===1)first=step;
          speed=Math.max(speed,step*hz);
          turn=Math.max(turn,last.quaternion.angleTo(camera.quaternion)*hz*180/Math.PI);
          last.copy(camera);
          if(cancel && i>=duration*hz*.53){returnPath=closeMenu();break;}
        }
        assert(!scene.active && camera.fov===travel.fov && camera.zoom===travel.zoom);
        const exit=shotError(camera,travel);
        assert(exit<1e-6 && first<.18 && turn<180 && speed<18,
          JSON.stringify({name,entry,cancel,first,exit,speed,turn}));
        let returned=0;
        if(!cancel && !scene.resting){
          for(let i=0;i<2*hz;i++)frameMenu();
          returned=shotError(camera,travel);
        }
        returnPath ??= closeMenu();
        const closed=shotError(camera,travel);
        assert(closed<1e-6 && returned<Infinity);
        rows.push({name,entry,cancel,first,speed,turn,exit,closed,trayShift,returned,returnPath});
      }
      trial(1.88,false);
      trial(.42,true);
      scene.dispose();
      actor.dispose();
      hero.dispose();
      cruise.dispose();
      detach();
      actors.disposeHdPool();
      pier.dispose();
      if(phone)delete globalThis.document;
      return;
    }
    const failure=scene.begin(action,actor,hero);
    assert(!failure,name+' '+failure);
    scene.restore();
    const avatar=meshes(hero.avatar),animal=meshes(actor.group);
    if(pier)updatePose();
    row.petHeight=round(actor.body.height);
    row.heroHeight=round(new THREE.Box3().setFromObject(hero.avatar,true).max.y-player.y);
    row.frames=0;
    chest.copy(player).y+=.91;
    hero.eyePosition(prevEyes).project(camera);
    last.position.copy(camera.position);
    last.quaternion.copy(camera.quaternion);
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    row.initialPetCut=cut(animal,row,'travel',false);
    const count=Math.ceil(duration*hz);
    for (let i=1;i<=count;i++) {
      const time=Math.min(i*dt,duration);
      const step=time-(i-1)*dt;
      scene.restore();
      if(i>1)row.drift=Math.max(row.drift,shotError(camera,base));
      idle(step);
      base.position.copy(camera.position);
      base.quaternion.copy(camera.quaternion);
      limited=false;
      scene.update(hero,actor,step,false);
      hero.group.updateMatrixWorld(true);
      const f=scene.frame;
      if(pier)updatePose();
      if (shoreShot && i<count) assert(f && f.action===action && Math.abs(f.time-time)<1e-5,name+' clock');
      if (shoreShot) {
        actor.group.getWorldPosition(center);
        if (!actor.body.hover || actor.hd) center.y+=actor.body.height*.5;
      } else center.copy(scene.call.center);
      camera.updateMatrixWorld(true);
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      if (limited)row.restrict++;
      if (!clear(camera.position,chest,.14))row.blocked++;
      if (!clear(base.position,chest,.14)) row.baseBlocked++;
      assert(camera.fov===fov && camera.aspect===aspect && camera.zoom===1);
      const angle=THREE.MathUtils.radToDeg(camera.quaternion.angleTo(last.quaternion));
      const shift=camera.position.distanceTo(last.position);
      hero.eyePosition(eyes).project(camera);
      const screen=Math.hypot(eyes.x-prevEyes.x,eyes.y-prevEyes.y);
      assert(Number.isFinite(angle+shift+screen));
      if(angle>row.angle){
        row.angle=round(angle);
        row.angleAt=round(time);
        row.angleLimit=!!limited;
      }
      if(shift>row.shift){row.shift=round(shift);row.shiftAt=round(time);}
      row.screen=Math.max(row.screen,round(screen));
      prevEyes.copy(eyes);
      last.position.copy(camera.position);
      last.quaternion.copy(camera.quaternion);
      const primary=shoreShot ? time>=1.15 && time<=duration-1.10 : time>=.81 && time<=duration-.64;
      if(primary)row.samples++;
      if(cut(avatar,row,'hero',primary)) row[primary?'hero':'heroEdges']++;
      if(actor.group.visible && cut(animal,row,'pet',primary)) row[primary?'pet':'petEdges']++;
      if(primary) {
        p.copy(center).project(camera);
        row.margin=Math.min(row.margin,round(1-Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(eyes.x),Math.abs(eyes.y))));
      }
      if(i===Math.round(hz*(shoreShot?2.5:action==='call'?1.5:.92))) {
        assert(actor.group.visible);
        row.heroShare=coverage(avatar);
        row.petShare=coverage(animal);
      }
      if(primary && phone){
        bottomLimit=1-2*trayHeight/height;
        topLimit=1-2*36/height;
        if(cut(avatar,row,'safeHero',true)) row.safeHero++;
        if(actor.group.visible && cut(animal,row,'safePet',true))row.safePet++;
        topLimit=bottomLimit=1;
      }
      const loss=effectClip(mesh);
      if (loss!==undefined) {
        row.fx++;
        if(loss)row.fxCut++;
        if(loss && primary)row.fxPrimaryCut++;
        row.fxLoss=Math.max(row.fxLoss,round(loss));
      }
      if(f && (f.jet>0||f.splash>0)) {
        row.hit++;
        if (!projects(f.target))row.hitCut++;
        if (f.jet>0 && !projects(f.mouth))row.aimEdge++;
      }
      if (primary && actor.group.visible && i%Math.ceil(hz/6)===0) {
        row.checks++;
        if(blocked(camera,hero.eyePosition(p),animal))row.heroHidden++;
        if(blocked(camera,center,avatar))row.petHidden++;
        if(f && (f.jet>.1 || f.splash>.1)) {
          row.impactChecks++;
          // An occluded impact centre alone is expected when the animal lands on it.
          if(blocked(camera,f.target,avatar)||blocked(camera,f.target,animal))row.impactHidden++;
        }
        if(f?.jet>.1) {
          // Centres of three real rings of the emitted tube (36 sections, 12 sides).
          const pos=mesh.geometry.attributes.position;
          assert(pos.updateRanges[0].count>=37*12*3);
          let hidden=0;
          row.jetChecks++;
          for(const ring of [9,18,27]) {
            effectPoint.setScalar(0);
            for(let k=ring*12;k<(ring+1)*12;k++)effectPoint.add(p.fromBufferAttribute(pos,k));
            effectPoint.multiplyScalar(1/12);
            if(!projects(effectPoint))row.jetCut++;
            if(blocked(camera,effectPoint,avatar)){row.jetHero++;hidden++;}
            else if(blocked(camera,effectPoint,animal)){row.jetPet++;hidden++;}
          }
          if(hidden===3)row.jetHidden++;
        }
      }

      if(pier && f && (f.jet>.1 || f.splash>.1) &&
         (i%Math.ceil(hz/6)===0 || i===Math.round(hz*2.3) || i===Math.round(hz*2.6))) {
        const wood=pier.group.children;
        const occluded=(v,pet=true)=>!projects(v)||blocked(camera,v,wood)||blocked(camera,v,avatar)||(pet&&blocked(camera,v,animal));
        const pos=mesh.geometry.attributes.position;
        if(f.jet>.1 && f.time>=SHORE_TIMING.sprayStart+.29) {
          row.arcs++;
          if(!occluded(center,false))row.petClear++;
          if(!occluded(f.target))row.hitClear++;
          const a=f.mouth.clone().project(camera),b=f.target.clone().project(camera);
          const component=Math.sign(b.x-a.x);
          if(!row.sign)row.sign=component;
          assert.equal(row.sign,component,'water jet reversed on screen');
          row.minWidth=Math.min(row.minWidth,Math.abs(a.x-b.x)*.5);
          let hidden=0;
          for(let section=0;section<=36;section++){
            const q=effectPoint.setScalar(0);
            for(let j=0;j<12;j++){
              p.fromBufferAttribute(pos,section*12+j);
              q.add(p);
              for(const post of pier.obstacles){
                if(post.footing || p.y>post.top)continue;
                row.postGap=Math.min(row.postGap,Math.hypot(p.x-post.x,p.z-post.z)-post.radius);
              }
            }
            q.multiplyScalar(1/12);
            if(section===0)assert(q.distanceTo(f.mouth)<.0001);
            if(section===36)assert(q.distanceTo(f.target)<.0001);
            if(section===18)assert(Math.abs(q.y-(f.mouth.y+f.target.y)*.5-9.81*.29**2/8)<.0001);
            // The nozzle is embedded in the animated mouth. Its own
            // geometry is expected at the first few millimetres.
            if(occluded(q,section>1))hidden++;
          }
          const velocity=f.target.clone().sub(f.mouth).multiplyScalar(1/.29);
          velocity.y+=.5*9.81*.29;
          row.maxSpeed=Math.max(row.maxSpeed,velocity.length());
          row.minSpeed=Math.min(row.minSpeed,velocity.length());
          if(!hidden)row.clearArcs++;
          row.maxHidden=Math.max(row.maxHidden,hidden);
        }
        if(f.splash>.1){
          // The animal itself covers the centre. Count the visible
          // ridges of the real impact crown around it instead.
          let peaks=0;
          for(let k=40;k<80;k+=2)if(!occluded(p.fromBufferAttribute(pos,k)))peaks++;
          row.crowns++;
          row.minPeaks=Math.min(row.minPeaks,peaks);
          if(peaks>=5)row.clearCrowns++;
        }
      }
      row.frames++;
      report.frames++;
    }
    row.drift=Math.max(row.drift,shotError(camera,base));
    if(scene.active) {
      scene.restore();
      scene.update(hero,actor,1e-8,false);
    }
    assert(!scene.active && scene.resting===(action==='recall'));
    scene.cancel();
    row.drift=Math.max(row.drift,shotError(camera,base));
    assert(row.drift<1e-6,name+" drift "+row.drift);
    assert(row.samples && row.fx && (!shoreShot || row.hit));
    // Cancel and reduced motion must preserve the travel pose even mid-shot.
    if(action==='spray' && range===5.65 && site==='beach') for(const reduced of [false,true]) {
      assert.equal(scene.begin(action,actor,hero),undefined);
      for(let i=0;i<2*hz;i++) {
        scene.restore();
        idle(dt);
        base.position.copy(camera.position);
        base.quaternion.copy(camera.quaternion);
        scene.update(hero,actor,dt,reduced);
        if (reduced) assert(shotError(camera,base)<1e-6);
      }
      if(!reduced)assert(shotError(camera,base)>.001,name+' no movement');
      scene.cancel();
      assert(!scene.active && actor.group.visible && shotError(camera,base)<1e-6,name+' cancellation');
      report.cancellations++;
    }
    scene.dispose();
    actor.dispose();
    hero.dispose();
    cruise.dispose();
    if(actors){
      for(const mesh of posed.values()){mesh.geometry.dispose();mesh.material.dispose();}
      posed.clear();
      detach();
      actors.disposeHdPool();
      pier.dispose();
    }
    if(phone)delete globalThis.document;
    rows.push(row);
  }

  if(hdMenu) {
    for(const [w,h,hz] of [[1440,900,60],[1920,1080,60],[932,430,24]]) {
      for(const action of ['recall','call','spray','plunge'])
        await test(w,h,hz,6,action==='recall'||action==='call',action,'pier');
    }
    assert(rows.some(row=>row.trayShift>1) && rows.some(row=>row.returned>1),'no menu movement');
    report.runs=rows.length;
    report.menu=rows;
    return;
  }
  if(hdPier) {
    for(const [w,h,hz,zoom,opposite] of [[1366,768,60,6],[844,390,24,6],[1366,768,24,11],[844,390,24,6,true],[1366,768,24,11,true]]) {
      for(const action of ['spray','plunge'])await test(w,h,hz,zoom,false,action,'pier',opposite);
    }
    report.runs=rows.length;
    report.pier=rows;
    for(const row of rows){
      const expect=(ok,label)=>{if(!ok)report.errors.push(row.name+': '+label);};
      expect(row.hero+row.pet+row.safeHero+row.safePet+row.hitCut+row.jetCut===0,'framing');
      expect(row.hz*row.shift<=18 && row.hz*row.angle<=180,'camera step');
      if(row.action==='spray'){
        expect(row.arcs>=8 && row.clearArcs>=.8*row.arcs,'jet blocked');
        expect(row.petClear>=.9*row.arcs && row.hitClear>=.9*row.arcs,'missing subject');
        expect(row.postGap>.10 && row.minWidth>.14,'pole gap or foreshortening');
        expect(row.minSpeed>6 && row.maxSpeed<22,'launch speed');
      }else expect(row.crowns>=3 && row.clearCrowns>=.75*row.crowns,'splash blocked');
    }
    return;
  }
  for (const hz of [24,60]) {
    for(const [width,height] of [[844,390],[390,844]]) {
      for(const range of [5.65,11]) for(const mount of [true,false]) {
        for(const action of ['call','recall','spray','plunge']) await test(width,height,hz,range,mount,action,'beach');
      }
    }
    for(const action of ['spray','plunge']) for(const mount of [true,false]) {
      await test(844,390,hz,5.65,mount,action,'inlet');
      await test(844,390,hz,5.65,mount,action,'bank');
      await test(1366,768,hz,11,mount,action,'beach');
      if(mount) await test(844,390,hz,5.65,true,action,'post');
    }
    for(const action of ['call','recall','spray','plunge']) {
      for (const mount of [false,true]) await test(568,320,hz,5.65,mount,action,'beach');
    }
  }
  assert.equal(rows.length,108);
  assert(rows.some(r=>r.site==='post' && r.restrict>0 && !r.baseBlocked),'No obstruction reached');
  assert(rows.every(r=>r.heroHeight>1 && r.petHeight>0 && r.checks>0 && (r.action!=='spray' || r.jetChecks>0)));
  assert.equal(report.cancellations,24);
  function summary(list) {
    const get=max=>list.reduce((a,b)=>a[max]>b[max]?a:b);
    const sum=k=>list.reduce((n,r)=>n+r[k],0);
    const worst=get('angle');
    const data={runs:list.length,initiallyCropped:list.filter(r=>r.initialPetCut).length};
    for(const k of ['frames','samples','hero','pet','heroEdges','petEdges','safeHero','safePet','fx','fxPrimaryCut','hit','hitCut','aimEdge','jetCut',
        'checks','heroHidden','petHidden','jetChecks','jetHero','jetPet','jetHidden','impactChecks','impactHidden','restrict','baseBlocked','blocked'])data[k]=sum(k);
    const minShare=k=>Math.min(...list.map(r=>r[k]));
    return {...data,minHeroShare:minShare('heroShare'),minPetShare:minShare('petShare'),maxFxLoss:get('fxLoss').fxLoss,maxAngle:worst.angle,at:worst.angleAt,case:worst.name,
      maxShift:get('shift').shift,maxScreen:get('screen').screen,minMargin:Math.min(...list.map(r=>r.margin)),drift:get('drift').drift};
  }
  report.runs=rows.length;
  report.dimensions={hero:rows[0].heroHeight,primary:rows.find(r=>r.mount).petHeight,moss:rows.find(r=>!r.mount).petHeight};
  report.landscape=summary(rows.filter(r=>!r.name.startsWith('390/')));
  report.portrait=summary(rows.filter(r=>r.name.startsWith('390/')));
  report.compact=summary(rows.filter(r=>r.name.startsWith('568/')));
  report.post=summary(rows.filter(r=>r.site==='post'));
  report.bank=summary(rows.filter(r=>r.site==='bank'));
  report.stress='Portrait is paused by WorldPage. Transition edges and partial ray occlusion are diagnostic.';
  const playable=rows.filter(r=>!r.name.startsWith('390/'));
  const check=(issue,filter)=>{
    const failing=playable.filter(filter);
    if(failing.length)report.errors.push({issue,count:failing.length,first:failing[0].name});
  };
  // Full-mix geometry is checked separately from the unmodified travel camera at the ends.
  check('hero clipped',r=>r.hero>0);
  check('visible pet clipped',r=>r.pet>0);
  check('gesture tray or top inset covered a subject',r=>r.safeHero+r.safePet>0);
  check('effect centre clipped',r=>r.hitCut+r.aimEdge+r.jetCut>0);
  check('camera lost a clear chest ray',r=>r.blocked>r.baseBlocked);
  check('jet obscured throughout',r=>r.jetChecks && r.jetChecks===r.jetHidden);
  check('actor too small',r=>r.heroShare<.20 || r.petShare<(r.mount ? .20 : .04));
  // Flag abrupt angular and positional steps, normalised to one second.
  check('jump',r=>r.hz*r.angle>180 || r.hz*r.shift>18);
  if(process.argv.includes('--details')) report.rows=rows;
}
try {
  await run();
} catch(error) {
  report.errors.push(String(error.stack ?? error));
} finally {
  hooks.deregister();
}
report.ok=!report.errors.length;
console.log(JSON.stringify(report));
if(!report.ok)process.exitCode=1;
