import * as THREE from 'three';
import type { WorldIslandDef } from '../graph/worldContent';
import { sampleContinentHeight } from './macroTerrain';

const Y_AXIS = new THREE.Vector3(0, 1, 0);

type StationView = { position: THREE.Vector3; lookAt: THREE.Vector3; reach: number };

/** The observation arm for a ruin must stop before a
 * neighbouring court or cliff. Keep the bearing and platform clearance. */
export function stationApproachView(
  station: WorldIslandDef, view: { position: THREE.Vector3; lookAt: THREE.Vector3 },
  barriers: readonly { x:number; z:number; radius:number }[],
): StationView {
  const { lookAt } = view;
  const arm = view.position.clone().sub(lookAt);
  if (station.chapterId === '1.4') arm.applyAxisAngle(Y_AXIS, -Math.PI * .58);
  // See the full wave from the river side of the blue-roofed lodge.
  if (station.chapterId === '2.5') arm.applyAxisAngle(Y_AXIS, -.95);
  const length = Math.hypot(arm.x,arm.z);
  let reach = 1;
  for (const {x,z,radius} of barriers) {
    const dx=x-lookAt.x, dz=z-lookAt.z;
    const along=(dx*arm.x+dz*arm.z)/length;
    const across=(dx*arm.z-dz*arm.x)/length;
    const chord=(radius+2.4)**2-across**2;
    if (along<=0 || chord<=0 || dx*dx+dz*dz<=radius*radius) continue;
    reach=Math.min(reach,Math.max(.52,(along-Math.sqrt(chord))/length));
  }
  const position = lookAt.clone().addScaledVector(arm,reach);
  const lift = station.chapterId === '2.5' ? 3 : 0;
  position.y = Math.max(view.position.y + lift, sampleContinentHeight(position.x,position.z)+4.5);
  return { position, lookAt, reach };
}
