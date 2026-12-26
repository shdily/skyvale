import { GROTTO_RILLS, GROTTO_LEVEL } from './painterly/reflectedPool';
import { painterlyAir, AIR } from './painterly/air';
import * as THREE from 'three';
import { createWaterSpray, createWaterSprayMaterial, type SprayVolume } from './waterSpray';
import { FALL_MOTION_GLSL } from './waterSurface';

const FLOW = /* glsl */ `
  float flowHash2(vec2 p) {
    vec3 q = fract(p.xyx * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float flowNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(flowHash2(i), flowHash2(i + vec2(1.0, 0.0)), f.x),
      mix(flowHash2(i + vec2(0.0, 1.0)), flowHash2(i + 1.0), f.x), f.y);
  }
`;

const IMPACT_CENTER = 50.9;
const IMPACT_RECESS = 5.65;
const IMPACT_HALF_WIDTH = 13.0;
const IMPACT_CURVE = 1.95;
const RUNOUT = /* glsl */ `
  float runoutPhase(vec2 uv, float time) {
    float radial = length(vec2((uv.x * 2.0 - 1.0) * 0.39, uv.y + 0.13));
    return radial * (1.0 + radial * 0.41) - time * 0.70;
  }
  float runoutEnvelope(vec2 uv) {
    float crossFlow = uv.x * 2.0 - 1.0;
    float front = uv.y + crossFlow * crossFlow * 0.31;
    return (1.0 - smoothstep(0.53, 1.0, front)) * (1.0 - smoothstep(0.68, 1.0, abs(crossFlow)));
  }
  float waveFace(vec2 uv, float phase) {
    float split = sin(uv.x * 53.0 + phase * 18.0) * 0.91 + cos(uv.x * 31.0 - phase * 7.0) * 0.76;
    return 0.5 + 0.5 * cos(phase * 36.0 + split);
  }
`;

function impactZ(x: number): number {
  return IMPACT_CENTER - IMPACT_RECESS * Math.min(1, Math.abs(x) / IMPACT_HALF_WIDTH) ** IMPACT_CURVE;
}

