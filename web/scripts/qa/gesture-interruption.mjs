// From web/ run node --single-threaded scripts/qa/gesture-interruption.mjs.
// Real WorldPage callbacks and layout effects, OSS rigs, input controller,
// partner scenes, action arena, HUD input and in-memory transactions.
// Run from web/. No browser, GPU, timers, persistent writes or asset downloads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileFunction } from 'node:vm';
import * as THREE from 'three';
import ts from 'typescript';

const root = pathToFileURL(resolve('src') + sep);
const report = { ok:false, transfers:0, mounts:0, visitorReturns:0, landings:0,
  blocked:0, losses:0, replacements:0, exits:0, scenes:0, carePayments:0,
  wards:0, swaps:0, skills:0, remedies:0, pauses:0, retreats:0, victories:0,
  statusFreezes:0,energyPaid:0,pointerLosses:0,pointerReleases:0,errors:[] };
const memory = globalThis.gestureSave = { writes:0 };
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="oss",getHdModel=()=>undefined,getHdModels=()=>[]',
  'world/render/painterly/globalAir.ts':'export function patchPainterlyAir(){}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null} export function createBrushedBronzeMaterial(){} export function createWeatheredStoneMaterial(){}',
  'scene3d/shared/studioKit.ts': 'export function makeSeededRandom(){throw Error("Unexpected world build")} export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': `
    const store = globalThis.gestureSave;
    export const readSaveRecord = key => key==='game' ? structuredClone(store.game) : undefined;
    export function writeSaveRecord(key,data) {
      if(key!=='game'||!store.game)throw Error('Unexpected save');
      store.game=structuredClone(data); store.writes++;
    }`,
  'app/gameState.ts': 'export const getGameSnapshot=()=>globalThis.gestureSave.game,readGame=()=>structuredClone(getGameSnapshot()),refreshGameState=()=>{};',
  'app/playtest.ts':'export const playtest=false;',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) id = new URL(id,ctx.parentURL).href;
    if (!id.startsWith(root.href)) return next(id,ctx);
    if (!/\.(ts|json)(\?|$)/.test(id)) id += '.ts';
    return { url:id, format:'module', importAttributes:{}, shortCircuit:true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(root.href)) return next(url,ctx);
    const key = url.slice(root.href.length);
    let source = fixtures[key];
    if (!source) {
      const text = readFileSync(new URL(url),'utf8');
      source = /\.json(\?|$)/.test(key)
        ? 'const data='+text+';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(text,{ mode:'transform' });
    }
    return { format:'module',source,shortCircuit:true };
  },
});
globalThis.window = new EventTarget();
globalThis.HTMLElement = class extends EventTarget {};
window.innerHeight = 900;
window.matchMedia = () => new EventTarget();
globalThis.document = Object.assign(new EventTarget(),{body:{dataset:{}}, hidden:false});
const load = name => import(new URL('world/'+name+'.ts',root));
const noop = () => {};

// Use the actual key handlers, not a second implementation of the key map.
// Both hooks below are ordinary TypeScript and do not need a JSX renderer.
function uiFunctions(name,names,bindings={},owner) {
  const text=readFileSync(new URL('world/ui/'+name+'.tsx',root),'utf8');
  const file=ts.createSourceFile(name+'.tsx',text,ts.ScriptTarget.Latest,true);
  const scope=owner?file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===owner).body:file;
  const rows=scope.statements.filter(n=>ts.isFunctionDeclaration(n) ? names.includes(n.name?.text)
    : ts.isVariableStatement(n) && n.declarationList.declarations.some(d=>names.includes(d.name.getText(file))));
  const code=stripTypeScriptTypes(rows.map(r=>r.getText(file).replace(/^export\s+/, '')).join('\n'),{mode:'transform'});
  return compileFunction(code+'\nreturn {'+names.join(',')+'}',Object.keys(bindings),
    {filename:name+'.gestures.js'})(...Object.values(bindings));
}

function combatInput(bindCombat,arena,pause) {
  const root=new EventTarget(),attributes=new Set(),hints=[];
  const captures=new Map();
  const touchTarget = action => ({
    dataset:{action},
    setPointerCapture(id){captures.set(id,this);},
    hasPointerCapture(id){return captures.get(id)===this;},
    releasePointerCapture(id){assert.equal(captures.get(id),this);captures.delete(id);},
  });
  const stick={...touchTarget('stick'),firstElementChild:{style:{}},
    getBoundingClientRect:()=>({left:0,top:0,width:100,height:100})};
  const attack={
    ...touchTarget('attack'),
    toggleAttribute:(name,on)=>on ? attributes.add(name) : attributes.delete(name),
    removeAttribute:name=>attributes.delete(name),
  };
  root.querySelector=selector=>selector==='.action-hud__stick'?stick:attack;
  let target;
  root.closest=selector=>selector==='[data-action]'?target:null;
  function pointer(type,id,action,x=50) {
    target=action==='stick'?stick:action==='attack'?attack:undefined;
    const source=type==='pointerdown'?root:window;
    source.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{
      pointerType:'touch',pointerId:id,button:0,buttons:type==='pointerdown'?1:0,clientX:x,clientY:50,
    }));
    target=undefined;
  }
  const handler=bindCombat(root,arena,pause,text=>hints.push(text));
  function send(type,code,extra) {
    const key=code==='Space'?' ':code.startsWith('Key')?code.slice(3).toLowerCase():code.replace(/^Digit/,'');
    const e=Object.assign(new Event(type,{cancelable:true}),{code,key},extra);
    window.dispatchEvent(e);
    return e.defaultPrevented;
  }
  return {...handler,hints,attributes,pointer,captures,down:(code,extra)=>send('keydown',code,extra),
    up:code=>send('keyup',code),tap(code) {
      assert(send('keydown',code),'unhandled arena key '+code);
      send('keyup',code);
    }};
}

