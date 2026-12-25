import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './air';
import { shadowed } from './paint';

/** Concentric courses, a six-point compass in bronze and a travelling tide mark.
 * Work in metres so the grooves keep their width across differently sized arcs. */
export function tideCourtFloor(accent: string, clock: THREE.IUniform<number>) {
  const material = shadowed(painterlyAir(), {
    key: 'tide-court',
    vertexPars: 'varying vec3 vCourtWorld; varying vec2 vCourt;',
    vertex: `#include <begin_vertex>
      vCourtWorld = (modelMatrix * vec4(position,1.)).xyz;
      vCourt = position.xy;`,
    fragmentPars: `
      varying vec3 vCourtWorld;
      varying vec2 vCourt;
      uniform float courtTime;
      float courtStroke(float dist, float halfWidth, float pixel) {
        return (1.0-smoothstep(max(0., halfWidth-pixel*.6),halfWidth+pixel*.6,abs(dist)))
          * min(1.,halfWidth*2./pixel);
      }`,
    fragment: `
      vec2 p = vCourt;
      float r = max(.001,length(p));
      float pixel = max(.002, .7*(length(dFdx(p))+length(dFdy(p))));
      float a = atan(p.y,p.x+.00001);
      float tau = 6.2831853;
      float row = floor(r/1.55);
      float blocks = max(6.,6.*floor(row*.75+1.));
      float cell = (a/tau+.5)*blocks+.5*mod(row,2.);
      float seed = aHash(vec2(row,mod(floor(cell),blocks)));
      float radial = fract(r/1.55)*1.55;
      float along = (fract(cell)-.5)*tau*r/blocks;
      float joint = min(min(radial,1.55-radial),tau*r*.5/blocks-abs(along));
      float fleck = aNoise(p*vec2(1.1,3.5)+aNoise(p*.65));
      vec3 stone = mix(vec3(.31,.35,.385),vec3(.59,.53,.42),.18+.56*seed);
      stone *= .93+.09*smoothstep(.42,.55,fleck)+.07*aNoise(p*.55);
      float border = min(abs(r-9.3),abs(r-21.7));
      stone *= mix(vec3(1.),vec3(.50,.62,.73),1.-smoothstep(.55,.58+pixel,border));
      stone *= 1.+.17*courtStroke(joint-.076,.046,pixel)-.61*courtStroke(joint,.027,pixel);
      float fold = mod(a+tau/12.,tau/6.)-tau/12.;
      vec2 ray = vec2(cos(fold),abs(sin(fold)))*r;
      float spear = max(ray.y-.23*(8.95-ray.x),2.15-ray.x);
      float diamond = abs(r-21.7)+abs(sin(a*12.))*1.7;
      float ripple = r-15.5-.62*sin(6.*a)-.16*sin(18.*a);
      float lines = min(min(abs(border-.47),abs(r-2.12)),abs(r-24.15));
      float inset = min(lines-.068,min(spear,diamond-.39));
      vec3 brass = mix(vec3(.37,.185,.063),vec3(.86,.59,.245),.18+.5*fleck+.25*step(0.,fold));
      stone *= 1.-.64*courtStroke(inset,.05,pixel);
      stone = mix(stone,brass,1.-smoothstep(-.025-pixel*.5,pixel*.5,inset));
      stone = mix(stone,vec3(.08,.13,.15),courtStroke(ripple,.135,pixel));
      float sun = smoothstep(-.05,.5,uSun.y)*sunReach();
      vec3 color = lit(stone,sun,1.);
      float tide = pow(.5+.5*cos(3.*a-courtTime*.72),7.);
      float mark = courtStroke(ripple,.063,pixel)*(.20+tide*.72)+
        (1.-smoothstep(.16,.19+pixel,diamond))*.48;
      color += totalEmissiveRadiance*mark;
      gl_FragColor = vec4(air(color,vCourtWorld),1.);`,
  });
  material.emissive.set(accent);
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader,renderer) => {
    compile.call(material,shader,renderer);
    shader.uniforms.courtTime = clock;
  };
  return material;
}

/** Six stepped sockets with a bronze neck and two stone cornices per marker. */
export function courtMarkers(root: THREE.Group, offset: number, stone: THREE.Material,
  bronze: THREE.Material, crystal: THREE.Material) {
  const batches = new Map<THREE.Material,THREE.BufferGeometry[]>();
  for (let i=0; i<6; i++) {
    const a = offset + i*Math.PI/3;
    const part = (material: THREE.Material, geo: THREE.BufferGeometry, height: number, radius=26.8) => {
      geo.rotateY(-a).translate(Math.cos(a)*radius,height,Math.sin(a)*radius);
      if (!batches.has(material)) batches.set(material,[]);
      batches.get(material)!.push(geo);
    };
    const course = (material: THREE.Material, bottom: number, top: number, lo: number, hi: number) =>
      part(material,new THREE.CylinderGeometry(top,bottom,hi-lo,8), (hi+lo)*.5);
    course(stone,1.54,1.47,.12,.63);
    course(stone,1.42,1.02,.63,1.03);
    course(bronze,1.08,1.08,1.03,1.18);
    course(stone,1.01,.69,1.18,5.53);
    course(bronze,.76,.84,5.53,5.7);
    course(stone,.85,1.07,5.7,6.02);
    course(stone,1.07,.98,6.02,6.24);
    course(bronze,.92,.48,6.24,6.55);
    part(crystal,new THREE.OctahedronGeometry(.56).scale(1,1.95,1),7.2);
    part(bronze,new THREE.BoxGeometry(.38,2.93,.37),3.4,26.03);
    part(crystal,new THREE.BoxGeometry(.16,2.55,.16),3.4,25.86);
  }
  for (const [material,parts] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(parts.map(p=>p.index ? p.toNonIndexed() : p)),material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
}
