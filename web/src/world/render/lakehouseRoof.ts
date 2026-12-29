import { LAKE_HOME } from './lodgeSites';
import type { MasonryBatch } from './painterly/masonry';

const copper='#ca8744', edge='#edba6b', ink='#4e3440';
const teal='#377a82', glaze='#265062', plaster='#e7c99b';
const clay=['#b95641','#b05141','#c46246','#b95b42'];

/** Local u runs along the ridge, positive v faces the stairs. The open
 * room owns the two star windows and bargeboards just outside the stone.
 * Keep these pieces in the lake's existing shadowed masonry runs. */
export function* lakehouseRoof(m:MasonryBatch, compact:boolean) {
  const {at,top,half,d,yaw}=LAKE_HOME;
  const ridge=d+.58, reach=d+.47, length=2*(half+.46);
  const part=(tone:string,u:number,y:number,v:number,w:number,h:number,b:number,
    pitch=0,roll=0)=>{
    const [x,z]=at(u,v);
    m.inlay(x,top+y,z,w,h,b,yaw,tone,pitch,roll);
  };
  const stone=(tone:string,u:number,y:number,v:number,w:number,h:number,b:number)=>{
    const [x,z]=at(u,v);
    m.box(x,top+y,z,w,h,b,yaw,tone);
  };
  const pane=(tone:string,u:number,y:number,v:number,w:number,h:number)=>{
    const [x,z]=at(u,v);
    m.pane(x,top+y,z,w,h,.069,yaw,tone);
  };

  // The gable reveals finish 10 cm outside the wall beneath the timber.
  // Sloping inner fillets close the small steps between courses.
  for(const side of [-1,1]){
    for(let row=0;row<9;row++){
      const y=.4*row+.2;
      stone(row%3?'#ddc39e':'#cfaf8d',side*half,y,0,.2,.4,2*(ridge-y-.068));
    }
    for(const slope of [-1,1]){
      part(ink,side*half,1.81,slope*1.79,.192,4.81,.25,-slope*Math.PI/4);
    }
  }
  yield;

  // Each pan has a glazed shingle field. Tip the lower edge forward a
  // fraction, lapping the next field so the eave has a real stepped profile.
  const rows=4, bays=compact?3:5;
  for(const side of [-1,1]){
    const inset=.168, run=(reach-inset-.085)/rows;
    for(let row=0;row<rows;row++){
      const near=inset+run*row, far=near+run+.018;
      const span=far-near, rise=span-.052;
      const pitch=-Math.atan2(span,rise);
      const depth=Math.hypot(span,rise);
      const mid=.5*(near+far);
      for(let col=0;col<bays;col++){
        const u=(col+.5-bays/2)*length/bays;
        const [x,z]=at(u,side*(mid+.032));
        m.box(x,top+ridge-mid+.036,z,length/bays,depth,.112,
          yaw+(side>0?0:Math.PI),clay[(row+col*3+(side+1))%4],true,pitch);
      }
    }
    // Brass bound verge slates cover the ends of the clay pans.
    for(const end of [-1,1]){
      const u=end*(half+.396);
      part(glaze,u,2.018,side*1.917,.218,4.85,.102,-side*Math.PI/4);
      part(edge,u,2.033,side*1.943,.065,4.84,.052,-side*Math.PI/4);
    }
    part(ink,0,.226,side*(d+.395),length,.19,.119);
    part(copper,0,.25,side*(d+.451),length-.038,.095,.055);
    yield;
  }

  // A low folded cap clears the rider envelope even at the metal seams.
  part(glaze,0,3.626,0,length+.046,.22,.578);
  part(teal,0,3.735,0,length+.07,.074,.39);
  const ties=compact?3:5;
  for(let i=-ties;i<=ties;i++) {
    const x=i*(half+.397)/ties;
    part(i%2?copper:edge,x,3.669,0,.097,.241,.599);
  }

  // Porch-facing reader's dormer. Recess the pair of leaded lights under
  // a cross-gable with a warm compass diamond in the upper reveal.
  const face=2.607;
  stone(plaster,0,1.661,1.969,2.65,1.126,1.276);
  stone(plaster,0,2.332,1.894,1.869,.325,1.418);
  stone(plaster,0,2.581,1.9,1.083,.285,1.39);
  stone(plaster,0,2.771,1.8,.477,.16,1.58);
  part(ink,0,1.735,face+.037,2.146,.933,.136);
  part(copper,0,1.246,face+.107,2.786,.125,.31);
  part(ink,0,2.168,face+.086,2.71,.138,.231);
  part(edge,0,2.223,face+.13,2.586,.039,.181);
  for(const side of [-1,1]){
    const u=side*.462;
    pane(side>0?'#ffc976':'#ffde98',u,1.733,face+.122,.795,.759);
    part(teal,side*1.087,1.717,face+.106,.342,.869,.139);
    part(edge,side*.91,1.726,face+.136,.056,.873,.119);
    part(ink,side*1.224,1.723,face+.142,.105,1.029,.201);
    if(!compact)for(const y of [1.518,1.923])part(copper,side*1.078,y,face+.17,.271,.074,.061);
    const roll=-side*.57;
    part(glaze,side*.8,2.441,1.887,1.984,.197,2.025,0,roll);
    part(teal,side*.8,2.517,1.88,1.998,.115,2.089,0,roll);
    part(edge,side*.8,2.5,2.926,2.013,.091,.088,0,roll);
  }
  part(copper,0,1.726,face+.139,.097,.931,.103);
  part(ink,0,2.502,face+.07,.369,.369,.213,0,Math.PI/4);
  part(edge,0,2.502,face+.18,.229,.229,.122,0,Math.PI/4);
  part(copper,0,2.973,1.892,.139,.119,2.144);
  yield;

  // Opposite pitch. The flue is bedded downslope to leave room for a
  // flared stone cap, a soot-dark throat and four solid lips below roofTop.
  const u=2.1,v=-1.933;
  stone('#99715d',u,1.932,v,.934,1.826,.966);
  for(let j=0;j<3;j++)stone(j===1?'#be7957':'#ca8965',u,2.838+j*.222,v,.846,.222,.894);
  part(ink,u,3.369,v,.978,.106,1);
  stone(plaster,u,3.46,v,1.094,.132,1.134);
  part('#382a39',u,3.551,v,.895,.068,.953);
  for(const s of [-1,1]){
    stone('#a55c48',u,3.636,v+s*.441,1.009,.222,.142);
    stone('#af6949',u+s*.431,3.636,v,.147,.222,.74);
  }
}
