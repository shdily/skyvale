// Run with node --single-threaded --v8-pool-size=1 scripts/qa/field-tracks.mjs.
// Replay the real camp controls in memory, without a DOM, a save or a renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require=createRequire(import.meta.url);
const root=fileURLToPath(new URL('../../src/world/',import.meta.url));
const cache=new Map();
function load(path) {
  if(cache.has(path))return cache.get(path);
  const source=readFileSync(path,'utf8');
  const js=ts.transpileModule(source,{fileName:path,compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,
  }}).outputText;
  const result={};
  cache.set(path,result);
  new Function('exports','require',js)(result,id=>{
    if(Object.hasOwn(externals,id))return externals[id];
    if(id.endsWith('.json'))return require(resolve(dirname(path),id));
    assert(id.startsWith('.'),'unexpected dependency '+id);
    return load(resolve(dirname(path),id+'.ts'));
  });
  return result;
}

let hooks=[],index=0,tree=[],selected,closed=0,meet=0;
const externals={
  '../../app/playtest':{playtest:false},
  react:{useState(init){
    const i=index++;
    if(!(i in hooks))hooks[i]=typeof init==='function'?init():init;
    return [hooks[i],value=>{hooks[i]=typeof value==='function'?value(hooks[i]):value;}];
  }},
  'react/jsx-runtime':require('react/jsx-runtime'),
  '@/ui/components':{Dialog:'dialog'},'@/app/toast':{toast(){}},
  './SpeciesPortrait':{SpeciesPortrait:'portrait'},'./VoyageIcon':{MenuIcon:'icon'},
  './field-camp.css':{},'../rpg/petBreeding':{},
  '../state/rosterState':{
    ROSTER_BOX_CAP:200,
    rosterBoxCount:roster=>roster.instances.length,
    setFieldTrail(speciesId,timeSlot,weather) {
      if(!speciesId){selected=null;return true;}
      assert(field.trailSlot(speciesId,timeSlot,props.game.level,weather));
      selected=field.readTrail({speciesId,timeSlot,weather,steps:0});
      return !!selected;
    }
  }
};
const wild=load(resolve(root,'rpg/wildEncounter.ts'));
const field=load(resolve(root,'rpg/fieldTrail.ts'));
const stats=load(resolve(root,'rpg/petStats.ts'));
const {ROAMING_SPOTS}=load(resolve(root,'render/roamingCatalog.ts'));
const {WILD_CLEARINGS,clearingSpot}=load(resolve(root,'render/wildClearings.ts'));
const {HARBOR_MEADOW}=load(resolve(root,'render/adventureLocations.ts'));
const {FieldCamp}=load(resolve(root,'ui/FieldCamp.tsx'));
const sites=[...ROAMING_SPOTS,...WILD_CLEARINGS.map((_,i)=>clearingSpot(i))];
const compass=['东','东南','南','西南','西','西北','北','东北'];
const bearing=s=>compass[(Math.round(Math.atan2(s.z-HARBOR_MEADOW.z,s.x-HARBOR_MEADOW.x)*4/Math.PI)+8)%8];
const props={initialPage:'tracks',game:{level:1,petDex:{entries:{}}},roster:{instances:[],daycare:{}},
  onClose(){closed++;},onMeet(){meet++;}};
function walk(node) {
  if(Array.isArray(node))return node.map(walk).join('');
  if(!node || typeof node!=='object')return typeof node==='boolean'?'':String(node??'');
  if(typeof node.type==='function')return walk(node.type(node.props));
  const text=walk(node.props.children);
  tree.push({type:node.type,...node.props,text,key:node.key});
  return text;
}
const button=text=>tree.find(n=>n.type==='button'&&n.text===text);
function render(reset=false) {
  if(reset)hooks=[];
  index=0;tree=[];
  const text=walk(FieldCamp(props));
  const select=tree.find(n=>n.type==='select');
  const options=tree.filter(n=>n.type==='option');
  const cards=tree.filter(n=>n.type==='button' && n['data-active']!==undefined);
  assert(tree.find(n=>n.type==='dialog').bodyScroll);
  assert.equal(select['aria-label'],'寻迹区域');
  assert.equal(options.length,wild.FIELD_REGIONS.length);
  for(const option of options)assert.equal(option.disabled,props.game.level<wild.regionById(option.value).requiredLevel);
  assert(cards.every(c=>c.type==='button' && typeof c.onClick==='function'));
  return {text,select,options,cards};
}

