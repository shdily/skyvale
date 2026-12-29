// CPU only. Run from web with node --single-threaded scripts/qa/secret-celebration.mjs.
// --sites <path> points to the production table when checking isolated worktrees.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const world = new URL('../../src/world/',import.meta.url);
const file = new URL('render/SecretCelebration.ts',world).href;
const arg = process.argv.indexOf('--sites');
const table = arg<0?new URL('graph/secretSites.ts',world).href:pathToFileURL(process.argv[arg+1]).href;
const hooks = registerHooks({
  resolve(id,context,next) {
    if (id==='../graph/secretSites') return { url:table,shortCircuit:true };
    return next(id,context);
  },
  load(url,context,next) {
    if (url!==table && url!==file) return next(url,context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return { source,format:'module',shortCircuit:true };
  },
});
const { SecretCelebration } = await import(file);
const { SECRET_SITES: sites, SECRET_POND_WATER: water } = await import(table);
hooks.deregister();

const kinds = ['prism','beacon','trail','garden','chime','pond'];
const regions = new Set(sites.map(s=>s.region));
assert.equal(regions.size,8);
assert.equal(sites.length,48);
assert.equal(new Set(sites.map(s=>s.id)).size,48);
for (const region of regions) {
  assert.deepEqual(new Set(sites.filter(s=>s.region===region).map(s=>s.kind)),new Set(kinds));
}
const near = (a,b)=>assert(Math.abs(a-b)<1e-5,a+' vs '+b);
const peaks = { draws:0,triangles:0,extent:0,top:0,waterX:0,waterZ:0 };
const profiles = [];
let starts = 0, frames = 0;
const signatures = new Set();
const point = new THREE.Vector3();
const idle = group=>{
  assert.equal(group.visible,false);
  for (const m of group.children) {
    assert.equal(m.visible,false);
    assert.equal(m.geometry.drawRange.count,0);
  }
};

function audit(fx,site,buffers) {
  frames++;
  let draws = 0,indices = 0,solid = 0,top = -Infinity,low = Infinity;
  for (let k=0;k<2;k++) {
    const mesh = fx.group.children[k];
    const {index,attributes,drawRange,boundingSphere} = mesh.geometry;
    const {position,color} = attributes;
    const [positions,colors,faces] = buffers[k];
    assert.equal(index.array,faces);
    assert.equal(position.array,positions);
    assert.equal(color.array,colors);
    assert.equal(Boolean(drawRange.count),mesh.visible);
    if (!mesh.visible) continue;
    assert(fx.group.visible);
    draws++;
    const n = drawRange.count;
    indices += n;
    if (k===0) solid = n;
    assert(n<=index.count && n%3===0);
    const live = position.updateRanges[0].count/3;
    assert(live<=position.count && live>0);
    assert.equal(color.updateRanges[0].count,color.itemSize*live);
    assert.equal(index.updateRanges[0].count,n);
    for (let j=0;j<n;j++) if (faces[j]>=live) assert.fail('invalid index at '+site.id);
    for (let j=0;j<live;j++) {
      point.fromBufferAttribute(position,j);
      const {x,y,z} = point;
      const c = j*color.itemSize,alpha = k?colors[c+3]:1;
      if (!Number.isFinite(x+y+z+colors[c]+colors[c+1]+colors[c+2]+alpha)
          || alpha<0 || alpha>1 || !boundingSphere.containsPoint(point)) {
        assert.fail(site.id+' invalid vertex or stale bounds '+[j,x,y,z,alpha]);
      }
      const radius = Math.sqrt(x*x+z*z);
      if (radius>2.5 || y>4.25 || y<-.65) assert.fail(site.id+' frame outside local stage');
      peaks.extent = Math.max(peaks.extent,radius);
      peaks.top = Math.max(peaks.top,y);
      if (site.kind==='pond' && y<.35) {
        peaks.waterX = Math.max(peaks.waterX,Math.abs(x));
        peaks.waterZ = Math.max(peaks.waterZ,Math.abs(z));
        if (Math.abs(x)>.7 || Math.abs(z)>.49) assert.fail(site.id+' landing outside water strip');
      }
      if (k===0) {
        top = Math.max(top,y);
        low = Math.min(low,y);
      }
    }
    // Simulate the renderer emptying these arrays after a successful upload.
    position.clearUpdateRanges();
    color.clearUpdateRanges();
    index.clearUpdateRanges();
  }
  peaks.draws = Math.max(peaks.draws,draws);
  peaks.triangles = Math.max(peaks.triangles,indices/3);
  return {draws,indices,solid,top,low};
}

for (const compact of [false,true]) {
  let calls = 0;
  const elevation = (x,z)=>6+x*.13-z*.17;
  const fx = new SecretCelebration(compact,(x,z)=>{ calls++; return elevation(x,z); });
  const {group} = fx;
  const parent = new THREE.Group();
  parent.add(group);
  idle(group);
  assert.equal(group.children.length,2);
  let releases = 0;
  const buffers = group.children.map((m,k)=>{
    assert(m.material.vertexColors && m.material.depthTest && m.material.forceSinglePass);
    assert.equal(m.material.transparent,Boolean(k));
    assert.equal(m.material.depthWrite,!k);
    assert(m.layers.isEnabled(0) && m.layers.isEnabled(1));
    m.geometry.addEventListener('dispose',()=>releases++);
    m.material.addEventListener('dispose',()=>releases++);
    return [m.geometry.attributes.position.array,m.geometry.attributes.color.array,m.geometry.index.array];
  });

  for (const reduced of [false,true]) {
    let geometry = 0;
    const jumps = [];
    for (const site of sites) {
      const {kind,region,x,z} = site;
      const y = site.y??elevation(x,z);
      calls = 0;
      fx.play(site,y,reduced);
      starts++;
      const requested = calls;
      if (site.y!==undefined) assert.equal(calls,0);
      else if (kind==='garden') assert(calls>=7);
      else if (kind==='trail') assert.equal(calls,2);
      else assert.equal(calls,0);
      if (kind==='pond') {
        const w = water[region];
        assert.deepEqual(group.position.toArray(),[w.x,w.y,w.z]);
        const axis = new THREE.Vector3(1,0,0).applyQuaternion(group.quaternion);
        near(axis.dot(new THREE.Vector3(w.x-x,0,w.z-z).normalize()),1);
      } else {
        assert.deepEqual(group.position.toArray(),[x,y,z]);
        assert.equal(group.rotation.y,0);
      }
      fx.update(0);
      fx.update(NaN);
      fx.update(-2);
      assert(group.visible);

      // Inspect every site mid-show. Replay the full desktop/touch choreography
      // on an ordinary coast and the higher deck, with both motion preferences.
      if (region!=='sky' && region!=='harbor') {
        fx.update(kind==='pond' && !reduced?1.13:2.28);
        const frame = audit(fx,site,buffers);
        assert(frame.draws>0,site.id);
        if (kind==='pond') assert(frame.top>2.15,site.id);
        fx.update(20);
      } else {
        let t = 0, maxY = -Infinity, maxSolid = 0, lastLive = 0, flight = false, fish = 0;
        const fps = compact?24:30;
        let path = '';
        while (group.visible && t<6.2) {
          fx.update(1/fps);
          t += 1/fps;
          const frame = audit(fx,site,buffers);
          if (frame.draws) lastLive = t;
          geometry += frame.indices;
          maxY = Math.max(maxY,frame.top);
          maxSolid = Math.max(maxSolid,frame.solid);
          if (kind==='pond') {
            if (frame.top>.85 && !flight) fish++;
            flight = frame.top>.85;
          }
          if (t<3.5 && Math.round(t*fps)%12===0) path += '/'+frame.indices;
        }
        if (!compact && !reduced && region==='harbor') signatures.add(path);
        assert(t<=6+1/fps && lastLive>=3.5,site.id+' duration '+[t,lastLive]);
        assert(maxSolid>0,site.id);
        if (kind==='pond') {
          assert.equal(fish,reduced?1:3);
          assert(maxY>(region==='sky'?2.85:2.15));
          jumps.push(fish);
        }
        if (kind==='trail') {
          const bottom = site.y===undefined?elevation(x+.224,z+.86)-y:0;
          assert(maxY-bottom>(reduced?.9:1.75),site.id+' treasure apex '+(maxY-bottom));
        }
        if (kind==='garden') assert(maxY>1.2);
      }
      idle(group);
      assert.equal(calls,requested,'ground resampled during playback');
    }
    profiles.push({compact,reduced,geometry,jumps});
  }

  // Replacing a live pond must reset its orientation and translucent draw range.
  const pond = sites.find(s=>s.kind==='pond');
  const trail = sites.find(s=>s.kind==='trail');
  fx.play(pond,0,false);
  fx.update(1.2);
  assert(group.children.every(m=>m.visible));
  fx.play(trail,elevation(trail.x,trail.z),false);
  assert.equal(group.rotation.y,0);
  assert.equal(group.children[1].geometry.drawRange.count,0);
  fx.update(.217);
  const frame = audit(fx,trail,buffers);
  assert(frame.draws===1 && frame.low<-.12);
  fx.dispose();
  fx.dispose();
  fx.play(trail,0,false);
  fx.update(.3);
  assert.equal(releases,4);
  assert.equal(group.parent,null);
  assert(!group.visible && !group.children.length);
}
assert.equal(signatures.size,6);
assert.equal(peaks.draws,2);
assert(peaks.triangles<=2200);
for (let i=0;i<profiles.length;i+=2) {
  assert(profiles[i+1].geometry<profiles[i].geometry);
}
const fallback = new SecretCelebration(true);
fallback.play(sites.find(s=>s.kind==='garden'),2,false);
fallback.update(1);
assert(fallback.group.children[0].visible);
fallback.dispose();
console.log(JSON.stringify({ok:true,sites:sites.length,starts,frames,peaks,profiles}));
