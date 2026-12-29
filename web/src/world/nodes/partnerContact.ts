import { type Object3D, Vector3 } from 'three';

export interface PartnerContact {
  target: Object3D;
  /** A surface point and outward normal in the animated target's local space. */
  point?: Vector3;
  normal?: Vector3;
}

const marks = new WeakMap<Object3D, PartnerContact>();
const listeners = new WeakMap<Object3D, () => void>();

/** Publish after posing the animal. Reuse vectors, including during a LOD swap. */
export function setPartnerContact(actor: Object3D, target?: Object3D, point?: Vector3, normal?: Vector3,
    surface?: {vertex?: number; triangle?: number}) {
  if (!target) {
    marks.delete(actor);
    delete actor.userData.partnerContact;
    return;
  }
  let mark = marks.get(actor);
  if (!mark) marks.set(actor, mark = {target});
  mark.target = target;
  mark.point = point;
  mark.normal = normal;
  // Expose a serializable correspondence for the draw-pass probe. Do not
  // put the actual mesh in userData, which would introduce a scene cycle.
  const visible = actor.userData.partnerContact ??= { point: new Vector3() };
  visible.target = target.uuid;
  if (point) visible.point.copy(point);
  else visible.point.set(0,0,0);
  visible.vertex = surface?.vertex;
  visible.triangle = surface?.triangle;
  listeners.get(actor)?.();
}

export function getPartnerContact(actor: Object3D) {
  return marks.get(actor);
}

/** The companion updates after the traveller in the field. Finish the reach
 * against its new pose before the same frame's scene traversal. */
export function onPartnerContact(actor: Object3D, finish?: () => void) {
  if (finish) listeners.set(actor, finish);
  else listeners.delete(actor);
}
