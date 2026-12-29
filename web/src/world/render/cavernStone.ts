import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';

type Lithology = 'basalt' | 'karst' | 'plunge' | 'calcite';
const dyes: Record<Lithology, [string,string,string]> = {
  basalt:  ['#293148','#58687c','#dc9a55'],
  karst:   ['#1a384c','#6a8d91','#ead8af'],
  plunge:  ['#102836','#315768','#78d6bd'],
  calcite: ['#335161','#8cafa8','#fff3cc'],
};

/** World-space fracture planes continue onto the next block. Broad contact
 * shadows are projected from the actual ribs along the chamber key. */
export function cavePaint(stone:Lithology) {
  const [low,mid,high]=dyes[stone].map(c=>new THREE.Color(c));
  const paint=shadowed(painterlyAir(),{
    key:'cavern-bedding',
    finish:{name:stone,id:stone==='basalt'?0:stone==='plunge'?2:stone==='calcite'?3:1},
    vertexPars:'varying vec3 vWorld; varying vec3 vRockNormal;',
    vertex:/* glsl */ `#include <begin_vertex>
      vWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      vRockNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars:/* glsl */ `
      varying vec3 vWorld;
      varying vec3 vRockNormal;
      uniform vec3 caveLow, caveMid, caveHigh;`,
    fragment:/* glsl */ `
      vec3 n=normalize(vRockNormal);
      vec3 area=cross(dFdx(vWorld),dFdy(vWorld));
      vec3 facet=area/max(length(area),1e-7);
      vec3 face=normalize(n+.36*facet*sign(dot(n,facet)));
      bool wetCave=uFinish!=0;
      // Anchor shear and iron deposits to metres, even on a nonuniformly
      // scaled column. Filter the thin lip and quartz seam at a distance.
      float pixel=length(fwidth(vWorld));
      vec2 strike=vec2(dot(vWorld.xz,vec2(.64,.77)),dot(vWorld.xz,vec2(-.77,.64)));
      float slip=aNoise(strike*.14+vWorld.y*.05);
      float layer=vWorld.y+.17*strike.x-.094*strike.y+slip*1.14;
      vec2 bed=vec2(strike.x*.51+strike.y*.42,layer);
      float ore=aNoise(bed*vec2(.38,1.17));
      float flake=aNoise(bed*vec2(2.14,4.6));
      float bedEdge=fract(layer*.49+.16*ore+.038*flake);
      float width=min(.23,.59*pixel);
      float crack=1.-smoothstep(.004,.057+width,min(bedEdge,1.-bedEdge));
      float rim=1.-smoothstep(.012,.064+width,abs(bedEdge-.91));
      float joint=smoothstep(.28,.67,slip+.21*ore)*min(1.,.041/max(width,.001));
      float seams=aNoise(vec2(strike.y*1.31+.62*slip,layer*.21+strike.x*.12));
      float ledge=smoothstep(-.14,.61,face.y);
      float fleck=1.-smoothstep(.05,.32,pixel);
      float vein=smoothstep(.67,.84,ore+.14*seams+.12*(flake-.5)*fleck);
      float strata=smoothstep(.18,.76,.42*slip+.35*ore+.22*bedEdge+.12*ledge);
      vec3 dye=mix(caveLow,caveMid,.18+.82*strata);
      dye=mix(dye,caveHigh,vein*(uFinish==3?.81:.44));
      dye*=1.+joint*(.39*rim-.62*crack)+.22*fleck*(flake-.5);
      float reach=sunReach();
      float projection=1.;
      float wet=0.;
      if(wetCave){
        // Reflected jade near the pool, chalky drips on the limestone and
        // deeper water stains around the foot of the waterfall.
        float edge=vWorld.y+.43*seams;
        float seep=smoothstep(.39,.77,seams+.13*slip-.11*ledge);
        wet=clamp(.23*seep+.78*(1.-smoothstep(-1.9,1.3,edge))+
          .58*smoothstep(40.,53.,vWorld.z)*(1.-smoothstep(2.,18.,edge)),0.,1.);
        if(uFinish==3)dye=mix(dye,caveHigh,.26*seep);
        float moss=smoothstep(.47,.73,.39*ledge+.28*seep+.23*wet+.19*flake);
        dye=mix(dye,vec3(.064,.205,.113)*(.6+.64*ore),.61*moss);
        // Four stone ribs span the water at z = 30,16,-16,-34.
        float projected=vWorld.z+(19.-vWorld.y)*uSun.z/max(.2,uSun.y);
        vec4 d=abs(vec4(projected)-vec4(30.,16.,-16.,-34.));
        float shadow=min(min(d.x,d.y),min(d.z,d.w));
        projection=1.-.42*(1.-smoothstep(1.4,4.1,shadow))*(1.-smoothstep(15.,20.,vWorld.y));
      }else{
        float projected=vWorld.z+(6.45-vWorld.y)*uSun.z/max(.2,uSun.y);
        float ribs=abs(fract((projected-50.)/5.2+.5)-.5)*5.2;
        projection=1.-.46*(1.-smoothstep(.62,1.62,ribs))*smoothstep(27.,34.,vWorld.z)
          *(1.-smoothstep(4.,6.8,vWorld.y));
      }
      float sky=.48+.5*ledge;
      float beam=smoothstep(-.18,.82,dot(face,uSun))*reach*projection;
      vec3 col=dye*(cloudSun()*beam+cloudSky()*(.62+.31*sky));
      col+=dye*lampsOnFace(vWorld,face);
      if(wetCave){
        vec3 eye=normalize(cameraPosition-vWorld);
        float glint=pow(max(0.,dot(face,normalize(eye+uSun))),22.);
        float bounce=1.-smoothstep(-2.2,9.,vWorld.y);
        col*=1.-.31*wet;
        col+=vec3(.026,.133,.139)*bounce*(.26+.74*seams)*(.87-.46*face.y);
        col+=vec3(.38,.73,.69)*glint*wet*beam;
      }else{
        float seam=smoothstep(.71,.87,ore+.12*slip);
        col+=vec3(.177,.051,.012)*seam*joint*rim;
      }
      gl_FragColor = vec4(air(col, vWorld), 1.0);`,
  });
  paint.color.copy(mid);
  const compile=paint.onBeforeCompile;
  paint.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.caveLow={value:low};
    shader.uniforms.caveMid={value:mid};
    shader.uniforms.caveHigh={value:high};
  };
  return paint;
}

type Form = 'gallery' | 'fault' | 'flute' | 'slab' | 'tooth';
const contours=[-.94,-.78,-.61,-.46,-.405,-.314,-.113,.051,.108,.175,.34,.51,.575,.68,.81,.93];
const relief=[.39,.90,.96,.89,.72,.81,.92,.88,.68,.84,.93,.87,.75,.82,.69,.36];
const coarse=[0,1,3,4,6,7,8,10,13,15];
const full=contours.map((_,i)=>i);
const {sin,cos}=Math;

/** The tube seam of a torus duplicates one ring. Share its light normal
 * after the arch has been weathered, keeping the open ends independent. */
export function finishCavernArch(arch:THREE.TorusGeometry) {
  arch.computeVertexNormals();
  const normal=arch.attributes.normal;
  const {radialSegments,tubularSegments}=arch.parameters;
  const end=radialSegments*(tubularSegments+1);
  const a=new THREE.Vector3(),b=new THREE.Vector3();
  for(let i=0;i<=tubularSegments;i++){
    a.fromBufferAttribute(normal,i).add(b.fromBufferAttribute(normal,i+end)).normalize();
    normal.setXYZ(i,a.x,a.y,a.z);
    normal.setXYZ(i+end,a.x,a.y,a.z);
  }
}

/** Near-black at the waterline. Tint the roof opening from the skylight
 * and the far court in amber without another light or texture. */
export function grottoVault(){
  const shape=new THREE.SphereGeometry(52,24,16,0,Math.PI*2,.24,Math.PI*.57);
  const p=shape.attributes.position;
  const ink=new THREE.Color(),low=new THREE.Color('#061729'),sky=new THREE.Color('#22738a'),
    amber=new THREE.Color('#705039');
  const rgb=new Float32Array(3*p.count);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const opening=THREE.MathUtils.smoothstep(y,-4,50);
    const fold=.54+.21*cos(.28*x+.08*z)+.16*sin(.42*y-.16*z);
    ink.copy(low).lerp(sky,opening*fold).lerp(amber,.54*opening*THREE.MathUtils.smoothstep(-z,21,46));
    ink.toArray(rgb,i*3);
  }
  shape.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  const mesh=new THREE.Mesh(shape,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.BackSide}));
  mesh.name='grotto-vault';
  return mesh;
}

/** A single welded ring at each level, with no doubled longitude and no
 * coincident pole vertices. The shoulder and notch warp together, so the
 * cut stays coherent around corners even on the compact profile. */
export function caveBlock(radius:number,seed:number,form:Form,compact:boolean) {
  const small=form==='slab'||form==='tooth';
  const rings=compact||small?coarse:full;
  const sides=(small?(compact?8:12):(compact?11:20))+Math.floor(3*(.5+.49*sin(seed*2.1)));
  const count=rings.length*sides;
  const xyz=new Float32Array((count+2)*3);
  const indices=new Uint16Array(count*6);
  const tilt=.082*sin(seed*5.3);
  const lean=.064*cos(seed*3.7);
  const tooth=form==='tooth',slab=form==='slab',karst=form==='flute';
  // Recessed facets and successive offset shelves, with a split flute on
  // the damp pillars. Broad aprons hold the strata down into the floor.
  for(let i=0;i<sides;i++){
    const angle=i*Math.PI*2/sides;
    const a=angle+.14*sin(2*angle+seed)+.031*sin(5*angle+seed*1.6);
    const x=cos(a),z=sin(a);
    const split=Math.abs(cos(a*3+seed*.46));
    const crest=.055*sin(a*3+seed)+.041*cos(a*5+seed*.79);
    const notch=karst?.103*(split-.5):.055*sin(a*4.0+seed*2.3);
    const pitch=.129*cos(a+seed)+.061*sin(a*3.0+seed*.75);
    for(let j=0;j<rings.length;j++){
      const k=rings[j],h=contours[k],t=(1+h)*.5;
      const y=h+(1-h*h)*(pitch+.058*sin(h*3.2+seed));
      const seam=.052*sin(3*angle-h*3.78+seed);
      const cut=.061*cos(3*a+seed*1.44+h*2.28);
      const ring=relief[k]+crest+notch+cut+.045*sin(seed+h*5.53);
      const width=tooth ? .94*(1-t)**.79*(1+crest+notch) :
        slab ? ring*(1-.18*h)+seam :
        karst ? ring*(1-.135*h)+seam*(1-split) :
        ring+.065*sin(seed+2.74*h+2*a);
      const limit=form==='gallery'?.87:karst?.91:.96;
      const r=Math.min(limit,Math.max(.026,width));
      const px=x*r+lean*y+(tooth?.16*t*t:0);
      const pz=z*r+tilt*y;
      const maxR=tooth?1:form==='gallery'?.90:karst?.93:.987;
      const rim=Math.min(1,maxR/Math.sqrt(px*px+pz*pz));
      const v=j*sides+i,b=j*sides+(i+1)%sides;
      xyz[v*3]=radius*px*rim;
      xyz[v*3+1]=radius*y*(tooth?.5:1);
      xyz[v*3+2]=radius*pz*rim;
      if(j+1<rings.length)indices.set([v,v+sides,b,b,v+sides,b+sides],v*6);
      else indices.set([count,i,(i+1)%sides,count+1,b,v],v*6);
    }
  }
  const tip=radius*(tooth?.5:1);
  xyz.set([-lean*radius,-tip,-tilt*radius,(lean+(tooth?.16:0))*radius,tip,tilt*radius],count*3);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  geo.setIndex(new THREE.BufferAttribute(indices,1));
  geo.computeVertexNormals();
  return geo;
}

/** Keep neighbouring columns together without merging the two sides of
 * a chamber into one huge visibility bound. */
export class CaveCourse {
  private readonly parts:THREE.BufferGeometry[]=[];
  constructor(private readonly group:THREE.Group,private readonly paint:THREE.Material,
    private readonly name:string) {}
  add(mesh:THREE.Mesh) {
    mesh.updateMatrix();
    this.parts.push(mesh.geometry.applyMatrix4(mesh.matrix));
    if(this.parts.length===4)this.flush();
  }
  flush() {
    if(!this.parts.length)return;
    const geometry=mergeGeometries(this.parts,false);
    for(const part of this.parts)part.dispose();
    this.parts.length=0;
    const block=new THREE.Mesh(geometry,this.paint);
    block.name=this.name;
    block.receiveShadow=true;
    this.group.add(block);
  }
}
