import * as THREE from 'three';
import { circle, tau, type ScenicBatch, type ScenicPlan } from '../farScenery';
import { WOOD } from '../marketCraft';
import { Branches } from './branches';
import { painterlyAir } from './air';
import { WIND_FIELD } from './meadowPlacement';
import { shadowed } from './paint';

// Each stamp is a flowering twig, not a view of a tree. The four studies
// share a transparent gutter so mip levels can mix without a hard edge.
const tile=128, width=2*tile;
let brushPixels:Uint8Array|undefined;
function paintTwigs() {
  const data=new Uint8Array(width*width*4);
  let seed=29179;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let layer=0;layer<4;layer++) {
    const offset=(layer%2+Math.floor(layer/2)*width)*tile;
    // The desaturated pink outside the ink protects translucent edge mips.
    for(let y=0;y<tile;y++)for(let x=0;x<tile;x++) {
      const k=4*(offset+x+y*width);
      data[k]=205;data[k+1]=106;data[k+2]=132;
    }
    // One tapered stroke. The end of a petal has a shallow split. Leaves
    // taper at both ends and have a cooler, folded underside.
    const stroke=(x:number,y:number,w:number,h:number,a:number,base:number,tip:number,leaf=false)=>{
      const c=Math.cos(a),s=Math.sin(a),rx=Math.hypot(h*c,w*s)+1,ry=Math.hypot(h*s,w*c)+1;
      const loX=Math.max(3,Math.floor(x-rx)),hiX=Math.min(tile-4,Math.ceil(x+rx));
      const loY=Math.max(3,Math.floor(y-ry)),hiY=Math.min(tile-4,Math.ceil(y+ry));
      const red=base>>16,green=(base>>8)&255,blue=base&255;
      const dr=(tip>>16)-red,dg=((tip>>8)&255)-green,db=(tip&255)-blue;
      for(let j=loY;j<=hiY;j++)for(let i=loX;i<=hiX;i++) {
        const dx=i-x,dy=j-y;
        const u=(dx*c+dy*s)/h;
        if(u<=-1||u>=1)continue;
        const v=(dy*c-dx*s)/w;
        if(v<=-1||v>=1)continue;
        const edge=leaf ? u*u+Math.abs(v) : u*u+v*v*(1.14-.43*u)+Math.max(0,u-.63)*Math.max(0,1.6-5*Math.abs(v));
        if(edge>1)continue;
        const t=leaf ? (v<0 ? .32:.66)+u*.27 : .53+.39*u+.08*v;
        const k=4*(offset+i+j*width);
        data[k]=red+dr*t;data[k+1]=green+dg*t;data[k+2]=blue+db*t;data[k+3]=255;
      }
    };
    // Broken, skewed fans of leaves with five separate side stems.
    const centres:[number,number][]=[[63,32]];
    for(let j=0;j<5;j++) {
      const angle=.58+j*.48+.17*(random()-.5),c=Math.cos(angle),s=Math.sin(angle);
      const r=36+random()*11;
      const x=64+c*r,y=39+s*(r+19);
      stroke((x+64)/2,(y+15)/2,2.6,Math.hypot(x-64,y-15)*.54,Math.atan2(y-15,x-64),0x573245,0xac5265,true);
      for(let k=0;k<6;k++) {
        const t=.28+.135*k;
        const b=angle+(k%2?1:-1)*(.55+random()*.38);
        stroke(64+(x-64)*t+8*Math.cos(b),15+(y-15)*t+8*Math.sin(b),7+4*random(),12+5*random(),b,
          k%3?0x512b52:0x364653,k%3?0xd7668a:0xbab56d,true);
      }
      centres.push([x,y],[.55*x+29,.60*y+14]);
    }
    const reds=[0x772555,0xb33769,0xd94565,0xf78290];
    const lights=[0xbe5b91,0xff9ba5,0xffcabe,0xffffee];
    const flower=(x:number,y:number,r:number,k:number)=>{
      const yaw=random()*tau;
      for(let p=0;p<5;p++) {
        const a=yaw+p*tau/5,reach=r*(.5+.10*random());
        stroke(x+reach*Math.cos(a),y+reach*Math.sin(a),r*(.34+.08*random()),r*.59,a,reds[k],lights[k]);
      }
      stroke(x,y,1.6,1.9,yaw,0x87204b,0xf7a36e);
      stroke(x-.7,y+.8,1,1,yaw,0xff9860,0xffef9f);
    };
    for(const [x,y] of centres) {
      for(let j=0;j<3;j++) {
        const a=j*tau/3+layer+random()*.9;
        flower(x+Math.cos(a)*10,y+Math.sin(a)*10,6.7+random()*5,j===1?1:0);
      }
    }
    // Dark cups below the twig, warm white and peach ridges in the light.
    for(const [x,y] of centres) {
      const hue=Math.min(3,(y>59?2:1)+(layer>=2||random()>.74?1:0));
      flower(x-4+8*random(),y,10+random()*5,hue);
      flower(x-9+18*random(),y-7+random()*11,5+random()*4,random()>.4?2:3);
    }
  }
  return data;
}

