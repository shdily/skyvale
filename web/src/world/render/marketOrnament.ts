import { Craft, cream, ink, lamp, oak, trim, teal, FABRIC, LAMP, WOOD, type Point } from './marketCraft';
import { stallSign, type STALLS, type Shop } from './marketLayout';

const pi=Math.PI;
const sides=[-1,1];

// A coat of paint on the facade has no hidden box faces. Reinvest the saved
// triangles in the parts whose silhouette changes as one rounds a corner.
export function stripe(c:Craft,hue:string,x:number,y:number,z:number,w:number,h:number,kind=WOOD) {
  c.panel(hue,kind,[x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z]);
}

export function sillGarden(c:Craft,b:Shop,x:number,y:number,z:number,face:number) {
  const accent=b.x>0 ? ['#fc5e59','#ffa4aa','#fff3b3'] : ['#be6ada','#ff91b0','#ffcf47'];
  const pot=z+face*.36;
  c.box(oak,x,y-.17,pot,2.03,.36,.59,WOOD);
  c.box(b.trim,x,y-.05,pot,2.15,.14,.65,WOOD);
  stripe(c,trim,x,y-.26,z+face*.67,1.95,.054);
  for(let i=0;i<7;i++){
    const a=2.4*i+x*.3;
    const dx=x+(i-3)*.287,dy=y+.22+.13*Math.sin(a),dz=pot+.13*Math.cos(a);
    c.panel(i%2?'#508340':'#33815e',FABRIC,[dx-.18,y,dz],[dx-.29,dy+.15,dz+.1],[dx+.11,dy,dz],[dx+.16,y,dz]);
    c.panel('#98be41',FABRIC,[dx-.06,y,dz],[dx+.29,dy+.04,dz-.23],[dx+.24,y,dz-.04]);
    const tint=accent[(i+(face>0?0:1))%3];
    // Fold the florets toward the street so both petals and ivy read from below.
    const bloom=(t:number,r:number):Point=>[dx+Math.cos(t)*r,dy+Math.sin(t)*r,dz+face*(.19+.35*r*Math.sin(t))];
    for(let j=0;j<5;j++){
      const t=a+2*pi*j/5;
      c.panel(tint,FABRIC,bloom(t,.018),bloom(t+.58,.136),bloom(t,.23),bloom(t-.58,.136));
    }
    c.panel('#ffdc44',LAMP,[dx-.07,dy,dz+face*.21],[dx,dy+.084,dz+face*.25],
      [dx+.07,dy,dz+face*.21],[dx,dy-.08,dz+face*.21]);
    if(i%3 || c.compact)continue;
    const front=z+face*.71;
    for(let j=0;j<5;j++) {
      const side=j%2?1:-1,top=y+.078-j*.172;
      c.panel(j%2?'#497537':'#85ae45',FABRIC,[dx-.12*side,top,front],[dx+.15*side,top+.03,front+.04*face],
        [dx+.24*side,top-.22,front+.06*face],[dx,top-.18,front]);
    }
  }
}

// Hanging enamel signs read along the street, unlike the front of the counter.
// The six pictograms are cut from simple lobes, bands and chevrons.
export function shopSign(c:Craft,stall:typeof STALLS[number]) {
  const {x,y,z}=stallSign(stall), f=Math.sign(stall.z);
  c.beam(oak,[x,3.71,stall.z-f*1.87],[x,3.71,z-f*.68],.122);
  for(const s of sides) c.box(trim,x,y+.63,z+s*.24,.069,.32,.069);
  const outline=(a:number,side:number,r:number):Point=>[x+side*.074,y+r*Math.cos(a),z+r*Math.sin(a)];
  for(let i=0;i<8;i++) {
    const a=(i+.5)*pi/4,b=a+pi/4;
    c.panel(ink,WOOD,outline(a,1,.608),outline(a,-1,.608),outline(b,-1,.608),outline(b,1,.608));
    for(const s of sides) {
      c.panel(trim,0,outline(a,s,.608),outline(a,s,.548),outline(b,s,.548),outline(b,s,.608));
      c.panel(stall.dye,FABRIC,outline(a,s,.548),outline(b,s,.548),[x+s*.074,y,z]);
    }
  }
  for(const s of sides) {
    const p=(u:number,v:number,d=.086):Point=>[x+d*s,y+v,z-s*u];
    const strip=(hue:string,v:number,w:number,top:number,width:number,d=.086)=>{
      c.panel(hue,LAMP,p(-w,v,d),p(w,v,d),p(width,top,d),p(-width,top,d));
    };
    switch(stall.stock){
      case 'pots':
      case 'bottles': {
        const pot=stall.stock==='pots',neck=pot?.14:.082;
        strip(cream,-.32,.18,-.065,pot?.31:.204);
        strip(cream,-.065,pot?.31:.204,.13,neck);
        strip(cream,.13,neck,.286,neck);
        strip(trim,.286,neck+.047,.35,neck+.047);
        strip(teal,-.11,.178,-.038,.178,.105);
        break;
      }
      case 'fruit':
        strip(cream,-.285,.137,-.044,.32);
        strip(cream,-.044,.32,.147,.241);
        c.panel('#acd549',LAMP,p(0,.14),p(.129,.337),p(.33,.35),p(.199,.21));
        c.panel(ink,WOOD,p(.034,.079,.11),p(-.106,.357,.11),p(-.161,.345,.11),p(-.058,.086,.11));
        break;
      case 'loaves':
        strip(trim,-.171,.279,.066,.371);
        strip(cream,.066,.371,.223,.184);
        for(const u of [-.19,0,.19]) c.panel(oak,WOOD,p(u-.06,-.039,.104),p(u,.197,.104),p(u+.06,.155,.104));
        break;
      case 'silk':
        for(const i of [-1,0,1]){
          const v=.195*i;
          c.panel(i?cream:trim,LAMP,p(-.315,v-.102),p(.31,v-.033),p(.31,v+.103),p(-.315,v+.031));
        }
        strip('#eb5d5a',-.307,.04,.307,.04,.102);
        break;
      case 'flowers':
        for(let i=0;i<6;i++){
          const t=i*pi/3;
          const petal=(a:number,r:number)=>p(r*Math.sin(a+t),r*Math.cos(a+t));
          c.panel(i%2?cream:'#ffc8d6',LAMP,petal(0,.056),petal(-.45,.219),petal(0,.403),petal(.45,.219));
        }
        c.panel(trim,LAMP,p(-.11,0,.096),p(0,.11,.096),p(.11,0,.096),p(0,-.11,.096));
        break;
    }
  }
}

