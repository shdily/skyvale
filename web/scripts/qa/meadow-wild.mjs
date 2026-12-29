// Run from web/. CPU reference for the field-journey approach. Keep the
// live depth-query check on both profiles for the full animated scene.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve('src')+'/');
const render=new URL('../../src/world/render/',import.meta.url);
const getSource=url=>readFileSync(url.endsWith('/render/RoamingPets.ts')?new URL('RoamingPets.ts',render):new URL(url),'utf8');
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(id,{...ctx,parentURL:new URL('world/render/RoamingPets.ts',src).href});
  if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
  if(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
  if(!id.startsWith(src.href))return next(id,ctx);
  if(!/\.[cm]?[jt]sx?$|\.json$/.test(id))id+='.ts';
  const result=next(id,ctx);
  return id.endsWith('.json')?{...result,importAttributes:{type:'json'}}:result;
},load(url,ctx,next){
  if(url.startsWith(src.href)&&url.endsWith('.ts')){
    return {format:'module',source:stripTypeScriptTypes(getSource(url)+(url.endsWith('/macroTerrain.ts')?'\nexport {visualContinentHeight};':''),{mode:'transform'}),shortCircuit:true};
  }
  return next(url,ctx);
}});

const {WORLD_ISLANDS:islands}=await import('@/world/graph/worldContent');

const {GroundTravelController:Controller}=await import('@/world/render/GroundTravelController');
const {sampleContinentHeight:terrain,visualContinentHeight,continentAxes,WATER_LEVEL}=await import('@/world/render/macroTerrain');
const {PerspectiveCamera}=await import('three');

const {RoamingPets}=await import('@/world/render/RoamingPets');

const {gridSampler}=await import('@/world/render/terrainSampler');
const {clearPaths,growMeadow}=await import('@/world/render/painterly/meadowField');
const T=await import('three');
const grass=readFileSync(new URL('painterly/grass.ts',render),'utf8');
const seedCode=grass.slice(grass.indexOf('function seeds('),grass.indexOf('function findTerrainMesh('));
const {seeds}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes('export '+seedCode)));
hooks.deregister();
assert.match(grass,/if \(uWildFoot.w > 0\. && gT > 0\.\)/);
for(const required of [
  'count: 150000, tile: 30, segs: 3, fade: [10, 15, 6, -100], size: [0.016, 0.50, 0.012], seed: 11',
  'count: 250000, tile: 104, segs: 2, fade: [34, 52, 14, 9], size: [0.03, 0.54, 0.022], seed: 23',
  'float reach = min(2.5, .23 + 3.2*gH);','touch *= 1.-smoothstep(.21,reach,length(away));',
  'away += .028*gOwn;', 'slope+.15-.078*gT', 'transformed = mix(transformed,base + bent*(gH*gT),touch);',
]) assert.ok(grass.includes(required),'Update the CPU geometry reference for '+required);
assert.doesNotMatch(grass.slice(grass.indexOf('if (uWildFoot.w'),grass.indexOf('float rim =')),/discard|return|gl_Position|gWd\s*=/);

globalThis.window=new EventTarget();

