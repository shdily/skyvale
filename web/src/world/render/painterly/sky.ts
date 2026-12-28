// Small Magic v2.2.1 meadow/world.js:318–350. MIT, Copyright (c) 2026 Patch.
// Clear weather uses a single layer of sculpted cumulus. The upper wisps
// and moving lower deck build up as the weather changes.
import * as THREE from 'three';
import { painterlyAir } from './air';
import { cloudAtlas } from './cumulus';
import type { WorldLook } from '../look';

const clearSky = {
  zenith: new THREE.Color('#3478d0'), horizon: new THREE.Color('#bceaff'),
  cloud: new THREE.Color('#fffdf6').multiplyScalar(1.45),
  middle: new THREE.Color('#e9f6ff'), shade: new THREE.Color('#a8ccfa'),
};
const weatherMid = new THREE.Color();

export function applyPainterlySkyLook(material: THREE.ShaderMaterial, look: WorldLook) {
  const u = material.uniforms;
  // Dawn has clear-day cloud coverage. Its low-sun weight reaches .23
  // before a rain or snow belt blends in. Use the clock's palette there
  // without increasing cloud density or introducing a hard time switch.
  const cover = THREE.MathUtils.smoothstep(look.cloudCoverage, .36, .56);
  const lowSun = THREE.MathUtils.smoothstep(look.cloudLayers.x, 0, .23);
  const blend = cover + (1-cover)*lowSun;
  u.uZenith.value.copy(clearSky.zenith).lerp(look.skyZenith, blend);
  u.uHorizon.value.copy(clearSky.horizon).lerp(look.skyHorizon, blend);
  u.uCloud.value.copy(clearSky.cloud).lerp(look.cloudTint, blend);
  u.uCloudShade.value.copy(clearSky.shade).lerp(look.cloudShade, blend);
  weatherMid.copy(look.cloudTint).lerp(look.cloudShade, 0.5);
  u.uCloudMid.value.copy(clearSky.middle).lerp(weatherMid, blend);
  u.uSunDir.value.copy(look.sunDir);
  u.uLayers.value.copy(look.cloudLayers);
  u.uMoonlight.value=look.moonlight;
}

