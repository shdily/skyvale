import * as THREE from 'three';
import { bedAtlas, flower, flowers, PetalMesh } from './pinkPetals';
import { shops } from './pinkRules';

type Path=(t:number,across:number)=>[number,number];
const {sin,cos,PI}=Math, tau=2*PI;
const scarlet=[1,0,4,1,5], lilac=[8,3,6,2,3], dusk=[1,8,3,7,0,1], dawn=[4,0,5,7,1];
const confetti=[0xf685a4,0xc72c62,0xffbd7c,0xf89bba,0xc095ee,0xffdeaf,0xe65580];
const floret=[0xd78488,0x801539,0x8fc3ac,0x4267ac,0xb65323,0xedd48b,0x6f44a0,0xe8b372,0x904aa1];
const gold=0xffbc61, garnet=0xa42451, teal=0x1da3ae;
const sides=[-1,1];

// Each stroke owns a low, shaded planting surface. Wider strokes change
// cultivar *across* the path, with smaller drifts which wander along it.
class Garden {
  readonly bed=new PetalMesh();
  readonly floor=new PetalMesh();
  readonly sprays:number[]=[];
  private seed=6942;
  private serial=0;
  private patch=0;
  constructor(private readonly stems:PetalMesh[],private readonly compact:boolean,private readonly y:number){}
  private random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }
  private plant(k:number,x:number,y:number,z:number,size:number){
    const a=this.random()*tau,r=(.89+.23*this.random())*size;
    const light=.82+.18*this.random();
    this.sprays.push(x,y,z,r,cos(a),sin(a),k,light);
    if((this.serial++%(this.compact?43:18))===0){
      this.bed.place(this.stems[k],x,y+.031,z,a+.67,r*1.36,1.02);
    }
  }
  private stroke(n:number,rows:number,path:Path,ink:number[],size=.74,y=this.y){
    const m=this.bed, phase=this.patch++*2.431;
    const from=m.p.length/3;
    for(let i=0;i<=n;i++){
      const t=i/n;
      for(let j=0;j<=rows;j++){
        const v=2*j/rows-1,[x,z]=path(t,v);
        const stripe=1.32+v*1.56+.48*sin(phase+t*9.3)+.61*cos(t*5.8-phase);
        const k=ink[(Math.floor(stripe+ink.length+this.patch))%ink.length];
        const light=.41+this.random()*.24;
        const height=.016+size*(1-v*v)*(.148+.092*this.random());
        const u=m.vertex([x,y+height,z],Math.abs(v)===1?0x154150:j%2?0x24665b:floret[k],light);
        if(i&&j){
          const p=from+(i-1)*(rows+1)+j-1;
          m.index.push(p,p+1,u,p,u,u-1);
        }
        if(i===n||j===rows)continue;
        const q=(i+.26+.48*this.random())/n;
        const w=v+(.64+.72*this.random())/rows;
        const [px,pz]=path(q,w);
        const type=this.random()<.12?ink[(i+j)%ink.length]:k;
        this.plant(type,px,y+.012,pz,size*(1-.17*w*w));
      }
    }
  }
  private ring(x:number,z:number,r:number,half:number,rows:number,ink:number[],
    size=.74,begin=0,end=tau,y=this.y){
    const spacing=rows===1?.75:.61;
    this.stroke(Math.ceil(r*(end-begin)/(spacing*size)),rows,(t,v)=>{
      const a=begin+(end-begin)*t,d=r+v*half;
      return [x+d*sin(a),z+d*cos(a)];
    },ink,size,y);
  }
  private petal(x:number,z:number,a:number,r:number,ink:number){
    const m=this.floor,dx=cos(a)*r,dz=sin(a)*r;
    const y=this.y+.014+this.random()*.007;
    const i=m.vertex([x-dx,y,z-dz],ink,.42);
    m.vertex([x-.57*dz,y+.004,z+.57*dx],ink,.88);
    m.vertex([x+.78*dx-.29*dz,y+.009,z+.78*dz+.29*dx],ink);
    m.vertex([x+.94*dx+.26*dz,y+.005,z+.94*dz-.26*dx],ink,.84);
    m.vertex([x+.52*dz,y,z-.52*dx],ink,.7);
    m.index.push(i,i+1,i+2,i,i+2,i+3,i,i+3,i+4);
  }
  private trail(n:number,path:Path,size=1){
    for(let i=0;i<n;i++){
      const [x,z]=path((i+this.random())/n,this.random()*2-1);
      this.petal(x,z,this.random()*tau,(.056+this.random()*.077)*size,
        confetti[Math.floor(this.random()*confetti.length)]);
    }
  }
  private inlay(x:number,z:number,r:number,turn:number){
    for(let j=0;j<8;j++){
      const a=turn+j*PI*.25;
      this.petal(x+r*.61*cos(a),z+r*.61*sin(a),a,r*.55,j%2?0xee83ae:0xffca8f);
    }
    this.petal(x,z,turn,r*.31,gold);
  }

  // Trace the actual 5.2 x 21 m swan carriage exclusions. Dual gold piping,
  // cyan and ruby enamel continue across the ends where the flowers part.
  private raceway(s:number){
    const m=this.floor;
    const line=(x:number,z:number,u:number,v:number)=>{
      const length=Math.hypot(u-x,v-z),dx=(v-z)/length,dz=(x-u)/length;
      const colors=[gold,garnet,teal,garnet,gold],edge=[-.209,-.16,-.044,.044,.16,.209];
      for(let i=0;i<5;i++){
        const y=.019+.003*Math.abs(dx);
        const a=edge[i],b=edge[i+1],color=colors[i];
        const j=m.vertex([x+dx*a,y,z+dz*a],color,.79);
        m.vertex([x+dx*b,y,z+dz*b],color,.95);
        m.vertex([u+dx*b,y,v+dz*b],color,.84);
        m.vertex([u+dx*a,y,v+dz*a],color);
        m.index.push(j,j+1,j+2,j,j+2,j+3);
      }
    };
    for(const x of [8.4,13.6]){
      line(x*s,62,x*s,83);
      for(let j=0;j<=10;j++){
        const z=62+j*2.1;
        const i=m.vertex([x*s,.032,z-.34],0xf28d36);
        m.vertex([x*s+.177,.032,z],gold);
        m.vertex([x*s,.032,z+.34],0xffdc94);
        m.vertex([x*s-.177,.032,z],gold);
        m.index.push(i,i+1,i+2,i,i+2,i+3);
      }
      const side=x===8.4?-1:1;
      this.stroke(67,2,(t,v)=>[(x+side*(.53+.18*v))*s,62+t*21],
        side>0?lilac:scarlet,.49);
    }
    for(const z of [62,83]){
      line(s*8.4,z,s*13.6,z);
      const side=z===62?-1:1;
      this.stroke(15,2,(t,v)=>[s*(8.4+5.2*t),z+side*(.65+.27*v)],dawn,.58);
    }
  }

  *court(){
    for(const s of sides){
      this.raceway(s);
      this.trail(157,(t,v)=>[s*(4.46+v*.67+.61*cos(17*t)),60+36*t]);
      yield;
      // Two great curling borders follow the length of the approach. A
      // broad gap in the middle frames the moving reception and their flags.
      this.stroke(75,8,(t,v)=>{
        const swell=.45+.55*sin(PI*t);
        return [s*(26.33+1.7*sin(9*t+s)+2.12*swell*v),60+t*36+.94*v*cos(9*t+s)];
      },s>0?dusk:dawn,.87);
      yield;
      this.stroke(62,6,(t,v)=>{
        const a=.32+t*PI*1.62;
        return [s*(44.7+(6.93+v*1.49)*sin(a)),74+(10.72+v*1.41)*cos(a)];
      },s>0?scarlet:lilac,.88);
      yield;
      for(const side of sides){
        // Shallow scallops on either face of the gate. No paving inside
        // the central arch or at the two transverse market crossings.
        this.stroke(91,5,(t,v)=>{
          const scallop=.5+.5*sin(26.1*t+side);
          return [s*(10.88+t*46.79),52+side*(6.37+.55*scallop+v*(.91+.56*scallop))];
        },side>0?scarlet:lilac,.84);
        yield;
      }
      for(const z of [-12,0,24,36,64,78,92]){
        // Inside the cherry planters the real soil is 61 cm above ground.
        this.ring(s*33.5,z,1.74,.8,this.compact?3:4,z>45?dusk:dawn,.74,0,tau,.614);
        yield;
      }
      for(const [idx,spot] of shops.entries()){
        if((s<0)!==(spot.sx<0))continue;
        const cy=cos(spot.yaw),sy=sin(spot.yaw);
        const world=(lx:number,lz:number):[number,number]=>[spot.sx+lx*cy+lz*sy,spot.sz-lx*sy+lz*cy];
        for(const corner of sides){
          this.stroke(9,2,(t,v)=>world(corner*(1.56+2.13*t),3.27-.28*v-.38*t*t),
            corner*s>0?dawn:dusk,.56);
          this.stroke(10,2,(t,v)=>world(corner*(4.39+.26*v),2.65-4.77*t),
            idx%3===0?scarlet:lilac,.68);
        }
        yield;
      }
      // The sight line to the prince and the embroidered garnet carpet
      // (|x| <= 4.351, -24.851 <= z <= -16.149) remain completely open.
      this.stroke(23,2,(t,v)=>[s*(4.97+.19*v),-24.35+7.83*t],scarlet,.56);
      this.stroke(11,3,(t,v)=>[s*(1.41+3.77*t),-15.32+.23*sin(PI*t)+.38*v],dawn,.54);
      this.trail(97,(t,v)=>[s*(1.41+t+.31*sin(t*7)+v*.52),-15.48+t*10.87]);
      for(const [x,z] of [[8.7,-17],[10.2,-5],[11.2,37],[13.65,12]]){
        this.ring(s*x,z,.66,.32,2,dawn,.59);
      }
      yield;
      this.trail(121,(t,v)=>[s*(1.78+.5*v+.84*sin(8*t)),6.7+t*34.1]);
      for(const d of sides){
        const a=Math.atan2(s,d);
        this.ring(0,0,4.27,.31,2,d>0?scarlet:lilac,.65,a-.49,a+.49);
      }
      yield;
    }
    // Blue irises and hydrangeas follow the actual superellipse of the
    // canal. Leave a wide opening on the eastern landing at (-36,14).
    this.stroke(182,3,(t,v)=>{
      const a=.45+t*(tau-.62),c=cos(a),s=sin(a),q=(c**4+s**4)**-.25;
      return [-47+c*q*(9.81+.57*v),12+s*q*(14.81+.57*v)];
    },[6,3,6,8,3],.79);
    yield;
    for(const d of sides){
      this.stroke(38,6,(t,v)=>[-47+8.6*cos(t*PI),12+d*(18.46+sin(PI*t*3)+v*1.37)],lilac,.8);
      yield;
    }
    // The eastern garden alternates a flower clock around the carousel,
    // paired scrolls by the swing and low garlands at the post office.
    this.ring(48,-7,6.13,.74,4,dawn,.83,-.93,4.1);
    for(const d of sides){
      this.stroke(23,4,(t,v)=>[49+5.62*cos(PI*t),29+d*(4.57+1.86*sin(PI*t)+.72*v)],dusk,.7);
      this.stroke(19,3,(t,v)=>[44.6+t*8.51,14+d*(6.43+.51*v)],scarlet,.62);
      // The floaters revealed above the post office have twin heart
      // silhouettes. Repeat the motif in the beds below their flight.
      this.stroke(34,3,(t,v)=>{
        const a=t*tau,k=1+.21*v;
        return [56.49+k*1.89*sin(a)**3,14+d*5.57-k*(1.57*cos(a)-.61*cos(2*a)-.24*cos(3*a)-.13*cos(4*a))];
      },[1,0,1,8,1],.65);
      yield;
    }
    this.trail(129,(t,v)=>[41.9+sin(t*6.29)+v*.94,2+25.4*t]);
  }
  *hall(){
    for(const s of sides){
      for(const z of [16,8,0,-8,-16]){
        this.ring(11*s,z,2.09,.31,3,z%16===0?scarlet:lilac,.51);
        this.ring(11*s,z,2.5,.17,1,dawn,.38,s>0?.37:PI+.37,s>0?PI-.37:tau-.37);
        yield;
      }
      for(const d of sides){
        this.trail(162,(t,v)=>[s*(2.21+.48*sin(t*6.5)+v*.45),d*(9.24+t*11.78)]);
        for(let i=0;i<6;i++)this.inlay(s*(2.2+.5*sin(i)),d*(9.64+2*i),.32,i*.39);
      }
      yield;
    }
    for(let i=0;i<12;i++){
      const a=i*tau/12;
      this.trail(38,(t,v)=>{
        const b=a+t*tau/12,r=8.23+.27*sin(t*PI)+.159*v;
        return [sin(b)*r,cos(b)*r];
      },.93);
      this.inlay(sin(a)*8.24,cos(a)*8.24,.318,a);
    }
    yield;
  }
}

