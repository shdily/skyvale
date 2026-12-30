// Small Magic v2.2.1, src/ruin.js (piece) and src/structures.js (bonded courses).
// MIT, Copyright (c) 2026 Patch. One unit box is reused for the masonry and tiles in a sector.
import * as THREE from 'three';
import { passClip } from '../passClip';
import { MirrorPass } from '../mirrorHorizon';
import { horizonFor } from '../terrainHorizon';
import { painterlyAir } from './air';
import { continentSurface } from './ground';
import { shadowed } from './paint';
import { HALL_LIGHT } from './hallLight';
import { FORT_STONE, drumCourses } from './harborFort';
import { stairStone } from '../royalSurface';

const varyings = `
  varying vec3 vWorld, vLocal;
  flat varying vec3 vHalf, vFace, vNl, vSeed;
  flat varying vec2 vLook;
`;

const pieceLight = (masonry:boolean) => `
  float pL = smoothstep(-0.05, 0.5, dot(pN, uSun)) * sunReach();
  vec3 pSky = mix(cloudSky(), vec3(dot(cloudSky(), vec3(0.3333))), 0.6 * grey);
  vec3 pFill = pSky * (0.7 + 0.5 * (pN.y * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * (1.0 - pN.y) * 0.8;
  ${masonry?'pFill = hallLight(vWorld,pN,fortLight(vWorld,pN,pFill),pL);':''}
  vec3 pC = pAlb * (cloudSun() * pL + pFill);
  pC += pAlb * (lampsOnFace(vWorld,pN) + stormLight(vWorld,pN));
  gl_FragColor = vec4(air(pC, vWorld), 1.0);`;

