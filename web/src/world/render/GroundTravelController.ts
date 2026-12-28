import { DEFAULT_KEYS, type WorldKeys } from '../ui/worldPreferenceStore';
import { sampleSkyCurrent, SKY_PASSAGES, type SkyCurrent } from './skyPassages';
import { FlightDynamics, FollowLens, type FlightPose, type SkyRingPass, type TravelSurface } from './flightDynamics';
import { onHarborDeck } from './terrainSampler';
import fight from '../combat/adventureCombat.json' with { type: 'json' };
import * as THREE from 'three';
import type { ShipTelemetry } from '@/world/nodes/PlayerShip';
import { windDeck, windFlightFloor, blockedInWindCity } from '@/world/graph/windReach';
import { CRUISE } from '@/world/graph/worldContent';
import { sampleContinentHeight, WATER_LEVEL } from '@/world/render/macroTerrain';
import { gorgePoolSurface } from '@/world/graph/riverGorges';
import type { HeightAt } from './renderedGround';

import { bridgeFloor, hitsBridgeRail } from './rainBridge';
import { heroFooting, hitsHeroStructure } from './heroSites';
import { settlementAt } from '../graph/outerRanges';
import { hitsMarket, marketFloor, marketRoof } from './marketLayout';
import { blocksWalkingCitizen } from './citizens';
import { hitsHighCastle, highCastleFloor, highCastleRoof } from './highCastleLayout';
import { hitsLodge, lodgeApproach, lodgeFloor, nearLodge, underLodge, type LodgeSite } from './lodgeSites';
import { hitsStronghold, insideHall, nearStronghold, strongholdFloor, strongholdRoof } from './strongholdSites';
import { hitsLakeStructure } from './mirrorBasin';

/** Outdoor flight time on a full stamina bar, before descending on the current vertical. */
export function glideSeconds(range: number) {
  return 36 + (THREE.MathUtils.clamp(range, 24, 46) - 24) * .6;
}

const STAMINA_REFILL_SECONDS = 4;

export interface GroundTelemetry extends ShipTelemetry {
  /** Zero off the dodge, otherwise normalized time through the dash. */
  dodgeProgress?: number;
  /** Live pose and contacts are omitted by arena and portrait controllers. */
  flightPose?: Readonly<FlightPose>;
  surface?: TravelSurface;
  walked?: number;
  travelEpoch?: number;
  mounted?: boolean;
}

interface GroundTravelOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  reduceMotion: boolean;
  visibleGround: HeightAt;
  rockSurface?: HeightAt;
  portalFloor?: (x: number, z: number, ground: number) => number;
  groveTop?: (x:number,z:number,margin:number) => number;
  trunkLimit?: (eye: THREE.Vector3, boom: THREE.Vector3) => number;
}

interface Exclusion {
  x: number;
  z: number;
  radius: number;
  /** Local half-width and full depth. Shared by the walker, guide and camera. */
  lodge?: { half: number; depth: number; floor: number };
  /** Rectangular plinth dimensions. Radius still guides path detours. */
  footing?: { halfX:number; halfZ:number };
  top?:number;
  gate?:{visible:boolean};
  /** Upper taper of an island plinth. Its foot still blocks the walker. */
  coping?: { y: number; radius: number };
}

type WalkPoint = { x: number; z: number };

export interface SanctuaryTravelConfig {
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly heightAt: (x: number, z: number) => number;
  /** Camera-only obstacles leave character movement and save positions intact. */
  readonly blocksCamera?: (eye: THREE.Vector3) => boolean;
  /** Clear space behind the arrival medallion, for the camera alone. */
  readonly entryLensZ?: number;
  readonly isWalkable?: (x: number, z: number) => boolean;
  readonly exclusions: readonly Exclusion[];
  /** Low-gravity dreamspace scale (< 1 gives floaty strides, lofty dodges & dreamy flight arcs). */
  readonly gravityScale?: number;
  readonly ceilingY?: number;
}

interface Guide {
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromRotation: THREE.Quaternion;
  toRotation: THREE.Quaternion;
  elapsed: number;
  duration: number;
}

interface CompanionFlight {
  glide?: {
    current?: SkyCurrent;
    altitude: number; landing: boolean; surface?: number; approach?: number;
    corridor?: { x: number; z: number; yaw: number; height: number; lift: number };
  };
  from: THREE.Vector3;
  to: THREE.Vector3;
  lift: number;
  duration: number;
  elapsed: number;
}

const WALK_SPEED = 5.4;
const RUN_SPEED = 10.2;
const DODGE_SPEED = 18;
const DODGE_DURATION = fight.dodge.duration;
const MAX_FLIGHT_LIFT = 14;
const MAX_LANDING_GRADE = 1.1;
const CRUISE_SPEED = 19.8;
const FAST_CRUISE_SPEED = 24.8;
const FLIGHT_LOOKAHEAD = 46;
// Steps, stair thresholds and traction are calibrated at 60 Hz. Faster
// flight uses half steps so even a boosted dive advances under 34 cm.
const WALK_STEP = 1 / 60;
const FLIGHT_STEP = 1 / 120;
// Guide around the outer corners. Keep the flat door front accessible
// on foot instead of pushing the player out to this entire circle.
function guideRadius(obstacle: Exclusion): number {
  const house = obstacle.lodge;
  return house ? Math.hypot(house.half, house.depth / 2) + 0.22 : obstacle.radius;
}

// The road between the forge and the next station is narrower than the
// circumscribed circle. Sweep the segment in the building frame instead.
// Separating axes are the two walls and the normal to the walking segment.
function crossesHouse(site:LodgeSite,x:number,z:number,dx:number,dz:number,clearance:number) {
  const {c,s,half,d}=site;
  const u=(dx*c-dz*s)*.5,v=(dz*c+dx*s)*.5;
  const hw=half+.27+clearance, hd=d+.28+clearance;
  const a=(site.x-x)*c-(site.z-z)*s-u;
  const b=(site.z-z)*c+(site.x-x)*s-v;
  return Math.abs(a)<=hw+Math.abs(u) && Math.abs(b)<=hd+Math.abs(v)
    && Math.abs(a*v-b*u)<=hw*Math.abs(v)+hd*Math.abs(u);
}

const BODY_RADIUS = 0.45;
const MIN_LAND_HEIGHT = WATER_LEVEL + 0.04;
const FLOAT_DEPTH = 1.31;

// Feet sink to shoulder depth in every outdoor body of water.
const EYE_HEIGHT = 1.58;
const LOOK_AHEAD = 1.25;
const LOOK_LIFT = 0.20;
const MIN_CAMERA_DISTANCE = 2.8;
const MAX_CAMERA_DISTANCE = 11;
const COLLISION_CAMERA_DISTANCE = 4.6;
const CAMERA_SHOULDER = 0.74;
const MIN_TILT = -0.34;
const MAX_TILT = 0.88;
const ARROW_KEYS = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const HALF_TURN = Math.PI;
const FULL_TURN = Math.PI * 2;

function waterSurfaceAt(x: number, z: number): number {
  return Math.max(WATER_LEVEL, gorgePoolSurface(x, z) ?? WATER_LEVEL);
}

function turnDelta(from: number, to: number): number {
  return THREE.MathUtils.euclideanModulo(to - from + HALF_TURN, FULL_TURN) - HALF_TURN;
}

