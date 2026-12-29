// node --single-threaded scripts/qa/hd-support.mjs [--web <root>] [--pack <dir>] [--atlas <packet>]
// No renderer. Exercise production transforms, both skinned LODs and the contact sampler.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { web:{type:'string'}, pack:{type:'string'}, atlas:{type:'string'} } });
const local = fileURLToPath(new URL('../../', import.meta.url));
const web = resolve(values.web ?? local);
const src = pathToFileURL(resolve(web,'src') + '/').href;
const imports = registerHooks({
  resolve(id,ctx,next) {
    return next(id,id === 'three' || id.startsWith('three/') ? {...ctx,parentURL:src+'main.ts'} : ctx);
  },
});
const THREE = await import('three');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
imports.deregister();
const pack = resolve(values.pack ?? resolve(web,'private-assets/hd-pack'));
const { models } = JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8'));
const actors = models.filter(m => m.kind === 'pet' || m.kind === 'roaming');
const bank = globalThis.supportBank = new Map();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_support',
  beforeRoot() {
    for (const mesh of parser.json.meshes) for (const p of mesh.primitives) delete p.material;
  },
}));
async function decode(file, level) {
  const path = resolve(pack,file.url), rel = relative(pack,path);
  assert(!rel.startsWith('..') && !isAbsolute(rel));
  const bytes = readFileSync(path);
  assert(bytes.length === file.bytes && createHash('sha256').update(bytes).digest('hex') === file.sha256);
  const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset + bytes.length),'');
  asset.scene.name = 'qa-lod-' + level;
  return asset;
}
for (const model of actors) {
  const levels = [await decode(model.lod0,0), await decode(model.lod1,1)];
  bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
}

