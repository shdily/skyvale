import { band, ledge, type Stop } from './frontierCraft';
import { type Craft, type Point, cream, ink, oak, trim, vermilion, FABRIC, LAMP } from './marketCraft';

const pi=Math.PI;
const basalt=['#453447','#644754','#906e62','#976454'];
const snow=['#3b5b88','#558db1','#9bc9dd','#e5f8ff'];

// A faulted bed, split into short faces. Successive strata are aligned at
// the cracks even where the summit projects out over a softer lower seam.
function* stack(c:Craft,x:number,y:number,z:number,r:number,h:number,shades:string[],lean:number) {
  const n=c.compact?8:12, layers=shades.length;
  const section=(i:number,width:number):Point[]=>Array.from({length:n},(_,j)=>{
    const a=2*pi*j/n+z+.087*i;
    const t=i/layers;
    const radius=width*r*(.87+.075*Math.cos(3*a+x)+.05*Math.sin(4*a+i));
    const u=radius*Math.cos(a),v=radius*Math.sin(a);
    return [x+u+lean*t,y+t*h+.18*u-.09*v+.04*Math.sin(4.91*j+i),z+v];
  });
  let rim=section(0,.9);
  for(let i=0;i<n;i++) {
    rim[i][1]-=.91;
    c.panel(shades[0],0,[x,y-.92,z],rim[i],rim[(i+n-1)%n]);
  }
  for(let i=1;i<=layers;i++){
    yield;
    const width=(i===layers?.84:i%2?.93:1.04)*(1-.15*i/layers);
    const next=section(i,width);
    band(c,rim,next,shades[i-1]);
    rim=next;
  }
  for(let i=0;i<n;i++)c.panel(shades[layers-1],0,rim[i],rim[(i+1)%n],[x+lean,y+h+.082,z]);
}

// Cloth and wooden spars on the final stamp. The forked swallowtail ribbons
// share the weather-responsive pennant shader, even on the compact mesh.
function finish(steps:Generator<void>) {
  while (!steps.next().done) { /* synchronous callers */ }
}

export function summitBanner(stop:Stop) { finish(summitBannerSteps(stop)); }

export function* summitBannerSteps(stop:Stop) {
  const c=stop.craft,x=.85,z=-8.55,y=stop.foot(x,z,1.96,6.92,[4.5,4.06]);
  yield* stack(c,x,y,z,1.97,1.89,snow,.14);
  for(const [i,[u,v,r,h]] of [[x+2,z-.21,1.34,2.48],[x-2.28,z-.82,1.57,3.07],
      [x+3.94,z-.55,1.22,1.47],[x-3.61,z-1.67,.92,1.77]].entries()){
    yield;
    const at=stop.foot(u,v,r,h+.49);
    yield* stack(c,u,at,v,r,h,snow,i%2?.18:-.14);
  }
  c.column(oak,x,y+4.12,z,.141,4.89);
  c.jewel(trim,x,y+6.61,z,.21,.31,.21,LAMP);
  c.beam(ink,[x-1.9,y+5.97,z],[x+1.92,y+5.97,z],.19);
  for(let i=-2;i<=2;i++){
    yield;
    const u=x+i*.77,h=y+6-.4*Math.abs(i);
    const ribbon=(v:number,t:number):Point=>[u+v+.46*t,h-t*(i===0?2.05:1.29),z+.27*Math.sin(5*t+i)];
    c.beam(cream,[u,y+6,z],ribbon(0,0),.054);
    const tint=i%2===0?vermilion:'#3476bf';
    for(let j=0;j<4;j++) {
      const a=j/4,b=(j+1)/4;
      c.panel(tint,FABRIC,ribbon(-.3,a),ribbon(.3,a),ribbon(.3,b),ribbon(-.3,b));
    }
    const tip=ribbon(.01,.55);
    c.jewel('#ffe8ad',tip[0],tip[1],tip[2]+.025,.17,.31,.12,LAMP);
    for(const sign of [-1,1])c.pennant(tint,ribbon(0,1),ribbon(.3*sign,1),ribbon(.27*sign,1.38));
  }
  for(const side of [-1,1]){
    yield;
    const u=x+1.4*side;
    c.pennant(trim,[u,y+6,z],[u+side*.47,y+6,z],[u+side*.98,y+5.48,z]);
  }
}