const exclusions=islands.map(({position:[x,,z],size,kind})=>({x,z,radius:kind==='terrain'?size*.85:16}));
function prepare(compact) {
  const {xs,zs}=continentAxes(compact);
  const cache=new Map();
  const X=i=>xs[i%xs.length],Z=i=>zs[Math.floor(i/xs.length)];
  const floor=gridSampler(xs.length-1,zs.length-1,{
   getX:i=>Math.fround(X(i)),getZ:i=>Math.fround(Z(i)),
   getY:i=>{if(!cache.has(i))cache.set(i,Math.fround(visualContinentHeight(X(i),Z(i))));return cache.get(i);}
  },terrain);
  const aspect=compact?932/430:1920/1080;
  const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/Math.pow(Math.max(1,aspect/(16/9)),.35))*360/Math.PI);
  const camera=new PerspectiveCamera(fov,aspect,.5,1500);
  const actor=new Controller({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:floor});
  actor.setExclusions(exclusions.map(({x,z,radius},i)=>({...exclusions[i],id:islands[i].id,chapterId:islands[i].chapterId,coping:{radius:islands[i].kind==='terrain'?islands[i].size*.74:13.35,y:terrain(x,z)+1.65}})));
  if(compact)actor.usePhoneCamera();
  const contact=new T.Vector4(0,0,0,0);const pets=new RoamingPets(floor,compact,12802,contact);
  const step=(n,weather='clear')=>{
   for(let i=0;i<n;i++){
    actor.update(1/60);camera.updateMatrixWorld();
    pets.update(1/60,actor.getPlayerPosition(),false,weather==='clear'?'dawn':'day',weather,1);
   }
  };
  const place=(x,z,yaw=0,tilt=.12,zoom=6,n=4,w='clear')=>{actor.placeAt(x,z,yaw);actor.setCameraView(tilt,zoom);step(n,w)};
  place(-65,-18,1.51,-.15,9.7,90,'sunset');
  place(-62.8,-25.1,0,.12,6,70);
  place(-57,-30.9,Math.atan2(7,-2.9),.12,6,24);
  place(-55.8,-31.1,0,.12,6,5);
  return {contact,actor,pets,step,place,floor,camera,compact};
}

function growth(floor) {
  const map={x:-625,y:-840,w:1680},N=512,cell=map.w/N,data=new Float32Array(N*N*4);
  const local=(x,z)=>Math.abs(x+57)<22&&Math.abs(z+34)<22?floor(x,z):-100;
  growMeadow(map,data,local,undefined,WATER_LEVEL);
  clearPaths(map,data,exclusions,[]);
  return (x,z)=>{
    const u=(x-map.x)/cell-.5,v=(z-map.y)/cell-.5,i=Math.floor(u),j=Math.floor(v);
    const cv=(a,b)=>data[4*(a+N*b)+1];
    return (cv(i,j)*(i+1-u)+cv(i+1,j)*(u-i))*(j+1-v)+(cv(i,j+1)*(i+1-u)+cv(i+1,j+1)*(u-i))*(v-j);
  };
}

