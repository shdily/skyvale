import * as THREE from 'three';
import { painterlyAir } from '../render/painterly/air';
import { shadowed } from '../render/painterly/paint';
import { worldUniforms } from '../render/painterly/worldUniforms';

export type Point = [number, number, number];
export const TAU = 2 * Math.PI;
export const STONE = 0, METAL = 1, LIGHT = 2, LEAF = 3, ASH = 4, SILK = 5, TILE = 6, WATER = 7;
export const brass = '#dca34b', gold = '#ffda82', dark = '#2a4454', jade = '#23847d';
export const pearl = '#f7ead2', teal = '#49f6fc', honey = '#ffb848';
export const point = (angle: number, r: number, y: number): Point => [r * Math.sin(angle), y, r * Math.cos(angle)];

const block = new THREE.BoxGeometry();
const crystal = new THREE.OctahedronGeometry();
const stone = new THREE.DodecahedronGeometry();
const stem = new THREE.CylinderGeometry(.65, 1, 1, 7);
const sleeve = new THREE.CylinderGeometry(1, 1, 1, 12);
const course = new THREE.CylinderGeometry(1, 1, 1, 40);
const plinth = new THREE.CylinderGeometry(.86, 1, 1, 32);
const finial = new THREE.ConeGeometry(1, 1, 8);
const up = new THREE.Vector3(0, 1, 0);
const local = new THREE.Vector3(), global = new THREE.Vector3(), normal = new THREE.Vector3();
const half = new THREE.Vector3(), middle = new THREE.Vector3();
const angles = new THREE.Euler(), axis = new THREE.Quaternion();
const basis = new THREE.Matrix3();
const arcs = new Map<string, THREE.BufferGeometry>();

/** A solid, end-capped segment of a carved ring. Adjacent faces retain sharp edges. */
function arch(radius: number, width: number, depth: number, span: number) {
  const key = [radius, width, depth, span].join(':');
  let g = arcs.get(key);
  if (g) return g;
  const n = Math.max(3, Math.ceil(span * Math.min(10, 4.5 + radius)));
  const points: number[] = [], normals: number[] = [], indices: number[] = [];
  const outside = radius + width / 2, inside = radius - width / 2, half = depth / 2;
  const profile = [[outside, -half], [outside, half], [inside, half], [inside, -half]];
  for (let side = 0; side < 4; side++) {
    const start = points.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = span * i / n, x = Math.cos(a), y = Math.sin(a);
      for (let j = 0; j < 2; j++) {
        const [r,z] = profile[(side + j) % 4];
        points.push(r * x, r * y, z);
        const radial = side === 0 ? 1 : side === 2 ? -1 : 0;
        normals.push(x * radial, y * radial, side === 1 ? 1 : side === 3 ? -1 : 0);
      }
      const k = start + i * 2;
      if (i < n) indices.push(k, k+2, k+1, k+1, k+2, k+3);
    }
  }
  if (span < TAU - .0001) {
    for (const end of [false,true]) {
      const k = points.length / 3, a = end ? span : 0, sign = end ? 1 : -1;
      for (const [r,z] of profile) {
        points.push(Math.cos(a) * r, Math.sin(a) * r, z);
        normals.push(-sign * Math.sin(a), sign * Math.cos(a), 0);
      }
      if (!end) indices.push(k,k+1,k+2, k,k+2,k+3);
      else indices.push(k,k+2,k+1, k,k+3,k+2);
    }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  arcs.set(key, g);
  return g;
}

interface Piece {
  shape: THREE.BufferGeometry;
  tint: string;
  finish: number;
  transform: THREE.Matrix4;
  size: Point;
}

/** Every stone, leaf and inlay is written to one indexed batch. Wood and metal
 * grain are evaluated in the individual piece's metre axes, before rotation. */
export class RuinCraft {
  private parts: Piece[] = [];
  private vertices = 0;
  private indices = 0;

