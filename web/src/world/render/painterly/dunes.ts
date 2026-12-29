// A shallow, wind-aligned basin. Keep its dry floor away from the eastern
// canyon and fade out below the ledge over the river. The atlas still stores
// soil fertility; weather, sand and streams decide what can grow on top.
const centre = [395, 120] as const;
const shelf = [34, 51] as const;
const fringe = [17, 20] as const;
const rise = [5, 12, 24, 42] as const;
const shear = .08;
function ease(a: number, b: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function duneCover(x: number, z: number, height: number): number {
  const dx = x - centre[0], dz = z - centre[1];
  if (Math.abs(dx) >= 58 || Math.abs(dz) >= 76) return 0;
  const u = Math.max(0, Math.abs(dx + shear * dz) - shelf[0]) / fringe[0];
  const v = Math.max(0, Math.abs(dz - shear * dx) - shelf[1]) / fringe[1];
  return (1 - ease(0, 1, u * u + v * v)) * ease(rise[0], rise[1], height) *
    (1 - ease(rise[2], rise[3], height));
}

const pair = (v: readonly number[]) => v.map(n => n.toFixed(1)).join(',');
export const DUNE_COVER = /* glsl */ `
  float duneCover(vec2 p, float height) {
    vec2 d = p - vec2(${pair(centre)});
    if (any(greaterThanEqual(abs(d), vec2(58.,76.)))) return 0.;
    vec2 aligned = d + vec2(${shear},-${shear}) * d.yx;
    vec2 edge = max(vec2(0.), abs(aligned) - vec2(${pair(shelf)})) / vec2(${pair(fringe)});
    return (1. - smoothstep(0.,1.,dot(edge,edge))) *
      smoothstep(${pair(rise.slice(0,2))},height) * (1.-smoothstep(${pair(rise.slice(2))},height));
  }
`;

// Broad slip faces and fine ripples stay fixed to the land. Only the thin
// veil of loose grains drifts. Reuse the world's integrated wind so a turn
// or a pause never snaps the pattern. AA is computed before the terrain split.
export const DUNE_PAINT = /* glsl */ `
  // Attenuate a periodic signal before a pixel covers half a turn.
  float duneFilter(float angularSpan) {
    return 1. - smoothstep(.54, 2.42, angularSpan);
  }

  // Only the direct beam picks up the slope of the slip face. As the sun
  // crosses the sky, the narrow highlight trades sides with the long shadow.
  float duneSun(float alignment, float slope, float altitude, float daylight) {
    float grazing = 1. - smoothstep(.14,.84,altitude);
    float rake = -clamp(alignment,-1.,1.) * slope;
    return 1. + daylight * rake * (.61 + .47*grazing - .49*rake);
  }

  vec4 giltSand(vec2 p, vec3 n, float h, float pixelSpan, float wash, float grain, float wet) {
    vec2 q = mat2(.832,-.555,.555,.832) * (p - vec2(${pair(centre)}));
    vec2 arc = vec2(q.y*.143 + h*.6, q.y*.277 + q.x*.092);
    float bend = dot(sin(arc),vec2(1.,.53));
    float wavelength = aNoise(q * vec2(.063,.109));
    float crosswind = q.x + 1.45*bend + .54*h;

    // Analytic gradient of crosswind, including the grade of the ground.
    // Derivatives are undefined inside the non-uniform terrain branch.
    vec2 curl = cos(arc);
    vec2 windward = vec2(.832,.555)*(1. + .0707*curl.y)
      + vec2(-.555,.832)*dot(vec2(.2074,.2129),curl)
      - n.xz*((.54 + .87*curl.x)/max(.5,n.y));
    float slopeSpan = length(windward);
    float phase = .53*crosswind + 1.37*wavelength;
    float broad = duneFilter(pixelSpan*(.53*slopeSpan + .26));
    float face = .5 + .5*sin(phase)*broad;
    float lip = smoothstep(.69,1.,face);
    float lines = crosswind * 12.8 + .86 * sin(q.y*1.12 + wavelength) + 6.*wavelength;
    // The folded lip is the second harmonic. Filter that finer scale first.
    float lineSpan = pixelSpan*(12.8*slopeSpan + 2.3);
    float weave = duneFilter(lineSpan) * (.42 + .58*wavelength);
    float roll = cos(lines);
    float tooth = sin(lines)*(1. + .44*roll*duneFilter(2.*lineSpan));
    float slope = (.23 + .10*face)*cos(phase)*broad + .11*roll*weave;
    float day = min(1.,uClearDay + uDusk*(1.-uValleyMist.y))*(1.-.67*wet);
    float beam = duneSun(dot(uSun.xz,windward),slope,uSun.y,day);

    vec3 ochre = mix(vec3(.58,.245,.105), vec3(.87,.476,.195), .24 + .66*wash);
    vec3 gold = mix(vec3(.92,.532,.215), vec3(1.,.788,.427), .38 + .54*wavelength);
    vec3 sand = mix(ochre, gold, .27 + .39*face + .105*lip);
    sand *= 1. + .082*tooth*weave + .061*(grain-.5);
    // Keep the grain axis parallel to the ridges. Only the integrated
    // displacement should move, including when reduced motion is toggled.
    vec2 dustUV = p - vec2(${pair(centre)}) - uCloudDrift*1.32;
    vec2 streak = mat2(.832,-.555,.555,.832) * dustUV;
    float dust = aNoise(streak*vec2(.19,1.55) + .21*bend);
    float veil = smoothstep(.42,.91,dust) * (.24+.76*lip) * duneFilter(4.2*pixelSpan);
    sand = mix(sand, vec3(1.,.86,.54), .24*veil*(1.-wet));
    return vec4(sand * mix(vec3(1.),vec3(.73,.685,.685),wet),beam);
  }
`;