// Mirror the two production fields at this dawn encounter. Double-precision
// trig, static wind phases and infinitesimal terrain tangents bound this to
// a geometric diagnostic. The live check still samples the animated mesh.
const {smoothstep:sm,lerp}=T.MathUtils;
const hash=(x,z)=>{const v=Math.sin(x*127.1+z*311.7)*43758.5453;return v-Math.floor(v)};
function noise(u,v) {
  const x=Math.floor(u),z=Math.floor(v),a=sm(u-x,0,1),b=sm(v-z,0,1);
  return lerp(lerp(hash(x,z),hash(x+1,z),a),lerp(hash(x,z+1),hash(x+1,z+1),a),b);
}
const layers=[
  {tile:30,segs:3,fade:[10,15,6,-100],size:[.016,.5,.012],data:seeds(150000,11)},
  {tile:104,segs:2,fade:[34,52,14,9],size:[.03,.54,.022],data:seeds(250000,23)}
];
function measure({camera,floor,contact:p},density,wind) {
  const eye=camera.position,marks=[];
  for(const y of [.045,.07,.095,.12,.14])for(const off of [-.04,-.02,0,.02,.04]) {
    const d=new T.Vector3(p.x+off,p.y+y,p.z).sub(eye);
    marks.push({dist:d.lengthSq(),ray:new T.Ray(eye,d.normalize()),hits:[0,0]});
  }
  let count=0;
  const hit=new T.Vector3();
  for(const {tile,segs,fade,size,data} of layers)for(let i=0;i<data.length;i+=4) {
    const x=tile*(data[i]+Math.round(eye.x/tile-data[i]));
    const z=tile*(data[i+1]+Math.round(eye.z/tile-data[i+1]));
    if((x-p.x)**2+(z-p.z)**2>16)continue;
    const u=data[i+2],v=data[i+3],r=Math.hypot(eye.x-x,eye.z-z);
    const keep=(1-sm(r+(u-.5)*fade[2],fade[0],fade[1]))*sm(r+(v-.5)*3,fade[3]-2,fade[3]+2);
    const green=density(x,z);
    const h=size[1]*(.5+.8*v*v+.25*u)*keep*sm(green,.3,.7)*(.75+.6*noise(x*.06+9,z*.06+9))*lerp(.76,1,sm(green,.45,.94));
    if(h<.05)continue;
    count++;
    const y=floor(x,z),a=u*18.85,fx=Math.cos(a),fz=Math.sin(a);
    const q=new T.Vector2(z-eye.z-.0001,eye.x-x+.0001).normalize(),own=new T.Vector2(-fz,fx);
    const side=own.multiplyScalar(Math.sign(own.dot(q)+.0001)).lerp(q,.6).normalize();
    const width=size[0]*(.7+.6*u)*(1+r*size[2])*sm(h,.05,.18);
    const gust=noise(x*.055-wind,z*.055-.5*wind)**2,force=wind*(.22+.95*gust);
    const lean=new T.Vector2(fx*(.16+.26*v)+.866*force,fz*(.16+.26*v)+.5*force).clampLength(0,1.5);
    const away=new T.Vector2(x-p.x-.028*fz,z-p.z+.028*fx).normalize();
    const slope=(floor(x+.001*away.x,z+.001*away.y)-y)*1000;
    const reach=Math.min(2.5,.23+3.2*h);
    const touch=p.w*(1-sm(Math.abs(y-p.y),.13,.68))*(1-sm(Math.hypot(x-p.x,z-p.z),.21,reach));
    for(const brush of [0,1]) {
      const strip=[];
      for(let j=0;j<=segs;j++){
        const t=j/segs;
        const blade=new T.Vector3(lean.x*t,1-.3*lean.lengthSq()*t,lean.y*t);
        const bent=new T.Vector3(away.x,slope+.15-.078*t,away.y).normalize();
        const c=blade.lerp(bent,brush*touch).multiplyScalar(h*t).add(new T.Vector3(x,y,z));
        const half=new T.Vector3(side.x,0,side.y).multiplyScalar(width*(1-t)**.7);
        strip.push(c.clone().sub(half));
        if(j<segs)strip.push(c.add(half));
      }
      for(const m of marks)for(let j=0;j+2<strip.length;j++) {
        if(m.ray.intersectTriangle(strip[j],strip[j+1],strip[j+2],false,hit)&&hit.distanceToSquared(eye)<m.dist) {
          m.hits[brush]++;break;
        }
      }
    }
  }
  const clear=i=>marks.filter(m=>!m.hits[i]).length;
  return {wind,count,rays:marks.length,before:clear(0),after:clear(1)};
}
const profiles=[];
for(const compact of [false,true]) {
  const sim=prepare(compact);
  const {actor,pets,place,step,contact,floor}=sim;
  const spot=pets.group.getObjectByName('dawn-grass:fluff-sparrow');
  assert.equal(spot.userData.speciesId,'dew-snail');
  assert.deepEqual(contact.toArray().slice(0,3),spot.position.toArray());
  assert.ok(contact.w>.99);
  const density=growth(floor);
  assert.ok(density(contact.x,contact.z)>.99);
  const phases=[0,.4,.9].map(wind=>measure(sim,density,wind));
  // Require genuine baseline blockage at the original camera, then a clear
  // line to multiple body landmarks under every wind and both resolutions.
  for(const phase of phases) {
    assert.ok(phase.before<=1,JSON.stringify(phase));
    assert.ok(phase.after>=10,JSON.stringify(phase));
  }
  const initial=contact.w;
  place(-70,-16,.2,.12,6,1);
  assert.ok(contact.w>0&&contact.w<initial);
  step(40);
  assert.equal(contact.w,0);
  place(-55.8,-31.1,0,.12,6,25);
  assert.ok(contact.w>.99);
  actor.dispose();pets.dispose();
  assert.equal(contact.w,0);
  profiles.push({compact,phases});
}
console.log(JSON.stringify({ok:true,profiles}));