const fixtures = {
  'world/nodes/assetRegistry.ts': "export const ASSET_TIER='hd-only',getHdModel=id=>globalThis.supportBank.get(id)?.model;",
  'world/nodes/hdAssets.ts': `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets { async read(){} dispose(){} }
    export class HdContext {
      constructor(_,view){this.view=view}
      retain(m){return globalThis.supportBank.get(m.entityId)}
      release(){} dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts': `
    import { Mesh,ShaderMaterial } from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){
      const m=new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));
      m.name='hd-contact';
      return m;
    }`,
  'app/settings.ts': 'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};',
  'scene3d/manager/FrameStream.ts': 'export function streamFor(){throw Error("Unexpected renderer");}',
  'scene3d/shared/studioKit.ts': 'export function getGlowOrbTexture(){return null} export function disposeSubtree(){} '+
    'export function makeSeededRandom(){throw Error("Unexpected scene generation");}',
  'world/nodes/EnemySystem.ts': 'export class EnemyUnit{}',
  'world/render/lodgeSites.ts':'export function guideLodgeCompanion(){} export function hitsLodge(){return false} export function nearLodge(){}',
};
const overlay = new Set(['world/nodes/CompanionFieldSites.ts','world/combat/ActionFighters.ts']);
registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id = new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id,ctx);
    if (!/\.\w+$/.test(id)) id += '.ts';
    return {url:id,format:'module',shortCircuit:true,importAttributes:{}};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src)) return next(url,ctx);
    const key = url.slice(src.length);
    const input = fixtures[key] ? '' : readFileSync(overlay.has(key) ? resolve(local,'src',key) : new URL(url),'utf8');
    const source = fixtures[key] ?? (key.endsWith('.json') ? 'export default '+input :
      stripTypeScriptTypes(input,{mode:'transform'}));
    return {format:'module',shortCircuit:true,source};
  },
});
const load = name => import(src + 'world/' + name + '.ts');
const hd = await load('nodes/hdActors');
const { CompanionFieldSites } = await load('nodes/CompanionFieldSites');
const { ActionFighters } = await load('combat/ActionFighters');
const { continentAxes, sampleContinentHeight } = await load('render/macroTerrain');
const { unpackTerrain } = await load('render/terrainPacket');
const { GROVE_BYTES } = await load('render/terrainAtlas');
const { gridSampler } = await load('render/terrainSampler');
const assets = resolve(web,'dist/assets');
const atlasName = existsSync(assets) && readdirSync(assets).find(f => /^continent-height-.*\.bin$/.test(f));
const atlas = values.atlas ?? (atlasName && resolve(assets,atlasName));
const bytes = atlas && readFileSync(atlas);
const packet = bytes && unpackTerrain(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),GROVE_BYTES);
if (atlas) assert(packet, 'Invalid terrain packet');
function surface(compact) {
  const {xs,zs} = continentAxes(compact);
  const cols = xs.length, n = cols*zs.length;
  const [full,small] = packet ? new Uint32Array(packet,0,2) : [n,n];
  assert.equal(compact ? small : full,n);
  const data = packet ? new Float32Array(packet,8+512*512*4+(compact?4*full:0),n) : undefined;
  return gridSampler(cols-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%cols]),getZ:i=>Math.fround(zs[Math.floor(i/cols)]),
    getY:i=>data?.[i] ?? Math.fround(sampleContinentHeight(xs[i%cols],zs[Math.floor(i/cols)])),
  },sampleContinentHeight);
}
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const renderer = {compile(){},initTexture(){},properties:{get:()=>({})}};
const detach = hd.configureHdRenderer(renderer,scene,camera);
hd.setHdFailureHandler(error => {throw error});
const result = {atlas:!!packet,habitat:0,arena:0,air:0,feet:0,lod:[0,0],stride:0,
  maxSkinM:0,maxSoleM:0,maxShadowM:0,maxScale:0,maxSlideM:0};
const world = node => node.getWorldPosition(new THREE.Vector3());
const peak = (key,error,limit=.001) => {
  result[key] = Math.max(result[key],Math.abs(error));
  assert.ok(result[key] < limit,key+' '+result[key]);
};
const position = new THREE.Vector3();
function checkGround(root,ground,lod,skin=true,previous) {
  const p = world(root), light = root.getObjectByName('hd-contact');
  assert(light.visible && light.material.uniforms.strength.value > 0);
  peak('maxShadowM',world(light).y-ground(p.x,p.z)-.003);
  const level = root.getObjectByName('qa-lod-'+lod);
  assert(level?.visible);
  result.lod[lod]++;
  let planted = 0, low = Infinity;
  level.traverseVisible(node => {
    if (/^socket_(paw|sole)_/.test(node.name)) {
      if (!node.userData.hdStance) {
        previous?.delete(node);
        return;
      }
      const v = world(node);
      peak('maxSoleM',v.y-ground(v.x,v.z));
      if (previous?.has(node)) {
        peak('maxSlideM',v.distanceTo(previous.get(node)));
        result.stride++;
      }
      previous?.set(node,v);
      planted++;
    }
    if (!skin || !node.isSkinnedMesh) return;
    for (let i=0; i<node.geometry.attributes.position.count; i++) {
      node.getVertexPosition(i,position).applyMatrix4(node.matrixWorld);
      low = Math.min(low,position.y-ground(position.x,position.z));
    }
  });
  // Hopping gaits have a true aerial phase. Standing actors always have support.
  if (!previous) assert(planted>0,'Missing planted feet');
  result.feet+=planted;
  if (skin) peak('maxSkinM',low);
}
for (const lod of [0,1]) {
  const ground = surface(lod===1);
  const sites = new CompanionFieldSites(ground);
  scene.add(sites.group);
  await hd.waitForHdActors();
  for (const {habitat:h,pet} of sites.habitats) {
    camera.position.set(h.x,ground(h.x,h.z)+1,h.z+(lod?85:4));
    const root = pet.hd?.root ?? pet.group;
    const size = root.getWorldScale(new THREE.Vector3()).y;
    const step = (dt,reduced=false) => {
      sites.update(dt,h.x,h.z,reduced);
      scene.updateMatrixWorld(true);
      peak('maxScale',root.getWorldScale(position).y-size,1e-7);
      const p=world(root);
      return p.y-ground(p.x,p.z);
    };
    sites.setCaptureProgress(null,0);
    for (let i=0;i<6;i++) step(.05);
    for (let i=0;i<=12;i++) {
      sites.setCaptureProgress(h.id,i/12);
      const y=step(.05,i===12);
      if (pet.body.hover) {
        assert(y>.05,'Airborne habitat actor snapped down');
        result.air++;
      } else {
        assert(Math.abs(y)<.001);
        checkGround(root,ground,lod);
        result.habitat++;
      }
    }
    if (pet.body.hover) continue;
    sites.respond(h.id,1,0,1,1,1,1);
    step(.12);
    assert(Math.abs(step(.12)-.32)<.001,'Missing response jump');
    step(.12);
    assert(Math.abs(step(.12))<.001);
    checkGround(root,ground,lod);
    sites.respond(h.id,1,0,1,1,1,1);
    assert(Math.abs(step(.12,true))<.001);
    checkGround(root,ground,lod);
  }
  sites.dispose();
}

const team = actors.map(m=>({id:m.entityId,speciesId:m.entityId,hp:100,max:100}));
const body = z=>({team,active:0,dx:0,dz:-Math.sign(z),x:0,z,moving:false,cast:null,recovery:0,dodge:0,stun:0});
const state = {player:body(4),foe:body(-4)};
const stage = new THREE.Group();
scene.add(stage);
const pair = new ActionFighters({team,foes:team,mode:'pvp'},{completed:{},evolutionStages:{}},false);
stage.add(pair.group);
const player = pair.group.getObjectByName('arena-player');
const shade = player.getObjectByName('arena-contact');
const step = (reduced=false,dt=.05) => {
  pair.update(state,dt,reduced);
  scene.updateMatrixWorld(true);
};
for (let index=0;index<actors.length;index++) {
  const model = actors[index];
  state.player.active=index;
  state.player.z=4;
  pair.update(state,0,false);
  await hd.waitForHdActors();
  const root = player.children[1].children[0].children[0];
  const size = root.getWorldScale(position).y;
  const land = ['biped','quadruped'].includes(model.rig);
  for (const lod of [0,1]) {
    const y=lod?154.75:126;
    stage.position.set(-65,y,126);
    camera.position.copy(stage.position).add(new THREE.Vector3(0,1,lod?104:7));
    const ground = ()=>y;
    for (let i=0;i<10;i++) step();
    for (let i=0;i<12;i++) {
      step(i>=8);
      peak('maxScale',root.getWorldScale(position).y-size,1e-7);
      assert(shade.visible);
      peak('maxShadowM',world(shade).y-y-.013);
      if (land) {
        checkGround(root,ground,lod,i===2 || i===11);
        result.arena++;
      } else {
        assert(world(root).y>y+.25);
        assert(!root.getObjectByName('hd-contact').visible);
        result.air++;
      }
    }
    state.player.dodge=.30;
    step();
    state.player.dodge=.15;
    step();
    assert(world(root).y>y+.22,'Dodge must lift the actor');
    peak('maxShadowM',world(shade).y-y-.013);
    state.player.dodge=0;
    step();
    if (land) {
      checkGround(root,ground,lod,false);
      const previous = new Map();
      state.player.moving=true;
      for (let i=0;i<18;i++) {
        state.player.z-=1.5*model.heightM/60;
        step(false,1/60);
        checkGround(root,ground,lod,false,previous);
      }
      state.player.moving=false;
    }
  }
}
pair.dispose();
detach();
assert(result.habitat && result.air && result.arena && result.stride && result.lod.every(Boolean));
console.log(JSON.stringify({pass:true,...result}));
