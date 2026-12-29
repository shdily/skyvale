import { WATER_LEVEL } from '../waterSurface';
// Small Magic v2.2.1 ruin.js, piece looks 1–4 (MIT, Copyright (c) 2026 Patch).
import * as THREE from 'three';
import { painterlyAir } from './air';
import { paintVariants, shadowed } from './paint';

type Finish = 'timber' | 'boards' | 'hull' | 'plaster' | 'tile' | 'rope' | 'bronze' | 'lamp';

// Preserve the piece's own metre axes before static meshes are merged into a sector.
export function markJoinery(geometry: THREE.BufferGeometry, seed: number) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const p = geometry.attributes.position;
  const coords = new Float32Array(p.count * 3);
  const extents = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    coords[i*3] = p.getX(i) - center.x;
    coords[i*3+1] = p.getY(i) - center.y;
    coords[i*3+2] = p.getZ(i) - center.z;
    extents.set([half.x, half.y, half.z, seed], i*4);
  }
  geometry.setAttribute('pieceCoord', new THREE.BufferAttribute(coords,3));
  geometry.setAttribute('pieceExtent', new THREE.BufferAttribute(extents,4));
}

const paint: Record<Finish,string> = {
  timber: `
    float g = sin(across * 75.0 + sin(along * 5.0 + seed.x * 20.0) * 1.6 + seed.z * 30.0);
    float furrow = smoothstep(0.7,0.95,g);
    alb = mix(alb,tint*0.5,furrow*0.7) + tint*0.2*smoothstep(0.3,0.7,g)*(1.0-furrow);
    alb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0,0.025,edge));`,
  boards: `
    float pl = across / 0.2 + seed.x * 3.0, fp = fract(pl);
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    // The camp planks carry their own vertex paint.
    alb *= 0.84 + 0.3 * aHash(vec2(floor(pl),seed.z*50.0));
    alb *= 1.0 - 0.4 * (1.0-smoothstep(0.0,0.07,min(fp,1.0-fp)));
    alb *= 0.94 + 0.08 * sin(across*140.0 + sin(along*4.0)*2.0);
    alb *= 1.0 - 0.25 * (1.0 - smoothstep(0.0,0.02,edge));
    #else
    // Quay and ship timbers. Integrate the narrow seams over the pixel
    // footprint, retaining the mean pigment once the courses disappear.
    float stepPx = fwidth(pl);
    float width = .07 + min(.40,.5*stepPx);
    float seam = (1.-smoothstep(0.,width,min(fp,1.-fp)))*(.07/width);
    float plank = .84+.30*aHash(vec2(floor(pl),seed.z*50.));
    float board = mix(plank,.99,seam)*(1.-.40*seam);
    alb *= mix(.99*.972,board,1.-smoothstep(.14,.56,stepPx));

    // Each stock piece has its own growth rings. Bend the fibres around
    // an occasional knot in local metres, including on a pitching deck.
    vec2 q = vec2(along-(seed.z-.5)*1.52*dot(h,axis),across-(seed.x-.5)*.22);
    q *= vec2(4.2,12.);
    float knot = max(0.,1.-dot(q,q))*smoothstep(.19,.72,seed.y);
    float curl = sin(along*(2.8+2.4*seed.y)+6.283185*seed.x);
    float phase = across*(116.+40.*seed.z)+6.283185*seed.y
      + curl*(1.1+1.7*seed.x) + 7.*q.y*knot*knot;
    float span = fwidth(phase);
    float grain = sin(phase)*(1.-smoothstep(1.,3.08,span));
    float fine = 1.-smoothstep(.36,1.45,span);
    float latewood = (.5-grain*grain)*fine;
    alb *= vec3(.94)+vec3(.123,.118,.106)*grain+.046*latewood;
    alb *= 1.-.21*knot*knot*(1.-smoothstep(.12,.46,stepPx));
    float bevel = .02 + min(.06,.45*fwidth(edge));
    alb *= 1.-.25*(1.-smoothstep(0.,bevel,edge))*(.02/bevel);
    #endif`,
  hull: `
    // vUV.x follows the keel. The top two strakes
    // carry a painted gunwale between the raised rubbing rails.
    float band = abs(vUV.y-1.)*11.;
    float row = floor(band), f = fract(band);
    float board = vUV.x*1.4+.5*mod(row,2.);
    vec2 screen = max(fwidth(vec2(vUV.x*1.4,vUV.y*11.)), vec2(.0001));
    vec2 joint = abs(fract(vec2(board,band)+.5)-.5);
    vec2 width = vec2(.009,.044);
    vec2 line = (1.-smoothstep(width-.5*screen,width+.5*screen,joint))
      *(1.-smoothstep(width*2.,width*12.,screen));
    float eddy = aNoise(vec2(vUV.x*5.,band*2.));
    float fiber = sin(band*27.+eddy*6.+vUV.x*9.);
    alb *= .74+.40*aHash(vec2(row,floor(board)));
    alb *= .86+.24*eddy+.12*fiber*(1.-smoothstep(.03,.15,screen.y));
    float brass = 1.-smoothstep(.048,.067+screen.y*.48,abs(band-9.17));
    float stripe = smoothstep(9.19,9.29,band);
    alb = mix(alb,vec3(.021,.139,.156)*(.85+.26*eddy),stripe);
    alb = mix(alb,vec3(.78,.41,.108),brass*(1.-smoothstep(.16,.68,screen.y)));
    alb *= 1.-.52*max(line.x,line.y);
    alb += tint*.23*(1.-smoothstep(.09,.23,f))*smoothstep(.02,.095,f)
      *(1.-smoothstep(.12,.38,screen.y));
    // Follow the waterline in world space as the ship pitches.
    alb *= mix(vec3(.39,.52,.56),vec3(1.),smoothstep(.03,.85,vWorld.y-(${WATER_LEVEL.toFixed(3)})));
  `,
  plaster: `
    alb *= 0.92+0.1*smoothstep(0.3,0.7,aNoise(uv*1.7+seed.xy*30.0));
    alb *= 0.9+0.1*smoothstep(-0.9,0.6,vPiece.z/max(h.z,0.01));
    alb *= 1.0-0.16*(1.0-smoothstep(0.0,0.03,edge));
    grey = 0.3;`,
  tile: `
    vec2 tile = vec2(vUV.x*max(1.0,h.x)*15.0,vPiece.y/0.3404);
    float row = floor(tile.y); tile.x += mod(row,2.0)*0.5;
    vec2 f = fract(tile);
    alb = tint * (0.78+0.42*aHash(floor(tile)));
    alb *= 1.0-0.5*smoothstep(0.76,0.9,f.y+0.17*pow(abs(f.x-0.5)*2.0,2.0));
    alb *= 1.0-0.28*(1.0-smoothstep(0.0,0.06,min(f.x,1.0-f.x)))*(1.0-smoothstep(0.7,0.9,f.y));`,
  rope: 'alb *= mix(0.55,1.12,smoothstep(-0.5,0.5,sin(vUV.x*18.85 + vUV.y*75.0)));',
  bronze: 'alb *= mix(0.68,1.10,smoothstep(0.2,0.8,aNoise(vPiece.xy*3.0)));',
  lamp: 'alb *= 1.4 + 1.6 * smoothstep(-0.75,0.8,n.y);',
};

