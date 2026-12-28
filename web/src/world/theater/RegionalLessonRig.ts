import * as THREE from 'three';
import type { LessonMount } from './LessonRoom';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import type { WorldIslandDef } from '@/world/graph/worldContent';
import { StationInstrument, type InstrumentPiece } from './StationInstrument';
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
export { stationApproachView } from '../render/stationApproach';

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
