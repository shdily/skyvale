import * as THREE from 'three';
import { painterlyAir } from './air';
import { WIND_FIELD } from './meadowPlacement';
import { shadowed } from './paint';
import { polarSurface } from './foliageForms';

const GOLDEN = 2.39996323;
const TAU = Math.PI * 2;
const V = (x:number,y:number,z:number) => new THREE.Vector3(x,y,z);
const shade = new THREE.Color('#196a6b'), jade = new THREE.Color('#55a64f'), lemon = new THREE.Color('#bfdd5b');
const petals = ['#fff2d6','#ffd759','#af94ef','#ffaba1'].map(hex=>new THREE.Color(hex));
const pollen = new THREE.Color('#ee8729');
const root = V(0,.48,0);

export function buildFloweringBush(compact:boolean) {
  const positions:number[] = [], normals:number[] = [], colors:number[] = [], flowers:number[] = [], idx:number[] = [];
  const color = new THREE.Color(), normal = V(0,0,0), position = V(0,0,0);
  const vertex = (p:THREE.Vector3,n:THREE.Vector3,c:THREE.Color,tone:number,flower=0) => {
    const i = positions.length/3;
    positions.push(p.x,p.y,p.z);
    normals.push(n.x,n.y,n.z);
    colors.push(c.r*tone,c.g*tone,c.b*tone);
    flowers.push(flower);
    return i;
  };
  function pigment(y:number,ny:number) {
    const t = THREE.MathUtils.clamp(.637*y + .193*ny,.01,1);
    return t<.5 ? color.copy(shade).lerp(jade,2*t) : color.copy(jade).lerp(lemon,2*t-1);
  }
  function bloom(p:THREE.Vector3,n:THREE.Vector3,u:THREE.Vector3,v:THREE.Vector3,k:number) {
    const r=.098+.028*Math.sin(k*3.1);
    const c=petals[k%4], centre=p.clone().addScaledVector(n,.019);
    const base=p.clone().addScaledVector(n,-.153);
    for (const axis of [u,v]) {
      const stem=vertex(base.clone().addScaledVector(axis,-.008),n,jade,.68);
      vertex(base.clone().addScaledVector(axis,.008),n,jade,.68);
      vertex(centre.clone().addScaledVector(axis,-.007),n,jade,.98);
      vertex(centre.clone().addScaledVector(axis,.007),n,jade,.98);
      idx.push(stem,stem+1,stem+2,stem+1,stem+3,stem+2);
    }
    const start=vertex(centre,n,pollen,1,1);
    for(let i=0;i<5;i++) {
      const angle = i*TAU/5+k;
      const at = (offset:number,reach:number,rise:number) =>
        p.clone().addScaledVector(u,Math.cos(angle+offset)*reach*r)
          .addScaledVector(v,Math.sin(angle+offset)*reach*r).addScaledVector(n,rise*r);
      const a=vertex(at(-.628,.32,.09),n,pollen,1.18,1);
      const b=vertex(at(-.41,.78,.19),n,c,.96,1);
      const d=vertex(at(.018,1,.42),n,c,1.16,1);
      const e=vertex(at(.41,.78,.22),n,c,1.04,1);
      const f=vertex(at(.628,.32,.09),n,pollen,1.18,1);
      idx.push(start,a,f,a,b,d,a,d,f,f,d,e);
    }
  }
  // A continuous low skirt conceals the stems. Surround it with rosettes
  // rather than a set of disconnected cards or a single spherical hedge.
  for(let i=0;i<6;i++) {
    const angle = i*GOLDEN;
    const centre = i===0 ? V(0,.644,0) : V(.69*Math.cos(angle),.411+.071*Math.sin(i*4),.69*Math.sin(angle));
    const size = i===0 ? V(.844,.63,.771) : V(.533,.424+.042*Math.cos(i),.489);
    const surface = (x:number,y:number,z:number,a:number) => {
      const r = 1 + (1-y*y)*(.087*Math.cos(3*a+angle)+.037*Math.sin(5*a+3*y));
      position.set(x*r,y,z*r).multiply(size).add(centre);
      normal.subVectors(position,root).multiplyScalar(.34).add(V(x,y,z)).normalize();
    };
    polarSurface(compact ? 8 : 11, compact ? 4 : 6,(x,y,z,a)=>{
      surface(x,y,z,a);
      vertex(position,normal,pigment(position.y,normal.y),.86);
    },idx,positions.length/3);
    const count = compact ? 10 : 20;
    for(let j=0;j<count;j++) {
      const a = angle + (i===0 ? j*GOLDEN : 1.73*Math.sin(j*GOLDEN));
      const y = .064 + .91*((j*.618034+i*.319)%1), f = Math.sqrt(1-y*y);
      surface(Math.cos(a)*f,y,Math.sin(a)*f,a);
      const along = V(-Math.sin(a),0,Math.cos(a));
      const side = normal.clone().cross(along).normalize();
      along.crossVectors(side,normal).normalize();
      const p = position.clone().addScaledVector(normal,-.049);
      const c = pigment(position.y+.09,normal.y);
      const dir = normal.clone().multiplyScalar(.107).addScaledVector(side,.119)
        .addScaledVector(along,.134*Math.cos(a*2.19));
      const mid = p.clone().addScaledVector(dir,.52).addScaledVector(normal,.05);
      const start = vertex(p,normal,c,.69);
      const left = vertex(mid.clone().addScaledVector(along,-.068),normal,c,.93);
      const tip = vertex(p.clone().add(dir),normal,c,1.08);
      const right = vertex(mid.clone().addScaledVector(along,.068),normal,c,1.02);
      const vein = vertex(mid.addScaledVector(normal,.026),normal,c,1.17);
      idx.push(vein,start,left,vein,left,tip,vein,tip,right,vein,right,start);
      if(j===3 || j===9 || (i===0 && j%6===2)){
        bloom(position.clone().addScaledVector(normal,.094),normal,along,side,i+3*j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('blossom',new THREE.Float32BufferAttribute(flowers,1));
  g.setIndex(idx);
  // The grove culler reads these bounds for every instance in each pass.
  // Motion is expressed in local metres before the instance scale.
  g.computeBoundingBox();
  g.boundingBox!.expandByScalar(.095);
  g.computeBoundingSphere();
  g.boundingSphere!.radius += .095;
  return g;
}

export function floweringBushMaterial(weather:boolean) {
  const shared = 'varying vec3 vBushWorld,vBushNormal,vBushColor; varying float vBloom;';
  const material = shadowed(painterlyAir(),{
    key:'botanical-leaf-fern-'+weather,
    side:THREE.DoubleSide,
    vertexPars:shared+WIND_FIELD+'attribute float blossom;',
    vertex:`#include <begin_vertex>
      mat4 shrub = modelMatrix;
      vBushColor = color.rgb;
      vBloom = blossom;
      #ifdef USE_INSTANCING
        shrub *= instanceMatrix;
      #endif
      #ifdef USE_INSTANCING_COLOR
        // Keep white, apricot and lilac petals independent of each site's green tint.
        vec3 baseHue = min(vec3(1.45),instanceColor*vec3(4.3,2.05,6.5));
        vBushColor *= mix(vec3(1.),baseHue,.39*(1.-blossom));
      #endif
      vBushNormal = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vBushWorld = (shrub*vec4(position,1.)).xyz;
      float flow = .031 + .013*sin(5.05*windPhase(windField(vBushWorld.xz)));
      vec2 motion = uWind.xy * (uWind.z*uHighland*flow*smoothstep(.14,1.42,position.y));
      transformed.xz += vec2(dot(normalize(shrub[0].xz),motion),dot(normalize(shrub[2].xz),motion));
      vBushWorld = (shrub*vec4(transformed,1.)).xyz;`,
    fragmentPars:shared,
    fragment:`
      vec3 n=normalize(vBushNormal);
      vec3 albedo=vBushColor;
      ${weather ? 'albedo=mix(albedo,vec3(.79,.91,.98),uFrost*smoothstep(.17,.83,n.y)*.87);':''}
      float sun=sunReach()*smoothstep(-.35,.77,dot(n,uSun));
      vec3 col=lit(albedo,sun,.69+.28*n.y);
      float back=max(dot(normalize(vBushWorld-cameraPosition),uSun),0.);
      col+=albedo*cloudSun()*vec3(1.,.8,.29)*back*back*back*(.38+.24*vBloom);
      col+=albedo*(lampsOnFace(vBushWorld,n)+stormLight(vBushWorld,n));
      gl_FragColor=vec4(air(col,vBushWorld),1.);`,
  });
  material.vertexColors=true;
  return material;
}
