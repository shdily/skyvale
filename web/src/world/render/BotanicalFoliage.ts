import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';


import { createPainterlySolid, paintSolid, shadowed } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import { broadleafCrown, spruceCrown } from './painterly/crowns';

export function buildAlpineSpruceGeometry(compact = false, distant = false): {
  trunk: THREE.BufferGeometry;
  foliage: THREE.BufferGeometry;
} {
  const isCompact = compact;
  const height = 15.2;
  const trunkParts: THREE.BufferGeometry[] = [];
  // Plunge root skirt 2.8m BELOW y=0 so ZERO tree trunk can EVER float on steep shorelines, AND taper organic gnarled trunk slimly to 0.012m tip (ZERO fat straight rectangular bars!)
  const trunkTotalH = height + 2.6;
  const mainTrunk = new THREE.CylinderGeometry(0.012, 0.42, trunkTotalH, isCompact ? 5 : 10, 8);
  mainTrunk.translate(0, trunkTotalH * 0.5 - 2.8, 0);
  const tp = mainTrunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const y = tp.getY(i);
    const z = tp.getZ(i);
    const t = THREE.MathUtils.clamp((y + 2.8) / trunkTotalH, 0, 1);
    const flare = t < 0.22 ? 1.0 + (0.22 - t) * 2.4 : 1.0;
    const gnarled = Math.sin(t * Math.PI * 2.4) * 0.22 + Math.cos(t * Math.PI * 5.0) * 0.07;
    const gnarlZ = Math.cos(t * Math.PI * 1.9) * 0.16;
    tp.setXYZ(i, x * flare + gnarled, y, z * flare + gnarlZ);
  }
  mainTrunk.computeVertexNormals();
  paintSolid(mainTrunk, '#6a4030', { bark: true, scale: 12, moss: 0.2, seed: 7.31 });
  trunkParts.push(mainTrunk);

  const trunk = mergeGeometries(trunkParts, false);
  for (const g of trunkParts) g.dispose();
  if (!trunk) throw new Error('Failed to build spruce trunk');
  return { trunk, foliage: spruceCrown(isCompact, distant) };
}

/**
 * Build a gnarled ancient Broadleaf Oak / Blossom Tree geometry pair
 * (forked curved trunk + airy multi-tiered billowing leafy sprays with interior crown AO — REF 05 / REF 20 / REF 21!).
 */
export function buildBroadleafTreeGeometry(compact = false): {
  trunk: THREE.BufferGeometry;
  foliage: THREE.BufferGeometry;
} {
  const isCompact = compact;
  const trunkParts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.32, 0.74, 5.2, isCompact ? 6 : 8, 3);
  main.translate(0, 2.4, 0);
  const mp = main.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < mp.count; i++) {
    const y = mp.getY(i);
    mp.setX(i, mp.getX(i) + Math.sin(y * 0.45) * 0.34);
  }
  main.computeVertexNormals();
  paintSolid(main, '#8f5a3c', { bark: true, scale: isCompact ? 5 : 13, moss: isCompact ? 0 : 0.35, seed: 7.31 });
  trunkParts.push(main);

  // 5 sweeping gnarled primary limbs with sub-forks so woody structure peeks organically through foliage (ZERO broccoli clay balls!)
  const limbTips: THREE.Vector3[] = [new THREE.Vector3(0, 6.7, 0)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.35;
    const len = 3.5 + (i % 2) * 0.9;
    const limb = new THREE.CylinderGeometry(0.13, 0.30, len, 5);
    limb.translate(0, len * 0.5, 0);
    limb.rotateZ(0.76);
    limb.rotateY(a);
    limb.translate(0.18, 3.8 + (i % 2) * 0.45, 0);
    paintSolid(limb, '#8f5a3c', { bark: true, scale: 16, seed: ((i + 2) * 7.31) % 50 });
    trunkParts.push(limb);
    limbTips.push(new THREE.Vector3(
      0.18 - Math.cos(a) * len * Math.sin(0.76),
      3.8 + len * 0.70 + (i % 2) * 0.45,
      Math.sin(a) * len * Math.sin(0.76),
    ));
  }

  const trunk = mergeGeometries(trunkParts, false);
  for (const g of trunkParts) g.dispose();
  if (!trunk) throw new Error('Failed to build broadleaf trunk');
  return { trunk, foliage: broadleafCrown(limbTips, isCompact) };
}

/**
 * Build a lush, dense multi-card forest understory shrub / fern / wildflower bush geometry
 * (1 single GPU-instanced draw call per sector — eliminates sparse bare forest floors!).
 */
/** A folded blade and its stalk share vertices across each face. Per-vertex values
 * distinguish the lit leaf fold, the deeper edge, and the pale midrib. */
