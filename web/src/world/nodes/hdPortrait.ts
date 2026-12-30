/**
 * Optional artist-authored head coordinates, packed in normalized SHORTs.
 * Their origin is the bridge of the nose. One unit is the distance between
 * pupils. z is a soft face mask, w the wider lid region. These coordinates
 * travel with the rig, including its eyelids, instead of sliding in screen UVs.
 * Only meshes supplying this channel use the additional varying.
 */
export const portraitPigment=/* glsl */ `
varying vec4 vHdPortrait;
uniform vec2 uHdBlink;
float portraitOval(vec2 v, vec2 radius) {
  vec2 q=v/radius;
  float w=clamp(1.-dot(q,q),0.,1.);
  return w*w*(3.-2.*w);
}
vec3 paintPortrait(vec3 shaded, vec3 albedo, vec3 n, vec3 eye, vec3 bounceLight, float moon) {
  float mask=smoothstep(.012,.94,vHdPortrait.z);
  if(mask<.002)return shaded;
  vec2 p=2.*vHdPortrait.xy;
  vec2 side=vec2(abs(p.x),p.y);
  vec2 e=side-vec2(.5,.009);
  float eyeMask=smoothstep(.02,.79,vHdPortrait.w);
  float frame=eyeMask*portraitOval(e,vec2(.40,.345));
  float light=dot(albedo,vec3(.24,.64,.12));
  float skin=smoothstep(.29,.72,albedo.r)*smoothstep(.11,.33,albedo.g);
  float soft=mask*skin*(1.-smoothstep(.07,.59,frame));
  float face=clamp(dot(n,eye),0.,1.);
  // Peach fill on the side opposite the key. Preserve local pigment and
  // creases in the source texture while softening baked occlusion.
  vec3 wash=albedo*vec3(1.02,1.025,1.19)+vec3(.038,.020,.035);
  float bounce=.69+.16*face+.085*clamp(n.y+.35,0.,1.);
  bounce*=1.-.32*moon;
  vec3 beauty=mix(shaded,wash*bounce,.43);
  float cheek=portraitOval(side-vec2(.54,-.30),vec2(.375,.186));
  float nose=portraitOval(vec2(p.x,p.y+.322),vec2(.113,.085));
  float warmth=cheek+.52*nose;
  beauty+=vec3(.083,-.056,-.006)*warmth*(1.-.45*moon);
  beauty+=vec3(.102,.088,.071)*portraitOval(p-vec2(-.021,-.29),vec2(.053,.042))*face;
  beauty+=vec3(.046,.024,.014)*portraitOval(side-vec2(.56,-.243),vec2(.224,.077));
  vec3 result=mix(shaded,beauty,soft);

  // A restrained cupid's bow, raised corners and highlight below the seam.
  float arc=min(1.,side.x*5.);
  float line=p.y+.61-.048*arc*arc;
  float taper=1.-smoothstep(.122,.226,side.x);
  float lip=portraitOval(vec2(p.x,line+.011),vec2(.219,.062));
  lip+=.57*portraitOval(vec2(side.x-.069,line-.024),vec2(.075,.029));
  float smile=taper*(1.-smoothstep(.003,.018,abs(line)));
  float glint=portraitOval(vec2(p.x+.031,line+.03),vec2(.079,.013));
  vec3 rouge=mix(result,result*vec3(1.01,.43,.46)+vec3(.024,.004,.019),.78*min(1.,lip));
  rouge=mix(rouge,vec3(.176,.038,.049)*(1.-.35*moon),.75*smile);
  rouge+=vec3(.128,.071,.056)*glint;
  result=mix(result,rouge,mask);

  // Work with the painted iris; in particular, never add a second pupil.
  if(frame>.001){
    float white=smoothstep(.42,.72,min(albedo.g,albedo.b))*(1.-smoothstep(.16,.34,abs(albedo.r-albedo.b)));
    float iris=portraitOval(e,vec2(.24,.274))*(1.-white);
    float jewel=iris*smoothstep(.03,.19,light)*(1.-smoothstep(.42,.72,light));
    vec3 color=shaded+albedo*vec3(.135,.174,.189)*white;
    float lift=1.-smoothstep(-.118,.012,e.y);
    color+=albedo*jewel*lift*.62+vec3(.056,.049,.036)*jewel*lift;
    float lash=(1.-smoothstep(.055,.242,light))*smoothstep(.037,.122,e.y);
    // A soft limbal ring and the top edge of the lashes should read at
    // portrait distance even on the phone texture tier. Derive the tint
    // from the existing iris and leave highlights in the original map.
    vec2 lens=(e+vec2(0.,.016))*vec2(6.22,5.31);
    float ring=dot(lens,lens);
    float edge=smoothstep(.65,.98,ring)*(1.-smoothstep(1.05,1.31,ring));
    float arcY=e.y-.156+1.81*e.x*e.x;
    float brow=(1.-smoothstep(.002,.028,abs(arcY)))*
      (1.-smoothstep(.17,.255,abs(e.x)))*(1.-smoothstep(.32,.69,light));
    color*=1.-.38*lash-.24*edge*(1.-white);
    color=mix(color,vec3(.038,.015,.033),.58*brow);
    color+=vec3(.042,.046,.054)*jewel*lift*edge;
    float backlit=portraitOval(vec2((p.x<0.?-e.x:e.x)+.065,e.y-.085),vec2(.039,.043));
    float pin=portraitOval(vec2((p.x<0.?-e.x:e.x)-.076,e.y+.064),vec2(.018,.021));
    color+=vec3(1.,.984,.918)*(.95*backlit+.32*pin)*min(1.,iris*2.6);
    result=mix(result,color,mask*min(1.,frame*2.1));
  }
  // Sample the original blink on this actor's rig. The upper lid travels
  // further than the lower; the line of lashes follows their meeting arc.
  float close=p.x>0.?uHdBlink.x:uHdBlink.y;
  if(close>.002&&vHdPortrait.w>.015){
    float dx=side.x-.5;
    vec2 lid=vec2(dx-.035,p.y-.057-.16*dx)/vec2(.36,.302);
    float core=(1.-smoothstep(.93,1.13,length(lid)))*
      smoothstep(.02,.20,vHdPortrait.w)*smoothstep(.12,.54,vHdPortrait.z);
    float rim=clamp(dx/.269,-1.,1.);
    float seam=-.047+.065*rim*rim;
    float fall=mix(.438,seam,close);
    float rise=mix(-.371,seam,close);
    float top=smoothstep(fall-.018,fall+.014,p.y);
    float bottom=1.-smoothstep(rise-.014,rise+.018,p.y);
    float cover=min(1.,top+bottom)*smoothstep(.002,.12,close);
    float liner=(1.-smoothstep(.009,.025,abs(p.y-fall)))*
      (1.-smoothstep(.18,.30,abs(dx-.014)))*smoothstep(.14,.82,close);
    vec3 lidColor=vec3(.926,.609,.421)*mix(bounceLight,vec3(bounce),.47);
    lidColor*=1.-.085*top;
    lidColor+=vec3(.057,.008,.009)*smoothstep(.02,.135,p.y-seam);
    lidColor=mix(lidColor,vec3(.046,.019,.027),liner);
    result=mix(result,lidColor,core*max(cover,liner));
  }
  return result;
}
`;
