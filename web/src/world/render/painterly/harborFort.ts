import { WATER_LEVEL } from '../waterLevel';
import type { MasonryBatch } from './masonry';

// Coordinates in metres. One profile drives both the stonework and the
// indirect light under each oversailing drum and its window reveals.
export const GATE_AXIS = 10;
export const GATE_FLOOR = WATER_LEVEL + 1.65;
export const TOWER_FOOT = GATE_FLOOR - 2.2;
export const KEEP = { x:-151, floor:GATE_FLOOR+.166+.48, height:11.9 };
export const KEEP_DRUM_FOOT = KEEP.floor+KEEP.height+.11;
export const HARBOR_TOWERS = [
  [-136, -3.5, 3.6, 15.5], [-136, 23.5, 3.6, 15.5],
  [-152, -7, 3.2, 14], [-152, 27, 3.2, 14],
  [KEEP.x, GATE_AXIS, 4.2, 18.3],
] as const;

export function drumCourses(radius:number,height:number) {
  const rows = Math.ceil(height / Math.max(.55,Math.min(.82,radius*.28)));
  const rise = height/rows;
  const first = Math.ceil(rows*.65);
  const last = Math.min(rows-1,first+Math.max(2,Math.round(Math.min(2.7,height*.18)/rise)));
  return { rows, rise, first, last };
}

/** A continuous bearing for the battlements. Each bracket sits on a pier or
 * the spandrel, leaving the gate's load-bearing arch and clear width intact. */
export function gateGallery(stone:MasonryBatch) {
  const cap = GATE_FLOOR+7.5;
  for (let i=-8;i<=8;i++) {
    const z=GATE_AXIS+i*1.38;
    stone.box(-133.22,cap-.16,z,.67,.40,1.38,0,i%3===0?'#d8bf97':'#c8ab86');
    stone.box(-133.19,cap-.41,z,.42,.10,1.38,0,'#84665b');
    if (Math.abs(i)===3 || Math.abs(i)===6) continue;
    stone.box(-133.21,cap-.56,z,.53,.21,.51,0,'#a18c79');
    stone.box(-133.29,cap-.81,z,.31,.29,.40,0,'#8c786d');
  }
  for (const side of [-1,1]) {
    for (const offset of [4.05,8.45]) {
      const z=GATE_AXIS+side*offset;
      stone.box(-133.03,cap-.68,z,.83,.24,1.07,0,'#ad9281');
      stone.box(-133.04,GATE_FLOOR+1.43,z,.92,.36,1.19,0,'#917767');
    }
  }
}

function towerSize(index:0|2|4) {
  const [x,z,r,h]=HARBOR_TOWERS[index];
  return `vec4(${[x,Math.abs(z-GATE_AXIS),r,h].map(v=>v.toFixed(3)).join(',')})`;
}

function profile(index:0|2|4) {
  const [,,r,h]=HARBOR_TOWERS[index];
  const {rise,first,last}=drumCourses(r,h*.74);
  const paneCentre = .19*h+(first+last)*rise*.5;
  return towerSize(index)
    + ', vec2(' + paneCentre.toFixed(3)+','+((last-first)*rise*.5).toFixed(3)+')';
}