export function copperCrown(stop:Stop) { finish(copperCrownSteps(stop)); }

export function* copperCrownSteps(stop:Stop){
  const c=stop.craft,x=-2.65,z=-7.23,y=stop.foot(x,z,2.72,5.89,[3.55,3.11]);
  const bronze='#b96939', verdigris='#15776c';
  yield* stack(c,x,y,z,2.84,1.74,basalt,-.09);
  const radial=(a:number,r:number,h:number):Point=>[x+r*Math.sin(a),y+h,z+r*Math.cos(a)];
  const n=16;
  const rim=(r:number,h:number)=>Array.from({length:n},(_,i)=>radial(2*pi*i/n,r,h));
  const base=rim(2.15,1.49),lip=rim(2.26,2.83);
  band(c,base,lip,bronze);
  band(c,lip,rim(2.39,3.14),verdigris);
  for(const h of [1.84,2.71,3.08])c.column('#f8ae4b',x,y+h,z,h<2?2.39:2.51,.15);
  for(let j=0;j<8;j++){
    yield;
    const a=pi*j/4;
    const low=radial(a,2.51,3.14),height=5.29-.83*(j%2);
    const tip=radial(a,2.93,height);
    for(const sign of [-1,1]) {
      const notch=radial(a+sign*pi/8,2.41,3.12);
      c.panel(sign>0?trim:bronze,0,low,notch,tip);
      c.beam('#fac94a',notch,tip,.093,0);
    }
    c.jewel('#8cfff4',...radial(a,2.9,height-.83),.23,.45,.22,LAMP);
    c.jewel(trim,...tip,.17,.34,.17);
    const b=a+pi/8;
    const lo=radial(b,2.2,1.9),hi=radial(b,2.27,2.63);
    for(const sign of [-1,1])c.panel(sign>0?'#418977':verdigris,0,lo,radial(b+sign*.14,2.26,2.31),hi);
    c.jewel(trim,...radial(a,2.22,2.31),.15,.17,.15);
  }
}

// Concentric slices through a hollow geode. Keep the same mineral contour
// on consecutive bands, unlike the deliberately fractured outer rock.
export function agate(stop:Stop) { finish(agateSteps(stop)); }

export function* agateSteps(stop:Stop) {
  const c=stop.craft;
  for(const [x,z,r] of [[2.42,-7.51,2.48],[6.28,-5.57,1.37]]){
    yield;
    const y=stop.foot(x,z,1.08*r,2.54*r);
    ledge(c,x,y,z,1.09*r,.49*r,basalt);
    const n=c.compact?18:30;
    const slice=(a:number,w:number,d:number):Point=>{
      const grain=.87+.062*Math.sin(4*a+x)+.039*Math.cos(7*a+z);
      const dx=w*grain*Math.sin(a),dy=w*grain*Math.cos(a);
      return [x+r*(dx+.16*dy),y+r*(1.25+1.17*dy),z+r*(d-.19*dy)];
    };
    const rim=(w:number,d:number)=>Array.from({length:n},(_,i)=>slice(i*2*pi/n,w,d));
    let edge=rim(.71,-.78);
    for(let j=0;j<n;j++)c.panel('#522f43',0,edge[(j+1)%n],edge[j],[x,y+1.26*r,z-.84*r]);
    const layers:[number,number,string][]=[
      [.99,-.34,'#6f3f4b'],[1,.28,'#a25452'],[.94,.39,'#e38856'],[.87,.41,'#ffcb88'],
      [.82,.43,'#d74542'],[.73,.45,'#ffd785'],[.69,.46,'#bc3745'],[.57,.42,'#f88f4f'],
      [.52,.39,'#fff1bf'],[.41,.29,'#a64455'],[.29,.19,'#853147']];
    for(const [w,d,color] of layers) {
      yield;
      const next=rim(w,d);
      band(c,edge,next,color);
      edge=next;
    }
    for(let i=0;i<n;i++){
      if ((i & 3)===0) yield;
      const a=i*2*pi/n;
      const tip=slice(a,.21+.068*Math.sin(4.68*i),.34);
      const knot=slice(a,.36,.25);
      const left=edge[i],right=edge[(i+1)%n];
      c.panel('#572036',0,[x,y+1.25*r,z+.08*r],left,right);
      c.panel('#ffb454',0,left,knot,tip);
      c.panel('#ffc78a',LAMP,tip,right,knot);
      c.panel('#d05546',0,left,tip,right);
    }
  }
}

