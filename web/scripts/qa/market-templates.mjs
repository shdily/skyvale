// From web: node --single-threaded scripts/qa/market-templates.mjs
// The complementary market-shell test proves enclosure of omitted faces.
// Here check the actual flat cap profiles, then the three assembled districts
// and the production multi-draw command lists. No renderer or GPU is needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import * as T from 'three';

const root=new URL('../../src/',import.meta.url);
// Freeze the exact original lamp for the pre-optimisation and cap-only
// replays. The live MarketTown is always imported without substitution.
const legacyLantern=`function lantern(c:Craft,x:number,y:number,z:number,scale:number){
  c.column(lamp,x,y,z,.37*scale,.89*scale,LAMP);
  for(const s of sides)c.column(vermilion,x,y+s*.46*scale,z,.38*scale,.131*scale,WOOD);
  c.jewel(trim,x,y-.63*scale,z,.105*scale,.22*scale,.105*scale);
}`;
const loader=registerHooks({
  resolve(id,context,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),root).href;
    if(id.startsWith('.') && context.parentURL?.startsWith(root.href))id=new URL(id,context.parentURL).href;
    if(!id.startsWith(root.href))return next(id,context);
    return {url:/\.\w+(\?|$)/.test(id)?id:id+'.ts',shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(root.href))return next(url,context);
    let source=readFileSync(new URL(url),'utf8');
    if(url.endsWith('?before')||url.endsWith('?legacy')){
      source=source.replace(/^function lantern\([^)]*\)\s*\{[^}]*\}/m,legacyLantern);
      assert(source.includes(legacyLantern),'legacy lantern fixture not installed');
    }
    if(url.endsWith('?before')) {
      // Rebuild the previous architecture through the same authors and
      // materials, retaining its original shell filtering for the gate.
      source=source.replaceAll('.useShopCaps()','')
        .replace("shell('钟楼',","batch('钟楼',")
        .replace("shell('老街招幌',","batch('老街招幌',")
        .replace("shell('街坊招幌',","batch('街坊招幌',")
        .replace('new GardenQuarter(compact,plots) : new MarketShell(compact)',
          'new GardenQuarter(compact,plots) : new Craft(compact)');
    }
    return {format:'module',shortCircuit:true,source:url.endsWith('.json')?
      'export default '+source:stripTypeScriptTypes(source,{mode:'transform'})};
  },
});
const load=file=>import(new URL('world/render/'+file,root));
const {MarketTown}=await load('MarketTown.ts');
const {MarketTown:Before}=await load('MarketTown.ts?before');
const {MarketTown:Legacy}=await load('MarketTown.ts?legacy');
const {Craft}=await load('marketCraft.ts');
const {TEA_POSTS}=await load('marketLayout.ts');
const {lanternPoints,lanternFaces}=await load('marketLantern.ts');
const {batchDistrict,disposeDistrictBatches}=await load('staticBatches.ts');

