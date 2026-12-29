import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SanctuaryForm } from '../rpg/sanctuaries';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';

type Point = [number,number,number];
type Ink = [number,number,number,number];
const {cos,sin,PI}=Math;
const palettes={
  cavern:     ['#475369','#8c99a4','#ccbea4','#ce9151','#4ad5cb',.57],
  waterfall:  ['#254955','#649594','#c4d7bc','#d7af66','#48e3f7',.93],
  illusion:   ['#4f4769','#9484a8','#e4d9cf','#e7bd7b','#c099ff',.33],
  'echo-ruins':['#775236','#b48b61','#f5dbab','#c58936','#ffda72',.22],
} as const;
function quarry(form:SanctuaryForm) {
  const [deep,stone,cap,bronze,gems,wet]=palettes[form];
  const ink=(hex:string,k:number):Ink=>{
    const {r,g,b}=new THREE.Color(hex);
    return [r,g,b,k];
  };
  return {deep:ink(deep,wet),stone:ink(stone,wet*.78),cap:ink(cap,wet*.58),
    bronze:ink(bronze,-1),glass:ink(gems,-2)};
}
const shade=([r,g,b,k]:Ink,v:number):Ink=>[r*v,g*v,b*v,k];

/** One opaque stone, tarnished bronze and enamel program. Pigment follows
 * the world surface, so adjacent blocks share runs of damp and exposure. */
export function portalStonePaint() {
  return shadowed(painterlyAir(),{
    key:'portal-ashlar',
    vertexPars:'attribute vec4 cutPaint; varying vec4 vDye; varying vec3 vPlace, vFace;',
    vertex:/* glsl */ `#include <begin_vertex>
      vPlace=(modelMatrix*vec4(transformed,1.)).xyz;
      vFace=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vDye=cutPaint;`,
    fragmentPars:'varying vec4 vDye; varying vec3 vPlace, vFace;',
    fragment:/* glsl */ `
      vec3 n=normalize(vFace);
      vec3 dye=vDye.rgb;
      float key=smoothstep(-.22,.83,dot(n,uSun))*sunReach();
      float shelf=smoothstep(-.14,.7,n.y);
      vec2 p=vec2(vPlace.x*.81+vPlace.z*.63,vPlace.y);
      float stain=aNoise(p*vec2(1.41,.68)+.42*vPlace.zy);
      float chip=aNoise(p*vec2(5.81,10.32)+2.1*vPlace.zx);
      float pixel=length(fwidth(vPlace));
      float detail=1.-smoothstep(.052,.25,pixel);
      if(vDye.w>=0.){
        float fleck=aNoise(vPlace.xz*14.5+vPlace.y*18.3);
        float wash=clamp(.24*uSquall+vDye.w,0.,1.);
        float moss=smoothstep(.51,.77,.48*stain+.22*chip+.19*shelf+.20*wash
          +(.12*fleck-.06)*detail);
        dye*=.84+.27*stain+detail*(.21*chip+.19*fleck-.20);
        dye=mix(dye,vec3(.085,.158,.052)*(.61+.84*chip),moss*wash);
      }else{
        dye=mix(dye,vec3(.053,.192,.14),.45*smoothstep(.55,.77,stain)*step(-1.5,vDye.w));
      }
      dye=mix(dye,vec3(.73,.86,.94),uFrost*smoothstep(.34,.92,n.y+.28*chip));
      vec3 col=dye*(cloudSun()*key+cloudSky()*(.65+.41*shelf)+lampsOnFace(vPlace,n));
      if(vDye.w<0.){
        vec3 eye=normalize(cameraPosition-vPlace);
        float glint=pow(max(0.,dot(n,normalize(eye+uSun))),19.);
        col+=dye*(.12+.92*glint*key+(vDye.w< -1.5?.52:0.));
      }
      gl_FragColor=vec4(air(col,vPlace),1.);`,
  });
}