export function longwall(stop:Stop) { finish(longwallSteps(stop)); }

export function* longwallSteps(stop:Stop) {
  const c=stop.craft;
  const shades=['#85544a','#b87155','#efad72','#d99061','#ffb56a','#b5674f',
    '#e99857','#a35a42','#d7844b','#e2974b','#698446','#b2b552'];
  for(const [x,z,r,h] of [[-1.06,-9.52,2.1,3.37],[2.31,-8.96,2.45,6.24],
    [5.58,-7.51,2.41,5.33],[7.13,-5.37,1.34,2.19],[3.75,-6.91,1.34,1.54]]){
    yield;
    const y=stop.foot(x,z,r,h+.73);
    yield* stack(c,x,y,z,r,h,shades,-.32);
    const count=c.compact?3:7;
    for(let j=0;j<count;j++) {
      yield;
      // Moss cascades over the upper ledge, with each vine anchored back
      // into the cap and leaves unfurling lower down the front face.
      let root:Point=[x-.32+.36*r*Math.sin(j),y+h-.16,z+.41*r];
      for(let i=0;i<=4;i++) {
        const u=x-.32+.51*r*Math.sin(j)+.086*Math.sin(i+j);
        const v=z+r*(.76+.067*Math.sin(i*.39+j));
        const tip:Point=[u,y+h-.12-i*(.29+.15*Math.cos(j*3.1)),v];
        c.beam('#486738',root,tip,.059,0);
        c.panel(i%2?'#98b84d':'#538039',0,tip,[u+.16,tip[1]+.08,v],[u+.21,tip[1]-.34,v+.08]);
        root=tip;
      }
    }
  }
}

// The facets form two large wings and two trailing lobes. The coloured
// stone is thicker along the veins and thins out towards the outer rim.
export function amethyst(stop:Stop) { finish(amethystSteps(stop)); }

