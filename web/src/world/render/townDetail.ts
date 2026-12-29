import { Craft, cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';

export const sides=[-1,1] as const;
export const pi=Math.PI, turn=pi*2;
export const navy='#203d57', brass='#df9d44', jade='#248778', cherry='#bc3447';
const panes=['#ffcf87','#ffe4a3','#f6bc77','#f6d595','#ffd38d','#ecc68d'];
const blossoms=['#fff0c7','#ff8d98','#f76c5c','#ffcc50','#ee7d8a'];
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
    const start=rim(0);
    for(let i=1;i<n-1;i++)c.panel(hue,k,start,rim(i),rim(i+1));
  }
  // A lintel with a curved top and a flat sill. Share the spring line
  // across the frame and the tinted pane.
  arch(c:Craft,hue:string,u:number,y:number,w:number,stem:number,rise:number,d:number,k=0,n=6) {
    const p=(i:number)=>this.point(u+Math.cos(pi*i/n)*w/2,y+stem+Math.sin(pi*i/n)*rise,d);
    // A convex arch can share its bottom left corner with the fan.
    const foot=this.point(u-w/2,y,d);
    c.panel(hue,k,foot,this.point(u+w/2,y,d),p(0));
    for(let i=0;i<n;i++)c.panel(hue,k,foot,p(i),p(i+1));
  }
  // A sloping sill drains away from the plaster. Only the buried back is
  // omitted. Its bottom and both cheeks remain visible from the street.
  private sill(c:Craft,u:number,y:number,w:number,paint:string) {
    const p=(s:number,top:boolean,front:boolean)=>this.point(
      u+s*(w*.5+(top?.18:.117)),y+(top?(front?.024:.05):-.10),front?(top?.266:.229):-.024);
    const a=p(-1,false,true),b=p(1,false,true),d=p(1,true,true),e=p(-1,true,true);
    const i=p(-1,false,false),j=p(1,false,false),k=p(1,true,false),l=p(-1,true,false);
    c.panel(paint,WOOD,a,b,d,e);
    c.panel('#bc7545',WOOD,e,d,k,l);
    c.panel(ink,WOOD,i,j,b,a);
    c.panel(oak,WOOD,i,a,e,l);
    c.panel(oak,WOOD,b,j,k,d);
  }
  // Seat each copper escutcheon in the door. Its raised centre and rim
  // both stay in the near batch.
  private boss(c:Craft,u:number,y:number,d:number,r:number) {
    const centre=this.point(u,y,d+.69*r);
    const rim=(i:number)=>this.point(u+r*Math.cos(i*pi/4),y+r*Math.sin(i*pi/4),d);
    for(let i=0;i<8;i++)c.panel(i<4?trim:'#c37638',0,centre,rim(i),rim(i+1));
  }
  private windowBox(n:Craft,u:number,v:number,w:number,seed:number) {
    const rim=w*.5+.075;
    const p=(s:number,upper:boolean,front:boolean)=>this.point(
      u+s*(upper?rim:rim-.121),v+(upper?-.038:-.344),front?(upper?.495:.388):.033);
    const a=p(-1,false,true),b=p(1,false,true),d=p(1,true,true),e=p(-1,true,true);
    const i=p(-1,false,false),j=p(1,false,false),k=p(1,true,false),l=p(-1,true,false);
    n.panel(seed%2?'#ac5136':'#9e5441',WOOD,a,b,d,e);
    n.panel('#523331',0,e,d,k,l);
    n.panel(ink,WOOD,i,j,b,a);
    n.panel(oak,WOOD,i,a,e,l);
    n.panel(oak,WOOD,b,j,k,d);
    n.panel(oak,WOOD,j,i,l,k);
    this.paint(n,brass,u,v-.065,w+.16,.059,.502,0);
    const count=n.compact?4:7;
    for(let t=0;t<count;t++) {
      const phase=t*4.17+seed;
      const x=u+w*((t+.5)/count-.5),y=v+.19+.102*Math.cos(phase);
      const z=.326+.062*Math.sin(phase),lean=.061*Math.sin(phase+.9);
      const bud=this.point(x+lean,y,z+.067),root=this.point(x,v-.052,z);
      // Each leaf runs from the soil to the stem. The petal fold leans
      // over the lip, keeping the spray readable from the upper windows.
      for(const s of sides) {
        n.panel(s<0?'#578746':'#76a348',FABRIC,root,
          this.point(x+s*.197,y-.015+s*.062,z+.147),bud);
        n.panel(blossoms[(t+seed+(s>0?1:0))%blossoms.length],FABRIC,bud,
          this.point(x+lean+s*.149,y+.124,z+.127),this.point(x+lean,y+.171,z-.044));
      }
      n.panel('#ffda72',0,bud,this.point(x+lean+.044,y+.09,z+.167),
        this.point(x+lean-.044,y+.09,z+.167));
      if(!n.compact) {
        const lip=this.point(x+.071,v+.038,.541);
        n.panel('#40745a',FABRIC,root,lip,this.point(x-.079,v+.077,.523));
        n.panel('#518550',FABRIC,lip,this.point(x-.079,v+.077,.523),
          this.point(x-.13,v-.465-.1*Math.sin(phase),.516));
      }
    }
  }
  window(u:number,v:number,w:number,h:number,color:string,mode:'curve'|'square'|'slat',floral=false) {
    const {base:c,near:n}=this.art;
    const rise=mode==='curve'?w*.41:0;
    const stem=h-rise;
    const tall=rise>0&&h>3;
    const plane=tall?.124:.073;
    const seed=Math.abs(Math.round(this.x*7+this.z*13+u*3+v*5))%panes.length;
    const glass=panes[seed];
    if(rise) {
      this.arch(c,ink,u,v,w,stem,rise,tall?.023:.057,WOOD);
      this.arch(c,glass,u,v+.16,w-.35,stem-.16,rise-.17,plane,LAMP);
    } else {
      this.paint(c,ink,u,v+h/2,w,h,.057);
      this.paint(c,glass,u,v+h/2,w-.3,h-.31,.073,LAMP);
    }
    this.paint(c,ink,u,v+.49*h,.12,h-.11,plane+.029);
    this.paint(c,ink,u,v+Math.min((.61+.023*seed)*h,stem-.18),w-(tall?.337:.05),.127,plane+.047);
    this.sill(n,u,v,w,color);
    this.paint(n,brass,u,v+.12,w+.13,.076,.19,0);
    if(mode==='slat')for(const s of sides) {
      const a=u+s*(w*.5+.234);
      this.paint(c,color,a,v+h/2,.37,h-.14,.067);
      for(const j of [1,2,3,4]) {
        const y=v+h*j/5;
        n.panel(j===1||j===4?oak:ink,WOOD,this.point(a-.186,y-.044,.131),this.point(a+.186,y-.044,.131),
          this.point(a+.186,y+.044,.066),this.point(a-.186,y+.044,.066));
      }
    }
    if(mode==='curve'){
      for(const s of sides)this.ribbon(n,color,u,v+stem-.18,u+s*w*.26,v+stem+rise*.51,.083,plane+.057);
      // The tall public halls have glazing on both sides of the wall.
      // Follow the same arc as the pane, easing the reveal into the jamb.
      if(tall) {
        const arch=(j:number,outer:boolean)=>{
          const q=outer?.018:-.181;
          return this.point(u+(w*.5+q)*Math.cos(j*pi/6),
            v+stem+(rise+q)*Math.sin(j*pi/6),outer?-.012:.127);
        };
        for(let j=0;j<6;j++)n.panel(j===2||j===3?brass:color,WOOD,
          arch(j,false),arch(j,true),arch(j+1,true),arch(j+1,false));
        for(const s of sides) {
          const j=s<0?6:0;
          n.panel(color,WOOD,this.point(u+s*(w*.5-.181),v,.127),
            this.point(u+s*(w*.5+.018),v,-.012),arch(j,true),arch(j,false));
        }
      }
    }
    if(!floral)return;
    this.windowBox(n,u,v,w,seed);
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
      this.boss(n,u+s*.23,1.36,.117,.145);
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

// Fold the lower and upper glass around a brighter band at the waist.
export function beacon(c:Craft,[x,y,z]:Point,r:number) {
  const pt=(i:number,h:number,w:number):Point=>[x+r*w*Math.sin(i*pi/3),y+r*h,z+r*w*Math.cos(i*pi/3)];
  for(let i=0;i<6;i++) {
    c.panel(i%2?'#ef9d47':'#ffb454',LAMP,pt(i,-1.17,.72),pt(i+1,-1.17,.72),pt(i+1,-.39,1.047),pt(i,-.39,1.047));
    c.panel(i%2?lamp:'#ffdf90',LAMP,pt(i,-.39,1.047),pt(i+1,-.39,1.047),pt(i+1,1.08,.86),pt(i,1.08,.86));
    c.panel(i%2?navy:'#316064',WOOD,pt(i,.74,1.31),pt(i+1,.74,1.31),[x,y+1.67*r,z]);
    c.panel(brass,0,pt(i,-1.084,.809),pt(i+1,-1.084,.809),[x,y-1.69*r,z]);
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
