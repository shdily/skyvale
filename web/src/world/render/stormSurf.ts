import * as THREE from 'three';
import { STORM_REEF } from './regionalSky';
import { OCEAN_VERTEX } from './stormSea';

const WISP = /* glsl */ `
float wispHash(vec2 p) {
  p = fract(p * vec2(.1031,.11369));
  p += dot(p,p.yx+19.19);
  return fract((p.x+p.y)*p.y);
}
float wisp(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(wispHash(i),wispHash(i+vec2(1,0)),f.x),
             mix(wispHash(i+vec2(0,1)),wispHash(i+vec2(1,1)),f.x),f.y);
}
`;

// Coarse, stationary banks. The density moves inside them with the sea wind.
const BANKS = [
  [-262, 5.4, -53, 86, 14, 32],
  [-212, 2.6, -29, 70,  9, 29],
  [-280, 5.0,   5, 89, 15, 47],
  [-168, 3.1,  37, 78, 10, 23],
  [-120, 2.2, -42, 46,  8, 31],
] as const;

function mistBanks(uniforms: Record<string, THREE.IUniform>) {
  const sphere = new THREE.SphereGeometry(1,18,10);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position',sphere.getAttribute('position'));
  geo.setIndex(sphere.index);
  const centers = new Float32Array(3*BANKS.length), radii = new Float32Array(3*BANKS.length);
  BANKS.forEach(([x,y,z,w,h,d],i) => {
    centers.set([x,y,z],i*3);
    radii.set([w,h,d],i*3);
  });
  geo.setAttribute('aCenter',new THREE.InstancedBufferAttribute(centers,3));
  geo.setAttribute('aRadius',new THREE.InstancedBufferAttribute(radii,3));
  geo.instanceCount = BANKS.length;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-220,4,-20),195);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aCenter,aRadius;
      varying vec3 vExit,vEye,vRadii;
      void main() {
        vExit = position;
        vEye = (cameraPosition-aCenter)/aRadius;
        vRadii = aRadius;
        gl_Position = projectionMatrix * viewMatrix * vec4(aCenter+position*aRadius,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vExit,vEye,vRadii;
      uniform vec3 uHaze;
      uniform vec2 uSeaTravel;
      uniform float uSquall;
      uniform float uWaterLevel;
      uniform vec4 uStormArc;
      ${WISP}
      void main() {
        // A single back face integrates the visible chord, even from inside.
        vec3 delta = vExit-vEye;
        float farT = length(delta);
        vec3 rd = delta/max(farT,.0001);
        float mid = -dot(rd,vEye);
        vec3 closest = vEye+mid*rd;
        float halfT = sqrt(max(0.,1.-dot(closest,closest)));
        float nearT = max(0.,mid-halfT);
        if (rd.y < -.0001) farT = min(farT,(uWaterLevel-cameraPosition.y)/(rd.y*vRadii.y));
        if (farT <= nearT) discard;
        vec3 p = cameraPosition+rd*(vRadii*(.5*(nearT+farT)));
        vec2 uv = (p.xz-uSeaTravel*.62)*vec2(.039,.064);
        float w = .68*wisp(uv+.07*p.y)+.32*wisp(uv*2.7-uSeaTravel*.016);
        float density = (.19+.54*smoothstep(.14,.86,w)) * halfT*halfT;
        float a = uSquall*density*(farT-nearT)*.56;
        float pulse = uStormArc.w * (1.-smoothstep(45.,185.,distance(uStormArc.xyz,p)));
        vec3 color = mix(vec3(.19,.25,.36),uHaze,.21)+vec3(.31,.45,.83)*pulse;
        gl_FragColor = vec4(color,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo,mat);
  mesh.name = 'storm-sea-mist';
  mesh.renderOrder = 1;
  return mesh;
}

function breakers(depth: (x: number,z: number) => number, uniforms: Record<string, THREE.IUniform>) {
  const anchors: number[] = [];
  function add(x: number, z: number, cliff: boolean) {
    const d=depth(x,z);
    if (d < .38 || d > 2.1) return;
    const nx=depth(x-1,z)-depth(x+1,z), nz=depth(x,z-1)-depth(x,z+1);
    const length = Math.hypot(nx,nz);
    if (length < .33) return;
    // Extra impacts only where a wet lip meets rock above the waterline.
    if (cliff && (length < .65 || depth(x+2*nx/length,z+2*nz/length) > -.08)) return;
    for (let i=0; i<7; ++i) anchors.push(x,z,nx/length,nz/length);
  }
  const spacing=2.7, x0=-309, z0=-107;
  for (let z=z0; z<54; z+=spacing) for (let x=x0; x<-93; x+=spacing) {
    if (x > -157 && Math.abs(z-10) < 6) continue;
    add(x,z,false);
  }
  // Stagger the second row over the storm core. Append it so the harbour
  // keeps the original gl_InstanceID seeds, launch phases and trajectories.
  const [cx,cz,rx,rz] = STORM_REEF;
  for (let z=z0+spacing/2; z<cz+rz; z+=spacing) {
    const v=(z-cz)/rz;
    for (let x=x0+spacing/2; x<cx+rx; x+=spacing) {
      const u=(x-cx)/rx;
      if (u*u+v*v <= .41) add(x,z,true);
    }
  }
  const plane = new THREE.PlaneGeometry(1,1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position',plane.getAttribute('position'));
  geo.setAttribute('uv',plane.getAttribute('uv'));
  geo.setIndex(plane.index);
  geo.setAttribute('aAnchor',new THREE.InstancedBufferAttribute(new Float32Array(anchors),4));
  geo.instanceCount = anchors.length/4;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-202,2,-25),151);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aAnchor;
      uniform float uTime;
      uniform float uWaterLevel;
      uniform vec4 uStormArc;
      varying vec3 vTint;
      varying vec2 vUv;
      varying float vSeed,vAlpha;
      ${OCEAN_VERTEX}
      void main() {
        float id = float(gl_InstanceID);
        float seed = fract((id+.5)*.618034);
        vec2 p = aAnchor.xy;
        vec2 shoreward = aAnchor.zw;
        vec4 swell = oceanWave(p);
        float impact = smoothstep(-.32,1.03,swell.x+.42*dot(swell.yz,uWind.xy));
        float life = .76+.93*seed;
        float age = fract(uTime/life + fract(id*.381721));
        float t = life*age;
        float h = 4.905*t*(life-t);
        vec2 across = vec2(-shoreward.y,shoreward.x);
        p += across*(fract(id*.41273)-.5)*(1.24+1.9*age);
        p += shoreward*(.38-.8*t) + .55*t*t*uWind.xy*uWind.z;
        vec3 center = vec3(p.x,uWaterLevel+.08+.16*swell.x+h,p.y);
        float radius = (.22 + .91*fract(id*.27691))*(1.+age*.57);
        vec4 view = viewMatrix*vec4(center,1.);
        view.xy += position.xy*vec2(radius,radius*(1.64-.68*age));
        vAlpha = swell.w*(.14+.86*impact)*smoothstep(0.,.09,age)*(1.-smoothstep(.35,1.,age));
        vSeed = seed;
        vUv = uv;
        float pulse = uStormArc.w*(1.-smoothstep(45.,195.,distance(uStormArc.xyz,center)));
        vTint = vec3(.58,.81,.89) + vec3(.48,.66,1.08)*pulse;
        gl_Position = projectionMatrix*view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying vec2 vUv;
      varying float vSeed,vAlpha;
      ${WISP}
      void main() {
        vec2 p = vUv*2.-1.;
        float grain = wisp(p*3.3 + vSeed*37.);
        float edge = 1.-smoothstep(.02,1.,dot(p,p)+.29*(grain-.5));
        float a = edge*vAlpha*(.14+.65*smoothstep(.16,.77,grain));
        if (a < .006) discard;
        gl_FragColor = vec4(vTint,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo,mat);
  mesh.name = 'storm-breaking-spray';
  mesh.renderOrder = 2;
  return mesh;
}

/** As children of the water plane, neither effect is painted twice by its mirror. */
export function createStormSurf(depth: (x: number,z: number) => number, uniforms: Record<string, THREE.IUniform>) {
  const surf = new THREE.Group();
  surf.name = 'storm-surf';
  surf.visible = false;
  surf.add(mistBanks(uniforms),breakers(depth,uniforms));
  return surf;
}
