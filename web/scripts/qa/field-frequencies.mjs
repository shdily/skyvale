// From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/field-frequencies.mjs
// Test natural encounters on the same real bank geometry as RoamingPets.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id+'.ts',src));

const {MacroContinentTerrain}=await load('render/macroTerrain');
const {computeLook}=await load('render/look');
const {renderedGround}=await load('render/renderedGround');
const {RoamingPets,ROAMING_SPOTS}=await load('render/RoamingPets');
const {WILD_CLEARINGS,clearingSpot}=await load('render/wildClearings');
const {captureChanceForSpecies,resolveCapture,BARE_HAND_ID}=await load('rpg/petCapture');
const {seedFromString}=await load('rpg/petIV');
const {EXPANDED_SPECIES}=await load('rpg/petStats');
const {FIELD_REGIONS,fieldEncounterPool,regionById,requiresWater,rollFieldEncounter,TIME_SLOTS}=await load('rpg/wildEncounter');
const species=new Map(EXPANDED_SPECIES.map(o=>[o.id,o]));
const anchors=[...ROAMING_SPOTS,...WILD_CLEARINGS.map((_,i)=>clearingSpot(i))];

const {Vector3}=await import('three');
const {RegionalSky}=await load('render/regionalSky');
const {fieldPlan,fieldReplay}=await import('./hd-live-checks.mjs');
const targets=['dew-snail','mist-fox','chime-bud','fluff-sparrow','mist-butterfly'];
const plan=await fieldPlan(targets.map(id=>({id,kind:'roaming'})));
assert.equal(plan.trips.length,targets.length);
assert.equal(plan.unmapped.length,0);

