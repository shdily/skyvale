import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { markJoinery } from './painterly/joinery';

type XYZ = [number, number, number];

/** A broken basalt seam. Successive beds share a dipping plane, but each
 * joint has its own fracture and the upper lip catches light. Local Y is
 * measured from the foot. Also used inverted for the ceiling of the cave. */
function outcrop(rx:number, height:number, rz:number, seed:number, beds:number) {
  const vertices:number[]=[];
  const sides=8;
  let last:XYZ[]=[];
  function ring(y:number,scale:number,layer:number) {
    const rim:XYZ[]=[];
    for(let i=0;i<sides;i++){
      const a=(i+.14*Math.sin(seed+i*5))*Math.PI*2/sides+seed;
      const r=scale*(.94+.085*Math.sin(13*a+seed)+.04*Math.sin(i*2+layer*.91));
      const x=r*Math.sin(a), z=r*Math.cos(a);
      rim.push([rx*(x+.095*y*Math.cos(seed)),
        y*height+Math.min(height*.086,.38)*(x*.82-z*.58+.26*Math.sin(i*17+seed)),rz*z]);
    }
    if(last.length){
      for(let i=0;i<sides;i++){
        const j=(i+1)%sides;
        vertices.push(...last[i],...last[j],...rim[i],...rim[i],...last[j],...rim[j]);
      }
    }
    last=rim;
  }
  ring(0,1,0);
  for(let i=1;i<=beds;i++){
    const t=i/beds;
    const scale=1.-t*(.23+.1*Math.sin(seed))+.082*Math.cos(seed+4*i);
    ring(t-.13/beds,scale,i);
    ring(t-.04/beds,scale*.94,i);
    ring(t,scale*(i===beds?.75:.79),i);
  }
  for(let i=0;i<sides;i++)vertices.push(...last[i],...last[(i+1)%sides],0,height*1.014,0);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(vertices.length*2/3),2));
  geo.computeVertexNormals();
  return geo;
}

