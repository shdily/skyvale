import * as THREE from 'three';
import { type TerrainHorizon, horizonFor, mirrorHorizonFor, worldHorizonFor } from './terrainHorizon';
import { GroveRidges } from './groveRidges';
import { passClip } from './passClip';
import { type MirrorHorizon, MirrorPass } from './mirrorHorizon';
import { WindCragPass } from './windCragDraws';

interface Planting {
  tile: THREE.InstancedMesh;
  boxes: THREE.Box3[];
  tiers?:[Tier,Tier?];
  packed?: THREE.Camera;
  before?: THREE.InstancedMesh['onBeforeRender'];
  after?: THREE.InstancedMesh['onAfterRender'];
  zeroedBy?: THREE.Camera;
  shadowCount?: number;
}
const plantings = new WeakMap<THREE.InstancedMesh, Planting>();
/** Per-tree bounds include the complete wind sweep and both detail levels. */
export function groveCasterBoxes(tile: THREE.InstancedMesh): readonly THREE.Box3[] | undefined {
  return plantings.get(tile)?.boxes;
}

const shadowClip = new THREE.Matrix4(), priorShadow = new THREE.Matrix4().multiplyScalar(0);
const shadowVolume = new THREE.Frustum();
function restoreCaster(set:Planting) {
  if(set.shadowCount!==undefined) {
    set.tile.count=set.shadowCount;
    set.shadowCount=undefined;
  }
}

// Three has already uploaded the authored matrix buffer at onBeforeShadow.
// A contiguous prefix can be shortened without moving any instance. Use
// the active light window, even if several dirty rectangles share a camera.
function clipCaster(set:Planting, camera:THREE.Camera, light:THREE.Camera) {
  const {tile,boxes}=set;
  if(set.packed!==camera || !tile.matrixWorld.equals(identity) || tile.count!==boxes.length ||
     !(light instanceof THREE.OrthographicCamera) || light.coordinateSystem!==THREE.WebGLCoordinateSystem)return;
  passClip(shadowClip,light);
  if(!shadowClip.equals(priorShadow)) {
    shadowVolume.setFromProjectionMatrix(shadowClip);
    priorShadow.copy(shadowClip);
  }
  let keep=tile.count;
  while(keep && !shadowVolume.intersectsBox(boxes[keep-1]))keep--;
  if(keep<tile.count) {
    set.shadowCount=tile.count;
    tile.count=keep;
  }
}

// A crown consists of camera-facing cards. Bounding their centres alone
// misses the outer leaves. Padding every leaf by the single largest card
// needlessly extends the tops of trees above the skyline.
interface Profile {
  box: THREE.Box3;
  radius: number;
  reach: number;
  sway: number;
  lower?:LowerProfile;
}
interface LowerProfile {
  start:number;
  low:number;
  high:number;
  radial:number;
  radius:number;
  sway:number;
}
interface Tier {
  source:THREE.BufferGeometry;
  start:number;
  top:Float64Array;
}
const cardBounds = new WeakMap<THREE.BufferGeometry, Profile>();
function crownBounds(geometry: THREE.BufferGeometry) {
  const cached = cardBounds.get(geometry);
  if (cached) return cached;
  const { position, dabSize, brush } = geometry.attributes;
  const box = new THREE.Box3(), p = new THREE.Vector3();
  const motion = geometry.hasAttribute('blossom') ? .095 : 0;
  const cut=4*Math.floor(position.count/8);
  const index=geometry.index;
  let lower:LowerProfile|undefined;
  if(cut && dabSize && brush && index && position.count%4===0 &&
      index.count===position.count*1.5 && !geometry.groups.length) {
    // Spruce cards are emitted bottom-up. Check the index span explicitly:
    // the first group of complete cards must have no vertices outside it.
    const start=cut/4*6;
    let i=0;
    while(i<start && index.getX(i)<cut)i++;
    if(i===start)lower={start,low:Infinity,high:-Infinity,radial:0,radius:0,sway:0};
  }
  let radius = 0, reach = 0, sway = 0;
  for (let i = 0; i < position.count; i += dabSize ? 4 : 1) {
    const r = dabSize ? Math.hypot(dabSize.getX(i), dabSize.getY(i)) : motion;
    radius = Math.max(radius, r);
    if (brush) sway = Math.max(sway,Math.abs(brush.getW(i)));
    p.fromBufferAttribute(position, i);
    const radial=Math.hypot(p.x,p.z);
    reach = Math.max(reach,radial+r);
    if(lower && i<cut) {
      lower.low=Math.min(lower.low,p.y);
      lower.high=Math.max(lower.high,p.y);
      lower.radial=Math.max(lower.radial,radial);
      lower.radius=Math.max(lower.radius,r);
      lower.sway=Math.max(lower.sway,Math.abs(brush.getW(i)));
    }
    box.expandByPoint(p.addScalar(-r));
    box.expandByPoint(p.addScalar(2 * r));
  }
  const result = { box, radius, reach, sway, lower };
  cardBounds.set(geometry, result);
  return result;
}

