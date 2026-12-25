import { AIR, painterlyAir } from './painterly/air';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { caveSeams } from './caveSeams';
import { CrossingStone, illuminatePassage } from './dawnCrossing';
import { createJoinery, markJoinery } from './painterly/joinery';
import { createCutStone, pointedArch } from './painterly/cutStone';

// Striations run along the prism. Facets have distinct normals on either
// side of each arris. The colour at the base stays visible in the rock shadow.
function mineral(blue:boolean) {
  return new THREE.ShaderMaterial({
    uniforms:{...painterlyAir().uniforms,dye:{value:new THREE.Color(blue?'#65e1ee':'#ffb973')}},
    vertexShader:`
      centroid varying vec3 world;
      centroid varying vec2 facet;
      flat varying vec3 face;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        facet=uv;
        face=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:AIR+`
      uniform vec3 dye;
      centroid varying vec3 world;
      centroid varying vec2 facet;
      flat varying vec3 face;
      void main(){
        float height=clamp(facet.y,0.,1.);
        float lane=facet.x;
        float edge=min(lane,1.-lane);
        float px=min(.17,fwidth(lane));
        float line=1.-smoothstep(.004,.021+px,edge);
        float vein=aNoise(vec2(lane*11.,height*2.)+face.xz*8.);
        float band=smoothstep(.64,.74,vein);
        float rim=pow(max(0.,1.-abs(dot(face,normalize(cameraPosition-world)))),3.);
        float key=smoothstep(-.23,.6,dot(face,normalize(vec3(-.7,.85,.46))));
        float glint=smoothstep(.52,.59,height+.12*lane+.074*vein);
        vec3 root=dye.r>.5?vec3(.096,.023,.013):vec3(.009,.027,.082);
        vec3 tint=mix(root,dye,smoothstep(.09,.88,height)*(.44+.25*glint));
        vec3 body=tint*(.31+.64*key+.19*band);
        body+=dye*(.22*rim+.23*line+.17*key)*smoothstep(.0,.64,height);
        body+=mix(vec3(.21,.29,.39),dye,.34)*smoothstep(.82,.97,height)*(.34+.66*key);
        gl_FragColor=vec4(air(body,world),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

type Floor = (z:number) => number;

/** Lay each course between two real stations on the walking surface.
 * The grade changes exactly at -34 and -38. The bed closes all mortar joints. */
export function* addDawnHall(group:THREE.Group, floor:Floor, low:boolean,
  cliff:THREE.Material, sockets:THREE.Vector3[]) {
  const stone=new CrossingStone(floor);
  const slate=['#647685','#687d8b','#718892','#526777','#667983'];
  const chert=['#a29d8b','#a29e94','#95a2a0','#939fa7'];
  let row=0;
  function* field(a:number,b:number,rows:number,half:number,pitch:number) {
    stone.block(0,half*2,a,b,-1.61,-.016,'#323b49');
    for(let i=0;i<rows;i++,row++){
      if(i%3===0)yield;
      const z0=THREE.MathUtils.lerp(a,b,i/rows), z1=THREE.MathUtils.lerp(a,b,(i+1)/rows);
      const cuts=[-half,-1.51,-1.28,1.28,1.51,half];
      for(let x=1.51+pitch*(row%2?.5:1);x<half-.34;x+=pitch)cuts.push(-x,x);
      cuts.sort((a,b)=>a-b);
      for(let j=1;j<cuts.length;j++){
        const w=cuts[j]-cuts[j-1],x=(cuts[j]+cuts[j-1])*.5;
        const rail=Math.abs(x)<1.51 && x!==0;
        const colour=rail?(row%4===0?'#c6a464':'#716043'):x===0?chert[row%4]:slate[(row*7+j*3)%5];
        stone.block(x,w-.012,z0+.006,z1-.006,-.115,rail?.016:.009,colour,rail?.011:.019);
      }
    }
  }
  yield* field(22,54,26,5.67,1.56);
  yield* field(-3.5,-2,2,5.72,1.78);
  yield* field(-34,-3.5,23,19.62,2.14);
  yield* field(-38,-34,4,19.62,2.14);
  yield* field(-57.6,-38,16,19.62,2.14);

  // The stone returns at the two banks conceal the open ends of the vaults.
  for(const z of [-2.87,22.87]){
    yield;
    stone.block(0,11.34,z-.46,z+.46,-5.3,-.52,'#405365');
    for(const s of [-1,1]){
      for(let j=0;j<4;j++){
        stone.block(s*5.78,1.05,z-.75,z+.75,j*.55-2.3,j*.55-1.76,'#627885',.034);
      }
      const x=s*5.66;
      stone.block(x,1.12,z-.58,z+.58,-.34,.25,'#485362',.03);
      stone.block(x,.91,z-.5,z+.5,.23,1.08,'#71838a',.033);
      stone.block(x,1.1,z-.55,z+.55,1.06,1.27,'#bbb198',.042);
    }
  }
  // The tunnel discharges between a pair of stepped retaining walls. The
  // doorway stays clear of the obstacle at z=26 and the walking shoulder.
  for(const side of [-1,1]){
    yield;
    for(const z of [34.4,39.6,44.8,50]){
      const x=side*5.69;
      stone.block(x,1.19,z-.89,z+.89,-.8,.59,'#43515d',.042);
      stone.block(x,1.08,z-.78,z+.78,.56,1.16,'#847764',.035);
      stone.block(x,.9,z-.67,z+.67,1.14,2.67,'#717981',.019);
      stone.block(x,1.09,z-.74,z+.74,2.64,2.95,'#a79777',.033);
    }
    for(let i=0;i<6;i++){
      const x=side*(6.82+2.42*i), rise=8.14+i*.53;
      stone.block(x,2.46,22.45,25.34,-4.91,rise,'#414e5c',.059,false);
      for(let j=0;j<9;j++){
        const depth=1.17+.23*Math.cos(j*.78+i);
        stone.block(x,2.34,22.54-depth,22.64,j*1.24-3.61,j*1.24-2.39,
          slate[(i+j)%5],.035,false);
      }
      stone.block(x,2.48,21.08,23.28,7.46,7.94,'#637784',.052,false);
    }
    for(const z of [-9,-26,-42]){
      const x=side*19.53;
      stone.block(x,1.35,z-1.56,z+1.56,-1,1.38,'#647788',.05);
    }
  }
  // Free-standing piers carry the broken collar around the crystal seam.
  for(const s of [-1,1]){
    for(let j=0;j<4;j++){
      const x=s*(4.42+3.86*j), z=-56.63, h=[6.6,4.64,7.18,3.6][j];
      stone.block(x,2.73,z-.97,z+.97,-.04,.48,'#526472',.07);
      for(let k=0;k<6;k++){
        stone.block(x,1.64,z-.73,z+.73,.46+k*h/6,.46+(k+1)*h/6,'#83959c',.029);
      }
      stone.block(x,2.04,z-.92,z+.92,h+.41,h+.73,'#a6a392',.045);
      stone.block(x,2.36,z-.98,z+.98,h+.69,h+.93,'#546979',.041);
    }
  }
  yield;
  const flags=stone.build(low,[]);
  flags.name='dawn-floor-court';
  illuminatePassage(flags.material,sockets);
  group.add(flags);
  yield;

  const arch=createCutStone('#748899','arch');
  const crown=pointedArch(4.42,1.12,1.52,arch);
  crown.position.set(0,8.24,-56.63);
  const entrance=pointedArch(5.72,1.12,1.66,arch);
  entrance.position.set(0,7.38,22.46);
  group.add(crown,entrance);

  yield;
  const crystal=mineral(true),honey=mineral(false);
  const trim=createJoinery('#b68e56','bronze');
  const pieces=new Map<THREE.Material,THREE.BufferGeometry[]>();
  function put(mat:THREE.Material,g:THREE.BufferGeometry,x:number,y:number,z:number,tilt=0){
    if(mat===trim)markJoinery(g,x+z);
    g.rotateZ(tilt).translate(x,y,z);
    const list=pieces.get(mat)??[];
    list.push(g.index?g.toNonIndexed():g);
    if(g.index)g.dispose();
    pieces.set(mat,list);
  }

  // A split mineral vein frames the return lane. Slender hexagonal shafts
  // terminate in a separate, asymmetrically chipped point.
  function spire(x:number,y:number,z:number,h:number,r:number,t:number,mat:THREE.Material){
    const p:number[]=[],uv:number[]=[];
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3,b=(i+1)*Math.PI/3;
      const rim=(theta:number,top:boolean)=>{
        const radius=r*(top?.78:1);
        return [radius*Math.sin(theta),top?h*(.72+.064*Math.cos(theta)):0,radius*Math.cos(theta)];
      };
      const l=rim(a,false),q=rim(b,false),u=rim(a,true),v=rim(b,true);
      p.push(...l,...q,...u,...u,...q,...v,...u,...v,r*.34,h,.07*r);
      uv.push(0,0,1,0,0,.74,0,.74,1,0,1,.74,0,.74,1,.74,.5,1);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();
    put(mat,g,x,y,z,t);
  }
  try {
    yield* caveSeams(put,spire,cliff,crystal,honey);
    // Ledges form the spring and catch the small side falls on both banks.
    for(const s of [-1,1]){
      for(let i=-2;i<=2;i++){
        const z=10+1.56*i;
        put(cliff,new THREE.DodecahedronGeometry(1).scale(2.3,2.24,1.64),s*21.64,16.08,z,.06*i);
        put(cliff,new THREE.DodecahedronGeometry(1).scale(3.3,3.21,1.9),s*20,-5.94,z,.31*i);
      }
      for(let i=0;i<7;i++){
        yield;
        const x=s*(7.65+2.37*i);
        const h=6+2.64*Math.cos(i*2.48);
        put(cliff,new THREE.DodecahedronGeometry(1).scale(3.24,h,3.1),x,9.82,25.18);
        for(let j=0;j<3;j++)spire(x+.54*j,7.91,22.49,2.61+2.3*Math.sin(j*2.8+i),.41,.17*(j-1),crystal);
      }
    }
    // The stepped collar follows the same pair of circles as the vault.
    // Its radius is measured from the centre of each arch segment.
    for(const side of [-1,1]){
      for(const r of [8.02,8.83]){
        const arc=new THREE.TorusGeometry(r,.071,6,28,Math.acos(2.17/r));
        if(side<0)arc.rotateY(Math.PI);
        put(trim,arc,-side*2.17,5.98,-3.77);
      }
      for(const h of [.96,5.39,5.91]){
        put(trim,new THREE.CylinderGeometry(h===.96?.86:.79,h===.96?.84:.81,.137,16),
          side*6.2,h,-4.5);
      }
      for(let i=0;i<5;i++){
        const a=.135+i*.263;
        put(trim,new THREE.OctahedronGeometry(1).scale(.103,.236,.116).rotateZ(side*(a-Math.PI/2)),
          side*(8.37*Math.cos(a)-2.17),5.98+8.37*Math.sin(a),-3.77);
      }
    }
    put(trim,new THREE.TorusGeometry(.83,.105,6,8).scale(.82,1.32,1),0,13.96,-3.61);
    put(crystal,new THREE.OctahedronGeometry(1).scale(.43,.86,.37),0,13.96,-3.58);
    // Each bronze ring is seated on a channel of fitted slate. Thin facets
    // of moonstone radiate away from the actual guardian's resting place.
    const daisZ=-45.5;
    for(const r of [3.81,6.42,6.75]){
      yield;
      put(trim,new THREE.TorusGeometry(r,.049,6,88).rotateX(Math.PI/2),0,.733,daisZ);
    }
    for(let i=0;i<28;i++){
      const a=i*Math.PI/14, odd=i%2;
      const tooth=new THREE.OctahedronGeometry(1).scale(odd?.15:.37,.026,odd?.71:1.21).rotateY(a);
      put(odd?trim:crystal,tooth,5.11*Math.sin(a),.76,daisZ+5.11*Math.cos(a));
    }
    for(const [m,parts] of pieces){
      yield;
      const mesh=new THREE.Mesh(mergeGeometries(parts),m);
      mesh.name='dawn-crystal-apse';
      group.add(mesh);
      for(const g of parts)g.dispose();
      parts.length=0;
    }
  } finally {
    for(const parts of pieces.values())for(const g of parts)g.dispose();
    // Only materials not yet attached to a merged piece remain ours.
    for(const mat of [crystal,honey,trim])if(!pieces.has(mat)||pieces.get(mat)!.length)mat.dispose();
  }
}
