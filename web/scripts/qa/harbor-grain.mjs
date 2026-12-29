// node --single-threaded --experimental-transform-types scripts/qa/harbor-grain.mjs
// CPU only. Sample the assembled harbor's opaque surfaces at the actual
// travel camera. No browser, shader compiler, image files or GL context.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.') || id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  }
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));
globalThis.window=new EventTarget();
// The landmark constructor requests a shared glow sprite. Geometry checks
// don't sample it, so give it the same inert canvas as harbor-assembly.
globalThis.document={
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),
};
const {GrandWorldLandmarks}=await load('GrandWorldLandmarks');
const {GroundTravelController}=await load('GroundTravelController');
const {renderedGround}=await load('renderedGround');
const {WATER_LEVEL}=await load('waterLevel');

const width=1920,height=1080,stride=4;
const camera=new THREE.PerspectiveCamera(49,width/height,.1,1500);
const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
  visibleGround:renderedGround()});

// Resolve occlusion among the pier, rigging, ships and masonry. Retain only
// the nearest visible board's local axes and their per-pixel derivatives.
function samples(group) {
  const count=width*height/(stride*stride);
  const depth=new Float64Array(count), picks=new Map();
  const clip=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const point=new THREE.Vector4(), instance=new THREE.Matrix4();
  function project(mesh,model) {
    const g=mesh.geometry,{position,pieceCoord,pieceExtent}=g.attributes;
    const deck=mesh.name==='landmark-harborDeck' && mesh.parent===group;
    const corners=new Float64Array(position.count*4);
    for(let i=0;i<position.count;i++) {
      point.set(position.getX(i),position.getY(i),position.getZ(i),1).applyMatrix4(model);
      const above=point.y-WATER_LEVEL;
      point.applyMatrix4(clip);
      const inv=1/point.w;
      corners[i*4]=(1+point.x*inv)*width*.5;
      corners[i*4+1]=(1-point.y*inv)*height*.5;
      corners[i*4+2]=inv;
      corners[i*4+3]=above*inv;
    }
    const indices=g.index?.array;
    for(let i=0;i<(indices?.length??position.count);i+=3) {
      const a=4*(indices?indices[i]:i),b=4*(indices?indices[i+1]:i+1),c=4*(indices?indices[i+2]:i+2);
      const A=corners[a+2],B=corners[b+2],C=corners[c+2];
      if(Math.min(A,B,C)<=0)continue;
      const ax=corners[a],ay=corners[a+1],bx=corners[b],by=corners[b+1],cx=corners[c],cy=corners[c+1];
      const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
      if(Math.abs(det)<1e-8)continue;
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)/stride))*stride;
      const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy)/stride))*stride;
      const x1=Math.min(width-1,Math.max(ax,bx,cx)),y1=Math.min(height-1,Math.max(ay,by,cy));
      if(x0>x1 || y0>y1)continue;
      const ux=(cy-ay)/det,uy=(ax-cx)/det,vx=(ay-by)/det,vy=(bx-ax)/det;
      for(let y=y0;y<=y1;y+=stride)for(let x=x0;x<=x1;x+=stride) {
        const u=(x-ax)*ux+(y-ay)*uy,v=(x-ax)*vx+(y-ay)*vy,w=1-u-v;
        if(Math.min(u,v,w)<0)continue;
        const k=(y*width/stride+x)/stride,inv=w*A+u*B+v*C;
        if(inv<=depth[k] || w*corners[a+3]+u*corners[b+3]+v*corners[c+3]<0)continue;
        depth[k]=inv;
        if(!deck){picks.delete(k);continue;}
        const h=Array.from(pieceExtent.array.subarray(a,a+3)),seed=pieceExtent.array[a+3];
        const coord=h.map((_,j)=>{
          const p=pieceCoord.array[a/4*3+j],q=pieceCoord.array[b/4*3+j],r=pieceCoord.array[c/4*3+j];
          const value=(w*A*p+u*B*q+v*C*r)/inv;
          const du=(B*(q-value)-A*(p-value))/inv,dv=(C*(r-value)-A*(p-value))/inv;
          return [value,ux*du+vx*dv,uy*du+vy*dv];
        });
        picks.set(k,{h,seed,coord});
      }
    }
  }
  group.traverse(mesh=>{
    if(!mesh.isMesh || mesh.material.transparent)return;
    if(!mesh.isInstancedMesh)return project(mesh,mesh.matrixWorld);
    for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,instance);
      project(mesh,instance.premultiply(mesh.matrixWorld));
    }
  });
  return picks;
}

