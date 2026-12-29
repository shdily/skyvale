import * as THREE from 'three';
import { CASTLE } from './highCastleLayout';
import { MARKET, STALLS } from './marketLayout';
import { Craft, FABRIC, LAMP, STONE, WOOD, cream, ink, marketPaint, oak, teal, trim, type Point } from './marketCraft';
import { BAZAAR, BOTH, type Bazaar } from './royalParcels';
import { lathe } from './royalCraft';

export interface MerchantStall {
  readonly id:string;
  readonly name:string;
  readonly shopId:'shop-herbs'|'shop-camp'|'shop-relic';
  /** Player's standing position in the street, never inside the furniture. */
  readonly x:number;
  readonly z:number;
  /** The counter centre also anchors the resident's speaking lane. */
  readonly counterX:number;
  readonly counterZ:number;
  readonly front:number;
}

// In shop-local space the badge and the samples mark the right end of
// the counter. Keep a full character's width free in front of the vendor.
const salesBay=1.38;
function marketShop(id:string,name:string,shopId:MerchantStall['shopId'],stock:'bottles'|'flowers',side:number):MerchantStall {
  const cart=STALLS.find(s=>s.stock===stock&&Math.sign(s.z)===side&&s.x*side<0)!;
  const counterX=MARKET.x+cart.x,counterZ=MARKET.z+cart.z-side*1.16;
  return {id,name,shopId,x:counterX-side*salesBay,z:counterZ-side*1.34,counterX,counterZ,front:-side};
}
const armourer=BAZAAR.find(s=>s.trade==='armour'&&s.z>0)!;
const relicShop:MerchantStall={
  id:'crown-armoury',name:'烛鸢的秘藏',shopId:'shop-relic',
  x:CASTLE.x+armourer.x,z:CASTLE.z+armourer.z+armourer.front*2.05,
  counterX:CASTLE.x+armourer.x,counterZ:CASTLE.z+armourer.z,front:armourer.front,
};
export const MERCHANT_STALLS:readonly MerchantStall[]=[
  marketShop('market-apothecary','杜衡的草药行','shop-herbs','bottles',1),
  marketShop('market-supplies','苔灯的补给站','shop-camp','flowers',-1),
  relicShop,
];

const brass='#c77929',gold='#ffdf88',blue='#243862',moon='#88eff4',wood='#6b3432';
const tones=['#27bca2','#be415f','#3978ca','#f78f37'];
const tau=Math.PI*2;

// Enamel badges face the aisle. Keep the existing hanging signs at right
// angles to these so the trade can also be recognised along the street.
function sign(c:Craft,shop:MerchantStall['shopId'],x:number,y:number,z:number) {
  const hue=shop==='shop-herbs'?teal:shop==='shop-camp'?'#bd4c32':blue;
  const pt=(u:number,v:number,d=.063):Point=>[x+u,y+v,z+d];
  const rim=(i:number,r:number,d:number)=>pt(Math.sin(i*tau/12)*r,Math.cos(i*tau/12)*r,d);
  for(let i=0;i<12;i++) {
    c.panel(wood,WOOD,rim(i,.435,-.055),rim(i+1,.435,-.055),rim(i+1,.435,.05),rim(i,.435,.05));
    c.panel(i%2?trim:gold,0,rim(i,.435,.05),rim(i+1,.435,.05),rim(i+1,.38,.059),rim(i,.38,.059));
    c.panel(hue,FABRIC,rim(i,.38,.059),rim(i+1,.38,.059),pt(0,0,.059));
    c.panel(hue,FABRIC,rim(i,.435,-.055),rim(i+1,.435,-.055),pt(0,0,-.055));
  }
  for(const s of BOTH) {
    c.box(oak,x+s*.61,y,z,.46,.19,.078,WOOD);
    c.pennant(hue,pt(s*.49,.079),pt(s*.77,.079),pt(s*.65,-.305));
    c.puff(trim,x+s*.63,y+.028,z+.081,.053,.053,.035,LAMP);
  }
  if(shop==='shop-relic') {
    for(let i=0;i<8;i++) {
      const a=i*tau/8,r=i%2?.22:.34;
      c.panel(i%2?moon:cream,LAMP,pt(0,0),pt(Math.sin(a-.38)*.101,Math.cos(a-.38)*.101),
        pt(Math.sin(a)*r,Math.cos(a)*r),pt(Math.sin(a+.38)*.101,Math.cos(a+.38)*.101));
    }
    c.puff('#45bded',x,y,z+.073,.088,.088,.053,LAMP);
  } else if(shop==='shop-herbs') {
    c.panel(cream,LAMP,pt(-.09,-.232),pt(.09,-.232),pt(.212,-.094),pt(-.212,-.094));
    c.panel(cream,LAMP,pt(-.212,-.094),pt(.212,-.094),pt(.069,.12),pt(-.069,.12));
    c.box(cream,x,y+.152,z+.074,.136,.13,.018,LAMP);
    c.box(gold,x,y+.218,z+.074,.216,.047,.027);
    c.panel('#49ccb4',0,pt(-.16,-.092,.081),pt(.16,-.092,.081),pt(.089,-.174,.081),pt(-.074,-.174,.081));
  } else {
    c.panel(cream,LAMP,pt(-.226,-.138),pt(.226,-.138),pt(.124,.15),pt(-.124,.15));
    c.puff(cream,x,y+.127,z+.075,.131,.107,.018,LAMP);
    c.box(trim,x,y-.142,z+.076,.498,.056,.033);
    c.puff(gold,x,y-.216,z+.076,.068,.062,.02,LAMP);
  }
}

