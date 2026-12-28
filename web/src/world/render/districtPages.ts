import * as THREE from 'three';

// The producer emits contiguous attribute views, not both the sources
// and a second copy of the finished page. An ordinary restore can still
// reconstruct the original local index type and values for every mesh.
export interface PageRange {
  vertex: number;
  index: number;
  narrow: boolean;
}
export type PageRanges = WeakMap<THREE.BufferGeometry,PageRange>;
interface PageStorage {
  new(length:number):THREE.TypedArray;
  new(buffer:ArrayBuffer):THREE.TypedArray;
}
interface MeshData {
  attributes:Record<string,{data:THREE.TypedArray;size:number}>;
  index?:{data:THREE.TypedArray};
  packed?:PageRange;
}

export function* preparePages(group:THREE.Group,groups:Iterable<THREE.Mesh[]>,records:MeshData[]) {
  const slots=new Map(group.children.map((node,i)=>[node,i]));
  for(const nodes of groups) {
    if(nodes.length<2)continue;
    const pieces=nodes.map(node=>records[slots.get(node)!]);
    if(pieces.some(p=>!(p.index?.data instanceof Uint16Array || p.index?.data instanceof Uint32Array)))continue;
    let vertices=0,indices=0;
    for(const record of pieces) {
      const source=record.index!.data;
      const pos=record.attributes.position;
      vertices+=pos.data.length/pos.size;
      indices+=source.length;
    }
    const output:Record<string,THREE.TypedArray>={};
    for(const [key,attr] of Object.entries(pieces[0].attributes)) {
      const Type=attr.data.constructor as PageStorage;
      output[key]=new Type(vertices*attr.size);
    }
    // Three reserves the last uint16 index for primitive restart.
    const index=vertices>65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    let v=0,j=0;
    for(const record of pieces) {
      const src=record.index!.data;
      record.packed={vertex:v,index:j,narrow:src instanceof Uint16Array};
      for(const [key,a] of Object.entries(record.attributes)) {
        const into=output[key].subarray(v*a.size,v*a.size+a.data.length);
        into.set(a.data);
        a.data=into;
      }
      for(let p=0;p<src.length;p++) {
        index[j+p]=src[p]+v;
        if((p&32767)===32767)yield;
      }
      record.index!.data=index.subarray(j,j+src.length);
      j+=src.length;
      const pos=record.attributes.position;
      v+=pos.data.length/pos.size;
      yield;
    }
  }
}

export function localIndices(array:THREE.TypedArray,range:PageRange) {
  const result=range.narrow?new Uint16Array(array.length):new Uint32Array(array.length);
  for(let i=0;i<array.length;i++)result[i]=array[i]-range.vertex;
  return result;
}

// r170 exposes no bulk import for BatchedMesh. The adapter below restores
// only the geometry table. Instance allocation, sorting, bounds, shadows,
// draw commands, materials and disposal still use Three's public API.
// Unknown revisions and non-matching pages take the normal addGeometry path.
export const supportsDistrictPages=THREE.REVISION==='170';

interface PageTable {
  _geometryInfo:object[];
  _geometryCount:number;
  _nextVertexStart:number;
  _nextIndexStart:number;
  _geometryInitialized:boolean;
}

function matches(page:THREE.Mesh[],ranges:PageRanges,batch:THREE.BatchedMesh) {
  const table=batch as unknown as PageTable;
  if(!supportsDistrictPages || !Array.isArray(table._geometryInfo) || table._geometryInfo.length ||
     table._geometryCount!==0 || table._nextVertexStart!==0 || table._nextIndexStart!==0 ||
     table._geometryInitialized!==false)return false;
  const first=page[0].geometry;
  let vertices=0,indices=0;
  for(const {geometry:g} of page) {
    const range=ranges.get(g);
    if(!range || range.vertex!==vertices || range.index!==indices)return false;
    const idx=g.index!.array;
    if(idx.buffer!==first.index!.array.buffer || idx.byteOffset!==indices*idx.BYTES_PER_ELEMENT)return false;
    for(const [key,a] of Object.entries(g.attributes)) {
      if(a.array.buffer!==first.attributes[key].array.buffer ||
          a.array.byteOffset!==vertices*a.itemSize*a.array.BYTES_PER_ELEMENT)return false;
    }
    vertices+=g.attributes.position.count;
    indices+=g.index!.count;
  }
  if(first.index!.array.buffer.byteLength!==indices*first.index!.array.BYTES_PER_ELEMENT)return false;
  return Object.values(first.attributes).every(a=>
    a.array.buffer.byteLength===vertices*a.itemSize*a.array.BYTES_PER_ELEMENT);
}

export function unpackPage(mesh:THREE.Mesh,ranges:PageRanges) {
  const g=mesh.geometry, range=ranges.get(g);
  if(!range)return;
  g.setIndex(new THREE.BufferAttribute(localIndices(g.index!.array,range),1));
  ranges.delete(g);
}

export function openPage(batch:THREE.BatchedMesh,page:THREE.Mesh[],ranges:PageRanges) {
  if(!matches(page,ranges,batch)) {
    for(const mesh of page)unpackPage(mesh,ranges);
    return;
  }
  const table=batch as unknown as PageTable;
  const first=page[0].geometry;
  const full=(a:THREE.BufferAttribute|THREE.InterleavedBufferAttribute)=>{
    const Type=a.array.constructor as PageStorage;
    return new THREE.BufferAttribute(new Type(a.array.buffer as ArrayBuffer),a.itemSize,a.normalized);
  };
  for(const [key,attr] of Object.entries(first.attributes))batch.geometry.setAttribute(key,full(attr));
  batch.geometry.setIndex(full(first.index!));
  table._geometryInitialized=true;
  return (g:THREE.BufferGeometry)=>{
    const vertexStart=table._nextVertexStart,vertexCount=g.attributes.position.count;
    const indexStart=table._nextIndexStart,indexCount=g.index!.count;
    const id=table._geometryCount++;
    table._geometryInfo.push({
      vertexStart,vertexCount,reservedVertexCount:vertexCount,
      indexStart,indexCount,reservedIndexCount:indexCount,
      start:indexStart,count:indexCount,active:true,
      boundingBox:g.boundingBox!.clone(),boundingSphere:g.boundingSphere!.clone(),
    });
    table._nextVertexStart+=vertexCount;
    table._nextIndexStart+=indexCount;
    return id;
  };
}
