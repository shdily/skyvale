import type * as THREE from 'three';
import { CASTLE } from './highCastleLayout';
import { ACADEMY, SANCTUM, PERGOLAS } from './royalParcels';
import { CROWN } from './crownProfile';

// Three r170 keys programs by batching, but only supplies USE_BATCHING to
// the vertex stage. Mirror that existing flag in the fragment stage. This
// also works for the renderer's preflight pass, before a district is shown.
export function districtPaint(material: THREE.MeshLambertMaterial, ribs?:number) {
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader, renderer) {
    compile.call(this,shader,renderer);
    if ('batching' in shader && shader.batching) {
      shader.fragmentShader='#define DISTRICT_BATCH 1\n'+shader.fragmentShader;
      if(ribs!==undefined)shader.uniforms.uWardRibs={value:ribs};
    }
  };
  return material;
}

const meters=(v:number)=>v.toFixed(4);
const origin=`vec3(${meters(CASTLE.x)},${meters(CASTLE.y)},${meters(CASTLE.z)})`;

// Pixel footprints are measured on continuous courses, before staggering
// the rows or wrapping the longitude. At distance the large enamel panels
// still model the vault after the small scalloped edges have integrated out.
export const courses=/* glsl */ `
#ifdef DISTRICT_BATCH
float giltLine(float d, float halfWidth, float pixel) {
  float aa=max(.0001,.54*pixel);
  return (1.-smoothstep(max(0.,halfWidth-aa),halfWidth+aa,abs(d)))*
         min(1.,2.*halfWidth/max(.0001,pixel));
}
float enamelScale(vec2 tile, vec2 pixel) {
  float detail=1.-smoothstep(.36,1.04,max(pixel.x,pixel.y));
  if(detail<=0.)return .945;
  tile.x+=.5*mod(floor(tile.y),2.);
  vec2 f=fract(tile);
  float w=f.x-.5;
  float toe=f.y+.62*w*w;
  float joint=giltLine(.5-abs(w),.030,pixel.x);
  float lap=giltLine(toe-.225,.069,pixel.y+.35*pixel.x);
  float lip=giltLine(toe-.325,.038,pixel.y+.35*pixel.x);
  float shade=.81+.26*aHash(floor(tile))+.13*f.y-.34*w*w;
  return mix(.945,shade-.29*joint-.32*lap+.25*lip,detail);
}
// Split a panel into the deep seat of the gilt rib, a rolled shoulder
// and a broad glazed highlight. Keep all applied ornament off the grout.
void enamelBay(inout vec3 dye, inout float polish, vec2 bay, vec2 pixel) {
  float across=abs(fract(bay.x)-.5);
  float seat=.5-across;
  float cover=1.-smoothstep(.12,.48,pixel.x);
  float shoulder=1.-smoothstep(.05,.255,seat);
  float crest=1.-smoothstep(.04,.36,across);
  float roll=giltLine(seat-.193,.036,pixel.x);
  dye*=mix(1.,1.07-.48*shoulder+.16*crest+.12*roll,cover);
  float edge=giltLine(seat-.122,.009,pixel.x);
  float inlay=abs(bay.y-1.23)-.96*max(0.,.37-across);
  float collar=giltLine(inlay,.045,pixel.y+.95*pixel.x);
  float clasp=giltLine(across*1.85+abs(bay.y-1.23),.17,pixel.y+1.85*pixel.x);
  float gold=cover*max(.61*edge,max(collar,clasp));
  dye=mix(dye,vec3(.99,.493,.106),gold);
  polish+=cover*(.052*crest+.045*roll)+.16*gold;
}
#endif
`;

export const palaceGlaze=/* glsl */ `
#ifdef DISTRICT_BATCH
        vec3 local=vCourt-${origin};
        vec2 axis=local.xz-vec2(0.,${meters(CROWN.z)});
        // The dome's authored unwrapped chart is 4.84 m per bay.
        bool vault=local.y>=${meters(CROWN.spring-.01)} && local.y<=${meters(CROWN.spring+CROWN.rise+.01)} &&
                   dot(axis,axis)<=${meters((CROWN.radius+.05)**2)};
        vec2 px=max(fwidth(st),vec2(.0001));
        vec2 frequency=vault?vec2(7./4.84,1./.70):vec2(2.,1./.53);
        pigment*=enamelScale(st*frequency,px*frequency)*(.93+.14*rough);
        if(vault) {
          enamelBay(pigment,sheen,vec2(st.x/4.84,st.y),vec2(px.x/4.84,px.y));
          float neck=giltLine(st.y-24.6,.095,px.y);
          pigment=mix(pigment,vec3(.99,.47,.09),.73*neck);
        }
        float shine=clamp(dot(reflect(-viewRay,stoneN),uSun),0.,1.);
        sheen+=.055*edge*edge+.27*pow(shine,20.)*daylight;
#else
`;

