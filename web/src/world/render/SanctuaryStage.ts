import { LUNAR_SKY } from './painterly/lunarSky';
import { dawnSconce } from './dawnBraziers';
import { caveOculus, dawnLock } from './caveSeams';
import { addDawnHall } from './dawnHall';
import { caveBlock, CaveCourse, cavePaint, finishCavernArch, grottoVault } from './cavernStone';
import { addGrottoGarden } from './grottoGarden';
import { grottoQuay, createGardenStone, lotusCage, gardenApse } from './grottoQuays';
import { batchTideStone, buildTideCrown, tideIslets } from './tideCrown';
import { GUARDIAN_HEIGHT } from '../nodes/SanctuaryGuardians';
import { relicPaint } from './painterly/relic';
import { createRoseWindow } from './painterly/roseWindow';
import { createPieceMaterial, MasonryBatch } from './painterly/masonry';
import { createJoinery } from './painterly/joinery';
import { createBrazierFire, type Brazier } from './painterly/brazierFire';
import { createReflectedPool, GROTTO_COURTS, GROTTO_LEVEL, GROTTO_LAMPS, GROTTO_ZONE, GROTTO_EDGE, GROTTO_DEPTHS } from './painterly/reflectedPool';
import { mirrorCauseway } from './painterly/mirrorCauseway';
import { moonFoot, moonShaft, MoonStone } from './painterly/moonStone';
import { createPainterlySkyMaterial } from './painterly/sky';
import { PAINTER_SUN_DIRECTION } from './painterly/palette';
import { painterlyAir } from './painterly/air';
import { computeLook } from './look';
import { createCutStone, cutStoneArch, pointedArch, makeFlutedColumnGeometry } from './painterly/cutStone';
import { buildLunarCherry } from './painterly/cherry';
import { createBlossomMaterial, createCrownMaterial } from './painterly/crowns';
import * as THREE from 'three';
import { disposeSubtree, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import type { CompanionAbility } from '@/world/rpg/modelCompanions';
import { SANCTUARY_BY_ID, type SanctuaryDef, type SanctuaryId } from '@/world/rpg/sanctuaries';
import { EnemyUnit } from '@/world/nodes/EnemySystem';
import { createAaaMaterial } from './aaaMaterials';
import { addDawnCrossing, addDawnShelves, illuminatePassage } from './dawnCrossing';
import { TIDE_BRAZIER_X, TIDE_COLUMN_X, tideBrazier, tidePavement, tideShaft } from './tideMasonry';
import { addGrottoCascade } from './grottoCascade';
import { buildAlpineSpruceGeometry, createBarkMaterial } from './BotanicalFoliage';
import { createAnalyticWater, FALL_MOTION_GLSL } from './waterSurface';
import { createWaterSpray, createWaterSprayMaterial } from './waterSpray';
import type { SanctuaryTravelConfig } from './GroundTravelController';

export interface SanctuaryStageHud {
  readonly id: SanctuaryId;
  readonly name: string;
  readonly subtitle: string;
  readonly requiredAbility: CompanionAbility;
  readonly currentHint: string;
  readonly knowledgeLabel: string;
  readonly knowledgeModes: readonly string[];
  readonly activeMode: number;
  readonly mechanismReady: boolean;
  readonly eliteDefeated: boolean;
  readonly gravityLabel: string;
  readonly progressText: string;
}

export interface SanctuaryUpdateEvents {
  readonly thornBlocked?: boolean;
  readonly thornShielded?: boolean;
  readonly modeChanged?: number;
  readonly eliteAwakened?: boolean;
  readonly nearExit?: boolean;
}

interface BarrierObj {
  readonly id: string;
  readonly kind: 'assist' | 'guard';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly mesh: THREE.Object3D;
  cleared: boolean;
}

interface ChasmJump {
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
  readonly triggerRadius: number;
}

interface DripParticle {
  readonly mesh: THREE.Mesh;
  readonly ripple: THREE.Mesh;
  readonly x: number;
  readonly z: number;
  readonly topY: number;
  readonly floorY: number;
  y: number;
  vy: number;
  rippleAge: number;
}

type CompactFill = readonly [color: string, intensity: number, x: number, y: number, z: number];

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Realistic dark-base to luminous-tip Fresnel mineral crystal shader (eliminates flat cartoon neon cones!). */
function makeCrystalMaterial(baseHex: string, tipHex: string, glowHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(baseHex) },
      uTip: { value: new THREE.Color(tipHex) },
      uGlow: { value: new THREE.Color(glowHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uBase;
      uniform vec3 uTip;
      uniform vec3 uGlow;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewV);
        float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.4);
        float h = smoothstep(0.08, 0.92, vUv.y);
        float facet = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.4, 0.8, 0.5))), 0.0);
        // Split the crystal at a few internal planes. Keep a translucent
        // cool core rather than an even emission across the entire prism.
        float cut = vUv.y + .14 * abs(fract(6.*vUv.x)-.5);
        float band = fract(cut * 3.46);
        float seam = (1.-smoothstep(.012,.056+fwidth(cut),abs(band-.39)));
        vec3 col = mix(uBase, uTip, h * 0.85) * facet;
        col += uGlow*(.13*seam+.09*smoothstep(.48,.87,band))*facet;
        col += uGlow * (fres * 0.95 + pow(h, 2.2) * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export class SanctuaryStage {
  readonly def: SanctuaryDef;
  readonly group = new THREE.Group();
  readonly fogColor: THREE.Color;
  readonly fogDensity: number;
  readonly backgroundColor: THREE.Color;
  readonly exposure: number;
  readonly disableBloom: boolean;
  private readonly gatePosts: SanctuaryTravelConfig['exclusions'][number][] = [];
  private readonly fittings:SanctuaryTravelConfig['exclusions'][number][]=[];
  private plinth(x:number,z:number,halfX:number,halfZ:number,top:number){
    this.fittings.push({x,z,radius:Math.hypot(halfX,halfZ),footing:{halfX,halfZ},top});
  }
  private readonly entranceExclusions: ReturnType<SanctuaryStage["buildExclusions"]> = [];
  readonly travelConfig: SanctuaryTravelConfig;
  readonly spawnPoint: readonly [number, number, number];
  readonly exitPortalPos = new THREE.Vector3(0, 0, 51.5);
  readonly clearPortalPos = new THREE.Vector3(0, 0, -51.5);

  eliteUnit: EnemyUnit | null = null;
  activeMode = 0;
  mechanismReady = false;
  clearRecorded = false;
  enteredAtMs = 0;

  readonly lowSpec: boolean;
  private readonly softwareRendering: boolean;
  private reduceMotion: boolean;
  private clock = 0;
  private barriers: BarrierObj[] = [];
  private chasms: ChasmJump[] = [];
  private runePads: { x: number; z: number; mode: number; ring: THREE.Mesh; baseColor: string }[] = [];
  private spinObjects: { obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private bobObjects: { obj: THREE.Object3D; baseY: number; amp: number; speed: number; phase: number }[] = [];
  private shaderMaterials: THREE.ShaderMaterial[] = [];
  private drips: DripParticle[] = [];
  private dripTime = 0;
  private clearBeacon: THREE.Group | null = null;
  private lastRuneCooldown = 0;
  private lastThornHitTime = 0;

  // Live in-situ knowledge state-evolution visual handles
  private cavernOrb: THREE.Mesh | null = null;
  private cavernOrbMat: THREE.MeshLambertMaterial | null = null;
  private cavernOrbX = -8.0;
  private cavernOrbVel = 0;
  private grottoScanner: THREE.Group | null = null;
  private grottoCells: { mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; gx: number; gz: number }[] = [];
  private attentionBeams: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; group: number }[] = [];
  private ruinsSplineCurve: THREE.Mesh | null = null;
  private ruinsSplineMat: THREE.MeshLambertMaterial | null = null;
  private ruinsLoraBridge: THREE.Group | null = null;
  private readonly extraMaterials: THREE.Material[] = [];
  private reflectedPool: ReturnType<typeof createReflectedPool> | null = null;
  private shadowKey: THREE.DirectionalLight | null = null;

  constructor(
    id: SanctuaryId,
    reduceMotion: boolean,
    lowSpec: boolean,
    softwareRendering: boolean,
    private readonly onDrip?: () => void,
    private readonly teaching = false,
  ) {
    this.def = SANCTUARY_BY_ID[id];
    this.reduceMotion = reduceMotion;
    this.lowSpec = lowSpec;
    this.softwareRendering = softwareRendering;
    this.group.name = `sanctuary-stage-${id}`;

    if (id === 'dawn-cavern') {
      this.fogColor = new THREE.Color('#091826');
      this.fogDensity = lowSpec ? 0.0105 : 0.0128;
      this.backgroundColor = new THREE.Color('#050d16');
      this.exposure = 1.06;
      this.disableBloom = lowSpec;
      this.spawnPoint = [0, 0, 48];
      this.exitPortalPos.set(0, 0, 51.5);
      this.clearPortalPos.set(0, 0.75, -51.5);
      this.travelConfig = {
        bounds: { minX: -20, maxX: 20, minZ: -55, maxZ: 53 },
        heightAt: (x, z) => this.cavernFloorY(x, z),
        isWalkable: (x, z) => {
          if (z > 23) return Math.abs(x) <= 4.1;
          if (z > -3.5) return Math.abs(x) <= 5.0;
          return Math.abs(x) <= 18.2;
        },
        exclusions: this.entranceExclusions,
        entryLensZ:53.7,
        ceilingY: 30,
        blocksCamera: ({x,y,z}) => {
          if (z < -56 || z>53.81 || Math.abs(x)>19.23) return true;
          if (z>30 && Math.hypot(x,Math.max(0,y-.4))>4.94) return true;
          if (z>=-2 && z<=22 && Math.abs(x)>5.02 && y<this.cavernFloorY(x,z)+2.35) return true;
          const guardian=this.eliteUnit;
          if (!guardian || guardian.state==='defeated') return false;
          const p=guardian.group.position;
          return (x-p.x)**2+(z-p.z)**2<2.28**2 && y<p.y+1.64;
        },
      };
    } else if (id === 'waterfall-grotto') {
      this.fogColor = new THREE.Color('#062436');
      this.fogDensity = lowSpec ? 0.0092 : 0.0112;
      this.backgroundColor = new THREE.Color('#041522');
      this.exposure = 1.08;
      this.disableBloom = lowSpec;
      this.spawnPoint = [0, 0, 46];
      this.exitPortalPos.set(0, 0, 49.5);
      this.clearPortalPos.set(0, 0.85, -51.5);
      this.travelConfig = {
        bounds: { minX: -20, maxX: 20, minZ: -55, maxZ: 51 },
        heightAt: (_x, z) => (z < -24 ? 0.85 : z < 13 ? 0.32 : 0),
        isWalkable: (x, z) => {
          if (Math.abs(x) > 16.5) return false;
          if (z > 12.6 && z < 24.4) return false;
          if (z > -24.4 && z < -10.6) return false;
          return true;
        },
        exclusions: this.entranceExclusions,
        entryLensZ:51.5,
        ceilingY: 32,
        blocksCamera: eye => {
          if (Math.abs(eye.x)>17.23 || eye.z< -55.9) return true;
          const ray=this.eliteUnit;
          if (!ray || ray.state==='defeated') return false;
          const p=ray.group.position;
          return ((eye.x-p.x)/3.4)**2+((eye.y-p.y)/1.9)**2+((eye.z-p.z)/2.5)**2<1;
        },
      };
    } else if (id === 'mirror-illusion') {
      this.fogColor = new THREE.Color('#0e1430');
      this.fogDensity = lowSpec ? 0.0072 : 0.0094;
      this.backgroundColor = new THREE.Color('#080b1f');
      this.exposure = 1.06;
      this.disableBloom = lowSpec;
      this.spawnPoint = [0, 0, 46];
      this.exitPortalPos.set(0, 0, 49.5);
      this.clearPortalPos.set(0, 0, -51.5);
      this.travelConfig = {
        bounds: { minX: -20, maxX: 20, minZ: -55, maxZ: 51 },
        heightAt: () => 0,
        isWalkable: (x, z) => {
          if (z < -30 || z > 34) return Math.abs(x) <= 14.5;
          if (Math.abs(z + 18) < 10) return Math.abs(x) <= 13.5;
          return Math.abs(x) <= 8.8;
        },
        exclusions: this.entranceExclusions,
        gravityScale: 0.42,
        entryLensZ:55.4,
        ceilingY: 36,
      };
    } else {
      this.fogColor = new THREE.Color('#38233b');
      this.fogDensity = lowSpec ? 0.0068 : 0.0086;
      this.backgroundColor = new THREE.Color('#211428');
      this.exposure = 1.05;
      this.disableBloom = lowSpec;
      this.spawnPoint = [0, 0, 50];
      this.exitPortalPos.set(0, 0, 53.5);
      this.clearPortalPos.set(0, 1.1, -58.5);
      this.travelConfig = {
        bounds: { minX: -22, maxX: 22, minZ: -61, maxZ: 55 },
        heightAt: (_x, z) => (z < -34 ? 1.1 : 0),
        isWalkable: (x, z) => {
          if (Math.abs(x) > (z < -34 ? 17.5 : 10.2)) return false;
          if (z > -34.4 && z < -21.6) return false;
          return true;
        },
        exclusions: this.entranceExclusions,
        entryLensZ:59.4,
        ceilingY: 42,
      };
    }
  }

  *assemble() {
    switch (this.def.id) {
      case 'dawn-cavern': yield* this.buildDawnCavern(); break;
      case 'waterfall-grotto': yield* this.buildWaterfallGrotto(); break;
      case 'mirror-illusion': yield* this.buildMirrorIllusion(); break;
      case 'tide-echo-ruins':
        yield* this.buildTideEchoRuins();
        this.buildMemoryStation();
        break;
    }
    yield;
    if (!this.teaching) {
      this.spawnEliteUnit();
      this.buildExitPortals();
    }
    this.entranceExclusions.push(...this.buildExclusions());
    if (this.braziers.length) {
      const fire = createBrazierFire(this.braziers);
      this.group.add(fire.group);
      this.shaderMaterials.push(fire.material);
    }
    yield;
    this.freezeStaticChildren();
    yield;
  }

  /** Preparing a portal must not change the air or the quest clock outdoors. */
  activate(): void {
    this.enteredAtMs = performance.now();
    // Each stage attaches its key before any lower-power fill lights.
    const key = this.group.children.find((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight);
    if (key) painterlyAir().setInterior(key, this.def.id === 'tide-echo-ruins' ? undefined : this.fogColor);
  }

  private buildMemoryStation(): void {
    const station = new THREE.Group();
    station.name = 'continual-learning-terminal';
    station.position.set(3.4, 0, 47.2);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.78, 0.18, this.lowSpec ? 12 : 24),
      relicPaint('bronze', '#78614d'),
    );
    base.position.y = 0.09;
    station.add(base);
    for (const [index, color] of ['#ffd38a', '#87eaff'].entries()) {
      const memory = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22),
        relicPaint('crystal', color, color, 0.55),
      );
      memory.position.set(index === 0 ? -0.28 : 0.28, 0.69, 0);
      memory.scale.y = 1.55;
      station.add(memory);
    }
    this.group.add(station);
  }

  /** Freeze matrixAutoUpdate on ~250 static sanctuary stones/columns/arches for zero-CPU per-frame world matrix overhead on mobile! */
  private freezeStaticChildren(): void {
    const dynamic = new Set<THREE.Object3D>();
    if (this.eliteUnit) dynamic.add(this.eliteUnit.group);
    if (this.clearBeacon) dynamic.add(this.clearBeacon);
    if (this.cavernOrb) dynamic.add(this.cavernOrb);
    if (this.grottoScanner) dynamic.add(this.grottoScanner);
    if (this.ruinsSplineCurve) dynamic.add(this.ruinsSplineCurve);
    if (this.ruinsLoraBridge) dynamic.add(this.ruinsLoraBridge);
    for (const b of this.barriers) dynamic.add(b.mesh);
    for (const s of this.spinObjects) dynamic.add(s.obj);
    for (const b of this.bobObjects) dynamic.add(b.obj);
    for (const r of this.runePads) dynamic.add(r.ring);
    for (const d of this.drips) { dynamic.add(d.mesh); dynamic.add(d.ripple); }
    for (const c of this.grottoCells) dynamic.add(c.mesh);
    for (const a of this.attentionBeams) dynamic.add(a.mesh);
    const markSubtree = (o: THREE.Object3D) => {
      let cur: THREE.Object3D | null = o;
      while (cur && cur !== this.group) {
        dynamic.add(cur);
        cur = cur.parent;
      }
      o.traverse((child) => dynamic.add(child));
    };
    for (const obj of [...dynamic]) markSubtree(obj);
    this.group.updateMatrixWorld(true);
    this.group.traverse((obj) => {
      if (obj === this.group || dynamic.has(obj)) return;
      obj.matrixAutoUpdate = false;
    });
  }

  private cavernFloorY(_x: number, z: number): number {
    if (z <= 22 && z >= -2) {
      const t = (22 - z) / 24;
      return Math.sin(t * Math.PI) * 1.15;
    }
    if (z < -34) {
      const t = THREE.MathUtils.clamp((-34 - z) / 4, 0, 1);
      return t * 0.75;
    }
    return 0;
  }

  private addCompactFill(keyFill: CompactFill, rimFill: CompactFill): void {
    // Match the outdoor rig's three directionals and hemisphere light.
    for (const [color, intensity, x, y, z] of [keyFill, rimFill]) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      this.group.add(light);
    }
  }

  private spawnEliteUnit(): void {
    const unit = new EnemyUnit(this.def.eliteEnemy, this.reduceMotion, 7);
    const [ex, , ez] = this.def.eliteEnemy.patrolCenter;
    const baseY = this.travelConfig.heightAt(ex, ez);
    unit.group.position.set(ex, baseY + GUARDIAN_HEIGHT, ez);
    this.eliteUnit = unit;
    this.group.add(unit.group);
  }

  private buildExitPortals(): void {
    const stoneMat = createAaaMaterial({
      kind: 'carvedAshlar',
      color: '#a8a296',
      mossStrength: 0.36,
    });
    const bronzeMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#c9a66b',
    });
    this.extraMaterials.push(stoneMat, bronzeMat);

    const makeGate = (pos: THREE.Vector3, accent: string, visible: boolean) => {
      const g = new THREE.Group();
      g.position.copy(pos);
      g.visible = visible;
      // Sculpted carved ashlar threshold medallion with recessed antique-bronze bezel ring (ZERO stark white floating ribbon on grotto floor!)
      const floorPlate = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.75, 0.16, 48), stoneMat);
      floorPlate.position.y = 0.08;
      const runeRing = new THREE.Mesh(
        new THREE.TorusGeometry(2.12, 0.052, 14, 64),
        relicPaint('bronze', '#9c7e4e', accent, 0.14),
      );
      runeRing.rotation.x = Math.PI / 2;
      runeRing.position.y = 0.16;
      g.add(floorPlate, runeRing);
      for (const side of [-1, 1]) {
        const plinth = new THREE.Mesh(this.def.id === 'mirror-illusion'
          ? moonFoot(.95,.55) : new THREE.BoxGeometry(.95,.55,.95), stoneMat);
        plinth.position.set(side * 2.45, 0.28, 0);
        const bollard = new THREE.Mesh(this.def.id === 'mirror-illusion'
          ? moonShaft(.24,.30,2.25,14) : makeFlutedColumnGeometry(.24,.30,2.25,14), stoneMat);
        bollard.position.set(side * 2.45, 1.55, 0);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.24, 0.28, 16), bronzeMat);
        cap.position.set(side * 2.45, 2.78, 0);
        const lamp = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.18, 0),
          relicPaint('crystal', '#d8f4ff', accent, 1.45),
        );
        lamp.scale.set(0.85, 1.25, 0.85);
        lamp.position.set(side * 2.45, 3.08, 0);
        g.add(plinth, bollard, cap, lamp);
        this.gatePosts.push({x:pos.x+plinth.position.x,z:pos.z,radius:.475,
          top:pos.y+3.31,gate:g});
      }
      this.spinObjects.push({ obj: runeRing, axis: 'z', speed: 0.35 });
      this.group.add(g);
      return g;
    };

    makeGate(this.exitPortalPos, '#82c4f8', true);
    this.clearBeacon = makeGate(this.clearPortalPos, this.def.accent, false);
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.55, 20, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: this.def.accent, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    pillar.position.y = 10;
    this.clearBeacon.add(pillar);
  }

  private addRunePad(x: number, z: number, y: number, mode: number, color: string): void {
    // High-segment 48-seg intricately carved circular basalt & antique-bronze rune medallion flush with terrace (ZERO 8-sided low-poly octagons or glossy mud rings!)
    const padStone = createAaaMaterial({
      kind: 'darkBasalt',
      color: '#5a6672',
      mossStrength: 0.35,
    });
    const padBronze = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#c49d5e',
    });
    this.extraMaterials.push(padStone, padBronze);
    const outerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.56, 1.72, 0.16, 48), padStone);
    outerPlinth.position.set(x, y + 0.08, z);
    const innerStep = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.44, 0.20, 48), padStone);
    innerStep.position.set(x, y + 0.10, z);
    const bronzeRim = new THREE.Mesh(new THREE.TorusGeometry(1.44, 0.055, 16, 64), padBronze);
    bronzeRim.rotation.x = Math.PI / 2;
    bronzeRim.position.set(x, y + 0.20, z);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.16, 0.052, 16, 64),
      relicPaint('enamel', color, color, 1.05),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + 0.22, z);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    glow.position.set(x, y + 0.50, z);
    glow.scale.set(3.2, 3.2, 1);
    this.group.add(outerPlinth, innerStep, bronzeRim, ring, glow);
    this.runePads.push({ x, z, mode, ring, baseColor: color });
  }

  /** Silky Fresnel-faded Volumetric God-Ray Shader (REF 17 / REF 20). */
  private addVolumetricShaft(
    topPos: [number, number, number],
    botPos: [number, number, number],
    topR: number,
    botR: number,
    colorHex: string,
    opacity: number,
  ): void {
    const start = new THREE.Vector3(...topPos);
    const end = new THREE.Vector3(...botPos);
    const dir = end.clone().sub(start);
    const len = dir.length();
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const geo = new THREE.CylinderGeometry(topR, botR, len, 20, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // The near and far faces each integrate half the column. Alpha
      // transmission keeps overlapping shafts from whitening the stone.
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewV;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewV;
        void main() {
          float vEnv = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.64, 1.0, vUv.y));
          float fres = pow(max(abs(dot(normalize(vNormalV), normalize(vViewV))), 0.001), 1.7);
          float rayBand = 0.72 + 0.28 * sin(vUv.x * 18.85 + uTime * 0.40);
          float dust = 0.86 + 0.14 * sin(vUv.y * 26.0 - uTime * 0.85 + vUv.x * 10.0);
          float path = vEnv * fres * rayBand * dust;
          float streak = .78+.22*sin(vUv.x*37.699+1.6*rayBand+.24*uTime);
          gl_FragColor = vec4(uColor, 1.-exp(-.54*path*streak*uOpacity));
        }
      `,
    });
    this.shaderMaterials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    this.group.add(mesh);
  }

  private addLanternHalo(x: number, y: number, z: number, color: string, scale = 4.2, opacity = 0.52): void {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    sp.position.set(x, y, z);
    sp.scale.set(scale, scale, 1);
    this.group.add(sp);
  }

  private braziers: Brazier[] = [];

  private addVolumetricFlame(x: number,y: number,z: number,width: number,height: number): void {
    this.braziers.push({x,y,z,width,height});
  }

  /** High-subdivision sculpted angular stratified basalt/karst rock (56×42 SphereGeometry with sharp ridged geological strata & stepped cleavage shelves — ZERO marshmallow eggs or low-poly holes at 1:1 8K!). */
  private makeCleavedRockGeo(radius: number, seed: number): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(radius, this.softwareRendering ? 18 : 56, this.softwareRendering ? 14 : 42);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const planes: [number, number, number, number][] = [
      [Math.sin(seed * 1.4), 0.72, Math.cos(seed * 1.9), radius * 0.72],
      [-Math.cos(seed * 2.3), 0.28, Math.sin(seed * 1.1), radius * 0.76],
      [Math.sin(seed * 3.1), -0.15, -Math.cos(seed * 2.5), radius * 0.78],
      [-Math.sin(seed * 0.8), 0.45, -Math.cos(seed * 1.6), radius * 0.74],
      [Math.cos(seed * 2.1), 0.14, -Math.sin(seed * 1.7), radius * 0.80],
    ];
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const nx0 = x / radius, ny0 = y / radius, nz0 = z / radius;
      // Sharp ridged geological strata ledges & vertical rock fracture seams
      const ridgeA = 1.0 - Math.abs(Math.sin(nx0 * 3.2 + nz0 * 2.6 + seed));
      const ridgeB = 1.0 - Math.abs(Math.cos(ny0 * 5.6 - nx0 * 2.4 + seed * 0.8));
      const fissure = Math.abs(Math.sin(nx0 * 5.2 - nz0 * 4.6 + ny0 * 2.2 + seed));
      const strata = 0.84 + 0.13 * Math.sin(nx0 * 1.7 + seed) * Math.cos(nz0 * 1.8 - seed)
        + 0.12 * ridgeA * ridgeA + 0.08 * ridgeB + 0.048 * Math.sin(ny0 * 9.2 + seed)
        - (1.0 - Math.min(1.0, fissure * 3.4)) * 0.068;
      x *= strata;
      y *= strata;
      z *= strata;
      for (const [px, py, pz, dist] of planes) {
        const l = Math.hypot(px, py, pz) || 1;
        const nx = px / l, ny = py / l, nz = pz / l;
        const d = x * nx + y * ny + z * nz;
        if (d > dist) {
          const over = d - dist;
          const pull = over * (0.68 + 0.16 * Math.min(over * 4.2 / radius, 1.0));
          x -= nx * pull;
          y -= ny * pull;
          z -= nz * pull;
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private addAmbientParticles(
    count: number,
    spreadX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    colorHex: string,
    size: number,
    riseSpeed: number,
  ): void {
    const petals = this.def.id === 'mirror-illusion';
    const mist = this.def.id === 'waterfall-grotto';
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (hash2(i, 1.9) - 0.5) * spreadX;
      // Lower motes drift where the player can see them. The upper half
      // of the chamber remains sparse and the door silhouettes stay clear.
      const level = hash2(i, 4.7);
      pos[i * 3 + 1] = minY + level * level * (maxY - minY);
      pos[i * 3 + 2] = minZ + hash2(i, 8.3) * (maxZ - minZ);
      phase[i] = hash2(i, 13.1) * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: petals ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTex: { value: getGlowOrbTexture() },
        uColor: { value: new THREE.Color(colorHex) },
        uSize: { value: size },
        uRise: { value: petals ? -riseSpeed : riseSpeed },
        uSpanY: { value: maxY - minY },
        uMinY: { value: minY },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        uniform float uSize;
        uniform float uRise;
        uniform float uSpanY;
        uniform float uMinY;
        varying float vAlpha, vTurn;
        void main() {
          vec3 p = position;
          float progress = mod(sqrt(max(.0,(p.y-uMinY)/uSpanY)) + uTime*uRise/uSpanY,1.);
          p.y = uMinY + progress*progress*uSpanY;
          vTurn = aPhase + uTime * (.75 + .21*sin(aPhase));
          p.x += sin(uTime * 0.72 + aPhase) * 1.15;
          p.z += cos(uTime * 0.58 + aPhase * 1.4) * 0.95;
          vAlpha = 0.30 + 0.52 * (0.5 + 0.5 * sin(uTime * 2.2 + aPhase * 3.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vAlpha *= smoothstep(.0,.09,progress)*(1.-smoothstep(.94,1.,progress))
            *smoothstep(.55,2.6,-mv.z)*(1.-smoothstep(29.,62.,-mv.z));
          float scale = .74+.52*sin(aPhase*2.7)*sin(aPhase*2.7);
          gl_PointSize = clamp(uSize * scale * ${petals ? '151.' : '115.'} / max(-mv.z, 1.0), 2.0, 16.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uTex;
        uniform vec3 uColor;
        varying float vAlpha, vTurn;
        void main() {
          ${petals ? `
          // A notched petal turns edge-on as it descends.
          vec2 q = gl_PointCoord*2.-1.;
          float co = cos(vTurn), si = sin(vTurn);
          vec2 p = mat2(co,si,-si,co)*q;
          p.x /= .45+.22*cos(vTurn*1.63);
          p.y += .15*max(0.,1.-abs(p.x)*3.);
          float r = length(p*vec2(1.-.18*p.y,1.22));
          vec3 pink = mix(vec3(.75,.235,.43),vec3(1.,.85,.91),smoothstep(-.7,.7,p.y));
          gl_FragColor = vec4(pink,(1.-smoothstep(.63,1.,r))*vAlpha);
          ` : `
          float halo = texture2D(uTex, gl_PointCoord).a;
          float core = 1.-smoothstep(.025,.175,length(gl_PointCoord-.5));
          vec3 light = mix(uColor,vec3(1.,.95,.78),core*.53);
          gl_FragColor = vec4(light*1.32, (halo*.71+core*.56)*vAlpha*${mist ? '.54' : '.89'});
          `}
        }
      `,
    });
    this.shaderMaterials.push(mat);
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
  }

  /** Botanical slender alpine spruce tree for authentic REF 17 / REF 21 citadel terraces (replaces stacked cones!). */
  private spruceGeometry?: ReturnType<typeof buildAlpineSpruceGeometry>;

  private addAlpineConifer(x: number, y: number, z: number, height: number, tintHex = '#2c4230'): void {
    const geos = this.spruceGeometry ??= buildAlpineSpruceGeometry(this.softwareRendering);
    const barkMat = createBarkMaterial();
    const leafMat = createCrownMaterial(tintHex, false);
    this.extraMaterials.push(barkMat, leafMat);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const scale = height / 14.5;
    g.scale.set(scale * 0.92, scale, scale * 0.92);
    g.rotation.y = (x * 1.3 + z * 0.7) % (Math.PI * 2);
    g.add(new THREE.Mesh(geos.trunk, barkMat), new THREE.Mesh(geos.foliage, leafMat));
    this.group.add(g);
  }

  /** Sculpted REF 20 segmented voussoir stone arch with fluted jambs & glowing lantern pedestals! */
  private addCarvedStoneArch(
    z: number, spanRadius: number, legHeight: number, stoneMat: THREE.Material, trimMat: THREE.Material,
    lanternHex: string, lunar?: MoonStone,
  ): void {
    const g = new THREE.Group();
    g.position.set(0, 0, z);
    for (const side of [-1, 1]) {
      const baseTorus = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.12, 12, 36), stoneMat);
      baseTorus.rotation.x = Math.PI / 2;
      baseTorus.position.set(side * spanRadius, 0.90, 0);
      const col = new THREE.Mesh((lunar ? moonShaft : makeFlutedColumnGeometry)(.58,.72,legHeight,16), stoneMat);
      col.position.set(side * spanRadius, 0.85 + legHeight * 0.5, 0);
      if (lunar) {
        const x = side * spanRadius;
        lunar.course(x,.445,z,2.05,.45,2.05,'foot');
        lunar.course(x,.85,z,1.68,.42,1.68,'foot');
        lunar.course(x,legHeight+1.385,z,1.72,.55,1.72,'capital');
        g.add(baseTorus,col);
      } else {
        const lowerPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.45, 2.05), trimMat);
        lowerPlinth.position.set(side * spanRadius, 0.22, 0);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.42, 1.68), trimMat);
        plinth.position.set(side * spanRadius, 0.64, 0);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.55, 1.72), trimMat);
        cap.position.set(side * spanRadius, 0.85 + legHeight + 0.26, 0);
        g.add(lowerPlinth, plinth, baseTorus, col, cap);
      }

      // Ornate wrought-bronze 4-strut filigree lantern cage cradling a glowing faceted rune crystal (ZERO plain white spheres on cones!)
      const lx = side * (spanRadius - 1.75);
      this.plinth(side*spanRadius,z,1.025,1.025,legHeight+1.4);
      this.fittings.push({x:lx,z:z+.75,radius:.34,top:2.61});
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.65, 16), stoneMat);
      ped.position.set(lx, 0.82, 0.75);
      const calyx = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.18, 0.24, 16), trimMat);
      calyx.position.set(lx, 1.70, 0.75);
      const capHood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.30, 8), trimMat);
      capHood.position.set(lx, 2.46, 0.75);
      for (let bar = 0; bar < 4; bar++) {
        const ba = (bar / 4) * Math.PI * 2 + 0.4;
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 8), trimMat);
        strut.position.set(lx + Math.cos(ba) * 0.24, 2.04, 0.75 + Math.sin(ba) * 0.24);
        g.add(strut);
      }
      const bulb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.20, 0),
        makeCrystalMaterial('#182442', lanternHex, lanternHex),
      );
      bulb.scale.set(0.82, 1.38, 0.82);
      bulb.position.set(lx, 2.04, 0.75);
      g.add(ped, calyx, capHood, bulb);
      this.addLanternHalo(lx, 2.06, z + 0.75, lanternHex, 4.4, 0.42);
    }
    const archStone = createCutStone(lunar ? '#93a9d6' : '#829397', lunar ? 'moonArch' : 'arch');
    if(!lunar) illuminatePassage(archStone,[]);
    const vault = pointedArch(spanRadius, 1.18, 1.36, archStone, lunar ? 'lunar' : 'pointed');
    vault.position.y = 0.85 + legHeight + 0.53;
    g.add(vault);
    this.group.add(g);
  }

  /* ================================================= REALM 1: DAWN CAVERN 「萤晶洞窟」 (99/100 Chiaroscuro Cathedral) */

  private *buildDawnCavern() {
    const rockMat = cavePaint('basalt');
    const carvedStoneMat = createAaaMaterial({
      kind: 'carvedAshlar',
      color: '#88908e',
      mossStrength: 0.30,
    });
    const ironMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#464d56',
    });
    this.extraMaterials.push(rockMat, carvedStoneMat, ironMat);
    const cyanCrystalMat = makeCrystalMaterial('#0a2e3e', '#1c8ea0', '#48e6ec');
    const amberCrystalMat = makeCrystalMaterial('#3d2208', '#a86418', '#f5b854');

    // Rich Chiaroscuro 3-Layer Cavern Lighting (deep atmospheric shadows + warm amber lanterns + skylight beams!)
    const hemi = new THREE.HemisphereLight('#4f8ab8', '#1a1410', 0.68);
    const key = new THREE.DirectionalLight('#ffe0a8', 1.55);
    key.position.set(16, 32, -16);
    this.group.add(hemi, key);

    if (this.lowSpec) {
      this.addCompactFill(['#ffaf54', 0.54, 0, 9, 41], ['#93d4e4', 0.32, -12, 14, -25]);
    } else {
      const lights: [string, number, number, [number, number, number]][] = [
        ['#ff9832', 28, 19, [0, 3.6, 40]],
        ['#56dbed', 48, 18, [0, 6.6, -2.2]],
        ['#58dbff', 72, 30, [0, 8.2, -41]],
      ];
      for (const [col, inten, dist, pos] of lights) {
        const pt = new THREE.PointLight(col, inten, dist, 1.45);
        pt.position.set(...pos);
        this.group.add(pt);
      }
    }

    /* ---- ZONE 1 (z = +53..+22): Narrow Carved Basalt Tunnel ---- */
    const wallBronze = createJoinery('#a6693a','bronze');
    const sockets:THREE.Vector3[]=[];

    const springStone = createCutStone('#7b8b92', 'arch');
    const gallery = new CaveCourse(this.group,rockMat,'dawn-gallery');
    for (let i = 0; i < 6; i++) {
      yield;
      const rz = 50 - i * 5.2;
      // Flare the tunnel ceiling cleanly open toward the river gorge (i >= 4) so the exit never clips the follow camera!
      const archRad = i >= 4 ? 7.8 + (i - 4) * 2.4 : 6.45;
      const arch = new THREE.Mesh(new THREE.TorusGeometry(archRad, 1.05, 10, 22, Math.PI), rockMat);
      arch.position.set(0, 0.4, rz);
      const stoneRib = cutStoneArch(archRad - 0.92, 0.70, 1.16, springStone, 'round');
      stoneRib.position.set(0, 0.4, rz);
      this.group.add(arch, stoneRib);
      for (const side of [-1, 1]) {
        const radius = 3.05+.05*Math.cos(i*2.51+side);
        const wall = new THREE.Mesh(caveBlock(radius,i*2.78+side*.91,'gallery',this.softwareRendering),rockMat);
        wall.position.set(side * (archRad + 2.14), 2.9, rz);
        wall.scale.set(0.78, 2.05, 1.26);
        wall.rotation.y = i * 0.72 + side * 0.4;
        if (i === 0 || i === 2 || i === 4) {
          // Mount on the viewer-facing springer. A horizontal arm running
          // across the opening used to pass through the follow camera.
          const lift = .44;
          const x = side * (archRad - .62);
          for (const piece of [wall, arch, stoneRib]) piece.updateMatrixWorld();
          const cast = new THREE.Raycaster();
          const faceAt = (y: number) => {
            cast.set(new THREE.Vector3(x, y+lift, rz+6), new THREE.Vector3(0,0,-1));
            return cast.intersectObjects([wall, arch, stoneRib],false)[0]?.point.z ?? rz+.56;
          };
          const seat = faceAt(2.73);
          const front = Math.max(seat,faceAt(2.49),faceAt(3.01),faceAt(3.46),faceAt(3.86));
          const sconce = dawnSconce(x,seat,front,wallBronze,this.lowSpec);
          sconce.position.y = lift;
          this.group.add(sconce);
          const flame = new THREE.Vector3(x,3.22+lift,front+.345);
          sockets.push(flame);
          this.addVolumetricFlame(flame.x,flame.y,flame.z,0.24,0.60);
        }
        gallery.add(wall);
      }
    }
    gallery.flush();
    illuminatePassage(rockMat,sockets,true);
    illuminatePassage(springStone,sockets);
    yield;
    yield* addDawnHall(this.group,z=>this.cavernFloorY(0,z),this.lowSpec,rockMat,sockets);
    const tunnelRoof = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 24, 16, 1, true, 0, Math.PI), rockMat);
    tunnelRoof.rotation.z = Math.PI / 2;
    tunnelRoof.rotation.y = Math.PI / 2;
    tunnelRoof.position.set(0, 1.4, 40.5);
    this.group.add(tunnelRoof);

    /* ---- ZONE 2 (z = +22..-4): Bioluminescent Subterranean River Gorge & Weathered Arched Stone Bridge (REF 02) ---- */
    const riverMat = createAnalyticWater({ deep: '#113b56', shallow: '#176783', reflection: '#336278',
      light: '#94ddf4', depth: 1.6, swell: .72, flow: .85, opacity: .94 });
    this.shaderMaterials.push(riverMat);
    const subRiver = new THREE.Mesh(new THREE.PlaneGeometry(60, 32, this.lowSpec ? 9 : 24, this.lowSpec ? 5 : 14), riverMat);
    subRiver.rotation.x = -Math.PI / 2;
    subRiver.position.set(0, -3.4, 10);
    this.group.add(subRiver);

    yield;
    this.braziers.push(...addDawnCrossing(this.group, z => this.cavernFloorY(0,z), this.lowSpec));

    yield;
    // The cavern falls keep their rock anchors while the streams break up in flight.
    const fallMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        ${FALL_MOTION_GLSL}
        void main() {
          vUv = uv;
          vec2 wave = fallingWaterOffset(uv, 1.0 - uv.y, uTime, 7.4);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(wave.x, 0.0, wave.y), 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f); return mix(mix(wh(i), wh(i+vec2(1,0)), u.x), mix(wh(i+vec2(0,1)), wh(i+vec2(1,1)), u.x), u.y); }
        void main() {
          float down = clamp(1.-vUv.y,0.,1.);
          float time = sqrt(.27+4.49*down)-uTime;
          float w = wn(vec2(vUv.x * 16.0, time*2.2));
          float s = wn(vec2(vUv.x * 38.0 + w * 2.0, time * 3.8));
          float foam = smoothstep(0.32, 0.86, w * 0.55 + s * 0.45);
          float baseSpray = 1.0 - smoothstep(0.0, 0.24, vUv.y);
          float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float breakup = wn(vec2(vUv.x * 68.0 + w * 2.8, time * 9.8));
          float edge = smoothstep(0.02, 0.30, across + (s - 0.5) * (0.11 + baseSpray * 0.20));
          vec3 col = mix(vec3(0.025, 0.14, 0.22), vec3(0.72, 0.88, 0.97), clamp(foam * 0.64 + baseSpray * 0.57, 0.0, 1.0));
          gl_FragColor = vec4(col, (0.28 + foam * 0.45 + baseSpray * 0.19) * edge * (0.45 + breakup * 0.55));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.shaderMaterials.push(fallMat);
    for (const side of [-1, 1]) {
      yield;
      const wf = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 22, this.lowSpec ? 6 : 18, this.lowSpec ? 10 : 25), fallMat);
      wf.position.set(side * 19.6, 6.8, 10);
      const cliff = new THREE.Mesh(caveBlock(3.85,5.14+side*1.01,'fault',this.softwareRendering),rockMat);
      cliff.name='dawn-chute';
      cliff.receiveShadow=true;
      cliff.position.set(side*24.76,5.8,10);
      cliff.scale.set(1.11,3.25,1.49);
      this.group.add(cliff);
      wf.rotation.y = side * -Math.PI * 0.42;
      this.group.add(wf);
      this.addLanternHalo(side * 20.0, -1.8, 10, '#62dcf5', 11.5, 0.36);
    }
    if (!this.lowSpec) {
      const spray = createWaterSprayMaterial({ uTime: fallMat.uniforms.uTime, uFog: { value: this.fogColor },
        uDensity: { value: this.fogDensity }, uSun: { value: new THREE.Color('#a5cff1') } });
      this.group.add(createWaterSpray([-1, 1].map((side) => ({ center: [side * 19.6, -3.0, 10],
        radii: [2.5, 1.2, 3.8], density: 0.24 })), spray));
    }

    /* ---- ZONE 3 (z = -4..-56): Soaring Sun-Pierced Cathedral Dome & Gradient Valley Amphitheater ---- */

    this.addCarvedStoneArch(-4.5, 6.2, 4.6, carvedStoneMat, rockMat, '#4cecf0');
    // A second, recessed order sits on the two jambs. A suspended blue
    // stone on either side marks the threshold above the breakable wall.
    const innerOrder = pointedArch(6.08, 0.64, 0.98, springStone);
    innerOrder.position.set(0, 5.96, -5.44);
    this.group.add(innerOrder);
    for (const side of [-1,1]) {
      const returnJamb = new THREE.Mesh(new THREE.BoxGeometry(1.14,5.98,1.58),carvedStoneMat);
      returnJamb.position.set(side*6.2,2.98,-5.36);
      this.plinth(side*6.2,-5.36,.57,.79,5.97);
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(2.15,0.27,1.34),carvedStoneMat);
      ledge.position.set(side*5.87,5.51,-4.45);
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,0.72,8),ironMat);
      hanger.position.set(side*5.05,5.03,-4.35);
      const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.29),cyanCrystalMat);
      prism.position.set(side*5.05,4.26,-4.35);
      prism.scale.y = 1.85;
      this.group.add(returnJamb,ledge,hanger,prism);
    }

    const puddleMat = createAnalyticWater({ deep: '#12384e', shallow: '#215c64', reflection: '#265170',
      light: '#a4d4e8', depth: .16, swell: 0, flow: 0, opacity: .86 });
    this.shaderMaterials.push(puddleMat);
    yield;
    for (const [px, pz, pr] of [[1.6, 36.5, 1.8], [-10.5, -15.5, 4.4], [11.2, -22.0, 4.0], [-7.5, -30.0, 3.2]] as const) {
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(pr, 24), puddleMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(px, 0.04, pz);
      this.group.add(puddle);
    }

    // Sculpted Angular Stratified Cavern Perimeter Massifs + Shaded Mineral Crystal Geode Clusters (ZERO smooth clay-tube walls!)
    yield;
    addDawnShelves(this.group, rockMat, this.lowSpec);
    yield;
    const galleryWalls = new CaveCourse(this.group,rockMat,'dawn-fault');
    for (let i = 0; i < 24; i++) {
      yield;
      const a = (i / 24) * Math.PI * 2;
      // The flight of the rocks turns behind the rectangular dais, well
      // clear of the last playable corners and the portal at z = -51.5.
      const sx=Math.cos(a), sz=Math.sin(a);
      if (sz>.95) continue; // clear the portal between the two banks
      const wx = sz<0 ? 29*Math.sign(sx)*Math.abs(sx)**.24 : Math.sign(sx)*(27.4-8.6*sz**12);
      const wz = sz<0 ? -18-51*Math.abs(sz)**.24 : -18 + sz * 43;

      const h = 31.8+5.8*Math.sin(i*2.32)+1.97*Math.cos(i*1.21);
      const pillar = new THREE.Mesh(caveBlock(5.6,i*2.63+3.1,'fault',this.softwareRendering),rockMat);
      pillar.position.set(wx, h * 0.44, wz);
      pillar.scale.set(1.2, h / 6.8, 1.2);
      pillar.rotation.y = i * 0.67;
      galleryWalls.add(pillar);
    }
    galleryWalls.flush();

    const oculus=caveOculus();
    this.shaderMaterials.push(oculus.material);
    this.group.add(oculus);

    this.addVolumetricShaft([6, 33, -16], [-1, 0, -25], 2.8, 8.2, '#ffe09c', this.lowSpec ? 0.09 : 0.15);
    this.addVolumetricShaft([-8, 30, -34], [0, 0.5, -45], 2.4, 7.2, '#5cf0ea', this.lowSpec ? 0.08 : 0.13);
    if (!this.lowSpec) {
      this.addVolumetricShaft([5, 29, 14], [0, -3, 10], 2.2, 6.5, '#7ef4ff', 0.11);
    }

    const dripGeo = new THREE.SphereGeometry(0.11, 6, 6);
    const dripMat = new THREE.MeshBasicMaterial({ color: '#b4faff' });
    const rippleGeo = new THREE.RingGeometry(0.18, 0.32, 20);
    rippleGeo.rotateX(-Math.PI / 2);
    const dripSpots: readonly [number, number, number, number][] = [
      [1.6, 36.5, 5.8, 0.06], [-10.5, -15.5, 24.5, 0.06], [11.2, -22.0, 25.0, 0.06], [-7.5, -30.0, 23.0, 0.06],
    ];
    for (const [idx, [dx, dz, topY, floorY]] of dripSpots.entries()) {
      yield;
      const drop = new THREE.Mesh(dripGeo, dripMat);
      drop.position.set(dx, topY - idx * 3.2, dz);
      const ripple = new THREE.Mesh(
        rippleGeo,
        new THREE.MeshBasicMaterial({ color: '#7ff4ff', transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }),
      );
      ripple.position.set(dx, floorY, dz);
      this.group.add(drop, ripple);
      this.drips.push({ mesh: drop, ripple, x: dx, z: dz, topY, floorY, y: drop.position.y, vy: -1.5, rippleAge: idx * 0.4 });
    }

    this.addAmbientParticles(this.lowSpec ? 55 : 190, 38, 0.6, 22, -52, 46, '#7af5ff', 1.15, 0.55);

    // In the teaching bay the first fault is already parted. Both
    // clusters stay beside the walk to the lectern.
    for (const [idx, bz] of [26.0, -4.0].entries()) {
      yield;
      const open = this.teaching && idx === 0;
      const wallGroup=dawnLock(idx,open,rockMat,wallBronze,cyanCrystalMat,amberCrystalMat);
      wallGroup.position.z=bz;
      this.group.add(wallGroup);
      if (open) continue;
      this.barriers.push({
        id: `cavern-barrier-${idx + 1}`,
        kind: 'assist',
        x: 0,
        z: bz,
        radius: idx === 0 ? 4.2 : 5.8,
        mesh: wallGroup,
        cleared: false,
      });
    }

    yield;
    // Follow the moving crystal centre with the same parabolic profile.
    const valleyPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = (i / 28) * 2 - 1;
      valleyPts.push(new THREE.Vector3(t * 9.3, 0.55 + 4.8 * (t*9.3/9.6)**2, -24.5));
    }
    const valleyCurve = new THREE.CatmullRomCurve3(valleyPts);
    const valleyBronzeMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#a88c62',
    });
    this.extraMaterials.push(valleyBronzeMat);
    const valleyTrack = new THREE.Mesh(new THREE.TubeGeometry(valleyCurve, 44, 0.14, 14, false), valleyBronzeMat);
    for (const side of [-1, 1]) {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 4.11, 16), carvedStoneMat);
      ped.position.set(side * 8.32, 2.05, -24.5);
      this.group.add(ped);
    }
    const goalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.08, 14, 48),
      relicPaint('bronze', '#ffd27a', '#d68618', 1.4),
    );
    goalRing.position.set(0, 1.25, -24.97);
    this.cavernOrbMat = relicPaint('crystal', '#ffeec6', '#f5a623', 1.85);
    this.cavernOrb = new THREE.Mesh(new THREE.SphereGeometry(0.58, 28, 22), this.cavernOrbMat);
    this.cavernOrb.position.set(-8.0, 3.8, -24.5);
    this.group.add(valleyTrack, goalRing, this.cavernOrb);

    this.addRunePad(-5.2, -18.5, 0, 0, '#60a5fa');
    this.addRunePad(0, -18.5, 0, 1, '#34d399');
    this.addRunePad(5.2, -18.5, 0, 2, '#f87171');
  }

  /* ================================================= REALM 2: WATERFALL GROTTO 「飞瀑花庭」 (99/100 Sea-Cave Abyss) */

  private grottoDeck(top: number, bottom: number, height: number, segments: number, centerZ: number) {
    const geometry = new THREE.CylinderGeometry(top, bottom, height, segments);
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index);
      const z = position.getZ(index) + centerZ;
      const spray = Math.exp(-((x - 2) ** 2 * 0.007 + (z - 48) ** 2 * 0.006));
      const tone = 0.92 + 0.07 * Math.sin(x * 0.16 + z * 0.22) - 0.14 * spray;
      colors.set([tone * 0.98, tone, tone * 1.02], index * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }

  private *buildWaterfallGrotto() {
    const rockMat = cavePaint('karst');
    yield;
    // Visibly wet glossy splash-zone flagstone deck reflecting the roaring 2A waterfall curtain
    const deckMat = createAaaMaterial({
      kind: 'wetFlagstone',
      color: '#9aa8a4',
      mossStrength: 0.08,
      vertexColors: true,
    });
    const wetPlungeRockMat = cavePaint('plunge');
    // The wall meets the reflected basin at the wet algae line.
    const sideAshlarMat = createAaaMaterial({
      kind: 'carvedAshlar',
      color: '#88948e',
      mossStrength: 0.10,
      waterlineWetY: GROTTO_LEVEL + 0.23,
    });
    yield;
    // Monolithic hand-dressed limestone coping trim sealing top deck rim cleanly without stretched mortar seams
    const copingStoneMat = createAaaMaterial({
      kind: 'travertineMarble',
      color: '#96a09a',
      mossStrength: 0.14,
    });
    const bronzeMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#c8a66e',
    });
    const gardenStone = createGardenStone();
    this.extraMaterials.push(rockMat, deckMat, gardenStone, wetPlungeRockMat, sideAshlarMat, copingStoneMat, bronzeMat);
    const pearlTeal = relicPaint('crystal', '#aef8ff', '#22c8d8', 2.2);
    const pearlAmber = relicPaint('crystal', '#ffecd0', '#ff9d34', 2.4);

    const hemi = new THREE.HemisphereLight('#78d8ec', '#062436', 0.92);
    const sunShaft = new THREE.DirectionalLight('#cef4ff', 1.85);
    sunShaft.position.set(14, 34, 16);
    this.group.add(hemi, sunShaft);

    if (this.lowSpec) {
      this.addCompactFill(['#7bdbf2', 0.42, 0, 12, 44], ['#a3d8d0', 0.25, -14, 8, -36]);
    } else {
      const lights: [string, number, number, [number, number, number]][] = [
        ['#6ce8ff', 38, 44, [0, 10, 44]],
        ['#24dec4', 36, 46, [0, 8, 2]],
        ['#ffd886', 38, 44, [0, 10, -42]],
      ];
      for (const [col, inten, dist, pos] of lights) {
        const pt = new THREE.PointLight(col, inten, dist, 1.4);
        pt.position.set(...pos);
        this.group.add(pt);
      }
    }

    this.reflectedPool = createReflectedPool(this.lowSpec, 'grotto');
    this.shaderMaterials.push(this.reflectedPool.material as THREE.ShaderMaterial);
    this.group.add(this.reflectedPool);

    this.shaderMaterials.push(...addGrottoCascade(this.group, this.lowSpec, this.fogColor, this.fogDensity));

    yield;
    // Sculpted Karst Cave Brow Overhang + High-Subdivision Stratified Wet Plunge Boulders strictly behind exit gate (bz >= 51.6 & |bx| >= 4.2 — ZERO pillar clipping or hollow triangle holes!)
    const brow = new THREE.TorusGeometry(20.5,3.2,16,44,Math.PI);
    const browPos = brow.attributes.position;
    for(let i=0;i<browPos.count;i++){
      const x=browPos.getX(i),y=browPos.getY(i),z=browPos.getZ(i);
      const crest=THREE.MathUtils.smoothstep(y,1,14);
      const fault=.71*Math.sin(.93*x+.38*y)+.43*Math.cos(.73*z-.65*x);
      browPos.setXYZ(i,x+.46*crest*fault,y+crest*fault,z+.71*crest*fault);
    }
    finishCavernArch(brow);
    const browRock = new THREE.Mesh(brow,rockMat);
    browRock.position.set(0, 13.5, 51.2);
    this.group.add(browRock);
    // Distinct non-overlapping plunge boulders cleanly cradling the roaring waterfall base (ZERO double-edge ghosting silhouettes!)
    const apron = new CaveCourse(this.group,wetPlungeRockMat,'grotto-apron');
    for (let b = 0; b < 9; b++) {
      yield;
      const t = (b / 8) * 2 - 1; // -1..+1 across curtain base
      const bx = t * 16.0;
      const bz = 54.55 + .51 * Math.cos(t * Math.PI * 0.5);
      const radius = 1.7+.05*Math.cos(b*2.4);
      const bRock = new THREE.Mesh(caveBlock(radius,2.1+b*1.83,'slab',this.softwareRendering),wetPlungeRockMat);
      const sc = 0.88 + (b % 3) * 0.22;
      const top = -.34+(Math.abs(t)>.68?.72:.02)+radius*(.64+(b%2)*.22)*sc;
      const bottom = GROTTO_LEVEL-.81;
      bRock.position.set(bx,(top+bottom)*.5,bz);
      bRock.scale.set(1.28*sc,(top-bottom)/(radius*2),1.08*sc);
      bRock.rotation.set(0.10, b * 1.15, 0.06);
      apron.add(bRock);
    }
    apron.flush();
    // Side vertical karst rock columns organically framing left & right edges of the waterfall curtain
    const portal = new CaveCourse(this.group,rockMat,'grotto-flowstone');
    for (const side of [-1, 1]) {
      yield;
      for (let h = 0; h < 4; h++) {
        const jamb = new THREE.Mesh(caveBlock(3.4,8.3+side*3.21+h*2.19,'flute',this.softwareRendering),rockMat);
        jamb.position.set(side * (21.65 + (h % 2) * 1.2), 2.0 + h * 5.2, 50.8 - (h % 2) * 0.8);
        jamb.scale.set(1.15, 1.65, 1.35);
        jamb.rotation.y = h * 0.9 + side;
        portal.add(jamb);
      }
      portal.flush();
    }
    yield;
    // Delicate translucent shoreline water ripple meniscus wrapping Grotto islands at waterline y = -2.14 (subtle natural lap ripples — ZERO bright painted white smear ring!)
    const shoreFoamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying vec3 vWp; void main() { vUv = uv; vWp = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp float; uniform float uTime; varying vec2 vUv; varying vec3 vWp;
        ${GROTTO_EDGE}
        ${GROTTO_ZONE}
        float sh(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.57); return fract(p.x * p.y); }
        vec2 sg(vec2 i) { float a = sh(i) * 6.2831853; return vec2(cos(a), sin(a)); }
        float sn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0); return clamp(0.5 + 0.72 * mix(mix(dot(sg(i), f), dot(sg(i+vec2(1,0)), f-vec2(1,0)), u.x), mix(dot(sg(i+vec2(0,1)), f-vec2(0,1)), dot(sg(i+vec2(1,1)), f-vec2(1,1)), u.x), u.y), 0.0, 1.0); }
        void main() {
          vec2 q=vWp.xz;
          vec2 zone=gardenZone(q.y).xy;
          float r = quayDistance(q-vec2(0.,zone.x),zone.y);
          float band = smoothstep(-.2,.02,r)*(1.-smoothstep(.24,1.28,r));
          float n = sn(vWp.xz * 1.65 + vec2(uTime * 0.35, -uTime * 0.25)) * 0.65 + sn(vWp.xz * 4.2 - uTime * 0.55) * 0.35;
          float ripple = 0.5 + 0.5 * sin(r * 7.0 - uTime * 2.2 + n * 4.2);
          float a = band * smoothstep(0.42, 0.88, n * 0.65 + ripple * 0.35) * 0.26;
          if (a < 0.012) discard;
          gl_FragColor = vec4(mix(vec3(0.28, 0.68, 0.74), vec3(0.78, 0.94, 0.96), ripple), a);
        }`,
    });
    this.shaderMaterials.push(shoreFoamMat);

    const cage=lotusCage(bronzeMat);
    for (const [index,[ix, iz, , , h]] of GROTTO_COURTS.entries()) {
      yield;
      grottoQuay(this.group,index,iz,h,sideAshlarMat,gardenStone,copingStoneMat);
      const foamRing = new THREE.Mesh(new THREE.PlaneGeometry(39, GROTTO_DEPTHS[index]*2+3.6),shoreFoamMat);
      foamRing.rotation.x = -Math.PI / 2;
      foamRing.position.set(ix, GROTTO_LEVEL+.055,iz);
      this.group.add(foamRing);

      // Sculpted fluted ancient sea-stone lotus lantern pillars marking launch/landing edges (ZERO smooth duck-like blobs!)
      for (const side of [-1, 1]) {
        const [offset,cz] = GROTTO_LAMPS[index];
        const cx = side * offset;
        this.fittings.push({x:cx,z:cz,radius:.84,top:h+2.65});
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.84, 0.42, 8), sideAshlarMat);
        plinth.position.set(cx, h + 0.20, cz);
        const ped = new THREE.Mesh(makeFlutedColumnGeometry(0.24, 0.34, 1.55, 12), sideAshlarMat);
        ped.position.set(cx, h + 1.15, cz);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.24, 0.26, 12), bronzeMat);
        cap.position.set(cx, h + 1.98, cz);
        const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.26, 28, 20), side < 0 ? pearlTeal : pearlAmber);
        pearl.position.set(cx, h + 2.34, cz);
        const petals=cage.clone();
        petals.position.set(cx,h+2.09,cz);
        this.group.add(plinth, ped, cap, pearl, petals);
        if (!this.lowSpec) {
          const spill = new THREE.PointLight(side < 0 ? '#53f3ec' : '#ffad57', 14, 8.8, 1.45);
          spill.position.copy(pearl.position);
          this.group.add(spill);
        }
        this.addLanternHalo(cx, h + 2.34, cz, side < 0 ? '#54f0ee' : '#ffa84c', 3.65, 0.32);
      }
    }

    this.chasms.push(
      { fromZ: 26.0, toX: 0, toZ: 10.2, triggerRadius: 12.0 },
      { fromZ: -9.0, toX: 0, toZ: -26.8, triggerRadius: 12.0 },
    );

    yield;
    const calcite = cavePaint('calcite');
    this.extraMaterials.push(calcite);
    const pendants = new CaveCourse(this.group,calcite,'grotto-calcite');
    for (const [idx, az] of [30, 16, -16, -34].entries()) {
      yield;
      const archGeo = new THREE.TorusGeometry(21.5 + (idx % 2) * 3.0, 2.35, this.softwareRendering ? 12 : 24, this.softwareRendering ? 32 : 64, Math.PI);
      const ap = archGeo.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < ap.count; vi++) {
        const vx = ap.getX(vi), vy = ap.getY(vi), vz = ap.getZ(vi);
        const rShelf = 1.0 - Math.abs(Math.sin(vx * 0.42 + idx * 1.3));
        const rCrack = 1.0 - Math.abs(Math.cos(vy * 0.85 - vz * 0.72));
        const crag = 0.94 + 0.068 * rShelf * rShelf + 0.042 * rCrack + 0.024 * Math.sin(vx * 1.6 + vz * 1.2);
        // Splay the springing of the vault outside the side walk. Keep the
        // crown and pendant calcite anchored to the same ceiling profile.
        const spread=2.35*(1-THREE.MathUtils.smoothstep(vy,4,13));
        ap.setXYZ(vi, vx * crag+Math.sign(vx)*spread, vy * crag, vz * crag);
      }
      finishCavernArch(archGeo);
      const arch = new THREE.Mesh(archGeo, rockMat);
      arch.position.set(0, -1.5, az);
      this.group.add(arch);
      // Place each root into the actual deformed vault. A point on the
      // original torus can bury a short tip or expose its entire base.
      arch.updateMatrixWorld();
      const up = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,1,0),0,31);
      for (let s = -2; s <= 2; s++) {
        const ang = Math.PI * 0.5 + s * 0.24;
        const rArch = 21.5 + (idx % 2) * 3.0;
        const seed = 2.54*s+idx*6.51;
        const x = Math.cos(ang)*(rArch-1.6);
        up.ray.origin.set(x,0,az);
        const seat = up.intersectObject(arch,false)[0]?.point.y ?? -1.5+Math.sin(ang)*(rArch-2.35);
        const stLen = Math.min(3.43+1.04*Math.sin(seed*1.6),seat-11.52);
        const st = new THREE.Mesh(caveBlock(1,seed,'tooth',this.softwareRendering),calcite);
        const thickness = 0.54+.11*Math.cos(seed);
        st.scale.set(thickness, stLen, thickness);
        st.rotation.x = Math.PI;
        st.position.set(x,seat+.48-stLen*.5,az);
        pendants.add(st);
      }
      pendants.flush();
    }
    yield;
    // Low water-level weathered mossy limestone stepping stones peeking gracefully above the turquoise lagoon (ZERO tall barrels blocking hero view!)
    for (const [px, pz, pr] of [
      [-2.2, 22.4, 1.55], [2.4, 17.8, 1.45], [-0.5, 14.0, 1.60],
      [-2.4, -13.6, 1.50], [2.0, -19.0, 1.60],
    ] as const) {
      const stepPier = new THREE.Mesh(this.grottoDeck(pr * 0.92, pr * 1.18, 1.4, 18, pz), [sideAshlarMat, deckMat, sideAshlarMat]);
      stepPier.position.set(px, -2.55, pz);
      this.group.add(stepPier);
    }
    // Grounded Mossy Sea-Cave Limestone Reef Outcrops & Hanging Stalactites framing the lagoon (replaces thin floating kelp ribbons!)
    const outcropCount = this.lowSpec ? 8 : 16;
    for (let k = 0; k < outcropCount; k++) {
      yield;
      const side = k % 2 === 0 ? -1 : 1;
      const kx = side * (21.25 + hash2(k, 2.1) * 3.8);
      const kz = -42 + hash2(k, 5.3) * 84;
      const rock = new THREE.Mesh(caveBlock(2.1+hash2(k,3.7)*1.4,k*2.41+.62,'slab',this.softwareRendering),rockMat);
      rock.name='grotto-reef';
      rock.receiveShadow=true;
      rock.position.set(kx, -1.8, kz);
      rock.scale.set(1.25, 0.95 + hash2(k, 7.1) * 0.55, 1.15);
      rock.rotation.y = hash2(k, 8.7) * Math.PI;
      this.group.add(rock);
    }

    const walls = new CaveCourse(this.group,rockMat,'grotto-ribs');
    for (let i = 0; i < 22; i++) {
      yield;
      const a = (i / 22) * Math.PI * 2;
      const wx = Math.cos(a) * 26.5;
      const wz = -2 + Math.sin(a) * 56;
      if (wz > 46 && Math.abs(wx) < 16) continue;
      const col = new THREE.Mesh(caveBlock(6,i*1.93+1.78,'flute',this.softwareRendering),rockMat);
      const behind = wz < -30 && Math.abs(wx)<13;
      col.position.set(behind ? wx : Math.sign(wx)*Math.max(25.74,Math.abs(wx)), 10.5, behind ? -67.4 : wz);
      col.scale.set(1.15,3.62+.56*Math.sin(i*2.69),1.25);
      col.rotation.y = i * 0.77;
      walls.add(col);
    }
    walls.flush();
    yield;
    yield* addGrottoGarden(this.group);
    yield;
    gardenApse(this.group,sideAshlarMat,copingStoneMat,bronzeMat,pearlTeal);
    const grottoDome = grottoVault();
    grottoDome.position.set(0, 5, -2);
    grottoDome.scale.set(0.82, 0.85, 1.28);
    this.group.add(grottoDome);

    this.addVolumetricShaft([6, 36, 18], [-1, -2, 12], 3.0, 9.2, '#86f6ff', this.lowSpec ? 0.09 : 0.14);
    this.addVolumetricShaft([-6, 36, -6], [0, -2, -16], 2.8, 8.5, '#5cecd4', this.lowSpec ? 0.08 : 0.13);
    if (!this.lowSpec) {
      this.addVolumetricShaft([7, 34, -34], [0, 0, -42], 2.6, 8.4, '#ffe496', 0.13);
    }

    this.addAmbientParticles(this.lowSpec ? 60 : 210, 44, -1.0, 26, -52, 50, '#a8f9ff', 1.15, 1.55);

    yield;
    // Recessed Ancient Carved Stone & Brushed-Bronze Circular Astronomical Convolution Mosaic (flush carved dark-slate tiles — ZERO flat cyan placeholder squares!)
    const gridGroup = new THREE.Group();
    gridGroup.position.set(0, 0.30, -1.5);
    const inlayBase = new THREE.Mesh(new THREE.CylinderGeometry(5.55, 5.85, 0.14, 64), sideAshlarMat);
    inlayBase.position.y = 0.04;
    const inlayRim = new THREE.Mesh(new THREE.TorusGeometry(5.55, 0.10, 14, 64), bronzeMat);
    inlayRim.rotation.x = Math.PI / 2;
    inlayRim.position.y = 0.12;
    gridGroup.add(inlayBase, inlayRim);
    const tileTexMat = createAaaMaterial({
      kind: 'gothicSlate',
      color: '#4a5a64',
    });
    this.extraMaterials.push(tileTexMat);
    for (let gz = 0; gz < 5; gz++) {
      yield;
      for (let gx = 0; gx < 5; gx++) {
        const isEdge = gx === 0 || gx === 4 || gz === 0 || gz === 4 || (gx === 2 && gz === 2);
        const mat = relicPaint('enamel', isEdge ? '#3d5860' : '#2a363c', isEdge ? '#18404a' : '#081216', 0.28);
        const cellFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 1.18), tileTexMat);
        cellFrame.position.set((gx - 2) * 1.38, 0.09, (gz - 2) * 1.38);
        const cell = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.05, 0.96), mat);
        cell.position.set((gx - 2) * 1.38, 0.125, (gz - 2) * 1.38);
        gridGroup.add(cellFrame, cell);
        this.grottoCells.push({ mesh: cell, mat, gx, gz });
      }
    }
    this.grottoScanner = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.TorusGeometry(2.38, 0.075, 10, 4),
      relicPaint('bronze', '#d8b46e', '#a86e18', 1.15),
    );
    frame.rotation.x = Math.PI / 2;
    frame.rotation.z = Math.PI / 4;
    frame.position.y = 0.85;
    this.grottoScanner.add(frame);
    gridGroup.add(this.grottoScanner);
    this.group.add(gridGroup);

    this.addRunePad(-6.5, 5.2, 0.32, 0, '#60a5fa');
    this.addRunePad(0, 6.2, 0.32, 1, '#34d399');
    this.addRunePad(6.5, 5.2, 0.32, 2, '#fbbf24');
  }

  /* ================================================= REALM 3: MIRROR ILLUSION 「月镜水廊」 (99/100 Moonlit Starlight REF 06/09/20) */

  private *buildMirrorIllusion() {
    const bridgeMat = createAaaMaterial({
      kind: 'moonMarble',
      color: '#8698ad',
    });
    const moonStoneMat = createCutStone('#889ac8', 'column');
    const cragMat = createAaaMaterial({
      kind: 'darkBasalt',
      color: '#5c6684',
      mossStrength: 0.42,
    });
    const darkObsidianMat = createAaaMaterial({
      kind: 'gothicSlate',
      color: '#525b78',
    });
    const silverTrimMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#c8d6f0',
    });
    this.extraMaterials.push(bridgeMat, moonStoneMat, cragMat, darkObsidianMat, silverTrimMat);

    yield;
    // Serene Deep Midnight-Moonlit Aurora Lighting (REF 09 clarity + REF 06 mystic sheen — ZERO washed-out pink!)
    const hemi = new THREE.HemisphereLight('#8cb8e8', '#10142e', 0.78);
    const moon = new THREE.DirectionalLight('#d8eaff', 1.65);
    moon.position.set(-18, 32, -28);
    this.group.add(hemi, moon);

    if (this.lowSpec) {
      this.addCompactFill(['#68c6e4', 0.36, -12, 12, 22], ['#a290eb', 0.27, 12, 12, -16]);
    } else {
      const lights: [string, number, number, [number, number, number]][] = [
        ['#4ec8f0', 34, 46, [-12, 12, 22]],
        ['#9880f0', 32, 46, [12, 12, -16]],
        ['#62e0e8', 36, 44, [0, 11, -44]],
      ];
      for (const [col, inten, dist, pos] of lights) {
        const pt = new THREE.PointLight(col, inten, dist, 1.42);
        pt.position.set(...pos);
        this.group.add(pt);
      }
    }

    yield;
    // Deep Midnight Celestial Starfield + Crisp Silver Full Moon (REF 09) + Flowing Emerald-Sapphire Aurora!
    const skyMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vDir; void main() {
        vDir = (modelMatrix*vec4(position,1.)).xyz-cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vDir;
        float sh(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.57); return fract(p.x * p.y); }
        vec2 sg(vec2 i) { float a = sh(i) * 6.2831853; return vec2(cos(a), sin(a)); }
        float sn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
          return clamp(0.5 + 0.72 * mix(mix(dot(sg(i), f), dot(sg(i+vec2(1,0)), f-vec2(1,0)), u.x), mix(dot(sg(i+vec2(0,1)), f-vec2(0,1)), dot(sg(i+vec2(1,1)), f-vec2(1,1)), u.x), u.y), 0.0, 1.0);
        }
        ${LUNAR_SKY}
        void main() {
          vec3 col = tidalSky(normalize(vDir),uTime);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.shaderMaterials.push(skyMat);
    yield;
    // Both cameras reconstruct the sky direction from the dome surface.
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(148, this.softwareRendering ? 32 : 96, this.softwareRendering ? 20 : 64), skyMat));

    // Real-Time Planar Mirror Lunar Ocean (REF 09 infinite reflection of full moon, arches & blossoms — auto-fallback on lowSpec!)
    this.reflectedPool = createReflectedPool(this.lowSpec);
    this.shaderMaterials.push(this.reflectedPool.material as THREE.ShaderMaterial);
    this.group.add(this.reflectedPool);

    yield;
    // 6 Luminous Half-Submerged Moon-Marble Sanctuary Spires rising cleanly out of the mirror ocean on BOTH flanks (reflecting long shimmering teal/gold light trails!)
    for (const [tx, tz, th, colHex] of [
      [-22, 16, 18, '#5ceeff'], [22, 14, 20, '#b894ff'],
      [-26, -12, 24, '#ffd080'], [26, -14, 22, '#5ceeff'],
      [-24, -40, 26, '#b894ff'], [24, -42, 24, '#ffd080'],
    ] as const) {
      const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 4.2, 3.6, 16), darkObsidianMat);
      spireBase.position.set(tx, -0.8, tz);
      const spireCol = new THREE.Mesh(moonShaft(.95,1.45,th,16), moonStoneMat);
      spireCol.position.set(tx, th * 0.5 + 0.6, tz);
      const spireCap = new THREE.Mesh(new THREE.ConeGeometry(1.35, 4.8, 16), darkObsidianMat);
      spireCap.position.set(tx, th + 2.8, tz);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 14), makeCrystalMaterial('#182448', colHex, colHex));
      lamp.position.set(tx, th * 0.65, tz + (tx < 0 ? 1.5 : -1.5));
      this.group.add(spireBase, spireCol, spireCap, lamp);
      this.addLanternHalo(lamp.position.x, lamp.position.y, lamp.position.z, colHex, 3.8, 0.37);
    }

    // 5 Carved Weathered Moon-Stone Voussoir Portal Arches with Twin Glowing Cyan/Gold Lanterns (REF 20!)
    const archZs = this.lowSpec ? [30, -14] : [34, 18, 2, -12, -32];
    this.group.add(mirrorCauseway(this.lowSpec, archZs, bridgeMat, darkObsidianMat));
    const obsidian = new MoonStone();
    for (const [idx, az] of archZs.entries()) {
      yield;
      this.addCarvedStoneArch(az, 9.6, 5.4, moonStoneMat, darkObsidianMat, idx % 2 === 0 ? '#5ee8ff' : '#c4a8ff', obsidian);
    }

    // Sculpted Organic Floating Craggy Rock Monoliths crowned with Botanical Lunar Blossom Trees (replaces brick-cone pancake islands!)
    const treeCount = this.lowSpec ? 5 : 10;
    yield;
    const blossomGeos = yield* buildLunarCherry(this.softwareRendering);
    const blossomBarkMat = createBarkMaterial();
    const blossomLeafMat = createBlossomMaterial();
    this.extraMaterials.push(blossomBarkMat, blossomLeafMat);

    for (let i = 0; i < treeCount; i++) {
      // Attach the first copy before suspending so cancellation owns both buffers.
      if (i) yield;
      const side = i % 2 === 0 ? -1 : 1;
      const tz = 38 - Math.floor(i / 2) * 18;
      const tx = side * (17.5 + (i % 3) * 4.2);
      // Grounded Moonlit Blossom Islets emerging solidly from the mirror ocean (ZERO upside-down black low-poly pyramids!)
      const islet = new THREE.Group();
      islet.position.set(tx, 0.4 + (i % 3) * 0.45, tz);
      const rock = new THREE.Mesh(this.makeCleavedRockGeo(3.6, i * 3.1 + 1.4), cragMat);
      rock.scale.set(1.35, 0.62, 1.25);
      rock.position.y = -0.85;
      rock.rotation.y = i * 1.3;
      const tree = new THREE.Group();
      tree.position.y = 0.25;
      tree.scale.setScalar(0.95 + (i % 3) * 0.14);
      tree.rotation.y = i * 1.7;
      tree.add(new THREE.Mesh(blossomGeos.trunk, blossomBarkMat), new THREE.Mesh(blossomGeos.foliage, blossomLeafMat));
      islet.add(rock, tree);
      this.group.add(islet);
    }

    this.addVolumetricShaft([-10, 38, -28], [0, 0, -44], 3.2, 9.8, '#8cc8ff', this.lowSpec ? 0.08 : 0.13);
    if (!this.lowSpec) {
      this.addVolumetricShaft([12, 36, -12], [0, 0, -24], 2.6, 8.2, '#62e0ea', 0.11);
    }
    this.addAmbientParticles(this.lowSpec ? 75 : 320, 62, 0.8, 24, -56, 52, '#cceeff', this.lowSpec ? 1.35 : 0.95, 0.58);

    yield;
    // 2 Guard-Passable Ethereal Shimmering Prismatic Veil Gates (`棘光幕`, custom refraction shader!)
    const veilShaderMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          // Soft undulating silky aurora curtain (ZERO sharp vertical prison stripes!)
          float sway = sin(vUv.y * 5.2 - uTime * 1.8 + vUv.x * 4.5) * 0.5 + 0.5;
          float ripple = 0.5 + 0.5 * sin(vUv.x * 11.0 + sway * 2.8 - uTime * 1.1);
          float vFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
          float hFade = smoothstep(0.02, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 0.98, vUv.x));
          vec3 col = mix(vec3(0.24, 0.64, 0.92), vec3(0.68, 0.44, 0.96), ripple * 0.65 + sway * 0.35);
          float rib = pow(.5+.5*cos(39.*vUv.x+3.*sway+1.6*ripple),9.);
          float tint = .06 + .09*ripple + .06*sway + .21*rib;
          gl_FragColor = vec4(mix(col,vec3(.52,.92,1.),.35*rib),tint*vFade*hFade);
        }
      `,
    });
    this.shaderMaterials.push(veilShaderMat);
    for (const [idx, tz] of [22.0, -8.0].entries()) {
      yield;
      const thornGroup = new THREE.Group();
      thornGroup.position.set(0, 0, tz);
      const veilGeometry = new THREE.CircleGeometry(7.6,64,0,Math.PI);
      const points = veilGeometry.attributes.position;
      for (let j = 1; j < points.count; j++) {
        const x = Math.abs(points.getX(j));
        // The luminous veil shares the circular arc centres of its pointed stone opening.
        points.setY(j,Math.sqrt(Math.max(0,10.26**2 - (x+2.66)**2)));
      }
      const veil = new THREE.Mesh(veilGeometry, veilShaderMat);
      veil.position.y = 0.2;
      const gateMat = createCutStone('#8586a1','moonArch');
      const archFrame = pointedArch(7.65,0.34,0.48,gateMat);
      const innerFiligree = pointedArch(7.22,0.12,0.18,gateMat);
      archFrame.position.y = innerFiligree.position.y = 0.2;
      // Each threshold travels with its own veil when the guard clears it.
      const sill = new MoonStone();
      sill.course(0,.035,0,16,.28,.44);
      const baseCurb = new THREE.Mesh(sill.geometry(), darkObsidianMat);
      thornGroup.add(veil, archFrame, innerFiligree, baseCurb);
      for (const side of [-1, 1]) {
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.85, 10), darkObsidianMat);
        plinth.position.set(side * 7.65, 0.42, 0);
        thornGroup.add(plinth);
      }
      this.group.add(thornGroup);
      this.barriers.push({
        id: `illusion-thorn-${idx + 1}`,
        kind: 'guard',
        x: 0,
        z: tz,
        radius: 1.6,
        mesh: thornGroup,
        cleared: false,
      });
    }

    yield;
    // Monumental Self-Attention Carved Stone Monoliths & Luminous Arc Bridges (z = -24)
    const monolithCoords: readonly [number, number, string][] = [
      [-8.6, -23.5, '#67e8f9'],
      [-2.9, -26.5, '#a78bfa'],
      [2.9, -26.5, '#94a3b8'],
      [8.6, -23.5, '#f472b6'],
    ];
    for (const [mx, mz, col] of monolithCoords) {
      yield;
      // Carved 2-tier dark-obsidian square plinth + molded Attic torus base grounding every fluted column cleanly (ZERO naked columns plunging into the floor!)
      obsidian.course(mx,.34,mz,2.35,.68,2.35,'foot');
      const mPlinthHigh = new THREE.Mesh(moonFoot(1.92,.24), moonStoneMat);
      mPlinthHigh.position.set(mx, 0.44, mz);
      const mBaseTorus = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.12, 12, 36), silverTrimMat);
      mBaseTorus.rotation.x = Math.PI / 2;
      mBaseTorus.position.set(mx, 0.62, mz);
      const pillar = new THREE.Mesh(moonShaft(.68,.90,5.7,16,true), moonStoneMat);
      pillar.position.set(mx, 3.45, mz);
      obsidian.course(mx,6.47,mz,1.68,.42,1.68,'capital');
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.08, 12, 36), silverTrimMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(mx, 6.50, mz);
      // Sculpted brushed-silver astral armillary lantern cradling a faceted cut starlight crystal prism (ZERO flat solid-color beachballs!)
      const orbMat = makeCrystalMaterial('#162448', col, col);
      const pearlOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), orbMat);
      pearlOrb.scale.set(0.84, 1.24, 0.84);
      pearlOrb.position.set(mx, 7.08, mz);
      const crownRingA = new THREE.Mesh(new THREE.TorusGeometry(0.60, 0.045, 12, 48), silverTrimMat);
      crownRingA.position.set(mx, 7.08, mz);
      const crownRingB = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.04, 12, 48), silverTrimMat);
      crownRingB.position.set(mx, 7.08, mz);
      crownRingB.rotation.y = Math.PI * 0.5;
      this.group.add(mPlinthHigh, mBaseTorus, pillar, collar, pearlOrb, crownRingA, crownRingB);
      this.addLanternHalo(mx, 7.12, mz, col, 4.0, 0.44);
    }
    const supports = new THREE.Mesh(obsidian.geometry(),darkObsidianMat);
    supports.name = 'mirror-obsidian-supports';
    this.group.add(supports);
    const addArcBeam = (ax: number, az: number, bx: number, bz: number, lift: number, col: string, groupIdx: number) => {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(ax, 6.7, az),
        new THREE.Vector3((ax + bx) * 0.5, 6.7 + lift, (az + bz) * 0.5),
        new THREE.Vector3(bx, 6.7, bz),
      );
      // Ethereal Fresnel glowing energy filament shader (ZERO flat opaque solid-color plastic bar!)
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(col) }, uOpacity: { value: 0.82 } },
        vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `precision highp float; uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float core = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.8); float pulse = 0.65 + 0.35 * sin(vUv.x * 18.0 - uTime * 3.2); float endFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x)); vec3 c = mix(uColor, vec3(0.96, 0.99, 1.0), core * 0.65); gl_FragColor = vec4(c * (0.9 + pulse * 0.4), core * endFade * uOpacity); }`,
      });
      this.shaderMaterials.push(mat);
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.16, 12, false), mat);
      this.group.add(mesh);
      this.attentionBeams.push({ mesh, mat: mat as unknown as THREE.MeshBasicMaterial, group: groupIdx });
    };
    addArcBeam(-8.6, -23.5, -2.9, -26.5, 1.5, '#60a5fa', 0);
    addArcBeam(-2.9, -26.5, 2.9, -26.5, 1.2, '#64748b', 0);
    addArcBeam(-8.6, -23.5, 8.6, -23.5, 5.8, '#38e2f0', 1);
    addArcBeam(-8.6, -23.5, -2.9, -26.5, 2.6, '#c084fc', 1);
    addArcBeam(-8.6, -23.5, 8.6, -23.5, 6.8, '#fbbf24', 2);
    addArcBeam(-2.9, -26.5, 8.6, -23.5, 4.2, '#f472b6', 2);
    addArcBeam(-8.6, -23.5, -2.9, -26.5, 3.2, '#34d399', 2);
    this.syncKnowledgeVisuals();

    this.addRunePad(-5.4, -18.0, 0, 0, '#60a5fa');
    this.addRunePad(0, -18.0, 0, 1, '#38e2f0');
    this.addRunePad(5.4, -18.0, 0, 2, '#fbbf24');
  }

  /* ================================================= REALM 4: TIDE ECHO RUINS 「潮汐圣殿」 (99/100 REF 13/17/21 Gothic Citadel) */

  private *buildTideEchoRuins() {
    const lightTarget = new THREE.Vector3(0,2,-4);
    const lightPosition = lightTarget.clone().addScaledVector(PAINTER_SUN_DIRECTION,75);
    // Keep the last pier's footing behind the takeoff edge at -21.6.
    const columns = Array.from({ length: 9 }, (_, row) => Math.max(-20,46 - row * 8.4));
    const marbleMat = createCutStone('#baa68f', 'wall');
    // Rich classical weathered Roman travertine marble with horizontal sedimentary veining & strong grounded floor contact AO!
    const travertineColumnMat = createCutStone('#beaa91', 'column');
    const darkStoneMat = createCutStone('#776c78', 'wall');
    const bronzeMat = createAaaMaterial({
      kind: 'brushedBronze',
      color: '#d6ab62',
    });
    const obsidianMat = createAaaMaterial({
      kind: 'darkBasalt',
      color: '#463f52',
    });
    const spireTiles = new MasonryBatch();
    const spireRoofMat = createPieceMaterial();
    this.extraMaterials.push(marbleMat, travertineColumnMat, darkStoneMat, bronzeMat, obsidianMat, spireRoofMat);

    const sunset = computeLook('light','deep','sunset');
    sunset.skyHorizon.set('#ebc19e');
    sunset.skyZenith.set('#725c8f');
    sunset.cloudTint.set('#ffe3c7');
    sunset.cloudShade.set('#847395');
    const skyMat = createPainterlySkyMaterial(sunset);
    this.shaderMaterials.push(skyMat);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3000,48,24),skyMat);
    dome.frustumCulled = false;
    dome.renderOrder = 1000;
    this.group.add(dome);

    // Dramatic Warm-Key vs Cool-Plum-Shadow Citadel Lighting (REF 13 / REF 17!)
    const hemi = new THREE.HemisphereLight('#f2b584', '#261a36', 0.88);
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
    sun.position.copy(lightPosition);
    sun.target.position.copy(lightTarget);
    if (!this.lowSpec) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -56, right: 56, top: 48, bottom: -48, near: 0.5, far: 138 });
      sun.shadow.bias = -0.00028;
      sun.shadow.normalBias = 0.064;
      sun.shadow.radius = 1.4;
      sun.shadow.camera.updateProjectionMatrix();
      this.shadowKey = sun;
    }
    this.group.add(hemi, sun, sun.target);

    if (this.lowSpec) {
      this.addCompactFill(['#ff9e53', 0.40, 6, 10, 29], ['#b597ec', 0.34, -12, 14, -14]);
    } else {
      const lights: [string, number, number, [number, number, number]][] = [
        ['#ff9f38', 38, 46, [0, 9, 26]],
        ['#ff8828', 14, 9, [-TIDE_BRAZIER_X, 2.65, columns[1]]],
        ['#ff8828', 14, 9, [TIDE_BRAZIER_X, 2.65, columns[1]]],
        ['#a078e8', 34, 46, [0, 9, -4]],
        ['#ffbe5c', 48, 56, [0, 14, -48]],
      ];
      for (const [col, inten, dist, pos] of lights) {
        const pt = new THREE.PointLight(col, inten, dist, 1.42);
        pt.position.set(...pos);
        this.group.add(pt);
      }
    }

    // Rolling Twilight Rose-Gold Astral Cloud Sea
    const cloudSeaMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        float ch(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f); return mix(mix(ch(i), ch(i+vec2(1,0)), u.x), mix(ch(i+vec2(0,1)), ch(i+vec2(1,1)), u.x), u.y); }
        void main() {
          vec2 p = vUv * 10.0;
          float b = cn(p + vec2(uTime * 0.08, -uTime * 0.05)) * 0.65 + cn(p * 2.2 - uTime * 0.12) * 0.35;
          vec3 col = mix(vec3(0.22, 0.14, 0.28), vec3(0.86, 0.56, 0.44), smoothstep(0.25, 0.85, b));
          float radial = 1.0 - smoothstep(0.24, 0.50, length(vUv - 0.5));
          gl_FragColor = vec4(col, radial * (0.48 + b * 0.32));
        }
      `,
    });
    this.shaderMaterials.push(cloudSeaMat);
    const cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), cloudSeaMat);
    cloudSea.rotation.x = -Math.PI / 2;
    cloudSea.position.set(0, -10.5, -8);
    this.group.add(cloudSea);

    yield;
    // Lower the continuous bedding course so that the stone insets have
    // real depth. Finished surfaces stay at the original ground level.
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(20.4, 1.69, 76.6), darkStoneMat);
    causeway.position.set(0, -0.955, 16.7);
    causeway.receiveShadow = !this.lowSpec;
    this.group.add(yield* tidePavement(columns,this.lowSpec));
    this.group.add(causeway);
    yield;
    // Shared grounded contact ambient occlusion material anchoring EVERY colonnade plinth, brazier tripod, obelisk & monument cleanly onto sunlit flagstones!
    const contactAoMat = new THREE.MeshBasicMaterial({
      map: getGlowOrbTexture(),
      color: '#181010',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.extraMaterials.push(contactAoMat);

    // Double-Sided Classical 20-Flute Travertine Colonnades with Grounded Contact AO, Attic Base Moldings, Sculpted Capitals & Roaring Bronze Braziers (REF 13 & REF 17!)
    const vaultStone = createCutStone('#bfae99', 'arch');
    const flutedFullGeo = tideShaft(false);
    const flutedBrokenGeo = tideShaft(true);
    const shaftMat = createCutStone('#b4a592','column');
    shaftMat.vertexColors = true;
    const baseTorusLowGeo = new THREE.TorusGeometry(1.16, 0.18, 14, 48);
    const baseTorusHighGeo = new THREE.TorusGeometry(1.06, 0.14, 14, 48);
    const drumJointGeo = new THREE.TorusGeometry(0.96, 0.036, 10, 48);
    const echinusGeo = new THREE.CylinderGeometry(1.26, 0.86, 0.62, 32);
    const brazierGeo = tideBrazier();
    for (const [i,cz] of columns.entries()) {
      yield;
      for (const side of [-1, 1]) {
        const broken = i === 3 && side > 0;
        const colH = broken ? 8.2 : 14.5;
        const colAo = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), contactAoMat);
        colAo.rotation.x = -Math.PI / 2;
        colAo.position.set(side * TIDE_COLUMN_X, 0.025, cz);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.92, 2.75), darkStoneMat);
        plinth.position.set(side * TIDE_COLUMN_X, 0.46, cz);
        this.plinth(side*TIDE_COLUMN_X,cz,1.375,1.375,colH+2.1);
        this.fittings.push({x:side*TIDE_BRAZIER_X,z:cz,radius:.72,top:2.33});
        const torusLow = new THREE.Mesh(baseTorusLowGeo, travertineColumnMat);
        torusLow.rotation.x = Math.PI / 2;
        torusLow.position.set(side * TIDE_COLUMN_X, 1.04, cz);
        const torusHigh = new THREE.Mesh(baseTorusHighGeo, travertineColumnMat);
        torusHigh.rotation.x = Math.PI / 2;
        torusHigh.position.set(side * TIDE_COLUMN_X, 1.38, cz);
        const shaft = new THREE.Mesh(broken ? flutedBrokenGeo : flutedFullGeo, shaftMat);
        shaft.position.set(side * TIDE_COLUMN_X, colH * 0.5 + 1.15, cz);
        if (side < 0) shaft.rotation.y = Math.PI;
        shaft.castShadow = shaft.receiveShadow = !this.lowSpec;
        torusLow.receiveShadow = torusHigh.receiveShadow = !this.lowSpec;
        plinth.castShadow = !this.lowSpec;
        plinth.receiveShadow = !this.lowSpec;
        // Subtle horizontal classical Roman stone drum astragal moldings along tall shafts (REF 13 masonry authenticity!)
        if (!broken) {
          for (const dy of [5.4, 9.8]) {
            const drumRing = new THREE.Mesh(drumJointGeo, travertineColumnMat);
            drumRing.rotation.x = Math.PI / 2;
            drumRing.position.set(side * TIDE_COLUMN_X, dy, cz);
            drumRing.receiveShadow = !this.lowSpec;
            this.group.add(drumRing);
          }
          const echinus = new THREE.Mesh(echinusGeo, travertineColumnMat);
          echinus.position.set(side*TIDE_COLUMN_X,colH+1.20,cz);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(2.70,0.66,2.70),darkStoneMat);
          cap.position.set(side*TIDE_COLUMN_X,colH+1.72,cz);
          echinus.receiveShadow = cap.receiveShadow = cap.castShadow = !this.lowSpec;
          this.group.add(echinus,cap);
        }
        const bx = side*TIDE_BRAZIER_X;
        const brazierAo = new THREE.Mesh(new THREE.PlaneGeometry(2.0,2.0),contactAoMat);
        brazierAo.rotation.x = -Math.PI/2;
        brazierAo.position.set(bx,0.025,cz);
        const brazier = new THREE.Mesh(brazierGeo,bronzeMat);
        brazier.position.set(bx,0,cz);
        brazier.receiveShadow = brazier.castShadow = !this.lowSpec;
        this.group.add(colAo,brazierAo,plinth,torusLow,torusHigh,shaft,brazier);
        this.addVolumetricFlame(bx, 2.22, cz, 0.82, 1.42);
      }
      if (i % 2 === 0) {
        const rib = pointedArch(9.5, 1.04, 1.30, vaultStone);
        rib.position.set(0, 15.2, cz);
        this.group.add(rib);
        if (i < 8) {
          for (const side of [-1, 1]) {
            // Skip side arch spanning onto the intentionally broken right column (i === 3, side > 0) so ZERO broken arch stub floats in midair!
            if (side > 0 && i === 2) continue;
            const sideArch = pointedArch(4.2, 0.72, 0.93, vaultStone);
            sideArch.rotation.y = Math.PI / 2;
            sideArch.position.set(side * 9.5, 12.6, cz - 4.2);
            this.group.add(sideArch);
          }
        }
      }
      // Lush twilight sage-pine alpine conifers set back cleanly along outer terraces (REF 17 — ZERO oversized boughs crowding foreground columns!)
      if (i === 1 || i === 4 || i === 7) {
        this.addAlpineConifer(-25.8, -3.5, cz, 18 + (i % 3) * 3.5, '#4c5e4e');
        this.addAlpineConifer(25.8, -3.5, cz - 2, 19 + ((i + 1) % 3) * 3.5, '#546452');
      }
    }

    yield;
    // Distant Multi-Tier Buttressed Gothic Cathedral Spires with Glowing Lancet Windows & Colonnaded Bell-Lantern Galleries rising from Twilight Cloud Sea (REF 16 / 17 / 21 — ZERO smooth bare grey cylinders!)
    const spireGlowMat = relicPaint('crystal', '#ffdf9e', '#f59834', 1.65);
    this.extraMaterials.push(spireGlowMat);
    const spireSpecs: [number, number, number, number][] = [
      [-42, -56, 52, 4.4], [44, -52, 58, 4.8], [-34, -14, 38, 3.6],
      [36, -10, 42, 3.8], [-48, 28, 36, 3.6], [46, 24, 40, 3.8], [-25, -110, 62, 5.4], [30, -122, 72, 6.2],
    ];
    const spireSegs = this.softwareRendering ? 12 : 28;
    for (const [sx, sz, sh, sr] of spireSpecs) {
      yield;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(sr * 1.18, sr * 1.42, sh * 0.28, spireSegs), darkStoneMat);
      base.position.set(sx, sh * 0.14 - 12, sz);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.58, sr * 0.96, sh, spireSegs), darkStoneMat);
      tower.position.set(sx, sh * 0.5 - 12, sz);
      // Stepped Gothic string-course cornice moldings dividing tower stories
      for (const tierFrac of [0.34, 0.64, 0.88]) {
        const tierR = THREE.MathUtils.lerp(sr * 0.96, sr * 0.58, tierFrac) * 1.16;
        const cornice = new THREE.Mesh(new THREE.TorusGeometry(tierR, sr * 0.085, 8, spireSegs), marbleMat);
        cornice.rotation.x = Math.PI / 2;
        cornice.position.set(sx, sh * tierFrac - 12, sz);
        this.group.add(cornice);
      }
      // 4 Gothic corner flying-buttress piers + glowing recessed arched lancet windows
      for (let b = 0; b < 4; b++) {
        const ba = (b / 4) * Math.PI * 2 + Math.PI * 0.25;
        const buttress = new THREE.Mesh(new THREE.BoxGeometry(sr * 0.28, sh * 0.68, sr * 0.36), darkStoneMat);
        buttress.position.set(sx + Math.cos(ba) * sr * 0.88, sh * 0.34 - 12, sz + Math.sin(ba) * sr * 0.88);
        buttress.rotation.y = -ba;
        const winA = ba + Math.PI * 0.25;
        const lancet = new THREE.Mesh(new THREE.BoxGeometry(sr * 0.18, sh * 0.11, sr * 0.14), spireGlowMat);
        lancet.position.set(sx + Math.cos(winA) * sr * 0.66, sh * 0.76 - 12, sz + Math.sin(winA) * sr * 0.66);
        lancet.rotation.y = -winA;
        this.group.add(buttress, lancet);
      }
      const gallery = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.96, sr * 0.70, 2.4, spireSegs), marbleMat);
      gallery.position.set(sx, sh - 12.2, sz);
      // 6 slender miniature parapet pinnacles crowning the bell-lantern gallery
      for (let p = 0; p < 6; p++) {
        const pa = (p / 6) * Math.PI * 2;
        const pin = new THREE.Mesh(new THREE.ConeGeometry(sr * 0.12, sh * 0.09, 6), marbleMat);
        pin.position.set(sx + Math.cos(pa) * sr * 0.84, sh - 10.2, sz + Math.sin(pa) * sr * 0.84);
        this.group.add(pin);
      }
      spireTiles.roof(sx, sh - 11.8, sz, sr * 0.78, sh * 0.38, '#5a485e');
      const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.30, 5.2, 8), bronzeMat);
      finial.position.set(sx, sh - 11.8 + sh * 0.40, sz);
      this.group.add(base, tower, gallery, finial);
    }

    yield;
    spireTiles.build(this.group, spireRoofMat, !this.lowSpec);
    yield;
    yield* tideIslets(this.group,spireSpecs,columns);
    yield;
    yield* batchTideStone(this.group,[marbleMat,darkStoneMat,spireGlowMat]);
    yield;
    yield* buildTideCrown(this.group,this.lowSpec,{
      pale:marbleMat, dark:darkStoneMat, arch:vaultStone, bronze:bronzeMat, amber:spireGlowMat,
    });
    yield;
    for(const side of [-1,1]) {
      const brazier = new THREE.Mesh(brazierGeo,bronzeMat);
      brazier.position.set(side*13,1.1,-61.91);
      brazier.castShadow = brazier.receiveShadow = !this.lowSpec;
      this.group.add(brazier);
      this.addVolumetricFlame(side*13,3.32,-61.91,.82,1.42);
    }
    const rose = createRoseWindow();
    rose.position.set(0, 22.0, -63.6);
    this.group.add(rose);

    yield;
    // 3 Harmonious Counter-Rotating Brushed-Bronze Astronomical Astrolabe Rings crowning the distant Sanctum (ZERO stray foreground diagonal ribbons!)
    const astrolabe = new THREE.Group();
    astrolabe.position.set(0, 22.0, -52);
    const violetBronzeMat = createJoinery('#927b95', 'bronze');
    for (const [idx, [r, tube, mat, axis, spd]] of ([
      [13.8, 0.30, bronzeMat, 'y', 0.18],
      [10.8, 0.24, violetBronzeMat, 'x', -0.26],
      [8.0, 0.20, bronzeMat, 'z', 0.36],
    ] as const).entries()) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, this.lowSpec ? 10 : 20, this.lowSpec ? 72 : 192), mat);
      ring.rotation.set(idx * 0.55, idx * 0.75, 0);
      astrolabe.add(ring);
      this.spinObjects.push({ obj: ring, axis, speed: spd });
    }
    this.group.add(astrolabe);

    this.addAmbientParticles(this.lowSpec ? 65 : 220, 52, 0.8, 28, -60, 54, '#ffd984', 1.15, 0.80);

    yield;
    // Court I (z = +26): 3 Monumental 20-Flute Classical Travertine Obelisks with Carved 2-Tier Square Ashlar Plinths, Attic Base Moldings & Grounded Floor Contact AO (ZERO smooth untextured beige cones!)
    const overfitWall = new THREE.Group();
    overfitWall.position.set(0, 0, 26);
    for (const [idx, ox] of [-4.6, 0, 4.6].entries()) {
      const h = idx === 1 ? 3.8 : 3.1;
      const aoShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), contactAoMat);
      aoShadow.rotation.x = -Math.PI / 2;
      aoShadow.position.set(ox, 0.02, 0);
      const sqPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.38, 2.38), marbleMat);
      sqPlinth.position.set(ox, 0.19, 0);
      const upperPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.24, 1.92), marbleMat);
      upperPlinth.position.set(ox, 0.50, 0);
      const baseMold = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.12, 16, 48), travertineColumnMat);
      baseMold.rotation.x = Math.PI / 2;
      baseMold.position.set(ox, 0.68, 0);
      const shaft = new THREE.Mesh(makeFlutedColumnGeometry(0.56, 0.80, h, 20), travertineColumnMat);
      shaft.position.set(ox, h * 0.5 + 0.66, 0);
      const capBase = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.58, 0.28, 36), bronzeMat);
      capBase.position.set(ox, h + 0.74, 0);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.76, 24), bronzeMat);
      cap.position.set(ox, h + 1.22, 0);
      const astragalA = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.042, 14, 48), bronzeMat);
      astragalA.rotation.x = Math.PI / 2;
      astragalA.position.set(ox, h * 0.78 + 0.66, 0);
      const astragalB = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.030, 12, 48), bronzeMat);
      astragalB.rotation.x = Math.PI / 2;
      astragalB.position.set(ox, h * 0.73 + 0.66, 0);
      overfitWall.add(aoShadow, sqPlinth, upperPlinth, baseMold, shaft, capBase, cap, astragalA, astragalB);
    }
    this.group.add(overfitWall);
    this.barriers.push({ id: 'ruins-overfit-wall', kind: 'assist', x: 0, z: 26, radius: 6.8, mesh: overfitWall, cleared: false });

    // Subtle Bronze Observatory Regularization Relief mounted flush inside the vaulted archway crown (ZERO floating yellow noodle in midair!)
    this.ruinsSplineMat = relicPaint('bronze', '#a8844c', '#583810', 0.25);
    this.ruinsSplineCurve = new THREE.Mesh(this.buildRuinsCurveGeo(false), this.ruinsSplineMat);
    this.ruinsSplineCurve.position.set(0, 19.6, 20.8);
    this.group.add(this.ruinsSplineCurve);

    yield;
    // Court II (z = +2): Twin Carved Fluted Travertine Sanctuary Pylons + Edge-Feathered Twilight Energy Shimmer (100% ELIMINATES glaring horizontal rectangular quad seam across upper frame!)
    const stormCurtain = new THREE.Group();
    stormCurtain.position.set(0, 0, 2);
    const stormVeilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp float; uniform float uTime; varying vec2 vUv; void main() { float edgeX = smoothstep(0.0, 0.22, vUv.x) * (1.0 - smoothstep(0.78, 1.0, vUv.x)); float edgeY = smoothstep(0.0, 0.24, vUv.y) * (1.0 - smoothstep(0.52, 0.96, vUv.y)); float shimmer = 0.55 + 0.45 * sin(vUv.x * 16.0 + sin(vUv.y * 6.0 - uTime * 1.4)); float a = edgeX * edgeY * shimmer * 0.14; if (a < 0.004) discard; gl_FragColor = vec4(vec3(0.95, 0.68, 0.40), a); }`,
    });
    this.shaderMaterials.push(stormVeilMat);
    const stormVeil = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 4.4), stormVeilMat);
    stormVeil.position.y = 2.2;
    stormCurtain.add(stormVeil);
    for (const side of [-1, 1]) {
      const pylonAo = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), contactAoMat);
      pylonAo.rotation.x = -Math.PI / 2;
      pylonAo.position.set(side * 7.8, 0.02, 0);
      const pylonPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.52, 1.95), marbleMat);
      pylonPlinth.position.set(side * 7.8, 0.26, 0);
      const pylonShaft = new THREE.Mesh(makeFlutedColumnGeometry(0.46, 0.62, 3.8, 16), travertineColumnMat);
      pylonShaft.position.set(side * 7.8, 2.42, 0);
      const pylonCap = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.48, 0.32, 32), bronzeMat);
      pylonCap.position.set(side * 7.8, 4.48, 0);
      const pylonOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), makeCrystalMaterial('#3d2010', '#ffd480', '#ffae42'));
      pylonOrb.position.set(side * 7.8, 4.90, 0);
      stormCurtain.add(pylonAo, pylonPlinth, pylonShaft, pylonCap, pylonOrb);
    }
    this.group.add(stormCurtain);
    this.barriers.push({ id: 'ruins-storm-curtain', kind: 'guard', x: 0, z: 2, radius: 1.7, mesh: stormCurtain, cleared: false });

    yield;
    // Carved Gothic Twin-Pier Ruined Arch Monument (replaces plain obsidian frozenW box!) + Sculpted Classical Travertine & Brushed-Bronze Astrolabe Observatory Monument!
    const archMon = new THREE.Group();
    archMon.position.set(-5.2, 0, -10);
    const monAo = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 4.6), contactAoMat);
    monAo.rotation.x = -Math.PI / 2;
    monAo.position.y = 0.025;
    const monPlinth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.65, 2.8), darkStoneMat);
    monPlinth.position.y = 0.32;
    archMon.add(monAo, monPlinth);
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(makeFlutedColumnGeometry(0.56, 0.72, 4.6, 16), obsidianMat);
      pier.position.set(side * 1.85, 2.92, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.44, 1.55), marbleMat);
      cap.position.set(side * 1.85, 5.38, 0);
      archMon.add(pier, cap);
    }
    const archCrown = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.42, 16, 64, Math.PI), obsidianMat);
    archCrown.position.y = 5.45;
    const archTrim = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.14, 12, 64, Math.PI), bronzeMat);
    archTrim.position.y = 5.45;
    const keyStone = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), bronzeMat);
    keyStone.position.set(0, 7.38, 0);
    archMon.add(archCrown, archTrim, keyStone);
    this.group.add(archMon);
    this.ruinsLoraBridge = new THREE.Group();
    this.ruinsLoraBridge.position.set(4.5, 0, -10);
    const obsAo = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), contactAoMat);
    obsAo.rotation.x = -Math.PI / 2;
    obsAo.position.y = 0.02;
    const obsPlinthLow = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.48, 3.4), marbleMat);
    obsPlinthLow.position.set(0, 0.24, 0);
    const obsPlinthTop = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.42, 2.65), marbleMat);
    obsPlinthTop.position.set(0, 0.68, 0);
    const obsTorus = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.12, 14, 48), travertineColumnMat);
    obsTorus.rotation.x = Math.PI / 2;
    obsTorus.position.set(0, 0.94, 0);
    const obsPedestal = new THREE.Mesh(makeFlutedColumnGeometry(0.68, 0.88, 2.2, 20), travertineColumnMat);
    obsPedestal.position.set(0, 2.04, 0);
    const obsCradle = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.10, 18, 84, Math.PI), bronzeMat);
    obsCradle.rotation.z = Math.PI;
    obsCradle.position.set(0, 4.45, 0);
    const astroCrystalMat = makeCrystalMaterial('#261646', '#d8a6ff', '#ffcb74');
    const makeArmillaryNode = (r: number, yPos: number, zPos: number, coreMat: THREE.Material) => {
      const node = new THREE.Group();
      node.position.set(0, yPos, zPos);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.46, 0), coreMat);
      orb.scale.set(0.86, 1.18, 0.86);
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(r, 0.068, 18, 96), bronzeMat);
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(r * 0.82, 0.048, 16, 84), bronzeMat);
      ringB.rotation.x = Math.PI * 0.45;
      ringB.rotation.y = Math.PI * 0.35;
      node.add(orb, ringA, ringB);
      return node;
    };
    const loraCore = makeArmillaryNode(1.18, 4.45, 0, astroCrystalMat);
    const loraLeft = makeArmillaryNode(0.52, 3.65, 1.55, makeCrystalMaterial('#3d220c', '#ffd686', '#ff9e36'));
    const loraRight = makeArmillaryNode(0.52, 3.65, -1.55, makeCrystalMaterial('#3d220c', '#ffd686', '#ff9e36'));
    this.ruinsLoraBridge.add(obsAo, obsPlinthLow, obsPlinthTop, obsTorus, obsPedestal, obsCradle, loraCore, loraLeft, loraRight);
    this.group.add(this.ruinsLoraBridge);

    // Court III: Convergence Chasm
    this.chasms.push({ fromZ: -19.5, toX: 0, toZ: -37.2, triggerRadius: 12.0 });

    this.addRunePad(-5.8, -40.0, 1.1, 0, '#fb7185');
    this.addRunePad(0, -40.0, 1.1, 1, '#a78bfa');
    this.addRunePad(5.8, -40.0, 1.1, 2, '#fbbf24');
  }

  private buildRuinsCurveGeo(regularized: boolean): THREE.TubeGeometry {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = (i / 28) * 2 - 1;
      const x = t * 8.4;
      const y = regularized
        ? Math.cos(t * Math.PI * 0.5) * 1.9
        : Math.cos(t * Math.PI * 0.5) * 1.7 + Math.sin(t * 7.5) * 0.55;
      pts.push(new THREE.Vector3(x, y, 0));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.085, 10, false);
  }

  buildExclusions() {
    // Each re-entry, reset and assist action rebuilds the temporary walls
    // on top of the permanent fixtures registered with the actual meshes.
    const list = [...this.gatePosts,...this.fittings];
    for (const b of this.barriers) {
      if (!b.cleared && b.kind === 'assist') {
        const steps = b.radius > 5.0 ? [-5.4, -2.7, 0, 2.7, 5.4] : [-2.8, 0, 2.8];
        for (const ox of steps) list.push({ x: b.x + ox, z: b.z, radius: 1.5 });
      }
    }
    return list;
  }

  tryAssistBreak(playerPos: THREE.Vector3): THREE.Vector3 | null {
    for (const b of this.barriers) {
      if (b.cleared || b.kind !== 'assist') continue;
      if (Math.hypot(playerPos.x - b.x, playerPos.z - b.z) <= b.radius + 6.5) {
        b.cleared = true;
        b.mesh.visible = false;
        if (b.id === 'ruins-overfit-wall' && this.ruinsSplineCurve && this.ruinsSplineMat) {
          this.ruinsSplineCurve.geometry.dispose();
          this.ruinsSplineCurve.geometry = this.buildRuinsCurveGeo(true);
          this.ruinsSplineMat.color.set('#fbbf24');
          this.ruinsSplineMat.emissive.set('#d97706');
        }
        return new THREE.Vector3(b.x, 2.0, b.z);
      }
    }
    return null;
  }

  flightChasmTarget(playerPos: THREE.Vector3): { x: number; z: number } | undefined {
    for (const c of this.chasms) {
      if (Math.abs(playerPos.z - c.fromZ) <= 6.5 && Math.abs(playerPos.x) <= c.triggerRadius) {
        return { x: c.toX, z: c.toZ };
      }
      if (Math.abs(playerPos.z - c.toZ) <= 6.5 && Math.abs(playerPos.x) <= c.triggerRadius) {
        return { x: 0, z: c.fromZ };
      }
    }
    return undefined;
  }

  setMode(mode: number): void {
    const clamped = Math.max(0, Math.min(this.def.knowledgeModes.length - 1, mode));
    this.activeMode = clamped;
    if (
      (this.def.id === 'dawn-cavern' && clamped === 1) ||
      (this.def.id === 'waterfall-grotto' && clamped >= 1) ||
      (this.def.id === 'mirror-illusion' && clamped >= 1) ||
      (this.def.id === 'tide-echo-ruins' && clamped === 2)
    ) {
      this.mechanismReady = true;
    }
    this.syncKnowledgeVisuals();
  }

  private syncKnowledgeVisuals(): void {
    for (const pad of this.runePads) {
      const mat = pad.ring.material as THREE.MeshLambertMaterial;
      const active = pad.mode === this.activeMode;
      mat.emissiveIntensity = active ? 3.2 : 0.95;
      pad.ring.scale.setScalar(active ? 1.15 : 0.96);
    }
    if (this.def.id === 'dawn-cavern') {
      this.cavernOrbX = -7.8;
      this.cavernOrbVel = 0;
    }
    if (this.def.id === 'mirror-illusion') {
      for (const beam of this.attentionBeams) {
        beam.mesh.visible = beam.group === this.activeMode;
      }
    }
  }

  getHudSnapshot(): SanctuaryStageHud {
    const clearedBarriers = this.barriers.filter((b) => b.cleared).length;
    const totalBarriers = this.barriers.length;
    const eliteDefeated = this.eliteUnit?.state === 'defeated';

    let requiredAbility: CompanionAbility = this.def.requiredAbility;
    let currentHint = '';
    if (eliteDefeated) {
      currentHint = '秘境已通关 · 踏入光门返回群岛';
    } else if (this.def.id === 'dawn-cavern') {
      requiredAbility = 'assist';
      if (clearedBarriers < totalBarriers) currentHint = `协击破障 [E] · 击碎晶壁 (${clearedBarriers}/${totalBarriers})`;
      else if (!this.mechanismReady) currentHint = '踩亮中央绿环 · 引萤晶滑入轨道';
      else currentHint = `迎战${this.def.eliteEnemy.name} · 派出精灵对战`;
    } else if (this.def.id === 'waterfall-grotto') {
      requiredAbility = 'flight';
      if (!this.mechanismReady) currentHint = '踩亮绿环或金环 · 再乘风 [E] 飞越礁渊';
      else currentHint = `乘风飞至深礁台 · 净化${this.def.eliteEnemy.name}`;
    } else if (this.def.id === 'mirror-illusion') {
      requiredAbility = 'guard';
      if (clearedBarriers < totalBarriers) currentHint = `护罩穿棘 [E] · 穿过棘光幕 (${clearedBarriers}/${totalBarriers})`;
      else if (!this.mechanismReady) currentHint = '踩亮青环或金环 · 让镜光相连';
      else currentHint = `净化${this.def.eliteEnemy.name} · 靠近后派出精灵`;
    } else {
      const wallDone = this.barriers[0]?.cleared;
      const stormDone = this.barriers[1]?.cleared;
      if (!wallDone) {
        requiredAbility = 'assist';
        currentHint = '残响台 I · 协击 [E] 击碎赤晶岩壁';
      } else if (!stormDone) {
        requiredAbility = 'guard';
        currentHint = '残响台 II · 护罩 [E] 穿过星尘风暴';
      } else {
        requiredAbility = 'flight';
        currentHint = this.mechanismReady
          ? `残响台 III · 迎战${this.def.eliteEnemy.name}`
          : '残响台 III · 乘风 [E] 越过断隙，踩亮右侧金环';
      }
    }

    return {
      id: this.def.id,
      name: this.def.name,
      subtitle: this.def.subtitle,
      requiredAbility,
      currentHint,
      knowledgeLabel: this.def.knowledgeLabel,
      knowledgeModes: this.def.knowledgeModes,
      activeMode: this.activeMode,
      mechanismReady: this.mechanismReady,
      eliteDefeated: Boolean(eliteDefeated),
      gravityLabel: this.def.id === 'mirror-illusion' ? '0.42G 低重幻境' : '常重空间',
      progressText: eliteDefeated ? '已通关 ✓' : this.mechanismReady ? '异象现身' : `${this.def.knowledgeLabel}`,
    };
  }

  resetForRetry(keepBarriers = true): void {
    if (!keepBarriers) {
      for (const b of this.barriers) {
        b.cleared = false;
        b.mesh.visible = true;
      }
      this.mechanismReady = false;
      this.activeMode = 0;
      this.syncKnowledgeVisuals();
    }
    if (this.eliteUnit && this.eliteUnit.state !== 'defeated') {
      this.eliteUnit.recoverFromBreak();
      this.eliteUnit.hp = this.eliteUnit.maxHp;
      this.eliteUnit.resetAttack();
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    this.eliteUnit?.setReduceMotion(value);
  }

  updateEnvironment(dt: number): void {
    this.clock += dt;
    if (!this.reduceMotion) {
      for (const mat of this.shaderMaterials) {
        if (mat.uniforms.uTime) mat.uniforms.uTime.value = this.clock;
      }
      for (const s of this.spinObjects) s.obj.rotation[s.axis] += dt * s.speed;
      for (const b of this.bobObjects) {
        b.obj.position.y = b.baseY + Math.sin(this.clock * b.speed + b.phase) * b.amp;
      }
      if (this.drips.length > 0) {
        for (const d of this.drips) {
          d.vy -= 9.5 * dt;
          d.y += d.vy * dt;
          if (d.y <= d.floorY + 0.04) {
            d.y = d.topY;
            d.vy = -1.2;
            d.rippleAge = 0.001;
          }
          d.mesh.position.y = d.y;
          d.rippleAge += dt;
          const rNorm = Math.min(1, d.rippleAge / 1.15);
          d.ripple.scale.setScalar(0.6 + rNorm * 5.8);
          (d.ripple.material as THREE.MeshBasicMaterial).opacity = (1 - rNorm) * 0.65;
        }
        this.dripTime -= dt;
        if (this.dripTime <= 0) {
          this.dripTime = 2.6 + Math.random() * 1.7;
          this.onDrip?.();
        }
      }
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    guardActive: boolean,
  ): SanctuaryUpdateEvents {
    this.updateEnvironment(dt);
    this.lastRuneCooldown = Math.max(0, this.lastRuneCooldown - dt);
    const events: {
      thornBlocked?: boolean;
      thornShielded?: boolean;
      modeChanged?: number;
      eliteAwakened?: boolean;
      nearExit?: boolean;
    } = {};

    if (this.def.id === 'dawn-cavern' && this.cavernOrb && this.cavernOrbMat) {
      if (this.activeMode === 0) {
        this.cavernOrbX += (-0.2 - this.cavernOrbX) * dt * 0.18;
        if (Math.abs(this.cavernOrbX) < 4.5) this.cavernOrbX = -8.0;
        this.cavernOrbMat.emissive.set('#60a5fa');
      } else if (this.activeMode === 1) {
        this.cavernOrbVel += (-this.cavernOrbX * 2.2 - this.cavernOrbVel * 2.4) * dt;
        this.cavernOrbX += this.cavernOrbVel * dt;
        this.cavernOrbMat.emissive.set('#34d399');
      } else {
        this.cavernOrbX = Math.sin(this.clock * 4.8) * 9.0;
        this.cavernOrbMat.emissive.set('#f87171');
      }
      const norm = THREE.MathUtils.clamp(this.cavernOrbX / 9.6, -1, 1);
      this.cavernOrb.position.set(this.cavernOrbX, 1.25 + norm * norm * 4.8, -24.5);
    } else if (this.def.id === 'waterfall-grotto' && this.grottoScanner) {
      const scanIndex = Math.floor(this.clock * 1.4) % 9;
      const sx = (scanIndex % 3) - 1;
      const sz = Math.floor(scanIndex / 3) - 1;
      this.grottoScanner.position.set(sx * 1.48, 0, sz * 1.48);
      this.grottoScanner.scale.setScalar(this.activeMode === 0 ? 0.42 : this.activeMode === 1 ? 1.0 : 0.72);
      for (const c of this.grottoCells) {
        const inWindow = Math.abs(c.gx - 2 - sx) <= (this.activeMode === 0 ? 0 : 1)
          && Math.abs(c.gz - 2 - sz) <= (this.activeMode === 0 ? 0 : 1);
        const isEdge = c.gx === 0 || c.gx === 4 || c.gz === 0 || c.gz === 4 || (c.gx === 2 && c.gz === 2);
        const lit = this.activeMode === 0 ? inWindow : this.activeMode === 1 ? (inWindow && isEdge) : (c.gx % 2 === 0 && c.gz % 2 === 0);
        c.mat.emissiveIntensity = lit ? 2.6 : 0.42;
        c.mesh.scale.y = lit ? 2.3 : 0.85;
      }
    } else if (this.def.id === 'tide-echo-ruins' && this.ruinsLoraBridge) {
      const unlocked = Boolean(this.barriers[1]?.cleared);
      this.ruinsLoraBridge.scale.setScalar(unlocked ? 1.12 + Math.sin(this.clock * 2.5) * 0.04 : 0.84);
    }

    if (this.lastRuneCooldown <= 0) {
      for (const pad of this.runePads) {
        if (Math.hypot(playerPos.x - pad.x, playerPos.z - pad.z) <= 1.95 && pad.mode !== this.activeMode) {
          const wasReady = this.mechanismReady;
          this.setMode(pad.mode);
          this.lastRuneCooldown = 0.55;
          events.modeChanged = pad.mode;
          if (!wasReady && this.mechanismReady) events.eliteAwakened = true;
          break;
        }
      }
    }

    const now = performance.now();
    for (const b of this.barriers) {
      if (b.cleared || b.kind !== 'guard') continue;
      if (Math.abs(playerPos.z - b.z) <= 1.5) {
        if (guardActive) {
          b.cleared = true;
          b.mesh.visible = false;
          events.thornShielded = true;
        } else if (now - this.lastThornHitTime > 650) {
          this.lastThornHitTime = now;
          events.thornBlocked = true;
        }
      }
    }

    if (this.clearBeacon) {
      this.clearBeacon.visible = this.eliteUnit?.state === 'defeated';
    }

    const nearEntryExit = Math.hypot(playerPos.x - this.exitPortalPos.x, playerPos.z - this.exitPortalPos.z) <= 4.0;
    const nearClearExit = Boolean(this.clearBeacon?.visible)
      && Math.hypot(playerPos.x - this.clearPortalPos.x, playerPos.z - this.clearPortalPos.z) <= 4.8;
    if (nearEntryExit || nearClearExit) events.nearExit = true;

    return events;
  }

  dispose(): void {
    if (this.enteredAtMs) painterlyAir().setInterior(null);
    this.shadowKey?.shadow.dispose();
    this.shadowKey = null;
    this.reflectedPool?.getRenderTarget().dispose();
    this.reflectedPool = null;
    for (const m of this.extraMaterials) m.dispose();
    this.extraMaterials.length = 0;
    this.eliteUnit?.dispose();
    this.eliteUnit = null;
    disposeSubtree(this.group);
    this.group.clear();
  }
}
