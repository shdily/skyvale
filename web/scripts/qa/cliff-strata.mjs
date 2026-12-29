// Numeric CPU regression, no canvas, browser, render context or shader cache.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const files=new URL('../../src/world/render/painterly/',import.meta.url);
const source=readFileSync(new URL('ground.ts',files),'utf8');
stripTypeScriptTypes(source,{mode:'transform'});
const region=source.slice(source.indexOf('if (ridge > 0.)'),source.indexOf('// Fetch the maps'));
const rock=region.replace(/\/\/[^\n]*/g,'');
assert.match(rock,/stone = mix\(stone,mix\(bedrock,heath,/);
assert.match(source,/float footprint = length\(fwidth\(vLand\)\)/);
assert.match(source,/vec3 strata = gorgeBed\(vLand,face,/); // existing gorge path
assert.match(source,/float bed = \(vLand\.y \+ 0\.086\*vLand\.x \+ shelfWarp\*7\.5\)\/13\.0/);
assert.doesNotMatch(rock,/\b(?:gorgeBed|texture\w*|dFdx|dFdy|fwidth|fract|sin|cos|pow|aNoise3|for|while)\s*\(/);
// Previous ridge branch called one aNoise plus four inside gorgeBed.
const noiseCalls=rock.match(/\baNoise\s*\(/g)?.length??0;
assert(noiseCalls<=4);
const cape=source.slice(source.indexOf('if (vCoast > 0.0)'),source.indexOf('float gorgeX'))
  .replace(/\/\/[^\n]*/g,'');
assert.equal(cape.match(/\baNoise\s*\(/g)?.length,2);
assert.doesNotMatch(cape,/\b(?:texture\w*|fwidth|fract|sin|cos|pow|for|while)\s*\(/);
assert.match(source,/if \(ridge < 1\. && .*snow/);
assert.match(source,/streak = mix\(mix\(drift,rime,ridge\),marineGrain,vCoast\)/);

// Evaluate the actual scalar GLSL expressions up to the colour blends.
// A single scalar sun incidence substitutes for the interpolated normal dot.
const scalar=rock.slice(rock.indexOf('float north'),rock.indexOf('vec3 slate'))
  .replace('dot(.7*n+.3*face,uSun)','incidence');
assert.match(scalar,/^[\w\s.(),;=+*/-]+$/);
const names=new Set(['north','along','across','massif','fault','throwM','layer','bedTone','chips','grain',
  'rib','slab','edge','split','joint','grade','sunward','cold','warm','meadow','moss','float',
  'abs','aNoise','vec2','smoothstep','vLand','x','y','z','shelfWarp','incidence','ground','b',
  'patchTone','footprint','face','n','uClearDay']);
for(const id of scalar.match(/[a-zA-Z_]\w*/g))assert(names.has(id),id);
const evaluate=new Function('vLand','face','n','patchTone','shelfWarp','ground','footprint','incidence',
  'uClearDay','abs','aNoise','vec2','smoothstep',
  '"use strict";'+scalar.replace(/\bfloat\b/g,'const')+
  'return {layer,slab,joint,grain,warm,moss,fault,cold};');
const fract=x=>x-Math.floor(x);
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const hash=(x,y)=>fract(Math.sin(x*127.1+y*311.7)*43758.5453);
function noise([x,y]){
  const i=Math.floor(x),j=Math.floor(y),u=smooth(0,1,x-i),v=smooth(0,1,y-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}
const v2=(x,z)=>[x,z];
const headland=cape.slice(cape.indexOf('float strike'),cape.indexOf('vec3 slate'))
  .replace('dot(.7*n+.3*face,uSun)','incidence');
assert.match(headland,/^[\w\s.(),;=+*/-]+$/);
for(const id of ['strike','shift','block','seam','bed','mark','bench','grove'])names.add(id);
for(const id of headland.match(/[a-zA-Z_]\w*/g))assert(names.has(id),id);
const coast=new Function('vLand','face','n','patchTone','shelfWarp','ground','footprint','incidence',
  'bed','mark','abs','aNoise','vec2','smoothstep',
  '"use strict";'+headland.replace(/\bfloat\b/g,'const')+'return {warm,grove,seam};');
function ledge(x,y,z,span,grade,sunward){
  const patch=noise([x*.085,z*.085]),warp=noise([x*.022+31,z*.03])-.5;
  return coast({x,y,z},{y:grade},{y:grade},patch,warp,{b:.56},span,sunward,
    (y+.086*x+7.5*warp)/13,.5,Math.abs,noise,v2,smooth);
}
function sample(x,y,z,footprint=.05,grade=.76,incidence=.43){
  const patch=noise([x*.085,z*.085]),warp=noise([x*.022+31,z*.03])-.5;
  return evaluate({x,y,z},{y:grade},{y:grade},patch,warp,{b:.62},footprint,incidence,
    1,Math.abs,noise,v2,smooth);
}

// A fixed phase every 1/.28 m used to repeat down a cliff. Measure that
// component independently per vertical transect so phases cannot cancel.
function strength(line){
  const mean=line.reduce((a,b)=>a+b)/line.length;
  let x=0,y=0,total=0;
  for(let i=0;i<line.length;i++){
    const phase=2*Math.PI*.28*i*.25,v=line[i]-mean;
    x+=v*Math.cos(phase);y+=v*Math.sin(phase);total+=Math.abs(v);
  }
  return Math.hypot(x,y)/Math.max(1e-6,total);
}
let old=0,current=0,joints=0,samples=0,tiltWest=0,tiltEast=0;
const columns=96;
for(let k=0;k<columns;k++){
  const x=276+k*7.3,z=-556-53*Math.cos(k*.33);
  const a=[],b=[];
  for(let j=0;j<400;j++){
    const y=38+j*.25,v=sample(x,y,z);
    for(const h of Object.values(v))assert(Number.isFinite(h));
    const patch=noise([x*.085,z*.085]);
    const mark=smooth(.42,.57,noise([x*.29+z*.16+patch,y*.65+patch]));
    const phase=y*.28+.044*x-.066*z+patch*2.09+.054*(mark-.5)+.26*.12+.62*.63;
    a.push(smooth(.23,.74,patch*.47+.53*fract(phase+.5)));
    b.push(v.slab);
    if(v.joint>.25)joints++;
    samples++;
  }
  old+=strength(a);current+=strength(b);
  const dx=sample(x+1,80,z).layer-sample(x-1,80,z).layer;
  if(dx<-.012)tiltWest++;
  if(dx>.012)tiltEast++;
}
old/=columns;current/=columns;
assert(old>.55 && current<old*.2);
assert(tiltWest>8 && tiltEast>8);
assert(joints>samples*.008&&joints<samples*.23);
let sun=0,shade=0,green=0,snow=0,polar=0;
for(let i=0;i<256;i++){
  const x=-350+i*5,z=-240+(i%19)*4;
  const warm=sample(x,46,z,.05,.86,.82);
  const cool=sample(x,46,z,.05,.86,-.82);
  sun+=warm.warm;shade+=cool.warm;green+=cool.moss;
  snow+=sample(x,146,z,.05,.86,-.82).moss;
  polar+=sample(x,146,-572,.05,.86,.82).warm;
  assert.equal(sample(x,46,z,.05,.18).moss,0);
  const far=sample(x,91,z,2.25);
  assert.equal(far.joint,0);
  assert.equal(Math.abs(far.grain),0);
}
assert(sun>shade+80&&sun>polar+60);
assert(green>3*snow);
// Facing the sunset, a lee wall must stay cooler than a backlit lip. Only
// broad ledges hold trees. Fractures disappear before becoming subpixel.
let firs=0,seams=0;
for(let i=0;i<480;i++){
  const x=-186-i*.53,y=18+i%89,z=-111-i%80;
  const lit=ledge(x,y,z,.22,.83,.68),lee=ledge(x,y,z,.22,.83,-.34);
  assert(lit.warm>.8 && lee.warm===0);
  assert.equal(ledge(x,y,z,.22,.23,.68).grove,0);
  assert.equal(ledge(x,2,z,.22,.83,.68).grove,0);
  assert.equal(ledge(x,y,z,2,.83,.68).seam,0);
  if(lee.grove>.58)firs++;
  if(lee.seam>.34)seams++;
}
assert(firs>24 && firs<420 && seams>4);

// Inspect the colours actually compiled into both sides of the blade seam.
// A warm edge can show through the snow, but a green local maximum cannot.
const turf=readFileSync(new URL('meadowTurf.ts',files),'utf8');
assert.match(turf,/float snow=landSnow\(p,hollow\)/);
assert.match(source,/float snow = landSnow\(vLand,patchTone\)/);
assert.match(turf,/turf=mix\(turf,shale\*\(.92\+\.18\*lift\),north\)/);
assert.match(source,/soil = mix\(soil,schist,polar\)/);
assert.match(source,/moss \*= 1\.-polar/);
assert.match(source,/vec3 plane = mix\(face,n,\.78\*polar/);
const ice=readFileSync(new URL('../glacierIce.ts',files),'utf8');
const shades=(line)=>[...line.matchAll(/vec3\(([.\d]+),([.\d]+),([.\d]+)\)/g)]
  .map(m=>m.slice(1).map(Number));
const [blue,thin]=shades(ice.split('vec3 tint=mix(')[1].split(';')[0]);
assert(blue[2]>2*blue[1] && thin[2]>1.4*thin[1]);
const layers=[...shades(turf.split('vec3 driftSnow(')[1].split('}')[0]),
  ...shades(turf.split('vec3 shale=mix(')[1].split(';')[0]),
  ...shades(source.split('vec3 schist = mix(')[1].split(';')[0])];
assert.equal(layers.length,6);
for(const [r,g,b] of layers){
  assert(Math.min(r,b)<g && g<Math.max(r,b));
  assert(Math.max(r,g,b)<.72);
}

// Far elevations replace the inner field entirely north of -535 m.
// Exercise the real grade, including the landing and the two glacial ribs.
const tree=new URL('../../src/world/',import.meta.url);
const hooks=registerHooks({
  resolve(id,context,next){
    if(!context.parentURL?.startsWith(tree.href)||!id.startsWith('.'))return next(id,context);
    return {url:new URL(id+'.ts',context.parentURL).href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(tree.href)||!url.endsWith('.ts'))return next(url,ctx);
    return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8'))};
  },
});
const {gradeFrontier:height}=await import(new URL('render/frontierRelief.ts',tree));
hooks.deregister();
for(const x of [225,230,235])for(const z of [-550,-557,-564,-571])assert.equal(height(x,z,0),57);
const west=height(210,-652,0),gap=height(225,-652,0),east=height(240,-666,0);
assert(west-gap>24 && east-gap>20);
assert(west>height(210,-666,0)+7 && east>height(240,-652,0)+7);
// Hold the input height constant to isolate the oblique break above the
// conifers. Test the notch against both arms of the ridge across grades.
for(const base of [20,40,70,90]){
  const notch=height(-293,-152,base);
  assert(height(-302,-146,base)>notch+16 && height(-287,-159,base)>notch+14);
}
console.log('PASS cliff strata', {noiseCalls,samples,old:+old.toFixed(4),current:+current.toFixed(4),
  joints,tiltWest,tiltEast,firs,seams,fjord:[west,gap,east].map(Math.round),
  sun:+(sun/256).toFixed(3),shade:+(shade/256).toFixed(3),
  moss:+(green/256).toFixed(3),frostMoss:+(snow/256).toFixed(3)});
