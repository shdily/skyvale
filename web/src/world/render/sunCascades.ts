import * as THREE from 'three';
import { groveCasterBoxes } from './groveTiles';
import { staticShadowParts } from './staticBatches';
import { prepareHandheldShadow } from './painterly/handheld';
import { passClip, resetPassWindow, setPassWindow, setShadowPatches } from './passClip';

// The regular sun remains first in Three's stable shadow-light order. The
// second, zero-radiance directional light only contributes a tighter map.
// Sample one PCF kernel in either interior and both only in the overlap.
export const CASCADE_REACH = /* glsl */ `
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if (!receiveShadow) return 1.0;
  #if NUM_DIR_LIGHT_SHADOWS > 1
    vec3 nc = vDirectionalShadowCoord[1].xyz / vDirectionalShadowCoord[1].w;
    vec2 edge = abs(nc.xy-.5);
    float fade = smoothstep(.32,.48,max(max(edge.x,edge.y),abs(nc.z-.5)));
    float closeReach = 1.;
    if (fade < 1.) {
      DirectionalLightShadow n = directionalLightShadows[1];
      closeReach = getShadow(directionalShadowMap[1], n.shadowMapSize, n.shadowIntensity,
        n.shadowBias, n.shadowRadius, vDirectionalShadowCoord[1]);
      if (fade <= 0.) return closeReach;
    }
  #endif
  DirectionalLightShadow s = directionalLightShadows[0];
  float wideReach = getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowIntensity,
    s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]);
  #if NUM_DIR_LIGHT_SHADOWS > 1
    return mix(closeReach,wideReach,fade);
  #else
    return wideReach;
  #endif
#else
  return 1.0;
#endif
`;

const span = 48;
const basis = new THREE.Matrix4(), zero = new THREE.Vector3();
const xAxis = new THREE.Vector3(), yAxis = new THREE.Vector3(), zAxis = new THREE.Vector3();

// Use the current light direction, independent of camera rotation and the
// previous shadow camera. Quantising a point in its own translated frame
// always yields zero and does not anchor the texels to the world.
export function snapSunFocus(out: THREE.Vector3, focus: THREE.Vector3, direction: THREE.Vector3,
                             up: THREE.Vector3, stepX: number, stepY: number, stepZ = 0) {
  basis.lookAt(direction,zero,up).extractBasis(xAxis,yAxis,zAxis);
  const x = xAxis.dot(focus), y = yAxis.dot(focus), z = zAxis.dot(focus);
  return out.copy(focus).addScaledVector(xAxis,Math.round(x/stepX)*stepX-x)
    .addScaledVector(yAxis,Math.round(y/stepY)*stepY-y)
    .addScaledVector(zAxis,stepZ ? Math.round(z/stepZ)*stepZ-z : 0);
}


// Project four height bands of the active canopy directly into the light's
// view. The full wind sweep fits each band, including the rotating corners.
// The registered world box still bounds the result from outside.
type CrownBand = { lo:number; hi:number; reach:number; card:number; wind:number };
const crownBands=new WeakMap<THREE.BufferGeometry,CrownBand[]>();
const identity=new THREE.Matrix4();
function crownProfile(tree:THREE.InstancedMesh) {
  if (!identity.equals(tree.matrixWorld)) return;
  const g=tree.geometry, known=crownBands.get(g);
  if (known) return known;
  const {position:p,dabSize:size,dabCorner:corner,brush}=g.attributes;
  if (!g.boundingSphere || !size || !brush || !corner || p.count%4) return;
  const {radius,center}=g.boundingSphere;
  if (!Number.isFinite(radius) || radius<=0) return;
  const low=center.y-radius, step=2/radius;
  const bins=Array.from({length:4},()=>({lo:Infinity,hi:-Infinity,reach:0,card:0,wind:0}));
  // Registered crowns have four identical centres per card. The corner
  // direction can rotate through a full circle in the light's view.
  for(let i=0;i<p.count;i+=4) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const band=bins[Math.max(0,Math.min(3,Math.floor((y-low)*step)))];
    const sizeX=size.getX(i),sizeY=size.getY(i);
    const card=Math.sqrt(sizeX*sizeX+sizeY*sizeY);
    band.lo=Math.min(band.lo,y);
    band.hi=Math.max(band.hi,y);
    band.reach=Math.max(band.reach,Math.sqrt(x*x+z*z)+card);
    band.card=Math.max(band.card,card);
    band.wind=Math.max(band.wind,Math.abs(brush.getW(i)));
  }
  const bands=bins.filter(b=>b.hi>=b.lo);
  crownBands.set(g,bands);
  return bands;
}

