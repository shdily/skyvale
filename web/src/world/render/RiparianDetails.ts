import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MEADOW_SPRING, WOODLAND_RILL, UPPER_REACH, streamPoint, type BankStream } from './bankStreams';
import { painterlyAir } from './painterly/air';
import { createShoreSlab } from './painterly/boulder';
import { createPainterlySolid, paintSolid, shadowed } from './painterly/paint';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight, WATER_LEVEL } from './macroTerrain';
import { renderedGround, type HeightAt } from './renderedGround';

type Point = readonly [x: number, z: number];
type Vertex = readonly [x: number, y: number, z: number];
type Random = () => number;

interface GeometryBatch {
  positions: number[];
  colors: number[];
}

interface BanksidePatch {
  stream: BankStream;
  name: string;
  seed: number;
  shoals: readonly Point[];
  banks: readonly Point[];
  leaves: readonly Point[];
}

const BANKS: BanksidePatch[] = [
  {
    stream: MEADOW_SPRING, name: 'meadow-river-detail', seed: 1157,
    shoals: [[10, 55.7], [14, 57.2], [20, 59.8], [25, 63.4], [30, 66.5], [35, 69.3]],
    banks: [[9, 54.2], [13, 55.8], [24, 61.9], [30, 65.1], [35, 68.4]],
    leaves: [[13, 56.6], [23, 61.8], [31, 67.2]],
  },
  {
    stream: WOODLAND_RILL, name: 'woodland-river-detail', seed: 32519,
    shoals: [[160, 87.2], [165, 84.8], [171, 81.8], [174, 79.6], [176, 74.0], [172, 70.4]],
    banks: [[160, 88.7], [166, 85.4], [173, 81.9], [175, 70.6], [170, 67.9]],
    leaves: [[163, 86.2], [171, 81.3], [175, 74.1]],
  },
];

const SUBMERGED_STONE = ['#798988', '#819793', '#657d80', '#687780', '#a0a99b'].map((color) => new THREE.Color(color));
const DAMP_STONE = ['#435763', '#526a6b', '#5b6873', '#68787a'].map((color) => new THREE.Color(color));
const REEDS = ['#78b346', '#86bd55', '#a3c967', '#68b265', '#7cc364'].map((color) => new THREE.Color(color));
const LILY = ['#396c4d', '#477e53', '#4b8a60', '#376f58'].map((color) => new THREE.Color(color));

function choose<T>(items: readonly T[], random: Random): T {
  return items[Math.floor(random() * items.length)];
}

function pickSpot(
  anchor: Point, radius: number, random: Random, heightAt: HeightAt,
  accept: (x: number, y: number, z: number) => boolean,
): Vertex | null {
  for (let attempt = 0; attempt < 20; attempt++) {
    const angle = random() * Math.PI * 2;
    const range = Math.sqrt(random()) * radius;
    const x = anchor[0] + Math.cos(angle) * range;
    const z = anchor[1] + Math.sin(angle) * range;
    const y = heightAt(x, z);
    if (accept(x, y, z)) return [x, y, z];
  }
  return null;
}

function face(
  batch: GeometryBatch, a: Vertex, b: Vertex, c: Vertex,
  first: THREE.Color, second = first, third = first,
): void {
  batch.positions.push(...a, ...b, ...c);
  batch.colors.push(first.r, first.g, first.b, second.r, second.g, second.b, third.r, third.g, third.b);
}

