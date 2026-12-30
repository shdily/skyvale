import * as THREE from 'three';
import { Surface, loop, type P } from './pinkStalls';

const gold=0xe2b978, light=0xffe7ae, pearl=0xfff9f0, bronze=0xaa7757;
const rose=0xef789e, coral=0xffc8d7, ruby=0xb33663, sea=0x85cdea;
const navy=0x2b395d, blue=0x7096cb, azure=0xa9cef1, silk=0xfff0df;
const midnight=0x1e2945, marine=0x384c71, velvet=0x5b77ac, sky=0xa0bde3;
const damask=0x4c6386, satin=0xfff7ed, shadowSilk=0xc3cedf, braid=0xc1925c;
const ivory=0xfff4de, flax=0xe2d4c8, ice=0xd6e7fa, iris=0x6980b7, linen=0xeee9e7;
const { sin, cos, PI } = Math;
const circle = (a: number, r: number, y: number): P => [r*sin(a), y, r*cos(a)];

// The band has unit radius. The sculpt and the palm constraints use the
// same two solid gold handles, just forward of the ears.
export function crownGrip(side: number, out: THREE.Vector3) {
  return out.set(side*1.04, .079, .245);
}

// Inside of the glove, measured from the wrist in units of body height.
export const palmDepth = .036, thumbOffset = .0165;

// Only the instance index changes. Keep every triangle touching the
// portrait mask, including the lower jaw, ears and animated eyelids.
export function courtUniform(level: THREE.Object3D, head: THREE.Object3D, height:number,visored=false) {
  const undo: (()=>void)[]=[];
  level.traverse(node=>{
    if(!(node instanceof THREE.SkinnedMesh))return;
    const source:THREE.BufferGeometry=node.geometry, index=source.index;
    const joint=node.skeleton.bones.indexOf(head as THREE.Bone);
    if(!index || joint<0 || source.groups.length || Object.keys(source.morphAttributes).length)return;
    const {position}=source.attributes;
    const portrait=visored?source.attributes._sv_face:undefined;
    const points=portrait?new Float32Array(3*position.count):undefined;
    const bind=new THREE.Matrix4().multiplyMatrices(node.skeleton.boneInverses[joint],node.bindMatrix);
    const p=new THREE.Vector3(), visible=new Uint8Array(position.count);
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(bind).divideScalar(height);
      if(portrait&&points){
        points[3*i]=p.x+.011;points[3*i+1]=p.y;points[3*i+2]=p.z;
        const face=portrait.getX(i)||portrait.getY(i)||portrait.getZ(i)||portrait.getW(i);
        visible[i]=face?2:(p.x+.011)**2+(p.z+.015)**2<=.09**2?1:0;
        continue;
      }
      // Older, unmarked residents use the original high-neck cut.
      const throat=Math.abs(p.x)<.037 && Math.abs(p.z)<.024;
      visible[i]=p.y>.077 || (throat && p.y>.058) ? 2 : p.y>.058 || throat ? 1 : 0;
    }
    const ids=index.array, keep=ids.slice();
    let count=0;
    for(let i=0;i<ids.length;i+=3){
      const a=ids[i],b=ids[i+1],c=ids[i+2];
      if(points){
        if(Math.max(visible[a],visible[b],visible[c])<2){
          // The old lenses and scarf share welded edges with the scalp.
          // Trim face centres under the new hair cap. Drop a whole spike
          // if even one endpoint crosses its lining at the temples.
          if(!visible[a]||!visible[b]||!visible[c])continue;
          const y=(points[3*a+1]+points[3*b+1]+points[3*c+1])/3;
          if(y<=.117||y>.247)continue;
          // Taper into the crown lining. A straight cut leaves the
          // outermost temple strips hanging by one vertex.
          const x=Math.abs(points[3*a]+points[3*b]+points[3*c])/3;
          if(x+.2*(y-.18)>.087)continue;
          const z=(points[3*a+2]+points[3*b+2]+points[3*c+2])/3;
          if((y>.193&&z>-.009)||(y>.231&&z>-.052))continue;
        }
      }else if(!visible[a]||!visible[b]||!visible[c]||Math.max(visible[a],visible[b],visible[c])<2)continue;
      keep[count++]=a;keep[count++]=b;keep[count++]=c;
    }
    if(!count || count===ids.length)return;
    const fitted=new THREE.BufferGeometry();
    fitted.attributes={...source.attributes};
    fitted.setIndex(new THREE.BufferAttribute(keep.subarray(0,count),1));
    fitted.boundingBox=source.boundingBox;
    fitted.boundingSphere=source.boundingSphere;
    node.geometry=fitted;
    undo.push(()=>{
      node.geometry=source;
      fitted.attributes={};
      fitted.dispose();
    });
  });
  return ()=>{for(const restore of undo)restore();};
}