type Mount=(mat:THREE.Material,geo:THREE.BufferGeometry,x:number,y:number,z:number)=>void;
type Cluster=(x:number,y:number,z:number,h:number,r:number,t:number,mat:THREE.Material)=>void;
export function* caveSeams(put:Mount, spire:Cluster, cliff:THREE.Material,
  moon:THREE.Material, gold:THREE.Material){
  // Roots remain in the rock. The outside leaves are shorter and fan
  // away from the centre, in the direction of the fracture.
  function vein(x:number,y:number,z:number,h:number,lean:number,seed:number,warm=false){
    const n=h>4?8:5;
    for(let i=0;i<n;i++){
      const spread=i===0?0:(i%2?1:-1)*(.24+.64*i/n);
      const len=h*(i===0?1:.72-.42*Math.abs(spread)+.14*Math.cos(i*7+seed));
      const radius=Math.min(.68,h*.115)*(i===0?1:.43+.26*Math.sin(i*3+seed)**2);
      spire(x+h*.22*spread,y-.16,z+.26*Math.sin(i*2.6+seed),len,radius,
        lean-.58*spread,warm?gold:moon);
    }
  }

  for(const s of [-1,1]){
    // This rock is on the gorge side of z=-3.5, outside the two jambs.
    // The high ridge is off-centre, leaving a gap over the spillway.
    const profile=s<0?[2.1,4.85,6.43,3.6,2.2,5.6,9.35]:[1.55,3.8,2.54,1.35,4.5,8.78,6.72];
    for(let i=0;i<profile.length;i++){
      yield;
      const x=s*(8.6+2.35*i), y=profile[i], seed=i*7.23+s;
      put(cliff,outcrop(2.18,y+5.3,2.28,seed,3),x,-5.3,-.46);
      put(cliff,outcrop(1.74,3.5+.53*y,1.47,seed+1,2),x-.58*s,-4.94,1.52);
      if(i===1||i===4||i===5&&s>0)
        vein(x,y-.83,-.36,i===4?2.36:3.86,-s*.17,seed,i===4);
      if(i%3===0){
        put(cliff,outcrop(.94,2.46,1.17,seed-3,1),x,-4.82,2.65);
        vein(x,-2.76,2.64,1.6,s*.08,seed);
      }
    }
    // Beyond the playable margin of the hall a second fault breaks up
    // the long straight return. Fissures follow the uneven tops.
    const depths=s<0?[-6.2,-11,-16.8,-22.4,-28,-32.9,-39,-46,-51.4,-55.8]
      :[-6.9,-13,-18,-22,-27.1,-34,-40,-44.1,-48,-54];
    for(const [i,z] of depths.entries()){
      yield;
      const seed=i*4.7+s*15;
      const h=1.38+6.27*(.5+.5*Math.cos(seed));
      const x=s*(21.36+.5*Math.cos(i*6+s));
      put(cliff,outcrop(2.23,h+3.26,4.22,seed,3),x,-3.26,z);
      if(i%3!==1)vein(x,h-.85,z,2.64+1.52*(1+Math.sin(seed)),s*.04,seed,i===3||i===8);
    }
    for(let i=0;i<6;i++){
      yield;
      const seed=i*3.37+s*19, h=1.7+1.59*(1+Math.sin(seed));
      const x=s*(2.58+3.74*i);
      put(cliff,outcrop(2.56,h+3.8,1.87,seed,2),x,-3.15,-57.36);
      if(i===1||i===2||i===4)vein(x,h-.26,-57.19,i===1?8.87:4.58,.11*s,seed,i===2);
    }
  }

  // Follow the actual ellipsoid above the hall (46.08 × 38.16 × 85.68).
  // The jagged lip is bedded through the roof, with secondary splinters.
  for(let i=0;i<32;i++){
    if(i%4===0)yield;
    const a=2*Math.PI*i/32;
    const seed=i*4.91;
    const f=.276+.037*Math.sin(seed)+.028*Math.cos(a*3.0)+.011*Math.sin(a*5);
    const x=Math.cos(a)*46.08*f, z=-22+Math.sin(a)*85.68*f;
    const y=7+38.16*Math.sqrt(1-f*f);
    const h=6.34+2.28*Math.cos(seed)+1.54*Math.cos(3*a);
    // Radial bedding extends into the roof and stays above the far arch.
    // Larger plates support the hanging seams, without a regular ring.
    const shelf=5.48+1.4*Math.sin(3*a);
    const fx=1.39+.14*Math.cos(seed),fz=1.47+.16*Math.sin(seed);
    put(cliff,outcrop(shelf,h*.67,7.89,seed+1,2).rotateX(Math.PI),x*fx,y+.8,(z+22)*fz-22);
    if(i%3!==0){
      const fang=1.46+.47*Math.cos(seed);
      const tooth=7.51+3.68*Math.sin(2*a)+2.17*Math.sin(seed);
      put(cliff,outcrop(fang,tooth,fang*1.72,seed,3).rotateX(Math.PI),
        x*1.23,y-.77,(z+22)*1.27-22);
    }
    put(cliff,outcrop(3.4,h,4.56,seed,2).rotateX(Math.PI),x,y+1.76,z);
    const width=.77+.63*Math.cos(2*seed)**2;
    put(cliff,outcrop(width,h*.71,width,seed+1,1).rotateX(Math.PI),
      x+.36,y-h*.53,z+.61);
  }
}

/** Daylight is only visible through the actual opening above the nave.
 * No translucent billboard over the player or the distant arch. */
