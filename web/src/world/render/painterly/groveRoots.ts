import * as THREE from 'three';

export interface RootSpan { first: number; end: number; sides: number }

const hinge = .7;
const extension = .5;
const contact = .015;

// A single root is an independent closed limb. Shorten its reach on a
// downslope and extend it down from the collar. Both axes stay positive.
// Leave the trunk, tree matrix, canopy and already buried roots untouched.
export function* fitGroveRoots(tile: THREE.InstancedMesh, ground: (x: number, z: number) => number) {
  const g = tile.geometry, position = g.attributes.position;
  const spans: RootSpan[] = g.userData.rootSpans;
  if (!spans?.length || spans.length > 9) throw new Error('Unexpected grove root layout');
  if (!g.hasAttribute('groveRoot')) {
    const ids = new Uint8Array(position.count);
    spans.forEach(({first,end}, i) => ids.fill(i + 1, first, end));
    g.setAttribute('groveRoot', new THREE.BufferAttribute(ids, 1));
  }
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  const buried = ({ end, sides }: RootSpan, code: number) => {
    const amount = code / 256, reach = 1 - amount;
    for (let j = end - sides; j < end; ++j) {
      point.fromBufferAttribute(position, j);
      point.x *= reach;
      point.z *= reach;
      point.y += (point.y - hinge) * extension * amount;
      point.applyMatrix4(matrix);
      if (point.y > ground(point.x, point.z) - contact) return false;
    }
    return true;
  };

  // Packed grove pages already copy instanceColor along with the matrix.
  // Bark tint comes from the geometry. Use each spare float for three
  // exact bytes of bend, normalized by 2^24, with zero meaning no change.
  const codes = new Float32Array(tile.count * 3);
  for (let i = 0; i < tile.count; ++i) {
    yield;
    tile.getMatrixAt(i, matrix);
    for (let k = 0; k < spans.length; k++) {
      const span = spans[k];
      if (buried(span, 0)) continue;
      // Separate the ordinary 7 x 7 ring probes from the exceptional
      // 8 x 7 search so each cooperative startup step stays under 64.
      yield;
      let exposed = 0, fitted = 255;
      while (fitted > exposed + 1) {
        const mid = (exposed + fitted) >> 1;
        if (buried(span, mid)) fitted = mid;
        else exposed = mid;
      }
      codes[i * 3 + Math.floor(k / 3)] += fitted * (1 << (8 * (k % 3))) / 16777216;
      yield;
    }
  }
  tile.instanceColor = new THREE.InstancedBufferAttribute(codes, 3);
}

export function rootMaterial<T extends THREE.MeshLambertMaterial | THREE.MeshDepthMaterial>(material: T): T {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-fitted-roots';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', /* glsl */ `attribute float groveRoot;
        void main() {
          float fit = 0.;
          #ifdef USE_INSTANCING_COLOR
            if (groveRoot > 0.) {
              int k = int(groveRoot) - 1;
              uint bits = uint(instanceColor[k / 3] * 16777216.);
              fit = float((bits >> (8 * (k % 3))) & 255u) / 256.;
            }
          #endif`)
      // For diagonal scales (r,h,r), (1,r/h,1) is proportional to
      // the inverse transpose. Three applies the instance normal next.
      .replace('#include <beginnormal_vertex>', /* glsl */ `#include <beginnormal_vertex>
          objectNormal.y *= (1. - fit) / (1. + ${extension} * fit);`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          transformed.xz *= 1. - fit;
          transformed.y += (position.y - ${hinge}) * ${extension} * fit;`);
  };
  return material;
}
