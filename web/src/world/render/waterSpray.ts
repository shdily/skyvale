import * as THREE from 'three';

export interface SprayVolume {
  center: readonly [number, number, number];
  radii: readonly [number, number, number];
  density: number;
}

const mistVertex = /* glsl */ `
  attribute float aMistDensity;
  varying vec3 vWorld;
  varying vec3 vCenter;
  varying vec3 vRadii;
  varying float vDepth;
  varying float vMistDensity;
  void main() {
    mat4 world = modelMatrix * instanceMatrix;
    vCenter = world[3].xyz;
    vRadii = vec3(length(world[0].xyz), length(world[1].xyz), length(world[2].xyz));
    // Only the entry surface is needed from outside, and only the exit
    // from inside. Mirroring the symmetric sphere reverses its winding
    // per instance, so back-face culling avoids shading the other side.
    vec3 eye = (cameraPosition - vCenter) / vRadii;
    vec3 shell = position;
    if (dot(eye, eye) < 1.0) shell.z = -shell.z;
    vec4 point = world * vec4(shell, 1.0);
    vec4 view = viewMatrix * point;
    vWorld = point.xyz;
    vDepth = -view.z;
    vMistDensity = aMistDensity;
    gl_Position = projectionMatrix * view;
  }
`;

const mistFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  uniform vec3 uFog;
  uniform float uDensity;
  varying vec3 vWorld;
  varying vec3 vCenter;
  varying vec3 vRadii;
  varying float vDepth;
  varying float vMistDensity;

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.11369, 0.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 cell = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(cell), hash(cell + vec3(1, 0, 0)), f.x),
          mix(hash(cell + vec3(0, 1, 0)), hash(cell + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(cell + vec3(0, 0, 1)), hash(cell + vec3(1, 0, 1)), f.x),
          mix(hash(cell + vec3(0, 1, 1)), hash(cell + vec3(1, 1, 1)), f.x), f.y), f.z);
  }

  void main() {
    vec3 eye = (cameraPosition - vCenter) / vRadii;
    float radius2 = dot(eye, eye);
    vec3 ray = normalize((vWorld - cameraPosition) / vRadii);
    float projection = dot(eye, ray);
    float discriminant = projection * projection - radius2 + 1.0;
    if (discriminant <= 0.0) discard;
    float chord = sqrt(discriminant);
    float entry = max(-projection - chord, 0.0);
    float exit = -projection + chord;
    if (exit <= entry) discard;

    // One lobed brush across the ellipsoid's chord. Its colour turns with the puff,
    // while its thin edges let the underlying impact pool show through.
    vec3 point = eye + ray * mix(entry, exit, 0.5);
    vec3 world = vCenter + point * vRadii;
    vec3 drift = world * vec3(0.69,1.05,0.72) - vec3(0.16,0.53,0.12)*uTime;
    float roll = noise(drift);
    float body = 1.-dot(point,point) + (roll-0.5)*0.56;
    float density = smoothstep(0.04,0.43,body)*smoothstep(-0.89,-0.39,point.y);
    float alpha = (1.-exp(-density*(exit-entry)*length(ray*vRadii)*vMistDensity))*0.7;
    #ifdef GORGE_PLUME
      if (alpha < .006) discard;
      // The dense boiling layer hugs the pool. Shear the upper spray
      // into separate wisps without changing the underground mist.
      float veil = noise(drift*vec3(2.6,2.1,2.6) + roll*1.85);
      float curl = noise(drift*5.4 + vec3(0.,-uTime*.47,veil));
      float torn = smoothstep(.24,.68,.58*veil+.25*curl+.17*roll);
      float level = smoothstep(-.57,.86,point.y);
      alpha *= (.23+.77*torn)*(1.-.72*level)*smoothstep(.0,.64,body);
      alpha *= mix(.32,1.,smoothstep(.2,2.4,radius2));
    #endif
    if (alpha<0.006) discard;
    float top = smoothstep(0.04,0.27,point.y+0.6*(roll-0.5));
    vec3 mist = mix(vec3(0.28,0.49,0.58),mix(vec3(0.77,0.88,0.9),uSun,0.16),top);
    float fog = 1.0 - exp(-uDensity * uDensity * vDepth * vDepth);
    gl_FragColor = vec4(mix(mist, uFog, fog), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createWaterSprayMaterial(uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: mistVertex, fragmentShader: mistFragment, uniforms,
    side: THREE.FrontSide, transparent: true, depthWrite: false,
  });
}

export function createWaterSpray(volumes: readonly SprayVolume[], material: THREE.ShaderMaterial): THREE.InstancedMesh {
  const geometry = new THREE.SphereGeometry(1, 20, 12);
  const mesh = new THREE.InstancedMesh(geometry, material, volumes.length);
  const matrix = new THREE.Matrix4();
  for (const [index, { center, radii }] of volumes.entries()) {
    matrix.makeScale(...radii).setPosition(...center);
    mesh.setMatrixAt(index, matrix);
  }
  geometry.setAttribute('aMistDensity', new THREE.InstancedBufferAttribute(Float32Array.from(volumes, volume => volume.density), 1));
  return mesh;
}
