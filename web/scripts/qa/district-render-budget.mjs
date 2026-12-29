import assert from 'node:assert/strict';
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';

const count=mesh=>mesh.geometry.index.count/3*(mesh.count??1);
const sum=parts=>parts.reduce((total,mesh)=>total+count(mesh),0);
const sorted=values=>values.sort((a,b)=>a-b);

function foliage(mesh) {
  // The street detail meshes also contain flowers. Count their actual
  // indexed leaves, not every face in a mesh containing some foliage.
  const {index,attributes}=mesh.geometry, pigment=attributes.pigment;
  if(!pigment)return 0;
  let triangles=0;
  for(let i=0;i<index.count;i+=3) {
    const kind=pigment.array[4*index.array[i]+3];
    if(kind>=9 && kind<=13)triangles++;
  }
  return triangles;
}

function original(name,parts,drawCap,triangleCap) {
  const draws=parts.length,triangles=sum(parts);
  return {name,draws,drawCap,triangles,triangleCap,delta:triangles-triangleCap,
    withinOriginal:draws<=drawCap && triangles<=triangleCap};
}

function compareBudgets(nodes,castle,compact) {
  const core=nodes.filter(m=>castle?!m.name.startsWith('王都·'):!m.userData.quarter);
  const outer=nodes.filter(m=>!core.includes(m));
  const historical=castle?
    [original('keep',core,8,compact?47000:65000),original('city',outer,28,compact?145000:185000)]:
    [original('cross',core,18,compact?48000:64000),original('town',outer,42,compact?175000:195000)];
  const plots=outer.filter(m=>m.name===(castle?'王都·林荫':'沿街花木'));
  const detailLeaves=outer.filter(m=>!plots.includes(m)).reduce((n,m)=>n+foliage(m),0);
  const trees=sum(plots)+detailLeaves;
  const masonry=sum(outer)-trees;
  const crown=core.filter(m=>castle?['王城·绛霞穹顶','王城·穹顶采光亭'].includes(m.name):m.name==='钟楼');
  // The old central clock had 2,709 triangles in both settings. Charge the
  // original cost to the market cross and only the new storeys separately.
  const extra=sum(crown)-(castle?0:2709);
  console.log('district sources',JSON.stringify({compact,historical,plots:plots.length,trees,masonry,extra}));
  assert.equal(crown.length,castle?2:1);
  assert.ok(core.length-(castle?2:0)<=historical[0].drawCap);
  assert.ok(sum(core)-extra<=historical[0].triangleCap,'original core');
  assert.ok(outer.length-plots.length<=historical[1].drawCap);
  assert.ok(masonry<=historical[1].triangleCap,'outer stonework and shops');
  assert.ok(extra>0 && extra<=(castle?(compact?9300:12000):4500),'crown or belfry');
  assert.ok(plots.length>0 && plots.length<=(castle?52:42),'vegetation cells');
  assert.ok(trees>0 && trees<=(castle?(compact?275000:385000):(compact?250000:335000)),'trees');
  assert.ok(sum(nodes)<=(castle?(compact?440000:590000):(compact?430000:540000)),'total district');
}

// r170 prepares both the WEBGL_multi_draw command and the individual
// fallback ranges in onBeforeRender. Exercise that CPU path without
// allocating a renderer, compiling shaders or touching a graphics context.
function projected(district,source,at,target) {
  const camera=new PerspectiveCamera(49,16/9,.5,1500);
  camera.position.set(...at);
  camera.lookAt(...target);
  camera.updateMatrixWorld(true);
  district.update(0,camera.position);
  district.group.updateMatrixWorld(true);
  const matrix=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const world=new Frustum().setFromProjectionMatrix(matrix);
  const local=new Frustum().setFromProjectionMatrix(matrix.multiply(district.group.matrixWorld));
  const expected=[],selected=[];
  for(const {obj,faces,box,sphere} of source) {
    if(!obj.visible)continue;
    if(obj.parent?world.intersectsObject(obj):local.intersectsBox(box)&&local.intersectsSphere(sphere))
      expected.push(faces);
  }
  let draws=0;
  for(const mesh of district.group.children) {
    if(!mesh.visible || !world.intersectsObject(mesh))continue;
    if(mesh.isBatchedMesh){
      mesh.onBeforeRender({coordinateSystem:camera.coordinateSystem},null,camera,mesh.geometry,mesh.material);
      for(let i=0;i<mesh._multiDrawCount;i++){
        const start=mesh._multiDrawStarts[i]/mesh.geometry.index.array.BYTES_PER_ELEMENT;
        const countHere=mesh._multiDrawCounts[i];
        assert.ok(start>=0 && countHere>0 && start+countHere<=mesh.geometry.index.count);
        selected.push(countHere/3);
      }
      if(mesh._multiDrawCount)draws++;
    } else {
      selected.push(count(mesh));
      draws++;
    }
  }
  assert.deepEqual(sorted(selected),sorted(expected),'visible source faces differ after batching');
  assert.ok(draws>0 && draws<=selected.length);
  return {draws,individualRanges:selected.length,triangles:selected.reduce((a,b)=>a+b,0)};
}

export async function verifyDistrictBudget(vite,district,kind,compact) {
  const castle=kind==='castle';
  const {batchDistrict,disposeDistrictBatches}=await vite.ssrLoadModule('/world/render/staticBatches.ts');
  const nodes=district.group.children.slice(),triangles=sum(nodes);
  compareBudgets(nodes,castle,compact);
  const source=nodes.map(obj=>{
    const g=obj.geometry;
    if(!g.boundingBox)g.computeBoundingBox();
    if(!g.boundingSphere)g.computeBoundingSphere();
    const motion=obj.material.customProgramCacheKey()==='market-pigments'?.6:2;
    const sphere=g.boundingSphere.clone();
    sphere.radius+=motion;
    return {obj,faces:count(obj),sphere,box:g.boundingBox.clone().expandByScalar(motion+.01)};
  });
  for(const step of batchDistrict(district.group))void step;
  const packed=district.group.children;
  assert.equal(sum(packed),triangles,'all original triangles must survive packing');
  assert.ok(packed.length<=(castle?(compact?7:8):5),'post-batch mesh count');
  const views=castle?
    [[[792,76,147],[747,127,-119]],[[747,65,-53],[747,76,-134]]]:
    [[[-55.38,6.19,-18.16],[-160,4.43,-24.53]],[[-263,42,125],[-320,44,121]]];
  const shots=views.map(([at,target])=>projected(district,source,at,target));
  // The first shot is the approach. The second is already inside the street.
  // Cap both the multi-draw path and the number of ranges in its fallback.
  const limits=castle?(compact?[330000,300000]:[395000,425000]):(compact?[270000,285000]:[310000,370000]);
  const ranges=castle?[75,56]:[73,68];
  for(const [i,shot] of shots.entries()) {
    assert.ok(shot.triangles>0 && shot.triangles<triangles);
    assert.ok(shot.triangles<=limits[i],'projected triangle budget');
    assert.ok(shot.individualRanges<=ranges[i],'per-draw fallback budget');
  }
  console.log('district submissions',JSON.stringify({kind,compact,before:nodes.length,
    batched:packed.length,triangles,shots}));
  disposeDistrictBatches(district.group);
}
