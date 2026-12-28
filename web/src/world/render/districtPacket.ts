import * as THREE from 'three';
import { HighCastle } from './HighCastle';
import { MarketTown } from './MarketTown';
import { occluderFaces } from './earlyDepth';
import { districtGroups } from './staticBatches';
import { localIndices, preparePages, supportsDistrictPages, type PageRange, type PageRanges } from './districtPages';

export type DistrictKind = 'bell-market' | 'cloud-crown';
type DistrictSource = HighCastle | MarketTown;

function attribute(source: THREE.BufferAttribute, buffers: Set<ArrayBuffer>) {
  buffers.add(source.array.buffer as ArrayBuffer);
  return {
    data:source.array, size:source.itemSize, normalized:source.normalized, usage:source.usage,
    divisor:source instanceof THREE.InstancedBufferAttribute ? source.meshPerAttribute : 0,
  };
}

function bounds(sphere: THREE.Sphere) {
  return [sphere.center.x,sphere.center.y,sphere.center.z,sphere.radius] as const;
}

function meshPacket(node: THREE.Object3D, paints: THREE.Material[], buffers: Set<ArrayBuffer>) {
  if (!(node instanceof THREE.Mesh) || node.children.length || Array.isArray(node.material)) {
    throw new Error('Unsupported district hierarchy');
  }
  const paint = paints.indexOf(node.material);
  if (paint < 0) throw new Error('Missing district material slot');
  const geometry: THREE.BufferGeometry = node.geometry;
  const attributes: Record<string,ReturnType<typeof attribute>> = {};
  for (const [key, attr] of Object.entries(geometry.attributes)) {
    if (!(attr instanceof THREE.BufferAttribute)) throw new Error('Interleaved district buffers');
    attributes[key] = attribute(attr,buffers);
  }
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const depth = occluderFaces(geometry,4);
  buffers.add(depth.buffer as ArrayBuffer);
  const instance = node instanceof THREE.InstancedMesh ? {
    count:node.count,
    matrix:attribute(node.instanceMatrix,buffers),
    color:node.instanceColor ? attribute(node.instanceColor,buffers) : undefined,
    sphere:node.boundingSphere ? bounds(node.boundingSphere) : undefined,
  } : undefined;
  return {
    name:node.name, paint, attributes, instance, depth,
    index:geometry.index ? attribute(geometry.index,buffers) : undefined,
    sphere:bounds(geometry.boundingSphere!),
    min:geometry.boundingBox!.min.toArray(), max:geometry.boundingBox!.max.toArray(),
    groups:geometry.groups, cast:node.castShadow, receive:node.receiveShadow,
    position:node.position.toArray(), rotation:node.rotation.toArray(), scale:node.scale.toArray(),
    visible:node.visible, data:node.userData, layers:node.layers.mask, order:node.renderOrder,
  };
}

/** No JSON conversion or copies of the vertex payload. The producer owns
 * every buffer and transfers it exactly once, even for shared attributes. */
export function* districtPacketSteps(kind: DistrictKind, compact: boolean, packed=false) {
  const source = kind === 'bell-market' ? new MarketTown(compact,true) : new HighCastle(compact,true);
  const buffers = new Set<ArrayBuffer>();
  try {
    yield* source.assembly;
    const paints = source.streamMaterials();
    const meshes:(ReturnType<typeof meshPacket> & {packed?:PageRange})[] = [];
    for (const node of source.group.children) {
      meshes.push(meshPacket(node,paints,buffers));
      yield;
    }
    if(packed && supportsDistrictPages) {
      yield* preparePages(source.group,districtGroups(source.group),meshes);
      // Each subarray now refers to its final page. Do not transfer the
      // discarded per-mesh storage or duplicate shared backing buffers.
      buffers.clear();
      for(const mesh of meshes) {
        buffers.add(mesh.depth.buffer as ArrayBuffer);
        for(const attr of [...Object.values(mesh.attributes),mesh.index,mesh.instance?.matrix,mesh.instance?.color]) {
          if(attr)buffers.add(attr.data.buffer as ArrayBuffer);
        }
      }
    }
    const packet = {
      kind, name:source.group.name, at:source.group.position.toArray(),
      binding:source.streamBinding(),
      meshes,
    };
    return { packet, transfer:[...buffers] };
  } finally {
    source.dispose();
  }
}

