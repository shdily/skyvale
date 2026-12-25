import * as THREE from 'three';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import type { SanctuaryId } from '../rpg/sanctuaries';
import type { PortalPreparation } from '../render/PortalPreparation';
import type { SanctuaryStage } from '../render/SanctuaryStage';
import { relicPaint } from '../render/painterly/relic';

// A chapter gets the room whose landmarks illustrate its operation.
// These are private teaching sessions. They never own the player's save,
// gate state, battle clock, collision map or outdoor return point.
const chambers = {
  'dawn-cavern': { title:'引火石厅', z:30, accent:'#ffb453', chapters:['1.1','1.2','1.3','2.1','3.8'] },
  'waterfall-grotto': { title:'分流泉庭', z:32, accent:'#65efd8', chapters:['1.4','2.2','2.5','2.7','3.1'] },
  'mirror-illusion': { title:'映月长廊', z:39, accent:'#c4a5ff', chapters:['1.5','2.3','2.4','3.2','3.6','3.9'] },
  'tide-echo-ruins': { title:'潮痕星台', z:38, accent:'#77cbff', chapters:['2.6','3.3','3.4','3.5','3.7'] },
} satisfies Record<SanctuaryId, {title:string; z:number; accent:string; chapters:string[]}>;
export function lessonChamber(id: string) {
  return (Object.keys(chambers) as SanctuaryId[]).find(key => chambers[key].chapters.includes(id)) ?? 'dawn-cavern';
}
export const lessonTitle = (id: string) => chambers[lessonChamber(id)].title;
export type LessonMount = (chapter:string, subject:THREE.Group, slate:boolean) => () => void;

