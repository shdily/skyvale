import { BELL_LIFT, BELL_TOP, type Shop } from './marketLayout';
import { house } from './marketHouses';
import { type Craft, type Point, cream, ink, lamp, oak, trim, vermilion, LAMP, STONE, TILE, WOOD } from './marketCraft';

const tau=2*Math.PI, signs=[-1,1] as const;
const copper='#c67038', cherry='#ad3437', cobalt='#254a82';
type Face = (u:number, y:number, depth:number) => Point;

function light(c:Craft,at:Face,u:number,bottom:number) {
  const cy=bottom+2.35;
  c.panel(lamp,LAMP,at(u-.64,bottom,3.99),at(u+.64,bottom,3.99),
    at(u+.64,cy,3.99),at(u-.64,cy,3.99));
  const end=(i:number,thick:number,d:number)=>{
    const t=i*Math.PI/6;
    return at(u-(.64+thick)*Math.cos(t),cy+(.94+thick)*Math.sin(t),d);
  };
  for(let i=0;i<6;i++){
    c.panel(lamp,LAMP,at(u,cy,3.99),end(i+1,0,3.99),end(i,0,3.99));
    c.panel(i%2?cream:trim,0,end(i,0,4.04),end(i+1,0,4.04),end(i+1,.21,4.04),end(i,.21,4.04));
  }
  for(const s of signs){
    const a=u+s*.71;
    c.panel(ink,WOOD,at(a-.09,bottom,4.07),at(a+.09,bottom,4.07),at(a+.09,cy,4.07),at(a-.09,cy,4.07));
  }
  c.panel(ink,WOOD,at(u-.056,bottom,4.02),at(u+.056,bottom,4.02),at(u+.056,cy+.91,4.02),at(u-.056,cy+.91,4.02));
  c.panel(ink,WOOD,at(u-.64,cy-.13,4.03),at(u+.64,cy-.13,4.03),at(u+.64,cy,4.03),at(u-.64,cy,4.03));
}

/** Four exposed timber storeys under the clock faces. The lower course
 * rests on the old stone lintel. All moving parts stay on their old axes. */
export function belfry(c:Craft,z:number) {
  c.box('#ffe8bc',0,10.27+BELL_LIFT/2,z,7.94,BELL_LIFT,7.94,STONE);
  const rise=BELL_LIFT/4;
  for(let i=0;i<=4;i++){
    const y=10.27+i*rise;
    c.box(ink,0,y,z,8.57,.33,8.57,WOOD);
    c.box(trim,0,y+.19,z,8.68,.092,8.68);
    if(i===2){
      c.box(cobalt,0,y-.49,z,9.31,.61,9.31,TILE);
      c.box(trim,0,y-.81,z,9.4,.16,9.4);
    }
  }
  for(const s of signs)for(const k of signs){
    c.box(oak,3.93*s,10.27+BELL_LIFT/2,z+3.93*k,.46,BELL_LIFT,.46,WOOD);
  }
  for(let j=0;j<4;j++){
    const a=j*tau/4, s=Math.sin(a), k=Math.cos(a);
    const at:Face=(u,y,d)=>[s*d+k*u,y,z+k*d-s*u];
    for(let i=0;i<4;i++){
      const y=11.61+i*rise;
      for(const u of [-2.19,0,2.19])light(c,at,u,y);
      c.box(i%2?cherry:cobalt,...at(0,y-.17,4.15),7.28,.28,.53,WOOD,0,a);
      for(const u of [-3.26,-1.08,1.08,3.26]){
        c.box(oak,...at(u,y+1.66,4.05),.22,rise,.22,WOOD,0,a);
        c.box(trim,...at(u,y+3.36,4.1),.38,.18,.34,0,0,a);
      }
    }
    const mid=BELL_LIFT+14.38;
    // Four brass sunbursts over the painted dial. Leave room for the
    // moving second hand at radius 1.96 and keep its depth buffer clear.
    for(let l=0;l<12;l++) {
      const angle=tau*(l+.5)/12, d=l%3===0?.51:.27;
      const mark=(r:number,t:number)=>at(r*Math.sin(angle)+t*Math.cos(angle),
        mid+r*Math.cos(angle)-t*Math.sin(angle),4.065);
      c.panel(trim,0,mark(2.94,0),mark(3.08,.105),mark(3.1+d,0),mark(3.08,-.105));
    }
    for(const dir of signs){
      c.beam(oak,at(dir*2.48,BELL_LIFT+20.22,2.49),at(dir*.86,BELL_LIFT+22.2,2.49),.23);
    }
  }
}

