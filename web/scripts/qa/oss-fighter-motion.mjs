// CPU only. node --single-threaded scripts/qa/oss-fighter-motion.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes, createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { web: { type: 'string' } } });
const web = resolve(values.web ?? fileURLToPath(new URL('../../', import.meta.url)));
const src = pathToFileURL(resolve(web, 'src') + '/').href;
const require = createRequire(resolve(web, 'package.json'));
const T = require('three');
const read = url => readFileSync(url, 'utf8');
const local = new URL('../../src/world/combat/ActionFighters.ts', import.meta.url);
// Run the shipped public meshes and controllers. Replace renderer-only
// dependencies and persistence. Terrain samples are supplied by the court.
const fixtures = {
  'world/nodes/assetRegistry.ts':'export const ASSET_TIER="oss", getHdModel=()=>undefined, getHdModels=()=>[];',
  'world/render/macroTerrain.ts': 'export const WATER_LEVEL=-20, sampleContinentHeight=()=>0',
  'world/render/pbrMaterials.ts': 'export const getGroundContactAoTexture=()=>null',
  'scene3d/shared/studioKit.ts': 'export function getGlowOrbTexture(){return null} ' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'world/render/painterly/worldUniforms.ts': 'export function sampleWorldWind(out){return out.set(0,0,0)}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three";export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/painterly/globalAir.ts': 'export function patchPainterlyAir(){}',
  'world/render/lodgeSites.ts': 'export function guideLodgeCompanion(){} export function hitsLodge(){return false} export function nearLodge(){return false}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){}',
};

const hooks=registerHooks({
  resolve(id, ctx, next) {
    // Use one set of Three constructors for all meshes and instanceof checks.
    if (id === 'three') return { url: pathToFileURL(require.resolve(id)).href, shortCircuit: true, format:'commonjs' };
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id,ctx);
    if (!id.endsWith('.json') && !id.endsWith('.ts')) id += '.ts';
    return { url:id, shortCircuit:true, format:'module', importAttributes:{} };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src)) return next(url,ctx);
    const key = url.slice(src.length);
    const input = fixtures[key] ? '' : read(key === 'world/combat/ActionFighters.ts' && existsSync(local) ? local : new URL(url));
    const source = fixtures[key] ?? (key.endsWith('.json') ? 'export default ' + input :
      stripTypeScriptTypes(input, {mode:'transform'}));
    return { shortCircuit:true, format:'module', source };
  },
});

const load = name => import(src + 'world/' + name + '.ts');
const { ActionFighters } = await load('combat/ActionFighters');
const { WORLD_ENEMIES: enemies } = await load('rpg/rpgContent');
const { MODEL_COMPANIONS: companions } = await load('rpg/modelCompanions');
const { EXPANDED_SPECIES: wild } = await load('rpg/petStats');
const elites = JSON.parse(read(resolve(web,'src/world/rpg/sanctuaryContent.json'))).map(room=>room.eliteEnemy);
const seed = ({id, name, element, archetype}) => ({id, name, element:element ?? '风', hp:100, max:100, archetype});
const team = [...companions, ...wild].map(seed);
const foes = [...enemies,...elites].map(seed);
const game = { evolutionStages:{}, completed:{}, roster:{instances:[]} };
const body = (team, sign) => ({team, active:0, dx:0, dz:-sign, x:0, z:4*sign, moving:false, cast:null,
  dodge:0, stun:0, recovery:0});

const {enemyMoves}=await load('combat/actionAI');
hooks.deregister();
const match={team,foes,mode:'field',seed:37};
const stats={actors:0,bosses:0,poses:0,pauses:0};
const max=(key,v)=>{assert.ok(Number.isFinite(v),key);stats[key]=Math.max(stats[key]??0,v);};
assert.deepEqual([companions.length,wild.length,enemies.length,elites.length],[13,87,15,4]);

