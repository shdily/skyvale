// Step through the actual aperture rather than inspecting only the
// stationary desk pose. Compare the requested boom with the rendered lens.
import {createWorldServer} from './world-test-server.mjs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const out=process.argv[2];
assert(out);
const vite=await createWorldServer();
const load=k=>vite.ssrLoadModule('/world/render/'+k+'.ts');
const report={runs:[],errors:[],samples:0,escort:{samples:0,before:0,hits:0,examples:[]}};
try {
  const {GroundTravelController}=await load('GroundTravelController');
  const {LODGES,hitsLodge,guideLodgeCompanion}=await load('lodgeSites');
  const {sampleContinentHeight}=await load('macroTerrain');
  globalThis.window=new EventTarget();
  for(const mode of ['phone','near','desktop']){
    const camera=new THREE.PerspectiveCamera(mode==='desktop'?49:46,mode==='desktop'?16/9:844/390,.5,1500);
    const rider=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,visibleGround:sampleContinentHeight});
    rider.setEnabled(true);
    if(mode!=='desktop')rider.usePhoneCamera();
    if(mode==='near')rider.setCameraView(.102,4.2);
    const p=new THREE.Vector3(),previous=new THREE.Vector3();
    for(const a of LODGES) for(const [side,turn] of [[0,0],[.32,.14],[-.32,-.14],[.36,-.12],[-.36,.12]]){
      const run={id:a.id,mode,side,turn,samples:[],crops:0,peak:0,hits:0};
      report.runs.push(run);
      for(let n=0;n<=132;n++){
        const v=THREE.MathUtils.lerp(a.foot+4.8,a.counter+1.04,n/132);
        const [x,z]=a.at(side,v);
        assert(rider.restoreGroundPosition(x,z,a.yaw+turn),a.id+' '+n);
        camera.updateMatrixWorld(true);
        rider.getVisualPlayerPosition(p);
        for(const facing of [0,Math.PI])for(const [ox,oz] of [[1.02,.16],[1.07,-.63],[.64,-.33]]){
          const yaw=a.yaw+turn+facing,escort={x:ox,z:oz};
          const test=()=>hitsLodge(p.x+escort.x*Math.cos(yaw)+escort.z*Math.sin(yaw),
            p.z-escort.x*Math.sin(yaw)+escort.z*Math.cos(yaw),.353);
          const audit=report.escort;
          audit.samples++;
          if(test())audit.before++;
          guideLodgeCompanion({position:p,rotation:{y:yaw}},escort);
          if(test()){
            if(audit.examples.length<8)audit.examples.push([a.id,side,turn,n,+v.toFixed(3),ox,escort]);
            audit.hits++;
          }
        }
        const foot=(1-p.clone().project(camera).y)*.5;
        const head=(1-p.clone().add(new THREE.Vector3(0,1.97,0)).project(camera).y)*.5;
        const eye=camera.position;
        const offset=eye.clone().sub(p);
        const jump=n?eye.distanceTo(previous):0;
        previous.copy(eye);
        const hit=hitsLodge(eye.x,eye.z,.1,eye.y);
        if(hit)run.hits++;
        if(foot>.989||head<.018||head>=foot)run.crops++;
        run.peak=Math.max(run.peak,jump);
        run.samples.push([v,head,foot,offset.length(),offset.y,jump].map(t=>+t.toFixed(3)));
        report.samples++;
      }
      if(run.crops||run.hits||run.peak>.6)report.errors.push([mode,a.id,side,turn,run.crops,run.hits,+run.peak.toFixed(3)]);
    }
    rider.dispose();
  }
  console.log(report.samples,'samples',report.errors.length,'flagged');
  assert.equal(report.errors.length,0);
  console.log(report.escort);
  assert.equal(report.escort.hits,0);
}finally{
  await writeFile(out,JSON.stringify(report));
  await vite.close();
}
