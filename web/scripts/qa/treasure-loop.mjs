// Node 24+. Exercise the adventure economy across real scene events and saves.
// Only the IndexedDB transport is in memory. No browser, renderer or disk slots.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {PerspectiveCamera} from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')) {
      const path=new URL(id,context.parentURL ?? src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(path.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,context);
  },
  load(url,context,next) {
    if(url.endsWith('/travellers.bind.json')){
      const {palettes}=JSON.parse(readFileSync(new URL(url),'utf8'));
      return {shortCircuit:true,format:'module',source:'export const palettes='+JSON.stringify(palettes)};
    }
    if(url.endsWith('.json')) return next(url,{...context,importAttributes:{type:'json'}});
    if(!url.endsWith('.ts')) return next(url,context);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return {shortCircuit:true,format:'module',source:stripTypeScriptTypes(code,{mode:'transform'})};
  },
});
const load=id=>import(new URL(id,src).href);
const save=await load('app/appSave');
const game=await load('app/gameState');
const {readExplorationCheckpoint,createExplorationCheckpointWriter}=await load('world/state/explorationCheckpoint');
const {grantItems,consumeItem,getItemCount,hasItemInBag,buyItem,listShop,listFullStacks,sellFromFullStack}=await load('world/state/inventory');
const {ITEM_STACK_MAX}=await load('world/state/items');
const {fieldCompanionPower,companionById}=await load('world/rpg/modelCompanions');
const {TREASURE_SITES,TREASURE_REGION_IDS,TREASURE_FLIGHTS,treasureBoard,treasureStatus}=await load('world/rpg/treasure');
const {sampleContinentHeight}=await load('world/render/macroTerrain');
const {SKY_PASSAGES,sampleSkyCurrent}=await load('world/render/skyPassages');
const {compassRoute}=await load('world/graph/compassRoutes');
const {PLATFORMS,CITY_WARP}=await load('world/graph/windReach');
const {GroundTravelController}=await load('world/render/GroundTravelController');
const {TreasureWorld}=await load('world/render/TreasureWorld');
globalThis.window=new EventTarget();

const db=save.appSave, slots=new Map();
let scheduled=0,failNextWrite=false;
const schedule=db.schedule.bind(db);
db.schedule=value=>{scheduled++;schedule(value);};
db.transact=async writes=>{
  if(failNextWrite && writes.length){
    failNextWrite=false;
    throw new Error('Simulated interrupted save');
  }
  return db.readAndWrite({
    put:slot=>slots.set(slot.key,structuredClone(slot)),
    delete:key=>slots.delete(key),
  },[...slots.values()],writes);
};
const main=()=>slots.get('main').envelope;
const snap=game.getGameSnapshot;
const checkpoint=createExplorationCheckpointWriter();
assert.equal(db.options.databaseName,'echo-isles');
await save.loadAppSave();
game.refreshGameState();
const actor=new GroundTravelController({camera:new PerspectiveCamera(),domElement:new EventTarget(),reduceMotion:true,visibleGround:sampleContinentHeight});
const world=new TreasureWorld((x,z)=>actor.sampleVisualGround(x,z));
actor.setExclusions(world.obstacles);
world.sync(snap().treasure);

function walk(site){
  const {x,z,yaw,id}=site;
  for(let i=0;i<16;i++){
    const angle=yaw+i*Math.PI/8;
    if(!actor.restoreGroundPosition(x+4.4*Math.sin(angle),z+4.4*Math.cos(angle),angle))continue;
    assert.equal(world.nearby(actor.getPlayerPosition()),null,id);
    actor.setMoveInput(0,1);
    for(let frame=0;frame<16;frame++)actor.update(1/60);
    actor.setMoveInput(0,0);
    const p=actor.getPlayerPosition();
    if(world.nearby(p)?.id!==id)continue;
    return {x:p.x,z:p.z,yaw:angle,trackId:id};
  }
  assert.fail('No walk-in '+id);
}
function fly(path){
  const {x,z,dx,dz,id}=path;
  const s=snap(),pet=companionById(s.activeCompanion);
  assert.equal(pet.ability,'flight');
  const power=fieldCompanionPower(pet,s.companions[pet.id],s.evolutionStages?.[pet.id],s.litRuins);
  const yaw=Math.atan2(-dx,-dz)||0;
  assert(actor.restoreGroundPosition(x,z,yaw),id);
  for(let n=0;actor.stamina<1 && n<150;n++)actor.update(1/30);
  assert(actor.startGlide(power.flightDistance),id);
  for(let n=0;n<450;n++){
    actor.update(1/30);
    const pass=actor.consumeSkyRingPass() ?? actor.skyRingPass;
    const notice=world.update(1/30,actor.getPlayerPosition(),pass);
    if(!notice?.action)continue;
    const {action}=notice;
    assert.equal(action.kind,'flight');
    assert.equal(action.passes[0].pathId,id);
    return {action,position:{x,z,yaw}};
  }
  assert.fail('Missing flight '+id);
}

