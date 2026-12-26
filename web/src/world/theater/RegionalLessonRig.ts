import * as THREE from 'three';
import type { LessonMount } from './LessonRoom';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import type { WorldIslandDef } from '@/world/graph/worldContent';
import { StationInstrument, type InstrumentPiece } from './StationInstrument';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import { stationModel } from './stationModels';

const REGIONAL_LESSONS: Record<string, { name:string }> = {
  'sector-start': { name:'训练循环' },
  'sector-arch': { name:'特征传递' },
  'sector-deep': { name:'参数步幅对照' },
};

const plans = import.meta.glob<InstrumentPiece[]>('./instruments/*.json', { import:'default' });

export function regionalLessonName(sectorId: string): string | undefined {
  return REGIONAL_LESSONS[sectorId]?.name;
}

const MODE_SECONDS = 3;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

type StationView = { position: THREE.Vector3; lookAt: THREE.Vector3; reach: number };

/** The observation arm leading into a lesson must stop before a
 * neighbouring court or cliff. Keep the bearing and platform clearance. */
export function stationApproachView(
  station: WorldIslandDef, view: { position: THREE.Vector3; lookAt: THREE.Vector3 },
  barriers: readonly { x:number; z:number; radius:number }[],
): StationView {
  const { lookAt } = view;
  const arm = view.position.clone().sub(lookAt);
  if (station.chapterId === '1.4') arm.applyAxisAngle(Y_AXIS, -Math.PI * .58);
  // See the full wave from the river side of the blue-roofed lodge.
  if (station.chapterId === '2.5') arm.applyAxisAngle(Y_AXIS, -.95);
  const length = Math.hypot(arm.x,arm.z);
  let reach = 1;
  for (const {x,z,radius} of barriers) {
    const dx=x-lookAt.x, dz=z-lookAt.z;
    const along=(dx*arm.x+dz*arm.z)/length;
    const across=(dx*arm.z-dz*arm.x)/length;
    const chord=(radius+2.4)**2-across**2;
    if (along<=0 || chord<=0 || dx*dx+dz*dz<=radius*radius) continue;
    reach=Math.min(reach,Math.max(.52,(along-Math.sqrt(chord))/length));
  }
  const position = lookAt.clone().addScaledVector(arm,reach);
  const lift = station.chapterId === '2.5' ? 3 : 0;
  position.y = Math.max(view.position.y + lift, sampleContinentHeight(position.x,position.z)+4.5);
  return { position, lookAt, reach };
}

export class RegionalLessonRig {
  private root: THREE.Group | null = null;
  private instrument: StationInstrument | null = null;
  private interactive = false;
  private mode = 0;
  private elapsed = 0;
  private phase = 0;
  get progress():number { return this.phase; }
  private step: number | null = null;
  private paused = false;
  private stationId: string | null = null;
  private loadId = 0;
  private release?: () => void;

  constructor(private reducedMotion: boolean, private mount: LessonMount) {}

  get active(): boolean { return this.root !== null; }

  attach(station: WorldIslandDef): void {
    if (this.stationId === station.id) return;
    this.clear();
    this.stationId = station.id;
    const local = stationModel(station.chapterId);
    const chapter = local ? station.chapterId : station.sectorId;
    const load = plans[`./instruments/${chapter}.json`];
    if (!load) return;
    this.interactive = Boolean(local);
    this.mode = local?.initial ?? 0;

    const loadId = this.loadId;
    void load().then(layout => {
      if (loadId !== this.loadId) return;
      const instrument = new StationInstrument(layout);
      this.instrument = instrument;
      this.root = instrument.group;
      this.release = this.mount(chapter, this.root, false);
      this.displayMode(this.step === null ? (this.reducedMotion ? .86 : this.elapsed / MODE_SECONDS) : this.step / 7);
    }).catch(error => {
      if (loadId === this.loadId) {
        this.clear();
        console.error('无法装配教学站', chapter, error);
      }
    });
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    if (!value) return;
    if (this.interactive) this.displayMode(this.step === null ? 0.86 : this.step / 7);
    else this.displayMode(.3);
  }

  pick(ray: THREE.Raycaster): number | undefined {
    if (!this.interactive || !this.instrument) return;
    const target = ray.intersectObjects(this.instrument.targets, false)[0];
    return target?.object.userData.lessonChoice;
  }

  setMode(mode: number, replay = false): void {
    if (!this.interactive || (this.mode === mode && !replay)) return;
    this.mode = mode;
    this.step = null;
    this.paused = false;
    this.elapsed = 0;
    this.displayMode(this.reducedMotion ? 0.86 : 0);
  }

  togglePause(): boolean {
    if (!this.interactive) return false;
    if (this.step !== null) {
      this.step = null;
      this.paused = false;
      return false;
    }
    this.paused = !this.paused;
    return this.paused;
  }

  stepMode(): number {
    return this.seekStep(((this.step ?? -1) + 1) % 8);
  }

  seekStep(step:number): number {
    this.step = THREE.MathUtils.clamp(Math.round(step),0,7);
    this.paused = true;
    this.elapsed = (this.step / 7) * MODE_SECONDS;
    this.displayMode(this.step / 7);
    return this.step + 1;
  }

  private displayMode(phase:number):void {
    this.phase = phase;
    this.instrument?.show(this.mode,phase);
  }

  update(dt: number): void {
    if (!this.instrument || this.reducedMotion || this.paused || this.step !== null) return;
    this.elapsed = (this.elapsed + dt) % MODE_SECONDS;
    this.displayMode(this.elapsed / MODE_SECONDS);
  }

  clear(): void {
    this.release?.();
    this.release = undefined;
    this.stationId = null;
    this.loadId += 1;
    this.phase = 0;
    this.elapsed = 0;
    this.step = null;
    this.paused = false;
    this.instrument = null;
    this.interactive = false;
    if (!this.root) return;
    this.root.removeFromParent();
    disposeSubtree(this.root);
    this.root = null;
  }
}
