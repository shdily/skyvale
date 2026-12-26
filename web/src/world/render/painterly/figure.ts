// Normal-state diffuse and rim light from Small Magic v2.2.1 wizard.js (MIT, Copyright (c) 2026 Patch).
// Cel paint adapted from Painted Valley, src/valley/wanderer.js (MIT, Copyright (c) 2026 Patch).
// A separate shade colour, a cut between light and shade, and deeper wedges at the cloak hem.
import * as THREE from 'three';
import { painterlyAir } from './air';
import { studioLight } from './studioLight';
import { shadowed } from './paint';

export const figureOutdoors = { value: 1 };
const modes = { plain: 0, mantle: 1, wing: 2, eye: 3, guardian: 4, voyager: 5, tails: 6,
  flank: 7, quill: 8, down: 9, story: 10 };
const varyings = 'varying vec3 vFigureWorld; varying vec3 vFigureNormal; varying vec2 vFigureUV;';

const voyageCloth = /* glsl */ `
      varying float vPleat;
      // Embroidery is laid out on the unbent panel. Screen derivatives soften
      // the thread as the cloth turns away or the camera pulls back.
      float silkLine(float distanceToThread, float radius, float px) {
        return (1.-smoothstep(max(0.,radius-px),radius+px,abs(distanceToThread)))
          * min(1.,radius*1.6/px);
      }
      vec3 voyageCloth(vec2 uv, vec3 dye, bool mantle) {
        float px = max(.0006, .65*length(fwidth(uv)));
        float side = min(uv.x,1.-uv.x);
        float along = uv.y;
        float t = 1.-along;
        float u = uv.x-.5;
        float pleat = vPleat;
        float valley = smoothstep(-.36,.57,pleat)*smoothstep(.04,.66,t);
        float shade = smoothstep(mantle ? .68 : .30, mantle ? .99 : .68,along);
        float thread = sin(uv.x*390.+pleat*2.) * sin(along*512.);
        vec3 cloth = dye * mix(vec3(1.14,1.02,.91),vec3(.43,.52,.76),valley);
        cloth *= (1.-.47*shade)*(1.+.09*thread*(1.-smoothstep(.002,.009,px)));
        float hem = min(side*(mantle ? .84 : .45),along);
        float piping = silkLine(hem-.014,.008,px);
        float seam = silkLine(hem-.034,.0035,px);
        float arch = .070 + .028*abs(sin(uv.x*12.56637));
        float braid = silkLine(along-arch,.005,px)*smoothstep(.035,.06,hem);
        cloth *= 1.-.38*(1.-smoothstep(.015,.053,hem));
        vec3 gold = mix(vec3(.49,.245,.068),vec3(.97,.70,.27),.52-.43*pleat);
        float stitch = max(piping,max(.78*seam,.76*braid));
        if (mantle) {
          // A four-point bearing, a pair of broken arcs and a falling bead.
          vec2 p = vec2(u*.72,along-.52);
          vec2 q = abs(p);
          float star = max(q.x,q.y*.77)+2.2*min(q.x,q.y*.77);
          float disk = length(p);
          float arc = silkLine(disk-.119,.006,px)*smoothstep(.01,.037,min(q.x,q.y));
          float petal = silkLine(star-.145,.011,px*1.9);
          float axis = silkLine(u,.004,px)*smoothstep(.22,.27,along)*(1.-smoothstep(.32,.39,along));
          float drop = silkLine(q.x+abs(along-.226)*.54-.022,.006,px);
          float gem = q.x+q.y*.73;
          cloth *= 1.-.33*(1.-smoothstep(.030,.044,gem));
          cloth = mix(cloth,vec3(.055,.34,.39),1.-smoothstep(.018-px,.021+px,gem));
          stitch = max(stitch,max(max(arc,petal),max(axis,drop)));
          stitch = max(stitch,silkLine(gem-.031,.007,px));
        }
        return mix(cloth,gold,stitch);
      }
`;

