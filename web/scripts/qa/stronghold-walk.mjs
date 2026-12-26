// Replay the game controller from fixed public approaches. --record is for
// measuring the previous checkout only. A normal run enforces all checks.
import {createServer} from 'vite';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const out = process.argv[2];
assert(out, 'node scripts/qa/stronghold-walk.mjs FILE [--record]');
const record = process.argv.includes('--record');
const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const load = file => vite.ssrLoadModule('/src/world/render/'+file+'.ts');
const report = {record,runs:[],failed:[]};
try {
  const {GroundTravelController} = await load('GroundTravelController');
  const {sampleContinentHeight:H,MacroContinentTerrain} = await load('macroTerrain');
  const {computeLook} = await load('look');
  const {renderedGround} = await load('renderedGround');
  const {AdventureCommons} = await load('AdventureCommons');
  globalThis.window = new EventTarget();
  globalThis.document = {createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
  })};
  const point = p => p.toArray().map(n=>+n.toFixed(3));
  report.eastBank=Array.from({length:49},(_,i)=>[238+i,+H(238+i,-94.6).toFixed(3)]);
  for(const compact of [false,true]){
    const terrain = new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround = renderedGround(terrain.group);
    const commons = new AdventureCommons(visibleGround,compact);
    const camera = new THREE.PerspectiveCamera(49,compact?844/390:16/9,.1,1500);
    const actor = new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,visibleGround});
    actor.setExclusions(commons.obstacles);
    const rows=[];
    report.runs.push({compact,rows});
    const exercise=(id,start,steps)=>{
      const row={id,start,segments:[],passed:false};
      rows.push(row);
      if(!actor.restoreGroundPosition(...start,0)){row.reason='approach unavailable';return;}
      for(const [tx,tz,wall=false] of steps){
        const from = actor.getPlayerPosition();
        const part={from:point(from),target:[tx,tz],wall,camera:[],highestStep:0};
        row.segments.push(part);
        const frames=Math.ceil(Math.hypot(tx-from.x,tz-from.z)/.04)+60;
        let still=0;
        for(let i=0;i<frames;i++){
          const here=actor.getPlayerPosition();
          const x=tx-here.x,z=tz-here.z,d=Math.hypot(x,z);
          if(d<.005)break;
          actor.setMoveInput(x/Math.max(.09,d),-z/Math.max(.09,d));
          actor.update(1/60);
          const next=actor.getPlayerPosition();
          part.highestStep=Math.max(part.highestStep,Math.abs(next.y-here.y));
          if(i%15===0)part.camera.push([i,point(next),point(camera.position)]);
          still=next.distanceTo(here)<1e-6?still+1:0;
          if(still>12)break;
        }
        actor.releaseControls();
        const p=actor.getPlayerPosition();
        part.end=point(p);
        const distance=Math.hypot(p.x-tx,p.z-tz);
        part.gap=+distance.toFixed(3);
        part.passed=wall?distance>.4&&p.distanceTo(from)>.3:distance<.02;
        if(!part.passed)return;
      }
      row.passed=true;
    };
    exercise('harbor-in-and-out',[-121,10],[[-151,10],[-121,10]]);
    exercise('harbor-jamb',[-130,10],[[-131,10],[-135,10],[-135,15,true]]);
    exercise('storm-rear-wall',[461,-123],[[461,-117,true]]);
    exercise('storm-east-wing',[506,-89],[[506,-100,true]]);
    exercise('storm-west-wing',[430,-90],[[430,-103,true]]);
    exercise('storm-drum',[451,-112],[[442,-112,true]]);
    exercise('storm-in-and-out',[468,-76],[[468,-110],[468,-76]]);
    exercise('lake-in-and-out',[277,-94.6],[[240.25,-94.6],[277,-94.6]]);
    exercise('summit-east-room',[12,-92],[[19,-92],[12,-92]]);
    if(!record){
      const {hitsStronghold,strongholdRoof,LAKE_PATH,LAKE_AXIS,bankTurn,pathLength}=await load('strongholdSites');
      const stairPath=Array.from({length:LAKE_PATH.count+1},(_,i)=>{
        const z=LAKE_PATH.near+i*LAKE_PATH.depth;
        return [bankTurn(z),z];
      });
      const bank=[bankTurn(LAKE_PATH.near+pathLength),LAKE_PATH.near+pathLength+1];
      exercise('lake-stair-and-return',[278.3,LAKE_AXIS],[...stairPath,bank,...[...stairPath].reverse(),[278.3,LAKE_AXIS]]);
      exercise('summit-amber-pedestal',[19.68,-92],[[19.68,-98,true]]);
      exercise('summit-blue-pedestal',[4.7,-92],[[4.7,-99,true]]);
      exercise('summit-west-room',[12,-92],[[5,-92],[12,-92]]);
      exercise('summit-through-aisle',[12,-78],[[12,-110],[12,-78]]);
      const {hitsHeroStructure}=await load('heroSites');
      const test=(id,passed,details)=>{
        rows.push({id,passed,...details,segments:[]});
      };
      for(const [name,x,z,yaw,axis,max,min] of [
        ['quay-jamb',-135,10,Math.PI,'z',12.04,11.03],
        ['quay-back',-155,12.66,Math.PI/2,'x',-157,-157.98],
        ['storm-corner',475,-106,-Math.PI/2,'x',478.31,477.25],
        ['storm-entrance',476,-86,0,'z',-88.16,-89.59],
        ['lake-balustrade',263,-94.6,Math.PI,'z',-93.2,-94.20],
        ['lake-pier',240.97,-94.6,0,'z',-96.14,-96.82],
        ['lake-side',238,-96.22,0,'z',-97.44,-98.67],
        ['summit-east',20,-92,-Math.PI/2,'x',23.5,22.1],
      ]){
        for(const mode of ['sprint','dodge','mounted']){
          actor.releaseControls();
          assert(actor.restoreGroundPosition(x,z,yaw),name);
          if(mode==='mounted')assert(actor.setRiding(true));
          if(mode==='sprint')actor.setSprintInput(true);
          actor.setMoveInput(0,1);
          let clipped=0, hits=0;
          for(let i=0;i<58;i++){
            if(mode==='dodge'&&i===2)assert(actor.dodge());
            actor.update(i%4===0?.18:1/20);
            const p=actor.getPlayerPosition(),eye=camera.position;
            if(hitsStronghold(p.x,p.z,.449)||hitsHeroStructure(p.x,p.z,.449))hits++;
            if(hitsStronghold(eye.x,eye.z,.08,eye.y)||hitsHeroStructure(eye.x,eye.z,.08))clipped++;
          }
          actor.setRiding(false);
          actor.releaseControls();
          const p=actor.getPlayerPosition();
          test(name+'-'+mode,p[axis]>=min&&p[axis]<=max&&!hits&&!clipped,
            {end:point(p),axis,min,max,hits,clipped});
        }
      }
      for(const [name,x,z] of [['quay',-151,10],['orrery',240.7,-94.6],['tempest',468,-109],['summit',19,-92]]){
        let clips=0,short=0,probes=0,exitBlocked=0;
        for(let i=0;i<24;i++){
          const yaw=i*Math.PI/12;
          assert(actor.restoreGroundPosition(x,z,yaw));
          for(const tilt of [-.18,.14,.76]){
            actor.setCameraView(tilt,11);
            actor.update(1/30);
            const head=actor.getVisualPlayerPosition(new THREE.Vector3());
            head.y+=1.58;
            const eye=camera.position;
            if(head.distanceTo(eye)<.45)short++;
            const pos=head.clone();
            for(let j=1;j<=18;j++){
              pos.lerpVectors(head,eye,j/18);
              if(hitsStronghold(pos.x,pos.z,.08,pos.y)||hitsHeroStructure(pos.x,pos.z,.08)){
                clips++;
                break;
              }
            }
            probes++;
          }
        }
        if(actor.startGlide(35)){
          exitBlocked++;
          actor.cancelCompanionFlight();
        }
        test(name+'-camera',!clips&&!short&&!exitBlocked,{probes,clips,short,exitBlocked});
      }
      for(const [name,x,z,yaw] of [
        ['quay',-135,13.4,Math.PI/2],['storm',460,-91.5,0],['summit',15.54,-95.6,0],['lake',238,-94.6,Math.PI/2],
      ]){
        const embedded=actor.restoreGroundPosition(x,z,yaw);
        const restored=actor.recoverCheckpoint(x,z,yaw,()=>true,()=>false);
        const feet=actor.getPlayerPosition();
        const usable=restored&&!hitsStronghold(feet.x,feet.z,.449)&&!hitsHeroStructure(feet.x,feet.z,.449);
        test('legacy-'+name,!embedded&&usable,{embedded,restored,feet:point(feet)});
      }
      for(const [name,x,z,yaw] of [
        ['quay',-118,10,Math.PI/2],['storm',468,-77,0],['summit',12,-73,0],['lake',258,-94.6,Math.PI/2]
      ]){
        actor.releaseControls();
        actor.setCameraView(.12,7);
        assert(actor.restoreGroundPosition(x,z,yaw));
        const started=actor.startGlide(35);
        actor.setMoveInput(0,1);
        let clips=0, descent;
        for(let i=0;i<250&&actor.gliding;i++){
          if(i===115){
            descent=actor.getPlayerPosition();
            actor.landGlide();
          }
          actor.update(1/30);
          const p=actor.getPlayerPosition();
          // The walker sees a two-dimensional exclusion even above the vane.
          // Air travel must clear the actual roof, including when descending.
          const roof=strongholdRoof(p.x,p.z,0,H);
          if(p.y<roof-.001 || (hitsHeroStructure(p.x,p.z,0) && p.y<H(p.x,p.z)+19-.001))clips++;
        }
        actor.releaseControls();
        const p=actor.getPlayerPosition();
        const checkpoint=actor.getCheckpointPosition(new THREE.Vector3());
        const drift=descent ? Math.hypot(p.x-descent.x,p.z-descent.z) : Infinity;
        const travel=Math.hypot(x-p.x,z-p.z);
        // A landing above a roof or in the sea must leave a usable dry save.
        const done=started&&!actor.gliding&&!clips&&travel>30&&drift<.001&&
          actor.restoreGroundPosition(checkpoint.x,checkpoint.z,yaw);
        test('glide-'+name,done,{started,clips,feet:point(p),drift,travel,checkpoint:point(checkpoint)});
      }
    }
    for(const row of rows){
      if(!row.passed) report.failed.push([compact,row.id]);
      console.log(compact,row.id,row.passed,row.segments.map(s=>s.end));
    }
    actor.dispose();
    commons.dispose();
    terrain.dispose();
  }
  if(!record)assert.deepEqual(report.failed,[]);
} finally {
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
