import { Craft, cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';

export const sides=[-1,1] as const;
export const pi=Math.PI, turn=pi*2;
export const navy='#203d57', brass='#df9d44', jade='#248778', cherry='#bc3447';
export interface StreetArt { base:Craft; near:Craft }

// Work in facade coordinates. A window, carved door or wall painting may
// face any street, also the inside of an arcade. Embossing stays in front
// of the plaster plane, so its narrow strokes do not z-fight at eye level.
export class Facade {
  private readonly sin:number;
  private readonly cos:number;
  constructor(readonly art:StreetArt,readonly x:number,readonly z:number,readonly yaw:number) {
    this.sin=Math.sin(yaw);this.cos=Math.cos(yaw);
  }
  point(u:number,y:number,offset=0):Point {
    return [this.x+this.cos*u+this.sin*offset,y,this.z-this.sin*u+this.cos*offset];
  }
  plank(c:Craft,hue:string,u:number,y:number,w:number,h:number,d:number,depth:number,kind=WOOD) {
    c.box(hue,...this.point(u,y,depth),w,h,d,kind,0,this.yaw);
  }
  paint(c:Craft,hue:string,u:number,y:number,w:number,h:number,d:number,k=WOOD) {
    c.panel(hue,k,this.point(u-w/2,y-h/2,d),this.point(u+w/2,y-h/2,d),
      this.point(u+w/2,y+h/2,d),this.point(u-w/2,y+h/2,d));
  }
  ribbon(c:Craft,hue:string,u1:number,y1:number,u2:number,y2:number,width:number,d:number,k=WOOD) {
    const a=Math.atan2(y2-y1,u2-u1),dx=Math.sin(a)*width/2,dy=Math.cos(a)*width/2;
    c.panel(hue,k,this.point(u1+dx,y1-dy,d),this.point(u2+dx,y2-dy,d),
      this.point(u2-dx,y2+dy,d),this.point(u1-dx,y1+dy,d));
  }
  diamond(c:Craft,hue:string,u:number,y:number,w:number,h:number,d:number,k=0) {
    c.panel(hue,k,this.point(u-w/2,y,d),this.point(u,y-h/2,d),
      this.point(u+w/2,y,d),this.point(u,y+h/2,d));
  }
  disc(c:Craft,hue:string,u:number,y:number,w:number,h:number,d:number,k=0,n=12){
    const rim=(i:number)=>this.point(u+w*Math.cos(i*turn/n),y+h*Math.sin(i*turn/n),d);
    for(let i=0;i<n;i++)c.panel(hue,k,this.point(u,y,d),rim(i),rim(i+1));
  }
  // A lintel with a curved top and a flat sill. Share the spring line
  // across the frame and the tinted pane.
  arch(c:Craft,hue:string,u:number,y:number,w:number,stem:number,rise:number,d:number,k=0,n=6) {
    this.paint(c,hue,u,y+stem/2,w,stem,d,k);
    const p=(i:number)=>this.point(u+Math.cos(pi*i/n)*w/2,y+stem+Math.sin(pi*i/n)*rise,d);
    const centre=this.point(u,y+stem,d);
    for(let i=0;i<n;i++)c.panel(hue,k,centre,p(i),p(i+1));
  }
  window(u:number,v:number,w:number,h:number,color:string,mode:'curve'|'square'|'slat',floral=false) {
    const {base:c,near:n}=this.art;
    const rise=mode==='curve'?w*.41:0;
    const stem=h-rise;
    if(rise) {
      this.arch(c,ink,u,v,w,stem,rise,.057,WOOD);
      this.arch(c,lamp,u,v+.16,w-.35,stem-.16,rise-.17,.073,LAMP);
    } else {
      this.paint(c,ink,u,v+h/2,w,h,.057);
      this.paint(c,lamp,u,v+h/2,w-.3,h-.31,.073,LAMP);
    }
    this.paint(c,ink,u,v+.49*h,.12,h-.11,.102);
    this.paint(c,ink,u,v+Math.min(.68*h,stem-.18),w-.05,.127,.12);
    this.plank(n,color,u,v-.025,w+.36,.15,.29,.121);
    this.paint(n,brass,u,v+.12,w+.13,.076,.19,0);
    if(mode==='slat')for(const s of sides) {
      const a=u+s*(w*.5+.234);
      this.paint(c,color,a,v+h/2,.37,h-.14,.067);
      for(const j of [1,2,3,4])this.paint(n,ink,a,v+h*j/5,.373,.066,.1);
    }
    if(mode==='curve'){
      for(const s of sides)this.ribbon(n,color,u,v+stem-.18,u+s*w*.26,v+stem+rise*.51,.083,.13);
    }
    if(!floral)return;
    this.plank(n,oak,u,v-.19,w+.1,.31,.46,.262);
    this.paint(n,brass,u,v-.16,w+.16,.056,.509,0);
    const count=c.compact?4:7;
    for(let i=0;i<count;i++) {
      const a=u+w*((i+.5)/count-.5),y=v+.061+.136*Math.cos(i*4.17+u);
      this.diamond(n,i%2?'#6b9940':'#498558',a,y-.11,.53,.43,.52,FABRIC);
      this.diamond(n,[cream,'#ff9fb7','#f56558','#ffcc46'][i%4],a,y+.14,.27,.29,.56,LAMP);
      if(!c.compact)this.ribbon(n,'#598558',a,y-.06,a-.17,y-.68,.12,.534,FABRIC);
    }
  }
  door(u:number,color:string,high=false) {
    const {base:c,near:n}=this.art;
    const stem=high?3.22:2.61;
    this.arch(c,ink,u,0,3.11,stem,1.21,.093,WOOD);
    this.arch(c,color,u,.08,2.69,stem-.12,1.02,.123,WOOD);
    this.arch(c,lamp,u,stem-.34,2.32,.31,.85,.144,LAMP);
    this.paint(c,ink,u,stem/2+.33,.13,stem+.67,.161);
    this.paint(c,ink,u,stem-.38,2.69,.154,.177);
    for(const s of sides) {
      this.ribbon(n,ink,u,stem-.38,u+s*.84,stem+.53,.107,.173);
      this.paint(n,ink,u+s*.74,stem*.423,.76,stem-.963,.154);
      this.paint(n,color,u+s*.74,stem*.423,.64,stem-1.084,.172);
      this.diamond(n,brass,u+s*.74,stem*.477,.28,.71,.191);
      n.jewel(trim,...this.point(u+s*.23,1.36,.23),.134,.147,.118);
      for(const y of [.28,stem-.77])this.paint(n,ink,u+s*1.07,y,.69,.119,.205);
    }
  }
  banner(u:number,top:number,w:number,h:number,hue:string,d:number) {
    const {base:c,near:n}=this.art;
    this.plank(c,ink,u,top,w+.52,.14,.18,d);
    this.paint(c,hue,u,top-h*.421,w,h*.84,d,FABRIC);
    c.pennant(hue,this.point(u-w/2,top-h*.84,d),this.point(u,top-h,d),this.point(u+w/2,top-h*.84,d));
    for(const s of sides)this.paint(n,trim,u+s*w*.436,top-h*.414,w*.045,h*.827,d+.029);
    this.diamond(c,cream,u,top-h*.44,w*.74,h*.47,d+.05,LAMP);
    this.diamond(c,hue,u,top-h*.44,w*.53,h*.327,d+.075,FABRIC);
    this.diamond(n,trim,u,top-h*.44,w*.28,h*.19,d+.101,LAMP);
    for(const y of [.123,.736])this.diamond(n,cream,u,top-h*y,w*.189,h*.099,d+.041);
  }
  awning(w:number,y:number,hue:string,reach=1.84){
    const {base:c,near:n}=this.art;
    const span=w/9;
    const cloth=(u:number,v:number)=>this.point(u,y-v*.73+.16*Math.sin(v*pi),reach*v);
    for(let j=0;j<9;j++) {
      const u=-w/2+span*j, colour=j%2?cream:hue;
      for(const v of [0,.5])c.panel(colour,FABRIC,cloth(u,v),cloth(u+span,v),cloth(u+span,v+.5),cloth(u,v+.5));
      this.paint(c,colour,u+span*.5,y-.857,span,.261,reach,FABRIC);
      c.panel(colour,FABRIC,this.point(u,y-.97,reach),this.point(u+span*.5,y-1.165,reach),
        this.point(u+span,y-.97,reach));
      this.diamond(n,j%2?hue:trim,u+span*.5,y-.853,.14,.154,reach+.023);
    }
    for(const s of sides)n.beam(ink,this.point(s*w*.499,y,0),this.point(s*w*.499,y-.81,reach),.12);
  }
}

// The eight short facets and the two caps share the same warm lamp core.
export function beacon(c:Craft,[x,y,z]:Point,r:number) {
  const pt=(i:number,h:number,w:number):Point=>[x+r*w*Math.sin(i*pi/3),y+r*h,z+r*w*Math.cos(i*pi/3)];
  for(let i=0;i<6;i++) {
    c.panel(i%2?lamp:'#ffac44',LAMP,pt(i,-1.12,.72),pt(i+1,-1.12,.72),pt(i+1,.74,1),pt(i,.74,1));
    c.panel(navy,WOOD,pt(i,.74,1.31),pt(i+1,.74,1.31),[x,y+1.67*r,z]);
    c.panel(brass,0,pt(i,-1.12,.75),pt(i+1,-1.12,.75),[x,y-1.69*r,z]);
  }
}

export function barrel(c:Craft,x:number,y:number,z:number,r:number,h:number,fill:string) {
  for(let i=0;i<10;i++) {
    const point=(j:number,b:number,t=1):Point=>[x+Math.sin(j*turn/10)*r*t,y+h*b,z+Math.cos(j*turn/10)*r*t];
    c.panel(i%2?'#bc7540':'#955033',WOOD,point(i,0,.87),point(i+1,0,.87),point(i+1,1),point(i,1));
    for(const b of [.17,.89]) {
      const t=.895+.13*b;
      c.panel(ink,0,point(i,b,t),point(i+1,b,t),point(i+1,b+.072,t+.01),point(i,b+.072,t+.01));
    }
    c.panel(fill,fill===oak?WOOD:0,[x,y+h*.963,z],point(i,.963),point(i+1,.963));
  }
}

export function crate(c:Craft,x:number,y:number,z:number,w:number,d:number,h:number) {
  c.box('#bb7b4d',x,y+.5*h,z,w,h,d,WOOD);
  for(const s of sides) {
    for(const side of sides)c.box(oak,x+s*w*.456,y+h*.5,z+side*d*.457,.138,h+.04,.143,WOOD);
    c.box(ink,x,y+h*(s>0?.91:.09),z,w+.082,.128,d+.074,WOOD);
    c.beam('#d5995a',[x-w*.43,y+h*.11,z+s*(d/2+.024)],[x+w*.43,y+h*.89,z+s*(d/2+.024)],.107);
  }
}

export function post(c:Craft,x:number,z:number,h:number,r:number,color=oak) {
  c.box(color,x,h/2,z,r*1.5,h,r*1.5,WOOD);
  c.box('#cca986',x,.43,z,r*2.11,.86,r*2.11,STONE);
  for(const y of [.84,h-.44])c.box(brass,x,y,z,r*2.28,.22,r*2.28);
}