function rock(
  batch: GeometryBatch, model: THREE.BufferAttribute, point: Vertex, radius: number, height: number,
  random: Random, palette: THREE.Color[], heightAt: HeightAt, ceiling = Infinity,
): void {
  const [x, y, z] = point;
  const yaw = random() * Math.PI * 2;
  const shift = random() * Math.PI * 2;
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const depth = (0.68 + random() * 0.37) * radius;
  const stone = choose(palette, random);
  const tint = stone.clone();
  for (let index = 0; index < model.count; index += 3) {
    const facet = 0.88 + random() * 0.20;
    for (let i = index; i < index + 3; i++) {
      const u = model.getX(i);
      const v = model.getY(i);
      const w = model.getZ(i);
      const irregular = 1 + Math.sin(u * 10.5 + v * 14.1 + w * 9.6 + shift) * 0.16;
      const rx = (u * c - w * s) * radius * irregular;
      const rz = (u * s + w * c) * depth * irregular;
      const ry = (Math.min(v, 0.8) * 0.73 + 0.38) * height;
      const px = x + rx;
      const pz = z + rz;
      // Seat the bottom facets in the bank while keeping the exposed crown faceted.
      const foot = THREE.MathUtils.smoothstep(-v, -0.19, 0.51);
      const groundedY = THREE.MathUtils.lerp(y, heightAt(px, pz) - 0.042, foot);
      batch.positions.push(px, Math.min(groundedY + ry, ceiling), pz);
      tint.copy(stone).multiplyScalar(facet * (0.81 + Math.max(0, v) * 0.39));
      batch.colors.push(tint.r, tint.g, tint.b);
    }
  }
}

function foldedLeaf(
  batch: GeometryBatch, point: Vertex, angle: number, height: number, width: number, reach: number,
  color: THREE.Color, paleEdge: THREE.Color,
): void {
  const [x, y, z] = point;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const shade = color.clone().multiplyScalar(0.54);
  const ridge = paleEdge.clone().lerp(new THREE.Color('#e6df68'), 0.53);
  // Curved, folded blades grow from a socket below the surface. A broad
  // base keeps the underside of the leaf from tapering into a floating pin.
  const section = (t: number): [Vertex, Vertex, Vertex] => {
    const run = reach * t * t;
    const cx = x + dx * run, cz = z + dz * run;
    const cy = y + height * (1.55 * t - 0.55 * t * t);
    const w = width * (0.47 + 0.71 * Math.sin(t * Math.PI)) * (1 - t * t);
    return [[cx-dz*w,cy,cz+dx*w], [cx+dx*w*0.42,cy+w*0.21,cz+dz*w*0.42], [cx+dz*w,cy,cz-dx*w]];
  };
  let [a,b,c] = section(0);
  for (let i = 1; i <= 4; i++) {
    const [l,m,r] = section(i / 4);
    const edge = i === 4 ? paleEdge : color;
    face(batch, a, l, b, i === 1 ? shade : color, edge, i === 1 ? shade : ridge);
    face(batch, b, m, c, i === 1 ? shade : ridge, ridge, shade);
    if (i < 4) {
      face(batch, l, m, b, edge, ridge, i === 1 ? shade : ridge);
      face(batch, m, r, c, ridge, shade, shade);
    }
    [a,b,c] = [l,m,r];
  }
}

function seedSpike(batch: GeometryBatch, base: Vertex, height: number, angle: number, color: THREE.Color) {
  const [x,y,z] = base;
  const gold = new THREE.Color('#e7b654');
  const tip = new THREE.Color('#ffe998');
  const at = (t: number, radius: number, side: number): Vertex => {
    const theta = side * Math.PI / 3;
    return [x + height * (Math.cos(angle) * 0.13 * t * t + radius * Math.cos(theta)),
            y + height * t,
            z + height * (Math.sin(angle) * 0.13 * t * t + radius * Math.sin(theta))];
  };
  const rings: [number, number, THREE.Color][] = [
    [0,0.009,color], [0.80,0.006,color], [0.82,0.022,gold], [0.95,0.018,gold], [1,0,tip],
  ];
  for (let k = 1; k < rings.length; k++) {
    const [h,r,c] = rings[k-1], [next,w,light] = rings[k];
    for (let i = 0; i < 6; i++) {
      const a = at(h,r,i), b = at(h,r,i+1), l = at(next,w,i), m = at(next,w,i+1);
      face(batch, a, l, b, c, light, c);
      if (w > 0) face(batch, b, l, m, c, light, light);
    }
  }
}

