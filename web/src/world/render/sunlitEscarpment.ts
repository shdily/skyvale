import { terrainNoise } from './terrainNoise';
import * as THREE from 'three';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { CELLS } from './painterly/cells';
import { sampleContinentHeight } from './macroTerrain';

export interface SunlitEscarpmentHandle {
  readonly mesh: THREE.Mesh;
  dispose(): void;
}



/** Rotated-octave Ridged Multifractal carving serrated Dolomite & volcanic arêtes (ZERO smooth paper cones!). */
function ridgedFbm(x: number, z: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.54;
  let freq = 1.0;
  let weight = 1.0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(terrainNoise(px * freq, pz * freq) * 2.0 - 1.0);
    const ridge = n * n * weight;
    weight = Math.min(1.0, Math.max(0.0, ridge * 1.9));
    sum += ridge * amp;
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 19.7;
    pz = rz + 37.3;
    freq *= 2.08;
    amp *= 0.49;
  }
  return sum;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (terrainNoise(px * freq, pz * freq) * 2.0 - 1.0);
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 13.1;
    pz = rz + 27.9;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

/** Continuous northern skyline. Keep the same footprint and silhouette at each quality tier. */
export function createSunlitEscarpment(): SunlitEscarpmentHandle {
  const minX = -270;
  const maxX = 650;
  const minZ = -345;
  const maxZ = -182;

  const segX = 320;
  const segZ = 72;
  const cols = segX + 1;
  const rows = segZ + 1;
  const count = cols * rows;

  const positions = new Float32Array(count * 3);
  const indices: number[] = [];

  for (let iz = 0; iz < rows; iz++) {
    const v = iz / segZ; // 0 = far north (-345), 1 = front foot (-182)
    const wz = THREE.MathUtils.lerp(minZ, maxZ, v);
    // Smooth foot-to-crest envelope tapering solidly below continent height along front & back edges
    const zEnv = Math.sin(v * Math.PI);
    const zCrest = Math.pow(Math.max(0, zEnv), 0.72);
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segX;
      const wx = THREE.MathUtils.lerp(minX, maxX, u);
      const xEdge = THREE.MathUtils.smoothstep(u, 0.0, 0.06) * (1 - THREE.MathUtils.smoothstep(u, 0.94, 1.0));
      const mask = zCrest * xEdge;

      // Domain-warped multi-scale ridged multifractal mountain architecture (serrated ridges + glacial cirques + rocky crag shoulders!)
      const warpX = fbm(wx * 0.0055, wz * 0.0055, 2) * 32.0;
      const warpZ = fbm(wx * 0.0055 + 7.3, wz * 0.0055 - 4.1, 2) * 26.0;
      const rx = (wx + warpX) * 0.0085;
      const rz = (wz + warpZ) * 0.0095;
      const macroRidge = ridgedFbm(rx, rz, 5);
      const medCrag = ridgedFbm((wx + warpX * 0.4) * 0.022 + 3.1, (wz + warpZ * 0.4) * 0.022 - 1.8, 4);
      const fineSaw = ridgedFbm(wx * 0.056 - 2.4, wz * 0.056 + 4.7, 3);
      const saddleWave = 0.62 + 0.38 * Math.sin(wx * 0.021 + 0.8) * Math.cos(wx * 0.009 - 0.5);

      // Regional silhouette curation matching REF 11 (open harbor), REF 08 (alpine Dolomites) & REF 19 (dramatic lower rugged volcanic crags opening blazing storm sky!)
      const harborOpen = THREE.MathUtils.smoothstep(-wx, 75, 130);
      const mirrorZone = THREE.MathUtils.smoothstep(wx, 105, 165) * (1 - THREE.MathUtils.smoothstep(wx, 305, 360));
      const tideCenterClear = THREE.MathUtils.smoothstep(wx, 385, 430) * (1 - THREE.MathUtils.smoothstep(wx, 505, 550));
      const tideFlank = THREE.MathUtils.smoothstep(wx, 340, 385) * (1 - THREE.MathUtils.smoothstep(wx, 545, 600)) * (1 - tideCenterClear * 0.72);

      let maxRise = 94.0;
      maxRise *= (1 - harborOpen * 0.62);
      maxRise = THREE.MathUtils.lerp(maxRise, 84.0, mirrorZone);
      // Lower central Tide Storm Citadel skyline (385..550) into rugged REF 19 dark volcanic crag escarpments so sky & lightning soar freely!
      maxRise = THREE.MathUtils.lerp(maxRise, 34.0, tideCenterClear);
      maxRise = THREE.MathUtils.lerp(maxRise, 62.0, tideFlank);

      // Stepped geological strata benches along steep mountain flanks
      let rise = (macroRidge * 0.64 + medCrag * 0.28 + fineSaw * 0.14) * saddleWave * maxRise * mask;
      if (rise > 12) {
        rise += Math.sin(rise * 0.34 + wx * 0.04) * 1.35 * mask;
      }

      const ground = sampleContinentHeight(wx, wz);
      const footSink = (1 - mask) * 18.0;
      const wy = ground - 10.0 - footSink + rise;

      const idx = (iz * cols + ix) * 3;
      positions[idx] = wx;
      positions[idx + 1] = wy;
      positions[idx + 2] = wz;
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Trace an elevation contour through each saddle. A fixed diagonal
      // leaves a row of slanted facets across long snow beds.
      const across = Math.abs(positions[3*a+1] - positions[3*d+1]);
      const along = Math.abs(positions[3*b+1] - positions[3*c+1]);
      if (across < along) indices.push(a, c, d, a, d, b);
      else indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Approximate the local horizon over the same distance at both LODs.
  // Concave snow pockets receive less skylight than exposed ridges.
  const shelter = new Float32Array(count);
  const dx = Math.round(18 * segX / (maxX - minX));
  const dz = Math.round(18 * segZ / (maxZ - minZ));
  const height = (i: number) => positions[i * 3 + 1];
  for (let z = dz; z + dz < rows; z++) {
    for (let x = dx; x + dx < cols; x++) {
      const i = z * cols + x;
      const side = height(i - dx) + height(i + dx);
      const along = height(i - dz * cols) + height(i + dz * cols);
      shelter[i] = THREE.MathUtils.clamp(((side + along) * .25 - height(i)) / 9, -1, 1);
    }
  }
  geometry.setAttribute('ridgePocket', new THREE.BufferAttribute(shelter, 1));

  const varyings = 'varying vec3 vRidge, vRidgeNormal; varying float vPocket;';
  const rock = shadowed(painterlyAir(), {
    key: 'painted-northern-escarpment',
    vertexPars: varyings + ' attribute float ridgePocket;',
    vertex: `#include <begin_vertex>
      vPocket = ridgePocket;
      vRidge = (modelMatrix * vec4(position, 1.0)).xyz;
      vRidgeNormal = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: CELLS + varyings,
    fragment: `
      vec3 n = normalize(vRidgeNormal);
      vec3 face = normalize(cross(dFdx(vRidge),dFdy(vRidge)));
      // Snow shelves turn softly. Let rock faces keep the cut of the ridge.
      float benchSlope = smoothstep(.22,.84,n.y);
      vec3 smoothFace = n;
      n = normalize(mix(n, face * sign(dot(n,face)), mix(.47,.16,benchSlope)));
      float edge; vec3 id, mid;
      // Exposed bedding runs across the slope. Paint it at the scale of the cliff face.
      vec3 strata = vec3(vRidge.x + 0.28*vRidge.y, vRidge.y*1.7, vRidge.z) * 0.073;
      cells3(strata, edge, id, mid);
      float east = smoothstep(315.0,420.0,vRidge.x);
      vec3 pigment = mix(vec3(0.37,0.33,0.29),vec3(0.25,0.17,0.14),east)*(0.9+0.2*id.x);
      float bevel = (1.0-smoothstep(0.03,0.26,edge))*dot(normalize(-mid+1e-4),uSun);
      pigment *= 1.0+0.22*bevel;
      pigment *= mix(vec3(0.62,0.6,0.66),vec3(1),0.2+0.8*smoothstep(0.012,0.03,edge));
      float bench = smoothstep(0.45,0.84,n.y);
      float lichen = bench*(1.0-smoothstep(26.0,46.0,vRidge.y))*(1.0-east);
      pigment = mix(pigment, mix(uG4,uG2,aNoise(vRidge.xz*0.23))*0.8, lichen*0.62);
      float drift = aNoise(vRidge.xz*0.15)*0.5 + id.y*0.5;
      float lee = dot(n.xz,uWind.xy);
      // A seam follows bedding across triangles and disappears below a pixel.
      float bed = .4*vRidge.y + dot(vRidge.xz,vec2(.083,.041)) + .26*drift;
      float width = max(.001,fwidth(bed));
      float seam = (1.-smoothstep(.025,.055+width,abs(fract(bed)-.5))) * min(1.,.11/width);
      // Cross-hatching follows the bed, with ragged edges on the leeward side.
      float flake = aNoise(vec2(.21*vRidge.x + .14*vRidge.z,bed*2.1));
      float pack = drift + .23*lee + .27*vPocket + .27*(flake-.5);
      pigment *= (1.-.32*seam) * (1.-.24*max(vPocket,0.));
      float line = vRidge.y + 14.*pack;
      float winter = smoothstep(16.,61.,line);
      float snow = max(smoothstep(45.,67.,line)*(1.-east),uFrost*(.54+.46*winter));
      float rise = mix(n.y,smoothFace.y,.68) + .42*(pack-.5) - .065*seam;
      float deposit = snow*smoothstep(.38,.83,rise);
      vec3 glacier = mix(vec3(.4,.56,.79),vec3(.84,.93,1.),smoothstep(.02,.82,pack));
      float ledge = smoothstep(.4,.76,flake) * (1.-smoothstep(.32,.9,width));
      vec3 edgeTone = mix(vec3(.91,.94,.97),vec3(1.06,1.04,1.01),ledge);
      pigment = mix(pigment*(.86+.21*ledge),glacier*edgeTone*(1.-.24*max(vPocket,0.)),deposit);
      float direct = smoothstep(-0.05,0.5,dot(n,uSun))*sunReach();
      vec3 sky = mix(cloudSky(),vec3(dot(cloudSky(),vec3(0.3333))),0.6);
      vec3 c = pigment*(cloudSun()*direct + sky*(0.7+0.5*(n.y*0.5+0.5))+vec3(0.07,0.09,0.03)*(1.0-n.y)*0.8);
      c += pigment * stormLight(vRidge,n);
      gl_FragColor = vec4(air(c,vRidge),1.0);`,
  });
  const mesh = new THREE.Mesh(geometry, rock);
  mesh.name = 'northern-escarpment';
  mesh.receiveShadow = true;

  return {
    mesh,
    dispose() {
      geometry.dispose();
      rock.dispose();
      mesh.removeFromParent();
    },
  };
}
