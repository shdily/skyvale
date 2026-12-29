import { ALPINE_SNOW, MEADOW_REGIONS } from './air';

// The blade, flower stem and hill evaluate one fragment function. At rise 0
// there is no seed tint, transmission, fake occlusion or camera facing normal.
export const PLANT_VARYINGS = /* glsl */ `
  varying vec3 vWorld, vMeadowNormal;
  varying float vT;
`;

export const MEADOW_TURF = ALPINE_SNOW + MEADOW_REGIONS + /* glsl */ `
  uniform float uWetnessAmount;
  // The western headland lies below the permanent snow line. Actual
  // snowfall still reaches it, on both the ground and the grass tips.
  float landSnow(vec3 p, float drift) {
    float high=alpineSnow(p,drift);
    if (high>0. && p.x< -148.) high*=1.-smoothstep(148.,190.,-p.x)
      *(1.-smoothstep(172.,239.,-p.z));
    return max(uFrost,high);
  }
  float polarSlope(float z) {
    return smoothstep(403.,523.,-z);
  }
  vec3 driftSnow(vec3 n, float pocket) {
    // The shaded facets catch blue skylight. Sunlit lips turn ivory,
    // with a soft shoulder before the surface faces the sun head-on.
    float light=smoothstep(-.18,.54,dot(n,uSun));
    return mix(vec3(.206,.341,.683),vec3(.718,.676,.637),.73*light+.27*pocket);
  }
  vec2 meadowLight(vec3 n, float reach) {
    return vec2(smoothstep(-.05,.5,dot(n,uSun))*reach, .35+.65*(n.y*.5+.5));
  }
  vec3 meadowLocalLight(vec3 p, vec3 n) {
    return lamps(p)+stormLight(p,n);
  }

  vec3 meadowTurf(vec3 p, vec3 n, float reach, vec3 localLight, float rise, vec2 accent) {
    // Two interleaved, metre-scale washes. The second follows the contour
    // of the hillside. No screen-space grain or repeated texture tile.
    vec2 q=mat2(.82,.57,-.57,.82)*p.xz;
    float hollow=aNoise(q*vec2(.024,.039)+vec2(17.,4.));
    float sweep=sin(.176*q.x+.29*q.y+.21*p.y+4.*hollow);
    float warmth=smoothstep(.09,.91,.19+.62*hollow+.114*sweep+.14*n.x);
    vec3 region=meadowRegions(p.xz);
    vec3 emerald=mix(vec3(.036,.247,.114),vec3(.024,.197,.127),.69*region.x);
    vec3 lime=mix(vec3(.224,.422,.074),vec3(.381,.466,.112),.55*region.y);
    vec3 turf=mix(emerald,lime,warmth);
    // In open daylight the warm key already supplies the yellow in a
    // sunlit leaf. Keep the body greener and leave the gold to the tips.
    // Dawn has .23 dusk. Keep that low sun and the regional pigments.
    float meadowDay=smoothstep(.77,1.,uClearDay)*(1.-max(region.x,max(region.y,region.z)));
    vec3 pasture=mix(vec3(.024,.239,.118),vec3(.068,.383,.093),warmth);
    turf=mix(turf,pasture,meadowDay*smoothstep(0.,.58,reach));
    // The southern sunlit heath and cool coastal meadows keep their own
    // pigments. Blend the distant wash into the average of the upper leaves.
    float longView=smoothstep(12.,54.,distance(p,cameraPosition));
    turf=mix(turf,vec3(.46,.372,.079),region.z*(.16+.32*warmth));
    turf+=vec3(.027,.056,.005)*longView+vec3(.019,.016,.031)*region.y;
    float lift=smoothstep(.045,.91,rise);
    float rim=0.;
    if (rise>0.) {
      vec3 viewRay=normalize(p-cameraPosition+vec3(1e-5));
      float through=max(0.,dot(viewRay,uSun));
      rim=through*through*reach*(.31+.69*accent.y);
      vec3 leaf=turf*vec3(1.18,1.24,.91)+vec3(.037,.041,.006);
      leaf=mix(leaf,vec3(.82,.753,.132),accent.y*(.34+.34*rim));
      turf=mix(turf,leaf*accent.x,lift);
    }
    float wet=uWetnessAmount*uHighland;
    turf*=mix(vec3(1.),vec3(.79,.87,.95),wet);
    float snow=landSnow(p,hollow);
    if (snow>.001) {
      // Snow settles in sheltered hollows and on the tips of seed heads.
      // Its colour and depth agree on both sides of every contact edge.
      float pocket=smoothstep(.12,.84,hollow+.23*dot(n.xz,uWind.xy)+.09*sweep);
      float hold=smoothstep(.52,.94,n.y+.14*pocket);
      float cover=snow*mix((.36+.59*pocket)*hold,.70+.29*pocket,lift);
      vec3 ice=mix(vec3(.409,.602,.768),vec3(.777,.896,.996),pocket);
      if (p.z < -403.) {
        // A scoured polar slope exposes shale and winter stems. Both the
        // ribbons and their ground contact use this same substrate.
        float north=polarSlope(p.z)*smoothstep(0.,.88,snow);
        vec3 shale=mix(vec3(.092,.11,.144),vec3(.274,.231,.179),warmth);
        turf=mix(turf,shale*(.92+.18*lift),north);
        cover=mix(cover,snow*mix((.69+.23*pocket)*hold,.73+.21*pocket,lift),north);
        // Reuse the same windrows on the soil and the emerging blades.
        // Keep a little relief where the snow pocket is already full.
        float ripple=mix(pocket,.5+.5*sweep,.31);
        ice=mix(ice,driftSnow(n,ripple)*(.955+.045*sweep),north);
      }
      turf=mix(turf,ice,cover);
    }
    vec2 light=meadowLight(n,reach);
    light.x=mix(light.x,reach*(.84+.12*rise),lift);
    vec3 col=lit(turf,light.x,light.y)+turf*localLight;
    // A little diffuse sky return in the lee of trees. Apply it equally
    // to the soil and blade so their shared contact edge stays continuous.
    col+=turf*cloudSky()*(.16*meadowDay*(1.-reach));
    col+=cloudSun()*vec3(.31,.207,.036)*rim*lift*(1.-snow);
    return col;
  }
`;

export const PLANT_LIGHT = PLANT_VARYINGS + MEADOW_TURF + /* glsl */ `
  vec3 litPlant(vec2 accent) {
    vec3 n=normalize(vMeadowNormal);
    return meadowTurf(vWorld,n,sunReach(),meadowLocalLight(vWorld,n),vT,accent);
  }
`;
