// Small Magic v2.2.1, src/paint.js (leaf/createDabs) and src/meadow/world.js (clump/pine).
// MIT, Copyright (c) 2026 Patch. The forest instances entire trees per tile, so
// four vertices share each dab centre in a reusable indexed tree geometry.
import * as THREE from 'three';
import { AIR, painterlyAir } from './air';
import { WIND_FIELD } from './meadowPlacement';
import { shadowed } from './paint';
import { spruceAxis } from './branches';
import { needleSpray, spruceSkirt } from './spruceSprays';

/** Synchronous callers use the same sequence and packed buffers as startup. */
export function finishFoliage<T>(steps:Generator<void,T>):T {
  let result=steps.next();
  while (!result.done) result=steps.next();
  return result.value;
}

export function createDabs(seed: number) {
  // Write directly into shader precision. An oak carries thousands of cards,
  // and growing seven arrays of JS numbers used to copy all of them mid-lobe.
  let positions=new Float32Array(0), normals=new Float32Array(0);
  let brushes=new Float32Array(0), sizes=new Float32Array(0);
  let corners=new Int8Array(0), variations=new Int16Array(0), pigments=new Uint16Array(0);
  let count=0;
  const indices:number[]=[];
  function reserve(cards:number) {
    if (cards*12<=positions.length) return;
    const capacity=Math.max(256,cards,count*2);
    function grow<T extends Float32Array|Int8Array|Int16Array|Uint16Array>(from:T,to:T):T {
      to.set(from);
      return to;
    }
    positions=grow(positions,new Float32Array(capacity*12));
    normals=grow(normals,new Float32Array(capacity*12));
    brushes=grow(brushes,new Float32Array(capacity*16));
    sizes=grow(sizes,new Float32Array(capacity*8));
    corners=grow(corners,new Int8Array(capacity*8));
    variations=grow(variations,new Int16Array(capacity*16));
    pigments=grow(pigments,new Uint16Array(capacity*16));
  }
  const cornersXY = [[-1,-1], [1,-1], [1,1], [-1,1]];
  let padding = 0, movement = 0;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function add(x: number, y: number, z: number, { normal, w, h = w, turn, kind, inner, seed, colour, sway, variation }: {
    normal: THREE.Vector3; w: number; h?: number; turn: number; kind: number;
    inner: number; seed: number; colour: THREE.Color; sway: number; variation?: readonly number[];
  }) {
    reserve(count+1);
    const index = count++*4;
    const vr = Math.round(32767 * (variation?.[0] ?? 0));
    const vg = Math.round(32767 * (variation?.[1] ?? 0));
    const vb = Math.round(32767 * (variation?.[2] ?? 0));
    const va = Math.round(32767 * (variation?.[3] ?? 0));
    const r=Math.round(65535*colour.r), g=Math.round(65535*colour.g), b=Math.round(65535*colour.b);
    const opacity=Math.round(65535*THREE.MathUtils.clamp(inner,0,1));
    for (let corner=0;corner<4;corner++) {
      const vertex=index+corner, i=2*vertex, j=3*vertex, k=4*vertex;
      positions[j]=x; positions[j+1]=y; positions[j+2]=z;
      normals[j]=normal.x; normals[j+1]=normal.y; normals[j+2]=normal.z;
      corners[i]=cornersXY[corner][0]; corners[i+1]=cornersXY[corner][1];
      sizes[i]=w; sizes[i+1]=h;
      variations[k]=vr; variations[k+1]=vg; variations[k+2]=vb; variations[k+3]=va;
      brushes[k]=turn; brushes[k+1]=Math.min(seed,0.999); brushes[k+2]=kind; brushes[k+3]=sway;
      pigments[k]=r; pigments[k+1]=g; pigments[k+2]=b; pigments[k+3]=opacity;
    }
    indices.push(index, index+1, index+2, index, index+2, index+3);
    padding = Math.max(padding, Math.hypot(w,h));
    movement = Math.max(movement, sway * Math.hypot(.66,.06));
  }
  function* buildSteps(snow = false):Generator<void,THREE.BufferGeometry> {
    const geometry = new THREE.BufferGeometry();
    let complete = false;
    try {
      for (const [name, values, size] of [
        ['position',positions,3], ['normal',normals,3], ['brush',brushes,4], ['dabSize',sizes,2],
      ] as const) {
        yield;
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(values.subarray(0,4*count*size), size));
      }
      // Colours are linear unit values. Normalized integers retain the public
      // setXYZ/getY API used by winter deposits and the golden landmark tree.
      yield;
      geometry.setAttribute('dabCorner',new THREE.Int8BufferAttribute(corners.subarray(0,count*8),2));
      yield;
      geometry.setAttribute('dabVariation',new THREE.Int16BufferAttribute(variations.subarray(0,count*16),4,true));
      yield;
      geometry.setAttribute('dabColour',new THREE.Uint16BufferAttribute(pigments.subarray(0,count*16),4,true));
      yield;
      geometry.setIndex(indices);
      // Use the same AABB centre and maximum squared distance as Three.
      // Each set of four vertices stores the same Float32 dab centre.
      const p=geometry.attributes.position, box=new THREE.Box3(), point=new THREE.Vector3();
      for(let i=0;i<p.count;i+=4) {
        if((i&1023)===0)yield;
        box.expandByPoint(point.fromBufferAttribute(p,i));
      }
      const sphere=new THREE.Sphere();
      box.getCenter(sphere.center);
      let max=0;
      for(let i=0;i<p.count;i+=4) {
        if((i&1023)===0)yield;
        max=Math.max(max,point.fromBufferAttribute(p,i).distanceToSquared(sphere.center));
      }
      sphere.radius=Math.sqrt(max)+(padding+movement+.012);
      geometry.boundingSphere=sphere;
      if(snow) yield* winterCanopy(geometry);
      complete=true;
      return geometry;
    } finally {
      if(!complete)geometry.dispose();
    }
  }
  return { add, build:()=>finishFoliage(buildSteps()), buildSteps, random, reserve };
}

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const GREEN = ['#186977','#26866f','#52ad5e','#9cd755','#e5ef85'].map(hex => new THREE.Color(hex));
const PINE = ['#20565d','#227463','#36905c','#6fb556','#b7d967'].map(hex => new THREE.Color(hex));

