import * as THREE from 'three';
import type { ScenicBatch } from './farScenery';
import { sampleWorldWind } from './painterly/worldUniforms';

interface Whale {
  carrier: THREE.Object3D;
  root: THREE.Object3D;
  center: number;
  pose(time: number, dt: number, breath: number): void;
  wake(): THREE.Object3D | undefined;
  mouth(out: THREE.Vector3): void;
}

// World-space wisps left by the tail. A single point draw uses soft edges,
// depth testing and staggered lifetimes so no transparent card sorting is needed.
function vaporWake(scene: ScenicBatch, actor: Whale) {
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
    const tail = actor.wake();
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

// One draw for three travelling capillary waves. Each front remembers the
// position and direction of the mouth when its note started. Camera motion
// or a change of course can never drag a previous note through the animal.
function song(scene: ScenicBatch, actor: Whale) {
  const count = 3, steps = scene.compact ? 56 : 72;
  const fronts = Array.from({ length: count }, () => ({
    born: -1, center: new THREE.Vector3(), heading: new THREE.Vector3(),
    side: new THREE.Vector3(), up: new THREE.Vector3(),
  }));
  const stride = 2 * (steps + 1);
  const positions = new THREE.BufferAttribute(new Float32Array(count * stride * 3), 3)
    .setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * stride * 2), 2);
  const phase = new THREE.BufferAttribute(new Float32Array(count * stride).fill(1), 1)
    .setUsage(THREE.DynamicDrawUsage);
  const indices: number[] = [];
  const cs = new Float32Array(steps + 1), sn = cs.slice();
  for (let i = 0; i <= steps; i++) {
    const angle = Math.PI * 2 * i / steps;
    cs[i] = Math.cos(angle);
    sn[i] = Math.sin(angle);
    for (let j = 0; j < count; j++) {
      const a = j * stride + 2 * i;
      uv.setXY(a, i / steps, -1);
      uv.setXY(a + 1, i / steps, 1);
      if (i < steps) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry().setIndex(indices);
  geometry.setAttribute('position', positions).setAttribute('uv', uv).setAttribute('phase', phase);
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute float phase;
      varying vec3 vWave;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vWave = vec3(uv, phase);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWave;
      void main() {
        float t = vWave.z;
        float theta = 6.2831853 * vWave.x;
        float d = vWave.y + .07 * sin(theta * 6. - t * 9.);
        float edge = 1. - smoothstep(.73, 1., abs(vWave.y));
        float crest = exp(-48. * d*d) + .53 * exp(-93. * (d+.46)*(d+.46));
        float comb = .76 + .16 * sin(theta * 3. + t * 7.) + .08 * sin(theta * 11. - t * 13.);
        float sparkle = pow(max(0.,cos(theta * 17. - 4.*t)),18.) * crest;
        vec3 color = mix(vec3(.13,.65,.91),vec3(.69,1.,1.),min(1.,crest));
        color = mix(color,vec3(1.,.89,.58),sparkle*.77);
        float alpha = edge * (.14 + .58 * crest + .31 * sparkle) * comb;
        alpha *= smoothstep(0.,.085,t) * (1. - smoothstep(.47,1.,t));
        gl_FragColor = vec4(color,alpha);
      }`,
  });
  material.forceSinglePass = true;
  const waves = new THREE.Mesh(geometry, material);
  waves.name = '云鲸 · 鸣波';
  waves.frustumCulled = waves.visible = false;
  waves.userData.skipPainterlyAir = true;
  waves.raycast = () => {};
  scene.group.add(waves);
  scene.onDispose(() => {
    waves.removeFromParent();
    geometry.dispose();
    material.dispose();
  });
  const center = new THREE.Vector3(), radial = new THREE.Vector3();
  let previous = -1;
  return (time: number) => {
    if (!actor.root.visible) { waves.visible = false; return; }
    if (time === previous) return;
    previous = time;
    let active = false;
    for (let j = 0; j < count; j++) {
      const front = fronts[j];
      const born = Math.floor(time / 14.4) * 14.4 + .84 + .77 * j;
      const age = (time - born) / 4.4;
      if (age < 0 || age >= 1) {
        if (front.born >= 0) {
          phase.array.fill(1, j * stride, (j + 1) * stride);
          front.born = -1;
        }
        continue;
      }
      active = true;
      if (born !== front.born) {
        front.born = born;
        actor.mouth(front.center);
        scene.group.worldToLocal(front.center);
        front.heading.set(0, 0, 1).applyQuaternion(actor.carrier.quaternion);
        // A shallow oblique outward wave is visible both from the gorge and
        // from above. The cross products keep its transverse axes orthogonal.
        front.side.set(1, 0, 0).applyQuaternion(actor.carrier.quaternion);
        front.up.crossVectors(front.heading, front.side).normalize()
          .addScaledVector(front.heading, -.43).normalize();
      }
      center.copy(front.center).addScaledVector(front.heading, age * 8.4);
      center.y -= age * (1.5 + age * 1.2);
      const radius = .54 + 10.6 * age, width = .25 + .48 * age;
      for (let i = 0; i <= steps; i++) {
        const k = j * stride + i * 2;
        radial.copy(front.side).multiplyScalar(cs[i]).addScaledVector(front.up, sn[i]);
        const wave = .14 * Math.sin(6 * Math.PI * i / steps - 5.6 * age) * age;
        const u = center.x + wave * front.heading.x;
        const v = center.y + wave * front.heading.y;
        const w = center.z + wave * front.heading.z;
        for (let edge = 0; edge < 2; edge++) {
          const r = radius + (edge ? width : -width);
          positions.setXYZ(k + edge, u + radial.x * r, v + radial.y * r, w + radial.z * r);
          phase.setX(k + edge, age);
        }
      }
    }
    waves.visible = active;
    if (active) positions.needsUpdate = phase.needsUpdate = true;
  };
}

export function whalePassage(scene: ScenicBatch, actor: Whale) {
  const mist = vaporWake(scene, actor);
  const sing = song(scene, actor);
  const { carrier } = actor;
  const center = new THREE.Vector3();
  let last = 0, lift = 0, velocity = 0;
  scene.animate((time, _height, viewer) => {
    const dt = Math.max(0, time - last);
    last = time;
    // The cirque opens west of the lookout. At the northern turn the
    // flukes sweep 21 m behind the pivot, towards the high east wall.
    // Climb into the turn and dip towards the lookout on the way back.
    const clock = time * .135;
    const phase = clock + .105 * Math.sin(2 * clock);
    const sine = Math.sin(phase), cosine = Math.cos(phase);
    const x = -7 - 10 * sine, z = -50 + 6 * cosine;
    const y = 21.3 - 2.8 * cosine - .4 * Math.cos(2 * phase) - .3 * Math.sin(2 * phase);
    // First derivative in phase, so the nose stays tangent through the seam.
    const dx = -10 * cosine, dz = -6 * sine;
    const rise = 2.8 * sine + .8 * Math.sin(2 * phase) - .6 * Math.cos(2 * phase);
    const speed = Math.hypot(dx, dz);

    // Give a passing glider room. Measure from the unperturbed route, so
    // neither the lift itself nor visitors on the upper islands pull it away.
    if (dt > 0) {
      let goal = 0;
      if (viewer) {
        scene.group.localToWorld(center.set(x,y,z));
        const horizontal = Math.hypot(center.x-viewer.x,center.z-viewer.z);
        const vertical = Math.abs(center.y-viewer.y-1);
        goal = 13 * (1 - THREE.MathUtils.smoothstep(horizontal,26,64))
          * (1 - THREE.MathUtils.smoothstep(vertical,5,15));
      }
      // Exact critically damped response to a constant target over this tick.
      const offset = lift - goal, slope = velocity + 2.6 * offset;
      const decay = Math.exp(-2.6 * dt);
      lift = goal + (offset + dt * slope) * decay;
      velocity = (velocity - 2.6 * dt * slope) * decay;
    }
    carrier.position.set(x, y + lift - actor.center, z);
    carrier.rotation.set(-Math.atan2(rise, speed), Math.atan2(dx, dz),
      .044 + .093 * sine * sine + .037 * Math.sin(phase * 2 - .6), 'YXZ');
    const breath = .5 + .5 * Math.cos((time - .84) * Math.PI / 3.6);
    actor.pose(time, dt, breath);
    mist(dt, dx / speed, dz / speed);
    sing(time);
  });
}