// Four-sided brass cage around a glowing glass shade. The same time-of-day
// uniform as the district windows lights it at night, with no point lights.
function lantern(c:Craft,x:number,y:number,z:number) {
  c.puff('#ffb648',x,y,z,.14,.194,.14,LAMP);
  for(const s of BOTH) {
    c.box(brass,x,y+s*.179,z,.24,.044,.24);
    for(const v of BOTH)c.box(ink,x+s*.087,y,z+v*.087,.021,.353,.021,WOOD);
  }
  c.puff(gold,x,y-.222,z,.043,.067,.043,LAMP);
}

function vial(c:Craft,x:number,y:number,z:number,r:number,color:string) {
  c.puff(color,x,y+r,z,r,1.12*r,r,LAMP);
  c.column(color,x,y+2.1*r,z,r*.48,r*.91);
  c.column(trim,x,y+2.49*r,z,.62*r,.35*r);
  c.column(wood,x,y+2.82*r,z,.43*r,.34*r,WOOD);
  if(!c.compact)c.puff(cream,x-.31*r,y+1.31*r,z+.88*r,r*.14,r*.27,r*.07,LAMP);
}

// A bevel under each foot and an apron of the same stone as the street.
// Shade only the contact edge of the apron, fading out at the paving joint.
function contact(c:Craft,x:number) {
  for(const s of BOTH) {
    c.panel('#442c29',WOOD,[x-2.548,.071,.526*s],[x+2.548,.071,.526*s],
      [x+2.577,.004,.559*s],[x-2.577,.004,.559*s]);
    // Use the tintable stone extension of marketPaving. The main road
    // shader replaces incoming colours with its own course palette.
    c.panel('#cab6a0',STONE,[x-2.635,.007,.623*s],[x+2.635,.007,.623*s],
      [x+2.57,.007,.545*s],[x-2.57,.007,.545*s]);
    c.panel('#462931',WOOD,[x+s*2.547,.07,-.53],[x+s*2.547,.07,.53],
      [x+s*2.577,.004,.56],[x+s*2.577,.004,-.56]);
  }
}

function shadeEdges(geometry:THREE.BufferGeometry) {
  const {position,pigment}=geometry.attributes;
  for(let i=0;i<position.count;i++) {
    if(position.getY(i)>.008)continue;
    const stone=pigment.array[i*4+3]===STONE;
    const factor=stone ? (Math.abs(position.getZ(i))<.58 ? .26 : 1) : .49;
    for(let j=i*4;j<i*4+3;j++)pigment.array[j]=Math.round(pigment.array[j]*factor);
  }
}