class Course {
  private readonly xyz:number[]=[];
  private readonly pigment:number[]=[];
  private readonly indices:number[]=[];
  row(points:Point[],ink:Ink){
    const start=this.xyz.length/3;
    for(const p of points){this.xyz.push(...p);this.pigment.push(...ink);}
    return start;
  }
  face(points:Point[],ink:Ink){
    const v=this.row(points,ink);
    for(let i=1;i<points.length-1;i++)this.indices.push(v,v+i,v+i+1);
  }
  // Outside faces of a footprint in XZ have the reverse winding to the
  // radial faces of a voussoir in XY. Emit separate arrises for both.
  bridge(a:Point[],b:Point[],ink:Ink,radial=false){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      this.face(radial?[a[i],a[j],b[j],b[i]]:[a[i],b[i],b[j],a[j]],ink);
    }
  }
  courses(rows:Point[][],colours:Ink[]){
    this.face(rows[0],shade(colours[0],.6));
    for(let i=1;i<rows.length;i++)this.bridge(rows[i-1],rows[i],colours[i-1]);
    this.face([...rows[rows.length-1]].reverse(),colours[colours.length-1]);
  }
  // Smooth fluting uses welded circles, including the last groove.
  turn(x:number,sides:number,rings:[number,number,number][],ink:Ink,flutes=0){
    let previous=0;
    for(const [i,[y,r,carve]] of rings.entries()){
      const ring:Point[]=[];
      for(let k=0;k<sides;k++){
        const a=2*PI*k/sides;
        const loss=carve*Math.pow(.5+.5*cos(a*flutes),1.35);
        const width=r*(1-loss);
        ring.push([x+width*cos(a),y,width*sin(a)]);
      }
      const base=this.row(ring,shade(ink,i===0?.68:1));
      if(i>0)for(let j=0;j<sides;j++){
        const next=(j+1)%sides;
        this.indices.push(previous+j,base+j,base+next,previous+j,base+next,previous+next);
      }
      previous=base;
    }
  }
  geometry(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('cutPaint',new THREE.Float32BufferAttribute(this.pigment,4));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

function octagon(x:number,y:number,w:number,d:number,c:number):Point[]{
  return [[x-w+c,y,-d],[x+w-c,y,-d],[x+w,y,-d+c],[x+w,y,d-c],
    [x+w-c,y,d],[x-w+c,y,d],[x-w,y,d-c],[x-w,y,-d+c]];
}

/** The top is the original complete rectangle, even at the corners.
 * A recessed drip edge and a sloping chamfer sit below the tread. */
export function portalTread(width:number,height:number,depth:number,form:SanctuaryForm,index:number){
  const c=new Course(),w=width/2,d=depth/2,h=height/2;
  const stone=quarry(form),base=shade(stone.stone,.95+.13*sin(index*2.7));
  const a=octagon(0,-h,w-.032,d-.032,.067);
  const b=octagon(0,h-.046,w-.019,d-.019,.044);
  const rim=octagon(0,h-.012,w,d,.025);
  c.face(a,stone.deep);
  c.bridge(a,b,shade(base,.65));
  c.bridge(b,rim,base);
  // The square top bears the full walking footprint. Split its sides
  // into mitred triangles where they meet the octagon beneath.
  const top:Point[]=[[-w,h,-d],[w,h,-d],[w,h,d],[-w,h,d]];
  for(let i=0;i<4;i++){
    const j=2*i,k=(i+1)%4;
    c.face([rim[j],top[i],top[k],rim[j+1]],stone.cap);
    c.face([rim[j+1],top[k],rim[(j+2)%8]],stone.cap);
  }
  c.face(top.reverse(),shade(base,1.14));
  const parameters={width,height,depth,widthSegments:1,heightSegments:1,depthSegments:1};
  return Object.assign(c.geometry(),{parameters});
}

export function joinPortalTreads(root:THREE.Group,material:THREE.Material){
  const stones=root.children.filter((n):n is THREE.Mesh=>n instanceof THREE.Mesh &&
    /^portal-floor-(sill|trail)-/.test(n.name));
  if(!stones.length)return;
  const parts=stones.map(stone=>{
    stone.updateMatrix();
    root.remove(stone);
    return stone.geometry.applyMatrix4(stone.matrix);
  });
  const flags=new THREE.Mesh(mergeGeometries(parts,false),material);
  for(const g of parts)g.dispose();
  flags.receiveShadow=true;
  flags.name='portal-floor-sill';
  root.add(flags);
}

/** The front and rear of each tapered stone are inset from the arris.
 * The dark side faces define mortar at oblique viewing angles. */
function wedge(c:Course,a:number,b:number,ri:number,ro:number,back:number,front:number,
    bevel:number,ink:Ink,spring:number){
  const polar=(angle:number,r:number,z:number):Point=>[cos(angle)*r,spring+sin(angle)*r,z];
  const face=(d:number,z:number)=>[polar(b-d/ri,ri+d,z),polar(a+d/ri,ri+d,z),
    polar(a+d/ro,ro-d,z),polar(b-d/ro,ro-d,z)];
  const one=face(bevel,back),two=face(0,back+bevel),three=face(0,front-bevel),four=face(bevel,front);
  c.face([...one].reverse(),ink);
  c.bridge(one,two,shade(ink,1.14),true);
  c.bridge(two,three,shade(ink,.58),true);
  c.bridge(three,four,shade(ink,1.16),true);
  c.face(four,ink);
}

function boss(c:Course,x:number,y:number,z:number,r:number,sides:number,stone:ReturnType<typeof quarry>){
  const ring=(size:number,depth:number):Point[]=>Array.from({length:sides},(_,i)=>{
    const a=2*PI*i/sides;
    return [x+r*size*sin(a),y+r*size*cos(a),z+depth];
  }).reverse() as Point[];
  const collar=ring(1,0),lip=ring(.84,.023),inlay=ring(.62,.024);
  c.bridge(collar,lip,stone.bronze,true);
  c.bridge(lip,inlay,shade(stone.bronze,.76),true);
  for(let i=0;i<sides;i++)c.face([inlay[i],inlay[(i+1)%sides],[x,y,z+.048]],
    shade(stone.glass,.66+.34*(i%2)));
}

export function portalArch(span:number,leg:number,form:SanctuaryForm,compact:boolean,
    paint:THREE.Material) {
  const c=new Course(),stone=quarry(form),spring=leg+1.29;
  for(const side of [-1,1]){
    const x=side*span;
    const course=(rows:number[][],inks:Ink[])=>c.courses(rows.map(([y,r,k])=>octagon(x,y,r,r,k)),inks);
    course([[-.06,.817,.124],[.014,.86,.103],[.124,.86,.103],[.175,.804,.089],
      [.374,.804,.089],[.42,.846,.126],[.5,.779,.12]],
      [stone.deep,stone.stone,stone.cap,shade(stone.deep,1.29),stone.stone,stone.cap]);
    course([[.48,.665,.082],[.537,.71,.09],[.596,.71,.09],[.638,.662,.097],
      [.78,.665,.095],[.84,.624,.069]],
      [stone.deep,stone.stone,stone.cap,stone.stone,stone.cap]);
    const bands=compact?22:30;
    c.turn(x,bands,[[.78,.47,0],[.823,.646,0],[.91,.68,0],[.986,.631,0],[1.02,.463,0]],stone.cap);
    const flutes=compact?10:14;
    c.turn(x,flutes*6,[[.90,.58,0],[1.058,.574,.168],
      [.90+leg*.5,.54,.168],[.9+leg-.146,.505,.168],[.90+leg,.50,0]],stone.stone,flutes);
    c.turn(x,bands,[[leg+.69,.404,0],[leg+.727,.588,0],[leg+.79,.61,0],
      [leg+.85,.572,0],[leg+.87,.49,0]],stone.bronze);
    course([[leg+.87,.581,.143],[leg+.929,.663,.164],[leg+.972,.657,.158],
      [leg+1.02,.70,.098],[leg+1.16,.70,.098],[leg+1.219,.76,.12],[spring,.76,.12]],
      [stone.deep,stone.cap,stone.bronze,stone.stone,stone.cap,stone.stone]);
    boss(c,x,leg+1.09,.696,.082,4,stone);
    boss(c,x,.27,.797,.113,6,stone);
  }

  // Retain the original thirteen spring joints. The second row bridges
  // those joints at half-pitch. The centre stone bears the regional seal.
  const width=.98,half=width*.5,pitch=PI/13;
  for(let i=0;i<13;i++){
    const a=i*pitch,b=(i+1)*pitch,seed=((i*37+9)%53)/53;
    const key=i===6,depth=key?.595:.482+.013*seed;
    wedge(c,a,b,span-half,span+(key?width*.68:half),-depth,depth,.032,
      key?stone.cap:shade(stone.stone,.84+.31*seed),spring);
  }
  for(let j=0;j<=13;j++){
    const a=Math.max(0,j-.5)*pitch,b=Math.min(13,j+.5)*pitch;
    const ink=shade(stone.cap,.76+.17*cos(j*2.31));
    for(const side of [-1,1]){
      const low=side>0?.448:-.555,high=side>0?.555:-.448;
      wedge(c,a,b,span+.182,span+.486,low,high,.023,ink,spring);
      wedge(c,a,b,span-.46,span-.35,low+.012,high-.012,.016,stone.bronze,spring);
    }
  }
  boss(c,0,spring+span+.033,.594,.287,
    {cavern:6,waterfall:8,illusion:4,'echo-ruins':12}[form],stone);
  const shape=c.geometry().translate(0,-spring,0);
  const arch=new THREE.Mesh(shape,paint);
  arch.name='round-voussoir-arch';
  arch.position.y=spring;
  arch.castShadow=arch.receiveShadow=true;
  return arch;
}