function trimCrown(rect:THREE.Vector4,tree:THREE.InstancedMesh,index:number,bands:CrownBand[],
                   matrix:THREE.Matrix4,size:number) {
  if (rect.x>=rect.z || rect.y>=rect.w) return;
  const e=matrix.elements,a=tree.instanceMatrix.array,j=index*16;
  const x=a[j],y=a[j+1],z=a[j+2],u=a[j+4],v=a[j+5],w=a[j+6];
  const scale=Math.sqrt(Math.max(x*x+y*y+z*z,u*u+v*v+w*w));
  for(let axis=0;axis<2;axis++) {
    const ax=e[axis],ay=e[axis+4],az=e[axis+8];
    const origin=ax*a[j+12]+ay*a[j+13]+az*a[j+14]+e[axis+12];
    const i=ax*x+ay*y+az*z,up=ax*u+ay*v+az*w;
    const k=ax*a[j+8]+ay*a[j+9]+az*a[j+10];
    const radial=Math.sqrt(i*i+k*k);
    const perMeter=Math.sqrt(ax*ax+ay*ay+az*az);
    // The centre rotates in tree space. The painted corner rotates after
    // nonuniform scaling, so cover any difference in projected radius.
    const extra=Math.max(0,perMeter*scale-radial);
    // The maximum gust at wind speed 2 is .66 m across and .06 m up.
    const wind=.66*(Math.abs(ax)+Math.abs(az))+.06*Math.abs(ay);
    let min=Infinity,max=-Infinity;
    for(let b=0;b<bands.length;b++){
      const band=bands[b];
      const r=radial*band.reach+extra*band.card+wind*band.wind;
      min=Math.min(min,up*(up>=0?band.lo:band.hi)-r);
      max=Math.max(max,up*(up>=0?band.hi:band.lo)+r);
    }
    const l=Math.floor((origin+min)*size)-3, h=Math.ceil((origin+max)*size)+3;
    if(axis===0){rect.x=Math.max(rect.x,l);rect.z=Math.min(rect.z,h);}
    else {rect.y=Math.max(rect.y,l);rect.w=Math.min(rect.w,h);}
  }
}

interface Stamp {
  pose: THREE.Matrix4;
  geometry: THREE.BufferGeometry;
  version: number;
  indexVersion: number;
  instanceVersion: number;
  materialId: number;
  materialVersion: number;
  instances: number;
  start: number;
  count: number;
  generation: number;
  close: boolean;
  wide: boolean;
  rect: THREE.Vector4;
  farRect: THREE.Vector4;
  windows: number;
  positiveDepth: boolean;
  trees?: THREE.Vector4[];
  pendingTrees?:boolean;
}