function ramp(out: THREE.Color, stops: THREE.Color[], tone: number) {
  const f = THREE.MathUtils.clamp(tone, 0, .99999) * (stops.length - 1), k = Math.floor(f);
  return out.copy(stops[k]).lerp(stops[k + 1], f - k);
}

/** Overlapping shoulders under a continuous mantle. The branch, lobe and
 * whole-crown spheres contribute at different scales. Carry their blended
 * outward normal and the local inverse radius into the projected brush. */
export function broadleafCrown(tips: THREE.Vector3[], compact: boolean) {
  return finishFoliage(broadleafCrownSteps(tips,compact));
}

export function* broadleafCrownSteps(tips: THREE.Vector3[], compact: boolean) {
  const dabs = createDabs(4201), random = dabs.random;
  const mid = tips[0], colour = new THREE.Color();
  const normal = new THREE.Vector3(), local = new THREE.Vector3(), radial = new THREE.Vector3();
  const p = new THREE.Vector3(), up = V(0,1,0);
  const leaf = compact ? .426 : .203;
  const density = compact ? 34 : 150;
  const lobes: { centre: THREE.Vector3; size: number; shoulder: THREE.Vector3; span: number; count: number }[] = [];
  for (const [i, tip] of tips.entries()) {
    const span = i === 0 ? 2.7 : 2.1 + (i % 2) * .28;
    const shoulder = tip.clone().addScaledVector(up,i === 0 ? 1.55 : .15);
    const count = Math.ceil(1.3 * Math.round(density * span * span));
    const part = Math.floor(count * .128);
    lobes.push({centre:shoulder, size:span*.83, shoulder, span, count:count - 5*part});
    for (let j = 0; j < 5; j++) {
      const a = i * GOLDEN + TAU * (j + random() * .22) / 5;
      const reach = span * (.54 + .119 * random());
      const lift = j % 2 ? .196 : -.17 + random()*.097;
      const centre = shoulder.clone().add(V(reach * Math.cos(a), span * lift, reach * Math.sin(a)));
      lobes.push({centre, size:span*(.46 + .116*random()), shoulder, span, count:part});
    }
  }
  dabs.reserve(lobes.reduce((total,lobe)=>total+1+lobe.count,0));
  const low = Math.min(...lobes.map(b=>b.centre.y - b.size * .78));
  const high = Math.max(...lobes.map(b=>b.centre.y + b.size * .78));
  for (const [id, lobe] of lobes.entries()) {
    yield;
    const {centre, shoulder, span, size, count} = lobe;
    const phase = random() * TAU;
    const mass = centre === shoulder;
    normal.subVectors(centre, mid).normalize();
    if (normal.lengthSq()<.01) normal.copy(up);
    const level = (centre.y - low)/(high - low);
    // Soft closed underpainting keeps the canopy opaque from the ground,
    // from the side and from above, including sparse winter lighting.
    dabs.add(centre.x,centre.y,centre.z,{
      w:size*1.015, h:size*.829, turn:(random()-.5)*.47, seed:random(), kind:2,
      normal, colour:ramp(colour,GREEN,.06+.59*level), inner:mass?.62:.74, sway:.39,
      variation:[0,0,.66,0],
    });
    // Estimate contact with neighbouring lobes once at build time. Inner
    // leaves darken softly without multiplying a shadow per overlapping card.
    const neighbours = lobes.filter(other=>other !== lobe &&
      centre.distanceToSquared(other.centre) < (1.12*size + other.size)**2);
    for (let j=0; j<count; j++) {
      if ((j&31)===0) yield;
      const u = (j+.5)/count*2-1, a = j*GOLDEN + phase + (random()-.5)*.27;
      const circle = Math.sqrt(1-u*u);
      local.set(circle*Math.cos(a),u,circle*Math.sin(a));
      const k = .738 + .286 * Math.sqrt(random()) + .044*Math.cos(3*a+.81*id);
      p.copy(centre).addScaledVector(local,size*k);
      p.y = centre.y + .775*u*size*k;
      radial.subVectors(p,shoulder).normalize();
      normal.subVectors(p,mid).normalize().multiplyScalar(.28).addScaledVector(radial,.43)
        .addScaledVector(local,.69).normalize();
      let buried = 0;
      for (let m=0; m<neighbours.length; m++) {
        const n = neighbours[m], dy = p.y - n.centre.y;
        const d2 = p.distanceToSquared(n.centre) + .59 * dy*dy;
        buried = Math.max(buried,1 - d2/(n.size*n.size));
      }
      const t = (p.y-low)/(high-low);
      const exposure = .70 + .30*THREE.MathUtils.smoothstep(k,.72,1.03);
      const occlusion = exposure*(1-.34*buried);
      const jitter = .073*(random()-.5) + .024*Math.sin(3*a+phase);
      const tone = .047+.84*t+.143*normal.y+.05*(k-.8)+jitter-.095*buried;
      ramp(colour,GREEN,tone);
      const w = leaf*(.826+.433*random())*(mass?1:.92);
      const tilt = .58*Math.sin(a) + (random()-.5)*2.53;
      dabs.add(p.x,p.y,p.z,{
        w,h:w*(.84+.24*random()), turn:tilt, seed:random(), kind:0,
        colour, normal, inner:occlusion, sway:.43+.19*k,
        variation:[0,0,Math.min(.36,w/(.7*size+.3*span)),0],
      });
    }
  }
  return yield* dabs.buildSteps();
}