function cladding(c:Craft,x:number,dye:string) {
  contact(c,x);
  const fold='#'+new THREE.Color(dye).multiplyScalar(.7).getHexString();
  for(const s of BOTH) {
    const u=x+2.87*s;
    for(const z of [-3.03,.71]) {
      // Keep the copper ferrule inside the post's original clearance.
      c.box(ink,u,.102,z,.298,.204,.298,WOOD);
      c.box(brass,u,.222,z,.298,.074,.298);
      if(z<0)continue;
      for(const h of [.554,2.868]) {
        c.box(brass,u,h,z,.296,.154,.296);
        c.panel(gold,0,[u-.148,h+.018,z+.149],[u+.148,h+.018,z+.149],
          [u+.148,h+.05,z+.149],[u-.148,h+.05,z+.149]);
      }
      for(const side of BOTH) {
        const a=u+.103*side,b=u+.133*side;
        c.panel('#c7773a',0,[a,.63,z+.14],[b,.63,z+.14],[b,2.79,z+.14],[a,2.79,z+.14]);
      }
    }

    // The fabric is taut at its brass pins and hangs lower in the middle.
    // Offset the embroidery along the folds so it stays sewn to the hem.
    const steps=c.compact?6:10;
    const point=(i:number,row:number,d=0):Point=>{
      const t=i/steps,arc=Math.sin(t*Math.PI);
      return [x+1.57*s+(t-.5)*1.348,.967-.074*arc-row*(.551+.184*arc),
        .576+.025*arc+.009*Math.cos(6*Math.PI*t)+d];
    };
    for(let i=0;i<steps;i++) {
      c.panel(i%3===0?fold:dye,FABRIC,point(i,0),point(i+1,0),point(i+1,1),point(i,1));
      c.panel(trim,0,point(i,.883,.004),point(i+1,.883,.004),point(i+1,.966,.004),point(i,.966,.004));
      if(!c.compact)c.panel(cream,FABRIC,point(i,.113,.003),point(i+1,.113,.003),point(i+1,.138,.003),point(i,.138,.003));
    }
    for(const i of [-1,0,1]) {
      const u=x+s*1.57+i*.356,y=.555+.087*Math.abs(i),w=i?.096:.163;
      c.panel(i?cream:trim,FABRIC,[u-w,y,.616],[u,y-.169,.616],[u+w,y,.616],[u,y+.169,.616]);
      if(!i)c.panel(teal,FABRIC,[u-.092,y,.619],[u,y-.098,.619],[u+.092,y,.619],[u,y+.098,.619]);
    }
  }
}

function scallops(c:Craft,x:number,dye:string) {
  // The seams share the .98 m stripe pitch and front edge of marketStalls.
  for(let j=-3;j<=3;j++) {
    const u=x+j*.98,light=j%2!==0;
    const trimAt=(t:number,lift:number):Point=>[
      u+.98*(t-.5),3.365+.12*(2*t-1)**2+lift,1.519+.017*Math.sin(t*Math.PI),
    ];
    const count=c.compact?4:6;
    for(let i=0;i<count;i++){
      const a=i/count,b=(i+1)/count;
      c.panel(light?dye:gold,FABRIC,trimAt(a,0),trimAt(b,0),trimAt(b,.046),trimAt(a,.046));
    }
    for(const s of BOTH)c.panel(light?dye:cream,FABRIC,[u,3.426,1.53],[u+.117*s,3.478,1.532],
      [u+.191*s,3.562,1.526],[u+.041*s,3.543,1.53]);
  }
}

const glass=[
  ['#226575','#389d94','#7ff6e3'],['#802349','#d04162','#ffb392'],
  ['#264787','#598ed1','#a9edff'],['#ac4c1d','#ef962c','#ffe592'],
];