// Intersect the rotated rectangular bounds with a swept cylinder. No
// foliage card can extend beyond its corner circle, even after projection
// onto the light's plane or the oblique mirror. For each world axis the
// cylinder already supplies (horizontal + vertical) * radius of padding.
// Supply the difference if non-uniform scaling makes a billboard wider.
function tighten(box:THREE.Box3, matrix:THREE.Matrix4, near:Profile, far=near) {
  const e=matrix.elements, scale=matrix.getMaxScaleOnAxis();
  const reach=Math.max(near.reach,far.reach), radius=Math.max(near.radius,far.radius);
  const low=Math.min(near.box.min.y,far.box.min.y), high=Math.max(near.box.max.y,far.box.max.y);
  const wind=Math.max(near.sway,far.sway);
  for(let axis=0;axis<3;axis++) {
    const across=Math.sqrt(e[axis]**2+e[axis+8]**2), up=e[axis+4], origin=e[axis+12];
    const extra=radius*Math.max(0,scale-across-Math.abs(up));
    // setWorldWind clamps speed to two. Crown sway is world-space, while
    // flowering bush movement is included in the local profile above.
    const extent=across*reach+extra+.025+wind*(axis===1?.06:.66);
    box.min.setComponent(axis,Math.max(box.min.getComponent(axis),origin+Math.min(up*low,up*high)-extent));
    box.max.setComponent(axis,Math.min(box.max.getComponent(axis),origin+Math.max(up*low,up*high)+extent));
  }
  return box;
}

// Bound every lower card in world Y. Include tree lean, nonuniform
// billboard scale, upright gust and a guard for Float32 projection.
function tierTop(e:number[],scale:number,p:LowerProfile) {
  return e[13]+Math.max(e[5]*p.low,e[5]*p.high)+Math.sqrt(e[1]**2+e[9]**2)*p.radial+
    scale*p.radius+.06*p.sway+.035;
}

function boundCrown(tile: THREE.InstancedMesh, boxes: THREE.Box3[], distant?: THREE.BufferGeometry) {
  const close = crownBounds(tile.geometry);
  const far = distant ? crownBounds(distant) : close;
  // A single-detail planting still has a complete indexed lower course.
  // Its reflection can use the same water-edge proof without an extra LOD.
  const tiers:Planting['tiers']=close.lower && far.lower ? [
    {source:tile.geometry,start:close.lower.start,top:new Float64Array(tile.count)},
    distant ? {source:distant,start:far.lower.start,top:new Float64Array(tile.count)} : undefined,
  ] : undefined;
  const cards = close.box.clone().union(far.box);
  const maxRadius = Math.max(close.radius, far.radius);
  const leaf = tile.geometry.boundingSphere!.clone();
  if (distant) {
    if (!distant.boundingSphere) distant.computeBoundingSphere();
    leaf.union(distant.boundingSphere!);
  }
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  const instance = new THREE.Sphere(), box = new THREE.Box3();
  tile.boundingBox = new THREE.Box3();
  tile.boundingSphere = new THREE.Sphere();
  for (let i = 0; i < tile.count; i++) {
    tile.getMatrixAt(i, matrix);
    tile.boundingSphere.union(instance.copy(leaf).applyMatrix4(matrix));
    // The billboard rotates after nonuniform scaling. Cover the difference
    // between the shortest and longest axis for any camera direction.
    scale.setFromMatrixScale(matrix);
    const delta = Math.max(scale.x, scale.y, scale.z) - Math.min(scale.x, scale.y, scale.z);
    box.copy(cards).applyMatrix4(matrix).expandByScalar(delta * maxRadius);
    tile.boundingBox.union(box);
    const bounds=box.clone().expandByScalar(1);
    boxes.push(tile.geometry.hasAttribute('brush') ? tighten(bounds,matrix,close,far) : bounds);
    if(tiers && close.lower && far.lower) {
      const width=Math.max(scale.x,scale.y);
      tiers[0].top[i]=tierTop(matrix.elements,width,close.lower);
      if(tiers[1])tiers[1].top[i]=tierTop(matrix.elements,width,far.lower);
    }
  }
  tile.boundingSphere.radius += 4;
  // The gust in crowns.ts moves card centres less than one metre, even
  // with every weather layer at full strength.
  tile.boundingBox.expandByScalar(1);
  return tiers;
}

