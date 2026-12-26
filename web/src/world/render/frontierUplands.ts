import { ledge, type Stop } from './frontierCraft';
import { type Craft, type Point, cream, ink, lamp, oak, slate, teal, trim, vermilion,
  FABRIC, LAMP, WOOD } from './marketCraft';

const pi=Math.PI;

function lantern(c:Craft,x:number,y:number,z:number,scale:number){
  c.beam(ink,[x,y,z],[x,y-.55*scale,z],.045);
  const l=y-.75*scale;
  c.jewel('#ff5a31',x,l,z,.27*scale,.45*scale,.27*scale,LAMP);
  for(const h of [-.34,.34])c.box(trim,x,l+h*scale,z,.37*scale,.086,.36*scale);
  c.pennant(vermilion,[x-.083,l-.38*scale,z],[x+.083,l-.38*scale,z],[x+.08,l-.92*scale,z]);
}

// A bent timber at the first stamp of the hike. Flat sprays hang from the
// windward branches while the highest shoots bend above the hanging bells.
export function cedarPass(stop:Stop){
  const c=stop.craft,x=2.89,z=-7.53,y=stop.foot(x,z,1.64,7.9,[2.55,4.74]);
  const fork:Point=[x+.21,y+2.42,z+.16], elbow:Point=[x-.66,y+4.72,z-.12];
  c.beam(ink,[x,y-.73,z],fork,.85);
  c.beam(oak,fork,elbow,.63);
  c.beam(oak,elbow,[x-1.64,y+7.21,z],.33);
  for(let j=0;j<8;j++){
    const a=j*2.4,dx=Math.cos(a),dz=Math.sin(a);
    const u=x+1.46*dx,v=z+1.46*dz;
    c.beam(ink,[x,y+1.33,z],[u,stop.ground(u,v)-.04,v],.32);
  }
  for(let j=0;j<10;j++){
    const a=j*2.4,h=3.49+.384*j,r=2.73-.253*j;
    const dx=Math.cos(a),dz=Math.sin(a);
    const root:Point=[x+.21-j*.18,y+h-.63,z];
    const end:Point=[root[0]+r*dx,y+h,z+r*dz];
    c.beam(oak,root,end,.28-.016*j);
    for(const side of c.compact?[0]:[-1,1]){
      const u=end[0]+.45*dz*side,v=end[2]-.45*dx*side;
      const w=1.41-.064*j;
      c.jewel(j%2?'#295e50':'#144f55',u,y+h,v,w,.5,w*.89);
      for(let n=0;n<10;n++){
        const leaf=(t:number,radius:number,b:number):Point=>
          [u+radius*Math.sin(t),y+h+b,v+radius*.89*Math.cos(t)];
        const angle=n*pi/5;
        c.panel(n%2?'#639856':'#437750',0,leaf(0,0,.56),leaf(angle-.42,w*.89,.07),
          leaf(angle,w*1.14,-.46+.21*Math.cos(n*5)),leaf(angle+.42,w*.89,.07));
      }
    }
  }
  const a=6.24,b=-4.35,u=stop.foot(a,b,.58,3.72,[2.48,1.34]);
  ledge(c,a,u,b,.57,.66,[slate,'#7c989f']);
  c.box(ink,a,u+1.89,b,.26,3.64,.26,WOOD);
  for(const [j,h] of [3.14,2.57].entries()){
    const sign=j===0?1:-1,cy=u+h;
    c.box(j?teal:vermilion,a,cy,b+.2,1.88,.48,.12,WOOD);
    c.panel(trim,0,[a+.94*sign,cy-.24,b+.2],[a+.94*sign,cy+.24,b+.2],[a+1.29*sign,cy,b+.2]);
    c.box(cream,a,cy,b+.27,1.59,.07,.03);
  }
  // Keep the flag tips above a rider and tie the far end to the main bough.
  const cord=(t:number):Point=>[a+t*(x-.19-a),u+3.51-.18*Math.sin(t*pi),b+t*(z+.04-b)];
  for(let j=0;j<6;j++){
    c.beam(ink,cord(j/6),cord((j+1)/6),.037);
    if(j>0) {
      const [u,h,v]=cord(j/6);
      c.pennant([trim,teal,vermilion][j%3],[u,h,v],[u+.26,h,v+.2],[u+.45,h-.61,v+.11]);
    }
  }
}