// Read the browser test's fixture only. Importing that entry point would
// launch Playwright. The first meadow roll precedes opening the clock menu.
const journey=readFileSync(new URL('./field-journey.mjs',import.meta.url),'utf8');
const match=journey.match(/report\.fieldReplay=\{seed:(\d+),first:'([^']+)',second:'([^']+)'/);
assert(match,'missing first-contact fixture');
const meadowSeed=Number(match[1]);
assert.deepEqual(match.slice(2),['mist-butterfly','dew-snail']);

function replay(ground,compact){
  const pets=new RoamingPets(ground,compact,fieldReplay.seed);
  const feet=new Vector3(),visited=new Set();
  for(const detail of [false,true])for(const entry of plan.trips){
    const {id}=entry;
    const {spotId,x,z,yaw}=detail?entry.detail:entry;
    const site=ROAMING_SPOTS.find(p=>p.id===spotId);
    assert(site && !visited.has(spotId) && Math.hypot(x-site.x,z-site.z)<1e-6);
    visited.add(spotId);
    const px=x+1.5*Math.cos(yaw)+4.2*Math.sin(yaw);
    const pz=z-1.5*Math.sin(yaw)+4.2*Math.cos(yaw);
    feet.set(px,ground(px,pz),pz);
    pets.update(1/60,feet,false,fieldReplay.clock,fieldReplay.weather,1);
    const r=pets.sightings.find(s=>s.spot.id===spotId);
    assert.equal(r.pool,null,spotId+' changed shoreline');
    assert.equal(r.individual?.speciesId,id,spotId);
    assert.equal(r.model?.mesh.visible,true);
    assert.equal(r.model.mesh.userData.speciesId,id);
    // A separate sweep must work even after the first visitor expires.
    pets.update(53,feet.set(2100,0,0),true,fieldReplay.clock,fieldReplay.weather,1);
  }
  pets.dispose();
  const fresh=new RoamingPets(ground,compact,meadowSeed);
  const sky=new RegionalSky('day');
  sky.move(-65,-18);
  assert.equal(sky.weather,'sunset');
  fresh.update(0,feet.set(-65,ground(-65,-18),-18),false,sky.time,sky.weather,1);
  const checks=['dawn-grass:mist-butterfly','dawn-grass:fluff-sparrow'];
  for(const [i,id]of checks.entries()){
    const r=fresh.sightings.find(s=>s.spot.id===id);
    const hit=r.individual;
    assert.equal(hit?.speciesId,match[i+2]);
    assert.equal(r.model.mesh.userData.speciesId,hit.speciesId);
    if(!i){
      assert.equal(hit.level,2);
      assert.equal(Object.values(hit.ivs).reduce((a,b)=>a+b,0),222);
      const rainy=rollFieldEncounter(r.spot.regionId,hit.seed,{timeSlot:'day',weather:'rain',
        biome:r.spot.biome,shore:!!r.pool,playerLevel:1});
      assert.notEqual(rainy.speciesId,hit.speciesId);
    }
    fresh.update(1/60,feet,true,'day','rain',1);
    assert.equal(r.individual,hit);
  }
  fresh.dispose();
}

const sample=(compact)=>{
 const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
 const ground=renderedGround(terrain.group),pets=new RoamingPets(ground,compact,1);
 const list=anchors.map(s=>({...s,shore:!!pets.poolAt(s,ground(s.x,s.z)),level:regionById(s.regionId).requiredLevel}));
 pets.dispose();
 replay(ground,compact);
 terrain.dispose();
 return list;
};
const sites=sample(true);

assert.deepEqual(sites,sample(false),'terrain tiers must agree on which banks can host swimmers');
assert.equal(species.size,87);
assert.equal([...species.keys()].filter(requiresWater).length,6);
assert.deepEqual(new Set(FIELD_REGIONS.flatMap(r=>r.slots.map(s=>s.speciesId))),new Set(species.keys()));

const climates=['clear','rain','snow','storm','sunset'];
const pct=n=>Number((100*n).toFixed(3));
const probabilities=()=>new Map([...species.keys()].map(id=>[id,0]));
const sorted=(chances)=>[...chances].sort((a,b)=>a[1]-b[1]);

// Equal visits to currently unlocked anchors. No region selection, tracking,
// guaranteed rewards or rerolls: use the first individual and first bare-hand
// throw for 64 journeys, with the same journey seeds under all four skies.
function rankSurvey(playerLevel){
  const unlocked=sites.filter(s=>s.level<=playerLevel);
  const wet=unlocked.filter(s=>s.shore).length;
  const natural=probabilities(),seen=new Set(),caught=new Set();
  const rarity={common:0,rare:0,epic:0,legendary:0};
  let draws=0,worst=1,lowestSwimmer=1,lowestLand=1,peakLegendary=0;
  for(const timeSlot of TIME_SLOTS)for(const weather of climates){
    const measured=(timeSlot==='day'||timeSlot==='night') && (weather==='clear'||weather==='rain');
    const odds=probabilities();
    let legendary=0;
    for(const {id,regionId,biome,shore} of unlocked){
      const options={playerLevel,timeSlot,weather,biome,shore};
      const pool=fieldEncounterPool(regionId,options);
      assert.equal(pool.length,shore?87:81);
      const total=pool.reduce((sum,s)=>sum+s.weight,0);
      assert(total>0 && total<2**32);
      let aquatic=0;
      for(const {speciesId,weight}of pool){
        assert(Number.isSafeInteger(weight) && weight>0);
        const p=weight/total;
        if(requiresWater(speciesId)){
          assert(shore);
          aquatic+=p;
          lowestSwimmer=Math.min(lowestSwimmer,p);
        }else lowestLand=Math.min(lowestLand,p);
        const tier=species.get(speciesId).rarity;
        const share=p/unlocked.length;
        odds.set(speciesId,odds.get(speciesId)+share);
        if(tier==='legendary')legendary+=share;
        if(measured){
          natural.set(speciesId,natural.get(speciesId)+share/4);
          rarity[tier]+=share/4;
        }
      }
      if(shore)assert(aquatic>.3 && aquatic<.6,id+' aquatic share '+aquatic);
      if(!measured)continue;
      for(let journey=0;journey<64;journey++){
        const seed=seedFromString(journey+'|'+id);
        const hit=rollFieldEncounter(regionId,seed,options);
        const {speciesId,level}=hit;
        assert(shore || !requiresWater(speciesId));
        assert(level>=1 && (playerLevel>1 || level<=3));
        const chance=captureChanceForSpecies(speciesId,{hp:1,maxHp:1,level,itemId:BARE_HAND_ID});
        const roll=resolveCapture(chance,seedFromString(seed+'|throw|0'),{rarity:species.get(speciesId).rarity,level});
        if(roll.caught)caught.add(speciesId);
        seen.add(speciesId);
        draws++;
      }
    }
    peakLegendary=Math.max(peakLegendary,legendary);
    worst=Math.min(worst,...odds.values());
  }
  // Also bound each climate separately, so good weather cannot mask a
  // near-zero chance at night or during a storm. These are analytical odds.
  assert(worst>=1/3200 && lowestLand>=1/3000 && lowestSwimmer>=1/35);
  assert(peakLegendary<.04);
  assert(rarity.common>rarity.rare && rarity.rare>rarity.epic && rarity.epic>rarity.legendary);
  assert.deepEqual(seen,new Set(species.keys()),'natural coverage at level '+playerLevel);
  assert(caught.size>=80,'first throw coverage at level '+playerLevel);
  const [least,p]=sorted(natural)[0];
  return {playerLevel,sites:unlocked.length,wet,draws,seen:seen.size,firstThrowCaught:caught.size,
    least,oneIn:Math.round(1/p),legendaryPct:pct(rarity.legendary),
    worstClimateOneIn:Math.round(1/worst),minSwimmerPct:pct(lowestSwimmer)};
}

// Independently exercise the same seed advancement as retirement or a long
// absence in a single journey. The one novice bank must support all swimmers.
const bank=sites.find(s=>s.level===1 && s.shore);
assert(bank);
const school=new Set();
let seed=seedFromString('returning-player|'+bank.id);
for(let i=0;i<512;i++){
  const {speciesId}=rollFieldEncounter(bank.regionId,seed,{playerLevel:1,biome:bank.biome,
    shore:true,timeSlot:TIME_SLOTS[i%4],weather:climates[i%5]});
  if(requiresWater(speciesId))school.add(speciesId);
  seed=seedFromString(bank.id+'|'+seed);
}
assert.deepEqual(school,new Set([...species.keys()].filter(requiresWater)));
const ranks=Array.from({length:10},(_,i)=>rankSurvey(i+1));
assert(ranks[0].legendaryPct<ranks.at(-1).legendaryPct);
console.log(JSON.stringify({pass:true,tiers:2,climates:20,bank:bank.id,school:school.size,ranks}));
