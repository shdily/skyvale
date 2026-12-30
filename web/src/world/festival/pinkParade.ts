import * as THREE from 'three';
import { paradeParts } from './pinkParadeData';

// The colours and finishes come from the linked Blender library. Keep the same
// Lambert lighting hooks as the palace, without separate glass or decal passes.
function processionPaint() {
  const paint=new THREE.MeshLambertMaterial({vertexColors:true});
  paint.name='Swan procession · cloisonné, silk and gilt';
  paint.customProgramCacheKey=()=>'swan-procession-v1';
  paint.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float paradeFinish;
        varying vec4 vParade;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vParade=vec4(position,paradeFinish);`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec4 vParade;')
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        {
          vec3 film=diffuseColor.rgb;
          vec3 eye=normalize(vViewPosition);
          float rim=1.-clamp(dot(normal,eye),0.,1.);
          float kind=vParade.w;
          float line=abs(dot(reflect(-eye,normal),viewMatrix[1].xyz)-.28);
          float glint=1.-smoothstep(.015,.23,line);
          if(kind<1.5) {
            diffuseColor.rgb*=.89;
            totalEmissiveRadiance+=film*.047+vec3(.053,.028,.071)*rim*rim;
          }else if(kind<2.5) {
            diffuseColor.rgb*=.86;
            totalEmissiveRadiance+=vec3(.11,.052,.135)*(glint+.6*rim*rim)+film*.041;
          }else if(kind<3.5) {
            diffuseColor.rgb*=vec3(.71,.63,.58);
            totalEmissiveRadiance+=vec3(1.,.49,.158)*film.r*(.22+.49*glint+.11*rim);
          }else if(kind<4.5) {
            diffuseColor.rgb*=.42;
            totalEmissiveRadiance+=film*(.56+.21*glint)+vec3(.078,.172,.217)*rim*rim;
          }else if(kind<5.5) {
            // Faint ribs in the silk follow each lantern as it swings.
            float paper=1.-.11*smoothstep(.69,.97,cos(vParade.y*69.));
            diffuseColor.rgb*=.08;
            totalEmissiveRadiance+=film*vec3(1.,.78,.55)*paper;
          }else {
            diffuseColor.rgb*=.33;
            totalEmissiveRadiance+=film*(.68+.25*glint)+vec3(.18,.24,.32)*rim*rim;
          }
        }`);
  };
  return paint;
}

function bytesOf(encoded:string) {
  const api=Uint8Array as typeof Uint8Array & {fromBase64?:(text:string)=>Uint8Array};
  if(api.fromBase64)return api.fromBase64(encoded);
  const text=atob(encoded);
  const bytes=new Uint8Array(text.length);
  for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i);
  return bytes;
}

// Each coordinate is stored in 1/256 metres. The other streams are uploaded
// from their original buffer and retain Blender's split normals at gold inlays.
function geometryOf(count:number,encoded:string,bounds:number[]) {
  const {buffer,byteOffset,byteLength}=bytesOf(encoded);
  const vertices=new Float32Array(new Int16Array(buffer,byteOffset,count*3));
  for(let i=0;i<vertices.length;i++)vertices[i]/=256;
  const g=new THREE.BufferGeometry();
  const indexOffset=count*13+(count&1);
  g.setAttribute('position',new THREE.BufferAttribute(vertices,3));
  g.setAttribute('normal',new THREE.BufferAttribute(new Int8Array(buffer,byteOffset+count*6,count*3),3,true));
  g.setAttribute('color',new THREE.BufferAttribute(new Uint8Array(buffer,byteOffset+count*9,count*3),3,true));
  g.setAttribute('paradeFinish',new THREE.BufferAttribute(new Uint8Array(buffer,byteOffset+count*12,count),1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer,byteOffset+indexOffset,(byteLength-indexOffset)/2),1));
  const box=new THREE.Box3(new THREE.Vector3().fromArray(bounds),new THREE.Vector3().fromArray(bounds,3));
  g.boundingBox=box;
  g.boundingSphere=new THREE.Sphere(box.getCenter(new THREE.Vector3()),bounds[6]);
  return g;
}

