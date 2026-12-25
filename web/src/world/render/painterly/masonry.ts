// Small Magic v2.2.1, src/ruin.js (piece) and src/structures.js (bonded courses).
// MIT, Copyright (c) 2026 Patch. One unit box is reused for the masonry and tiles in a sector.
import * as THREE from 'three';
import { painterlyAir } from './air';
import { continentSurface } from './ground';
import { shadowed } from './paint';
import { HALL_LIGHT } from './hallLight';
import { FORT_STONE, drumCourses } from './harborFort';

const varyings = `
  varying vec3 vWorld, vLocal;
  flat varying vec3 vHalf, vFace, vNl, vSeed;
  flat varying vec2 vLook;
`;

const pieceLight = (masonry:boolean) => `
  float pL = smoothstep(-0.05, 0.5, dot(pN, uSun)) * sunReach();
  vec3 pSky = mix(cloudSky(), vec3(dot(cloudSky(), vec3(0.3333))), 0.6 * grey);
  vec3 pFill = pSky * (0.7 + 0.5 * (pN.y * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * (1.0 - pN.y) * 0.8;
  ${masonry?'pFill = hallLight(vWorld,pN,fortLight(vWorld,pN,pFill),pL);':''}
  vec3 pC = pAlb * (cloudSun() * pL + pFill);
  pC += pAlb * (lampsOnFace(vWorld,pN) + stormLight(vWorld,pN));
  gl_FragColor = vec4(air(pC, vWorld), 1.0);`;