export function createPieceMaterial() {
  const material = shadowed(painterlyAir(), {
    key: 'painted-building-piece',
    vertexPars: varyings + 'attribute vec2 aLook;',
    vertex: `#include <begin_vertex>
      mat4 piece = modelMatrix * instanceMatrix;
      vec3 scale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vLocal = position * scale;
      vHalf = scale * 0.5;
      vNl = normal;
      vFace = normalize(mat3(piece) * (normal / scale));
      vWorld = (piece * vec4(position, 1.0)).xyz;
      vLook = vec2(aLook.x, piece[1].y < 0.0 ? 1.0 : -1.0);
      // Unsplit meshes bind one component. WebGL supplies zero for y.
      float pId = (float(gl_InstanceID) + aLook.y) + aLook.x * 31.0;
      vSeed = fract(sin(vec3(pId * 12.9898, pId * 78.233, pId * 37.719)) * 43758.5453);`,
    fragmentPars: varyings + FORT_STONE + HALL_LIGHT + 'uniform sampler2D landData; uniform vec3 landMap;',
    fragment: `
      vec3 pN = normalize(vFace), nl = abs(vNl), vTint = diffuseColor.rgb;
      vec3 pE = vHalf - abs(vLocal);
      float pEdge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z));
      float seamPx = max(.001, fwidth(pEdge));
      vec3 pAlb = vTint * (0.9 + 0.2 * vSeed.y);
      float grey = 1.0;
      vec3 transmitted = vec3(0.0);
      if (vLook.x < -1.5) {
        // Glazed stone and gilt. Narrow borders are laid along the local
        // axes of an individual inlay, rather than across the whole floor.
        float fine = max(fwidth(vLocal.x),fwidth(vLocal.z));
        float border = min(pE.x,pE.z);
        float rim = (1.-smoothstep(.008,.028+fine,border))*min(1.,.048/max(.001,fine));
        vec2 ink = vLocal.xz*vec2(2.2,6.1)+vSeed.xy;
        float brush = aNoise(ink+.19*aNoise(ink.yx));
        pAlb = vTint*(.89+.16*brush+.05*vSeed.y);
        pAlb += vTint*rim*.27;
        if (min(vHalf.x,vHalf.z)>.5) {
          float stitch = abs(abs(vLocal.x)-1.10);
          float line = (1.-smoothstep(.008,.017+fine,stitch))*min(1.,.032/max(.001,fine));
          pAlb = mix(pAlb,vec3(.89,.55,.23),line*.79);
        }
      } else if (vLook.x < 0.5) {
        vec2 landUV = (vWorld.xz - vec2(landMap.x, 0.0)) / landMap.yz + 0.5;
        vec2 packedHeight = texture2D(landData, landUV).rg;
        float pUp = vWorld.y - mix(-10.0, 175.0, dot(packedHeight, vec2(256.0, 1.0)) / 257.0);
        float damp = 1.0 - smoothstep(0.0, 1.5, pUp + (aNoise(vWorld.xz * 1.7 + vWorld.y) - 0.5) * 0.9);
        pAlb = vTint * mix(0.78, 1.08, vSeed.x) * (0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(vec2(dot(vLocal, vec3(1.3, 1.1, 0.25)) * 2.4 + vSeed.z * 20.0, vLocal.z * 4.0 + vSeed.x * 9.0))));
        pAlb *= 0.9 + 0.1 * smoothstep(0.3, 0.7, aNoise(vWorld.xz * 2.5 + vWorld.y * 0.7));
        float halfWidth = .023 + min(.045,seamPx*.42);
        float ink = 1.-smoothstep(max(0.,.016-seamPx*.5),halfWidth+seamPx*.5,pEdge);
        pAlb *= 1.-.48*ink*min(1.,.055/seamPx);
        // A narrow, worn upper arris continues around each real course.
        float lip = 1.-smoothstep(.006,.018+.62*seamPx,abs(vHalf.y-vLocal.y-.043));
        pAlb += vec3(.096,.071,.042)*lip*(1.-nl.y)*min(1.,.028/seamPx);
        if (vLook.x < -.5) {
          float worn = (1.-smoothstep(.6,2.1,abs(vWorld.z-10.)))*max(pN.y,0.);
          float scrape = aNoise(vWorld.xz*vec2(3.7,22.));
          pAlb *= mix(.85-.18*damp,1.08+.09*scrape,worn);
        } else {
          // Vertical faces cannot grow moss. Skip the three volumes when
          // dry rather than evaluating 24 hashes for a zero blend.
          if (pN.y > .55) {
            float moss = smoothstep(.55,.9,pN.y)*smoothstep(.42,.7,aNoise3(vWorld*1.6+vSeed.z*5.));
            if (moss > 0.) pAlb=mix(pAlb,mix(uG4,uG2,aNoise3(vWorld*3.))*.8,moss*.7);
          }
          if (damp > 0.) {
            pAlb = mix(pAlb*(1.-.28*damp),mix(uG4,uG2,.4)*.7,damp*smoothstep(.35,.7,aNoise3(vWorld*2.3+9.))*.6);
          }
        }
      } else if (vLook.x > 9.5) {
        // Leaded lights. The panes sit behind the stone reveals. Integrate
        // the fine bars over a pixel so they do not sparkle on distant towers.
        vec2 pane = vLocal.xy / vHalf.xy;
        vec2 g = pane * vec2(1.5, 2.5) + 0.5;
        vec2 width = max(fwidth(g), vec2(0.001));
        vec2 lead = 1.0 - smoothstep(vec2(0.04) - width * 0.5,
          vec2(0.07) + width * 0.5, abs(fract(g + 0.5) - 0.5));
        lead = mix(lead, vec2(0.11), smoothstep(vec2(0.35), vec2(1.0), width));
        pAlb = vTint * 0.32;
        transmitted = vTint * (1.25 - 0.5 * length(pane * vec2(0.8, 1.5)))
          * (1.0 - 0.75 * max(lead.x,lead.y));
      } else {
        vec2 t = vLocal.xy;
        float hs = vHalf.y;
        if (nl.z > 0.5 && hs > 0.3) {
          float row = (t.y * vLook.y + hs) / 0.3404, id = floor(row), fr = fract(row), col = t.x / 0.27 + 0.5 * mod(id, 2.0) + vSeed.x, fc = fract(col);
          // The split tiles overlap along the panel's pitch. Differentiate
          // before the half-tile stagger so row breaks never inflate a seam.
          vec2 px = max(fwidth(vec2(t.x/.27,row)),vec2(.001));
          float split = min(fc,1.-fc);
          float foot = fr + .62*(fc-.5)*(fc-.5);
          float cover = 1. - smoothstep(.30,.94,max(px.x,px.y));
          float slate = aHash(vec2(id + vSeed.y * 40.0, floor(col)));
          float shade = 1. - .54*smoothstep(.79-.32*px.y,.86+.32*px.y,foot);
          float joint = 1.-smoothstep(.006,.072+.43*px.x,split);
          shade *= 1.-.39*joint*min(1.,.105/px.x);
          float glint = 1.-smoothstep(.018,.062+.56*px.y,abs(foot-.74));
          vec3 tile = vTint*(.70+.63*slate)*shade;
          tile += vec3(.118,.118,.152)*glint*min(1.,.105/px.y);
          pAlb = mix(.89*vTint,tile,cover);
        }${stairStone} else pAlb *= 0.8;
        grey = 0.0;
      }
      ${pieceLight(true).replace('air(pC, vWorld)', 'air(pC + transmitted, vWorld)')}`,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, continentSurface);
  };
  return material;
}

/** The first UV tile is plain canvas. The third is the guild's mainsail.
 * Carry the print through the lofted cloth so both faces and the reflection
 * use the same registration, including at the corner reinforcements. */