// Seams split the packed vertices by pigment and normal. Weld by exact
// quantised XYZ only for topology, keeping the original corners for shading.
function lanternShell(){
  assert.equal(lanternPoints.length,90*10);
  assert.equal(lanternFaces.length,96*3);
  assert.equal(new Set(lanternFaces).size,90);
  const positions=[],normals=[],keys=[],heights=[],light=[],graph=new Map();
  for(let i=0;i<lanternPoints.length;i+=10){
    const p=new T.Vector3().fromArray(lanternPoints,i);
    const n=new T.Vector3().fromArray(lanternPoints,i+3).divideScalar(127);
    const key=p.toArray().join();
    assert(Math.abs(n.length()-1)<.007);
    assert(Math.hypot(p.x,p.z)<=3800);
    if(lanternPoints[i+9]===4)light.push(p.y);
    heights.push(p.y);
    keys.push(key);
    graph.set(key,new Set());
    positions.push(p.divideScalar(10000));
    normals.push(n);
  }
  assert.deepEqual([Math.min(...heights),Math.max(...heights)],[-8170,5250]);
  assert.deepEqual([Math.min(...light),Math.max(...light)],[-3860,3290]);
  const materials={0:0,3:0,4:0},faces=new Set();
  let volume=0,edges=0;
  for(let i=0;i<lanternFaces.length;i+=3){
    const ids=Array.from(lanternFaces.subarray(i,i+3));
    const [a,b,c]=ids.map(id=>positions[id]);
    const normal=new T.Triangle(a,b,c).getNormal(new T.Vector3());
    volume+=a.dot(b.clone().cross(c))/6;
    const kind=lanternPoints[10*ids[0]+9];
    materials[kind]++;
    faces.add(ids.map(id=>keys[id]).sort().join('/'));
    ids.forEach((id,j)=>{
      assert.equal(lanternPoints[10*id+9],kind);
      assert(normal.dot(normals[id])>.4,'reversed, degenerate or mismatched lantern face');
      const from=keys[id],to=keys[ids[(j+1)%3]];
      assert(!graph.get(from).has(to),'duplicate directed lantern edge');
      graph.get(from).add(to);
    });
  }
  assert.deepEqual(materials,{0:40,3:24,4:32});
  const connected=new Set([keys[0]]);
  for(const a of connected)for(const b of graph.get(a)){
    assert(graph.get(b).has(a),'unsealed lantern edge');
    connected.add(b);
    edges++;
  }
  assert.equal(connected.size,graph.size);
  assert.deepEqual([graph.size,edges/2,faces.size],[50,144,96]);
  assert(volume>.3029&&volume<.3030);
  return {points:graph.size,edges:edges/2,faces:faces.size,materials,volume};
}

const signs=[-1,1];
const anchors=new Map([
  ['帆门',signs.flatMap(s=>signs.map(a=>[43+a*1.62,7.38,6.1*s,1.28]))],
  ['钟楼',signs.flatMap(s=>signs.map(a=>[s*2.65,4.96,-24+a*4.21,1.29]))],
  ['茶亭',TEA_POSTS.map(([x,z])=>[3+(x-3)*.79,4.31,22+(z-22)*.79,1.18])],
]);
const shell=lanternShell();

// Reconstruct directed boundaries independently. An internal edge must
// cancel with its opposite. Every triangle must have the same plane, winding
// and normal; both disks must cover exactly the same area and octagon.
function disk(g,group){
  const p=g.attributes.position,n=g.attributes.normal;
  const normal=new T.Vector3(0,group.materialIndex===1?1:-1,0);
  const edges=new Set();
  const key=v=>v.toArray().map(x=>Math.round(x*1e10)).join(',');
  function edge(a,b){
    if(!edges.delete(b+'/'+a)){
      assert(!edges.has(a+'/'+b));
      edges.add(a+'/'+b);
    }
  }
  let area=0;
  for(let i=group.start;i<group.start+group.count;i+=3){
    const [a,b,c]=[0,1,2].map(k=>{
      const j=g.index.getX(i+k),v=new T.Vector3().fromBufferAttribute(p,j);
      assert.equal(v.y,.5*normal.y);
      assert(new T.Vector3().fromBufferAttribute(n,j).equals(normal));
      return v;
    });
    const triangle=new T.Triangle(a,b,c);
    assert(triangle.getNormal(new T.Vector3()).dot(normal)>.999999);
    area+=triangle.getArea();
    edge(key(a),key(b));edge(key(b),key(c));edge(key(c),key(a));
  }
  assert.equal(edges.size,8);
  return {edges,area};
}

function profile(g,old){
  assert.equal(g.groups.length,old.groups.length);
  const wall=old.groups[0].count;
  assert.deepEqual(g.index.array.slice(0,wall),old.index.array.slice(0,wall));
  for(const a of ['position','normal'])
    assert.deepEqual(g.attributes[a].array.slice(0,54),old.attributes[a].array.slice(0,54));
  for(let i=1;i<g.groups.length;i++){
    const cap=disk(g,g.groups[i]),original=disk(old,old.groups[i]);
    assert.equal(g.groups[i].count,18);
    assert.equal(old.groups[i].count,24);
    assert.deepEqual(cap.edges,original.edges);
    assert(Math.abs(cap.area-original.area)<1e-10);
  }
}

