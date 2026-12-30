import * as THREE from 'three';

export const flowers=['山茶','重瓣玫瑰','铃兰','绣球','郁金香','雏菊','鸢尾','百合','紫藤'] as const;
type P=[number,number,number];
const {cos,sin}=Math,tau=2*Math.PI;
const jade=0x268874,leaf=0x69b972,deep=0x15435a,amber=0xffb545,ivory=0xffefcb;
const swatches=new Map<number,THREE.Color>();
const radial=([x,y,z]:P,a:number,r:number,h:number):P=>[x+sin(a)*r,y+h,z+cos(a)*r];

// Store linear highlights at the lip, veins and pistils. The same coloured
// facets are used for the big individual flowers and the small mixed sprays.
export class PetalMesh {
  readonly p:number[]=[];
  readonly color:number[]=[];
  readonly index:number[]=[];
  readonly wind:number[]=[];
  vertex([x,y,z]:P,ink:number,light=1){
    let c=swatches.get(ink);
    if(!c)swatches.set(ink,c=new THREE.Color(ink));
    this.p.push(x,y,z);
    this.color.push(Math.min(255,Math.round(c.r*light*255)),Math.min(255,Math.round(c.g*light*255)),
      Math.min(255,Math.round(c.b*light*255)));
    this.wind.push(0);
    return this.p.length/3-1;
  }
  place(source:PetalMesh,x:number,y:number,z:number,a:number,size:number,tone:number){
    const n=this.p.length/3,c=cos(a)*size,s=sin(a)*size;
    for(let i=0;i<source.p.length;i+=3){
      const u=source.p[i],h=source.p[i+1],v=source.p[i+2];
      this.p.push(x+u*c+v*s,y+h*size,z+v*c-u*s);
      for(let j=0;j<3;j++)this.color.push(Math.min(255,Math.round(tone*source.color[i+j])));
      this.wind.push(Math.round(210*Math.min(1,h*h*size)));
    }
    for(const i of source.index)this.index.push(i+n);
  }
  geometry(bounds:THREE.Box3){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Uint8BufferAttribute(this.color,3,true));
    g.setAttribute('breeze',new THREE.Uint8BufferAttribute(this.wind,1,true));
    const Index=this.p.length/3<65535?Uint16Array:Uint32Array;
    g.setIndex(new THREE.BufferAttribute(new Index(this.index),1));
    g.boundingBox=bounds;
    g.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
    return g;
  }
}

