import { edgeResolve } from './handheld';

export const screenVertex = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;

// Preserve relative precision in half-float guides. Bilinear interpolation of
// a packed colour/depth pair *before* rejection would mix in the other side
// of a branch. All guide comparisons therefore operate on individual texels.
const depthGuide = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uSolarClip;
  in vec2 vUv;
  out vec4 outC;
  float viewRange(float z) {
    return uSolarClip.x / mix(1., uSolarClip.x / uSolarClip.y, z);
  }
  float guide(float z) { return log2(viewRange(z)); }
  float similarity(float a, float b) {
    float t = max(0., 1. - 2. * abs(a-b));
    return t*t;
  }
  vec3 normalizedLight(vec4 sum) {
    return sum.rgb / max(sum.a, .00001);
  }
`;

// A tiny solar footprint, independent of the bloom toggle. The sky writes
// 1-transmission to HDR alpha. Solid silhouettes (including MSAA coverage)
// and the cloud layers thus share one occultation signal.
export const solarDisc = /* glsl */ `
  uniform sampler2D tDrawn;
  uniform vec3 uSunUv;
  uniform vec2 uSize;
  uniform bool uHasSky;
  out vec4 outC;
  void main() {
    vec2 aspect = vec2(uSize.x/uSize.y, 1.);
    vec2 edge = min(uSunUv.xy, 1.-uSunUv.xy)*aspect;
    float disc = smoothstep(-.046, .046, min(edge.x,edge.y));
    float cover = 0.;
    if (uHasSky) {
      vec2 p = clamp(uSunUv.xy, 0., 1.);
      // Equal-area spiral over the disc. No mip generation or readback.
      vec2 d = vec2(.014, 0.);
      for (int i = 0; i < 32; i++) {
        vec2 q = d * sqrt((float(i)+.5)/32.) / aspect;
        cover += clamp(textureLod(tDrawn, p+q, 0.).a, 0., 1.);
        d = mat2(-.737369,.675490,-.675490,-.737369)*d;
      }
    }
    outC = vec4(disc * (1.-cover/32.), 0., 0., 1.);
  }
`;

export const sunScatter = /* glsl */ `
  ${depthGuide}
  uniform sampler2D tDrawn, tSolar, tNoise;
  uniform vec3 uSunUv;
  uniform vec2 uSize;
  uniform bool uHasSky;
  void main() {
    float range = viewRange(textureLod(tDepth,vUv,0.).r);
    float disc = texelFetch(tSolar,ivec2(0),0).r;
    float ray = 0.;
    if (disc > 0.) {
      vec2 delta = uSunUv.xy-vUv;
      float lengthUv = length(delta * vec2(uSize.x/uSize.y,1.));
      ivec2 cell = ivec2(gl_FragCoord.xy) % textureSize(tNoise,0);
      float j = (texelFetch(tNoise,cell,0).r * 255. + .5) / 256.;
      // Start beside the source. Equal spacing lets every step reuse the
      // same optical falloff, including the short off-screen part of a ray.
      float spacing = lengthUv * (3.2/24.);
      float weight = exp(-spacing*(1.-j)), decay = exp(-spacing);
      float sum = 0.;
      for (int i = 23; i >= 0; --i) {
        vec2 uv = vUv + delta * ((float(i)+j)/24.);
        if (all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))) {
          float z = textureLod(tDepth,uv,0.).r;
          if (z >= .9999999) {
            float gap = uHasSky ? clamp(1.-textureLod(tDrawn,uv,0.).a,0.,1.) : 1.;
            sum += gap * weight;
          }
        }
        weight *= decay;
      }
      // Integrate only up to the first solid surface on the viewing ray.
      float path = 1.-exp(-range*.027);
      ray = (sum/24.) * disc * path;
    }
    outC = vec4(ray, log2(range), 0., 1.);
  }