// Two narrow rails carry open, interlaced leaves. Each stone is cut from
// eight facets so a little daylight catches on the crown at any angle.
function coronet(compact:boolean,prince:boolean){
  const s=new Surface(2300),count=prince?8:9,n=compact?count*3:count*5,k=compact?4:5;
  const base=PI/count,steps=compact?5:8;
  const jewel=(a:number,h:number,r:number,w:number,tall:number)=>{
    const rim=(j:number)=>circle(a+w*sin(j*PI/4),r,h+tall*cos(j*PI/4));
    const peak=circle(a-.14*w,r+.48*w,h+.11*tall),setting=circle(a,1.01,.112);
    const tones=prince?[ice,sea,blue,iris]:[coral,rose,0xe15989,ruby];
    for(let i=0;i<8;i++){
      s.face(tones[[1,2,2,3,2,1,0,1][i]],rim(i),rim(i+1),peak);
      s.face(gold,rim(i+1),rim(i),setting);
    }
    s.cord(light,loop(8,b=>circle(a+w*sin(b),r,h+tall*cos(b))),.012,4,true);
  };
  s.cord(gold,loop(n,a=>circle(a,1,.015)),.022,k,true);
  s.cord(light,loop(2*n,a=>circle(a,1.011,.086+.026*cos(count*a))),.017,k,true);
  for(let j=0;j<count;j++){
    const a=j*2*base,h=(prince?.27:.295)+.062*cos(a)+(j===0?.215:0);
    const point=(side:number,t:number)=>circle(a+side*base*(1-t)*(.89+.4*sin(PI*t)),
      1.013+.042*sin(t*PI)-.026*t,.063+h*(t-.092*sin(2*PI*t)));
    for(const side of [-1,1]){
      s.cord(gold,Array.from({length:steps+1},(_,i)=>point(side,i/steps)),.018,k);
      // Inverted scrolls end in paired lily buds between the tall leaves.
      const tip=circle(a+side*base*.88,1.04,.108+.55*h);
      s.cord(light,[point(side,.47),circle(a+side*base*.5,1.055,.11+.24*h),
        circle(a+side*base*.74,1.049,.093+.46*h),tip],.012,4);
      s.pearl(satin,...tip,.023,.035,.022,5,3);
    }
    s.pearl(pearl,...point(1,1),.034,.047,.034,k+1,4);
    s.pearl(light,...circle(a+base,1.012,.049),.027,.035,.027,5,3);
    if(j!==0)jewel(a,.153,1.055,.054,.082);
  }
  if(prince){
    for(const side of [-1,1]){
      s.cord(light,[circle(0,1.05,.241),circle(side*.13,1.063,.369),
        circle(side*.135,1.043,.427),circle(side*.047,1.01,.517)],.014,k);
    }
    jewel(0,.244,1.074,.114,.164);
  }else{
    // The shell is the negative space between pearl-tipped fan ribs.
    for(let i=-3;i<=3;i++){
      const t=i/3;
      const tip=circle(.251*t,1.021,.51-.109*t*t);
      s.cord(i%2===0?gold:light,[circle(.056*t,1.08,.159),circle(.126*t,1.092,.293),
        circle(.225*t,1.069,.408-.083*t*t),tip],.013,k);
      s.pearl(pearl,...tip,.026,.035,.026,k+1,3);
    }
    jewel(0,.243,1.112,.108,.144);
    for(const side of [-1,1]){
      const {x,y,z}=crownGrip(side,new THREE.Vector3());
      s.pearl(gold,x,y,z,.087,.066,.078,8,4);
      s.pearl(coral,x+side*.053,y+.016,z,.041,.044,.052,6,4);
    }
  }
  return s.finish();
}

// Shade the velvet and silk along the cut of the cloth. The soft highlights
// are baked once into the existing colour buffer, including the folds.
function clothFinish(s:Surface){
  const g=s.finish();
  const {position,normal,color}=g.attributes;
  for(let i=0;i<position.count;i++){
    const r=color.getX(i),green=color.getY(i),b=color.getZ(i);
    const white=green>.63 && b>.54 && r>.56;
    if(!white && (b<1.31*r || b<1.16*green))continue;
    const nx=normal.getX(i),nz=normal.getZ(i);
    const a=.5+.5*cos(63*position.getX(i)+9*position.getY(i)-1.6*nx);
    const glow=.72+.14*Math.abs(nz)+.16*a+.11*Math.max(0,normal.getY(i));
    const shade=white?.34+.64*glow:glow;
    color.setXYZ(i,Math.min(1,r*shade),Math.min(1,green*shade),Math.min(1,b*(white?.2+.8*shade:shade)));
  }
  return g;
}

