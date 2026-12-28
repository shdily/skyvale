import * as THREE from 'three';
import { acquireHd, type HdHandle } from '../nodes/hdActors';
import { getHdModel } from '../nodes/assetRegistry';
import { sampleWorldWind } from './painterly/worldUniforms';
import { skyWhale as sculptWhale } from './coarseSkyWhale';
import type { ScenicBatch } from './farScenery';

// World-space wisps left by the tail. A single point draw uses soft edges,
// depth testing and staggered lifetimes so no transparent card sorting is needed.
function vaporWake(scene: ScenicBatch, actor: HdHandle) {
  const count = 64;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const age = new THREE.BufferAttribute(new Float32Array(count).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
  const velocity = new Float32Array(count * 2);
  const geometry = new THREE.BufferGeometry().setAttribute('position', positions).setAttribute('life', age);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute float life;
      varying float density;
      void main(){
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        float distanceFade = smoothstep(4.0, 13.0, -view.z);
        gl_PointSize = clamp((1350.0 + life * 2400.0) / max(1.0, -view.z), 2.0, 110.0);
        density = distanceFade * smoothstep(0.0, .1, life) * (1.0-smoothstep(.22,1.0,life));
      }`,
    fragmentShader: `
      varying float density;
      void main(){
        vec2 q = gl_PointCoord*2.0 - 1.0;
        float soft = max(0.,1.-dot(q,q));
        gl_FragColor = vec4(.61,.90,1.0, .21*density*soft*soft);
      }`,
  });
  const wake = new THREE.Points(geometry, material);
  wake.name = '云鲸 · 尾雾';
  wake.frustumCulled = false;
  wake.visible = false;
  wake.userData.skipPainterlyAir = true;
  scene.group.add(wake);
  const origin = new THREE.Vector3(), wind = new THREE.Vector3();
  const localWind = new THREE.Quaternion().copy(scene.group.quaternion).invert();
  let emitted = 0, head = 0;
  scene.onDispose(() => {
    wake.removeFromParent();
    material.dispose();
    geometry.dispose();
  });
  return (dt: number, forwardX: number, forwardZ: number) => {
    const tail = actor.socket('socket_wake');
    wake.visible = actor.root.visible && !!tail;
    if (!wake.visible || !tail || dt <= 0) return;
    scene.group.worldToLocal(tail.getWorldPosition(origin));
    sampleWorldWind(wind).applyQuaternion(localWind);
    emitted = Math.min(emitted + dt * 25, 4);
    while (emitted >= 1) {
      emitted -= 1;
      const offset = Math.sin(head * 2.4);
      // Store each wisp's launch vector. Particles already in the air should
      // keep drifting behind the previous heading as the whale banks.
      velocity[head * 2] = -2.3 * forwardX - .48 * forwardZ * offset;
      velocity[head * 2 + 1] = -2.3 * forwardZ + .48 * forwardX * offset;
      age.setX(head, 0);
      positions.setXYZ(head, origin.x - forwardZ * 1.3 * offset,
        origin.y + .45 * offset, origin.z + forwardX * 1.3 * offset);
      head = (head + 1) % count;
    }
    for (let i = 0; i < count; i++) {
      const life = age.getX(i);
      if (life >= 1) continue;
      age.setX(i, Math.min(1, life + dt / 2.55));
      positions.setXYZ(i, positions.getX(i) + dt * (velocity[i * 2] + wind.x),
        positions.getY(i) + dt * (.55 + .3 * Math.sin(i * 1.7)),
        positions.getZ(i) + dt * (velocity[i * 2 + 1] + wind.z));
    }
    positions.needsUpdate = age.needsUpdate = true;
  };
}

export function skyWhale(scene: ScenicBatch) {
  const model = getHdModel('sky-whale');
  if (!model) return sculptWhale(scene);
  const carrier = new THREE.Group();
  carrier.name = '云鲸';
  scene.group.add(carrier);
  const actor = acquireHd(model.entityId, carrier)!;
  const mist = vaporWake(scene, actor);
  let last = 0;
  scene.animate((time, height) => {
    const dt = Math.max(0, time - last);
    last = time;
    // Close the path inside the existing 20 x 12 m patrol envelope. Its
    // derivative never vanishes, so +Z can follow it through both turns.
    const phase = time * .135;
    const sine = Math.sin(phase), cosine = Math.cos(phase);
    const dx = -10 * cosine, dz = -6 * sine;
    const speed = Math.hypot(dx, dz);
    const rise = 2.5 * Math.cos(2 * phase);
    carrier.position.set(-10 * sine,
      Math.max(16, height + 14) + 1.25 * Math.sin(2 * phase) - model.heightM * .5,
      -49 + 6 * cosine);
    carrier.rotation.set(-Math.atan2(rise, speed), Math.atan2(dx, dz),
      .036 + .066 * sine * sine, 'YXZ');
    actor.update(dt, 'swim');
    mist(dt, dx / speed, dz / speed);
  });
  scene.onDispose(() => actor.release());
}
