import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROTTO_HALF_WIDTH as half, GROTTO_RADIUS as radius, GROTTO_ZONE, GROTTO_DEPTHS } from './painterly/reflectedPool';
import { markJoinery } from './painterly/joinery';
import { createCutStone } from './painterly/cutStone';

function outline(depth: number, inset: number) {
  const points: THREE.Vector2[]=[];
  for(let i=0;i<4;i++){
    const x=(i===0||i===3?1:-1)*(half-radius);
    const z=(i<2?1:-1)*(depth-radius);
    for(let j=0;j<=6;j++){
      const a=(i+j/6)*Math.PI/2;
      points.push(new THREE.Vector2(x+Math.cos(a)*(radius-inset),z+Math.sin(a)*(radius-inset)));
    }
  }
  return new THREE.Shape(points);
}

/** The outer coping and piers stop outside the flyable gaps. Bench and
 * garden beds sit on the two shoulders outside the 33 m walking width. */
export function grottoQuay(group: THREE.Group, index:number, center:number, h:number,
  wall:THREE.Material, deck:THREE.Material, trim:THREE.Material) {
  const depth=GROTTO_DEPTHS[index];
  const skin=new THREE.ShapeGeometry(outline(depth,0)).rotateX(-Math.PI/2);
  const surface=new THREE.Mesh(skin,deck);
  surface.name='grotto-paving';
  surface.position.set(0,h,center);
  group.add(surface);

  const walls:THREE.BufferGeometry[]=[],edges:THREE.BufferGeometry[]=[];
  function course(inset:number,bottom:number,top:number) {
    const geo=new THREE.ExtrudeGeometry(outline(depth,inset),{depth:top-bottom,bevelEnabled:false});
    geo.rotateX(-Math.PI/2).translate(0,h+bottom,center);
    walls.push(geo);
  }
  course(.12,-4,-.26);
  course(.02,-.68,-.43);
  course(.04,-3.21,-2.79);
  course(0,-.39,-.008);
  function block(parts:THREE.BufferGeometry[],x:number,y:number,z:number,w:number,height:number,d:number,angle=0) {
    const geo=new THREE.BoxGeometry(w,height,d);
    parts.push(geo.rotateY(angle).translate(x,h+y,center+z).toNonIndexed());
    geo.dispose();
  }
  for(const side of [-1,1]){
    const span=2*(half-radius);
    for(let j=0;j<24;j++) {
      const x=span*((j+.5)/24-.5);
      block(edges,x,-.165,side*(depth-.035),span/24-.016,.36,.32);
    }
    for(let i=-2;i<=2;i++){
      const x=i*6.64,z=side*(depth+.075);
      block(walls,x,-1.89,z,.86,3.02,.47);
      block(edges,x,-.59,z,1.06,.34,.68);
      block(edges,x,-.89,z,.97,.25,.55);
      block(edges,x,-2.54,z,1.16,.36,.73);
    }
    for(let i=0;i<18;i++){
      const pitch=2*(depth-radius)/18;
      block(edges,side*(half-.24),.078,-depth+radius+(i+.5)*pitch,.62,.26,pitch-.02);
    }
    for(const end of [-1,1])for(let j=0;j<6;j++){
      const a=(j+.5)*Math.PI/12;
      block(edges,side*(half-radius+radius*Math.cos(a)),-.13,end*(depth-radius+radius*Math.sin(a)),
        .35,.32,.37,-side*end*a);
    }
  }
  for(const [geos,paint] of [[walls,wall],[edges,trim]] as const) {
    const mesh=new THREE.Mesh(mergeGeometries(geos),paint);
    mesh.name='grotto-quay';
    group.add(mesh);
    for(const g of geos)g.dispose();
  }
}

/** Follow the hand-laid edges in world units. Warm and cool pools of
 * reflected colour are confined to the six real lantern feet. */
