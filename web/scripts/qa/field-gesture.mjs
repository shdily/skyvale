// Real field armatures and skin weights, with no textures, renderer or GL context.
// node --single-threaded scripts/qa/field-gesture.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export const getHdModel=()=>undefined;',
  'world/nodes/hdActors.ts': 'export function acquireHd(){throw Error("Expected a field armature")}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; ' +
    'export const figurePaint=(color,_,options)=>new MeshLambertMaterial({color,...options});',
};
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id=new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,ctx);
    if (!/\.(ts|json)$/.test(id)) id+='.ts';
    return {url:id,format:'module',shortCircuit:true,importAttributes:{}};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const key=url.slice(src.href.length);
    const text=readFileSync(new URL(url),'utf8');
    const source=fixtures[key] ?? (key.endsWith('.json') ? 'export default '+text :
      stripTypeScriptTypes(text,{mode:'transform'}));
    return {format:'module',source,shortCircuit:true};
  },
});

const {createRoamingModel}=await import(new URL('world/render/roamingModel.ts',src));
const {EXPANDED_SPECIES}=await import(new URL('world/rpg/petStats.ts',src));
const actions={pet:.12,feed:.12,highFive:.12,cheer:.36,guard:.39,flight:.38,assist:.23,
  shake:.23,startle:.4,spray:.31,plunge:.40};
const report={pass:false,species:0,models:0,bones:0,eyes:0,mouths:0,poses:0,grounded:0,
  wing:0,fin:0,tail:0,changed:0,checkedVertices:0,peakGroundError:0,peakScaleChange:0,
  peakRepeatError:0,peakRestoreError:0,peakTouchShift:0,peakFootShift:0,peakPadSlip:0,
  minRotation:Infinity,peakRotation:0};
const peak=(key,value)=>{assert(Number.isFinite(value),key);report[key]=Math.max(report[key],value);};
const point=new THREE.Vector3();
const xyz=(bone)=>bone.getWorldPosition(new THREE.Vector3());