export class LessonRoom {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, .12, 310);
  readonly base = new THREE.Group();
  readonly id: SanctuaryId;
  readonly disc = new THREE.Group();
  stage?: SanctuaryStage;
  preparation?: PortalPreparation;
  private width = 0;
  private height = 0;
  private lowerEdge = 0;
  private elapsed = 0;
  private readonly pointer: THREE.Mesh;
  private readonly ticks: THREE.InstancedMesh;
  private readonly surface = new THREE.Group();

  constructor(chapter: string, private subject: THREE.Group, private slate: boolean) {
    this.id = lessonChamber(chapter);
    const {z, accent} = chambers[this.id];
    this.scene.name = 'lesson-' + chapter;
    this.scene.add(this.base);
    this.base.name = 'lesson-dais';
    // A tall mentor board belongs in the flared bay. The narrow tunnel
    // ribs at z=34.4 and 39.6 otherwise span the top row of the diagram.
    this.base.position.z = slate && this.id === 'dawn-cavern' ? 23.3 : z;
    const body = relicPaint('enamel','#253844','#223a49',.14);
    const rim = relicPaint('bronze','#d89d50','#d59a54',.12);
    const enamel = relicPaint('crystal',accent,accent,.55);
    const plinth = (top:number, bottom:number, h:number, y:number, material:THREE.Material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(top,bottom,h,48),material);
      m.position.y = y;
      m.receiveShadow = true;
      this.base.add(m);
    };
    plinth(3.65,3.94,.23,.08,body);
    plinth(3.68,3.72,.055,.211,rim);
    plinth(3.50,3.65,.23,.34,body);
    plinth(3.53,3.53,.04,.458,rim);
    plinth(3.46,3.46,.065,.505,body);
    this.disc.position.y = .55;
    this.base.add(this.disc, this.surface);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.275,3.31,128),enamel);
    ring.rotation.x = -Math.PI/2;
    this.disc.add(ring);
    const ticks = this.ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.034,.022,.16),rim,64);
    const mat = new THREE.Matrix4();
    for (let i=0;i<64;i++) {
      const a = Math.PI*i/32;
      mat.makeRotationY(a).scale(new THREE.Vector3(i%8 ? 1 : 2.6,1,i%8 ? .55 : 1.5));
      mat.setPosition(Math.sin(a)*3.09,0,Math.cos(a)*3.09);
      ticks.setMatrixAt(i,mat);
    }
    this.disc.add(ticks);
    this.pointer = new THREE.Mesh(new THREE.OctahedronGeometry(.135),enamel);
    this.pointer.position.set(0,.095,3.3);
    this.disc.add(this.pointer);
    this.surface.position.y = slate ? 2.63 : 1.32;
    this.surface.scale.setScalar(slate ? .45 : .72);
    if (!slate) {
      // Steps carry the dial's centre. A rim under the deck and two
      // crossbars under the switch bank keep the mechanism off the floor.
      plinth(2.26,2.45,.17,.625,body);
      plinth(2.18,2.26,.07,.745,rim);
      plinth(1.78,2.16,.41,.985,body);
      plinth(2.28,1.82,.095,1.235,rim);
      plinth(2.42,2.28,.066,1.314,body);
      if (chapter !== '1.1' && chapter !== '2.3') {
        for (const side of [-1,1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(.14,.14,3.85),rim);
          rail.position.set(side*1.78,1.261,.36);
          this.base.add(rail);
          const brace = new THREE.Mesh(new THREE.BoxGeometry(.16,.76,.16),body);
          brace.position.set(side*1.78,.88,1.82);
          this.base.add(brace);
        }
      }
    }
    if (slate) {
      for (const x of [-2.3,2.3]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(.09,.17,2.05,12),rim);
        post.position.set(x,1.51,-.23);
        this.base.add(post);
      }
    }
    this.surface.add(subject);
  }

  show(stage: SanctuaryStage, container: HTMLElement) {
    this.stage = stage;
    this.scene.background = stage.backgroundColor;
    this.scene.fog = new THREE.FogExp2(stage.fogColor,stage.fogDensity);
    this.scene.add(stage.group);
    stage.activate();
    this.frame(container);
  }

  private frame(container: HTMLElement) {
    const width = this.width = Math.max(1,container.clientWidth);
    const height = this.height = Math.max(1,container.clientHeight);
    if (this.slate) {
      this.lowerEdge = this.subject.userData.lowerEdge ?? 0;
      // Seat the frame at a constant height on the two posts. Expanding the
      // board down from a fixed centre put the bottom rows under the stone.
      this.surface.position.y = Math.max(2.63, .97 + this.lowerEdge * this.surface.scale.y);
    }
    const panel = container.parentElement?.querySelector<HTMLElement>(
      this.slate ? '.field-lesson,.station-lesson__console' : '.station-console');
    const rect = panel?.getBoundingClientRect();
    let x = width/2, y = height * .52, freeW = width, freeH = height;
    if (rect && rect.width > 0) {
      if (rect.width < width*.62 && (rect.left < width*.1 || rect.right > width*.9)) {
        const right = rect.left > width*.2;
        freeW = right ? rect.left : width-rect.right;
        x = right ? freeW/2 : width-freeW/2;
      } else {
        freeH = Math.max(height*.35,rect.top);
        y = freeH*.55;
      }
    }
    const half = Math.tan(Math.PI / 8);
    const boardHeight = 2 * (this.surface.position.y - .97);
    const distance = Math.max(1, (this.slate ? Math.max(5.6, boardHeight + .86) : 5.8) / (freeH / height),
      (this.slate ? 8.5 : 9.35) * height/freeW) / (2*half);
    // Never back through the portal or rock wall to fit a short viewport.
    const depth = Math.min(9.4, distance);
    this.camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(half * distance/depth));
    const pitch = this.slate ? .05 : .285;
    const center = this.slate ? this.surface.position.y : 1.89;
    this.camera.position.set(0,center+depth*Math.sin(pitch),this.base.position.z+depth*Math.cos(pitch));
    this.camera.lookAt(0,center,this.base.position.z);
    this.camera.setViewOffset(width,height,width/2-x,height/2-y,width,height);
    this.camera.updateMatrixWorld();
  }

  update(dt:number, container:HTMLElement, reduced:boolean, progress:number) {
    if (!this.stage) return;
    if (container.clientWidth !== this.width || container.clientHeight !== this.height ||
        (this.slate && (this.subject.userData.lowerEdge ?? 0) !== this.lowerEdge)) this.frame(container);
    this.stage.setReduceMotion(reduced);
    this.stage.updateEnvironment(dt);
    this.elapsed += reduced ? 0 : dt;
    this.disc.rotation.y = reduced ? 0 : Math.PI*2*(this.slate ? this.elapsed/55 : progress);
    this.pointer.rotation.y = this.elapsed*1.5;
    this.pointer.position.y = .15 + .035*Math.sin(this.elapsed*2.6);
  }

  dispose() {
    this.subject.removeFromParent();
    this.preparation?.cancel();
    this.ticks.dispose();
    disposeSubtree(this.base);
    this.scene.clear();
  }
}
