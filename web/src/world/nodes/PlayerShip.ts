import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createVolumetricBeamMaterial, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import { createCyberArmorMaterial, createTitaniumHullMaterial } from '@/world/render/pbrMaterials';

type ResolvedTheme = 'dark' | 'light';

/**
 * AAA Playable 3D Sci-Fi Combat Interceptor Starship ("VANGUARD-IX 先锋号").
 *
 * Hard-surface multi-layered design powered by procedural PBR hull/armor maps:
 * - Sculpted multi-chine stealth prow, armored cockpit glass with canopy struts,
 *   dorsal fusion-reactor spine with 5 machined heat-sink cooling fins
 * - Dual-tier swept interceptor delta wings with forward twin Plasma Railguns
 *   (animated recoil & volumetric muzzle flash!) and canted twin tail fins
 * - Twin deep-recessed ion turbine housings with inner spinning plasma rings,
 *   double-layered volumetric thruster cones, and ion contrail particle stream
 * - 3D Fresnel Hexagonal Energy Shield bubble that flashes on damage or shield regen
 */

export interface ShipTelemetry {
  speed: number;
  boosting: boolean;
  flying: boolean;
  strafe: number; // -1..1
  climb: number; // -1..1
  yawRate: number;
}

export class PlayerShip {
  readonly group = new THREE.Group();
  private hullRoot = new THREE.Group();
  private shipModel = new THREE.Group();
  private proceduralHull = new THREE.Group();
  private hullMat: THREE.MeshLambertMaterial;
  private armorMat: THREE.MeshLambertMaterial;
  private canopyMat: THREE.MeshLambertMaterial;
  private glowMat: THREE.MeshLambertMaterial;
  private plumes: THREE.Mesh[] = [];
  private corePlumes: THREE.Mesh[] = [];
  private turbineRings: THREE.Mesh[] = [];
  private gunBarrels: THREE.Mesh[] = [];
  private muzzleFlashes: THREE.Mesh[] = [];
  private shieldMesh: THREE.Mesh;
  private shieldMat: THREE.ShaderMaterial;
  private trailPoints: THREE.Points;
  private trailPos: Float32Array;
  private trailHead = 0;

  // "火种-Ω" Evolving AI Core Companion Orb orbiting the starship wingtip!
  private companionRoot = new THREE.Group();
  private companionCoreMat: THREE.MeshLambertMaterial;
  private companionRingA: THREE.Mesh;
  private companionRingB: THREE.Mesh;
  private companionCrown: THREE.Group;
  private companionStage: 0 | 1 | 2 | 3 = 0;

  private clock = 0;
  private reduceMotion: boolean;
  private smoothRoll = 0;
  private smoothPitch = 0;
  private smoothThrust = 0.25;
  private gunRecoil = 0;
  private muzzleTimer = 0;
  private shieldFlash = 0;

  private tmpForward = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpTargetPos = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private tmpEmitA = new THREE.Vector3();
  private tmpEmitB = new THREE.Vector3();

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'player-starship';
    // Object3D.lookAt points +Z forward; ship geometry faces -Z so Math.PI puts nose forward!
    this.shipModel.rotation.y = Math.PI;
    this.shipModel.add(this.proceduralHull);
    this.hullRoot.add(this.shipModel);
    this.group.add(this.hullRoot);

    this.hullMat = createTitaniumHullMaterial('#e2edf9', '#38e2f0', 0.85);
    this.armorMat = createCyberArmorMaterial('#26354d', '#38e2f0', 0.55);
    this.canopyMat = new THREE.MeshLambertMaterial({
      color: '#6bf2ff',
      emissive: '#1bcbe0',
      emissiveIntensity: 1.35,
    });
    this.glowMat = new THREE.MeshLambertMaterial({
      color: '#b8fcff',
      emissive: '#38e2f0',
      emissiveIntensity: 2.5,
    });
    const goldAccentMat = new THREE.MeshLambertMaterial({
      color: '#ffcf7d',
      emissive: '#f2a63b',
      emissiveIntensity: 1.6,
    });