// Capture the unfiltered index stream after each instance has been scaled,
// rotated, translated and rounded to the final packed vertex format.
const unfiltered=new WeakMap();
function faceAt(g,ids,i,triangle){
  return triangle.setFromAttributeAndIndices(g.attributes.position,ids[i],ids[i+1],ids[i+2]);
}

function area(g,ids=g.index.array){
  let total=0;
  const tri=new T.Triangle();
  for(let i=0;i<ids.length;i+=3)total+=faceAt(g,ids,i,tri).getArea();
  return total;
}

// Every discarded tower face receives a ray from outside the building on
// each side of its own normal, plus a slanted light ray. Compare first hit
// depth, interpolated normal and surface pigment, not just the silhouette.
function towerProbes(before,after){
  const a=before.geometry,b=after.geometry,raw=unfiltered.get(b),kept=b.index.array;
  const originalArea=area(a),cappedArea=area(b,raw),finalArea=area(b);
  const tri=new T.Triangle(),point=new T.Vector3(),normal=new T.Vector3();
  const sun=new T.Vector3(.51,.79,.34).normalize();
  const ray=new T.Raycaster(),hits=[],range=140;
  let next=0,removed=0,hiddenArea=0,rays=0,maxError=0,minCover=Infinity;
  const color=(g,hit)=>g.attributes.pigment.array.subarray(hit.face.a*4,hit.face.a*4+4);
  function probe(dir){
    ray.ray.origin.copy(point).addScaledVector(dir,range);
    ray.ray.direction.copy(dir).negate();
    hits.length=0;ray.intersectObject(before,false,hits);
    assert(hits[0],'source did not block a removed face');
    const hit=hits[0],cover=range-hit.distance;
    assert(cover>.00018,'exposed source face '+cover);
    hits.length=0;ray.intersectObject(after,false,hits);
    assert(hits[0],'new opening through tower');
    const error=Math.abs(hit.distance-hits[0].distance);
    assert(error<.00002,'first surface moved '+error);
    assert(hits.some(other=>other.distance-hits[0].distance<.00002 &&
      other.normal.clone().normalize().dot(hit.normal.clone().normalize())>.999999 &&
      color(a,hit).every((v,k)=>v===color(b,other)[k])),'changed tower shading');
    minCover=Math.min(minCover,cover);
    maxError=Math.max(maxError,error);
    rays++;
  }
  for(let i=0;i<raw.length;i+=3){
    if(raw[i]===kept[next] && raw[i+1]===kept[next+1] && raw[i+2]===kept[next+2]){
      next+=3;
      continue;
    }
    faceAt(b,raw,i,tri);
    removed++;
    hiddenArea+=tri.getArea();
    point.copy(tri.a).multiplyScalar(.27).addScaledVector(tri.b,.31).addScaledVector(tri.c,.42);
    tri.getNormal(normal);
    probe(normal);
    probe(normal.negate());
    probe(sun);
  }
  assert.equal(next,kept.length);
  assert.equal(removed,888);
  assert.equal(rays,3*removed);
  assert(Math.abs(originalArea-cappedArea)<1e-7);
  assert(Math.abs(originalArea-hiddenArea-finalArea)<1e-7);
  return {originalArea,cappedArea,finalArea,hiddenArea,removed,rays,minCover,maxError};
}

