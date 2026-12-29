import * as THREE from 'three';
import { painterlyAir } from './air';
import { shadowed } from './paint';
import type { RootSpan } from './groveRoots';

const TAU = 2 * Math.PI;
const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/** One unwelded junction per branch, one closed ring shared across every seam.
 * The first pair of wood coordinates are the unit circle, so the painted grain
 * can follow a corkscrew limb without a discontinuity along its length. */
export class Branches {
  private readonly points: number[] = [];
  private readonly grain: number[] = [];
  private readonly indices: number[] = [];
  private readonly tint: number[] = [];
  private readonly rootsByVertex: RootSpan[] = [];
  private serial = 0;

  constructor(private readonly base: THREE.Color) {}

  limb(knots: THREE.Vector3[], root: number, tip: number, rows: number, sides: number, flare = 0) {
    const path = new THREE.CatmullRomCurve3(knots);
    const phase = 1.81 * ++this.serial;
    const start = this.points.length / 3;
    const tangent = path.getTangent(0);
    const right = new THREE.Vector3().crossVectors(tangent, Math.abs(tangent.y) > .83 ? X : UP).normalize();
    const across = new THREE.Vector3(), axis = new THREE.Vector3(), last = knots[0].clone();
    const point = new THREE.Vector3(), turn = new THREE.Quaternion();
    const color = this.base;
    let arc = 0;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      path.getPoint(t, point);
      path.getTangent(t, axis);
      arc += point.distanceTo(last);
      last.copy(point);
      right.applyQuaternion(turn.setFromUnitVectors(tangent, axis)).normalize();
      tangent.copy(axis);
      across.crossVectors(tangent, right).normalize();
      const foot = Math.max(0, 1 - t * 2.65);
      const radius = (tip + (root - tip) * (1 - t) ** .86) * (1 + flare * foot * foot);
      const row = start + j * sides;
      for (let i = 0; i < sides; i++) {
        const a = TAU * i / sides + phase + .29 * t;
        const u = Math.cos(a), v = Math.sin(a);
        const bead = .045 * Math.sin(3 * a + 2 * t) + (.018 + .055 * foot) * Math.cos(5 * a - t);
        const r = radius * (1 + bead);
        this.points.push(point.x + r * (u * right.x + v * across.x),
          point.y + r * (u * right.y + v * across.y), point.z + r * (u * right.z + v * across.z));
        this.grain.push(u, v, arc + phase, radius);
        const tone = (.91 + .13 * t + .64 * bead) * (1 - .16 * foot);
        this.tint.push(color.r * tone, color.g * tone, color.b * tone);
        if (j) {
          const a = row + i, b = row + (i + 1) % sides;
          this.indices.push(a - sides, b - sides, a, a, b - sides, b);
        }
      }
    }
    // Ends are buried into the parent, ground or sprays. Close the exposed
    // cross section at each end without making a duplicate longitudinal seam.
    for (let i = 1; i < sides - 1; i++) {
      const last = start + rows * sides;
      this.indices.push(start, start + i + 1, start + i, last, last + i, last + i + 1);
    }
    return path;
  }

  roots(origin: THREE.Vector3, scale: number, count: number, compact: boolean) {
    const sides = compact ? 5 : 7;
    for (let j = 0; j < count; j++) {
      const first = this.points.length / 3;
      const a = TAU * j / count + .18 * Math.sin(j * 1.7);
      const reach = scale * (1.82 + .42 * Math.cos(j * 4.1));
      const knot = (r: number, h: number, turn: number) =>
        new THREE.Vector3(origin.x + reach * r * Math.cos(a + turn), h * scale,
          origin.z + reach * r * Math.sin(a + turn));
      this.limb([origin, knot(.3, .58, .13), knot(.68, .28, -.07), knot(1, -.34, .18)],
        scale * .35, scale * .055, compact ? 4 : 5, sides);
      this.rootsByVertex.push({ first, end: this.points.length / 3, sides });
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    g.setAttribute('wood', new THREE.Float32BufferAttribute(this.grain, 4));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 3));
    if (this.rootsByVertex.length) g.userData.rootSpans = this.rootsByVertex;
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Keep spray origins and bole on the same gentle windward curve. */
export function spruceAxis(y: number) {
  return new THREE.Vector3(.18 * Math.sin(.47 * y) - .047 * Math.sin(1.06 * y),
    y, .135 * Math.sin(.32 * y) + .03 * Math.sin(.93 * y));
}

export function barkMaterial() {
  const varyings = 'varying vec4 vBark; varying vec3 vWoodWorld, vWoodN, vWoodTint;';
  return shadowed(painterlyAir(), {
    key: 'grove-bark-grain',
    vertexPars: 'attribute vec4 wood; attribute vec3 tint;' + varyings,
    vertex: `#include <begin_vertex>
      mat4 tree = modelMatrix;
      #ifdef USE_INSTANCING
        tree *= instanceMatrix;
      #endif
      vWoodWorld = (tree * vec4(transformed, 1.)).xyz;
      vWoodN = inverseTransformDirection(normalize(transformedNormal), viewMatrix);
      vWoodTint = tint;
      vBark = wood;`,
    fragmentPars: varyings,
    fragment: `
      vec3 n = normalize(vWoodN);
      vec2 ring = vBark.xy;
      float y = vBark.z;
      // The seam crosses an integer number of grooves. A knot pushes the
      // adjacent strokes apart. Microscopic cuts fade below a pixel.
      float a = atan(ring.y, ring.x + 1e-6);
      float knot = sin(3.*a + 1.8*y + .38*sin(4.*y));
      float phi = 12.*a + 1.18*knot + .72*sin(2.*a - y*1.76);
      float detail = 1. - smoothstep(.028,.18,length(fwidth(vWoodWorld)));
      float cut = .5 + .5 * sin(phi);
      float ridge = smoothstep(.19,.98,cut);
      vec3 du = dFdx(vWoodWorld), dv = dFdy(vWoodWorld);
      vec3 tx = cross(dv,n), ty = cross(n,du);
      float det = dot(du,tx);
      float paint = .0049 * ridge * min(1.,vBark.w*4.);
      vec3 slope = sign(det)*(dFdx(paint)*tx+dFdy(paint)*ty);
      n = normalize(n - slope*detail/max(1e-7,abs(det)));
      vec3 bark = vWoodTint * (1. + .083*knot + detail*(.26*ridge-.107));
      bark += detail*vec3(.054,.020,.008)*smoothstep(.85,1.,cut);
      float lichen = smoothstep(.53,.83,n.y+.39*aNoise(vWoodWorld.xz*3.4));
      bark = mix(bark,vec3(.138,.265,.072),.39*lichen);
      bark = mix(bark,vec3(.74,.87,.97),.82*uFrost*smoothstep(.38,.86,n.y));
      float direct = smoothstep(-.28,.79,dot(n,uSun))*sunReach();
      vec3 c = lit(bark,direct,.65+.25*n.y) + bark*(lampsOnFace(vWoodWorld,n)+stormLight(vWoodWorld,n));
      gl_FragColor = vec4(air(c,vWoodWorld),1.);`,
  });
}