export function addGrottoCascade(group: THREE.Group, lowSpec: boolean, fog: THREE.Color, fogDensity: number): THREE.ShaderMaterial[] {
  const sheet = new THREE.ShaderMaterial({
    uniforms: { ...painterlyAir().uniforms, uTime: { value: 0 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      centroid varying vec2 vUv;
      centroid varying vec3 vWorld;
      ${FALL_MOTION_GLSL}
      void main() {
        vUv = uv;
        vec2 shift = fallingWaterOffset(uv, 1.0 - uv.y, uTime, 3.84);
        vec3 surface = position + vec3(shift.x, 0.0, shift.y) * ${lowSpec ? '0.48' : '1.8'};
        vWorld = (modelMatrix * vec4(surface, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      centroid varying vec2 vUv;
      centroid varying vec3 vWorld;
      ${AIR}
      ${FLOW}
      void main() {
        float down = clamp(1.0-vUv.y,0.,1.), width = 36.0;
        // A falling parcel follows y = g*t²/2. All the length scales below are metres.
        float transit = sqrt(0.24+2.0*26.8*down/9.81);
        float t = transit-uTime;
        float x = vUv.x*width;
        float bend = (flowNoise(vec2(x*0.31,t*1.5))-0.5)*0.56
                   + (flowNoise(vec2(x*0.83,t*3.1))-0.5)*0.18;
        float run = x + bend + .27*sin(x*1.2 + 2.3*down);
        float volume = flowNoise(vec2(x*.37,1.4+.18*t));
        float gap = smoothstep(.14,.45,volume+.12*flowNoise(vec2(run*2.,t*6.)));
        float fold = flowNoise(vec2(run*0.84,t*1.9));
        float flutes = flowNoise(vec2(run*2.6+fold*0.9,t*3.25));
        float airSide = smoothstep(0.40,0.57,fold+0.14*(flutes-0.5));
        vec3 body = mix(vec3(0.026,0.19,0.26),vec3(0.16,0.51,0.55),airSide);
        float ridges = flutes+0.18*(fold-0.5);
        body = mix(body,vec3(0.36,0.70,0.70),0.76*smoothstep(0.54,0.62,ridges));
        // Thin aerated seams break into short dashes; neighbouring filaments have independent phases.
        float cell = floor(run*4.6);
        float center = 0.24+0.52*flowHash2(vec2(cell,7.3));
        float dist = abs(fract(run*4.6)-center);
        float aa = min(fwidth(run*4.6),0.30);
        float line = 1.0-smoothstep(0.045,0.10+aa,dist);
        float dash = flowNoise(vec2(cell*0.73,t*5.1+cell*0.31));
        float white = smoothstep(0.61,0.74,flutes*0.63+fold*0.37+0.12*down);
        body = mix(body,vec3(0.73,0.89,0.85),white*0.86);
        body = mix(body,vec3(0.91,1.01,0.96),line*smoothstep(0.46,0.68,dash));
        float rip = smoothstep(0.84,0.94,flutes)*smoothstep(0.30,0.72,down);
        float sides = min(x,width-x) + (fold-0.5)*(1.5+down);
        float foot = smoothstep(-0.02,0.035,vUv.y+(dash-0.5)*0.038);
        vec3 facet = cross(dFdx(vWorld),dFdy(vWorld));
        float area2 = dot(facet,facet);
        vec3 n = area2 > 1e-16 ? facet*inversesqrt(area2) : vec3(0.,0.,-1.);
        n = faceforward(n,vWorld-cameraPosition,n);
        float side = .5+.5*n.x;
        float splash = smoothstep(.71,.985,down)*smoothstep(.32,.68,flowNoise(vec2(run*1.4,t*14.)));
        vec3 col = mix(vec3(.018,.143,.185), body, .52+.48*volume);
        col *= vec3(.82,.93,1.) * (.62+.31*side+.54*volume);
        col += vec3(.08,.21,.18)*smoothstep(.52,.84,fold);
        // Let the darker rock show between overlapping fans of water.
        // Each plume widens and aerates on the way to the garden pool.
        float fan = flowNoise(vec2(run*.24 + .33*down,1.6+.24*t));
        float opening = smoothstep(.15,.53,fan+.19*fold);
        col *= mix(vec3(.61,.76,.86),vec3(1.,1.04,1.),opening);
        col = mix(col,vec3(.63,.95,.92),splash*.68);
        gl_FragColor = vec4(air(col,vWorld),smoothstep(0.0,0.48,sides)*foot*(0.45+0.33*white+.19*fold)*(.32+.68*gap)*(.58+.42*opening)*(1.0-0.77*rip));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(36, 26.8, lowSpec ? 24 : 72, lowSpec ? 10 : 34), sheet);
  const positions = wall.geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const crestX = positions.getX(i);
    const fall = 1 - (positions.getY(i) + 13.4) / 26.8;
    const x = crestX * (0.925 + 0.075 * fall) + Math.sin(fall * 10.6 + crestX * 0.38) * 0.36 * Math.sin(fall * Math.PI);
    const profile = Math.sin(crestX * 0.64 + fall * 4.0) * 0.82 + Math.cos(crestX * 1.83 + fall * 1.6) * 0.23;
    // Curl the head of the sheet over the spring ledge, leaving the vertical face clear.
    const z = THREE.MathUtils.lerp(52.8 + profile, impactZ(x), fall ** 5.0)
      + 3.95*Math.max(0,1-fall*10)**3;
    positions.setXYZ(i, x, positions.getY(i) + 13.28, z);
  }
  wall.name = 'garden-curtain';
  wall.renderOrder = 3;
  group.add(wall);

  const foam = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${RUNOUT}
      void main() {
        vUv = uv;
        float phase = runoutPhase(uv, uTime);
        float crest = smoothstep(0.35, 1.0, waveFace(uv, phase));
        float pooling = smoothstep(0.005, 0.07, uv.y);
        vec3 p = position;
        p.y += crest * crest * pooling * runoutEnvelope(uv) * ${lowSpec ? '0.12' : '0.19'};
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${FLOW}
      ${RUNOUT}
      void main() {
        float runout = vUv.y;
        float pulse = runoutPhase(vUv, uTime);
        float turbulence = flowNoise(vec2(vUv.x * 39.0, pulse * 18.0));
        float fan = runoutEnvelope(vUv + vec2(0.0,(turbulence-0.5)*0.14));
        float backwash = waveFace(vUv,pulse);
        float lace = flowNoise(vec2(vUv.x*93.+pulse*2.,pulse*29.));
        float lip = smoothstep(.77,.93,backwash+(turbulence-.5)*.45)*smoothstep(.28,.54,lace+(.36-runout)*.38);
        float froth = smoothstep(0.48,0.62,turbulence+0.28*(1.-runout));
        vec3 color = mix(vec3(0.05,0.23,0.29),vec3(0.37,0.71,0.73),froth);
        color = mix(color,vec3(0.85,0.93,0.88),lip);
        gl_FragColor = vec4(color,fan*(.10+.26*froth+.55*lip));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const film = new THREE.Mesh(new THREE.PlaneGeometry(27.5, 7.8, lowSpec ? 32 : 96, lowSpec ? 8 : 36), foam);
  const filmVerts = film.geometry.attributes.position;
  const filmUv = film.geometry.attributes.uv;
  for (let i = 0; i < filmVerts.count; i++) {
    const x = filmVerts.getX(i);
    const t = filmUv.getY(i);
    filmVerts.setXYZ(i, x, 0.021 + 0.052 * (1 - t) ** 3, impactZ(x) + 0.31 - t * 6.5);
  }
  // The runout starts at the fall line and advances toward the camera over the quay.
  film.name = 'garden-backwash';
  film.renderOrder = 4;
  group.add(film);

  const seeds = new Float32Array((lowSpec ? 94 : 510) * 3);
  for (let i = 0; i < seeds.length; i++) {
    const seed = Math.sin((i + 9) * 12.9898) * 43758.5453;
    seeds[i] = seed - Math.floor(seed);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const mist = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDevicePixels: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDevicePixels;
      varying float vOpacity;
      varying float vFine;
      void main() {
        float age = fract(uTime * (0.49 + position.y * 0.48) + position.z);
        vFine = step(0.69, position.y);
        float impactX = (position.x - 0.5) * 27.0;
        float drift = (position.z - 0.5) * age * (2.0 + vFine * 2.7);
        float lip = ${IMPACT_CENTER} - ${IMPACT_RECESS}
          * pow(min(1.0, abs(impactX) / ${IMPACT_HALF_WIDTH.toFixed(1)}), ${IMPACT_CURVE});
        float z = lip - age * (2.2 + position.y * 8.0);
        float height = age * (4.3 + position.z * 5.7 + vFine * 2.8) - (2.5 + vFine * 10.2) * age * age;
        vec4 mv = modelViewMatrix * vec4(impactX + drift, height + 0.07, z, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = mix((3.3 + position.y * 5.4) * (1.0 + age * 0.9), 1.8 + position.z * 3.0, vFine);
        gl_PointSize = clamp(size * uDevicePixels / max(3.0, -mv.z), 1.0, mix(96.0, 12.0, vFine));
        vOpacity = smoothstep(0.0, 0.11, age) * (1.0 - smoothstep(mix(0.56, 0.29, vFine), 1.0, age))
          * mix(0.082, 0.48, vFine) * smoothstep(0.0, 0.23, height) * smoothstep(0.65, 4.2, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vOpacity;
      varying float vFine;
      void main() {
        vec2 offset = (gl_PointCoord * 2.0 - 1.0) * vec2(mix(1.0, 1.75, vFine), 1.0);
        float r = length(offset);
        float cover = 1.0-smoothstep(mix(0.0,0.45,vFine),0.97+fwidth(r),r);
        cover *= mix(1.0-r*r,1.0,vFine);
        cover = max(cover,0.0);
        gl_FragColor = vec4(0.73, 0.89, 0.94, cover * vOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const droplets = new THREE.Points(geo, mist);
  droplets.frustumCulled = false;
  droplets.renderOrder = 5;
  droplets.onBeforeRender = (renderer) => {
    mist.uniforms.uDevicePixels.value = renderer.domElement.height * 0.12;
  };
  group.add(droplets);
  const materials = [sheet, foam, mist, gardenRills(group,lowSpec)];
  if (!lowSpec) {
    const volumes: SprayVolume[] = [];
    for (let i = 0; i < 13; i++) {
      const x = (i - 6) * 2.12 + Math.sin(i * 2.9) * 0.27;
      const z = impactZ(x);
      const rise = 1 + Math.sin(i * 1.93) * 0.34;
      volumes.push({ center: [x, 0.26 + rise * 0.35, z - 0.57], radii: [1.11, 0.47 + rise * 0.38, 1.07], density: 0.19 });
      if (i % 2 === 1) {
        volumes.push({ center: [x + 0.27, rise*.85 + 0.41, z - 1.14], radii: [0.91, 1.03, 1.32], density: 0.085 });
      }
    }
    const sprayMaterial = createWaterSprayMaterial({
      uTime: { value: 0 }, uSun: { value: new THREE.Color('#b8f4ff') },
      uFog: { value: fog }, uDensity: { value: fogDensity },
    });
    const spray = createWaterSpray(volumes, sprayMaterial);
    spray.name = 'grotto-impact-spray';
    spray.renderOrder = 5;
    droplets.renderOrder = 6;
    group.add(spray);
    materials.push(sprayMaterial);
  }
  return materials;
}

/** Narrow streams run clear of the main curtain. A second pair descends
 * from the two stone shelves into the non-walkable sections of the basin. */
function gardenRills(group:THREE.Group, low:boolean) {
  const pos:number[]=[],uv:number[]=[],data:number[]=[],idx:number[]=[];
  function ribbon(x0:number,z0:number,x1:number,z1:number,y0:number,y1:number,
    width:number,seed:number,side=false) {
    const n=low?16:32,base=pos.length/3;
    for(let j=0;j<=n;j++){
      const f=j/n;
      const fall=Math.sqrt(.017+f)-Math.sqrt(.017);
      const travel=side?fall/.878:Math.pow(f,4.6);
      const z=z0+(z1-z0)*travel;
      const x=x0+(x1-x0)*travel+(side?Math.sign(x0)*1.4*Math.max(0,1-f*12)**3:0);
      const w=width*(1-.38*fall+.44*f**5)*(1+.17*Math.sin(seed+f*9));
      for(const k of [-1,0,1]){
        const split=k*w+.095*Math.sin(f*11+seed)*f;
        const round=.055*(1-Math.abs(k));
        pos.push(side?x-Math.sign(x)*round:x+split,y0+(y1-y0)*f,side?z+split:z-round);
        uv.push(.5*k+.5,f);
        data.push(seed,y0-y1);
        const at=base+3*j+k+1;
        if(j && k>-1)idx.push(at-4,at-1,at,at-4,at,at-3);
      }
    }
  }
  for(let i=0;i<19;i++){
    const x=-13.1+i*1.46+.3*Math.sin(i*2.51);
    const width=.12+.41*(.5+.5*Math.sin(i*3.8));
    ribbon(x+.3*Math.sin(i),52.52+.37*Math.cos(x),x,impactZ(x)-.25,26.18,-.03,width,i+1);
  }
  for(const s of [-1,1])for(const z of GROTTO_RILLS.z){
    for(let i=-3;i<=3;i++){
      const line=z+.53*i;
      ribbon(s*GROTTO_RILLS.lip,line,s*(GROTTO_RILLS.foot+.35*Math.cos(i)),line+.26*Math.sin(i),
        GROTTO_RILLS.height,GROTTO_LEVEL-.04,.43+.19*Math.cos(i*.84),i+8+z*2,true);
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setIndex(idx);
  geom.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setAttribute('stream',new THREE.Float32BufferAttribute(data,2));
  const mat=new THREE.ShaderMaterial({
    uniforms:{...painterlyAir().uniforms,uTime:{value:0}},
    side:THREE.DoubleSide,depthWrite:false,transparent:true,forceSinglePass:true,
    vertexShader:`
      uniform float uTime;
      attribute vec2 stream;
      centroid varying vec2 coord;
      varying vec2 fall;
      centroid varying vec3 world;
      void main(){
        coord=uv;
        fall=stream;
        vec3 p=position;
        p.x+=.064*sin(uv.y*12.-uTime*3.+stream.x)*sin(uv.y*3.14159);
        world=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform float uTime;
      centroid varying vec2 coord;
      varying vec2 fall;
      centroid varying vec3 world;
      ${AIR}
      ${FLOW}
      void main(){
        float t=sqrt(.16+2.*fall.y*clamp(coord.y,0.,1.)/9.81)-uTime+fall.x;
        float lane=coord.x+.08*sin(t*11.)+.057*sin(t*17.+fall.x);
        float streamlet=flowNoise(vec2(lane*3.1+fall.x,t*4.8));
        float plume=flowNoise(vec2(lane*9.+fall.x,t*12.));
        float edge=abs(lane-.5);
        float mask=1.-smoothstep(.21,.48,edge+.17*(plume-.5));
        float strands=smoothstep(.33,.77,streamlet+.31*(plume-.5));
        vec3 col=mix(vec3(.025,.29,.32),vec3(.58,.90,.88),strands);
        col+=vec3(.31,.35,.33)*smoothstep(.65,.84,plume)*strands;
        float alpha=mask*(.28+.61*strands)*(fall.y>20.?smoothstep(.01,.12,coord.y):1.);
        gl_FragColor=vec4(air(col,world),alpha);
      }`
  });
  const mesh=new THREE.Mesh(geom,mat);
  mesh.renderOrder=4;
  mesh.name='garden-rills';
  group.add(mesh);
  return mat;
}
