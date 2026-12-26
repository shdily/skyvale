import { portalSeal } from './portalSeal';
import { buildFallsLanding, buildTideDais, DAIS_HEIGHT, PortalPaving } from './PortalPaving';
import { createPainterlySolid, paintSolid } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import * as THREE from 'three';
import { disposeSubtree, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import { SANCTUARIES, type SanctuaryDef, type SanctuaryId } from '@/world/rpg/sanctuaries';
import { createCutStone, cutStoneArch, makeFlutedColumnGeometry } from './painterly/cutStone';
import { relicPaint } from './painterly/relic';
import { createJoinery } from './painterly/joinery';
import { buildIvySprayGeometry, createBotanicalFoliageMaterial } from './BotanicalFoliage';
import { sampleContinentHeight } from './macroTerrain';
import type { FrustumScheduler } from './FrustumScheduler';

interface PortalNode {
  readonly def: SanctuaryDef;
  readonly group: THREE.Group;
  readonly labelAnchor: THREE.Vector3;
  readonly coreMat: THREE.MeshLambertMaterial;
  readonly veilMat: THREE.ShaderMaterial;
  readonly glowSprites: THREE.Sprite[];
  readonly spinParts: { obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[];
  readonly bobParts: { obj: THREE.Object3D; baseY: number; amp: number; phase: number }[];
  readonly sealMesh?: THREE.Object3D;
  unlocked: boolean;
  cleared: boolean;
}

function smoothNoise3(x: number, y: number, z: number): number {
  return (
    Math.sin(x * 2.1 + y * 1.3) * Math.cos(z * 1.9 - x * 0.8) * 0.55
    + Math.sin(x * 4.7 - z * 3.9 + y * 2.6) * 0.28
    + Math.cos(y * 6.3 + x * 5.2 - z * 4.1) * 0.17
  );
}

/** High-subdivision sculpted angular stratified alpine granite boulder (64×48 SphereGeometry with ridged geological shelves & deep fracture planes — ZERO marshmallow eggs or low-poly triangles at 1:1 8K!). */
function makeSculptedBoulderGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1.0, 64, 48);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const planes: [number, number, number, number][] = [
    [Math.sin(seed * 1.3), 0.72, Math.cos(seed * 1.7), 0.74],
    [-Math.cos(seed * 2.1), 0.34, Math.sin(seed * 0.9), 0.78],
    [Math.sin(seed * 3.2), -0.18, -Math.cos(seed * 2.7), 0.80],
    [-Math.sin(seed * 0.7), 0.48, -Math.cos(seed * 1.4), 0.78],
    [Math.cos(seed * 1.9), 0.16, -Math.sin(seed * 2.4), 0.82],
  ];
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n = smoothNoise3(x * 1.65 + seed * 1.7, y * 1.55 + seed * 0.9, z * 1.65 - seed * 1.3);
    // Sharp geological ridged fractures & stepped sedimentary granite ledges (destroys smooth inflated-egg look!)
    const ridgeA = 1.0 - Math.abs(Math.sin(x * 3.1 + z * 2.4 + seed));
    const ridgeB = 1.0 - Math.abs(Math.cos(y * 5.8 - x * 2.2 + seed * 0.7));
    const fissure = Math.abs(Math.sin(x * 5.4 - z * 4.8 + y * 2.1 + seed));
    const stepLedge = Math.sin(y * 9.5 + n * 1.8) * 0.042;
    const scale = 0.84 + n * 0.14 + ridgeA * ridgeA * 0.13 + ridgeB * 0.08 - (1.0 - Math.min(1.0, fissure * 3.2)) * 0.065 + stepLedge;
    x *= scale;
    y *= scale;
    z *= scale;
    for (const [px, py, pz, dist] of planes) {
      const len = Math.hypot(px, py, pz) || 1;
      const nx = px / len, ny = py / len, nz = pz / len;
      const d = x * nx + y * ny + z * nz;
      if (d > dist) {
        const over = d - dist;
        const pull = over * (0.68 + 0.16 * Math.min(over * 4.5, 1.0));
        x -= nx * pull;
        y -= ny * pull;
        z -= nz * pull;
      }
    }
    const flatY = y < -0.22 ? -0.22 + (y + 0.22) * 0.35 : y;
    pos.setXYZ(i, x, flatY, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function makePortalVeilMaterial(accentHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(accentHex) },
      uOpacity: { value: 0.30 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float swirl = 0.5 + 0.5 * sin(r * 10.0 - uTime * 1.8 + ang * 3.0);
        float mist = 0.5 + 0.5 * sin(p.x * 4.5 + uTime * 0.9) * cos(p.y * 5.2 - uTime * 0.7);
        float rim = smoothstep(0.55, 0.96, r) * (1.0 - smoothstep(0.95, 1.0, r));
        float body = (1.0 - smoothstep(0.0, 0.96, r)) * (0.14 + 0.34 * swirl * mist);
        vec3 col = mix(uColor * 0.78, uColor * 1.35 + vec3(0.22), rim * 0.75 + swirl * 0.25);
        gl_FragColor = vec4(col, (body + rim * 0.58) * uOpacity);
      }
    `,
  });
}

/**
 * Handcrafted `REF 20` 8K Carved-Stone Sanctuary Portals integrated across all 3 regions:
 * - Infinite-resolution 8K weathered mossy limestone voussoir arches, fluted columns & molded plinths
 * - Wrought-iron lantern cages atop carved stone pedestals casting ethereal jewel-blue/gold light
 * - Smoothly sculpted mossy granite hillside boulders & weathered flagstone approach steps
 */
export class SanctuaryPortals {
  readonly floor = new PortalPaving();
  readonly paving = this.floor.clearings;
  readonly group = new THREE.Group();
  readonly obstacles: { x: number; z: number; radius: number }[] = [];
  readonly nodes = new Map<SanctuaryId, PortalNode>();
  private readonly ownMaterials: THREE.Material[] = [];
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean, softwareRendering = false) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'sanctuary-portals';
    const glowTex = getGlowOrbTexture();

    const carvedStoneMat = createCutStone('#c9c2b2', 'wall');
    const graniteMat = createCutStone('#828a86', 'flags');
    const shaftMat = createCutStone('#bcae93', 'column');
    const archMat = createCutStone('#c4b49b', 'arch');
    const bronzeStoneMat = relicPaint('bronze', '#cbb286');
    const ironMat = relicPaint('enamel', '#2c333c');
    const vineWoodMat = createJoinery('#58432e', 'timber');
    this.ownMaterials.push(carvedStoneMat, graniteMat, shaftMat, archMat, bronzeStoneMat, ironMat, vineWoodMat);

    const boulderGeoA = makeSculptedBoulderGeometry(1.3);
    const boulderGeoB = makeSculptedBoulderGeometry(4.7);
    paintSolid(boulderGeoA, '#a8a298', { scale: 'boulderRadius', moss: 0.4, seed: 7.31 });
    paintSolid(boulderGeoB, '#9c988f', { scale: 'boulderRadius', moss: 0.4, seed: 14.62 });
    const boulderMaterial = createPainterlySolid(painterlyAir());
    this.ownMaterials.push(boulderMaterial);

    /** Build an authentic REF 20 sculpted segmented voussoir stone arch with fluted jambs & wrought-iron lanterns! */
    const buildCarvedStoneArch = (
      root: THREE.Group,
      spanRadius: number,
      legHeight: number,
      accent: string,
      coreMat: THREE.MeshLambertMaterial,
      glowSprites: THREE.Sprite[],
      bobParts: PortalNode['bobParts'],
      paved = false,
    ) => {
      // Weathered mossy threshold flagstones anchoring the arch solidly into meadow soil
      if (!paved) for (let s = -2; s <= 2; s++) {
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(1.226, 0.22, 1.48 + (s === 0 ? 0.28 : 0)),
          carvedStoneMat,
        );
        slab.position.set(s * 1.25, 0.04, 0.25 + (s % 2) * 0.085);
        slab.name = 'portal-floor-sill-' + s;
        slab.receiveShadow = true;
        root.add(slab);
        this.floor.registerSlab(root, slab);
      }

      // Twin fluted stone columns with molded two-tier plinths & carved capitals
      for (const side of [-1, 1]) {
        const lowerPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 1.72), graniteMat);
        lowerPlinth.position.set(side * spanRadius, 0.22, 0);
        const upperPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.36, 1.42), carvedStoneMat);
        upperPlinth.position.set(side * spanRadius, 0.66, 0);
        const torusBase = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.12, 10, 24), carvedStoneMat);
        torusBase.rotation.x = Math.PI / 2;
        torusBase.position.set(side * spanRadius, 0.90, 0);
        const shaft = new THREE.Mesh(makeFlutedColumnGeometry(0.50, 0.58, legHeight, softwareRendering ? 10 : 14), shaftMat);
        shaft.position.set(side * spanRadius, 0.90 + legHeight * 0.5, 0);
        const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.09, 8, 24), bronzeStoneMat);
        neckRing.rotation.x = Math.PI / 2;
        neckRing.position.set(side * spanRadius, 0.90 + legHeight - 0.12, 0);
        const abacus = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.42, 1.52), carvedStoneMat);
        abacus.position.set(side * spanRadius, 0.90 + legHeight + 0.18, 0);
        for (const part of [lowerPlinth, upperPlinth, torusBase, shaft, neckRing, abacus]) {
          part.castShadow = part.receiveShadow = true;
          root.add(part);
        }

        // Twin REF 20 carved stone lantern pedestals with wrought-iron cages & radiant ethereal cyan/gold flames!
        const lx = side * (spanRadius - 1.18);
        const lz = 0.85;
        const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.36, 12), graniteMat);
        pedBase.position.set(lx, 0.16, lz);
        const pedShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.28, 12), carvedStoneMat);
        pedShaft.position.set(lx, 0.96, lz);
        const pedBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.18, 0.22, 12), bronzeStoneMat);
        pedBowl.position.set(lx, 1.66, lz);
        const cageCap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.26, 12), ironMat);
        cageCap.position.set(lx, 2.38, lz);
        const capFinial = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), bronzeStoneMat);
        capFinial.position.set(lx, 2.54, lz);
        const glassMat = relicPaint('crystal', '#b8ecff', accent, 0.55);
        glassMat.transparent = true;
        glassMat.opacity = 0.38;
        this.ownMaterials.push(glassMat);
        const glassPane = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.18, 0.52, 8), glassMat);
        glassPane.position.set(lx, 2.02, lz);
        for (let bar = 0; bar < 4; bar++) {
          const a = (bar / 4) * Math.PI * 2 + 0.4;
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 8), ironMat);
          strut.position.set(lx + Math.cos(a) * 0.22, 2.02, lz + Math.sin(a) * 0.22);
          root.add(strut);
        }
        // Faceted glowing arcane rune crystal suspended inside bronze collar (replaces plain white oval egg!)
        const flameCollar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 10, 24), bronzeStoneMat);
        flameCollar.rotation.x = Math.PI / 2;
        flameCollar.position.set(lx, 1.84, lz);
        const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 0), coreMat);
        flame.scale.set(0.78, 1.48, 0.78);
        flame.position.set(lx, 2.02, lz);
        root.add(pedBase, pedShaft, pedBowl, cageCap, capFinial, glassPane, flameCollar, flame);
        bobParts.push({ obj: flame, baseY: 2.02, amp: 0.05, phase: side * 1.4 });

        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTex,
          color: accent,
          transparent: true,
          opacity: 0.40,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }));
        halo.position.set(lx, 2.05, lz);
        halo.scale.set(2.9, 2.9, 1);
        root.add(halo);
        glowSprites.push(halo);
      }

      // Both springers bear on the top face of the abaci.
      const archBaseY = 0.90 + legHeight + 0.18 + 0.21;
      const arch = cutStoneArch(spanRadius, 0.98, 1.12, archMat, 'round');
      arch.position.y = archBaseY;
      root.add(arch);

      const ivySprayMat = createBotanicalFoliageMaterial({
        kind: 'ivy',
        weatherReactive: true,
      });
      this.ownMaterials.push(ivySprayMat);
      const ivyGeometry = buildIvySprayGeometry(softwareRendering);
      const archSprays = [
        [0.24, 0.46, 0.58, 0.32, 1.05],
        [0.52, 0.54, 0.56, -0.28, 1.12],
        [0.82, 0.58, 0.54, 0.36, 1.02],
        [1.14, 0.62, 0.56, -0.34, 0.95],
        [1.42, 0.60, -0.52, 0.28, 0.90],
        [1.82, 0.60, 0.54, -0.30, 0.96],
        [2.16, 0.58, 0.56, 0.35, 1.08],
        [2.48, 0.52, 0.58, -0.26, 1.14],
        [2.82, 0.46, 0.56, 0.38, 1.04],
        [2.64, 0.48, -0.52, -0.40, 0.98],
      ] as const;
      const ivyInst = new THREE.InstancedMesh(ivyGeometry, ivySprayMat, archSprays.length + 4);
      const ivyDummy = new THREE.Object3D();
      let ivyIdx = 0;
      for (const [ang, rOff, zOff, rotY, sc] of archSprays) {
        ivyDummy.position.set(Math.cos(ang) * (spanRadius + rOff), archBaseY + Math.sin(ang) * (spanRadius + rOff), zOff);
        ivyDummy.rotation.set(0.18, rotY, ang - Math.PI * 0.5);
        ivyDummy.scale.setScalar(sc);
        ivyDummy.updateMatrix();
        ivyInst.setMatrixAt(ivyIdx++, ivyDummy.matrix);
      }
      // Hanging ivy vines + 3D gnarled woody vine stems climbing BOTH fluted stone jambs onto the arch ring (REF 20 botanical grounding!)
      for (const side of [-1, 1]) {
        const vinePts: THREE.Vector3[] = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          const vy = 0.45 + t * (legHeight + 1.1);
          const wrapA = t * Math.PI * 2.2 + (side > 0 ? 0.5 : 2.1);
          vinePts.push(new THREE.Vector3(
            side * spanRadius + Math.cos(wrapA) * 0.56,
            vy,
            Math.sin(wrapA) * 0.56,
          ));
        }
        const vineStem = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vinePts), 28, 0.048, 6, false),
          vineWoodMat,
        );
        root.add(vineStem);
        for (const hOff of [1.8, 3.1]) {
          ivyDummy.position.set(side * (spanRadius + 0.36), hOff, 0.54);
          ivyDummy.rotation.set(0.14, side * 0.38, side * 0.15);
          ivyDummy.scale.set(0.75, 0.95, 1);
          ivyDummy.updateMatrix();
          ivyInst.setMatrixAt(ivyIdx++, ivyDummy.matrix);
        }
      }
      ivyInst.instanceMatrix.needsUpdate = true;
      ivyInst.computeBoundingSphere();
      root.add(ivyInst);

      // Subtle localized arcane ground glow beneath the lanterns (REF 20 jewel-blue grass reflection!)
      const groundGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex,
        color: accent,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      groundGlow.position.set(0, 0.25, 0.8);
      groundGlow.scale.set(spanRadius * 2.2, spanRadius * 1.2, 1);
      root.add(groundGlow);
      glowSprites.push(groundGlow);
    };

    for (const def of SANCTUARIES) {
      const root = new THREE.Group();
      root.name = `sanctuary-portal-${def.id}`;
      const y = sampleContinentHeight(def.entryX, def.entryZ);
      root.position.set(def.entryX, y, def.entryZ);
      root.rotation.y = def.entryYaw;

      const coreMat = relicPaint('crystal', '#e8fbff', def.accent, 2.5);
      const veilMat = makePortalVeilMaterial(def.accent);
      const glowSprites: THREE.Sprite[] = [];
      const spinParts: PortalNode['spinParts'] = [];
      const bobParts: PortalNode['bobParts'] = [];
      let sealMesh: THREE.Object3D | undefined;

      if (def.form === 'cavern') {
        // Authentic REF 20 Carved Weathered Stone Arch + Twin Cyan Lanterns + Smooth Mossy Outcrops + Approach Flagstones!
        buildCarvedStoneArch(root, 3.1, 2.75, '#4ee6ff', coreMat, glowSprites, bobParts);

        const portalVeil = new THREE.Mesh(new THREE.CircleGeometry(2.90, 28), veilMat);
        portalVeil.position.set(0, 3.45, -0.18);
        root.add(portalVeil);
        sealMesh = portalSeal('cavern', coreMat);
        root.add(sealMesh);

        // Smoothly sculpted mossy alpine granite outcrops grounded deep into meadow earth (ZERO blocky pixels!)
        const rockPlacements: [number, number, number, number, number, boolean][] = [
          [-5.2, -0.8, 2.1, 1.35, 1.65, true],
          [5.3, -0.6, 2.2, 1.45, 1.75, false],
          [-4.2, 2.1, 1.15, 0.65, 1.05, false],
          [4.3, 1.9, 1.25, 0.70, 1.10, true],
          [-7.6, 2.6, 2.5, 1.05, 1.95, true],
          [7.4, -3.2, 2.8, 1.60, 2.20, false],
        ];
        for (const [bx, bz, sx, sy, sz, useA] of rockPlacements) {
          const rock = new THREE.Mesh(useA ? boulderGeoA : boulderGeoB, boulderMaterial);
          rock.scale.set(sx, sy, sz);
          rock.position.set(bx, sy * 0.24, bz);
          rock.rotation.set(0.12, bx * 0.7, 0.08);
          root.add(rock);
        }

        // Weathered stepping flagstones & small moss-clad trail marker leading south toward Dawn trail
        for (let c = 0; c < 4; c++) {
          const cx = Math.sin(c * 1.1) * 0.85;
          const cz = 3.2 + c * 2.4;
          const step = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.16, 1.15), carvedStoneMat);
          step.position.set(cx, 0.02, cz);
          step.rotation.y = (c - 1.5) * 0.14;
          root.add(step);
          this.floor.registerSlab(root, step);
        }
      } else if (def.form === 'waterfall') {
        const deck = buildFallsLanding(root, graniteMat, bronzeStoneMat);
        this.floor.registerBank(root);
        buildCarvedStoneArch(deck, 3.0, 2.65, '#38bdf8', coreMat, glowSprites, bobParts, true);
        const curtain = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.2), veilMat);
        curtain.position.set(0, 2.9, -0.2);
        deck.add(curtain);
        sealMesh = portalSeal('waterfall', coreMat);
        deck.add(sealMesh);

        if (def.hiddenTrigger) {
          const hiddenGroup = new THREE.Group();
          const hy = sampleContinentHeight(def.hiddenTrigger.x, def.hiddenTrigger.z);
          hiddenGroup.position.set(def.hiddenTrigger.x, Math.max(12.3, hy + 0.5), def.hiddenTrigger.z);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.14, 10, 32), coreMat);
          ring.rotation.x = Math.PI / 2;
          hiddenGroup.add(ring);
          spinParts.push({ obj: ring, axis: 'z', speed: 0.8 });
          this.group.add(hiddenGroup);
        }
      } else if (def.form === 'illusion') {
        buildCarvedStoneArch(root, 3.2, 2.9, '#c084fc', coreMat, glowSprites, bobParts);
        const mirrorDisc = new THREE.Mesh(new THREE.CircleGeometry(3.05, 32), veilMat);
        mirrorDisc.position.set(0, 3.6, -0.15);
        root.add(mirrorDisc);

        const orbitGroup = new THREE.Group();
        orbitGroup.position.set(0, 3.8, 0);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), coreMat);
          prism.position.set(Math.cos(a) * 4.3, Math.sin(a) * 4.3, 0);
          orbitGroup.add(prism);
        }
        root.add(orbitGroup);
        spinParts.push({ obj: orbitGroup, axis: 'z', speed: 0.48 });

        sealMesh = portalSeal('illusion', coreMat);
        root.add(sealMesh);
      } else {
        // Tide Echo Ruins: Monumental Citadel Astrolabe Seal Arch (ignites after defeating Entropy Overlord!)
        const dial = createCutStone('#a59b83', 'astrolabe');
        this.ownMaterials.push(dial);
        buildTideDais(root, graniteMat, dial);
        this.floor.registerDais(root);
        const landing = new THREE.Group();
        landing.position.y = DAIS_HEIGHT;
        root.add(landing);
        buildCarvedStoneArch(landing, 3.5, 3.2, '#fbbf24', coreMat, glowSprites, bobParts, true);

        // Keep the rotating instrument above a traveller's head. The bronze
        // half-hoop terminates at the jambs instead of spanning the walkway.
        const ringA = new THREE.Mesh(new THREE.TorusGeometry(3.2, .14, 10, 32, Math.PI * 1.28), bronzeStoneMat);
        ringA.rotation.z = -.14 * Math.PI;
        ringA.position.set(0, 4.1, 0);
        const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.04, .082, 10, 48), coreMat);
        ringB.position.set(0, 4.45, 0);
        const hours = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), bronzeStoneMat, 12);
        const mark = new THREE.Object3D();
        for (let i = 0; i < hours.count; i++) {
          const a = i * Math.PI / 6;
          mark.position.set(-2.05 * Math.sin(a), 2.05 * Math.cos(a), .08);
          mark.rotation.z = a;
          mark.scale.set(.11, i % 3 ? .19 : .32, .10);
          mark.updateMatrix();
          hours.setMatrixAt(i, mark.matrix);
        }
        ringB.add(hours);
        const portal = new THREE.Mesh(new THREE.CircleGeometry(2.04, 40), veilMat);
        portal.position.set(0, 4.45, -.1);
        landing.add(ringA, ringB, portal);
        spinParts.push({ obj: ringB, axis: 'z', speed: -.23 });

        sealMesh = portalSeal('ruins', coreMat);
        landing.add(sealMesh);
      }

      this.group.add(root);
      // Freeze static architectural stones so mobile skips redundant per-frame matrix updates!
      const animatedObjs = new Set<THREE.Object3D>([
        ...spinParts.map((s) => s.obj),
        ...bobParts.map((b) => b.obj),
        ...glowSprites,
      ]);
      if (sealMesh) animatedObjs.add(sealMesh);
      root.updateMatrixWorld(true);
      root.traverse((obj) => {
        if (obj === root || animatedObjs.has(obj)) return;
        obj.matrixAutoUpdate = false;
      });
      this.obstacles.push(
        { x: def.entryX - Math.cos(def.entryYaw) * 3.6, z: def.entryZ + Math.sin(def.entryYaw) * 3.6, radius: 1.2 },
        { x: def.entryX + Math.cos(def.entryYaw) * 3.6, z: def.entryZ - Math.sin(def.entryYaw) * 3.6, radius: 1.2 },
      );

      this.nodes.set(def.id, {
        def,
        group: root,
        labelAnchor: new THREE.Vector3(def.entryX, y + 6.4, def.entryZ),
        coreMat,
        veilMat,
        glowSprites,
        spinParts,
        bobParts,
        sealMesh,
        unlocked: true,
        cleared: false,
      });
    }
  }

  syncState(
    unlockMap: Record<SanctuaryId, boolean>,
    sanctuaries: Partial<Record<SanctuaryId, { cleared: boolean }>>,
  ): void {
    for (const [id, node] of this.nodes) {
      const unlocked = Boolean(unlockMap[id]);
      const cleared = Boolean(sanctuaries[id]?.cleared);
      node.unlocked = unlocked;
      node.cleared = cleared;
      if (node.sealMesh) node.sealMesh.visible = !unlocked;
      node.coreMat.emissiveIntensity = !unlocked ? 0.45 : cleared ? 2.8 : 2.3;
      node.veilMat.uniforms.uOpacity.value = !unlocked ? 0.05 : cleared ? 0.28 : 0.20;
      for (const sp of node.glowSprites) {
        (sp.material as THREE.SpriteMaterial).opacity = !unlocked ? 0.10 : cleared ? 0.40 : 0.30;
      }
    }
  }

  setReduceMotion(reduceMotion: boolean): void {
    this.reduceMotion = reduceMotion;
  }

  update(dt: number, frustum: FrustumScheduler, softwareRendering = false): void {
    this.clock += dt;
    const maxDist = softwareRendering ? 155 : 290;
    for (const [id, node] of this.nodes) {
      const p = node.group.position;
      const q = frustum.evaluate(`sanc:${id}`, p.x, p.y + 3.5, p.z, 10, dt, {
        maxVisibleDist: maxDist,
        maxActiveDist: maxDist,
        nearFullRateDist: 115,
      });
      node.group.visible = q.visible;
      if (!q.visible || this.reduceMotion || q.animateDt <= 0) continue;
      node.veilMat.uniforms.uTime.value = this.clock;
      for (const s of node.spinParts) {
        s.obj.rotation[s.axis] += q.animateDt * s.speed * (node.unlocked ? 1 : 0.25);
      }
      for (const b of node.bobParts) {
        b.obj.position.y = b.baseY + Math.sin(this.clock * 2.4 + b.phase) * b.amp;
      }
    }
  }

  dispose(): void {
    for (const m of this.ownMaterials) m.dispose();
    this.ownMaterials.length = 0;
    disposeSubtree(this.group);
    this.group.clear();
    this.nodes.clear();
  }
}
