// These two functions are also passed directly to page.evaluate. Only aggregate
// values leave the page. The raw, pre-display RGBA16F data stays in the tab.
export function hdrDistribution(raw) {
  if (!raw) {
    const {renderer, rt} = window.__numeric.view;
    if (rt.texture.type !== 1016 || !rt.depthTexture) throw Error('Expected the main HDR target');
    raw = new Uint16Array(rt.width * rt.height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, raw);
  }
  if (!(raw instanceof Uint16Array) || !raw.length || raw.length % 4) throw Error('Invalid RGBA16F data');
  const half = new Float32Array(65536);
  for (let i = 0; i < 32768; i++) {
    const e = i >> 10, m = i & 1023;
    half[i] = e === 31 ? NaN : e ? (1024 + m) * 2 ** (e - 25) : m * 2 ** -24;
    half[i + 32768] = -half[i];
  }
  // Log2 exposure bins from -24 to +16 stops. Chroma is max(R,G,B)-min(R,G,B)
  // in linear light. Also report saturation to distinguish hue from exposure.
  const luma = new Uint32Array(1282), chroma = new Uint32Array(1282);
  const bin = v => v > 0 ? Math.floor((Math.log2(v) + 24) * 32) + 1 : 0;
  let invalid = 0, negative = 0, lit = 0, aboveOne = 0, colorful = 0;
  let ySum = 0, y2 = 0, cSum = 0, satSum = 0, peak = 0;
  for (let i = 0; i < raw.length; i += 4) {
    const r = half[raw[i]], g = half[raw[i+1]], b = half[raw[i+2]];
    if (!Number.isFinite(r + g + b + half[raw[i+3]])) { invalid++; continue; }
    const high = Math.max(r,g,b), low = Math.min(r,g,b);
    const y = Math.max(0, .2126*r + .7152*g + .0722*b);
    const c = high - low;
    if (low < 0) negative++;
    if (high > 1) aboveOne++;
    if (y > .0001) {
      lit++;
      const sat = Math.min(1,c/high);
      if (sat > .05) colorful++;
      satSum += sat;
    }
    peak = Math.max(peak,high);
    ySum += y;
    y2 += y*y;
    cSum += c;
    luma[Math.max(0, Math.min(1281,bin(y)))]++;
    chroma[Math.min(1281,bin(c))]++;
  }
  const pixels = raw.length / 4, n = pixels - invalid;
  const quantiles = bins => [.01,.05,.50,.95,.99].map(p => {
    let sum = 0;
    for (let i = 0; i < bins.length; i++) {
      sum += bins[i];
      if (sum >= Math.ceil(p*n)) return i ? 2 ** ((i-1)/32 - 24) : 0;
    }
    return 0;
  });
  const mean = n ? ySum / n : 0;
  return {pixels, invalid, negative, lit, aboveOne, colorful, peak,
    luma:quantiles(luma), chroma:quantiles(chroma),
    meanLuma:mean, stdLuma:n ? Math.sqrt(Math.max(0,y2/n - mean*mean)) : 0,
    meanChroma:n ? cSum/n : 0, meanSaturation:lit ? satSum/lit : 0};
}