// Derive taps independently from the displayed starting board. A tap affects
// the centre and four orthogonal neighbours. Different regions need different taps.
function solve(region){
  const cells=Array.from({length:9},(_,i)=>i);
  const board=treasureBoard(region,[]);
  for(let taps=1;taps<512;taps++){
    const moves=cells.filter(i=>taps & (1<<i));
    let lights=board;
    for(const i of moves)for(const j of cells){
      if(Math.abs(i%3-j%3)+Math.abs(Math.floor(i/3)-Math.floor(j/3))<=1)lights^=1<<j;
    }
    if(lights===511)return moves;
  }
  assert.fail('Unsolvable '+region);
}

const stats={paid:0,denied:0,reloads:0,cores:0,xp:0,items:0,rings:0};
const actions=[],bagCases=[];
function deny(action,reason){
  const before=structuredClone(save.readSaveRecord('game'));
  const count=scheduled;
  const result=game.claimTreasure(action);
  assert.equal(result.ok,false,JSON.stringify(action));
  if(reason)assert.match(result.message,reason);
  assert.deepEqual(result.reward,{cores:0,xp:0});
  assert.deepEqual(result.progress,game.readGame().treasure);
  assert.equal(scheduled,count,'A rejected claim scheduled a save');
  assert.deepEqual(save.readSaveRecord('game'),before,'A rejected claim mutated live state');
  stats.denied++;
}

// Re-open committed data through checksum validation and replace the live
// object. Checking only game.getGameSnapshot() could hide a dropped write.
async function reload(){
  await db.close();
  const prev=save.readSaveRecord('game');
  const envelope=main();
  await save.loadAppSave();
  game.refreshGameState();
  assert.notEqual(save.readSaveRecord('game'),prev);
  assert.deepEqual(save.readSaveRecord('game'),envelope.payload.game);
  assert.equal(main().revision,envelope.revision,'Read-only re-open wrote a new save');
  world.sync(snap().treasure);
  stats.reloads++;
}
function checkWallet(state,expected){
  for(const field of ['treasure','cores','xp','inventory']){
    assert.deepEqual(state[field],expected[field],field+' disagrees with receipts');
  }
}
async function pay(action,book,key,[cores,xp,item],position){
  const before=snap(),prev=main();
  const expected={treasure:structuredClone(before.treasure),cores:before.cores+cores,
    xp:before.xp+xp,inventory:{...before.inventory}};
  assert.equal(expected.treasure[book][key],undefined,key);
  expected.treasure[book][key]=true;
  if(item){
    expected.inventory[item]=(expected.inventory[item]??0)+1;
    bagCases.push({action,record:game.readGame(),item,expected});
  }
  // The guide's pending checkpoint and clearing the target can straddle
  // the reward in a single turn. Neither write may restore the old wallet.
  if(position)checkpoint(position);
  const n=scheduled;
  const result=game.claimTreasure(action);
  assert(result.ok,key+' '+result.message);
  assert.equal(scheduled,n+1,key+' must write one combined reward');
  assert.deepEqual(result.reward,item ? {cores,xp,item} : {cores,xp},key);
  assert.deepEqual(result.progress,expected.treasure,key);
  checkWallet(snap(),expected);
  if(position?.trackId)checkpoint({...position,trackId:undefined});
  deny(action); // rapid double tap before IndexedDB has had a turn
  await db.flush();
  assert.equal(main().revision,prev.revision+1,key);
  assert.deepEqual(slots.get('backup-1').envelope,prev,key+' pre-claim backup');
  checkWallet(main().payload.game,expected);
  await reload();
  if(position)assert.deepEqual(readExplorationCheckpoint(),{
    ...position,trackId:undefined,retryTrial:false,visitedWorld:true,
  },key+' checkpoint');
  checkWallet(snap(),expected);
  deny(action);
  actions.push(action);
  stats.paid++;stats.cores+=cores;stats.xp+=xp;
  if(item)stats.items++;
  if(action.kind==='flight')stats.rings+=action.passes.length;
}