export function maple(stop:Stop) {
  const c=stop.craft,x=-3.67,z=-6.56,y=stop.foot(x,z,1.54,9.18,[3.98,4.53]);
  const root:Point=[x-.22,y+1.36,z+.12],fork:Point=[x+.18,y+2.82,z-.12];
  c.beam('#482737',[x,y-.61,z],root,.72);
  c.beam(ink,root,fork,.56);
  const leafColors=['#bc3234','#e84128','#f36324','#ff932a','#ffbc3f'];
  const leaf=(u:number,h:number,v:number,r:number,angle:number,index:number)=>{
    const point=(a:number,t:number):Point=>[u+Math.cos(a)*r*t,h+t*r*.62,v+Math.sin(a)*r*t];
    for(let j=-1;j<=1;j++){
      const a=angle+.92*j;
      c.panel(leafColors[index%5],0,point(a-.68,.46),[u,h,v],point(a+.68,.46),point(a,j===0?1.13:.85));
    }
  };
  for(let j=0;j<9;j++){
    const a=j*2.4,dx=Math.cos(a),dz=Math.sin(a),r=2.67-.26*j;
    const u=x+r*dx+.24,v=z+r*dz,h=y+5.91+.27*j+.32*Math.sin(3*a);
    const twig:Point=[u-dx*.73,h-1.15,v-dz*.73];
    c.beam(ink,j%4?fork:root,twig,.25);
    c.beam(oak,twig,[u,h,v],.163);
    if(j===0||j===3||j===5)lantern(c,u,h-.39,v,1.13);
    c.jewel(leafColors[j%2],u,h-.18,v,1.53,.89,1.42);
    c.jewel(leafColors[2+j%3],u+.4*dz,h+.27,v-.4*dx,1.27,.65,1.18);
    for(let i=0;i<(c.compact?9:26);i++){
      const angle=i*2.4+a,b=Math.sin(i*4+j);
      const l=1.39-.51*b*b;
      leaf(u+l*Math.cos(angle),h+.7*b-.14,v+l*Math.sin(angle),.29,angle,i+j);
    }
  }
  for(let j=0;j<(c.compact?30:90);j++){
    const a=j*2.4,r=.74+3.42*((j*.7234)%1);
    const u=x+r*Math.cos(a),v=z+r*Math.sin(a);
    leaf(u,stop.ground(u,v)+.01,v,.12,a,j);
  }
}

export function skyKites(stop:Stop) {
  const c=stop.craft;
  for(const [j,[x,z,h,w]] of [[-.82,-8.94,6.13,1.22],[3.4,-7.64,5.69,1.06],[6.24,-9.43,6.68,.74]].entries()){
    const y=stop.foot(x,z,.88,h+w+.25,[2.44,w+1.32]);
    ledge(c,x,y,z,.94,.46,[slate,'#8cb9a6']);
    c.column(ink,x,y+.97,z,.14,1.85,WOOD);
    for(const d of [1.41,1.53,1.65])c.column(trim,x,y+d,z,.18,.076);
    const center:Point=[x-.88,y+h,z-.48];
    // Taut lines catch the wind. The fabric corners oscillate in the same
    // vertex pass as the pennants, leaving the tied spar still.
    c.beam(cream,[x,y+1.8,z],center,.03);
    const local=(u:number,v:number,d=0):Point=>[
      center[0]+w*(u+.16*v),center[1]+w*(v-.16*u),center[2]+w*(d-.19*v+.14*u)];
    const tip=local(0,1),keel=local(0,-1.29),ridge=local(0,0,.23);
    const tints=[['#d83441','#f7ae39'],['#1167ad','#5fd7bd'],['#9e418d','#f07083']][j];
    for(const sign of [-1,1]){
      const wing=local(1.13*sign,.27);
      c.panel(tints[0],FABRIC,ridge,wing,tip);
      c.panel(tints[1],FABRIC,ridge,wing,keel);
      c.panel(cream,FABRIC,local(.2*sign,.43,.164),local(.55*sign,.34,.134),local(.23*sign,.03,.21));
      c.beam(ink,wing,ridge,.048);
      c.pennant(tints[1],wing,local(sign,.17),local(1.09*sign,-.58,.21));
    }
    c.beam(ink,tip,ridge,.041);
    c.beam(ink,ridge,keel,.041);
    let tail=keel;
    for(let i=1;i<=8;i++){
      const q=local(-.39*Math.sin(i*.72)-.13*i,-1.29-i*.164,.17*Math.sin(i*.5));
      c.beam(cream,tail,q,.024);
      for(const s of [-1,1])c.pennant(tints[i%2],q,[q[0]+s*.173,q[1]+.038,q[2]],
        [q[0]+s*.194,q[1]-.15,q[2]+.072]);
      tail=q;
    }
  }
}