type Course = readonly [number,number];
/** Double-curved copper bell cap, barrel-tile rows, edge fillets and
 * gilded ribs. Its widest cross section fits the existing square cornice. */
export function bellRoof(c:Craft,z:number) {
  const tiles:Course[]=[[5.48,22.56],[5.51,22.79],[4.19,23.52],[3.05,24.46],
    [2.39,24.98],[2.29,25.46],[2.72,25.75],[2.51,25.99],[1.51,26.74],
    [.86,27.81],[.41,28.76],[.21,29.11]];
  const count=c.compact?24:32;
  const point=(i:number,j:number,lift=0,offset=0):Point=>{
    const [radius,h]=tiles[j], a=i*tau/count, s=Math.sin(a), k=Math.cos(a);
    return [(radius+lift)*s+offset*k,BELL_LIFT+h,z+(radius+lift)*k-offset*s];
  };
  for(let i=0;i<count;i++){
    for(let j=0;j<tiles.length-1;j++){
      const band=j===0||j===5||j===6||j===10;
      const pigment=band?trim:j<5?i%4===0?'#c14737':cherry:cobalt;
      c.panel(pigment,band?0:TILE,point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1));
      if(i%(count/8)===0 && !band){
        const w=j<5?.092:.059;
        c.panel(trim,0,point(i,j,.047,-w),point(i,j,.047,w),
          point(i,j+1,.047,w),point(i,j+1,.047,-w));
      }
    }
    c.panel(ink,WOOD,point(i+1,0),point(i,0),point(i,0,-1.55),point(i+1,0,-1.55));
  }
  c.column(trim,0,BELL_TOP-1.41,z,.32,.48);
  c.column(trim,0,BELL_TOP-.8,z,.085,1.52);
  c.pennant(vermilion,[0,BELL_TOP-.04,z],[0,BELL_TOP-1.11,z],[2.17,BELL_TOP-.8,z]);
}

// Warm tiles dominate the approach. The turquoise shutters tie the market
// to its harbour. Keep the stalls, identifying sign colours and plan intact.
const tiles = {
  gable:'#ce553b', hip:'#bd5031', twin:'#99433d', arcade:'#b6363c',
  tower:'#245b79', dormer:'#d84939',
} satisfies Record<Shop['style'],string>;

export function marketFront(c:Craft,shop:Shop) {
  const {x,z,h,w,d,style}=shop;
  house(c,{...shop,tile:tiles[style]});
  const f=z<0?1:-1, face=z+f*d/2, level=h>10?9:(h+4.35)*.5;
  // Brass diamond glazing bars on the upper three bays. They stand just
  // proud of the existing pane and are part of the same block draw.
  for(const j of [-1,0,1]) {
    const cx=x+j*w*.325;
    const p=(u:number,v:number):Point=>[cx+u,level+v,face+f*.217];
    for(const s of signs)for(const a of signs){
      c.panel(trim,0,p(.035*s,.751*a),p(.61*s,.025*a),p(.51*s,.025*a),p(.035*s,.625*a));
    }
  }
  if(style==='gable'||style==='twin'){
    const half=style==='twin'?w*.25+.225:w*.5+.55;
    const rise=style==='twin'?4.1:4.95;
    for(const centre of style==='twin'?[x-w*.25,x+w*.25]:[x]){
      for(const s of signs){
        const y=h+rise, tip=face+f*.86;
        const p=(t:number,dy:number):Point=>[centre+s*half*t,y-rise*t+dy,tip];
        c.panel(copper,0,p(0,.085),p(1,.085),p(1,-.05),p(0,-.05));
        for(let i=0;i<9;i++) {
          const a=i/9,b=(i+1)/9;
          c.panel(i%2?copper:trim,0,p(a,-.05),p(b,-.05),p(a+(b-a)*.55,-.27));
        }
      }
    }
  } else {
    // A convex fascia catches sunset at the downhill edge of the hip.
    const lip=z+f*(d*.5+.86), run=w*.5+.72;
    const n=Math.ceil(2*run/.55);
    for(let i=0;i<n;i++){
      const start=x-run+i*run*2/n, end=x-run+(i+1)*run*2/n, mid=(start+end)*.5;
      const point=(u:number,dy:number,dz:number):Point=>[u,h+dy,lip+dz*f];
      c.panel(i%3?copper:'#f49853',TILE,point(start,.07,-.046),point(mid,.15,.018),
        point(mid,-.18,.046),point(start,-.045,-.046));
      c.panel(i%3?copper:'#f49853',TILE,point(mid,.15,.018),point(end,.07,-.046),
        point(end,-.045,-.046),point(mid,-.18,.046));
    }
  }
}
