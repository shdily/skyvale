import { studyPaint } from '../../shared/studyPaint';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Shot, TerrainKind } from '@/shared/types';
import { clamp, smoothstep } from '@/shared/utils';
import { CameraDirector } from '../../manager/CameraDirector';
import type { Scene3DManager } from '../../manager/Scene3DManager';
import {
  createStageFloor,
  getGlowOrbTexture,
  getSoftDiscTexture,
  type StageFloorHandle,
} from '../../shared/studioKit';
import { TERRAINS, type TerrainProfile } from './terrain';
import type { SimSample } from './simulation';

const WORLD_SIZE = 22;
const PARAM_RANGE = 7.2;
const COORD_SCALE = WORLD_SIZE / (PARAM_RANGE * 2);
const HEIGHT_SCALE = 0.06;

const COLORS = {
  /* Graphite bowl: cold at the floor (the good place), a whisper of warm on the
     ridge (high loss). Amber stays reserved for the flag, the path and the
     lowest contour — the eye should only ever find one hot spot. */
  low: new THREE.Color('#1b3f4a'),
  mid: new THREE.Color('#2b3a43'),
  high: new THREE.Color('#5b5147'),
  accent: new THREE.Color('#e8a33d'),
  accentLight: new THREE.Color('#a9660f'),
};

const RIM_COLOR = new THREE.Color('#1e242c');

export interface LossSceneCallbacks {
  onHover: (position: { x: number; y: number } | null) => void;
  onDrop: (point: [number, number]) => void;
  onCameraYield: (yielded: boolean) => void;
  /** Fires while the car is being dragged, with the parameter it sits on. */
  onDrag?: (
    point: { x: number; y: number; loss: number; sx: number; sy: number } | null,
  ) => void;
}

export class LossTerrainScene {
  private manager: Scene3DManager;
  private callbacks: LossSceneCallbacks;
  private profile: TerrainProfile = TERRAINS.bowl;
  private theme: 'light' | 'dark';
  private reduceMotion: boolean;
  private director: CameraDirector;

  private root = new THREE.Group();
  private terrainMesh: THREE.Mesh | null = null;
  private plinth: THREE.Mesh | null = null;
  private flag: THREE.Group | null = null;
  private flagGlowMesh: THREE.Mesh | null = null;
  private flagCloth: THREE.Mesh | null = null;
  private car = new THREE.Group();
  private carBody: THREE.Mesh | null = null;
  private hitMesh: THREE.Mesh;
  private halo: THREE.Mesh;
  private trail: LineSegments2 | null = null;
  private trailMaterial: LineMaterial | null = null;

  /* --- experiment layers: gradient field + multi-lr ghost balls --- */
  private fieldGroup = new THREE.Group();
  private fieldVisible = false;
  private ghostGroup = new THREE.Group();
  private ghostLrs: number[] | null = null;
  private ghostTimer = 0;
  private ghosts: {
    mesh: THREE.Mesh;
    trail: THREE.Line;
    positions: Float32Array;
    count: number;
    lr: number;
    x: number;
    y: number;
    done: boolean;
  }[] = [];
  private trailPoints: THREE.Points | null = null;
  private visibleAtStep: number[] = [];
  private dust: THREE.Points | null = null;
  private floor: StageFloorHandle | null = null;
  /** 0..1 — eased flag brightness when the car sits near the minimum. */
  private flagGlow = 0;
  private atMinimum = false;

