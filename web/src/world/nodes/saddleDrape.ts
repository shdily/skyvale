import { BufferGeometry, MathUtils, Matrix3, Matrix4, Object3D, SkinnedMesh, Vector3 } from 'three';

const smooth = MathUtils.smoothstep;
// Start and end of the flexible fabric outside each attachment, in metres.
const seams: Record<string, readonly [number,number]> = {
  chest:[.265,.37], hips:[.19,.29], upper_leg:[.12,.17], upper_arm:[.14,.22],
  hand:[.14,.25], forearm:[.065,.16], hem:[0,0], cape:[0,0], cape_tip:[0,0],
};

/** Place loose fabric on the cantle and fold side panels behind the mane.
 * All dimensions are relative to the physical saddle, independent of the
 * camera and costume height. The sleeve cuff and the boot keep their pose. */
function fold(p: Vector3, weight: number) {
  const x=Math.abs(p.x), y=p.y;
  const back=1-smooth(p.z,-.62,-.39);
  const crest=.029*(1-smooth(x,.08,.18));
  const support=.036+crest-.5*Math.max(0,x-.10)+.13*back;
  p.y+=Math.max(0,support-y)*weight*(1-smooth(x,.265,.39));
  const edge=.08-2.32*(x-.17);
  const bend=Math.max(0,p.z-edge)*weight*smooth(p.y,-.39,-.09)*
    (1-smooth(y,.82,1))*(1-smooth(x,.66,.81));
  p.x-=Math.sign(p.x)*.26*bend;
  p.z-=.447*bend;
  p.y+=.06*bend;
}

/** Bake the riding fold once per visible costume LOD. The normal skinning
 * pipeline then carries the folds through the gait, wind and gestures. No
 * shared geometry, rest transforms or attachment scales are changed. */
function fittedGeometry(mesh: SkinnedMesh, frame: Object3D, seat: Object3D, full: boolean) {
  frame.updateWorldMatrix(true,true);
  const inv=new Matrix4().copy(frame.matrixWorld).invert();
  const origin=new Vector3().setFromMatrixPosition(seat.matrixWorld).applyMatrix4(inv);
  const toSeat=new Matrix4().makeTranslation(-origin.x,-origin.y,-origin.z).multiply(inv);
  const toFrame=toSeat.clone().multiply(mesh.matrixWorld);
  const { geometry, skeleton }=mesh;
  const { position,skinIndex,skinWeight }=geometry.attributes;
  const input=toFrame.clone().multiply(mesh.bindMatrixInverse);
  const anchors=skeleton.bones.map(b=>new Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(toSeat));
  const panels=skeleton.bones.map(b=>{
    const part=b.name.replace(/_[lr]$/,'');
    return full || part==='chest' ? seams[part] : undefined;
  });
  const transforms=skeleton.bones.map((bone,i)=>input.clone().multiply(bone.matrixWorld)
    .multiply(skeleton.boneInverses[i]).multiply(mesh.bindMatrix));
  const bind=new Vector3(), posed=new Vector3(), delta=new Vector3();
  const matrix=new Matrix4(), inverse=new Matrix3();
  let copy: BufferGeometry | undefined;
  for(let i=0;i<position.count;i++) {
    const joint=skinIndex.getX(i), range=panels[joint];
    if (!range) continue;
    const elements=matrix.elements;
    elements.fill(0);
    for(let j=0;j<4;j++) {
      const weight=skinWeight.getComponent(i,j);
      if (!weight) continue;
      const bone=transforms[skinIndex.getComponent(i,j)].elements;
      for(let k=0;k<16;k++) elements[k]+=weight*bone[k];
    }
    bind.fromBufferAttribute(position,i);
    posed.copy(bind).applyMatrix4(matrix);
    const amount=range[1] ? smooth(posed.distanceTo(anchors[joint]),range[0],range[1]) : 1;
    if (!amount) continue;
    fold(delta.copy(posed),amount);
    delta.sub(posed);
    if (delta.lengthSq()<1e-12) continue;
    // Transform the correction, not the absolute position, through the
    // inverse blended skin. This keeps weighted seams continuous.
    inverse.setFromMatrix4(matrix).invert();
    bind.add(delta.applyMatrix3(inverse));
    copy ??= geometry.clone();
    copy.attributes.position.setXYZ(i,bind.x,bind.y,bind.z);
  }
  if (copy) {
    copy.computeVertexNormals();
    copy.computeBoundingBox();
    copy.computeBoundingSphere();
  }
  return copy;
}

export class SaddleDrape {
  private readonly mesh?: SkinnedMesh;
  private readonly seat?: Object3D;
  private readonly full: boolean;
  private original?: BufferGeometry;
  private folded?: BufferGeometry;

  constructor(private readonly frame: Object3D) {
    const leg=frame.getObjectByName('shin_l')?.position.length() ?? 0;
    const mantle=-(frame.getObjectByName('cape')?.position.z ?? 0);
    this.full=leg>.5;
    if (!leg || (!this.full && mantle<=leg)) return;
    this.seat=frame.getObjectByName('socket_seat');
    this.mesh=frame.getObjectByProperty('isSkinnedMesh',true) as SkinnedMesh | undefined;
  }

  setMounted(riding: boolean) {
    if (!this.mesh || !this.seat) return;
    if (riding && !this.original) {
      this.original=this.mesh.geometry;
      this.folded=fittedGeometry(this.mesh,this.frame,this.seat,this.full);
    }
    if (this.original && this.folded) this.mesh.geometry=riding ? this.folded : this.original;
  }

  dispose() {
    this.setMounted(false);
    this.folded?.dispose();
    this.folded=undefined;
    this.original=undefined;
  }
}
