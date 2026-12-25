import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { reliefMaterial } from '@/world/render/painterly/relief';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TERRAINS, type TerrainProfile } from '@/scene3d/scenes/lossTerrain/terrain';
import { simulateManual, sampleAt } from '@/scene3d/scenes/lossTerrain/simulation';
import type { WorldIslandDef } from '@/world/graph/worldContent';
import type { TerrainKind } from '@/shared/types';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import { createBrushedBronzeMaterial, createWeatheredStoneMaterial } from '@/world/render/pbrMaterials';
import { buildHoloBeacon, buildOrbitalPlatform, type OrbitalDeckHandle, type SpireBeaconHandle } from './orbitalPlatform';

/**
 * Sci-Fi Orbital Terrain Proving Ground (1.2 Bowl / 1.3 Canyon / 1.5 Basins / 2.7 Plateau).
 *
 * Houses the real analytic mathematical loss landscape inside a massive armored
 * octagonal orbital containment ring with underside anti-grav plasma thrusters,
 * glowing holographic elevation contour lines (`fwidth` emissive shader), a
 * gleaming sci-fi hover-rover aligned to the real gradient & surface normal,
 * a luminous 3D plasma trajectory tube, and a pulsing emerald singularity goal gate.
 */

const REPLAY_SECONDS = 14;
const FLOOR_Y = 2.0;
const RELIEF_H = 8.8;

export interface IslandOptions {
  def: WorldIslandDef;
  theme: 'light' | 'dark';
  reduceMotion: boolean;
}

export class LossIslandNode {
  readonly group = new THREE.Group();
  readonly id: string;
  readonly labelAnchor = new THREE.Vector3();

  private def: WorldIslandDef;
  private reduceMotion: boolean;
  private platform!: OrbitalDeckHandle;
  private terrainMesh!: THREE.Mesh;
  private terrainMaterial!: THREE.MeshLambertMaterial;
  private cart!: THREE.Group;
  private goalGroup!: THREE.Group;
  private goalRings: THREE.Mesh[] = [];
  private beacon!: SpireBeaconHandle;
  private trailMesh!: THREE.Mesh;
  private trailMaterial!: THREE.MeshLambertMaterial;

  private replay: ReturnType<typeof simulateManual>;
  private clock = 0;
  private minH = 0;
  private maxH = 100;
  private surfaceRadius: number;

  private tmpNormal = new THREE.Vector3();
  private tmpForward = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpBasis = new THREE.Matrix4();

  private get terrainKind(): TerrainKind {
    return this.def.terrain ?? 'canyon';
  }

  constructor(options: IslandOptions) {
    this.def = options.def;
    this.id = options.def.id;
    this.reduceMotion = options.reduceMotion;
    this.surfaceRadius = this.def.size * 0.58;

    this.group.name = this.def.id;
    const groundY = sampleContinentHeight(this.def.position[0], this.def.position[2]);
    this.group.position.set(this.def.position[0], groundY, this.def.position[2]);

    const profile = TERRAINS[this.terrainKind];
    this.computeHeightBounds(profile);
    this.replay = simulateManual({
      terrain: this.terrainKind,
      lr: this.terrainKind === 'canyon' ? 0.055 : 0.08,
      momentum: 0.82,
      start: profile.start,
    });

    // Armored octagonal orbital platform ring cradling the holographic terrain
    this.platform = buildOrbitalPlatform({
      radius: this.surfaceRadius * 1.16,
      accent: this.def.accent,
      sectorId: this.def.sectorId,
      dockAngle: 0.58,
      sides: 8,
      edgeGround: (x, z) => sampleContinentHeight(this.group.position.x + x, this.group.position.z + z) - groundY,
    });
    this.group.add(this.platform.group);

    this.buildTerrain(profile);
    this.buildOrbitalPylons(profile);
    this.buildRover();
    this.buildGoalGate(profile);
    this.buildTrail(profile);

    this.beacon = buildHoloBeacon(24, 0.92, this.def.accent);
    const minPos = this.paramToLocal(profile.minimum[0], profile.minimum[1], profile);
    this.beacon.group.position.set(minPos.x, minPos.y, minPos.z);
    this.group.add(this.beacon.group);

    this.updateLabelAnchor();
    this.tagForPicking();
    this.applyTheme(options.theme);
    this.placeRoverAt(0);
  }

