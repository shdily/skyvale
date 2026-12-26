import * as THREE from 'three';
import { AIR, painterlyAir } from './air';

/** One flock draw for the coast, meadow, lake and outer ridges. Two wing joints,
 * swept primaries and a forked tail make the silhouette readable in a turn. */
export function seaSwifts() {
  const vertices: number[] = [], pigment: number[] = [];
  const tri = (tone: number, ...xyz: number[]) => {
    vertices.push(...xyz);
    pigment.push(tone, tone, tone);
  };
  for (const s of [-1, 1]) {
    const root = .055*s, wrist = .42*s;
    tri(.36, 0,.06,.37, root,0,.06, 0,.02,-.28);
    tri(.96, 0,-.055,.27, root,0,.06, 0,.02,-.28);
    tri(.12, 0,.02,-.18, .14*s,0,-.47, 0,0,-.31);
    tri(.58, 0,0,.12, wrist,.03,.20, wrist,0,-.05);
    tri(.89, 0,0,.12, wrist,0,-.05, 0,0,-.19);
    tri(.36, wrist,.03,.20, s,.02,-.24, wrist,0,-.05);
    tri(.16, wrist,.01,.06, .88*s,0,-.27, wrist,0,-.05);
    tri(.11, wrist,0,.02, .74*s,0,-.26, wrist,0,-.05);
  }
  const paths: number[] = [], flights: number[] = [];
  // Centre, height, horizontal radius, phase, angular velocity, population.
  for (const [x, y, z, r, phase, turn, count] of [
    [-144, 29, 6, 27, 1.25, .24, 6], [-60, 46, 194, 19, -1.32, .32, 5],
    [211, 10, -69, 18, .55, .29, 5], [164, 26, 67, 24, 2.3, .23, 4],
    // The saddle below White Comb and the eastern lip of Violet Shelf.
    // Keep the entire banked orbit above the high side of each approach.
    [-319, 86, -246, 19, -.43, .28, 4], [801, 99, 161, 16, 1.84, .31, 3],
  ]) {
    for (let i = 0; i < count; i++) {
      paths.push(x, y + i * .72, z, r + Math.sin(i * 2.6) * 3.8);
      flights.push(phase - .23 * i, turn, i * 3.74 + phase, .82 + .13*Math.cos(i*2.3));
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('tone', new THREE.Float32BufferAttribute(pigment, 1));
  geo.setAttribute('orbit', new THREE.InstancedBufferAttribute(new Float32Array(paths), 4));
  geo.setAttribute('flight', new THREE.InstancedBufferAttribute(new Float32Array(flights), 4));
  geo.instanceCount = paths.length / 4;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...painterlyAir().uniforms, uFlightTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 orbit, flight;
      attribute float tone;
      uniform float uFlightTime;
      varying vec3 vWorld;
      varying float vTone;
      void main() {
        float t = uFlightTime, phase = flight.z;
        float a = t*flight.y + flight.x + .085*sin(.83*t+phase);
        float wheel = sin(2.*a + phase);
        vec3 centre = orbit.xyz + vec3(cos(a)*orbit.w,1.82*wheel,.68*sin(a)*orbit.w);
        vec3 forward = normalize(vec3(-sin(a),3.64*cos(2.*a+phase)/orbit.w,.68*cos(a)));
        vec3 right = normalize(vec3(forward.z,0.,-forward.x));
        vec3 up = cross(forward,right);
        float bank = -.34 + .21*wheel;
        float effort = smoothstep(-.12,.63,sin(t*1.75+phase));
        float beat = t*15.3+phase;
        float arm = .24 + effort*.65*sin(beat);
        float wing = -.24 + effort*.83*sin(beat-.83);
        float first = min(abs(position.x),.42), last = max(0.,abs(position.x)-.42);
        float span = sign(position.x)*(first*cos(arm)+last*cos(wing));
        float rise = position.y + first*sin(arm)+last*sin(wing);
        vWorld = centre + flight.w * (forward*position.z
          + right*(span*cos(bank)-rise*sin(bank)) + up*(rise*cos(bank)+span*sin(bank)));
        vTone = tone*(.82+.18*sin(arm+bank));
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld,1.);
      }`,
    fragmentShader: AIR + /* glsl */ `
      varying vec3 vWorld;
      varying float vTone;
      void main() {
        vec3 plumage = mix(vec3(.013,.021,.065),vec3(.83,.79,.62),vTone*vTone);
        gl_FragColor = vec4(air(lit(plumage,.22,.56),vWorld),1.);
      }`,
  });
  const flock = new THREE.Mesh(geo, mat);
  flock.name = 'coastal-swifts';
  flock.frustumCulled = false;
  return flock;
}