/** Workers can drain the same producer that an offline host advances in slices. */
export function buildDistrictPacket(kind: DistrictKind, compact: boolean, packed=false) {
  const steps=districtPacketSteps(kind,compact,packed);
  for (;;) {
    const step=steps.next();
    if (step.done) return step.value;
  }
}

export type DistrictPacket = ReturnType<typeof buildDistrictPacket>['packet'];

function sphere(values: ReturnType<typeof bounds>) {
  return new THREE.Sphere(new THREE.Vector3().fromArray(values),values[3]);
}

function restoreAttribute(attr: ReturnType<typeof attribute>) {
  // A clock hand moves immediately on attachment. Never write its posed
  // positions back into an otherwise immutable, replayable worker packet.
  const data=attr.usage===THREE.StaticDrawUsage ? attr.data : attr.data.slice();
  const result = attr.divisor
    ? new THREE.InstancedBufferAttribute(data,attr.size,attr.normalized,attr.divisor)
    : new THREE.BufferAttribute(data,attr.size,attr.normalized);
  return result.setUsage(attr.usage);
}

/** Recreate only wrappers and dynamic references on the main thread.
 * Bind before batching so the near-detail visibility source survives. */
export function* restoreDistrict(source: DistrictSource, packet: DistrictPacket,
                                 faces?: WeakMap<THREE.Mesh,Uint32Array>,ranges?:PageRanges) {
  const group = source.group;
  const paints = source.streamMaterials();
  group.name = packet.name;
  group.position.fromArray(packet.at);
  for (const record of packet.meshes) {
    const geometry = new THREE.BufferGeometry();
    for (const [key,attr] of Object.entries(record.attributes)) {
      geometry.setAttribute(key,restoreAttribute(attr));
    }
    if (record.index) {
      if(record.packed && !ranges) {
        geometry.setIndex(new THREE.BufferAttribute(localIndices(record.index.data,record.packed),1));
      } else {
        geometry.setIndex(restoreAttribute(record.index));
        if(record.packed)ranges?.set(geometry,record.packed);
      }
    }
    geometry.groups = record.groups;
    geometry.boundingSphere = sphere(record.sphere);
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(record.min),
                                           new THREE.Vector3().fromArray(record.max));
    const paint = paints[record.paint];
    const instance = record.instance;
    let node: THREE.Mesh;
    if (instance) {
      const mesh = new THREE.InstancedMesh(geometry,paint,0);
      mesh.count = instance.count;
      mesh.instanceMatrix = restoreAttribute(instance.matrix) as THREE.InstancedBufferAttribute;
      if (instance.color) mesh.instanceColor = restoreAttribute(instance.color) as THREE.InstancedBufferAttribute;
      if (instance.sphere) mesh.boundingSphere = sphere(instance.sphere);
      node = mesh;
    } else {
      node = new THREE.Mesh(geometry,paint);
    }
    node.name = record.name;
    node.castShadow = record.cast;
    node.receiveShadow = record.receive;
    node.position.fromArray(record.position);
    node.rotation.fromArray(record.rotation);
    node.scale.fromArray(record.scale);
    node.visible = record.visible;
    node.userData = record.data;
    node.layers.mask = record.layers;
    node.renderOrder = record.order;
    group.add(node);
    // addOccluderFaces adds the page's base index in place.
    if (faces && record.depth.length) faces.set(node,record.depth.slice());
    else faces?.set(node,record.depth);
    yield;
  }
  if (source instanceof MarketTown && 'hands' in packet.binding) source.bindStream(packet.binding);
  else if (source instanceof HighCastle && 'planets' in packet.binding) source.bindStream(packet.binding);
  else throw new Error('Incompatible district binding');
}
