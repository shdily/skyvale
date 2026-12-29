import { readFile } from 'node:fs/promises';
import {LinearMipmapLinearFilter,NoColorSpace,RGBAFormat,SRGBColorSpace,UnsignedByteType,
  RGBA_ASTC_4x4_Format,RGBA_BPTC_Format,RGBA_S3TC_DXT1_Format,RGBA_S3TC_DXT5_Format,
  RGB_ETC1_Format,RGB_ETC2_Format,RGBA_ETC2_EAC_Format,RGB_PVRTC_4BPPV1_Format,
  RGBA_PVRTC_4BPPV1_Format} from 'three';

// A fresh Lv.1 journey at clear dawn. The natural pool rebalance supersedes
// replay 3118. field-frequencies.mjs checks the actual shore flag, roll and
// actor at each address on both terrain tiers. The suffix is a habitat clue.
// Each sweep gets untouched spots so returning after 52 s cannot reroll one.
export const fieldReplay={seed:24529,weather:'clear',clock:'dawn'};
const fieldRoutes=new Map([
  ['dew-snail',['lotus-bay:lily-sprite','silk-pagoda:mist-fox']],
  ['mist-fox',['white-comb:pebble-dumpling','snow-lanterns:mist-fox']],
  ['chime-bud',['glow-cap:prism-butterfly','violet-shelf:prism-butterfly']],
  ['fluff-sparrow',['red-sails:sand-crab','cloud-dial:moss-golem']],
  ['mist-butterfly',['polar-orbit:glint-mouse','ice-arch:cloud-fox']],
]);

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
    if (s) {
      const cos=Math.cos(s.yaw), sin=Math.sin(s.yaw);
      const spotId=site+':'+id;
      spots.set(spotId,{spotId,x:s.x+across*cos+along*sin,z:s.z+along*cos-across*sin,yaw:s.yaw});
    }
  }
  const plan={heroes:[],mount:null,companions:[],trips:[],unmapped:[]};
  for (const {id,kind} of models) {
    const npc=residents.find(n=>n.id===id), foe=foes.find(n=>n.id===id);
    if (kind==='traveller') plan.heroes.push(id);
    else if (pets[id]?.shape==='foundation') plan.mount=id;
    else if (Object.hasOwn(pets,id)) plan.companions.push(id);
    else if (npc) plan.trips.push({id,kind:'npc',x:npc.position[0],z:npc.position[2],yaw:0});
    else if (fieldRoutes.has(id)) {
      const [first,detail]=fieldRoutes.get(id).map(key=>spots.get(key));
      if (!first || !detail || first===detail) plan.unmapped.push(id);
      else plan.trips.push({id,kind:'roaming',...first,detail});
    }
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

// Match the LDR outputs of three r170 KTX2Loader to the WebGL2 storage
// chosen by WebGLUtils. A Basis fallback has RGBAFormat and explicit mips,
// unlike a WebP bitmap with mip generation on the GPU.
const formats=new Map([
  // Three format -> [name, linear internal format, sRGB internal format, bytes per 4x4 block]
  [RGBA_ASTC_4x4_Format,['ASTC-4x4',0x93b0,0x93d0,16]],
  [RGBA_BPTC_Format,['BC7',0x8e8c,0x8e8d,16]],
  [RGBA_S3TC_DXT1_Format,['BC1',0x83f1,0x8c4d,8]],
  [RGBA_S3TC_DXT5_Format,['BC3',0x83f3,0x8c4f,16]],
  [RGB_ETC1_Format,['ETC1-in-ETC2',0x9274,0x9275,8]],
  [RGB_ETC2_Format,['ETC2-RGB',0x9274,0x9275,8]],
  [RGBA_ETC2_EAC_Format,['ETC2-RGBA',0x9278,0x9279,16]],
  [RGB_PVRTC_4BPPV1_Format,['PVRTC-RGB',0x8c00,0x8c00,8]],
  [RGBA_PVRTC_4BPPV1_Format,['PVRTC-RGBA',0x8c02,0x8c02,8]],
  [RGBAFormat,['RGBA8',0x8058,0x8c43,0]],
]);
const slots=['map','normalMap','roughnessMap','metalnessMap','aoMap'];
const positive=n=>Number.isSafeInteger(n) && n>0;
export function textureIssues(textures) {
  if (textures?.length!==slots.length) return ['missing PBR maps'];
  const issues=[];
  for (const key of slots) {
    const t=textures.find(t=>t?.key===key);
    const gpu=t?.transfer,fmt=formats.get(t?.format);
    const srgb=key==='map',ktx=t?.mime==='image/ktx2';
    const check=(ok,why)=>{if (!ok) issues.push(key+' '+why);};
    if (!t || !gpu || !fmt || !positive(t.width) || !positive(t.height)) {
      check(false,'missing upload, invalid dimensions or unknown GPU format');
      continue;
    }
    const [name,linear,gamma,bytes]=fmt;
    const levels=1+Math.floor(Math.log2(Math.max(t.width,t.height)));
    check(t.mapped && t.uploaded && Number.isSafeInteger(t.source) && t.source>=0 &&
      positive(gpu.handle),'unbound source or shader uniform');
    check(t.colorSpace===(srgb?SRGBColorSpace:NoColorSpace) && t.type===UnsignedByteType &&
      t.minFilter===LinearMipmapLinearFilter,'color space, texel type or mip filter');
    check(gpu.internal===(srgb?gamma:linear) && gpu.width===t.width && gpu.height===t.height &&
      gpu.levels===levels,'wrong storage layout');
    if (ktx) {
      check(t.extension==='KHR_texture_basisu' && t.compressed && t.generate===false &&
        gpu.generated===false && t.mipCount===levels,'invalid Basis mip chain');
    } else {
      check(t.mime==='image/webp' && t.extension==='EXT_texture_webp' && !t.compressed &&
        t.format===RGBAFormat && t.mipCount===0 && t.generate && gpu.generated,'invalid WebP upload');
    }
    const count=ktx?levels:1;
    if (gpu.mips?.length!==count) {check(false,'missing transferred levels');continue;}
    for (let i=0;i<count;i++) {
      const m=gpu.mips[i],w=Math.max(1,Math.floor(t.width/2**i)),h=Math.max(1,Math.floor(t.height/2**i));
      // PVRTC1 encodes at least a 2x2 footprint of blocks even for the tail.
      const min=name.startsWith('PVRTC')?2:1;
      const size=bytes ? Math.max(min,Math.ceil(w/4))*Math.max(min,Math.ceil(h/4))*bytes : w*h*4;
      check(m?.matched && m.index===i && m.width===w && m.height===h &&
        m.block===!!bytes && m.format===(bytes?gpu.internal:0x1908) &&
        m.type===(bytes?null:0x1401) && m.bytes===(ktx?size:null),'invalid mip '+i);
    }
  }
  // The two LODs each have an independent material. Within one material
  // occlusion, roughness and metallic sample R/G/B of the same ORM texture.
  for (const pick of [t=>t?.source,t=>t?.transfer?.handle]) {
    const [color,normal,rough,metal,ao]=slots.map(key=>pick(textures.find(t=>t?.key===key)));
    if (new Set([color,normal,rough]).size!==3 || rough!==metal || metal!==ao)
      issues.push('invalid base, normal or packed ORM binding');
  }
  return issues;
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
  for (const {id,spotId} of plan.trips.filter(t=>t.kind==='roaming')) {
    const trip=report.trips.find(t=>t.id===id && t.spotId===spotId);
    require(trip?.visible && report.first.some(r=>r.id===id && r.role==='roaming' &&
      r.spotId===spotId && r.lastPassed>trip.start),id+' missing fresh field sighting');
  }
  for (const role of ['npc','roaming']) {
    if (models.some(m=>m.kind===role) || plan.trips.some(t=>t.kind===role)) {
      require(roles.has(role),'No visible HD '+role);
    }
  }
  for (const id of submitted) {
    require(report.loaded[id]?.length===2,id+' incomplete LOD requests');
  }
  const uploads=new Set(),textureFormats={};
  for (const entry of report.first) {
    const reasons=textureIssues(entry.textures);
    require(entry.issues.length===0 && !entry.badMatrices && !entry.pose?.tPose && !reasons.length,
      'Invalid first draw '+entry.id+' LOD'+entry.lod+' '+[...entry.issues,...reasons].join(', '));
    for(const t of entry.textures??[]) {
      const handle=t?.transfer?.handle;
      if (!handle || uploads.has(handle)) continue;
      uploads.add(handle);
      const name=t.mime+' → '+(formats.get(t.format)?.[0]??'unknown');
      textureFormats[name]=(textureFormats[name]??0)+1;
    }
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
    distinctTextureUploads:uploads.size,textureFormats,
    firstDraws:report.first.length,firstHumanoids:report.first.filter(e=>e.pose).length,
    visibleLods:[...new Set(report.first.filter(e=>e.passed>0).map(e=>e.lod))],
    unobserved:models.filter(m=>!visible.has(m.id)).map(({id,kind})=>({id,kind})),
    fullPack:models.length>0 && models.every(m=>visible.has(m.id))};
  for (const m of coverage.unobserved) issues.push(m.kind+' '+m.id+' not visible in the world');
  return {pass:issues.length===0,issues,coverage};
}