export function createPieceMaterial() {
  const material = shadowed(painterlyAir(), {
    key: 'painted-building-piece',
    vertexPars: varyings + 'attribute float aLook;',
    vertex: `#include <begin_vertex>
      mat4 piece = modelMatrix * instanceMatrix;
      vec3 scale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vLocal = position * scale;
      vHalf = scale * 0.5;
      vNl = normal;
      vFace = normalize(mat3(piece) * (normal / scale));
      vWorld = (piece * vec4(position, 1.0)).xyz;
      vLook = vec2(aLook, piece[1].y < 0.0 ? 1.0 : -1.0);
      float pId = float(gl_InstanceID) + aLook * 31.0;
      vSeed = fract(sin(vec3(pId * 12.9898, pId * 78.233, pId * 37.719)) * 43758.5453);`,
    fragmentPars: varyings + FORT_STONE + HALL_LIGHT + 'uniform sampler2D landData; uniform vec3 landMap;',
    fragment: `
      vec3 pN = normalize(vFace), nl = abs(vNl), vTint = diffuseColor.rgb;
      vec3 pE = vHalf - abs(vLocal);
      float pEdge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z));
      float seamPx = max(.001, fwidth(pEdge));
      vec3 pAlb = vTint * (0.9 + 0.2 * vSeed.y);
      float grey = 1.0;
      vec3 transmitted = vec3(0.0);
      if (vLook.x < -1.5) {
        // Glazed stone and gilt. Narrow borders are laid along the local
        // axes of an individual inlay, rather than across the whole floor.
        float fine = max(fwidth(vLocal.x),fwidth(vLocal.z));
        float border = min(pE.x,pE.z);
        float rim = (1.-smoothstep(.008,.028+fine,border))*min(1.,.048/max(.001,fine));
        vec2 ink = vLocal.xz*vec2(2.2,6.1)+vSeed.xy;
        float brush = aNoise(ink+.19*aNoise(ink.yx));
        pAlb = vTint*(.89+.16*brush+.05*vSeed.y);
        pAlb += vTint*rim*.27;
        if (min(vHalf.x,vHalf.z)>.5) {
          float stitch = abs(abs(vLocal.x)-1.10);
          float line = (1.-smoothstep(.008,.017+fine,stitch))*min(1.,.032/max(.001,fine));
          pAlb = mix(pAlb,vec3(.89,.55,.23),line*.79);
        }
      } else if (vLook.x < 0.5) {
        vec2 landUV = (vWorld.xz - vec2(landMap.x, 0.0)) / landMap.yz + 0.5;
        vec2 packedHeight = texture2D(landData, landUV).rg;
        float pUp = vWorld.y - mix(-10.0, 175.0, dot(packedHeight, vec2(256.0, 1.0)) / 257.0);
        float damp = 1.0 - smoothstep(0.0, 1.5, pUp + (aNoise(vWorld.xz * 1.7 + vWorld.y) - 0.5) * 0.9);
        pAlb = vTint * mix(0.78, 1.08, vSeed.x) * (0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(vec2(dot(vLocal, vec3(1.3, 1.1, 0.25)) * 2.4 + vSeed.z * 20.0, vLocal.z * 4.0 + vSeed.x * 9.0))));
        pAlb *= 0.9 + 0.1 * smoothstep(0.3, 0.7, aNoise(vWorld.xz * 2.5 + vWorld.y * 0.7));
        float halfWidth = .023 + min(.045,seamPx*.42);
        float ink = 1.-smoothstep(max(0.,.016-seamPx*.5),halfWidth+seamPx*.5,pEdge);
        pAlb *= 1.-.48*ink*min(1.,.055/seamPx);
        // A narrow, worn upper arris continues around each real course.
        float lip = 1.-smoothstep(.006,.018+.62*seamPx,abs(vHalf.y-vLocal.y-.043));
        pAlb += vec3(.096,.071,.042)*lip*(1.-nl.y)*min(1.,.028/seamPx);
        if (vLook.x < -.5) {
          float worn = (1.-smoothstep(.6,2.1,abs(vWorld.z-10.)))*max(pN.y,0.);
          float scrape = aNoise(vWorld.xz*vec2(3.7,22.));
          pAlb *= mix(.85-.18*damp,1.08+.09*scrape,worn);
        } else {
          float pMoss = smoothstep(0.55, 0.9, pN.y) * smoothstep(0.42, 0.7, aNoise3(vWorld * 1.6 + vSeed.z * 5.0));
          pAlb = mix(pAlb, mix(uG4, uG2, aNoise3(vWorld * 3.0)) * 0.8, pMoss * 0.7);
          pAlb = mix(pAlb * (1.0 - 0.28 * damp), mix(uG4, uG2, 0.4) * 0.7, damp * smoothstep(0.35, 0.7, aNoise3(vWorld * 2.3 + 9.0)) * 0.6);
        }
      } else if (vLook.x > 9.5) {
        // Leaded lights. The panes sit behind the stone reveals. Integrate
        // the fine bars over a pixel so they do not sparkle on distant towers.
        vec2 pane = vLocal.xy / vHalf.xy;
        vec2 g = pane * vec2(1.5, 2.5) + 0.5;
        vec2 width = max(fwidth(g), vec2(0.001));
        vec2 lead = 1.0 - smoothstep(vec2(0.04) - width * 0.5,
          vec2(0.07) + width * 0.5, abs(fract(g + 0.5) - 0.5));
        lead = mix(lead, vec2(0.11), smoothstep(vec2(0.35), vec2(1.0), width));
        pAlb = vTint * 0.32;
        transmitted = vTint * (1.25 - 0.5 * length(pane * vec2(0.8, 1.5)))
          * (1.0 - 0.75 * max(lead.x,lead.y));
      } else {
        vec2 t = vLocal.xy;
        float hs = vHalf.y;
        if (nl.z > 0.5 && hs > 0.3) {
          float row = (t.y * vLook.y + hs) / 0.3404, id = floor(row), fr = fract(row), col = t.x / 0.27 + 0.5 * mod(id, 2.0) + vSeed.x, fc = fract(col);
          // The split tiles overlap along the panel's pitch. Differentiate
          // before the half-tile stagger so row breaks never inflate a seam.
          vec2 px = max(fwidth(vec2(t.x/.27,row)),vec2(.001));
          float split = min(fc,1.-fc);
          float foot = fr + .62*(fc-.5)*(fc-.5);
          float cover = 1. - smoothstep(.30,.94,max(px.x,px.y));
          float slate = aHash(vec2(id + vSeed.y * 40.0, floor(col)));
          float shade = 1. - .54*smoothstep(.79-.32*px.y,.86+.32*px.y,foot);
          float joint = 1.-smoothstep(.006,.072+.43*px.x,split);
          shade *= 1.-.39*joint*min(1.,.105/px.x);
          float glint = 1.-smoothstep(.018,.062+.56*px.y,abs(foot-.74));
          vec3 tile = vTint*(.70+.63*slate)*shade;
          tile += vec3(.118,.118,.152)*glint*min(1.,.105/px.y);
          pAlb = mix(.89*vTint,tile,cover);
        } else pAlb *= 0.8;
        grey = 0.0;
      }
      ${pieceLight(true).replace('air(pC, vWorld)', 'air(pC + transmitted, vWorld)')}`,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, continentSurface);
  };
  return material;
}