function paint(clock:{value:number},map?:THREE.DataTexture){
  const material=new THREE.MeshBasicMaterial({map:map??null,vertexColors:!map,side:THREE.DoubleSide,
    alphaTest:map ? .23:0});
  material.customProgramCacheKey=()=>map?'pink-bouquets':'pink-cut-flowers';
  material.onBeforeCompile=shader=>{
    shader.uniforms.petaltime=clock;
    shader.vertexShader='uniform float petaltime;\n'+(map?
      'attribute vec4 rootSize, spinTile; varying float sprayTint;\n':'attribute float breeze;\n')+shader.vertexShader
      .replace('#include <uv_vertex>',map?`#include <uv_vertex>
        vMapUv=(vMapUv*.975+vec2(.0125)+vec2(mod(spinTile.z,3.),floor(spinTile.z/3.)))/3.;`:'#include <uv_vertex>')
      .replace('#include <begin_vertex>',(map?`vec3 transformed=position*rootSize.w;
        transformed.xz=mat2(spinTile.x,spinTile.y,-spinTile.y,spinTile.x)*transformed.xz;
        transformed+=rootSize.xyz;
        sprayTint=spinTile.w;
        float gust=uv.y*uv.y*rootSize.w;`:`#include <begin_vertex>
        float gust=breeze;`)+`
        transformed.xz+=vec2(.041,.016)*gust*sin(petaltime+dot(transformed.xz,vec2(.44,.61)));`);
    if(map){
      shader.fragmentShader='varying float sprayTint;\n'+shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb*=sprayTint;');
    }
  };
  return material;
}

