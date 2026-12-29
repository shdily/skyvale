// CPU silhouette, terrain and budget probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/polar-firs.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});

globalThis.window=new EventTarget();
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {sampleContinentHeight,continentAxes}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const {FAR_SITES}=await load('../graph/outerRanges');
const {Craft,marketPaint,SNOW_BOUGH,WOOD}=await load('marketCraft');
const {ScenicPlan,ScenicBatch}=await load('farScenery');
const {snowGrove,observatory,whaleFjord}=await load('polarReach');


function terrain(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

const {dressPolarFirs}=await load('painterly/polarFirPaint');

function bind(scene,material) {
  const fixed=scene.group.getObjectByName(scene.plan.site.id);
  const attrs=fixed.geometry.attributes,before=attrs.pigment.array.slice();
  const others=scene.group.children.filter(x=>x!==fixed).map(o=>[o,o.material]);
  dressPolarFirs(scene);
  assert.notEqual(fixed.material,material);
  for(const [o,m] of others)assert.equal(o.material,m);
  const data=attrs.pigment.array;
  assert.equal(data.length,before.length);
  const counts=new Map();
  for(let j=0;j<data.length;j+=4){
    const k=data[j+3],old=before[j+3];
    counts.set(k,(counts.get(k)??0)+1);
    if(k===14||k===15||k===17)assert.equal(old,SNOW_BOUGH);
    else if(k===16)assert.equal(old,WOOD);
    else for(let i=j;i<j+4;i++)assert.equal(data[i],before[i]);
  }
  for(const k of [14,15,16,17])assert.ok(counts.get(k)>0);
  let released=0;
  const build=(m,key)=>{
    const shader={...THREE.ShaderLib[key],uniforms:{}};
    m.onBeforeCompile(shader,null);
    m.addEventListener('dispose',()=>released++);
    assert.ok(shader.vertexShader.includes('attribute vec4 pigment'));
    assert.equal(shader.fragmentShader.match(/firEdge\(/g).length,2);
    return shader.fragmentShader;
  };
  const colour=build(fixed.material,'lambert'),shadow=build(fixed.customDepthMaterial,'depth');
  const cut=code=>code.match(/float firEdge\([\s\S]*?\n\}/)[0];
  assert.equal(cut(colour),cut(shadow));
  assert.ok(colour.includes('if(kind==15. && fringe<0.) discard;')&&shadow.includes('if(firKind==15. && firEdge'));
  assert.ok(colour.includes('c=winterBark(')&&colour.includes('c=winterSpray('));
  assert.ok(!shadow.includes('winterSpray'));
  return {pigment:attrs.pigment,check:()=>assert.equal(released,2)};
}
function clipped(p,offset,full,j,u,w) {
  const a=offset+full[j],b=offset+full[j+1],c=offset+full[j+2];
  const kind=Math.round(p.getW(a)*255);
  if(kind!==15)return false;
  const sample=k=>p[k](a)*(1-u-w)+p[k](b)*u+p[k](c)*w;
  const t=sample('getX'),a1=14.1*(2*sample('getY')-1)+9.5*(2*sample('getZ')-1)+t*4.6;
  const teeth=.57*Math.sin(a1)+.29*Math.sin(2.37*a1+.64)+.14*Math.sin(3.73*a1);
  return t>.895+.092*teeth;
}
// Capture the complete mesh before the index-only trim. All intersection
// tests below use the final Float32 coordinates in the district batch.
function capture(draw) {
  const prior=THREE.BufferGeometry.prototype.computeVertexNormals;
  let full;
  try {
    THREE.BufferGeometry.prototype.computeVertexNormals=function(){
      prior.call(this);
      if(this.index&&this.attributes.position.count>500)full={
        mesh:this,indices:this.index.array.slice(),normal:this.attributes.normal.array.slice(),
      };
    };
    draw();
  } finally {
    THREE.BufferGeometry.prototype.computeVertexNormals=prior;
  }
  assert.ok(full);
  assert.deepEqual(full.mesh.attributes.normal.array,full.normal);
  return full.indices;
}

function prove(tree,start,full,checkView,pigment,offset) {
  const p=tree.attributes.position,kept=tree.index.array;
  const v=Array.from({length:p.count-start},(_,k)=>new THREE.Vector3().fromBufferAttribute(p,start+k));
  let j=kept.findIndex(k=>k>=start),removed=0,owner=[];
  const ray=new THREE.Ray(),hit=new THREE.Vector3(),direction=new THREE.Vector3(.272,1,-.131).normalize();
  const cuts=(a,b,c,d,e)=>{
    ray.set(a,ray.direction.subVectors(b,a).normalize());
    return ray.intersectTriangle(c,d,e,false,hit)&&hit.distanceToSquared(a)<=b.distanceToSquared(a);
  };
  const faces=[];
  for(let i=0;i<full.length;i+=3){
    const a=full[i],b=full[i+1],c=full[i+2];
    const f=[v[a],v[b],v[c]];
    const keep=kept[j]===a+start&&kept[j+1]===b+start&&kept[j+2]===c+start;
    faces.push({f,keep,index:i});
    if(keep)j+=3;
  }
  assert.equal(j,kept.length,'lost or reordered surviving indices');
  let i=0;
  while(i<faces.length){
    let end=i,max=-1;
    while(end<faces.length&&(end===i||Math.min(full[end*3],full[end*3+1],full[end*3+2])<=max)){
      max=Math.max(max,full[end*3],full[end*3+1],full[end*3+2]);
      end++;
    }
    if(end-i>16){
      owner=faces.slice(i,end);
      assert.ok(owner.every(o=>o.keep));
    } else for(let k=i;k<end;k++)if(!faces[k].keep){
      // Independent containment proof: odd parity and no edge of either
      // triangle crossing the other, including an intersection from inside.
      const [a,b,c]=faces[k].f;
      let count=0;
      for(const {f:[d,e,h]} of owner){
        ray.set(a,direction);
        if(ray.intersectTriangle(d,e,h,false,hit))count++;
        assert.ok(!cuts(a,b,d,e,h)&&!cuts(b,c,d,e,h)&&!cuts(c,a,d,e,h)&&
          !cuts(d,e,a,b,c)&&!cuts(e,h,a,b,c)&&!cuts(h,d,a,b,c),'exposed removed face');
      }
      assert.equal(count%2,1,'leaflet outside parent');
      removed++;
    }
    i=end;
  }
  if(checkView){
    const box=new THREE.Box3().setFromPoints(v),centre=box.getCenter(new THREE.Vector3());
    const eye=new THREE.Vector3(0,6,3.12);
    // Vertex-directed probes land exactly on shared edges. Include both
    // sides with a tolerance in barycentric space to avoid round-off holes.
    const edge=new THREE.Vector3(),span=new THREE.Vector3(),h=new THREE.Vector3(),diff=new THREE.Vector3();
    function depth(a,b,c,index) {
      edge.subVectors(b,a);span.subVectors(c,a);h.crossVectors(ray.direction,span);
      const det=edge.dot(h);
      if(Math.abs(det)<1e-13)return Infinity;
      diff.subVectors(ray.origin,a);
      const u=diff.dot(h)/det;
      if(u<-1e-9||u>1+1e-9)return Infinity;
      h.crossVectors(diff,edge);
      const w=ray.direction.dot(h)/det;
      if(w<-1e-9||u+w>1+1e-9)return Infinity;
      const d=span.dot(h)/det;
      return d>0&&!clipped(pigment,offset+start,full,index,u,w)?d:Infinity;
    }
    let touched=0;
    for(let n=0;n<72;n++){
      const target=v[(n*499)%v.length];
      if(n%3===1)eye.copy(centre).addScaledVector(direction,100);
      if(n%3===2)eye.set(0,-6,3.12);
      if(n%3===0)eye.set(0,6,3.12);
      ray.set(eye,ray.direction.subVectors(target,eye).normalize());
      let initial=Infinity,trimmed=Infinity;
      for(const {f:[a,b,c],keep,index} of faces){
        const dist=depth(a,b,c,index);
        initial=Math.min(initial,dist);
        if(keep)trimmed=Math.min(trimmed,dist);
      }
      if(Number.isFinite(initial))touched++;
      assert.equal(initial,trimmed,'changed depth');
    }
    assert.ok(touched>55);
  }
  return removed;
}
const tests=[['snow-lanterns',snowGrove,17,2],['polar-orbit',observatory,4,3],['whale-fjord',whaleFjord,6,5]];
const A=new THREE.Vector3(),B=A.clone(),C=A.clone(),M=A.clone(),N=A.clone();
const round=n=>+n.toFixed(5);
function inspect(compact,id,make,trees,draws){
  const ground=terrain(compact),site=FAR_SITES.find(s=>s.id===id);
  const plan=new ScenicPlan(site,ground);
  make(plan);
  const material=marketPaint();
  const scene=new ScenicBatch(plan,compact,material);
  const {pigment,check}=bind(scene,material);
  let offset=0;
  const triangles=scene.group.children.reduce((sum,m)=>sum+(m.isMesh?m.geometry.index.count/3:0),0);
  assert.equal(scene.group.children.length,draws);
  assert.ok(triangles<(compact?26000:32000),id+' '+triangles);
  const trunks=plan.solids.filter(o=>o.coping&&Math.abs(o.coping.radius/o.radius-.28/.054)<1e-5);
  assert.equal(trunks.length,trees);
  let removed=0,lowest=1,widest=0,burial=Infinity,clusters=Infinity,normalDot=1,white=0,leaves=0;
  for(let i=0;i<trees;i++){
    // The first entries in the actual site bake are its firs. Inspect each
    // before it is merged with the whale, lanterns or observatory.
    const c=new Craft(compact), shapes=[];
    const plant=c.plant.bind(c);
    c.plant=(g,colour,kind,...args)=>{
      shapes.push([kind,g.attributes.position.count]);
      plant(g,colour,kind,...args);
    };
    const complete=capture(()=>plan.paint[i]({fixed:c}));
    const tree=c.finish(),idx=tree.index.array;
    const {position:p,normal:n,pigment:t}=tree.attributes;
    const body=trunks[i],dx=body.x-site.x,dz=body.z-site.z;
    const x=Math.cos(site.yaw)*dx-Math.sin(site.yaw)*dz;
    const z=Math.sin(site.yaw)*dx+Math.cos(site.yaw)*dz;
    const y=ground(body.x,body.z)-site.y,H=body.top-y-site.y-1;
    const snowStart=p.count-shapes.at(-1)[1],woodEnd=shapes[0][1];
    removed+=prove(tree,snowStart,complete,id==='whale-fjord',pigment,offset);
    offset+=p.count;
    assert.equal(shapes[0][0],WOOD);
    assert.equal(shapes.at(-1)[0],SNOW_BOUGH);
    const parent=Uint32Array.from({length:p.count},(_,j)=>j);
    function head(j){
      while(parent[j]!==j){parent[j]=parent[parent[j]];j=parent[j];}
      return j;
    }
    for(let j=0;j<idx.length;j+=3){
      const a=idx[j],b=idx[j+1],d=idx[j+2];
      parent[head(b)]=parent[head(a)];parent[head(d)]=parent[head(a)];
      A.fromBufferAttribute(p,a);B.fromBufferAttribute(p,b);C.fromBufferAttribute(p,d);
      const cross=B.sub(A).cross(C.sub(A));
      assert.ok(cross.lengthSq()>1e-14,'degenerate face');
      const normal=N.fromBufferAttribute(n,a).add(M.fromBufferAttribute(n,b)).add(M.fromBufferAttribute(n,d)).normalize();
      normalDot=Math.min(normalDot,cross.normalize().dot(normal));
    }
    assert.ok(normalDot>0,'backward winding');
    const groups=new Map(),roots=new Map(),levels=new Set();
    for(let j=0;j<p.count;j++){
      const u=p.getX(j),v=p.getZ(j),height=(p.getY(j)-y)/H,r=Math.hypot(u-x,v-z)/H;
      assert.ok(Math.abs(A.fromBufferAttribute(n,j).length()-1)<.009);
      assert.ok(p.getY(j)+site.y<=body.top+.0001);
      if(j<snowStart){
        assert.ok(height>=.16||r<=.05401,'trunk or base outside collision');
        if(j<woodEnd&&head(j)!==head(0)&&r>.0455){
          const depth=plan.ground(u,v)-p.getY(j);
          roots.set(head(j),Math.max(depth,roots.get(head(j))??-Infinity));
        }
        continue;
      }
      assert.equal(Math.round(255*t.getW(j)),SNOW_BOUGH);
      assert.ok(height>=.16 && r<.28,'spray outside crown');
      widest=Math.max(widest,r);lowest=Math.min(lowest,height);
      const group=head(j);
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push(j);
      leaves++;
      if(n.getY(j)>.27)white++;
    }
    assert.equal(roots.size,id==='snow-lanterns'?4:6);
    burial=Math.min(burial,...roots.values());
    for(const [id,g] of groups)if(g.length<3)groups.delete(id);
    clusters=Math.min(clusters,groups.size);
    let sag=0;
    for(const vertices of groups.values()){
      const first=vertices[0],last=vertices.at(-1);
      const r=Math.hypot(p.getX(last)-x,p.getZ(last)-z);
      if(r<.095*H)continue;
      levels.add(Math.round((p.getY(last)-y)*100/H));
      if(p.getY(last)<p.getY(first)-.009*H)sag++;
    }
    assert.ok(levels.size>17 && sag>13,'repeated horizontal shelves');
    tree.dispose();
  }
  assert.ok(burial>.012 && widest>.213);
  assert.ok(clusters>=(id==='snow-lanterns'?50:136));
  assert.ok(white/leaves>.27 && white/leaves<.55);
  scene.dispose();
  check();
  material.dispose();
  if(id==='whale-fjord')assert.ok(removed>=(compact?2210:5300));
  return {id,compact,triangles,removed,draws,trees,clusters,lowest:round(lowest),widest:round(widest),
    minRootPenetration:round(burial),minimumDot:round(normalDot),upperSnow:round(white/leaves)};
}
for(const compact of [false,true])for(const test of tests)console.log(JSON.stringify(inspect(compact,...test)));
