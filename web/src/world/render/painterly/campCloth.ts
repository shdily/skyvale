import * as THREE from 'three';
import { ADVENTURE_CAMPS } from '../adventureLocations';
import { CAMP_HOMES } from '../lodgeSites';
import { painterlyAir } from './air';
import { CLOTH_WIND } from './meadowPlacement';
import { shadowed } from './paint';

// Keep the pennants in the awning batch. Their second UV interval stays
// attached to the fabric as the lower hem curls in the meadow wind.
export function campPennant() {
  const panel = new THREE.PlaneGeometry(1.10, 1.85, 12, 8);
  const { position, uv } = panel.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const fold = Math.sin(14 * u + v * .74);
    position.setY(i, position.getY(i) - (1-v) * (.34 - .68 * Math.abs(u-.5)));
    position.setZ(i, (.035 + .04 * (1-v)) * fold);
    uv.setX(i, u + 2);
  }
  panel.computeVertexNormals();
  return panel;
}

// Embroidered outlines are in fabric coordinates, so they stay attached as
// the pennant turns. Taper a thread out when it becomes smaller than a pixel.
const stitching=/* glsl */ `
  float wovenLine(float distanceToSeam,float width,float px) {
    return (1.-smoothstep(width-px,width+px,abs(distanceToSeam)))*min(1.,2.*width/px);
  }

  float campEmblem(vec2 p,float district,float px) {
    vec2 a=abs(p);
    float circle=length(a);
    float detail;
    if(district<.5){
      // Four lobes around a knot of pollen in the flower village.
      vec2 petal=vec2(max(a.x,a.y)-.159,min(a.x,a.y)*1.26);
      detail=abs(length(petal)-.107);
      detail=min(detail,abs(circle-.071));
    }else if(district<1.5){
      // A double tide breaking beneath a pearl at the coastal inn.
      float tide=p.y+.098-.067*cos(16.*p.x);
      detail=min(abs(tide),abs(tide+.078))+.85*max(0.,a.x-.246);
      detail=min(detail,abs(length(p-vec2(0.,.125))-.087));
    }else{
      // A narrow compass rose with a second ring at the high pass.
      float star=max(a.x,a.y)+2.14*min(a.x,a.y);
      detail=min(abs(star-.292)*.48,abs(circle-.092));
    }
    return max(wovenLine(circle-.334,.011,px),wovenLine(detail,.018,px));
  }
`;