// Keep several disjoint shadow updates on the existing texture. A single
// union of two actors on opposite shores would also redraw the whole valley.
// Rectangles use integer [left,bottom,right,top) coordinates until finish().
// The ordinary path bounds repeated scene walks. For a PCF colour map
// with a disposable depth attachment, more patches cost only small clears.
const maxViews = 3, maxWindows = 10;
function extraArea(a: THREE.Vector4,b: THREE.Vector4) {
  return (Math.max(a.z,b.z)-Math.min(a.x,b.x))*(Math.max(a.w,b.w)-Math.min(a.y,b.y)) -
    (a.z-a.x)*(a.w-a.y) - (b.z-b.x)*(b.w-b.y) +
    .8*Math.max(0,Math.min(a.z,b.z)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.w,b.w)-Math.max(a.y,b.y));
}
function expand(a: THREE.Vector4,b: THREE.Vector4) {
  a.set(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.max(a.z,b.z),Math.max(a.w,b.w));
}
class ShadowWindows {
  readonly rects = Array.from({length:maxWindows+1},()=>new THREE.Vector4());
  readonly envelope=new THREE.Vector4();
  // Reuse the exact pair scores as long as both rectangles are unchanged.
  // 10 patches plus a candidate need less than 1 KiB of scratch space.
  private readonly costs=new Float64Array((maxWindows+1)*(maxWindows+1));
  count = 0;
  limit = maxWindows;
  add(rect: THREE.Vector4) {
    if (rect.z<=rect.x || rect.w<=rect.y) return;
    const list=this.rects;
    // Clusters usually repeat across all pieces of an animated rig.
    for(let i=0;i<this.count;i++) {
      const r=list[i];
      if (r.x<=rect.x && r.y<=rect.y && r.z>=rect.z && r.w>=rect.w) return;
    }
    list[this.count++].copy(rect);
    this.updateCosts(this.count-1);
    this.reduce(this.limit);
  }
  private updateCosts(at:number) {
    const list=this.rects, costs=this.costs, stride=maxWindows+1;
    for(let i=0;i<at;i++) costs[i*stride+at]=extraArea(list[i],list[at]);
    for(let i=at+1;i<this.count;i++) costs[at*stride+i]=extraArea(list[at],list[i]);
  }
  reduce(limit:number) {
    const list=this.rects;
    for(;;) {
      let a=-1, b=-1, best=this.count>limit ? Infinity : 0;
      for(let i=0;i<this.count;i++) for(let j=i+1;j<this.count;j++) {
        const cost=this.costs[i*(maxWindows+1)+j];
        if(cost<=best) { a=i;b=j;best=cost; }
      }
      if(a<0)return;
      expand(list[a],list[b]);
      const last=--this.count;
      if (b!==last) {
        list[b].copy(list[last]);
        this.updateCosts(b);
      }
      this.updateCosts(a);
    }
  }
  // When a whole caster fits in one patch, draw it only there. Large
  // background surfaces spanning several patches still populate each.
  mask(rect: THREE.Vector4) {
    if (rect.z<=rect.x || rect.w<=rect.y) return 0;
    let mask=0;
    for(let i=0;i<this.count;i++) {
      const r=this.rects[i], right=r.x+r.z, top=r.y+r.w;
      if (r.x<=rect.x && r.y<=rect.y && right>=rect.z && top>=rect.w) return 1<<i;
      if (r.x<rect.z && r.y<rect.w && right>rect.x && top>rect.y) mask |= 1<<i;
    }
    return mask;
  }
  finish() {
    const full=this.envelope.copy(this.rects[0]);
    for(let i=0;i<this.count;i++) {
      expand(full,this.rects[i]);
      const r=this.rects[i];
      r.z-=r.x;
      r.w-=r.y;
    }
    full.z-=full.x;
    full.w-=full.y;
  }
}

/** Track both projections independently. Cached depth includes moving
 * casters as well as scenery. Repaint old and new footprints from all
 * overlapping surfaces, even when a caster vanishes or switches LOD. */
export class SunCascades {
  readonly near = new THREE.DirectionalLight(0xffffff,0);
  private readonly direction = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly vp = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly projected = new THREE.Vector3();
  private readonly partRect = new THREE.Vector4();
  private readonly stamps = new WeakMap<THREE.Mesh,Stamp>();
  private previous: Stamp[] = [];
  private current: Stamp[] = [];
  private generation = 0;
  private left = 0;
  private bottom = 0;
  private right = 0;
  private top = 0;
  private full = true;
  private active = false;
  private extensions?: THREE.WebGLRenderer['extensions'];
  private readonly sunAuto: boolean;
  private readonly nearSize: number;
  private readonly windows = new ShadowWindows();
  private readonly wideFrustum = new THREE.Frustum();
  private readonly wideProjection = new THREE.Matrix4();
  private readonly lightPosition = new THREE.Vector3();
  private readonly lightTarget = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private wideFull = true;
  private depthMask = false;
  private readonly patchPool = Array.from({length:maxWindows},()=>new THREE.Frustum());
  private readonly activePatches: THREE.Frustum[] = [];
  private wideTarget?: THREE.WebGLRenderTarget | null;
  private renderer?: THREE.WebGLRenderer;
  private readonly restoreWide: () => void;

