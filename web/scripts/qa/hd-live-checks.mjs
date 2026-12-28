import { readFile } from 'node:fs/promises';

// Resolve public gameplay coordinates from the same checkout as the build.
// Never import a private mapping, read a GLB or inject a synthetic save.
export async function fieldPlan(models) {
  const text = name=>readFile(new URL('../../src/world/'+name,import.meta.url),'utf8');
  const json = async name=>JSON.parse(await text('rpg/'+name+'.json'));
  const residents=await json('residents'), foes=await json('adversaries');
  const pets=(await json('companionSpecies')).species;
  const sites=new Map(), spots=new Map();
  const ranges=await text('graph/outerRanges.ts');
  for (const match of ranges.matchAll(/\bid:\s*'([^']+)'[^\n{}]*?\bx:\s*([-\d.]+),\s*z:\s*([-\d.]+),\s*y:\s*([-\d.]+),\s*yaw:\s*(Math\.PI|[-\d.]+)/g)) {
    const [,id,x,z,y,yaw]=match;
    sites.set(id,{x:+x,z:+z,y:+y,yaw:yaw==='Math.PI' ? Math.PI : +yaw});
  }
  const catalog=await text('render/roamingCatalog.ts');
  for (const m of catalog.matchAll(/haunt\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/g)) {
    const [,site,id,across,along]=m, s=sites.get(site);
    if (s && !spots.has(id)) {
      const cos=Math.cos(s.yaw), sin=Math.sin(s.yaw);
      spots.set(id,{x:s.x+across*cos+along*sin,z:s.z+along*cos-across*sin,yaw:s.yaw});
    }
  }
  const plan={heroes:[],mount:null,companions:[],trips:[],unmapped:[]};
  for (const {id,kind} of models) {
    const npc=residents.find(n=>n.id===id), foe=foes.find(n=>n.id===id);
    if (kind==='traveller') plan.heroes.push(id);
    else if (pets[id]?.shape==='foundation') plan.mount=id;
    else if (Object.hasOwn(pets,id)) plan.companions.push(id);
    else if (npc) plan.trips.push({id,kind:'npc',x:npc.position[0],z:npc.position[2],yaw:0});
    else if (spots.has(id)) plan.trips.push({id,kind:'roaming',...spots.get(id)});
    else if (foe) plan.trips.push({id,kind,x:foe.patrolCenter[0],z:foe.patrolCenter[2],yaw:0});
    else if (kind==='sky' && sites.has('whale-fjord')) plan.trips.push({id,kind,...sites.get('whale-fjord')});
    else plan.unmapped.push(id);
  }
  // Visit residents and wildlife before enemies, who can open a combat panel.
  const order={npc:0,roaming:1,sky:2,enemy:3,guardian:4,boss:5};
  plan.trips.sort((a,b)=>order[a.kind]-order[b.kind]);
  return plan;
}

export const contactLimitM=.001;
const maxAbs = values => values.length && values.every(Number.isFinite) ? Math.max(...values.map(Math.abs)) : null;