export function inspectActor(view) {
  const {scene, camera, perf} = view ?? {...window.__numeric.view, perf:window.__worldPerf};
  const actor = scene.getObjectByName('player-adventurer');
  const world = scene.getObjectByName('macro-continent');
  const terrain = world?.children.find(o => o.geometry?.attributes.aCoast &&
    o.geometry.parameters?.widthSegments > 1 && o.geometry.parameters.heightSegments > 1);
  if (!actor || !terrain) throw Error('Missing player or displaced continent grid');
  // Use the rendered, non-uniform grid independently of the collision sampler.
  // Sectors share vertex buffers, but their indices have been reordered.
  const attr = terrain.geometry.attributes.position;
  const {widthSegments:w, heightSegments:h} = terrain.geometry.parameters;
  const stride = w + 1;
  const sample = (x,z) => {
    function interval(value, last, at) {
      if (value < at(0) || value > at(last)) throw Error('Player outside terrain grid');
      let i = 0;
      while (last-i > 1) {
        const mid = (i+last) >> 1;
        if (at(mid) <= value) i = mid;
        else last = mid;
      }
      return i;
    }
    const idx = interval(x,w,i=>attr.getX(i)) + stride*interval(z,h,j=>attr.getZ(stride*j));
    const u = (x-attr.getX(idx)) / (attr.getX(idx+1)-attr.getX(idx));
    const v = (z-attr.getZ(idx)) / (attr.getZ(idx+stride)-attr.getZ(idx));
    const e = attr.getY(idx+1), s = attr.getY(idx+stride);
    return u+v <= 1 ? e*u+s*v+attr.getY(idx)*(1-u-v)
      : e*(1-v)+s*(1-u)+attr.getY(idx+stride+1)*(u+v-1);
  };
  const point = o => o.matrixWorld.elements.slice(12,15);
  const [x,y,z] = point(actor);
  const ground = sample(x,z);
  // The controller reports analytic terrain. The visible rig uses rendered
  // triangles instead, except on explicitly elevated decks and town floors.
  // A standing actor can be supported by a curb above the boards. Only
  // inspect the stationary dawn batches: ships use the same deck material.
  const paving = scene.getObjectByName('camp-sector-start')?.children.filter(o=>o.name==='camp-walkway') ?? [];
  const dawn = scene.getObjectByName('landmarks-dawn');
  const quay = dawn?.visible ? dawn.children.filter(o=>o.isMesh && o.visible &&
    (o.name==='landmark-harborDeck' || o.name==='landmark-harborCurb' ||
     o.name==='landmark-timber')) : []; // compact builds batch the curb with timber
  // Rain bridge planks are merged, but the caps are instances of the
  // masonry unit cube. Their world matrices determine both ends of the span.
  const mirror = scene.getObjectByName('landmarks-mirror');
  const bridge = mirror?.visible ? mirror.children.filter(o=>o.visible &&
    (o.name==='landmark-mossyTimber' || (o.isInstancedMesh && o.geometry.attributes.aLook))) : [];
  const streets = ['归帆集','云冠王城'].flatMap(name =>
    scene.getObjectByName(name)?.children.filter(o=>o.visible && o.isMesh && !o.isInstancedMesh) ?? []);
  function* surfaces(meshes,px,pz) {
    const world = camera.matrixWorld.clone();
    for (const mesh of meshes) {
      const {boundingBox:box,boundingSphere:sphere} = mesh.geometry;
      const count = mesh.isInstancedMesh ? mesh.count : 1;
      for (let i=0; i<count; i++) {
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i,world);
          world.premultiply(mesh.matrixWorld);
        } else world.copy(mesh.matrixWorld);
        if (sphere) {
          const e = world.elements, c = sphere.center;
          const dx = px-(e[0]*c.x+e[4]*c.y+e[8]*c.z+e[12]);
          const dz = pz-(e[2]*c.x+e[6]*c.y+e[10]*c.z+e[14]);
          if (dx*dx+dz*dz > (sphere.radius*world.getMaxScaleOnAxis())**2) continue;
        }
        const bounds = box?.clone().applyMatrix4(world);
        if (bounds && (px<bounds.min.x || px>bounds.max.x || pz<bounds.min.z || pz>bounds.max.z)) continue;
        yield {mesh,world,instance:mesh.isInstancedMesh ? i : undefined};
      }
    }
  }
  function upperFace(meshes,px,pz) {
    const a = camera.position.clone(), b = a.clone(), c = a.clone();
    let hit = null;
    for (const {mesh,world,instance} of surfaces(meshes,px,pz)) {
      const {index,attributes:{position}} = mesh.geometry;
      const vertex = (v,i) => v.fromBufferAttribute(position,index ? index.getX(i) : i).applyMatrix4(world);
      for (let i=0; i < (index?.count ?? position.count); i+=3) {
        vertex(a,i); vertex(b,i+1); vertex(c,i+2);
        const ux=b.x-a.x, uz=b.z-a.z, vx=c.x-a.x, vz=c.z-a.z;
        const det = ux*vz-uz*vx;
        // The world-space cross product has Y = -det. A reversed underside
        // or a vertical face cannot support the traveller on a timber span.
        if (Math.abs(det)<1e-10 || (meshes!==paving && det>0)) continue;
        const dx=px-a.x, dz=pz-a.z;
        const u=(dx*vz-dz*vx)/det, v=(ux*dz-uz*dx)/det;
        if (u < -1e-8 || v < -1e-8 || u+v > 1+1e-8) continue;
        const uy=b.y-a.y, vy=c.y-a.y, y=a.y+uy*u+vy*v;
        // District batches include roofs and raised decorative inlays above
        // the walking course. Use the controller plane to identify that course.
        if (meshes===streets && Math.abs(y-perf.y)>1e-4) continue;
        if (!Number.isFinite(y) || (hit && y<=hit.y)) continue;
        const nx=uy*vz-uz*vy, nz=ux*vy-uy*vx, scale=Math.hypot(nx,det,nz);
        hit={mesh:mesh.name,instance,triangle:i/3,y,normal:[nx/scale,-det/scale,nz/scale]};
      }
    }
    return hit;
  }
  function supportAt(px,pz) {
    const terrainY = sample(px,pz);
    for (const [meshes,support] of [[paving,'paving'],[quay,'harbor-deck'],
      [bridge,'bridge-deck'],[streets,'controller-floor']]) {
      const face = upperFace(meshes,px,pz);
      // A buried foundation can extend beyond the cap. Only exposed stone
      // or planks support a foot. A second foot can stand on the approach.
      if (face && (meshes!==bridge || face.y >= terrainY)) return {support,y:face.y,face};
    }
    return {support:'terrain',y:terrainY};
  }
  const {support,y:base,face:deck} = supportAt(x,z);
  const feet = [], joints = new Map(), skins = new Set();
  let matrices = 0, badMatrices = 0, boneCount = 0, meshes = 0;
  const check = matrix => {
    matrices++;
    const det = matrix?.determinant();
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12 ||
        !matrix.elements.every(Number.isFinite)) badMatrices++;
  };
  function visit(o) {
    if (o.name) joints.set(o.name,o);
    if (o.isMesh && camera.layers.test(o.layers)) meshes++;
    if (o.isBone) check(o.matrixWorld);
    if (!o.isSkinnedMesh || skins.has(o.skeleton)) return;
    const skeleton = o.skeleton;
    skins.add(skeleton);
    const matrix = o.matrixWorld.clone();
    skeleton.bones.forEach((bone,i) => {
      boneCount++;
      check(bone.matrixWorld);
      check(skeleton.boneInverses[i]);
      if (skeleton.boneMatrices?.length >= 16*(i+1)) check(matrix.fromArray(skeleton.boneMatrices,16*i));
      else badMatrices++;
    });
  }
  for (const part of actor.children) {
    if (part.name === 'model-companion' || part.name === 'foundation-companion') continue;
    if (part.name === 'adventurer_asset' || part.getObjectByName('hips')) part.traverseVisible(visit);
  }
  for (const name of ['hips','chest','head','ankle_l','ankle_r']) {
    const joint = joints.get(name);
    if (joint) check(joint.matrixWorld);
  }
  for (const side of ['l','r']) {
    const sole = joints.get('socket_sole_' + side);
    const joint = sole ?? joints.get('ankle_' + side);
    if (!joint) continue;
    // The OSS rig's ankle pivot is 0.10 m above the contact plane.
    // Report terrain under each foot separately from root-plane error, since
    // the displaced grid lies below raised walkable decks and bridges.
    const [fx,fy,fz] = point(joint);
    const soleY = fy - (sole ? 0 : .10);
    const {support:footSupport,y:local,face:contact} = supportAt(fx,fz);
    let lowest = Infinity;
    if (!sole) for (const pad of joint.children) {
      if (!pad.isMesh || !pad.visible) continue;
      const attr = pad.geometry.attributes.position, v = camera.position.clone();
      for (let i=0; i<attr.count; i++) {
        v.fromBufferAttribute(attr,i).applyMatrix4(pad.matrixWorld);
        lowest = Math.min(lowest,v.y);
      }
    }
    feet.push({joint:joint.name, position:[fx,soleY,fz], rootDeltaM:soleY-y,
      support:footSupport, ...(contact ? {supportFace:contact} : {}),
      terrainDeltaM:soleY-sample(fx,fz), supportDeltaM:local===null ? null : soleY-local,
      meshMinDeltaM:Number.isFinite(lowest) && local!==null ? lowest-local : null});
  }
  return {position:[x,y,z], control:[perf.x,perf.y,perf.z], immersion:perf.immersion,
    ...(deck ? {supportFace:deck} : {}),
    support, supportY:base, controllerDeltaM:y-perf.y,
    rootErrorM:base===null ? null : Math.hypot(x-perf.x,y-base,z-perf.z), terrainDeltaM:y-ground, feet,
    boneCount, skeletons:skins.size, meshes, matrices, badMatrices};
}

