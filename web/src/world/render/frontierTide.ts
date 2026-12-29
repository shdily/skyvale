import { band, ledge, type Stop } from './frontierCraft';
import { type Craft, type Point, cream, LAMP, trim, WATER } from './marketCraft';

const pi=Math.PI;
const reef=['#355562','#577180','#92bbac'];

// Soften the seam between rock and sand. Each root samples the same terrain
// triangle as the player's feet, even at the lip of the intertidal shelf.
function* wrack(stop:Stop,x:number,z:number,r:number) {
  const c=stop.craft;
  for(let k=0;k<(c.compact?9:19);k++){
    yield;
    const a=k*2.4+x, w=r*(.83+.22*Math.sin(k*4.67));
    const u=x+Math.sin(a)*w,v=z+Math.cos(a)*w, y=stop.ground(u,v);
    const h=.41+.26*Math.cos(a*3+x);
    if(k%3===0){
      c.jewel(k%2?'#c69b83':'#66888c',u,y,v,.51,h*.55,.46);
      continue;
    }
    for(let i=-2;i<=2;i++) {
      const bend=i*.095,high=h*(1.17-.17*Math.abs(i));
      const a1:Point=[u+bend*.56-.082,y+high*.53,v+.11];
      const b1:Point=[u+bend*.56+.082,y+high*.53,v+.11];
      c.panel('#20897c',0,[u-.04,y-.09,v],[u+.04,y-.09,v],b1,a1);
      c.panel(i%2?'#6ebd83':'#afc95d',0,a1,b1,[u+bend,y+high,v+.1*Math.sin(k+i)]);
    }
    if(k%2===0)c.jewel('#f78465',u,y+h,v,.063,.17,.076,LAMP);
  }
}

function finish(steps:Generator<void>) {
  while (!steps.next().done) { /* synchronous callers */ }
}

export function amberPools(stop:Stop) { finish(amberPoolsSteps(stop)); }

export function* amberPoolsSteps(stop:Stop) {
  const c=stop.craft, size=c.compact?16:24;
  for(const [x,z,r,h] of [[-2.8,-5.8,2.84,1.42],[1.5,-7.3,2.5,1.91],[3.72,-4.82,1.74,.88]]) {
    yield;
    const y=stop.foot(x,z,r,h+.32);
    yield* wrack(stop,x,z,r);
    const loop=(scale:number,level:number,wave=0):Point[]=>Array.from({length:size},(_,i)=>{
      const a=2*pi*i/size;
      const l=r*scale*(.92+.06*Math.sin(a*4+x)+.02*Math.cos(3*a));
      return [x+l*Math.sin(a),y+level+wave*Math.cos(5*a+x),z+.84*l*Math.cos(a)];
    });
    // Annular travertine terraces with a flat, inset pool. Sparkling water
    // uses the same ripple pass as the fountain, with no extra draw calls.
    let rim=loop(.96,-1);
    yield;
    for(let j=0;j<size;j++)c.panel('#815644',0,[x,y-1,z],rim[j],rim[(j+1)%size]);
    const shelf=(tint:string,scale:number,level:number,wave:number)=>{
      const next=loop(scale,level,wave);
      band(c,rim,next,tint);
      rim=next;
    };
    shelf('#b25c31',1,h*.42,.059);
    yield;
    shelf('#ffa044',.91,h*.61,.06);
    const glint=loop(.91,h*.628,.06);
    band(c,rim,glint,'#ffb342',LAMP);
    rim=glint;
    yield;
    shelf('#763f31',.83,h*.66,.07);
    shelf('#dd772d',.93,h*.92,.04);
    shelf('#ffd074',.91,h+.09,.045);
    shelf('#ffefb5',.73,h+.13,.051);
    shelf('#6f9973',.66,h,0);
    for(let j=0;j<size;j++)c.panel('#15748a',WATER,[x,y+h,z],rim[j],rim[(j+1)%size]);
    for(let j=0;j<3;j++){
      yield;
      const a=j*2+x;
      const u=x+.75*r*Math.sin(a),v=z+.64*r*Math.cos(a);
      // Starfish drape over the lip rather than floating in the pool.
      const tip=(t:number,b:number):Point=>[u+b*Math.cos(t),y+h+.17,v+b*Math.sin(t)];
      for(let k=0;k<5;k++){
        const t=k*2*pi/5+a;
        c.panel('#f66645',0,tip(t-.53,.115),tip(t,.39),tip(t+.53,.115),[u,y+h+.26,v]);
      }
    }
  }
}