// Local snow interception for a generated spruce. Sample the highest
// spray above the centre and shoulders of each bough, in tree metres.
// Reuse the two spare pine variation channels. No extra attribute or draw.
function* winterCanopy(geometry: THREE.BufferGeometry) {
  const { position: p, dabSize: size, dabVariation: paint } = geometry.attributes;
  const n = 112, step = 8;
  const top = new Float32Array(n*n);
  const index = (a:number) => Math.max(0,Math.min(n-1,Math.round(a*step+n/2)));
  for (let i=0; i<p.count; i+=4) {
    if((i&127)===0)yield;
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    const r = size.getX(i)*.79;
    for (let row=index(z-r);row<=index(z+r);row++) {
      const dz = (row-n/2)/step - z;
      for (let col=index(x-r);col<=index(x+r);col++) {
        const dx = (col-n/2)/step - x;
        if (dx*dx+dz*dz<r*r) top[row*n+col] = Math.max(top[row*n+col],y);
      }
    }
  }
  for (let i=0; i<p.count; i+=4) {
    if((i&255)===0)yield;
    const x=p.getX(i), z=p.getZ(i), y=p.getY(i), r=size.getX(i)*.72;
    const exposed=(dx:number,dz:number) =>
      1-THREE.MathUtils.smoothstep(top[index(z+dz)*n+index(x+dx)]-y,.30,1.64);
    const openness = (2*exposed(0,0)+exposed(r,0)+exposed(-r,0)+exposed(0,r)+exposed(0,-r))/6;
    for (let j=i;j<i+4;j++) paint.setZ(j,openness);
  }
}