// Timber ends and a gold-thread chevron are painted onto the cloth itself.
export function counterCloth(c:Craft,x:number,z:number,f:number,hue:string,button:string) {
  stripe(c,hue,x,.632,z+f*.538,1.28,.743,FABRIC);
  const pt=(u:number,v:number,d=.556):Point=>[x+u,.629+v,z+f*d];
  c.panel(trim,LAMP,pt(-.267,0),pt(0,-.277),pt(.267,0),pt(0,.277));
  c.panel(button,FABRIC,pt(-.143,0,.569),pt(0,-.159,.569),pt(.143,0,.569),pt(0,.159,.569));
  for(const s of sides) {
    stripe(c,trim,x,.632+.28*s,z+f*.549,1.27,.058,FABRIC);
    for(const d of sides) {
      c.panel(cream,FABRIC,pt(s*.31,0),pt(s*.49,d*.15),pt(s*.564,d*.141),pt(s*.35,0));
    }
  }
}

// The woven lantern is one open shade tucked between two covered endpieces.
export function stallLamp(c:Craft,x:number,z:number) {
  const point=(i:number,h:number,r:number):Point=>[x+r*Math.sin(pi*i/3),3+h,z+r*Math.cos(pi*i/3)];
  for(let i=0;i<6;i++){
    c.panel(i%2?lamp:'#ffb369',LAMP,point(i,-.29,.221),point(i+1,-.29,.221),point(i+1,.29,.221),point(i,.29,.221));
    for(const s of sides) {
      c.panel(ink,WOOD,point(i,.29*s,.221),point(i+1,.29*s,.221),point(i+1,.366*s,.174),point(i,.366*s,.174));
      c.panel(trim,0,point(i,.366*s,.174),point(i+1,.366*s,.174),[x,3+s*.366,z]);
    }
  }
  c.box(ink,x,3.478,z,.063,.255,.063,WOOD);
}

// Suspended beyond the swept ends of the gate, outside the rider's lane.
export function gateBanners(c:Craft,x:number) {
  for(const sign of sides){
    const z=7.51*sign;
    const p=(w:number,h:number,d=0):Point=>[x+d,h,z+w];
    c.box(ink,x-.42,8.12,z,.956,.164,.285,WOOD);
    c.box(ink,x,8.12,z,.16,.16,1.29,WOOD);
    c.panel('#246d78',FABRIC,p(-.585,8.1),p(.585,8.1),p(.585,3.8),p(-.585,3.8));
    c.pennant('#246d78',p(-.585,3.8),p(.585,3.8),p(0,3.09));
    for(const side of sides){
      c.panel(trim,FABRIC,p(.42*side,8,.015),p(.501*side,8,.015),p(.501*side,3.81,.015),p(.42*side,3.81,.015));
      for(let j=0;j<4;j++){
        const h=4.09+j*.89;
        c.panel(j%2?cream:trim,LAMP,p(0,h,.024),p(.333*side,h+.39,.024),p(.311*side,h+.55,.024),p(0,h+.22,.024));
      }
    }
  }
}

// A gilded brass bell and clapper replace the old plain marker. The backplate
// sits proud of the eaves so that the roof does not cut through the emblem.
export function gateBell(c:Craft,x:number,s:number){
  const point=(u:number,v:number,d=0):Point=>[x+s*d,9.1+v,u];
  const band=(hue:string,w:number,y:number,half:number,top:number,offset:number)=>{
    c.panel(hue,LAMP,point(-w,y,offset),point(w,y,offset),point(half,top,offset),point(-half,top,offset));
  };
  c.box(ink,x-.812*s,8.83,0,1.494,1.522,1.22,WOOD);
  band('#ffe69a',.54,-.18,.42,.548,.292);
  band('#ffd376',.42,.548,.141,.797,.292);
  band(trim,.756,-.469,.54,-.18,.292);
  band(cream,.764,-.517,.756,-.433,.324);
  band(cream,.45,.262,.436,.355,.324);
  c.jewel(trim,...point(0,-.592,.276),.137,.195,.184,LAMP);
  c.jewel(trim,...point(0,.876,.276),.106,.136,.127,LAMP);
  for(const side of sides) {
    for(const j of [0,1]){
      const r=side*(.741+.27*j),outer=r+side*.18;
      const h=.427+j*.24;
      c.panel(j===0?trim:cream,LAMP,point(r,-h+.12,.299),point(outer,-.111,.299),
        point(outer,.16,.299),point(r,h,.299));
    }
    c.panel(cream,LAMP,point(0,-.893,.296),point(.64*side,-.826,.296),point(0,-1.156,.296));
  }
}