`;

// Threshold each HDR texel before reduction so a fine cyan inscription or a
// wet cobble can contribute even when the rest of its 2x2 footprint is dark.
export const extractGlow = /* glsl */ `
  ${depthGuide}
  uniform sampler2D tDrawn;
  uniform vec2 uBloom;
  vec4 pigment(ivec2 p) {
    vec3 c = max(texelFetch(tDrawn,p,0).rgb,vec3(0.));
    return vec4(c,max(c.r,max(c.g,c.b)));
  }
  vec4 highlight(ivec2 p, vec4 sampleColor, float ref) {
    float w = similarity(ref,guide(texelFetch(tDepth,p,0).r));
    vec3 c = sampleColor.rgb;
    float peak = sampleColor.a;
    float bright = peak-uBloom.x;
    float knee = clamp(bright+.32,0.,.64);
    float v = max(bright,knee*knee/1.28);
    // Bound very hot sparks, preserving the chromaticity of coloured light.
    return vec4(c * (v / max(peak,.0001)) * (w / (1.+.12*v)),w);
  }
  void main() {
    float ref = guide(textureLod(tDepth,vUv,0.).r);
    ivec2 size = textureSize(tDrawn,0);
    ivec2 p = ivec2(floor(vUv * vec2(size)-.5));
    ivec2 lo = clamp(p,ivec2(0),size-1), hi = clamp(p+1,ivec2(0),size-1);
    ivec2 east = ivec2(hi.x,lo.y), north = ivec2(lo.x,hi.y);
    vec4 a = pigment(lo), b = pigment(east), c = pigment(north), d = pigment(hi);
    // Below the soft knee each numerator is exactly zero. Keep the guide
    // for later passes, but skip four depth reads and four logarithms.
    // A single hot texel still needs all four weights in the denominator.
    float brightest = max(max(a.a,b.a),max(c.a,d.a));
    if ((brightest-uBloom.x)+.32 <= 0.) {
      outC = vec4(0.,0.,0.,ref);
      return;
    }
    vec4 sum = highlight(lo,a,ref) + highlight(east,b,ref)
             + highlight(north,c,ref) + highlight(hi,d,ref);
    outC = vec4(normalizedLight(sum),ref);
  }
`;

export const kawase = /* glsl */ `
  ${depthGuide}
  uniform sampler2D tLayer;
  vec4 tap(vec2 p, float ref) {
    ivec2 q = clamp(ivec2(floor(p)),ivec2(0),textureSize(tLayer,0)-1);
    vec4 c = texelFetch(tLayer,q,0);
    return vec4(c.rgb,1.) * similarity(c.a,ref);
  }
  vec4 diagonals(vec2 p, float radius, float ref) {
    vec2 d = vec2(radius,-radius);
    return tap(p+d.xx,ref) + tap(p+d.xy,ref) + tap(p+d.yx,ref) + tap(p+d.yy,ref);
  }
  void main() {
    float ref = guide(textureLod(tDepth,vUv,0.).r);
    vec2 p = vUv * vec2(textureSize(tLayer,0));
    // Split the centre of the down filter into four guided texels. The up
    // filter alternates axial and twice-weighted diagonal taps.
    vec4 inner = diagonals(p,.5,ref);
    #ifdef KAWASE_UP
      vec2 d = vec2(1.,0.);
      vec4 sum = 2.*inner + tap(p+d.xy,ref) + tap(p-d.xy,ref)
                           + tap(p+d.yx,ref) + tap(p-d.yx,ref);
    #else
      vec4 sum = inner + diagonals(p,1.5,ref);
    #endif
    outC = vec4(normalizedLight(sum),ref);
  }