  add(shape: THREE.BufferGeometry, tint: string, finish: number, p: Point, size: Point,
    rz = 0, ry = 0, rx = 0, rotation?: THREE.Quaternion) {
    const transform = new THREE.Matrix4().compose(local.fromArray(p),
      rotation ?? axis.setFromEuler(angles.set(rx,ry,rz,'YXZ')), half.fromArray(size));
    this.parts.push({shape, tint, finish, transform, size});
    this.vertices += shape.attributes.position.count;
    this.indices += shape.index?.count ?? shape.attributes.position.count;
  }

  box(tint: string, p: Point, size: Point, finish = STONE, rz = 0, ry = 0, rx = 0) {
    this.add(block,tint,finish,p,size,rz,ry,rx);
  }

  drum(tint: string, p: Point, r: number, h: number, finish = STONE, taper = false) {
    this.add(taper ? r > 3 ? plinth : stem : r > 3 ? course : sleeve, tint, finish, p, [r,h,r]);
  }

  spire(tint: string, p: Point, r: number, h: number, finish = TILE) {
    this.add(finial,tint,finish,p,[r,h,r]);
  }

  gem(tint: string, p: Point, r: number, h = r, z = r, finish = LIGHT, angle = 0, yaw = 0) {
    this.add(crystal,tint,finish,p,[r,h,z],angle,yaw);
  }

  rock(tint: string, p: Point, size: Point, finish = STONE, lean = 0, yaw = 0) {
    this.add(stone,tint,finish,p,size,lean,yaw);
  }