export function figurePaint(color: THREE.ColorRepresentation, mode: keyof typeof modes = 'plain',
  options: THREE.MeshLambertMaterialParameters = {}) {
  const cloth = mode === 'voyager' || mode === 'tails';
  const material = shadowed(painterlyAir(), {
    key: cloth ? 'painted-drape' : 'painted-figure', side: options.side,
    vertexPars: varyings + (cloth ? 'attribute float aPleat; varying float vPleat;' : ''),
    vertex: `#include <begin_vertex>
      vFigureNormal = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vFigureUV = uv;
      ${cloth ? 'vPleat = aPleat;' : ''}`,
    project: `#include <project_vertex>
      vFigureWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    fragmentPars: varyings + studioLight + `uniform float paintMode, figureExterior, uNight;` + (cloth ? voyageCloth : ''),
    fragment: `
      vec3 n = normalize(vFigureNormal);
      // PlaneGeometry faces forward. Seen from behind the traveller, the
      // visible wool receives light on the opposite side from the lining.
      ${cloth ? 'if (!gl_FrontFacing) n = -n;' : ''}
      if (paintMode==8. && !gl_FrontFacing) n = -n;
      vec3 eye = normalize(cameraPosition-vFigureWorld);
      float visibility = sunReach();
      float light = smoothstep(-0.1, 0.55, dot(n, uSun)) * visibility;
      vec3 pigment=diffuseColor.rgb;
      float deep=0.;
      ${cloth ? 'pigment = voyageCloth(vFigureUV,pigment,paintMode==5.);' : ''}
      if (paintMode==7.) {
        // UV.x runs from rump to shoulder on both sides of the saddle.
        vec2 p=vFigureUV;
        float h=p.y-.07*sin(10.*p.x)-.026*sin(25.*p.x);
        float px=max(.003,length(fwidth(p)));
        pigment=mix(vec3(.038,.28,.32),pigment,smoothstep(.19,.61,h));
        pigment=mix(vec3(.85,.74,.47),pigment,smoothstep(.115-px,.143+px,h));
        vec2 chain=vec2(7.*p.x,h*5.);
        float drop=abs(fract(chain.x)-.5)+abs(chain.y-2.55);
        float fleck=1.-smoothstep(.15-px*4.,.21+px*4.,drop);
        pigment=mix(pigment,vec3(.51,.87,.69),fleck*smoothstep(.09,.24,p.x)*(1.-smoothstep(.66,.82,p.x)));
        float curl=h-.352-.018*cos(44.*p.x);
        pigment=mix(pigment,vec3(.14,.62,.57),.82*(1.-smoothstep(.012,.028+px,abs(curl))));
      } else if (paintMode==8.) {
        // UVs follow each flight feather. Separate the shaft, vanes, and
        // the worn gilt band just before the blue-green tip.
        float x=vFigureUV.x*2.-1., t=vFigureUV.y;
        float width=max(.001,fwidth(x));
        float shaft=1.-smoothstep(.026,.059+width,abs(x));
        float edge=smoothstep(.79-width,.98,abs(x));
        float v=t-.108*abs(x)-.031*x;
        float band=1.-smoothstep(.009,.021+fwidth(v),abs(v-.714));
        float filament=v*34.;
        float brush=cos(filament*6.28318)*(1.-smoothstep(.12,.45,fwidth(filament)));
        pigment=mix(vec3(.014,.093,.19),pigment,smoothstep(.14,.76,v));
        pigment=mix(pigment,vec3(.54,.92,.78),smoothstep(.72,.95,v));
        pigment*=1.+.12*brush+.14*x;
        pigment=mix(pigment,vec3(.98,.59,.17),.85*band);
        pigment=mix(pigment,vec3(.83,.94,.74),shaft*.82*min(1.,.18/width));
        pigment*=1.-.50*edge;
      } else if (paintMode==9.) {
        float tuft=vFigureUV.x*22.+.25*sin(vFigureUV.y*9.);
        float grain=cos(tuft*6.28318)*(1.-smoothstep(.18,.5,fwidth(tuft)));
        pigment*=mix(vec3(.48,.62,.85),vec3(1.26,1.27,1.08),smoothstep(.08,.86,vFigureUV.y));
        pigment*=1.+.078*grain;
      } else if (paintMode==1.) {
        float drop=1.-vFigureUV.y;
        float across=vFigureUV.x*5.+0.2*sin(vFigureUV.x*23.);
        float wedge=abs(fract(across)-0.5);
        float limit=0.13*smoothstep(0.28,1.,drop);
        deep=(1.-smoothstep(limit,limit+0.024,wedge))*smoothstep(0.28,0.4,drop);
        float trim=min(min(vFigureUV.x,1.-vFigureUV.x),vFigureUV.y);
        pigment=mix(vec3(0.93,0.62,0.19),pigment,smoothstep(0.022,0.038,trim));
      } else if (paintMode==2.) {
        float rib=abs(vFigureUV.x-0.5-0.055*sin(vFigureUV.y*5.));
        float fan=abs(fract(vFigureUV.y*5.5-abs(vFigureUV.x-0.5)*2.8)-0.5);
        float line=max(1.-smoothstep(0.012,0.035,rib),1.-smoothstep(0.014,0.06,fan));
        pigment*=mix(0.73,1.17,vFigureUV.y);
        pigment=mix(pigment,vec3(0.12,0.32,0.37),0.65*line);
      } else if (paintMode==3.) {
        vec2 uv=vFigureUV*2.-1.;
        pigment=mix(vec3(0.18,0.72,0.68),vec3(0.019,0.035,0.048),smoothstep(0.60,0.77,length(uv)));
        pigment=mix(vec3(0.012,0.018,0.025),pigment,smoothstep(0.25,0.36,length(uv)));
        pigment=mix(pigment,vec3(1.),1.-smoothstep(0.09,0.19,length(uv-vec2(-0.22,0.32))));
      }
      pigment *= mix(vec3(1.0), vec3(0.64, 0.64, 0.8), deep);
      vec3 col = lit(pigment, light, 0.35 + 0.65 * (n.y * 0.5 + 0.5));
      col += pigment * uSunCol * pow(1.0 - abs(dot(n, eye)), 3.0) * 0.4 * visibility;
      col += pigment * lampsOnFace(vFigureWorld,n) + totalEmissiveRadiance;
      if (paintMode==10.) {
        vec3 key = normalize(vec3(0.,.88,0.) + eye*.55 + uSun*.68);
        vec3 fill = studioLight(pigment,n,eye,key,vFigureUV);
        fill *= mix(vec3(1.),vec3(.65,.73,1.),uNight) * (.86 + .15*visibility);
        col = mix(col,fill + totalEmissiveRadiance,.73 - .20*uNight);
      }
      if (paintMode==5. || paintMode==6.) {
        col = mix(col, pigment * vec3(1.,.89,.93), .38 * (1.-uNight));
      }
      if (paintMode==4.) {
        // Follow the local fur and feather direction. Fade the marks before they alias.
        float streak = vFigureUV.x*32.0 + 0.34*sin(vFigureUV.y*14.0);
        float coverage = 1.0-smoothstep(0.16,0.47,fwidth(streak));
        float fleck = smoothstep(0.5,0.96,cos(streak*6.28318))
          * smoothstep(0.06,0.82,sin(vFigureUV.y*37.0 + floor(streak+0.5)*9.0));
        float edge = abs(dot(n,eye));
        float width = max(0.025,fwidth(edge));
        float ink = 1.0-smoothstep(0.10-width,0.18+width,edge);
        col += pigment * vec3(0.27,0.19,0.13) * (0.72+0.28*n.y);
        col *= 1.0 + coverage*(0.22*fleck-0.02);
        col *= 1.0 - 0.42*ink*(1.0-smoothstep(0.15,0.6,width));
      }
      col=mix(col,mix(col,vec3(0.84,0.90,0.93),uFrost*0.36*smoothstep(0.38,0.8,n.y)),figureExterior);
      gl_FragColor=vec4(air(col,vFigureWorld),diffuseColor.a);`,
  });
  material.setValues({ ...options, color });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.paintMode = { value: modes[mode] };
    shader.uniforms.figureExterior = figureOutdoors;
  };
  return material;
}
