import { Color } from 'three';
import { shopSign, counterCloth } from './marketOrnament';
import type { Goods, STALLS } from './marketLayout';
import { Craft, cream, ink, oak, teal, trim, vermilion, FABRIC, LAMP, WOOD, type Point } from './marketCraft';

const silks=['#499ba8','#ee566c','#ffc764','#9355a7','#e57836'];
const top=1.026+.183/2;
const apples=['#de4437','#f78d2f','#e85b2d'];
const pears=['#a7c34d','#85b74d','#ddce51'];
// The resting face of Craft's smooth icosahedron lies at this fraction
// of its nominal radius. Keep every loaf and fruit on the tray lining.
const support=Math.sqrt((5+Math.sqrt(5))/10);

// Each course gives the radius, height, and finish of the strip leading
// to the next course. A single continuous profile avoids intersecting jars.
type Course=readonly [number,number,string,number?];
function turned(c:Craft,x:number,y:number,z:number,f:number,r:number,h:number,
  sides:number,courses:readonly Course[]) {
  const point=(i:number,w:number,v:number):Point=>{
    const a=(i-.5)*Math.PI*2/sides;
    return [x+f*r*w*Math.sin(a),y+h*v,z+f*r*w*Math.cos(a)];
  };
  for(let i=0;i<sides;i++)for(let j=0;j<courses.length-1;j++) {
    const [w,v,hue,kind=0]=courses[j],[W,V]=courses[j+1];
    const a=point(i,w,v),b=point(i+1,w,v),d=point(i+1,W,V);
    if(!w)c.panel(hue,kind,a,d,point(i,W,V));
    else if(W)c.panel(hue,kind,a,b,d,point(i,W,V));
    else c.panel(hue,kind,a,b,d);
  }
  return point;
}

function medicineJar(c:Craft,x:number,y:number,z:number,f:number,blue:boolean) {
  const glaze=blue?'#245d96':'#ac463d',deep=blue?'#1e376a':'#703433';
  const r=blue?.202:.174,h=blue?.511:.439,n=c.compact?10:14;
  const point=turned(c,x,y,z,f,r,h,n,[
    [.58,0,deep],[.66,.061,cream],[.63,.123,glaze],[.916,.249,glaze],
    [1,.364,cream],[1,.581,cream],[.91,.651,glaze],[.547,.748,glaze],
    [.514,.79,trim],[.545,.825,deep],[.659,.859,trim],[.635,.882,glaze],
    [.192,.953,deep],[0,.959,deep],
  ]);
  // Painted petals follow the facets around the porcelain belly.
  for(let i=0;i<n;i++){
    c.panel(i%2?glaze:deep,0,point(i,1.014,.469),point(i+.5,1.014,.379),
      point(i+1,1.014,.469),point(i+.5,1.014,.564));
  }
  c.puff(trim,x,y+h*.974,z,.039,.043,.039);
}

function amberBottle(c:Craft,x:number,y:number,z:number,f:number,small:boolean) {
  const r=small?.074:.103,h=small?.265:.355;
  const amber=small?'#cd5929':'#f09c38';
  const point=turned(c,x,y,z,f,r,h,c.compact?7:9,[
    [.63,0,'#713325'],[.941,.069,amber,LAMP],[1,.405,amber,LAMP],
    [.968,.46,'#ffe593',LAMP],[.942,.494,amber],[.442,.625,'#efb45b'],
    [.379,.759,trim],[.512,.779,trim],[.512,.839,oak,WOOD],
    [.345,.842,'#a36939',WOOD],[.414,1,'#d59455',WOOD],[0,1,oak],
  ]);
  c.panel('#fff1c0',LAMP,point(.18,1.054,.154),point(.32,1.054,.178),
    point(.38,1.054,.373),point(.23,1.054,.381));
}

function flowerBasket(c:Craft,x:number,y:number,z:number,f:number) {
  const n=c.compact?8:12;
  const rim=(i:number,t:number):Point=>[x+.235*Math.cos(i*2*Math.PI/n)*(.78+t*.22),
    y+.173*t,z+.175*Math.sin(i*2*Math.PI/n)*(.78+t*.22)];
  for(let i=0;i<n;i++) {
    for(let j=0;j<3;j++){
      const a=j*.29,b=(j+1)*.29;
      c.panel((i+j)%2?'#ca8341':'#a15b34',WOOD,rim(i,a),rim(i+1,a),rim(i+1,b),rim(i,b));
    }
    c.panel('#f2bd70',0,rim(i,.87),rim(i+1,.87),rim(i+1,1),rim(i,1));
    c.panel('#603221',0,rim(i,1),rim(i+1,1),[x,y+.125,z]);
  }
  const blooms=['#dea146','#b23f46','#df9343','#9260a4','#f1b64c'];
  for(let i=-2;i<=2;i++){
    const u=x+i*.083,v=z+f*(i%2?.076:-.019),top=y+.362-Math.abs(i)*.033;
    const stem:Point=[u,top,v];
    c.beam('#779551',[x+i*.057,y+.126,z],stem,.016);
    for(const s of [-1,1]){
      const leaf:Point=[u+.083*s,top-.069,v+f*.032];
      c.panel(s>0?'#608b4b':'#97b34b',FABRIC,[u,top-.123,v],leaf,[u+.065*s,top-.018,v-f*.035]);
      c.puff(blooms[i+2],u+s*.023,top,v,.038,.037,.043);
    }
    c.puff('#ffdc89',u,top+.017,v+f*.023,.027,.031,.025);
  }
}

