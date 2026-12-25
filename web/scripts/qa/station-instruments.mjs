import { createServer } from 'vite';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { Raycaster, Vector3, Box3 } from 'three';
import assert from 'node:assert/strict';

const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
try {
  const { StationInstrument } = await vite.ssrLoadModule('/src/world/theater/StationInstrument.ts');
  const { stationModel } = await vite.ssrLoadModule('/src/world/theater/stationModels.ts');
  const { disposeSubtree } = await vite.ssrLoadModule('/src/scene3d/shared/studioKit.ts');
  const dir = 'src/world/theater/instruments/';
  const report = [];
  for (const name of (await readdir(dir)).filter(n=>n.endsWith('.json'))) {
    const id = name.slice(0,-5);
    const model = stationModel(id);
    if (!id.startsWith('sector-')) assert(model,id);
    const items = JSON.parse(await readFile(dir+name,'utf8'));
    const {length:choices} = model?.choices ?? [];
    if (process.env.ECHO_TRACE) console.log(id);
    const rig = new StationInstrument(items);
    assert.deepEqual(rig.targets.map(t=>t.userData.lessonChoice).sort(),Array.from({length:choices},(_,i)=>i));
    const materials = new Set(), geometries = new Set();
    rig.group.traverse(mesh=>{
      if (!mesh.isMesh) return;
      assert(mesh.material.isMeshLambertMaterial && !mesh.material.map, name);
      assert(mesh.material.color.toArray().every(Number.isFinite),name);
      for (const att of Object.values(mesh.geometry.attributes)) assert(att.array.every(Number.isFinite),name);
      materials.add(mesh.material);
      geometries.add(mesh.geometry);
    });
    let states=0;
    for (let mode=0;mode<Math.max(1,choices);mode++) {
      for (let step=0;step<8;step++) {
        rig.show(mode,step/7);
        rig.group.updateMatrixWorld(true);
        rig.group.traverse(o=>assert(o.matrixWorld.elements.every(Number.isFinite),name));
        states++;
      }
      const target=rig.targets.find(t=>t.userData.lessonChoice===mode);
      if(target) {
        const center=new Box3().setFromObject(target).getCenter(new Vector3());
        const dir=new Vector3(0,-1,0);
        const ray=new Raycaster(center.addScaledVector(dir,-.35),dir);
        assert.equal(ray.intersectObjects(rig.targets,false)[0]?.object.id,target.id,id+' pick '+mode);
        assert.equal(target.material.emissiveIntensity,.94);
      }
    }
    const resources=new Set([...materials,...geometries]);
    for (const res of resources) res.addEventListener('dispose',()=>resources.delete(res));
    disposeSubtree(rig.group);
    assert.equal(resources.size,0,name);
    report.push({id,choices,states,parts:items.length,meshes:geometries.size,paints:materials.size});
  }
  assert.equal(report.length,24);
  assert.equal(report.reduce((n,e)=>n+e.choices,0),87);
  if (process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2));
  console.table(report);
} finally {
  await vite.close();
}
