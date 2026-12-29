import * as THREE from 'three';
import { Craft, LAMP, type Point } from './marketCraft';
import { midnight, tau, type ScenicBatch } from './farScenery';
import { whalePassage } from './whalePassage';

const { sin, cos, abs } = Math;
const { smoothstep } = THREE.MathUtils;

// Longitudinal distance, spine, vertical and horizontal radii. Work in
// profile here. The finished mesh faces local +Z like the skeletal actor.
const body = [
  [-16,.19,.15,.27], [-15.74,.22,1.02,1.54], [-14.77,.32,2.11,2.96],
  [-12.76,.47,3.40,4.23], [-10,.66,4.09,4.61], [-6.7,.83,4.45,4.67],
  [-2.8,.89,4.29,4.36], [1.53,.63,3.59,3.68], [5.95,.27,2.60,2.79],
  [10,-.11,1.71,1.77], [13,-.26,1.08,1.10], [15.5,.08,.73,.83],
  [17,.41,.55,.82], [18,.57,.15,.37],
];

function profile(t: number, component: number) {
  const i = Math.min(Math.floor(t), body.length - 2), f = t - i;
  const a = body[Math.max(0, i-1)][component], b = body[i][component];
  const c = body[i+1][component], d = body[Math.min(body.length-1,i+2)][component];
  return b + .5 * f * (c-a + f * (2*a - 5*b + 4*c-d + f * (3*(b-c) + d-a)));
}

function flank(t: number, angle: number, lift = 0): Point {
  const x = profile(t,0), y = profile(t,1);
  return [x, y + cos(angle) * (profile(t,2) + lift), sin(angle) * (profile(t,3) + lift)];
}

// Connect rings with shared vertices and closed ends. Shared normals follow
// the bend continuously across every station, including the angular seam.
class Cetacean extends Craft {
  private xyz: number[] = [];
  private rgba: number[] = [];
  private elements: number[] = [];

  spot(x: number, y: number, z: number, c: THREE.Color, kind = 0) {
    this.xyz.push(x,y,z);
    this.rgba.push(Math.round(255*c.r), Math.round(255*c.g), Math.round(255*c.b), kind);
  }

  // Sample the actual two triangles of a torso cell. Sampling the ideal
  // curve instead can leave tiny lights hovering above a compact cheek.
  surface(t: number, angle: number, lift = 0): Point {
    const rows = this.compact ? 26 : 35, sides = this.compact ? 40 : 48;
    const u = t * rows / (body.length-1);
    let theta = angle;
    for (let k=0;k<4;k++) theta -= (theta+.29*sin(theta)-angle)/(1+.29*cos(theta));
    const v = ((theta/tau)%1+1)%1 * sides;
    const i = Math.min(rows-1, Math.floor(u)), j = Math.floor(v);
    const x = u-i, y = v-j;
    const a = 3*(i*sides+j), b = 3*(i*sides+(j+1)%sides);
    const c = a+3*sides, d = b+3*sides;
    const p = this.xyz;
    const at = (k: number) => x+y<=1
      ? (1-x-y)*p[a+k]+x*p[c+k]+y*p[b+k]
      : (x+y-1)*p[d+k]+(1-x)*p[b+k]+(1-y)*p[c+k];
    return [at(0),at(1)+lift*cos(angle),at(2)+lift*sin(angle)];
  }

  // Shallow luminous inlays aligned to the skin tangent. The underside of
  // each mark is inside the whale, so only the domed cap needs triangles.
  inlay(t: number, angle: number, r: number, color: THREE.Color) {
    const center = new THREE.Vector3(...this.surface(t,angle));
    const tangent = new THREE.Vector3(...this.surface(t+.01,angle)).sub(center).normalize();
    const normal = new THREE.Vector3(...this.surface(t,angle+.01)).sub(center).cross(tangent).normalize();
    const across = new THREE.Vector3().crossVectors(normal,tangent);
    const p = new THREE.Vector3().copy(center).addScaledVector(normal,.021+.45*r);
    const start = this.xyz.length/3;
    this.spot(p.x,p.y,p.z,color,LAMP);
    for (let i=0; i<6; i++) {
      const a = tau*i/6;
      p.copy(center).addScaledVector(normal,.004).addScaledVector(tangent,1.34*r*cos(a))
        .addScaledVector(across,r*sin(a));
      this.spot(p.x,p.y,p.z,color,LAMP);
      this.elements.push(start,start+1+i,start+1+(i+1)%6);
    }
  }