// Cross-check the solver against the exported gait's duty cycle. Never
// classify a foot using its measured height, before or after IK.
function checkSteps(frames,riding) {
  const actor=riding ? 'paws' : 'rider';
  const names=riding ? ['socket_paw_fl','socket_paw_fr','socket_paw_bl','socket_paw_br']
    : ['socket_sole_l','socket_sole_r'];
  const duty=riding ? {walk:.625,run:.4375} : {walk:.5,run:.3125,sprint:.25};
  const byFoot=Object.fromEntries(names.map(name=>[name,{stance:0,swing:0}]));
  const stance=[],swing=[],invalid=[],clips=new Set();
  let aerialFrames=0;
  for (const frame of frames) {
    const anchors=frame[actor]?.anchors ?? [];
    const lead=anchors.find(o=>o.name===names[0]);
    let planted=0;
    for (const name of names) {
      const all=anchors.filter(o=>o.name===name);
      const o=all[0];
      const sample={frame:frame.frame,speed:frame.speed,...o,name};
      if (all.length!==1 || !o.clip || !Number.isFinite(o.phase) || o.phase<0 || o.phase>=1 ||
          !Number.isFinite(o.rawLiftM) || !Number.isFinite(o.heightM) || !(o.heightM>0) ||
          !Number.isFinite(o.deltaM) || !Number.isFinite(o.floorErrorM) || typeof o.stance!=='boolean') {
        invalid.push({...sample,reason:'missing, duplicate or off-deck foot data'});
        continue;
      }
      clips.add(o.clip);
      if (Object.hasOwn(duty,o.clip)) {
        const side=name.endsWith('r') ? .5 : 0;
        const hind=name.includes('_paw_b') ? (o.clip==='walk' ? .25 : .5) : 0;
        const offset=o.phase-lead?.phase-side-hind;
        if (lead?.clip!==o.clip || !Number.isFinite(offset) || Math.abs(offset-Math.round(offset))>1e-6) {
          invalid.push({...sample,reason:'inconsistent left/right or fore/hind phase'});
          continue;
        }
      }
      const expected=!Object.hasOwn(duty,o.clip) || o.phase<=duty[o.clip];
      if (expected!==o.stance) {
        invalid.push({...sample,reason:'pre-IK stance disagreement'});
        continue;
      }
      if (expected) {
        planted++;
        byFoot[name].stance++;
        stance.push(sample);
      } else {
        byFoot[name].swing++;
        swing.push(sample);
      }
    }
    // A run can have a true flight interval, so require both phases per foot
    // over the complete sample, not at least one planted leg in every frame.
    if (!planted) aerialFrames++;
  }
  const extreme=(list,score)=>list.reduce((best,o)=>!best || score(o)>score(best) ? o : best,null);
  const worst=extreme(stance,o=>Math.abs(o.deltaM));
  const lowest=extreme(swing,o=>-o.deltaM);
  const highest=extreme(swing,o=>o.deltaM);
  return {
    byFoot,clips:[...clips],aerialFrames,invalidSamples:invalid.length,invalid:invalid.slice(0,6),
    stance:{samples:stance.length,maxErrorM:worst ? Math.abs(worst.deltaM) : null,
      failed:stance.filter(o=>Math.abs(o.deltaM)>=contactLimitM).length,worst},
    swing:{samples:swing.length,minClearanceM:lowest?.deltaM ?? null,maxLiftM:highest?.deltaM ?? null,
      penetrations:swing.filter(o=>o.deltaM<0).length,lowest,highest},
  };
}

export function summarizeMotion(label,frames) {
  const start=frames[0], end=frames.at(-1);
  const travelM=start && end ? Math.hypot(end.at[0]-start.at[0],end.at[1]-start.at[1]) : null;
  const riding=label==='mounted' || label==='ride';
  const support=riding ? 'paws' : 'rider';
  const points=frames.flatMap(f=>f[support]?.anchors ?? []);
  const poseDelta=frames.map(f=>f.thigh && start.thigh
    ? 1-Math.abs(f.thigh.reduce((s,n,i)=>s+n*start.thigh[i],0)) : null);
  return {label,frames:frames.length,hero:start?.hero,mount:start?.mount,travelM,
    peakSpeed: maxAbs(frames.map(f=>f.speed)),thighDelta:maxAbs(poseDelta),
    missing:frames.filter(f=>!f.hero || !f.rider || (riding && (!f.mount || !f.paws))).length,
    badMatrices:frames.reduce((n,f)=>n+(f.rider?.badMatrices??0)+(f.paws?.badMatrices??0),0),
    sampledFeet:points.length,groundedFrames:frames.filter(f=>f[support]?.contact && f[support].contactWeight>0).length,
    ...checkSteps(frames,riding),
    maxFloorErrorM:maxAbs(points.map(o=>o.floorErrorM)),
    maxAnchorM:maxAbs(points.map(o=>o.anchorErrorM)),
    samples:frames.map(f=>({frame:f.frame,at:f.at,deck:f.deck,speed:f.speed,feet:f[support]?.anchors,
      seatErrorM:riding ? f.seatErrorM : undefined,rigSeatErrorM:riding ? f.rigSeatErrorM : undefined})),
    maxSeatM:riding ? maxAbs(frames.map(f=>f.seatErrorM)) : null,
    maxRigSeatM:riding ? maxAbs(frames.map(f=>f.rigSeatErrorM)) : null,
    seatDeltaM:riding ? end?.seatDeltaM : undefined};
}

