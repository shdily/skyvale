// Numerical probe of the shipped sky and air shaders. Node 24+, no GL, browser,
// canvas, screenshot or renderer. From web:
//   node --single-threaded scripts/qa/cloud-lighting.mjs --report before.json
//   node --single-threaded scripts/qa/cloud-lighting.mjs --compare before.json --report after.json
// --root <web> selects a source tree. --sky <sky.ts> and --atlas <cumulus.ts>
// can mix two real revisions to isolate lighting from density-field changes.
// --views W06-away,W06-sun limits iteration to selected views. --samples N
// sets the paired body-ray budget per view. --disc-only checks transmission
// at the projected solar disc without sampling cloud bodies or silhouettes.
// Only statistics leave the process. No framebuffer or reference images are read.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as T from 'three';

const arg = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name)+1] : undefined;
const src = arg('--root') ? pathToFileURL(resolve(arg('--root'),'src')+'/') : new URL('../../src/',import.meta.url);
const {displayPigment}=await import(new URL('../scripts/qa/regression/display-pigment.mjs',src));
const read = url => readFileSync(new URL(url),'utf8');
const three = import.meta.resolve('three');
registerHooks({
  resolve(id,ctx,next) {
    if (id==='three') return {url:three,shortCircuit:true};
    if (!id.startsWith('@/') && !(ctx.parentURL?.startsWith(src.href) && id.startsWith('.'))) return next(id,ctx);
    const u=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if (existsSync(new URL(u.href+'.ts'))) u.pathname+='.ts';
    return {url:u.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    for(const [file,option] of [['sky','--sky'],['cumulus','--atlas']]) {
      if(url===new URL('world/render/painterly/'+file+'.ts',src).href && arg(option))
        return {format:'module-typescript',shortCircuit:true,source:readFileSync(arg(option),'utf8')};
    }
    // Use the production regionalLook and actual GLSL chunk. Skip the unrelated
    // scene classes with TS parameter properties unsupported by Node strip mode.
    if (url.endsWith('/regionalSky.ts')) return {format:'module-typescript',shortCircuit:true,
      source:read(url).split('export class RegionalSky')[0]};
    if (url.endsWith('/sunCascades.ts')) return {format:'module',shortCircuit:true,
      source:read(url).match(/export const CASCADE_REACH[^\x60]*\x60[^\x60]*\x60/)[0]};
    return next(url,ctx);
  },
});
const { createPainterlySkyMaterial,applyPainterlySkyLook }=await import('@/world/render/painterly/sky');
const { regionalLook }=await import('@/world/render/regionalSky');
const { painterlyAir,EVENING }=await import('@/world/render/painterly/air');
const look = time => regionalLook('light','start',
  {weather:time==='dusk'?'sunset':time==='storm'?'storm':'clear',weight:1},time==='storm'?'day':time);
const material=createPainterlySkyMaterial(look('dusk')), air=painterlyAir();
const mix=(a,b,t)=>a+(b-a)*t, clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>T.MathUtils.smoothstep(x,a,b);
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const unit=a=>{const len=Math.sqrt(dot(a,a));return a.map(x=>x/(len||1))};
const at=(v,i)=>Array.isArray(v)?v[i]:v;

// Bilinear spatial filtering and trilinear LOD on the production numerical
// density/normal field. The driver's LOD and transcendental precision may differ.
function field(texture) {
  assert.ok(texture.image.data instanceof Uint8Array && texture.format===T.RGBAFormat,'expected RGBA8 density field');
  const levels=[texture.image];
  while (levels.length<7) {
    const {width:w,height:h,data:s}=levels.at(-1);
    if (w%2 || h%2) break;
    const data=new Uint8Array(w*h);
    for (let y=0;y<h;y+=2) for (let x=0;x<w;x+=2) for (let c=0;c<4;c++) {
      const i=4*(y*w+x)+c;
      data[y*w+x*2+c]=Math.round((s[i]+s[i+4]+s[i+4*w]+s[i+4*w+4])*.25);
    }
    levels.push({width:w/2,height:h/2,data});
  }
  function sample(k,u,v) {
    const {width:w,height:h,data}=levels[k], x=u*w-.5,y=v*h-.5,i=Math.floor(x),j=Math.floor(y);
    const row=z=>clamp(z,0,h-1)*w, col=z=>texture.wrapS===T.RepeatWrapping?((z%w)+w)%w:clamp(z,0,w-1);
    const a=row(j),b=row(j+1),l=col(i),r=col(i+1),out=[];
    for (let c=0;c<4;c++) out.push(mix(
      mix(data[(a+l)*4+c],data[(a+r)*4+c],x-i),
      mix(data[(b+l)*4+c],data[(b+r)*4+c],x-i),y-j)/255);
    return out;
  }
  return ([u,v],dx,dy)=>{
    const footprint=d=>Math.hypot(d[0]*levels[0].width,d[1]*levels[0].height);
    const lod=dx&&dy?clamp(Math.log2(Math.max(footprint(dx),footprint(dy))),0,levels.length-1):0;
    const l=Math.floor(lod),a=sample(l,u,v);
    if (l===lod) return a;
    const b=sample(l+1,u,v);
    return a.map((x,i)=>mix(x,b[i],lod-l));
  };
}

// Interpret just the numeric expression and control-flow subset used by the
// production shaders. Unsupported syntax is an error, never a cached colour.
// No generated JS, shader compiler or duplicate cloud model.
const zip=(op,a,b,c)=>{
  if (!Array.isArray(a)&&!Array.isArray(b)&&!Array.isArray(c)) return op(a,b,c);
  const n=a?.length||b?.length||c?.length;
  const out=new Array(n);
  for(let i=0;i<n;i++)out[i]=op(at(a,i),at(b,i),at(c,i));
  return out;
};
const scalar={
  '+':(x,y)=>x+y,'-':(x,y)=>x-y,'*':(x,y)=>x*y,'/':(x,y)=>x/y,
  '<':(x,y)=>x<y,'>':(x,y)=>x>y,'<=':(x,y)=>x<=y,'>=':(x,y)=>x>=y,
  '==':(x,y)=>x===y,'!=':(x,y)=>x!==y,'&&':(x,y)=>x&&y,'||':(x,y)=>x||y,
  max:(x,y)=>Math.max(x,y),min:(x,y)=>Math.min(x,y),floor:Math.floor,fract:x=>x-Math.floor(x),
  abs:Math.abs,sin:Math.sin,cos:Math.cos,sqrt:Math.sqrt,pow:Math.pow,exp:Math.exp,exp2:x=>2**x,
  inversesqrt:x=>1/Math.sqrt(x),
  step:(x,y)=>Number(y>=x),sign:Math.sign,atan:(y,x)=>x===undefined?Math.atan(y):Math.atan2(y,x),
  clamp,mix,smoothstep:smooth,mod:(x,y)=>x-y*Math.floor(x/y),
};
function binary(op,a,b) {
  if (a?.mat && op==='*') return [a.mat[0]*b[0]+a.mat[2]*b[1],a.mat[1]*b[0]+a.mat[3]*b[1]];
  return zip(scalar[op],a,b);
}
const intrinsic={
  normalize:unit,dot,length:a=>Math.sqrt(dot(a,a)),cross:([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a],
  mat2:(...mat)=>({mat}),textureGrad:(sample,...args)=>sample(...args),texture2D:(sample,p)=>sample(p),
  texture:(sample,p)=>sample(p),float:Number,int:Math.trunc,
};
const components={x:0,r:0,y:1,g:1,z:2,b:2,w:3,a:3};
const precedence={'||':1,'&&':2,'==':3,'!=':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6};

// The four unchanged lattice helpers dominate scalar evaluation. Their closed
// forms are used only for this exact source. Changed GLSL falls back to the
// interpreter, including when just one of the noise constants is edited.
const digest=x=>createHash('sha256').update(x).digest('hex');
function accelerateNoise(s,fn) {
  const code=s.slice(s.indexOf('float h2('),s.indexOf('float fringe(')).replace(/\s+/g,'');
  if(digest(code)!=='b522885915780c12607c1b3ff139ed778b0b865f74130d3b7ef64ed667239260')return;
  const h=(i,j)=>scalar.fract(Math.sin(i*127.1+j*311.7)*43758.5453);
  function noise(x,y,period) {
    let i=Math.floor(x);
    const j=Math.floor(y),u=smooth(0,1,x-i),v=smooth(0,1,y-j);
    if(period)i-=Math.floor((i+.5)/period)*period;
    const k=i+1>=period?0:i+1;
    if (period) return mix(mix(h(i,j),h(i,j+1),v),mix(h(k,j),h(k,j+1),v),u)-.5;
    return mix(mix(h(i,j),h(k,j),u),mix(h(i,j+1),h(k,j+1),u),v);
  }
  const fast={
    n2:(_,[[x,y]])=>noise(x,y),
    bankNoise:(_,[[x,y],n])=>noise(x,y,n),
    fbm:(_,[[x,y]])=>{
      let total=0;
      for(let i=1;i<=5;i++){total+=noise(x,y)/2**i;x=x*2.03+7.1;y=y*2.03+7.1}
      return total;
    },
  };
  for(const [name,func] of Object.entries(fast)) {
    for (const p of [[-.73,1.21],[36.4,-1.5],[1.6,11.03]]) {
      const args=[p,37];
      assert.ok(Math.abs(fn[name]({},args)-func({},args))<1e-9,name);
    }
  }
  Object.assign(fn,fast);
}

function shader(source) {
  const cleaned=source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*/g,'');
  const tokens=cleaned.match(/(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|[+\-*/!<>=]=|\+\+|&&|\|\||[^\s]/g);
  const functions=Object.create(null), constants=[], types=new Set(['bool','float','int','vec2','vec3','vec4','mat2']);
  let k=0;
  const peek=()=>tokens[k], take=name=>peek()===name && (++k>0);
  function need(name) {
    if(!take(name))throw Error('Expected '+name+' near '+tokens.slice(k-4,k+8).join(' '));
  }
  function call(name,args,site) {
    if (/^vec[234]$/.test(name)) {
      const n=+name[3];
      return s=>{
        const values=args.flatMap(f=>f(s));
        return values.length===1?new Array(n).fill(values[0]):values.slice(0,n);
      };
    }
    if (['dFdx','dFdy','fwidth'].includes(name)) return s=>{
      const x=args[0](s), trace=s.$;
      if(trace.save) trace.save[site]=x;
      const base=trace.origin?.[site]??x;
      const delta=side=>binary('/',binary('-',side?.[site]??base,base),trace.step||1);
      if(name==='dFdx')return delta(trace.x);
      if(name==='dFdy')return delta(trace.y);
      return zip((a,b)=>Math.abs(a)+Math.abs(b),delta(trace.x),delta(trace.y));
    };
    if (scalar[name]) return s=>zip(scalar[name],args[0](s),args[1]?.(s),args[2]?.(s));
    if (intrinsic[name]) return s=>intrinsic[name](...args.map(f=>f(s)));
    return s=>{
      if(!functions[name]) throw Error('Unknown GLSL call '+name);
      return functions[name](s.$,args.map(f=>f(s)));
    };
  }
  function expression(min=0) {
    let left;
    const t=tokens[k++];
    if(t==='(') {left=expression();need(')');}
    else if(t==='-'||t==='!') {
      const operand=expression(7);
      left=t==='-'?s=>binary('*',-1,operand(s)):s=>!operand(s);
    } else if(!isNaN(+t)) left=()=>+t;
    else if(take('(')){
      const args=[];
      if(!take(')')) {do{args.push(expression())}while(take(','));need(')');}
      left=call(t,args,k);
    } else left=s=>{
      const v=s[t]??s.$.uniforms[t];
      if(v===undefined)throw Error('Missing GLSL input '+t);
      return v;
    };
    while(take('.')){
      const fields=[...tokens[k++]].map(c=>components[c]),base=left;
      left=fields.length===1?s=>base(s)[fields[0]]:s=>{const a=base(s);return fields.map(i=>a[i])};
    }
    while(precedence[peek()]>=min){
      const op=tokens[k++],a=left,b=expression(precedence[op]+1);
      left=s=>binary(op,a(s),b(s));
    }
    if(!min && take('?')){
      const test=left,a=expression();need(':');const b=expression();left=s=>test(s)?a(s):b(s);
    }
    return left;
  }
  function statement() {
    if(take('{')){
      const body=[];while(!take('}'))body.push(statement());
      return s=>{for(const line of body){const r=line(s);if(r!==undefined)return r}};
    }
    if(take('if')){
      need('(');const test=expression();need(')');
      const yes=statement(),no=take('else')?statement():null;
      return s=>test(s)?yes(s):no?.(s);
    }
    if(take('for')) {
      need('(');const start=statement(),test=expression();need(';');const id=tokens[k++];
      need('++');need(')');const loop=statement();
      return s=>{start(s);for(let n=0;test(s);n++,s[id]++){if(n>=64)throw Error('Unexpected shader loop');loop(s)}};
    }
    if(take('return')) {const r=expression();need(';');return r;}
    take('const');
    if(types.has(peek()))k++;
    const assigns=[];
    do{
      const id=tokens[k++],index=take('.')?components[tokens[k++]]:undefined;
      if(peek()===';'||peek()===',')continue;
      const op=tokens[k++];
      if(!['=','+=','-=','*=','/='].includes(op))throw Error('Unsupported assignment '+id+' '+op);
      const read=expression();
      assigns.push(s=>{
        const v=read(s),prev=index===undefined?s[id]:s[id][index];
        const value=op==='='?v:binary(op[0],prev,v);
        if(index===undefined)s[id]=value;else{s[id]=s[id].slice();s[id][index]=value}
      });
    }while(take(','));
    need(';');return s=>{for (const assign of assigns)assign(s)};
  }
  while(k<tokens.length) {
    if(take('varying')||take('uniform')){while(!take(';')){if(++k>=tokens.length)throw Error('Invalid declaration')}continue}
    if(peek()==='const'){constants.push(statement());continue}
    k++;
    const name=tokens[k++],params=[];need('(');
    if(!take(')')){
      do{k++;params.push(tokens[k++])}while(take(','));
      need(')');
    }
    const body=statement();
    functions[name]=(state,args)=>{
      const local={$:state};
      for(let i=0;i<params.length;i++)local[params[i]]=args[i];
      const result=body(local);
      return name==='main'?local.gl_FragColor:result;
    };
  }
  accelerateNoise(cleaned,functions);
  return (uniforms,name='main',args=[],derivatives={})=>{
    const state={uniforms,...derivatives};
    if(constants.length){const fixed={$:state};for(const set of constants)set(fixed);delete fixed.$;Object.assign(uniforms,fixed)}
    return functions[name](state,args);
  };
}

const sky=shader(material.fragmentShader);
const fog=shader(EVENING.split('float airDistance(')[0]);
const atlas=field(material.uniforms.uCloudAtlas.value);
function decode(u) {
  return Object.fromEntries(Object.entries(u).map(([k,p])=>{
    if(p.value?.isTexture)assert.equal(k,'uCloudAtlas','unhandled texture '+k);
    return [k,p.value?.isTexture?atlas:p.value?.toArray?.()??p.value];
  }));
}

// AgX applied to isolated sky radiance, excluding vegetation, light shafts
// and bloom. Used for the RGB8 flat-patch metric, never for alpha or HDR.
function matrix(name) {
  const body=T.ShaderChunk.tonemapping_pars_fragment.split('const mat3 '+name+' = mat3(')[1].split(');')[0];
  const values=[...body.matchAll(/vec3\(([^)]+)\)/g)].flatMap(m=>m[1].split(',').map(v=>Number(v.replace(/\s/g,''))));
  assert.equal(values.length,9);
  return new T.Matrix3().fromArray(values);
}
const inset=matrix('AgXInsetMatrix').multiply(matrix('LINEAR_SRGB_TO_LINEAR_REC2020'));
const outset=matrix('AgXOutsetMatrix'),srgb=matrix('LINEAR_REC2020_TO_LINEAR_SRGB');
function display(c,x,y,vibrance=1) {
  const r2=(x-.5)**2+(y-.5)**2;
  const p=new T.Vector3(...c).multiplyScalar(.94*(1.28-.36*r2*r2)).applyMatrix3(inset);
  for (const k of ['x','y','z']) {
    const a=clamp((Math.log2(Math.max(p[k],1e-10))+12.47393)/16.5);
    p[k]=15.5*a**6-40.14*a**5+31.96*a**4-6.868*a**3+.4298*a*a+.1191*a-.00232;
  }
  p.applyMatrix3(outset);
  p.fromArray(p.toArray().map(v=>Math.max(0,v)**2.2)).applyMatrix3(srgb).clampScalar(0,1);
  const rgb=displayPigment(p.toArray(),vibrance);
  return new T.Color(...rgb).convertLinearToSRGB().toArray().map(v=>Math.round(v*255));
}

const round=x=>Number(x.toFixed(5));
const mean=a=>a.length?round(a.reduce((s,x)=>s+x,0)/a.length):null;
const fraction=(a,p)=>mean(a.map(x=>Number(p(x))));
function stats(values) {
  if(!values.length)return null;
  const a=values.slice().sort((a,b)=>a-b),p=t=>round(a[Math.round((a.length-1)*t)]);
  return {lo:p(0),p10:p(.1),p50:p(.5),p90:p(.9),hi:p(1),mean:mean(a)};
}
function fogProfile() {
  const u=decode(air.uniforms);
  function transmission(d,y) {
    const [column]=fog({...u,cameraPosition:[0,y,0]},'airColumn',[d,y]);
    return Math.exp(-column*u.uAirK);
  }
  return [2,12,90].map(altitude=>{
    const T=report.distance.map(m=>round(transmission(m,altitude)));
    assert.ok(T.every((v,i)=>v>0&&v<=1&&(!i||v<T[i-1])),'air transmittance '+altitude);
    let low=0,high=1500;
    for(let i=0;i<19;i++) {
      const m=(low+high)/2;
      if(transmission(m,altitude)>.5)low=m;else high=m;
    }
    assert.ok(high<1500,'50% distance exceeds range');
    return {altitude,T,halfMetres:round(high)};
  });
}

// Samples are pairs of directions, not a raster. Compare 6 physical pixels
// along alternating axes. Trace the two nearby rays for finite differences.
const W=1920,H=1080,step=6,FOV=49;
const count=Number(arg('--samples')||160);
assert.ok(Number.isInteger(count)&&count>=64&&count<=4096);
const discOnly=process.argv.includes('--disc-only');
const selected=arg('--views')?.split(',');
const views=[
  ['W06-away','dusk',[5.5,3.6,8],12],
  ['W06-sun','dusk',[-17,1.1,-5.3],12],
  ['W06-drift','dusk',[-17,1.1,-5.3],54],
  ['day-sun','day',1,0],['day-away','day',-1,0],
  ['dawn-sun','dawn',1,12],['dawn-away','dawn',-1,12],
  ['storm','storm',1,12],
].filter(([id])=>!selected||selected.includes(id));
if(selected)assert.equal(views.length,selected.length,'unknown or duplicate --views entry');
const report={version:1,source:{sky:digest(material.fragmentShader),atlas:digest(material.uniforms.uCloudAtlas.value.image.data),
  air:digest(EVENING),three:T.REVISION},distance:[20,60,150,300,600,1000],settings:{W,H,FOV,step,count,views,discOnly},
  values:'Linear isolated sky. RGB8 uses AgX and vibrance 1 without bloom or shafts. Fog T = exp(-column * extinction).',
  metrics:{partial:'0.10 < alpha < 0.80',opaque:'alpha > 0.95',core:'both alphas > 0.70',
    flatCore:'fraction of 6px core pairs with max absolute RGB8 difference <= 2',
    orange:'HDR red > 1.15, red > 1.38 green, green > 1.28 blue',
    rim:'horizontal crossing at alpha = 0.5, 6px to each side',
    hot:'rim luminance exceeds both +/-18px neighbours by > 0.12'},
  approximation:'CPU double arithmetic, spatial differences and bilinear/trilinear field sampling. No GPU readback.',
  fog:{},views:{}};

// Locate the half-absorption crossing rather than guessing that an arbitrary
// ray is a silhouette. The same 6px cross-section is used on either side.
function rims(sample) {
  const hits=[];
  for (let row=0;row<7;row++) {
    let last;
    for(let i=0;i<=19;i++) {
      const x=.02+.96*i/19,y=.11+row*.137;
      const p=sample(x,y);
      if (p&&last&&(last.a<.5)!==(p.a<.5)) {
        let a=last.x,b=x;
        for(let j=0;j<6;j++) {
          const m=(a+b)*.5,r=sample(m,y);
          if(!r)break;
          if((r.a<.5)===(last.a<.5))a=m;else b=m;
        }
        const mid=(a+b)*.5,dx=(p.a>last.a?1:-1)*step/W;
        const left=sample(mid-dx,y),right=sample(mid+dx,y),centre=sample(mid,y);
        const inner=sample(mid+3*dx,y),outer=sample(mid-3*dx,y);
        if(centre&&left&&right&&inner&&outer&&right.a>=left.a) {
          const rim=[left,centre,right].reduce((a,b)=>b.l>a.l?b:a);
          hits.push({delta:right.a-left.a,orange:rim.orange,luma:rim.l,
            overshoot:rim.l-Math.max(inner.l,outer.l),redBias:rim.r-rim.g});
        }
      }
      last=p;
    }
  }
  return {n:hits.length,orange:fraction(hits,p=>p.orange),alphaStep:stats(hits.map(p=>p.delta)),
    hot:fraction(hits,p=>p.overshoot>.12),excess:stats(hits.map(p=>p.overshoot)),
    luma:stats(hits.map(p=>p.luma)),redBias:stats(hits.map(p=>p.redBias))};
}
function point(c) {
  const [r,g,blue,a]=c;
  return {r,g,blue,a,l:.2126*r+.7152*g+.0722*blue,orange:r>1.15&&r>1.38*g&&g>1.28*blue};
}

function survey(id,time,axis,travel) {
  const env=look(time);
  applyPainterlySkyLook(material,env);
  air.applyLook(env);
  const u=decode(material.uniforms);
  u.uCloudDrift=[.86*travel,.5*travel];
  u.uTime=travel/.90;
  if(!report.fog[time])report.fog[time]=fogProfile();
  const cam=new T.PerspectiveCamera(FOV,W/H,.5,1500),sun=env.sunDir.clone();
  const direction=Array.isArray(axis)?axis:[axis*sun.x,.38,axis*sun.z];
  cam.lookAt(...direction);
  cam.updateMatrixWorld();
  const toward=cam.getWorldDirection(new T.Vector3()).dot(sun);
  const uv=sun.clone().multiplyScalar(1000).project(cam).toArray().slice(0,2).map(v=>v*.5+.5);
  const atView=(x,y)=>new T.Vector3(x*2-1,y*2-1,.5).unproject(cam).normalize().toArray();
  function read(d,trace) {
    u.vDir=d;
    const c=sky(u,'main',[],trace);
    if(c.length!==4||!c.every(Number.isFinite)||c[3]<-1e-6||c[3]>1.000001)throw Error(id+' invalid RGBA '+c);
    return c;
  }
  const disc=[];
  if (toward>0&&uv.every(q=>q>0&&q<1)) {
    for(let i=0,dx=.014,dy=0;i<32;i++) {
      const r=Math.sqrt((i+.5)/32);
      disc.push(1-read(atView(uv[0]+r*dx*H/W,uv[1]+r*dy))[3]);
      [dx,dy]=[-.737369*dx-.675490*dy,.675490*dx-.737369*dy];
    }
  }
  const light={sun:env.sunDir.toArray().map(round),sunUV:toward>0?uv.map(round):null,solarT:stats(disc)};
  if(discOnly)return light;
  const points=[];
  for(let i=1;i<=count;i++) {
    // A fixed low-discrepancy sequence; same world rays in every revision.
    const x=.015+.97*scalar.fract(i*.7548776662),y=.015+.97*scalar.fract(i*.569840291);
    const d=atView(x,y),mu=dot(d,u.uSunDir);
    if(d[1]<.025 || mu>.997)continue; // no ground or central solar disc
    const dx=atView(x+step/W,y),dy=atView(x,y+step/H);
    const X={},Y={},A={};
    read(dx,{save:X});read(dy,{save:Y});
    const c=read(d,{x:X,y:Y,step,save:A});
    const b=read(i%2?dx:dy,{x:X,y:Y,step,origin:A});
    const rgb=display(c,x,y),near=display(b,x+(i%2?step/W:0),y+(i%2?0:step/H));
    const delta=Math.max(...rgb.map((v,j)=>Math.abs(v-near[j])));
    const p=point(c),da=Math.abs(p.a-b[3]);
    points.push({...p,da,delta,body:Math.min(p.a,b[3])>.70,
      edge:da>.065&&Math.max(p.a,b[3])>.18});
  }
  const rim=rims((x,y)=>{
    const d=atView(x,y);
    if(d[1]<.025||dot(d,u.uSunDir)>.997)return null;
    return {x,...point(read(d))};
  });
  const body=points.filter(p=>p.body),edges=points.filter(p=>p.edge),cloud=points.filter(p=>p.a>.18);
  const by=(points,k)=>stats(points.map(p=>p[k]));
  assert.ok(points.length>count*.4,id+' too little visible sky');
  return {...light,
    rim,n:points.length,cloud:cloud.length,core:body.length,edges:edges.length,
    alpha:by(points,'a'),opaque:fraction(points,p=>p.a>.95),partial:fraction(points,p=>p.a>.10&&p.a<.8),
    rgb:['r','g','blue'].map(k=>by(points,k)),luma:by(points,'l'),coreLuma:by(body,'l'),
    // Only compare flatness inside dense cloud, never over empty sky.
    flatCore:fraction(body,p=>p.delta<=2),coreDelta:by(body,'delta'),edgeAlpha:by(edges,'da'),
    abrupt:fraction(points,p=>p.da>.55),orangeCloud:fraction(cloud,p=>p.orange),orangeEdge:fraction(edges,p=>p.orange),
    warmCore:fraction(body,p=>p.r>p.blue*1.5),coldCore:fraction(body,p=>p.blue>p.r*1.1)};
}
// Other CPU probes reuse the exact material, atlas and display transform.
export {sky,display,decode,material,look,applyPainterlySkyLook,stats,dot,shader,rims,point};

function validate(r) {
  const v=r.views;
  if(v['W06-away'])assert.equal(v['W06-away'].sunUV,null);
  if(v['W06-sun'])assert.ok(v['W06-sun'].sunUV.every((a,i)=>Math.abs(a-[.63989,.70682][i])<.001));
  for(const [id,row] of Object.entries(v)){
    if(row.solarT)assert.ok(row.solarT.lo>=0&&row.solarT.hi<=1,id+' solar transmission bounds');
    if(discOnly)continue;
    assert.ok(row.cloud>0&&row.core>0,id+' lost cloud bodies');
    assert.ok(row.alpha.hi>.5&&row.alpha.lo>=0&&row.alpha.hi<=1,id+' alpha range');
    assert.ok(row.luma.p90>row.luma.p10&&row.coreLuma.hi>row.coreLuma.lo,id+' luminance range');
    if(id!=='storm')assert.ok(row.alpha.lo<.5,id+' sky fully obscured');
  }
  if(!discOnly&&v['day-sun']&&v.storm)assert.ok(v['day-sun'].luma.p50>v.storm.luma.p50,'weather separation');
  for(const [id,rows] of Object.entries(r.fog))
    assert.ok(rows[0].halfMetres<rows[2].halfMetres,id+' valley vs altitude');
}
function compare(before,after) {
  assert.equal(before.version,after.version,'same sampler version required');
  assert.deepEqual(before.settings,after.settings,'sample sets must match');
  const minus=(a,b)=>a==null||b==null?null:round(a-b);
  const contrast=p=>minus(p.coreLuma?.p90,p.coreLuma?.p10);
  const delta={source:before.source,views:{},fog:{}};
  for(const [id,row] of Object.entries(after.views)){
    const old=before.views[id];
    if(discOnly){delta.views[id]={solarT:minus(row.solarT?.mean,old.solarT?.mean)};continue}
    delta.views[id]={flatCore:minus(row.flatCore,old.flatCore),partial:minus(row.partial,old.partial),
      opaque:minus(row.opaque,old.opaque),coreContrast:minus(contrast(row),contrast(old)),
      cloudOrange:minus(row.orangeCloud,old.orangeCloud),rimOrange:minus(row.rim.orange,old.rim.orange),
      rimAlphaStep:minus(row.rim.alphaStep?.p50,old.rim.alphaStep?.p50),
      rimHot:minus(row.rim.hot,old.rim.hot),solarT:minus(row.solarT?.mean,old.solarT?.mean)};
  }
  for(const [id,rows] of Object.entries(after.fog))
    delta.fog[id]=rows.map((row,i)=>minus(row.halfMetres,before.fog[id][i].halfMetres));
  return delta;
}
assert.deepEqual(display([.03,.18,.60],.5,.5,0),[60,148,212],'installed AgX conversion');
assert.deepEqual(display([.03,.18,.60],.5,.5),[34,155,228],'default display vibrance');
if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)) {
  for(const args of views)report.views[args[0]]=survey(...args);
  material.dispose();
  validate(report);
  const invariant=compare(report,report);
  assert.ok(Object.values(invariant.views).every(row=>Object.values(row).every(v=>v===0||v===null)));

  if (arg('--compare')) {
    report.afterMinusBefore=compare(JSON.parse(readFileSync(arg('--compare'),'utf8')),report);
    console.log('After minus before',JSON.stringify(report.afterMinusBefore.views));
  }

  const concise=p=>({n:p.n,core:p.core,edges:p.edges,partial:p.partial,opaque:p.opaque,flat:p.flatCore,
    orange:p.orangeCloud,rimN:p.rim.n,rimOrange:p.rim.orange,rimStep:p.rim.alphaStep?.p50,hot:p.rim.hot,
    luminance:[p.coreLuma?.p10,p.coreLuma?.p90],solarT:p.solarT?.mean});
  for(const [id,row] of Object.entries(report.views))console.log(id,JSON.stringify(discOnly?row:concise(row)));
  console.log('50% transmittance in metres at 2/12/90m',Object.fromEntries(Object.entries(report.fog).map(([k,v])=>[k,v.map(x=>x.halfMetres)])));
  if(arg('--report')) {
    if(arg('--compare'))assert.notEqual(resolve(arg('--compare')),resolve(arg('--report')),'keep the earlier measurement');
    writeFileSync(arg('--report'),JSON.stringify(report,null,2)+'\n');
  }
}