const found=new Set(),restored=new Set(),starter=new Set();
let blocked=0,enabled=0;
for(const time of wild.TIME_SLOTS)for(const weather of ['clear','rain','snow','storm','sunset']) {
  Object.assign(props,{time,weather});
  props.game.level=1;
  const home=render(true);
  assert(home.text.includes('偶遇的机会') && !home.text.includes('即可遇见'));
  const first=home.cards[0];
  assert(!first.disabled && field.trailLength(first.key)===64);
  starter.add(first.key);
  props.game.petDex.entries[first.key]={caught:1};
  assert.notEqual(render().cards[0].key,first.key);
  props.game.petDex.entries={};
  for(const region of wild.FIELD_REGIONS) {
    props.game.level=region.requiredLevel;
    const initial=render(true);
    assert(!initial.options.find(o=>o.value===region.id).disabled);
    initial.select.onChange({target:{value:region.id}});
    const {text,cards}=render();
    assert.equal(cards.length,region.slots.length);
    assert(sites.some(s=>s.regionId===region.id && text.includes('朝岚花坡往'+bearing(s)+' · '+s.placeName)),
      region.id+' bearing disagrees with the field');
    const pref=wild.fieldAffinity(region.id);
    if(pref.time)assert(text.includes(wild.TIME_SLOT_LABELS[pref.time]+'或'+wild.WILD_WEATHER_LABELS[pref.weather]));
    for(const card of cards) {
      const slot=wild.speciesSlot(card.key);
      const active=wild.availableIn(slot,time,weather);
      assert.equal(card.disabled,!active);
      if(!active){blocked++;assert(card.text.includes(wild.habitatHint(slot)));continue;}
      enabled++;
      if(found.has(card.key))continue;
      const old=closed;
      card.onClick();
      assert.equal(closed,old+1);
      assert.equal(selected.speciesId,card.key);
      const hit=wild.rollEncounter(region.id,789,{playerLevel:props.game.level,
        timeSlot:selected.timeSlot,weather:selected.weather,trackedSpecies:selected.speciesId});
      assert.equal(hit.speciesId,card.key);
      found.add(card.key);
      props.roster.trail={...selected,steps:field.trailLength(card.key)};
      // A valid trail keeps the original conditions when the sky changes.
      props.time=time==='day'?'night':'day';
      props.weather=weather==='rain'?'clear':'rain';
      const resume=render(true);
      assert.equal(resume.select.value,region.id);
      assert.equal(resume.cards[0].key,card.key);
      assert(resume.cards.every(c=>c.disabled) && resume.cards[0]['data-active']);
      assert(resume.cards[0].text.includes('寻迹中') && !resume.cards[0].text.includes('待时机'));
      assert.equal(button('接近目标').disabled,false);
      button('接近目标').onClick();
      restored.add(card.key);
      delete props.roster.trail;
      Object.assign(props,{time,weather});
    }
  }
}
assert.deepEqual(found,new Set(stats.EXPANDED_SPECIES.map(s=>s.id)));
assert.deepEqual(found,restored);
assert.equal(meet,found.size);
assert(starter.size>=2 && blocked>0);
props.roster.trail={...selected,steps:0};
render(true);
assert(!button('继续赶路').disabled);
button('放弃本次寻迹').onClick();
render();
button('保留').onClick();
render();
assert(selected && button('继续赶路'));
props.roster.instances=Array(externals['../state/rosterState'].ROSTER_BOX_CAP).fill({});
props.roster.trail.steps=field.trailLength(selected.speciesId);
render();
assert(button('接近目标').disabled);
button('放弃本次寻迹').onClick();
render();
button('确认清除进度').onClick();
assert.equal(selected,null);
console.log('PASS field tracks',{regions:wild.FIELD_REGIONS.length,species:found.size,restored:restored.size,
  enabled,blocked,starter:starter.size});