  sweep(rows: number, sides: number, sample: (i:number, angle:number) => void, reverse = false) {
    const start = this.xyz.length / 3;
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j < sides; j++) {
        sample(i/rows, (reverse ? -tau : tau) * j / sides);
        if (i === rows) continue;
        const a = start + i*sides + j, b = start + i*sides + (j+1)%sides;
        this.elements.push(a,b,a+sides, b,b+sides,a+sides);
      }
    }
    const end = start + rows*sides;
    for (let j = 1; j < sides-1; j++) {
      this.elements.push(start,start+j+1,start+j, end,end+j,end+j+1);
    }
  }

  override finish() {
    // Eyes, lip and stars use the scenery atlas too. Merge once so the whole
    // silhouette, even at full detail, remains a single opaque draw.
    const accents = super.finish();
    const pos = accents.getAttribute('position'), color = accents.getAttribute('pigment');
    const offset = this.xyz.length / 3;
    const vertices = new Float32Array(this.xyz.length + pos.count*3);
    const pigment = new Uint8Array(this.rgba.length + pos.count*4);
    vertices.set(this.xyz);
    vertices.set(pos.array, this.xyz.length);
    pigment.set(this.rgba);
    pigment.set(color.array, this.rgba.length);
    for (const i of accents.index!.array) this.elements.push(offset + i);
    accents.dispose();
    const result = new THREE.BufferGeometry().setIndex(this.elements);
    result.setAttribute('position',new THREE.BufferAttribute(vertices,3).setUsage(THREE.DynamicDrawUsage));
    result.setAttribute('pigment',new THREE.BufferAttribute(pigment,4,true));
    result.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(vertices.length),3)
      .setUsage(THREE.DynamicDrawUsage));
    return result;
  }
}

const blue = new THREE.Color('#152e60'), indigo = new THREE.Color('#265e94');
const lagoon = new THREE.Color('#26a9b0'), silver = new THREE.Color('#a5e2df');
const ivory = new THREE.Color('#fff0cf'), pleat = new THREE.Color('#609eb3');
const amber = new THREE.Color('#ffcd78'), ink = new THREE.Color(midnight);
const frost = new THREE.Color('#92eaea'), glint = new THREE.Color('#ffe7ac');

function torso(c: Cetacean) {
  const color = new THREE.Color();
  // The ventral pleats need more samples than the broad, smooth crown.
  c.sweep(c.compact ? 26 : 35, c.compact ? 40 : 48, (u,theta) => {
    const a = theta + .29*sin(theta);
    const t = u*(body.length-1);
    const [x,y,z] = flank(t,a);
    const down = -cos(a);
    const stripe = .11 + .073*sin(.42*x) - .10*smoothstep(x,5,15);
    const ivoryEdge = smoothstep(down-stripe,-.065,.074);
    const ribs = smoothstep(down,.24,.51) * smoothstep(x,-15.65,-10) * (1-smoothstep(x,1,10));
    const furrow = Math.pow(.5+.5*cos(20*a),2) * ribs;
    const mottled = .5 + .24*sin(5*a+.55*x) + .17*cos(11*a-.83*x);
    color.copy(blue).lerp(indigo,smoothstep(down,-1,-.18))
      .lerp(lagoon,.68*smoothstep(down,-.54,.11) + .18*mottled)
      .lerp(silver,ivoryEdge).lerp(ivory,.86*ivoryEdge*smoothstep(down,.12,.96))
      .lerp(pleat,furrow*.72);
    c.spot(x,y+.116*furrow,z-.054*furrow*sin(a),color);
  });
  // A swept dorsal with a broad base embedded in the back.
  c.sweep(c.compact ? 7 : 12, 10, (u,a) => {
    const chord = .075 + 2.86*(1-u)**1.26;
    color.copy(blue).lerp(indigo,.55+.29*cos(a)).lerp(lagoon,.67*u);
    c.spot(3.8+2.64*u+chord*cos(a), 2.21+4.06*u+.54*(1-u)*cos(a),
      (.045+.54*(1-u))*sin(a),color);
  },true);
}

