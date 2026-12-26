import * as THREE from 'three';
import type { FrustumScheduler } from './FrustumScheduler';
import type { WorldLook } from './look';
import { WATER_LEVEL } from './waterSurface';
import { renderedGround, type HeightAt } from './renderedGround';
import { BANK_STREAMS, streamPoint, type BankStream } from './bankStreams';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';

/** Sample the displayed triangles, including the coarser mobile shoreline.
 * Fade the current where the bed dips below the river surface. */
function streamGeometry(s: BankStream, heightAt: HeightAt) {
  const positions = [], coords = [], indices = [];
  const rows = Math.ceil(s.run * 8), cols = 16;
  const basin = streamPoint(s, 10.3, 0);
  const level = s.pool ? heightAt(basin.x, basin.z) + .16 : WATER_LEVEL;
  for (let j = 0; j <= rows; j++) {
    const d = j * s.run / rows;
    for (let i = 0; i <= cols; i++) {
      const side = i * 2 / cols - 1;
      const { x, z, pool } = streamPoint(s, d, side);
      const bed = heightAt(x, z);
      const depth = .028 + (.10 + .035 * Math.cos(3.1*d)) * (1-side*side);
      const wet = s.pool ? 0 : 1 - THREE.MathUtils.smoothstep(bed, level - .26, level + .04);
      const y = s.pool ? THREE.MathUtils.lerp(bed+depth, level, pool) : Math.max(bed+depth, level+.055);
      positions.push(x, y, z);
      coords.push(side, d, pool, wet);
      if (i < cols && j < rows) {
        const a = j * (cols+1) + i;
        indices.push(a, a+cols+1, a+1, a+1, a+cols+1, a+cols+2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('flow', new THREE.Float32BufferAttribute(coords,4));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function springWater(time: THREE.Uniform<number>, rain: THREE.Uniform<number>) {
  const varyings = 'varying vec4 vFlow; varying vec3 vWorld, vUp;';
  const material = shadowed(painterlyAir(), {
    key: 'spring-water', side: THREE.DoubleSide,
    vertexPars: varyings + 'attribute vec4 flow;',
    vertex: `#include <begin_vertex>
      vFlow = flow;
      vWorld = position;
      vUp = normal;`,
    fragmentPars: varyings + 'uniform float uFlowTime, uRain;',
    fragment: /* glsl */ `
      float d = vFlow.y, pool = vFlow.z;
      float t = uFlowTime*(1.+.36*uRain);
      float drift = d - t;
      float crossFlow = vFlow.x;
      float noiseA = aNoise(vec2(crossFlow*3.2,drift*1.6));
      float noiseB = aNoise(vWorld.xz*5. + vec2(.4*t,-.54*t));
      noiseA = mix(noiseA, aNoise(vWorld.xz*2.3 + vec2(.12*t,.06*t)),pool);
      float bank = abs(crossFlow)+.11*(noiseB-.5);
      float fade = (1.-smoothstep(.78,1.,bank))*smoothstep(0.,.28,d)
        *(1.-vFlow.w)*(1.-smoothstep(11.25,12.,d));
      float range = length(cameraPosition-vWorld);
      fade *= 1.-smoothstep(96.,145.,range);
      if (fade < .01) discard;

      // Shallow jade at the edges, blue sky in the deeper centre. Bent,
      // interrupted wavelets leave open windows onto the submerged gravel.
      vec3 eye = normalize(cameraPosition-vWorld);
      vec3 n = normalize(vUp + vec3(noiseA-.5,0.,noiseB-.5)*.23);
      float grazing = 1.-clamp(abs(dot(eye,n)),.0,1.);
      float sun = sunReach();
      float mirror = grazing*grazing;
      vec3 bed = mix(vec3(.032,.245,.268),vec3(.135,.525,.429),bank*.77+noiseA*.22);
      vec3 tint = lit(bed,.51*sun,.95);
      tint += vec3(.026,.115,.052) * (1.-.55*uSquall);
      tint *= vec3(.94,1.14,.88);
      tint = mix(tint,cloudSky()*vec3(.72,1.38,.88),.12+.42*mirror);
      float arc = d*4.4 + crossFlow*crossFlow*1.2 + noiseA*2.1 + noiseB*.42 - t*3.4;
      float breaker = smoothstep(.86,.996,cos(arc*2.)) * smoothstep(.44,.78,noiseB);
      float line = smoothstep(.63,.87,noiseA)*smoothstep(.37,.8,noiseB);
      float beads = smoothstep(.55,.82,noiseB)*smoothstep(.61,.96,bank);
      float ripple = .39*breaker + .28*line + .39*beads;
      float current = sin(23.*crossFlow + 2.6*d + 2.4*noiseA - t);
      ripple += .34*smoothstep(.92,1.,current)*smoothstep(.52,.75,noiseB)*(1.-pool);
      ripple *= 1.-smoothstep(13.,34.,range);
      vec3 glint = mix(cloudSky(),cloudSun(),.65*sun);
      tint += glint * (ripple + .035 + .13*noiseB);
      float alpha = clamp(.53 + .14*mirror + .13*pool + .54*ripple + .05*uRain,0.,.94);
      gl_FragColor = vec4(air(tint,vWorld),alpha*fade);`,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uFlowTime = time;
    shader.uniforms.uRain = rain;
  };
  material.transparent = true;
  material.depthWrite = false;
  material.forceSinglePass = true;
  return material;
}

export class RiverCascades {
  readonly group = new THREE.Group();
  private readonly time = new THREE.Uniform(0);
  private readonly rain = new THREE.Uniform(0);
  private readonly material = springWater(this.time, this.rain);
  private readonly patches: THREE.Mesh[] = [];

  constructor(private reduceMotion: boolean, terrain?: THREE.Group) {
    this.group.name = 'river-cascades';
    const heightAt = renderedGround(terrain);
    for (const spec of BANK_STREAMS) {
      const mesh = new THREE.Mesh(streamGeometry(spec, heightAt), this.material);
      mesh.name = spec.name;
      mesh.receiveShadow = true;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.patches.push(mesh);
    }
  }

  applyLook(look: WorldLook) { this.rain.value = look.wetnessAmount; }

  setReduceMotion(reduceMotion: boolean) { this.reduceMotion = reduceMotion; }

  update(dt: number, scheduler?: FrustumScheduler) {
    let visible = false;
    for (const mesh of this.patches) {
      const { center, radius } = mesh.geometry.boundingSphere!;
      mesh.visible = scheduler?.isSphereVisible(center.x, center.y, center.z, radius, 165) ?? true;
      visible ||= mesh.visible;
    }
    if (visible && !this.reduceMotion) this.time.value += dt;
  }

  dispose() {
    for (const mesh of this.patches) mesh.geometry.dispose();
    this.patches.length = 0;
    this.material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
