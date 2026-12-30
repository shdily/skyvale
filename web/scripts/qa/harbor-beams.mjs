// From web/ on Node 24. No renderer, browser or graphics context.
// node --single-threaded --experimental-transform-types scripts/qa/harbor-beams.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

// The original 22 supports in insertion order. Five longitudinal beams
// carry the two walks. Seventeen transverse caps rest on the piles.
function supports({HARBOR_MAIN_PLANKS:m,HARBOR_SIDE_PLANKS:s}){
  const y=-1.35+1.55, main=y-.065, side=y-.085, turn=Math.PI/2;
  return [
    [[.38,.28,Math.abs(m.step)*(m.count-1)+.42],
      [-2.36,0,2.36].map(d=>[m.start+m.step*(m.count-1)*.5,main-.14,m.centerZ+d,0,turn])],
    [[.46,.26,5.85],
      [-77.2,...Array.from({length:10},(_,i)=>-82.5-i*5.4)].map(x=>[x,main-.28-.13+.003,m.centerZ])],
    [[.36,.28,s.step*(s.count-1)+s.width],
      [-1.76,1.76].map(d=>[s.centerX+d,side-.14,s.start+s.step*(s.count-1)*.5])],
    [[.42,.26,4.1],
      Array.from({length:6},(_,i)=>[s.centerX,side-.28-.13+.003,m.centerZ-4-i*5,0,turn])],
  ];
}

// QA-only replay of the previous merged deck. Retain all walking boards
// and their original placement, rebuilding the four old stock sizes with
// the dense cutter. Both historical scene hashes must still match.
export async function replayDenseDeck(load,material){
  const timber=await load('harborTimber');
  const {GeometryBatcher}=await load('GrandWorldLandmarks');
  const {HarborRanges}=await load('harborRanges');
  const {HARBOR_MAIN_PLANKS:m,HARBOR_SIDE_PLANKS:s}=timber;
  const batch=new GeometryBatcher(new HarborRanges()),group=new THREE.Group();
  const stock=new Set(),cut=timber.createHarborPlankBuilder(g=>stock.add(g));
  const variants=[[.414,5.52,.012],[.418,5.66,.014],[.410,5.55,.013]];
  const sections=supports(timber);
  function beams(start){
    for(const [dims,placements] of sections.slice(start,start+2)){
      const g=cut(...dims,.014,undefined,true);
      for(const pose of placements)batch.add('harborDeck',g,...pose);
    }
  }
  try {
    const bearing=-1.35+1.55-.065;
    for(let i=0;i<m.count;i++){
      const [w,l,r]=variants[(i*17+(i>>2))%3];
      const x=m.start+i*m.step,y=bearing+.215*.5+(((i*17+3)%7)-3)*.003,z=m.centerZ+Math.sin(i*1.39)*.067;
      const roll=Math.sin(i*2.41+.73)*.005;
      const g=cut(w,.215,l,r,[x,z],false,true,{roll,bearingOffset:bearing-y-.003});
      batch.add('harborDeck',g,x,y,z,roll,Math.sin(i*3.4)*.0014);
    }
    beams(0);
    for(let i=0;i<s.count;i++){
      const z=s.start+i*s.step;
      const g=cut(s.width,.198,s.length,.013,[s.centerX,z],false,true);
      batch.add('harborDeck',g,s.centerX,-1.35+1.55-.085+.198*.5-.003,z,0,Math.PI/2);
    }
    beams(2);
    batch.flush(group,{harborDeck:material});
    return group.children[0].geometry;
  }finally{
    for(const g of stock)g.dispose();
  }
}

function finish(it){
  let next=it.next();
  while(!next.done)next=it.next();
  return next.value;
}