type Motion='coach'|'wheel'|'pendant'|'still';
interface Piece {
  mesh:THREE.InstancedMesh;
  poses:number[][];
  motion:Motion;
}
const motionByPart:Record<string,Motion>={
  'Festival coach':'coach','Swan prow':'coach','Silk crown':'coach','Rose spray':'coach',
  'Dawn wheel':'wheel','Lotus lantern':'pendant',
};
const STROKE=6.4,TYRE=.75;

/** Two opposite processions in the outer garden. The sculpted swans on both
 * ends let each coach reverse at the gate without turning across the path. */
export class PinkParade {
  readonly group=new THREE.Group();
  private readonly paint=processionPaint();
  private readonly pieces:Piece[]=[];
  private readonly matrix=new THREE.Matrix4();
  private readonly spin=new THREE.Matrix4();
  private readonly scale=new THREE.Vector3();
  private age=0;

  constructor() {
    this.group.name='swan-procession';
    for(const [name,n,data,poses,bounds] of paradeParts) {
      const mesh=new THREE.InstancedMesh(geometryOf(n,data,bounds),this.paint,poses.length);
      mesh.name='procession-'+name.toLowerCase().replaceAll(' ','-');
      mesh.receiveShadow=true;
      mesh.castShadow=name!=='Rose spray'&&name!=='Lotus lantern';
      const motion=motionByPart[name]??'still';
      const piece={mesh,poses,motion};
      if(motion!=='still')mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.position(piece,0,0);
      // Conservative swept bounds avoid recalculating boxes for every wheel.
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      if(motion!=='still') {
        const pendant=motion==='pendant';
        const z=pendant?.18:STROKE+.025;
        mesh.boundingBox!.expandByVector(new THREE.Vector3(.18,.064,z));
        mesh.boundingSphere!.radius+=z;
      }
      mesh.matrixAutoUpdate=false;
      this.group.add(mesh);
      this.pieces.push(piece);
    }
    this.update(0,false);
  }

  private position({mesh,poses,motion}:Piece,travel:number,lift:number) {
    const matrix=this.matrix;
    for(let i=0;i<poses.length;i++) {
      const [x,y,z,yaw,sx,sy,sz]=poses[i];
      const offset=x>0?travel:-travel;
      matrix.makeRotationY(yaw);
      let dz=0,dy=0;
      if(motion==='coach') {
        dz=offset;
        dy=lift;
      }else if(motion==='wheel') {
        // Integrate distance, not time. The axle is local Z and its sign
        // changes between left and right wheels.
        dz=offset;
        matrix.multiply(this.spin.makeRotationZ(Math.sign(yaw)*dz/TYRE));
      }else if(motion==='pendant') {
        const angle=.075*Math.sin(this.age*2.3+i*.84);
        matrix.multiply(this.spin.makeRotationZ(angle));
      }
      matrix.scale(this.scale.set(sx,sy,sz)).setPosition(x,y+dy,z+dz);
      mesh.setMatrixAt(i,matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  }

  update(dt:number,reduced:boolean) {
    if(reduced||this.pieces.length===0||!Number.isFinite(dt)||dt<0)return;
    this.age=(this.age+dt)%(20*Math.PI);
    const phase=this.age*.3+.54;
    const travel=STROKE*Math.sin(phase);
    const lift=.021*Math.sin(this.age*2.7)*Math.cos(phase);
    for(const piece of this.pieces) {
      if(piece.motion!=='still')this.position(piece,travel,lift);
    }
  }

  dispose() {
    if(!this.pieces.length)return;
    this.group.removeFromParent();
    this.group.clear();
    for(const {mesh} of this.pieces) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    this.pieces.length=0;
    this.paint.dispose();
  }
}