// Only indirect irradiance is attenuated. The real shadow map and analytic
// pier lights remain independent. World coordinates also work in reflections.
export const FORT_STONE = /* glsl */ `
float beneathLedge(float drop, float reach) {
  return smoothstep(-.035,.07,drop) * (1.-smoothstep(.12,reach,drop));
}
// Match the battered sides of the sea wall and the five tower bases. The
// radius tolerance includes the chord setback of the compact geometry.
vec3 footingLight(vec3 world,vec3 p,vec3 n,vec3 pixel,vec3 fill) {
  float height = world.y-(${WATER_LEVEL.toFixed(3)});
  if (n.y>.38 && n.y<.46) {
    float wall = 16.2+(1.8-height)*(2.4/5.2);
    if (height>1.801 || abs(length(p.xz-vec2(-146.,0.))-wall)>.32) return fill;
  } else if (n.y>.13 && n.y<.19) {
    vec4 tower = p.z<8. ? ${towerSize(4)} : (p.x< -144. ? ${towerSize(2)} : ${towerSize(0)});
    float rise = p.z<8. ? world.y-${KEEP_DRUM_FOOT.toFixed(3)} : p.y;
    float t = rise/(.26*tower.w);
    if (t<0. || t>1. || abs(length(p.xz-tower.xy)-tower.z*(1.32-.18*t))>.21) return fill;
  } else return fill;

  // Follow cutStone's stagger and seed exactly. Light catches the worn
  // upper arris while the bed below and the shorter end joints sit in shade.
  bool east = abs(n.x)>abs(n.z);
  float px = max(.003,max(pixel.y,east ? pixel.z : pixel.x));
  float detail = 1.-smoothstep(.08,.26,px);
  vec2 size = vec2(1.25,.56);
  vec2 cell = vec2(east ? world.z : world.x,world.y)/size;
  float row = floor(cell.y);
  cell.x += .5*mod(row,2.)+.37*aHash(vec2(row,3.));
  float seed = aHash(floor(cell)+7.);
  vec2 f = fract(cell);
  vec2 edge = min(f,1.-f)*size;
  float joint = min(edge.x,edge.y);
  float bevel = .047+.034*seed;
  float groove = 1.-smoothstep(.012,bevel+.48*px,joint);
  float lip = 1.-smoothstep(.012,.055+.4*px,abs((1.-f.y)*size.y-bevel));
  fill *= 1.+detail*(.13*lip-.18*groove+.055*(seed-.5));

  // A weathered high-water mark, fixed to the masonry in both views.
  if (height<.95) {
    float wear = aNoise(world.xz*.83);
    float tide = height-(.12+.30*wear+.065*(seed-.5));
    float wet = 1.-smoothstep(-.07-pixel.y,.12+pixel.y,tide);
    float salt = 1.-smoothstep(.012,.071+.5*px,abs(tide-.14));
    fill *= mix(vec3(1.),vec3(.70,.80,.81),wet);
    fill *= 1.+vec3(.21,.18,.12)*salt*detail*(.55+.65*wear);
  }
  return fill;
}
vec3 drumReturn(vec3 p,vec3 n,vec3 fill,vec4 tower,vec2 opening) {
  vec2 q = p.xz-tower.xy;
  float radius = length(q);
  float h = tower.w;
  float drum = 1.-smoothstep(1.16,1.46,radius/tower.z);
  float upper = beneathLedge(.90*h-p.y,1.75);
  float rings = max(beneathLedge(.34*h-p.y,.78),beneathLedge(.64*h-p.y,.76));
  float underside = smoothstep(.12,.68,-n.y);
  float blocked = max(.65*upper,.46*rings);
  blocked = max(blocked, .66*underside);
  float reveal = abs(p.y-opening.x);
  vec2 aperture = vec2(min(abs(q.x),abs(q.y)),max(0.,reveal-opening.y));
  float window = (1.-smoothstep(.17,1.42,length(aperture))) *
                 smoothstep(.75,.94,radius/tower.z);
  vec3 lamp = vec3(.66,.245,.048)*window*(.28+.72*underside);
  return mix(fill, fill*(1.-blocked)+lamp, drum);
}
vec3 fortLight(vec3 world,vec3 n,vec3 fill) {
  vec3 pixel=fwidth(world);
  vec3 p=vec3(world.x,world.y-(${TOWER_FOOT.toFixed(3)}),abs(world.z-${GATE_AXIS.toFixed(1)}));
  if(p.x < -165. || p.x > -127. || p.z > 23. || p.y < -4. || p.y>36.) return fill;
  // The open side of the bay reflects the low western sky. The enclosed
  // courtyard and the lower courses see a smaller solid angle of water.
  float openBay = smoothstep(-.65,.88,dot(n.xz,uSun.xz/max(.001,length(uSun.xz))));
  float above = smoothstep(1.5,14.,p.y);
  vec3 local = fill * mix(vec3(.51,.56,.67),vec3(.93,.93,.96),above);
  local += vec3(.28,.126,.042)*min(vec3(1.),uSunCol)*openBay*(.32+.68*above);
  // The east-facing courses see the broad water surface. Reduce its
  // contribution under the parapet and around the deep central opening.
  float seaView = smoothstep(-.28,.97,n.x) * smoothstep(-142.,-132.7,p.x);
  float tide = (1.-smoothstep(4.,18.,p.y))*smoothstep(.5,3.,p.y);
  vec3 lowBeam = lowSun(uSunCol);
  float sunset = clamp(lowBeam.r-lowBeam.b,0.,1.);
  vec3 returnLight = mix(.18*uSkyCol,vec3(.39,.185,.052),sunset);
  // A broken ribbon of water light reaches the lower courses. The upper
  // gallery reflects the cool sky except on facets turned to the west.
  float arc = smoothstep(-.55,.75, -n.z);
  vec3 bay = mix(vec3(.083,.142,.265),vec3(.55,.237,.067),arc);
  returnLight = mix(returnLight,bay,uDusk);
  local += returnLight*seaView*(.34+.66*tide);
  local=footingLight(world,p,n,pixel,local);
  // The keep's drum now rests on the roof, well above the nave.
  if(p.z < 8. && p.x < -141.) {
    p.y -= ${(KEEP_DRUM_FOOT-TOWER_FOOT).toFixed(3)};
    return p.y>-.3 ? drumReturn(p,n,local,${profile(4)}) : local;
  }
  if(p.z > 8. && p.x < -144.) return drumReturn(p,n,local,${profile(2)});
  if(p.z > 7.5) local=drumReturn(p,n,local,${profile(0)});
  if(p.x>-138. && p.x< -132. && p.z<11.95) {
    float y=p.y-2.2;
    float width = min(abs(p.z-4.05),abs(p.z-8.45));
    float contact = (1.-smoothstep(.4,1.,width))*(1.-smoothstep(-133.32,-133.02,p.x));
    float recess = (1.-smoothstep(-136.2,-133.1,p.x))*(1.-smoothstep(2.47,3.29,p.z));
    float bracket = beneathLedge(7.12-y,1.22);
    local *= 1.-max(max(.45*contact,.67*recess),.55*bracket);
  }
  return local;
}`;
