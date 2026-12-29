// Small Magic v2.2.1 ruin.js local light & normal response (MIT, Copyright (c) 2026 Patch).
import * as THREE from 'three';
import { painterlyAir } from './air';
import { shadowed } from './paint';
import { HALL_LIGHT } from './hallLight';
import { FORT_STONE } from './harborFort';

// Dressed stone and flagstone pigments from Small Magic v2.2.1 ruin.js (MIT).
// Each cut face has metre coordinates. An arch face carries its actual dimensions.
type Surface = 'wall' | 'plinth' | 'column' | 'floor' | 'flags' | 'camp' | 'arch' | 'moonArch' | 'astrolabe';

export function createCutStone(color: string, surface: Surface, waterline?: number) {
  const arch = surface === 'arch' || surface === 'moonArch';
  const stone = shadowed(painterlyAir(), {
    key: 'cut-stone-' + surface + '-' + (waterline ?? 'dry'),
    vertexPars: `varying vec3 vWorld, vFace, vLocal;
      varying vec2 vCutUV;
      ${arch ? 'attribute vec3 cutSize; flat varying vec3 vCutSize;' : ''}`,
    vertex: `#include <begin_vertex>
      vec4 wp = vec4(position,1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      vWorld = (modelMatrix * wp).xyz;
      vFace = inverseTransformDirection(normalize(transformedNormal), viewMatrix);
      vLocal = position;
      vCutUV = uv;
      ${surface === 'plinth' ? 'vCutUV.y = (1.-uv.y)*2.*abs(position.y);' : ''}
      ${arch ? 'vCutSize = cutSize;' : ''}`,
    fragmentPars: `${arch||surface==='wall'?FORT_STONE + HALL_LIGHT:''}
varying vec3 vWorld, vFace, vLocal; varying vec2 vCutUV;
      ${arch ? 'flat varying vec3 vCutSize;' : ''}`,
    fragment: `
      vec3 n = normalize(vFace);
      vec3 axes = abs(n);
      vec2 coord = axes.y > max(axes.x, axes.z) ? vWorld.xz :
        vec2(axes.x > axes.z ? vWorld.z : vWorld.x, vWorld.y);
      ${surface === 'camp' ? `
        vec2 panel = vec2(mod(vCutUV.x,2.),vCutUV.y);
        vec2 edge = min(panel, 1.-panel);
        float joint = min(edge.x,edge.y);
        float seed = .45+.15*aNoise(coord*1.45);
      ` : surface === 'astrolabe' ? `
        // Concentric courses of dressed stone and a brass tide dial. Local
        // metres keep both the joints and the compass on the turning axis.
        float r = length(vLocal.xz);
        float theta = atan(vLocal.x, vLocal.z + 0.00001);
        float ring = floor(r / .8);
        float sectors = 6.0 * max(1., ring);
        float sector = theta * sectors / 6.2831853 + .5 * mod(ring, 2.);
        float joint = min(min(fract(sector),1. - fract(sector)) * r * 6.2831853 / sectors,
                          abs(fract(r / .8 + .5) - .5) * .8);
        float seed = aHash(vec2(mod(floor(sector),sectors),ring));
        if (r < .79) { joint = .8 - r; seed = .42; }` : arch ? `
        vec2 edges = min(vCutUV, 1.0 - vCutUV) * vCutSize.xy;
        float joint = min(edges.x, edges.y);
        float seed = vCutSize.z;` : surface === 'column' ? `
        float course = (vWorld.y + 0.19) / 0.96;
        float ring = atan(vLocal.z, vLocal.x) * (4.0 / 6.2831853) + 0.5 * mod(floor(course), 2.0);
        vec2 f = fract(vec2(ring, course));
        vec2 edges = min(f, 1.0 - f) * vec2(max(0.3, length(vLocal.xz)) * 1.5708, 0.96);
        float joint = min(edges.x, edges.y);
        float seed = aHash(vec2(mod(floor(ring),4.0), floor(course)) + floor(vWorld.xz * 0.04));` : `
        vec2 block = ${surface === 'floor' || surface === 'flags' ? 'vec2(1.43, 0.98)' : 'vec2(1.25, 0.56)'};
        vec2 c = coord / block;
        float row = floor(c.y);
        c.x += 0.5 * mod(row, 2.0) + 0.37 * aHash(vec2(row, 3.0));
        vec2 f = fract(c);
        vec2 edges = min(f, 1.0 - f) * block;
        float joint = min(edges.x, edges.y);
        float seed = aHash(floor(c) + 7.0);`}
      vec3 pigment = diffuseColor.rgb * mix(0.78, 1.08, seed);
      pigment *= 0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(coord * vec2(2.4,4.0) + seed * 20.0));
      ${surface === 'camp' ? `
        // Recessed slate inlays follow the cut stones instead of floating
        // on a second rectangular grid. Fade fine brass edges at distance.
        float px = clamp(.63*length(fwidth(vCutUV)),.001,.15);
        float grain = aNoise(coord*vec2(12.,19.));
        pigment *= 1.+(.37*grain-.185)*(1.-smoothstep(.014,.06,px));
        if (vCutUV.x > 1.5) {
          float lozenge = abs(panel.x-.172)+.75*abs(panel.y-.5);
          vec2 q = abs(panel-.5);
          float star = max(q.x,q.y)+2.2*min(q.x,q.y);
          float shape = vCutUV.x > 3.5
            ? min(abs(length(q)-.224)-.021,star-.30)
            : min(abs(panel.x-.172)-.041,lozenge-.113);
          float inset = 1.-smoothstep(-px,px,shape);
          float gilt = 1.-smoothstep(.008-px,.018+px,abs(shape));
          pigment = mix(pigment,vec3(.066,.146,.153)*(.83+.45*seed),inset*.9);
          pigment = mix(pigment,vec3(.76,.47,.137),gilt*min(1.,.031/px));
        }
      ` : ''}
      ${surface === 'plinth' ? `
        // Flared terrace footings have very different heights. Use measured
        // distances below the cap for runoff staining on the side faces.
        float below = vCutUV.y;
        float arc = vCutUV.x*32.;
        float moss = aNoise(vWorld.xz*1.84+.35*aNoise(vWorld.xz*4.4));
        float stain = aNoise(vec2(arc*3.2,vWorld.y*.49));
        float veins = smoothstep(.45,.77,stain*.37+.71*moss+.085*(.5-seed));
        float wet = smoothstep(.18,1.2,below)*(.24+.59*veins);
        pigment *= 1.-wet*.44;
        pigment = mix(pigment,vec3(.041,.15,.095)+.09*seed,wet*veins*.74);
        float jointX = abs(fract(arc*.5+.5)-.5);
        float rib = 1.-smoothstep(.033,.047+fwidth(arc)*.5,jointX);
        pigment = mix(pigment,vec3(.18,.154,.126),rib*.64);
      ` : ''}
      ${surface === 'floor' ? `
        // Alternate slate lozenges and ochre limestone inlays on the larger field stones.
        // Both ends of a bed joint use the same continuous wear field.
        if (axes.y > 0.7) {
          vec2 panel = f - 0.5;
          panel += 0.06 * (vec2(seed,aHash(floor(c)+17.0))-0.5);
          float lozenge = abs(panel.x) * 1.27 + abs(panel.y);
          float gap = abs(lozenge - 0.38) * 0.72;
          float width = mix(0.012,0.036,aNoise(vWorld.xz * 1.7));
          vec3 inlay = mix(vec3(0.23,0.25,0.28),vec3(0.53,0.33,0.20),smoothstep(0.38,0.74,seed));
          pigment = mix(pigment,inlay*(0.85+0.23*seed), (1.0-smoothstep(0.36,0.40,lozenge))*step(0.26,seed));
          pigment *= mix(0.52,1.0,smoothstep(0.0,width,gap)) * step(0.26,seed) + (1.0-step(0.26,seed));
          joint *= mix(0.68,1.4,aNoise(vWorld.xz*2.4));
        }` : ''}
      ${surface === 'astrolabe' ? `
        float px = max(.002, fwidth(r));
        float brass = min(abs(r - .52),min(abs(r - 2.33),min(abs(r - 2.88),abs(r - 4.47))));
        float band = min(abs(r - 2.6) - .27, abs(r - 4.57) - .10);
        float wave = abs(r - 2.6 - .115 * sin(12. * theta));
        float angle = fract(theta * 1.90985932 + .5) - .5;
        float spoke = abs(angle) * r * .523599;
        float reach = mix(1.54, 2.21, pow(abs(cos(2. * theta)), 24.));
        float ray = min((r - .56) * .5, (reach - r) * .18) - spoke;
        float edge = .024 + .009 * aNoise(vLocal.xz * 6.);
        float detail = 1. - smoothstep(.025,.095,px);
        float grain = .88 + .17 * aNoise(11. * coord);
        vec3 gilt = mix(vec3(.41,.18,.062), vec3(.91,.63,.24), smoothstep(-.025,.025,angle)) * grain;
        vec3 enamel = vec3(.034,.147,.174) * grain;
        if (axes.y > .85) {
          pigment = mix(pigment, enamel, 1. - smoothstep(-px, px, band));
          pigment = mix(pigment, mix(enamel, gilt, .73), smoothstep(-px,px,ray) * detail);
          float stroke = min(brass, min(wave, abs(ray)));
          pigment = mix(pigment, vec3(.83,.51,.15)*grain, detail*(1. - smoothstep(edge - px,edge + px,stroke)));
        } else {
          pigment *= vec3(.47,.56,.61);
        }` : ''}
      ${surface === 'moonArch' ? `
        // Inlaid metal and a recessed border on the ring of voussoirs.
        // The back face has the opposite UV winding. Keep the bands symmetric.
        vec2 px = max(fwidth(vCutUV)*vCutSize.xy,vec2(.001));
        vec2 cell = abs(vCutUV-.5)*vCutSize.xy;
        float band = abs(edges.y-.099);
        float hollow = 1.-smoothstep(.045-px.y,.045+px.y,band);
        float fine = 1.-smoothstep(.021-px.y,.021+px.y,band);
        float bead = cell.x*.77+cell.y;
        float stud = 1.-smoothstep(.118-px.y,.118+px.y,bead);
        float frame = 1.-smoothstep(.024-px.y,.024+px.y,abs(bead-.165));
        float broad = step(.8,vCutSize.y);
        float sculpt = (1.-smoothstep(.034,.136,max(px.x,px.y)))*step(.95,axes.z);
        float trim = sculpt*max(fine, max(stud,frame)*broad);
        pigment = mix(pigment,vec3(.042,.033,.106),hollow*sculpt);
        pigment = mix(pigment,vec3(.99,.584,.265),trim);
        pigment *= mix(1.,.52,step(vCutSize.y,.24));
      ` : ''}
      pigment *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.045, joint));
      ${waterline === undefined ? '' : `pigment = mix(pigment*vec3(0.53,0.67,0.61),pigment,smoothstep(${waterline.toFixed(3)}-0.15,${waterline.toFixed(3)}+0.22,vWorld.y+0.08*aNoise(vWorld.xz*3.0)));`}
      float sun = smoothstep(-0.05, 0.5, dot(n, uSun)) * sunReach();
      vec3 sky = mix(uSkyCol, vec3(dot(uSkyCol, vec3(0.3333))), 0.6);
      vec3 fill = sky * (0.7 + 0.5 * (n.y * 0.5 + 0.5)) +
        vec3(0.07,0.09,0.03) * (1.0 - n.y) * 0.8;
      ${arch||surface==='wall'?'fill = hallLight(vWorld,n,fortLight(vWorld,n,fill),sun);':''}
      vec3 cStone = pigment * (uSunCol * sun + fill);
      cStone += pigment * lampsOnFace(vWorld,n);
      ${surface === 'moonArch' ? 'cStone += trim*vec3(.36,.178,.048);' : ''}
      gl_FragColor = vec4(air(cStone, vWorld), 1.0);`,
  });
  stone.color.set(color);
  return stone;
}