/** The first UV tile is plain canvas. The third is the guild's mainsail.
 * Carry the print through the lofted cloth so both faces and the reflection
 * use the same registration, including at the corner reinforcements. */
export function createSailMaterial() {
  const pars = 'varying vec2 vCloth; varying vec3 vWorld, vFacing;';
  return shadowed(painterlyAir(), {
    key: 'painted-harbor-canvas', side: THREE.DoubleSide, vertexPars: pars,
    vertex: `#include <begin_vertex>
      vCloth = uv;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vFacing = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: pars + `
      float canvasInk(float d, float pixel) {
        return 1.0-smoothstep(-pixel, pixel, d);
      }
      vec3 sailDye(vec2 uv, float aa, float mainSheet) {
        vec2 border = min(uv,1.-uv);
        float hem = min(border.x,border.y*.82);
        vec3 flax = vec3(.96,.79,.53);
        vec3 lagoon = vec3(.036,.27,.31);
        vec3 gold = vec3(1.,.53,.112);
        vec3 dye = mix(flax,lagoon,canvasInk(hem-.045,aa));
        float mitre = border.x+border.y*.82;
        dye = mix(dye, lagoon, canvasInk(mitre-.155,aa));
        dye = mix(dye, gold, canvasInk(abs(hem-.033)-.005,aa));
        dye = mix(dye, gold, canvasInk(abs(hem-.062)-.004,aa));
        // The rising sun, a pair of crests and three wayfinding stars.
        vec2 p = (uv-vec2(.50,.535))*vec2(1.,.78);
        float r = length(p);
        float ry = p.y-.016;
        float wave = .038*cos(p.x*16.0);
        float shore = p.y+wave+.064;
        float disc = length(vec2(p.x,ry));
        float corona = max(abs(disc-.168)-.008, .01-ry);
        float sun = max(disc-.135, -shore);
        float stars = min(abs(p.x)*.62+abs(p.y-.239)*.34-.017,
          abs(abs(p.x)-.193)*.67+abs(p.y-.123)*.44-.012);
        float mark = canvasInk(min(sun,min(corona,stars)),aa);
        dye = mix(dye, mix(gold,vec3(.86,.208,.056),smoothstep(-.11,.055,-p.y)),mark*mainSheet);
        float breakers = max(r-.221, min(abs(shore+.033)-.025,abs(shore+.105)-.019));
        dye = mix(dye,lagoon,canvasInk(breakers,aa)*mainSheet);
        return dye;
      }`,
    fragment: `
      vec3 pN = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
      float banner = step(3.5,vCloth.x);
      float mainSheet = step(1.5,vCloth.x);
      vec2 uvSail = vCloth - vec2(2.*(mainSheet+banner),0.);
      vec2 pixel = max(fwidth(uvSail),vec2(.0001));
      float printAA = .53*max(pixel.x,pixel.y);
      vec3 pAlb = sailDye(uvSail,printAA,mainSheet);
      if (banner>.5) {
        vec2 crest = vec2(uvSail.x, (uvSail.y-.57)*1.46+.535);
        vec2 edge = min(uvSail,1.-uvSail)*vec2(1.,1.78);
        float hem = min(edge.x,edge.y);
        float shield = length((crest-vec2(.5,.535))*vec2(1.,.78));
        vec3 blue = mix(vec3(.019,.115,.163),vec3(.038,.30,.32),uvSail.y);
        pAlb = mix(blue,sailDye(crest,printAA,1.),canvasInk(shield-.297,printAA));
        float thread = min(abs(shield-.322)-.011,abs(hem-.057)-.015);
        pAlb = mix(pAlb,vec3(1.,.58,.15),canvasInk(thread,printAA));
      }
      float panel = uvSail.x*7.;
      float seam = abs(fract(panel+.5)-.5);
      float stitch = canvasInk(seam-.012,min(.23,3.5*pixel.x));
      float weave = sin(uvSail.x*411.+.85*sin(uvSail.y*17.));
      float grain = aNoise(uvSail*vec2(77.,9.));
      pAlb *= .89 + .115*aHash(vec2(floor(panel),.63)) + .085*grain;
      pAlb *= 1.-.29*stitch*(1.-smoothstep(.004,.038,pixel.x));
      pAlb *= 1.+.058*weave*(1.-smoothstep(.002,.008,pixel.x));
      pAlb *= 1.-.30*smoothstep(.95,1.,uvSail.y);
      // Transmitted light follows incident angle even at the foot of a fold.
      float rear = max(0.,-dot(pN,uSun));
      vec3 glow = pAlb*cloudSun()*(.28*rear+.21*rear*rear)*sunReach();
      float grey = .34;
      ${pieceLight(false).replace('air(pC, vWorld)', 'air(pC + glow, vWorld)')}`,
  });
}

export class MasonryBatch {
  constructor(private readonly stoneFinish: 'weathered' | 'cut' = 'weathered') {}
  private matrices: THREE.Matrix4[] = [];
  private colors: THREE.Color[] = [];
  private looks: number[] = [];
  private piece = new THREE.Object3D();

  box(x: number, y: number, z: number, w: number, h: number, d: number,
    yaw: number, color: string, roof = false, pitch = 0, roll = 0) {
    this.piece.position.set(x,y,z);
    this.piece.rotation.set(pitch,yaw,roll,'YXZ');
    this.piece.scale.set(w,h,d);
    this.piece.updateMatrix();
    this.matrices.push(this.piece.matrix.clone());
    this.colors.push(new THREE.Color(color));
    this.looks.push(roof ? 3 : this.stoneFinish === 'cut' ? -1 : 0);
  }

  /** Worn paving still has mortar and damp edges, but no turf on the footpath. */
  threshold(x:number, y:number, z:number, width:number, height:number, depth:number) {
    this.box(x,y,z,width,height,depth,0,'#c4b699');
    this.looks[this.looks.length-1] = -1;
  }

  paver(x:number, y:number, z:number, w:number, h:number, d:number, color:string) {
    this.box(x,y,z,w,h,d,0,color);
    this.looks[this.looks.length-1] = -1;
  }

  inlay(x:number,y:number,z:number,w:number,h:number,d:number,yaw:number,color:string,pitch=0,roll=0) {
    this.box(x,y,z,w,h,d,yaw,color,false,pitch,roll);
    this.looks[this.looks.length-1] = -2;
  }

  pane(x:number, y:number, z:number, w:number, h:number, d:number, yaw:number, color:string) {
    this.box(x,y,z,w,h,d,yaw,color);
    this.looks[this.looks.length-1] = 10;
  }

  /** Stone drums alternate half a block around the radius on every course. */
  drum(x: number, bottom: number, z: number, r: number, height: number, color: string, windows = false) {
    const {rows,rise,first,last}=drumCourses(r,height);
    const count = windows ? Math.max(8,Math.min(24,Math.ceil(r)*4)) : Math.max(6,Math.min(20,Math.ceil(r*4)));
    const depth = r*0.36;
    const tan = Math.tan(Math.PI/count);
    for (let row=0; row<rows; row++) {
      const outer = r*(1.04-0.1*row/rows);
      const glazed = windows && row >= first && row < last;
      const stone = windows && (row === first-1 || row === last || row === Math.floor(rows*0.3)) ? '#756866' : color;
      for (let j=0; j<count; j++) {
        // One full headstone over each slit. Its neighbours return into
        // the jambs. Their inner corners are covered by the stone reveals.
        const a = 2*Math.PI*(j+(glazed ? 0 : 0.5*(row%2)))/count;
        if (glazed && j % (count / 4) === 0) continue;
        this.box(x + (outer-depth/2)*Math.sin(a),bottom+(row+0.5)*height/rows,
          z+(outer-depth/2)*Math.cos(a), 2*outer*tan, rise,depth,a,stone);
      }
    }
    if (!windows) return;
    const sill = bottom + first*rise, h = (last-first)*rise;
    const front = r*(1.04-0.1*first/rows);
    const half = front*tan;
    const reveal = Math.min(0.42, depth*0.52);
    const clear = half - Math.min(0.26,half*0.43);
    for (let j=0;j<4;j++) {
      const a = j * Math.PI / 2;
      const block = (u: number, v: number, offset: number, w: number, dy: number, d: number, tint: string) => {
        this.box(x + u*Math.cos(a) + (front+offset)*Math.sin(a), sill+v,
          z - u*Math.sin(a) + (front+offset)*Math.cos(a), w,dy,d,a,tint);
      };
      const jamb = half-clear+0.09;
      for (const side of [-1,1]) {
        for (let k=0; k<last-first; k++)
          block(side*(clear+jamb/2), (k+0.5)*rise, 0.07-reveal/2, jamb, rise, reveal+0.20, '#b6a28c');
      }
      block(0,0.01,0,half*2+0.42,0.18,reveal*2+0.42,'#cdbca0');
      block(0,h-0.01,0,half*2+0.30,0.20,reveal*2+0.32,'#c0ad92');
      block(0,h/2,-reveal,2*clear+0.04,h,0.07,'#ffbc59');
      this.looks[this.looks.length-1] = 10;
      block(0,h*0.55,-reveal+0.06,clear*2,0.085,0.12,'#4c3d38');
    }
  }

  roof(x: number, bottom: number, z: number, r: number, h: number, color: string) {
    const sides = 8, halfAngle = Math.PI / sides;
    const apothem = r * Math.cos(halfAngle);
    const slope = Math.hypot(apothem, h);
    const rows = Math.max(4, Math.round(slope / 1.4));
    const pitch = -Math.atan2(apothem, h);
    const ridgePitch = -Math.atan2(r, h);
    const trim = '#' + new THREE.Color(color).lerp(new THREE.Color('#b4a39a'), 0.23).getHexString();
    for (let side = 0; side < sides; side++) {
      const yaw = side * 2 * halfAngle;
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      const baseWidth = 2 * r * Math.sin(halfAngle);
      this.box(x + nx * apothem, bottom, z + nz * apothem, baseWidth + 0.14,
        0.22, 0.35, yaw, trim, true);
      for (let row = 0; row < rows; row++) {
        const t = (row + 0.5) / rows, run = (1 - t) * apothem;
        const width = baseWidth * (1 - row / rows);
        const tiles = Math.max(1, Math.round(width / 1.3));
        for (let j = 0; j < tiles; j++) {
          const offset = width * ((j + 0.5) / tiles - 0.5);
          this.box(x + run * nx + offset * nz, bottom + h * t, z + run * nz - offset * nx,
            width / tiles + 0.014, slope / rows + 0.065, 0.10, yaw, color, true, pitch);
        }
        const hip = yaw + halfAngle;
        const corner = (1 - t) * r + 0.045;
        this.box(x + corner * Math.sin(hip), bottom + h * t + 0.04, z + corner * Math.cos(hip),
          Math.min(0.28, 0.10 + corner * 0.095), Math.hypot(r,h) / rows + 0.035, 0.16,
          hip, trim, true, ridgePitch);
      }
    }
  }

  /** Small Magic structures.js gable, with the ridge in this building's local X direction. */
  gable(x: number, bottom: number, z: number, length: number, halfSpan: number, yaw: number, tile: string, stone: string) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (along: number, across: number) => [x + c * along + s * across, z - s * along + c * across];
    for (const end of [-1, 1]) {
      const [px, pz] = at(end * length * 0.5, 0);
      for (let row = 0; halfSpan + 0.1 - row * 0.4 >= 0.30; row++) {
        this.box(px, bottom + 0.4 * row + 0.20, pz, 0.20, 0.40,
          2 * (halfSpan + 0.10 - row * 0.40), yaw, stone);
      }
    }
    const ridgeY = bottom + halfSpan + 0.58;
    const eave = halfSpan + 0.55;
    const rows = Math.max(1, Math.round((eave - 0.06) * Math.SQRT2 / 1.4));
    const cols = Math.max(1, Math.round((length + 0.6) / 1.3));
    const dc = (eave - 0.06) / rows, width = (length + 0.6) / cols;
    for (let col = 0; col < cols; col++) {
      const along = (col + 0.5 - cols * 0.5) * width;
      const [rx, rz] = at(along, 0);
      this.box(rx, ridgeY + 0.08, rz, width, 0.10, 0.40, yaw, tile, true);
      for (const side of [-1, 1]) {
        const [ex, ez] = at(along, side * halfSpan);
        this.box(ex, bottom + 0.21, ez, width, 0.42, 0.16, yaw, stone);
        for (let row = 0; row < rows; row++) {
          const across = eave - (row + 0.5) * dc;
          const [px, pz] = at(along, side * (across + 0.05 * Math.SQRT1_2));
          this.box(px, ridgeY - across + 0.05 * Math.SQRT1_2, pz, width, dc * Math.SQRT2, 0.10,
            yaw + (side > 0 ? 0 : Math.PI), tile, true, -Math.PI / 4);
        }
      }
    }
  }

  wall(x: number, bottom: number, z: number, length: number, height: number,
    depth: number, yaw: number, color: string) {
    const course = 0.5;
    const block = 1.1;
    for (let row = 0; row * course < height; row++) {
      const rowHeight = Math.min(course, height - row * course);
      const joints = [0];
      for (let joint = (row % 2) * block / 2; joint < length - 0.25; joint += block) {
        if (joint > 0.25) joints.push(joint);
      }
      joints.push(length);
      for (let i = 1; i < joints.length; i++) {
        const mid = (joints[i - 1] + joints[i] - length) / 2;
        this.box(x + mid * Math.cos(yaw), bottom + row * course + rowHeight / 2,
          z - mid * Math.sin(yaw), joints[i] - joints[i - 1], rowHeight, depth, yaw, color);
      }
    }
  }

  build(parent: THREE.Group, material: THREE.Material, castShadow: boolean) {
    if (!this.matrices.length) return;
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(this.looks),1));
    const mesh = new THREE.InstancedMesh(geometry,material,this.matrices.length);
    this.matrices.forEach((matrix,i) => {
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,this.colors[i]);
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    parent.add(mesh);
  }
}
