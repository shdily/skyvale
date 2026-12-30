import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Surface, loop, type P } from './pinkStalls';

const gold=0xf5be4f, light=0xfff0a6, pearl=0xfffbf4;
const rose=0xff5c8a, coral=0xffb8cf, ruby=0xd9265c, sea=0x58d4ff;
const blue=0x2c6ce8, silk=0xfff7ec;
const marine=0x1e4bb8, velvet=0x3578f2, sky=0x66b2ff;
const satin=0xfffaf2;
const ice=0xc4e8ff, iris=0x295fd6;
const skinLight=0xefd0ae, skinMid=0xddb690, skinShade=0xc59a74;
const { sin, cos, PI } = Math;
const { clamp, smoothstep: smooth, lerp } = THREE.MathUtils;
const circle = (a: number, r: number, y: number): P => [r*sin(a), y, r*cos(a)];

// Adult prince skeleton indices in normalized standing height (0 = floor, 1 = scalp top).
export const P_HIPS = 0, P_CHEST = 1, P_HEAD = 2;
export const P_ARM_L = 3, P_ELBOW_L = 4, P_WRIST_L = 5;
export const P_ARM_R = 6, P_ELBOW_R = 7, P_WRIST_R = 8;
export const P_THIGH_L = 9, P_KNEE_L = 10, P_ANKLE_L = 11;
export const P_THIGH_R = 12, P_KNEE_R = 13, P_ANKLE_R = 14;
export const P_CAPE = 15, P_TAILS = 16, P_BONES = 17;

// Anatomically proportioned adult male (~6.7 heads tall, slender natural stance).
// Ankles sit at x = ±0.040 (approx 19 cm apart at 2.38 m) instead of a wide A-pose.
export const PRINCE_REST: readonly (readonly [number, number, number])[] = [
  [0, 0.525, 0],           // 0  hips
  [0, 0.642, 0],           // 1  chest
  [0, 0.850, 0],           // 2  head (true pointed chin at 0.850, ~2.6 cm balanced neck above 0.839 collar)
  [-0.095, 0.788, -0.004], // 3  arm_l
  [-0.106, 0.642, -0.007], // 4  elbow_l
  [-0.109, 0.504, 0.006],  // 5  wrist_l
  [0.095, 0.788, -0.004],  // 6  arm_r
  [0.106, 0.642, -0.007],  // 7  elbow_r
  [0.109, 0.504, 0.006],   // 8  wrist_r
  [-0.041, 0.514, 0],      // 9  thigh_l
  [-0.039, 0.275, 0.004],  // 10 knee_l
  [-0.041, 0.047, -0.009], // 11 ankle_l
  [0.041, 0.514, 0],       // 12 thigh_r
  [0.039, 0.275, 0.004],   // 13 knee_r
  [0.041, 0.047, -0.009],  // 14 ankle_r
  [0, 0.806, -0.046],      // 15 cape
  [0, 0.606, 0],           // 16 tails
];

// The band has unit radius. The sculpt and the palm constraints use the
// same two solid gold handles, just forward of the ears.
export function crownGrip(side: number, out: THREE.Vector3) {
  return out.set(side*1.04, .079, .245);
}

// Inside of the glove, measured from the wrist in units of body height.
export const palmDepth = .031, thumbOffset = .0135;

// Vector-crisp anime prince facial clarity pass (runs in linear RGB right before tonemapping on the
// Prince's head mesh only). Eliminates 54x54px KTX2 ETC1S face blur by sharpening map sampling
// and rendering resolution-independent sapphire irises, lashes, brows, nose accent, and gentle smile
// anchored rigidly in Reef's exact 3D bind-space coordinates (_sv_pface).
const princeFaceGlsl = /* glsl */ `
varying vec4 vPrinceFace;
float pfOval(vec2 v, vec2 r) {
  vec2 q = v / r;
  float w = clamp(1. - dot(q, q), 0., 1.);
  return w * w * (3. - 2. * w);
}
vec3 princeFaceClarity(vec3 shaded, vec3 albedo, vec3 n, vec3 eyeDir, vec3 lightEnv, float moon) {
  float mask = smoothstep(.04, .92, vPrinceFace.z);
  if (mask < .002) return shaded;
  vec2 p = vPrinceFace.xy;
  float px = clamp(max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), .004, .035);
  vec2 side = vec2(abs(p.x), p.y);
  // e.x > 0 is toward outer temple, e.x < 0 is toward nose bridge.
  vec2 e = side - vec2(.50, .00);
  float eyeZone = smoothstep(.04, .85, vPrinceFace.w);

  // Ambient lighting factor so enhanced features integrate naturally under ballroom/courtyard lights.
  vec3 lit = clamp(lightEnv, vec3(.38), vec3(1.55));
  float faceFacing = clamp(dot(n, eyeDir), 0., 1.);

  // 1. Clean warm skin denoise: gently smooths KTX2 ETC1S block blotches on cheeks/chin/forehead
  //    while keeping natural 3D face curvature and leaving hair strands untouched.
  float skinHue = smoothstep(.18, .48, albedo.r) * smoothstep(.08, .28, albedo.g) * (1. - smoothstep(.12, .28, albedo.b - albedo.r));
  float eyeHalo = eyeZone * pfOval(e, vec2(.28, .23));
  float softSkin = mask * skinHue * (1. - smoothstep(.10, .65, eyeHalo));
  vec3 idealSkin = vec3(.74, .50, .34) * (lit * (.74 + .18 * faceFacing) + vec3(.06, .045, .035) * (1. - .4 * moon));
  vec3 res = mix(shaded, mix(shaded, idealSkin, .36), softSkin);
  // Subtle warm rosy cheek life & crisp nose bridge/tip highlight.
  float cheek = pfOval(side - vec2(.52, -.28), vec2(.26, .14)) * softSkin;
  res += vec3(.055, -.018, -.010) * cheek * (1. - .45 * moon);
  float noseBridge = pfOval(p - vec2(0., -.27), vec2(.032, .088)) * mask * skinHue;
  res += vec3(.065, .052, .040) * noseBridge * faceFacing;
  float noseTip = pfOval(p - vec2(.006, -.385), vec2(.038, .022)) * mask * skinHue;
  res = mix(res, res * vec3(.80, .72, .68), .52 * noseTip);

  // 2. Crisp masculine gentle smile & subtle lower-lip contour at y = -0.595.
  float mCurve = p.y + .595 - .022 * clamp((p.x / .132) * (p.x / .132), 0., 1.6);
  float mSpan = 1. - smoothstep(.085, .136, abs(p.x));
  float mLine = mSpan * (1. - smoothstep(.006, .016 + .7 * px, abs(mCurve)));
  float mTint = mSpan * pfOval(vec2(p.x, mCurve + .006), vec2(.135, .034));
  float mUnder = (1. - smoothstep(.045, .095, abs(p.x))) * pfOval(vec2(p.x, mCurve + .046), vec2(.080, .018));
  res = mix(res, res * vec3(1.02, .80, .76) + vec3(.025, .006, .005), .45 * mTint * mask * skinHue);
  res = mix(res, vec3(.24, .095, .082) * lit, .78 * mLine * mask);
  res = mix(res, res * vec3(.82, .75, .72), .38 * mUnder * mask * skinHue);

  // 3. Crisp chestnut-brown masculine eyebrows above the eyes (y ~ +0.242).
  float bY = e.y - (.242 + .026 * e.x - .52 * e.x * e.x);
  float bSpan = (1. - smoothstep(.14, .225, abs(e.x - .01)));
  float bThick = mix(.024, .014, smoothstep(.04, .21, abs(e.x)));
  float brow = bSpan * (1. - smoothstep(bThick * .45, bThick + .8 * px, abs(bY))) * mask * eyeZone * skinHue;
  vec3 browCol = vec3(.095, .040, .022) * lit;
  res = mix(res, browCol, .82 * brow);

  // 4. Razor-sharp royal sapphire anime eyes inside the exact almond eye socket.
  if (eyeZone > .002) {
    float topArc = .142 + .032 * e.x - 1.38 * e.x * e.x;
    float botArc = -.132 + .018 * e.x + 1.02 * e.x * e.x;
    float openH = max(.001, topArc - botArc);
    float inTop = 1. - smoothstep(topArc - .6 * px, topArc + .6 * px, e.y);
    float inBot = smoothstep(botArc - .6 * px, botArc + .6 * px, e.y);
    float inX = 1. - smoothstep(.195, .232, abs(e.x - .005));
    float aperture = inTop * inBot * inX * smoothstep(.012, .055, openH);

    // Sclera with delicate upper-eyelid cast shadow for realistic 3D depth.
    float topShadow = smoothstep(topArc - .065, topArc - .005, e.y);
    vec3 sclera = mix(vec3(.82, .85, .90), vec3(.58, .63, .74), .48 * topShadow) * lit;

    // Multi-layered sapphire iris + dark limbal ring + deep navy pupil + lower sky glow.
    vec2 ic = (e - vec2(-.004, .004)) / vec2(.142, .142);
    float r = length(ic);
    float inIris = 1. - smoothstep(.96 - .7 * px / .142, 1.02 + .7 * px / .142, r);
    float limbal = smoothstep(.76, .96, r);
    float upperShade = smoothstep(-.05, .62, ic.y);
    float lowerGlow = (1. - smoothstep(-.25, .22, ic.y)) * smoothstep(.22, .78, r) * (1. - limbal);
    vec3 irisCol = mix(vec3(.042, .22, .76), vec3(.016, .072, .30), upperShade);
    irisCol = mix(irisCol, vec3(.14, .56, .98), .72 * lowerGlow);
    irisCol = mix(irisCol, vec3(.012, .035, .14), .85 * limbal);
    // Crisp dark pupil slightly above iris center.
    float pr = length((e - vec2(-.004, .016)) / vec2(.055, .062));
    float inPupil = 1. - smoothstep(.88 - .6 * px / .058, 1.08 + .6 * px / .058, pr);
    irisCol = mix(irisCol, vec3(.008, .014, .042), inPupil);
    irisCol *= lit * 1.15;

    // Dual crisp anime specular catchlights (consistent light direction across both eyes).
    vec2 gLocal = vec2(p.x < 0. ? -e.x : e.x, e.y);
    float mainGlint = 1. - smoothstep(.026, .038 + .5 * px, length(gLocal - vec2(-.054, .058)));
    float pinGlint = 1. - smoothstep(.011, .020 + .4 * px, length(gLocal - vec2(.052, -.054)));
    vec3 eyePaint = mix(sclera, irisCol, inIris);
    eyePaint += vec3(1., .99, .96) * (.95 * mainGlint + .48 * pinGlint) * (1. - .38 * moon) * smoothstep(.2, .8, inIris + .35);
    res = mix(res, eyePaint, aperture * mask * eyeZone);

    // Crisp dark espresso upper eyelash arch & delicate lower lid accent.
    float lashSpan = 1. - smoothstep(.185, .242, abs(e.x - .006));
    float lashW = mix(.024, .032, smoothstep(-.12, .16, e.x));
    float upperLash = lashSpan * (1. - smoothstep(lashW * .35, lashW + .8 * px, abs(e.y - (topArc + .008))));
    float lowerLash = (1. - smoothstep(.12, .19, abs(e.x))) * (1. - smoothstep(.004, .011 + .6 * px, abs(e.y - (botArc - .004))));
    vec3 lashCol = vec3(.032, .016, .014) * lit;
    res = mix(res, lashCol, clamp(.92 * upperLash + .32 * lowerLash, 0., 1.) * mask * eyeZone);
  }
  return res;
}
`;