// Cut glass. Separate the darker liquid, a bright meniscus and the clear
// shoulder, then catch a narrow reflection on one of the forward facets.
function flask(c:Craft,x:number,y:number,z:number,r:number,tint:number) {
  const [dark,body,shine]=glass[tint];
  const n=c.compact?6:8;
  const pt=(i:number,w:number,h:number):Point=>[
    x+Math.sin(tau*(i-.5)/n)*w*r,y+h*r,z+Math.cos(tau*(i-.5)/n)*w*r,
  ];
  for(let i=0;i<n;i++) {
    const j=i+1;
    c.panel(dark,0,pt(i,.61,0),pt(j,.61,0),pt(j,1,.39),pt(i,1,.39));
    c.panel(i===1?dark:body,0,pt(i,1,.39),pt(j,1,.39),pt(j,.93,1.176),pt(i,.93,1.176));
    c.panel(shine,0,pt(i,.93,1.176),pt(j,.93,1.176),pt(j,.93,1.285),pt(i,.93,1.285));
    c.panel(i%3?body:shine,0,pt(i,.93,1.285),pt(j,.93,1.285),pt(j,.348,1.787),pt(i,.348,1.787));
    c.panel(shine,0,pt(i,.348,1.787),pt(j,.348,1.787),pt(j,.348,2.189),pt(i,.348,2.189));
    c.panel(i%2?brass:trim,0,pt(i,.348,2.098),pt(j,.348,2.098),pt(j,.493,2.343),pt(i,.493,2.343));
    c.panel(gold,0,pt(i,.493,2.343),pt(j,.493,2.343),pt(j,.321,2.34),pt(i,.321,2.34));
    c.panel(i%2?oak:wood,WOOD,pt(i,.321,2.34),pt(j,.321,2.34),pt(j,.421,2.753),pt(i,.421,2.753));
    c.panel('#deb071',0,pt(i,.421,2.753),pt(j,.421,2.753),[x,y+2.829*r,z]);
  }
  const d=z+r*Math.cos(Math.PI/n);
  c.panel('#f1fffe',LAMP,[x-.299*r,y+.559*r,d],[x-.171*r,y+.605*r,d],
    [x-.069*r,y+1.068*r,d-.03*r],[x-.252*r,y+1.027*r,d-.03*r]);
  if(!c.compact)c.puff(gold,x+.191*r,y+.798*r,d-.019*r,.167*r,.185*r,.099*r);
}

// The two indigo pottery stalls have a carved 青花 nameboard. The strokes
// and their recessed edge use the same indexed mesh as the shelf.
const inscription=[
  [[1,1,9,1],[2,2.56,8,2.56],[.4,4.13,9.6,4.13],[5,0,5,4.18],
    [2.22,5.36,2,10],[2,5.36,7.86,5.36],[7.74,5.35,7.74,9.8],
    [7.95,9.74,6.48,9.71],[2.25,6.75,7.67,6.75],[2.23,8.14,7.58,8.14]],
  [[.45,1.5,9.55,1.5],[2.77,.05,3.02,2.98],[7.36,.05,7.13,2.98],
    [3.9,3.34,.44,7.07],[2.62,4.9,2.48,9.97],[5.49,3.27,5.49,8.8],
    [9.04,4.26,5.42,7.03],[5.41,8.65,6.22,9.62],[6.05,9.56,9.07,9.56],[8.96,9.68,9.54,8.05]],
];

function nameboard(c:Craft,x:number) {
  c.box(wood,x,2.711,.437,1.419,.78,.124,WOOD);
  c.box(trim,x,2.711,.51,1.333,.719,.036);
  c.box(blue,x,2.711,.534,1.269,.671,.024);
  for(const side of BOTH) {
    c.box(brass,x+.483*side,3.306,.503,.038,.469,.038);
    c.beam(brass,[x+.483*side,3.524,.503],[x+.483*side,3.612,.71],.038,0);
  }
  for(let j=0;j<inscription.length;j++)for(const [a,b,u,v] of inscription[j]) {
    const angle=Math.atan2(b-v,u-a),nx=Math.sin(angle),ny=-Math.cos(angle);
    const line=(width:number,d:number,color:string)=>{
      const pt=(s:number,t:number,w:number):Point=>[x+(j-.5)*.574+(s-5)*.0485+nx*w,
        2.715+(5-t)*.051+ny*w,d];
      c.panel(color,0,pt(a,b,-width),pt(u,v,-width*.81),pt(u,v,width*.81),pt(a,b,width));
    };
    line(.033,.548,'#151427');
    line(.0215,.552,'#ffda84');
  }
}