  constructor(private readonly sun: THREE.DirectionalLight, group: THREE.Group, compact: boolean) {
    const light = this.near, shadow = light.shadow;
    this.sunAuto = sun.shadow.autoUpdate;
    light.name = 'near-sun';
    light.castShadow = sun.castShadow;
    const size = this.nearSize = Math.min(compact ? 768 : 1536, sun.shadow.mapSize.x);
    shadow.mapSize.set(size,size);
    shadow.autoUpdate = false;
    Object.assign(shadow.camera,{
      left:-span/2, right:span/2, top:span/2, bottom:-span/2,
      near:sun.shadow.camera.near, far:sun.shadow.camera.far,
    });
    shadow.camera.updateProjectionMatrix();
    if (compact) prepareHandheldShadow(light);
    else shadow.map = new THREE.WebGLRenderTarget(size,size,{
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false,
    });
    shadow.map!.texture.name = 'near-sun.shadowMap';
    const update = shadow.updateMatrices.bind(shadow);
    shadow.updateMatrices = source => {
      update(source);
      if (shadow.map?.scissorTest) {
        shadow.getFrustum().setFromProjectionMatrix(passClip(this.vp,shadow.camera));
      }
    };
    // r170 clears the current render target once, then calls updateMatrices
    // for every shadow viewport. Keep its viewport and PCF lattice full size.
    // Clear every patch before any draw. Overlapping clears after a draw
    // would erase surfaces already supplied by a neighbouring patch.
    const far = sun.shadow;
    const viewport = far.getViewport, count = far.getViewportCount, updateFar = far.updateMatrices;
    const frustum=far.getFrustum(), intersects=frustum.intersectsObject;
    let window=0;
    frustum.intersectsObject = object => {
      if (!intersects.call(frustum,object)) return false;
      if (this.windows.count<2) return true;
      const stamp=this.stamps.get(object as THREE.Mesh);
      if (!stamp || stamp.generation!==this.generation) return true;
      if (stamp.windows<0) stamp.windows=this.windows.mask(stamp.farRect);
      return this.depthMask ? stamp.windows!==0 : !!(stamp.windows & (1<<window));
    };
    far.getViewportCount = () => this.depthMask ? 1 : Math.max(1,this.windows.count);
    far.getViewport = () => viewport.call(far,0);
    far.updateMatrices = (source, index=0) => {
      updateFar.call(far,source);
      this.wideTarget=far.map;
      if (!far.map?.scissorTest || !this.windows.count) return;
      const rect=this.depthMask ? this.windows.envelope : this.windows.rects[index];
      window=index;
      if (this.depthMask) this.protectCachedDepth(far.map);
      else if (this.windows.count>1) {
        const renderer=this.renderer!;
        if (index===0) {
          // The renderer has just cleared rect 0. Reuse its exact colour,
          // depth, masks and viewport for the other disjoint rectangles.
          for (let i=1;i<this.windows.count;i++) {
            renderer.state.scissor(this.windows.rects[i]);
            renderer.clear(true,true,false);
          }
        }
        renderer.state.scissor(rect);
      }
      setPassWindow(far.camera,rect,far.map.width,far.map.height);
      far.getFrustum().setFromProjectionMatrix(passClip(this.vp,far.camera));
    };
    this.restoreWide = () => {
      frustum.intersectsObject=intersects;
      far.updateMatrices=updateFar;
      far.getViewport=viewport;
      far.getViewportCount=count;
      if (far.map) far.map.scissorTest=false;
      resetPassWindow(far.camera);
    };
    group.add(light,light.target);
  }

