import type { Shop } from './marketLayout';
import { cream, ink, lamp, oak, trim, FABRIC, LAMP, WOOD, type Craft, type Point } from './marketCraft';

const sides=[-1,1];
const copper='#bc6031', pine='#286452';
type Face=(u:number,y:number,depth:number)=>Point;

// These are the wares in the shop windows, including the six guilds whose
// larger signs stand on the roofs. Both galleries keep their open doors.
type Trade='pots'|'pears'|'silk'|'perfume'|'flower'|'dyes'|'tonic'|'grain'|'bun'|'spool';
export function trade({x,z,style}:Shop):Trade {
  switch(style) {
    case 'tower':return 'pots';
    case 'twin':return z<0?'pears':'spool';
    case 'hip':return z<0?'perfume':'dyes';
    case 'gable':return z<0?'flower':'tonic';
    case 'arcade':return z<0?'silk':'bun';
    case 'dormer':return x<0?'grain':'silk';
  }
}

function band(c:Craft,at:Face,hue:string,l:number,r:number,bottom:number,top:number,d:number,k=WOOD) {
  c.panel(hue,k,at(l,bottom,d),at(r,bottom,d),at(r,top,d),at(l,top,d));
}

// A recessed display between the glazing bars and the painted sill. Give
// the wares a folded profile so the two halves catch different light.
function wares(c:Craft,at:Face,kind:Trade,side:number) {
  const atShelf=(u:number,v:number,d=.211):Point=>at(side*u,v-.87,d);
  const leaf=(x:number,y:number,dx:number,dy:number,hue:string,d=.236)=>{
    const pt=(i:number,j:number)=>atShelf(x+dx*i-dy*j,y+dy*i+dx*j,d);
    c.panel(hue,FABRIC,pt(0,0),pt(.47,.29),pt(1,0),pt(.51,-.29));
  };
  if(kind==='grain'||kind==='flower'){
    c.panel(copper,WOOD,atShelf(-.29,0),atShelf(.29,0),atShelf(.45,.34),atShelf(-.45,.34));
    band(c,at,trim,-.48,.48,-.57,-.49,.23);
    for(const j of [-1,0,1]) {
      const u=j*.33,h=j?.71:.89;
      c.panel(pine,FABRIC,atShelf(u*.61-.039,.36),atShelf(u*.61+.039,.36),atShelf(u+.034,h),atShelf(u-.034,h));
      if(kind==='grain') {
        for(const s of sides)leaf(u,h-.23,s*.19,.22,'#dc7b22');
        leaf(u,h-.09,0,.32,trim);
      } else {
        const petal=j<0?'#ef405e':j?'#fb902c':'#ce5287';
        for(const s of sides)leaf(u,h,.2*s,.11,petal);
        leaf(u,h-.02,0,.23,petal,.246);
        leaf(u,h-.17,j>0?.28:-.28,.1,pine);
      }
    }
    return;
  }
  if(kind==='spool'||kind==='dyes'||kind==='silk'){
    for(const j of sides) {
      const mid=j*.285,top=j<0?-.21:.06;
      const hue=kind==='dyes'?j<0?'#1457ac':'#233582':j<0?'#cb305e':'#239580';
      band(c,at,hue,mid-.206,mid+.206,-.83,top,.215,FABRIC);
      for(const y of [-.866,top-.02])band(c,at,copper,mid-.269,mid+.269,y,y+.081,.227);
      c.panel(cream,FABRIC,at(mid-.206,-.67,.23),at(mid-.206,-.59,.23),at(mid+.206,top-.11,.23),at(mid+.206,top-.19,.23));
    }
    return;
  }
  const pear=kind==='pears',jug=kind==='pots';
  const hue=pear?side<0?'#f7a122':'#e7612d':jug?'#168d99':kind==='tonic'?'#1e9566':'#d24f88';
  const shoulder=pear?.34:jug?.53:.42,neck=pear?.076:jug?.23:.16;
  for(const s of sides) {
    const a=atShelf(.24*s,0),b=atShelf(.45*s,shoulder),m=atShelf(0,shoulder,.278);
    c.panel(hue,FABRIC,atShelf(0,0,.278),a,b,m);
    c.panel(hue,FABRIC,m,b,atShelf(s*neck,.73),atShelf(0,.73,.278));
  }
  leaf(-.24,.38,.058,.195,cream,.28);
  if(pear){
    leaf(0,.68,.43,.24,pine,.284);
    leaf(.02,.67,-.1,.27,oak,.285);
  } else {
    band(c,at,jug?copper:oak,-neck,neck,-.145,.031,.262);
    band(c,at,trim,-neck-.086,neck+.086,-.115,-.025,.284);
    if(!c.compact)leaf(-.18,.21,.36,0,cream,.285);
  }
}