// Extract complete functions by AST, following references to adjacent helpers.
// This also pulls in new dependencies such as canMeetOnFoot and cancelFieldGesture
// when their location or declaration order changes.
function session(bindings) {
  const source = readFileSync(new URL('world/WorldPage.tsx',root),'utf8');
  const file = ts.createSourceFile('WorldPage.tsx',source,ts.ScriptTarget.Latest,true);
  const outer = file.statements.filter(ts.isFunctionDeclaration);
  const inner = outer.find(f => f.name?.text === 'WorldSession').body.statements;
  const callbacks = inner.filter(ts.isVariableStatement)
    .flatMap(row => [...row.declarationList.declarations])
    .filter(d => d.initializer && ts.isIdentifier(d.name));
  const declarations = new Map([...outer,...callbacks].map(d => [d.name.text,d]));
  // Resolve both sides of a useState tuple. resetEncounter clears these
  // through their actual setters even if no exploration panel is mounted.
  for (const row of inner.filter(ts.isVariableStatement)) {
    for (const d of row.declarationList.declarations) {
      if (!ts.isArrayBindingPattern(d.name) || !d.initializer || !ts.isCallExpression(d.initializer)
        || d.initializer.expression.getText(file) !== 'useState') continue;
      for (const field of d.name.elements) {
        if (ts.isBindingElement(field) && ts.isIdentifier(field.name)) declarations.set(field.name.text,d);
      }
    }
  }
  const layout = inner.filter(s => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression)
    && s.expression.expression.getText(file) === 'useLayoutEffect'
    && /world\.(visitor\.select|pendingGesture\s*=)|document\.body\.dataset\.skyAction|otherInputLock\.current\) world\.cruise\.lockInput/.test(s.getText(file)));
  assert(layout.length, 'partner selection effect not found');
  const names = [
    'fieldCompanion','advancePartner','cancelFieldGesture','canMeetOnFoot','contactRequiresLanding','placeRider',
    'openGestures','closeGestures','playGesture','openTraining','closeTraining','toggleRiding',
    'equipFromRoster','careForPartner','checkCare','playScene','inviteGuest','showPartner','useCompanionAbility',
    'challenge','startAction','startWorldBattle','pauseAction','finishAction','resetEncounter',
    'ritualRef','discovery','setDiscovery','discoveryReward','setDiscoveryReward','trailNote','setTrailNote','journalOrigin','setJournalOrigin',
  ];
  assert(layout.some(s=>s.getText(file).includes('world.visitor.select')));
  assert(layout.some(s=>s.getText(file).includes('world.pendingGesture')));
  const lock = inner.find(n=>ts.isExpressionStatement(n) && n.getText(file).startsWith('otherInputLock.current ='));
  assert(lock && layout.length >= 4,'arena visibility and input effects');
  const selected = new Set([...layout,lock]);
  // Preserve the order in which the live frame handler accepts a guest,
  // starts a call, and advances the two actors. No extra timers in the test.
  let sceneFrame;
  function findFrame(node) {
    if(ts.isBlock(node)) {
      const rows=node.statements;
      const end=rows.findIndex(r=>ts.isExpressionStatement(r)
        && r.getText(file).startsWith('world.partnerScene.update('));
      const first=end<0?-1:rows.findIndex(r=>ts.isVariableStatement(r)
        && r.declarationList.declarations.some(d=>d.name.getText(file)==='guest'));
      if(first>=0&&first<end)sceneFrame=rows.slice(first,end+1);
    }
    ts.forEachChild(node,findFrame);
  }
  findFrame(file);
  assert(sceneFrame,'missing guest arrival and partner scene frame');
  sceneFrame.forEach(collect);
  function include(name) {
    if (Object.hasOwn(bindings,name) || ['travelingId','activeCompanion','visit','duel'].includes(name)) return;
    const node = declarations.get(name);
    if (!node || selected.has(node)) return;
    selected.add(node);
    collect(node);
  }
  function collect(node) {
    if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node))
      include(node.text);
    ts.forEachChild(node,collect);
  }
  names.forEach(include);
  layout.forEach(collect);
  const code = [...selected].sort((a,b) => a.pos-b.pos).map(n =>
    (ts.isVariableDeclaration(n) ? 'const ' : '')+n.getText(file)+';').join('\n');
  const params = [...Object.keys(bindings),'travelingId','activeCompanion','visit','duel'];
  const helper='\nfunction stepScene(world,movementDt){'+sceneFrame.map(n=>n.getText(file)).join('\n')+'}';
  const make = compileFunction(stripTypeScriptTypes(code+helper,{ mode:'transform' })+
    '\nreturn {stepScene,'+names.join(',')+'}', params, { filename:'WorldPage.gestures.js' });
  return (...args) => make(...Object.values(bindings),...args);
}