/** Every LOD samples the same bough axes, including their terminal sprays.
 * The lower fan bends down while the upper fan lifts into the sunlight. */
export function spruceCrown(compact: boolean, distant: boolean) {
  return finishFoliage(spruceCrownSteps(compact,distant));
}

export function* spruceCrownSteps(compact: boolean, distant: boolean) {
  const dabs = createDabs(961), random = dabs.random, colour = new THREE.Color();
  const far = compact || distant;
  // Fourteen fans, eight arms, at most seven / twenty segments per arm,
  // plus the shaded backing on every far segment or every other near one.
  dabs.reserve(14*8*(far?14:30));
  const n = new THREE.Vector3(), shade = new THREE.Vector3();
  for (let k=0; k<14; k++) {
    const t = k/13, y = 3 + 12*t;
    const foot = spruceAxis(y);
    const reach = 4.5*(1-t)**.85 + .5;
    for (let j=0; j<8; j++) {
      yield;
      const phase = j*5.413 + k*13.837;
      const a = j*TAU/8 + k*GOLDEN + Math.sin(phase)*.19;
      const dx = Math.cos(a), dz = Math.sin(a);
      const len = reach*(.94+.147*Math.cos(phase*1.73));
      const steps = Math.max(3,Math.round(len/(far?.84:.269)));
      // Every level uses the same continuous shoot. Leave the endpoints,
      // segment count, card sizes and wind weights at their authored values.
      const bow = .21*(1.-.68*t)*Math.sin(1.39*phase);
      const roll = .19*Math.cos(phase*1.61);
      for(let s=1; s<=steps; s++) {
        const station = s/steps;
        const u = station + .138*station*(1-station)*Math.sin(phase+station*8.1);
        const out = len*u;
        const droop = len*(-.314*Math.sin(2.4*u)+.109*u*u);
        const grade = -.7536*Math.cos(2.4*u) + .218*u;
        const slope = 1/Math.sqrt(1+grade*grade);
        const wing = .108 * Math.sin(u*5 + phase);
        const x = foot.x + dx*out - dz*wing;
        const z = foot.z + dz*out + dx*wing;
        const h = y + droop + .14*Math.sin(phase) + bow*4*u*(1-u);
        const size = (far ? .93 : .466)*(1.13-.48*station)*(.9+.2*random());
        const sway = .27+.53*station;
        const ripple = Math.sin(phase+u*6.25);
        const side = .2*ripple;
        const lift = .35 + .28*t + .22*Math.cos(phase+4.5*u);
        n.set(dx*.77-dz*side,lift,dz*.77+dx*side).normalize();
        shade.set(dx*.84-dz*side,.55*lift-.385+.18*u,dz*.84+dx*side).normalize();
        // A sunlit spray and its underside turn and change pigment together.
        // Preserve a cool shadow on the whole bough, including warm larches.
        const turn = roll + .16*ripple;
        const light = .116+.361*t+.324*u+.101*n.y+.052*Math.sin(.75*phase+3*u);
        if (s%2 === 1 || far) {
          dabs.add(x-.057*dx,h-.115,z-.057*dz,{
            w:size*1.24, h:size*.56, turn:.58*turn+(random()-.5)*.17, seed:random(), kind:3,
            colour:ramp(colour,PINE,.73*light-.056), normal:shade,
            variation:[0,grade,0,slope], inner:.59+.33*u, sway,
          });
        }
        const level = light+.032*(random()-.5);
        dabs.add(x,h,z,{
          w:size,h:size*1.12,turn:turn+(random()-.5)*.41,seed:random(),kind:1,
          colour:ramp(colour,PINE,level),normal:n,inner:.62+.38*u,sway,
          variation:[0,grade,0,slope],
        });
      }
    }
  }
  return yield* dabs.buildSteps(true);
}