const rewards={
  verge:[6,12,'heal-low'],chart:[6,12,'bell-resonance'],glyph:[10,20],
  silver:[12,24,'bell-strong'],view:[5,10],vault:[25,48,'skill-shard'],
};
const gifts={harbor:'pattern-wind',falls:'pattern-tide',orchard:'bell-strong',dunes:'pattern-rock',
  whale:'sky-plume',shore:'sea-tear',crown:'dragon-scale'};
const regionAction=region=>({kind:'region',region});
const vaultAction=region=>({kind:'site',id:'vault-'+region});
const status=region=>treasureStatus(snap().treasure,region);
async function visit(region,role){
  const id=role+'-'+region;
  const site=TREASURE_SITES.find(s=>s.id===id);
  const position=walk(site);
  const action={kind:'site',id};
  if(role==='glyph'){
    action.moves=solve(region);
    deny({...action,moves:action.moves.slice(1)});
  }
  await pay(action,'sites',id,rewards[role],position);
}
async function journey(){
  assert.equal(snap().activeCompanion,'foundation');
  assert.equal(snap().completedCount,0);
  assert.deepEqual(snap().treasure,{sites:{},flights:{},regions:{}});
  assert.deepEqual(TREASURE_REGION_IDS,Object.keys(gifts));
  const start=snap();
  // Leave every chart one scrap short, with a different missing piece in
  // neighbouring regions. The 14 receipts already saved cannot be pooled.
  const scraps=['chart','glyph','silver'];
  for(let step=0;step<2;step++)for(const [i,region] of TREASURE_REGION_IDS.entries()){
    await visit(region,scraps[(i+step)%3]);
    assert.equal(status(region).fragments,step+1);
  }
  for(const [i,region] of TREASURE_REGION_IDS.entries()){
    deny(vaultAction(region),/残图/);
    await visit(region,'verge');
    await visit(region,'view');
    assert.equal(status(region).fragments,2);
    deny(vaultAction(region),/残图/);
    await visit(region,scraps[(i+2)%3]);
    assert.equal(status(region).fragments,3);
    if(i%2===0)await visit(region,'vault');
    const lanes=SKY_PASSAGES.filter(p=>TREASURE_FLIGHTS[p.id].region===region);
    assert.equal(lanes.length,region==='crown'?2:1);
    for(const lane of lanes){
      // In particular, finishing only one of the two capital routes is not enough.
      deny(regionAction(region),/足迹/);
      const {action,position}=fly(lane);
      await pay(action,'flights',lane.id,[15,30,'dust-exp'],position);
    }
    if(i%2!==0){
      deny(regionAction(region),/足迹/);
      await visit(region,'vault');
    }
    assert.equal(status(region).found,6+lanes.length);
    assert(status(region).complete && !status(region).paid);
    await pay(regionAction(region),'regions',region,[40,60,gifts[region]]);
    assert(status(region).paid);
  }
  assert.equal(stats.paid,57);
  assert.equal(stats.rings,24);
  assert.equal(stats.items,43);
  assert.equal(snap().cores-start.cores,848);
  assert.equal(snap().xp-start.xp,1542);
  assert.deepEqual(snap().litRuins,start.litRuins);
  assert.deepEqual(snap().companions,start.companions);
  assert.equal(world.group.getObjectByName('treasure-glints').visible,false);
}

// Fork each item-paying step from its real pre-claim record. A full stack
// must not consume a fragment, regional gift or flight. Free exactly one slot
// and retry before the inventory write finishes.
async function inventoryLimits(){
  for(const {action,record,item,expected} of bagCases){
    game.writeGame(record);
    grantItems({[item]:ITEM_STACK_MAX});
    await db.flush();
    await reload();
    const full=main();
    assert.equal(snap().inventory[item],ITEM_STACK_MAX);
    deny(action,/已满/);
    await db.flush();
    assert.equal(main().revision,full.revision);
    const offer=listFullStacks().find(row=>row.item.id===item);
    assert(offer,'missing shop recovery for '+item);
    const sale=sellFromFullStack(item,1);
    assert(sale.ok && sale.earned===offer.unitPrice && sale.remaining===ITEM_STACK_MAX-1);
    assert(!sellFromFullStack(item,1).ok,'duplicate sale '+item);
    const retry=action.kind==='flight'
      ? fly(SKY_PASSAGES.find(p=>p.id===action.passes[0].pathId)).action : action;
    assert(game.claimTreasure(retry).ok,item+' retry');
    await db.flush();
    await reload();
    checkWallet(snap(),{...expected,cores:expected.cores+sale.earned,inventory:{...expected.inventory,[item]:ITEM_STACK_MAX}});
    deny(action);
  }
}