  private computeHeightBounds(profile: TerrainProfile): void {
    let lo = Infinity;
    let hi = -Infinity;
    const steps = 40;
    for (let i = 0; i <= steps; i += 1) {
      const x = -profile.range + (2 * profile.range * i) / steps;
      for (let j = 0; j <= steps; j += 1) {
        const y = -profile.range + (2 * profile.range * j) / steps;
        if (Math.hypot(x, y) > profile.range * 1.04) continue;
        const h = profile.height(x, y);
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    }
    this.minH = lo;
    this.maxH = Math.max(hi, lo + 0.01);
  }

  private lossToY(rawLoss: number): number {
    const t = THREE.MathUtils.clamp((rawLoss - this.minH) / (this.maxH - this.minH), 0, 1);
    return FLOOR_Y + Math.pow(t, 0.78) * RELIEF_H;
  }

  private paramToLocal(px: number, py: number, profile: TerrainProfile): THREE.Vector3 {
    const scale = this.surfaceRadius / profile.range;
    return new THREE.Vector3(px * scale, this.lossToY(profile.height(px, py)), py * scale);
  }

  private surfaceNormalAt(px: number, py: number, profile: TerrainProfile, out: THREE.Vector3): THREE.Vector3 {
    const eps = 0.08;
    const scale = this.surfaceRadius / profile.range;
    const hx1 = this.lossToY(profile.height(px + eps, py));
    const hx0 = this.lossToY(profile.height(px - eps, py));
    const hz1 = this.lossToY(profile.height(px, py + eps));
    const hz0 = this.lossToY(profile.height(px, py - eps));
    return out.set(-(hx1 - hx0) / (2 * eps * scale), 1, -(hz1 - hz0) / (2 * eps * scale)).normalize();
  }

  private buildTerrain(profile: TerrainProfile): void {
    const segments = 76;
    const geometry = new THREE.PlaneGeometry(2, 2, segments, segments);
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const apron = new Float32Array(pos.count);

    // Sleek dark obsidian-basalt & deep oceanic-slate holographic topographic relief (kills terracotta flowerpot!)
    const lowCol = new THREE.Color('#09131f');
    const midCol = new THREE.Color('#132436');
    const warmCol = new THREE.Color('#233a52');
    const peakCol = new THREE.Color('#3b5873');
    const rimCol = new THREE.Color('#141c28');
    const tmp = new THREE.Color();

    const innerFrac = 0.84;
    const outerR = this.surfaceRadius * 1.12;

    for (let i = 0; i < pos.count; i += 1) {
      const u = pos.getX(i);
      const v = pos.getZ(i);
      const dx = u * Math.sqrt(Math.max(0, 1 - v * v * 0.5));
      const dz = v * Math.sqrt(Math.max(0, 1 - u * u * 0.5));
      const r = Math.hypot(dx, dz);

      const wx = r <= innerFrac
        ? (dx / innerFrac) * this.surfaceRadius
        : dx * (this.surfaceRadius / innerFrac + (outerR - this.surfaceRadius / innerFrac) * ((r - innerFrac) / (1 - innerFrac)));
      const wz = r <= innerFrac
        ? (dz / innerFrac) * this.surfaceRadius
        : dz * (this.surfaceRadius / innerFrac + (outerR - this.surfaceRadius / innerFrac) * ((r - innerFrac) / (1 - innerFrac)));

      const paramR = Math.min(r / innerFrac, 1.0);
      const dirX = r > 1e-5 ? dx / r : 0;
      const dirZ = r > 1e-5 ? dz / r : 0;
      const px = THREE.MathUtils.clamp(dirX * paramR * profile.range, -profile.range, profile.range);
      const pz = THREE.MathUtils.clamp(dirZ * paramR * profile.range, -profile.range, profile.range);

      const rawLoss = profile.height(px, pz);
      const k = THREE.MathUtils.clamp((rawLoss - this.minH) / (this.maxH - this.minH), 0, 1);
      const surfY = this.lossToY(rawLoss);

      let y: number;
      if (r <= innerFrac) {
        y = surfY;
      } else {
        // Beveled armored containment wall dropping cleanly into the orbital deck!
        const t = (r - innerFrac) / Math.max(1 - innerFrac, 0.001);
        apron[i] = t;
        const drop = Math.pow(t, 1.3);
        y = THREE.MathUtils.lerp(surfY, this.platform.deckY - 0.1, drop);
      }

      pos.setXYZ(i, wx, y, wz);

      if (r <= innerFrac * 1.02) {
        if (k < 0.35) tmp.lerpColors(lowCol, midCol, k / 0.35);
        else if (k < 0.72) tmp.lerpColors(midCol, warmCol, (k - 0.35) / 0.37);
        else tmp.lerpColors(warmCol, peakCol, (k - 0.72) / 0.28);
      } else {
        const edgeT = THREE.MathUtils.clamp((r - innerFrac) / (1 - innerFrac), 0, 1);
        tmp.lerpColors(warmCol, rimCol, Math.pow(edgeT, 0.55));
      }

      const ao = 0.72 + 0.28 * THREE.MathUtils.clamp((y - 1.2) / (FLOOR_Y + RELIEF_H), 0, 1);
      colors[i * 3] = tmp.r * ao;
      colors[i * 3 + 1] = tmp.g * ao;
      colors[i * 3 + 2] = tmp.b * ao;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    geometry.setAttribute('apron', new THREE.BufferAttribute(apron, 1));
    this.terrainMaterial = reliefMaterial(this.surfaceRadius, this.def.accent);

    this.terrainMesh = new THREE.Mesh(geometry, this.terrainMaterial);
    this.terrainMesh.name = 'island-terrain';
    this.terrainMesh.castShadow = true;
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);
  }

  /** Sculpted basalt-and-bronze observatory projector buttresses framing the loss bowl. */
  private buildOrbitalPylons(profile: TerrainProfile): void {
    const stoneMat = createWeatheredStoneMaterial('#96a4b6');
    const bronzeMat = createBrushedBronzeMaterial('#cfa870');
    const glowMat = new THREE.MeshLambertMaterial({
      color: this.def.accent,
      emissive: this.def.accent,
      emissiveIntensity: 1.8,
    });
    // Join each buttress to its own point on the contour. The top course
    // tracks the real profile even on the low side of an asymmetric basin.
    const outer = this.surfaceRadius * 1.12;
    const deck = this.platform.deckY;
    const groups = new Map<THREE.Material,THREE.BufferGeometry[]>();
    for (let i=0; i<18; i++) {
      const a = i*Math.PI/9, x = Math.cos(a), z = Math.sin(a);
      const crown = this.lossToY(profile.height(x*profile.range,z*profile.range));
      const hero = i%3===0;
      const add = (mat:THREE.Material, g:THREE.BufferGeometry, r:number, y:number) => {
        g.translate(r,y,0).rotateY(-a);
        if (!groups.has(mat)) groups.set(mat,[]);
        groups.get(mat)!.push(g.index ? g.toNonIndexed() : g);
      };
      const span = crown-deck;
      if (span > 1.4) {
        const dr = outer-this.surfaceRadius;
        const rib = new THREE.BoxGeometry(.62, Math.hypot(dr,span), hero ? .85 : .49);
        rib.rotateZ(Math.atan2(dr,span));
        add(stoneMat, rib, outer-dr*.5+.12, (crown+deck)*.5-.08);
        add(bronzeMat, new THREE.BoxGeometry(.84,.19,hero ? 1.02 : .68),
          this.surfaceRadius+.22,crown-.13);
        add(stoneMat, new THREE.BoxGeometry(.91,.33,hero ? 1.14 : .78),
          this.surfaceRadius+.29,crown-.39);
      }
      const width = hero ? 1.08 : .66;
      add(stoneMat, new THREE.CylinderGeometry(width*.76,width,1.25,8),outer,deck+.49);
      add(bronzeMat, new THREE.CylinderGeometry(width*.86,width*.86,.15,8),outer,deck+1.13);
      if (hero) {
        const height = Math.max(2.2,span*.53);
        add(stoneMat,new THREE.CylinderGeometry(.39,.64,height,8),outer+.14,deck+1.2+height*.5);
        add(bronzeMat,new THREE.CylinderGeometry(.55,.43,.32,8),outer+.14,deck+1.28+height);
        add(glowMat,new THREE.OctahedronGeometry(.29).scale(1,1.72,1),outer+.14,deck+1.78+height);
      }
    }
    for (const [mat,parts] of groups) {
      const mesh = new THREE.Mesh(mergeGeometries(parts)!,mat);
      mesh.castShadow = mesh.receiveShadow = mat !== glowMat;
      mesh.name = 'survey-abutments';
      this.group.add(mesh);
      parts.forEach(part => part.dispose());
    }
  }

  /** Armored Sci-Fi Hover-Rover with glowing plasma thrusters and twin headlights. */
  private buildRover(): void {
    this.cart = new THREE.Group();
    this.cart.name = 'island-cart';

    const hull = new THREE.Mesh(
      new RoundedBoxGeometry(1.05, 0.36, 1.55, 3, 0.1),
      new THREE.MeshLambertMaterial({ color: '#e6eef8' }),
    );
    hull.position.y = 0.48;
    hull.castShadow = true;

    const canopy = new THREE.Mesh(
      new RoundedBoxGeometry(0.72, 0.32, 0.75, 3, 0.09),
      new THREE.MeshLambertMaterial({
        color: '#38e2f0',
        emissive: '#14849c',
        emissiveIntensity: 0.85,
      }),
    );
    canopy.position.set(0, 0.72, -0.08);

    const thrusterMat = new THREE.MeshLambertMaterial({
      color: '#ffdf9e',
      emissive: '#f2a63b',
      emissiveIntensity: 2.2,
    });
    const padGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.14, 12);
    for (const [px, pz] of [
      [-0.56, 0.48],
      [0.56, 0.48],
      [-0.56, -0.48],
      [0.56, -0.48],
    ]) {
      const pod = new THREE.Mesh(padGeo, new THREE.MeshLambertMaterial({ color: '#1e2736' }));
      pod.position.set(px, 0.32, pz);
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.06, 10), thrusterMat);
      glow.position.set(px, 0.23, pz);
      this.cart.add(pod, glow);
    }

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.08, 0.08), thrusterMat);
    visor.position.set(0, 0.48, 0.78);

    this.cart.add(hull, canopy, visor);
    this.cart.scale.setScalar(1.25);
    this.group.add(this.cart);
  }

  /** Pulsing emerald singularity goal gate marking the true global minimum. */
  private buildGoalGate(profile: TerrainProfile): void {
    this.goalGroup = new THREE.Group();
    this.goalGroup.name = 'island-flag';
    this.goalGroup.position.copy(this.paramToLocal(profile.minimum[0], profile.minimum[1], profile));

    const goalMat = new THREE.MeshLambertMaterial({
      color: '#7ef7c4',
      emissive: '#34d399',
      emissiveIntensity: 2.2,
    });
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.35, 0.24, 8),
      new THREE.MeshLambertMaterial({ color: '#1c2638' }),
    );
    pad.position.y = 0.1;

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), goalMat);
    crystal.position.y = 1.95;

    this.goalRings = [];
    for (let i = 0; i < 2; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15 + i * 0.32, 0.055, 8, 32), goalMat);
      ring.position.y = 1.95;
      ring.rotation.x = i === 0 ? Math.PI / 3 : -Math.PI / 3;
      this.goalRings.push(ring);
      this.goalGroup.add(ring);
    }

    this.goalGroup.add(pad, crystal);
    this.group.add(this.goalGroup);
  }

  private buildTrail(profile: TerrainProfile): void {
    const rawPts: THREE.Vector3[] = [];
    for (const sample of this.replay.samples) {
      if (!Number.isFinite(sample.loss)) break;
      const p = this.paramToLocal(sample.x, sample.y, profile);
      p.y += 0.32;
      if (rawPts.length === 0 || rawPts[rawPts.length - 1].distanceToSquared(p) > 0.04) {
        rawPts.push(p);
      }
    }
    const pts = rawPts.length >= 2 ? rawPts : [new THREE.Vector3(0, 2.5, 0), new THREE.Vector3(0.5, 2.5, 0.5)];
    const curve = new THREE.CatmullRomCurve3(pts);
    this.trailMaterial = new THREE.MeshLambertMaterial({
      color: '#ffe29c',
      emissive: '#f2a63b',
      emissiveIntensity: 1.85,
    });
    this.trailMesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.min(120, pts.length * 3), 0.14, 8, false),
      this.trailMaterial,
    );
    this.trailMesh.name = 'island-trail';
    this.group.add(this.trailMesh);
  }

  private updateLabelAnchor(): void {
    this.labelAnchor.set(
      this.group.position.x,
      this.group.position.y + FLOOR_Y + RELIEF_H + 4.4,
      this.group.position.z,
    );
  }

  private tagForPicking(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.userData.islandId = this.def.id;
    });
  }

  private placeRoverAt(stepFloat: number): void {
    const sample = sampleAt(this.replay.samples, stepFloat);
    const profile = TERRAINS[this.terrainKind];
    const px = Number.isFinite(sample.loss) ? sample.x : profile.start[0];
    const py = Number.isFinite(sample.loss) ? sample.y : profile.start[1];
    this.cart.position.copy(this.paramToLocal(px, py, profile));

    const normal = this.surfaceNormalAt(px, py, profile, this.tmpNormal);
    const [gx, gy] = profile.gradient(px, py);
    const gLen = Math.hypot(gx, gy);
    if (gLen > 0.001) this.tmpForward.set(-gx / gLen, 0, -gy / gLen);
    else this.tmpForward.set(0, 0, 1);
    this.tmpRight.crossVectors(normal, this.tmpForward).normalize();
    if (this.tmpRight.lengthSq() < 0.001) this.tmpRight.set(1, 0, 0);
    this.tmpForward.crossVectors(this.tmpRight, normal).normalize();
    this.tmpBasis.makeBasis(this.tmpRight, normal, this.tmpForward);
    this.cart.quaternion.setFromRotationMatrix(this.tmpBasis);
  }

  update(dt: number): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    this.platform.update(dt);
    const loopT = (this.clock % REPLAY_SECONDS) / REPLAY_SECONDS;
    this.placeRoverAt(loopT * (this.replay.samples.length - 1));
    this.beacon.setPulse(0.75 + Math.sin(this.clock * 1.4) * 0.25);
    this.goalRings.forEach((ring, i) => {
      ring.rotation.y += dt * (i === 0 ? 0.9 : -0.65);
      ring.rotation.z += dt * 0.35;
    });
  }

  approachView(): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
    const center = this.group.position.clone();
    const profile = TERRAINS[this.terrainKind];
    const minLocal = this.paramToLocal(profile.minimum[0], profile.minimum[1], profile);
    return {
      position: center.clone().add(new THREE.Vector3(24, 19, 28)),
      lookAt: center.clone().add(new THREE.Vector3(minLocal.x * 0.35, FLOOR_Y + 3.0, minLocal.z * 0.35)),
    };
  }

  setFocused(_focused: boolean, _anyFocus: boolean): void {}

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) this.placeRoverAt(0);
  }

  setCompleted(completed: boolean): void {
    const hex = completed ? '#34d399' : this.def.accent;
    this.beacon.setColor(hex);
    this.platform.setAccent(hex);
    this.trailMaterial.emissive.set(completed ? '#34d399' : '#f2a63b');
  }

  applyTheme(theme: 'light' | 'dark'): void {
    this.beacon.setGain(theme === 'light' ? 0.45 : 1.0);
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}
