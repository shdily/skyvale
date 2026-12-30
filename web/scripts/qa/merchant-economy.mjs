// From web/: node --single-threaded scripts/qa/merchant-economy.mjs [--playtest]
// Real game, inventory and save service. Keep only the IndexedDB transport in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const demo=process.argv.includes('--playtest');
const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,context,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id=new URL(id,context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,context);
    if (!/\.(ts|json)$/.test(id)) id+='.ts';
    return {url:id,format:'module',importAttributes:{},shortCircuit:true};
  },
  load(url,context,next) {
    if (!url.startsWith(src.href)) return next(url,context);
    const raw=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')
      ? 'const data='+raw+';export default data;export const {palettes}=data;'
      : stripTypeScriptTypes(raw.replaceAll('import.meta.env',demo?'({DEV:false,MODE:"playtest"})':'({DEV:false,MODE:"production"})'),
          {mode:'transform',sourceUrl:url});
    return {source,format:'module',shortCircuit:true};
  },
});
const load=id=>import(new URL(id+'.ts',src).href);
const realNow=Date.now;
let service;
let clock=Date.parse('2028-02-28T15:59:59Z');
Date.now=()=>clock;
try {
  const save=await load('app/appSave');
  const game=await load('app/gameState');
  const { listShop,buyItem,listSellable,sellItem,isProtectedItem,listFullStacks,sellFromFullStack,useItemInBattle,
    refillPlaytestSupplies }=
    await load('world/state/inventory');
  const { listItems,itemById,ITEM_STACK_MAX,countItem,STATUS_LABELS }=await load('world/state/items');
  const { FORAGE_SITES:sites }=await load('world/graph/forageSites');
  const { merchants,courtiers }=await load('world/render/citizens');
  const { readTradeLedger }=await load('world/state/tradeLedger');
  const { getWorkshop:menu,craftItem,fulfillOrder,gatherHerb }=await load('world/state/workshop');
  const { todayKey }=await load('world/state/dailyQuests');
  const db=save.appSave,storage=new Map();
  service=db;
  assert.equal(db.options.databaseName,demo?'echo-isles-playtest':'echo-isles');
  db.transact=async writes=>db.readAndWrite({
    put:slot=>storage.set(slot.key,structuredClone(slot)),
    delete:key=>storage.delete(key),
  },[...storage.values()],writes);
  let writes=0,denied=0;
  const schedule=db.schedule.bind(db);
  db.schedule=value=>{writes++;schedule(value);};
  await save.loadAppSave();
  const initial=game.readGame();
  const raw=()=>save.readSaveRecord('game');
  const held=id=>countItem(raw()?.inventory,id);
  const all=amount=>Object.fromEntries(listItems().map(item=>[item.id,amount]));
  function seed(inventory={},cores=0,reputation=0) {
    save.writeSaveRecord('game',{...initial,inventory,cores,trade:{...readTradeLedger(),reputation},otherFeature:{progress:84}});
    game.refreshGameState();
  }
  async function reload() {
    await db.flush();
    await save.loadAppSave();
    game.refreshGameState();
    assert.deepEqual(raw(),storage.get('main').envelope.payload.game);
    assert.deepEqual(raw().otherFeature,{progress:84},'unrelated save field lost');
  }
  function reject(attempt) {
    const before=structuredClone(raw()),count=writes;
    const result=attempt();
    assert.equal(result.ok,false,JSON.stringify(result));
    assert.ok(result.reason||result.message,'missing rejection reason');
    assert.equal(writes,count,'rejected transaction wrote to disk');
    assert.deepEqual(raw(),before,'rejected transaction mutated the live save');
    denied++;
  }
  const shops=listShop();
  assert.deepEqual(shops.map(({shop})=>shop.id),['shop-camp','shop-relic','shop-herbs']);
  assert.equal(shops[2].shop.npcId,merchants.find(m=>m.name==='杜衡 · 药师').id);
  assert.equal(shops[0].listings.find(row=>row.item.id==='heal-low').owned,3);
  assert.equal(listItems('material').length,6);
  const prices=new Map();
  for (const {listings} of shops) for (const {item,price} of listings) {
    assert.equal(price,item.price,item.id);
    prices.set(item.id,Math.min(prices.get(item.id)??Infinity,price));
  }
  seed({'heal-low':3},500);
  const cancelled=writes;
  listSellable(); menu(); listShop(); menu();
  assert.equal(writes,cancelled,'cancelling a quote spent inventory');
  assert.ok(buyItem('shop-camp','heal-low',5,3).ok);
  reject(()=>buyItem('shop-camp','heal-low',5,3));
  const offer=listSellable().find(row=>row.item.id==='heal-low');
  assert.deepEqual([offer.owned,offer.unitPrice],[8,demo?0:7]);
  assert.ok(sellItem('heal-low',3,8).ok);
  reject(()=>sellItem('heal-low',3,8));
  assert.deepEqual([held('heal-low'),raw().cores],[5,demo?500:446]);
  assert.ok(buyItem('shop-relic','pattern-rock',1).ok);
  assert.ok(buyItem('shop-herbs','starcap',4).ok);
  await reload();
  assert.equal(held('starcap'),4);
  const quoted=menu().recipes.find(row=>row.id==='heal-mid');
  quoted.needs[0].count=0;
  quoted.fee=0;
  if (demo) assert.ok(craftItem(quoted.id).ok);
  else reject(()=>craftItem(quoted.id));
  assert.equal(menu().recipes.find(row=>row.id===quoted.id).needs[0].count,2);
  for (const count of [0,-1,1.3,NaN,Infinity,100,Number.MAX_SAFE_INTEGER+1]) {
    reject(()=>buyItem('shop-herbs','mistleaf',count));
    reject(()=>sellItem('starcap',count));
    reject(()=>craftItem('heal-low',count));
  }
  reject(()=>sellItem('starcap',5));
  reject(()=>sellItem('not-an-item',1));
  reject(()=>buyItem('shop-camp','starcap',1));
  reject(()=>gatherHerb('forage-unknown-01'));
  reject(()=>craftItem('not-a-recipe'));
  seed(all(ITEM_STACK_MAX),500);
  for (const {item,unitPrice} of listSellable()) {
    assert.ok(demo ? unitPrice===0 : unitPrice>0 && unitPrice<prices.get(item.id),item.id+' resale');
  }
  for (const id of ['pattern-rock','seal-boss','skill-shard','sky-plume','heal-full']) {
    assert.ok(isProtectedItem(id));
    assert.ok(!listSellable().some(row=>row.item.id===id));
    reject(()=>sellItem(id,1));
    const quote=listFullStacks().find(row=>row.item.id===id);
    assert.deepEqual(sellFromFullStack(id,1),{ok:true,earned:quote.unitPrice,remaining:98});
    reject(()=>sellFromFullStack(id,1));
  }
  assert.deepEqual(sellFromFullStack('dust-exp',10),{ok:true,earned:demo?0:100,remaining:89});
  if (demo) {
    const before=writes;
    const full=buyItem('shop-herbs','mistleaf',1);
    assert.ok(full.ok && full.received===0);
    assert.ok(craftItem('heal-low').ok);
    assert.ok(refillPlaytestSupplies().ok);
    assert.equal(writes,before,'full stacks must not cause repeated writes');
    assert.equal(held('mistleaf'),ITEM_STACK_MAX);
    seed({'heal-low':99,'heal-high':55,'pattern-rock':2,'skill-shard':1});
    const old=structuredClone(raw()),updates=writes;
    assert.ok(refillPlaytestSupplies().ok);
    assert.equal(writes,updates+1,'refill must be a single transaction');
    const expected={...all(30),'heal-low':99,'heal-high':55};
    assert.deepEqual(raw(),{...old,inventory:expected},'nothing outside inventory may change');
    assert.ok(refillPlaytestSupplies().ok);
    assert.equal(writes,updates+1,'refill must be idempotent');
    await reload();
    assert.deepEqual(raw().inventory,expected);
    for (const id of ['sky-plume','sea-tear','dragon-scale','pattern-rock','dust-exp','skill-shard']) {
      assert.equal(held(id),30,id);
    }
    for (const {shop,listings} of listShop()) for (const {item,owned} of listings) {
      const claim=buyItem(shop.id,item.id,99,owned);
      assert.ok(claim.ok);
      assert.equal(held(item.id),Math.max(owned,89));
      assert.equal(claim.received,held(item.id)-owned);
      assert.equal(raw().cores,0);
    }
  } else {
    reject(()=>refillPlaytestSupplies());
    reject(()=>buyItem('shop-herbs','mistleaf',1));
    seed({mistleaf:4},0);
    reject(()=>buyItem('shop-herbs','mistleaf'));
    seed(all(99),Number.MAX_SAFE_INTEGER);
    reject(()=>sellItem('mistleaf'));
    reject(()=>sellFromFullStack('mistleaf',1));
    reject(()=>fulfillOrder(menu().orders[0].id));
  }

  // All four starting patches can fund a zero-core brew plus any first-tier order.
  assert.equal(sites.length,49);
  assert.equal(new Set(sites.map(s=>s.id)).size,sites.length);
  const first=sites.find(s=>s.id==='forage-harbor-01');
  if (demo) {
    seed();
    for (const site of sites) {
      const before=held(site.itemId);
      assert.ok(gatherHerb(site.id).ok,site.id);
      assert.ok(gatherHerb(site.id).ok,site.id);
      assert.equal(held(site.itemId),Math.min(89,before+site.count*2));
    }
    await reload();
    assert.deepEqual(raw().trade,readTradeLedger());
    assert.deepEqual(menu().gathered,[]);
    seed({[first.itemId]:99});
    const before=writes;
    assert.ok(gatherHerb(first.id).ok);
    assert.equal(held(first.itemId),99);
    assert.equal(writes,before);
    seed({[first.itemId]:88});
    const stamp=menu().orders[0].id;
    save.writeSaveRecord('game',{...raw(),trade:{...readTradeLedger(),gathered:[first.id],completed:[stamp]}});
    game.refreshGameState();
    assert.equal(menu().gathered.length,0);
    assert.ok(gatherHerb(first.id).ok);
    assert.equal(held(first.itemId),89);
    const record=structuredClone(raw());
    assert.ok(fulfillOrder(stamp).ok);
    assert.ok(fulfillOrder(stamp).ok);
    assert.deepEqual(raw(),record);
  } else {
    seed({[first.itemId]:100-first.count});
    reject(()=>gatherHerb(first.id));
    assert.ok(!menu().gathered.includes(first.id));
    seed({[first.itemId]:99-first.count});
    assert.ok(gatherHerb(first.id).ok);
    assert.equal(held(first.itemId),99);
    seed();
    for (const site of sites.slice(0,4)) assert.ok(gatherHerb(site.id).ok);
    const starter=menu();
    assert.equal(starter.recipes.filter(r=>!r.reputation).length,8);
    assert.ok(craftItem('heal-low',1,0).ok);
    const stale=starter.orders[0];
    stale.needs.length=0;
    stale.cores=Number.MAX_SAFE_INTEGER;
    const current=menu().orders[0];
    assert.ok(current.needs.length>0);
    assert.ok(fulfillOrder(starter.orders[0].id).ok);
    assert.equal(raw().cores,current.cores);
    assert.equal(menu().reputation,1);
    seed();
    for (const site of sites) {
      const before=held(site.itemId);
      assert.ok(gatherHerb(site.id).ok,site.id);
      assert.equal(held(site.itemId),before+site.count);
      reject(()=>gatherHerb(site.id));
    }
    await reload();
    assert.equal(menu().gathered.length,49);
    const leapStart=clock;
    clock+=1000;
    assert.equal(menu().day,'2028-02-29');
    assert.equal(menu().gathered.length,0);
    assert.ok(gatherHerb(first.id).ok);
    clock+=86400000;
    assert.equal(menu().day,'2028-03-01');
    assert.ok(gatherHerb(first.id).ok);
    await reload();
    clock=leapStart;
    assert.equal(menu().gathered.length,49);
    reject(()=>gatherHerb(first.id));
  }
  const malformed=readTradeLedger({day:todayKey(),reputation:-1,gathered:[first.id,first.id,'bad'],
    completed:['bad'],past:{unknown:{'2028-02':1},[first.id]:{'2028-13':3,'2028-02':2**30}}});
  assert.deepEqual(malformed,{day:todayKey(),reputation:0,gathered:[first.id],completed:[]});

  // No order can be filled for profit entirely from retail purchases.
  const calendar=new Set(),customers=new Set();
  seed(all(20));
  for (let d=0;d<60;d++,clock+=86400000) {
    const a=menu(),b=menu();
    assert.deepEqual(a.orders,b.orders);
    assert.deepEqual(a.orders.map(o=>o.reputation),demo?[0,0,0]:[1,2,3]);
    calendar.add(a.orders.map(o=>o.title).join('/'));
    for (const order of a.orders) {
      assert.ok(order.ready && !order.done && order.story.length>12);
      assert.ok([...merchants,...courtiers].some(p=>p.name===order.resident),order.resident);
      customers.add(order.resident);
      const cost=order.needs.reduce((sum,n)=>sum+n.count*prices.get(n.itemId),0);
      assert.ok(demo ? order.cores===0 : order.cores<cost && order.cores>cost/2,order.title);
    }
  }
  assert.deepEqual([calendar.size,customers.size],[60,15]);
  clock=Date.parse('2028-12-31T15:59:59Z');
  seed(all(20));
  const firstDay=menu().orders;
  let earned=0;
  for (let d=0;d<3;d++) {
    if (d) clock+=d===1?1000:86400000;
    const orders=menu().orders;
    if (d) reject(()=>fulfillOrder(firstDay[0].id));
    if (d===1) assert.equal(menu().day,'2029-01-01');
    for (const o of orders) {
      const inv={...raw().inventory};
      assert.ok(fulfillOrder(o.id).ok);
      earned+=o.cores;
      if (demo) {
        assert.ok(fulfillOrder(o.id).ok);
        assert.deepEqual(raw().inventory,inv);
      } else {
        for (const n of o.needs) assert.equal(held(n.itemId),inv[n.itemId]-n.count);
        reject(()=>fulfillOrder(o.id));
      }
    }
    await reload();
    assert.equal(menu().reputation,demo?0:6*(d+1));
    assert.equal(raw().cores,earned);
    assert.ok(menu().orders.every(o=>demo ? !o.done && o.ready : o.done && !o.ready));
  }
  clock=Date.parse('2028-12-31T15:59:59Z');
  for (const o of firstDay) {
    if (demo) assert.ok(fulfillOrder(o.id).ok);
    else reject(()=>fulfillOrder(o.id));
  }
  assert.equal(menu().reputation,demo?0:18);
  const futureRaw=readTradeLedger({day:'2099-03-01',gathered:[first.id],completed:['2099-03-01:local'],reputation:3});
  assert.equal(futureRaw.gathered.length,0);
  const future=readTradeLedger(futureRaw,'2099-03-01');
  assert.deepEqual(future.gathered,[first.id]);
  assert.deepEqual(future.completed,['2099-03-01:local']);
  const recipes=menu().recipes;
  assert.equal(recipes.length,14);
  assert.ok(recipes.every(r=>r.max>0));
  for (const r of recipes) {
    const materials=Object.fromEntries(r.needs.map(n=>[n.itemId,n.count*3]));
    assert.equal(Object.keys(materials).length,r.needs.length);
    const marketCost=r.needs.reduce((sum,n)=>sum+prices.get(n.itemId)*n.count,r.fee);
    const price=prices.get(r.itemId)*r.count;
    assert.ok(price>marketCost && (demo||marketCost>price/2),r.id+' craft and resell');
    if (demo) {
      seed();
      const free=menu().recipes.find(row=>row.id===r.id);
      assert.deepEqual([free.fee,free.reputation,free.reason,free.max],[0,0,undefined,99]);
      assert.ok(craftItem(r.id,2,0).ok);
      reject(()=>craftItem(r.id,2,0));
      assert.deepEqual(raw().inventory,{[r.itemId]:2*r.count});
      assert.equal(raw().cores,0);
      seed({...materials,[r.itemId]:88});
      assert.ok(craftItem(r.id,99).ok);
      assert.deepEqual(raw().inventory,{...materials,[r.itemId]:89});
      assert.equal(raw().cores,0);
      seed({[r.itemId]:99});
      const before=writes;
      assert.ok(craftItem(r.id,99).ok);
      assert.equal(held(r.itemId),99);
      assert.equal(writes,before);
      continue;
    }
    if (r.reputation) {
      seed(materials,100,r.reputation-1);
      reject(()=>craftItem(r.id));
    }
    if (r.fee) {
      seed(materials,r.fee-1,18);
      reject(()=>craftItem(r.id));
    }
    seed(materials,100,r.reputation);
    const quote=menu().recipes.find(row=>row.id===r.id);
    assert.equal(quote.max,3,r.id);
    reject(()=>craftItem(r.id,4));
    assert.ok(craftItem(r.id,2,0).ok);
    reject(()=>craftItem(r.id,2,0));
    assert.equal(held(r.itemId),2*r.count);
    assert.equal(raw().cores,100-2*r.fee);
    for (const n of r.needs) assert.equal(held(n.itemId),n.count);
    assert.ok(craftItem(r.id).ok);
    reject(()=>craftItem(r.id));
    seed({...materials,[r.itemId]:98},100,18);
    reject(()=>craftItem(r.id,2));
    assert.ok(craftItem(r.id).ok);
    assert.equal(held(r.itemId),99);
    reject(()=>craftItem(r.id));
  }

  // Material use, overhealing, irrelevant cures and revival must not consume items.
  seed(all(5));
  const full={companionId:'test',maxHp:100,hp:100};
  for (const id of ['heal-low','heal-mid','heal-high','heal-full','cleanse-all','cure-poison','mistleaf']) {
    reject(()=>useItemInBattle(id,full));
  }
  for (const item of listItems().filter(i=>i.battleUsable)) reject(()=>useItemInBattle(item.id,{...full,hp:0}));
  assert.deepEqual(useItemInBattle('heal-mid',{...full,hp:35}).effect,{kind:'heal',amount:55});
  assert.deepEqual(useItemInBattle('heal-mid',{...full,hp:92}).effect,{kind:'heal',amount:8});
  for (const [id,stat,multiplier] of [['power-tonic','attack',1.3],['ward-tonic','defense',1.35]]) {
    assert.deepEqual(useItemInBattle(id,full).effect,{kind:'boost',stat,multiplier,turns:3});
    assert.equal(held(id),4);
  }
  const negative=Object.keys(STATUS_LABELS);
  assert.equal(negative.length,10);
  assert.deepEqual(useItemInBattle('cleanse-all',{...full,statuses:[...negative,'regen']}).effect.cleared,negative);
  assert.deepEqual(useItemInBattle('heal-full',{...full,statuses:['burn']}).effect.cleared,['burn']);
  await reload();
  assert.equal(held('heal-mid'),3);
  console.log(JSON.stringify({ok:true,demo,shops:shops.length,sites:sites.length,recipes:recipes.length,
    residents:customers.size,boards:calendar.size,earned,denied}));
} finally {
  await service?.close();
  Date.now=realNow;
  hooks.deregister();
}