const finishes = paintVariants(paint);

export function createJoinery(color: string, finish: Finish) {
  const material = shadowed(painterlyAir(), {
    key: 'painted-joinery', finish: finishes.select(finish),
    vertexPars: `attribute vec3 pieceCoord; attribute vec4 pieceExtent;
      varying vec3 vWorld,vPiece,vN; flat varying vec4 vSize; varying vec2 vUV;`,
    vertex: `#include <begin_vertex>
      vWorld = (modelMatrix * vec4(position,1.0)).xyz;
      vN = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vPiece = pieceCoord; vSize = pieceExtent; vUV = uv;`,
    fragmentPars: 'varying vec3 vWorld,vPiece,vN; flat varying vec4 vSize; varying vec2 vUV;',
    fragment: `
      vec3 n = normalize(vN), h = vSize.xyz, tint = diffuseColor.rgb;
      vec3 seed = fract(sin(vSize.w * vec3(12.9898,78.233,37.719))*43758.5453);
      vec3 e = h - abs(vPiece);
      float edge = max(min(e.x,e.y),min(max(e.x,e.y),e.z));
      vec3 axis = h.x>=h.y && h.x>=h.z ? vec3(1,0,0) : h.y>=h.z ? vec3(0,1,0) : vec3(0,0,1);
      // Select the nearest box face in local space; boarding follows the long axis after rotation.
      vec3 norm = abs(vPiece)/max(h,vec3(0.001));
      vec3 face = norm.x>norm.y && norm.x>norm.z ? vec3(1,0,0) : norm.y>norm.z ? vec3(0,1,0) : vec3(0,0,1);
      float along = dot(vPiece,axis), across = dot(vPiece,max(vec3(1.0)-axis-face,0.0));
      vec2 uv = face.x>0.5 ? vPiece.yz : face.y>0.5 ? vPiece.xz : vPiece.xy;
      vec3 alb = tint * (0.9 + 0.2 * seed.y);
      float grey = 0.0;
      ${finishes.code}
      float sun = smoothstep(-0.05,0.5,dot(n,uSun))*sunReach();
      vec3 fill = eveningFill(uSkyCol);
      vec3 sky = mix(fill,vec3(dot(fill,vec3(0.3333))),0.6*grey);
      vec3 pigment = alb*(lowSun(uSunCol)*sun + sky*(0.7+0.5*(n.y*0.5+0.5)) + vec3(0.07,0.09,0.03)*(1.0-n.y)*0.8);
      pigment += alb * lampsOnFace(vWorld,n);
      if (uFinish == ${finishes.id('bronze')}) {
        vec3 eye = normalize(cameraPosition-vWorld);
        float band = dot(reflect(-eye,n),uSun);
        float aa = min(.13,fwidth(band));
        float bright = smoothstep(.84-aa,.92+aa,band);
        pigment += vec3(.93,.52,.18)*bright*sun;
        pigment += vec3(.092,.057,.032)*smoothstep(.42,.76,1.-abs(dot(n,eye)));
      } else if (uFinish == ${finishes.id('lamp')}) pigment += alb;
      gl_FragColor=vec4(air(pigment,vWorld),1.0);`,
  });
  // Unmerged architectural meshes keep their original geometry and acquire the same piece axes.
  material.userData.pieceAxes = true;
  material.onBeforeRender = (_renderer,_scene,_camera,geometry) => {
    if (!geometry.hasAttribute('pieceCoord')) markJoinery(geometry,1);
  };
  material.color.set(color);
  return material;
}
