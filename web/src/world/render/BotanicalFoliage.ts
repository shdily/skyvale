import * as THREE from 'three';
import { shadowed } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import { broadleafCrownSteps, spruceCrownSteps, finishFoliage } from './painterly/crowns';
import { Branches, barkMaterial, spruceAxis } from './painterly/branches';
import { buildFloweringBush, floweringBushMaterial } from './painterly/floweringBush';

const V = (x:number,y:number,z:number) => new THREE.Vector3(x,y,z);

function* treeGeometry(tree:Branches, cards:Generator<void,THREE.BufferGeometry>) {
  yield;
  const trunk = tree.build();
  let complete = false;
  try {
    yield;
    const foliage = yield* cards;
    complete = true;
    return { trunk, foliage };
  } finally {
    if (!complete) trunk.dispose();
  }
}

export function buildAlpineSpruceGeometry(compact = false, distant = false) {
  return finishFoliage(alpineSpruceSteps(compact,distant));
}

export function* alpineSpruceSteps(compact = false, distant = false) {
  const tree = new Branches(new THREE.Color('#995c3e'));
  tree.limb([-2.8, -.26, .58, 2.8, 5.6, 8.41, 11.76, 15.08].map(spruceAxis),
    .394, .028, compact ? 11 : 17, compact ? 9 : 12, .44);
  yield;
  tree.roots(spruceAxis(.76), .78, 5, compact);
  // The lower armature is visible below the first three evergreen fans.
  for (let i=0; i<7; i++) {
    yield;
    const y = 3 + 12*Math.floor(i/3)/13, root = spruceAxis(y);
    const a = i*2.39996;
    const fork = (r:number,h:number) => root.clone().add(V(r*Math.cos(a),h,r*Math.sin(a)));
    tree.limb([root, fork(.52,-.29), fork(1.34,-.84), fork(2.21,-.97)],
      .116, .033, compact ? 3 : 4, compact ? 5 : 6);
  }
  return yield* treeGeometry(tree,spruceCrownSteps(compact,distant));
}

export function buildBroadleafTreeGeometry(compact = false) {
  return finishFoliage(broadleafTreeSteps(compact));
}

export function* broadleafTreeSteps(compact = false) {
  const tree = new Branches(new THREE.Color('#ac6b42'));
  const top = V(0,6.7,0);
  const main = tree.limb([V(.03,-.73,-.12),V(-.096,.38,.03),V(.12,1.44,.139),
    V(.354,2.63,-.11),V(.148,3.74,-.22),V(-.217,4.8,.24),V(.142,5.94,.17),top],
    .679, .113, compact ? 12 : 18, compact ? 10 : 15, .34);
  yield;
  tree.roots(main.getPoint(.234),1.03,7,compact);
  const tips = [top];
  for (let i=0; i<5; i++) {
    yield;
    const a = i/5*Math.PI*2+.35;
    const span = 3.5 + (i%2)*.9;
    const out = V(-Math.cos(a),0,Math.sin(a)), side = V(out.z,0,-out.x);
    const tip = V(.18,3.8 + span*.70 + (i%2)*.45,0).addScaledVector(out,span*Math.sin(.76));
    const foot = main.getPoint(.42 + .043*i);
    const bend = foot.clone().lerp(tip,.36).addScaledVector(side,.27*Math.cos(a));
    bend.y -= .42;
    const knuckle = foot.clone().lerp(tip,.74).addScaledVector(side,-.26);
    knuckle.y -= .28;
    const branch = tree.limb([foot,bend,knuckle,tip],.328-.014*i,.066,
      compact ? 5 : 8,compact ? 7 : 9);
    for (const sign of [-1,1]) {
      const start = branch.getPoint(sign>0 ? .49 : .68);
      const end = tip.clone().addScaledVector(side,sign*1.07);
      end.y += sign>0 ? .33 : -.246;
      const fork = start.clone().lerp(end,.53).addScaledVector(out,.28);
      tree.limb([start,fork,end],.135,.032,compact ? 3 : 5,compact ? 5 : 7);
    }
    tips.push(tip);
  }
  return yield* treeGeometry(tree,broadleafCrownSteps(tips,compact));
}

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

export function buildUnderstoryBushGeometry(compact = false) {
  return buildFloweringBush(compact);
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
  if (opts.kind === 'fern') return floweringBushMaterial(opts.weatherReactive);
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
  mat.color.set('#538647');
  return mat;
}

export function createBarkMaterial(): THREE.MeshLambertMaterial {
  return barkMaterial();
}