function foil(c: Cetacean, side: number, tail: boolean) {
  const color = new THREE.Color();
  c.sweep(c.compact ? 12 : 18, c.compact ? 10 : 16, (u,a) => {
    const end = 1-u;
    const length = tail ? 8.16 : 9.58;
    const span = (tail ? .03 : 3.22) + length * u;
    const chord = tail ? .11 + (1.29+1.12*sin(Math.PI*u))*Math.sqrt(end)
      : .09 + 2.05*(1-u*u)**.62;
    const x = tail ? 16.54 + 4.32*u*u - .24*sin(Math.PI*u) : -3.81 + 8.92*u**1.36;
    const y = tail ? .28 + .26*u + 1.42*u*u : -.50 - 2.53*u - .34*sin(Math.PI*u);
    const thickness = .037 + (tail ? .50 : .53)*Math.sqrt(end)*(.84+.37*sin(Math.PI*u));
    const hollow = -.11*cos(a)*end;
    color.copy(indigo).lerp(blue,smoothstep(sin(a),0,1))
      .lerp(lagoon,.52*u+.31*smoothstep(-cos(a),.24,.98))
      .lerp(silver,.76*smoothstep(-sin(a),.02,1));
    const rim = cos(a) < -.97;
    if (rim) color.copy(amber).lerp(ivory,u*.62);
    else color.lerp(silver,.38*smoothstep(u,.65,1));
    c.spot(x+chord*cos(a), y+thickness*sin(a)+hollow, side*span, color, rim ? LAMP : 0);
  },side<0);
}

function markings(c: Cetacean, side: number) {
  // The mouth arc follows the change in curvature from nose to cheek.
  c.sweep(c.compact ? 11 : 18, 6, (u,a) => {
    const [x,y,z] = c.surface(4.1*u, Math.PI*.5 + .12 + .064*sin(Math.PI*u), .018);
    const r = .026 + .047*sin(Math.PI*u);
    c.spot(x,y+cos(a)*r,side*z+sin(a)*r,ink);
  });
  const [x,y,z] = c.surface(3.78, Math.PI*.5-.026, .01);
  c.puff(midnight,x,y,side*z,.68,.57,.26);
  c.puff('#f7a548',x-.043,y,side*(z+.17),.471,.414,.173,LAMP);
  c.puff('#102048',x-.123,y+.014,side*(z+.30),.26,.295,.086);
  c.puff('#fff7e6',x-.231,y+.155,side*(z+.39),.105,.094,.048,LAMP);
  const [u,v,w] = c.surface(4.53,.076,.014);
  c.puff(midnight,u,v,side*w,.43,.07,.14);
  // Two latitude bands of pale freckles. Surface positions are deterministic
  // on both detail tiers so a compact client retains the same constellation.
  const count = c.compact ? 41 : 63;
  for (let i=0; i<count; i++) {
    const t = 2.63 + 8.37*((i*.6180339)%1);
    const a = .42 + .78*(.5+.5*sin(i*7.64+t)) + .12*cos(i*.83);
    const r = i%8 ? .041+.054*(.5+.5*sin(i*2.64)) : .147;
    c.inlay(t,side*a,r,i%8 ? frost : glint);
  }
  // An uninterrupted, tapering teal stroke wraps underneath the eye.
  c.sweep(c.compact ? 18 : 26,5,(u,a) => {
    const [px,py,pz] = c.surface(4.4+5.87*u,1.40+.13*sin(8*u)+.032*cos(17*u),.009);
    const r = .019+.051*sin(Math.PI*u);
    c.spot(px,py+r*cos(a),side*pz+r*sin(a),silver,LAMP);
  });
}

