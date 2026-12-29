// Run from web/. CPU reference for the field-journey approach. Keep the
// live depth-query check on both profiles for the full animated scene.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve('src')+'/');
const render=new URL('../../src/world/render/',import.meta.url);
const getSource=url=>readFileSync(new URL(url),'utf8');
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

const {FieldMotion}=await import('@/world/render/painterly/fieldMotion');
const {gridSampler}=await import('@/world/render/terrainSampler');
const {clearPaths,growMeadow}=await import('@/world/render/painterly/meadowField');
const T=await import('three');
const grass=readFileSync(new URL('painterly/grass.ts',render),'utf8');
const flowers=readFileSync(new URL('painterly/flowers.ts',render),'utf8');
const flowerBody=flowers.slice(flowers.indexOf('export function flowerSeeds('),flowers.indexOf('// Only heads'));
const {flowerSeeds}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(flowerBody)));
const seedCode=grass.slice(grass.indexOf('function seeds('),grass.indexOf('function findTerrainMesh('));
const {seeds}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes('export '+seedCode)));
hooks.deregister();
assert.match(grass,/if \(uWildFoot.w > 0\. && gT > 0\.\)/);
for(const required of [
  'count: 150000, tile: 30, segs: 3, fade: [10, 15, 6, -100], size: [0.016, 0.50, 0.012], seed: 11',
  'count: 250000, tile: 104, segs: 2, fade: [34, 52, 14, 9], size: [0.03, 0.54, 0.022], seed: 23',
  'float reach = min(2.5, .23 + 3.2*gH);','float press = 1.-smoothstep(.21,reach,r);',
  'vec2 path = uFoot.xz-uWildFoot.xz;', 'touch *= max(press,comb);',
  'float width = .16+.25*gH+t*(1.35+.6*gH);','float room = .04+.15*r+uWildFoot.y-groundY;',
  'away += .028*gOwn;', 'slope+.15-.078*gT', 'transformed = mix(transformed,base + bent*(gH*gT),brush.z);',
  'wildContact(gW,gGround.r,gH,gOwn)', 'wildContact(gW,gGround.r,fTall,gOwn)',
  'fTop.y += fTall * fLift;', 'fTall * (fLift + fBow*(1.-fT)) * fT;', 'fLift-fBow',
  'gLean = mix(gLean,1.5*brush.xy,brush.z);', 'fBow = 1.2*brush.z;',
  'flowerSeeds(110000, 37)', 'new THREE.Vector2(84, 0)',
]) assert.ok(grass.includes(required)||flowers.includes(required),'Update the CPU geometry reference for '+required);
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
  const field=new FieldMotion(),feet=new T.Vector3();
  const step=(n,weather='clear')=>{
   for(let i=0;i<n;i++){
    actor.update(1/60);camera.updateMatrixWorld();
    field.step(actor.getVisualPlayerPosition(feet),actor.telemetry.speed,actor.immersion,1/60,false);
    pets.update(1/60,actor.getPlayerPosition(),false,weather==='clear'?'dawn':'day',weather,1);
   }
  };
  const place=(x,z,yaw=0,tilt=.12,zoom=6,n=4,w='clear')=>{actor.placeAt(x,z,yaw);actor.setCameraView(tilt,zoom);step(n,w)};
  place(-65,-18,1.51,-.15,9.7,90,'sunset');
  place(-62.8,-25.1,0,.12,6,70);
  place(-57,-30.9,Math.atan2(7,-2.9),.12,6,24);
  place(-55.8,-31.1,0,.12,6,5);
  return {field,contact,actor,pets,step,place,floor,camera,compact};
}