// Buds and stems in local metres. A folded blade has a light-facing
// midrib and a darker reverse half. Flared petals curl at their two edges.
export function flower(k:number){
  const m=new PetalMesh(),f=m.index;
  const head:P=[.041,.57+.039*sin(k*1.36),.028];
  function stalk(p:P,q:P,w=.012){
    const i=m.vertex([p[0]-w,p[1],p[2]],deep);
    m.vertex([p[0]+w,p[1],p[2]],jade);
    m.vertex([q[0]+w*.7,q[1],q[2]],leaf);
    m.vertex([q[0]-w*.7,q[1],q[2]],jade);
    f.push(i,i+1,i+2,i,i+2,i+3);
    const j=m.vertex([p[0],p[1],p[2]-w],jade);
    m.vertex([p[0],p[1],p[2]+w],leaf);
    f.push(j,j+1,i+2);
  }
  function blade(p:P,a:number,r:number,h:number,w:number,arch:number,dark:number,tip:number,flare=0){
    const i=m.vertex(p,dark,.56);
    const middle=radial(p,a,.64*r,h*.56+arch);
    m.vertex(radial(middle,a-1.57,w,-w*.39),dark,.94);
    m.vertex(middle,tip,.82);
    m.vertex(radial(middle,a+1.57,w,-w*.24),dark,1.23);
    const end=radial(p,a,r,h);
    f.push(i,i+1,i+2,i,i+2,i+3);
    if(flare){
      m.vertex(radial(end,a-1.57,w*flare,.012),tip,.92);
      m.vertex(radial(end,a+1.57,w*flare,.024),tip);
      f.push(i+1,i+4,i+2,i+2,i+4,i+5,i+2,i+5,i+3);
    }else{
      m.vertex(end,tip);
      f.push(i+1,i+4,i+2,i+2,i+4,i+3);
    }
  }
  function heart(p:P,r:number,ink=amber){
    const j=m.vertex(radial(p,0,0,r*.77),ivory);
    for(let i=0;i<6;i++){
      m.vertex(radial(p,i*tau/6,r,0),ink,i%2?.81:1.1);
      f.push(j,j+1+i,j+1+(i+1)%6);
    }
  }
  function bell(p:P,r:number,ink:number,rim:number){
    const j=m.vertex(p,ink,.7);
    for(let i=0;i<6;i++){
      m.vertex(radial(p,i*tau/6,r,-1.45*r),rim,i%2?.92:1);
      m.vertex(radial(p,(i+.5)*tau/6,r*1.18,-r*2.19),rim);
      const a=j+1+2*i,b=j+1+2*((i+1)%6);
      f.push(j,a,b,a,a+1,b);
    }
  }
  const tall=k===2||k===4||k===6;
  stalk([0,0,0],head,.014);
  for(let i=0;i<5;i++){
    const t=.047+i*.033;
    blade([head[0]*t/head[1],t,head[2]*t/head[1]],k*.83+i*2.4,
      (tall?.16:.26)+.056*cos(i*1.7),tall?.26+.031*i:.055+.033*i,
      tall?.048:.075,.096,i%2?deep:jade,i%2?jade:leaf);
  }
  switch(k){
    case 0: // Snow camellia, ivory cup and a ring of golden anthers.
      for(let i=0;i<11;i++){
        const outer=i<6;
        blade(head,i*2.183,outer?.186:.105,outer?.063:.098,outer?.104:.069,
          outer?.006:-.018,outer?0xe989a2:0xffccbd,outer?0xffdedf:ivory,.65);
      }
      heart(radial(head,0,0,.091),.057);
      break;
    case 1: // Rose, progressively tighter and taller towards the spiral.
      for(let i=0;i<15;i++){
        const t=i/15;
        blade(head,i*2.4,.205-.163*t,.062+.122*t,.114-.084*t,
          -.022,t<.64?0xad123f:0x7d123c,t<.38?0xff7590:0xf53563,.85);
      }
      break;
    case 2: { // Lily of the valley. The flower throats face downwards.
      const elbow:P=[-.082,.793,.01],end:P=[.18,.612,.062];
      stalk(head,elbow);stalk(elbow,end,.009);
      for(let i=0;i<5;i++){
        const t=.15+.21*i;
        const at:P=[elbow[0]+t*.262,elbow[1]-t*.181,elbow[2]+t*.052];
        const bud=radial(at,i%2?2.82:-.27,.065,-.046);
        stalk(at,bud,.005);bell(bud,.038+i*.002,0x74bfac,0xfffde5);
      }
      break;
    }
    case 3: // Seven four-lobed florets on a rounded head.
      for(let i=0;i<7;i++){
        const p=radial(head,i*tau/6,i===6?0:.125,i===6?.121:.039+.04*(i%2));
        stalk(head,p,.014);
        for(let j=0;j<4;j++){
          const a=i+j*tau/4,mid=radial(p,a,.05,.034);
          const u=m.vertex(p,0x48449e);
          m.vertex(radial(mid,a-1.57,.047,-.021),0x577adf);
          m.vertex(radial(p,a,.093,.056),i%2?0xad9fff:0x89d8ff);
          m.vertex(radial(mid,a+1.57,.048,-.018),0x7484e8);
          f.push(u,u+1,u+2,u,u+2,u+3);
        }
      }
      break;
    case 4: // A two-colour tulip bowl, three raised points inside.
      for(let i=0;i<6;i++)blade(head,i*tau/6,i%2?.096:.074,i%2?.19:.224,.091,
        -.044,0xe64126,i%2?0xff9836:0xffcb55,i%2?.81:0);
      break;
    case 5:
      for(let i=0;i<13;i++)blade(head,i*tau/13,.185+.017*sin(i),.034+.018*cos(i),
        .034,.025,0xffb184,ivory,.43);
      heart(radial(head,0,0,.045),.072,0xee9123);
      break;
    case 6:
      for(let i=0;i<3;i++){
        const a=i*tau/3;
        blade(head,a,.197,-.07,.089,.13,0x6d35bc,0x936fed,.54);
        blade(head,a,.12,.049,.028,.058,0xe99434,ivory);
        blade(head,a+1.05,.092,.226,.074,-.024,0x5354bd,0xa5b5ff,.43);
      }
      break;
    case 7:
      for(let i=0;i<6;i++){
        const a=i*tau/6;
        blade(head,a,.227,i%2?.136:.062,.071,.055,0xe88b3a,0xffefa2);
        const tip=radial(head,a,.059,.165+.023*cos(i));
        stalk(head,tip,.004);
        heart(tip,.017,0xb44725);
      }
      break;
    case 8:
      for(let i=0;i<3;i++){
        const p=radial(head,2.095*i+.91,.161,.23-.039*i);
        stalk(head,p);
        const end=radial(p,0,0,-.31);
        stalk(p,end,.006);
        for(let j=0;j<5;j++)bell(radial(p,j*2.394,.024,-j*.06),.054-.006*j,
          0x673596,j<3?0xc676ed:0xefbcff);
      }
      break;
  }
  return m;
}