function grid(stock){
  const {widthSegments:x,heightSegments:y,depthSegments:z}=stock.parameters;
  let first=0;
  const panels=[[z,y],[z,y],[x,z],[x,z],[x,y],[x,y]];
  return panels.map(([w,h],face)=>{
    const {start,count,materialIndex}=stock.groups[face];
    assert.equal(materialIndex,face);
    assert.equal(count,w*h*6);
    const base=first,ids=stock.index.array;
    first+=(w+1)*(h+1);
    let cursor=start;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const a=base+j*(w+1)+i,b=a+w+1;
      for(const id of [a,b,a+1,b,b+1,a+1])assert.equal(ids[cursor++],id,'face winding');
    }
    return {base,w,h};
  });
}

// Stations 0,1,2 and the last three are the original edge rings.
// Only the interval between those rings can be represented by one span.
function station(i,n){
  return i<=2?i:i>=n-2?5-(n-i):2+(i-2)/(n-4);
}

function compare(stock,beam,before,after,stats){
  const faces=grid(stock),panels=grid(beam);
  const oldCount=stock.attributes.position.count,newCount=beam.attributes.position.count;
  const aliases=new Map();
  // World coordinates reach 133 m, local cuts reach 28.61 m, UVs span
  // 0..1. Compare in float32 units at those magnitudes. The angle and
  // the flat board seed have no rounding allowance.
  const tolerance={position:2**-17,normal:0,uv:2**-24,pieceCoord:2**-19,pieceExtent:0};
  assert.deepEqual(Object.keys(before.attributes),Object.keys(tolerance));
  assert.deepEqual(Object.keys(after.attributes),Object.keys(tolerance));
  const channels=Object.keys(tolerance);
  const placements=after.attributes.position.count/newCount;
  assert.equal(placements,before.attributes.position.count/oldCount);
  for(let face=0;face<6;face++){
    const {base,w,h}=faces[face],p=panels[face];
    assert.equal(p.w,5);assert.equal(p.h,5);
    for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
      const x=station(i,w),y=station(j,h);
      const u=Math.min(4,Math.floor(x)),v=Math.min(4,Math.floor(y));
      const a=p.base+v*6+u,b=a+1,c=a+6,d=c+1;
      const dx=x-u,dy=y-v,src=base+j*(w+1)+i;
      const kept=Number.isInteger(x)&&Number.isInteger(y);
      const ref=p.base+y*6+x;
      if(kept){
        const key=stock.attributes.harborBoard.getX(src),id=beam.attributes.harborBoard.getX(ref);
        if(aliases.has(key))assert.equal(aliases.get(key),id,'split seam');
        aliases.set(key,id);
        stats.kept+=placements;
      }
      for(let pose=0;pose<placements;pose++){
        for(const key of channels){
          const old=before.attributes[key],next=after.attributes[key],size=next.itemSize;
          assert.equal(size,old.itemSize);
          const read=(id,k)=>next.array[(pose*newCount+id)*size+k];
          for(let k=0;k<size;k++){
            const value=old.array[(pose*oldCount+src)*size+k];
            if(kept){
              assert.equal(value,read(ref,k),key+' retained');
              continue;
            }
            // The new triangle pair must be affine across the old diagonal.
            // This checks positions, normals, UVs and the board metre axes.
            // Constant extent/seed is flat-shaded and must match exactly.
            const lo=read(a,k),right=read(b,k),up=read(c,k),hi=read(d,k);
            assert.ok(Math.abs(lo+hi-right-up)<1e-10,'non-affine '+key);
            const expected=lo+dx*(right-lo)+dy*(up-lo);
            const error=Math.abs(value-expected);
            stats.errors[key]=Math.max(stats.errors[key]??0,error);
            assert.ok(error<=tolerance[key],key+' interpolation error '+error);
          }
        }
      }
    }
  }
  assert.equal(aliases.size,6**3-4**3);
  assert.equal(new Set(aliases.values()).size,aliases.size,'welded separate corners');
  stats.poses+=placements;
  stats.oldVertices+=before.attributes.position.count;
  stats.newVertices+=after.attributes.position.count;
  stats.oldTriangles+=before.index.count/3;
  stats.newTriangles+=after.index.count/3;
}