const shape = /* glsl */ `
  vec2 dP = vC; float dSeed = fract(vDab.y), dK = vDab.z, dR = 2.0, dTone = 0.0;
  float crest=0., mantle=2.;
  vec2 twig = dP;
  if (dK > .5 && dK < 1.5 && vDab.w > .001) {
    // Keep the deposit level as the spray bends out over the slope.
    float ca = sqrt(max(0.,1.-vDab.x*vDab.x));
    twig = vec2(ca*dP.x-vDab.x*dP.y,ca*dP.y+vDab.x*dP.x);
  }
  if (dK < 0.5) {
    // Five swept blades. Each uses a tapered quadratic contour, with a
    // calligraphic midrib and no independent leaflets floating off the stem.
    float s = dSeed - .5;
    vec2 q = vec2(dP.x + s*.12, dP.y);
    float tip = leafStroke(q - vec2(0., .42), .255, .52, s*.16);
    float left = leafStroke(mat2(.56,-.828,.828,.56)*(q-vec2(-.33,.145+s*.14)),.235,.562,.09);
    float right = leafStroke(mat2(.66,.751,-.751,.66)*(q-vec2(.331,.207-s*.16)),.222,.563,-.076);
    vec2 heel = vec2(abs(q.x)-.285,q.y+.325+.105*s);
    float tail = leafStroke(mat2(.716,-.698,.698,.716)*heel,.229,.552,-.082);
    dR = min(min(tip,tail),min(left,right));
    dTone = (dR == tip ? .29 : dR == tail ? -.38 : dR == left ? .12 : -.06) + .14*s;
    dTone += .107 * (1.-smoothstep(.02,.135,dR));
  } else if (dK < 1.5) {
    ${needleSpray}
    if (vDab.w > .001) {
      // Small mounds connected by a loaded twig, with interrupted drips
      // under the lip. In the shadow pass use the identical contour.
      float scallop = fract(dSeed*15.71);
      float x = twig.x + (dSeed-.5)*.29;
      float crust = twig.y + (.19+.28*scallop)*x*x - .075
                  + .039*sin(x*13.+dSeed*52.) + (dSeed-.5)*.19*x;
      float radius = .16 + (.29+.39*scallop)*vDab.w;
      float thick = .045+(.108+.16*dSeed)*vDab.w;
      float shelf = length(vec2(x/radius,crust/thick));
      float cap = length(vec2((x+radius*(dSeed-.5)*1.5)/(.5*radius),
        (crust-.12*scallop)/(.82*thick)));
      mantle = min(shelf,cap);
      crest = crust-.04*scallop;
      dR = min(dR,mantle+1.-smoothstep(.14,.63,vDab.w));
    }
  } else if (dK > 2.5) {
    ${spruceSkirt}
  } else {
    // a soft ragged mass
    float ang = atan(dP.y, dP.x);
    dR = length(dP) * (1.08 + .048*sin(ang*3. + dSeed*40.) + .026*sin(ang*7. + dSeed*91.));
    dTone = .37 * dP.y - .15 * dR;
  }`;

const varyings = /* glsl */ `
varying vec2 vC;
flat varying vec4 vDab;
varying vec3 vCrown;
flat varying vec3 vCentre;
flat varying vec4 vColour;
`;