// Taper every branch of the fan. Each fork meets the next at a small
// irregular knuckle with orange tips. The thinner stems read against the sea.
function coral(c:Craft,from:Point,to:Point,r:number,color:string) {
  const dx=to[0]-from[0],dy=to[1]-from[1],l=Math.hypot(dx,dy);
  const rim=(p:Point,w:number):Point[]=>[[-w,0],[0,-w],[w,0],[0,w]].map(([u,v])=>
    [p[0]-dy*u/l,p[1]+dx*u/l,p[2]+v]);
  band(c,rim(from,r),rim(to,r*.65),color);
}

export function coralFan(stop:Stop) { finish(coralFanSteps(stop)); }

export function* coralFanSteps(stop:Stop) {
  const c=stop.craft;
  for(const [m,[x,z,scale]] of [[-1.93,-6.44,1],[3.37,-5.69,.72]].entries()){
    yield;
    const y=stop.foot(x,z,2.93*scale,6.39*scale,[2.22*scale,3.41*scale]);
    const point=(dx:number,dy:number,dz:number):Point=>[x+dx*scale,y+dy*scale,z+dz*scale];
    ledge(c,x,y,z,2.13*scale,1.05*scale,reef);
    yield* wrack(stop,x,z,2.04*scale);
    const palettes=m===0?['#a82c4d','#df3549','#ff6552','#ffbb82']:['#a84130','#e87532','#ffab34','#ffdd71'];
    const fork=point(.03,1.57,0);
    coral(c,point(-.12,.52,0),fork,.47*scale,palettes[0]);
    const count=c.compact?6:8;
    for(let k=0;k<count;k++){
      yield;
      const angle=(k/(count-1)-.5)*2.64;
      const s=Math.sin(angle),v=Math.cos(angle);
      const bend=point(1.48*s,1.63+1.8*v,.32*Math.cos(k*2.43));
      const end=point(2.31*s,2.18+2.23*v,.57*Math.sin(k*2.12));
      coral(c,fork,bend,.22*scale,palettes[0]);
      coral(c,bend,end,.16*scale,palettes[1]);
      const twig=point(1.77*s+.34*Math.cos(k*2),2.21+1.73*v,.91);
      coral(c,bend,twig,.125*scale,palettes[1]);
      for(let j=-1;j<=1;j++){
        yield;
        const bud:Point=[twig[0]+scale*(j*.26+.12*s),twig[1]+scale*(.36+.21*Math.cos(k+j)),twig[2]+.09*j];
        coral(c,twig,bud,.076*scale,palettes[2]);
        if(!c.compact)c.jewel('#ff8872',...bud,.088*scale,.11*scale,.09*scale,LAMP);
      }
      for(const side of [-1,1]){
        yield;
        const a=angle+side*.58;
        const t=1+.22*Math.sin(4.5*k-side);
        const h=point(2.31*s+Math.sin(a)*.74*t,2.87+2.18*v+.55*t*Math.cos(a),.6*Math.sin(k*2.12)+.13*side);
        coral(c,end,h,.103*scale,palettes[2]);
        for(const j of c.compact?[side]:[-1,1]){
          const tip:Point=[h[0]+scale*(j*.23+.19*s),h[1]+scale*(.32+.18*Math.sin(k+side+j)),h[2]+.1*j];
          coral(c,h,tip,.075*scale,palettes[2]);
          c.jewel(palettes[3],...tip,.073*scale,.094*scale,.08*scale,LAMP);
        }
      }
    }
    // Tubular sponges along the lower apron.
    for(let j=0;j<(c.compact?5:10);j++){
      yield;
      const a=j*2.4;
      const xz=point(1.12*Math.cos(a),.92+.21*Math.cos(3*a),1.13*Math.sin(a));
      const r=(.15+.13*Math.cos(a)**2)*scale;
      c.taper('#e47577',...xz,r,.87*scale);
      c.column('#ffc598',xz[0],xz[1]+.43*scale,xz[2],r*.78,.08*scale);
      c.column('#762c54',xz[0],xz[1]+.48*scale,xz[2],r*.46,.03*scale);
    }
  }
}

export function pearlShell(stop:Stop) { finish(pearlShellSteps(stop)); }

