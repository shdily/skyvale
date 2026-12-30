import type { ExpandedSpecies } from '../rpg/petStats';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import * as figure from './painterly/figure';

// A field creature is a single skin. Keep the material family per creature
// and the finish per primitive, so eyes and quartz never inherit the fur.
export function coatFamily(species:ExpandedSpecies) {
  switch(species.native?.form ?? species.shape) {
    case 'fox': case 'mouse': case 'deer': case 'rabbit': case 'hedgehog':
    case 'bear': case 'jackal': case 'lynx': case 'sphinx': case 'cub':
    case 'leopard': case 'otter': return 1;
    case 'bird': case 'owl': case 'eagle': return 2;
    case 'fish': case 'shark': case 'frog': case 'seal': case 'snail':
    case 'shell': case 'turtle': case 'crab': case 'jelly': return 3;
    case 'crystal': case 'wisp': case 'wraith': case 'monarch': case 'giant': return 4;
    default: return 0;
  }
}

const varyings=/* glsl */`
varying vec3 vCoatWorld, vCoatNormal;
varying vec4 vCoat;
`;

// The two components of a ring direction meet at the seam. Neither jumps
// from one to zero. The pole contracts into a single point. Derivatives are
// evaluated before branching on a primitive's finish or the camera distance.
const fragment=/* glsl */`
  vec3 n=normalize(vCoatNormal);
  vec3 eye=normalize(cameraPosition-vCoatWorld);
  float front=clamp(dot(n,eye),0.,1.);
  float rim=(1.-front)*(1.-front);
  float finish=floor(.5-vCoat.x);
  float t=vCoat.y;
  vec2 ring=vCoat.zw;
  vec3 px=fwidth(vCoat.yzw);
  float span=max(px.x,max(px.y,px.z));
  float nearDetail=1.-smoothstep(.048,.155,span);
  float fine=1.-smoothstep(.009,.046,span);
  float varnish=float(finish==2.);
  float gem=float(finish==3.);
  float glass=float(finish==4.);
  float iris=float(finish==7.);
  float polished=max(gem,max(glass,iris));
  float plumage=float(uCoat==2.);
  float fleece=float(uCoat==1.);
  float wet=float(uCoat==3.);
  float ice=float(uCoat==4.);
  float soft=(1.-polished)*max(fleece,plumage);
  vec3 dye=diffuseColor.rgb;
  float line=0.;
  // The larger colour masses survive at walking distance. Filaments
  // and feather vanes fade separately once their spacing is subpixel.
  if(soft>.5) {
    dye*=mix(vec3(.79,.81,.91),vec3(1.05,1.026,1.006),smoothstep(.03,.86,t));
    if(nearDetail>0.) {
      float across=ring.x+.33*ring.y;
      if(fleece>.5) {
        float curl=across+.087*sin(t*6.+ring.y*3.);
        float locks=cos(curl*15.+2.1*t);
        float tip=smoothstep(.08,.89,t+.09*locks);
        float strands=cos(curl*57.+locks*1.55+5.4*t);
        line=nearDetail*(.054*locks+.05*(tip-.5))+.073*fine*strands*tip;
      } else {
        // The shaft runs along flight feathers. Short, overlapping arcs
        // replace long stripes across the face and folded breast feathers.
        float shaft=(1.-smoothstep(.024,.082+px.y,abs(ring.x)))*varnish;
        float vane=cos((t-.29*abs(ring.x))*69.);
        float arc=cos(t*24.+1.25*cos(across*14.));
        line=nearDetail*(.15*shaft+.059*arc*(1.-varnish))+.061*fine*vane;
      }
    }
    dye*=1.+line;
  } else if(iris>.5) {
    dye*=mix(vec3(1.38,1.28,1.15),vec3(.59,.63,.76),smoothstep(.21,.82,t));
  } else if(polished<.5 && wet>.5) {
    float spots=cos(ring.x*15.+t*5.)*cos(ring.y*13.-t*9.);
    dye*=1.+.09*nearDetail*smoothstep(.48,.93,spots);
    dye=mix(dye,dye*vec3(.72,.93,1.13),.63*rim);
  } else if(polished<.5 && ice>.5) {
    float cut=abs(t-.63+.18*ring.x-.12*abs(ring.y));
    float vein=1.-smoothstep(.018,.046+span,cut);
    dye*=mix(vec3(.53,.78,1.04),vec3(1.09,1.16,1.15),smoothstep(.05,.88,t));
    dye+=vec3(.056,.14,.19)*vein*nearDetail;
  }

  float sun=sunReach();
  vec3 key=normalize(vec3(.07,.92,.04)+.54*eye+.58*uSun);
  float light=smoothstep(-.38,.89,dot(n,key));
  vec3 bounce=mix(vec3(.34,.286,.321),vec3(.37,.448,.61),n.y*.5+.5);
  vec3 fill=dye*(mix(bounce,vec3(1.31,1.23,1.14),light)+.056*front);
  float spot=max(0.,dot(n,normalize(key+eye)));
  float sheen=mix(.051+.038*varnish,.019,soft);
  sheen+=wet*.063*(1.-polished)+ice*.052*(1.-polished);
  float glint=sheen*pow(spot,20.);
  glint+=(.31*gem+.136*glass+.054*iris)*pow(spot,82.);
  vec3 sky=mix(vec3(1.,.84,.72),vec3(.62,.83,1.),.5+.5*n.y);
  fill+=sky*glint;
  fill+=rim*(.24+.76*light)*(dye*(.27+.14*soft)+sky*(.049+.124*ice))*(1.-.86*iris);
  fill*=mix(vec3(1.),vec3(.65,.73,1.),uNight)*(.86+.15*sun);
  vec3 world=lit(dye,smoothstep(-.1,.55,dot(n,uSun))*sun,.675+.325*n.y);
  world+=dye*lampsOnFace(vCoatWorld,n);
  vec3 col=mix(world,fill,.73-.20*uNight)+totalEmissiveRadiance;
  // Eyelids, pupils and the little reflected lights must read against snow.
  float snow=figureExterior*uFrost*.24*smoothstep(.38,.8,n.y)*(1.-polished);
  col=mix(col,vec3(.84,.90,.93),snow);
  gl_FragColor=vec4(air(col,vCoatWorld),diffuseColor.a);
`;

export function roamingCoat(species?:ExpandedSpecies) {
  const material=shadowed(painterlyAir(),{
    key:'painted-roaming-coat',
    vertexPars:varyings+'attribute vec2 coatFlow;',
    vertex:`#include <begin_vertex>
      vCoatNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vCoat=vec4(uv,coatFlow);`,
    project:`#include <project_vertex>
      vCoatWorld=(modelMatrix*vec4(transformed,1.)).xyz;`,
    fragmentPars:varyings+'uniform float uCoat, figureExterior, uNight;',
    fragment,
  });
  material.vertexColors=true;
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    shader.uniforms.uCoat={value:species ? coatFamily(species) : 0};
    shader.uniforms.figureExterior=figure.figureOutdoors;
  };
  return material;
}
