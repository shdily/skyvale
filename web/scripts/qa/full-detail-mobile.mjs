// Run from web with node --single-threaded scripts/qa/full-detail-mobile.mjs.
// Test the production room factory. A direct new SanctuaryStage(...,false)
// in a camera sweep cannot catch a device override in WorldPage.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import ts from 'typescript';
import * as THREE from 'three';

const option=process.argv.indexOf('--web-root');
const root=option<0?new URL('../../src/',import.meta.url):pathToFileURL(resolve(process.argv[option+1],'src')+'/');
const file=name=>new URL(name,root);
const read=path=>readFileSync(path,'utf8');
const parse=name=>ts.createSourceFile(name,read(file(name)),ts.ScriptTarget.Latest,true);
const world=parse('world/WorldPage.tsx');
const room=parse('world/render/SanctuaryStage.ts');
const devices=parse('scene3d/manager/MobileRenderScale.ts');
const settings=parse('app/settings.ts');
const definitions=JSON.parse(read(file('world/rpg/sanctuaryContent.json')));
const byId=Object.fromEntries(definitions.map(d=>[d.id,d]));

function matching(root,accept) {
  const found=[];
  function visit(node) {
    if (accept(node)) found.push(node);
    ts.forEachChild(node,visit);
  }
  visit(root);
  return found;
}
function named(source,name) {
  const item=source.statements.find(node=>node.name?.text===name);
  assert.ok(item,'missing '+name);
  return item;
}
const factory=named(world,'prepareSanctuary');
const stage=named(room,'SanctuaryStage');
const constructors=matching(world,n=>ts.isNewExpression(n)&&n.expression.getText()==='SanctuaryStage');
assert.equal(constructors.length,1,'room construction must use the checked factory');
assert.ok(constructors[0].pos>=factory.pos && constructors[0].end<=factory.end);
const calls=matching(world,n=>ts.isCallExpression(n)&&n.expression.getText()==='prepareSanctuary');
assert.ok(calls.length>=2,'both prefetch and direct entry must use the room factory');

const effects=matching(world,n=>ts.isVariableDeclaration(n)&&ts.isArrayBindingPattern(n.name)&&
  n.name.elements[0]?.name?.text==='cosmosOn');
assert.equal(effects.length,1);
const switches=matching(world,n=>ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&
  n.left.getText()==='world.postProcessor.glowEnabled'&&n.right.getText().includes('disableBloom'));
assert.equal(switches.length,2,'check the entry and the in-room effects switch');
const profiles={
  'dawn-cavern':['buildDawnCavern',.0128,190],
  'waterfall-grotto':['buildWaterfallGrotto',.0112,210],
  'mirror-illusion':['buildMirrorIllusion',.0094,320],
  'tide-echo-ruins':['buildTideEchoRuins',.0086,220],
};
assert.deepEqual(Object.keys(byId).sort(),Object.keys(profiles).sort());
const particles=Object.entries(profiles).map(([id,[method]])=>{
  const build=stage.members.find(m=>m.name?.text===method);
  const emit=matching(build,n=>ts.isCallExpression(n)&&n.expression.getText()==='this.addAmbientParticles');
  assert.equal(emit.length,1,id);
  return JSON.stringify(id)+':function(){return '+emit[0].arguments[0].getText()+'}';
});


// Exercise the real weather constructor and update methods, with only
// external terrain, sprite texture and renderer uniforms replaced.
const weather=parse('world/render/WeatherSystem.ts');
const terrain=parse('world/render/macroTerrain.ts');
const sky=parse('world/render/harborAtmosphere.ts');
function entry(name) {
  const sites=matching(world,n=>ts.isNewExpression(n)&&n.expression.getText()===name);
  assert.equal(sites.length,1,name+' factory');
  return sites[0].getText();
}
const fragment=matching(named(terrain,'MacroContinentTerrain'),n=>ts.isPropertyAssignment(n)&&
  n.name.getText()==='fragmentShader'&&n.initializer.getText().includes('waterRainSlope'));