const fract=x=>x-Math.floor(x);
const mix=(a,b,t)=>a+(b-a)*t;
function smooth(a,b,x) {
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
// Approximate highp shader arithmetic. GPU transcendental results can vary.
const f32=Math.fround;
const hash=x=>fract(f32(f32(Math.sin(f32(x)))*f32(43758.5453)));
const seedOf=s=>[12.9898,78.233,37.719].map(k=>hash(s*f32(k)));

// Scalar reference for the joinery board branch. Compare linear pigment
// before lighting; incident and transmitted light are unchanged.
function coordinates({h,coord},seed,dx,dy) {
  const p=coord.map(([v,x,y])=>v+x*dx+y*dy);
  const nearest=p.map((v,i)=>Math.abs(v)/Math.max(.001,h[i]));
  const face=nearest.indexOf(Math.max(...nearest)),axis=h.indexOf(Math.max(...h));
  const along=p[axis],across=p.reduce((a,v,i)=>a+(i===face||i===axis?0:v),0);
  const edge=h.map((v,i)=>v-Math.abs(p[i])).sort((a,b)=>a-b)[1];
  const pl=across/.2+seed[0]*3;
  const old=across*140+Math.sin(along*4)*2;
  const x=(along-(seed[2]-.5)*1.52*h[axis])*4.2,y=(across-(seed[0]-.5)*.22)*12;
  const knot=Math.max(0,1-x*x-y*y)*smooth(.19,.72,seed[1]);
  const curl=Math.sin(along*(2.8+2.4*seed[1])+6.283185*seed[0]);
  const phase=across*(116+40*seed[2])+6.283185*seed[1]+curl*(1.1+1.7*seed[0])+7*y*knot*knot;
  return {phase,old,knot,pl,edge};
}
function pigment(sample,seed,dx,dy) {
  const c=coordinates(sample,seed,dx,dy);
  const x=coordinates(sample,seed,dx+1,dy),y=coordinates(sample,seed,dx,dy+1);
  const footprint=k=>Math.abs(x[k]-c[k])+Math.abs(y[k]-c[k]);
  const {pl,edge,phase,old,knot}=c;
  const joint=Math.min(fract(pl),1-fract(pl));
  const dye=hash(f32(Math.floor(pl)*f32(127.1))+f32(seed[2]*50*f32(311.7)));
  const plank=.84+.30*dye,base=.9+.2*seed[1];
  const before=base*plank*(1-.4*(1-smooth(0,.07,joint)))*(.94+.08*Math.sin(old))
    *(1-.25*(1-smooth(0,.02,edge)));
  const stepPx=footprint('pl'),width=.07+Math.min(.40,.5*stepPx);
  const seam=(1-smooth(0,width,joint))*(.07/width);
  const board=mix(plank,.99,seam)*(1-.40*seam);
  const span=footprint('phase'),grain=Math.sin(phase)*(1-smooth(1,3.08,span));
  const latewood=(.5-grain*grain)*(1-smooth(.36,1.45,span));
  const bevel=.02+Math.min(.06,.45*footprint('edge'));
  const wood=base*mix(.99*.972,board,1-smooth(.14,.56,stepPx))
    *(1-.21*knot*knot*(1-smooth(.12,.46,stepPx)))
    *(1-.25*(1-smooth(0,bevel,edge))*(.02/bevel));
  const rgb=[.123,.118,.106].map(t=>wood*(.94+t*grain+.046*latewood));
  const after=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
  return {before,after,rgb,span,aliased:Math.max(Math.abs(x.old-old),Math.abs(y.old-old))>Math.PI};
}

function measure(picks) {
  const seeds=new Set(),channels=[0,0,0];
  let total=0,oldShake=0,newShake=0,aliased=0;
  const near=[];
  for(const sample of picks.values()) {
    seeds.add(sample.seed);
    const seed=seedOf(sample.seed),c=pigment(sample,seed,0,0);
    total+=c.before;
    aliased+=Number(c.aliased);
    c.rgb.forEach((value,i)=>channels[i]+=value);
    if(c.span<1)near.push(c);
    for(const [x,y] of [[.25,0],[0,.25]]) {
      const d=pigment(sample,seed,x,y);
      oldShake+=(d.before-c.before)**2;
      newShake+=(d.after-c.after)**2;
    }
  }
  const deviation=k=>{
    const m=near.reduce((sum,p)=>sum+p[k],0)/near.length;
    return Math.sqrt(near.reduce((sum,p)=>sum+(p[k]-m)**2,0)/near.length);
  };
  return {samples:picks.size,boards:seeds.size,aliasShare:aliased/picks.size,
    rmsRatio:Math.sqrt(newShake/oldShake),nearSamples:near.length,
    nearContrast:deviation('after')/deviation('before'),
    rgbDrift:channels.map(c=>c/total-1)};
}

for(const compact of [false,true]) {
  const stage=new GrandWorldLandmarks(true,compact);
  try {
    const harbor=stage.group.getObjectByName('landmarks-dawn');
    harbor.updateMatrixWorld(true);
    const deck=harbor.getObjectByName('landmark-harborDeck');
    const shader={...THREE.ShaderLib.lambert,uniforms:{}};
    deck.material.onBeforeCompile(shader);
    assert(!deck.material.vertexColors && deck.material.userData.paintFinish==='boards');
    assert(shader.fragmentShader.includes('across*(116.+40.*seed.z)+6.283185*seed.y'));
    assert(shader.fragmentShader.includes('vec3(.123,.118,.106)*grain+.046*latewood'));
    assert.match(shader.fragmentShader,/float span = fwidth\(phase\)/);
    assert.match(shader.fragmentShader,/sin\(phase\)\*\(1\.-smoothstep\(1\.,3\.08,span\)\)/);
    for(const [x,z,yaw,tilt] of [[-87,10,Math.PI/2,.11],[-101,10,2.30,-.13]]) {
      actor.restoreGroundPosition(x,z,yaw);
      actor.frameHallEntrance(tilt,6,true);
      camera.updateMatrixWorld(true);
      const result=measure(samples(harbor));
      console.log(compact?'compact':'full',x,result);
      assert(result.samples>2000 && result.boards>30 && result.nearSamples>300);
      assert(result.aliasShare>.1,'view no longer exercises the old undersampled grain');
      assert(result.rmsRatio<.85,'quarter-pixel movement still causes large brightness changes');
      assert(result.nearContrast>.85 && result.nearContrast<1.2,'near contrast changed too far');
      assert(result.rgbDrift.every(x=>Math.abs(x)<.025),'board pigment changed too far');
    }
  } finally { stage.dispose(); }
}
