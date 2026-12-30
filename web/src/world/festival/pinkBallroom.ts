import * as THREE from 'three';
import { ballroomParts } from './pinkBallroomData';

const hallVaryings=/* glsl */ `
  varying vec4 vHall;
  varying vec4 vSpill;
`;

const hallLight=/* glsl */ `
  {
    vec3 p=position;
    #ifdef USE_INSTANCING
      p=(instanceMatrix*vec4(p,1.)).xyz;
    #endif
    vec3 n=normalize(transformedNormal);
    vec3 ray=normalize(mvPosition.xyz);
    float up=dot(n,viewMatrix[1].xyz);
    float incidence=dot(n,ray);
    float rim=clamp(1.-abs(incidence),0.,1.);
    float horizon=dot(ray,viewMatrix[1].xyz)-2.*incidence*up;
    // The ballroom stays in pearl daylight while the outdoor show changes.
    // The blue clerestory and pink rose are fixed to the architecture.
    float aisle=smoothstep(12.,21.,abs(p.x))*(1.-smoothstep(2.,8.,abs(p.y-10.)));
    vec2 delta=vec2(p.x,p.y-16.35);
    float rose=smoothstep(17.,29.,-p.z)*(1.-smoothstep(7.,104.,dot(delta,delta)));
    float vault=smoothstep(15.,26.,p.y);
    vec3 bounce=vec3(.036,.083,.142)*aisle+vec3(.167,.054,.081)*rose
      +vec3(.068,.084,.119)*vault+vec3(.083,.066,.104)*rim*rim;
    vSpill=vec4(bounce,horizon);
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      vec3 base=vColor.rgb;
      if(hallFinish<3.5 && abs(p.y)>.01) {
        float sun=clamp(.51-.48*dot(n,viewMatrix[0].xyz)+.35*up,0.,1.);
        float plinth=.64+.36*smoothstep(.16,2.85,p.y);
        // Cool recesses under the moulding, a warm bevel on the top edge.
        float shelf=1.-.31*max(0.,1.-abs(p.y-14.36)*.95);
        vec3 paint;
        if(hallFinish<.5) {
          paint=mix(base,vec3(.911,.333,.526),.219*base.r);
        } else if(hallFinish<1.5) {
          float pearl=smoothstep(.23,.83,base.g);
          paint=mix(base,mix(vec3(.992,.584,.678),vec3(1.,.923,.841),pearl),.54*base.r);
        } else if(hallFinish<2.5) {
          // Hold the cobalt lining in the spandrels behind the bright glazing.
          paint=mix(base,vec3(.911,.398,.559),.256*base.r)+vec3(.013,.026,.046);
        } else {
          paint=mix(base,vec3(.989,.627,.39),.384*base.r);
        }
        vColor.rgb=paint*mix(vec3(.565,.536,.751),vec3(1.09,1.018,.956),sun)*plinth*shelf;
      } else if(hallFinish>3.5) {
        float pink=smoothstep(.09,.729,base.r-.235*base.b);
        vec3 gem=mix(vec3(.217,.574,.929),vec3(.975,.436,.658),pink);
        vColor.rgb=mix(base,gem,hallFinish<5.5 ? .386 : .244);
      }
    #endif
  }
`;