export function caveOculus(){
  const stone=new THREE.ShaderMaterial({
    side:THREE.BackSide,
    uniforms:{uTime:{value:0}},
    vertexShader:`
      varying vec3 dome;
      void main() {
        dome=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float uTime;
      varying vec3 dome;
      float grain(vec2 p){
        vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1087,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float wash(vec2 p){
        vec2 f=fract(p),i=floor(p);
        f=f*f*(3.-2.*f);
        return mix(mix(grain(i),grain(i+vec2(1.,0.)),f.x),
                   mix(grain(i+vec2(0.,1.)),grain(i+vec2(1.)),f.x),f.y);
      }
      void main(){
        vec2 p=dome.xz;
        float blue=smoothstep(-8.,33.,dome.y);
        vec3 col=mix(vec3(.004,.010,.021),vec3(.016,.046,.074),blue);
        if(dome.y>6.){
          vec2 q=mat2(.89,.456,-.456,.89)*p;
          float shelf=wash(q*vec2(.21,.46));
          float fracture=wash(q*vec2(.38,1.62));
          float stone=fracture*.29+shelf*.71;
          float radius=length(p)+1.4*stone-.68;
          float rim=1.-smoothstep(7.82,16.2,radius);
          float strata=fract(radius*.48+stone*1.53);
          float band=smoothstep(.78,.93,strata)-smoothstep(.95,1.,strata);
          col*=.62+.46*shelf+.13*fracture+.25*band;
          col+=vec3(.032,.088,.108)*rim*(.72+stone+.36*band);
          if(radius<8.2){
            // Sunlit anvil and a higher, thinner streak cross the opening
            // at different velocities. Neither layer covers cave masonry.
            vec2 wind=q*vec2(.21,.32)+vec2(-.016,.004)*uTime;
            float mass=wash(wind)+.24*wash(2.41*wind)+.085*wash(6.81*wind)
                -.029*q.y+.021*q.x;
            float cloud=smoothstep(.597,.639,mass);
            float fringe=cloud*(1.-smoothstep(.652,.75,mass));
            float silver=wash(q*vec2(.17,.99)+vec2(-.041*uTime,6.));
            float glow=smoothstep(-4.,8.,q.x+.29*q.y);
            vec3 sky=mix(vec3(.032,.213,.632),vec3(.18,.686,1.24),smoothstep(-6.,4.,q.y));
            sky+=vec3(.15,.16,.18)*smoothstep(.56,.84,silver);
            vec3 bellow=mix(vec3(.31,.59,.91),vec3(1.1,1.24,1.33),smoothstep(.16,.8,silver));
            bellow+=vec3(.74,.41,.16)*fringe;
            sky=mix(sky,bellow,cloud)+glow*glow*vec3(1.21,.67,.23);
            col=mix(col,sky,1.-smoothstep(8.05,8.2,radius));
          }
        }
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const roof=new THREE.Mesh(new THREE.SphereGeometry(36,48,26,0,2*Math.PI,0,2.12),stone);
  roof.name='dawn-oculus';
  roof.position.set(0,7,-22);
  roof.scale.set(1.28,1.06,2.38);
  return roof;
}

/** The whole lock moves with its barricade. Place all the stone, quartz
 * and metal in group space before applying the station's world offset. */
export function dawnLock(index:number, open:boolean, cliff:THREE.Material, bronze:THREE.Material,
  ice:THREE.Material, sun:THREE.Material){
  const group=new THREE.Group();
  group.name='dawn-fault-'+index;
  const parts=new Map<THREE.Material,THREE.BufferGeometry[]>();
  function add(mat:THREE.Material,geo:THREE.BufferGeometry,x:number,y:number,z:number,turn=0,yaw=0) {
    if(mat===bronze)markJoinery(geo,parts.get(mat)?.length??0);
    geo.rotateZ(turn).rotateY(yaw).translate(x,y,z);
    const list=parts.get(mat)??[];
    if(geo.index){list.push(geo.toNonIndexed());geo.dispose();}
    else list.push(geo);
    parts.set(mat,list);
  }
  function bake(mat:THREE.Material,name:string){
    const pieces=parts.get(mat)!;
    const mesh=new THREE.Mesh(mergeGeometries(pieces),mat);
    for(const g of pieces)g.dispose();
    mesh.name=name;
    group.add(mesh);
    return mesh;
  }
  const half=index===0?2:3, pitch=index===0?1.8:1.6;
  for(let i=-half;i<=half;i++){
    const j=i+half,seed=11.41*i+4.35*index+.15;
    const side=j%2?1:-1;
    const x=open?side*(5.77+.24*Math.cos(seed)):pitch*i;
    const z=open?i*1.54:.18*Math.sin(seed);
    const height=i===0?2.96:2.27+.44*Math.cos(seed)+.25*Math.sin(i*1.34);
    const width=i===0?1.54:1.26+.12*Math.cos(seed);
    const tilt=i===0?0:-.113*Math.sin(seed);
    // Stagger the chips near the ground, leaving the crest a legible
    // asymmetric silhouette. All the feet extend below the deck.
    add(cliff,outcrop(width,height+.44,1.06,seed,i===0?2:3),x,-.42,z,tilt);
    for(const side of [-1,1]){
      const r=.48+.23*Math.sin(seed+side)**2;
      add(cliff,outcrop(r,.65+.48*Math.cos(seed*.5+side)**2,.47,seed+side,1),
        x+.49*side,-.22,z+.77+.12*side,side*.24);
    }
    if(Math.abs(i)===half)continue;
    for(const s of [-1,1]){
      const r=s===1?.24:.158,h=(i===0?.86:1.17)*(s===1?1.27:.89);
      const material=(s===1)===(j%2===0)?ice:sun;
      const turn=tilt-.31*s+.13*Math.sin(seed);
      const cx=x+.18*s-Math.sin(tilt)*height,cy=height-.1;
      add(material,new THREE.CylinderGeometry(r*.91,r,h,6),cx,cy,z,turn);
      add(material,new THREE.ConeGeometry(r*.91,.44*h,6),cx-Math.sin(turn)*h*.719,
        cy+Math.cos(turn)*h*.719,z,turn);
    }
  }
  const body=bake(cliff,'fault-rock');
  if(!open){
    const y=1.57;
    // Intersect the centre and the four lugs of the bezel, not the outer
    // radius of the whole wall. Keep the mounting sleeve inside the rock.
    let seat=0,back=Infinity;
    for(const [u,v] of [[0,0],[.47,0],[-.47,0],[0,.47],[0,-.47]]){
      const ray=new THREE.Raycaster(new THREE.Vector3(u,y+v,4),new THREE.Vector3(0,0,-1));
      const hit=ray.intersectObject(body,false)[0];
      if(hit){seat=Math.max(seat,hit.point.z);back=Math.min(back,hit.point.z);}
    }
    if(!Number.isFinite(back))back=seat;
    const depth=seat-back+.28;
    const front=seat+.094;
    add(bronze,new THREE.CylinderGeometry(.735,.79,depth,8).rotateX(Math.PI/2),0,y,front-depth/2);
    add(bronze,new THREE.TorusGeometry(.703,.046,6,8),0,y,front+.025);
    add(sun,new THREE.TorusGeometry(.582,.045,6,8),0,y,front+.026);
    for(let i=0;i<8;i++){
      const t=i*Math.PI/4,s=Math.sin(t),c=Math.cos(t);
      const prong=i%2?.21:.37;
      add(bronze,new THREE.BoxGeometry(.143,prong,.14),s*.722,y+c*.722,front,-t);
      add(sun,new THREE.OctahedronGeometry(.095).scale(.62,1.04,.64),s*.767,y+c*.767,front+.08,-t);
    }
    add(ice,new THREE.OctahedronGeometry(.50).scale(.60,1.18,.65),0,y,front+.093);
    for(const s of [-1,1]){
      add(ice,new THREE.OctahedronGeometry(.18).scale(.47,1.08,.36),s*.388,y,front+.052);
    }
    bake(bronze,'rune-seat');
  }
  bake(sun,'amber-veins');
  bake(ice,'rune-heart');
  return group;
}