// The lower two rings sit under the collar. The last three tuck behind
// the mandibular line of the moving head. Keep these first in the batch.
const throatProfile:readonly [number,number,number][]=[
  [0,.128,0xc07c62],[.042,.14,0xd08d69],[.039,.17,0xdf9d77],
  [.036,.194,0xefae84],[.038,.211,0xedaa7f],[.042,.229,0xe4a279],
  [.049,.245,0xd59670],[.053,.263,0xc58764],[0,.271,0xb77457],
];
const throatSides=18;
const throatCount=2+throatSides*(throatProfile.length-2);

// A short, lined cape drapes over two separately cut coat tails. The
// closed body under the tails stays tucked into the moving trouser yoke.
function mantle(compact:boolean,classic:boolean) {
  const s=new Surface(5800), folds=compact?24:40, edge=compact?4:5;
  if(!classic)s.turn(0xe6a981,-.01,0,-.03,throatProfile,throatSides,.662);
  const row=(n:number,f:(t:number)=>P)=>Array.from({length:n+1},(_,i)=>f(i/n));
  const cloak=(u:number,t:number,outer=0):P=>{
    const a=(u-.5)*(3.44-.95*t);
    const pleats=(.007+.011*t)*cos(12*PI*u)+outer;
    return [(.128+.079*t+pleats)*sin(a),.104-.351*t+.043*t*(1-cos(a*2.38))+.009*t*cos(12*PI*u),
      -(.113+.081*t+pleats)*cos(a)-.069*t*t];
  };
  s.sheet(iris,folds,compact?6:9,cloak);
  s.sheet(sky,folds,2,(u,t)=>cloak(u,.889+.103*t,.0023));
  for(const t of [.881,.985])s.cord(t>.96?gold:light,row(folds,u=>cloak(u,t,.003)),.0021,edge);
  for(const u of [0,1])s.cord(gold,row(9,t=>cloak(u,t)),.0028,edge);
  for(let k=0;k<6;k++){
    const m=(k+.5)/6;
    s.cord(light,row(8,t=>cloak(m+.124*(t-.5),.886-.078*sin(PI*t),.005)),.0014,4);
    s.pearl(satin,...cloak(m,.833,.006),.004,.008,.004,5,3);
  }
  const star=(t:number):P=>{
    const a=t*PI/8,r=t%2 ? .012 : t%4 ? .025 : .043;
    return cloak(.5+r*sin(a)/.51,.409+r*cos(a)/.35,.004);
  };
  for(let i=0;i<16;i++)s.face(i%2?gold:light,cloak(.5,.409,.016),star(i),star(i+1));
  s.pearl(ice,...cloak(.5,.409,.02),.009,.014,.007,7,4);
  for(const side of [-1,1]){
    for(let i=0;i<2;i++)s.cord(i?light:gold,row(11,t=>
      cloak(.5+side*(.028+.24*t),.41-.16*t+(.093+i*.056)*sin(t*PI),.004)),.0015,4);
    const tail=(u:number,t:number,offset=0):P=>{
      const start=.193+.953*t-.122*sin(PI*t);
      const a=start+(PI-start-.016-.056*t)*u;
      const fall=.137+.118*u+.035*sin(PI*u);
      const ripple=t*(.006*cos(8*PI*u)+.0025*cos(16*PI*u))+offset;
      return [side*(.111+.087*t+.011*sin(PI*t)+ripple)*sin(a),
        -.115-fall*t+.011*t*cos(4*PI*u),(.09+.066*t+ripple)*cos(a)-.062*t*t];
    };
    const cuts=compact?14:24;
    s.sheet(ivory,cuts,9,tail);
    s.sheet(ice,cuts,2,(u,t)=>tail(u,.914+.081*t,.002));
    for(const u of [0,1])s.cord(gold,row(9,t=>tail(u,t,.001)),.0019,edge);
    s.cord(gold,row(cuts,u=>tail(u,.995,.0026)),.0019,edge);
    for(const u of [.071,.529])s.cord(flax,row(9,t=>tail(u,.02+.889*t,.002)),.0014,4);
  }

  const jacket:[number,number,number][]=[
    [0,-.222,marine],[.078,-.218,marine],[.114,-.207,flax],
    [.127,-.193,linen],[.129,-.187,ivory],[.126,-.172,satin],
    [.118,-.149,linen],[.108,-.115,flax],[.103,-.084,linen],
    [.104,-.063,ivory],[.114,-.023,ivory],[.123,.015,satin],
    [.133,.06,pearl],[.13,.08,ivory],[.114,.098,satin],
    [.087,.119,linen],[.067,.137,shadowSilk],[.051,.148,linen],[0,.15,shadowSilk],
  ];
  const front=(x:number,y:number,offset=0)=>{
    for(let i=1;i<jacket.length;i++){
      const [r,h]=jacket[i], [pr,ph]=jacket[i-1];
      if(h<y)continue;
      const width=pr+(r-pr)*Math.max(0,(y-ph)/(h-ph));
      return .785*Math.sqrt(Math.max(.00008,width*width-x*x))+offset;
    }
    return offset;
  };
  s.turn(ivory,0,0,0,jacket,folds,.785);
  for(const [y,r] of [[-.194,.128],[-.185,.13]]){
    s.cord(y<-.19?gold:flax,loop(folds,a=>[r*sin(a),y,r*.786*cos(a)]),.0016,edge,true);
  }
  // A narrow folded sash with a small, bezel-set oval clasp.
  s.turn(iris,0,0,0,[[.105,-.122,flax],[.111,-.117,gold],[.111,-.114,light],
    [.11,-.112,iris],[.11,-.101,sky],[.108,-.099,blue],[.108,-.09,azure],
    [.108,-.085,iris],[.108,-.082,light],[.103,-.078,flax]],folds,.8);
  s.pearl(gold,0,-.099,.089,.018,.014,.006,10,5);
  s.pearl(sea,0,-.099,.093,.012,.01,.005,8,4);
  s.pearl(pearl,-.003,-.095,.097,.003,.004,.002,5,3);

  // Stand collar, higher at the nape and scooped out under the chin.
  s.turn(satin,classic?0:-.006,0,-.014,[[0,.103],[.07,.108,shadowSilk],[.069,.122,pearl],
    [.061,.146,satin],[.053,.158,shadowSilk],[.049,.184,pearl],
    [.047,.193,satin],[.037,.191,shadowSilk],[.033,.175]],folds,.9);
  const neck=(u:number,t:number,offset=0):P=>{
    const a=2*PI*u,c=cos(a),back=.5-.5*c;
    const r=.077+.009*back-.026*t+.002*sin(PI*t)+offset;
    return [r*sin(a)-(classic?0:.006*t),.103+t*(.103+.019*back-.019*Math.max(0,c)**4),
      -.009-.011*t+r*.865*c];
  };
  s.sheet(sky,folds,7,neck);
  s.sheet(satin,folds,4,(u,t)=>neck(u,.44+.56*t,.002));
  for(const t of [.433,.985])s.cord(t>.9?light:gold,
    loop(folds,a=>neck(a/(2*PI),t,.002)),.0015,edge,true);

  // Folded blue silk with a shaded return inside each bow loop.
  for(const side of [-1,1]){
    const bow=(u:number,t:number):P=>{
      const fold=2*PI*u;
      const width=.007+.012*sin(PI*.7*t);
      return [side*(.006+.041*t+.003*sin(fold)*t),
        .151+width*cos(fold)+.004*t,.066-.018*t+.01*sin(t*PI)+.009*sin(fold)];
    };
    s.sheet(azure,12,6,bow);
    s.sheet(iris,12,2,(u,t)=>bow(u,.934+.065*t));
    s.cord(light,loop(12,a=>bow(a/(2*PI),1)),.0013,4,true);
    s.cord(ice,row(6,t=>bow(.17,t)),.00135,4);
    s.sheet(blue,4,5,(u,t)=>{
      const x=.004+.014*u+.017*t;
      return [side*x,.152-.039*t+.006*u,.061+.022*t+.004*sin(PI*u)];
    });
  }
  s.pearl(iris,0,.151,.055,.014,.014,.019,10,6);
  s.pearl(sky,0,.151,.067,.012,.013,.012,10,6);
  s.pearl(light,0,.151,.077,.005,.006,.004,7,4);
  for(const side of [-1,1]){
    // A dart at the waist and two rows of pearl buttons follow the
    // curvature of the chest, even under the turned-back lapels.
    for(const inset of [.013,.067])s.cord(inset<.02?gold:flax,row(12,t=>{
      const x=side*(inset+.019*t*t-.009*sin(PI*t)),y=-.08+.145*t;
      return [x,y,front(x,y,.002)];
    }),.00145,4);
    for(let j=0;j<3;j++){
      const y=.012-.034*j,x=side*(.034-.003*j);
      s.pearl(gold,x,y,front(x,y,.004),.0054,.0058,.0039,7,4);
      s.pearl(pearl,x,y,front(x,y,.0065),.0033,.0037,.0023,5,3);
    }
    const lapel=(u:number,t:number,offset=0):P=>{
      const width=.021+.012*sin(PI*t)-.017*t*t;
      const x=.052-.039*t+.011*sin(1.26*PI*t)+width*u;
      const y=.128-.126*t-.016*u*(1-t);
      return [side*x,y,front(x,y,.005+.006*sin(PI*u)+.003*(1-u)+offset)];
    };
    s.sheet(sky,6,11,lapel);
    s.sheet(ice,3,11,(u,t)=>lapel(.46+.526*u,t,.0018));
    for(const u of [0,1])s.cord(u?gold:light,row(11,t=>lapel(u,t,.001)),.00185,edge);
    // The sleeve cap sweeps downwards and back. Two curved ribs and a
    // fan of embroidered loops replace a flat metal shoulder plate.
    const pad=(u:number,t:number,rise=0):P=>{
      const a=(t-.5)*2.94;
      const crown=cos(a);
      return [side*(.057+.101*u+.007*crown*u+.005*(.5-t)),
        .112-.06*u*u+(.022+.01*u)*crown+.01*sin(PI*u)+rise,
        -.007+(.038+.031*u)*sin(a)];
    };
    s.pearl(linen,side*.108,.066,-.005,.058,.052,.068,14,8);
    s.sheet(iris,8,10,pad);
    s.sheet(sky,6,10,(u,t)=>pad(.075+.74*u,.038+.924*t,.0026));
    s.sheet(ice,4,10,(u,t)=>pad(.075+.33*u,.071+.858*t,.004));
    for(const t of [0,1])s.cord(light,row(8,u=>pad(u,t,.002)),.0019,edge);
    for(const u of [.48,.82,1])s.cord(u===.48?light:gold,row(10,t=>pad(u,t,.004)),.0018,edge);
    for(let i=0;i<6;i++){
      s.cord(light,row(5,t=>pad(.635+.154*sin(t*PI),.065+.87*(t+i)/6,.005)),.0013,4);
      s.pearl(satin,...pad(.594,.065+.87*(i+.5)/6,.005),.0027,.003,.0038,5,3);
    }
    // Fine looped aiguillettes terminate at the rose, above the lapel.
    for(let j=0;j<2;j++){
      s.cord(j?light:gold,row(14,t=>{
        const x=.119-.104*t,y=.083+.018*t-(.026+j*.012)*sin(t*PI);
        return [side*x,y,Math.max(.063,front(x,y,.017))];
      }),.00155,edge);
    }
  }
  // Three fluted layers form the jabot. Each tier rolls over the one
  // below it and the rose fastens the top fold directly under the chin.
  for(let j=0;j<3;j++){
    const frill=(u:number,t:number):P=>{
      const spread=.013+.005*j+.009*t;
      const x=(2*u-1)*spread;
      const y=.109-.016*j-(.026+.009*sin(PI*u))*t+.002*t*cos(6*PI*u);
      const z=front(x,y,.014+.004*(2-j)+.005*sin(t*PI)+.003*t*cos(6*PI*u));
      return [x,y,z];
    };
    s.sheet(j%2?linen:pearl,12,4,frill);
    s.cord(j===2?light:shadowSilk,row(12,u=>frill(u,1)),.0012,4);
  }
  const pin=.108;
  s.pearl(satin,0,pin,.088,.019,.021,.022,10,5);
  s.pearl(gold,0,pin,.108,.017,.016,.009,10,5);
  s.pearl(rose,0,pin,.117,.011,.012,.006,8,4);
  for(const side of [-1,1])s.sheet(gold,4,5,(u,t)=>{
    const width=.006*sin(t*PI)*(2*u-1);
    return [side*(.007+.029*t+width),pin-.002-.012*t+width,.113+.006*sin(PI*t)-.007*t];
  });
  for(let layer=0;layer<2;layer++)for(let j=0;j<5;j++){
    const a=2*PI*j/5+.64*layer;
    s.sheet(layer?rose:coral,5,4,(u,t)=>{
      const b=a+(u-.5)*1.74-.39*t;
      const r=.003+(.019-.008*layer)*t*(.74+.26*sin(PI*u));
      return [r*sin(b),pin+r*cos(b),.115+.005*layer+.007*sin(t*PI)+.004*t*sin(PI*u)];
    });
  }
  s.pearl(ruby,0,pin,.125,.006,.006,.004,8,4);
  s.pearl(light,0,pin,.128,.0036,.0036,.002,6,4);
  const geometry=clothFinish(s);
  if(classic){
    const a=geometry.getAttribute('position');
    for(let i=0;i<a.count;i++)if(a.getY(i)>.096)a.setY(i,.096+(a.getY(i)-.096)*.405);
    geometry.computeVertexNormals();
  }
  return geometry;
}

