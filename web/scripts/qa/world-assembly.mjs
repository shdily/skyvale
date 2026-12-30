// CPU construction trace. Build into a fresh directory so the release
// performance test never runs an instrumented bundle. No render hooks.
import {resolve,basename} from 'node:path';
import {existsSync} from 'node:fs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

const [target,out,runs='2']=process.argv.slice(2);
if(target==='--build'||target==='--check'){
  if(target==='--build')assert(out&&/^dist-[\w-]+$/.test(out)&&!existsSync(out),'fresh dist-* required');
  const checkpoints=[
    ['const container = containerRef.current;','start'],
    ['const canvas = document.createElement','context'],
    ['manager = new Scene3DManager','manager'],
    ['const unregisterView = configureHdRenderer','asset bindings'],
    ['const exclusions = WORLD_ISLANDS.map','station contours'],
    ['const sky = new SciFiSkyDome','sky'],
    ['const lights = new SciFiLightingRig','lights'],
    ['const weatherSystem = new WeatherSystem','weather'],
    ['const postProcessor = createPainterlyOutput','post pipeline'],
    ['const terrain = new MacroContinentTerrain','terrain'],
    ['terrain.reflection.installSun','reflection'],
    ['const meadow = preparePainterlyGrass','grass geometry'],
    ['linkOutdoor(...opening)','compile terrain'],
    ['yield releaseTerrain;','between paints'],
    ['if (overlapCompilation) audio.prepareOutput();','audio device'],
    // WebKit can prepare pixel bands in a worker without OffscreenCanvas.
    ["if (typeof Worker !== 'undefined') void prepareTravelChart();", 'chart worker'],
    ['const grandLandmarks = yield* GrandWorldLandmarks.assemble','harbor and lake'],
    ['const hallSignals = new HallSignals','halls'],
    ['patchPainterlyAir(grandLandmarks.group','compile masonry'],
    ['if (meadow.pending())','worker handoff'],
    ['const escarpment = yield* assembleSunlitEscarpment','escarpment'],
    ['const city = new WindCity','wind city'],
    ['const horizon = new CrownHorizon','crown horizon'],
    ['const expedition = new ExpeditionVistas','overlooks'],
    ['const gorgeRock = yield* GorgeRockRims.assemble','gorges'],
    ['const riparian = new RiparianDetails','banks'],
    ['const cascades = new RiverCascades','waterfalls'],
    ['const gorgeWater = new GorgeWater','gorge water'],
    ['const ridgeWaterfalls = new RidgeWaterfalls','ridges'],
    ['const dragon = new CelestialNeuralDragon','dragon'],
    ['const roads = new GoldenKnowledgeRoads','roads'],
    ['const gates = new SectorWarpGates','gates'],
    ['const arenas = new BossCombatArenas','arenas'],
    ['const islands = new Map','stations'],
    ['linkOutdoor(escarpment.mesh','compile stations'],
    ['const stationViews = new Map','station approaches'],
    ['const groves = yield* PineAndCrystalGroves.assemble','groves'],
    ['postProcessor.prepareShadows','shadow programs'],
    ['const heroLandmarks = new MacroHeroLandmarks','landmarks'],
    ['const commons = yield* AdventureCommons.assemble','village'],
    ['const settlements = new Settlements','districts'],
    ['const frontier = yield* FrontierLandmarks.assemble','frontier'],
    ['const farRanges = new FarRanges','far ranges'],
    ['const roamingPets = new RoamingPets','field visitors'],
    ['const townTrail = new TownTrail','town trail'],
    ['const motes = new CosmicDustMotes','traveler'],
    ['const adventurer = new PlayerAdventurer','traveller rig'],
    ['const foundation = new FoundationCompanion','partner'],
    ['const fieldSites = new CompanionFieldSites','habitats'],
    ['const starfield = new DataStarfield','atmosphere'],
    ['const sanctuaryPortals = new SanctuaryPortals','portals'],
    ['linkOutdoor(groves.group','compile others'],
    ['for (const staticObj of [','world matrices'],
    ['manager.scene.add(\n      ...outdoorGroups','actors'],
    ['const cruise = new GroundTravelController','controls'],
    ['const sampleFeet = (x: number, z: number) => cruise.sampleVisualGround','visitor rig'],
    ['const treasure = new TreasureWorld','treasure'],
    ['linkOutdoor(treasure.group);','treasure materials'],
    ['const wildHud = new WildMeetHud','ground sampler'],
    ['cruise.setExclusions([','colliders'],
    ['const camp = ADVENTURE_CAMPS[firstSector.id];','read checkpoint'],
    // The ground restore is an else-if. Splitting it from the sky branch
    // would run both restores and profile a different opening view.
    ['if (saved?.skyCapital && !legacyStart && cruise.restoreSkyPosition','place player'],
    ['cruise.lockInput({ pauseFlight: true });','world state'],
    ['cruise.getPlayerPosition(checkpointPosition);','input listeners'],
    ['const perfTelemetry = {','attach controls'],
    ['if (meadow.pending())','late worker handoff'],
    ["if (manager.renderer.extensions.has('WEBGL_multi_draw'))", 'harbor bounds'],
    ['meadow.bake({','grass fields'],
    ['manager.setPaused(panelPauses.current.size > 0);','shader preparation'],
    ['queueMicrotask(() => {','schedule warmup'],
    ['patchPainterlyAir(manager.scene, true);','initial materials'],
    ['void manager.warmupShaders();','enqueue programs'],
    ['});\n    devicePerf.progress(92);\n    onProgress(92);','programs and draw'],
    ['manager.onNextFrameSubmitted(() => {','await warmup'],
    ['setReady(true);','submitted']
  ];
  const {default:ts}=await import('typescript');
  let count=0;
  function instrument(source,path){
    const inserted=new Map();
    let s=source.replaceAll('\r\n','\n');
    let at=s.indexOf('startWorld(function*');
    assert(at>=0,'world assembly not found');
    for(const [needle,tag] of checkpoints){
      at=s.indexOf(needle,at);
      assert(at>=0,'missing checkpoint '+tag);
      inserted.set(at,tag);
      const mark='performance.mark('+JSON.stringify('assembly/'+tag)+');\n';
      s=s.slice(0,at)+mark+s.slice(at);
      at+=mark.length+needle.length;
    }
    verify(path,s,inserted);
    count+=inserted.size;
    return {code:s,map:null};
  }
  function verify(path,code,inserted){
    const parsed=ts.createSourceFile(path,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    assert.deepEqual(parsed.parseDiagnostics.map(d=>d.messageText),[]);
    // A marker in a comment or as the body of an unbraced conditional is
    // valid TSX but either vanishes or changes the control flow being timed.
    const verified=[];
    function visit(node) {
      if (ts.isExpressionStatement(node)) {
        const tag=inserted.get(node.getStart(parsed));
        if (tag) {
          assert(ts.isBlock(node.parent),'checkpoint must be a standalone statement: '+tag);
          if (tag==='place player') {
            const block=node.parent.statements;
            const branch=block[block.indexOf(node)+1];
            assert(branch && ts.isIfStatement(branch) && branch.elseStatement && ts.isIfStatement(branch.elseStatement)
              && branch.elseStatement.expression.getText(parsed).startsWith('cruise.restoreGroundPosition('),
              'ground placement must remain the fallback for sky placement');
          }
          verified.push(tag);
        }
      }
      ts.forEachChild(node,visit);
    }
    visit(parsed);
    assert.deepEqual(verified,checkpoints.map(([,tag])=>tag));
  }
  if (target==='--check'){
    // Run the same transform and checks without building or launching.
    const path=resolve(out||'.','src/world/WorldPage.tsx');
    instrument(await readFile(path,'utf8'),path);
  } else {
    const {build}=await import('vite');
    await build({mode:'playtest',build:{outDir:out,emptyOutDir:false},
      plugins:[{name:'construction-trace',enforce:'pre',transform(source,id){
        if(id.replaceAll('\\','/').endsWith('/src/world/WorldPage.tsx'))return instrument(source,id);
      }}]});
  }
  assert.equal(count,checkpoints.length);
  console.log(target==='--check'?'checked anchors':'instrumented',count,basename(resolve(out||'.')));
}else{
  const {chromium}=await import('playwright');
  const url=new URL(target);
  assert(['127.0.0.1','localhost'].includes(url.hostname));
  url.hash='/world';
  await mkdir(out,{recursive:true});
  for(let i=0;i<Number(runs);i++){
    const browser=await chromium.launch({channel:'chrome'});
    try{
      const page=await browser.newPage({viewport:{width:1920,height:1080}});
      const errors=[];
      await page.addInitScript(()=>{
        const marks=window.loadTasks=[];
        new PerformanceObserver(list=>{for(const entry of list.getEntries())
          marks.push([+entry.startTime.toFixed(2),+entry.duration.toFixed(2)]);
        }).observe({type:'longtask'});
      });
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url.href,{waitUntil:'commit'});
      await page.waitForFunction(()=>performance.getEntriesByName('assembly/submitted').length>0,null,{timeout:90000});
      const {measures,navigation,resources,tasks,paints}=await page.evaluate(()=>{
        const steps=performance.getEntriesByType('mark').filter(p=>p.name.startsWith('assembly/'));
        const measures=steps.map((p,j)=>({name:p.name.slice(9),at:+p.startTime.toFixed(1),
          ms:j===steps.length-1?0:+(steps[j+1].startTime-p.startTime).toFixed(1)}));
        const compact=p=>({name:new URL(p.name).pathname,initiator:p.initiatorType,
          at:+p.startTime.toFixed(1),end:+p.responseEnd.toFixed(1),bytes:p.encodedBodySize});
        return {measures,resources:performance.getEntriesByType('resource').map(compact),
          navigation:performance.getEntriesByType('navigation').map(compact),tasks:window.loadTasks,
          paints:performance.getEntriesByType('paint').map(p=>[p.name,p.startTime])};
      });
      assert.deepEqual(errors,[]);
      assert(measures.length>34);
      assert.equal(measures.at(-1).name, 'submitted');
      console.log(i,measures.at(-1).at,measures.toSorted((a,b)=>b.ms-a.ms).slice(0,6));
      await writeFile(resolve(out,'assembly-'+(i+1)+'.json'),JSON.stringify({errors,measures,navigation,resources,tasks,paints},null,2));
    }finally{await browser.close()}
  }
}