export function* pearlShellSteps(stop:Stop) {
  const c=stop.craft,x=-2.81,z=-6.36,y=stop.foot(x,z,2.85,5.97,[2.4,3.3]);
  ledge(c,x,y,z,2.81,1.03,reef);
  yield* wrack(stop,x,z,2.7);
  const ribs=c.compact?10:15;
  // A folded fan. Each rib bends independently from the hinge into the
  // white scalloped lip. The underside curls forward into a cradle.
  for(const back of [false,true]){
    yield;
    const pt=(rib:number,t:number):Point=>{
      const a=(rib/ribs-.5)*2.09;
      const ridge=rib%1===0?0:1;
      const radius=t*(4.54+.22*ridge+.14*Math.cos(7*a))*(back?1:.73);
      const bulge=1-Math.cos(t*pi);
      return [x+radius*.83*Math.sin(a),
        y+1+(back?radius*Math.cos(a):.39*bulge+.079*ridge*t),
        z-1.08+(back?.58*bulge-.16*ridge*t-.78*Math.sin(t*pi):radius*Math.cos(a))];
    };
    for(let j=0;j<2*ribs;j++){
      if ((j & 3)===0) yield;
      const k=j/2;
      const base=pt(k,0);
      c.panel(j%2?'#cf758b':'#ed8a8a',0,base,pt(k,.38),pt(k+.5,.38));
      for(const [a,b,shade] of [[.38,.85,0],[.85,.95,1],[.95,1,2]]){
        const colors=j%2?['#ffb5a9','#ff846e','#ffe6bc']:['#ffd9c9','#ffaf9c','#fffcda'];
        c.panel(colors[shade],shade===2?LAMP:0,pt(k,a),pt(k,b),pt(k+.5,b),pt(k+.5,a));
      }
    }
  }
  // A round pearl with cool lower facets, a warm crown and a tiny catchlight.
  let rim:Point[]=[];
  const segs=c.compact?10:16;
  for(let j=0;j<=8;j++){
    yield;
    const a=pi*j/8, r=1.01*Math.sin(a);
    const next:Point[]=Array.from({length:segs},(_,i)=>[x+r*Math.sin(2*pi*i/segs),y+2.34-Math.cos(a),z+.37+r*Math.cos(2*pi*i/segs)]);
    if(j)band(c,rim,next,['#989ce7','#abb6ee','#bbdaf5','#cfebff','#e8f7ff',cream,cream,cream][j-1],LAMP);
    rim=next;
  }
  c.jewel('#ffffff',x-.42,y+2.77,z+1.19,.18,.18,.13,LAMP);
}

export function seaArch(stop:Stop) { finish(seaArchSteps(stop)); }

export function* seaArchSteps(stop:Stop) {
  const c=stop.craft,z=-6.64,span=3.58;
  let left=0,right=0;
  for(const side of [-1,1]){
    yield;
    const x=side*span,y=stop.foot(x,z,1.84,6.99,[3.42,4]);
    if(side<0)left=y;else right=y;
    ledge(c,x,y,z,1.92,1.2,reef);
    yield* wrack(stop,x,z,1.88);
    for(let i=0;i<3;i++){
      yield;
      const h=2.6+.86*Math.cos(i*3+side),u=x+side*(1.1-i*.33),v=z+.54*i;
      c.taper('#398381',u,y+h/2,v,.61,h);
      c.column('#80e0cc',u,y+h,v,.432,.18);
    }
  }
  // The upper spans form one continuous vault above a walkable opening.
  // Irregular outer faces follow the fault lines, turquoise veins rim the cut.
  const n=16,sections=c.compact?8:12;
  let last:Point[]=[];
  for(let j=0;j<=n;j++){
    yield;
    const a=j*pi/n;
    const lift=left+(right-left)*j/n;
    const next:Point[]=Array.from({length:sections},(_,i)=>{
      const b=2*pi*i/sections;
      const r=1.2+.21*Math.cos(b*3+j*.91)+.15*Math.sin(7*a);
      return [-(span+r*Math.cos(b))*Math.cos(a),lift+.35+(5.1+r*Math.cos(b))*Math.sin(a),
        z+r*Math.sin(b)+.18*Math.sin(4*a)];
    });
    if(j) {
      for(let i=0;i<sections;i++){
        const k=(i+1)%sections;
        const vein=i===Math.floor(sections*.36);
        const colors=['#206b74','#236875','#398d8c','#358681','#5bada2','#71c6ae'];
        c.panel(vein?'#91ffdf':colors[(i+3*j)%6],vein?LAMP:0,last[i],last[k],next[k],next[i]);
      }
      if(j>2&&j<n-3) {
        const [x,y,depth]=next[2];
        c.jewel('#85d2bb',x,y+.23,depth,.4,.56,.42);
      }
    }
    last=next;
  }
  for(let j=-2;j<=2;j++) {
    yield;
    const x=j*.74, h=4.22-.14*j*j+(left+right)*.5;
    const l=j===0?1.19:.72-.16*Math.cos(4*j);
    c.beam(trim,[x,h+.25,z+.69],[x,h-l*.65,z+.69],.042,0);
    c.jewel('#92fde6',x,h-l*.67,z+.69,.123,l*.32,.12,LAMP);
  }
}