function compareParts(before,after){
  assert.equal(before.name,after.name);
  assert.equal(before.material.customProgramCacheKey(),after.material.customProgramCacheKey());
  for(const flag of ['castShadow','receiveShadow','frustumCulled','renderOrder'])assert.equal(before[flag],after[flag]);
  const a=before.geometry,b=after.geometry;
  a.computeBoundingBox();b.computeBoundingBox();
  assert.deepEqual(b.boundingBox,a.boundingBox);
  assert.deepEqual(b.boundingSphere,a.boundingSphere);
  assert(b.index.count<=a.index.count,before.name+' added faces');
  assert(b.index.array.every(i=>i<b.attributes.position.count));
  const rawA=unfiltered.get(a),rawB=unfiltered.get(b);
  if(rawA.length!==rawB.length) {
    assert(Math.abs(area(a,rawA)-area(b,rawB))<1e-7,before.name+' changed unfiltered surface area');
  }
  // Every surviving position, packed normal and RGBA material tag was in
  // the original vertex stream in the same order. No welding across seams.
  const match=(i,j)=>{
    for(const name of ['position','normal','pigment']){
      const u=a.attributes[name],v=b.attributes[name],n=u.itemSize;
      for(let k=0;k<n;k++)if(u.array[n*i+k]!==v.array[n*j+k])return false;
    }
    return true;
  };
  let j=0;
  for(let i=0;i<a.attributes.position.count;i++)if(match(i,j))j++;
  assert.equal(j,b.attributes.position.count,before.name+' changed attributes');
  if(before.userData.dynamicMatrix || /花木|树池|钟楼指针/.test(before.name)) {
    assert.equal(a.attributes.position.count,b.attributes.position.count);
    assert.deepEqual(a.index.array,b.index.array);
  }
}

// Locate the lower finial in the emitted mesh, independently of Craft's
// bookkeeping. Check the full scaled template before shell filtering and
// the actual first visible light after filtering, in building-local space.
function checkLanterns(oldMesh,mesh,slots){
  const a=oldMesh.geometry,b=mesh.geometry,p=b.attributes.position;
  for(const flag of ['castShadow','receiveShadow','frustumCulled','renderOrder'])assert.equal(oldMesh[flag],mesh[flag]);
  assert.equal(oldMesh.material.customProgramCacheKey(),mesh.material.customProgramCacheKey());
  b.computeBoundingBox();
  assert.deepEqual(a.boundingBox,b.boundingBox);
  assert.deepEqual(a.boundingSphere,b.boundingSphere);
  const raw=unfiltered.get(b),bases=[];
  const view=new T.Mesh(b,mesh.material);
  // The tower starts with its opaque, axis-aligned stone foundation.
  // Use the actual packed corners, not an approximate wall distance.
  const tower=mesh.name==='钟楼';
  const wall=tower?new T.Box3().setFromArray(p.array.subarray(0,24*3)):null;
  if(wall){
    for(let i=0;i<24;i++)for(let k=0;k<3;k++)
      assert(p.array[3*i+k]===wall.min.getComponent(k)||p.array[3*i+k]===wall.max.getComponent(k));
    assert.equal(wall.getCenter(new T.Vector3()).z,-24);
  }
  let visible=0,hidden=0,minCover=Infinity;
  for(const [x,y,z,s] of slots){
    const unit=s/10000;
    let base=-1;
    for(let i=0;i<p.count;i++)if(p.getX(i)===Math.fround(x)&&p.getZ(i)===Math.fround(z)&&
      p.getY(i)===Math.fround(y+unit*lanternPoints[1])){base=i;break;}
    assert(base>=0&&base>(bases.at(-1)??-1),mesh.name+' missing or displaced lantern');
    bases.push(base);
    const start=raw.indexOf(base);
    assert(start>=0&&lanternFaces.every((id,i)=>raw[start+i]===base+id));
    for(let i=0;i<90;i++){
      for(let k=0;k<3;k++){
        assert.equal(p.array[3*(base+i)+k],Math.fround([x,y,z][k]+unit*lanternPoints[10*i+k]));
        assert.equal(b.attributes.normal.array[3*(base+i)+k],lanternPoints[10*i+k+3]);
      }
      for(let k=0;k<4;k++)assert.equal(b.attributes.pigment.array[4*(base+i)+k],lanternPoints[10*i+k+6]);
    }
    // No lamp triangle may disappear unless its three vertices are all
    // strictly inside the same convex wall. Also preserve winding and order.
    const kept=b.index.array.filter(id=>id>=base&&id<base+90);
    let cursor=0;
    for(let i=0;i<lanternFaces.length;i+=3){
      const face=lanternFaces.subarray(i,i+3);
      if(face.every((id,k)=>base+id===kept[cursor+k])){cursor+=3;continue;}
      assert(wall,'uncovered lantern triangle removed from '+mesh.name);
      for(const id of face)for(let k=0;k<3;k++){
        const n=p.array[3*(base+id)+k];
        minCover=Math.min(minCover,n-wall.min.getComponent(k),wall.max.getComponent(k)-n);
      }
      assert(minCover>.00025,'exposed lantern triangle');
      hidden++;
    }
    assert.equal(cursor,kept.length);
    assert.equal(cursor/3,tower?67:96);
    // Outward from the gate/tower wall, inward from the pavilion posts.
    const direction=mesh.name==='帆门'?new T.Vector3(x-43,0,0):
      mesh.name==='钟楼'?new T.Vector3(0,0,z+24):new T.Vector3(3-x,0,22-z);
    const eye=new T.Vector3(x,y,z).addScaledVector(direction.normalize(),1.5);
    const hit=new T.Raycaster(eye,direction.negate()).intersectObject(view,false)[0];
    assert(hit&&hit.face.a>=base&&hit.face.a<base+90&&b.attributes.pigment.array[4*hit.face.a+3]===4,
      mesh.name+' lantern light hidden');
    visible++;
  }
  // Each old cap-optimised assembly occupied 3×34 cylinder vertices plus
  // 60 jewel corners. Compare every other vertex and remap the retained
  // indices outside the replacements to ensure no wall or trim was lost.
  const delta=162-90;
  assert.equal(a.attributes.position.count,p.count+bases.length*delta);
  let begin=0;
  for(const [j,end] of [...bases,p.count].entries()){
    for(const name of ['position','normal','pigment']){
      const u=a.attributes[name],v=b.attributes[name],n=v.itemSize;
      assert.deepEqual(u.array.subarray(n*(begin+j*delta),n*(end+j*delta)),v.array.subarray(n*begin,n*end));
    }
    begin=end+90;
  }
  function outside(g,legacy){
    const out=[];
    for(const id of g.index.array){
      let offset=0,inside=false;
      for(const base of bases){
        if(id<base+offset)break;
        if(id<base+offset+(legacy?162:90)){inside=true;break;}
        if(legacy)offset+=delta;
      }
      if(!inside)out.push(id-offset);
    }
    return out;
  }
  const retained=outside(b,false);
  assert.deepEqual(outside(a,true),retained);
  return {visible,oldFaces:(a.index.count-retained.length)/3,faces:(b.index.count-retained.length)/3,
    hidden,minCover:hidden?minCover:undefined};
}

