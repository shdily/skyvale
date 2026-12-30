// Node 24+, from web/: node --single-threaded scripts/qa/action-fighters.mjs
// Public meshes and motion are real. The HD pass checks the lease/clip
// protocol with synthetic contract data. The optional --manifest argument
// checks registration and clip names only. No GLB files are opened.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes, createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { web: { type: 'string' }, manifest: {type:'string'} } });
const web = resolve(values.web ?? fileURLToPath(new URL('../../', import.meta.url)));
const src = pathToFileURL(resolve(web, 'src') + '/').href;
const require = createRequire(resolve(web, 'package.json'));
const T = require('three');
const read = url => readFileSync(url, 'utf8');
const local = new URL('../../src/world/combat/ActionFighters.ts', import.meta.url);
const registry = new Map(), leases = new Set(), warmed = new Set();
const clips = new Set();
let acquired = 0, released = 0;
globalThis.arenaTest = {
  registry,
  prepare(id) { warmed.add(id); return Promise.resolve(); },
  acquire(id, parent) {
    const model = registry.get(id);
    if (!model || id === globalThis.arenaTest.failKey) return;
    const root = new T.Group();
    root.visible = false;
    parent.add(root);
    let sample;
    const handle = {
      id, root, ready: Promise.resolve(), setGroundSampler(fn) { sample = fn; },
      update(dt, clip, distance, speed, phase) {
        assert(leases.has(handle));
        assert(model.clips.includes(clip));
        assert(Number.isFinite(dt) && dt >= 0 && speed >= 0);
        assert.equal(sample(9, -4), 0);
        assert.equal(distance, undefined);
        if (phase !== undefined) assert(phase >= 0 && phase <= 1);
        clips.add(clip);
        handle.last = { clip, phase, speed };
      },
      release() {
        assert(leases.delete(handle));
        root.removeFromParent();
        released++;
      },
    };
    leases.add(handle);
    acquired++;
    return handle;
  },
};

