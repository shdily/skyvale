/** Dedicated pigment IDs keep urban crowns separate from hedges, snowy
 * boughs, flower beds and the broader vegetation system. */
export const CITY_CROWN=12, CITY_LEAF=13;

// Mark the static shoulders in metres, without camera-facing coordinates,
// time or a texture lookup. Wind is carried only by the separate leaf tips.
export const CITY_LEAF_PAINT=/* glsl */ `
vec3 cityLeafSeed(vec2 cell) {
  vec3 q=fract(cell.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.xxy+q.yzz)*q.zyx);
}

float cityLeafStroke(vec2 uv,float blur) {
  uv.x+=.43*floor(uv.y);
  vec3 seed=cityLeafSeed(floor(uv));
  vec2 q=fract(uv)-.5+.157*(seed.xy-.5);
  q.y+=q.x*(seed.z-.5)*.79;
  float edge=.366+.075*(seed.x-.5)-1.74*abs(q.y)-abs(q.x)*(.32+1.64*abs(q.x));
  return smoothstep(-blur,blur,edge)*(seed.y*1.68-.77);
}

vec3 cityLeafPaint(vec3 color,vec3 p,vec3 n,float top) {
  float footprint=length(fwidth(p));
  float mass=1.-smoothstep(.085,.224,footprint);
  if(mass<.002)return color;
  // Crossed projections keep the marks on the rounded masses where a
  // dominant-axis UV would introduce a straight seam around the shoulder.
  vec2 a=vec2(p.x-.57*p.z+.28*p.y,p.y+.56*p.z+.19*p.x);
  vec2 b=vec2(.59*p.x+.83*p.z,p.y-.46*p.x+.32*p.z);
  float bank=cityLeafStroke(a*vec2(2.63,3.52),min(.24,.046+1.97*footprint));
  float fine=1.-smoothstep(.035,.092,footprint);
  float tip=cityLeafStroke(b*vec2(5.84,8.43),min(.245,.038+4.34*footprint));
  float sunward=smoothstep(-.59,.76,dot(n,uSun));
  float pigment=mass*(.43*bank+fine*.64*tip);
  vec3 light=mix(vec3(.98,1.04,.91),vec3(1.17,1.04,.75),sunward);
  vec3 depth=vec3(1.22,1.03,.73);
  vec3 wash=color*(1.+max(pigment,0.)*light+min(pigment,0.)*depth);
  // Grazing light leaves small honey-coloured flecks among the cooler folds.
  wash+=vec3(.149,.105,.036)*max(0.,tip-.24)*fine*(.35+.65*sunward)*(.3+.7*top);
  return max(wash,color*.28);
}
`;