/** Ground movement and an independent camera, with fixed observation views for exhibits. */
export class GroundTravelController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLElement;
  private readonly visibleGround: HeightAt;
  private readonly beneathDeck: HeightAt;
  private verticalSpeed: number | null = null;
  private elevated = false;
  private saveOnBank = false;
  get jumping() { return this.verticalSpeed !== null; }
  private readonly outdoorFooting: HeightAt;
  private reducedMotion: boolean;
  private enabled = true;
  private inputLocked = false;
  private following = true;
  private guide: Guide | null = null;
  private energy = 1;
  get stamina() { return this.energy; }
  get gliding() { return !!this.companionFlight?.glide; }
  get landing() { return this.companionFlight?.glide?.landing === true; }
  get skyRingPass(): SkyRingPass | null {
    return this.gliding && !this.landing ? this.ringPass : null;
  }
  /** A physics tick may start a landing after the last ring in the same
   * display frame. Hold that hit until the challenge has observed it once. */
  consumeSkyRingPass(): SkyRingPass | null {
    if (!this.ringPass || this.consumedPass === this.ringPass.serial) return null;
    this.consumedPass = this.ringPass.serial;
    return this.ringPass;
  }
  private consumedPass = 0;
  private ringPass: SkyRingPass | null = null;
  private passSerial = 0;
  private readonly flightMotion = new FlightDynamics();
  private readonly lens = new FollowLens();
  private readonly previousFeet = new THREE.Vector3();
  private readonly previousLens = new THREE.Vector3();
  private accumulator = 0;
  private interval = WALK_STEP;
  private interpolating = false;
  private companionFlight: CompanionFlight | null = null;
  private exclusions: readonly Exclusion[] = [];
  private readonly rockFootprints = new Set<Exclusion>();
  private sanctuaryConfig: SanctuaryTravelConfig | null = null;
  private sanctuaryExclusions: readonly Exclusion[] = [];
  private floatPhase = 0;
  private readonly history: { position: THREE.Vector3; yaw: number }[] = [];

  private readonly feet = new THREE.Vector3();
  private readonly entryBank = new THREE.Vector3();
  private facingYaw = 0;
  private orbitYaw = 0;
  private mounted = false;
  private lookSensitivity = 1;
  private touchTurn = false;
  private bindings: WorldKeys = DEFAULT_KEYS;
  // Frame the lower cumulus above the ridge without changing the field of view.
  private tilt = .14;
  private zoom = 10.1;
  private phoneView = false;
  private ridingOffset = 0;
  private arrivalView: {
    zoom:number; tilt:number; appliedTilt:number; appliedZoom:number; x:number; z:number;
    departure?: { progress:number; initialTilt:number };
  } | null = null;
  private pinch: { id:number; x:number; y:number; span:number; zoom:number } | null = null;
  private touchPointer = false;
  private speedMultiplier = 1;
  assistedStride = false;
  private readonly velocity = new THREE.Vector3();
  private readonly desiredVelocity = new THREE.Vector3();
  private readonly dodgeDirection = new THREE.Vector3();
  private dodgeTime = 0;
  private dodgeCooldown = 0;
  private readonly touchMove = new THREE.Vector2();
  private touchSprint = false;
  private readonly keys = new Set<string>();
  private pointer: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragging = false;
  private readonly pivot = new THREE.Vector3();
  private readonly followPivot = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly lookGoal = new THREE.Vector3();
  private readonly cameraOffset = new THREE.Vector3();
  private readonly cameraGoal = new THREE.Vector3();
  private readonly guideDirection = new THREE.Vector3();
  private returnYaw: number | null = null;
  private walkingDetour: { obstacle: Exclusion; target: string; side: number } | null = null;
  private shoreDetour: { target: string; from: WalkPoint; waypoint: WalkPoint | null } | null = null;

  readonly telemetry: GroundTelemetry = {
    flightPose: this.flightMotion.pose,
    surface: 'grass',
    walked: 0,
    travelEpoch: 0,
    speed: 0,
    boosting: false,
    flying: false,
    strafe: 0,
    climb: 0,
    yawRate: 0,
    dodgeProgress: 0,
  };

  private readonly rockSurface?: HeightAt;
  private readonly groveTop: GroundTravelOptions['groveTop'];
  private readonly trunkLimit: GroundTravelOptions['trunkLimit'];

  constructor({ camera, domElement, reduceMotion, visibleGround, portalFloor, trunkLimit, groveTop, rockSurface }: GroundTravelOptions) {
    this.rockSurface = rockSurface;
    this.groveTop = groveTop;
    this.trunkLimit = trunkLimit;
    this.camera = camera;
    this.dom = domElement;
    const supported = (terrain: HeightAt): HeightAt => (x, z) => {
      const h = windDeck(x,z) ?? highCastleFloor(x,z) ?? marketFloor(x,z) ?? strongholdFloor(x, z) ?? lodgeFloor(x, z) ?? bridgeFloor(x, z) ?? heroFooting(x, z, sampleContinentHeight) ?? terrain(x, z);
      return portalFloor ? portalFloor(x, z, h) : h;
    };
    this.outdoorFooting = supported(sampleContinentHeight);
    this.beneathDeck = rockSurface
      ? (x, z) => Math.max(visibleGround(x, z), rockSurface(x, z))
      : visibleGround;
    this.visibleGround = supported(this.beneathDeck);
    this.reducedMotion = reduceMotion;
    const [x, , z] = CRUISE.spawn;
    this.placeAt(x, z);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.dom.addEventListener('pointerdown', this.onPointerDown);
    this.dom.addEventListener('pointermove', this.onPointerMove);
    this.dom.addEventListener('pointerup', this.onPointerEnd);
    this.dom.addEventListener('pointercancel', this.onPointerEnd);
    this.dom.addEventListener('lostpointercapture', this.onPointerEnd);
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
  }

  /** Yaw convention is zero toward −Z, matching the camera and existing radar. */
  get playerYaw(): number {
    return this.facingYaw;
  }

  get headingYaw(): number {
    if (this.following) return this.orbitYaw;
    this.camera.getWorldDirection(this.guideDirection);
    return Math.atan2(-this.guideDirection.x, -this.guideDirection.z);
  }

  get flying(): boolean {
    return this.guide !== null;
  }

  get guideProgress(): number {
    return this.guide ? Math.min(1, this.guide.elapsed / this.guide.duration) : 1;
  }

  get companionFlying(): boolean {
    return this.companionFlight !== null;
  }

  get inSanctuary(): boolean {
    return this.sanctuaryConfig !== null;
  }

  enterSanctuaryMode(config: SanctuaryTravelConfig, spawnX: number, spawnZ: number, spawnYaw = 0): void {
    this.cancelCompanionFlight();
    this.sanctuaryConfig = config;
    this.sanctuaryExclusions = config.exclusions;
    this.floatPhase = 0;
    this.clearInput();
    this.putFeetOnLand(spawnX, spawnZ);
    this.resetFollowPose(spawnYaw);
  }

  updateSanctuaryExclusions(exclusions: readonly Exclusion[]): void {
    if (!this.sanctuaryConfig) return;
    this.sanctuaryExclusions = exclusions;
  }

  exitSanctuaryMode(returnX: number, returnZ: number, returnYaw = 0): void {
    this.cancelCompanionFlight();
    this.sanctuaryConfig = null;
    this.sanctuaryExclusions = [];
    this.floatPhase = 0;
    this.clearInput();
    this.putFeetOnLand(returnX, returnZ);
    this.resetFollowPose(returnYaw);
  }

  private activeExclusions(): readonly Exclusion[] {
    return this.sanctuaryConfig ? this.sanctuaryExclusions : this.exclusions;
  }

  private readonly exclusionGrid = new Map<number, Exclusion[]>();

  sampleVisualGround(x: number, z: number): number {
    return this.sanctuaryConfig ? this.sanctuaryConfig.heightAt(x, z) : this.visibleGround(x, z);
  }

  /** Roam only while the world can accept movement. Tight spaces, scripted
   * crossings, swimming, and flying keep the established escort formation. */
  get canExploreWithPet() {
    return this.enabled && !this.inputLocked && !this.reducedMotion && this.following
      && !this.guide && !this.companionFlying && !this.jumping && !this.mounted && !this.inWater && !this.sanctuaryConfig
      && !nearLodge(this.feet.x,this.feet.z,4) && !insideHall(this.feet.x,this.feet.z);
  }

  /** Probe the actual route, not just its endpoints. Never use a render
   * mesh or raycast in the companion animation loop. */
  petPathClear(ax:number,az:number,bx:number,bz:number,hover:boolean) {
    const steps=Math.max(1,Math.ceil(Math.hypot(ax-bx,az-bz)/.32));
    const pad=hover?.32:.48;
    let last=this.sampleVisualGround(ax,az);
    for(let i=0;i<=steps;i++) {
      const t=i/steps,x=ax+(bx-ax)*t,z=az+(bz-az)*t;
      const ground=this.sampleVisualGround(x,z);
      if(!Number.isFinite(ground) || Math.abs(ground-this.feet.y)>(hover?.85:.47)
        || Math.abs(ground-last)>(hover?.44:.21) || ground<waterSurfaceAt(x,z)+.18
        || !this.isFree(x,z,null,undefined,pad) || underLodge(x,z) || insideHall(x,z))return false;
      last=ground;
    }
    return true;
  }

  get groundYaw(): number {
    return this.returnYaw ?? this.orbitYaw;
  }

  get canGoBack(): boolean {
    return this.history.length > 0;
  }

  getPlayerPosition(target = new THREE.Vector3()): THREE.Vector3 {
    return target.copy(this.feet);
  }

  private get inWater(): boolean {
    return !this.sanctuaryConfig && !this.companionFlight && !this.jumping
      && this.feet.y < waterSurfaceAt(this.feet.x, this.feet.z) - .005;
  }

  get immersion(): number {
    return this.inWater ? Math.max(0, waterSurfaceAt(this.feet.x, this.feet.z) - this.feet.y) : 0;
  }

  getCheckpointPosition(target: THREE.Vector3): THREE.Vector3 {
    if (this.companionFlight?.glide) return target.copy(this.companionFlight.from);
    return target.copy(this.inWater || this.jumping || this.elevated || this.saveOnBank ? this.entryBank : this.feet);
  }

  /** Predict only for streaming. Collision, navigation and saves use the feet. */
  previewPosition(target: THREE.Vector3): THREE.Vector3 {
    if (this.gliding) {
      const distance = Math.min(26, this.telemetry.speed * 1.35);
      return target.copy(this.feet).setX(this.feet.x - Math.sin(this.facingYaw)*distance)
        .setZ(this.feet.z - Math.cos(this.facingYaw)*distance);
    }
    const speed = this.velocity.length();
    return target.copy(this.feet).addScaledVector(this.velocity,
      this.telemetry.speed > .5 ? Math.min(2.2, 22 / Math.max(1, speed)) : 0);
  }

  /** Seat the rig on the rendered terrain without changing walking or flight coordinates. */
  getVisualPlayerPosition(target: THREE.Vector3): THREE.Vector3 {
    target.copy(this.feet);
    if (this.interpolating && !this.reducedMotion && !this.sanctuaryConfig) {
      target.lerp(this.previousFeet, 1 - this.accumulator / this.interval);
    }
    if (!this.companionFlight) {
      if (this.sanctuaryConfig) {
        const gScale = this.sanctuaryConfig.gravityScale ?? 1;
        let floatLift = 0;
        if (gScale < 0.9) {
          const moveBoost = Math.min(1, this.telemetry.speed / 5.5);
          const dodgeArc = this.dodgeTime > 0 ? Math.sin((1 - this.dodgeTime / DODGE_DURATION) * Math.PI) * (1.85 / gScale) * 0.45 : 0;
          floatLift = (0.28 + Math.sin(this.floatPhase * 2.4) * 0.16) * (0.45 + 0.55 * moveBoost) + dodgeArc;
        }
        target.y = this.sanctuaryConfig.heightAt(this.feet.x, this.feet.z) + floatLift;
      } else {
        if (!this.inWater && !this.jumping && !this.elevated) {
          target.y = Math.max(MIN_LAND_HEIGHT, this.contactGround(target.x, target.z, target.y));
        }
      }
    }
    return target;
  }

  /** Give the compass a reachable direction around buildings or a shoreline. */
  walkingWaypoint(target: WalkPoint, reach: number, id: string, shoreRoute?: readonly WalkPoint[]): WalkPoint | null {
    const dx = target.x - this.feet.x;
    const dz = target.z - this.feet.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= reach) {
      this.walkingDetour = null;
      this.shoreDetour = null;
      return null;
    }
    if (shoreRoute) {
      const waypoint = this.shoreWaypoint(target, reach, id, shoreRoute);
      if (waypoint) return waypoint;
    }
    const vx = dx / distance, vz = dz / distance;
    let blocker: Exclusion | undefined;
    let firstHit = Infinity;
    for (const obstacle of this.exclusions) {
      const ox = obstacle.x - this.feet.x, oz = obstacle.z - this.feet.z;
      const along = ox * vx + oz * vz;
      const clearance = guideRadius(obstacle) + BODY_RADIUS + 0.8;
      const offset = Math.abs(ox * vz - oz * vx);
      if (along <= 0 || offset >= clearance) continue;
      const hit = along - Math.sqrt(clearance ** 2 - offset ** 2);
      if (hit < firstHit && hit < distance - reach - 0.5) {
        firstHit = hit;
        blocker = obstacle;
      }
    }
    if (!blocker) {
      this.walkingDetour = null;
      return null;
    }

    const radius = guideRadius(blocker) + BODY_RADIUS + 1.9;
    const bearing = Math.atan2(this.feet.z - blocker.z, this.feet.x - blocker.x);
    const playerRadius = Math.hypot(this.feet.x - blocker.x, this.feet.z - blocker.z);
    const turn = Math.max(0.34, Math.acos(Math.min(1, radius / playerRadius)));
    const oldSide = this.walkingDetour?.obstacle === blocker && this.walkingDetour.target === id ? this.walkingDetour.side : 0;
    let next: { x: number; z: number } | null = null;
    let score = Infinity;
    for (const side of [-1, 1]) {
      const angle = bearing + turn * side;
      const x = blocker.x + Math.cos(angle) * radius;
      const z = blocker.z + Math.sin(angle) * radius;
      if (!this.isFree(x, z) || this.outdoorFooting(x, z) < waterSurfaceAt(x, z) + 0.14) continue;
      const cost = Math.hypot(target.x - x, target.z - z) + Math.hypot(this.feet.x - x, this.feet.z - z);
      if (cost >= score && oldSide !== side) continue;
      score = oldSide === side ? -Infinity : cost;
      next = { x, z };
      this.walkingDetour = { obstacle: blocker, target: id, side };
    }
    return next;
  }

  private shoreWaypoint(target: WalkPoint, reach: number, id: string, route: readonly WalkPoint[]): WalkPoint | null {
    const { x, z } = this.feet;
    const prior = this.shoreDetour;
    const cornerReach = 0.72;
    const near = (point: WalkPoint, distance: number) => (point.x - x) ** 2 + (point.z - z) ** 2 < distance * distance;
    if (prior?.target === id) {
      if (!prior.waypoint && near(prior.from, 4.5)) return null;
      const point = prior.waypoint;
      if (point && !near(point, cornerReach)) {
        const dx = point.x - prior.from.x, dz = point.z - prior.from.z;
        const px = x - prior.from.x, pz = z - prior.from.z;
        const length = Math.hypot(dx, dz);
        const progress = (px * dx + pz * dz) / length;
        const offset = Math.abs(px * dz - pz * dx) / length;
        if (progress >= -3 && progress <= length + 1 && offset < 2.5) return point;
      }
    }
    let waypoint: WalkPoint | null = null;
    if (!this.canFollowDrySegment(target, reach)) {
      const currentIndex = prior?.target === id && prior.waypoint ? route.indexOf(prior.waypoint) : 0;
      for (let i = route.length - 1; i >= currentIndex; i--) {
        const point = route[i];
        // Never lead a traveller arriving from the opposite bank past the gate
        // to join the outbound trail.
        if ((point.x - target.x) * (x - target.x) + (point.z - target.z) * (z - target.z) < 0) continue;
        if (!near(point, cornerReach) && this.canFollowDrySegment(point, 0)) {
          waypoint = point;
          break;
        }
      }
    }
    this.shoreDetour = { target: id, from: { x, z }, waypoint };
    return waypoint;
  }

  private canFollowDrySegment(target: WalkPoint, reach: number): boolean {
    const dx = target.x - this.feet.x;
    const dz = target.z - this.feet.z;
    const distance = Math.hypot(dx, dz);
    const travel = Math.max(0, distance - reach);
    // A grazing collision with a portal jamb can fall between terrain samples.
    // Test the full swept segment, with a margin for analogue steering.
    if (travel > 0) {
      for (const obstacle of this.exclusions) {
        const ox = obstacle.x - this.feet.x, oz = obstacle.z - this.feet.z;
        const t = Math.max(0, Math.min(travel / distance, (ox * dx + oz * dz) / (distance * distance)));
        if (t<=0 || (ox-dx*t)**2+(oz-dz*t)**2 >= (guideRadius(obstacle)+BODY_RADIUS+.22)**2)continue;
        if (obstacle.lodge) {
          const site=nearLodge(obstacle.x,obstacle.z,1);
          if(site) {
            const length=travel/distance;
            if(crossesHouse(site,this.feet.x,this.feet.z,dx*length,dz*length,BODY_RADIUS+.22))return false;
            continue;
          }
        }
        return false;
      }
    }
    const count = Math.ceil(travel / 0.9);
    const ratio = count === 0 ? 0 : travel / (distance * count);
    let previous = this.feet.y;
    for (let i = 1; i <= count; i++) {
      const x = this.feet.x + dx * ratio * i;
      const z = this.feet.z + dz * ratio * i;
      const ground = this.outdoorFooting(x, z);
      if (ground < waterSurfaceAt(x, z) + 0.13 || Math.abs(ground - previous) > travel / count * 1.17 || !this.isFree(x, z)) return false;
      previous = ground;
    }
    return true;
  }

  setExclusions(exclusions: readonly Exclusion[]): void {
    this.exclusions = exclusions;
    this.rockFootprints.clear();
    this.exclusionGrid.clear();
    for (const obstacle of exclusions) {
      if (obstacle.lodge) continue;
      const hx = obstacle.footing ? obstacle.footing.halfX : Math.max(obstacle.radius, obstacle.coping?.radius ?? 0);
      const hz = obstacle.footing ? obstacle.footing.halfZ : Math.max(obstacle.radius, obstacle.coping?.radius ?? 0);
      for (let u = Math.floor((obstacle.x - hx) / 16); u <= Math.floor((obstacle.x + hx) / 16); u++) {
        for (let v = Math.floor((obstacle.z - hz) / 16); v <= Math.floor((obstacle.z + hz) / 16); v++) {
          const key = 2048 * u + v;
          const cell = this.exclusionGrid.get(key);
          if (cell) cell.push(obstacle);
          else this.exclusionGrid.set(key, [obstacle]);
        }
      }
    }
    // The canyon mesh supplies a precise surface in addition to the wide
    // circles used for route planning. Walking still respects those circles.
    if (this.rockSurface) {
      for (const obstacle of exclusions) {
        if (obstacle.lodge || obstacle.gate || obstacle.coping || obstacle.footing || obstacle.top !== undefined) continue;
        if (Number.isFinite(this.rockSurface(obstacle.x,obstacle.z))) this.rockFootprints.add(obstacle);
      }
    }
    this.cancelCompanionFlight();
    if (!this.isFree(this.feet.x, this.feet.z)) {
      this.putFeetOnLand(this.feet.x, this.feet.z);
      if (this.following) this.updateFollowCamera(0, true);
    }
  }

  setSpeedMultiplier(multiplier: number): void {
    if (Number.isFinite(multiplier)) this.speedMultiplier = Math.max(0.5, multiplier);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancelCompanionFlight();
      this.guide = null;
      this.telemetry.flying = false;
      this.clearInput();
    }
  }

  setReduceMotion(reduceMotion: boolean): void {
    this.reducedMotion = reduceMotion;
    if (reduceMotion) this.lens.reset(this.camera);
    if (reduceMotion && this.guide) this.finishGuide(this.guide);
  }

  shakeThunder(distance: number): void {
    if (!this.reducedMotion && this.following && !this.sanctuaryConfig && Number.isFinite(distance)) {
      this.lens.thunder(distance);
    }
  }

  lockInput({ pauseFlight = false } = {}): void {
    this.inputLocked = true;
    // A paused menu must not land the rider or rewind a scripted crossing.
    if (!pauseFlight) this.cancelCompanionFlight();
    this.clearInput();
  }

  unlockInput(): void {
    this.inputLocked = false;
  }

  /** Analog camera-relative movement. +x is right, +z is forward. */
  setMoveInput(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (!this.enabled || this.inputLocked) return;
    this.touchMove.set(x, z).clampLength(0, 1);
    if (this.touchMove.lengthSq() > 0.0025) this.resumeFollow();
    else this.touchMove.set(0, 0);
  }

  setSprintInput(active: boolean): void {
    this.touchSprint = active && this.enabled && !this.inputLocked;
  }

  dodge(): boolean {
    if (this.inWater || this.jumping || !this.enabled || this.inputLocked || this.companionFlying || this.dodgeCooldown > 0) return false;
    this.resumeFollow();
    // A stick change and dodge can arrive before the next simulation tick.
    // Read the live axes, keeping the backward hop for neutral input.
    const {x,z} = this.moveAxes();
    const bearing = this.orbitYaw - (x || z ? Math.atan2(x, z) : Math.PI);
    this.dodgeDirection.set(-Math.sin(bearing), 0, -Math.cos(bearing));
    this.dodgeTime = DODGE_DURATION;
    this.dodgeCooldown = fight.dodge.cooldown;
    return true;
  }

  get evading(): boolean {
    const elapsed = DODGE_DURATION - this.dodgeTime;
    return elapsed >= fight.dodge.invulnerableStart && elapsed < fight.dodge.invulnerableEnd;
  }

  setBindings(bindings: WorldKeys): void {
    this.bindings = bindings;
    this.clearInput();
  }

  setLookSensitivity(value: number): void {
    this.lookSensitivity = THREE.MathUtils.clamp(value, 0.50, 2.0);
  }

  facePoint(x: number, z: number, aerial = false): void {
    // Look up when engaging a hovering guardian. Keep normal exploration
    // pitch on release unless the player has since tilted the view.
    if (aerial) {
      this.explorationTilt ??= this.tilt;
      this.tilt = -0.15;
    }
    this.resetFollowPose(Math.atan2(this.feet.x - x, this.feet.z - z));
  }

  private explorationTilt?: number;
  releaseBattleView(): void {
    if (this.explorationTilt === undefined) return;
    if (this.tilt === -0.15) this.tilt = this.explorationTilt;
    this.explorationTilt = undefined;
  }

  /** Frame an explorer and a companion together on a small landscape.
   * The character's screen height depends on vertical field of view, not
   * the device pixel ratio. Keep the old wide view available by pinching. */
  usePhoneCamera(): void {
    this.phoneView = true;
    // A portrait launch may have framed the meadow before the first rotation.
    if (this.arrivalView?.departure) {
      this.arrivalView.zoom = 7.12;
      return;
    }
    this.setCameraView(.14, 7.12);
  }

  frameHallEntrance(tilt=.04, zoom=5.7, restoreOnWalk=false): void {
    // Restore the player's own framing on the next journey.
    this.arrivalView = { zoom:this.zoom, tilt:this.tilt, appliedTilt:tilt, appliedZoom:zoom,
      departure:restoreOnWalk ? { progress:0, initialTilt:tilt } : undefined,
      x:this.feet.x, z:this.feet.z };
    this.setCameraView(tilt, zoom);
  }

  /** Set explicit follow camera pitch tilt (radians, lower = flatter toward horizon) and distance. */
  setCameraView(tilt: number, zoom?: number): void {
    this.tilt = THREE.MathUtils.clamp(tilt, -0.18, 1.12);
    if (zoom !== undefined) this.zoom = THREE.MathUtils.clamp(zoom, 5.2, 22.0);
    this.updateFollowCamera(0, true);
  }

  /** A battle lift stays above the takeoff point so the target stays in reach. */
  get riding(): boolean { return this.mounted; }

  setRiding(active: boolean): boolean {
    if (active && (!this.enabled || this.inputLocked || !this.following || this.guide || this.companionFlying
      || this.inWater || this.jumping || this.sanctuaryConfig || this.dodgeTime > 0)) return false;
    this.mounted = active;
    return true;
  }

  /** Outdoor travel only. Fixed trial arcs and the battle lift keep their own rules. */
  startGlide(range: number): boolean {
    if (!this.enabled || this.inputLocked || !this.following || this.guide || this.companionFlying ||
        this.sanctuaryConfig || this.jumping || this.dodgeTime > 0 || this.energy < .15 || !Number.isFinite(range)) return false;
    // Free flight can lift vertically from a slope or a narrow shoreline.
    // Keep the level landing-pad test for scripted routes and trial arcs.
    const {x,y,z} = this.feet;
    if (!this.elevated && (underLodge(x,z) || insideHall(x,z) || this.flightRoof(x,z,BODY_RADIUS)>y+.1)) return false;
    if (!this.inWater && !this.elevated && !this.saveOnBank) this.entryBank.copy(this.feet);
    this.ringPass = null;
    this.flightMotion.launch(this.telemetry.speed);
    this.companionFlight = {
      from: this.entryBank.clone(), to: this.feet.clone(), lift: 6.5,
      duration: glideSeconds(range), elapsed: 0,
      glide: { altitude:-Infinity, landing:false },
    };
    this.velocity.set(0,0,0);
    this.telemetry.strafe = 0;
    this.telemetry.yawRate = 0;
    this.telemetry.flying = true;
    return true;
  }

  /** The keyboard and stick can be used together. Captured touches are
   * independent of the keyboard so lifting one hand cannot release the other. */
  private touchClimbing = false;
  private touchDiving = false;

  get diving() {
    return this.gliding && !this.landing && !this.climbing &&
      (this.touchDiving || this.keys.has(this.bindings.dodge) || this.keys.has('control')
       || (this.tilt > .48 && this.touchMove.y > .35));
  }

  setDiving(active: boolean) {
    this.touchDiving = active && this.gliding && !this.landing && !this.inputLocked;
  }
  get climbing() {
    return this.gliding && !this.landing && (this.touchClimbing || this.keys.has(' '));
  }

  setClimbing(active: boolean) {
    this.touchClimbing = active && this.gliding && !this.landing && !this.inputLocked;
  }

  /** Walking uses plan-view walls, while a flying rider can clear a gable
   * or a tower. The centre of an open aisle is still under a solid roof. */
  private flightRoof(x:number,z:number,m:number) {
    const roof=Math.max(highCastleRoof(x,z,m),marketRoof(x,z,m));
    if(roof!==-Infinity) return roof;
    const hall=strongholdRoof(x,z,m,sampleContinentHeight);
    if(hall!==-Infinity) return hall;
    const lodge=nearLodge(x,z);
    if(lodge && (underLodge(x,z)||hitsLodge(x,z,m,lodge.top))) {
      return lodge.roofTop;
    }
    if(Math.abs(x-12)<14+m && Math.abs(z+96)<14+m) {
      return sampleContinentHeight(12,-96)+24;
    }
    if(hitsHeroStructure(x,z,m)) return sampleContinentHeight(x,z)+19;
    return this.groveTop?.(x,z,m) ?? -Infinity;
  }

  landGlide(): boolean {
    const glide = this.companionFlight?.glide;
    if (!glide) return false;
    glide.landing = true;
    this.touchDiving = false;
    this.keys.delete(this.bindings.dodge);
    this.keys.delete('control');
    return true;
  }

  private flightFloor(x: number, z: number) {
    return windFlightFloor(x,z,Math.max(this.outdoorFooting(x,z), waterSurfaceAt(x,z), this.rockSurface?.(x,z) ?? -Infinity));
  }

  private obstacleCrown(obstacle: Exclusion, radius = obstacle.radius) {
    return obstacle.top ?? (obstacle.coping ? obstacle.coping.y + Math.max(8,radius*1.5)
      : this.flightFloor(obstacle.x,obstacle.z) + Math.max(3,radius*3.2));
  }

  /** Sample the rising approach, not just the point at the rider's feet.
   * Leave the last few metres level to account for the lift response and the
   * wingspan. The exact collision checks still run on every movement step. */
  private cruiseHeight(glide: NonNullable<CompanionFlight['glide']>, dx: number, dz: number, lift: number) {
    const {x,z} = this.feet;
    const prior = glide.corridor;
    if (prior && (x-prior.x)**2+(z-prior.z)**2 < 2.25 && Math.abs(this.facingYaw-prior.yaw)<.045
        && Math.abs(lift-prior.lift) < .25) {
      return prior.height;
    }
    const bounds = CRUISE.bounds;
    let height = -Infinity;
    for (let distance = 2; distance <= FLIGHT_LOOKAHEAD; distance += 2) {
      const u = x+dx*distance, v = z+dz*distance;
      if (u<bounds.minX || u>bounds.maxX || v<bounds.minZ || v>bounds.maxZ) break;
      const floor = Math.max(this.flightFloor(u,v), this.visibleGround(u,v));
      let roof = this.flightRoof(u,v,1.35);
      // The sky watchtowers start on the elevated decks, not at valley level.
      if (blockedInWindCity(u,v,1.35,floor)) {
        let clear = floor;
        while (blockedInWindCity(u,v,1.35,clear)) clear += 2;
        roof = Math.max(roof,clear);
      }
      height = Math.max(height, Math.max(floor+lift,roof+2.2) - Math.max(0,distance-8)*.85);
    }
    // Project each footprint just once. Thin landmarks can fall between two
    // terrain samples. Lodges have shaped roofs and gates keep their own rules.
    for (const obstacle of this.exclusions) {
      if (obstacle.lodge || obstacle.gate || this.rockFootprints.has(obstacle)) continue;
      const ox=obstacle.x-x, oz=obstacle.z-z;
      const radius = Math.max(obstacle.radius,obstacle.coping?.radius ?? 0)+1.4;
      const along = ox*dx+oz*dz;
      if (along < -radius || along > FLIGHT_LOOKAHEAD+radius) continue;
      const across = ox*dz-oz*dx;
      if (Math.abs(across) >= radius) continue;
      const distance = along - Math.sqrt(radius*radius-across*across);
      height = Math.max(height, this.obstacleCrown(obstacle)+2.2 - Math.max(0,distance-8)*.85);
    }
    glide.corridor = { x,z,yaw:this.facingYaw,height,lift };
    return height;
  }

  // The flight clearance envelope keeps wings above cliffs. It must never
  // act as a landing platform. Sample the physical layer below the feet.
  private contactGround(x:number, z:number, ceiling:number) {
    const deck = bridgeFloor(x,z) ?? windDeck(x,z);
    if (deck !== undefined && ceiling < deck - .36) return this.beneathDeck(x,z);
    return this.visibleGround(x,z);
  }

  private touchdown(x:number,z:number,ceiling:number) {
    const bed = this.contactGround(x,z,ceiling);
    const water = waterSurfaceAt(x,z);
    let solid = bed;
    const roof = this.flightRoof(x,z,0);
    if (roof <= ceiling + .08) solid = Math.max(solid, roof);
    // Never descend into the solid volume of an exhibit or a pier.
    const localObstacles = this.exclusionGrid.get(2048 * Math.floor(x / 16) + Math.floor(z / 16));
    if (localObstacles) for (const obstacle of localObstacles) {
      if (obstacle.lodge || (obstacle.gate && !obstacle.gate.visible)) continue;
      const dx = Math.abs(x-obstacle.x), dz = Math.abs(z-obstacle.z);
      if (obstacle.footing ? dx > obstacle.footing.halfX || dz > obstacle.footing.halfZ :
          dx*dx + dz*dz > obstacle.radius*obstacle.radius) continue;
      const top = obstacle.top ?? obstacle.coping?.y;
      if (top !== undefined && top <= ceiling + .08) solid = Math.max(solid, top);
    }
    return Math.max(solid, water - FLOAT_DEPTH);
  }

  // Checkpoints remain on a verified bank. A water landing changes the
  // movement mode immediately without moving the rider back to that bank.
  private finishDescent(y:number) {
    const {x,z} = this.feet;
    this.feet.y = y;
    this.verticalSpeed = null;
    this.telemetry.climb = 0;
    const onRock = (this.rockSurface?.(x,z) ?? -Infinity) > this.outdoorFooting(x,z)+.1;
    this.elevated = y > waterSurfaceAt(x,z) && (onRock || y > this.contactGround(x,z,y) + .1);
    this.saveOnBank = this.inWater || this.elevated || !this.isFree(x,z)
      || this.outdoorFooting(x,z) < waterSurfaceAt(x,z) + .04;
    if (this.inWater) this.mounted = false;
  }

  jump(): boolean {
    if (!this.enabled || this.inputLocked || !this.following || this.guide || this.companionFlying ||
        this.jumping || this.dodgeTime > 0 || this.inWater || this.mounted || this.sanctuaryConfig) return false;
    if (!this.elevated && !this.saveOnBank) this.entryBank.copy(this.feet);
    this.feet.y = this.elevated ? this.feet.y : this.contactGround(this.feet.x,this.feet.z,this.feet.y);
    this.verticalSpeed = 7.6;
    return true;
  }

  // Resolve the lens, never the landing coordinates. Only search when
  // descending into an obstruction, and allow a drag to take over.
  private clearDescentView(y:number) {
    const reach = this.zoom * Math.cos(this.tilt);
    const shoulder = this.phoneView ? .38 : CAMERA_SHOULDER;
    for (let i=0;i<20;i++) {
      const yaw = this.orbitYaw + (i%2 ? 1 : -1)*Math.ceil(i/2)*Math.PI/10;
      const a = Math.sin(yaw), b = Math.cos(yaw);
      let clear = true;
      for(let j=1;j<=10;j++){
        const t=j/10, d=reach*t;
        const x=this.feet.x+a*d+b*shoulder*t, z=this.feet.z+b*d-a*shoulder*t;
        const ground=this.contactGround(x,z,y+EYE_HEIGHT);
        if (ground>y+.18+d*.42 ||
            !this.isFree(x,z,null,y+EYE_HEIGHT+Math.sin(this.tilt)*this.zoom*t)) {
          clear=false;
          break;
        }
      }
      if (clear) return yaw;
    }
    return this.orbitYaw;
  }

  private stepGravity(dt:number) {
    if (this.verticalSpeed === null) return;
    const {x,y,z} = this.feet;
    const speed = Math.max(-30, this.verticalSpeed - 21 * dt);
    const next = y + (speed + this.verticalSpeed)*.5*dt;
    const floor = this.touchdown(x,z,y);
    if (speed <= 0 && next <= floor) this.finishDescent(floor);
    else {
      this.feet.y = next;
      this.verticalSpeed = speed;
      this.telemetry.climb = THREE.MathUtils.clamp(speed / 9, -1, 1);
    }
  }

  private updateGlide(flight: CompanionFlight, dt: number) {
    const glide = flight.glide!;
    flight.elapsed += dt;
    const oldY = this.feet.y;
    let surfaceY = oldY;
    if (!glide.landing) {
      this.energy = Math.max(0, this.energy - dt / flight.duration);
      if (this.energy < 1e-10) {
        this.energy = 0;
        this.landGlide();
      }
    }
    if (glide.landing) {
      // X/Z are fixed at the actual position on the landing input (or
      // exhaustion) frame. Lens obstruction must not steer the avatar.
      if (glide.surface === undefined) {
        glide.surface = this.touchdown(this.feet.x, this.feet.z, oldY);
        if (this.pointer === null) glide.approach = this.clearDescentView(glide.surface);
      }
      const floor = glide.surface;
      surfaceY = floor;
      if (glide.approach !== undefined) {
        const speed = THREE.MathUtils.clamp((oldY-floor)*1.8,8.8,52);
        const blend = this.reducedMotion ? 1 : Math.min(1,dt*speed/Math.max(.01,oldY-floor));
        this.orbitYaw += turnDelta(this.orbitYaw,glide.approach)*blend;
      }
      this.telemetry.speed = 0;
      this.telemetry.boosting = false;
      this.telemetry.yawRate = 0;
      this.feet.y = Math.max(floor, oldY - dt * THREE.MathUtils.clamp((oldY-floor)*1.8,8.8,52));
      if (this.feet.y <= floor) {
        this.companionFlight = null;
        this.telemetry.flying = false;
        this.lens.touchdown(Math.max(8.8, -this.flightMotion.pose.verticalSpeed));
        this.finishDescent(floor);
        // Keep the held movement keys and captured stick. Otherwise a
        // stationary thumb cannot move again until a new pointer event.
        this.touchClimbing = false;
        this.keys.delete(' ');
      }
    } else {
      const { x, z } = this.moveAxes();
      const piloting = Math.hypot(x,z) > .12;
      const rising = this.climbing;
      // Rise in place with Space alone. Steer with the stick / WASD while
      // climbing. Releasing Space keeps the height earned above valleys.
      const angle = this.orbitYaw - (piloting ? Math.atan2(x,z) : 0);
      const turn = turnDelta(this.facingYaw,angle)*(1-Math.exp(-dt*6));
      this.facingYaw = turnDelta(0, this.facingYaw + turn);
      this.telemetry.yawRate = turn / dt;
      const sprint = this.touchSprint || this.keys.has(this.bindings.sprint);
      const cruise = sprint ? FAST_CRUISE_SPEED :
        THREE.MathUtils.lerp(12.4,CRUISE_SPEED,THREE.MathUtils.smoothstep(flight.elapsed,2,5.5));
      const current = glide.current ?? sampleSkyCurrent(glide, this.feet, 0);
      const dive = this.diving ? (this.touchDiving || this.keys.has(this.bindings.dodge)
        || this.keys.has('control') ? 1 : THREE.MathUtils.smoothstep(this.tilt,.48,.79)) : 0;
      if (dive > 0) glide.altitude = -Infinity;
      const speed = this.flightMotion.speed(cruise, flight.elapsed, rising && !piloting, dive, dt) * current.speed;
      const plunge = this.flightMotion.pose.dive;
      const clearance = THREE.MathUtils.lerp(flight.lift, 1.12, plunge);
      const dx = -Math.sin(this.facingYaw), dz = -Math.cos(this.facingYaw);
      const { minX,maxX,minZ,maxZ } = CRUISE.bounds;
      const nx = THREE.MathUtils.clamp(this.feet.x+dx*speed*dt,minX,maxX);
      const nz = THREE.MathUtils.clamp(this.feet.z+dz*speed*dt,minZ,maxZ);
      const ground = Math.max(this.flightFloor(nx,nz),this.visibleGround(nx,nz));
      const roof = this.flightRoof(nx,nz,BODY_RADIUS);
      const ahead = speed > 0 ? this.cruiseHeight(glide,dx,dz,clearance) : -Infinity;
      if (rising) glide.altitude = Math.max(oldY,glide.altitude) + dt*10.5;
      const goal = Math.max(glide.altitude,ground+clearance,roof+2.2,ahead,current.floor);
      const lift = (goal-oldY) * (4.5 + plunge * 1.8);
      this.feet.y += THREE.MathUtils.clamp(rising ? Math.max(10.5,lift) : lift,
        -10-15*plunge, speed>0 ? 26+10*plunge : 13)*dt;
      if(rising) glide.altitude=this.feet.y;
      this.telemetry.speed = 0;
      this.telemetry.boosting = false;
      surfaceY = ground;
      const previousX = this.feet.x, previousZ = this.feet.z;
      if (speed > 0 && this.feet.y >= ground && this.isFree(nx,nz,null,this.feet.y)
          && this.isFree(nx,nz,null,this.feet.y+2.2)) {
        this.telemetry.speed = Math.hypot(nx-this.feet.x,nz-this.feet.z)/dt;
        this.telemetry.boosting = (sprint || current.speed > 1.01 || plunge > .45) && this.telemetry.speed > .25;
        this.feet.x = nx;
        this.feet.z = nz;
      }
      // Sweep the exact movement, including the final step before pressing
      // land. Only a forward intersection counts towards an ordered chain.
      const priorRing = current.lastRing, priorBoost = current.boost;
      sampleSkyCurrent(glide, this.feet, dt);
      if (current.lastRing && (current.lastRing !== priorRing || current.boost > priorBoost)) {
        for (const path of SKY_PASSAGES) {
          const index = path.rings.indexOf(current.lastRing);
          if (index < 0) continue;
          if ((this.feet.x-previousX)*path.dx + (this.feet.z-previousZ)*path.dz > 0) {
            this.ringPass = { serial: ++this.passSerial, flight: this.flightMotion.pose.flight,
              pathId: path.id, index, total: path.rings.length };
          }
          break;
        }
      }
    }
    this.telemetry.climb = this.companionFlight ? THREE.MathUtils.clamp((this.feet.y-oldY)/(dt*12),-1,1) : 0;
    if (this.companionFlight) {
      this.flightMotion.update(dt, this.telemetry.speed, (this.feet.y-oldY)/dt, this.telemetry.yawRate,
        this.feet.y-surfaceY, glide.landing, this.telemetry.boosting);
    } else this.flightMotion.reset();
  }

  startBattleLift(): boolean {
    if (this.jumping || this.inWater || (!this.sanctuaryConfig && underLodge(this.feet.x,this.feet.z))) return false;
    if (!this.enabled || this.inputLocked || !this.following || this.guide || this.companionFlying || this.dodgeTime > 0) return false;
    this.clearInput(true);
    this.companionFlight = { from: this.feet.clone(), to: this.feet.clone(), lift: 4.2, duration: 1.95, elapsed: 0 };
    this.telemetry.flying = true;
    return true;
  }

  /** Check the whole arc, including a designated trial landing when present. */
  startCompanionFlight(distance = 28, landing?: { x: number; z: number }): boolean {
    if (this.inWater || this.jumping) return false;
    if (!this.enabled || this.inputLocked || !this.following || this.guide || this.companionFlying || this.dodgeTime > 0
      || !Number.isFinite(distance)) return false;
    const from = this.feet.clone();
    const to = new THREE.Vector3();
    const limit = THREE.MathUtils.clamp(distance, 24, 46);
    const range = landing ? Math.hypot(landing.x - from.x, landing.z - from.z) : limit;
    if (range < 1 || range > limit + 0.01) return false;
    const dx = landing ? (landing.x - from.x) / range : -Math.sin(this.orbitYaw);
    const dz = landing ? (landing.z - from.z) / range : -Math.cos(this.orbitYaw);
    for (const fraction of landing ? [1] : [1, 0.91, 0.82, 0.73]) {
      const reach = range * fraction;
      const x = from.x + dx * reach;
      const z = from.z + dz * reach;
      const height = this.flightLandingHeight(x, z);
      if (height === null) continue;
      to.set(x, height, z);
      const lift = this.requiredFlightLift(from, to, reach);
      if (lift > MAX_FLIGHT_LIFT) continue;
      this.clearInput(true);
      if (landing) this.orbitYaw = Math.atan2(-dx, -dz);
      this.facingYaw = this.orbitYaw;
      const gScale = this.sanctuaryConfig?.gravityScale ?? 1;
      const tunedLift = gScale < 0.9 ? Math.min(MAX_FLIGHT_LIFT, lift * 1.32) : lift;
      const durationScale = gScale < 0.9 ? 1.35 : 1;
      this.companionFlight = { from, to, lift: tunedLift, duration: Math.max(1.18, (reach / 22) * durationScale), elapsed: 0 };
      this.telemetry.flying = true;
      return true;
    }
    return false;
  }

  cancelCompanionFlight(): boolean {
    this.ringPass = null;
    const flight = this.companionFlight;
    if (!flight) return false;
    const { x, z } = this.feet;
    this.touchClimbing = false;
    this.touchDiving = false;
    this.flightMotion.reset();
    this.lens.reset(this.camera);
    this.interpolating = false;
    this.keys.delete(this.bindings.dodge);
    this.keys.delete('control');
    this.keys.delete(' ');
    this.companionFlight = null;
    this.telemetry.flying = false;
    this.telemetry.climb = 0;
    if (flight.glide) {
      this.finishDescent(this.touchdown(x,z,this.feet.y));
      this.clearInput();
      this.updateFollowCamera(0, true);
      return true;
    }
    // Scripted crossings in puzzle rooms must stay on their designated route. Mid-river or
    // inside a structure, the last usable bank may be all the way at takeoff.
    for (let i = 0; i < 16; i += 1) {
      const along = i / 16;
      const lx = THREE.MathUtils.lerp(x, flight.from.x, along);
      const lz = THREE.MathUtils.lerp(z, flight.from.z, along);
      const height = this.flightLandingHeight(lx, lz);
      if (height === null) continue;
      this.feet.set(lx, height, lz);
      this.updateFollowCamera(0, true);
      return true;
    }
    this.feet.copy(flight.from);
    this.putFeetOnLand(flight.from.x, flight.from.z);
    this.updateFollowCamera(0, true);
    return true;
  }

  placeAt(x: number, z: number, yaw = this.facingYaw): void {
    this.cancelCompanionFlight();
    this.mounted = false;
    this.putFeetOnLand(x, z);
    this.resetFollowPose(yaw);
  }

  restoreGroundPosition(x: number, z: number, yaw: number): boolean {
    const landing = new THREE.Vector3();
    if (!this.tryPlace(x, z, this.sanctuaryConfig, landing)) return false;
    this.cancelCompanionFlight();
    this.feet.copy(landing);
    this.resetFollowPose(yaw);
    return true;
  }

  /** Only for an obstructed save. A single valid point can still leave the
   * traveller wedged against a wall, on a steep bank or at the waterline. */
  recoverCheckpoint(
    x: number, z: number, yaw: number,
    sameSector: (x: number, z: number) => boolean,
    canopyInView: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ): boolean {
    let fallback: THREE.Vector3 | undefined;
    const center = new THREE.Vector3();
    const edge = new THREE.Vector3();
    const basis = Number.isFinite(yaw) ? yaw : 0;
    const clear = (angle: number, length: number) =>
      this.tryPlace(center.x + length*Math.sin(angle), center.z + length*Math.cos(angle), null, edge)
      && Math.abs(edge.y - center.y) < length * .6;
    for (let radius = .75; radius <= 27; radius += .75) {
      const samples = Math.max(12, Math.ceil(radius * FULL_TURN / 1.5));
      for (let i = 0; i < samples; i++) {
        const angle = basis + i * FULL_TURN / samples;
        const px = x + radius * Math.sin(angle), pz = z + radius * Math.cos(angle);
        if (!this.tryPlace(px, pz, null, center) || !sameSector(px, pz)) continue;
        if (!clear(basis + Math.PI, 2)) continue;
        let free = true;
        for (let j = 0; j < 8; j++) {
          if (!clear(basis + j * Math.PI / 4, 1.2)) { free = false; break; }
        }
        if (!free || !this.restoreGroundPosition(px, pz, basis)) continue;
        // Use the real collision-limited camera. Prefer a clear view without
        // moving the camera or clearing nearby vegetation.
        center.y += EYE_HEIGHT;
        if (!canopyInView(this.camera.position,center)) return true;
        fallback ??= this.feet.clone();
      }
    }
    return fallback ? this.restoreGroundPosition(fallback.x,fallback.z,basis) : false;
  }

  /** Probe first. Neither an obstructed marker nor a rejected approach should
   * change the current flight, camera, or checkpoint. */
  private approachPoint(x: number, z: number, reach: number, heading: number,
    stage: SanctuaryTravelConfig | null, accept?: (x: number, z: number) => boolean) {
    const point = new THREE.Vector3();
    for (const distance of [reach * 0.78, reach * 0.94, reach * 0.55]) {
      for (let i = 0; i < 12; i += 1) {
        const angle = heading + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / 6;
        if (!this.tryPlace(x + Math.cos(angle) * distance, z + Math.sin(angle) * distance, stage, point)) continue;
        if (!accept || accept(point.x, point.z)) return point;
      }
    }
    return null;
  }

  outdoorApproach(x: number, z: number, reach: number, yaw: number, accept?: (x: number, z: number) => boolean) {
    return this.approachPoint(x, z, reach, Math.PI / 2 - yaw, null, accept);
  }

  /** Local interactions can reuse nearby feet. Named destinations always
   * supply a heading so a neighbouring site's landing cannot be reused. */
  placeNear(x: number, z: number, reach: number, arrivalYaw?: number): boolean {
    const dx = this.feet.x - x;
    const dz = this.feet.z - z;
    if (arrivalYaw === undefined && !this.companionFlying && Math.hypot(dx, dz) <= reach && this.isFree(this.feet.x, this.feet.z)) return true;
    const heading = arrivalYaw === undefined ? Math.atan2(dz, dx) : Math.PI / 2 - arrivalYaw;
    const next = this.approachPoint(x, z, reach, heading, this.sanctuaryConfig);
    if (!next) return false;
    this.cancelCompanionFlight();
    this.feet.copy(next);
    this.resetFollowPose(Math.atan2(next.x - x, next.z - z));
    return true;
  }

  private resetFollowPose(yaw: number): void {
    this.telemetry.travelEpoch!++;
    this.ringPass = null;
    this.accumulator = 0;
    this.interpolating = false;
    this.lens.reset(this.camera);
    this.verticalSpeed = null;
    this.elevated = false;
    this.saveOnBank = false;
    if (this.arrivalView) {
      this.zoom = this.arrivalView.zoom;
      if (this.tilt === this.arrivalView.appliedTilt) this.tilt = this.arrivalView.tilt;
      this.arrivalView = null;
    }
    if (Number.isFinite(yaw)) this.facingYaw = turnDelta(0, yaw);
    this.orbitYaw = this.facingYaw;
    this.guide = null;
    this.returnYaw = null;
    this.walkingDetour = null;
    this.shoreDetour = null;
    this.following = true;
    this.telemetry.flying = false;
    this.clearInput();
    this.updateFollowCamera(0, true);
  }

  resumeFollow(): void {
    if (this.following) return;
    this.orbitYaw = this.returnYaw ?? this.headingYaw;
    this.returnYaw = null;
    this.guide = null;
    this.following = true;
    this.telemetry.flying = false;
    this.updateFollowCamera(0, this.reducedMotion);
  }

  /** Guides the camera. A wide overview can be several courts away from
   * the actual interaction, so give the walker an independent landing. */
  flyTo(position: THREE.Vector3, lookAt: THREE.Vector3, duration = 1.4, recordHistory = true,
    landing: {x: number; z: number} = position): void {
    this.cancelCompanionFlight();
    if (!recordHistory && this.following) this.returnYaw = this.orbitYaw;
    if (recordHistory) {
      this.returnYaw = null;
      this.history.push({ position: this.feet.clone(), yaw: this.facingYaw });
      if (this.history.length > 12) this.history.shift();
      this.putFeetOnLand(landing.x, landing.z);
      const dx = lookAt.x - this.feet.x;
      const dz = lookAt.z - this.feet.z;
      if (Math.hypot(dx, dz) > 0.01) this.facingYaw = Math.atan2(-dx, -dz);
    }
    this.clearInput();
    this.following = false;

    const rotation = new THREE.Matrix4().lookAt(position, lookAt, this.camera.up);
    const guide: Guide = {
      from: this.camera.position.clone(),
      to: position.clone(),
      fromRotation: this.camera.quaternion.clone(),
      toRotation: new THREE.Quaternion().setFromRotationMatrix(rotation),
      elapsed: 0,
      duration: Math.max(0.12, duration),
    };
    if (this.reducedMotion || duration <= 0) this.finishGuide(guide);
    else {
      this.guide = guide;
      this.telemetry.flying = true;
    }
  }

  goBack(): boolean {
    const destination = this.history.pop();
    if (!destination) return false;
    this.unlockInput();
    this.placeAt(destination.position.x, destination.position.z, destination.yaw);
    return true;
  }

  /** Drag in viewport pixels. Exposed for a touch look control as well as the canvas. */
  lookBy(deltaX: number, deltaY: number): void {
    if (!this.enabled || this.inputLocked || !Number.isFinite(deltaX + deltaY)) return;
    this.resumeFollow();
    if (this.companionFlight?.glide) this.companionFlight.glide.approach = undefined;
    const sensitivity = 0.004 * this.lookSensitivity;
    this.orbitYaw = turnDelta(0, this.orbitYaw - deltaX * sensitivity);
    this.tilt = THREE.MathUtils.clamp(this.tilt + deltaY * sensitivity, MIN_TILT, MAX_TILT);
  }

  update(dt: number): void {
    if (!this.enabled || !Number.isFinite(dt) || dt <= 0) return;
    // A late display frame can consume several small contact steps. Guide
    // cameras have no collision simulation and advance on the display clock.
    const step = Math.min(dt, .1);
    const guide = this.guide;
    if (guide) {
      guide.elapsed += step;
      const progress = THREE.MathUtils.smootherstep(guide.elapsed, 0, guide.duration);
      this.camera.position.lerpVectors(guide.from, guide.to, progress);
      if (progress > 0 && progress < 1) {
        this.camera.position.y = Math.max(this.camera.position.y, this.cameraFloor(this.camera.position));
      }
      this.camera.quaternion.slerpQuaternions(guide.fromRotation, guide.toRotation, progress);
      if (guide.elapsed >= guide.duration) this.finishGuide(guide);
      return;
    }
    if (!this.following) return;
    const interval = this.interval = this.companionFlight ? FLIGHT_STEP : WALK_STEP;
    this.accumulator += step;
    const ticks = Math.floor((this.accumulator + 1e-10) / interval);
    this.accumulator = Math.max(0, this.accumulator - ticks * interval);
    for (let i = 0; i < ticks; i++) {
      this.previousFeet.copy(this.feet);
      this.interpolating = true;
      if (this.companionFlight) {
        this.updateCompanionFlight(this.companionFlight, interval);
        // Keep XZ fixed for the whole touchdown frame. A held stick becomes
        // live again on the next display frame.
        if (!this.companionFlight) {
          this.interpolating = false;
          break;
        }
        continue;
      }
      if (!this.jumping) this.energy = Math.min(1, this.energy + interval/STAMINA_REFILL_SECONDS);
      this.updateMovement(interval);
      this.stepGravity(interval);
      if (!this.jumping && this.telemetry.speed > .1 && !this.dodgeTime) {
        this.telemetry.walked! += this.telemetry.speed * interval;
      }
    }
    this.telemetry.mounted = this.mounted;
    this.telemetry.surface = this.travelSurface();
    this.updateFollowCamera(step);
  }

  private travelSurface(): TravelSurface {
    if (this.sanctuaryConfig) return 'stone';
    const {x,y,z} = this.feet;
    if (bridgeFloor(x,z) !== undefined || onHarborDeck(x,z) || lodgeFloor(x,z) !== undefined) return 'timber';
    if (this.inWater || (this.gliding && y-this.flightMotion.pose.height <= waterSurfaceAt(x,z)+.06)) return 'water';
    if (z < -485 || y-this.flightMotion.pose.height > 112) return 'snow';
    if ((x > 340 && x < 500 && z > 43 && z < 215)
        || y-this.flightMotion.pose.height < WATER_LEVEL + 1.1) return 'sand';
    if (settlementAt(x,z) || windDeck(x,z) !== undefined || strongholdFloor(x,z) !== undefined) return 'stone';
    return 'grass';
  }

  private flightLandingHeight(x: number, z: number): number | null {
    if (!this.isFree(x, z)) return null;
    if (this.sanctuaryConfig) {
      if (this.sanctuaryConfig.isWalkable && !this.sanctuaryConfig.isWalkable(x, z)) return null;
      return this.sanctuaryConfig.heightAt(x, z);
    }
    if (underLodge(x,z) || insideHall(x,z) || this.flightRoof(x,z,BODY_RADIUS)>-Infinity) return null;
    const height = this.outdoorFooting(x, z);
    if (height < waterSurfaceAt(x, z) + 0.29) return null;
    // A ledge may be flat underneath a buttress. Leave room for the
    // companion on either side and for the last metre of descent.
    if (this.rockSurface) {
      const crest = Math.max(this.rockSurface(x+.82,z), this.rockSurface(x-.82,z),
        this.rockSurface(x,z+.82), this.rockSurface(x,z-.82));
      if (crest > height + .67) return null;
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (Math.abs(this.outdoorFooting(x + dx, z + dz) - height) > MAX_LANDING_GRADE) return null;
    }
    return height;
  }

  private requiredFlightLift(from: THREE.Vector3, to: THREE.Vector3, distance: number): number {
    const segments = Math.ceil(distance);
    let lift = Math.min(7.9, 5.2 + distance * 0.06);
    if (this.sanctuaryConfig) {
      const cap = this.sanctuaryConfig.ceilingY !== undefined
        ? Math.max(2.6, this.sanctuaryConfig.ceilingY - Math.max(from.y, to.y) - 2.2)
        : 7.4;
      return Math.min(lift, cap);
    }
    for (let i = 1; i < segments; i += 1) {
      const along = i / segments;
      const x = THREE.MathUtils.lerp(from.x, to.x, along);
      const z = THREE.MathUtils.lerp(from.z, to.z, along);
      const ground = this.flightFloor(x, z);
      let clearance = Math.max(ground, this.flightRoof(x,z,BODY_RADIUS));
      if (underLodge(x,z) || hitsMarket(x,z,BODY_RADIUS) || hitsHighCastle(x,z,BODY_RADIUS) || hitsStronghold(x,z,BODY_RADIUS) || insideHall(x,z) || hitsHeroStructure(x,z,BODY_RADIUS)) return Infinity;
      for (const obstacle of this.activeExclusions()) {
        if ((x - obstacle.x) ** 2 + (z - obstacle.z) ** 2 >= (obstacle.radius + BODY_RADIUS) ** 2) continue;
        // Landmarks have a wide footprint that also reserves their airspace.
        // Narrow world collision circles are residents or camp roofs.
        if (obstacle.radius > 8) return Infinity;
        clearance = Math.max(clearance, obstacle.top ?? this.outdoorFooting(obstacle.x, obstacle.z) + (obstacle.radius > 1 ? 7 : 3.6));
      }
      const baseline = THREE.MathUtils.lerp(from.y, to.y, along);
      lift = Math.max(lift, (clearance - baseline) / Math.sin(Math.PI * along) + 0.8);
    }
    return lift;
  }

  private updateCompanionFlight(flight: CompanionFlight, dt: number): void {
    if (flight.glide) return this.updateGlide(flight, dt);
    flight.elapsed = Math.min(flight.duration, flight.elapsed + dt);
    const along = THREE.MathUtils.smoothstep(flight.elapsed, 0, flight.duration);
    const oldY = this.feet.y;
    this.feet.lerpVectors(flight.from, flight.to, along);
    this.feet.y += flight.lift * Math.sin(Math.PI * along);
    this.telemetry.climb = THREE.MathUtils.clamp((this.feet.y - oldY) / (dt * 12), -1, 1);
    if (flight.elapsed >= flight.duration) {
      this.companionFlight = null;
      this.telemetry.flying = false;
      this.telemetry.climb = 0;
    }
  }

  private finishGuide(guide: Guide): void {
    this.camera.position.copy(guide.to);
    this.camera.quaternion.copy(guide.toRotation);
    this.guide = null;
    this.telemetry.flying = false;
  }

  private moveAxes() {
    const x = this.touchMove.x
      + Number(this.keys.has(this.bindings.right) || this.keys.has('arrowright'))
      - Number(this.keys.has(this.bindings.left) || this.keys.has('arrowleft'));
    const z = this.touchMove.y
      + Number(this.keys.has(this.bindings.forward) || this.keys.has('arrowup'))
      - Number(this.keys.has(this.bindings.back) || this.keys.has('arrowdown'));
    return { x, z };
  }

  private updateMovement(dt: number): void {
    const {x,z} = this.moveAxes();
    const length = Math.hypot(x, z);
    const sprint = this.touchSprint || this.keys.has(this.bindings.sprint);
    const gScale = this.sanctuaryConfig?.gravityScale ?? 1;
    this.floatPhase += dt * (gScale < 0.9 ? 1.45 : 1);
    const dreamSpeedBoost = gScale < 0.9 ? 1.14 : 1;
    const footSpeed = (sprint ? RUN_SPEED : WALK_SPEED) * (this.assistedStride ? 1.42 : 1);
    const onLand = (this.mounted ? (sprint ? 15.6 : 12.3) : footSpeed) * this.speedMultiplier * dreamSpeedBoost;
    const swimming = THREE.MathUtils.smoothstep(this.immersion, .12, 1.18);
    const speed = THREE.MathUtils.lerp(onLand, sprint ? 4.35 : 3.05, swimming) / Math.max(1, length);
    const sine = Math.sin(this.orbitYaw);
    const cosine = Math.cos(this.orbitYaw);
    this.desiredVelocity.set((x * cosine - z * sine) * speed, 0, (-x * sine - z * cosine) * speed);
    const responsiveness = gScale < 0.9 ? (length > 0 ? 7.5 : 6.2) : (length > 0 ? 16 : 24);
    const dodging = this.dodgeTime > 0;
    if (dodging) this.velocity.copy(this.dodgeDirection).multiplyScalar(DODGE_SPEED * Math.min(1, this.dodgeTime / dt));
    else this.velocity.lerp(this.desiredVelocity, this.reducedMotion ? 1 : 1 - Math.exp(-dt * responsiveness));
    this.dodgeTime = this.dodgeTime <= dt + 1e-9 ? 0 : this.dodgeTime - dt;
    this.telemetry.dodgeProgress = dodging ? 1 - this.dodgeTime / DODGE_DURATION : 0;
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);

    const oldX = this.feet.x;
    const oldZ = this.feet.z;
    // At riding speed a long frame can cross both sides of a thin wall.
    // Subdivide actual travel, including the two slide axes, not the clock.
    const travel = Math.hypot(this.velocity.x,this.velocity.z)*dt;
    const count = Math.min(32, Math.max(1,Math.ceil(travel/.32)));
    const stepX = this.velocity.x * dt/count;
    const stepZ = this.velocity.z * dt/count;
    for (let i=0; i<count && travel>.0001; i++) {
      const px=this.feet.x,pz=this.feet.z;
      if (this.walkTo(px+stepX,pz+stepZ) || this.slideAlongFooting(stepX,stepZ)) continue;
      if (Math.abs(stepX)>.0001) this.walkTo(px+stepX,pz);
      if (Math.abs(stepZ)>.0001) this.walkTo(this.feet.x,pz+stepZ);
      if (this.feet.x===px && this.feet.z===pz) break;
    }

    // Do not carry the 18 m/s dodge impulse into ordinary walking. The
    // old exponential tail made the stop position depend on the frame rate.
    if (dodging && !this.dodgeTime) this.velocity.set(0, 0, 0);
    const dx = this.feet.x - oldX;
    const dz = this.feet.z - oldZ;
    const distance = Math.hypot(dx, dz);
    this.telemetry.speed = distance / dt;
    this.telemetry.boosting = (dodging || (sprint && length > 0)) && this.telemetry.speed > 0.25;
    this.telemetry.strafe = distance > 0 ? THREE.MathUtils.clamp(x, -1, 1) : 0;
    this.telemetry.yawRate = 0;
    if (distance < 0.001) return;
    const targetYaw = Math.atan2(-dx, -dz);
    const turned = turnDelta(this.facingYaw, targetYaw) * (this.reducedMotion ? 1 : 1 - Math.exp(-dt * 18));
    this.facingYaw = turnDelta(0, this.facingYaw + turned);
    this.telemetry.yawRate = turned / dt;
  }

  private slideAlongFooting(dx: number, dz: number): boolean {
    if (this.sanctuaryConfig) return false;
    // At the quadrant of a round pier both axis-only steps may point inside.
    // Preserve only the tangential part of the actual input. Test the result
    // against the full height, water, wall and neighbour checks as usual.
    for (const obstacle of this.exclusions) {
      if(obstacle.lodge) continue;
      const nx = this.feet.x - obstacle.x, nz = this.feet.z - obstacle.z;
      if ((nx + dx) ** 2 + (nz + dz) ** 2 >= (obstacle.radius + BODY_RADIUS) ** 2) continue;
      const normal = (nx * dx + nz * dz) / Math.max(1e-8, nx * nx + nz * nz);
      if (normal >= 0) continue;
      const tx = dx - normal * nx, tz = dz - normal * nz;
      if (tx * tx + tz * tz < 1e-8) continue;
      if (this.walkTo(this.feet.x + tx, this.feet.z + tz)) return true;
    }
    return false;
  }

  private walkTo(x: number, z: number): boolean {
    const heightProbe = (this.jumping || this.elevated || this.inWater) ? this.feet.y + .2 : undefined;
    if (!this.isFree(x, z, this.sanctuaryConfig, heightProbe)) return false;
    if (this.sanctuaryConfig) {
      if (this.sanctuaryConfig.isWalkable && !this.sanctuaryConfig.isWalkable(x, z)) return false;
      const height = this.sanctuaryConfig.heightAt(x, z);
      const distance = Math.hypot(x - this.feet.x, z - this.feet.z);
      if (Math.abs(height - this.feet.y) > distance * 1.45 + 0.35) return false;
      this.feet.set(x, height, z);
      return true;
    }
    const distance = Math.hypot(x - this.feet.x, z - this.feet.z);
    // A slow walk or a high refresh rate must still clear one real riser.
    const step = Math.max(distance * 1.3 + .045, settlementAt(x,z) ? .225 : 0);
    const water = waterSurfaceAt(x,z);
    const footing = this.outdoorFooting(x,z);
    let height = footing;
    // Blend from the rendered bed into the analytic walking surface. A hard
    // switch at the waterline used to turn a few cm of sand into a wall.
    if (this.jumping || this.elevated || this.inWater || footing < water + 1.1) {
      const bed = this.contactGround(x,z,this.feet.y);
      height = this.jumping || this.elevated || this.inWater ? bed :
        THREE.MathUtils.lerp(bed,footing,THREE.MathUtils.smoothstep(footing-water,.3,1.1));
      if (height < water + .04) {
        if (this.mounted || this.dodgeTime > 0) return false;
        height = Math.max(height, water - FLOAT_DEPTH);
      }
    }
    if (this.elevated) height = this.touchdown(x,z,this.feet.y);
    if (height > this.feet.y + step) return false;
    if (this.jumping) {
      this.feet.x = x;
      this.feet.z = z;
      return true;
    }
    const wet = Math.min(footing,height) < water + .04;
    if (!this.inWater && !this.elevated && !this.saveOnBank && (wet || height < this.feet.y - step)) {
      this.entryBank.copy(this.feet);
      if (wet) this.saveOnBank = true;
    }
    if (height < this.feet.y - step && !this.mounted) {
      this.verticalSpeed = 0;
      this.elevated = false;
      this.feet.x = x;
      this.feet.z = z;
      return true;
    }
    this.feet.set(x, height, z);
    if (this.saveOnBank && !wet && this.isFree(x,z)) {
      this.saveOnBank=false;
      this.elevated=false;
    }
    return true;
  }

  clearBattleView(from:THREE.Vector3,to:THREE.Vector3,extent:number):boolean {
    // The head and wings can be behind a marker even when the centre ray is clear.
    // Grow the tested cross-section towards the actor. Keep walker clearance intact.
    const count=Math.max(1, Math.ceil(from.distanceTo(to)/1.3));
    for(let i=0;i<=count;i++){
      const t=i/count;
      const x=THREE.MathUtils.lerp(from.x,to.x,t);
      const z=THREE.MathUtils.lerp(from.z,to.z,t);
      const y=THREE.MathUtils.lerp(from.y,to.y,t);
      const radius = Math.max(BODY_RADIUS, extent * t);
      if(y<this.sampleVisualGround(x,z)+.65 || !this.isFree(x,z,this.sanctuaryConfig,y,radius)) return false;
    }
    return true;
  }

  private isFree(x: number, z: number, stage = this.sanctuaryConfig, eyeY?: number, clearance = BODY_RADIUS, entryLens = false): boolean {
    if (!stage && blockedInWindCity(x,z,clearance,eyeY)) return false;
    if (!stage && this.groveTop && (eyeY === undefined || this.jumping || this.inWater)) {
      const top=this.groveTop(x,z,clearance);
      if(top!==-Infinity && (eyeY===undefined || eyeY<top+clearance)) return false;
    }
    if (!stage && this.rockSurface) {
      const rock = this.rockSurface(x,z);
      if (rock > -Infinity && rock > (eyeY ?? (this.outdoorFooting(x,z) + .38))) return false;
    }
    const airborne = !stage && (this.gliding || this.elevated) && eyeY!==undefined;
    if (airborne) {
      const margin = this.gliding ? clearance : 0;
      if(eyeY <= this.flightRoof(x,z,margin)+margin) return false;
    } else if (!stage && (hitsLodge(x,z,clearance,eyeY) || hitsStronghold(x, z, clearance, eyeY)
      || hitsMarket(x,z,clearance,eyeY) || blocksWalkingCitizen(x,z,clearance,eyeY)
      || hitsHighCastle(x,z,clearance,eyeY))) return false;
    if (!stage && hitsBridgeRail(x, z, clearance, eyeY)) return false;
    if (!stage && !airborne && hitsHeroStructure(x, z, clearance)) return false;
    if (!stage && hitsLakeStructure(x, z, clearance, eyeY)) return false;
    const bounds = stage ? stage.bounds : CRUISE.bounds;
    const maxZ = entryLens && stage?.entryLensZ
      ? THREE.MathUtils.lerp(stage.entryLensZ, bounds.maxZ, THREE.MathUtils.smoothstep(Math.abs(x), .9, 3.6))
      : bounds.maxZ;
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > maxZ) return false;
    const checkExclusion = (exclusion: Exclusion): boolean => {
      const dx = x - exclusion.x;
      const dz = z - exclusion.z;
      if (exclusion.gate && !exclusion.gate.visible) return true;
      if (eyeY !== undefined && exclusion.top !== undefined && eyeY > exclusion.top+clearance) return true;
      // Actual walls, openings and furnishings were checked in local space
      // above. Keep the outer circle only for planning a detour.
      if (exclusion.lodge) return true;
      if (exclusion.footing) {
        const gapX=Math.max(0,Math.abs(dx)-exclusion.footing.halfX);
        const gapZ=Math.max(0,Math.abs(dz)-exclusion.footing.halfZ);
        if(gapX*gapX+gapZ*gapZ<clearance*clearance &&
            !(airborne && !exclusion.gate && eyeY>this.obstacleCrown(exclusion)+clearance))return false;
        return true;
      }
      let radius = exclusion.radius;
      if (eyeY !== undefined && exclusion.coping) {
        const { y, radius: top } = exclusion.coping;
        radius = THREE.MathUtils.lerp(radius, top, THREE.MathUtils.smoothstep(eyeY, y-1.4, y+.35));
      }
      if (dx * dx + dz * dz >= (radius + clearance) ** 2) return true;
      if (eyeY !== undefined && !stage && this.rockFootprints.has(exclusion)) return true;
      // The round footings of procedural landmarks are ground obstacles.
      // Old checkpoints and markers without a mesh height have finite crowns.
      if (airborne && exclusion.top===undefined) {
        if (this.elevated && exclusion.coping && eyeY > exclusion.coping.y) return true;
        if (eyeY > this.obstacleCrown(exclusion,radius)+clearance) return true;
      }
      return false;
    };
    if (stage) {
      for (const exclusion of this.sanctuaryExclusions) {
        if (!checkExclusion(exclusion)) return false;
      }
      return true;
    }
    const minU = Math.floor((x - clearance) / 16), maxU = Math.floor((x + clearance) / 16);
    const minV = Math.floor((z - clearance) / 16), maxV = Math.floor((z + clearance) / 16);
    for (let u = minU; u <= maxU; u++) {
      for (let v = minV; v <= maxV; v++) {
        const cell = this.exclusionGrid.get(2048 * u + v);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          if (!checkExclusion(cell[i])) return false;
        }
      }
    }
    return true;
  }

  private putFeetOnLand(x: number, z: number): void {
    this.verticalSpeed = null;
    this.elevated = false;
    this.saveOnBank = false;
    this.findLanding(x, z, this.sanctuaryConfig, this.feet);
  }

  /** Resolve the same outdoor fallback for autosaves and exits without moving the player. */
  outdoorLanding(x: number, z: number, yaw: number) {
    const point = new THREE.Vector3();
    return this.findLanding(x, z, null, point) ? { x: point.x, z: point.z, yaw } : null;
  }

  private findLanding(x: number, z: number, stage: SanctuaryTravelConfig | null, result: THREE.Vector3): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const { minX, maxX, minZ, maxZ } = stage ? stage.bounds : CRUISE.bounds;
    const startX = THREE.MathUtils.clamp(x, minX, maxX);
    const startZ = THREE.MathUtils.clamp(z, minZ, maxZ);
    if (this.tryPlace(startX, startZ, stage, result)) return true;
    for (let radius = 1.5; radius <= (stage ? 12 : 60); radius += stage ? 1.5 : 3) {
      for (let direction = 0; direction < 12; direction++) {
        const angle = direction * (FULL_TURN / 12);
        if (this.tryPlace(startX + Math.cos(angle) * radius, startZ + Math.sin(angle) * radius, stage, result)) return true;
      }
    }
    return false;
  }

  private tryPlace(x: number, z: number, stage = this.sanctuaryConfig, result = this.feet): boolean {
    if (!this.isFree(x, z, stage)) return false;
    if (stage) {
      if (stage.isWalkable && !stage.isWalkable(x, z)) return false;
      result.set(x, stage.heightAt(x, z), z);
      return true;
    }
    const height = this.outdoorFooting(x, z);
    if (height < waterSurfaceAt(x, z) + 0.04) return false;
    result.set(x, height, z);
    return true;
  }

  private updateFollowCamera(dt: number, snap = false): void {
    const pose = this.flightMotion.pose;
    this.lens.frame(this.camera, dt, pose, this.telemetry.speed, this.reducedMotion);
    this.getVisualPlayerPosition(this.pivot);
    this.pivot.y += EYE_HEIGHT + (this.mounted ? 0.54 : 0) + this.immersion * .55;
    const sine = Math.sin(this.orbitYaw);
    const cosine = Math.cos(this.orbitYaw);
    // Restore exactly the selected walking distance after dismounting.
    if (this.phoneView) {
      const extra = this.companionFlight ? (this.gliding && !this.reducedMotion ? 0 : 1.56) : this.mounted ? .98 : 0;
      this.ridingOffset = THREE.MathUtils.lerp(this.ridingOffset, extra,
        this.reducedMotion || snap ? 1 : 1 - Math.exp(-dt * 5));
    }
    const nearbyHouse = !this.sanctuaryConfig && nearLodge(this.feet.x,this.feet.z,18);
    const cottage = nearbyHouse && (lodgeApproach(this.feet.x,this.feet.z) ?? nearbyHouse);
    // Approach the opening before the lintel intersects the boom. Keep a
    // centred sightline through the jambs while the traveller is facing in.
    // The user's zoom and angle are restored as the steps recede.
    let entry = 0, doorSide = 0;
    if (cottage && !this.companionFlight && !this.mounted) {
      const dx = this.feet.x - cottage.x, dz = this.feet.z - cottage.z;
      doorSide = dx*cottage.c - dz*cottage.s;
      const inward = dx*cottage.s + dz*cottage.c;
      const normal = sine*cottage.s + cosine*cottage.c;
      const opening = 1 - THREE.MathUtils.smoothstep(Math.abs(doorSide), .68, 1.68);
      entry = opening * THREE.MathUtils.smoothstep(normal, .72, .985) *
        (1-THREE.MathUtils.smoothstep(inward, cottage.d+.35, cottage.d+6.2)) *
        THREE.MathUtils.smoothstep(inward, -cottage.d-.95, -cottage.d+.34);
    }
    // Long scenic views ease back to walking distance on departure.
    // Reversing direction should never push the camera out again.
    const view=this.arrivalView;
    if (view?.departure) {
      // Frame the bay until the first steps. Follow distance travelled, so
      // standing still never starts a cutscene or takes over the controls.
      const exit = view.departure;
      const moved = Math.hypot(view.x-this.feet.x, view.z-this.feet.z);
      exit.progress = Math.max(exit.progress, THREE.MathUtils.smoothstep(moved, 1, 11));
      this.zoom = THREE.MathUtils.lerp(view.appliedZoom, view.zoom, exit.progress);
      if (this.tilt === view.appliedTilt) {
        this.tilt = view.appliedTilt = THREE.MathUtils.lerp(exit.initialTilt, view.tilt, exit.progress);
      }
      if (exit.progress === 1) this.arrivalView = null;
    } else if (view && view.appliedZoom > MAX_CAMERA_DISTANCE) {
      const moved=Math.hypot(view.x-this.feet.x,view.z-this.feet.z);
      const t=THREE.MathUtils.smoothstep(moved,1.5,13);
      this.zoom=Math.min(this.zoom,THREE.MathUtils.lerp(view.appliedZoom,view.zoom,t));
    }
    const reach = THREE.MathUtils.lerp(this.zoom + this.ridingOffset + this.lens.extension, Math.min(this.zoom, 5.38), entry);
    const pitch = THREE.MathUtils.lerp(this.tilt + this.lens.elevation, .038, entry);
    const horizontal = reach * Math.cos(pitch);
    const shoulder = (this.phoneView ? .38 : CAMERA_SHOULDER) * Math.min(1, this.camera.aspect) * (1-entry);
    const verticalOffset = Math.max(-0.55, Math.sin(pitch) * reach);
    this.cameraOffset.set(sine * horizontal + cosine * shoulder, verticalOffset,
      cosine * horizontal - sine * shoulder);
    if (entry > 0 && cottage) {
      // The player may enter slightly off centre. Keep both endpoints of
      // the boom inside the opening instead of snapping at a side jamb.
      const side = doorSide + this.cameraOffset.x*cottage.c - this.cameraOffset.z*cottage.s;
      const adjust = (THREE.MathUtils.clamp(side, -.48, .48) - side) * (1 - (1 - entry) ** 3);
      this.cameraOffset.x += adjust * cottage.c;
      this.cameraOffset.z -= adjust * cottage.s;
    }
    const skyTiltLift = pitch < 0 ? -Math.sin(pitch) * (reach * 0.88 + LOOK_AHEAD) : 0;
    this.lookGoal.set(
      this.pivot.x - sine * LOOK_AHEAD,
      this.pivot.y + LOOK_LIFT + skyTiltLift - .58 * entry,
      this.pivot.z - cosine * LOOK_AHEAD,
    );
    let armFraction = 1;
    // Four long probes used to skip a thin jamb or a narrow drum when the
    // camera was well behind the player. Keep the denser test local.
    const masonry = cottage || (!this.sanctuaryConfig && (this.feet.z < -180 || this.feet.z > 470 || settlementAt(this.feet.x,this.feet.z,12) || nearStronghold(this.feet.x,this.feet.z)));
    const nearGate = !!this.sanctuaryConfig && Math.abs(this.feet.z)>this.sanctuaryConfig.bounds.maxZ-reach-4;
    const probes = masonry || nearGate ? Math.ceil(reach/.6) : 4;
    for (let i = 1; i <= probes; i++) {
      const fraction = i / probes;
      if (!this.cameraPathBlocked(fraction)) continue;
      let clear = (i - 1) / probes;
      let blocked = fraction;
      for (let probe = 0; probe < 3; probe++) {
        const middle = (clear + blocked) / 2;
        if (this.cameraPathBlocked(middle)) blocked = middle;
        else clear = middle;
      }
      armFraction = masonry ? Math.max(.025,clear) : Math.max(0.08, clear);
      break;
    }
    // A single collision ray has a discontinuity at the tangent of a
    // narrow post. Begin smoothly shortening the boom before that tangent.
    if (nearGate) armFraction=Math.min(armFraction,this.gateArmLimit());
    if (!this.sanctuaryConfig && this.trunkLimit) {
      armFraction = Math.min(armFraction, this.trunkLimit(this.pivot, this.cameraOffset));
    }
    const obstructed = armFraction < 1;
    armFraction = this.lens.clearance(armFraction, dt, snap || this.reducedMotion);
    this.lookGoal.x += cosine * shoulder * armFraction;
    this.lookGoal.z -= sine * shoulder * armFraction;
    this.cameraGoal.copy(this.pivot).addScaledVector(this.cameraOffset, armFraction);
    if (armFraction < 1) {
      // Recede along the shoulder arm. A constant-radius vertical lift
      // turned every close wall into a nearly vertical view of the boots.
      const viewDistance = Math.min(reach, COLLISION_CAMERA_DISTANCE);
      const verticalRoom = Math.sqrt(Math.max(0, viewDistance ** 2 - (horizontal * armFraction) ** 2));
      // Near the portal the square-root lift has an infinite slope as
      // the lens crosses the collision radius. Match the free camera at
      // full extension and ease into the high part of the arc instead.
      const lift = nearGate && this.phoneView
        ? THREE.MathUtils.lerp(viewDistance, verticalOffset, armFraction*armFraction)
        : this.sanctuaryConfig ? verticalRoom : Math.min(verticalRoom, 0.64 + 0.37*horizontal*armFraction);
      this.cameraGoal.y = Math.max(this.cameraGoal.y, this.pivot.y + lift);
      if (!this.sanctuaryConfig) {
        // With very little room behind the larger traveller, look past
        // the head. Keep the camera itself on the collision-tested arm.
        const close = 1 - THREE.MathUtils.smoothstep(horizontal*armFraction, .84, 3.35);
        const squeezed = 1 - THREE.MathUtils.smoothstep(armFraction, .52, 1);
        this.lookGoal.y += 1.19*close*squeezed*(1-entry) - .46*(1-armFraction);
      }
      else if (this.phoneView) this.lookGoal.y -= .72*(1-armFraction);
    }
    if (!this.companionFlight) {
      // An eye-height collision ray can clear a slope while the line to the boots is still blocked.
      const bootHeight = this.pivot.y - EYE_HEIGHT + 0.08 + this.immersion * .45;
      let neededY = this.cameraGoal.y;
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const x = THREE.MathUtils.lerp(this.feet.x, this.cameraGoal.x, t);
        const z = THREE.MathUtils.lerp(this.feet.z, this.cameraGoal.z, t);
        const obstruction = this.sampleVisualGround(x, z) + 0.11;
        neededY = Math.max(neededY, bootHeight + (obstruction - bootHeight) / t);
      }
      this.cameraGoal.y = Math.max(this.cameraGoal.y, Math.min(neededY, this.pivot.y + reach * 0.79));
    }
    if (this.sanctuaryConfig?.ceilingY !== undefined) {
      this.cameraGoal.y = Math.min(this.cameraGoal.y, this.sanctuaryConfig.ceilingY - 0.8);
    }
    // A clearance lift can push the lens into the curved underside of
    // the entrance arch even if the initial arm probe was clear.
    const roof=this.sanctuaryConfig?.blocksCamera;
    if (nearGate && roof?.(this.cameraGoal)) {
      let lo=0,hi=1;
      this.cameraOffset.subVectors(this.cameraGoal,this.pivot);
      for(let j=0;j<7;j++){
        const t=(lo+hi)*.5;
        this.cameraGoal.copy(this.pivot).addScaledVector(this.cameraOffset,t);
        if(roof(this.cameraGoal))hi=t;else lo=t;
      }
      this.cameraGoal.copy(this.pivot).addScaledVector(this.cameraOffset,lo);
      if(this.phoneView) this.lookGoal.y -= 1.2 * (1-lo);
    }
    const farFromWalker = this.camera.position.distanceToSquared(this.pivot) > (Math.max(MAX_CAMERA_DISTANCE, reach) + 10) ** 2;
    const instant = this.reducedMotion || snap || farFromWalker;
    this.lens.follow(this.followPivot, this.pivot, dt, instant, this.gliding);
    this.previousLens.copy(this.camera.position);
    // Solve translation independently of user rotation. At 20 Hz pointer
    // delivery the chase still advances every displayed frame.
    this.camera.position.copy(this.cameraGoal);
    this.look.copy(this.lookGoal);
    if (!instant && !nearGate) {
      const lag = THREE.MathUtils.smoothstep(armFraction, .15, .84);
      this.camera.position.addScaledVector(this.followPivot, lag).addScaledVector(this.pivot,-lag);
      this.look.addScaledVector(this.followPivot, lag).addScaledVector(this.pivot,-lag);
    }
    // A damped arm can still overlap a post before it has fully compressed.
    // Backtrack the swept lens to the last clear point on that frame.
    if (!instant && (obstructed || armFraction < 1 || this.touchTurn) && this.lensBlocked(this.camera.position)) {
      const priorClear = !this.lensBlocked(this.previousLens);
      this.cameraGoal.copy(this.camera.position);
      const origin = priorClear ? this.previousLens : this.pivot;
      let lo = 0, hi = 1;
      for (let i=0; i<7; i++) {
        const t = (lo+hi)/2;
        this.camera.position.lerpVectors(origin, this.cameraGoal, t);
        if (this.lensBlocked(this.camera.position)) hi = t;
        else lo = t;
      }
      this.camera.position.lerpVectors(origin, this.cameraGoal,lo);
    }
    this.touchTurn = false;
    this.camera.position.y = Math.max(this.camera.position.y, this.cameraFloor(this.camera.position));
    if (this.sanctuaryConfig?.ceilingY !== undefined) {
      this.camera.position.y = Math.min(this.camera.position.y, this.sanctuaryConfig.ceilingY - 0.6);
    }
    // Retest the actual, lifted and damped arm. It can cross an arch even
    // when both the original ray and the destination are clear.
    if (masonry) {
      this.cameraOffset.subVectors(this.camera.position,this.pivot);
      const n = Math.ceil(this.cameraOffset.length()/.56);
      for (let i=1;i<=n;i++) {
        const t=i/n;
        const x=this.pivot.x+this.cameraOffset.x*t, z=this.pivot.z+this.cameraOffset.z*t;
        const y=this.pivot.y+this.cameraOffset.y*t;
        if (this.gliding || this.elevated ? y <= this.flightRoof(x,z,.17)+.17 :
            (cottage && hitsLodge(x,z,.17,y)) || hitsStronghold(x,z,.17,y) || hitsMarket(x,z,.17,y)
            || hitsHighCastle(x,z,.17,y) || hitsHeroStructure(x,z,.17)) {
          this.camera.position.copy(this.pivot).addScaledVector(this.cameraOffset,Math.max(.02,(i-1)/n));
          break;
        }
      }
    }
    this.camera.lookAt(this.look);
    this.lens.orient(this.camera);
  }

  private lensBlocked(point: THREE.Vector3) {
    return this.sanctuaryConfig?.blocksCamera?.(point) ||
      !this.isFree(point.x,point.z,this.sanctuaryConfig,point.y,.17,this.phoneView);
  }

  private gateArmLimit(): number {
    const {x,y,z}=this.cameraOffset;
    const length=Math.sqrt(x*x+z*z);
    let fraction=1;
    for(const post of this.sanctuaryExclusions){
      if(!post.gate?.visible)continue;
      const dx=post.x-this.pivot.x,dz=post.z-this.pivot.z;
      const along=(dx*x+dz*z)/length;
      if(along<=0||along>length+1.1)continue;
      const lateral=Math.abs(dx*z-dz*x)/length;
      const clearance=post.radius+BODY_RADIUS;
      const space=clearance+1.17;
      if(lateral>=space)continue;
      const eye=this.pivot.y+y*Math.max(0,along-clearance)/length;
      const above=THREE.MathUtils.smoothstep(eye,(post.top??0)+.45,(post.top??0)+1.3);
      const weight=THREE.MathUtils.smoothstep(lateral,clearance,space);
      const limit=Math.max(.08,(along-clearance-.06)/length);
      fraction=Math.min(fraction,THREE.MathUtils.lerp(limit,1,Math.max(weight,above)));
    }
    return fraction;
  }

  private cameraPathBlocked(fraction: number): boolean {
    this.cameraGoal.copy(this.pivot).addScaledVector(this.cameraOffset, fraction);
    if (this.sanctuaryConfig?.blocksCamera?.(this.cameraGoal)) return true;
    if (!this.isFree(this.cameraGoal.x, this.cameraGoal.z, this.sanctuaryConfig, this.cameraGoal.y, BODY_RADIUS, this.phoneView)) return true;
    // Grass clearance belongs at the lens. Let the existing elevation solver
    // lift the arm over a slope before compressing it into the player's head.
    const allowance = this.sanctuaryConfig ? 0 : .54 + fraction*(this.zoom+this.ridingOffset)*.28;
    return this.cameraGoal.y + allowance < this.cameraFloor(this.cameraGoal);
  }

  private cameraFloor(point: THREE.Vector3): number {
    if (this.sanctuaryConfig) return this.sanctuaryConfig.heightAt(point.x, point.z) + 0.48;
    return Math.max(waterSurfaceAt(point.x, point.z) + 0.44, this.contactGround(point.x, point.z, this.pivot.y) + 1.05);
  }

  releaseControls(): void {
    this.clearInput();
  }

  private clearInput(preserveTouchMovement = false): void {
    this.touchClimbing = false;
    this.touchDiving = false;
    this.keys.clear();
    if (!preserveTouchMovement) {
      this.touchMove.set(0, 0);
      this.touchSprint = false;
    }
    this.velocity.set(0, 0, 0);
    this.desiredVelocity.set(0, 0, 0);
    this.dodgeTime = 0;
    this.telemetry.dodgeProgress = 0;
    this.telemetry.speed = 0;
    this.telemetry.boosting = false;
    this.telemetry.strafe = 0;
    this.telemetry.yawRate = 0;
    const pointer = this.pointer;
    const second = this.pinch?.id;
    this.pointer = null;
    this.pinch = null;
    this.touchPointer = false;
    this.touchTurn = false;
    if (second !== undefined && this.dom.hasPointerCapture(second)) this.dom.releasePointerCapture(second);
    if (pointer !== null && this.dom.hasPointerCapture(pointer)) this.dom.releasePointerCapture(pointer);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || this.inputLocked || event.defaultPrevented || event.altKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable],[role="slider"]')) return;
    const key = event.key.toLowerCase();
    if ((key === ' ' || key === 'enter') && event.target instanceof HTMLElement && event.target.closest('button')) return;
    if (this.gliding && (key === 'control' || (!event.ctrlKey && key === this.bindings.dodge))) {
      if (!this.landing) this.keys.add(key);
      if (key !== 'control') event.preventDefault();
      return;
    }
    if (event.ctrlKey) return;
    if ((key === ' ' || event.code === 'Space') && this.gliding) {
      event.preventDefault();
      if (!this.landing) this.keys.add(' ');
      return;
    }
    if (key === this.bindings.sprint) {
      this.keys.add(key);
      return;
    }
    if (!ARROW_KEYS.has(key) && key !== this.bindings.forward && key !== this.bindings.back && key !== this.bindings.left && key !== this.bindings.right) return;
    this.keys.add(key);
    this.resumeFollow();
    event.preventDefault();
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') this.keys.delete(' ');
    this.keys.delete(event.key.toLowerCase());
  };

  private onBlur = (): void => {
    this.cancelCompanionFlight();
    this.clearInput();
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled || this.inputLocked || event.button !== 0) return;
    if (this.pointer !== null) {
      // The movement stick and HUD live outside the canvas, so only two
      // touches on open scenery participate in a pinch.
      if (this.touchPointer && !this.pinch && event.pointerType === 'touch' && event.pointerId !== this.pointer) {
        const x=event.clientX,y=event.clientY;
        this.pinch={id:event.pointerId,x,y,zoom:this.zoom,
          span:Math.max(24,Math.hypot(x-this.lastPointerX,y-this.lastPointerY))};
        this.dom.setPointerCapture(event.pointerId);
      }
      return;
    }
    this.touchPointer = event.pointerType === 'touch';
    this.pointer = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.dragging = false;
    this.dom.setPointerCapture(event.pointerId);
  };

  private changeDistance(value:number,minimum:number) {
    this.arrivalView=null;
    // A pinch starting from a wide arrival should ease in from its
    // current distance, even when it exceeds the regular wheel limit.
    this.zoom=THREE.MathUtils.clamp(value,minimum,Math.max(this.zoom,MAX_CAMERA_DISTANCE));
  }

  private onPointerMove = (event: PointerEvent): void => {
    const pinch=this.pinch;
    if(pinch){
      if(event.pointerId===this.pointer){
        this.lastPointerX=event.clientX;
        this.lastPointerY=event.clientY;
      }else if(event.pointerId===pinch.id){
        pinch.x=event.clientX;
        pinch.y=event.clientY;
      }else return;
      const span=Math.max(24,Math.hypot(pinch.x-this.lastPointerX,pinch.y-this.lastPointerY));
      this.resumeFollow();
      this.changeDistance(pinch.zoom*pinch.span/span,5.65);
      this.touchTurn=true;
      return;
    }
    if (event.pointerId !== this.pointer) return;
    const deltaX = event.clientX - this.lastPointerX;
    const deltaY = event.clientY - this.lastPointerY;
    // Ignore tap jitter without dropping the first pixels of a slow drag.
    if (!this.dragging && deltaX * deltaX + deltaY * deltaY < 9) return;
    this.dragging = true;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.lookBy(deltaX, deltaY);
    this.touchTurn = this.touchPointer;
  };

  private onPointerEnd = (event: PointerEvent): void => {
    if (this.pinch) {
      if (event.pointerId === this.pointer) {
        this.pointer=this.pinch.id;
        this.lastPointerX=this.pinch.x;
        this.lastPointerY=this.pinch.y;
      } else if (event.pointerId !== this.pinch.id) return;
      this.dragging=false;
      this.pinch=null;
      if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
      return;
    }
    if (event.pointerId !== this.pointer) return;
    this.pointer = null;
    if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
  };

  private onWheel = (event: WheelEvent): void => {
    if (!this.enabled || this.inputLocked) return;
    event.preventDefault();
    this.resumeFollow();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 120 : 1;
    const change = THREE.MathUtils.clamp(event.deltaY * unit * 0.002, -0.32, 0.32);
    this.changeDistance(this.zoom * Math.exp(change), MIN_CAMERA_DISTANCE);
  };

  dispose(): void {
    this.lens.reset(this.camera);
    this.clearInput();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerEnd);
    this.dom.removeEventListener('pointercancel', this.onPointerEnd);
    this.dom.removeEventListener('lostpointercapture', this.onPointerEnd);
    this.dom.removeEventListener('wheel', this.onWheel);
  }
}
