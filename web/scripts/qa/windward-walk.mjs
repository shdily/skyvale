// Test actual controller steps, the real indexed surfaces, and both collection orders.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const file=process.argv[2];
const report={walks:[],surfaces:[],checks:0,errors:[]};
const vite=await createServer({
  root:fileURLToPath(new URL('../../',import.meta.url)),configFile:false,
  resolve:{alias:{'@':fileURLToPath(new URL('../../src',import.meta.url))}},
  server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',publicDir:false,
  optimizeDeps:{noDiscovery:true,include:[]},
});
try{
  const load=name=>vite.ssrLoadModule('/src/world/'+name+'.ts');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {sampleContinentHeight}=await load('render/macroTerrain');
  const {WindCity}=await load('render/WindCity');
  const {SPANS,GALLERIES,WATCHES,INSTRUMENTS,PLATES,windInstrument,windDeck,windStep,
    windObjective,windActionLabel,windBearing,readWind}=await load('graph/windReach');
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
  const sun=[193.8,-281.75],star=[198,-281.75],moon=[202.2,-281.75];
  traverse('west-first',[[198,-195.4],gate,center,west,center,east,center,star,sun,moon,star]);
  traverse('east-first',[[198,-195.4],gate,center,east,center,west,center,star,moon,sun,star]);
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
  const valid=[0,1,2,3,11,19,27,7];
  for(const code of [null,undefined,5,-1,'7',8,9,15,16,18,23,28,31,Infinity,NaN])check(readWind(code)===0,'invalid',code);
  for(const code of valid){
    check(readWind(code)===code,'legacy or in-progress receipt',code);
    for(const action of [...INSTRUMENTS,...PLATES]){
      const {next,feedback}=windStep(code,action);
      check(valid.includes(next),'invalid transition',code,action.id,next);
      check(code===7?next===7:next===7?code===27&&action.sigil==='star':(code&next)===code,'lost state',code,action.id,next);
      check(!/均值|风速|样本|平均|[×÷=]|答题/.test(feedback+windObjective(code)+windActionLabel(action,code)),'numeric lesson',code,action.id);
    }
  }
  for(const order of [[0,1],[1,0]])for(const seals of [[0,2],[2,0]]){
    let current=0,rewards=0;
    const act=action=>{
      const prior=readWind(JSON.parse(JSON.stringify(current)));
      current=windStep(prior,action).next;
      if(current!==prior&&current===7)rewards++;
      return current;
    };
    check(act(PLATES[1])===0,'no bypass');
    check(act(INSTRUMENTS[order[0]])===(1<<order[0]),'first');
    const first=current;
    check(act(INSTRUMENTS[order[0]])===first,'repeat');
    check(act(INSTRUMENTS[order[1]])===3,'second');
    check(act(PLATES[1])===3,'star before seals');
    const partial=seals[0]===0?11:19;
    check(act(PLATES[seals[0]])===partial,'first seal');
    check(act(PLATES[seals[0]])===partial&&act(PLATES[1])===partial,'partial revisit');
    check(windBearing(...star,current)===PLATES[seals[1]],'second seal bearing');
    check(act(PLATES[seals[1]])===27&&windBearing(...star,current)===PLATES[1],'star bearing');
    check(act(PLATES[1])===7&&act(PLATES[1])===7&&rewards===1,'first clear reward');
  }
  // Verify the actual north court mesh and its tint update with no WebGL context.
  const north=city.group.getObjectByName('cloud-north').geometry;
  const {position,normal,tint}=north.attributes;
  const vertexGroups=PLATES.map(plate=>{
    const vertices=[];
    for(let i=0;i<position.count;i++){
      if(Math.abs(position.getY(i)-85.277)>.0001)continue;
      if(Math.hypot(position.getX(i)-plate.x,position.getZ(i)-plate.z)>1.23)continue;
      vertices.push(i);
    }
    check(vertices.length>20&&vertices.every(i=>normal.getY(i)>.999),'seal normals',plate.id,vertices.length);
    return vertices;
  });
  const before=tint.array.slice();
  for(const [code,lit] of [[3,[]],[11,[0]],[19,[2]],[27,[0,2]],[7,[0,1,2]],[0,[]]]){
    city.setSignals(code);
    for(const [j,vertices] of vertexGroups.entries()){
      check(vertices.every(i=>(tint.getX(i)!==before[i*3])===lit.includes(j)),'seal light',code,j);
    }
  }
  check(tint.array.every((v,i)=>v===before[i]),'restore original glass');
  console.log('seal vertices',vertexGroups.map(group=>group.length),'states',valid.length,'routes',4);
  actor.dispose();
  city.dispose();
  console.log(report.checks,report.errors.slice(0,4));
  assert.equal(report.errors.length,0);
}finally{
  if(file)await writeFile(file,JSON.stringify(report,null,2));
  await vite.close();
}
