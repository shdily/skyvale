import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/** Bounded screen-space contact sampling from the main render's depth buffer. */
export class ContactAoPass extends Pass {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, depthBuffer: false,
  });
  private readonly nearFar = new THREE.Vector2();
  private readonly focal = new THREE.Vector2();
  private readonly texel = new THREE.Vector2();
  private readonly depth = { value: null as THREE.DepthTexture | null };
  private readonly material = new THREE.ShaderMaterial({
    uniforms: {
      uDepth: this.depth,
      uNearFar: { value: this.nearFar },
      uFocal: { value: this.focal },
      uTexel: { value: this.texel },
    },
    vertexShader: /* glsl */ `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepth;
      uniform vec2 uNearFar;
      uniform vec2 uFocal;
      uniform vec2 uTexel;
      varying vec2 coord;

      vec3 viewPoint(vec2 uv) {
        uv = clamp(uv, vec2(0.0), vec2(1.0));
        float z = texture2D(uDepth, uv).r;
        float d = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
        return vec3((2.0 * uv - 1.0) * d / uFocal, -d);
      }

      void main() {
        vec3 p = viewPoint(coord);
        if (p.z < -70.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
        vec3 r = viewPoint(coord + vec2(uTexel.x, 0.0)) - p;
        vec3 l = p - viewPoint(coord - vec2(uTexel.x, 0.0));
        vec3 u = viewPoint(coord + vec2(0.0, uTexel.y)) - p;
        vec3 b = p - viewPoint(coord - vec2(0.0, uTexel.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b) + vec3(0.0, 0.0, 1e-9));
        const float contactRadius = 0.92;
        vec2 span = clamp(uFocal * contactRadius / (2.0 * -p.z), uTexel, uTexel * 7.5);
        float occluded = 0.0;
        for (int i = 0; i < 8; i++) {
          float arc = float(i) * 2.399963;
          float radius = sqrt((float(i) + 0.6) / 8.0);
          vec2 offset = vec2(cos(arc), sin(arc)) * (span * radius);
          vec3 q = viewPoint(coord + offset) - p;
          float distance = length(q);
          float horizon = max(dot(n, q) - 0.024, 0.0) / max(distance, 0.03);
          occluded += horizon * (1.0 - smoothstep(0.10, contactRadius, distance));
        }
        float falloff = 1.0 - smoothstep(32.0, 70.0, -p.z);
        float visibility = 1.0 - min(0.34, occluded * 0.23) * falloff;
        gl_FragColor = vec4(visibility, -p.z, 0.0, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new FullScreenQuad(this.material);

  constructor(private readonly camera: THREE.PerspectiveCamera, output: OutputPass) {
    super();
    this.needsSwap = false;
    Object.assign(output.uniforms, {
      uContact: { value: this.target.texture },
      uContactDepth: this.depth,
      uContactNearFar: { value: this.nearFar },
    });
    output.material.fragmentShader = output.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;
        uniform sampler2D uContact;
        uniform sampler2D uContactDepth;
        uniform vec2 uContactNearFar;`)
      .replace('// tone mapping', `
        vec2 contact = texture2D(uContact, vUv).rg;
        float depth = texture2D(uContactDepth, vUv).r;
        float distance = uContactNearFar.x * uContactNearFar.y /
          (uContactNearFar.y - depth * (uContactNearFar.y - uContactNearFar.x));
        float agree = 1.0 - smoothstep(0.12, 0.96, abs(distance - contact.g));
        gl_FragColor.rgb *= mix(1.0, contact.r, agree);
        // tone mapping`);
  }

  override setSize(width: number, height: number): void {
    const scale = Math.min(0.5, 960 / width, 540 / height);
    this.target.setSize(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
    this.texel.set(1 / this.target.width, 1 / this.target.height);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.nearFar.set(this.camera.near, this.camera.far);
    const projection = this.camera.projectionMatrix.elements;
    this.focal.set(projection[0], projection[5]);
    this.depth.value = read.depthTexture;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
