// Node-side mesh and collision audit. Texture draws are intentionally inert.
// Use sanctuary-traversal.mjs for rendered play, combat and checkpoints.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import {createServer} from 'vite';

const out=process.argv[2];
assert(out,'node scripts/qa/realm-footings.mjs output.json');
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  appType:'custom',publicDir:false,optimizeDeps:{noDiscovery:true,include:[]}});
const report={rows:[],failed:[],passed:false};
const load=name=>vite.ssrLoadModule('/src/world/render/'+name+'.ts');
try{
  const {GroundTravelController}=await load('GroundTravelController');
  const {SanctuaryStage}=await load('SanctuaryStage');
  globalThis.window=new EventTarget();
  const gradient=()=>({addColorStop(){}});
  globalThis.document={createElement(tag){
    assert.equal(tag,'canvas');
    return {getContext:()=>({createRadialGradient:gradient,createLinearGradient:gradient,fillRect(){}})};
  }};
  const actor=new GroundTravelController({camera:new THREE.PerspectiveCamera(),domElement:new EventTarget(),
    reduceMotion:false,visibleGround:()=>0});
  for(const id of ['dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins']){
    for(const compact of [false,true]){
      const stage=new SanctuaryStage(id,false,compact,compact);
      for(const step of stage.assemble())void step;
      stage.group.updateMatrixWorld(true);
      const cfg=stage.travelConfig;
      const [sx,,sz]=stage.spawnPoint;
      actor.enterSanctuaryMode(cfg,sx,sz);
      const row={id,compact,fittings:stage.fittings.length,checks:0,hits:0,states:[]};
      report.rows.push(row);
      const check=(label,ok)=>{row.checks++;if(!ok)report.failed.push([id,compact,label])};
      check('missing fixtures',row.fittings>0);
      const probe=label=>{
        const applied=stage.buildExclusions();
        actor.updateSanctuaryExclusions(applied);
        row.states.push({label,count:applied.length});
        for(const [i,p] of stage.fittings.entries()){
          const {x,z,footing}=p;
          check(label+' solid '+i,!actor.isFree(x,z));
          if(footing)for(const a of [-1,1])for(const b of [-1,1]){
            check(label+' corner '+i,!actor.isFree(x+a*footing.halfX,z+b*footing.halfZ));
          }
          // Ask the real landing code to recover an old save inside a post.
          actor.putFeetOnLand(x,z);
          check(label+' save '+i,actor.isFree(actor.feet.x,actor.feet.z)&&cfg.isWalkable(actor.feet.x,actor.feet.z));
        }
        for(const p of [stage.exitPortalPos,stage.clearPortalPos]){
          check(label+' portal '+p.z,actor.isFree(p.x,p.z)&&cfg.isWalkable(p.x,p.z));
        }
      };
      const masonry=[];
      stage.group.traverseVisible(o=>{if(o.isMesh&&o.material&&!o.material.transparent)masonry.push(o)});
      for(const [i,p] of stage.fittings.entries()){
        const ray=new THREE.Raycaster(new THREE.Vector3(p.x,2.95,p.z+2.2),new THREE.Vector3(0,-.65,-1).normalize(),0,4.3);
        const hits=ray.intersectObjects(masonry,false).filter(h=>Math.abs(h.point.z-p.z)<2&&h.point.y>.75);
        check('mesh '+i+' at '+p.x+','+p.z,hits.length>0);
        if(hits.length)row.hits++;
      }
      probe('arrival');
      for(const wall of stage.barriers.filter(b=>b.kind==='assist')){
        if(id==='dawn-cavern'){
          const visible=new THREE.Raycaster(new THREE.Vector3(0,1.57,wall.z+4.1),new THREE.Vector3(0,0,-1));
          const surfaces=visible.intersectObject(wall.mesh,true);
          const rock=surfaces.find(h=>h.object.name==='fault-rock');
          const core=surfaces[0];
          const gap=rock?.point.z-core?.point.z;
          (row.locks??=[]).push({id:wall.id,first:core?.object.name,rock:rock?.point.z,offset:-gap});
          check('facing crystal '+wall.id,core?.object.name==='rune-heart'&&gap<0&&gap>-.98);
          for(const part of wall.mesh.children){
            const box=new THREE.Box3().setFromObject(part);
            check('attached '+part.name,box.max.z<wall.z+2.3&&box.min.z>wall.z-2.3);
          }
        }
        check('wall '+wall.id,!actor.isFree(0,wall.z));
        check('assist '+wall.id,!!stage.tryAssistBreak(new THREE.Vector3(0,1,wall.z+4.1)));
      }
      probe('opened');
      for(let z=cfg.bounds.minZ;z<=cfg.bounds.maxZ;z+=.5){
        if(cfg.isWalkable(0,z))check('through '+z,actor.isFree(0,z));
      }
      stage.resetForRetry(false);
      probe('reset');
      check('reset count',row.states[0].count===row.states[2].count);
      stage.dispose();
    }
  }
  actor.dispose();
  console.log('posts',report.rows.map(r=>r.hits),'checks',report.rows.reduce((sum,r)=>sum+r.checks,0),
    'failed',report.failed.length,report.failed.slice(0,4));
  assert.equal(report.failed.length,0);
  report.passed=true;
}finally{
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
