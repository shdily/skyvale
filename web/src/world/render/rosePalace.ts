import * as THREE from 'three';
import { palaceParts } from './rosePalaceData';

const daylightByPalace=new WeakMap<THREE.Group,{value:number}>();

/** 1 for the daytime garden, 0 for the evening show. Can be set before warmup. */
export function setPalaceDaylight(palace:THREE.Group,amount:number):void {
  const daylight=daylightByPalace.get(palace);
  if(daylight && Number.isFinite(amount))daylight.value=THREE.MathUtils.clamp(amount,0,1);
}

// Local metre heights of projecting cornices, and the centre/half-size of the
// lit bays. Shared by linked copies, including non-uniformly scaled towers.
// Negative x means a radial bay measured from the centre of each tower facet.
const bays: Record<string, number[]> = {
  'Watchtower':               [7.9,17.4,26.1,   -1,13.5,.87,2.7],
  'Porcelain pinnacle':       [11.6,17.7,-9,    -1,15.4,.55,2.0],
  'Heart of the dawn':        [29.2,36.3,65.2,  -1,58.7,.95,4.4],
  'Orangery':                 [8.14,-9,-9,        0,4.74,2.13,3.0],
  'East and west apartments': [8.14,16.15,-9,  1.56,12.6,1.12,2.7],
  'Mansard gable':            [10,20,-9,          0,16.1,1.85,3.7],
  'Hall of the year':         [13.3,21.3,-9,   9.28,7.11,1.66,5.0],
  'Sunrise gate':             [8.26,18.27,-9,  4.23,20.0,.73,1.7],
};

// Each Blender material becomes one byte of finish and a linear vertex colour.
// Keep the renderer's Lambert hooks for the world sun, night sky and lamps.
const stoneVaryings = /* glsl */ `
  uniform float uRoseDaylight;
  varying vec4 vRoseStone;
  varying vec4 vRoseFace;
  varying vec4 vRoseEaves;
  varying vec4 vRoseLamp;
`;

// Interpolate the broad reflection and the face tint from the vertex stage.
// Both are anchored to the world axes, so they do not roll with the camera.
const roseLight = /* glsl */ `
  {
    vec3 n=normalize(transformedNormal);
    vec3 incident=normalize(mvPosition.xyz);
    float incidence=dot(n,incident);
    float up=dot(n,viewMatrix[1].xyz);
    float horizon=dot(incident,viewMatrix[1].xyz)-2.*incidence*up;
    float rim=clamp(1.+incidence,0.,1.);
    vRoseFace=vec4(normal,rim*rim);
    vRoseEaves=vec4(roseEaves,horizon);
    vRoseLamp=roseLamp;
    if (roseLamp.x<0.) {
      if (roseLamp.y<14. && position.y>19.) vRoseLamp.yzw=vec3(23.55,1.11,2.21);
      if (roseLamp.y>50. && position.y<43.) vRoseLamp.yzw=vec3(34.1,1.2,1.81);
    }
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      vec3 base=vColor.rgb;
      if(roseFinish<3.5) {
        float lit=clamp(.57-.5*dot(n,viewMatrix[0].xyz)+.28*up,0.,1.);
        float sky=clamp(.4+.42*up+position.y*.007,0.,1.);
        vec3 moon=mix(vec3(.43,.49,.79),vec3(1.16,1.,.956),lit)*(.81+.34*sky);
        vec3 sun=mix(vec3(.68,.693,.894),vec3(1.092,1.07,.963),lit)*(.89+.21*sky);
        // Keep the darker carved recesses. Only the exposed alabaster,
        // cherry-blossom brick and curved roof glaze take the pearl tint.
        vec3 lacquer;
        if(roseFinish<.5) {
          lacquer=mix(base,vec3(.984,.475,.63),.175*base.r);
        } else if(roseFinish<1.5) {
          float ivory=smoothstep(.39,.84,base.g);
          vec3 shell=mix(vec3(.992,.589,.693),vec3(1.,.892,.817),ivory);
          lacquer=mix(base,shell,.579*base.r);
        } else if(roseFinish<2.5) {
          float wash=roseLamp.x>8. && position.y<13. ? .17 : .56;
          lacquer=mix(base,vec3(.997,.514,.635),wash*min(1.,1.47*base.r));
        } else {
          lacquer=mix(base,vec3(1.,.716,.358),.36*base.r);
        }
        vColor.rgb=mix(base*moon,lacquer*sun,uRoseDaylight);
      } else if(roseFinish<5.5) {
        vec3 pane=roseFinish<4.5 ? mix(base,vec3(.48,.647,.918),.21)
          : vec3(.151,.36,.522)+base*.386;
        vColor.rgb=mix(base,pane,uRoseDaylight);
      }
    #endif
  }
`;
const finishes = /* glsl */ `
  ${stoneVaryings}
  float roseSeam(float p, float width, float aa) {
    return 1.0-smoothstep(width, width+aa, abs(fract(p+.5)-.5));
  }
  float roseFleck(vec2 p) {
    vec3 v=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
    v+=dot(v,v.yzx+19.19);
    return fract((v.x+v.y)*v.z);
  }
`;