// This closed yoke follows the pelvis. The jacket overlaps its upper
// half, and the trouser legs enter its lower half on either side.
function breeches(compact:boolean) {
  const s=new Surface(370),n=compact?18:28;
  s.turn(navy,0,0,0,[[0,-.122,midnight],[.039,-.119,midnight],[.068,-.111,navy],
    [.091,-.092,marine],[.111,-.061,marine],[.122,-.034,damask],
    [.12,-.006,marine],[.111,.023,navy],[.099,.053,midnight],[.083,.068,navy],
    [0,.071,navy]],n,.713);
  return clothFinish(s);
}

// Length is fitted independently of girth between consecutive joints.
function tailoring(compact:boolean){
  const n=compact?12:18;
  const sleeve=new Surface(290),forearm=new Surface(270),trousers=new Surface(350);
  const boot=new Surface(320),shoe=new Surface(590);
  sleeve.turn(ivory,0,0,0,[[0,-1.168,flax],[.019,-1.145,linen],[.031,-1.072,ivory],
    [.036,-.991,satin],[.037,-.907,linen],[.04,-.85,shadowSilk],[.042,-.81,linen],
    [.041,-.773,ivory],[.044,-.622,satin],[.048,-.406,pearl],[.049,-.35,linen],
    [.052,-.244,ivory],[.055,-.101,satin],[.054,.015,linen],[.048,.117,shadowSilk],
    [.034,.187,linen],[.016,.236,flax],[0,.254,flax]],n,.93);
  forearm.turn(ivory,0,0,0,[[0,-1.06],[.024,-1.041],[.027,-.79,sky],
    [.029,-.686,iris],[.032,-.653,gold],[.032,-.631,light],[.032,-.606,linen],
    [.036,-.473,ivory],[.037,-.354,pearl],[.036,-.269,linen],[.039,-.19,satin],
    [.038,-.133,shadowSilk],[.036,-.068,linen],[.034,.024,ivory],
    [.028,.113,linen],[.016,.171,flax],[0,.2]],n);
  const leg:[number,number,number][]=[[0,-1.143,midnight],[.03,-1.095,navy],[.04,-1.022,marine],
    [.045,-.93,marine],[.047,-.859,damask],[.05,-.805,navy],[.051,-.749,marine],
    [.056,-.65,marine],[.061,-.505,damask],[.068,-.339,marine],[.071,-.189,marine],
    [.073,-.064,marine],[.074,.024,navy],[.064,.133,navy],[.043,.216,midnight],
    [0,.24,midnight]];
  trousers.turn(navy,0,0,0,leg,n,1.018);
  for(const sign of [-1,1]){
    for(const outer of [false,true])trousers.sheet(outer?velvet:midnight,2,10,(u,t)=>{
      const a=.5*PI-.15+(u-.5)*(outer?.049:.19);
      const [r,h]=leg[2+Math.round(t*10)];
      return [sign*(r+(outer?.0019:.001))*sin(a),h,r*1.018*cos(a)];
    });
  }
  const leather=0x27304c,oxford=0x3e4969,sole=0x171e32;
  boot.turn(leather,0,0,0,[[0,-1.17],[.031,-1.087],[.034,-.98,oxford],[.032,-.888],
    [.033,-.812],[.038,-.685,oxford],[.042,-.535,oxford],[.044,-.423,leather],
    [.043,-.325],[.041,-.251],[.043,-.222,braid],[.044,-.207,gold],[.044,-.19,leather],
    [.049,-.16,leather],[.052,-.108,oxford],[.052,-.061,oxford],[.053,-.043,braid],
    [.053,-.025,light],[.052,.004,leather],[.051,.05,leather],[.05,.092,oxford],
    [.051,.117,gold],[.051,.127,light],[.047,.133,leather],[0,.137]],n);
  for(const sign of [-1,1])boot.sheet(braid,2,8,(u,t)=>{
    const a=sign*(.22+.88*t),r=.0527+.0014*sin(PI*t);
    return [r*sin(a),-.136+.123*t+.014*u,r*cos(a)];
  });
  // Independent stacked heel, instep, stitched welt and a rounded toe.
  shoe.turn(sole,0,0,-.02,[[0,-.068],[.029,-.068],[.032,-.063,leather],
    [.033,-.049,sole],[0,-.049]],n,1.016);
  shoe.turn(sole,0,0,.061,[[0,-.068],[.031,-.068],[.036,-.064,sole],
    [.037,-.056,leather],[0,-.053]],n,1.31);
  shoe.turn(leather,0,0,.027,[[0,-.059,sole],[.036,-.059,sole],[.039,-.055,bronze],
    [.039,-.052,braid],[.038,-.049,leather],[.038,-.042,leather],
    [.035,-.031,oxford],[.03,-.024,oxford],[.021,-.018,leather],[0,-.016]],n,2.04);
  shoe.pearl(oxford,0,-.023,.014,.033,.029,.059,n,7);
  shoe.turn(leather,0,0,0,[[0,-.049],[.033,-.043],[.036,-.027,oxford],
    [.036,-.018,bronze],[.036,-.013,gold],[.036,-.009,leather],[.034,.01],[0,.013]],n,1.27);
  shoe.box(braid,0,-.014,.045,.025,.014,.006);
  shoe.box(oxford,0,-.014,.049,.016,.008,.004);
  return [sleeve,forearm,trousers,boot,shoe].map(clothFinish);
}