function submitted(town){
  for(const step of batchDistrict(town.group))void step;
  const mesh=town.group.getObjectByName('帆门');
  assert(mesh.isBatchedMesh&&mesh.castShadow&&mesh.receiveShadow);
  town.group.updateMatrixWorld(true);
  const g=mesh.geometry;
  const totals={vertices:g.attributes.position.count,triangles:g.index.count/3};
  const cameras=[
    ['approach',[-55.38,6.19,-18.16],[-160,4.43,-24.53]],
    ['reflected',[-55.38,-8.89,-18.16],[-160,-7.13,-24.53]],
    ['street',[-331,43.12,124],[-290,42.12,124]],
    ['sun',[-285,135,164],[-330,39,124]],
  ];
  for(const [name,eye,look] of cameras){
    const camera=name==='sun'?new T.OrthographicCamera(-52,52,52,-52,.1,360):new T.PerspectiveCamera(49,16/9,.5,1500);
    camera.position.set(...eye);
    camera.lookAt(...look);
    camera.updateMatrixWorld(true);
    mesh.onBeforeRender({coordinateSystem:camera.coordinateSystem},null,camera,g,mesh.material);
    let faces=0;
    for(let i=0;i<mesh._multiDrawCount;i++){
      const start=mesh._multiDrawStarts[i]/g.index.array.BYTES_PER_ELEMENT,count=mesh._multiDrawCounts[i];
      assert(start>=0&&count>0&&start+count<=g.index.count);
      faces+=count/3;
    }
    assert(faces>0);
    totals[name]=[mesh._multiDrawCount,faces];
  }
  disposeDistrictBatches(town.group);
  return totals;
}

