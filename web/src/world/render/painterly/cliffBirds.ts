import * as THREE from 'three';
import { painterlyAir } from './air';
import { shadowed } from './paint';

// Along-axis distance, centre height, lateral offset, half-width and depth.
// The head, keel, wrist, overlapping primaries and forked tail are closed
// volumes. Each species uses the same joints but its own feather pigments.
type Ring=[number,number,number,number,number];
type Plume=[string,string];
const pearl:Plume=['#d6f0ff','#fffae9'], ice:Plume=['#9ec7ec','#ecf5f4'];
const mantle:Plume=['#6591b6','#b2c6d1'], tips:Plume=['#2a4167','#33475a'];
const eye:Plume=['#101d34','#201e29'], bill:Plume=['#cc8542','#ffb336'];

export function cliffBird(compact:boolean) {
  const p:number[]=[], polar:number[]=[], coast:number[]=[], faces:number[]=[];
  const a=new THREE.Color(),b=new THREE.Color();
  function loft(rows:Ring[],sides:number,plume:Plume,part=0,side=0,base=1,tip=1){
    a.set(plume[0]);b.set(plume[1]);
    const first=p.length/3;
    function tri(i:number,j:number,k:number){
      if(side<=0)faces.push(i,k,j);else faces.push(i,j,k);
    }
    for(let j=0;j<rows.length;j++){
      const [t,y,x,w,h]=rows[j],pole=j===0||j===rows.length-1;
      const row=p.length/3;
      for(let i=0;i<(pole?1:sides);i++){
        const q=Math.PI*2*i/sides;
        const dx=x+w*Math.cos(q),dy=y+h*Math.sin(q);
        if(side)p.push(side*t,dy,dx);else p.push(dx,dy,t);
        const wash=(base+(tip-base)*j/(rows.length-1))*(1+.084*Math.sin(q));
        polar.push(a.r*wash,a.g*wash,a.b*wash,part);
        coast.push(b.r*wash,b.g*wash,b.b*wash);
      }
      if(j===0)continue;
      for(let i=0;i<sides;i++){
        const u=row+i,v=row+(i+1)%sides;
        if(pole)tri(row,v-sides,u-sides);
        else if(j===1)tri(first,u,v);
        else {tri(u-sides,u,v-sides);tri(u,v,v-sides);}
      }
    }
  }
  // A tapered breast and short neck keep a readable white underside.
  loft([[-.36,.026,0,0,0],[-.255,.027,0,.071,.064],[-.092,.011,0,.109,.096],
    [.086,0,0,.119,.111],[.19,.014,0,.092,.084],[.29,.057,0,.055,.057],[.331,.064,0,0,0]],
    compact?8:12,pearl,0,0,.65,1.06);
  loft([[.159,.051,0,0,0],[.212,.067,0,.064,.06],[.28,.087,0,.077,.071],
    [.331,.076,0,.057,.053],[.366,.067,0,0,0]],compact?7:10,ice,0,0,.83,1.12);
  loft([[.308,.062,0,0,0],[.334,.066,0,.043,.03],[.393,.061,0,.021,.018],
    [.432,.037,0,0,0]],compact?5:7,bill);
  for(const side of [-1,1]){
    const x=.067*side;
    loft([[.276,.098,x,0,0],[.292,.098,x,.012,.016],[.309,.098,x,0,0]],6,eye);
    // Narrow, swept wrists with a convex leading edge. The outer lobes
    // attach behind that spar so their gaps open naturally on an upstroke.
    loft([[.028,.022,.028,0,0],[.106,.036,.01,.15,.049],[.248,.049,.001,.162,.037],
      [.408,.055,.036,.143,.032],[.549,.066,.069,.113,.023],
      [.712,.064,.055,.072,.014],[.93,.032,-.012,0,0]],compact?6:8,mantle,1,side,.75,1.27);
    const count=compact?6:8;
    for(let i=0;i<count;i++){
      const t=i/(count-1),e=.66+.34*t,back=-.167+.196*t;
      const width=(compact?.063:.053)*(1-.27*t),start=.278+.255*t;
      loft([[start,.047,.021,0,0],[start+(e-start)*.35,.049,back*.57+.025,width,.017],
        [e-.092,.042-.027*(1-t),back+.029,width*.76,.011],
        [e-.024,.018-.041*(1-t),back+.009,width*.41,.007],
        [e,.011-.048*(1-t),back,0,0]],5,i>count-4?tips:i%2===0?ice:mantle,1,side,.81,1.11);
    }
    loft([[-.566,.043,.119*side,0,0],[-.517,.04,.092*side,.059,.01],
      [-.381,.034,.059*side,.068,.016],[-.205,.03,.031*side,.04,.022],
      [-.141,.031,0,0,0]],compact?5:6,tips,2,0,.9,1.38);
  }
  // A pinion with two light catches travels separately after the parting.
  loft([[-.228,0,0,0,0],[-.141,.014,.028,.045,.012],[.016,.035,.02,.058,.017],
    [.153,.066,-.016,.03,.01],[.207,.086,-.021,0,0]],5,['#97ecff','#ffd77e'],3);
  for(const sign of [-1,1])loft([[-.183,0,.108*sign,0,0],[-.102,.02,.108*sign,.019,.019],
    [-.021,.04,.108*sign,0,0]],4,['#eafcff','#fff0ab'],4);
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('kiteTone',new THREE.Float32BufferAttribute(polar,4));
  g.setAttribute('gullTone',new THREE.Float32BufferAttribute(coast,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  g.instanceCount=0;
  return g;
}

// A bird uses an orthonormal frame. The second joint trails the shoulder.
// Pass both rotations per bird rather than evaluating trigonometry per vertex.
const flight=/* glsl */`
  attribute vec4 kiteTone,birdAt,birdBeat,birdDrop;
  attribute vec3 gullTone,birdRight,birdUp,birdNose;
  vec2 birdTurn(vec2 p,vec2 cs) {
    return vec2(cs.x*p.x-cs.y*p.y,cs.y*p.x+cs.x*p.y);
  }
  vec3 birdVertex(vec3 point,inout vec3 axis) {
    float part=kiteTone.w;
    if(part>2.5) {
      #ifdef BIRD_DEPTH
        return birdAt.xyz;
      #else
        float life=birdDrop.w;
        float shine=4.*life*(1.-life);
        float a=8.*life+birdRight.z;
        point.xz=birdTurn(point.xz,vec2(cos(a),sin(a)));
        point.y+=part>3.5?.36*life:0.;
        return birdDrop.xyz+point*shine;
      #endif
    }
    if(part>.5 && part<1.5){
      float side=sign(point.x);
      point.x*=side;axis.x*=side;
      if(point.x>.48){
        point.xy=vec2(.48,.052)+birdTurn(point.xy-vec2(.48,.052),birdBeat.zw);
        axis.xy=birdTurn(axis.xy,birdBeat.zw);
      }
      point.xy=vec2(.062,.028)+birdTurn(point.xy-vec2(.062,.028),birdBeat.xy);
      axis.xy=birdTurn(axis.xy,birdBeat.xy);
      point.x*=side;axis.x*=side;
    }
    if(part>1.5 && birdAt.w<0.)point.z*=.86;
    mat3 frame=mat3(birdRight,birdUp,birdNose);
    axis=frame*axis;
    return birdAt.xyz+frame*point*abs(birdAt.w);
  }
`;
const varying='varying vec3 birdWorld,birdNormal,birdInk; varying float birdLight;';
export function cliffBirdPaint(){
  return shadowed(painterlyAir(),{
    key:'cliff-flock', vertexPars:flight+varying,
    vertex:`
      vec3 birdAxis=normal;
      vec3 transformed=birdVertex(position,birdAxis);
      birdWorld=transformed;
      birdNormal=birdAxis;
      birdInk=birdAt.w>0.?kiteTone.xyz:gullTone;
      birdLight=step(2.5,kiteTone.w);
    `,
    fragmentPars:varying,
    fragment:`
      vec3 n=normalize(birdNormal);
      float sun=smoothstep(-.29,.76,dot(n,uSun))*sunReach();
      float rim=1.-abs(dot(n,normalize(cameraPosition-birdWorld)));
      vec3 hue=lit(birdInk,sun,.81+.16*n.y)+birdInk*stormLight(birdWorld,n);
      hue+=cloudSky()*birdInk*(.125+.18*rim*rim);
      hue+=birdLight*(birdInk*1.54+vec3(.27,.25,.20));
      gl_FragColor=vec4(air(hue,birdWorld),1.);
    `,
  });
}

export function cliffBirdDepth() {
  const m=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide});
  m.customProgramCacheKey=()=>'cliff-flock-depth';
  m.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('void main() {','#define BIRD_DEPTH\n'+flight+'\nvoid main() {')
      .replace('#include <begin_vertex>','vec3 birdAxis=normal;vec3 transformed=birdVertex(position,birdAxis);');
  };
  return m;
}