// Crop the donor HD humanoid mesh cleanly to just the head/face/full V-chin/ears/eyelids,
// stripping 100% of original rolled jacket collars, scarves, adventurer goggles, and spiky side tufts
// (so PinkCoiffure's chestnut prince hair cap frames Reef's clean face even when _sv_face is absent).
// Also synthesizes exact _sv_pface portrait coordinates & crisp anime face shader on Reef's head!
export function courtUniform(level: THREE.Object3D, head: THREE.Object3D, height:number,visored=false) {
  const undo: (()=>void)[]=[];
  level.traverse(node=>{
    if(!(node instanceof THREE.SkinnedMesh))return;
    const source:THREE.BufferGeometry=node.geometry, index=source.index;
    const joint=node.skeleton.bones.indexOf(head as THREE.Bone);
    if(!index || joint<0 || source.groups.length || Object.keys(source.morphAttributes).length)return;
    const {position,skinIndex,skinWeight}=source.attributes;
    const cranial=node.skeleton.bones.map(b=>/^(head|eyelid_[lr]|hair|hair_tip)$/.test(b.name));
    const portrait=visored?source.attributes._sv_face:undefined;
    const points=visored?new Float32Array(3*position.count):undefined;
    const pface=visored?new Float32Array(4*position.count):undefined;
    const bind=new THREE.Matrix4().multiplyMatrices(node.skeleton.boneInverses[joint],node.bindMatrix);
    const p=new THREE.Vector3(), visible=new Uint8Array(position.count);
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(bind).divideScalar(height);
      if(points){
        // Reef's head center is offset by x = -0.011; normalize so x = 0 is nose/chin centerline.
        const cx=p.x+.011;
        points[3*i]=cx;points[3*i+1]=p.y;points[3*i+2]=p.z;
        if(pface){
          // Exact inter-pupillary portrait frame measured from reef.lod0.glb:
          // nose-bridge centerline cx = -0.0019, eye height y = 0.1484, IPD = 0.0570.
          const fx=(cx+.0019)/.0570;
          const fy=(p.y-.1484)/.0570;
          const front=smooth(p.z,.016,.032);
          const fMask=front*(1-smooth(Math.abs(cx+.0019),.038,.048))*smooth(p.y,.092,.100)*(1-smooth(p.y,.162,.170));
          const eMask=front*smooth(Math.abs(cx+.0019),.008,.014)*(1-smooth(Math.abs(cx+.0019),.040,.047))*smooth(p.y,.133,.138)*(1-smooth(p.y,.163,.169));
          pface[4*i]=fx;pface[4*i+1]=fy;pface[4*i+2]=fMask;pface[4*i+3]=eMask;
        }
        let headW=0;
        if(skinIndex && skinWeight){
          for(let k=0;k<4;k++){
            const w=skinWeight.getComponent(i,k);
            if(w>0 && cranial[skinIndex.getComponent(i,k)])headW+=w;
          }
        }else headW=1;
        if(headW<0.35 || p.y<0.090){ visible[i]=0; continue; }
        const rSq=cx*cx+(p.z+.015)**2;
        if(portrait){
          const face=portrait.getX(i)||portrait.getY(i)||portrait.getZ(i)||portrait.getW(i);
          visible[i]=face?2:rSq<=.088**2?1:0;
        }else{
          // Exact geometric face & V-chin mask for reef KTX2:
          // preserves full pointed chin down to y=0.090 (|cx|<=0.019) & ears/cheeks up to y=0.188,
          // trims protruding old adventurer front-temple hair curl & under-ear wisps,
          // while tagging outer hair/goggles/scalp as shell (1) so goggle & spike trims run cleanly.
          const jawMaxX=p.y<0.128 ? 0.019+(p.y-0.090)*1.15 : 0.058;
          const jawMinZ=p.y<0.106 ? -0.022+(0.106-p.y)*2.10 : -0.028;
          const strayCurl=(p.y>0.158 && p.z>0.046) || (p.y>0.154 && cx<-0.026 && p.z>0.034) || (p.y>0.172 && p.z>0.039);
          const isFace=!strayCurl && p.y<=0.188 && Math.abs(cx)<=jawMaxX && p.z>=jawMinZ && rSq<=0.086**2;
          visible[i]=strayCurl ? 0 : isFace ? 2 : rSq<=0.088**2 ? 1 : 0;
        }
        continue;
      }
      const throat=Math.abs(p.x)<.037 && Math.abs(p.z)<.024;
      visible[i]=p.y>.077 || (throat && p.y>.058) ? 2 : p.y>.058 || throat ? 1 : 0;
    }
    const ids=index.array, keep=ids.slice();
    let count=0;
    for(let i=0;i<ids.length;i+=3){
      const a=ids[i],b=ids[i+1],c=ids[i+2];
      if(points){
        if(!visible[a]||!visible[b]||!visible[c])continue;
        const yMin=Math.min(points[3*a+1],points[3*b+1],points[3*c+1]);
        const yAvg=(points[3*a+1]+points[3*b+1]+points[3*c+1])/3;
        const xAvg=Math.abs(points[3*a]+points[3*b]+points[3*c])/3;
        const zAvg=(points[3*a+2]+points[3*b+2]+points[3*c+2])/3;
        // Strip old rolled collar/scarf below chin & dangling hair slivers outside the jawline.
        if(yMin<0.090)continue;
        if(yAvg<0.126 && xAvg>0.020+(yAvg-0.090)*1.15)continue;
        if(Math.max(visible[a],visible[b],visible[c])<2){
          // Strip old adventurer goggles, upper hair spikes, and wide temple tufts under PinkCoiffure!
          if(yAvg<=.126||yAvg>.245)continue;
          if(xAvg+.2*(yAvg-.18)>.080)continue;
          if((yAvg>.192&&zAvg>-.010)||(yAvg>.228&&zAvg>-.052))continue;
        }
      }else if(!visible[a]||!visible[b]||!visible[c]||Math.max(visible[a],visible[b],visible[c])<2)continue;
      keep[count++]=a;keep[count++]=b;keep[count++]=c;
    }
    if(!count || count===ids.length)return;
    const fitted=new THREE.BufferGeometry();
    fitted.attributes={...source.attributes};
    if(pface)fitted.setAttribute('_sv_pface',new THREE.BufferAttribute(pface,4));
    fitted.setIndex(new THREE.BufferAttribute(keep.subarray(0,count),1));
    fitted.boundingBox=source.boundingBox;
    fitted.boundingSphere=source.boundingSphere;
    node.geometry=fitted;
    // Upgrade the Prince head ShaderMaterial with crisp negative-bias texture sampling
    // and our resolution-independent anime portrait clarity pass (keeping all live HD uniforms & maps linked!).
    const sourceMat=node.material;
    let princeMat:THREE.ShaderMaterial|undefined;
    if(pface && sourceMat instanceof THREE.ShaderMaterial && sourceMat.fragmentShader.includes('corneaPaint(')){
      princeMat=sourceMat.clone();
      princeMat.name='hd-prince-portrait';
      princeMat.uniforms={...sourceMat.uniforms};
      princeMat.defaultAttributeValues={...sourceMat.defaultAttributeValues, _sv_pface:[0,0,0,0]};
      for(const k of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','normalMapType'] as const){
        const v=(sourceMat as unknown as Record<string,unknown>)[k];
        if(v!==undefined)(princeMat as unknown as Record<string,unknown>)[k]=v;
      }
      princeMat.vertexShader=sourceMat.vertexShader.replace('void main() {',
        'attribute vec4 _sv_pface; varying vec4 vPrinceFace;\nvoid main() {\n  vPrinceFace = _sv_pface;');
      princeMat.fragmentShader=sourceMat.fragmentShader
        .replace('uniform vec2 uHdCoverage;', princeFaceGlsl + '\nuniform vec2 uHdCoverage;')
        .replace('#include <map_fragment>',
          '#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D(map, vMapUv, -0.75);\n  diffuseColor *= sampledDiffuseColor;\n#endif')
        .replace('color += totalEmissiveRadiance;',
          'color = princeFaceClarity(color, diffuseColor.rgb, n, eye, fill + sun * (.08 + .86 * ramp), isOrthographic ? 0. : uNight);\n  color += totalEmissiveRadiance;');
      const mapTex=princeMat.uniforms.map?.value as THREE.Texture|undefined;
      if(mapTex && mapTex.anisotropy<8){ mapTex.anisotropy=8; mapTex.needsUpdate=true; }
      node.material=princeMat;
    }
    undo.push(()=>{
      node.geometry=source;
      if(princeMat){ node.material=sourceMat; princeMat.dispose(); }
      fitted.attributes={};
      fitted.dispose();
    });
  });
  return ()=>{for(const restore of undo)restore();};
}