  private samples: SimSample[] = [];
  private currentStep = -1;
  private lastInteraction = 0;
  private elapsed = 0;
  private hovered = false;
  private focused = false;
  private dragging = false;
  private dragPoint: [number, number] | null = null;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  constructor(
    manager: Scene3DManager,
    options: {
      shots: Shot[];
      theme: 'light' | 'dark';
      reduceMotion: boolean;
      callbacks: LossSceneCallbacks;
    },
  ) {
    this.manager = manager;
    this.callbacks = options.callbacks;
    this.theme = options.theme;
    this.reduceMotion = options.reduceMotion;
    this.director = new CameraDirector(manager.camera, manager.controls, options.reduceMotion, 1.04);
    this.director.setShots(options.shots);

    manager.scene.add(this.root);
    this.buildStage();
    this.buildCar();

    this.hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 12, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    this.hitMesh.position.set(0, 0.32, 0);
    this.car.add(this.hitMesh);

    this.halo = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.64, 48),
      new THREE.MeshBasicMaterial({
        color: COLORS.accent,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.position.y = 0.03;
    this.car.add(this.halo);

    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(0.78, 28),
      new THREE.MeshBasicMaterial({
        color: '#05070a',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.012;
    this.car.add(contact);

    this.setTerrain('bowl');
    this.applyTheme(this.theme);
    this.bindEvents();
  }

  /* ------------------------------------------------------------------ stage */

  private buildStage(): void {
    const hemi = new THREE.HemisphereLight('#dfe7ff', '#262b32', 0.58);
    hemi.name = 'hemi';
    this.root.add(hemi);

    const key = new THREE.DirectionalLight('#fff4e2', 1.85);
    key.name = 'key';
    key.position.set(11, 18, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 48;
    key.shadow.camera.left = -15;
    key.shadow.camera.right = 15;
    key.shadow.camera.top = 15;
    key.shadow.camera.bottom = -15;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    this.root.add(key);
    this.root.add(key.target);

    const fill = new THREE.DirectionalLight('#93b5ff', 0.45);
    fill.name = 'fill';
    fill.position.set(-10, 6, -9);
    this.root.add(fill);

    const rim = new THREE.DirectionalLight('#ffd8a3', 0.38);
    rim.name = 'rim';
    rim.position.set(-8, 12, 12);
    this.root.add(rim);

    const plinthGeometry = new RoundedBoxGeometry(WORLD_SIZE + 1.35, 0.64, WORLD_SIZE + 1.35, 3, 0.08);
    const plinthMaterial = studyPaint('stone', {
      color: '#1a222c',
    });
    this.plinth = new THREE.Mesh(plinthGeometry, plinthMaterial);
    this.plinth.position.y = -0.34;
    this.plinth.receiveShadow = true;
    this.root.add(this.plinth);

    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(WORLD_SIZE + 1.36, 0.64, WORLD_SIZE + 1.36)),
      new THREE.LineBasicMaterial({ color: '#465465', transparent: true, opacity: 0.45 }),
    );
    edge.position.y = -0.34;
    edge.name = 'plinth-edge';
    this.root.add(edge);

    this.floor = createStageFloor(28, -0.68);
    this.root.add(this.floor.mesh);

    // Slow ambient dust: soft radial orbs (never square GL pixels).
    const count = 64;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = Math.random() * 6.4 + 0.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 20;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(
      dustGeometry,
      new THREE.PointsMaterial({
        color: '#b4c6d8',
        map: getGlowOrbTexture(),
        size: 0.14,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.dust.name = 'dust';
    this.root.add(this.dust);
  }

  /* Parameter-space labels are HTML overlays positioned by projecting these
   * anchors each frame (see LossSceneCanvas). The flat plane IS the (θ₁, θ₂)
   * plane; without the labels beginners read it as just "a map". */
  private readonly labelAnchors = {
    thetaX: new THREE.Vector3(WORLD_SIZE / 2 + 0.75, -0.05, 2.2),
    // Offset along the z-edge: the centre of this edge sits behind the
    // subtitle card in most camera shots.
    thetaY: new THREE.Vector3(-3.2, -0.05, WORLD_SIZE / 2 + 0.75),
  };
  private projVector = new THREE.Vector3();

  projectLabel(which: keyof LossTerrainScene['labelAnchors']): { x: number; y: number } | null {
    this.projVector.copy(this.labelAnchors[which]).project(this.manager.camera);
    // Behind the camera or clipped — hide the overlay.
    if (this.projVector.z > 1 || this.projVector.z < -1) return null;
    return {
      x: ((this.projVector.x + 1) / 2) * this.manager.container.clientWidth,
      y: ((1 - this.projVector.y) / 2) * this.manager.container.clientHeight,
    };
  }

  private buildCar(): void {
    const bodyMaterial = studyPaint('enamel', {
      color: '#f1ebdb',
      emissive: '#e6a23c',
      emissiveIntensity: 0,
    });
    this.carBody = new THREE.Mesh(
      new RoundedBoxGeometry(0.64, 0.26, 0.96, 4, 0.08),
      bodyMaterial,
    );
    this.carBody.position.y = 0.3;
    this.carBody.castShadow = true;
    this.car.add(this.carBody);

    const cabin = new THREE.Mesh(
      new RoundedBoxGeometry(0.48, 0.22, 0.44, 4, 0.07),
      studyPaint('enamel', {
        color: '#2b323a',
      }),
    );
    cabin.position.set(0, 0.5, -0.1);
    cabin.castShadow = true;
    this.car.add(cabin);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.16, 0.02),
      studyPaint('glass', {
        color: '#1b2b33',
      }),
    );
    windshield.position.set(0, 0.5, 0.125);
    this.car.add(windshield);

    [-0.24, 0.24].forEach((x) => {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 10, 10),
        studyPaint('signal', {
          color: '#f2b75b',
          emissive: '#e6a23c',
          emissiveIntensity: 0.7,
        }),
      );
      lamp.position.set(x, 0.29, 0.485);
      this.car.add(lamp);
    });

    const wheelGeometry = new THREE.CylinderGeometry(0.145, 0.145, 0.1, 18);
    const wheelMaterial = studyPaint('rubber', {
      color: '#1d2228',
    });
    const hubGeometry = new THREE.CylinderGeometry(0.075, 0.075, 0.104, 14);
    const hubMaterial = studyPaint('metal', {
      color: '#cfc7b4',
    });
    const wheelPositions: Array<[number, number]> = [
      [-0.33, 0.3],
      [0.33, 0.3],
      [-0.33, -0.32],
      [0.33, -0.32],
    ];
    wheelPositions.forEach(([x, z]) => {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.15, z);
      wheel.castShadow = true;
      this.car.add(wheel);
      const hub = new THREE.Mesh(hubGeometry, hubMaterial);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(x, 0.15, z);
      this.car.add(hub);
    });

    // A tiny antenna gives the silhouette a readable "front" from any angle.
    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.018, 0.4, 6),
      studyPaint('metal', { color: '#2b323a' }),
    );
    antenna.position.set(-0.2, 0.58, -0.42);
    this.car.add(antenna);
    const antennaTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 8),
      studyPaint('signal', {
        color: '#e6a23c',
        emissive: '#e6a23c',
        emissiveIntensity: 0.5,
      }),
    );
    antennaTip.position.set(-0.2, 0.79, -0.42);
    this.car.add(antennaTip);

    const eyeMaterial = studyPaint('glass', { color: '#12161b' });
    [-0.145, 0.145].forEach((x) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 12), eyeMaterial);
      eye.position.set(x, 0.36, 0.475);
      this.car.add(eye);
    });

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.055, 0.02),
      studyPaint('signal', {
        color: '#e6a23c',
        emissive: '#e6a23c',
        emissiveIntensity: 0.6,
      }),
    );
    visor.position.set(0, 0.27, 0.482);
    this.car.add(visor);

    this.car.position.set(0, 0.1, 0);
    this.car.scale.setScalar(2.0);
    this.root.add(this.car);

    this.root.add(this.fieldGroup);
    this.root.add(this.ghostGroup);
  }

  /* ----------------------------------------------------------------- terrain */

  setTerrain(kind: TerrainKind): void {
    const next = TERRAINS[kind];
    if (this.terrainMesh && this.profile.kind === kind) return;
    this.profile = next;

    // Experiment layers follow the surface: rebuild the field if it is on,
    // and send the ghost balls back to the new terrain's start point.
    if (this.fieldVisible && this.fieldGroup.children.length > 0) this.buildGradientField();
    if (this.ghosts.length > 0) this.resetGhosts();

    if (this.terrainMesh) {
      this.root.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      (this.terrainMesh.material as THREE.Material).dispose();
    }

    // Per-terrain colour normalisation: the bowl peaks around 115 while the
    // canyon tops 160+, so a fixed scale would wash one of them out.
    let heightMax = 1;
    for (let i = 0; i <= 48; i += 1) {
      for (let j = 0; j <= 48; j += 1) {
        const px = -next.range + (2 * next.range * i) / 48;
        const py = -next.range + (2 * next.range * j) / 48;
        heightMax = Math.max(heightMax, next.height(px, py));
      }
    }
    const heightMin = Math.min(
      0,
      next.height(next.minimum[0], next.minimum[1]),
    );

    const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 120, 120);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const color = new THREE.Color();
    // The terrain melts into the plinth at its rim: the last ring of vertices
    // is pulled below the plinth top so the surface reads as a solid model.
    const rimStart = WORLD_SIZE / 2 - 0.75;
    const rimEnd = WORLD_SIZE / 2;

    for (let i = 0; i < position.count; i += 1) {
      const worldX = position.getX(i);
      const worldZ = position.getZ(i);
      const px = worldX / COORD_SCALE;
      const py = worldZ / COORD_SCALE;
      const height = next.height(px, py);
      let y = height * HEIGHT_SCALE;

      const t = clamp((height - heightMin) / (heightMax - heightMin), 0, 1);
      if (t < 0.5) color.copy(COLORS.low).lerp(COLORS.mid, smoothstep(0, 0.5, t));
      else color.copy(COLORS.mid).lerp(COLORS.high, smoothstep(0.5, 1, t));
      // A whisper of terracing, not hard contour bands.
      const shade = 1 - 0.009 * (Math.round(t * 22) % 2);

      const rimDist = Math.max(Math.abs(worldX), Math.abs(worldZ));
      if (rimDist > rimStart) {
        const rim = smoothstep(rimStart, rimEnd, rimDist);
        y = y * (1 - rim) + -0.42 * rim;
        color.lerp(RIM_COLOR, rim);
      }

      position.setY(i, y);
      colors[i * 3] = color.r * shade;
      colors[i * 3 + 1] = color.g * shade;
      colors[i * 3 + 2] = color.b * shade;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    // Slope shading: steep walls darken slightly even where height alone would
    // keep them bright — this is what makes the canyon read as "steep".
    const normal = geometry.attributes.normal;
    for (let i = 0; i < position.count; i += 1) {
      const up = clamp(normal.getY(i), 0, 1);
      const slopeShade = 0.78 + 0.22 * up;
      colors[i * 3] *= slopeShade;
      colors[i * 3 + 1] *= slopeShade;
      colors[i * 3 + 2] *= slopeShade;
    }
    normal.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;

    const material = studyPaint('stone', {
      vertexColors: true,
      flatShading: true,
    });

    // Anti-aliased elevation contours, computed in world space. They turn a
    // smooth blob into a readable topographic model without a texture asset.
    const shadeRelief = material.onBeforeCompile;
    material.customProgramCacheKey = () => 'study-relief-contours';
    material.onBeforeCompile = (shader,renderer) => {
      shadeRelief.call(material,shader,renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorld;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorld;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float contourCoord = vTerrainWorld.y * 1.65;
           float contourBand = abs(fract(contourCoord) - 0.5);
           float contourWidth = fwidth(contourCoord) * 1.4;
           float contourLine = smoothstep(0.5 - contourWidth - 0.02, 0.5 - 0.02, contourBand);
           diffuseColor.rgb *= 1.0 - contourLine * 0.18;`,
        );
    };

    this.terrainMesh = new THREE.Mesh(geometry, material);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.terrainMesh.name = 'terrain';
    this.root.add(this.terrainMesh);

    this.buildFlag();
  }

  private buildFlag(): void {
    if (this.flag) {
      this.root.remove(this.flag);
      this.flag.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
    }

    const [px, py] = this.profile.minimum;
    const height = this.profile.height(px, py);
    const group = new THREE.Group();
    group.position.set(px * COORD_SCALE, height * HEIGHT_SCALE, py * COORD_SCALE);

    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 32),
      new THREE.MeshBasicMaterial({
        color: '#e6a23c',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.025;
    group.add(glow);
    this.flagGlowMesh = glow;

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.08, 20),
      studyPaint('metal', { color: '#39424e' }),
    );
    pad.position.y = 0.04;
    group.add(pad);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.032, 1.95, 10),
      studyPaint('metal', { color: '#e6dfd0' }),
    );
    pole.position.y = 0.98;
    pole.castShadow = true;
    group.add(pole);

    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 12, 10),
      studyPaint('signal', {
        color: '#ffe09e',
        emissive: '#e6a23c',
        emissiveIntensity: 0.7,
      }),
    );
    finial.position.y = 1.98;
    group.add(finial);

    const flagGeometry = new THREE.BufferGeometry();
    flagGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 0.82, -0.18, 0, 0, -0.4, 0], 3),
    );
    flagGeometry.computeVertexNormals();
    const flagMesh = new THREE.Mesh(
      flagGeometry,
      studyPaint('cloth', {
        color: '#e6a23c',
        emissive: '#e6a23c',
        emissiveIntensity: 0.25,
        side: THREE.DoubleSide,
      }),
    );
    flagMesh.position.set(0, 1.86, 0);
    group.add(flagMesh);
    this.flagCloth = flagMesh;

    group.scale.setScalar(1.15);
    this.flag = group;
    this.root.add(group);
  }

  /* --------------------------------------------------------------------- run */

  setRun(samples: SimSample[]): void {
    this.samples = samples;
    this.setTerrain(samples[0]?.terrain ?? 'bowl');
    this.buildTrail();
    this.currentStep = -1;
  }

  private buildTrail(): void {
    if (this.trail) {
      this.root.remove(this.trail);
      this.trail.geometry.dispose();
      this.trailMaterial?.dispose();
      this.trail = null;
      this.trailMaterial = null;
    }
    if (this.trailPoints) {
      this.root.remove(this.trailPoints);
      this.trailPoints.geometry.dispose();
      (this.trailPoints.material as THREE.Material).dispose();
      this.trailPoints = null;
    }

    // Segments, not one polyline: a scripted reset teleports the car across
    // the map, and connecting that jump would draw a fake straight line
    // through the terrain. Break the path wherever the step distance is big.
    const positions: number[] = [];
    const segments: number[] = [];
    const pointVisibleAt: number[] = [];
    const segVisibleAt: number[] = [];
    let pointCount = 0;
    let segCount = 0;
    let prev: [number, number, number] | null = null;

    this.samples.forEach((sample) => {
      const valid =
        sample.terrain === this.profile.kind &&
        Number.isFinite(sample.loss) &&
        sample.status !== 'diverged' &&
        Math.abs(sample.x) < this.profile.range * 1.35 &&
        Math.abs(sample.y) < this.profile.range * 1.35;
      if (valid) {
        const wx = sample.x * COORD_SCALE;
        const wz = sample.y * COORD_SCALE;
        const wy = this.profile.height(sample.x, sample.y) * HEIGHT_SCALE + 0.12;
        const point: [number, number, number] = [wx, wy, wz];
        positions.push(wx, wy, wz);
        pointCount += 1;
        if (prev && Math.hypot(wx - prev[0], wz - prev[2]) < 1.4) {
          segments.push(prev[0], prev[1], prev[2], wx, wy, wz);
          segCount += 1;
        }
        prev = point;
      } else {
        prev = null;
      }
      pointVisibleAt.push(pointCount);
      segVisibleAt.push(segCount);
    });

    this.visibleAtStep = segVisibleAt;

    // Wide world-space ribbon via Line2 (WebGL caps plain lines at 1px).
    // Vertex colours fade older parts of the path so the eye stays on the car.
    const segVertexCount = segments.length / 3;
    const colors: number[] = [];
    for (let i = 0; i < segVertexCount; i += 1) {
      const fade = 0.4 + 0.6 * (segVertexCount <= 1 ? 1 : i / (segVertexCount - 1));
      colors.push(fade, fade, fade);
    }
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(segments);
    geometry.setColors(colors);

    const material = new LineMaterial({
      color: (this.theme === 'light' ? COLORS.accentLight : COLORS.accent).getHex(),
      worldUnits: true,
      linewidth: 0.055,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      vertexColors: true,
      fog: true,
    });
    const size = this.manager.renderer.getSize(new THREE.Vector2());
    material.resolution.set(size.x, size.y);
    geometry.instanceCount = 0;

    this.trailMaterial = material;
    this.trail = new LineSegments2(geometry, material);
    this.trail.name = 'trail';
    this.trail.computeLineDistances();
    this.root.add(this.trail);

    this.trailPoints = new THREE.Points(
      (() => {
        const plain = new THREE.BufferGeometry();
        plain.setAttribute(
          'position',
          new THREE.BufferAttribute(new Float32Array(positions), 3),
        );
        plain.setDrawRange(0, 0);
        return plain;
      })(),
      new THREE.PointsMaterial({
        color: this.theme === 'light' ? COLORS.accentLight : COLORS.accent,
        map: getSoftDiscTexture(),
        size: 0.16,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.trailPoints.userData.pointVisibleAt = pointVisibleAt;
    this.trailPoints.name = 'trail-points';
    this.root.add(this.trailPoints);
  }

  setProgress(step: number): void {
    if (this.samples.length === 0) return;
    const maxIndex = this.samples.length - 1;
    const clamped = clamp(step, 0, maxIndex);
    if (Math.abs(clamped - this.currentStep) < 0.0001) return;
    this.currentStep = clamped;

    const i0 = Math.floor(clamped);
    const i1 = Math.min(maxIndex, i0 + 1);
    const a = this.samples[i0];
    const b = this.samples[i1];

    // The guided storyboard switches from the bowl to the canyon at t=50s.
    // Rebuild the surface (and its trail) exactly when the sample says so.
    if (a.terrain !== this.profile.kind) {
      this.setTerrain(a.terrain);
      this.buildTrail();
    }

    const frac = clamped - i0;

    // A scripted reset teleports the car back to the start; snap instead of
    // dragging it across the whole map in a quarter second.
    const teleport = Math.hypot(b.x - a.x, b.y - a.y) > 2;
    const mix = teleport ? (frac >= 0.5 ? 1 : 0) : frac;
    const status = mix < 0.5 ? a.status : b.status;
    const px = a.x + (b.x - a.x) * mix;
    const py = a.y + (b.y - a.y) * mix;

    const worldX = px * COORD_SCALE;
    const worldZ = py * COORD_SCALE;
    const rawHeight = this.profile.height(px, py);
    let worldY = Number.isFinite(rawHeight) ? rawHeight * HEIGHT_SCALE + 0.02 : 0.02;
    if (status === 'diverged') {
      worldY = Math.max(3.4, Math.min(9, worldY));
    }

    this.car.position.set(worldX, worldY, worldZ);

    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const [gx, gy] = this.profile.gradient(px, py);
    let yaw: number;
    if (Math.hypot(dx, dz) > 1e-4) {
      yaw = Math.atan2(dx, dz);
    } else {
      yaw = Math.atan2(-gx, -gy);
    }

    if (status === 'diverged') {
      this.car.rotation.z = 0.6;
      this.car.rotation.x = -0.4;
    } else {
      this.car.rotation.set(0, yaw, 0);
      // Sit on the slope: tilt the car along the terrain gradient so wheels
      // don't float on steep walls. Damped — full physical tilt reads as a
      // rollover on this stylised 45° bowl rim; a hint of tilt is enough.
      const slopeScale = HEIGHT_SCALE * COORD_SCALE;
      const forwardSlope = (gx * Math.sin(yaw) + gy * Math.cos(yaw)) * slopeScale;
      const sideSlope = (gx * Math.cos(yaw) - gy * Math.sin(yaw)) * slopeScale;
      this.car.rotation.x = clamp(-Math.atan(forwardSlope) * 0.55, -0.2, 0.2);
      this.car.rotation.z = clamp(Math.atan(sideSlope) * 0.55, -0.2, 0.2);
    }

    const bob = status === 'oscillating' ? 0.03 * Math.sin(this.elapsed * 14) : 0;
    this.car.position.y += bob;

    // Event-driven feedback (doc §6.8: no extra decorative loops): the goal
    // flag brightens while the car actually sits near the valley bottom.
    const minDist = Math.hypot(px - this.profile.minimum[0], py - this.profile.minimum[1]);
    this.atMinimum = minDist < 1.1 && status !== 'diverged';

    if (this.trail && this.visibleAtStep.length > 0) {
      const count = this.visibleAtStep[Math.min(maxIndex, Math.ceil(clamped))] ?? 0;
      this.trail.geometry.instanceCount = Math.max(0, count);
      const pointAt = (this.trailPoints?.userData.pointVisibleAt as number[] | undefined)?.[
        Math.min(maxIndex, Math.ceil(clamped))
      ];
      this.trailPoints?.geometry.setDrawRange(0, Math.max(0, pointAt ?? 0));
    }

    if (this.carBody) {
      const material = this.carBody.material as THREE.MeshLambertMaterial;
      material.emissiveIntensity =
        this.hovered || this.focused || this.dragging ? 0.26 : this.reduceMotion ? 0 : 0.05;
    }
  }

  update(dt: number, time: number): void {
    this.elapsed += dt;
    this.director.update(time, dt);
    if (this.ghostLrs && this.ghostGroup.visible) this.stepGhosts(dt);

    // LineMaterial expands lines in screen space; it must know the viewport.
    if (this.trailMaterial) {
      const size = this.manager.renderer.getSize(new THREE.Vector2());
      this.trailMaterial.resolution.set(size.x, size.y);
    }

    // Eased goal-flag glow: state-driven, not a running loop.
    const targetGlow = this.atMinimum || this.focused ? 1 : this.hovered ? 0.35 : 0;
    this.flagGlow += (targetGlow - this.flagGlow) * Math.min(1, dt * 4.5);
    if (this.flagGlowMesh) {
      const glowMaterial = this.flagGlowMesh.material as THREE.MeshBasicMaterial;
      glowMaterial.opacity = 0.14 + 0.4 * this.flagGlow;
      this.flagGlowMesh.scale.setScalar(1 + 0.25 * this.flagGlow);
    }
    if (this.flagCloth) {
      const clothMaterial = this.flagCloth.material as THREE.MeshLambertMaterial;
      clothMaterial.emissiveIntensity = 0.22 + 0.85 * this.flagGlow;
    }

    const idle = this.elapsed - this.lastInteraction > 3;
    const breathing = idle && !this.reduceMotion;
    const pulse = breathing ? 1 + 0.055 * Math.sin((this.elapsed * Math.PI * 2) / 2.4) : 1;
    this.halo.scale.setScalar(pulse);
    const material = this.halo.material as THREE.MeshBasicMaterial;
    material.opacity = breathing ? 0.24 + 0.1 * (0.5 + 0.5 * Math.sin((this.elapsed * Math.PI * 2) / 2.4)) : 0.22;
    material.color.set(
      this.focused ? '#f2b75b' : this.theme === 'light' ? '#a9660f' : '#e6a23c',
    );

    if (this.dust && !this.reduceMotion) {
      const attribute = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
      const array = attribute.array as Float32Array;
      for (let i = 0; i < array.length; i += 3) {
        array[i + 1] += dt * 0.06;
        if (array[i + 1] > 7) array[i + 1] = 0.2;
      }
      attribute.needsUpdate = true;
      this.dust.rotation.y += dt * 0.006;
    }
  }

  /* -------------------------------------------------------------------- theme */

  applyTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    const light = theme === 'light';
    this.manager.setBackdrop(light ? '#e9eae4' : '#0b0e12', light ? 52 : 48, light ? 112 : 96);
    this.floor?.applyTheme(theme);

    const hemi = this.root.getObjectByName('hemi') as THREE.HemisphereLight | undefined;
    if (hemi) {
      hemi.color.set(light ? '#ffffff' : '#dfe7ff');
      hemi.groundColor.set(light ? '#c9cbc2' : '#262b32');
      hemi.intensity = light ? 0.9 : 0.58;
    }
    const key = this.root.getObjectByName('key') as THREE.DirectionalLight | undefined;
    if (key) key.intensity = light ? 1.8 : 1.85;
    const fill = this.root.getObjectByName('fill') as THREE.DirectionalLight | undefined;
    if (fill) fill.intensity = light ? 0.3 : 0.45;

    if (this.plinth) {
      (this.plinth.material as THREE.MeshLambertMaterial).color.set(light ? '#dedfd8' : '#1a222c');
    }
    const edge = this.root.getObjectByName('plinth-edge') as THREE.LineSegments | undefined;
    if (edge) (edge.material as THREE.LineBasicMaterial).color.set(light ? '#b9bcb2' : '#46525f');

    if (this.dust) {
      (this.dust.material as THREE.PointsMaterial).color.set(light ? '#7c857f' : '#9fb0c0');
      (this.dust.material as THREE.PointsMaterial).opacity = light ? 0.3 : 0.42;
    }
    if (this.trailMaterial) {
      this.trailMaterial.color.set(light ? COLORS.accentLight : COLORS.accent);
    }
    if (this.trailPoints) {
      (this.trailPoints.material as THREE.PointsMaterial).color.set(
        light ? COLORS.accentLight : COLORS.accent,
      );
    }
  }

  setShots(shots: Shot[]): void {
    this.director.setShots(shots);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    this.director.setReduceMotion(value);
  }

  resumeDirector(): void {
    this.director.resume();
    this.callbacks.onCameraYield(false);
  }

  getCarParam(): [number, number] {
    if (this.currentStep < 0 || this.samples.length === 0) return this.profile.start;
    const index = Math.min(
      this.samples.length - 1,
      Math.max(0, Math.round(this.currentStep)),
    );
    const sample = this.samples[index];
    return [sample.x, sample.y];
  }

  /**
   * Downhill "wind field": one short stroke per grid cell pointing along
   * -∇loss, brightness following steepness. Turns the terrain from a picture
   * into an explanation — the learner can SEE why the car turns where it does.
   */
  setGradientField(visible: boolean): void {
    this.fieldVisible = visible;
    this.fieldGroup.visible = visible;
    if (visible && this.fieldGroup.children.length === 0) this.buildGradientField();
    this.lastInteraction = this.elapsed;
  }

  private buildGradientField(): void {
    for (const child of [...this.fieldGroup.children]) {
      this.fieldGroup.remove(child);
      const line = child as THREE.LineSegments;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }

    const grid = 15;
    const span = this.profile.range * 2;
    const cell = span / grid;
    const vertices: number[] = [];
    const colors: number[] = [];
    const hot = new THREE.Color('#f4b95e');
    const cold = new THREE.Color('#5b6b7a');
    const tmp = new THREE.Color();

    for (let iy = 0; iy <= grid; iy += 1) {
      for (let ix = 0; ix <= grid; ix += 1) {
        const px = -this.profile.range + ix * cell;
        const py = -this.profile.range + iy * cell;
        const [gx, gy] = this.profile.gradient(px, py);
        const mag = Math.hypot(gx, gy);
        if (!Number.isFinite(mag) || mag < 0.1) continue;

        const strength = Math.min(1, mag / 2.6);
        const length = (0.22 + strength * 0.66) * COORD_SCALE * 0.34;
        const ux = (-gx / mag) * length;
        const uy = (-gy / mag) * length;

        const x0 = px * COORD_SCALE;
        const z0 = py * COORD_SCALE;
        const y0 = this.profile.height(px, py) * HEIGHT_SCALE + 0.05;
        const x1 = (px + ux / COORD_SCALE) * COORD_SCALE;
        const z1 = (py + uy / COORD_SCALE) * COORD_SCALE;
        const y1 = this.profile.height(px + ux / COORD_SCALE, py + uy / COORD_SCALE) * HEIGHT_SCALE + 0.05;

        vertices.push(x0, y0, z0, x1, y1, z1);
        tmp.copy(cold).lerp(hot, 0.25 + strength * 0.75);
        colors.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b);
      }
    }

    if (vertices.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 });
    const segments = new THREE.LineSegments(geometry, material);
    segments.renderOrder = 2;
    this.fieldGroup.add(segments);
  }

  /**
   * Multi-learning-rate ghost balls: real SGD on this very terrain, stepped
   * live in update(). The user's own cart keeps its scripted/manual run —
   * the ghosts answer "what would happen at another η, same start?".
   */
  setGhostLrs(lrs: number[] | null): void {
    this.ghostLrs = lrs;
    this.rebuildGhosts();
    this.lastInteraction = this.elapsed;
  }

  private rebuildGhosts(): void {
    for (const ghost of this.ghosts) {
      this.ghostGroup.remove(ghost.mesh);
      this.ghostGroup.remove(ghost.trail);
      ghost.mesh.geometry.dispose();
      (ghost.mesh.material as THREE.Material).dispose();
      ghost.trail.geometry.dispose();
      (ghost.trail.material as THREE.Material).dispose();
    }
    this.ghosts = [];
    if (!this.ghostLrs || this.ghostLrs.length === 0) return;

    const palette = ['#2cd4e0', '#a78bfa', '#5b8cff'];
    this.ghostLrs.forEach((lr, index) => {
      const geometry = new THREE.SphereGeometry(0.26, 18, 14);
      const material = studyPaint('signal', {
        color: palette[index % palette.length],
        emissive: new THREE.Color(palette[index % palette.length]),
        emissiveIntensity: 0.25,
      });
      const mesh = new THREE.Mesh(geometry, material);

      const maxPoints = 320;
      const positions = new Float32Array(maxPoints * 3);
      const trailGeometry = new THREE.BufferGeometry();
      trailGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      trailGeometry.setDrawRange(0, 0);
      const trailMaterial = new THREE.LineBasicMaterial({
        color: palette[index % palette.length],
        transparent: true,
        opacity: 0.55,
      });
      const trail = new THREE.Line(trailGeometry, trailMaterial);

      this.ghostGroup.add(mesh, trail);
      this.ghosts.push({
        mesh,
        trail,
        positions,
        count: 0,
        lr,
        x: this.profile.start[0],
        y: this.profile.start[1],
        done: false,
      });
    });
    this.placeGhosts(true);
  }

  /** Terrain changed (or ghosts reset): back to the profile start. */
  private resetGhosts(): void {
    for (const ghost of this.ghosts) {
      ghost.x = this.profile.start[0];
      ghost.y = this.profile.start[1];
      ghost.count = 0;
      ghost.done = false;
      ghost.trail.geometry.setDrawRange(0, 0);
    }
    this.ghostTimer = 0;
    this.placeGhosts(true);
  }

  private placeGhosts(seedTrail: boolean): void {
    for (const ghost of this.ghosts) {
      const wx = ghost.x * COORD_SCALE;
      const wz = ghost.y * COORD_SCALE;
      const wy = this.profile.height(ghost.x, ghost.y) * HEIGHT_SCALE + 0.26;
      ghost.mesh.position.set(wx, wy, wz);
      if (seedTrail) {
        ghost.positions[0] = wx;
        ghost.positions[1] = this.profile.height(ghost.x, ghost.y) * HEIGHT_SCALE + 0.05;
        ghost.positions[2] = wz;
        ghost.count = 1;
        ghost.trail.geometry.setDrawRange(0, 1);
      }
    }
  }

  private stepGhosts(dt: number): void {
    if (!this.ghostLrs || this.ghosts.length === 0) return;
    this.ghostTimer += dt;
    const interval = 0.11; // ≈9 SGD steps per second, lively but readable
    while (this.ghostTimer >= interval) {
      this.ghostTimer -= interval;
      for (const ghost of this.ghosts) {
        if (ghost.done) continue;
        const [gx, gy] = this.profile.gradient(ghost.x, ghost.y);
        const mag = Math.hypot(gx, gy);
        if (!Number.isFinite(mag) || mag < 0.08) {
          ghost.done = true;
          continue;
        }
        ghost.x -= ghost.lr * gx;
        ghost.y -= ghost.lr * gy;
        // Diverged: clamp to the plateau edge and stop — the visual is " flew out".
        const limit = this.profile.range * 1.15;
        if (!Number.isFinite(ghost.x) || !Number.isFinite(ghost.y) || Math.hypot(ghost.x, ghost.y) > limit) {
          ghost.x = Math.max(-limit, Math.min(limit, ghost.x));
          ghost.y = Math.max(-limit, Math.min(limit, ghost.y));
          ghost.done = true;
        }
        const wx = ghost.x * COORD_SCALE;
        const wz = ghost.y * COORD_SCALE;
        const wy = this.profile.height(ghost.x, ghost.y) * HEIGHT_SCALE + 0.26;
        ghost.mesh.position.set(wx, wy, wz);

        if (ghost.count < ghost.positions.length / 3) {
          const i = ghost.count * 3;
          ghost.positions[i] = wx;
          ghost.positions[i + 1] = this.profile.height(ghost.x, ghost.y) * HEIGHT_SCALE + 0.05;
          ghost.positions[i + 2] = wz;
          ghost.count += 1;
          ghost.trail.geometry.setDrawRange(0, ghost.count);
          (ghost.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        }
      }
    }
  }

  setCarFocused(value: boolean): void {
    this.focused = value;
    this.lastInteraction = this.elapsed;
  }

  /* ------------------------------------------------------------------- events */

  private bindEvents(): void {
    const container = this.manager.container;
    container.addEventListener('pointerdown', this.onPointerDown, true);
    container.addEventListener('pointermove', this.onPointerMove);
    container.addEventListener('pointerleave', this.onPointerLeave);
    container.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private toNdc(event: PointerEvent): void {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  private carHit(event: PointerEvent): boolean {
    this.toNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.manager.camera);
    const hits = this.raycaster.intersectObject(this.hitMesh, false);
    return hits.length > 0;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      this.director.yield();
      this.callbacks.onCameraYield(true);
      return;
    }
    if (!this.carHit(event)) {
      this.director.yield();
      this.callbacks.onCameraYield(true);
      return;
    }

    event.stopPropagation();
    event.preventDefault();
    this.dragging = true;
    this.lastInteraction = this.elapsed;
    this.director.yield();
    this.callbacks.onCameraYield(true);
    this.manager.controls.enabled = false;
    this.dragPoint = null;

    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onDragEnd, { once: true });
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.dragging) return;
    const hit = this.carHit(event);
    if (hit === this.hovered) return;
    this.hovered = hit;
    this.manager.renderer.domElement.style.cursor = hit ? 'grab' : 'default';
    if (hit) {
      const rect = this.manager.container.getBoundingClientRect();
      this.lastInteraction = this.elapsed;
      this.callbacks.onHover({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    } else {
      this.callbacks.onHover(null);
    }
  };

  private onPointerLeave = (): void => {
    if (this.dragging) return;
    this.hovered = false;
    this.manager.renderer.domElement.style.cursor = 'default';
    this.callbacks.onHover(null);
  };

  private onWheel = (): void => {
    this.director.yield();
    this.callbacks.onCameraYield(true);
  };

  private onDragMove = (event: PointerEvent): void => {
    if (!this.dragging || !this.terrainMesh) return;
    this.toNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.manager.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh, false);
    if (hits.length === 0) return;
    const point = hits[0].point;
    const px = clamp(point.x / COORD_SCALE, -this.profile.range, this.profile.range);
    const py = clamp(point.z / COORD_SCALE, -this.profile.range, this.profile.range);
    this.dragPoint = [px, py];

    const height = this.profile.height(px, py);
    // A slight lift while dragging: the car reads as "picked up", not glued.
    this.car.position.set(px * COORD_SCALE, height * HEIGHT_SCALE + 0.16, py * COORD_SCALE);
    this.manager.renderer.domElement.style.cursor = 'grabbing';
    const rect = this.manager.container.getBoundingClientRect();
    this.callbacks.onDrag?.({
      x: px,
      y: py,
      loss: height,
      sx: event.clientX - rect.left,
      sy: event.clientY - rect.top,
    });
  };

  private onDragEnd = (): void => {
    window.removeEventListener('pointermove', this.onDragMove);
    this.dragging = false;
    this.manager.controls.enabled = true;
    this.manager.renderer.domElement.style.cursor = this.hovered ? 'grab' : 'default';
    this.lastInteraction = this.elapsed;
    this.callbacks.onDrag?.(null);
    if (this.dragPoint) {
      const point = this.dragPoint;
      this.dragPoint = null;
      this.callbacks.onDrop(point);
    }
  };

  dispose(): void {
    const container = this.manager.container;
    container.removeEventListener('pointerdown', this.onPointerDown, true);
    container.removeEventListener('pointermove', this.onPointerMove);
    container.removeEventListener('pointerleave', this.onPointerLeave);
    container.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pointermove', this.onDragMove);
    // Geometry/material disposal is handled by Scene3DManager when it tears
    // down the whole scene; removing the root first would orphan them.
  }
}