export function createGardenStone() {
  const mat=createCutStone('#91a7a3','flags');
  const compile=mat.onBeforeCompile;
  mat.customProgramCacheKey=()=> 'grotto-wet-paving';
  mat.onBeforeCompile=(shader,r)=>{
    compile.call(mat,shader,r);
    shader.fragmentShader=shader.fragmentShader.replace('void main()',GROTTO_ZONE+'\nvoid main()').replace('float sun = smoothstep',`
      vec2 q=vWorld.xz;
      vec4 zone=gardenZone(q.y);
      float z=zone.x,depth=zone.y;
      float wet=1.-smoothstep(0.3,3.8,depth-abs(q.y-z));
      float runoff=smoothstep(40.,49.,q.y);
      vec2 p=vec2(abs(q.x), q.y);
      vec2 centre=zone.zw;
      float lampDistance=length(p-centre);
      float track=abs(p.x-7.15);
      float border=min(track,abs(depth-abs(q.y-z)-.79));
      float aaEdge=min(.16,fwidth(border)+.005);
      float ribbon=1.-smoothstep(.22-aaEdge,.22+aaEdge,border);
      float thread=1.-smoothstep(.02,.044+aaEdge,abs(border-.165));
      float rough=aNoise(q*vec2(1.3,.83))*.58+aNoise(q*3.7)*.42;
      pigment*=.84+.25*rough;
      pigment=mix(pigment,pigment*vec3(.26,.51,.59),ribbon);
      pigment=mix(pigment,vec3(.53,.345,.13),thread*.72);
      float damp=clamp(wet*.7+runoff*.8+.52*smoothstep(.43,.72,rough),0.,1.);
      pigment*=mix(vec3(1.),vec3(.54,.73,.78),damp);
      float sun = smoothstep`).replace('gl_FragColor = vec4(air(cStone',`
      vec3 viewDir=normalize(cameraPosition-vWorld);
      vec3 toLamp=vec3(sign(q.x)*centre.x-q.x,2.34,centre.y-q.y);
      vec3 lightDye=q.x<0.?vec3(.07,.91,.87):vec3(1.,.49,.11);
      float gleam=pow(max(dot(reflect(-normalize(toLamp),n),viewDir),0.),18.);
      float glint=damp*gleam*smoothstep(.16,.62,rough);
      cStone+=lightDye*(.19+.56*glint)/(1.+.43*lampDistance*lampDistance);
      cStone+=damp*vec3(.028,.084,.106)*pow(1.-max(viewDir.y,0.),2.);
      gl_FragColor = vec4(air(cStone`);
  };
  return mat;
}

/** A chalice with overlapping hammered petals, not a hovering lens. */
export function lotusCage(paint:THREE.Material) {
  const parts:THREE.BufferGeometry[]=[];
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4;
    const g=new THREE.SphereGeometry(1,8,6);
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const v=p.getY(i);
      p.setXYZ(i,p.getX(i)*(.135-.057*v),v*.25,p.getZ(i)*.047+.04*v*v);
    }
    g.computeVertexNormals();
    markJoinery(g,k+.2);
    parts.push(g.rotateX(.56).translate(0,.175,.345).rotateY(a));
  }
  for(const y of [0,-.18]) {
    const g=new THREE.TorusGeometry(y===0?.406:.293,.036,6,24);
    markJoinery(g,1.2-y);
    parts.push(g.rotateX(Math.PI/2).translate(0,y,0));
  }
  const mesh=new THREE.Mesh(mergeGeometries(parts),paint);
  for(const g of parts)g.dispose();
  return mesh;
}

/** The fan behind the arena repeats the lamp petals. All piers stand
 * beyond the last walkable row, outside both the duel and the return gate. */
export function gardenApse(group:THREE.Group,wall:THREE.Material,trim:THREE.Material,bronze:THREE.Material,glass:THREE.Material){
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  function place(m:THREE.Material,g:THREE.BufferGeometry,x:number,y:number,z:number,a=0) {
    if(m===bronze)markJoinery(g,2.1+x);
    const list=batches.get(m)??[];
    g.rotateZ(a).translate(x,y,z);
    list.push(g.index?g.toNonIndexed():g);
    if(g.index)g.dispose();
    batches.set(m,list);
  }
  const center=5.85,r=6.17;
  for(const side of [-1,1]){
    for(let i=0;i<6;i++)place(wall,new THREE.BoxGeometry(1.34,1.39,1.8),side*r,center-.7-i*1.4,-57.36);
    for(const y of [.65,1.1,center-.53,center-.12]){
      place(trim,new THREE.BoxGeometry(1.86,.37,2.17),side*r,y,-57.36);
    }
    place(bronze,new THREE.BoxGeometry(.16,3.82,.15),side*r,3.2,-56.44);
  }
  // Annular wedges keep both mortar beds radial.
  for(let i=0;i<21;i++){
    const a=(i+.5)*Math.PI/21;
    const g=new THREE.BoxGeometry(1.4,1,1.85);
    const p=g.attributes.position;
    for(let j=0;j<p.count;j++){
      const d=p.getX(j)+r;
      p.setXY(j,d,Math.sign(p.getY(j))*(Math.tan(Math.PI/42)*d-.018));
    }
    g.computeVertexNormals();
    place(i%5===0?trim:wall,g,0,center,-57.36,a);
  }
  for(const radius of [5.55,6.72]){
    place(bronze,new THREE.TorusGeometry(radius,.094,8,48,Math.PI),0,center,-56.43);
  }
  place(bronze,new THREE.TorusGeometry(1.33,.15,8,40),0,center,-57.22);
  for(let i=-4;i<=4;i++){
    const a=i*.348;
    const len=4.16-.23*Math.abs(i);
    const petal=new THREE.OctahedronGeometry(1).scale(.45,len*.5,.22).translate(0,1.17+len*.5,0);
    place(i%2?bronze:glass,petal,0,center,-57.22,a);
  }
  for(const [m,list] of batches){
    const mesh=new THREE.Mesh(mergeGeometries(list),m);
    mesh.name='garden-apse';
    group.add(mesh);
    list.forEach(g=>g.dispose());
  }
}
