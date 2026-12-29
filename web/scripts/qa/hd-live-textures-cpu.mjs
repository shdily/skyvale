// From web/: node scripts/qa/hd-live-textures-cpu.mjs [pack directory ...]
// No renderer, network, transcode, image payload or GPU. Drive the observer
// with the same response and WebGL2 call signatures used by Three r170.
import assert from 'node:assert/strict';
import {open,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {BufferGeometry,Float32BufferAttribute,Matrix4,Object3D} from 'three';
import {textureIssues} from './hd-live-checks.mjs';
import {installHdProbe} from './hd-live-probe.mjs';

const keys=['map','normalMap','roughnessMap','metalnessMap','aoMap'];
const webp='image/webp',ktx='image/ktx2';
function layout(mime) {
  const extension=mime===ktx?'KHR_texture_basisu':'EXT_texture_webp';
  return {extensionsRequired:[extension],images:['color','packed','normal'].map((name,i)=>({name,mimeType:mime,bufferView:i})),
    bufferViews:[{byteLength:1},{byteLength:1},{byteLength:1}],
    textures:[0,1,2].map(source=>({extensions:{[extension]:{source}}})),
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicRoughnessTexture:{index:1}},
      normalTexture:{index:2},occlusionTexture:{index:1}}]};
}
function metadata(doc) {
  const json=Buffer.from(JSON.stringify(doc));
  const header=new ArrayBuffer(20+json.length);
  const view=new DataView(header);
  [0x46546c67,2,header.byteLength,json.length,0x4e4f534a].forEach((n,i)=>view.setUint32(4*i,n,true));
  new Uint8Array(header,20).set(json);
  return header;
}

// Verify every real directory's structure without opening the BIN chunk.
async function readLayout(path,bytes) {
  const file=await open(path,'r');
  try {
    const header=Buffer.alloc(20);
    assert.equal((await file.read(header,0,20,0)).bytesRead,20);
    assert.equal(header.readUInt32LE(0),0x46546c67);
    assert.equal(header.readUInt32LE(4),2);
    assert.equal(header.readUInt32LE(8),bytes);
    assert.equal(header.readUInt32LE(16),0x4e4f534a);
    const n=header.readUInt32LE(12);
    assert(n>0 && n<bytes-20);
    const json=Buffer.alloc(n);
    assert.equal((await file.read(json,0,n,20)).bytesRead,n);
    return JSON.parse(json.toString());
  } finally {await file.close();}
}
const fixtures=[layout(webp),layout(ktx)];
for (const root of process.argv.slice(2)) {
  const pack=JSON.parse(await readFile(join(root,'pack-manifest.json'),'utf8'));
  for (const model of pack.models) for(const lod of [model.lod0,model.lod1])
    fixtures.push(await readLayout(join(root,lod.url),lod.bytes));
}

// Use isolated test doubles. Only metadata like byteLength is consulted.
const origin='http://localhost';
globalThis.location={origin};
globalThis.window={};
globalThis.Response=class {
  constructor(path,buffer) {this.url=origin+'/hd-pack/'+path;this.ok=true;this.buffer=buffer;}
  arrayBuffer() {return Promise.resolve(this.buffer);}
};
installHdProbe([{id:'sample',kind:'roaming',rig:'winged',bones:[],sockets:[]}]);
const live=window.__hdLive;
const camera={isPerspectiveCamera:true},scene={},rt={depthTexture:{},texture:{type:1016},width:1,height:1};
const gl={TEXTURE_2D:3553,TEXTURE_BINDING_2D:32873,NO_ERROR:0,
  getParameter:k=>k===32873?gl.bound:'CPU test', getExtension:()=>null, isTexture:x=>!!x,
  getError:()=>0,isContextLost:()=>false,createQuery:()=>null,
  texStorage2D(){},texSubImage2D(){},compressedTexSubImage2D(){},generateMipmap(){}};
const r={isWebGLRenderer:true,domElement:{width:1,height:1,matches:()=>true,addEventListener(){}},
  getContext:()=>gl,getRenderTarget:()=>rt,properties:{get:t=>({__webglTexture:t.handle})},
  info:{render:{calls:0}},renderBufferDirect(){this.info.render.calls++;},
  render(s,c,m,mesh){this.renderBufferDirect(c,s,mesh.geometry,m,mesh);},
  initTexture(t) {
    gl.bound=t.handle;
    gl.texStorage2D(3553,4,t.internal,8,8);
    if (t.generateMipmaps) {
      gl.texSubImage2D(3553,0,0,0,6408,5121,t.image);
      gl.generateMipmap(3553);
    }
    for (const [i,m] of t.mipmaps.entries()) {
      if(t.format===1023) gl.texSubImage2D(3553,i,0,0,m.width,m.height,6408,5121,m.data);
      else gl.compressedTexSubImage2D(3553,i,0,0,m.width,m.height,t.internal,m.data);
    }
  }};
