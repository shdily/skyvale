// Small Magic v2.2.1 meadow/world.js:318–350. MIT, Copyright (c) 2026 Patch.
// Towering cumulus, distant banks and cirrus share the world's wind integral.
// Lower clouds form as fronts move in. All layers transmit light to the sky mask.
import * as THREE from 'three';
import { EVENING, painterlyAir } from './air';
import { TERRAIN_CX, TERRAIN_D, TERRAIN_W } from '../terrainAtlas';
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
  const air = painterlyAir().uniforms;
  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false,
    uniforms: {
      uMoonlight: {value:0}, uCloudAtlas: {value: bank}, uTime: {value: 0}, uSunDir: {value: new THREE.Vector3()}, uLightningFlash: {value: 0},
      uStrike: {value: new THREE.Vector3(0, 1, 0)}, uLayers: {value: new THREE.Vector4(0, 0, 0, 0)},
      // Keep the rig's offset slot for existing scene updates. The new wind
      // integral belongs to the world and is shared with the ground pass.
      uWindOffset: {value: new THREE.Vector3()}, uCloudDrift: air.uCloudDrift,
      uHaze: air.uHaze, uHazeSun: air.uHazeSun, uDusk: air.uDusk,
      uSquall: air.uSquall, uValleyMist: air.uValleyMist, uHighland: air.uHighland,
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
${EVENING}
uniform vec3 uHaze, uHazeSun;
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
// The column density is the chord through the cloud, with entrained air
// near the edge. No fixed opacity floor. Alpha also drives the sun mask.
float cloudAbsorption(float column) {
  float water = max(0.,column);
  return 1.-exp2(-10.4*water*sqrt(water));
}
vec3 cloudPaint(float light, float under) {
  float l = clamp(light,0.,1.);
  vec3 cc = mix(uCloudShade,uCloudMid, l*(2.-l));
  cc = mix(cc, uCloud, l*l);
  return mix(cc, uCloudShade * .91, under * .51);
}
// The shadow side receives light from the sky even after the low sun
// vanishes behind a fold. Keep its blue separate from warm direct light.
vec3 eveningCloud(float irradiance, float warmth, float sky) {
  // Silver-blue skylight fills sheltered folds. Exposed shoulders see
  // the low peach band too. Keep the blue-rich return on the shadow
  // side so that a lit curl receives warm bounce over neutral light.
  vec3 ambient = mix(vec3(.029,.182,.354),vec3(.477,.429,.371),sky);
  vec3 bounce = mix(vec3(.655,.213,.11),vec3(.806,.343,.181),warmth);
  vec3 scatter = mix(vec3(1.128,.635,.415),vec3(1.367,.965,.681),warmth);
  return ambient + bounce*sky*(.08+.92*sky) + scatter*irradiance;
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
  // Fine fallstreaks detach below the upper plume. Their flow follows
  // the bowed ice layer, not the much slower water cloud underneath.
  float sweep = .54*tuft-.46*barb+.33*knot;
  float wisps = smoothstep(.015,.384,sweep)*smoothstep(-.124,.406,silk+.37*tip);
  float iceThread = smoothstep(-.15,.36,plume+.66*barb)*smoothstep(.06,.375,knot-.49*silk+.29*tip);
  float feather = smoothstep(.08,.46,field+.18*tip)*strand;
  float silkTip = .76*smoothstep(.121,.691,.72*wisps+.24*iceThread);
  return vec2(body,max(feather,silkTip));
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
// Inverse-project a moving water column at a finite distance. Along the
// wind a bank changes elevation, across the wind it crosses the view. This
// avoids the opposite wind direction on the far side of a rotating dome.
vec2 cloudParallax(vec3 ray, vec2 travel) {
  vec2 q = ray.xz - travel;
  vec2 side = vec2(-ray.z,ray.x);
  float angle = atan(dot(side,q),dot(ray.xz,q))*.159154943;
  float rise = ray.y*(inversesqrt(dot(q,q)+ray.y*ray.y)-1.);
  return vec2(angle,rise);
}
vec4 driftingBank(vec2 a,vec2 b,vec2 gx,vec2 gy,float weight) {
  // Interpolate optical mass before shading. An old billow thins out
  // while the next grows in, without double edges in the transmitted sun.
  vec4 first = textureGrad(uCloudAtlas,a,gx,gy);
  vec4 second = textureGrad(uCloudAtlas,b,gx,gy);
  return mix(second,first,weight);
}

// From the high islands the clear gap below the skyline is hundreds of
// metres deep. Intersect two water-cloud decks in world space so translation
// and wind have real parallax. The atlas stores a chord, its two slopes and
// the occlusion of the facing surface. Read it once per deck.
vec2 seaBank(vec2 p, vec2 sun, float pitch, float footprint) {
  vec2 q = p*pitch;
  float swell = n2(q*1.73);
  // Suppress subpixel curls in the foreshortened strip at the horizon.
  float curl = mix(n2(q*8.4+1.71*swell),.5,smoothstep(.014,.074,pitch*footprint));
  vec2 uv = q*vec2(.188,1.) + vec2(.044,.41)*(swell-.5) + vec2(-.009,.088)*(curl-.5);
  // Each winding ends in clear air. Use gradients of the unwrapped
  // footprint so that crossing a winding never selects a stray coarse mip.
  uv.y = fract(uv.y);
  vec2 size = vec2(.188,1.)*(pitch*footprint);
  vec4 bank = textureGrad(uCloudAtlas,uv,vec2(size.x,0.),vec2(0.,size.y));
  float edge = smoothstep(.0,.045,min(uv.y,1.-uv.y));
  float path = bank.r*(.91+.21*curl)+.111*(curl-.5)*smoothstep(0.,.18,bank.r);
  vec2 slope = bank.gb*2.-1.;
  float rise = sqrt(max(0.,1.-dot(slope,slope)));
  float facing = dot(slope,sun) + rise*uSunDir.y;
  float light = clamp(.57+.39*facing+.24*(curl-.5)+.17*path-.24*bank.a,0.,1.);
  return vec2(cloudAbsorption(path)*edge,light);
}

// Stop the visible ocean of clouds in the same air that covers the far
// ridges. Project the land bounds onto the ray rather than onto the screen.
vec4 islandSky(vec3 d, vec3 horizon, float mu, float footprint) {
  float below = -d.y;
  float height = cameraPosition.y;
  float high = smoothstep(320.,610.,height);
  vec3 haze = eveningHaze(mix(uHaze,uHazeSun,.6*mu*mu*mu),mu);
  vec3 col = mix(horizon,haze,high*smoothstep(0.,.32,below));
  vec2 coast = abs((cameraPosition.xz-vec2(${TERRAIN_CX.toFixed(1)},0.))*below
    + d.xz*(height-68.))/vec2(${(TERRAIN_W/2).toFixed(1)},${(TERRAIN_D/2).toFixed(1)});
  float opening = smoothstep(.014,.218,max(coast.x,coast.y)-below);
  float layer = high*opening*smoothstep(.035,.168,below);
  if(layer<=0.) return vec4(col,0.);
  float distanceA = (height-292.)/below;
  float distanceB = (height-163.)/below;
  // The two frames have unrelated bearings, scales and wind speeds.
  mat2 a = mat2(.8,.6,-.6,.8);
  mat2 b = mat2(.28,-.96,.96,.28);
  vec2 upper = seaBank(a*(cameraPosition.xz+d.xz*distanceA-1.31*uCloudDrift),
    a*uSunDir.xz,1./453.,footprint*distanceA/below);
  vec2 lower = seaBank(b*(cameraPosition.xz+d.xz*distanceB-.83*uCloudDrift),
    b*uSunDir.xz,1./719.,footprint*distanceB/below);
  float front = .89*upper.x;
  float rear = .74*lower.x*(1.-front);
  float mass = front+rear;
  float light = (upper.y*front+.81*lower.y*rear)/max(.001,mass);
  vec3 clear = mix(uCloudShade,uCloud,light);
  vec3 dusk = eveningCloud(.57*light,mu*mu,.21+.74*light);
  vec3 top = mix(clear,dusk,uLayers.x);
  top = mix(top,mix(vec3(.015,.044,.11),vec3(.103,.229,.44),light),uMoonlight);
  float flash = uLightningFlash*pow(max(0.,dot(d,uStrike)),4.);
  top += vec3(.31,.38,.86)*flash;
  float opacity = layer*mass;
  return vec4(mix(col,top,opacity),opacity);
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
  vec3 gold = mix(vec3(.965,.538,.382),vec3(1.68,.901,.479),towards);
  // The long amber path is close to the horizon. A clear interval of
  // blue air separates the lit condensate from the background sky.
  float aureoleWidth = towards*(.094+.906*towards*towards*towards);
  vec3 evening = mix(uHorizon,gold,smoothstep(0.,.093,up));
  evening = mix(evening,mix(vec3(.084,.298,.507),vec3(1.112,.566,.388),aureoleWidth),smoothstep(.064,.252,up));
  evening = mix(evening,vec3(.061,.181,.407),smoothstep(.191,.483,up));
  evening = mix(evening,vec3(.02,.063,.193),smoothstep(.418,.81,up));
  col = mix(col,evening,sunset);
  float disk = max(0.,1.-overcast);
  float mie = miePhase(dot(d,uSunDir))*disk*(1.-uMoonlight);
  vec3 silverBeam = mix(vec3(1.,.986,.95),vec3(1.251,.92,.830),sunset)*mie;
  // A low sun has a distinct amber limb. Keep its disc separate from
  // forward-scattered light so it can pass behind the moving cloud decks.
  float limb = max(1e-5, fwidth(toSun));
  float orb = smoothstep(.99954-limb,.99966+limb,toSun);
  vec3 dusk = mix(col,vec3(1.,.49,.235),pow(toSun,6.)*.103);
  dusk += vec3(1.,.598,.366)*(.62*pow(toSun,52.)+1.06*pow(toSun,645.));
  dusk += vec3(5.2,3.97,2.05)*orb;
  col = mix(col, vec3(1.0, 0.93, 0.8), pow(toSun, 8.0) * 0.14 * disk);
  float noonDisc = smoothstep(.99962-limb,.99971+limb,toSun);
  col += vec3(1.0, 0.94, 0.8) * (6.2*noonDisc + 1.22*pow(toSun,830.) + .49*pow(toSun,60.)) * disk;
  col = mix(col,dusk,sunset)+.32*silverBeam;
  // The rising sun warms the eastern air first. Retain a faint pink belt
  // above the blue horizon opposite it as the light clears the ridges.
  float sunrise = smoothstep(.12,.76,uSunDir.x)*smoothstep(0.,.23,sunset)*disk;
  col *= mix(vec3(1.),vec3(.706,.945,1.17),sunrise*(1.-towards)*(1.-smoothstep(.06,.20,up)));
  col += sunrise*towards*smoothstep(.036,.15,up)*vec3(.266,.085,0.);
  vec3 daylight=col;
  // High ice rides a faster current. The heading is periodic and the
  // strokes break up at both ends, with a clear gap above the lower deck.
  float azimuth = atan(d.z,d.x+.000001)*.159154943 + .5;
  // Two staggered lifetimes. A parcel respawns only at zero density and
  // zero density derivative. Its excursion stays bounded after hours of play.
  float metres = dot(uCloudDrift,vec2(.86782,.49688));
  vec2 flow = uCloudDrift/max(metres,.001);
  float phase = fract(metres/92.);
  vec2 parcelA = flow*(92.*(fract(phase+.5)-.5));
  vec2 parcelB = flow*(92.*(phase-.5));
  float grown = smoothstep(.0,1.,abs(phase*2.-1.));
  float spin = metres*.00316;
  float footprint = max(length(dFdx(d)),length(dFdy(d)));
  // Keep the spaces between fair-weather towers clear. Blend in all
  // secondary decks continuously when crossing a regional weather boundary.
  float veil = smoothstep(.001,.82,overcast+sunset);
  // Retain the high filaments above clear valleys. The expensive middle
  // and low overcast fields still disappear entirely when the sky clears.
  float transmission = 1.;
  float highCover = smoothstep(.163+.066*clearDay,.388+.073*clearDay,up)*(1.-smoothstep(.715,.939,up));
  if (highCover > 0.) {
    float jet = .0049+.0021*up;
    vec2 iceA = cloudParallax(d,parcelA*jet);
    vec2 iceB = cloudParallax(d,parcelB*jet);
    vec2 plume = mix(maresTails(fract(azimuth+iceB.x),up+iceB.y,footprint),
                     maresTails(fract(azimuth+iceA.x),up+iceA.y,footprint),grown)
        *highCover*(1.-.27*clearDay);
    vec3 vapour = mix(mix(uCloudMid,uCloud,.23),mix(vec3(.324,.441,.551),vec3(.983,.703,.537),towards),sunset);
    vec3 silver = mix(vec3(1.04,1.07,1.22),mix(vec3(.976,.691,.544),vec3(1.52,1.089,.756),towards),sunset);
    float veilBody = plume.x*(.07+.16*clearDay+.114*sunset+.16*snow);
    float veilTip = plume.y*(.425+.15*clearDay)*disk;
    col = mix(col,vapour,veilBody);
    col = mix(col,silver+.36*silverBeam,veilTip);
    transmission *= (1.-veilBody)*(1.-veilTip);
  }
  // Sheet clouds. Density affects both direct sunlight and the view path.
  float massMain = veil > 0. ? cloud(d) : 0.;
  vec2 gust = d.xz/(up+.2)*1.35 - uCloudDrift*.0065;
  float face = massMain;
  if(massMain>.55) face += fringe(gust);
  // Leave openings between the high cloud field and the lower towers.
  float floorLift = (.079+.027*smoothstep(.3,.68,up))*(1.-overcast)*(1.-.33*sunset);
  floorLift+=.036*clearDay;
  float wetness = face-floorLift;
  float middle = max(0.,(wetness-.574)*3.83);
  float c = cloudAbsorption(middle)*smoothstep(0.,.076,up);
  c *= veil*mix(.14+.81*smoothstep(.28,.76,up),1.,overcast)*(1.-.38*clearDay);
  if (c > 0.) {
    float facing = cloud(normalize(d + toS * .041));
    float base = cloud(normalize(d - vec3(0., .056, 0.)));
    float slope = face-facing;
    float depth = smoothstep(.617,.857,massMain);
    float belly = smoothstep(-.065,.106,base-massMain+.065*depth);
    float lit = clamp(.63+slope*2.67-.178*depth-.254*belly,.0,1.);
    float skylight = .864-.49*belly-.18*depth;
    vec3 cc = cloudPaint(lit,belly*.69);
    cc = mix(cc,eveningCloud(lit*(.67+.21*towards),towards,skylight),sunset);
    cc = mix(cc,mix(vec3(.152,.244,.463),vec3(.812,.877,1.02),lit),snow*.82);
    cc = mix(cc,mix(vec3(.041,.098,.204),vec3(.41,.588,.735),lit),rain*.58);
    float glow = (.37+.63*smoothstep(-.045,.123,slope))*exp2(-2.9*middle);
    cc += silverBeam*glow*1.43;
    col = mix(col,cc,c);
    transmission *= 1.-c;
  }
  // The azimuth wraps once. Warping is periodic across the seam and
  // small curls evolve in the same wind field as the lower strata.
  float cloudCover = 0.;
  if (up > .02 && up < .82) {
    float angle = fract(azimuth + .020);
    // Elevation is measured in the world sky, not relative to the camera's
    // pitch or altitude. Keep a blue opening above the distant ridgelines.
    // The sunset atlas is already lifted, and wet decks stay a little lower.
    float baseLift = .115*clearDay + .046*overcast + .018*sunset;
    float elevation = up - baseLift;
    // Shear by height, with a bounded offset so the bank cannot stretch
    // away after a long session. Wind drift also freezes for reduced motion.
    float shear = .0027*sin(4.7*spin+7.2*elevation);
    vec2 band = vec2(angle+shear,elevation);
    vec2 eddy = d.xz/(up+.34)-uCloudDrift*.0046;
    float billows = n2(eddy*8.4)-.5;
    float curl = .64*bankNoise(band*vec2(37.,10.)+2.4,37.)+.56*billows;
    vec2 brush = band*vec2(113.,28.)+vec2(1.46,-1.11)*curl;
    brush.y -= .42*sin(15.5*spin+8.3*elevation);
    float chip = bankNoise(brush,113.);
    float stretch = 1.42 + .48*rain - .16*storm;
    float h = elevation*stretch - .118*sunset;
    // Faster upper air shears the sunlit crown across its lower base.
    // Both parcels reset only at zero weight, including in a reflection.
    float liftWind = smoothstep(.166,.651,elevation);
    vec2 velocity = vec2(1.,stretch)*(.87+.36*elevation);
    velocity *= vec2(1.+.49*liftWind,1.-.23*liftWind);
    vec2 driftA = cloudParallax(d,parcelA*.00316)*velocity;
    vec2 driftB = cloudParallax(d,parcelB*.00316)*velocity;
    float flake = bankNoise(brush*2.+chip,226.);
    float warp = .007*flake+.002*bankNoise(brush*5.+chip,565.);
    vec2 ripple = vec2(.0049*curl+.0017*chip+.21*warp,.029*curl+.013*chip+warp);
    vec2 offset = vec2(.012*elevation+shear,h-.012) + ripple*(1.-.115*clearDay);
    vec2 uv = vec2(angle,0.) + offset;
    vec2 uvA = uv+driftA;
    vec2 uvB = uv+driftB;
    // Differentiate the local tangent, never the wrapped azimuth. A jump
    // from one to zero otherwise selects the coarsest mip for a whole seam.
    vec2 az = vec2(-d.z,d.x)*(.159154943/dot(d.xz,d.xz));
    vec2 gradX = vec2(dot(az,dFdx(d.xz)),0.) + dFdx(offset);
    vec2 gradY = vec2(dot(az,dFdy(d.xz)),0.) + dFdy(offset);
    vec3 side = normalize(vec3(-d.z,0.,d.x));
    vec3 rise = cross(side,d);
    vec2 sun = vec2(dot(side,uSunDir),dot(rise,uSunDir));
    // Reproject the existing thickness atlas along a distant, low bank.
    // A second winding and a different shear break up repeated outlines
    // while the first bank still hides the sun in the same direction.
    if(clearDay+sunset>.001 && up<.4){
      // A low island of towers can climb above the ridge. Its angular
      // speed is lower than the nearer bank, even at the same elevation.
      float range = bankNoise(vec2(angle*7.,.9*up+spin*.24),7.);
      float scaleY = 2.68+.65*range;
      vec2 farUV = vec2(2.*angle+.208,scaleY*(up-.052)) + ripple;
      vec2 scale = vec2(2.,scaleY/stretch);
      vec4 distant = driftingBank(farUV+.92*driftA,farUV+.92*driftB,gradX*scale,gradY*scale,grown);
      vec2 faceNormal = distant.gb*2.-1.;
      float silver = clamp(.089+.94*distant.b+.16*dot(faceNormal,sun)+.11*chip-.3*distant.a,0.,1.);
      float path = max(0.,distant.r+(.074*chip+.044*flake)*smoothstep(0.,.19,distant.r));
      vec3 colour = mix(vec3(.397,.669,1.024),vec3(1.33,1.30,1.25),silver);
      colour = mix(colour,eveningCloud(.63*silver,towards,silver),sunset);
      colour += .72*silverBeam*silver*exp2(-4.1*path);
      float haze = .218+.41*(1.-smoothstep(.077,.275,up));
      colour = mix(colour,mix(uHorizon,evening,sunset),haze);
      float opacity = (.77*clearDay+.49*sunset)*cloudAbsorption(path)
        * (1.-.56*towards*sunset)
        *(1.-smoothstep(.33,.4,up));
      col = mix(col,colour,opacity);
      transmission *= 1.-opacity;
    }
    vec4 bank = driftingBank(uvA,uvB,gradX,gradY,grown);
    float fibres = bankNoise(brush*vec2(3.,3.8)+chip,339.);
    float stroke = bankNoise(brush*vec2(6.,8.6)+vec2(chip,flake)*1.7,678.);
    float detail = .085*chip + .052*fibres + .038*flake + .021*stroke
      + .12*billows*(1.-smoothstep(.14,.54,bank.r));
    float optical = max(0.,bank.r + detail*smoothstep(0.,.165,bank.r));
    // Sharpen the transition where clear air meets a condensed core,
    // without a cutout or an opacity floor at the frayed edge.
    float condensed = smoothstep(.038,.38,optical);
    optical *= 1.+(clearDay+sunset)*.18*(condensed-.52);
    cloudCover = cloudAbsorption(optical)*smoothstep(.02,.118,elevation)
      *(1.-smoothstep(.70,.82,up));
    if (cloudCover > 0.) {
      vec2 normal = bank.gb*2.-1.;
      // Project the volume's cross section into the tangent frame. The
      // observer-facing surface receives diffuse light when the sun is
      // behind the viewer, never the bright forward-scattering rim.
      float mu = dot(d,uSunDir);
      float front = sqrt(max(0.,1.-dot(normal,normal)));
      float facing = dot(normal,sun) - front*.45*mu;
      vec2 stepToLight = sun*vec2(.0105,.079);
      // Integrate along the sun ray. Use a short step before the wider
      // ones to retain small overlapping folds at a tower's shoulder.
      float nearD = driftingBank(uvA+stepToLight*.22,uvB+stepToLight*.22,gradX,gradY,grown).r;
      float midD = driftingBank(uvA+stepToLight*.56,uvB+stepToLight*.56,gradX,gradY,grown).r;
      // A tall bank intercepts sunlight from neighbouring towers. Keep
      // the short footprint at a thin, backlit curl.
      vec2 farStep = stepToLight*(1.+.71*sunset*smoothstep(.18,.78,optical));
      float farD = driftingBank(uvA+farStep,uvB+farStep,gradX,gradY,grown).r;
      float above = .24*nearD+.39*midD+.37*farD;
      float recess = max(0.,above-optical);
      float crown = max(0.,optical-above);
      float shadow = max(.0,above-.69*optical) + .49*recess;
      // View and solar paths are independent. Suppress direct irradiance
      // inside a thick backlit tower while keeping its outer curls bright.
      float beam = exp2(-4.42*shadow-2.24*optical*toSun);
      float body = optical/(.38+optical);
      float shelf = max(0.,-normal.y);
      float occ = clamp(.68*bank.a+.52*recess+.26*shelf,0.,1.);
      // Small convective rolls interrupt otherwise uniform patches of
      // inscattered light. Vary the path toward the sun, not the silhouette.
      float folds = .51*(nearD-midD)+.36*(midD-farD)+.27*(optical-nearD);
      float turning = .27*chip+.178*fibres+.12*flake+.085*stroke+.142*billows+.44*folds;
      float diffuse = clamp(.442+.68*facing+.45*crown+turning,0.,1.);
      float skylight = clamp(.87+.423*normal.y-.483*occ-.192*body+.86*turning,0.,1.);
      float direct = diffuse*(.31+.69*beam)*(1.-.54*occ);
      float illumination = .64*direct+.36*skylight;
      vec3 ink = cloudPaint(illumination,.61*occ);
      // Multiple scattering returns cool sky light to the underbelly.
      // Preserve a continuous value gradient over the sunlit upper dome.
      vec3 shade = mix(vec3(.216,.348,.63),vec3(1.13,1.22,1.305),skylight);
      vec3 noon = shade+vec3(.678,.515,.304)*direct;
      ink = mix(ink,noon,clearDay);
      // Broad transmitted light in thin, open folds. This shares the
      // sunward path with the diffuse light and never traces the alpha edge.
      float wrap = beam*(.062+.225*towards)*(.56+.44*crown)*(1.-.48*occ);
      // Thin curls have a shorter return path for sky bounce than the
      // thick centre. This leaves room for silver light at the rim.
      float scatterDepth = min(1.,.41+.885*body);
      float openSky = clamp(.81*skylight+.19*(1.-occ)+.5*folds+.56*body*turning,0.,1.);
      openSky = mix(openSky,smoothstep(.025,.98,openSky),.51*body)*scatterDepth;
      vec3 rose = eveningCloud(direct*scatterDepth*(.93+.25*openSky-.17*direct)+wrap,towards,openSky);
      ink = mix(ink,rose,sunset);
      ink = mix(ink,vec3(.137,.192,.314),rain*occ*.34);
      ink = mix(ink,noon,snow*.42);
      // Only the forward phase lobe makes silver linings. Their optical
      // path fades into both clear air and the opaque core through alpha.
      // The longer dusk path spreads forward light into the next
      // fold. Keep the peak near the sun and widen its falloff in depth.
      float grazing = exp2((-4.55+2.35*sunset)*optical-3.12*shadow)
        * (1.-sunset*(.642-.205*mie));
      float forward = smoothstep(.53,.945,toSun)*disk*(1.-uMoonlight);
      vec3 aureole = mix(vec3(1.,.991,.96),vec3(1.26,.978,.855),sunset);
      ink += (2.21*silverBeam+.56*forward*aureole)*grazing*(.83+.17*skylight);
      float airPath = .215*(1.-smoothstep(.047,.285,up));
      ink = mix(ink,mix(uHorizon,evening,sunset),airPath);
      transmission *= 1.-cloudCover;
      col = mix(col,ink,cloudCover);
    }
  }
  if (up > 0.0 && veil > 0.) {
    vec2 drift = -uCloudDrift*.0136;
    float mass = lowerDeck(d, drift);
    float edge = .862 - .102*overcast + .046*sunset + .068*clearDay - dot(uLayers, vec4(0.053, 0.29, 0.31, 0.38));
    float billow = mass;
    if(mass>edge-.06) billow += fringe(d.xz/(up+.31) + drift);
    float thickness = max(0.,billow-edge+.026);
    float cover = veil*cloudAbsorption(thickness*(6.6+1.9*overcast))*smoothstep(.01,.11,up);
    if (cover > 0.0) {
      float towardSun = lowerDeck(normalize(d + 0.045 * toS), drift);
      float below = lowerDeck(normalize(d - vec3(0.0, 0.05, 0.0)), drift);
      float depth = smoothstep(edge + 0.02, edge + 0.31, mass);
      float rim = smoothstep(0.012, 0.09, billow - towardSun);
      float belly = clamp(0.22 + depth * 0.71 + 3.1 * (below - mass), 0.0, 1.0);
      float direct = clamp(0.56 + (billow - towardSun) * 2.65 - belly * 0.32, 0.0, 1.0);
      float carved = .08+.84*direct;
      vec3 lower = cloudPaint(carved,belly);
      lower = mix(lower,eveningCloud(.67*direct,towards,.75-.49*belly),sunset);
      lower = mix(lower,vec3(.41,.544,.733),snow*.22*rim);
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
      lower += silverBeam*(.4+.78*rim)*exp2(-18.*thickness);
      float opacity = cover * (.87+.10*storm);
      transmission *= 1.-opacity;
      col = mix(col,lower,opacity);
    }
    // Scatter each discharge through the bank directly surrounding its origin.
    float proximity = max(dot(d, uStrike), 0.0);
    float charge = 0.09 + 0.62 * pow(proximity, 5.0) + 1.4 * pow(proximity, 38.0);
    col += vec3(0.44, 0.48, 1.0) * (uLightningFlash * charge) * (0.12 + 0.52 * cover + 0.36 * max(c,cloudCover));
  }
  // The amber haze fades above the distant ridges. Preserve the
  // horizon and the air colour at water level as the blue vault opens.
  vec3 mist = mix(uHorizon, uCloudMid, 0.22);
  mist = mix(mist, vec3(.23,.389,.63), .47*rain);
  mist = mix(mist, vec3(.55,.691,.85), .76*snow);
  mist = mix(mist, vec3(.27,.47,.92), .52*storm);
  float breakLight = storm * pow(toSun,5.0) * (1.0 - smoothstep(0.02,0.54,up));
  mist = mix(mist, vec3(.128,.166,.317), storm);
  mist += vec3(.63,.29,.09) * breakLight;
  col += vec3(.29,.105,.025) * breakLight * (.42 + .58 * c);
  col = mix(col, mist, (1.0 - smoothstep(0.0, 0.40, up)) * (0.68 * overcast + (.22-.167*lift) * sunset));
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
  // The lower hemisphere alone sees the tops of the cloud decks.
  // Reflected eyes and observers below the decks retain their usual sky.
  if (d.y < 0.) {
    if (cameraPosition.y > 320. && uHighland > .5) {
      vec4 sea = islandSky(d,col,toSun,footprint);
      col = sea.rgb;
      transmission *= 1.-sea.a;
    }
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
