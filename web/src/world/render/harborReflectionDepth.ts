import * as THREE from 'three';

export const HARBOR_REFLECTION_TILE = 8;
const PARENT_TILE_RATIO = 4;
export const HARBOR_REFLECTION_PARENT_TILE = HARBOR_REFLECTION_TILE * PARENT_TILE_RATIO;

function createDepthReduction(depth: THREE.Texture, tileSize: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uMirrorDepth: { value: depth } },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform highp sampler2D uMirrorDepth;
      void main() {
        const int tileSize = ${tileSize};
        ivec2 origin = ivec2(gl_FragCoord.xy) * tileSize;
        ivec2 last = textureSize(uMirrorDepth, 0) - 1;
        float nearest = 1.0;
        for (int y = 0; y < tileSize; ++y) {
          for (int x = 0; x < tileSize; ++x) {
            nearest = min(nearest, texelFetch(uMirrorDepth, min(origin + ivec2(x, y), last), 0).r);
          }
        }
        gl_FragColor = vec4(nearest, 0.0, 0.0, 1.0);
      }
    `,
  });
}

/** Build the conservative mirror-depth bounds for both levels of the ray walk. */
export function createHarborReflectionDepth(depth: THREE.DepthTexture) {
  const options = {
    depthBuffer: false,
    format: THREE.RedFormat,
    type: THREE.FloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  };
  const target = new THREE.WebGLRenderTarget(1, 1, options);
  const parent = new THREE.WebGLRenderTarget(1, 1, options);
  target.texture.name = 'Harbor reflection tile depth';
  parent.texture.name = 'Harbor reflection parent depth';
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = createDepthReduction(depth, HARBOR_REFLECTION_TILE);
  const parentMaterial = createDepthReduction(target.texture, PARENT_TILE_RATIO);
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  scene.add(quad);

  const ready = { value: false };
  return {
    uniforms: {
      uReflectionTileDepth: { value: target.texture },
      uReflectionParentDepth: { value: parent.texture },
      uReflectionTilesReady: ready,
    },
    update(renderer: THREE.WebGLRenderer, width: number, height: number) {
      ready.value = false;
      if (!renderer.extensions.has('EXT_color_buffer_float')) return;
      target.setSize(Math.ceil(width / HARBOR_REFLECTION_TILE), Math.ceil(height / HARBOR_REFLECTION_TILE));
      parent.setSize(Math.ceil(width / HARBOR_REFLECTION_PARENT_TILE), Math.ceil(height / HARBOR_REFLECTION_PARENT_TILE));
      const previousTarget = renderer.getRenderTarget();
      const previousFace = renderer.getActiveCubeFace();
      const previousMip = renderer.getActiveMipmapLevel();
      const xr = renderer.xr.enabled;
      const autoClear = renderer.autoClear;
      try {
        renderer.xr.enabled = false;
        renderer.autoClear = false;
        quad.material = material;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        quad.material = parentMaterial;
        renderer.setRenderTarget(parent);
        renderer.render(scene, camera);
        ready.value = true;
      } finally {
        renderer.setRenderTarget(previousTarget, previousFace, previousMip);
        renderer.xr.enabled = xr;
        renderer.autoClear = autoClear;
      }
    },
    dispose() {
      target.dispose();
      parent.dispose();
      geometry.dispose();
      material.dispose();
      parentMaterial.dispose();
    },
  };
}
