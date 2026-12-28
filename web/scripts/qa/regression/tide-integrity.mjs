// The published version merged the trees into the rock mesh. Observe its
// own disposal pass to recover the exact boundaries of the merged buffers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const sha = data => createHash('sha256').update(data).digest('hex');
export function releasedParts(THREE, construct) {
  const pieces = [], dispose = THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function () {
    if (!this.index && this.getAttribute('position')) pieces.push(this);
    return dispose.call(this);
  };
  try { construct(); }
  finally { THREE.BufferGeometry.prototype.dispose = dispose; }
  return pieces;
}

function partRanges(mesh, parts) {
  assert.ok(parts.length);
  assert.equal(mesh.index, null);
  const spans = [], trees = [];
  let offset = 0;
  for (const piece of parts) {
    const p = piece.attributes.position;
    const count = p.count;
    // Published cypresses have five 8-sector skirts and four trunk
    // triangles. Each ledge has five 11-sector strips and a summit fan.
    const tree = count === 5*8*6 + 4*3;
    if (tree) {
      const y = p.getY(count-3) + 1.7;
      trees.push({x:p.getX(count-1), y, z:p.getZ(count-1), height:(p.getY(count-1)-y)/.61});
    } else assert.equal(count, 5*11*6 + 11*3, 'Unknown published islet primitive');
    assert.deepEqual(Object.keys(piece.attributes),Object.keys(mesh.attributes));
    for (const [name,attr] of Object.entries(mesh.attributes)) {
      const src = piece.getAttribute(name);
      const slice = attr.array.subarray(offset*attr.itemSize,(offset+count)*attr.itemSize);
      assert.equal(src.itemSize,attr.itemSize);
      assert.equal(src.normalized,attr.normalized);
      assert.ok(Buffer.from(slice.buffer,slice.byteOffset,slice.byteLength)
        .equals(Buffer.from(src.array.buffer,src.array.byteOffset,src.array.byteLength)), 'Unexpected merged '+name);
    }
    spans.push({offset,count,tree});
    offset += count;
  }
  assert.equal(offset,mesh.attributes.position.count,'Every published vertex must be accounted for');
  assert.ok(trees.length && spans.some(s=>!s.tree));
  function partition(tree) {
    const hash = createHash('sha256');
    const selected = spans.filter(s=>s.tree===tree);
    for (const [name,attr] of Object.entries(mesh.attributes)) {
      hash.update([name,attr.array.constructor.name,attr.itemSize,attr.normalized].join(' '));
      for (const {offset,count} of selected) {
        const data = attr.array.subarray(offset*attr.itemSize,(offset+count)*attr.itemSize);
        hash.update(Buffer.from(data.buffer,data.byteOffset,data.byteLength));
      }
    }
    return {vertices:selected.reduce((n,p)=>n+p.count,0),hash:hash.digest('hex')};
  }
  return {trees, rocks:partition(false), foliage:partition(true)};
}

export function classifyTide(group, items, cherry, parts) {
  const fixed=[], art=[], instanceHashes=[], positions=[];
  let original;
  for (const [i,mesh] of group.children.entries()) {
    const row = items[i];
    if (mesh.name==='tide-islets' && parts) {
      assert.equal(original,undefined);
      original = partRanges(mesh.geometry,parts);
      fixed.push({...row,...original.rocks});
      art.push({name:'published-merged-cypresses',...original.foliage});
    } else if (mesh.geometry===cherry.trunk || mesh.geometry===cherry.foliage) {
      art.push({...row,name:mesh.geometry===cherry.trunk?'cherry-trunk':'cherry-foliage'});
    } else if (['tide-cypress-trunks','tide-cypress-crowns'].includes(mesh.name)) {
      assert.ok(mesh.isInstancedMesh && mesh.count>0);
      const matrices=mesh.instanceMatrix.array;
      assert.equal(matrices.length,16*mesh.count);
      assert.ok(matrices.every(Number.isFinite));
      const hash=sha(Buffer.from(matrices.buffer,matrices.byteOffset,matrices.byteLength));
      instanceHashes.push(hash);
      if (mesh.name==='tide-cypress-trunks') for (let j=0;j<mesh.count;j++) {
        const k=16*j;
        positions.push({x:matrices[k+12],y:matrices[k+13],z:matrices[k+14],height:matrices[k+5]/.065});
      }
      art.push({...row,instances:mesh.count,matrices:hash});
    } else fixed.push(row);
  }
  if (parts) assert.ok(original);
  else {
    assert.equal(instanceHashes.length,2);
    assert.equal(instanceHashes[0],instanceHashes[1],'Stem and crown transforms differ');
  }
  for (const row of art) assert.ok(row.vertices>0);
  assert.deepEqual(art.map(m=>m.name).sort(),parts
    ? ['cherry-foliage','cherry-trunk','published-merged-cypresses']
    : ['cherry-foliage','cherry-trunk','tide-cypress-crowns','tide-cypress-trunks']);
  return {fixed,art,positions:original?.trees??positions};
}

export function compareTide(base,live) {
  assert.deepEqual(live.fixed,base.fixed,'Architecture or non-tree buffers changed');
  assert.ok(base.positions.length>0);
  assert.equal(live.positions.length,base.positions.length);
  let maxPositionM=0,maxHeightM=0;
  for (const [i,p] of base.positions.entries()) {
    const q=live.positions[i];
    maxPositionM=Math.max(maxPositionM,Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z));
    maxHeightM=Math.max(maxHeightM,Math.abs(p.height-q.height));
  }
  assert.ok(maxPositionM<.00002 && maxHeightM<.00002,'Published tree anchors or heights changed');
  return {fixed:live.fixed.length,cypresses:live.positions.length,maxPositionM,maxHeightM,
    design:'Batched alpine cypresses and continuous cherry branches with roots',
    published:base.art,current:live.art};
}