function blossomMap() {
  const texture=new THREE.DataTexture(brushPixels??=paintTwigs(),width,width);
  texture.name='silk-cherry-twigs';
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.generateMipmaps=true;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Use the same cutout and the same displaced vertices for the colour and
// depth passes. A twig is attached at its heel and flexes towards its rim.
const breeze=WIND_FIELD+'attribute vec4 rose;';
const sway=/* glsl */ `
  #include <begin_vertex>
  vec3 roseP=(modelMatrix*vec4(position,1.)).xyz;
  float wave=windPhase(windField(roseP.xz));
  float swing=.017+.012*sin(6.6*wave+.87*roseP.y)+.005*sin(14.7*wave+.52*roseP.x);
  vec2 push=uWind.xy*(swing*rose.w*uWind.z*uHighland);
  transformed+=(mat3(viewMatrix)*vec3(push.x,0.,push.y))*normalMatrix;`;
const varying=/* glsl */ `
  varying vec3 vRoseWorld,vRoseNormal,vRoseTint;`;
function blossomMaterials() {
  const texture=blossomMap(),air=painterlyAir(),cutoff=.345;
  const color=shadowed(air,{
    key:'silk-cherry-racemes',side:THREE.DoubleSide,
    vertexPars:breeze+varying,
    vertex:sway+/* glsl */ `
      vRoseTint=rose.rgb;
      vRoseWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      vRoseNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars:varying,
    fragment: /* glsl */ `
      vec3 p=vRoseWorld,n=normalize(vRoseNormal);
      float lift=smoothstep(-.72,.89,n.y);
      float reach=sunReach();
      float sun=reach*smoothstep(-.48,.87,dot(n,uSun));
      vec3 dye=diffuseColor.rgb*vRoseTint;
      dye*=mix(vec3(.73,.61,.94),vec3(1.17,1.10,1.07),lift);
      dye=mix(dye,vec3(.85,.94,1.),.72*uFrost*smoothstep(.35,.98,lift));
      float rim=max(0.,dot(normalize(p-cameraPosition),uSun));
      vec3 bounce=cloudSun()*vec3(.30,.145,.086)*(rim*rim*rim*reach);
      vec3 col=lit(dye,sun,.47+.48*lift);
      col+=dye*(bounce+lampsOnFace(p,n)+stormLight(p,n));
      gl_FragColor=vec4(air(col,p),diffuseColor.a);`,
  });
  color.map=texture;
  color.alphaTest=cutoff;
  color.shadowSide=THREE.DoubleSide;
  const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,
    side:THREE.DoubleSide,map:texture,alphaTest:cutoff});
  depth.customProgramCacheKey=()=>'silk-cherry-racemes-depth';
  depth.onBeforeCompile=shader=>{
    air.share(shader);
    const field='uniform vec2 uCloudDrift; uniform vec4 uWind; uniform float uHighland;';
    shader.vertexShader=shader.vertexShader.replace('void main() {',field+breeze+'\nvoid main() {')
      .replace('#include <begin_vertex>',sway);
  };
  return {color,depth,texture};
}

type Tree = { x:number; y:number; z:number; phase:number; size:number };
const bays=new WeakMap<ScenicPlan,Tree[]>();
const spiral=2.39996;
const walkway=(z:number)=>6.2-.4*(1-z)/5.88+.76;

// A spray opens into five unequal fingers. Each carries a pair of curved
// flowering stems on crossing axes, with shorter crests on the sunward side.
// No camera vectors are involved in building or orienting this geometry.
class FloweringWood {
  private readonly xyz:Float32Array;
  private readonly normals:Int8Array;
  private readonly uv:Uint16Array;
  private readonly rose:Uint8Array;
  private readonly indices:Uint16Array;
  private cursor=0;

  constructor(trees:number,compact:boolean) {
    const stamps=trees*8*(compact?11:16),vertices=stamps*9;
    this.xyz=new Float32Array(vertices*3);
    this.normals=new Int8Array(vertices*3);
    this.uv=new Uint16Array(vertices*2);
    this.rose=new Uint8Array(vertices*4);
    this.indices=new Uint16Array(stamps*24);
    // Every arch follows the same 3 by 3 control net.
    let out=0;
    for(let start=0;start<vertices;start+=9)for(const k of [4,5,7,8]) {
      const b=start+k;
      this.indices[out++]=b-4;this.indices[out++]=b-1;this.indices[out++]=b-3;
      this.indices[out++]=b-3;this.indices[out++]=b-1;this.indices[out++]=b;
    }
  }

  spray(tip:THREE.Vector3,size:number,phase:number,level:number,compact:boolean) {
    const axis=new THREE.Vector3(),side=axis.clone(),across=axis.clone(),p=axis.clone(),n=axis.clone();
    const speed=.85+.15*Math.cos(phase);
    for(let j=0;j<5;j++) {
      const a=phase+j*spiral+.17*Math.sin(3.5*j+phase);
      const tilt=.13+.21*level+.53*Math.sin(phase*.62+j*1.63);
      const reach=(1.77+.24*Math.cos(3*a-phase)+.13*Math.sin(2*a))*size;
      const leaves=(compact?2:3)+(j===0?1:0);
      for(let k=0;k<leaves;k++) {
        const short=k>1;
        const angle=a+.24*Math.sin(k*2.34+phase);
        axis.set(Math.sin(angle),tilt+(short ? .37:.08*Math.cos(phase+k*2)),Math.cos(angle)).normalize();
        side.set(Math.cos(angle),0,-Math.sin(angle));
        const roll=(k===0?-.71:k===1 ? .82:k===2 ? .15:-1.19)+.28*Math.sin(a*4);
        side.applyAxisAngle(axis,roll);
        across.crossVectors(axis,side);
        const l=reach*(short ? .75:1+.09*Math.sin(k*3+a));
        const w=size*(short?1.42:1.81)*(.92+.19*Math.cos(.47+phase+2.56*j));
        const stamp=(j*3+k+Math.floor(phase*3))&3;
        const light=.72+.16*level+.10*Math.sin(3*a+k);
        const turn=Math.cos(angle),lean=.095*Math.sin(a),bow=.095*Math.sin(a+1.5),curl=.095*Math.sin(a+3);
        for(let row=0;row<3;row++)for(let col=0;col<3;col++) {
          const t=row*.5, s=col-1,arch=1-s*s;
          p.copy(tip).addScaledVector(axis,l*(t-.22))
            .addScaledVector(side,w*(.46*s+(row===0?lean:row===1?bow:curl)))
            .addScaledVector(across,size*(.23*arch+.52*t*(1-t)-.08));
          p.y+=size*((short ? .16:-.03)-.18*t*t+.074*s*turn);
          const vtx=this.cursor++,q=vtx*3;
          this.xyz[q]=p.x;this.xyz[q+1]=p.y;this.xyz[q+2]=p.z;
          n.copy(across).multiplyScalar(.52).addScaledVector(axis,t*1.18-.19).addScaledVector(side,s*.69);
          n.y+=level*.22+.12-.44*t*t;
          n.normalize();
          this.normals[q]=Math.round(n.x*127);
          this.normals[q+1]=Math.round(n.y*127);
          this.normals[q+2]=Math.round(n.z*127);
          this.uv[2*vtx]=Math.round(((stamp&1)+col*.5)*32767.5);
          this.uv[2*vtx+1]=Math.round(((stamp>>1)+t)*32767.5);
          const v=Math.min(1,light+.19*t-.11*(1-arch));
          this.rose[4*vtx]=Math.round(v*255);
          this.rose[4*vtx+1]=Math.round((.52+.48*v)*255);
          this.rose[4*vtx+2]=Math.round((.77+.23*v)*255);
          this.rose[4*vtx+3]=Math.round(speed*(.18+.82*t)*255);
        }
      }
    }
  }

  place(scene:ScenicBatch) {
    const geo=new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(this.indices,1));
    geo.setAttribute('position',new THREE.BufferAttribute(this.xyz,3));
    geo.setAttribute('normal',new THREE.BufferAttribute(this.normals,3,true));
    geo.setAttribute('uv',new THREE.BufferAttribute(this.uv,2,true));
    geo.setAttribute('rose',new THREE.BufferAttribute(this.rose,4,true));
    geo.computeBoundingSphere();
    geo.boundingSphere!.radius+=.085;
    const {color,depth,texture}=blossomMaterials();
    const flowers=new THREE.Mesh(geo,color);
    flowers.name='silk-cherry-grove';
    flowers.castShadow=!scene.compact;
    flowers.receiveShadow=true;
    flowers.customDepthMaterial=depth;
    scene.group.add(flowers);
    // Slow flex of the supporting wood, below the finer gusts on each tip.
    scene.animate(t=>{
      flowers.position.x=.013*Math.sin(.91*t);
      flowers.position.z=.008*Math.sin(1.27*t);
    });
    scene.onDispose(()=>{color.dispose();depth.dispose();texture.dispose();});
  }
}

const bark='#754043';
const petals=['#ffc8c6','#ffe3dd','#ff9faa','#ffdbb8','#f3869d'];
function cherry(scene:ScenicBatch,flowers:FloweringWood,tree:Tree) {
  const {x,y,z,phase,size}=tree;
  const {fixed:c,plan}=scene,wood=new Branches(new THREE.Color(bark));
  const shore=Math.sign(x),yaw=.23*Math.sin(phase),cs=Math.cos(yaw),sn=Math.sin(yaw);
  const forward=Math.sin(2*phase)<0 ? -1 : 1;
  const at=(dx:number,h:number,dz:number)=>new THREE.Vector3(x+shore*size*(cs*dx+sn*dz),y+h*size,
    z+forward*size*(cs*dz-sn*dx));
  const joint=at(.15,2.94,-.11);
  const trunk=wood.limb([new THREE.Vector3(x,y-.25,z),at(-.16,1.21,.11),joint],.361*size,.213*size,5,8,.19);
  for(let i=0;i<3;i++) {
    const a=phase+i*tau/3;
    const root=at(.76*Math.sin(a),0,.76*Math.cos(a));
    root.y=plan.ground(root.x,root.z)-.08;
    wood.limb([trunk.getPoint(.22),at(.4*Math.sin(a),.13,.4*Math.cos(a)),root],.194*size,.046*size,2,4);
  }
  const tall=at(.06,5.76,.08);
  const leader=wood.limb([joint,at(.51,4.18,-.28),tall],.196*size,.088*size,4,6);
  const arm=(start:THREE.Vector3,dx:number,h:number,dz:number)=>{
    const tip=at(dx,h,dz),crook=start.clone().lerp(tip,.52);
    crook.y-=.35*size;
    crook.x-=.16*size*Math.sin(phase+dz);
    wood.limb([start,crook,tip],.14*size,.089*size,3,5);
    return tip;
  };
  const low=arm(trunk.getPoint(.74),1.57,3.72,.22);
  const near=arm(trunk.getPoint(.92),-1.17,4.05,.86);
  const back=arm(leader.getPoint(.33),-.28,4.95,-1.71);
  let serial=0;
  const limb=(start:THREE.Vector3,dx:number,h:number,dz:number)=>{
    const seed=phase+(++serial)*spiral;
    const tip=at(dx+.21*Math.cos(seed),h+.16*Math.sin(2.35*seed),dz+.18*Math.sin(phase+seed));
    const scale=size*(.94+.1*Math.sin(seed));
    tip.x=shore*Math.max(shore*tip.x,walkway(tip.z)+.74+2.05*scale);
    const fork=start.clone().lerp(tip,.55);
    fork.z+=.28*size*Math.cos(seed);
    fork.y-=.22*size;
    wood.limb([start,fork,tip],.084*size,.025*size,2,4);
    flowers.spray(tip,scale,seed,(h-4.3)/3,scene.compact);
  };
  // Open bays between the leading bough, a low windward shelf and two
  // unequal rear forks let the branches and sky show through the petals.
  limb(low,3.21,4.53,1.1);
  limb(low,2.49,5.25,-1.23);
  limb(near,-2.84,5.24,.51);
  limb(near,-1.72,4.51,2.62);
  limb(back,-.89,5.68,-2.95);
  limb(back,1.02,5.74,-2.35);
  limb(tall,1.38+.27*Math.sin(phase),7.08,.86);
  limb(tall,-1.08,6.63,-.45);
  const timber=wood.build();
  c.plant(timber,bark,WOOD,0,0,0,1,1,1);
  timber.dispose();

  // Petal drift on the bank. Keep the original ground samples and leave
  // the lamps, rails and approach aisle clear on either side of the bridge.
  for(let i=0;i<7;i++)for(let j=0;j<(c.compact?9:28);j+=2) {
    const a=phase+i*spiral,r=1.32+.44*Math.sin(j*4);
    const [raw,,gz]=circle(x,0,z,2*r*size,a*1.57+j);
    const gx=shore*Math.max(Math.abs(raw),walkway(gz)+.91+.15*Math.sin(i+j));
    const gy=plan.ground(gx,gz)+.036;
    const radius=.071+.026*Math.sin(1.64*j+a),turn=phase+i*1.23+j*1.84;
    c.panel(petals[(i+j)%petals.length],0,circle(gx,gy,gz,radius,turn),
      circle(gx,gy,gz,radius*1.32,turn+2.48),circle(gx,gy,gz,radius*.72,turn+4.21));
  }
}

// Keep all six trunks in the district's fixed material. A single added mesh
// shares the four flower stamps, wind field and shadow pass across the grove.
export function silkCherry(plan:ScenicPlan,x:number,z:number,phase:number,size:number) {
  const y=plan.foot(x,z,.91*size,8.8*size,[3.8*size,4.08*size]);
  let trees=bays.get(plan);
  if(!trees) {
    const bank:Tree[]=[];
    bays.set(plan,bank);
    trees=bank;
    plan.paint.push(scene=>{
      const flowers=new FloweringWood(bank.length,scene.compact);
      for(const t of bank)cherry(scene,flowers,t);
      flowers.place(scene);
    });
  }
  trees.push({x,y,z,phase,size});
}
