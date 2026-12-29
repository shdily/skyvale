// Optional sweep for hd-live.mjs. Use the production controls, LOD scheduler
// and main-camera depth queries. No actor, mesh or renderer state is forced.
import { textureIssues } from './hd-live-checks.mjs';

export function detailView(center,height,lod,attempt=0) {
  const t=Math.max(13,15*height);
  const distance=lod===1 ? 1.16*t : Math.min(.71*t,Math.max(3,4*height));
  // Change both bearing and elevation when a roof or foliage occludes an actor.
  const yaw=.48+attempt*2.4, pitch=[.63,1.12,.32][attempt];
  const radius=distance*Math.cos(pitch);
  return {eye:[center[0]+radius*Math.sin(yaw),center[1]+distance*Math.sin(pitch),
    center[2]+radius*Math.cos(yaw)],center,distance};
}

export function roamingApproach({x,z,yaw},height,lod,attempt=0) {
  // RoamingPets passes the horizontal player-to-spawn distance explicitly.
  // Aim the player toward the spot as in the normal field visit.
  const d=lod===1 ? 1.16*Math.max(13,15*height) : 4.2;
  const bearing=yaw+attempt*2.4;
  return [x+d*Math.sin(bearing),z+d*Math.cos(bearing),bearing];
}

export function checkDetails(first,models,attempts) {
  const issues=[],counts=[0,0];
  const expected=new Set(models.flatMap(m=>[m.id+'|0',m.id+'|1']));
  const verified=new Set();
  for (const {id,lod,start,hit,draw,role,spotId} of attempts) {
    const key=id+'|'+lod,record=first[draw];
    if (!expected.has(key) || !record || record.id!==id || record.lod!==lod ||
        (role && record.role!==role) || (spotId && record.spotId!==spotId) ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(hit) || hit<=start ||
        !(record.queries>0 && record.passed>0 && record.lastFullPassed>=hit && record.lastFrame>=hit) ||
        !record.draws || record.badMatrices || record.pose?.tPose || record.issues?.length ||
        textureIssues(record.textures).length) {
      issues.push('Invalid settled draw '+key);
    } else if (!verified.has(key)) {
      verified.add(key);
      counts[lod]++;
    }
  }
  for (const key of expected) if (!verified.has(key)) issues.push('Missing settled draw '+key);
  return {pass:expected.size>0 && !issues.length,expected:expected.size,
    visible:verified.size,near:counts[0],far:counts[1],issues};
}

// A hidden habitat and the current follower can own two roots with the same
// HD name. The game's follower selector measures the actual equipped group.
// Its first call can return null while the mesh is loading. Re-selecting the
// same stage keeps its current rig. Bounds are for framing only.
async function companionCenter(page,id) {
  const bounds=await page.waitForFunction(id=>{
    const center=window.__worldShowPet(id);
    return Array.isArray(center) && center.length===3 && center.every(Number.isFinite) ? center : false;
  },id,{timeout:5000,polling:200});
  try { return await bounds.jsonValue(); }
  finally { await bounds.dispose(); }
}

export async function sweepDetails({page,models,plan,phaseAt,nextFrames,pier,wardrobe,visit,exercise,attempts}) {
  const modelById=new Map(models.map(m=>[m.id,m]));
  let serial=0;
  async function aim(id,trip,lod,attempt) {
    const model=modelById.get(id);
    if (trip?.kind==='roaming') {
      const position=roamingApproach(trip,model.heightM,lod,attempt);
      await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw,.12,6),position);
      await nextFrames(4);
    }
    const spotId=trip?.spotId;
    const role=spotId ? 'roaming' : plan.companions.includes(id) ? 'companion' : id===plan.mount ? 'mount' : undefined;
    let target;
    if (role==='companion') {
      target={height:model.heightM,center:await companionCenter(page,id)};
    } else {
      await page.waitForFunction(({id,spotId})=>window.__hdLive.locate(id,spotId).active,{id,spotId},{timeout:5000});
      target=await page.evaluate(({id,spotId})=>window.__hdLive.locate(id,spotId),{id,spotId});
    }
    if (!(target.height>0 && target.center?.every(Number.isFinite))) throw Error('Missing world bounds');
    const view=detailView(target.center,target.height,lod,attempt);
    await page.evaluate(({eye,center})=>window.__worldFrameCamera(eye,center),view);
    // The player animation clock remains live. A new probe phase makes the
    // draw issue a fresh occlusion query even when it passed in a prior phase.
    await nextFrames(3);
    await page.waitForTimeout(250);
    const start=await phaseAt('settled-'+(++serial)+'-'+lod);
    const hit=await page.waitForFunction(({id,lod,start,role,spotId})=>{
      const {first}=window.__hdLive;
      const draw=first.findIndex(r=>r.id===id && r.lod===lod &&
        (!role || r.role===role) && (!spotId || r.spotId===spotId) && r.lastFullPassed>start);
      return draw<0 ? false : {draw,hit:first[draw].lastFullPassed};
    },{id,lod,start,role,spotId},{timeout:3000});
    try {
      attempts.push({id,lod,start,attempt,role,spotId,distance:view.distance,...await hit.jsonValue()});
    } finally { await hit.dispose(); }
  }
  async function pair(id,trip) {
    for (const lod of [0,1]) {
      await exercise('detail-'+serial+'-'+lod,async()=>{
        for (let n=0;n<3;n++) {
          try { await aim(id,trip,lod,n); return; }
          catch (error) {
            if (n===2 || error.name!=='TimeoutError') throw error;
          }
        }
      });
    }
  }
  await page.evaluate(()=>{window.__hdLive.requireFull=true;});
  try {
    await pier();
    await exercise('detail-wardrobe',()=>wardrobe(async id=>{
      await pair(id);
      // flyTo suspends follow mode. Restore the same safe pier before UI actions.
      await pier();
    }));
    for (const id of [plan.mount,...plan.companions].filter(Boolean)) {
      await exercise('detail-companion',async()=>{
        await page.evaluate(id=>{window.__worldShowPet(id);},id);
        await nextFrames(3);
        await pair(id);
      });
    }
    for (const entry of plan.trips) {
      const trip=entry.detail ? {...entry,...entry.detail} : entry;
      await exercise('detail-'+trip.kind,async()=>{
        await visit(trip,false);
        await pair(trip.id,trip);
      });
    }
  } finally {
    await page.evaluate(()=>{window.__hdLive.requireFull=false;});
  }
}