assert.equal(fragment.length,1,'expected the open-water shader');
const haze=matching(sky,n=>ts.isVariableDeclaration(n)&&n.name.getText()==='HARBOR_ATMOSPHERE_GLSL');
assert.equal(haze.length,1);
const atlas=parse('world/render/terrainAtlas.ts');
function initializer(source,name) {
  const found=matching(source,n=>ts.isVariableDeclaration(n)&&n.name.getText()===name);
  assert.equal(found.length,1,'expected one '+name);
  return found[0].initializer.getText();
}
const props={
  mergeGeometries,SANCTUARIES:definitions,ADVENTURE_CAMPS:{},SUMMIT:{x:0,z:0},
  getGlowOrbTexture:()=>null,sampleContinentHeight:()=>0,disposeSubtree:()=>{},
  settlementShelterShader:()=>'',lodgeShelterShader:()=>'',shelterShader:()=>'',
  setWorldWind:()=>{},worldUniforms:()=>({uWind:{value:new THREE.Vector4(1,0,1,0)},
    uHighland:{value:1},uStormArc:{value:0}}),
  // Unrelated GLSL includes and coordinate constants are only interpolated.
  isReviewSession:()=>false,CREEK_WATER:'',AIR:'',WATER_SURFACE_GLSL:'',PAINTED_WATER:'',
  ...Object.fromEntries(['TERRAIN_CX','TERRAIN_W','TERRAIN_D'].map(key=>[key,Number(initializer(atlas,key))])),
  S:Number(initializer(terrain,'S')),
  HEIGHT_MIN:Number(initializer(terrain,'HEIGHT_MIN')),HEIGHT_MAX:Number(initializer(terrain,'HEIGHT_MAX')),
  WATER_LEVEL:Number(initializer(parse('world/render/waterLevel.ts'),'WATER_LEVEL')),
};
const outdoor=[
  ...['LIGHT','AMBER','RAIN','SNOW','STORM','MOON'].map(key =>
    'const MIST_'+key+'='+initializer(weather,'MIST_'+key)+';'),
  'const HARBOR_ATMOSPHERE_GLSL='+haze[0].initializer.getText()+';',
  // Use the production shader template and constructor parameters without
  // building the continent grid, render targets or any GPU resources.
  'class MacroContinentTerrain { constructor('+
    named(terrain,'MacroContinentTerrain').members.find(ts.isConstructorDeclaration).parameters.map(n=>n.getText()).join(',')+
    '){this.source='+fragment[0].initializer.getText()+';}}',
  'function outdoor(initialLook,reduceMotion){',
  'const lowCapacity='+initializer(world,'lowCapacity')+',softwareRendering=false;',
  'const compact='+initializer(world,'compact')+';',
  'return {weather:'+entry('WeatherSystem')+',water:('+entry('MacroContinentTerrain')+').source};}',
].join('\n');

function checkOutdoor(api,name) {
  const {weather:w,water}=api.outdoor({weather:'snow',moonlight:0,cloudLayers:new THREE.Vector4(0,0,1,0),
    fogColor:new THREE.Color('#cadce9'),sunDir:new THREE.Vector3(.3,.8,.4).normalize()},false);
  const position=w.lanternSprites[0].sprite.position.clone();
  position.x+=419;
  w.update(1/60,position);
  const snow=[w.snowFinePoints,...w.snowExtras.map(layer=>layer.pts)];
  assert.deepEqual(snow.map(mesh=>mesh.count),[9500,1200,6800],name+' snow');
  assert.ok(snow.every(mesh=>mesh.visible&&mesh.material.uniforms.uOpacity.value>0),name+' snow visibility');
  assert.equal(w.mistGroup.children.length,10,name+' valley mist');
  assert.ok(w.mistGroup.visible && w.mistMat.uniforms.uOpacity.value===.46,name+' mist opacity');
  assert.equal(w.lanternSprites[0].sprite.visible,true,name+' distant halo');
  w.setWeather('storm',true);
  const flash=w.update(1/60,position);
  assert.ok(w.stormRimLight?.intensity>0 && flash>0,name+' storm light');
  assert.ok(w.rainMesh.visible && w.rainMesh.count>=6720,name+' rain');
  w.dispose();
  const code=water.replace(/\s+/g,'');
  assert.ok(code.includes('vec2slope=waterSlope(p,uTime,0.92);'),name+' open-water slope');
  assert.match(code,/slope\+=waterRainSlope\(p,uTime,uWetnessAmount\)(?:\*1(?:\.0)?)?;/,name+' full rain ripples');
  assert.ok(code.includes('vec3scatterHarborAir(')&&code.includes('col=scatterHarborAir(col,'),name+' coastal haze');
}