const fixtures = {
  'world/nodes/assetRegistry.ts': 'export let ASSET_TIER="oss"; export function setTier(tier){ASSET_TIER=tier} ' +
    'export const getHdModel=id=>globalThis.arenaTest.registry.get(id),getHdModels=()=>[];',
  'world/nodes/hdActors.ts': 'export const acquireHd=globalThis.arenaTest.acquire,prepareHd=globalThis.arenaTest.prepare;',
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

registerHooks({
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
const { HD_RIG_REQUIREMENTS: requirements } = await load('nodes/hdContract');
const { setTier } = await load('nodes/assetRegistry');
const gyms = JSON.parse(read(resolve(web,'src/world/rpg/gymLeaders.json'))).gyms;
const elites = JSON.parse(read(resolve(web,'src/world/rpg/sanctuaryContent.json'))).map(room=>room.eliteEnemy);
const seed = ({id, name, element, archetype}) => ({id, name, element:element ?? '风', hp:100, max:100, archetype});
const team = [...companions, ...wild].map(seed);
const foes = enemies.map(seed);
const game = { evolutionStages:{}, completed:{}, roster:{instances:[]} };
const body = (team, sign) => ({team, active:0, dx:0, dz:-sign, x:0, z:4*sign, moving:false, cast:null,
  dodge:0, stun:0, recovery:0});
const match = { team, foes, mode:'field', seed:37 };
const attack = { shape:'arc', windup:.31, recovery:.49 };
const dt = 1 / 60;
const state = { match, player:body(team,1), foe:body(foes,-1), time:0 };
const sides = ['player', 'foe'];
const slot = (pair, side) => pair.group.getObjectByName('arena-' + side);
const pivot = (pair, side) => slot(pair,side).children[1];
const resident = (pair, side) => pivot(pair,side).children[0];
const step = (pair, reduced = false, delta = dt) => {
  pair.update(state, delta, reduced);
  pair.group.updateMatrixWorld(true);
};
const near = (x,y,e=1e-6) => assert(Math.abs(x-y) < e, x + ' differs from ' + y);

function bounds(mesh, frame) {
  const box = new T.Box3(), p = new T.Vector3(), m = new T.Matrix4();
  const inverse = frame.matrixWorld.clone().invert();
  mesh.traverseVisible(part => {
    if (!part.isMesh || /contact/.test(part.name)) return;
    const attr = part.geometry.attributes.position;
    m.multiplyMatrices(inverse, part.matrixWorld);
    for (let i=0; i<attr.count; i++) {
      if (part.isSkinnedMesh) part.getVertexPosition(i,p);
      else p.fromBufferAttribute(attr,i);
      box.expandByPoint(p.applyMatrix4(m));
    }
  });
  assert(!box.isEmpty() && Number.isFinite(box.max.y));
  return box;
}

const report = { companions:0, visitors:0, enemies:0, bosses:0, gym:0, verticesChecked:0, frames:0,
  minGround:Infinity, peakBoss:0, swaps:0, guardians:[], guardianLeases:0 };
assert.deepEqual([companions.length, wild.length, enemies.length],[13,87,15]);
for (const gym of gyms) for (const member of gym.team) {
  assert(team.some(seed => seed.id === member.speciesId), 'unknown gym member');
  report.gym++;
}
const samples = [];
for (const compact of [false,true]) {
  const pair = new ActionFighters(match, game, compact);
  const arena = new T.Group();
  arena.add(pair.group);
  let prev;
  for (let i=0; i<team.length; i++) {
    const player = state.player = body(team,1), foe = state.foe = body(foes,-1);
    player.active = i;
    foe.active = Math.min(i,foes.length-1);
    if (i) pair.event({kind:'swap',side:'player'});
    step(pair, false, 0);
    const shape = resident(pair,'player');
    if (i) {
      assert(!prev.parent);
      assert.equal(slot(pair,'player').userData.action,'swap');
      report.swaps++;
    }
    prev = shape;
    const scale = shape.scale.clone();
    step(pair,false,.35);
    const travel = .078;
    const yaw = .26 * i;
    for (let f=0; f<18; f++) {
      const angle = yaw + .025*f;
      player.x = Math.sin(angle)*10.6;
      player.z = Math.cos(angle)*10.6;
      player.dx = -Math.sin(angle);
      player.dz = -Math.cos(angle);
      player.moving = f<4;
      foe.dx = -player.dx;
      foe.dz = -player.dz;
      foe.x = -player.x * .6;
      foe.z = -player.z * .6;
      for (const side of sides) {
        const b = state[side];
        if (f===4) pair.event({side, kind:'cast', move:attack});
        b.cast = f >= 4 && f<8 ? {move:attack, elapsed:(f-4)*attack.windup/4} : null;
        b.recovery = f >= 8 && f<10 ? attack.recovery*(10-f)/2 : 0;
        if (f===10) pair.event({side, kind:'hit'});
        b.dodge = f>=12 && f<15 ? (15-f)*travel : 0;
        b.stun = f>=15 && f<17 ? (17-f)*.2 : 0;
      }
      const start = performance.now();
      step(pair,compact);
      if (f>=1 && i>=3) samples.push(performance.now()-start);
      report.frames++;
      for (const side of sides) {
        const node = slot(pair,side), b = state[side];
        near(node.position.x,b.x);
        near(node.position.z,b.z);
        near(Math.sin(node.rotation.y),b.dx);
        near(Math.cos(node.rotation.y),b.dz);
        assert(pair.height(side) > 0);
        const shadow = node.getObjectByName('arena-contact');
        assert(shadow.visible && shadow.material.opacity>0 && !shadow.material.depthWrite);
        const center = shadow.getWorldPosition(new T.Vector3());
        near(center.x,b.x);
        near(center.z,b.z);
        near(center.y,.013);
        if (f===8) assert.equal(node.userData.action,'attack');
        if (f===11) assert.equal(node.userData.action,'hit');
        if (f===13) assert.equal(node.userData.action,'dodge');
        if (f===16) assert.equal(node.userData.action,'break');
        const verify = side === 'player' ? f===8 || f===11 :
          i<enemies.length && !compact && (f===8 || f===11 || f===16);
        if (verify) {
          const actor = resident(pair,side);
          const box = bounds(actor,node);
          actor.traverseVisible(part => { if (part.isMesh) report.verticesChecked += part.geometry.attributes.position.count; });
          report.minGround = Math.min(report.minGround, box.min.y);
          assert(box.min.y >= -.001, side+' index '+i+' frame '+f+' sunk by '+(-box.min.y)+'m');
          if (side==='foe' && enemies[i].isBoss) {
            near(actor.scale.x,1);
            assert(box.max.y > 7, 'boss was scaled down');
            report.peakBoss = Math.max(report.peakBoss, box.max.y);
          }
        }
      }
      assert(shape.scale.equals(scale));
    }
    if (i<companions.length) report.companions++;
    else {
      assert(shape.isSkinnedMesh && shape.skeleton.bones.length>1);
      report.visitors++;
    }
    if (i<foes.length) {
      report.enemies++;
      report.bosses+=Number(enemies[i].isBoss);
    }
  }
  pair.event({kind:'down',side:'foe'});
  state.foe.team[state.foe.active].hp = 0;
  step(pair);
  assert.equal(slot(pair,'foe').userData.action,'down');
  state.foe.team[state.foe.active].hp = 100;
  pair.dispose();
  pair.dispose();
  assert(!arena.children.length && !pair.group.children.length);
}

// Each guardian is an articulated collection of meshes. Check the actual
// local joints, not a moving arena pivot or the separately rendered shadow.
// The ray and fox share a field archetype but have different silhouettes.
const anatomy = {
  'sanctuary-elite-cavern':   { triangles:8512,  joints:2, heart:[0,-.45,1.21] },   // paws
  'sanctuary-elite-grotto':   { triangles:7064,  joints:3, heart:[0,-1.23,.91] },   // fins and rudder
  'sanctuary-elite-illusion': { triangles:7936,  joints:3, heart:[0,-.585,.783] },  // tails
  'sanctuary-elite-ruins':    { triangles:15088, joints:2, heart:[0,-.602,1.127] }, // wings
};
assert.deepEqual(elites.map(e=>e.id).sort(),Object.keys(anatomy).sort());
const guardians = elites.map(seed);
const trial = { ...match, team:[team[0]], foes:guardians };
for(const compact of [false,true]) {
  const pair = new ActionFighters(trial,game,compact);
  const scene = {match:trial,player:body(trial.team,1),foe:body(guardians,-1)};
  function advance(reduced=false) {
    pair.update(scene,dt,reduced);
    pair.group.updateMatrixWorld(true);
  }
  for(const [index,{id}] of guardians.entries()) {
    scene.foe.active=index;
    for(let i=0;i<24;i++)advance();
    const expected=anatomy[id],actor=resident(pair,'foe'),node=slot(pair,'foe');
    assert.equal(actor.name,id,'Guardian substituted by an archetype match: '+id);
    assert.equal(node.userData.active,index);
    const gem=actor.getObjectByName('guardian-heart');
    assert(gem?.isMesh && pair.ready);
    assert.deepEqual(gem.position.toArray(),expected.heart);
    const parts=[];
    pair.group.traverseVisible(m=>{
      if(m.isMesh && m.parent===gem.parent && m.material.visible && m.material.opacity>0)parts.push(m);
    });
    assert(parts.includes(gem));
    assert.equal(parts.length,expected.joints+2); // torso, crystal, articulated parts
    const triangles=parts.reduce((n,m)=>n+(m.geometry.index?.count??m.geometry.attributes.position.count)/3,0);
    assert.equal(triangles,expected.triangles,id);
    const rest=parts.map(m=>m.quaternion.clone());
    const moving=new Set();
    for(let i=0;i<42;i++) {
      if(i===19)pair.event({side:'foe',kind:'hit'});
      advance();
      parts.forEach((mesh,j)=>{if(mesh.quaternion.angleTo(rest[j])>.01)moving.add(mesh);});
      if(i===19 || i===41)assert(bounds(actor,node).min.y>=-.001,id+' below arena floor');
    }
    assert.equal(moving.size,expected.joints,id+' articulated joints');
    assert(!moving.has(gem));
    advance(true);
    const still=parts.map(m=>m.quaternion.clone());
    for(let i=0;i<12;i++)advance(true);
    parts.forEach((m,j)=>near(m.quaternion.angleTo(still[j]),0));
    report.guardians.push({id,compact,triangles,joints:moving.size});
  }
  pair.dispose();
  assert.equal(pair.group.children.length,0);
}
assert.equal(report.guardians.length,8);

// Run real commands through the fixed-step engine and its synchronous events.
const { ActionEngine } = await load('combat/actionEngine');
const strong = unit => ({...unit, hp:1000, max:1000, power:22, speed:14});
const bout = { ...match, team:[team[0], team[companions.length]].map(strong), foes:[strong(foes[0])] };
const live = new ActionFighters(bout,game,false);
const loop = new ActionEngine(bout,e => live.event(e));
const seen = new Set();
for (let frame=0; frame<168; frame++) {
  if (frame===0) assert(loop.command({kind:'move',x:.8,z:-.6}));
  if (frame===15) assert(loop.command({kind:'skill',index:0}));
  if (frame===20) assert(loop.command({kind:'dodge'}));
  if (frame===54) assert(loop.command({kind:'swap',index:1}));
  if (frame===92) assert(loop.command({kind:'skill',index:0}));
  loop.advance(dt);
  const before = JSON.stringify(loop.state);
  live.update(loop.state,dt,false);
  assert.equal(JSON.stringify(loop.state),before);
  const node = slot(live,'player');
  near(node.position.x,loop.state.player.x);
  near(node.position.z,loop.state.player.z);
  assert.equal(node.userData.active,loop.state.player.active);
  seen.add(node.userData.action);
}
for (const cue of ['move','attack','dodge','swap']) assert(seen.has(cue),cue);
live.dispose();

// Exercise every public species key through the HD contract without opening
// an asset pack. Deliberately vary rig families independently of the roster.
setTier('hd-only');
const rigs = ['quadruped','winged','biped','aquatic','serpentine'];
for (const [i,unit] of [...team,...foes].entries()) {
  const rig = rigs[i % rigs.length];
  const boss = enemies.find(d => d.id === unit.id)?.isBoss;
  registry.set(unit.id, { entityId:unit.id, heightM:boss ? 12 : 1.5, rig,
    clips:[...requirements[rig].clips,...(boss ? ['charge','break'] : [])] });
}
const caught = wild[0];
const owned = {uid:'qa-trail', speciesId:caught.id, shiny:true};
game.roster.instances.push(owned);
game.evolutionStages[companions[0].id] = 2;
const hero = { ...team[companions.length], id:owned.uid, meta:{speciesId:owned.speciesId} };
const lineup = { ...match, team:[...team,hero], active:0, enemy:enemies.findIndex(e=>e.isBoss) };
state.player = body(lineup.team,1);
state.foe = body(lineup.foes,-1);
state.foe.active = lineup.enemy;
const packed = new ActionFighters(lineup,game,false);
assert.equal(leases.size,2);
assert.equal(warmed.size,registry.size-2);
step(packed);
assert.equal(slot(packed,'player').getObjectByName('arena-contact').visible,false);
for (const handle of leases) handle.root.visible = true;
step(packed);
assert.equal(slot(packed,'player').getObjectByName('arena-contact').visible,true);
near(packed.height('player'),1.5*1.08);
for (let i=0; i<lineup.team.length; i++) {
  const hero = state.player, enemy = state.foe;
  hero.active = i;
  enemy.active = i ? i%foes.length : lineup.enemy;
  hero.x = 0;
  hero.cast = enemy.cast = null;
  hero.recovery = enemy.recovery = 0;
  hero.stun = enemy.stun = 0;
  step(packed,false,0);
  assert.equal(leases.size,2);
  for (const h of leases) h.root.visible = true;
  const player = [...leases].find(h => h.root.parent === resident(packed,'player'));
  const target = [...leases].find(h => h !== player);
  const scale = player.root.scale.x;
  if (i>=companions.length) {
    const height = i === team.length ? caught.height : wild[i-companions.length].height;
    near(scale*1.5,height);
  }
  step(packed,false,.4);
  hero.x = .12;
  hero.moving = true;
  step(packed);
  assert(['run','swim','fly','glide'].includes(player.last.clip));
  near(player.last.speed,7.2);
  const move = { ...attack, shape: ['arc','guard','heal'][i%3] };
  hero.cast = enemy.cast = { move, elapsed:move.windup*.38 };
  step(packed,!!(i%2));
  near(player.last.phase,.19);
  if (enemies[enemy.active].isBoss) assert.equal(target.last.clip,'charge');
  hero.cast = enemy.cast = null;
  hero.recovery = enemy.recovery = move.recovery;
  step(packed);
  for (const handle of leases) {
    assert.equal(handle.last.clip,'attack');
    near(handle.last.phase,.5);
  }
  hero.recovery = enemy.recovery = 0;
  packed.event({side:'player',kind:'hit'});
  step(packed);
  assert.equal(player.last.clip,'hit');
  enemy.stun = .45;
  step(packed);
  assert.equal(target.last.clip,enemies[enemy.active].isBoss ? 'break':'hit');
  near(player.root.scale.x,scale);
}
packed.dispose();
assert.equal(leases.size,0);
assert.equal(acquired,released);
// The fallback archetypes also have synthetic HD records. Verify the exact
// lease key before any model-specific clip is selected.
for(const [i,unit] of guardians.entries()) {
  const rig=['quadruped','aquatic','quadruped','winged'][i];
  registry.set(unit.id,{entityId:unit.id,heightM:2,rig,clips:[...requirements[rig].clips]});
}
const elitePair=new ActionFighters(trial,game,true);
const eliteState={match:trial,player:body(trial.team,1),foe:body(guardians,-1)};
for(const [index,{id}] of guardians.entries()) {
  eliteState.foe.active=index;
  elitePair.update(eliteState,0,false);
  assert.equal(leases.size,2);
  const lease=[...leases].find(handle=>handle.root.parent===resident(elitePair,'foe'));
  assert.equal(lease?.id,id);
  for(const handle of leases)handle.root.visible=true;
  elitePair.update(eliteState,dt,false);
  assert(lease.last.clip && elitePair.ready);
  report.guardianLeases++;
}
elitePair.dispose();
assert.equal(report.guardianLeases,4);
assert.equal(leases.size,0);
assert.equal(acquired,released);
// Undeclared species stay eligible in a mixed pack. A missing lease for a
// declared actor must fail immediately, with no broken previous lease.
const declared = foes[lineup.enemy].id;
globalThis.arenaTest.failKey = declared;
assert.throws(() => new ActionFighters(lineup,game,false), /Missing arena actor lease/);
globalThis.arenaTest.failKey = undefined;
assert.equal(leases.size,0);
assert.equal(acquired,released);
registry.clear();
if (values.manifest) {
  const manifest = JSON.parse(read(resolve(values.manifest)));
  for (const model of manifest.models) registry.set(model.entityId,model);
} else {
  for (let i=0; i<team.length; i+=5) registry.set(team[i].id,
    {heightM:1.4, rig:'biped', clips:[...requirements.biped.clips]});
}
state.player = body(team,1);
state.foe = body(foes,-1);
const mixed = new ActionFighters(match,game,true);
for (let i=0; i<team.length; i++) {
  state.player.active = i;
  state.foe.active = Math.min(i,foes.length-1);
  step(mixed);
  for (const side of sides) {
    const b = state[side];
    const declared = registry.has(b.team[b.active].id);
    const hasLease = [...leases].some(h => h.root.parent === resident(mixed,side));
    assert.equal(hasLease,declared);
    if (!declared) assert(resident(mixed,side).isSkinnedMesh || resident(mixed,side).children.length);
  }
}
mixed.dispose();
assert.equal(leases.size,0);
assert.equal(acquired,released);
assert.equal(report.swaps,198);
assert.equal(report.frames,3600);
assert.equal(report.bosses,6);
assert(report.peakBoss>10);
samples.sort((a,b)=>a-b);
console.log('PASS action-fighters', JSON.stringify({...report, acquired, released, clips:[...clips].sort(),
  p95Ms:Number(samples[Math.floor(.95*samples.length)].toFixed(3))}));
