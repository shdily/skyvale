import * as THREE from 'three';

interface Batch {
  mesh:THREE.InstancedMesh;
  boxes:THREE.Box3[];
  source:Float32Array;
  slots:Uint32Array;
  hidden:boolean;
  reordered:boolean;
}

// Eaves and window spill are a constant instanced record for each palace part.
// Leave any future meshes with per-copy colours, morphs or divisors alone. Their
// payload would need the same permutation as the matrices.
function hasUniquePayload(mesh:THREE.InstancedMesh) {
  if(mesh.instanceColor || mesh.morphTexture)return true;
  const attributes=mesh.geometry.attributes;
  for(const key in attributes) {
    const a=attributes[key];
    if(a instanceof THREE.InstancedBufferAttribute && a.meshPerAttribute<mesh.count)return true;
    if(a instanceof THREE.InterleavedBufferAttribute && a.data instanceof THREE.InstancedInterleavedBuffer
      && a.data.meshPerAttribute<mesh.count)return true;
  }
  return false;
}

/**
 * Colour-pass visibility for the static exterior only. Call update after the
 * final camera pose. Restore the complete scene before warmup or shadow baking.
 * The palace retains ownership of every geometry, material and instance buffer.
 */
export class PinkPalaceVisibility {
  private palace:THREE.Group|null;
  private readonly batches:Batch[]=[];
  private readonly frustum=new THREE.Frustum();
  private readonly view=new THREE.Matrix4();
  private readonly clip=new THREE.Matrix4();

  constructor(palace:THREE.Group) {
    this.palace=palace;
    const placement=new THREE.Matrix4();
    palace.traverse(mesh=>{
      if(!(mesh instanceof THREE.InstancedMesh) || !mesh.visible || !mesh.count || hasUniquePayload(mesh))return;
      const box=mesh.geometry.boundingBox;
      if(!box || box.isEmpty())return;
      const boxes:THREE.Box3[]=[];
      const slots=new Uint32Array(mesh.count);
      for(let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,placement);
        // Local bounds include all Blender vertices, even the finials and
        // window inlays. Slightly expand them for raster precision at the rim.
        boxes.push(box.clone().applyMatrix4(placement).expandByScalar(.05));
        slots[i]=i;
      }
      const source=new Float32Array(mesh.instanceMatrix.array);
      this.batches.push({mesh,boxes,source,slots,hidden:false,reordered:false});
    });
  }

  update(camera:THREE.Camera) {
    if(!this.palace)return;
    if(camera instanceof THREE.ArrayCamera) {
      this.restore();
      return;
    }
    camera.updateWorldMatrix(true,false);
    this.palace.updateWorldMatrix(true,true);
    this.view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    let previous:THREE.Matrix4|undefined;
    for(let k=0;k<this.batches.length;k++) {
      const batch=this.batches[k];
      const {mesh,boxes,source,slots}=batch;
      // Form planes in local space so nonuniform scaling and moving parents
      // cannot leave stale world bounds. The eleven normal batches share them.
      if(!previous || !previous.equals(mesh.matrixWorld)) {
        this.clip.multiplyMatrices(this.view,mesh.matrixWorld);
        this.frustum.setFromProjectionMatrix(this.clip,camera.coordinateSystem);
        previous=mesh.matrixWorld;
      }
      const dest=mesh.instanceMatrix.array;
      let size=0,dirty=false;
      for(let i=0;i<boxes.length;i++) {
        if(!this.frustum.intersectsBox(boxes[i]))continue;
        if(slots[size]!==i) {
          const from=16*i,to=16*size;
          for(let j=0;j<16;j++)dest[to+j]=source[from+j];
          slots[size]=i;
          dirty=true;
        }
        size++;
      }
      if(dirty) {
        mesh.instanceMatrix.needsUpdate=true;
        batch.reordered=size!==boxes.length;
      }
      mesh.count=size;
      if(size===0 && mesh.visible) {
        mesh.visible=false;
        batch.hidden=true;
      }else if(size>0 && batch.hidden) {
        mesh.visible=true;
        batch.hidden=false;
      }
    }
  }

  restore() {
    for(let k=0;k<this.batches.length;k++) {
      const batch=this.batches[k];
      const {mesh,source,slots}=batch;
      if(batch.reordered) {
        mesh.instanceMatrix.array.set(source);
        mesh.instanceMatrix.needsUpdate=true;
        for(let i=0;i<slots.length;i++)slots[i]=i;
        batch.reordered=false;
      }
      mesh.count=slots.length;
      if(batch.hidden) {
        mesh.visible=true;
        batch.hidden=false;
      }
    }
  }

  dispose() {
    this.restore();
    this.batches.length=0;
    this.palace=null;
  }
}