window.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:r}));
const geo=new BufferGeometry();
for (const [name,size,values] of [
  ['position',3,[0,0,0,1,0,0,0,1,0]],['normal',3,[0,0,1,0,0,1,0,0,1]],['uv',2,[0,0,1,0,0,1]],
  ['skinWeight',4,[1,0,0,0,1,0,0,0,1,0,0,0]],['skinIndex',4,Array(12).fill(0)]
]) geo.setAttribute(name,new Float32BufferAttribute(values,size));
function mesh() {
  const root=new Object3D(),actor=new Object3D(),bone=new Object3D(),other=new Object3D(),m=new Object3D();
  root.name='hd-sample';root.userData.hdEntity=m.userData.hdEntity='sample';
  bone.name='root';bone.isBone=true;other.name='root';other.isBone=true;
  root.add(actor,other);actor.add(m,bone);
  return Object.assign(m,{isSkinnedMesh:true,geometry:geo,bindMatrix:new Matrix4(),bindMatrixInverse:new Matrix4(),
    boundingBox:{isEmpty:()=>false},boundingSphere:{radius:1,center:m.position},
    skeleton:{bones:[bone],boneInverses:[new Matrix4()],boneMatrices:new Matrix4().elements}});
}
async function exercise(doc,[format,linear,srgb,bytes],swap=false) {
  const buffer=metadata(doc);
  const file={url:'models/sample item.glb',bytes:buffer.byteLength};
  const manifest={models:[{entityId:'sample',lod0:file,lod1:{...file,url:'models/other.glb'}}]};
  await new Response('pack-manifest.json',new TextEncoder().encode(JSON.stringify(manifest)).buffer).arrayBuffer();
  await new Response('models/sample%20item.glb',buffer).arrayBuffer();
  const material={name:'hd-painterly',isShaderMaterial:true,lights:true,
    uniforms:{uHdFoot:{value:{toArray:()=>[0,0,1]}},uHdCoverage:{value:{x:0,y:1,toArray:()=>[0,1]}}}};
  const textures=doc.images.map((image,index)=>{
    const compressed=image.mimeType===ktx,color=index===0;
    const mipmaps=compressed?[8,4,2,1].map(width=>{
      const min=[35840,35842].includes(format)?2:1;
      const size=bytes?Math.max(min,Math.ceil(width/4))**2*bytes:width*width*4;
      return {width,height:width,data:new Uint8Array(size)};
    }):[];
    const tex={isTexture:true,channel:0,name:image.name,format,type:1009,internal:color?srgb:linear,
      isCompressedTexture:compressed,userData:{mimeType:image.mimeType},colorSpace:color?'srgb':'',
      image:{width:8,height:8},handle:{},minFilter:1008,generateMipmaps:!compressed,mipmaps};
    r.initTexture(tex);
    return tex;
  });
  for (const [i,index] of (swap?[0,1,2,2,2]:[0,2,1,1,1]).entries()) {
    const key=keys[i];material[key]=textures[index];material.uniforms[key]={value:material[key]};
  }
  r.render(scene,camera,material,mesh());
  return live.first.at(-1);
}
const rgba=[1023,32856,35907,0];
const formats=[[37808,37808,37840,16],[36492,36492,36493,16],[33777,33777,35917,8],
  [33779,33779,35919,16],[36196,37492,37493,8],[37492,37492,37493,8],[37496,37496,37497,16],
  [35840,35840,35840,8],[35842,35842,35842,8],rgba];
let draws=0,negative=0;
for(const [i,doc] of fixtures.entries()) {
  const input=doc.images[0].mimeType;
  for(const fmt of input===webp?[rgba]:i===1?formats:[formats[1]]) {
    const record=await exercise(doc,fmt);
    assert.deepEqual(record.issues,[]);
    assert.deepEqual(textureIssues(record.textures),[]);
    assert.deepEqual(live.errors,[]);
    draws++;
  }
}
const sample=(await exercise(layout(ktx),formats[1])).textures;
for(const alter of [
  t=>t.pop(),t=>t[0].mime=webp,t=>t[0].extension='EXT_texture_webp',t=>t[0].uploaded=false,
  t=>t[0].mapped=false,t=>t[0].colorSpace='',t=>t[1].colorSpace='srgb',t=>t[1].source=t[0].source,
  t=>t[4].transfer={...t[4].transfer,handle:444},t=>t[0].mipCount--,t=>t[0].transfer.mips.pop(),
  t=>t[0].transfer.mips[1].bytes--,t=>t[0].transfer.mips[2].width=3,t=>t[0].transfer.mips[0].matched=false,
  t=>t[0].transfer.internal=36492,t=>t[0].format=777,t=>t[0].transfer.generated=true,
  t=>t[1].transfer.mips[0].block=false,t=>t[0].transfer.mips[3].bytes=0
]) {
  const bad=structuredClone(sample);alter(bad);assert(textureIssues(bad).length);negative++;
}
assert((await exercise(layout(ktx),formats[0],true)).issues.length);negative++;
console.log('PASS metadata-only', {realLayouts:fixtures.length-2,draws,ktxTargets:formats.length,negative});
