import * as THREE from 'three';
import type { ScenicBatch } from '../farScenery';
import { marketPaint, WOOD, SNOW_BOUGH, type Craft } from '../marketCraft';

// The static firs are emitted first in each of the three polar batches.
// Keep their local growth coordinates until the final buffer exists. Only
// those vertices reuse the pigment bytes. Other objects keep their paint.
const BRANCH=14, TWIG=15, BARK=16, TOP=17;
type Bands={stem:Uint8Array; crown:Uint8Array; skirt:number};
const batches=new WeakMap<Craft,Bands[]>();

export function firChannels(c:Craft,stems:THREE.BufferGeometry,rim:number,strokes:number[]){
  const p=stems.attributes.position,wood=stems.attributes.wood;
  const stem=new Uint8Array(p.count*4);
  for(let i=0;i<p.count;i++){
    stem[4*i]=Math.round(127.5+127.5*wood.getX(i));
    stem[4*i+1]=Math.round(127.5+127.5*wood.getY(i));
    stem[4*i+2]=Math.round(255*THREE.MathUtils.clamp(p.getY(i),0,1));
    stem[4*i+3]=BARK;
  }
  const crown=new Uint8Array(strokes.length);
  for(let i=0;i<crown.length;i+=4){
    crown[i]=Math.round(255*strokes[i]);
    crown[i+1]=Math.round(127.5+127.5*strokes[i+1]);
    crown[i+2]=Math.round(127.5+127.5*strokes[i+2]);
    crown[i+3]=strokes[i+3]===0?TOP:strokes[i+3]===1?BRANCH:TWIG;
  }
  const list=batches.get(c)??[];
  list.push({stem,crown,skirt:rim*4*4});
  batches.set(c,list);
}

// Cut only the side sprays. A hole at the end of the parent shell would
// expose its hollow core on a ray aimed down the length of the bough.
// There the same scallop breaks up the snow line without clipping depth.
const tip=/* glsl */`
float firEdge(vec3 uv,float kind) {
  vec2 wing=2.*uv.yz-1.;
  float whorl=dot(wing,vec2(14.1,9.5))+uv.x*4.6;
  float teeth=.57*sin(whorl)+.29*sin(2.37*whorl+.64)+.14*sin(3.73*whorl);
  float secondary=step(14.5,kind);
  return mix(.957,.895,secondary)+mix(.043,.092,secondary)*teeth-uv.x;
}
`;

const brush=/* glsl */`
// Two nested ranks of raised needles. The spine follows the bend of the
// actual branch. Integrate the fine lines out before they hit a pixel.
float firComb(vec2 uv,float scale,float blur) {
  float rank=scale*(uv.x-.34*abs(uv.y)-.083*uv.y*uv.y);
  float i=floor(rank);
  float taper=.58+.37*sin(2.36*i+.17*scale);
  float width=abs(fract(rank)-.47)+.14*abs(uv.y);
  return (1.-smoothstep(.088,.21+blur,width))*(1.-smoothstep(taper,taper+.19,abs(uv.y)));
}

vec3 winterSpray(vec3 p,vec3 n,vec3 data,float kind,float pixel,float fringe) {
  vec2 side=data.yz*2.-1.;
  float t=data.x;
  float small=float(kind==15.);
  float close=1.-smoothstep(.047,.18,pixel);
  float fine=1.-smoothstep(.012,.046,pixel);
  vec2 uv=vec2(t,side.x+.32*side.y);
  vec2 slope=vec2(.83*p.x-.56*p.z+.31*p.y,.56*p.x+.83*p.z+.73*p.y);
  float tuft=aNoise(slope*2.08);
  float dust=aNoise(slope*5.83+vec2(.28,-.42)*tuft);
  float spray=firComb(uv,9.6-4.2*small,min(.30,pixel*3.1));
  float barb=firComb(uv+vec2(.017*tuft,.14*side.y),26.2-11.*small,min(.31,pixel*8.));
  float needle=.71*spray*close+.62*barb*fine;
  float fan=smoothstep(.03,.77,t+.29*(tuft-.5));
  float rim=smoothstep(.28,.86,t+.22*abs(side.x));
  float fibre=.52*tuft+.48*dust;
  float lightness=.19+.48*fan+.16*small+.17*fibre;
  vec3 shadow=vec3(.012,.043,.046);
  vec3 fir=mix(shadow,vec3(.043,.219,.123),lightness);
  fir*=.72+.44*fibre+.48*needle;
  fir+=vec3(.072,.091,.029)*rim*needle;
  // Occasional brown twigs emerge through the cool underside. The brush
  // stays below the white cap and follows the same limb as the needles.
  float axis=(1.-smoothstep(.029,.091+pixel,abs(side.x+.027*sin(11.*t))))*
    (1.-smoothstep(-.67,-.21,n.y))*(1.-smoothstep(.37,.85,t));
  fir=mix(fir,vec3(.132,.076,.037)*(.66+.71*fibre),.81*axis*close);
  float mass=.64*n.y+.36*side.y+.38*(tuft-.5)+close*(.24*(dust-.5)-.12*needle);
  mass-=.29*close*(1.-smoothstep(-.03,.09,fringe));
  float cover=smoothstep(-.19,.28,mass+.081*uFrost+.07*(1.-fan));
  float cold=clamp(.23+.55*cover+.17*tuft+.09*needle,0.,1.);
  vec3 ice=mix(vec3(.219,.356,.464),vec3(.811,.929,.997),cold);
  ice*=.91+.14*fibre+.042*needle;
  return mix(fir,ice,cover);
}

vec3 winterBark(vec3 p,vec3 n,vec3 data,float pixel) {
  vec2 ring=data.xy*2.-1.;
  float a=atan(ring.y,ring.x+.0001);
  float grain=aNoise(vec2(2.3*p.x-1.73*p.z,.64*p.y));
  float drift=1.25*sin(3.*a+.87*p.y)+2.9*grain;
  float ridge=.5+.5*sin(12.*a+drift);
  float fissure=.5+.5*sin(29.*a+1.73*drift+.37*sin(p.y*5.2));
  float close=1.-smoothstep(.021,.098,pixel);
  float split=close*smoothstep(.81,.97,fissure)*smoothstep(.25,.75,grain);
  float foot=1.-smoothstep(.005,.112,data.z);
  vec3 bark=mix(vec3(.066,.028,.022),vec3(.287,.138,.068),.50*grain+.50*ridge);
  bark*=1.-.57*split-.17*foot;
  bark+=vec3(.091,.068,.034)*close*smoothstep(.8,.98,ridge)*(1.-split);
  vec3 lichen=vec3(.062,.097,.057);
  bark=mix(bark,lichen,.71*foot*smoothstep(.42,.79,grain));
  float driftSnow=smoothstep(.48,.84,n.y+.28*(grain-.5));
  return mix(bark,vec3(.577,.77,.89),driftSnow*(.48+.43*uFrost));
}
`;

