// Node 24. Run node --single-threaded scripts/qa/treasure-economy.mjs.
// Exercise the same save, hand-in, full-stack sale and retry calls as the UI.
// Keep the IndexedDB transport in memory and validate actual committed records.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera } from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,context,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') && context.parentURL?.startsWith(src.href))id=new URL(id,context.parentURL).href;
    if(!id.startsWith(src.href))return next(id,context);
    return next(/\.(ts|json)$/.test(id)?id:id+'.ts',context);
  },
  load(url,context,next) {
    if(!url.startsWith(src.href))return next(url,context);
    if(url.endsWith('/travellers.bind.json')){
      const {palettes}=JSON.parse(readFileSync(new URL(url),'utf8'));
      return {shortCircuit:true,format:'module',source:'export const palettes='+JSON.stringify(palettes)};
    }
    if(url.endsWith('.json'))return next(url,{...context,importAttributes:{type:'json'}});
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return {shortCircuit:true,format:'module',source:stripTypeScriptTypes(code,{mode:'transform'})};
  },
});
const load=id=>import(new URL(id,src).href);
const save=await load('app/appSave');
const game=await load('app/gameState');
const {buyItem,sellFromFullStack}=await load('world/state/inventory');
const {TREASURE_SITES,TreasureFlight}=await load('world/rpg/treasure');
const {SKY_PASSAGES}=await load('world/render/skyPassages');
const {GroundTravelController}=await load('world/render/GroundTravelController');
const {sampleContinentHeight}=await load('world/render/macroTerrain');
const {ALL_SEALS,FESTIVAL_GOODS}=await load('world/rpg/townLife');
const {TownRun}=await load('world/rpg/townRun');
const {CITY_STOPS}=await load('world/graph/cityGuide');
const {DEX_MILESTONES,emptyDexState,markCaught}=await load('world/rpg/petDex');
const {EXPANDED_SPECIES}=await load('world/rpg/petStats');
const {trainers}=JSON.parse(readFileSync(new URL('world/rpg/trainerContent.json',src),'utf8'));
const {claimTreasure,claimDexMilestone,finishCommission,getGameSnapshot:snap}=game;

const db=save.appSave, slots=new Map(), max=Number.MAX_SAFE_INTEGER;
assert.equal(db.options.databaseName,'echo-isles');
db.transact=async writes=>db.readAndWrite({
  put:slot=>slots.set(slot.key,structuredClone(slot)),
  delete:key=>slots.delete(key),
},[...slots.values()],writes);
let scheduled=0,blocked=0;
const schedule=db.schedule.bind(db);
db.schedule=value=>{scheduled++;schedule(value);};
await save.loadAppSave();
const initial=game.readGame();
async function reload(){
  await db.flush();
  await save.loadAppSave();
  game.refreshGameState();
  assert.deepEqual(save.readSaveRecord('game'),slots.get('main').envelope.payload.game);
}
async function seed(values){
  save.writeSaveRecord('game',{...initial,...values});
  await reload();
}
function reject(attempt,reason){
  const before=structuredClone(save.readSaveRecord('game'));
  const n=scheduled,result=attempt();
  assert.equal(result.ok,false,JSON.stringify(result));
  if(reason)assert.match(result.message??result.reason,reason);
  if(result.reward)assert.deepEqual(result.reward,{cores:0,xp:0});
  if(result.progress)assert.deepEqual(result.progress,snap().treasure);
  assert.equal(scheduled,n,'rejection queued a write');
  assert.deepEqual(save.readSaveRecord('game'),before,'rejection changed a wallet or receipt');
  blocked++;
}
const full=/已满.*伙伴中心.*商店.*整理行囊.*卖出/;
function freeSlot(item,count=1){
  const sold=sellFromFullStack(item,count);
  assert(sold.ok,item);
  assert.equal(sold.remaining,99-count);
  reject(()=>sellFromFullStack(item,count));
  return sold.earned;
}

