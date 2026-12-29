// With no arguments, exercise all predicates against in-memory fixtures.
// --url=http://127.0.0.1:4173/ [--only=D05,D08] [--continue] runs a numeric HD rehearsal.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { selectShots } from './final-review-shots.mjs';
import { installReviewEvidence } from './final-review-evidence.mjs';
import { PerspectiveCamera, SkinnedMesh, Bone, Skeleton, MeshBasicMaterial, BoxGeometry,
  Vector3, Uint16BufferAttribute, Float32BufferAttribute } from 'three';

function simulation(s,options={}) {
  let next=0, loops=0, painted=0, queries=0, currentQuery, available=true;
  const frames=new Map(), touch=s.profile==='touch';
  const element=(rect=[10,10,52,44],extra={})=>({
    nodeType:1,getClientRects:()=>[rect],
    getBoundingClientRect:()=>({left:rect[0],top:rect[1],width:rect[2],height:rect[3]}),
    contains(node){return this===node;},closest(){return this;},...extra
  });
  const wild=element(undefined,{dataset:{spot:options.site??'dawn-grass:mist-butterfly',
    species:options.declared,shiny:options.shiny}});
  const level=element(undefined,{textContent:'Lv.3'}), species=element(undefined,{textContent:options.label??'青绡蝶'});
  const lock=element(undefined,{querySelector:key=>key==='span:first-child'?species:level});
  const aim=element(undefined,{hidden:!!options.noAim});
  wild.querySelector=key=>key.includes('__lock') ? (options.unlocked?null:lock) : aim;
  let open=false,running=false;
  const toggle=element([862.4,11,44,44]), stick=element([12,274,144,144],{dataset:{}});
  const sprint=element([754.1,372,46,46],{getAttribute:()=>String(running)});
  const menu=element([398,10,522,359.8]),item=element([710,288,55,48]);
  const dom={
    '.wild-meet-hud:not([hidden])':wild,
    '#world-travel-actions':menu,'#world-weather-actions button[data-clock="day"]':item,
    '.adventure-controls__stick':stick,'.adventure-controls__sprint':sprint
  };
  const p={active:5,x:s.flightWindow?(s.flightWindow.minX+s.flightWindow.maxX)/2:s.anchor[0],z:s.anchor[1],y:2,clock:s.clock,
    weather:s.weather==='regional'?'clear':s.weather,moonlight:s.clock==='night'?.85:0,
    gliding:s.action==='flight',boosting:true,speed:25,climbing:s.verticalKey==='Space',
    flightPose:{verticalSpeed:6,height:2,dive:.5,phase:'glide'},
    ...(s.action==='partner'?{partnerAction:s.gesture,partnerId:s.partnerId,partnerPhase:.48,
      travellerVisible:true,companionVisible:true}:{}),...options.perf};
  const win={EventTarget,performance:{now:()=>16*loops},__worldPerf:p,
    innerWidth:touch?932:1920,innerHeight:touch?430:1080,devicePixelRatio:touch?3:1,
    requestAnimationFrame(fn){frames.set(++next,fn);return next;},
    cancelAnimationFrame(id){frames.delete(id);},
    matchMedia:()=>({matches:touch}),getComputedStyle:el=>({
      visibility:el===sprint && open && !options.actionVisible?'hidden':'visible',opacity:'1'}),
    document:{querySelector:key=>key==='.world__travel-toggle[aria-expanded="'+open+'"]'?toggle:dom[key],
      elementFromPoint:(x,y)=>{
        if(x<200) return stick;
        if(y>370) return (open?!options.touchLeak:options.blocked)?null:sprint;
        if(x>840) return toggle;
        if(x>695) return options.itemBlocked?menu:item;
        return menu;
      }}};
  installReviewEvidence(win);
  const colorMask=[true,true,true,true];
  let depthMask=true,depthFunc=12,drawId=19;
  const compact=!!options.compact, count=compact?8640:16128;
  const bytes=options.short?2:4;
  const checkCupola=(type,indices,offset,slot)=>{
    assert(currentQuery && colorMask.every(v=>!v) && !depthMask);
    assert.equal(depthFunc,13);
    assert.equal(type,bytes===2?16:17);
    assert.equal(indices,count);
    assert.equal(offset,30*bytes);
    assert.equal(slot,1);
    currentQuery.passed=!options.hiddenSegment;
  };
  const gl={
    ANY_SAMPLES_PASSED:1,CURRENT_QUERY:2,QUERY_RESULT_AVAILABLE:3,QUERY_RESULT:4,
    isContextLost:()=>false,getQuery:()=>currentQuery,
    createQuery(){queries++;return {passed:false};},
    beginQuery(_,q){assert(!currentQuery);currentQuery=q;},
    endQuery(){assert(currentQuery);currentQuery=null;},
    deleteQuery(){queries--;assert(queries>=0);},
    getQueryParameter:(q,k)=>k===3 ? available : q.passed,
    DEPTH_TEST:5,STENCIL_TEST:6,CURRENT_PROGRAM:7,ELEMENT_ARRAY_BUFFER_BINDING:8,
    COLOR_WRITEMASK:9,DEPTH_WRITEMASK:10,DEPTH_FUNC:11,LESS:12,LEQUAL:13,EQUAL:14,
    TRIANGLES:15,UNSIGNED_SHORT:16,UNSIGNED_INT:17,ANY_SAMPLES_PASSED_CONSERVATIVE:18,
    getParameter:n=>({7:{},8:{},9:colorMask.slice(),10:depthMask,11:depthFunc})[n],
    isEnabled:k=>k===5,
    depthFunc:n=>{depthFunc=n;},
    depthMask:v=>{depthMask=v;},
    colorMask:(...args)=>{colorMask.splice(0,4,...args);},
    getExtension:()=>options.noExtension?null:{
      multiDrawElementsWEBGL(mode,counts,start,type,offsets,offset,n) {
        assert.equal(mode,15);assert.equal(start+offset,0);
        assert.equal(counts[0],0);assert.equal(n,2);
        checkCupola(type,counts[1],offsets[1],1);
      }
    },
    getUniformLocation:()=>({}),getUniform:()=>drawId,uniform1i:(_,v)=>{drawId=v;},
    drawElements:(mode,n,type,offset)=>checkCupola(type,n,offset,drawId)
  };
  const rt={width:960,height:540,depthTexture:{},texture:{type:1016},samples:4};
  const origin=s.relative ? [p.x,p.y,p.z] : [0,0,0];
  const camera=new PerspectiveCamera(49,16/9,.05,1600);
  camera.position.set(...(s.eye??[1,2,3]).map((x,i)=>x+origin[i]+(options.cameraOffset??0)));
  camera.updateMatrixWorld(true);
  const place=(x,y,z=1.4)=>new Vector3((x*2-1)*z/camera.projectionMatrix.elements[0],
    (1-y*2)*z/camera.projectionMatrix.elements[5],-z).add(camera.position);
  let target=rt;
  const r={isWebGLRenderer:true,info:{render:{calls:0}},getRenderTarget:()=>target,
    getContext:()=>gl,domElement:{width:960,height:540,matches:()=>true},shadowMap:{enabled:true},
    renderBufferDirect(view,scene,geometry,material,mesh) {
      if (mesh.name===options.noDraw) return;
      r.info.render.calls++;
      if (currentQuery) currentQuery.passed=mesh.name!==options.occluded;
    },
    render() {
      painted++;
      function draw(name,parent,model,geometry={attributes:{}},uniforms={}) {
        const hero=name==='avatar';
        const mesh=model ? new SkinnedMesh(new BoxGeometry(.24,.34,.08),new MeshBasicMaterial()) : {};
        if (name==='flight-condensation') {
          mesh.position=camera.position;
          mesh.matrixWorld=camera.matrixWorld;
        }
        Object.assign(mesh,{name,uuid:name,isPoints:name==='fireworks',
          userData:{hdEntity:model}});
        if (model) {
          const head=new Bone(),palm=new Bone();
          head.name='head';palm.name='hand_l';
          mesh.geometry.setAttribute('skinIndex',new Uint16BufferAttribute(
            new Uint16Array(mesh.geometry.attributes.position.count*4),4));
          const weights=new Float32Array(mesh.geometry.attributes.position.count*4);
          for(let i=0;i<weights.length;i+=4) weights[i]=1;
          mesh.geometry.setAttribute('skinWeight',new Float32BufferAttribute(weights,4));
          mesh.position.copy(hero ? place(.35,options.cutHead ? .025 : .32) : place(.56,.65));
          palm.position.copy(place(.61,.64)).sub(mesh.position);
          mesh.add(head,palm);
          mesh.updateMatrixWorld(true);
          mesh.bind(new Skeleton([head,palm]));
          if (hero && options.obstructed) mesh.raycast=(_,hits)=>hits.push({distance:.5});
        }
        mesh.parent=parent;
        r.renderBufferDirect(camera,{},geometry,{uniforms},mesh);
      }
      draw('ground',{name:'macro-continent'});
      draw('canopy',{name:'visible-grove'});
      draw('grass',{name:'painterly-grass'});
      draw('star-rings',{name:'sky-passage-windward'});
      if(s.id==='W07') {
        draw('continent-water',{name:'macro-continent'});
        const wave={name:'storm-surf',parent:{name:'continent-water'}};
        const u={uStormArc:{value:{w:options.stormDrive??.83}}};
        draw('storm-sea-mist',wave,null,{attributes:{}},u);
        draw('storm-breaking-spray',wave,null,{attributes:{}},u);
      }
      if (s.hero) draw('avatar',{name:'adventurer_asset'},'traveller');
      if (s.action==='mount') draw('mount',{name:'foundation-companion'},'foundation');
      if (s.action==='partner') draw('partner',{name:'model-companion',
        userData:{partnerContact:{target:options.noContact?'absent':'partner',
          point:new Vector3(options.offScreen?3:0,0,.04)}}},s.partnerId);
      if (s.id==='W03' && !options.packed) draw('王城·绛霞穹顶',{name:'云冠王城'});
      if (s.id==='W03' && options.packed) {
        const tiles=compact?3:5,levels=compact?12:16,step=(tiles+5)*(levels+1);
        const mesh={name:'王城·外郭',parent:{name:'云冠王城'},isBatchedMesh:true,
          _multiDrawStarts:[0,30*bytes,(30+count)*bytes],
          _multiDrawCounts:[30,options.culled?6:count,72],_multiDrawCount:3};
        const material={customProgramCacheKey:()=>options.wrongShader?'other':'windward-cloister-v2|painterly-lit'};
        const row=i=>(i-12)%step;
        const pos={count:12+24*step,getX:i=>!row(i)?18.9:3.08,
          getZ:()=>-24.75,getY:i=>!row(i)?52.2:(options.wrongCurve?69:72.6)};
        const geometry={attributes:{position:pos,tint:{},uv:{},
          aBrush:{getX:i=>row(i)===(tiles+1)*(levels+1)?2:3}},
          index:{count:count+102,array:{BYTES_PER_ELEMENT:bytes},getX:i=>{
            const n=i-30,k=count/24;
            return 12+Math.floor(n/k)*step+[0,1,tiles+2][n%k];
          }}};
        r.renderBufferDirect(camera,{},geometry,material,mesh);
      }
      if (s.action==='flight') draw('flight-condensation',null,null,{
        drawRange:{count:options.indices??2112},attributes:{
          position:{count:450,getX:i=>i<225?-.32:.32,
            getY:i=>(options.inverted?1:-1)*(i%225)/170,getZ:()=>-3},
          color:{itemSize:4,getW:i=>options.noRight && i>=225?0:.6}}});
      if (s.action==='wild') {
        draw('animal',{name:options.wrongRoot?'other:mist-butterfly':wild.dataset.spot,
          parent:{name:'野外伙伴'}},options.species??'mist-butterfly');
        draw('chest',{name:'chart-harbor'});
      }
      if (s.action==='fireworks') draw('fireworks',null,null,{attributes:{spark:{}}},{uClock:{value:8.45}});
      if (s.action==='lightning') {
        const group={name:'offshore-discharge'};
        draw('bolt',group,null,{attributes:{}},{uOpacity:{value:options.flash??.98},
          uColor:{value:{r:1,g:1,b:1}},uPower:{value:2.85}});
        draw('halo',group,null,{attributes:{}},{uOpacity:{value:.85},
          uColor:{value:{r:.24,g:.21,b:1}},uPower:{value:3.4}});
      }
      if (['rain','storm','snow'].includes(s.weather)) draw('particles',{name:'weather-system'},null,
        {attributes:{aOffset:{},[s.weather==='snow'?'aMeta':'aSpeed']:{}}},
        {uOpacity:{value:.6},uHighland:{value:1}});
    }
  };
  win.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:r}));
  const loop=()=>{
    loops++;win.requestAnimationFrame(loop);r.render({},camera);
    if (s.id==='W06') {
      target=null;
      const uniforms={uSunUv:{value:new Vector3(...s.sunUv,options.noSun?0:.80646)},
        uSunCol:{value:new Vector3(1,.83,.65)},uGlow:{value:true},
        tRays:{value:options.noRays?null:{image:{width:480,height:270}}}};
      r.renderBufferDirect({},{},{},{uniforms},{name:'display'});
      target=rt;
    }
  };
  const tick=()=>{
    const tasks=[...frames.values()];frames.clear();
    for(const fn of tasks) fn.call(win,16*loops);
  };
  const review=win.__finalReview;
  review.setSpeciesNames([['mist-butterfly','青绡蝶'],['fluff-sparrow','霜羽雀']]);
  if (touch) {
    for(const step of ['before','beforeHeld','beforeRun','beforeIdle','open',
        'after','afterHeld','afterRun','afterIdle']) {
      if (options.skipAfter && step==='after') break;
      open=step==='open';
      stick.dataset.active=step.endsWith('Held') && !options.noHold?'true':undefined;
      running=step.endsWith('Run') && !options.noRun;
      if (!review.touchStep(step)) break;
    }
    open=true;
  }
  if (s.action==='menu') r.render({},camera);
  else win.requestAnimationFrame(loop);
  review.arm(s);
  function step() {tick();tick();return review.poll();}
  function clean() {
    review.reset();assert.equal(queries,0);
    assert(colorMask.every(Boolean) && depthMask && depthFunc===12 && drawId===19);
    if (s.action!=='menu') {
      const prior=painted;tick();
      assert.equal(painted,prior+1,'world loop must resume exactly once');
    }
  }
  return {win,review,p,tick,step,clean,painted:()=>painted,available:value=>{available=value;}};
}