// Inclined sprays meet at one root. Two crossed sprays share the higher
// viewing angles on mobile, a third faces upwards on a larger display.
function clusters(garden:Garden,compact:boolean,bounds:THREE.Box3){
  const p:number[]=[],uv:number[]=[],index:number[]=[];
  for(let i=0;i<(compact?2:3);i++){
    const a=i*(compact?1.68:2.19),c=cos(a),s=sin(a);
    const r=compact?.62:i===2?.74:.39,h=compact?.84:i===2?.55:.91;
    const first=p.length/3;
    for(let j=0;j<4;j++){
      const t=j>>1,w=j%2?.56:-.56,d=r*(t-.32);
      p.push(c*w+s*d,t*h-.052,s*w-c*d);
      uv.push(j%2,t);
    }
    index.push(first,first+1,first+2,first+1,first+2,first+3);
  }
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(index);
  const data=new THREE.InstancedInterleavedBuffer(new Float32Array(garden.sprays),8);
  g.setAttribute('rootSize',new THREE.InterleavedBufferAttribute(data,4,0));
  g.setAttribute('spinTile',new THREE.InterleavedBufferAttribute(data,4,4));
  g.instanceCount=data.count;
  g.boundingBox=bounds;
  g.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
  return g;
}

export class PinkBeds {
  readonly court=new THREE.Group();
  readonly hall=new THREE.Group();
  private readonly time={value:0};
  private readonly cut=paint(this.time);
  private readonly inlay=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  private spray?:THREE.MeshBasicMaterial;
  private dead=false;