function produce(c:Craft,x:number,y:number,z:number) {
  const sides=c.compact?8:12;
  const rim=(i:number,t:number):Point=>[x+Math.cos(tau*i/sides)*(.371+t*.097),y+.252*t,
    z+Math.sin(tau*i/sides)*(.15+.044*t)];
  for(let i=0;i<sides;i++) {
    const band=(bottom:number,top:number,tint:string)=>c.panel(tint,WOOD,rim(i,bottom),
      rim(i+1,bottom),rim(i+1,top),rim(i,top));
    band(0,.22,brass);
    band(.22,.52,i%2?'#ac5b2d':'#e9a047');
    band(.52,.81,i%2?'#f8c26e':'#b9763e');
    band(.81,1,'#82482c');
    c.panel(wood,0,rim(i,1),rim(i+1,1),[x,y+.21,z]);
  }
  const oranges=['#ec6431','#ffb82e','#adce43','#fe7d23','#d74a2a'];
  for(let i=0;i<5;i++) {
    const u=x+(i-2)*.154,h=y+.286+.067*(i%2),v=z+(i%2?-.036:.04);
    c.puff(oranges[i],u,h,v,.121,.131,.112);
    c.puff('#588539',u+.047,h+.106,v,.082,.033,.042,0,.49);
  }
  for(let j=-2;j<=2;j++) {
    const u=x+.051*j;
    const base:Point=[u,y+.268,z-.08],tip:Point=[u+.129*j,y+.673-.072*Math.abs(j),z-.104];
    const middle:Point=[u+.076*j,y+.49-.038*Math.abs(j),z-.033];
    c.panel('#368365',FABRIC,base,[middle[0]-.086,middle[1],z-.09],tip,middle);
    c.panel('#88b248',FABRIC,base,middle,tip,[middle[0]+.079,middle[1],z-.09]);
  }
}

function stockRack(c:Craft,x:number,cart:typeof STALLS[number]) {
  const porcelain=cart.stock==='pots';
  if(porcelain)nameboard(c,x);
  if(porcelain||cart.stock==='bottles'||cart.stock==='fruit') {
    for(const s of BOTH) {
      const u=x+1.406*s;
      c.box(wood,u,2.251,.305,1.204,.074,.56,WOOD);
      c.box(trim,u,2.266,.59,1.204,.027,.024);
      for(const side of BOTH) {
        c.box(oak,u+.57*side,2.9,.543,.065,1.347,.068,WOOD);
        c.beam(brass,[u+.57*side,3.525,.543],[u+.57*side,3.61,.71],.047,0);
        c.box(trim,u+.57*side,2.37,.546,.072,.044,.074);
      }
      if(s>0)produce(c,u,2.288,.29);
      else for(let i=-1;i<=1;i++) {
        const dx=u+i*.334;
        flask(c,dx,2.288,.277,i?.133:.156,(i+3)%4);
        if(i!==1)c.box(brass,dx+.165,2.434,.275,.014,.292,.417);
      }
    }
  }
  if(!porcelain)return;
  // The old sample tray ends at z=.365. Keep these bottles below eye
  // level on the narrow ledge, with the larger goods in the two side bays.
  c.box(wood,x,1.145,.481,1.576,.072,.219,WOOD);
  c.box(trim,x,1.153,.596,1.582,.027,.017);
  for(let j=-3;j<=3;j++){
    flask(c,x+j*.217,1.181,.481,j%2?.079:.096,(j+4)%4);
    if(j!==3)c.box(brass,x+(j+.5)*.217,1.197,.477,.016,.054,.193);
  }
}