function verify(species,compact) {
  const model=createRoamingModel(species.id,compact);
  const {mesh}=model, {bones}=mesh.skeleton;
  const head=bones.filter(b=>b.userData.fieldRole==='head');
  const eyes=bones.filter(b=>b.userData.fieldRole==='eye');
  const feet=bones.filter(b=>b.userData.fieldRole==='foot' || b.userData.fieldSupport);
  const appendages=bones.filter(b=>['wing','fin','tail','wingTip'].includes(b.userData.fieldRole));
  const grounded=!['bird','bug','sprout','wisp','jelly','fish','shark'].includes(species.shape);
  assert.equal(head.length,1,'one face per field character');
  assert.equal(eyes.length,2,'two eye pivots per face');
  assert(eyes.every(eye=>eye.parent===head[0]),'eyes separated from head');
  assert(mesh.isSkinnedMesh && !mesh.children.some(c=>c.isMesh));
  const roleCounts=new Set(appendages.map(b=>b.userData.fieldRole));
  for (const role of ['wing','fin','tail']) if(roleCounts.has(role)) report[role]++;
  if(grounded)report.grounded++;
  if(head[0].userData.fieldMouth?.isVector3)report.mouths++;
  report.models++;
  report.bones+=bones.length;
  report.eyes+=eyes.length;
  const t=1.27, alert=.32;
  const pose=gesture=>{
    model.pose(t,alert,0,2,0,false,gesture);
    mesh.updateMatrixWorld(true);
  };
  const snapshot=()=>bones.map(b=>[b.position.clone(),b.quaternion.clone(),b.scale.clone()]);
  const deviation=(key,state)=>{
    for(const [i,bone] of bones.entries()) {
      const [p,q,s]=state[i], live=bone.quaternion;
      peak(key,Math.max(bone.position.distanceTo(p),bone.scale.distanceTo(s),
        Math.hypot(q.x-live.x,q.y-live.y,q.z-live.z,q.w-live.w)));
    }
  };
  try {
    pose();
    const before=snapshot();
    const size=mesh.scale.clone();
    const eyeRest=eyes.map(xyz);
    const footRest=feet.map(xyz);
    const supports=[];
    if(grounded) {
      for(let i=0;i<mesh.geometry.attributes.position.count;i++){
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
        if (point.y<.0003) supports.push([i,point.clone()]);
      }
      assert(supports.length>0,'no resting support');
    }
    for (const [action,phase] of Object.entries(actions)) {
      const gesture={action,phase,side:compact?-1:1,reduced:compact};
      pose(gesture);
      const posed=snapshot();
      peak('peakScaleChange',mesh.scale.distanceTo(size));
      let amount=0;
      for(const [i,bone] of bones.entries()) {
        peak('peakScaleChange',bone.scale.distanceTo(before[i][2]));
        amount=Math.max(amount,bone.quaternion.angleTo(before[i][1]));
      }
      if(amount>.002)report.changed++;
      report.minRotation=Math.min(amount,report.minRotation);
      peak('peakRotation',amount);
      if(grounded)peak('peakGroundError',Math.abs(2*model.centerY-model.crest));
      if(action==='spray' || action==='plunge') {
        for(const part of appendages) {
          // A flipper carrying the animal on land joins the stroke in water.
          if (action==='spray' && part.userData.fieldSupport) continue;
          const index=bones.indexOf(part);
          assert(part.quaternion.angleTo(before[index][1])>.001,'inactive wing, tip, tail or fin');
        }
      }
      if(action==='spray') {
        if (grounded) {
          let min=Infinity;
          for(let i=0;i<mesh.geometry.attributes.position.count;i++){
            mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
            min=Math.min(min,point.y);
            report.checkedVertices++;
          }
          peak('peakGroundError',Math.abs(min));
          for(const [i,p] of supports){
            mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
            peak('peakPadSlip',Math.hypot(point.x-p.x,point.z-p.z));
          }
        }
        feet.forEach((b,i)=>peak('peakFootShift',xyz(b).distanceTo(footRest[i])));
      }
      pose(gesture);
      deviation('peakRepeatError',posed);
      pose();
      deviation('peakRestoreError',before);
      report.poses++;
    }
    for (const action of ['feed','pet','highFive']) for (const phase of [.27,.43,.67]) {
      pose({action,phase,side:1,reduced:compact});
      eyes.forEach((b,i)=>peak('peakTouchShift',xyz(b).distanceTo(eyeRest[i])));
    }
    pose();
    deviation('peakRestoreError',before);

    // A grounded flipper, belly or trailing tail can become the lowest point
    // at different phases of the resting cycle. Keep those supports fixed.
    if (grounded && bones.some(b=>b.userData.fieldSupport || b.userData.fieldLow)) {
      for (const time of [.04,.54,1.9,3.7,6.1]) {
        const attention=time===.54 ? .95 : .32;
        model.pose(time,attention);
        mesh.updateMatrixWorld(true);
        const load=[];
        for (let i=0;i<mesh.geometry.attributes.position.count;i++) {
          mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
          if (point.y<.0003) load.push([i,point.clone()]);
        }
        assert(load.length);
        model.pose(time,attention,0,2,0,false,{action:'spray',phase:.31,reduced:compact});
        mesh.updateMatrixWorld(true);
        for (const [i,original] of load) {
          mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
          peak('peakPadSlip',point.distanceTo(original));
          report.checkedVertices++;
        }
      }
    }
  } finally {model.dispose();}
}

try {
  for (const species of EXPANDED_SPECIES) {
    for (const compact of [false,true]) verify(species,compact);
    report.species++;
  }
  assert.equal(report.species,87);
  assert.equal(report.changed,report.poses);
  assert(report.peakScaleChange===0 && report.peakGroundError<.001 && report.peakTouchShift<.001);
  assert(report.peakRepeatError<1e-6 && report.peakRestoreError<1e-6);
  assert(report.peakFootShift<.001 && report.peakPadSlip<.001);
  report.pass=true;
  console.log(JSON.stringify(report));
} finally {hooks.deregister();}
