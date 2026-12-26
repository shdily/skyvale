import { createCutStone } from '@/world/render/painterly/cutStone';
import * as THREE from 'three';
import { createVolumetricBeamMaterial } from '@/scene3d/shared/studioKit';
import {
  createBrushedBronzeMaterial,
  createHexDeckMaterial,
  createWeatheredStoneMaterial,
  getGroundContactAoTexture,
  getHoloScreenTexture,
} from '@/world/render/pbrMaterials';

/**
 * AAA Grounded Continental Sanctuary & Monument Foundation Builder.
 *
 * Replaces floating space-station coasters with heavy, terrain-anchored
 * gothic-sci-fi foundations across all 21 knowledge landmarks:
 * - Flared weathered basalt-stone retaining plinth plunging 5.6m into the earth
 *   (zero floating gaps on sloped mountain terraces!)
 * - Soft baked radial Ground Contact Ambient Occlusion Decal anchoring base to ground
 * - Stepped chamfered stone/titanium collar, antique-bronze trim, & seamless hex deck
 * - Carved ceremonial approach staircase descending toward the golden road
 * - 4 sculpted sloped stone-and-steel buttress pylons casting crisp shadows
 */

export interface OrbitalDeckHandle {
  group: THREE.Group;
  deckY: number;
  ringMat: THREE.MeshLambertMaterial;
  setAccent: (hex: string) => void;
  update: (dt: number) => void;
}

const RUIN_STONE = {
  'sector-start': { wall: '#f2ddbd', molding: '#d7c0a0', coping: '#ffedcc', inset: '#cbac84' },
  'sector-arch': { wall: '#e4ddd0', molding: '#aeb6a2', coping: '#f7eed5', inset: '#afae91' },
  'sector-deep': { wall: '#ded3cd', molding: '#b6a1a0', coping: '#f2dbbd', inset: '#988da0' },
} as const;

export function buildOrbitalPlatform(options: {
  radius: number;
  accent: string;
  sectorId: string;
  dockAngle?: number;
  sides?: number;
  /** Local height of terrain along the outer edge of this terrace. */
  edgeGround?: (x: number, z: number) => number;
}): OrbitalDeckHandle {
  const { radius, accent, sectorId, dockAngle = 0.65, sides = 8 } = options;
  const group = new THREE.Group();
  group.name = 'continental-plinth';
  const deckY = 1.65;

  const stone = RUIN_STONE[sectorId as keyof typeof RUIN_STONE] ?? RUIN_STONE['sector-start'];
  const stoneMat = createWeatheredStoneMaterial(stone.wall);
  const lowerMolding = createWeatheredStoneMaterial(stone.molding);
  const upperMolding = createWeatheredStoneMaterial(stone.coping);
  const bronzeMat = createBrushedBronzeMaterial('#d9b37e');
  const deckMat = createHexDeckMaterial(stone.inset, accent, 0.15);

  const ringMat = new THREE.MeshLambertMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 0.92,
  });
  const screenMat = new THREE.MeshBasicMaterial({
    map: getHoloScreenTexture(),
    color: accent,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // 1. Soft baked Ground Contact Ambient Occlusion shadow grounding the entire monument!
  const aoDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 3.15, radius * 3.15),
    new THREE.MeshBasicMaterial({
      map: getGroundContactAoTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  aoDecal.rotation.x = -Math.PI / 2;
  aoDecal.position.y = 0.08;
  group.add(aoDecal);

  // Keep the existing footprint and coping. On a cut bank extend the
  // foundation down to bedrock instead of leaving its underside exposed.
  const footing = radius * 1.38;
  const shoulder = deckY - 0.85;
  let baseY = shoulder - 5.6;
  if (options.edgeGround) {
    for (let i = 0; i < sides * 4; i++) {
      const angle = Math.PI * 2 * i / (sides * 4);
      baseY = Math.min(baseY, options.edgeGround(footing * Math.sin(angle), footing * Math.cos(angle)) - 0.6);
    }
  }
  const retainingBase = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.06, footing, shoulder - baseY, sides),
    createCutStone(stone.wall, 'plinth'),
  );
  retainingBase.position.y = (shoulder + baseY) / 2;
  retainingBase.castShadow = true;
  retainingBase.receiveShadow = true;
  group.add(retainingBase);

  // Upper beveled dark-titanium bastion collar
  const upperHull = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.98, radius * 1.08, 1.28, sides),
    lowerMolding,
  );
  upperHull.position.y = deckY - 0.64;
  upperHull.castShadow = true;
  upperHull.receiveShadow = true;
  group.add(upperHull);

  // Recessed seamless hexagonal armored courtyard deck
  const deckPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.9, radius * 0.92, 0.16, sides),
    deckMat,
  );
  deckPlate.position.y = deckY + 0.04;
  deckPlate.receiveShadow = true;
  group.add(deckPlate);

  // Antique-bronze architectural curb + subtle recessed hairline energy seam (NO thick neon hula hoop!)
  const bronzeCurb = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.96, 0.18, 8, sides * 4), bronzeMat);
  bronzeCurb.rotation.x = Math.PI / 2;
  bronzeCurb.position.y = deckY + 0.10;
  bronzeCurb.castShadow = true;
  bronzeCurb.receiveShadow = true;

  const seamLine = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.91, 0.045, 6, sides * 4), ringMat);
  seamLine.rotation.x = Math.PI / 2;
  seamLine.position.y = deckY + 0.14;
  group.add(bronzeCurb, seamLine);

  // 3. Four Sculpted Sloped Stone-and-Bronze Corner Buttress Pylons + subtle floating telemetry
  const holoScreens: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(a) * radius * 1.06;
    const pz = Math.sin(a) * radius * 1.06;
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(px, deckY - 0.12, pz);
    pylonGroup.rotation.y = -a;

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 1.12, 3.6, 6), stoneMat);
    plinth.position.y = -0.35;
    plinth.castShadow = true;
    plinth.receiveShadow = true;

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 0.55, 6), bronzeMat);
    cap.position.y = 1.65;
    cap.castShadow = true;

    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.18), ringMat);
    slit.position.set(-0.58, 0.65, 0);

    const spireTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.34, 0.95, 6), upperMolding);
    spireTip.position.y = 2.35;
    spireTip.castShadow = true;
    pylonGroup.add(plinth, cap, slit, spireTip);

    if (i % 2 === 0) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.2), screenMat);
      screen.position.set(0, 3.45, 0);
      screen.rotation.y = Math.PI / 2;
      pylonGroup.add(screen);
      holoScreens.push(screen);
    }

    group.add(pylonGroup);
  }

  // 4. Ceremonial Carved Stone & Titanium Approach Staircase descending to terrain!
  const dock = new THREE.Group();
  dock.rotation.y = -dockAngle;
  const stairStart = radius * 0.96;
  for (let st = 0; st < 5; st += 1) {
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.42 + st * 0.25, 3.6 + st * 0.28),
      st % 2 === 0 ? upperMolding : stoneMat,
    );
    step.position.set(stairStart + 0.55 + st * 0.88, deckY - 0.22 - st * 0.48, 0);
    step.castShadow = true;
    step.receiveShadow = true;
    dock.add(step);
  }
  for (const lz of [-1.85, 1.85]) {
    const balustrade = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.52, 0.28), bronzeMat);
    balustrade.position.set(stairStart + 2.35, deckY - 0.72, lz);
    balustrade.rotation.z = -0.38;
    balustrade.castShadow = true;
    dock.add(balustrade);
  }
  group.add(dock);
  const screenSet = new Set<THREE.Object3D>(holoScreens);
  group.traverse((obj) => {
    if (obj === group || screenSet.has(obj)) return;
    if (obj instanceof THREE.Mesh && !obj.geometry.boundingSphere) {
      obj.geometry.computeBoundingSphere();
    }
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
  });

  let clock = 0;

  return {
    group,
    deckY: deckY + 0.14,
    ringMat,
    setAccent: (hex: string) => {
      ringMat.color.set(hex);
      ringMat.emissive.set(hex);
      deckMat.emissive.set(hex);
      screenMat.color.set(hex);
    },
    update: (dt: number) => {
      clock += dt;
      for (let i = 0; i < holoScreens.length; i += 1) {
        holoScreens[i].position.y = 3.45 + Math.sin(clock * 1.9 + i * 2) * 0.14;
      }
    },
  };
}

