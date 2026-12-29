import { HarborRanges, clipRidge, prepareHarborViews } from './harborRanges';
import { createGalleonHullSteps } from './galleonHull';
import { createBoulderSteps } from './painterly/boulder';
import { createPieceMaterial, createSailMaterial, MasonryBatch } from './painterly/masonry';
import * as THREE from 'three';
import { LandmarkStream, surfaceNormals, type MatSlot } from './landmarkStream';
import { getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import { createCutStone, cutStoneArch } from './painterly/cutStone';
import { createJoinery, markJoinery } from './painterly/joinery';
import { createPainterlySolid } from './painterly/paint';
import { relicPaint } from './painterly/relic';
import { buildGreatHallSteps, buildQuayCourtSteps, buildStarBridgeSteps, buildStormCourtSteps } from './strongholdHalls';
import { COURT_Y, LAKE_AXIS, LAKE_BANK, LAKE_PATH, LAKE_SPAN_START, bankTurn, pathLength, LAKE_HALL, LAKE_TOWERS, LAKE_Y, QUAY_HALL, STORM_GATE, STORM_TOWERS, STORM_WALLS, OCEAN_GATE } from './strongholdSites';
import { seaSwifts } from './painterly/seaSwifts';
import { windStone } from './painterly/windStone';
import { summitHeraldrySteps, tempestHeraldrySteps } from './citadelHeraldry';
import { LAKE_ROCKS, OBSERVATORY } from './mirrorBasin';
import { painterlyAir } from './painterly/air';
import { GATE_FLOOR, HARBOR_TOWERS, KEEP_DRUM_FOOT, gateGallery } from './painterly/harborFort';
import { QUAY_POSTS, GATE_LAMP } from './painterly/quay';
import {
  createHarborPlankBuilder, harborPlankWarpAt, seatHarborPlank,
  HARBOR_CURB, HARBOR_MAIN_PLANKS, HARBOR_SIDE_PLANKS,
} from './harborTimber';
import type { FrustumScheduler } from './FrustumScheduler';
import { LAKE_HOME } from './lodgeSites';
import { lakehouseRoof } from './lakehouseRoof';
import { sampleContinentHeight, WATER_LEVEL } from './macroTerrain';
import { createMountainRidgeSteps } from './mountainRidge';
import { terrainSampler } from './terrainSampler';
import { createRainOak } from './painterly/rainOak';
import {
  ABUTMENT, BOARDS, BOARD_PITCH, BRIDGE_X, BRIDGE_Z, HALF_SPAN, LAMP_X, LAMP_Z,
  LANDING_Y, RAIL_OFFSET, bridgeJointY,
} from './rainBridge';

/**
 * AAA Batched Grand World Architectural Landmarks (`高画质终版` REF 00..REF 21).
 *
 * Every static architectural component per material is assembled into a single indexed mesh,
 * collapsing 350+ individual meshes down to ~7 GPU draw calls per sector so open-world
 * mobile FPS stays rock-solid at 55–60 FPS while achieving cinematic 8K masonry & silhouette detail:
 *
 * - Sector I (Dawn):
 *   * Coastal Stone Harbor Fortress, Wooden Jetty Pier & Twin Moored Galleons over REAL Dawn Bay (REF 00 / 03 / 11!)
 *   * Ancient Mossy Domed Pavilion Shrine overlooking Dawn Portal Valley (REF 20!)
 *   * Snowstorm Trail Wooden Lantern Posts along the Dawn Blizzard Ridge (REF 01!)
 * - Sector II (Mirror):
 *   * Soaring Ivory-Gold Astronomical Spire Citadel rising from the wooded island IN Mirror Alpine Lake (REF 08!)
 *   * Curved Mossy Timber-and-Stone Arched Footbridge spanning the REAL Mirror Forest Creek with Warm Lantern (REF 02!)
 *   * Red-Roofed Lakeside Timber Lodge nestled among autumn larch & spruce (REF 14!)
 * - Sector III (Tide):
 *   * Monumental Gothic Fortress Curtain Walls, Conical Slate Turrets & Cathedral Spires (REF 12 / 15 / 17 / 21!)
 *   * Dramatic Jagged Volcanic Basalt Crag Peaks framing the Electric-Violet Lightning Storm Vista (REF 07 / 19!)
 */

const HARBOR_SHADOW_CASTERS: ReadonlySet<MatSlot> = new Set(['sail','harborCurb','postTimber','warmStone','gothicStone','roofSlate','voussoir']);
const BRIDGE_LIGHT_INTENSITY = 22;

export class GeometryBatcher {
  readonly masonry = new MasonryBatch();
  private readonly buckets = new Map<MatSlot, LandmarkStream>();

  constructor(private readonly visibility?: HarborRanges) {}

  add(slot: MatSlot, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    let stream = this.buckets.get(slot);
    if (!stream) {
      stream = new LandmarkStream();
      this.buckets.set(slot,stream);
    }
    this.visibility?.record(slot,geo);
    stream.add(slot,geo,x,y,z,rx,ry,rz,sx,sy,sz);
  }

  flush(parent: THREE.Group, mats: Record<MatSlot, THREE.Material>, casters?: ReadonlySet<MatSlot>): void {
    const steps = this.flushSteps(parent, mats, casters);
    while (!steps.next().done) { /* synchronous callers */ }
  }

  *flushSteps(parent: THREE.Group, mats: Record<MatSlot, THREE.Material>, casters?: ReadonlySet<MatSlot>) {
    for (const [slot, stream] of this.buckets) {
      yield;
      const merged = yield* stream.finishSteps(slot);
      const material = mats[slot];
      // Geometry buckets share one pigment program per surface.
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = 'landmark-' + slot;
      parent.add(mesh);
      if (this.visibility) yield* this.visibility.install(slot,mesh);
      mesh.receiveShadow = true;
      mesh.castShadow = casters?.has(slot) ?? (slot==='voussoir');
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      yield;
    }
    this.buckets.clear();
  }
}

const staged = Symbol('defer landmark construction');

/** A yield may fall between using the same stock part in several batches.
 * Retain only parts that still need their normal end-of-use disposal. */
class Stock {
  private readonly live = new Set<THREE.BufferGeometry>();

  keep(...parts: (THREE.BufferGeometry | undefined)[]) {
    for (const part of parts) {
      if (!part || this.live.has(part)) continue;
      this.live.add(part);
      const release = () => {
        this.live.delete(part);
        part.removeEventListener('dispose', release);
      };
      part.addEventListener('dispose', release);
    }
  }

  dispose() {
    for (const part of this.live) part.dispose();
  }
}

// Settle the volcanic sheet under the paved court, including the coarse
// triangles along its north wall. Blend back into the slope over seven
// metres outside the curtains. Both ends have continuous first derivatives.
function gradeStormCourt(x:number,z:number,y:number) {
  const excess=y-(COURT_Y-.4);
  if(excess<=0)return y;
  const [,,north,west,east]=STORM_WALLS;
  const dx=Math.max(0,west[0]-x,x-east[0]);
  const dz=Math.max(0,north[1]-z,z-STORM_GATE.z);
  const r2=dx*dx+dz*dz;
  if(r2>=49)return y;
  return y-(1-THREE.MathUtils.smoothstep(r2,0,49))*excess*excess/(excess+.22);
}

export class GrandWorldLandmarks {
  readonly paving: { x: number; z: number; radius: number }[] = [];
  readonly group = new THREE.Group();
  private ridgeHeight?: ReturnType<typeof terrainSampler>;

  /** Only the continuous volcanic sheet is a height field. Fort walls,
   * arches and towers keep their own openings and vertical clearances. */
  ridgeHeightAt(x:number,z:number):number {
    return this.ridgeHeight?.(x,z) ?? -Infinity;
  }
  private readonly sectors: { group: THREE.Group; center: THREE.Vector3; radius: number; bridgeLight?: THREE.PointLight }[] = [];
  private readonly galleons: { group: THREE.Group; baseY: number; phase: number }[] = [];
  private astroRingRef: THREE.Mesh | null = null;
  private readonly glowSprites: { sprite: THREE.Sprite; baseScale: number; baseOpacity: number }[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly flock = seaSwifts();
  private readonly gateLeaves: THREE.Group[] = [];
  private clock = 0;
  private reduceMotion: boolean;
  private lanternBoost = 0.34;

  static bridgeLamp(compact: boolean) {
    return compact ? undefined : new THREE.PointLight('#ff9c34', BRIDGE_LIGHT_INTENSITY, 28, 1.55);
  }

  constructor(reduceMotion: boolean, softwareRendering = false,
    bridgeLight?: THREE.PointLight, mode?: typeof staged) {
    this.group.name = 'grand-world-landmarks';
    this.reduceMotion = reduceMotion;
    if (mode !== staged) {
      const steps = this.construct(softwareRendering, bridgeLight);
      while (!steps.next().done) { /* synchronous callers */ }
    }
  }

  /** The unfinished hierarchy stays private. Iterator.return() releases
   * stock, merged geometry, instance buffers, and pending materials. */
  static *assemble(reduceMotion: boolean, softwareRendering = false,
    bridgeLight?: THREE.PointLight): Generator<void, GrandWorldLandmarks, void> {
    const stage = new GrandWorldLandmarks(reduceMotion, softwareRendering, undefined, staged);
    yield* stage.construct(softwareRendering, bridgeLight);
    return stage;
  }

  private *construct(softwareRendering: boolean, bridgeLight?: THREE.PointLight) {
    const stock = new Stock();
    let complete = false;
    this.group.add(this.flock);
    try {
      yield;
      yield* this.populate(softwareRendering, stock);
      // The caller may still use the lamp while the harbor streams. Take
      // ownership only at commit and keep the original sector ordering.
      const lamp = bridgeLight ?? GrandWorldLandmarks.bridgeLamp(softwareRendering);
      if (lamp) {
        lamp.position.set(LAMP_X+1.11, LANDING_Y+2.38, LAMP_Z);
        const tide = this.sectors[2].group;
        this.group.remove(tide);
        this.group.add(lamp, tide);
        this.sectors[1].bridgeLight = lamp;
      }
      complete = true;
    } finally {
      stock.dispose();
      if (!complete) this.dispose();
    }
  }

  private *populate(softwareRendering: boolean, stock: Stock) {
    const compact = softwareRendering;
    const owned = this.ownedMaterials;
    function* prepare(material: THREE.Material) {
      owned.push(material);
      yield;
      return material;
    }
    const boards = yield* prepare(createJoinery('#98704c','boards'));
    const rock = yield* prepare(createPainterlySolid(painterlyAir()));
    const mats: Record<MatSlot, THREE.Material> = {
      voussoir: yield* prepare(createCutStone('#c2ac8a','arch')),
      warmStone: yield* prepare(createCutStone('#c4b498','wall')),
      gothicStone: yield* prepare(createCutStone('#9f97a1','wall')),
      granite: rock, volcanic: rock, timber: yield* prepare(createJoinery('#986d47','timber')),
      harborDeck: boards, harborCurb: boards, postTimber: yield* prepare(createJoinery('#713928','timber')),
      mossyTimber: yield* prepare(createRainOak()),
      hull: yield* prepare(createJoinery('#853c2c','hull')),
      plaster: yield* prepare(createJoinery('#cbb68e','plaster')),
      rope: yield* prepare(createJoinery('#e0b977','rope')),
      roofSlate: yield* prepare(createJoinery('#596a84','tile')),
      roofRed: yield* prepare(createJoinery('#af593d','tile')),
      bronze: yield* prepare(createJoinery('#ad8455','bronze')),
      warmGlow: yield* prepare(createJoinery('#ffbe62','lamp')),
      stormFacet: yield* prepare(relicPaint('lens','#7b47b7','#c699ff',.85)),
      orbitalFacet: yield* prepare(relicPaint('lens','#1775a2','#5eeaef',.75)),
      cyanGlow: yield* prepare(createJoinery('#55cdd9','lamp')),
      sail: yield* prepare(createSailMaterial()),
    };
    const pieceMaterial = createPieceMaterial();
    owned.length = 0;
    owned.push(pieceMaterial, ...new Set(Object.values(mats)));
    yield;
    const glowTex = getGlowOrbTexture();
    yield;

    const addGlow = (parent: THREE.Group, x: number, y: number, z: number, color: string, scale: number, baseOpacity = 0.44) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex,
        color,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      sp.position.set(x, y, z);
      sp.scale.set(scale, scale, 1);
      parent.add(sp);
      this.glowSprites.push({ sprite: sp, baseScale: scale, baseOpacity });
    };

    const addHangingLantern = (batch: GeometryBatcher, x: number, y: number, z: number) => {
      const roof = new THREE.CylinderGeometry(0.10, 0.34, 0.16, 6);
      const pane = new THREE.CylinderGeometry(0.19, 0.15, 0.39, 6);
      const stile = new THREE.BoxGeometry(0.045, 0.43, 0.045);
      const hanger = new THREE.TorusGeometry(0.076, 0.024, 5, 12);
      batch.add('bronze', hanger, x, y + 0.39, z);
      batch.add('bronze', roof, x, y + 0.25, z);
      batch.add('bronze', roof, x, y - 0.25, z, Math.PI, 0, 0, 0.8, 0.65, 0.8);
      batch.add('warmGlow', pane, x, y, z);
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        batch.add('bronze', stile, x + 0.21 * Math.sin(angle), y, z + 0.21 * Math.cos(angle));
      }
      for (const part of [roof, pane, stile, hanger]) part.dispose();
    };

    // The harbour guild's ring and split pennant sit on the roof spindle.
    // The vane follows the trees’ prevailing wind. Its fixed crosspiece
    // lies on the north-south axis of the harbour.
    const fitHarborVane = (b: GeometryBatcher, x: number, peak: number, z: number) => {
      const seat = new THREE.CylinderGeometry(.19, .37, .45, 8);
      const bearing = new THREE.CylinderGeometry(.17, .17, .17, 10);
      const compass = new THREE.CylinderGeometry(.051, .051, 1.95, 8);
      const rim = new THREE.TorusGeometry(.34, .056, 5, 16);
      const cap = new THREE.OctahedronGeometry(.18);
      const outline = new THREE.Shape();
      outline.moveTo(-1.14,0);
      outline.lineTo(-.65,.18);
      outline.lineTo(-.69,.05);
      outline.lineTo(.46,.05);
      outline.quadraticCurveTo(1.02,.48,1.64,.37);
      outline.lineTo(1.20,.02);
      outline.lineTo(1.53,-.34);
      outline.quadraticCurveTo(.98,-.12,.52,-.16);
      outline.lineTo(.46,-.05);
      outline.lineTo(-.69,-.05);
      outline.lineTo(-.65,-.18);
      outline.closePath();
      const blade = new THREE.ExtrudeGeometry(outline, {
        steps:1, curveSegments:4, depth:.046, bevelSegments:1, bevelSize:.012, bevelThickness:.01,
      }).translate(0,0,-.023);
      b.add('bronze', seat, x, peak+.08, z);
      for (const dy of [.35,1.12,1.5]) b.add('bronze', bearing, x, peak+dy, z);
      b.add('bronze', rim, x, peak+.74, z, 0, Math.PI/2);
      b.add('bronze', compass, x, peak+.74, z, Math.PI/2);
      for (const end of [-1,1]) {
        b.add('bronze', cap, x, peak+.74, z+end*.96, Math.PI/2, 0, 0, .82, 1.34, .82);
      }
      b.add('bronze', blade, x, peak+1.30, z, 0, -Math.atan2(.5,.86));
      b.add('bronze', cap, x, peak+2.28, z, 0, Math.PI/4, 0, 1, 1.56, 1);
      for (const g of [seat,bearing,compass,rim,cap,blade]) g.dispose();
    };

    const addBatchedTower = function* (
      b: GeometryBatcher, x: number, z: number, radius: number, height: number,
      roofSlot: 'roofSlate' | 'roofRed', hasLantern = true, baseYOverride?: number,
    ) {
      const y = (baseYOverride ?? sampleContinentHeight(x, z)) - 2.2;
      const radSegs = compact ? 12 : 32;
      const baseGeo = new THREE.CylinderGeometry(radius * 1.14, radius * 1.32, height * 0.26, radSegs);
      stock.keep(baseGeo);
      yield;
      // Molded horizontal stone string-course cornice bands & 4 vertical Gothic buttress pilasters (transforms plain cylinders into crisp sculpted medieval architecture!)
      const bandLowGeo = new THREE.TorusGeometry(radius * 1.04, radius * 0.068, 8, radSegs);
      const bandMidGeo = new THREE.TorusGeometry(radius * 0.99, radius * 0.064, 8, radSegs);
      const pilasterGeo = new THREE.BoxGeometry(radius * 0.20, height * 0.70, radius * 0.24);
      stock.keep(bandLowGeo, bandMidGeo, pilasterGeo);
      yield;
      // True medieval machicolated stone parapet gallery: wide corbelled gallery (1.28*r) solidly supporting every merlon strictly inside its outer lip (ZERO floating/overhanging boxes!)
      const corbelBase = y + height * 0.90;
      const corbelHeight = Math.max(0.82, height * 0.055);
      const parapetBase = corbelBase + corbelHeight;
      const parapetHeight = y + height * 1.02 - 0.14 - parapetBase;
      const corbelGeo = new THREE.CylinderGeometry(radius * 1.28, radius * 0.96, corbelHeight, radSegs);
      const parapetGeo = new THREE.CylinderGeometry(radius * 1.28, radius * 1.28, parapetHeight, radSegs);
      const capDeckGeo = new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, 0.28, radSegs);
      const finialGeo = new THREE.CylinderGeometry(0.05, 0.18, 2.8, 10);
      stock.keep(corbelGeo, parapetGeo, capDeckGeo, finialGeo);

      yield;
      b.add('warmStone', baseGeo, x, y + height * 0.13, z);
      yield* b.masonry.drumSteps(x, y + height * 0.19, z, radius, height * 0.74, '#b5a492', hasLantern);
      yield;
      b.add('warmStone', bandLowGeo, x, y + height * 0.34, z, Math.PI / 2);
      b.add('warmStone', bandMidGeo, x, y + height * 0.64, z, Math.PI / 2);
      yield;
      for (let p = 0; p < 4; p++) {
        const pa = (p / 4) * Math.PI * 2 + Math.PI * 0.25;
        b.add('warmStone', pilasterGeo, x + Math.cos(pa) * radius * 0.98, y + height * 0.52, z + Math.sin(pa) * radius * 0.98, 0, -pa);
      }
      yield;
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        for (let step = 0; step < 3; step++) {
          const projection = radius * (0.92 + step * 0.055);
          const rise = Math.min(0.40, height * 0.015);
          b.masonry.box(x + projection * Math.sin(a), corbelBase + (step - 1.5) * rise,
            z + projection * Math.cos(a), radius * 0.23, rise, radius * (0.36 + step * 0.08), a, '#a39a90');
        }
      }
      b.add('gothicStone', corbelGeo, x, corbelBase + corbelHeight * 0.5, z);
      b.add('gothicStone', parapetGeo, x, parapetBase + parapetHeight * 0.5, z);
      b.add('gothicStone', capDeckGeo, x, y + height * 1.02, z);
      // A timber curb stands above the gallery. Its octagonal fascia meets
      // the tile apron, leaving a dark reveal below the projecting drip edge.
      const deck = y + height * 1.02 + 0.14;
      const eave = deck + 1.08;
      yield;
      const curb = new THREE.CylinderGeometry(radius*.79,radius*.82,.97,8,1,false,Math.PI/8);
      b.add('postTimber',curb,x,deck+0.485,z);
      curb.dispose();
      for (let i=0;i<8;i++) {
        const a = i * Math.PI/4;
        const run = radius*0.81;
        b.masonry.box(x+run*Math.sin(a),eave-0.23,z+run*Math.cos(a),
          2*run*Math.tan(Math.PI/8)+0.07,0.26,0.12*radius,a,'#493d41');
      }
      const roofHeight = height * 0.44;
      yield* b.masonry.roofSteps(x, eave, z, radius * 0.94, roofHeight, roofSlot === 'roofRed' ? '#ab5543' : '#515e76');
      yield;
      b.add('bronze', finialGeo, x, eave + roofHeight + 0.94, z);
      if (b === dawnBatch) fitHarborVane(b, x, eave + roofHeight, z);

      const merlonCount = 10;
      yield;
      for (let m = 0; m < merlonCount; m++) {
        const a = (m / merlonCount) * Math.PI * 2;
        const mx = x + Math.cos(a) * radius * 1.12;
        const mz = z + Math.sin(a) * radius * 1.12;
        // Seated strictly inside corbelled gallery with beveled coping capstones (100% solid stone support!)
        yield* b.masonry.wallSteps(mx, deck, mz, radius * 0.44, 0.62, radius * 0.23, Math.PI / 2 - a, '#968b82');
        b.masonry.box(mx, deck + 0.69, mz, radius * 0.48, 0.14, radius * 0.27, Math.PI / 2 - a, '#bdab93');
      }
      bandLowGeo.dispose(); bandMidGeo.dispose(); pilasterGeo.dispose();
      baseGeo.dispose(); corbelGeo.dispose(); parapetGeo.dispose(); capDeckGeo.dispose(); finialGeo.dispose();
    };

    /* ================= SECTOR I: DAWN SUNSET HARBOR OVER REAL BAY, GALLEONS & REF 20 PAVILION ================= */
    const dawnGroup = new THREE.Group();
    dawnGroup.name = 'landmarks-dawn';
    this.group.add(dawnGroup);
    const dawnBatch = new GeometryBatcher(new HarborRanges());

    // 1. Long Planked Wooden Harbor Jetty Pier extending WEST from shore quay (x = -77.5 -> -132, z = 10) straight to the Island Fortress! (EXACT REF 11!)
    {
      const harborPlankGeometry = createHarborPlankBuilder(part => stock.keep(part));
      const pierY = WATER_LEVEL + 1.55;
      const pierZ = HARBOR_MAIN_PLANKS.centerZ;
      const curbY = pierY + 0.14;
      const curb = HARBOR_CURB;
      const main = HARBOR_MAIN_PLANKS;
      const sideDeck = HARBOR_SIDE_PLANKS;
      const mainBearing = pierY - 0.065;
      const sideBearing = pierY - 0.085;
      const socket = 0.003;
      const stringerDepth = 0.28;
      const capDepth = 0.26;
      const plankSizes = [[0.414, 5.52, 0.012], [0.418, 5.66, 0.014], [0.410, 5.55, 0.013]];
      const pileGeo = new THREE.CylinderGeometry(0.30, 0.36, 7.6, 16);
      const bollardGeo = new THREE.CylinderGeometry(0.22, 0.28, 1.25, 16);
      stock.keep(pileGeo, bollardGeo);
      yield;
      const ironBandGeo = new THREE.TorusGeometry(0.25, 0.032, 10, 24);
      const ropeCoilGeo = new THREE.TorusGeometry(0.29, 0.046, 10, 24);
      stock.keep(ironBandGeo, ropeCoilGeo);
      yield;
      const postGeo = new THREE.CylinderGeometry(0.13, 0.16, 2.90, 24);
      const addSunPost = (geometry: THREE.CylinderGeometry, x: number, y: number, z: number) => {
        dawnBatch.add('postTimber', geometry, x, y, z);
      };
      const postCollarGeo = new THREE.CylinderGeometry(0.19, 0.21, 0.28, 24);
      const armGeo = new THREE.BoxGeometry(0.13, 0.13, 0.98);
      const lampGeo = new THREE.CylinderGeometry(0.176, 0.155, 0.46, 8);

      stock.keep(postGeo, postCollarGeo, armGeo, lampGeo);
      yield;
      const compactCurb = compact ? new THREE.BoxGeometry(curb.width, curb.height, curb.length) : undefined;
      const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.08, 8);
      const cageRoofGeo = new THREE.ConeGeometry(0.32, 0.30, 8);
      const cageBarGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.50, 8);
      stock.keep(compactCurb, boltGeo, cageRoofGeo, cageBarGeo);

      // Fit the underside to a common bearing plane while retaining the crown
      // and slight roll of individual boards on the exposed walking surface.
      for (let i = 0; i < main.count; i++) {
        yield;
        const px = main.start + i * main.step;
        const hJit = (((i * 17 + 3) % 7) - 3) * 0.003;
        const roll = Math.sin(i * 2.41 + 0.73) * 0.005;
        const heading = Math.sin(i * 3.4) * 0.0014;
        const offset = Math.sin(i * 1.39) * 0.067;
        const [width, length, radius] = plankSizes[(i * 17 + (i >> 2)) % plankSizes.length];
        const thickness = 0.215;
        const y = mainBearing + thickness * 0.5 + hJit;
        const z = pierZ + offset;
        const bearingOffset = mainBearing - y - socket;
        const plank = compact ? new THREE.BoxGeometry(width, thickness, length)
          : yield* harborPlankGeometry.steps(width, thickness, length, radius, [px, z], false, true, { roll, bearingOffset });
        if (compact) seatHarborPlank(plank, thickness, roll, bearingOffset);
        dawnBatch.add('harborDeck', plank, px, y, z, roll, heading);
        plank.dispose();
        if (!compact && i % 3 === 0) {
          for (const bz of [-2.35, 2.35]) {
            const boardTop = thickness * 0.5 + harborPlankWarpAt(px, z, bz);
            const boltY = boardTop * Math.cos(roll) - bz * Math.sin(roll);
            const boltZ = boardTop * Math.sin(roll) + bz * Math.cos(roll);
            dawnBatch.add('bronze', boltGeo, px + boltZ * Math.sin(heading), y + boltY, z + boltZ * Math.cos(heading), roll, heading);
          }
        }
      }
      yield;
      const makeBeam = function* (width: number, height: number, length: number) {
        if (compact) return new THREE.BoxGeometry(width, height, length);
        return yield* harborPlankGeometry.steps(width, height, length, 0.014, undefined, true);
      };
      const beamSlot = compact ? 'timber' : 'harborDeck';
      const mainRun = Math.abs(main.step) * (main.count - 1) + 0.42;
      const mainStringer = yield* makeBeam(0.38, stringerDepth, mainRun);
      stock.keep(mainStringer);
      const mainCenter = main.start + main.step * (main.count - 1) * 0.5;
      for (const offset of [-2.36, 0, 2.36]) {
        yield;
        dawnBatch.add(beamSlot, mainStringer, mainCenter, mainBearing - stringerDepth * 0.5, pierZ + offset, 0, Math.PI * 0.5);
      }
      mainStringer.dispose();
      yield;
      const mainCap = yield* makeBeam(0.46, capDepth, 5.85);
      stock.keep(mainCap);
      const mainCapY = mainBearing - stringerDepth - capDepth * 0.5 + socket;
      const mainPileY = mainCapY - capDepth * 0.5 - pileGeo.parameters.height * 0.5 + socket;
      dawnBatch.add(beamSlot, mainCap, -77.2, mainCapY, pierZ);
      for (const side of [-1, 1]) {
        for (let c = 0; c < curb.count; c++) {
          yield;
          const x = curb.firstX - c * curb.step;
          const z = pierZ + side * curb.offsetZ;
          const beam = compactCurb ?? (yield* harborPlankGeometry.steps(curb.width, curb.height, curb.length, 0.036, [x, z], true));
          dawnBatch.add(compact ? 'timber' : 'harborCurb', beam, x, curbY, z, 0, Math.PI * 0.5);
          if (!compactCurb) beam.dispose();
        }
        // Heavy foreground entry corner pilings with forged iron top collars & triple-coiled braided hemp mooring ropes (clean vertical cylindrical grain — ZERO diagonal dark band!)
        yield;
        dawnBatch.add('postTimber', pileGeo, -77.2, mainPileY, pierZ + side * 2.58);
        addSunPost(bollardGeo, -77.2, pierY + 0.65, pierZ + side * 2.60);
        dawnBatch.add('bronze', ironBandGeo, -77.2, pierY + 1.15, pierZ + side * 2.60, Math.PI / 2);
        dawnBatch.add('rope', ropeCoilGeo, -77.2, pierY + 0.48, pierZ + side * 2.60, Math.PI / 2 + 0.05, 0.2, 0.04);
        dawnBatch.add('rope', ropeCoilGeo, -77.2, pierY + 0.57, pierZ + side * 2.60, Math.PI / 2 - 0.04, 0.9, -0.03);
        dawnBatch.add('rope', ropeCoilGeo, -77.2, pierY + 0.66, pierZ + side * 2.60, Math.PI / 2 + 0.03, 1.7, 0.05);
      }
      boltGeo.dispose(); compactCurb?.dispose();
      for (let p = 0; p < QUAY_POSTS.count; p++) {
        const px = QUAY_POSTS.first - p * QUAY_POSTS.stride;
        dawnBatch.add(beamSlot, mainCap, px, mainCapY, pierZ);
        for (const side of [-1, 1]) {
          yield;
          dawnBatch.add('postTimber', pileGeo, px, mainPileY, pierZ + side * 2.58);
          if (p % 2 === 0) {
            addSunPost(bollardGeo, px, pierY + 0.62, pierZ + side * 2.50);
            dawnBatch.add('bronze', ironBandGeo, px, pierY + 1.12, pierZ + side * 2.50, Math.PI / 2);
            if (p < 4) {
              dawnBatch.add('rope', ropeCoilGeo, px, pierY + 0.50, pierZ + side * 2.50, Math.PI / 2 + 0.04, p * 0.7, 0.03);
              dawnBatch.add('rope', ropeCoilGeo, px, pierY + 0.59, pierZ + side * 2.50, Math.PI / 2 - 0.05, p * 1.1, -0.04);
              dawnBatch.add('rope', ropeCoilGeo, px, pierY + 0.68, pierZ + side * 2.50, Math.PI / 2 + 0.03, p * 1.6, 0.04);
            }
          } else {
            // Ornate wrought-iron 4-strut hanging harbor lantern cages with clean vertical oak post grain & luminous glowing core (REF 11!)
            yield;
            addSunPost(postGeo, px, pierY + 1.48, pierZ + side * 2.66);
            dawnBatch.add('bronze', postCollarGeo, px, pierY + 0.18, pierZ + side * 2.66);
            dawnBatch.add('bronze', postCollarGeo, px, pierY + 2.88, pierZ + side * 2.66, 0, 0, 0, 0.85, 0.65, 0.85);
            dawnBatch.add('bronze', armGeo, px, pierY + 2.78, pierZ + side * 2.28);
            const lx = px;
            const ly = QUAY_POSTS.lampY;
            const lz = pierZ + side * QUAY_POSTS.lampSpan;
            dawnBatch.add('bronze', cageRoofGeo, lx, ly + 0.32, lz);
            dawnBatch.add('bronze', cageRoofGeo, lx, ly - 0.30, lz, Math.PI, 0, 0, 0.8, 0.55, 0.8);
            for (let s = 0; s < 4; s++) {
              const a = (s / 4) * Math.PI * 2 + 0.4;
              dawnBatch.add('bronze', cageBarGeo, lx + Math.cos(a) * 0.21, ly, lz + Math.sin(a) * 0.21);
            }
            dawnBatch.add('warmGlow', lampGeo, lx, ly, lz);
            addGlow(dawnGroup, lx, ly, lz, '#ffae44', 1.1, 0.26);
          }
        }
      }
      mainCap.dispose();
      cageRoofGeo.dispose(); cageBarGeo.dispose(); ironBandGeo.dispose(); ropeCoilGeo.dispose(); postCollarGeo.dispose();
      const { centerX: sideX, width, length } = sideDeck;
      const thickness = 0.198;
      const radius = 0.013;
      const sideY = sideBearing + thickness * 0.5 - socket;
      const heading = Math.PI * 0.5;
      const compactSidePlank = compact ? new THREE.BoxGeometry(width, thickness, length) : undefined;
      stock.keep(compactSidePlank);
      for (let i = 0; i < sideDeck.count; i++) {
        yield;
        const z = sideDeck.start + i * sideDeck.step;
        const sidePlank = compactSidePlank ?? (yield* harborPlankGeometry.steps(width, thickness, length, radius, [sideX, z], false, true));
        dawnBatch.add('harborDeck', sidePlank, sideX, sideY, z, 0, heading);
        if (!compactSidePlank) sidePlank.dispose();
      }
      const sideRun = sideDeck.step * (sideDeck.count - 1) + width;
      yield;
      const sideCenter = sideDeck.start + sideDeck.step * (sideDeck.count - 1) * 0.5;
      const sideStringer = yield* makeBeam(0.36, stringerDepth, sideRun);
      stock.keep(sideStringer);
      for (const offset of [-1.76, 1.76]) {
        dawnBatch.add(beamSlot, sideStringer, sideX + offset, sideBearing - stringerDepth * 0.5, sideCenter);
      }
      const sideCap = yield* makeBeam(0.42, capDepth, 4.1);
      const sideCapY = sideBearing - stringerDepth - capDepth * 0.5 + socket;
      const sidePileY = sideCapY - capDepth * 0.5 - pileGeo.parameters.height * 0.5 + socket;
      for (let p = 0; p < 6; p++) {
        const z = pierZ - 4 - p * 5;
        dawnBatch.add(beamSlot, sideCap, sideX, sideCapY, z, 0, heading);
        dawnBatch.add('postTimber', pileGeo, sideX - 1.76, sidePileY, z);
        dawnBatch.add('postTimber', pileGeo, sideX + 1.76, sidePileY, z);
      }
      compactSidePlank?.dispose(); sideStringer.dispose(); sideCap.dispose();
      pileGeo.dispose(); bollardGeo.dispose(); postGeo.dispose(); armGeo.dispose(); lampGeo.dispose();
    }

    // 2. Monumental Crenellated Stone Island Harbor Fortress crowning the Sea-Islet at the end of the pier (x = -146, z = 10) (EXACT REF 11!)
    {
      const baseH = GATE_FLOOR;
      yield;
      const foundationGeo = new THREE.CylinderGeometry(16.2, 18.6, 5.2, 18);
      stock.keep(foundationGeo);
      // Grounded submerged masonry sea-wall base plunging below lakebed -> 100% solid island contact!
      dawnBatch.add('gothicStone', foundationGeo, -146, WATER_LEVEL - 0.8, 10);
      this.paving.push({ x: -146, z: 10, radius: 16.2 });
      // The quay runs straight into a gate passage through the curtain wall.
      const ringWidth = .76, radius = OCEAN_GATE.inner + ringWidth/2, depth = OCEAN_GATE.depth;
      const inner = radius - ringWidth / 2, outer = radius + ringWidth / 2;
      const spring = OCEAN_GATE.spring, wallTop = baseH + 7.50;
      const wing = 12 - outer;
      for (const side of [-1, 1]) {
        yield* dawnBatch.masonry.wallSteps(-135, baseH - 0.7, 10 + side * (outer + wing / 2),
          wing, 8.2, depth, Math.PI / 2, '#c4b199');
        yield* dawnBatch.masonry.wallSteps(-135, baseH - 0.7, 10 + side * radius,
          ringWidth, spring - baseH + 0.7, depth + 0.28, Math.PI / 2, '#b2a18c');
        dawnBatch.masonry.box(-135, spring - 0.14, 10 + side * radius,
          depth + 0.48, 0.28, ringWidth + 0.18, 0, '#cbbb9f');
      }
      yield;
      const gate = cutStoneArch(radius, ringWidth, depth + 0.34, mats.voussoir, 'round');
      gate.position.set(-135, spring, 10);
      gate.rotation.y = Math.PI / 2;
      dawnGroup.add(gate);

      // Fill the spandrels up to the parapet. Each chord shares the extrados
      // of a voussoir so there is no backing wall across the opening.
      yield;
      const shape = new THREE.Shape();
      shape.moveTo(-outer, 0);
      shape.lineTo(-outer, wallTop - spring);
      shape.lineTo(outer, wallTop - spring);
      for (let i = 0; i <= 13; i++) {
        const angle = i * Math.PI / 13;
        shape.lineTo(outer * Math.cos(angle), outer * Math.sin(angle));
      }
      shape.closePath();
      const spandrels = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      spandrels.translate(0, 0, -depth / 2);
      dawnBatch.add('warmStone', spandrels, -135, spring, 10, 0, Math.PI / 2);
      spandrels.dispose();

      // Oak leaves stand back from the outer face. The heads follow the
      // intrados, while hinge straps meet the two jambs at pintle height.
      yield;
      const board = new THREE.BoxGeometry(1, 1, 1);
      stock.keep(board);
      const oakLeaves = [new GeometryBatcher(),new GeometryBatcher()];
      const sill = baseH + .195, boards = 16, pitch = inner * 2 / boards;
      // Three threshold courses span the gap from the final pier board to the
      // doorway. Their top clears the dressed sea wall at water level + 1.8.
      for (let row = 0; row < 3; row++) {
        for (let slab = 0; slab < 4; slab++) {
          dawnBatch.masonry.threshold(-132.98 - row * 1.30, baseH + 0.076, 10 + (slab - 1.5) * inner / 2,
            1.30, 0.18, inner / 2);
        }
      }
      // Cut the heads to the actual polygonal intrados, including every
      // chord vertex inside each board. Tongues behind the joints stop
      // daylight from leaking between the closed leaves.
      const cut = Array.from({ length: 14 }, (_, i) => {
        const a = Math.PI*i/13;
        return { u: -inner*Math.cos(a), v: spring+inner*Math.sin(a) };
      });
      const headAt = (u: number) => {
        const i = Math.max(1, cut.findIndex(p => p.u >= u));
        const a = cut[i-1], b = cut[i];
        return THREE.MathUtils.lerp(a.v,b.v,(u-a.u)/(b.u-a.u))+0.025;
      };
      for (let j = 0; j < boards; j++) {
        yield;
        const along = -inner + (j + 0.5) * pitch;
        const left = along - pitch/2+0.006, right = along + pitch/2-0.006;
        const profile = new THREE.Shape();
        profile.moveTo(left-along,sill);
        for (const u of [left, ...cut.filter(p => p.u>left && p.u<right).map(p=>p.u), right])
          profile.lineTo(u-along,headAt(u));
        profile.lineTo(right-along,sill);
        profile.closePath();
        const oak = new THREE.ExtrudeGeometry(profile,{depth:0.18, bevelEnabled:false});
        const leaf = oakLeaves[Number(along>0)];
        leaf.add('postTimber',oak,-136.03,0,10+along,0,-Math.PI/2);
        oak.dispose();
        if (j && j!==boards/2) {
          const h = headAt(left-0.006) - sill;
          leaf.add('postTimber',board,-136.24,sill+h/2,10+left-0.006,0,0,0,0.07,h,0.06);
        }
      }
      const handle = new THREE.TorusGeometry(0.145,0.034,6,18);
      const stud = new THREE.CylinderGeometry(0.052,0.052,0.056,8);
      stock.keep(handle, stud);
      for (const side of [-1, 1]) {
        yield;
        const leaf = oakLeaves[Number(side>0)];
        // A continuous oak shoe across the plank ends. It sits just
        // inside the stone threshold so no slivers of bright ground can
        // show through between the separate tongues at grazing angles.
        const foot = 10 + side*(inner*.5+.008);
        leaf.add('postTimber',board,-136.018,baseH+.326,foot,0,0,0,.15,.25,inner-.025);
        leaf.add('bronze',board,-135.933,baseH+.366,foot,0,0,0,.038,.052,inner-.025);
        for (let i=0; i<4; i++)
          leaf.add('bronze',stud,-135.936,baseH+.259,10+side*(.20+i*.665),0,0,Math.PI/2);
        const pull = 10 + side*0.40;
        leaf.add('bronze',board,-135.99,sill+1.86,pull,0,0,0,0.09,0.35,0.28);
        leaf.add('bronze',handle,-135.91,sill+1.72,pull,0,Math.PI/2);
        for (const y of [sill + 1.0, spring - 0.34]) {
          yield;
          leaf.add('bronze', board, -135.99, y, 10 + side * inner * 0.56,
            0, 0, 0, 0.08, 0.14, inner * 0.85);
          for (let nail=1;nail<=5;nail++)
            leaf.add('bronze',stud,-135.94,y,10+side*(0.12+nail*0.43),0,0,Math.PI/2);
        }
        // A fixed pintle carries the boards, pull and ironwork together.
        const hinge = new THREE.Group();
        hinge.position.set(-136.11,0,10+side*inner);
        hinge.name = side>0 ? 'quay-north-leaf' : 'quay-south-leaf';
        const panels = new THREE.Group();
        panels.position.copy(hinge.position).negate();

        hinge.add(panels);
        dawnGroup.add(hinge);
        yield* leaf.flushSteps(panels,mats,HARBOR_SHADOW_CASTERS);
        this.gateLeaves.push(hinge);
        // Return the footing into the gate instead of ending the stone
        // wall flush at the level of the approach.
        const mid = 10 + side*(outer+wing/2);
        for (let k=0;k<2;k++) {
          yield* dawnBatch.masonry.wallSteps(-133.25,baseH+0.45+k*0.46,mid,wing,0.46,0.52-k*0.14,Math.PI/2,
            k ? '#a5947f' : '#826f65');
        }
        for (const offset of [4.05,8.45]) {
          const pz = 10+side*offset;
          yield* dawnBatch.masonry.wallSteps(-133.12,baseH+1.37,pz,0.88,5.7,0.52,Math.PI/2,'#ac9981');
          dawnBatch.masonry.box(-133.11,baseH+7.22,pz,0.78,0.30,1.12,0,'#d2bf9b');
        }
      }
      // Lay the threshold inside the jambs. Keep the ironwork on the
      // opening side and suspend a single light from the central voussoir.
      const {x: lampX, y: lampY, z: lampZ} = GATE_LAMP;
      const crownY = spring + inner*Math.cos(Math.PI/26);
      const stemY = lampY + .43;
      dawnBatch.add('bronze',board,lampX,crownY,lampZ,0,0,0,.31,.12,.28);
      dawnBatch.add('bronze',board,lampX,(stemY+crownY)/2,lampZ,0,0,0,.044,crownY-stemY,.044);
      yield;
      addHangingLantern(dawnBatch,lampX,lampY,lampZ);
      // The same dye and solar insignia as the home fleet. Tension at the
      // sewn tube gives way to larger pleats near the split foot.
      const pole = new THREE.CylinderGeometry(.061,.061,2.92,10);
      const finial = new THREE.SphereGeometry(.112,8,6);
      stock.keep(pole, finial);
      for (const side of [-1,1]) {
        yield;
        const z = 10 + side * 6.25;
        const head = baseH+6.27;
        const x = -132.84;
        dawnBatch.add('bronze',pole,x,head,z,Math.PI/2);
        for (const end of [-1,1]) {
          dawnBatch.add('bronze',finial,x,head,z+end*1.46);
          dawnBatch.add('postTimber',board,x-.21,head,z+end*1.22,0,0,0,.65,.17,.16);
          dawnBatch.add('bronze',board,x-.39,head,z+end*1.22,0,0,0,.21,.46,.25);
        }
        const banner = new THREE.PlaneGeometry(2.18,4.01,24,16);
        stock.keep(banner);
        const {position,uv} = banner.attributes;
        for(let i=0;i<position.count;i++){
          if ((i & 127) === 0) yield;
          const u = 2*uv.getX(i)-1;
          const drop = 1-uv.getY(i);
          const pleat = Math.cos(3*Math.PI*u+.95*drop);
          const bend = (.032+.09*drop)*pleat + drop*drop*(.24+.058*Math.sin(16*u));
          position.setXYZ(i, x+bend,head-.023-4.01*drop+.52*(1-Math.abs(u))*drop**4,
            z-u*1.09+.05*drop*drop*side);
          uv.setX(i,4+uv.getX(i));
        }
        yield;
        yield* surfaceNormals(banner);
        dawnBatch.add('sail',banner,0,0,0);
        banner.dispose();
      }
      finial.dispose();
      pole.dispose();
      handle.dispose(); stud.dispose(); board.dispose();
      for (let m = 0; m < 7; m++) {
        const z = -0.5 + m * 3.5;
        yield* dawnBatch.masonry.wallSteps(-135, baseH + 7.50, z, 1.88, 1.10, 3.4, Math.PI/2, '#b6a48f');
        dawnBatch.masonry.box(-135, baseH + 8.76, z, 3.65, 0.32, 2.08, 0, '#d2bca1');
      }
      yield* buildQuayCourtSteps(dawnBatch);
      yield;
      gateGallery(dawnBatch.masonry);
      for (const [x,z,radius,height] of HARBOR_TOWERS) {
        yield;
        const footing = z===QUAY_HALL.z ? KEEP_DRUM_FOOT+2.2 : baseH;
        yield* addBatchedTower(dawnBatch,x,z,radius,height,'roofSlate',true,footing);
      }
      foundationGeo.dispose();
    }

    // 3. Twin Moored Sculpted Medieval Sailing Galleons floating cleanly over REAL Sunset Bay Water! (REF 00 / REF 11 — ZERO potato hulls!)
    const galleons = this.galleons;
    const buildGalleon = function* (gx: number, gz: number, rotY: number, scale: number, phase: number) {
      const g = new THREE.Group();
      dawnGroup.add(g);
      g.position.set(gx, WATER_LEVEL + 0.08, gz);
      g.rotation.y = rotY;
      g.scale.setScalar(scale);

      const gb = new GeometryBatcher();
      const { shell, deck, transom, rails, edgeAt, railHeight } = yield* createGalleonHullSteps(compact);
      stock.keep(shell, deck, transom, ...rails);
      yield;
      gb.add('hull', shell, 0, 0, 0);
      gb.add('hull', transom, 0, 0, 0);
      gb.add('harborDeck', deck, 0, 0, 0);
      for (const rail of rails) gb.add('postTimber', rail, 0, 0, 0);

      // The quarter gallery sits in the raised afterbody. Individual mullions,
      // hoods and sills frame the glazing visible between the stern timbers.
      yield;
      const block = new THREE.BoxGeometry(1, 1, 1);
      stock.keep(block);
      gb.add('timber', block, -6.15, 3.25, 0, 0, 0, 0, 3.85, 2.18, 2.68);
      // Framed companionway, threshold, boarded door and a narrow transom light.
      for (const side of [-1, 1]) {
        gb.add('postTimber', block, -4.17, 3.30, 0.55 * side, 0, 0, 0, 0.16, 2.02, 0.14);
        gb.add('postTimber', block, -4.21, 3.30, 1.32 * side, 0, 0, 0, 0.16, 2.02, 0.16);
      }
      for (const y of [2.43, 3.87, 4.23]) {
        gb.add('postTimber', block, -4.15, y, 0, 0, 0, 0, 0.18, 0.12, 1.12);
      }
      for (let i = -2; i <= 2; i++) {
        gb.add('timber', block, -4.19, 3.15, i * 0.19, 0, 0, 0, 0.10, 1.35, 0.18);
        gb.add('warmGlow', block, -4.19, 4.05, i * 0.19, 0, 0, 0, 0.09, 0.24, 0.15);
      }
      for (const y of [2.72, 3.60])
        gb.add('bronze', block, -4.12, y, 0.20, 0, 0, 0, 0.06, 0.08, 0.62);
      gb.add('harborDeck', block, -6.15, 4.39, 0, 0, 0, 0, 4.12, 0.17, 2.96);
      yield;
      for (const side of [-1, 1]) {
        for (let bay = 0; bay < 4; bay++) {
          const x = -7.59 + bay * 0.93;
          gb.add('warmGlow', block, x, 3.70, side * 1.35, 0, 0, 0, 0.66, 0.56, 0.06);
          gb.add('postTimber', block, x, 3.70, side * 1.40, 0, 0, 0, 0.065, 0.58, 0.07);
        }
        for (const y of [3.37, 4.04])
          gb.add('postTimber', block, -6.15, y, side * 1.39, 0, 0, 0, 3.88, 0.11, 0.13);
      }
      for (const z of [-0.82, 0, 0.82]) {
        gb.add('warmGlow', block, -8.10, 3.74, z, 0, 0, 0, 0.08, 0.64, 0.60);
        gb.add('postTimber', block, -8.16, 3.74, z, 0, 0, 0, 0.07, 0.68, 0.07);
      }
      gb.add('timber', block, -8.20, 3.35, 0, 0, 0, 0, 0.32, 0.16, 2.85);
      // Overhanging copper drip moulding and row of glazed lights. The
      // elbows bear directly on the gallery posts, not the floating rail.
      yield;
      for (const side of [-1,1]) {
        gb.add('bronze', block, -6.15, 4.39, side*1.49, 0,0,0, 4.2,.084,.091);
        for (let bay=0; bay<=4; bay++) {
          const x = -8.04 + bay*.94;
          gb.add('postTimber', block, x,3.72,side*1.39, 0,0,0, .105,1.26,.14);
          gb.add('bronze', block, x,4.17,side*1.427, side*.52,0,0, .138,.35,.106);
          if (bay<4) gb.add('postTimber',block,x+.46,3.80,side*1.411,0,0,0,.72,.055,.052);
        }
      }
      gb.add('bronze',block,-4.075,4.39,0,0,0,0,.09,.084,3.04);
      gb.add('bronze',block,-8.225,4.39,0,0,0,0,.09,.084,3.04);
      // Rail around the raised quarterdeck, with a gap at the fore ladder.
      for (const side of [-1,1]) {
        for (let k=0;k<6;k++)
          gb.add('postTimber',block,-8.10+.78*k,4.736,side*1.366,0,0,0,.074,.54,.074);
        gb.add('timber',block,-6.15,5.01,side*1.366,0,0,0,4.04,.09,.10);
      }
      gb.add('timber',block,-8.10,5.01,0,0,0,0,.10,.09,2.74);
      yield;
      for (const side of [-1,1]) {
        gb.add('postTimber',block,-8.10,4.736,side*.72,0,0,0,.074,.54,.074);
        gb.add('postTimber',block,-3.78,3.31,1.04+side*.29,0,0,.36,.09,2.56,.08);
      }
      for (let step=0;step<7;step++) {
        const y = 2.36 + step*.325;
        gb.add('timber',block,-3.78-(y-3.31)*Math.tan(.36),y,1.04,0,0,0,.138,.071,.62);
      }
      // The stern lamp is carried by the gallery. Its glass, cage and halo
      // move together in the main camera and in the bay's planar reflection.
      gb.add('postTimber', block, -8.00, 4.83, 0, 0, 0, 0, 0.14, 0.82, 0.14);
      gb.add('bronze', block, -8.00, 5.19, 0, 0, 0, 0, 0.40, 0.09, 0.40);
      addHangingLantern(gb, -8, 5.45, 0);
      addGlow(g, -8, 5.45, 0, '#ffba52', 1.4, 0.32);

      // Uprights run from the sheer rail to the cap. The wider posts carry
      // the bronze fairleads for the two pairs of shrouds and both sheets.
      yield;
      const pin = new THREE.CylinderGeometry(0.112, 0.112, 0.12, 8);
      stock.keep(pin);
      const railPost = (x: number, side: number, loaded = false) => {
        const p = edgeAt(x, side);
        const width = loaded ? 0.17 : 0.095;
        gb.add('timber', block, p.x, p.y + railHeight / 2, p.z, 0, 0, 0, width, railHeight + (loaded ? 0.18 : 0.02), width);
        p.y += railHeight + 0.13;
        if (loaded) gb.add('bronze', pin, p.x, p.y, p.z);
        return p;
      };
      for (const side of [-1, 1]) {
        yield;
        for (const x of [-9.18, -7.9, -3.2, 1.9, 3.35, 4.8, 6.25, 7.7, 8.72]) railPost(x, side);
      }
      for (const x of [-9.2, 9.2]) {
        const end = edgeAt(x, 1);
        gb.add('postTimber', block, end.x, end.y + railHeight / 2, 0, 0, 0, 0, 0.16, railHeight + 0.16, 0.16);
        gb.add('postTimber', block, end.x, end.y + railHeight, 0, 0, 0, 0, 0.15, 0.15, end.z * 2 + 0.14);
      }
      // A raised hatch forward of the partners follows the deck's sheer.
      const hatch = edgeAt(3.25, 1);
      const slope = Math.atan2(edgeAt(4.05, 1).y - edgeAt(2.45, 1).y, 1.60);
      gb.add('postTimber', block, hatch.x, hatch.y + 0.15, 0, 0, 0, slope, 1.76, 0.26, 1.28);
      gb.add('harborDeck', block, hatch.x, hatch.y + 0.32, 0, 0, 0, slope, 1.89, 0.12, 1.40);

      const aftMast = -4.74;
      yield;
      const mastA = new THREE.CylinderGeometry(0.15, 0.26, 16.8, 8);
      const mastB = new THREE.CylinderGeometry(0.13, 0.22, 13.0, 8);
      const yardGeo = new THREE.CylinderGeometry(0.08, 0.08, 7.8, 6);
      const bowsprit = new THREE.CylinderGeometry(0.09, 0.20, 7.4, 6);
      const crowNest = new THREE.CylinderGeometry(0.75, 0.58, 0.42, 10);
      const partner = new THREE.CylinderGeometry(0.36, 0.44, 0.22, 12);
      const collar = new THREE.CylinderGeometry(0.32, 0.32, 0.11, 12);
      stock.keep(mastA, mastB, yardGeo, bowsprit, crowNest, partner, collar);
yield;

      gb.add('timber', mastA, 1.0, 10.0, 0);
      gb.add('timber', mastB, aftMast, 8.2, 0);
      gb.add('timber', crowNest, 1.0, 13.98, 0);
      gb.add('timber', bowsprit, 10.6, 3.85, 0, 0, 0, -1.14);
      for (const [x, base] of [[1, edgeAt(1, 1).y + 0.07], [aftMast, 4.475]]) {
        gb.add('postTimber', partner, x, base + 0.08, 0);
        gb.add('bronze', collar, x, base + 0.22, 0);
      }

      const rig = (from: THREE.Vector3, to: THREE.Vector3, sag: number, radius: number, steps = sag > 0.1 ? 10 : 3) => {
        const middle = from.clone().lerp(to, 0.5);
        middle.y -= sag;
        const span = new THREE.QuadraticBezierCurve3(from, middle, to);
        const rope = new THREE.TubeGeometry(span, steps, radius, 5, false);
        gb.add('rope', rope, 0, 0, 0);
        rope.dispose();
        return span;
      };
      // The cloth head sits inside the yard's lower face. Read the clews
      // from the deformed cloth so the loaded corners cannot detach.
      const squareSail = function* (mastX: number, yardY: number, w: number, h: number,
        lowerYard?: THREE.Vector3[], crest = false) {
        const yardX = mastX + 0.20;
        const ends: THREE.Vector3[] = [];
        gb.add('timber', yardGeo, yardX, yardY, 0, Math.PI / 2, 0, 0, 1, (w + 0.7) / 7.8, 1);
        yield;
        const cloth = new THREE.PlaneGeometry(w, h, 32, 18);
        stock.keep(cloth);
        const vertices = cloth.attributes.position;
        for (let i = 0; i < vertices.count; i++) {
          if ((i & 127) === 0) yield;
          const u = vertices.getX(i) / (w * 0.5);
          const drop = 0.5 - vertices.getY(i) / h;
          if (crest) cloth.attributes.uv.setX(i, cloth.attributes.uv.getX(i) + 2);
          const free = 1 - u * u;
          const belly = Math.sin(Math.PI * drop * 0.86) * (0.17 + free * 0.83);
          const foldAngle = (u * 1.3 + 0.18 * u * drop) * 9.0 + drop * 1.8;
          const folds = (Math.sin(foldAngle) + 0.28 * Math.sin(foldAngle * 1.77 + u))
            * Math.sin(Math.PI * drop) * (0.35 + 0.65 * Math.abs(u));
          vertices.setXYZ(i, yardX + h * (belly * 0.27 + folds * 0.043),
            yardY - 0.055 - h * drop + h * 0.095 * drop * drop * free,
            u * w * 0.5 * (1 + 0.08 * drop));
        }
        yield;
        yield* surfaceNormals(cloth);
        yield;
        gb.add('sail', cloth, 0, 0, 0);
        for (const side of [-1, 1]) {
          yield;
          const yardEnd = new THREE.Vector3(yardX, yardY, side * (w / 2 + 0.25));
          rig(yardEnd, new THREE.Vector3(mastX, Math.min(18.32, yardY + 3), 0), 0.03, 0.036);
          const clew = new THREE.Vector3().fromBufferAttribute(vertices,
            vertices.count - 1 - (side < 0 ? cloth.parameters.widthSegments : 0));
          const anchor = lowerYard ? lowerYard[ends.length] : railPost(mastX - 1.1, side, true);
          yield;
          rig(clew, anchor, 0.15, 0.035);
          ends.push(yardEnd);
        }
        cloth.dispose();
        return ends;
      };
      const mainYard = yield* squareSail(1, 13.58, 6.8, 5.4, undefined, true);
      yield* squareSail(1, 17.90, 5.2, 3.6, mainYard);
      yield* squareSail(aftMast, 11.25, 5.0, 4.8);
      const stay = new THREE.Vector3(0, bowsprit.parameters.height / 2 - 0.18, 0)
        .applyAxisAngle(new THREE.Vector3(0, 0, 1), -1.14).add(new THREE.Vector3(10.6, 3.85, 0));
      yield;
      rig(new THREE.Vector3(1, 17.95, 0), stay, 0.25, 0.06);
      yield;
      rig(new THREE.Vector3(aftMast, 14.4, 0), new THREE.Vector3(1, 17.95, 0), 0.19, 0.045);
      for (const [mastX, height] of [[1, 14.5], [aftMast, 11.7]]) {
        for (const side of [-1, 1]) {
          yield;
          const head = new THREE.Vector3(mastX, height, 0);
          const fore = rig(railPost(mastX - 0.25, side, true), head, 0.03, 0.044, 15);
          yield;
          const aft = rig(railPost(mastX - 2.0, side, true), head, 0.03, 0.044, 15);
          for (let step = 1; step <= 12; step++) {
            yield;
            const t = step / 15;
            rig(fore.getPointAt(t), aft.getPointAt(t), 0.04, 0.022);
          }
        }
      }
      yield* gb.flushSteps(g, mats, new Set<MatSlot>(['sail', 'hull', 'postTimber', 'timber', 'harborDeck']));

      for (const part of [shell, transom, deck, ...rails, block, mastA, mastB, yardGeo, bowsprit, crowNest, partner, collar, pin])
        part.dispose();


      galleons.push({ group: g, baseY: WATER_LEVEL + 0.08, phase });
    };
    // Left-flank moored sculpted wooden galleon angled gracefully beside the jetty pier + distant sunset ship + soaring sunset seabirds (REF 11!)
    yield* buildGalleon(-114, 24.5, 0.44, 1.02, 0.0);
    yield* buildGalleon(-174, -18, -0.32, 0.96, 2.1);


    // 4. Authentic `REF 20` Carved Mossy Domed Pavilion Shrine overlooking Dawn Portal Valley (-47, -106)!
    {
      const px = -47;
      const pz = -106;
      const py = sampleContinentHeight(px, pz) - 0.5;
      yield;
      const stepA = new THREE.CylinderGeometry(6.8, 7.6, 0.85, 24);
      const stepB = new THREE.CylinderGeometry(5.8, 6.4, 0.75, 24);
      const capGeo = new THREE.BoxGeometry(1.15, 0.36, 1.15);
      const entab = new THREE.CylinderGeometry(5.15, 5.05, 0.92, 32);
      stock.keep(stepA, stepB, capGeo, entab);
      yield;
      const corniceRing = new THREE.TorusGeometry(5.12, 0.24, 12, 48);
      const soffitDisc = new THREE.CylinderGeometry(4.92, 4.92, 0.28, 32);
      stock.keep(corniceRing, soffitDisc);
      yield;
      const dome = new THREE.SphereGeometry(4.95, compact ? 24 : 64, compact ? 14 : 32, 0, Math.PI * 2, 0, Math.PI * 0.48);
      stock.keep(dome);
      yield;
      const ribGeo = new THREE.TorusGeometry(4.98, 0.16, 10, 32, Math.PI);
      const finial = new THREE.ConeGeometry(0.60, 1.7, 14);
      const altar = new THREE.CylinderGeometry(1.05, 1.35, 1.4, 16);
      const orbGeo = new THREE.SphereGeometry(0.42, 20, 16);
      stock.keep(ribGeo, finial, altar, orbGeo);
yield;

      // Flush-seated carved ribbed mossy stone cupola directly crowning the 4.8m colonnade columns (matches REF 20 stone pavilion — ZERO dark faceted roof frustum!)
      dawnBatch.add('granite', stepA, px, py + 0.42, pz);
      dawnBatch.add('granite', stepB, px, py + 1.22, pz);
      dawnBatch.add('warmStone', entab, px, py + 7.1, pz);
      dawnBatch.add('warmStone', corniceRing, px, py + 7.42, pz, Math.PI / 2);
      dawnBatch.add('warmStone', soffitDisc, px, py + 7.36, pz);
      yield;
      dawnBatch.add('warmStone', dome, px, py + 7.45, pz);
      for (let r = 0; r < 6; r++) {
        yield;
        dawnBatch.add('granite', ribGeo, px, py + 7.45, pz, 0, (r / 6) * Math.PI);
      }
      const lanternDrum = new THREE.CylinderGeometry(0.92, 1.12, 1.05, 16);
      dawnBatch.add('warmStone', lanternDrum, px, py + 12.2, pz);
      lanternDrum.dispose();
      dawnBatch.add('bronze', finial, px, py + 13.4, pz);
      dawnBatch.add('warmStone', altar, px, py + 2.2, pz);
      dawnBatch.add('cyanGlow', orbGeo, px, py + 3.4, pz);
      yield;
      for (let c = 0; c < 8; c++) {
        const a = (c / 8) * Math.PI * 2;
        yield* dawnBatch.masonry.drumSteps(px + Math.cos(a) * 4.8, py + 1.55, pz + Math.sin(a) * 4.8, 0.45, 5.2, '#c9b698');
        dawnBatch.add('warmStone', capGeo, px + Math.cos(a) * 4.8, py + 6.72, pz + Math.sin(a) * 4.8, 0, -a);
      }
      addGlow(dawnGroup, px, py + 3.6, pz, '#5ee4ff', 8.5, 0.48);
      corniceRing.dispose(); soffitDisc.dispose(); ribGeo.dispose();
      // Curved weathered stone stepping flagstones leading from foreground meadow through the REF 20 arch to the pavilion!
      const flagGeo = new THREE.CylinderGeometry(1.15, 1.28, 0.24, 9);
      stock.keep(flagGeo);
      for (let s = 0; s < 9; s++) {
        yield;
        const t = s / 8;
        const fx = THREE.MathUtils.lerp(-60.5, -51.5, t) + Math.sin(t * Math.PI) * -2.2;
        const fz = THREE.MathUtils.lerp(-86.5, -102.5, t);
        const fy = sampleContinentHeight(fx, fz);
        this.paving.push({ x: fx, z: fz, radius: 1.28 * 1.15 });
        dawnBatch.add('warmStone', flagGeo, fx, fy + 0.04, fz, 0, s * 0.7, 0, 1.15, 1.0, 0.85);
      }
      flagGeo.dispose();
      stepA.dispose(); stepB.dispose(); capGeo.dispose(); entab.dispose(); dome.dispose(); finial.dispose(); altar.dispose(); orbGeo.dispose();
    }

    // 5. REF 01 Snowstorm Trail Rustic Wooden Lantern Posts + Dark Craggy Winter Ridge Outcrops along SE Dawn Blizzard Ridge
    {
      const postGeo = new THREE.CylinderGeometry(0.12, 0.18, 3.2, 6);
      const armGeo = new THREE.BoxGeometry(0.95, 0.14, 0.14);
      stock.keep(postGeo, armGeo);
      for (const [lx, lz] of [[-5, 76], [6, 94], [-18, 86]] as const) {
        yield;
        const ly = sampleContinentHeight(lx, lz);
        dawnBatch.add('timber', postGeo, lx, ly + 1.5, lz);
        dawnBatch.add('timber', armGeo, lx + 0.42, ly + 2.95, lz);
        addHangingLantern(dawnBatch, lx + 0.82, ly + 2.51, lz);
      }
      // Sculpted dark mountain granite outcrop boulders & craggy scree along blizzard hillside (breaks up flat snow plane -> authentic REF 01!)
      yield;
      const snowCrag = new THREE.IcosahedronGeometry(1.85, 2);
      stock.keep(snowCrag);
      const scPos = snowCrag.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < scPos.count; i++) {
        if ((i & 127) === 0) yield;
        const vx = scPos.getX(i), vy = scPos.getY(i), vz = scPos.getZ(i);
        const k = 0.82 + 0.24 * Math.sin(vx * 2.8 + vy * 2.1) * Math.cos(vz * 2.5 - vx * 1.3);
        scPos.setXYZ(i, vx * k, vy * k, vz * k);
      }
      yield;
      snowCrag.computeVertexNormals();
      // Low gently snow-blanketed granite ridge ledges well out into midground (ZERO jagged black foreground triangles poking out of white snow!)
      for (const [rx, rz, sx, sy, sz] of [
        [-24, 70, 1.5, 0.42, 1.3], [-6, 72, 1.7, 0.48, 1.4], [-15, 76, 1.3, 0.36, 1.1],
        [-2, 78, 1.9, 0.54, 1.5], [8, 82, 2.1, 0.62, 1.6], [-11, 86, 1.7, 0.52, 1.4],
        [-24, 82, 1.9, 0.56, 1.5], [14, 90, 2.2, 0.66, 1.7], [2, 94, 1.6, 0.46, 1.3],
      ] as const) {
        yield;
        const ry = sampleContinentHeight(rx, rz);
        dawnBatch.add('granite', snowCrag, rx, ry - sy * 0.55, rz, 0.08, rx * 0.8, 0.05, sx, sy, sz);
      }
      snowCrag.dispose();
      postGeo.dispose(); armGeo.dispose();
    }

    yield* dawnBatch.masonry.buildSteps(dawnGroup, pieceMaterial, !compact);
    yield* dawnBatch.flushSteps(dawnGroup, mats, compact ? undefined : HARBOR_SHADOW_CASTERS);
    yield;
    const heraldry = windStone();
    let attached = false;
    try {
      dawnGroup.add(yield* summitHeraldrySteps(heraldry, sampleContinentHeight, compact));
      attached = true;
    } finally {
      if (!attached) heraldry.dispose();
    }

    this.sectors.push({ group: dawnGroup, center: new THREE.Vector3(-82, 12, -20), radius: 180 });

    /* ================= SECTOR II: MIRROR ASTRONOMICAL SPIRE ISLAND (REF 08) & RAIN BRIDGE (REF 02) ================= */
    const mirrorGroup = new THREE.Group();
    mirrorGroup.name = 'landmarks-mirror';
    this.group.add(mirrorGroup);
    const mirrorBatch = new GeometryBatcher(new HarborRanges());

    // 1. Iconic `REF 08` Slender Ivory-Gold Astronomical Spire Citadel solidly rooted into the wooded Mirror Lake Island (238, -94) — refined sculpted silhouette (ZERO awkward mid-shaft brown ring!)
    {
      const { x:sx, z:sz } = OBSERVATORY;
      const sy = WATER_LEVEL - 0.65;
      yield;
      const dais = new THREE.CylinderGeometry(8.8, 12.2, 5.4, 28);
      // The telescope bears on the roof above the open orrery.
      const shaftBottom=LAKE_Y+LAKE_HALL.height;
      const shaftTop=sy+16.2;
      const shaftRise=shaftTop-shaftBottom;
      const shaftRadius=2.3+shaftRise*1.1/12;
      const lowerShaft = new THREE.CylinderGeometry(2.3,shaftRadius,shaftRise,28);
      const midCornice = new THREE.CylinderGeometry(2.75, 2.35, 1.35, 28);
      const upperNeedle = new THREE.CylinderGeometry(1.05, 2.15, 14.5, 28);
      const crownGallery = new THREE.CylinderGeometry(1.75, 1.18, 1.45, 28);
      stock.keep(dais, lowerShaft, midCornice, upperNeedle, crownGallery);
      yield;
      const crownRing = new THREE.TorusGeometry(2.45, 0.22, 12, 48);
      const pendGeo = new THREE.SphereGeometry(0.36, 18, 14);
      stock.keep(crownRing, pendGeo);
yield;

      mirrorBatch.add('warmStone', dais, sx, sy + 2.0, sz);
      mirrorBatch.add('warmStone', lowerShaft, sx, (shaftTop+shaftBottom)/2, sz);
      yield* buildGreatHallSteps(mirrorBatch,LAKE_HALL);
      yield* buildStarBridgeSteps(mirrorBatch);
      this.paving.push({x:sx,z:sz,radius:9.42});
      for (let x=LAKE_SPAN_START;x<LAKE_BANK+5;x+=2.5) this.paving.push({x,z:LAKE_AXIS,radius:2.59});
      for (let z=LAKE_AXIS+2;z<=LAKE_PATH.near+pathLength;z+=2.2) this.paving.push({x:bankTurn(z),z,radius:2.51});
      yield;
      mirrorBatch.add('warmStone', midCornice, sx, sy + 16.5, sz);
      mirrorBatch.add('warmStone', upperNeedle, sx, sy + 24.4, sz);
      mirrorBatch.add('warmStone', crownGallery, sx, sy + 31.8, sz);
      yield* mirrorBatch.masonry.roofSteps(sx, sy + 32.2, sz, 1.48, 7.2, '#a65446');
      mirrorBatch.add('bronze', crownRing, sx, sy + 32.0, sz, Math.PI / 2);

      // Two radial galleries follow the actual taper of the telescope tower.
      // The brass frame projects past the glass, with deep stone jambs either side.
      const rail = new THREE.BoxGeometry();
      stock.keep(rail);
      const gallery = function* (base: number, radius: number, taper: number, height: number, count: number) {
        const slope = -Math.atan(taper);
        const width = radius*.32;
        for (let i=0; i<count; i++) {
          yield;
          const a = i * Math.PI*2/count;
          const sin = Math.sin(a), cos = Math.cos(a);
          const part = (slot: MatSlot, side: number, up: number, offset: number,
            w: number, h: number, d: number) => {
            const r = radius - up*taper + offset;
            mirrorBatch.add(slot, rail, sx+r*sin+side*cos, sy+base+up, sz+r*cos-side*sin,
              slope, a, 0, w,h,d);
          };
          part('bronze',0,0,.018,width+.15,height+.30,.21);
          part('warmGlow',0,0,.13,width,height,.06);
          part('bronze',0,0,.17,.075,height,.09);
          part('bronze',0,height*.20,.17,width,.09,.09);
          for (const side of [-1,1]) {
            part('warmStone',side*(width*.5+.17),0,.085,.22,height+.50,.39);
            part('warmStone',0,side*(height*.5+.24),.09,width+.71,.23,.60);
          }
        }
      };
      yield* gallery(14.06, 2.3+2.14*1.1/12, 1.1/12, 2.56, 8);
      yield* gallery(23.0, 2.15-5.85*1.1/14.5, 1.1/14.5, 3.1, 6);
      yield;
      const coping = new THREE.CylinderGeometry(9.25,9.52,.44,28);
      mirrorBatch.add('warmStone', coping, sx, LAKE_Y-.235, sz);
      for (let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        mirrorBatch.add('bronze',rail,sx+Math.sin(a)*2.07,sy+32,sz+Math.cos(a)*2.07,
          0,a,0,.105,.13,1.74);
      }
      rail.dispose();
      coping.dispose();

      for (let c = 0; c < 4; c++) {
        const a = (c / 4) * Math.PI * 2;
        mirrorBatch.add('cyanGlow', pendGeo, sx + Math.cos(a) * 2.85, sy + 31.4, sz + Math.sin(a) * 2.85);
      }

      // Delicate rotating golden celestial astrolabe ring crowning the top spire gallery cleanly!
      yield;
      const orbit = new THREE.TorusGeometry(3.45, 0.24, 14, 56);
      markJoinery(orbit, 27);
      const astroRing = new THREE.Mesh(orbit, mats.bronze);
      astroRing.rotation.x = Math.PI / 2;
      astroRing.position.set(sx, sy + 32.0, sz);
      mirrorGroup.add(astroRing);
      this.astroRingRef = astroRing;
      addGlow(mirrorGroup, sx, sy + 32.0, sz, '#62eeff', 11.0, 0.32);

      for(const [i,[dx,dz,r,h]] of LAKE_TOWERS.entries()){
        yield* addBatchedTower(mirrorBatch,sx+dx,sz+dz,r,h,i%2?'roofSlate':'roofRed',i!==4,WATER_LEVEL+.1);
      }

      // Sculpted angular fractured alpine granite boulders ringing the Spire Island waterline (ZERO smooth avocado/lily-pad blobs!)
      yield;
      const shoreRock = new THREE.IcosahedronGeometry(1.75, 2);
      stock.keep(shoreRock);
      const srp = shoreRock.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < srp.count; vi++) {
        if ((vi & 127) === 0) yield;
        const vx = srp.getX(vi), vy = srp.getY(vi), vz = srp.getZ(vi);
        const facet = 0.78 + 0.28 * Math.abs(Math.cos(vx * 2.2 + vz * 1.8) * Math.sin(vy * 2.6 - vx * 1.4));
        srp.setXYZ(vi, vx * facet, vy * facet, vz * facet);
      }
      yield;
      shoreRock.computeVertexNormals();
      for (const p of LAKE_ROCKS) {
        yield;
        const island = p.z < -70;
        mirrorBatch.add('granite',shoreRock,p.x,p.y,p.z,island ? .12 : .1,p.yaw,island ? .08 : .06,p.sx,p.sy,p.sz);
      }
      shoreRock.dispose();
      dais.dispose(); lowerShaft.dispose(); midCornice.dispose(); upperNeedle.dispose(); crownGallery.dispose(); crownRing.dispose(); pendGeo.dispose();
    }

    // Rain bridge at Mirror Forest Creek. Keep the arch out of the riverbed mesh.
    {
      const oak = new GeometryBatcher();
      const block = new THREE.BoxGeometry();
      const peg = new THREE.CylinderGeometry(0.069, 0.069, 0.070, 8);
      stock.keep(block, peg);
      const west = BRIDGE_X - HALF_SPAN;
      const beam = (x1: number, y1: number, x2: number, y2: number, z: number,
        depth: number, width: number, joint = 0.018) => {
        const dx = x2 - x1, dy = y2 - y1;
        oak.add('mossyTimber', block, (x1 + x2) / 2, (y1 + y2) / 2, z,
          0, 0, Math.atan2(dy, dx), Math.hypot(dx, dy) + joint, depth, width);
      };

      // The approach wall carries the first joist, with a wider footing and
      // overlapping caps. The walking surface meets the stone at both ends.
      for (const side of [-1, 1]) {
        const x = BRIDGE_X + side * (HALF_SPAN + ABUTMENT / 2);
        this.paving.push({ x, z: BRIDGE_Z, radius: 2.8 });
        const masonry = mirrorBatch.masonry;
        masonry.box(x, LANDING_Y - 3.86, BRIDGE_Z, ABUTMENT + 0.46, 3.2, 5.1, 0, '#756c65');
        for (const sign of [-1, 1]) {
          yield* masonry.wallSteps(x, LANDING_Y - 2.32, BRIDGE_Z + sign*2.0,
            ABUTMENT - 0.12, 2, 0.65, 0, '#a19485');
        }
        yield* masonry.wallSteps(x - side*(ABUTMENT/2 - 0.31), LANDING_Y - 2.32, BRIDGE_Z,
          3.35, 2, 0.5, Math.PI/2, '#958b83');
        for (let j = -2; j <= 2; j++) {
          masonry.box(x, LANDING_Y - 0.16, BRIDGE_Z + j,
            ABUTMENT, 0.32, 1, 0, '#c6b9a3');
        }
        for (const sign of [-1, 1]) {
          const z = BRIDGE_Z + sign * RAIL_OFFSET;
          const foot = BRIDGE_X + side * (HALF_SPAN - 0.08);
          const elbow = BRIDGE_X + side * HALF_SPAN / 2;
          const top = bridgeJointY(BOARDS / 4);
          masonry.box(foot, LANDING_Y - 1.35, z, 0.64, 1.60, 0.86, 0, '#948c7d');
          // A stepped cutwater ties the pier into the end grain of the arch.
          // Keep its coping below the boards and outside the rail clearances.
          const shoulder = BRIDGE_Z + sign * 2.13;
          const corner = foot + side * .37;
          masonry.box(corner, LANDING_Y-2.14, shoulder, 1.54, .66, 1.25, 0, '#645f59');
          masonry.box(corner, LANDING_Y-1.55, shoulder, 1.29, .53, 1.13, 0, '#797465');
          masonry.box(corner, LANDING_Y-1.05, shoulder, 1.07, .48, .97, 0, '#928872');
          masonry.box(corner, LANDING_Y-.59, shoulder, .96, .45, .84, 0, '#a39479');
          masonry.box(corner, LANDING_Y-.34, shoulder, 1.18, .16, 1.02, 0, '#c8b088');
          beam(foot, LANDING_Y - 1.14, elbow, top - 0.61, z, 0.30, 0.29);
          // Short knee and through-pin carry the first crossbeam into the strut.
          const kneeX = THREE.MathUtils.lerp(foot,elbow,.40);
          const kneeY = THREE.MathUtils.lerp(LANDING_Y-1.14,top-.61,.40);
          beam(kneeX,kneeY,kneeX,bridgeJointY(4)-.34,z,.21,.30);
          mirrorBatch.add('bronze',peg,kneeX,kneeY,z+sign*.162,Math.PI/2);
          mirrorBatch.add('bronze', peg, elbow, top - 0.56, z + sign * 0.18, Math.PI / 2);
        }
      }

      // Sawn planks meet on the arch profile. Place the top face on the chord
      // by offsetting along its normal, leaving a narrow gap at each joint.
      const depth = 0.195;
      const stud = new THREE.CylinderGeometry(0.032,0.046,0.018,8);
      stock.keep(stud);
      for (let i = 0; i < BOARDS; i++) {
        yield;
        const x = west + (i + 0.5) * BOARD_PITCH;
        const y1 = bridgeJointY(i), y2 = bridgeJointY(i+1);
        const angle = Math.atan2(y2-y1, BOARD_PITCH);
        oak.add('mossyTimber', block, x + Math.sin(angle)*depth/2,
          (y1+y2)/2 - Math.cos(angle)*depth/2, BRIDGE_Z, 0, 0, angle,
          Math.hypot(BOARD_PITCH,y2-y1) - 0.009, depth, 3.90 + 0.035*Math.sin(i*3.6));
        // Slightly proud bronze heads over the three longitudinal bearers.
        for (const side of [-1,0,1]) {
          const along = side === 0 ? -0.078 : 0.078;
          mirrorBatch.add('bronze', stud, x + along*Math.cos(angle), (y1+y2)/2 + along*Math.sin(angle),
            BRIDGE_Z + side*(RAIL_OFFSET-.10), 0,0,angle);
        }
        if (i % 4 === 0) {
          oak.add('mossyTimber', block, x, (y1+y2)/2 - 0.31, BRIDGE_Z,
            0, 0, angle, 0.21, 0.24, 4.13);
        }
      }

      // Square sections keep the grain and top highlight on the same face as
      // the rail rises. A central bearer supports the middle of each board.
      for (const side of [-1, 0, 1]) {
        const z = BRIDGE_Z + side * RAIL_OFFSET;
        for (let i = 0; i < BOARDS; i += 2) {
          yield;
          const a = west + i * BOARD_PITCH, b = a + 2 * BOARD_PITCH;
          const h1 = bridgeJointY(i), h2 = bridgeJointY(i+2);
          beam(a,h1-0.45,b,h2-0.45,z,0.52,0.35);
          if (!side) continue;
          beam(a,h1+1.16,b,h2+1.16,z,0.15,0.22);
          beam(a,h1+0.48,b,h2+0.48,z,0.115,0.14);
        }
        if (!side) continue;
        for (let i = 0; i <= BOARDS; i += 4) {
          yield;
          const x = west + i*BOARD_PITCH, y = bridgeJointY(i);
          const size = i === 0 || i === BOARDS ? 0.29 : 0.21;
          oak.add('mossyTimber', block, x, y+0.56, z, 0,0,0, size,1.50,size);
          oak.add('mossyTimber', block, x, y+1.35, z, 0,0,0, size+0.08,0.095,size+0.08);
          mirrorBatch.add('bronze', block, x, y+0.13, z, 0,0,0, size+0.025,0.09,size+0.025);
          mirrorBatch.add('bronze', peg, x, y+1.16, z+side*0.12, Math.PI/2);
        }
      }

      // A mortised lamp standard sits on the west capstone, clear of the path.
      oak.add('mossyTimber', block, LAMP_X, LANDING_Y+1.57, LAMP_Z, 0,0,0, 0.235,3.14,0.235);
      oak.add('mossyTimber', block, LAMP_X+0.51, LANDING_Y+2.90, LAMP_Z, 0,0,0, 1.62,0.155,0.19);
      beam(LAMP_X,LANDING_Y+2.15,LAMP_X+0.69,LANDING_Y+2.9,LAMP_Z,0.13,0.14);
      mirrorBatch.add('bronze', block, LAMP_X, LANDING_Y+0.15, LAMP_Z, 0,0,0, 0.31,0.30,0.31);
      yield;
      addHangingLantern(mirrorBatch, LAMP_X+1.11, LANDING_Y+2.38, LAMP_Z);

      stud.dispose();
      yield* oak.flushSteps(mirrorGroup, mats, new Set(['mossyTimber']));
      block.dispose();
      peg.dispose();

      // Leave the two approaches open. Extend the skerries below the stream bed.
      for (const [rx, rz, sc] of [
        [157, 84, 1.15], [158, 90, 0.95], [176, 83, 1.25], [174, 89, 1.05], [177, 73, 1.10], [155, 73, 1.08],
        [159, 93, 0.72], [151, 95, 0.86], [173, 93, 0.78], [177, 96, 0.92], [182, 88.8, 0.87], [149, 87, 0.96],
        [161, 86, 0.62], [171, 87, 0.68], [157, 81.6, 0.92], [178, 81.7, 0.98], [159, 71, 0.85], [173, 70, 0.88],
      ] as const) {
        const radius = 1.38 * sc;
        const ground = sampleContinentHeight(rx, rz);
        const rise = Math.max(0, WATER_LEVEL - ground);
        yield;
        const stone = yield* createBoulderSteps(radius, rx * 349 + rz * 17);
        mirrorBatch.add('granite', stone, rx, ground+rise*0.43, rz, 0, rx*0.7, 0, 1, 1+rise/radius, 1);
        stone.dispose();
      }
    }

    // The open room and stairs share the village joinery batch. Keep the
    // roof and its foundations in the lake masonry with the same local axes.
    {
      const {x,z,floor,at,yaw}=LAKE_HOME;
      yield;
      const base = new THREE.BoxGeometry(9.6, 5.4, 7.2);
      const piling = new THREE.CylinderGeometry(.28,.34,6.8,8);
      mirrorBatch.add('gothicStone',base,x,floor-2.82,z,0,yaw);
      for(const u of [-4.2,4.2])for(const v of [-3,3]){
        const [px,pz]=at(u,v);
        mirrorBatch.add('timber',piling,px,floor-3.43,pz);
      }
      base.dispose();piling.dispose();
      yield* lakehouseRoof(mirrorBatch.masonry,compact);
    }

    yield* mirrorBatch.masonry.buildSteps(mirrorGroup, pieceMaterial, !compact);
    yield* mirrorBatch.flushSteps(mirrorGroup, mats);




    this.sectors.push({ group: mirrorGroup, center: new THREE.Vector3(212, 22, -16), radius: 195 });

    /* ================= SECTOR III: TIDE GOTHIC CATHEDRAL FORTRESS & VOLCANIC STORM PEAKS (REF 07 / 12 / 19 / 21) ================= */
    const tideGroup = new THREE.Group();
    tideGroup.name = 'landmarks-tide';
    this.group.add(tideGroup);
    const tideBatch = new GeometryBatcher(new HarborRanges());

    // 1. Monumental Gothic Curtain Walls with Buttresses & Sculpted Stone Battlements crowning Northern Tide Acropolis (x = 415..520, z = -126..-84)
    yield* buildStormCourtSteps(tideBatch);
    for (const x of [450,462,474,486]) for (const z of [-97,-110]) {
      this.paving.push({x,z,radius:9.65});
    }
    yield;
    const buttressGeo = new THREE.BoxGeometry(1.6, 11.2, 4.4);
    stock.keep(buttressGeo);
    for (const [wx, wz, wLen, wH, rotY, thickness] of STORM_WALLS) {
      const wy = sampleContinentHeight(wx, wz) - 2.4;
      // Split long curtain walls into masonry bays so stone ashlar UV never stretches into horizontal wood-plank bands!
      // An odd number of bays leaves the centre of the rose window clear.
      const bays = Math.max(3, Math.round(wLen / 9.5)) | 1;

      yield* tideBatch.masonry.wallSteps(wx, wy, wz, wLen, wH, thickness, rotY, '#807e89');
      for (let b = 1; b < bays; b++) {
        yield;
        const px = (b / bays - 0.5) * wLen;
        tideBatch.add('gothicStone', buttressGeo, wx + Math.cos(rotY) * px, wy + wH * 0.48, wz - Math.sin(rotY) * px, 0, rotY);
      }
      const merlons = Math.floor(wLen / 3.6);
      for (let m = 0; m < merlons; m++) {
        const localX = ((m + 0.5) / merlons - 0.5) * wLen;
        const mx = wx + Math.cos(rotY) * localX;
        const mz = wz - Math.sin(rotY) * localX;
        yield* tideBatch.masonry.wallSteps(mx, wy + wH, mz, 1.95, 1.30, 3.4, rotY, '#89818b');
        tideBatch.masonry.box(mx, wy + wH + 1.46, mz, 2.15, 0.32, 3.65, rotY, '#aba0a0');
      }
    }
    buttressGeo.dispose();

    for (const [i,[x,z,r,h]] of STORM_TOWERS.entries()) {
      yield* addBatchedTower(tideBatch,x,z,r,h,i%2?'roofRed':'roofSlate',true);
    }

    // 2. Sculpted Multi-Tier Jagged Volcanic Basalt Crag Escarpments framing the Lightning Storm Vista (REF 07 / REF 19 — rugged lower-slung rocky crags leaving blazing violet-amber storm sky open above!)
    const peakSpecs: [number, number, number, number][] = [
      [416, -124, 24, 34],
      [448, -148, 28, 42],
      [488, -142, 26, 38],
      [522, -126, 24, 34],
      [468, -166, 32, 46],
    ];
    const ridge = yield* createMountainRidgeSteps(peakSpecs, sampleContinentHeight, compact, gradeStormCourt);
    tideGroup.add(ridge);
    // World-space vertices and the grid's actual diagonal are shared with
    // rendering. Pass clipping can reorder indices without changing either.
    this.ridgeHeight=terrainSampler(ridge.geometry,()=>-Infinity);
    yield* clipRidge(ridge);
    // Flanking angular dark volcanic basalt crags strictly OUTSIDE the hero foreground camera corridor (472, -42) (ZERO clutter blocking hero's legs!)
    for (const [bx, bz, sc, sy] of [
      [444, -62, 2.2, 1.05], [496, -60, 2.3, 1.10], [448, -74, 2.0, 0.96], [492, -74, 2.1, 1.00],
      [451, -82, 2.2, 1.15], [486, -82, 2.3, 1.22], [456, -88, 1.8, 0.85], [482, -88, 1.9, 0.90],
    ] as const) {
      const fall = bx * 0.67 + bz;
      for (const [along, across, size] of [[0, 0, 1.6], [1.35, 0.28, 0.86], [-1.08, 0.72, 0.68], [0.72, 1.15, 0.44]]) {
        const cx = bx + sc * (along * Math.cos(fall) - across * Math.sin(fall));
        const cz = bz + sc * (along * Math.sin(fall) + across * Math.cos(fall));
        const radius = size * sc;
        yield;
        const stone = yield* createBoulderSteps(radius, Math.round((cx + 1000 * cz) * 37));
        tideBatch.add('volcanic', stone, cx, sampleContinentHeight(cx, cz) + radius * 0.05, cz,
          0, fall + size, sy * 0.06);
        stone.dispose();
      }
    }
    yield* tideBatch.masonry.buildSteps(tideGroup, pieceMaterial, !compact);
    yield* tideBatch.flushSteps(tideGroup, mats);
    tideGroup.add(yield* tempestHeraldrySteps(heraldry, sampleContinentHeight, compact));

    this.sectors.push({ group: tideGroup, center: new THREE.Vector3(468, 30, -102), radius: 155 });
  }

  *prepareHarbor(camera: THREE.Camera) {
    const harbor=this.sectors[0]?.group;
    if(harbor)yield* prepareHarborViews(harbor,camera,WATER_LEVEL);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  setWeatherGlow(boost: number): void {
    this.lanternBoost = 0.26 + boost * 0.68;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false, feet?: THREE.Vector3, camera?: THREE.Vector3): void {
    // Distance-driven hinges have no delayed state. A restored save, fast
    // mount or reduced-motion approach can never catch the door half shut.
    if (feet) {
      // Also clear the camera boom while looking back through the doorway.
      const x=feet.x+136.11,z=feet.z-10;
      const dx=camera ? camera.x-feet.x : 0,dz=camera ? camera.z-feet.z : 0;
      const t=THREE.MathUtils.clamp(-(dx*x+dz*z)/Math.max(.001,dx*dx+dz*dz),0,1);
      const dist = Math.hypot(x+t*dx,z+t*dz);
      const open = this.reduceMotion ? Number(dist<10) : 1-THREE.MathUtils.smoothstep(dist,6.1,13);
      this.gateLeaves[0].rotation.y = -open * Math.PI / 2;
      this.gateLeaves[1].rotation.y = open * Math.PI / 2;
    }
    if (!this.reduceMotion) this.clock += dt;
    this.flock.material.uniforms.uFlightTime.value = this.clock;
    const range = softwareRendering ? 175 : 560;
    for (const s of this.sectors) {
      s.group.visible = !scheduler || scheduler.isSphereVisible(s.center.x, s.center.y, s.center.z, s.radius, range);
      if (s.bridgeLight) s.bridgeLight.intensity = s.group.visible ? BRIDGE_LIGHT_INTENSITY : 0;
    }
    if (!this.reduceMotion) {
      for (const g of this.galleons) {
        g.group.position.y = g.baseY + Math.sin(this.clock * 1.05 + g.phase) * 0.22;
        g.group.rotation.z = Math.sin(this.clock * 0.80 + g.phase) * 0.028;
      }
      if (this.astroRingRef) {
        this.astroRingRef.rotation.z += dt * 0.32;
      }
    }
    if (!softwareRendering) {
      for (let i = 0; i < this.glowSprites.length; i++) {
        const item = this.glowSprites[i];
        const pulse = 0.90 + 0.10 * Math.sin(this.clock * 3.1 + i * 1.3);
        (item.sprite.material as THREE.SpriteMaterial).opacity = Math.min(0.95, item.baseOpacity * (0.65 + this.lanternBoost * 0.72) * pulse);
        const sc = item.baseScale * (0.86 + this.lanternBoost * 0.30);
        item.sprite.scale.set(sc, sc, 1);
      }
    }
  }

  dispose(): void {
    this.ridgeHeight=undefined;
    for (const sector of this.sectors) sector.bridgeLight?.dispose();
    this.sectors.length = 0;
    const materials = new Set(this.ownedMaterials);
    this.group.traverse(node => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        if (node instanceof THREE.InstancedMesh) node.dispose();
        if (Array.isArray(node.material)) {
          for (const material of node.material) materials.add(material);
        } else materials.add(node.material);
      } else if (node instanceof THREE.Sprite) {
        // Sprite geometry and the glow atlas belong to the renderer.
        materials.add(node.material);
      }
    });
    for (const material of materials) if (!material.userData.shared) material.dispose();
    this.ownedMaterials.length = 0;
    this.galleons.length = this.gateLeaves.length = this.glowSprites.length = 0;
    this.astroRingRef = null;
    this.group.clear();
    this.group.removeFromParent();
  }
}
