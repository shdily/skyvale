// CPU-only glTF integration. No renderer, canvas, image decode or texture pixels.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const web = createRequire(new URL('../../web/package.json', import.meta.url));
const load = name => import(pathToFileURL(web.resolve(name)).href);
const { AnimationMixer, Texture, Vector3 } = await load('./node_modules/three/build/three.module.js');
const { GLTFLoader } = await load('three/examples/jsm/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await load('three/examples/jsm/libs/meshopt_decoder.module.js');

async function check(path) {
  const bytes = readFileSync(path);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser => {
    const dependency = parser.getDependency.bind(parser);
    parser.getDependency = (type, index) => type === 'texture' ? Promise.resolve(new Texture()) : dependency(type, index);
    return { name: 'skip_textures_for_cpu_test' };
  });
  const { scene, animations } = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
  );
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
  assert(mesh && animations.length && animations.some(clip => clip.name === 'idle'));
  const { position, normal, uv, skinIndex, skinWeight } = mesh.geometry.attributes;
  assert([normal, uv, skinIndex, skinWeight].every(a => a.count === position.count));
  const mixer = new AnimationMixer(scene), v = new Vector3(), w = new Vector3();
  scene.updateMatrixWorld(true);
  let bindError = 0;
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    mesh.applyBoneTransform(i, w.copy(v));
    bindError = Math.max(bindError, w.distanceTo(v));
  }
  assert(bindError < .001, 'Rest pose must reconstruct source geometry within 1 mm');
  let minDeterminant = Infinity, maxDisplacement = 0, frames = 0;
  for (const clip of animations) {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    assert(clip.duration > 0 && clip.validate(), clip.name);
    for (let i = 0; i <= 60; i++) {
      mixer.setTime(clip.duration * i / 60);
      scene.updateMatrixWorld(true);
      mesh.skeleton.update();
      for (const bone of mesh.skeleton.bones) {
        minDeterminant = Math.min(minDeterminant, bone.matrixWorld.determinant());
      }
      for (let j = 0; j < position.count; j += 17) {
        v.fromBufferAttribute(position, j);
        mesh.applyBoneTransform(j, w.copy(v));
        maxDisplacement = Math.max(maxDisplacement, w.distanceTo(v));
      }
      frames++;
    }
  }
  assert(Number.isFinite(minDeterminant) && minDeterminant > 1e-9, 'Degenerate animated skeleton');
  assert(Number.isFinite(maxDisplacement) && maxDisplacement > 0.001, 'No visible skeletal displacement');
  console.log(JSON.stringify({ status: 'PASS', vertices: position.count, clips: animations.length, frames,
    bindError, minDeterminant, maxDisplacement }));
}

assert(process.argv.length > 2, 'Pass at least one skinned GLB path');
for (const path of process.argv.slice(2)) await check(path);