const leafMask = /* glsl */ `
float leafStroke(vec2 p, float width, float height, float bend) {
  float t = p.y/height;
  float shoulder = max(0.,1.-t*t);
  return max(abs(t),abs(p.x+bend*shoulder)/(width*shoulder*(1.+.17*t)+.008));
}
`;

const crownAttributes = varyings + WIND_FIELD + `
      attribute vec2 dabCorner;
      attribute vec4 brush;
      attribute vec2 dabSize;
      attribute vec4 dabColour;
      attribute vec4 dabVariation;
    `;
const crownVertex = /* glsl */ `
      vec3 transformed = position;
      mat4 treeWorld = modelMatrix;
      #ifdef USE_INSTANCING
        treeWorld *= instanceMatrix;
      #endif
      vCentre = (treeWorld * vec4(position, 1.0)).xyz;
      mat3 treeRotation = mat3(normalize(treeWorld[0].xyz), normalize(treeWorld[1].xyz), normalize(treeWorld[2].xyz));
      vCrown = normalize(treeRotation * normal);
      vC = dabCorner;
      vDab = brush;
      // Sway is read from brush.w at projection. Pass the stable deposit to
      // the paint and depth shaders so the same snow casts the shadow.
      vDab.w = 0.;
      if (brush.z > .5 && dabVariation.w > .5 && uFrost > .001) {
        float lee = .5-.5*dot(vCrown.xz,uWind.xy);
        float facing = smoothstep(.72,.99,dabVariation.w);
        float deposit = (.20+.79*dabVariation.z)*(.75+.25*facing)*(.79+.43*lee);
        vDab.w = clamp(uFrost * deposit,0.,1.);
      }
      vColour = dabColour;
      vec3 offset = vCentre;
      float dSeed = brush.y;
      float force = uWind.z * uHighland;
      float dGust = aNoise(windField(offset.xz));
      vCentre.xz += uWind.xy * force * brush.w * (0.05 + 0.28 * dGust * dGust) * (0.6 + 0.4 * sin(uNow * 1.3 + offset.y * 0.7 + dSeed * 6.0));
      vCentre.y += brush.w * 0.03 * sin(uNow * 2.1 + dSeed * 40.0) * force;
`;
// The wind has already displaced the centre in world space. Use it for
// shadow coordinates too, without inverting and reapplying every tree matrix.
const crownWorld = 'vec4 worldPosition = vec4(vCentre, 1.0);';
const crownProject = /* glsl */ `
      vec4 mvPosition = viewMatrix * vec4(vCentre, 1.0);
      float a = brush.x + brush.w * 0.16 * sin(uNow * 1.7 + dSeed * 30.0) * force;
      vec2 up = (viewMatrix * vec4(treeRotation[1], 0.0)).xy;
      if (dot(up, up) > 1e-4) a += atan(-up.x, up.y);
      // Fan out along the projected arm. End-on sprays retain a short
      // upright tuft as the view turns, without flipping at the centre.
      if (brush.z > .5 && dabVariation.w > .5) {
        vec3 arm = vCrown - treeRotation[1]*dot(vCrown,treeRotation[1]);
        float bearing = (viewMatrix * vec4(arm,0.)).x;
        if (brush.z < 1.5) a -= (1.87-.63*dabVariation.y) * bearing;
        else if (brush.z > 2.5) a += 1.06 * dabVariation.y * bearing;
      }
      vec2 o = dabCorner * dabSize * vec2(length(treeWorld[0].xyz), length(treeWorld[1].xyz));
      #ifdef CROWN_VIEW
        // A needle cluster must not grow into a screen-sized polygon when
        // the follow camera brushes a branch. Leave the shadow pass full size.
        float depth = max(0., -mvPosition.z);
        // Ease individual sprays out of the near plane. Clear a narrow
        // sightline to the walking character without pruning distant trees.
        o *= smoothstep(1.02+.55*dSeed,2.42+.65*dSeed,depth);
        if (depth < 14. && uFoot.w > .0) {
          vec3 aim = uFoot.xyz + vec3(0.,1.17,0.) - cameraPosition;
          float along = dot(vCentre-cameraPosition,aim)/max(.01,dot(aim,aim));
          float miss = length(vCentre-cameraPosition-aim*along);
          o *= 1.-(1.-smoothstep(.93,2.31,miss))*(1.-smoothstep(.88,1.07,along));
        }
        float projected = max(abs(o.x), abs(o.y)) * projectionMatrix[1][1];
        float cap = depth * mix(.058, .24, smoothstep(1.2, 4.8, depth));
        o *= mix(min(1., cap / max(.0001, projected)), 1., smoothstep(4.8, 7., depth));
      #endif
      vec2 across = vec2(cos(a), sin(a));
      vDab.x = across.y;
      mat2 turn = mat2(across,vec2(-across.y,across.x));
      mvPosition.xy += turn*o;
      // Sphere normal transfer. Lift the viewing-plane tangent across each
      // corner of the brush to the parent lobe. Project from the current
      // pass so an oblique mirror and a free camera share the same sphere.
      #ifdef CROWN_VIEW
        float curve = dabVariation.w > .5 ? .206 : max(dabVariation.z, .113);
        vec3 tangent = transpose(mat3(viewMatrix))*vec3(turn*dabCorner,0.);
        vCrown += (tangent-vCrown*dot(vCrown,tangent)*.52)*curve;
      #endif
      gl_Position = projectionMatrix * mvPosition;
    `;