// Execute the actual constructor, controls, density expressions and preparation
// generator. Keep GPU geometry assembly and driver calls outside this CPU test.
const declarations=[
  named(devices,'handheldSurface'),named(settings,'hasLowRenderingCapacity'),
  named(world,'pauseRoomWork'),stage,factory,named(weather,'WeatherSystem'),
  named(parse('scene3d/shared/studioKit.ts'),'makeSeededRandom'),
].map(node=>node.getText().replace(/^export\s+/,'')).join('\n');
const source=declarations+'\n'+outdoor+'\n'+[
  'return {prepareSanctuary, outdoor, handheldSurface, hasLowRenderingCapacity,',
  'effects:()=>'+effects[0].initializer.getText()+',',
  'glow:(world,stage,cosmosOn)=>['+switches.map(n=>n.right.getText()).join(',')+'],',
  'particles:{'+particles.join(',')+'}};',
].join('\n');
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}});
const load=Function('THREE','SANCTUARY_BY_ID','PortalPreparation','patchPainterlyAir','nearestSanctuaryPortal',
  'window','screen','navigator','matchMedia','useState',...Object.keys(props),outputText);
class Preparation {
  constructor(stage,renderer,link,interacting,atDoor) { Object.assign(this,{stage,link,atDoor}); }
}
const rigs=[
  // name, screen width/height, coarse pointer, touches, RAM, CPU cores, DPR
  ['desktop',1920,1080,false,0,8,8,1],
  ['low-memory desktop',1366,768,false,0,2,4,1],
  ['Android',932,430,true,5,8,8,3],
  ['Android low-memory',667,375,true,5,2,4,3],
  ['iPad with pointer',1024,768,false,5,undefined,8,2],
];
let checked=0,links=0;
for(const [name,width,height,coarse,maxTouchPoints,deviceMemory,hardwareConcurrency,devicePixelRatio] of rigs) {
  const screen={width,height};
  const matchMedia=query=>({matches:query.includes('pointer: coarse')&&coarse});
  const navigator={maxTouchPoints,deviceMemory,hardwareConcurrency,userAgent:name};
  const window={screen,matchMedia,navigator,devicePixelRatio};
  let door;
  const api=load(THREE,byId,Preparation,()=>{},()=>door,window,screen,navigator,matchMedia,
    value=>typeof value==='function'?value():value,...Object.values(props));
  assert.equal(api.handheldSurface(),maxTouchPoints>0,name);
  assert.equal(api.hasLowRenderingCapacity(),deviceMemory===2,name);
  assert.equal(api.effects(),true,name+' default effects');
  checkOutdoor(api,name);
  for(const def of definitions) for(const reduceMotion of [true,false]) for(const direct of [true,false]) {
    const tag=[name,def.id,reduceMotion?'reduced':'normal',direct?'entry':'prefetch'].join('/');
    door=direct?def:undefined;
    const batches=[];
    const world={
      manager:{renderer:{extensions:{has:key=>key==='KHR_parallel_shader_compile'}}},
      lowCapacity:api.hasLowRenderingCapacity(),
      cruise:{getPlayerPosition:p=>p.set(def.entryX,0,def.entryZ)},
      postProcessor:{prepareRoots:roots=>batches.push(roots)},
      combat:{group:new THREE.Group()},adventurer:{group:new THREE.Group()},
    };
    const job=api.prepareSanctuary(world,def,reduceMotion,()=>{});
    assert.equal(job.atDoor,direct,tag+' portal detection');
    const s=world.sanctuary=job.stage;
    const [,fog,count]=profiles[def.id];
    assert.equal(s.lowSpec,false,tag+' geometry');
    assert.equal(s.softwareRendering,false,tag+' software override');
    assert.equal(s.reduceMotion,reduceMotion,tag+' motion preference');
    assert.equal(s.disableBloom,false,tag+' bloom');
    assert.equal(s.fogDensity,fog,tag+' fog density');
    assert.ok(api.particles[def.id].call(s)>=count,tag+' particle density');
    for(const on of [true,false]) assert.deepEqual(api.glow(world,s,on),[on,on],tag+' effects switch');

    // Force several shader batches. Every one needs the same light set.
    const lamps=[new THREE.DirectionalLight(),new THREE.PointLight()];
    const roots=Array.from({length:12},()=>Object.assign(new THREE.Group(),{material:{}}));
    s.group.add(lamps[0],...roots,lamps[1]);
    const progress=[...job.link()];
    assert.equal(progress.at(-1),1,tag);
    assert.ok(batches.length>1,tag);
    for(const batch of batches)for(const lamp of lamps)assert.ok(batch.includes(lamp),tag+' omitted a light');
    const visible=new Set(batches.flat());
    for(const root of [world.adventurer.group,world.combat.group,...s.group.children])assert.ok(visible.has(root),tag);
    links+=batches.length;
    checked++;
  }
}
console.log('Full weather, water and sanctuary detail',{devices:rigs.length,rooms:definitions.length,checked,links});