// Two narrow rails carry open, interlaced leaves. Each stone is cut from
// eight facets so a little daylight catches on the crown at any angle.
function coronet(compact:boolean,prince:boolean){
  const s=new Surface(2300),count=prince?8:9,n=compact?count*3:count*5,k=compact?4:5;
  const base=PI/count,steps=compact?5:8;
  const jewel=(a:number,h:number,r:number,w:number,tall:number)=>{
    const rim=(j:number)=>circle(a+w*sin(j*PI/4),r,h+tall*cos(j*PI/4));
    const peak=circle(a-.14*w,r+.48*w,h+.11*tall),setting=circle(a,1.01,.112);
    const tones=prince?[ice,sea,blue,iris]:[coral,rose,0xe15989,ruby];
    for(let i=0;i<8;i++){
      s.face(tones[[1,2,2,3,2,1,0,1][i]],rim(i),rim(i+1),peak);
      s.face(gold,rim(i+1),rim(i),setting);
    }
    s.cord(light,loop(8,b=>circle(a+w*sin(b),r,h+tall*cos(b))),.012,4,true);
  };
  s.cord(gold,loop(n,a=>circle(a,1,.015)),.022,k,true);
  s.cord(light,loop(2*n,a=>circle(a,1.011,.086+.026*cos(count*a))),.017,k,true);
  for(let j=0;j<count;j++){
    const a=j*2*base,h=(prince?.27:.295)+.062*cos(a)+(j===0?.215:0);
    const point=(side:number,t:number)=>circle(a+side*base*(1-t)*(.89+.4*sin(PI*t)),
      1.013+.042*sin(t*PI)-.026*t,.063+h*(t-.092*sin(2*PI*t)));
    for(const side of [-1,1]){
      s.cord(gold,Array.from({length:steps+1},(_,i)=>point(side,i/steps)),.018,k);
      const tip=circle(a+side*base*.88,1.04,.108+.55*h);
      s.cord(light,[point(side,.47),circle(a+side*base*.5,1.055,.11+.24*h),
        circle(a+side*base*.74,1.049,.093+.46*h),tip],.012,4);
      s.pearl(satin,...tip,.023,.035,.022,5,3);
    }
    s.pearl(pearl,...point(1,1),.034,.047,.034,k+1,4);
    s.pearl(light,...circle(a+base,1.012,.049),.027,.035,.027,5,3);
    if(j!==0)jewel(a,.153,1.055,.054,.082);
  }
  if(prince){
    for(const side of [-1,1]){
      s.cord(light,[circle(0,1.05,.241),circle(side*.13,1.063,.369),
        circle(side*.135,1.043,.427),circle(side*.047,1.01,.517)],.014,k);
    }
    jewel(0,.244,1.074,.114,.164);
  }else{
    for(let i=-3;i<=3;i++){
      const t=i/3;
      const tip=circle(.251*t,1.021,.51-.109*t*t);
      s.cord(i%2===0?gold:light,[circle(.056*t,1.08,.159),circle(.126*t,1.092,.293),
        circle(.225*t,1.069,.408-.083*t*t),tip],.013,k);
      s.pearl(pearl,...tip,.026,.035,.026,k+1,3);
    }
    jewel(0,.243,1.112,.108,.144);
    for(const side of [-1,1]){
      const {x,y,z}=crownGrip(side,new THREE.Vector3());
      s.pearl(gold,x,y,z,.087,.066,.078,8,4);
      s.pearl(coral,x+side*.053,y+.016,z,.041,.044,.052,6,4);
    }
  }
  return s.finish();
}