/**
 * Split a static planting once at construction. Each camera (including water
 * reflections and the shadow camera) can now cull its own tiles. Keep the
 * original sphere for distance/LOD decisions, which depend on the planting as
 * a whole. Colour packing below never overwrites the authored tiles.
 */
export function groveTiles(source: THREE.InstancedMesh, side: number, distant?: THREE.BufferGeometry) {
  source.computeBoundingSphere();
  const cells = new Map<string, number[]>();
  const matrices = source.instanceMatrix.array;
  for (let i = 0; i < source.count; i++) {
    const x = matrices[16 * i + 12], z = matrices[16 * i + 14];
    const key = `${Math.floor(x / side)}:${Math.floor(z / side)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }

  const tint = new THREE.Color();
  const tiles: THREE.InstancedMesh[] = [];
  const bounds = source.boundingSphere!.clone();
  for (const indices of cells.values()) {
    let tile = source;
    if (cells.size > 1) {
      tile = new THREE.InstancedMesh(source.geometry, source.material, indices.length);
      tile.customDepthMaterial = source.customDepthMaterial;
      tile.castShadow = source.castShadow;
      tile.receiveShadow = source.receiveShadow;
      for (let i = 0; i < indices.length; i++) {
        tile.instanceMatrix.copyAt(i, source.instanceMatrix, indices[i]);
        if (source.instanceColor) {
          source.getColorAt(indices[i], tint);
          tile.setColorAt(i, tint);
        }
      }
    }
    const planting: Planting = {tile,boxes:[]};
    if (tile.geometry.hasAttribute('dabSize')) {
      planting.tiers=boundCrown(tile, planting.boxes, distant);
      // Alpha-tested cards benefit from the depth of solid buildings and
      // ground. Draw after solids but before the depth-read-only sky.
      tile.renderOrder = 1;
    } else {
      if (!tile.boundingSphere) tile.computeBoundingSphere();
      tile.computeBoundingBox();
      const matrix = new THREE.Matrix4();
      const profile = tile.geometry.hasAttribute('wood') || tile.geometry.hasAttribute('blossom')
        ? crownBounds(tile.geometry) : undefined;
      for (let i=0; i<tile.count; i++) {
        tile.getMatrixAt(i,matrix);
        const box=tile.geometry.boundingBox!.clone().applyMatrix4(matrix).expandByScalar(.02);
        planting.boxes.push(profile ? tighten(box,matrix,profile) : box);
      }
    }
    plantings.set(tile,planting);
    if (tile.customDepthMaterial?.customProgramCacheKey()==='painterly-crown-depth' &&
        tile.onBeforeShadow===THREE.Object3D.prototype.onBeforeShadow &&
        tile.onAfterShadow===THREE.Object3D.prototype.onAfterShadow) {
      tile.onBeforeShadow=(_renderer,_scene,camera,light)=>clipCaster(planting,camera,light);
      tile.onAfterShadow=()=>restoreCaster(planting);
    }
    // Three invokes these callbacks only for a colour draw, after the
    // shadow pass. Packing never changes the source matrix or tint.
    const count = tile.count;
    planting.before = tile.onBeforeRender = (_renderer, _scene, camera) => {
      if (planting.packed === camera || horizonFor(camera, tile)?.hides(tile.boundingBox!)) {
        planting.zeroedBy = camera;
        tile.count = 0;
      }
    };
    planting.after = tile.onAfterRender = () => {
      tile.count = count;
      planting.zeroedBy = undefined;
    };
    tiles.push(tile);
  }
  return { bounds, tiles };
}

const identity = new THREE.Matrix4();
const capacity = 1024;

// Same support corner and strict plane test as Frustum.intersectsBox.
// Avoid writing a temporary Vector3 for every plane of every instance.
function touches(planes:THREE.Plane[], {min,max}:THREE.Box3) {
  for(let i=0;i<6;i++) {
    const p=planes[i],n=p.normal;
    if(n.x*(n.x>0?max.x:min.x)+n.y*(n.y>0?max.y:min.y)+n.z*(n.z>0?max.z:min.z)+p.constant<0)return false;
  }
  return true;
}

class PlantingPage {
  readonly mesh: THREE.InstancedMesh;
  private readonly owners = new Uint32Array(capacity);
  private readonly ids = new Uint32Array(capacity);
  private firstChanged = capacity;
  private endChanged = 0;
  private readonly matrices = { start:0, count:0 };
  private readonly colours = { start:0, count:0 };
  constructor(tile: THREE.InstancedMesh,geometry=tile.geometry) {
    const mesh = this.mesh = new THREE.InstancedMesh(geometry,tile.material,capacity);
    mesh.name = 'visible-grove';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.receiveShadow = tile.receiveShadow;
    mesh.layers.mask = tile.layers.mask;
    mesh.renderOrder = tile.renderOrder;
    mesh.count = 0;
    mesh.boundingSphere = new THREE.Sphere();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Three clears update ranges on sub-data uploads but not the first
    // buffer allocation, which already includes every slot.
    mesh.instanceMatrix.onUpload(mesh.instanceMatrix.clearUpdateRanges);
    if (tile.instanceColor) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.onUpload(mesh.instanceColor.clearUpdateRanges);
    }
  }
  accepts(tile: THREE.InstancedMesh,geometry=tile.geometry) {
    const m = this.mesh;
    return m.count < capacity && m.geometry === geometry && m.material === tile.material &&
      !!m.instanceColor === !!tile.instanceColor && m.receiveShadow === tile.receiveShadow &&
      m.layers.mask === tile.layers.mask && m.renderOrder === tile.renderOrder;
  }
  append(tile: THREE.InstancedMesh, instance: number) {
    const i = this.mesh.count++;
    if (this.owners[i] === tile.id + 1 && this.ids[i] === instance) return;
    this.owners[i] = tile.id + 1;
    this.ids[i] = instance;
    this.mesh.instanceMatrix.copyAt(i,tile.instanceMatrix,instance);
    if (tile.instanceColor) this.mesh.instanceColor!.copyAt(i,tile.instanceColor,instance);
    if (i<this.firstChanged) this.firstChanged=i;
    if (i>=this.endChanged) this.endChanged=i+1;
  }
  private queue(attribute: THREE.InstancedBufferAttribute, span: { start:number; count:number }) {
    let start=this.firstChanged*attribute.itemSize, end=this.endChanged*attribute.itemSize;
    // A cancelled render may still own a dirty tail beyond today's count.
    // Keep it until Three consumes it, even across a shrink and regrowth.
    if (attribute.updateRanges.length) {
      start=Math.min(start,span.start);
      end=Math.max(end,span.start+span.count);
    } else attribute.updateRanges.push(span);
    span.start=start;
    span.count=end-start;
    attribute.needsUpdate=true;
  }
  upload() {
    if (!this.endChanged) return;
    const {instanceMatrix,instanceColor}=this.mesh;
    this.queue(instanceMatrix,this.matrices);
    if(instanceColor)this.queue(instanceColor,this.colours);
    this.firstChanged=capacity;
    this.endChanged=0;
  }
}

// Packing depends only on static plantings, their active LOD/material and
// the exact current visibility proof. The per-camera pages already contain
// last frame's ordered transforms. Never snapshot wind, uniforms or casters.
interface BatchState {
  tile:THREE.InstancedMesh;
  geometry:THREE.BufferGeometry;
  material:THREE.Material;
  bounds:THREE.Box3;
  mask:number;
  order:number;
  shadow:boolean;
  coloured:boolean;
}

class GroveReplay {
  private surface?:MirrorHorizon | TerrainHorizon;
  private readonly clip=new THREE.Matrix4();
  private readonly pose=new THREE.Matrix4();
  private readonly projection=new THREE.Matrix4();
  private mask=0;
  private readonly batch:BatchState[]=[];
  complete=false;

  mode(camera:THREE.Camera, clip:THREE.Matrix4, surface:MirrorHorizon | TerrainHorizon | undefined,
      changed:boolean, tiles:Planting[]) {
    const valid=this.complete;
    this.complete=false;
    const repeat=surface && surface===this.surface && !changed && this.mask===camera.layers.mask &&
      this.pose.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix) &&
      this.clip.equals(clip);
    this.surface=surface;
    if(!repeat) {
      if(surface) {
        this.mask=camera.layers.mask;
        this.pose.copy(camera.matrixWorld);
        this.projection.copy(camera.projectionMatrix);
        this.clip.copy(clip);
      }
      return 'move';
    }
    let same=valid && this.batch.length===tiles.length;
    this.batch.length=tiles.length;
    for(let i=0;i<tiles.length;i++) {
      const {tile}=tiles[i],m=tile.material,b=tile.boundingBox;
      if(!b || Array.isArray(m) || !m.depthTest || m.depthFunc!==THREE.LessEqualDepth ||
         m.polygonOffset || !tile.matrixWorld.equals(identity))return 'move';
      const entry=this.batch[i];
      if(entry && entry.tile===tile && entry.geometry===tile.geometry && entry.material===m &&
         entry.bounds.equals(b) && entry.mask===tile.layers.mask && entry.order===tile.renderOrder &&
         entry.shadow===tile.receiveShadow && entry.coloured===!!tile.instanceColor)continue;
      // A single newly visible tile can shift a long suffix of the list.
      // Reuse its slots and their owned bounds rather than cloning that
      // suffix after every small turn. All comparisons above still apply.
      if(entry) {
        entry.tile=tile;
        entry.geometry=tile.geometry;
        entry.material=m;
        entry.bounds.copy(b);
        entry.mask=tile.layers.mask;
        entry.order=tile.renderOrder;
        entry.shadow=tile.receiveShadow;
        entry.coloured=!!tile.instanceColor;
      } else {
        this.batch[i]={tile,geometry:tile.geometry,material:m,bounds:b.clone(),mask:tile.layers.mask,
          order:tile.renderOrder,shadow:tile.receiveShadow,coloured:!!tile.instanceColor};
      }
      same=false;
    }
    return same?'reuse':'record';
  }

  clear() {
    this.batch.length=0;
    this.surface=undefined;
    this.complete=false;
  }
}

/** Same shape, pigment and LOD use one hardware-instanced draw. Keep the
 * authored tiles in the scene for custom shadow projections and picking.
 * Never repack the matrix buffer the light camera will read. */
export class GroveDraws {
  private readonly visible: Planting[] = [];
  private readonly pages: PlantingPage[] = [];
  // A nested reflection temporarily replaces the primary camera. Its own
  // layer mask can skip tiles, and an override material skips packing entirely.
  private readonly prior: (THREE.Camera | undefined)[] = [];
  private readonly hidden: THREE.InstancedMesh[] = [];
  private readonly stage = new THREE.Group();
  private readonly clip = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly mirrorPass = new MirrorPass();
  private lastMirrorProof = -1;
  private readonly replay=new GroveReplay();
  private readonly crests = new GroveRidges();
  private readonly lowerBox=new THREE.Box3();
  private readonly upperViews=new Map<THREE.BufferGeometry,THREE.BufferGeometry>();
  private readonly crags = new WindCragPass();

  begin() { this.visible.length = 0; this.crags.restore(); }
  setVisible(value: boolean) { this.stage.visible = value; this.crags.setVisible(value); }
  collect(tile: THREE.InstancedMesh) {
    const set = plantings.get(tile);
    if (!set && tile.geometry.attributes.windOxide) this.crags.collect(tile);
    if (set && tile.matrixWorld.equals(identity) && !Array.isArray(tile.material) &&
        tile.material.visible && !tile.material.transparent) this.visible.push(set);
  }

  // A view owns only the draw range and VAO. Attribute and index storage
  // stay identical to the full tree used by the light and by picking.
  private upper(tier:Tier) {
    const {source,start}=tier;
    let view=this.upperViews.get(source);
    if(!view) {
      view=new THREE.BufferGeometry();
      view.attributes=source.attributes;
      view.index=source.index;
      view.setDrawRange(start,source.index!.count-start);
      view.boundingBox=source.boundingBox;
      view.boundingSphere=source.boundingSphere;
      this.upperViews.set(source,view);
    }
    return view;
  }

  private hiddenBase(bounds:THREE.Box3,top:number,eyeY:number,peaks?:GroveRidges) {
    if(!(top<bounds.max.y))return false;
    // The lower edge belongs to this camera's current water crop, if any.
    const plane=this.frustum.planes[3],{x,y,z}=plane.normal;
    if(y>0 && x*(x>0?bounds.max.x:bounds.min.x)+y*top+
      z*(z>0?bounds.max.z:bounds.min.z)+plane.constant<-.005)return true;
    // Only the outdoor eye is allowed to use this terrain proof. Above
    // the tree the extra test rarely pays for itself, so keep all rows.
    if(!peaks || eyeY>=bounds.max.y)return false;
    this.lowerBox.copy(bounds).max.y=top;
    return peaks.hides(this.lowerBox);
  }

  pack(scene: THREE.Scene,camera: THREE.Camera,reflectedFrom?: THREE.Camera,
       colourOnly = false,shadowType?: THREE.ShadowMapType,renderer?: THREE.WebGLRenderer) {
    if (scene.overrideMaterial) return;
    // WebGLShadowMap also draws receivers for VSM. Without a known shadow
    // type keep the original tiles whenever a shadow refresh is possible.
    const skipNonCasters = shadowType !== undefined && shadowType !== THREE.VSMShadowMap;
    this.frustum.setFromProjectionMatrix(passClip(this.clip,camera));
    const mirror = reflectedFrom && mirrorHorizonFor(scene,reflectedFrom,camera,this.frustum);
    // Each grove box is tested once. A changed mirror would populate the
    // entire per-box cache for one use; keep caching on repeated views.
    const movingMirror = mirror && this.lastMirrorProof!==mirror.proofVersion ? mirror : undefined;
    this.lastMirrorProof=mirror?.proofVersion??-1;
    const main = reflectedFrom ? undefined : worldHorizonFor(camera);
    const standard=!renderer?.clippingPlanes?.length && !renderer?.xr?.isPresenting &&
      !renderer?.capabilities?.logarithmicDepthBuffer && !renderer?.capabilities?.reverseDepthBuffer;
    if (standard && (colourOnly || skipNonCasters)) this.crags.pack(camera,!!reflectedFrom,this.clip,this.frustum);
    const ridges = main && standard ? this.crests.prepare(scene,camera,main) : undefined;
    if (renderer && reflectedFrom) this.mirrorPass.begin(renderer,scene,camera,mirror);
    const surface=mirror??(ridges?main:undefined);
    const ranges=surface && standard && (colourOnly || skipNonCasters) &&
      Math.abs(camera.matrixWorld.determinant()-1)<1e-7 && camera.matrixWorld.getMaxScaleOnAxis()<1.0000001;
    const mode=this.replay.mode(camera,this.clip,ranges?surface:undefined,
      !!movingMirror,this.visible);
    const reuse=mode==='reuse';
    const eyeY=camera.matrixWorld.elements[13];
    if(!reuse) {
      for (let i=0; i<this.pages.length; i++) this.pages[i].mesh.count = 0;
    }
    for (let i=0; i<this.visible.length; i++) {
      const set = this.visible[i], tile = set.tile;
      this.prior[i] = set.packed;
      if (!camera.layers.test(tile.layers)) continue;
      set.packed = camera;
      // The standard callbacks give the original tile zero colour instances.
      // Keep every possible shadow draw, child and user callback reachable.
      const material = tile.material;
      if ((colourOnly || (skipNonCasters && !tile.castShadow)) && tile.visible && !tile.children.length &&
          tile.onBeforeRender === set.before && tile.onAfterRender === set.after &&
          !Array.isArray(material) && material.onBeforeRender === THREE.Material.prototype.onBeforeRender) {
        this.hidden.push(tile);
        tile.visible = false;
      }
      if(reuse)continue;
      const box = tile.boundingBox!;
      if (!touches(this.frustum.planes,box)) continue;
      const horizon = (main || mirror) && tile.matrixWorld.equals(identity) && !Array.isArray(material) &&
        material.depthTest && material.depthFunc === THREE.LessEqualDepth && !material.polygonOffset
        ? main ?? mirror : undefined;
      const peaks=horizon && ridges;
      const transient=horizon && movingMirror;
      if ((transient ? transient.hidesTransient(box) : horizon?.hides(box)) || peaks?.hides(box)) continue;
      let page: PlantingPage | undefined;
      let tier:Tier|undefined,upper:PlantingPage|undefined;
      if(ranges && horizon && set.tiers && (mirror || set.tiers[1]) && !Array.isArray(material) &&
         material.customProgramCacheKey()==='painterly-crown-v2') {
        const g=tile.geometry,[near,far]=set.tiers;
        if(g.index && !g.groups.length && g.drawRange.start===0 && g.drawRange.count>=g.index.count)
          tier=g===near.source?near:g===far?.source?far:undefined;
      }
      for (let j=0; j<set.boxes.length; j++) {
        const bounds=set.boxes[j];
        if (!touches(this.frustum.planes,bounds) ||
            (transient ? transient.hidesTransient(bounds) : horizon?.hides(bounds)) ||
            peaks?.hides(bounds)) continue;
        if(tier && this.hiddenBase(bounds,tier.top[j],eyeY,peaks)) {
          if(!upper || upper.mesh.count===capacity) {
            const view=this.upper(tier);
            upper=undefined;
            for(const candidate of this.pages) {
              if(candidate.accepts(tile,view)) { upper=candidate; break; }
            }
            if(!upper)this.pages.push(upper=new PlantingPage(tile,view));
          }
          upper.append(tile,j);
          continue;
        }
        if (!page || page.mesh.count === capacity) {
          page = undefined;
          for (let k=0; k<this.pages.length; k++) {
            if (this.pages[k].accepts(tile)) { page = this.pages[k]; break; }
          }
          if (!page) this.pages.push(page = new PlantingPage(tile));
        }
        page.append(tile,j);
      }
    }
    for (let i=0; i<this.pages.length; i++) {
      const page = this.pages[i];
      if (!page.mesh.count) continue;
      page.upload();
      this.stage.children.push(page.mesh);
    }
    if (this.stage.children.length) scene.children.push(this.stage);
    // A failed pack must not advertise partial pages as replayable.
    this.replay.complete=mode!=='move';
  }

  restore(scene: THREE.Scene) {
    this.crags.restore();
    this.mirrorPass.end();
    const index = scene.children.indexOf(this.stage);
    if (index !== -1) scene.children.splice(index,1);
    this.stage.children.length = 0;
    for (let i=this.hidden.length-1; i>=0; i--) this.hidden[i].visible = true;
    this.hidden.length = 0;
    for (let i=this.prior.length-1; i>=0; i--) {
      const set = this.visible[i];
      restoreCaster(set);
      // A failed draw can skip onAfterRender between the zero count and
      // the next shadow pass. Do not touch a suspended outer camera.
      if (set.zeroedBy && set.zeroedBy === set.packed && set.packed !== this.prior[i]) {
        set.tile.count = set.boxes.length;
        set.zeroedBy = undefined;
      }
      set.packed = this.prior[i];
    }
    this.prior.length = 0;
  }

  dispose() {
    this.crags.restore();
    this.replay.clear();
    for (const page of this.pages) page.mesh.dispose();
    for(const view of this.upperViews.values()) {
      // Three normally deletes a geometry's buffers on dispose. These
      // belong to the source spruce and may still serve the other pass.
      view.attributes={};
      view.index=null;
      view.dispose();
    }
    this.upperViews.clear();
    this.pages.length = this.visible.length = this.prior.length = this.hidden.length = 0;
  }
}