// Local axes make the bevel, drip ledge and mullions work on all four
// elevations. Nothing behind the plaster consumes a box or a draw call.
export function casement(c:Craft,b:Shop,x:number,y:number,z:number,sign:number,
                        style:'street'|'display'|'gable'|'rear'|'side'|'inside',side=1) {
  const display=style==='display',street=style==='street', flank=style==='side';
  const daylight=display||street,folded=flank||(c.compact&&!daylight);
  const at:Face=flank?(u,v,d)=>[x+sign*d,y+v,z+u]:(u,v,d)=>[x+u,y+v,z+sign*d];
  const hue=display||style==='inside'?lamp:side<0?'#ffd8a2':'#ffc27b';
  const lip=display?.316:daylight?.269:.207;
  // Splayed reveals run all the way back to the plaster.
  for(const s of sides) {
    c.panel(oak,WOOD,at(.936*s,-1,0),at(.852*s,-.978,.133),at(.852*s,1,.133),at(.936*s,1.039,0));
    if(!folded)c.panel(oak,WOOD,at(s,-1.027,0),at(s,-1.027,lip),at(s,-.877,lip),at(s,-.877,0));
  }
  c.panel(ink,WOOD,at(-.936,1.039,0),at(-.852,1,.133),at(.852,1,.133),at(.936,1.039,0));
  band(c,at,ink,-.852,.852,-.982,1,.133);
  band(c,at,hue,-.712,.712,-.86,.844,.148,LAMP);
  band(c,at,ink,-.052,.052,-.89,.872,.169);
  if(daylight||!c.compact)band(c,at,ink,-.733,.733,.348,.45,.175);
  if(daylight||style==='inside') {
    // Coloured fanlight and a carved, stepped hood.
    for(const s of sides) {
      c.panel(b.trim,WOOD,at(s*.728,.865,.164),at(s*.728,.436,.164),at(s*.367,.865,.164));
      if(!c.compact)c.panel(trim,0,at(s*.733,.463,.177),at(s*.671,.463,.177),at(s*.316,.861,.177),at(s*.38,.861,.177));
    }
    c.panel(b.trim,WOOD,at(-.98,.935,.185),at(.98,.935,.185),at(.83,1.071,.167),at(-.83,1.071,.167));
  }
  if(folded){
    if(!c.compact)band(c,at,copper,-.874,.874,-.923,-.845,.173);
    c.panel(b.trim,WOOD,at(-.94,-1.048,0),at(.94,-1.048,0),at(.852,-.868,.155),at(-.852,-.868,.155));
    return;
  }
  c.panel(ink,WOOD,at(-1,-1.027,0),at(1,-1.027,0),at(1,-1.027,lip),at(-1,-1.027,lip));
  c.panel(b.trim,WOOD,at(-1,-1.027,lip),at(1,-1.027,lip),at(1,-.877,lip),at(-1,-.877,lip));
  c.panel('#b97549',WOOD,at(-1,-.877,lip),at(1,-.877,lip),at(1,-.877,0),at(-1,-.877,0));
  if(!daylight)return;
  if(display)wares(c,at,trade(b),side);
  if(!display&&(c.compact||b.style==='hip'))return;
  for(const s of sides) {
    // Open leaves have contrasting hinge straps, turned outward from the wall.
    const p=(u:number,v:number,d=0)=>at(s*(.88+.417*u),v,.112+.139*u+d);
    c.panel(b.trim,WOOD,p(0,-.89),p(1,-.89),p(1,.76),p(0,.96));
    for(const h of [-.664,.538])c.panel(ink,WOOD,p(0,h,.018),p(1,h,.018),p(1,h+.105,.018),p(0,h+.105,.018));
    if(!c.compact)c.panel(trim,0,p(.5,-.31,.02),p(.21,-.09,.02),p(.5,.132,.02),p(.79,-.09,.02));
  }
}

function fanlight(c:Craft,b:Shop,at:Face) {
  const warm=b.style==='hip'||b.style==='twin';
  const point=(i:number,outer:boolean,d:number)=>{
    const t=Math.PI*i/8;
    return at(Math.cos(t)*(outer?1.441:1.181),2.483+Math.sin(t)*(outer?.992:.749),d);
  };
  for(let i=0;i<8;i++) {
    const stone=i===3||i===4?trim:i%2?oak:ink;
    c.panel(stone,WOOD,point(i,true,.245),point(i+1,true,.245),point(i+1,false,.245),point(i,false,.245));
    c.panel(oak,WOOD,point(i,true,.245),point(i+1,true,.245),point(i+1,true,0),point(i,true,0));
    c.panel(ink,WOOD,point(i,false,.245),point(i+1,false,.245),point(i+1,false,.205),point(i,false,.205));
    c.panel(i%2?lamp:warm?'#ff9b48':'#9bdcce',LAMP,point(i,false,.205),point(i+1,false,.205),at(0,2.483,.205));
    if(i>0)c.panel(ink,WOOD,point(i,false,.224),at(0,2.483,.224),point(i+.155,false,.224));
  }
}