  rod(tint: string, a: Point, b: Point, width: number, finish = METAL, tapered = false) {
    local.fromArray(b).sub(global.fromArray(a));
    const length = local.length();
    if (length < .0001) return;
    axis.setFromUnitVectors(up,local.multiplyScalar(1/length));
    this.add(tapered ? stem : block,tint,finish,[(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5],
      [width,length+.05*width,width],0,0,0,axis);
  }

  band(tint: string, p: Point, radius: number, width: number, depth: number,
    finish = METAL, start = 0, span = TAU, tilt = 0, yaw = 0) {
    this.add(arch(radius,width,depth,span),tint,finish,p,[1,1,1],start,yaw,tilt);
  }

  horizontal(tint: string, p: Point, radius: number, width: number, depth: number, finish = METAL) {
    this.band(tint,p,radius,width,depth,finish,0,TAU,-Math.PI/2);
  }

  finish() {
    const steps = this.finishSteps();
    let result = steps.next();
    while (!result.done) result = steps.next();
    return result.value;
  }

  /** Stage only CPU arrays until the last step. A cancelled bake can be
   * restarted from the same authored pieces without a partial geometry. */
  *finishSteps(): Generator<void, THREE.BufferGeometry> {
    const vertices = this.vertices;
    const xyz = new Float32Array(vertices*3), norm = new Int8Array(vertices*3);
    const coords = new Float32Array(vertices*3), extents = new Float32Array(vertices*4);
    const paint = new Uint8Array(vertices*4);
    const index = vertices < 65536 ? new Uint16Array(this.indices) : new Uint32Array(this.indices);
    const hue = new THREE.Color();
    let first = 0, cursor = 0, seed = 0;
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    function write({shape, tint, finish, transform, size}: Piece) {
      const {position, normal: n} = shape.attributes;
      if (!shape.boundingBox) shape.computeBoundingBox();
      shape.boundingBox!.getCenter(middle);
      shape.boundingBox!.getSize(half).multiplyScalar(.5);
      basis.getNormalMatrix(transform);
      hue.set(tint);
      const r = Math.round(hue.r*255), green = Math.round(hue.g*255), b = Math.round(hue.b*255);
      seed++;
      for (let i = 0; i < position.count; i++) {
        local.fromBufferAttribute(position,i);
        global.copy(local).applyMatrix4(transform);
        normal.fromBufferAttribute(n,i).applyNormalMatrix(basis);
        const j = (first+i)*3, k = (first+i)*4;
        xyz[j] = global.x; xyz[j+1] = global.y; xyz[j+2] = global.z;
        norm[j] = Math.round(127*normal.x); norm[j+1] = Math.round(127*normal.y); norm[j+2] = Math.round(127*normal.z);
        coords[j] = (local.x-middle.x)*size[0];
        coords[j+1] = (local.y-middle.y)*size[1];
        coords[j+2] = (local.z-middle.z)*size[2];
        extents[k] = half.x*size[0]; extents[k+1] = half.y*size[1]; extents[k+2] = half.z*size[2]; extents[k+3] = seed;
        paint[k] = r; paint[k+1] = green; paint[k+2] = b; paint[k+3] = finish;
      }
      if (shape.index) {
        const ids = shape.index.array;
        for (let j = 0; j < ids.length; j++) index[cursor++] = first + ids[j];
      } else {
        for (let j = 0; j < position.count; j++) index[cursor++] = first + j;
      }
      first += position.count;
    }

    let allowance = 0;
    for (const piece of this.parts) {
      // Never suspend with live shared transform scratch. Other ruin builders
      // may run between successive steps.
      const count = piece.shape.attributes.position.count;
      if (allowance < count) {
        yield;
        allowance = 192;
      }
      allowance -= count;
      write(piece);
    }
    // Match Three's Box3 and Sphere passes on the rounded positions.
    for (let i = 0; i < xyz.length; i += 3) {
      if (i % 1536 === 0) yield;
      box.expandByPoint(point.fromArray(xyz,i));
    }
    const sphere = new THREE.Sphere();
    box.getCenter(sphere.center);
    let maxDistance = 0;
    for (let i = 0; i < xyz.length; i += 3) {
      if (i % 1536 === 0) yield;
      maxDistance = Math.max(maxDistance, sphere.center.distanceToSquared(point.fromArray(xyz,i)));
    }
    sphere.radius = Math.sqrt(maxDistance);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(xyz,3));
    g.setAttribute('normal', new THREE.BufferAttribute(norm,3,true));
    g.setAttribute('pieceCoord', new THREE.BufferAttribute(coords,3));
    g.setAttribute('pieceExtent', new THREE.BufferAttribute(extents,4));
    g.setAttribute('pigment', new THREE.BufferAttribute(paint,4,true));
    g.setIndex(new THREE.BufferAttribute(index,1));
    g.boundingBox = box;
    g.boundingSphere = sphere;
    this.parts.length = 0;
    this.vertices = this.indices = 0;
    return g;
  }
}

/** The four shared materials differ only in uniform values. HDR emission is
 * masked to the inlaid stone and the lamp lenses, never the whole wall. */
