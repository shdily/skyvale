// World-space dressed limestone. Rows of the central causeway follow shallow
// arcs. Alternating shoulder courses and a flush ceramic border lead to the
// drains. All dimensions in metres. No texture allocation or extra draw call.
export const marketPaving = /* glsl */ `
vec3 bedHash(vec2 site) {
  vec3 k=fract(site.xyx*vec3(.1031,.11369,.13787));
  k+=dot(k,k.yzx+19.19);
  return fract((k.xxy+k.yzz)*k.zyx);
}
float bedGrain(vec2 point) {
  vec2 i=floor(point),f=fract(point);
  f=f*f*(3.-2.*f);
  return mix(mix(bedHash(i).x,bedHash(i+vec2(1.,0.)).x,f.x),
             mix(bedHash(i+vec2(0.,1.)).x,bedHash(i+1.).x,f.x),f.y);
}
// Warped boundaries are shared by both neighbouring stones. Round the
// corners independently so that chips reveal the darker crushed rock below.
vec3 marketCourse(vec3 tint, vec2 site, vec2 pitch, vec2 sun,
                  float footprint, float patina, float verge, float light) {
  float readable=1.-smoothstep(.042,.20,footprint);
  vec3 base=tint*(.95+.095*patina);
  if(readable<=.001) return base;
  float brush=bedGrain(site*vec2(5.1,9.3));
  float grit=bedGrain(site*37.2);
  float tooth=1.-smoothstep(.008,.044,footprint);
  vec2 cut=site+.020*vec2(brush-.5,patina-.5)+.009*(grit-.5)*tooth;
  vec2 st=cut/pitch;
  vec3 course=bedHash(vec2(floor(st.y),17.));
  st.x=st.x*(.88+.26*course.x)+course.y+mod(floor(st.y),2.)*.5;
  vec3 block=bedHash(floor(st));
  vec2 uv=fract(st)-.5;
  vec2 size=pitch/vec2(.88+.26*course.x,1.);
  float fillet=.022+.031*block.z;
  vec2 rim=(abs(uv)-.5)*size+fillet;
  float edge=fillet-length(max(rim,0.))-min(max(rim.x,rim.y),0.);
  float nick=smoothstep(.55,.89,grit)*tooth;
  edge-=(.001+.005*block.x)+.011*nick;
  float aa=max(.0015,.31*footprint);
  float mortar=1.-smoothstep(.002-aa,.008+aa,edge);
  float bevel=1.-smoothstep(.006,.035+aa,edge);
  vec2 face=sign(uv)*mix(vec2(0.,1.),vec2(1.,0.),smoothstep(-.024,.024,rim.x-rim.y));
  float facing=dot(sun,face);
  float cutLight=bevel*(.16*light+(.7+.5*light)*facing);
  float recess=1.-smoothstep(-.006,.022+aa,edge);
  // Small changes in the mineral colour survive in shadow. The occasional
  // sea-grey stone runs through both the buff and pale rose quarry beds.
  vec3 dye=mix(vec3(1.055,.94,.83),vec3(.82,.94,1.095),block.y);
  dye=mix(dye,vec3(.63,.78,.91),.83*smoothstep(.88,.989,block.z));
  vec3 rock=base*dye*(.86+.28*block.x);
  float ripple=bedGrain(site*vec2(3.1,22.)+brush*1.5);
  float shell=smoothstep(.72,.82,ripple)*(.36+.64*brush);
  float pits=smoothstep(.76,.95,grit);
  rock*=(.875+.18*brush+.101*ripple+tooth*(.21*(grit-.5)+.15*shell-.21*pits));
  rock*=1.+cutLight-.22*recess;
  // Fine, cooler sand settles in the joints. Moss stays on the verge.
  float moss=verge*smoothstep(.5,.87,patina+.14*(grit-.5));
  vec3 fill=mix(tint*vec3(.37,.41,.46),vec3(.115,.181,.051),moss)*(.78+.45*grit);
  rock=mix(rock,fill,mortar);
  rock=mix(rock,vec3(.21,.266,.087),moss*bevel*.47*nick);
  return mix(base,rock,readable);
}
// Distance in metres to the cut between perpendicular arcs and to the
// edge of each inlaid course. Stop the mitres at the wind rose's outer ring.
float marketMitre(float run,float lane,float border,float outer) {
  float diagonal=.70710678*(run-lane);
  float stop=max(0.,3.91-.70710678*(run+lane));
  float rails=min(abs(border-.12424242),abs(outer-.23207547));
  return min(diagonal+stop,rails);
}
vec3 marketPavedGround(vec3 stone,vec2 town,float zoom,float wash,float key,
                       bool street,bool ext,inout vec3 spec,vec3 world) {
  vec2 sun=uSun.xz;
  bool cross=abs(town.y)>abs(town.x);
  vec2 axis=cross?town.yx:town;
  vec2 ray=cross?sun.yx:sun;
  float lane=abs(axis.y);
  bool route=street||(ext&&abs(town.y)<4.93);
  float water=clamp(uSquall,0.,1.);
  float salt=aNoise(town*.47);
  float verge=route?smoothstep(3.22,5.9,lane):.64;
  vec2 chart=town;
  vec2 pitch=vec2(.59,.334);
  vec3 base=stone;
  float trim=0.;
  float joint=abs((street?lane:abs(town.y))-4.93);
  if(route&&lane<4.93) {
    // Three parallel arcs, coursed by hand, between darker edge setts.
    chart=axis.yx;
    sun=ray.yx;
    float bow=fract((axis.y+1.12)/2.24)*2.-1.;
    chart.y+=.355*bow*bow;
    sun.y+=.634*bow*sun.x;
    pitch=vec2(.445,.311);
    base=vec3(.69,.555,.401);
    if(lane<1.12) base=vec3(.761,.629,.464);
    if(lane>3.36) {
      chart=axis+vec2(.06,.04);
      sun=ray;
      pitch=vec2(.445,.232);
      base=lane>4.65?vec3(.505,.424,.334):vec3(.571,.475,.36);
    }
    // Narrow string courses: blue-grey slate between golden limestones,
    // with small lozenges in the glazed band at the edge of the street.
    float border=min(abs(lane-1.12),abs(lane-3.36));
    float outer=abs(lane-4.46);
    float band=min(border*.99,outer*.53);
    joint=min(joint,marketMitre(abs(axis.x),lane,border,outer));
    if(band<.123) {
      float rail=outer<.24?4.46:(lane<2.?1.12:3.36);
      chart=vec2(axis.x,(lane-rail)*(outer<.24?.53:.99));
      pitch=vec2(.327,.246);
      chart.y+=.123;
      sun=ray*vec2(1.,sign(axis.y));
      vec3 slate=outer<.24?vec3(.115,.243,.271):vec3(.345,.35,.307);
      base=mix(slate,vec3(.735,.506,.229),smoothstep(.088-.21*zoom,.096+.21*zoom,band));
      float med=abs(fract(axis.x/.654)-.5)*.654+outer*.86;
      trim=(1.-smoothstep(.092,.106+zoom,med))*(1.-smoothstep(.03,.12,zoom));
    }
  } else {
    // Side streets and the shop apron carry finer offset sandstone. Keep
    // existing flush inlay colours in the station and orchard extensions.
    chart=mat2(.8,-.6,.6,.8)*town;
    sun=mat2(.8,-.6,.6,.8)*sun;
    if(street) base=vec3(.591,.466,.353);
  }
  vec3 color=marketCourse(base,chart,pitch,sun,zoom,.58*wash+.42*salt,verge,key);
  color=mix(color,vec3(.88,.56,.204),trim*.86);
  // Use the same world-space sand on both sides of a change of course.
  // A pale rubbed lip turns into a narrow shadow above the recessed fill.
  if(joint<.11 && zoom<.13) {
    float aa=max(.0015,.31*zoom);
    float d=joint+.005*(.5-wash);
    float sand=1.-smoothstep(.008-aa,.016+aa,d);
    float recess=1.-smoothstep(.006,.031+aa,d);
    float lip=1.-smoothstep(.022,.053+aa,d);
    float detail=1.-smoothstep(.035,.13,zoom);
    float relief=(.085+.075*key)*lip-.42*recess;
    vec3 fill=mix(vec3(.113,.12,.119),vec3(.214,.177,.129),wash);
    color=mix(color*(1.+detail*relief),fill,detail*sand);
  }
  float damp=water*(.58+.42*smoothstep(.26,.73,salt));
  float wetLight=max(dot(reflect(normalize(world-cameraPosition),vec3(0.,1.,0.)),uSun),0.);
  spec+=damp*vec3(.082,.115,.139)*(.25+.53*salt+.93*pow(wetLight,16.)*key);
  return mix(color*(1.-.26*damp),vec3(.84,.875,.914),uFrost*verge*(.24+.55*wash));
}
`;
