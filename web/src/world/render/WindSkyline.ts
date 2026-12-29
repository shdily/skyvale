import * as THREE from 'three';
import {DISCS, SPANS, deckHeight} from '../graph/windReach';
import {AIR, painterlyAir} from './painterly/air';

const turn=Math.PI*2;
type Cell=readonly [number,number,number,number,number,number,number,number];

// The cage only bounds the rays. Its facets never supply normals or alpha.
// Back faces remain visible inside the cloud and provide one exit per ray.
// A shared instance format keeps the valley streamers and the falls together.
const fields=/* glsl */ `
  varying vec3 vRay;
  varying vec2 vExit;
  flat varying vec2 vOrigin;
  flat varying vec3 vLocalEye;
  flat varying vec4 vScale;
  flat varying float vSeed;
`;
const vertex=/* glsl */ `
  ${fields}
  uniform vec2 uCloudDrift;
  attribute vec4 site;
  attribute vec4 axes;
  void main() {
    vec3 center=(modelMatrix*vec4(site.xyz,1.)).xyz;
    float travelled=dot(uCloudDrift,vec2(.8660254,.5));
    float phase=site.w+dot(center.xz,vec2(.048,.0275));
    vec2 shift=vec2(0.);
    if(axes.w>.5){
      float front=.083*center.y-.26*(phase-.36*travelled);
      vec2 slip=vec2(1.7*sin(front),.55*cos(.37*(phase-.36*travelled)));
      shift=mat2(.8660254,.5,-.5,.8660254)*slip;
    }else if(axes.w<.2){
      // The old limit was 28 m to either side. The shorter transverse
      // wave keeps a filament from retracing the same arc in both winds.
      shift=vec2(27.6*sin(.046*site.w*travelled),3.6*sin(.068*travelled+phase));
    }
    center+=vec3(shift.x,0.,shift.y);
    vSeed=phase;
    vScale=vec4(1./axes.xyz,axes.w);
    vLocalEye=(cameraPosition-center)*vScale.xyz;
    vec3 p=center+position*axes.xyz;
    vRay=p-cameraPosition;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    vExit=gl_Position.zw;
    vOrigin=projectionMatrix[3].zw;
  }
`;
const fragment=/* glsl */ `
  ${AIR}
  ${fields}
  void main() {
    // Intersect in a unit ellipsoid. Distances remain in world metres.
    float distanceM=max(.001,length(vRay));
    vec3 ray=vRay/distanceM;
    vec3 stepLocal=ray*vScale.xyz;
    float inverseA=1./dot(stepLocal,stepLocal);
    float middle=-dot(vLocalEye,stepLocal)*inverseA;
    vec3 nearest=vLocalEye+middle*stepLocal;
    float q=1.-dot(nearest,nearest);
    if(q<=0.) discard;
    // The broad humid pockets and the small wisps advect in one
    // continuous field. Sample beyond the near surface, never the cage.
    float radius=sqrt(q*inverseA);
    float sampleAt=max(.72,middle-.57*radius);
    vec3 site=cameraPosition+ray*sampleAt;
    vec2 flow=site.xz+site.y*vec2(.51,-.67)-.68*uCloudDrift;
    float roll=aNoise(flow*.164+.38*vSeed);
    float fringe=aNoise(flow*vec2(.55,.79)+vec2(1.5,-1.1)*roll);
    float water=q-.285*(1.-roll)-.108*(1.-fringe);
    if(water<=0.) discard;
    float halfPath=sqrt(water*inverseA);
    float enter=max(.72,middle-halfPath);
    float path=middle+halfPath-enter;
    if(path<=0.) discard;

    // Test the cloud entry against the opaque world, including the
    // off-axis projection of the lake. Never write a shell to depth.
    vec2 clip=mix(vOrigin,vExit,enter/distanceM);
    gl_FragDepth=.5+.5*clip.x/max(.0001,clip.y);

    // Integrate a soft mixing layer and a denser core. Short, tangential
    // chords and the last metre of a fly-through fade continuously.
    float core=smoothstep(0.,.30,water);
    float body=1.-exp2(-.349*path*core*(.72+.58*roll));
    float proximity=smoothstep(.025,.95,dot(vLocalEye,vLocalEye));
    float alpha=body*vScale.w*(.125+.875*proximity);
    if(vScale.w<.5) alpha*=.17+.83*roll*fringe;

    vec3 entry=vLocalEye+stepLocal*enter;
    // At the centre the gradient tends to zero, avoiding a normal flip
    // when the camera crosses the centre of a lobe.
    vec3 gradient=entry*vScale.xyz;
    vec3 normal=gradient*inversesqrt(dot(gradient,gradient)+.000025);
    vec3 sun=uSun*vScale.xyz;
    float shade=max(0.,-dot(entry,sun))/dot(sun,sun);
    float beam=exp2(-.23*shade);
    float facing=dot(normal,uSun);
    float light=clamp(.40+.30*normal.y+.29*facing+.24*(roll-.5)+.12*(fringe-.5),0.,1.);
    vec3 ambient=cloudSky()*(.59+.42*light);
    vec3 direct=cloudSun()*(.10+.62*light)*(.3+.7*beam);
    float forward=pow(max(0.,dot(ray,uSun)),8.);
    float silver=forward*exp2(-.29*path-.18*shade);
    vec3 colour=ambient+direct+.74*silver*cloudSun();
    colour+=stormLight(site,normal);
    gl_FragColor=vec4(air(colour,site),alpha);
  }
`;