function check(compact) {
  const dt=compact?1/30:1/60, ground=compact?(x,z)=>.036*x+.021*z:()=>0;
  const pair=new ActionFighters(match,game,compact,ground,ground);
  const state={player:body(team,1),foe:body(foes,-1)};
  function step(delta=dt,ally) {
    pair.update(state,delta,false,ally);
    pair.group.updateMatrixWorld(true);
    stats.poses++;
  }
  const hold=seconds=>{for(let i=0;i<Math.ceil(seconds/dt);i++)step();};
  for(const side of ['foe','player']) {
    const party=side==='foe'?foes:team;
    for(const [index,unit] of party.entries()){
      const f=state[side]=body(party,side==='foe'?-1:1);
      f.active=index;
      step();
      const slot=pair.group.getObjectByName('arena-'+side);
      const pivot=slot.children[1],actor=pivot.children[0];
      const hull=pair.hull(side),radius=pair.radius(side);
      const boss=side==='foe'&&enemies[index]?.isBoss;
      const hit=()=>pair.event({kind:'hit',side});
      hold(.42);
      const height=pair.height(side), nodes=[];
      actor.traverseVisible(node=>{if(node.isMesh||node.isBone||node===actor)nodes.push(node);});
      assert.ok(height>0 && nodes.length>1 && pair.ready);
      const snap=()=>nodes.map(n=>({
        p:n.getWorldPosition(new T.Vector3()),
        q:n.getWorldQuaternion(new T.Quaternion()).normalize(),
        s:n.scale.clone(),
      }));
      function measure(kind,apply) {
        const before=snap();
        apply();
        const after=snap();
        let angle=0,travel=0;
        for(let i=0;i<nodes.length;i++){
          angle=Math.max(angle,before[i].q.angleTo(after[i].q));
          travel=Math.max(travel,before[i].p.distanceTo(after[i].p)/height);
          if(kind==='pause')assert.ok(before[i].s.equals(after[i].s),'Scale changed while paused');
        }
        max(kind+'Rad',angle);
        max(kind+'Heights',travel);
        if(kind==='pause') {
          stats.pauses++;
          assert.ok(angle<1e-6 && travel<1e-6,unit.id+' pause drift');
        } else if(kind==='turn') {
          assert.ok(angle<.65,unit.id+' instant reversal');
        } else {
          // Straddle the cut by 1 ms. Even a fast limb should travel
          // less than three percent of the actor's height in that time.
          assert.ok(angle<.06 && travel<.03,unit.id+' '+kind+' '+angle+' rad, '+travel+' heights');
        }
      }
      const pause=ally=>measure('pause',()=>{for(let i=0;i<3;i++)step(0,ally);});
      for(let i=0;i<Math.ceil(.2/dt);i++) {
        f.moving=true;
        f.z+=f.dz*4.2*dt;
        step();
      }
      assert.equal(slot.userData.action,'move');
      pause();
      measure('stop',()=>{f.moving=false;step(.001);});
      hold(.31);
      assert.equal(slot.userData.action,'idle');
      const yaw=pivot.getWorldQuaternion(new T.Quaternion()).normalize();
      measure('turn',()=>{f.dz*=-1;step();});
      assert.ok(Math.abs(Math.cos(slot.rotation.y)-f.dz)<1e-6,'Simulation bearing changed');
      hold(.36);
      assert.ok(yaw.angleTo(pivot.getWorldQuaternion(new T.Quaternion()).normalize())>3.1,
        'Rendered actor never completed the turn');

      const neutral=snap();
      measure('hit',()=>{hit();step(.001);});
      hold(.09);
      assert.equal(slot.userData.action,'hit');
      assert.ok(snap().some(({q},i)=>q.angleTo(neutral[i].q)>.025),'Missing recoil');
      measure('repeat',()=>{hit();step(.001);});
      hold(.40);
      assert.equal(slot.userData.action,'idle');
      const move=boss?enemyMoves(unit)[0]:{shape:'arc',windup:.46,recovery:.49,power:1.4};
      f.cast={move,elapsed:0};
      for(let i=0;i<Math.ceil(.63*move.windup/dt);i++){
        f.cast.elapsed=i*dt;
        step();
      }
      // The rigid boss windup formerly dropped straight from full load to
      // zero at 64 percent of its windup. Keep both sides of that boundary.
      f.cast.elapsed=.639*move.windup;
      step();
      measure('cross',()=>{f.cast.elapsed=.641*move.windup;step(.001);});
      for(let t=.641*move.windup+dt;t<.92*move.windup;t+=dt){f.cast.elapsed=t;step();}
      f.cast.elapsed=.92*move.windup;
      step();
      measure('cancel',()=>{hit();f.cast=null;f.stun=.86;step(.001);});
      assert.equal(slot.userData.action,'break');
      for(let i=0;i<Math.ceil(.10/dt);i++){f.stun-=dt;step();}
      pause();
      f.stun=0;
      hold(.36);
      assert.equal(slot.userData.action,'idle');
      if(side==='player'){
        // On the flank a stopped ally normally aims at the enemy instead
        // of its last step direction. A pause must preserve that final step.
        const ally={x:f.x,z:f.z};
        for(let i=0;i<4;i++){ally.x+=dt*4;step(dt,ally);}
        pause(ally);
        assert.ok(Math.abs(slot.position.x-ally.x)<1e-6);
      }
      assert.equal(pair.hull(side),hull);
      assert.equal(pair.radius(side),radius);
      assert.equal(slot.userData.active,index);
      stats.actors++;
      if(boss)stats.bosses++;
    }
  }
  pair.dispose();
  assert.equal(pair.group.children.length,0);
}
check(false);
check(true);
assert.equal(stats.actors,238);
assert.equal(stats.bosses,6);
console.log('OSS battle motion PASS',JSON.stringify(stats));
