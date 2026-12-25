import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './air';
import { createCutStone, pointedArch } from './cutStone';
import { shadowed } from './paint';

/** The circular window stands on the end arch of the processional court. */
export function createRoseWindow() {
  const group = new THREE.Group();
  group.name = 'sanctum-rose-window';
  const stone = createCutStone('#9b8c88', 'wall');
  const frame: THREE.BufferGeometry[] = [];
  const panes: THREE.BufferGeometry[] = [];
  const colors = ['#aa6f53', '#5d829f', '#b69b63', '#857299'];
  const point = (r: number, a: number, z = 0) => new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z);
  const bar = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
    const delta = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, delta.length(), 8);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
    const mid = a.clone().lerp(b, 0.5);
    frame.push(geometry.translate(mid.x, mid.y, mid.z).toNonIndexed());
    geometry.dispose();
  };
  const glazing = (shape: THREE.Shape, angle: number, color: string) => {
    const source = new THREE.ShapeGeometry(shape, 12);
    const pane = source.toNonIndexed();
    source.dispose();
    pane.rotateZ(angle).translate(0, 0, -0.12);
    const tint = new THREE.Color(color);
    const rgb = new Float32Array(pane.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    pane.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    panes.push(pane);
  };
  // Short wedge stones turn the outside molding. A small reveal shows each radial joint.
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16 + 0.002, b = (i + 1) * Math.PI / 16 - 0.002;
    const outer = (i % 8 === 0 ? 9.02 : 8.86);
    const wedge = new THREE.Shape();
    wedge.absarc(0, 0, outer, a, b, false);
    wedge.absarc(0, 0, 8.12, b, a, true);
    wedge.closePath();
    frame.push(new THREE.ExtrudeGeometry(wedge, { depth: 0.68, bevelEnabled: true,
      bevelSegments: 1, steps: 1, bevelSize: 0.045, bevelThickness: 0.05, curveSegments: 6 }));
  }
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 1.38);
  leaf.bezierCurveTo(-0.96, 2.35, -2.24, 5.96, 0, 7.68);
  leaf.bezierCurveTo(2.24, 5.96, 0.96, 2.35, 0, 1.38);
  const outline = leaf.getSpacedPoints(36).slice(0, -1).map(p => new THREE.Vector3(p.x, p.y, 0.12));
  for (let i = 0; i < 8; i++) {
    const angle = Math.PI * i / 4;
    glazing(leaf, angle, colors[i % colors.length]);
    const lead = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 40, 0.142, 7, true);
    frame.push(lead.rotateZ(angle).toNonIndexed());
    lead.dispose();
    const axis = angle + Math.PI / 2 + Math.PI / 8;
    bar(point(1.22, axis, 0.16), point(5.9, axis, 0.16), 0.14);
    for (const fork of [-1, 1]) bar(point(5.9, axis, 0.16), point(8.19, axis + fork * 0.17, 0.16), 0.115);
  }
  const eye = new THREE.Shape();
  eye.absarc(0, 0, 1.27, 0, 2 * Math.PI, false);
  glazing(eye, 0, '#b89958');
  const rim = new THREE.TorusGeometry(1.32, 0.20, 8, 32);
  frame.push(rim.toNonIndexed());
  rim.dispose();

  const glass = shadowed(painterlyAir(), {
    key: 'sanctum-colored-glass', side: THREE.DoubleSide,
    vertexPars: 'varying vec3 vWorld; varying vec2 vGlass;',
    vertex: `#include <begin_vertex>
      vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vGlass = position.xy;`,
    fragmentPars: 'varying vec3 vWorld; varying vec2 vGlass;',
    fragment: `
      float wash = smoothstep(0.34, 0.68, aNoise(vGlass * 0.81) + 0.12 * aNoise(vGlass * 3.1));
      vec3 pigment = diffuseColor.rgb * (0.82 + 0.34 * wash);
      vec3 transmitted = pigment * (uSkyCol + uSunCol * (0.58 + 0.48 * wash));
      gl_FragColor = vec4(air(transmitted, vWorld), 0.74 + 0.14 * wash);`,
  });
  glass.vertexColors = true;
  glass.transparent = true;
  glass.depthWrite = false;
  const tracery = new THREE.Mesh(mergeGeometries(frame), stone);
  tracery.castShadow = true;
  tracery.receiveShadow = true;
  group.add(tracery, new THREE.Mesh(mergeGeometries(panes), glass));
  for (const piece of [...frame, ...panes]) piece.dispose();
  const arch = pointedArch(8.30, 0.96, 1.6, createCutStone('#9c8c83', 'arch'));
  arch.position.y = -19.90;
  group.add(arch);
  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.12, 21.0, 1.78), stone);
    pier.position.set(side * 8.51, -10.25, -0.12);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
  }
  return group;
}
