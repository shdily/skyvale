// Compare the solid, rendered geometry with real entrance routes. A successful
// walk alone cannot detect a painted door over an otherwise clear navmesh.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import * as THREE from 'three';

const out = process.argv[2];
assert(out, 'node scripts/qa/stronghold-mesh.mjs FILE');
const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const load = id => vite.ssrLoadModule('/src/world/render/'+id+'.ts');
const report = {entrances:[],walls:[],floors:[],failed:[]};
const round = n => +n.toFixed(4);
try {
  const {GrandWorldLandmarks} = await load('GrandWorldLandmarks');
  const {MacroHeroLandmarks} = await load('macroTerrain');
  const {strongholdFloor,LAKE_Y,LAKE_AXIS,LAKE_PATH,bankTurn,QUAY_HALL,STORM_HALL,COURT_Y} = await load('strongholdSites');
  globalThis.window = new EventTarget();
  globalThis.document = {createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
  })};
  const terrain = new MacroHeroLandmarks();
  const grand = new GrandWorldLandmarks(false);
  const summit = terrain.group.getObjectByName('summit-tide-observatory');
  assert(summit, 'summit structure missing');
  terrain.group.updateMatrixWorld(true);
  const surface = [];
  for(const root of [summit,grand.group]){
    root.traverse(m=>{
      if(m.isMesh&&!m.material.transparent&&m.material.visible)surface.push(m);
    });
  }
  const ray = new THREE.Raycaster();
  const vec = a=>new THREE.Vector3(...a);
  const trace = (a,b) => {
    const start=vec(a),v=vec(b).sub(start);
    ray.far=v.length();
    ray.set(start,v.normalize());
    const hit=ray.intersectObjects(surface,false)[0];
    if(!hit)return null;
    return {position:hit.point.toArray().map(round),d:round(hit.distance),
      mesh:hit.object.name||hit.object.parent.name,instance:hit.instanceId};
  };
  const record = (list,id,test,passed)=>{
    report[list].push({id,...test,passed});
    if(!passed)report.failed.push({id,...test});
  };
  const gate = (x,reduce=false)=>{
    grand.setReduceMotion(reduce);
    grand.update(1/60,undefined,false,new THREE.Vector3(x,0,10));
    grand.group.updateMatrixWorld(true);
  };
  gate(-121);
  const door=trace([-130,2,10.35],[-140,2,10.35]);
  record('walls','closed oak gate',{door},door&&door.d>5&&door.d<7);
  const through=(id,a,b,w=.76)=>{
    for(const off of [-w,0,w]){
      const edge=a[0]===b[0]?[off,0,0]:[0,0,off];
      const from=a.map((v,i)=>v+edge[i]),to=b.map((v,i)=>v+edge[i]);
      const hit=trace(from,to);
      record('entrances',id,{from,to,hit},!hit);
    }
  };
  gate(-136);
  through('quay threshold',[-123,1.94,10],[-154,1.94,10]);
  gate(-133,true);
  through('quay exit',[-154,1.71,10],[-123,1.71,10]);
  grand.update(1/60,undefined,false,new THREE.Vector3(-144,1,10),new THREE.Vector3(-134,2,10));
  grand.group.updateMatrixWorld(true);
  through('gate camera boom',[-134,1.94,10],[-144,1.94,10]);
  through('tempest',[468,COURT_Y+1.53,-86],[468,COURT_Y+1.53,-111.8]);
  through('orrery',[276,LAKE_Y+1.53,LAKE_AXIS],[239.6,LAKE_Y+1.53,LAKE_AXIS]);
  through('summit aisle',[12,4.9,-110],[12,4.9,-82]);
  through('summit chapels',[5,4.85,-92],[19,4.85,-92]);
  for(const [id,a,b,near,far] of [
    ['quay jamb',[-135,2,10],[-135,2,15],2.21,2.6],
    ['tempest rear',[461,21,-123],[461,21,-117],1.92,3.04],
    ['tempest east',[506,21,-89],[506,21,-100],4.5,6.64],
    ['tempest west',[430,15.5,-90],[430,15.5,-103],5.4,7.66],
    ['tempest drum',[451,21,-112],[442,21,-112],2.33,5],
    ['orrery window reveal',[241,4.4,LAKE_AXIS],[241,4.4,-102],4.84,4.89],
    ['orrery outer wall',[241,3.61,LAKE_AXIS],[241,3.61,-102],4.43,4.53],
    ['quay rear',[-157,2,12],[-161,2,12],1.15,1.56],
    ['tempest wall',[460,23,-107],[452,23,-107],2.48,2.97],
  ]){
    const hit=trace(a,b);
    record('walls',id,{a,b,near,far,hit},!!hit&&hit.d>=near&&hit.d<=far);
  }
  // Include the seams at every transition. A flat ray only tells us a floor is
  // present. A vertical one also catches missing slabs, steps and sunken feet.
  const check=(id,x,z)=>{
    const expected=strongholdFloor(x,z);
    assert(Number.isFinite(expected));
    const hit=trace([x,expected+.41,z],[x,expected-.45,z]);
    const delta=hit?round(hit.position[1]-expected):null;
    record('floors',id,{x,z,expected:round(expected),delta,hit},hit!==null&&Math.abs(delta)<.087);
  };
  for(const x of [-132.9,-135.87,-136.18,-136.32,-136.48,-137,-138.3,-138.47,-139,-140.4,-140.93,-141.4,-142.22,-142.62,-143.7,QUAY_HALL.x])
    check('quay paving',x,10.14);
  for(const z of [-90,-91.6,-93.26,-94.44,-94.91,-95.11,-95.85,-96.4,-97.5,-98.14,-98.6,-99.54,-99.68,-100.3,-104,STORM_HALL.z])
    check('tempest paving',468.29,z);
  for(const x of [275.65,268,253,246.07,245.89,245.25,244.3,243.42,243.26,242,240])
    check('orrery paving',x,LAKE_AXIS+.15);
  for(let i=0;i<LAKE_PATH.count;i++){
    const z=LAKE_PATH.near+(i+.5)*LAKE_PATH.depth;
    for(const offset of [-1.73,0,1.73])check('shore stair '+i,bankTurn(z)+offset,z);
  }
  for(const [x,z] of [[275.78,LAKE_AXIS],[278.3,LAKE_AXIS],[279.95,LAKE_AXIS+2],[278.3,LAKE_PATH.near-.2]])
    check('shore landing',x,z);
  const {SUMMIT,SUN_DIAL}=await load('heroSites');
  for (const side of [-1,1]){
    const spot=new THREE.Vector3(side*SUN_DIAL.x,1.86,SUN_DIAL.z).applyMatrix4(summit.matrixWorld);
    const a=spot.toArray(),b=[spot.x,spot.y,spot.z+2.7];
    const hit=trace(b,a);
    record('walls','chapel plinth '+side,{a,b,hit},!!hit&&hit.d>1.5&&hit.d<2.2);
  }
  const {PineAndCrystalGroves}=await load('macroTerrain');
  for (const compact of [true,false]) {
    const groves=new PineAndCrystalGroves(compact);
    groves.group.updateMatrixWorld(true);
    let count=0;
    const obstacles=[],mt=new THREE.Matrix4(),p=new THREE.Vector3();
    groves.group.traverse(o=>{
      if(!o.isInstancedMesh)return;
      for(let n=0;n<o.count;n++){
        o.getMatrixAt(n,mt);
        p.setFromMatrixPosition(mt.premultiply(o.matrixWorld));count++;
        if((p.x-SUMMIT.x)**2+(p.z-SUMMIT.z)**2 < 18**2 ||
          Math.abs(p.x-468)<24.4&&p.z>-118&&p.z<-91 ||
          Math.abs(p.z-LAKE_AXIS)<1.97&&p.x>231&&p.x<280)
            obstacles.push(p.toArray().map(round));
      }
    });
    record('walls','garden clear of halls '+compact,{count,obstacles},count>50&&obstacles.length===0);
    groves.dispose();
  }
  grand.dispose();
  terrain.dispose();
  console.log('Mesh checks',report.entrances.length,report.walls.length,report.floors.length,'failed',report.failed.length);
  if(report.failed.length)process.exitCode=1;
} finally {
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