for(const compact of [true,false]){
  const shapes=[],verified=new Set();
  const shape=Craft.prototype.shape,finish=Craft.prototype.finish;
  let count=0,caps=0,building=false,cursor=0,before,after,live;
  try {
    Craft.prototype.finish=function(){
      const g=finish.call(this);
      unfiltered.set(g,g.index.array.slice());
      return g;
    };
    Craft.prototype.shape=function(g,color,kind,...args){
      const base=this.count;
      shape.call(this,g,color,kind,...args);
      if(g instanceof T.CylinderGeometry){
        const attributes=[this.points.slice(base*3,this.count*3),this.normals.slice(base*3,this.count*3),
          this.colors.slice(base*4,this.count*4)];
        if(!building)shapes.push({g,color,kind,args,attributes});
        else {
          const old=shapes[cursor++];
          assert.deepEqual([color,kind,args],[old.color,old.kind,old.args]);
          if(g!==old.g){
            assert(kind<5||kind===8);
            if(!verified.has(g)){profile(g,old.g);verified.add(g);}
            // Each of the eight actual transformed corners has the same
            // position, normal and surface tag, even on horizontal bells.
            for(let j=1;j<g.groups.length;j++){
              const original=old.g.groups[j];
              for(let k=0;k<8;k++){
                const corner=old.g.index.getX(original.start+k*3+(original.materialIndex===1?0:1));
                const id=18+(j-1)*8+k;
                for(let t=0;t<3;t++){
                  const n=t===2?4:3;
                  for(let h=0;h<n;h++)assert.equal(attributes[t][n*id+h],old.attributes[t][n*corner+h]);
                }
              }
              caps++;
            }
            count++;
          }
        }
      }
    };
    before=new Before(compact);
    building=true;
    after=new Legacy(compact);
    Craft.prototype.shape=shape;
    live=new MarketTown(compact);
  } finally {Craft.prototype.shape=shape;Craft.prototype.finish=finish;}
  assert.equal(shapes.length,cursor);
  assert(verified.size>=2 && count>300);
  assert.deepEqual(before.streamBinding(),after.streamBinding());
  assert.equal(before.group.children.length,after.group.children.length);
  before.group.children.forEach((m,i)=>compareParts(m,after.group.children[i]));
  assert.deepEqual(live.streamBinding(),after.streamBinding());
  assert.equal(live.group.children.length,after.group.children.length);
  const lights={};
  after.group.children.forEach((m,i)=>{
    const current=live.group.children[i];
    assert.equal(current.name,m.name);
    if(anchors.has(m.name))lights[m.name]=checkLanterns(m,current,anchors.get(m.name));
    else {
      compareParts(m,current);
      assert.equal(m.geometry.attributes.position.count,current.geometry.attributes.position.count);
      assert.deepEqual(m.geometry.index.array,current.geometry.index.array);
    }
  });
  assert.equal(Object.values(lights).reduce((n,l)=>n+l.visible,0),16);
  assert.equal(lights['钟楼'].hidden,116);
  const delta=Object.values(lights).reduce((n,l)=>n+l.faces-l.oldFaces,0);
  assert.equal(delta,84);
  const tower=towerProbes(before.group.getObjectByName('钟楼'),after.group.getObjectByName('钟楼'));
  const source=submitted(before),packed=submitted(after),current=submitted(live);
  if(compact)assert.deepEqual([source.vertices,source.triangles],[407199,288358]);
  assert(source.vertices-packed.vertices>=6300 && source.triangles-packed.triangles>4000);
  assert.deepEqual([packed.vertices,packed.triangles],compact?[400800,284233]:[425157,331736]);
  assert.deepEqual([current.vertices,current.triangles],compact?[399648,284317]:[424005,331820]);
  assert.equal(packed.vertices-current.vertices,16*(162-90));
  assert.equal(current.triangles-packed.triangles,delta);
  for(const name of ['approach','reflected','street','sun']){
    assert.equal(source[name][0],packed[name][0]);
    assert(source[name][1]>packed[name][1]);
    assert.deepEqual(current[name],[packed[name][0],packed[name][1]+delta]);
    assert(source[name][1]>current[name][1]);
  }
  console.log(JSON.stringify({compact,profiles:count,caps,tower,shell,lights,source,packed,current}));
  before.dispose();after.dispose();live.dispose();
}
loader.deregister();