function apothecary(c:Craft,x:number,z:number,f:number,left:boolean) {
  const side=left?-1:1;
  // Leave open planks between small groups. The tall jars sit furthest
  // out and behind the corked samples on the customer's edge of the shelf.
  medicineJar(c,x+side*.245,top,z-f*.106,f,left);
  if(left) {
    amberBottle(c,x+.185,top,z+f*.143,f,false);
    amberBottle(c,x+.409,top,z+f*.077,f,true);
  } else flowerBasket(c,x-.214,top,z+f*.088,f);
}

// Broad plank with a narrow bevel, a fabric lining and no internal faces.
function tray(c:Craft,x:number,z:number,w:number,d:number,lining:string) {
  const p=(i:number,j:number):Point=>[x+w*(i<2?1:-1)*(j ? .995 : .91),
    top+(j ? .092 : 0),z+d*(i===0||i===3?1:-1)*(j ? .995 : .89)];
  for(let i=0;i<4;i++) {
    const k=(i+1)%4;
    c.panel(i%2?oak:'#bf7b39',WOOD,p(i,0),p(k,0),p(k,1),p(i,1));
  }
  c.panel(lining,FABRIC,p(0,1),p(1,1),p(2,1),p(3,1));
  return top+.092;
}

function provisions(c:Craft,x:number,z:number,f:number,left:boolean,loaves:boolean) {
  const y=tray(c,x,z,loaves ? .43 : c.compact ? .366 : .456,loaves ? .275 : .235,'#855039');
  if(loaves) {
    for(const s of [-1,0,1]){
      const u=x+s*.258,v=z+f*(s ? .019 : -.044),h=s ? .09 : .102;
      const cy=y+h*support;
      c.puff(left?'#f4a53b':'#c96528',u,cy,v,.12,h,.207);
      // Slashed crust follows the two top facets on either side of the crown.
      for(const side of [-1,1]){
        const slash=(a:number,b:number):Point=>{
          const t=.201+.067*a+.091*b;
          return [u+a*.035,cy+h*(support-.381966*t)+.002,v+side*.207*t];
        };
        c.panel('#ffdf95',0,slash(-1,0),slash(1,0),slash(1,1),slash(-1,1));
      }
    }
    return;
  }
  const count=c.compact?3:4,tones=left?apples:pears;
  for(const depth of [-1,1])for(let i=0;i<count;i++) {
    const u=x+(i-(count-1)/2)*.214,seed=i+(depth<0?1:0);
    const v=z+f*(depth*.103+.012*Math.sin(i*3.9));
    const r=.077+.007*(seed%3),h=left?r*.96:r*1.116;
    c.puff(tones[seed%3],u,y+support*h,v,r,h,r);
    const leaf=y+2*support*h,dir=seed%2?-1:1;
    c.panel(seed%2?'#83b347':'#479151',FABRIC,[u,leaf-.01,v],
      [u+dir*.033,leaf+.033,v+.023],[u+dir*.078,leaf+.045,v-.012],[u+dir*.042,leaf+.009,v-.031]);
  }
}

function silk(c:Craft,x:number,z:number,f:number,left:boolean) {
  const fold=[[-.378,0],[.378,0],[.44,.076],[.378,.152],[-.378,.152],[-.44,.076]];
  for(let i=0;i<(left?2:3);i++){
    const u=x+(i%2 ? .041 : -.027),y=top+.152*i,v=z+i*.027*f;
    const dye=silks[left?i:i+2];
    const pt=(j:number,s:number):Point=>[u+fold[j][0],y+fold[j][1],v+.303*s*f];
    for(const s of [-1,1]) {
      for(let j=1;j<5;j++)c.panel(dye,FABRIC,pt(0,s),pt(j,s),pt(j+1,s));
    }
    for(let j=1;j<6;j++) {
      const k=(j+1)%6;
      c.panel(j===3?dye:silks[(i+4)%5],FABRIC,pt(j,-1),pt(j,1),pt(k,1),pt(k,-1));
    }
    const seam=(s:number,t:number):Point=>[u+s*.046,y+.152*t,v+.306*f];
    c.panel(trim,FABRIC,seam(-1,0),seam(1,0),seam(1,1),seam(-1,1));
    if(i===(left?1:2))c.panel(trim,FABRIC,[u-.046,y+.154,v-.303],[u+.046,y+.154,v-.303],
      [u+.046,y+.154,v+.303],[u-.046,y+.154,v+.303]);
  }
}

