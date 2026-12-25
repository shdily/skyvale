import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { markJoinery } from './painterly/joinery';
import type { Brazier } from './painterly/brazierFire';

// All scales are relative to the seat of the cup, just above the capstone.
// Keep the six lanterns in one batch, including the coal bed and pivot pins.
export function dawnBraziers(fires: readonly Brazier[], compact: boolean) {
  const pieces: THREE.BufferGeometry[] = [];
  const turns = compact ? 16 : 32;
  const profile = [[0,0],[.235,0],[.265,.026],[.265,.067],[.209,.086],[.215,.11],
    [.30,.125],[.425,.238],[.45,.265],[.48,.283],[.48,.345],[.435,.345],
    [.41,.285],[.25,.151],[0,.151]];
  for (const {x,y,z} of fires) {
    const piece = (geometry: THREE.BufferGeometry, kind: number, dx: number, dy: number, dz: number) => {
      geometry.translate(dx,dy,dz);
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      const p = g.attributes.position;
      const local = new Float32Array(p.count*4);
      for (let i=0; i<p.count; i++) {
        local[4*i] = p.getX(i);
        local[4*i+1] = p.getY(i);
        local[4*i+2] = p.getZ(i);
        local[4*i+3] = kind;
      }
      g.setAttribute('aCup',new THREE.BufferAttribute(local,4));
      g.translate(x,y-.26,z);
      pieces.push(g);
    };
    const ring = (r: number, wire: number, h: number) =>
      piece(new THREE.TorusGeometry(r,wire,6,turns).rotateX(Math.PI/2),1,0,h,0);
    piece(new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),turns),0,0,0,0);
    ring(.481,.022,.343);
    ring(.479,.011,.285);
    ring(.265,.014,.061);
    piece(new THREE.CylinderGeometry(.39,.26,.10,turns),2,0,.216,0);
    for (const sign of [-1,1]) {
      // The bail rotates around the lug. Its lower edge clears the stone.
      piece(new THREE.CylinderGeometry(.041,.05,.125,10).rotateZ(Math.PI/2),1,.459*sign,.244,0);
      piece(new THREE.TorusGeometry(.098,.018,6,compact ? 12 : 20).rotateY(Math.PI/2),1,.505*sign,.148,0);
      piece(new THREE.OctahedronGeometry(.058).scale(.72,1,1),1,.524*sign,.244,0);
      // Rising sun and two rays held flush against each inward shaft face.
      const face = sign*.446;
      piece(new THREE.TorusGeometry(.103,.014,5,16).rotateY(Math.PI/2),1,face,-.665,0);
      piece(new THREE.OctahedronGeometry(.082).scale(.43,1.04,1),1,face,-.665,0);
      for (const s of [-1,1]) {
        piece(new THREE.BoxGeometry(.031,.217,.024).rotateX(-.36*s),1,face,-.577,s*.158);
      }
      piece(new THREE.BoxGeometry(.03,.146,.026),1,face,-.489,0);
    }
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  const material = shadowed(painterlyAir(),{
    key: 'dawn-cast-bronze',
    vertexPars: 'attribute vec4 aCup; varying vec4 vCup; varying vec3 vWorld, vN;',
    vertex: `#include <begin_vertex>
      vCup = aCup;
      vWorld = (modelMatrix * vec4(position,1.)).xyz;
      vN = inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars: 'varying vec4 vCup; varying vec3 vWorld, vN;',
    fragment: `
      vec3 p = vCup.xyz;
      vec3 n = normalize(vN);
      vec3 view = normalize(cameraPosition-vWorld);
      vec3 toFire = vec3(-p.x,.57-p.y,-p.z);
      vec3 L = normalize(toFire);
      float heat = 1./(1.+dot(toFire,toFire)*2.8);
      float rim = pow(1.-abs(clamp(dot(n,view),-1.,1.)),3.);
      float hammer = aNoise3(vWorld*36.);
      float stain = aNoise3(vWorld*6. + hammer*.39);
      float angle = atan(p.z,p.x+.00001);
      float flutes = cos(angle*16.);
      float mark = p.y - (.19 + .039*flutes);
      float px = max(.001,fwidth(mark));
      float chase = (1.-smoothstep(.002,.006+px,abs(mark)))*min(1.,.014/px);
      vec3 copper = mix(vec3(.27,.081,.037),vec3(.60,.277,.084),step(.5,vCup.w));
      copper = mix(copper,vec3(.052,.15,.133),.75*smoothstep(.56,.82,stain));
      copper *= .79+.35*hammer+.14*flutes;
      copper *= 1.-.55*chase;
      float bead = length(vec2(.025*sin(angle*8.), p.y-.181));
      float relief = (1.-smoothstep(.008,.013+px,bead))*min(1.,.018/px);
      copper += vec3(.49,.23,.042)*relief;
      float highlight = pow(max(dot(reflect(-L,n),view),0.),16.);
      float shine = .44*rim+highlight+.3*smoothstep(.32,.343,p.y);
      vec3 amber = vec3(1.,.47,.117);
      vec3 col = lit(copper,.16*sunReach(),.6+.35*n.y);
      col += heat*amber*(copper*(.8+1.4*max(dot(n,L),0.)) + shine);
      col += vec3(.068,.17,.23)*rim*(1.-heat);
      // The recessed emblem sees the cool opening across the bridge.
      if (p.y < -.15) col += vec3(.20,.133,.065)*(.25+.75*max(n.y,0.)) + .051*rim;
      if (vCup.w > 1.5) {
        float ash = aNoise(p.xz*25.+hammer*.39);
        col = mix(vec3(.12,.032,.019),vec3(1.76,.37,.035),smoothstep(.38,.67,ash));
      }
      gl_FragColor = vec4(air(col,vWorld),1.);`,
  });
  const mesh = new THREE.Mesh(geometry,material);
  mesh.name = 'dawn-brazier-bands';
  return mesh;
}

// The socket runs along Z into the stone face. The bracket, foot and cup
// seat all use the same centre as the six passage-light uniforms.
export function dawnSconce(x:number, seat:number, front:number, material:THREE.Material, compact:boolean) {
  const pieces: THREE.BufferGeometry[] = [];
  function add(g:THREE.BufferGeometry, dx:number, y:number, dz:number) {
    markJoinery(g, x + front);
    g.translate(dx,y,dz);
    pieces.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }
  const sides = compact ? 10 : 18;
  const depth = front - seat + .17;
  add(new THREE.BoxGeometry(.135,.39,depth),0,2.73,.038-depth*.5);
  add(new THREE.CylinderGeometry(.16,.16,.072,8).rotateX(Math.PI*.5).scale(1,1.85,1),0,2.73,.041);
  for (const dy of [-.218,.218]) add(new THREE.OctahedronGeometry(.039),0,2.73+dy,.081);
  const stem = new THREE.CubicBezierCurve3(new THREE.Vector3(0,2.64,.05),new THREE.Vector3(0,2.57,.36),
    new THREE.Vector3(0,2.72,.345),new THREE.Vector3(0,2.88,.345));
  add(new THREE.TubeGeometry(stem,compact ? 7 : 12,.044,8,false),0,0,0);
  const contour = [[0,0],[.086,0],[.089,.049],[.065,.08],[.105,.16],[.173,.264],[.19,.299],
    [.19,.358],[.155,.358],[.131,.27],[0,.25]];
  add(new THREE.LatheGeometry(contour.map(([r,h])=>new THREE.Vector2(r,h)),sides),0,2.85,.345);
  for(const [r,h] of [[.091,2.893],[.189,3.15],[.19,3.204]]) {
    add(new THREE.TorusGeometry(r,.014,5,sides).rotateX(Math.PI*.5),0,h,.345);
  }
  const mesh = new THREE.Mesh(mergeGeometries(pieces),material);
  for (const piece of pieces) piece.dispose();
  mesh.position.set(x,0,front);
  mesh.name='dawn-sconce';
  return mesh;
}