// Production collisions, both terrain grids. Validate the drawn triangles
// independently from the walk controller and compare approach / return.
import {createWorldServer} from './world-test-server.mjs';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const out=process.argv[2];
assert(out,'node scripts/qa/lodge-walk.mjs FILE');
const vite=await createWorldServer();
const load=file=>vite.ssrLoadModule('/world/'+file+'.ts');
const report={runs:[],failed:[]};
try{
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {MacroContinentTerrain,PineAndCrystalGroves,BossCombatArenas,SectorWarpGates}=await load('render/macroTerrain');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  const {AdventureCommons}=await load('render/AdventureCommons');
  const {SanctuaryPortals}=await load('render/SanctuaryPortals');
  const {ExpeditionVistas}=await load('render/ExpeditionVistas');
  const {GorgeRockRims}=await load('render/GorgeRockRims');
  const {WORLD_ISLANDS}=await load('graph/worldContent');
  const {WORLD_NPCS}=await load('rpg/rpgContent');
  const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
  const {SANCTUARIES}=await load('rpg/sanctuaries');
  const {LODGES,deskAt,hitsLodge,crowdsLodge,PORCH_EDGE,LANDING}=await load('render/lodgeSites');
  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
  })};
  const point=p=>p.toArray().map(n=>+n.toFixed(3));
  for(const compact of [false,true]){
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround=renderedGround(terrain.group);
    const commons=new AdventureCommons(visibleGround,compact);
    const env=[
      new ExpeditionVistas(EXPEDITION_PLACES,visibleGround),new GorgeRockRims(visibleGround,compact),
      new SanctuaryPortals(true,compact),new BossCombatArenas(true),new SectorWarpGates(true)
    ];
    const obstacles=[
      ...WORLD_ISLANDS.map(a=>({x:a.position[0],z:a.position[2],radius:a.kind==='terrain'?a.size*.85:16})),
      ...commons.obstacles,...WORLD_NPCS.map(n=>({x:n.position[0],z:n.position[2],radius:.62})),
      ...env.flatMap(o=>o.obstacles)
    ];
    const camera=new THREE.PerspectiveCamera(49,compact?844/390:16/9,.1,1500);
    const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,visibleGround});
    actor.setExclusions(obstacles);
    commons.group.updateMatrixWorld(true);
    const rows=[];
    const old=new PineAndCrystalGroves(false,[],visibleGround,SANCTUARIES);
    const grove=new PineAndCrystalGroves(false,[],visibleGround,SANCTUARIES,crowdsLodge);
    assert.ok(old.crowns.length);
    assert.equal(grove.crowns.length,old.crowns.length);
    const moved=[];
    for(const [i,t] of grove.crowns.entries()){
      const b=old.crowns[i];
      assert.equal(b.s,t.s);
      assert.equal(b.yaw,t.yaw);
      if(t.x!==b.x || t.z!==b.z)moved.push({from:[b.x,b.z],to:[t.x,t.z],scale:t.s});
    }
    report.runs.push({compact,rows,trees:grove.crowns.length,moved});
    for(const a of LODGES){
      const {id,x,z,at,half,d,yaw,floor,counter,foot}=a;
      const row={id,tests:[]};
      rows.push(row);
      const check=(what,ok,actual)=>{
        row.tests.push({what,ok:!!ok,actual});
        if(!ok){report.failed.push({id,what,compact,actual});console.log(id,compact,what,JSON.stringify(actual).slice(0,169));}
      };
      const local=p=>[(p.x-x)*a.c-(p.z-z)*a.s,(p.z-z)*a.c+(p.x-x)*a.s];
      const cluster=commons.group.getObjectByName(a.lake?'mirror-lodge':'camp-'+a.sector);
      const vec=(u,h,v)=>{
        const [px,pz]=at(u,v);
        return new THREE.Vector3(px,floor+h,pz);
      };
      const ray=(start,to)=>{
        const r=new THREE.Raycaster(start,to.clone().sub(start).normalize(),.008,start.distanceTo(to));
        return r.intersectObject(cluster,true)[0];
      };
      const crowded=grove.crowns.filter(t=>{
        const [u,v]=local(t);
        return Math.hypot(Math.max(0,Math.abs(u)-half),Math.max(0,Math.abs(v)-d))<5.6*t.s;
      });
      check('crown clearance',!crowded.length,crowded.map(t=>[t.x,t.z,t.s]));
      if(a.lake)for(const s of [-1,1])for(const t of [.15,.5,.85]){
        const v=d+LANDING+a.stairRun*t, h=(a.apron-floor)*t+.87;
        const hit=ray(vec(0,h,v),vec(2*s,h,v));
        const canStep=actor.restoreGroundPosition(...at(PORCH_EDGE*s,v),yaw);
        check('handrail '+s+','+t,!!hit&&!canStep,hit&&point(hit.point));
      }
      const front=d+1.48;
      for(const u of [-.48,0,.48])for(const h of [.30,1.82]){
        const hit=ray(vec(u,h,front),vec(u,h,0));
        check('threshold '+u+','+h,!hit,hit&&point(hit.point));
      }
      for(const [u,v] of [[-half,0],[half,0],[0,-d],[half-.8,d],[-half+.8,d],[0,counter]]){
        const h=v===counter?.8:1.46;
        const hit=ray(vec(0,h,0),vec(u*1.2,h,v*1.2));
        check('wall '+u+','+v,!!hit&&!actor.restoreGroundPosition(...at(u,v),yaw),hit&&point(hit.point));
      }
      for(const v of [0,d-.21,d+.4, ...Array.from({length:a.steps},(_,i)=>d+.56+a.stairRun*(i+.5)/a.steps)]){
        const hit=ray(vec(.4,.9,v),vec(.4,-5,v));
        const ok=actor.restoreGroundPosition(...at(.4,v),yaw);
        const gap=hit?.point.y-actor.getPlayerPosition().y;
        check('floor '+v,ok&&hit&&Math.abs(gap)<.079,{ok,gap,at:hit&&point(hit.point)});
      }
      const approach=at(0,foot+2.1);
      const restored=actor.restoreGroundPosition(...approach,yaw);
      check('public approach',restored,approach);
      if(!restored)continue;
      for(const sign of [1,-1]){
        actor.setCameraView(.12,6);
        let step=0,side=0,maxTilt=0;
        for(let i=0;i<274;i++){
          const from=actor.getPlayerPosition();
          actor.setMoveInput(0,sign);
          actor.update(1/60);
          const end=actor.getPlayerPosition();
          const [u,v]=local(end);
          step=Math.max(step,Math.abs(end.y-from.y));
          side=Math.max(side,Math.abs(u));
          maxTilt=Math.max(maxTilt,Math.abs(camera.position.y-end.y));
          if(sign===1?v<counter+1.42:v>foot+.79)break;
        }
        actor.releaseControls();
        const p=actor.getPlayerPosition();
        const desk=deskAt(p.x,p.z);
        const [u,v]=local(p);
        check(sign===1?'arrived':'returned',side<.04&&step<.26&&
          (sign===1?desk===a&&Math.abs(floor-p.y)<.07:v>foot+.7&&!desk),{u,v,step,side,maxTilt});
        if(sign===1){
          const canFly=actor.startGlide(35);
          if(canFly)actor.cancelCompanionFlight();
          const arc=actor.startCompanionFlight(28);
          if(arc)actor.cancelCompanionFlight();
          check('no launch through rafters',!canFly&&!arc,{canFly,arc});
          check('restore desk',actor.restoreGroundPosition(p.x,p.z,yaw)&&deskAt(p.x,p.z)===a,point(p));
        }
      }
      const clips=[];
      let probes=0,short=0;
      for(const v of [0,d-.58,d+.72])for(let i=0;i<12;i++){
        if(!actor.restoreGroundPosition(...at(0,v),yaw+i*Math.PI/6)){
          check('orbit ground',false,v);continue;
        }
        for(const tilt of [-.18,.14,.76]){
          actor.setCameraView(tilt,11);
          actor.update(1/30);
          const head=actor.getVisualPlayerPosition(new THREE.Vector3());
          head.y+=1.58;
          const lens=camera.position;
          if(head.distanceTo(lens)<.40)short++;
          for(let j=1;j<=22;j++){
            const t=head.clone().lerp(lens,j/22);
            if(hitsLodge(t.x,t.z,.07,t.y)){
              clips.push({v,i,tilt,pos:point(t)});break;
            }
          }
          probes++;
        }
      }
      check('camera',probes===108&&!short&&!clips.length,{short,probes,clips});
      for(const [u,v] of [[0,-d],[half,0],[0,counter]]){
        const recovered=actor.recoverCheckpoint(...at(u,v),yaw,()=>true,()=>false);
        const q=actor.getPlayerPosition();
        check('old save '+u+','+v,!!recovered&&!hitsLodge(q.x,q.z,.449),point(q));
      }
    }
    grove.dispose();old.dispose();actor.dispose();commons.dispose();terrain.dispose();
    for(const o of env)o.dispose?.();
  }
  report.count=report.runs.flatMap(r=>r.rows.flatMap(s=>s.tests)).length;
  console.log('checks',report.count,'failed',report.failed.length);
  assert.equal(report.failed.length,0);
  report.passed=true;
}finally{
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
