import { createJoinery, markJoinery } from './painterly/joinery';
import { createCutStone } from './painterly/cutStone';
import { relicPaint } from './painterly/relic';
import { figurePaint } from './painterly/figure';
import { campCloth, campPennant } from './painterly/campCloth';
import { assembleTownDetails } from './townDetails';
import { assembleCampGarden } from './campGarden';
import { marketPaint } from './marketCraft';
import { assembleVillageTrades, type Footprint, type PlaceProp, type SceneryPart } from './villageTrades';
import { assemblePetHomes } from './parkCraft';
import { assembleWatersideLife } from './watersideLife';
import * as THREE from 'three';

import type { HeightAt } from './renderedGround';
import type { FrustumScheduler } from './FrustumScheduler';
import { sampleContinentHeight } from './macroTerrain';
import { CAMP_HOMES, LAKE_HOME, LODGE_DOOR, type LodgeSite } from './lodgeSites';
import { lodgePaint } from './painterly/lodgePaint';
import { assembleLodge } from './lodgeRoom';
import { nurseryWindow } from './lodgeWindow';
import { hillsideCraft } from './hillsideCraft';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { CampPaving } from './CampPaving';
import profiles from './campSurfaceProfiles.json';

function surfaceProfile(profile: (typeof profiles)[keyof typeof profiles]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(profile.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(profile.normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(profile.uvs, 2));
  return geometry;
}

const FULL_RIM = [0, 1, 2, 3];
const OPEN_BASE_RIM = [1, 2, 3];
const SIDE_RIM = [1, 3];
const WEST_EAVE = [3];
const EAST_EAVE = [1];

function beveledPanel(
  width: number, height: number, depth: number, bevel: number, rim = FULL_RIM, topHeights?: readonly [number, number],
): THREE.BufferGeometry {
  const edge = Math.min(bevel, width * 0.23, height * 0.23);
  const capLeft = topHeights ? topHeights[0] - height / 2 : height / 2;
  const capRight = topHeights ? topHeights[1] - height / 2 : height / 2;
  const position = [
    -width / 2, -height / 2, -depth / 2, width / 2, -height / 2, -depth / 2,
    width / 2, capRight, -depth / 2, -width / 2, capLeft, -depth / 2,
    -width / 2 + edge, -height / 2 + edge, depth / 2, width / 2 - edge, -height / 2 + edge, depth / 2,
    width / 2 - edge, capRight - edge, depth / 2, -width / 2 + edge, capLeft - edge, depth / 2,
  ];
  // Every panel is flat shaded. Emit the same two triangles per face
  // directly instead of allocating an indexed mesh and expanding it.
  const count = (1 + rim.length) * 6;
  const corners = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  let cursor = 0;
  const vertex = (id: number) => {
    const at = id * 3;
    corners[cursor * 3] = position[at];
    corners[cursor * 3 + 1] = position[at + 1];
    corners[cursor * 3 + 2] = position[at + 2];
    uv[cursor * 2] = position[at] / width + .5;
    uv[cursor * 2 + 1] = position[at + 1] / height + .5;
    ++cursor;
  };
  const face = (a: number, b: number, c: number, d: number) => {
    vertex(a); vertex(b); vertex(c);
    vertex(a); vertex(c); vertex(d);
  };
  face(4, 5, 6, 7);
  for (const i of rim) {
    const next = (i + 1) % 4;
    face(i, next, next + 4, i + 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Use one of eight boards and a crop inside it, with space for the last useful mip levels. */
function gableBacking(width: number, height: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -width * 0.5, 0, 0, width * 0.5, 0, 0, 0, height, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  geometry.computeVertexNormals();
  return geometry;
}

function cutTimber(radius: number, seed: number, detailed: boolean): THREE.BufferGeometry {
  const colors: number[] = [];
  const leanX = Math.sin(seed * 3.9) * radius * 0.29;
  const leanY = Math.cos(seed * 2.7) * radius * 0.16;
  const positions = [leanX, leanY, 0.013];
  const uvs = [0.48, 0.56];
  const indices: number[] = [];
  const segments = detailed ? 11 : 6;
  const rings = detailed ? [0.28, 0.42, 0.68, 0.79, 1] : [0.34, 0.57, 0.79, 1];
  const shades = detailed ? [1.30, 0.59, 1.21, 0.73, 1.12] : [1.30, 0.65, 1.17, 0.84];
  colors.push(1.29, 1.10, 0.85);
  for (let ring = 0; ring < rings.length; ring++) {
    const scale = rings[ring] + (1 - rings[ring]) * 0.12 * Math.sin(seed * 1.63 + ring * 1.63);
    const shade = shades[ring];
    for (let i = 0; i < segments; i++) {
      const angle = i * Math.PI * 2 / segments + seed * 0.67;
      const reach = radius * scale * (0.95 + Math.sin(angle * 3 + seed) * 0.072 + Math.sin(angle * 5 - seed) * 0.027);
      const x = Math.cos(angle) * reach + (1 - scale) * leanX;
      const y = Math.sin(angle) * reach * (0.82 + 0.10 * Math.cos(seed)) + (1 - scale) * leanY;
      const check = Math.max(0, Math.cos(angle - seed * 1.93)) ** 14 * scale * 0.34;
      positions.push(x, y, (ring % 2 === 0 ? 0.009 : 0.001) - check * 0.018);
      colors.push(shade - check, shade * 0.91 - check * 0.85, shade * 0.78 - check * 0.63);
      uvs.push(0.48 + x * 0.12, 0.56 + y * 0.12);
      const start = ring * segments + 1;
      const a = start + i;
      const b = start + (i + 1) % segments;
      if (ring === 0) indices.push(0, a, b);
      else indices.push(a - segments, a, b, a - segments, b, b - segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

type Finish = 'timber' | 'stone' | 'paving' | 'tile';

/** Keep dressed edges and joints legible when small relief is lost to texture filtering. */
function shadeProfile(geometry: THREE.BufferGeometry, finish: Finish, x: number, z: number, tint?: THREE.Color): void {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const height = Math.max(0.01, bounds.max.y - bounds.min.y);
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(positions.count * 3);
  const variation = finish === 'paving' || finish === 'tile'
    ? 0.89 + 0.10 * Math.sin(x * 8.2 + z * 5.7)
    : 0.95 + 0.052 * Math.sin(x * 13.4 + z * 9.6);

  for (let i = 0; i < positions.count; i++) {
    const up = normals.getY(i);
    const vertical = (positions.getY(i) - bounds.min.y) / height;
    let value: number;
    if (finish === 'timber') {
      const corner = Math.abs(normals.getX(i) * normals.getZ(i));
      const heel = THREE.MathUtils.lerp(0.69, 1.0, THREE.MathUtils.smoothstep(vertical, 0, 0.23));
      const overhang = 1 - THREE.MathUtils.smoothstep(vertical, 0.82, 1.0) * 0.072;
      value = heel * overhang * (0.96 + corner * 0.39 + Math.max(0, up) * 0.13);
    } else if (finish === 'tile') {
      value = 0.78 + 0.26 * Math.max(0, up);
    } else {
      const course = THREE.MathUtils.lerp(0.67, 1.0, THREE.MathUtils.smoothstep(vertical, 0, 0.78));
      const bevel = THREE.MathUtils.smoothstep(up, 0.02, 0.31) * (1 - THREE.MathUtils.smoothstep(up, 0.74, 0.99));
      value = course * (1.0 + bevel * 0.18);
    }
    const light = value * variation;
    colors[i * 3] = light * (tint?.r ?? 1);
    colors[i * 3 + 1] = light * (tint?.g ?? 1);
    colors[i * 3 + 2] = light * (tint?.b ?? 1);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// Instance initialization is the same on both paths. The token prevents the
// streaming factory from eagerly draining the generator in the constructor.
const DEFER = Symbol('defer settlement construction');

/** Camp patches contain only tightly packed float attributes. Copy their raw
 * streams in insertion order, rebasing lodge indices without expanding them.
 * No renderable geometry exists until this batch is complete. */
function* campBatch(parts: THREE.BufferGeometry[]): Generator<void, THREE.BufferGeometry> {
  let vertices = 0, indexCount = 0;
  for (const part of parts) {
    vertices += part.attributes.position.count;
    indexCount += part.index?.count ?? 0;
  }
  const indices = indexCount === 0 ? null : vertices > 65535
    ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  if (indices) {
    let base = 0, offset = 0;
    for (const part of parts) {
      const src = part.index!.array;
      for (let i = 0; i < src.length; ++i) {
        indices[offset++] = src[i] + base;
        if ((offset & 4095) === 0) yield;
      }
      base += part.attributes.position.count;
    }
  }
  const attributes: Record<string, THREE.BufferAttribute> = {};
  for (const [key, first] of Object.entries(parts[0].attributes)) {
    const out = new Float32Array(vertices * first.itemSize);
    let offset = 0, next = 16384;
    for (const part of parts) {
      const src = part.attributes[key].array;
      if (src.length > 16384) {
        for (let i = 0; i < src.length; i += 16384) {
          out.set(src.subarray(i, i + 16384), offset + i);
          yield;
        }
      } else out.set(src, offset);
      offset += src.length;
      if (offset >= next) {
        yield;
        next = offset + 16384;
      }
    }
    attributes[key] = new THREE.BufferAttribute(out, first.itemSize, first.normalized);
    yield;
  }

  // Match BufferGeometry.computeBoundingSphere's box midpoint and farthest
  // vertex. Break up both scans so a garden cannot monopolise a frame.
  const p = attributes.position.array;
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0; i < vertices; ++i) {
    box.expandByPoint(point.fromArray(p, i * 3));
    if ((i & 2047) === 2047) yield;
  }
  const sphere = new THREE.Sphere();
  box.getCenter(sphere.center);
  let maxRadiusSq = 0;
  for (let i = 0; i < vertices; ++i) {
    maxRadiusSq = Math.max(maxRadiusSq, point.fromArray(p, i * 3).distanceToSquared(sphere.center));
    if ((i & 2047) === 2047) yield;
  }
  sphere.radius = Math.sqrt(maxRadiusSq);
  const geometry = new THREE.BufferGeometry();
  if (indices) geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
  geometry.boundingSphere = sphere;
  return geometry;
}

/** Terrain-seated settlements with per-camp frustum-cullable batches. */
export class AdventureCommons {
  readonly group = new THREE.Group();
  readonly obstacles: {
    x: number; z: number; radius: number;
    top?: number; lodge?: { half: number; depth: number; floor: number };
    footing?: { halfX: number; halfZ: number };
  }[] = [];
  readonly lane = new CampPaving();
  readonly paving: { x: number; z: number; radius: number }[] = [];
  private readonly clusters: Array<{ group: THREE.Group; center: THREE.Vector3; radius: number }> = [];
  private readonly materials: THREE.Material[] = [];
  private readonly scenery: SceneryPart[] = [];
  private elapsed = 0;
  private disposed = false;

  constructor(visibleGround: HeightAt = sampleContinentHeight, softwareRendering = false, mode?: typeof DEFER) {
    this.group.name = 'echo-isles-settlements';
    if (mode === DEFER) return;
    const steps = this.populate(visibleGround, softwareRendering);
    while (!steps.next().done) { /* synchronous callers share the same construction order */ }
  }

  static *assemble(visibleGround: HeightAt = sampleContinentHeight, softwareRendering = false): Generator<void, AdventureCommons> {
    const camp = new AdventureCommons(visibleGround, softwareRendering, DEFER);
    return yield* camp.populate(visibleGround, softwareRendering);
  }

  private *populate(visibleGround: HeightAt, softwareRendering: boolean): Generator<void, AdventureCommons> {
    // Until a mesh is attached, its parts belong to the generator. A return()
    // during any nested phase releases these and all previously attached batches.
    const pending = new Set<THREE.BufferGeometry>();
    let done = false;
    try {
      yield* this.build(visibleGround, softwareRendering, pending);
      done = true;
      return this;
    } finally {
      for (const geometry of pending) geometry.dispose();
      if (!done) this.dispose();
    }
  }

  private *build(visibleGround: HeightAt, softwareRendering: boolean, pending: Set<THREE.BufferGeometry>) {
    const owner = this;
    const own = <T extends THREE.Material>(material: T): T => {
      this.materials.push(material);
      return material;
    };
    const hold = <T extends THREE.BufferGeometry>(geometry: T): T => {
      pending.add(geometry);
      return geometry;
    };
    const release = (geometry: THREE.BufferGeometry) => {
      pending.delete(geometry);
      geometry.dispose();
    };
    const interior = own(lodgePaint());
    yield;
    const timber = own(createJoinery('#8e633f', 'timber'));
    yield;
    const board = own(createJoinery('#a4aeca', 'boards'));
    yield;
    const stone = own(createCutStone('#eadfc4', 'wall'));
    yield;
    const stoneDark = own(createCutStone('#ab947b', 'wall'));
    yield;
    const paving = own(createCutStone('#d9ccb1', 'camp'));
    for (const surface of [timber, board, stone, stoneDark, paving]) surface.vertexColors = true;
    const detailedMaterials = !softwareRendering;
    yield;
    const brass = own(relicPaint('bronze', '#b5884a'));
    yield;
    const paper = own(relicPaint('enamel', '#f6cf95', '#ffac4d', 0.86));
    yield;
    const garden = own(figurePaint('#ffffff', 'story', { vertexColors: true, side: THREE.DoubleSide }));
    const patches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    function* flushCluster(name: string, cx: number, cz: number, radius: number) {
      const cluster = new THREE.Group();
      cluster.name = name;
      owner.group.add(cluster);
      for (const [material, parts] of patches) {
        const geometry = yield* campBatch(parts);

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = !softwareRendering && material !== garden;
        mesh.receiveShadow = !softwareRendering;
        if(material===paving) mesh.name='camp-walkway';
        cluster.add(mesh);
        for (let i = 0; i < parts.length; ++i) {
          release(parts[i]);
          if ((i & 63) === 63) yield;
        }
        parts.length = 0;
        yield;
      }
      patches.clear();

      owner.clusters.push({
        group: cluster,
        center: new THREE.Vector3(cx, sampleContinentHeight(cx, cz) + 4, cz),
        radius,
      });
    }
    const finishes = new Map<THREE.Material, Finish>([
      [timber, 'timber'], [board, 'timber'], [stone, 'stone'], [stoneDark, 'stone'], [paving, 'paving'],
    ]);
    yield;
    const timberProfile = hold(surfaceProfile(profiles.timber));
    const stoneProfile = hold(surfaceProfile(profiles.stone));
    yield;
    const paverProfile = hold(surfaceProfile(profiles.paver));
    const topFaces:number[]=[];
    const normals=paverProfile.getAttribute('normal');
    for(let i=0;i<normals.count;i+=3)if(normals.getY(i)>.9)topFaces.push(i);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, roll = 0, yaw = 0, tint?: THREE.Color) => {
      const finish = finishes.get(material);
      if (finish === 'timber' || finish === 'tile') {
        markJoinery(geometry, x * 17 + y * 31 + z * 7);
      }
      if (finish && !geometry.hasAttribute('color')) shadeProfile(geometry, finish, x, z, tint);
      if (roll) geometry.rotateZ(roll);
      if (yaw) geometry.rotateY(yaw);
      geometry.translate(x, y, z);
      const ready = geometry.index ? geometry.toNonIndexed() : geometry;
      if (ready !== geometry) release(geometry);
      append(hold(ready), material);
    };
    function append(geometry: THREE.BufferGeometry, material: THREE.Material) {
      const others = patches.get(material);
      if (others) others.push(geometry);
      else patches.set(material, [geometry]);
    }
    function* gardenDetails(geometry: THREE.BufferGeometry) {
      // These batches are already in world space. Retain the float normal
      // normalization of translate(0,0,0) without a second full position pass.
      hold(geometry);
      const normals = geometry.attributes.normal;
      const direction = new THREE.Vector3(), identity = new THREE.Matrix3();
      for (let i = 0; i < normals.count; ++i) {
        direction.fromBufferAttribute(normals, i).applyNormalMatrix(identity);
        normals.setXYZ(i, direction.x, direction.y, direction.z);
        if ((i & 1023) === 1023) yield;
      }
      append(geometry, garden);
    }
    const box = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, yaw = 0) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      add(geometry, mat, x, y, z, roll, yaw);
    };
    const post = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) =>
      add(timberProfile.clone().scale(w, h, d), timber, x, y, z, 0, yaw);
    const dressed = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) =>
      add(stoneProfile.clone().scale(w, h, d), mat, x, y, z, 0, yaw);

    const sawnBoard = (x: number, y: number, z: number, w: number, h: number, seed: number, yaw = 0, compact = false,
      topHeights?: readonly [number, number]) => {
      const cup = 0.084 + Math.sin(seed * 4.17) * 0.027;
      const face = beveledPanel(w, h, cup, 0.014 + (Math.sin(seed * 2.7) + 1) * 0.011,
        compact ? SIDE_RIM : FULL_RIM, topHeights);
      const warm = Math.sin(seed * 4.1) * 0.14;
      const tint = new THREE.Color().setRGB(1.03 + warm, 1.02 + warm * 0.59, 0.98 + warm * 0.22);
      add(face, timber, x, y, z, 0, yaw, tint);
    };

    const limestone = (x: number, y: number, z: number, w: number, h: number, seed: number, yaw: number) => {
      const tone = Math.sin(seed * 2.19) * 0.045;
      const tint = new THREE.Color().setRGB(1.03 + tone, 1.01 + tone * 0.77, 0.96 + tone * 0.48);
      const block = beveledPanel(w, h, 0.12 + (Math.sin(seed * 1.39) + 1) * 0.026, 0.027,
        detailedMaterials ? FULL_RIM : OPEN_BASE_RIM);
      add(block, stone, x, y, z, 0, yaw, tint);
    };

    function* lantern(x: number, z: number) {
      yield;
      const y = visibleGround(x, z);
      owner.obstacles.push({x,z,radius:.35,top:y+3.55});
      dressed(stoneDark, x, y + 0.10, z, 0.80, 0.34, 0.79);
      yield;
      dressed(stone, x, y + 0.34, z, 0.70, 0.31, 0.68, Math.PI);
      yield;
      post(x, y + 1.42, z, 0.19, 2.70, 0.19);
      const band = (at: number, top: number, base: number, h: number, mat = brass) =>
        add(new THREE.CylinderGeometry(top, base, h, 8), mat, x, y + at, z, 0, Math.PI / 8);
      yield;
      band(.55, .157, .215, .19);
      band(2.53, .33, .135, .21);
      yield;
      band(2.65, .326, .326, .072);
      band(2.91, .265, .22, .47, paper);
      yield;
      for (let i = 0; i < 4; i++) {
        const a = (i+.5) * Math.PI/2;
        box(brass, x+.25*Math.cos(a), y+2.91, z+.25*Math.sin(a), .044, .5, .044);
      }
      yield;
      band(3.14, .352, .352, .071);
      band(3.27, .08, .419, .232);
      yield;
      add(new THREE.OctahedronGeometry(.106), brass, x, y + 3.437, z);
    }
    function* room(home:LodgeSite) {
      const parts=patches.get(interior) ?? [];
      parts.push(hold(yield* assembleLodge(home)));
      parts.push(hold(yield* hillsideCraft(home,softwareRendering)));
      patches.set(interior,parts);
      const {x,z,half,depth,floor}=home;
      owner.obstacles.push({x,z,radius:half+.6,lodge:{half,depth,floor}});
      // Keep shoots out of the floor and just the width of the front steps.
      for(let v=-home.d+.5;v<=home.d;v+=1.6)for(let u=-half+.5;u<=half;u+=1.45){
        const [px,pz]=home.at(u,v);
        owner.paving.push({x:px,z:pz,radius:1.2});
      }
      for(let v=home.d;v<home.foot+.6;v+=1.04){
        const [px,pz]=home.at(0,v);
        owner.paving.push({x:px,z:pz,radius:home.porch+.2});
      }
    }
    function* lodge(home:LodgeSite, roof:THREE.Material, fabric:THREE.Material) {
      const {x,z,half,depth}=home;
      const y = home.floor-.67;
      const width = half*2;
      const wallTop = home.top;
      const front = z + depth * 0.5;
      const {pitch,ridge,windowX}=home;
      const lift=home.lintel-2.63;
      const patina = home.use==='forge' ? new THREE.Color(.66,.62,.74) :
        home.use==='routes' ? new THREE.Color(1.28,1.5,1.14) : undefined;
      yield;
      dressed(stoneDark, x, y + 0.02, z, width + 0.78, 0.69, depth + 0.65);
      yield;
      dressed(stoneDark, x, y + 0.34, z, width + 0.30, 0.49, depth + 0.25, Math.PI);
      yield* room(home);

      function* course(cx: number, cz: number, span: number, angle: number, side: 'front' | 'side' | 'rear') {
        yield;
        const dx = Math.cos(angle);
        const dz = -Math.sin(angle);
        const rowCount = !detailedMaterials && side === 'rear' ? 2 : 3;
        const height = 0.966 / rowCount;
        const first = y + 0.317 + height / 2;
        const courseWidth = detailedMaterials || side === 'front' ? 1.24 : side === 'side' ? 1.64 : 2.52;
        for (let row = 0; row < rowCount; row++) {
          const pieces = Math.ceil(span / (courseWidth * (row === 1 ? 0.83 : 1)));
          const weights = Array.from({ length: pieces }, (_, i) => 1 + 0.23 * Math.sin(i * 2.85 + row * 1.58 + x));
          const unit = span / weights.reduce((a, b) => a + b, 0);
          let edge = -span / 2;
          for (let i = 0; i < pieces; i++) {
            yield;
            const w = weights[i] * unit;
            const along = edge + w / 2;
            limestone(cx + dx * along, first + row * height, cz + dz * along,
              w - 0.020, height - 0.014, x + row + i * 1.54, angle);
            edge += w;
          }
        }
        yield;
        add(beveledPanel(span + 0.05, 0.14, 0.21, 0.023), stone, cx, y + 1.34, cz, 0, angle);
      }

      const leftSpan = half - LODGE_DOOR;
      for (const side of [-1, 1]) {
        yield* course(x + side * (LODGE_DOOR+.03 + leftSpan * 0.5), front + 0.09, leftSpan, 0, 'front');
        yield* course(x + side * (half + 0.09), z, depth + 0.03, side * Math.PI / 2, 'side');
        const wallY = y + 1.74;
        const sideBoards = detailedMaterials ? 12 : 6;
        const sideLength = (depth - 0.58) / sideBoards;
        for (let i = 0; i < sideBoards; i++) {
          yield;
          const along = (i - (sideBoards - 1) / 2) * sideLength + Math.sin(i * 2.3 + x) * 0.041;
          sawnBoard(x + side * (half + 0.034), wallY, z + along,
            sideLength - 0.032 - Math.sin(i * 1.77) * 0.033, 0.68 + Math.sin(i * 4.6) * 0.042,
            x + i * 0.7, side * Math.PI / 2, !detailedMaterials);
        }
        yield;
        box(timber, x + side * (half + 0.05), y + 2.09, z, 0.16, 0.10, depth - 0.34);
      }
      yield* course(x, z - depth / 2 - 0.09, width + 0.08, Math.PI, 'rear');

      yield;
      for(const s of [-1,1])box(timber,x+s*(half-.024),y+3.33,z,.15,.16,depth+.10);
      for (const side of [-1, 1]) {
        const corner = x + side * (half - 0.09);
        yield;
        post(corner, (wallTop+y+.92)*.5, front + 0.06, 0.32, wallTop-y-.92, 0.34, side < 0 ? 0 : Math.PI);
        box(timber, corner, y + 3.27, front + 0.164, 0.35, 0.25, 0.18);
        yield;
        add(cutTimber(0.095, x + side, detailedMaterials), timber, corner, y + 3.27, front + 0.26);

        const tilt = -side * pitch;
        const cs = Math.cos(tilt);
        const sn = Math.sin(tilt);
        const roofX = x + side * (half / 2 + 0.21);
        const roofY = wallTop + home.roofY;
        const run = (half + 0.56) / cs;
        const span = depth + 0.85;
        yield;
        box(roof, roofX, roofY, z, run, 0.23, span, tilt);

        const rows = detailedMaterials ? 6 : 4;
        const across = detailedMaterials ? 9 : 6;
        const courseWidth = run / rows;
        const tileWidth = span / across;
        const tileRim = detailedMaterials ? FULL_RIM : side > 0 ? EAST_EAVE : WEST_EAVE;
        for (let row = 0; row < rows; row++) {
          const along = (row + 0.5) * courseWidth - run / 2;
          const raised = 0.128 + (side > 0 ? row : rows - 1 - row) * 0.006;
          const joints = row % 2 ? across + 1 : across;
          for (let col = 0; col < joints; col++) {
            yield;
            const start = row % 2 ? Math.max(0, (col - 0.5) * tileWidth) : col * tileWidth;
            const end = row % 2 ? Math.min(span, (col + 0.5) * tileWidth) : (col + 1) * tileWidth;
            const tile = beveledPanel(courseWidth * 1.05, end - start - 0.020, 0.072, 0.024, tileRim).rotateX(-Math.PI / 2);
            add(tile, roof, roofX + along * cs - raised * sn, roofY + along * sn + raised * cs,
              z - span / 2 + (start + end) / 2, tilt, 0, patina);
          }
        }
        yield;
        const eave = side * (run / 2 - 0.045);
        box(timber, roofX + eave * cs, roofY + eave * sn - 0.08, z, 0.18, 0.21, span + 0.06, tilt);
        box(timber, roofX, roofY - 0.047, front + 0.455, run + 0.07, 0.16, 0.15, tilt);
        if (detailedMaterials) {
          yield;
          add(cutTimber(0.071, z + side, true), timber, roofX + eave * cs, roofY + eave * sn - 0.08, front + 0.46);
        }
      }

      const gableWidth = width - 0.19;
      function* cladding(count: number, cz: number, side: number) {
        const slope = Math.tan(pitch);
        const pitchTop = ridge;
        const boardHeight = (offset: number) => Math.max(0.070, pitchTop - slope * Math.abs(offset));
        const angle = side > 0 ? 0 : Math.PI;
        const shadow = new THREE.Color(0.47, 0.41, 0.36);
        yield;
        add(gableBacking(gableWidth + 0.08, pitchTop + 0.03), timber,
          x, wallTop - 0.065, cz - side * 0.047, 0, angle, shadow);
        let boardEdge = -gableWidth / 2;
        const widths = Array.from({ length: count }, (_, i) => 1 + Math.sin(i * 2.75 + x) * 0.24 + Math.sin(i * 4.03 - x) * 0.11);
        const step = gableWidth / widths.reduce((a, b) => a + b, 0);
        for (let i = 0; i < count; i++) {
          yield;
          const w = widths[i] * step;
          const offset = boardEdge + w * 0.5;
          const leftHeight = boardHeight(boardEdge);
          const rightHeight = boardHeight(boardEdge + w);
          const h = Math.max(leftHeight, rightHeight);
          const seam = 0.022 + Math.sin(x * 1.8 + i * 3.8) * 0.011;
          const seat = Math.sin(i * 5.3 + x) * 0.020;
          sawnBoard(x + offset, wallTop + h * 0.5 - 0.055, cz + seat * side, w - seam, h, x + side * i * 0.73,
            angle, !detailedMaterials && side < 0, side > 0 ? [leftHeight, rightHeight] : [rightHeight, leftHeight]);
          boardEdge += w;
        }
      }
      yield* cladding(detailedMaterials ? 15 : 9, front + 0.049, 1);
      yield* cladding(detailedMaterials ? 15 : 6, z - depth / 2 - 0.049, -1);
      yield;
      box(timber, x, wallTop - 0.04, front + 0.10, width + 0.19, 0.18, 0.20);
      for (const side of [-1, 1]) {
        yield;
        const diagonal = beveledPanel(1.08, 0.17, 0.14, 0.018, SIDE_RIM).rotateZ(side * 0.56);
        add(diagonal, timber, x + side * (half - 0.54), wallTop - .45, front + 0.11);
        const lowerRail = beveledPanel(1.19, 0.11, 0.11, 0.017, SIDE_RIM);
        add(lowerRail, timber, x + side * (half - 0.69), y + 1.48, front + 0.10);
      }
      yield;
      box(timber, x, wallTop + ridge + .08, z, 0.24, 0.23, depth + 1.00);
      const ridgeTiles = detailedMaterials ? 11 : 7;
      const ridgeStep = (depth + 0.85) / ridgeTiles;
      for (let i = 0; i < ridgeTiles; i++) {
        yield;
        const cap = beveledPanel(0.40, ridgeStep - 0.020, 0.095, 0.052,
          detailedMaterials ? FULL_RIM : SIDE_RIM).rotateX(-Math.PI / 2);
        add(cap, roof, x, wallTop + ridge + .22, z + (i - (ridgeTiles - 1) / 2) * ridgeStep);
      }

      for (const dx of [-windowX, windowX]) {
        yield;
        if (home.id === 'sector-start-nest') {
          for (const piece of nurseryWindow()) add(piece, timber, x + dx, y + 2.69, front);
        } else {
          box(timber, x + dx, y + 2.67, front + 0.06, 0.98, 1.04, 0.19);
          box(timber, x + dx, y + 2.69, front + 0.23, 0.10, 0.80, 0.04);
          box(timber, x + dx, y + 2.69, front + 0.24, 0.72, 0.067, 0.055);
        }
        box(paper, x + dx, y + 2.69, front + 0.18, 0.68, 0.76, 0.055);
        yield;
        for (const side of [-1, 1]) {
          sawnBoard(x + dx + side * 0.61, y + 2.68, front + 0.121, 0.25, 0.84, x + dx + side);
        }
        yield;
        add(beveledPanel(1.48, 0.115, 0.24, 0.022), stone, x + dx, y + 2.12, front + 0.10);
      }
      yield;
      box(timber, x, y + 3.43 + lift, front + 1.06, 3.75, 0.105, 0.14);
      const canvas = beveledPanel(3.68, 1.70, 0.062, 0.024).rotateX(-Math.PI / 2 + 0.19);
      add(canvas, fabric, x, y + 3.52 + lift, front + .38);
      box(fabric, x, y + 3.23 + lift, front + 1.24, 3.68, 0.29, 0.09);
      yield;
      for (const side of [-1, 1]) {
        const bracket = beveledPanel(0.12, 0.79, 0.11, 0.011, SIDE_RIM).rotateX(-0.89);
        add(bracket, timber, x + side * 1.58, y + 3.20 + lift, front + 0.44);
      }
    }

    for (const [sectorId, camp] of Object.entries(ADVENTURE_CAMPS)) {
      const { x, z } = camp;
      yield;
      const roofColor = new THREE.Color(camp.roof).lerp(new THREE.Color('#ffb26c'), 0.061);
      const roof = own(createJoinery('#' + roofColor.getHexString(), 'tile'));
      roof.vertexColors = true;
      finishes.set(roof, 'tile');
      yield;
      const cloth = own(campCloth(camp.cloth));

      const homes = CAMP_HOMES.filter(home => home.sector === sectorId);
      for (const home of homes) yield* lodge(home, roof, cloth);
      yield;
      yield* gardenDetails(yield* assembleTownDetails(sectorId, homes, visibleGround, x, z));

      yield;
      const centerHeight = visibleGround(x, z);
      // Leave the staggered margins and the seams in the lane free of stems.
      for (let dz=-14;dz<=14;dz+=2) this.paving.push({x,z:z+dz,radius:2.25});
      yield;
      const laneBed = hold(new THREE.PlaneGeometry(4.58, 30.5, 4, 24).rotateX(-Math.PI / 2));
      const lanePositions = laneBed.getAttribute('position');
      for (let i = 0; i < lanePositions.count; i++) {
        lanePositions.setY(i, visibleGround(x + lanePositions.getX(i), z + lanePositions.getZ(i)) - centerHeight + 0.014);
        if ((i & 15) === 15) yield;
      }
      yield;
      laneBed.computeVertexNormals();
      add(laneBed, paving, x, centerHeight, z, 0, 0, new THREE.Color().setRGB(0.63, 0.53, 0.41));

      for (let row = -8; row <= 8; row++) {
        const left = 1.56 + Math.sin(row * 1.70) * 0.22;
        const middle = 1.57 + Math.sin(row * 2.38 + 0.9) * 0.20;
        const widths = [left, middle, 4.72 - left - middle];
        let edge = -2.36 + Math.sin(row * 2.09) * 0.09;
        for (let col = 0; col < widths.length; col++) {
          yield;
          const width = widths[col];
          const tx = x + edge + width / 2;
          const tz = z + row * 1.81;
          const ty = visibleGround(tx, tz);
          const seed = row * 19.31 + col * 7.56 + x * 0.71;
          const yaw = (row + col) % 2 === 0 ? 0 : Math.PI;
          const thickness = 0.125 + (Math.sin(seed * 1.89) + 1) * 0.017;
          const slab = hold(paverProfile.clone().scale(width - 0.060, thickness, 1.72 + Math.sin(seed) * 0.044));
          // Top-face UVs point inward on both verges, even on reversed
          // slabs. The centre course receives an occasional bearing mark.
          const uv = slab.attributes.uv;
          const flip = (col === 2) !== (yaw !== 0);
          const band = col !== 1 ? 2 : row % 4 === 0 ? 4 : 0;
          for (const start of topFaces) for (let i = start; i < start+3; i++) {
            uv.setX(i, band + (flip ? 1 - uv.getX(i) : uv.getX(i)));
          }
          slab.rotateY(yaw + Math.cos(seed) * 0.019);
          const points = slab.getAttribute('position');
          for (let i = 0; i < points.count; i++) {
            const wx = tx + points.getX(i);
            const wz = tz + points.getZ(i);
            points.setY(i, points.getY(i) + visibleGround(wx, wz) - ty);
            if ((i & 15) === 15) yield;
          }
          yield;
          slab.computeVertexNormals();
          const warm = Math.sin(seed * 3.29) * 0.11;
          const plateTint = new THREE.Color().setRGB(1.02 + warm, 1.00 + warm * 0.77, 0.95 + warm * 0.35);
          add(slab, paving, tx, ty + 0.033, tz, 0, 0, plateTint);
          this.lane.lay(slab,topFaces);
          edge += width;
        }
      }

      for (const side of [-1, 1]) {
        yield* lantern(x + side * 4.0, z + 3.0);
        yield* lantern(x + side * (sectorId==='sector-deep' && side===1 ? 3.72 : 6.9), z - 15.0);
        const px = x + side * 6.05;
        const pz = z + 2;
        const py = visibleGround(px, pz);
        this.obstacles.push({x:px,z:pz,radius:.62,top:py+5.55});
        yield;
        dressed(stoneDark, px, py + 0.17, pz, 1.33, 0.44, 1.29);
        dressed(stone, px, py + 0.42, pz, 1.18, 0.25, 1.16, side * Math.PI / 12);
        yield;
        dressed(stone, px, py + 0.59, pz, 1.07, 0.16, 1.07);
        yield;
        post(px, py + 2.62, pz, 0.40, 4.95, 0.37, side * Math.PI / 9);
        box(timber, px, py + 0.75, pz, 0.48, 0.15, 0.46, 0, side * Math.PI / 9);
        yield;
        box(brass, px, py + 1.06, pz, 0.42, 0.073, 0.40, 0, side * Math.PI / 9);
        box(timber, px, py + 3.25, pz + 0.161, 0.29, 0.27, 0.23);
        add(cutTimber(0.094, px, detailedMaterials), timber, px, py + 3.25, pz + 0.279);
        yield;
        box(brass, px, py + 5.10, pz, 0.88, 0.16, 0.44);
        yield;
        box(brass, px-side*.78, py+4.974, pz, 1.56, .108, .164);
        add(new THREE.OctahedronGeometry(.151), brass, px-side*1.57, py+4.974, pz);
        add(new THREE.OctahedronGeometry(.222), brass, px, py+5.30, pz);
        yield;
        add(campPennant(), cloth, px-side*.846, py+4.04, pz);
      }
      yield;
      yield* gardenDetails(yield* assembleCampGarden(x, z, visibleGround, camp.cloth));
      yield* flushCluster(`camp-${sectorId}`, x, z - 8, 42);
    }

    yield* room(LAKE_HOME);
    yield* flushCluster('mirror-lodge',LAKE_HOME.x,LAKE_HOME.z,12);

    // A short bank-side landing follows the existing dry path. Offset end joints and open seams
    // carry the timber detail in a single batch, including at phone resolution.
    for (let row = 0; row < 13; row++) {
      const z = 98.98 + row * 0.40;
      const split = 10.96 + 0.77 * Math.sin(row * 2.29);
      const endWear = 0.24 * Math.sin(row * 1.43);
      for (const [startX, endX] of [[6.05 + endWear, split - 0.039], [split + 0.039, 15.92 + endWear]]) {
        yield;
        const x = (startX + endX) / 2;
        const width = endX - startX;
        const height = 0.17;
        const depth = 0.348 + 0.016 * Math.sin(row * 3.1);
        const plank = hold(new THREE.BoxGeometry(width, height, depth, 4, 1, 1));
        const positions = plank.getAttribute('position');
        const bankY = visibleGround(x, z);
        for (let i = 0; i < positions.count; i++) {
          const wx = x + positions.getX(i);
          const wz = z + positions.getZ(i);
          positions.setY(i, positions.getY(i) + visibleGround(wx, wz) - bankY);
          if ((i & 15) === 15) yield;
        }
        yield;
        plank.computeVertexNormals();
        add(plank, board, x, bankY - 0.016, z);
      }
    }

    release(timberProfile);
    release(stoneProfile);
    release(paverProfile);
    yield* flushCluster('camp-river-landing', 11, 101.5, 14);

    // Keep movable batches separate and reuse the same pigment shader across
    // the three villages, bridge, mirror lake and harbour.
    yield;
    const pigment = own(marketPaint());

    const place: PlaceProp = (name, batch, x, y, z) => {
      const mesh = new THREE.Mesh(batch.finish(),pigment);
      mesh.name = name;
      mesh.position.set(x,y,z);
      mesh.castShadow = !softwareRendering;
      this.group.add(mesh);
      const part = { mesh };
      this.scenery.push(part);
      return part;
    };
    const footprints: Footprint[] = [];
    yield;
    yield* assembleVillageTrades(place, visibleGround, softwareRendering, footprints);
    yield* assemblePetHomes(place, visibleGround, softwareRendering, footprints);
    this.paving.push(...footprints);
    yield;
    yield* assembleWatersideLife(place, visibleGround, softwareRendering, footprints);
    this.obstacles.push(...footprints);
    // WorldPage freezes this subtree after construction. Exempt only moving
    // meshes so the windmill, boat and bird transforms still reach the GPU.
    for (const part of this.scenery) if (part.animate) part.mesh.userData.dynamicMatrix = true;
  }

  update(scheduler?: FrustumScheduler, softwareRendering = false, dt = 0): void {
    if (!scheduler) return;
    this.elapsed += dt;
    for (const part of this.scenery) {
      const { mesh } = part;
      if (dt > 0) part.animate?.(this.elapsed);
      const { x, y, z } = mesh.position;
      mesh.visible = scheduler.isSphereVisible(x,y,z,mesh.geometry.boundingSphere!.radius * 2 + 2,
        softwareRendering ? 100 : 172);
    }
    const maxDist = softwareRendering ? 165 : 420;
    for (const cluster of this.clusters) {
      cluster.group.visible = scheduler.isSphereVisible(
        cluster.center.x, cluster.center.y, cluster.center.z, cluster.radius, maxDist,
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    for (const material of this.materials) material.dispose();
    this.materials.length = 0;
    this.clusters.length = 0;
    this.scenery.length = 0;
    this.group.clear();
    this.group.removeFromParent();
  }
}