function cloudMesh(cells:Cell[],name:string) {
  // At detail 1 the nearest face is .934 radii from the centre. The
  // expanded hull therefore contains the entire analytic unit sphere.
  const hull=new THREE.IcosahedronGeometry(1.08,1);
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',hull.getAttribute('position'));
  hull.dispose();
  const origins=new Float32Array(cells.length*4),sizes=new Float32Array(cells.length*4);
  const box=new THREE.Box3();
  cells.forEach(([x,y,z,w,h,d,phase,opacity],i)=>{
    origins.set([x,y,z,phase],4*i);
    sizes.set([w,h,d,opacity],4*i);
    const drift=opacity<.2?28:2.1;
    const extent=new THREE.Vector3(1.08*w+drift,1.08*h,1.08*d+drift);
    const center=new THREE.Vector3(x,y,z);
    box.expandByPoint(center.clone().sub(extent));
    box.expandByPoint(center.add(extent));
  });
  geometry.setAttribute('site',new THREE.InstancedBufferAttribute(origins,4));
  geometry.setAttribute('axes',new THREE.InstancedBufferAttribute(sizes,4));
  geometry.instanceCount=cells.length;
  geometry.boundingBox=box.expandByScalar(.002); // Also enclose float32 instance rounding.
  geometry.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
  const material=new THREE.ShaderMaterial({
    vertexShader:vertex,fragmentShader:fragment,uniforms:{...painterlyAir().uniforms},
    transparent:true,depthWrite:false,side:THREE.BackSide,
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=name;
  return mesh;
}

/** Scalloped banks sit below the parapets. Air can be seen between the
 * lobes and under the high eastern bank from both sides of a crossing. */
export function lowerClouds() {
  const cells:Cell[]=[];
  let state=17773;
  const next=()=>{
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return state/4294967296;
  };
  function swell(x:number,y:number,z:number,w:number,h:number,d:number){
    // Include the largest lobe deformation and wind displacement. A bank
    // can graze the edge of a span even if its centre is far off the route.
    const reach=Math.max(w,d)*1.14+2.1;
    let ceiling=Infinity;
    for(const p of DISCS) {
      if(Math.hypot(x-p.x,z-p.z)<reach+p.r+1.2)ceiling=Math.min(ceiling,p.y-5);
    }
    for(const span of SPANS) {
      const dx=x-span.a.x,dz=z-span.a.z;
      const along=dx*span.ux+dz*span.uz, across=Math.abs(dx*span.uz-dz*span.ux);
      if(across>reach+span.half+1.2 || along<span.start-reach || along>span.end+reach) continue;
      ceiling=Math.min(ceiling,deckHeight(span,along-reach)-5);
    }
    y=Math.min(y,ceiling-h*1.06);
    // Match the old asymmetric floor (-.46 h) and summit (+h).
    cells.push([x,y+.27*h,z,1.11*w,.785*h,1.11*d,turn*next(),1]);
  }
  // The open sector looks back toward the real mountain pass.
  for(let i=0;i<17;i++){
    const a=(i-8)*.277;
    const r=96+next()*77;
    const x=198+Math.sin(a)*r,z=-245-Math.cos(a)*r;
    const y=44+next()*17;
    for(let k=0;k<7;k++){
      const t=k/6-.5;
      const peak=1-1.4*Math.abs(t);
      const drift=(next()-.5)*13;
      swell(x+Math.cos(a)*t*64+Math.sin(a)*drift,y+next()*6,
        z+Math.sin(a)*t*64-Math.cos(a)*drift,10+next()*12,
        (8+next()*21)*peak,11+next()*12);
    }
  }
  for(const [x,y,z,w] of [[216,46,-306,56],[158,48,-288,39],[248,57,-268,29],[131,53,-228,29],
    [174,53,-217,24],[229,43,-213,25],[205,49,-258,30]]){
    for(let i=0;i<8;i++){
      const a=i*2.4;
      swell(x+Math.sin(a)*w*(next()-.5),y+5*next(),z+Math.cos(a)*w*(next()-.5),
        5+w*.25*next(),4+8*next(),6+w*.19*next());
    }
  }
  return cloudMesh(cells,'windward-cloud-banks');
}

export function ridgeClouds(random:()=>number,falls:readonly THREE.Group[]){
  const cells:Cell[]=[];
  for(let i=0;i<9;i++){
    const x=-120+random()*720,y=42+random()*34,z=-258+random()*94;
    const w=68+random()*75,speed=.8+random()*1.4;
    cells.push([x,y,z,w*.55,w*.155,w*.265,speed,.10]);
  }
  for(const root of falls){
    const {x,y,z}=root.position,s=root.scale.x;
    cells.push([x,y-42*s,z+4*s,11*s,4.95*s,7*s,.04*x,.26]);
  }
  return cloudMesh(cells,'ridge-cloud-streamers');
}
