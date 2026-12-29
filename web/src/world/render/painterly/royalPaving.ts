import { CASTLE, PAVING } from '../highCastleLayout';
import { ROYAL_PAVING } from '../royalParcels';

const metres=(v:number)=>v.toFixed(5);

// The four horizontal surfaces in royalFort.avenues are all within 29 mm
// of the road level. The academy, sanctuary, steps and altar are higher.
// Install after marketPaving in both existing fragment programs.
export const royalPaving = /* glsl */ `
const vec3 palaceOrigin=vec3(${metres(CASTLE.x)},${metres(CASTLE.y)},${metres(CASTLE.z)});
bool royalStreet(vec3 world) {
  if (abs(world.y-${metres(CASTLE.y+ROYAL_PAVING-.0145)})>.015) return false;
  vec2 q=world.xz-palaceOrigin.xz;
  return q.y>=-124.01 && (q.y<=95.01 ? abs(q.x)<131.01 : abs(q.x)<8.01&&q.y<105.01);
}
bool royalCourt(vec3 world) {
  if(abs(world.y-${metres(CASTLE.y+PAVING+.0065)})>=.007)return false;
  vec2 q=world.xz-palaceOrigin.xz;
  return q.y>=-54.61 && (q.y<=46.01 ? abs(q.x)<48.61 : abs(q.x)<6.51&&q.y<66.01);
}

// Panels advance 94 cm between alternate 2.48 m shells. Interpolate
// between the two circular edges, using their tangent to light the cut.
// Both rows meet at exactly the same stone boundary, even west of zero.
vec2 courtShell(vec2 p,inout vec2 ray) {
  float row=floor(p.y/.94);
  float v=p.y-.94*row;
  vec2 u=fract(p.x/2.48+vec2(.5,0.)+.5*mod(row,2.))*2.48-1.24;
  vec2 r=sqrt(vec2(5.3824)-u*u);
  vec2 level=2.32-r;
  if(v<level.x) {
    row-=1.;
    v+=.94;
    u=u.yx;
    r=r.yx;
    level=level.yx;
  }
  float width=.94+level.y-level.x;
  float t=(v-level.x)/width;
  float slope=mix(u.x/r.x,u.y/r.y,t);
  ray.y=(ray.y-slope*ray.x)*.94/width;
  ray*=inversesqrt(max(1.,dot(ray,ray)));
  // A small splay at the middle of the fan tapers away at both ends.
  float splay=u.x*(1.-u.x*u.x/1.5376);
  return vec2(p.x+.42*t*(1.-t)*splay,.94*(row+t));
}

// A narrow copper thread opens into a laurel leaf every 2.96 metres.
// The lapis bed sits beside the existing raised gold borders.
vec3 courtFillet(vec3 c,float along,float offset,float pixel,float grain,out float metal) {
  metal=0.;
  float d=abs(offset);
  if(d>.119+pixel||pixel>.194) return c;
  float aa=max(.0018,.48*pixel);
  float band=(1.-smoothstep(.101-aa,.106+aa,d))*(1.-smoothstep(.064,.194,pixel));
  float v=(fract(along/2.96)-.5)*2.96;
  float leaf=.054*max(0.,1.-v*v/.147456);
  float cut=min(abs(d-.089),abs(d-leaf));
  float trim=1.-smoothstep(.011-aa,.014+aa,cut);
  trim=max(trim,1.-smoothstep(.024-aa,.028+aa,length(vec2(v*.58,offset))));
  metal=trim*band*(1.-smoothstep(.019,.069,pixel));
  vec3 deep=vec3(.041,.108,.22)*(.816+.28*grain);
  vec3 copper=mix(vec3(.57,.207,.068),vec3(.861,.474,.169),grain);
  return mix(mix(c,deep,band),copper,metal);
}

vec3 royalPavedGround(vec3 tint,vec3 world,float pixel,float grain,float light,inout vec3 spec) {
  vec3 p=world-palaceOrigin;
  vec2 q=p.xz;
  float x=abs(q.x),z=q.y;
  bool court=p.y>.14;
  bool alley=court ? (x<=5.501&&z>=12.999) : p.y>.084;
  bool north=court||p.y>.095;
  vec2 axis=north?q:q.yx;
  vec2 ray=north?uSun.xz:uSun.zx;
  float halfSpan=0.;
  float rail=10.;
  bool trim=false;
  vec2 chart;
  vec2 pitch;
  if(alley) {
    if(court){
      halfSpan=5.5;
      rail=x-4.763;
      trim=true;
    }else if(north){
      float centre=x<32.?0.:sign(q.x)*(x<80.?64.:96.);
      axis.x-=centre;
      halfSpan=x<32.?(z>0.?8.:7.5):(x<80.?4.85:(z>17.?4.:5.));
      rail=abs(axis.x)-halfSpan+.163;
      // Stop the strand at the cross streets, leaving the junctions and
      // the existing raised compass roses as the largest motifs.
      trim=x<32. ? z>78.5 :
        abs(z-17.)>6.4&&abs(z-69.)>6.4&&abs(z+69.)>5.9&&abs(z+41.)>4.4;
    }else{
      float centre=z>43.?69.:(z>0.?17.:(z> -55.?-41.:-69.));
      axis.x-=centre;
      halfSpan=centre>0.?6.:(centre< -55.?5.5:4.);
      rail=abs(axis.x)-halfSpan+.163;
      trim=abs(x-64.)>5.4&&abs(x-96.)>5.4&&(centre!=69.||x>8.5);
    }
    chart=courtShell(axis,ray);
    pitch=vec2(.541,.47);
  } else {
    // The old forty-five degree lay survives in the quieter side courts.
    mat2 diagonal=mat2(.707107,-.707107,.707107,.707107);
    chart=diagonal*q;
    ray=diagonal*uSun.xz;
    pitch=vec2(1.18,.761);
  }
  vec3 ivory=alley?vec3(.838,.772,.652):vec3(.688,.624,.524);
  vec3 base=mix(tint,ivory,.801);
  float veinNoise=bedGrain(q*vec2(.637,.939));
  float patina=.41*grain+.59*veinNoise;
  vec3 stone=marketCourse(base,chart,pitch,ray,pixel,patina,0.,light);
  // Keep the pale family of the marble while preserving the sculpted edge,
  // the joint shadow and variations in the reflectance of each slab.
  vec3 luma=vec3(.213,.715,.072);
  stone=mix(stone,base*(dot(stone,luma)/max(.08,dot(base,luma))),.52);
  float fold=abs(fract(dot(q,vec2(.192,.319))+.654*veinNoise+.037*grain)-.5);
  float veinFactor=(1.-smoothstep(.004,.022+.6*pixel,fold))*(1.-smoothstep(.026,.112,pixel));
  stone*=1.-veinFactor*vec3(.154,.122,.071);
  float metal=0.;
  if(trim)stone=courtFillet(stone,axis.y,rail,pixel,patina,metal);
  float damp=clamp(uSquall,0.,1.)*(.55+.45*patina);
  float glint=max(dot(reflect(normalize(world-cameraPosition),vec3(0.,1.,0.)),uSun),0.);
  spec+=mix(vec3(.089,.105,.125),vec3(.42,.224,.075),metal)
        *(.087+.55*damp+.43*metal+light*pow(glint,22.)*(.51+damp));
  return mix(stone*(1.-.182*damp),vec3(.878,.901,.939),uFrost*(.076+.269*grain));
}
`;