function growth(floor) {
  const map={x:-625,y:-840,w:1680},N=512,cell=map.w/N,data=new Float32Array(N*N*4);
  const local=(x,z)=>Math.abs(x+57)<22&&Math.abs(z+34)<22?floor(x,z):-100;
  growMeadow(map,data,local,undefined,WATER_LEVEL);
  clearPaths(map,data,exclusions,[]);
  return (x,z,channel=1)=>{
    const u=(x-map.x)/cell-.5,v=(z-map.y)/cell-.5,i=Math.floor(u),j=Math.floor(v);
    const cv=(a,b)=>data[4*(a+N*b)+channel];
    return (cv(i,j)*(i+1-u)+cv(i+1,j)*(u-i))*(j+1-v)+(cv(i,j+1)*(i+1-u)+cv(i+1,j+1)*(u-i))*(v-j);
  };
}

// Mirror the two production grass layers on this dawn approach. Wind and
// slope samples are numerical approximations to the vertex program. The
// live test remains responsible for actual whole-scene depth and animation.
const {smoothstep:sm,lerp}=T.MathUtils;
const hash=(x,z)=>{const v=Math.sin(x*127.1+z*311.7)*43758.5453;return v-Math.floor(v)};
function noise(u,v,hashFn=hash) {
  const x=Math.floor(u),z=Math.floor(v),a=sm(u-x,0,1),b=sm(v-z,0,1);
  return lerp(lerp(hashFn(x,z),hashFn(x+1,z),a),lerp(hashFn(x,z+1),hashFn(x+1,z+1),a),b);
}
const layers=[
  {tile:30,segs:3,fade:[10,15,6,-100],size:[.016,.5,.012],data:seeds(150000,11)},
  {tile:104,segs:2,fade:[34,52,14,9],size:[.03,.54,.022],data:seeds(250000,23)}
];