const hallGlaze=/* glsl */ `
  {
    vec3 stone=diffuseColor.rgb;
    float kind=vHall.w;
    float reflection=vSpill.w;
    float sky=clamp(.49+.85*reflection,0.,1.);
    float flash=max(0.,1.-abs(reflection-.21)*6.);
    vec2 plane=vHall.y>24.8?vHall.xz:vHall.xy;
    vec2 px=fwidth(plane);
    float crisp=1.-smoothstep(.049,.27,max(px.x,px.y));
    totalEmissiveRadiance+=stone*vSpill.rgb;
    if(kind<.5) {
      // Velvet ribs soften with distance, without a noise texture.
      float fold=abs(fract(1.26*vHall.x+.046*vHall.y)-.5);
      diffuseColor.rgb*=.793+(.137-1.59*fold*fold)*crisp;
      totalEmissiveRadiance+=stone*.076;
    } else if(kind<1.5) {
      // The dance floor keeps its own inlay material.
      if(abs(vHall.y)>.01) {
        float ripple=abs(fract(dot(vHall.xyz,vec3(.432,.716,.287)))-.5);
        float vein=abs(fract(dot(vHall.xyz,vec3(1.21,.412,.786))+.32*ripple)-.5);
        diffuseColor.rgb*=vec3(.901,.836,.895)*(1.-.135*crisp*max(0.,1.-vein*14.));
        totalEmissiveRadiance+=stone*(.087+.058*sky);
      }
    } else if(kind<2.5) {
      diffuseColor.rgb*=.783;
      totalEmissiveRadiance+=stone*.109+vec3(.064,.039,.131)*(.24*sky+flash*flash);
    } else if(kind<3.5) {
      // A narrow reflection above the warm floor band and a cool crown.
      vec3 gold=mix(vec3(.189,.089,.051),vec3(.073,.078,.139),sky);
      diffuseColor.rgb*=vec3(.812,.733,.684);
      totalEmissiveRadiance+=stone.r*(gold+vec3(.543,.322,.166)*flash*flash);
    } else if(kind<5.5) {
      // Inset diamond cells sit inside the sculpted lead petals. The cap of
      // the dome is projected down its axis, the lancets on their own plane.
      vec2 uv=vec2(plane.x+plane.y*.52,plane.x-plane.y*.52)*1.17;
      vec2 tile=abs(fract(uv)-.5);
      float edge=max(tile.x,tile.y);
      float seed=fract(dot(floor(uv),vec2(.421,.635)));
      float lead=smoothstep(.451,.494,edge);
      float pane=.738+crisp*(.22+.245*(seed-.5)-.72*edge*edge-.452*lead);
      float sheen=max(0.,1.-abs(reflection+.164*crisp*(seed-.5)-.25)*7.8);
      vec3 air=mix(vec3(.112,.032,.027),vec3(.058,.129,.237),sky);
      diffuseColor.rgb*=pane*(kind<4.5 ? .493 : .341);
      totalEmissiveRadiance+=pane*(stone*(kind<4.5 ? .41 : .578)+air*(.253+sheen*sheen));
    } else {
      diffuseColor.rgb*=.512;
      totalEmissiveRadiance+=stone*(.269+.147*sky)+vec3(.224,.211,.286)*flash;
    }
  }
`;

// The volume, tracery and rose leading are part of the sculpture. A single
// opaque material is enough for the cut glass, silk, gilding and marble.
function courtPaint() {
  const paint=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  paint.name='Aster ballroom · enamel and gilt';
  paint.customProgramCacheKey=()=>'aster-ballroom-v3';
  paint.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float hallFinish;
        ${hallVaryings}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vHall=vec4(position,hallFinish);`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n'+hallLight);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\n'+hallVaryings)
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+hallGlaze);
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
  g.setAttribute('hallFinish',new THREE.BufferAttribute(new Uint8Array(buffer,byteOffset+count*12,count),1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer,byteOffset+indexOffset,(byteLength-indexOffset)/2),1));
  const box=new THREE.Box3(new THREE.Vector3().fromArray(bounds),new THREE.Vector3().fromArray(bounds,3));
  g.boundingBox=box;
  g.boundingSphere=new THREE.Sphere(box.getCenter(new THREE.Vector3()),bounds[6]);
  return g;
}

/** Hall coordinates are metres. The threshold is at +Z, the throne at -Z.
 * No lights or shadow passes. All resources are owned by the returned group. */
export function createPinkBallroom():THREE.Group {
  const group=new THREE.Group();
  group.name='aster-ballroom';
  const paint=courtPaint();
  const matrix=new THREE.Matrix4();
  const scale=new THREE.Vector3();
  for(const [name,n,data,poses,bounds] of ballroomParts) {
    const geo=geometryOf(n,data,bounds);
    const mesh=new THREE.InstancedMesh(geo,paint,poses.length);
    mesh.name='ballroom-'+name.toLowerCase().replaceAll(' ','-');
    for(let i=0;i<poses.length;i++) {
      const [x,y,z,yaw,sx,sy,sz]=poses[i];
      matrix.makeRotationY(yaw).scale(scale.set(sx,sy,sz)).setPosition(x,y,z);
      mesh.setMatrixAt(i,matrix);
    }
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate=false;
    group.add(mesh);
  }
  return group;
}
