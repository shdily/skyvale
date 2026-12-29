import * as THREE from 'three';
import { painterlyAir } from './air';
import { paintVariants, shadowed } from './paint';

type Finish='stone'|'bronze'|'crystal';

// A uniform choice per batch keeps a single program for all three finishes.
// The court's curb, rim and other scenery retain their own materials.
const finishes=paintVariants<Finish>({
  stone: `
    float grit=aNoise(vMarkerWorld.xz*3.15+vec2(local.y*.64,local.y*1.21));
    float dampLine=local.y-(.51+.26*grit);
    float damp=1.-smoothstep(-.17-px,.19+px,dampLine);
    float salt=chisel(dampLine-.12,.036,px);
    vec3 pigment=diffuseColor.rgb*(.92+.13*grit);
    pigment*=mix(vec3(1.),vec3(.55,.68,.68),damp);
    pigment+=vec3(.112,.097,.073)*salt*(.5+.6*grit);

    // Six staggered stone courses. Keep the water stain continuous across
    // the eight cut channels, even at the wrap of the angular coordinate.
    float course=(local.y-1.18)/.725;
    float row=floor(course);
    float arc=vMarkerUV.x*8.+.5*mod(row,2.);
    float joint=min(abs(fract(course+.5)-.5)*.725,
      abs(fract(arc+.5)-.5)*length(local.xz)*.785398);
    float drum=smoothstep(1.18,1.38,local.y)*(1.-smoothstep(5.34,5.53,local.y));
    float block=aHash(vec2(mod(floor(arc),8.),row));
    pigment*=1.+drum*(.13*(block-.5)-.48*chisel(joint,.019,px)+.13*chisel(joint-.055,.024,px));

    // Echo the floor compass in a recessed bronze lozenge above the lancet.
    float faceX=abs(fract(vMarkerUV.x*8.)-.5)*.54;
    float crest=faceX+abs(local.y-5.083)*.66;
    float groove=chisel(crest-.135,.031,px);
    pigment*=1.-.54*groove;
    pigment=mix(pigment,vec3(.75,.46,.174),chisel(crest-.136,.012,px)*.88);
    float ledge=max(chisel(local.y-.59,.046,px),chisel(local.y-5.72,.048,px));
    pigment*=1.-.22*ledge;
    color=pigment*lighting;
  `,
  bronze: `
    float patina=smoothstep(.42,.83,aNoise(vMarkerWorld.xz*4.4+local.y*1.41));
    float rim=min(vMarkerUV.y,1.-vMarkerUV.y);
    float edge=1.-smoothstep(.025,.10+fwidth(rim),rim);
    vec3 alloy=mix(diffuseColor.rgb,vec3(.086,.26,.226),.52*patina);
    float gloss=smoothstep(.83,.993,dot(reflect(-eye,n),uSun));
    color=alloy*lighting*(.83+.26*edge)+vec3(.34,.245,.115)*gloss*reach;
  `,
  crystal: `
    // Refract a sky/ground gradient through each real facet. Opaque depth
    // supports the rear faces and shadows without a framebuffer copy.
    vec3 ray=refract(-eye,n,1./1.52);
    vec3 reflected=reflect(-eye,n);
    float rim=1.-clamp(dot(n,eye),0.,1.);
    float fresnel=.043+.957*rim*rim*rim*rim*rim;
    float core=1.-abs(2.*vMarkerUV.y-1.);
    vec3 transmitted=mix(vec3(.105,.134,.165),cloudSky(),.5+.5*ray.y);
    vec3 sheen=mix(vec3(.084,.144,.238),cloudSky(),.5+.5*reflected.y);
    float glint=smoothstep(.91,.998,dot(reflected,uSun))*reach;
    float band=chisel(vMarkerUV.y-.5,.027,max(.001,fwidth(vMarkerUV.y)));
    vec3 glass=diffuseColor.rgb*(.31*lighting+transmitted*(.29+.24*core));
    color=mix(glass,sheen,fresnel)+cloudSun()*(.60*glint+.095*band);
    color+=totalEmissiveRadiance*(.60+.55*core+.35*fresnel+.18*band);
  `,
});

const varying=`
  varying vec3 vMarkerWorld,vMarkerNormal,vMarkerPoint;
  varying vec2 vMarkerUV;
`;

export function markerPaint(finish:Finish,source:THREE.Material) {
  const material=shadowed(painterlyAir(),{
    key:'tidal-marker',finish:finishes.select(finish),
    vertexPars:varying,
    vertex:`#include <begin_vertex>
      vec4 markerPoint=vec4(position,1.);
      #ifdef USE_INSTANCING
        markerPoint=instanceMatrix*markerPoint;
      #endif
      vMarkerWorld=(modelMatrix*markerPoint).xyz;
      vMarkerNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vMarkerPoint=position;
      vMarkerUV=uv;`,
    fragmentPars:varying+`
      float chisel(float dist,float radius,float pixel) {
        return (1.-smoothstep(max(0.,radius-.5*pixel),radius+.5*pixel,abs(dist)))
          *min(1.,2.*radius/pixel);
      }`,
    fragment:`
      vec3 n=normalize(vMarkerNormal),local=vMarkerPoint;
      vec3 eye=normalize(cameraPosition-vMarkerWorld);
      float px=max(.001,.65*length(fwidth(local)));
      float reach=sunReach();
      vec3 lighting=lit(vec3(1.),smoothstep(-.05,.55,dot(n,uSun))*reach,.56+.44*n.y)
        +lampsOnFace(vMarkerWorld,n)+stormLight(vMarkerWorld,n);
      vec3 color;
      ${finishes.code}
      gl_FragColor=vec4(air(color,vMarkerWorld),1.);`,
  });
  if(source instanceof THREE.MeshLambertMaterial) {
    material.color.copy(source.color);
    material.emissive.copy(source.emissive);
    material.emissiveIntensity=source.emissiveIntensity;
  }
  return material;
}