function clothFinish(s:Surface){
  const g=s.finish();
  const {position,normal,color}=g.attributes;
  for(let i=0;i<position.count;i++){
    const r=color.getX(i),green=color.getY(i),b=color.getZ(i);
    const white=green>.63 && b>.54 && r>.56;
    if(!white && (b<1.26*r || b<1.12*green))continue;
    const nx=normal.getX(i),nz=normal.getZ(i);
    const a=.5+.5*cos(54*position.getX(i)+12*position.getY(i)-1.4*nx);
    const glow=.76+.13*Math.abs(nz)+.13*a+.10*Math.max(0,normal.getY(i));
    const shade=white?.42+.58*glow:glow;
    color.setXYZ(i,Math.min(1,r*shade),Math.min(1,green*shade),Math.min(1,b*(white?.24+.76*shade:shade)));
  }
  return g;
}

type Weave = (x:number,y:number,z:number)=>readonly [number,number?,number?,number?,number?,number?];

class SuitCut {
  readonly surface = new Surface(4200);
  private readonly pieces: THREE.BufferGeometry[] = [];

  sew(pin: number | Weave) {
    const g = clothFinish(this.surface);
    if (!g.attributes.position.count) { g.dispose(); return; }
    const p = g.getAttribute('position');
    const joints = new Uint8Array(4 * p.count);
    const weights = new Float32Array(4 * p.count);
    for (let i = 0; i < p.count; i++) {
      const k = 4 * i;
      if (typeof pin === 'number') {
        joints[k] = pin; weights[k] = 1;
        continue;
      }
      const [a, b = 0, w = 0, c = 0, t = 0] = pin(p.getX(i), p.getY(i), p.getZ(i));
      joints[k] = a; joints[k + 1] = b; joints[k + 2] = c;
      weights[k] = Math.max(0, 1 - w - t);
      weights[k + 1] = w;
      weights[k + 2] = t;
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    this.pieces.push(g);
  }

  join() {
    const g = mergeGeometries(this.pieces, false)!;
    for (const piece of this.pieces) piece.dispose();
    this.pieces.length = 0;
    return g;
  }

  // Build ONE continuous welded mesh across all rings with smooth shared vertex normals
  // and per-vertex interpolated colors (eliminates horizontal color bands and ring creases).
  loft(
    rings: readonly (readonly [y: number, rx: number, rz: number, cx: number, cz: number, hex: number])[],
    sides: number,
    pin: number | Weave,
    capBottom = false,
    capTop = false,
    isSkin = false,
  ) {
    const rows = rings.length;
    const cols = sides + 1;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const tmp = new THREE.Color();
    for (let i = 0; i < rows; i++) {
      const [y, rx, rz, cx, cz, hex] = rings[i];
      tmp.setHex(hex);
      for (let j = 0; j < cols; j++) {
        const a = (2 * PI * (j % sides)) / sides;
        pos.push(cx + rx * sin(a), y, cz + rz * cos(a));
        col.push(tmp.r, tmp.g, tmp.b);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
    if (capBottom) {
      const r = rings[0], centerIdx = pos.length / 3;
      tmp.setHex(r[5]);
      pos.push(r[3], r[0], r[4]); col.push(tmp.r, tmp.g, tmp.b);
      for (let j = 0; j < sides; j++) idx.push(centerIdx, j + 1, j);
    }
    if (capTop) {
      const r = rings[rows - 1], base = (rows - 1) * cols, centerIdx = pos.length / 3;
      tmp.setHex(r[5]);
      pos.push(r[3], r[0], r[4]); col.push(tmp.r, tmp.g, tmp.b);
      for (let j = 0; j < sides; j++) idx.push(centerIdx, base + j, base + j + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const rgb = new Uint8Array(col.length);
    for (let i = 0; i < col.length; i++) rgb[i] = Math.min(255, Math.max(0, Math.round(col[i] * 255)));
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3, true));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (!isSkin) {
      // Subtle vibrant fabric sheen (skip on skin so neck matches warm matte anime face).
      const { position, normal, color } = g.attributes;
      for (let i = 0; i < position.count; i++) {
        const r = color.getX(i), gr = color.getY(i), b = color.getZ(i);
        const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
        const wave = 0.5 + 0.5 * cos(38 * position.getX(i) + 9 * position.getY(i) - 1.1 * nx);
        const glow = 0.90 + 0.06 * Math.abs(nz) + 0.04 * wave + 0.05 * Math.max(0, ny);
        color.setXYZ(i, Math.min(1, r * glow), Math.min(1, gr * glow), Math.min(1, b * glow));
      }
    }
    const joints = new Uint8Array(4 * g.attributes.position.count);
    const weights = new Float32Array(4 * g.attributes.position.count);
    for (let i = 0; i < g.attributes.position.count; i++) {
      const k = 4 * i;
      if (typeof pin === 'number') { joints[k] = pin; weights[k] = 1; continue; }
      const [a, b = 0, w = 0, c = 0, t = 0] = pin(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i));
      joints[k] = a; joints[k + 1] = b; joints[k + 2] = c;
      weights[k] = Math.max(0, 1 - w - t); weights[k + 1] = w; weights[k + 2] = t;
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    this.pieces.push(g);
  }
}

// Build the entire adult royal prince uniform as one continuous smoothly-skinned mesh.
// Vibrant royal sapphire, luminous pearl-ivory & gleaming sunlit-gold dress uniform
// with seamless neck join, ornate sash/epaulettes/braiding, modest coat front & smooth trousers.
function buildPrinceUniform(compact: boolean): THREE.BufferGeometry {
  const cut = new SuitCut();
  const s = cut.surface;
  const folds = compact ? 26 : 38;
  const limbSeg = compact ? 16 : 24;
  const edge = compact ? 4 : 5;
  const row = (n: number, f: (t: number) => P) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

  const trouserNavy = 0x1d43a3;
  const trouserShade = 0x173688;
  const coatPure = 0xfffcf7;
  const coatCream = 0xfaf3e6;
  const coatGoldTint = 0xf5ebd8;

  // ── 1. Sculpted broad-shouldered royal dress tunic (welded smooth normals) ──
  const torsoRings: readonly [number, number, number, number, number, number][] = [
    [0.490, 0.056, 0.044, 0, -0.002, trouserNavy],
    [0.515, 0.070, 0.050, 0, -0.001, trouserNavy],
    [0.548, 0.073, 0.051, 0, 0.000, trouserNavy],
    [0.578, 0.071, 0.050, 0, 0.000, coatGoldTint],
    [0.602, 0.068, 0.049, 0, 0.001, coatCream],    // trim natural waist
    [0.638, 0.074, 0.053, 0, 0.002, coatPure],
    [0.680, 0.084, 0.058, 0, 0.003, coatPure],
    [0.728, 0.093, 0.059, 0, 0.004, coatPure],     // sculpted royal chest
    [0.764, 0.098, 0.055, 0, 0.002, coatPure],
    [0.782, 0.097, 0.050, 0, -0.001, coatPure],    // natural athletic shoulder base
    [0.797, 0.088, 0.045, 0, -0.003, coatPure],    // smooth natural trapezius slope
    [0.809, 0.068, 0.038, 0, -0.004, coatCream],   // kisses epaulette underside with zero air gap
    [0.816, 0.038, 0.027, 0, -0.004, coatCream],
    [0.820, 0.021, 0.020, 0, -0.004, marine],      // tucked cleanly inside stand collar
  ];
  const chestFront = (x: number, y: number, offset = 0) => {
    for (let i = 1; i < torsoRings.length; i++) {
      const hi = torsoRings[i], lo = torsoRings[i - 1];
      if (hi[0] < y) continue;
      const t = clamp((y - lo[0]) / Math.max(1e-5, hi[0] - lo[0]), 0, 1);
      const rx = lerp(lo[1], hi[1], t), rz = lerp(lo[2], hi[2], t), cz = lerp(lo[4], hi[4], t);
      const nx = clamp(x / Math.max(1e-4, rx), -0.98, 0.98);
      return cz + rz * Math.sqrt(Math.max(0.001, 1 - nx * nx)) + offset;
    }
    return offset;
  };
  const torsoPin: Weave = (_x, y) => {
    if (y > 0.840) return [P_CHEST, P_HEAD, smooth(y, 0.840, 0.868)];
    if (y < 0.625) return [P_HIPS, P_CHEST, smooth(y, 0.565, 0.625)];
    return [P_CHEST];
  };
  cut.loft(torsoRings, folds, torsoPin, true, true);

  // Balanced, handsome adult male neck (~70% of jaw width) rising naturally ~2.6 cm above the royal stand collar,
  // centered behind the overhanging pointed chin so the jawline casts a crisp soft shadow.
  const neckRings: readonly [number, number, number, number, number, number][] = [
    [0.818, 0.0218, 0.0206, 0, -0.004, skinShade],
    [0.832, 0.0200, 0.0192, 0, -0.004, skinMid],
    [0.841, 0.0192, 0.0185, 0, -0.004, skinLight],
    [0.849, 0.0190, 0.0182, 0, -0.004, skinLight],
    [0.855, 0.0184, 0.0176, 0, -0.005, skinMid],     // soft natural under-chin shadow
    [0.864, 0.0165, 0.0160, 0, -0.006, skinShade],   // tucked cleanly behind jaw
    [0.876, 0.0130, 0.0130, 0, -0.006, skinShade],
  ];
  cut.loft(neckRings, compact ? 16 : 24, torsoPin, false, true, true);

  // Crisp, snug tailored royal Mandarin stand collar (welded smooth loft, zero protruding corners or white leaks).
  const collarRings: readonly [number, number, number, number, number, number][] = [
    [0.813, 0.0288, 0.0268, 0, -0.004, gold],
    [0.816, 0.0280, 0.0260, 0, -0.004, marine],
    [0.825, 0.0258, 0.0242, 0, -0.004, blue],
    [0.835, 0.0242, 0.0228, 0, -0.004, velvet],
    [0.839, 0.0246, 0.0232, 0, -0.004, light],       // crisp gold upper rim
    [0.840, 0.0224, 0.0212, 0, -0.004, marine],      // tailored turned-in collar edge
    [0.820, 0.0214, 0.0202, 0, -0.004, marine],      // dark inner lining
  ];
  cut.loft(collarRings, folds, torsoPin);
  // Subtle embroidered gold collar tabs on either side of the front closure.
  for (const side of [-1, 1]) {
    s.cord(light, row(6, t => {
      const a = side * (0.14 + 0.42 * t);
      const r = 0.0260;
      return [r * sin(a), 0.827 + 0.0015 * sin(PI * t), -0.004 + r * 0.94 * cos(a)];
    }), 0.0013, 4);
  }

  // Subtle vibrant royal sapphire center front placket inlay between the twin gold button rows.
  s.sheet(blue, 4, 10, (u, t) => {
    const x = (u - 0.5) * 0.016;
    const y = lerp(0.618, 0.810, t);
    return [x, y, chestFront(x, y, 0.0016)];
  });

  // Glowing rose-ruby & gold royal throat clasp seated cleanly right at the base of the stand collar
  // (echoes the Princess's pink ballgown for royal couple harmony).
  const pinY = 0.814, pinZ = chestFront(0, pinY, 0.0065);
  s.pearl(gold, 0, pinY, pinZ, 0.0095, 0.011, 0.0045, 8, 4);
  s.pearl(ruby, 0, pinY, pinZ + 0.0030, 0.0062, 0.0075, 0.0032, 8, 4);
  s.pearl(coral, -0.0016, pinY + 0.0022, pinZ + 0.0054, 0.0020, 0.0026, 0.0015, 5, 3);

  // Vibrant royal sapphire & gold diagonal ceremonial sash across the chest + gleaming star order!
  const sashBand = (u: number, t: number, offset = 0): P => {
    const w = (u - 0.5) * 0.034;
    const x = lerp(-0.072, 0.070, t) + w * 0.65;
    const y = lerp(0.804, 0.606, t) + w * 0.52;
    return [x, y, chestFront(x, y, 0.0042 + offset)];
  };
  s.sheet(blue, 6, 14, sashBand);
  s.sheet(velvet, 4, 14, (u, t) => sashBand(0.2 + 0.6 * u, t, 0.0010));
  for (const u of [0.02, 0.98]) s.cord(gold, row(14, t => sashBand(u, t, 0.0016)), 0.0014, 4);

  // Gleaming royal sunburst star medal on left chest.
  const mx = 0.044, my = 0.742, mz = chestFront(mx, my, 0.0085);
  for (let i = 0; i < 12; i++) {
    const a0 = (i * 2 * PI) / 12, a1 = ((i + 1) * 2 * PI) / 12;
    const r0 = i % 2 ? 0.007 : 0.0155, r1 = (i + 1) % 2 ? 0.007 : 0.0155;
    s.face(i % 2 ? gold : light, [mx, my, mz + 0.003],
      [mx + r0 * sin(a0), my + r0 * cos(a0), mz],
      [mx + r1 * sin(a1), my + r1 * cos(a1), mz]);
  }
  s.pearl(blue, mx, my, mz + 0.0035, 0.0055, 0.0055, 0.003, 7, 4);
  s.pearl(ice, mx - 0.001, my + 0.0015, mz + 0.006, 0.002, 0.002, 0.0015, 5, 3);

  // Vibrant sapphire & double-gold royal waist belt with ornate sunburst clasp.
  const sashRings: readonly [number, number, number, number, number, number][] = [
    [0.586, 0.072, 0.052, 0, 0.000, gold],
    [0.591, 0.072, 0.052, 0, 0.001, marine],
    [0.601, 0.071, 0.052, 0, 0.001, blue],
    [0.611, 0.071, 0.052, 0, 0.001, marine],
    [0.617, 0.072, 0.052, 0, 0.001, light],
  ];
  cut.loft(sashRings, folds, torsoPin);
  const buckleZ = chestFront(0, 0.601, 0.005);
  s.pearl(gold, 0, 0.601, buckleZ, 0.0145, 0.0115, 0.0045, 10, 5);
  s.pearl(sea, 0, 0.601, buckleZ + 0.0028, 0.009, 0.0075, 0.0032, 8, 4);
  s.pearl(pearl, -0.002, 0.603, buckleZ + 0.0055, 0.0025, 0.0028, 0.0015, 5, 3);

  // Ornate royal Hussar gold chest frogs, double-breasted gold buttons, grand epaulettes with gold fringe & cloak chain!
  // Draped gleaming gold royal cloak chain across upper chest.
  s.cord(light, row(16, t => {
    const x = lerp(-0.076, 0.076, t);
    const y = 0.788 - 0.022 * sin(PI * t);
    return [x, y, chestFront(x, y, 0.0085)];
  }), 0.0015, 4);
  for (const side of [-1, 1]) {
    // Center royal blue & gold embroidered placket border.
    s.cord(gold, row(12, t => {
      const x = side * (0.009 + 0.012 * t * t);
      const y = 0.617 + 0.192 * t;
      return [x, y, chestFront(x, y, 0.0022)];
    }), 0.0014, 4);
    s.cord(velvet, row(10, t => {
      const x = side * (0.050 + 0.018 * t);
      const y = 0.618 + 0.168 * t;
      return [x, y, chestFront(x, y, 0.0018)];
    }), 0.0013, 4);
    // Gleaming double-breasted gold buttons + horizontal royal Hussar gold braid bars.
    for (let j = 0; j < 4; j++) {
      const y = 0.768 - 0.036 * j, x = side * (0.036 - 0.0025 * j);
      const bz = chestFront(x, y, 0.0032);
      s.pearl(gold, x, y, bz, 0.0046, 0.0046, 0.0026, 6, 4);
      s.pearl(light, x, y, bz + 0.002, 0.0024, 0.0024, 0.0015, 5, 3);
      s.cord(light, row(5, t => {
        const bx = side * lerp(0.011, 0.035 - 0.0025 * j, t);
        return [bx, y, chestFront(bx, y, 0.0026)];
      }), 0.0012, 4);
    }

    // Ornate royal sapphire & gold cloak clasp medallions on collarbones.
    const cx = side * 0.074, cy = 0.790, cz = chestFront(cx, cy, 0.0075);
    s.pearl(gold, cx, cy, cz, 0.009, 0.009, 0.0045, 8, 4);
    s.pearl(blue, cx, cy, cz + 0.003, 0.0055, 0.0055, 0.003, 7, 4);

    // Tailored royal sapphire shoulder epaulettes wrapping snugly over the curved white shoulder (zero air gap!).
    const pad = (u: number, t: number, rise = 0): P => {
      const a = (t - 0.5) * 2.35, crown = cos(a);
      return [side * (0.030 + 0.080 * u),
        lerp(0.815, 0.796, u) + 0.003 * sin(PI * u) + 0.007 * crown - 0.004 * (1 - crown) + rise,
        -0.004 + (0.022 + 0.014 * u) * sin(a)];
    };
    s.sheet(marine, 7, 8, pad);
    s.sheet(blue, 5, 8, (u, t) => pad(0.08 + 0.74 * u, 0.08 + 0.84 * t, 0.0016));
    for (const u of [0.08, 0.96]) s.cord(u > 0.5 ? light : gold, row(8, t => pad(u, t, 0.0024)), 0.0016, 4);
    // Gleaming gold bullion fringe tassels hanging cleanly along the outer edge of each epaulette!
    for (let k = 0; k < 7; k++) {
      const f = (k + 0.5) / 7;
      const [px, py, pz] = pad(0.98, f, 0.0015);
      s.cord(k % 2 ? gold : light, [[px, py, pz], [px + side * 0.005, py - 0.011, pz], [px + side * 0.006, py - 0.023, pz]], 0.0014, 4);
    }
    // Draped golden aiguillette cords from right shoulder.
    if (side < 0) {
      for (let j = 0; j < 2; j++) {
        s.cord(j ? light : gold, row(12, t => {
          const x = 0.090 - 0.074 * t, y = 0.790 - 0.014 * t - (0.026 + j * 0.012) * sin(t * PI);
          return [side * x, y, chestFront(x, y, 0.0075)];
        }), 0.0013, 4);
      }
    }
  }
  cut.sew(torsoPin);

  // ── 2. Ornate royal frock-coat skirt (CLOSED modestly over pelvis, rich sapphire & gold hem!) ──
  for (const side of [-1, 1]) {
    const tail = (u: number, t: number, offset = 0): P => {
      const vent = smooth(t, 0.52, 1.0);
      const start = -0.04 * (1 - vent) + 0.34 * vent;
      const a = start + (PI - start - 0.015) * u;
      const fall = 0.190 + 0.080 * u + 0.016 * sin(PI * u);
      const flare = 0.028 * t * (0.70 + 0.30 * u) + 0.005 * sin(PI * t);
      const ripple = t * (0.0028 * cos(8 * PI * u)) + offset;
      const rx = 0.078 + flare + ripple;
      const rz = 0.063 + flare * 0.90 + ripple;
      return [side * rx * sin(a), 0.600 - fall * t + 0.004 * t * cos(4 * PI * u), rz * cos(a) - 0.006 * t * t];
    };
    const cuts = compact ? 16 : 24;
    s.sheet(coatPure, cuts, 10, tail);
    // Bold vibrant royal blue embroidered border band along the coat hem (clean clearance, zero z-fight).
    s.sheet(blue, cuts, 2, (u, t) => tail(u, 0.88 + 0.116 * t, 0.0026));
    for (const u of [0, 1]) s.cord(gold, row(10, t => tail(u, t, 0.0018)), 0.0017, edge);
    for (const ht of [0.878, 0.996]) s.cord(ht > 0.95 ? light : gold, row(cuts, u => tail(u, ht, 0.0032)), 0.0017, edge);
  }
  cut.sew((_x, y) => [P_HIPS, P_TAILS, smooth(0.598 - y, 0.025, 0.14)]);

  // ── 3. Radiant royal sapphire flowing cape with bold gold brocade border & star crest ──
  const cloak = (u: number, t: number, outer = 0): P => {
    const a = (u - 0.5) * (2.60 - 0.54 * t);
    const pleats = (0.005 + 0.010 * t) * cos(10 * PI * u) + outer;
    const rx = 0.096 + 0.078 * t + pleats;
    const rz = 0.052 + 0.060 * t + pleats;
    return [rx * sin(a), 0.808 - 0.430 * t + 0.026 * t * (1 - cos(a * 2.2)) + 0.005 * t * cos(10 * PI * u),
      -rz * cos(a) - 0.036 * t * t];
  };
  s.sheet(blue, folds, compact ? 7 : 10, cloak);
  s.sheet(sky, folds, 2, (u, t) => cloak(u, 0.87 + 0.125 * t, 0.0018));
  for (const t of [0.865, 0.99]) s.cord(t > 0.95 ? light : gold, row(folds, u => cloak(u, t, 0.0024)), 0.0020, edge);
  for (const u of [0, 1]) s.cord(gold, row(9, t => cloak(u, t)), 0.0022, edge);
  const starPt = (t: number): P => {
    const a = t * PI / 8, r = t % 2 ? 0.011 : t % 4 ? 0.023 : 0.040;
    return cloak(0.5 + r * sin(a) / 0.42, 0.44 + r * cos(a) / 0.36, 0.003);
  };
  for (let i = 0; i < 16; i++) s.face(i % 2 ? gold : light, cloak(0.5, 0.44, 0.012), starPt(i), starPt(i + 1));
  s.pearl(ice, ...cloak(0.5, 0.44, 0.015), 0.0075, 0.011, 0.005, 7, 4);
  cut.sew((_x, y) => [P_CHEST, P_CAPE, smooth(0.816 - y, 0.015, 0.095)]);

  // ── 4. Seamless uniform royal-sapphire tailored trousers + polished ornate riding boots ──
  const leather = 0x132454, oxford = 0x1e387a, sole = 0x0d1736;
  for (let j = 0; j < 2; j++) {
    const side = j === 0 ? -1 : 1;
    const [tx, ty, tz] = PRINCE_REST[j === 0 ? P_THIGH_L : P_THIGH_R];
    const [kx, ky, kz] = PRINCE_REST[j === 0 ? P_KNEE_L : P_KNEE_R];
    const [ax, ay, az] = PRINCE_REST[j === 0 ? P_ANKLE_L : P_ANKLE_R];
    const thighBone = j === 0 ? P_THIGH_L : P_THIGH_R;
    const kneeBone = j === 0 ? P_KNEE_L : P_KNEE_R;
    const ankleBone = j === 0 ? P_ANKLE_L : P_ANKLE_R;

    const legX = (y: number) => y >= ky
      ? lerp(kx, tx, clamp((y - ky) / (ty - ky), 0, 1))
      : lerp(ax, kx, clamp((y - ay) / (ky - ay), 0, 1));
    const legZ = (y: number) => y >= ky
      ? lerp(kz, tz, clamp((y - ky) / (ty - ky), 0, 1))
      : lerp(az, kz, clamp((y - ay) / (ky - ay), 0, 1));

    const legPin: Weave = (_x, y) => {
      if (y > 0.485) return [thighBone, P_HIPS, smooth(y, 0.485, 0.538)];
      if (y > 0.312) return [thighBone];
      if (y > 0.238) return [kneeBone, thighBone, smooth(y, 0.238, 0.312)];
      if (y > 0.072) return [kneeBone];
      if (y > 0.036) return [ankleBone, kneeBone, smooth(y, 0.036, 0.072)];
      return [ankleBone];
    };

    const legRings: readonly [number, number, number, number, number, number][] = [
      [0.044, 0.0185, 0.0225, legX(0.044), legZ(0.044) + 0.002, leather],
      [0.074, 0.0175, 0.0215, legX(0.074), legZ(0.074), leather],
      [0.112, 0.0205, 0.0245, legX(0.112) + side * 0.001, legZ(0.112) - 0.002, oxford],
      [0.165, 0.0270, 0.0320, legX(0.165) + side * 0.003, legZ(0.165) - 0.006, oxford],
      [0.208, 0.0265, 0.0310, legX(0.208) + side * 0.002, legZ(0.208) - 0.004, leather],
      [0.230, 0.0255, 0.0290, legX(0.230) + side * 0.001, legZ(0.230) - 0.001, leather],
      [0.236, 0.0272, 0.0308, legX(0.236) + side * 0.001, legZ(0.236), gold],             // gleaming gold royal boot cuff
      [0.244, 0.0268, 0.0302, legX(0.244) + side * 0.001, legZ(0.244), light],
      [0.252, 0.0245, 0.0282, legX(0.252), legZ(0.252) + 0.001, trouserShade],
      [0.280, 0.0258, 0.0298, legX(0.280), legZ(0.280) + 0.003, trouserNavy],
      [0.330, 0.0300, 0.0345, legX(0.330) + side * 0.001, legZ(0.330) + 0.002, trouserNavy],
      [0.398, 0.0355, 0.0410, legX(0.398) + side * 0.002, legZ(0.398) + 0.002, trouserNavy],
      [0.464, 0.0405, 0.0445, legX(0.464) + side * 0.001, legZ(0.464), trouserNavy],
      [0.512, 0.0415, 0.0445, legX(0.512) - side * 0.003, legZ(0.512), trouserNavy],
      [0.542, 0.0380, 0.0410, legX(0.542) - side * 0.008, legZ(0.542), trouserNavy],
    ];
    cut.loft(legRings, limbSeg, legPin, false, true);

    // Gleaming royal gold outer trouser stripe.
    s.cord(gold, row(8, t => {
      const y = lerp(0.252, 0.505, t);
      const r = lerp(0.0255, 0.0415, t);
      return [legX(y) + side * (r + 0.0015), y, legZ(y)];
    }), 0.0013, 4);

    // Sculpted almond-toe formal dress boot foot (smooth loft, NO box() blocks!).
    const toeYaw = side * 0.12;
    const ct = cos(toeYaw), st = sin(toeYaw);
    const footPt = (lx: number, ly: number, lz: number): P => [
      ax + lx * ct + lz * st, ly, az - lx * st + lz * ct,
    ];
    const footProfile: readonly [number, number, number, number, number][] = [
      [0.000, 0.020, -0.022, 0.068, sole],
      [0.007, 0.023, -0.024, 0.074, sole],
      [0.011, 0.023, -0.023, 0.074, gold],
      [0.017, 0.023, -0.022, 0.071, leather],
      [0.026, 0.022, -0.021, 0.056, oxford],
      [0.036, 0.021, -0.020, 0.036, oxford],
      [0.048, 0.021, -0.020, 0.023, leather],
    ];
    for (let i = 0; i < footProfile.length - 1; i++) {
      const lo = footProfile[i], hi = footProfile[i + 1];
      s.sheet(hi[4], limbSeg, 1, (u, t) => {
        const a = 2 * PI * u, sa = sin(a), ca = cos(a);
        const y = lerp(lo[0], hi[0], t);
        const w = lerp(lo[1], hi[1], t);
        const zb = lerp(lo[2], hi[2], t);
        const zf = lerp(lo[3], hi[3], t);
        const z = ca >= 0 ? zf * ca : -zb * ca;
        const taper = ca > 0.35 ? 1 - 0.34 * ((ca - 0.35) / 0.65) ** 1.4 : 1;
        return footPt(w * taper * sa, y, z);
      });
    }
    const soleCenter = footPt(0, 0, 0.022);
    for (let k = 0; k < limbSeg; k++) {
      const a0 = 2 * PI * k / limbSeg, a1 = 2 * PI * (k + 1) / limbSeg;
      const pOf = (a: number) => {
        const ca = cos(a), z = ca >= 0 ? 0.068 * ca : 0.022 * ca;
        const taper = ca > 0.35 ? 1 - 0.34 * ((ca - 0.35) / 0.65) ** 1.4 : 1;
        return footPt(0.020 * taper * sin(a), 0, z);
      };
      s.face(sole, soleCenter, pOf(a1), pOf(a0));
    }
    cut.sew(legPin);
  }

  // ── 5. Seamless welded tailored sleeves with vibrant sapphire & gold gauntlet cuffs ──
  for (let j = 0; j < 2; j++) {
    const [sx, sy, sz] = PRINCE_REST[j === 0 ? P_ARM_L : P_ARM_R];
    const [ex, ey, ez] = PRINCE_REST[j === 0 ? P_ELBOW_L : P_ELBOW_R];
    const [wx, wy, wz] = PRINCE_REST[j === 0 ? P_WRIST_L : P_WRIST_R];
    const armBone = j === 0 ? P_ARM_L : P_ARM_R;
    const elbowBone = j === 0 ? P_ELBOW_L : P_ELBOW_R;
    const wristBone = j === 0 ? P_WRIST_L : P_WRIST_R;

    const armX = (y: number) => y >= ey
      ? lerp(ex, sx, clamp((y - ey) / (sy - ey), 0, 1))
      : lerp(wx, ex, clamp((y - wy) / (ey - wy), 0, 1));
    const armZ = (y: number) => y >= ey
      ? lerp(ez, sz, clamp((y - ey) / (sy - ey), 0, 1))
      : lerp(wz, ez, clamp((y - wy) / (ey - wy), 0, 1));

    const sleeveRings: readonly [number, number, number, number, number, number][] = [
      [wy - 0.002, 0.0150, 0.0150, armX(wy), armZ(wy), gold],
      [wy + 0.005, 0.0185, 0.0185, armX(wy + 0.005), armZ(wy + 0.005), blue],
      [wy + 0.026, 0.0195, 0.0195, armX(wy + 0.026), armZ(wy + 0.026), velvet],
      [wy + 0.032, 0.0205, 0.0205, armX(wy + 0.032), armZ(wy + 0.032), gold],
      [wy + 0.037, 0.0195, 0.0195, armX(wy + 0.037), armZ(wy + 0.037), light],
      [wy + 0.042, 0.0190, 0.0190, armX(wy + 0.042), armZ(wy + 0.042), coatPure],
      [lerp(wy, ey, 0.54), 0.0215, 0.0215, armX(lerp(wy, ey, 0.54)), armZ(lerp(wy, ey, 0.54)), coatPure],
      [ey, 0.0225, 0.0225, ex, ez, coatCream],
      [lerp(ey, sy, 0.45), 0.0255, 0.0265, armX(lerp(ey, sy, 0.45)), armZ(lerp(ey, sy, 0.45)), coatPure],
      [lerp(ey, sy, 0.82), 0.0285, 0.0295, armX(lerp(ey, sy, 0.82)), armZ(lerp(ey, sy, 0.82)), coatPure],
      [sy + 0.004, 0.0280, 0.0290, sx - Math.sign(sx) * 0.009, sz, coatPure],
      [sy + 0.013, 0.020, 0.022, sx - Math.sign(sx) * 0.018, sz, coatCream],
    ];
    cut.loft(sleeveRings, compact ? 14 : 20, (_x, y) => {
      if (y > sy - 0.036) return [armBone, P_CHEST, smooth(y, sy - 0.036, sy + 0.014)];
      if (y > ey + 0.034) return [armBone];
      if (y > ey - 0.034) return [elbowBone, armBone, smooth(y, ey - 0.034, ey + 0.034)];
      if (y > wy + 0.020) return [elbowBone];
      return [wristBone, elbowBone, smooth(y, wy, wy + 0.020)];
    }, true, true);
  }

  const g = cut.join();
  g.computeVertexNormals();
  return g;
}

// Refined slim court gloves (proportioned to adult hands, with open/grip morph target).
function glove(side: number, open = false) {
  const s = new Surface(384);
  s.turn(marine, 0, 0, 0, [[0, -.005, silk], [.016, -.004, silk], [.018, -.001, pearl],
    [.019, .003, iris], [.020, .012, blue], [.021, .024, iris],
    [.021, .030, sky], [.018, .034, iris], [0, .032, iris]], 14);
  for (const [r, y] of [[.0195, .003], [.0215, .026]]) {
    s.cord(y > .02 ? light : gold, loop(14, a => circle(a, r, y)), .0011, 4, true);
  }
  s.pearl(silk, 0, -.018, 0, .015, .023, .017, 12, 6);
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * .0068;
    const y = -.039 + .0018 * Math.abs(i - 1.5);
    s.cord(pearl, [[.008 * side, -.019, z], [side * .010, y + .002, z],
      [side * .005, y - .005, z], [side * (open ? 0 : -.011), y - (open ? .012 : .005), z],
      [side * (open ? -.004 : -.019), y + (open ? -.018 : .005), z]], .0038, 6);
  }
  s.cord(silk, [[-side * .007, -.011, .010], [-side * .013, -.021, .012],
    [-side * .018, -.027, open ? .018 : .007]], .0052, 6);
  const g = clothFinish(s);
  if (!open) {
    const free = glove(side, true);
    g.morphAttributes.position = [free.getAttribute('position')];
    g.morphAttributes.normal = [free.getAttribute('normal')];
    g.computeBoundingSphere();
  }
  return g;
}

export class PinkRegalia {
  private readonly metal = new THREE.MeshPhongMaterial({
    vertexColors: true, side: THREE.DoubleSide, specular: 0xa28a69, shininess: 51, emissive: 0x100808,
  });
  private readonly cloth = new THREE.MeshPhongMaterial({
    vertexColors: true, side: THREE.DoubleSide, specular: 0x262834, shininess: 18, emissive: 0x060508,
  });
  readonly crown: THREE.Mesh;
  readonly circlet: THREE.Mesh;
  readonly uniform: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  readonly hands: THREE.Mesh[];
  private readonly scaleVec = new THREE.Vector3();

  constructor(parent: THREE.Group, compact: boolean, _classic: boolean) {
    // Soft cloth rim & satin fold highlight — suppressed on warm skin/gold vertices so the neck never gets blue-purple tint!
    this.cloth.customProgramCacheKey = () => 'pink-prince-velvet-v2';
    this.cloth.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <normal_vertex>', `
        #include <normal_vertex>
        #if defined(USE_COLOR) && !defined(FLAT_SHADED)
          float face = abs(dot(vNormal, vec3(-.28, .48, .83)));
          float rim = 1. - abs(vNormal.z);
          float warmMask = smoothstep(.06, .14, vColor.r - vColor.b) * smoothstep(.42, .62, vColor.g);
          vColor.rgb += (1. - warmMask) * vec3(.24, .28, .38) * (.10 * rim * rim + .06 * smoothstep(.65, .95, face));
        #endif
      `);
    };

    const fit = (name: string, geo: THREE.BufferGeometry, paint: THREE.Material) => {
      const mesh = new THREE.Mesh(geo, paint);
      mesh.name = name;
      mesh.castShadow = true;
      mesh.visible = false;
      parent.add(mesh);
      return mesh;
    };
    this.crown = fit('pink-shell-crown', coronet(compact, false), this.metal);
    this.circlet = fit('pink-prince-circlet', coronet(compact, true), this.metal);
    this.hands = [-1, 1].map(s => fit('pink-prince-glove-' + s, glove(s), this.cloth));

    this.bones = PRINCE_REST.map(() => {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      return b;
    });
    const inverses = PRINCE_REST.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z));
    this.skeleton = new THREE.Skeleton(this.bones, inverses);

    const geo = buildPrinceUniform(compact);
    this.uniform = new THREE.SkinnedMesh(geo, this.cloth);
    this.uniform.name = 'pink-prince-uniform';
    this.uniform.castShadow = true;
    this.uniform.receiveShadow = true;
    this.uniform.frustumCulled = false;
    this.uniform.visible = false;
    this.uniform.matrixAutoUpdate = false;
    for (const b of this.bones) this.uniform.add(b);
    this.uniform.bind(this.skeleton, new THREE.Matrix4());
    parent.add(this.uniform);
  }

  applyPose(
    origin: THREE.Vector3,
    facing: number,
    height: number,
    positions: readonly THREE.Vector3[],
    quaternions: readonly THREE.Quaternion[],
    gloveTargetMatrices: readonly THREE.Matrix4[],
  ) {
    this.uniform.matrix.makeRotationY(facing)
      .scale(this.scaleVec.setScalar(height))
      .setPosition(origin);
    this.uniform.matrixWorldNeedsUpdate = true;
    for (let i = 0; i < P_BONES; i++) {
      this.bones[i].matrix.compose(positions[i], quaternions[i], this.scaleVec.set(1, 1, 1));
      this.bones[i].matrixWorldNeedsUpdate = true;
    }
    this.uniform.visible = true;
    this.uniform.updateMatrixWorld(true);

    for (let j = 0; j < 2; j++) {
      const hand = this.hands[j];
      hand.matrixAutoUpdate = false;
      hand.matrix.copy(this.uniform.matrix).multiply(gloveTargetMatrices[j]);
      hand.matrix.decompose(hand.position, hand.quaternion, hand.scale);
      hand.matrixWorldNeedsUpdate = true;
      hand.visible = true;
    }
  }

  dispose() {
    this.uniform.removeFromParent();
    this.uniform.geometry.dispose();
    this.skeleton.dispose();
    for (const mesh of [this.crown, this.circlet, ...this.hands]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.metal.dispose();
    this.cloth.dispose();
  }
}