  begin(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const {sun, near} = this, far = sun.shadow, close = near.shadow;
    this.windows.count=0;
    const depth=renderer.state?.buffers?.depth;
    const scissor=typeof renderer.state?.scissor==='function';
    this.depthMask=scissor && renderer.shadowMap.type===THREE.PCFShadowMap && !!far.map?.depthBuffer &&
      !renderer.capabilities?.logarithmicDepthBuffer && !renderer.capabilities?.reverseDepthBuffer &&
      typeof depth?.setClear==='function' && depth.getReversed?.()===false;
    this.windows.limit=this.depthMask ? maxWindows : scissor ? maxViews : 1;
    if (far.map) far.map.scissorTest=false;
    resetPassWindow(far.camera);
    this.active = renderer.shadowMap.enabled && sun.castShadow && sun.visible &&
      !!sun.parent?.visible && sun.parent.parent !== null && camera.layers.test(sun.layers);
    near.visible = sun.visible;
    near.castShadow = sun.castShadow;
    if (!this.active) {
      far.autoUpdate = this.sunAuto;
      this.extensions = undefined;
      return;
    }
    this.renderer=renderer;
    const c=far.camera;
    let refresh = !far.map || this.wideTarget!==far.map || this.extensions !== renderer.extensions ||
      renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate || far.needsUpdate ||
      renderer.shadowMap.type===THREE.VSMShadowMap || !this.wideProjection.equals(c.projectionMatrix) ||
      !this.lightUp.equals(c.up);
    this.extensions = renderer.extensions;
    far.autoUpdate = false;
    this.direction.subVectors(sun.position,sun.target.position);
    if (refresh || !sun.position.equals(this.lightPosition) || !sun.target.position.equals(this.lightTarget)) {
      snapSunFocus(this.focus,sun.target.position,this.direction,c.up,
        (c.right-c.left)/far.mapSize.x,(c.top-c.bottom)/far.mapSize.y);
      sun.target.position.copy(this.focus);
      sun.position.copy(this.focus).add(this.direction);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
      // Calling applyLook with unchanged sunlight can introduce roundoff
      // from the world -> light -> world snap. Ignore only sub-nanometre noise.
      refresh ||= sun.position.distanceToSquared(this.lightPosition)>1e-18 ||
        sun.target.position.distanceToSquared(this.lightTarget)>1e-18;
    }
    far.needsUpdate=this.wideFull=refresh;
    if(refresh) {
      this.lightPosition.copy(sun.position);
      this.lightTarget.copy(sun.target.position);
      this.wideProjection.copy(c.projectionMatrix);
      this.lightUp.copy(c.up);
      far.updateMatrices(sun);
      this.wideFrustum.copy(far.getFrustum());
    }

    // Anchor to 64-texel (32 on handheld) cells. A turn in place reuses the
    // same map. Moving between cells keeps the PCF lattice aligned.
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const step = (this.nearSize >= 1536 ? 64 : 32)*span/this.nearSize;
    snapSunFocus(this.focus,this.eye,this.direction,close.camera.up,step,step,8);
    this.full = refresh || close.needsUpdate || near.target.position.distanceToSquared(this.focus) > 1e-9;
    if (this.full) {
      near.target.position.copy(this.focus);
      near.position.copy(this.focus).add(this.direction);
      near.target.updateMatrixWorld();
      near.updateMatrixWorld();
      close.bias = far.bias;
      close.normalBias = far.normalBias;
      close.radius = far.radius;
      close.intensity = far.intensity;
    }
    close.map!.scissorTest = false;
    resetPassWindow(close.camera);
    close.updateMatrices(near);
    this.generation++;
    this.left = this.bottom = 1;
    this.right = this.top = 0;
  }

  private dirty(rect: THREE.Vector4) {
    this.left = Math.min(this.left,rect.x);
    this.bottom = Math.min(this.bottom,rect.y);
    this.right = Math.max(this.right,rect.z);
    this.top = Math.max(this.top,rect.w);
  }

  // PCF samples the packed depth in map.texture, never the depth buffer.
  // Protect cached colour in the holes between patches with a depth floor.
  // Only strictly positive fragments using normal depth tests may use this
  // path. The other path replays each scissor separately, with no floor.
  private protectCachedDepth(map:THREE.WebGLRenderTarget) {
    const renderer=this.renderer!, state=renderer.state, depth=state.buffers.depth;
    const {rects,count,envelope}=this.windows, camera=this.sun.shadow.camera;
    state.scissor(envelope);
    depth.setClear(0);
    try { renderer.clear(false,true,false); }
    finally { depth.setClear(1); }
    this.activePatches.length=count;
    for(let i=0;i<count;i++) {
      const rect=rects[i];
      state.scissor(rect);
      // Three already cleared colour inside the first patch.
      renderer.clear(i!==0,true,false);
      setPassWindow(camera,rect,map.width,map.height);
      const clip=this.patchPool[i].setFromProjectionMatrix(passClip(this.vp,camera));
      this.activePatches[i]=clip;
    }
    state.scissor(envelope);
    setShadowPatches(camera,this.activePatches);
  }