// Orthographically bake three differently turned plants into each tile.
// An opaque z-buffer keeps the nearer leaves in front of the petals. No
// canvas, scene capture, image request or runtime render target is needed.
const tile=128,width=tile*3;
function* bake(pixels:Uint8Array,sprig:PetalMesh,kind:number){
  const m=new PetalMesh();
  m.place(sprig,-.184,0,-.31,1.43*kind,.86,.78);
  m.place(sprig,.172,0,-.32,.61*kind,.9,.86);
  m.place(sprig,-.298,0,.11,kind*2.13,.84,.84);
  m.place(sprig,.292,0,.09,.65+kind,.83,.79);
  m.place(sprig,-.09,.08,.3,kind*.61,.57,.93);
  m.place(sprig,.106,.08,.25,kind*.33,.58,.89);
  m.place(sprig,.007,0,.042,kind*1.73,1,1);
  const depth=new Float32Array(tile*tile).fill(-10),{p,index}=m;
  const start=tile*(kind%3+Math.floor(kind/3)*width);
  for(let i=0;i<p.length;i+=3){
    p[i]=64+p[i]*109;
    p[i+1]=13+(p[i+1]-.56*p[i+2])*110;
  }
  const stride=3*(kind===0?48:192);
  for(let j=0;j<index.length;j+=stride){
    raster(pixels,m,depth,start,j,Math.min(index.length,j+stride));
    yield;
  }
  extend(pixels,start);
}
function raster(pixels:Uint8Array,m:PetalMesh,depth:Float32Array,start:number,first:number,last:number){
  const {p,index,color}=m;
  for(let j=first;j<last;j+=3){
    const a=index[j]*3,b=index[j+1]*3,c=index[j+2]*3;
    const x0=p[a],y0=p[a+1],x1=p[b],y1=p[b+1],x2=p[c],y2=p[c+1];
    const u=x1-x0,v=y1-y0,r=x2-x0,s=y2-y0,det=u*s-v*r;
    if(Math.abs(det)<.001)continue;
    const top=Math.max(2,Math.floor(Math.min(y0,y1,y2))),bottom=Math.min(tile-3,Math.ceil(Math.max(y0,y1,y2)));
    const left=Math.max(2,Math.floor(Math.min(x0,x1,x2))),right=Math.min(tile-3,Math.ceil(Math.max(x0,x1,x2)));
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const l=((x-x0)*s-(y-y0)*r)/det,h=((y-y0)*u-(x-x0)*v)/det,k=1-l-h;
      if(l<0||h<0||k<0)continue;
      const d=k*p[a+2]+l*p[b+2]+h*p[c+2],i=y*tile+x;
      if(depth[i]>=d)continue;
      depth[i]=d;
      const dst=(start+y*width+x)*4;
      for(let n=0;n<3;n++)pixels[dst+n]=Math.round(k*color[a+n]+l*color[b+n]+h*color[c+n]);
      pixels[dst+3]=255;
    }
  }
}
// Extend just the pigment into transparent texels to avoid dark fringes.
function extend(pixels:Uint8Array,start:number){
  for(let y=1;y<tile-1;y++)for(let x=1;x<tile-1;x++){
    const dst=4*(start+y*width+x);
    if(!pixels[dst+3])continue;
    for(let i=0;i<4;i++){
      const j=dst+(i%2?4:-4)*(i<2?1:width);
      if(!pixels[j+3]){pixels[j]=pixels[dst];pixels[j+1]=pixels[dst+1];pixels[j+2]=pixels[dst+2];}
    }
  }
}

export function* bedAtlas(stems:PetalMesh[]){
  const data=new Uint8Array(width*width*4);
  for(let i=0;i<stems.length;i++){
    yield* bake(data,stems[i],i);
    yield;
  }
  const texture=new THREE.DataTexture(data,width,width);
  texture.name='九色花信 · 花簇';
  texture.generateMipmaps=true;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.needsUpdate=true;
  return texture;
}