function clump(batch: GeometryBatch, center: Vertex, heightAt: HeightAt, random: Random, scale: number): void {
  const [x, , z] = center;
  const phase = random() * Math.PI * 2;
  const baseColor = choose(REEDS, random);
  const light = baseColor.clone().multiplyScalar(1.22);
  for (let i = 0; i < 9; i++) {
    const angle = phase + i * 2.39996;
    const radius = (0.10 + i % 4 * 0.064) * scale;
    const px = x + Math.cos(angle) * radius;
    const pz = z + Math.sin(angle) * radius;
    const base: Vertex = [px, heightAt(px, pz) - 0.024, pz];
    if (i === 2 || i === 6) seedSpike(batch, base, (1.36 + i * 0.045) * scale, angle, light);
    for (const side of [-1,1]) {
      foldedLeaf(batch, base, angle + side * 1.23, (0.31 + (i % 3) * 0.065) * scale,
        0.055 * scale, (0.21 + 0.03 * i) * scale, baseColor, light);
    }
    if (i < 5) {
      foldedLeaf(batch, base, angle, (0.74 + random() * 0.71) * scale, 0.052 * scale,
        (0.19 + random() * 0.28) * scale, baseColor, light);
    } else {
      foldedLeaf(batch, base, angle, (0.29 + random() * 0.29) * scale, (0.093 + random() * 0.053) * scale,
        (0.46 + random() * 0.27) * scale, baseColor, light);
    }
  }
}

function lilyPad(batch: GeometryBatch, point: Vertex, radius: number, random: Random): void {
  const [x, , z] = point;
  const y = WATER_LEVEL + 0.044;
  const middle: Vertex = [x, y + 0.019, z];
  const phase = random() * Math.PI * 2;
  const squash = 0.62 + random() * 0.24;
  const segments = 10;
  const color = choose(LILY, random);
  const rim = (index: number): Vertex => {
    const angle = phase + index * (Math.PI * 2 - 0.52) / segments;
    const waviness = 0.91 + Math.sin(index * 2.2 + phase) * 0.095;
    return [x + Math.cos(angle) * radius * waviness, y + Math.cos(index * 1.4) * 0.018,
      z + Math.sin(angle) * radius * squash * waviness];
  };
  const edge = color.clone();
  for (let i = 0; i < segments; i++) {
    edge.copy(color).multiplyScalar(0.76 + random() * 0.29);
    face(batch, middle, rim(i + 1), rim(i), color, edge, edge);
  }
}

function opaqueGeometry(batch: GeometryBatch): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(batch.colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const shallow = (x: number, y: number, z: number): boolean => y > WATER_LEVEL - 1.42 && y < WATER_LEVEL - 0.29
  && sampleContinentHeight(x, z) < WATER_LEVEL - 0.21;
const dampBank = (_x: number, y: number): boolean => y > WATER_LEVEL - 0.16 && y < WATER_LEVEL + 0.43;

// Preserve the original stream of random values (yaw, cut, depth, palette,
// twenty faces) so changing the stone never relocates the next reed or lily.
function bankSlab([x,y,z]: Vertex, radius: number, height: number, random: Random, heightAt: HeightAt) {
  const yaw = random() * Math.PI * 2;
  const seed = Math.floor(random() * 65536);
  const depth = 0.68 + random() * 0.37;
  const mineral = choose(DAMP_STONE, random);
  const accents = Array.from({length:20}, () => 0.94 + random() * 0.12);
  const { rock, shades, tint } = createShoreSlab(radius, seed);
  rock.scale(1, height / radius, depth);
  rock.rotateY(yaw);
  rock.translate(x, y + height * 0.16, z);
  const pos = rock.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const bed = heightAt(pos.getX(i), pos.getZ(i));
    const level = pos.getY(i);
    // Tilt the ledges into the slope, including on the coarse terrain.
    const dip = THREE.MathUtils.clamp((bed-y)*.52, -radius*.54, radius*.54);
    pos.setY(i, level < y-height*.68 ? Math.min(level,bed-.08) : level+dip);
  }
  rock.computeVertexNormals();
  paintSolid(rock, new THREE.Color(tint).lerp(mineral, 0.21), {scale:0.54+0.45/radius, moss:0.38, seed});
  const pigment = rock.attributes.tint;
  shades.forEach((shade, i) => {
    const dry = THREE.MathUtils.smoothstep(pos.getY(i) - WATER_LEVEL, 0.015, 0.34);
    const value = shade * accents[i % accents.length] * (0.58 + 0.42 * dry);
    pigment.setXYZ(i, pigment.getX(i)*value, pigment.getY(i)*value, pigment.getZ(i)*value);
  });
  return rock;
}