/** Two circular arcs meet at the crown. Their inner and outer tips meet at x=0,
 * so the last wedges have a mitred joint even when the arch thickness changes. */
type ArchProfile = 'pointed' | 'round' | 'vista' | 'lunar';
export function cutStoneArchGeometry(radius:number, width:number, depth:number, profile:ArchProfile, segments=13) {
  const center = radius * 0.35;
  const steps = Math.max(profile === 'vista' ? 8 : 5, Math.ceil(radius * 1.45));
  // Two dressed faces and four side walls. Each rim shares its inside
  // vertices with the flat face so a single chamfer can roll into the light.
  const blocks = profile === 'round' ? Math.max(0, Math.ceil(segments)) : steps * (profile === 'pointed' ? 2 : 4);
  const vertices = blocks * 40;
  const pos = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2), size = new Float32Array(vertices * 3);
  const indices = new (vertices < 65536 ? Uint16Array : Uint32Array)(blocks * 84);
  let cursor = 0, index = 0;
  const point = (side: number, rad: number, t: number, z: number) => {
    const a = Math.acos(center / rad) * t;
    return new THREE.Vector3(side * (rad * Math.cos(a) - center), rad * Math.sin(a), z);
  };
  function vertex(x:number,y:number,z:number,nx:number,ny:number,nz:number,
    u:number,v:number,w:number,h:number,seed:number) {
    const i = cursor * 3;
    pos[i] = x; pos[i+1] = y; pos[i+2] = z;
    normal[i] = nx; normal[i+1] = ny; normal[i+2] = nz;
    size[i] = w; size[i+1] = h; size[i+2] = seed;
    uv[cursor*2] = u; uv[cursor*2+1] = v;
    cursor++;
  }
  function quad(a:number,b:number,c:number,d:number) {
    indices[index++] = a; indices[index++] = b; indices[index++] = c;
    indices[index++] = a; indices[index++] = c; indices[index++] = d;
  }
  const us = [0,1,1,0], vs = [0,0,1,1];
  function wedge(front: THREE.Vector3[], seed: number) {
    const [a,b,c,d] = front, z = a.z;
    const lengths = [a.distanceTo(b),b.distanceTo(c),c.distanceTo(d),d.distanceTo(a)];
    const w = (lengths[0]+lengths[2])*.5, h = (lengths[1]+lengths[3])*.5;
    // Keep the old chord at the shoulder, right through the crown and down
    // to the spring. Slender lunar fillets need proportionally smaller cuts.
    const bevel = Math.min(.038+.012*seed, .12*w, .12*h, .28*z);
    const shoulder = z - .75*bevel, pad = (z-shoulder)/(2*z);
    const face = cursor;
    for (let i = 0; i < 4; i++) {
      const u = us[i] ? 1-bevel/w : bevel/w, v = vs[i] ? 1-bevel/h : bevel/h;
      const x = (1-v)*(a.x+(b.x-a.x)*u) + v*(d.x+(c.x-d.x)*u);
      const y = (1-v)*(a.y+(b.y-a.y)*u) + v*(d.y+(c.y-d.y)*u);
      vertex(x,y,z,0,0,1,u,v,w,h,seed);
      vertex(x,y,-z,0,0,-1,u,1-v,w,h,seed);
    }
    quad(face,face+2,face+4,face+6);
    quad(face+7,face+5,face+3,face+1);
    for (let j = 0; j < 4; j++) {
      const k = (j+1) % 4, p = front[j], q = front[k], len = lengths[j];
      const nx = (q.y-p.y)/len, ny = (p.x-q.x)/len;
      const rim = cursor;
      // These unit normals are tilted towards the end face. Each stone
      // keeps one continuous UV panel through the bevel, including its inlay.
      vertex(p.x,p.y,shoulder,nx*.96,ny*.96,.28,us[j],vs[j],w,h,seed);
      vertex(q.x,q.y,shoulder,nx*.96,ny*.96,.28,us[k],vs[k],w,h,seed);
      vertex(p.x,p.y,-shoulder,nx*.96,ny*.96,-.28,us[j],1-vs[j],w,h,seed);
      vertex(q.x,q.y,-shoulder,nx*.96,ny*.96,-.28,us[k],1-vs[k],w,h,seed);
      quad(rim,rim+1,face+2*k,face+2*j);
      quad(rim+3,rim+2,face+2*j+1,face+2*k+1);
      const wall = cursor;
      vertex(q.x,q.y,shoulder,nx,ny,0,0,pad,len,2*z,seed);
      vertex(p.x,p.y,shoulder,nx,ny,0,1,pad,len,2*z,seed);
      vertex(p.x,p.y,-shoulder,nx,ny,0,1,1-pad,len,2*z,seed);
      vertex(q.x,q.y,-shoulder,nx,ny,0,0,1-pad,len,2*z,seed);
      quad(wall,wall+1,wall+2,wall+3);
    }
  }
  if (profile === 'round') {
    const count = segments;
    const polar = (angle: number, r: number, z: number) => new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, z);
    for (let i = 0; i < count; i++) {
      const a = i * Math.PI / count, b = (i + 1) * Math.PI / count;
      const key = i === Math.floor(count / 2);
      const outer = radius + width * (key ? 0.68 : 0.5), inner = radius - width * 0.5;
      const seed = ((i * 37 + 9) % 53) / 53;
      const z = depth * (key ? 0.57 : 0.5) + seed * 0.018;
      wedge([polar(b,inner,z), polar(a,inner,z), polar(a,outer,z), polar(b,outer,z)], seed);
    }
  } else {
    for (const side of [-1, 1]) {
      for (let i = 0; i < steps; i++) {
        const seed = ((i * 37 + (side + 1) * 9) % 53) / 53;
        const cap = i === steps - 1;
        const outer = radius + center + width * (cap ? 0.65 : 0.5);
        const inner = radius + center - width * 0.5;
        const z = depth * (cap ? 0.57 : 0.5) + seed * 0.018;
        // Keep the front winding CCW on both mirrored halves.
        const t0 = (i + (side < 0 ? 0 : 1)) / steps;
        const t1 = (i + (side < 0 ? 1 : 0)) / steps;
        const front = [point(side,inner,t0,z),point(side,inner,t1,z),
          point(side,outer,t1,z),point(side,outer,t0,z)];
        wedge(front, seed);
        if (profile === 'lunar') {
          // A shallow roll moulding anchored to the actual intrados.
          const lip = z + .094, edge = inner - .165;
          wedge([point(side,edge,t0,lip),point(side,edge,t1,lip),
            point(side,inner,t1,lip),point(side,inner,t0,lip)], .86);
        }
        if (profile === 'vista') {
          // The projecting hood follows the extrados of the actual voussoirs.
          // Share their endpoints so the last pair closes at the crown.
          const hood = outer + width * (cap ? .36 : .23);
          const lip = z + .095;
          wedge([point(side, outer, t0, lip), point(side, outer, t1, lip),
            point(side, hood, t1, lip), point(side, hood, t0, lip)], .91);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos,3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal,3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv,2));
  geometry.setAttribute('cutSize', new THREE.BufferAttribute(size,3));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  return geometry;
}

export function cutStoneArch(radius: number, width: number, depth: number, material: THREE.Material,
  profile: ArchProfile = 'pointed') {
  const mesh = new THREE.Mesh(cutStoneArchGeometry(radius,width,depth,profile),material);
  mesh.name = profile + '-voussoir-arch';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export { cutStoneArch as pointedArch };

/** Deep-carved 160-segment 20-flute classical Greco-Roman Doric/Corinthian column shaft (`REF 13` dramatic 3D concave flute relief!). */
export function makeFlutedColumnGeometry(topR: number, botR: number, height: number, flutes = 20): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(topR, botR, height, flutes * 8, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.001) continue;
    const yNorm = Math.abs(y) / (height * 0.5);
    // Deep sculpted concave classical flutes with crisp sharp arris ridges catching oblique sunset light (REF 13!)
    const fluteMask = 1.0 - THREE.MathUtils.smoothstep(yNorm, 0.89, 0.97);
    const ang = Math.atan2(z, x);
    const groove = Math.cos(ang * flutes) * 0.5 + 0.5;
    const concave = Math.pow(groove, 1.35);
    const inset = 1.0 - (0.168 * concave) * fluteMask;
    pos.setXYZ(i, x * inset, y, z * inset);
  }
  geo.computeVertexNormals();
  return geo;
}
