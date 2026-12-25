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
      float isWall = smoothstep(.0,.045,vApron);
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
      col += totalEmissiveRadiance * plot*(.65*contour+.16*grid);
      gl_FragColor = vec4(air(col,vWorld),1.);`,
  });
  material.vertexColors = true;
  material.emissive.set(accent);
  return material;
}