// Wind transport on the clear dawn route. The arithmetic used by aHash
// is particularly sensitive to float rounding. Test double, float32 and
// a dense tall-grass bound in addition to the original calm and gust cases.
const f=Math.fround;
const unorm=n=>n-Math.floor(n);
function floatHash(x,z) {
  const a=f(f(x*f(127.1))+f(z*f(311.7)));
  return unorm(f(f(Math.sin(a))*f(43758.5453)));
}
function weatherAt(seconds) {
  let x=0,z=0,strength,angle,gust;
  for(let k=0;k<=seconds*60;k++){
    const t=k/60;
    gust=.5+.31*Math.sin(.71*t)+.19*Math.sin(1.89*t+.54);
    angle=.52+.025*Math.sin(.21*t);
    strength=.47+.12*gust;
    x+=Math.cos(angle)*strength*1.7/60;
    z+=Math.sin(angle)*strength*1.7/60;
  }
  return {x,z,strength,angle,gust};
}
function windState(w,x,z,a,u,v,mode) {
  const gust=typeof w==='number'?{strength:w,x:w/.36,z:.5*w/.36,angle:.52,gust:0}:w;
  const px=x*.055-gust.x*.36,pz=z*.055-gust.z*.36;
  const pulse=noise(px,pz,mode==='float'?floatHash:hash)**2;
  const wave=Math.sin((.8660254*px+.5*pz)*(7.1+v*5.2)+u*40);
  const force=gust.strength*(.22+.95*pulse),lateral=typeof w==='number'?0:wave*(.047+.013*gust.gust)*gust.strength;
  return new T.Vector2(Math.cos(a)*(.16+.26*v)+Math.cos(gust.angle)*force-Math.sin(a)*lateral,
    Math.sin(a)*(.16+.26*v)+Math.sin(gust.angle)*force+Math.cos(a)*lateral);
}
function tread(lean,x,y,z,a,{foot,trail}) {
  const sx=trail.x-foot.x,sz=trail.z-foot.z;
  const t=T.MathUtils.clamp(((x-foot.x)*sx+(z-foot.z)*sz)/Math.max(sx*sx+sz*sz,.001),0,1);
  const ax=x-foot.x-sx*t,az=z-foot.z-sz*t;
  const touch=(1-sm(Math.abs(y-lerp(foot.y,trail.y,t)),.44,1.18))*lerp(foot.w,.65*trail.w,t);
  const press=touch*(1-sm(Math.hypot(ax,az),.14,.86));
  if(press>0) {
    const push=new T.Vector2(ax-.07*Math.sin(a)-.065*sx,az+.07*Math.cos(a)-.065*sz);
    push.multiplyScalar(1.52/Math.max(.02,push.length()));
    lean.lerp(push,press);
  }
  return lean.clampLength(0,1.5);
}
function comb(ax,az,h,y,p,foot) {
  const d=Math.hypot(ax,az),gx=foot.x-p.x,gz=foot.z-p.z;
  const t=T.MathUtils.clamp((ax*gx+az*gz)/Math.max(.001,gx*gx+gz*gz),0,1);
  const side=Math.hypot(ax-t*gx,az-t*gz);
  const width=.16+.25*h+t*(1.35+.6*h);
  const rise=.04+.15*d+p.y-y;
  return (1-sm(side,width,width+.65))*(1-sm(d,4.5,5.5))*(1-sm(rise/h,0,1))*Math.min(1,foot.w*2);
}
// Each angle uses the very same tile roots. Positions outside this six
// metre disc cannot bend into the low section of a tested ray even at
// maximum lean (1.5 * height) and maximum noise (1.35).
function siteRoots(p) {
  return layers.map(({tile,segs,fade,size,data})=>{
    const roots=[];
    for(let i=0;i<data.length;i+=4) {
      const x=tile*(data[i]+Math.round(p.x/tile-data[i]));
      const z=tile*(data[i+1]+Math.round(p.z/tile-data[i+1]));
      if((x-p.x)**2+(z-p.z)**2<=36)roots.push(x,z,data[i+2],data[i+3]);
    }
    return {tile,segs,fade,size,roots};
  });
}
function measure({camera,floor,contact:p,field,roots:near},density,wind,mode) {
  const eye=camera.position,marks=[];
  for(const y of [.045,.07,.095,.12,.14])for(const off of [-.04,-.02,0,.02,.04]) {
    const d=new T.Vector3(p.x+off,p.y+y,p.z).sub(eye);
    marks.push({dist:d.lengthSq(),ray:new T.Ray(eye,d.normalize()),hits:[0,0,0]});
  }
  let count=0;
  const dx=eye.x-p.x,dz=eye.z-p.z,range=Math.hypot(dx,dz);
  const hit=new T.Vector3();
  for(const {tile,segs,fade,size,roots} of near)for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],z=roots[i+1];
    if(Math.max(Math.abs(x-eye.x),Math.abs(z-eye.z))>tile/2)continue;
    const along=((x-p.x)*dx+(z-p.z)*dz)/range,cross=Math.abs((x-p.x)*dz-(z-p.z)*dx)/range;
    if(along< -1.91||cross>1.91)continue;
    const u=roots[i+2],v=roots[i+3],r=Math.hypot(eye.x-x,eye.z-z);
    const keep=(1-sm(r+(u-.5)*fade[2],fade[0],fade[1]))*sm(r+(v-.5)*3,fade[3]-2,fade[3]+2);
    const green=density(x,z);
    const h=size[1]*(.5+.8*v*v+.25*u)*keep*sm(green,.3,.7)*(mode==='high'?1.35:.75+.6*noise(x*.06+9,z*.06+9,mode==='float'?floatHash:hash))*lerp(.76,1,sm(green,.45,.94));
    if(h<.05||along<-(1.5*h+.15)||cross>1.5*h+.15)continue;
    count++;
    const y=floor(x,z),a=u*18.85,fx=Math.cos(a),fz=Math.sin(a);
    const q=new T.Vector2(z-eye.z-.0001,eye.x-x+.0001).normalize(),own=new T.Vector2(-fz,fx);
    const side=own.multiplyScalar(Math.sign(own.dot(q)+.0001)).lerp(q,.6).normalize();
    const width=size[0]*(.7+.6*u)*(1+r*size[2])*sm(h,.05,.18);
    const air=windState(wind,x,z,a,u,v,mode);
    const lean=typeof wind==='number'?air.clampLength(0,1.5):tread(air,x,y,z,a,field);
    const away=new T.Vector2(x-p.x-.028*fz,z-p.z+.028*fx).normalize();
    // Bound the full ribbon, including both possible tip directions.
    const extent=h*Math.max(Math.abs(dx*lean.y-dz*lean.x),Math.abs(dx*away.y-dz*away.x))/range;
    if(cross>.041+width+extent)continue;
    if(y+h<p.y+.045+Math.max(0,along-1.5*h-width-.05)*(eye.y-p.y-.14)/(range+.05))continue;
    const slope=(floor(x+.001*away.x,z+.001*away.y)-y)*1000;
    const reach=Math.min(2.5,.23+3.2*h);
    const pressure=p.w*(1-sm(Math.abs(y-p.y),.13,.68));
    const radial=1-sm(Math.hypot(x-p.x,z-p.z),.21,reach);
    const local=comb(x-p.x,z-p.z,h,y,p,field.foot);
    for(const brush of [0,1,2]) {
      const touch=pressure*(brush===2?Math.max(radial,local):radial);
      const strip=[];
      for(let j=0;j<=segs;j++){
        const t=j/segs;
        const blade=new T.Vector3(lean.x*t,1-.3*lean.lengthSq()*t,lean.y*t);
        const bent=new T.Vector3(away.x,slope+.15-.078*t,away.y).normalize();
        const c=blade.lerp(bent,brush?touch:0).multiplyScalar(h*t).add(new T.Vector3(x,y,z));
        const half=new T.Vector3(side.x,0,side.y).multiplyScalar(width*(1-t)**.7);
        strip.push(c.clone().sub(half));
        if(j<segs)strip.push(c.add(half));
      }
      for(const m of marks)if(!m.hits[brush])for(let j=0;j+2<strip.length;j++) {
        if(m.ray.intersectTriangle(strip[j],strip[j+1],strip[j+2],false,hit)&&hit.distanceToSquared(eye)<m.dist) {
          m.hits[brush]++;break;
        }
      }
    }
  }
  const clear=i=>marks.filter(m=>!m.hits[i]).length;
  return {count,rays:marks.length,before:clear(0),radial:clear(1),after:clear(2)};
}