  /** Project one box through the current local-to-shadow matrix. The camera
   * is orthographic, so summing projected half-axes gives the exact extents. */
  private projectBox(box:THREE.Box3, rect:THREE.Vector4, clipDepth=false) {
    const {x:w,y:h}=this.sun.shadow.mapSize;
    const {min,max}=box, e=this.vp.elements;
    const p=this.projected.addVectors(min,max).multiplyScalar(.5).applyMatrix4(this.vp);
    const dx=(max.x-min.x)*.5, dy=(max.y-min.y)*.5, dz=(max.z-min.z)*.5;
    const rz=Math.abs(e[2])*dx+Math.abs(e[6])*dy+Math.abs(e[10])*dz;
    if (clipDepth && (p.z-rz>1.001 || p.z+rz<-.001)) {
      rect.set(0,0,0,0);
      return p.z-rz;
    }
    const rx=Math.abs(e[0])*dx+Math.abs(e[4])*dy+Math.abs(e[8])*dz;
    const ry=Math.abs(e[1])*dx+Math.abs(e[5])*dy+Math.abs(e[9])*dz;
    rect.set(Math.max(0,Math.floor((p.x-rx)*w)-3),Math.max(0,Math.floor((p.y-ry)*h)-3),
      Math.min(w,Math.ceil((p.x+rx)*w)+3),Math.min(h,Math.ceil((p.y+ry)*h)+3));
    return p.z-rz;
  }

  private projectWide(mesh:THREE.Mesh, stamp:Stamp) {
    const far=this.sun.shadow, c=far.camera, rect=stamp.farRect;
    stamp.pendingTrees=false;
    const {x:w,y:h}=far.mapSize;
    const depth=mesh.customDepthMaterial, material=mesh.material as THREE.MeshDepthMaterial;
    const crown=mesh instanceof THREE.InstancedMesh && mesh.geometry.hasAttribute('dabSize') &&
      depth?.customProgramCacheKey()==='painterly-crown-depth';
    // Unknown depth shaders and displaced surfaces use the scissor fallback.
    const standard= !Array.isArray(material) && !material.displacementMap && (!depth || (crown &&
      depth.depthTest && depth.depthWrite && depth.depthFunc===THREE.LessEqualDepth && !depth.polygonOffset));
    const bounds=mesh instanceof THREE.InstancedMesh || mesh instanceof THREE.BatchedMesh ? mesh : mesh.geometry;
    const box=standard && mesh.frustumCulled && !(mesh instanceof THREE.SkinnedMesh) &&
      !mesh.morphTargetInfluences ? bounds.boundingBox : null;
    let front:number;
    if (box && !box.isEmpty()) {
      this.vp.multiplyMatrices(far.matrix,mesh.matrixWorld);
      front=this.projectBox(box,rect);
      const trees=crown && groveCasterBoxes(mesh);
      if (trees && trees.length===mesh.count) {
        // Each wind-animated tree is wholly inside a cleared patch, including
        // parts near the light's near plane. Only empty space between trees
        // is protected. Reuse these rectangles until placement or LOD changes.
        const parts=stamp.trees??=[];
        // While the full light map moves, a single swept box is enough
        // to clear a page that disappears before the next partial update.
        // Split it only when a partial draw will actually consume the windows.
        if (this.wideFull) {
          stamp.pendingTrees=true;
          return true;
        }
        const bands=w===h ? crownProfile(mesh) : undefined;
        rect.set(w,h,0,0);
        for(let i=0;i<trees.length;i++) {
          const part=parts[i]??=new THREE.Vector4();
          this.projectBox(trees[i],part,true);
          if (bands) trimCrown(part,mesh,i,bands,this.vp,w);
          if(part.z>part.x && part.w>part.y)expand(rect,part);
        }
        parts.length=trees.length;
        return true;
      }
    } else {
      const p=this.projected.copy(this.sphere.center).applyMatrix4(far.matrix);
      const r=mesh.frustumCulled ? this.sphere.radius*.5 : Infinity;
      const rx=r*Math.abs(c.projectionMatrix.elements[0]), ry=r*Math.abs(c.projectionMatrix.elements[5]);
      front=p.z-r*Math.abs(c.projectionMatrix.elements[10]);
      rect.set(Math.max(0,Math.floor((p.x-rx)*w)-3),Math.max(0,Math.floor((p.y-ry)*h)-3),
        Math.min(w,Math.ceil((p.x+rx)*w)+3),Math.min(h,Math.ceil((p.y+ry)*h)+3));
    }
    stamp.trees=undefined;
    // More than 60 codes in a 16-bit depth buffer, including transform error.
    if (!standard || !mesh.frustumCulled) return false;
    if (front>.001) return true;
    // A regional boulder batch can span hundreds of metres. Its union sphere
    // can cross the near plane even when none of its parts are close to it.
    // Only redo this test when the light projection or batch placement changes.
    const parts=mesh instanceof THREE.BatchedMesh && staticShadowParts(mesh);
    if (!parts) return false;
    this.vp.multiplyMatrices(far.matrix,mesh.matrixWorld);
    const r=this.partRect;
    for (const part of parts) {
      if (this.projectBox(part.box,r,true)<=.001 && r.z>r.x && r.w>r.y) return false;
    }
    return true;
  }