export function createCrownDepthMaterial() {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = shader => {
    painterlyAir().share(shader);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', AIR + crownAttributes + '\nvoid main() {')
      .replace('#include <begin_vertex>', crownVertex)
      .replace('#include <project_vertex>', crownProject);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {',
      varyings + leafMask + '\nvoid main() {' + shape + '\nif (dR > 1.0) discard;');
  };
  material.customProgramCacheKey = () => 'painterly-crown-depth';
  return material;
}

export function createCrownMaterial(color: THREE.ColorRepresentation, weatherReactive: boolean) {
  const material = shadowed(painterlyAir(), {
    key: 'painterly-crown-v2',
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexPars: '\n#define CROWN_VIEW\n' + crownAttributes,
    vertex: crownVertex,
    project: crownProject,
    worldPosition: crownWorld,
    fragmentPars: varyings + leafMask + 'uniform float frostResponse;',
    fragment: shape + /* glsl */ `
      float aa = fwidth(dR) + 1e-4;
      if ((dK > .5 && dK < 1.5) || dK > 2.5) aa = min(aa,.63);
      float coverage = 1.0 - smoothstep(1.0-aa, 1.0+aa, dR);
      if (coverage < 0.04) discard;
      vec3 leafNormal = normalize(vCrown);
      float inner = vColour.a;
      float facing = smoothstep(-0.45, 0.7, dot(leafNormal, uSun));
      float sky = (0.3 + 0.7 * (leafNormal.y * 0.5 + 0.5)) * inner;
      float sun = facing * mix(0.5, 1.0, sunReach()) * (0.35 + 0.65 * inner);
      #include <paint_coverage>
      vec3 pigment = vColour.rgb;
      if (any(notEqual(diffuseColor.rgb, vec3(1.0)))) {
        // Seasonal needles and foliage retain their authored hue.
        pigment = diffuseColor.rgb * dot(pigment, vec3(0.2126, 0.7152, 0.0722));
      }
      // Leave the large underpaint dark. Pick out small fragments of light
      // on exposed leaves, fading the highlight before a dab becomes subpixel.
      float lip = smoothstep(.45,1.,dR)*(1.-smoothstep(.3,.95,aa));
      float spray = smoothstep(.13,.95,dTone+.36*dSeed)*inner*facing;
      vec3 albedo = pigment * (.88+.176*dTone+.159*inner);
      // An underside receives cool skylight between clumps. Use the authored
      // silver and copper pigments unchanged on coloured larch instances.
      float fresh = smoothstep(-.4,.91,leafNormal.y);
      albedo *= mix(vec3(.84,1.,1.11),vec3(1.067,1.025,.92),fresh);
      albedo += vec3(.135,.069,.015)*lip*spray;
      // Upturned outer sprays catch snow. Keep the needle shadow below them.
      vec3 snowTint = vec3(${new THREE.Color('#dff2ff').toArray().join(',')});
      float dust = smoothstep(-.24, .53, leafNormal.y + .36 * (vDab.y - .5));
      float cap = (.12 + .84 * dust) * (.36 + .64 * inner);
      // The dark mass under a conifer bough shares the crown normal with its
      // needles. Use the twig axis to isolate the upward ledge of each spray.
      if (vDab.w > 0.) {
        float rim = smoothstep(-.078,.085,crest);
        float snow = smoothstep(.14,.78,vDab.w)*(.87+.13*dSeed);
        float pillow = 1.-smoothstep(.75,1.04,mantle);
        float mass = dK>2.5 ? .57*rim : .075*rim + pillow*(.62+.37*rim);
        albedo *= mix(vec3(1.),vec3(.59,.75,.82),uFrost);
        cap = min(1.,snow*mass*(.90+.16*inner));
        snowTint = mix(vec3(.26,.41,.64),vec3(.92,.967,1.),rim);
        snowTint += vec3(.13,.073,.02)*rim*facing;
        albedo *= 1.-.33*snow*(1.-rim)*smoothstep(-.5,-.15,crest);
      } else {
        // Broadleaf underpaint also uses kind 2, with no spruce metadata.
        if (dK > 1.5) cap *= .025 + .21*smoothstep(-.46,.29,dP.y+.38*(dSeed-.5));
        cap *= uFrost;
      }
      albedo = mix(albedo, snowTint, frostResponse * cap);
      vec3 col = lit(albedo, sun, sky);
      float back = pow(max(dot(normalize(vCentre-cameraPosition),uSun),0.0), 3.0);
      col += albedo*uSunCol*vec3(1.12,.87,.32)*back*inner*inner*(.64+.76*lip)*(1.-cap*frostResponse);
      col += albedo * (lamps(vCentre) + stormLight(vCentre,leafNormal));
      gl_FragColor = vec4(air(col, vCentre), coverage);
    `,
  });
  material.color.set(color);
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.frostResponse = { value: weatherReactive ? 1 : 0 };
  };
  return material;
}

