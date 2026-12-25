// Small Magic v2.2.1 flames.js (MIT, Copyright (c) 2026 Patch).
// Fire in the game's braziers has a permanent fuel source and no ground-state texture.
import * as THREE from 'three';
import { AIR, painterlyAir } from './air';

export interface Brazier { x: number; y: number; z: number; width: number; height: number; cup?: boolean }

const fireColor = /* glsl */ `
vec3 fireCol(float hot) {
  vec3 c = mix(vec3(0.6, 0.03, 0.0), vec3(1.0, 0.24, 0.02), smoothstep(0.0, 0.32, hot));
  c = mix(c, vec3(1.0, 0.6, 0.1), smoothstep(0.28, 0.62, hot));
  c = mix(c, vec3(1.0, 0.92, 0.6), smoothstep(0.62, 0.98, hot));
  // (its heart is brighter than a screen can show: the page lets that glow)
  return c * (1.0 + 1.6 * hot * hot);
}
`;
export function createBrazierFire(braziers: readonly Brazier[]) {
  const group = new THREE.Group();
  group.name = 'brazier-fire';
  const time = {value: 0};
  const uniforms = {...painterlyAir().uniforms,uNow:time,uTime:time};
  const cardMaterial = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: AIR + `
      attribute vec4 iP; attribute vec4 iS;
      varying vec2 vUv; varying vec3 vW; varying vec3 vQ; flat varying vec4 vI; flat varying vec2 vF;
      void main() {
        // (each card faces where the eye stands)
        vec2 f = normalize(cameraPosition.xz - iP.xz + vec2(1e-4, 0.0)), r = vec2(-f.y, f.x);
        vec3 w = iP.xyz + vec3(r.x, 0.0, r.y) * position.x * iS.x + vec3(0.0, position.y * iS.y, 0.0);
        vQ = w;
        // it leans with the wind, most at its top, and a gust lays it over
        w.xz += (uWind.xy * uWind.z * 0.3) * position.y * position.y * iS.y;
        vUv = position.xy; vW = w; vI = vec4(iP.w, iS.z, 0.0, iS.w); vF = vec2(iP.y, iS.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: AIR + fireColor + `
      varying vec2 vUv; varying vec3 vW; varying vec3 vQ; flat varying vec4 vI; flat varying vec2 vF;
      void main() {
        float y = vUv.y, heat = vI.x;
        float rise = pow(clamp(heat, 0.0, 1.0), 0.6);
        // Everything below is a matter of where the point is in the world (as it stood before the wind leaned it).
        // tongues: each sways more the higher it goes
        vec2 p = vQ.xz + (vec2(aNoise(vec2(vQ.x * 0.7 + vQ.z * 0.5, vQ.y * 0.8 - uNow * 1.6)), aNoise(vec2(vQ.z * 0.7 - vQ.x * 0.5 + 9.0, vQ.y * 0.8 - uNow * 1.6))) - 0.5) * 0.8 * y;
        // the fire stands higher here and lower there, and that wanders (mostly low, and here and there one that stands tall)
        float tn = aNoise3(vec3(p * 2.2, uNow * 0.9)) * 0.6 + aNoise3(vec3(p * 5.5 + 7.0, uNow * 1.8)) * 0.4;
        float top = min(0.14 + 1.5 * tn * tn, 1.0);
        // the air eats at it, upward and fast
        float lick = aNoise3(vec3(p.x * 2.6, vQ.y * 2.3 - uNow * 3.6, p.y * 2.6)) * 0.6 + aNoise3(vec3(p.x * 6.5, vQ.y * 5.2 - uNow * 6.0, p.y * 6.5)) * 0.4;
        float d = (top * rise - y) + (lick - 0.5) * 0.6 * (0.35 + y) * min(1.0, rise * 1.6 + 0.08);
        float side = 1.0 - smoothstep(0.5, 1.0, abs(vUv.x));
        d = d * side - (1.0 - side) * 0.35;
        float a = smoothstep(0.0, 0.05, d);
        // scraps of flame come away above it
        float scrap = smoothstep(0.74, 0.82, lick) * step(0.0, -d) * (1.0 - smoothstep(0.0, 0.3, -d)) * side;
        // hot at its heart and low down, redder at its edge and its top, and streaked upward as fire is
        float streak = aNoise3(vec3(p.x * 8.0, vQ.y * 1.4 - uNow * 4.5, p.y * 8.0));
        float hot = clamp(smoothstep(0.0, 0.5, d) * (1.0 - 0.5 * y) + (streak - 0.5) * 0.3, 0.0, 1.0) * a + scrap * 0.3;
        // (its foot is lost in what it burns: it has no bottom edge)
        // (and it fades in over the first hand's breadth above the ground, however tall or short it stands)
        a = max(a, scrap * rise) * smoothstep(0.0, 0.3, (vW.y - vF.x) + (lick - 0.5) * 0.12) * smoothstep(0.0, 0.1, heat);
        // (near at hand the fire is its flames: the wide cards go faint, those on the ground most)
        float nearby = smoothstep(6.0, 16.0, distance(cameraPosition.xz, vQ.xz));
        a *= vI.w > 0.5 ? 0.1 + 0.9 * nearby : 0.4 + 0.6 * nearby;
        // A small cup has solid tongues in the foreground. Retain the backing
        // glow only around their roots, then let it take over at distance.
        if (vI.w < -.5) a *= mix(1.-smoothstep(.17,.62,y),1.,nearby);
        if (a < 0.004) discard;
        gl_FragColor = vec4(fireCol(hot) * a, a * 0.85);
      }`,
  });
  const tongueMaterial = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: AIR + `
      attribute vec4 iP; attribute vec4 iS;
      varying vec3 vW; varying vec3 vN; varying vec3 vK; flat varying float vCup;
      void main() {
        float seed = iS.x, v = position.y;
        float heat = iP.w;
        float rise = pow(clamp(heat, 0.0, 1.0), 0.6) * smoothstep(0.0, 0.1, heat);
        // each time it stands up: how long that lasts, how far through it is, and two numbers of its own
        float T = 0.75 + 0.85 * fract(seed * 7.13), tt = uNow / T + seed * 13.7, ph = fract(tt);
        float r1 = aHash(vec2(floor(tt), seed * 91.0)), r2 = aHash(vec2(seed * 17.0, floor(tt) + 3.0));
        float H = iS.y * rise * (0.45 + 0.75 * r1);
        float grow = smoothstep(0.0, 0.25, ph) * (1.0 - smoothstep(0.82, 1.0, ph));
        // the neck that parts its top from it
        float neck = 0.5 + 0.2 * r2, parted = smoothstep(0.5, 0.72, ph), above = smoothstep(neck - 0.04, neck + 0.04, v);
        // its girth: full low down, drawn in to a point, with swellings that climb it
        float girth = (0.62 + 0.38 * smoothstep(0.0, 0.2, v)) * pow(max(1.0 - v, 0.0), 0.9);
        girth *= 1.0 + 0.32 * v * sin(v * 8.0 - uNow * (6.0 + 3.0 * r1) + seed * 9.0);
        float gap = (v - neck) / .11;
        girth *= 1.0 - parted * exp(-gap * gap);
        girth *= mix(1.0, 1.0 - smoothstep(0.68, 1.0, ph), above);
        float far = 1.0 - smoothstep(17.0, 22.0, distance(cameraPosition.xz, iP.xz));
        float R = iS.z * (0.8 + 0.35 * H) * girth * sqrt(grow) * far * step(0.02, rise);
        // Draw the tip of each small tongue to a point before it separates.
        R *= 1. - iS.w * .78 * smoothstep(.45,.98,v);
        float y = (v * grow + above * parted * (ph - 0.5) * 0.8) * H;
        // its middle line snakes, in bends that climb it
        // Follow the live height. Without this, a dying tongue stretches
        // horizontally as its height approaches zero in a sheltered cup.
        float up = pow(v, 1.4) * H * mix(1., grow * .65, iS.w);
        vec2 bend = (vec2(aNoise(vec2(seed * 40.0, v * 2.2 - uNow * 2.4)), aNoise(vec2(seed * 23.0 + 9.0, v * 2.2 - uNow * 2.4))) - 0.5) * 0.9 * up;
        // Keep the tip turning as the neck separates from the core.
        float flick = sin(v * 8.5 - uNow * 5. + seed * 19.);
        bend += iS.w * vec2(flick,-flick*.67) * .091 * up;
        vec3 w = iP.xyz + vec3(bend.x, y, bend.y);
        // the wind leans it, a gust lays it over, a whirlwind drags it round, a singularity draws it up
        w.xz += (uWind.xy * uWind.z * 0.3) * up * 1.4;
        w.xz += position.xz * R;
        // (its skin faces outward, and a little upward where it draws in)
        vN = normalize(vec3(position.x, 0.4 + 0.5 * v, position.z));
        vCup = iS.w; vW = w; vK = vec3(seed, above * parted, v);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: AIR + fireColor + `
      varying vec3 vW; varying vec3 vN; varying vec3 vK; flat varying float vCup;
      void main() {
        float v = vK.z;
        // what climbs through it: it eats the top ragged, and carries the tones up with it
        float eat = aNoise3(vec3(vW.x * 6.0 + 3.0, vW.y * 4.5 - uNow * 6.0, vW.z * 6.0));
        if (vCup < .5 && eat * smoothstep(0.5, 1.0, v) > 0.58) discard;
        // (one that stands right at the eye goes thin: it is walked through, not into)
        float a = smoothstep(0.4, 1.5, distance(cameraPosition, vW));
        if (a < 0.02) discard;
        float flow = aNoise3(vec3(vW.x * 4.0, vW.y * 3.2 - uNow * 4.2, vW.z * 4.0));
        flow += vCup * (eat - .5) * smoothstep(.48,1.,v);
        float facing = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        // hot where it is looked into and low down; what has come away from it is redder
        float hot = clamp(pow(facing, 1.25) * 1.35 * (1.0 - 0.8 * pow(v, 0.85)) + (flow - 0.5) * 0.45 - 0.3 * vK.y, 0.0, 1.0);
        // three tones, laid flat as paint is
        float aa = fwidth(hot) * 1.2 + 0.008;
        float tone = 0.17 + 0.33 * smoothstep(0.32 - aa, 0.32 + aa, hot) + 0.36 * smoothstep(0.62 - aa, 0.62 + aa, hot);
        gl_FragColor = vec4(fireCol(tone), a);
      }`,
  });
  const vertices: number[] = [], indices: number[] = [];
  const rings=14, sides=12;
  for (let r=0;r<=rings;r++) {
    for (let j=0;j<sides;j++) {
      const a=j/sides*Math.PI*2;
      vertices.push(Math.cos(a),r/rings,Math.sin(a));
      if (r === rings) continue;
      const i=r*sides+j, k=r*sides+(j+1)%sides;
      indices.push(i,k,k+sides,i,k+sides,i+sides);
    }
  }
  const positions: number[] = [], shapes: number[] = [];
  const fraction = (v: number) => v-Math.floor(v);
  for (const {x,y,z,width,height,cup} of braziers) {
    const seed = fraction(x*0.327+z*0.719);
    const card = new THREE.InstancedBufferGeometry();
    card.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0,1,0,0,1,1,0,-1,1,0],3));
    card.setIndex([0,1,2,0,2,3]);
    card.setAttribute('iP',new THREE.InstancedBufferAttribute(new Float32Array([x,y,z,1]),4));
    card.setAttribute('iS',new THREE.InstancedBufferAttribute(new Float32Array([width*0.63,height*(cup ? 1.36 : 1.75),seed,cup ? -1 : 0]),4));
    card.instanceCount = 1;
    card.boundingSphere = new THREE.Sphere(new THREE.Vector3(x,y+height*0.5,z),height*2);
    const face = new THREE.Mesh(card,cardMaterial);
    face.renderOrder=6;
    group.add(face);
    for (let j=0;j<(cup ? 8 : 5);j++) {
      const h1=fraction(Math.sin(seed*127.1+j*311.7)*43758.5453);
      const h2=fraction(Math.sin(seed*269.5+j*183.3)*43758.5453);
      const h3=fraction(Math.sin(seed*419.2+j*71.9)*43758.5453);
      positions.push(x+(h1-0.5)*width*0.78,y+h3*height*(cup ? .023 : .14),z+(h2-0.5)*width*0.78,1);
      shapes.push(h1*7.3+h2+j,height*(0.8+0.44*h2),width*(0.13+0.16*h3*h3),cup ? 1 : 0);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  geometry.setAttribute('iP',new THREE.InstancedBufferAttribute(new Float32Array(positions),4));
  geometry.setAttribute('iS',new THREE.InstancedBufferAttribute(new Float32Array(shapes),4));
  geometry.instanceCount=shapes.length/4;
  const tongues=new THREE.Mesh(geometry,tongueMaterial);
  tongues.frustumCulled=false;
  tongues.renderOrder=5;
  group.add(tongues);
  return {group,material:cardMaterial};
}
