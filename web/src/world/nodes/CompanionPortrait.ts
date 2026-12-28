import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import { streamFor } from '@/scene3d/manager/FrameStream';
import { companionById, FOUNDATION_ID, type CompanionId } from '../rpg/modelCompanions';
import { evolutionStageView } from '../rpg/evolution';
import { studioPaint } from '../render/painterly/studioLight';
import { FoundationCompanion } from './FoundationCompanion';
import { ModelCompanion } from './ModelCompanion';
import { configureHdRenderer } from './hdActors';
import { getHdModel } from './assetRegistry';
import { setHdPetForm } from './hdPetForm';

type Progress = GameSnapshot['completed'];

/** One renderer per visit, one live rig. Evolution keeps the same HD skeleton and camera. */
export function createPortrait(key: string, id: CompanionId, formStage: number, progress: Progress) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const stage = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
  const unregister = configureHdRenderer(renderer, stage, camera);
  const paints = new Map<THREE.MeshLambertMaterial, THREE.MeshLambertMaterial>();
  const canvas = renderer.domElement;
  let closed = false;
  let pet: FoundationCompanion | ModelCompanion | undefined;
  let species: CompanionId | undefined;
  let level = 0, growth = 1;
  let halfHeight = 1, halfWidth = 1;
  let warmed = false;
  let ready: Promise<void> = Promise.resolve();

  function releasePet() {
    warmed = false;
    pet?.dispose();
    pet = undefined;
    paints.forEach((_, original) => original.dispose());
    paints.clear();
  }

  function dispose() {
    if (closed) return;
    closed = true;
    releasePet();
    unregister();
    streamFor(renderer).dispose();
    canvas.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  function select(next: CompanionId, nextStage: number, completed: Progress): Promise<void> {
    if (closed) throw new Error('Companion portrait closed');
    const model = getHdModel(next);
    const form = evolutionStageView(next, nextStage);
    const foundation = next === FOUNDATION_ID;
    const reuse = pet && species === next && (pet.hd || level === form.stage);
    if (!reuse) {
      releasePet();
      pet = foundation ? new FoundationCompanion(false) : new ModelCompanion();
      stage.add(pet.group);
      species = next;
    }
    const subject = pet!;
    if (subject instanceof FoundationCompanion) {
      subject.sync(completed);
      subject.setQuality(form.stage);
      if (reuse && !model) paints.forEach((paint, original) => {
        paint.color.copy(original.color);
        paint.emissive.copy(original.emissive);
        paint.emissiveIntensity = original.emissiveIntensity;
      });
    } else {
      subject.setSpecies(companionById(next), form.stage);
    }
    level = form.stage;
    const hd = subject.hd;
    if (!!model !== !!hd) throw new Error('Companion portrait model mismatch: ' + next);
    if (hd && model) {
      setHdPetForm(hd, form);
      growth = 1 + level * (foundation ? .04 : .06);
      subject.group.scale.setScalar(growth);
      if (reuse) return ready;
      return ready = hd.ready.then(() => {
        if (closed || pet !== subject) return;
        if (!hd.root.visible) throw new Error('Unavailable companion portrait: ' + next);
        // Frame a complete turn at the largest form. Do not zoom away the growth.
        const height = model.heightM;
        halfHeight = height * .63;
        halfWidth = height * .48;
        const bounds = new THREE.Box3();
        hd.root.updateWorldMatrix(true, true);
        hd.root.traverse(node => {
          if (!(node instanceof THREE.SkinnedMesh)) return;
          if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
          // Exclude the current growth from the framing measurement.
          bounds.copy(node.geometry.boundingBox!).applyMatrix4(node.matrixWorld);
          const x = Math.max(-bounds.min.x, bounds.max.x);
          const z = Math.max(-bounds.min.z, bounds.max.z);
          halfWidth = Math.max(halfWidth, Math.hypot(x, z) * 1.19 / growth);
        });
        const distance = 2 * halfWidth + height + 1;
        camera.position.set(0, height * .53, distance);
        camera.lookAt(0, height * .53, 0);
        camera.far = 2 * distance;
        subject.group.visible = true;
        warmed = true;
      });
    }
    if (reuse) return ready;
    halfHeight = foundation ? 1.43 : .48;
    halfWidth = foundation ? 1.35 : .67;
    camera.position.set(0, foundation ? 1.64 : .04, 5);
    camera.lookAt(0, foundation ? 1.27 : .04, 0);
    camera.far = 10;
    subject.group.traverse(part => {
      if (!(part instanceof THREE.Mesh && part.material instanceof THREE.MeshLambertMaterial)) return;
      const source = part.material;
      if (!paints.has(source)) paints.set(source, studioPaint(source));
      part.material = paints.get(source)!;
    });
    warmed = true;
    return ready = Promise.resolve();
  }

  try {
    select(id, formStage, progress);
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    key, canvas, get ready() { return ready; }, select, dispose,
    render(dt: number, angle: number, reduced: boolean) {
      if (closed || !warmed || !pet) return;
      const hd = pet.hd;
      if (hd) {
        pet.group.rotation.y = THREE.MathUtils.degToRad(angle);
        hd.update(reduced ? 0 : dt, 'idle');
        if (!hd.root.visible) throw new Error('Unavailable companion portrait: ' + species);
      } else {
        if (pet instanceof FoundationCompanion) pet.update(dt, true, false, false, 0, reduced);
        else pet.update(dt, false, reduced);
        pet.group.scale.setScalar(1);
        pet.group.position.set(0, 0, 0);
        pet.group.rotation.y += THREE.MathUtils.degToRad(angle);
      }
      renderer.render(stage, camera);
    },
    resize(w: number, h: number) {
      if (closed || !w || !h) return;
      const density = Math.min(2, Math.max(1.5, window.devicePixelRatio));
      if (canvas.width !== Math.floor(w * density) || canvas.height !== Math.floor(h * density)) {
        renderer.setSize(w * density, h * density, false);
      }
      camera.top = Math.max(halfHeight, halfWidth * h / w);
      camera.right = camera.top * w / h;
      camera.bottom = -camera.top;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
    },
  };
}