export const routes = [
  {name:'camp',weather:'clear',coords:[-22.35,40.5,0]},
  {name:'harbor',weather:'sunset',coords:[-85,15,0],reflection:0},
  {name:'market',weather:'clear',coords:[-331,124,0]},
  {name:'castle',weather:'clear',coords:[747,-61,0]},
  {name:'flight',weather:'clear',coords:[-53,227,0,.12,8]},
  {name:'rain-bridge',weather:'rain',coords:[154.5,78,-Math.PI/2,.11,10],reflection:1},
  {name:'lake',weather:'clear',coords:[224,-41.5,-.19,.11,10],reflection:2},
  // A standable patch facing away from the water. The original marker at
  // (224,-12) is inside an exclusion and resolves 10.5 m from its target.
  {name:'away',weather:'clear',coords:[229.25,-21.09326674,Math.PI,.11,10],reflection:-1},
];

// Conservative sanity limits for a varied, nonblank outdoor frame. The
// project contract's strict 1 mm limit applies to both contact and placement.
export const limits = {
  maxContactM:.001, minLitFraction:.5, minColorfulFraction:.05, minLumaSpread:.002,
  minChroma95:.002, maxMirrorErrorM:.0001, frames:8,
};

export function summarizeCosts(rows) {
  const mean = fn => rows.reduce((sum,row) => sum + fn(row),0) / rows.length;
  const data = {frames:rows.length,calls:mean(f=>f.calls),triangles:mean(f=>f.triangles),
    earlyDepthCalls:mean(f=>f.depthCalls),batchedCalls:mean(f=>f.batchedCalls)};
  for (const name of ['near','far','water']) {
    const targets = rows.map(f=>f[name]);
    const full = targets.reduce((sum,c)=>sum+c.fullPixels,0);
    data[name] = {updatedFrames:targets.filter(c=>c.fullPixels>0).length,
      calls:mean(f=>f[name].calls),triangles:mean(f=>f[name].triangles),
      submitMs:mean(f=>f[name].submitMs),
      gpuMs:targets.every(c=>Number.isFinite(c.gpuMs)) ? mean(f=>f[name].gpuMs) : null,
      coveredFraction:full ? targets.reduce((sum,c)=>sum+c.pixels,0)/full : null};
  }
  return data;
}