// The two secondary domes have different radii, heights and drum levels.
// Their radial charts wrap at integral tile counts. Use the physical radius
// for pixel coverage, so a sample crossing atan's cut has no visible seam.
export const wardGlaze=/* glsl */ `
#ifdef DISTRICT_BATCH
        if(uWardRibs>0.) {
          vec3 local=p-${origin};
          bool library=local.x>60.;
          vec2 radial=local.xz-(library?vec2(${meters(ACADEMY.x)},${meters(ACADEMY.z)}):
                                     vec2(${meters(SANCTUM.x)},${meters(SANCTUM.z)}));
          float radius=library?11.63:13.13;
          float rise=library?16.:28.;
          float height=local.y-(library?${meters(ACADEMY.h+7.38)}:${meters(SANCTUM.h+7.38)});
          float r=length(radial);
          bool cap=height>-.01 && height<rise+.01 && r<radius+.02;
          float footprint=max(.0001,length(fwidth(local)));
          vec2 tile,px;
          float polish=0.;
          if(cap){
            float turn=atan(radial.x,radial.y)*.1591549431;
            float course=atan(max(0.,height/rise),max(.001,(r/radius-.08)/.92))*.5*(radius+rise);
            float azimuth=footprint*.1591549431/max(r,.5);
            tile=vec2(turn*120.,course/.67);
            px=vec2(azimuth*120.,footprint/.67);
            enamelBay(c,polish,vec2(turn*uWardRibs,course),vec2(azimuth*uWardRibs,footprint));
          } else {
            vec2 tangent=normalize(vec2(n.z,-n.x)+vec2(.00001));
            tile=vec2(dot(local.xz,tangent)/.56,local.y/(.55*max(.24,length(n.xz))));
            px=vec2(footprint/.56,footprint/.55);
            // Wrap the ridge, the bargeboards and the eaves of both
            // cloisters with a single mitred edge over a shadow course.
            vec2 wing=abs(vec2(abs(local.x)-${meters(Math.abs(PERGOLAS[0]))},local.z+97.));
            if(wing.x<4.58 && wing.y<14.02 && local.y<11.02) {
              float border=min(min(wing.x,4.56-wing.x)*1.21,14.-wing.y);
              float brass=giltLine(border-.077,.089,footprint);
              c*=1.-.39*giltLine(border-.223,.082,footprint);
              c=mix(c,vec3(.93,.477,.097),brass);
              polish+=.16*brass;
            }
          }
          c*=enamelScale(tile,px)*(.92+.16*wash);
          vec3 eye=normalize(cameraPosition-p);
          float sun=clamp(dot(reflect(-eye,n),uSun),0.,1.);
          polish+=.19*pow(sun,22.)*key;
          spec+=polish*mix(c,vec3(.91,.84,.73),.36);
        } else
#endif
`;

// Only the existing low edge faces of roof panels reach the extra test.
// Real treads have a 0.18 or 0.20 m rise, so none enter the high roof path.
export const stairStone=/* glsl */ `
        else if(vLook.x>3.5) {
          float top=max(0.,pN.y);
          float x=abs(vLocal.x);
          float front=vHalf.z-vLocal.z;
          float px=max(.001,fwidth(vLocal.x));
          float pz=max(.001,fwidth(front));
          float edge=top*front+(1.-top)*(vHalf.y-vLocal.y);
          float pe=max(.001,fwidth(edge));
          float lip=(1.-smoothstep(.012,.036+.45*pe,abs(edge-.049)))*min(1.,.052/pe);
          float bevel=1.-smoothstep(.005,.081+.45*pe,edge);
          float bed=smoothstep(.28,.76,front)*top;
          pAlb=vTint*(.70+.35*top+.14*lip-.21*bevel-.18*bed);
          if(vLook.x<4.5) {
            float block=vLocal.x/1.82+.5*vSeed.y;
            float gap=abs(fract(block+.5)-.5)*1.82;
            float joint=(1.-smoothstep(.011,.038+.4*px,gap))*min(1.,.047/px);
            float corner=min(front,vHalf.x-x);
            float band=(1.-smoothstep(.012,.033+.4*pz,abs(corner-.146)))*min(1.,.047/pz);
            pAlb*=.94+.12*aHash(vec2(floor(block),vSeed.x))-.36*joint;
            pAlb=mix(pAlb,vec3(.92,.51,.11),.84*top*band);
          } else {
            float motif=abs(fract(x/1.04+.5)-.5)+abs(front-.36)*.67;
            float pixel=max(px,pz);
            float thread=min(abs(x-1.82),abs(motif-.194));
            float stitch=(1.-smoothstep(.012,.039+.43*pixel,thread))*min(1.,.051/pixel);
            pAlb=mix(pAlb,vec3(.99,.58,.16),stitch*top*.87);
          }
        }
`;