function firPaint(){
  const m=marketPaint(), prepare=m.onBeforeCompile;
  m.customProgramCacheKey=()=>'polar-fir-pigments';
  m.onBeforeCompile=function(shader,renderer){
    prepare.call(this,shader,renderer);
    const branch='if(kind==1. || kind==7.) {';
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',tip+brush+'\nvoid main() {')
      .replace(branch,`
        float firPixel=length(fwidth(p));
        if(kind>=14. && kind<=17.) {
          n=normalize(vTownNormal);
          if(kind==16.) c=winterBark(p,n,c,firPixel);
          else {
            float fringe=kind==17.?1.:firEdge(c,kind);
            if(kind==15. && fringe<0.) discard;
            c=winterSpray(p,n,c,kind,firPixel,fringe);
            key=smoothstep(-.31,.79,dot(n,uSun))*sunReach();
          }
          spec=c*stormLight(p,n);
        } else `+branch);
  };
  return m;
}

function firDepth() {
  const m=new THREE.MeshDepthMaterial({side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking});
  m.customProgramCacheKey=()=>'polar-fir-depth';
  m.onBeforeCompile=shader=>{
    const varying='varying vec4 firPaintData;\n';
    shader.vertexShader='attribute vec4 pigment;\n'+varying+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nfirPaintData=pigment;');
    shader.fragmentShader=varying+tip+shader.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      float firKind=floor(255.*firPaintData.w+.5);
      if(firKind==15. && firEdge(firPaintData.rgb,firKind)<0.) discard;
    `);
  };
  return m;
}

export function dressPolarFirs(scene:ScenicBatch){
  const bands=batches.get(scene.fixed);
  if(!bands)return;
  batches.delete(scene.fixed);
  const mesh=scene.group.getObjectByName(scene.plan.site.id);
  if(!(mesh instanceof THREE.Mesh))return;
  const attr=mesh.geometry.getAttribute('pigment');
  const data=attr.array as Uint8Array;
  let offset=0;
  // Fail closed to the ordinary evergreen finish if a future site reorders
  // its scenery. Do not recolour a partial batch.
  for(const {stem,skirt,crown} of bands){
    if(data[offset+3]!==WOOD)return;
    offset+=stem.length+skirt;
    if(data[offset+3]!==SNOW_BOUGH||offset+crown.length>data.length)return;
    offset+=crown.length;
  }
  offset=0;
  for(const {stem,skirt,crown} of bands){
    data.set(stem,offset);
    offset+=stem.length+skirt;
    data.set(crown,offset);
    offset+=crown.length;
  }
  attr.needsUpdate=true;
  const paint=firPaint(), depth=firDepth();
  mesh.material=paint;
  mesh.customDepthMaterial=depth;
  scene.onDispose(()=>{paint.dispose();depth.dispose();});
}