const glaze = /* glsl */ `
  {
    vec3 q=vRoseStone.xyz;
    float kind=vRoseStone.w;
    float day=uRoseDaylight;
    vec2 surface=vec2(abs(vRoseFace.x)>abs(vRoseFace.z)?q.z:q.x,q.y);
    float footprint=max(.001,max(fwidth(surface.x),fwidth(surface.y)));
    float crisp=1.-smoothstep(.058,.31,footprint);
    vec3 pigment=diffuseColor.rgb;
    float rim=vRoseFace.w;
    float horizon=vRoseEaves.w;
    float sky=clamp(.49+.86*horizon,0.,1.);
    if (kind<1.5) {
      // Asymmetric falloff below the projecting mouldings. Use the actual
      // window dimensions to keep the warm pools of light on the piers.
      float spill=0.;
      float recess=0.;
      if (vRoseLamp.w>0.) {
        vec3 gap=vRoseEaves.xyz-q.y;
        vec3 shade=max(vec3(0.),1.-max(-gap*3.8,gap*.68));
        recess=max(shade.x,max(shade.y,shade.z));
        vec4 light=vRoseLamp;
        float dx=light.x<0.?dot(q.xz,vec2(vRoseFace.z,-vRoseFace.x)):abs(q.x)-light.x;
        vec2 rel=abs(vec2(dx,q.y-light.y));
        rel.x+=max(0.,rel.y-.45*light.w)*.4;
        vec2 d=max(rel-.76*light.zw,vec2(0.));
        spill=1.-smoothstep(0.,3.5,dot(d,d));
        spill*=spill*(1.-.63*recess);
        diffuseColor.rgb*=mix(vec3(.28,.25,.47),vec3(1.),smoothstep(.18,2.12,q.y));
      }
      float reveal=clamp(.83+.33*vRoseFace.y-.51*recess,.21,1.);
      diffuseColor.rgb*=(mix(vec3(.36,.31,.58),vec3(.81,.69,.83),reveal)
        +day*vec3(.091,.171,.082))*reveal;
      totalEmissiveRadiance+=mix(vec3(.236,.069,.024),vec3(.044,.032,.036),day)
        *spill*(.42+.58*pigment.r);
      if(kind>.5) {
        vec2 p=surface*vec2(.671,1.587);
        p.x+=fract(floor(p.y)*.5);
        vec2 bed=fract(p);
        float edge=max(roseSeam(p.x,.012,footprint*.43),roseSeam(p.y,.024,footprint*.86));
        // A chipped upper edge and warm bevel face opposite the blue mortar.
        float lip=max(0.,1.-abs(bed.y-.077)*14.);
        float grain=roseFleck(floor(p));
        float pore=fract(dot(bed,vec2(15.8,21.4))+grain*3.);
        vec3 grainTint=mix(vec3(.83,.71,.89),vec3(1.12,1.09,1.04),grain);
        float relief=.899+.14*bed.y-.46*edge+.199*lip+.071*(pore-.5)*max(0.,1.-footprint*41.);
        diffuseColor.rgb*=mix(vec3(1.),grainTint*relief,crisp);
        totalEmissiveRadiance+=vec3(.034,.005,.018)*pigment.r*reveal;
      }
    } else if(kind<2.5 && vRoseLamp.x>8. && q.y<13.) {
      float plank=surface.x/.91;
      float grain=roseFleck(vec2(floor(plank*13.),floor(q.y*.24)));
      float joint=roseSeam(plank,.022,footprint);
      diffuseColor.rgb*=vec3(.62,.42,.44)*(1.+crisp*((grain-.5)*.123-.56*joint));
      totalEmissiveRadiance+=vec3(.033,.003,.007);
    } else if(kind<2.5) {
      // The lower lip catches warm light. The curved tile face reflects the
      // blue vault. Both diminish as the tile shrinks on screen.
      vec2 p=surface*vec2(1.63,2.03);
      p.x+=fract(floor(p.y)*.5);
      float arc=fract(p.x)-.5;
      float row=fract(p.y-.083-arc*arc);
      float lip=roseSeam(row,.036,footprint*.79);
      float joint=roseSeam(p.x,.023,footprint)*smoothstep(.14,.47,row);
      float shade=roseFleck(floor(p));
      float scallop=1.+crisp*(.35*(shade-.5)-.51*lip-.29*joint+.31*row-.79*arc*arc);
      diffuseColor.rgb*=mix(vec3(.57,.349,.657),vec3(.821,.753,.791),day)*scallop;
      float glint=max(0.,1.-abs(horizon-.41+arc*crisp*.24)*4.7);
      vec3 skyTone=mix(vec3(.12,.026,.036),vec3(.034,.073,.213),sky);
      skyTone=mix(skyTone,vec3(.126,.126,.155)+sky*vec3(.042,.095,.126),day);
      totalEmissiveRadiance+=pigment*vec3(.052,.019,.059)*scallop
        +skyTone*(.126+.59*rim+.77*glint*glint)
        +vec3(.142,.049,.036)*crisp*max(0.,1.-abs(row-.124)*9.);
    } else if(kind<3.5) {
      float flash=max(0.,1.-abs(horizon-.22)*5.9);
      vec3 band=mix(vec3(.32,.106,.036),vec3(.069,.058,.139),sky);
      diffuseColor.rgb*=mix(vec3(.69,.46,.62),vec3(.866,.774,.627),day)*(.64+.43*flash);
      totalEmissiveRadiance+=pigment.r*(band*(1.-.65*day)
        +vec3(.71,.425,.166)*flash*flash*(1.-.31*day)+vec3(.143,.119,.203)*rim);
    } else if(kind<5.5) {
      // Both candle and jewel panes receive thin leading. A view-dependent
      // streak moves over individual cells without a transparency pass.
      vec2 p=vec2(surface.x+surface.y*.53,surface.x-surface.y*.53);
      vec2 cell=abs(fract(p)-.5);
      float edge=max(cell.x,cell.y);
      float lead=smoothstep(.444-footprint*.44,.494,edge);
      float fleck=fract(dot(floor(p),vec2(.372,.617)));
      float enamel=.81+crisp*(.23+.19*(fleck-.5)-.64*edge*edge-.53*lead);
      float streak=max(0.,1.-abs(horizon+.18*crisp*(fleck-.5)-.29)*7.);
      vec3 glass=kind<4.5?pigment*.765:mix(
        vec3(1.,.173+.357*pigment.g,.039+.111*pigment.g),
        vec3(.417,.72,1.),smoothstep(.61,.93,pigment.b));
      vec3 reflection=mix(vec3(.064,.018,.02),vec3(.043,.135,.249),sky);
      // At noon the sky and mullions are reflected; at night the candlelit
      // interior shines through. Keep the same leading during a transition.
      diffuseColor.rgb*=mix(kind<4.5 ? .23 : .095,.57*enamel,day);
      vec3 pane=mix(glass,pigment*.217,day);
      totalEmissiveRadiance+=enamel*(pane+reflection*(.19+.26*day+rim+.85*streak*streak));
    } else {
      diffuseColor.rgb*=.26+.31*day;
      totalEmissiveRadiance+=pigment*(.6+.22*sky)*(1.-.71*day)+vec3(.177,.27,.38)*rim;
    }
  }
`;