export function ruinPaint(lit: boolean, light: boolean) {
  worldUniforms();
  const vars = 'varying vec3 vSite, vFace, vPiece; flat varying vec4 vSize, vPigment;';
  const material = shadowed(painterlyAir(),{
    key: 'celestial-ruins',
    vertexPars: vars + 'attribute vec3 pieceCoord; attribute vec4 pieceExtent, pigment;',
    vertex: `#include <begin_vertex>
      vSite=(modelMatrix*vec4(transformed,1.)).xyz;
      vFace=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vPiece=pieceCoord; vSize=pieceExtent; vPigment=pigment;`,
    fragmentPars: vars + 'uniform float uNight, uWetnessAmount;',
    fragment: `
      vec3 n=normalize(vFace);
      vec3 eye=normalize(cameraPosition-vSite);
      vec3 alb=vPigment.rgb, glow=vec3(0.);
      float kind=floor(vPigment.a*255.+.5);
      float key=smoothstep(-.12,.69,dot(n,uSun))*sunReach();
      float lift=clamp(.57+.4*n.y,0.,1.);
      float dusk=max(uDusk,uNight);
      float wet=uWetnessAmount*uHighland;
      float toe=clamp(vPiece.y/max(vSize.y,.001),-1.,1.);
      float grain=aNoise(vPiece.xz*1.2+vec2(vSize.w,vPiece.y*.51));
      float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
      vec3 edges=max(vec3(0.),vSize.xyz-abs(vPiece));
      float bevel=max(min(edges.x,edges.y),min(edges.z,max(edges.x,edges.y)));
      float fine=1.-smoothstep(.06,.36,length(fwidth(vSite)));
      if(kind==0.) {
        vec2 plane=abs(n.y)>.74?vSite.xz:vec2(abs(n.x)>.65?vSite.z:vSite.x,vPiece.y);
        vec2 brick=plane/vec2(1.63,.69);
        brick.x+=.5*mod(floor(brick.y),2.);
        vec2 line=abs(fract(brick+.5)-.5)*vec2(1.63,.69);
        float seam=(1.-smoothstep(.008,.042,min(line.x,line.y)))*fine;
        alb*=.76+.21*aHash(floor(brick))+.17*grain-.29*seam;
        alb*=.82+.18*smoothstep(-1.,-.51,toe);
        alb+=vec3(.075,.065,.042)*(1.-smoothstep(.008,.07,bevel))*fine;
        float moss=smoothstep(.60,.89,grain-.12*toe+.12*n.y);
        alb=mix(alb,vec3(.14,.24,.08)*(.69+grain*.45),moss*.36);
        alb*=1.-.13*wet;
        float glint=pow(max(dot(reflect(-eye,n),uSun),0.),19.);
        glow+=wet*(.05+.15*dusk)*rim*vec3(.37,.75,1.)+wet*glint*.24;
      } else if(kind==1.) {
        float spot=pow(max(dot(reflect(-eye,n),uSun),0.),17.);
        alb=mix(alb,vec3(.024,.20,.19),.46*smoothstep(.63,.91,grain));
        glow+=alb*(.11+.36*rim)+vec3(.96,.77,.38)*spot*key*.93;
      } else if(kind==2.) {
        float cut=.75+.24*abs(dot(n,eye))+.15*rim;
        vec3 source=mix(alb,max(alb,vec3(.079,.40,.52)),diffuseColor.r*.29);
        glow=source*totalEmissiveRadiance.r*(.29+2.16*dusk)*cut;
        alb*=.82;
      } else if(kind==3.) {
        alb*=.68+.32*lift+.23*grain;
      } else if(kind==4.) {
        float bands=sin(vPiece.x*31.+grain*4.+vSize.w);
        alb*=.78+.23*grain+.13*bands*fine;
      } else if(kind==5.) {
        alb*=.79+.19*grain+.20*smoothstep(-1.,-.75,toe);
      } else if(kind==6.) {
        float tile=abs(fract(vPiece.y*3.1)-.5);
        alb*=.79+.26*grain+.16*smoothstep(.23,.49,tile)*fine;
      } else {
        float ripples=sin(length(vPiece.xz)*11.+grain*2.);
        glow+=vec3(.12,.39,.49)*(.12+.22*rim+.055*ripples+.47*dusk);
      }
      alb=mix(alb,vec3(.71,.85,.96),uFrost*smoothstep(.53,.9,n.y)*.69);
      vec3 col=lit(alb,key,lift)+glow;
      col+=alb*(lampsOnFace(vSite,n)+stormLight(vSite,n));
      gl_FragColor=vec4(air(col,vSite),1.);`,
  });
  material.name = lit ? 'star-lit-inlay' : 'sleeping-inlay';
  material.color.setRGB(lit ? 1 : 0,1,1);
  material.emissive.setRGB(1,1,1);
  material.emissiveIntensity = (lit ? 1.72 : 1.27) * (light ? .94 : 1);
  material.userData.pieceAxes = true;
  return material;
}