// The badge, hanging straps and samples share the actual point of sale.
function marketTrim(c:Craft,shop:MerchantStall) {
  const herbs=shop.shopId==='shop-herbs';
  const dye=herbs?teal:'#a73f31';
  const bay=(shop.x-shop.counterX)*shop.front;
  c.box(ink,0,1.019,.589,5.21,.134,.026,WOOD);
  c.box(trim,0,1.076,.604,5.22,.026,.021);
  c.box(oak,bay,1.132,.492,1.68,.046,.209,WOOD);
  for(let i=-3;i<=3;i++){
    const x=bay+i*.231;
    if(herbs||i===0)flask(c,x,1.155,.49,i?.081:.096,(i+4)%4);
    else {
      c.taper(trim,x,1.252,.49,.081,.157);
      c.puff(cream,x,1.175,.49,.038,.041,.038,LAMP);
      c.box(wood,x,1.345,.49,.051,.04,.038);
    }
  }
  c.box(oak,0,3.226,.523,3.34,.102,.15,WOOD);
  for(const s of BOTH) {
    c.box(brass,s*1.47,3.391,.57,.061,.47,.081);
    c.box(trim,bay+s*.19,3.107,.49,.041,.233,.056);
    const light=s<0?-1.41:-.24;
    c.box(oak,light,3.078,.469,.041,.243,.059,WOOD);
    lantern(c,light,2.785,.469);
    for(let i=0;i<3;i++)c.puff(i?trim:gold,s*(1.16+.533*i),1.014,.607,.037,.037,.016);
    c.box(dye,s*.716,.54,.592,.187,.856,.041,FABRIC);
    for(const y of [.266,.837])c.box(trim,s*.716,y,.614,.194,.065,.021);
  }
  sign(c,shop.shopId,bay,2.675,.49);
  if(!herbs)return;
  // Leaf bundles tied to the rack beside the bottles.
  for(const s of BOTH)for(let j=0;j<4;j++){
    const x=s<0?-.85-.088*j:.109+.088*j;
    c.beam(brass,[x,3.214,.485],[x,2.74,.485],.014);
    for(const k of BOTH)c.puff(k===s?'#3e9860':'#8dc95e',x+.036*k,2.664,.49,.062,.192,.036,0,-.39*k);
  }
}

/** The bazaar plots already reserve 3.92 x 1.68 metres in royalClearance.
 * Keep even the brass handles inside those foundations. */