  private dirtyWide(stamp:Stamp) {
    if (stamp.trees && !stamp.pendingTrees && this.depthMask) {
      for(let i=0;i<stamp.trees.length;i++) this.windows.add(stamp.trees[i]);
    } else this.windows.add(stamp.farRect);
  }

  collect(mesh: THREE.Mesh, camera: THREE.Camera) {
    if (!this.active || !mesh.castShadow || !mesh.layers.test(camera.layers)) return;
    const g = mesh.geometry, shadow = this.near.shadow, mat = mesh.material;
    const grouped = Array.isArray(mat);
    if (!grouped && !mat.visible) return;
    const instanced=mesh instanceof THREE.InstancedMesh;
    const skinned=mesh instanceof THREE.SkinnedMesh;
    const bounds = instanced || mesh instanceof THREE.BatchedMesh || skinned ? mesh : g;
    if (!bounds.boundingSphere) bounds.computeBoundingSphere();
    if (!bounds.boundingSphere) { this.full=this.wideFull=true; return; }
    const sphere = this.sphere.copy(bounds.boundingSphere).applyMatrix4(mesh.matrixWorld);
    const close=!mesh.frustumCulled || shadow.getFrustum().intersectsSphere(sphere);
    const wide=!mesh.frustumCulled || this.wideFrustum.intersectsSphere(sphere);
    if (!close && !wide) return;

    let stamp = this.stamps.get(mesh);
    const version=(g.attributes.position as THREE.BufferAttribute)?.version ?? 0;
    const instanceVersion=instanced ? mesh.instanceMatrix.version : 0;
    const instances=instanced ? mesh.count : 1;
    const indexVersion = g.index?.version ?? 0;
    const {start,count} = g.drawRange;
    const materialId = grouped ? -1 : mat.id, materialVersion = grouped ? 0 : mat.version;
    if (!stamp) {
      stamp = {pose:new THREE.Matrix4(),geometry:g,version,instances,instanceVersion,indexVersion,start,count,
        materialId,materialVersion,generation:-1,close:false,wide:false,windows:-1,positiveDepth:false,rect:new THREE.Vector4(),farRect:new THREE.Vector4()};
      this.stamps.set(mesh,stamp);
    }
    // Deformation and custom depth shaders can move vertices without
    // incrementing any buffer version. Do not freeze their projected shadows.
    const previous=stamp.generation===this.generation-1;
    const placement=!previous || stamp.geometry!==g ||
      stamp.version!==version || stamp.instances!==instances || stamp.instanceVersion!==instanceVersion ||
      stamp.indexVersion!==indexVersion || stamp.start!==start || stamp.count!==count ||
      stamp.materialId!==materialId || stamp.materialVersion!==materialVersion || !stamp.pose.equals(mesh.matrixWorld);
    const changed=placement || grouped || !!mesh.customDepthMaterial || skinned ||
      !!mesh.morphTargetInfluences || !mesh.frustumCulled;
    if (this.full || changed || close!==stamp.close) {
      if (!this.full && previous && stamp.close) this.dirty(stamp.rect);
      if (close) {
        const {x,y} = this.projected.copy(sphere.center).applyMatrix4(shadow.matrix);
        const r = mesh.frustumCulled ? sphere.radius/span + 3/this.nearSize : Infinity;
        stamp.rect.set(x-r,y-r,x+r,y+r);
        if (!this.full) this.dirty(stamp.rect);
      }
    }
    if (this.wideFull || changed || wide!==stamp.wide) {
      if (!this.wideFull && previous && stamp.wide) {
        if (!placement && wide && stamp.pendingTrees) stamp.positiveDepth=this.projectWide(mesh,stamp);
        this.dirtyWide(stamp);
      }
      if (wide && (this.wideFull || placement || !stamp.wide || !stamp.trees)) {
        stamp.positiveDepth=this.projectWide(mesh,stamp);
        if (!this.wideFull) this.dirtyWide(stamp);
      }
    }
    if (wide && !stamp.positiveDepth) this.depthMask=false;
    if (placement) {
      stamp.pose.copy(mesh.matrixWorld);
      stamp.geometry = g;
      stamp.version = version;
      stamp.instanceVersion = instanceVersion;
      stamp.instances = instances;
      stamp.indexVersion = indexVersion;
      stamp.start = start;
      stamp.count = count;
      stamp.materialId = materialId;
      stamp.materialVersion = materialVersion;
    }
    stamp.windows=-1;
    stamp.close=close;
    stamp.wide=wide;
    stamp.generation = this.generation;
    this.current.push(stamp);
  }