async function run() {
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  await prepareTraveller('rowan');
  const { PlayerAdventurer } = await load('nodes/PlayerAdventurer');
  const { FoundationCompanion } = await load('nodes/FoundationCompanion');
  const { ModelCompanion } = await load('nodes/ModelCompanion');
  const { VisitingPartner } = await load('nodes/VisitingPartner');
  const { PARTNER_ACTION_SECONDS } = await load('nodes/partnerActions');
  const { releaseFieldTouch } = await load('nodes/partnerReactions');
  const { getPartnerContact } = await load('nodes/partnerContact');
  const { GroundTravelController } = await load('render/GroundTravelController');
  const { WATER_LEVEL,sampleContinentHeight } = await load('render/macroTerrain');
  const { companionById,MODEL_COMPANIONS,FOUNDATION_ID,fieldCompanionPower } = await load('rpg/modelCompanions');
  const { evolutionAbility } = await load('rpg/evolution');
  const { expandedSpeciesById } = await load('rpg/petStats');
  const { inferRole,prepareRosterFighter } = await load('rpg/rosterFighter');
  const { newPet } = await load('rpg/petBreeding');
  const { readRoster,careForRosterPet,fieldParty,getPetSkills,updateRosterPet } = await load('state/rosterState');
  const { fieldCareDaily,fieldCareOptions } = await load('rpg/petInteraction');
  const { ITEM_LIST }=await load('state/items');
  const { medicineChoice,resolveMedicine }=await load('combat/battleItems');
  const input=await load('ui/playInput');
  const { bindCombat,sealed,itemBusy }=uiFunctions('ActionHud',
    ['active','sealed','itemBusy','fixedTeam','nextPartner','gameKey','bindCombat'],
    {...input,pulseWorldHaptic:noop});
  const { useCareResponse }=uiFunctions('CareResponse',['gestures','useCareResponse'],{
    useState:()=>{let state;return [state,fn=>{state=fn(state);}];},
  });
  const { FIELD_TRIALS } = await load('rpg/fieldTrials');
  const { WORLD_ENEMIES } = await load('rpg/rpgContent');
  const { PartnerScene } = await load('render/partnerScene');
  const { GestureCamera } = await load('render/gestureCamera');
  const { ActionArena } = await load('combat/ActionArena');
  const { FieldSurface } = await load('combat/fieldSurface');
  const { fieldMatch,wildMatch } = await load('combat/actionMatches');
  const { beginWorldBattle,spawnWildFoe,applyWorldRewards }=await load('combat/worldBattle');
  const { beginBattle } = await load('combat/petBattle');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(49,16/9,.1,1500);
  let waterBed;
  const cruise = new GroundTravelController({ camera, domElement:new EventTarget(),
    reduceMotion:false, visibleGround:(x,z)=>waterBed ?? sampleContinentHeight(x,z) });
  const hero = new PlayerAdventurer(false,'rowan');
  const mount = new FoundationCompanion(false), pet = new ModelCompanion();
  const visitor = new VisitingPartner(cruise,false);
  hero.group.add(pet.group,mount.group,visitor.group);
  // A lethal encounter checks real knockout and forced switch events, even
  // when the first enemy attack was absorbed by the opening shield.
  const def = {...WORLD_ENEMIES.find(e => e.isBoss),level:90,maxHp:9999};
  const calls={started:0,reset:0,loss:0,won:0,focus:0,hud:0,priority:0};
  const unit = { def, group:new THREE.Group(), startChallenge:()=>calls.started++, resetAttack:()=>calls.reset++,
    poseDuel:noop, update:noop, showDuelHealth:noop, hp:def.maxHp,maxHp:def.maxHp };
  const spawn = cruise.getPlayerPosition().clone();
  unit.group.position.copy(spawn).z -= 12;
  scene.add(hero.group,unit.group);
  const clear=(eye,target,radius)=>cruise.clearBattleView(eye,target,radius);
  const partnerScene=new PartnerScene(camera,{sampleVisualGround:(x,z)=>cruise.sampleVisualGround(x,z),
    waterHeight:()=>WATER_LEVEL},clear,noop);
  const gestureCamera=new GestureCamera(camera,clear);
  scene.add(partnerScene.group);
  const world = { cruise, visitor, foundation:mount, modelCompanion:pet, adventurer:hero,partnerScene,gestureCamera,
    manager:{scene,camera,renderer:{shadowMap:{}},setPaused(value){this.paused=value;},
      setIdleRendering(value){this.idle=value;},prioritizeRendering(value){assert(value);calls.priority++;}},
    wildHud:{update(_pos,visible){assert(!visible);calls.hud++;}},enemies:new Map([[def.id,unit]]),
    combat:{update:noop,spawnRingPulse:noop,spawnSeededBurst:noop}, groves:{canopyInView:()=>false},
    companionReadyAt:0, companionGuardUntil:0, saveCheckpoint:noop, townTrail:{},trial:{} };
  const twins = [1,2].map(n => ({...newPet('mist-fox',n,{shiny:n===1}),uid:'pet-'+n}));
  const flyer=MODEL_COMPANIONS.find(p=>p.ability==='flight' && p.id!==FOUNDATION_ID);
  const game = { activeCompanion:'moss', companions:{moss:2,shale:2,foundation:2,[flyer.id]:2},
    evolutionStages:{}, roster:{instances:twins}, companionCooldownScale:1, litRuins:{},
    travellerId:'rowan',completed:{},level:1,maxShield:100,cannonDamage:16 };
  memory.game=structuredClone({...game,cores:40,inventory:{}});
  let api,visit,dirty=true,index=0,dialog=false,training=null,duel=null,paused=false;
  const duelView={current:null},transfer={current:null},scenePrepared={current:true},deps=[],cleanups=[];
  const refs=[],states=[],layout=[];
  const create = session({
    fieldParty,getPetSkills,updateRosterPet,prepareRosterFighter,beginWorldBattle,spawnWildFoe,
    applyWorldRewards,wildMatch,wildMeet:twins[1],fieldRoster:readRoster(game.roster),battleWeaken:null,
    reportQuestProgress:noop,setBattleWeaken:noop,
    PARTNER_ACTION_SECONDS,releaseFieldTouch,companionById,evolutionAbility,FOUNDATION_ID,expandedSpeciesById,
    inferRole,readRoster,fieldCompanionPower,FIELD_TRIALS,ActionArena,fieldMatch,beginBattle,game,
    THREE,FieldSurface,roamingSource:{current:null},
    worldRef:{current:world},modalOpenRef:{current:false},phaseRef:{current:'cruising'},
    containerRef:{current:{focus:()=>calls.focus++}},rosterOpen:{current:false},otherInputLock:{current:false},
    duelView,transfer,scenePrepared,roomPartner:null,captureVisible:false,capturePet:undefined,ready:true,
    crossing:false,logOpen:false,forgeOpen:false,wildEncounter:false,trainingId:null,fieldPanelOpen:false,
    handheldSurface:()=>false,motionRef:{current:false},setPartnerCenter:noop,setBattlePaused:value=>{paused=value;},
    setDuel:s=>{duel=s;dirty=true;}, setGestures:value=>{dialog=value;}, setTrainingId:value=>{training=value;},
    getGameSnapshot:()=>game, equipCompanion:id=>{ game.activeCompanion=id; dirty=true; },
    // Preserve each hook's identity across WorldSession renders. Layout
    // effects observe the completed render, including newly assigned refs.
    useRef(initial) {return refs[index++] ??= {current:initial};},
    useState(initial) {
      const at=index++;
      if (!states[at]) {
        const update = value => {
          const old=states[at][0], next=typeof value==='function'?value(old):value;
          if (!Object.is(old,next)) { states[at]=[next,update]; dirty=true; }
        };
        states[at]=[typeof initial==='function'?initial():initial,update];
      }
      return states[at];
    },
    useCallback:fn=>fn, useLayoutEffect(fn,list) {
      const at=index++, old=deps[at];
      deps[at]=list;
      if (!old || !list || list.length!==old.length || list.some((v,i) => !Object.is(v,old[i]))) layout.push([at,fn]);
    },
    setVisit(next) {
      const value = typeof next === 'function' ? next(visit) : next;
      if (value !== visit) { visit=value; dirty=true; }
    },
    companionFeedback:{update:noop,updateAssist:noop}, audio:{cue:noop},setRiding:noop,setPreviewUid:noop,
    setRoomPartner:noop,closeRoster:noop,toast:noop,setLogOpen:noop,dispatch:noop,leaveField:noop,
    setLockedTarget:noop,recordBattleLoss:()=>calls.loss++,purifySanctuaryElite:noop,
    handleCombatVictory:()=>{calls.won++;world.lockedEnemyId=null;},
    setRegionalObservation:noop,setRosterOpen:noop,setNearbyInteraction:noop,setActiveNpc:noop,
    setForgeOpen:noop,setActiveTreasure:noop,setCaptureId:noop,
  });
  function render() {
    let passes=0;
    while(dirty) {
      assert(++passes<8,'cyclic visitor state');
      dirty=false;
      index=0;
      const id=game.activeCompanion;
      api=create(id,companionById(id),visit,duel);
      for (const [at] of layout) cleanups[at]?.();
      for (const [at,fn] of layout) cleanups[at]=fn();
      layout.length=0;
    }
  }
  const feet = new THREE.Vector3();
  function frame(move=false) {
    render();
    assert(!duelView.current,'the arena must own combat frames');
    gestureCamera.restore();
    partnerScene.restore();
    const dt=1/25;
    if (move) cruise.update(dt);
    const air=cruise.companionFlying, riding=air || cruise.riding;
    const onFox=riding && (!air || world.foundationEquipped || !pet.group.visible);
    hero.updateGround(dt,cruise.getVisualPlayerPosition(feet),cruise.playerYaw+Math.PI,
      cruise.telemetry,air || cruise.jumping,world.companionGuardUntil>performance.now(),riding,cruise.immersion);
    pet.update(dt,air,false,false,undefined,cruise.telemetry.speed,cruise,cruise.immersion,partnerScene.slotFor(pet));
    mount.update(dt,world.foundationEquipped || onFox,onFox,air,cruise.telemetry.speed,false,cruise,
      cruise.immersion,undefined,partnerScene.slotFor(mount));
    if (riding) api.placeRider(world);
    api.advancePartner(world,dt,false);
    api.stepScene(world,dt);
    hero.group.updateMatrixWorld(true);
    render();
  }

  const actors=[mount,pet,visitor];
  function quiet(label) {
    assert(!partnerScene.active&&!partnerScene.resting,label+' pending scene');
    assert.equal(hero.partner.active,false,label+' traveller');
    assert.equal(world.pendingGesture,undefined,label+' queue');
    for(const actor of actors) {
      assert.equal(actor.partnerAction,undefined,label+' '+actor.group.name);
      assert(!getPartnerContact(actor.group),label+' contact');
    }
  }
  function returned(label) {
    quiet(label);
    assert.equal(world.scenePartner,undefined,label+' request');
    assert.equal(world.visitRemaining,undefined,label+' timer');
    assert(!visitor.present && !visitor.group.visible,label+' wild actor');
    assert.equal(world.shownCompanion?.id,game.activeCompanion,label+' traveller party');
  }
  function frames(n,move=false) { for(let i=0;i<n;i++) frame(move); }
  function equip(id) {
    api.equipFromRoster(id);
    frame();
    assert.equal(game.activeCompanion,id);
  }
  function care(action='pet',who=twins[0]) {
    api.careForPartner(who.speciesId,action,who.uid);
    render();
  }
  const food=fieldCareOptions(twins[0],fieldCareDaily(),{},memory.game.cores)
    .find(item=>item.kind==='feed' && item.cost>0 && !item.reason);
  assert(food,'priced care option required');
  function tryFeed(who=twins[0]) {
    const {check,respond}=useCareResponse(who.speciesId,api.careForPartner,who.uid,api.checkCare);
    if(!check('feed','feed'))return false;
    const result=careForRosterPet(who.uid,food.id);
    respond(result,'feed','feed');
    render();
    return result.ok;
  }
  function rejectTouch(label) {
    const writes=memory.writes;
    assert(!tryFeed(),label+' charged for blocked care');
    assert.equal(memory.writes,writes);
    api.openGestures();
    assert(!dialog,label+' gesture dialog');
    api.openTraining(game.activeCompanion);
    assert(!training,label+' training');
    for(const action of ['pet','feed','highFive']) {
      assert(api.contactRequiresLanding(cruise,action));
      care(action);
      frame();
      returned(label+' '+action);
      report.blocked++;
    }
  }
  // The same companion group is reused between ordinary species. Clearing
  // just the pet leaves the old player pose attached to a different species.
  frame();
  const actions=Object.keys(PARTNER_ACTION_SECONDS);
  assert.equal(actions.length,7);
  for(const action of actions) {
    const start=game.activeCompanion;
    api.playGesture(action);
    frames(5);
    assert.equal(pet.partnerAction,action);
    assert(hero.partner.active);
    equip(start==='moss'?'shale':'moss');
    returned('equip after '+action);
    report.transfers++;
  }
  for(const id of [FOUNDATION_ID,'moss']) {
    equip(id);
    const current=id===FOUNDATION_ID?mount:pet;
    api.playGesture('highFive');
    frames(11);
    assert(getPartnerContact(current.group));
    api.toggleRiding();
    frame();
    assert(cruise.riding);
    returned('mounted '+id);
    api.openGestures();
    assert(dialog && !cruise.riding);
    api.closeGestures();
    report.mounts++;
  }

  // Cancel before the first animation frame as well as during palm contact.
  // The former has no dismiss timer yet and used to leave a permanent guest.
  for(const phase of [0,12]) {
    for(const end of ['mount','equip']) {
      care();
      frames(phase);
      assert.equal(world.scenePartner?.uid,twins[0].uid);
      if (phase) assert(getPartnerContact(visitor.group) && hero.partner.active);
      else assert(world.pendingGesture && world.visitRemaining===undefined);
      if (end==='mount') api.toggleRiding();
      else api.equipFromRoster(game.activeCompanion==='moss'?'shale':'moss');
      frame();
      assert.equal(cruise.riding,end==='mount');
      returned(end+' visitor '+phase);
      if (cruise.riding) api.toggleRiding();
      report.visitorReturns++;
    }
  }
  // A stale dismissal must not erase a new individual of the same species.
  care('feed');
  frames(13);
  const previous=world.scenePartner;
  assert(previous.shiny && previous.dismiss);
  care('highFive',twins[1]);
  previous.dismiss();
  frames(11);
  assert.equal(world.scenePartner.uid,twins[1].uid);
  assert.equal(visitor.partnerAction,'highFive');
  assert(!world.scenePartner.shiny && getPartnerContact(visitor.group));
  frames(33);
  returned('automatic return');
  report.visitorReturns++;

  api.showPartner(twins[1].speciesId,'cheer',twins[1].shiny,false,twins[1].uid);
  frames(45);
  assert.equal(world.scenePartner?.uid,twins[1].uid);
  assert(!world.scenePartner.dismiss);
  api.showPartner(null,'highFive');
  frames(11);
  assert(world.scenePartner.dismiss && world.scenePartner.uid===twins[1].uid);
  assert.equal(visitor.partnerAction,'highFive');
  frames(30);
  returned('wild victory');
  api.showPartner(twins[0].speciesId,'assist',twins[0].shiny,false,twins[0].uid);
  frames(3);
  api.showPartner(null);
  frame();
  returned('wild retreat');
  report.visitorReturns+=2;

  // Pause the exact controller state the modal would freeze. Touch actions
  // have a ground constraint, greetings and guard signals are not hand targets.
  for (const mode of ['jump','glide','glide-fox']) {
    if (mode==='jump') {
      care('feed');
      frames(12);
      assert(getPartnerContact(visitor.group));
      assert(cruise.jump());
      frame(true);
      returned('jump interrupted feed');
    } else {
      const fox=mode==='glide-fox';
      equip(fox?FOUNDATION_ID:flyer.id);
      world.companionReadyAt=0;
      api.useCompanionAbility(false);
      assert(cruise.gliding);
      frames(6,true);
      // Flight is a seated mount pose. It must not leave a play/care
      // gesture running, or put the flying companion beside the rider.
      assert(!hero.partner.active && !pet.partnerAction);
      assert.equal(mount.group.visible,fox);
      assert.equal(pet.group.visible,!fox);
      assert(hero.saddle===1);
      const carrier=fox?mount:pet;
      assert(Math.abs(carrier.group.position.x)<.1 && Math.abs(carrier.group.position.z-(fox ? .18 : 0))<.1);
      frames(20,true);
    }
    assert(!api.canMeetOnFoot(cruise));
    rejectTouch(mode);
    if (mode.startsWith('glide')) {
      assert(cruise.landGlide());
      assert(cruise.landing);
      rejectTouch('landing');
    }
    for(let i=0;i<90 && !api.canMeetOnFoot(cruise);i++)frame(true);
    assert(api.canMeetOnFoot(cruise),mode+' failed to land');
    api.openGestures();
    assert(dialog);
    api.playGesture('pet');
    frames(12);
    assert(hero.partner.active && actors.some(a=>getPartnerContact(a.group)));
    api.closeGestures();
    api.cancelFieldGesture(world);
    frame();
    returned('landed '+mode);
    report.landings++;
  }
  // Use a real submerged floor for the actor AND the surrounding arrival
  // sweep. Lowering just the actor would place it inside a dry hillside.
  cruise.placeAt(spawn.x,spawn.z);
  cruise.feet.y=waterBed=WATER_LEVEL-.55;
  frame();
  assert(cruise.immersion>=.54);
  rejectTouch('deep water');
  care('cheer');
  frames(6);
  assert.equal(visitor.partnerAction,'cheer');
  api.cancelFieldGesture(world);
  frame();
  cruise.feet.y=waterBed=WATER_LEVEL-.53;
  assert(cruise.immersion<.54);
  care('pet');
  frames(12);
  assert(getPartnerContact(visitor.group));
  cruise.feet.y=WATER_LEVEL-.55;
  frame();
  returned('cross water threshold');
  waterBed=undefined;
  cruise.placeAt(spawn.x,spawn.z);
  frame();

  // A visitor's walk-out must not steal a travelling partner's signal.
  equip('moss');
  care('pet'); frames(8);
  assert.equal(world.scenePartner.uid,twins[0].uid);
  world.companionReadyAt=0;
  api.useCompanionAbility(false);
  frames(2);
  assert.equal(visitor.present,false);
  assert.equal(pet.partnerAction,'guard');
  assert.equal(world.fieldAssist.id,'moss');
  api.cancelFieldGesture(world);
  world.fieldAssist=undefined;
  world.companionGuardUntil=0;
  care('cheer'); frames(3);
  api.openGestures(); frame();
  assert(dialog && !visitor.present);
  api.playGesture('highFive'); frames(3);
  assert.equal(pet.partnerAction,'highFive');
  api.closeGestures(); api.cancelFieldGesture(world); frame();

  // Care checks run before the transaction. A stale visitor must neither
  // spend the next berry nor receive their twin's affection.
  const before=memory.game.cores;
  assert(!tryFeed({...twins[0],uid:'absent'}));
  assert(!tryFeed({...twins[0],speciesId:'absent'}));
  assert.equal(memory.writes,0);
  assert(tryFeed());
  assert.equal(memory.game.cores,before-food.cost);
  const saved=readRoster(memory.game.roster);
  assert.equal(saved.care[twins[0].uid].feed,1);
  assert.equal(saved.instances.find(p=>p.uid===twins[0].uid).affection,(twins[0].affection??0)+food.gain);
  assert.equal(saved.instances.find(p=>p.uid===twins[1].uid).affection??0,twins[1].affection??0);
  frames(12);
  assert.equal(visitor.partnerAction,'feed');
  assert(getPartnerContact(visitor.group));
  const ritual=api.ritualRef, site={id:'site-a'};
  ritual.current={site,progress:.5};
  api.setDiscovery(site);
  api.setDiscoveryReward({text:'collected'});
  api.setTrailNote({text:'route'});
  api.setJournalOrigin(spawn.clone());
  render();
  assert.equal(api.ritualRef,ritual);
  assert.equal(api.ritualRef.current.site,api.discovery);
  assert.equal(api.discoveryReward.text,'collected');
  assert.equal(api.trailNote.text,'route');
  assert(api.journalOrigin.equals(spawn));
  api.resetEncounter(world); frame();
  assert.equal(ritual.current,null);
  assert.deepEqual([api.discovery,api.discoveryReward,api.journalOrigin,api.trailNote],[undefined,undefined,undefined,undefined]);
  returned('paid visit interrupted');
  assert.equal(memory.game.cores,before-food.cost);
  report.carePayments++;
  const paid=memory.game.cores;
  memory.game.cores=0;
  const writes=memory.writes;
  assert(!tryFeed());
  assert.equal(memory.writes,writes);
  frame();returned('unpaid visit');
  memory.game.cores=paid;

  function recall() {
    assert.equal(api.playScene('recall'),undefined);
    frames(4);
    assert(partnerScene.active);
    assert(api.playScene('recall'),'two scenes sharing the same actor');
  }
  recall();
  api.playGesture('highFive'); frames(11);
  assert(!partnerScene.active && getPartnerContact(pet.group));
  api.cancelFieldGesture(world);frame();
  returned('scene to gesture');
  report.scenes++;
  recall();
  api.toggleRiding();frame();
  assert(cruise.riding);
  returned('scene to riding');
  api.toggleRiding();frame();
  report.scenes++;
  recall();
  equip('shale');
  returned('scene to equipment');
  report.scenes++;

  // Interruption has to release both the incoming guest and any hidden
  // actor, before or during its call and after a completed recall.
  for(const elapsed of [0,8]) {
    const writes=memory.writes;
    assert.equal(api.inviteGuest(twins[0].uid),undefined);
    render();
    assert(dialog && world.scenePartner.guestLabel && world.incomingGuest===0);
    assert(api.playScene('recall'),'recall while guest was still arriving');
    frames(elapsed);
    if(elapsed)assert(partnerScene.active && world.incomingGuest===undefined);
    api.closeGestures();frame();
    assert(!dialog&&world.incomingGuest===undefined);
    assert.equal(memory.writes,writes,'free visit must not charge a second time');
    returned('guest call interrupted '+elapsed);
    report.scenes++;
  }
  recall();frames(60);
  assert(partnerScene.resting && !pet.group.visible);
  api.resetEncounter(world);frame();
  assert(pet.group.visible);
  returned('exit while partner was resting');
  report.scenes++;

  function inArena(view) {
    assert(view instanceof ActionArena && view===duelView.current && view===duel);
    assert.equal(document.body.dataset.skyAction,'active');
    assert.equal(world.manager.paused,false);
    assert.equal(world.manager.idle,false);
    assert(cruise.inputLocked && !cruise.jump());
    assert.equal(view.root.parent,scene);
    assert(view.travellerVisible);
    assert.equal(view.partner.id,view.state.player.team[view.state.player.active].id);
    assert.equal(view.root.getObjectByName('arena-player').userData.active,view.state.player.active);
    assert.equal(view.guide,hero);
    assert.equal(hero.group.parent,scene);
    assert(view.root.position.distanceTo(cruise.getPlayerPosition())<1e-6);
    assert.equal(view.root.getObjectByName('凌风斗场'),undefined);
    if(view.state.match.mode==='field') assert(!unit.group.visible,'duplicate field foe');
    assert(!mount.group.visible && !pet.group.visible && !visitor.group.visible,'duplicate follower');
    const frustum=new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    hero.group.updateWorldMatrix(true,true);
    view.root.updateWorldMatrix(true,true);
    let visibleParts=0;
    hero.group.traverseVisible(n=>{ if(n.isMesh && frustum.intersectsObject(n)) visibleParts++; });
    assert(visibleParts>0,'traveller left the field camera');
    assert(frustum.intersectsBox(new THREE.Box3().setFromObject(view.guide.group)));
    quiet('arena');
    assert(!visitor.present && !world.scenePartner);
  }
  function waitFor(view,predicate,label,limit=300) {
    for(let i=0;i<limit && !predicate();i++)view.update(1/24,false);
    assert(predicate(),label);
  }
  function ready(view) {
    assert(!view.ready && !view.command({kind:'skill',index:0}));
    assert(!view.command({kind:'swap',index:1}));
    view.update(1/24,false);
    assert.equal(view.state.time,0);
    waitFor(view,()=>view.ready,'actor entrance stalled',15);
    assert(view.state.time>0);
    inArena(view);
  }
  function start(entry) {
    equip('moss');
    // Cancelling a recall restores the pre-shot camera before arena entry.
    const savedCamera=camera.clone(false),feet=cruise.getPlayerPosition().clone();
    const guard=entry==='queued'||entry==='started';
    if (guard) {
      world.companionReadyAt=0;
      api.useCompanionAbility(false);
      assert.equal(world.pendingGesture,'guard');
      if(entry==='started'){
        frames(7);
        assert.equal(pet.partnerAction,'guard');
      }
    } else if (entry==='visitor') {
      care();frames(12);
      assert(getPartnerContact(visitor.group));
    } else if(entry==='scene') {
      recall();
    }
    const started=calls.started;
    api.challenge(world,unit);render();
    const view=duel;
    assert.equal(view.state.match.mode,'field');
    assert.equal(!!view.state.match.openingWard,guard);
    assert.equal(world.companionGuardUntil,0);
    assert.equal(world.fieldAssist,undefined);
    assert.equal(world.lockedEnemyId,unit.def.id);
    assert.equal(calls.started,started+1);
    assert.equal(paused,false);
    assert(!api.startAction(view.state.match,()=>assert.fail('overlap paid')));
    api.challenge(world,unit);
    assert.equal(calls.started,started+1);
    assert.equal(duelView.current,view);
    api.finishAction();
    assert.equal(duelView.current,view,'early settlement');
    ready(view);
    const writes=memory.writes;
    assert(!tryFeed() && memory.writes===writes);
    return {view,savedCamera,feet};
  }

  function restored({view,savedCamera,feet},label) {
    render();
    assert(!duel && !duelView.current && !cruise.inputLocked);
    assert(!document.body.dataset.skyAction && !view.root.parent && !view.root.children.length);
    assert.equal(world.lockedEnemyId,null);
    assert(!view.command({kind:'skill',index:0}));
    assert.equal(view.takeResult(),undefined);
    const moved=(view.state.match.mode==='field'||view.state.match.mode==='wild') &&
      ['won','fled'].includes(view.state.result) && view.position.distanceTo(feet)>1e-5;
    if (moved) {
      assert(cruise.getPlayerPosition().distanceTo(view.position)<.001,label+' snapped to encounter start');
      const heading=cruise.headingYaw;
      assert(-Math.sin(heading)*view.forward.x-Math.cos(heading)*view.forward.z>.99999,label+' reversed view');
    } else {
      assert(camera.position.equals(savedCamera.position)&&camera.quaternion.equals(savedCamera.quaternion));
      assert(cruise.getPlayerPosition().equals(feet));
    }
    frame();
    assert(hero.group.visible);
    returned(label);
  }

  for(const entry of ['queued','started','visitor']) {
    const battle=start(entry),{view}=battle;
    const {player}=view.state;
    assert(player.team.length>=2);
    const lead=player.team[0];
    const block=()=>view.moments.filter(m=>m.text.endsWith('伙伴护盾'));
    if(entry!=='visitor') {
      waitFor(view,()=>block().length>0,'guard did not intercept the opening strike');
      assert.equal(lead.hp,lead.max);
      assert.equal(player.active,0);
      assert.equal(view.engine.openingWard,false);
      report.wards++;
    }
    let replacements=0;
    for(let i=0;i<player.team.length;i++){
      const old=player.active,actor=view.fighters.slots.player.actor;
      waitFor(view,()=>player.active!==old || view.state.result,'KO did not resolve');
      assert.equal(player.team[old].hp,0);
      if(view.state.result)break;
      assert(player.team[player.active].hp>0 && player.recovery>0);
      assert.notEqual(view.fighters.slots.player.actor,actor);
      inArena(view);
      report.replacements++;replacements++;
    }
    assert.equal(replacements,player.team.length-1);
    assert.equal(view.state.result,'lost');
    assert.equal(view.fighters.slots.player.beat.cue,'down');
    assert.equal(block().length,entry==='visitor'?0:1);
    assert(view.state.player.team.every(p=>p.hp===0));
    const loss=calls.loss,resets=calls.reset,focus=calls.focus;
    unit.hp=1;
    const result=view.result();
    view.update(.04,false);
    assert.deepEqual(view.result(),result);
    api.finishAction();api.finishAction();
    restored(battle,'lost '+entry);
    assert.equal(calls.loss,loss+1);
    assert.equal(calls.reset,resets+1);
    assert.equal(calls.focus,focus+1);
    assert.equal(unit.hp,unit.maxHp);
    report.losses++;
  }

  // Real HUD bindings feed the same ActionArena that WorldPage created.
  function bind(view) {
    let page;
    const controls=combatInput(bindCombat,view,name=>{page=name;api.pauseAction(true);});
    const hud=uiFunctions('ActionHud',['resume','flee','finish'],{
      loop:view,refresh:noop,onPause:api.pauseAction,setDirect:noop,setPage:name=>{page=name;},
      settled:{current:false},onFinish:api.finishAction,
    },'ActionHud');
    return {...controls,...hud,get page(){return page;}};
  }
  function frozen(view) {
    assert(paused && view.paused && !view.playing);
    assert(!view.command({kind:'skill',index:0}));
    assert(!view.command({kind:'swap',index:1}));
    assert(!view.command({kind:'move',x:1,z:0}));
    assert(!view.command({kind:'dodge'}));
    const state=JSON.stringify(view.state),time=view.elapsed;
    const feet=cruise.getPlayerPosition().clone();
    for(let i=0;i<24;i++)view.update(1/24,false);
    assert.equal(view.elapsed,time);
    assert.equal(JSON.stringify(view.state),state,'battle changed while paused');
    assert(cruise.getPlayerPosition().equals(feet));
    report.pauses++;
  }
  function retreat(battle,keys) {
    const {view}=battle;
    const {loss,won}=calls;
    keys.flee();
    assert.equal(view.state.result,'fled');
    assert.equal(view.state.bolts.length,0);
    assert.equal(view.state.player.cast,null);
    keys.dispose();keys.finish();keys.finish();
    restored(battle,'retreat');
    assert.equal(calls.loss,loss);assert.equal(calls.won,won);
    report.retreats++;
  }

  // Lose one owner without receiving a release, immediately reverse,
  // then release the replacement. The arena must consume a neutral axis.
  {
    const battle=start('plain'),{view}=battle,keys=bind(view),p=view.state.player;
    const step=()=>{keys.tick();view.update(1/24,false);};
    const x=p.x;
    keys.pointer('pointerdown',31,'stick',100);step();
    assert(p.moving && p.x>x && keys.captures.has(31));
    keys.captures.delete(31);
    const right=p.x;
    keys.pointer('pointerdown',32,'stick',0);
    keys.pointer('pointerup',31);step();
    assert(p.moving && p.x<right && keys.captures.has(32));
    report.pointerLosses++;
    const left=p.x;
    keys.pointer('pointerup',32);step();
    assert(!p.moving && p.x===left && !keys.captures.size);
    report.pointerReleases++;
    keys.pointer('pointerdown',33,'stick',100);
    keys.pointer('pointerdown',34,'attack');
    assert.equal(p.cast?.move.id,'pulse');
    assert.equal(keys.captures.size,2);
    keys.captures.delete(34);step();
    assert(!keys.attributes.has('data-held') && keys.captures.has(33));
    report.pointerLosses++;
    keys.pointer('pointercancel',33);
    for(let i=0;i<18;i++)step();
    assert(!p.moving && !p.cast && !p.team[p.active].cooldowns[0] && !keys.captures.size);
    report.pointerReleases++;
    keys.pointer('pointerdown',35,'stick',0);
    window.dispatchEvent(new Event('pagehide'));
    assert.equal(keys.page,'pause');
    assert.equal(keys.captures.size,0);
    frozen(view);retreat(battle,keys);
  }

  {
    const battle=start('scene'),{view}=battle;
    report.scenes++;
    const {player}=view.state;
    const startX=player.x;
    let keys=bind(view);
    assert(!keys.down('KeyD',{ctrlKey:true}));
    view.update(1/24,false);
    assert.equal(player.x,startX);
    assert(keys.down('KeyD'));
    view.update(1/24,false);
    assert(player.x>startX && player.moving);
    keys.up('KeyD');
    keys.tap('KeyQ');view.update(1/24,false);
    assert.equal(player.active,1);
    assert(view.state.swapCd>0);
    inArena(view);
    keys.tap('KeyQ');
    assert.equal(player.active,1);
    assert(keys.hints.includes('暂时无法换人'));
    report.swaps++;
    waitFor(view,()=>player.recovery===0,'switch recovery stalled');
    const current=player.team[player.active];
    keys.tap('Digit3');
    assert(!player.cast && keys.hints.includes('能量不足'));
    keys.tap('Digit2');
    assert.equal(player.cast?.move.id,'shelter');
    const cd=current.cooldowns[2];
    assert(cd>0);
    keys.tap('Space');
    assert(!player.cast && player.dodge>0 && view.state.dodgeCd>0);
    assert.equal(current.cooldowns[2],cd,'roll must not refund the committed cooldown');
    report.skills++;
    keys.tap('Escape');
    assert.equal(keys.page,'pause');
    frozen(view);
    keys.dispose();keys.resume();
    assert(view.playing && !paused);
    waitFor(view,()=>player.dodge===0,'dodge did not end');
    keys=bind(view);
    keys.down('KeyJ');
    assert.equal(player.cast?.move.id,'pulse');
    assert(keys.attributes.has('data-held'));
    keys.down('KeyJ',{repeat:true});
    assert.equal(player.cast.elapsed,0);
    window.dispatchEvent(new Event('blur'));
    assert.equal(keys.page,'pause');
    assert(!keys.attributes.has('data-held'));
    frozen(view);
    retreat(battle,keys);
    assert(!keys.down('KeyJ'),'key listener survived unmount');
  }

  // The medicine panel commits exactly once. A stale preview is rechecked
  // against the live inventory, including when the arena clock is paused.
  {
    const battle=start('plain'),{view}=battle;
    const keys=bind(view);
    const selected=ITEM_LIST.find(item=>item.effect?.kind==='boost' && item.effect.stat==='attack');
    assert(selected);
    memory.game.inventory={[selected.id]:2};
    keys.tap('KeyR');assert.equal(keys.page,'bag');frozen(view);
    const pet=view.state.player.team[0];
    const choice=medicineChoice(pet,selected.id,memory.game.inventory);
    const preview=resolveMedicine(pet,view.state.time,choice);
    assert(preview.ok);
    let error;
    const {apply}=uiFunctions('ActionHud',['apply'],{
      loop:view,pet,preview,selected,medicineChoice,getGameSnapshot:()=>memory.game,
      sealed,itemBusy,pulseWorldHaptic:noop,setError:text=>{error=text;},resume:keys.resume,
    },'MedicineCase');
    const before=memory.writes;
    memory.game.inventory={};
    apply();
    assert(error && !pet.boosts && paused && !view.state.itemCd);
    assert.equal(memory.writes,before);
    memory.game.inventory={[selected.id]:2};
    apply();apply();
    assert(!paused && view.playing);
    assert.equal(memory.game.inventory[selected.id],1);
    assert.equal(memory.writes,before+1);
    assert.equal(pet.boosts.attack.multiplier,selected.effect.multiplier);
    assert.equal(view.state.itemCd,4);
    assert(!view.command({kind:'item',item:choice}));
    assert.equal(memory.writes,before+1);
    report.remedies++;
    retreat(battle,keys);
  }

  // A wardrobe or scene transition cannot open another arena until its
  // preparation is complete. A rejected start keeps the field gesture intact.
  {
    api.playGesture('highFive');frames(11);
    const initial=fieldMatch(beginBattle(game,unit.def),unit.def);
    const reject=match=>assert(!api.startAction(match,()=>assert.fail('rejected battle settled')));
    transfer.current={};reject(initial);transfer.current=null;
    scenePrepared.current=false;reject(initial);scenePrepared.current=true;
    reject({...initial,team:[]});reject({...initial,foes:[]});
    assert(getPartnerContact(pet.group) && hero.partner.active && !duel);
    const savedCamera=camera.clone(false),feet=cruise.getPlayerPosition().clone();
    api.startWorldBattle();render();
    const view=duel;
    assert.equal(view.state.match.mode,'wild');
    assert.deepEqual(view.state.player.team.map(p=>p.id),twins.map(p=>p.uid));
    ready(view);
    const keys=bind(view);
    keys.tap('KeyQ');view.update(1/24,false);
    assert.equal(view.partner.id,twins[1].uid);
    inArena(view);
    keys.tap('Escape');frozen(view);
    retreat({view,savedCamera,feet},keys);
  }

  // A frozen combatant and a paused arena are distinct. The former must
  // thaw on simulation time, without allowing a buffered attack or roll.
  {
    const match=fieldMatch(beginBattle(game,unit.def),unit.def);
    const first=match.team[match.active];
    first.fighter={...first.fighter,charge:4,afflictions:[{status:'freeze',turns:1}]};
    const savedCamera=camera.clone(false),feet=cruise.getPlayerPosition().clone();
    let settled=0;
    api.playGesture('pet');
    assert.equal(world.pendingGesture,'pet');
    assert(api.startAction(match,result=>{
      assert.equal(result.outcome,'fled');
      assert(!duelView.current && !duel);
      settled++;
    }));
    render();
    const view=duel;
    ready(view);
    const {player}=view.state,pet=player.team[player.active],startZ=player.z;
    const keys=bind(view);
    assert(pet.afflictions.some(a=>a.status==='freeze'));
    keys.tap('Digit3');keys.tap('Space');keys.down('KeyW');
    view.update(1/24,false);
    assert(!player.cast && !player.dodge && player.z===startZ);
    assert.equal(pet.energy,100);
    assert.equal(pet.cooldowns[3],0);
    keys.up('KeyW');
    waitFor(view,()=>!pet.afflictions.some(a=>a.status==='freeze'),'status did not expire',28);
    assert(view.state.time>=1 && !player.cast && !player.dodge && player.z===startZ);
    assert.equal(player.active,match.active);
    report.statusFreezes++;
    const move=pet.skills[3];
    keys.tap('Digit3');
    assert.equal(player.cast?.move,move);
    assert(move.cost>0 && pet.energy===100-move.cost && pet.cooldowns[3]===move.cd);
    keys.tap('Space');
    assert(!player.cast && player.dodge>0);
    assert.equal(pet.energy,100-move.cost);
    assert.equal(pet.cooldowns[3],move.cd);
    report.skills++;report.energyPaid+=move.cost;
    retreat({view,savedCamera,feet},keys);
    assert.equal(settled,1);
  }

  // Exercise victory through the real challenge callback and a successful
  // attack. Only the enemy seed is small. Actors and hit tests stay live.
  {
    const original=unit.def;
    unit.def={...original,maxHp:1};
    const battle=start('plain'),{view}=battle;
    const keys=bind(view),wins=calls.won;
    keys.tap('KeyJ');
    assert.equal(view.state.player.cast.move.id,'pulse');
    waitFor(view,()=>!!view.state.result,'unresolved opening projectile');
    assert.equal(view.state.result,'won');
    assert.equal(view.state.damage,1);
    assert(view.result().moments.some(m=>m.damage===1));
    assert.equal(calls.won,wins);
    keys.dispose();keys.finish();keys.finish();
    assert.equal(calls.won,wins+1);
    restored(battle,'victory');
    unit.def=original;
    report.victories++;
  }

  {
    const battle=start('plain'),{view}=battle;
    const keys=bind(view),old={...calls};
    keys.down('KeyJ');
    assert(view.state.player.cast);
    const time=view.state.time;
    api.resetEncounter(world);
    keys.dispose();render();
    view.update(.08,false);
    assert.equal(view.state.time,time);
    assert.equal(view.result(),null);
    assert.equal(calls.won,old.won);assert.equal(calls.loss,old.loss);
    restored(battle,'scene exit during combat');
    report.exits++;
  }

  for (const phase of [0,8]) {
    care();
    frames(phase);
    assert.equal(world.scenePartner.uid,twins[0].uid);
    api.resetEncounter(world);
    frame();
    returned('scene exit '+phase);
    report.exits++;
  }

  assert(calls.hud>=8 && calls.priority>=8);
  for(const [item,min] of Object.entries({transfers:7,mounts:2,visitorReturns:7,landings:2,blocked:12,
    losses:3,replacements:3,exits:3,scenes:7,carePayments:1,wards:2,swaps:1,skills:2,
    remedies:1,pauses:5,retreats:5,victories:1,statusFreezes:1,energyPaid:1,pointerLosses:2,pointerReleases:2}))
    assert(report[item]>=min,'missing coverage '+item);
  partnerScene.dispose();visitor.dispose();pet.dispose();mount.dispose();hero.dispose();cruise.dispose();
  // Node rethrows EventTarget handler errors on the next tick.
  await new Promise(resolve=>process.nextTick(resolve));
  report.ok=!report.errors.length;
}
try { await run(); }
catch(error) {
  report.errors.push(error.message);
  console.error(error.stack);
} finally {
  hooks.deregister();
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode=1;
}
