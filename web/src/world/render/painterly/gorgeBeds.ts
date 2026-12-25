import * as THREE from 'three';

// A common strike keeps beds in the terrain and overlapping buttresses in register.
// The derivative is taken outside the terrain's conditional shading path.
export const GORGE_BEDS = /* glsl */ `
vec3 gorgeSediment(vec2 xz) {
  vec3 sand = vec3(${new THREE.Color('#d9c896').toArray().join(',')});
  vec3 earth = vec3(${new THREE.Color('#d4a468').toArray().join(',')});
  return mix(sand, earth * 0.55, smoothstep(0.3, 0.8, aNoise(xz * 0.8)));
}
vec3 gorgeBed(vec3 p, vec3 n, vec3 stone, float footprint) {
  vec2 strike = p.xz * mat2(.86,-.51,.51,.86);
  float fold = aNoise(strike*vec2(.048,.071));
  float fault = aNoise(strike*.17 + vec2(.009*p.y,0.));
  float h = p.y + .18*strike.x - .11*strike.y + 3.4*fold + 1.8*smoothstep(.44,.54,fault);
  float fleck = aNoise(vec2(strike.x*.78+strike.y*.32,h*2.9));
  float bed = h/6.8 + .024*fleck;
  float course = fract(bed);
  float grain = aNoise(vec2(strike.y*.24+strike.x*.12,bed*3.6));
  float warm = smoothstep(.33,.68,fold*.38+grain*.32+.30*course);
  float chip = smoothstep(.34,.59,fault*.57+grain*.43);
  float pixel = max(.002,footprint/6.8);
  float crack = (1.-smoothstep(.002,.022+pixel,min(course,1.-course)))*min(1.,.039/pixel);
  float glint = (1.-smoothstep(.012,.044+pixel,abs(course-.94)))*min(1.,.065/pixel);
  vec3 mineral = mix(vec3(.71,.80,.90),vec3(1.49,1.16,.87),warm);
  mineral *= .87+.23*smoothstep(.32,.6,grain)+.14*(fleck-.5)*(1.-smoothstep(.06,.42,footprint));
  mineral *= 1. + chip*(.32*glint-.54*crack);
  // Flakes split along the same bed as the long fault. The chipped lip
  // faces the light and the short lower edge sits in its own shadow.
  float face = 1.-smoothstep(.45,.88,abs(n.y));
  float strata = h*.74 + .29*grain + .074*fleck;
  float sliver = abs(fract(strata)-.5);
  float visible = face*(1.-smoothstep(.034,.235,footprint));
  float ledge = smoothstep(.22,.67,fault+.36*fleck-.13);
  float inside = 1.-smoothstep(.008,.042+footprint*.55,sliver);
  float outside = 1.-smoothstep(.018,.079+footprint*.47,abs(fract(strata)-.395));
  float chips = smoothstep(.38,.72,grain*.48+.52*fleck);
  mineral *= 1.+visible*(ledge*(.26*outside-.39*inside)+.18*(chips-.48));
  return stone*mix(mineral,vec3(1.05,1.01,.91),smoothstep(.54,.95,n.y));
}
`;