function royalCounter(c:Craft,b:Bazaar) {
  const {x,z,cloth,trade,front:f}=b;
  const post=trade==='post',armour=trade==='armour';
  const high=armour||post;
  const h=high?2.86:2.37;
  c.box(wood,x,.542,z,3.51,.888,1.286,WOOD);
  c.box(ink,x,.091,z,3.61,.184,1.351,WOOD);
  c.box(oak,x,1.022,z,3.815,.146,1.449,WOOD);
  c.box(trim,x,.975,z+f*.728,3.796,.052,.036);
  c.box(cloth,x,.598,z+f*.66,1.346,.761,.032,FABRIC);
  const front=(u:number,y:number,v=.684):Point=>[x+u,y,z+f*v];
  for(const s of BOTH) {
    c.box(ink,x+s*1.693,h/2,z-f*.494,.127,h,.138,WOOD);
    c.box(brass,x+s*1.693,1.291,z-f*.494,.159,.274,.164);
    c.box(trim,x+s*1.693,h-.119,z-f*.494,.167,.051,.191);
    c.box(trim,x+s*.606,.598,z+f*.687,.038,.76,.023);
    c.panel(trim,0,front(0,.34),front(s*.294,.602),front(0,.866),front(s*.103,.602));
    c.box('#9f4936',x+s*1.184,.59,z+f*.653,.84,.51,.044,WOOD);
    c.box(brass,x+s*1.184,.59,z+f*.709,.253,.075,.081);
    c.pennant(cloth,front(s*.866,h-.017,-.427),front(s*1.36,h-.017,-.427),front(s*1.113,h-.439,-.427));
  }
  c.box(blue,x,h,z-f*.494,3.715,.127,.178,WOOD);
  c.box(gold,x,h+.043,z-f*.4,3.624,.031,.02);
  if(b===armourer) {
    sign(c,'shop-relic',x,2.364,z-.383);
    for(const s of BOTH) {
      c.box(brass,x+s*.22,2.754,z-.385,.036,.219,.051);
      c.beam(wood,[x+s*1.416,h,z-.508],[x+s*1.416,h,z+.251],.063);
      c.box(trim,x+s*1.416,2.682,z+.213,.031,.309,.039);
      lantern(c,x+s*1.416,2.375,z+.213);
    }
  } else {
    c.beam(trim,[x,h,z-f*.5],[x,h-.23,z-f*.615],.044,0);
    lantern(c,x,h-.404,z-f*.615);
  }

  // Raised trays, turned ceramics, travel parcels and a distinctly taller
  // armour rack keep their own silhouettes where the street bends.
  const top=1.095;
  switch(trade) {
    case 'armour': {
      c.box(ink,x,1.165,z,1.29,.14,.772,WOOD);
      c.box(cloth,x,1.249,z+.084,1.175,.04,.617,FABRIC);
      for(let j=-2;j<=2;j++) {
        const dx=x+j*.204;
        c.puff(brass,dx,1.288,z+.133,.091,.046,.106);
        c.jewel(j===0?moon:tones[(j+2)%4],dx,1.412,z+.133,.102,j===0?.296:.194,.095,LAMP);
      }
      for(const s of BOTH) {
        const u=x+1.012*s;
        c.box(blue,u,1.387,z-.235,.106,.608,.126,WOOD);
        c.column(brass,u,1.563,z-.063,.428,.146,0,Math.PI/2);
        c.column(blue,u,1.563,z+.024,.372,.052,0,Math.PI/2);
        c.box(gold,u,1.563,z+.062,.101,.694,.041);
        c.box(gold,u,1.563,z+.063,.697,.107,.042);
        c.puff(moon,u,1.563,z+.128,.146,.151,.111,LAMP);
        vial(c,u-.137*s,top,z+.464,.114,s>0?'#ee5964':'#3fcbbc');
      }
      break;
    }
    case 'porcelain':
      for(let j=-2;j<=2;j++) {
        const u=x+j*.648,r=j%2?.223:.311,v=z+f*(j%2?.264:-.119);
        lathe(c,u,v,c.compact?7:10,[[r*.53,top],[r,top+r*.809],[.42*r,top+r*1.631],[r*.5,top+r*2.02]],cream);
        c.column(blue,u,top+r*.849,v,r,.081);
        c.column(trim,u,top+2*r,v,r*.526,.057);
        c.column(ink,u,top+2*r+.022,v,r*.401,.023);
      }
      break;
    case 'tangerines':
    case 'buns':
      for(const s of BOTH) {
        const u=x+s*.797,fruit=trade==='tangerines';
        c.box(oak,u,1.202,z,1.399,.216,1.098,WOOD);
        c.box(trim,u,1.269,z,1.435,.041,1.122);
        c.box(ink,u,1.314,z,1.332,.041,1.029,WOOD);
        for(let j=0;j<10;j++) {
          const dx=u+(j%3-1)*.401,v=z+(Math.floor(j/3)-1)*.314;
          const px=j===9?u:dx,pz=j===9?z:v,y=j===9?1.688:1.433;
          c.puff(fruit?'#f78429':'#ffda91',px,y,pz,.197,.151,.173);
          if(fruit&&j%2)c.puff('#599746',px+.084,y+.113,pz,.116,.038,.063,0,.48);
          if(!fruit)c.puff(cream,px,y+.101,pz,.074,.051,.064);
        }
      }
      break;
    case 'ink':
      for(const s of BOTH) {
        const u=x+s*.92;
        for(let j=0;j<4;j++) c.beam(j%2?oak:trim,[u,1.226,z],[u+(j-1.5)*.179,1.922,z+(j%2-.5)*.236],.039);
        c.taper(blue,u,1.33,z,.298,.469);
        c.column(gold,u,1.523,z,.226,.05);
      }
      c.box(cream,x,1.149,z+f*.124,.896,.102,.713);
      for(let i=-2;i<=2;i++)c.box(ink,x,1.204,z+i*.106+f*.12,i===2?.359:.61,.015,.016);
      break;
    case 'books':
    case 'silk':
    case 'post': {
      const letter=trade==='post',silk=trade==='silk';
      for(let j=-1;j<=1;j++)for(let i=0;i<2+((j+2)%3);i++) {
        const u=x+j*1.02,y=1.19+i*.19;
        const cover=letter?cream:tones[(i+j+5)%4];
        c.box(cover,u,y,z,.89,.187,.786,silk?FABRIC:0);
        if(!letter&&!silk)c.box(cream,u,y,z+.386*f,.819,.112,.026);
        c.box(letter?cloth:gold,u,y,z,.079,.194,.804,FABRIC);
        if(letter)c.puff('#e23b37',u,y,z+.423*f,.072,.071,.031);
      }
      break;
    }
  }
}