export function createPainterlySkyMaterial(look: WorldLook) {
  const bank = cloudAtlas();
  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false,
    uniforms: {
      uMoonlight: {value:0}, uCloudAtlas: {value: bank}, uTime: {value: 0}, uSunDir: {value: new THREE.Vector3()}, uLightningFlash: {value: 0},
      uStrike: {value: new THREE.Vector3(0, 1, 0)}, uLayers: {value: new THREE.Vector4(0, 0, 0, 0)},
      // Keep the rig's offset slot for existing scene updates. The new wind
      // integral belongs to the world and is shared with the ground pass.
      uWindOffset: {value: new THREE.Vector3()}, uCloudDrift: painterlyAir().uniforms.uCloudDrift,
      uZenith: {value: new THREE.Color()}, uHorizon: {value: new THREE.Color()},
      uCloud: {value: new THREE.Color()}, uCloudMid: {value: new THREE.Color()}, uCloudShade: {value: new THREE.Color()},
    },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        // The sun and cloud directions are at infinity. Keep the dome centred
        // on each eye, including the reflected camera, as the player travels.
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        // The game cameras can have a far plane nearer than the sky sphere.
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
varying vec3 vDir; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uCloud; uniform vec3 uCloudMid; uniform vec3 uCloudShade; uniform float uLightningFlash;
uniform sampler2D uCloudAtlas;
uniform vec3 uStrike;
uniform vec4 uLayers;
uniform vec2 uCloudDrift;
uniform float uMoonlight;
// Peak-normalised Henyey–Greenstein approximation to the forward Mie lobe.
// g=.75 gives 2g/(1-g)^2=24. The denominator remains finite on the sun.
float miePhase(float mu) {
  float k = 1./(1.+24.*(1.-clamp(mu,-1.,1.)));
  return k*sqrt(k);
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
// Sample the strokes on a cylinder. Projecting two horizontal directions
// onto one oblique plane used to collapse both axes to a line in the west.
// Wrap the lattice, including the neighbours across the last meridian.
float bankNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 t = fract(p);
  t = t*t*(3.-2.*t);
  // Find the period from the cell centre. Some mobile compilers lower
  // mod to a reciprocal multiply, rounding the last vertex to period.
  float x = floor(i.x - floor((i.x+.5)/period)*period + .5);
  vec2 xs = vec2(x, x+1. >= period ? 0. : x+1.);
  vec2 a = vec2(h2(vec2(xs.x,i.y)),h2(vec2(xs.y,i.y)));
  vec2 b = vec2(h2(vec2(xs.x,i.y+1.)),h2(vec2(xs.y,i.y+1.)));
  vec2 pair = mix(a,b,t.y);
  return mix(pair.x,pair.y,t.x)-.5;
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
// how much cloud there is one way: heaped clouds with level bottoms, bigger and closer together toward the horizon
// Break up the silhouette on two scales. Use the same advection as the
// parent cloud so the smaller curls travel with it, including in rain.
float fringe(vec2 p) {
  vec2 q = mat2(.8,.6,-.6,.8)*p;
  float tuft = n2(q * vec2(19.,29.));
  float grain = n2(q * vec2(52.,91.) + tuft);
  return .048*(tuft-.5) + .019*(grain-.5);
}
float cloud(vec3 d) {
  if (d.y <= -0.03) return 0.0;
  vec2 p = d.xz / (d.y + 0.2) * 1.35 - uCloudDrift*.0065;
  // Bend the high deck in broad sweeps. Fine curls follow the same mass.
  float curl = fbm(p * 2.35);
  float m = fbm(p * .9 + 3. + vec2(.34,-.24)*(curl-.5)) + .16*curl + .03;
  // Retain the unsaturated thickness for modelling the sunlit lobes.
  return m * smoothstep(-0.03, 0.042, d.y);
}
// The upper wind shears ice crystals out into narrow streaks. The denser
// lower layer has its own velocity and projects onto a lower cloud base.
float lowerDeck(vec3 d, vec2 drift) {
  vec2 p = d.xz / (max(0.0, d.y) + 0.31) + drift;
  vec2 stretch = vec2(1.0 - 0.38 * uLayers.y, 1.0 + 0.65 * uLayers.z);
  float mass = fbm(p * stretch + 19.7);
  float billow = n2(p * 5.6 + vec2(mass * 1.6, 4.1));
  return mass + 0.19 * billow;
}
vec3 cloudPaint(float light, float under) {
  vec3 cc = mix(uCloudShade, uCloudMid, smoothstep(0.15, 0.5, light));
  cc = mix(cc, uCloud, smoothstep(0.5, 0.85, light));
  return mix(cc, uCloudShade * 0.9, under * 0.5);
}
// Ice crystals are pulled along a wind direction. A wide plume, broken
// brush strokes and the finest sunlit filaments share the same curved spine.
// All frequencies wrap at the meridian. Fade subpixel strands, especially
// in the virtual camera below the lake, without defocusing the whole cloud.
vec2 maresTails(float heading, float up, float footprint) {
  float theta = heading * 6.28318531;
  float bow = bankNoise(vec2(heading*7.,up*3.),7.);
  float flow = up + .071*sin(3.*theta+.54) + .022*sin(6.*theta-.39) + .052*bow;
  vec2 wind = vec2(heading,flow);
  float plume = bankNoise(wind*vec2(13.,8.)+.22*bow,13.);
  float tuft = bankNoise(wind*vec2(28.,18.)+.32*plume,28.);
  float bend = .018*tuft+.008*plume;
  wind.y += bend;
  float barb = bankNoise(wind*vec2(39.,48.)+tuft*.35,39.);
  float knot = bankNoise(wind*vec2(105.,37.)+vec2(barb,tuft)*.54,105.);
  wind.y += knot*.0054;
  float silk = bankNoise(wind*vec2(79.,125.)+barb*.41,79.);
  float tip = bankNoise(wind*vec2(188.,256.)+silk*.59,188.)
            * (1.-smoothstep(.0018,.0044,footprint));
  float field = plume+.47*tuft+.26*barb+.20*knot;
  float body = smoothstep(.12,.615,field+.19*silk+.082*tip);
  float strand = smoothstep(.023,.44,.48*barb+.57*silk+.47*tip+.24*knot);
  float feather = smoothstep(.08,.46,field+.18*tip)*strand;
  return vec2(body,feather);
}
// A fixed great circle stays continuous through the azimuth seam. Its colour
// and dust are evaluated on the sphere. Clouds keep their own drift and
// extinguish the star river and the moon at the same optical depth.
vec3 moonVault(vec3 d,float up,float sun,float wet,float snow,float px){
  vec3 horizon=mix(vec3(.095,.23,.442),vec3(.039,.081,.19),wet);
  vec3 colour=mix(horizon,vec3(.013,.067,.203),smoothstep(0.,.248,up));
  colour=mix(colour,vec3(.004,.012,.071),smoothstep(.168,.735,up));
  vec3 N=normalize(vec3(.7,-.564,-.354));
  float along=dot(d,N);
  vec2 arc=vec2(dot(d,vec3(.435,0.,.907)),dot(d,vec3(.485,.82,-.262)));
  float sky=smoothstep(.025,.226,up);
  float swell=n2(arc*6.3+4.*along);
  float a=abs(along+.051*(swell-.5));
  float dust=n2(arc*40.+vec2(3.7,along*47.));
  float band=1.-smoothstep(.012,.218,a);
  float curl=1.-smoothstep(.006,.073,a+.021*(dust-.5));
  colour+=mix(vec3(.018,.108,.21),vec3(.23,.064,.156),swell)
    *sky*(1.-.93*wet)*(.69*band+curl*(.45+swell))*(.4+.6*dust);
  // A faint sea-green ribbon over the clear sky becomes a full polar
  // curtain in the snow belt. It stays behind even a partial cloud bank.
  float aurora = snow + .6*(1.-wet)*smoothstep(.07,.51,abs(d.x+.28*d.z));
  if(aurora>.002){
    float wave=.357+.06*sin(4.4*d.x+1.8*d.z+uTime*.112)+.038*sin(9.*d.z-uTime*.081);
    float folds=n2(d.xz*vec2(38.,18.)+uTime*.041);
    wave+=.034*(folds-.5);
    float veil=smoothstep(wave-.021,wave+.029,up)*(1.-smoothstep(wave,wave+.261,up));
    float rays=.2+.56*folds+.31*n2(d.xz*vec2(142.,74.)-.044*uTime);
    colour+=mix(vec3(.012,.42,.319),vec3(.142,.042,.22),smoothstep(wave,wave+.22,up))*aurora*rays*veil;
  }
  float r=sqrt(max(.0,2.*(1.-sun)));
  float moon=1.-smoothstep(.037-.73*px,.037+.73*px,r);
  if(r<.4){
    vec3 east=normalize(cross(uSunDir,vec3(0.,1.,0.)));
    vec2 p=vec2(dot(d,east),dot(d,cross(east,uSunDir)))/.037;
    float basin=n2(p*3.2+5.1)+.32*n2(p*7.);
    float maria=.18*smoothstep(.47,.871,basin);
    float halo=.072*exp(-r*11.)+.17*exp(-abs(r-.036)*54.);
    colour+=vec3(.313,.584,1.)*halo;
    vec3 moonColour=mix(vec3(.69,.942,1.27),vec3(1.48,1.57,1.44),smoothstep(-.9,.4,p.x+.28*p.y));
    colour=mix(colour,moonColour*(1.-maria),moon*(1.-.97*wet));
  }
  return colour;
}
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0), toSun = clamp(dot(d, uSunDir), 0.0, 1.0);
  float sunset = uLayers.x, rain = uLayers.y, snow = uLayers.z, storm = uLayers.w;
  float overcast = rain + snow + storm;
  vec3 tangent = uSunDir - d * dot(uSunDir, d);
  vec3 toS = tangent / max(length(tangent), 1e-5);
  // Morning haze lifts into cerulean above the last ridge.
  // Hermite slopes meet at the horizon, including below it in reflections.
  float clearDay = max(0.,1.-sunset-overcast);
  float lift = smoothstep(0.,.188,up);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  vec3 day = mix(uHorizon,vec3(.149,.564,1.055),lift);
  day = mix(day,vec3(.056,.297,.864),smoothstep(.146,.552,up));
  day = mix(day,uZenith,smoothstep(.4,.972,up));
  day += vec3(.219,.105,.038)*pow(toSun,8.);
  col = mix(col,day,clearDay);
  // Light from the snowfield returns to the cloud ceiling. Rain keeps a
  // deeper blue opening, while the storm retains its dark violet backdrop.
  col = mix(col, mix(vec3(.45,.62,.82),vec3(.063,.147,.318),smoothstep(.06,.73,up)),snow*.86);
  col = mix(col, mix(vec3(.248,.428,.605),vec3(.018,.057,.139),smoothstep(.05,.76,up)),rain*.72);
  // The cool side remains blue when the low sun backlights the opposite bank.
  float towards = pow(toSun,4.);
  vec3 gold = mix(vec3(.941,.303,.374),vec3(1.72,.775,.316),towards);
  vec3 evening = mix(uHorizon,gold,smoothstep(0.,.093,up));
  evening = mix(evening,mix(vec3(.224,.125,.423),vec3(.985,.248,.325),towards),smoothstep(.06,.268,up));
  evening = mix(evening,vec3(.051,.085,.353),smoothstep(.191,.483,up));
  evening = mix(evening,vec3(.016,.037,.164),smoothstep(.418,.81,up));
  col = mix(col,evening,sunset);
  float disk = max(0.,1.-overcast);
  float mie = miePhase(dot(d,uSunDir))*disk*(1.-uMoonlight);
  vec3 silverBeam = mix(vec3(1.,.986,.95),vec3(1.37,.79,.395),sunset)*mie;
  // A low sun has a distinct amber limb. Keep its disc separate from
  // forward-scattered light so it can pass behind the moving cloud decks.
  float limb = max(1e-5, fwidth(toSun));
  float orb = smoothstep(.99954-limb,.99966+limb,toSun);
  vec3 dusk = mix(col,vec3(1.,.49,.235),pow(toSun,6.)*.103);
  dusk += vec3(1.,.598,.283)*(.62*pow(toSun,52.)+1.06*pow(toSun,645.));
  dusk += vec3(5.2,3.97,2.05)*orb;
  col = mix(col, vec3(1.0, 0.93, 0.8), pow(toSun, 8.0) * 0.14 * disk);
  float noonDisc = smoothstep(.99962-limb,.99971+limb,toSun);
  col += vec3(1.0, 0.94, 0.8) * (6.2*noonDisc + 1.22*pow(toSun,830.) + .49*pow(toSun,60.)) * disk;
  col = mix(col,dusk,sunset)+.32*silverBeam;
  vec3 daylight=col;
  // High ice rides a faster current. The heading is periodic and the
  // strokes break up at both ends, with a clear gap above the lower deck.
  float azimuth = atan(d.z,d.x+.000001)*.159154943 + .5;
  float spin = dot(uCloudDrift,vec2(.86,.5))*.00316;
  float heading = fract(azimuth + spin*.314);
  float footprint = max(length(dFdx(d)),length(dFdy(d)));
  // Keep the spaces between fair-weather towers clear. Blend in all
  // secondary decks continuously when crossing a regional weather boundary.
  float veil = smoothstep(.001,.82,overcast+sunset);
  // Retain the high filaments above clear valleys. The expensive middle
  // and low overcast fields still disappear entirely when the sky clears.
  float transmission = 1.;
  float highCover = smoothstep(.163+.066*clearDay,.388+.073*clearDay,up)*(1.-smoothstep(.715,.939,up));
  if (highCover > 0.) {
    vec2 plume = maresTails(heading,up,footprint)*highCover*(1.-.27*clearDay);
    vec3 vapour = mix(mix(uCloudMid,uCloud,.23),mix(vec3(.377,.088,.373),vec3(.923,.179,.31),towards),sunset);
    vec3 silver = mix(vec3(1.04,1.07,1.22),mix(vec3(1.13,.191,.349),vec3(1.95,.597,.31),towards),sunset);
    float veilBody = plume.x*(.07+.16*clearDay+.135*sunset+.16*snow);
    float veilTip = plume.y*(.36+.15*clearDay)*disk;
    col = mix(col,vapour,veilBody);
    col = mix(col,silver+.36*silverBeam,veilTip);
    transmission *= (1.-veilBody)*(1.-veilTip);
  }
  // clouds, painted in three tones: lit where they face the sun, rose in their bodies, blue underneath
  float massMain = veil > 0. ? cloud(d) : 0.;
  vec2 gust = d.xz/(up+.2)*1.35 - uCloudDrift*.0065;
  float face = massMain;
  if(massMain>.55) face += fringe(gust);
  // Leave openings between the high cloud field and the lower towers.
  float floorLift = (.079+.027*smoothstep(.3,.68,up))*(1.-overcast)*(1.-.33*sunset);
  floorLift+=.036*clearDay;
  float coverageWidth = min(.016, .5*fwidth(face));
  float c = smoothstep(.609-coverageWidth,.668+coverageWidth,face-floorLift) * smoothstep(.0,.076,up);
  c *= veil*mix(.14+.81*smoothstep(.28,.76,up),1.,overcast)*(1.-.38*clearDay);
  vec3 rimLight = mix(uCloud,mix(vec3(1.4,.22,.239),vec3(2.3,.997,.34),towards),sunset);
  if (c > 0.) {
    float facing = cloud(normalize(d + toS * .041));
    float base = cloud(normalize(d - vec3(0., .056, 0.)));
    float slope = face-facing;
    float depth = smoothstep(.629,.853,massMain);
    float belly = smoothstep(-.046,.092,base-massMain+.065*depth);
    float light = .64 + slope*3.3 - .21*depth - .28*belly;
    float tier = .10 + .44*smoothstep(.20,.42,light) + .41*smoothstep(.48,.71,light);
    vec3 cc = cloudPaint(tier,belly*.69);
    vec3 shade = mix(vec3(.142,.074,.247),uCloudShade,.28);
    cc = mix(cc,shade,sunset*(1.-smoothstep(.16,.49,light))*.78);
    cc = mix(cc,vec3(.97,.245,.305),.46*sunset*smoothstep(.17,.42,light)*(1.-smoothstep(.43,.67,light)));
    float edge = smoothstep(.014,.095,slope)*(1.-smoothstep(.65,.789,massMain));
    cc = mix(cc,rimLight,edge*(.97-.51*overcast));
    float lip = (1.-smoothstep(.65,.683,face))*smoothstep(-.012,.073,slope);
    cc = mix(cc,rimLight*1.4,lip*(1.-.65*overcast));
    float split = smoothstep(.28,.71,light+.45*(massMain-.66));
    cc = mix(cc,vec3(.094,.059,.29),sunset*(1.-tier)*.68);
    cc = mix(cc,vec3(1.47,.298,.31),sunset*split*(1.-edge)*.44);
    cc = mix(cc,mix(vec3(.152,.244,.463),vec3(.812,.877,1.02),tier),snow*.82);
    cc = mix(cc,mix(vec3(.041,.098,.204),vec3(.41,.588,.735),tier),rain*.58);
    cc += silverBeam*(.72*edge+1.1*lip);
    col = mix(col,cc,c*.975);
    transmission *= 1.-.975*c;
  }
  // The azimuth wraps once. Warping follows the same rotation as the
  // bank, so curls meet across the seam and follow their parent tower.
  float cloudCover = 0.;
  if (up > .02 && up < .82) {
    // Changing the wind multiplier on the *elapsed* clock used to move
    // whole banks across the sky on entering a rain belt late in a session.
    // Open on the sunward shoulder of the second tower. As the bank
    // drifts past the sun, its translucent curls break up the light.
    float angle = fract(azimuth + .020 + spin*.159154943);
    // Elevation is measured in the world sky, not relative to the camera's
    // pitch or altitude. Keep a blue opening above the distant ridgelines.
    // The sunset atlas is already lifted, and wet decks stay a little lower.
    float baseLift = .115*clearDay + .046*overcast + .018*sunset;
    float elevation = up - baseLift;
    vec2 band = vec2(angle,elevation);
    float curl = bankNoise(band*vec2(37.,10.)+2.4,37.);
    vec2 brush = band*vec2(113.,28.)+vec2(1.46,-1.11)*curl;
    float chip = bankNoise(brush,113.);
    float h = elevation*(1.42 + .48*rain - .16*storm) - .118*sunset;
    float flake = bankNoise(brush*2.+chip,226.);
    float warp = .007*flake+.002*bankNoise(brush*5.+chip,565.);
    vec2 ripple = vec2(.005*curl+.002*chip+.25*warp,.033*curl+.015*chip+warp);
    vec2 offset = vec2(.012*elevation,h-.012) + ripple*(1.-.115*clearDay);
    vec2 uv = vec2(angle,0.) + offset;
    // Differentiate the local tangent, never the wrapped azimuth. A jump
    // from one to zero otherwise selects the coarsest mip for a whole seam.
    vec2 az = vec2(-d.z,d.x)*(.159154943/dot(d.xz,d.xz));
    vec2 gradX = vec2(dot(az,dFdx(d.xz)),0.) + dFdx(offset);
    vec2 gradY = vec2(dot(az,dFdy(d.xz)),0.) + dFdy(offset);
    // Reproject the existing thickness atlas along a distant, low bank.
    // A second winding and a different shear break up repeated outlines
    // while the first bank still hides the sun in the same direction.
    if(clearDay>.001 && up<.4){
      vec2 farUV = vec2(2.*angle+.19,3.1*(up-.046)) + ripple;
      vec2 scale = vec2(2.,2.18);
      vec4 distant = textureGrad(uCloudAtlas,farUV,gradX*scale,gradY*scale);
      float silver = smoothstep(.14,.79,distant.b+.09*chip-.21*distant.a);
      vec3 colour = mix(vec3(.397,.669,1.024),vec3(1.33,1.30,1.25),silver);
      colour += .72*silverBeam*silver*(1.-smoothstep(.14,.41,distant.r));
      float opacity = .72*clearDay*smoothstep(.065,.33,distant.r)*(1.-smoothstep(.33,.4,up));
      col = mix(col,colour,opacity);
      transmission *= 1.-opacity;
    }
    vec4 bank = textureGrad(uCloudAtlas,uv,gradX,gradY);
    float fibres = bankNoise(brush*vec2(3.,3.8)+chip,339.);
    float stroke = bankNoise(brush*vec2(6.,8.6)+vec2(chip,flake)*1.7,678.);
    float detail = .12*chip + .066*fibres + .045*flake + .028*stroke;
    float optical = bank.r + detail*smoothstep(.012,.126,bank.r);
    float feather = clamp(.56*fwidth(optical),.031,.079);
    cloudCover = smoothstep(.113-feather,.113+feather,optical)*smoothstep(.02,.118,elevation)
      *(1.-smoothstep(.70,.82,up));
    if (cloudCover > 0.) {
      vec3 side = normalize(vec3(-d.z,0.,d.x));
      vec3 rise = cross(side,d);
      vec2 sun = vec2(dot(side,uSunDir),dot(rise,uSunDir));
      vec2 normal = bank.gb*2.-1.;
      // The atlas stores the projected normal of the nearest surface. Its
      // third component points back towards the eye. A thick backlit dome
      // should turn away from direct light even if its projected slope is 0.
      float front = sqrt(max(0.,1.-dot(normal,normal)));
      float facing = dot(normal,sun) - .38*front*dot(d,uSunDir);
      // Follow the solar tangent across the density map. A high lobe
      // shadows the next fold; a thin shoulder can still transmit light.
      // The upward term represents skylight even along the solar axis.
      vec2 stepToLight = (sun + vec2(0.,.26))*vec2(.0087,.065);
      float ahead = textureGrad(uCloudAtlas,uv+stepToLight,gradX,gradY).r;
      // Beer transmission across the visible lobe and the lobe sunward of
      // it. The eye path below is separate from this directional light path.
      float beam = exp2(-3.6*max(.0,mix(ahead,optical,.44)));
      float recess = smoothstep(.035,.41,ahead-bank.r);
      float crown = smoothstep(.068,.43,bank.r-ahead);
      float body = smoothstep(.09,.83,bank.r);
      float shelf = smoothstep(.10,.61,-normal.y);
      float occlusion = clamp(bank.a*(.59+.23*body)+.36*recess+.16*shelf,0.,1.);
      float turn = .35*fibres+.52*chip+.21*stroke;
      float bounce = smoothstep(-.29,.38,normal.y+.45*chip+.31*curl+.08*fibres);
      float light = .467+.38*facing+.168*crown-.347*occlusion-.11*body+.17*turn+.067*flake+.143*bounce+.124*beam;
      // Cut the illumination into shadow, bounced blue, pearl and sunlight.
      // A single broken transition on each shoulder keeps adjacent lobes
      // distinct without tracing a dark outline around every small curl.
      float reflected = smoothstep(.025,.206,light);
      float pearl = smoothstep(.174,.324,light);
      float direct = smoothstep(.384,.614,light);
      float cut = .08+.26*reflected+.31*pearl+.31*direct;
      vec3 ink = cloudPaint(cut,.56*occlusion);
      // Skylight wraps around each dome, even opposite the sun. The broad
      // planes stay pearl white after the HDR output transform, with cool
      // reflected light confined to the underside and the deeper folds.
      float lowBounce = .061*(1.-smoothstep(.137,.348,elevation));
      float roundness = .575 + lowBounce + .43*normal.y + .25*facing
        + .18*crown - .435*occlusion - .14*recess + .17*turn + .092*beam;
      vec3 bounceBlue = mix(vec3(.294,.471,.837),vec3(.744,.938,1.18),
        smoothstep(-.193,.354,roundness));
      vec3 shell = mix(vec3(1.16,1.18,1.23),vec3(1.59,1.51,1.36),
        smoothstep(.545,1.13,roundness));
      vec3 noon = mix(bounceBlue,shell,smoothstep(.247,.565,roundness));
      ink = mix(ink,noon,clearDay);
      vec3 violet = mix(vec3(.099,.065,.225),vec3(.398,.132,.315),reflected);
      vec3 blush = mix(vec3(.752,.183,.357),vec3(1.25,.387,.311),towards);
      vec3 honey = mix(vec3(1.43,.458,.267),vec3(2.09,.974,.409),towards);
      vec3 amber = mix(violet,mix(blush,honey,direct),pearl);
      ink = mix(ink,amber,.91*sunset);
      ink = mix(ink,vec3(.137,.192,.314),rain*occlusion*.34);
      ink = mix(ink,noon,snow*.42);
      // Narrow rims on the outer silhouette and the upper shoulder of
      // overlapping lobes. Keep the underside cool under thick towers.
      float transmissionEdge = 1.-smoothstep(.105,.35,optical);
      float outer = transmissionEdge * smoothstep(-.13,.37,facing+.21*toSun);
      float lip = smoothstep(.13,.36,light)*(1.-smoothstep(.36,.57,light));
      float shoulder = lip*crown*smoothstep(.073,.273,normal.y+.35*turn);
      float broken = smoothstep(.1,.69,.56+.32*curl+.39*turn+.17*flake);
      float edge = max(outer*(1.-.92*shelf),.62*shoulder)*(.46+.54*broken);
      vec3 rim = mix(rimLight,vec3(1.82,1.80,1.76),clearDay*(.2+.8*towards));
      ink = mix(ink,rim*(1.12+.16*toSun),edge*(1.-.65*overcast));
      float glint = (1.-smoothstep(.14,.224,optical))*smoothstep(.019,.33,facing+.10*towards);
      ink = mix(ink,mix(vec3(2.06,1.97,1.89),vec3(2.62,1.40,.608),sunset),glint*disk);
      // Forward scattering lights the translucent edge even directly in
      // front of the disc, where the projected solar tangent disappears.
      float gauze = transmissionEdge*(.61+.39*broken)*(1.-.65*shelf);
      ink += silverBeam * (1.72*gauze+.53*shoulder) * (.34+.66*beam);
      ink = mix(ink, uHorizon, .24*(1.-smoothstep(.03,.20,up)));
      float scatter = 1.-exp2(-11.*max(0.,optical));
      float opacity = cloudCover*mix(.46+.535*scatter-.35*overcast,.28+.72*scatter,clearDay);
      transmission *= 1.-opacity;
      col = mix(col,ink,opacity);
    }
  }
  if (up > 0.0 && veil > 0.) {
    vec2 drift = -uCloudDrift*.0136;
    float mass = lowerDeck(d, drift);
    float edge = .862 - .102*overcast + .046*sunset + .068*clearDay - dot(uLayers, vec4(0.053, 0.29, 0.31, 0.38));
    float billow = mass;
    if(mass>edge-.06) billow += fringe(d.xz/(up+.31) + drift);
    float cover = veil * smoothstep(edge, edge + .029 + .02 * overcast, billow) * smoothstep(0.01, 0.11, up);
    if (cover > 0.0) {
      float towardSun = lowerDeck(normalize(d + 0.045 * toS), drift);
      float below = lowerDeck(normalize(d - vec3(0.0, 0.05, 0.0)), drift);
      float depth = smoothstep(edge + 0.02, edge + 0.31, mass);
      float rim = smoothstep(0.012, 0.09, billow - towardSun);
      float belly = clamp(0.22 + depth * 0.71 + 3.1 * (below - mass), 0.0, 1.0);
      float direct = clamp(0.56 + (billow - towardSun) * 2.65 - belly * 0.32, 0.0, 1.0);
      float carved = .13 + .36*smoothstep(.26,.365,direct) + .45*smoothstep(.53,.655,direct);
      vec3 lower = cloudPaint(mix(carved,direct,.31*overcast), belly);
      lower = mix(lower,vec3(.163,.082,.196),sunset*belly*.47);
      lower = mix(lower,vec3(.41,.544,.733),snow*.22*rim);
      lower = mix(lower, rimLight, rim * (1.0 - depth) * (0.88 - 0.47 * overcast));
      float lip = (1.-smoothstep(edge+.028,edge+.067,billow))*rim;
      lower = mix(lower, rimLight*1.34, lip*(1.-.65*overcast)*(1.-.68*belly));
      lower = mix(lower, vec3(.122,.053,.289), sunset*(1.-carved)*(1.-rim)*.61);
      // Short rain breaks show the lighter upper sheet. Layered snow picks
      // up sky blue in the folds and warm white where crystals face the sun.
      float turn = smoothstep(.03,.21,towardSun-below);
      float glancing = rim*(1.-depth)*smoothstep(.13,.64,toSun);
      vec3 sleet = mix(vec3(.119,.19,.338),vec3(.616,.746,.928),carved);
      sleet += vec3(.313,.262,.182)*glancing;
      lower = mix(lower,sleet,snow*.84);
      vec3 wet = mix(vec3(.024,.045,.098),vec3(.221,.348,.491),carved);
      lower = mix(lower,wet*(1.-.31*turn)+vec3(.13,.119,.082)*glancing,rain*.77);
      vec3 shelf = mix(vec3(.012,.009,.039),vec3(.089,.062,.187),carved);
      shelf += vec3(.125,.066,.119)*glancing;
      lower = mix(lower,shelf,storm*.58);
      lower += silverBeam*rim*(1.-depth);
      float opacity = cover * (.87+.10*storm);
      transmission *= 1.-opacity;
      col = mix(col,lower,opacity);
    }
    // Scatter each discharge through the bank directly surrounding its origin.
    float proximity = max(dot(d, uStrike), 0.0);
    float charge = 0.09 + 0.62 * pow(proximity, 5.0) + 1.4 * pow(proximity, 38.0);
    col += vec3(0.44, 0.48, 1.0) * (uLightningFlash * charge) * (0.12 + 0.52 * cover + 0.36 * max(c,cloudCover));
  }
  // Distant cloud banks meet the air colour seen on the ridges.
  vec3 mist = mix(uHorizon, uCloudMid, 0.22);
  mist = mix(mist, vec3(.23,.389,.63), .47*rain);
  mist = mix(mist, vec3(.55,.691,.85), .76*snow);
  mist = mix(mist, vec3(.27,.47,.92), .52*storm);
  float breakLight = storm * pow(toSun,5.0) * (1.0 - smoothstep(0.02,0.54,up));
  mist = mix(mist, vec3(.128,.166,.317), storm);
  mist += vec3(.63,.29,.09) * breakLight;
  col += vec3(.29,.105,.025) * breakLight * (.42 + .58 * c);
  col = mix(col, mist, (1.0 - smoothstep(0.0, 0.40, up)) * (0.68 * overcast + 0.22 * sunset));
  if(uMoonlight>.001){
    vec3 vault=moonVault(d,up,toSun,overcast,snow,footprint);
    // Reuse the actual cloud radiance and transmission from the three
    // decks above. Nothing is added over the opaque foreground.
    float weight=clamp(1.-transmission,0.,1.);
    vec3 bank=max(vec3(0.),col-daylight*(1.-weight));
    float silver=dot(bank,vec3(.24,.64,.12));
    vec3 nightCloud=vec3(.003,.011,.051)*weight+
      silver*vec3(.042,.111,.264)*(.46+.78*pow(toSun,5.));
    vec3 night=vault*(1.-weight)+nightCloud;
    night+=vec3(.29,.42,.92)*uLightningFlash*pow(max(0.,dot(d,uStrike)),9.)*storm;
    col=mix(col,night,uMoonlight);
  }
  // HDR alpha stores solar occlusion. Opaque geometry already writes one.
  // Averaging it across the solar disc also accounts for silhouettes.
  gl_FragColor = vec4(col, 1. - transmission);
}`,
  });
  sky.addEventListener('dispose', () => bank.dispose());
  applyPainterlySkyLook(sky, look);
  return sky;
}