function perfume(c:Craft,x:number,z:number,f:number,left:boolean) {
  for(const s of [-1,0,1]){
    const u=x+s*.266,v=z+f*(s ? .056 : -.083),h=s ? .302 : .411,r=s ? .089 : .111;
    const tint=left ? (s?teal:'#356aa2') : (s?'#be6629':'#b54653');
    const pt=turned(c,u,top,v,f,r,h,6,[
      [.74,0,ink],[1,.074,tint],[1,.207,cream],[1,.437,tint],
      [.926,.552,tint],[.397,.693,tint],[.498,.856,trim],
      [.36,.875,'#ac753e',WOOD],[.43,1,'#da9457'],[0,1,trim]
    ]);
    const seal=(i:number,t:number)=>pt(i,.884/Math.cos((i-.5)*Math.PI/3),t);
    c.panel(trim,0,seal(.5,.218),seal(.91,.322),seal(.5,.423),seal(.09,.322));
    c.panel('#ffe5ae',LAMP,pt(.17,1,.503),pt(.26,1,.529),pt(.36,.693,.624),pt(.218,.728,.603));
  }
}

function bouquet(c:Craft,x:number,z:number,f:number,left:boolean) {
  turned(c,x,top,z,f,.284,.347,8,[
    [.68,0,oak,WOOD],[.96,.791,trim],[1,.827,ink],[1,.964,trim],[0,.911,ink]
  ]);
  const tones=left?['#ffa5c7','#e5445e']:['#a877e1','#ff8fd6'];
  for(let i=0;i<(c.compact?5:8);i++){
    const a=i*2.4,u=x+Math.cos(a)*.288,v=z+Math.sin(a)*.234;
    const y=top+.662+.125*(i%3);
    for(const side of [-1,1]){
      const dx=side>0 ? .016 : 0,dz=side<0 ? .016 : 0;
      c.panel('#568539',0,[x-dx,top+.27,z-dz],[x+dx,top+.27,z+dz],[u+dx,y,v+dz],[u-dx,y,v-dz]);
      const stem:Point=[u+(x-u)*.31,y+(top+.27-y)*.31,v+(z-v)*.31];
      c.panel(side>0?'#77aa3d':'#4a9555',FABRIC,stem,[u+.086*side,y-.168,v-.045],
        [u+.181*side,y-.094,v+.08],[u+.058*side,y-.11,v+.063]);
    }
    const tip=(angle:number,r:number,dy:number):Point=>[
      u+r*Math.cos(angle),y+r*Math.sin(angle)+dy*.51,v+f*(dy-r*.4*Math.sin(angle))];
    for(let j=0;j<6;j++){
      const t=i+j*Math.PI/3;
      c.panel(tones[i%2],FABRIC,tip(t,.01,0),tip(t+.55,.084,.056),tip(t,.145,.067),tip(t-.55,.084,.056));
    }
    c.panel('#ffde42',LAMP,tip(0,.052,.038),tip(1.57,.052,.038),tip(3.14,.052,.038),tip(4.71,.052,.038));
  }
}

function merchandise(c:Craft,x:number,z:number,f:number,k:number,stock:Goods){
  if(k===1){
    const y=tray(c,x,z,.593,.337,'#9f403c');
    // Shallow coin stacks and a paper tally leave a clear view of the vendor.
    for(const s of [-1,1])turned(c,x+s*.31,y,z+s*.062,f,.088,.042,6,[[1,0,trim],[1,1,cream],[0,1,trim]]);
    c.panel(cream,FABRIC,[x-.118,y+.003,z-.169],[x+.159,y+.003,z-.124],
      [x+.117,y+.003,z+.173],[x-.151,y+.003,z+.144]);
    return;
  }
  const left=k===0;
  switch(stock){
    case 'fruit':
    case 'loaves': provisions(c,x,z,f,left,stock==='loaves');break;
    case 'silk':silk(c,x,z,f,left);break;
    case 'pots':apothecary(c,x,z,f,left);break;
    case 'bottles':perfume(c,x,z,f,left);break;
    case 'flowers':bouquet(c,x,z,f,left);break;
  }
}

