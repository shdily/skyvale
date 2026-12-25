import * as THREE from 'three';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import type { ExperimentReadout } from '@/world/learning/knowledge';
import {
  COMPACT_SIM_HEIGHT, COMPACT_SIM_WIDTH, SIM_HEIGHT, SIM_WIDTH,
  drawChapterSimulation, hasCompactDiagram, type ChapterSimulationState,
} from './drawChapterSimulation';

export interface ExhibitState extends ChapterSimulationState {
  playing: boolean;
  revision: number;
  result: 'correct' | 'retry' | null;
  experiment?: { title: string; readout: ExperimentReadout | null };
}

const WIDTH = 15.8;
const HEIGHT = WIDTH * SIM_HEIGHT / SIM_WIDTH;
const UPDATE_INTERVAL = 1 / 30;
const UP = new THREE.Vector3(0, 1, 0);

function drawExperiment(ctx: CanvasRenderingContext2D, experiment: NonNullable<ExhibitState['experiment']>, visibleSteps: number): void {
  const { width, height } = ctx.canvas;
  const { title, readout } = experiment;
  ctx.fillStyle = '#0c2028';
  ctx.fillRect(0, 0, width, height);
  const fontSize = Math.round(height * 0.061);
  ctx.font = `600 ${fontSize}px system-ui`;
  ctx.fillStyle = '#edf5ef';
  ctx.fillText(title, width * 0.063, height * 0.12);
  if (!readout) {
    ctx.fillStyle = '#a5bac5';
    ctx.fillText('等待运行', width * 0.063, height * 0.25);
    return;
  }
  const samples = readout.series.flatMap(({ values }) => values);
  const topValue = Math.max(0.05, ...samples);
  const minValue = Math.min(...samples);
  const floor = readout.logarithmic ? Math.max(1e-5, minValue * 0.5) : 0;
  const numericScale = (value: number) => readout.logarithmic ? Math.log10(Math.max(floor, value)) : value;
  const lower = numericScale(floor);
  const span = Math.max(0.001, numericScale(topValue) - lower);
  const lastStep = Math.max(...readout.series.map(({ values }) => values.length - 1));
  const [left, right, top, bottom] = [width * 0.17, width * 0.93, height * 0.31, height * 0.76];
  ctx.font = `500 ${Math.round(fontSize * 0.78)}px system-ui`;
  for (let line = 0; line < 3; line++) {
    const y = top + (bottom - top) * line / 2;
    const scale = lower + span * (1 - line / 2);
    const v = readout.logarithmic ? 10 ** scale : scale;
    ctx.strokeStyle = '#314753';
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    ctx.fillStyle = '#b5c9d2';
    ctx.fillText(v >= 1000 || (v > 0 && v < 0.01) ? v.toExponential(1) : v.toFixed(2), width * 0.025, y + fontSize * 0.18);
  }
  const colors = ['#f6ba76', '#82e5f1'];
  readout.series.forEach(({ label, values }, index) => {
    ctx.fillStyle = ctx.strokeStyle = colors[index];
    ctx.fillText(label, width * (0.14 + index * 0.34), height * 0.22);
    ctx.lineWidth = Math.max(1.6, width * 0.004);
    ctx.setLineDash(index === 0 ? [width * 0.014, width * 0.009] : []);
    ctx.beginPath();
    values.slice(0, visibleSteps + 1).forEach((value, step) => {
      const x = left + (right - left) * step / Math.max(1, lastStep);
      const y = bottom - (bottom - top) * (numericScale(value) - lower) / span;
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.fillStyle = '#b5c9d2';
  ctx.fillText(`训练步数 0–${lastStep}   ${readout.axisLabel ?? '损失'}${readout.logarithmic ? ' · 对数刻度' : ''}`, left, height * 0.91);
}

/** One physical teaching surface shared by all stations, in the world renderer. */
export class StationExhibit {
  readonly group = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d');
  private texture: THREE.CanvasTexture | null = null;
  private readonly face = new THREE.Group();
  private releaseRoom?: () => void;

  present(mount: import('./LessonRoom').LessonMount, chapter: string) {
    this.releaseRoom = mount(chapter, this.face, true);
  }
  private readonly normal = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly frameMaterial = new THREE.MeshLambertMaterial({
    color: '#514437',
  });
  private readonly trimMaterial = new THREE.MeshBasicMaterial({ color: '#d6ad73' });
  private readonly screenMaterial = new THREE.MeshBasicMaterial({
    toneMapped: false,
    fog: false,
  });
  private readonly markerMaterial = new THREE.MeshBasicMaterial();
  private readonly markers: THREE.InstancedMesh;
  private readonly supports: { beam: THREE.Mesh; foot: THREE.Mesh; ground: number }[] = [];
  private readonly baseHeight: number;
  private readonly subject: THREE.Vector3;
  private readonly activeColor = new THREE.Color('#f0cc93');
  private readonly inactiveColor = new THREE.Color('#53453b');
  private readonly correctColor = new THREE.Color('#54dfab');
  private readonly retryColor = new THREE.Color('#ffb668');
  private state: ExhibitState | null = null;
  private time = 0;
  private sinceDraw = 0;
  private sizeDirty = true;
  private dirty = true;
  private compact = false;

  constructor(
    station: THREE.Vector3, approachPosition: THREE.Vector3, private readonly chapterId: string,
    private readonly layout: 'station' | 'field' | 'boss' | 'mentor' = 'station',
    arena?: readonly number[],
  ) {
    this.normal.subVectors(approachPosition, station).setY(0).normalize();
    // A roaming boss can stop anywhere on the rim. Build the physical
    // board and both supports inward, never on the neighbouring station.
    const forward = 12.5, across = 11.5;
    if (layout === 'boss' && arena) {
      const inward = new THREE.Vector3(arena[0] - station.x, 0, arena[2] - station.z);
      if (inward.lengthSq() > 1) {
        this.normal.copy(inward).normalize().applyAxisAngle(UP, -Math.atan2(across, forward));
      }
    }
    this.right.crossVectors(UP, this.normal).normalize();
    const field = layout !== 'station';
    const boss = layout === 'boss';
    const mentor = layout === 'mentor';
    const guardian = layout === 'field';
    const scale = mentor ? 0.38 : guardian ? 0.43 : field ? 0.55 : 1;
    this.subject = station.clone();
    if (mentor) {
      this.frameMaterial.color.set('#65402b');
      this.face.rotation.x = -Math.PI / 2;
    }
    this.group.scale.setScalar(scale);
    this.group.position.copy(station).addScaledVector(this.normal, mentor ? 2.4 : boss ? forward : guardian ? 3.8 : 19)
      .addScaledVector(this.right, mentor ? 3.8 : boss ? across : guardian ? 4.75 : 9);
    const ground = sampleContinentHeight(this.group.position.x, this.group.position.z);
    this.baseHeight = Math.max(station.y, ground) + (mentor ? 2.55 : boss ? 4.7 : field ? 3.55 : 15);
    this.group.position.y = this.baseHeight;
    this.group.lookAt(this.group.position.clone().add(this.normal));
    this.group.add(this.face);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, HEIGHT), this.screenMaterial);
    screen.name = 'lesson-diagram';
    screen.position.z = 0.24;
    this.face.add(screen);

    this.addBody(WIDTH + 0.5, HEIGHT + 0.74, 0.38, 0, -0.1, this.frameMaterial);
    this.addBody(WIDTH + 0.5, 0.045, 0.08, 0, HEIGHT / 2 + 0.24, this.trimMaterial, 0.19);
    this.addBody(WIDTH + 0.5, 0.06, 0.08, 0, -HEIGHT / 2 - 0.43, this.trimMaterial, 0.19);

    for (const side of [-1, 1]) {
      this.addBody(0.33, HEIGHT + 0.74, 0.61, side * (WIDTH / 2 + 0.15), -0.1, this.frameMaterial, -0.12);
      if (guardian) continue;
      const x = side * WIDTH * 0.33;
      const beam = this.addBody(0.48, 1, 0.72, x, 0, this.frameMaterial, -0.4, this.group);
      const foot = this.addBody(2, 0.26, 2.3, x, 0, this.frameMaterial, -0.4, this.group);
      const worldPoint = this.group.position.clone().addScaledVector(this.right, x * scale).addScaledVector(this.normal, -0.4 * scale);
      this.supports.push({ beam, foot, ground: sampleContinentHeight(worldPoint.x, worldPoint.z) });
    }

    this.markers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.65, 0.075, 0.045),
      this.markerMaterial,
      4,
    );
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      this.markers.setMatrixAt(i, matrix.makeTranslation(WIDTH / 2 - 3.05 + i * 0.83, -HEIGHT / 2 - 0.22, 0.21));
    }
    this.face.add(this.markers);
  }

  private addBody(
    width: number, height: number, depth: number, x: number, y: number, material: THREE.Material, z = 0, parent = this.face,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  focusView(camera: THREE.PerspectiveCamera, width: number, height: number) {
    const narrow = width < 650;
    const compact = narrow && hasCompactDiagram(this.chapterId);
    if (this.compact !== compact) {
      this.compact = compact;
      this.sizeDirty = true;
    }
    const diagramAspect = compact ? COMPACT_SIM_WIDTH / COMPACT_SIM_HEIGHT : SIM_WIDTH / SIM_HEIGHT;
    const displayHeight = WIDTH / diagramAspect;
    const field = this.layout !== 'station';
    const guardian = this.layout === 'field';
    const stackedMentor = this.layout === 'mentor' && narrow && height > 600;
    const smallGuardianView = narrow && guardian;
    const scale = this.group.scale.x;
    this.face.scale.y = displayHeight / HEIGHT;
    // Include the lower frame rail. The portrait diagram on a short wide
    // phone is taller than the wide desktop diagram on the same stand.
    this.face.userData.lowerEdge = (HEIGHT * .5 + .47) * this.face.scale.y;
    const compactLift = this.layout === 'mentor' ? 1.15 : smallGuardianView ? 0.45 : field ? 2.8 : 5;
    const mobileSeparation = smallGuardianView ? 2.8 : stackedMentor ? 3.6 : 0;
    if (guardian) {
      this.group.position.copy(this.subject).addScaledVector(this.normal, 3.8)
        .addScaledVector(this.right, narrow ? 4.75 : 9.5);
    }
    const base = guardian
      ? Math.max(this.subject.y, sampleContinentHeight(this.group.position.x, this.group.position.z)) + 3.55
      : this.baseHeight;
    this.group.position.y = base + (compact ? compactLift : 0) + mobileSeparation;
    for (const { beam, foot, ground } of this.supports) {
      beam.visible = !stackedMentor;
      foot.visible = !stackedMentor;
      if (stackedMentor) continue;
      beam.scale.y = Math.max(0.1, (this.group.position.y - ground) / scale - displayHeight / 2);
      beam.position.y = -(displayHeight + beam.scale.y) / 2;
      foot.position.y = (ground - this.group.position.y) / scale + 0.13;
    }

    const short = height < 550;
    const tanFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const maxHeight = height * (short ? 0.27 : field ? 0.34 : narrow ? 0.36 : 0.40);
    const fieldWidth = smallGuardianView ? 0.56 : stackedMentor ? 0.61 : narrow ? 0.82 : this.layout === 'mentor' ? 0.34 : 0.40;
    const widthShare = field ? fieldWidth : narrow ? 0.88 : 0.68;
    const screenPixels = Math.min(width * widthShare, maxHeight * diagramAspect);
    const depth = WIDTH * scale * height / (2 * tanFov * Math.max(1, screenPixels));
    const position = this.group.position.clone().addScaledVector(this.normal, depth);
    position.addScaledVector(this.right, depth * 0.085);
    const lookAt = this.group.position.clone();
    const tilt = smallGuardianView ? -0.48 : guardian ? -0.49 : field || short ? -0.29 : narrow ? -0.24 : -0.13;
    const shiftY = depth * tanFov * tilt - mobileSeparation;
    position.y += shiftY;
    lookAt.y += shiftY;
    if (stackedMentor) {
      // Keep the resident and the diagram above the control dock in tall viewports.
      const groundY = sampleContinentHeight(position.x, position.z);
      position.y = Math.max(this.subject.y + 3.55, groundY + 1.6);
      lookAt.y = this.subject.y + 0.15;
    }
    if (!narrow || field) {
      const fieldShift = smallGuardianView ? -0.34 : stackedMentor ? -0.20 : narrow ? -0.10 : -0.31;
      const shiftX = depth * tanFov * camera.aspect * (field ? fieldShift : -0.12);
      position.addScaledVector(this.right, shiftX);
      lookAt.addScaledVector(this.right, shiftX);
    }
    if (guardian) {
      for (const target of [this.group.position, this.subject]) {
        for (const fraction of [0.2, 0.36, 0.52, 0.68, 0.84, 1]) {
          const x = THREE.MathUtils.lerp(target.x, position.x, fraction);
          const z = THREE.MathUtils.lerp(target.z, position.z, fraction);
          const y = THREE.MathUtils.lerp(target.y, position.y, fraction);
          const obstruction = sampleContinentHeight(x, z) + 1.55 - y;
          if (obstruction > 0) position.y += obstruction / fraction;
        }
      }
    }
    return { position, lookAt };
  }

  setState(next: ExhibitState): void {
    if (!this.state || this.state.revision !== next.revision) this.time = 0.7;
    this.state = next;
    this.dirty = true;
    for (let i = 0; i < 4; i++) {
      const color = next.result === 'correct' ? this.correctColor
        : i !== next.stageIdx ? this.inactiveColor
        : next.result === 'retry' ? this.retryColor : this.activeColor;
      this.markers.setColorAt(i, color);
    }
    if (this.markers.instanceColor) this.markers.instanceColor.needsUpdate = true;
  }

  update(dt: number, flying: boolean, approach = 1): void {
    if (this.layout === 'mentor') {
      // Rotate the slate about the trunnions just before the camera settles.
      // Immediate and reduced-motion visits arrive with the board upright.
      this.face.rotation.x = (THREE.MathUtils.smoothstep(approach, .59, .95) - 1) * Math.PI / 2;
    }
    if (!this.context || !this.state) return;
    if (this.sizeDirty) {
      const width = (this.compact ? COMPACT_SIM_WIDTH : SIM_WIDTH) * 2;
      const aspect = this.compact ? COMPACT_SIM_HEIGHT / COMPACT_SIM_WIDTH : SIM_HEIGHT / SIM_WIDTH;
      const height = Math.round(width * aspect);
      if (!this.texture || this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
        const texture = new THREE.CanvasTexture(this.canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        if (!this.texture) this.screenMaterial.needsUpdate = true;
        this.texture?.dispose();
        this.texture = texture;
        this.screenMaterial.map = texture;
      }
      this.sizeDirty = false;
      this.dirty = true;
    }
    const moving = !flying && this.state.playing && (!this.state.experiment || this.time < 1.55);
    if (moving) {
      this.time += dt;
      this.sinceDraw += dt;
    }
    const interval = UPDATE_INTERVAL;
    if (!this.dirty && (!moving || this.sinceDraw < interval)) return;
    this.sinceDraw = this.dirty ? 0 : this.sinceDraw % interval;
    this.dirty = false;
    if (this.state.experiment) {
      drawExperiment(this.context, this.state.experiment, moving ? Math.max(1, Math.floor((this.time - 0.7) * 33)) : Infinity);
    } else {
      drawChapterSimulation(this.context, this.time, this.state, this.compact, moving);
    }
    if (this.texture) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.releaseRoom?.();
    this.releaseRoom = undefined;
    this.group.add(this.face);
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.markers.dispose();
    this.markerMaterial.dispose();
    this.texture?.dispose();
    this.screenMaterial.dispose();
    this.frameMaterial.dispose();
    this.trimMaterial.dispose();
  }
}