// The cuff ends at the wrist. Its braid and four fingers turn with the
// hand so the two grips stay legible in profile against the gold band.
function glove(side:number,open=false) {
  const s=new Surface(384);
  s.turn(marine,0,0,0,[[0,-.008,silk],[.024,-.007,silk],[.028,-.004,pearl],
    [.031,.002,iris],[.032,.006,sky],[.032,.019,blue],[.033,.035,iris],
    [.035,.044,sky],[.033,.049,ice],[.028,.052,iris],[0,.049,iris]],16);
  for(const [r,y] of [[.031,.003],[.034,.032],[.035,.042]]){
    s.cord(y>.035?light:gold,loop(16,a=>circle(a,r,y)),.0017,4,true);
  }
  for(let j=0;j<6;j++){
    const a=j*PI/3;
    s.cord(braid,[circle(a-.37,.032,.024),circle(a,.033,.012),
      circle(a+.37,.032,.024)],.0013,4);
    const [x,y,z]=circle(a,.033,.019);
    s.pearl(light,x,y,z,.0023,.0036,.0023,5,3);
  }
  s.pearl(silk,0,-.023,0,.021,.03,.023,12,6);
  for(let i=0;i<4;i++){
    const z=(i-1.5)*.009;
    const y=-.049+.002*Math.abs(i-1.5);
    s.cord(pearl,[[.011*side,-.024,z],[side*.014,y+.003,z],
      [side*.007,y-.006,z],[side*(open ? 0 : -.015),y-(open ? .015 : .007),z],
      [side*(open ? -.005 : -.025),y+(open ? -.022 : .006),z]],.0052,6);
  }
  s.cord(silk,[[-side*.01,-.014,.013],[-side*.018,-.027,.015],
    [-side*.024,-.034,open ? .023 : .008]],.0072,7);
  const g=clothFinish(s);
  if(!open){
    const free=glove(side,true);
    g.morphAttributes.position=[free.getAttribute('position')];
    g.morphAttributes.normal=[free.getAttribute('normal')];
    g.computeBoundingSphere();
  }
  return g;
}