// Preserve the OSS ankle-to-root test. HD sockets are planted separately:
// the toe on the bank and the toe on the bridge have distinct supporting faces.
export function validFootContact(foot) {
  const socket = foot.joint.startsWith('socket_sole_');
  const error = socket ? foot.supportDeltaM : foot.rootDeltaM;
  return Number.isFinite(error) && Math.abs(error)<limits.maxContactM;
}

export function evaluateNumeric(report) {
  const issues = [];
  const test = (ok,reason) => { if (!ok) issues.push(reason); };
  test(report.errors.length === 0 && report.glErrors.length === 0,'Browser or WebGL errors');
  test(report.hardware && /^WebGL 2/.test(report.glVersion),'Unverified WebGL2 hardware');
  test(!report.playtest && ['oss','hd-only'].includes(report.assetTier),'Expected production asset tier');
  test(report.coarse === (report.mode === 'touch'),'Input profile mismatch');
  test(report.routes.length === routes.length,'Incomplete route set');
  let waterVisible = 0, nearUpdates = 0, farUpdates = 0;
  for (const {name,coords,weather,reflection} of routes) {
    const route = report.routes.find(v => v.name === name);
    if (!route) { issues.push(name+' missing'); continue; }
    const check = (ok,msg) => test(ok,name+' '+msg);
    const {hdr,actor,visibility,buffer,cascades,rows} = route;
    check(route.coords?.length === coords.length && coords.every((v,i) => v === route.coords[i]), 'different waypoint revision');
    check(buffer.every((n,i)=>n>=report.buffer[i]),'drawing buffer or MSAA reduced');
    check(route.weather === weather,'weather mismatch');
    check(Math.hypot(route.placed[0]-coords[0],route.placed[2]-coords[1]) < 6,'missed waypoint');
    check(hdr.pixels === buffer[0]*buffer[1] && hdr.invalid === 0,'invalid HDR samples');
    check(hdr.lit > hdr.pixels*limits.minLitFraction && hdr.luma[3]-hdr.luma[1] > limits.minLumaSpread,
      'dark or uniform HDR luminance');
    check(hdr.colorful > hdr.pixels*limits.minColorfulFraction && hdr.chroma[3] > limits.minChroma95,
      'insufficient HDR color variation');
    check(visibility.player?.passed > 0,'player failed ANY_SAMPLES_PASSED');
    if (name === 'camp' || name === 'away') check(visibility.terrain?.passed > 0,'terrain fully occluded');
    if (reflection >= 0 && visibility.water?.passed > 0) waterVisible++;
    check(actor.meshes > 0 && actor.matrices >= 5 && !actor.badMatrices,'missing or invalid rig matrices');
    if (report.assetTier === 'hd-only') {
      // hdContract's humanoid minimum is 16 bones with both sole sockets.
      check(actor.skeletons>0 && actor.boneCount>=16 && actor.feet.length===2 &&
        actor.feet.every(f=>f.joint.startsWith('socket_sole_')),'missing HD player skeleton or sole sockets');
    }
    if (name === 'flight') check(route.gliding,'flight did not persist');
    else {
      check(Number.isFinite(actor.rootErrorM) && actor.rootErrorM < limits.maxContactM,'actor/support disagreement');
      check(actor.feet.length === 2,'missing feet');
      if (name === 'camp') {
        check(actor.immersion === 0 && actor.support === 'paving','missing camp paving contact');
      }
      if (name === 'harbor') {
        check(actor.immersion === 0 && actor.support === 'harbor-deck' &&
          actor.supportFace?.normal[1]>0,'missing upward harbor support');
      }
      for (const foot of actor.feet) {
        if (actor.immersion === 0) check(validFootContact(foot),foot.joint+' contact');
        if (name === 'harbor') {
          check(foot.supportFace?.normal[1]>0 && Number.isFinite(foot.supportDeltaM) &&
            Math.abs(foot.supportDeltaM)<limits.maxContactM,foot.joint+' harbor support');
        }
      }
    }
    check(cascades.near.span < cascades.far.span && [cascades.near,cascades.far].every(
      c => c.enabled && c.matrixValid && c.span > 0 && c.width > 0 && c.width === c.height),
      'missing or invalid CSM maps');
    check(rows.length === limits.frames && rows.every(f=>f.calls>0 && f.triangles>0),'incomplete frame costs');
    check(rows.every(f=>['near','far','water'].every(key => {
      const p = f[key];
      return p.pixels >= 0 && p.pixels <= p.fullPixels && p.calls >= 0 && p.triangles >= 0 &&
        Number.isFinite(p.submitMs) && (p.gpuMs === null || (Number.isFinite(p.gpuMs) && p.gpuMs >= 0));
    })),'invalid pass cost');
    nearUpdates += route.entry.near.calls + rows.reduce((sum,r)=>sum+r.near.calls,0);
    farUpdates += route.entry.far.calls + rows.reduce((sum,r)=>sum+r.far.calls,0);
    if (reflection === -1) check(rows.every(({water:w}) => !w.renders && !w.calls &&
      !w.fullPixels && w.weights.every(v=>v===0)),'reflection drawn facing away');
    else if (reflection >= 0) check(rows.every(({water:w}) => w.renders === 1 && w.calls > 0 &&
      w.pixels > 0 && w.eyeErrorM < limits.maxMirrorErrorM && w.weights[reflection] > 0),'mirror missing or misaligned');
  }
  test(waterVisible>0,'No water fragments passed a depth test');
  test(nearUpdates>0 && farUpdates>0,'No CSM draw observed for one or both cascades');
  return {pass:!issues.length,issues};
}