// Flowers use their own light ramp. Multiplying the luminance of a green
// leaf by pink loses both the pale top plane and the violet underside.
export function createBlossomMaterial() {
  return shadowed(painterlyAir(), {
    key: 'lunar-cherry',
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexPars: '\n#define CROWN_VIEW\n' + crownAttributes,
    vertex: crownVertex,
    project: crownProject,
    worldPosition: crownWorld,
    fragmentPars: varyings,
    fragment: /* glsl */ `
      float seed = vDab.y;
      float angle = atan(vC.y,vC.x + .00001);
      float lobes = cos(5.*angle + seed*19.);
      float radius = length(vC) * (1.16 + .15*lobes + .072*sin(3.*angle+seed*41.));
      float aa = min(.57, fwidth(radius)) + .0001;
      float coverage = 1. - smoothstep(1.-aa,1.+aa,radius);
      if (coverage < .04) discard;
      #include <paint_coverage>
      vec3 toMoon = normalize(vec3(-.14,.34,-.93));
      vec3 petalNormal = normalize(vCrown);
      float facing = dot(petalNormal,toMoon);
      float key = vColour.a + .11*facing + .09*vC.y + .14*(seed-.5);
      vec3 col = mix(vec3(.135,.063,.306),vec3(.65,.143,.491),smoothstep(.19,.51,key));
      col = mix(col,vec3(1.31,.521,.885),smoothstep(.42,.71,key));
      col = mix(col,vec3(1.7,.98,1.28),smoothstep(.72,1.,key));
      col *= mix(vec3(1.),vColour.rgb,.27);
      col += vec3(.28,.133,.055) * (1.-smoothstep(.04,.31,radius)) * (1.-step(.5,vDab.z));
      col += (.39*lamps(vCentre)+stormLight(vCentre,petalNormal))*col;
      gl_FragColor = vec4(air(col,vCentre),coverage);
    `,
  });
}