  static *assemble(compact:boolean):Generator<void,PinkBeds>{
    const beds=new PinkBeds();
    let ready=false;
    try{
      const stems=flowers.map((_,i)=>flower(i));
      yield;
      const atlas=yield* bedAtlas(stems);
      beds.spray=paint(beds.time,atlas);
      for(const inside of [false,true]){
        const group=inside?beds.hall:beds.court;
        group.name=inside?'花影圆舞 · 织锦长廊':'九色花信 · 双翼花园';
        const garden=new Garden(stems,compact,inside?.01:0);
        yield* (inside?garden.hall():garden.court());
        const add=(name:string,g:THREE.BufferGeometry,m:THREE.Material)=>{
          const part=new THREE.Mesh(g,m);
          part.raycast=()=>{};
          part.name=name;
          group.add(part);
        };
        // Include the stems raised on the cherry planters and full wind
        // deflection. No repeated full vertex walk on the loading frame.
        const bounds=inside?new THREE.Box3(new THREE.Vector3(-15,-.1,-22),new THREE.Vector3(15,1,22)):
          new THREE.Box3(new THREE.Vector3(-60,-.1,-27),new THREE.Vector3(60,2,98));
        add('绯金彩边 · 花瓣路',garden.floor.geometry(bounds.clone()),beds.inlay);
        yield;
        add('花床 · 茎叶与重瓣',garden.bed.geometry(bounds.clone()),beds.cut);
        yield;
        add('连片花簇',clusters(garden,compact,bounds),beds.spray);
        yield;
      }
      beds.hall.visible=false;
      ready=true;
      return beds;
    }finally{if(!ready)beds.dispose();}
  }
  update(dt:number,reduced:boolean,insideHall:boolean){
    if(this.dead)return;
    this.court.visible=!insideHall;
    this.hall.visible=insideHall;
    if(!reduced&&dt>0)this.time.value+=Math.min(dt,.1)*1.26;
  }
  dispose(){
    if(this.dead)return;
    this.dead=true;
    for(const group of [this.court,this.hall]){
      group.removeFromParent();
      for(const part of group.children)if(part instanceof THREE.Mesh)part.geometry.dispose();
      group.clear();
    }
    this.cut.dispose();
    this.inlay.dispose();
    this.spray?.map?.dispose();
    this.spray?.dispose();
  }
}