function riverbank(spec: BanksidePatch, shape: THREE.BufferAttribute, heightAt: HeightAt, slabs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const batch: GeometryBatch = { positions: [], colors: [] };
  const random = makeSeededRandom(spec.seed);

  for (const anchor of spec.shoals) {
    for (let i = 0; i < 4; i++) {
      const point = pickSpot(anchor, 1.75 + i * 0.17, random, heightAt, shallow);
      if (!point) continue;
      const depth = WATER_LEVEL - point[1];
      const height = Math.min(0.21 + random() * 0.57, depth - 0.064);
      const radius = Math.min(0.33 + random() * 0.75, depth + 0.30);
      rock(batch, shape, point, radius, height, random, SUBMERGED_STONE, heightAt, WATER_LEVEL - 0.042);
    }
  }

  for (const anchor of spec.banks) {
    const center = pickSpot(anchor, 1.35, random, heightAt, dampBank);
    if (!center) continue;
    clump(batch, center, heightAt, random, 0.86 + random() * 0.23);
    const companion = pickSpot(anchor, 1.85, random, heightAt, dampBank);
    if (companion) clump(batch, companion, heightAt, random, 0.61 + random() * 0.23);
    const bed = pickSpot(anchor, 1.60, random, heightAt, dampBank);
    if (bed) slabs.push(bankSlab(bed, 0.55 + random() * 0.57, 0.35 + random() * 0.20, random, heightAt));
  }

  for (const anchor of spec.leaves) {
    const base = pickSpot(anchor, 1.32, random, heightAt, shallow);
    if (!base) continue;
    lilyPad(batch, base, 0.39 + random() * 0.22, random);
    const neighbor: Point = [base[0] + 0.86, base[2] + 0.45];
    const leaf = pickSpot(neighbor, 0.30, random, heightAt, shallow);
    if (leaf) lilyPad(batch, leaf, 0.26 + random() * 0.18, random);
  }

  const { stream } = spec;
  // Broken low ledges flank the channel on the bare part of the slope.
  // Keep their tops out of the footpath at the spring.
  for (const [d,side,r] of [[1.4,-1.48,.53],[2.45,1.34,.43],[3.6,-1.24,.57],
                             [4.7,1.64,.74],[5.38,1.31,.55],[6.4,-1.4,.48],[7.1,1.35,.63]]) {
    if (d>stream.run) continue;
    const {x,z}=streamPoint(stream,d,side);
    const y=heightAt(x,z);
    if (y>WATER_LEVEL-.25) slabs.push(bankSlab([x,y,z],r,r*.56,random,heightAt));
  }
  springBank(batch,stream,shape,heightAt);
  return opaqueGeometry(batch);
}

function upperReach(shape: THREE.BufferAttribute, heightAt: HeightAt): THREE.BufferGeometry {
  const batch: GeometryBatch = { positions: [], colors: [] };
  const random = makeSeededRandom(86442);
  const anchors: Point[] = [[406.8, -36.2], [410.9, -37.8], [411.6, -34.8], [405.8, -31.9], [413.8, -33.8]];
  const bank = (_x: number, y: number) => y > 1.63 && y < 3.15;
  for (const anchor of anchors) {
    for (let i = 0; i < 3; i++) {
      const point = pickSpot(anchor, 1.75, random, heightAt, bank);
      if (point) rock(batch, shape, point, 0.46 + random() * 0.55, 0.37 + random() * 0.38, random, DAMP_STONE, heightAt);
    }
    const point = pickSpot(anchor, 1.45, random, heightAt, bank);
    if (point) clump(batch, point, heightAt, random, 0.56 + random() * 0.19);
  }
  springBank(batch,UPPER_REACH,shape,heightAt);
  return opaqueGeometry(batch);
}