async function rehearsal(url,shots,probeShots,continueOnError,write) {
  const failed=[];
  let passed=0,aborted=false;
  try {
    await probeShots(url,shots,(s,v)=>{
      passed++;
      write({id:s.id,pass:true,visibleActors:v.visibleActors,draws:v.draws,features:v.features,visible:v.visible,
        weather:v.weather,clock:v.clock,held:v.held,framing:v.framing,display:v.display,cupola:v.cupola,
        level:v.wild?.level,controls:v.touchControls,contact:v.partner?.phase,wake:v.twinWake,
        lightning:v.flash,stormDrive:v.stormDrive,fireworks:v.fireworks});
    },{continueOnError,onFailure:(s,d)=>{
      failed.push(s.id);
      write({id:s.id,pass:false,...d});
    }});
  } catch {
    // Browser startup/teardown errors can include local paths or URL data.
    aborted=true;
    write({pass:false,stage:'browser',completed:passed+failed.length});
  }
  const pass=!aborted && !failed.length && passed===shots.length;
  write({pass,total:shots.length,passed,failures:failed.length,failed,
    unattempted:shots.length-passed-failed.length,aborted,captures:0});
  return pass?0:1;
}

async function selfTest() {
  const shots=selectShots();
  assert.equal(new Set(shots.map(s=>s.clock+' '+s.weather)).size,7);
  const shot=id=>shots.find(s=>s.id===id);
  // Replay the K18 numeric head extents in the new native crop.
  const [,top,,h]=shot('D06').crop;
  const y=[.030834417098410543,.6400173112465859].map(n=>(.08+n*.84-top)/h);
  assert(y[0]>=.10 && y[1]<.8 && h===.84);
  // This is a framing estimate only. Never substitute it for the real
  // skinned gesture, palm ray, interaction phase or sample queries.
  const interaction=shot('D08'),cam=new PerspectiveCamera(49,16/9,.05,1600);
  const [x0,y0,w0,h0]=interaction.crop;
  cam.position.fromArray(interaction.eye);
  cam.lookAt(...interaction.look);cam.updateMatrixWorld(true);
  const project=(x,y,z)=>{
    const p=new Vector3(x,y,z).project(cam);
    return [(.5*p.x+.5-x0)/w0,(.5-.5*p.y-y0)/h0];
  };
  for(const scale of [.65,1]) {
    const [cx,cy]=project(-.3364,.4135*scale/.65,-.2622);
    assert(cx>=.45 && cx<=.65 && cy>=.57 && cy<=.77);
  }
  assert(project(-.32,2.46,-.27)[1]>.05 && project(-.97,-.05,-.78)[1]<.95);
  assert.deepEqual([shot('D08').action,shot('D08').gesture,shot('D08').partnerId],
    ['partner','highFive','moss']);
  for (const s of shots) {
    const runner=simulation(s), v=runner.step();
    assert(v,s.id+' '+runner.review.status());
    assert.equal(v.held,s.action!=='menu');
    const before=runner.painted();
    let unrelated=0;
    runner.win.requestAnimationFrame(()=>unrelated++);
    runner.tick();
    assert.equal(unrelated,1,'unrelated RAF paused');
    assert.equal(runner.painted(),before);
    assert(runner.review.unchanged(v.frame));
    if(s.action==='wild') assert(v.visible.wild && v.visible.treasure && v.wild.level==='Lv.3');
    if(s.action==='partner') assert(v.visible.hero && v.visible.contact && v.partner.phase===.48);
    if(s.action==='flight') assert(v.visible.wake && v.twinWake.indices===2112);
    if(s.action==='menu') {
      const controls=v.touchControls;
      assert(controls.before.sprint && controls.after.sprint && controls.stick && controls.item &&
        controls.sprintGuard && controls.verified.length===9);
    }
    runner.clean();
  }
  const scenery=['W01','W02','W03','W05','W06','W07','W09'];
  for(const id of scenery) {
    const runner=simulation(shot(id),{perf:{active:0}}), v=runner.step();
    assert(v && v.visibleActors===0 && Object.keys(v.visible).length,id+' empty vista');
    if(id==='W07') assert(v.visible.lightning && v.visible.water && v.visible.surf && v.visible.rain &&
      v.flash>=.4 && v.stormDrive>0);
    runner.clean();
  }
  const refused=[
    ['W03',{packed:true,wrongShader:true}],['W03',{packed:true,culled:true}],
    ['W03',{packed:true,wrongCurve:true}],['W03',{packed:true,hiddenSegment:true}],
    ['W03',{packed:true,hiddenSegment:true,noExtension:true}],
    ...shots.filter(s=>!scenery.includes(s.id)).map(s=>[s.id,{perf:{active:0}}]),
    ['W07',{perf:{active:undefined}}],['W07',{perf:{active:-1}}],
    ['W07',{perf:{active:0},occluded:'bolt'}],['W07',{noDraw:'continent-water'}],
    ['W07',{occluded:'storm-breaking-spray'}],['W07',{stormDrive:0}],
    ['W01',{cameraOffset:2}],['W02',{occluded:'grass'}],['W05',{noDraw:'star-rings'}],
    ['W06',{occluded:'canopy'}],['W07',{noDraw:'storm-breaking-spray'}],['W03',{occluded:'王城·绛霞穹顶'}],
    ['W04',{indices:1440}],['W04',{noRight:true}],['W04',{occluded:'flight-condensation'}],['W04',{inverted:true}],
    ['W04',{perf:{x:398.26,z:159.95}}],['W04',{perf:{flightPose:{height:3,dive:.8}}}],
    ['W07',{flash:.09}],['W07',{noDraw:'bolt'}],['W08',{perf:{climbing:false}}],
    ['W09',{perf:{moonlight:0}}],['D02',{occluded:'particles'}],['D03',{perf:{boosting:false}}],
    ['D04',{noDraw:'mount'}],['D05',{wrongRoot:true}],['D05',{species:'fluff-sparrow'}],
    ['D05',{declared:'fluff-sparrow'}],['D05',{label:'unknown'}],['D05',{shiny:'true'}],
    ['D05',{occluded:'animal'}],['D05',{occluded:'chest'}],['D05',{noAim:true}],['D05',{unlocked:true}],
    ['D07',{noDraw:'particles'}],['D08',{noContact:true}],['D08',{occluded:'partner'}],
    ['D08',{perf:{partnerAction:'pet'}}],['D08',{perf:{partnerPhase:.42}}],
    ['D08',{perf:{partnerPhase:.57}}],['D08',{perf:{partnerId:'foundation'}}],['D09',{blocked:true}],
    ['D09',{actionVisible:true}],['D09',{itemBlocked:true}],['D09',{touchLeak:true}],
    ['D09',{noHold:true}],['D09',{noRun:true}],['D09',{skipAfter:true}]
  ];
  for(const [id,opts] of refused) {
    const runner=simulation(shot(id),opts);
    assert.equal(runner.step(),undefined,id+' accepted '+JSON.stringify(opts));
    runner.clean();
  }
  for(const label of ['霜羽雀','✦ 异色 霜羽雀']) {
    // This marker's historical suffix points to a different species.
    const runner=simulation(shot('D05'),{label,species:'fluff-sparrow',
      declared:'fluff-sparrow',shiny:String(label.startsWith('✦'))});
    const v=runner.step();
    assert(v.visible.wild && v.wild.species==='fluff-sparrow');
    runner.clean();
  }
  for(const compact of [false,true]) for(const short of [false,true]) for(const noExtension of [false,true]) {
    const runner=simulation(shot('W03'),{packed:true,compact,short,noExtension});
    const sample=runner.step();
    assert(sample.visible.dome && sample.cupola.queried && sample.cupola.multiDraw===!noExtension);
    assert.equal(sample.cupola.indices,compact?8640:16128);
    runner.clean();
  }
  const invalidFraming=[
    ['D04',{cutHead:true}],['D06',{cutHead:true}],['D08',{offScreen:true}],
    ['D08',{obstructed:true}],['W06',{noSun:true}],['W06',{noRays:true}]
  ];
  for(const [id,opts] of invalidFraming) {
    const runner=simulation(shot(id),opts);
    assert.throws(()=>runner.step(),/head or hair|contact outside|hidden behind body|Sun or shafts/);
    runner.clean();
  }
  const late=simulation(shot('D08'),{perf:{partnerPhase:.42}});
  assert.equal(late.step(),undefined);
  late.p.partnerPhase=.48;
  late.available(false);
  assert.equal(late.step(),undefined);
  const held=late.painted();
  late.tick();
  assert.equal(held,late.painted());
  late.available(true);
  assert(late.review.poll().visible.contact);
  late.clean();
  for(const keepGoing of [false,true]) {
    const rows=[];
    const code=await rehearsal('',shots.slice(0,3),async(url,set,report,options)=>{
      await report(set[0],{});
      await options.onFailure(set[1],{stage:'pose',detail:{draws:13}});
      if (options.continueOnError) await report(set[2],{});
    },keepGoing,v=>rows.push(v));
    assert.equal(code,1);
    assert.deepEqual(rows.at(-1),{pass:false,total:3,passed:keepGoing?2:1,failures:1,
      failed:['W02'],unattempted:keepGoing?0:1,aborted:false,captures:0});
  }
  assert.equal(await rehearsal('',shots,async(u,set,report)=>{
    for(const s of set) await report(s,{});
  },true,()=>{}),0);
  assert.equal(await rehearsal('',shots,async()=>{throw Error('private path');},true,
    v=>assert(!JSON.stringify(v).includes('private path'))),1);
  console.log('PASS 18 poses, 7 sky combinations, 7 actor-free vistas, '+(refused.length+invalidFraming.length)+
    ' rejection cases, 8 dome query variants, D06 crop, stop/continue exit codes, contact hold and cleanup');
}

const {values,positionals}=parseArgs({options:{
  url:{type:'string'},only:{type:'string'},continue:{type:'boolean'},'self-test':{type:'boolean'}
}});
assert(!positionals.length);
if (!values.url) {
  assert(!values.only && !values.continue,'Specify --url for a numeric rehearsal');
  await selfTest();
} else {
  assert(!values['self-test']);
  const url=new URL(values.url);
  assert(['127.0.0.1','localhost'].includes(url.hostname) && ['http:','https:'].includes(url.protocol)
    && !url.username && !url.password && !url.search && !url.hash,'Expected local production HD preview');
  const shots=selectShots(values.only);
  const {probeShots}=await import('./final-review-capture.mjs');
  process.exitCode=await rehearsal(url.href,shots,probeShots,!!values.continue,v=>console.log(JSON.stringify(v)));
}