function checkInventoryInputs(){
  const n=scheduled;
  assert.equal(getItemCount('heal-low'),snap().inventory['heal-low']);
  assert.equal(listShop('shop-camp')[0].listings.find(r=>r.item.id==='heal-low').owned,3);
  for(const amount of [0,-1,.5,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
    assert(!hasItemInBag('heal-low',amount));
    assert(!consumeItem('heal-low',amount));
    assert(!buyItem('shop-camp','heal-low',amount).ok);
    assert(!sellFromFullStack('heal-low',amount).ok);
    grantItems({'heal-low':amount});
  }
  assert.equal(scheduled,n,'bad quantity wrote a save');
  assert.equal(getItemCount('heal-low'),3);
}

// Exercise the actual shelf and a second confirmation before the next save
// flush. Materials with no shelf price must also be manageable.
async function shopRecovery(){
  const original=game.readGame();
  game.writeGame({...original,cores:5000});
  const dust='dust-exp';
  assert(buyItem('shop-camp',dust,ITEM_STACK_MAX-getItemCount(dust)).ok);
  grantItems({'skill-shard':ITEM_STACK_MAX});
  const before=snap();
  const sale=sellFromFullStack(dust,10);
  assert.deepEqual(sale,{ok:true,earned:100,remaining:89});
  assert(!sellFromFullStack(dust,10).ok);
  assert.equal(sellFromFullStack('skill-shard',1).earned,1);
  assert(!sellFromFullStack('skill-shard',1).ok);
  assert(consumeItem('heal-low',1));
  await db.flush();
  await reload();
  checkWallet(snap(),{...before,cores:before.cores+101,inventory:{...before.inventory,
    [dust]:89,'skill-shard':98,'heal-low':before.inventory['heal-low']-1}});
  game.writeGame(original);
  await db.flush();
  await reload();
}

function checkSkyBridge(){
  const site=TREASURE_SITES.find(s=>s.id==='glyph-crown');
  const starts=[PLATFORMS.pass,PLATFORMS.bend,CITY_WARP.landing,{x:160,z:-243},{x:236,z:-243},{x:198,z:-279}];
  for(const p of starts){
    assert(actor.restoreGroundPosition(p.x,p.z,0));
    for(let i=0;i<700;i++){
      const feet=actor.getPlayerPosition();
      if(world.nearby(feet)?.id===site.id)break;
      const target=actor.walkingWaypoint(site,3.8,site.id,compassRoute(site.id,feet.x))??site;
      actor.facePoint(target.x,target.z);
      actor.setMoveInput(0,1);
      actor.update(1/30);
    }
    actor.setMoveInput(0,0);
    assert.equal(world.nearby(actor.getPlayerPosition())?.id,site.id,'broken sky bridge from '+JSON.stringify(p));
  }
}

function checkTurnaround(){
  for(const lane of SKY_PASSAGES)for(const ring of lane.rings){
    const glide={};
    const sweep=d=>sampleSkyCurrent(glide,{x:ring.x+lane.dx*d,z:ring.z+lane.dz*d,y:ring.y-1.4},.1);
    sweep(1);
    const reverse=sweep(-1);
    assert.equal(reverse.lastRing,null);
    assert.equal(reverse.speed,1.24);
    const duration=reverse.boost;
    assert.equal(sweep(1).lastRing,ring);
    assert(glide.current.boost<duration);
    sweep(-1);
    assert(sweep(1).boost<duration-.2,'oscillation renewed a boost');
  }
  // Approach the first falls ring from the far side and turn around inside
  // the speed cooldown. Only the forward crossing earns a pass.
  const first=SKY_PASSAGES.find(p=>p.id==='falls').rings[0];
  assert(actor.restoreGroundPosition(first.x-2,first.z+16,0));
  const s=snap(),pet=companionById(s.activeCompanion);
  const power=fieldCompanionPower(pet,s.companions[pet.id],s.evolutionStages?.[pet.id],s.litRuins);
  assert(actor.startGlide(power.flightDistance));
  let inbound=-1,forward=-1;
  const passes=[];
  for(let i=0;i<360&&passes.length<2;i++){
    const p=actor.getPlayerPosition();
    actor.setClimbing(p.y<first.y-1.45);
    if(inbound>=0&&i-inbound>3)actor.setMoveInput(.01,-1);
    actor.update(1/60);
    const feet=actor.getPlayerPosition(),pass=actor.consumeSkyRingPass();
    if(p.z>first.z&&feet.z<=first.z){inbound=i;assert.equal(pass,null);}
    if(p.z<first.z&&feet.z>=first.z)forward=i;
    if(pass)passes.push(pass.index);
  }
  assert(inbound>=0&&forward>inbound&&forward-inbound<2.15*60);
  assert.deepEqual(passes,[0,1]);
  actor.setMoveInput(0,0);
  actor.setClimbing(false);
}

// A damaged last commit should restore the wallet and its receipts together.
// The capital's final flight stays paid. Only the uncommitted gift can be retried.
async function recoverGift(){
  const awarded=structuredClone(main().payload.game);
  const backup=slots.get('backup-1').envelope;
  main().payload.game.cores++;
  await save.loadAppSave();
  game.refreshGameState();
  assert.deepEqual(main(),backup);
  checkWallet(snap(),backup.payload.game);
  assert(status('crown').complete && !status('crown').paid);
  deny(actions.at(-2));
  failNextWrite=true;
  assert(game.claimTreasure(regionAction('crown')).ok);
  deny(regionAction('crown'));
  // The automatic flush fails once. The queued retry must commit exactly once.
  await db.flush();
  assert.equal(failNextWrite,false);
  assert.equal(main().revision,backup.revision+1);
  await reload();
  checkWallet(snap(),awarded);
  deny(regionAction('crown'));
}

async function migration(){
  // Another subsystem may have written more recently than the UI snapshot.
  // A pre-treasure game can also derive its first lit ruin from the old atlas.
  save.writeSaveRecord('atlas',{completed:{'1.2':true}});
  const legacy={xp:0,cores:17,inventory:{'heal-low':2},petStatus:{},other:{score:19}};
  save.writeSaveRecord('game',legacy);
  const action={kind:'site',id:'verge-harbor'};
  assert(game.claimTreasure(action).ok);
  await db.flush();
  await reload();
  checkWallet(snap(),{cores:23,xp:132,inventory:{'heal-low':3},
    treasure:{sites:{'verge-harbor':true},regions:{},flights:{}}});
  assert.deepEqual(snap().litRuins,{'1.2':true});
  assert.deepEqual(snap().other,legacy.other);
  assert.deepEqual(snap().petStatus,legacy.petStatus);
  deny(action);
}

async function restoreCompleted(archive){
  // Use a fresh scene with exported progress, not the live open-chest state.
  await save.importAppSave(archive);
  await reload();
  const restored=JSON.parse(archive).payload;
  assert.deepEqual(main().payload,restored);
  checkWallet(snap(),restored.game);
  const scene=new TreasureWorld((x,z)=>actor.sampleVisualGround(x,z));
  try{
    scene.sync(snap().treasure);
    assert.equal(scene.group.getObjectByName('treasure-glints').visible,false);
    for(const site of TREASURE_SITES){
      if(site.kind==='vista'||site.kind==='rune')continue;
      const lid=scene.group.getObjectByName(site.id).getObjectByName('hinged-lid');
      assert(lid.rotation.x < -1,site.id+' closed after restore');
    }
    for(const action of actions)deny(action);
  }finally{scene.dispose();}
}

try{
  checkInventoryInputs();
  checkSkyBridge();
  checkTurnaround();
  await shopRecovery();
  if(!process.argv.includes('--quick')){
    await journey();
    const archive=await save.exportAppSave();
    await recoverGift();
    await inventoryLimits();
    await migration();
    await restoreCompleted(archive);
    console.log('Adventure treasure loop',{...stats,fullBagRetries:bagCases.length,backupRecovered:true});
  }
  console.log('Treasure shop recovery, six bridge approaches and 24 ring turnarounds passed');
}finally{
  world.dispose();
  actor.dispose();
  await db.close();
}