globalThis.window=new EventTarget();
const actor=new GroundTravelController({
  camera:new PerspectiveCamera(),domElement:new EventTarget(),
  reduceMotion:true,visibleGround:sampleContinentHeight,
});
const flight=new TreasureFlight();
function fly(){
  const path=SKY_PASSAGES.find(p=>p.id==='harbor');
  assert(actor.restoreGroundPosition(path.x,path.z,Math.atan2(-path.dx,-path.dz)));
  for(let i=0;i<160 && actor.stamina<1;i++)actor.update(1/30);
  assert(actor.startGlide(32));
  for(let i=0;i<450;i++){
    actor.update(1/30);
    const notice=flight.update(actor.consumeSkyRingPass()??actor.skyRingPass);
    if(notice?.action)return notice.action;
  }
  assert.fail('missing real ring crossings');
}

const chart=()=>claimTreasure({kind:'site',id:'chart-harbor'});
async function treasures(){
  const sites=Object.fromEntries(TREASURE_SITES.filter(s=>s.region==='harbor').map(s=>[s.id,true]));
  const ready={sites,flights:{harbor:true},regions:{}};
  for(const [take,item,cores,xp,price,treasure] of [
    [chart,'bell-resonance',6,12,12,initial.treasure],
    [()=>claimTreasure(fly()),'dust-exp',15,30,10,initial.treasure],
    [()=>claimTreasure({kind:'region',region:'harbor'}),'pattern-wind',40,60,60,ready],
  ]){
    await seed({treasure,xp:218,inventory:{[item]:99}});
    reject(take,full);
    assert.equal(freeSlot(item),price);
    const paid=take();
    assert(paid.ok);
    assert.deepEqual(paid.reward,{item,cores,xp});
    await reload();
    assert.deepEqual([snap().cores,snap().xp,snap().level,snap().inventory[item]],[cores+price,218+xp,2,99]);
    reject(take);
    await seed({treasure,cores:max-cores+1});
    reject(take,/上限/);
    await seed({treasure,xp:max-xp+1});
    reject(take,/上限/);
    await seed({treasure,cores:max-cores,xp:max-xp});
    assert(take().ok);
    await reload();
    assert.deepEqual([snap().cores,snap().xp],[max,max]);
  }
}

const orchard=()=>finishCommission({job:'orchard',score:6});
async function combinedRewards(){
  // The first trainer victory leaves a 30-core achievement for the next
  // progress settlement. The chest itself fits but the combined award does not.
  const rival=trainers.find(t=>t.id==='wanderer-start');
  await seed({cores:max-26,xp:177});
  assert.equal(game.recordTrainerVictory(rival.id,false,rival.rewards.cores).coresGained,20);
  reject(chart,/上限/);
  await reload();
  assert.deepEqual([snap().cores,snap().xp,snap().achievements],[max-6,217,{}]);
  for(let i=0;i<2;i++)assert(buyItem('shop-camp','heal-low').ok);
  assert(chart().ok);
  reject(orchard,/上限/);
  await reload();
  assert.deepEqual([snap().cores,snap().xp,snap().level],[max,229,2]);
  assert(snap().achievements['acc-first-win']);
  assert(buyItem('shop-camp','bell-resonance').ok);
  assert(orchard().reward);
  await reload();
  assert.deepEqual([snap().cores,snap().xp,snap().townLife.tickets],[max-1,289,3]);
  await seed({xp:max-12});
  assert(chart().ok);
  reject(orchard,/上限/);
  await reload();
  assert.deepEqual([snap().xp,snap().level],[max,10]);
}

// Cross every actual course gate again when retrying a blocked delivery.
function race(job){
  const run=new TownRun(job,CITY_STOPS[job]);
  let last=run.start;
  for(const gate of run.gates){
    const dx=gate.x-last.x,dz=gate.z-last.z;
    const steps=Math.ceil(Math.hypot(dx,dz)*30/8);
    for(let i=1;i<=steps;i++){
      const status=run.advance(1/30,{x:last.x+dx*i/steps,z:last.z+dz*i/steps},true);
      if(status?.score)return status.score;
      assert(!status?.message,status?.message);
    }
    last=gate;
  }
  assert.fail('route did not finish: '+job);
}