    // 1. Multi-layered sculpted central stealth fuselage
    const coreFuselage = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.46, 2.85, 3, 0.14), this.hullMat);
    coreFuselage.castShadow = true;
    this.proceduralHull.add(coreFuselage);

    // Lower armored belly chin keel
    const belly = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.26, 2.4, 2, 0.08), this.armorMat);
    belly.position.set(0, -0.24, -0.18);
    this.proceduralHull.add(belly);

    // Forward faceted stealth prow & twin sensor prongs (pointing along -Z)
    const prowShape = new THREE.Shape();
    prowShape.moveTo(-0.58, 0);
    prowShape.lineTo(0.58, 0);
    prowShape.lineTo(0.24, 1.78);
    prowShape.lineTo(0, 2.15);
    prowShape.lineTo(-0.24, 1.78);
    prowShape.closePath();
    const prowGeo = new THREE.ExtrudeGeometry(prowShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.07,
      bevelSegments: 2,
    });
    prowGeo.rotateX(-Math.PI / 2);
    const prow = new THREE.Mesh(prowGeo, this.hullMat);
    prow.position.set(0, -0.12, -1.25);
    this.proceduralHull.add(prow);

    // Side armored intake cowlings
    for (const side of [-1, 1]) {
      const intake = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.34, 1.45, 2, 0.06), this.armorMat);
      intake.position.set(side * 0.72, -0.02, -0.52);
      const intakeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.08), this.glowMat);
      intakeGlow.position.set(side * 0.72, -0.02, -1.26);
      this.proceduralHull.add(intake, intakeGlow);
    }

    // 2. Armored glass cockpit canopy + external titanium frame arch
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 14), this.canopyMat);
    canopy.scale.set(0.95, 0.56, 2.05);
    canopy.position.set(0, 0.24, -0.78);
    const canopyArch = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.055, 6, 16, Math.PI), this.armorMat);
    canopyArch.position.set(0, 0.22, -0.55);
    this.proceduralHull.add(canopy, canopyArch);

    // 3. Dorsal fusion-reactor spine + 5 machined heat-sink radiator fins
    const spine = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.22, 2.05, 2, 0.06), this.armorMat);
    spine.position.set(0, 0.28, 0.28);
    const conduit = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 1.85), this.glowMat);
    conduit.position.set(0, 0.41, 0.32);
    this.proceduralHull.add(spine, conduit);

    for (let i = 0; i < 5; i += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.14), goldAccentMat);
      fin.position.set(0, 0.38, -0.35 + i * 0.34);
      this.proceduralHull.add(fin);
    }

    // 4. Swept multi-tier interceptor delta wings + winglets + twin Plasma Railguns
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(1.55, 0.42);
    wingShape.lineTo(2.45, 1.12);
    wingShape.lineTo(2.65, 1.66);
    wingShape.lineTo(0.88, 1.38);
    wingShape.lineTo(0.25, 1.25);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);

    const wingR = new THREE.Mesh(wingGeo, this.hullMat);
    wingR.position.set(0.45, 0.02, -0.42);
    wingR.rotation.z = -0.07;
    const wingL = new THREE.Mesh(wingGeo, this.hullMat);
    wingL.scale.x = -1;
    wingL.position.set(-0.45, 0.02, -0.42);
    wingL.rotation.z = 0.07;
    this.proceduralHull.add(wingR, wingL);

    // Armored wing strakes, canted tail stabilizers, wingtip nav strobes, & forward Plasma Railguns
    const finGeo = new THREE.BoxGeometry(0.09, 0.84, 1.18);
    const barrelGeo = new THREE.CylinderGeometry(0.065, 0.085, 1.35, 10);
    barrelGeo.rotateX(Math.PI / 2);
    const flashGeo = new THREE.SphereGeometry(0.28, 10, 8);

    for (const side of [-1, 1]) {
      // Secondary dark armor strake on wing surface
      const strake = new THREE.Mesh(new RoundedBoxGeometry(1.25, 0.16, 0.55, 2, 0.04), this.armorMat);
      strake.position.set(side * 1.28, 0.08, 0.35);
      strake.rotation.y = side * -0.32;
      this.proceduralHull.add(strake);

      // Canted twin tail stabilizer fins
      const fin = new THREE.Mesh(finGeo, this.armorMat);
      fin.position.set(side * 1.12, 0.42, 0.96);
      fin.rotation.z = side * -0.3;
      const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.72), this.glowMat);
      finTip.position.set(side * 1.24, 0.78, 1.05);
      finTip.rotation.z = side * -0.3;
      this.proceduralHull.add(fin, finTip);

      // Wingtip angled winglets + dual-color navigation strobes
      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.78), this.armorMat);
      winglet.position.set(side * 2.95, 0.02, 0.88);
      winglet.rotation.z = side * 0.35;
      const strobe = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.1, 0.62),
        new THREE.MeshLambertMaterial({
          color: side < 0 ? '#ff9d57' : '#38e2f0',
          emissive: side < 0 ? '#f2a63b' : '#38e2f0',
          emissiveIntensity: 2.6,
        }),
      );
      strobe.position.set(side * 3.04, 0.22, 0.88);
      this.proceduralHull.add(winglet, strobe);

      // Forward under-wing Plasma Railgun pods (recoil on fire!)
      const gunMount = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.22, 0.85, 2, 0.05), this.armorMat);
      gunMount.position.set(side * 1.38, -0.14, -0.25);
      const barrel = new THREE.Mesh(barrelGeo, goldAccentMat);
      barrel.position.set(side * 1.38, -0.14, -1.08);
      const flash = new THREE.Mesh(
        flashGeo,
        new THREE.MeshBasicMaterial({
          color: '#a8fbff',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      flash.position.set(side * 1.38, -0.14, -1.82);
      this.gunBarrels.push(barrel);
      this.muzzleFlashes.push(flash);
      this.proceduralHull.add(gunMount, barrel);
      this.shipModel.add(flash);
    }

    // 5. Twin deep-recessed Ion Turbine Housings + dual-layer volumetric thruster plumes
    const outerPlumeGeo = new THREE.ConeGeometry(0.32, 2.5, 16, 1, true);
    outerPlumeGeo.rotateX(Math.PI / 2);
    outerPlumeGeo.translate(0, 0, 1.25);

    const innerPlumeGeo = new THREE.ConeGeometry(0.17, 1.65, 12, 1, true);
    innerPlumeGeo.rotateX(Math.PI / 2);
    innerPlumeGeo.translate(0, 0, 0.82);

    for (const side of [-1, 1]) {
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 1.65, 16), this.armorMat);
      nacelle.rotation.x = Math.PI / 2;
      nacelle.position.set(side * 0.5, -0.02, 1.08);

      const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.38, 16, 1, true), this.hullMat);
      shroud.rotation.x = Math.PI / 2;
      shroud.position.set(side * 0.5, -0.02, 1.72);

      const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 8, 18), this.glowMat);
      nozzleRing.position.set(side * 0.5, -0.02, 1.88);
      this.turbineRings.push(nozzleRing);

      const outerPlume = new THREE.Mesh(
        outerPlumeGeo,
        createVolumetricBeamMaterial({
          color: '#38e2f0',
          opacity: 0.85,
          edgePower: 1.5,
          topFade: 1.2,
          bottomFade: 0.08,
        }),
      );
      outerPlume.position.set(side * 0.5, -0.02, 1.86);

      const innerPlume = new THREE.Mesh(
        innerPlumeGeo,
        createVolumetricBeamMaterial({
          color: '#ffffff',
          opacity: 0.92,
          edgePower: 1.2,
          topFade: 1.3,
          bottomFade: 0.06,
        }),
      );
      innerPlume.position.set(side * 0.5, -0.02, 1.86);

      this.plumes.push(outerPlume);
      this.corePlumes.push(innerPlume);
      this.proceduralHull.add(nacelle, shroud, nozzleRing);
      this.shipModel.add(outerPlume, innerPlume);
    }

    // 6. 3D Fresnel Energy Shield Bubble (flashes when taking fire or regenerating)
    this.shieldMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#38e2f0') },
        uIntensity: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vPos;
        void main() {
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vPos;
        void main() {
          if (uIntensity < 0.01) discard;
          float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 2.2);
          float hex = 0.65 + 0.35 * sin(vPos.x * 10.0 + uTime * 6.0) * sin(vPos.z * 10.0 - uTime * 5.0);
          float alpha = fresnel * hex * uIntensity * 0.85;
          gl_FragColor = vec4(uColor * 1.4, alpha);
        }
      `,
    });
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(2.85, 24, 16), this.shieldMat);
    this.shieldMesh.scale.set(1.18, 0.56, 1.05);
    this.shipModel.add(this.shieldMesh);

    // 6b. "火种-Ω" Evolving Holographic AI Core Artifact (Stage 0 Seed -> Stage 3 Sovereign!)
    this.companionRoot.position.set(2.18, 0.48, -1.05);
    this.companionCoreMat = new THREE.MeshLambertMaterial({
      color: '#9ceeff',
      emissive: '#38e2f0',
      emissiveIntensity: 1.35,
      flatShading: true,
    });
    const compCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.145, 0), this.companionCoreMat);
    const cageMat = new THREE.MeshBasicMaterial({
      color: '#6ff6ff',
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const compCage = new THREE.Mesh(new THREE.IcosahedronGeometry(0.225, 0), cageMat);
    const compRingMat = new THREE.MeshLambertMaterial({
      color: '#e6b86a',
      emissive: '#d89336',
      emissiveIntensity: 0.65,
    });
    const seedHalo = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.014, 6, 24), compRingMat);
    seedHalo.rotation.x = Math.PI * 0.38;
    this.companionRingA = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.020, 8, 28), compRingMat);
    this.companionRingB = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.016, 8, 28), this.companionCoreMat);
    this.companionRingB.rotation.x = Math.PI * 0.45;
    this.companionCrown = new THREE.Group();
    const prismGeo = new THREE.OctahedronGeometry(0.068, 0);
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2;
      const p = new THREE.Mesh(prismGeo, compRingMat);
      p.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
      this.companionCrown.add(p);
    }
    this.companionRoot.add(compCore, compCage, seedHalo, this.companionRingA, this.companionRingB, this.companionCrown);
    this.shipModel.add(this.companionRoot);
    this.setCompanionStage(0);

    // 7. World-space glowing ion contrail spark stream
    const trailCount = 56;
    this.trailPos = new Float32Array(trailCount * 3);
    for (let i = 0; i < trailCount; i += 1) {
      this.trailPos.set([0, -999, 0], i * 3);
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trailPoints = new THREE.Points(
      trailGeo,
      new THREE.PointsMaterial({
        color: '#6ff6ff',
        map: getGlowOrbTexture(),
        size: 0.78,
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.trailPoints.frustumCulled = false;
    this.group.add(this.trailPoints);

    const shipLight = new THREE.PointLight('#38e2f0', 2.8, 18, 1.7);
    shipLight.position.set(0, -0.4, 1.4);
    this.shipModel.add(shipLight);
  }

  /** World-space positions of the twin plasma railgun muzzles for projectile spawning. */
  getMuzzleWorldPositions(): [THREE.Vector3, THREE.Vector3] {
    this.shipModel.updateMatrixWorld();
    const left = new THREE.Vector3(-1.38, -0.14, -1.86).applyMatrix4(this.shipModel.matrixWorld);
    const right = new THREE.Vector3(1.38, -0.14, -1.86).applyMatrix4(this.shipModel.matrixWorld);
    return [left, right];
  }

  /** Current world-space center of the ship hull (for enemy targeting & loot magnets). */
  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.hullRoot.position);
  }

  /** Evolve the orbiting "火种-Ω" AI Core Companion across the 4 learning Acts. */
  setCompanionStage(stage: 0 | 1 | 2 | 3): void {
    this.companionStage = stage;
    const palette: Record<0 | 1 | 2 | 3, { col: string; em: string; intensity: number }> = {
      0: { col: '#9ceeff', em: '#38e2f0', intensity: 1.25 },
      1: { col: '#ffd68a', em: '#f2a63b', intensity: 1.55 },
      2: { col: '#8ef8ff', em: '#26d9ec', intensity: 1.75 },
      3: { col: '#dcb8ff', em: '#a78bfa', intensity: 2.0 },
    };
    const p = palette[stage];
    this.companionCoreMat.color.set(p.col);
    this.companionCoreMat.emissive.set(p.em);
    this.companionCoreMat.emissiveIntensity = p.intensity;
    this.companionRingA.visible = stage >= 1;
    this.companionRingB.visible = stage >= 2;
    this.companionCrown.visible = stage >= 3;
  }

  /** Trigger twin plasma cannon recoil and bright muzzle flashes. */
  triggerFire(): void {
    this.gunRecoil = 1;
    this.muzzleTimer = 0.09;
  }

  /** Trigger the 3D Fresnel energy shield shimmer (crimson on hit, cyan/emerald on recharge). */
  triggerShieldFlash(hex = '#38e2f0', strength = 1.0): void {
    (this.shieldMat.uniforms.uColor.value as THREE.Color).set(hex);
    this.shieldFlash = Math.max(this.shieldFlash, strength);
  }

  applyTheme(theme: ResolvedTheme): void {
    const light = theme === 'light';
    this.hullMat.color.set(light ? '#eef4fb' : '#dce8f6');
    this.armorMat.color.set(light ? '#3d516b' : '#26354d');
    this.glowMat.emissiveIntensity = light ? 1.5 : 2.5;
    (this.trailPoints.material as THREE.PointsMaterial).opacity = light ? 0.42 : 0.7;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, telemetry: ShipTelemetry): void {
    if (!this.group.visible) return;
    const step = Math.min(dt, 0.05);
    if (!this.reduceMotion) this.clock += step;

    camera.getWorldDirection(this.tmpForward);
    this.tmpRight.crossVectors(this.tmpForward, camera.up).normalize();
    this.tmpUp.crossVectors(this.tmpRight, this.tmpForward).normalize();

    const speedRatio = THREE.MathUtils.clamp(telemetry.speed / 42, 0, 1.6);
    const targetThrust = telemetry.boosting || telemetry.flying ? 1.5 : 0.3 + speedRatio * 0.68;
    this.smoothThrust += (targetThrust - this.smoothThrust) * Math.min(1, step * 7.5);

    const forwardDist = 11.4 + this.smoothThrust * 1.1;
    const downOffset = 2.75 + Math.sin(this.clock * 2.1) * (this.reduceMotion ? 0 : 0.08);
    this.tmpTargetPos
      .copy(camera.position)
      .addScaledVector(this.tmpForward, forwardDist)
      .addScaledVector(this.tmpUp, -downOffset);

    this.hullRoot.position.copy(this.tmpTargetPos);
    this.tmpLook.copy(this.tmpTargetPos).addScaledVector(this.tmpForward, 32);
    this.hullRoot.lookAt(this.tmpLook);

    const targetRoll = THREE.MathUtils.clamp(-telemetry.strafe * 0.36 - telemetry.yawRate * 0.44, -0.56, 0.56);
    const targetPitch = THREE.MathUtils.clamp(telemetry.climb * 0.25, -0.3, 0.3);
    this.smoothRoll += (targetRoll - this.smoothRoll) * Math.min(1, step * 8.5);
    this.smoothPitch += (targetPitch - this.smoothPitch) * Math.min(1, step * 8.5);
    if (!this.reduceMotion) {
      this.hullRoot.rotateZ(this.smoothRoll);
      this.hullRoot.rotateX(this.smoothPitch);
    }

    // Gun barrel recoil recovery & muzzle flash fade
    if (this.gunRecoil > 0) {
      this.gunRecoil = Math.max(0, this.gunRecoil - step * 8.5);
      for (const barrel of this.gunBarrels) {
        barrel.position.z = -1.08 + this.gunRecoil * 0.24;
      }
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - step);
      const op = this.muzzleTimer / 0.09;
      for (const flash of this.muzzleFlashes) {
        (flash.material as THREE.MeshBasicMaterial).opacity = op * 0.95;
        flash.scale.setScalar(0.75 + op * 0.65);
      }
    }

    // 3D Fresnel Energy Shield decay
    if (this.shieldFlash > 0) {
      this.shieldFlash = Math.max(0, this.shieldFlash - step * 2.1);
    }
    this.shieldMat.uniforms.uIntensity.value = this.shieldFlash;
    this.shieldMat.uniforms.uTime.value = this.clock;

    // Animate "火种-Ω" AI Core Companion gently orbiting right wingtip
    if (!this.reduceMotion) {
      this.companionRoot.position.y = 0.48 + Math.sin(this.clock * 2.4) * 0.11;
      this.companionRoot.position.x = 2.18 + Math.cos(this.clock * 1.4) * 0.07;
      this.companionRoot.rotation.y = this.clock * 0.75;
      if (this.companionStage >= 1) this.companionRingA.rotation.z = this.clock * 1.3;
      if (this.companionStage >= 2) this.companionRingB.rotation.y = -this.clock * 1.65;
      if (this.companionStage >= 3) this.companionCrown.rotation.y = this.clock * 1.1;
    }

    // Spin inner turbine rings & scale twin double-layer plasma plumes
    const flicker = this.reduceMotion ? 1 : 0.92 + Math.sin(this.clock * 28) * 0.08;
    const plumeZ = (0.48 + this.smoothThrust * 1.15) * flicker;
    const plumeW = 0.82 + this.smoothThrust * 0.38;
    for (let i = 0; i < this.plumes.length; i += 1) {
      this.turbineRings[i].rotation.z += step * (4 + this.smoothThrust * 6);
      const outer = this.plumes[i];
      outer.scale.set(plumeW, plumeW, plumeZ);
      const mat = outer.material as THREE.ShaderMaterial;
      (mat.uniforms.uColor.value as THREE.Color).set(
        telemetry.boosting || telemetry.flying ? '#8cf8ff' : '#38e2f0',
      );
      mat.uniforms.uOpacity.value = Math.min(0.98, 0.45 + this.smoothThrust * 0.45);
      this.corePlumes[i].scale.set(plumeW * 0.85, plumeW * 0.85, plumeZ * 0.95);
    }

    // Emit twin glowing engine contrail sparks behind nozzles
    if (!this.reduceMotion && (telemetry.speed > 1.5 || telemetry.flying)) {
      this.shipModel.updateMatrixWorld();
      this.tmpEmitA.set(-0.5, -0.02, 2.2).applyMatrix4(this.shipModel.matrixWorld);
      this.tmpEmitB.set(0.5, -0.02, 2.2).applyMatrix4(this.shipModel.matrixWorld);

      const n = this.trailPos.length / 3;
      const iA = this.trailHead % n;
      const iB = (this.trailHead + 1) % n;
      this.trailPos.set([this.tmpEmitA.x, this.tmpEmitA.y, this.tmpEmitA.z], iA * 3);
      this.trailPos.set([this.tmpEmitB.x, this.tmpEmitB.y, this.tmpEmitB.z], iB * 3);
      this.trailHead = (this.trailHead + 2) % n;
      (this.trailPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
  }
}