  finish(renderer: THREE.WebGLRenderer) {
    if (!this.active) return;
    for (let i = 0; i < this.previous.length; i++) {
      const stamp = this.previous[i];
      if (stamp.generation!==this.generation) {
        if (!this.full && stamp.close) this.dirty(stamp.rect);
        if (!this.wideFull && stamp.wide) this.dirtyWide(stamp);
      }
    }
    const old = this.previous;
    this.previous = this.current;
    this.current = old;
    this.current.length = 0;
    const size = this.nearSize, close = this.near.shadow, target = close.map!;
    const x = this.full ? 0 : Math.max(0,Math.floor(this.left*size));
    const y = this.full ? 0 : Math.max(0,Math.floor(this.bottom*size));
    const w = (this.full ? size : Math.min(size,Math.ceil(this.right*size))) - x;
    const h = (this.full ? size : Math.min(size,Math.ceil(this.top*size))) - y;
    close.needsUpdate = w > 0 && h > 0;
    if (close.needsUpdate && (w < size || h < size)) {
      target.scissor.set(x,y,w,h);
      target.scissorTest = true;
      setPassWindow(close.camera,target.scissor,size,size);
    }
    const far=this.sun.shadow;
    if (this.wideFull) this.windows.count=0;
    else if (this.windows.count && far.map) {
      if (!this.depthMask && this.windows.count>maxViews) this.windows.reduce(maxViews);
      this.depthMask &&= this.windows.count>1;
      this.windows.finish();
      const first=this.windows.rects[0];
      far.map.scissor.copy(first);
      far.map.scissorTest=true;
      setPassWindow(far.camera,first,far.map.width,far.map.height);
    }
    far.needsUpdate=this.wideFull || this.windows.count!==0;
    if (close.needsUpdate || far.needsUpdate) renderer.shadowMap.needsUpdate = true;
  }

  dispose() {
    this.restoreWide();
    this.renderer=undefined;
    this.wideTarget=undefined;
    this.sun.shadow.autoUpdate = this.sunAuto;
    this.near.removeFromParent();
    this.near.target.removeFromParent();
    this.near.dispose();
    this.current.length = this.previous.length = 0;
  }
}