async function commissions(){
  const bell='bell-strong';
  await seed({inventory:{[bell]:98}});
  assert(orchard().reward);
  assert(finishCommission({job:'exchange',item:bell}).ok);
  assert(finishCommission({job:'oven',score:3}).reward);
  const deliver=()=>finishCommission({job:'nursery'});
  reject(deliver,full);
  await reload();
  assert.deepEqual([snap().inventory[bell],snap().townLife.tarts,snap().townLife.tickets],[99,3,3]);
  assert.equal(freeSlot(bell),30);
  assert(deliver().ok);
  reject(deliver);
  await reload();
  assert.deepEqual([snap().inventory[bell],snap().townLife.tarts,snap().townLife.tickets],[99,2,6]);
  assert.deepEqual([snap().cores,snap().xp],[102,180]);

  // One complete town book, with both pairs of jobs sharing the same item.
  const items={courier:'bell-resonance',nursery:bell,guild:bell,arena:'seal-boss',sanctum:'seal-boss'};
  await seed({
    inventory:{'bell-resonance':99,[bell]:99,'seal-boss':99},
    defeatedEnemies:{'wanderer-start':true},petDex:{entries:{'mist-fox':{caught:true}}},
    townLife:{sightings:['mist-fox','fluff-sparrow']},
  });
  let sales=0;
  for(const job of ALL_SEALS){
    const handIn=()=>finishCommission({job,score:job==='courier'||job==='falcon'?race(job):6});
    const item=items[job];
    if(item){
      reject(handIn,job==='courier'?/卖出.*重新送信/:full);
      sales+=freeSlot(item);
    }
    const result=handIn();
    assert(result.ok && result.reward,job);
    assert.equal(result.reward.item,item);
    assert.equal(handIn().reward,undefined,'duplicate '+job);
    await reload();
    if(item)assert.equal(snap().inventory[item],99);
  }
  assert.deepEqual([snap().cores-sales,snap().xp,snap().townLife.tickets],[414,820,41]);
}

async function exchanges(){
  for(const {id,cost} of FESTIVAL_GOODS){
    await seed({inventory:{[id]:98},townLife:{tickets:100}});
    const redeem=()=>finishCommission({job:'exchange',item:id});
    assert(redeem().ok);
    reject(redeem,/卖出.*集市券未扣除/);
    const sales=freeSlot(id,10);
    for(let i=0;i<10;i++)assert(redeem().ok);
    reject(redeem,full);
    await reload();
    assert.deepEqual([snap().inventory[id],snap().townLife.tickets,snap().cores],[99,100-11*cost,sales]);
  }
  await seed({townLife:{tickets:9998}});
  reject(orchard,/集市券.*上限/);
  assert(finishCommission({job:'exchange',item:'heal-high'}).ok);
  assert(orchard().reward);
  await reload();
  assert.equal(snap().townLife.tickets,9999);
}

async function milestones(){
  const petDex=EXPANDED_SPECIES.reduce((state,pet)=>markCaught(state,pet.id).state,emptyDexState());
  const gifts=DEX_MILESTONES.filter(m=>m.reward.itemId);
  assert.equal(gifts.length,6);
  for(const {id,reward:{cores,itemId}} of gifts){
    const claim=()=>claimDexMilestone(id);
    await seed({petDex,inventory:{[itemId]:99}});
    reject(claim,full);
    const sales=freeSlot(itemId);
    assert.equal(claim().coresGained,cores);
    await reload();
    assert.equal(snap().cores,sales+cores);
    assert.equal(snap().inventory[itemId],99);
    reject(claim);
  }
  await seed({petDex,cores:max-19});
  reject(()=>claimDexMilestone('first-catch'),/上限/);
}

try{
  await treasures();
  await combinedRewards();
  await commissions();
  await exchanges();
  await milestones();
  console.log('Treasure economy passed',{treasures:3,commissions:12,exchanges:7,milestoneItems:6,blocked});
}finally{
  actor.dispose();
  await db.close();
  hooks.deregister();
}
