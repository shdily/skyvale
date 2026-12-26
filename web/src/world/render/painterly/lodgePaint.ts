import { shadowed } from './paint';
import { painterlyAir } from './air';

// One draw per village interior batch. The room and the grain are in
// independent local frames. No dynamic point lights, added render targets
// or camera-dependent shadow planes. Attenuation is in world metres.
export const SURFACE={timber:0,board:1,wall:2,brass:3,fabric:4,stone:5,stoneDark:6,paper:7,clay:8,
  bronze:9,map:10,leaf:11,shell:12,steel:13,opal:14} as const;
const varyings=`
  varying vec3 vRoom,vHomeWorld,vHomeNormal;
  varying vec2 vGrain;
  flat varying vec4 vPaint;
  flat varying vec3 vPlan;
`;
export function lodgePaint(){
  return shadowed(painterlyAir(),{
    key:'inn-lamplight',
    vertexPars:varyings+`
      attribute vec4 ink;
      attribute vec3 room, plan;
      attribute vec2 grain;
    `,
    vertex:`
      #include <begin_vertex>
      vRoom=room; vPlan=plan;
      vPaint=ink; vGrain=grain;
      vHomeWorld=(modelMatrix*vec4(position,1.)).xyz;
      vHomeNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
    `,
    fragmentPars:varyings+`
      float homeLight(vec3 delta,vec3 n) {
        float d2=dot(delta,delta);
        float a=dot(n,delta)*inversesqrt(.012+d2);
        return (.21+.79*max(0.,a))/(.46+1.55*d2);
      }
      float homeBand(float coordinate,float width,float widthPx){
        return 1.-smoothstep(width,width+widthPx,abs(coordinate));
      }
    `,
    fragment:`
      vec3 p=vRoom;
      float w=vPlan.x,d=vPlan.y;
      vec3 n=normalize(vHomeNormal);
      float c=cos(vPlan.z),s=sin(vPlan.z);
      vec3 face=vec3(n.x*c-n.z*s,n.y,n.z*c+n.x*s);
      vec3 tint=vPaint.rgb;
      float kind=vPaint.a;
      // Distance to wall returns, seams and the counter foot.
      vec2 edge=vec2(w-abs(p.x),d-abs(p.z));
      float foot=1.-smoothstep(.04,.68,p.y);
      float corner=1.-smoothstep(.22,1.1,min(edge.x,edge.y));
      float desk=length(max(abs(p.xz-vec2(0.,1.56-d))-vec2(1.37,.40),vec2(0.)));
      float occlusion=1.-foot*max(.38*corner,.54*(1.-smoothstep(0.,.50,desk)));
      float back=p.z+d;
      float front=d-p.z;
      float screenGrain=max(.0001,fwidth(vGrain.y));
      float markPx=max(.002,fwidth(p.x)+fwidth(p.y)+fwidth(p.z));
      float grainX=vGrain.x,grainY=vGrain.y;
      if(kind<1.5){
        // Across the narrow face and along the beam, attenuated before aliasing.
        float line=grainY*43.+1.16*sin(grainX*2.4+sin(18.*grainY))+.41*sin(grainX*7.6+grainY*22.);
        float feather=1.-smoothstep(.012,.057,screenGrain);
        float notch=smoothstep(.57,.83,sin(line)+.16*sin(2.8*line));
        float knots=aNoise(vec2(grainX*1.38,grainY*18.));
        tint*=.84+.36*knots+(.14*sin(.41*line)-.24*notch)*feather;
        tint*=1.-.16*homeBand(p.y-.16,.013,markPx)*corner;
        if(p.y<1.04 && corner>.04 && abs(face.y)<.5){
          float joint=abs(fract((abs(face.x)>.5?p.z:p.x)*3.2)-.5);
          float cut=homeBand(joint,.017,3.2*markPx);
          tint*=1.-corner*(.44*cut+.25*smoothstep(.80,.99,p.y))*(1.-smoothstep(.021,.11,markPx));
        }
        // Worn edges and the shadow from the counter lip.
        if(p.y<1. && desk<.13){
          float groove=homeBand(abs(fract((p.x+.13)*4.)-.5),.014,4.*markPx);
          tint*=1.-.16*groove-.27*smoothstep(.655,.92,p.y);
        }
        if(kind<.5 && face.y>.94 && abs(p.y)<.003){
          float lane=(p.z/(2.*d-.42)+.5)*floor((2.*d-.42)/.42+.5);
          float bevel=abs(fract(lane)-.5);
          tint*=1.+.23*homeBand(bevel-.452,.018,markPx*2.4)*(1.-smoothstep(.015,.08,markPx));
        }
      }else if(kind<2.5){
        float plaster=aNoise3(p*vec3(2.1,3.8,1.5));
        float pass=aNoise3(p*vec3(7.,24.,8.)+plaster);
        tint*=(.84+.224*plaster+.09*pass);
        tint*=1.-.24*homeBand(p.y-1.,.045,markPx)-.16*smoothstep(2.66,3.58,p.y);
        float recess=abs(abs(p.x)-1.92);
        tint*=1.-.28*(1.-smoothstep(.07,.45,recess))*homeBand(p.y-2.29,.064,.15)*step(back,.34);
        // The local warm wash below a lamp falls on cooler coloured plaster.
        tint*=mix(vec3(.75,.81,.98),vec3(1.,.964,.886),smoothstep(.83,2.34,p.y));
      }else if(kind>3.5&&kind<4.5){
        vec2 panel=face.y>.6?p.xz:p.xy;
        float cloth=sin(panel.y*119.)+cos(panel.x*92.);
        tint*=.96+.026*cloth*(1.-smoothstep(.013,.059,markPx));
        float stripe=abs(panel.x);
        if(face.y>.6){
          vec2 q=vec2(panel.x,abs(fract(panel.y*.94)-.5));
          float d1=abs(q.x)+.96*q.y;
          float stitch=homeBand(d1-.245,.018,markPx)+homeBand(d1-.127,.022,markPx);
          float seam=homeBand(stripe-.695,.022,markPx)+homeBand(stripe-.57,.012,markPx);
          tint=mix(tint,vec3(.95,.58,.21),min(1.,.83*stitch+.72*seam));
        }else if(back<.6){
          float frameDist=min(1.41-stripe,.748-abs(p.y-1.49));
          float thread=homeBand(frameDist,.018,markPx)+.65*homeBand(frameDist-.071,.009,markPx);
          float banner=abs(stripe-1.15);
          if(back>.413 && banner<.24){
            float diamond=banner+.51*abs(fract((p.y-1.)*2.08)-.5);
            thread=.73*homeBand(diamond-.142,.013,markPx);
            tint*=.89+.18*cos((stripe-1.15)*33.);
          }else{
            tint*=1.-.42*homeBand(length(vec2(p.x,p.y-1.54))-.56,.11,.105);
          }
          tint=mix(tint,vec3(.91,.524,.176),min(1.,thread));
        }else if(back<2.08 && abs(p.x)<.55){
          float chevron=abs(fract((p.y+stripe*.76)*4.)-.5);
          tint=mix(tint,vec3(.99,.57,.184),.81*homeBand(chevron,.046,4.*markPx));
        }
      }else if(kind>4.5&&kind<6.5){
        float bed=aNoise3(vHomeWorld*vec3(4.4,6.1,4.1));
        tint*=.79+.33*bed+.056*aNoise3(vHomeWorld*16.+bed);
      }else if(kind>7.5&&kind<8.5){
        float glaze=homeBand(p.y-1.225,.019,markPx)+homeBand(p.y-1.291,.008,markPx);
        tint=mix(tint*(.68+.31*abs(cos(26.*atan(face.x,face.z)))),vec3(.9,.54,.185),glaze);
      }else if(kind>9.5&&kind<10.5){
        vec2 chart=vec2(p.x,back-1.56);
        float altitude=aNoise(chart*4.8+.6*aNoise(chart*9.))+aNoise(chart*16.)*.19;
        float bank=smoothstep(.508,.526+markPx,altitude);
        tint*=mix(vec3(.37,.67,.72),vec3(.999,.91,.77),bank);
        float contour=abs(fract(altitude*5.)-.5);
        float route=chart.y-.117*sin(6.*chart.x)-.039*sin(19.*chart.x);
        tint*=1.-.28*homeBand(contour,.021,6.*markPx)*(1.-smoothstep(.007,.025,markPx));
        tint=mix(tint,vec3(.46,.068,.035),homeBand(route,.012,markPx));
      }else if(kind>10.5&&kind<11.5){
        tint*=mix(vec3(.22,.53,.69),vec3(1.27,1.,.71),smoothstep(-.42,.44,face.y));
      }else if(kind>11.5&&kind<12.5){
        vec3 seed=(p-vec3(-.72,1.37,1.56-d))*vec3(1.,.8,1.);
        float spot=aNoise3(seed*15.1)+.17*aNoise3(seed*39.);
        tint=mix(tint,vec3(.071,.529,.486),smoothstep(.689,.734+markPx,spot));
        tint*=.83+.23*face.y+.06*spot;
      }
      float skyMask=1.-smoothstep(-.05,.22,min(edge.x,edge.y));
      float openDoor=1.-smoothstep(.94,1.08+.25*max(0.,front),abs(p.x));
      openDoor*=1.-smoothstep(-.25,5.7,front);
      float day=smoothstep(.04,.59,dot(uSkyCol,vec3(.21,.72,.07)));
      vec3 light=eveningFill(uSkyCol)*(.67+.33*n.y)+lowSun(uSunCol)*max(0.,dot(n,uSun))*sunReach();
      vec3 ambient=mix(vec3(.21,.21,.34),vec3(.37,.43,.56),day);
      vec3 roomLight=ambient*(.73+.19*face.y+.16*face.z);
      // The doorway casts a trapezoid across the inlaid runner. Twin
      // latticed windows project their frame onto the flanking boards.
      roomLight+=openDoor*(.46+.45*day)*vec3(.78,.84,1.03);
      vec2 sill=vec2(abs(p.x)-(d<3.5?2.86:(w+1.32)*.5),front-1.35);
      float window=(1.-smoothstep(.67,.82,abs(sill.x)+.05*abs(sill.y)))
        *(1.-smoothstep(1.07,1.34,abs(sill.y)))*smoothstep(.46,.98,face.y);
      window*=1.-.85*max(homeBand(sill.x,.031,.063+markPx),homeBand(sill.y,.056,.067+markPx));
      // Local daylight through the lattice picks up the colours of the
      // three districts. Keep the rear lamps warm when the sky is dark.
      float grove=smoothstep(103.,153.,vHomeWorld.x)*(1.-smoothstep(293.,355.,vHomeWorld.x));
      float coast=smoothstep(330.,400.,vHomeWorld.x);
      vec3 pane=mix(vec3(1.15,.73,.28),vec3(.43,1.03,.83),grove);
      pane=mix(pane,vec3(.57,.69,1.28),coast);
      float glimmer=.76+.48*aNoise(p.xz*2.7+.3*day);
      roomLight+=window*pane*(.45+.56*day)*glimmer;
      roomLight+=pane*.14*day*(1.-smoothstep(.5,4.1,front))*max(0.,face.y);
      vec3 rearLamps=vec3(1.92,1.73,.577-d);
      float warm=homeLight(rearLamps-p,face)+homeLight(rearLamps*vec3(-1.,1.,1.)-p,face);
      float ceiling=homeLight(vec3(0.,2.89,-.65)-p,face);
      float threshold=homeLight(vec3(0.,2.95,d+.54)-p,face);
      roomLight+=vec3(1.47,.784,.342)*(warm+.94*ceiling+.52*threshold);
      float sealShadow=homeBand(length(p.xy-vec2(0.,1.51))-.57,.102,.088)*step(back,.39);
      roomLight*=1.-.19*sealShadow;
      // The timber baseboards, uprights and ledgers cast a soft contact band.
      roomLight*=1.-.26*corner*foot-.21*corner*smoothstep(2.48,3.28,p.y);
      roomLight+=vec3(.21,.114,.061)*(.56+max(0.,face.y));
      light+=vec3(1.08,.51,.19)*threshold;
      // Only outward-facing plaster/boards receive the outdoor light.
      float outside=max(skyMask,step(.0,-p.y-.14));
      if(face.y>.7&&abs(p.y)<.065){
        // Small indoor lamps cast a second, wider occlusion under the feet.
        // Shade the planks and the runner themselves, including the raised braid.
        vec3 stride=vHomeWorld-uFoot.xyz;
        float sole=(1.-smoothstep(.007,.42,dot(stride.xz,stride.xz)))
          *(1.-smoothstep(.065,.42,abs(stride.y)))*step(.01,uFoot.w);
        occlusion*=1.-.4*sole;
      }
      vec3 pigment=tint*mix(roomLight*occlusion,light,outside);
      if((kind>2.5&&kind<3.5)||(kind>8.5&&kind<9.5)||(kind>12.5&&kind<13.5)){
        vec3 gaze=normalize(cameraPosition-vHomeWorld);
        float rim=1.-clamp(abs(dot(n,gaze)),0.,1.);
        float catchLight=max(dot(face,normalize(vec3(-.31,.77,.55))),0.);
        float copper=step(8.5,kind)*step(kind,9.5);
        vec3 glint=kind>12.5?vec3(.57,.79,.94):vec3(.992,.624,.246);
        pigment+=glint*(.23*rim*rim+.39*pow(catchLight,9.)+.077*warm+.069)*(1.-.7*copper);
        if(kind>12.5)pigment+=vec3(.037,.08,.143)*(.68+.53*face.y);
      }else if(kind>6.5&&kind<7.5){
        float centre=abs(p.y-(p.y>2.5?2.891:1.739));
        float rib=homeBand(abs(fract(p.y*18.)-.5),.043,18.*markPx)*(1.-smoothstep(.016,.052,markPx));
        vec3 outer=mix(vec3(1.52,.503,.123),vec3(1.08,.43,.117),smoothstep(.117,.215,centre));
        float lens=smoothstep(.54,.99,dot(n,normalize(cameraPosition-vHomeWorld)));
        pigment=outer+vec3(.648,.777,.479)*(1.-smoothstep(.0,.183,centre))*(.64+.49*lens);
        pigment*=1.-.17*clamp(rib,0.,1.);
      }else if(kind>13.5){
        pigment=mix(vec3(.037,.387,.54),vec3(.83,1.74,1.52),smoothstep(-.52,.62,face.y+.41*face.x));
      }
      gl_FragColor=vec4(air(pigment,vHomeWorld),1.);
    `,
  });
}