export class PinkRegalia {
  private readonly metal=new THREE.MeshPhongMaterial({vertexColors:true,side:THREE.DoubleSide,
    specular:0xa28a69,shininess:51,emissive:0x100808});
  private readonly cloth=new THREE.MeshPhongMaterial({vertexColors:true,side:THREE.DoubleSide,
    specular:0x202232,shininess:18,emissive:0x02030a});
  readonly crown: THREE.Mesh;
  readonly circlet: THREE.Mesh;
  readonly coat: THREE.Mesh;
  private readonly seat:THREE.Mesh;
  readonly hands: THREE.Mesh[];
  private readonly suit:THREE.InstancedMesh[];
  private readonly neckBind?:{position:Float32Array;normal:Float32Array};
  private readonly down=new THREE.Vector3(0,-1,0);
  private readonly anchor=new THREE.Vector3();
  private readonly span=new THREE.Vector3();
  private readonly size=new THREE.Vector3();
  private readonly orient=new THREE.Quaternion();
  private readonly joint=new THREE.Matrix4();
  constructor(parent:THREE.Group,compact:boolean,private readonly classic:boolean){
    const fit=(name:string,geo:THREE.BufferGeometry,paint:THREE.Material)=>{
      const mesh=new THREE.Mesh(geo,paint);
      mesh.name=name;
      mesh.castShadow=true;
      mesh.visible=false;
      parent.add(mesh);
      return mesh;
    };
    this.crown=fit('pink-shell-crown',coronet(compact,false),this.metal);
    this.circlet=fit('pink-prince-circlet',coronet(compact,true),this.metal);
    this.coat=fit('pink-prince-mantle',mantle(compact,classic),this.cloth);
    if(!classic){
      const bind=(name:string)=>{
        const attribute=this.coat.geometry.getAttribute(name) as THREE.BufferAttribute;
        attribute.setUsage(THREE.DynamicDrawUsage);
        return new Float32Array(attribute.array.subarray(0,3*throatCount));
      };
      this.neckBind={position:bind('position'),normal:bind('normal')};
    }
    this.seat=fit('pink-prince-yoke',breeches(compact),this.cloth);
    this.seat.matrixAutoUpdate=false;
    this.hands=[-1,1].map(s=>fit('pink-prince-glove-'+s,glove(s),this.cloth));
    this.suit=tailoring(compact).map((geometry,i)=>{
      const pair=new THREE.InstancedMesh(geometry,this.cloth,2);
      pair.visible=false;
      pair.castShadow=true;
      pair.name='pink-prince-uniform-'+i;
      pair.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      pair.boundingSphere=new THREE.Sphere(new THREE.Vector3(-.7,1.5,-20.6),3.2);
      parent.add(pair);
      return pair;
    });
  }
  private link(part:number,side:number,base:THREE.Object3D,tip:THREE.Object3D,
    inverse:THREE.Matrix4,height:number){
    this.anchor.setFromMatrixPosition(base.matrixWorld).applyMatrix4(inverse);
    this.span.setFromMatrixPosition(tip.matrixWorld).applyMatrix4(inverse).sub(this.anchor);
    this.size.set(height,this.span.length(),height);
    this.orient.setFromUnitVectors(this.down,this.span.normalize());
    this.suit[part].setMatrixAt(side,this.joint.compose(this.anchor,this.orient,this.size));
  }
  // Only the small strip above the collar moves within the coat batch.
  // Ease from the chest frame into the jaw frame so looking up never
  // reveals a cap on top of a rigid neck. No shared skin data is touched.
  private neckline(chest:THREE.Object3D,head:THREE.Object3D,original:number){
    if(!this.neckBind)return;
    const {position,normal}=this.neckBind, g=this.coat.geometry;
    const xyz=g.getAttribute('position') as THREE.BufferAttribute;
    const normals=g.getAttribute('normal') as THREE.BufferAttribute;
    const local=this.joint.copy(chest.matrixWorld).invert().multiply(head.matrixWorld);
    const pivot=this.size.setFromMatrixPosition(local).divideScalar(original);
    this.orient.setFromRotationMatrix(local);
    const p=this.anchor,turned=this.span;
    for(let i=0;i<throatCount;i++){
      p.fromArray(position,i*3);
      const weight=THREE.MathUtils.smoothstep(p.y,.163,.226);
      if(!weight)continue;
      turned.copy(p).sub(pivot).applyQuaternion(this.orient).add(pivot);
      p.lerp(turned,weight);
      xyz.setXYZ(i,p.x,p.y,p.z);
      p.fromArray(normal,i*3);
      turned.copy(p).applyQuaternion(this.orient);
      p.lerp(turned,weight).normalize();
      normals.setXYZ(i,p.x,p.y,p.z);
    }
    xyz.clearUpdateRanges();xyz.addUpdateRange(0,3*throatCount);xyz.needsUpdate=true;
    normals.clearUpdateRanges();normals.addUpdateRange(0,3*throatCount);normals.needsUpdate=true;
  }
  dress(inverse:THREE.Matrix4,height:number,original:number,chest:THREE.Object3D,head:THREE.Object3D,
    arms:{upper:THREE.Object3D;elbow:THREE.Object3D;wrist:THREE.Object3D}[],
    legs:{thigh:THREE.Object3D;knee:THREE.Object3D;ankle:THREE.Object3D}[]){
    this.neckline(chest,head,original);
    const hips=legs[0].thigh.parent!;
    this.seat.matrix.multiplyMatrices(inverse,hips.matrixWorld).scale(this.size.setScalar(original));
    this.seat.matrixWorldNeedsUpdate=true;
    this.seat.visible=true;
    for(let j=0;j<2;j++){
      const arm=arms[j],leg=legs[j];
      this.link(0,j,arm.upper,arm.elbow,inverse,height);
      this.link(1,j,arm.elbow,arm.wrist,inverse,height);
      this.link(2,j,leg.thigh,leg.knee,inverse,height);
      this.link(3,j,leg.knee,leg.ankle,inverse,height);
      this.size.set(original,original*(this.classic ? .7125 : 1),original);
      this.joint.multiplyMatrices(inverse,leg.ankle.matrixWorld).scale(this.size);
      this.suit[4].setMatrixAt(j,this.joint);
    }
    for(const pair of this.suit){
      pair.visible=true;
      pair.instanceMatrix.needsUpdate=true;
    }
  }
  dispose() {
    for(const pair of this.suit){pair.removeFromParent();pair.dispose();pair.geometry.dispose();}
    for(const mesh of [this.crown,this.circlet,this.coat,this.seat,...this.hands]){
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.metal.dispose();
    this.cloth.dispose();
  }
}