export interface SpireBeaconHandle {
  group: THREE.Group;
  setColor: (hex: string) => void;
  setPulse: (value: number) => void;
  setGain: (gain: number) => void;
}

/** Refined subtle holographic atmospheric spire beacon (non-cluttering slender energy filament). */
export function buildHoloBeacon(height = 22, radius = 0.72, color = '#38e2f0'): SpireBeaconHandle {
  const group = new THREE.Group();
  group.name = 'holo-beacon';
  const scaledH = height * 0.58;
  const scaledR = radius * 0.62;

  const coreMat = createVolumetricBeamMaterial({
    color,
    opacity: 0.26,
    edgePower: 2.3,
    topFade: 1.85,
    bottomFade: 0.12,
    additive: true,
  });
  const auraMat = createVolumetricBeamMaterial({
    color,
    opacity: 0.08,
    edgePower: 2.8,
    topFade: 2.0,
    bottomFade: 0.18,
    additive: true,
  });

  const core = new THREE.Mesh(new THREE.CylinderGeometry(scaledR * 0.14, scaledR * 0.36, scaledH, 12, 1, true), coreMat);
  core.position.y = scaledH * 0.5;
  core.renderOrder = 3;

  const aura = new THREE.Mesh(new THREE.CylinderGeometry(scaledR * 0.45, scaledR * 1.1, scaledH * 0.85, 12, 1, true), auraMat);
  aura.position.y = scaledH * 0.42;
  aura.renderOrder = 3;

  group.add(core, aura);

  let gain = 1;
  return {
    group,
    setColor: (hex: string) => {
      (coreMat.uniforms.uColor.value as THREE.Color).set(hex);
      (auraMat.uniforms.uColor.value as THREE.Color).set(hex);
    },
    setPulse: (value: number) => {
      coreMat.uniforms.uPulse.value = value * gain;
      auraMat.uniforms.uPulse.value = value * gain;
    },
    setGain: (g: number) => {
      gain = g;
    },
  };
}