type Ground=(x:number,z:number)=>number;
type Feet={x:number;y:number;z:number};

export class MerchantStalls {
  readonly group=new THREE.Group();
  private readonly paint=marketPaint();
  private readonly heights:number[];
  private readonly displays:THREE.BufferGeometry[]=[];
  private disposed=false;

  constructor(ground:Ground,compact:boolean) {
    this.group.name='双城商街';
    this.heights=MERCHANT_STALLS.map(s=>ground(s.x,s.z));
    const add=(c:Craft,name:string,x:number,y:number,z:number,marketFront=0)=>{
      const geometry=c.finish();
      if(marketFront)shadeEdges(geometry);
      this.displays.push(geometry);
      const mesh=new THREE.Mesh(geometry,this.paint);
      mesh.name=name;
      mesh.receiveShadow=!compact;
      mesh.castShadow=!compact;
      const {center,radius}=geometry.boundingSphere!;
      const sign=marketFront||1;
      if(sign<0)mesh.rotation.y=Math.PI;
      mesh.position.set(-sign*center.x,-center.y,-sign*center.z);
      // One draw per block at street level. Native LOD excludes these
      // tabletop details from distant vistas without a frame callback.
      const block=new THREE.LOD();
      block.position.set(x+sign*center.x,y+center.y,z+sign*center.z);
      block.addLevel(mesh,0);
      block.addLevel(new THREE.Group(),radius+(compact?83:124),.09);
      this.group.add(block);
    };
    for(const s of MERCHANT_STALLS) {
      if(s===relicShop)continue;
      const c=new Craft(compact);
      marketTrim(c,s);
      // Bake all seven counters of the same row into the existing shop
      // draw. The south row shares its half-turn with the enamel sign.
      for(const cart of STALLS) {
        if(-Math.sign(cart.z)!==s.front)continue;
        const x=(MARKET.x+cart.x-s.counterX)*s.front;
        cladding(c,x,cart.dye);
        scallops(c,x,cart.dye);
        if(x!==0)stockRack(c,x,cart);
      }
      add(c,s.name,s.counterX,ground(s.counterX,s.counterZ),s.counterZ,s.front);
    }
    // The four outer streets share the level royal paving. Their counters
    // are baked in castle coordinates so merchant and wall plans stay aligned.
    for(const east of BOTH)for(const south of BOTH) {
      const c=new Craft(compact);
      const plots=BAZAAR.filter(b=>b.x*east>0&&b.z*south>0);
      if(!plots.length)continue;
      for(const b of plots)royalCounter(c,b);
      const y=ground(CASTLE.x+plots[0].x,CASTLE.z+plots[0].z);
      add(c,plots.includes(armourer)?relicShop.name:'王城街市',CASTLE.x,y,CASTLE.z);
    }
  }

  nearby(feet:Feet):MerchantStall|undefined {
    if(this.disposed||!this.group.visible)return;
    for(let i=0;i<MERCHANT_STALLS.length;i++) {
      const s=MERCHANT_STALLS[i],royal=s===relicShop;
      const depth=(feet.z-s.counterZ)*s.front;
      // Leave the centre and opposite end of each staffed stall for talk.
      if(Math.abs(feet.y-this.heights[i])<=.85&&Math.abs(feet.x-s.x)<=(royal?1.67:.72)
        &&depth>=(royal?1.21:1.01)&&depth<=(royal?2.99:1.94))return s;
    }
    return;
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    this.group.removeFromParent();
    this.group.clear();
    for(const geometry of this.displays)geometry.dispose();
    this.displays.length=0;
    this.paint.dispose();
  }
}