function door(c:Craft,b:Shop,at:Face) {
  fanlight(c,b,at);
  band(c,at,ink,-1.44,1.44,0,2.496,.15);
  band(c,at,b.trim,-1.186,1.186,.052,2.484,.178);
  for(const s of sides) {
    c.panel(oak,WOOD,at(s*1.44,0,0),at(s*1.44,0,.245),at(s*1.44,2.483,.245),at(s*1.44,2.483,0));
    band(c,at,oak,s*1.44,s*1.186,0,2.483,.245);
    band(c,at,ink,s*1.182,s*1.015,0,2.49,.198);
    band(c,at,trim,s*1.4,s*1.218,2.254,2.414,.256);
    // Two inset panels, leaded glazing and shield-shaped hinge plates.
    band(c,at,ink,s*.906,s*.185,.339,1.214,.201);
    band(c,at,b.trim,s*.827,s*.26,.423,1.139,.216);
    band(c,at,lamp,s*.878,s*.231,1.603,2.272,.19,LAMP);
    c.panel(cream,0,at(.554*s,1.644,.209),at(.296*s,1.93,.209),at(.554*s,2.22,.209),at(.811*s,1.93,.209));
    for(const h of [.28,1.398]) {
      c.panel(ink,WOOD,at(1.18*s,h-.092,.242),at(.642*s,h-.042,.242),at(.557*s,h+.036,.242),at(1.18*s,h+.099,.242));
      if(!c.compact)band(c,at,trim,s*.997,s*1.091,h-.047,h+.055,.26);
    }
    const knob=(i:number)=>at(.209*s+.112*Math.cos(i*Math.PI/2),1.394+.155*Math.sin(i*Math.PI/2),.221);
    for(let i=0;i<4;i++)c.panel(i<2?trim:copper,0,knob(i),knob(i+1),at(.209*s,1.394,.316));
  }
  band(c,at,ink,-.058,.058,0,2.47,.215);
  band(c,at,oak,-1.29,1.29,2.358,2.527,.252);
  band(c,at,trim,-1.27,1.27,2.405,2.469,.267);
}

// Hand-blown sconces tucked between the shutter and the portal.
function sconce(c:Craft,at:Face,s:number){
  const p=(a:number,h:number,r:number,d:number)=>at(1.664*s+a*r,2.715+h,d);
  for(const a of sides){
    c.panel(ink,WOOD,p(a,0,.187,0),p(a,0,.187,.241),p(a,.177,.089,.188),p(a,.177,.089,0));
    c.panel(trim,0,p(a,0,.187,.241),p(0,0,0,.305),p(0,.177,0,.229),p(a,.177,.089,.188));
    c.panel(lamp,LAMP,p(a,0,.187,.241),p(0,0,0,.305),p(0,-.493,0,.311),p(a,-.493,.137,.221));
    c.panel(copper,0,p(a,-.493,.137,.221),p(0,-.493,0,.311),p(0,-.629,0,.19));
    c.panel('#f9ad5b',LAMP,p(a,0,.187,.241),p(a,0,.187,.034),p(a,-.493,.137,.034),p(a,-.493,.137,.221));
  }
  band(c,at,ink,s*1.516,s*1.812,2.211,2.273,.315);
}

function awning(c:Craft,b:Shop,at:Face) {
  const edge=b.w*.31;
  const dye=b.style==='tower'||b.style==='dormer'?b.tile:b.trim;
  const bays=b.style==='gable'?9:b.style==='hip'?5:7;
  for(let j=0;j<bays;j++){
    const l=edge*(2*j/bays-1),r=l+2*edge/bays,m=(l+r)*.5;
    const hue=j%2?cream:dye;
    // Two pitches tensioned over the crossbar and a double-coloured hem.
    c.panel(hue,FABRIC,at(l,4.328,0),at(r,4.328,0),at(r,3.919,.726),at(l,3.919,.726));
    c.panel(hue,FABRIC,at(l,3.919,.726),at(r,3.919,.726),at(r,3.795,1.44),at(l,3.795,1.44));
    c.panel(hue,FABRIC,at(l,3.795,1.44),at(r,3.795,1.44),at(r,3.564,1.463),at(l,3.564,1.463));
    const rise=j%2?.117:.191;
    c.panel(hue,FABRIC,at(l,3.564,1.463),at(r,3.564,1.463),at(m,3.564-rise,1.478));
    if(!c.compact||j%2===0)for(const u of [l,r])c.panel(j%2?dye:trim,FABRIC,at(u,3.584,1.486),at(m,3.584-rise,1.497),
      at(m,3.647-rise,1.497),at(u,3.647,1.486));
  }
  // The brackets stay within the original raised lens volume.
  for(const s of sides){
    const u=s*(edge-.136);
    c.beam(oak,at(u,3.475,.037),at(u,3.746,1.316),.147);
    if(!c.compact)c.beam(trim,at(u,3.679,.026),at(u,3.883,.711),.096);
  }
  c.beam(ink,at(-edge-.068,3.744,1.344),at(edge+.068,3.744,1.344),.137);
}

export function storefront(c:Craft,b:Shop,front:number,f:number) {
  const at:Face=(u,y,d)=>[b.x+u,y,front+f*d];
  door(c,b,at);
  awning(c,b,at);
  for(const s of sides){
    casement(c,b,b.x+s*b.w*.322,2.22,front,f,'display',s);
    if(!c.compact)sconce(c,at,s);
  }
}