// Area-weighted face normals directly in the indexed position buffers.
// Avoid three vector decodes and three normal attribute round trips per
// triangle on a moving mesh. The unit vectors remain smooth across rings.
function followSurface(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position').array;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const n = normal.array, triangles = geometry.index!.array;
  n.fill(0);
  for (let i = 0; i < triangles.length; i+=3) {
    const a = triangles[i]*3, b = triangles[i+1]*3, c = triangles[i+2]*3;
    const x1=p[b]-p[a], y1=p[b+1]-p[a+1], z1=p[b+2]-p[a+2];
    const x2=p[c]-p[a], y2=p[c+1]-p[a+1], z2=p[c+2]-p[a+2];
    const x=y1*z2-z1*y2, y=z1*x2-x1*z2, z=x1*y2-y1*x2;
    n[a]+=x; n[a+1]+=y; n[a+2]+=z;
    n[b]+=x; n[b+1]+=y; n[b+2]+=z;
    n[c]+=x; n[c+1]+=y; n[c+2]+=z;
  }
  for (let i=0; i<n.length; i+=3) {
    const x=n[i], y=n[i+1], z=n[i+2];
    const inv=1/(Math.sqrt(x*x+y*y+z*z) || 1);
    n[i]=x*inv; n[i+1]=y*inv; n[i+2]=z*inv;
  }
  normal.needsUpdate = true;
}

// Cache spatial phases so the hot loop needs one pair of trigonometric
// samples per stroke, not per vertex. The travelling wave precedes the flukes.
export function skyWhale(scene: ScenicBatch) {
  const c = new Cetacean(scene.compact);
  torso(c);
  for (const side of [-1,1]) {
    foil(c,side,false);
    foil(c,side,true);
    markings(c,side);
  }
  const whale = scene.part(c,'云鲸',false);
  const geometry = whale.geometry;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const rest = new Float32Array(pos.array);
  const rig = new Float32Array(pos.count * 8);
  for (let i = 0, k = 0; i < pos.count; i++, k+=8) {
    const x = rest[i*3], y = rest[i*3+1], z = abs(rest[i*3+2]);
    const flex = Math.max(0,(x+6)/26);
    const fluke = smoothstep(x,13.5,17.5) * smoothstep(z,1.05,8.35);
    const chest = smoothstep(x,-15.9,-10.6) * (1-smoothstep(x,-1,8));
    const arm = x < 8 ? Math.max(0,z-4.24) : 0;
    const sway = 4.18*flex*flex;
    rig[k] = sway*cos(.125*x) + fluke*.91*cos(.125*x+.58);
    rig[k+1] = sway*sin(.125*x) + fluke*.91*sin(.125*x+.58);
    rig[k+2] = .86*flex*flex*cos(.148*x);
    rig[k+3] = .86*flex*flex*sin(.148*x);
    rig[k+4] = arm;
    rig[k+5] = smoothstep(arm,0,.96);
    rig[k+6] = .142*chest*smoothstep(-y,.38,2.65);
    rig[k+7] = .017*chest*smoothstep(-y,-.4,1.2);
  }

  const wake = new THREE.Object3D();
  whale.add(wake);
  let previous = -1;
  function pose(time: number, _dt: number, breath: number) {
    if (previous === time) return;
    previous = time;
    const drive = 1.12*time + .13*sin(.48*time);
    const down = sin(drive), up = cos(drive);
    const yaw = .68*time, left = sin(yaw), right = cos(yaw);
    const wing = .83*time, beat = .268*sin(wing), lag = .021*cos(wing);
    for (let i=0,k=0; i<rest.length; i+=3,k+=8) {
      const x = rest[i], y = rest[i+1], z = rest[i+2];
      let side = z*(1+rig[k+7]*breath) + rig[k+2]*left - rig[k+3]*right;
      let height = y + rig[k]*down - rig[k+1]*up - rig[k+6]*breath;
      const arm = rig[k+4];
      if (arm) {
        // Rotate the whole foil around the shoulder. Folding its span while
        // raising the tip preserves chord thickness and the leading edge.
        const tilt = beat - lag*arm, s = sin(tilt), c = cos(tilt)-1;
        const offset = (y+.75)*rig[k+5];
        height += arm*s+offset*c;
        side += Math.sign(z)*(arm*c-offset*s);
      }
      pos.array[i] = side;
      pos.array[i+1] = height;
      pos.array[i+2] = -x;
    }
    pos.needsUpdate = true;
    followSurface(geometry);
    const swell = (24/26)**2;
    wake.position.set(.86*swell*sin(yaw-.148*18),.57+4.18*swell*sin(drive-.125*18),-18);
  }
  pose(0,0,.5+.5*cos(.84*Math.PI/3.6));
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 6;
  whalePassage(scene, {
    carrier:whale, root:whale, center:0, pose, wake:()=>wake,
    mouth:out=>{whale.localToWorld(out.set(0,.17,16));},
  });
}