class LeafSpray {
  private positions: number[] = [];
  private colors: number[] = [];
  private triangles: number[] = [];
  private vertex(p: THREE.Vector3, light: number) {
    this.positions.push(p.x,p.y,p.z);
    this.colors.push(light,light,light);
    return this.positions.length / 3 - 1;
  }
  blade(root: THREE.Vector3, tip: THREE.Vector3, wing: THREE.Vector3, ridged: boolean, light: number) {
    const axis = tip.clone().sub(root);
    const middle = root.clone().addScaledVector(axis,0.49);
    const ridge = middle.clone().add(new THREE.Vector3(0,0.018,0.022));
    const mid = this.vertex(ridge,light*1.24);
    const outline: number[] = [];
    const shape = ridged
      ? [[0,0],[-0.28,0.16],[-0.86,0.13],[-0.67,0.34],[-1,0.51],[-0.43,0.57],[0,1],[0.43,0.57],[1,0.51],[0.67,0.34],[0.86,0.13],[0.28,0.16]]
      : [[0,0],[-0.75,0.28],[-1,0.46],[0,1],[0.89,0.54],[0.72,0.25]];
    for (const [w,t] of shape) {
      const v = root.clone().addScaledVector(axis,t).addScaledVector(wing,w);
      outline.push(this.vertex(v,light*(w<0?0.77:0.96)));
    }
    for (let i=0;i<outline.length;i++) this.triangles.push(mid,outline[i],outline[(i+1)%outline.length]);
  }
  stalk(a: THREE.Vector3,b: THREE.Vector3,side: THREE.Vector3,width: number) {
    const across = side.clone().multiplyScalar(width);
    const i=this.vertex(a.clone().sub(across),0.58), j=this.vertex(a.clone().add(across),0.68);
    const k=this.vertex(b.clone().add(across),0.73), l=this.vertex(b.clone().sub(across),0.62);
    this.triangles.push(i,j,k,i,k,l);
  }
  build() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    g.setIndex(this.triangles);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function buildUnderstoryBushGeometry(compact = false): THREE.BufferGeometry {
  const spray = new LeafSpray();
  const count = compact ? 3 : 6;
  for (let j=0;j<count;j++) {
    const yaw=j*2*Math.PI/count+0.35;
    const forward=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
    const across=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const point=(t:number)=>forward.clone().multiplyScalar(0.08+t*1.10)
      .setY(0.04+t*(1.72+0.20*(j%2))-0.62*t*t);
    let base=point(0);
    for (let row=1;row<=10;row++) {
      const t=row/10, end=point(t);
      spray.stalk(base,end,across,0.012*(1-0.72*t));
      for (const side of [-1,1]) {
        const root=point(t-0.07+(side+1)*0.012);
        const reach=0.05+0.38*Math.sin(Math.PI*t**0.78);
        const tip=root.clone().addScaledVector(across,side*reach).addScaledVector(forward,0.09+0.12*t);
        tip.y+=0.13*(1-t)-0.07*t+0.035*Math.sin(j*4+row*1.64);
        // Pitch each leaflet along its rachis so a side view still reads the fold.
        const wing=forward.clone().multiplyScalar(0.032+0.07*reach);
        wing.y=wing.length()*(1.24-0.92*t);
        spray.blade(root,tip,wing,false,0.62+0.38*t);
      }
      base=end;
    }
  }
  return spray.build();
}

export function buildIvySprayGeometry(compact: boolean): THREE.BufferGeometry {
  const spray=new LeafSpray();
  const across=new THREE.Vector3(1,0,0);
  for (let stem=0;stem<3;stem++) {
    const point=(t:number)=>new THREE.Vector3((stem-1)*(0.14+0.38*t)+0.07*Math.sin(t*6.1+stem),
      0.88-t*(1.65-0.15*Math.abs(stem-1)),0.06*Math.cos(t*5+stem));
    let a=point(0);
    const leaves = compact ? 5 : 7;
    for (let row=1;row<=leaves;row++) {
      const t=row/leaves, b=point(t), side=(row+stem)%2===0?1:-1;
      const stalk=b.clone().add(new THREE.Vector3(side*(0.09-0.035*t),-0.04,0.04));
      const length=(0.22-0.09*t)*(0.93+0.15*Math.cos(row+stem));
      const tip=stalk.clone().add(new THREE.Vector3(side*length,-length*0.74,0.04));
      spray.stalk(a,b,across,0.015*(1-0.63*t));
      spray.stalk(b,stalk,new THREE.Vector3(0,1,0),0.009);
      spray.blade(stalk,tip,new THREE.Vector3(0.64*side*length,0.94*length,0.02),true,0.72+0.20*Math.sin(row*2.1+stem));
      a=b;
    }
  }
  return spray.build();
}

export function createBotanicalFoliageMaterial(opts: { kind: 'fern' | 'ivy'; weatherReactive: boolean }) {
  const varyings='varying vec3 vLeafWorld, vLeafNormal;';
  const mat=shadowed(painterlyAir(),{
    key:'botanical-leaf-'+opts.kind+'-'+opts.weatherReactive, side:THREE.DoubleSide, vertexPars:varyings,
    vertex:`#include <begin_vertex>
      vec4 p=vec4(transformed,1.0);
      #ifdef USE_INSTANCING
        p=instanceMatrix*p;
      #endif
      vLeafWorld=(modelMatrix*p).xyz;
      vLeafNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars:varyings,
    fragment:`
      vec3 n=normalize(vLeafNormal);
      if(n.y<0.0)n=-n;
      vec3 pigment=diffuseColor.rgb;
      ${opts.weatherReactive?'pigment=mix(pigment,vec3(0.74,0.86,0.95),uFrost*0.85);':''}
      float sun=smoothstep(-0.45,0.7,dot(n,uSun))*mix(0.5,1.0,sunReach());
      vec3 col=lit(pigment,sun,0.3+0.7*(n.y*0.5+0.5))+pigment*lamps(vLeafWorld);
      float back=max(dot(normalize(vLeafWorld-cameraPosition),uSun),0.0);
      col+=pigment*uSunCol*vec3(1.,0.92,0.3)*back*back*back*0.9;
      gl_FragColor=vec4(air(col,vLeafWorld),1.0);`,
  });
  mat.vertexColors=true;
  mat.color.set(opts.kind==='ivy'?'#538647':'#ffffff');
  return mat;
}

export function createBarkMaterial(): THREE.MeshLambertMaterial {
  return createPainterlySolid(painterlyAir());
}