// Test the entire petal quad as a conservative occluder, including its
// cut-out corners. These are the low-altitude, open-harbour variants.
function flowerPatch(p,floor,stand) {
  const roots=flowerSeeds(110000,37),patch=[];
  for(let i=0;i<roots.length;i+=4){
    const x=84*(roots[i]+Math.round(p.x/84-roots[i]));
    const z=84*(roots[i+1]+Math.round(p.z/84-roots[i+1]));
    if((x-p.x)**2+(z-p.z)**2>36||roots[i+3]>1.15*stand(x,z,2))continue;
    patch.push({x,z,y:floor(x,z),u:roots[i+2],v:roots[i+3],cover:stand(x,z)});
  }
  return patch;
}
function bloom({x,z,u,v,cover},mode) {
  const pick=unorm(7.13*u+3.7*v), seed=mode==='float'?floatHash:hash;
  const zone=noise(x*.045+70,z*.045+70,seed), drift=noise(x*.24+z*.087+24,z*.19+24,seed);
  let kind=zone<.34?(pick<.7?0:3):zone<.52?(pick<.75?1:2):zone<.7?(pick<.65?2:4):(pick<.6?3:1);
  if(drift<.31)kind=pick<.83?(zone<.45?4:0):2;
  if(drift>.68)kind=pick<.8?(zone<.34||zone>.52?1:4):3;
  if(drift>.47&&drift<.56&&zone<.34)kind=pick<.77?3:0;
  if(pick<.46&&drift>.32&&drift<.76)kind=drift+.15*zone<.61?3:1;
  const swath=sm(drift,.23,.56)*(1-sm(drift,.78,.96)),bed=.54*swath;
  if(kind!==1&&kind!==3&&pick<bed)kind=unorm(u*13.37+v*17.19)<.13+.73*sm(drift-.11*(zone-.5),.31,.75)?1:3;
  const spike=kind===1&&unorm(u*9.53+v*23.37)<Math.min(.86,.15+.69*swath);
  const h=(spike?.678+.056*u:[.59,.55,.50,.51+.064*bed,.54][kind])*(.75+.5*u)*cover;
  const radius=[.085,.06,.059,.051,.07][kind]*(.8+.4*v)*sm(h,.02,.18);
  return {spike,h,radius};
}
function flowerSight({camera,field,contact:p,patch,floor},wind,mode){
  const eye=camera.position,marks=[];
  for(const y of [.045,.07,.095,.12,.14])for(const off of [-.04,-.02,0,.02,.04]) {
    const d=new T.Vector3(p.x+off,p.y+y,p.z).sub(eye);
    marks.push({dist:d.lengthSq(),ray:new T.Ray(eye,d.normalize()),hits:[0,0]});
  }
  const hit=new T.Vector3(),v3=(...a)=>new T.Vector3(...a);
  const dx=eye.x-p.x,dz=eye.z-p.z,range=Math.hypot(dx,dz);
  for(const root of patch) {
    const {x,z,y,u,v}=root;
    if(Math.abs((x-p.x)*dz-(z-p.z)*dx)>range*.88)continue;
    const {spike,h,radius}=bloom(root,mode);
    if(h<.02)continue;
    const a=18.85*u;
    const lean=tread(windState(wind,x,z,a,u,v,mode),x,y,z,a,field);
    const away=new T.Vector2(x-p.x-.028*Math.sin(a),z-p.z+.028*Math.cos(a)).normalize();
    const pressure=p.w*(1-sm(Math.abs(y-p.y),.13,.68));
    const radial=1-sm(Math.hypot(x-p.x,z-p.z),.21,Math.min(2.5,.23+3.2*h));
    const touch=pressure*Math.max(radial,comb(x-p.x,z-p.z,h,y,p,field.foot));
    for(const k of [0,1]) {
      const strength=k*touch;
      const sway=lean.clone().lerp(away.clone().multiplyScalar(1.5),strength);
      const rise=(floor(x+.001*sway.x,z+.001*sway.y)-y)*420;
      const baseLift=1-.12*sway.lengthSq();
      const lift=lerp(baseLift,Math.min(baseLift,Math.max(.18,rise+(spike?.15:.11)/h)),strength);
      const bend=strength*1.2;
      const top=v3(x+.42*h*sway.x,y+h*lift,z+.42*h*sway.y);
      assert.ok(sway.length()<=1.500001&&top.y>=y&&lift<=1);
      const sight=eye.clone().sub(top).normalize();
      let side,up;
      if(spike) {
        up=v3(.84*sway.x,lift-bend,.84*sway.y).normalize();
        side=up.clone().cross(sight).normalize().multiplyScalar(.044+.012*v);
        up.multiplyScalar(.099+.039*u);
      } else {
        const cup=v3(.48*sway.x+.57*Math.cos(a)-.12*Math.cos(wind.angle)*wind.strength,.87,
          .48*sway.y+.57*Math.sin(a)-.12*Math.sin(wind.angle)*wind.strength).normalize();
        const face=cup.clone().addScaledVector(sight,.94+.38*v-Math.min(0,cup.dot(sight))).normalize();
        side=face.clone().cross(v3(Math.cos(a),0,Math.sin(a))).normalize();
        up=side.clone().cross(face).multiplyScalar(radius);
        side.multiplyScalar(radius);
      }
      const blade=v3(z-eye.z,0,eye.x-x).normalize().multiplyScalar(.007);
      const edge=(vx,vz)=>top.clone().addScaledVector(side,vx).addScaledVector(up,vz);
      const base=v3(x,y,z),middle=v3(x+.105*h*sway.x,y+.5*h*(lift+bend*.5),z+.105*h*sway.y);
      for(const strip of [
        [edge(-1,-1),edge(-1,1),edge(1,-1),edge(1,1)],
        [base.clone().sub(blade),base.add(blade),middle.clone().sub(blade),middle.add(blade),top],
      ]) for(const m of marks)for(let i=0;i+2<strip.length;i++) {
        if(m.ray.intersectTriangle(strip[i],strip[i+1],strip[i+2],false,hit)&&eye.distanceToSquared(hit)<m.dist) {
          m.hits[k]++;break;
        }
      }
    }
  }
  return [0,1].map(i=>marks.filter(m=>!m.hits[i]).length);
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
  sim.roots=siteRoots(contact);
  const phases=[0,.4,.9].map(wind=>({wind,...measure(sim,density,wind)}));
  // Require genuine baseline blockage at the original camera, then a clear
  // line to multiple body landmarks under every wind and both resolutions.
  for(const phase of phases) {
    assert.ok(phase.before<=1,JSON.stringify(phase));
    assert.ok(phase.after>=10,JSON.stringify(phase));
  }

  const views=[],caps=[];
  sim.patch=flowerPatch(contact,floor,density);
  for(const [yaw,tilt,zoom] of [
    [0,.12,6],[-.14,.12,6],[.15,.12,6],[-.28,.10,6.5],[.31,.11,5.45],
    [-.38,.08,6.8],[.46,.16,6.5],[-.50,.16,7.2],
  ]) {
    if(yaw!==0)place(-55.8,-31.1,yaw,tilt,zoom,5);
    const centre=spot.position.clone();centre.y+=.075;
    const ndc=centre.project(sim.camera);
    assert.ok(Math.max(Math.abs(ndc.x),Math.abs(ndc.y),Math.abs(ndc.z))<1);
    assert.deepEqual(contact.toArray().slice(0,3),spot.position.toArray());
    for(const mode of ['double','float'])for(const t of [3,5,7,9,11,13,15,17]) {
      const [before,after]=flowerSight(sim,weatherAt(t),mode);
      assert.ok(after>=20&&(!yaw?after===25:true),JSON.stringify({compact,yaw,t,mode,before,after}));
      caps.push({before,after,yaw});
    }
    for(const mode of ['double','float','high'])for(const t of [3,7,11,15]) {
      const row=measure(sim,density,weatherAt(t),mode);
      assert.ok(row.after===row.rays,JSON.stringify({compact,yaw,t,mode,row}));
      views.push(row);
    }
  }
  const sum=key=>views.reduce((n,row)=>n+row[key],0);
  const sweep={views:views.length,rays:sum('rays'),radial:sum('radial'),after:sum('after'),
    minClear:Math.min(...views.map(row=>row.after))};
  assert.ok(sweep.after>sweep.radial);
  const blossoms={views:caps.length,rays:caps.length*25,before:caps.reduce((s,v)=>s+v.before,0),
    after:caps.reduce((s,v)=>s+v.after,0),minClear:Math.min(...caps.map(v=>v.after)),
    blockedApproach:caps.filter(v=>v.yaw===0&&!v.before).length};
  assert.ok(blossoms.after>blossoms.before);
  if(compact)assert.ok(blossoms.blockedApproach>0);
  const initial=contact.w;
  place(-70,-16,.2,.12,6,1);
  assert.ok(contact.w>0&&contact.w<initial);
  step(40);
  assert.equal(contact.w,0);
  place(-55.8,-31.1,0,.12,6,25);
  assert.ok(contact.w>.99);
  actor.dispose();pets.dispose();
  assert.equal(contact.w,0);
  profiles.push({compact,phases,sweep,blossoms});
}
console.log(JSON.stringify({ok:true,profiles}));