function blossom(c:Craft,x:number,y:number,z:number,h:number,r:number,a:number,poppy:boolean){
  const tip:Point=[x+h*.13*Math.sin(a),y+h,z+.11*Math.cos(a)];
  c.beam('#53712d',[x,y-.12,z],tip,.031+h*.016,0);
  for(const side of [-1,1]){
    const u=.13*h*Math.sin(a)*.51+x;
    c.panel(side>0?'#83aa35':'#538837',0,[u,y+h*.39,z],[u+r*.6*side,y+h*.7,z-.19],
      [u+side*r*1.13,y+h*.67,z+.11],[u+side*r*.34,y+h*.45,z+.13]);
  }
  const petal=(angle:number,s:number,lift:number):Point=>[
    tip[0]+Math.sin(angle)*s*r,tip[1]+(.87*Math.cos(angle)*s+.38*lift)*r,
    tip[2]+(lift-.42*Math.cos(angle)*s)*r];
  const count=poppy?6:c.compact?10:16;
  for(let j=0;j<count;j++){
    const t=(j+Math.sin(a))*2*pi/count;
    const w=pi/count;
    const shade=poppy?(j%2?'#fa3b2d':'#cd2824'):(j%2?'#ffc41d':'#ff9b15');
    c.panel(shade,0,tip,petal(t+w,.66,.15),petal(t,j%2?1:.92,poppy?.4:.08),petal(t-w,.71,.19));
  }
  c.jewel(poppy?'#451624':'#924819',...tip,.43*r,.43*r,.35*r);
}

export function harvest(stop:Stop){
  const c=stop.craft;
  for(const [x,z,r] of [[-5.51,-5.76,2.14],[-1.78,-8.42,2.08],[-7.49,-8.92,1.62]]){
    const y=stop.foot(x,z,r,4.31);
    // A bound sheaf of grain, with individual heads curling out of the tie.
    c.taper('#c57b21',x,y+.6,z,.59,1.59);
    c.column('#85613e',x,y+1.11,z,.45,.15,WOOD);
    for(let k=0;k<(c.compact?13:25);k++){
      const a=k*2.4,l=.45+.38*Math.sin(3.55*k),h=1.27+.53*(1-l)+.31*Math.cos(a);
      const u=x+l*Math.cos(a),v=z+l*Math.sin(a);
      c.beam('#e59928',[x,y+1,z],[u,y+h,v],.045,0);
      c.panel(k%2?trim:'#ffe18d',0,[u-.11,y+h+.24,v],[u,y+h,v],[u+.12,y+h+.24,v],[u,y+h+.68,v]);
    }
    for(let k=0;k<6;k++){
      const a=k*2.4+x,w=.59*r;
      const u=x+Math.cos(a)*w,v=z+Math.sin(a)*w;
      const h=2.52+.98*Math.sin(a*3)-.37*Math.sin(a);
      blossom(c,u,stop.ground(u,v),v,h,.5+.17*Math.cos(a*2),a,false);
    }
  }
}