function palaceFinish(daylight:{value:number}) {
  const material = new THREE.MeshLambertMaterial({vertexColors:true});
  material.name = 'Rose palace · porcelain, fired glass and gold';
  material.customProgramCacheKey = () => 'rose-palace-v4';
  material.onBeforeCompile = shader => {
    shader.uniforms??={};
    shader.uniforms.uRoseDaylight=daylight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float roseFinish;
        attribute vec3 roseEaves;
        attribute vec4 roseLamp;
        ${stoneVaryings}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRoseStone=vec4(position,roseFinish);`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n'+roseLight);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n'+finishes)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n'+glaze);
  };
  return material;
}

function decode(encoded: string) {
  const api=Uint8Array as typeof Uint8Array & { fromBase64?: (s:string)=>Uint8Array };
  if (api.fromBase64) return api.fromBase64(encoded);
  const source=atob(encoded);
  const bytes=new Uint8Array(source.length);
  for (let i=0;i<source.length;i++) bytes[i]=source.charCodeAt(i);
  return bytes;
}

function unpack(encoded: string, count: number, bounds: number[]) {
  const bytes=decode(encoded);
  const {buffer,byteOffset}=bytes;
  const points=new Float32Array(new Int16Array(buffer,byteOffset,count*3));
  for (let i=0;i<points.length;i++) points[i]/=256;
  const normals=new Int8Array(buffer,byteOffset+count*6,count*3);
  const colours=new Uint8Array(buffer,byteOffset+count*9,count*3);
  const finishes=new Uint8Array(buffer,byteOffset+count*12,count);
  const start=count*13+(count&1);
  const indices=new Uint16Array(buffer,byteOffset+start,(bytes.byteLength-start)/2);
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.BufferAttribute(points,3));
  geom.setAttribute('normal',new THREE.BufferAttribute(normals,3,true));
  geom.setAttribute('color',new THREE.BufferAttribute(colours,3,true));
  geom.setAttribute('roseFinish',new THREE.BufferAttribute(finishes,1));
  geom.setIndex(new THREE.BufferAttribute(indices,1));
  const box=new THREE.Box3(new THREE.Vector3().fromArray(bounds),new THREE.Vector3().fromArray(bounds,3));
  geom.boundingBox=box;
  geom.boundingSphere=new THREE.Sphere(box.getCenter(new THREE.Vector3()),bounds[6]);
  return geom;
}

/** Local metres. The player approaches through the vaulted south gate at (0,52). */
export function createRosePalace(): THREE.Group {
  const palace = new THREE.Group();
  palace.name = 'rose-palace';
  const daylight={value:1};
  daylightByPalace.set(palace,daylight);
  const paint = palaceFinish(daylight);
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  for (const [name,count,encoded,placements,bounds] of palaceParts) {
    const geo=unpack(encoded,count,bounds);
    // One seven-float record per linked part, not per vertex or placement.
    const bay=bays[name] ?? [-9,-9,-9,0,0,0,0];
    geo.setAttribute('roseEaves',new THREE.InstancedBufferAttribute(new Float32Array(bay.slice(0,3)),3,false,placements.length));
    geo.setAttribute('roseLamp',new THREE.InstancedBufferAttribute(new Float32Array(bay.slice(3)),4,false,placements.length));
    const part=new THREE.InstancedMesh(geo,paint,placements.length);
    part.name='rose-'+name.toLowerCase().replaceAll(' ','-');
    for (let i=0;i<placements.length;i++) {
      const [x,y,z,angle,sx,sy,sz]=placements[i];
      matrix.makeRotationY(angle).scale(scale.set(sx,sy,sz)).setPosition(x,y,z);
      part.setMatrixAt(i,matrix);
    }
    part.castShadow=part.receiveShadow=true;
    part.computeBoundingBox();
    part.computeBoundingSphere();
    part.matrixAutoUpdate=false;
    palace.add(part);
  }
  return palace;
}
