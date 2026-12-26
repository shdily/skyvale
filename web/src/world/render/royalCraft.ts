import { Craft, FABRIC, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { archHeight } from './highCastleLayout';
import { BOTH, type Arch } from './royalParcels';

export const stone='#ead8bd', biscuit='#b99177', chalk='#fff2d3', shadow='#776076', ink='#172958';
export const blue='#24548e', sea='#25797e', rose='#ad3356', gold='#f4b750', copper='#a46540';
export const amber='#ffcb68', ice='#83dfea', flame='#e7504a', oak='#714049';
export const pi=Math.PI,tau=2*pi;
export type Ward = {body:Craft; detail:Craft; compact:boolean};
export const polar=(x:number,y:number,z:number,r:number,t:number):Point=>[x+r*Math.sin(t),y,z+r*Math.cos(t)];
export const frame=(x:number,z:number,a:number)=>{
  const c=Math.cos(a),s=Math.sin(a);
  return (u:number,y:number,v=0):Point=>[x+u*c+v*s,y,z+v*c-u*s];
};

// Crown mouldings, drum profiles, urns and the stepped glazed domes use strips
// rather than many closed cylinders. Only the visible outer surface is needed.
export function lathe(c:Craft,x:number,z:number,edges:number,
  profile:readonly (readonly [number,number])[],color:string,k=0,angle=0) {
  for(let i=0;i<edges;i++){
    const a=angle+i*tau/edges,b=angle+(i+1)*tau/edges;
    for(let j=1;j<profile.length;j++){
      const [r,y]=profile[j-1],[R,Y]=profile[j];
      const p=polar(x,y,z,r,a),q=polar(x,y,z,r,b),u=polar(x,Y,z,R,b),v=polar(x,Y,z,R,a);
      if(R===0)c.panel(color,k,p,q,u);
      else if(r===0)c.panel(color,k,p,u,v);
      else c.panel(color,k,p,q,u,v);
    }
  }
}

export function pave(c:Craft,x:number,z:number,w:number,d:number,y:number,color:string,k=0){
  c.panel(color,k,[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2],[x-w/2,y,z-d/2]);
}
export function medallion(c:Craft,x:number,y:number,z:number,r:number,base=ink,alt=sea,n=8){
  lathe(c,x,z,n*4,[[r,y],[r*.94,y]],gold);
  lathe(c,x,z,n*4,[[r*.94,y],[0,y]],base);
  lathe(c,x,z,n*4,[[r*.81,y+.009],[r*.79,y+.009]],alt,LAMP);
  for(let i=0;i<n*2;i++){
    const t=i*pi/n;
    const spot=(u:number,v:number):Point=>polar(x,y+.017,z,r*u,t+v*pi/n);
    const tip=spot(i%2?.59:.89,0),root=spot(.08,0);
    c.panel(i%2?alt:gold,0,root,spot(.265,-.5),tip);
    c.panel(i%2?ice:chalk,0,root,tip,spot(.265,.5));
  }
  lathe(c,x,z,n*2,[[r*.169,y+.023],[0,y+.026]],gold);
  lathe(c,x,z,n,[[r*.114,y+.03],[0,y+.034]],alt,LAMP);
}

// Dual-tone silk with a swallowtail bottom, a fixed top hem and loose tips.
export function pennon(c:Craft,x:number,y:number,z:number,w:number,h:number,a:number,color:string){
  const p=frame(x,z,a);
  c.box(gold,x,y,z,w+.36,.12,.16,0,0,a);
  c.panel(color,FABRIC,p(-w/2,y),p(w/2,y),p(w/2,y-h*.84),p(-w/2,y-h*.84));
  for(const s of BOTH) {
    c.pennant(color,p(s*w/2,y-h*.84),p(0,y-h*.84),p(s*w/2,y-h,0));
    c.panel(gold,0,p(s*w*.45,y,.026),p(s*w*.398,y,.026),p(s*w*.398,y-h*.83,.026),p(s*w*.45,y-h*.83,.026));
    c.panel(gold,0,p(0,y-h*.38,.04),p(s*w*.37,y-h*.31,.04),p(s*w*.19,y-h*.49,.04),p(0,y-h*.58,.04));
  }
  c.panel(chalk,LAMP,p(0,y-h*.23,.068),p(w*.11,y-h*.43,.068),p(0,y-h*.64,.068),p(-w*.11,y-h*.43,.068));
}

// Gothic lancets and the raised lead strips between the colour panes.
export function lancet(c:Craft,x:number,y:number,z:number,a:number,w:number,h:number,tint:string,fine:boolean){
  const p=frame(x,z,a);
  const light=(r:number,b:number,d:number,color:string,k:number)=>{
    const top=y+.68*h;
    c.panel(color,k,p(-r,y+b,d),p(r,y+b,d),p(r,top,d),p(-r,top,d));
    const root=p(0,top,d);
    const count=fine?8:4;
    const point=(i:number)=>{
      const t=2*i/count-1;
      return p(t*r,top+(h*.32-b)*archHeight(t),d);
    };
    for(let i=0;i<count;i++)c.panel(color,k,root,point(i+1),point(i));
  };
  light(w*.5,0,.038,ink,0);
  light(w*.405,Math.min(.2,h*.082),.068,tint,LAMP);
  if(!fine)return;
  c.box(chalk,...p(0,y-.12,.1),w+.45,.24,.49,STONE,0,a);
  for(const s of BOTH){
    c.panel(gold,0,p(s*w*.046,y+.1,.098),p(0,y+.1,.098),p(0,y+.78*h,.098),p(s*w*.046,y+.69*h,.098));
    c.panel(ink,0,p(0,y+h*.37,.095),p(s*w*.412,y+h*.37,.095),p(s*w*.412,y+h*.39,.095),p(0,y+h*.39,.095));
    c.panel(ink,0,p(0,y+h*.75,.109),p(s*w*.36,y+h*.54,.109),p(s*w*.36,y+h*.57,.109),p(0,y+h*.78,.109));
  }
  c.panel(chalk,LAMP,p(0,y+h*.65,.12),p(w*.106,y+h*.52,.12),p(0,y+h*.39,.12),p(-w*.106,y+h*.52,.12));
}

export function dome(ward:Ward,x:number,z:number,y:number,r:number,rise:number,tint:string,edges:number) {
  const {body:c,detail:f}=ward;
  lathe(c,x,z,edges,[[r*.87,y-.55],[r*1.01,y-.23],[r*1.01,y+.18],[r,y+.26]],gold);
  const row=(i:number):[number,number]=>{
    const a=i*pi/12;
    return [r*(.08+.92*Math.cos(a)),y+.23+rise*Math.sin(a)];
  };
  lathe(c,x,z,edges,Array.from({length:7},(_,i)=>row(i)),tint,TILE);
  for(let i=0;i<edges;i+=2){
    const t=tau*i/edges;
    for(let k=0;k<6;k++){
      const strip=(j:number,s:number)=>{
        const [radius,height]=row(j);
        return polar(x,height+.06,z,radius+.054,t+s*.119/radius);
      };
      f.panel(gold,0,strip(k,-1),strip(k,1),strip(k+1,1),strip(k+1,-1));
    }
  }
  const top=y+rise;
  lathe(c,x,z,8,[[r*.137,top-.05],[r*.157,top+.37],[.34,top+1],[.08,top+2]],gold);
  c.jewel(amber,x,top+2.32,z,.48,.93,.48,LAMP);
}

export function terminal(c:Craft,x:number,z:number,y:number,r:number,h:number,tint:string,edges:number){
  lathe(c,x,z,edges,[[r*.81,y-.47],[r,y-.19],[r,y+.19],[r*.98,y+.21]],gold);
  lathe(c,x,z,edges,[[r*.98,y+.21],[r*.65,y+.28*h],[r*.35,y+.48*h],
    [r*.225,y+.63*h],[r*.297,y+.675*h],[.084,y+h]],tint,TILE);
  lathe(c,x,z,edges,[[r*.225,y+.62*h],[r*.306,y+.662*h],[r*.27,y+.715*h]],gold);
  lathe(c,x,z,6,[[.25,y+h-.33],[.36,y+h],[0,y+h+1.38]],gold);
}

// One shared arch profile for gateways, room entrances and their colliders.
export function archway(ward:Ward,g:Arch){
  const {body:c,detail:f}=ward;
  const {x,z,span,depth,spring,rise,height}=g;
  const face=g.side?pi/2:0;
  const p=frame(x,z,face),r=span/2,d=depth/2;
  const steps=ward.compact?12:18;
  const arc=(i:number,thick:number,off:number)=>{
    const t=2*i/steps-1,u=Math.sign(t)*(1-(1-Math.abs(t))**2);
    return p((r+thick)*u,spring+(rise+thick)*archHeight(u),off);
  };
  for(let j=0;j<steps;j++){
    c.panel(j%2?biscuit:stone,STONE,arc(j,0,d),arc(j+1,0,d),arc(j+1,0,-d),arc(j,0,-d));
    for(const s of BOTH){
      const a=arc(j,0,s*d),b=arc(j+1,0,s*d);
      c.panel(stone,STONE,a,b,[b[0],height,b[2]],[a[0],height,a[2]]);
      const rib=(part:Craft,l:number,u:number,offset:number,tint:string)=>{
        const edge=(i:number,h:number)=>arc(i,h,s*(d+offset));
        part.panel(tint,0,edge(j,l),edge(j+1,l),edge(j+1,u),edge(j,u));
      };
      rib(c,0,.82,.063,ink);
      rib(c,.82,1,.07,gold);
      rib(f,.055,.168,.081,chalk);
      const v=s*(d+.11);
      f.panel(j%2?ice:gold,LAMP,arc(j+.1,.51,v),arc(j+.5,.27,v),arc(j+.9,.51,v),arc(j+.5,.72,v));
    }
  }
  for(const s of BOTH){
    c.box(chalk,...p(s*(r+.51),spring*.5),1.08,spring,depth+.47,STONE,0,face);
    c.box(ink,...p(s*(r+.51),spring*.47),.46,spring*.84,depth+.56,0,0,face);
    for(const h of [.53,spring-.29])
      c.box(gold,...p(s*(r+.51),h),1.67,.41,depth+.71,0,0,face);
    for(let j=1;j<spring-1;j+=1.26)for(const k of BOTH){
      const point=(u:number,v:number)=>p(s*(r+.51)+u,j+v,k*(d+.303));
      f.panel(amber,LAMP,point(-.19,.39),point(0,.04),point(.19,.39),point(0,.74));
    }
  }
  c.box(chalk,x,height-.12,z,span+1.6,.44,depth+.56,STONE,0,face);
  c.box(gold,x,height-.48,z,span+1.6,.28,depth+.61,0,0,face);
  if(g.kind==='hall')return;
  for(const s of BOTH){
    const y=(height+spring+rise)*.5;
    c.box(ink,...p(0,y,s*(d+.09)),1.62,1.62,.18,0,pi/4,face);
    c.box(gold,...p(0,y,s*(d+.22)),1.16,1.16,.18,0,pi/4,face);
    f.box(ice,...p(0,y,s*(d+.31)),.72,.72,.18,LAMP,pi/4,face);
  }
}

export function lantern(c:Craft,x:number,y:number,z:number,size=1,tint=amber) {
  lathe(c,x,z,6,[[.05*size,y-.69*size],[.4*size,y-.36*size],[.32*size,y+.35*size]],tint,LAMP);
  lathe(c,x,z,6,[[.47*size,y+.31*size],[0,y+.67*size]],gold);
  c.box(ink,x,y-.34*size,z,.69*size,.14*size,.69*size,WOOD,0,pi/4);
}