`;

export const filmOutput = /* glsl */ `
  ${depthGuide}
  #include <tonemapping_pars_fragment>
  uniform sampler2D tDrawn, tGlow, tRays;
  uniform vec3 uSunUv, uSunCol;
  uniform bool uGlow;
  uniform float uVibrance, uCourtDay;
  uniform vec2 uBloom;
  #ifdef RESOLVE_CONTOURS
    ${edgeResolve}
  #endif

  vec4 gatherLight(sampler2D layer, ivec2 p, float ref, float w, bool rays) {
    vec4 c = texelFetch(layer,clamp(p,ivec2(0),textureSize(layer,0)-1),0);
    return vec4(c.rgb,1.) * (w * similarity(rays ? c.g : c.a,ref));
  }
  vec3 upsample(sampler2D layer, float ref, bool rays) {
    vec2 p = vUv * vec2(textureSize(layer,0)) - .5;
    ivec2 base = ivec2(floor(p));
    vec2 f = fract(p), inv = 1.-f;
    vec4 sum = gatherLight(layer,base,ref,inv.x*inv.y,rays)
             + gatherLight(layer,base+ivec2(1,0),ref,f.x*inv.y,rays)
             + gatherLight(layer,base+ivec2(0,1),ref,inv.x*f.y,rays)
             + gatherLight(layer,base+ivec2(1,1),ref,f.x*f.y,rays);
    // With no matching neighbour the local effect is zero, never the
    // background value from behind a subpixel twig or railing.
    return normalizedLight(sum);
  }
  void main() {
    vec3 c = textureLod(tDrawn,vUv,0.).rgb;
    #ifdef RESOLVE_CONTOURS
      c = resolveContour(vUv,c);
    #endif
    if (uGlow || uSunUv.z > 0.) {
      float ref = guide(textureLod(tDepth,vUv,0.).r);
      if (uGlow) c += upsample(tGlow,ref,false) * uBloom.y;
      if (uSunUv.z > 0.) c += uSunCol * (upsample(tRays,ref,true).r * uSunUv.z);
    }
    // Three's AgX maps linear sRGB via Rec.2020. Restore pigment separation
    // only as far as the display gamut permits, leaving cloud rims distinct.
    vec2 uv = vUv-.5;
    float r2 = dot(uv,uv);
    c = AgXToneMapping(max(c,vec3(0.)) * (1.28 - .36*r2*r2));
    float l = dot(c,vec3(.2126,.7152,.0722));
    float lo = min(c.r,min(c.g,c.b)), hi = max(c.r,max(c.g,c.b));
    float room = min(lo/(l-lo+.00001),(1.-hi)/(hi-l+.00001));
    // Vivid midtones in a single resolve pass. Protect the cool shadows of
    // skin, near-neutrals, cloud whites and the darkest folds of a coat.
    float restore = min(.34,.96*room);
    float chroma = hi-lo;
    float body = smoothstep(.006,.087,l)*(1.-smoothstep(.61,.986,l));
    float pigment = smoothstep(.008,.056,chroma)*body;
    float warm = smoothstep(.014,.095,c.r-c.b)*
      (1.-smoothstep(.047,.155,abs(c.g-c.b-.43*(c.r-c.b))));
    float weak = 1.-smoothstep(.28,.94,chroma/(hi+.0001));
    float gain = uVibrance*pigment*(.13+.58*weak)*(1.-.74*warm);
    float extra = min(gain,max(0.,.96*room-restore));
    float peak = hi+(hi-l)*(restore+extra);
    float lift = min(.094*uVibrance*pigment*(1.-.7*warm),max(0.,(.991-peak)/(peak+.001)));
    c = (c+(c-l)*(restore+extra))*(1.+lift);
    // Reflected rose light tends to make the sunlit architecture one tone.
    // A gentle S-curve separates the tracery from the porcelain. Both ends
    // are fixed, so fine glints and the deep blue folds keep their detail.
    if (uCourtDay > .001) {
      vec3 pastel=clamp(c,0.,1.);
      float lum=dot(pastel,vec3(.2126,.7152,.0722));
      vec3 curve=pastel*(1.-pastel)*(pastel-.57);
      c+=uCourtDay*((.78-.33*warm)*curve + .095*(1.-warm)*(pastel-lum));
    }
    c += vec3(.001,.002,.004) * (1.-smoothstep(0.,.22,l));
    outC = linearToOutputTexel(vec4(clamp(c,0.,1.),1.));
  }
`;