export function createSailMaterial() {
  const pars = 'varying vec2 vCloth; varying vec3 vWorld, vFacing;';
  return shadowed(painterlyAir(), {
    key: 'painted-harbor-canvas', side: THREE.DoubleSide, vertexPars: pars,
    vertex: `#include <begin_vertex>
      vCloth = uv;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vFacing = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: pars + `
      float canvasInk(float d, float pixel) {
        return 1.0-smoothstep(-pixel, pixel, d);
      }
      vec3 sailDye(vec2 uv, float aa, float mainSheet) {
        vec2 border = min(uv,1.-uv);
        float hem = min(border.x,border.y*.82);
        vec3 flax = vec3(.96,.79,.53);
        vec3 lagoon = vec3(.036,.27,.31);
        vec3 gold = vec3(1.,.53,.112);
        vec3 dye = mix(flax,lagoon,canvasInk(hem-.045,aa));
        float mitre = border.x+border.y*.82;
        dye = mix(dye, lagoon, canvasInk(mitre-.155,aa));
        dye = mix(dye, gold, canvasInk(abs(hem-.033)-.005,aa));
        dye = mix(dye, gold, canvasInk(abs(hem-.062)-.004,aa));
        // The rising sun, a pair of crests and three wayfinding stars.
        vec2 p = (uv-vec2(.50,.535))*vec2(1.,.78);
        float r = length(p);
        float ry = p.y-.016;
        float wave = .038*cos(p.x*16.0);
        float shore = p.y+wave+.064;
        float disc = length(vec2(p.x,ry));
        float corona = max(abs(disc-.168)-.008, .01-ry);
        float sun = max(disc-.135, -shore);
        float stars = min(abs(p.x)*.62+abs(p.y-.239)*.34-.017,
          abs(abs(p.x)-.193)*.67+abs(p.y-.123)*.44-.012);
        float mark = canvasInk(min(sun,min(corona,stars)),aa);
        dye = mix(dye, mix(gold,vec3(.86,.208,.056),smoothstep(-.11,.055,-p.y)),mark*mainSheet);
        float breakers = max(r-.221, min(abs(shore+.033)-.025,abs(shore+.105)-.019));
        dye = mix(dye,lagoon,canvasInk(breakers,aa)*mainSheet);
        return dye;
      }`,
    fragment: `
      vec3 pN = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
      float banner = step(3.5,vCloth.x);
      float mainSheet = step(1.5,vCloth.x);
      vec2 uvSail = vCloth - vec2(2.*(mainSheet+banner),0.);
      vec2 pixel = max(fwidth(uvSail),vec2(.0001));
      float printAA = .53*max(pixel.x,pixel.y);
      vec3 pAlb = sailDye(uvSail,printAA,mainSheet);
      if (banner>.5) {
        vec2 crest = vec2(uvSail.x, (uvSail.y-.57)*1.46+.535);
        vec2 edge = min(uvSail,1.-uvSail)*vec2(1.,1.78);
        float hem = min(edge.x,edge.y);
        float shield = length((crest-vec2(.5,.535))*vec2(1.,.78));
        vec3 blue = mix(vec3(.019,.115,.163),vec3(.038,.30,.32),uvSail.y);
        pAlb = mix(blue,sailDye(crest,printAA,1.),canvasInk(shield-.297,printAA));
        float thread = min(abs(shield-.322)-.011,abs(hem-.057)-.015);
        pAlb = mix(pAlb,vec3(1.,.58,.15),canvasInk(thread,printAA));
      }
      float panel = uvSail.x*7.;
      float seam = abs(fract(panel+.5)-.5);
      float stitch = canvasInk(seam-.012,min(.23,3.5*pixel.x));
      float weave = sin(uvSail.x*411.+.85*sin(uvSail.y*17.));
      float grain = aNoise(uvSail*vec2(77.,9.));
      pAlb *= .89 + .115*aHash(vec2(floor(panel),.63)) + .085*grain;
      pAlb *= 1.-.29*stitch*(1.-smoothstep(.004,.038,pixel.x));
      pAlb *= 1.+.058*weave*(1.-smoothstep(.002,.008,pixel.x));
      pAlb *= 1.-.30*smoothstep(.95,1.,uvSail.y);
      // Transmitted light follows incident angle even at the foot of a fold.
      float rear = max(0.,-dot(pN,uSun));
      vec3 glow = pAlb*cloudSun()*(.28*rear+.21*rear*rear)*sunReach();
      float grey = .34;
      ${pieceLight(false).replace('air(pC, vWorld)', 'air(pC + glow, vWorld)')}`,
  });
}

// Keep the authored mesh intact for assembly, picking, animation and the
// shadow cache. Some landmark batches span several valleys. During a render
// only, draw their consecutive runs separately with the original sort key.
const pieces = new WeakMap<THREE.InstancedMesh,PieceRuns>();
const identity = new THREE.Matrix4();
const clip = new THREE.Matrix4(), view = new THREE.Frustum();

const courseLimit=.75;
const leafSize=8;
interface Course {
  page: number;
  box: THREE.Box3;
  first: number;
  end: number;
  leaves?: THREE.Box3[];
}

// The closest corner along each inward plane normal certifies that every
// smaller box is inside. A crossing needs the finer, ordered bounds below.
function crossesEdge({min,max}:THREE.Box3) {
  for(const {normal:n,constant} of view.planes) {
    if(n.x*(n.x>0?min.x:max.x)+n.y*(n.y>0?min.y:max.y)+
       n.z*(n.z>0?min.z:max.z)+constant<0)return true;
  }
  return false;
}

// WEBGL_multi_draw has no firstInstance. A long view of the fort often has
// dozens of short, disjoint courses above the intervening ridge. Keep one
// ordered colour draw per view. Neither the authored buffers nor the shadow
// pages participate in packing. Stable views never re-upload instance data.
class VisibleCourses {
  readonly mesh: THREE.InstancedMesh;
  private readonly runs: Uint32Array;
  private readonly paint: THREE.InstancedBufferAttribute;
  private length=0;

  constructor(private readonly source: THREE.InstancedMesh, capacity: number) {
    this.runs=new Uint32Array(capacity);
    const geometry=new THREE.BoxGeometry();
    const o=this.mesh=new THREE.InstancedMesh(geometry,source.material,0);
    const limit=Math.floor(source.count*courseLimit);
    o.matrixAutoUpdate=o.matrixWorldAutoUpdate=false;
    o.boundingSphere=source.boundingSphere;
    o.instanceMatrix=new THREE.InstancedBufferAttribute(new Float32Array(limit*16),16);
    o.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(limit*3),3);
    this.paint=new THREE.InstancedBufferAttribute(new Float32Array(limit*2),2);
    geometry.setAttribute('aLook',this.paint);
    for(const a of [o.instanceMatrix,o.instanceColor,this.paint])a.setUsage(THREE.DynamicDrawUsage);
  }

  select(runs: Uint32Array, length:number, count:number) {
    const o=this.mesh, source=this.source;
    o.layers.mask=source.layers.mask;
    o.renderOrder=source.renderOrder;
    o.receiveShadow=source.receiveShadow;
    o.count=count;
    let same=0;
    while(same<length && same<this.length && runs[same]===this.runs[same])same++;
    if(same===length && length===this.length)return o;
    this.length=length;
    const src=source.geometry.attributes.aLook.array;
    let at=0, unchanged=0;
    for(let i=0;i<length;i+=2) {
      const first=this.runs[i]=runs[i], end=this.runs[i+1]=runs[i+1];
      if(i+1<same) { at+=end-first; unchanged=at; continue; }
      o.instanceMatrix.array.set(source.instanceMatrix.array.subarray(first*16,end*16),at*16);
      o.instanceColor!.array.set(source.instanceColor!.array.subarray(first*3,end*3),at*3);
      // gl_InstanceID plus this exact integer is still the original seed.
      const offset=first-at;
      for(let j=first;j<end;j++,at++) {
        this.paint.array[at*2]=src[j];
        this.paint.array[at*2+1]=offset;
      }
    }
    // A previously prepared list may have missed the full camera frustum
    // or a render may have been interrupted before its first upload.
    for(const a of [o.instanceMatrix,o.instanceColor!,this.paint]) {
      const first=Math.min(unchanged*a.itemSize,a.updateRanges[0]?.start??Infinity);
      if(first>=count*a.itemSize)continue;
      a.clearUpdateRanges();
      a.addUpdateRange(first,count*a.itemSize-first);
      a.needsUpdate=true;
    }
    return o;
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }
}

class PieceRuns {
  readonly group = new THREE.Object3D();
  private readonly pages: {page:THREE.InstancedMesh; box:THREE.Box3; draw:boolean}[] = [];
  private readonly matrix;
  private readonly color;
  private readonly looks;
  private readonly material;
  private readonly geometry;
  private readonly position;
  private readonly index;
  private owner?: THREE.Object3D;
  private readonly courses: Course[]=[];
  private intervals?:Uint32Array;
  private colour?: VisibleCourses;
  private reflected?: VisibleCourses;
  private displayed: THREE.Object3D=this.group;

  course(i:number, first:number, center:THREE.Vector3, extent:THREE.Vector3, corner:THREE.Vector3) {
    if(!this.refine && this.source.count<10000)return;
    let run=this.courses[this.courses.length-1];
    if(!run || i===first || i-run.first===32) {
      run={first:i,end:i,page:this.pages.length,box:new THREE.Box3()};
      this.courses.push(run);
    }
    let leaf: THREE.Box3 | undefined;
    if(this.refine) {
      const leaves=run.leaves ??= [];
      leaf=leaves[Math.floor((i-run.first)/leafSize)] ??= new THREE.Box3();
    }
    run.box.expandByPoint(corner.subVectors(center,extent));
    leaf?.expandByPoint(corner);
    run.box.expandByPoint(corner.addVectors(center,extent));
    leaf?.expandByPoint(corner);
    run.end++;
  }

  private pack(mirror:boolean, horizon:{hides(box:THREE.Box3):boolean}) {
    const runs=this.intervals!;
    let n=0, kept=0;
    for(const {first,end,box,page,leaves} of this.courses) {
      if(!this.pages[page].draw || !view.intersectsBox(box))continue;
      // Keep the deep fort's original 32-stone ridge proof. At the nearby
      // harbor only refine clipping, with no extra terrain queries.
      if(this.source.count>=10000 && horizon.hides(box))continue;
      const split=leaves && leaves.length>1 && crossesEdge(box);
      for(let i=first;i<end;) {
        const start=i;
        i=split?Math.min(i+leafSize,end):end;
        if(split && !view.intersectsBox(leaves[(start-first)/leafSize]))continue;
        kept+=i-start;
        if(n && runs[n-1]===start)runs[n-1]=i;
        else { runs[n++]=start; runs[n++]=i; }
      }
      // The cost of compacting and uploading a nearly complete sector
      // would outweigh the small reduction in submitted vertices.
      if(kept>this.source.count*courseLimit)return;
    }
    if(!n)return;
    const pack=mirror ? (this.reflected??=new VisibleCourses(this.source,runs.length))
                      : (this.colour??=new VisibleCourses(this.source,runs.length));
    return pack.select(runs,n,kept);
  }

  constructor(private readonly source: THREE.InstancedMesh, private readonly refine:boolean) {
    this.geometry = source.geometry;
    this.position = this.geometry.attributes.position;
    this.index = this.geometry.index;
    this.material = source.material;
    this.matrix = source.instanceMatrix;
    this.color = source.instanceColor!;
    this.looks = this.geometry.attributes.aLook as THREE.BufferAttribute;
    this.group.matrixAutoUpdate = this.group.matrixWorldAutoUpdate = false;
    this.geometry.addEventListener('dispose',()=>{
      pieces.delete(source);
      this.colour?.dispose();
      this.reflected?.dispose();
      for (const {page} of this.pages) { page.dispose(); page.geometry.dispose(); }
    });
  }

  finishCourses() {
    let capacity=0;
    for(const {box,leaves} of this.courses) {
      capacity+=leaves?.length??1;
      box.expandByScalar(.05);
      if(leaves)for(const leaf of leaves)leaf.expandByScalar(.05);
    }
    if(capacity)this.intervals=new Uint32Array(2*capacity);
  }

  add(first: number, end: number, box: THREE.Box3, paint: Float32Array) {
    const geometry = new THREE.BoxGeometry(), count = end-first;
    geometry.setAttribute('aLook',new THREE.InstancedBufferAttribute(paint.subarray(first*2,end*2),2));
    const page = new THREE.InstancedMesh(geometry,this.material,0);
    const range = {page,box,draw:true};
    this.pages.push(range);
    page.instanceMatrix = new THREE.InstancedBufferAttribute(this.matrix.array.subarray(first*16,end*16),16);
    page.instanceColor = new THREE.InstancedBufferAttribute(this.color.array.subarray(first*3,end*3),3);
    page.count = count;
    // Keep the common sphere for the renderer's opaque sort and the same
    // relative order of coplanar courses. The tighter test uses the box.
    page.boundingSphere = this.source.boundingSphere;
    page.matrixAutoUpdate = page.matrixWorldAutoUpdate = false;
    box.expandByScalar(.05);
    page.onBeforeRender = () => { page.count = range.draw ? count : 0; };
    page.onBeforeShadow = (_r,_o,_c,light) => {
      // A player or mirror crop can never reject a shadow caster.
      view.setFromProjectionMatrix(passClip(clip,light));
      page.count = view.intersectsBox(box) ? count : 0;
    };
    page.onAfterShadow = page.onAfterRender = () => { page.count = count; };
    this.group.add(page);
  }

  show(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const o = this.source, m = o.material;
    if (!o.parent || o.children.length || !o.visible || !o.frustumCulled || !o.matrixWorld.equals(identity) ||
        o.geometry !== this.geometry || o.instanceMatrix !== this.matrix || o.instanceColor !== this.color ||
        this.geometry.attributes.aLook !== this.looks || this.matrix.version || this.color.version ||
        this.geometry.index !== this.index || !this.index || this.index.version ||
        this.geometry.attributes.position !== this.position || !(this.position instanceof THREE.BufferAttribute) ||
        this.position.version || this.geometry.drawRange.start || this.geometry.drawRange.count !== Infinity ||
        this.looks.version || o.count !== this.matrix.count || o.customDepthMaterial || o.customDistanceMaterial ||
        m !== this.material || !(m instanceof THREE.MeshLambertMaterial) || m.transparent || m.wireframe ||
        !m.visible || !m.depthTest || m.depthFunc !== THREE.LessEqualDepth || m.polygonOffset || m.displacementMap ||
        o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || o.onAfterRender !== THREE.Object3D.prototype.onAfterRender ||
        o.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow || o.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow) return;
    const index = o.parent.children.indexOf(o);
    if (index<0 || this.owner) return;
    const mirror = MirrorPass.current(renderer,scene,camera);
    const primary = mirror ? undefined : horizonFor(camera,o);
    const horizon = mirror ?? (primary?.mirror.completeSurface(scene,camera) ? primary : undefined);
    let draws=0, kept=0;
    for (const range of this.pages) {
      range.draw = view.intersectsBox(range.box) && !horizon?.hides(range.box);
      if (range.draw) { draws++; kept+=range.page.instanceMatrix.count; }
    }
    const shadow=renderer.shadowMap;
    const pending = shadow.autoUpdate!==false || shadow.needsUpdate!==false;
    // Pending shadow refreshes always see the original pages. The colour
    // proxy is only eligible when there is no light pass to serve.
    if(this.intervals && !pending && horizon && kept && camera.layers.test(o.layers) &&
       m.customProgramCacheKey()==='painted-building-piece' && !m.clippingPlanes?.length &&
       !m.stencilWrite && !m.alphaTest && !m.alphaHash && !m.alphaToCoverage) {
      const packed=this.pack(!!mirror,horizon);
      if(packed) {
        this.displayed=packed;
        packed.parent=this.owner=o.parent;
        o.parent.children[index]=packed;
        return;
      }
    }
    // A whole fort in view should remain a single draw. Split only when
    // culling saves at least 768 boxes (9,216 triangles) per extra draw.
    if (kept===o.count || o.count-kept < (draws-1)*768) return;
    this.displayed=this.group;
    this.group.parent = this.owner = o.parent;
    o.parent.children[index] = this.group;
    for (const {page:p,draw} of this.pages) {
      p.visible = draw || pending;
      p.layers.mask = o.layers.mask;
      p.renderOrder = o.renderOrder;
      p.castShadow = o.castShadow;
      p.receiveShadow = o.receiveShadow;
      p.count = p.instanceMatrix.count;
    }
  }

  restore() {
    const owner = this.owner;
    if (!owner) return;
    const index = owner.children.indexOf(this.displayed);
    if (index>=0) owner.children[index] = this.source;
    this.displayed.parent = null;
    this.owner = undefined;
    for (const {page} of this.pages) page.count = page.instanceMatrix.count;
  }
}

export class MasonryDraws {
  private readonly visible: PieceRuns[] = [];
  collect(mesh: THREE.InstancedMesh) {
    const runs = pieces.get(mesh);
    if (runs) this.visible.push(runs);
  }
  show(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    if (!this.visible.length || scene.overrideMaterial || renderer.clippingPlanes?.length || renderer.xr.isPresenting) return;
    view.setFromProjectionMatrix(passClip(clip,camera));
    for (const runs of this.visible) runs.show(renderer,scene,camera);
  }
  restore() {
    for (const runs of this.visible) runs.restore();
  }
  clear() { this.visible.length = 0; }
}

export class MasonryBatch {
  constructor(private readonly stoneFinish: 'weathered' | 'cut' = 'weathered') {}
  private matrices: THREE.Matrix4[] = [];
  private colors: THREE.Color[] = [];
  private looks: number[] = [];
  private piece = new THREE.Object3D();

  box(x: number, y: number, z: number, w: number, h: number, d: number,
    yaw: number, color: string, roof = false, pitch = 0, roll = 0) {
    this.piece.position.set(x,y,z);
    this.piece.rotation.set(pitch,yaw,roll,'YXZ');
    this.piece.scale.set(w,h,d);
    this.piece.updateMatrix();
    this.matrices.push(this.piece.matrix.clone());
    this.colors.push(new THREE.Color(color));
    this.looks.push(roof ? 3 : this.stoneFinish === 'cut' ? -1 : 0);
  }

  /** Worn paving still has mortar and damp edges, but no turf on the footpath. */
  threshold(x:number, y:number, z:number, width:number, height:number, depth:number) {
    this.box(x,y,z,width,height,depth,0,'#c4b699');
    this.looks[this.looks.length-1] = -1;
  }

  paver(x:number, y:number, z:number, w:number, h:number, d:number, color:string) {
    this.box(x,y,z,w,h,d,0,color);
    this.looks[this.looks.length-1] = -1;
  }

  inlay(x:number,y:number,z:number,w:number,h:number,d:number,yaw:number,color:string,pitch=0,roll=0) {
    this.box(x,y,z,w,h,d,yaw,color,false,pitch,roll);
    this.looks[this.looks.length-1] = -2;
  }

  stair(x:number,y:number,z:number,w:number,h:number,d:number,color:string,runner=false) {
    this.box(x,y,z,w,h,d,0,color);
    this.looks[this.looks.length-1]=runner?5:4;
  }

  pane(x:number, y:number, z:number, w:number, h:number, d:number, yaw:number, color:string) {
    this.box(x,y,z,w,h,d,yaw,color);
    this.looks[this.looks.length-1] = 10;
  }

  /** Stone drums alternate half a block around the radius on every course. */
  drum(...args:Parameters<MasonryBatch['drumSteps']>) {
    const steps=this.drumSteps(...args);
    while(!steps.next().done) { /* synchronous callers */ }
  }

  *drumSteps(x: number, bottom: number, z: number, r: number, height: number, color: string, windows = false) {
    const {rows,rise,first,last}=drumCourses(r,height);
    const count = windows ? Math.max(8,Math.min(24,Math.ceil(r)*4)) : Math.max(6,Math.min(20,Math.ceil(r*4)));
    const depth = r*0.36;
    const tan = Math.tan(Math.PI/count);
    for (let row=0; row<rows; row++) {
      if(row%3===0)yield;
      const outer = r*(1.04-0.1*row/rows);
      const glazed = windows && row >= first && row < last;
      const stone = windows && (row === first-1 || row === last || row === Math.floor(rows*0.3)) ? '#756866' : color;
      for (let j=0; j<count; j++) {
        // One full headstone over each slit. Its neighbours return into
        // the jambs. Their inner corners are covered by the stone reveals.
        const a = 2*Math.PI*(j+(glazed ? 0 : 0.5*(row%2)))/count;
        if (glazed && j % (count / 4) === 0) continue;
        this.box(x + (outer-depth/2)*Math.sin(a),bottom+(row+0.5)*height/rows,
          z+(outer-depth/2)*Math.cos(a), 2*outer*tan, rise,depth,a,stone);
      }
    }
    if (!windows) return;
    const sill = bottom + first*rise, h = (last-first)*rise;
    const front = r*(1.04-0.1*first/rows);
    const half = front*tan;
    const reveal = Math.min(0.42, depth*0.52);
    const clear = half - Math.min(0.26,half*0.43);
    for (let j=0;j<4;j++) {
      yield;
      const a = j * Math.PI / 2;
      const block = (u: number, v: number, offset: number, w: number, dy: number, d: number, tint: string) => {
        this.box(x + u*Math.cos(a) + (front+offset)*Math.sin(a), sill+v,
          z - u*Math.sin(a) + (front+offset)*Math.cos(a), w,dy,d,a,tint);
      };
      const jamb = half-clear+0.09;
      for (const side of [-1,1]) {
        for (let k=0; k<last-first; k++)
          block(side*(clear+jamb/2), (k+0.5)*rise, 0.07-reveal/2, jamb, rise, reveal+0.20, '#b6a28c');
      }
      block(0,0.01,0,half*2+0.42,0.18,reveal*2+0.42,'#cdbca0');
      block(0,h-0.01,0,half*2+0.30,0.20,reveal*2+0.32,'#c0ad92');
      block(0,h/2,-reveal,2*clear+0.04,h,0.07,'#ffbc59');
      this.looks[this.looks.length-1] = 10;
      block(0,h*0.55,-reveal+0.06,clear*2,0.085,0.12,'#4c3d38');
    }
  }

  roof(...args:Parameters<MasonryBatch['roofSteps']>) {
    const steps=this.roofSteps(...args);
    while(!steps.next().done) { /* synchronous callers */ }
  }

  *roofSteps(x: number, bottom: number, z: number, r: number, h: number, color: string) {
    const sides = 8, halfAngle = Math.PI / sides;
    const apothem = r * Math.cos(halfAngle);
    const slope = Math.hypot(apothem, h);
    const rows = Math.max(4, Math.round(slope / 1.4));
    const pitch = -Math.atan2(apothem, h);
    const ridgePitch = -Math.atan2(r, h);
    const trim = '#' + new THREE.Color(color).lerp(new THREE.Color('#b4a39a'), 0.23).getHexString();
    for (let side = 0; side < sides; side++) {
      yield;
      const yaw = side * 2 * halfAngle;
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      const baseWidth = 2 * r * Math.sin(halfAngle);
      this.box(x + nx * apothem, bottom, z + nz * apothem, baseWidth + 0.14,
        0.22, 0.35, yaw, trim, true);
      for (let row = 0; row < rows; row++) {
        const t = (row + 0.5) / rows, run = (1 - t) * apothem;
        const width = baseWidth * (1 - row / rows);
        const tiles = Math.max(1, Math.round(width / 1.3));
        for (let j = 0; j < tiles; j++) {
          const offset = width * ((j + 0.5) / tiles - 0.5);
          this.box(x + run * nx + offset * nz, bottom + h * t, z + run * nz - offset * nx,
            width / tiles + 0.014, slope / rows + 0.065, 0.10, yaw, color, true, pitch);
        }
        const hip = yaw + halfAngle;
        const corner = (1 - t) * r + 0.045;
        this.box(x + corner * Math.sin(hip), bottom + h * t + 0.04, z + corner * Math.cos(hip),
          Math.min(0.28, 0.10 + corner * 0.095), Math.hypot(r,h) / rows + 0.035, 0.16,
          hip, trim, true, ridgePitch);
      }
    }
  }

  /** Small Magic structures.js gable, with the ridge in this building's local X direction. */
  gable(x: number, bottom: number, z: number, length: number, halfSpan: number, yaw: number, tile: string, stone: string) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (along: number, across: number) => [x + c * along + s * across, z - s * along + c * across];
    for (const end of [-1, 1]) {
      const [px, pz] = at(end * length * 0.5, 0);
      for (let row = 0; halfSpan + 0.1 - row * 0.4 >= 0.30; row++) {
        this.box(px, bottom + 0.4 * row + 0.20, pz, 0.20, 0.40,
          2 * (halfSpan + 0.10 - row * 0.40), yaw, stone);
      }
    }
    const ridgeY = bottom + halfSpan + 0.58;
    const eave = halfSpan + 0.55;
    const rows = Math.max(1, Math.round((eave - 0.06) * Math.SQRT2 / 1.4));
    const cols = Math.max(1, Math.round((length + 0.6) / 1.3));
    const dc = (eave - 0.06) / rows, width = (length + 0.6) / cols;
    for (let col = 0; col < cols; col++) {
      const along = (col + 0.5 - cols * 0.5) * width;
      const [rx, rz] = at(along, 0);
      this.box(rx, ridgeY + 0.08, rz, width, 0.10, 0.40, yaw, tile, true);
      for (const side of [-1, 1]) {
        const [ex, ez] = at(along, side * halfSpan);
        this.box(ex, bottom + 0.21, ez, width, 0.42, 0.16, yaw, stone);
        for (let row = 0; row < rows; row++) {
          const across = eave - (row + 0.5) * dc;
          const [px, pz] = at(along, side * (across + 0.05 * Math.SQRT1_2));
          this.box(px, ridgeY - across + 0.05 * Math.SQRT1_2, pz, width, dc * Math.SQRT2, 0.10,
            yaw + (side > 0 ? 0 : Math.PI), tile, true, -Math.PI / 4);
        }
      }
    }
  }

  wall(...args:Parameters<MasonryBatch['wallSteps']>) {
    const steps=this.wallSteps(...args);
    while(!steps.next().done) { /* synchronous callers */ }
  }

  *wallSteps(x: number, bottom: number, z: number, length: number, height: number,
    depth: number, yaw: number, color: string) {
    const course = 0.5;
    const block = 1.1;
    for (let row = 0; row * course < height; row++) {
      if(row%2===0)yield;
      const rowHeight = Math.min(course, height - row * course);
      const joints = [0];
      for (let joint = (row % 2) * block / 2; joint < length - 0.25; joint += block) {
        if (joint > 0.25) joints.push(joint);
      }
      joints.push(length);
      for (let i = 1; i < joints.length; i++) {
        const mid = (joints[i - 1] + joints[i] - length) / 2;
        this.box(x + mid * Math.cos(yaw), bottom + row * course + rowHeight / 2,
          z - mid * Math.sin(yaw), joints[i] - joints[i - 1], rowHeight, depth, yaw, color);
      }
    }
  }

  build(parent: THREE.Group, material: THREE.Material, castShadow: boolean) {
    const steps=this.buildSteps(parent,material,castShadow);
    while(!steps.next().done) { /* synchronous callers */ }
  }

  *buildSteps(parent: THREE.Group, material: THREE.Material, castShadow: boolean) {
    if (!this.matrices.length) return;
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(this.looks),1));
    // Supplying a pre-sized attribute avoids the all-identity loop in
    // InstancedMesh's constructor. Bounds use the same rounded transforms
    // and ordered union as computeBoundingSphere().
    const count=this.matrices.length;
    const mesh = new THREE.InstancedMesh(geometry,material,0);
    let attached=false;
    try {
      mesh.count=count;
      mesh.instanceMatrix=new THREE.InstancedBufferAttribute(new Float32Array(count*16),16);
      mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(count*3),3);
      mesh.castShadow=castShadow;
      mesh.receiveShadow=true;
      geometry.computeBoundingSphere();
      const local=geometry.boundingSphere!, part=new THREE.Sphere(), matrix=new THREE.Matrix4();
      const sphere=mesh.boundingSphere=new THREE.Sphere();
      const runs = count>=3000 && parent.name.startsWith('landmarks-') &&
        material.customProgramCacheKey()==='painted-building-piece'
        ? new PieceRuns(mesh,parent.name==='landmarks-dawn'||parent.name==='landmarks-tide') : undefined;
      const paint = runs && new Float32Array(2*count);
      const previous=new THREE.Vector3(), centre=new THREE.Vector3(), origin=new THREE.Vector3();
      const extent=new THREE.Vector3(), corner=new THREE.Vector3();
      let box=new THREE.Box3(), first=0;
      for(let i=0;i<count;i++) {
        if((i&127)===0)yield;
        mesh.setMatrixAt(i,this.matrices[i]);
        mesh.setColorAt(i,this.colors[i]);
        mesh.getMatrixAt(i,matrix);
        sphere.union(part.copy(local).applyMatrix4(matrix));
        if (runs && paint) {
          centre.setFromMatrixPosition(matrix);
          // Separate the bridge from the distant towers, but keep nearby
          // walls together. No reorder, spatial sort or per-frame copying.
          if (i>first && (centre.distanceToSquared(previous)>72*72 ||
              (i-first>=256 && centre.distanceToSquared(origin)>56*56))) {
            runs.add(first,i,box,paint);
            first=i;
            box=new THREE.Box3();
          }
          if (first===i) origin.copy(centre);
          previous.copy(centre);
          const e=matrix.elements;
          extent.set(Math.abs(e[0])+Math.abs(e[4])+Math.abs(e[8]),
            Math.abs(e[1])+Math.abs(e[5])+Math.abs(e[9]),
            Math.abs(e[2])+Math.abs(e[6])+Math.abs(e[10])).multiplyScalar(.5);
          box.expandByPoint(corner.subVectors(centre,extent));
          box.expandByPoint(corner.addVectors(centre,extent));
          runs.course(i,first,centre,extent,corner);
          paint[i*2]=this.looks[i];
          paint[i*2+1]=first;
        }
      }
      if (runs && paint && first) {
        runs.add(first,count,box,paint);
        runs.finishCourses();
        pieces.set(mesh,runs);
      }
      parent.add(mesh);
      attached=true;
    } finally {
      if(!attached) { mesh.dispose();geometry.dispose(); }
    }
  }
}