export function* amethystSteps(stop:Stop){
  const c=stop.craft,x=-2.68,z=-7.05,y=stop.foot(x,z,2.21,6.32,[2.35,3.96]);
  ledge(c,x,y,z,2.27,1.08,['#51345a','#68338a','#9162ca','#a071d2']);
  const p=(u:number,v:number,d:number):Point=>[x+u,y+v,z+d];
  const core=p(0,3.23,.16);
  c.jewel('#732fcc',x,y+2.07,z,.54,1.76,.63);
  c.jewel('#ebc2ff',...core,.37,1.11,.61,LAMP);
  c.jewel('#9e5fee',x,y+4.14,z,.32,.36,.36);
  for(const side of [-1,1]){
    yield;
    const root=p(.16*side,3.23,.13);
    for(const lobe of [false,true]) {
      yield;
      const points=lobe?[[2.97,3.52],[2.84,2.72],[2.41,2.09],[1.99,1.39],[1.23,2.11],[.72,2.31]]:
        [[.38,4.17],[1.14,5.2],[2.48,5.7],[3.48,6.13],[3.24,5.23],[3.51,4.4],[2.69,3.38]];
      const a=p((lobe?1.54:1.85)*side,lobe?2.75:4.24,.96);
      const b=p((lobe?1.54:1.85)*side,lobe?2.75:4.24,-.43);
      const poly=[root,...points.map(([u,v])=>p(u*side,v,u*.09+.16*Math.sin(5*v)))];
      for(let j=0;j<poly.length;j++){
        if ((j & 3)===0) yield;
        const u=poly[j],v=poly[(j+1)%poly.length];
        const tones=lobe?['#ef94ff','#b742d4','#ff9ee8']:['#965fff','#6f37ce','#cca3ff'];
        c.panel(tones[j%3],0,a,u,v);
        c.panel(tones[(j+1)%3],0,b,v,u);
        c.beam('#e2bbff',u,v,.061,LAMP);
        if(j%2===0)c.beam('#a478ff',a,u,.047,LAMP);
      }
      c.jewel(lobe?'#ffc8ff':'#7cddff',...a,.24,.34,.19,LAMP);
    }
    const tip=p(.49*side,4.83,.44);
    c.beam(trim,p(0,4.21,.28),tip,.059,0);
    c.jewel(trim,...tip,.13,.13,.13,LAMP);
  }
  for(let j=0;j<10;j++){
    yield;
    const a=j*pi/5;
    c.jewel(j%2?'#a36cff':'#6840b6',x+1.34*Math.sin(a),y+.96,z+1.32*Math.cos(a),.29,.52+.59*Math.cos(a*2)**2,.33);
  }
}

export function icefield(stop:Stop) { finish(icefieldSteps(stop)); }

export function* icefieldSteps(stop:Stop){
  const c=stop.craft;
  // Split flutes rise from a common snow apron. A six-pointed rime star is
  // held just clear of the recessed glacial face by the central ice column.
  for(const [x,z,r,h] of [[-4.51,-6.88,2.63,5.56],[6.84,-7.32,1.51,2.82]]){
    yield;
    const y=stop.foot(x,z,r,h+1.28);
    yield* stack(c,x,y,z,r,.98,snow,.12);
    for(let i=-3;i<=3;i++){
      yield;
      const a=i*.47;
      const u=x+r*.69*Math.sin(a),v=z-r*.43*Math.cos(a);
      const crest=h*(.77+.29*Math.cos(a*2))+.29*Math.cos(i*2.56);
      c.column(i%2?'#4bb8db':'#468cc1',u,y+crest*.5,v,r*.23,crest);
      c.column('#e6fafc',u,y+crest,v,r*.24,.34);
      c.jewel('#a3eeff',u,y+crest+.16,v,r*.18,.41,r*.19);
    }
    const scale=h*.31;
    const center:Point=[x,y+h*.64,z+.48];
    c.beam('#b8edf6',[x,center[1],z-1.13],center,.21,0);
    c.jewel('#dcfdff',...center,.41,.41,.34,LAMP);
    for(let i=0;i<6;i++){
      yield;
      const a=i*pi/3;
      const spoke=(d:number,u:number):Point=>[x+scale*(d*Math.sin(a)+u*Math.cos(a)),
        y+h*.64+scale*(d*Math.cos(a)-u*Math.sin(a)),z+.48];
      c.beam('#c0f3ff',center,spoke(1,0),.139,LAMP);
      for(const sign of [-1,1]){
        c.beam('#9befff',spoke(.51,0),spoke(.79,sign*.26),.12,LAMP);
        if(!c.compact)c.beam('#f2ffff',spoke(.72,0),spoke(.9,sign*.16),.08,LAMP);
      }
      c.jewel('#e4fcff',...spoke(1,0),.097,.097,.092,LAMP);
    }
  }
}