// Shade and topper share rings, with no flat amber block in the middle.
// Keep the cord inside the existing roof beam and put the broadest paper
// at the flame. A darker upper and lower band avoids a glowing silhouette.
function paperLight(c:Craft,x:number,z:number) {
  turned(c,x,0,z,1,1,1,6,[
    [0,2.623,trim],[.152,2.69,ink],[.142,2.738,'#bd4c2f',LAMP],
    [.193,2.827,'#ee893c',LAMP],[.236,2.939,'#ffcc7e',LAMP],
    [.236,3.056,'#ee893c',LAMP],[.193,3.168,'#bd4c2f',LAMP],
    [.142,3.257,ink],[.152,3.318,trim],[0,3.38,ink]
  ]);
  for(const [a,b] of [[.021,0],[0,.021]])c.panel(ink,WOOD,[x-a,3.354,z-b],[x+a,3.354,z+b],
    [x+a,3.556,z+b],[x-a,3.556,z-b]);
}

function post(c:Craft,x:number,z:number) {
  // All four ends are already masked by the paving and transverse beam.
  const at=(j:number,w:number,y:number):Point=>[x+(j<2?w:-w),y,z+(j===0||j===3?w:-w)];
  for(let j=0;j<4;j++){
    const k=(j+1)%4;
    const face=(dye:string,w:number,low:number,high:number,kind:number)=>
      c.panel(dye,kind,at(j,w,low),at(k,w,low),at(k,w,high),at(j,w,high));
    face(oak,.135,0,3.72,WOOD);
    face(trim,.15,.275,.465,0);
    face(ink,.15,3.15,3.37,WOOD);
  }
}

export function stall(c:Craft,cart:typeof STALLS[number]){
  const {x,z,dye,stock}=cart;
  shopSign(c,cart);
  const shade='#'+new Color(dye).multiplyScalar(.706).getHexString();
  const weave='#'+new Color(dye).lerp(new Color(cream),.073).getHexString();
  const f=z<0?1:-1;
  for(const s of [-1,1]){
    for(const a of [-1,1]){
      const px=x+s*2.87,pz=z+a*1.87;
      post(c,px,pz);
      if(!c.compact)c.beam(oak,[px,2.77,pz],[px-s*.91,3.54,pz],.14);
    }
    c.beam(ink,[x+s*2.87,3.73,z-2.13],[x+s*2.87,4.57,z],.16);
    c.beam(ink,[x+s*2.87,3.73,z+2.13],[x+s*2.87,4.57,z],.16);
    c.box(oak,x,3.62,z+s*1.87,6.52,.193,.188,WOOD);
    for(let j=-3;j<=3;j++){
      const a=x+(j-.5)*.98,b=a+.98, end=z+s*2.67, mid=z+s*1.54;
      // A slight sag between the two corner pins. Keep the .98 metre stripe
      // pitch and straight valance aligned with the stitched overlay.
      const sag=(u:number)=>.122*(1-((u-x)/3.43)**2);
      const height=(u:number)=>4.01-sag(u);
      const edge=(u:number)=>3.374-sag(u)*.5;
      const dyed=j%2===0;
      c.panel(dyed?weave:cream,FABRIC,[a,4.62,z],[b,4.62,z],[b,height(b),mid],[a,height(a),mid]);
      c.panel(dyed?dye:'#ffe8b3',FABRIC,[a,height(a),mid],[b,height(b),mid],[b,3.62,end],[a,3.62,end]);
      c.panel(dyed?shade:'#f8dca5',FABRIC,[a,3.62,end],[b,3.62,end],[b,edge(b),end],[a,edge(a),end]);
      c.pennant(dyed?dye:cream,[a,edge(a),end],[b,edge(b),end],[a+.49,3.176-sag(a+.49),end]);
    }
    c.panel(dye,FABRIC,[x+s*3.42,4.6,z],[x+s*3.42,3.615,z+2.57],[x+s*3.42,3.615,z-2.57]);
    paperLight(c,x+s*2.36,z+f*1.875);
  }
  c.box(ink,x,4.62,z,6.94,.153,.16,WOOD);
  const counter=z+1.16*f;
  c.box(oak,x,.542,counter,5.08,1.01,1,WOOD);
  c.box('#bc7842',x,1.026,counter,5.28,.183,1.162,WOOD);
  c.box(ink,x,.15,counter,5.16,.187,1.09,WOOD);
  for(let i=-1;i<=1;i++){
    const dx=x+1.57*i;
    counterCloth(c,dx,counter,f,dye,i?cream:vermilion);
    merchandise(c,dx,counter,f,i+1,stock);
  }
}