// Four independent feet follow the terrain. The open bays, including the
// diagonal across the centre, intentionally have no floor step or rails.
export function cloudPavilion(stop:Stop){
  const c=stop.craft,x=-3.12,z=-7.41;
  const eave=4.38, half=1.91,overhang=3.45;
  for(const u of [-1,1])for(const v of [-1,1]){
    const a=x+u*half,b=z+v*half;
    const y=stop.foot(a,b,.55,7.41-stop.ground(a,b),[3.32-stop.ground(a,b),2.8]);
    c.column(slate,a,y-.04,b,.56,1.26);
    c.column(vermilion,a,(eave+y)/2,b,.223,eave-y,WOOD);
    for(const h of [y+.64,eave-.51,eave-.33])c.column(trim,a,h,b,.27,.105);
    c.beam(ink,[a,eave-.84,b],[a+u*.97,eave+.12,b+v*.97],.21);
    c.beam(ink,[a,eave-.16,b],[a-2*u*half,eave-.16,b],.24);
    c.beam(ink,[a,eave-.16,b],[a,eave-.16,b-2*v*half],.24);
    lantern(c,x+u*(overhang-.6),eave+.25,z+v*(overhang-.6),1.22);
  }
  const point=(a:number,t:number,w:number):Point=>{
    const distance=overhang*w;
    return [x+distance*(Math.sin(a)+Math.cos(a)*t),eave+1.84*(1-w)**2+.61*t*t*w*w,
      z+distance*(Math.cos(a)-Math.sin(a)*t)];
  };
  for(let side=0;side<4;side++){
    const a=pi*.5*side;
    const n=c.compact?6:12;
    for(let i=0;i<n;i++){
      const t=2*i/n-1,u=t+2/n;
      for(let j=0;j<4;j++){
        const v=1-(j+1)*.25,w=1-j*.25;
        c.panel(i%2?'#234274':'#147980',0,point(a,t,w),point(a,u,w),point(a,u,v),point(a,t,v));
        if(i===0)c.beam(trim,point(a,t,w),point(a,t,v),.11,0);
      }
      c.beam(teal,point(a,t,1),point(a,u,1),.19);
      c.beam(trim,point(a,t,1.02),point(a,u,1.02),.063);
    }
  }
  c.column(teal,x,eave+1.94,z,.44,.48);
  c.jewel(trim,x,eave+2.54,z,.26,.46,.26);
}

export function poppies(stop:Stop) {
  const c=stop.craft;
  for(const [x,z,h] of [[-4.69,-8.75,3.42],[4.94,-6.89,3.06]]){
    const y=stop.foot(x,z,1.57,h+2.2);
    ledge(c,x,y,z,1.55,.93,['#34253b','#77443d','#a85433']);
    c.taper('#732d35',x,y+h/2,z,.63,h);
    for(const r of [.79,1,1.31])c.column(r===1?trim:ink,x,y+h+r-.98,z,r,.26);
    for(let j=0;j<9;j++){
      const a=j*2*pi/9;
      const flame=(t:number,b:number):Point=>[x+Math.cos(a+b+t)*(.94-.71*t)+.28*t*t,
        y+h+.42+t*(1.27+.43*Math.sin(a*3)),z+Math.sin(a+b+t)*(.94-.71*t)];
      c.panel(j%2?'#ff552b':'#fb8524',LAMP,flame(0,-.42),flame(0,.42),flame(.54,.33),flame(.54,-.33));
      c.panel(j%2?lamp:trim,LAMP,flame(.54,-.33),flame(.54,.33),flame(1,0));
    }
    c.jewel('#ffec87',x,y+h+.96,z,.53,.78,.53,LAMP);
    for(let k=0;k<(c.compact?10:17);k++){
      const a=k*2.4,r=1.24+.31*Math.cos(a*3);
      const u=x+r*Math.cos(a),v=z+r*Math.sin(a);
      blossom(c,u,stop.ground(u,v),v,1.03+.28*Math.sin(a),.31,a,true);
    }
  }
}
