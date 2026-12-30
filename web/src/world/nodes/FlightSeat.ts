import { Bone, Box3, Matrix4, Mesh, SkinnedMesh, Vector3, type Group, type Object3D } from 'three';
import type { HdHandle } from './hdActors';

/** A bird or ray carries the rider above its spine. Keep a point in body
 * space, so wing tips cannot lift the rider or resize a small companion.
 * A change of detail replaces the spine and rebuilds this point once. */
export class FlightSeat {
  private spine?: Object3D;
  private readonly seat = new Vector3();
  private readonly local = new Vector3();
  private readonly matrix = new Matrix4();
  private readonly bounds = new Box3();
  private readonly bindings = new WeakMap<Object3D,Vector3>();

  private activeBody(hd:HdHandle) {
    const socket=hd.socket('body');
    if (socket) return socket;
    // Both levels may be drawn during a fade. Keep using the current one
    // until hidden, then follow a live skeleton, never its frozen sibling.
    for (let node=this.spine; node?.visible; node=node.parent ?? undefined) {
      if (node===hd.root) return this.spine;
    }
    let body:Object3D|undefined;
    hd.root.traverseVisible(node=>{
      if (!body && node.name==='body') body=node;
    });
    return body;
  }

  private bind(group:Group, spine:Object3D, hd?:HdHandle) {
    this.spine=spine;
    const {bounds,local,matrix}=this;
    const prior=this.bindings.get(spine);
    if (prior) { this.seat.copy(prior); return; }
    bounds.makeEmpty();
    group.updateWorldMatrix(true,true);
    const inverse=new Matrix4().copy(group.matrixWorld).invert();
    const rig=hd?.root ?? spine;
    let top=-Infinity;
    let toSpine:Matrix4|undefined;
    // Use the neutral torso profile, excluding floating marks and jewellery.
    // Rig vertices are in the bind pose, so a wing beat never changes it.
    rig.traverseVisible(node=>{
      if (!(node instanceof Mesh) || (hd && !(node instanceof SkinnedMesh)) || (!hd && node!==spine)) return;
      const bone=node instanceof SkinnedMesh && spine instanceof Bone ? node.skeleton.bones.indexOf(spine) : -1;
      if (hd && bone<0 && spine instanceof Bone) return;
      const positions=node.geometry.getAttribute('position');
      if (!positions) return;
      matrix.multiplyMatrices(inverse,node.matrixWorld);
      const previous=top;
      for(let i=0;i<positions.count;i++) {
        local.fromBufferAttribute(positions,i).applyMatrix4(matrix);
        bounds.expandByPoint(local);
        if (Math.abs(local.x)<.11 && Math.abs(local.z)<.12) top=Math.max(top,local.y);
      }
      // The positions above are unposed. Invert the *bind* transform, not
      // the current wing stroke, so mounting mid-flight cannot shift the seat.
      if (top>previous && node instanceof SkinnedMesh && bone>=0) {
        toSpine=new Matrix4().multiplyMatrices(node.skeleton.boneInverses[bone],node.bindMatrix)
          .multiply(matrix.invert());
      }
    });
    if (!Number.isFinite(top)) top=bounds.isEmpty() ? (hd ? 1 : .6)*.69 :
      bounds.min.y+(bounds.max.y-bounds.min.y)*.72;
    this.seat.set(0,top+.018,0);
    if (toSpine) this.seat.applyMatrix4(toSpine);
    else spine.worldToLocal(group.localToWorld(this.seat));
    this.bindings.set(spine,this.seat.clone());
  }

  place(group:Group, hd:HdHandle | undefined, height:number, bank:number, bob:number) {
    // Evolved quadrupeds can also fly. Centre the same authored point
    // that alignHdSockets will use once the carrier finishes loading.
    const saddle=hd?.socket('socket_saddle');
    const spine=saddle ?? (hd ? this.activeBody(hd) : group.getObjectByName('familiar-body'));
    group.rotation.set(.054,0,-.07*bank,'YXZ');
    group.position.set(0,0,0);
    if (spine?.parent && (!hd || hd.root.visible)) {
      if (saddle) {
        this.spine=undefined;
        this.local.set(0,0,0);
      } else {
        if (spine!==this.spine) this.bind(group,spine,hd);
        this.local.copy(this.seat);
      }
      group.worldToLocal(spine.localToWorld(this.local));
      this.local.multiply(group.scale).applyQuaternion(group.quaternion);
    } else {
      this.local.set(0,height*(hd ? .72 : .28),0);
    }
    const level=Math.max(1.17,this.local.y+.07)+bob;
    group.position.set(-this.local.x,level-this.local.y,-this.local.z);
    group.updateMatrixWorld(true);
    return level;
  }
}
