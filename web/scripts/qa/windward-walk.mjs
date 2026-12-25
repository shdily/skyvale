// Test actual controller steps, the real indexed surfaces, and both collection orders.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
const file=process.argv[2];
assert(file);
const report={walks:[],surfaces:[],checks:0,errors:[]};
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',publicDir:false,optimizeDeps:{noDiscovery:true,include:[]}});
try{
  const load=name=>vite.ssrLoadModule('/src/world/'+name+'.ts');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {sampleContinentHeight}=await load('render/macroTerrain');
  const {WindCity}=await load('render/WindCity');
  const {SPANS,GALLERIES,WATCHES,INSTRUMENTS,PLATES,windInstrument,windDeck,windStep,readWind}=await load('graph/windReach');
  globalThis.window=new EventTarget();
  globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
  const city=new WindCity();
  city.group.updateMatrixWorld(true);
  const check=(condition,...details)=>{report.checks++;if(!condition)report.errors.push(details)};
  const meshes=[];
  city.group.traverseVisible(o=>{
    if(!o.isMesh)return;
    for(const a of Object.values(o.geometry.attributes))check(a.array.every(Number.isFinite),'attribute',o.name);
    meshes.push(o);
  });
  const camera=new THREE.PerspectiveCamera(49,844/390,.1,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,visibleGround:sampleContinentHeight});
  actor.setEnabled(true);
  const west=[155,-243],east=[241,-243],center=[198,-243],gate=[198,-201],bend=[154,-201],foot=[120,-181];
  function traverse(name,points){
    const row={name,steps:0,max:0,gaps:[],stops:[]};
    report.walks.push(row);
    check(actor.restoreGroundPosition(...points[0],0),'spawn',points[0]);
    for(const [x,z] of points.slice(1)){
      for(let n=0;n<1900;n++){
        const p=actor.getPlayerPosition();
        const d=Math.hypot(x-p.x,z-p.z);
        if(d<.037)break;
        actor.setMoveInput((x-p.x)/Math.max(.14,d),(p.z-z)/Math.max(.14,d));
        actor.update(1/60);
        const q=actor.getPlayerPosition();
        row.max=Math.max(row.max,Math.abs(q.y-p.y));
        row.steps++;
        if(q.distanceTo(p)<1e-6&&n>10)break;
      }
      actor.releaseControls();
      const p=actor.getPlayerPosition(),gap=Math.hypot(x-p.x,z-p.z);
      row.gaps.push(+gap.toFixed(3));
      const cue=windInstrument(p.x,p.z);
      if(cue)row.stops.push(cue.id);
      check(gap<.09,name,[x,z],p.toArray());
      if(gap>=.09)break;
      check(actor.restoreGroundPosition(p.x,p.z,0),'reload',p.toArray());
    }
    console.log(name,row.steps,row.max.toFixed(3),Math.max(...row.gaps),row.stops.join(' '));
  }
  traverse('upper-pass',[[120,-112],foot,bend,gate,center,west,center,east,center,[198,-284]]);
  traverse('return',[[198,-284],center,gate,bend,foot,[120,-112]]);
  traverse('west-first',[[198,-195.4],gate,center,west,center,east,center,[198,-281.75],[193.8,-281.75],[202.2,-281.75]]);
  traverse('east-first',[[198,-195.4],gate,center,east,center,west,center,[198,-281.75]]);
  for(const p of [...GALLERIES.flatMap(g=>g.columns),...WATCHES,...INSTRUMENTS]){
    check(!actor.isFree(p.x,p.z),'wall',p.x,p.z);
  }
  for(const p of PLATES){
    check(actor.isFree(p.x,p.z)&&windInstrument(p.x,p.z)===p,'plate',p.id);
  }
  check(windDeck(178,-218)===undefined && actor.isFree(178,-218),'no phantom platform or barrier in valley');
  for(const s of SPANS){
    const row={bridge:s.from+'-'+s.to,peak:0,holes:0,under:0,samples:0};
    report.surfaces.push(row);
    const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,2);
    for(let i=0;i<=24;i++){
      const d=s.start+(s.end-s.start)*i/24;
      for(const trim of [-.5,0,.5]){
        const x=s.a.x+s.ux*d+s.uz*trim*s.half,z=s.a.z+s.uz*d-s.ux*trim*s.half;
        const floor=windDeck(x,z);
        ray.ray.origin.set(x,floor+.8,z);
        const hit=ray.intersectObjects(meshes,false)[0];
        if(!hit)row.holes++;
        else if(Math.abs(hit.point.y-floor)>row.peak) {
          row.peak=Math.abs(hit.point.y-floor);
          row.maxAt={i,trim,x,z,floor,y:hit.point.y,object:hit.object.name,instance:hit.instanceId,face:hit.faceIndex};
        }
        if(sampleContinentHeight(x,z)>floor+.03)row.under++;
        row.samples++;
      }
    }
    check(!row.holes&&!row.under&&row.peak<.09,'bridge',row);
    console.log(row.bridge,row.holes,row.under,row.peak.toFixed(4));
  }
  for(const code of [null,undefined,5,-1,'7',8])check(readWind(code)===0,'legacy',code);
  for(const order of [[0,1],[1,0]]){
    let current=0;
    const act=action=>{current=windStep(readWind(current),action).next;return current};
    check(act(PLATES[1])===0,'no bypass');
    check(act(INSTRUMENTS[order[0]])===(1<<order[0]),'first');
    const first=current;
    check(act(INSTRUMENTS[order[0]])===first,'repeat');
    check(act(INSTRUMENTS[order[1]])===3,'second');
    check(act(PLATES[0])===3&&act(PLATES[2])===3,'incorrect');
    check(act(PLATES[1])===7&&act(PLATES[1])===7,'correct');
  }
  actor.dispose();
  city.dispose();
  console.log(report.checks,report.errors.slice(0,4));
  assert.equal(report.errors.length,0);
}finally{
  await writeFile(file,JSON.stringify(report,null,2));
  await vite.close();
}