// Nest a spring under a ledge. Clusters of wet stones interrupt the
// current, with rushes on alternating banks and finer gravel in the bed.
function springBank(batch: GeometryBatch, s: BankStream, shape: THREE.BufferAttribute, heightAt: HeightAt) {
  const random = makeSeededRandom(Math.round(s.x*309));
  const seat = (d: number, side: number): Vertex => {
    const {x,z} = streamPoint(s,d,side);
    return [x,heightAt(x,z),z];
  };
  const stone = (d: number, side: number, size: number, rise: number) => {
    const p = seat(d,side);
    if (p[1] < WATER_LEVEL-.32) return;
    rock(batch,shape,p,size,rise,random,Math.abs(side)>.82 ? DAMP_STONE : SUBMERGED_STONE,heightAt);
  };
  stone(-.24,-.18,.89,.56);
  stone(.11,-.94,.58,.38);
  stone(.38,1.15,.52,.44);
  for (const sign of [-1,1]) {
    clump(batch,seat(.15,sign*1.76),heightAt,random,.64);
    for (let d=.74+random(); d<s.run-.52; d+=1.1+random()*1.37) {
      const p = seat(d,sign);
      if (p[1] < WATER_LEVEL-.14) break;
      const r = .19 + .29*random();
      stone(d,sign,r,r*.85);
      stone(d+.31,sign*.84,r*.59,r*.46);
      if (d>2 && !s.pool) {
        stone(d-.16,sign*1.41,r*.76,r*.54);
        clump(batch,seat(d+.1,sign*1.46),heightAt,random,.24+.22*random());
      }
      if (random() > .26) clump(batch,seat(d-.32,sign*1.2),heightAt,random,.33+.28*random());
    }
  }
  for (let i=0;i<120;i++) {
    const r = .04+.15*random()**2;
    stone(.26+random()*(s.run-.54),random()*2.46-1.23,r,r*(.42+.59*random()));
  }
}

/** The exposed bank stones and folded leaves share the terrain height query. */
export class RiparianDetails {
  private readonly bankMaterial = shadowed(painterlyAir(), {
    key: 'riverbank-foliage',
    side: THREE.DoubleSide,
    vertexPars: 'attribute vec3 color; varying vec3 vBankColor, vWorld;',
    vertex: `#include <begin_vertex>
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vBankColor = color;`,
    fragmentPars: 'varying vec3 vBankColor, vWorld;',
    fragment: `
      vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      float reach = 0.46 + 0.54 * abs(dot(n,uSun));
      vec3 wash = lit(vBankColor, reach * sunReach(), 0.83);
      // Cool skylight on damp stones, warmer lichen on upward facets.
      float grey = 1.-smoothstep(.026,.11,abs(vBankColor.g-vBankColor.r));
      float light = smoothstep(.12,.95,n.y);
      wash += grey*(.16+.34*light)*vBankColor*vec3(.79,1.,.66);
      gl_FragColor = vec4(air(wash, vWorld),1.0);`,
  });
  private readonly stoneMaterial = createPainterlySolid(painterlyAir());
  readonly group = new THREE.Group();
  constructor(terrain: THREE.Group) {
    this.group.name = 'riparian-details';
    const heightAt = renderedGround(terrain);
    const pebble = new THREE.IcosahedronGeometry(1, 0);
    const shape = pebble.getAttribute('position') as THREE.BufferAttribute;
    for (const spec of BANKS) {
      const slabs: THREE.BufferGeometry[] = [];
      const mesh = new THREE.Mesh(riverbank(spec, shape, heightAt, slabs), this.bankMaterial);
      mesh.receiveShadow = true;
      mesh.name = spec.name;
      this.group.add(mesh);
      if (slabs.length) {
        const bank = new THREE.Mesh(mergeGeometries(slabs)!, this.stoneMaterial);
        bank.name = spec.name + '-slabs';
        bank.receiveShadow = bank.castShadow = true;
        this.group.add(bank);
        slabs.forEach(slab => slab.dispose());
      }
    }
    const reach = new THREE.Mesh(upperReach(shape, heightAt), this.bankMaterial);
    reach.receiveShadow = true;
    reach.name = 'upper-reach-detail';
    this.group.add(reach);
    pebble.dispose();
  }

  dispose(): void {
    for (const mesh of this.group.children) {
      if (mesh instanceof THREE.Mesh) mesh.geometry.dispose();
    }
    this.bankMaterial.dispose();
    this.stoneMaterial.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
