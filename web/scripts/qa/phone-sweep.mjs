// Walk boundaries and camera clearances must be independent. Rotate the
// actual controller at each entrance, then raycast the opaque scenery.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import {createWorldServer} from './world-test-server.mjs';
const out=process.argv[2];
assert(out);
const vite=await createWorldServer();
const report={rooms:[],errors:[]};
const load=name=>vite.ssrLoadModule('/world/render/'+name+'.ts');
try{
  const {GroundTravelController}=await load('GroundTravelController');
  const {SanctuaryStage}=await load('SanctuaryStage');
  globalThis.window=new EventTarget();
  const gradient=()=>({addColorStop(){}});
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:gradient,createLinearGradient:gradient,fillRect(){}})})};
  const camera=new THREE.PerspectiveCamera(46.1,844/390,.5,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),
    reduceMotion:false,visibleGround:()=>0});
  actor.usePhoneCamera();
  for(const id of ['dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins']){
    for(const compact of [false,true]){
      const stage=new SanctuaryStage(id,false,compact,compact);
      for(const step of stage.assemble())void step;
      stage.group.updateMatrixWorld(true);
      const cfg=stage.travelConfig;
      const [x,,z]=stage.spawnPoint;
      actor.enterSanctuaryMode(cfg,x,z);
      const row={id,compact,occlusion:[],sampled:0,largestChange:0,bottom:0,positions:[]};
      report.rooms.push(row);
      const check=(ok,label)=>{if(!ok)report.errors.push([id,compact,label])};
      check(!actor.restoreGroundPosition(x,cfg.bounds.maxZ+.1,0),'walk boundary');
      for(const post of stage.gatePosts){
        const inside=actor.isFree(post.x,post.z);
        check(inside!==post.gate.visible,'gate visibility');
      }
      const meshes=[];
      stage.group.traverseVisible(o=>{
        if(!o.isMesh || o.material.transparent || !o.material.depthWrite)return;
        meshes.push(o);
      });
      const body=new THREE.Vector3(x,1.31,z);
      const feet=new THREE.Vector3(x,.01,z);
      const ray=new THREE.Raycaster();
      const previous=new THREE.Vector3();
      for(let j=0;j<=180;j++){
        actor.orbitYaw=2*Math.PI*j/180;
        actor.setCameraView(.19,7.12);
        camera.updateMatrixWorld();
        row.sampled++;
        const up=feet.clone().project(camera);
        row.bottom=Math.max(row.bottom,.5-.5*up.y);
        if(j)row.largestChange=Math.max(row.largestChange,previous.distanceTo(camera.position));
        previous.copy(camera.position);
        if(j%3)continue;
        ray.set(camera.position,body.clone().sub(camera.position).normalize());
        ray.near=.5;
        ray.far=camera.position.distanceTo(body)-.17;
        const hit=ray.intersectObjects(meshes,false)[0];
        if(hit)row.occlusion.push({angle:j*2,object:hit.object.name||hit.object.parent?.name,
          sample:hit.point.toArray(),distance:hit.distance});
        row.positions.push(camera.position.toArray());
      }
      console.log(id,compact,row.bottom.toFixed(2),row.largestChange.toFixed(2),row.occlusion.length);
      check(row.largestChange<1,'abrupt camera step');
      check(row.bottom<.965,'boots cropped');
      check(!row.occlusion.length,'blocked line of sight');
      actor.exitSanctuaryMode(-22,7,0);
      stage.dispose();
    }
  }
  actor.dispose();
  console.log('issues',report.errors.length);
  assert.equal(report.errors.length,0);
}finally{
  await writeFile(out,JSON.stringify(report,null,2));
  await vite.close();
}