export function campCloth(dye: string) {
  const sectors = ['sector-start', 'sector-arch', 'sector-deep'];
  const district = Math.max(0, sectors.findIndex(id => ADVENTURE_CAMPS[id].cloth === dye));
  const sector = sectors[district], cx = ADVENTURE_CAMPS[sector].x;
  const centre = (use: 'companions' | 'routes') =>
    CAMP_HOMES.find(home => home.sector === sector && home.use === use)!.x;
  const loom = new THREE.Vector3(cx, district, .5 * (centre('companions') + centre('routes')) - cx);
  const varyings = 'varying vec4 vFabric; varying vec3 vWorld; uniform vec3 uCampLoom;';
  const cloth=shadowed(painterlyAir(),{
    key:'camp-cloth',side:THREE.DoubleSide,
    vertexPars:varyings+CLOTH_WIND,
    vertex:/* glsl */ `
      vec3 transformed=position;
      // The three lodges have disjoint spans in the camp-local X direction.
      // Original face normals distinguish the pitched cloth, vertical valance
      // and narrow returns without new attributes or another material.
      float localX=position.x-uCampLoom.x;
      float house=localX<uCampLoom.z?2.:localX>0.?1.:0.;
      float surface=abs(normal.z)>.9999?1.:(normal.y>.94&&normal.y<.999?0.:2.);
      vFabric=vec4(uv,surface,house);
      if(uv.x>1.5){
        float drop=1.-uv.y;
        vec2 site=(modelMatrix*vec4(position,1.)).xz;
        float phase=-7.55*windPhase(windField(site))-4.3*drop;
        float wave=sin(phase),ripple=sin(phase*2.17+uv.x*5.7);
        vec2 bend=vec2(drop*(.14+.092*wave+.013*ripple),
          (.067+.034*wave+.013*ripple)*sin(11.*uv.x+wave));
        transformed+=clothOffset(bend*(drop*uWind.z*uHighland));
        vFabric=vec4(uv.x-2.,uv.y,3.,step(0.,localX));
      }
      vWorld=(modelMatrix*vec4(transformed,1.)).xyz;`,
    fragmentPars:varyings+stitching,
    fragment:/* glsl */ `
      vec2 uvCloth=vFabric.xy;
      float surface=vFabric.z,house=vFabric.w,district=uCampLoom.y;
      vec3 dye=diffuseColor.rgb;
      vec3 trim=district<.5?vec3(.99,.538,.149):
        district<1.5?vec3(.89,.83,.555):vec3(.99,.662,.258);
      vec3 shade=district<.5?vec3(.246,.021,.048):
        district<1.5?vec3(.009,.134,.187):vec3(.088,.042,.225);
      vec3 linen=district<.5?vec3(.984,.735,.46):
        district<1.5?vec3(.766,.913,.817):vec3(.927,.775,.919);
      vec3 face=inverseTransformDirection(normal,viewMatrix);
      vec3 crossN=cross(dFdx(vWorld),dFdy(vWorld));
      vec2 duv=max(vec2(.0001),fwidth(uvCloth));
      vec2 metres=uvCloth*(surface>2.5?vec2(1.1,1.85):vec2(3.68,surface<.5?1.7:.29));
      float pixel=max(.0001,length(fwidth(metres)));
      vec3 base=dye;
      float thread=0.;
      if(surface>2.5){
        float px=.62*length(duv*vec2(1.,1.64));
        // Blend the live, bent face with the smooth sewn-in folds.
        if(dot(crossN,crossN)>1e-14)face=normalize(face*.58+normalize(crossN)*.42);
        vec2 p=(uvCloth-vec2(.5,.551))*vec2(1.,1.64);
        float edge=min(.5-abs(p.x),1.64*min(uvCloth.y,1.-uvCloth.y));
        float border=1.-smoothstep(.075-px,.075+px,edge);
        base=mix(base,shade,.83*border);
        base*=.8+.36*uvCloth.y+.072*cos(14.*uvCloth.x+.74*uvCloth.y);
        thread=max(wovenLine(edge-.042,.012,px),wovenLine(edge-.084-.018*house,.005,px));
        thread=max(thread,campEmblem(p,district,px));
        float pendant=abs(p.x)+.87*abs(p.y+.539);
        thread=max(thread,wovenLine(pendant-.083,.015,px));
        float stem=max(abs(p.x),abs(p.y+.403)*.23);
        thread=max(thread,wovenLine(stem,.012,px));
        base=mix(base,linen,.52*(1.-smoothstep(.044-px,.044+px,pendant)));
      }else if(surface>1.5){
        base=mix(shade,dye,.31);
      }else{
        // Nursery, forge and post house: broad bays, narrow waxed gores,
        // and an interleaved pale centre. Each seam continues down the hem.
        float count=3.+2.*house;
        float flow=uvCloth.y;
        float u=clamp(uvCloth.x,.0001,.9999)*count;
        float mid=fract(u)-.5;
        float seam=.5-abs(mid),px=.54*duv.x*count;
        float odd=mix(.5,mod(floor(u),2.),smoothstep(0.,px,seam));
        float contrast=house<.5?.52:(house<1.5?.125:.68);
        base=mix(dye,linen,odd*contrast);
        if(house>.5&&house<1.5)base=mix(base,shade,.39);
        float groove=1.-smoothstep(.004,.067+px,seam);
        float bow=1.-4.*mid*mid;
        float amplitude=1.-smoothstep(.08,.45,px);
        float fold=sin(6.283185*u+.22*sin(flow*4.));
        float ridge=.14*fold+.068*sin(12.56637*u+flow*1.92);
        base*=1.+amplitude*(.126*bow-.31*groove+.56*ridge);
        face=normalize(face+vec3(amplitude*ridge,0.,0.));
        if(surface<.5){
          float inset=min(flow,1.-flow);
          float along=.6*duv.y;
          base*=.72+.28*smoothstep(.0,.38,1.-flow);
          thread=max(wovenLine(inset-.042,.008,along),wovenLine(seam-.046,.008,px));
          float stitch=1.-smoothstep(.24,.35,abs(fract(flow*49.)-.5));
          thread=max(thread,stitch*wovenLine(seam-.078,.009,px)*(1.-smoothstep(.003,.01,duv.y)));
        }else{
          // Woven scallops and a smaller inlaid version of the flag emblem.
          float hem=.116+.285*(1.-bow);
          float across=.58*length(vec2(duv.y,2.28*duv.x*count*abs(mid)));
          base=mix(shade,base,smoothstep(hem-across,hem+across,flow));
          float cord=min(abs(flow-hem),abs(flow-.921));
          thread=wovenLine(cord,.032,across);
          vec2 mark=vec2(mid*3.68/count,(flow-.571)*.29)/.252;
          thread=max(thread,campEmblem(mark,district,pixel*2.21));
          base*=.66+.34*smoothstep(.01,.33,1.-flow);
        }
      }
      // Keep the warp tied to the rest UV and filter both yarn directions.
      float weave=1.-smoothstep(.004,.0105,pixel);
      if(weave>0.){
        float warp=sin(314.159*metres.x);
        float weft=sin(251.327*metres.y+.57*warp);
        base*=1.+weave*(.053*warp+.047*weft+.065*warp*weft);
      }
      vec3 pigment=mix(base,trim,thread);
      float reach=sunReach();
      float beam=(.27+.73*abs(dot(face,uSun)))*reach;
      vec3 col=lit(pigment,beam,.84)+pigment*(lamps(vWorld)+stormLight(vWorld,face));
      col+=trim*thread*cloudSun()*.14;
      gl_FragColor=vec4(air(col,vWorld),1.);`,
  });
  const compile=cloth.onBeforeCompile;
  cloth.onBeforeCompile=(shader,renderer)=>{
    compile.call(cloth,shader,renderer);
    shader.uniforms.uCampLoom={value:loom};
  };
  cloth.color.set(dye);
  return cloth;
}