async function checkMaterial(load){
  const {createJoinery}=await load('painterly/joinery');
  const material=createJoinery('#98704c','boards');
  try {
    assert.equal(material.userData.paintFinish,'boards');
    assert.equal(material.fog,false);
    assert.equal(material.vertexColors,false);
    const program={...THREE.ShaderLib.lambert,uniforms:{}};
    material.onBeforeCompile(program);
    const vertex=program.vertexShader.split('void main() {').at(-1);
    assert.match(vertex,/vWorld\s*=\s*\(modelMatrix \* vec4\(position,1\.0\)\)\.xyz/);
    assert.match(vertex,/vN = inverseTransformDirection\(normalize\(transformedNormal\),viewMatrix\)/);
    assert.match(vertex,/vPiece = pieceCoord; vSize = pieceExtent; vUV = uv;/);
    assert.doesNotMatch(vertex,/\b(?:transformed|objectNormal|position|normal)\s*[+\-*/]?=/);
    assert.match(program.vertexShader,/flat varying vec4 vSize/);
    // Per-fragment grain, local light and haze must not become per-vertex
    // functions when the straight runs are represented by longer faces.
    for(const term of ['fwidth(phase)','sin(phase)','sunReach()','lampsOnFace(vWorld,n)','air(pigment,vWorld)']){
      assert.ok(program.fragmentShader.includes(term),term);
      assert.ok(!vertex.includes(term),term);
    }
  }finally{material.dispose();}
}

async function main(){
  const src=new URL('../../src/',import.meta.url);
  registerHooks({
    resolve(id,ctx,next){
      if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
      if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
        const url=new URL(id,ctx.parentURL);
        if(!/\.\w+$/.test(url.pathname))return {url:url.href+'.ts',shortCircuit:true};
      }
      return next(id,ctx);
    },
    load(url,ctx,next){
      if(url.startsWith(src.href)&&url.endsWith('.json'))return {
        format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
      };
      return next(url,ctx);
    },
  });
  const load=name=>import(new URL('world/render/'+name+'.ts',src));
  globalThis.window=new EventTarget();
  const timber=await load('harborTimber'),{LandmarkStream}=await load('landmarkStream');
  await checkMaterial(load);
  for(const mode of ['fast','review']){
    window.__worldWaterVariant=mode;
    const cut=timber.createHarborPlankBuilder();
    const stats={poses:0,oldVertices:0,newVertices:0,oldTriangles:0,newTriangles:0,kept:0,errors:{}};
    for(const [dims,poses] of supports(timber)){
      const dense=cut(...dims,.014,undefined,true),beam=finish(cut.straightBeam(...dims,.014));
      const merge=g=>{
        const stream=new LandmarkStream();
        for(const [x,y,z,rx=0,ry=0] of poses)stream.add('harborDeck',g,x,y,z,rx,ry,0,1,1,1);
        return stream.finish('harborDeck');
      };
      const a=merge(dense),b=merge(beam);
      try{
        compare(dense,beam,a,b,stats);
      }finally{for(const g of [dense,beam,a,b])g.dispose();}
    }
    assert.equal(stats.poses,22);
    assert.equal(stats.oldTriangles,mode==='review'?101464:91784);
    assert.equal(stats.oldVertices,mode==='review'?59444:54472);
    assert.equal(stats.kept,stats.newVertices);
    assert.equal(stats.newVertices,4752);
    assert.equal(stats.newTriangles,6600);
    // The merged deck exceeds the uint16 index limit before and after.
    const bytes=(stats.oldVertices-stats.newVertices)*60+(stats.oldTriangles-stats.newTriangles)*12;
    console.log(mode,{...stats,bytesSaved:bytes});
  }
}

if(import.meta.main)await main();