export function evaluateLive(report,models,plan) {
  const issues=[];
  const require=(ok,reason)=>{ if (!ok) issues.push(reason); };
  const below=n=>Number.isFinite(n) && n>=0 && n<contactLimitM;
  require(report.tier==='hd-only' && report.adventure && !report.playtest,'Not a production HD adventure');
  require(report.hardware && /^WebGL 2/.test(report.glVersion),'Unverified hardware WebGL2');
  const clock=report.clock;
  require(clock?.fixed && clock.hour===6 && clock.minute===20 && clock.rafDeltaMs>0 && clock.elapsedMs>0,
    'Local dawn or live animation clock unverified');
  require(!report.errors.length && !report.glErrors.length && !report.probeErrors.length,'Browser, shader, GL or mesh errors');
  require(report.pending===0,'Unresolved visibility queries');
  require(report.manifestLoaded,'Production manifest was not requested');
  const submitted=new Set(report.first.map(o=>o.id));
  const visible=new Set(report.first.filter(o=>o.passed>0).map(o=>o.id));
  const heroes=new Set(report.first.filter(o=>o.role==='hero' && o.passed>0).map(o=>o.id));
  const roles=new Set(report.first.filter(o=>o.passed>0).map(o=>o.role));
  require(!!report.initialHero && heroes.has(report.initialHero),'No visible HD starting hero');
  require(plan.heroes.length>0 && plan.heroes.every(id=>heroes.has(id)),'Not every HD outfit reached the world');
  require(report.changes.length>0 && report.changes.every(change=>change.before!==change.after && heroes.has(change.after)),
    'No verified outfit change');
  require(plan.mount && visible.has(plan.mount) && roles.has('mount'),'Missing HD mount');
  require(report.flight?.gliding && report.flight.visible && !report.flight.contact &&
    report.flight.contactWeight===0,'HD flight pose missing or still grounded');
  require(plan.companions.every(id=>visible.has(id)),'A packed companion was not visible');
  for (const role of ['npc','roaming']) {
    if (models.some(m=>m.kind===role) || plan.trips.some(t=>t.kind===role)) {
      require(roles.has(role),'No visible HD '+role);
    }
  }
  for (const id of submitted) {
    require(report.loaded[id]?.length===2,id+' incomplete LOD requests');
  }
  for (const entry of report.first) {
    require(entry.issues.length===0 && !entry.badMatrices && !entry.pose?.tPose &&
      entry.textures.length===5 && entry.textures.every(t=>t.uploaded && t.mime==='image/webp' && t.width>0 && t.height>0),
      'Invalid first draw '+entry.id+' LOD'+entry.lod);
  }
  for (const label of ['idle','walk','mounted','ride','dismounted','changed']) {
    const m=report.motion.find(m=>m.label===label);
    if (!m?.stance || !m.swing || !m.byFoot) { issues.push('Missing '+label+' stance/swing evidence'); continue; }
    require(m.frames>=6 && !m.missing && !m.badMatrices,label+' incomplete rig samples');
    const riding=label==='mounted'||label==='ride';
    const moving=label==='walk'||label==='ride';
    require(m.sampledFeet===m.frames*(riding ? 4 : 2) && below(m.maxAnchorM),label+' missing or detached foot anchors');
    require(!m.invalidSamples && m.stance.samples+m.swing.samples===m.sampledFeet,
      label+' missing or inconsistent pre-IK evidence');
    require(m.groundedFrames===m.frames && below(m.maxFloorErrorM),label+' missing deck contact or wrong sampled floor');
    require(m.stance.samples>0 && m.stance.failed===0 && below(m.stance.maxErrorM),
      label+' stance error >=1 mm or missing stance');
    require(m.swing.penetrations===0 && (!m.swing.samples ||
      (Number.isFinite(m.swing.minClearanceM) && m.swing.minClearanceM>=0)),label+' swing penetrated deck');
    for (const [name,count] of Object.entries(m.byFoot)) {
      require(count.stance>0 && (moving ? count.swing>0 : count.swing===0),label+' '+name+' missing phase or lifted at rest');
    }
    if (riding) require(below(m.maxSeatM) && below(m.maxRigSeatM),label+' saddle error >=1 mm or missing sockets');
    if (moving) {
      require(m.travelM>.1 && m.peakSpeed>.1,label+' no movement');
      require(m.clips.some(c=>['walk','run','sprint'].includes(c)) && m.swing.maxLiftM>0,label+' no gait or swing clearance');
      if (label==='walk') require(m.thighDelta>1e-8,'Walking pose did not change');
    }
  }
  const coverage={declared:models.length,submitted:submitted.size,visible:visible.size,roles:[...roles],
    firstDraws:report.first.length,firstHumanoids:report.first.filter(e=>e.pose).length,
    visibleLods:[...new Set(report.first.filter(e=>e.passed>0).map(e=>e.lod))],
    unobserved:models.filter(m=>!visible.has(m.id)).map(({id,kind})=>({id,kind})),
    fullPack:models.length>0 && models.every(m=>visible.has(m.id))};
  for (const m of coverage.unobserved) issues.push(m.kind+' '+m.id+' not visible in the world');
  return {pass:issues.length===0,issues,coverage};
}
