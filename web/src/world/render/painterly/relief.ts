import { painterlyAir } from './air';
import { shadowed } from './paint';

/** The plot and the apron share vertices. Measure masonry along the arc, and
 * keep all diagnostic lines in the plot's original Cartesian coordinates. */
export function reliefMaterial(radius: number, accent: string) {
  const varyings = 'varying vec3 vPlot, vWorld, vSurface; varying float vApron;';
  const material = shadowed(painterlyAir(), {
    key: 'survey-relief-' + radius,
    vertexPars: varyings+'attribute float apron;',
    vertex: `#include <begin_vertex>
      vPlot = position;
      vWorld = (modelMatrix * vec4(position,1.)).xyz;
      vSurface = mat3(modelMatrix)*normal;
      vApron = apron;`,
    fragmentPars: varyings+`
      float reliefLine(float d, float w, float px) {
        return (1.-smoothstep(max(0.,w-.5*px),w+.5*px,abs(d)))*min(1.,2.*w/px);
      }`,
    fragment: `
      float px = max(.001,.72*(length(dFdx(vPlot))+length(dFdy(vPlot))));
      float theta = atan(vPlot.z,vPlot.x+.00001)/6.2831853+.5;
      float h = vPlot.y-1.65;
      float row = floor(h/.54);
      float unit = theta*60.+.5*mod(row,2.);
      vec2 id = vec2(mod(floor(unit),60.),row);
      vec2 cells = fract(vec2(unit,h/.54));
      vec2 local = min(cells,1.-cells)*vec2(1.62,.54);
      float joint = min(local.x,local.y);
      vec2 brushUV = vec2(theta*96.,h)*vec2(.75,3.85);
      float wash = aNoise(brushUV + .54*aNoise(vPlot.xz));
      float seed = aHash(id);
      vec3 stone = mix(vec3(.185,.236,.295),vec3(.46,.44,.35),.12+.72*seed);
      stone *= .88+.11*smoothstep(.36,.52,wash)+.08*aNoise(vPlot.xz*.34);
      stone *= 1.-.56*reliefLine(joint,.019,px)
        +.24*reliefLine(joint-.043,.021,px)*step(.5,cells.y);
      float edge = max(.005,fwidth(vApron));
      float ledge = 1.-smoothstep(.11-edge*.5,.11+edge*.5,vApron);
      float cap = reliefLine(vApron-.081,.018,edge);
      float sill = reliefLine(h-.36,.055,px);
      float seam = reliefLine(vApron-.135,.022,edge);
      stone = mix(stone,vec3(.121,.175,.208),ledge);
      stone *= (1.-.54*seam)*(.54+.46*smoothstep(0.,.83,h));
      vec3 metal = mix(vec3(.33,.154,.047),vec3(.88,.599,.22),wash);
      stone = mix(stone,metal,max(cap,sill));
      // Each of the eighteen bays between the stone ribs gets a bronze
      // sun over an inlaid mountain profile. Leave the survey plot clear.
      float isWall = smoothstep(.0,.045,vApron);
      vec2 bay = vec2((fract(theta*18.)-.5)*5.6,h-2.24);
      float r = length(bay);
      float inlay = smoothstep(.18,.35,vApron)*(1.-smoothstep(.075,.18,px));
      float disc = 1.-smoothstep(.97-px,.97+px,r);
      float horizon = max(.16-abs(bay.x+.22),-.09-abs(bay.x-.44)*.81);
      float rays = abs(bay.x)+abs(bay.y-.47);
      float snow = reliefLine(bay.y-horizon,.036,px);
      float star = reliefLine(rays-.19,.037,px);
      float orbit = max(reliefLine(r-1.,.048,px),reliefLine(r-1.15,.019,px));
      float bar = reliefLine(bay.y,.042,px)*step(1.16,abs(bay.x));
      vec3 slate = mix(vec3(.032,.082,.154),.49*stone,smoothstep(-.42,.63,bay.y));
      slate = mix(slate,mix(vec3(.13,.29,.31),stone,.34),1.-smoothstep(horizon-px,horizon+px,bay.y));
      stone = mix(stone,slate,disc*inlay);
      float trim = max(max(star,snow)*disc,max(orbit,bar))*inlay;
      stone = mix(stone,metal,trim);
      vec3 n = normalize(vSurface);
      float sun = smoothstep(-.12,.68,dot(n,uSun))*sunReach();
      vec3 pigment = mix(diffuseColor.rgb,stone,isWall);
      vec3 col = lit(pigment,sun,.63+.36*n.y);
      float plot = 1.-smoothstep(${(radius*.92).toFixed(3)},${(radius*1.04).toFixed(3)}, length(vPlot.xz));
      float elevation = vPlot.y*.95;
      float band = abs(fract(elevation+.5)-.5);
      float stepY = max(.001,fwidth(elevation));
      float contour = reliefLine(band,.025,stepY);
      vec2 coord = vPlot.xz*.36;
      vec2 gridD = abs(fract(coord+.5)-.5)/max(fwidth(coord),vec2(.001));
      float grid = 1.-smoothstep(.0,1.3,min(gridD.x,gridD.y));
      col += vec3(.35,.167,.036)*trim + totalEmissiveRadiance*disc*inlay*
        (.32*star+.125*snow+.08*reliefLine(r-.87,.04,px));
      col += totalEmissiveRadiance * plot*(.65*contour+.16*grid);
      gl_FragColor = vec4(air(col,vWorld),1.);`,
  });
  material.vertexColors = true;
  material.emissive.set(accent);
  return material;
}
